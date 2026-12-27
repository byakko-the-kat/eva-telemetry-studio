import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { FFMPEG_BIN } from './runtime-paths.js';
import { computeBearingDeg, finalizeTelemetryRows } from './vbo-parser.js';

const DEG_TO_RAD = Math.PI / 180;
const G_ACCEL = 9.80665;

function angleDiffDeg(a, b) {
  return ((a - b + 540) % 360) - 180;
}

function readScalValues(buf, typeChar, structSize, repeat, dataOff) {
  const count = repeat * (structSize >= 4 ? Math.floor(structSize / 4) : structSize >= 2 ? Math.floor(structSize / 2) : 1);
  const out = [];
  if (typeChar === 'l') {
    const n = Math.floor((structSize * repeat) / 4);
    for (let i = 0; i < n; i++) out.push(buf.readInt32BE(dataOff + i * 4));
  } else if (typeChar === 'L') {
    const n = Math.floor((structSize * repeat) / 4);
    for (let i = 0; i < n; i++) out.push(buf.readUInt32BE(dataOff + i * 4));
  } else if (typeChar === 's') {
    const n = Math.floor((structSize * repeat) / 2);
    for (let i = 0; i < n; i++) out.push(buf.readInt16BE(dataOff + i * 2));
  } else if (typeChar === 'S') {
    const n = Math.floor((structSize * repeat) / 2);
    for (let i = 0; i < n; i++) out.push(buf.readUInt16BE(dataOff + i * 2));
  } else if (typeChar === 'f') {
    const n = Math.floor((structSize * repeat) / 4);
    for (let i = 0; i < n; i++) out.push(buf.readFloatBE(dataOff + i * 4));
  } else if (typeChar === 'b') {
    for (let i = 0; i < Math.min(count, structSize * repeat); i++) out.push(buf.readInt8(dataOff + i));
  }
  return out;
}

function parseGpsuSec(str) {
  const m = str.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2}(?:\.\d+)?)/);
  if (!m) return null;
  const yy = 2000 + parseInt(m[1], 10);
  const utcDate = `${yy}-${m[2]}-${m[3]}`;
  const sec = parseInt(m[4], 10) * 3600 + parseInt(m[5], 10) * 60 + parseFloat(m[6]);
  return { utcDate, sec };
}

/**
 * Walk a GoPro GPMF binary buffer and extract all GPS9 (Hero 11-13),
 * legacy GPS5+GPSU (Hero 5-10), and 3-axis ACCL accelerometer blocks.
 */
