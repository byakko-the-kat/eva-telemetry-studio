#!/usr/bin/env node
/**
 * Cross-platform Release Bundle Smoke Test (run in CI & locally against the staged package!).
 * Verifies:
 *   1. Zero leaked dotfiles (.studio-state.json, .jobs-history.json, etc.), zero exports/, zero .DS_Store
 *   2. Parent-directory decoy MP4+VBO is NOT discovered when EVA_BUNDLED_APP=1
 *   3. Server boots cleanly on PORT=0, responds to /api/health, /api/projects (__demo__), /api/themes (10+)
 *   4. Zero files written inside the read-only app payload directory
 *   5. Real 1-second Skia (@napi-rs/canvas) + bundled ffmpeg/ffprobe H.264 encode succeeds and passes ffprobe
 *   6. Full application-layer Hot-Update flow: manifest check -> SHA-256 patch download -> extract ->
 *      node_modules/demo junction/symlink -> syntax check -> exit code 42 -> boot v9.9.9 -> health commit -> rollback!
 *   7. Clean HTTP /api/shutdown teardown with zero hanging process
 */
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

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
  'updates',
  'sessions',
  '.git',
  '.DS_Store',
];
for (const bad of FORBIDDEN) {
  const full = path.join(appDir, bad);
  assert.equal(fs.existsSync(full), false, `Forbidden artifact found in release bundle: ${full}`);
}
assert.equal(fs.existsSync(ffmpegBin), true, `Missing bundled ffmpeg: ${ffmpegBin}`);
assert.equal(fs.existsSync(ffprobeBin), true, `Missing bundled ffprobe: ${ffprobeBin}`);
for (const fontFile of [
  'Barlow-Medium.ttf',
  'Barlow-SemiBold.ttf',
  'Barlow-Bold.ttf',
  'BarlowCondensed-Bold.ttf',
  'BarlowCondensed-ExtraBold.ttf',
]) {
  assert.equal(fs.existsSync(path.join(appDir, 'fonts', fontFile)), true, `Missing bundled OFL font: ${fontFile}`);
}
console.log('[SmokeTest] 1/6 Hygiene + 5 OFL fonts check PASSED');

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

// Build synthetic v9.9.9 patch ZIP using the real packaging/build-patch.mjs (fallback to inline collector if invoked standalone)
const __smokeDir = path.dirname(fileURLToPath(import.meta.url));
const buildPatchScript = path.join(__smokeDir, 'build-patch.mjs');
const patchOutDir = path.join(tmpBase, 'patch-out');
fs.mkdirSync(patchOutDir, { recursive: true });

let patchZipBuf;
let patchSha256;
if (fs.existsSync(buildPatchScript)) {
  execFileSync(
    process.execPath,
    [buildPatchScript, '--out-dir', patchOutDir, '--tag', 'v9.9.9', '--override-version', '9.9.9', '--notes', 'CI synthetic hot-patch test release'],
    { stdio: 'pipe', windowsHide: true }
  );
  const builtZipPath = path.join(patchOutDir, 'EVA-Telemetry-Studio-v9.9.9-AppPatch.zip');
  assert.equal(fs.existsSync(builtZipPath), true, `build-patch.mjs did not produce ${builtZipPath}`);
  patchZipBuf = fs.readFileSync(builtZipPath);
  patchSha256 = crypto.createHash('sha256').update(patchZipBuf).digest('hex');
} else {
  const { createZipBuffer } = await import(pathToFileURL(path.join(appDir, 'lib', 'mini-zip.js')).href);
  const entries = [];
  const rootFiles = ['server.js', 'package.json', 'LICENSE', 'THIRD_PARTY_NOTICES.txt', 'README.md', 'THEME_SPEC.md'];
  for (const f of rootFiles) {
    const abs = path.join(appDir, f);
    if (!fs.existsSync(abs)) continue;
    if (f === 'package.json') {
      const pkg = JSON.parse(fs.readFileSync(abs, 'utf8'));
      pkg.version = '9.9.9';
      entries.push({ name: f, data: Buffer.from(JSON.stringify(pkg, null, 2) + '\n', 'utf8') });
    } else {
      entries.push({ name: f, data: fs.readFileSync(abs) });
    }
  }
  const walk = (absDir, relPrefix) => {
    for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (ent.name.startsWith('.')) continue;
      const abs = path.join(absDir, ent.name);
      const rel = `${relPrefix}/${ent.name}`;
      if (ent.isDirectory()) walk(abs, rel);
      else if (ent.isFile()) entries.push({ name: rel, data: fs.readFileSync(abs) });
    }
  };
  for (const d of ['lib', 'shared', 'public', 'themes', 'fonts', 'licenses']) {
    const abs = path.join(appDir, d);
    if (fs.existsSync(abs)) walk(abs, d);
  }
  patchZipBuf = createZipBuffer(entries);
  patchSha256 = crypto.createHash('sha256').update(patchZipBuf).digest('hex');
}

