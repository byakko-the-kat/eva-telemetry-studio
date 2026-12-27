#!/usr/bin/env node
/**
 * Generates macOS HIG-compliant `packaging/assets/app-icon-1024.png` (824x824 squircle
 * with subtle drop shadow inside 1024x1024 canvas) and full-bleed multi-size Windows
 * `packaging/assets/app.ico` (16/24/32/48/64/128/256px PNG-in-ICO) using Skia (@napi-rs/canvas).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ASSETS_DIR = path.join(__dirname, 'assets');
fs.mkdirSync(ASSETS_DIR, { recursive: true });

/**
 * Trace an authentic Apple macOS continuous squircle (flat edges + smooth continuous corners,
 * matching Apple's 824x824 @ r=185px HIG template so macOS Sequoia/Tahoe never clips corners).
 */
function traceSquircle(ctx, cx, cy, halfSize) {
  const x = cx - halfSize;
  const y = cy - halfSize;
  const w = halfSize * 2;
  const h = halfSize * 2;
  const r = w * 0.2237; // Apple official macOS icon corner ratio (184.3px on 824px)
  const k = r * 1.2819; // Continuous curvature control extension (Apple smooth-corner Bezier)
  const c = r * 0.448;

  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.lineTo(x + w - k, y);
  ctx.bezierCurveTo(x + w - c, y, x + w, y + c, x + w, y + k);
  ctx.lineTo(x + w, y + h - k);
  ctx.bezierCurveTo(x + w, y + h - c, x + w - c, y + h, x + w - k, y + h);
  ctx.lineTo(x + k, y + h);
  ctx.bezierCurveTo(x + c, y + h, x, y + h - c, x, y + h - k);
  ctx.lineTo(x, y + k);
  ctx.bezierCurveTo(x, y + c, x + c, y, x + k, y);
  ctx.closePath();
}

