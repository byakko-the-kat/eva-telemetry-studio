import fs from 'node:fs';

/**
 * Built-in Ontario / GTA track definitions (with exact Start/Finish gate coordinates
 * and expected crossing heading range). Any unknown track falls back to automatic
 * start/finish detection on the fastest straightaway.
 */
export const KNOWN_TRACKS = [
  {
    id: 'tmp-cw',
    name: 'TORONTO MOTORSPORTS PARK',
    shortName: 'TMP // CAYUGA CW',
    direction: 'CW',
    // Start/finish line on TMP front straight heading ~339 deg (NNW)
    sfLat: 42.90225,
    sfLon: -79.85768,
    headingDeg: 339,
    headingTol: 45,
    gateRadiusM: 45,
    centerLat: 42.9029,
    centerLon: -79.8560,
    radiusM: 1200,
  },
  {
    id: 'ctmp-ddt',
    name: 'CTMP DRIVER DEVELOPMENT TRACK',
    shortName: 'MOSPORT // DDT',
    direction: 'CW',
    sfLat: 44.0468,
    sfLon: -78.6725,
    headingDeg: 30,
    headingTol: 60,
    gateRadiusM: 50,
    centerLat: 44.0465,
    centerLon: -78.6745,
    radiusM: 1200,
  },
  {
    id: 'ctmp-gp',
    name: 'CANADIAN TIRE MOTORSPORT PARK',
    shortName: 'MOSPORT // GP',
    direction: 'CW',
    sfLat: 44.0484,
    sfLon: -78.6761,
    headingDeg: 185,
    headingTol: 55,
    gateRadiusM: 55,
    centerLat: 44.0510,
    centerLon: -78.6760,
    radiusM: 2500,
  },
];

// Hyundai Elantra N (CN7) 8-speed Wet DCT RPM / (km/h) ratios on 255/35R18 tires
// Verified directly against GX010034.MP4 dashboard cluster:
//   D3 ~ 52.7, D4 ~ 38.5 (5948 RPM @ 155 km/h), D5 ~ 30.4 (5320 RPM @ 175 km/h)
const ELANTRA_N_8DCT_RATIOS = [
  { gear: 1, ratio: 118.0 },
  { gear: 2, ratio: 74.5 },
  { gear: 3, ratio: 52.7 },
  { gear: 4, ratio: 38.5 },
  { gear: 5, ratio: 30.4 },
  { gear: 6, ratio: 24.2 },
  { gear: 7, ratio: 19.8 },
  { gear: 8, ratio: 16.2 },
];

const DEG_TO_RAD = Math.PI / 180;
const EARTH_R = 6371000;

