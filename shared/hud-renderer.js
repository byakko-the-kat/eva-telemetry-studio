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
    kanjiFont: '"FOT-Matisse Pro", "FOT-マティス Pro", "Songti TC", "Hiragino Mincho ProN", "Yu Mincho", "Microsoft JhengHei", "Microsoft YaHei", serif',
    numericFont: '"DIN Condensed", "Barlow Condensed", "Bahnschrift", "DIN Alternate", sans-serif',
    monoFont: '"DIN Alternate", "Barlow Condensed", "SF Mono", "Menlo", "Consolas", monospace',
    gearFont: null,
    labelFont: null,
    kanjiScaleX: 0.85,
  },
  chrome: {
    backdrop: 'none',
    showNervMark: true,
    showReticle: true,
    showSync: true,
    combatFx: true,
    glowStrength: 1.0,
    floatingScrim: true,
    depthGhostAlpha: 0.14,
    rpmBarStyle: 'segments',
    gearStyle: 'halo-box',
    magiShape: 'octagon',
    reticleStyle: 'arcs',
    scanlineAlpha: 0,
    plateTheme: 'dark',
    hazardColors: null,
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
    emergencyKicker: null,
    magiNodes: null,
  },
};

const resolvedThemeCache = new WeakMap();

function sanitizeFontStack(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/,+\s*$/, '').trim();
  if (!cleaned) return fallback;
  if (!/\b(serif|sans-serif|monospace)\s*$/i.test(cleaned)) {
    const generic = /\bmonospace\b/i.test(fallback)
      ? 'monospace'
      : /\bserif\b/i.test(fallback) && !/\bsans-serif\b/i.test(fallback)
        ? 'serif'
        : 'sans-serif';
    return `${cleaned}, ${generic}`;
  }
  return cleaned;
}

export function resolveTheme(themeObj) {
  if (!themeObj) return BASE_THEME;
  const cached = resolvedThemeCache.get(themeObj);
  if (cached) return cached;
  const rawTyp = { ...BASE_THEME.typography, ...(themeObj.typography || {}) };
  const resolved = {
    ...BASE_THEME,
    ...themeObj,
    palette: { ...BASE_THEME.palette, ...(themeObj.palette || {}) },
    typography: {
      ...rawTyp,
      kanjiFont: sanitizeFontStack(rawTyp.kanjiFont, BASE_THEME.typography.kanjiFont),
      numericFont: sanitizeFontStack(rawTyp.numericFont, BASE_THEME.typography.numericFont),
      monoFont: sanitizeFontStack(rawTyp.monoFont, BASE_THEME.typography.monoFont),
      gearFont: rawTyp.gearFont ? sanitizeFontStack(rawTyp.gearFont, BASE_THEME.typography.numericFont) : null,
      labelFont: rawTyp.labelFont ? sanitizeFontStack(rawTyp.labelFont, BASE_THEME.typography.numericFont) : null,
    },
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
    oilTemp: '機油溫度',
    boost: '渦輪壓力',
    intake: '進氣溫度',
    load: '引擎負載',
    oilPress: '機油壓力',
    transTemp: '變速箱溫',
    brakePress: '煞車油壓',
    steer: '方向盤角',
    afr: '空燃比',
    egt: '排氣溫度',
    voltage: '電瓶電壓',
    combinedG: '綜合G值',
    altitude: '海拔高度',
    speedPeak: '最高速度',
    ok: '承認',
    warn: '警戒',
    high: '偏高',
    overheat: '過熱',
    tooHigh: '過高',
    highLoad: '高載',
    highBoost: '高壓',
    lowPress: '偏低',
    gpsLive: '正常',
    noObd: '無數據',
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
    oilEmergSub: '機油溫度異常 OIL OVERHEAT',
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
    oilTemp: 'オイル温度',
    boost: 'ブースト圧',
    intake: '吸気温度',
    load: 'エンジン負荷',
    oilPress: 'オイル圧',
    transTemp: 'ミッション温',
    brakePress: 'ブレーキ圧',
    steer: '操舵角',
    afr: '空燃比 AFR',
    egt: '排気温度',
    voltage: 'バッテリー',
    combinedG: '合成G値',
    altitude: '標高 ALT',
    speedPeak: '最高速度',
    ok: '承認',
    warn: '警戒',
    high: '高め',
    overheat: '過熱',
    tooHigh: '異常',
    highLoad: '高負荷',
    highBoost: '高圧',
    lowPress: '低下',
    gpsLive: '正常',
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
    oilEmergSub: 'オイル温度異常 OIL OVERHEAT',
    outroTitle: '作戦結果報告 // MAGI SESSION REPORT',
    outroClip: 'CLIP SUMMARY // 記録抜粋',
    outroPeakRpm: 'PEAK RPM // 最高回転数',
    outroTopSpeed: '最高速度 TOP SPEED',
    outroMaxBrake: '最大制動 MAX BRAKE',
    outroMaxApex: '最大横G MAX APEX',
    outroPeakTemp: '最高水温 PEAK TEMP',
  },
};

export const MAGI_CHANNEL_PRIORITY = [
  'coolantC',
  'oilTempC',
  'boostBar',
  'intakeC',
  'engineLoad',
  'oilPressBar',
  'transTempC',
  'brakePressBar',
  'egtC',
  'afr',
  'voltageV',
  'steerDeg',
  'combinedG',
  'altitudeM',
  'speedPeak',
];

export const MAGI_GPS_CHANNELS = new Set(['combinedG', 'altitudeM', 'speedPeak']);

/**
 * Resolve the 3 active MAGI channel IDs for a session.
 * Each slot may be 'auto' (smart priority from available channels without duplicates) or an explicit channel ID.
 */
export function resolveMagiSlots(availableChannels = [], requestedSlots = null) {
  const availSet = new Set(Array.isArray(availableChannels) ? availableChannels : []);
  availSet.add('combinedG');
  availSet.add('altitudeM');
  availSet.add('speedPeak');

  const req = Array.isArray(requestedSlots) ? requestedSlots : ['auto', 'auto', 'auto'];
  const out = [null, null, null];
  const used = new Set();

  // First pass: lock explicit user selections
  for (let i = 0; i < 3; i++) {
    const ch = req[i];
    if (ch && ch !== 'auto' && MAGI_CHANNEL_PRIORITY.includes(ch)) {
      out[i] = ch;
      used.add(ch);
    }
  }

  // Second pass: fill 'auto' slots with the highest-value live channels available in this file
  for (let i = 0; i < 3; i++) {
    if (out[i]) continue;
    let pick = null;
    for (const cand of MAGI_CHANNEL_PRIORITY) {
      if (used.has(cand)) continue;
      if (availSet.has(cand)) {
        pick = cand;
        break;
      }
    }
    out[i] = pick || MAGI_CHANNEL_PRIORITY[i];
    used.add(out[i]);
  }
  return out;
}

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

function fmtPressureVal(bar, pressureUnit, { signed = false, decimalsBar = 1, decimalsPsi = 0 } = {}) {
  const b = Number(bar) || 0;
  if (pressureUnit === 'psi') {
    const p = b * 14.5038;
    const sign = signed && p >= 0 ? '+' : '';
    return `${sign}${p.toFixed(decimalsPsi)}psi`;
  }
  const sign = signed && b >= 0 ? '+' : '';
  return `${sign}${b.toFixed(decimalsBar)}bar`;
}