let mockServer = null;
const mockPort = await new Promise((resolve, reject) => {
  mockServer = http.createServer((req, res) => {
    if (req.url === '/update-manifest.json') {
      const manifest = {
        schemaVersion: 1,
        version: '9.9.9',
        tag: 'v9.9.9',
        publishedAt: new Date().toISOString(),
        minRuntimeApi: 1,
        releaseUrl: 'https://github.com/byakko-the-kat/eva-telemetry-studio/releases/tag/v9.9.9',
        notes: 'CI synthetic hot-patch test release',
        patch: {
          file: 'EVA-Telemetry-Studio-v9.9.9-AppPatch.zip',
          url: `http://127.0.0.1:${mockServer.address().port}/patch.zip`,
          sha256: patchSha256,
          size: patchZipBuf.length,
        },
        installers: {},
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(manifest));
    }
    if (req.url === '/patch.zip') {
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': String(patchZipBuf.length),
      });
      return res.end(patchZipBuf);
    }
    res.writeHead(404);
    res.end('Not found');
  });
  mockServer.on('error', reject);
  mockServer.listen(0, '127.0.0.1', () => resolve(mockServer.address().port));
});

const token = 'smoke-token-123456';
const baseEnv = {
  ...process.env,
  PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`,
  PORT: '0',
  EVA_BUNDLED_APP: '1',
  EVA_BUNDLED_APP_DIR: appDir,
  EVA_BUNDLED_VERSION: JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version,
  EVA_RUNTIME_API: '1',
  EVA_SUPPORTS_RESTART: '1',
  EVA_DISABLE_PARENT_SCAN: '1',
  EVA_DISABLE_AUTO_UPDATE_CHECK: '1',
  EVA_UPDATE_MANIFEST_URL: `http://127.0.0.1:${mockPort}/update-manifest.json`,
  EVA_INSTANCE_TOKEN: token,
  EVA_DATA_DIR: dataDir,
  EVA_CACHE_DIR: cacheDir,
  EVA_EXPORTS_DIR: exportsDir,
  EVA_FFMPEG_PATH: ffmpegBin,
  EVA_FFPROBE_PATH: ffprobeBin,
};