function haversineM(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function angleDiffDeg(a, b) {
  let d = ((a - b + 540) % 360) - 180;
  return d;
}

function parseVboTimeToSec(str) {
  // HHMMSS.mmm UTC
  const clean = str.trim();
  const hh = parseInt(clean.slice(0, 2), 10);
  const mm = parseInt(clean.slice(2, 4), 10);
  const ss = parseFloat(clean.slice(4));
  return hh * 3600 + mm * 60 + ss;
}

/**
 * Simple symmetric Savitzky-Golay / Gaussian-weighted moving average smoother
 * to keep 20Hz derived G-forces crisp without GPS step noise.
 */
function smoothArray(arr, halfWindow = 4) {
  const n = arr.length;
  const out = new Array(n);
  const weights = [];
  let wSumTotal = 0;
  for (let k = -halfWindow; k <= halfWindow; k++) {
    const w = Math.exp(-0.5 * (k / (halfWindow * 0.55)) ** 2);
    weights.push(w);
    wSumTotal += w;
  }
  for (let i = 0; i < n; i++) {
    let acc = 0;
    let wSum = 0;
    for (let k = -halfWindow; k <= halfWindow; k++) {
      const idx = i + k;
      if (idx >= 0 && idx < n) {
        const w = weights[k + halfWindow];
        acc += arr[idx] * w;
        wSum += w;
      }
    }
    out[i] = wSum > 0 ? acc / wSum : arr[i];
  }
  return out;
}

function detectGear(rpm, speedKph, prevGear) {
  if (speedKph < 4) return 0; // N / Standby
  if (rpm < 950) return prevGear || 1;
  const ratio = rpm / speedKph;
  let bestGear = prevGear || 1;
  let bestErr = Infinity;
  for (const g of ELANTRA_N_8DCT_RATIOS) {
    const relErr = Math.abs(ratio - g.ratio) / g.ratio;
    // Slight hysteresis toward previous gear to avoid chatter mid-shift
    const penalty = g.gear === prevGear ? relErr * 0.92 : relErr;
    if (penalty < bestErr) {
      bestErr = penalty;
      bestGear = g.gear;
    }
  }
  if (bestErr > 0.16 && prevGear) return prevGear;
  return bestGear;
}

/**
 * Detect signed line-crossing of a finish gate defined by point (sfLat, sfLon)
 * and forward heading `headingDeg`.
 */
function detectLaps(samples, track) {
  if (samples.length < 40) return { laps: [], refLapIndex: -1 };

  const cosLat = Math.cos(track.sfLat * DEG_TO_RAD);
  const fwdRad = track.headingDeg * DEG_TO_RAD;
  // Unit vector along track forward direction in local ENU meters
  const fx = Math.sin(fwdRad); // East
  const fy = Math.cos(fwdRad); // North

  function toLocalMeters(lat, lon) {
    const x = (lon - track.sfLon) * DEG_TO_RAD * EARTH_R * cosLat;
    const y = (lat - track.sfLat) * DEG_TO_RAD * EARTH_R;
    return { x, y };
  }

  const crossings = [];
  let prevProj = null;
  let prevLatDist = null;
  let lastCrossTime = -1e9;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const { x, y } = toLocalMeters(s.lat, s.lon);
    const along = x * fx + y * fy; // signed distance along forward vector
    const across = Math.abs(-x * fy + y * fx); // perpendicular distance from track centerline

    if (
      prevProj !== null &&
      prevProj < 0 &&
      along >= 0 &&
      Math.min(across, prevLatDist) <= track.gateRadiusM &&
      s.speedKph > 45 &&
      Math.abs(angleDiffDeg(s.heading, track.headingDeg)) <= track.headingTol &&
      s.utcSec - lastCrossTime > 30
    ) {
      const denom = along - prevProj;
      const frac = denom > 1e-6 ? -prevProj / denom : 0;
      const prev = samples[i - 1];
      const crossUtc = prev.utcSec + frac * (s.utcSec - prev.utcSec);
      crossings.push({
        utcSec: crossUtc,
        sampleIndex: i,
        speedKph: prev.speedKph + frac * (s.speedKph - prev.speedKph),
      });
      lastCrossTime = crossUtc;
    }
    prevProj = along;
    prevLatDist = across;
  }

  const laps = [];
  for (let i = 1; i < crossings.length; i++) {
    const startUtc = crossings[i - 1].utcSec;
    const endUtc = crossings[i].utcSec;
    const durationSec = endUtc - startUtc;
    if (durationSec >= 35 && durationSec <= 400) {
      laps.push({
        lapNumber: laps.length + 1,
        startUtc,
        endUtc,
        durationSec,
        startSampleIdx: crossings[i - 1].sampleIndex,
        endSampleIdx: crossings[i].sampleIndex,
        maxSpeedKph: 0,
        maxCoolantC: 0,
      });
    }
  }

  // Assign lapNumber & normalized track distance_m within each lap
  let bestLapIdx = -1;
  let bestDuration = Infinity;
  for (let li = 0; li < laps.length; li++) {
    const lap = laps[li];
    if (lap.durationSec < bestDuration) {
      bestDuration = lap.durationSec;
      bestLapIdx = li;
    }
    let dist = 0;
    // Avoid clobbering the shared boundary sample with the next lap's startSampleIdx
    const endLoopIdx =
      li + 1 < laps.length ? Math.min(lap.endSampleIdx - 1, samples.length - 1) : Math.min(lap.endSampleIdx, samples.length - 1);
    for (let i = lap.startSampleIdx; i <= endLoopIdx; i++) {
      if (i > lap.startSampleIdx) {
        dist += haversineM(
          samples[i - 1].lat,
          samples[i - 1].lon,
          samples[i].lat,
          samples[i].lon
        );
      }
      samples[i].lapNumber = lap.lapNumber;
      samples[i].lapTimeSec = Math.max(0, samples[i].utcSec - lap.startUtc);
      samples[i].lapDistM = dist;
      if (samples[i].speedKph > lap.maxSpeedKph) lap.maxSpeedKph = samples[i].speedKph;
      if (samples[i].coolantC > lap.maxCoolantC) lap.maxCoolantC = samples[i].coolantC;
    }
    // Include final segment distance to exact S/F crossing sample
    if (lap.endSampleIdx > endLoopIdx && lap.endSampleIdx < samples.length) {
      dist += haversineM(
        samples[endLoopIdx].lat,
        samples[endLoopIdx].lon,
        samples[lap.endSampleIdx].lat,
        samples[lap.endSampleIdx].lon
      );
    }
    lap.lengthM = dist;
  }

  // Compute chronological live delta vs the fastest lap completed SO FAR (no future-lap spoilers!).
  // Lap 1 has no completed reference yet (deltaSec = null); Lap 2 races Lap 1; Lap 3 races Lap 2!
  const buildRefLookup = (refLap) => {
    const refPts = [];
    const lastIdx = Math.min(refLap.endSampleIdx - 1, samples.length - 1);
    for (let i = refLap.startSampleIdx; i <= lastIdx; i++) {
      refPts.push({ d: samples[i].lapDistM, t: samples[i].lapTimeSec });
    }
    refPts.push({ d: refLap.lengthM || 1, t: refLap.durationSec });
    const refLen = refLap.lengthM || 1;
    return (normFrac) => {
      const targetD = normFrac * refLen;
      let lo = 0;
      let hi = refPts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (refPts[mid].d < targetD) lo = mid + 1;
        else hi = mid;
      }
      if (lo === 0) return refPts[0].t;
      const p0 = refPts[lo - 1];
      const p1 = refPts[lo];
      const span = p1.d - p0.d;
      const f = span > 1e-6 ? (targetD - p0.d) / span : 0;
      return p0.t + f * (p1.t - p0.t);
    };
  };

  let runningBestLap = null;
  for (let li = 0; li < laps.length; li++) {
    const lap = laps[li];
    const endLoopIdx =
      li + 1 < laps.length ? Math.min(lap.endSampleIdx - 1, samples.length - 1) : Math.min(lap.endSampleIdx, samples.length - 1);

    if (!runningBestLap) {
      lap.deltaVsPrevBest = null;
      for (let i = lap.startSampleIdx; i <= endLoopIdx; i++) {
        samples[i].deltaSec = null;
      }
    } else {
      const lookupRefTime = buildRefLookup(runningBestLap);
      const lapLen = lap.lengthM || runningBestLap.lengthM || 1;
      lap.deltaVsPrevBest = lap.durationSec - runningBestLap.durationSec;
      for (let i = lap.startSampleIdx; i <= endLoopIdx; i++) {
        const frac = Math.min(1, Math.max(0, samples[i].lapDistM / lapLen));
        samples[i].deltaSec = samples[i].lapTimeSec - lookupRefTime(frac);
      }
    }

    if (!runningBestLap || lap.durationSec < runningBestLap.durationSec) {
      runningBestLap = lap;
    }
  }

  return { laps, bestLapIndex: bestLapIdx, crossings };
}

