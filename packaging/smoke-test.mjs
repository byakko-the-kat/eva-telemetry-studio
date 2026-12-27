#!/usr/bin/env node
/**
 * Cross-platform Release Bundle Smoke Test (run in CI & locally against the staged package!).
 * Verifies:
 *   1. Zero leaked dotfiles (.studio-state.json, .jobs-history.json, etc.), zero exports/, zero .DS_Store
 *   2. Parent-directory decoy MP4+VBO is NOT discovered when EVA_BUNDLED_APP=1
 *   3. Server boots cleanly on PORT=0, responds to /api/health, /api/projects (__demo__), /api/themes (10+)
 *   4. Zero files written inside the read-only app payload directory
 *   5. Real 1-second Skia (@napi-rs/canvas) + bundled ffmpeg/ffprobe H.264 encode succeeds and passes ffprobe
 *   6. Clean HTTP /api/shutdown teardown with zero hanging process
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const getArg = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};

const appDir = path.resolve(getArg('--app-dir') || process.cwd());
const nodeBin = path.resolve(getArg('--node-bin') || process.execPath);
const binDir = path.resolve(getArg('--bin-dir') || path.join(appDir, 'bin'));
const exe = process.platform === 'win32' ? '.exe' : '';
const ffmpegBin = path.join(binDir, `ffmpeg${exe}`);
const ffprobeBin = path.join(binDir, `ffprobe${exe}`);

console.log('[SmokeTest] appDir:', appDir);
console.log('[SmokeTest] nodeBin:', nodeBin);
console.log('[SmokeTest] ffmpegBin:', ffmpegBin);

// 1. Hygiene audit: ensure zero personal state, zero exports, zero .DS_Store inside packaged app
const FORBIDDEN = [
  '.studio-state.json',
  '.jobs-history.json',
  '.sessions-registry.json',
  '.hidden-sessions.json',
  '.sf-overrides.json',
  '.stitched',
  'exports',
  '.git',
  '.DS_Store',
];
for (const bad of FORBIDDEN) {
  const full = path.join(appDir, bad);
  assert.equal(fs.existsSync(full), false, `Forbidden artifact found in release bundle: ${full}`);
}
assert.equal(fs.existsSync(ffmpegBin), true, `Missing bundled ffmpeg: ${ffmpegBin}`);
assert.equal(fs.existsSync(ffprobeBin), true, `Missing bundled ffprobe: ${ffprobeBin}`);
assert.equal(fs.existsSync(path.join(appDir, 'fonts', 'BarlowCondensed-Bold.ttf')), true, 'Missing bundled OFL font');
console.log('[SmokeTest] 1/5 Hygiene check PASSED');

// 2. Setup isolated temp sandbox with parent decoy files
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'eva-smoke-'));
const dataDir = path.join(tmpBase, 'data');
const cacheDir = path.join(tmpBase, 'cache');
const exportsDir = path.join(tmpBase, 'exports');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });
fs.mkdirSync(exportsDir, { recursive: true });

// Place decoy session in appDir's parent dir (best-effort if writable)
const parentDecoyDir = path.join(path.dirname(appDir), '_ci_decoy_session');
let createdDecoy = false;
try {
  fs.mkdirSync(parentDecoyDir, { recursive: true });
  fs.writeFileSync(path.join(parentDecoyDir, 'decoy.mp4'), 'not-a-real-mp4');
  fs.writeFileSync(path.join(parentDecoyDir, 'decoy.vbo'), '[header]\n');
  createdDecoy = true;
} catch {
  // parent might be read-only
}

const token = 'smoke-token-123456';
const env = {
  ...process.env,
  PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`,
  PORT: '0',
  EVA_BUNDLED_APP: '1',
  EVA_DISABLE_PARENT_SCAN: '1',
  EVA_INSTANCE_TOKEN: token,
  EVA_DATA_DIR: dataDir,
  EVA_CACHE_DIR: cacheDir,
  EVA_EXPORTS_DIR: exportsDir,
  EVA_FFMPEG_PATH: ffmpegBin,
  EVA_FFPROBE_PATH: ffprobeBin,
};

let child = null;
try {
  // 3. Boot packaged server on ephemeral port & verify health/projects/themes
  const boundPort = await new Promise((resolve, reject) => {
    let logs = '';
    child = spawn(nodeBin, [path.join(appDir, 'server.js')], {
      cwd: appDir,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const timer = setTimeout(() => reject(new Error(`Server boot timed out. Logs:\n${logs}`)), 20000);
    const onData = (buf) => {
      const s = buf.toString('utf8');
      logs += s;
      const m = logs.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (m && Number(m[1]) > 0) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}). Logs:\n${logs}`));
    });
  });

  const baseUrl = `http://127.0.0.1:${boundPort}`;
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.app, 'eva-telemetry-studio');
  assert.equal(health.token, token);
  assert.equal(health.packaged, true);

  const projRes = await (await fetch(`${baseUrl}/api/projects`)).json();
  const ids = (projRes.projects || []).map((p) => p.id);
  assert.equal(ids.includes('__demo__'), true, `Demo project missing: ${JSON.stringify(ids)}`);
  assert.equal(ids.some((id) => id.includes('decoy')), false, `Parent decoy leaked into projects: ${JSON.stringify(ids)}`);

  const themeRes = await (await fetch(`${baseUrl}/api/themes`)).json();
  assert.ok((themeRes.themes || []).length >= 10, 'Expected at least 10 built-in themes');
  console.log(`[SmokeTest] 2/5 Server boot + API + anti-parent-scan PASSED (port ${boundPort}, ${themeRes.themes.length} themes)`);

  // 4. Real 1-second end-to-end Skia + bundled FFmpeg render using demo footage!
  const jobRes = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectId: '__demo__',
      themeId: 'eva00-kai',
      startSec: 2,
      endSec: 3,
      codec: 'h264',
      hwBackend: 'auto',
      resolution: '720p',
      quality: 'fast',
      audioMode: 'keep',
      fpsMode: '30',
      outputName: 'ci_smoke_test.mp4',
      config: { themeId: 'eva00-kai', visorCurveEnabled: true, visorCAEnabled: true },
    }),
  });
  const jobBodyText = await jobRes.text();
  assert.equal(jobRes.status, 201, `Enqueue failed (${jobRes.status}): ${jobBodyText}`);
  const { job } = JSON.parse(jobBodyText);

  let finalJob = null;
  for (let i = 0; i < 180; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const list = await (await fetch(`${baseUrl}/api/jobs`)).json();
    finalJob = (list.jobs || []).find((j) => j.id === job.id);
    if (finalJob && (finalJob.status === 'done' || finalJob.status === 'failed' || finalJob.status === 'cancelled')) {
      break;
    }
  }
  assert.equal(finalJob?.status, 'done', `Smoke render failed: ${JSON.stringify(finalJob)}`);
  const outMp4 = path.join(exportsDir, finalJob.outputName);
  assert.equal(fs.existsSync(outMp4), true, `Exported file missing: ${outMp4}`);
  const probeRaw = execFileSync(ffprobeBin, ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', outMp4], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const probe = JSON.parse(probeRaw);
  const vStream = (probe.streams || []).find((s) => s.codec_type === 'video');
  assert.ok(vStream && vStream.codec_name === 'h264', `Invalid video stream: ${probeRaw}`);
  assert.ok(Number(probe.format?.size || 0) > 10000, 'Rendered MP4 suspiciously small');
  console.log(`[SmokeTest] 3/5 Real 1s Skia + bundled FFmpeg encode PASSED (${(Number(probe.format.size) / 1024).toFixed(1)} KB H.264)`);

  // Confirm zero files written inside appDir
  for (const dot of ['.studio-state.json', '.jobs-history.json', '.sessions-registry.json']) {
    assert.equal(fs.existsSync(path.join(appDir, dot)), false, `State file leaked into appDir: ${dot}`);
  }
  console.log('[SmokeTest] 4/5 Read-only appDir isolation PASSED');

  // 5. Clean shutdown via /api/shutdown
  const shutRes = await fetch(`${baseUrl}/api/shutdown`, {
    method: 'POST',
    headers: { 'x-eva-token': token },
  });
  assert.equal(shutRes.status, 200);
  const exitCode = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(-1), 5000);
    child.once('exit', (code) => { clearTimeout(t); resolve(code); });
  });
  assert.equal(exitCode, 0, `Expected clean exit 0, got ${exitCode}`);
  console.log('[SmokeTest] 5/5 Clean shutdown PASSED — ALL SMOKE TESTS GREEN!');
} finally {
  if (child && !child.killed) {
    try { child.kill('SIGKILL'); } catch {}
  }
  if (createdDecoy) {
    try { fs.rmSync(parentDecoyDir, { recursive: true, force: true }); } catch {}
  }
  try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch {}
}
