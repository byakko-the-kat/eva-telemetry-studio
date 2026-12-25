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

function parseVboLapTimingStart(lines, startIdx) {
  // RaceLogic VBOX / Harry's LapTimer / TrackAddict `[laptiming]` section:
  // e.g. `Start  +4791.4428  +2574.0984  +4791.4600  +2574.0920  ¬Start / Finish`
  for (let j = startIdx + 1; j < lines.length && !lines[j].trim().startsWith('['); j++) {
    const l = lines[j].trim();
    if (!/^start\b/i.test(l)) continue;
    const nums = l.match(/[+-]?\d+(?:\.\d+)?/g);
    if (nums && nums.length >= 4) {
      const aLonMin = parseFloat(nums[0]);
      const aLatMin = parseFloat(nums[1]);
      const bLonMin = parseFloat(nums[2]);
      const bLatMin = parseFloat(nums[3]);
      if ([aLonMin, aLatMin, bLonMin, bLatMin].every(Number.isFinite)) {
        // VBOX laptiming stores longitude minutes West (+) and latitude minutes North (+)
        const midLat = (aLatMin + bLatMin) / 120.0;
        const midLon = -(aLonMin + bLonMin) / 120.0;
        const isNullIsland = Math.abs(midLat) < 1e-5 && Math.abs(midLon) < 1e-5;
        if (!isNullIsland && Math.abs(midLat) <= 90 && Math.abs(midLon) <= 180) {
          return { lat: midLat, lon: midLon };
        }
      }
    }
  }
  return null;
}