function parseGpmfBuffer(buf) {
  const gps9Blocks = [];
  const gps5Blocks = [];
  const acclBlocks = [];
  let devcIndex = 0;

  function parseStrm(start, end, devIdx) {
    let pos = start;
    let scals = null;
    let stmpUs = null;
    let gpsf = null;
    let gpsu = null;
    let typeStr = null;

    while (pos + 8 <= end) {
      const fourcc = buf.toString('ascii', pos, pos + 4);
      const typeCode = buf[pos + 4];
      const typeChar = String.fromCharCode(typeCode);
      const structSize = buf[pos + 5];
      const repeat = buf.readUInt16BE(pos + 6);
      const payloadBytes = structSize * repeat;
      const paddedBytes = (payloadBytes + 3) & ~3;
      const dataOff = pos + 8;
      if (dataOff + payloadBytes > end) break;

      if (fourcc === 'SCAL' && payloadBytes > 0) {
        scals = readScalValues(buf, typeChar, structSize, repeat, dataOff);
      } else if (fourcc === 'STMP' && typeChar === 'J' && payloadBytes >= 8) {
        stmpUs = Number(buf.readBigUInt64BE(dataOff));
      } else if (fourcc === 'GPSF' && payloadBytes >= 4) {
        gpsf = buf.readUInt32BE(dataOff);
      } else if (fourcc === 'GPSU' && payloadBytes >= 14) {
        gpsu = parseGpsuSec(buf.toString('ascii', dataOff, dataOff + Math.min(16, payloadBytes)));
      } else if (fourcc === 'TYPE' && payloadBytes > 0) {
        typeStr = buf.toString('ascii', dataOff, dataOff + payloadBytes).replace(/\0+$/, '');
      } else if (fourcc === 'GPS9' && structSize === 32 && repeat > 0) {
        const sc =
          scals && scals.length >= 9
            ? scals
            : [1e7, 1e7, 1000, 1000, 100, 1, 1000, 100, 1];
        const pts = [];
        for (let i = 0; i < repeat; i++) {
          const off = dataOff + i * 32;
          const lat = buf.readInt32BE(off + 0) / (sc[0] || 1e7);
          const lon = buf.readInt32BE(off + 4) / (sc[1] || 1e7);
          const alt = buf.readInt32BE(off + 8) / (sc[2] || 1000);
          const spd2d = buf.readInt32BE(off + 12) / (sc[3] || 1000);
          const days2000 = buf.readInt32BE(off + 20) / (sc[5] || 1);
          const secsUtc = buf.readInt32BE(off + 24) / (sc[6] || 1000);
          const dop = buf.readUInt16BE(off + 28) / (sc[7] || 100);
          const fix = buf.readUInt16BE(off + 30) / (sc[8] || 1);
          pts.push({ lat, lon, alt, spd2d, days2000, secsUtc, dop, fix });
        }
        gps9Blocks.push({ devIdx, stmpUs, pts, typeStr });
      } else if (fourcc === 'GPS5' && structSize === 20 && repeat > 0) {
        const sc = scals && scals.length >= 5 ? scals : [1e7, 1e7, 1000, 1000, 100];
        const pts = [];
        for (let i = 0; i < repeat; i++) {
          const off = dataOff + i * 20;
          const lat = buf.readInt32BE(off + 0) / (sc[0] || 1e7);
          const lon = buf.readInt32BE(off + 4) / (sc[1] || 1e7);
          const alt = buf.readInt32BE(off + 8) / (sc[2] || 1000);
          const spd2d = buf.readInt32BE(off + 12) / (sc[3] || 1000);
          pts.push({ lat, lon, alt, spd2d });
        }
        gps5Blocks.push({ devIdx, stmpUs, gpsf, gpsu, pts });
      } else if (fourcc === 'ACCL' && repeat > 0 && (structSize === 6 || structSize === 12)) {
        const s0 = scals?.[0] || 1;
        const s1 = scals?.[1] ?? s0;
        const s2 = scals?.[2] ?? s0;
        const pts = new Float32Array(repeat * 3);
        if (structSize === 6 && typeChar === 's') {
          for (let i = 0; i < repeat; i++) {
            const off = dataOff + i * 6;
            pts[i * 3 + 0] = buf.readInt16BE(off + 0) / s0;
            pts[i * 3 + 1] = buf.readInt16BE(off + 2) / s1;
            pts[i * 3 + 2] = buf.readInt16BE(off + 4) / s2;
          }
        } else if (structSize === 12 && typeChar === 'f') {
          for (let i = 0; i < repeat; i++) {
            const off = dataOff + i * 12;
            pts[i * 3 + 0] = buf.readFloatBE(off + 0) / s0;
            pts[i * 3 + 1] = buf.readFloatBE(off + 4) / s1;
            pts[i * 3 + 2] = buf.readFloatBE(off + 8) / s2;
          }
        } else if (structSize === 12 && typeChar === 'l') {
          for (let i = 0; i < repeat; i++) {
            const off = dataOff + i * 12;
            pts[i * 3 + 0] = buf.readInt32BE(off + 0) / s0;
            pts[i * 3 + 1] = buf.readInt32BE(off + 4) / s1;
            pts[i * 3 + 2] = buf.readInt32BE(off + 8) / s2;
          }
        }
        acclBlocks.push({ devIdx, stmpUs, count: repeat, pts });
      }

      pos = dataOff + paddedBytes;
    }
  }

  function walkTop(start, end) {
    let pos = start;
    while (pos + 8 <= end) {
      const fourcc = buf.toString('ascii', pos, pos + 4);
      const typeCode = buf[pos + 4];
      const structSize = buf[pos + 5];
      const repeat = buf.readUInt16BE(pos + 6);
      const payloadBytes = structSize * repeat;
      const paddedBytes = (payloadBytes + 3) & ~3;
      const dataOff = pos + 8;
      if (dataOff + payloadBytes > end) break;

      if (typeCode === 0) {
        if (fourcc === 'DEVC') {
          const curDev = devcIndex++;
          walkContainer(dataOff, dataOff + payloadBytes, curDev);
        } else if (fourcc === 'STRM') {
          parseStrm(dataOff, dataOff + payloadBytes, devcIndex);
        } else {
          walkContainer(dataOff, dataOff + payloadBytes, devcIndex);
        }
      }
      pos = dataOff + paddedBytes;
    }
  }

  function walkContainer(start, end, devIdx) {
    let pos = start;
    while (pos + 8 <= end) {
      const fourcc = buf.toString('ascii', pos, pos + 4);
      const typeCode = buf[pos + 4];
      const structSize = buf[pos + 5];
      const repeat = buf.readUInt16BE(pos + 6);
      const payloadBytes = structSize * repeat;
      const paddedBytes = (payloadBytes + 3) & ~3;
      const dataOff = pos + 8;
      if (dataOff + payloadBytes > end) break;

      if (typeCode === 0) {
        if (fourcc === 'STRM') {
          parseStrm(dataOff, dataOff + payloadBytes, devIdx);
        } else {
          walkContainer(dataOff, dataOff + payloadBytes, devIdx);
        }
      }
      pos = dataOff + paddedBytes;
    }
  }

  walkTop(0, buf.length);
  return { gps9Blocks, gps5Blocks, acclBlocks, devcCount: devcIndex };
}

