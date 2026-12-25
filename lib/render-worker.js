import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { TelemetryEngine } from '../shared/telemetry-engine.js';
import { EvaHudRenderer } from '../shared/hud-renderer.js';

// Register Matisse/Shippori/DIN/Avenir/CJK serif & sans fonts into Skia's in-process font collection
// across macOS, Windows, and Linux so worker threads resolve CJK & Pro GT fonts lock-free!
const FONT_RE =
  /(matisse|shippori|barlow|din|avenir|bahnschrift|hiragino|songti|mincho|pingfang|heiti|meiryo|jhenghei|msjh|msyh|yugoth|yumin|msgothic|simsun|malgun|batang|wqy|droidsansfallback|ipa[mg]|明朝|noto.*(cjk|tc|sc|jp|kr|serif|sans))/i;

const fontDirs =
  process.platform === 'darwin'
    ? [
        path.join(os.homedir(), 'Library', 'Fonts'),
        '/Library/Fonts',
        '/System/Library/Fonts',
        '/System/Library/Fonts/Supplemental',
      ]
    : process.platform === 'win32'
      ? [
          path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),
          path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts'),
        ]
      : [
          path.join(os.homedir(), '.local', 'share', 'fonts'),
          path.join(os.homedir(), '.fonts'),
          '/usr/local/share/fonts',
          '/usr/share/fonts',
        ];

const visitedFontDirs = new Set();
function registerFontsInDir(dir, depth = 0) {
  if (depth > 3 || !dir) return;
  let realDir;
  try {
    realDir = fs.realpathSync(dir);
  } catch {
    return;
  }
  if (visitedFontDirs.has(realDir)) return;
  visitedFontDirs.add(realDir);

  let entries;
  try {
    entries = fs.readdirSync(realDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    const full = path.join(realDir, ent.name);
    let stat;
    try {
      stat = ent.isSymbolicLink() ? fs.statSync(full) : null;
    } catch {
      continue;
    }
    const isDir = ent.isDirectory() || Boolean(stat?.isDirectory());
    const isFile = ent.isFile() || Boolean(stat?.isFile());
    if (isDir) {
      registerFontsInDir(full, depth + 1);
    } else if (isFile && FONT_RE.test(ent.name) && /\.(otf|ttf|ttc|otc)$/i.test(ent.name)) {
      try {
        GlobalFonts.registerFromPath(full);
      } catch {
        // ignore individual unreadable font
      }
    }
  }
}

for (const dir of fontDirs) {
  registerFontsInDir(dir, 0);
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
