/**
 * EVA Telemetry HUD Renderer (1920x1080 logical canvas).
 * Shared 1:1 between Browser Preview and Multi-Threaded Backend Skia Workers.
 *
 * Visual & Telemetry Systems:
 *  - Borderless floating HUD projection with crisp dark contours & phosphor bloom
 *  - 3-Layer Depth Parallax Cockpit Inertia driven by live G-forces & chassis shudder
 *  - Full-Throttle radial speed streaks + Hard-Braking crimson tunnel / hazard rims / RGB split
 *  - High-G Apex centrifugal edge arc glow + Peak-G ghost reticle on G-radar
 *  - Upshift energy ripple + Downshift rev-match pulse on the Gear Frame
 *  - Thermal speed/braking colored Tactical Circuit Map + 4s glowing comet trail
 *  - Start/Finish 4s Lap Freeze + NEW BEST laser sweep + Chronological Lap History + 1.2s Boot-In
 */

import { formatLapTime } from './telemetry-engine.js';

export const BASE_THEME = {
  id: 'eva00-kai',
  name: '零號機・改 (EVA-00 KAI)',
  unitNumber: '00',
  defaultPilotLabel: 'EVA-00 零號機 // PILOT',
  palette: {
    primary: '#68DCFF',
    primaryBright: '#E2F8FF',
    secondary: '#1D74FF',
    accentWarm: '#FF981A',
    accentYellow: '#FFE14D',
    danger: '#FF242E',
    magiOk: '#3EE896',
    magiWarn: '#FFA41B',
    throttle: '#4EE6FF',
    brake: '#FF2A36',
    panelBg: 'rgba(4, 11, 22, 0.72)',
    panelBorder: 'rgba(104, 220, 255, 0.50)',
    hexStroke: 'rgba(104, 220, 255, 0.11)',
    unlitSeg: 'rgba(104, 220, 255, 0.16)',
    textDim: 'rgba(210, 240, 255, 0.84)',
    nervColor: '#E62328',
    badgeBg: 'rgba(16, 73, 184, 0.86)',
    reticle: 'rgba(104, 220, 255, 0.36)',
  },
  typography: {
    kanjiFont: '"FOT-Matisse Pro", "FOT-マティス Pro", "Songti TC", "Hiragino Mincho ProN", serif',
    numericFont: '"DIN Condensed", "Barlow Condensed", "DIN Alternate", sans-serif',
    monoFont: '"DIN Alternate", "SF Mono", "Menlo", monospace',
    kanjiScaleX: 0.85,
  },
  chrome: {
    backdrop: 'none',
    showNervMark: true,
    showReticle: true,
    combatFx: true,
    glowStrength: 1.0,
  },
  motion: {
    gSwayEnabled: true,
    swayX: 50,
    swayY: 38,
    rollDeg: 3.4,
    zoomScale: 0.058,
    vibrationPx: 3.0,
    parallax: {
      reticle: 0.45,
      mid: 1.0,
      near: 1.65,
    },
  },
  copy: {
    magiHeader: 'MAGI SYSTEM // 機體狀態監控',
    gearTitleEn: 'CURRENT GEAR',
    gearTitleZh: '主變速器',
    gearUnitTag: '變速機 UNIT-00',
    mapPrefix: 'TACTICAL MAP',
    statusStandby: ['STANDBY MODE', '出擊待命'],
    statusNormal: ['SYNCHRONIZATION ACTIVE', '同期作戰中'],
    statusFullThrottle: ['FULL THROTTLE', '全力全開'],
    statusHardBraking: ['HARD BRAKING', '緊急制動'],
    statusOverRev: ['OVER REV', '回轉數超過'],
    emergencyTitle: '非常事態',
    emergencySub: '冷卻液溫度異常 OVERHEAT',
  },
};

const resolvedThemeCache = new WeakMap();

export function resolveTheme(themeObj) {
  if (!themeObj) return BASE_THEME;
  const cached = resolvedThemeCache.get(themeObj);
  if (cached) return cached;
  const resolved = {
    ...BASE_THEME,
    ...themeObj,
    palette: { ...BASE_THEME.palette, ...(themeObj.palette || {}) },
    typography: { ...BASE_THEME.typography, ...(themeObj.typography || {}) },
    chrome: { ...BASE_THEME.chrome, ...(themeObj.chrome || {}) },
    motion: {
      ...BASE_THEME.motion,
      ...(themeObj.motion || {}),
      parallax: {
        ...BASE_THEME.motion.parallax,
        ...(themeObj.motion?.parallax || {}),
      },
    },
    copy: { ...BASE_THEME.copy, ...(themeObj.copy || {}) },
  };
  resolvedThemeCache.set(themeObj, resolved);
  return resolved;
}

const SEG_MAP = {
  '0': [1, 1, 1, 1, 1, 1, 0],
  '1': [0, 1, 1, 0, 0, 0, 0],
  '2': [1, 1, 0, 1, 1, 0, 1],
  '3': [1, 1, 1, 1, 0, 0, 1],
  '4': [0, 1, 1, 0, 0, 1, 1],
  '5': [1, 0, 1, 1, 0, 1, 1],
  '6': [1, 0, 1, 1, 1, 1, 1],
  '7': [1, 1, 1, 0, 0, 0, 0],
  '8': [1, 1, 1, 1, 1, 1, 1],
  '9': [1, 1, 1, 1, 0, 1, 1],
  '-': [0, 0, 0, 0, 0, 0, 1],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

function detNoise(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function parseHexRgb(hex) {
  if (!hex || hex[0] !== '#') return [104, 220, 255];
  const s = hex.length === 4
    ? hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]
    : hex.slice(1, 7);
  return [
    parseInt(s.slice(0, 2), 16) || 0,
    parseInt(s.slice(2, 4), 16) || 0,
    parseInt(s.slice(4, 6), 16) || 0,
  ];
}

function lerpHex(hexA, hexB, t) {
  const k = clamp01(t);
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r}, ${g}, ${bl})`;
}

// Exact vector silhouette traced from the official Evangelion NERV half fig-leaf emblem
const NERV_LEAF_POLY = [
  [-14.5, -19.6], [-13.0, -21.3], [-12.4, -19.3], [-9.6, -15.6], [-7.6, -13.8],
  [-6.0, -13.7], [-5.0, -14.1], [-3.4, -15.9], [-2.4, -22.6], [-1.1, -24.6],
  [1.1, -25.5], [3.4, -25.6], [4.0, -26.4], [5.5, -25.9], [6.8, -26.6],
  [8.7, -26.1], [9.6, -26.7], [13.8, -25.8], [13.8, -24.1], [12.6, -22.5],
  [14.1, -21.6], [16.2, -21.6], [16.6, -20.8], [19.5, -20.1], [24.4, -14.1],
  [23.6, -12.8], [22.6, -12.6], [21.4, -11.2], [20.4, -11.1], [19.3, -10.2],
  [16.3, -10.2], [15.3, -9.6], [12.8, -10.7], [11.8, -10.0], [13.2, -9.4],
  [13.8, -8.5], [14.8, -8.5], [16.1, -7.5], [17.4, -7.3], [18.8, -5.4],
  [18.4, -4.2], [19.6, -2.2], [20.4, 1.9], [21.6, 3.6], [21.8, 18.4],
];

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const HUD_LOCALE = {
  'zh-Hant': {
    magiHeader: 'MAGI SYSTEM // 機體狀態監控',
    coolant: '冷卻水溫',
    intake: '進氣溫度',
    load: '引擎負載',
    ok: '承認',
    warn: '警戒',
    high: '偏高',
    overheat: '過熱',
    tooHigh: '過高',
    highLoad: '高載',
    noObd: '無OBD',
    unanimousTop: '全會',
    unanimousBot: '一致',
    warnTop: '注意',
    warnBot: '態勢',
    cautionTop: '警戒',
    cautionBot: '態勢',
    offlineTop: '離線',
    offlineBot: '模式',
    gearTitleZh: '主變速器',
    speedLabel: 'SPEED // 速度',
    rpmLabel: '回轉數 RPM',
    thrLabel: '油門 THR',
    brkLabel: '煞車 BRK',
    traceLabel: '5s 踏板波形 INPUT TRACE',
    gRadarLabel: 'G-FORCE // 加速度雷達',
    latLabel: '橫向 LAT',
    lonLabel: '縱向 LON',
    currentLap: (n) => `第 ${String(n).padStart(2, '0')} 圈 // CURRENT LAP`,
    outLap: 'OUT LAP // 暖胎圈',
    newRecord: (n) => `★ NEW RECORD // 第 ${String(n).padStart(2, '0')} 圈最佳更新`,
    lapFinished: (n) => `LAP ${String(n).padStart(2, '0')} FINISHED // 單圈結算`,
    bestLap: '最佳單圈 BEST',
    deltaLabel: '即時差值 DELTA',
    timingBase: (n) => `L${n} TIMING // 基準計時中`,
    decelBanner: (g) => `<< 緊急制動 // DECEL ${g}G >>`,
    emergPreview: 'EMERGENCY // 模擬警報',
    emergSub: '冷卻液溫度異常 OVERHEAT',
    outroTitle: '作戰結果報告 // MAGI SESSION REPORT',
    outroClip: 'CLIP SUMMARY // 片段紀錄',
    outroPeakRpm: 'PEAK RPM // 最高轉速',
    outroTopSpeed: '最高尾速 TOP SPEED',
    outroMaxBrake: '最大重煞 MAX BRAKE',
    outroMaxApex: '最大側向 MAX APEX',
    outroPeakTemp: '峰值水溫 PEAK TEMP',
  },
  ja: {
    magiHeader: 'MAGI SYSTEM // 機体状態監視',
    coolant: '冷却水温',
    intake: '吸気温度',
    load: 'エンジン負荷',
    ok: '承認',
    warn: '警戒',
    high: '高め',
    overheat: '過熱',
    tooHigh: '異常',
    highLoad: '高負荷',
    noObd: '未接続',
    unanimousTop: '全会',
    unanimousBot: '一致',
    warnTop: '注意',
    warnBot: '態勢',
    cautionTop: '警戒',
    cautionBot: '態勢',
    offlineTop: '未接',
    offlineBot: '続',
    gearTitleZh: '主変速機',
    speedLabel: 'SPEED // 速度',
    rpmLabel: '回転数 RPM',
    thrLabel: '出力 THR',
    brkLabel: '制動 BRK',
    traceLabel: '5s 入力波形 INPUT TRACE',
    gRadarLabel: 'G-FORCE // 加速度レーダー',
    latLabel: '横G LAT',
    lonLabel: '縦G LON',
    currentLap: (n) => `LAP ${String(n).padStart(2, '0')} // 計測中`,
    outLap: 'OUT LAP // アウトラップ',
    newRecord: (n) => `★ NEW RECORD // LAP ${String(n).padStart(2, '0')} 最速更新`,
    lapFinished: (n) => `LAP ${String(n).padStart(2, '0')} FINISHED // ラップ確定`,
    bestLap: '最速ラップ BEST',
    deltaLabel: 'リアルタイム差 DELTA',
    timingBase: (n) => `L${n} TIMING // 基準計測中`,
    decelBanner: (g) => `<< 緊急制動 // DECEL ${g}G >>`,
    emergPreview: 'EMERGENCY // 模擬警報',
    emergSub: '冷却液温度異常 OVERHEAT',
    outroTitle: '作戦結果報告 // MAGI SESSION REPORT',
    outroClip: 'CLIP SUMMARY // 記録抜粋',
    outroPeakRpm: 'PEAK RPM // 最高回転数',
    outroTopSpeed: '最高速度 TOP SPEED',
    outroMaxBrake: '最大制動 MAX BRAKE',
    outroMaxApex: '最大横G MAX APEX',
    outroPeakTemp: '最高水温 PEAK TEMP',
  },
};

function getHudLocale(config) {
  return config?.hudLang === 'ja' ? HUD_LOCALE.ja : HUD_LOCALE['zh-Hant'];
}

// Convert Traditional Chinese theme copy into authentic anime Japanese kanji when hudLang === 'ja'
const JA_COPY_REPLACEMENTS = [
  ['冷卻液溫度異常', '冷却液温度異常'],
  ['機體狀態監控', '機体状態監視'],
  ['初號機作戰監視', '初号機作戦監視'],
  ['貳號機戰鬥監視', '弐号機戦闘監視'],
  ['機體數據', '機体データ'],
  ['主變速器', '主変速機'],
  ['變速機', '変速機'],
  ['零號機', '零号機'],
  ['初號機', '初号機'],
  ['貳號機', '弐号機'],
  ['出擊待命', '出撃待機'],
  ['同期作戰中', '同期作戦中'],
  ['神經連接正常', '神経接続正常'],
  ['戰鬥同期中', '戦闘同期中'],
  ['回轉數超過', '回転数超過'],
  ['賽道行駛中', 'サーキット走行中'],
  ['全油門', '全力全開'],
  ['重煞區', '制動区間'],
  ['建議升檔', 'シフト推奨'],
  ['檔位', 'ギア'],
];

function localizeThemeCopy(text, config) {
  const s = String(text || '');
  if (config?.hudLang !== 'ja') return s;
  let out = s;
  for (const [zh, ja] of JA_COPY_REPLACEMENTS) {
    if (out.includes(zh)) out = out.replaceAll(zh, ja);
  }
  return out;
}

function formatDeltaSeconds(val) {
  const absStr = Math.abs(val).toFixed(2);
  if (absStr === '0.00') return '±0.00s';
  return `${val < 0 ? '-' : '+'}${absStr}s`;
}

function fmtSpeedVal(kph, speedUnit) {
  const v = Number(kph) || 0;
  return String(Math.round(speedUnit === 'mph' ? v * 0.621371 : v));
}

function fmtSpeedUnit(speedUnit) {
  return speedUnit === 'mph' ? 'MPH' : 'KM/H';
}

function fmtTempVal(tempC, tempUnit) {
  const c = Number(tempC) || 0;
  if (tempUnit === 'f') return `${Math.round((c * 9) / 5 + 32)}°F`;
  return `${Math.round(c)}°C`;
}

/**
 * Shared concave helmet-visor / cockpit canopy projection + radial optical chromatic aberration parameters.
 * Used 1:1 by Browser WebGL (VisorWarpGL), HUD Renderer (preScale), and FFmpeg lenscorrection.
 * Negative k1/k2 creates a CONCAVE wraparound visor; radial R/B offset adds real curved-lens prism dispersion.
 */
export function computeVisorParams(curveEnabled, curvePct, caEnabled = false, caPct = 0) {
  const hasCurve = curveEnabled !== false && Number(curvePct) > 0;
  const hasCA = caEnabled !== false && Number(caPct) > 0;
  const t = hasCurve ? Math.max(0, Math.min(100, Number(curvePct))) / 100 : 0;
  const caT = hasCA ? Math.max(0, Math.min(100, Number(caPct))) / 100 : 0;

  // Strictly monotonic over r^2 in [0, 1] (1 + 3*k1 + 5*k2 >= 0.16 even at 100%)
  const k1 = Number((-t * 0.24).toFixed(4));
  const k2 = Number((-t * 0.024).toFixed(4));
  // Subtle optical radial prism dispersion: R bends slightly outward, B slightly inward (0px at screen center!)
  const caDelta = caT * 0.0036;
  const k1R = Number((k1 - caDelta).toFixed(5));
  const k2R = Number((k2 - caDelta * 0.12).toFixed(5));
  const k1B = Number((k1 + caDelta).toFixed(5));
  const k2B = Number((k2 + caDelta * 0.12).toFixed(5));

  const preScale = hasCurve ? Number(Math.max(0.84, 1 + 0.56 * (k1 + k2)).toFixed(4)) : 1;
  return { active: hasCurve || hasCA, hasCurve, hasCA, t, caT, k1, k2, k1R, k2R, k1B, k2B, preScale };
}