const NERV_LEAF_PTS = [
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
 * Render the EVA Telemetry Studio icon at `size` px.
 * @param {number} size Canvas size in px
 * @param {{ padRatio: number, withShadow: boolean }} opts
 */
function renderIconCanvas(size, { padRatio = 824 / 1024, withShadow = true } = {}) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const box = size * padRatio;
  const half = box / 2;
  const u = box / 824; // normalized unit (1 u = 1px on 824px HIG plate)

  // 1. Soft macOS HIG contact + ambient shadow behind squircle
  if (withShadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 32 * u;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 16 * u;
    traceSquircle(ctx, cx, cy, half);
    ctx.fillStyle = '#070A11';
    ctx.fill();
    ctx.restore();
  }

  // 2. Clip everything cleanly inside the continuous Apple squircle
  ctx.save();
  traceSquircle(ctx, cx, cy, half);
  ctx.clip();

  // Deep NERV cockpit titanium-obsidian gradient
  const bgGrad = ctx.createLinearGradient(cx, cy - half, cx, cy + half);
  bgGrad.addColorStop(0.0, '#161D2C');
  bgGrad.addColorStop(0.32, '#0B101A');
  bgGrad.addColorStop(0.75, '#070A11');
  bgGrad.addColorStop(1.0, '#04060A');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(cx - half, cy - half, box, box);

  // Subtle top cockpit glass sheen (gives authentic macOS tactile depth)
  const topSheen = ctx.createRadialGradient(cx, cy - half * 0.92, 10 * u, cx, cy - half * 0.65, half * 1.15);
  topSheen.addColorStop(0, 'rgba(130, 210, 255, 0.16)');
  topSheen.addColorStop(0.5, 'rgba(104, 220, 255, 0.04)');
  topSheen.addColorStop(1, 'rgba(104, 220, 255, 0)');
  ctx.fillStyle = topSheen;
  ctx.fillRect(cx - half, cy - half, box, box);

  // Warm crimson radial ambient aura behind NERV crest
  const redAura = ctx.createRadialGradient(cx + 30 * u, cy - 26 * u, 20 * u, cx + 10 * u, cy - 10 * u, 370 * u);
  redAura.addColorStop(0, 'rgba(230, 35, 40, 0.28)');
  redAura.addColorStop(0.55, 'rgba(230, 35, 40, 0.08)');
  redAura.addColorStop(1, 'rgba(230, 35, 40, 0)');
  ctx.fillStyle = redAura;
  ctx.fillRect(cx - half, cy - half, box, box);

  // 3. Precision Telemetry G-Radar background rings & subtle HUD ticks
  ctx.save();
  ctx.translate(cx, cy - 12 * u);

  // Concentric G-force radar circles
  ctx.strokeStyle = 'rgba(104, 220, 255, 0.11)';
  ctx.lineWidth = Math.max(1, 2 * u);
  for (const r of [165, 258, 338]) {
    ctx.beginPath();
    ctx.arc(0, 0, r * u, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Fine tactical crosshair axes
  ctx.strokeStyle = 'rgba(104, 220, 255, 0.075)';
  ctx.lineWidth = Math.max(1, 1.8 * u);
  ctx.beginPath();
  ctx.moveTo(-360 * u, 0);
  ctx.lineTo(360 * u, 0);
  ctx.moveTo(0, -350 * u);
  ctx.lineTo(0, 350 * u);
  ctx.stroke();

  // Telemetry sweep arc (upper-left to lower-left cyan technical accent)
  ctx.strokeStyle = 'rgba(104, 220, 255, 0.42)';
  ctx.lineWidth = Math.max(1.5, 5.5 * u);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 338 * u, Math.PI * 0.68, Math.PI * 1.18);
  ctx.stroke();

  // Peak G-load red/amber outer arc accent (top-right)
  ctx.strokeStyle = 'rgba(255, 154, 31, 0.50)';
  ctx.lineWidth = Math.max(1.5, 5.5 * u);
  ctx.beginPath();
  ctx.arc(0, 0, 338 * u, -Math.PI * 0.42, -Math.PI * 0.16);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(230, 35, 40, 0.65)';
  ctx.lineWidth = Math.max(1.5, 5.5 * u);
  ctx.beginPath();
  ctx.arc(0, 0, 338 * u, -Math.PI * 0.13, Math.PI * 0.06);
  ctx.stroke();

  ctx.restore();

  // 4. Inner precision corner reticle brackets (safely inset well inside squircle!)
  if (size >= 48) {
    const inset = half - 92 * u;
    const arm = 30 * u;
    ctx.save();
    ctx.strokeStyle = 'rgba(230, 35, 40, 0.48)';
    ctx.lineWidth = Math.max(1.5, 4.2 * u);
    ctx.lineCap = 'square';
    const corners = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (const [sx, sy] of corners) {
      const bx = cx + sx * inset;
      const by = cy + sy * inset;
      ctx.beginPath();
      ctx.moveTo(bx - sx * arm, by);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by - sy * arm);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Iconic NERV Fig-Leaf + NE / RV Emblem (shifted slightly up to balance RPM bar)
  const nervScale = 10.6 * u;
  const nervCx = cx + 6 * u;
  const nervCy = cy - 22 * u;

  // Leaf with subtle crimson metallic gradient & glow
  ctx.save();
  ctx.translate(nervCx, nervCy);
  ctx.shadowColor = 'rgba(230, 35, 40, 0.55)';
  ctx.shadowBlur = 26 * u;
  const leafGrad = ctx.createLinearGradient(-120 * u, -280 * u, 240 * u, 200 * u);
  leafGrad.addColorStop(0.0, '#FF4246');
  leafGrad.addColorStop(0.45, '#E62328');
  leafGrad.addColorStop(1.0, '#B91319');
  ctx.fillStyle = leafGrad;
  ctx.beginPath();
  NERV_LEAF_PTS.forEach(([px, py], idx) => {
    const x = px * nervScale;
    const y = py * nervScale;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Serif NE / RV clipped strictly along the 45-degree diagonal below the leaf stem
  ctx.save();
  ctx.translate(nervCx, nervCy);
  ctx.beginPath();
  // Diagonal matching original SVG: (-16, -22.2) -> (22.6, 18.2) in local leaf coords
  ctx.moveTo(-16.2 * nervScale, -22.0 * nervScale);
  ctx.lineTo(22.4 * nervScale, 18.4 * nervScale);
  ctx.lineTo(22.4 * nervScale, 34.0 * nervScale);
  ctx.lineTo(-34.0 * nervScale, 34.0 * nervScale);
  ctx.lineTo(-34.0 * nervScale, -22.0 * nervScale);
  ctx.closePath();
  ctx.clip();

  ctx.shadowColor = 'rgba(230, 35, 40, 0.45)';
  ctx.shadowBlur = 14 * u;
  ctx.fillStyle = '#F22A2F';
  ctx.font = `900 ${18.0 * nervScale}px Georgia, "Times New Roman", serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('NE', -24.4 * nervScale, 4.4 * nervScale);
  ctx.fillText('RV', -8.0 * nervScale, 19.2 * nervScale);
  ctx.restore();

  // 6. Signature Motorsport Telemetry RPM Shift-Bar along bottom inner deck
  const segCount = 12;
  const barW = 470 * u;
  const barH = 28 * u;
  const segGap = 9 * u;
  const segW = (barW - segGap * (segCount - 1)) / segCount;
  const barX = cx - barW / 2;
  const barY = cy + half - 104 * u;

  ctx.save();
  for (let i = 0; i < segCount; i++) {
    const sx = barX + i * (segW + segGap);
    let col;
    let glow;
    if (i < 7) {
      col = '#68DCFF';
      glow = 'rgba(104, 220, 255, 0.55)';
    } else if (i < 10) {
      col = '#FF9A1F';
      glow = 'rgba(255, 154, 31, 0.55)';
    } else {
      col = '#FF2A32';
      glow = 'rgba(255, 42, 50, 0.65)';
    }
    ctx.shadowColor = glow;
    ctx.shadowBlur = 10 * u;
    ctx.fillStyle = col;
    // Slight chamfered parallelogram telemetry bars
    const slant = 5 * u;
    ctx.beginPath();
    ctx.moveTo(sx + slant, barY);
    ctx.lineTo(sx + segW + slant, barY);
    ctx.lineTo(sx + segW, barY + barH);
    ctx.lineTo(sx, barY + barH);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 7. Crisp inner glass rim bevel hugging the EXACT squircle contour (zero edge clipping!)
  ctx.save();
  traceSquircle(ctx, cx, cy, half - 4 * u);
  const rimGrad = ctx.createLinearGradient(cx, cy - half, cx, cy + half);
  rimGrad.addColorStop(0.0, 'rgba(170, 225, 255, 0.34)');
  rimGrad.addColorStop(0.28, 'rgba(104, 220, 255, 0.14)');
  rimGrad.addColorStop(0.68, 'rgba(230, 35, 40, 0.24)');
  rimGrad.addColorStop(1.0, 'rgba(255, 65, 70, 0.52)');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = Math.max(1.5, 7.5 * u);
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // end squircle clip
  return canvas;
}

/**
 * Encode an array of PNG buffers into a valid multi-size Windows .ico file.
 */
function buildIcoFromPngs(pngEntries) {
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of pngEntries) {
    const dir = Buffer.alloc(16);
    dir.writeUInt8(size >= 256 ? 0 : size, 0); // 0 = 256px
    dir.writeUInt8(size >= 256 ? 0 : size, 1);
    dir.writeUInt8(0, 2); // color palette
    dir.writeUInt8(0, 3); // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

// 1. Generate macOS 1024x1024 HIG icon (824x824 squircle + soft drop shadow)
const macCanvas = renderIconCanvas(1024, { padRatio: 824 / 1024, withShadow: true });
const macPng = macCanvas.toBuffer('image/png');
const macOut = path.join(ASSETS_DIR, 'app-icon-1024.png');
fs.writeFileSync(macOut, macPng);
console.log(`[Icon] Wrote ${macOut} (${(macPng.length / 1024).toFixed(1)} KB)`);

// 2. Generate Windows multi-size .ico (tighter 94% fill, no outer shadow so bottom edge never clips in Explorer/Taskbar)
const winSizes = [16, 24, 32, 48, 64, 128, 256];
const winPngs = winSizes.map((sz) => ({
  size: sz,
  png: renderIconCanvas(sz, { padRatio: 0.94, withShadow: false }).toBuffer('image/png'),
}));
const icoBuf = buildIcoFromPngs(winPngs);
const icoOut = path.join(ASSETS_DIR, 'app.ico');
fs.writeFileSync(icoOut, icoBuf);
console.log(`[Icon] Wrote ${icoOut} (${(icoBuf.length / 1024).toFixed(1)} KB, sizes: ${winSizes.join(',')})`);

// 3. Also render a quick macOS Dark-Mode Dock/Desktop preview sheet in /tmp for visual QA
const preview = createCanvas(920, 340);
const pctx = preview.getContext('2d');
pctx.fillStyle = '#1E1F24'; // macOS Dark Finder/Desktop backdrop
pctx.fillRect(0, 0, 920, 340);
// Large 220px
pctx.drawImage(macCanvas, 44, 52, 220, 220);
// Medium 128px (Finder/Applications grid)
pctx.drawImage(macCanvas, 316, 98, 128, 128);
// Dock 64px
pctx.drawImage(macCanvas, 502, 130, 64, 64);
// Light-mode swatch on right
pctx.fillStyle = '#E8ECF2';
pctx.fillRect(620, 0, 300, 340);
pctx.drawImage(macCanvas, 682, 76, 176, 176);

pctx.fillStyle = '#B8C0CC';
pctx.font = '600 13px -apple-system, sans-serif';
pctx.fillText('220px', 132, 302);
pctx.fillText('128px (Finder)', 334, 302);
pctx.fillText('64px (Dock)', 496, 302);
pctx.fillStyle = '#2B303A';
pctx.fillText('Light Mode (176px)', 712, 302);

const previewPath = path.join(os.tmpdir(), 'eva-icon-preview.png');
fs.writeFileSync(previewPath, preview.toBuffer('image/png'));
console.log(`[Icon] Wrote ${previewPath}`);