/**
 * Solve small N×N linear system A x = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > maxAbs) {
        maxAbs = Math.abs(M[r][col]);
        pivot = r;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / diag;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) sum -= M[r][c] * x[c];
    x[r] = sum / M[r][r];
  }
  return x;
}

/**
 * Fit ridge-regularized 4-param linear model y ≈ w0*ax + w1*ay + w2*az + w3.
 * Automatically discovers camera orientation (mount tilt / upside-down / ORIN) AND removes gravity!
 */
function fitImuAxis(features, targets, ridge = 1e-3) {
  const XtX = [
    [ridge, 0, 0, 0],
    [0, ridge, 0, 0],
    [0, 0, ridge, 0],
    [0, 0, 0, 1e-6],
  ];
  const Xty = [0, 0, 0, 0];
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const y = targets[i];
    for (let r = 0; r < 4; r++) {
      Xty[r] += f[r] * y;
      for (let c = 0; c < 4; c++) {
        XtX[r][c] += f[r] * f[c];
      }
    }
  }
  const w = solveLinearSystem(XtX, Xty);
  if (!w) return null;

  // Compute R^2 & physical sensitivity sanity check (1 / 9.80665 ≈ 0.102 g per m/s^2)
  const norm = Math.hypot(w[0], w[1], w[2]);
  if (!Number.isFinite(norm) || norm < 0.035 || norm > 0.25) return null;

  let meanY = 0;
  for (let i = 0; i < targets.length; i++) meanY += targets[i];
  meanY /= targets.length;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const pred = w[0] * f[0] + w[1] * f[1] + w[2] * f[2] + w[3];
    ssRes += (targets[i] - pred) ** 2;
    ssTot += (targets[i] - meanY) ** 2;
  }
  const r2 = ssTot > 1e-6 ? 1 - ssRes / ssTot : 0;
  return { w, r2, norm };
}

function gaussianSmooth(arr, radius = 3) {
  const n = arr.length;
  const out = new Array(n);
  const wts = [];
  for (let k = -radius; k <= radius; k++) {
    wts.push(Math.exp(-0.5 * (k / Math.max(0.5, radius * 0.55)) ** 2));
  }
  for (let i = 0; i < n; i++) {
    let acc = 0;
    let ws = 0;
    for (let k = -radius; k <= radius; k++) {
      const idx = i + k;
      if (idx >= 0 && idx < n) {
        const w = wts[k + radius];
        acc += arr[idx] * w;
        ws += w;
      }
    }
    out[i] = ws > 0 ? acc / ws : arr[i];
  }
  return out;
}

