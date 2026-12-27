/**
 * Application-layer Hot-Update Engine (Option 2) with Full-Installer Fallback (Option 1)
 * and automatic boot-health rollback support.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  APP_ROOT,
  BUNDLED_APP_DIR,
  BUNDLED_VERSION,
  IS_PACKAGED,
  IS_HOT_PATCHED,
  SUPPORTS_RESTART,
  RUNTIME_API_VERSION,
  UPDATES_DIR,
  ensureWritableDir,
  safeRenameSync,
  safeUnlinkSync,
} from './runtime-paths.js';
import { extractZipBuffer } from './mini-zip.js';

const REPO_SLUG = 'byakko-the-kat/eva-telemetry-studio';
const DEFAULT_MANIFEST_URL = `https://github.com/${REPO_SLUG}/releases/latest/download/update-manifest.json`;
const DEFAULT_API_LATEST_URL = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
const RELEASES_LATEST_PAGE = `https://github.com/${REPO_SLUG}/releases/latest`;

const ALLOWED_UPDATE_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

const CHECK_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_PATCH_DOWNLOAD_BYTES = 32 * 1024 * 1024; // 32 MB safety cap

const ACTIVE_FILE = path.join(UPDATES_DIR, 'active.json');
const STATE_FILE = path.join(UPDATES_DIR, 'update-state.json');
const ROLLBACK_FILE = path.join(UPDATES_DIR, 'last-rollback.json');
const RELEASES_DIR = path.join(UPDATES_DIR, 'releases');
const STAGING_DIR = path.join(UPDATES_DIR, 'staging');

let currentAppVersion = '1.2.2';
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
  if (pkg?.version) currentAppVersion = String(pkg.version);
} catch {
  // ignore
}

let activeUpdateJob = {
  state: 'idle', // idle | downloading | verifying | extracting | ready | error
  percent: 0,
  receivedBytes: 0,
  totalBytes: 0,
  targetVersion: null,
  error: null,
};

let lastCheckResult = null;
let inFlightCheckPromise = null;

export function getCurrentVersion() {
  return currentAppVersion;
}

export function getPlatformKey() {
  if (process.platform === 'win32') return 'win32-x64';
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64';
  }
  return `${process.platform}-${process.arch}`;
}

export function parseSemver(ver) {
  const clean = String(ver || '').trim().replace(/^v/i, '');
  const [core, pre] = clean.split('-', 2);
  const parts = core.split('.').map((n) => parseInt(n, 10));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return null;
  return {
    major: parts[0] || 0,
    minor: parts[1] || 0,
    patch: parts[2] || 0,
    pre: pre || '',
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  if (pa.pre !== pb.pre) return pa.pre > pb.pre ? 1 : -1;
  return 0;
}

function isCustomTestManifestAllowed() {
  return Boolean(process.env.EVA_UPDATE_MANIFEST_URL);
}

function validateRemoteUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid update URL: ${rawUrl}`);
  }
  if (isCustomTestManifestAllowed()) {
    const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    if (isLocal && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
      return parsed.toString();
    }
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Refusing non-HTTPS update URL: ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_UPDATE_HOSTS.has(host)) {
    throw new Error(`Refusing untrusted update host: ${host}`);
  }
  return parsed.toString();
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, obj) {
  ensureWritableDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  safeRenameSync(tmp, filePath);
}

function loadUpdateState() {
  return readJsonSafe(STATE_FILE, {}) || {};
}

function saveUpdateState(patch) {
  const prev = loadUpdateState();
  const next = { ...prev, ...patch };
  try {
    writeJsonAtomic(STATE_FILE, next);
  } catch (err) {
    console.warn('[Updater] Failed to save update state:', err.message);
  }
  return next;
}

export function setSkippedVersion(version) {
  const clean = version ? String(version).trim().replace(/^v/i, '') : null;
  saveUpdateState({ skippedVersion: clean });
  if (lastCheckResult) {
    lastCheckResult = {
      ...lastCheckResult,
      skippedVersion: clean,
      shouldNotify: Boolean(
        lastCheckResult.updateAvailable &&
          (!clean || clean !== lastCheckResult.latestVersion)
      ),
    };
  }
  return getUpdateSnapshot();
}

/**
 * Called right after `server.listen` succeeds.
 * Marks a newly booted hot-patch as verified so the launcher commits it, and prunes older releases.
 */
