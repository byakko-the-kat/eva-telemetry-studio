import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { TelemetryEngine } from '../shared/telemetry-engine.js';
import { EvaHudRenderer } from '../shared/hud-renderer.js';

// Register Matisse/DIN/Avenir/Hiragino/Songti directly into Skia's in-process font collection
// so CJK & Pro GT fallback resolves lock-free across all worker threads without hitting macOS CoreText mutexes!
const FONT_RE = /(matisse|barlow|din|avenir|hiragino sans|songti|mincho|pingfang|heiti|明朝|noto.*(tc|sc|serif|sans))/i;
for (const dir of [
  path.join(os.homedir(), 'Library/Fonts'),
  '/Library/Fonts',
  '/System/Library/Fonts',
  '/System/Library/Fonts/Supplemental',
]) {
  if (!fs.existsSync(dir)) continue;
  try {
    for (const file of fs.readdirSync(dir)) {
      if (FONT_RE.test(file) && /\.(otf|ttf|ttc)$/i.test(file)) {
        try {
          GlobalFonts.registerFromPath(path.join(dir, file));
        } catch {
          // ignore individual unreadable font
        }
      }
    }
  } catch {
    // ignore unreadable directory
  }
}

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
} = workerData;

const engine = new TelemetryEngine(telemetryPayload);
const renderer = new EvaHudRenderer({ createCanvas });
const canvas = createCanvas(width, height);
const ctx = canvas.getContext('2d');
const clipDurationSec = Math.max(0.1, (endSec ?? startSec) - startSec);
const resolvedClipSummary =
  clipSummary || engine.computeClipStats(startSec, startSec + clipDurationSec, config.syncOffsetSec || 0);
const sharedBytes = sharedBuffer ? new Uint8Array(sharedBuffer) : null;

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
      sharedBytes.set(rawBuf, msg.slotIdx * frameByteLength);
      parentPort.postMessage({ type: 'frame', frameIndex, slotIdx: msg.slotIdx });
    } else {
      const out = new Uint8Array(rawBuf.byteLength);
      out.set(rawBuf);
      parentPort.postMessage({ type: 'frame', frameIndex, buffer: out.buffer }, [out.buffer]);
    }
  }
});
