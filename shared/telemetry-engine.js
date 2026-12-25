/**
 * Shared 60fps Telemetry Interpolation, Shift Detection, Lap Hold, Sector Splits & Peak-G Engine.
 * Runs identically in both Browser Preview and Node Skia Worker Pool.
 */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngleDeg(a, b, t) {
  let diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

export class TelemetryEngine {
  constructor(payload) {
    this.meta = payload.meta;
    this.track = payload.track;
    this.laps = payload.laps || [];
    this.bestLapIndex = payload.bestLapIndex ?? -1;
    this.samples = payload.samples || [];
    this.videoStartUtcSec = payload.video?.videoStartUtcSec ?? this.meta.startUtcSec;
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

    // 2. Precompute Lap Completion Freeze events (for 4s Start/Finish hold & NEW BEST laser sweep!)
    this.lapCompletions = [];
    let runningBest = Infinity;
    for (const lap of this.laps) {
      const isNewBest = lap.durationSec < runningBest;
      if (isNewBest) runningBest = lap.durationSec;
      this.lapCompletions.push({
        utcSec: lap.endUtc,
        lapNumber: lap.lapNumber,
        durationSec: lap.durationSec,
        deltaVsPrevBest: lap.deltaVsPrevBest ?? null,
        isNewBest,
      });
    }

    // 3. Precompute S1 / S2 / S3 Sector Splits (33.3% / 66.6% / 100% track distance)
    this.bestSectorTimes = [Infinity, Infinity, Infinity];
    this.lapSectors = new Map(); // lapNumber -> [{ sector, endUtc, durationSec, isBestSector, deltaSec }]
    const rawSectorsByLap = [];

    for (const lap of this.laps) {
      const len = lap.lengthM || 1;
      const boundaries = [len / 3, (len * 2) / 3, len];
      const crossTimes = [lap.startUtc, null, null, lap.endUtc];

      for (let i = lap.startSampleIdx; i <= lap.endSampleIdx && i < this.samples.length; i++) {
        const d = this.samples[i].lapDistM;
        if (crossTimes[1] === null && d >= boundaries[0]) crossTimes[1] = this.samples[i].utcSec;
        if (crossTimes[2] === null && d >= boundaries[1]) crossTimes[2] = this.samples[i].utcSec;
      }
      if (crossTimes[1] === null) crossTimes[1] = lap.startUtc + lap.durationSec / 3;
      if (crossTimes[2] === null) crossTimes[2] = lap.startUtc + (lap.durationSec * 2) / 3;

      const secs = [
        { sector: 1, endUtc: crossTimes[1], durationSec: crossTimes[1] - crossTimes[0] },
        { sector: 2, endUtc: crossTimes[2], durationSec: crossTimes[2] - crossTimes[1] },
        { sector: 3, endUtc: crossTimes[3], durationSec: crossTimes[3] - crossTimes[2] },
      ];
      secs.forEach((s, idx) => {
        if (s.durationSec > 5 && s.durationSec < this.bestSectorTimes[idx]) {
          this.bestSectorTimes[idx] = s.durationSec;
        }
      });
      rawSectorsByLap.push({ lapNumber: lap.lapNumber, secs });
    }

    // Chronological + Session-Purple F1 Sector Coloring:
    //  - 'purple': Overall fastest sector of the entire session
    //  - 'green':  New personal best sector so far (or initial Lap 1 baseline)
    //  - 'amber':  Slower than best sector achieved so far
    const runningBestSector = [Infinity, Infinity, Infinity];
    this.allSectorEvents = [];
    for (const entry of rawSectorsByLap) {
      const enriched = entry.secs.map((s, idx) => {
        const sessionBest = this.bestSectorTimes[idx];
        const prevBest = runningBestSector[idx];
        const isPurple = Math.abs(s.durationSec - sessionBest) < 0.005;
        const isFirstLap = !Number.isFinite(prevBest);
        const deltaSec = isFirstLap ? 0 : s.durationSec - prevBest;
        const isPersonalBest = isFirstLap || s.durationSec <= prevBest + 0.005;
        if (s.durationSec > 5 && s.durationSec < runningBestSector[idx]) {
          runningBestSector[idx] = s.durationSec;
        }
        const ev = {
          lapNumber: entry.lapNumber,
          sector: s.sector,
          endUtc: s.endUtc,
          durationSec: s.durationSec,
          deltaSec,
          hasPrevRef: !isFirstLap,
          colorState: isPurple ? 'purple' : isPersonalBest ? 'green' : 'amber',
        };
        this.allSectorEvents.push(ev);
        return ev;
      });
      this.lapSectors.set(entry.lapNumber, enriched);
    }
    this.allSectorEvents.sort((a, b) => a.endUtc - b.endUtc);
  }

  videoTimeToUtc(videoTimeSec, syncOffsetSec = 0) {
    return this.videoStartUtcSec + videoTimeSec + syncOffsetSec;
  }

  utcToVideoTime(utcSec, syncOffsetSec = 0) {
    return utcSec - this.videoStartUtcSec - syncOffsetSec;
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

    // Most recent gear shift event
    let sinceShiftSec = 99;
    let shiftDir = 0;
    let shiftRpm = 0;
    for (let i = this.gearEvents.length - 1; i >= 0; i--) {
      const ev = this.gearEvents[i];
      const d = utcSec - ev.utcSec;
      if (d >= 0) {
        sinceShiftSec = d;
        shiftDir = ev.dir;
        shiftRpm = ev.rpm;
        break;
      }
    }

    // Active lap
    let activeLap = null;
    for (const lap of this.laps) {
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

    // Active Sector Popup (3.0 seconds after crossing S1 / S2 / S3)
    let sectorPopup = null;
    for (let i = this.allSectorEvents.length - 1; i >= 0; i--) {
      const ev = this.allSectorEvents[i];
      const age = utcSec - ev.endUtc;
      if (age >= 0 && age <= 3.0) {
        sectorPopup = { ...ev, ageSec: age };
        break;
      }
    }

    // Keep S1/S2/S3 strictly synchronized with `lapHold` during the 4s Start/Finish freeze!
    // Otherwise crossing S/F immediately wipes S1/S2/S3 to blank grey while the timer & S3 popup still show the finished lap.
    const displayLapNum = lapHold ? lapHold.lapNumber : activeLap ? activeLap.lapNumber : 0;
    const lapSecList = this.lapSectors.get(displayLapNum) || [];
    let currentSectorIdx = -1;
    const sectorStates = [0, 1, 2].map((idx) => {
      const secEv = lapSecList[idx];
      if (!secEv) return 'pending';
      if (lapHold || utcSec >= secEv.endUtc) return secEv.colorState;
      if (currentSectorIdx === -1) {
        currentSectorIdx = idx;
        return 'active';
      }
      return 'pending';
    });

    const speedKph = lerp(s0.speedKph, s1.speedKph, f);
    const rpm = lerp(s0.rpm, s1.rpm, f);
    const throttlePct = lerp(s0.throttlePct, s1.throttlePct, f);
    const brakePct = lerp(s0.brakePct, s1.brakePct, f);
    const gLon = lerp(s0.gLon, s1.gLon, f);
    const gLat = lerp(s0.gLat, s1.gLat, f);
    const gTotal = Math.hypot(gLon, gLat);
    const engineLoad = lerp(s0.engineLoad, s1.engineLoad, f);

    const syncPct = Math.max(
      40.0,
      Math.min(100.0, 48.0 + (rpm / 6800) * 34.0 + (engineLoad / 100) * 18.0)
    );

    // Collect rolling 5.0s trace history, 1.4s G-tail, 4.0s GPS comet trail, 2.5s Peak-G, and 0.9s coolant alert window
    const traceHistory = [];
    const gTail = [];
    const mapTrail = [];
    const coolantWindow = [];
    let peakG = { gLat, gLon, gTotal, ageSec: 0 };

    const traceStartUtc = utcSec - 5.0;
    const mapTrailStartUtc = utcSec - 4.0;
    const peakStartUtc = utcSec - 2.5;
    const gTailStartUtc = utcSec - 1.4;
    const coolantWinStartUtc = utcSec - 0.9;
    const startIdx = this.findIndexAtUtc(traceStartUtc);

    for (let i = Math.max(0, startIdx); i <= hiIdx; i++) {
      const pt = arr[i];
      if (pt.utcSec > utcSec) break;
      const ageSec = utcSec - pt.utcSec;
      traceHistory.push({
        ageSec,
        throttlePct: pt.throttlePct,
        brakePct: pt.brakePct,
      });
      if (pt.utcSec >= mapTrailStartUtc && i % 2 === 0) {
        mapTrail.push({ ageSec, lat: pt.lat, lon: pt.lon });
      }
      if (pt.utcSec >= peakStartUtc) {
        const ptG = Math.hypot(pt.gLon, pt.gLat);
        if (ptG > peakG.gTotal) {
          peakG = { gLat: pt.gLat, gLon: pt.gLon, gTotal: ptG, ageSec };
        }
      }
      if (pt.utcSec >= gTailStartUtc) {
        gTail.push({ ageSec, gLat: pt.gLat, gLon: pt.gLon });
      }
      if (pt.utcSec >= coolantWinStartUtc) {
        coolantWindow.push({ ageSec, coolantC: pt.coolantC });
      }
    }
    const curLat = lerp(s0.lat, s1.lat, f);
    const curLon = lerp(s0.lon, s1.lon, f);
    const curCoolantC = Math.round(lerp(s0.coolantC, s1.coolantC, f));
    traceHistory.push({ ageSec: 0, throttlePct, brakePct });
    mapTrail.push({ ageSec: 0, lat: curLat, lon: curLon });
    gTail.push({ ageSec: 0, gLat, gLon });
    coolantWindow.push({ ageSec: 0, coolantC: curCoolantC });

    // Chronological best lap completed SO FAR (never spoils future laps!)
    let bestSoFarSec = null;
    for (const c of this.lapCompletions) {
      if (c.utcSec <= utcSec) {
        if (bestSoFarSec === null || c.durationSec < bestSoFarSec) {
          bestSoFarSec = c.durationSec;
        }
      }
    }

    // Synchronize live delta with lapHold (during 4s S/F hold, freeze finished lap's delta!)
    let hasDelta = false;
    let deltaSec = 0;
    if (lapHold) {
      if (typeof lapHold.deltaVsPrevBest === 'number') {
        hasDelta = true;
        deltaSec = lapHold.deltaVsPrevBest;
      }
    } else if (activeLap && typeof s0.deltaSec === 'number' && typeof s1.deltaSec === 'number') {
      hasDelta = true;
      deltaSec = lerp(s0.deltaSec, s1.deltaSec, f);
    }

    return {
      videoTimeSec,
      clipElapsedSec,
      utcSec,
      inBounds: utcSec >= arr[0].utcSec - 0.5 && utcSec <= arr[arr.length - 1].utcSec + 0.5,
      sats: s1.sats,
      lat: curLat,
      lon: curLon,
      heading: lerpAngleDeg(s0.heading, s1.heading, f),
      speedKph,
      rpm,
      gear: f < 0.5 ? s0.gear : s1.gear,
      sinceShiftSec,
      shiftDir,
      shiftRpm,
      throttlePct,
      brakePct,
      brakeDerived: s1.brakeDerived,
      gLon,
      gLat,
      gTotal,
      peakG,
      coolantC: curCoolantC,
      intakeC: Math.round(lerp(s0.intakeC, s1.intakeC, f)),
      engineLoad: Math.round(engineLoad),
      syncPct,
      lapNumber: activeLap ? activeLap.lapNumber : 0,
      lapTimeSec: activeLap ? Math.max(0, utcSec - activeLap.startUtc) : 0,
      bestLapSec: bestSoFarSec,
      hasDelta,
      deltaSec,
      lapHold,
      sectorPopup,
      sectorStates,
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