export function parseVboFile(filePath, opts = {}) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);

  let colNames = [];
  let dataStart = -1;
  const comments = [];
  let utcDateStarted = '';
  let fileLapTimingSf = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const lower = line.toLowerCase();
    if (lower === '[column names]' && i + 1 < lines.length) {
      colNames = lines[i + 1].trim().split(/\s+/);
    } else if (lower === '[laptiming]') {
      fileLapTimingSf = parseVboLapTimingStart(lines, i);
    } else if (lower === '[comments]') {
      for (let j = i + 1; j < lines.length && !lines[j].trim().startsWith('['); j++) {
        const c = lines[j].trim();
        if (c) {
          comments.push(c);
          if (c.toLowerCase().startsWith('utc date started:')) {
            utcDateStarted = c.split(':').slice(1).join(':').trim();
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

  const colIdx = Object.fromEntries(colNames.map((c, idx) => [c.toLowerCase(), idx]));
  if (colIdx['time'] === undefined || colIdx['lat'] === undefined || colIdx['long'] === undefined) {
    throw new Error('Invalid VBO file: missing required time/lat/long columns.');
  }

  const hasRpmCol = colIdx['rpm-obd'] !== undefined || colIdx['rpm'] !== undefined;
  const rpmKey = colIdx['rpm-obd'] !== undefined ? 'rpm-obd' : 'rpm';
  const hasThrottleCol =
    colIdx['acceleration-obd'] !== undefined ||
    colIdx['throttle-obd'] !== undefined ||
    colIdx['throttle'] !== undefined;
  const hasBrakeCol = colIdx['brake-obd'] !== undefined || colIdx['brake'] !== undefined;
  const brakeKey = colIdx['brake-obd'] !== undefined ? 'brake-obd' : 'brake';
  const hasCoolantCol = colIdx['coolant_temp-obd'] !== undefined || colIdx['coolant'] !== undefined;
  const coolantKey = colIdx['coolant_temp-obd'] !== undefined ? 'coolant_temp-obd' : 'coolant';
  const hasIntakeCol = colIdx['intake_temp-obd'] !== undefined || colIdx['intake'] !== undefined;
  const intakeKey = colIdx['intake_temp-obd'] !== undefined ? 'intake_temp-obd' : 'intake';
  const hasLoadCol = colIdx['engine_load-obd'] !== undefined || colIdx['engine_load'] !== undefined;
  const loadKey = colIdx['engine_load-obd'] !== undefined ? 'engine_load-obd' : 'engine_load';
  const hasGearCol = colIdx['gear-obd'] !== undefined || colIdx['gear'] !== undefined;
  const gearKey = colIdx['gear-obd'] !== undefined ? 'gear-obd' : 'gear';

  const rawRows = [];

  for (let i = dataStart; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('[')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < colNames.length) continue;

    const utcSec = parseVboTimeToSec(parts[colIdx['time']]);
    // Standard VBOX .vbo format: lat in minutes North (+), long in minutes West (+)
    const latMin = parseFloat(parts[colIdx['lat']]);
    const lonMin = parseFloat(parts[colIdx['long']]);
    if (!Number.isFinite(utcSec) || !Number.isFinite(latMin) || !Number.isFinite(lonMin)) continue;
    const lat = latMin / 60.0;
    const lon = -lonMin / 60.0;
    const speedKph = parseFloat(parts[colIdx['velocity']] ?? '0') || 0;
    const heading = parseFloat(parts[colIdx['heading']] ?? '0') || 0;
    const heightM = parseFloat(parts[colIdx['height']] ?? '0') || 0;
    const sats = parseInt(parts[colIdx['sats']] ?? '0', 10) || 0;

    const rpm = hasRpmCol ? parseFloat(parts[colIdx[rpmKey]]) || 0 : 0;
    const speedObd = colIdx['speed-obd'] !== undefined ? parseFloat(parts[colIdx['speed-obd']]) || speedKph : speedKph;
    const throttleRaw =
      colIdx['acceleration-obd'] !== undefined
        ? parseFloat(parts[colIdx['acceleration-obd']]) || 0
        : colIdx['throttle-obd'] !== undefined
          ? parseFloat(parts[colIdx['throttle-obd']]) || 0
          : colIdx['throttle'] !== undefined
            ? parseFloat(parts[colIdx['throttle']]) || 0
            : 0;
    const brakeParsed = hasBrakeCol ? parseFloat(parts[colIdx[brakeKey]]) : NaN;
    const brakeRaw = Number.isFinite(brakeParsed) ? brakeParsed : null;
    const coolantC = hasCoolantCol ? parseFloat(parts[colIdx[coolantKey]]) || 0 : 0;
    const intakeC = hasIntakeCol ? parseFloat(parts[colIdx[intakeKey]]) || 0 : 0;
    const engineLoad = hasLoadCol ? parseFloat(parts[colIdx[loadKey]]) || 0 : 0;
    const gearExplicit = hasGearCol ? parseInt(parts[colIdx[gearKey]], 10) : NaN;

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
      gearExplicit: Number.isFinite(gearExplicit) ? gearExplicit : null,
    });
  }

  if (rawRows.length < 10) {
    throw new Error('VBO file contains fewer than 10 valid GPS samples.');
  }
  unwrapUtcSeconds(rawRows);

  // Calibrate OBD absolute throttle position automatically for any car (2% idle -> 99.5% WOT)
  const thrVals = rawRows.map((r) => r.throttleRaw).filter((v) => !Number.isNaN(v));
  const thrSorted = [...thrVals].sort((a, b) => a - b);
  const thrMin = hasThrottleCol ? (thrSorted[Math.floor(thrSorted.length * 0.02)] ?? 0) : 0;
  const thrMax = hasThrottleCol ? (thrSorted[Math.floor(thrSorted.length * 0.995)] ?? 100) : 100;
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
      rawGLon[i] = Math.max(-2.2, Math.min(1.5, (v1 - v0) / dt / G_ACCEL));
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

  // Vehicle-agnostic gear inference (or direct explicit gear column if present!)
  const maxRpm = safeMaxField(rawRows, (r) => r.rpm);
  const hasRpmData = hasRpmCol && maxRpm > 500;
  const inferredGears = hasRpmData
    ? inferGearRatiosFromRows(
        rawRows,
        (r) => r.speedKph,
        (r) => r.rpm
      )
    : [];

  let prevGear = 0;
  const rawGears = new Array(rawRows.length);
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    if (r.gearExplicit !== null && r.gearExplicit >= 0) {
      prevGear = r.gearExplicit;
    } else if (hasRpmData) {
      prevGear = detectGear(r.rpm, r.speedKph, prevGear, inferredGears);
    } else {
      prevGear = 0;
    }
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
    const throttlePct = hasThrottleCol
      ? Math.max(0, Math.min(100, ((r.throttleRaw - thrMin) / thrSpan) * 100))
      : 0;
    const gLon = gLonSmooth[i];
    const gLat = gLatSmooth[i];

    // If explicit brake OBD exists use it; otherwise derive responsive brake intensity from decel G
    let brakePct = 0;
    if (r.brakeRaw !== null) {
      brakePct = Math.max(0, Math.min(100, r.brakeRaw));
    } else if ((!hasThrottleCol || throttlePct < 12) && gLon < -0.14 && r.speedKph > 8) {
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
      deltaSec: null,
    };
  });

  let track = detectTrack(samples, path.basename(filePath));
  // Priority: user custom S/F override > verified built-in S/F > VBO [laptiming] Start gate > auto-straight fallback
  track = resolveBestSfForTrack(samples, track, fileLapTimingSf);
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

  const maxCoolantC = safeMaxField(samples, (s) => s.coolantC);
  const maxIntakeC = safeMaxField(samples, (s) => s.intakeC);
  const maxLoad = safeMaxField(samples, (s) => s.engineLoad);

  return {
    meta: {
      source: 'Dragy / VBOX VBO',
      utcDateStarted,
      comments,
      sampleCount: samples.length,
      startUtcSec: samples[0]?.utcSec ?? 0,
      endUtcSec: samples[samples.length - 1]?.utcSec ?? 0,
      durationSec: (samples[samples.length - 1]?.utcSec ?? 0) - (samples[0]?.utcSec ?? 0),
      throttleCalibration: { min: thrMin, max: thrMax },
      maxSpeedKph: safeMaxField(samples, (s) => s.speedKph),
      maxRpm,
      suggestedRedlineRpm: computeSuggestedRedline(maxRpm),
      maxCoolantC,
      maxIntakeC,
      channels: {
        hasRpm: hasRpmData,
        hasThrottle: hasThrottleCol && thrMax - thrMin > 2,
        hasBrake: true,
        hasCoolant: hasCoolantCol && maxCoolantC > 0,
        hasIntake: hasIntakeCol && maxIntakeC > 0,
        hasEngineLoad: hasLoadCol && maxLoad > 0,
        hasGear: hasGearCol || hasRpmData,
      },
      inferredGears,
    },
    _baseTrack: baseTrack,
    track: {
      ...track,
      bounds,
      outline: outlineSamples,
    },
    laps,
    bestLapIndex,
    samples,
  };
}