function detectTrack(samples, fileName) {
  const moving = samples.filter((s) => s.speedKph > 30);
  const samplePt = moving[Math.floor(moving.length / 2)] || samples[0];
  if (!samplePt) return KNOWN_TRACKS[0];

  for (const t of KNOWN_TRACKS) {
    if (haversineM(samplePt.lat, samplePt.lon, t.centerLat, t.centerLon) <= t.radiusM) {
      return t;
    }
  }

  // Fallback: auto-detect S/F at the highest-speed point on track
  let maxSpdPt = samplePt;
  for (const s of moving) {
    if (s.speedKph > maxSpdPt.speedKph) maxSpdPt = s;
  }
  const cleanName = (fileName || 'TRACK DAY')
    .replace(/\.vbo$/i, '')
    .replace(/^dragylap_\d+_\d+_/i, '')
    .toUpperCase();
  return {
    id: 'custom',
    name: cleanName || 'CUSTOM CIRCUIT',
    shortName: cleanName || 'CIRCUIT',
    direction: 'CW',
    sfLat: maxSpdPt.lat,
    sfLon: maxSpdPt.lon,
    headingDeg: maxSpdPt.heading,
    headingTol: 50,
    gateRadiusM: 50,
    centerLat: samplePt.lat,
    centerLon: samplePt.lon,
    radiusM: 5000,
  };
}