export function confirmActiveHotUpdateHealthy() {
  if (!IS_PACKAGED || !IS_HOT_PATCHED) return;
  try {
    const active = readJsonSafe(ACTIVE_FILE, null);
    if (!active || active.version !== currentAppVersion) return;
    if (active.pendingVerify) {
      active.pendingVerify = false;
      active.attempts = 0;
      active.verifiedAt = new Date().toISOString();
      writeJsonAtomic(ACTIVE_FILE, active);
      console.log(`[Updater] Hot-patch v${currentAppVersion} verified healthy and committed.`);
    }
    pruneOldReleases(active.version);
  } catch (err) {
    console.warn('[Updater] Failed to confirm hot-update health:', err.message);
  }
}

function pruneOldReleases(keepVersion) {
  try {
    if (!fs.existsSync(RELEASES_DIR)) return;
    const entries = fs
      .readdirSync(RELEASES_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => {
        const full = path.join(RELEASES_DIR, e.name);
        let mtime = 0;
        try { mtime = fs.statSync(full).mtimeMs; } catch { /* ignore */ }
        return { name: e.name, full, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);

    const keepTag = `v${keepVersion}`;
    let keptBackup = 0;
    for (const ent of entries) {
      if (ent.name === keepTag) continue;
      if (keptBackup < 1) {
        keptBackup++;
        continue;
      }
      try {
        fs.rmSync(ent.full, { recursive: true, force: true });
      } catch {
        // ignore transient lock
      }
    }
  } catch {
    // ignore
  }
}

function buildResultFromManifest(manifest, state, { fromCache = false, error = null } = {}) {
  const platformKey = getPlatformKey();
  const latestVersion = manifest?.version ? String(manifest.version).replace(/^v/i, '') : null;
  const updateAvailable = Boolean(latestVersion && compareSemver(latestVersion, currentAppVersion) > 0);
  const minRuntimeApi = Number(manifest?.minRuntimeApi || 1);
  const runtimeCompatible = minRuntimeApi <= RUNTIME_API_VERSION;

  const hasValidPatch = Boolean(
    manifest?.patch?.url &&
      manifest?.patch?.sha256 &&
      /^[0-9a-f]{64}$/i.test(String(manifest.patch.sha256))
  );

  let updateMode = 'up-to-date';
  if (updateAvailable) {
    if (!IS_PACKAGED) {
      updateMode = 'source';
    } else if (SUPPORTS_RESTART && runtimeCompatible && hasValidPatch) {
      updateMode = 'hot-patch';
    } else {
      updateMode = 'full-installer';
    }
  }

  const installerObj = manifest?.installers?.[platformKey] || null;
  const skippedVersion = state?.skippedVersion || null;
  const rollbackInfo = readJsonSafe(ROLLBACK_FILE, null);

  return {
    currentVersion: currentAppVersion,
    bundledVersion: BUNDLED_VERSION || currentAppVersion,
    isPackaged: IS_PACKAGED,
    isHotPatched: IS_HOT_PATCHED,
    supportsHotUpdate: IS_PACKAGED && SUPPORTS_RESTART,
    runtimeApiVersion: RUNTIME_API_VERSION,
    platformKey,
    checkedAt: state?.lastCheckedAt || new Date().toISOString(),
    fromCache,
    error: error || null,
    updateAvailable,
    updateMode,
    latestVersion,
    tag: manifest?.tag || (latestVersion ? `v${latestVersion}` : null),
    publishedAt: manifest?.publishedAt || null,
    releaseUrl: manifest?.releaseUrl || RELEASES_LATEST_PAGE,
    notes: manifest?.notes || '',
    minRuntimeApi,
    runtimeCompatible,
    patch: hasValidPatch
      ? {
          file: manifest.patch.file || `EVA-Telemetry-Studio-v${latestVersion}-AppPatch.zip`,
          url: manifest.patch.url,
          sha256: String(manifest.patch.sha256).toLowerCase(),
          size: Number(manifest.patch.size || 0),
        }
      : null,
    installer: installerObj
      ? {
          file: installerObj.file || null,
          url: installerObj.url || manifest?.releaseUrl || RELEASES_LATEST_PAGE,
          size: Number(installerObj.size || 0),
        }
      : {
          file: null,
          url: manifest?.releaseUrl || RELEASES_LATEST_PAGE,
          size: 0,
        },
    skippedVersion,
    shouldNotify: Boolean(updateAvailable && (!skippedVersion || skippedVersion !== latestVersion)),
    lastRollback: rollbackInfo,
    job: { ...activeUpdateJob },
  };
}

async function fetchManifestRemote() {
  const manifestUrl = validateRemoteUrl(process.env.EVA_UPDATE_MANIFEST_URL || DEFAULT_MANIFEST_URL);

  const res = await fetch(manifestUrl, {
    headers: {
      'User-Agent': `EVA-Telemetry-Studio/${currentAppVersion}`,
      Accept: 'application/json',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(7000),
  });

  if (res.ok) {
    validateRemoteUrl(res.url || manifestUrl);
    const data = await res.json();
    if (!data || typeof data !== 'object' || !data.version) {
      throw new Error('Malformed update-manifest.json');
    }
    return data;
  }

  // Fallback to GitHub Releases API (e.g., if latest release was published before manifest existed)
  if (!process.env.EVA_UPDATE_MANIFEST_URL && res.status === 404) {
    const apiRes = await fetch(DEFAULT_API_LATEST_URL, {
      headers: {
        'User-Agent': `EVA-Telemetry-Studio/${currentAppVersion}`,
        Accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!apiRes.ok) {
      throw new Error(`Update check returned HTTP ${apiRes.status}`);
    }
    const rel = await apiRes.json();
    const version = String(rel.tag_name || '').replace(/^v/i, '');
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const pick = (re) => {
      const a = assets.find((x) => re.test(x.name || ''));
      return a ? { file: a.name, url: a.browser_download_url, size: a.size } : null;
    };
    return {
      schemaVersion: 1,
      version,
      tag: rel.tag_name || `v${version}`,
      publishedAt: rel.published_at || null,
      minRuntimeApi: 1,
      releaseUrl: rel.html_url || RELEASES_LATEST_PAGE,
      notes: rel.body || '',
      patch: null,
      installers: {
        'win32-x64': pick(/Windows-x64\.zip$/i),
        'darwin-arm64': pick(/macOS-AppleSilicon\.dmg$/i),
        'darwin-x64': pick(/macOS-Intel\.dmg$/i),
      },
    };
  }

  throw new Error(`Update check failed (HTTP ${res.status})`);
}

export async function checkForUpdates({ force = false } = {}) {
  if (inFlightCheckPromise && !force) {
    return inFlightCheckPromise;
  }

  const run = async () => {
    const state = loadUpdateState();
    const now = Date.now();
    const lastTs = state.lastCheckedAt ? Date.parse(state.lastCheckedAt) : 0;

    if (
      !force &&
      !process.env.EVA_UPDATE_MANIFEST_URL &&
      state.lastManifest &&
      Number.isFinite(lastTs) &&
      now - lastTs < CHECK_CACHE_TTL_MS
    ) {
      lastCheckResult = buildResultFromManifest(state.lastManifest, state, { fromCache: true });
      return lastCheckResult;
    }

    try {
      const manifest = await fetchManifestRemote();
      const updatedState = saveUpdateState({
        lastCheckedAt: new Date().toISOString(),
        lastManifest: manifest,
      });
      lastCheckResult = buildResultFromManifest(manifest, updatedState, { fromCache: false });
      return lastCheckResult;
    } catch (err) {
      lastCheckResult = buildResultFromManifest(state.lastManifest || null, state, {
        fromCache: Boolean(state.lastManifest),
        error: err?.message || 'Update check failed',
      });
      return lastCheckResult;
    }
  };

  inFlightCheckPromise = run().finally(() => {
    inFlightCheckPromise = null;
  });
  return inFlightCheckPromise;
}

export function getUpdateSnapshot() {
  if (lastCheckResult) {
    return {
      ...lastCheckResult,
      job: { ...activeUpdateJob },
    };
  }
  const state = loadUpdateState();
  return buildResultFromManifest(state.lastManifest || null, state, { fromCache: true });
}

function linkSharedDir(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  if (fs.existsSync(dstDir)) return;
  try {
    // 'junction' works on Windows WITHOUT admin privileges, and behaves as directory symlink on macOS/Linux
    fs.symlinkSync(srcDir, dstDir, process.platform === 'win32' ? 'junction' : 'dir');
  } catch {
    // Fallback copy if filesystem disallows symlinks/junctions (e.g., exFAT)
    fs.cpSync(srcDir, dstDir, { recursive: true });
  }
}

async function downloadBufferWithProgress(url, expectedSize, onProgress) {
  const safeUrl = validateRemoteUrl(url);
  const res = await fetch(safeUrl, {
    headers: { 'User-Agent': `EVA-Telemetry-Studio/${currentAppVersion}` },
    redirect: 'follow',
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) {
    throw new Error(`Patch download failed (HTTP ${res.status})`);
  }
  validateRemoteUrl(res.url || safeUrl);

  const headerLen = Number(res.headers.get('content-length') || 0);
  const totalBytes = headerLen > 0 ? headerLen : Number(expectedSize || 0);
  if (totalBytes > MAX_PATCH_DOWNLOAD_BYTES) {
    throw new Error(`Patch size (${totalBytes}) exceeds safety limit.`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length > MAX_PATCH_DOWNLOAD_BYTES) throw new Error('Patch exceeds safety limit.');
    onProgress?.(buf.length, buf.length);
    return buf;
  }

  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      received += value.byteLength;
      if (received > MAX_PATCH_DOWNLOAD_BYTES) {
        reader.cancel().catch(() => {});
        throw new Error('Patch download exceeded safety limit.');
      }
      chunks.push(Buffer.from(value));
      onProgress?.(received, totalBytes || received);
    }
  }
  return Buffer.concat(chunks, received);
}

/**
 * Downloads, verifies SHA-256, extracts, links bundled native modules, syntax-checks,
 * and stages a hot-patch for immediate restart (exit code 42).
 */
export async function applyHotUpdate({ isRenderBusy = false } = {}) {
  if (isRenderBusy) {
    const err = new Error('A video render is currently in progress. Wait for it to finish before updating.');
    err.statusCode = 409;
    throw err;
  }
  if (!IS_PACKAGED || !SUPPORTS_RESTART) {
    const err = new Error('Hot-update requires the packaged desktop app launcher.');
    err.statusCode = 400;
    throw err;
  }
  if (activeUpdateJob.state === 'downloading' || activeUpdateJob.state === 'verifying' || activeUpdateJob.state === 'extracting') {
    const err = new Error('An update is already in progress.');
    err.statusCode = 409;
    throw err;
  }

  const info = await checkForUpdates({ force: true });
  if (!info.updateAvailable || info.updateMode !== 'hot-patch' || !info.patch) {
    const err = new Error(
      info.updateAvailable
        ? 'This update requires downloading the full platform package.'
        : 'You are already running the latest version.'
    );
    err.statusCode = 400;
    throw err;
  }

  const targetVersion = info.latestVersion;
  const stageDir = path.join(STAGING_DIR, `v${targetVersion}-${Date.now()}`);
  const finalDir = path.join(RELEASES_DIR, `v${targetVersion}`);

  activeUpdateJob = {
    state: 'downloading',
    percent: 2,
    receivedBytes: 0,
    totalBytes: info.patch.size || 0,
    targetVersion,
    error: null,
  };

  try {
    // 1. Download patch ZIP
    const zipBuf = await downloadBufferWithProgress(info.patch.url, info.patch.size, (rec, tot) => {
      const pct = tot > 0 ? Math.min(72, Math.max(4, Math.round((rec / tot) * 70))) : 35;
      activeUpdateJob = {
        ...activeUpdateJob,
        state: 'downloading',
        receivedBytes: rec,
        totalBytes: tot,
        percent: pct,
      };
    });

    // 2. Verify size & SHA-256 checksum
    activeUpdateJob = { ...activeUpdateJob, state: 'verifying', percent: 76 };
    if (info.patch.size > 0 && zipBuf.length !== info.patch.size) {
      throw new Error(`Patch size mismatch (expected ${info.patch.size} bytes, got ${zipBuf.length}).`);
    }
    const actualSha = crypto.createHash('sha256').update(zipBuf).digest('hex').toLowerCase();
    const expectedSha = info.patch.sha256.toLowerCase();
    if (!crypto.timingSafeEqual(Buffer.from(actualSha, 'hex'), Buffer.from(expectedSha, 'hex'))) {
      throw new Error('Patch SHA-256 verification failed. Update aborted for safety.');
    }

    // 3. Extract safely with zip-slip & zip-bomb protection
    activeUpdateJob = { ...activeUpdateJob, state: 'extracting', percent: 84 };
    ensureWritableDir(STAGING_DIR);
    ensureWritableDir(RELEASES_DIR);
    extractZipBuffer(zipBuf, stageDir);

    const stagedServer = path.join(stageDir, 'server.js');
    const stagedPkgPath = path.join(stageDir, 'package.json');
    if (!fs.existsSync(stagedServer) || !fs.existsSync(stagedPkgPath)) {
      throw new Error('Extracted patch is missing server.js or package.json.');
    }
    const stagedPkg = JSON.parse(fs.readFileSync(stagedPkgPath, 'utf8'));
    if (String(stagedPkg?.version || '').replace(/^v/i, '') !== targetVersion) {
      throw new Error(`Patch version mismatch (manifest ${targetVersion} vs package ${stagedPkg?.version}).`);
    }

    // 4. Link native node_modules & demo footage from bundled app directory
    linkSharedDir(path.join(BUNDLED_APP_DIR, 'node_modules'), path.join(stageDir, 'node_modules'));
    if (!fs.existsSync(path.join(stageDir, 'demo'))) {
      linkSharedDir(path.join(BUNDLED_APP_DIR, 'demo'), path.join(stageDir, 'demo'));
    }

    // 5. Syntax pre-flight check using the exact bundled Node runtime
    activeUpdateJob = { ...activeUpdateJob, state: 'verifying', percent: 92 };
    execFileSync(process.execPath, ['--check', stagedServer], {
      timeout: 10000,
      windowsHide: true,
      stdio: 'pipe',
    });

    // 6. Atomically promote staged dir -> releases/v<targetVersion> and write active.json
    if (fs.existsSync(finalDir)) {
      fs.rmSync(finalDir, { recursive: true, force: true });
    }
    safeRenameSync(stageDir, finalDir);

    writeJsonAtomic(ACTIVE_FILE, {
      version: targetVersion,
      dir: finalDir,
      runtimeApi: RUNTIME_API_VERSION,
      pendingVerify: true,
      attempts: 0,
      installedAt: new Date().toISOString(),
    });
    safeUnlinkSync(ROLLBACK_FILE);

    activeUpdateJob = {
      ...activeUpdateJob,
      state: 'ready',
      percent: 100,
      error: null,
    };

    return {
      ok: true,
      targetVersion,
      restarting: true,
    };
  } catch (err) {
    try {
      if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    activeUpdateJob = {
      ...activeUpdateJob,
      state: 'error',
      error: err?.message || 'Update failed',
    };
    throw err;
  }
}

export function rollbackToBundled() {
  if (!IS_PACKAGED || !SUPPORTS_RESTART) {
    const err = new Error('Rollback is only available in the packaged desktop app.');
    err.statusCode = 400;
    throw err;
  }
  safeUnlinkSync(ACTIVE_FILE);
  return { ok: true, bundledVersion: BUNDLED_VERSION || currentAppVersion, restarting: true };
}
