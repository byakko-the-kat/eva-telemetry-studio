/**
 * Zero-dependency pure Node.js ZIP reader & writer (Store + Deflate via node:zlib).
 * Enforces strict zip-slip (path traversal), symlink, file-count, and uncompressed-size limits.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIG_LOCAL_FILE = 0x04034b50;
const SIG_CENTRAL_DIR = 0x02014b50;
const SIG_EOCD = 0x06054b50;

// Precomputed IEEE 802.3 CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Create a deterministic standard ZIP buffer from an array of { name, data: Buffer } entries.
 * Entry names must use forward slashes (e.g., "lib/updater.js").
 */
export function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = String(entry.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanName || cleanName.includes('..') || cleanName.includes('\0')) {
      throw new Error(`Invalid ZIP entry name: ${entry.name}`);
    }
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const checksum = crc32(rawData);
    const deflated = zlib.deflateRawSync(rawData, { level: 9 });
    const useDeflate = deflated.length < rawData.length;
    const compData = useDeflate ? deflated : rawData;
    const method = useDeflate ? 8 : 0;

    // Local file header (30 bytes + filename)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(SIG_LOCAL_FILE, 0);
    lfh.writeUInt16LE(20, 4); // version needed (2.0)
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10); // mod time
    lfh.writeUInt16LE(0x5421, 12); // mod date (2022-01-01 fixed for determinism)
    lfh.writeUInt32LE(checksum, 14);
    lfh.writeUInt32LE(compData.length, 18);
    lfh.writeUInt32LE(rawData.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra len

    localParts.push(lfh, nameBuf, compData);

    // Central directory header (46 bytes + filename)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(SIG_CENTRAL_DIR, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x5421, 14);
    cdh.writeUInt32LE(checksum, 16);
    cdh.writeUInt32LE(compData.length, 20);
    cdh.writeUInt32LE(rawData.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compData.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4); // disk num
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/**
 * Safely extract a ZIP Buffer into `destDir`, verifying CRC-32 and blocking zip-slip / zip-bombs.
 */
export function extractZipBuffer(zipBuf, destDir, opts = {}) {
  const maxFiles = opts.maxFiles ?? 2500;
  const maxTotalBytes = opts.maxTotalBytes ?? 64 * 1024 * 1024; // 64 MB cap for app patch

  if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
    throw new Error('Invalid or truncated ZIP archive.');
  }

  // Locate End of Central Directory (EOCD) scanning backwards up to 65557 bytes
  const minPos = Math.max(0, zipBuf.length - 65557);
  let eocdOffset = -1;
  for (let pos = zipBuf.length - 22; pos >= minPos; pos--) {
    if (zipBuf.readUInt32LE(pos) === SIG_EOCD) {
      const commentLen = zipBuf.readUInt16LE(pos + 20);
      if (pos + 22 + commentLen === zipBuf.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    throw new Error('ZIP End-of-Central-Directory record not found.');
  }

  const diskNum = zipBuf.readUInt16LE(eocdOffset + 4);
  const cdStartDisk = zipBuf.readUInt16LE(eocdOffset + 6);
  const diskEntries = zipBuf.readUInt16LE(eocdOffset + 8);
  const entryCount = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuf.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  if (diskNum !== 0 || cdStartDisk !== 0 || diskEntries !== entryCount) {
    throw new Error('Multi-disk ZIP archives are not supported.');
  }
  if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('Zip64 archives are not supported for lightweight app patches.');
  }
  if (entryCount > maxFiles) {
    throw new Error(`ZIP contains too many entries (${entryCount} > ${maxFiles}).`);
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('ZIP central directory bounds out of range.');
  }

  const resolvedDest = path.resolve(destDir);
  fs.mkdirSync(resolvedDest, { recursive: true });

  const cdEnd = cdOffset + cdSize;
  const seenLower = new Set();
  let cursor = cdOffset;
  let totalUncompressed = 0;
  let extractedFiles = 0;

  for (let i = 0; i < entryCount; i++) {
    if (cursor + 46 > cdEnd || zipBuf.readUInt32LE(cursor) !== SIG_CENTRAL_DIR) {
      throw new Error(`Corrupt ZIP central directory at entry ${i}.`);
    }

    const gpFlags = zipBuf.readUInt16LE(cursor + 8);
    if (gpFlags & 0x0001) {
      throw new Error('Encrypted ZIP entries are not supported.');
    }
    const method = zipBuf.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuf.readUInt32LE(cursor + 16);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const externalAttrs = zipBuf.readUInt32LE(cursor + 38);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    if (cursor + 46 + nameLen + extraLen + commentLen > cdEnd) {
      throw new Error(`ZIP central directory entry ${i} exceeds bounds.`);
    }
    const rawName = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Reject symlinks (Unix file type 0120000 in upper 16 bits of external attributes)
    const unixMode = (externalAttrs >>> 16) & 0xffff;
    if ((unixMode & 0o170000) === 0o120000) {
      throw new Error(`Refusing to extract symlink entry from patch ZIP: ${rawName}`);
    }

    // Strict zip-slip, NTFS ADS colon, and duplicate/case-collision sanitization
    if (
      !rawName ||
      rawName.includes('\0') ||
      rawName.includes(':') ||
      rawName.startsWith('/') ||
      rawName.startsWith('\\')
    ) {
      throw new Error(`Unsafe ZIP entry path: ${rawName}`);
    }
    const normalized = rawName.replace(/\\/g, '/');
    const parts = normalized.split('/');
    if (parts.some((seg) => seg === '..' || seg === '.')) {
      throw new Error(`Path traversal detected in ZIP entry: ${rawName}`);
    }

    const targetPath = path.resolve(resolvedDest, normalized);
    const rel = path.relative(resolvedDest, targetPath);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error(`ZIP entry escapes target directory: ${rawName}`);
    }

    if (normalized.endsWith('/')) {
      fs.mkdirSync(targetPath, { recursive: true });
      continue;
    }

    const lowerKey = normalized.toLowerCase();
    if (seenLower.has(lowerKey)) {
      throw new Error(`Duplicate or case-colliding ZIP entry: ${rawName}`);
    }
    seenLower.add(lowerKey);

    const remainingBudget = maxTotalBytes - totalUncompressed;
    if (uncompSize > remainingBudget) {
      throw new Error(`ZIP uncompressed payload exceeds safety limit (${maxTotalBytes} bytes).`);
    }

    if (localHeaderOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOffset) !== SIG_LOCAL_FILE) {
      throw new Error(`Corrupt ZIP local file header for ${rawName}.`);
    }
    const lfNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lfExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const lfName = zipBuf.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + lfNameLen).toString('utf8');
    if (lfName !== rawName) {
      throw new Error(`ZIP local header filename mismatch for ${rawName}.`);
    }
    const dataStart = localHeaderOffset + 30 + lfNameLen + lfExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBuf.length) {
      throw new Error(`Truncated ZIP entry data for ${rawName}.`);
    }

    const compSlice = zipBuf.subarray(dataStart, dataEnd);
    let outBuf;
    if (method === 0) {
      outBuf = compSlice;
    } else if (method === 8) {
      const entryCap = Math.min(remainingBudget, uncompSize + 1);
      outBuf = zlib.inflateRawSync(compSlice, { maxOutputLength: entryCap });
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${rawName}.`);
    }

    if (outBuf.length !== uncompSize) {
      throw new Error(`Uncompressed size mismatch for ${rawName} (expected ${uncompSize}, got ${outBuf.length}).`);
    }
    totalUncompressed += outBuf.length;
    const actualCrc = crc32(outBuf);
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 verification failed for ${rawName}.`);
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, outBuf);
    extractedFiles++;
  }

  return { extractedFiles, totalUncompressed };
}
