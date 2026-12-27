import fs from 'node:fs';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { FFMPEG_BIN } from './runtime-paths.js';

/**
 * Cross-Platform FFmpeg Hardware GPU Encoder Detector & Resilient Flag Builder.
 *
 * Supports:
 *   - macOS:   Apple VideoToolbox (h264_videotoolbox / hevc_videotoolbox)
 *   - Windows: NVIDIA NVENC, AMD AMF, Intel Quick Sync (QSV)
 *   - Linux:   NVIDIA NVENC, VA-API
 *   - All OS:  libx264 / libx265 CPU universal fallback
 *
 * Performs a real 1-frame smoke encode WITH the real vendor production flags so broken
 * drivers or compiled-but-absent GPUs on Windows never cause false positives.
 * Startup probing runs asynchronously so HTTP/SSE never blocks on cold Windows scans!
 */

let cachedProbe = null;
let probePromise = null;

function hasCompiledEncoder(compiled, name) {
  return new RegExp(`\\b${name}\\b`).test(compiled);
}

function getPlatformCandidates() {
  if (process.platform === 'darwin') {
    return [
      {
        id: 'videotoolbox',
        label: 'Apple VideoToolbox GPU',
        shortLabel: 'VideoToolbox',
        h264: 'h264_videotoolbox',
        hevc: 'hevc_videotoolbox',
        testInputArgs: [],
        h264TestArgs: ['-b:v', '4M', '-allow_sw', '1', '-pix_fmt', 'yuv420p'],
        hevcTestArgs: ['-b:v', '4M', '-tag:v', 'hvc1', '-allow_sw', '1', '-pix_fmt', 'yuv420p'],
      },
    ];
  }
  if (process.platform === 'win32') {
    return [
      {
        id: 'nvenc',
        label: 'NVIDIA NVENC GPU',
        shortLabel: 'NVENC',
        h264: 'h264_nvenc',
        hevc: 'hevc_nvenc',
        testInputArgs: [],
        h264TestArgs: ['-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-b:v', '0', '-pix_fmt', 'yuv420p'],
        hevcTestArgs: ['-preset', 'p4', '-rc', 'vbr', '-cq', '22', '-b:v', '0', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'],
      },
      {
        id: 'amf',
        label: 'AMD AMF GPU',
        shortLabel: 'AMD AMF',
        h264: 'h264_amf',
        hevc: 'hevc_amf',
        testInputArgs: [],
        h264TestArgs: ['-quality', 'balanced', '-rc', 'cqp', '-qp_i', '21', '-qp_p', '22', '-qp_b', '23', '-pix_fmt', 'yuv420p'],
        hevcTestArgs: ['-quality', 'balanced', '-rc', 'cqp', '-qp_i', '21', '-qp_p', '22', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'],
      },
      {
        id: 'qsv',
        label: 'Intel Quick Sync (QSV)',
        shortLabel: 'Intel QSV',
        h264: 'h264_qsv',
        hevc: 'hevc_qsv',
        testInputArgs: [],
        h264TestArgs: ['-preset', 'medium', '-global_quality', '21', '-pix_fmt', 'nv12'],
        hevcTestArgs: ['-preset', 'medium', '-global_quality', '22', '-tag:v', 'hvc1', '-pix_fmt', 'nv12'],
      },
    ];
  }
  const linuxList = [
    {
      id: 'nvenc',
      label: 'NVIDIA NVENC GPU',
      shortLabel: 'NVENC',
      h264: 'h264_nvenc',
      hevc: 'hevc_nvenc',
      testInputArgs: [],
      h264TestArgs: ['-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-b:v', '0', '-pix_fmt', 'yuv420p'],
      hevcTestArgs: ['-preset', 'p4', '-rc', 'vbr', '-cq', '22', '-b:v', '0', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'],
    },
  ];
  if (fs.existsSync('/dev/dri/renderD128')) {
    linuxList.push({
      id: 'vaapi',
      label: 'Linux VA-API GPU',
      shortLabel: 'VA-API',
      h264: 'h264_vaapi',
      hevc: 'hevc_vaapi',
      // -vaapi_device MUST precede -i!
      testInputArgs: ['-vaapi_device', '/dev/dri/renderD128'],
      h264TestArgs: ['-vf', 'format=nv12,hwupload', '-qp', '21'],
      hevcTestArgs: ['-vf', 'format=nv12,hwupload', '-qp', '22', '-tag:v', 'hvc1'],
    });
  }
  return linuxList;
}

function buildProbeArgs(encoderName, inputArgs, outputArgs) {
  return [
    '-hide_banner',
    '-v',
    'error',
    ...(inputArgs || []),
    '-f',
    'lavfi',
    '-i',
    'color=black:s=256x256:d=0.04:r=25',
    '-frames:v',
    '1',
    '-c:v',
    encoderName,
    ...(outputArgs || []),
    '-f',
    'null',
    '-',
  ];
}

function testEncoderSync(encoderName, inputArgs, outputArgs) {
  try {
    const res = spawnSync(FFMPEG_BIN, buildProbeArgs(encoderName, inputArgs, outputArgs), {
      stdio: 'ignore',
      timeout: 4500,
      windowsHide: true,
    });
    return res.status === 0;
  } catch {
    return false;
  }
}

function testEncoderAsync(encoderName, inputArgs, outputArgs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    let child;
    try {
      child = spawn(FFMPEG_BIN, buildProbeArgs(encoderName, inputArgs, outputArgs), {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      return done(false);
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      done(false);
    }, 4500);
    timer.unref();
    child.on('error', () => {
      clearTimeout(timer);
      done(false);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done(code === 0);
    });
  });
}

function finalizeProbeResult(compiled, available) {
  const hasX264 = hasCompiledEncoder(compiled, 'libx264');
  const hasX265 = hasCompiledEncoder(compiled, 'libx265');
  available.push({
    id: 'cpu',
    label: 'CPU Software (x264 / x265)',
    shortLabel: 'CPU',
    hasH264: hasX264 || compiled === '',
    hasHevc: hasX265,
  });

  const preferred = available.find((b) => b.id !== 'cpu' && b.hasH264) || available[0];
  const result = {
    platform: process.platform,
    backends: available,
    defaultBackend: preferred.id,
    defaultLabel: preferred.shortLabel,
  };
  // Only cache when ffmpeg -encoders succeeded (avoid pinning a transient timeout forever)
  if (compiled.length > 0) {
    cachedProbe = result;
  }
  return result;
}

export function probeHardwareEncodersAsync(force = false) {
  if (cachedProbe && !force) return Promise.resolve(cachedProbe);
  if (probePromise && !force) return probePromise;

  probePromise = new Promise((resolve) => {
    execFile(FFMPEG_BIN, ['-hide_banner', '-encoders'], { encoding: 'utf8', timeout: 8000, windowsHide: true }, async (err, stdout) => {
      const compiled = err ? '' : String(stdout || '');
      const candidates = getPlatformCandidates();
      const available = [];
      if (compiled) {
        for (const c of candidates) {
          const hasH264 =
            hasCompiledEncoder(compiled, c.h264) &&
            (await testEncoderAsync(c.h264, c.testInputArgs, c.h264TestArgs));
          const hasHevc =
            hasCompiledEncoder(compiled, c.hevc) &&
            (await testEncoderAsync(c.hevc, c.testInputArgs, c.hevcTestArgs));
          if (hasH264 || hasHevc) {
            available.push({
              id: c.id,
              label: c.label,
              shortLabel: c.shortLabel,
              hasH264,
              hasHevc,
            });
          }
        }
      }
      probePromise = null;
      resolve(finalizeProbeResult(compiled, available));
    });
  });

  return probePromise;
}

export function probeHardwareEncoders(force = false) {
  if (cachedProbe && !force) return cachedProbe;

  let compiled = '';
  try {
    compiled = execFileSync(FFMPEG_BIN, ['-hide_banner', '-encoders'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
    });
  } catch {
    compiled = '';
  }

  const candidates = getPlatformCandidates();
  const available = [];
  if (compiled) {
    for (const c of candidates) {
      const hasH264 =
        hasCompiledEncoder(compiled, c.h264) &&
        testEncoderSync(c.h264, c.testInputArgs, c.h264TestArgs);
      const hasHevc =
        hasCompiledEncoder(compiled, c.hevc) &&
        testEncoderSync(c.hevc, c.testInputArgs, c.hevcTestArgs);
      if (hasH264 || hasHevc) {
        available.push({
          id: c.id,
          label: c.label,
          shortLabel: c.shortLabel,
          hasH264,
          hasHevc,
        });
      }
    }
  }
  return finalizeProbeResult(compiled, available);
}

export function resolveBackendForJob(requestedBackend, codec) {
  const probe = probeHardwareEncoders();
  const isHevc = codec === 'hevc';
  const supportsCodec = (b) => (isHevc ? b.hasHevc : b.hasH264);

  if (requestedBackend && requestedBackend !== 'auto') {
    const exact = probe.backends.find((b) => b.id === requestedBackend && supportsCodec(b));
    if (exact) return { backend: exact, effectiveCodec: codec };
  }

  // Auto: pick highest-priority GPU supporting the requested codec, else CPU
  const gpu = probe.backends.find((b) => b.id !== 'cpu' && supportsCodec(b));
  if (gpu) return { backend: gpu, effectiveCodec: codec };

  const cpu = probe.backends.find((b) => b.id === 'cpu');
  if (cpu && supportsCodec(cpu)) return { backend: cpu, effectiveCodec: codec };

  // If HEVC was requested on a minimal FFmpeg build lacking libx265, gracefully downgrade to H.264
  const anyH264 = probe.backends.find((b) => b.hasH264) || { id: 'cpu', label: 'CPU Software', shortLabel: 'CPU', hasH264: true, hasHevc: false };
  return { backend: anyH264, effectiveCodec: 'h264' };
}

/**
 * Build vendor-verified FFmpeg video encode arguments + optional input hardware decode args.
 */
export function buildVideoEncodeConfig({
  codec = 'h264',
  hwBackend = 'auto',
  quality = 'balanced',
  width = 1920,
  height = 1080,
  useHwDecode = true,
}) {
  const { backend, effectiveCodec } = resolveBackendForJob(hwBackend, codec);
  const isHevc = effectiveCodec === 'hevc';

  const pixels = width * height;
  const resScale = pixels >= 6000000 ? 1.85 : pixels <= 1100000 ? 0.62 : 1.0;

  const baseMbps = quality === 'high' ? 24 : quality === 'compact' ? 8 : 14;
  const targetMbps = Math.max(4, Math.round(baseMbps * resScale));
  const maxMbps = Math.round(targetMbps * 1.45);
  const crfH264 = quality === 'high' ? 16 : quality === 'compact' ? 23 : 19;
  const crfHevc = quality === 'high' ? 19 : quality === 'compact' ? 26 : 22;
  const qpVal = quality === 'high' ? 18 : quality === 'compact' ? 25 : 21;

  let hwDecodeArgs = [];
  let videoCodecArgs = [];
  let postOverlayFilter = null;

  if (backend.id === 'videotoolbox') {
    hwDecodeArgs = useHwDecode ? ['-hwaccel', 'videotoolbox'] : [];
    videoCodecArgs = isHevc
      ? ['-c:v', 'hevc_videotoolbox', '-b:v', `${targetMbps}M`, '-tag:v', 'hvc1', '-allow_sw', '1', '-pix_fmt', 'yuv420p']
      : ['-c:v', 'h264_videotoolbox', '-b:v', `${targetMbps}M`, '-allow_sw', '1', '-pix_fmt', 'yuv420p'];
  } else if (backend.id === 'nvenc') {
    hwDecodeArgs = useHwDecode ? ['-hwaccel', 'auto'] : [];
    // True capped CQ: -b:v 0 lets -cq drive quality while -maxrate caps spikes
    videoCodecArgs = isHevc
      ? ['-c:v', 'hevc_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String(crfHevc), '-b:v', '0', '-maxrate', `${maxMbps}M`, '-bufsize', `${maxMbps * 2}M`, '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p']
      : ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String(crfH264), '-b:v', '0', '-maxrate', `${maxMbps}M`, '-bufsize', `${maxMbps * 2}M`, '-pix_fmt', 'yuv420p'];
  } else if (backend.id === 'amf') {
    hwDecodeArgs = useHwDecode ? ['-hwaccel', 'auto'] : [];
    videoCodecArgs = isHevc
      ? ['-c:v', 'hevc_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', String(qpVal), '-qp_p', String(qpVal + 1), '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p']
      : ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', String(qpVal), '-qp_p', String(qpVal + 1), '-qp_b', String(qpVal + 2), '-pix_fmt', 'yuv420p'];
  } else if (backend.id === 'qsv') {
    hwDecodeArgs = useHwDecode ? ['-hwaccel', 'auto'] : [];
    videoCodecArgs = isHevc
      ? ['-c:v', 'hevc_qsv', '-preset', 'medium', '-global_quality', String(crfHevc), '-tag:v', 'hvc1', '-pix_fmt', 'nv12']
      : ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', String(crfH264), '-pix_fmt', 'nv12'];
  } else if (backend.id === 'vaapi') {
    hwDecodeArgs = ['-vaapi_device', '/dev/dri/renderD128'];
    postOverlayFilter = 'format=nv12,hwupload';
    videoCodecArgs = isHevc
      ? ['-c:v', 'hevc_vaapi', '-qp', String(qpVal), '-tag:v', 'hvc1']
      : ['-c:v', 'h264_vaapi', '-qp', String(qpVal)];
  } else {
    hwDecodeArgs = [];
    videoCodecArgs = isHevc
      ? ['-c:v', 'libx265', '-preset', 'fast', '-crf', String(crfHevc), '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p']
      : ['-c:v', 'libx264', '-preset', 'fast', '-crf', String(crfH264), '-pix_fmt', 'yuv420p'];
  }

  return {
    backendId: backend.id,
    backendLabel: backend.shortLabel,
    effectiveCodec,
    hwDecodeArgs,
    videoCodecArgs,
    postOverlayFilter,
  };
}
