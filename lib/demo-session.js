/**
 * Built-in Zero-Friction Synthetic Track Day Demo Generator (`__demo__`).
 * Lets first-time open-source users run `npm start` and immediately experience the
 * live EVA HUD, 3D hologram map, G-force cockpit sway, combat FX, lap freeze, and
 * PB MAGI Outro Card — even before importing their own GoPro + Dragy/RaceChrono files!
 */

export const DEMO_PROJECT_ID = '__demo__';

export function buildDemoSessionPayload() {
  const hz = 20;
  const lap1Dur = 11.6;
  const lap2Dur = 10.9; // Lap 2 sets a new PB (-0.70s!) to trigger NEW RECORD laser & PB Outro!
  const leadIn = 1.0;
  const leadOut = 4.5;
  const totalDur = leadIn + lap1Dur + lap2Dur + leadOut;
  const totalSamples = Math.round(totalDur * hz);

  const baseLat = 35.3717;
  const baseLon = 138.9267;
  const cosLat = Math.cos((baseLat * Math.PI) / 180);

  // Smooth closed technical circuit parametric curve (s in [0, 1))
  const trackXY = (s) => {
    const a = s * Math.PI * 2;
    const xM = 280 * Math.cos(a) + 75 * Math.cos(2 * a - 0.6) - 42 * Math.sin(3 * a);
    const yM = 195 * Math.sin(a) + 60 * Math.sin(2 * a + 0.4) + 28 * Math.cos(3 * a);
    return { xM, yM };
  };

  // Precompute speed/throttle/brake/G profile over normalized lap progress u in [0, 1)
  const sampleProfile = (u, lapScale = 1.0) => {
    // 4 signature phases per lap: Main Straight WOT -> T1 Heavy Brake -> Sweeping Apex -> Back Straight & Chicane
    if (u < 0.24) {
      // Main straight full throttle + upshift
      const f = u / 0.24;
      const speedKph = (118 + 72 * f) * lapScale;
      return { speedKph, thr: 100, brk: 0, gLon: 0.34 - 0.12 * f, gLat: 0.04 * Math.sin(f * Math.PI) };
    }
    if (u < 0.34) {
      // Heavy braking zone into Turn 1 (-1.08G!)
      const f = (u - 0.24) / 0.10;
      const speedKph = (190 - 108 * Math.sin(f * Math.PI * 0.5)) * lapScale;
      const brk = Math.sin(f * Math.PI) * 95;
      return { speedKph, thr: 0, brk, gLon: -1.12 * Math.sin(f * Math.PI), gLat: 0.22 * f };
    }
    if (u < 0.54) {
      // High-G right-hand sweeping apex (+1.18G!)
      const f = (u - 0.34) / 0.20;
      const speedKph = (82 + 46 * f) * lapScale;
      const thr = Math.min(100, 35 + f * 65);
      return { speedKph, thr, brk: 0, gLon: 0.18 * f, gLat: 1.18 * Math.sin(f * Math.PI) };
    }
    if (u < 0.72) {
      // Back straight acceleration + quick left kink (-0.98G!)
      const f = (u - 0.54) / 0.18;
      const speedKph = (128 + 38 * Math.sin(f * Math.PI * 0.65)) * lapScale;
      return { speedKph, thr: 96, brk: 0, gLon: 0.24 * (1 - f), gLat: -0.98 * Math.sin(f * Math.PI) };
    }
    if (u < 0.82) {
      // Final hairpin braking (-0.92G)
      const f = (u - 0.72) / 0.10;
      const speedKph = (152 - 74 * Math.sin(f * Math.PI * 0.5)) * lapScale;
      return { speedKph, thr: 0, brk: 82 * Math.sin(f * Math.PI), gLon: -0.94 * Math.sin(f * Math.PI), gLat: -0.35 * f };
    }
    // Hairpin exit onto main straight
    const f = (u - 0.82) / 0.18;
    const speedKph = (78 + 40 * f) * lapScale;
    return { speedKph, thr: Math.min(100, 45 + f * 55), brk: 0, gLon: 0.36 * f, gLat: 0.88 * Math.sin(f * Math.PI) };
  };

  const gearRatios = [
    { gear: 1, ratio: 118 },
    { gear: 2, ratio: 74 },
    { gear: 3, ratio: 52 },
    { gear: 4, ratio: 38 },
    { gear: 5, ratio: 30 },
  ];

  const startUtc = 43200; // 12:00:00 UTC
  const lap1Start = startUtc + leadIn;
  const lap1End = lap1Start + lap1Dur;
  const lap2End = lap1End + lap2Dur;

  const samples = [];
  for (let i = 0; i <= totalSamples; i++) {
    const t = i / hz;
    const utcSec = startUtc + t;

    let lapNumber = 0;
    let lapTimeSec = 0;
    let u = 0;
    let lapScale = 1.0;
    let deltaSec = null;

    if (utcSec < lap1Start) {
      u = (1 - (lap1Start - utcSec) / lap1Dur + 1) % 1;
      lapScale = 0.96;
    } else if (utcSec < lap1End) {
      lapNumber = 1;
      lapTimeSec = utcSec - lap1Start;
      u = lapTimeSec / lap1Dur;
      lapScale = 0.985;
      deltaSec = null;
    } else if (utcSec < lap2End) {
      lapNumber = 2;
      lapTimeSec = utcSec - lap1End;
      u = lapTimeSec / lap2Dur;
      lapScale = 1.03;
      deltaSec = -(u * (lap1Dur - lap2Dur));
    } else {
      lapNumber = 0;
      u = ((utcSec - lap2End) / lap2Dur) % 1;
      lapScale = 0.94;
    }

    const p0 = trackXY(u);
    const p1 = trackXY((u + 0.002) % 1);
    const heading = ((Math.atan2(p1.xM - p0.xM, p1.yM - p0.yM) * 180) / Math.PI + 360) % 360;
    const lat = baseLat + p0.yM / 111320;
    const lon = baseLon + p0.xM / (111320 * cosLat);

    const prof = sampleProfile(u, lapScale);
    let gear = 2;
    if (prof.speedKph > 162) gear = 5;
    else if (prof.speedKph > 124) gear = 4;
    else if (prof.speedKph > 88) gear = 3;
    const ratio = gearRatios[gear - 1].ratio;
    const rpm = Math.min(6750, Math.max(2400, prof.speedKph * ratio));

    // Gently ramp coolant (93 -> 100°C) & oil temp (108 -> 118°C) + realistic turbo boost (-0.45 -> 1.32 bar)
    const coolantC = Math.round(93 + (t / totalDur) * 7.2);
    const oilTempC = Math.round(108 + (t / totalDur) * 10.5);
    const intakeC = Math.round(34 + (t / totalDur) * 9);
    const engineLoad = Math.round(Math.min(100, Math.max(12, prof.thr * 0.92 + (rpm / 6800) * 12)));
    const boostBar = Math.round(((prof.thr / 100) * 1.72 - 0.42 + (rpm / 6800) * 0.14) * 100) / 100;
    const oilPressBar = Math.round((1.8 + (rpm / 6800) * 3.4) * 10) / 10;

    samples.push({
      utcSec,
      sats: 28,
      lat,
      lon,
      speedKph: prof.speedKph,
      heading,
      heightM: 210 + Math.round(12 * Math.sin(u * Math.PI * 2)),
      rpm,
      gear,
      throttlePct: prof.thr,
      brakePct: prof.brk,
      brakeDerived: false,
      gLon: prof.gLon,
      gLat: prof.gLat,
      coolantC,
      oilTempC,
      boostBar,
      intakeC,
      engineLoad,
      oilPressBar,
      transTempC: null,
      brakePressBar: null,
      steerDeg: null,
      afr: null,
      egtC: null,
      voltageV: null,
      lapNumber,
      lapTimeSec,
      lapDistM: u * 2150,
      deltaSec,
    });
  }

  const outline = [];
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  const lap2StartIdx = Math.round((leadIn + lap1Dur) * hz);
  const lap2EndIdx = Math.round((leadIn + lap1Dur + lap2Dur) * hz);
  for (let i = lap2StartIdx; i <= lap2EndIdx; i += 2) {
    const s = samples[i];
    outline.push({ lat: s.lat, lon: s.lon, speedKph: s.speedKph, gLon: s.gLon });
    if (s.lat < minLat) minLat = s.lat;
    if (s.lat > maxLat) maxLat = s.lat;
    if (s.lon < minLon) minLon = s.lon;
    if (s.lon > maxLon) maxLon = s.lon;
  }

  const sfPt = samples[lap2StartIdx];
  const lap1StartIdx = Math.round(leadIn * hz);
  const laps = [
    {
      lapNumber: 1,
      startUtc: lap1Start,
      endUtc: lap1End,
      durationSec: lap1Dur,
      lengthM: 2150,
      startSampleIdx: lap1StartIdx,
      endSampleIdx: lap2StartIdx,
      deltaVsPrevBest: null,
    },
    {
      lapNumber: 2,
      startUtc: lap1End,
      endUtc: lap2End,
      durationSec: lap2Dur,
      lengthM: 2150,
      startSampleIdx: lap2StartIdx,
      endSampleIdx: lap2EndIdx,
      deltaVsPrevBest: lap2Dur - lap1Dur,
    },
  ];

  return {
    project: {
      id: DEMO_PROJECT_ID,
      label: 'DEMO // TOKYO-3 TEST CIRCUIT',
      mp4Path: null,
      vboPath: null,
      mp4Name: 'Synthetic Demo',
      vboName: '20Hz Simulated Telemetry',
      isDemo: true,
    },
    video: {
      path: null,
      width: 1920,
      height: 1080,
      fps: 60,
      fpsFraction: '60/1',
      durationSec: totalDur,
      codec: 'synthetic',
      hasAudio: false,
      audioCodec: null,
      hasGpmd: false,
      videoStartUtcSec: startUtc,
      syncMethod: 'demo-synthetic',
      gpsFixQuality: 3,
      creationTime: null,
      isDemo: true,
    },
    meta: {
      source: 'EVA Telemetry Synthetic Demo',
      utcDateStarted: '',
      comments: ['Synthetic 20Hz track telemetry demo'],
      sampleCount: samples.length,
      startUtcSec: startUtc,
      endUtcSec: startUtc + totalDur,
      durationSec: totalDur,
      maxSpeedKph: 196,
      maxRpm: 6750,
      suggestedRedlineRpm: 6450,
      maxCoolantC: 100,
      maxIntakeC: 43,
      maxOilTempC: 119,
      maxBoostBar: 1.44,
      sampleRateHz: hz,
      availableChannels: ['coolantC', 'oilTempC', 'boostBar', 'intakeC', 'engineLoad', 'oilPressBar', 'combinedG', 'altitudeM', 'speedPeak'],
      channelStats: {
        coolantC: { min: 93, max: 100 },
        oilTempC: { min: 108, max: 119 },
        boostBar: { min: -0.37, max: 1.44 },
        intakeC: { min: 34, max: 43 },
        engineLoad: { min: 12, max: 100 },
        oilPressBar: { min: 3.0, max: 5.2 },
      },
      channels: {
        hasRpm: true,
        hasThrottle: true,
        hasBrake: true,
        hasExplicitBrake: true,
        hasCoolant: true,
        hasOilTemp: true,
        hasBoost: true,
        hasIntake: true,
        hasEngineLoad: true,
        hasOilPress: true,
        hasGear: true,
      },
      inferredGears: gearRatios,
    },
    track: {
      id: 'demo-tokyo3',
      name: 'TOKYO-3 TEST CIRCUIT (DEMO)',
      shortName: 'TOKYO-3 // DEMO CIRCUIT',
      direction: 'CW',
      sfLat: sfPt.lat,
      sfLon: sfPt.lon,
      headingDeg: sfPt.heading,
      headingTol: 55,
      gateRadiusM: 45,
      bounds: { minLat, maxLat, minLon, maxLon },
      outline,
    },
    laps,
    bestLapIndex: 1,
    samples,
  };
}
