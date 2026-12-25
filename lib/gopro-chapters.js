import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { probeGoProVideo } from './gopro-sync.js';

/**
 * GoPro Multi-Chapter Auto-Detection & Async Zero-Reencode Lossless Stitching.
 *
 * GoPro splits long track sessions (>~11 min / 4GB) into chapters:
 *   - Hero 6-13: GX010034.MP4, GX020034.MP4, GX030034.MP4 (or GH01...)
 *   - Legacy:    GOPR0034.MP4, GP010034.MP4, GP020034.MP4
 *
 * Detects sibling chapters in the same folder and stitches them asynchronously via
 * FFmpeg's concat demuxer (`-c copy`), explicitly mapping only `0:v:0`, `0:a?`, and
 * the `gpmd` data stream (avoiding GoPro `tmcd` codec=none MP4 muxer errors!).
 */

export function cleanupStaleStitchTemps(cacheDir) {
  if (!cacheDir || !fs.existsSync(cacheDir)) return;
  try {
    for (const f of fs.readdirSync(cacheDir)) {
      if (f.endsWith('.tmp.mp4') || /^concat_[a-f0-9_-]+\.txt$/i.test(f)) {
        try {
          fs.unlinkSync(path.join(cacheDir, f));
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export function detectGoProChapters(mp4Path) {
  if (!mp4Path || !fs.existsSync(mp4Path)) return null;
  const dir = path.dirname(mp4Path);
  const base = path.basename(mp4Path);

  const modernMatch = base.match(/^(G[XH])(\d{2})(\d{4})\.(mp4|mov)$/i);
  const legacyMatch = !modernMatch ? base.match(/^(?:GOPR|GP(\d{2}))(\d{4})\.(mp4|mov)$/i) : null;

  if (!modernMatch && !legacyMatch) return null;

  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return null;
  }

  const found = [];
  if (modernMatch) {
    const prefix = modernMatch[1].toUpperCase();
    const clipId = modernMatch[3];
    const re = new RegExp(`^${prefix}(\\d{2})${clipId}\\.(mp4|mov)$`, 'i');
    for (const f of entries) {
      const m = f.match(re);
      if (m) {
        const full = path.join(dir, f);
        try {
          if (fs.statSync(full).isFile()) {
            found.push({ chapNum: parseInt(m[1], 10), name: f, path: full });
          }
        } catch {
          // ignore
        }
      }
    }
  } else if (legacyMatch) {
    const clipId = legacyMatch[2];
    const re = new RegExp(`^(?:GOPR|GP(\\d{2}))${clipId}\\.(mp4|mov)$`, 'i');
    for (const f of entries) {
      const m = f.match(re);
      if (m) {
        const full = path.join(dir, f);
        try {
          if (fs.statSync(full).isFile()) {
            const chapNum = m[1] ? parseInt(m[1], 10) : 0;
            found.push({ chapNum, name: f, path: full });
          }
        } catch {
          // ignore
        }
      }
    }
  }

  if (found.length < 2) return null;
  found.sort((a, b) => a.chapNum - b.chapNum);

  let totalBytes = 0;
  for (const item of found) {
    try {
      totalBytes += fs.statSync(item.path).size;
    } catch {
      // ignore
    }
  }

  return {
    count: found.length,
    totalBytes,
    chapters: found,
  };
}

function runFfmpegAsync(args, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { timeout: timeoutMs, windowsHide: true }, (err, _stdout, stderr) => {
      if (err) {
        err.stderrText = String(stderr || '');
        return reject(err);
      }
      resolve();
    });
  });
}

/**
 * Asynchronously stitch multiple GoPro chapters into a single cached MP4 file (zero re-encoding!).
 * Explicitly maps only video 0, audio, and GoPro `gpmd` data stream so `tmcd` never breaks MP4 muxing.
 */
export async function stitchGoProChapters(chapterPaths, cacheDir, { requireGpmd = false } = {}) {
  if (!Array.isArray(chapterPaths) || chapterPaths.length < 2) {
    throw new Error('At least 2 chapter files are required to stitch.');
  }
  fs.mkdirSync(cacheDir, { recursive: true });

  const resolvedList = chapterPaths.map((p) => path.resolve(p));
  for (const p of resolvedList) {
    if (/[\r\n]/.test(p)) {
      throw new Error('Unsupported newline character in chapter file path.');
    }
  }

  const keySig = resolvedList
    .map((p) => {
      const st = fs.statSync(p);
      return `${p}:${st.size}:${Math.round(st.mtimeMs)}`;
    })
    .join('|');
  const hash = crypto.createHash('sha1').update(keySig).digest('hex').slice(0, 12);
  const firstStem = path.parse(resolvedList[0]).name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60) || 'gopro';
  const outPath = path.join(cacheDir, `${firstStem}_stitched_${resolvedList.length}ch_${hash}.mp4`);

  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024 * 64) {
    return outPath;
  }

  const nonce = crypto.randomUUID().slice(0, 8);
  const listFile = path.join(cacheDir, `concat_${hash}_${nonce}.txt`);
  const tmpOut = path.join(cacheDir, `${firstStem}_${hash}_${nonce}.tmp.mp4`);

  // Normalize Windows backslashes to forward slashes for FFmpeg's concat demuxer
  const listContent = resolvedList
    .map((p) => {
      const normalized = process.platform === 'win32' ? p.replace(/\\/g, '/') : p;
      return `file '${normalized.replace(/'/g, "'\\''")}'`;
    })
    .join('\n');
  fs.writeFileSync(listFile, listContent + '\n', 'utf8');

  let gpmdIdx = null;
  try {
    const info = probeGoProVideo(resolvedList[0]);
    if (info.hasGpmd && Number.isInteger(info.gpmdStreamIndex)) {
      gpmdIdx = info.gpmdStreamIndex;
    }
  } catch {
    // ignore
  }

  try {
    let stitched = false;
    if (gpmdIdx !== null) {
      try {
        await runFfmpegAsync([
          '-y',
          '-v',
          'error',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listFile,
          '-map',
          '0:v:0',
          '-map',
          '0:a?',
          '-map',
          `0:${gpmdIdx}`,
          '-c',
          'copy',
          '-copy_unknown',
          '-tag:d:0',
          'gpmd',
          tmpOut,
        ]);
        stitched = true;
      } catch (err) {
        // Never silently retry on timeout / missing binary / disk full
        if (err?.killed || err?.code === 'ETIMEDOUT' || err?.code === 'ENOENT' || /ENOSPC|No space left/i.test(err?.stderrText || '')) {
          throw err;
        }
        if (requireGpmd) {
          throw new Error(
            'Could not preserve GoPro GPMF telemetry stream during multi-chapter stitching. Attach an external .vbo/.csv/.gpx file or uncheck multi-chapter stitching.'
          );
        }
      }
    }

    if (!stitched) {
      await runFfmpegAsync([
        '-y',
        '-v',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listFile,
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        '-c',
        'copy',
        tmpOut,
      ]);
    }

    fs.renameSync(tmpOut, outPath);
    return outPath;
  } finally {
    try {
      if (fs.existsSync(listFile)) fs.unlinkSync(listFile);
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    } catch {
      // ignore
    }
  }
}