function parseCsvLine(line) {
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
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * Shared telemetry finalization pipeline used by VBO, RaceChrono CSV, AiM CSV,
 * RaceBox/Generic CSV, GPX, and standalone GoPro GPMF (GPS + IMU) extractors.
 *
 * Each element of `rawRows` should provide:
 *   utcSec, lat, lon,
 *   and optional: sats, speedKph (null -> derived), heading (null -> derived),
 *   heightM, rpm, throttlePct, brakeRaw, coolantC, intakeC, engineLoad,
 *   gearExplicit, gLonRaw, gLatRaw.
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

  // Derive heading from consecutive GPS fixes when missing (e.g. GPX, GoPro GPMF, simple CSV)
  const needsHeading = rows.every((r) => !Number.isFinite(r.heading));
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

  // Adapt smoothing radius to sample rate (~0.2s window at 20Hz; lighter for 1-5Hz GPX)
  const avgDt = (rows[rows.length - 1].utcSec - rows[0].utcSec) / Math.max(1, rows.length - 1);
  const smoothRadLon = avgDt > 0.3 ? 1 : avgDt > 0.12 ? 2 : 4;
  const smoothRadLat = avgDt > 0.3 ? 1 : avgDt > 0.12 ? 3 : 5;
  const gLonSmooth = hasExplicitGLon || opts.preSmoothedG ? rawGLon : smoothArray(rawGLon, smoothRadLon);
  const gLatSmooth = hasExplicitGLat || opts.preSmoothedG ? rawGLat : smoothArray(rawGLat, smoothRadLat);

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
    if (r.gearExplicit !== null && r.gearExplicit !== undefined && r.gearExplicit >= 0) {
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

  // Normalize brake if raw values look like bar/PSI (> 105)
  const explicitBrakes = rows.map((r) => r.brakeRaw).filter((v) => Number.isFinite(v));
  let brakeScale = 1.0;
  if (explicitBrakes.length > 20) {
    const sortedBrk = [...explicitBrakes].sort((a, b) => a - b);
    const p995 = sortedBrk[Math.floor(sortedBrk.length * 0.995)] ?? 100;
    if (p995 > 105) brakeScale = 100 / p995;
  }

  const thrVals = rows.map((r) => r.throttlePct ?? 0);
  const thrMin = thrVals.reduce((m, v) => Math.min(m, v), Infinity);
  const thrMax = thrVals.reduce((m, v) => Math.max(m, v), -Infinity);
  const hasThrottleData = Boolean(opts.hasThrottleCol ?? true) && thrMax - thrMin > 2;

  const samples = rows.map((r, i) => {
    const gLon = Math.max(-2.2, Math.min(1.5, gLonSmooth[i]));
    const gLat = Math.max(-2.2, Math.min(2.2, gLatSmooth[i]));
    const throttlePct = hasThrottleData ? Math.max(0, Math.min(100, r.throttlePct ?? 0)) : 0;
    const hasExplicitBrake = Number.isFinite(r.brakeRaw);
    const brakePct = hasExplicitBrake
      ? Math.max(0, Math.min(100, r.brakeRaw * brakeScale))
      : (!hasThrottleData || throttlePct < 12) && gLon < -0.14 && r.speedKph > 8
        ? Math.max(0, Math.min(100, ((-gLon - 0.14) / 1.05) * 100))
        : 0;

    return {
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
      brakeDerived: !hasExplicitBrake,
      gLon,
      gLat,
      coolantC: Number.isFinite(r.coolantC) ? r.coolantC : 0,
      intakeC: Number.isFinite(r.intakeC) ? r.intakeC : 0,
      engineLoad: Number.isFinite(r.engineLoad) ? r.engineLoad : 0,
      lapNumber: 0,
      lapTimeSec: 0,
      lapDistM: 0,
      deltaSec: null,
    };
  });

  let track = detectTrack(samples, opts.fileName || 'SESSION');
  track = resolveBestSfForTrack(samples, track, null);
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

  const maxCoolantC = safeMaxField(samples, (s) => s.coolantC);
  const maxIntakeC = safeMaxField(samples, (s) => s.intakeC);
  const maxLoad = safeMaxField(samples, (s) => s.engineLoad);

  return {
    meta: {
      source: opts.source || 'Telemetry',
      utcDateStarted: opts.utcDateStarted || '',
      comments: opts.comments || [],
      sampleCount: samples.length,
      startUtcSec: samples[0]?.utcSec ?? 0,
      endUtcSec: samples[samples.length - 1]?.utcSec ?? 0,
      durationSec: (samples[samples.length - 1]?.utcSec ?? 0) - (samples[0]?.utcSec ?? 0),
      maxSpeedKph: safeMaxField(samples, (s) => s.speedKph),
      maxRpm,
      suggestedRedlineRpm: computeSuggestedRedline(maxRpm),
      maxCoolantC,
      maxIntakeC,
      channels: {
        hasRpm: hasRpmData,
        hasThrottle: hasThrottleData,
        hasBrake: true,
        hasCoolant: Boolean(opts.hasCoolantCol ?? true) && maxCoolantC > 0,
        hasIntake: Boolean(opts.hasIntakeCol ?? true) && maxIntakeC > 0,
        hasEngineLoad: Boolean(opts.hasLoadCol ?? true) && maxLoad > 0,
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
 * Parse flexible timestamp cells across RaceChrono, AiM, RaceBox, TrackAddict, Harry's LapTimer, and GPX.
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
 *   - RaceChrono v3 CSV
 *   - RaceBox / TrackAddict / Harry's LapTimer / Generic GPS+OBD CSV
 */
export function parseCsvTelemetryFile(filePath, opts = {}) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);

  const isAim = lines.slice(0, 12).some((l) => /"format"\s*,\s*"aim/i.test(l) || /^format\s*,\s*aim/i.test(l));
  const isRaceBox = lines.slice(0, 12).some((l) => /racebox/i.test(l));
  const isTrackAddict = lines.slice(0, 12).some((l) => /trackaddict|harry'?s\s*laptimer/i.test(l));

  let headerIdx = -1;
  let headers = [];
  for (let i = 0; i < Math.min(60, lines.length); i++) {
    const cols = parseCsvLine(lines[i]).map((h) => h.trim().toLowerCase());
    if (cols.length < 3) continue;
    const hasLat = cols.some((h) => /\blat(?:itude)?\b/.test(h) || h.includes('gps latitude') || h.includes('latitude'));
    const hasLon = cols.some((h) => /\b(?:lon|lng|longitude)\b/.test(h) || h.includes('gps longitude') || h.includes('longitude'));
    const hasTime = cols.some(
      (h) => h === 'time' || h.includes('timestamp') || h.includes('time (') || h.includes('elapsed') || h === 'utc'
    );
    if (hasLat && hasLon && hasTime) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }
  if (headerIdx === -1) {
    throw new Error(
      'Unsupported CSV format: expected header row with Time/Timestamp, Latitude, and Longitude columns (RaceChrono, AiM, RaceBox, TrackAddict, or generic CSV).'
    );
  }

  const findCol = (...pats) => {
    for (const p of pats) {
      const idx = headers.findIndex((h) => (p instanceof RegExp ? p.test(h) : h.includes(p)));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const cTime = findCol(/^timestamp$/, /^time$/, /^time\b/, 'timestamp', 'elapsed', /^utc$/);
  const cLat = findCol('gps latitude', 'latitude', /^lat\b/);
  const cLon = findCol('gps longitude', 'longitude', /^lon\b/, /^lng\b/);
  const cSpd = findCol('gps speed', 'speed', 'velocity');
  const cHead = findCol('gps heading', 'bearing', 'heading', 'course');
  const cAlt = findCol('gps altitude', 'altitude', 'elevation', 'height', /^alt\b/);
  const cSat = findCol('gps satellites', 'satellites', 'sats', /^sat\b/);
  const cRpm = findCol('engine rpm', 'engine speed', /\brpm\b/, 'rpm');
  const cGear = findCol(/\bgear\b/, 'gear');
  const cThr = findCol('throttle', /\btps\b/, /\bpps\b/, /\baps\b/, 'accelerator');
  const cBrk = findCol('brake press', 'brake pos', 'brake', /\bbrk\b/);
  const cCool = findCol('coolant', 'water temp', 'water_temp', /\bect\b/);
  const cIntk = findCol('intake', 'air temp', /\biat\b/);
  const cLoad = findCol('engine_load', 'engine load', /\bload\b/);
  const cGLon = findCol('longitudinal_acc', 'gps lonacc', 'lonacc', 'longitudinal g', 'gforcey', 'accel y', 'g_lon', 'accel_lon');
  const cGLat = findCol('lateral_acc', 'gps latacc', 'latacc', 'lateral g', 'gforcex', 'accel x', 'g_lat', 'accel_lat');

  // Detect units from header text first
  let explicitSpdMult = null;
  let tempIsFahrenheit = false;
  let gIsMps2 = false;
  const spdHeader = cSpd >= 0 ? headers[cSpd] || '' : '';
  if (spdHeader.includes('m/s')) explicitSpdMult = 3.6;
  else if (spdHeader.includes('mph')) explicitSpdMult = 1.60934;
  else if (spdHeader.includes('km/h') || spdHeader.includes('kph')) explicitSpdMult = 1.0;

  const coolHeader = cCool >= 0 ? headers[cCool] || '' : '';
  if (/°f|\(f\)|\bf\b/i.test(coolHeader)) tempIsFahrenheit = true;

  // Inspect optional units row right after header (RaceChrono v3 & AiM Race Studio both place units on headerIdx + 1)
  let dataStartIdx = headerIdx + 1;
  if (headerIdx + 1 < lines.length && lines[headerIdx + 1].trim()) {
    const nextCols = parseCsvLine(lines[headerIdx + 1]).map((c) => c.trim().toLowerCase());
    const looksLikeUnitsRow =
      !Number.isFinite(parseFlexibleTimeSec(nextCols[cTime])) &&
      nextCols.some((tok) => /^(s|sec|deg|°|m|ft|m\/s|km\/h|kph|mph|rpm|%|g|m\/s2|m\/s²|c|°c|f|°f|bar|psi)$/.test(tok));
    if (looksLikeUnitsRow) {
      dataStartIdx = headerIdx + 2;
      const spdUnit = cSpd >= 0 ? nextCols[cSpd] || '' : '';
      if (spdUnit.includes('m/s')) explicitSpdMult = 3.6;
      else if (spdUnit.includes('mph')) explicitSpdMult = 1.60934;
      else if (spdUnit.includes('km/h') || spdUnit.includes('kph')) explicitSpdMult = 1.0;

      const coolUnit = cCool >= 0 ? nextCols[cCool] || '' : '';
      if (coolUnit === 'f' || coolUnit === '°f') tempIsFahrenheit = true;

      const gUnit = (cGLon >= 0 ? nextCols[cGLon] : cGLat >= 0 ? nextCols[cGLat] : '') || '';
      if (gUnit.includes('m/s')) gIsMps2 = true;
    }
  }

  const optFloat = (cols, idx) => {
    if (idx < 0 || idx >= cols.length) return null;
    const rawStr = cols[idx].trim();
    if (!rawStr) return null;
    const v = parseFloat(rawStr);
    return Number.isFinite(v) ? v : null;
  };

  const toC = (v) => (tempIsFahrenheit ? ((v - 32) * 5) / 9 : v);
  const gDiv = gIsMps2 ? 9.80665 : 1.0;

  const rawRows = [];
  let maxRawSpd = 0;
  for (let i = dataStartIdx; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = parseCsvLine(line);
    const lat = parseFloat(cols[cLat]);
    const lon = parseFloat(cols[cLon]);
    const utcSec = parseFlexibleTimeSec(cols[cTime]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(utcSec)) continue;
    if (Math.abs(lat) < 1e-5 && Math.abs(lon) < 1e-5) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const spdRaw = optFloat(cols, cSpd);
    if (spdRaw !== null && spdRaw > maxRawSpd) maxRawSpd = spdRaw;
    const gearVal = optFloat(cols, cGear);
    const gLonVal = optFloat(cols, cGLon);
    const gLatVal = optFloat(cols, cGLat);
    const coolVal = optFloat(cols, cCool);
    const intkVal = optFloat(cols, cIntk);

    rawRows.push({
      utcSec,
      sats: cSat >= 0 ? parseInt(cols[cSat], 10) || 12 : 12,
      lat,
      lon,
      spdRaw,
      heading: optFloat(cols, cHead),
      heightM: optFloat(cols, cAlt) ?? 0,
      rpm: optFloat(cols, cRpm) ?? 0,
      gearExplicit: gearVal !== null ? Math.round(gearVal) : null,
      throttlePct: Math.max(0, Math.min(100, optFloat(cols, cThr) ?? 0)),
      brakeRaw: optFloat(cols, cBrk),
      coolantC: coolVal !== null ? Math.round(toC(coolVal)) : 0,
      intakeC: intkVal !== null ? Math.round(toC(intkVal)) : 0,
      engineLoad: cLoad >= 0 ? Math.round(optFloat(cols, cLoad) ?? 0) : 0,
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
    : isRaceBox
      ? 'RaceBox CSV'
      : isTrackAddict
        ? 'TrackAddict / HLT CSV'
        : 'RaceChrono / Telemetry CSV';

  return finalizeTelemetryRows(rawRows, {
    ...opts,
    fileName: path.basename(filePath),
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
