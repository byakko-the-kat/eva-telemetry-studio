import fs from 'node:fs';
import path from 'node:path';
import { KNOWN_TRACKS } from './tracks-db.js';

export { KNOWN_TRACKS };

// Generic fallback ratios ONLY used when a clip is too short (<30 moving samples) to cluster gears automatically
const GENERIC_FALLBACK_RATIOS = [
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

export function computeBearingDeg(lat1, lon1, lat2, lon2) {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) / DEG_TO_RAD) + 360) % 360;
}

function parseVboTimeToSec(str) {
  if (!str) return NaN;
  // HHMMSS.mmm UTC
  const clean = str.trim();
  if (clean.length < 6) return NaN;
  const hh = parseInt(clean.slice(0, 2), 10);
  const mm = parseInt(clean.slice(2, 4), 10);
  const ss = parseFloat(clean.slice(4));
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || !Number.isFinite(ss)) return NaN;
  return hh * 3600 + mm * 60 + ss;
}

/**
 * Unwrap UTC midnight rollover (e.g. 86399.95 -> 0.00) into strictly monotonic seconds.
 */
function unwrapUtcSeconds(rows) {
  let dayOffset = 0;
  let prevUtc = null;
  for (const r of rows) {
    let t = r.utcSec + dayOffset;
    if (prevUtc !== null && t < prevUtc - 43200) {
      dayOffset += 86400;
      t = r.utcSec + dayOffset;
    }
    r.utcSec = t;
    prevUtc = t;
  }
}

function safeMaxField(arr, getter, fallback = 0) {
  let m = -Infinity;
  for (let i = 0; i < arr.length; i++) {
    const v = getter(arr[i]);
    if (Number.isFinite(v) && v > m) m = v;
  }
  return m === -Infinity ? fallback : m;
}

function computeTrackBounds(outlineSamples) {
  if (!outlineSamples.length) {
    return { minLat: 0, maxLat: 0, minLon: 0, maxLon: 0 };
  }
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
  return { minLat, maxLat, minLon, maxLon };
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

/**
 * Vehicle-agnostic automatic gear ratio discovery!
 * Clusters log(RPM / speedKph) density peaks across the session to learn the exact
 * gear ratios of ANY vehicle (5MT, 6MT, 7PDK, 8DCT, 10AT, any tire size or final drive)
 * with zero manual configuration.
 */
function inferGearRatiosFromRows(rows, getSpeedKph, getRpm) {
  const minLog = Math.log(10);
  const maxLog = Math.log(280);
  const binW = 0.014;
  const numBins = Math.ceil((maxLog - minLog) / binW);
  const hist = new Float64Array(numBins);
  const logSamples = [];

  for (let i = 0; i < rows.length; i++) {
    const spd = getSpeedKph(rows[i]);
    const rpm = getRpm(rows[i]);
    if (spd >= 15 && rpm >= 1500) {
      const r = rpm / spd;
      if (r >= 10 && r <= 280) {
        const lr = Math.log(r);
        const bi = Math.min(numBins - 1, Math.max(0, Math.floor((lr - minLog) / binW)));
        hist[bi] += 1;
        logSamples.push(lr);
      }
    }
  }

  if (logSamples.length < 40) return GENERIC_FALLBACK_RATIOS;

  // Light 3-tap Gaussian smoothing over histogram
  const smooth = new Float64Array(numBins);
  for (let i = 0; i < numBins; i++) {
    const l = i > 0 ? hist[i - 1] : 0;
    const c = hist[i];
    const r = i + 1 < numBins ? hist[i + 1] : 0;
    smooth[i] = l * 0.25 + c * 0.5 + r * 0.25;
  }

  // Extract local density maxima
  const minPeakCount = Math.max(6, logSamples.length * 0.005);
  const rawPeaks = [];
  for (let i = 1; i < numBins - 1; i++) {
    if (smooth[i] >= minPeakCount && smooth[i] >= smooth[i - 1] && smooth[i] > smooth[i + 1]) {
      const centerLog = minLog + (i + 0.5) * binW;
      // Refine peak center with local weighted mean inside ±0.032 log-window
      let sum = 0;
      let cnt = 0;
      for (let k = Math.max(0, i - 2); k <= Math.min(numBins - 1, i + 2); k++) {
        const w = hist[k];
        sum += w * (minLog + (k + 0.5) * binW);
        cnt += w;
      }
      const refinedLog = cnt > 0 ? sum / cnt : centerLog;
      rawPeaks.push({ logR: refinedLog, ratio: Math.exp(refinedLog), score: smooth[i], mass: cnt });
    }
  }

  // Non-maximum suppression: adjacent transmission gears are always separated by >= ~1.16x (ln 1.16 ≈ 0.148)
  rawPeaks.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const pk of rawPeaks) {
    if (kept.every((k) => Math.abs(k.logR - pk.logR) >= 0.148)) {
      kept.push(pk);
    }
  }

  // Single-speed / EV gearbox: one dominant tight peak accounting for >= 55% of moving samples
  if (kept.length === 1 && kept[0].mass >= logSamples.length * 0.55) {
    return [{ gear: 1, ratio: Number(kept[0].ratio.toFixed(2)) }];
  }

  if (kept.length < 2) return GENERIC_FALLBACK_RATIOS;

  // Sort descending (highest RPM/speed = lowest gear)
  kept.sort((a, b) => b.ratio - a.ratio);

  // If driver stayed in gears 2..N on track and never used 1st gear above 15 km/h:
  // real 1st->2nd jumps are typically >= 1.50x while 2nd->3rd are ~1.30-1.45x, so gate on step ratio
  // to avoid shifting tall-geared 5MT/6MT/diesel cars that DID record 1st gear!
  const topStep = kept[0].ratio / kept[1].ratio;
  if (kept[0].ratio < 82 && topStep < 1.48 && kept.length < 10) {
    const estStep = Math.min(1.62, Math.max(1.42, topStep * 1.12));
    const prevR = kept[0].ratio * estStep;
    kept.unshift({ logR: Math.log(prevR), ratio: prevR, score: 0, synthetic: true });
  }

  return kept.slice(0, 10).map((p, idx) => ({
    gear: idx + 1,
    ratio: Number(p.ratio.toFixed(2)),
  }));
}