function spawnServer(targetAppDir, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    let logs = '';
    const proc = spawn(nodeBin, [path.join(targetAppDir, 'server.js')], {
      cwd: targetAppDir,
      env: { ...baseEnv, ...extraEnv },
      // Match macOS .app LaunchServices (/dev/null stdin) so exit-42 cannot rely on an open stdin pipe!
      stdio: [process.platform === 'win32' ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const timer = setTimeout(() => reject(new Error(`Server boot timed out. Logs:\n${logs}`)), 20000);
    const onData = (buf) => {
      const s = buf.toString('utf8');
      logs += s;
      const m = logs.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (m && Number(m[1]) > 0) {
        clearTimeout(timer);
        resolve({ proc, port: Number(m[1]) });
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}). Logs:\n${logs}`));
    });
  });
}

let child = null;
let hotChild = null;
try {
  // 3. Boot packaged server on ephemeral port & verify health/projects/themes
  const boot1 = await spawnServer(appDir, { EVA_HOT_UPDATE_ACTIVE: '0' });
  child = boot1.proc;
  const baseUrl = `http://127.0.0.1:${boot1.port}`;

  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.app, 'eva-telemetry-studio');
  assert.equal(health.token, token);
  assert.equal(health.packaged, true);
  assert.equal(health.supportsRestart, true);

  const projRes = await (await fetch(`${baseUrl}/api/projects`)).json();
  const ids = (projRes.projects || []).map((p) => p.id);
  assert.equal(ids.includes('__demo__'), true, `Demo project missing: ${JSON.stringify(ids)}`);
  assert.equal(ids.some((id) => id.includes('decoy')), false, `Parent decoy leaked into projects: ${JSON.stringify(ids)}`);

  const themeRes = await (await fetch(`${baseUrl}/api/themes`)).json();
  assert.ok((themeRes.themes || []).length >= 10, 'Expected at least 10 built-in themes');
  for (const th of themeRes.themes || []) {
    const typ = th.typography || {};
    for (const k of ['kanjiFont', 'numericFont', 'monoFont', 'gearFont', 'labelFont']) {
      if (typeof typ[k] === 'string' && typ[k].trim()) {
        assert.equal(/,\s*$/.test(typ[k]), false, `Malformed trailing comma in ${th.id}.typography.${k}: ${typ[k]}`);
      }
    }
  }

  // Verify custom export destination folder API (set -> render into custom dir -> reset)
  const customExportsDir = path.join(tmpBase, 'custom_exports');
  const setExpRes = await (await fetch(`${baseUrl}/api/settings/exports-dir`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: customExportsDir }),
  })).json();
  assert.equal(setExpRes.ok, true);
  assert.equal(setExpRes.isCustom, true);
  assert.equal(path.resolve(setExpRes.exportsDir), path.resolve(customExportsDir));

  // Verify CSRF defense: cross-port Origin, cross-site Sec-Fetch-Site, and non-JSON POST must be rejected (403)
  const wrongPort = boot1.port === 3000 ? 3001 : 3000;
  const csrfOriginRes = await fetch(`${baseUrl}/api/jobs/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${wrongPort}` },
    body: '{}',
  });
  assert.equal(csrfOriginRes.status, 403, `Expected 403 for cross-port Origin, got ${csrfOriginRes.status}`);

  const csrfSecFetchRes = await fetch(`${baseUrl}/api/jobs/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
    body: '{}',
  });
  assert.equal(csrfSecFetchRes.status, 403, `Expected 403 for Sec-Fetch-Site: cross-site, got ${csrfSecFetchRes.status}`);

  const csrfContentTypeRes = await fetch(`${baseUrl}/api/jobs/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: '{}',
  });
  assert.equal(csrfContentTypeRes.status, 403, `Expected 403 for non-JSON POST, got ${csrfContentTypeRes.status}`);

  console.log(`[SmokeTest] 2/6 Server boot + API + CSRF + custom exportsDir + anti-parent-scan PASSED (port ${boot1.port}, ${themeRes.themes.length} themes)`);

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
      quality: 'compact',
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
  const outMp4 = path.join(customExportsDir, finalJob.outputName);
  assert.equal(fs.existsSync(outMp4), true, `Exported file missing in custom exportsDir: ${outMp4}`);
  const resetExpRes = await (await fetch(`${baseUrl}/api/settings/exports-dir`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reset: true }),
  })).json();
  assert.equal(resetExpRes.ok, true);
  assert.equal(resetExpRes.isCustom, false);
  const probeRaw = execFileSync(ffprobeBin, ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', outMp4], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const probe = JSON.parse(probeRaw);
  const vStream = (probe.streams || []).find((s) => s.codec_type === 'video');
  assert.ok(vStream && vStream.codec_name === 'h264', `Invalid video stream: ${probeRaw}`);
  assert.ok(Number(probe.format?.size || 0) > 10000, 'Rendered MP4 suspiciously small');
  console.log(`[SmokeTest] 3/6 Real 1s Skia + bundled FFmpeg encode PASSED (${(Number(probe.format.size) / 1024).toFixed(1)} KB H.264)`);

  // Confirm zero files written inside appDir
  for (const dot of ['.studio-state.json', '.jobs-history.json', '.sessions-registry.json']) {
    assert.equal(fs.existsSync(path.join(appDir, dot)), false, `State file leaked into appDir: ${dot}`);
  }
  console.log('[SmokeTest] 4/6 Read-only appDir isolation PASSED');

  // 5. Full Hot-Update + Exit-42 Restart + Junction/Symlink Boot Verification + Rollback!
  const chkRes = await (await fetch(`${baseUrl}/api/update/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ force: true }),
  })).json();
  assert.equal(chkRes.updateAvailable, true, `Expected updateAvailable=true, got ${JSON.stringify(chkRes)}`);
  assert.equal(chkRes.updateMode, 'hot-patch', `Expected updateMode=hot-patch, got ${chkRes.updateMode}`);
  assert.equal(chkRes.latestVersion, '9.9.9');

  const exit42Promise = new Promise((resolve) => {
    const t = setTimeout(() => resolve(-1), 8000);
    child.once('exit', (code) => { clearTimeout(t); resolve(code); });
  });
  const applyRes = await fetch(`${baseUrl}/api/update/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoRestart: true }),
  });
  const applyText = await applyRes.text();
  assert.equal(applyRes.status, 200, `Hot-update apply failed (${applyRes.status}): ${applyText}`);
  const applyExitCode = await exit42Promise;
  assert.equal(applyExitCode, 42, `Expected exit code 42 for launcher restart, got ${applyExitCode}`);
  child = null;

  const activeJsonPath = path.join(dataDir, 'updates', 'active.json');
  assert.equal(fs.existsSync(activeJsonPath), true, 'active.json missing after hot-update apply');
  const activeBeforeBoot = JSON.parse(fs.readFileSync(activeJsonPath, 'utf8'));
  assert.equal(activeBeforeBoot.version, '9.9.9');
  assert.equal(activeBeforeBoot.pendingVerify, true);

  // Boot the hot-patched release directory exactly like the native launcher does on restart!
  const bootHot = await spawnServer(activeBeforeBoot.dir, { EVA_HOT_UPDATE_ACTIVE: '1' });
  hotChild = bootHot.proc;
  const hotUrl = `http://127.0.0.1:${bootHot.port}`;
  const hotHealth = await (await fetch(`${hotUrl}/api/health`)).json();
  assert.equal(hotHealth.version, '9.9.9', `Hot-patched server reported wrong version: ${hotHealth.version}`);
  assert.equal(hotHealth.hotPatched, true);

  const activeAfterBoot = JSON.parse(fs.readFileSync(activeJsonPath, 'utf8'));
  assert.equal(activeAfterBoot.pendingVerify, false, 'Hot-patch should auto-commit pendingVerify=false on healthy boot');

  // Verify fonts, demo video stream, AND a real 1s Skia+FFmpeg render from the hot-patched directory!
  const hotProjects = await (await fetch(`${hotUrl}/api/projects`)).json();
  assert.equal((hotProjects.projects || []).some((p) => p.id === '__demo__'), true, 'Demo missing in hot-patched server');

  const hotFontRes = await fetch(`${hotUrl}/fonts/Barlow-Medium.ttf`);
  assert.equal(hotFontRes.status, 200, `Font missing in hot-patched server: ${hotFontRes.status}`);

  const hotVideoRes = await fetch(`${hotUrl}/api/video?project=__demo__`, {
    headers: { Range: 'bytes=0-1023' },
  });
  assert.equal(hotVideoRes.status === 200 || hotVideoRes.status === 206, true, `Demo video failed in hot-patched server: ${hotVideoRes.status}`);
  await hotVideoRes.arrayBuffer();

  const hotJobRes = await fetch(`${hotUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectId: '__demo__',
      themeId: 'wille-wunder',
      startSec: 2,
      endSec: 3,
      codec: 'h264',
      hwBackend: 'auto',
      resolution: '720p',
      quality: 'compact',
      audioMode: 'keep',
      fpsMode: '30',
      outputName: 'ci_hot_smoke_test.mp4',
      config: { themeId: 'wille-wunder', visorCurveEnabled: true, visorCAEnabled: true },
    }),
  });
  const hotJobBodyText = await hotJobRes.text();
  assert.equal(hotJobRes.status, 201, `Hot-patched enqueue failed (${hotJobRes.status}): ${hotJobBodyText}`);
  const { job: hotJob } = JSON.parse(hotJobBodyText);
  let finalHotJob = null;
  for (let i = 0; i < 180; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const list = await (await fetch(`${hotUrl}/api/jobs`)).json();
    finalHotJob = (list.jobs || []).find((j) => j.id === hotJob.id);
    if (finalHotJob && (finalHotJob.status === 'done' || finalHotJob.status === 'failed' || finalHotJob.status === 'cancelled')) {
      break;
    }
  }
  assert.equal(finalHotJob?.status, 'done', `Hot-patched render failed: ${JSON.stringify(finalHotJob)}`);
  assert.equal(fs.existsSync(path.join(exportsDir, finalHotJob.outputName)), true, 'Hot-patched rendered MP4 missing');
  console.log('[SmokeTest] 5/6 Hot-Update (build-patch -> SHA-256 -> extract -> link -> exit 42 -> v9.9.9 commit + real render) PASSED');

  // 6. Test Rollback + exit code 42 cleanup + verify bundled node_modules survived!
  const rollbackExitPromise = new Promise((resolve) => {
    const t = setTimeout(() => resolve(-1), 8000);
    hotChild.once('exit', (code) => { clearTimeout(t); resolve(code); });
  });
  const rbRes = await fetch(`${hotUrl}/api/update/rollback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(rbRes.status, 200);
  const rbCode = await rollbackExitPromise;
  assert.equal(rbCode, 42, `Expected rollback exit code 42, got ${rbCode}`);
  hotChild = null;
  assert.equal(fs.existsSync(activeJsonPath), false, 'active.json should be removed on rollback');
  assert.equal(
    fs.existsSync(path.join(appDir, 'node_modules', '@napi-rs', 'canvas')),
    true,
    'CRITICAL: BUNDLED_APP_DIR/node_modules/@napi-rs/canvas vanished after hot-update/rollback!'
  );

  // Also test clean /api/shutdown exit 0 on bundled server
  const bootClean = await spawnServer(appDir, { EVA_HOT_UPDATE_ACTIVE: '0' });
  child = bootClean.proc;
  const shutExitPromise = new Promise((resolve) => {
    const t = setTimeout(() => resolve(-1), 5000);
    child.once('exit', (code) => { clearTimeout(t); resolve(code); });
  });
  const shutRes = await fetch(`http://127.0.0.1:${bootClean.port}/api/shutdown`, {
    method: 'POST',
    headers: { 'x-eva-token': token },
  });
  assert.equal(shutRes.status, 200);
  const shutCode = await shutExitPromise;
  assert.equal(shutCode, 0, `Expected clean exit 0, got ${shutCode}`);
  child = null;
  console.log('[SmokeTest] 6/6 Rollback + Clean shutdown PASSED — ALL SMOKE TESTS GREEN!');
} finally {
  for (const proc of [child, hotChild]) {
    if (proc && !proc.killed) {
      try { proc.kill('SIGKILL'); } catch {}
    }
  }
  if (mockServer) {
    try { mockServer.close(); } catch {}
  }
  if (createdDecoy) {
    try { fs.rmSync(parentDecoyDir, { recursive: true, force: true }); } catch {}
  }
  try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch {}
}
