/**
 * EVA Telemetry HUD Renderer (1920x1080 logical canvas).
 *
 * Key Architecture:
 *  - Pluggable Theme Engine: Accepts any theme manifest following THEME_SPEC.md
 *    (dropped into `themes/*.theme.json` or imported live via the Studio UI).
 *  - Borderless Floating Projection (Default `backdrop: "none"`): Elements project
 *    directly over cockpit video with crisp dark readability halos + phosphor bloom
 *    (no opaque boxes), with optional `vignette` or `hex` backdrops.
 *  - Deterministic First-Person Mech Cockpit Inertia & 3-Layer Depth Parallax:
 *    Lateral cornering G, braking lunge/zoom, acceleration pullback, and high-RPM
 *    micro-vibration drive multi-plane parallax across Reticle (0.55x), Tactical
 *    Mid-Plane (1.0x), and Primary Telemetry Near-Plane (1.45x).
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
    textDim: 'rgba(210, 240, 255, 0.82)',
    nervColor: '#E62328',
    badgeBg: 'rgba(16, 73, 184, 0.85)',
    reticle: 'rgba(104, 220, 255, 0.34)',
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
    glowStrength: 1.0,
  },
  motion: {
    gSwayEnabled: true,
    swayX: 24,
    swayY: 18,
    rollDeg: 1.6,
    zoomScale: 0.028,
    vibrationPx: 1.4,
    parallax: {
      reticle: 0.55,
      mid: 1.0,
      near: 1.45,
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

// Seven-segment LED bitmask: [A(top), B(tr), C(br), D(bot), E(bl), F(tl), G(mid)]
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

// Deterministic pseudo-random [-1, 1] for reproducible 60fps micro-vibration
function detNoise(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export class EvaHudRenderer {
  constructor() {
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
    const tile = document.createElement('canvas');
    tile.width = Math.round(dx * 2);
    tile.height = Math.round(dy);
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

  /**
   * Compute deterministic first-person mech cockpit inertia state from live G-forces
   * and recent G history (exponential damping over last 0.25s for weighty, organic feel).
   */
  computeCockpitMotion(frame, theme, config) {
    const enabled = config.gSwayEnabled ?? theme.motion.gSwayEnabled;
    const intensity = (config.gSwayIntensity ?? 100) / 100;
    if (!enabled || intensity <= 0.001) {
      return { dx: 0, dy: 0, rollRad: 0, scale: 1, vibX: 0, vibY: 0 };
    }

    // Smoothly weight recent 0.28s G samples so inertia feels like a damped cockpit gimbal
    let gLatAcc = frame.gLat;
    let gLonAcc = frame.gLon;
    let wSum = 1.0;
    const tail = frame.gTail || [];
    for (let i = tail.length - 1; i >= 0; i--) {
      const p = tail[i];
      if (p.ageSec > 0.28) break;
      const w = Math.exp(-p.ageSec / 0.11);
      gLatAcc += p.gLat * w;
      gLonAcc += p.gLon * w;
      wSum += w;
    }
    const gLatEff = gLatAcc / wSum;
    const gLonEff = gLonAcc / wSum;

    // Clamped soft-knee saturation so extreme spikes never clip HUD off screen
    const softLat = Math.tanh(gLatEff / 1.35) * 1.35;
    const softLon = Math.tanh(gLonEff / 1.35) * 1.35;

    const m = theme.motion;
    // Right turn (+gLat) -> cockpit helmet shifts left (-dx) & rolls gently counter-clockwise
    const dx = -softLat * m.swayX * intensity;
    // Hard braking (-gLon) -> pilot pitches forward -> HUD shifts down (+dy) & scales subtly closer!
    // Hard accel (+gLon) -> pilot pushed back -> HUD pulls slightly up (-dy) & slightly back
    const dy = -softLon * m.swayY * intensity;
    const rollRad = (-softLat * m.rollDeg * intensity * Math.PI) / 180;
    const scale = 1 + Math.max(-0.025, Math.min(0.045, -softLon * m.zoomScale * intensity));

    // Subtle high-RPM / heavy-G chassis micro-vibration (deterministic per 60fps tick!)
    const rpmFactor = Math.max(0, (frame.rpm - 5000) / 1800);
    const brakeFactor = Math.max(0, (-gLonEff - 0.45) / 0.8);
    const vibAmp = m.vibrationPx * intensity * Math.min(1.6, rpmFactor * 0.75 + brakeFactor * 1.15);
    const tick = Math.floor(frame.videoTimeSec * 60);
    const vibX = vibAmp > 0.05 ? detNoise(tick * 1.7 + 3.1) * vibAmp : 0;
    const vibY = vibAmp > 0.05 ? detNoise(tick * 2.3 + 9.7) * vibAmp : 0;

    return { dx, dy, rollRad, scale, vibX, vibY };
  }

  /**
   * Apply depth-scaled 3D cockpit parallax transform centered on the pilot's eye point (960, 540).
   */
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

  /**
   * Render backdrop according to user preference:
   *  - 'none' (default): Pure borderless floating HUD — crisp hairline anchor ticks only, zero filled box!
   *  - 'vignette': Soft feathered dark radial shadow behind elements for ultra-bright sky contrast.
   *  - 'hex': Classic chamfered translucent EVA container with honeycomb texture.
   */
  drawZoneBackdrop(ctx, x, y, w, h, cut, theme, backdropMode, opacity) {
    if (backdropMode === 'none') {
      // Minimal open EVA optical corner brackets only — completely transparent interior!
      ctx.save();
      ctx.globalAlpha = opacity * 0.85;
      const len = 18;
      ctx.strokeStyle = theme.palette.primary;
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 4;
      ctx.beginPath();
      // Top-left open bracket
      ctx.moveTo(x, y + len);
      ctx.lineTo(x, y);
      ctx.lineTo(x + len + 12, y);
      // Bottom-right open bracket
      ctx.moveTo(x + w - len - 12, y + h);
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

    // 'hex' boxed panel mode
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
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw sharp floating HUD typography: first a tight dark legibility outline/halo
   * (so floating borderless text pops cleanly against bright sky or sunlight!),
   * followed by crisp colored fill + optional EVA phosphor bloom.
   */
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
    }
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleX, 1);
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;

    if (halo) {
      // Crisp dark outline + shadow makes floating borderless HUD razor-legible over bright clouds!
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2.4, size * 0.085);
      ctx.strokeStyle = 'rgba(0, 4, 10, 0.86)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
      ctx.shadowBlur = Math.max(4, size * 0.16);
      ctx.strokeText(text, 0, 0);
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

    // Dark backing halo for borderless contrast
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(-4, -15);
    ctx.bezierCurveTo(6, -24, 23, -20, 22, -7);
    ctx.bezierCurveTo(32, -5, 34, 7, 21, 11);
    ctx.bezierCurveTo(26, 19, 19, 27, 11, 22);
    ctx.lineTo(15, 29);
    ctx.lineTo(-10, -2);
    ctx.bezierCurveTo(-12, -9, -9, -13, -4, -15);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-14, -4);
    ctx.lineTo(18, 30);
    ctx.stroke();

    ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
    ctx.shadowBlur = 6;
    ctx.font = `900 17px ${BASE_THEME.typography.kanjiFont}`;
    ctx.lineWidth = 3;
    ctx.strokeText('NE', -2, 8);
    ctx.strokeText('RV', 6, 24);
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.fillStyle = color;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('NE', -2, 8);
    ctx.fillText('RV', 6, 24);
    ctx.restore();
  }

  drawSevenSegDigit(ctx, ch, x, y, w, h, t, litColor, ghostColor, glowColor, glowStrength = 1) {
    const mask = SEG_MAP[ch];
    if (!mask) return;
    const g = 1.6;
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
        ctx.strokeStyle = 'rgba(0, 4, 12, 0.85)';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.fillStyle = litColor;
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = 10 * glowStrength;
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
        const dotR = thickness * 0.55;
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

    const pad = 14;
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
      speedKph: p.speedKph,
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
   * Subtle first-person Entry Plug / mech visor optical arcs along outer left/right edges.
   * Never crosses center windshield — gives an unmistakable cockpit depth layer!
   */
  renderCockpitReticle(ctx, frame, theme, opacity) {
    ctx.save();
    ctx.globalAlpha = opacity * 0.72;
    ctx.strokeStyle = theme.palette.reticle;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4;

    // Left peripheral Entry Plug optical arc + pitch ruler ticks (responds subtly to gLon!)
    const pitchOff = Math.max(-28, Math.min(28, -frame.gLon * 24));
    ctx.beginPath();
    ctx.arc(360, 540, 336, Math.PI * 0.84, Math.PI * 1.16);
    ctx.stroke();

    // Right peripheral optical arc
    ctx.beginPath();
    ctx.arc(1560, 540, 336, -Math.PI * 0.16, Math.PI * 0.16);
    ctx.stroke();

    // Fine elevation ladder ticks along left/right inner arcs
    for (let i = -3; i <= 3; i++) {
      const ty = 540 + i * 32 + pitchOff;
      const tickW = i === 0 ? 16 : 8;
      ctx.beginPath();
      ctx.moveTo(28, ty);
      ctx.lineTo(28 + tickW, ty);
      ctx.moveTo(1892, ty);
      ctx.lineTo(1892 - tickW, ty);
      ctx.stroke();
    }

    // Subtle lateral G horizon chevron at top-center visor rim
    const latShift = Math.max(-70, Math.min(70, frame.gLat * 48));
    ctx.beginPath();
    ctx.moveTo(860, 14);
    ctx.lineTo(1060, 14);
    ctx.stroke();
    ctx.fillStyle = theme.palette.primary;
    ctx.beginPath();
    ctx.moveTo(960 + latShift, 16);
    ctx.lineTo(954 + latShift, 24);
    ctx.lineTo(966 + latShift, 24);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /**
   * Main deterministic frame render entry point.
   */
  render(ctx, frame, track, config, themeObj = null) {
    const W = 1920;
    const H = 1080;
    const theme = resolveTheme(themeObj);
    const opacity = config.opacity ?? 0.95;
    const backdropMode = config.backdrop ?? theme.chrome.backdrop ?? 'none';

    ctx.save();
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.scale(ctx.canvas.width / W, ctx.canvas.height / H);

    if (!frame) {
      ctx.restore();
      return;
    }

    const motion = this.computeCockpitMotion(frame, theme, config);
    const pDepth = theme.motion.parallax;

    const redlineRpm = config.redlineRpm ?? 6350;
    const coolantWarnC = config.coolantWarnC ?? 100;
    const coolantAlertC = config.coolantAlertC ?? 105;

    const isOverRev = frame.rpm >= redlineRpm;
    const isFullThrottle = frame.throttlePct >= 90;
    const isHardBraking = frame.brakePct >= 38 || frame.gLon <= -0.58;
    const isCoolantEmergency = frame.coolantC >= coolantAlertC || Boolean(config.previewAlert);
    const flashOn = Math.floor(frame.videoTimeSec * 4.8) % 2 === 0;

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

    // PLANE 0 (Far Optical Depth): Entry Plug Peripheral Visor Reticle
    const showReticle = config.showReticle ?? theme.chrome.showReticle;
    if (showReticle) {
      this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
        this.renderCockpitReticle(ctx, frame, theme, opacity);
      });
    }

    // Optional theme custom decoration hook (for advanced JS plugins)
    if (typeof theme.renderDecor === 'function') {
      this.withParallaxLayer(ctx, motion, pDepth.reticle, () => {
        theme.renderDecor(ctx, frame, theme, config);
      });
    }

    // PLANE 1 (Mid Tactical Depth): Top-Left MAGI & Pilot ID + Top-Right Tactical Map & Timing
    this.withParallaxLayer(ctx, motion, pDepth.mid, () => {
      if (config.showMagi !== false) {
        this.renderTopLeftMagi(ctx, frame, theme, config, {
          opacity,
          backdropMode,
          statusEn,
          statusZh,
          statusColor,
          coolantWarnC,
          coolantAlertC,
        });
      }
      if (config.showMap !== false) {
        this.renderTopRightMapTiming(ctx, frame, track, theme, config, backdropMode, opacity);
      }
    });

    // PLANE 2 (Near Instrument Depth): Bottom-Right Primary Telemetry Bay + Emergency Banner
    this.withParallaxLayer(ctx, motion, pDepth.near, () => {
      if (config.showTelemetry !== false) {
        this.renderBottomRightTelemetry(ctx, frame, theme, config, {
          opacity,
          backdropMode,
          isOverRev,
          flashOn,
          redlineRpm,
        });
      }
      if (isCoolantEmergency && config.showAlerts !== false) {
        this.renderEmergencyBanner(ctx, frame, theme, coolantAlertC, flashOn, Boolean(config.previewAlert));
      }
    });

    ctx.restore();
  }

  renderTopLeftMagi(ctx, frame, theme, config, st) {
    const x = 42;
    const y = 30;
    const w = 486;
    const h = 196;
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    this.drawZoneBackdrop(ctx, x, y, w, h, 16, theme, st.backdropMode, st.opacity);

    ctx.save();
    ctx.globalAlpha = st.opacity;

    // Unit number plate [00] / [01] / [02] / [GT]
    const bx = x + 14;
    const by = y + 12;
    const unitNum = (config.unitNumber || theme.unitNumber || '00').slice(0, 2).toUpperCase();
    ctx.save();
    ctx.fillStyle = pal.badgeBg;
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 8;
    ctx.fillRect(bx, by, 54, 42);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(bx, by, 54, 42);
    if (/^\d{2}$/.test(unitNum)) {
      this.drawSevenSegString(ctx, unitNum, bx + 7, by + 7, 16, 28, 3.2, 6, '#FFFFFF', 'rgba(255,255,255,0.16)', pal.primary, gs);
    } else {
      this.drawHudText(ctx, unitNum, bx + 27, by + 30, {
        font: typ.numericFont,
        size: 28,
        scaleX: 1,
        color: '#FFFFFF',
        align: 'center',
        halo: false,
      });
    }
    ctx.restore();

    const pilotText = config.pilotLabel || theme.defaultPilotLabel;
    this.drawHudText(ctx, pilotText, bx + 66, by + 23, {
      font: typ.kanjiFont,
      size: 21,
      scaleX: typ.kanjiScaleX,
      color: pal.primaryBright,
      glow: pal.primary,
      glowBlur: 9,
      weight: '900',
      glowStrength: gs,
    });

    this.drawHudText(ctx, `SYSTEM STATUS: ${st.statusEn} // ${st.statusZh}`, bx + 66, by + 43, {
      font: typ.numericFont,
      size: 15,
      scaleX: 0.96,
      color: st.statusColor,
      glow: st.statusColor,
      glowBlur: 7,
      weight: '700',
      glowStrength: gs,
    });

    if (theme.chrome.showNervMark !== false) {
      this.drawNervMark(ctx, x + w - 32, y + 34, 0.72, pal.nervColor);
    }

    // Crisp floating separator rule
    ctx.save();
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.2;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(x + 14, y + 63);
    ctx.lineTo(x + w - 14, y + 63);
    ctx.stroke();
    ctx.restore();

    this.drawHudText(ctx, theme.copy.magiHeader, x + 16, y + 81, {
      font: typ.kanjiFont,
      size: 13,
      scaleX: 0.9,
      color: pal.textDim,
      weight: '700',
      glowStrength: gs,
    });

    const coolState =
      frame.coolantC >= st.coolantAlertC ? 'danger' : frame.coolantC >= st.coolantWarnC ? 'warn' : 'ok';
    const intakeState = frame.intakeC >= 55 ? 'danger' : frame.intakeC >= 46 ? 'warn' : 'ok';
    const loadState = frame.engineLoad >= 98 ? 'warn' : 'ok';

    const nodes = [
      {
        id: 'MELCHIOR·1',
        label: '冷卻水溫',
        val: `${frame.coolantC}°C`,
        state: coolState,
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

    const nodeW = 112;
    const nodeH = 92;
    const nodeY = y + 91;
    const gap = 10;

    nodes.forEach((n, idx) => {
      const nx = x + 14 + idx * (nodeW + gap);
      const col = n.state === 'danger' ? pal.danger : n.state === 'warn' ? pal.magiWarn : pal.magiOk;
      const cut = 11;

      ctx.save();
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

      // In floating mode keep fill super airy (just subtle tint for crisp bevel silhouette!)
      ctx.fillStyle =
        n.state === 'danger'
          ? 'rgba(255, 30, 38, 0.24)'
          : st.backdropMode === 'none'
            ? 'rgba(3, 8, 16, 0.28)'
            : 'rgba(62, 232, 150, 0.06)';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8;
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 6;
      ctx.stroke();

      this.drawHudText(ctx, n.id, nx + nodeW / 2, nodeY + 17, {
        font: typ.numericFont,
        size: 13,
        scaleX: 0.96,
        color: col,
        align: 'center',
        weight: '700',
        glowStrength: gs,
      });

      this.drawHudText(ctx, n.val, nx + nodeW / 2, nodeY + 50, {
        font: typ.numericFont,
        size: 32,
        scaleX: 0.96,
        color: '#FFFFFF',
        glow: col,
        glowBlur: 8,
        align: 'center',
        weight: '700',
        glowStrength: gs,
      });

      this.drawHudText(ctx, `${n.label}・${n.verdict}`, nx + nodeW / 2, nodeY + 77, {
        font: typ.kanjiFont,
        size: 13,
        scaleX: 0.84,
        color: col,
        glow: col,
        glowBlur: 5,
        align: 'center',
        weight: '800',
        glowStrength: gs,
      });
      ctx.restore();
    });

    const vx = x + 380;
    const allOk = coolState === 'ok' && intakeState === 'ok';
    const anyDanger = coolState === 'danger' || intakeState === 'danger';
    const vCol = anyDanger ? pal.danger : allOk ? pal.magiOk : pal.magiWarn;

    this.drawHudText(ctx, anyDanger ? '警戒' : '全會', vx + 44, nodeY + 33, {
      font: typ.kanjiFont,
      size: 28,
      scaleX: 0.82,
      color: vCol,
      glow: vCol,
      glowBlur: 10,
      align: 'center',
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, anyDanger ? '態勢' : '一致', vx + 44, nodeY + 64, {
      font: typ.kanjiFont,
      size: 28,
      scaleX: 0.82,
      color: vCol,
      glow: vCol,
      glowBlur: 10,
      align: 'center',
      weight: '900',
      glowStrength: gs,
    });
    this.drawHudText(ctx, anyDanger ? 'CAUTION' : 'UNANIMOUS', vx + 44, nodeY + 84, {
      font: typ.numericFont,
      size: 12,
      scaleX: 0.96,
      color: pal.textDim,
      align: 'center',
      weight: '700',
      glowStrength: gs,
    });

    ctx.restore();
  }

  renderTopRightMapTiming(ctx, frame, track, theme, config, backdropMode, opacity) {
    const w = 524;
    const h = 204;
    const x = 1920 - w - 42;
    const y = 30;
    const pal = theme.palette;
    const typ = theme.typography;
    const gs = theme.chrome.glowStrength;

    this.drawZoneBackdrop(ctx, x, y, w, h, 16, theme, backdropMode, opacity);

    ctx.save();
    ctx.globalAlpha = opacity;

    const trackLabel = config.trackLabel || track?.shortName || 'CIRCUIT';
    this.drawHudText(ctx, `${theme.copy.mapPrefix} // ${trackLabel}`, x + 16, y + 24, {
      font: typ.numericFont,
      size: 16,
      scaleX: 0.98,
      color: pal.primary,
      glow: pal.primary,
      glowBlur: 6,
      weight: '700',
      glowStrength: gs,
    });
    this.drawHudText(ctx, `GNSS ${frame.sats} SAT`, x + w - 16, y + 24, {
      font: typ.monoFont,
      size: 12,
      scaleX: 1,
      color: pal.textDim,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    ctx.save();
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.2;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(x + 14, y + 34);
    ctx.lineTo(x + w - 14, y + 34);
    ctx.stroke();
    ctx.restore();

    // Left: Floating Tactical Track Vector Outline
    const mapX = x + 14;
    const mapY = y + 42;
    const mapW = 216;
    const mapH = 148;

    ctx.save();
    this.ensureTrackProjection(track, mapX, mapY, mapW, mapH);

    if (this.mapPoints.length > 2) {
      ctx.beginPath();
      this.mapPoints.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.strokeStyle = 'rgba(0, 4, 10, 0.84)';
      ctx.lineWidth = 8.5;
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.8;
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 9 * gs;
      ctx.stroke();
      ctx.shadowBlur = 0;

      if (this.sfPoint) {
        ctx.strokeStyle = pal.danger;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(this.sfPoint.x - this.sfNormal.x * 10, this.sfPoint.y - this.sfNormal.y * 10);
        ctx.lineTo(this.sfPoint.x + this.sfNormal.x * 10, this.sfPoint.y + this.sfNormal.y * 10);
        ctx.stroke();
      }

      if (this.project) {
        const cur = this.project(frame.lat, frame.lon);
        const pulse = (frame.videoTimeSec * 1.4) % 1;
        ctx.beginPath();
        ctx.arc(cur.x, cur.y, 6 + pulse * 12, 0, Math.PI * 2);
        ctx.strokeStyle = pal.danger;
        ctx.globalAlpha = (1 - pulse) * 0.8;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.globalAlpha = opacity;

        ctx.beginPath();
        ctx.arc(cur.x, cur.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowColor = pal.danger;
        ctx.shadowBlur = 12 * gs;
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = pal.danger;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Right: Floating 7-Segment LED Lap Timer + Best + Live Delta
    const tx = mapX + mapW + 16;
    const ty = mapY;

    const lapLabel = frame.lapNumber > 0 ? `第 ${String(frame.lapNumber).padStart(2, '0')} 圈 // CURRENT LAP` : 'OUT LAP // 暖胎圈';
    this.drawHudText(ctx, lapLabel, tx, ty + 15, {
      font: typ.kanjiFont,
      size: 14,
      scaleX: 0.88,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });

    const lapStr = frame.lapNumber > 0 ? formatLapTime(frame.lapTimeSec) : '00:00.000';
    this.drawSevenSegString(
      ctx,
      lapStr,
      tx,
      ty + 27,
      21,
      42,
      4.2,
      6.5,
      pal.primaryBright,
      pal.unlitSeg,
      pal.primary,
      gs
    );

    const bestY = ty + 94;
    this.drawHudText(ctx, '最佳單圈 BEST', tx, bestY, {
      font: typ.kanjiFont,
      size: 13,
      scaleX: 0.86,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    const bestStr = frame.bestLapSec ? formatLapTime(frame.bestLapSec) : '--:--.---';
    this.drawHudText(ctx, bestStr, x + w - 16, bestY + 2, {
      font: typ.numericFont,
      size: 24,
      scaleX: 1,
      color: pal.primary,
      glow: pal.primary,
      glowBlur: 7,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    const dy = ty + 122;
    const dSec = frame.lapNumber > 0 ? frame.deltaSec : 0;
    const dSign = dSec <= 0 ? '-' : '+';
    const dCol = frame.lapNumber === 0 ? pal.textDim : dSec <= 0 ? pal.magiOk : pal.danger;
    const dText = frame.lapNumber > 0 ? `${dSign}${Math.abs(dSec).toFixed(2)}s` : '±0.00s';

    this.drawHudText(ctx, '即時差值 DELTA', tx, dy, {
      font: typ.kanjiFont,
      size: 13,
      scaleX: 0.86,
      color: pal.textDim,
      weight: '800',
      glowStrength: gs,
    });
    this.drawHudText(ctx, dText, x + w - 16, dy + 2, {
      font: typ.numericFont,
      size: 24,
      scaleX: 1,
      color: dCol,
      glow: dCol,
      glowBlur: 8,
      align: 'right',
      weight: '700',
      glowStrength: gs,
    });

    const barX = tx;
    const barY = dy + 12;
    const barW = x + w - 16 - tx;
    const barH = 9;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);
    const midX = barX + barW / 2;
    const normDelta = Math.max(-1, Math.min(1, dSec / 2.0));
    if (frame.lapNumber > 0 && Math.abs(normDelta) > 0.01) {
      const fillW = Math.abs(normDelta) * (barW / 2);
      ctx.fillStyle = dCol;
      ctx.shadowColor = dCol;
      ctx.shadowBlur = 8 * gs;
      if (normDelta < 0) ctx.fillRect(midX - fillW, barY, fillW, barH);
      else ctx.fillRect(midX, barY, fillW, barH);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(midX - 1, barY - 2, 2, barH + 4);
    ctx.restore();

    ctx.restore();
  }

  renderBottomRightTelemetry(ctx, frame, theme, config, st) {
    const w = 804;
    const h = 340;
    const x = 1920 - w - 42;
    const y = 1080 - h - 32;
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
        ctx.shadowBlur = 10 * gs;
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 3;
      }
      ctx.fillRect(sx, rpmBarY, segW, rpmBarH);
    }
    ctx.restore();

    // 2. LEFT COLUMN: FLOATING CORNER-BRACKETED GIANT GEAR FRAME
    const gx = x + 18;
    const gy = y + 56;
    const gw = 204;
    const gh = 264;

    ctx.save();
    // Thin hairline frame + heavy EVA corner brackets
    ctx.strokeStyle = st.isOverRev ? pal.danger : pal.panelBorder;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(gx, gy, gw, gh);

    const br = 22;
    const brCol = st.isOverRev ? pal.danger : pal.primary;
    ctx.strokeStyle = brCol;
    ctx.lineWidth = 4;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 5;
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

    const gearStr = frame.gear > 0 ? String(frame.gear) : 'N';
    const popFactor =
      frame.sinceShiftSec < 0.22 ? 1 + 0.14 * (1 - frame.sinceShiftSec / 0.22) : 1.0;
    const gearColor = st.isOverRev ? pal.danger : pal.primary;

    ctx.save();
    ctx.translate(gx + gw / 2, gy + gh * 0.54);
    ctx.scale(popFactor * 0.9, popFactor);
    ctx.font = `900 176px ${typ.kanjiFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0, 4, 12, 0.88)';
    ctx.strokeText(gearStr, 0, 0);
    ctx.fillStyle = gearColor;
    ctx.shadowColor = gearColor;
    ctx.shadowBlur = (st.isOverRev ? 30 : 22) * gs;
    ctx.fillText(gearStr, 0, 0);
    ctx.restore();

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
    this.drawHudText(ctx, String(Math.round(frame.speedKph)), mx, my + 98, {
      font: typ.numericFont,
      size: 98,
      scaleX: 0.95,
      color: '#FFFFFF',
      glow: pal.primary,
      glowBlur: 14,
      weight: '700',
      glowStrength: gs,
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

    this.drawPedalBar(ctx, mx, my + 124, mw, '油門 THR', frame.throttlePct, pal.throttle, theme);
    this.drawPedalBar(ctx, mx, my + 160, mw, '煞車 BRK', frame.brakePct, pal.brake, theme);

    // 5s Floating Trace Graph (subtle dark floor + hairline border, no bulky box)
    const tx = mx;
    const ty = my + 196;
    const tw = mw;
    const th = 68;
    ctx.save();
    ctx.fillStyle = st.backdropMode === 'none' ? 'rgba(0, 4, 10, 0.34)' : 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(tx, ty, tw, th);
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1;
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
      // Throttle area + glowing curve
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
      ctx.globalAlpha = 0.2;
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

      // Brake area + glowing curve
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
      ctx.globalAlpha = 0.25;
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

    // 4. RIGHT COLUMN: FLOATING G-FORCE RADAR
    const rx = mx + mw + 22;
    const ry = gy;
    const rw = x + w - 18 - rx;
    const rh = gh;
    this.renderGForceRadar(ctx, rx, ry, rw, rh, frame, theme);

    ctx.restore();
  }

  drawPedalBar(ctx, x, y, w, label, pct, color, theme) {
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
        ctx.shadowBlur = 7 * gs;
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = 2;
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

  renderGForceRadar(ctx, x, y, w, h, frame, theme) {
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

    // Subtle dark disc shadow behind floating rings so radar stays readable against bright glare
    const discGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, maxR + 6);
    discGrad.addColorStop(0, 'rgba(0, 5, 12, 0.42)');
    discGrad.addColorStop(1, 'rgba(0, 5, 12, 0.14)');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 4, 0, Math.PI * 2);
    ctx.fill();

    // Concentric 0.5G / 1.0G / 1.5G rings
    [0.5, 1.0, 1.5].forEach((gRing) => {
      const r = (gRing / maxG) * maxR;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = gRing === 1.0 ? pal.panelBorder : 'rgba(255,255,255,0.20)';
      ctx.lineWidth = gRing === 1.0 ? 1.6 : 1;
      ctx.stroke();
    });

    // Crosshairs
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

    // Dynamic G-Force Tail (last 1.4s)
    const gTail = frame.gTail || [];
    for (let i = 1; i < gTail.length; i++) {
      const p0 = gTail[i - 1];
      const p1 = gTail[i];
      const alpha = Math.max(0.1, 1 - p1.ageSec / 1.4) * 0.78;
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
    const dotCol = frame.gTotal > 1.05 ? pal.danger : pal.primaryBright;

    ctx.beginPath();
    ctx.arc(dotX, dotY, 6.2, 0, Math.PI * 2);
    ctx.fillStyle = dotCol;
    ctx.shadowColor = dotCol;
    ctx.shadowBlur = 14 * gs;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Digital Lat / Lon readouts below radar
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

  renderEmergencyBanner(ctx, frame, theme, alertTemp, flashOn, isPreview) {
    const bw = 660;
    const bh = 114;
    const bx = (1920 - bw) / 2;
    const by = 28;
    const typ = theme.typography;

    ctx.save();
    ctx.fillStyle = flashOn ? 'rgba(138, 8, 12, 0.88)' : 'rgba(20, 4, 6, 0.84)';
    ctx.fillRect(bx, by, bw, bh);

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, 10);
    ctx.rect(bx, by + bh - 10, bw, 10);
    ctx.clip();
    ctx.fillStyle = '#FF1E26';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#110202';
    ctx.lineWidth = 10;
    for (let sx = bx - 20; sx < bx + bw + 40; sx += 24) {
      ctx.beginPath();
      ctx.moveTo(sx, by);
      ctx.lineTo(sx - 18, by + bh);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = '#FF2028';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    this.drawHudText(ctx, theme.copy.emergencyTitle, bx + 28, by + 76, {
      font: typ.kanjiFont,
      size: 56,
      scaleX: 0.84,
      color: '#FFFFFF',
      glow: '#FF1E26',
      glowBlur: 18,
      weight: '900',
    });

    const displayTemp = isPreview ? Math.max(frame.coolantC, alertTemp + 3) : frame.coolantC;
    this.drawHudText(ctx, isPreview ? 'EMERGENCY // 模擬警報' : 'MAGI SYSTEM WARNING // EMERGENCY', bx + 258, by + 36, {
      font: typ.numericFont,
      size: 18,
      scaleX: 1,
      color: '#FFDD44',
      weight: '700',
    });
    this.drawHudText(ctx, theme.copy.emergencySub, bx + 258, by + 64, {
      font: typ.kanjiFont,
      size: 20,
      scaleX: 0.88,
      color: '#FFFFFF',
      weight: '800',
    });
    this.drawHudText(ctx, `${displayTemp}°C`, bx + bw - 26, by + 80, {
      font: typ.numericFont,
      size: 54,
      scaleX: 0.96,
      color: '#FFFFFF',
      glow: '#FF1E26',
      glowBlur: 14,
      align: 'right',
      weight: '700',
    });
    ctx.restore();
  }
}