function detectGear(rpm, speedKph, prevGear, ratios = GENERIC_FALLBACK_RATIOS) {
  if (speedKph < 4) return 0; // N / Standby
  if (!Number.isFinite(rpm) || rpm <= 0) return 0; // No OBD RPM channel available
  if (rpm < 950) return prevGear || 1;
  const ratio = rpm / speedKph;
  let bestGear = prevGear || 1;
  let bestErr = Infinity;
  for (const g of ratios) {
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

function computeSuggestedRedline(maxRpm) {
  if (!Number.isFinite(maxRpm) || maxRpm < 3500) return 6500;
  const raw = Math.round((maxRpm * 0.96) / 50) * 50;
  return Math.max(4500, Math.min(10500, raw));
}

/**
 * Detect signed line-crossing of a finish gate defined by point (sfLat, sfLon)
 * and forward heading `headingDeg`.
 */
function detectLaps(samples, track) {
  for (let i = 0; i < samples.length; i++) {
    samples[i].lapNumber = 0;
    samples[i].lapTimeSec = 0;
    samples[i].lapDistM = 0;
    samples[i].deltaSec = null;
  }
  if (samples.length < 40) return { laps: [], bestLapIndex: -1, crossings: [] };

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
    // Allow up to 900s (15 min) to support Nürburgring Nordschleife and long hillclimbs
    if (durationSec >= 35 && durationSec <= 900) {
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

  // Assign lapNumber, normalized track distance_m, and detect pit-stop / slow out-laps
  for (let li = 0; li < laps.length; li++) {
    const lap = laps[li];
    lap.maxOilTempC = null;
    let dist = 0;
    let slowSec = 0;
    // Avoid clobbering the shared boundary sample with the next lap's startSampleIdx
    const endLoopIdx =
      li + 1 < laps.length ? Math.min(lap.endSampleIdx - 1, samples.length - 1) : Math.min(lap.endSampleIdx, samples.length - 1);
    for (let i = lap.startSampleIdx; i <= endLoopIdx; i++) {
      if (i > lap.startSampleIdx) {
        const dt = samples[i].utcSec - samples[i - 1].utcSec;
        dist += haversineM(
          samples[i - 1].lat,
          samples[i - 1].lon,
          samples[i].lat,
          samples[i].lon
        );
        if (dt > 0 && dt < 5 && samples[i].speedKph < 8) slowSec += dt;
      }
      samples[i].lapNumber = lap.lapNumber;
      samples[i].lapTimeSec = Math.max(0, samples[i].utcSec - lap.startUtc);
      samples[i].lapDistM = dist;
      if (samples[i].speedKph > lap.maxSpeedKph) lap.maxSpeedKph = samples[i].speedKph;
      if (Number.isFinite(samples[i].coolantC) && samples[i].coolantC > lap.maxCoolantC) {
        lap.maxCoolantC = samples[i].coolantC;
      }
      if (Number.isFinite(samples[i].oilTempC) && (lap.maxOilTempC === null || samples[i].oilTempC > lap.maxOilTempC)) {
        lap.maxOilTempC = samples[i].oilTempC;
      }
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
    lap.slowSec = slowSec;
    lap.isPitOrSlow = slowSec >= 12;
  }

  // Flag abnormally slow outlier laps (>1.65x median flying lap) as pit/cooldown laps so they don't skew PB deltas
  const cleanDurs = laps.filter((l) => !l.isPitOrSlow).map((l) => l.durationSec).sort((a, b) => a - b);
  if (cleanDurs.length >= 2) {
    const medianDur = cleanDurs[Math.floor(cleanDurs.length / 2)];
    for (const lap of laps) {
      if (!lap.isPitOrSlow && lap.durationSec > medianDur * 1.65) {
        lap.isPitOrSlow = true;
      }
    }
  }

  // Find best flying lap (fallback to absolute fastest if all laps were flagged slow)
  let bestLapIdx = -1;
  let bestDuration = Infinity;
  for (let li = 0; li < laps.length; li++) {
    if (laps[li].isPitOrSlow) continue;
    if (laps[li].durationSec < bestDuration) {
      bestDuration = laps[li].durationSec;
      bestLapIdx = li;
    }
  }
  if (bestLapIdx === -1) {
    for (let li = 0; li < laps.length; li++) {
      if (laps[li].durationSec < bestDuration) {
        bestDuration = laps[li].durationSec;
        bestLapIdx = li;
      }
    }
  }

  // Compute chronological live delta vs the fastest flying lap completed SO FAR (no future-lap spoilers!).
  // Lap 1 (or pit/out-laps) never poison future live deltas.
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

    if (!runningBestLap || lap.isPitOrSlow) {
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

    if (!lap.isPitOrSlow && (!runningBestLap || lap.durationSec < runningBestLap.durationSec)) {
      runningBestLap = lap;
    }
  }

  return { laps, bestLapIndex: bestLapIdx, crossings };
}

function detectTrack(samples, fileName) {
  const moving = samples.filter((s) => s.speedKph > 30);
  const samplePt = moving[Math.floor(moving.length / 2)] || samples[0];
  if (!samplePt) return KNOWN_TRACKS[0];

  // Collect ALL nearby known circuits (handles overlapping facilities like CTMP GP vs DDT)
  const candidates = KNOWN_TRACKS.filter(
    (t) => haversineM(samplePt.lat, samplePt.lon, t.centerLat, t.centerLon) <= t.radiusM
  );
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    // Score each candidate by real S/F gate passes + proximity of session centroid to track center
    let sumLat = 0;
    let sumLon = 0;
    const centroidSrc = moving.length ? moving : samples;
    for (const s of centroidSrc) {
      sumLat += s.lat;
      sumLon += s.lon;
    }
    const meanLat = sumLat / centroidSrc.length;
    const meanLon = sumLon / centroidSrc.length;

    let bestTrack = candidates[0];
    let bestScore = -Infinity;
    for (const t of candidates) {
      const { crossings } = detectLaps(samples, t);
      const centerDist = haversineM(meanLat, meanLon, t.centerLat, t.centerLon);
      const score = crossings.length * 10000 - centerDist;
      if (score > bestScore) {
        bestScore = score;
        bestTrack = t;
      }
    }
    return bestTrack;
  }

  // Fallback: auto-detect S/F at the highest-speed point on track
  let maxSpdPt = samplePt;
  for (const s of moving) {
    if (s.speedKph > maxSpdPt.speedKph) maxSpdPt = s;
  }
  const cleanName = (fileName || 'TRACK DAY')
    .replace(/\.(vbo|csv|gpx|mp4|mov)$/i, '')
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

function pickAutoStraightSf(samples) {
  const moving = samples.filter((s) => s.speedKph > 35);
  if (!moving.length) return null;
  let maxSpdPt = moving[0];
  for (const s of moving) {
    if (s.speedKph > maxSpdPt.speedKph) maxSpdPt = s;
  }
  return {
    sfLat: maxSpdPt.lat,
    sfLon: maxSpdPt.lon,
    headingDeg: maxSpdPt.heading,
    headingTol: 55,
    gateRadiusM: 50,
  };
}

function resolveBestSfForTrack(samples, track, fileLapTimingSf = null) {
  // Priority while preserving the matched circuit name:
  // 1. Verified built-in S/F gate (when !autoSf) if it detects >= 1 valid lap
  // 2. Embedded VBO [laptiming] Start gate (works on custom, autoSf, AND reverse/sub-layout fixed tracks!)
  // 3. Auto-detected fastest straightaway fallback when no valid lap was found yet
  const base = { ...track };

  if (!base.autoSf && base.id !== 'custom') {
    const res = detectLaps(samples, base);
    if (res.laps.length >= 1) return base;
  }

  if (fileLapTimingSf) {
    let sinSum = 0;
    let cosSum = 0;
    let nearCount = 0;
    let bestHdg = base.headingDeg;
    let bestD = Infinity;
    for (const s of samples) {
      if (s.speedKph < 25) continue;
      const d = haversineM(s.lat, s.lon, fileLapTimingSf.lat, fileLapTimingSf.lon);
      if (d < 35 && s.speedKph >= 50) {
        const rad = s.heading * DEG_TO_RAD;
        sinSum += Math.sin(rad);
        cosSum += Math.cos(rad);
        nearCount++;
      }
      if (d < bestD) {
        bestD = d;
        bestHdg = s.heading;
      }
    }
    const resolvedHdg =
      nearCount > 0 ? ((Math.atan2(sinSum, cosSum) / DEG_TO_RAD) + 360) % 360 : bestHdg;
    const trialFile = { ...base, sfLat: fileLapTimingSf.lat, sfLon: fileLapTimingSf.lon, headingDeg: resolvedHdg };
    const res = detectLaps(samples, trialFile);
    if (res.laps.length >= 1) return trialFile;
    if (base.id === 'custom' || base.autoSf) {
      // Even on a single/partial lap clip, prefer the file's real [laptiming] gate if crossed once
      if (res.crossings.length >= 1) return trialFile;
    }
  }

  // Fallback for sub-layouts / reverse direction / autoSf circuits: lock onto the fastest straightaway
  const autoGate = pickAutoStraightSf(samples);
  if (autoGate) {
    const autoTrack = { ...base, ...autoGate };
    const res = detectLaps(samples, autoTrack);
    if (res.laps.length >= 1) return autoTrack;
  }
  return base;
}

function extractTrackOutline(samples, laps, bestLapIndex) {
  const outlineSamples = [];
  if (bestLapIndex >= 0 && laps[bestLapIndex]) {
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
  return outlineSamples;
}

/**
 * Recompute laps, bestLapIndex, track outline, and sample lap fields in-place
 * using an updated Start/Finish gate (e.g. from the Studio's "Set S/F Gate" button).
 */
export function recomputeLapsForPayload(payload, customSf = null) {
  const samples = payload.samples || [];
  for (const s of samples) {
    s.lapNumber = 0;
    s.lapTimeSec = 0;
    s.lapDistM = 0;
    s.deltaSec = null;
  }

  const baseTrack = payload._baseTrack || payload.track;
  const nextTrack = customSf
    ? {
        ...baseTrack,
        sfLat: customSf.lat,
        sfLon: customSf.lon,
        headingDeg: Number.isFinite(customSf.headingDeg) ? customSf.headingDeg : baseTrack.headingDeg,
        headingTol: 55,
        gateRadiusM: 45,
        customSf: true,
      }
    : { ...baseTrack, customSf: false };

  const { laps, bestLapIndex } = detectLaps(samples, nextTrack);
  const outlineSamples = extractTrackOutline(samples, laps, bestLapIndex);
  const bounds = computeTrackBounds(outlineSamples);

  payload.track = { ...nextTrack, bounds, outline: outlineSamples };
  payload.laps = laps;
  payload.bestLapIndex = bestLapIndex;
  return payload;
}

function parseVboLapTimingRaw(lines, startIdx) {
  // RaceLogic VBOX uses (lonMinWest, latMinNorth); RaceBox uses (latMinNorth, lonMinWest).
  // Capture raw pair averages and disambiguate against actual session GPS coordinates later!
  for (let j = startIdx + 1; j < lines.length && !lines[j].trim().startsWith('['); j++) {
    const l = lines[j].trim();
    if (!/^start\b/i.test(l)) continue;
    const nums = l.match(/[+-]?\d+(?:\.\d+)?/g);
    if (nums && nums.length >= 4) {
      const a0 = parseFloat(nums[0]);
      const a1 = parseFloat(nums[1]);
      const b0 = parseFloat(nums[2]);
      const b1 = parseFloat(nums[3]);
      if ([a0, a1, b0, b1].every(Number.isFinite)) {
        return { m0: (a0 + b0) / 120.0, m1: (a1 + b1) / 120.0 };
      }
    }
  }
  return null;
}

function resolveVboLapTimingSf(rawGate, samples) {
  if (!rawGate || !samples.length) return null;
  const ref = samples[Math.floor(samples.length / 2)];
  const candidates = [
    { lat: rawGate.m1, lon: -rawGate.m0 }, // Standard Racelogic VBOX (lonW, latN)
    { lat: rawGate.m0, lon: -rawGate.m1 }, // RaceBox (latN, lonW)
    { lat: rawGate.m0, lon: rawGate.m1 },  // Signed (lat, lon)
    { lat: rawGate.m1, lon: rawGate.m0 },  // Signed (lon, lat)
  ];
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (Math.abs(c.lat) > 90 || Math.abs(c.lon) > 180) continue;
    if (Math.abs(c.lat) < 1e-5 && Math.abs(c.lon) < 1e-5) continue;
    const d = haversineM(ref.lat, ref.lon, c.lat, c.lon);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best && bestDist <= 8000 ? best : null;
}

function convertTempToC(val, unitHint = '') {
  if (!Number.isFinite(val)) return null;
  if (/°f|\bf\b|fahrenheit/i.test(unitHint)) return ((val - 32) * 5) / 9;
  return val;
}

function convertPressureToBar(val, unitHint = '') {
  if (!Number.isFinite(val)) return null;
  const u = String(unitHint || '').toLowerCase();
  if (u.includes('psi')) return val * 0.0689476;
  if (u.includes('mbar') || u.includes('hpa')) return val * 0.001;
  if (u.includes('kpa')) return val * 0.01;
  return val; // default bar
}

function convertMapToBoostBar(val, unitHint = '') {
  if (!Number.isFinite(val)) return null;
  const u = String(unitHint || '').toLowerCase();
  let kpa = val;
  if (u.includes('psi')) kpa = val * 6.89476;
  else if (u.includes('mbar') || u.includes('hpa')) kpa = val * 0.1;
  else if (u.includes('bar')) kpa = val * 100.0;
  // Gauge boost in bar relative to 1 atm (101.325 kPa)
  return (kpa - 101.325) / 100.0;
}

export function parseVboFile(filePath, opts = {}) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);

  let colNames = [];
  let headerLines = [];
  let channelUnitLines = [];
  let dataStart = -1;
  const comments = [];
  let utcDateStarted = '';
  let venueName = '';
  let rawLapTimingGate = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const lower = line.toLowerCase();
    if (lower === '[header]') {
      for (let j = i + 1; j < lines.length && !lines[j].trim().startsWith('['); j++) {
        const h = lines[j].trim();
        if (h) headerLines.push(h);
      }
    } else if (lower === '[channel units]') {
      for (let j = i + 1; j < lines.length && !lines[j].trim().startsWith('['); j++) {
        const u = lines[j].trim();
        if (u) channelUnitLines.push(u);
      }
    } else if (lower === '[column names]' && i + 1 < lines.length) {
      colNames = lines[i + 1].trim().split(/\s+/);
    } else if (lower === '[laptiming]') {
      rawLapTimingGate = parseVboLapTimingRaw(lines, i);
    } else if (lower === '[comments]') {
      for (let j = i + 1; j < lines.length && !lines[j].trim().startsWith('['); j++) {
        const c = lines[j].trim();
        if (c) {
          comments.push(c);
          if (/^utc date started\s*:/i.test(c)) {
            utcDateStarted = c.split(':').slice(1).join(':').trim();
          } else if (/^venue\s*:/i.test(c)) {
            venueName = c.split(':').slice(1).join(':').trim();
          }
        }
      }
    } else if (lower === '[data]') {
      dataStart = i + 1;
      break;
    }
  }

  if (dataStart < 0 || colNames.length === 0) {
    throw new Error('Invalid VBO file: missing [column names] or [data]');
  }

  const lowerCols = colNames.map((c) => c.toLowerCase());
  const colIdx = Object.fromEntries(lowerCols.map((c, idx) => [c, idx]));

  // Map optional unit string per column index (VBOX HD2 writes 1 unit/line in [channel units],
  // omitting the standard GPS/AVI metadata columns when channelUnitLines.length < colNames.length)
  const STANDARD_VBO_NO_UNIT_COLS = new Set([
    'sats', 'satellites', 'time', 'lat', 'latitude', 'long', 'lng', 'longitude',
    'velocity', 'heading', 'height', 'vert-vel', 'avifileindex', 'avitime',
  ]);
  const unitByIdx = {};
  if (channelUnitLines.length === 1 && channelUnitLines[0].includes(' ')) {
    const toks = channelUnitLines[0].split(/\s+/);
    toks.forEach((u, idx) => { unitByIdx[idx] = u; });
  } else if (channelUnitLines.length === colNames.length) {
    channelUnitLines.forEach((u, idx) => { unitByIdx[idx] = u; });
  } else if (channelUnitLines.length > 0) {
    const customIndices = [];
    for (let idx = 0; idx < lowerCols.length; idx++) {
      if (!STANDARD_VBO_NO_UNIT_COLS.has(lowerCols[idx])) customIndices.push(idx);
    }
    if (customIndices.length === channelUnitLines.length) {
      for (let k = 0; k < customIndices.length; k++) {
        unitByIdx[customIndices[k]] = channelUnitLines[k];
      }
    } else {
      const offset = Math.max(0, colNames.length - channelUnitLines.length);
      channelUnitLines.forEach((u, idx) => { unitByIdx[idx + offset] = u; });
    }
  }

  const findVboCol = (...names) => {
    for (const n of names) {
      if (typeof n === 'string') {
        if (colIdx[n] !== undefined) return colIdx[n];
      } else if (n instanceof RegExp) {
        const idx = lowerCols.findIndex((c) => n.test(c));
        if (idx >= 0) return idx;
      }
    }
    return -1;
  };

  const cTime = findVboCol('time');
  const cLat = findVboCol('lat', 'latitude');
  const cLon = findVboCol('long', 'lng', 'longitude');
  if (cTime < 0 || cLat < 0 || cLon < 0) {
    throw new Error('Invalid VBO file: missing required time/lat/long columns.');
  }

  const cVel = findVboCol('velocity', 'speed', 'indicated_vehicle_speed', 'speed-obd');
  const cHead = findVboCol('heading', 'bearing', 'course');
  const cHeight = findVboCol('height', 'altitude', 'alt');
  const cSats = findVboCol('sats', 'satellites');
  const cGLon = findVboCol('longacc', 'longacc-calc', 'indicated_longitudinal_acceleration', 'longitudinal_acc');
  const cGLat = findVboCol('latacc', 'latacc-calc', 'indicated_lateral_acceleration', 'lateral_acc');

  const cRpm = findVboCol('rpm-obd', 'rpm', 'engine_speed', 'engine_rpm', /^rpm/);
  const cThr = findVboCol(
    'throttle-obd',
    'throttle_position',
    'acceleration-obd',
    'throttle',
    'accelerator',
    'tps',
    'pps',
    'aps'
  );
  const cBrkPos = findVboCol('brake-obd', 'brake_position', 'brake');
  const cBrkPress = findVboCol('brake_pressure-obd', 'brake_pressure', 'brake_press', 'brake_press_(calc)');
  const cCool = findVboCol('coolant_temp-obd', 'coolant_temperature', 'coolant_temp', 'coolant', 'water_temp', 'water_temp_(calc)', 'ect');
  const cIntk = findVboCol('intake_temp-obd', 'intake_air_temp', 'intake_temp', 'intake', 'iat');
  const cLoad = findVboCol('engine_load-obd', 'engine_load', 'load');
  const cGear = findVboCol('gear-obd', 'gear');
  const cOilTemp = findVboCol('engine_oil_temp-obd', 'oil_temperature', 'engine_oil_temp', 'oil_temp', 'oil_temp_(calc)', 'eot');
  const cOilPress = findVboCol('oil_pressure-obd', 'oil_pressure', 'oil_press', 'oil_press_(calc)', 'eop');
  const cBoost = findVboCol('boost-obd', 'boost_pressure-obd', 'boost_pressure', 'turbo_boost', 'turbo_pressure', 'boost');
  const cMap = findVboCol('map-obd', 'intake_manifold_pressure-obd', 'intake_manifold_pressure', 'manifold_pressure', 'map_kpa', 'map');
  const cTransTemp = findVboCol('trans_temp-obd', 'transmission_temp', 'gearbox_temp', 'dct_temp', 'atf_temp', 'trans_temp');
  const cSteer = findVboCol('steering_angle-obd', 'steering_angle', 'steer_angle', 'steering', 'steer');
  const cVolt = findVboCol('battery_voltage-obd', 'battery_voltage', 'voltage', 'vbatt');
  const cAfr = findVboCol('air_fuel_ratio-obd', 'air_fuel_ratio', 'afr', 'lambda');
  const cEgt = findVboCol('exhaust_temperature', 'exhaust_temp-obd', 'exhaust_temp', 'egt');

  // Velocity unit from [header] line (e.g. `velocity kmh`, `velocity mph`, `velocity knots`)
  let velMult = 1.0;
  const velHeaderLine = headerLines.find((h) => /^velocity\b/i.test(h)) || '';
  if (/\bmph\b/i.test(velHeaderLine)) velMult = 1.60934;
  else if (/\bknots?\b/i.test(velHeaderLine)) velMult = 1.852;
  else if (/\bm\/s\b/i.test(velHeaderLine)) velMult = 3.6;

  const optNum = (parts, idx) => {
    if (idx < 0 || idx >= parts.length) return null;
    const v = parseFloat(parts[idx]);
    return Number.isFinite(v) ? v : null;
  };

  const isRaceBox = comments.some((c) => /racebox/i.test(c));
  const isRaceChrono = comments.some((c) => /racechrono/i.test(c));
  const isDragy = comments.some((c) => /dragy/i.test(c));
  const isRacelogic = comments.some((c) => /racelogic|vbox|circuit tools/i.test(c));
  const sourceLabel = isDragy
    ? 'Dragy Lap VBO'
    : isRaceBox
      ? 'RaceBox VBO'
      : isRaceChrono
        ? 'RaceChrono VBO'
        : isRacelogic
          ? 'Racelogic VBOX VBO'
          : 'VBOX / Telemetry VBO';

  const rawRows = [];
  for (let i = dataStart; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('[')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < Math.max(cTime, cLat, cLon) + 1) continue;

    const utcSec = parseVboTimeToSec(parts[cTime]);
    // Standard VBOX .vbo format: lat in minutes North (+), long in minutes West (+)
    const latMin = parseFloat(parts[cLat]);
    const lonMin = parseFloat(parts[cLon]);
    if (!Number.isFinite(utcSec) || !Number.isFinite(latMin) || !Number.isFinite(lonMin)) continue;
    const lat = latMin / 60.0;
    const lon = -lonMin / 60.0;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    if (Math.abs(lat) < 1e-5 && Math.abs(lon) < 1e-5) continue;

    const velRaw = optNum(parts, cVel);
    const speedKph = velRaw !== null ? velRaw * velMult : null;
    const heading = optNum(parts, cHead);
    const heightM = optNum(parts, cHeight) ?? 0;
    const sats = cSats >= 0 ? parseInt(parts[cSats], 10) || 0 : 12;

    const rpm = optNum(parts, cRpm) ?? 0;
    const throttleRaw = optNum(parts, cThr);
    const brkPos = optNum(parts, cBrkPos);
    const brkPressRaw = optNum(parts, cBrkPress);
    const brakePressBar = brkPressRaw !== null ? convertPressureToBar(brkPressRaw, unitByIdx[cBrkPress] || '') : null;
    const brakeRaw = brkPos !== null ? brkPos : brkPressRaw;

    const coolRaw = optNum(parts, cCool);
    const intkRaw = optNum(parts, cIntk);
    const loadRaw = optNum(parts, cLoad);
    const gearRaw = optNum(parts, cGear);
    const oilTempRaw = optNum(parts, cOilTemp);
    const oilPressRaw = optNum(parts, cOilPress);
    const boostRaw = optNum(parts, cBoost);
    const mapRaw = optNum(parts, cMap);
    const transTempRaw = optNum(parts, cTransTemp);
    const steerRaw = optNum(parts, cSteer);
    const voltRaw = optNum(parts, cVolt);
    const afrRaw = optNum(parts, cAfr);
    const egtRaw = optNum(parts, cEgt);

    rawRows.push({
      utcSec,
      sats,
      lat,
      lon,
      speedKph,
      heading,
      heightM,
      rpm,
      throttleRaw,
      brakeRaw,
      brakePressBar,
      brakePressHasUnit: Boolean(unitByIdx[cBrkPress] && unitByIdx[cBrkPress] !== '(null)'),
      coolantC: convertTempToC(coolRaw, unitByIdx[cCool] || ''),
      intakeC: convertTempToC(intkRaw, unitByIdx[cIntk] || ''),
      engineLoad: loadRaw,
      oilTempC: convertTempToC(oilTempRaw, unitByIdx[cOilTemp] || ''),
      oilPressBar: convertPressureToBar(oilPressRaw, unitByIdx[cOilPress] || ''),
      oilPressHasUnit: Boolean(unitByIdx[cOilPress] && unitByIdx[cOilPress] !== '(null)'),
      boostBar: boostRaw !== null ? convertPressureToBar(boostRaw, unitByIdx[cBoost] || '') : null,
      mapRaw,
      mapUnit: unitByIdx[cMap] || 'kpa',
      transTempC: convertTempToC(transTempRaw, unitByIdx[cTransTemp] || ''),
      steerDeg: steerRaw !== null && Math.abs(steerRaw) <= 720 ? steerRaw : null,
      voltageV: voltRaw !== null && voltRaw >= 5 && voltRaw <= 36 ? voltRaw : null,
      afr: afrRaw !== null && afrRaw >= 0.4 && afrRaw <= 35 ? afrRaw : null,
      egtC: convertTempToC(egtRaw, unitByIdx[cEgt] || ''),
      gearExplicit: gearRaw !== null && gearRaw >= 0 && gearRaw <= 10 ? Math.round(gearRaw) : null,
      gLonRaw: optNum(parts, cGLon),
      gLatRaw: optNum(parts, cGLat),
    });
  }

  if (rawRows.length < 10) {
    throw new Error('VBO file contains fewer than 10 valid GPS samples.');
  }

  const fileLapTimingSf = resolveVboLapTimingSf(rawLapTimingGate, rawRows);

  return finalizeTelemetryRows(rawRows, {
    ...opts,
    fileName: venueName || path.basename(filePath),
    source: sourceLabel,
    utcDateStarted,
    comments,
    fileLapTimingSf,
    hasRpmCol: cRpm >= 0,
    hasThrottleCol: cThr >= 0,
    hasCoolantCol: cCool >= 0,
    hasIntakeCol: cIntk >= 0,
    hasLoadCol: cLoad >= 0,
    hasGearCol: cGear >= 0,
    calibrateThrottle: cThr >= 0,
  });
}

function parseCsvLine(line, delimiter = ',') {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseFlexibleNumber(str, delimiter = ',') {
  if (str === undefined || str === null) return NaN;
  let s = String(str).trim();
  if (!s) return NaN;
  // Semicolon-delimited European/Alfano CSVs use comma as thousands separator (e.g. `4,120` RPM)
  if (delimiter === ';' && /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, '');
  }
  return parseFloat(s);
}

const OPTIONAL_SENSOR_CHANNELS = [
  'coolantC',
  'oilTempC',
  'boostBar',
  'intakeC',
  'engineLoad',
  'oilPressBar',
  'transTempC',
  'brakePressBar',
  'steerDeg',
  'afr',
  'egtC',
  'voltageV',
];

/**
 * Shared telemetry finalization pipeline used by VBO, RaceChrono CSV, AiM CSV,
 * Alfano 6 CSV, RaceBox/Generic CSV, GPX, and standalone GoPro GPMF (GPS + IMU) extractors.
 */
export function finalizeTelemetryRows(rawRows, opts = {}) {
  if (!Array.isArray(rawRows) || rawRows.length < 10) {
    throw new Error('Telemetry contains fewer than 10 valid GPS samples.');
  }

  unwrapUtcSeconds(rawRows);

  // Deduplicate any non-increasing timestamps so derivatives stay finite
  const rows = [];
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    if (rows.length > 0 && r.utcSec <= rows[rows.length - 1].utcSec + 1e-4) continue;
    rows.push(r);
  }
  if (rows.length < 10) {
    throw new Error('Telemetry contains fewer than 10 strictly increasing GPS samples.');
  }

  // Derive speed from GPS positions when source lacks an explicit speed channel (e.g. GPX)
  const needsSpeed = rows.every((r) => !Number.isFinite(r.speedKph));
  if (needsSpeed) {
    const rawSpd = new Array(rows.length).fill(0);
    for (let i = 1; i < rows.length; i++) {
      const dt = rows[i].utcSec - rows[i - 1].utcSec;
      if (dt > 0.01 && dt < 5.0) {
        const dist = haversineM(rows[i - 1].lat, rows[i - 1].lon, rows[i].lat, rows[i].lon);
        rawSpd[i] = Math.min(360, (dist / dt) * 3.6);
      }
    }
    rawSpd[0] = rawSpd[1] || 0;
    const smoothSpd = smoothArray(rawSpd, 2);
    for (let i = 0; i < rows.length; i++) rows[i].speedKph = smoothSpd[i];
  } else {
    for (let i = 0; i < rows.length; i++) {
      if (!Number.isFinite(rows[i].speedKph)) rows[i].speedKph = 0;
    }
  }

  // Derive heading from consecutive GPS fixes when missing OR all-zero (fixes VBOs without `heading`!)
  const needsHeading =
    rows.every((r) => !Number.isFinite(r.heading)) ||
    rows.every((r) => !Number.isFinite(r.heading) || Math.abs(r.heading) < 1e-4);
  if (needsHeading) {
    let lastHdg = 0;
    for (let i = 0; i < rows.length; i++) {
      const prev = rows[Math.max(0, i - 1)];
      const next = rows[Math.min(rows.length - 1, i + 1)];
      const dist = haversineM(prev.lat, prev.lon, next.lat, next.lon);
      if (dist > 0.35 && rows[i].speedKph > 3) {
        lastHdg = computeBearingDeg(prev.lat, prev.lon, next.lat, next.lon);
      }
      rows[i].heading = lastHdg;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      if (!Number.isFinite(rows[i].heading)) rows[i].heading = 0;
    }
  }

  // Compute longitudinal and lateral G from kinematics wherever explicit/IMU G is absent
  const G_ACCEL = 9.80665;
  const rawGLon = new Array(rows.length).fill(0);
  const rawGLat = new Array(rows.length).fill(0);
  let hasExplicitGLon = false;
  let hasExplicitGLat = false;
  for (let i = 0; i < rows.length; i++) {
    if (Number.isFinite(rows[i].gLonRaw)) {
      rawGLon[i] = Math.max(-2.2, Math.min(1.5, rows[i].gLonRaw));
      hasExplicitGLon = true;
    } else if (i > 0 && i < rows.length - 1) {
      const dt = rows[i + 1].utcSec - rows[i - 1].utcSec;
      if (dt > 0.01 && dt < 2.5) {
        const v0 = rows[i - 1].speedKph / 3.6;
        const v1 = rows[i + 1].speedKph / 3.6;
        rawGLon[i] = Math.max(-2.2, Math.min(1.5, (v1 - v0) / dt / G_ACCEL));
      }
    }
    if (Number.isFinite(rows[i].gLatRaw)) {
      rawGLat[i] = Math.max(-2.2, Math.min(2.2, rows[i].gLatRaw));
      hasExplicitGLat = true;
    } else if (i > 0 && i < rows.length - 1) {
      const dt = rows[i + 1].utcSec - rows[i - 1].utcSec;
      const vMid = rows[i].speedKph / 3.6;
      if (dt > 0.01 && dt < 2.5 && vMid > 3.0) {
        const dH = angleDiffDeg(rows[i + 1].heading, rows[i - 1].heading) * DEG_TO_RAD;
        rawGLat[i] = Math.max(-2.2, Math.min(2.2, (vMid * (dH / dt)) / G_ACCEL));
      }
    }
  }

  // Compute true sample rate from median consecutive dt (resilient to discontinuous RaceChrono fragments!)
  const dts = [];
  for (let i = 1; i < rows.length; i++) {
    const dt = rows[i].utcSec - rows[i - 1].utcSec;
    if (dt > 0.001 && dt < 5.0) dts.push(dt);
  }
  dts.sort((a, b) => a - b);
  const medianDt = dts.length ? dts[Math.floor(dts.length / 2)] : 0.05;
  const sampleRateHz = Math.round((1 / medianDt) * 10) / 10;

  const smoothRadLon = medianDt > 0.3 ? 1 : medianDt > 0.12 ? 2 : 4;
  const smoothRadLat = medianDt > 0.3 ? 1 : medianDt > 0.12 ? 3 : 5;
  const gLonSmooth = hasExplicitGLon || opts.preSmoothedG ? rawGLon : smoothArray(rawGLon, smoothRadLon);
  const gLatSmooth = hasExplicitGLat || opts.preSmoothedG ? rawGLat : smoothArray(rawGLat, smoothRadLat);

  // Convert MAP -> gauge boostBar ONLY if explicit boostBar is absent AND MAP has real readings (> 15 kPa)
  const hasExplicitBoost = rows.some((r) => Number.isFinite(r.boostBar));
  if (!hasExplicitBoost) {
    const maxMapRaw = safeMaxField(rows, (r) => (Number.isFinite(r.mapRaw) ? r.mapRaw : -Infinity), -Infinity);
    const mapUnit = rows.find((r) => r.mapUnit)?.mapUnit || 'kpa';
    const minValidMap = /psi/i.test(mapUnit) ? 3 : /bar/i.test(mapUnit) && !/mbar/i.test(mapUnit) ? 0.2 : 15;
    if (Number.isFinite(maxMapRaw) && maxMapRaw > minValidMap) {
      for (const r of rows) {
        if (Number.isFinite(r.mapRaw) && r.mapRaw > 0) {
          r.boostBar = convertMapToBoostBar(r.mapRaw, r.mapUnit || mapUnit);
        }
      }
    }
  }

  // Auto-calibrate throttle when raw OBD throttle is provided (e.g. VBO 14% idle -> 88% WOT)
  let thrMin = 0;
  let thrMax = 100;
  let hasThrottleData = false;
  if (opts.calibrateThrottle) {
    const thrVals = rows.map((r) => r.throttleRaw).filter((v) => Number.isFinite(v));
    if (thrVals.length > 0) {
      const sorted = [...thrVals].sort((a, b) => a - b);
      thrMin = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
      thrMax = sorted[Math.floor(sorted.length * 0.995)] ?? 100;
      const span = thrMax - thrMin;
      hasThrottleData = span > 2 || thrMax > 5;
      const denom = Math.max(10, span);
      for (const r of rows) {
        if (Number.isFinite(r.throttleRaw)) {
          r.throttlePct = span > 2 ? Math.max(0, Math.min(100, ((r.throttleRaw - thrMin) / denom) * 100)) : Math.max(0, Math.min(100, r.throttleRaw));
        } else {
          r.throttlePct = 0;
        }
      }
    }
  } else {
    const thrVals = rows.map((r) => r.throttlePct).filter((v) => Number.isFinite(v));
    if (thrVals.length > 0) {
      thrMin = thrVals.reduce((m, v) => Math.min(m, v), Infinity);
      thrMax = thrVals.reduce((m, v) => Math.max(m, v), -Infinity);
      hasThrottleData = Boolean(opts.hasThrottleCol ?? true) && (thrMax - thrMin > 1 || thrMax > 5);
    }
  }

  // Vehicle-agnostic gear inference + median filter
  const maxRpm = safeMaxField(rows, (r) => r.rpm ?? 0);
  const hasRpmData = Boolean(opts.hasRpmCol ?? true) && maxRpm > 500;
  const hasGearCol = Boolean(opts.hasGearCol) || rows.some((r) => r.gearExplicit !== null && r.gearExplicit !== undefined);
  const inferredGears = hasRpmData
    ? inferGearRatiosFromRows(
        rows,
        (r) => r.speedKph,
        (r) => r.rpm || 0
      )
    : [];

  let prevGear = 0;
  const rawGears = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.gearExplicit !== null && r.gearExplicit !== undefined && r.gearExplicit >= 0 && r.gearExplicit <= 10) {
      prevGear = r.gearExplicit;
    } else if (hasRpmData) {
      prevGear = detectGear(r.rpm || 0, r.speedKph, prevGear, inferredGears);
    } else {
      prevGear = 0;
    }
    rawGears[i] = prevGear;
  }
  const smoothGears = rawGears.map((_, i) => {
    const win = [];
    for (let k = Math.max(0, i - 2); k <= Math.min(rawGears.length - 1, i + 2); k++) {
      win.push(rawGears[k]);
    }
    win.sort((a, b) => a - b);
    return win[Math.floor(win.length / 2)];
  });

  // Normalize brake if raw values look like bar/PSI (> 105) or fractional (0..1)
  const explicitBrakes = rows.map((r) => r.brakeRaw).filter((v) => Number.isFinite(v));
  let brakeScale = 1.0;
  let hasRealExplicitBrake = false;
  if (explicitBrakes.length > 5) {
    const sortedBrk = [...explicitBrakes].sort((a, b) => a - b);
    const p995 = sortedBrk[Math.floor(sortedBrk.length * 0.995)] ?? 100;
    const maxB = sortedBrk[sortedBrk.length - 1] ?? 0;
    hasRealExplicitBrake = maxB > 0;
    if (p995 > 105) brakeScale = 100 / p995;
    else if (maxB > 0 && maxB <= 1.05 && p995 <= 1.05) brakeScale = 100;
  }

  // Auto-normalize unlabeled pressure channels (e.g. Dragy brake_pressure-obd in kPa -> bar, or PSI -> bar)
  const brakeHasUnit = rows.some((r) => r.brakePressHasUnit);
  if (!brakeHasUnit) {
    const maxBrkP = safeMaxField(rows, (r) => (Number.isFinite(r.brakePressBar) ? r.brakePressBar : -Infinity), -Infinity);
    if (Number.isFinite(maxBrkP) && maxBrkP > 250) {
      const div = maxBrkP > 2000 ? 100.0 : 14.5038; // >2000 = kPa, 250..2000 = PSI
      for (const r of rows) {
        if (Number.isFinite(r.brakePressBar)) r.brakePressBar = r.brakePressBar / div;
      }
    }
  }
  const oilPressHasUnit = rows.some((r) => r.oilPressHasUnit);
  if (!oilPressHasUnit) {
    const maxOilP = safeMaxField(rows, (r) => (Number.isFinite(r.oilPressBar) ? r.oilPressBar : -Infinity), -Infinity);
    if (Number.isFinite(maxOilP) && maxOilP > 20) {
      const div = maxOilP > 150 ? 100.0 : 14.5038; // >150 = kPa, 20..150 = PSI
      for (const r of rows) {
        if (Number.isFinite(r.oilPressBar)) r.oilPressBar = r.oilPressBar / div;
      }
    }
  }

  // Determine which optional OBD/CAN channels actually have live data (strict null vs 0!)
  const channelStats = {};
  const activeChannelSet = new Set();
  for (const ch of OPTIONAL_SENSOR_CHANNELS) {
    if (ch === 'coolantC' && opts.hasCoolantCol === false) continue;
    if (ch === 'intakeC' && opts.hasIntakeCol === false) continue;
    if (ch === 'engineLoad' && opts.hasLoadCol === false) continue;
    let minV = Infinity;
    let maxV = -Infinity;
    let count = 0;
    let nonZeroCount = 0;
    for (let i = 0; i < rows.length; i++) {
      const v = rows[i][ch];
      if (!Number.isFinite(v)) continue;
      count++;
      if (Math.abs(v) > 1e-4) nonZeroCount++;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    if (count === 0) continue;
    let isLive = false;
    if (ch === 'boostBar' || ch === 'steerDeg') {
      isLive = maxV - minV > 0.05 || nonZeroCount > 0;
    } else if (ch === 'coolantC' || ch === 'oilTempC' || ch === 'intakeC' || ch === 'transTempC' || ch === 'egtC') {
      // Unplugged temp probes emit constant 0.0 across the whole session
      isLive = maxV > -40 && maxV < 1300 && (Math.abs(maxV) > 0.5 || Math.abs(minV) > 0.5);
    } else {
      isLive = maxV > 0;
    }
    if (isLive) {
      activeChannelSet.add(ch);
      channelStats[ch] = {
        min: Math.round(minV * 100) / 100,
        max: Math.round(maxV * 100) / 100,
      };
    }
  }

  const samples = rows.map((r, i) => {
    const gLon = Math.max(-2.2, Math.min(1.5, gLonSmooth[i]));
    const gLat = Math.max(-2.2, Math.min(2.2, gLatSmooth[i]));
    const throttlePct = hasThrottleData ? Math.max(0, Math.min(100, r.throttlePct ?? 0)) : 0;
    const useExplicitBrake = hasRealExplicitBrake && Number.isFinite(r.brakeRaw);
    const brakePct = useExplicitBrake
      ? Math.max(0, Math.min(100, Math.max(0, r.brakeRaw) * brakeScale))
      : (!hasThrottleData || throttlePct < 12) && gLon < -0.14 && r.speedKph > 8
        ? Math.max(0, Math.min(100, ((-gLon - 0.14) / 1.05) * 100))
        : 0;

    const s = {
      utcSec: r.utcSec,
      sats: Number.isFinite(r.sats) ? r.sats : 12,
      lat: r.lat,
      lon: r.lon,
      speedKph: r.speedKph,
      heading: r.heading,
      heightM: Number.isFinite(r.heightM) ? r.heightM : 0,
      rpm: Number.isFinite(r.rpm) ? r.rpm : 0,
      gear: smoothGears[i],
      throttlePct,
      brakePct,
      brakeDerived: !useExplicitBrake,
      gLon,
      gLat,
      lapNumber: 0,
      lapTimeSec: 0,
      lapDistM: 0,
      deltaSec: null,
    };
    for (const ch of OPTIONAL_SENSOR_CHANNELS) {
      s[ch] = activeChannelSet.has(ch) && Number.isFinite(r[ch]) ? r[ch] : null;
    }
    return s;
  });

  let track = detectTrack(samples, opts.fileName || 'SESSION');
  track = resolveBestSfForTrack(samples, track, opts.fileLapTimingSf || null);
  const baseTrack = { ...track };
  if (opts.customSf) {
    track = {
      ...track,
      sfLat: opts.customSf.lat,
      sfLon: opts.customSf.lon,
      headingDeg: Number.isFinite(opts.customSf.headingDeg) ? opts.customSf.headingDeg : track.headingDeg,
      headingTol: 55,
      gateRadiusM: 45,
      customSf: true,
    };
  }
  const { laps, bestLapIndex } = detectLaps(samples, track);
  const outlineSamples = extractTrackOutline(samples, laps, bestLapIndex);
  const bounds = computeTrackBounds(outlineSamples);

  const maxCoolantC = channelStats.coolantC?.max ?? 0;
  const maxIntakeC = channelStats.intakeC?.max ?? 0;
  const maxOilTempC = channelStats.oilTempC?.max ?? null;
  const maxBoostBar = channelStats.boostBar?.max ?? null;
  const availableChannels = [...activeChannelSet, 'combinedG', 'altitudeM', 'speedPeak'];

  return {
    meta: {
      source: opts.source || 'Telemetry',
      utcDateStarted: opts.utcDateStarted || '',
      comments: opts.comments || [],
      sampleCount: samples.length,
      sampleRateHz,
      startUtcSec: samples[0]?.utcSec ?? 0,
      endUtcSec: samples[samples.length - 1]?.utcSec ?? 0,
      durationSec: (samples[samples.length - 1]?.utcSec ?? 0) - (samples[0]?.utcSec ?? 0),
      throttleCalibration: { min: thrMin, max: thrMax },
      maxSpeedKph: safeMaxField(samples, (s) => s.speedKph),
      maxRpm,
      suggestedRedlineRpm: computeSuggestedRedline(maxRpm),
      maxCoolantC,
      maxIntakeC,
      maxOilTempC,
      maxBoostBar,
      availableChannels,
      channelStats,
      channels: {
        hasRpm: hasRpmData,
        hasThrottle: hasThrottleData,
        hasBrake: true,
        hasExplicitBrake: hasRealExplicitBrake,
        hasCoolant: activeChannelSet.has('coolantC'),
        hasIntake: activeChannelSet.has('intakeC'),
        hasEngineLoad: activeChannelSet.has('engineLoad'),
        hasOilTemp: activeChannelSet.has('oilTempC'),
        hasBoost: activeChannelSet.has('boostBar'),
        hasOilPress: activeChannelSet.has('oilPressBar'),
        hasTransTemp: activeChannelSet.has('transTempC'),
        hasBrakePress: activeChannelSet.has('brakePressBar'),
        hasSteer: activeChannelSet.has('steerDeg'),
        hasAfr: activeChannelSet.has('afr'),
        hasEgt: activeChannelSet.has('egtC'),
        hasVoltage: activeChannelSet.has('voltageV'),
        hasGear: hasGearCol || hasRpmData,
      },
      inferredGears,
      ...(opts.extraMeta || {}),
    },
    _baseTrack: baseTrack,
    track: { ...track, bounds, outline: outlineSamples },
    laps,
    bestLapIndex,
    samples,
  };
}

