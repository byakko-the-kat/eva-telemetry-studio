/**
 * Client-side 60fps Telemetry Interpolation & Rolling History Engine.
 * Designed around a clean normalized schema (utcSec, lapNumber, lapDistM, ...)
 * so Phase 2 Side-by-Side dual-lap comparison can instantiate two TelemetryEngines
 * and synchronize directly by `lapDistM`.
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

    // Precompute best lap duration for HUD reference
    this.bestLap = this.bestLapIndex >= 0 ? this.laps[this.bestLapIndex] : null;

    // Pre-detect gear change timestamps for deterministic shift-pop animation (works during scrubbing & export!)
    this.gearChangeTimes = [];
    for (let i = 1; i < this.samples.length; i++) {
      if (this.samples[i].gear !== this.samples[i - 1].gear && this.samples[i].gear > 0) {
        this.gearChangeTimes.push(this.samples[i].utcSec);
      }
    }
  }

  /**
   * Convert a video timestamp (seconds from video start) + user syncOffsetSec
   * to UTC seconds in the telemetry timeline.
   */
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

  /**
   * Sample smoothly interpolated telemetry at any arbitrary video time (e.g., 60fps).
   */
  sampleAtVideoTime(videoTimeSec, syncOffsetSec = 0) {
    const arr = this.samples;
    if (!arr.length) return null;

    const utcSec = this.videoTimeToUtc(videoTimeSec, syncOffsetSec);
    const hiIdx = this.findIndexAtUtc(utcSec);
    const loIdx = Math.max(0, hiIdx - 1);
    const s0 = arr[loIdx];
    const s1 = arr[hiIdx];
    const dt = s1.utcSec - s0.utcSec;
    const f = dt > 1e-6 ? Math.max(0, Math.min(1, (utcSec - s0.utcSec) / dt)) : 0;

    // Determine time since most recent gear shift (for deterministic pop animation)
    let sinceShiftSec = 99;
    for (let i = this.gearChangeTimes.length - 1; i >= 0; i--) {
      const d = utcSec - this.gearChangeTimes[i];
      if (d >= 0) {
        sinceShiftSec = d;
        break;
      }
    }

    // Determine active lap & running best lap up to current moment
    let activeLap = null;
    let bestSoFarSec = this.bestLap ? this.bestLap.durationSec : null;
    for (const lap of this.laps) {
      if (utcSec >= lap.startUtc && utcSec <= lap.endUtc) {
        activeLap = lap;
        break;
      }
    }

    const speedKph = lerp(s0.speedKph, s1.speedKph, f);
    const rpm = lerp(s0.rpm, s1.rpm, f);
    const throttlePct = lerp(s0.throttlePct, s1.throttlePct, f);
    const brakePct = lerp(s0.brakePct, s1.brakePct, f);
    const gLon = lerp(s0.gLon, s1.gLon, f);
    const gLat = lerp(s0.gLat, s1.gLat, f);
    const engineLoad = lerp(s0.engineLoad, s1.engineLoad, f);

    // Compute synthetic EVA SYNC % based on RPM & engine load (matching idrive7-EVAHUD spirit)
    const syncPct = Math.max(
      40.0,
      Math.min(100.0, 48.0 + (rpm / 6800) * 34.0 + (engineLoad / 100) * 18.0)
    );

    // Collect rolling 5.0s trace history for throttle/brake waveform & 1.4s G-force tail
    const traceHistory = [];
    const gTail = [];
    const traceStartUtc = utcSec - 5.0;
    const gTailStartUtc = utcSec - 1.4;
    let startIdx = this.findIndexAtUtc(traceStartUtc);
    for (let i = Math.max(0, startIdx); i <= hiIdx; i++) {
      const pt = arr[i];
      if (pt.utcSec > utcSec) break;
      const ageSec = utcSec - pt.utcSec;
      traceHistory.push({
        ageSec,
        throttlePct: pt.throttlePct,
        brakePct: pt.brakePct,
      });
      if (pt.utcSec >= gTailStartUtc) {
        gTail.push({
          ageSec,
          gLat: pt.gLat,
          gLon: pt.gLon,
        });
      }
    }
    traceHistory.push({ ageSec: 0, throttlePct, brakePct });
    gTail.push({ ageSec: 0, gLat, gLon });

    return {
      videoTimeSec,
      utcSec,
      inBounds: utcSec >= arr[0].utcSec - 0.5 && utcSec <= arr[arr.length - 1].utcSec + 0.5,
      sats: s1.sats,
      lat: lerp(s0.lat, s1.lat, f),
      lon: lerp(s0.lon, s1.lon, f),
      heading: lerpAngleDeg(s0.heading, s1.heading, f),
      speedKph,
      rpm,
      gear: f < 0.5 ? s0.gear : s1.gear,
      sinceShiftSec,
      throttlePct,
      brakePct,
      brakeDerived: s1.brakeDerived,
      gLon,
      gLat,
      gTotal: Math.hypot(gLon, gLat),
      coolantC: Math.round(lerp(s0.coolantC, s1.coolantC, f)),
      intakeC: Math.round(lerp(s0.intakeC, s1.intakeC, f)),
      engineLoad: Math.round(engineLoad),
      syncPct,
      lapNumber: activeLap ? activeLap.lapNumber : 0,
      lapTimeSec: activeLap ? Math.max(0, utcSec - activeLap.startUtc) : 0,
      bestLapSec: bestSoFarSec,
      deltaSec: activeLap ? lerp(s0.deltaSec, s1.deltaSec, f) : 0,
      traceHistory,
      gTail,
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
