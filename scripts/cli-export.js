#!/usr/bin/env node
/**
 * Pure Node Multi-Threaded CLI Exporter (NO browser / Chrome needed!).
 * Uses the exact same `@napi-rs/canvas` Skia Worker Pool + FFmpeg VideoToolbox
 * pipeline as the Studio's background Render Queue.
 *
 * Usage:
 *   node scripts/cli-export.js --start 256 --end 266 --theme eva00-kai --out sample.mp4
 *   node scripts/cli-export.js --best-lap --theme eva01-awakened --out best_lap.mp4
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTelemetryFile } from '../lib/vbo-parser.js';
import { probeGoProVideo } from '../lib/gopro-sync.js';
import { extractGoProTelemetry } from '../lib/gopro-telemetry.js';
import { RenderQueue } from '../lib/render-queue.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STUDIO_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(STUDIO_ROOT, '..');
const SESSIONS_DIR = path.join(STUDIO_ROOT, 'sessions');
const THEMES_DIR = path.join(STUDIO_ROOT, 'themes');
const EXPORTS_DIR = process.env.EXPORTS_DIR
  ? path.resolve(process.env.EXPORTS_DIR)
  : path.join(STUDIO_ROOT, 'exports');

function parseArgs(argv) {
  const args = {
    theme: 'eva00-kai',
    codec: 'h264',
    fpsMode: 'native',
    backdrop: 'none',
    gSwayIntensity: 100,
    visorCurve: 55,
    visorCA: 55,
    coolantWarnC: 98,
    coolantAlertC: 105,
    combatFx: true,
    aspectRatio: '16:9',
    verticalFit: 'crop',
    verticalPan: 0,
    out: 'EVA_CLI_Export.mp4',
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--start') args.startSec = parseFloat(argv[++i]);
    else if (k === '--end') args.endSec = parseFloat(argv[++i]);
    else if (k === '--best-lap') args.rangeMode = 'best-lap';
    else if (k === '--full') args.rangeMode = 'full';
    else if (k === '--theme') args.theme = argv[++i];
    else if (k === '--backdrop') args.backdrop = argv[++i];
    else if (k === '--aspect') args.aspectRatio = argv[++i] === '9:16' ? '9:16' : '16:9';
    else if (k === '--vertical-fit') args.verticalFit = argv[++i] === 'letterbox' ? 'letterbox' : 'crop';
    else if (k === '--vertical-pan') args.verticalPan = parseFloat(argv[++i]) || 0;
    else if (k === '--sway') args.gSwayIntensity = parseFloat(argv[++i]);
    else if (k === '--curve') args.visorCurve = parseFloat(argv[++i]);
    else if (k === '--ca') args.visorCA = parseFloat(argv[++i]);
    else if (k === '--coolant-warn') args.coolantWarnC = parseFloat(argv[++i]);
    else if (k === '--coolant-alert') args.coolantAlertC = parseFloat(argv[++i]);
    else if (k === '--pilot') args.pilotLabel = argv[++i];
    else if (k === '--codec') args.codec = argv[++i];
    else if (k === '--fps') args.fpsMode = argv[++i];
    else if (k === '--mp4') args.mp4 = argv[++i];
    else if (k === '--vbo') args.vbo = argv[++i];
    else if (k === '--out') args.out = argv[++i];
  }
  return args;
}

function findFirstProject() {
  const skip = new Set(['node_modules', '.git', 'eva-telemetry-studio', 'exports', 'themes', 'public', 'shared']);
  let found = null;
  function walk(rootBase, dir, depth = 0) {
    if (found || depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const mp4s = [];
    const vbos = [];
    const subdirs = [];
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!skip.has(ent.name)) subdirs.push(full);
      } else if (ent.isFile()) {
        if (/\.(mp4|mov)$/i.test(ent.name)) mp4s.push(full);
        else if (/\.(vbo|csv|gpx)$/i.test(ent.name)) vbos.push(full);
      }
    }
    if (mp4s.length && vbos.length) {
      mp4s.sort((a, b) => a.localeCompare(b));
      vbos.sort((a, b) => a.localeCompare(b));
      found = {
        id: 'cli',
        label: path.relative(rootBase, dir) || path.basename(dir),
        mp4Path: mp4s[0],
        vboPath: vbos[0],
      };
      return;
    }
    for (const sub of subdirs) {
      walk(rootBase, sub, depth + 1);
      if (found) return;
    }
  }
  if (fs.existsSync(SESSIONS_DIR)) walk(SESSIONS_DIR, SESSIONS_DIR, 0);
  if (!found) walk(WORKSPACE_ROOT, WORKSPACE_ROOT, 0);
  return found;
}

function loadTheme(id) {
  const p = path.join(THEMES_DIR, `${id}.theme.json`);
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  const first = fs.existsSync(THEMES_DIR)
    ? fs.readdirSync(THEMES_DIR).find((f) => f.endsWith('.theme.json'))
    : null;
  if (!first) throw new Error(`No .theme.json files found in ${THEMES_DIR}`);
  return JSON.parse(fs.readFileSync(path.join(THEMES_DIR, first), 'utf8'));
}

async function main() {
  const opts = parseArgs(process.argv);
  const proj = opts.mp4
    ? {
        id: 'cli',
        label: path.basename(opts.mp4),
        mp4Path: path.resolve(opts.mp4),
        vboPath: opts.vbo ? path.resolve(opts.vbo) : null,
      }
    : findFirstProject();
  if (!proj) throw new Error('No MP4/MOV + telemetry session found. Pass --mp4 <video.mp4> [--vbo <file.vbo|.csv|.gpx>].');

  const video = probeGoProVideo(proj.mp4Path);
  let vbo;
  if (proj.vboPath) {
    vbo = parseTelemetryFile(proj.vboPath);
  } else {
    const gp = extractGoProTelemetry(proj.mp4Path, video);
    vbo = gp.payload;
    video.videoStartUtcSec = gp.videoStartUtcSec;
    video.syncMethod = gp.syncMethod;
  }
  const payload = { project: proj, video, ...vbo };
  const theme = loadTheme(opts.theme);

  let startSec = opts.startSec ?? 0;
  let endSec = opts.endSec ?? video.durationSec;
  if (opts.rangeMode === 'best-lap' && vbo.bestLapIndex >= 0) {
    const best = vbo.laps[vbo.bestLapIndex];
    const baseUtc = video.videoStartUtcSec ?? vbo.meta?.startUtcSec ?? 0;
    let deltaStart = best.startUtc - baseUtc;
    if (deltaStart < -43200) deltaStart += 86400;
    else if (deltaStart > 43200) deltaStart -= 86400;
    const lapDur = Math.max(0.1, best.endUtc - best.startUtc);
    startSec = Math.max(0, deltaStart - 1.5);
    endSec = Math.min(video.durationSec, deltaStart + lapDur + 2.0);
  }

  const queue = new RenderQueue({
    exportsDir: EXPORTS_DIR,
    historyFile: null,
    getProjectData: () => ({ project: proj, data: payload }),
    getThemeById: () => theme,
  });

  console.log(`Backend Skia Render Worker Pool: ${queue.workerCount} parallel threads`);
  const t0 = performance.now();

  await new Promise((resolve, reject) => {
    queue.on('update', ({ job }) => {
      if (!job) return;
      if (job.status === 'rendering') {
        process.stdout.write(
          `\rRendering ${job.renderedFrames}/${job.totalFrames} (${job.progressPct}%) | ${job.fps} fps | ETA ${job.etaSec}s   `
        );
      } else if (job.status === 'done') {
        const sec = ((performance.now() - t0) / 1000).toFixed(2);
        const mb = (job.fileSizeBytes / (1024 * 1024)).toFixed(1);
        console.log(`\nDone in ${sec}s! Output: ${job.outputPath} (${mb} MB)`);
        resolve(job);
      } else if (job.status === 'failed' || job.status === 'cancelled') {
        console.error(`\nJob ${job.status}: ${job.error || ''}`);
        reject(new Error(job.error || job.status));
      }
    });

    queue.enqueue({
      projectId: proj.id,
      themeId: theme.id,
      themeSnapshot: theme,
      startSec,
      endSec,
      codec: opts.codec,
      fpsMode: opts.fpsMode,
      outputName: opts.out,
      config: {
        themeId: theme.id,
        backdrop: opts.backdrop,
        unitNumber: theme.unitNumber,
        pilotLabel: opts.pilotLabel || theme.defaultPilotLabel,
        trackLabel: vbo.track.shortName,
        opacity: 0.95,
        gSwayEnabled: true,
        gSwayIntensity: opts.gSwayIntensity,
        visorCurveEnabled: opts.visorCurve > 0,
        visorCurve: opts.visorCurve,
        visorCAEnabled: opts.visorCA > 0,
        visorCA: opts.visorCA,
        combatFx: opts.combatFx,
        apexFx: true,
        shiftFx: true,
        lapHoldFx: true,
        bootIntro: true,
        outroCard: false,
        thermalMap: true,
        showSectors: true,
        showReticle: theme.chrome?.showReticle ?? true,
        spatialMap3d: true,
        spatialDepthGhost: true,
        syncOffsetSec: 0,
        showMagi: true,
        showMap: true,
        showTelemetry: true,
        showAlerts: true,
        redlineRpm: vbo.meta?.suggestedRedlineRpm || 6500,
        coolantWarnC: opts.coolantWarnC,
        coolantAlertC: opts.coolantAlertC,
        aspectRatio: opts.aspectRatio,
        verticalFit: opts.verticalFit,
        verticalPan: opts.verticalPan,
      },
    });
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