/**
 * Parse flexible timestamp cells across RaceChrono, AiM, Alfano, RaceBox, TrackAddict, Harry's LapTimer, and GPX.
 * Supports: elapsed seconds, Unix epoch seconds/ms, ISO-8601 UTC strings, and HH:MM:SS.mmm.
 */
function parseFlexibleTimeSec(str) {
  if (str === undefined || str === null) return NaN;
  const s = String(str).trim();
  if (!s) return NaN;
  // Pure numeric (elapsed sec, Unix sec, or Unix ms)
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    const v = parseFloat(s);
    if (!Number.isFinite(v)) return NaN;
    if (v > 1e12) return (v / 1000) % 86400; // Unix milliseconds
    if (v > 86400) return v % 86400; // Unix seconds
    return v;
  }
  // HH:MM:SS.mmm
  const hms = s.match(/^(\d{1,2}):(\d{2}):(\d{2}(?:\.\d+)?)$/);
  if (hms) {
    return parseInt(hms[1], 10) * 3600 + parseInt(hms[2], 10) * 60 + parseFloat(hms[3]);
  }
  // ISO-8601 timestamp (e.g. 2026-10-23T16:08:24.150Z or 2026-10-23 16:08:24.150)
  const dt = new Date(s.includes('T') ? s : s.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? '' : 'Z'));
  if (!Number.isNaN(dt.getTime())) {
    return (
      dt.getUTCHours() * 3600 +
      dt.getUTCMinutes() * 60 +
      dt.getUTCSeconds() +
      dt.getUTCMilliseconds() / 1000
    );
  }
  return NaN;
}

