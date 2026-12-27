import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { TelemetryEngine } from '../shared/telemetry-engine.js';
import { EvaHudRenderer } from '../shared/hud-renderer.js';
import { createWorkerVisorWarper } from './visor-lut.js';
import { BUNDLED_FONTS_DIR } from './runtime-paths.js';

const {
  telemetryPayload,
  clipSummary,
  config,
  theme,
  width,
  height,
  startSec,
  endSec,
  fps,
  sharedBuffer,
  frameByteLength,
  visorLut,
  fontPaths,
} = workerData;

// Register bundled OFL fonts first (preserves proper font weights cleanly across Windows/macOS/Linux!)
try {
  GlobalFonts.loadFontsFromDir(BUNDLED_FONTS_DIR);
} catch {
  // ignore if fonts dir is absent
}

// Register pre-discovered OS HUD font paths directly (zero redundant OS font-dir crawling per worker!)
if (Array.isArray(fontPaths)) {
  for (let i = 0; i < fontPaths.length; i++) {
    try {
      GlobalFonts.registerFromPath(fontPaths[i]);
    } catch {
      // ignore individual unreadable font
    }
  }
}

const engine = new TelemetryEngine(telemetryPayload);
const renderer = new EvaHudRenderer({ createCanvas });
const canvas = createCanvas(width, height);
const ctx = canvas.getContext('2d');
const clipDurationSec = Math.max(0.1, (endSec ?? startSec) - startSec);
const resolvedClipSummary =
  clipSummary || engine.computeClipStats(startSec, startSec + clipDurationSec, config.syncOffsetSec || 0);
const sharedBytes = sharedBuffer ? new Uint8Array(sharedBuffer) : null;
const visorWarper = createWorkerVisorWarper(visorLut);

parentPort.on('message', (msg) => {
  if (msg.type === 'render') {
    const frameIndex = msg.frameIndex;
    const clipElapsedSec = frameIndex / fps;
    const clipRemainingSec = Math.max(0, clipDurationSec - clipElapsedSec);
    const tVid = startSec + clipElapsedSec;
    const sample = engine.sampleAtVideoTime(tVid, config.syncOffsetSec || 0, clipElapsedSec);
    if (sample) {
      sample.clipRemainingSec = clipRemainingSec;
      sample.clipDurationSec = clipDurationSec;
      sample.clipSummary = resolvedClipSummary;
    }
    renderer.render(ctx, sample, telemetryPayload.track, config, theme);

    // canvas.data() returns premultiplied RGBA Buffer directly from Skia
    const rawBuf = canvas.data();
    if (sharedBytes && Number.isInteger(msg.slotIdx)) {
      const slotOffset = msg.slotIdx * frameByteLength;
      if (visorWarper) {
        // Warp directly into SharedArrayBuffer output slot (zero intermediate copy!)
        visorWarper(rawBuf, sharedBytes, slotOffset);
      } else {
        sharedBytes.set(rawBuf, slotOffset);
      }
      parentPort.postMessage({ type: 'frame', frameIndex, slotIdx: msg.slotIdx });
    } else {
      const out = new Uint8Array(rawBuf.byteLength);
      if (visorWarper) visorWarper(rawBuf, out, 0);
      else out.set(rawBuf);
      parentPort.postMessage({ type: 'frame', frameIndex, buffer: out.buffer }, [out.buffer]);
    }
  }
});