export function parseVboFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);

  let colNames = [];
  let dataStart = -1;
  const comments = [];
  let utcDateStarted = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '[column names]' && i + 1 < lines.length) {
      colNames = lines[i + 1].trim().split(/\s+/);
    } else if (line === '[comments]') {
      for (let j = i + 1; j < lines.length && !lines[j].startsWith('['); j++) {
        const c = lines[j].trim();
        if (c) {
          comments.push(c);
          if (c.toLowerCase().startsWith('utc date started:')) {
            utcDateStarted = c.split(':').slice(1).join(':').trim();
          }
        }
      }
    } else if (line === '[data]') {
      dataStart = i + 1;
      break;
    }
  }

  if (dataStart < 0 || colNames.length === 0) {
    throw new Error('Invalid VBO file: missing [column names] or [data]');
  }

  const colIdx = Object.fromEntries(colNames.map((c, idx) => [c.toLowerCase(), idx]));
  const rawRows = [];

  for (let i = dataStart; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length < colNames.length) continue;

    const utcSec = parseVboTimeToSec(parts[colIdx['time']]);
    // Standard VBOX .vbo format: lat in minutes North (+), long in minutes West (+)
    const latMin = parseFloat(parts[colIdx['lat']]);
    const lonMin = parseFloat(parts[colIdx['long']]);
    const lat = latMin / 60.0;
    const lon = -lonMin / 60.0;
    const speedKph = parseFloat(parts[colIdx['velocity']] ?? '0');
    const heading = parseFloat(parts[colIdx['heading']] ?? '0');
    const heightM = parseFloat(parts[colIdx['height']] ?? '0');
    const sats = parseInt(parts[colIdx['sats']] ?? '0', 10);

    const rpm = colIdx['rpm-obd'] !== undefined ? parseFloat(parts[colIdx['rpm-obd']]) : 0;
    const speedObd = colIdx['speed-obd'] !== undefined ? parseFloat(parts[colIdx['speed-obd']]) : speedKph;
    const throttleRaw =
      colIdx['acceleration-obd'] !== undefined
        ? parseFloat(parts[colIdx['acceleration-obd']])
        : colIdx['throttle-obd'] !== undefined
          ? parseFloat(parts[colIdx['throttle-obd']])
          : 0;
    const brakeRaw =
      colIdx['brake-obd'] !== undefined ? parseFloat(parts[colIdx['brake-obd']]) : null;
    const coolantC =
      colIdx['coolant_temp-obd'] !== undefined ? parseFloat(parts[colIdx['coolant_temp-obd']]) : 0;
    const intakeC =
      colIdx['intake_temp-obd'] !== undefined ? parseFloat(parts[colIdx['intake_temp-obd']]) : 0;
    const engineLoad =
      colIdx['engine_load-obd'] !== undefined ? parseFloat(parts[colIdx['engine_load-obd']]) : 0;

    rawRows.push({
      utcSec,
      sats,
      lat,
      lon,
      speedKph,
      heading,
      heightM,
      rpm,
      speedObd,
      throttleRaw,
      brakeRaw,
      coolantC,
      intakeC,
      engineLoad,
    });
  }

  // Calibrate OBD absolute throttle position (Hyundai CN7 sits ~14.1% idle -> ~82.7% WOT)
  const thrVals = rawRows.map((r) => r.throttleRaw).filter((v) => !Number.isNaN(v));
  const thrSorted = [...thrVals].sort((a, b) => a - b);
  const thrMin = thrSorted[Math.floor(thrSorted.length * 0.02)] ?? 14.1;
  const thrMax = thrSorted[Math.floor(thrSorted.length * 0.995)] ?? 82.7;
  const thrSpan = Math.max(10, thrMax - thrMin);

  // Compute raw longitudinal and lateral G from 20Hz GPS speed + heading kinematics
  const rawGLon = new Array(rawRows.length).fill(0);
  const rawGLat = new Array(rawRows.length).fill(0);
  const G_ACCEL = 9.80665;

  for (let i = 1; i < rawRows.length - 1; i++) {
    const prev = rawRows[i - 1];
    const curr = rawRows[i];
    const next = rawRows[i + 1];
    const dt = next.utcSec - prev.utcSec;
    if (dt > 0.01 && dt < 0.5) {
      const v0 = prev.speedKph / 3.6;
      const v1 = next.speedKph / 3.6;
      const vMid = curr.speedKph / 3.6;
      // Longitudinal acceleration (positive = accelerating, negative = braking)
      rawGLon[i] = Math.max(-2.2, Math.min(1.5, (v1 - v0) / dt / G_ACCEL));

      // Lateral acceleration = v * omega (positive = turning right -> G pushes left; sign convention: +right corner)
      if (vMid > 3.0) {
        const dHdgDeg = angleDiffDeg(next.heading, prev.heading);
        const omega = (dHdgDeg * DEG_TO_RAD) / dt;
        rawGLat[i] = Math.max(-2.2, Math.min(2.2, (vMid * omega) / G_ACCEL));
      }
    }
  }

  // Smooth G-forces cleanly (20Hz -> ~0.2s Gaussian kernel)
  const gLonSmooth = smoothArray(rawGLon, 4);
  const gLatSmooth = smoothArray(rawGLat, 5);

  // Build normalized telemetry samples
  let prevGear = 0;
  let rawGears = new Array(rawRows.length);
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    prevGear = detectGear(r.rpm, r.speedKph, prevGear);
    rawGears[i] = prevGear;
  }
  // Median filter (radius 2 = 100ms) on gear to eliminate transient clutch-slip blips
  const smoothGears = rawGears.map((g, i) => {
    const win = [];
    for (let k = Math.max(0, i - 2); k <= Math.min(rawGears.length - 1, i + 2); k++) {
      win.push(rawGears[k]);
    }
    win.sort((a, b) => a - b);
    return win[Math.floor(win.length / 2)];
  });

  const samples = rawRows.map((r, i) => {
    const throttlePct = Math.max(0, Math.min(100, ((r.throttleRaw - thrMin) / thrSpan) * 100));
    const gLon = gLonSmooth[i];
    const gLat = gLatSmooth[i];

    // If explicit brake OBD exists use it; otherwise derive responsive brake intensity from decel G
    // when off-throttle (typical Paragon BBK hard stop at TMP peaks around -1.15G)
    let brakePct = 0;
    if (r.brakeRaw !== null) {
      brakePct = Math.max(0, Math.min(100, r.brakeRaw));
    } else if (throttlePct < 12 && gLon < -0.14 && r.speedKph > 8) {
      brakePct = Math.max(0, Math.min(100, ((-gLon - 0.14) / 1.05) * 100));
    }

    return {
      utcSec: r.utcSec,
      sats: r.sats,
      lat: r.lat,
      lon: r.lon,
      speedKph: r.speedKph,
      heading: r.heading,
      heightM: r.heightM,
      rpm: r.rpm,
      gear: smoothGears[i],
      throttlePct,
      brakePct,
      brakeDerived: r.brakeRaw === null,
      gLon,
      gLat,
      coolantC: r.coolantC,
      intakeC: r.intakeC,
      engineLoad: r.engineLoad,
      lapNumber: 0,
      lapTimeSec: 0,
      lapDistM: 0,
      deltaSec: 0,
    };
  });

  const track = detectTrack(samples, filePath.split('/').pop());
  const { laps, bestLapIndex } = detectLaps(samples, track);

  // Extract clean track outline from best lap (or all moving samples) with speed & gLon for thermal map coloring
  let outlineSamples = [];
  if (bestLapIndex >= 0) {
    const refLap = laps[bestLapIndex];
    for (let i = refLap.startSampleIdx; i <= refLap.endSampleIdx; i += 2) {
      outlineSamples.push({
        lat: samples[i].lat,
        lon: samples[i].lon,
        speedKph: samples[i].speedKph,
        gLon: samples[i].gLon,
      });
    }
  } else {
    const moving = samples.filter((s) => s.speedKph > 25);
    const step = Math.max(1, Math.floor(moving.length / 400));
    for (let i = 0; i < moving.length; i += step) {
      outlineSamples.push({
        lat: moving[i].lat,
        lon: moving[i].lon,
        speedKph: moving[i].speedKph,
        gLon: moving[i].gLon,
      });
    }
  }

  // Compute bounding box of track outline
  let minLat = Infinity,
    maxLat = -Infinity,
    minLon = Infinity,
    maxLon = -Infinity;
  for (const p of outlineSamples) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }

  return {
    meta: {
      source: 'Dragy Lap VBO',
      utcDateStarted,
      comments,
      sampleCount: samples.length,
      startUtcSec: samples[0]?.utcSec ?? 0,
      endUtcSec: samples[samples.length - 1]?.utcSec ?? 0,
      durationSec: (samples[samples.length - 1]?.utcSec ?? 0) - (samples[0]?.utcSec ?? 0),
      throttleCalibration: { min: thrMin, max: thrMax },
      maxSpeedKph: Math.max(...samples.map((s) => s.speedKph)),
      maxRpm: Math.max(...samples.map((s) => s.rpm)),
      maxCoolantC: Math.max(...samples.map((s) => s.coolantC)),
      maxIntakeC: Math.max(...samples.map((s) => s.intakeC)),
    },
    track: {
      ...track,
      bounds: { minLat, maxLat, minLon, maxLon },
      outline: outlineSamples,
    },
    laps,
    bestLapIndex,
    samples,
  };
}
