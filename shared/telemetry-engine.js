/**
 * Shared 60fps Telemetry Interpolation, Shift Detection, Lap Hold, Sector Splits & Peak-G Engine.
 * Runs identically in both Browser Preview and Node Skia Worker Pool.
 */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpOptional(a, b, t) {
  const aOk = Number.isFinite(a);
  const bOk = Number.isFinite(b);
  if (aOk && bOk) return lerp(a, b, t);
  if (aOk) return a;
  if (bOk) return b;
  return null;
}

function lerpAngleDeg(a, b, t) {
  let diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

export class TelemetryEngine {
  constructor(payload) {
    this.meta = payload.meta;
    this.channels = {
      hasRpm: true,
      hasThrottle: true,
      hasBrake: true,
      hasCoolant: true,
      hasIntake: true,
      hasEngineLoad: true,
      hasGear: true,
      ...(payload.meta?.channels || {}),
    };
    this.availableChannels = Array.isArray(payload.meta?.availableChannels)
      ? payload.meta.availableChannels
      : [
          ...(this.channels.hasCoolant !== false ? ['coolantC'] : []),
          ...(this.channels.hasOilTemp ? ['oilTempC'] : []),
          ...(this.channels.hasBoost ? ['boostBar'] : []),
          ...(this.channels.hasIntake !== false ? ['intakeC'] : []),
          ...(this.channels.hasEngineLoad !== false ? ['engineLoad'] : []),
          ...(this.channels.hasOilPress ? ['oilPressBar'] : []),
          ...(this.channels.hasTransTemp ? ['transTempC'] : []),
          ...(this.channels.hasBrakePress ? ['brakePressBar'] : []),
          ...(this.channels.hasSteer ? ['steerDeg'] : []),
          ...(this.channels.hasAfr ? ['afr'] : []),
          ...(this.channels.hasEgt ? ['egtC'] : []),
          ...(this.channels.hasVoltage ? ['voltageV'] : []),
          'combinedG',
          'altitudeM',
          'speedPeak',
        ];
    this.track = payload.track;
    this.laps = payload.laps || [];
    this.bestLapIndex = payload.bestLapIndex ?? -1;
    this.samples = payload.samples || [];
    let rawStartUtc = payload.video?.videoStartUtcSec ?? this.meta?.startUtcSec ?? 0;
    if (this.samples.length > 0 && Number.isFinite(rawStartUtc)) {
      const firstSampleUtc = this.samples[0].utcSec;
      if (rawStartUtc - firstSampleUtc < -43200) rawStartUtc += 86400;
      else if (rawStartUtc - firstSampleUtc > 43200) rawStartUtc -= 86400;
    }
    this.videoStartUtcSec = rawStartUtc;
    this.bestLap = this.bestLapIndex >= 0 ? this.laps[this.bestLapIndex] : null;

    // 1. Pre-detect gear change events (direction + RPM for Upshift Wave & Downshift Rev-Match FX!)
    this.gearEvents = [];
    for (let i = 1; i < this.samples.length; i++) {
      const prev = this.samples[i - 1];
      const curr = this.samples[i];
      if (curr.gear !== prev.gear && curr.gear > 0 && prev.gear > 0) {
        this.gearEvents.push({
          utcSec: curr.utcSec,
          fromGear: prev.gear,
          toGear: curr.gear,
          dir: curr.gear > prev.gear ? 1 : -1,
          rpm: Math.max(prev.rpm, curr.rpm),
        });
      }
    }

    // 2. Precompute Lap Completion Freeze events (for 4s Start/Finish hold, NEW BEST laser sweep & chronological Lap History!)
    this.lapCompletions = [];
    let runningBest = Infinity;
    for (const lap of this.laps) {
      const isPitOrSlow = Boolean(lap.isPitOrSlow);
      const isNewBest = !isPitOrSlow && lap.durationSec < runningBest;
      if (isNewBest) runningBest = lap.durationSec;
      this.lapCompletions.push({
        utcSec: lap.endUtc,
        lapNumber: lap.lapNumber,
        durationSec: lap.durationSec,
        deltaVsPrevBest: lap.deltaVsPrevBest ?? null,
        isNewBest,
        isPitOrSlow,
      });
    }

    // Precompute running session/lap peak speed for each sample (for GPS-only speedPeak MAGI slot!)
    this.runningPeakSpeedKph = new Float32Array(this.samples.length);
    let curLapNum = -1;
    let curPeak = 0;
    for (let i = 0; i < this.samples.length; i++) {
      const s = this.samples[i];
      const ln = s.lapNumber || 0;
      if (ln !== curLapNum && ln > 0) {
        curLapNum = ln;
        curPeak = 0;
      }
      const spd = s.speedKph || 0;
      if (spd > curPeak) curPeak = spd;
      this.runningPeakSpeedKph[i] = curPeak;
    }

    // 3. Auto-calibrate tire grip limit (99th percentile combined G across moving samples, e.g. ~1.25G for 200TW)
    if (Number.isFinite(this.meta?.gripLimitG) && this.meta.gripLimitG >= 0.8) {
      this.gripLimitG = this.meta.gripLimitG;
    } else {
      const movingGs = [];
      for (let i = 0; i < this.samples.length; i++) {
        const s = this.samples[i];
        if ((s.speedKph || 0) >= 25) {
          const g = Math.hypot(s.gLon || 0, s.gLat || 0);
          if (Number.isFinite(g) && g > 0.05) movingGs.push(g);
        }
      }
      if (movingGs.length >= 40) {
        movingGs.sort((a, b) => a - b);
        const p99 = movingGs[Math.min(movingGs.length - 1, Math.floor(movingGs.length * 0.99))];
        this.gripLimitG = Number(Math.max(0.9, Math.min(2.2, p99)).toFixed(2));
      } else {
        this.gripLimitG = 1.25;
      }
    }
  }

  videoTimeToUtc(videoTimeSec, syncOffsetSec = 0) {
    return this.videoStartUtcSec + videoTimeSec + syncOffsetSec;
  }

  utcToVideoTime(utcSec, syncOffsetSec = 0) {
    return utcSec - this.videoStartUtcSec - syncOffsetSec;
  }

  /**
   * Precompute summary metrics for a clip window [startSec, endSec] (for the PB MAGI Outro Card).
   */
  computeClipStats(startSec, endSec, syncOffsetSec = 0) {
    if (!this.samples.length) {
      return {
        lapNumber: 0,
        lapTimeSec: Math.max(0, endSec - startSec),
        deltaVsPrevBest: null,
        isNewBest: false,
        maxSpeedKph: 0,
        maxBrakeG: 0,
        maxCornerG: 0,
        maxCoolantC: 0,
        maxRpm: 0,
        trackName: this.track?.shortName || this.track?.name || 'CIRCUIT',
      };
    }
    const startUtc = this.videoTimeToUtc(startSec, syncOffsetSec);
    const endUtc = this.videoTimeToUtc(endSec, syncOffsetSec);
    const firstUtc = this.samples[0].utcSec;
    const lastUtc = this.samples[this.samples.length - 1].utcSec;
    if (endUtc < firstUtc - 0.5 || startUtc > lastUtc + 0.5) {
      return {
        lapNumber: 0,
        lapTimeSec: Math.max(0, endSec - startSec),
        deltaVsPrevBest: null,
        isNewBest: false,
        maxSpeedKph: 0,
        maxBrakeG: 0,
        maxCornerG: 0,
        maxCoolantC: 0,
        maxRpm: 0,
        trackName: this.track?.shortName || this.track?.name || 'CIRCUIT',
      };
    }
    const lo = Math.max(0, this.findIndexAtUtc(startUtc));
    const hi = Math.min(this.samples.length - 1, this.findIndexAtUtc(endUtc));

    // Best lap that completes inside [startUtc, endUtc], falling back to session best lap
    let lapObj = null;
    let lapRef = null;
    for (let i = 0; i < this.lapCompletions.length; i++) {
      const c = this.lapCompletions[i];
      if (c.utcSec >= startUtc && c.utcSec <= endUtc + 0.05) {
        if (!lapRef || c.durationSec < lapRef.durationSec) {
          lapRef = c;
          lapObj = this.laps[i] || null;
        }
      }
    }
    if (!lapRef && this.bestLap) {
      lapObj = this.bestLap;
      lapRef = {
        lapNumber: this.bestLap.lapNumber,
        durationSec: this.bestLap.durationSec,
        deltaVsPrevBest: this.bestLap.deltaVsPrevBest ?? null,
        isNewBest: true,
      };
    }

    // Measure peak telemetry across that full completed lap (guard against sliced worker sample arrays!)
    const hasValidLapIdx =
      lapObj &&
      Number.isInteger(lapObj.startSampleIdx) &&
      Number.isInteger(lapObj.endSampleIdx) &&
      lapObj.startSampleIdx >= 0 &&
      lapObj.endSampleIdx >= lapObj.startSampleIdx &&
      lapObj.endSampleIdx < this.samples.length &&
      Math.abs(this.samples[lapObj.startSampleIdx].utcSec - lapObj.startUtc) < 1.0;
    const statLo = hasValidLapIdx ? lapObj.startSampleIdx : lo;
    const statHi = hasValidLapIdx ? lapObj.endSampleIdx : hi;

    let maxSpeedKph = 0;
    let maxBrakeG = 0;
    let maxCornerG = 0;
    let maxCoolantC = 0;
    let maxRpm = 0;
    for (let i = statLo; i <= statHi; i++) {
      const s = this.samples[i];
      if (!s) continue;
      if ((s.speedKph || 0) > maxSpeedKph) maxSpeedKph = s.speedKph;
      if (-(s.gLon || 0) > maxBrakeG) maxBrakeG = -s.gLon;
      if (Math.abs(s.gLat || 0) > maxCornerG) maxCornerG = Math.abs(s.gLat);
      if ((s.coolantC || 0) > maxCoolantC) maxCoolantC = s.coolantC;
      if ((s.rpm || 0) > maxRpm) maxRpm = s.rpm;
    }

    return {
      lapNumber: lapRef?.lapNumber ?? 0,
      lapTimeSec: lapRef?.durationSec ?? Math.max(0, endSec - startSec),
      deltaVsPrevBest: lapRef?.deltaVsPrevBest ?? null,
      isNewBest: Boolean(lapRef?.isNewBest),
      maxSpeedKph,
      maxBrakeG,
      maxCornerG,
      maxCoolantC: Math.round(maxCoolantC),
      maxRpm: Math.round(maxRpm),
      trackName: this.track?.shortName || this.track?.name || 'CIRCUIT',
    };
  }

  findIndexAtUtc(utcSec) {
    const arr = this.samples;
    if (arr.length === 0) return -1;
    if (utcSec <= arr[0].utcSec) return 0;
    if (utcSec >= arr[arr.length - 1].utcSec) return arr.length - 1;
    let lo = 0;
    let hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].utcSec < utcSec) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  sampleAtVideoTime(videoTimeSec, syncOffsetSec = 0, clipElapsedSec = null) {
    const arr = this.samples;
    if (!arr.length) return null;

    const utcSec = this.videoTimeToUtc(videoTimeSec, syncOffsetSec);
    const hiIdx = this.findIndexAtUtc(utcSec);
    const loIdx = Math.max(0, hiIdx - 1);
    const s0 = arr[loIdx];
    const s1 = arr[hiIdx];
    const dt = s1.utcSec - s0.utcSec;
    const f = dt > 1e-6 ? Math.max(0, Math.min(1, (utcSec - s0.utcSec) / dt)) : 0;

    // Most recent gear shift event (binary search over sorted gearEvents)
    let sinceShiftSec = 99;
    let shiftDir = 0;
    let shiftRpm = 0;
    if (this.gearEvents.length > 0) {
      let gLo = 0;
      let gHi = this.gearEvents.length - 1;
      let foundIdx = -1;
      while (gLo <= gHi) {
        const mid = (gLo + gHi) >> 1;
        if (this.gearEvents[mid].utcSec <= utcSec) {
          foundIdx = mid;
          gLo = mid + 1;
        } else {
          gHi = mid - 1;
        }
      }
      if (foundIdx >= 0) {
        const ev = this.gearEvents[foundIdx];
        sinceShiftSec = utcSec - ev.utcSec;
        shiftDir = ev.dir;
        shiftRpm = ev.rpm;
      }
    }

    // Active lap (iterate in reverse so exact S/F boundary lap[i].endUtc === lap[i+1].startUtc resolves to the new lap!)
    let activeLap = null;
    for (let i = this.laps.length - 1; i >= 0; i--) {
      const lap = this.laps[i];
      if (utcSec >= lap.startUtc && utcSec <= lap.endUtc) {
        activeLap = lap;
        break;
      }
    }

    // Start/Finish Lap Completion Freeze (4.0 seconds after crossing S/F!)
    let lapHold = null;
    for (let i = this.lapCompletions.length - 1; i >= 0; i--) {
      const c = this.lapCompletions[i];
      const age = utcSec - c.utcSec;
      if (age >= 0 && age <= 4.0) {
        lapHold = { ...c, ageSec: age };
        break;
      }
    }

    // Chronological completed lap list (Dragy Lap style — only laps already finished by utcSec!)
    const completedLaps = [];
    let bestSoFarSec = null;
    for (const c of this.lapCompletions) {
      if (c.utcSec <= utcSec) {
        if (bestSoFarSec === null || c.durationSec < bestSoFarSec) {
          bestSoFarSec = c.durationSec;
        }
        completedLaps.push({
          lapNumber: c.lapNumber,
          durationSec: c.durationSec,
          isBestSoFar: false,
        });
      }
    }
    if (bestSoFarSec !== null) {
      for (const cl of completedLaps) {
        if (Math.abs(cl.durationSec - bestSoFarSec) < 0.005) cl.isBestSoFar = true;
      }
    }

    const speedKph = lerp(s0.speedKph ?? 0, s1.speedKph ?? 0, f);
    const rpm = lerp(s0.rpm ?? 0, s1.rpm ?? 0, f);
    const throttlePct = lerp(s0.throttlePct ?? 0, s1.throttlePct ?? 0, f);
    const brakePct = lerp(s0.brakePct ?? 0, s1.brakePct ?? 0, f);
    const gLon = lerp(s0.gLon ?? 0, s1.gLon ?? 0, f);
    const gLat = lerp(s0.gLat ?? 0, s1.gLat ?? 0, f);
    const gTotal = Math.hypot(gLon, gLat);
    const engineLoadRaw = lerpOptional(s0.engineLoad, s1.engineLoad, f);
    const engineLoadNum = engineLoadRaw ?? 0;
    const gripRatio = this.gripLimitG > 0 ? gTotal / this.gripLimitG : 0;

    // SYNC % blends engine output with tire grip saturation: cruises ~70-82%, bursts past 100% at tire limit!
    const hasEngineSync = this.channels.hasRpm !== false || this.channels.hasEngineLoad !== false;
    const baseSync = hasEngineSync
      ? 42.0 + Math.min(1.05, rpm / 6800) * 30.0 + (engineLoadNum / 100) * 12.0
      : 56.0 + Math.min(1.0, speedKph / 180) * 18.0;
    const gripSyncBoost = Math.min(1.2, gripRatio) * 26.5;
    const syncPct = Math.max(40.0, Math.min(105.0, baseSync + gripSyncBoost));
    const syncOverdrive = syncPct >= 100.0;

    // Collect rolling 5.0s trace history, 2.4s G-tail (covers combat envelope release), 4.0s GPS comet trail, 2.5s Peak-G, and 0.9s thermal window
    const traceHistory = [];
    const gTail = [];
    const mapTrail = [];
    const coolantWindow = [];
    let peakG = { gLat, gLon, gTotal, ageSec: 0 };

    const traceStartUtc = utcSec - 5.0;
    const mapTrailStartUtc = utcSec - 4.0;
    const peakStartUtc = utcSec - 2.5;
    const gTailStartUtc = utcSec - 2.4;
    const coolantWinStartUtc = utcSec - 0.9;
    const startIdx = this.findIndexAtUtc(traceStartUtc);

    for (let i = Math.max(0, startIdx); i <= hiIdx; i++) {
      const pt = arr[i];
      if (pt.utcSec >= utcSec - 1e-4) break;
      const ageSec = utcSec - pt.utcSec;
      const ptThr = pt.throttlePct ?? 0;
      const ptBrk = pt.brakePct ?? 0;
      const ptGLon = pt.gLon ?? 0;
      const ptGLat = pt.gLat ?? 0;
      traceHistory.push({
        ageSec,
        throttlePct: ptThr,
        brakePct: ptBrk,
      });
      if (pt.utcSec >= mapTrailStartUtc && i % 2 === 0) {
        mapTrail.push({ ageSec, lat: pt.lat, lon: pt.lon });
      }
      if (pt.utcSec >= peakStartUtc) {
        const ptG = Math.hypot(ptGLon, ptGLat);
        if (ptG > peakG.gTotal) {
          peakG = { gLat: ptGLat, gLon: ptGLon, gTotal: ptG, ageSec };
        }
      }
      if (pt.utcSec >= gTailStartUtc) {
        gTail.push({ ageSec, gLat: ptGLat, gLon: ptGLon, throttlePct: ptThr, brakePct: ptBrk });
      }
      if (pt.utcSec >= coolantWinStartUtc) {
        coolantWindow.push({
          ageSec,
          coolantC: Number.isFinite(pt.coolantC) ? pt.coolantC : null,
          oilTempC: Number.isFinite(pt.oilTempC) ? pt.oilTempC : null,
        });
      }
    }
    const curLat = lerp(s0.lat ?? 0, s1.lat ?? 0, f);
    const curLon = lerp(s0.lon ?? 0, s1.lon ?? 0, f);
    const curCoolantRaw = lerpOptional(s0.coolantC, s1.coolantC, f);
    const curCoolantC = curCoolantRaw !== null ? Math.round(curCoolantRaw) : null;
    const curIntakeRaw = lerpOptional(s0.intakeC, s1.intakeC, f);
    const curIntakeC = curIntakeRaw !== null ? Math.round(curIntakeRaw) : null;
    const curOilTempRaw = lerpOptional(s0.oilTempC, s1.oilTempC, f);
    const curOilTempC = curOilTempRaw !== null ? Math.round(curOilTempRaw) : null;
    const curBoostRaw = lerpOptional(s0.boostBar, s1.boostBar, f);
    const curOilPressRaw = lerpOptional(s0.oilPressBar, s1.oilPressBar, f);
    const curTransTempRaw = lerpOptional(s0.transTempC, s1.transTempC, f);
    const curBrakePressRaw = lerpOptional(s0.brakePressBar, s1.brakePressBar, f);
    const curSteerRaw = lerpOptional(s0.steerDeg, s1.steerDeg, f);
    const curAfrRaw = lerpOptional(s0.afr, s1.afr, f);
    const curEgtRaw = lerpOptional(s0.egtC, s1.egtC, f);
    const curVoltRaw = lerpOptional(s0.voltageV, s1.voltageV, f);
    const curHeightM = Math.round(lerp(s0.heightM ?? 0, s1.heightM ?? 0, f));
    const curPeakSpd = Math.max(speedKph, this.runningPeakSpeedKph[loIdx] || 0);

    traceHistory.push({ ageSec: 0, throttlePct, brakePct });
    mapTrail.push({ ageSec: 0, lat: curLat, lon: curLon });
    gTail.push({ ageSec: 0, gLat, gLon, throttlePct, brakePct });
    coolantWindow.push({ ageSec: 0, coolantC: curCoolantC, oilTempC: curOilTempC });

    // Separate live delta from lapHold so disabling lapHoldFx in HUD still shows accurate live delta!
    // Never interpolate deltaSec across a lap boundary (s0 and s1 must belong to activeLap).
    let hasLiveDelta = false;
    let liveDeltaSec = 0;
    if (
      activeLap &&
      s0.lapNumber === activeLap.lapNumber &&
      s1.lapNumber === activeLap.lapNumber &&
      typeof s0.deltaSec === 'number' &&
      typeof s1.deltaSec === 'number'
    ) {
      hasLiveDelta = true;
      liveDeltaSec = lerp(s0.deltaSec, s1.deltaSec, f);
    } else if (activeLap && s1.lapNumber === activeLap.lapNumber && typeof s1.deltaSec === 'number') {
      hasLiveDelta = true;
      liveDeltaSec = s1.deltaSec;
    }

    let hasDelta = hasLiveDelta;
    let deltaSec = liveDeltaSec;
    if (lapHold) {
      if (typeof lapHold.deltaVsPrevBest === 'number') {
        hasDelta = true;
        deltaSec = lapHold.deltaVsPrevBest;
      } else {
        hasDelta = false;
        deltaSec = 0;
      }
    }

    return {
      videoTimeSec,
      clipElapsedSec,
      utcSec,
      channels: this.channels,
      availableChannels: this.availableChannels,
      inBounds: utcSec >= arr[0].utcSec - 0.5 && utcSec <= arr[arr.length - 1].utcSec + 0.5,
      sats: s1.sats ?? 0,
      lat: curLat,
      lon: curLon,
      heightM: curHeightM,
      heading: lerpAngleDeg(s0.heading ?? 0, s1.heading ?? 0, f),
      speedKph,
      lapPeakSpeedKph: curPeakSpd,
      rpm,
      gear: (f < 0.5 ? s0.gear : s1.gear) ?? 0,
      sinceShiftSec,
      shiftDir,
      shiftRpm,
      throttlePct,
      brakePct,
      brakeDerived: Boolean(s1.brakeDerived),
      gLon,
      gLat,
      gTotal,
      gripLimitG: this.gripLimitG,
      gripRatio,
      peakG,
      coolantC: curCoolantC,
      intakeC: curIntakeC,
      engineLoad: engineLoadRaw !== null ? Math.round(engineLoadRaw) : null,
      oilTempC: curOilTempC,
      boostBar: curBoostRaw !== null ? Math.round(curBoostRaw * 100) / 100 : null,
      oilPressBar: curOilPressRaw !== null ? Math.round(curOilPressRaw * 10) / 10 : null,
      transTempC: curTransTempRaw !== null ? Math.round(curTransTempRaw) : null,
      brakePressBar: curBrakePressRaw !== null ? Math.round(curBrakePressRaw) : null,
      steerDeg: curSteerRaw !== null ? Math.round(curSteerRaw) : null,
      afr: curAfrRaw !== null ? Math.round(curAfrRaw * 10) / 10 : null,
      egtC: curEgtRaw !== null ? Math.round(curEgtRaw) : null,
      voltageV: curVoltRaw !== null ? Math.round(curVoltRaw * 10) / 10 : null,
      syncPct,
      syncOverdrive,
      lapNumber: activeLap ? activeLap.lapNumber : 0,
      lapTimeSec: activeLap ? Math.max(0, utcSec - activeLap.startUtc) : 0,
      bestLapSec: bestSoFarSec,
      hasDelta,
      deltaSec,
      hasLiveDelta,
      liveDeltaSec,
      lapHold,
      completedLaps,
      traceHistory,
      gTail,
      mapTrail,
      coolantWindow,
    };
  }
}

export function formatLapTime(sec) {
  if (!sec || sec <= 0 || !Number.isFinite(sec)) return '--:--.---';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec - Math.floor(sec)) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}