/**
 * Universal CSV telemetry parser supporting:
 *   - AiM Race Studio 2 / 3 / Solo / Solo 2 DL / MyChron CSV
 *   - RaceChrono v2 / v3 CSV (handles duplicate column names + unit rows)
 *   - Alfano 6 semicolon-delimited CSV
 *   - RaceBox / TrackAddict / Harry's LapTimer / Garmin / Generic GPS+OBD CSV
 */
export function parseCsvTelemetryFile(filePath, opts = {}) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);

  const topLines = lines.slice(0, 15);
  const isAim = topLines.some((l) => /"format"\s*,\s*"aim/i.test(l) || /^format\s*,\s*aim/i.test(l));
  const isRaceBox = topLines.some((l) => /racebox/i.test(l));
  const isRaceChrono = topLines.some((l) => /racechrono/i.test(l));
  const isTrackAddict = topLines.some((l) => /trackaddict/i.test(l));
  const isHarrys = topLines.some((l) => /harry'?s\s*(?:gps\s*)?laptimer/i.test(l));
  const isAlfano = topLines.some((l) => /time strip;absolute time/i.test(l) || /;gf\.\s*x;/i.test(l));

  // Extract Venue / Track Name from metadata headers when available (AiM / RaceChrono)
  let metaTrackName = '';
  for (const l of topLines) {
    const m = l.match(/^(?:"?(?:venue|track name|session)"?)\s*[,;]\s*"?([^",;\r\n]+)"?/i);
    if (m && m[1] && !/^(session|lap timing|data logging)$/i.test(m[1].trim())) {
      metaTrackName = m[1].trim();
      break;
    }
  }

  let headerIdx = -1;
  let headers = [];
  let delimiter = ',';

  for (let i = 0; i < Math.min(60, lines.length); i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    for (const candDelim of [',', ';', '\t']) {
      const cols = parseCsvLine(line, candDelim).map((h) => h.trim().toLowerCase());
      if (cols.length < 3) continue;
      const normCols = cols.map((h) => h.replace(/\.+$/, ''));
      const hasLat = normCols.some((h) => /\blat(?:itude)?\b/.test(h) || h.includes('gps latitude') || h.includes('latitude'));
      const hasLon = normCols.some((h) => /\b(?:lon|lng|longitude)\b/.test(h) || h.includes('gps longitude') || h.includes('longitude'));
      const hasTime = normCols.some(
        (h) =>
          h === 'time' ||
          h === 'absolute time' ||
          h.includes('timestamp') ||
          h.includes('time (') ||
          h.includes('elapsed') ||
          h === 'utc'
      );
      if (hasLat && hasLon && hasTime) {
        headerIdx = i;
        headers = cols;
        delimiter = candDelim;
        break;
      }
    }
    if (headerIdx !== -1) break;
  }

  if (headerIdx === -1) {
    throw new Error(
      'Unsupported CSV format: expected header row with Time/Timestamp, Latitude, and Longitude columns (RaceChrono, AiM, Alfano, RaceBox, TrackAddict, Harry\'s, or generic CSV).'
    );
  }

  const normHeaders = headers.map((h) => h.replace(/\.+$/, '').trim());

  const findCols = (...pats) => {
    const found = [];
    for (const p of pats) {
      for (let idx = 0; idx < normHeaders.length; idx++) {
        if (found.includes(idx)) continue;
        const h = normHeaders[idx];
        const ok = p instanceof RegExp ? p.test(h) : h.includes(p);
        if (ok) found.push(idx);
      }
    }
    return found;
  };
  const findCol = (...pats) => findCols(...pats)[0] ?? -1;

  // Prefer strictly monotonic absolute/elapsed time over per-lap reset time!
  const cTime = findCol(/^timestamp$/, /^absolute time$/, /^elapsed_time$/, /^time$/, /^time\b/, 'timestamp', 'elapsed', /^utc$/);
  const cLat = findCol('gps latitude', 'latitude', /^lat\b/);
  const cLon = findCol('gps longitude', 'longitude', /^lon\b/, /^lng\b/);
  const cSpdCols = findCols('gps speed', 'speed_kph', 'speed (km/h)', 'speed gps', /^speed$/, 'speed', 'velocity');
  const cSpd = cSpdCols[0] ?? -1;
  const cHead = findCol('gps heading', 'bearing', 'heading', 'course');
  const cAlt = findCol('gps altitude', 'altitude (m)', 'height_m', 'altitude', 'elevation', 'height', /^alt\b/);
  const cSat = findCol('gps satellites', 'gps nsat', 'satellites', 'sats', /^sat\b/);
  const cRpm = findCol('engine rpm', 'engine speed', /\brpm\b/, 'rpm');
  const cGear = findCol(/\bgear\b/, 'gear');
  const cThr = findCol('throttle position', 'throttle', /\btps\b/, /\bpps\b/, /\baps\b/, 'accelerator');
  const cBrkPos = findCol('brake pos', 'brake pedal', 'brake (', /^brake$/, /\bbrk\b/);
  const cBrkPress = findCol('brake press', 'brake_press', 'brk_press');
  const cCool = findCol('coolant', 'water temp', 'water_temp', /\bect\b/, ...(isAlfano ? [/^t1$/] : []));
  const cIntk = findCol('intake air temp', 'intake_temp', 'intake temp', 'air temp', /\biat\b/);
  const cLoad = findCol('engine_load', 'engine load', /\bload\b/);
  const cOilTemp = findCol('engine_oil_temp', 'oil temp', 'oil_temp', 'oil temperature', /\beot\b/);
  const cOilPress = findCol('oil press', 'oil_press', 'oil pressure', /\beop\b/);
  const cBoost = findCol('boost', 'turbo press', 'turbo_press', 'turbo boost');
  const cMap = findCol('intake manifold pressure', 'manifold pressure', 'manifold_pressure', /\bmap\b/);
  const cTransTemp = findCol('trans temp', 'trans_temp', 'transmission temp', 'gearbox temp', 'dct temp', 'atf temp');
  const cSteer = findCol('steering angle', 'steering_angle', 'steer angle', 'steer_angle', /^steer/);
  const cVolt = findCol('battery voltage', 'battery_voltage', 'voltage', 'vbatt');
  const cAfr = findCol('air fuel', 'air_fuel', 'air/fuel', /\bafr\b/, /\blambda\b/);
  const cEgt = findCol('exhaust temp', 'exhaust_temp', /\begt\b/, ...(isAlfano ? [/^t2$/] : []));
  const cGLon = findCol('longitudinal_acc', 'gps lonacc', 'lonacc', 'longitudinal g', 'gforcey', 'gf. y', 'accel y', 'g_lon', 'accel_lon');
  const cGLat = findCol('lateral_acc', 'gps latacc', 'latacc', 'lateral g', 'gforcex', 'gf. x', 'accel x', 'g_lat', 'accel_lat');

  // Inspect optional units row right after header (RaceChrono v3 & AiM Race Studio both place units on headerIdx + 1)
  let unitRow = [];
  let dataStartIdx = headerIdx + 1;
  if (headerIdx + 1 < lines.length && lines[headerIdx + 1].trim()) {
    const nextCols = parseCsvLine(lines[headerIdx + 1], delimiter).map((c) => c.trim().toLowerCase());
    const looksLikeUnitsRow =
      !Number.isFinite(parseFlexibleTimeSec(nextCols[cTime])) &&
      nextCols.some((tok) =>
        /^(s|sec|deg|°|m|ft|m\/s|km\/h|kph|mph|rpm|%|g|m\/s2|m\/s²|c|°c|\.c|f|°f|bar|psi|kpa|v|hz|unix time)$/.test(tok)
      );
    if (looksLikeUnitsRow) {
      unitRow = nextCols;
      dataStartIdx = headerIdx + 2;
      // RaceChrono v3 has a 3rd metadata row ("100: gps, calc, 300: canbus")
      if (dataStartIdx < lines.length && /\d+:\s*(?:gps|canbus|acc|gyro|obd)/i.test(lines[dataStartIdx])) {
        dataStartIdx++;
      }
    }
  }

  const unitFor = (idx) => {
    if (idx < 0) return '';
    return `${normHeaders[idx] || ''} ${unitRow[idx] || ''}`.trim();
  };

  let explicitSpdMult = null;
  const spdUnitCombined = unitFor(cSpd).toLowerCase();
  if (spdUnitCombined.includes('m/s')) explicitSpdMult = 3.6;
  else if (spdUnitCombined.includes('mph')) explicitSpdMult = 1.60934;
  else if (spdUnitCombined.includes('km/h') || spdUnitCombined.includes('kph') || spdUnitCombined.includes('speed gps')) {
    explicitSpdMult = 1.0;
  }

  const gUnit = `${unitFor(cGLon)} ${unitFor(cGLat)}`.toLowerCase();
  const gDiv = gUnit.includes('m/s') ? 9.80665 : 1.0;

  const optFloat = (cols, idx) => {
    if (idx < 0 || idx >= cols.length) return null;
    const rawStr = cols[idx].trim();
    if (!rawStr) return null;
    const v = parseFlexibleNumber(rawStr, delimiter);
    return Number.isFinite(v) ? v : null;
  };

  // Helper for duplicate columns (e.g. RaceChrono v3 has GPS speed + calc speed)
  const optFloatAny = (cols, idxList) => {
    for (const idx of idxList) {
      const v = optFloat(cols, idx);
      if (v !== null) return v;
    }
    return null;
  };

  const rawRows = [];
  let maxRawSpd = 0;
  for (let i = dataStartIdx; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = parseCsvLine(line, delimiter);
    const lat = parseFlexibleNumber(cols[cLat], delimiter);
    const lon = parseFlexibleNumber(cols[cLon], delimiter);
    const utcSec = parseFlexibleTimeSec(cols[cTime]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(utcSec)) continue;
    if (Math.abs(lat) < 1e-5 && Math.abs(lon) < 1e-5) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const spdRaw = optFloatAny(cols, cSpdCols);
    if (spdRaw !== null && spdRaw > maxRawSpd) maxRawSpd = spdRaw;
    const gearVal = optFloat(cols, cGear);
    const gLonVal = optFloat(cols, cGLon);
    const gLatVal = optFloat(cols, cGLat);
    const brkPos = optFloat(cols, cBrkPos);
    const brkPressVal = optFloat(cols, cBrkPress);
    const brakePressBar = brkPressVal !== null ? convertPressureToBar(brkPressVal, unitFor(cBrkPress)) : null;

    rawRows.push({
      utcSec,
      sats: cSat >= 0 ? Math.round(optFloat(cols, cSat) ?? 12) : 12,
      lat,
      lon,
      spdRaw,
      heading: optFloat(cols, cHead),
      heightM: optFloat(cols, cAlt) ?? 0,
      rpm: optFloat(cols, cRpm) ?? 0,
      gearExplicit: gearVal !== null && gearVal >= 0 && gearVal <= 10 ? Math.round(gearVal) : null,
      throttlePct: Math.max(0, Math.min(100, optFloat(cols, cThr) ?? 0)),
      brakeRaw: brkPos !== null ? brkPos : brkPressVal,
      brakePressBar,
      brakePressHasUnit: /bar|psi|kpa|mbar|hpa/i.test(unitFor(cBrkPress)),
      coolantC: convertTempToC(optFloat(cols, cCool), unitFor(cCool)),
      intakeC: convertTempToC(optFloat(cols, cIntk), unitFor(cIntk)),
      engineLoad: optFloat(cols, cLoad),
      oilTempC: convertTempToC(optFloat(cols, cOilTemp), unitFor(cOilTemp)),
      oilPressBar: convertPressureToBar(optFloat(cols, cOilPress), unitFor(cOilPress)),
      oilPressHasUnit: /bar|psi|kpa|mbar|hpa/i.test(unitFor(cOilPress)),
      boostBar: cBoost >= 0 ? convertPressureToBar(optFloat(cols, cBoost), unitFor(cBoost)) : null,
      mapRaw: optFloat(cols, cMap),
      mapUnit: unitFor(cMap) || 'kpa',
      transTempC: convertTempToC(optFloat(cols, cTransTemp), unitFor(cTransTemp)),
      steerDeg: (() => { const v = optFloat(cols, cSteer); return v !== null && Math.abs(v) <= 720 ? v : null; })(),
      voltageV: (() => { const v = optFloat(cols, cVolt); return v !== null && v >= 5 && v <= 36 ? v : null; })(),
      afr: (() => { const v = optFloat(cols, cAfr); return v !== null && v >= 0.4 && v <= 35 ? v : null; })(),
      egtC: convertTempToC(optFloat(cols, cEgt), unitFor(cEgt)),
      gLonRaw: gLonVal !== null ? gLonVal / gDiv : null,
      gLatRaw: gLatVal !== null ? gLatVal / gDiv : null,
    });
  }
  if (rawRows.length < 10) throw new Error('CSV contains fewer than 10 valid GPS samples.');

  const spdMult = explicitSpdMult ?? (maxRawSpd > 0 && maxRawSpd < 75 ? 3.6 : 1.0);
  for (const r of rawRows) {
    r.speedKph = r.spdRaw !== null ? r.spdRaw * spdMult : null;
  }

  const sourceLabel = isAim
    ? 'AiM Race Studio CSV'
    : isAlfano
      ? 'Alfano 6 CSV'
      : isRaceChrono
        ? 'RaceChrono CSV'
        : isRaceBox
          ? 'RaceBox CSV'
          : isTrackAddict
            ? 'TrackAddict CSV'
            : isHarrys
              ? "Harry's LapTimer CSV"
              : 'Telemetry CSV';

  return finalizeTelemetryRows(rawRows, {
    ...opts,
    fileName: metaTrackName || path.basename(filePath),
    source: sourceLabel,
    hasRpmCol: cRpm >= 0,
    hasThrottleCol: cThr >= 0,
    hasCoolantCol: cCool >= 0,
    hasIntakeCol: cIntk >= 0,
    hasLoadCol: cLoad >= 0,
    hasGearCol: cGear >= 0,
  });
}

