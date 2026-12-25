import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { computeVisorParams } from '../shared/hud-renderer.js';
import { TelemetryEngine } from '../shared/telemetry-engine.js';
import { buildSharedVisorLut } from './visor-lut.js';
import { buildVideoEncodeConfig } from './hw-encoders.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_SCRIPT = path.join(__dirname, 'render-worker.js');

// Pre-discover HUD font files ONCE per server process instead of re-crawling OS font dirs in every worker!
const FONT_RE =
  /(matisse|shippori|barlow|din|avenir|bahnschrift|hiragino|songti|mincho|pingfang|heiti|meiryo|jhenghei|msjh|msyh|yugoth|yumin|msgothic|simsun|malgun|batang|wqy|droidsansfallback|ipa[mg]|明朝|noto.*(cjk|tc|sc|jp|kr|serif|sans))/i;
let cachedFontPaths = null;
function discoverHudFontPaths() {
  if (cachedFontPaths) return cachedFontPaths;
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
  const visited = new Set();
  const out = [];
  const walk = (dir, depth = 0) => {
    if (depth > 3 || !dir) return;
    let realDir;
    try { realDir = fs.realpathSync(dir); } catch { return; }
    if (visited.has(realDir)) return;
    visited.add(realDir);
    let entries;
    try { entries = fs.readdirSync(realDir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(realDir, ent.name);
      let stat = null;
      try { if (ent.isSymbolicLink()) stat = fs.statSync(full); } catch { continue; }
      if (ent.isDirectory() || stat?.isDirectory()) {
        walk(full, depth + 1);
      } else if ((ent.isFile() || stat?.isFile()) && FONT_RE.test(ent.name) && /\.(otf|ttf|ttc|otc)$/i.test(ent.name)) {
        out.push(full);
      }
    }
  };
  for (const d of fontDirs) walk(d, 0);
  cachedFontPaths = out;
  return cachedFontPaths;
}

export class RenderQueue extends EventEmitter {
  constructor({ exportsDir, historyFile, getProjectData, getThemeById }) {
    super();
    this.exportsDir = exportsDir;
    this.historyFile = historyFile;
    this.getProjectData = getProjectData;
    this.getThemeById = getThemeById;
    this.jobs = [];
    this.activeJobId = null;
    this.activeCancelFn = null;
    // With Visor+CA warped inside workers & hardware VideoToolbox encode/decode on macOS,
    // 6 parallel Skia+LUT workers saturate Apple Silicon without starving FFmpeg!
    const cpus = os.cpus().length;
    this.workerCount = Math.min(6, Math.max(2, cpus >= 8 ? cpus - 2 : Math.floor(cpus / 2)));
    this.loadHistory();
  }

  loadHistory() {
    if (!this.historyFile || !fs.existsSync(this.historyFile)) return;
    try {
      const saved = JSON.parse(fs.readFileSync(this.historyFile, 'utf8'));
      if (Array.isArray(saved)) {
        // Any job that was mid-render when server previously stopped becomes interrupted/failed
        this.jobs = saved.slice(0, 40).map((j) =>
          j.status === 'rendering' || j.status === 'queued'
            ? { ...j, status: 'cancelled', error: 'Server restarted before completion' }
            : j
        );
      }
    } catch {
      this.jobs = [];
    }
  }

  saveHistory() {
    if (!this.historyFile) return;
    try {
      const compact = this.jobs.slice(0, 40).map((j) => ({
        id: j.id,
        createdAt: j.createdAt,
        startedAt: j.startedAt,
        finishedAt: j.finishedAt,
        projectId: j.projectId,
        projectLabel: j.projectLabel,
        themeId: j.themeId,
        themeName: j.themeName,
        outputName: j.outputName,
        outputPath: j.outputPath,
        startSec: j.startSec,
        endSec: j.endSec,
        width: j.width,
        height: j.height,
        codec: j.codec,
        hwBackend: j.hwBackend,
        hwBackendUsed: j.hwBackendUsed,
        hwFallbackFrom: j.hwFallbackFrom,
        resolution: j.resolution,
        quality: j.quality,
        audioMode: j.audioMode,
        fpsMode: j.fpsMode,
        totalFrames: j.totalFrames,
        renderedFrames: j.renderedFrames,
        progressPct: j.progressPct,
        fps: j.fps,
        etaSec: j.etaSec,
        status: j.status,
        fileSizeBytes: j.fileSizeBytes,
        error: j.error,
        retrySpec: j.retrySpec || null,
      }));
      fs.writeFileSync(this.historyFile, JSON.stringify(compact, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  }

  listJobs() {
    return this.jobs.map((j) => ({
      id: j.id,
      createdAt: j.createdAt,
      startedAt: j.startedAt,
      finishedAt: j.finishedAt,
      projectId: j.projectId,
      projectLabel: j.projectLabel,
      themeId: j.themeId,
      themeName: j.themeName,
      outputName: j.outputName,
      outputPath: j.outputPath,
      startSec: j.startSec,
      endSec: j.endSec,
      width: j.width,
      height: j.height,
      codec: j.codec,
      hwBackend: j.hwBackend,
      hwBackendUsed: j.hwBackendUsed,
      hwFallbackFrom: j.hwFallbackFrom,
      resolution: j.resolution,
      quality: j.quality,
      audioMode: j.audioMode,
      fpsMode: j.fpsMode,
      totalFrames: j.totalFrames,
      renderedFrames: j.renderedFrames,
      progressPct: j.progressPct,
      fps: j.fps,
      etaSec: j.etaSec,
      status: j.status,
      fileSizeBytes: j.fileSizeBytes,
      error: j.error,
      canRetry: Boolean(j.retrySpec),
    }));
  }

  emitUpdate(job) {
    this.emit('update', {
      type: 'job_updated',
      job: this.listJobs().find((x) => x.id === job.id),
      jobs: this.listJobs(),
    });
  }

  enqueue(spec) {
    const activeQueuedCount = this.jobs.filter((j) => j.status === 'queued' || j.status === 'rendering').length;
    if (activeQueuedCount >= 20) {
      throw new Error('Render queue limit reached (max 20 active/queued jobs).');
    }

    const loaded = this.getProjectData(spec.projectId);
    if (!loaded) {
      throw new Error(`Project not found: ${spec.projectId}`);
    }
    if (!loaded.project.mp4Path) {
      throw new Error('Demo mode is preview-only. Import a local MP4/MOV + VBO/CSV session to export.');
    }
    const vid = loaded.data.video;
    const theme = spec.themeSnapshot || this.getThemeById(spec.themeId || spec.config?.themeId);
    const allowPreview = Boolean(spec.allowPreviewAlert && spec.config?.previewAlert);
    const frozenConfig = structuredClone({
      ...(spec.config || {}),
      // Never bake UI-only alert or outro previews into queued renders unless explicitly passed by CLI
      previewAlert: allowPreview,
      previewAlertProgress: allowPreview ? (spec.config?.previewAlertProgress ?? 1) : 0,
      previewOutro: false,
      previewOutroProgress: 0,
    });

    const rawStart = Number(spec.startSec ?? 0);
    const rawEnd = Number(spec.endSec ?? vid.durationSec);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) {
      throw new Error('Invalid export start/end timestamps.');
    }
    const startSec = Math.max(0, rawStart);
    const endSec = Math.min(vid.durationSec || rawEnd, rawEnd);
    if (endSec - startSec < 0.05) {
      throw new Error('Export range must be at least 0.05 seconds.');
    }

    const isVertical = frozenConfig.aspectRatio === '9:16';
    const resolution = ['source', '1080p', '720p'].includes(spec.resolution) ? spec.resolution : 'source';
    const quality = ['high', 'balanced', 'compact'].includes(spec.quality) ? spec.quality : 'balanced';
    const audioMode = spec.audioMode === 'mute' ? 'mute' : 'keep';
    const hwBackend = ['auto', 'videotoolbox', 'nvenc', 'amf', 'qsv', 'vaapi', 'cpu'].includes(spec.hwBackend)
      ? spec.hwBackend
      : 'auto';

    let targetW;
    let targetH;
    if (spec.width && spec.height) {
      targetW = Number(spec.width);
      targetH = Number(spec.height);
    } else if (isVertical) {
      if (resolution === '720p') {
        targetW = 720;
        targetH = 1280;
      } else {
        targetW = 1080;
        targetH = 1920;
      }
    } else {
      const srcW = Number(vid.width || 1920);
      const srcH = Number(vid.height || 1080);
      if (resolution === '1080p') {
        targetW = 1920;
        targetH = 1080;
      } else if (resolution === '720p') {
        targetW = 1280;
        targetH = 720;
      } else {
        targetW = srcW;
        targetH = srcH;
      }
    }
    if (!Number.isFinite(targetW) || !Number.isFinite(targetH) || targetW < 160 || targetH < 90) {
      throw new Error('Invalid output video dimensions.');
    }
    // Preserve aspect ratio uniformly when clamping (never squashes 5.3K, 8:7, 4:3, or portrait 4K!)
    const maxBoxW = targetH > targetW ? 2160 : 4096;
    const maxBoxH = targetH > targetW ? 4096 : 2160;
    const clampScale = Math.min(1, maxBoxW / targetW, maxBoxH / targetH);
    const width = Math.max(160, Math.round((targetW * clampScale) / 2) * 2);
    const height = Math.max(90, Math.round((targetH * clampScale) / 2) * 2);

    const use30 = spec.fpsMode === '30';
    const renderFps = use30 ? 30 : vid.fps;
    const fpsFraction = use30 ? '30/1' : vid.fpsFraction;
    const totalFrames = Math.max(1, Math.ceil((endSec - startSec) * renderFps));

    fs.mkdirSync(this.exportsDir, { recursive: true });
    const rawOutputName = typeof spec.outputName === 'string' && spec.outputName.trim()
      ? spec.outputName.trim()
      : `EVA_HUD_${Date.now()}.mp4`;
    let stemClean = path
      .basename(rawOutputName)
      .replace(/\.mp4$/i, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120);
    if (!stemClean || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(stemClean)) {
      stemClean = `EVA_${stemClean || Date.now()}`;
    }
    let safeName = `${stemClean}.mp4`;

    // Case-insensitive path comparison on Windows/macOS so Clip.mp4 and clip.mp4 never collide
    const normPath = (p) => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p);
    const isActiveJobTarget = (candidatePath) => {
      const target = normPath(candidatePath);
      return this.jobs.some(
        (j) => (j.status === 'queued' || j.status === 'rendering') && normPath(j.outputPath) === target
      );
    };
    const isTaken = (candidatePath) => fs.existsSync(candidatePath) || isActiveJobTarget(candidatePath);

    let outputPath = path.join(this.exportsDir, safeName);
    const mustAvoidCollision = !spec.overwrite || isActiveJobTarget(outputPath);
    if (mustAvoidCollision && isTaken(outputPath)) {
      const ext = '.mp4';
      const stem = stemClean.replace(/_\d+$/, '').slice(0, 110) || 'EVA_HUD';
      let foundUnique = false;
      for (let n = 2; n < 1000; n++) {
        const nextName = `${stem}_${n}${ext}`;
        const nextPath = path.join(this.exportsDir, nextName);
        if (!isTaken(nextPath)) {
          safeName = nextName;
          outputPath = nextPath;
          foundUnique = true;
          break;
        }
      }
      if (!foundUnique) {
        safeName = `${stem}_${Date.now()}${ext}`;
        outputPath = path.join(this.exportsDir, safeName);
      }
    }

    // Snapshot telemetry payload immutably so later POST /api/projects/set-sf never mutates queued/running jobs!
    const telemetrySnapshot = structuredClone({
      meta: loaded.data.meta,
      video: loaded.data.video,
      track: loaded.data.track,
      laps: loaded.data.laps,
      bestLapIndex: loaded.data.bestLapIndex,
      samples: loaded.data.samples,
    });

    const retrySpec = {
      projectId: loaded.project.id,
      themeId: theme?.id || 'eva00-kai',
      startSec,
      endSec,
      codec: spec.codec === 'hevc' ? 'hevc' : 'h264',
      hwBackend,
      resolution,
      quality,
      audioMode,
      fpsMode: use30 ? '30' : 'native',
      outputName: rawOutputName,
      config: frozenConfig,
    };

    const job = {
      id: crypto.randomUUID().slice(0, 8),
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      projectId: loaded.project.id,
      projectLabel: loaded.project.label,
      mp4Path: loaded.project.mp4Path,
      themeId: theme?.id || 'eva00-kai',
      themeName: theme?.name || 'EVA-00 KAI',
      outputName: safeName,
      outputPath,
      startSec,
      endSec,
      width,
      height,
      renderFps,
      fpsFraction,
      fpsMode: use30 ? '30' : 'native',
      codec: spec.codec === 'hevc' ? 'hevc' : 'h264',
      hwBackend,
      hwBackendUsed: null,
      hwFallbackFrom: null,
      resolution,
      quality,
      audioMode,
      totalFrames,
      renderedFrames: 0,
      progressPct: 0,
      fps: 0,
      etaSec: 0,
      status: 'queued',
      fileSizeBytes: 0,
      error: null,
      retrySpec,
      // Immutable internal render snapshots
      _config: frozenConfig,
      _theme: structuredClone(theme),
      _telemetryPayload: telemetrySnapshot,
    };

    this.jobs.unshift(job);
    this.saveHistory();
    this.emitUpdate(job);
    this.pump();
    return this.listJobs().find((x) => x.id === job.id);
  }

  cancelOrRemove(jobId) {
    const idx = this.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return false;
    const job = this.jobs[idx];

    if (job.status === 'rendering' && this.activeJobId === jobId && this.activeCancelFn) {
      this.activeCancelFn();
      return true;
    }

    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.finishedAt = new Date().toISOString();
      delete job._telemetryPayload;
      delete job._config;
      delete job._theme;
      this.saveHistory();
      this.emitUpdate(job);
      return true;
    }

    // Remove finished / cancelled / failed entry from list
    this.jobs.splice(idx, 1);
    this.saveHistory();
    this.emit('update', { type: 'queue_snapshot', jobs: this.listJobs() });
    return true;
  }

  retryJob(jobId) {
    const old = this.jobs.find((j) => j.id === jobId);
    if (!old || !old.retrySpec) {
      throw new Error('This job does not have saved parameters to retry.');
    }
    return this.enqueue({ ...old.retrySpec, overwrite: false });
  }

  clearFinished() {
    this.jobs = this.jobs.filter((j) => j.status === 'queued' || j.status === 'rendering');
    this.saveHistory();
    this.emit('update', { type: 'queue_snapshot', jobs: this.listJobs() });
  }

  pump() {
    if (this.activeJobId) return;
    // FIFO among queued jobs (oldest queued first)
    const nextJob = [...this.jobs].reverse().find((j) => j.status === 'queued');
    if (!nextJob) return;

    this.activeJobId = nextJob.id;
    this.runJob(nextJob)
      .catch((err) => {
        console.error(`[RenderQueue] Uncaught error in job ${nextJob.id}:`, err);
        nextJob.status = 'failed';
        nextJob.error = err?.message || 'Unexpected render queue error';
        nextJob.etaSec = 0;
        nextJob.finishedAt = new Date().toISOString();
        this.emitUpdate(nextJob);
      })
      .finally(() => {
        this.activeJobId = null;
        this.activeCancelFn = null;
        this.saveHistory();
        this.pump();
      });
  }

  async runJob(job) {
    try {
      const firstEnc = buildVideoEncodeConfig({
        codec: job.codec,
        hwBackend: job.hwBackend || 'auto',
        quality: job.quality || 'balanced',
        width: job.width,
        height: job.height,
        useHwDecode: true,
      });
      const firstOutcome = await this.executeAttempt(job, firstEnc);

      // Tier 2: If hwaccel decode caused an error while using GPU encode, retry GPU encode with CPU decode first!
      let outcome = firstOutcome;
      if (outcome === 'gpu_failed' && firstEnc.backendId !== 'cpu' && firstEnc.hwDecodeArgs.length > 0) {
        console.warn(
          `[RenderQueue] Hardware decode+encode (${firstEnc.backendLabel}) failed on job ${job.id}; retrying GPU encode with software decode.`
        );
        const gpuSwDecEnc = buildVideoEncodeConfig({
          codec: job.codec,
          hwBackend: firstEnc.backendId,
          quality: job.quality || 'balanced',
          width: job.width,
          height: job.height,
          useHwDecode: false,
        });
        outcome = await this.executeAttempt(job, gpuSwDecEnc);
      }

      // Tier 3: Transparent fallback to CPU libx264/libx265 if GPU encoder itself failed!
      if (outcome === 'gpu_failed' && firstEnc.backendId !== 'cpu') {
        console.warn(
          `[RenderQueue] Hardware encoder (${firstEnc.backendLabel}) failed on job ${job.id}; automatically falling back to CPU software encoder.`
        );
        job.hwFallbackFrom = firstEnc.backendLabel;
        const cpuEnc = buildVideoEncodeConfig({
          codec: job.codec,
          hwBackend: 'cpu',
          quality: job.quality || 'balanced',
          width: job.width,
          height: job.height,
          useHwDecode: false,
        });
        await this.executeAttempt(job, cpuEnc);
      }
    } finally {
      delete job._telemetryPayload;
      delete job._config;
      delete job._theme;
    }
  }

  executeAttempt(job, encCfg) {
    return new Promise((resolve) => {
      job.status = 'rendering';
      job.hwBackendUsed = encCfg.backendLabel;
      if (!job.startedAt) job.startedAt = new Date().toISOString();
      job.renderedFrames = 0;
      job.progressPct = 0;
      job.fps = 0;
      job.etaSec = 0;
      this.emitUpdate(job);

      let ff = null;
      let workers = [];
      let killTimer = null;
      let finished = false;
      let cancelled = false;
      let workerFailedErr = null;
      let stderrLog = '';

      const isFfRunning = () => Boolean(ff && ff.exitCode === null && ff.signalCode === null);

      const terminateWorkers = async () => {
        const list = workers;
        workers = [];
        if (list.length) {
          await Promise.allSettled(list.map((w) => w.terminate()));
        }
      };

      const terminateAll = () => {
        terminateWorkers().catch(() => {});
        if (isFfRunning()) {
          try {
            if (ff.stdin && !ff.stdin.destroyed) ff.stdin.end();
            ff.kill('SIGTERM');
          } catch {
            // ignore
          }
          if (!killTimer) {
            killTimer = setTimeout(() => {
              if (isFfRunning()) {
                try {
                  ff.kill('SIGKILL');
                } catch {
                  // ignore
                }
              }
            }, 2500);
            killTimer.unref();
          }
        }
      };

      const finalizeAsync = async () => {
        if (killTimer) {
          clearTimeout(killTimer);
          killTimer = null;
        }
        await terminateWorkers();
      };

      try {
        const durationSec = Math.max(0.1, job.endSec - job.startSec);
        const videoCodecArgs = encCfg.videoCodecArgs;

        // Precompute telemetry slice, visor LUT, and ring buffer BEFORE spawning FFmpeg so OOM throws never orphan FFmpeg!
        const fullPayload = job._telemetryPayload;
        if (!fullPayload) {
          throw new Error('Telemetry snapshot missing for render attempt.');
        }
        const rawSync = Number(job._config?.syncOffsetSec);
        const syncOffset = Number.isFinite(rawSync) ? rawSync : 0;
        const mainEngine = new TelemetryEngine(fullPayload);
        const clipSummary = mainEngine.computeClipStats(job.startSec, job.endSec, syncOffset);
        const winStartUtc = mainEngine.videoTimeToUtc(job.startSec, syncOffset) - 8.0;
        const winEndUtc = mainEngine.videoTimeToUtc(job.endSec, syncOffset) + 4.0;
        const allSamples = fullPayload.samples || [];
        const sliceLo = Math.max(0, mainEngine.findIndexAtUtc(winStartUtc) - 2);
        const sliceHi = Math.min(allSamples.length - 1, mainEngine.findIndexAtUtc(winEndUtc) + 2);
        const slicedSamples = allSamples.length ? allSamples.slice(sliceLo, sliceHi + 1) : [];
        const workerPayload = {
          meta: { ...(fullPayload.meta || {}), gripLimitG: mainEngine.gripLimitG },
          video: fullPayload.video,
          track: fullPayload.track,
          laps: fullPayload.laps,
          bestLapIndex: fullPayload.bestLapIndex,
          samples: slicedSamples,
        };

        const visor = computeVisorParams(
          job._config?.visorCurveEnabled !== false,
          job._config?.visorCurve ?? 55,
          job._config?.visorCAEnabled !== false,
          job._config?.visorCA ?? 55
        );
        const visorLut = visor.active ? buildSharedVisorLut(job.width, job.height, visor) : null;

        const numWorkers = Math.min(this.workerCount, job.totalFrames);
        const frameByteLength = job.width * job.height * 4;
        const maxSlotsByMem = Math.max(2, Math.floor((384 * 1024 * 1024) / frameByteLength));
        const slotCount = Math.min(numWorkers + 4, maxSlotsByMem);
        const sharedBuffer = new SharedArrayBuffer(slotCount * frameByteLength);
        const slotViews = Array.from({ length: slotCount }, (_, i) =>
          Buffer.from(sharedBuffer, i * frameByteLength, frameByteLength)
        );
        const freeSlots = Array.from({ length: slotCount }, (_, i) => i);

        // Allowlist MP4-safe audio codecs for stream copy; transcode PCM/Opus/Vorbis/ADPCM/unknown to AAC
        const srcAudioCodecs = Array.isArray(fullPayload?.video?.audioCodecs)
          ? fullPayload.video.audioCodecs
          : fullPayload?.video?.audioCodec
            ? [fullPayload.video.audioCodec]
            : [];
        const canCopyAudio =
          srcAudioCodecs.length > 0 &&
          srcAudioCodecs.every((c) => /^(aac|mp3|ac3|eac3|alac)$/i.test(String(c || '')));
        const isMuted = job.audioMode === 'mute';
        const audioMapArgs = isMuted ? ['-an'] : ['-map', '0:a?', ...(canCopyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'])];

        const needsScale =
          fullPayload?.video?.width !== job.width ||
          fullPayload?.video?.height !== job.height;

        const isVerticalJob = job._config?.aspectRatio === '9:16' || job.height > job.width;
        const bgFilters = [];
        if (job.fpsMode === '30') bgFilters.push('fps=30');
        if (isVerticalJob) {
          if (job._config?.verticalFit === 'letterbox') {
            bgFilters.push(`scale=${job.width}:${job.height}:force_original_aspect_ratio=decrease`);
            bgFilters.push(`pad=${job.width}:${job.height}:(ow-iw)/2:(oh-ih)/2:color=#05070B`);
            bgFilters.push('setsar=1');
          } else {
            const panPct = Number(job._config?.verticalPan ?? 0) || 0;
            const panFactor = Math.max(0, Math.min(1, 0.5 + panPct / 100)).toFixed(4);
            bgFilters.push(`scale=${job.width}:${job.height}:force_original_aspect_ratio=increase`);
            bgFilters.push(`crop=${job.width}:${job.height}:x='(iw-${job.width})*${panFactor}':y='(ih-${job.height})/2'`);
            bgFilters.push('setsar=1');
          }
        } else if (needsScale) {
          bgFilters.push(`scale=${job.width}:${job.height}:force_original_aspect_ratio=decrease`);
          bgFilters.push(`pad=${job.width}:${job.height}:(ow-iw)/2:(oh-ih)/2:color=#05070B`);
          bgFilters.push('setsar=1');
        }
        const bgChain = bgFilters.length ? `[0:v]${bgFilters.join(',')}[bg];` : '';
        const bgLabel = bgFilters.length ? '[bg]' : '[0:v]';
        const postFilter = encCfg.postOverlayFilter ? `,${encCfg.postOverlayFilter}` : '';
        const filterGraph = `${bgChain}${bgLabel}[1:v]overlay=0:0:alpha=premultiplied:shortest=1:eval=init${postFilter}[v]`;

        const hwDecodeArgs = encCfg.hwDecodeArgs || [];

        const ffArgs = [
          '-y',
          ...hwDecodeArgs,
          '-ss',
          job.startSec.toFixed(6),
          '-t',
          durationSec.toFixed(6),
          '-i',
          job.mp4Path,
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          '-s',
          `${job.width}x${job.height}`,
          '-r',
          job.fpsFraction,
          '-i',
          'pipe:0',
          '-filter_complex_threads',
          String(Math.min(6, os.cpus().length)),
          '-filter_complex',
          filterGraph,
          '-map',
          '[v]',
          ...videoCodecArgs,
          ...audioMapArgs,
          '-movflags',
          '+faststart',
          job.outputPath,
        ];

        ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });

        ff.stdin.on('error', (err) => {
          if (err && (err.code === 'EPIPE' || err.code === 'ERR_STREAM_DESTROYED')) return;
          stderrLog += `\n[stdin error] ${err?.message || err}`;
        });

        this.activeCancelFn = () => {
          if (finished || cancelled) return;
          cancelled = true;
          terminateAll();
          setTimeout(async () => {
            if (!finished) {
              finished = true;
              await finalizeAsync();
              try {
                if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
              } catch {
                // ignore
              }
              job.status = 'cancelled';
              job.finishedAt = new Date().toISOString();
              job.etaSec = 0;
              this.emitUpdate(job);
              resolve('cancelled');
            }
          }, 3000).unref();
        };

        ff.stderr.on('data', (chunk) => {
          stderrLog += chunk.toString('utf8');
          if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-8000);
        });

        ff.on('error', async (err) => {
          if (finished) return;
          finished = true;
          await finalizeAsync();
          try {
            if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
          } catch {
            // ignore
          }
          if (cancelled) {
            job.status = 'cancelled';
            job.finishedAt = new Date().toISOString();
            job.etaSec = 0;
            this.emitUpdate(job);
            resolve('cancelled');
          } else {
            job.status = 'failed';
            job.error = workerFailedErr || `FFmpeg spawn error: ${err.message}`;
            job.finishedAt = new Date().toISOString();
            job.etaSec = 0;
            this.emitUpdate(job);
            resolve('failed');
          }
        });

        ff.on('close', async (code) => {
          if (finished) return;
          finished = true;
          await finalizeAsync();

          if (cancelled) {
            try {
              if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
            } catch {
              // ignore
            }
            job.status = 'cancelled';
            job.etaSec = 0;
            job.finishedAt = new Date().toISOString();
            this.emitUpdate(job);
            resolve('cancelled');
          } else if (workerFailedErr) {
            try {
              if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
            } catch {
              // ignore
            }
            job.status = 'failed';
            job.error = workerFailedErr;
            job.etaSec = 0;
            job.finishedAt = new Date().toISOString();
            this.emitUpdate(job);
            resolve('failed');
          } else if (code === 0 && fs.existsSync(job.outputPath)) {
            const stat = fs.statSync(job.outputPath);
            if (stat.size > 0) {
              job.status = 'done';
              job.renderedFrames = job.totalFrames;
              job.progressPct = 100;
              job.etaSec = 0;
              job.fileSizeBytes = stat.size;
              job.finishedAt = new Date().toISOString();
              this.emitUpdate(job);
              resolve('done');
              return;
            }
            try {
              fs.unlinkSync(job.outputPath);
            } catch {
              // ignore
            }
            job.status = 'failed';
            job.error = 'FFmpeg produced an empty output file.';
            job.etaSec = 0;
            job.finishedAt = new Date().toISOString();
            this.emitUpdate(job);
            resolve('failed');
          } else {
            try {
              if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
            } catch {
              // ignore
            }
            // Only trigger GPU/hwaccel fallback for genuine GPU/driver/early-init failures (never on ENOSPC, missing file, or SIGKILL OOM!)
            const isNonGpuFatal =
              code === null ||
              /No space left on device|ENOSPC|No such file or directory|Permission denied|Invalid data found when processing input/i.test(stderrLog);
            const looksLikeGpuError =
              /nvenc|amf|qsv|vaapi|videotoolbox|hwaccel|cuda|d3d11|dxva|Error while opening encoder|Cannot load|device creation failed|incompatible client key|InitializeEncoder/i.test(stderrLog) ||
              job.renderedFrames < 10;

            if (encCfg.backendId !== 'cpu' && !isNonGpuFatal && looksLikeGpuError) {
              resolve('gpu_failed');
              return;
            }
            job.status = 'failed';
            job.error = `FFmpeg exited with code ${code}: ${stderrLog.slice(-300)}`;
            job.etaSec = 0;
            job.finishedAt = new Date().toISOString();
            this.emitUpdate(job);
            resolve('failed');
          }
        });

        const readyFrames = new Map();
        let nextDispatchFrame = 0;
        let nextWriteFrame = 0;
        let stdinWaitingDrain = false;
        const tStart = performance.now();
        let lastEmitTs = 0;

        const tryDispatch = (worker) => {
          if (cancelled || finished) return;
          if (worker._busy) return;
          if (nextDispatchFrame >= job.totalFrames) return;
          if (freeSlots.length === 0) return;
          const fi = nextDispatchFrame++;
          const slotIdx = freeSlots.pop();
          worker._busy = true;
          worker.postMessage({ type: 'render', frameIndex: fi, slotIdx });
        };

        const dispatchIdleWorkers = () => {
          if (cancelled || finished) return;
          for (const w of workers) {
            if (!w._busy && freeSlots.length > 0 && nextDispatchFrame < job.totalFrames) {
              tryDispatch(w);
            }
          }
        };

        const flushOrderedFrames = () => {
          if (cancelled || finished || stdinWaitingDrain) return;
          while (readyFrames.has(nextWriteFrame)) {
            const slotIdx = readyFrames.get(nextWriteFrame);
            readyFrames.delete(nextWriteFrame);
            nextWriteFrame++;

            job.renderedFrames = nextWriteFrame;
            const now = performance.now();
            if (now - lastEmitTs >= 250 || nextWriteFrame === job.totalFrames) {
              lastEmitTs = now;
              const elapsedSec = Math.max(0.05, (now - tStart) / 1000);
              job.fps = Number((nextWriteFrame / elapsedSec).toFixed(1));
              job.progressPct = Number(((nextWriteFrame / job.totalFrames) * 100).toFixed(1));
              job.etaSec = Number(((job.totalFrames - nextWriteFrame) / Math.max(0.1, job.fps)).toFixed(1));
              this.emitUpdate(job);
            }

            if (ff.stdin.destroyed || !ff.stdin.writable) {
              freeSlots.push(slotIdx);
              return;
            }

            const ok = ff.stdin.write(slotViews[slotIdx], () => {
              freeSlots.push(slotIdx);
              dispatchIdleWorkers();
            });
            if (!ok) {
              stdinWaitingDrain = true;
              ff.stdin.once('drain', () => {
                stdinWaitingDrain = false;
                flushOrderedFrames();
                dispatchIdleWorkers();
              });
              return;
            }
          }

          dispatchIdleWorkers();

          if (nextWriteFrame >= job.totalFrames && !ff.stdin.destroyed && ff.stdin.writable) {
            ff.stdin.end();
          }
        };

        const sharedWorkerData = {
          telemetryPayload: workerPayload,
          clipSummary,
          config: job._config,
          theme: job._theme,
          width: job.width,
          height: job.height,
          startSec: job.startSec,
          endSec: job.endSec,
          fps: job.renderFps,
          sharedBuffer,
          frameByteLength,
          visorLut,
          fontPaths: discoverHudFontPaths(),
        };

        const failFromWorker = (errMsg) => {
          if (cancelled || finished || workerFailedErr) return;
          workerFailedErr = errMsg;
          terminateAll();
          setTimeout(async () => {
            if (!finished) {
              finished = true;
              await finalizeAsync();
              try {
                if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
              } catch {
                // ignore
              }
              job.status = 'failed';
              job.error = workerFailedErr;
              job.etaSec = 0;
              job.finishedAt = new Date().toISOString();
              this.emitUpdate(job);
              resolve('failed');
            }
          }, 3000).unref();
        };

        for (let i = 0; i < numWorkers; i++) {
          const w = new Worker(WORKER_SCRIPT, { workerData: sharedWorkerData });
          w._busy = false;
          w.on('message', (msg) => {
            if (cancelled || finished || workerFailedErr) return;
            if (msg.type === 'frame') {
              w._busy = false;
              readyFrames.set(msg.frameIndex, msg.slotIdx);
              flushOrderedFrames();
              tryDispatch(w);
            }
          });
          w.on('error', (err) => {
            failFromWorker(`Render worker error: ${err.message}`);
          });
          w.on('exit', (code) => {
            if (!cancelled && !finished && nextWriteFrame < job.totalFrames) {
              failFromWorker(`Render worker exited unexpectedly with code ${code}`);
            }
          });
          workers.push(w);
          tryDispatch(w);
        }
      } catch (err) {
        if (!finished) {
          finished = true;
          terminateAll();
          try {
            if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
          } catch {
            // ignore
          }
          job.status = 'failed';
          job.error = err?.message || 'Render initialization error';
          job.etaSec = 0;
          job.finishedAt = new Date().toISOString();
          this.emitUpdate(job);
          resolve('failed');
        }
      }
    });
  }
}
