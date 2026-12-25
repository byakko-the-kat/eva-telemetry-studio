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
 *  - Start/Finish 4s Lap Freeze + NEW BEST laser sweep + S1/S2/S3 sector splits + 1.2s Boot-In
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
    sectorPurple: '#C06BFF',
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

export function resolveTheme(themeObj) {
  if (!themeObj) return BASE_THEME;
  return {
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

/**
 * Shared concave helmet-visor / cockpit canopy projection parameters.
 * Used 1:1 by Browser WebGL (VisorWarpGL), HUD Renderer (preScale), and FFmpeg lenscorrection.
 * Negative k1/k2 creates a CONCAVE wraparound visor (edges wrap closer to the pilot's eyes,
 * center recedes forward — like a mech cockpit canopy / curved ultrawide HUD).
 */
export function computeVisorParams(enabled, curvePct) {
  if (enabled === false || !curvePct || Number(curvePct) <= 0) {
    return { active: false, t: 0, k1: 0, k2: 0, preScale: 1 };
  }
  const t = Math.max(0, Math.min(100, Number(curvePct))) / 100;
  // Strictly monotonic over r^2 in [0, 1] (1 + 3*k1 + 5*k2 >= 0.16 even at 100%)
  const k1 = Number((-t * 0.24).toFixed(4));
  const k2 = Number((-t * 0.024).toFixed(4));
  // Calibrated to the actual HUD safe envelope (not extreme r^2=1.0 canvas corners)
  // so curved mode feels close, bold, and immersive inside the pilot's visor!
  const preScale = Number(Math.max(0.84, 1 + 0.56 * (k1 + k2)).toFixed(4));
  return { active: true, t, k1, k2, preScale };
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
    this.mapCacheKey = null;
    this.mapPoints = [];
    this.sfPoint = null;
    this.sfNormal = { x: 0, y: 1 };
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
      return { dx: 0, dy: 0, rollRad: 0, scale: 1, vibX: 0, vibY: 0 };
    }

    let gLatAcc = frame.gLat * 1.35;
    let gLonAcc = frame.gLon * 1.35;
    let wSum = 1.35;
    const tail = frame.gTail || [];
    for (let i = tail.length - 1; i >= 0; i--) {
      const p = tail[i];
      if (p.ageSec > 0.24) break;
      const w = Math.exp(-p.ageSec / 0.09);
      gLatAcc += p.gLat * w;
      gLonAcc += p.gLon * w;
      wSum += w;
    }
    const gLatEff = gLatAcc / wSum;
    const gLonEff = gLonAcc / wSum;

    const softLat = Math.tanh(gLatEff / 1.15) * 1.25;
    const softLon = Math.tanh(gLonEff / 1.15) * 1.25;

    const m = theme.motion;
    // Concave visor projection magnifies outer-edge displacement; gently compensate
    // so perceived screen-space sway stays bold & consistent without clipping at ±1.2G.
    const visorComp = 1 / (1 + (this._visorT || 0) * 0.32);
    const dx = -softLat * m.swayX * intensity * visorComp;
    const dy = -softLon * m.swayY * intensity * visorComp;
    const rollRad = (-softLat * m.rollDeg * intensity * visorComp * Math.PI) / 180;
    const scale = 1 + Math.max(-0.045, Math.min(0.085, -softLon * m.zoomScale * intensity * visorComp));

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

    return { dx, dy, rollRad, scale, vibX, vibY };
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

  drawNervMark(ctx, cx, cy, scale, color) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // 1. Official NERV serrated half fig leaf (above-right of the 45° diagonal)
    ctx.save();
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    NERV_LEAF_POLY.forEach(([px, py], idx) => {
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 2. Crisp serif NE / RV clipped cleanly along the exact 45° leaf diagonal
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-16.0, -21.2);
    ctx.lineTo(22.6, 19.2);
    ctx.lineTo(22.6, 32);
    ctx.lineTo(-34, 32);
    ctx.lineTo(-34, -21.2);
    ctx.closePath();
    ctx.clip();

    const serifFont = `"FOT-Matisse Pro", "Times New Roman", "Songti TC", Georgia, serif`;
    ctx.font = `900 17.5px ${serifFont}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.lineWidth = 3.0;
    ctx.strokeText('NE', -23.5, -1.5);
    ctx.strokeText('RV', -6.8, 13.5);

    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.fillStyle = color;
    ctx.fillText('NE', -23.5, -1.5);
    ctx.fillText('RV', -6.8, 13.5);
    ctx.restore();

    ctx.restore();
  }

  drawSevenSegDigit(ctx, ch, x, y, w, h, t, litColor, ghostColor, glowColor, glowStrength = 1) {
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
      const poly = segs[i];
      ctx.beginPath();
      poly.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.closePath();
      if (mask[i]) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 4, 12, 0.88)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.fillStyle = litColor;
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = 11 * glowStrength;
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = ghostColor;
        ctx.fill();
      }
    }
  }

  drawSevenSegString(ctx, str, x, y, digitW, digitH, thickness, gap, litColor, ghostColor, glowColor, glowStrength = 1) {
    let cursorX = x;
    ctx.save();
    for (const ch of str) {
      if (ch === ':') {
        const dotR = thickness * 0.56;
        ctx.save();
        ctx.fillStyle = litColor;
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = 8 * glowStrength;
        ctx.beginPath();
        ctx.arc(cursorX + dotR + 2, y + digitH * 0.32, dotR, 0, Math.PI * 2);
        ctx.arc(cursorX + dotR + 2, y + digitH * 0.68, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        cursorX += dotR * 2 + gap + 3;
      } else if (ch === '.') {
        const dotR = thickness * 0.58;
        ctx.save();
        ctx.fillStyle = litColor;
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = 8 * glowStrength;
        ctx.beginPath();
        ctx.arc(cursorX + dotR + 1, y + digitH - dotR, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        cursorX += dotR * 2 + gap + 2;
      } else {
        this.drawSevenSegDigit(ctx, ch, cursorX, y, digitW, digitH, thickness, litColor, ghostColor, glowColor, glowStrength);
        cursorX += digitW + gap;
      }
    }
    ctx.restore();
  }

  ensureTrackProjection(track, boxX, boxY, boxW, boxH) {
    const key = `${track?.id}-${boxX}-${boxY}-${boxW}-${boxH}-${track?.outline?.length}`;
    if (this.mapCacheKey === key) return;
    this.mapCacheKey = key;

    const pts = track?.outline || [];
    if (!pts.length) {
      this.mapPoints = [];
      return;
    }

    const b = track.bounds;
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

    this.project = (lat, lon) => ({
      x: offX + (lon - b.minLon) * cosLat * scale,
      y: offY + (b.maxLat - lat) * scale,
    });

    this.mapPoints = pts.map((p) => ({
      ...this.project(p.lat, p.lon),
      speedKph: p.speedKph ?? 100,
      gLon: p.gLon ?? 0,
    }));

    if (track.sfLat && track.sfLon) {
      this.sfPoint = this.project(track.sfLat, track.sfLon);
      const hRad = ((track.headingDeg || 0) * Math.PI) / 180;
      const vx = Math.sin(hRad);
      const vy = -Math.cos(hRad);
      this.sfNormal = { x: -vy, y: vx };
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

    const edgeW = 300;
    const leftGrad = ctx.createLinearGradient(-160, 0, edgeW, 0);
    leftGrad.addColorStop(0, pal.primary);
    leftGrad.addColorStop(0.55, pal.primary);
    leftGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.14 * intensity;
    ctx.fillStyle = leftGrad;
    ctx.fillRect(-160, -140, edgeW + 160, 1360);

    const rightGrad = ctx.createLinearGradient(2080, 0, 1920 - edgeW, 0);
    rightGrad.addColorStop(0, pal.primary);
    rightGrad.addColorStop(0.55, pal.primary);
    rightGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rightGrad;
    ctx.fillRect(1920 - edgeW, -140, edgeW + 160, 1360);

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
        const lx = 78 - ((chevPhase + k / 3) % 1) * 42;
        const rx = 1842 + ((chevPhase + k / 3) % 1) * 42;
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
      const insetX = Math.round((this._visorT || 0) * 28);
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

  /**
   * HARD BRAKING COMBAT FX (all dynamic bars, chevrons, and DECEL warning sway with cockpit inertia!)
   */
  renderHardBrakingFx(ctx, frame, theme, intensity, flashOn, motion, pDepth) {
    if (intensity <= 0.02) return;
    const pal = theme.palette;
    const typ = theme.typography;
    const t = frame.videoTimeSec;

    ctx.save();

    const rad = ctx.createRadialGradient(960, 520, 560, 960, 540, 1280);
    rad.addColorStop(0, 'rgba(255, 16, 24, 0)');
    rad.addColorStop(0.55, `rgba(255, 18, 28, ${(0.09 * intensity).toFixed(3)})`);
    rad.addColorStop(1, `rgba(210, 8, 18, ${(0.36 * intensity).toFixed(3)})`);
    ctx.fillStyle = rad;
    ctx.fillRect(-240, -200, 2400, 1480);

    // Parallax-coupled hazard rims & braking chevrons
    this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
      const stripH = 8;
      const stripPadY = Math.round((this._visorT || 0) * 34);
      const topStripY = -stripPadY;
      const botStripY = 1080 - stripH + stripPadY;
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
      for (let sx = -200 + scrollTop; sx < 2120; sx += 28) {
        ctx.beginPath();
        ctx.moveTo(sx, topStripY);
        ctx.lineTo(sx - 12, topStripY + stripH + 2);
        ctx.stroke();
      }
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
      for (let sx = -200 + scrollBot; sx < 2120; sx += 28) {
        ctx.beginPath();
        ctx.moveTo(sx, botStripY - 2);
        ctx.lineTo(sx - 12, botStripY + stripH + 2);
        ctx.stroke();
      }
      ctx.restore();

      const phase = (t * 5.2) % 1;
      ctx.strokeStyle = pal.danger;
      ctx.shadowColor = pal.danger;
      ctx.shadowBlur = 12;
      ctx.lineWidth = 3.2;
      for (let k = 0; k < 3; k++) {
        const p = (phase + k / 3) % 1;
        ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85 * intensity;
        const lx = 26 + p * 56;
        const rx = 1894 - p * 56;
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

    if (intensity > 0.25) {
      this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
        ctx.globalAlpha = Math.min(1, intensity * 1.2);
        const decelText = `<< 緊急制動 // DECEL ${frame.gLon.toFixed(2)}G >>`;
        this.drawHudText(ctx, decelText, 960, 44, {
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
   * SPATIAL FX #1: Far-Plane 3D Perspective Pitch Ladder & Roll Horizon (0.32x optical depth).
   * Keeps the central 370px track sightline 100% unobstructed while creating immediate
   * foreground-vs-windshield 3D spatial separation!
   */
  renderSpatialHorizon(ctx, frame, theme, opacity, brkIntensity) {
    const pal = theme.palette;
    const typ = theme.typography;
    const softLat = Math.tanh(frame.gLat / 1.15);
    const softLon = Math.tanh(frame.gLon / 1.15);
    const rollRad = (-softLat * 5.2 * Math.PI) / 180;
    const pitchY = -softLon * 52;
    const col = brkIntensity > 0.45 ? pal.danger : pal.primary;

    ctx.save();
    ctx.translate(960, 500 + pitchY);
    ctx.rotate(rollRad);

    // Clear central racing-line window: left rails at [-290..-188], right rails at [+188..+290]
    const innerX = 188;
    const outerX = 286;

    ctx.lineCap = 'square';
    const strokePair = (drawPath, alpha, width, dashed = false) => {
      ctx.save();
      if (dashed) ctx.setLineDash([7, 5]);
      // Subtle dark optical backing so horizon stays crisp even against bright sky
      ctx.globalAlpha = alpha * 0.65;
      ctx.strokeStyle = 'rgba(0, 8, 18, 0.85)';
      ctx.lineWidth = width + 2.2;
      drawPath();
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      drawPath();
      ctx.stroke();
      ctx.restore();
    };

    // 0° Primary Horizon Wings
    strokePair(
      () => {
        ctx.beginPath();
        ctx.moveTo(-outerX, 0);
        ctx.lineTo(-innerX, 0);
        ctx.lineTo(-innerX, 10);
        ctx.moveTo(outerX, 0);
        ctx.lineTo(innerX, 0);
        ctx.lineTo(innerX, 10);
      },
      0.52 * opacity,
      1.8
    );

    // +5° / +10° (solid) and -5° / -10° (dashed) pitch rungs
    const rungs = [
      { deg: 10, y: -108, w: 56, dashed: false },
      { deg: 5, y: -54, w: 40, dashed: false },
      { deg: -5, y: 54, w: 40, dashed: true },
      { deg: -10, y: 108, w: 56, dashed: true },
    ];
    for (const r of rungs) {
      const tipDir = r.deg > 0 ? 7 : -7;
      strokePair(
        () => {
          ctx.beginPath();
          ctx.moveTo(-innerX - r.w, r.y);
          ctx.lineTo(-innerX, r.y);
          ctx.lineTo(-innerX, r.y + tipDir);
          ctx.moveTo(innerX + r.w, r.y);
          ctx.lineTo(innerX, r.y);
          ctx.lineTo(innerX, r.y + tipDir);
        },
        (Math.abs(r.deg) === 5 ? 0.40 : 0.30) * opacity,
        1.4,
        r.dashed
      );

      if (Math.abs(r.deg) === 10) {
        ctx.save();
        ctx.globalAlpha = 0.52 * opacity;
        ctx.font = `700 12px ${typ.monoFont}`;
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = 'rgba(0, 6, 16, 0.85)';
        ctx.fillStyle = col;
        const lbl = r.deg > 0 ? '+10' : '-10';
        ctx.textAlign = 'right';
        ctx.strokeText(lbl, -innerX - r.w - 6, r.y + 4);
        ctx.fillText(lbl, -innerX - r.w - 6, r.y + 4);
        ctx.textAlign = 'left';
        ctx.strokeText(lbl, innerX + r.w + 6, r.y + 4);
        ctx.fillText(lbl, innerX + r.w + 6, r.y + 4);
        ctx.restore();
      }
    }

    // Top roll-bank subtle scale arc (-15° .. +15°)
    const arcR = 232;
    strokePair(
      () => {
        ctx.beginPath();
        ctx.arc(0, 0, arcR, -Math.PI / 2 - 0.28, -Math.PI / 2 + 0.28);
        for (const deg of [-15, -10, -5, 0, 5, 10, 15]) {
          const a = -Math.PI / 2 + (deg * Math.PI) / 180;
          const len = deg === 0 ? 10 : 6;
          ctx.moveTo(Math.cos(a) * arcR, Math.sin(a) * arcR);
          ctx.lineTo(Math.cos(a) * (arcR + len), Math.sin(a) * (arcR + len));
        }
      },
      0.38 * opacity,
      1.4
    );
    ctx.restore();
  }

  /**
   * SPATIAL FX #3: Heavy Braking A.T. FIELD Octagonal Perspective Barrier.
   * Blooms ahead of the hood under hard braking (-0.68G+), keeping center track clear!
   */
  renderSpatialAtField(ctx, frame, theme, opacity) {
    const atRaw = Math.max(
      clamp01((-frame.gLon - 0.65) / 0.45),
      clamp01((frame.brakePct - 58) / 38) * 0.85
    );
    const speedGate = clamp01((frame.speedKph - 40) / 35);
    const intensity = atRaw * speedGate;
    if (intensity <= 0.02) return;

    const typ = theme.typography;
    const t = frame.videoTimeSec;
    const cx = 960;
    const cy = 492;
    const atGold = '#FFA622';
    const atBright = '#FFE28A';

    const drawOctagon = (rx, ry) => {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 8) + (i * Math.PI) / 4;
        const px = cx + Math.cos(a) * rx;
        const py = cy + Math.sin(a) * ry;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    ctx.save();
    // 3 expanding concentric octagonal AT-Field perspective ripples
    for (let ring = 0; ring < 3; ring++) {
      const p = (t * 1.75 + ring / 3) % 1;
      const ease = 1 - Math.pow(1 - p, 2);
      const rx = 210 + ease * 310;
      const ry = rx * 0.66;
      const ringAlpha = Math.sin(p * Math.PI) * (0.74 - ring * 0.08) * intensity * opacity;
      if (ringAlpha <= 0.01) continue;

      // Outer golden field edge with crisp dark halo for daytime visibility
      ctx.save();
      ctx.globalAlpha = ringAlpha * 0.52;
      ctx.strokeStyle = 'rgba(24, 10, 0, 0.85)';
      ctx.lineWidth = 5.4 - ease * 1.4;
      drawOctagon(rx, ry);
      ctx.stroke();

      ctx.globalAlpha = ringAlpha;
      ctx.strokeStyle = ring === 0 ? atBright : atGold;
      ctx.shadowColor = atGold;
      ctx.shadowBlur = 16;
      ctx.lineWidth = 3.4 - ease * 1.3;
      drawOctagon(rx, ry);
      ctx.stroke();

      // Inner paired octagon shimmer line (pure EVA AT-Field signature!)
      ctx.shadowBlur = 0;
      ctx.globalAlpha = ringAlpha * 0.55;
      ctx.strokeStyle = atBright;
      ctx.lineWidth = 1.2;
      drawOctagon(rx * 0.94, ry * 0.94);
      ctx.stroke();

      // Subtle glowing corner lattice ticks at the 8 vertices
      ctx.globalAlpha = ringAlpha * 0.72;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 8) + (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rx * 0.90, cy + Math.sin(a) * ry * 0.90);
        ctx.lineTo(cx + Math.cos(a) * rx * 1.03, cy + Math.sin(a) * ry * 1.03);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle far-plane A.T. FIELD tactical indicator cleanly positioned on dark top console below DECEL
    if (intensity > 0.25) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.88, intensity * 0.95) * opacity;
      this.drawHudText(ctx, `A.T. FIELD // 制動力場展開 ${Math.round(intensity * 100)}%`, cx, 72, {
        font: typ.numericFont,
        size: 15,
        scaleX: 1.02,
        color: atBright,
        glow: atGold,
        glowBlur: 10,
        align: 'center',
        weight: '700',
      });
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * SPATIAL FX #4: Deterministic Speed-Driven 3D Depth LCL Particles.
   * Uses monotonic cumulative distance (`frame.cumDistM`) so particles fly forward smoothly
   * at true physical speed without ever reversing during braking, and stay 100% deterministic
   * across parallel Skia worker threads!
   */
  renderSpatialParticles(ctx, frame, theme, opacity, brkIntensity) {
    const pal = theme.palette;
    const dist = frame.cumDistM || 0;
    const t = frame.videoTimeSec;
    const speedNorm = clamp01(frame.speedKph / 170);
    const travelPhase = dist * 0.011 + t * 0.045;
    const cx = 960;
    const cy = 500;
    const count = 46;

    ctx.save();
    ctx.lineCap = 'round';
    const baseCol = brkIntensity > 0.5 ? pal.accentWarm : pal.primary;
    const brightCol = brkIntensity > 0.5 ? '#FFE5B8' : pal.primaryBright;

    for (let i = 0; i < count; i++) {
      const seedA = detNoise(i * 19.3 + 4.1);
      const seedB = detNoise(i * 37.7 + 11.9);
      const seedC = (detNoise(i * 71.1 + 2.7) + 1) * 0.5;
      const angle = (i / count) * Math.PI * 2 + seedA * 0.14;
      // Keep particles in the peripheral cockpit ring (never right in the center racing line)
      const rRing = 155 + Math.abs(seedB) * 145;
      const speedMult = 0.72 + seedC * 0.56;

      // z flows smoothly from 1.0 (far) -> 0.10 (near camera)
      const zFrac = (seedC - travelPhase * speedMult) % 1;
      const z = 0.10 + ((zFrac + 1) % 1) * 0.90;
      const invZ = 1 / z;
      const nearness = clamp01((1 - z) / 0.9);

      // Lateral & longitudinal G bend the 3D flight tunnel
      const bendX = -frame.gLat * nearness * nearness * 135;
      const bendY = -frame.gLon * nearness * nearness * 55;

      const x1 = cx + Math.cos(angle) * rRing * invZ * 0.58 + bendX;
      const y1 = cy + Math.sin(angle) * rRing * invZ * 0.36 + bendY;
      if (x1 < -60 || x1 > 1980 || y1 < -60 || y1 > 1140) continue;
      // Skip if too close to dead center
      if (Math.hypot((x1 - cx) * 0.75, y1 - cy) < 220) continue;

      // Trail tail point slightly further back in Z
      const streakDz = 0.02 + speedNorm * 0.085;
      const zPrev = Math.min(1.0, z + streakDz);
      const invZp = 1 / zPrev;
      const nearPrev = clamp01((1 - zPrev) / 0.9);
      const x0 = cx + Math.cos(angle) * rRing * invZp * 0.58 - frame.gLat * nearPrev * nearPrev * 135;
      const y0 = cy + Math.sin(angle) * rRing * invZp * 0.36 - frame.gLon * nearPrev * nearPrev * 55;

      // Smooth fade-in from far distance and fade-out right before camera pass
      const fade = Math.sin(nearness * Math.PI);
      const alpha = fade * (0.20 + 0.34 * speedNorm) * opacity;
      if (alpha <= 0.015) continue;

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = i % 3 === 0 ? brightCol : baseCol;
      ctx.lineWidth = 1.0 + nearness * 1.9;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }

  renderCockpitReticle(ctx, frame, theme, opacity, brkIntensity) {
    ctx.save();
    ctx.globalAlpha = opacity * 0.76;
    const strokeCol = brkIntensity > 0.35 ? theme.palette.danger : theme.palette.reticle;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = brkIntensity > 0.35 ? 2.2 : 1.7;

    const pitchOff = Math.max(-44, Math.min(44, -frame.gLon * 36));
    ctx.beginPath();
    ctx.arc(360, 540, 336, Math.PI * 0.83, Math.PI * 1.17);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(1560, 540, 336, -Math.PI * 0.17, Math.PI * 0.17);
    ctx.stroke();

    for (let i = -3; i <= 3; i++) {
      const ty = 540 + i * 34 + pitchOff;
      const tickW = i === 0 ? 18 : 9;
      ctx.beginPath();
      ctx.moveTo(28, ty);
      ctx.lineTo(28 + tickW, ty);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(1892, ty);
      ctx.lineTo(1892 - tickW, ty);
      ctx.stroke();
    }

    const latShift = Math.max(-96, Math.min(96, frame.gLat * 68));
    ctx.beginPath();
    ctx.moveTo(840, 16);
    ctx.lineTo(1080, 16);
    ctx.stroke();
    ctx.fillStyle = brkIntensity > 0.35 ? theme.palette.danger : theme.palette.primary;
    ctx.beginPath();
    ctx.moveTo(960 + latShift, 18);
    ctx.lineTo(953 + latShift, 27);
    ctx.lineTo(967 + latShift, 27);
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

    // Pre-scale around screen center when concave helmet-visor projection is active
    // so corners expand cleanly INTO the 4 screen edges without clipping off-frame!
    const visor = computeVisorParams(config.visorCurveEnabled !== false, config.visorCurve ?? 55);
    this._visorT = visor.t;
    if (visor.active && visor.preScale < 0.999) {
      ctx.translate(W / 2, H / 2);
      ctx.scale(visor.preScale, visor.preScale);
      ctx.translate(-W / 2, -H / 2);
    }

    if (!frame) {
      ctx.restore();
      return;
    }

    // Optional 1.25s Entry-Plug Boot-In staggered alpha ramps (active at start of clips!)
    const bootEnabled = config.bootIntro !== false;
    const bootT = bootEnabled && frame.clipElapsedSec !== null ? frame.clipElapsedSec : 99;
    const alphaReticle = baseOpacity * clamp01(bootT / 0.35);
    const alphaMid = baseOpacity * clamp01((bootT - 0.18) / 0.42);
    const alphaNear = baseOpacity * clamp01((bootT - 0.42) / 0.45);

    const motion = this.computeCockpitMotion(frame, theme, config);
    const pDepth = theme.motion.parallax;

    const redlineRpm = config.redlineRpm ?? 6350;
    const coolantWarnC = config.coolantWarnC ?? 98;
    const coolantAlertC = config.coolantAlertC ?? 105;

    const isOverRev = frame.rpm >= redlineRpm;
    const isFullThrottle = frame.throttlePct >= 88;
    const isHardBraking = frame.brakePct >= 35 || frame.gLon <= -0.52;
    const emergencyEnv = this.computeEmergencyEnvelope(frame, coolantAlertC, config);
    const isPreviewEmergency =
      frame.coolantC < coolantAlertC &&
      (Boolean(config.previewAlert) || (config.previewAlertProgress ?? 0) > 0.005);
    const flashOn = Math.floor(frame.videoTimeSec * 4.8) % 2 === 0;

    const fxEnabled = config.combatFx ?? theme.chrome.combatFx ?? true;
    const apexFxEnabled = config.apexFx ?? fxEnabled;
    const shiftFxEnabled = config.shiftFx ?? fxEnabled;
    const spatialHorizon = config.spatialHorizon !== false;
    const spatialMap3d = config.spatialMap3d !== false;
    const spatialAtField = config.spatialAtField !== false;
    const spatialParticles = config.spatialParticles !== false;
    const spatialDepthGhost = config.spatialDepthGhost !== false;

    // Holographic Z-Depth Glass Ghost offset (separates dynamically under G-force!)
    const ghostX = spatialDepthGhost ? Math.max(-9, Math.min(9, -motion.dx * 0.14 - 2.4)) : 0;
    const ghostY = spatialDepthGhost ? Math.max(-9, Math.min(9, -motion.dy * 0.14 + 2.4)) : 0;
    this._depthGhost = { enabled: spatialDepthGhost, x: ghostX, y: ghostY };
    this._spatialMap3d = spatialMap3d;

    const thrIntensity =
      fxEnabled && frame.speedKph > 45
        ? clamp01((frame.throttlePct - 82) / 16) * (0.45 + 0.55 * clamp01(frame.rpm / 6200))
        : 0;
    const brkIntensity = fxEnabled
      ? Math.max(clamp01((-frame.gLon - 0.42) / 0.68), clamp01((frame.brakePct - 28) / 68))
      : 0;
    const apexIntensity = apexFxEnabled ? clamp01((Math.abs(frame.gLat) - 0.72) / 0.48) : 0;
    const chromaShift = fxEnabled && brkIntensity > 0.4 ? (brkIntensity - 0.4) * 5.2 : 0;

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

    // Parallax-coupled Combat & Apex FX (ZERO static UI!)
    if (thrIntensity > 0.02 && brkIntensity < 0.25) {
      this.renderFullThrottleFx(ctx, frame, theme, thrIntensity, motion, pDepth);
    }
    if (apexIntensity > 0.02) {
      this.renderCorneringApexFx(ctx, frame, theme, apexIntensity, motion, pDepth);
    }
    if (brkIntensity > 0.02) {
      this.renderHardBrakingFx(ctx, frame, theme, brkIntensity, flashOn, motion, pDepth);
    }
    if (bootT < 1.25) {
      this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
        this.renderBootSequenceBanner(ctx, bootT, theme);
      });
    }

    // PLANE -1 (Deep Optical Space): 3D Speed-Driven LCL Particles + 3D Perspective Pitch Horizon + Braking A.T. Field
    if (spatialParticles && alphaReticle > 0.01) {
      this.renderSpatialParticles(ctx, frame, theme, alphaReticle, brkIntensity);
    }
    if (spatialHorizon && alphaReticle > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.reticle * 0.72, () => {
        this.renderSpatialHorizon(ctx, frame, theme, alphaReticle, brkIntensity);
      });
    }
    if (spatialAtField && alphaReticle > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
        this.renderSpatialAtField(ctx, frame, theme, alphaReticle);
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
          this.renderTopLeftMagi(ctx, frame, theme, config, {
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
          this.renderTopRightMapTiming(ctx, frame, track, theme, config, backdropMode, alphaMid);
        }
        if (emergencyEnv > 0.005 && config.showAlerts !== false) {
          this.renderEmergencyBanner(
            ctx,
            frame,
            theme,
            coolantAlertC,
            flashOn,
            isPreviewEmergency,
            emergencyEnv
          );
        }
      });
    }

    // PLANE 2 (Near Instrument Depth): Bottom-Right Primary Telemetry Bay
    if (alphaNear > 0.01) {
      this.withParallaxLayer(ctx, motion, pDepth.near, () => {
        if (config.showTelemetry !== false) {
          this.renderBottomRightTelemetry(ctx, frame, theme, config, {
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

    ctx.restore();
  }

  renderTopLeftMagi(ctx, frame, theme, config, st) {
    const vt = this._visorT || 0;
    const x = Math.round(82 + vt * 52);
    const y = Math.round(42 - vt * 12);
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

    const pilotText = config.pilotLabel || theme.defaultPilotLabel;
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

    this.drawHudText(ctx, theme.copy.magiHeader, x + 18, y + 101, {
      font: typ.kanjiFont,
      size: 16,
      scaleX: 0.9,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });

    const warnC = st.coolantWarnC;
    const alertC = Math.max(warnC + 1, st.coolantAlertC);
    const coolState =
      frame.coolantC >= alertC ? 'danger' : frame.coolantC >= warnC ? 'warn' : 'ok';
    // Smooth green -> yellow/amber -> crimson color ramp around configurable thresholds
    const warnBlend = clamp01((frame.coolantC - (warnC - 2.5)) / 3.0);
    const alertBlend = clamp01((frame.coolantC - Math.max(warnC + 0.5, alertC - 2.5)) / 2.5);
    const coolColor =
      alertBlend > 0
        ? lerpHex(pal.magiWarn, pal.danger, alertBlend)
        : warnBlend > 0
          ? lerpHex(pal.magiOk, pal.magiWarn, warnBlend)
          : pal.magiOk;

    const intakeState = frame.intakeC >= 55 ? 'danger' : frame.intakeC >= 46 ? 'warn' : 'ok';
    const loadState = frame.engineLoad >= 98 ? 'warn' : 'ok';

    const nodes = [
      {
        id: 'MELCHIOR·1',
        label: '冷卻水溫',
        val: `${frame.coolantC}°C`,
        state: coolState,
        customCol: coolColor,
        warnBlend,
        alertBlend,
        verdict: coolState === 'danger' ? '過熱' : coolState === 'warn' ? '警戒' : '承認',
      },
      {
        id: 'BALTHASAR·2',
        label: '進氣溫度',
        val: `${frame.intakeC}°C`,
        state: intakeState,
        verdict: intakeState === 'danger' ? '過高' : intakeState === 'warn' ? '偏高' : '承認',
      },
      {
        id: 'CASPER·3',
        label: '引擎負載',
        val: `${frame.engineLoad}%`,
        state: loadState,
        verdict: loadState === 'warn' ? '高載' : '承認',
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
    const allOk = coolState === 'ok' && intakeState === 'ok';
    const anyDanger = coolState === 'danger' || intakeState === 'danger';
    const vCol = anyDanger ? pal.danger : allOk ? pal.magiOk : pal.magiWarn;

    this.drawHudText(ctx, anyDanger ? '警戒' : '全會', vx + 55, nodeY + 42, {
      font: typ.kanjiFont,
      size: 36,
      scaleX: 0.82,
      color: vCol,
      glow: vCol,
      glowBlur: 12,
      align: 'center',
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, anyDanger ? '態勢' : '一致', vx + 55, nodeY + 82, {
      font: typ.kanjiFont,
      size: 36,
      scaleX: 0.82,
      color: vCol,
      glow: vCol,
      glowBlur: 12,
      align: 'center',
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, anyDanger ? 'CAUTION' : 'UNANIMOUS', vx + 55, nodeY + 108, {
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
  renderTopRightMapTiming(ctx, frame, track, theme, config, backdropMode, opacity) {
    const vt = this._visorT || 0;
    const w = 656;
    const h = 282;
    const x = Math.round(1920 - w - (76 + vt * 66));
    const y = Math.round(42 - vt * 12);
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

    // Left: Speed/Braking Thermal Track Outline (2D Flat OR 3D Tilted Hologram Table!) + 4s Glowing Comet Trail
    const mapX = x + 16;
    const mapY = y + 52;
    const mapW = 266;
    const mapH = 212;
    const map3d = this._spatialMap3d !== false;

    ctx.save();
    this.ensureTrackProjection(track, mapX, mapY, mapW, mapH);

    // 3D perspective hologram table projection helper (recedes toward top, widens near bottom!)
    const mcx = mapX + mapW / 2;
    const mcy = mapY + mapH / 2 + (map3d ? 10 : 0);
    const toMapPt = (px, py) => {
      if (!map3d) return { x: px, y: py };
      const u = (px - mcx) / (mapW * 0.5);
      const v = (py - (mapY + mapH * 0.5)) / (mapH * 0.5);
      const uTilt = u + Math.tanh(frame.gLat / 1.4) * 0.045;
      const vTilt = v + Math.tanh(frame.gLon / 1.4) * 0.035;
      const persp = 0.84 + (vTilt + 1) * 0.13; // 0.84x at far top -> 1.10x at near bottom
      return {
        x: mcx + uTilt * (mapW * 0.48) * persp,
        y: mcy + vTilt * (mapH * 0.37) * persp,
      };
    };

    if (this.mapPoints.length > 2) {
      // SPATIAL FX #2: Subtle receding 3D Hologram Table grid floor + floating drop-shadow!
      if (map3d) {
        ctx.save();
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 1.0;
        const gSteps = 4;
        for (let i = 0; i <= gSteps; i++) {
          const frac = i / gSteps;
          const gyLine = mapY + 8 + frac * (mapH - 16);
          const gl = toMapPt(mapX + 10, gyLine);
          const gr = toMapPt(mapX + mapW - 10, gyLine);
          ctx.globalAlpha = (0.14 + frac * 0.14) * opacity;
          ctx.beginPath();
          ctx.moveTo(gl.x, gl.y + 11);
          ctx.lineTo(gr.x, gr.y + 11);
          ctx.stroke();

          const gxLine = mapX + 10 + frac * (mapW - 20);
          const gt = toMapPt(gxLine, mapY + 8);
          const gb = toMapPt(gxLine, mapY + mapH - 8);
          ctx.globalAlpha = 0.18 * opacity;
          ctx.beginPath();
          ctx.moveTo(gt.x, gt.y + 11);
          ctx.lineTo(gb.x, gb.y + 11);
          ctx.stroke();
        }
        // Floating hologram ground shadow (+11px below track plane)
        ctx.globalAlpha = 0.24 * opacity;
        ctx.beginPath();
        this.mapPoints.forEach((p, idx) => {
          const q = toMapPt(p.x, p.y);
          if (idx === 0) ctx.moveTo(q.x, q.y + 11);
          else ctx.lineTo(q.x, q.y + 11);
        });
        ctx.closePath();
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 4.2;
        ctx.stroke();
        ctx.restore();
      }

      // Dark road contour halo
      ctx.beginPath();
      this.mapPoints.forEach((p, idx) => {
        const q = toMapPt(p.x, p.y);
        if (idx === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      ctx.closePath();
      ctx.strokeStyle = 'rgba(0, 4, 10, 0.88)';
      ctx.lineWidth = 10.0;
      ctx.lineJoin = 'round';
      ctx.stroke();

      if (thermalMap) {
        // Color each track segment by real braking / apex / full-speed telemetry!
        ctx.lineWidth = 3.8;
        ctx.lineCap = 'round';
        for (let i = 1; i < this.mapPoints.length; i++) {
          const p0 = this.mapPoints[i - 1];
          const p1 = this.mapPoints[i];
          const q0 = toMapPt(p0.x, p0.y);
          const q1 = toMapPt(p1.x, p1.y);
          let segCol = pal.primary;
          if (p1.gLon < -0.35) segCol = pal.danger; // Heavy braking zone
          else if (p1.speedKph < 85) segCol = pal.accentYellow; // Slow apex
          else if (p1.speedKph > 142) segCol = pal.primaryBright; // High-speed straight
          ctx.strokeStyle = segCol;
          ctx.beginPath();
          ctx.moveTo(q0.x, q0.y);
          ctx.lineTo(q1.x, q1.y);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 3.4;
        ctx.shadowColor = pal.primary;
        ctx.shadowBlur = 10 * gs;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // 4-Second Glowing Comet Trail behind live vehicle dot
      const trail = frame.mapTrail || [];
      if (this.project && trail.length > 1) {
        ctx.lineCap = 'round';
        for (let i = 1; i < trail.length; i++) {
          const a = Math.max(0.08, 1 - trail[i].ageSec / 4.0);
          const r0 = this.project(trail[i - 1].lat, trail[i - 1].lon);
          const r1 = this.project(trail[i].lat, trail[i].lon);
          const q0 = toMapPt(r0.x, r0.y);
          const q1 = toMapPt(r1.x, r1.y);
          ctx.strokeStyle = '#FFFFFF';
          ctx.globalAlpha = a * 0.85 * opacity;
          ctx.lineWidth = 2.0 + a * 3.5;
          ctx.beginPath();
          ctx.moveTo(q0.x, q0.y);
          ctx.lineTo(q1.x, q1.y);
          ctx.stroke();
        }
        ctx.globalAlpha = opacity;
      }

      // Start/Finish gate tick
      if (this.sfPoint) {
        const sfA = toMapPt(this.sfPoint.x - this.sfNormal.x * 13, this.sfPoint.y - this.sfNormal.y * 13);
        const sfB = toMapPt(this.sfPoint.x + this.sfNormal.x * 13, this.sfPoint.y + this.sfNormal.y * 13);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4.0;
        ctx.beginPath();
        ctx.moveTo(sfA.x, sfA.y);
        ctx.lineTo(sfB.x, sfB.y);
        ctx.stroke();
      }

      // Live EVA position dot + 3D Hologram Beacon Pillar!
      if (this.project) {
        const rawCur = this.project(frame.lat, frame.lon);
        const cur = toMapPt(rawCur.x, rawCur.y);
        const pulse = (frame.videoTimeSec * 1.4) % 1;

        // Expanding tilted ripple ring in the 3D hologram plane
        ctx.save();
        ctx.beginPath();
        const rRipple = 7 + pulse * 17;
        ctx.ellipse(cur.x, cur.y, rRipple, map3d ? rRipple * 0.62 : rRipple, 0, 0, Math.PI * 2);
        ctx.strokeStyle = pal.danger;
        ctx.globalAlpha = (1 - pulse) * 0.88 * opacity;
        ctx.lineWidth = 2.0;
        ctx.stroke();
        ctx.restore();

        if (map3d) {
          // Vertical glowing hologram beacon beam rising straight UP from the tilted track!
          const beamH = 26;
          const beamGrad = ctx.createLinearGradient(cur.x, cur.y, cur.x, cur.y - beamH);
          beamGrad.addColorStop(0, pal.danger);
          beamGrad.addColorStop(0.55, '#FF8890');
          beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
          ctx.save();
          ctx.strokeStyle = beamGrad;
          ctx.lineWidth = 2.6;
          ctx.shadowColor = pal.danger;
          ctx.shadowBlur = 10 * gs;
          ctx.beginPath();
          ctx.moveTo(cur.x, cur.y);
          ctx.lineTo(cur.x, cur.y - beamH);
          ctx.stroke();

          // Glowing diamond beacon cap at the top of the 3D pillar
          const topY = cur.y - beamH;
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.moveTo(cur.x, topY - 5);
          ctx.lineTo(cur.x + 4.2, topY);
          ctx.lineTo(cur.x, topY + 5);
          ctx.lineTo(cur.x - 4.2, topY);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(cur.x, cur.y, 5.8, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowColor = pal.danger;
        ctx.shadowBlur = 14 * gs;
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = pal.danger;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Right: 7-Segment Lap Timer (with 4s S/F Lap Freeze + NEW BEST Laser Sweep!)
    const tx = mapX + mapW + 20;
    const ty = mapY + 2;
    const hold = showLapHold ? frame.lapHold : null;

    let lapLabel =
      frame.lapNumber > 0 ? `第 ${String(frame.lapNumber).padStart(2, '0')} 圈 // CURRENT LAP` : 'OUT LAP // 暖胎圈';
    let labelColor = pal.textDim;
    let timerLit = pal.primaryBright;
    let timerGlow = pal.primary;
    let lapStr = frame.lapNumber > 0 ? formatLapTime(frame.lapTimeSec) : '00:00.000';

    if (hold) {
      lapStr = formatLapTime(hold.durationSec);
      if (hold.isNewBest) {
        lapLabel = `★ NEW RECORD // 第 ${String(hold.lapNumber).padStart(2, '0')} 圈最佳更新`;
        labelColor = pal.magiOk;
        timerLit = '#D8FFE9';
        timerGlow = pal.magiOk;
      } else {
        lapLabel = `LAP ${String(hold.lapNumber).padStart(2, '0')} FINISHED // 單圈結算`;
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
    this.drawHudText(ctx, '最佳單圈 BEST', tx, bestY, {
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
    const dSec = frame.lapNumber > 0 ? frame.deltaSec : 0;
    const dSign = dSec <= 0 ? '-' : '+';
    const dCol = frame.lapNumber === 0 ? pal.textDim : dSec <= 0 ? pal.magiOk : pal.danger;
    const dText = frame.lapNumber > 0 ? `${dSign}${Math.abs(dSec).toFixed(2)}s` : '±0.00s';

    this.drawHudText(ctx, '即時差值 DELTA', tx, dy, {
      font: typ.kanjiFont,
      size: 16,
      scaleX: 0.86,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, dText, x + w - 18, dy + 3, {
      font: typ.numericFont,
      size: 31,
      scaleX: 1,
      color: dCol,
      glow: dCol,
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
    if (frame.lapNumber > 0 && Math.abs(normDelta) > 0.01) {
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

    // S1 / S2 / S3 Sector Split Row (F1 × MAGI!)
    if (showSectors) {
      const sy = barY + 20;
      const states = frame.sectorStates || ['pending', 'pending', 'pending'];
      const colorForState = (s) =>
        s === 'purple' ? pal.sectorPurple : s === 'green' ? pal.magiOk : s === 'amber' ? pal.magiWarn : 'rgba(255,255,255,0.24)';

      states.forEach((stState, idx) => {
        const px = tx + idx * 46;
        const sc = colorForState(stState);
        ctx.save();
        ctx.fillStyle = stState === 'pending' ? 'rgba(0,0,0,0.42)' : sc;
        ctx.globalAlpha = stState === 'pending' ? opacity : 0.24 * opacity;
        ctx.fillRect(px, sy, 40, 22);
        ctx.globalAlpha = opacity;
        ctx.strokeStyle = sc;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px, sy, 40, 22);
        this.drawHudText(ctx, `S${idx + 1}`, px + 20, sy + 16, {
          font: typ.numericFont,
          size: 15,
          scaleX: 1,
          color: stState === 'pending' ? pal.textDim : '#FFFFFF',
          glow: stState === 'pending' ? null : sc,
          glowBlur: 6,
          align: 'center',
          weight: '700',
          halo: false,
        });
        ctx.restore();
      });

      // Live Sector Crossing Split Popup (3s hold!)
      const sp = frame.sectorPopup;
      if (sp) {
        const fade = sp.ageSec > 2.5 ? 1 - (sp.ageSec - 2.5) / 0.5 : 1;
        const sc = colorForState(sp.colorState);
        const sign = sp.deltaSec <= 0 ? '-' : '+';
        const splitStr = `S${sp.sector} ${sp.durationSec.toFixed(2)}s (${sign}${Math.abs(sp.deltaSec).toFixed(2)})`;
        ctx.save();
        ctx.globalAlpha = fade * opacity;
        this.drawHudText(ctx, splitStr, x + w - 18, sy + 17, {
          font: typ.numericFont,
          size: 19,
          scaleX: 0.98,
          color: sc,
          glow: sc,
          glowBlur: 8,
          align: 'right',
          weight: '700',
          glowStrength: gs,
        });
        ctx.restore();
      }
    }

    ctx.restore();
  }

  renderBottomRightTelemetry(ctx, frame, theme, config, st) {
    const vt = this._visorT || 0;
    const w = 808;
    const h = 342;
    const x = Math.round(1920 - w - (74 + vt * 84));
    const y = Math.round(1080 - h - (92 - vt * 18));
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    this.drawZoneBackdrop(ctx, x, y, w, h, 20, theme, st.backdropMode, st.opacity);

    ctx.save();
    ctx.globalAlpha = st.opacity;

    // 1. TOP 28-SEGMENT LED RPM BAR
    const segCount = 28;
    const rpmBarX = x + 16;
    const rpmBarY = y + 16;
    const rpmBarW = w - 32;
    const rpmBarH = 26;
    const segGap = 4;
    const segW = (rpmBarW - segGap * (segCount - 1)) / segCount;
    const maxRpm = 6800;
    const litCount = Math.round(Math.max(0, Math.min(1, frame.rpm / maxRpm)) * segCount);
    const boostGlow = 1 + st.thrIntensity * 0.65;

    ctx.save();
    for (let i = 0; i < segCount; i++) {
      const sx = rpmBarX + i * (segW + segGap);
      const frac = (i + 1) / segCount;
      const isLit = i < litCount;

      let segCol = pal.unlitSeg;
      let glow = null;
      if (st.isOverRev && st.flashOn) {
        segCol = '#FFFFFF';
        glow = '#FFFFFF';
      } else if (isLit) {
        if (frac > 0.88) {
          segCol = pal.danger;
          glow = pal.danger;
        } else if (frac > 0.72) {
          segCol = pal.accentYellow;
          glow = pal.accentYellow;
        } else {
          segCol = pal.primary;
          glow = pal.primary;
        }
      } else if (frac > 0.88) {
        segCol = 'rgba(255, 30, 38, 0.22)';
      }

      ctx.fillStyle = segCol;
      if (glow) {
        ctx.shadowColor = glow;
        ctx.shadowBlur = 10 * gs * boostGlow;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.fillRect(sx, rpmBarY, segW, rpmBarH);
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
    this.drawHudText(ctx, theme.copy.gearTitleZh, gx + 12, gy + 42, {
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

    const gearStr = frame.gear > 0 ? String(frame.gear) : 'N';
    const popFactor =
      frame.sinceShiftSec < 0.22 ? 1 + 0.16 * (1 - frame.sinceShiftSec / 0.22) : 1.0;
    const gearColor = st.isOverRev
      ? pal.danger
      : isDownshiftPop
        ? pal.accentWarm
        : isUpshiftWave && shiftP < 0.35
          ? '#FFFFFF'
          : pal.primary;

    ctx.save();
    ctx.translate(gx + gw / 2, gy + gh * 0.54);
    ctx.scale(popFactor * 0.9, popFactor);
    ctx.font = `900 178px ${typ.kanjiFont}`;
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

    this.drawHudText(ctx, theme.copy.gearUnitTag, gx + 10, gy + gh - 12, {
      font: typ.kanjiFont,
      size: 13,
      scaleX: 0.85,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, `SYNC ${frame.syncPct.toFixed(1)}%`, gx + gw - 10, gy + gh - 12, {
      font: typ.numericFont,
      size: 15,
      scaleX: 0.98,
      color: pal.primaryBright,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });
    ctx.restore();

    // 3. MIDDLE COLUMN: SPEED + RPM + PEDAL BARS + FLOATING 5s INPUT TRACE
    const mx = gx + gw + 22;
    const my = gy;
    const mw = 304;

    this.drawHudText(ctx, 'SPEED // 速度', mx, my + 16, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: 0.88,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    if (this._depthGhost?.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.25 * st.opacity;
      this.drawHudText(
        ctx,
        String(Math.round(frame.speedKph)),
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

    this.drawHudText(ctx, String(Math.round(frame.speedKph)), mx, my + 98, {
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
    this.drawHudText(ctx, 'KM/H', mx + 132, my + 96, {
      font: typ.numericFont,
      size: 24,
      scaleX: 0.98,
      color: pal.primary,
      weight: '700',
      glowStrength: gs,
    });

    this.drawHudText(ctx, '回轉數 RPM', mx + mw, my + 16, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: 0.88,
      color: pal.textDim,
      align: 'right',
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, String(Math.round(frame.rpm)), mx + mw, my + 68, {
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

    this.drawPedalBar(ctx, mx, my + 124, mw, '油門 THR', frame.throttlePct, pal.throttle, theme, st.thrIntensity);
    this.drawPedalBar(ctx, mx, my + 160, mw, '煞車 BRK', frame.brakePct, pal.brake, theme, st.brkIntensity);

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
      ctx.save();
      ctx.beginPath();
      hist.forEach((p, idx) => {
        const px = tx + tw * (1 - p.ageSec / 5.0);
        const py = ty + th - (p.throttlePct / 100) * (th - 10) - 5;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.lineTo(tx + tw, ty + th - 2);
      ctx.lineTo(tx + tw * (1 - hist[0].ageSec / 5.0), ty + th - 2);
      ctx.closePath();
      ctx.fillStyle = pal.throttle;
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      hist.forEach((p, idx) => {
        const px = tx + tw * (1 - p.ageSec / 5.0);
        const py = ty + th - (p.throttlePct / 100) * (th - 10) - 5;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = pal.throttle;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = pal.throttle;
      ctx.shadowBlur = 7 * gs;
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      hist.forEach((p, idx) => {
        const px = tx + tw * (1 - p.ageSec / 5.0);
        const py = ty + th - (p.brakePct / 100) * (th - 10) - 5;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.lineTo(tx + tw, ty + th - 2);
      ctx.lineTo(tx + tw * (1 - hist[0].ageSec / 5.0), ty + th - 2);
      ctx.closePath();
      ctx.fillStyle = pal.brake;
      ctx.globalAlpha = 0.28;
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      hist.forEach((p, idx) => {
        const px = tx + tw * (1 - p.ageSec / 5.0);
        const py = ty + th - (p.brakePct / 100) * (th - 10) - 5;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = pal.brake;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = pal.brake;
      ctx.shadowBlur = 8 * gs;
      ctx.stroke();
    }

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(2, 6, 14, 0.72)';
    ctx.fillRect(tx + 4, ty + 3, 128, 14);
    this.drawHudText(ctx, '5s 踏板波形 INPUT TRACE', tx + 8, ty + 13, {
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
    this.renderGForceRadar(ctx, rx, ry, rw, rh, frame, theme, st.apexFxEnabled);

    ctx.restore();
  }

  drawPedalBar(ctx, x, y, w, label, pct, color, theme, fxBoost = 0) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    this.drawHudText(ctx, label, x, y + 17, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: 0.85,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });

    const barX = x + 74;
    const barW = w - 122;
    const barH = 18;
    const segs = 16;
    const gap = 3;
    const sw = (barW - gap * (segs - 1)) / segs;
    const lit = Math.round((pct / 100) * segs);

    ctx.save();
    for (let i = 0; i < segs; i++) {
      ctx.fillStyle = i < lit ? color : pal.unlitSeg;
      if (i < lit) {
        ctx.shadowColor = color;
        ctx.shadowBlur = (7 + fxBoost * 8) * gs;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.fillRect(barX + i * (sw + gap), y + 2, sw, barH);
    }
    ctx.restore();

    this.drawHudText(ctx, `${Math.round(pct)}%`, x + w, y + 18, {
      font: typ.numericFont,
      size: 20,
      scaleX: 0.96,
      color: pct > 5 ? color : pal.textDim,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });
  }

  renderGForceRadar(ctx, x, y, w, h, frame, theme, showPeakG = true) {
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    ctx.save();
    this.drawHudText(ctx, 'G-FORCE // 加速度雷達', x + w / 2, y + 19, {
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

    const discGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, maxR + 6);
    discGrad.addColorStop(0, 'rgba(0, 5, 12, 0.44)');
    discGrad.addColorStop(1, 'rgba(0, 5, 12, 0.14)');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 4, 0, Math.PI * 2);
    ctx.fill();

    [0.5, 1.0, 1.5].forEach((gRing) => {
      const r = (gRing / maxG) * maxR;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = gRing === 1.0 ? pal.panelBorder : 'rgba(255,255,255,0.20)';
      ctx.lineWidth = gRing === 1.0 ? 1.6 : 1;
      ctx.stroke();
    });

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - maxR - 6, cy);
    ctx.lineTo(cx + maxR + 6, cy);
    ctx.moveTo(cx, cy - maxR - 6);
    ctx.lineTo(cx, cy + maxR + 6);
    ctx.stroke();

    this.drawHudText(ctx, '1.0G', cx + 4, cy - (1.0 / maxG) * maxR + 11, {
      font: typ.monoFont,
      size: 10,
      scaleX: 1,
      color: pal.textDim,
      weight: '700',
      glowStrength: gs,
    });

    // Peak-G Ghost Diamond Marker (holds 2.5s peak point!)
    if (showPeakG && frame.peakG && frame.peakG.gTotal >= 0.72) {
      const pAlpha = Math.max(0.25, 1 - frame.peakG.ageSec / 2.5);
      const px = cx + Math.max(-maxR, Math.min(maxR, (frame.peakG.gLat / maxG) * maxR));
      const py = cy + Math.max(-maxR, Math.min(maxR, (frame.peakG.gLon / maxG) * maxR));
      const pCol = frame.peakG.gTotal >= 1.0 ? pal.accentWarm : pal.primary;

      ctx.save();
      ctx.globalAlpha = pAlpha;
      ctx.strokeStyle = pCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(px, py - 8);
      ctx.lineTo(px + 8, py);
      ctx.lineTo(px, py + 8);
      ctx.lineTo(px - 8, py);
      ctx.closePath();
      ctx.stroke();

      this.drawHudText(ctx, `PEAK ${frame.peakG.gTotal.toFixed(2)}G`, cx, cy + maxR - 6, {
        font: typ.numericFont,
        size: 13,
        scaleX: 0.96,
        color: pCol,
        glow: pCol,
        glowBlur: 6,
        align: 'center',
        weight: '700',
      });
      ctx.restore();
    }

    // Dynamic 1.4s G-tail
    const gTail = frame.gTail || [];
    for (let i = 1; i < gTail.length; i++) {
      const p0 = gTail[i - 1];
      const p1 = gTail[i];
      const alpha = Math.max(0.1, 1 - p1.ageSec / 1.4) * 0.8;
      const x0 = cx + Math.max(-maxR, Math.min(maxR, (p0.gLat / maxG) * maxR));
      const y0 = cy + Math.max(-maxR, Math.min(maxR, (p0.gLon / maxG) * maxR));
      const x1 = cx + Math.max(-maxR, Math.min(maxR, (p1.gLat / maxG) * maxR));
      const y1 = cy + Math.max(-maxR, Math.min(maxR, (p1.gLon / maxG) * maxR));
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = pal.primary;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const dotX = cx + Math.max(-maxR, Math.min(maxR, (frame.gLat / maxG) * maxR));
    const dotY = cy + Math.max(-maxR, Math.min(maxR, (frame.gLon / maxG) * maxR));
    const dotCol = frame.gTotal > 1.0 ? pal.danger : pal.primaryBright;

    ctx.beginPath();
    ctx.arc(dotX, dotY, 6.4, 0, Math.PI * 2);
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

    this.drawHudText(ctx, '橫向 LAT', x + 10, ryRead + 6, {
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

    this.drawHudText(ctx, '縱向 LON', x + w - 10, ryRead + 6, {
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
    const win = frame.coolantWindow;
    if (win && win.length > 0) {
      const isHotNow = frame.coolantC >= alertC;
      if (isHotNow) {
        // How long has it continuously been >= alertC?
        let lastCoolAge = null;
        for (let i = win.length - 1; i >= 0; i--) {
          if (win[i].coolantC < alertC) {
            lastCoolAge = win[i].ageSec;
            break;
          }
        }
        const activeDur = lastCoolAge === null ? 1.0 : lastCoolAge;
        realEnv = clamp01(activeDur / 0.45);
      } else {
        // Recently dropped below alertC -> smooth holographic collapse over 0.55s
        let lastHotAge = null;
        for (let i = win.length - 1; i >= 0; i--) {
          if (win[i].coolantC >= alertC) {
            lastHotAge = win[i].ageSec;
            break;
          }
        }
        if (lastHotAge !== null && lastHotAge < 0.55) {
          realEnv = clamp01(1 - lastHotAge / 0.55);
        }
      }
    } else if (frame.coolantC >= alertC) {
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

  renderEmergencyBanner(ctx, frame, theme, alertTemp, flashOn, isPreview, envelope = 1) {
    const env = clamp01(envelope);
    if (env <= 0.005) return;

    // Auto-center cleanly inside the exact live gap between MAGI and Tactical Map (zero overlap!)
    const vt = this._visorT || 0;
    const magiRight = Math.round(82 + vt * 52) + 602;
    const mapLeft = Math.round(1920 - 656 - (76 + vt * 66));
    const gapCx = (magiRight + mapLeft) / 2;

    const bw = 396;
    const bh = 86;
    const bx = Math.round(gapCx - bw / 2);
    const by = Math.round(48 - vt * 10);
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

    // Counter-scrolling top (rightward) & bottom (leftward) EVA hazard stripes!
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
    for (let sx = bx - pitch * 2 + scrollTop; sx < bx + bw + pitch * 2; sx += pitch) {
      ctx.beginPath();
      ctx.moveTo(sx, by - 1);
      ctx.lineTo(sx - 10, by + stripH + 1);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by + bh - stripH, bw, stripH);
    ctx.clip();
    ctx.fillStyle = '#FF1E26';
    ctx.fillRect(bx, by + bh - stripH, bw, stripH);
    ctx.strokeStyle = '#110202';
    ctx.lineWidth = 8.5;
    for (let sx = bx - pitch * 2 + scrollBot; sx < bx + bw + pitch * 2; sx += pitch) {
      ctx.beginPath();
      ctx.moveTo(sx, by + bh - stripH - 1);
      ctx.lineTo(sx - 10, by + bh + 1);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = '#FF2028';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    this.drawHudText(ctx, theme.copy.emergencyTitle, bx + 13, by + 56, {
      font: typ.kanjiFont,
      size: 35,
      scaleX: 0.82,
      color: '#FFFFFF',
      glow: '#FF1E26',
      glowBlur: 15,
      weight: '900',
    });

    const displayTemp = isPreview ? Math.max(frame.coolantC, alertTemp + 3) : frame.coolantC;
    this.drawHudText(
      ctx,
      isPreview ? 'EMERGENCY // 模擬警報' : 'MAGI WARNING // EMERGENCY',
      bx + 146,
      by + 31,
      {
        font: typ.numericFont,
        size: 13,
        scaleX: 0.98,
        color: '#FFDD44',
        weight: '700',
      }
    );
    this.drawHudText(ctx, theme.copy.emergencySub, bx + 146, by + 53, {
      font: typ.kanjiFont,
      size: 13.5,
      scaleX: 0.82,
      color: '#FFFFFF',
      weight: '800',
    });
    this.drawHudText(ctx, `${displayTemp}°C`, bx + bw - 12, by + 58, {
      font: typ.numericFont,
      size: 35,
      scaleX: 0.92,
      color: '#FFFFFF',
      glow: '#FF1E26',
      glowBlur: 14,
      align: 'right',
      weight: '700',
    });
    ctx.restore();
  }
}