/**
 * Extract full GPS + auto-calibrated 3-axis IMU telemetry directly from a standalone
 * GoPro MP4/MOV file (Hero 5–13) with ZERO external telemetry file required!
 */
export function extractGoProTelemetry(mp4Path, videoInfo, opts = {}) {
  if (!videoInfo || !videoInfo.hasGpmd || videoInfo.gpmdStreamIndex === null || videoInfo.gpmdStreamIndex === undefined) {
    throw new Error(
      'This video has no embedded GoPro GPMF telemetry track (gpmd). Please attach a .vbo / .csv / .gpx telemetry file, or enable GPS on your GoPro.'
    );
  }

  const gpmdBuf = execFileSync(
    FFMPEG_BIN,
    [
      '-v',
      'error',
      '-i',
      mp4Path,
      '-map',
      `0:${videoInfo.gpmdStreamIndex}`,
      '-f',
      'rawvideo',
      '-c',
      'copy',
      'pipe:1',
    ],
    { maxBuffer: 64 * 1024 * 1024, timeout: 30000, windowsHide: true }
  );

  const { gps9Blocks, gps5Blocks, acclBlocks, devcCount } = parseGpmfBuffer(gpmdBuf);
  const useGps9 = gps9Blocks.length > 0;
  const gpsBlocks = useGps9 ? gps9Blocks : gps5Blocks;
  if (gpsBlocks.length === 0) {
    throw new Error(
      'GoPro GPMF metadata was found, but it contains no GPS9/GPS5 track. Make sure GoPro GPS was enabled and had a satellite lock before recording.'
    );
  }

  // Establish common microsecond clock anchor (t0Us) from earliest STMP across GPS & ACCL
  let t0Us = Infinity;
  for (const b of gpsBlocks) {
    if (Number.isFinite(b.stmpUs) && b.stmpUs < t0Us) t0Us = b.stmpUs;
  }
  for (const b of acclBlocks) {
    if (Number.isFinite(b.stmpUs) && b.stmpUs < t0Us) t0Us = b.stmpUs;
  }
  const hasStmp = Number.isFinite(t0Us);
  const fallbackBlockDur = devcCount > 0 && videoInfo.durationSec > 0 ? videoInfo.durationSec / devcCount : 1.0;

  // Flatten GPS blocks onto video-relative seconds `tSec`
  const gpsPoints = [];
  let utcDateStarted = '';
  for (let bi = 0; bi < gpsBlocks.length; bi++) {
    const blk = gpsBlocks[bi];
    const nextBlk = gpsBlocks[bi + 1];
    let blockStartSec;
    let blockDurSec;
    if (hasStmp && Number.isFinite(blk.stmpUs)) {
      blockStartSec = (blk.stmpUs - t0Us) / 1e6;
      if (nextBlk && Number.isFinite(nextBlk.stmpUs) && nextBlk.stmpUs > blk.stmpUs) {
        blockDurSec = Math.min(2.5, (nextBlk.stmpUs - blk.stmpUs) / 1e6);
      } else {
        blockDurSec = 1.0;
      }
    } else {
      blockStartSec = blk.devIdx * fallbackBlockDur;
      blockDurSec = fallbackBlockDur;
    }

    const n = blk.pts.length;
    for (let i = 0; i < n; i++) {
      const p = blk.pts[i];
      const tSec = blockStartSec + (i / Math.max(1, n)) * blockDurSec;
      const fix = useGps9 ? p.fix : blk.gpsf ?? 3;
      const validCoord =
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lon) &&
        Math.abs(p.lat) <= 90 &&
        Math.abs(p.lon) <= 180 &&
        !(Math.abs(p.lat) < 1e-4 && Math.abs(p.lon) < 1e-4);
      if (!validCoord || (fix !== null && fix < 2)) continue;

      let secsUtc = null;
      if (useGps9 && Number.isFinite(p.secsUtc) && p.secsUtc >= 0 && p.secsUtc < 86400) {
        secsUtc = p.secsUtc;
        if (!utcDateStarted && Number.isFinite(p.days2000) && p.days2000 > 0) {
          const dt = new Date(Date.UTC(2000, 0, 1) + p.days2000 * 86400 * 1000);
          if (!Number.isNaN(dt.getTime())) utcDateStarted = dt.toISOString().slice(0, 10);
        }
      } else if (!useGps9 && blk.gpsu) {
        secsUtc = blk.gpsu.sec + (i / Math.max(1, n)) * blockDurSec;
        if (!utcDateStarted) utcDateStarted = blk.gpsu.utcDate;
      }

      // Estimate approximate satellite count from DOP (GoPro GPMF reports DOP/fix rather than raw sat count)
      const satsEst = useGps9
        ? p.dop > 0 && p.dop < 1.2
          ? 18
          : p.dop < 2.0
            ? 14
            : 10
        : fix >= 3
          ? 14
          : 8;

      gpsPoints.push({
        tSec,
        secsUtc,
        lat: p.lat,
        lon: p.lon,
        alt: Number.isFinite(p.alt) ? p.alt : 0,
        speedKph: Math.max(0, (Number.isFinite(p.spd2d) ? p.spd2d : 0) * 3.6),
        sats: satsEst,
      });
    }
  }

  if (gpsPoints.length < 15) {
    throw new Error(
      'GoPro GPS track has fewer than 15 locked GPS points. Make sure the camera had a clear GPS lock during the session.'
    );
  }

  // Anchor UTC timeline directly to video t=0 so GoPro-only sync offset is exact 0.000s!
  const firstWithUtc = gpsPoints.find((p) => Number.isFinite(p.secsUtc));
  const baseUtcSec = firstWithUtc
    ? (firstWithUtc.secsUtc - firstWithUtc.tSec + 86400) % 86400
    : videoInfo.videoStartUtcSec ?? 0;

  // Build uniform 20Hz timeline over the valid GPS span
  const dtGrid = 0.05;
  const tMin = Math.max(0, gpsPoints[0].tSec);
  const tMax = Math.min(
    videoInfo.durationSec > 0 ? videoInfo.durationSec : gpsPoints[gpsPoints.length - 1].tSec,
    gpsPoints[gpsPoints.length - 1].tSec
  );
  const numGrid = Math.max(20, Math.floor((tMax - tMin) / dtGrid) + 1);

  // Interpolate GPS onto uniform 20Hz grid
  const grid = new Array(numGrid);
  let gi = 0;
  for (let k = 0; k < numGrid; k++) {
    const t = tMin + k * dtGrid;
    while (gi + 1 < gpsPoints.length - 1 && gpsPoints[gi + 1].tSec < t) gi++;
    const a = gpsPoints[gi];
    const b = gpsPoints[Math.min(gpsPoints.length - 1, gi + 1)];
    const span = b.tSec - a.tSec;
    const f = span > 1e-4 ? Math.max(0, Math.min(1, (t - a.tSec) / span)) : 0;
    grid[k] = {
      tSec: t,
      utcSec: baseUtcSec + t,
      lat: a.lat + (b.lat - a.lat) * f,
      lon: a.lon + (b.lon - a.lon) * f,
      heightM: a.alt + (b.alt - a.alt) * f,
      speedKph: a.speedKph + (b.speedKph - a.speedKph) * f,
      sats: Math.round(a.sats + (b.sats - a.sats) * f),
      heading: 0,
    };
  }

  // Derive smooth heading on the 20Hz grid (using +-0.15s chord for clean GPS bearing)
  let lastHdg = 0;
  for (let k = 0; k < numGrid; k++) {
    const p0 = grid[Math.max(0, k - 3)];
    const p1 = grid[Math.min(numGrid - 1, k + 3)];
    if (grid[k].speedKph > 4 && (Math.abs(p1.lat - p0.lat) > 1e-7 || Math.abs(p1.lon - p0.lon) > 1e-7)) {
      lastHdg = computeBearingDeg(p0.lat, p0.lon, p1.lat, p1.lon);
    }
    grid[k].heading = lastHdg;
  }

  // Compute smooth GPS reference G-forces (ground truth for mount-agnostic IMU auto-calibration)
  const rawGpsLon = new Array(numGrid).fill(0);
  const rawGpsLat = new Array(numGrid).fill(0);
  for (let k = 2; k < numGrid - 2; k++) {
    const dt = grid[k + 2].tSec - grid[k - 2].tSec;
    if (dt > 0.05) {
      const v0 = grid[k - 2].speedKph / 3.6;
      const v1 = grid[k + 2].speedKph / 3.6;
      const vMid = grid[k].speedKph / 3.6;
      rawGpsLon[k] = Math.max(-2.2, Math.min(1.5, (v1 - v0) / dt / G_ACCEL));
      if (vMid > 3.5) {
        const dH = angleDiffDeg(grid[k + 2].heading, grid[k - 2].heading) * DEG_TO_RAD;
        rawGpsLat[k] = Math.max(-2.2, Math.min(2.2, (vMid * (dH / dt)) / G_ACCEL));
      }
    }
  }
  const gpsGLon = gaussianSmooth(rawGpsLon, 5);
  const gpsGLat = gaussianSmooth(rawGpsLat, 6);

  // Bin 200Hz GoPro ACCL into the exact 20Hz grid (box-filter kills chassis vibration while keeping crisp Jerk!)
  let imuCalibrated = false;
  let r2Lon = 0;
  let r2Lat = 0;
  const fusedGLon = [...gpsGLon];
  const fusedGLat = [...gpsGLat];

  if (acclBlocks.length > 0) {
    const sumX = new Float64Array(numGrid);
    const sumY = new Float64Array(numGrid);
    const sumZ = new Float64Array(numGrid);
    const cnt = new Uint32Array(numGrid);

    for (let bi = 0; bi < acclBlocks.length; bi++) {
      const blk = acclBlocks[bi];
      const nextBlk = acclBlocks[bi + 1];
      let blockStartSec;
      let blockDurSec;
      if (hasStmp && Number.isFinite(blk.stmpUs)) {
        blockStartSec = (blk.stmpUs - t0Us) / 1e6;
        if (nextBlk && Number.isFinite(nextBlk.stmpUs) && nextBlk.stmpUs > blk.stmpUs) {
          blockDurSec = Math.min(2.5, (nextBlk.stmpUs - blk.stmpUs) / 1e6);
        } else {
          blockDurSec = 1.0;
        }
      } else {
        blockStartSec = blk.devIdx * fallbackBlockDur;
        blockDurSec = fallbackBlockDur;
      }

      const n = blk.count;
      const pts = blk.pts;
      for (let i = 0; i < n; i++) {
        const t = blockStartSec + (i / Math.max(1, n)) * blockDurSec;
        const idx = Math.round((t - tMin) / dtGrid);
        if (idx >= 0 && idx < numGrid) {
          sumX[idx] += pts[i * 3 + 0];
          sumY[idx] += pts[i * 3 + 1];
          sumZ[idx] += pts[i * 3 + 2];
          cnt[idx] += 1;
        }
      }
    }

    // Build per-bin IMU averages
    const binAccel = new Array(numGrid).fill(null);
    for (let k = 0; k < numGrid; k++) {
      if (cnt[k] > 0) {
        binAccel[k] = [sumX[k] / cnt[k], sumY[k] / cnt[k], sumZ[k] / cnt[k], 1];
      }
    }

    // Search tiny GPS-to-IMU latency (-200ms..+200ms) so GPS filter delay never attenuates the IMU calibration fit
    let bestFitLon = null;
    let bestFitLat = null;
    let bestScore = -1;
    for (let lag = -4; lag <= 4; lag++) {
      const features = [];
      const targetLon = [];
      const targetLat = [];
      for (let k = 0; k < numGrid; k++) {
        const gIdx = k + lag;
        if (gIdx < 0 || gIdx >= numGrid) continue;
        if (binAccel[k] && grid[gIdx].speedKph > 18) {
          features.push(binAccel[k]);
          targetLon.push(gpsGLon[gIdx]);
          targetLat.push(gpsGLat[gIdx]);
        }
      }
      if (features.length < 100) continue;
      const fitLon = fitImuAxis(features, targetLon);
      const fitLat = fitImuAxis(features, targetLat);
      if (fitLon && fitLat) {
        const score = fitLon.r2 + fitLat.r2;
        if (score > bestScore) {
          bestScore = score;
          bestFitLon = fitLon;
          bestFitLat = fitLat;
        }
      }
    }

    if (bestFitLon && bestFitLat && bestFitLon.r2 > 0.35 && bestFitLat.r2 > 0.35) {
      const fitLon = bestFitLon;
      const fitLat = bestFitLat;
      imuCalibrated = true;
      r2Lon = Number(fitLon.r2.toFixed(3));
      r2Lat = Number(fitLat.r2.toFixed(3));
      const rawFusedLon = new Array(numGrid);
      const rawFusedLat = new Array(numGrid);
      for (let k = 0; k < numGrid; k++) {
        const f = binAccel[k];
        if (f) {
          const imuLon = Math.max(-2.2, Math.min(1.5, fitLon.w[0] * f[0] + fitLon.w[1] * f[1] + fitLon.w[2] * f[2] + fitLon.w[3]));
          const imuLat = Math.max(-2.2, Math.min(2.2, fitLat.w[0] * f[0] + fitLat.w[1] * f[1] + fitLat.w[2] * f[2] + fitLat.w[3]));
          // 75% crisp 20Hz calibrated IMU + 25% drift-free GPS reference
          rawFusedLon[k] = imuLon * 0.75 + gpsGLon[k] * 0.25;
          rawFusedLat[k] = imuLat * 0.75 + gpsGLat[k] * 0.25;
        } else {
          rawFusedLon[k] = gpsGLon[k];
          rawFusedLat[k] = gpsGLat[k];
        }
      }
      // Light 2-tap smoothing (~100ms) keeps braking Jerk sharp without vibration jitter
      const smLon = gaussianSmooth(rawFusedLon, 2);
      const smLat = gaussianSmooth(rawFusedLat, 2);
      for (let k = 0; k < numGrid; k++) {
        fusedGLon[k] = smLon[k];
        fusedGLat[k] = smLat[k];
      }
    }
  }

  const rawRows = grid.map((g, k) => ({
    utcSec: g.utcSec,
    sats: g.sats,
    lat: g.lat,
    lon: g.lon,
    speedKph: g.speedKph,
    heading: g.heading,
    heightM: g.heightM,
    rpm: 0,
    gearExplicit: null,
    throttlePct: 0,
    brakeRaw: null,
    coolantC: 0,
    intakeC: 0,
    engineLoad: 0,
    gLonRaw: fusedGLon[k],
    gLatRaw: fusedGLat[k],
  }));

  const gpsModel = useGps9 ? 'GPS9' : 'GPS5';
  const sourceLabel = imuCalibrated
    ? `GoPro GPMF (${gpsModel} + Auto-Calibrated IMU)`
    : `GoPro GPMF (${gpsModel})`;

  const payload = finalizeTelemetryRows(rawRows, {
    ...opts,
    fileName: path.basename(mp4Path),
    source: sourceLabel,
    utcDateStarted,
    preSmoothedG: true,
    hasRpmCol: false,
    hasThrottleCol: false,
    hasCoolantCol: false,
    hasIntakeCol: false,
    hasLoadCol: false,
    hasGearCol: false,
    extraMeta: {
      goproStandalone: true,
      goproStats: {
        gpsModel,
        rawGpsPoints: gpsPoints.length,
        imuBlocks: acclBlocks.length,
        imuCalibrated,
        r2Lon,
        r2Lat,
      },
    },
  });

  // Ensure video info reports exact GPMF 0.000s lock
  return {
    payload,
    videoStartUtcSec: baseUtcSec,
    syncMethod: 'gopro-gpmf',
  };
}