// Preserve backward-compatible named export
export const parseRaceChronoCsv = parseCsvTelemetryFile;

/**
 * Zero-dependency GPX 1.0 / 1.1 parser (Garmin Catalyst/Watch, Strava, GoPro GPX exports, GPS loggers).
 */
export function parseGpxFile(filePath, opts = {}) {
  const xml = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const ptRegex = /<(?:trkpt|rtept)\b([^>]*)>([\s\S]*?)<\/(?:trkpt|rtept)>/gi;
  const rawRows = [];
  let utcDateStarted = '';
  let match;

  while ((match = ptRegex.exec(xml)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const latM = attrs.match(/\blat\s*=\s*["']([+-]?\d+(?:\.\d+)?)["']/i);
    const lonM = attrs.match(/\blon\s*=\s*["']([+-]?\d+(?:\.\d+)?)["']/i);
    if (!latM || !lonM) continue;
    const lat = parseFloat(latM[1]);
    const lon = parseFloat(lonM[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const timeM = body.match(/<time>([^<]+)<\/time>/i);
    if (!timeM) continue;
    const timeStr = timeM[1].trim();
    const utcSec = parseFlexibleTimeSec(timeStr);
    if (!Number.isFinite(utcSec)) continue;
    if (!utcDateStarted && /^\d{4}-\d{2}-\d{2}/.test(timeStr)) {
      utcDateStarted = timeStr.slice(0, 10);
    }

    const eleM = body.match(/<ele>([^<]+)<\/ele>/i);
    const spdM = body.match(/<(?:[a-z0-9_-]+:)?speed>([^<]+)<\/(?:[a-z0-9_-]+:)?speed>/i);
    const crsM = body.match(/<(?:[a-z0-9_-]+:)?course>([^<]+)<\/(?:[a-z0-9_-]+:)?course>/i);
    const satM = body.match(/<sat>([^<]+)<\/sat>/i);

    const speedMs = spdM ? parseFloat(spdM[1]) : NaN;
    const courseDeg = crsM ? parseFloat(crsM[1]) : NaN;

    rawRows.push({
      utcSec,
      sats: satM ? parseInt(satM[1], 10) || 12 : 12,
      lat,
      lon,
      speedKph: Number.isFinite(speedMs) ? speedMs * 3.6 : null,
      heading: Number.isFinite(courseDeg) ? courseDeg : null,
      heightM: eleM ? parseFloat(eleM[1]) || 0 : 0,
      rpm: 0,
      gearExplicit: null,
      throttlePct: 0,
      brakeRaw: null,
      coolantC: 0,
      intakeC: 0,
      engineLoad: 0,
      gLonRaw: null,
      gLatRaw: null,
    });
  }

  if (rawRows.length < 10) {
    throw new Error('GPX file contains fewer than 10 valid timestamped <trkpt> points.');
  }

  return finalizeTelemetryRows(rawRows, {
    ...opts,
    fileName: path.basename(filePath),
    source: 'GPX Track',
    utcDateStarted,
    hasRpmCol: false,
    hasThrottleCol: false,
    hasCoolantCol: false,
    hasIntakeCol: false,
    hasLoadCol: false,
    hasGearCol: false,
  });
}

export function parseTelemetryFile(filePath, opts = {}) {
  if (/\.gpx$/i.test(filePath)) return parseGpxFile(filePath, opts);
  if (/\.csv$/i.test(filePath)) return parseCsvTelemetryFile(filePath, opts);
  return parseVboFile(filePath, opts);
}