export class EvaHudRenderer {
  constructor(opts = {}) {
    this.createCanvasFn =
      opts.createCanvas ||
      ((w, h) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
      });
    this.hexPatternCache = new Map();
    this.nervMarkCache = new Map();
    this.gRadarCache = new Map();
    this.throttleAuraCache = new Map();
    this.brakeVignetteCanvas = null;
    // Axis-aligned 1:1 panel scratch canvases: keeps 100% of CJK/numeric text & 7-seg digits
    // on Skia & Browser fast glyph-cache paths, then blits only 3 rotated/scaled layers!
    this.panelLayers = {
      magi: { canvas: null, ctx: null, cacheKey: null },
      map: { canvas: null, ctx: null },
      telemetry: { canvas: null, ctx: null },
      outro: { canvas: null, ctx: null, cacheKey: null },
    };
    this.mapCacheKey = null;
    this.mapPoints = [];
    this.project = null;
    this.sfPoint = null;
    this.sfNormal = { x: 0, y: 1 };
  }

  getPanelLayer(name, w, h) {
    const entry = this.panelLayers[name];
    if (!entry.canvas || entry.canvas.width !== w || entry.canvas.height !== h) {
      entry.canvas = this.createCanvasFn(w, h);
      entry.ctx = entry.canvas.getContext('2d');
      entry.cacheKey = null;
    }
    return entry;
  }

  getHexPattern(ctx, strokeColor) {
    if (this.hexPatternCache.has(strokeColor)) return this.hexPatternCache.get(strokeColor);
    const r = 14;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    const tile = this.createCanvasFn(Math.round(dx * 2), Math.round(dy));
    const tctx = tile.getContext('2d');
    tctx.strokeStyle = strokeColor;
    tctx.lineWidth = 1;
    const drawHex = (cx, cy) => {
      tctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const px = cx + r * Math.cos(a);
        const py = cy + r * Math.sin(a);
        if (i === 0) tctx.moveTo(px, py);
        else tctx.lineTo(px, py);
      }
      tctx.closePath();
      tctx.stroke();
    };
    drawHex(0, 0);
    drawHex(dx, dy / 2);
    drawHex(dx * 2, 0);
    drawHex(0, dy);
    drawHex(dx * 2, dy);
    const pat = ctx.createPattern(tile, 'repeat');
    this.hexPatternCache.set(strokeColor, pat);
    return pat;
  }

  computeCockpitMotion(frame, theme, config) {
    const enabled = config.gSwayEnabled ?? theme.motion.gSwayEnabled;
    const intensity = (config.gSwayIntensity ?? 100) / 100;
    if (!enabled || intensity <= 0.001) {
      return { dx: 0, dy: 0, rollRad: 0, scale: 1, vibX: 0, vibY: 0, gLatEff: 0, gLonEff: 0, jerkMag: 0 };
    }

    // Deterministic 2nd-order underdamped spring-damper convolution over gTail (100% parallel-worker safe!)
    // Produces authentic helmet-strap brake-bite punch + chicane overshoot & crisp settle without jitter.
    const zeta = 0.58;
    const wn = 14.5;
    const wd = wn * Math.sqrt(1 - zeta * zeta);
    const tail = frame.gTail || [];

    let gLatAcc = 0;
    let gLonAcc = 0;
    let wSum = 0;
    let prevSample = null;
    for (let i = tail.length - 1; i >= 0; i--) {
      const p = tail[i];
      if (p.ageSec > 0.75) break;
      const dt = i > 0 ? Math.min(0.1, Math.max(0.015, tail[i - 1].ageSec - p.ageSec)) : 0.05;
      // Causal 2nd-order impulse response h(tau) = exp(-zeta*wn*tau) * sin(wd*tau)
      const tau = p.ageSec + 0.025;
      const h = Math.exp(-zeta * wn * tau) * Math.sin(wd * tau) * dt;
      gLatAcc += p.gLat * h;
      gLonAcc += p.gLon * h;
      wSum += h;
      if (!prevSample && p.ageSec >= 0.11) prevSample = p;
    }

    const gLatSpring = wSum > 1e-4 ? gLatAcc / wSum : frame.gLat;
    const gLonSpring = wSum > 1e-4 ? gLonAcc / wSum : frame.gLon;

    // Instantaneous Jerk (dG/dt over ~120ms): sharp brake-bite punch & chicane snap
    let jerkLat = 0;
    let jerkLon = 0;
    if (prevSample && prevSample.ageSec > 0.04) {
      jerkLat = (frame.gLat - prevSample.gLat) / prevSample.ageSec;
      jerkLon = (frame.gLon - prevSample.gLon) / prevSample.ageSec;
    }
    const jerkMag = Math.hypot(jerkLat, jerkLon);
    // Crisp tactile overshoot on sudden brake bite or rapid left-right transition (capped tightly)
    const biteLat = Math.max(-0.26, Math.min(0.26, jerkLat * 0.055));
    const biteLon = Math.max(-0.34, Math.min(0.22, jerkLon * 0.068));

    const gLatEff = gLatSpring + biteLat;
    const gLonEff = gLonSpring + biteLon;

    const softLat = Math.tanh(gLatEff / 1.12) * 1.28;
    const softLon = Math.tanh(gLonEff / 1.12) * 1.28;

    const m = theme.motion;
    // Concave visor projection magnifies outer-edge displacement; gently compensate
    // so perceived screen-space sway stays bold & consistent without clipping at ±1.2G.
    const visorComp = 1 / (1 + (this._visorT || 0) * 0.32);
    const dx = -softLat * m.swayX * intensity * visorComp;
    const dy = -softLon * m.swayY * intensity * visorComp;
    const rollRad = (-softLat * m.rollDeg * intensity * visorComp * Math.PI) / 180;
    const scale = 1 + Math.max(-0.045, Math.min(0.095, -softLon * m.zoomScale * intensity * visorComp));

    const rpmFactor = Math.max(0, (frame.rpm - 4800) / 1700);
    const brakeFactor = Math.max(0, (-gLonEff - 0.35) / 0.75);
    const latFactor = Math.max(0, (Math.abs(gLatEff) - 0.55) / 0.7);
    const vibAmp =
      m.vibrationPx *
      intensity *
      Math.min(2.2, rpmFactor * 0.75 + brakeFactor * 1.45 + latFactor * 0.7);
    const tick = Math.floor(frame.videoTimeSec * 60);
    const vibX = vibAmp > 0.05 ? detNoise(tick * 1.7 + 3.1) * vibAmp : 0;
    const vibY = vibAmp > 0.05 ? detNoise(tick * 2.3 + 9.7) * vibAmp : 0;

    return { dx, dy, rollRad, scale, vibX, vibY, gLatEff, gLonEff, jerkMag };
  }

  withParallaxLayer(ctx, motion, depthMultiplier, drawFn) {
    ctx.save();
    if (
      Math.abs(motion.dx) > 0.01 ||
      Math.abs(motion.dy) > 0.01 ||
      Math.abs(motion.rollRad) > 0.0001 ||
      Math.abs(motion.scale - 1) > 0.0001 ||
      Math.abs(motion.vibX) > 0.01
    ) {
      const cx = 960;
      const cy = 540;
      const layerScale = 1 + (motion.scale - 1) * depthMultiplier;
      ctx.translate(
        cx + motion.dx * depthMultiplier + motion.vibX * depthMultiplier,
        cy + motion.dy * depthMultiplier + motion.vibY * depthMultiplier
      );
      ctx.rotate(motion.rollRad * depthMultiplier);
      ctx.scale(layerScale, layerScale);
      ctx.translate(-cx, -cy);
    }
    drawFn();
    ctx.restore();
  }

  drawZoneBackdrop(ctx, x, y, w, h, cut, theme, backdropMode, opacity) {
    if (backdropMode === 'none') {
      // Two separate tiny corner paths (never joined across width so blur bbox stays tiny!)
      ctx.save();
      ctx.globalAlpha = opacity * 0.88;
      const len = 22;
      ctx.strokeStyle = theme.palette.primary;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x, y + len);
      ctx.lineTo(x, y);
      ctx.lineTo(x + len + 16, y);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x + w - len - 16, y + h);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w, y + h - len);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (backdropMode === 'vignette') {
      ctx.save();
      ctx.globalAlpha = opacity;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const r = Math.max(w, h) * 0.65;
      const grad = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
      grad.addColorStop(0, 'rgba(3, 8, 16, 0.56)');
      grad.addColorStop(0.7, 'rgba(3, 8, 16, 0.28)');
      grad.addColorStop(1, 'rgba(3, 8, 16, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - 24, y - 24, w + 48, h + 48);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - cut);
    ctx.lineTo(x + w - cut, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + cut);
    ctx.closePath();

    ctx.fillStyle = theme.palette.panelBg;
    ctx.fill();

    ctx.save();
    ctx.clip();
    const hexPat = this.getHexPattern(ctx, theme.palette.hexStroke);
    if (hexPat) {
      ctx.fillStyle = hexPat;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();

    ctx.strokeStyle = theme.palette.panelBorder;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  drawHudText(
    ctx,
    text,
    x,
    y,
    {
      font,
      size,
      scaleX = 0.85,
      color,
      glow = null,
      glowBlur = 10,
      align = 'left',
      baseline = 'alphabetic',
      weight = '800',
      halo = true,
      glowStrength = 1.0,
      chromaShift = 0,
    }
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleX, 1);
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;

    if (halo) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2.6, size * 0.088);
      ctx.strokeStyle = 'rgba(0, 4, 10, 0.88)';
      ctx.strokeText(text, 0, 0);
      ctx.restore();
    }

    if (chromaShift > 0.3) {
      ctx.save();
      ctx.globalAlpha *= 0.55;
      ctx.fillStyle = '#FF1E2B';
      ctx.fillText(text, chromaShift, 0);
      ctx.fillStyle = '#38E8FF';
      ctx.fillText(text, -chromaShift, 0);
      ctx.restore();
    }

    ctx.fillStyle = color;
    if (glow && glowStrength > 0) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = glowBlur * glowStrength;
    }
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  getNervMarkCanvas(color) {
    if (this.nervMarkCache.has(color)) return this.nervMarkCache.get(color);
    // Pre-render high-DPI 128x128 sprite (origin at 64,64 with 2x oversampling)
    const size = 128;
    const c = this.createCanvasFn(size, size);
    const nctx = c.getContext('2d');
    nctx.translate(size / 2, size / 2);
    nctx.scale(2, 2);

    // 1. Official NERV serrated half fig leaf (above-right of the 45° diagonal)
    nctx.save();
    nctx.fillStyle = color;
    nctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    nctx.shadowBlur = 7;
    nctx.beginPath();
    NERV_LEAF_POLY.forEach(([px, py], idx) => {
      if (idx === 0) nctx.moveTo(px, py);
      else nctx.lineTo(px, py);
    });
    nctx.closePath();
    nctx.fill();
    nctx.restore();

    // 2. Crisp serif NE / RV clipped cleanly along the exact 45° leaf diagonal
    nctx.save();
    nctx.beginPath();
    nctx.moveTo(-16.0, -21.2);
    nctx.lineTo(22.6, 19.2);
    nctx.lineTo(22.6, 32);
    nctx.lineTo(-34, 32);
    nctx.lineTo(-34, -21.2);
    nctx.closePath();
    nctx.clip();

    const serifFont = `"FOT-Matisse Pro", "Times New Roman", "Songti TC", Georgia, serif`;
    nctx.font = `900 17.5px ${serifFont}`;
    nctx.textAlign = 'left';
    nctx.textBaseline = 'middle';
    nctx.lineJoin = 'round';
    nctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    nctx.lineWidth = 3.0;
    nctx.strokeText('NE', -23.5, -1.5);
    nctx.strokeText('RV', -6.8, 13.5);

    nctx.shadowColor = color;
    nctx.shadowBlur = 6;
    nctx.fillStyle = color;
    nctx.fillText('NE', -23.5, -1.5);
    nctx.fillText('RV', -6.8, 13.5);
    nctx.restore();

    if (this.nervMarkCache.size > 16) this.nervMarkCache.clear();
    this.nervMarkCache.set(color, c);
    return c;
  }

  drawNervMark(ctx, cx, cy, scale, color) {
    const sprite = this.getNervMarkCanvas(color);
    const drawSize = 64 * scale;
    ctx.drawImage(sprite, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
  }

  appendSevenSegPath(ctx, ch, x, y, w, h, t, wantLit) {
    const mask = SEG_MAP[ch];
    if (!mask) return;
    const g = 1.8;
    const hw = w;
    const hh = h / 2;
    const segs = [
      [[x + g, y], [x + hw - g, y], [x + hw - t - g, y + t], [x + t + g, y + t]],
      [[x + hw, y + g], [x + hw, y + hh - g], [x + hw - t, y + hh - t * 0.6 - g], [x + hw - t, y + t + g]],
      [[x + hw, y + hh + g], [x + hw, y + h - g], [x + hw - t, y + h - t - g], [x + hw - t, y + hh + t * 0.6 + g]],
      [[x + t + g, y + h - t], [x + hw - t - g, y + h - t], [x + hw - g, y + h], [x + g, y + h]],
      [[x, y + hh + g], [x + t, y + hh + t * 0.6 + g], [x + t, y + h - t - g], [x, y + h - g]],
      [[x, y + g], [x + t, y + t + g], [x + t, y + hh - t * 0.6 - g], [x, y + hh - g]],
      [[x + g, y + hh], [x + t, y + hh - t * 0.55], [x + hw - t, y + hh - t * 0.55], [x + hw - g, y + hh], [x + hw - t, y + hh + t * 0.55], [x + t, y + hh + t * 0.55]],
    ];
    for (let i = 0; i < 7; i++) {
      if (Boolean(mask[i]) !== wantLit) continue;
      const poly = segs[i];
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let j = 1; j < poly.length; j++) {
        ctx.lineTo(poly[j][0], poly[j][1]);
      }
      ctx.closePath();
    }
  }

  /**
   * Batched 7-Segment LED string renderer:
   * Combines all unlit ghost segments into 1 path and all lit segments + dots into 1 single blurred pass!
   * (Cuts ~55-63 Skia shadowBlur rasterizations per string down to 1 — identical glow, ~8x faster!)
   */
  drawSevenSegString(ctx, str, x, y, digitW, digitH, thickness, gap, litColor, ghostColor, glowColor, glowStrength = 1) {
    ctx.save();
    const hasGhost = ghostColor && ghostColor !== 'rgba(0,0,0,0)';

    // Pass 1: Unlit ghost segments (1 batched fill, zero blur)
    if (hasGhost) {
      let cursorX = x;
      ctx.beginPath();
      for (const ch of str) {
        if (ch === ':') {
          cursorX += thickness * 0.56 * 2 + gap + 3;
        } else if (ch === '.') {
          cursorX += thickness * 0.58 * 2 + gap + 2;
        } else {
          this.appendSevenSegPath(ctx, ch, cursorX, y, digitW, digitH, thickness, false);
          cursorX += digitW + gap;
        }
      }
      ctx.fillStyle = ghostColor;
      ctx.fill();
    }

    // Pass 2: All lit segments + colon/decimal dots in 1 single combined path
    let cursorX = x;
    ctx.beginPath();
    for (const ch of str) {
      if (ch === ':') {
        const dotR = thickness * 0.56;
        const cxDot = cursorX + dotR + 2;
        const cy1 = y + digitH * 0.32;
        const cy2 = y + digitH * 0.68;
        ctx.moveTo(cxDot + dotR, cy1);
        ctx.arc(cxDot, cy1, dotR, 0, Math.PI * 2);
        ctx.moveTo(cxDot + dotR, cy2);
        ctx.arc(cxDot, cy2, dotR, 0, Math.PI * 2);
        cursorX += dotR * 2 + gap + 3;
      } else if (ch === '.') {
        const dotR = thickness * 0.58;
        const cxDot = cursorX + dotR + 1;
        const cyDot = y + digitH - dotR;
        ctx.moveTo(cxDot + dotR, cyDot);
        ctx.arc(cxDot, cyDot, dotR, 0, Math.PI * 2);
        cursorX += dotR * 2 + gap + 2;
      } else {
        this.appendSevenSegPath(ctx, ch, cursorX, y, digitW, digitH, thickness, true);
        cursorX += digitW + gap;
      }
    }

    // Skip dark outline on Z-depth hologram ghost passes (glowStrength <= 0)
    if (glowStrength > 0) {
      ctx.strokeStyle = 'rgba(0, 4, 12, 0.88)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 11 * glowStrength;
    }
    ctx.fillStyle = litColor;
    ctx.fill();
    ctx.restore();
  }

  ensureTrackProjection(track, boxX, boxY, boxW, boxH) {
    const b0 = track?.bounds;
    const key = `${track?.id}-${boxX}-${boxY}-${boxW}-${boxH}-${track?.outline?.length}-${track?.sfLat}-${track?.sfLon}-${track?.headingDeg}-${b0?.minLat}-${b0?.maxLat}-${b0?.minLon}-${b0?.maxLon}`;
    if (this.mapCacheKey === key) return;
    this.mapCacheKey = key;

    const pts = track?.outline || [];
    const b = track?.bounds;
    if (
      !pts.length ||
      !b ||
      !Number.isFinite(b.minLat) ||
      !Number.isFinite(b.maxLat) ||
      !Number.isFinite(b.minLon) ||
      !Number.isFinite(b.maxLon)
    ) {
      this.mapPoints = [];
      this.project = null;
      this.sfPoint = null;
      return;
    }

    const midLatRad = (((b.minLat + b.maxLat) / 2) * Math.PI) / 180;
    const cosLat = Math.cos(midLatRad);

    const spanX = Math.max(1e-5, (b.maxLon - b.minLon) * cosLat);
    const spanY = Math.max(1e-5, b.maxLat - b.minLat);

    const pad = 16;
    const availW = boxW - pad * 2;
    const availH = boxH - pad * 2;
    const scale = Math.min(availW / spanX, availH / spanY);
    const drawnW = spanX * scale;
    const drawnH = spanY * scale;
    const offX = boxX + (boxW - drawnW) / 2;
    const offY = boxY + (boxH - drawnH) / 2;
    const rawCx = boxX + boxW * 0.5;
    const rawCy = boxY + boxH * 0.5;
    const isoScale = Math.min(boxW, boxH) * 0.42;

    this.project = (lat, lon) => ({
      x: offX + (lon - b.minLon) * cosLat * scale,
      y: offY + (b.maxLat - lat) * scale,
    });

    // Downsample high-frequency 20Hz GPS outlines (~760+ pts) to ~160 crisp vertices and precompute (u, v)
    const stride = Math.max(1, Math.floor(pts.length / 160));
    const sampled = [];
    for (let i = 0; i < pts.length; i += stride) {
      const p = pts[i];
      const proj = this.project(p.lat, p.lon);
      sampled.push({
        x: proj.x,
        y: proj.y,
        u: (proj.x - rawCx) / isoScale,
        v: (proj.y - rawCy) / isoScale,
        speedKph: p.speedKph ?? 100,
        gLon: p.gLon ?? 0,
      });
    }
    this.mapPoints = sampled;

    if (track.sfLat && track.sfLon) {
      this.sfPoint = this.project(track.sfLat, track.sfLon);
      const hRad = ((track.headingDeg || 0) * Math.PI) / 180;
      const vx = Math.sin(hRad);
      const vy = -Math.cos(hRad);
      this.sfNormal = { x: -vy, y: vx };
    } else {
      this.sfPoint = null;
    }
  }

  /**
   * 1.2s ENTRY-PLUG BOOT-IN SEQUENCE (plays cleanly at start of exported clips!)
   */
  renderBootSequenceBanner(ctx, clipElapsedSec, theme) {
    if (clipElapsedSec === null || clipElapsedSec >= 1.25) return;
    const pal = theme.palette;
    const typ = theme.typography;
    const p = clamp01(clipElapsedSec / 1.25);
    const alpha = p < 0.7 ? Math.min(1, p * 4) : 1 - (p - 0.7) / 0.3;

    ctx.save();
    ctx.globalAlpha = alpha;
    // Center-top horizontal laser sweep bar
    const sweepW = 540 * Math.min(1, p * 2.2);
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(960 - sweepW / 2, 58);
    ctx.lineTo(960 + sweepW / 2, 58);
    ctx.stroke();

    const pct = Math.min(100, Math.round(p * 115));
    this.drawHudText(
      ctx,
      `EVA-${theme.unitNumber} // NEURAL SYNC INITIALIZING ${pct}%`,
      960,
      46,
      {
        font: typ.numericFont,
        size: 19,
        scaleX: 1,
        color: pal.primaryBright,
        glow: pal.primary,
        glowBlur: 10,
        align: 'center',
        weight: '700',
      }
    );
    ctx.restore();
  }

  getThrottleAuraCanvas(color) {
    if (this.throttleAuraCache.has(color)) return this.throttleAuraCache.get(color);
    const c = this.createCanvasFn(280, 64);
    const gctx = c.getContext('2d');
    const leftGrad = gctx.createLinearGradient(0, 0, 120, 0);
    leftGrad.addColorStop(0, color);
    leftGrad.addColorStop(0.55, color);
    leftGrad.addColorStop(1, 'rgba(0,0,0,0)');
    gctx.fillStyle = leftGrad;
    gctx.fillRect(0, 0, 120, 64);

    const rightGrad = gctx.createLinearGradient(280, 0, 160, 0);
    rightGrad.addColorStop(0, color);
    rightGrad.addColorStop(0.55, color);
    rightGrad.addColorStop(1, 'rgba(0,0,0,0)');
    gctx.fillStyle = rightGrad;
    gctx.fillRect(160, 0, 120, 64);

    if (this.throttleAuraCache.size > 12) this.throttleAuraCache.clear();
    this.throttleAuraCache.set(color, c);
    return c;
  }

  /**
   * FULL THROTTLE COMBAT FX: Outer-rim radial speed lines + LCL edge aura + outward chevrons (parallax-coupled!)
   */
  renderFullThrottleFx(ctx, frame, theme, intensity, motion, pDepth) {
    if (intensity <= 0.02) return;
    const pal = theme.palette;
    const cx = 960;
    const cy = 500;
    const t = frame.videoTimeSec;

    ctx.save();

    // Cached edge aura sprite (replaces two 460x1360 linear gradient fills per frame!)
    ctx.globalAlpha = 0.14 * intensity;
    ctx.drawImage(this.getThrottleAuraCanvas(pal.primary), -160, -140, 2240, 1360);

    this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
      const rayCount = 44;
      const speedFactor = clamp01((frame.speedKph - 55) / 115);
      const lineAlphaBase = (0.28 + 0.42 * speedFactor) * intensity;

      for (let i = 0; i < rayCount; i++) {
        const baseAngle = (i / rayCount) * Math.PI * 2 + detNoise(i * 13.7) * 0.05;
        const sideBias = Math.abs(Math.cos(baseAngle));
        if (sideBias < 0.32) continue;

        const phase = (t * (2.6 + (i % 5) * 0.45) + i * 0.37) % 1;
        const rStart = 760 + phase * 220;
        const rLen = (110 + (i % 4) * 55) * (0.55 + 0.65 * speedFactor);
        const rEnd = rStart + rLen;

        const x0 = cx + Math.cos(baseAngle) * rStart;
        const y0 = cy + Math.sin(baseAngle) * rStart * 0.64;
        const x1 = cx + Math.cos(baseAngle) * rEnd;
        const y1 = cy + Math.sin(baseAngle) * rEnd * 0.64;

        ctx.strokeStyle = i % 2 === 0 ? pal.primaryBright : pal.primary;
        ctx.globalAlpha = lineAlphaBase * Math.sin(phase * Math.PI) * sideBias;
        ctx.lineWidth = i % 3 === 0 ? 3.2 : 1.8;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }

      const chevPhase = (t * 4.5) % 1;
      ctx.strokeStyle = pal.primaryBright;
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 10;
      ctx.lineWidth = 2.6;
      for (let k = 0; k < 3; k++) {
        const a = Math.sin(((chevPhase + k / 3) % 1) * Math.PI) * 0.65 * intensity;
        ctx.globalAlpha = a;
        const lx = 114 - ((chevPhase + k / 3) % 1) * 38;
        const rx = 1806 + ((chevPhase + k / 3) % 1) * 38;
        ctx.beginPath();
        ctx.moveTo(lx + 12, 522);
        ctx.lineTo(lx, 540);
        ctx.lineTo(lx + 12, 558);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(rx - 12, 522);
        ctx.lineTo(rx, 540);
        ctx.lineTo(rx - 12, 558);
        ctx.stroke();
      }
    });

    ctx.restore();
  }

  /**
   * HIGH-G APEX CORNERING CENTRIFUGAL FX (|gLat| >= 0.72G):
   * Arc & APEX readout sway dynamically with cockpit parallax (zero static UI!).
   */
  renderCorneringApexFx(ctx, frame, theme, intensity, motion, pDepth) {
    if (intensity <= 0.02) return;
    const pal = theme.palette;
    const typ = theme.typography;
    const isRightTurn = frame.gLat > 0;
    const col = Math.abs(frame.gLat) >= 1.05 ? pal.accentWarm : pal.primary;

    ctx.save();
    const edgeW = 240;
    if (isRightTurn) {
      const g = ctx.createLinearGradient(-220, 540, edgeW, 540);
      g.addColorStop(0, col);
      g.addColorStop(0.55, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.24 * intensity;
      ctx.fillStyle = g;
      ctx.fillRect(-220, 120, edgeW + 220, 840);
    } else {
      const g = ctx.createLinearGradient(2140, 540, 1920 - edgeW, 540);
      g.addColorStop(0, col);
      g.addColorStop(0.55, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.24 * intensity;
      ctx.fillStyle = g;
      ctx.fillRect(1920 - edgeW, 120, edgeW + 220, 840);
    }

    // Parallax-coupled centrifugal visor arc + APEX G readout (sways with cockpit inertia!)
    this.withParallaxLayer(ctx, motion, pDepth.mid * 0.9, () => {
      const insetX = Math.round(28 + (this._visorT || 0) * 30);
      if (isRightTurn) {
        ctx.globalAlpha = 0.88 * intensity;
        ctx.strokeStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 14;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(360 + insetX, 540, 344, Math.PI * 0.85, Math.PI * 1.15);
        ctx.stroke();

        this.drawHudText(ctx, `APEX ${Math.abs(frame.gLat).toFixed(2)}G`, 66 + insetX, 488, {
          font: typ.numericFont,
          size: 21,
          scaleX: 0.96,
          color: '#FFFFFF',
          glow: col,
          glowBlur: 10,
          weight: '700',
        });
      } else {
        ctx.globalAlpha = 0.88 * intensity;
        ctx.strokeStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 14;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(1560 - insetX, 540, 344, -Math.PI * 0.15, Math.PI * 0.15);
        ctx.stroke();

        this.drawHudText(ctx, `APEX ${Math.abs(frame.gLat).toFixed(2)}G`, 1854 - insetX, 488, {
          font: typ.numericFont,
          size: 21,
          scaleX: 0.96,
          color: '#FFFFFF',
          glow: col,
          glowBlur: 10,
          align: 'right',
          weight: '700',
        });
      }
    });
    ctx.restore();
  }

  getBrakeVignetteCanvas() {
    if (this.brakeVignetteCanvas) return this.brakeVignetteCanvas;
    const c = this.createCanvasFn(480, 270);
    const gctx = c.getContext('2d');
    const rad = gctx.createRadialGradient(240, 130, 140, 240, 135, 320);
    rad.addColorStop(0, 'rgba(255, 16, 24, 0)');
    rad.addColorStop(0.55, 'rgba(255, 18, 28, 0.09)');
    rad.addColorStop(1, 'rgba(210, 8, 18, 0.36)');
    gctx.fillStyle = rad;
    gctx.fillRect(0, 0, 480, 270);
    this.brakeVignetteCanvas = c;
    return c;
  }

  /**
   * HARD BRAKING COMBAT FX (all dynamic bars, chevrons, and DECEL warning sway with cockpit inertia!)
   */
  renderHardBrakingFx(ctx, frame, theme, intensity, flashOn, motion, pDepth, hl = HUD_LOCALE['zh-Hant']) {
    if (intensity <= 0.02) return;
    const pal = theme.palette;
    const typ = theme.typography;
    const t = frame.videoTimeSec;

    ctx.save();

    // Cached 480x270 radial vignette scaled smoothly (~16x faster than recomputing 2400x1480 radial gradient per frame!)
    ctx.globalAlpha = intensity;
    ctx.drawImage(this.getBrakeVignetteCanvas(), -240, -200, 2400, 1480);
    ctx.globalAlpha = 1;

    // Parallax-coupled hazard rims & braking chevrons (batched into 2 single strokes instead of 160!)
    this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
      const stripH = 8;
      const vt = this._visorT || 0;
      // Keep top & bottom braking hazard rims clearly visible even under -1.12G downward braking sway!
      const topStripY = Math.round(14 - vt * 10);
      const botStripY = Math.round(1080 - stripH - 42 + vt * 6);
      const scrollTop = (t * 92) % 28;
      const scrollBot = (-(t * 92) % 28 + 28) % 28;

      ctx.save();
      ctx.globalAlpha = Math.min(0.92, intensity * 1.15);
      ctx.beginPath();
      ctx.rect(-160, topStripY, 2240, stripH);
      ctx.clip();
      ctx.fillStyle = pal.danger;
      ctx.fillRect(-160, topStripY - 2, 2240, stripH + 4);
      ctx.strokeStyle = '#0A0202';
      ctx.lineWidth = 11;
      ctx.beginPath();
      for (let sx = -200 + scrollTop; sx < 2120; sx += 28) {
        ctx.moveTo(sx, topStripY - 2);
        ctx.lineTo(sx - 12, topStripY + stripH + 2);
      }
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = Math.min(0.92, intensity * 1.15);
      ctx.beginPath();
      ctx.rect(-160, botStripY, 2240, stripH);
      ctx.clip();
      ctx.fillStyle = pal.danger;
      ctx.fillRect(-160, botStripY - 2, 2240, stripH + 4);
      ctx.strokeStyle = '#0A0202';
      ctx.lineWidth = 11;
      ctx.beginPath();
      for (let sx = -200 + scrollBot; sx < 2120; sx += 28) {
        ctx.moveTo(sx, botStripY - 2);
        ctx.lineTo(sx - 12, botStripY + stripH + 2);
      }
      ctx.stroke();
      ctx.restore();

      const phase = (t * 5.2) % 1;
      ctx.strokeStyle = pal.danger;
      ctx.shadowColor = pal.danger;
      ctx.shadowBlur = 12;
      ctx.lineWidth = 3.2;
      for (let k = 0; k < 3; k++) {
        const p = (phase + k / 3) % 1;
        ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85 * intensity;
        const lx = 66 + p * 54;
        const rx = 1854 - p * 54;
        ctx.beginPath();
        ctx.moveTo(lx - 14, 516);
        ctx.lineTo(lx, 540);
        ctx.lineTo(lx - 14, 564);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(rx + 14, 516);
        ctx.lineTo(rx, 540);
        ctx.lineTo(rx + 14, 564);
        ctx.stroke();
      }
    });

    const decelAlpha = smoothstep(0.10, 0.38, intensity);
    if (decelAlpha > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
        ctx.globalAlpha = decelAlpha;
        const decelText = hl.decelBanner(frame.gLon.toFixed(2));
        this.drawHudText(ctx, decelText, 960, 56, {
          font: typ.kanjiFont,
          size: 20,
          scaleX: 0.9,
          color: flashOn ? '#FFFFFF' : '#FF5A60',
          glow: pal.danger,
          glowBlur: 14,
          align: 'center',
          weight: '900',
        });
      });
    }

    ctx.restore();
  }

  /**
   * Deterministic asymmetric attack/release envelope smoother for Full-Throttle,
   * Hard-Braking, and High-G Apex FX over `frame.traceHistory` & `frame.gTail`.
   * Eliminates abrupt pop-in/out while remaining 100% deterministic across 6 parallel workers!
   */
  computeCombatEnvelopes(frame, fxEnabled, apexFxEnabled) {
    const smoothSeries = (points, rawFn, tauAttack, tauRelease, maxWindow) => {
      if (!points || points.length === 0) return 0;
      let val = 0;
      let prevAge = null;
      for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        if (pt.ageSec > maxWindow) continue;
        const raw = rawFn(pt);
        const dt = prevAge === null ? 0.05 : Math.max(0.001, prevAge - pt.ageSec);
        const tau = raw >= val ? tauAttack : tauRelease;
        const alpha = 1 - Math.exp(-dt / tau);
        val += (raw - val) * alpha;
        prevAge = pt.ageSec;
      }
      return clamp01(val);
    };

    const speedGate = smoothstep(38, 62, frame.speedKph);
    const brakeSpeedGate = smoothstep(10, 25, frame.speedKph);
    const rpmBoost = 0.48 + 0.52 * clamp01(frame.rpm / 6200);

    let thrSmooth = 0;
    let brkSmooth = 0;
    if (fxEnabled) {
      const trace = frame.traceHistory || [];
      const gTail = frame.gTail || [];

      const thrEnv = smoothSeries(
        trace,
        (p) => smoothstep(78, 97, p.throttlePct),
        0.22,
        0.48,
        2.4
      );
      const brkPedalEnv = smoothSeries(
        trace,
        (p) => smoothstep(22, 88, p.brakePct),
        0.18,
        0.46,
        2.4
      );
      const brkGEnv = smoothSeries(
        gTail,
        (p) => smoothstep(0.38, 1.05, -p.gLon),
        0.16,
        0.46,
        2.4
      );

      brkSmooth = Math.max(brkPedalEnv, brkGEnv) * brakeSpeedGate;
      // Smoothly crossfade full-throttle out as braking ramps up (no instant hard cutoff!)
      const brakeSuppress = 1 - smoothstep(0.06, 0.42, brkSmooth);
      thrSmooth = thrEnv * speedGate * rpmBoost * brakeSuppress;
    }

    const apexSmooth = apexFxEnabled
      ? smoothSeries(
          frame.gTail || [],
          (p) => smoothstep(0.68, 1.18, Math.abs(p.gLat)),
          0.18,
          0.42,
          2.2
        )
      : 0;

    return {
      thrIntensity: clamp01(thrSmooth),
      brkIntensity: clamp01(brkSmooth),
      apexIntensity: clamp01(apexSmooth),
    };
  }

  renderCockpitReticle(ctx, frame, theme, opacity, brkIntensity) {
    ctx.save();
    ctx.globalAlpha = opacity * 0.76;
    const strokeCol = brkIntensity > 0.35 ? theme.palette.danger : theme.palette.reticle;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = brkIntensity > 0.35 ? 2.2 : 1.7;

    const pitchOff = Math.max(-44, Math.min(44, -frame.gLon * 36));
    const r = 336;
    const a1 = Math.PI * 0.83;
    const a2 = -Math.PI * 0.17;

    // Single batched stroke for both arcs, all 14 elevation ticks, and top yaw rail (17 strokes -> 1!)
    ctx.beginPath();
    ctx.moveTo(396 + Math.cos(a1) * r, 540 + Math.sin(a1) * r);
    ctx.arc(396, 540, r, a1, Math.PI * 1.17);
    ctx.moveTo(1524 + Math.cos(a2) * r, 540 + Math.sin(a2) * r);
    ctx.arc(1524, 540, r, a2, Math.PI * 0.17);
    for (let i = -3; i <= 3; i++) {
      const ty = 540 + i * 34 + pitchOff;
      const tickW = i === 0 ? 18 : 9;
      ctx.moveTo(64, ty);
      ctx.lineTo(64 + tickW, ty);
      ctx.moveTo(1856, ty);
      ctx.lineTo(1856 - tickW, ty);
    }
    ctx.moveTo(840, 34);
    ctx.lineTo(1080, 34);
    ctx.stroke();

    const latShift = Math.max(-96, Math.min(96, frame.gLat * 68));
    ctx.fillStyle = brkIntensity > 0.35 ? theme.palette.danger : theme.palette.primary;
    ctx.beginPath();
    ctx.moveTo(960 + latShift, 36);
    ctx.lineTo(953 + latShift, 45);
    ctx.lineTo(967 + latShift, 45);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  render(ctx, frame, track, config, themeObj = null) {
    const W = 1920;
    const H = 1080;
    const theme = resolveTheme(themeObj);
    const baseOpacity = config.opacity ?? 0.95;
    const backdropMode = config.backdrop ?? theme.chrome.backdrop ?? 'none';

    ctx.save();
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.scale(ctx.canvas.width / W, ctx.canvas.height / H);

    // Pre-scale around screen center when concave helmet-visor projection or custom HUD scale is active!
    const visor = computeVisorParams(
      config.visorCurveEnabled !== false,
      config.visorCurve ?? 55,
      config.visorCAEnabled !== false,
      config.visorCA ?? 55
    );
    this._visorT = visor.t;
    this._mount = {
      topY: Number(config.topOffsetY ?? 0) || 0,
      botY: Number(config.bottomOffsetY ?? 0) || 0,
      sideX: Number(config.sideInsetX ?? 0) || 0,
    };
    const userScale = Math.max(0.75, Math.min(1.2, (Number(config.hudScale ?? 100) || 100) / 100));
    const totalScale = (visor.hasCurve ? visor.preScale : 1) * userScale;
    if (Math.abs(totalScale - 1) > 0.001) {
      ctx.translate(W / 2, H / 2);
      ctx.scale(totalScale, totalScale);
      ctx.translate(-W / 2, -H / 2);
    }

    if (!frame) {
      ctx.restore();
      return;
    }

    // Optional 1.25s Entry-Plug Boot-In staggered alpha ramps (active at start of clips!)
    const bootEnabled = config.bootIntro !== false;
    const bootT = bootEnabled && frame.clipElapsedSec !== null ? frame.clipElapsedSec : 99;
    const outroEnv = this.computeOutroEnvelope(frame, config);
    const hudDim = 1 - outroEnv * 0.55;
    const alphaReticle = baseOpacity * hudDim * clamp01(bootT / 0.35);
    const alphaMid = baseOpacity * hudDim * clamp01((bootT - 0.18) / 0.42);
    const alphaNear = baseOpacity * hudDim * clamp01((bootT - 0.42) / 0.45);

    const motion = this.computeCockpitMotion(frame, theme, config);
    const pDepth = theme.motion.parallax;

    const redlineRpm = config.redlineRpm ?? 6350;
    const coolantWarnC = config.coolantWarnC ?? 98;
    const coolantAlertC = Math.max(coolantWarnC + 1, config.coolantAlertC ?? 105);

    const ch = frame.channels || {};
    const hasCoolant = ch.hasCoolant !== false;
    const hasRpm = ch.hasRpm !== false;
    const isOverRev = hasRpm && frame.rpm >= redlineRpm;
    const isFullThrottle = (ch.hasThrottle !== false) && frame.throttlePct >= 88;
    const isHardBraking = frame.brakePct >= 35 || frame.gLon <= -0.52;
    const emergencyEnv = this.computeEmergencyEnvelope(frame, coolantAlertC, config);
    const isPreviewEmergency =
      (!hasCoolant || frame.coolantC < coolantAlertC) &&
      (Boolean(config.previewAlert) || (config.previewAlertProgress ?? 0) > 0.005);
    const flashOn = Math.floor(frame.videoTimeSec * 4.8) % 2 === 0;

    const fxEnabled = config.combatFx ?? theme.chrome.combatFx ?? true;
    const apexFxEnabled = config.apexFx ?? fxEnabled;
    const shiftFxEnabled = config.shiftFx ?? fxEnabled;
    const spatialMap3d = config.spatialMap3d !== false;
    const spatialDepthGhost = config.spatialDepthGhost !== false;

    // Holographic Z-Depth Glass Ghost offset (separates dynamically under G-force!)
    const ghostX = spatialDepthGhost ? Math.max(-9, Math.min(9, -motion.dx * 0.14 - 2.4)) : 0;
    const ghostY = spatialDepthGhost ? Math.max(-9, Math.min(9, -motion.dy * 0.14 + 2.4)) : 0;
    this._depthGhost = { enabled: spatialDepthGhost, x: ghostX, y: ghostY };
    this._spatialMap3d = spatialMap3d;

    // Smooth asymmetric temporal attack/release envelopes for side combat & apex FX
    const { thrIntensity, brkIntensity, apexIntensity } = this.computeCombatEnvelopes(
      frame,
      fxEnabled,
      apexFxEnabled
    );
    const jerkBoost = fxEnabled && motion.jerkMag > 2.2 ? Math.min(1.6, (motion.jerkMag - 2.2) * 0.55) : 0;
    const chromaShift = fxEnabled && brkIntensity > 0.35 ? (brkIntensity - 0.35) * 5.2 + jerkBoost : jerkBoost * 0.6;
    this._motion = motion;

    let [statusEn, statusZh] = theme.copy.statusNormal;
    let statusColor = theme.palette.primary;
    if (frame.speedKph < 3) {
      [statusEn, statusZh] = theme.copy.statusStandby;
      statusColor = theme.palette.accentWarm;
    } else if (isOverRev) {
      [statusEn, statusZh] = theme.copy.statusOverRev;
      statusColor = theme.palette.danger;
    } else if (isHardBraking) {
      [statusEn, statusZh] = theme.copy.statusHardBraking;
      statusColor = theme.palette.danger;
    } else if (isFullThrottle) {
      [statusEn, statusZh] = theme.copy.statusFullThrottle;
      statusColor = theme.palette.primaryBright;
    }

    const hl = getHudLocale(config);
    this._hl = hl;
    statusZh = localizeThemeCopy(statusZh, config);

    // Parallax-coupled Combat & Apex FX with smooth fade-in/out & crossfading (ZERO static UI!)
    if (thrIntensity > 0.01) {
      this.renderFullThrottleFx(ctx, frame, theme, thrIntensity, motion, pDepth);
    }
    if (apexIntensity > 0.01) {
      this.renderCorneringApexFx(ctx, frame, theme, apexIntensity, motion, pDepth);
    }
    if (brkIntensity > 0.01) {
      this.renderHardBrakingFx(ctx, frame, theme, brkIntensity, flashOn, motion, pDepth, hl);
    }
    if (bootT < 1.25) {
      this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
        this.renderBootSequenceBanner(ctx, bootT, theme);
      });
    }

    // PLANE 0 (Far Optical Depth): Peripheral Entry-Plug Visor Reticle
    const showReticle = config.showReticle ?? theme.chrome.showReticle;
    if (showReticle && alphaReticle > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
        this.renderCockpitReticle(ctx, frame, theme, alphaReticle, brkIntensity);
      });
    }

    if (typeof theme.renderDecor === 'function' && alphaReticle > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
        theme.renderDecor(ctx, frame, theme, config);
      });
    }

    // PLANE 1 (Mid Tactical Depth): Top-Left MAGI + Top-Right Thermal Map & 7-Seg Timing + Sectors
    if (alphaMid > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
        if (config.showMagi !== false) {
          this.renderTopLeftMagiComposited(ctx, frame, theme, config, {
            opacity: alphaMid,
            backdropMode,
            statusEn,
            statusZh,
            statusColor,
            coolantWarnC,
            coolantAlertC,
          });
        }
        if (config.showMap !== false) {
          this.renderTopRightMapTimingComposited(ctx, frame, track, theme, config, backdropMode, alphaMid);
        }
        if (emergencyEnv > 0.005 && config.showAlerts !== false) {
          this.renderEmergencyBanner(
            ctx,
            frame,
            theme,
            coolantAlertC,
            flashOn,
            isPreviewEmergency,
            emergencyEnv,
            config.tempUnit || 'c'
          );
        }
      });
    }

    // PLANE 2 (Near Instrument Depth): Bottom-Right Primary Telemetry Bay
    if (alphaNear > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.near, () => {
        if (config.showTelemetry !== false) {
          this.renderBottomRightTelemetryComposited(ctx, frame, theme, config, {
            opacity: alphaNear,
            backdropMode,
            isOverRev,
            flashOn,
            redlineRpm,
            thrIntensity,
            brkIntensity,
            chromaShift,
            shiftFxEnabled,
            apexFxEnabled,
          });
        }
      });
    }

    // PB MAGI Outro Card (plays smoothly during final 3.2s of exported clips, or via UI preview toggle!)
    if (outroEnv > 0.005) {
      this.withParallaxLayer(ctx, motion, pDepth.mid * 0.55, () => {
        this.renderOutroCard(ctx, frame, track, theme, config, outroEnv, baseOpacity);
      });
    }

    ctx.restore();
  }

  renderTopLeftMagiComposited(ctx, frame, theme, config, st) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const x = Math.round(94 + vt * 54 + m.sideX);
    const y = Math.round(64 - vt * 8 + m.topY);
    const w = 602;
    const h = 248;
    const pad = 32;
    const layer = this.getPanelLayer('magi', w + pad * 2, h + pad * 2);

    const gqx = this._depthGhost?.enabled ? Math.round(this._depthGhost.x * 2) : 0;
    const gqy = this._depthGhost?.enabled ? Math.round(this._depthGhost.y * 2) : 0;
    const ch = frame.channels || {};
    const tempUnit = config.tempUnit || 'c';
    const hudLang = config.hudLang || 'zh-Hant';
    const key = `${theme.id}|${theme.unitNumber}|${theme.defaultPilotLabel}|${theme.copy.magiHeader}|${theme.palette.primary}|${theme.palette.secondary}|${theme.palette.magiOk}|${theme.palette.magiWarn}|${theme.palette.danger}|${theme.typography.kanjiFont}|${theme.chrome.glowStrength}|${theme.chrome.showNervMark}|${st.backdropMode}|${config.unitNumber || ''}|${config.pilotLabel || ''}|${hudLang}|${tempUnit}|${ch.hasCoolant !== false}|${ch.hasIntake !== false}|${ch.hasEngineLoad !== false}|${frame.coolantC}|${frame.intakeC}|${frame.engineLoad}|${st.statusEn}|${st.statusZh}|${st.statusColor}|${st.coolantWarnC}|${st.coolantAlertC}|${gqx}|${gqy}`;

    if (layer.cacheKey !== key) {
      layer.cacheKey = key;
      const pctx = layer.ctx;
      pctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      pctx.save();
      pctx.translate(pad - x, pad - y);
      this.renderTopLeftMagi(pctx, frame, theme, config, { ...st, opacity: 1 });
      pctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.drawImage(layer.canvas, x - pad, y - pad);
    ctx.restore();
  }

  renderTopLeftMagi(ctx, frame, theme, config, st) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const x = Math.round(94 + vt * 54 + m.sideX);
    const y = Math.round(64 - vt * 8 + m.topY);
    const w = 602;
    const h = 248;
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    this.drawZoneBackdrop(ctx, x, y, w, h, 18, theme, st.backdropMode, st.opacity);

    ctx.save();
    ctx.globalAlpha = st.opacity;

    const bx = x + 16;
    const by = y + 14;
    const unitNum = (config.unitNumber || theme.unitNumber || '00').slice(0, 2).toUpperCase();
    ctx.save();
    ctx.fillStyle = pal.badgeBg;
    ctx.fillRect(bx, by, 66, 52);
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, 66, 52);
    if (/^\d{2}$/.test(unitNum)) {
      this.drawSevenSegString(ctx, unitNum, bx + 9, by + 9, 19, 34, 3.8, 7, '#FFFFFF', 'rgba(255,255,255,0.16)', pal.primary, gs);
    } else {
      this.drawHudText(ctx, unitNum, bx + 33, by + 37, {
        font: typ.numericFont,
        size: 34,
        scaleX: 1,
        color: '#FFFFFF',
        align: 'center',
        halo: false,
      });
    }
    ctx.restore();

    const pilotText = config.pilotLabel || localizeThemeCopy(theme.defaultPilotLabel, config);
    this.drawHudText(ctx, pilotText, bx + 80, by + 29, {
      font: typ.kanjiFont,
      size: 27,
      scaleX: typ.kanjiScaleX,
      color: pal.primaryBright,
      glow: pal.primary,
      glowBlur: 11,
      weight: '900',
      glowStrength: gs,
    });

    this.drawHudText(ctx, `SYSTEM STATUS: ${st.statusEn} // ${st.statusZh}`, bx + 80, by + 54, {
      font: typ.numericFont,
      size: 19,
      scaleX: 0.96,
      color: st.statusColor,
      glow: st.statusColor,
      glowBlur: 8,
      weight: '700',
      glowStrength: gs,
    });

    if (theme.chrome.showNervMark !== false) {
      this.drawNervMark(ctx, x + w - 40, y + 42, 0.9, pal.nervColor);
    }

    ctx.save();
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 16, y + 78);
    ctx.lineTo(x + w - 16, y + 78);
    ctx.stroke();
    ctx.restore();

    const hl = getHudLocale(config);
    const magiHeader = localizeThemeCopy(theme.copy.magiHeader, config);
    this.drawHudText(ctx, magiHeader, x + 18, y + 101, {
      font: typ.kanjiFont,
      size: 16,
      scaleX: 0.9,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });

    const ch = frame.channels || {};
    const hasCoolant = ch.hasCoolant !== false;
    const hasIntake = ch.hasIntake !== false;
    const hasLoad = ch.hasEngineLoad !== false;
    const tempUnit = config.tempUnit || 'c';

    const warnC = st.coolantWarnC;
    const alertC = Math.max(warnC + 1, st.coolantAlertC);
    const coolState = !hasCoolant
      ? 'ok'
      : frame.coolantC >= alertC
        ? 'danger'
        : frame.coolantC >= warnC
          ? 'warn'
          : 'ok';
    // Smooth green -> yellow/amber -> crimson color ramp around configurable thresholds
    const warnBlend = hasCoolant ? clamp01((frame.coolantC - (warnC - 2.5)) / 3.0) : 0;
    const alertBlend = hasCoolant ? clamp01((frame.coolantC - Math.max(warnC + 0.5, alertC - 2.5)) / 2.5) : 0;
    const coolColor = !hasCoolant
      ? pal.textDim
      : alertBlend > 0
        ? lerpHex(pal.magiWarn, pal.danger, alertBlend)
        : warnBlend > 0
          ? lerpHex(pal.magiOk, pal.magiWarn, warnBlend)
          : pal.magiOk;

    const intakeState = !hasIntake ? 'ok' : frame.intakeC >= 55 ? 'danger' : frame.intakeC >= 46 ? 'warn' : 'ok';
    const loadState = !hasLoad ? 'ok' : frame.engineLoad >= 98 ? 'warn' : 'ok';

    const nodes = [
      {
        id: 'MELCHIOR·1',
        label: hl.coolant,
        val: hasCoolant ? fmtTempVal(frame.coolantC, tempUnit) : '--',
        state: coolState,
        customCol: coolColor,
        warnBlend,
        alertBlend,
        verdict: !hasCoolant ? hl.noObd : coolState === 'danger' ? hl.overheat : coolState === 'warn' ? hl.warn : hl.ok,
      },
      {
        id: 'BALTHASAR·2',
        label: hl.intake,
        val: hasIntake ? fmtTempVal(frame.intakeC, tempUnit) : '--',
        state: intakeState,
        customCol: hasIntake ? null : pal.textDim,
        verdict: !hasIntake ? hl.noObd : intakeState === 'danger' ? hl.tooHigh : intakeState === 'warn' ? hl.high : hl.ok,
      },
      {
        id: 'CASPER·3',
        label: hl.load,
        val: hasLoad ? `${frame.engineLoad}%` : '--',
        state: loadState,
        customCol: hasLoad ? null : pal.textDim,
        verdict: !hasLoad ? hl.noObd : loadState === 'warn' ? hl.highLoad : hl.ok,
      },
    ];

    const nodeW = 140;
    const nodeH = 118;
    const nodeY = y + 114;
    const gap = 12;

    nodes.forEach((n, idx) => {
      const nx = x + 16 + idx * (nodeW + gap);
      const col =
        n.customCol ||
        (n.state === 'danger' ? pal.danger : n.state === 'warn' ? pal.magiWarn : pal.magiOk);
      const cut = 14;

      ctx.save();
      // SPATIAL FX #5: Back-plane Z-depth hologram wireframe echo behind MAGI octagon!
      if (this._depthGhost?.enabled) {
        const gxOff = this._depthGhost.x * 0.75;
        const gyOff = this._depthGhost.y * 0.75;
        ctx.save();
        ctx.translate(gxOff, gyOff);
        ctx.beginPath();
        ctx.moveTo(nx + cut, nodeY);
        ctx.lineTo(nx + nodeW - cut, nodeY);
        ctx.lineTo(nx + nodeW, nodeY + cut);
        ctx.lineTo(nx + nodeW, nodeY + nodeH - cut);
        ctx.lineTo(nx + nodeW - cut, nodeY + nodeH);
        ctx.lineTo(nx + cut, nodeY + nodeH);
        ctx.lineTo(nx, nodeY + nodeH - cut);
        ctx.lineTo(nx, nodeY + cut);
        ctx.closePath();
        ctx.globalAlpha = 0.24 * st.opacity;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.moveTo(nx + cut, nodeY);
      ctx.lineTo(nx + nodeW - cut, nodeY);
      ctx.lineTo(nx + nodeW, nodeY + cut);
      ctx.lineTo(nx + nodeW, nodeY + nodeH - cut);
      ctx.lineTo(nx + nodeW - cut, nodeY + nodeH);
      ctx.lineTo(nx + cut, nodeY + nodeH);
      ctx.lineTo(nx, nodeY + nodeH - cut);
      ctx.lineTo(nx, nodeY + cut);
      ctx.closePath();

      ctx.fillStyle =
        n.state === 'danger'
          ? 'rgba(255, 30, 38, 0.26)'
          : n.state === 'warn' || (n.warnBlend && n.warnBlend > 0.35)
            ? `rgba(255, 168, 28, ${(0.08 + 0.14 * (n.warnBlend ?? 1)).toFixed(3)})`
            : st.backdropMode === 'none'
              ? 'rgba(3, 8, 16, 0.26)'
              : 'rgba(62, 232, 150, 0.07)';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.0;
      ctx.stroke();

      this.drawHudText(ctx, n.id, nx + nodeW / 2, nodeY + 22, {
        font: typ.numericFont,
        size: 16,
        scaleX: 0.96,
        color: col,
        align: 'center',
        weight: '700',
        glowStrength: gs,
      });

      this.drawHudText(ctx, n.val, nx + nodeW / 2, nodeY + 65, {
        font: typ.numericFont,
        size: 42,
        scaleX: 0.96,
        color: '#FFFFFF',
        glow: col,
        glowBlur: 10,
        align: 'center',
        weight: '700',
        glowStrength: gs,
      });

      this.drawHudText(ctx, `${n.label}・${n.verdict}`, nx + nodeW / 2, nodeY + 99, {
        font: typ.kanjiFont,
        size: 16,
        scaleX: 0.84,
        color: col,
        glow: col,
        glowBlur: 6,
        align: 'center',
        weight: '800',
        glowStrength: gs,
      });
      ctx.restore();
    });

    const vx = x + 474;
    const hasAnyObd = hasCoolant || hasIntake || hasLoad;
    const allOk = coolState === 'ok' && intakeState === 'ok' && loadState === 'ok';
    const anyDanger = coolState === 'danger' || intakeState === 'danger';
    let vCol;
    let vTop;
    let vBot;
    let vEn;
    if (!hasAnyObd) {
      vCol = pal.textDim;
      vTop = hl.offlineTop;
      vBot = hl.offlineBot;
      vEn = 'NO OBD';
    } else if (anyDanger) {
      vCol = pal.danger;
      vTop = hl.cautionTop;
      vBot = hl.cautionBot;
      vEn = 'CAUTION';
    } else if (!allOk) {
      vCol = pal.magiWarn;
      vTop = hl.warnTop;
      vBot = hl.warnBot;
      vEn = 'WARNING';
    } else {
      vCol = pal.magiOk;
      vTop = hl.unanimousTop;
      vBot = hl.unanimousBot;
      vEn = 'UNANIMOUS';
    }

    this.drawHudText(ctx, vTop, vx + 55, nodeY + 42, {
      font: typ.kanjiFont,
      size: 36,
      scaleX: 0.82,
      color: vCol,
      glow: hasAnyObd ? vCol : null,
      glowBlur: 12,
      align: 'center',
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, vBot, vx + 55, nodeY + 82, {
      font: typ.kanjiFont,
      size: 36,
      scaleX: 0.82,
      color: vCol,
      glow: hasAnyObd ? vCol : null,
      glowBlur: 12,
      align: 'center',
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, vEn, vx + 55, nodeY + 108, {
      font: typ.numericFont,
      size: 15,
      scaleX: 0.96,
      color: pal.textDim,
      align: 'center',
      weight: '700',
      glowStrength: gs,
    });

    ctx.restore();
  }

  /**
   * TOP-RIGHT: THERMAL SPEED CIRCUIT MAP + 4s COMET TRAIL + 7-SEG LAP HOLD/NEW BEST + S1/S2/S3 SECTORS
   */
  renderTopRightMapTimingComposited(ctx, frame, track, theme, config, backdropMode, opacity) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const w = 656;
    const h = 282;
    const x = Math.round(1920 - w - (88 + vt * 66 + m.sideX));
    const y = Math.round(64 - vt * 8 + m.topY);
    const pad = 32;
    const layer = this.getPanelLayer('map', w + pad * 2, h + pad * 2);
    const pctx = layer.ctx;
    pctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    pctx.save();
    pctx.translate(pad - x, pad - y);
    this.renderTopRightMapTiming(pctx, frame, track, theme, config, backdropMode, 1);
    pctx.restore();

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.drawImage(layer.canvas, x - pad, y - pad);
    ctx.restore();
  }

  renderTopRightMapTiming(ctx, frame, track, theme, config, backdropMode, opacity) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const w = 656;
    const h = 282;
    const x = Math.round(1920 - w - (88 + vt * 66 + m.sideX));
    const y = Math.round(64 - vt * 8 + m.topY);
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const thermalMap = config.thermalMap !== false;
    const showSectors = config.showSectors !== false;
    const showLapHold = config.lapHoldFx !== false;

    this.drawZoneBackdrop(ctx, x, y, w, h, 18, theme, backdropMode, opacity);

    ctx.save();
    ctx.globalAlpha = opacity;

    const trackLabel = config.trackLabel || track?.shortName || 'CIRCUIT';
    this.drawHudText(ctx, `${theme.copy.mapPrefix} // ${trackLabel}`, x + 18, y + 30, {
      font: typ.numericFont,
      size: 20,
      scaleX: 0.98,
      color: pal.primary,
      glow: pal.primary,
      glowBlur: 7,
      weight: '700',
      glowStrength: gs,
    });
    this.drawHudText(ctx, `GNSS ${frame.sats} SAT`, x + w - 18, y + 30, {
      font: typ.monoFont,
      size: 15,
      scaleX: 1,
      color: pal.textDim,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    ctx.save();
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 16, y + 43);
    ctx.lineTo(x + w - 16, y + 43);
    ctx.stroke();
    ctx.restore();

    // Left: Speed/Braking Thermal Track Outline (2D Flat OR True 3D Pinhole Perspective Hologram Table!)
    const mapX = x + 16;
    const mapY = y + 52;
    const mapW = 266;
    const mapH = 212;
    const map3d = this._spatialMap3d !== false;

    ctx.save();
    this.ensureTrackProjection(track, mapX, mapY, mapW, mapH);

    // True 3D pinhole camera projection sharing one unified (u, v, z) world space for
    // grid floor (z=0), shadow (z=0), projection curtain (0->zTrack), floating track (z=zTrack), and beacon!
    const rawCx = mapX + mapW * 0.5;
    const rawCy = mapY + mapH * 0.5;
    const isoScale = Math.min(mapW, mapH) * 0.42;
    const mcx = mapX + mapW * 0.5;
    const mcy = mapY + mapH * 0.5 + (map3d ? 18 : 0);

    // 3/4 angled tactical hologram table (yaw -18°, pitch 57°) with live gyroscopic Pitch + Roll gimbal tilt!
    const gLatTilt = this._motion?.gLatEff ?? frame.gLat ?? 0;
    const gLonTilt = this._motion?.gLonEff ?? frame.gLon ?? 0;
    const yawRad = ((-18 + Math.tanh(gLatTilt / 1.3) * 6.5) * Math.PI) / 180;
    const pitchRad = ((57 - Math.tanh(gLonTilt / 1.3) * 4.2) * Math.PI) / 180;
    const rollTiltRad = (Math.tanh(gLatTilt / 1.3) * 3.8 * Math.PI) / 180;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);
    const cosR = Math.cos(rollTiltRad);
    const sinR = Math.sin(rollTiltRad);
    const camDist = 3.25;
    const focal = 285;
    const zTrack = 0.16;

    const project3D = (u, v, z = 0) => {
      if (!map3d) {
        return { x: rawCx + u * isoScale, y: rawCy + v * isoScale, k: 1 };
      }
      const xr = u * cosY - v * sinY;
      const yr = u * sinY + v * cosY;
      // Apply subtle magnetic gimbal roll around the forward depth axis
      const xrg = xr * cosR - z * sinR;
      const zg = xr * sinR + z * cosR;
      const depth = Math.max(0.8, camDist - yr * sinP - zg * cosP);
      const k = focal / depth;
      return {
        x: mcx + xrg * k,
        y: mcy + (yr * cosP - zg * sinP) * k,
        k: k / (focal / camDist),
      };
    };

    const toUV = (px, py) => ({
      u: (px - rawCx) / isoScale,
      v: (py - rawCy) / isoScale,
    });

    if (this.mapPoints.length > 2) {
      // Clip 3D hologram map region cleanly so tilted grid floor never touches 7-seg Lap Timer digits
      ctx.beginPath();
      ctx.rect(mapX - 24, mapY - 12, mapW + 34, mapH + 24);
      ctx.clip();

      const uvPoints = this.mapPoints;
      const trackPts = uvPoints.map((p) => ({
        ...project3D(p.u, p.v, map3d ? zTrack : 0),
        speedKph: p.speedKph,
        gLon: p.gLon,
      }));

      // SPATIAL FX #2: True 2-point perspective 3D Holo-Grid Floor (z=0) + Ground Shadow + Holo Curtain!
      if (map3d) {
        ctx.save();
        const gridLim = 1.12;
        const gSteps = 4;

        // Subtle translucent hologram table deck fill on z=0 plane
        const c00 = project3D(-gridLim, -gridLim, 0);
        const c10 = project3D(gridLim, -gridLim, 0);
        const c11 = project3D(gridLim, gridLim, 0);
        const c01 = project3D(-gridLim, gridLim, 0);
        ctx.beginPath();
        ctx.moveTo(c00.x, c00.y);
        ctx.lineTo(c10.x, c10.y);
        ctx.lineTo(c11.x, c11.y);
        ctx.lineTo(c01.x, c01.y);
        ctx.closePath();
        ctx.fillStyle = pal.primary;
        ctx.globalAlpha = 0.06 * opacity;
        ctx.fill();
        ctx.strokeStyle = pal.primary;
        ctx.globalAlpha = 0.36 * opacity;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // Interior converging 3D perspective grid lines on exact z=0 plane (1 batched stroke!)
        ctx.lineWidth = 0.9;
        ctx.globalAlpha = 0.20 * opacity;
        ctx.beginPath();
        for (let i = 1; i < gSteps; i++) {
          const val = -gridLim + (i / gSteps) * (gridLim * 2);
          const a = project3D(-gridLim, val, 0);
          const b = project3D(gridLim, val, 0);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);

          const c = project3D(val, -gridLim, 0);
          const d = project3D(val, gridLim, 0);
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(d.x, d.y);
        }
        ctx.stroke();

        // Exact z=0 Ground Shadow Track (reuses already-projected trackPts as floatPts!)
        const groundPts = uvPoints.map((p) => project3D(p.u, p.v, 0));

        ctx.beginPath();
        groundPts.forEach((q, idx) => (idx === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
        ctx.closePath();
        ctx.strokeStyle = pal.primary;
        ctx.globalAlpha = 0.28 * opacity;
        ctx.lineWidth = 2.6;
        ctx.stroke();

        // Translucent vertical Holographic Curtain walls (1 batched fill instead of hundreds!)
        ctx.fillStyle = pal.primary;
        ctx.globalAlpha = 0.11 * opacity;
        ctx.beginPath();
        for (let i = 0; i < groundPts.length; i++) {
          const j = (i + 1) % groundPts.length;
          ctx.moveTo(groundPts[i].x, groundPts[i].y);
          ctx.lineTo(groundPts[j].x, groundPts[j].y);
          ctx.lineTo(trackPts[j].x, trackPts[j].y);
          ctx.lineTo(trackPts[i].x, trackPts[i].y);
          ctx.closePath();
        }
        ctx.fill();

        // Crisp vertical hologram support ribs around the circuit perimeter (1 batched stroke!)
        ctx.strokeStyle = pal.primaryBright;
        ctx.globalAlpha = 0.24 * opacity;
        ctx.lineWidth = 0.9;
        const ribStep = Math.max(3, Math.floor(groundPts.length / 18));
        ctx.beginPath();
        for (let i = 0; i < groundPts.length; i += ribStep) {
          ctx.moveTo(groundPts[i].x, groundPts[i].y);
          ctx.lineTo(trackPts[i].x, trackPts[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Ultra-subtle optical contrast backing + 1-pass hologram phosphor bloom (ZERO per-segment shadowBlur!)
      ctx.save();
      ctx.beginPath();
      trackPts.forEach((q, idx) => (idx === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
      ctx.closePath();
      ctx.strokeStyle = 'rgba(0, 8, 18, 0.45)';
      ctx.lineWidth = 5.2;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Single-pass outer hologram glow (1 blur call total instead of 762!)
      ctx.strokeStyle = pal.primary;
      ctx.globalAlpha = 0.55 * opacity;
      ctx.lineWidth = 3.2;
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 8 * gs;
      ctx.stroke();
      ctx.restore();

      if (thermalMap) {
        // Batch consecutive same-color telemetry runs (including closing segment last -> 0!)
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2.8;
        const colorForPt = (pt) => {
          if (pt.gLon < -0.35) return pal.danger;
          if (pt.speedKph < 85) return pal.accentYellow;
          if (pt.speedKph > 142) return pal.primaryBright;
          return pal.primary;
        };
        let runCol = null;
        for (let i = 1; i <= trackPts.length; i++) {
          const q0 = trackPts[i - 1];
          const q1 = trackPts[i % trackPts.length];
          const col = colorForPt(q1);
          if (col !== runCol) {
            if (runCol !== null) ctx.stroke();
            runCol = col;
            ctx.strokeStyle = col;
            ctx.beginPath();
            ctx.moveTo(q0.x, q0.y);
          }
          ctx.lineTo(q1.x, q1.y);
        }
        if (runCol !== null) ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle = pal.primaryBright;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        trackPts.forEach((q, idx) => (idx === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
        ctx.closePath();
        ctx.stroke();
      }

      // 4-Second Glowing Comet Trail on the floating z=zTrack plane (batched into 5 smooth alpha buckets!)
      const trail = frame.mapTrail || [];
      if (this.project && trail.length > 1) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#FFFFFF';
        const buckets = 5;
        const projTrail = trail.map((tp) => {
          const r = this.project(tp.lat, tp.lon);
          const uv = toUV(r.x, r.y);
          return { ...project3D(uv.u, uv.v, map3d ? zTrack : 0), ageSec: tp.ageSec };
        });
        for (let b = 0; b < buckets; b++) {
          const minAge = (b / buckets) * 4.0;
          const maxAge = ((b + 1) / buckets) * 4.0;
          const a = Math.max(0.10, 1 - (b + 0.5) / buckets);
          ctx.globalAlpha = a * 0.85 * opacity;
          ctx.lineWidth = 1.8 + a * 3.0;
          ctx.beginPath();
          let started = false;
          for (let i = 1; i < projTrail.length; i++) {
            const p1 = projTrail[i];
            if (p1.ageSec >= minAge && p1.ageSec <= maxAge) {
              if (!started) {
                ctx.moveTo(projTrail[i - 1].x, projTrail[i - 1].y);
                started = true;
              }
              ctx.lineTo(p1.x, p1.y);
            } else {
              started = false;
            }
          }
          ctx.stroke();
        }
        ctx.globalAlpha = opacity;
      }

      // Start/Finish gate tick (parallel to the 3D track plane!)
      if (this.sfPoint) {
        const uvA = toUV(this.sfPoint.x - this.sfNormal.x * 13, this.sfPoint.y - this.sfNormal.y * 13);
        const uvB = toUV(this.sfPoint.x + this.sfNormal.x * 13, this.sfPoint.y + this.sfNormal.y * 13);
        const sfA = project3D(uvA.u, uvA.v, map3d ? zTrack : 0);
        const sfB = project3D(uvB.u, uvB.v, map3d ? zTrack : 0);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(sfA.x, sfA.y);
        ctx.lineTo(sfB.x, sfB.y);
        ctx.stroke();
      }

      // Live EVA position dot + True 3D Plane Ripple + Vertical Beacon Piercing z=0 -> zTrack -> zBeacon!
      if (this.project) {
        const rawCur = this.project(frame.lat, frame.lon);
        const curUV = toUV(rawCur.x, rawCur.y);
        const curGround = project3D(curUV.u, curUV.v, 0);
        const cur = project3D(curUV.u, curUV.v, map3d ? zTrack : 0);
        const pulse = (frame.videoTimeSec * 1.4) % 1;

        // True 3D perspective expanding ripple ring lying FLAT in the z=zTrack plane!
        ctx.save();
        const rWorld = 0.08 + pulse * 0.26;
        ctx.beginPath();
        const segs = 24;
        for (let s = 0; s <= segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          const rp = project3D(
            curUV.u + Math.cos(ang) * rWorld,
            curUV.v + Math.sin(ang) * rWorld,
            map3d ? zTrack : 0
          );
          if (s === 0) ctx.moveTo(rp.x, rp.y);
          else ctx.lineTo(rp.x, rp.y);
        }
        ctx.closePath();
        ctx.strokeStyle = pal.danger;
        ctx.globalAlpha = (1 - pulse) * 0.90 * opacity;
        ctx.lineWidth = 1.9;
        ctx.stroke();
        ctx.restore();

        if (map3d) {
          const curTop = project3D(curUV.u, curUV.v, zTrack + 0.56);

          // Ground anchor pip on z=0 grid + full vertical laser beam from grid floor up to beacon diamond!
          ctx.save();
          ctx.fillStyle = pal.danger;
          ctx.globalAlpha = 0.65 * opacity;
          ctx.beginPath();
          ctx.arc(curGround.x, curGround.y, 2.5, 0, Math.PI * 2);
          ctx.fill();

          const beamGrad = ctx.createLinearGradient(curGround.x, curGround.y, curTop.x, curTop.y);
          beamGrad.addColorStop(0, 'rgba(255, 36, 46, 0.35)');
          beamGrad.addColorStop(0.32, pal.danger);
          beamGrad.addColorStop(0.75, '#FF949B');
          beamGrad.addColorStop(1, '#FFFFFF');
          ctx.globalAlpha = opacity;
          ctx.strokeStyle = beamGrad;
          ctx.lineWidth = 2.4;
          ctx.shadowColor = pal.danger;
          ctx.shadowBlur = 10 * gs;
          ctx.beginPath();
          ctx.moveTo(curGround.x, curGround.y);
          ctx.lineTo(curTop.x, curTop.y);
          ctx.stroke();

          // Glowing diamond beacon cap at the top of the true 3D vertical pillar
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.moveTo(curTop.x, curTop.y - 5.2);
          ctx.lineTo(curTop.x + 4.2, curTop.y);
          ctx.lineTo(curTop.x, curTop.y + 5.2);
          ctx.lineTo(curTop.x - 4.2, curTop.y);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(cur.x, cur.y, 5.2 * cur.k, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowColor = pal.danger;
        ctx.shadowBlur = 14 * gs;
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = pal.danger;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Right: 7-Segment Lap Timer (with 4s S/F Lap Freeze + NEW BEST Laser Sweep!)
    const tx = mapX + mapW + 20;
    const ty = mapY + 2;
    const hold = showLapHold ? frame.lapHold : null;

    const hl = getHudLocale(config);
    let lapLabel =
      frame.lapNumber > 0 ? hl.currentLap(frame.lapNumber) : hl.outLap;
    let labelColor = pal.textDim;
    let timerLit = pal.primaryBright;
    let timerGlow = pal.primary;
    let lapStr = frame.lapNumber > 0 ? formatLapTime(frame.lapTimeSec) : '00:00.000';

    if (hold) {
      lapStr = formatLapTime(hold.durationSec);
      if (hold.isNewBest) {
        lapLabel = hl.newRecord(hold.lapNumber);
        labelColor = pal.magiOk;
        timerLit = '#D8FFE9';
        timerGlow = pal.magiOk;
      } else {
        lapLabel = hl.lapFinished(hold.lapNumber);
        labelColor = pal.accentYellow;
        timerLit = '#FFF8D6';
        timerGlow = pal.accentYellow;
      }
    }

    this.drawHudText(ctx, lapLabel, tx, ty + 18, {
      font: typ.kanjiFont,
      size: 17,
      scaleX: 0.88,
      color: labelColor,
      glow: hold ? timerGlow : null,
      glowBlur: 8,
      weight: '900',
      glowStrength: gs,
    });

    // SPATIAL FX #5: Subtle back-plane holographic Z-ghost behind 7-Segment Lap Timer
    if (this._depthGhost?.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.22 * opacity;
      this.drawSevenSegString(
        ctx,
        lapStr,
        tx + this._depthGhost.x * 0.8,
        ty + 32 + this._depthGhost.y * 0.8,
        27,
        54,
        5.2,
        8.2,
        timerGlow,
        'rgba(0,0,0,0)',
        timerGlow,
        0
      );
      ctx.restore();
    }

    this.drawSevenSegString(
      ctx,
      lapStr,
      tx,
      ty + 32,
      27,
      54,
      5.2,
      8.2,
      timerLit,
      pal.unlitSeg,
      timerGlow,
      gs
    );

    // Laser Sweep Beam across timer during first 0.75s of Start/Finish crossing!
    if (hold && hold.ageSec < 0.75) {
      const sp = hold.ageSec / 0.75;
      const beamX = tx + sp * (x + w - 18 - tx);
      ctx.save();
      ctx.strokeStyle = hold.isNewBest ? pal.magiOk : pal.primaryBright;
      ctx.shadowColor = hold.isNewBest ? pal.magiOk : pal.primary;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 4;
      ctx.globalAlpha = (1 - sp) * 0.95;
      ctx.beginPath();
      ctx.moveTo(beamX, ty + 24);
      ctx.lineTo(beamX, ty + 94);
      ctx.stroke();
      ctx.restore();
    }

    // Best Lap & Delta
    const bestY = ty + 118;
    this.drawHudText(ctx, hl.bestLap, tx, bestY, {
      font: typ.kanjiFont,
      size: 16,
      scaleX: 0.86,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    const bestStr = frame.bestLapSec ? formatLapTime(frame.bestLapSec) : '--:--.---';
    this.drawHudText(ctx, bestStr, x + w - 18, bestY + 3, {
      font: typ.numericFont,
      size: 31,
      scaleX: 1,
      color: pal.primary,
      glow: pal.primary,
      glowBlur: 8,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    const dy = ty + 154;
    const hasDelta = hold ? Boolean(frame.hasDelta) : Boolean(frame.hasLiveDelta ?? frame.hasDelta);
    const dSec = hasDelta ? (hold ? frame.deltaSec : (frame.liveDeltaSec ?? frame.deltaSec)) : 0;
    const dCol = !hasDelta ? pal.textDim : dSec <= 0 ? pal.magiOk : pal.danger;
    const displayLapNum = hold ? hold.lapNumber : frame.lapNumber;
    const dText = hasDelta ? formatDeltaSeconds(dSec) : displayLapNum === 1 ? 'BASE LAP' : '±0.00s';

    this.drawHudText(ctx, hl.deltaLabel, tx, dy, {
      font: typ.kanjiFont,
      size: 16,
      scaleX: 0.86,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, dText, x + w - 18, dy + 3, {
      font: typ.numericFont,
      size: hasDelta ? 31 : 24,
      scaleX: 1,
      color: dCol,
      glow: hasDelta ? dCol : null,
      glowBlur: 9,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    // Delta bar
    const barX = tx;
    const barY = dy + 14;
    const barW = x + w - 18 - tx;
    const barH = 11;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(barX, barY, barW, barH);
    const midX = barX + barW / 2;
    const normDelta = Math.max(-1, Math.min(1, dSec / 2.0));
    if (hasDelta && Math.abs(normDelta) > 0.01) {
      const fillW = Math.abs(normDelta) * (barW / 2);
      ctx.fillStyle = dCol;
      ctx.shadowColor = dCol;
      ctx.shadowBlur = 9 * gs;
      if (normDelta < 0) ctx.fillRect(midX - fillW, barY, fillW, barH);
      else ctx.fillRect(midX, barY, fillW, barH);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(midX - 1.5, barY - 2, 3, barH + 4);
    ctx.restore();

    // Dragy-Lap Style Chronological Completed Lap History Row (clean, high-contrast, zero confusion!)
    if (showSectors) {
      const sy = barY + 18;
      const doneLaps = frame.completedLaps || [];
      if (doneLaps.length > 0) {
        // Show up to 3 most recent completed laps cleanly across the bar width
        const visible = doneLaps.slice(-3);
        const pillGap = 6;
        const pillW = Math.floor((barW - pillGap * 2) / 3);
        const pillH = 24;

        const fmtShortLap = (sec) => {
          const totalCs = Math.max(0, Math.round(sec * 100));
          const m = Math.floor(totalCs / 6000);
          const remCs = totalCs - m * 6000;
          const s = Math.floor(remCs / 100);
          const cs = remCs % 100;
          return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
        };

        visible.forEach((lapItem, idx) => {
          const px = tx + idx * (pillW + pillGap);
          const isBest = lapItem.isBestSoFar;
          const borderCol = isBest ? pal.magiOk : 'rgba(255, 255, 255, 0.28)';
          const textCol = isBest ? '#D8FFE9' : pal.primaryBright;

          ctx.save();
          ctx.fillStyle = isBest ? 'rgba(12, 46, 30, 0.78)' : 'rgba(4, 10, 20, 0.70)';
          ctx.globalAlpha = opacity;
          ctx.fillRect(px, sy, pillW, pillH);
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = isBest ? 1.6 : 1.1;
          ctx.strokeRect(px, sy, pillW, pillH);

          this.drawHudText(ctx, `L${lapItem.lapNumber}`, px + 6, sy + 17, {
            font: typ.numericFont,
            size: 14,
            scaleX: 0.96,
            color: isBest ? pal.magiOk : pal.textDim,
            weight: '700',
            halo: false,
          });
          this.drawHudText(
            ctx,
            `${fmtShortLap(lapItem.durationSec)}${isBest ? '★' : ''}`,
            px + pillW - 6,
            sy + 17,
            {
              font: typ.numericFont,
              size: 15,
              scaleX: 0.96,
              color: textCol,
              glow: isBest ? pal.magiOk : null,
              glowBlur: 6,
              align: 'right',
              weight: '700',
              halo: false,
            }
          );
          ctx.restore();
        });
      } else if (frame.lapNumber > 0) {
        // First timed lap in progress: clean subtle status pill
        ctx.save();
        ctx.fillStyle = 'rgba(4, 10, 20, 0.62)';
        ctx.globalAlpha = opacity;
        ctx.fillRect(tx, sy, 158, 22);
        ctx.strokeStyle = pal.panelBorder;
        ctx.lineWidth = 1.1;
        ctx.strokeRect(tx, sy, 158, 22);
        this.drawHudText(ctx, hl.timingBase(frame.lapNumber), tx + 8, sy + 15, {
          font: typ.numericFont,
          size: 13,
          scaleX: 0.96,
          color: pal.textDim,
          weight: '700',
          halo: false,
        });
        ctx.restore();
      }
    }

    ctx.restore();
  }

  renderBottomRightTelemetryComposited(ctx, frame, theme, config, st) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const w = 808;
    const h = 342;
    const x = Math.round(1920 - w - (86 + vt * 86 + m.sideX));
    const y = Math.round(1080 - h - (98 - vt * 14) + m.botY);
    const pad = 34;
    const layer = this.getPanelLayer('telemetry', w + pad * 2, h + pad * 2);
    const pctx = layer.ctx;
    pctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    pctx.save();
    pctx.translate(pad - x, pad - y);
    this.renderBottomRightTelemetry(pctx, frame, theme, config, { ...st, opacity: 1 });
    pctx.restore();

    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.drawImage(layer.canvas, x - pad, y - pad);
    ctx.restore();
  }

  renderBottomRightTelemetry(ctx, frame, theme, config, st) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const w = 808;
    const h = 342;
    const x = Math.round(1920 - w - (86 + vt * 86 + m.sideX));
    const y = Math.round(1080 - h - (98 - vt * 14) + m.botY);
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    this.drawZoneBackdrop(ctx, x, y, w, h, 20, theme, st.backdropMode, st.opacity);

    ctx.save();
    ctx.globalAlpha = st.opacity;

    const ch = frame.channels || {};
    const hasRpm = ch.hasRpm !== false;
    const hasGear = ch.hasGear !== false;
    const speedUnit = config.speedUnit || 'kph';

    // 1. TOP 28-SEGMENT LED RPM BAR (batched by color band -> <= 3 shadowBlurs instead of 28!)
    const segCount = 28;
    const rpmBarX = x + 16;
    const rpmBarY = y + 16;
    const rpmBarW = w - 32;
    const rpmBarH = 26;
    const segGap = 4;
    const segW = (rpmBarW - segGap * (segCount - 1)) / segCount;
    const maxRpm = Math.max(6000, Math.round((st.redlineRpm || 6350) * 1.07));
    const litCount = hasRpm ? Math.round(Math.max(0, Math.min(1, frame.rpm / maxRpm)) * segCount) : 0;
    const boostGlow = 1 + st.thrIntensity * 0.65;
    const blurAmt = 10 * gs * boostGlow;

    ctx.save();
    if (st.isOverRev && st.flashOn) {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFFFFF';
      ctx.shadowBlur = blurAmt;
      ctx.beginPath();
      for (let i = 0; i < segCount; i++) {
        ctx.rect(rpmBarX + i * (segW + segGap), rpmBarY, segW, rpmBarH);
      }
      ctx.fill();
    } else {
      // Unlit normal segments (zero blur)
      ctx.beginPath();
      let hasUnlitNorm = false;
      for (let i = litCount; i < segCount; i++) {
        if ((i + 1) / segCount <= 0.88) {
          ctx.rect(rpmBarX + i * (segW + segGap), rpmBarY, segW, rpmBarH);
          hasUnlitNorm = true;
        }
      }
      if (hasUnlitNorm) {
        ctx.fillStyle = pal.unlitSeg;
        ctx.fill();
      }
      // Unlit redline segments (zero blur)
      ctx.beginPath();
      let hasUnlitRed = false;
      for (let i = litCount; i < segCount; i++) {
        if ((i + 1) / segCount > 0.88) {
          ctx.rect(rpmBarX + i * (segW + segGap), rpmBarY, segW, rpmBarH);
          hasUnlitRed = true;
        }
      }
      if (hasUnlitRed) {
        ctx.fillStyle = 'rgba(255, 30, 38, 0.22)';
        ctx.fill();
      }
      // Lit bands batched by color (at most 3 shadowBlur passes total!)
      const bands = [
        { col: pal.primary, lo: 0, hi: 0.72 },
        { col: pal.accentYellow, lo: 0.72, hi: 0.88 },
        { col: pal.danger, lo: 0.88, hi: 1.01 },
      ];
      for (const band of bands) {
        ctx.beginPath();
        let any = false;
        for (let i = 0; i < litCount; i++) {
          const frac = (i + 1) / segCount;
          if (frac > band.lo && frac <= band.hi) {
            ctx.rect(rpmBarX + i * (segW + segGap), rpmBarY, segW, rpmBarH);
            any = true;
          }
        }
        if (any) {
          ctx.fillStyle = band.col;
          ctx.shadowColor = band.col;
          ctx.shadowBlur = blurAmt;
          ctx.fill();
        }
      }
    }
    ctx.restore();

    // 2. LEFT COLUMN: GIANT GEAR BOX + UPSHIFT ENERGY WAVE + DOWNSHIFT REV-MATCH PULSE!
    const gx = x + 18;
    const gy = y + 56;
    const gw = 204;
    const gh = 264;

    const shiftActive = st.shiftFxEnabled && frame.sinceShiftSec < 0.34 && frame.shiftDir !== 0;
    const shiftP = shiftActive ? frame.sinceShiftSec / 0.34 : 1;
    const isUpshiftWave = shiftActive && frame.shiftDir > 0 && frame.shiftRpm >= 4800;
    const isDownshiftPop = shiftActive && frame.shiftDir < 0;

    ctx.save();
    // Downshift rev-match crimson/amber interior flash!
    if (isDownshiftPop) {
      ctx.fillStyle = pal.accentWarm;
      ctx.globalAlpha = (1 - shiftP) * 0.30 * st.opacity;
      ctx.fillRect(gx, gy, gw, gh);
      ctx.globalAlpha = st.opacity;
    }

    // Upshift expanding shockwave ring radiating outside Gear Box!
    if (isUpshiftWave) {
      const expand = shiftP * 24;
      ctx.save();
      ctx.strokeStyle = pal.primaryBright;
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 3 * (1 - shiftP) + 0.8;
      ctx.globalAlpha = (1 - shiftP) * 0.88 * st.opacity;
      ctx.strokeRect(gx - expand, gy - expand, gw + expand * 2, gh + expand * 2);
      ctx.restore();
    }

    ctx.strokeStyle =
      st.isOverRev || st.brkIntensity > 0.5
        ? pal.danger
        : isDownshiftPop
          ? pal.accentWarm
          : pal.panelBorder;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(gx, gy, gw, gh);

    const br = 22;
    const brCol =
      st.isOverRev || st.brkIntensity > 0.5
        ? pal.danger
        : isDownshiftPop
          ? pal.accentWarm
          : isUpshiftWave
            ? '#FFFFFF'
            : pal.primary;
    ctx.strokeStyle = brCol;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(gx, gy + br);
    ctx.lineTo(gx, gy);
    ctx.lineTo(gx + br, gy);
    ctx.moveTo(gx + gw - br, gy);
    ctx.lineTo(gx + gw, gy);
    ctx.lineTo(gx + gw, gy + br);
    ctx.moveTo(gx + gw, gy + gh - br);
    ctx.lineTo(gx + gw, gy + gh);
    ctx.lineTo(gx + gw - br, gy + gh);
    ctx.moveTo(gx + br, gy + gh);
    ctx.lineTo(gx, gy + gh);
    ctx.lineTo(gx, gy + gh - br);
    ctx.stroke();

    this.drawHudText(ctx, theme.copy.gearTitleEn, gx + 12, gy + 22, {
      font: typ.numericFont,
      size: 14,
      scaleX: 1,
      color: pal.textDim,
      weight: '700',
      glowStrength: gs,
    });
    const hl = getHudLocale(config);
    const gearTitleZh = localizeThemeCopy(theme.copy.gearTitleZh, config);
    this.drawHudText(ctx, gearTitleZh, gx + 12, gy + 42, {
      font: typ.kanjiFont,
      size: 17,
      scaleX: typ.kanjiScaleX,
      color: pal.primary,
      weight: '800',
      glowStrength: gs,
    });

    // Shift badge micro-tag top-right inside Gear Box ("SHIFT ▲" or "REV-MATCH ▼")
    if (shiftActive) {
      this.drawHudText(ctx, frame.shiftDir > 0 ? 'UPSHIFT ▲' : 'REV-MATCH ▼', gx + gw - 10, gy + 22, {
        font: typ.numericFont,
        size: 14,
        scaleX: 0.96,
        color: frame.shiftDir > 0 ? '#FFFFFF' : pal.accentWarm,
        glow: frame.shiftDir > 0 ? pal.primary : pal.accentWarm,
        glowBlur: 8,
        align: 'right',
        weight: '700',
      });
    }

    const gearStr = frame.gear > 0 ? String(frame.gear) : hasGear ? 'N' : '-';
    const popFactor =
      frame.sinceShiftSec < 0.22 ? 1 + 0.16 * (1 - frame.sinceShiftSec / 0.22) : 1.0;
    const gearColor = st.isOverRev
      ? pal.danger
      : isDownshiftPop
        ? pal.accentWarm
        : isUpshiftWave && shiftP < 0.35
          ? '#FFFFFF'
          : pal.primary;

    const gearFont = typ.gearFont || typ.kanjiFont;
    const gearSize = typ.gearFont ? 196 : 178;
    ctx.save();
    ctx.translate(gx + gw / 2, gy + gh * (typ.gearFont ? 0.56 : 0.54));
    ctx.scale(popFactor * (typ.gearFont ? 1.0 : 0.9), popFactor);
    ctx.font = `900 ${gearSize}px ${gearFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    // SPATIAL FX #5: Dynamic Z-Depth Hologram Glass Ghost behind hero Gear digit!
    if (this._depthGhost?.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = gearColor;
      ctx.fillText(gearStr, this._depthGhost.x * 1.25, this._depthGhost.y * 1.25);
      ctx.restore();
    }

    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0, 4, 12, 0.9)';
    ctx.strokeText(gearStr, 0, 0);

    if (st.chromaShift > 0.3) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#FF1E2B';
      ctx.fillText(gearStr, st.chromaShift * 1.4, 0);
      ctx.fillStyle = '#38E8FF';
      ctx.fillText(gearStr, -st.chromaShift * 1.4, 0);
      ctx.restore();
    }

    ctx.fillStyle = gearColor;
    ctx.shadowColor = gearColor;
    ctx.shadowBlur = (st.isOverRev ? 32 : 22) * gs * boostGlow;
    ctx.fillText(gearStr, 0, 0);
    ctx.restore();

    // Crisp horizontal laser sweep inside Gear Box on high-RPM upshift!
    if (isUpshiftWave && shiftP < 0.45) {
      const scanY = gy + 40 + (shiftP / 0.45) * (gh - 80);
      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 12;
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = (1 - shiftP / 0.45) * 0.9;
      ctx.beginPath();
      ctx.moveTo(gx + 10, scanY);
      ctx.lineTo(gx + gw - 10, scanY);
      ctx.stroke();
      ctx.restore();
    }

    const hasThrottle = ch.hasThrottle !== false;
    const syncOver = Boolean(frame.syncOverdrive || frame.syncPct >= 100);
    const syncLabel = `SYNC ${frame.syncPct.toFixed(1)}%`;
    this.drawHudText(ctx, localizeThemeCopy(theme.copy.gearUnitTag, config), gx + 10, gy + gh - 12, {
      font: typ.kanjiFont,
      size: 13,
      scaleX: 0.85,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, syncLabel, gx + gw - 10, gy + gh - 12, {
      font: typ.numericFont,
      size: syncOver ? 16 : 15,
      scaleX: 0.98,
      color: syncOver ? '#FFFFFF' : pal.primaryBright,
      glow: syncOver ? (st.flashOn ? '#FFFFFF' : pal.accentWarm) : null,
      glowBlur: syncOver ? 12 : 0,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });
    ctx.restore();

    // 3. MIDDLE COLUMN: SPEED + RPM + PEDAL BARS + FLOATING 5s INPUT TRACE
    const mx = gx + gw + 22;
    const my = gy;
    const mw = 304;

    this.drawHudText(ctx, hl.speedLabel, mx, my + 16, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: 0.88,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    const speedStr = fmtSpeedVal(frame.speedKph, speedUnit);
    if (this._depthGhost?.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.25 * st.opacity;
      this.drawHudText(
        ctx,
        speedStr,
        mx + this._depthGhost.x * 1.0,
        my + 98 + this._depthGhost.y * 1.0,
        {
          font: typ.numericFont,
          size: 98,
          scaleX: 0.95,
          color: st.brkIntensity > 0.45 ? pal.danger : pal.primary,
          weight: '700',
          halo: false,
          glowStrength: 0,
        }
      );
      ctx.restore();
    }

    this.drawHudText(ctx, speedStr, mx, my + 98, {
      font: typ.numericFont,
      size: 98,
      scaleX: 0.95,
      color: '#FFFFFF',
      glow: st.brkIntensity > 0.45 ? pal.danger : pal.primary,
      glowBlur: 15 * boostGlow,
      weight: '700',
      glowStrength: gs,
      chromaShift: st.chromaShift,
    });
    this.drawHudText(ctx, fmtSpeedUnit(speedUnit), mx + 132, my + 96, {
      font: typ.numericFont,
      size: 24,
      scaleX: 0.98,
      color: pal.primary,
      weight: '700',
      glowStrength: gs,
    });

    this.drawHudText(ctx, hl.rpmLabel, mx + mw, my + 16, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: 0.88,
      color: pal.textDim,
      align: 'right',
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, hasRpm ? String(Math.round(frame.rpm)) : '--', mx + mw, my + 68, {
      font: typ.numericFont,
      size: 46,
      scaleX: 0.95,
      color: st.isOverRev ? pal.danger : pal.primaryBright,
      glow: st.isOverRev ? pal.danger : pal.primary,
      glowBlur: 10,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    ctx.save();
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(mx, my + 112);
    ctx.lineTo(mx + mw, my + 112);
    ctx.stroke();
    ctx.restore();

    this.drawPedalBar(ctx, mx, my + 124, mw, hl.thrLabel, frame.throttlePct, pal.throttle, theme, st.thrIntensity, !hasThrottle);
    this.drawPedalBar(ctx, mx, my + 160, mw, hl.brkLabel, frame.brakePct, pal.brake, theme, st.brkIntensity, false);

    const tx = mx;
    const ty = my + 196;
    const tw = mw;
    const th = 68;
    ctx.save();
    ctx.fillStyle = st.backdropMode === 'none' ? 'rgba(0, 4, 10, 0.34)' : 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(tx, ty, tw, th);
    ctx.strokeStyle = st.brkIntensity > 0.45 ? pal.danger : pal.panelBorder;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(tx, ty, tw, th);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(tx, ty + th / 2);
    ctx.lineTo(tx + tw, ty + th / 2);
    for (let s = 1; s < 5; s++) {
      const gxLine = tx + (tw * s) / 5;
      ctx.moveTo(gxLine, ty);
      ctx.lineTo(gxLine, ty + th);
    }
    ctx.stroke();

    const hist = frame.traceHistory || [];
    if (hist.length > 1) {
      const drawTraceChannel = (getter, col, fillAlpha, blur) => {
        ctx.beginPath();
        for (let i = 0; i < hist.length; i++) {
          const p = hist[i];
          const px = tx + tw * (1 - p.ageSec / 5.0);
          const py = ty + th - (getter(p) / 100) * (th - 10) - 5;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6;
        ctx.shadowColor = col;
        ctx.shadowBlur = blur * gs;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.lineTo(tx + tw, ty + th - 2);
        ctx.lineTo(tx + tw * (1 - hist[0].ageSec / 5.0), ty + th - 2);
        ctx.closePath();
        ctx.save();
        ctx.fillStyle = col;
        ctx.globalAlpha = fillAlpha;
        ctx.fill();
        ctx.restore();
      };

      if (hasThrottle) {
        drawTraceChannel((p) => p.throttlePct, pal.throttle, 0.22, 7);
      }
      drawTraceChannel((p) => p.brakePct, pal.brake, 0.28, 8);
    }

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(2, 6, 14, 0.72)';
    ctx.fillRect(tx + 4, ty + 3, 140, 14);
    this.drawHudText(ctx, hl.traceLabel, tx + 8, ty + 13, {
      font: typ.numericFont,
      size: 11,
      scaleX: 0.98,
      color: pal.textDim,
      weight: '700',
      halo: false,
    });
    ctx.restore();

    // 4. RIGHT COLUMN: G-FORCE RADAR WITH PEAK-G GHOST RETICLE!
    const rx = mx + mw + 22;
    const ry = gy;
    const rw = x + w - 18 - rx;
    const rh = gh;
    this.renderGForceRadar(ctx, rx, ry, rw, rh, frame, theme, st.apexFxEnabled, hl);

    ctx.restore();
  }

  drawPedalBar(ctx, x, y, w, label, pct, color, theme, fxBoost = 0, noData = false) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    const labelScale = label.length > 7 ? 0.72 : 0.85;
    this.drawHudText(ctx, label, x, y + 17, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: labelScale,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });

    const barX = x + 76;
    const barW = w - 124;
    const barH = 18;
    const segs = 16;
    const gap = 3;
    const sw = (barW - gap * (segs - 1)) / segs;
    const lit = noData ? 0 : Math.round((pct / 100) * segs);

    // Batched into 1 unlit pass + 1 lit blurred pass (16 blurs -> 1!)
    ctx.save();
    if (lit < segs) {
      ctx.beginPath();
      for (let i = lit; i < segs; i++) {
        ctx.rect(barX + i * (sw + gap), y + 2, sw, barH);
      }
      ctx.fillStyle = pal.unlitSeg;
      ctx.fill();
    }
    if (lit > 0) {
      ctx.beginPath();
      for (let i = 0; i < lit; i++) {
        ctx.rect(barX + i * (sw + gap), y + 2, sw, barH);
      }
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = (7 + fxBoost * 8) * gs;
      ctx.fill();
    }
    ctx.restore();

    this.drawHudText(ctx, noData ? '--' : `${Math.round(pct)}%`, x + w, y + 18, {
      font: typ.numericFont,
      size: 20,
      scaleX: 0.96,
      color: !noData && pct > 5 ? color : pal.textDim,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });
  }

  getGRadarDiscCanvas(maxR, maxG, theme) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const key = `${maxR}|${pal.panelBorder}|${pal.textDim}|${typ.monoFont}|${gs}`;
    if (this.gRadarCache.has(key)) return this.gRadarCache.get(key);

    const pad = 12;
    const size = (maxR + pad) * 2;
    const c = this.createCanvasFn(size, size);
    const rctx = c.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;

    const discGrad = rctx.createRadialGradient(cx, cy, 8, cx, cy, maxR + 6);
    discGrad.addColorStop(0, 'rgba(0, 5, 12, 0.44)');
    discGrad.addColorStop(1, 'rgba(0, 5, 12, 0.14)');
    rctx.fillStyle = discGrad;
    rctx.beginPath();
    rctx.arc(cx, cy, maxR + 4, 0, Math.PI * 2);
    rctx.fill();

    [0.5, 1.0, 1.5].forEach((gRing) => {
      const r = (gRing / maxG) * maxR;
      rctx.beginPath();
      rctx.arc(cx, cy, r, 0, Math.PI * 2);
      rctx.strokeStyle = gRing === 1.0 ? pal.panelBorder : 'rgba(255,255,255,0.20)';
      rctx.lineWidth = gRing === 1.0 ? 1.6 : 1;
      rctx.stroke();
    });

    rctx.strokeStyle = 'rgba(255,255,255,0.22)';
    rctx.lineWidth = 1;
    rctx.beginPath();
    rctx.moveTo(cx - maxR - 6, cy);
    rctx.lineTo(cx + maxR + 6, cy);
    rctx.moveTo(cx, cy - maxR - 6);
    rctx.lineTo(cx, cy + maxR + 6);
    rctx.stroke();

    this.drawHudText(rctx, '1.0G', cx + 4, cy - (1.0 / maxG) * maxR + 11, {
      font: typ.monoFont,
      size: 10,
      scaleX: 1,
      color: pal.textDim,
      weight: '700',
      glowStrength: gs,
    });

    if (this.gRadarCache.size > 12) this.gRadarCache.clear();
    this.gRadarCache.set(key, c);
    return c;
  }

  renderGForceRadar(ctx, x, y, w, h, frame, theme, showPeakG = true, hl = HUD_LOCALE['zh-Hant']) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    ctx.save();
    this.drawHudText(ctx, hl.gRadarLabel, x + w / 2, y + 19, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: 0.86,
      color: pal.primary,
      align: 'center',
      weight: '800',
      glowStrength: gs,
    });

    const cx = x + w / 2;
    const cy = y + 114;
    const maxR = 76;
    const maxG = 1.5;

    // Inertial weight-transfer ("ball-in-bowl") coordinates matching OEM/Dragy G-meters:
    // Braking (gLon < 0) -> UP (front load); Left turn (gLat < 0) -> RIGHT (outer-right tire load)!
    const clampRadarPt = (gLat, gLon) => {
      let dx = (-gLat / maxG) * maxR;
      let dy = (gLon / maxG) * maxR;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        const s = maxR / dist;
        dx *= s;
        dy *= s;
      }
      return { x: cx + dx, y: cy + dy };
    };

    // Cached static radar disc (gradient + 3 rings + crosshair + 1.0G label)
    const discSprite = this.getGRadarDiscCanvas(maxR, maxG, theme);
    ctx.drawImage(discSprite, cx - discSprite.width / 2, cy - discSprite.height / 2);

    // Auto-calibrated Tire Grip Limit ring + Elastic Grip Saturation Halo (bulges toward load vector near tire limit!)
    const gripLimitG = frame.gripLimitG || 1.25;
    const gripRatio = frame.gripRatio ?? (gripLimitG > 0 ? frame.gTotal / gripLimitG : 0);
    const limitR = Math.min(maxR, (gripLimitG / maxG) * maxR);
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, limitR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 190, 90, 0.28)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.setLineDash([]);

    if (gripRatio >= 0.72 && frame.gTotal > 0.25) {
      const satT = clamp01((gripRatio - 0.72) / 0.28);
      const loadAng = Math.atan2(frame.gLon, -frame.gLat);
      const bulgeMax = satT * 6.0;
      const haloCol =
        satT > 0.68
          ? lerpHex(pal.accentWarm, pal.danger, (satT - 0.68) / 0.32)
          : lerpHex(pal.primary, pal.accentWarm, satT / 0.68);
      const steps = 48;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const diff = Math.cos(a - loadAng);
        const lobe = diff > 0 ? diff * diff * diff : 0;
        const r = limitR + lobe * bulgeMax;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = haloCol;
      ctx.globalAlpha = 0.38 + satT * 0.56;
      ctx.lineWidth = 1.8 + satT * 1.4;
      ctx.shadowColor = haloCol;
      ctx.shadowBlur = (8 + satT * 10) * gs;
      ctx.stroke();
    }
    ctx.restore();

    // Peak-G Ghost Diamond Marker (holds 2.5s peak point!)
    if (showPeakG && frame.peakG && frame.peakG.gTotal >= 0.72) {
      const pAlpha = Math.max(0.25, 1 - frame.peakG.ageSec / 2.5);
      const pp = clampRadarPt(frame.peakG.gLat, frame.peakG.gLon);
      const pCol = frame.peakG.gTotal >= 1.0 ? pal.accentWarm : pal.primary;

      ctx.save();
      ctx.globalAlpha = pAlpha;
      ctx.strokeStyle = pCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(pp.x, pp.y - 8);
      ctx.lineTo(pp.x + 8, pp.y);
      ctx.lineTo(pp.x, pp.y + 8);
      ctx.lineTo(pp.x - 8, pp.y);
      ctx.closePath();
      ctx.stroke();

      const gripPctStr = gripRatio >= 0.78 ? ` · ${Math.min(100, Math.round(gripRatio * 100))}% GRIP` : '';
      this.drawHudText(ctx, `PEAK ${frame.peakG.gTotal.toFixed(2)}G${gripPctStr}`, cx, cy + maxR - 6, {
        font: typ.numericFont,
        size: 13,
        scaleX: 0.94,
        color: pCol,
        glow: pCol,
        glowBlur: 6,
        align: 'center',
        weight: '700',
      });
      ctx.restore();
    }

    // 2.0s Color-Coded Trail-Braking Trace: Red (Braking) -> Amber (Transition/Apex) -> Cyan (Throttle)
    const gTail = frame.gTail || [];
    if (gTail.length > 1) {
      const phaseColors = [pal.brake, pal.accentYellow, pal.throttle];
      const tiers = [
        { minAge: 1.25, maxAge: 2.0, alpha: 0.24, width: 1.8 },
        { minAge: 0.55, maxAge: 1.25, alpha: 0.56, width: 2.4 },
        { minAge: -0.01, maxAge: 0.55, alpha: 0.92, width: 3.1 },
      ];
      const classifyPhase = (pt) => {
        if ((pt.brakePct ?? 0) >= 15 || (pt.gLon ?? 0) <= -0.18) return 0; // Braking (Red)
        if ((pt.throttlePct ?? 0) >= 25 && (pt.gLon ?? 0) > -0.08) return 2; // Throttle (Cyan)
        return 1; // Trail-brake release / Apex transition (Amber)
      };

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const tier of tiers) {
        ctx.globalAlpha = tier.alpha;
        ctx.lineWidth = tier.width;
        for (let ph = 0; ph < 3; ph++) {
          ctx.strokeStyle = phaseColors[ph];
          ctx.beginPath();
          let any = false;
          for (let i = 1; i < gTail.length; i++) {
            const p1 = gTail[i];
            if (p1.ageSec > tier.maxAge || p1.ageSec < tier.minAge) continue;
            if (classifyPhase(p1) !== ph) continue;
            const c0 = clampRadarPt(gTail[i - 1].gLat, gTail[i - 1].gLon);
            const c1 = clampRadarPt(p1.gLat, p1.gLon);
            ctx.moveTo(c0.x, c0.y);
            ctx.lineTo(c1.x, c1.y);
            any = true;
          }
          if (any) ctx.stroke();
        }
      }
      ctx.restore();
    }

    const dot = clampRadarPt(frame.gLat, frame.gLon);
    const dotCol = frame.gTotal > 1.0 ? pal.danger : pal.primaryBright;

    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 6.4, 0, Math.PI * 2);
    ctx.fillStyle = dotCol;
    ctx.shadowColor = dotCol;
    ctx.shadowBlur = 14 * gs;
    ctx.fill();
    ctx.shadowBlur = 0;

    const ryRead = y + h - 48;
    ctx.strokeStyle = pal.panelBorder;
    ctx.beginPath();
    ctx.moveTo(x + 10, ryRead - 12);
    ctx.lineTo(x + w - 10, ryRead - 12);
    ctx.stroke();

    const latStr = `${frame.gLat >= 0 ? '+' : ''}${frame.gLat.toFixed(2)}G`;
    const lonStr = `${frame.gLon >= 0 ? '+' : ''}${frame.gLon.toFixed(2)}G`;

    this.drawHudText(ctx, hl.latLabel, x + 10, ryRead + 6, {
      font: typ.kanjiFont,
      size: 12,
      scaleX: 0.84,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, latStr, x + 10, ryRead + 32, {
      font: typ.numericFont,
      size: 24,
      scaleX: 0.98,
      color: pal.primaryBright,
      weight: '700',
      glowStrength: gs,
    });

    this.drawHudText(ctx, hl.lonLabel, x + w - 10, ryRead + 6, {
      font: typ.kanjiFont,
      size: 12,
      scaleX: 0.84,
      color: pal.textDim,
      align: 'right',
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, lonStr, x + w - 10, ryRead + 32, {
      font: typ.numericFont,
      size: 24,
      scaleX: 0.98,
      color: frame.gLon < -0.5 ? pal.danger : pal.primaryBright,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    ctx.restore();
  }

  /**
   * Deterministic holographic enter (0.45s) & exit (0.55s) envelope for EMERGENCY banner.
   * Safe for parallel out-of-order Skia worker threads AND smooth live preview toggles!
   */
  computeEmergencyEnvelope(frame, alertC, config) {
    let realEnv = 0;
    const hasCoolant = frame.channels?.hasCoolant !== false;
    const win = frame.coolantWindow;
    if (hasCoolant && win && win.length > 0) {
      const isHotNow = frame.coolantC >= alertC;
      if (isHotNow) {
        let lastCoolAge = null;
        for (let i = win.length - 1; i >= 0; i--) {
          if (Math.round(win[i].coolantC) < alertC) {
            lastCoolAge = win[i].ageSec;
            break;
          }
        }
        const activeDur = lastCoolAge === null ? 1.0 : lastCoolAge;
        realEnv = clamp01(activeDur / 0.45);
      } else {
        let lastHotAge = null;
        for (let i = win.length - 1; i >= 0; i--) {
          if (Math.round(win[i].coolantC) >= alertC) {
            lastHotAge = win[i].ageSec;
            break;
          }
        }
        if (lastHotAge !== null && lastHotAge < 0.55) {
          realEnv = clamp01(1 - lastHotAge / 0.55);
        }
      }
    } else if (hasCoolant && frame.coolantC >= alertC) {
      realEnv = 1;
    }

    const previewEnv =
      typeof config.previewAlertProgress === 'number'
        ? clamp01(config.previewAlertProgress)
        : config.previewAlert
          ? 1
          : 0;

    return Math.max(realEnv, previewEnv);
  }

  renderEmergencyBanner(ctx, frame, theme, alertTemp, flashOn, isPreview, envelope = 1, tempUnit = 'c') {
    const env = clamp01(envelope);
    if (env <= 0.005) return;

    // Auto-center cleanly inside the exact live gap between MAGI and Tactical Map,
    // positioned BELOW the `<< 緊急制動 // DECEL >>` banner so they NEVER overlap (even on headrest/windshield presets!)
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const magiRight = Math.round(94 + vt * 54 + m.sideX) + 602;
    const mapLeft = Math.round(1920 - 656 - (88 + vt * 66 + m.sideX));
    const gap = Math.max(260, mapLeft - magiRight);
    const gapCx = (magiRight + mapLeft) / 2;

    const bw = Math.min(384, Math.max(256, Math.round(gap - 20)));
    const bh = 84;
    const bx = Math.round(gapCx - bw / 2);
    const by = Math.max(72, Math.round(78 - vt * 6 + m.topY));
    const cy = by + bh / 2;
    const typ = theme.typography;
    const t = frame.videoTimeSec;

    // Holographic shutter unfold / collapse easing
    const easeOut = 1 - Math.pow(1 - env, 3);
    const scaleY = 0.08 + 0.92 * easeOut;
    const scaleX = 0.78 + 0.22 * easeOut;
    const alpha = Math.min(1, env * 1.45);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Ignition / collapse horizontal red-white laser scanline during transition
    if (env < 0.92) {
      const beamAlpha = Math.sin(env * Math.PI) * 0.95;
      ctx.save();
      ctx.globalAlpha = beamAlpha;
      ctx.strokeStyle = '#FF3840';
      ctx.shadowColor = '#FF1E26';
      ctx.shadowBlur = 18;
      ctx.lineWidth = 3;
      const beamW = bw * (1.12 - 0.12 * easeOut);
      ctx.beginPath();
      ctx.moveTo(gapCx - beamW / 2, cy);
      ctx.lineTo(gapCx + beamW / 2, cy);
      ctx.stroke();
      ctx.restore();
    }

    ctx.translate(gapCx, cy);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-gapCx, -cy);

    ctx.fillStyle = flashOn ? 'rgba(138, 8, 12, 0.88)' : 'rgba(20, 4, 6, 0.84)';
    ctx.fillRect(bx, by, bw, bh);

    // Counter-scrolling top (rightward) & bottom (leftward) EVA hazard stripes (batched into 2 strokes!)
    const stripH = 8;
    const pitch = 20;
    const scrollTop = (t * 88) % pitch;
    const scrollBot = (-(t * 88) % pitch + pitch) % pitch;

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, stripH);
    ctx.clip();
    ctx.fillStyle = '#FF1E26';
    ctx.fillRect(bx, by, bw, stripH);
    ctx.strokeStyle = '#110202';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    for (let sx = bx - pitch * 2 + scrollTop; sx < bx + bw + pitch * 2; sx += pitch) {
      ctx.moveTo(sx, by - 1);
      ctx.lineTo(sx - 10, by + stripH + 1);
    }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by + bh - stripH, bw, stripH);
    ctx.clip();
    ctx.fillStyle = '#FF1E26';
    ctx.fillRect(bx, by + bh - stripH, bw, stripH);
    ctx.strokeStyle = '#110202';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    for (let sx = bx - pitch * 2 + scrollBot; sx < bx + bw + pitch * 2; sx += pitch) {
      ctx.moveTo(sx, by + bh - stripH - 1);
      ctx.lineTo(sx - 10, by + bh + 1);
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#FF2028';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    // Responsive fit for narrow camera-mount gaps OR wide Latin titles (e.g. track-clean "TEMP ALERT")
    const fitRatio = bw / 384;
    const titleStr = String(theme.copy.emergencyTitle || '非常事態');
    const isLatinTitle = /^[\x20-\x7E]+$/.test(titleStr);
    const titleSize = Math.round((isLatinTitle && titleStr.length > 6 ? 26 : 35) * fitRatio);
    const titleScaleX = isLatinTitle ? 0.74 : 0.82;
    const midX = bx + Math.round((isLatinTitle ? 136 : 146) * fitRatio);

    this.drawHudText(ctx, titleStr, bx + Math.round(13 * fitRatio), by + 55, {
      font: typ.kanjiFont,
      size: titleSize,
      scaleX: titleScaleX,
      color: '#FFFFFF',
      glow: '#FF1E26',
      glowBlur: 15,
      weight: '900',
    });

    const hl = this._hl || HUD_LOCALE['zh-Hant'];
    const displayTemp = isPreview ? Math.max(frame.coolantC, alertTemp + 3) : frame.coolantC;
    if (bw >= 300) {
      this.drawHudText(
        ctx,
        isPreview ? hl.emergPreview : 'MAGI WARNING // EMERGENCY',
        midX,
        by + 31,
        {
          font: typ.numericFont,
          size: Math.max(11, Math.round(13 * fitRatio)),
          scaleX: 0.96,
          color: '#FFDD44',
          weight: '700',
        }
      );
      const emergSub = localizeThemeCopy(theme.copy.emergencySub, { hudLang: hl === HUD_LOCALE.ja ? 'ja' : 'zh-Hant' });
      this.drawHudText(ctx, emergSub, midX, by + 53, {
        font: typ.kanjiFont,
        size: Math.max(11, Math.round(13.5 * fitRatio)),
        scaleX: 0.80,
        color: '#FFFFFF',
        weight: '800',
      });
    }
    this.drawHudText(ctx, fmtTempVal(displayTemp, tempUnit), bx + bw - Math.round(12 * fitRatio), by + 57, {
      font: typ.numericFont,
      size: Math.round(35 * fitRatio),
      scaleX: 0.92,
      color: '#FFFFFF',
      glow: '#FF1E26',
      glowBlur: 14,
      align: 'right',
      weight: '700',
    });
    ctx.restore();
  }

  /**
   * Deterministic envelope for the 3.2s PB MAGI Outro Summary Card (export + live preview!).
   */
  computeOutroEnvelope(frame, config) {
    let exportEnv = 0;
    if (
      config.outroCard !== false &&
      typeof frame.clipRemainingSec === 'number' &&
      typeof frame.clipDurationSec === 'number' &&
      frame.clipDurationSec >= 5.0 &&
      frame.clipRemainingSec <= 3.2
    ) {
      const elapsedIntoOutro = 3.2 - frame.clipRemainingSec;
      const enterEnv = clamp01(elapsedIntoOutro / 0.45);
      const exitEnv = clamp01(frame.clipRemainingSec / 0.35);
      exportEnv = Math.min(enterEnv, exitEnv);
    }

    const previewEnv =
      typeof config.previewOutroProgress === 'number'
        ? clamp01(config.previewOutroProgress)
        : config.previewOutro
          ? 1
          : 0;

    return Math.max(exportEnv, previewEnv);
  }

  /**
   * EVA MAGI PB Outro Summary Card ("作戰結果報告 // TELEMETRY SUMMARY").
   * Renders cleanly in the final 3.2s of exported clips with holographic shutter unfold.
   */
  renderOutroCard(ctx, frame, track, theme, config, envelope, baseOpacity) {
    const env = clamp01(envelope);
    if (env <= 0.005) return;

    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const stats = frame.clipSummary || config.clipSummary || {
      lapNumber: frame.lapNumber || 1,
      lapTimeSec: frame.bestLapSec || frame.lapTimeSec || 0,
      deltaVsPrevBest: frame.hasDelta ? frame.deltaSec : null,
      isNewBest: true,
      maxSpeedKph: Math.round(frame.speedKph || 0),
      maxBrakeG: Math.abs(Math.min(0, frame.gLon || 0)),
      maxCornerG: Math.abs(frame.gLat || 0),
      maxCoolantC: frame.coolantC || 0,
      maxRpm: Math.round(frame.rpm || 0),
      trackName: track?.shortName || 'CIRCUIT',
    };

    const cw = 760;
    const ch = 286;
    const cx = 960;
    const cy = 500;
    const bx = cx - cw / 2;
    const by = cy - ch / 2;
    const cut = 22;

    const easeOut = 1 - Math.pow(1 - env, 3);
    const scaleY = 0.08 + 0.92 * easeOut;
    const scaleX = 0.86 + 0.14 * easeOut;
    const alpha = Math.min(1, env * 1.4) * baseOpacity;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Cyan holographic ignition scanline during unfold/collapse
    if (env < 0.90) {
      ctx.save();
      ctx.globalAlpha = Math.sin(env * Math.PI) * 0.9;
      ctx.strokeStyle = pal.primaryBright;
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 3;
      const beamW = cw * (1.08 - 0.08 * easeOut);
      ctx.beginPath();
      ctx.moveTo(cx - beamW / 2, cy);
      ctx.lineTo(cx + beamW / 2, cy);
      ctx.stroke();
      ctx.restore();
    }

    // Cache the static 760x286 PB MAGI Outro Card axis-aligned (renders ONCE per clip, then 1 drawImage!)
    const pad = 28;
    const layer = this.getPanelLayer('outro', cw + pad * 2, ch + pad * 2);
    const unitNum = (config.unitNumber || theme.unitNumber || '00').slice(0, 2).toUpperCase();
    const trackLabel = config.trackLabel || stats.trackName || 'CIRCUIT';
    const pilotText = config.pilotLabel || localizeThemeCopy(theme.defaultPilotLabel, config);
    const speedUnit = config.speedUnit || 'kph';
    const tempUnit = config.tempUnit || 'c';
    const hudLang = config.hudLang || 'zh-Hant';
    const hasCoolant = frame.channels?.hasCoolant !== false;
    const hasRpm = frame.channels?.hasRpm !== false;
    const outroKey = `${theme.id}|${theme.palette.primary}|${theme.palette.secondary}|${theme.palette.magiOk}|${theme.palette.magiWarn}|${theme.palette.danger}|${theme.typography.kanjiFont}|${theme.chrome.glowStrength}|${theme.chrome.showNervMark}|${unitNum}|${trackLabel}|${pilotText}|${hudLang}|${speedUnit}|${tempUnit}|${hasCoolant}|${hasRpm}|${stats.lapNumber}|${stats.lapTimeSec}|${stats.deltaVsPrevBest}|${stats.isNewBest}|${stats.maxSpeedKph}|${stats.maxBrakeG}|${stats.maxCornerG}|${stats.maxCoolantC}|${stats.maxRpm}|${config.coolantWarnC}|${config.coolantAlertC}`;

    if (layer.cacheKey !== outroKey) {
      layer.cacheKey = outroKey;
      const octx = layer.ctx;
      octx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      octx.save();
      octx.translate(pad - bx, pad - by);
      this.drawOutroCardContents(octx, bx, by, cw, ch, cut, stats, theme, config, unitNum, trackLabel, pilotText, hasCoolant, hasRpm);
      octx.restore();
    }

    ctx.translate(cx, cy);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-cx, -cy);
    ctx.drawImage(layer.canvas, bx - pad, by - pad);
    ctx.restore();
  }

  drawOutroCardContents(ctx, bx, by, cw, ch, cut, stats, theme, config, unitNum, trackLabel, pilotText, hasCoolant = true, hasRpm = true) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    // Chamfered obsidian MAGI glass card
    const traceCard = () => {
      ctx.beginPath();
      ctx.moveTo(bx + cut, by);
      ctx.lineTo(bx + cw - cut, by);
      ctx.lineTo(bx + cw, by + cut);
      ctx.lineTo(bx + cw, by + ch - cut);
      ctx.lineTo(bx + cw - cut, by + ch);
      ctx.lineTo(bx + cut, by + ch);
      ctx.lineTo(bx, by + ch - cut);
      ctx.lineTo(bx, by + cut);
      ctx.closePath();
    };

    traceCard();
    ctx.fillStyle = 'rgba(4, 10, 20, 0.86)';
    ctx.fill();
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 2.0;
    ctx.shadowColor = pal.primary;
    ctx.shadowBlur = 14 * gs;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Top-bar accent stripe
    ctx.fillStyle = pal.primary;
    ctx.fillRect(bx + cut + 4, by + 5, 110, 3);

    // Header row: Unit badge + MAGI Report Title + Pilot / Track + NERV mark
    ctx.fillStyle = pal.badgeBg;
    ctx.fillRect(bx + 24, by + 20, 52, 34);
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(bx + 24, by + 20, 52, 34);
    this.drawHudText(ctx, unitNum, bx + 50, by + 44, {
      font: typ.numericFont,
      size: 24,
      scaleX: 1,
      color: '#FFFFFF',
      align: 'center',
      weight: '700',
      halo: false,
    });

    const hl = getHudLocale(config);
    this.drawHudText(ctx, hl.outroTitle, bx + 88, by + 35, {
      font: typ.kanjiFont,
      size: 21,
      scaleX: typ.kanjiScaleX,
      color: pal.primaryBright,
      glow: pal.primary,
      glowBlur: 8,
      weight: '900',
      glowStrength: gs,
    });

    this.drawHudText(ctx, `${pilotText}  ·  ${trackLabel}`, bx + 88, by + 55, {
      font: typ.numericFont,
      size: 14,
      scaleX: 0.98,
      color: pal.textDim,
      weight: '700',
      halo: false,
    });

    if (theme.chrome.showNervMark !== false) {
      this.drawNervMark(ctx, bx + cw - 46, by + 40, 0.78, pal.nervColor);
    }

    // Divider line
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(bx + 24, by + 68);
    ctx.lineTo(bx + cw - 24, by + 68);
    ctx.stroke();

    // Hero Lap Time Banner
    const lapTag =
      stats.lapNumber > 0
        ? `LAP ${String(stats.lapNumber).padStart(2, '0')} // ${stats.isNewBest ? '★ BEST LAP RECORD' : 'COMPLETED LAP'}`
        : hl.outroClip;
    this.drawHudText(ctx, lapTag, bx + 28, by + 95, {
      font: typ.numericFont,
      size: 15,
      scaleX: 1,
      color: stats.isNewBest ? pal.magiOk : pal.primary,
      weight: '700',
      halo: false,
    });

    this.drawSevenSegString(
      ctx,
      formatLapTime(stats.lapTimeSec),
      bx + 28,
      by + 106,
      30,
      58,
      5.6,
      9,
      stats.isNewBest ? '#D8FFE9' : pal.primaryBright,
      pal.unlitSeg,
      stats.isNewBest ? pal.magiOk : pal.primary,
      gs
    );

    // Right side of Hero Banner: Delta vs previous best + Peak RPM
    if (typeof stats.deltaVsPrevBest === 'number') {
      const dVal = stats.deltaVsPrevBest;
      const dCol = dVal <= 0 ? pal.magiOk : pal.danger;
      const dStr = formatDeltaSeconds(dVal);
      this.drawHudText(ctx, 'DELTA VS PREV BEST', bx + cw - 28, by + 104, {
        font: typ.numericFont,
        size: 13,
        scaleX: 1,
        color: pal.textDim,
        align: 'right',
        weight: '700',
        halo: false,
      });
      this.drawHudText(ctx, dStr, bx + cw - 28, by + 150, {
        font: typ.numericFont,
        size: 46,
        scaleX: 0.96,
        color: dCol,
        glow: dCol,
        glowBlur: 12,
        align: 'right',
        weight: '700',
        glowStrength: gs,
      });
    } else {
      this.drawHudText(ctx, hl.outroPeakRpm, bx + cw - 28, by + 104, {
        font: typ.kanjiFont,
        size: 13,
        scaleX: 0.88,
        color: pal.textDim,
        align: 'right',
        weight: '800',
        halo: false,
      });
      this.drawHudText(ctx, hasRpm ? `${stats.maxRpm} RPM` : '--', bx + cw - 28, by + 150, {
        font: typ.numericFont,
        size: 42,
        scaleX: 0.96,
        color: hasRpm ? pal.primaryBright : pal.textDim,
        glow: hasRpm ? pal.primary : null,
        glowBlur: 10,
        align: 'right',
        weight: '700',
        glowStrength: gs,
      });
    }

    // Bottom 4-Column Telemetry Metric Cells
    const speedUnit = config.speedUnit || 'kph';
    const tempUnit = config.tempUnit || 'c';
    const outroWarnC = config.coolantWarnC ?? 98;
    const outroAlertC = Math.max(outroWarnC + 1, config.coolantAlertC ?? 105);
    const cells = [
      { label: hl.outroTopSpeed, val: fmtSpeedVal(stats.maxSpeedKph, speedUnit), unit: fmtSpeedUnit(speedUnit), col: pal.primaryBright },
      { label: hl.outroMaxBrake, val: `-${stats.maxBrakeG.toFixed(2)}`, unit: 'G', col: pal.danger },
      { label: hl.outroMaxApex, val: `${stats.maxCornerG.toFixed(2)}`, unit: 'G', col: pal.accentYellow },
      {
        label: hl.outroPeakTemp,
        val: hasCoolant ? fmtTempVal(stats.maxCoolantC, tempUnit) : '--',
        unit: '',
        col: !hasCoolant
          ? pal.textDim
          : stats.maxCoolantC >= outroAlertC
            ? pal.danger
            : stats.maxCoolantC >= outroWarnC
              ? pal.magiWarn
              : pal.magiOk,
      },
    ];

    const cellY = by + 184;
    const cellH = 78;
    const cellGap = 12;
    const cellW = (cw - 48 - cellGap * 3) / 4;

    cells.forEach((c, idx) => {
      const cx0 = bx + 24 + idx * (cellW + cellGap);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(cx0, cellY, cellW, cellH);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(cx0, cellY, cellW, cellH);

      // Left color accent bar
      ctx.fillStyle = c.col;
      ctx.fillRect(cx0, cellY, 3, cellH);

      this.drawHudText(ctx, c.label, cx0 + 12, cellY + 21, {
        font: typ.kanjiFont,
        size: 12.5,
        scaleX: 0.86,
        color: pal.textDim,
        weight: '800',
        halo: false,
      });
      this.drawHudText(ctx, c.val, cx0 + 12, cellY + 62, {
        font: typ.numericFont,
        size: 38,
        scaleX: 0.96,
        color: c.col,
        glow: c.col,
        glowBlur: 8,
        weight: '700',
        halo: false,
        glowStrength: gs,
      });
      if (c.unit) {
        this.drawHudText(ctx, c.unit, cx0 + cellW - 10, cellY + 60, {
          font: typ.numericFont,
          size: 15,
          scaleX: 1,
          color: pal.textDim,
          align: 'right',
          weight: '700',
          halo: false,
        });
      }
      ctx.restore();
    });
  }
}