function fmtAltVal(meters, speedUnit) {
  const m = Number(meters) || 0;
  if (speedUnit === 'mph') return `${Math.round(m * 3.28084)}ft`;
  return `${Math.round(m)}m`;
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
    this.vThrottleAuraCache = new Map();
    this.speedWidthCache = new Map();
    this.brakeVignetteCanvas = null;
    this.vBrakeEdgeCanvas = null;
    // Axis-aligned 1:1 panel scratch canvases: keeps 100% of CJK/numeric text & 7-seg digits
    // on Skia & Browser fast glyph-cache paths, then blits only 2-3 rotated/scaled layers!
    this.panelLayers = {
      magi: { canvas: null, ctx: null, cacheKey: null },
      map: { canvas: null, ctx: null },
      telemetry: { canvas: null, ctx: null },
      vTop: { canvas: null, ctx: null },
      vBot: { canvas: null, ctx: null },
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
      const cx = (this._stageW || 1920) * 0.5;
      const cy = (this._stageH || 1080) * 0.5;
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

    if (backdropMode !== 'glass') {
      ctx.save();
      ctx.clip();
      const hexPat = this.getHexPattern(ctx, theme.palette.hexStroke);
      if (hexPat) {
        ctx.fillStyle = hexPat;
        ctx.fillRect(x, y, w, h);
      }
      ctx.restore();
    }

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
      ctx.lineWidth = size <= 18 ? Math.max(1.1, size * 0.070) : Math.max(2.0, size * 0.082);
      ctx.strokeStyle = typeof halo === 'string' ? halo : 'rgba(0, 4, 10, 0.86)';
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
      ctx.shadowBlur = (size <= 17 ? Math.min(glowBlur, 4) : glowBlur) * glowStrength;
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
   * NEW RECORD (PB) 3D SPATIAL OPTICAL LASER CELEBRATION —
   * Emits directly from the Lap Timer module with 3D Z-axis frustum light-sheets,
   * expanding perspective chamfered laser frames, and tapered canopy rays (LHD/RHD + 16:9/9:16 safe!).
   */
  renderNewRecordCelebrationFx(ctx, frame, theme, hold, motion, pDepth, isVertical = false, config = null) {
    if (!hold || !hold.isNewBest) return;
    if (config && config.showMap === false) return;
    const age = hold.ageSec;
    if (age < 0 || age >= 3.95) return;

    const W = isVertical ? 1080 : 1920;
    const gs = theme.chrome.glowStrength ?? 1.0;

    // Single source of truth: read exact Lap Timer 7-segment bounding box & inward shoot direction
    // from the same geometry resolvers used to render the Lap Timer itself (0px drift across ALL themes & layouts!).
    let boxX, boxY, boxW, boxH, emitDir;
    if (isVertical) {
      const vLay = this.getVerticalTopLayout(theme, config);
      if (!vLay.timerBoxRect) return;
      ({ x: boxX, y: boxY, w: boxW, h: boxH } = vLay.timerBoxRect);
      emitDir = vLay.emitDir;
    } else {
      const hLay = this.getMapTimingLayout16x9(config);
      ({ x: boxX, y: boxY, w: boxW, h: boxH } = hLay.timerBoxRect);
      emitDir = hLay.emitDir;
    }

    const ox = boxX + boxW * 0.5;
    const oy = boxY + boxH * 0.5;

    this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
      // 1. TWO 3D Z-AXIS EXPANDING HOLOGRAPHIC LASER WAVES (Pass 1: 0.00..1.50s, Echo Pass 2: 1.45..2.65s)
      const waves = [
        { start: 0.0, dur: 1.5, strength: 1.0 },
        { start: 1.45, dur: 1.2, strength: 0.65 },
      ];

      for (const wv of waves) {
        if (age < wv.start || age >= wv.start + wv.dur) continue;
        const p = (age - wv.start) / wv.dur;
        const ease = 1 - Math.pow(1 - p, 2.6);
        const env = Math.sin(Math.min(1, p * 1.15) * Math.PI) * (1 - p * 0.35) * wv.strength;
        if (env <= 0.01) continue;

        // Perspective projection: gentle 3D Z-pop toward the driver's visor without flying off the screen edge!
        const cxScreen = W * 0.5;
        const cyScreen = isVertical ? 960 : 540;
        const shiftFactorX = isVertical ? 0.08 : 0.045;
        const perspShiftX = (ox - cxScreen) * ease * shiftFactorX + motion.dx * 0.25 * ease;
        const perspShiftY = (oy - cyScreen) * ease * 0.08 + ease * 18 + motion.dy * 0.25 * ease;

        // Draw 2 nested 3D Z-planes (front primary laser ring + trailing ghost plane)
        const rings = [
          { prog: ease, alpha: env * 0.94, lw: 2.8, fillA: 0.08 },
          { prog: Math.max(0, ease - 0.18), alpha: env * 0.44, lw: 1.5, fillA: 0.03 },
        ];

        for (const rg of rings) {
          if (rg.prog <= 0.01) continue;
          const scX = 1 + rg.prog * (isVertical ? 0.44 : 0.42);
          const scY = 1 + rg.prog * 0.85;
          const shiftX = perspShiftX * (rg.prog / Math.max(0.01, ease));
          const shiftY = perspShiftY * (rg.prog / Math.max(0.01, ease));
          const rw = boxW * scX;
          const rh = boxH * scY;
          const rx = Math.max(16, Math.min(W - rw - 16, ox + shiftX - rw * 0.5));
          const ry = oy + shiftY - rh * 0.5;
          // Subtle 3D trapezoidal perspective tilt (outer edge stretches taller toward viewer)
          const outerTilt = rg.prog * 14;
          const innerTilt = rg.prog * 4;
          const leftTilt = emitDir < 0 ? innerTilt : outerTilt;
          const rightTilt = emitDir < 0 ? outerTilt : innerTilt;

          const pTL = { x: rx, y: ry - leftTilt };
          const pTR = { x: rx + rw, y: ry - rightTilt };
          const pBR = { x: rx + rw, y: ry + rh + rightTilt };
          const pBL = { x: rx, y: ry + rh + leftTilt };

          const bTL = { x: boxX, y: boxY };
          const bTR = { x: boxX + boxW, y: boxY };
          const bBR = { x: boxX + boxW, y: boxY + boxH };
          const bBL = { x: boxX, y: boxY + boxH };

          ctx.save();
          // 3D Volumetric Frustum Light-Sheets connecting the Timer box corners to the projected Z-frame!
          if (rg.fillA > 0.05) {
            const frustumFaces = [
              [bTL, bTR, pTR, pTL],
              [bBL, bBR, pBR, pBL],
              [bTL, bBL, pBL, pTL],
              [bTR, bBR, pBR, pTR],
            ];
            ctx.globalAlpha = rg.alpha * rg.fillA;
            ctx.fillStyle = '#C85CFF';
            for (const f of frustumFaces) {
              ctx.beginPath();
              ctx.moveTo(f[0].x, f[0].y);
              ctx.lineTo(f[1].x, f[1].y);
              ctx.lineTo(f[2].x, f[2].y);
              ctx.lineTo(f[3].x, f[3].y);
              ctx.closePath();
              ctx.fill();
            }

            // 4 glowing 3D perspective projection rays connecting timer corners -> floating Z-frame corners
            ctx.globalAlpha = rg.alpha * 0.65;
            ctx.strokeStyle = '#E7AFFF';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(bTL.x, bTL.y); ctx.lineTo(pTL.x, pTL.y);
            ctx.moveTo(bTR.x, bTR.y); ctx.lineTo(pTR.x, pTR.y);
            ctx.moveTo(bBR.x, bBR.y); ctx.lineTo(pBR.x, pBR.y);
            ctx.moveTo(bBL.x, bBL.y); ctx.lineTo(pBL.x, pBL.y);
            ctx.stroke();
          }

          // Floating 3D Perspective Laser Frame Outline
          ctx.globalAlpha = rg.alpha;
          ctx.strokeStyle = '#D87CFF';
          ctx.shadowColor = '#C85CFF';
          ctx.shadowBlur = 18 * gs;
          ctx.lineWidth = rg.lw;
          ctx.beginPath();
          ctx.moveTo(pTL.x, pTL.y);
          ctx.lineTo(pTR.x, pTR.y);
          ctx.lineTo(pBR.x, pBR.y);
          ctx.lineTo(pBL.x, pBL.y);
          ctx.closePath();
          ctx.stroke();

          // White-hot optical corner nodes on the 3D floating frame
          if (rg.lw > 2) {
            ctx.fillStyle = '#FFFFFF';
            for (const pt of [pTL, pTR, pBR, pBL]) {
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }

        // 2. EDGE-EMITTED OPTICAL LASER BEAMS (launch strictly from the timer's outer edge — NEVER cross over the digits!)
        const edgeX = emitDir < 0 ? boxX : boxX + boxW;
        const farEdgeX = emitDir < 0 ? boxX + boxW : boxX;
        const mainLen = (isVertical ? 540 : 1080) * Math.min(1, ease * 1.18);
        const sideLen = (isVertical ? 90 : 180) * Math.min(1, ease * 1.25);
        const mainEndX = edgeX + emitDir * mainLen;
        const sideEndX = farEdgeX - emitDir * sideLen;
        const mainEndY = oy + ease * (isVertical ? 36 : 52);
        const sideEndY = oy - ease * 10;

        ctx.save();
        ctx.globalAlpha = env * 0.92;

        // Tapered translucent purple plasma cone shooting outward from the timer's leading edge
        const beamGrad = ctx.createLinearGradient(edgeX, oy, mainEndX, mainEndY);
        beamGrad.addColorStop(0, 'rgba(255, 240, 255, 0.78)');
        beamGrad.addColorStop(0.18, 'rgba(216, 124, 255, 0.56)');
        beamGrad.addColorStop(0.62, 'rgba(186, 85, 255, 0.20)');
        beamGrad.addColorStop(1, 'rgba(186, 85, 255, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(edgeX, oy - 3.5);
        ctx.lineTo(mainEndX, mainEndY - 20 * ease);
        ctx.lineTo(mainEndX, mainEndY + 20 * ease);
        ctx.lineTo(edgeX, oy + 3.5);
        ctx.closePath();
        ctx.fill();

        // Razor-sharp core laser ray from the leading edge outward (digits stay 100% unobstructed!)
        const coreGrad = ctx.createLinearGradient(edgeX, oy, mainEndX, mainEndY);
        coreGrad.addColorStop(0, '#FFFFFF');
        coreGrad.addColorStop(0.22, '#E7AFFF');
        coreGrad.addColorStop(0.72, '#D87CFF');
        coreGrad.addColorStop(1, 'rgba(216, 124, 255, 0)');
        ctx.strokeStyle = coreGrad;
        ctx.shadowColor = '#D46CFF';
        ctx.shadowBlur = 16 * gs;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(edgeX, oy);
        ctx.lineTo(mainEndX, mainEndY);
        ctx.stroke();

        // Subtle counter-beam exiting the far outer edge (also outside the digits!)
        const backGrad = ctx.createLinearGradient(farEdgeX, oy, sideEndX, sideEndY);
        backGrad.addColorStop(0, 'rgba(235, 195, 255, 0.75)');
        backGrad.addColorStop(1, 'rgba(216, 124, 255, 0)');
        ctx.strokeStyle = backGrad;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(farEdgeX, oy);
        ctx.lineTo(sideEndX, sideEndY);
        ctx.stroke();

        // Two diagonal 3D perspective wing rays radiating from the leading edge's top & bottom corners
        const diagRays = [
          { sx: edgeX, sy: boxY, ex: edgeX + emitDir * mainLen * 0.56, ey: boxY - 88 * ease },
          { sx: edgeX, sy: boxY + boxH, ex: edgeX + emitDir * mainLen * 0.62, ey: boxY + boxH + 155 * ease },
        ];
        ctx.lineWidth = 1.8;
        ctx.shadowBlur = 12 * gs;
        for (const r of diagRays) {
          const rg2 = ctx.createLinearGradient(r.sx, r.sy, r.ex, r.ey);
          rg2.addColorStop(0, 'rgba(246, 212, 255, 0.72)');
          rg2.addColorStop(0.55, 'rgba(216, 124, 255, 0.28)');
          rg2.addColorStop(1, 'rgba(216, 124, 255, 0)');
          ctx.strokeStyle = rg2;
          ctx.beginPath();
          ctx.moveTo(r.sx, r.sy);
          ctx.lineTo(r.ex, r.ey);
          ctx.stroke();
        }

        // Soft radial optical anamorphic flare pinned cleanly on the leading edge (never covering a digit!)
        const flareR = 24 + (1 - ease) * 28;
        const flareGrad = ctx.createRadialGradient(edgeX, oy, 0, edgeX, oy, flareR);
        flareGrad.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
        flareGrad.addColorStop(0.28, 'rgba(235, 185, 255, 0.50)');
        flareGrad.addColorStop(0.65, 'rgba(200, 92, 255, 0.14)');
        flareGrad.addColorStop(1, 'rgba(200, 92, 255, 0)');
        ctx.shadowBlur = 0;
        ctx.fillStyle = flareGrad;
        ctx.beginPath();
        ctx.arc(edgeX, oy, flareR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });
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
    const style = theme.chrome.reticleStyle || 'arcs';
    if (style === 'none') return;
    ctx.save();
    ctx.globalAlpha = opacity * 0.76;
    const strokeCol = brkIntensity > 0.35 ? theme.palette.danger : theme.palette.reticle;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = brkIntensity > 0.35 ? 2.2 : 1.6;

    const pitchOff = Math.max(-44, Math.min(44, -frame.gLon * 36));
    ctx.beginPath();
    if (style === 'crosshair') {
      // Authentic Khara/Anno orthographic tactical edge rulers + corner crosshairs!
      ctx.moveTo(64, 340);
      ctx.lineTo(64, 740);
      ctx.moveTo(1856, 340);
      ctx.lineTo(1856, 740);
      for (let i = -4; i <= 4; i++) {
        const ty = 540 + i * 36 + pitchOff;
        const tickW = i === 0 ? 22 : i % 2 === 0 ? 12 : 6;
        ctx.moveTo(64, ty);
        ctx.lineTo(64 + tickW, ty);
        ctx.moveTo(1856, ty);
        ctx.lineTo(1856 - tickW, ty);
      }
      // Subtle center-screen peripheral crosshair pips (wide open road center)
      for (const [cx, cy] of [[112, 540], [1808, 540]]) {
        ctx.moveTo(cx - 10, cy);
        ctx.lineTo(cx + 10, cy);
        ctx.moveTo(cx, cy - 10);
        ctx.lineTo(cx, cy + 10);
      }
      ctx.moveTo(820, 34);
      ctx.lineTo(1100, 34);
    } else {
      const r = 336;
      const a1 = Math.PI * 0.83;
      const a2 = -Math.PI * 0.17;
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
    }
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
    if (config?.aspectRatio === '9:16') {
      return this.renderVertical(ctx, frame, track, config, themeObj);
    }
    const W = 1920;
    const H = 1080;
    this._stageW = W;
    this._stageH = H;
    const theme = resolveTheme(themeObj);
    const baseOpacity = config.opacity ?? 0.95;
    const backdropMode = config.backdrop ?? theme.chrome.backdrop ?? 'none';

    ctx.save();
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.scale(ctx.canvas.width / W, ctx.canvas.height / H);

    // Pre-scale around screen center when concave helmet-visor projection or custom HUD scale is active!
    const visor = computeVisorParams(
      config.visorCurveEnabled !== false,
      config.visorCurve ?? 75,
      config.visorCAEnabled !== false,
      config.visorCA ?? 100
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

    if (
      typeof config?.previewPbAgeSec === 'number' &&
      config.previewPbAgeSec >= 0 &&
      config.previewPbAgeSec < 3.95
    ) {
      frame = {
        ...frame,
        hasDelta: true,
        deltaSec: frame.hasDelta && Number.isFinite(frame.deltaSec) ? Math.min(-0.12, frame.deltaSec) : -1.22,
        lapHold: {
          lapNumber: Math.max(1, frame.lapNumber || 1),
          durationSec: frame.bestLapSec || frame.lapTimeSec || 80.245,
          prevBestSec: null,
          isNewBest: true,
          ageSec: config.previewPbAgeSec,
        },
      };
    }

    // Optional 1.25s Entry-Plug Boot-In staggered alpha ramps (active at start of clips!)
    const bootEnabled = config.bootIntro !== false;
    const bootT = bootEnabled && frame.clipElapsedSec !== null ? frame.clipElapsedSec : 99;
    const outroEnv = 0;
    const hudDim = 1 - outroEnv * 0.55;
    const alphaReticle = baseOpacity * hudDim * clamp01(bootT / 0.35);
    const alphaMid = baseOpacity * hudDim * clamp01((bootT - 0.18) / 0.42);
    const alphaNear = baseOpacity * hudDim * clamp01((bootT - 0.42) / 0.45);

    const motion = this.computeCockpitMotion(frame, theme, config);
    const pDepth = theme.motion.parallax;

    const redlineRpm = config.redlineRpm ?? 6350;
    const coolantWarnC = config.coolantWarnC ?? 98;
    const coolantAlertC = Math.max(coolantWarnC + 1, config.coolantAlertC ?? 105);
    const oilWarnC = config.oilWarnC ?? 118;
    const oilAlertC = Math.max(oilWarnC + 1, config.oilAlertC ?? 128);

    const ch = frame.channels || {};
    const hasCoolant = ch.hasCoolant !== false && Number.isFinite(frame.coolantC);
    const hasOilTemp = Boolean(ch.hasOilTemp) && Number.isFinite(frame.oilTempC);
    const hasRpm = ch.hasRpm !== false;
    const isOverRev = hasRpm && frame.rpm >= redlineRpm;
    const isFullThrottle = (ch.hasThrottle !== false) && frame.throttlePct >= 88;
    const isHardBraking = frame.brakePct >= 35 || frame.gLon <= -0.52;
    const emergencyInfo = this.computeEmergencyState(frame, coolantAlertC, oilAlertC, config);
    const emergencyEnv = emergencyInfo.envelope;
    const isPreviewEmergency =
      !emergencyInfo.isRealHot &&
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

    // Parallax-coupled Combat & Apex FX with smooth boot-in + fade-in/out & crossfading (ZERO static UI!)
    const bootFxFade16 = clamp01((bootT - 0.35) / 0.55);
    const thrEff16 = thrIntensity * bootFxFade16;
    const apexEff16 = apexIntensity * bootFxFade16;
    const brkEff16 = brkIntensity * bootFxFade16;
    if (thrEff16 > 0.01) {
      this.renderFullThrottleFx(ctx, frame, theme, thrEff16, motion, pDepth);
    }
    if (apexEff16 > 0.01) {
      this.renderCorneringApexFx(ctx, frame, theme, apexEff16, motion, pDepth);
    }
    if (brkEff16 > 0.01) {
      this.renderHardBrakingFx(ctx, frame, theme, brkEff16, flashOn, motion, pDepth, hl);
    }
    const showLapHold16 = config.lapHoldFx !== false;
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

    const magiRect = this.getModuleRect16x9('magi', config);
    const mapRect = this.getModuleRect16x9('map', config);
    const leftPanel = magiRect.x <= mapRect.x ? magiRect : mapRect;
    const rightPanel = magiRect.x <= mapRect.x ? mapRect : magiRect;
    this._topGap = { leftEdge: leftPanel.x + leftPanel.w, rightEdge: rightPanel.x };

    // PLANE 1 (Mid Tactical Depth): Top MAGI + Top Thermal Map & 7-Seg Timing + Sectors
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
            oilWarnC,
            oilAlertC,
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
            emergencyInfo.alertTemp,
            flashOn,
            isPreviewEmergency,
            emergencyEnv,
            config.tempUnit || 'c',
            emergencyInfo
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

    // PLANE 3 (Closest Foreground Optical Depth): 3D PB Spatial Laser projecting IN FRONT of HUD panels toward viewer
    if (showLapHold16 && frame.lapHold && frame.lapHold.isNewBest && frame.lapHold.ageSec < 3.95) {
      this.renderNewRecordCelebrationFx(ctx, frame, theme, frame.lapHold, motion, pDepth, false, config);
    }

    // PB MAGI Outro Card (plays smoothly during final 3.2s of exported clips, or via UI preview toggle!)
    if (outroEnv > 0.005) {
      this.withParallaxLayer(ctx, motion, pDepth.mid * 0.55, () => {
        this.renderOutroCard(ctx, frame, track, theme, config, outroEnv, baseOpacity);
      });
    }

    ctx.restore();
  }

  /**
   * Single source of truth for 16:9 Tactical Map + Lap Timer geometry (shared by renderer & PB laser!).
   */
  getMapTimingLayout16x9(config) {
    const panel = this.getModuleRect16x9('map', config);
    const { x, y, w, h, pos } = panel;
    const mapRect = { x: x + 16, y: y + 52, w: 266, h: 212 };
    const tx = mapRect.x + mapRect.w + 20;
    const ty = mapRect.y + 2;
    const scrimX = tx - 14;
    const scrimY = ty - 2;
    const scrimRect = { x: scrimX, y: scrimY, w: x + w - 10 - scrimX, h: 222 };
    const timerBoxRect = { x: tx - 10, y: ty + 24, w: x + w - 12 - (tx - 10), h: 72 };
    const emitDir = pos === 'left' ? 1 : -1;
    return { panel, mapRect, tx, ty, scrimRect, timerBoxRect, emitDir };
  }

  /**
   * Single source of truth for 9:16 Vertical Top Deck geometry across all 4 layout archetypes
   * (`entry-plug`, `sniper-dual`, `monolith-editorial`, `motorsport-cluster`) — shared by
   * deck compositing, rendering, Emergency Banner positioning, and 3D PB Laser emission!
   */
  getVerticalTopLayout(theme, config) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const vLayout = theme?.chrome?.verticalLayout || 'entry-plug';
    const isPillar = theme?.chrome?.magiShape === 'pillar';
    const showMagi = config?.showMagi !== false;
    const showMap = config?.showMap !== false;

    const sidePad = Math.max(44, Math.round(64 + vt * 20 + m.sideX * 0.6));
    const x = sidePad;
    const w = 1080 - sidePad * 2;
    const y = Math.round(174 - vt * 6 + m.topY);
    const splitGap = 16;

    let vitalsRect = null;
    let mapRect = null;
    let timingRect = null;
    let curY = y + 74;

    if (vLayout === 'monolith-editorial' && isPillar) {
      // SEELE: 3 tall obsidian monolith pillars FIRST across top, then Map + Timing below!
      if (showMagi) {
        vitalsRect = { x, y: curY, w, h: 96, tallPillar: true };
        curY += 108;
      }
      if (showMap) {
        const mapW = Math.round(w * 0.40);
        const timW = w - mapW - splitGap;
        mapRect = { x, y: curY, w: mapW, h: 174 };
        timingRect = { x: x + mapW + splitGap, y: curY, w: timW, h: 174 };
        curY += 174;
      }
    } else if (vLayout === 'sniper-dual' || vLayout === 'motorsport-cluster') {
      // Timing LEFT + 3D Map RIGHT -> Compact Vitals Strip underneath!
      const timH = vLayout === 'motorsport-cluster' ? 196 : 204;
      if (showMap) {
        const timW = Math.round(w * 0.58);
        const mapW = w - timW - splitGap;
        timingRect = { x, y: curY, w: timW, h: timH };
        mapRect = { x: x + timW + splitGap, y: curY, w: mapW, h: timH };
        curY += timH + 12;
      }
      if (showMagi) {
        vitalsRect = { x, y: curY, w, h: 48, tallPillar: false };
        curY += 48;
      }
    } else {
      // entry-plug & wille-wunder: 3D Map LEFT + Hero Timing RIGHT -> Compact Vitals Strip underneath!
      const timH = 206;
      if (showMap) {
        const mapW = Math.round(w * 0.41);
        const timW = w - mapW - splitGap;
        mapRect = { x, y: curY, w: mapW, h: timH };
        timingRect = { x: x + mapW + splitGap, y: curY, w: timW, h: timH };
        curY += timH + 12;
      }
      if (showMagi) {
        vitalsRect = { x, y: curY, w, h: 48, tallPillar: false };
        curY += 48;
      }
    }

    const deckH = Math.max(88, curY - y + 8);
    let timerBoxRect = null;
    let emitDir = -1;
    if (timingRect) {
      const iw = timingRect.w - 28;
      const segDigitW = Math.min(28, Math.floor((iw - 62) / 9.2));
      const segDigitH = Math.round(segDigitW * 1.92);
      timerBoxRect = {
        x: timingRect.x + 8,
        y: timingRect.y + 22,
        w: timingRect.w - 16,
        h: Math.max(58, segDigitH + 16),
      };
      emitDir = timingRect.x + timingRect.w * 0.5 < 540 ? 1 : -1;
    }

    const emergencyY = y + deckH + 10;
    return {
      vLayout,
      isPillar,
      sidePad,
      x,
      y,
      w,
      deckH,
      vitalsRect,
      mapRect,
      timingRect,
      timerBoxRect,
      emitDir,
      emergencyY,
    };
  }

  getModuleRect16x9(which, config) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    if (which === 'magi') {
      const w = 602;
      const h = 248;
      const pos = config?.posMagi === 'right' ? 'right' : 'left';
      const x =
        pos === 'right'
          ? Math.round(1920 - w - (88 + vt * 66 + m.sideX))
          : Math.round(94 + vt * 54 + m.sideX);
      const y = Math.round(64 - vt * 8 + m.topY);
      return { x, y, w, h, pos };
    }
    if (which === 'map') {
      const w = 656;
      const h = 288;
      const pos = config?.posMap === 'left' ? 'left' : 'right';
      const x =
        pos === 'left'
          ? Math.round(94 + vt * 54 + m.sideX)
          : Math.round(1920 - w - (88 + vt * 66 + m.sideX));
      const y = Math.round(64 - vt * 8 + m.topY);
      return { x, y, w, h, pos };
    }
    const w = 808;
    const h = 342;
    const pos =
      config?.posTelemetry === 'left' || config?.posTelemetry === 'center'
        ? config.posTelemetry
        : 'right';
    const x =
      pos === 'left'
        ? Math.round(86 + vt * 86 + m.sideX)
        : pos === 'center'
          ? Math.round((1920 - w) / 2)
          : Math.round(1920 - w - (86 + vt * 86 + m.sideX));
    const y = Math.round(1080 - h - (98 - vt * 14) + m.botY);
    return { x, y, w, h, pos };
  }

  /**
   * Single-source-of-truth dynamic 3-slot MAGI sensor evaluator used by both 16:9 and 9:16 layouts.
   * Supports automatic smart channel selection (`['auto','auto','auto']`) + per-slot customization
   * + Metric/Imperial formatting + zero fake `0°C` fallbacks.
   */
  buildMagiNodes(frame, theme, config, st) {
    const pal = theme.palette;
    const hl = getHudLocale(config);
    const ch = frame.channels || {};
    const tempUnit = config.tempUnit || 'c';
    const speedUnit = config.speedUnit || 'kph';
    const pressureUnit = config.pressureUnit || (tempUnit === 'f' || speedUnit === 'mph' ? 'psi' : 'bar');

    const avail = Array.isArray(frame.availableChannels)
      ? frame.availableChannels
      : [
          ...(ch.hasCoolant !== false ? ['coolantC'] : []),
          ...(ch.hasOilTemp ? ['oilTempC'] : []),
          ...(ch.hasBoost ? ['boostBar'] : []),
          ...(ch.hasIntake !== false ? ['intakeC'] : []),
          ...(ch.hasEngineLoad !== false ? ['engineLoad'] : []),
          ...(ch.hasOilPress ? ['oilPressBar'] : []),
          ...(ch.hasTransTemp ? ['transTempC'] : []),
          ...(ch.hasBrakePress ? ['brakePressBar'] : []),
          ...(ch.hasSteer ? ['steerDeg'] : []),
          ...(ch.hasAfr ? ['afr'] : []),
          ...(ch.hasEgt ? ['egtC'] : []),
          ...(ch.hasVoltage ? ['voltageV'] : []),
          'combinedG',
          'altitudeM',
          'speedPeak',
        ];
    const slotKeys = resolveMagiSlots(avail, config.magiSlots);

    const customNodes = Array.isArray(theme.copy.magiNodes) && theme.copy.magiNodes.length >= 3
      ? theme.copy.magiNodes
      : ['MELCHIOR·1', 'BALTHASAR·2', 'CASPER·3'];

    const coolWarnC = st.coolantWarnC ?? (config.coolantWarnC ?? 98);
    const coolAlertC = Math.max(coolWarnC + 1, st.coolantAlertC ?? (config.coolantAlertC ?? 105));
    const oilWarnC = st.oilWarnC ?? (config.oilWarnC ?? 118);
    const oilAlertC = Math.max(oilWarnC + 1, st.oilAlertC ?? (config.oilAlertC ?? 128));

    const evalSlot = (slotKey, idx) => {
      const id = customNodes[idx];
      let label = hl.coolant;
      let val = '--';
      let state = 'ok';
      let customCol = null;
      let warnBlend = 0;
      let alertBlend = 0;
      let verdict = hl.ok;
      let hasData = false;
      let isGps = false;

      if (slotKey === 'coolantC') {
        label = hl.coolant;
        const ok = ch.hasCoolant !== false && Number.isFinite(frame.coolantC);
        hasData = ok;
        if (ok) {
          const v = frame.coolantC;
          val = fmtTempVal(v, tempUnit);
          state = v >= coolAlertC ? 'danger' : v >= coolWarnC ? 'warn' : 'ok';
          warnBlend = clamp01((v - (coolWarnC - 2.5)) / 3.0);
          alertBlend = clamp01((v - Math.max(coolWarnC + 0.5, coolAlertC - 2.5)) / 2.5);
          customCol = alertBlend > 0
            ? lerpHex(pal.magiWarn, pal.danger, alertBlend)
            : warnBlend > 0
              ? lerpHex(pal.magiOk, pal.magiWarn, warnBlend)
              : pal.magiOk;
          verdict = state === 'danger' ? hl.overheat : state === 'warn' ? hl.warn : hl.ok;
        }
      } else if (slotKey === 'oilTempC') {
        label = hl.oilTemp;
        const ok = Number.isFinite(frame.oilTempC);
        hasData = ok;
        if (ok) {
          const v = frame.oilTempC;
          val = fmtTempVal(v, tempUnit);
          state = v >= oilAlertC ? 'danger' : v >= oilWarnC ? 'warn' : 'ok';
          warnBlend = clamp01((v - (oilWarnC - 3.5)) / 4.0);
          alertBlend = clamp01((v - Math.max(oilWarnC + 1, oilAlertC - 3.5)) / 3.5);
          customCol = alertBlend > 0
            ? lerpHex(pal.magiWarn, pal.danger, alertBlend)
            : warnBlend > 0
              ? lerpHex(pal.magiOk, pal.magiWarn, warnBlend)
              : pal.magiOk;
          verdict = state === 'danger' ? hl.overheat : state === 'warn' ? hl.warn : hl.ok;
        }
      } else if (slotKey === 'boostBar') {
        label = hl.boost;
        const ok = Number.isFinite(frame.boostBar);
        hasData = ok;
        if (ok) {
          const v = frame.boostBar;
          val = fmtPressureVal(v, pressureUnit, { signed: true, decimalsBar: 2, decimalsPsi: 1 });
          state = v >= 2.3 ? 'danger' : v >= 1.85 ? 'warn' : 'ok';
          verdict = state === 'danger' ? hl.tooHigh : state === 'warn' ? hl.highBoost : hl.ok;
        }
      } else if (slotKey === 'intakeC') {
        label = hl.intake;
        const ok = ch.hasIntake !== false && Number.isFinite(frame.intakeC);
        hasData = ok;
        if (ok) {
          const v = frame.intakeC;
          val = fmtTempVal(v, tempUnit);
          state = v >= 55 ? 'danger' : v >= 46 ? 'warn' : 'ok';
          verdict = state === 'danger' ? hl.tooHigh : state === 'warn' ? hl.high : hl.ok;
        }
      } else if (slotKey === 'engineLoad') {
        label = hl.load;
        const ok = ch.hasEngineLoad !== false && Number.isFinite(frame.engineLoad);
        hasData = ok;
        if (ok) {
          const v = frame.engineLoad;
          val = `${Math.round(v)}%`;
          state = v >= 98 ? 'warn' : 'ok';
          verdict = state === 'warn' ? hl.highLoad : hl.ok;
        }
      } else if (slotKey === 'oilPressBar') {
        label = hl.oilPress;
        const ok = Number.isFinite(frame.oilPressBar);
        hasData = ok;
        if (ok) {
          const v = frame.oilPressBar;
          val = fmtPressureVal(v, pressureUnit, { signed: false, decimalsBar: 1, decimalsPsi: 0 });
          const lowWarn = frame.rpm > 3500 && v < 1.8;
          const lowDanger = frame.rpm > 3500 && v < 1.1;
          state = lowDanger ? 'danger' : lowWarn ? 'warn' : 'ok';
          verdict = state !== 'ok' ? hl.lowPress : hl.ok;
        }
      } else if (slotKey === 'transTempC') {
        label = hl.transTemp;
        const ok = Number.isFinite(frame.transTempC);
        hasData = ok;
        if (ok) {
          const v = frame.transTempC;
          val = fmtTempVal(v, tempUnit);
          state = v >= 130 ? 'danger' : v >= 115 ? 'warn' : 'ok';
          verdict = state === 'danger' ? hl.overheat : state === 'warn' ? hl.warn : hl.ok;
        }
      } else if (slotKey === 'brakePressBar') {
        label = hl.brakePress;
        const ok = Number.isFinite(frame.brakePressBar);
        hasData = ok;
        if (ok) {
          const v = frame.brakePressBar;
          val = fmtPressureVal(v, pressureUnit, { signed: false, decimalsBar: 0, decimalsPsi: 0 });
          state = v >= 60 ? 'warn' : 'ok';
          verdict = state === 'warn' ? hl.high : hl.ok;
        }
      } else if (slotKey === 'steerDeg') {
        label = hl.steer;
        const ok = Number.isFinite(frame.steerDeg);
        hasData = ok;
        if (ok) {
          const v = Math.round(frame.steerDeg);
          val = `${v > 0 ? '+' : ''}${v}°`;
          state = 'ok';
          verdict = hl.ok;
        }
      } else if (slotKey === 'afr') {
        label = hl.afr;
        const ok = Number.isFinite(frame.afr);
        hasData = ok;
        if (ok) {
          val = frame.afr.toFixed(1);
          state = frame.afr > 15.2 && frame.throttlePct > 70 ? 'warn' : 'ok';
          verdict = state === 'warn' ? hl.warn : hl.ok;
        }
      } else if (slotKey === 'egtC') {
        label = hl.egt;
        const ok = Number.isFinite(frame.egtC);
        hasData = ok;
        if (ok) {
          const v = frame.egtC;
          val = fmtTempVal(v, tempUnit);
          state = v >= 920 ? 'danger' : v >= 850 ? 'warn' : 'ok';
          verdict = state === 'danger' ? hl.overheat : state === 'warn' ? hl.high : hl.ok;
        }
      } else if (slotKey === 'voltageV') {
        label = hl.voltage;
        const ok = Number.isFinite(frame.voltageV);
        hasData = ok;
        if (ok) {
          const v = frame.voltageV;
          val = `${v.toFixed(1)}V`;
          state = v < 11.8 || v > 15.2 ? 'warn' : 'ok';
          verdict = state === 'warn' ? hl.warn : hl.ok;
        }
      } else if (slotKey === 'combinedG') {
        label = hl.combinedG;
        isGps = true;
        hasData = true;
        const g = Number.isFinite(frame.gTotal) ? frame.gTotal : Math.hypot(frame.gLon || 0, frame.gLat || 0);
        val = `${g.toFixed(2)}G`;
        state = g >= (frame.gripLimitG || 1.25) * 0.95 ? 'warn' : 'ok';
        verdict = state === 'warn' ? hl.high : hl.gpsLive;
      } else if (slotKey === 'altitudeM') {
        label = hl.altitude;
        isGps = true;
        hasData = true;
        val = fmtAltVal(frame.heightM ?? 0, speedUnit);
        state = 'ok';
        verdict = hl.gpsLive;
      } else if (slotKey === 'speedPeak') {
        label = hl.speedPeak;
        isGps = true;
        hasData = true;
        const pk = frame.lapPeakSpeedKph ?? frame.speedKph ?? 0;
        val = `${fmtSpeedVal(pk, speedUnit)}${speedUnit === 'mph' ? 'mph' : 'kph'}`;
        state = 'ok';
        verdict = hl.gpsLive;
      }

      if (!hasData) {
        val = '--';
        state = 'ok';
        customCol = pal.textDim;
        verdict = hl.noObd;
      }
      const col = customCol || (state === 'danger' ? pal.danger : state === 'warn' ? pal.magiWarn : pal.magiOk);
      return {
        slotKey,
        id,
        label,
        val,
        state,
        customCol: customCol || col,
        col,
        warnBlend,
        alertBlend,
        verdict,
        hasData,
        isGps,
        cacheToken: `${slotKey}:${val}:${state}:${Math.round(warnBlend * 10)}:${Math.round(alertBlend * 10)}`,
      };
    };

    return slotKeys.map((k, idx) => evalSlot(k, idx));
  }

  renderTopLeftMagiComposited(ctx, frame, theme, config, st) {
    const { x, y, w, h } = this.getModuleRect16x9('magi', config);
    const pad = 32;
    const layer = this.getPanelLayer('magi', w + pad * 2, h + pad * 2);

    const gqx = this._depthGhost?.enabled ? Math.round(this._depthGhost.x * 2) : 0;
    const gqy = this._depthGhost?.enabled ? Math.round(this._depthGhost.y * 2) : 0;
    const tempUnit = config.tempUnit || 'c';
    const speedUnit = config.speedUnit || 'kph';
    const pressureUnit = config.pressureUnit || (tempUnit === 'f' || speedUnit === 'mph' ? 'psi' : 'bar');
    const hudLang = config.hudLang || 'zh-Hant';
    const nodes = this.buildMagiNodes(frame, theme, config, st);
    const nodesKey = nodes.map((n) => n.cacheToken).join('|');
    const key = `${theme.id}|${theme.unitNumber}|${theme.defaultPilotLabel}|${theme.copy.magiHeader}|${theme.palette.primary}|${theme.palette.secondary}|${theme.palette.magiOk}|${theme.palette.magiWarn}|${theme.palette.danger}|${theme.typography.kanjiFont}|${theme.chrome.glowStrength}|${theme.chrome.showNervMark}|${st.backdropMode}|${config.unitNumber || ''}|${config.pilotLabel || ''}|${hudLang}|${tempUnit}|${speedUnit}|${pressureUnit}|${nodesKey}|${st.statusEn}|${st.statusZh}|${st.statusColor}|${st.coolantWarnC}|${st.coolantAlertC}|${st.oilWarnC ?? ''}|${st.oilAlertC ?? ''}|${gqx}|${gqy}`;

    if (layer.cacheKey !== key) {
      layer.cacheKey = key;
      const pctx = layer.ctx;
      pctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      pctx.save();
      pctx.translate(pad - x, pad - y);
      this.renderTopLeftMagi(pctx, frame, theme, config, { ...st, opacity: 1, _nodes: nodes });
      pctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.drawImage(layer.canvas, x - pad, y - pad);
    ctx.restore();
  }

  renderTopLeftMagi(ctx, frame, theme, config, st) {
    const { x, y, w, h } = this.getModuleRect16x9('magi', config);
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    this.drawZoneBackdrop(ctx, x, y, w, h, 18, theme, st.backdropMode, st.opacity);

    ctx.save();
    ctx.globalAlpha = st.opacity;

    const bx = x + 16;
    const by = y + 14;
    const isLightPlate = theme.chrome.plateTheme === 'light';
    const unitNum = (config.unitNumber || theme.unitNumber || '00').slice(0, 2).toUpperCase();
    const badgeFg = isLightPlate ? '#0A1638' : '#FFFFFF';
    ctx.save();
    ctx.fillStyle = pal.badgeBg;
    ctx.fillRect(bx, by, 66, 52);
    ctx.strokeStyle = pal.badgeBg === pal.primary ? 'rgba(255, 255, 255, 0.72)' : pal.primary;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, 66, 52);
    if (/^\d{2}$/.test(unitNum)) {
      this.drawSevenSegString(ctx, unitNum, bx + 9, by + 9, 19, 34, 3.8, 7, badgeFg, isLightPlate ? 'rgba(10,22,56,0.14)' : 'rgba(255,255,255,0.16)', pal.primary, isLightPlate ? 0 : gs);
    } else {
      this.drawHudText(ctx, unitNum, bx + 33, by + 37, {
        font: typ.numericFont,
        size: 34,
        scaleX: 1,
        color: badgeFg,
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

    const statusDisplayColor = isLightPlate && st.statusColor === pal.primary ? pal.secondary : st.statusColor;
    this.drawHudText(ctx, `SYSTEM STATUS: ${st.statusEn} // ${st.statusZh}`, bx + 80, by + 54, {
      font: typ.numericFont,
      size: 19,
      scaleX: 0.96,
      color: statusDisplayColor,
      glow: statusDisplayColor,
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

    const nodes = st._nodes || this.buildMagiNodes(frame, theme, config, st);

    const nodeW = 140;
    const nodeH = 118;
    const nodeY = y + 114;
    const gap = 12;
    const magiShape = theme.chrome.magiShape || 'octagon';
    const ghostAlpha = theme.chrome.depthGhostAlpha ?? 0.14;
    const scanA = theme.chrome.scanlineAlpha || 0;

    nodes.forEach((n, idx) => {
      const nx = x + 16 + idx * (nodeW + gap);
      const col =
        n.customCol ||
        (n.state === 'danger' ? pal.danger : n.state === 'warn' ? pal.magiWarn : pal.magiOk);
      const cut = 14;

      const traceNodePath = (ox = 0, oy = 0) => {
        ctx.beginPath();
        if (magiShape === 'pillar' || magiShape === 'card-clean') {
          ctx.rect(nx + ox, nodeY + oy, nodeW, nodeH);
        } else {
          ctx.moveTo(nx + ox + cut, nodeY + oy);
          ctx.lineTo(nx + ox + nodeW - cut, nodeY + oy);
          ctx.lineTo(nx + ox + nodeW, nodeY + oy + cut);
          ctx.lineTo(nx + ox + nodeW, nodeY + oy + nodeH - cut);
          ctx.lineTo(nx + ox + nodeW - cut, nodeY + oy + nodeH);
          ctx.lineTo(nx + ox + cut, nodeY + oy + nodeH);
          ctx.lineTo(nx + ox, nodeY + oy + nodeH - cut);
          ctx.lineTo(nx + ox, nodeY + oy + cut);
          ctx.closePath();
        }
      };

      ctx.save();
      // SPATIAL FX #5: Back-plane Z-depth hologram wireframe echo behind MAGI node
      if (this._depthGhost?.enabled && ghostAlpha > 0.01 && magiShape === 'octagon') {
        ctx.save();
        traceNodePath(this._depthGhost.x * 0.75, this._depthGhost.y * 0.75);
        ctx.globalAlpha = ghostAlpha * st.opacity;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();
      }

      traceNodePath();
      if (isLightPlate) {
        ctx.fillStyle =
          n.state === 'danger'
            ? 'rgba(255, 31, 58, 0.92)'
            : n.state === 'warn' || (n.warnBlend && n.warnBlend > 0.35)
              ? 'rgba(214, 255, 0, 0.92)'
              : pal.panelBg;
      } else if (magiShape === 'pillar') {
        ctx.fillStyle =
          n.state === 'danger'
            ? 'rgba(58, 6, 12, 0.92)'
            : pal.panelBg;
      } else {
        ctx.fillStyle =
          n.state === 'danger'
            ? 'rgba(72, 8, 14, 0.78)'
            : n.state === 'warn' || (n.warnBlend && n.warnBlend > 0.35)
              ? `rgba(255, 168, 28, ${(0.14 + 0.16 * (n.warnBlend ?? 1)).toFixed(3)})`
              : st.backdropMode === 'none'
                ? (theme.chrome.floatingScrim !== false ? 'rgba(3, 8, 16, 0.54)' : 'rgba(3, 8, 16, 0.26)')
                : 'rgba(62, 232, 150, 0.08)';
      }
      ctx.fill();

      // Optional subtle CRT/VFD scanlines clipped strictly inside node plate
      if (scanA > 0) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = `rgba(0, 0, 0, ${scanA})`;
        for (let sy = nodeY; sy < nodeY + nodeH; sy += 4) {
          ctx.fillRect(nx, sy, nodeW, 1.5);
        }
        ctx.restore();
      }

      if (magiShape === 'pillar') {
        // SEELE Monolith: crisp horizontal double bars top & bottom, no side chrome!
        ctx.fillStyle = n.state === 'danger' ? pal.danger : pal.secondary;
        ctx.fillRect(nx, nodeY, nodeW, 3);
        ctx.fillRect(nx, nodeY + nodeH - 3, nodeW, 3);
        ctx.fillStyle = col;
        ctx.fillRect(nx, nodeY + 6, nodeW, 1);
      } else if (magiShape === 'card-clean') {
        ctx.strokeStyle = isLightPlate ? pal.panelBorder : 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // Bold left racing telemetry stripe
        ctx.fillStyle = isLightPlate && n.state === 'danger' ? '#FFFFFF' : col;
        ctx.fillRect(nx, nodeY, 4.5, nodeH);
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = n.state === 'ok' ? 1.6 : 2.1;
        ctx.stroke();
      }

      const idCol = isLightPlate
        ? (n.state === 'danger' ? '#FFFFFF' : '#0A1638')
        : (n.state === 'danger' ? '#FFE6E8' : col);
      this.drawHudText(ctx, n.id, nx + nodeW / 2, nodeY + 22, {
        font: typ.labelFont || typ.numericFont,
        size: 15,
        scaleX: 0.96,
        color: idCol,
        align: 'center',
        halo: !isLightPlate,
        weight: '700',
        glowStrength: gs,
      });

      const valCol = isLightPlate
        ? (n.state === 'danger' ? '#FFFFFF' : '#0A1638')
        : '#FFFFFF';
      const verdCol = isLightPlate
        ? (n.state === 'danger' ? '#FFFFFF' : '#1248E8')
        : (n.state === 'danger' ? '#FFE6E8' : col);

      const hasLeftStripe = isLightPlate || magiShape === 'card-clean';
      const maxValW = nodeW - (hasLeftStripe ? 22 : 18);
      ctx.font = `700 42px ${typ.numericFont}`;
      const rawValW = ctx.measureText(n.val).width || 1;
      const valFit = rawValW > maxValW ? maxValW / rawValW : 1;
      const valSize = Math.max(24, Math.round(42 * Math.min(1, valFit * 1.06)));
      ctx.font = `700 ${valSize}px ${typ.numericFont}`;
      const valScaleX = Math.max(0.62, Math.min(0.96, maxValW / Math.max(1, ctx.measureText(n.val).width)));
      const valCenterX = nx + nodeW / 2 + (hasLeftStripe ? 2 : 0);

      this.drawHudText(ctx, n.val, valCenterX, nodeY + (valSize < 34 ? 62 : 65), {
        font: typ.numericFont,
        size: valSize,
        scaleX: valScaleX,
        color: valCol,
        glow: isLightPlate ? null : col,
        glowBlur: 10,
        align: 'center',
        halo: !isLightPlate,
        weight: '700',
        glowStrength: gs,
      });

      const subStr = `${n.label}・${n.verdict}`;
      const subFont = typ.labelFont || typ.kanjiFont;
      const baseSubScale = typ.labelFont ? 0.94 : 0.84;
      const maxSubW = nodeW - (hasLeftStripe ? 20 : 16);
      ctx.font = `800 15px ${subFont}`;
      const rawSubW = ctx.measureText(subStr).width || 1;
      const subScaleX = Math.max(0.48, Math.min(baseSubScale, maxSubW / rawSubW));
      const subCenterX = nx + nodeW / 2 + (hasLeftStripe ? 2 : 0);

      this.drawHudText(ctx, subStr, subCenterX, nodeY + 99, {
        font: subFont,
        size: 15,
        scaleX: subScaleX,
        color: verdCol,
        glow: isLightPlate ? null : col,
        glowBlur: 4,
        align: 'center',
        halo: !isLightPlate,
        weight: '800',
        glowStrength: gs,
      });
      ctx.restore();
    });

    const vx = x + 474;
    const hasAnyActiveData = nodes.some((n) => n.hasData);
    const allOk = nodes.every((n) => n.state === 'ok');
    const anyDanger = nodes.some((n) => n.state === 'danger');
    let vCol;
    let vTop;
    let vBot;
    let vEn;
    if (!hasAnyActiveData) {
      vCol = pal.textDim;
      vTop = hl.offlineTop;
      vBot = hl.offlineBot;
      vEn = 'NO DATA';
    } else if (anyDanger) {
      vCol = pal.danger;
      const custom = Array.isArray(theme.copy.verdictCaution) ? theme.copy.verdictCaution : null;
      vTop = custom ? custom[0] : hl.cautionTop;
      vBot = custom ? custom[1] : hl.cautionBot;
      vEn = custom && custom[2] ? custom[2] : 'CAUTION';
    } else if (!allOk) {
      vCol = pal.magiWarn;
      const custom = Array.isArray(theme.copy.verdictWarn) ? theme.copy.verdictWarn : null;
      vTop = custom ? custom[0] : hl.warnTop;
      vBot = custom ? custom[1] : hl.warnBot;
      vEn = custom && custom[2] ? custom[2] : 'WARNING';
    } else {
      vCol = pal.magiOk;
      const custom = Array.isArray(theme.copy.verdictOk) ? theme.copy.verdictOk : null;
      vTop = custom ? custom[0] : hl.unanimousTop;
      vBot = custom ? custom[1] : hl.unanimousBot;
      vEn = custom && custom[2] ? custom[2] : 'UNANIMOUS';
    }

    // Subtle theme-matched backing scrim/plate behind Verdict so red text never blurs on daylight frit!
    const vBoxX = vx + 2;
    const vBoxW = 108;
    ctx.save();
    if (isLightPlate) {
      ctx.fillStyle = anyDanger ? 'rgba(255, 31, 58, 0.92)' : (!allOk ? 'rgba(214, 255, 0, 0.92)' : pal.panelBg);
      ctx.fillRect(vBoxX, nodeY, vBoxW, nodeH);
      ctx.strokeStyle = pal.panelBorder;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(vBoxX, nodeY, vBoxW, nodeH);
    } else if (magiShape === 'pillar') {
      ctx.fillStyle = anyDanger ? 'rgba(58, 6, 12, 0.92)' : pal.panelBg;
      ctx.fillRect(vBoxX, nodeY, vBoxW, nodeH);
      ctx.fillStyle = anyDanger ? pal.danger : pal.secondary;
      ctx.fillRect(vBoxX, nodeY, vBoxW, 3);
      ctx.fillRect(vBoxX, nodeY + nodeH - 3, vBoxW, 3);
    } else if (magiShape === 'card-clean') {
      ctx.fillStyle = anyDanger ? 'rgba(68, 8, 14, 0.80)' : pal.panelBg;
      ctx.fillRect(vBoxX, nodeY, vBoxW, nodeH);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(vBoxX, nodeY, vBoxW, nodeH);
      ctx.fillStyle = vCol;
      ctx.fillRect(vBoxX, nodeY, 4, nodeH);
    } else if (st.backdropMode === 'none' && theme.chrome.floatingScrim !== false) {
      ctx.fillStyle = anyDanger ? 'rgba(56, 6, 12, 0.62)' : 'rgba(3, 8, 16, 0.44)';
      ctx.fillRect(vBoxX, nodeY + 2, vBoxW, nodeH - 4);
    }
    if (scanA > 0 && (magiShape === 'pillar' || magiShape === 'card-clean')) {
      ctx.fillStyle = `rgba(0, 0, 0, ${scanA})`;
      for (let sy = nodeY; sy < nodeY + nodeH; sy += 4) {
        ctx.fillRect(vBoxX, sy, vBoxW, 1.5);
      }
    }
    ctx.restore();

    const vIsLatin = /^[\x20-\x7E]+$/.test(vTop);
    const vFontSize = vIsLatin ? 25 : 34;
    const vTextCol = isLightPlate
      ? (anyDanger ? '#FFFFFF' : '#0A1638')
      : (anyDanger ? '#FFE6E8' : vCol);
    const vEnCol = isLightPlate
      ? (anyDanger ? '#FFFFFF' : (pal.textOnLight || '#1248E8'))
      : (anyDanger ? 'rgba(255, 226, 230, 0.88)' : pal.textDim);

    this.drawHudText(ctx, vTop, vx + 56, nodeY + (vIsLatin ? 42 : 44), {
      font: vIsLatin ? typ.numericFont : typ.kanjiFont,
      size: vFontSize,
      scaleX: vIsLatin ? 0.92 : 0.82,
      color: vTextCol,
      glow: hasAnyActiveData && !isLightPlate ? vCol : null,
      glowBlur: 8,
      align: 'center',
      halo: !isLightPlate,
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, vBot, vx + 56, nodeY + (vIsLatin ? 74 : 82), {
      font: vIsLatin ? typ.numericFont : typ.kanjiFont,
      size: vFontSize,
      scaleX: vIsLatin ? 0.92 : 0.82,
      color: vTextCol,
      glow: hasAnyActiveData && !isLightPlate ? vCol : null,
      glowBlur: 8,
      align: 'center',
      halo: !isLightPlate,
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, vEn, vx + 56, nodeY + 105, {
      font: typ.numericFont,
      size: 14,
      scaleX: 0.96,
      color: vEnCol,
      align: 'center',
      halo: !isLightPlate,
      weight: '700',
      glowStrength: gs,
    });

    ctx.restore();
  }

  /**
   * TOP-RIGHT: THERMAL SPEED CIRCUIT MAP + 4s COMET TRAIL + 7-SEG LAP HOLD/NEW BEST + S1/S2/S3 SECTORS
   */
  renderTopRightMapTimingComposited(ctx, frame, track, theme, config, backdropMode, opacity) {
    const { x, y, w, h } = this.getModuleRect16x9('map', config);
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
    const { x, y, w, h } = this.getModuleRect16x9('map', config);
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
    const mapTimingLay = this.getMapTimingLayout16x9(config);
    const { x: mapX, y: mapY, w: mapW, h: mapH } = mapTimingLay.mapRect;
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
    const { tx, ty } = mapTimingLay;
    const hold = showLapHold ? frame.lapHold : null;

    const hl = getHudLocale(config);
    let lapLabel =
      frame.lapNumber > 0 ? hl.currentLap(frame.lapNumber) : hl.outLap;
    let labelColor = pal.textDim;
    let timerLit = pal.primaryBright;
    let timerGlow = pal.primary;
    let lapStr = frame.lapNumber > 0 ? formatLapTime(frame.lapTimeSec) : '00:00.000';

    const isPbHold = Boolean(hold && hold.isNewBest);
    const pbFlashHigh = isPbHold && hold.ageSec < 2.4 ? Math.sin(hold.ageSec * Math.PI * 6.0) > -0.1 : true;
    const pbPulse = isPbHold ? 0.82 + 0.18 * Math.sin(hold.ageSec * 8.5) : 1;

    if (hold) {
      lapStr = formatLapTime(hold.durationSec);
      if (hold.isNewBest) {
        lapLabel = hl.newRecord(hold.lapNumber);
        labelColor = '#E7AFFF';
        timerLit = pbFlashHigh ? '#FFFFFF' : '#DDA0FF';
        timerGlow = '#D46CFF';
      } else {
        lapLabel = hl.lapFinished(hold.lapNumber);
        labelColor = pal.accentYellow;
        timerLit = '#FFF8D6';
        timerGlow = pal.accentYellow;
      }
    }

    // Adaptive daylight scrim behind Lap Timer + BEST + DELTA (turns F1-Purple PB mode on NEW RECORD!)
    // Always render the opaque light plate for light themes (e.g. WILLE) regardless of backdropMode so dark ink stays readable!
    const isLightTiming = theme.chrome.plateTheme === 'light';
    const timingDimCol = isLightTiming ? (pal.textOnLight || '#223E8A') : pal.textDim;
    const { x: scX, y: scY, w: scW, h: scH } = mapTimingLay.scrimRect;
    if (isLightTiming || (backdropMode === 'none' && (theme.chrome.floatingScrim !== false || isPbHold))) {
      ctx.save();
      if (isLightTiming) {
        ctx.fillStyle = isPbHold ? 'rgba(246, 236, 255, 0.94)' : pal.panelBg;
        ctx.fillRect(scX, scY, scW, scH);
        ctx.strokeStyle = isPbHold ? '#9D4EDD' : pal.panelBorder;
        ctx.lineWidth = isPbHold ? 2.2 : 1.6;
        ctx.strokeRect(scX, scY, scW, scH);
        ctx.fillStyle = isPbHold ? '#9D4EDD' : pal.primary;
        ctx.fillRect(scX, scY, scW, isPbHold ? 4 : 3);
      } else if (isPbHold) {
        const pbFadeOut = hold.ageSec > 3.45 ? clamp01((3.95 - hold.ageSec) / 0.5) : 1;
        const scGrad = ctx.createLinearGradient(scX, scY, scX, scY + scH);
        scGrad.addColorStop(0, `rgba(42, 12, 78, ${(0.76 * pbFadeOut).toFixed(3)})`);
        scGrad.addColorStop(0.75, `rgba(22, 8, 44, ${(0.62 * pbFadeOut).toFixed(3)})`);
        scGrad.addColorStop(1, `rgba(12, 5, 24, ${(0.28 * pbFadeOut).toFixed(3)})`);
        ctx.fillStyle = scGrad;
        ctx.fillRect(scX, scY, scW, scH);

        // Glowing F1-Purple top & bottom laser rails on the Timing Panel!
        const railGrad = ctx.createLinearGradient(scX, scY, scX + scW, scY);
        railGrad.addColorStop(0, 'rgba(216, 124, 255, 0.25)');
        railGrad.addColorStop(0.5, '#F5D6FF');
        railGrad.addColorStop(1, '#C85CFF');
        ctx.globalAlpha = pbFadeOut * pbPulse;
        ctx.strokeStyle = railGrad;
        ctx.shadowColor = '#D46CFF';
        ctx.shadowBlur = 14 * gs;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(scX, scY);
        ctx.lineTo(scX + scW, scY);
        ctx.moveTo(scX, scY + scH);
        ctx.lineTo(scX + scW, scY + scH);
        ctx.stroke();
      } else {
        const scGrad = ctx.createLinearGradient(scX, scY, scX, scY + scH);
        scGrad.addColorStop(0, 'rgba(3, 7, 15, 0.56)');
        scGrad.addColorStop(0.85, 'rgba(3, 7, 15, 0.44)');
        scGrad.addColorStop(1, 'rgba(3, 7, 15, 0.14)');
        ctx.fillStyle = scGrad;
        ctx.fillRect(scX, scY, scW, scH);
      }
      ctx.restore();
    }

    this.drawHudText(ctx, lapLabel, tx, ty + 18, {
      font: typ.labelFont || typ.kanjiFont,
      size: 17,
      scaleX: typ.labelFont ? 0.96 : 0.88,
      color: isLightTiming ? (isPbHold ? '#7B2CBF' : (hold ? '#B45309' : pal.primary)) : labelColor,
      glow: isLightTiming ? null : (hold ? timerGlow : null),
      glowBlur: isPbHold ? 11 : 8,
      weight: '900',
      halo: !isLightTiming,
      glowStrength: gs,
    });

    // SPATIAL FX #5: Subtle back-plane holographic Z-ghost behind 7-Segment Lap Timer
    const timerGhostA = theme.chrome.depthGhostAlpha ?? 0.14;
    if (this._depthGhost?.enabled && timerGhostA > 0.01 && !isLightTiming) {
      ctx.save();
      ctx.globalAlpha = timerGhostA * opacity;
      this.drawSevenSegString(
        ctx,
        lapStr,
        tx + this._depthGhost.x * 0.7,
        ty + 32 + this._depthGhost.y * 0.7,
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

    ctx.save();
    if (isPbHold && !pbFlashHigh) {
      ctx.globalAlpha = opacity * 0.52;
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
      isLightTiming ? (isPbHold ? (pbFlashHigh ? '#7B2CBF' : '#B57EDC') : '#0A1638') : timerLit,
      isLightTiming ? 'rgba(18, 72, 232, 0.10)' : (isPbHold ? 'rgba(216, 124, 255, 0.16)' : pal.unlitSeg),
      timerGlow,
      isLightTiming ? 0 : (isPbHold ? gs * (pbFlashHigh ? 1.45 : 0.8) : gs)
    );
    ctx.restore();

    // Diagonal Prism Laser Sweep + Corner Lock-On Brackets across timer during 4s Lap Hold!
    if (hold && hold.ageSec < 3.95) {
      const boxX = tx - 10;
      const boxY = ty + 24;
      const boxW = x + w - 12 - boxX;
      const boxH = 72;
      const sweepCol = hold.isNewBest ? '#D87CFF' : pal.accentYellow;
      const coreCol = hold.isNewBest ? '#E7AFFF' : '#FFF8D6';

      // Corner targeting brackets locking onto the frozen lap time
      const lockIn = clamp01(hold.ageSec / 0.28);
      const lockOut = hold.ageSec > 3.45 ? clamp01((3.95 - hold.ageSec) / 0.5) : 1;
      const bAlpha = lockIn * lockOut * (isPbHold ? (pbFlashHigh ? 0.98 : 0.58) : 0.88);
      const spread = (1 - lockIn) * 18;
      if (bAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = bAlpha;
        ctx.strokeStyle = isLightTiming && hold.isNewBest ? '#7B2CBF' : coreCol;
        ctx.shadowColor = sweepCol;
        ctx.shadowBlur = isLightTiming ? 0 : 10 * gs;
        ctx.lineWidth = 2.6;
        const bl = 15;
        ctx.beginPath();
        ctx.moveTo(boxX - spread, boxY + bl);
        ctx.lineTo(boxX - spread, boxY - spread);
        ctx.lineTo(boxX - spread + bl, boxY - spread);
        ctx.moveTo(boxX + boxW + spread - bl, boxY - spread);
        ctx.lineTo(boxX + boxW + spread, boxY - spread);
        ctx.lineTo(boxX + boxW + spread, boxY + bl);
        ctx.moveTo(boxX - spread, boxY + boxH - bl);
        ctx.lineTo(boxX - spread, boxY + boxH + spread);
        ctx.lineTo(boxX - spread + bl, boxY + boxH + spread);
        ctx.moveTo(boxX + boxW + spread - bl, boxY + boxH + spread);
        ctx.lineTo(boxX + boxW + spread, boxY + boxH + spread);
        ctx.lineTo(boxX + boxW + spread, boxY + boxH - bl);
        ctx.stroke();
        ctx.restore();
      }

      // Two crisp diagonal prism laser wipes (0.0..0.95s and 1.55..2.45s for NEW BEST!)
      const passes = hold.isNewBest
        ? [
            { s: 0.0, d: 0.95 },
            { s: 1.55, d: 0.9 },
          ]
        : [{ s: 0.0, d: 0.85 }];
      for (const pass of passes) {
        if (hold.ageSec >= pass.s && hold.ageSec < pass.s + pass.d) {
          const sp = (hold.ageSec - pass.s) / pass.d;
          const beamX = boxX + sp * boxW;
          const fade = Math.sin(sp * Math.PI);
          ctx.save();
          ctx.beginPath();
          ctx.rect(boxX, boxY - 4, boxW, boxH + 8);
          ctx.clip();
          const grad = ctx.createLinearGradient(beamX - 52, boxY, beamX + 28, boxY);
          grad.addColorStop(0, 'rgba(216, 124, 255, 0)');
          grad.addColorStop(0.55, hold.isNewBest ? 'rgba(200, 92, 255, 0.48)' : 'rgba(255, 232, 120, 0.34)');
          grad.addColorStop(0.85, hold.isNewBest ? 'rgba(246, 212, 255, 0.80)' : 'rgba(255, 255, 255, 0.65)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.globalAlpha = fade * 0.96;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(beamX - 52, boxY + boxH + 4);
          ctx.lineTo(beamX - 24, boxY - 4);
          ctx.lineTo(beamX + 28, boxY - 4);
          ctx.lineTo(beamX + 2, boxY + boxH + 4);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = '#FFFFFF';
          ctx.shadowColor = sweepCol;
          ctx.shadowBlur = 18;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(beamX - 10, boxY + boxH + 4);
          ctx.lineTo(beamX + 16, boxY - 4);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Best Lap & Delta (avoid repeating the exact same timestamp during NEW RECORD hold!)
    const bestY = ty + 118;
    const bestRowLabel = isPbHold ? 'PREV BEST' : hl.bestLap;
    const bestStr = isPbHold
      ? (hold.prevBestSec ? formatLapTime(hold.prevBestSec) : 'SESSION PB')
      : (frame.bestLapSec ? formatLapTime(frame.bestLapSec) : '--:--.---');
    this.drawHudText(ctx, bestRowLabel, tx, bestY, {
      font: typ.labelFont || typ.kanjiFont,
      size: 16,
      scaleX: typ.labelFont ? 0.95 : 0.86,
      color: timingDimCol,
      weight: '800',
      halo: !isLightTiming,
      glowStrength: gs,
    });
    this.drawHudText(ctx, bestStr, x + w - 18, bestY + 3, {
      font: typ.numericFont,
      size: 31,
      scaleX: 1,
      color: isLightTiming ? (isPbHold ? '#7B2CBF' : '#0A1638') : (isPbHold ? '#E7AFFF' : pal.primary),
      glow: isLightTiming ? null : (isPbHold ? '#C85CFF' : pal.primary),
      glowBlur: 9,
      align: 'right',
      weight: '700',
      halo: !isLightTiming,
      glowStrength: gs,
    });

    const dy = ty + 154;
    const hasDelta = hold ? Boolean(frame.hasDelta) : Boolean(frame.hasLiveDelta ?? frame.hasDelta);
    const dSec = hasDelta ? (hold ? frame.deltaSec : (frame.liveDeltaSec ?? frame.deltaSec)) : 0;
    const dCol = !hasDelta ? timingDimCol : isPbHold ? (isLightTiming ? '#7B2CBF' : '#E7AFFF') : (dSec <= 0 ? pal.magiOk : pal.danger);
    const displayLapNum = hold ? hold.lapNumber : frame.lapNumber;
    const dText = hasDelta ? formatDeltaSeconds(dSec) : displayLapNum === 1 ? 'BASE LAP' : '±0.00s';

    this.drawHudText(ctx, hl.deltaLabel, tx, dy, {
      font: typ.labelFont || typ.kanjiFont,
      size: 16,
      scaleX: typ.labelFont ? 0.95 : 0.86,
      color: timingDimCol,
      weight: '800',
      halo: !isLightTiming,
      glowStrength: gs,
    });
    this.drawHudText(ctx, dText, x + w - 18, dy + 3, {
      font: typ.numericFont,
      size: hasDelta ? 31 : 24,
      scaleX: 1,
      color: dCol,
      glow: hasDelta && !isLightTiming ? dCol : null,
      glowBlur: 9,
      align: 'right',
      weight: '700',
      halo: !isLightTiming,
      glowStrength: gs,
    });

    // Delta bar
    const barX = tx;
    const barY = dy + 14;
    const barW = x + w - 18 - tx;
    const barH = 11;
    ctx.save();
    ctx.fillStyle = isLightTiming ? 'rgba(18, 72, 232, 0.14)' : 'rgba(0, 0, 0, 0.58)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeStyle = isLightTiming ? 'rgba(18, 72, 232, 0.34)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(barX, barY, barW, barH);
    const midX = barX + barW / 2;
    const normDelta = Math.max(-1, Math.min(1, dSec / 2.0));
    if (hasDelta && Math.abs(normDelta) > 0.01) {
      const fillW = Math.abs(normDelta) * (barW / 2);
      ctx.fillStyle = dCol;
      ctx.shadowColor = dCol;
      ctx.shadowBlur = isLightTiming ? 0 : 9 * gs;
      if (normDelta < 0) ctx.fillRect(midX - fillW, barY, fillW, barH);
      else ctx.fillRect(midX, barY, fillW, barH);
    }
    ctx.fillStyle = isLightTiming ? '#0A1638' : '#FFFFFF';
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

        const isMonolithPill = theme.chrome.magiShape === 'pillar';
        visible.forEach((lapItem, idx) => {
          const px = tx + idx * (pillW + pillGap);
          const isBest = lapItem.isBestSoFar;
          const pillFill = isLightTiming
            ? (isBest ? (isPbHold ? '#7B2CBF' : pal.primary) : 'rgba(18, 72, 232, 0.10)')
            : isMonolithPill
              ? (isBest ? 'rgba(46, 36, 15, 0.90)' : 'rgba(10, 9, 12, 0.82)')
              : (isBest ? 'rgba(64, 18, 108, 0.86)' : 'rgba(4, 10, 20, 0.72)');
          const borderCol = isLightTiming
            ? (isBest ? (isPbHold ? '#9D4EDD' : pal.primary) : 'rgba(18, 72, 232, 0.36)')
            : isMonolithPill
              ? (isBest ? pal.secondary : 'rgba(200, 164, 86, 0.32)')
              : (isBest ? '#D87CFF' : 'rgba(255, 255, 255, 0.28)');
          const lapNumCol = isLightTiming
            ? (isBest ? '#D6FF00' : timingDimCol)
            : isMonolithPill
              ? (isBest ? pal.secondary : pal.textDim)
              : (isBest ? '#E7AFFF' : pal.textDim);
          const textCol = isLightTiming
            ? (isBest ? '#FFFFFF' : '#0A1638')
            : isMonolithPill
              ? (isBest ? '#FFF2CC' : pal.primaryBright)
              : (isBest ? '#F8EBFF' : pal.primaryBright);

          ctx.save();
          ctx.fillStyle = pillFill;
          ctx.globalAlpha = opacity;
          ctx.fillRect(px, sy, pillW, pillH);
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = isBest ? 1.6 : 1.1;
          ctx.strokeRect(px, sy, pillW, pillH);

          this.drawHudText(ctx, `L${lapItem.lapNumber}`, px + 6, sy + 17, {
            font: typ.numericFont,
            size: 14,
            scaleX: 0.96,
            color: lapNumCol,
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
              glow: isBest && !isLightTiming ? (isMonolithPill ? pal.secondary : pal.magiOk) : null,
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
        ctx.fillStyle = isLightTiming ? 'rgba(18, 72, 232, 0.10)' : 'rgba(4, 10, 20, 0.62)';
        ctx.globalAlpha = opacity;
        ctx.fillRect(tx, sy, 158, 22);
        ctx.strokeStyle = pal.panelBorder;
        ctx.lineWidth = 1.1;
        ctx.strokeRect(tx, sy, 158, 22);
        this.drawHudText(ctx, hl.timingBase(frame.lapNumber), tx + 8, sy + 15, {
          font: typ.numericFont,
          size: 13,
          scaleX: 0.96,
          color: timingDimCol,
          weight: '700',
          halo: false,
        });
        ctx.restore();
      }
    }

    ctx.restore();
  }

  renderBottomRightTelemetryComposited(ctx, frame, theme, config, st) {
    const { x, y, w, h } = this.getModuleRect16x9('telemetry', config);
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
    const { x, y, w, h } = this.getModuleRect16x9('telemetry', config);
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
    const rpmStyle = theme.chrome.rpmBarStyle || 'segments';
    const rpmBarH = 26;
    const isCrtTicks = rpmStyle === 'crt-ticks';
    const isTwinBlade = rpmStyle === 'twin-blade';
    const isChevron = rpmStyle === 'chevron';
    const effCount = isCrtTicks ? 56 : segCount;
    const segGap = isCrtTicks ? 3 : 4;
    const segW = (rpmBarW - segGap * (effCount - 1)) / effCount;
    const maxRpm = Math.max(6000, Math.round((st.redlineRpm || 6350) * 1.07));
    const rpmFrac = hasRpm ? Math.max(0, Math.min(1, frame.rpm / maxRpm)) : 0;
    const litCount = Math.round(rpmFrac * effCount);
    const boostGlow = 1 + st.thrIntensity * 0.65;
    const blurAmt = 10 * gs * boostGlow;

    const addSegShape = (idx) => {
      const sx = rpmBarX + idx * (segW + segGap);
      if (isChevron) {
        const skew = 8;
        ctx.moveTo(sx + skew, rpmBarY);
        ctx.lineTo(sx + segW + skew, rpmBarY);
        ctx.lineTo(sx + segW, rpmBarY + rpmBarH);
        ctx.lineTo(sx, rpmBarY + rpmBarH);
        ctx.closePath();
      } else {
        ctx.rect(sx, rpmBarY, segW, rpmBarH);
      }
    };

    ctx.save();
    if (st.isOverRev && st.flashOn) {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFFFFF';
      ctx.shadowBlur = blurAmt;
      ctx.beginPath();
      for (let i = 0; i < effCount; i++) addSegShape(i);
      ctx.fill();
    } else if (isTwinBlade) {
      // Dual converging shift-light blades (F1 / EVA-08 style: meets at center at redline!)
      const half = Math.floor(effCount / 2);
      const litHalf = Math.round(rpmFrac * half);
      ctx.beginPath();
      for (let k = litHalf; k < half; k++) {
        addSegShape(k);
        addSegShape(effCount - 1 - k);
      }
      ctx.fillStyle = pal.unlitSeg;
      ctx.fill();
      const bands = [
        { col: pal.primary, lo: 0, hi: 0.68 },
        { col: pal.accentYellow, lo: 0.68, hi: 0.86 },
        { col: pal.danger, lo: 0.86, hi: 1.01 },
      ];
      for (const band of bands) {
        ctx.beginPath();
        let any = false;
        for (let k = 0; k < litHalf; k++) {
          const frac = (k + 1) / half;
          if (frac > band.lo && frac <= band.hi) {
            addSegShape(k);
            addSegShape(effCount - 1 - k);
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
      // Crisp center target tick so converging twin-blade shift lights have a clear meeting index
      ctx.shadowBlur = 0;
      ctx.fillStyle = pal.danger;
      ctx.fillRect(rpmBarX + rpmBarW / 2 - 1, rpmBarY - 3, 2, rpmBarH + 6);
    } else {
      // Unlit normal segments (zero blur)
      ctx.beginPath();
      let hasUnlitNorm = false;
      for (let i = litCount; i < effCount; i++) {
        if ((i + 1) / effCount <= 0.88) {
          addSegShape(i);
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
      for (let i = litCount; i < effCount; i++) {
        if ((i + 1) / effCount > 0.88) {
          addSegShape(i);
          hasUnlitRed = true;
        }
      }
      if (hasUnlitRed) {
        ctx.fillStyle = 'rgba(255, 30, 38, 0.24)';
        ctx.fill();
      }
      // Lit bands batched by color
      const baseLitCol = theme.chrome.rpmBaseColor || pal.primary;
      const bands = [
        { col: baseLitCol, lo: 0, hi: 0.72 },
        { col: pal.accentYellow, lo: 0.72, hi: 0.88 },
        { col: pal.danger, lo: 0.88, hi: 1.01 },
      ];
      for (const band of bands) {
        ctx.beginPath();
        let any = false;
        for (let i = 0; i < litCount; i++) {
          const frac = (i + 1) / effCount;
          if (frac > band.lo && frac <= band.hi) {
            addSegShape(i);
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

    // 2. LEFT COLUMN: GIANT GEAR BOX + STRUCTURAL THEME GEAR STYLES!
    const gx = x + 18;
    const gy = y + 56;
    const gw = 204;
    const gh = 264;
    const gearStyle = theme.chrome.gearStyle || 'halo-box';
    const isLightGear = theme.chrome.plateTheme === 'light';

    const shiftActive = st.shiftFxEnabled && frame.sinceShiftSec < 0.34 && frame.shiftDir !== 0;
    const shiftP = shiftActive ? frame.sinceShiftSec / 0.34 : 1;
    const isUpshiftWave = shiftActive && frame.shiftDir > 0 && frame.shiftRpm >= 4800;
    const isDownshiftPop = shiftActive && frame.shiftDir < 0;

    ctx.save();
    // Subtle interior scrim keeps Gear crisp over bright dashboard screens in floating mode!
    if (gearStyle === 'stencil-block') {
      ctx.fillStyle = st.isOverRev ? pal.danger : pal.secondary;
      ctx.fillRect(gx, gy, gw, gh);
    } else if (gearStyle === 'monolith-plate') {
      ctx.fillStyle = pal.panelBg;
      ctx.fillRect(gx, gy, gw, gh);
      ctx.fillStyle = st.isOverRev ? pal.danger : pal.secondary;
      ctx.fillRect(gx, gy, gw, 4);
      ctx.fillRect(gx, gy + gh - 4, gw, 4);
      ctx.fillStyle = pal.primary;
      ctx.fillRect(gx, gy + 8, gw, 1.5);
      ctx.fillRect(gx, gy + gh - 9.5, gw, 1.5);
    } else if (gearStyle === 'slash-plate') {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(gx + 14, gy);
      ctx.lineTo(gx + gw, gy);
      ctx.lineTo(gx + gw - 14, gy + gh);
      ctx.lineTo(gx, gy + gh);
      ctx.closePath();
      ctx.fillStyle = pal.panelBg;
      ctx.fill();
      ctx.strokeStyle = st.isOverRev ? pal.danger : pal.panelBorder;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Thick Active Red left racing slash bar!
      ctx.beginPath();
      ctx.moveTo(gx + 14, gy);
      ctx.lineTo(gx + 21, gy);
      ctx.lineTo(gx + 7, gy + gh);
      ctx.lineTo(gx, gy + gh);
      ctx.closePath();
      ctx.fillStyle = st.isOverRev ? '#FFFFFF' : pal.danger;
      ctx.fill();
      ctx.restore();
    } else if (gearStyle === 'reticle-ring') {
      const rcx = gx + gw / 2;
      const rcy = gy + gh * 0.555;
      if (st.backdropMode === 'none' && theme.chrome.floatingScrim !== false) {
        ctx.fillStyle = 'rgba(10, 5, 16, 0.58)';
        ctx.fillRect(gx, gy, gw, gh);
      }
      // Circular dark optics backing inside sniper ring keeps Gear razor-crisp over cockpit gauges
      ctx.beginPath();
      ctx.arc(rcx, rcy, 74, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(12, 6, 18, 0.76)';
      ctx.fill();
      ctx.strokeStyle = st.isOverRev ? pal.danger : pal.panelBorder;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(rcx, rcy, 62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Sniper crosshair ticks cleanly clearing top & bottom labels
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(rcx - 82, rcy); ctx.lineTo(rcx - 65, rcy);
      ctx.moveTo(rcx + 65, rcy); ctx.lineTo(rcx + 82, rcy);
      ctx.moveTo(rcx, rcy - 80); ctx.lineTo(rcx, rcy - 65);
      ctx.moveTo(rcx, rcy + 65); ctx.lineTo(rcx, rcy + 80);
      ctx.stroke();
    } else if (st.backdropMode === 'none' && theme.chrome.floatingScrim !== false) {
      const gScrim = ctx.createLinearGradient(gx, gy, gx, gy + gh);
      gScrim.addColorStop(0, 'rgba(3, 8, 16, 0.58)');
      gScrim.addColorStop(1, 'rgba(3, 8, 16, 0.72)');
      ctx.fillStyle = gScrim;
      ctx.fillRect(gx, gy, gw, gh);
    }

    // Optional subtle VFD/CRT scanlines inside Gear Box for unified cluster texture
    const gearScanA = theme.chrome.scanlineAlpha || 0;
    if (gearScanA > 0 && (gearStyle === 'halo-box' || gearStyle === 'monolith-plate')) {
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${gearScanA})`;
      for (let sy = gy; sy < gy + gh; sy += 4) {
        ctx.fillRect(gx, sy, gw, 1.5);
      }
      ctx.restore();
    }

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

    if (gearStyle === 'halo-box') {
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
    }

    const gearHdrCol = gearStyle === 'stencil-block' ? '#0A1638' : pal.textDim;
    const gearSubCol = gearStyle === 'stencil-block' ? '#0A1638' : pal.primary;
    this.drawHudText(ctx, theme.copy.gearTitleEn, gx + (gearStyle === 'slash-plate' ? 24 : 12), gy + 22, {
      font: typ.labelFont || typ.numericFont,
      size: 14,
      scaleX: 1,
      color: gearHdrCol,
      weight: '700',
      halo: gearStyle !== 'stencil-block',
      glowStrength: gs,
    });
    const hl = getHudLocale(config);
    const gearTitleZh = localizeThemeCopy(theme.copy.gearTitleZh, config);
    this.drawHudText(ctx, gearTitleZh, gx + (gearStyle === 'slash-plate' ? 24 : 12), gy + 42, {
      font: typ.labelFont || typ.kanjiFont,
      size: 16,
      scaleX: typ.labelFont ? 0.96 : typ.kanjiScaleX,
      color: gearSubCol,
      weight: '800',
      halo: gearStyle !== 'stencil-block',
      glowStrength: gs,
    });

    // Shift badge micro-tag top-right inside Gear Box ("SHIFT ▲" or "REV-MATCH ▼")
    if (shiftActive) {
      this.drawHudText(ctx, frame.shiftDir > 0 ? 'UPSHIFT ▲' : 'REV-MATCH ▼', gx + gw - 10, gy + 22, {
        font: typ.numericFont,
        size: 14,
        scaleX: 0.96,
        color: gearStyle === 'stencil-block' ? '#0A1638' : (frame.shiftDir > 0 ? '#FFFFFF' : pal.accentWarm),
        glow: gearStyle === 'stencil-block' ? null : (frame.shiftDir > 0 ? pal.primary : pal.accentWarm),
        glowBlur: 8,
        align: 'right',
        weight: '700',
        halo: gearStyle !== 'stencil-block',
      });
    }

    const gearStr = frame.gear > 0 ? String(frame.gear) : hasGear ? 'N' : '-';
    const popFactor =
      frame.sinceShiftSec < 0.22 ? 1 + 0.16 * (1 - frame.sinceShiftSec / 0.22) : 1.0;
    // Core-Hot Over-Rev: keep crisp hot-white core with crimson bloom so gear never turns muddy flat red!
    const gearFillColor = gearStyle === 'stencil-block'
      ? (st.isOverRev ? '#FFFFFF' : '#0A1638')
      : st.isOverRev
        ? '#FFF2F2'
        : isDownshiftPop
          ? pal.accentWarm
          : isUpshiftWave && shiftP < 0.35
            ? '#FFFFFF'
            : (isLightGear ? '#0A1638' : pal.primary);
    const gearGlowColor = st.isOverRev ? pal.danger : gearFillColor;

    const gearFont = typ.gearFont || typ.kanjiFont;
    const gearSize = gearStyle === 'reticle-ring' ? 156 : (typ.gearFont ? 196 : 178);
    ctx.save();
    ctx.translate(gx + gw / 2, gy + gh * (gearStyle === 'reticle-ring' ? 0.555 : (typ.gearFont ? 0.56 : 0.54)));
    ctx.scale(popFactor * (typ.gearFont ? 1.0 : 0.9), popFactor);
    ctx.font = `900 ${gearSize}px ${gearFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    // SPATIAL FX #5: Dynamic Z-Depth Hologram Glass Ghost behind hero Gear digit!
    const gearGhostA = theme.chrome.depthGhostAlpha ?? 0.14;
    if (this._depthGhost?.enabled && gearGhostA > 0.01 && gearStyle !== 'stencil-block') {
      ctx.save();
      ctx.globalAlpha = gearGhostA * 1.4;
      ctx.fillStyle = gearGlowColor;
      ctx.fillText(gearStr, this._depthGhost.x * 1.1, this._depthGhost.y * 1.1);
      ctx.restore();
    }

    if (gearStyle !== 'stencil-block') {
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(0, 4, 12, 0.88)';
      ctx.strokeText(gearStr, 0, 0);
    }

    if (st.chromaShift > 0.3 && gearStyle !== 'stencil-block') {
      ctx.save();
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = '#FF1E2B';
      ctx.fillText(gearStr, st.chromaShift * 1.3, 0);
      ctx.fillStyle = '#38E8FF';
      ctx.fillText(gearStr, -st.chromaShift * 1.3, 0);
      ctx.restore();
    }

    ctx.fillStyle = gearFillColor;
    if (gearStyle !== 'stencil-block') {
      ctx.shadowColor = gearGlowColor;
      ctx.shadowBlur = (st.isOverRev ? 30 : 20) * gs * boostGlow;
    }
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
    this.drawHudText(ctx, localizeThemeCopy(theme.copy.gearUnitTag, config), gx + (gearStyle === 'slash-plate' ? 18 : 10), gy + gh - 12, {
      font: typ.labelFont || typ.kanjiFont,
      size: 13,
      scaleX: typ.labelFont ? 0.94 : 0.85,
      color: gearHdrCol,
      weight: '800',
      halo: gearStyle !== 'stencil-block',
      glowStrength: gs,
    });
    if (theme.chrome.showSync !== false) {
      this.drawHudText(ctx, syncLabel, gx + gw - 10, gy + gh - 12, {
        font: typ.numericFont,
        size: syncOver ? 16 : 15,
        scaleX: 0.98,
        color: gearStyle === 'stencil-block' ? '#0A1638' : (syncOver ? '#FFFFFF' : pal.primaryBright),
        glow: gearStyle === 'stencil-block' ? null : (syncOver ? (st.flashOn ? '#FFFFFF' : pal.accentWarm) : null),
        glowBlur: syncOver ? 12 : 0,
        align: 'right',
        weight: '700',
        halo: gearStyle !== 'stencil-block',
        glowStrength: gs,
      });
    }
    ctx.restore();

    // 3. MIDDLE COLUMN: SPEED + RPM + PEDAL BARS + FLOATING 5s INPUT TRACE
    const mx = gx + gw + 22;
    const my = gy;
    const mw = 304;

    this.drawHudText(ctx, hl.speedLabel, mx, my + 16, {
      font: typ.labelFont || typ.kanjiFont,
      size: 14,
      scaleX: typ.labelFont ? 0.95 : 0.88,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    const speedStr = fmtSpeedVal(frame.speedKph, speedUnit);
    const spdGhostA = theme.chrome.depthGhostAlpha ?? 0.14;
    if (this._depthGhost?.enabled && spdGhostA > 0.01) {
      ctx.save();
      ctx.globalAlpha = spdGhostA * st.opacity;
      this.drawHudText(
        ctx,
        speedStr,
        mx + this._depthGhost.x * 0.9,
        my + 98 + this._depthGhost.y * 0.9,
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
      glowBlur: 13 * boostGlow,
      weight: '700',
      glowStrength: gs,
      chromaShift: st.chromaShift * 0.45,
    });
    // Dynamically measure Speed digit width (cached per font + value!) so KM/H never collides
    const spdWKey = `98|${typ.numericFont}|${speedStr}`;
    let spdMeasuredW = this.speedWidthCache.get(spdWKey);
    if (spdMeasuredW === undefined) {
      ctx.save();
      ctx.font = `700 98px ${typ.numericFont}`;
      spdMeasuredW = ctx.measureText(speedStr).width * 0.95;
      ctx.restore();
      if (this.speedWidthCache.size > 512) this.speedWidthCache.clear();
      this.speedWidthCache.set(spdWKey, spdMeasuredW);
    }
    this.drawHudText(ctx, fmtSpeedUnit(speedUnit), mx + Math.max(88, Math.round(spdMeasuredW + 10)), my + 96, {
      font: typ.numericFont,
      size: 24,
      scaleX: 0.98,
      color: pal.primary,
      weight: '700',
      glowStrength: gs,
    });

    this.drawHudText(ctx, hl.rpmLabel, mx + mw, my + 16, {
      font: typ.labelFont || typ.kanjiFont,
      size: 14,
      scaleX: typ.labelFont ? 0.95 : 0.88,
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
    ctx.moveTo(mx, my + 110);
    ctx.lineTo(mx + mw, my + 110);
    ctx.stroke();
    ctx.restore();

    this.drawPedalBar(ctx, mx, my + 118, mw, hl.thrLabel, frame.throttlePct, pal.throttle, theme, st.thrIntensity, !hasThrottle);
    this.drawPedalBar(ctx, mx, my + 150, mw, hl.brkLabel, frame.brakePct, pal.brake, theme, st.brkIntensity, false);

    // Move INPUT TRACE title cleanly ABOVE plot box so it NEVER covers the 100% WOT plateau!
    this.drawHudText(ctx, hl.traceLabel, mx, my + 190, {
      font: typ.labelFont || typ.numericFont,
      size: 12,
      scaleX: 0.96,
      color: pal.textDim,
      weight: '700',
      glowStrength: gs,
    });

    const tx = mx;
    const ty = my + 196;
    const tw = mw;
    const th = 68;
    ctx.save();
    ctx.fillStyle = st.backdropMode === 'none' ? 'rgba(0, 4, 10, 0.46)' : 'rgba(0, 0, 0, 0.52)';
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
        let lastX = tx + tw;
        let lastY = ty + th - 5;
        ctx.beginPath();
        for (let i = 0; i < hist.length; i++) {
          const p = hist[i];
          const px = tx + tw * (1 - p.ageSec / 5.0);
          const py = ty + th - (getter(p) / 100) * (th - 10) - 5;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
          lastX = px;
          lastY = py;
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

        // Crisp live endpoint dot on right edge!
        if (getter(hist[hist.length - 1]) > 2) {
          ctx.beginPath();
          ctx.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        }
      };

      if (hasThrottle) {
        drawTraceChannel((p) => p.throttlePct, pal.throttle, 0.22, 7);
      }
      drawTraceChannel((p) => p.brakePct, pal.brake, 0.28, 8);
    }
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
    const cy = y + 105;
    const maxR = 69;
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
      // Placed cleanly BELOW the 1.5G outer circle (zero ring collision!)
      this.drawHudText(ctx, `PEAK ${frame.peakG.gTotal.toFixed(2)}G${gripPctStr}`, cx, cy + maxR + 17, {
        font: typ.numericFont,
        size: 13,
        scaleX: 0.94,
        color: pCol,
        glow: pCol,
        glowBlur: 2,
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
    const dotRingCol = frame.gTotal > 1.0 ? pal.danger : pal.primary;

    // Crisp bright-white core + colored outer ring so red grip halo NEVER swallows the G dot!
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 7.0, 0, Math.PI * 2);
    ctx.fillStyle = dotRingCol;
    ctx.shadowColor = dotRingCol;
    ctx.shadowBlur = 12 * gs;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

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
   * Monitors BOTH Coolant Temp (>= coolantAlertC) AND Oil Temp (>= oilAlertC).
   * Safe for parallel out-of-order Skia worker threads AND smooth live preview toggles!
   */
  computeEmergencyState(frame, coolantAlertC, oilAlertC, config) {
    const hasCoolant = frame.channels?.hasCoolant !== false && Number.isFinite(frame.coolantC);
    const hasOil = Boolean(frame.channels?.hasOilTemp) && Number.isFinite(frame.oilTempC);
    const win = frame.coolantWindow;

    const evalChannelEnv = (isAvail, curVal, alertLim, fieldKey) => {
      if (!isAvail || !Number.isFinite(curVal)) return 0;
      if (win && win.length > 0) {
        const hotNow = curVal >= alertLim;
        if (hotNow) {
          let lastCoolAge = null;
          for (let i = win.length - 1; i >= 0; i--) {
            const v = win[i][fieldKey];
            if (!Number.isFinite(v) || Math.round(v) < alertLim) {
              lastCoolAge = win[i].ageSec;
              break;
            }
          }
          const activeDur = lastCoolAge === null ? 1.0 : lastCoolAge;
          return clamp01(activeDur / 0.45);
        }
        let lastHotAge = null;
        for (let i = win.length - 1; i >= 0; i--) {
          const v = win[i][fieldKey];
          if (Number.isFinite(v) && Math.round(v) >= alertLim) {
            lastHotAge = win[i].ageSec;
            break;
          }
        }
        if (lastHotAge !== null && lastHotAge < 0.55) {
          return clamp01(1 - lastHotAge / 0.55);
        }
        return 0;
      }
      return curVal >= alertLim ? 1 : 0;
    };

    const coolEnv = evalChannelEnv(hasCoolant, frame.coolantC, coolantAlertC, 'coolantC');
    const oilEnv = evalChannelEnv(hasOil, frame.oilTempC, oilAlertC, 'oilTempC');
    const isOilTrigger = oilEnv > coolEnv && oilEnv > 0.005;
    const realEnv = Math.max(coolEnv, oilEnv);
    const previewEnv =
      typeof config.previewAlertProgress === 'number'
        ? clamp01(config.previewAlertProgress)
        : config.previewAlert
          ? 1
          : 0;

    return {
      envelope: Math.max(realEnv, previewEnv),
      isRealHot: realEnv > 0.005,
      source: isOilTrigger ? 'oil' : 'coolant',
      alertTemp: isOilTrigger ? oilAlertC : coolantAlertC,
      currentTemp: isOilTrigger ? frame.oilTempC : frame.coolantC,
    };
  }

  computeEmergencyEnvelope(frame, alertC, config) {
    return this.computeEmergencyState(frame, alertC, config?.oilAlertC ?? 128, config).envelope;
  }

  renderEmergencyBanner(ctx, frame, theme, alertTemp, flashOn, isPreview, envelope = 1, tempUnit = 'c', emergencyInfo = null) {
    const env = clamp01(envelope);
    if (env <= 0.005) return;

    // Auto-center cleanly inside the exact live gap between Top-Left and Top-Right panels (LHD or RHD!),
    // positioned BELOW the `<< 緊急制動 // DECEL >>` banner so they NEVER overlap.
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const leftEdge = this._topGap?.leftEdge ?? (Math.round(94 + vt * 54 + m.sideX) + 602);
    const rightEdge = this._topGap?.rightEdge ?? Math.round(1920 - 656 - (88 + vt * 66 + m.sideX));
    const gap = Math.max(260, rightEdge - leftEdge);
    const gapCx = (leftEdge + rightEdge) / 2;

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

    const hc = Array.isArray(theme.chrome.hazardColors) && theme.chrome.hazardColors.length >= 4
      ? theme.chrome.hazardColors
      : ['#110202', '#FF1E26', '#FFFFFF', '#FFDD44'];
    const [hzBg, hzStripe, hzText, hzAccent] = hc;

    // Theme-derived flashing background so WILLE (cobalt), JDM (amber), EVA-08 (cerise) never clash with hardcoded crimson!
    const hasCustomHz = Array.isArray(theme.chrome.hazardColors) && theme.chrome.hazardColors.length >= 4;
    if (hasCustomHz) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.90;
      ctx.fillStyle = flashOn ? lerpHex(hzBg, hzStripe, 0.34) : hzBg;
      ctx.fillRect(bx, by, bw, bh);
      ctx.restore();
    } else {
      ctx.fillStyle = flashOn ? 'rgba(138, 8, 12, 0.88)' : 'rgba(20, 4, 6, 0.84)';
      ctx.fillRect(bx, by, bw, bh);
    }

    // Counter-scrolling top (rightward) & bottom (leftward) EVA hazard stripes (batched into 2 strokes!)
    const stripH = 8;
    const pitch = 20;
    const scrollTop = (t * 88) % pitch;
    const scrollBot = (-(t * 88) % pitch + pitch) % pitch;

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, stripH);
    ctx.clip();
    ctx.fillStyle = hzStripe;
    ctx.fillRect(bx, by, bw, stripH);
    ctx.strokeStyle = hzBg;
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
    ctx.fillStyle = hzStripe;
    ctx.fillRect(bx, by + bh - stripH, bw, stripH);
    ctx.strokeStyle = hzBg;
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    for (let sx = bx - pitch * 2 + scrollBot; sx < bx + bw + pitch * 2; sx += pitch) {
      ctx.moveTo(sx, by + bh - stripH - 1);
      ctx.lineTo(sx - 10, by + bh + 1);
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = hzStripe;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    // Dynamic 3-column measurement so Latin titles ("TEMP ALERT") & long subs NEVER collide!
    const fitRatio = bw / 384;
    const titleStr = String(theme.copy.emergencyTitle || '非常事態');
    const isLatinTitle = /^[\x20-\x7E]+$/.test(titleStr);
    const titleSize = Math.round((isLatinTitle && titleStr.length > 6 ? 25 : 34) * fitRatio);
    const titleScaleX = isLatinTitle ? 0.76 : 0.82;
    const titleX = bx + Math.round(12 * fitRatio);

    const hl = this._hl || HUD_LOCALE['zh-Hant'];
    const rawHotTemp = Number.isFinite(emergencyInfo?.currentTemp)
      ? emergencyInfo.currentTemp
      : Number.isFinite(frame.coolantC)
        ? frame.coolantC
        : alertTemp;
    const displayTemp = isPreview ? Math.max(rawHotTemp, alertTemp + 3) : rawHotTemp;
    const tempStr = fmtTempVal(displayTemp, tempUnit);
    const tempSize = Math.round(33 * fitRatio);

    ctx.save();
    ctx.font = `900 ${titleSize}px ${typ.kanjiFont}`;
    const titleW = ctx.measureText(titleStr).width * titleScaleX;
    ctx.font = `700 ${tempSize}px ${typ.numericFont}`;
    const tempW = ctx.measureText(tempStr).width * 0.92;
    ctx.restore();

    const midLeft = titleX + titleW + Math.round(10 * fitRatio);
    const midRight = bx + bw - Math.round(12 * fitRatio) - tempW - Math.round(8 * fitRatio);
    const midAvail = midRight - midLeft;

    this.drawHudText(ctx, titleStr, titleX, isLatinTitle ? by + 44 : by + 54, {
      font: typ.kanjiFont,
      size: titleSize,
      scaleX: titleScaleX,
      color: hzText,
      glow: hzStripe,
      glowBlur: 12,
      baseline: isLatinTitle ? 'middle' : 'alphabetic',
      weight: '900',
    });

    if (midAvail >= 92) {
      const kickerStr = isPreview
        ? hl.emergPreview
        : (theme.copy.emergencyKicker || 'MAGI WARNING // EMERGENCY');
      const isOilAlert = !isPreview && emergencyInfo?.source === 'oil';
      const emergSub = isOilAlert
        ? hl.oilEmergSub
        : localizeThemeCopy(theme.copy.emergencySub, { hudLang: hl === HUD_LOCALE.ja ? 'ja' : 'zh-Hant' });
      const baseKickerSz = Math.max(10, Math.round(12.5 * fitRatio));
      const baseSubSz = Math.max(10, Math.round(13 * fitRatio));
      ctx.save();
      ctx.font = `700 ${baseKickerSz}px ${typ.numericFont}`;
      const kScale = Math.min(0.95, midAvail / Math.max(1, ctx.measureText(kickerStr).width));
      ctx.font = `800 ${baseSubSz}px ${typ.labelFont || typ.kanjiFont}`;
      const sScale = Math.min(0.84, midAvail / Math.max(1, ctx.measureText(emergSub).width));
      ctx.restore();

      this.drawHudText(ctx, kickerStr, midLeft, by + 31, {
        font: typ.numericFont,
        size: baseKickerSz,
        scaleX: kScale,
        color: hzAccent,
        weight: '700',
      });
      this.drawHudText(ctx, emergSub, midLeft, by + 53, {
        font: typ.labelFont || typ.kanjiFont,
        size: baseSubSz,
        scaleX: sScale,
        color: hzText,
        weight: '800',
      });
    }
    this.drawHudText(ctx, tempStr, bx + bw - Math.round(12 * fitRatio), by + 56, {
      font: typ.numericFont,
      size: tempSize,
      scaleX: 0.92,
      color: hzText,
      glow: hzStripe,
      glowBlur: 12,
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
    const cx = (this._stageW || 1920) * 0.5;
    const cy = this._stageH === 1920 ? 890 : 500;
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

  // ============================================================================
  // 9:16 VERTICAL REELS / SHORTS / XHS HUD RENDERER (1080x1920 LOGICAL CANVAS)
  // Tailored per theme via `theme.chrome.verticalLayout`:
  //   'entry-plug' | 'sniper-dual' | 'monolith-editorial' | 'motorsport-cluster'
  // ============================================================================

  renderVertical(ctx, frame, track, config, themeObj = null) {
    const W = 1080;
    const H = 1920;
    this._stageW = W;
    this._stageH = H;
    const theme = resolveTheme(themeObj);
    const baseOpacity = config.opacity ?? 0.95;
    const backdropMode = config.backdrop ?? theme.chrome.backdrop ?? 'none';

    ctx.save();
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.scale(ctx.canvas.width / W, ctx.canvas.height / H);

    const visor = computeVisorParams(
      config.visorCurveEnabled !== false,
      config.visorCurve ?? 75,
      config.visorCAEnabled !== false,
      config.visorCA ?? 100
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

    if (
      typeof config?.previewPbAgeSec === 'number' &&
      config.previewPbAgeSec >= 0 &&
      config.previewPbAgeSec < 3.95
    ) {
      frame = {
        ...frame,
        hasDelta: true,
        deltaSec: frame.hasDelta && Number.isFinite(frame.deltaSec) ? Math.min(-0.12, frame.deltaSec) : -1.22,
        lapHold: {
          lapNumber: Math.max(1, frame.lapNumber || 1),
          durationSec: frame.bestLapSec || frame.lapTimeSec || 80.245,
          prevBestSec: null,
          isNewBest: true,
          ageSec: config.previewPbAgeSec,
        },
      };
    }

    const bootEnabled = config.bootIntro !== false;
    const bootT = bootEnabled && frame.clipElapsedSec !== null ? frame.clipElapsedSec : 99;
    const outroEnv = 0;
    const hudDim = 1;
    const alphaReticle = baseOpacity * hudDim * clamp01(bootT / 0.35);
    const alphaMid = baseOpacity * hudDim * clamp01((bootT - 0.18) / 0.42);
    const alphaNear = baseOpacity * hudDim * clamp01((bootT - 0.42) / 0.45);

    const rawMotion = this.computeCockpitMotion(frame, theme, config);
    const motion = {
      ...rawMotion,
      dx: rawMotion.dx * 0.65,
      dy: rawMotion.dy * 0.80,
      rollRad: rawMotion.rollRad * 0.72,
    };
    const pDepth = theme.motion.parallax;

    const redlineRpm = config.redlineRpm ?? 6350;
    const coolantWarnC = config.coolantWarnC ?? 98;
    const coolantAlertC = Math.max(coolantWarnC + 1, config.coolantAlertC ?? 105);
    const oilWarnC = config.oilWarnC ?? 118;
    const oilAlertC = Math.max(oilWarnC + 1, config.oilAlertC ?? 128);

    const ch = frame.channels || {};
    const hasCoolant = ch.hasCoolant !== false && Number.isFinite(frame.coolantC);
    const hasRpm = ch.hasRpm !== false;
    const isOverRev = hasRpm && frame.rpm >= redlineRpm;
    const isFullThrottle = ch.hasThrottle !== false && frame.throttlePct >= 88;
    const isHardBraking = frame.brakePct >= 35 || frame.gLon <= -0.52;
    const emergencyInfo = this.computeEmergencyState(frame, coolantAlertC, oilAlertC, config);
    const emergencyEnv = emergencyInfo.envelope;
    const isPreviewEmergency =
      !emergencyInfo.isRealHot &&
      (Boolean(config.previewAlert) || (config.previewAlertProgress ?? 0) > 0.005);
    const flashOn = Math.floor(frame.videoTimeSec * 4.8) % 2 === 0;

    const fxEnabled = config.combatFx ?? theme.chrome.combatFx ?? true;
    const apexFxEnabled = config.apexFx ?? fxEnabled;
    const shiftFxEnabled = config.shiftFx ?? fxEnabled;
    const spatialMap3d = config.spatialMap3d !== false;
    const spatialDepthGhost = config.spatialDepthGhost !== false;

    const ghostX = spatialDepthGhost ? Math.max(-7, Math.min(7, -motion.dx * 0.14 - 2.0)) : 0;
    const ghostY = spatialDepthGhost ? Math.max(-7, Math.min(7, -motion.dy * 0.14 + 2.0)) : 0;
    this._depthGhost = { enabled: spatialDepthGhost, x: ghostX, y: ghostY };
    this._spatialMap3d = spatialMap3d;
    this._motion = motion;

    const { thrIntensity, brkIntensity, apexIntensity } = this.computeCombatEnvelopes(
      frame,
      fxEnabled,
      apexFxEnabled
    );
    const jerkBoost = fxEnabled && motion.jerkMag > 2.2 ? Math.min(1.5, (motion.jerkMag - 2.2) * 0.5) : 0;
    const chromaShift = fxEnabled && brkIntensity > 0.35 ? (brkIntensity - 0.35) * 4.6 + jerkBoost : jerkBoost * 0.55;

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

    // Portrait peripheral Combat & Apex FX (coupled with boot fade-in so Frame 0 never pops in early!)
    const bootFxFade = clamp01((bootT - 0.35) / 0.55);
    const thrEff = thrIntensity * bootFxFade;
    const brkEff = brkIntensity * bootFxFade;
    const apexEff = apexIntensity * bootFxFade;
    if (thrEff > 0.01 || apexEff > 0.01 || brkEff > 0.01) {
      this.renderVerticalCombatFx(ctx, frame, theme, {
        thrIntensity: thrEff,
        brkIntensity: brkEff,
        apexIntensity: apexEff,
        flashOn,
        motion,
        pDepth,
        hl,
        bootActive: bootT < 1.15,
      });
    }
    // Boot sequence banner adapted for 1080px width
    if (bootT < 1.25) {
      this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
        const p = clamp01(bootT / 1.25);
        const fade = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
        const pct = Math.min(100, Math.round(p * 115));
        ctx.save();
        ctx.globalAlpha = fade * 0.94;
        ctx.fillStyle = 'rgba(4, 10, 20, 0.84)';
        ctx.fillRect(190, 114, 700, 42);
        ctx.strokeStyle = theme.palette.primary;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(190, 114, 700, 42);
        this.drawHudText(ctx, `EVA-${theme.unitNumber} // NEURAL SYNC ${pct}%`, 540, 141, {
          font: theme.typography.numericFont,
          size: 18,
          scaleX: 1,
          color: theme.palette.primaryBright,
          glow: theme.palette.primary,
          glowBlur: 10,
          align: 'center',
          weight: '700',
        });
        ctx.restore();
      });
    }

    // Plane 0: Portrait peripheral reticle
    const showReticle = config.showReticle ?? theme.chrome.showReticle;
    if (showReticle && alphaReticle > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
        this.renderVerticalReticle(ctx, frame, theme, alphaReticle, brkIntensity);
      });
    }

    const vLayout = theme.chrome.verticalLayout || 'entry-plug';
    const isPillar = theme.chrome.magiShape === 'pillar';

    // Plane 1: Top Tactical Deck (Axis-aligned composited layer -> keeps Skia & Browser fast glyph cache!)
    if (alphaMid > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
        this.renderVerticalTopDeckComposited(ctx, frame, track, theme, config, {
          opacity: alphaMid,
          backdropMode,
          statusEn,
          statusZh,
          statusColor,
          coolantWarnC,
          coolantAlertC,
          oilWarnC,
          oilAlertC,
          vLayout,
          hl,
        });

        if (emergencyEnv > 0.005 && config.showAlerts !== false) {
          const vTopLay = this.getVerticalTopLayout(theme, config);
          this.renderVerticalEmergencyBanner(
            ctx,
            frame,
            theme,
            emergencyInfo.alertTemp,
            flashOn,
            isPreviewEmergency,
            emergencyEnv,
            config.tempUnit || 'c',
            vTopLay.emergencyY,
            emergencyInfo
          );
        }
      });
    }

    // Plane 2: Bottom Cockpit Telemetry Deck (Axis-aligned composited layer -> fast Skia shadowBlur!)
    if (alphaNear > 0.01 && config.showTelemetry !== false) {
      this.withParallaxLayer(ctx, motion, pDepth.near, () => {
        this.renderVerticalBottomDeckComposited(ctx, frame, theme, config, {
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
          vLayout,
          hl,
        });
      });
    }

    // PLANE 3 (Closest Foreground Optical Depth): 3D PB Spatial Laser projecting IN FRONT of HUD panels toward viewer
    if (config.lapHoldFx !== false && frame.lapHold && frame.lapHold.isNewBest && frame.lapHold.ageSec < 3.95) {
      this.renderNewRecordCelebrationFx(ctx, frame, theme, frame.lapHold, motion, pDepth, true, config);
    }

    // PB MAGI Outro Card centered cleanly at (540, 890)
    if (outroEnv > 0.005) {
      this.withParallaxLayer(ctx, motion, pDepth.mid * 0.55, () => {
        this.renderOutroCard(ctx, frame, track, theme, config, outroEnv, baseOpacity);
      });
    }

    ctx.restore();
  }

  renderVerticalReticle(ctx, frame, theme, opacity, brkIntensity = 0) {
    const pal = theme.palette;
    const style = theme.chrome.reticleStyle || 'arcs';
    if (style === 'none') return;
    const col = brkIntensity > 0.4 ? pal.danger : pal.reticle;
    const vt = this._visorT || 0;
    const inset = Math.round(24 + vt * 16);
    ctx.save();
    ctx.globalAlpha = opacity * 0.65;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.6;
    const cy = 910;
    if (style === 'crosshair') {
      // Crisp minimal vertical altitude/attitude ticks along center window edges
      ctx.beginPath();
      ctx.moveTo(inset, cy - 160); ctx.lineTo(inset, cy + 160);
      ctx.moveTo(1080 - inset, cy - 160); ctx.lineTo(1080 - inset, cy + 160);
      for (let dy = -120; dy <= 120; dy += 40) {
        const len = dy === 0 ? 18 : 9;
        ctx.moveTo(inset, cy + dy); ctx.lineTo(inset + len, cy + dy);
        ctx.moveTo(1080 - inset, cy + dy); ctx.lineTo(1080 - inset - len, cy + dy);
      }
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(inset + 260, cy, 260, Math.PI * 0.84, Math.PI * 1.16);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(1080 - inset - 260, cy, 260, -Math.PI * 0.16, Math.PI * 0.16);
      ctx.stroke();
    }
    ctx.restore();
  }

  getVerticalThrottleAuraCanvas(color) {
    if (this.vThrottleAuraCache.has(color)) return this.vThrottleAuraCache.get(color);
    const cw = 180;
    const ch = 1080;
    const c = this.createCanvasFn(cw, ch);
    const gctx = c.getContext('2d');
    gctx.save();
    gctx.translate(0, ch * 0.5);
    gctx.scale(1, 3.4);
    const rad = gctx.createRadialGradient(0, 0, 0, 0, 0, 155);
    rad.addColorStop(0, color);
    rad.addColorStop(0.45, color);
    rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = rad;
    gctx.beginPath();
    gctx.arc(0, 0, 155, 0, Math.PI * 2);
    gctx.fill();
    gctx.restore();
    if (this.vThrottleAuraCache.size > 8) this.vThrottleAuraCache.clear();
    this.vThrottleAuraCache.set(color, c);
    return c;
  }

  getVerticalBrakeEdgeCanvas() {
    if (this.vBrakeEdgeCanvas) return this.vBrakeEdgeCanvas;
    const c = this.createCanvasFn(16, 300);
    const gctx = c.getContext('2d');
    const g = gctx.createLinearGradient(0, 0, 0, 300);
    g.addColorStop(0, 'rgba(220, 14, 24, 0.76)');
    g.addColorStop(1, 'rgba(220, 14, 24, 0)');
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, 16, 300);
    this.vBrakeEdgeCanvas = c;
    return c;
  }

  renderVerticalCombatFx(ctx, frame, theme, st) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const vt = this._visorT || 0;

    // 1. Cached soft elliptical radial edge aura (zero per-frame gradient allocs!) + outward speed chevrons
    if (st.thrIntensity > 0.01) {
      const inten = st.thrIntensity;
      const t = frame.videoTimeSec;
      const aura = this.getVerticalThrottleAuraCanvas(pal.primary);
      ctx.save();
      ctx.globalAlpha = inten * 0.24;
      ctx.drawImage(aura, 0, 370);
      ctx.translate(1080, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(aura, 0, 370);
      ctx.restore();

      this.withParallaxLayer(ctx, st.motion, st.pDepth.reticle, () => {
        const phase = (t * 4.4) % 1;
        ctx.save();
        ctx.strokeStyle = pal.primaryBright;
        ctx.shadowColor = pal.primary;
        ctx.shadowBlur = 10 * gs;
        ctx.lineWidth = 2.6;
        for (let k = 0; k < 3; k++) {
          const p = (phase + k / 3) % 1;
          ctx.globalAlpha = Math.sin(p * Math.PI) * 0.78 * inten;
          const lx = 76 - p * 42;
          const rx = 1004 + p * 42;
          ctx.beginPath();
          ctx.moveTo(lx + 11, 888); ctx.lineTo(lx, 910); ctx.lineTo(lx + 11, 932);
          ctx.moveTo(rx - 11, 888); ctx.lineTo(rx, 910); ctx.lineTo(rx - 11, 932);
          ctx.stroke();
        }
        ctx.restore();
      });
    }

    // 2. Cornering high-G centrifugal arc + APEX readout
    if (st.apexIntensity > 0.01) {
      const inten = st.apexIntensity;
      const absLat = Math.abs(frame.gLat);
      const isLeftTurn = frame.gLat < 0;
      const col = absLat > 1.05 ? pal.danger : pal.accentWarm;
      this.withParallaxLayer(ctx, st.motion, st.pDepth.reticle, () => {
        const insetX = Math.round(20 + vt * 16);
        const cxArc = isLeftTurn ? 1080 - insetX - 240 : insetX + 240;
        const cyArc = 880;
        const a0 = isLeftTurn ? -0.34 : Math.PI - 0.34;
        const a1 = isLeftTurn ? 0.34 : Math.PI + 0.34;
        ctx.save();
        ctx.globalAlpha = inten * 0.90;
        ctx.strokeStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 14 * gs;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.arc(cxArc, cyArc, 240, a0, a1);
        ctx.stroke();

        const tx = isLeftTurn ? 1080 - insetX - 14 : insetX + 14;
        this.drawHudText(ctx, `APEX ${absLat.toFixed(2)}G`, tx, cyArc - 10, {
          font: typ.numericFont,
          size: 20,
          scaleX: 0.96,
          color: col,
          glow: col,
          glowBlur: 8,
          align: isLeftTurn ? 'right' : 'left',
          weight: '700',
          glowStrength: gs,
        });
        ctx.restore();
      });
    }

    // 3. Hard-braking crimson edge tunnel + counter-scrolling EVA black/red hazard rims + inward chevrons
    if (st.brkIntensity > 0.01) {
      const inten = st.brkIntensity;
      const t = frame.videoTimeSec;

      const edgeGrad = this.getVerticalBrakeEdgeCanvas();
      ctx.save();
      ctx.globalAlpha = inten * 0.62;
      ctx.drawImage(edgeGrad, 0, 0, 1080, 300);
      ctx.translate(0, 1920);
      ctx.scale(1, -1);
      ctx.drawImage(edgeGrad, 0, 0, 1080, 300);
      ctx.restore();

      // Parallax-coupled top & bottom black-and-red scrolling hazard bars + braking chevrons
      // Inset cleanly so both bars stay 100% visible even under -1.2G heavy braking sway & visor curvature!
      this.withParallaxLayer(ctx, st.motion, st.pDepth.reticle, () => {
        const stripH = 8;
        const topStripY = Math.round(92 - vt * 8);
        const botStripY = Math.round(1668 + vt * 6);
        const scrollTop = (t * 92) % 28;
        const scrollBot = (-(t * 92) % 28 + 28) % 28;

        for (const [sy, sc] of [[topStripY, scrollTop], [botStripY, scrollBot]]) {
          ctx.save();
          ctx.globalAlpha = Math.min(0.92, inten * 1.15);
          ctx.beginPath();
          ctx.rect(-120, sy, 1320, stripH);
          ctx.clip();
          ctx.fillStyle = pal.danger;
          ctx.fillRect(-120, sy - 2, 1320, stripH + 4);
          ctx.strokeStyle = '#0A0202';
          ctx.lineWidth = 11;
          ctx.beginPath();
          for (let sx = -160 + sc; sx < 1260; sx += 28) {
            ctx.moveTo(sx, sy - 2);
            ctx.lineTo(sx - 12, sy + stripH + 2);
          }
          ctx.stroke();
          ctx.restore();
        }

        const phase = (t * 5.2) % 1;
        ctx.save();
        ctx.strokeStyle = pal.danger;
        ctx.shadowColor = pal.danger;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3.0;
        for (let k = 0; k < 3; k++) {
          const p = (phase + k / 3) % 1;
          ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85 * inten;
          const lx = 44 + p * 44;
          const rx = 1036 - p * 44;
          ctx.beginPath();
          ctx.moveTo(lx - 12, 888); ctx.lineTo(lx, 910); ctx.lineTo(lx - 12, 932);
          ctx.moveTo(rx + 12, 888); ctx.lineTo(rx, 910); ctx.lineTo(rx + 12, 932);
          ctx.stroke();
        }
        ctx.restore();
      });

      const decelAlpha = st.bootActive ? 0 : smoothstep(0.10, 0.38, inten);
      if (decelAlpha > 0.01) {
        this.withParallaxLayer(ctx, st.motion, st.pDepth.mid, () => {
          ctx.save();
          ctx.globalAlpha = decelAlpha;
          const decelText = st.hl.decelBanner(frame.gLon.toFixed(2));
          this.drawHudText(ctx, decelText, 540, 138, {
            font: typ.kanjiFont,
            size: 21,
            scaleX: 0.90,
            color: st.flashOn ? '#FFFFFF' : '#FF5A60',
            glow: pal.danger,
            glowBlur: 14,
            align: 'center',
            weight: '900',
            glowStrength: gs,
          });
          ctx.restore();
        });
      }
    }
  }

  renderVerticalTopDeckComposited(ctx, frame, track, theme, config, st) {
    const lay = this.getVerticalTopLayout(theme, config);
    const { x, y, w } = lay;
    const h = Math.max(368, lay.deckH + 8);
    const pad = 28;
    const layer = this.getPanelLayer('vTop', w + pad * 2, h + pad * 2);
    const pctx = layer.ctx;
    pctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    pctx.save();
    pctx.translate(pad - x, pad - y);
    this.renderVerticalTopDeck(pctx, frame, track, theme, config, { ...st, opacity: 1 });
    pctx.restore();
    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.drawImage(layer.canvas, x - pad, y - pad);
    ctx.restore();
  }

  renderVerticalTopDeck(ctx, frame, track, theme, config, st) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const isLightPlate = theme.chrome.plateTheme === 'light';
    const lay = this.getVerticalTopLayout(theme, config);
    const { x, y, w } = lay;

    ctx.save();
    ctx.globalAlpha = st.opacity;

    // 1. HEADER ROW (Unit Chip + Pilot Nameplate + Status + NERV/GNSS)
    const unitNum = (config.unitNumber || theme.unitNumber || '00').slice(0, 2).toUpperCase();
    const badgeFg = isLightPlate ? '#0A1638' : '#FFFFFF';
    const badgeH = 50;
    const badgeW = 62;
    ctx.save();
    ctx.fillStyle = pal.badgeBg;
    ctx.fillRect(x, y, badgeW, badgeH);
    ctx.strokeStyle = pal.badgeBg === pal.primary ? 'rgba(255, 255, 255, 0.72)' : pal.primary;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, badgeW, badgeH);
    if (/^\d{2}$/.test(unitNum)) {
      this.drawSevenSegString(
        ctx,
        unitNum,
        x + 8,
        y + 8,
        18,
        34,
        3.6,
        6.5,
        badgeFg,
        isLightPlate ? 'rgba(10,22,56,0.14)' : 'rgba(255,255,255,0.16)',
        pal.primary,
        isLightPlate ? 0 : gs
      );
    } else {
      this.drawHudText(ctx, unitNum, x + badgeW / 2, y + 36, {
        font: typ.numericFont,
        size: 33,
        scaleX: 1,
        color: badgeFg,
        align: 'center',
        halo: false,
      });
    }
    ctx.restore();

    const pilotText = config.pilotLabel || localizeThemeCopy(theme.defaultPilotLabel, config);
    this.drawHudText(ctx, pilotText, x + badgeW + 14, y + 26, {
      font: typ.kanjiFont,
      size: 26,
      scaleX: typ.kanjiScaleX,
      color: pal.primaryBright,
      glow: pal.primary,
      glowBlur: 10,
      weight: '900',
      glowStrength: gs,
    });

    const statusDisplayColor = isLightPlate && st.statusColor === pal.primary ? pal.secondary : st.statusColor;
    this.drawHudText(ctx, `${st.statusEn} // ${st.statusZh}`, x + badgeW + 14, y + 49, {
      font: typ.numericFont,
      size: 18,
      scaleX: 0.96,
      color: statusDisplayColor,
      glow: statusDisplayColor,
      glowBlur: 7,
      weight: '700',
      glowStrength: gs,
    });

    const trackLabel = config.trackLabel || track?.shortName || 'CIRCUIT';
    if (theme.chrome.showNervMark !== false) {
      this.drawNervMark(ctx, x + w - 28, y + 26, 0.82, pal.nervColor);
      this.drawHudText(ctx, trackLabel, x + w - 68, y + 23, {
        font: typ.numericFont,
        size: 17,
        scaleX: 0.96,
        color: isLightPlate ? pal.primaryBright : pal.primary,
        align: 'right',
        weight: '700',
        glowStrength: gs,
      });
      this.drawHudText(ctx, `GNSS ${frame.sats} SAT`, x + w - 68, y + 45, {
        font: typ.monoFont,
        size: 13,
        scaleX: 1,
        color: pal.textDim,
        align: 'right',
        weight: '700',
        glowStrength: gs,
      });
    } else {
      this.drawHudText(ctx, `${theme.copy.mapPrefix} // ${trackLabel}`, x + w, y + 24, {
        font: typ.numericFont,
        size: 17,
        scaleX: 0.96,
        color: isLightPlate ? pal.primaryBright : pal.primary,
        align: 'right',
        weight: '700',
        glowStrength: gs,
      });
      this.drawHudText(ctx, `GNSS ${frame.sats} SAT`, x + w, y + 46, {
        font: typ.monoFont,
        size: 13,
        scaleX: 1,
        color: pal.textDim,
        align: 'right',
        weight: '700',
        glowStrength: gs,
      });
    }

    // Divider line
    ctx.save();
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y + 62);
    ctx.lineTo(x + w, y + 62);
    ctx.stroke();
    ctx.restore();

    // Render modules directly from single-source-of-truth layout geometry
    if (lay.vitalsRect) {
      const vr = lay.vitalsRect;
      this.renderVerticalVitalsStrip(ctx, frame, theme, config, vr.x, vr.y, vr.w, vr.h, st, vr.tallPillar);
    }
    if (lay.mapRect) {
      const mr = lay.mapRect;
      this.renderVerticalMapBox(ctx, frame, track, theme, config, mr.x, mr.y, mr.w, mr.h, st.opacity);
    }
    if (lay.timingRect) {
      const tr = lay.timingRect;
      this.renderVerticalTimingBox(ctx, frame, theme, config, tr.x, tr.y, tr.w, tr.h, st.backdropMode, st.opacity);
    }

    ctx.restore();
  }

  renderVerticalVitalsStrip(ctx, frame, theme, config, x, y, w, h, st, tallPillar = false) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const nodes = this.buildMagiNodes(frame, theme, config, st);

    const gap = 12;
    const cardW = (w - gap * 2) / 3;
    const magiShape = theme.chrome.magiShape || 'octagon';
    const isLightPlate = theme.chrome.plateTheme === 'light';
    const scanA = theme.chrome.scanlineAlpha || 0;

    nodes.forEach((n, idx) => {
      const nx = x + idx * (cardW + gap);
      const cut = 10;
      ctx.save();
      ctx.beginPath();
      if (magiShape === 'pillar' || magiShape === 'card-clean') {
        ctx.rect(nx, y, cardW, h);
      } else {
        ctx.moveTo(nx + cut, y);
        ctx.lineTo(nx + cardW - cut, y);
        ctx.lineTo(nx + cardW, y + cut);
        ctx.lineTo(nx + cardW, y + h - cut);
        ctx.lineTo(nx + cardW - cut, y + h);
        ctx.lineTo(nx + cut, y + h);
        ctx.lineTo(nx, y + h - cut);
        ctx.lineTo(nx, y + cut);
        ctx.closePath();
      }

      if (isLightPlate) {
        ctx.fillStyle = n.state === 'danger' ? 'rgba(255, 31, 58, 0.92)' : (n.state === 'warn' || (n.warnBlend && n.warnBlend > 0.35)) ? 'rgba(214, 255, 0, 0.92)' : pal.panelBg;
      } else if (magiShape === 'pillar') {
        ctx.fillStyle = n.state === 'danger' ? 'rgba(58, 6, 12, 0.92)' : pal.panelBg;
      } else {
        ctx.fillStyle = n.state === 'danger'
          ? 'rgba(72, 8, 14, 0.80)'
          : n.state === 'warn'
            ? 'rgba(255, 168, 28, 0.24)'
            : 'rgba(4, 10, 18, 0.62)';
      }
      ctx.fill();

      if (scanA > 0) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = `rgba(0, 0, 0, ${scanA})`;
        for (let sy = y; sy < y + h; sy += 4) ctx.fillRect(nx, sy, cardW, 1.5);
        ctx.restore();
      }

      if (magiShape === 'pillar') {
        ctx.fillStyle = n.state === 'danger' ? pal.danger : pal.secondary;
        ctx.fillRect(nx, y, cardW, 3);
        ctx.fillRect(nx, y + h - 3, cardW, 3);
        ctx.fillStyle = n.col;
        ctx.fillRect(nx, y + 6, cardW, 1);
      } else if (magiShape === 'card-clean') {
        ctx.strokeStyle = isLightPlate ? pal.panelBorder : 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.fillStyle = isLightPlate && n.state === 'danger' ? '#FFFFFF' : n.col;
        ctx.fillRect(nx, y, 4.5, h);
      } else {
        ctx.strokeStyle = n.col;
        ctx.lineWidth = n.state === 'ok' ? 1.5 : 2.0;
        ctx.stroke();
      }

      const idCol = isLightPlate ? (n.state === 'danger' ? '#FFFFFF' : '#0A1638') : (n.state === 'danger' ? '#FFE6E8' : n.col);
      const valCol = isLightPlate ? (n.state === 'danger' ? '#FFFFFF' : '#0A1638') : '#FFFFFF';

      if (tallPillar) {
        this.drawHudText(ctx, n.id, nx + cardW / 2, y + 22, {
          font: typ.labelFont || typ.numericFont,
          size: 14,
          scaleX: 0.96,
          color: idCol,
          align: 'center',
          halo: !isLightPlate,
          weight: '700',
        });
        const maxTallValW = cardW - 24;
        ctx.font = `700 40px ${typ.numericFont}`;
        const rawTallW = ctx.measureText(n.val).width || 1;
        const tallSize = Math.max(24, Math.round(40 * Math.min(1, (maxTallValW / rawTallW) * 1.05)));
        ctx.font = `700 ${tallSize}px ${typ.numericFont}`;
        const tallScaleX = Math.max(0.65, Math.min(0.96, maxTallValW / Math.max(1, ctx.measureText(n.val).width)));
        this.drawHudText(ctx, n.val, nx + cardW / 2, y + (tallSize < 34 ? 59 : 62), {
          font: typ.numericFont,
          size: tallSize,
          scaleX: tallScaleX,
          color: valCol,
          glow: isLightPlate ? null : n.col,
          glowBlur: 8,
          align: 'center',
          halo: !isLightPlate,
          weight: '700',
          glowStrength: gs,
        });
        this.drawHudText(ctx, n.label, nx + cardW / 2, y + 86, {
          font: typ.labelFont || typ.kanjiFont,
          size: 13,
          scaleX: 0.9,
          color: idCol,
          align: 'center',
          halo: !isLightPlate,
          weight: '700',
        });
      } else {
        // Sleek horizontal compact pill: Left node ID + label, Right bold telemetry value (auto-fitted!)
        this.drawHudText(ctx, n.id, nx + 14, y + 20, {
          font: typ.labelFont || typ.numericFont,
          size: 13,
          scaleX: 0.95,
          color: idCol,
          halo: !isLightPlate,
          weight: '700',
        });
        this.drawHudText(ctx, n.label, nx + 14, y + 38, {
          font: typ.labelFont || typ.kanjiFont,
          size: 12,
          scaleX: 0.88,
          color: isLightPlate ? (n.state === 'danger' ? 'rgba(255,255,255,0.88)' : (pal.textOnLight || '#1E3A8A')) : pal.textDim,
          halo: !isLightPlate,
          weight: '700',
        });
        const maxPillValW = Math.max(82, cardW * 0.50);
        ctx.font = `700 32px ${typ.numericFont}`;
        const rawPillW = ctx.measureText(n.val).width || 1;
        const pillSize = Math.max(20, Math.round(32 * Math.min(1, (maxPillValW / rawPillW) * 1.06)));
        ctx.font = `700 ${pillSize}px ${typ.numericFont}`;
        const pillScaleX = Math.max(0.64, Math.min(0.96, maxPillValW / Math.max(1, ctx.measureText(n.val).width)));
        this.drawHudText(ctx, n.val, nx + cardW - 14, y + (pillSize < 26 ? 33 : 35), {
          font: typ.numericFont,
          size: pillSize,
          scaleX: pillScaleX,
          color: valCol,
          glow: isLightPlate ? null : n.col,
          glowBlur: 8,
          align: 'right',
          halo: !isLightPlate,
          weight: '700',
          glowStrength: gs,
        });
      }
      ctx.restore();
    });
  }

  renderVerticalMapBox(ctx, frame, track, theme, config, mapX, mapY, mapW, mapH, opacity) {
    const pal = theme.palette;
    const gs = theme.chrome.glowStrength;
    const thermalMap = config.thermalMap !== false;
    const map3d = this._spatialMap3d !== false;

    ctx.save();
    this.ensureTrackProjection(track, mapX, mapY, mapW, mapH);

    const rawCx = mapX + mapW * 0.5;
    const rawCy = mapY + mapH * 0.5;
    const isoScale = Math.min(mapW, mapH) * 0.42;
    const mcx = mapX + mapW * 0.5;
    const mcy = mapY + mapH * 0.5 + (map3d ? 14 : 0);

    const gLatTilt = this._motion?.gLatEff ?? frame.gLat ?? 0;
    const gLonTilt = this._motion?.gLonEff ?? frame.gLon ?? 0;
    const yawRad = ((-18 + Math.tanh(gLatTilt / 1.3) * 6.5) * Math.PI) / 180;
    const pitchRad = ((57 - Math.tanh(gLonTilt / 1.3) * 4.2) * Math.PI) / 180;
    const rollTiltRad = (Math.tanh(gLatTilt / 1.3) * 3.8 * Math.PI) / 180;
    const cosY = Math.cos(yawRad), sinY = Math.sin(yawRad);
    const cosP = Math.cos(pitchRad), sinP = Math.sin(pitchRad);
    const cosR = Math.cos(rollTiltRad), sinR = Math.sin(rollTiltRad);
    const camDist = 3.25;
    const focal = Math.min(mapW, mapH) * 1.28;
    const zTrack = 0.16;

    const project3D = (u, v, z = 0) => {
      if (!map3d) return { x: rawCx + u * isoScale, y: rawCy + v * isoScale, k: 1 };
      const xr = u * cosY - v * sinY;
      const yr = u * sinY + v * cosY;
      const xrg = xr * cosR - z * sinR;
      const zg = xr * sinR + z * cosR;
      const depth = Math.max(0.8, camDist - yr * sinP - zg * cosP);
      const k = focal / depth;
      return { x: mcx + xrg * k, y: mcy + (yr * cosP - zg * sinP) * k, k: k / (focal / camDist) };
    };
    const toUV = (px, py) => ({ u: (px - rawCx) / isoScale, v: (py - rawCy) / isoScale });

    if (this.mapPoints.length > 2) {
      ctx.beginPath();
      ctx.rect(mapX - 10, mapY - 8, mapW + 20, mapH + 16);
      ctx.clip();

      const uvPoints = this.mapPoints;
      const trackPts = uvPoints.map((p) => ({
        ...project3D(p.u, p.v, map3d ? zTrack : 0),
        speedKph: p.speedKph,
        gLon: p.gLon,
      }));

      if (map3d) {
        ctx.save();
        const gridLim = 1.12;
        const c00 = project3D(-gridLim, -gridLim, 0);
        const c10 = project3D(gridLim, -gridLim, 0);
        const c11 = project3D(gridLim, gridLim, 0);
        const c01 = project3D(-gridLim, gridLim, 0);
        ctx.beginPath();
        ctx.moveTo(c00.x, c00.y); ctx.lineTo(c10.x, c10.y); ctx.lineTo(c11.x, c11.y); ctx.lineTo(c01.x, c01.y);
        ctx.closePath();
        ctx.fillStyle = pal.primary;
        ctx.globalAlpha = 0.07 * opacity;
        ctx.fill();
        ctx.strokeStyle = pal.primary;
        ctx.globalAlpha = 0.36 * opacity;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.lineWidth = 0.85;
        ctx.globalAlpha = 0.20 * opacity;
        ctx.beginPath();
        for (let i = 1; i < 4; i++) {
          const val = -gridLim + (i / 4) * (gridLim * 2);
          const a = project3D(-gridLim, val, 0), b = project3D(gridLim, val, 0);
          const c = project3D(val, -gridLim, 0), d = project3D(val, gridLim, 0);
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y);
        }
        ctx.stroke();

        const groundPts = uvPoints.map((p) => project3D(p.u, p.v, 0));
        ctx.beginPath();
        groundPts.forEach((q, idx) => (idx === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
        ctx.closePath();
        ctx.strokeStyle = pal.primary;
        ctx.globalAlpha = 0.26 * opacity;
        ctx.lineWidth = 2.4;
        ctx.stroke();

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
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      trackPts.forEach((q, idx) => (idx === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
      ctx.closePath();
      ctx.strokeStyle = 'rgba(0, 8, 18, 0.50)';
      ctx.lineWidth = 5.4;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = pal.primary;
      ctx.globalAlpha = 0.55 * opacity;
      ctx.lineWidth = 3.2;
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 7 * gs;
      ctx.stroke();
      ctx.restore();

      if (thermalMap) {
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

      // Live car beacon
      if (this.project && Number.isFinite(frame.lat) && Number.isFinite(frame.lon)) {
        const rawCar = this.project(frame.lat, frame.lon);
        const uv = toUV(rawCar.x, rawCar.y);
        const carPt = project3D(uv.u, uv.v, map3d ? zTrack : 0);
        if (map3d) {
          const carBase = project3D(uv.u, uv.v, 0);
          const beamTop = project3D(uv.u, uv.v, zTrack + 0.30);
          ctx.save();
          ctx.strokeStyle = pal.danger;
          ctx.globalAlpha = 0.72 * opacity;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(carBase.x, carBase.y);
          ctx.lineTo(beamTop.x, beamTop.y);
          ctx.stroke();
          ctx.restore();
        }
        ctx.save();
        ctx.beginPath();
        ctx.arc(carPt.x, carPt.y, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = pal.danger;
        ctx.shadowColor = pal.danger;
        ctx.shadowBlur = 12 * gs;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(carPt.x, carPt.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  renderVerticalTimingBox(ctx, frame, theme, config, tx, ty, tw, th, backdropMode, opacity) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const hl = getHudLocale(config);
    const showLapHold = config.lapHoldFx !== false;
    const showSectors = config.showSectors !== false;
    const hold = showLapHold && frame.lapHold && frame.lapHold.ageSec < 4.0 ? frame.lapHold : null;

    let lapLabel = frame.lapNumber > 0 ? hl.currentLap(frame.lapNumber) : hl.outLap;
    let labelColor = pal.textDim;
    let timerLit = pal.primaryBright;
    let timerGlow = pal.primary;
    let lapStr = frame.lapNumber > 0 ? formatLapTime(frame.lapTimeSec) : '00:00.000';

    const isPbHold = Boolean(hold && hold.isNewBest);
    const pbFlashHigh = isPbHold && hold.ageSec < 2.4 ? Math.sin(hold.ageSec * Math.PI * 6.0) > -0.1 : true;

    if (hold) {
      lapStr = formatLapTime(hold.durationSec);
      if (hold.isNewBest) {
        lapLabel = hl.newRecord(hold.lapNumber);
        labelColor = '#E7AFFF';
        timerLit = pbFlashHigh ? '#FFFFFF' : '#DDA0FF';
        timerGlow = '#D46CFF';
      } else {
        lapLabel = hl.lapFinished(hold.lapNumber);
        labelColor = pal.accentYellow;
        timerLit = '#FFF8D6';
        timerGlow = pal.accentYellow;
      }
    }

    const isLightTiming = theme.chrome.plateTheme === 'light';
    const isMonolithPill = theme.chrome.magiShape === 'pillar';
    const timingDimCol = isLightTiming ? (pal.textOnLight || '#1E3A8A') : pal.textDim;

    ctx.save();
    if (isLightTiming) {
      ctx.fillStyle = isPbHold ? 'rgba(246, 236, 255, 0.94)' : pal.panelBg;
      ctx.fillRect(tx, ty, tw, th);
      ctx.strokeStyle = isPbHold ? '#9D4EDD' : pal.panelBorder;
      ctx.lineWidth = isPbHold ? 2.2 : 1.6;
      ctx.strokeRect(tx, ty, tw, th);
      ctx.fillStyle = isPbHold ? '#9D4EDD' : pal.primary;
      ctx.fillRect(tx, ty, tw, isPbHold ? 4 : 3.5);
    } else if (isPbHold) {
      const pbFadeOut = hold.ageSec > 3.45 ? clamp01((3.95 - hold.ageSec) / 0.5) : 1;
      const scGrad = ctx.createLinearGradient(tx, ty, tx, ty + th);
      scGrad.addColorStop(0, `rgba(42, 12, 78, ${(0.80 * pbFadeOut).toFixed(3)})`);
      scGrad.addColorStop(0.85, `rgba(22, 8, 44, ${(0.64 * pbFadeOut).toFixed(3)})`);
      scGrad.addColorStop(1, `rgba(12, 5, 24, ${(0.30 * pbFadeOut).toFixed(3)})`);
      ctx.fillStyle = scGrad;
      ctx.fillRect(tx, ty, tw, th);
      ctx.strokeStyle = '#D87CFF';
      ctx.shadowColor = '#D46CFF';
      ctx.shadowBlur = 12 * gs;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + tw, ty);
      ctx.moveTo(tx, ty + th);
      ctx.lineTo(tx + tw, ty + th);
      ctx.stroke();
    } else if (isMonolithPill) {
      ctx.fillStyle = pal.panelBg;
      ctx.fillRect(tx, ty, tw, th);
      ctx.fillStyle = pal.secondary;
      ctx.fillRect(tx, ty, tw, 2.5);
      ctx.fillRect(tx, ty + th - 2.5, tw, 2.5);
    } else if (backdropMode === 'none' && theme.chrome.floatingScrim !== false) {
      const scGrad = ctx.createLinearGradient(tx, ty, tx, ty + th);
      scGrad.addColorStop(0, 'rgba(3, 7, 15, 0.62)');
      scGrad.addColorStop(0.85, 'rgba(3, 7, 15, 0.48)');
      scGrad.addColorStop(1, 'rgba(3, 7, 15, 0.18)');
      ctx.fillStyle = scGrad;
      ctx.fillRect(tx, ty, tw, th);
    }
    ctx.restore();

    const ix = tx + 14;
    const iw = tw - 28;

    this.drawHudText(ctx, lapLabel, ix, ty + 20, {
      font: typ.labelFont || typ.kanjiFont,
      size: 16,
      scaleX: typ.labelFont ? 0.96 : 0.88,
      color: isLightTiming ? (isPbHold ? '#7B2CBF' : (hold ? '#B45309' : pal.primary)) : labelColor,
      glow: isLightTiming ? null : (hold ? timerGlow : null),
      glowBlur: isPbHold ? 11 : 8,
      weight: '900',
      halo: !isLightTiming,
      glowStrength: gs,
    });

    // Scale 7-segment timer width cleanly to fit iw (flashes on NEW RECORD PB!)
    const segDigitW = Math.min(28, Math.floor((iw - 62) / 9.2));
    const segDigitH = Math.round(segDigitW * 1.92);
    ctx.save();
    if (isPbHold && !pbFlashHigh) {
      ctx.globalAlpha = opacity * 0.52;
    }
    this.drawSevenSegString(
      ctx,
      lapStr,
      ix,
      ty + 30,
      segDigitW,
      segDigitH,
      Math.max(4.4, segDigitW * 0.19),
      Math.max(6.5, segDigitW * 0.28),
      isLightTiming ? (isPbHold ? (pbFlashHigh ? '#7B2CBF' : '#B57EDC') : '#0A1638') : timerLit,
      isLightTiming ? 'rgba(18, 72, 232, 0.10)' : (isPbHold ? 'rgba(216, 124, 255, 0.16)' : pal.unlitSeg),
      timerGlow,
      isLightTiming ? 0 : (isPbHold ? gs * (pbFlashHigh ? 1.45 : 0.8) : gs)
    );
    ctx.restore();

    // BEST + DELTA compact two-column telemetry row
    const rowY = ty + 38 + segDigitH + 22;
    const bestStr = isPbHold
      ? (hold.prevBestSec ? formatLapTime(hold.prevBestSec) : 'SESSION PB')
      : (frame.bestLapSec ? formatLapTime(frame.bestLapSec) : '--:--.---');
    const hasDelta = hold ? Boolean(frame.hasDelta) : Boolean(frame.hasLiveDelta ?? frame.hasDelta);
    const dSec = hasDelta ? (hold ? frame.deltaSec : (frame.liveDeltaSec ?? frame.deltaSec)) : 0;
    const dCol = !hasDelta ? timingDimCol : isPbHold ? (isLightTiming ? '#7B2CBF' : '#E7AFFF') : (dSec <= 0 ? pal.magiOk : pal.danger);
    const displayLapNum = hold ? hold.lapNumber : frame.lapNumber;
    const dText = hasDelta ? formatDeltaSeconds(dSec) : displayLapNum === 1 ? 'BASE LAP' : '±0.00s';

    this.drawHudText(ctx, isPbHold ? 'PREV BEST' : 'BEST', ix, rowY - 18, {
      font: typ.numericFont,
      size: 13,
      scaleX: 0.96,
      color: timingDimCol,
      weight: '700',
      halo: !isLightTiming,
    });
    this.drawHudText(ctx, bestStr, ix, rowY + 8, {
      font: typ.numericFont,
      size: 28,
      scaleX: 0.98,
      color: isLightTiming ? '#0A1638' : pal.primary,
      glow: isLightTiming ? null : pal.primary,
      glowBlur: 7,
      weight: '700',
      halo: !isLightTiming,
      glowStrength: gs,
    });

    this.drawHudText(ctx, 'DELTA', ix + iw, rowY - 18, {
      font: typ.numericFont,
      size: 13,
      scaleX: 0.96,
      color: timingDimCol,
      align: 'right',
      weight: '700',
      halo: !isLightTiming,
    });
    this.drawHudText(ctx, dText, ix + iw, rowY + 8, {
      font: typ.numericFont,
      size: 28,
      scaleX: 0.98,
      color: dCol,
      glow: hasDelta && !isLightTiming ? dCol : null,
      glowBlur: 8,
      align: 'right',
      weight: '700',
      halo: !isLightTiming,
      glowStrength: gs,
    });

    // Delta bar
    const barY = rowY + 18;
    const barH = 9;
    ctx.save();
    ctx.fillStyle = isLightTiming ? 'rgba(18, 72, 232, 0.14)' : 'rgba(0, 0, 0, 0.58)';
    ctx.fillRect(ix, barY, iw, barH);
    ctx.strokeStyle = isLightTiming ? 'rgba(18, 72, 232, 0.34)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(ix, barY, iw, barH);
    const midX = ix + iw / 2;
    const normDelta = Math.max(-1, Math.min(1, dSec / 2.0));
    if (hasDelta && Math.abs(normDelta) > 0.01) {
      const fillW = Math.abs(normDelta) * (iw / 2);
      ctx.fillStyle = dCol;
      if (normDelta < 0) ctx.fillRect(midX - fillW, barY, fillW, barH);
      else ctx.fillRect(midX, barY, fillW, barH);
    }
    ctx.fillStyle = isLightTiming ? '#0A1638' : '#FFFFFF';
    ctx.fillRect(midX - 1.5, barY - 2, 3, barH + 4);
    ctx.restore();

    // Lap History Pills (fit cleanly inside th)
    if (showSectors && th >= 170) {
      const sy = barY + 16;
      const doneLaps = frame.completedLaps || [];
      if (doneLaps.length > 0 && sy + 22 <= ty + th - 4) {
        const visible = doneLaps.slice(-3);
        const pillGap = 6;
        const pillW = Math.floor((iw - pillGap * 2) / 3);
        const pillH = 22;
        const fmtShort = (sec) => {
          const totalCs = Math.max(0, Math.round(sec * 100));
          const m = Math.floor(totalCs / 6000);
          const remCs = totalCs - m * 6000;
          return `${m}:${String(Math.floor(remCs / 100)).padStart(2, '0')}.${String(remCs % 100).padStart(2, '0')}`;
        };
        visible.forEach((lapItem, idx) => {
          const px = ix + idx * (pillW + pillGap);
          const isBest = lapItem.isBestSoFar;
          const pillFill = isLightTiming
            ? (isBest ? pal.primary : 'rgba(18, 72, 232, 0.10)')
            : isMonolithPill
              ? (isBest ? 'rgba(46, 36, 15, 0.90)' : 'rgba(10, 9, 12, 0.82)')
              : (isBest ? 'rgba(12, 46, 30, 0.82)' : 'rgba(4, 10, 20, 0.72)');
          const borderCol = isLightTiming
            ? (isBest ? pal.primary : 'rgba(18, 72, 232, 0.36)')
            : isMonolithPill
              ? (isBest ? pal.secondary : 'rgba(200, 164, 86, 0.32)')
              : (isBest ? pal.magiOk : 'rgba(255, 255, 255, 0.28)');
          const lapNumCol = isLightTiming ? (isBest ? '#D6FF00' : timingDimCol) : isMonolithPill ? (isBest ? pal.secondary : pal.textDim) : (isBest ? pal.magiOk : pal.textDim);
          const textCol = isLightTiming ? (isBest ? '#FFFFFF' : '#0A1638') : isMonolithPill ? (isBest ? '#FFF2CC' : pal.primaryBright) : (isBest ? '#D8FFE9' : pal.primaryBright);

          ctx.save();
          ctx.fillStyle = pillFill;
          ctx.fillRect(px, sy, pillW, pillH);
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = isBest ? 1.5 : 1.0;
          ctx.strokeRect(px, sy, pillW, pillH);
          this.drawHudText(ctx, `L${lapItem.lapNumber}`, px + 5, sy + 16, {
            font: typ.numericFont,
            size: 13,
            scaleX: 0.96,
            color: lapNumCol,
            weight: '700',
            halo: false,
          });
          this.drawHudText(ctx, `${fmtShort(lapItem.durationSec)}${isBest ? '★' : ''}`, px + pillW - 5, sy + 16, {
            font: typ.numericFont,
            size: 14,
            scaleX: 0.96,
            color: textCol,
            align: 'right',
            weight: '700',
            halo: false,
          });
          ctx.restore();
        });
      }
    }
  }

  renderVerticalEmergencyBanner(ctx, frame, theme, alertTemp, flashOn, isPreview, envelope, tempUnit, by, emergencyInfo = null) {
    const env = clamp01(envelope);
    if (env <= 0.005) return;
    const bw = 540;
    const bh = 72;
    const bx = Math.round(540 - bw / 2);
    const cy = by + bh / 2;
    const typ = theme.typography;
    const t = frame.videoTimeSec;

    const easeOut = 1 - Math.pow(1 - env, 3);
    const scaleY = 0.08 + 0.92 * easeOut;
    const scaleX = 0.80 + 0.20 * easeOut;
    const alpha = Math.min(1, env * 1.45);

    const hc = Array.isArray(theme.chrome.hazardColors) && theme.chrome.hazardColors.length >= 4
      ? theme.chrome.hazardColors
      : ['#110202', '#FF1E26', '#FFFFFF', '#FFDD44'];
    const [hzBg, hzStripe, hzText, hzAccent] = hc;
    const hasCustomHz = Array.isArray(theme.chrome.hazardColors) && theme.chrome.hazardColors.length >= 4;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(540, cy);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-540, -cy);

    ctx.fillStyle = hasCustomHz ? (flashOn ? lerpHex(hzBg, hzStripe, 0.34) : hzBg) : (flashOn ? 'rgba(138, 8, 12, 0.90)' : 'rgba(20, 4, 6, 0.86)');
    ctx.fillRect(bx, by, bw, bh);

    const stripH = 7;
    const pitch = 20;
    const scrollTop = (t * 88) % pitch;
    const scrollBot = (-(t * 88) % pitch + pitch) % pitch;
    for (const [sy, sc] of [[by, scrollTop], [by + bh - stripH, scrollBot]]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, sy, bw, stripH);
      ctx.clip();
      ctx.fillStyle = hzStripe;
      ctx.fillRect(bx, sy, bw, stripH);
      ctx.strokeStyle = hzBg;
      ctx.lineWidth = 8;
      ctx.beginPath();
      for (let sx = bx - pitch * 2 + sc; sx < bx + bw + pitch * 2; sx += pitch) {
        ctx.moveTo(sx, sy - 1);
        ctx.lineTo(sx - 9, sy + stripH + 1);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = hzStripe;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    const titleStr = String(theme.copy.emergencyTitle || '非常事態');
    const isLatinTitle = /^[\x20-\x7E]+$/.test(titleStr);
    const rawHotTemp = Number.isFinite(emergencyInfo?.currentTemp)
      ? emergencyInfo.currentTemp
      : Number.isFinite(frame.coolantC)
        ? frame.coolantC
        : alertTemp;
    const displayTemp = isPreview ? Math.max(rawHotTemp, alertTemp + 3) : rawHotTemp;
    const tempStr = fmtTempVal(displayTemp, tempUnit);
    const hl = this._hl || HUD_LOCALE['zh-Hant'];
    const kickerStr = isPreview ? hl.emergPreview : (theme.copy.emergencyKicker || 'MAGI WARNING // EMERGENCY');
    const isOilAlert = !isPreview && emergencyInfo?.source === 'oil';
    const emergSub = isOilAlert
      ? hl.oilEmergSub
      : localizeThemeCopy(theme.copy.emergencySub, { hudLang: hl === HUD_LOCALE.ja ? 'ja' : 'zh-Hant' });

    this.drawHudText(ctx, titleStr, bx + 16, by + 37, {
      font: typ.kanjiFont,
      size: isLatinTitle ? 24 : 30,
      scaleX: isLatinTitle ? 0.80 : 0.84,
      color: hzText,
      glow: hzStripe,
      glowBlur: 10,
      baseline: 'middle',
      weight: '900',
    });
    this.drawHudText(ctx, kickerStr, bx + 178, by + 28, {
      font: typ.numericFont,
      size: 13,
      scaleX: 0.94,
      color: hzAccent,
      weight: '700',
    });
    this.drawHudText(ctx, emergSub, bx + 178, by + 48, {
      font: typ.labelFont || typ.kanjiFont,
      size: 14,
      scaleX: 0.86,
      color: hzText,
      weight: '800',
    });
    this.drawHudText(ctx, tempStr, bx + bw - 16, by + 38, {
      font: typ.numericFont,
      size: 32,
      scaleX: 0.94,
      color: hzText,
      glow: hzStripe,
      glowBlur: 10,
      align: 'right',
      baseline: 'middle',
      weight: '700',
    });
    ctx.restore();
  }

  renderVerticalBottomDeckComposited(ctx, frame, theme, config, st) {
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const sidePad = Math.max(44, Math.round(64 + vt * 20 + m.sideX * 0.6));
    const x = sidePad;
    const w = 1080 - sidePad * 2;
    const y = Math.round(1234 + vt * 6 + m.botY);
    const h = 386;
    const pad = 30;
    const layer = this.getPanelLayer('vBot', w + pad * 2, h + pad * 2);
    const pctx = layer.ctx;
    pctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    pctx.save();
    pctx.translate(pad - x, pad - y);
    this.renderVerticalBottomDeck(pctx, frame, theme, config, { ...st, opacity: 1 });
    pctx.restore();
    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.drawImage(layer.canvas, x - pad, y - pad);
    ctx.restore();
  }

  renderVerticalBottomDeck(ctx, frame, theme, config, st) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const vt = this._visorT || 0;
    const m = this._mount || { topY: 0, botY: 0, sideX: 0 };
    const sidePad = Math.max(44, Math.round(64 + vt * 20 + m.sideX * 0.6));
    const x = sidePad;
    const w = 1080 - sidePad * 2;
    const y = Math.round(1234 + vt * 6 + m.botY);
    const h = 382;

    if (st.backdropMode !== 'none') {
      this.drawZoneBackdrop(ctx, x - 8, y - 10, w + 16, h + 16, 18, theme, st.backdropMode, st.opacity);
    } else if (theme.chrome.floatingScrim !== false) {
      ctx.save();
      ctx.globalAlpha = st.opacity;
      const g = ctx.createLinearGradient(x, y - 18, x, y + h + 18);
      g.addColorStop(0, 'rgba(3, 7, 15, 0.14)');
      g.addColorStop(0.20, 'rgba(3, 7, 15, 0.62)');
      g.addColorStop(0.88, 'rgba(3, 7, 15, 0.72)');
      g.addColorStop(1, 'rgba(3, 7, 15, 0.18)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 10, y - 14, w + 20, h + 28);
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = st.opacity;

    const ch = frame.channels || {};
    const hasRpm = ch.hasRpm !== false;
    const hasGear = ch.hasGear !== false;
    const speedUnit = config.speedUnit || 'kph';

    // 1. FULL-WIDTH THEME-STYLED RPM BAR (y .. y+26)
    const rpmBarX = x;
    const rpmBarY = y;
    const rpmBarW = w;
    const rpmBarH = 26;
    const rpmStyle = theme.chrome.rpmBarStyle || 'segments';
    const isCrtTicks = rpmStyle === 'crt-ticks';
    const isTwinBlade = rpmStyle === 'twin-blade';
    const isChevron = rpmStyle === 'chevron';
    const effCount = isCrtTicks ? 56 : 28;
    const segGap = isCrtTicks ? 3 : 5;
    const segW = (rpmBarW - segGap * (effCount - 1)) / effCount;
    const rpmFrac = hasRpm ? Math.min(1, Math.max(0, (frame.rpm - 1200) / Math.max(1000, st.redlineRpm - 1200))) : 0;
    const litCount = Math.round(rpmFrac * effCount);
    const boostGlow = 1 + st.thrIntensity * 0.45;
    const blurAmt = 8 * gs * boostGlow;

    const addSegShape = (idx) => {
      const sx = rpmBarX + idx * (segW + segGap);
      if (isChevron) {
        const skew = 8;
        ctx.moveTo(sx + skew, rpmBarY);
        ctx.lineTo(sx + segW + skew, rpmBarY);
        ctx.lineTo(sx + segW, rpmBarY + rpmBarH);
        ctx.lineTo(sx, rpmBarY + rpmBarH);
        ctx.closePath();
      } else {
        ctx.rect(sx, rpmBarY, segW, rpmBarH);
      }
    };

    ctx.save();
    if (st.isOverRev && st.flashOn) {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFFFFF';
      ctx.shadowBlur = blurAmt;
      ctx.beginPath();
      for (let i = 0; i < effCount; i++) addSegShape(i);
      ctx.fill();
    } else if (isTwinBlade) {
      const half = Math.floor(effCount / 2);
      const litHalf = Math.round(rpmFrac * half);
      ctx.beginPath();
      for (let k = litHalf; k < half; k++) { addSegShape(k); addSegShape(effCount - 1 - k); }
      ctx.fillStyle = pal.unlitSeg;
      ctx.fill();
      for (const band of [
        { col: pal.primary, lo: 0, hi: 0.68 },
        { col: pal.accentYellow, lo: 0.68, hi: 0.86 },
        { col: pal.danger, lo: 0.86, hi: 1.01 },
      ]) {
        ctx.beginPath();
        let any = false;
        for (let k = 0; k < litHalf; k++) {
          const frac = (k + 1) / half;
          if (frac > band.lo && frac <= band.hi) {
            addSegShape(k); addSegShape(effCount - 1 - k); any = true;
          }
        }
        if (any) {
          ctx.fillStyle = band.col;
          ctx.shadowColor = band.col;
          ctx.shadowBlur = blurAmt;
          ctx.fill();
        }
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = pal.danger;
      ctx.fillRect(rpmBarX + rpmBarW / 2 - 1.5, rpmBarY - 3, 3, rpmBarH + 6);
    } else {
      ctx.beginPath();
      for (let i = litCount; i < effCount; i++) if ((i + 1) / effCount <= 0.88) addSegShape(i);
      ctx.fillStyle = pal.unlitSeg;
      ctx.fill();
      ctx.beginPath();
      for (let i = litCount; i < effCount; i++) if ((i + 1) / effCount > 0.88) addSegShape(i);
      ctx.fillStyle = 'rgba(255, 30, 38, 0.24)';
      ctx.fill();
      const baseLitCol = theme.chrome.rpmBaseColor || pal.primary;
      for (const band of [
        { col: baseLitCol, lo: 0, hi: 0.72 },
        { col: pal.accentYellow, lo: 0.72, hi: 0.88 },
        { col: pal.danger, lo: 0.88, hi: 1.01 },
      ]) {
        ctx.beginPath();
        let any = false;
        for (let i = 0; i < litCount; i++) {
          const frac = (i + 1) / effCount;
          if (frac > band.lo && frac <= band.hi) { addSegShape(i); any = true; }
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

    // 2. THREE-COLUMN INSTRUMENT ROW (layout depends on vLayout!)
    const rowY = y + 42;
    const rowH = 312;
    const colGap = 16;

    let gearRect, speedRect, radarRect;
    if (st.vLayout === 'sniper-dual') {
      // SYMMETRICAL SNIPER COMPOSITION: Speed Left | Reticle Gear CENTER | G-Radar Right!
      const gw = 224;
      const sideW = Math.floor((w - gw - colGap * 2) / 2);
      speedRect = { x, y: rowY, w: sideW, h: rowH };
      gearRect = { x: x + sideW + colGap, y: rowY, w: gw, h: rowH };
      radarRect = { x: x + sideW + colGap + gw + colGap, y: rowY, w: w - sideW - gw - colGap * 2, h: rowH };
    } else {
      // CLASSIC DRIVER COCKPIT: Giant Gear Left | Speed + Pedals Center | G-Radar Right!
      const gw = 216;
      const rw = 324;
      const sw = w - gw - rw - colGap * 2;
      gearRect = { x, y: rowY, w: gw, h: rowH };
      speedRect = { x: x + gw + colGap, y: rowY, w: sw, h: rowH };
      radarRect = { x: x + gw + colGap + sw + colGap, y: rowY, w: rw, h: rowH };
    }

    // --- GEAR HOUSING (Full Theme Structural Styling!) ---
    this.renderVerticalGearBox(ctx, frame, theme, config, gearRect, st, hasGear, boostGlow);

    // --- SPEED + RPM + PEDALS + 5s TRACE ---
    const { x: mx, y: my, w: mw, h: mh } = speedRect;
    const hl = st.hl;
    this.drawHudText(ctx, hl.speedLabel, mx, my + 16, {
      font: typ.labelFont || typ.kanjiFont,
      size: 14,
      scaleX: 0.94,
      color: pal.textDim,
      weight: '800',
    });
    this.drawHudText(ctx, hl.rpmLabel, mx + mw, my + 16, {
      font: typ.labelFont || typ.kanjiFont,
      size: 14,
      scaleX: 0.94,
      color: pal.textDim,
      align: 'right',
      weight: '800',
    });

    const spdVal = fmtSpeedVal(frame.speedKph, speedUnit);
    const spdStr = String(spdVal);
    this.drawHudText(ctx, spdStr, mx, my + 86, {
      font: typ.numericFont,
      size: 84,
      scaleX: 0.98,
      color: pal.primaryBright,
      glow: pal.primary,
      glowBlur: 10 * boostGlow,
      weight: '700',
      glowStrength: gs,
      chromaShift: st.chromaShift * 0.7,
    });
    const spdVKey = `84|${typ.numericFont}|${spdStr}`;
    let spdWidth = this.speedWidthCache.get(spdVKey);
    if (spdWidth === undefined) {
      ctx.save();
      ctx.font = `700 84px ${typ.numericFont}`;
      spdWidth = ctx.measureText(spdStr).width * 0.98;
      ctx.restore();
      if (this.speedWidthCache.size > 512) this.speedWidthCache.clear();
      this.speedWidthCache.set(spdVKey, spdWidth);
    }
    this.drawHudText(ctx, speedUnit === 'mph' ? 'MPH' : 'KM/H', mx + Math.min(mw - 120, Math.round(spdWidth) + 8), my + 84, {
      font: typ.numericFont,
      size: 20,
      scaleX: 1,
      color: theme.chrome.plateTheme === 'light' ? pal.secondary : pal.primary,
      weight: '700',
    });

    this.drawHudText(ctx, hasRpm ? String(Math.round(frame.rpm)) : '--', mx + mw, my + 78, {
      font: typ.numericFont,
      size: 46,
      scaleX: 0.98,
      color: st.isOverRev ? pal.danger : pal.primaryBright,
      glow: st.isOverRev ? pal.danger : pal.primary,
      glowBlur: 8,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    // Throttle & Brake bars
    const hasThrottle = ch.hasThrottle !== false;
    this.drawPedalBar(ctx, mx, my + 106, mw, hl.thrLabel, hasThrottle ? frame.throttlePct : 0, pal.throttle, theme, st.thrIntensity, !hasThrottle);
    this.drawPedalBar(ctx, mx, my + 136, mw, hl.brkLabel, frame.brakePct, pal.brake, theme, st.brkIntensity, false);

    // 5s Pedal Input Trace (matches 16:9 shaded telemetry waveform + grid + live endpoint dots!)
    const traceY = my + 178;
    const traceH = mh - 182;
    this.drawHudText(ctx, hl.traceLabel, mx, traceY - 6, {
      font: typ.labelFont || typ.kanjiFont,
      size: 12,
      scaleX: 0.92,
      color: pal.textDim,
      weight: '700',
    });
    ctx.save();
    ctx.fillStyle = 'rgba(3, 8, 16, 0.56)';
    ctx.fillRect(mx, traceY, mw, traceH);
    ctx.strokeStyle = st.brkIntensity > 0.45 ? pal.danger : pal.panelBorder;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(mx, traceY, mw, traceH);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(mx, traceY + traceH / 2);
    ctx.lineTo(mx + mw, traceY + traceH / 2);
    for (let s = 1; s < 5; s++) {
      const gxLine = mx + (mw * s) / 5;
      ctx.moveTo(gxLine, traceY);
      ctx.lineTo(gxLine, traceY + traceH);
    }
    ctx.stroke();

    const hist = frame.traceHistory || [];
    if (hist.length > 1) {
      const drawTraceChannel = (getter, col, fillAlpha, blur) => {
        let lastX = mx + mw;
        let lastY = traceY + traceH - 5;
        ctx.beginPath();
        for (let i = 0; i < hist.length; i++) {
          const p = hist[i];
          const px = mx + mw * (1 - p.ageSec / 5.0);
          const py = traceY + traceH - (getter(p) / 100) * (traceH - 10) - 5;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
          lastX = px;
          lastY = py;
        }
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6;
        ctx.shadowColor = col;
        ctx.shadowBlur = blur * gs;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.lineTo(mx + mw, traceY + traceH - 2);
        ctx.lineTo(mx + mw * (1 - hist[0].ageSec / 5.0), traceY + traceH - 2);
        ctx.closePath();
        ctx.save();
        ctx.fillStyle = col;
        ctx.globalAlpha = fillAlpha;
        ctx.fill();
        ctx.restore();

        if (getter(hist[hist.length - 1]) > 2) {
          ctx.beginPath();
          ctx.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        }
      };

      if (hasThrottle) {
        drawTraceChannel((p) => p.throttlePct, pal.throttle, 0.22, 7);
      }
      drawTraceChannel((p) => p.brakePct, pal.brake, 0.28, 8);
    }
    ctx.restore();

    // --- TRAIL-BRAKING G-FORCE RADAR ---
    this.renderGForceRadar(
      ctx,
      radarRect.x,
      radarRect.y,
      radarRect.w,
      radarRect.h,
      frame,
      theme,
      st.apexFxEnabled,
      hl
    );

    ctx.restore();
  }

  renderVerticalGearBox(ctx, frame, theme, config, rect, st, hasGear, boostGlow) {
    const { x: gx, y: gy, w: gw, h: gh } = rect;
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;
    const gearStyle = theme.chrome.gearStyle || 'halo-box';
    const isLightGear = theme.chrome.plateTheme === 'light';
    const shiftActive = st.shiftFxEnabled && frame.sinceShiftSec < 0.34 && frame.shiftDir !== 0;
    const shiftP = shiftActive ? frame.sinceShiftSec / 0.34 : 1;
    const isUpshiftWave = shiftActive && frame.shiftDir > 0 && frame.shiftRpm >= 4800;
    const isDownshiftPop = shiftActive && frame.shiftDir < 0;

    ctx.save();
    if (gearStyle === 'stencil-block') {
      ctx.fillStyle = st.isOverRev ? pal.danger : pal.secondary;
      ctx.fillRect(gx, gy, gw, gh);
    } else if (gearStyle === 'monolith-plate') {
      ctx.fillStyle = pal.panelBg;
      ctx.fillRect(gx, gy, gw, gh);
      ctx.fillStyle = st.isOverRev ? pal.danger : pal.secondary;
      ctx.fillRect(gx, gy, gw, 4);
      ctx.fillRect(gx, gy + gh - 4, gw, 4);
      ctx.fillStyle = pal.primary;
      ctx.fillRect(gx, gy + 8, gw, 1.5);
      ctx.fillRect(gx, gy + gh - 9.5, gw, 1.5);
    } else if (gearStyle === 'slash-plate') {
      ctx.beginPath();
      ctx.moveTo(gx + 14, gy);
      ctx.lineTo(gx + gw, gy);
      ctx.lineTo(gx + gw - 14, gy + gh);
      ctx.lineTo(gx, gy + gh);
      ctx.closePath();
      ctx.fillStyle = pal.panelBg;
      ctx.fill();
      ctx.strokeStyle = st.isOverRev ? pal.danger : pal.panelBorder;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(gx + 14, gy);
      ctx.lineTo(gx + 21, gy);
      ctx.lineTo(gx + 7, gy + gh);
      ctx.lineTo(gx, gy + gh);
      ctx.closePath();
      ctx.fillStyle = st.isOverRev ? '#FFFFFF' : pal.danger;
      ctx.fill();
    } else if (gearStyle === 'reticle-ring') {
      const rcx = gx + gw / 2;
      const rcy = gy + gh * 0.54;
      ctx.fillStyle = 'rgba(10, 5, 16, 0.54)';
      ctx.fillRect(gx, gy, gw, gh);
      ctx.beginPath();
      ctx.arc(rcx, rcy, 82, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(12, 6, 18, 0.78)';
      ctx.fill();
      ctx.strokeStyle = st.isOverRev ? pal.danger : pal.panelBorder;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(rcx, rcy, 68, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(rcx - 92, rcy); ctx.lineTo(rcx - 72, rcy);
      ctx.moveTo(rcx + 72, rcy); ctx.lineTo(rcx + 92, rcy);
      ctx.moveTo(rcx, rcy - 90); ctx.lineTo(rcx, rcy - 72);
      ctx.moveTo(rcx, rcy + 72); ctx.lineTo(rcx, rcy + 90);
      ctx.stroke();
    } else {
      const gScrim = ctx.createLinearGradient(gx, gy, gx, gy + gh);
      gScrim.addColorStop(0, 'rgba(3, 8, 16, 0.60)');
      gScrim.addColorStop(1, 'rgba(3, 8, 16, 0.74)');
      ctx.fillStyle = gScrim;
      ctx.fillRect(gx, gy, gw, gh);
      ctx.strokeStyle = st.isOverRev || st.brkIntensity > 0.5 ? pal.danger : pal.panelBorder;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(gx, gy, gw, gh);
      const br = 22;
      ctx.strokeStyle = st.isOverRev || st.brkIntensity > 0.5 ? pal.danger : pal.primary;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(gx, gy + br); ctx.lineTo(gx, gy); ctx.lineTo(gx + br, gy);
      ctx.moveTo(gx + gw - br, gy); ctx.lineTo(gx + gw, gy); ctx.lineTo(gx + gw, gy + br);
      ctx.moveTo(gx + gw, gy + gh - br); ctx.lineTo(gx + gw, gy + gh); ctx.lineTo(gx + gw - br, gy + gh);
      ctx.moveTo(gx + br, gy + gh); ctx.lineTo(gx, gy + gh); ctx.lineTo(gx, gy + gh - br);
      ctx.stroke();
    }

    const gearScanA = theme.chrome.scanlineAlpha || 0;
    if (gearScanA > 0 && (gearStyle === 'halo-box' || gearStyle === 'monolith-plate')) {
      ctx.fillStyle = `rgba(0, 0, 0, ${gearScanA})`;
      for (let sy = gy; sy < gy + gh; sy += 4) ctx.fillRect(gx, sy, gw, 1.5);
    }

    const gearHdrCol = gearStyle === 'stencil-block' ? '#0A1638' : pal.textDim;
    const gearSubCol = gearStyle === 'stencil-block' ? '#0A1638' : pal.primary;
    this.drawHudText(ctx, theme.copy.gearTitleEn, gx + (gearStyle === 'slash-plate' ? 24 : 12), gy + 22, {
      font: typ.labelFont || typ.numericFont,
      size: 14,
      scaleX: 1,
      color: gearHdrCol,
      weight: '700',
      halo: gearStyle !== 'stencil-block',
    });
    this.drawHudText(ctx, localizeThemeCopy(theme.copy.gearTitleZh, config), gx + (gearStyle === 'slash-plate' ? 24 : 12), gy + 42, {
      font: typ.labelFont || typ.kanjiFont,
      size: 16,
      scaleX: typ.labelFont ? 0.96 : typ.kanjiScaleX,
      color: gearSubCol,
      weight: '800',
      halo: gearStyle !== 'stencil-block',
    });

    const gearStr = frame.gear > 0 ? String(frame.gear) : hasGear ? 'N' : '-';
    const popFactor = frame.sinceShiftSec < 0.22 ? 1 + 0.16 * (1 - frame.sinceShiftSec / 0.22) : 1.0;
    const gearFillColor = gearStyle === 'stencil-block'
      ? (st.isOverRev ? '#FFFFFF' : '#0A1638')
      : st.isOverRev
        ? '#FFF2F2'
        : isDownshiftPop
          ? pal.accentWarm
          : isUpshiftWave && shiftP < 0.35
            ? '#FFFFFF'
            : (isLightGear ? '#0A1638' : pal.primary);
    const gearGlowColor = st.isOverRev ? pal.danger : gearFillColor;
    const gearFont = typ.gearFont || typ.kanjiFont;
    const gearSize = gearStyle === 'reticle-ring' ? 168 : (typ.gearFont ? 210 : 190);

    ctx.save();
    ctx.translate(gx + gw / 2, gy + gh * (gearStyle === 'reticle-ring' ? 0.545 : 0.55));
    ctx.scale(popFactor * (typ.gearFont ? 1.0 : 0.9), popFactor);
    ctx.font = `900 ${gearSize}px ${gearFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (gearStyle !== 'stencil-block') {
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(0, 4, 12, 0.88)';
      ctx.strokeText(gearStr, 0, 0);
      ctx.shadowColor = gearGlowColor;
      ctx.shadowBlur = (st.isOverRev ? 28 : 18) * gs * boostGlow;
    }
    ctx.fillStyle = gearFillColor;
    ctx.fillText(gearStr, 0, 0);
    ctx.restore();

    this.drawHudText(ctx, localizeThemeCopy(theme.copy.gearUnitTag, config), gx + (gearStyle === 'slash-plate' ? 18 : 10), gy + gh - 12, {
      font: typ.labelFont || typ.kanjiFont,
      size: 13,
      scaleX: 0.94,
      color: gearHdrCol,
      weight: '800',
      halo: gearStyle !== 'stencil-block',
    });
    if (theme.chrome.showSync !== false) {
      const syncOver = Boolean(frame.syncOverdrive || frame.syncPct >= 100);
      this.drawHudText(ctx, `SYNC ${frame.syncPct.toFixed(1)}%`, gx + gw - 10, gy + gh - 12, {
        font: typ.numericFont,
        size: syncOver ? 16 : 15,
        scaleX: 0.98,
        color: gearStyle === 'stencil-block' ? '#0A1638' : (syncOver ? '#FFFFFF' : pal.primaryBright),
        align: 'right',
        weight: '700',
        halo: gearStyle !== 'stencil-block',
      });
    }
    ctx.restore();
  }
}
