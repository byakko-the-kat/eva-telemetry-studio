import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { computeVisorParams } from '../shared/hud-renderer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_SCRIPT = path.join(__dirname, 'render-worker.js');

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
    this.workerCount = Math.min(6, Math.max(2, os.cpus().length - 2));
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
        codec: j.codec,
        fpsMode: j.fpsMode,
        totalFrames: j.totalFrames,
        renderedFrames: j.renderedFrames,
        progressPct: j.progressPct,
        fps: j.fps,
        etaSec: j.etaSec,
        status: j.status,
        fileSizeBytes: j.fileSizeBytes,
        error: j.error,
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
      codec: j.codec,
      fpsMode: j.fpsMode,
      totalFrames: j.totalFrames,
      renderedFrames: j.renderedFrames,
      progressPct: j.progressPct,
      fps: j.fps,
      etaSec: j.etaSec,
      status: j.status,
      fileSizeBytes: j.fileSizeBytes,
      error: j.error,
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
    const loaded = this.getProjectData(spec.projectId);
    if (!loaded) {
      throw new Error(`Project not found: ${spec.projectId}`);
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

    const startSec = Math.max(0, Number(spec.startSec ?? 0));
    const endSec = Math.min(vid.durationSec, Number(spec.endSec ?? vid.durationSec));
    if (endSec - startSec < 0.05) {
      throw new Error('Export range must be at least 0.05 seconds.');
    }

    const use30 = spec.fpsMode === '30';
    const renderFps = use30 ? 30 : vid.fps;
    const fpsFraction = use30 ? '30/1' : vid.fpsFraction;
    const totalFrames = Math.max(1, Math.ceil((endSec - startSec) * renderFps));

    fs.mkdirSync(this.exportsDir, { recursive: true });
    const safeName = (spec.outputName || `EVA_HUD_${Date.now()}.mp4`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/(\.mp4)?$/i, '.mp4');
    const outputPath = path.join(this.exportsDir, safeName);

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
      width: Number(spec.width || vid.width || 1920),
      height: Number(spec.height || vid.height || 1080),
      renderFps,
      fpsFraction,
      fpsMode: use30 ? '30' : 'native',
      codec: spec.codec === 'hevc' ? 'hevc' : 'h264',
      totalFrames,
      renderedFrames: 0,
      progressPct: 0,
      fps: 0,
      etaSec: 0,
      status: 'queued',
      fileSizeBytes: 0,
      error: null,
      // Immutable internal render snapshots
      _config: frozenConfig,
      _theme: structuredClone(theme),
      _telemetryPayload: loaded.data,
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
    this.runJob(nextJob).finally(() => {
      this.activeJobId = null;
      this.activeCancelFn = null;
      this.saveHistory();
      this.pump();
    });
  }

  runJob(job) {
    return new Promise((resolve) => {
      job.status = 'rendering';
      job.startedAt = new Date().toISOString();
      job.renderedFrames = 0;
      job.progressPct = 0;
      this.emitUpdate(job);

      const durationSec = Math.max(0.1, job.endSec - job.startSec);
      const videoCodecArgs =
        job.codec === 'hevc'
          ? ['-c:v', 'hevc_videotoolbox', '-tag:v', 'hvc1', '-b:v', '18M', '-allow_sw', '1']
          : ['-c:v', 'h264_videotoolbox', '-b:v', '22M', '-allow_sw', '1'];

      const needsScale =
        job._telemetryPayload?.video?.width !== job.width ||
        job._telemetryPayload?.video?.height !== job.height;

      // Optional concave helmet-visor projection + radial optical chromatic aberration (1:1 with Browser WebGL!)
      const visor = computeVisorParams(
        job._config?.visorCurveEnabled !== false,
        job._config?.visorCurve ?? 55,
        job._config?.visorCAEnabled !== false,
        job._config?.visorCA ?? 55
      );

      const bgChain = needsScale ? `[0:v]scale=${job.width}:${job.height}[bg];` : '';
      const bgLabel = needsScale ? '[bg]' : '[0:v]';
      let hudChain = '';
      let hudLabel = '[1:v]';
      if (visor.hasCA) {
        // Planar gbrap per-channel radial lenscorrection (~60fps realtime!)
        // Note: extractplanes outputs channels in canonical R, G, B, A order; gbrap mergeplanes expects G, B, R, A!
        hudChain =
          `[1:v]format=gbrap,extractplanes=r+g+b+a[hr][hg][hb][ha];` +
          `[hr]lenscorrection=cx=0.5:cy=0.5:k1=${visor.k1R.toFixed(5)}:k2=${visor.k2R.toFixed(5)}:i=bilinear:fc=black[hr2];` +
          `[hg]lenscorrection=cx=0.5:cy=0.5:k1=${visor.k1.toFixed(5)}:k2=${visor.k2.toFixed(5)}:i=bilinear:fc=black[hg2];` +
          `[hb]lenscorrection=cx=0.5:cy=0.5:k1=${visor.k1B.toFixed(5)}:k2=${visor.k2B.toFixed(5)}:i=bilinear:fc=black[hb2];` +
          `[ha]lenscorrection=cx=0.5:cy=0.5:k1=${visor.k1.toFixed(5)}:k2=${visor.k2.toFixed(5)}:i=bilinear:fc=black[ha2];` +
          `[hg2][hb2][hr2][ha2]mergeplanes=0x00102030:gbrap,format=rgba[hud];`;
        hudLabel = '[hud]';
      } else if (visor.hasCurve) {
        hudChain = `[1:v]lenscorrection=cx=0.5:cy=0.5:k1=${visor.k1.toFixed(4)}:k2=${visor.k2.toFixed(4)}:i=bilinear:fc=black@0[hud];`;
        hudLabel = '[hud]';
      }
      const filterGraph = `${bgChain}${hudChain}${bgLabel}${hudLabel}overlay=0:0:alpha=premultiplied:shortest=1,format=yuv420p[v]`;

      // Note: Skia canvas.data() outputs premultiplied RGBA -> use alpha=premultiplied for exact, zero-copy compositing!
      const ffArgs = [
        '-y',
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
        '-filter_complex',
        filterGraph,
        '-map',
        '[v]',
        '-map',
        '0:a?',
        ...videoCodecArgs,
        '-c:a',
        'copy',
        '-movflags',
        '+faststart',
        job.outputPath,
      ];

      const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
      let stderrLog = '';
      let cancelled = false;
      let finished = false;
      let workers = [];

      const terminateAll = () => {
        for (const w of workers) {
          w.terminate().catch(() => {});
        }
        workers = [];
        if (!ff.killed) {
          try {
            ff.stdin.end();
            ff.kill('SIGTERM');
          } catch {
            // ignore
          }
        }
      };

      this.activeCancelFn = () => {
        if (finished || cancelled) return;
        cancelled = true;
        terminateAll();
        try {
          if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
        } catch {
          // ignore
        }
        job.status = 'cancelled';
        job.finishedAt = new Date().toISOString();
        job.etaSec = 0;
        this.emitUpdate(job);
        finished = true;
        resolve();
      };

      ff.stderr.on('data', (chunk) => {
        stderrLog += chunk.toString('utf8');
        if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-8000);
      });

      ff.on('error', (err) => {
        if (finished || cancelled) return;
        finished = true;
        terminateAll();
        job.status = 'failed';
        job.error = `FFmpeg spawn error: ${err.message}`;
        job.finishedAt = new Date().toISOString();
        this.emitUpdate(job);
        resolve();
      });

      ff.on('close', (code) => {
        if (finished || cancelled) return;
        finished = true;
        for (const w of workers) w.terminate().catch(() => {});
        workers = [];

        if (code === 0 && fs.existsSync(job.outputPath)) {
          const stat = fs.statSync(job.outputPath);
          job.status = 'done';
          job.renderedFrames = job.totalFrames;
          job.progressPct = 100;
          job.etaSec = 0;
          job.fileSizeBytes = stat.size;
          job.finishedAt = new Date().toISOString();
        } else {
          job.status = 'failed';
          job.error = `FFmpeg exited with code ${code}: ${stderrLog.slice(-300)}`;
          job.finishedAt = new Date().toISOString();
        }
        // Release heavy telemetry snapshot references once job concludes
        delete job._telemetryPayload;
        this.emitUpdate(job);
        resolve();
      });

      // Spawn Skia worker thread pool for parallel frame rendering
      const numWorkers = Math.min(this.workerCount, job.totalFrames);
      const maxBufferedAhead = numWorkers * 2 + 2;
      const readyFrames = new Map();
      let nextDispatchFrame = 0;
      let nextWriteFrame = 0;
      let stdinWaitingDrain = false;
      const tStart = performance.now();
      let lastEmitTs = 0;

      const tryDispatch = (worker) => {
        if (cancelled || finished) return;
        if (nextDispatchFrame >= job.totalFrames) return;
        // Keep RAM bounded (~12 frames max in flight)
        if (nextDispatchFrame - nextWriteFrame >= maxBufferedAhead) return;
        const fi = nextDispatchFrame++;
        worker._busy = true;
        worker.postMessage({ type: 'render', frameIndex: fi });
      };

      const dispatchIdleWorkers = () => {
        for (const w of workers) {
          if (!w._busy) tryDispatch(w);
        }
      };

      const flushOrderedFrames = () => {
        if (cancelled || finished || stdinWaitingDrain) return;
        while (readyFrames.has(nextWriteFrame)) {
          const buf = readyFrames.get(nextWriteFrame);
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

          const ok = ff.stdin.write(buf);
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

        if (nextWriteFrame >= job.totalFrames && ff.stdin.writable) {
          ff.stdin.end();
        }
      };

      const sharedWorkerData = {
        telemetryPayload: job._telemetryPayload,
        config: job._config,
        theme: job._theme,
        width: job.width,
        height: job.height,
        startSec: job.startSec,
        endSec: job.endSec,
        fps: job.renderFps,
      };

      for (let i = 0; i < numWorkers; i++) {
        const w = new Worker(WORKER_SCRIPT, { workerData: sharedWorkerData });
        w._busy = false;
        w.on('message', (msg) => {
          if (cancelled || finished) return;
          if (msg.type === 'frame') {
            w._busy = false;
            readyFrames.set(msg.frameIndex, Buffer.from(msg.buffer));
            flushOrderedFrames();
            tryDispatch(w);
          }
        });
        w.on('error', (err) => {
          if (cancelled || finished) return;
          finished = true;
          terminateAll();
          job.status = 'failed';
          job.error = `Render worker error: ${err.message}`;
          job.finishedAt = new Date().toISOString();
          this.emitUpdate(job);
          resolve();
        });
        workers.push(w);
        tryDispatch(w);
      }
    });
  }
}
