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
const STRICT_SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*))?$/;

const ACTIVE_FILE = path.join(UPDATES_DIR, 'active.json');
const STATE_FILE = path.join(UPDATES_DIR, 'update-state.json');
const ROLLBACK_FILE = path.join(UPDATES_DIR, 'last-rollback.json');
const RELEASES_DIR = path.join(UPDATES_DIR, 'releases');
const STAGING_DIR = path.join(UPDATES_DIR, 'staging');

let currentAppVersion = '1.2.5';
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (pkg?.version) currentAppVersion = String(pkg.version);
} catch {
  // ignore
}

let activeUpdateJob = {
  state: 'idle', // idle | checking | downloading | verifying | extracting | ready | error
  percent: 0,
  receivedBytes: 0,
  totalBytes: 0,
  targetVersion: null,
  error: null,
};

let applyLock = false;
let lastCheckResult = null;
let inFlightCheckPromise = null;

export function getCurrentVersion() {
  return currentAppVersion;
}

export function isUpdateApplying() {
  return applyLock || activeUpdateJob.state === 'ready';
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
  const m = STRICT_SEMVER_RE.exec(clean);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }
  return {
    normalized: clean,
    major,
    minor,
    patch,
    pre: m[4] || '',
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

function assertSubPath(parentDir, childPath, label) {
  const resolvedParent = path.resolve(parentDir);
  const resolvedChild = path.resolve(childPath);
  const rel = path.relative(resolvedParent, resolvedChild);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Unsafe ${label} path escape detected.`);
  }
  return resolvedChild;
}

function getTestManifestOrigin() {
  const raw = process.env.EVA_UPDATE_MANIFEST_URL;
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && (u.protocol === 'http:' || u.protocol === 'https:')) {
      return u.origin;
    }
  } catch {
    // ignore
  }
  return null;
}

function validateRemoteUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid update URL: ${rawUrl}`);
  }
  const testOrigin = getTestManifestOrigin();
  if (testOrigin && parsed.origin === testOrigin) {
    return parsed.toString();
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Refusing non-HTTPS update URL: ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_UPDATE_HOSTS.has(host)) {
    throw new Error(`Refusing untrusted update host: ${host}`);
  }
  if (host === 'github.com' && !parsed.pathname.toLowerCase().startsWith(`/${REPO_SLUG.toLowerCase()}/`)) {
    throw new Error(`Refusing GitHub URL outside official repository: ${parsed.pathname}`);
  }
  if (host === 'api.github.com' && !parsed.pathname.toLowerCase().startsWith(`/repos/${REPO_SLUG.toLowerCase()}/`)) {
    throw new Error(`Refusing GitHub API URL outside official repository: ${parsed.pathname}`);
  }
  return parsed.toString();
}

function sanitizeBrowserUrl(rawUrl, fallback = RELEASES_LATEST_PAGE) {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  try {
    return validateRemoteUrl(rawUrl);
  } catch {
    return fallback;
  }
}

/**
 * Follows HTTP 301/302/303/307/308 redirects manually so EVERY intermediate hop is
 * validated against ALLOWED_UPDATE_HOSTS and HTTPS BEFORE the request is issued.
 */
async function fetchWithSafeRedirects(initialUrl, { headers = {}, timeoutMs = 7000, maxRedirects = 5 } = {}) {
  let currentUrl = validateRemoteUrl(initialUrl);
  const deadline = Date.now() + timeoutMs;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const remaining = Math.max(500, deadline - Date.now());
    const res = await fetch(currentUrl, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(remaining),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      try { await res.body?.cancel(); } catch { /* ignore */ }
      if (!loc) {
        throw new Error(`Redirect (${res.status}) missing Location header.`);
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = validateRemoteUrl(nextUrl);
      continue;
    }

    return res;
  }

  throw new Error('Too many redirects while fetching update resource.');
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, obj) {
  ensureWritableDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
    safeRenameSync(tmp, filePath);
  } catch (err) {
    safeUnlinkSync(tmp);
    throw err;
  }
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
  const parsed = version ? parseSemver(version) : null;
  const clean = parsed ? parsed.normalized : null;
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

function safeRemoveReleaseDir(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  // Defense-in-depth: explicitly unlink shared junctions/symlinks before removing release directory
  for (const linkName of ['node_modules', 'demo']) {
    const linkPath = path.join(dirPath, linkName);
    try {
      const lst = fs.lstatSync(linkPath);
      if (lst.isSymbolicLink()) {
        fs.unlinkSync(linkPath);
      }
    } catch {
      // ignore if absent
    }
  }
  fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 4, retryDelay: 120 });
}

/**
 * Called right after `server.listen` succeeds.
 * Marks a newly booted hot-patch as verified so the launcher commits it, and prunes older releases.
 */
export function confirmActiveHotUpdateHealthy(retryAttempt = 0) {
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
    console.warn(`[Updater] Failed to confirm hot-update health (attempt ${retryAttempt + 1}):`, err.message);
    if (retryAttempt < 3) {
      setTimeout(() => confirmActiveHotUpdateHealthy(retryAttempt + 1), 600 * (retryAttempt + 1)).unref();
    }
  }
}

function pruneOldReleases(keepVersion) {
  try {
    if (fs.existsSync(RELEASES_DIR)) {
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
          safeRemoveReleaseDir(ent.full);
        } catch {
          // ignore transient lock
        }
      }
    }

    // Also sweep abandoned staging dirs older than 5 minutes
    if (fs.existsSync(STAGING_DIR)) {
      const now = Date.now();
      for (const ent of fs.readdirSync(STAGING_DIR, { withFileTypes: true })) {
        const full = path.join(STAGING_DIR, ent.name);
        try {
          const st = fs.statSync(full);
          if (now - st.mtimeMs > 5 * 60 * 1000) {
            safeRemoveReleaseDir(full);
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

function buildResultFromManifest(manifest, state, { fromCache = false, error = null } = {}) {
  const platformKey = getPlatformKey();
  const parsedLatest = manifest?.version ? parseSemver(manifest.version) : null;
  const latestVersion = parsedLatest ? parsedLatest.normalized : null;
  const updateAvailable = Boolean(latestVersion && compareSemver(latestVersion, currentAppVersion) > 0);
  const minRuntimeApi = Number(manifest?.minRuntimeApi || 1);
  const runtimeCompatible = Number.isFinite(minRuntimeApi) && minRuntimeApi <= RUNTIME_API_VERSION;

  let safePatchUrl = null;
  if (manifest?.patch?.url) {
    try {
      safePatchUrl = validateRemoteUrl(manifest.patch.url);
    } catch {
      safePatchUrl = null;
    }
  }
  const hasValidPatch = Boolean(
    safePatchUrl &&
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

  const safeReleaseUrl = sanitizeBrowserUrl(manifest?.releaseUrl, RELEASES_LATEST_PAGE);
  const installerObj = manifest?.installers?.[platformKey] || null;
  const safeInstallerUrl = sanitizeBrowserUrl(installerObj?.url, safeReleaseUrl);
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
    releaseUrl: safeReleaseUrl,
    notes: manifest?.notes || '',
    minRuntimeApi,
    runtimeCompatible,
    patch: hasValidPatch
      ? {
          file: path.basename(String(manifest.patch.file || `EVA-Telemetry-Studio-v${latestVersion}-AppPatch.zip`)),
          url: safePatchUrl,
          sha256: String(manifest.patch.sha256).toLowerCase(),
          size: Number(manifest.patch.size || 0),
        }
      : null,
    installer: {
      file: installerObj?.file ? path.basename(String(installerObj.file)) : null,
      url: safeInstallerUrl,
      size: Number(installerObj?.size || 0),
    },
    skippedVersion,
    shouldNotify: Boolean(updateAvailable && (!skippedVersion || skippedVersion !== latestVersion)),
    lastRollback: rollbackInfo,
    job: { ...activeUpdateJob },
  };
}

async function fetchManifestRemote() {
  const manifestUrl = validateRemoteUrl(process.env.EVA_UPDATE_MANIFEST_URL || DEFAULT_MANIFEST_URL);

  const res = await fetchWithSafeRedirects(manifestUrl, {
    headers: {
      'User-Agent': `EVA-Telemetry-Studio/${currentAppVersion}`,
      Accept: 'application/json',
    },
    timeoutMs: 7000,
  });

  if (res.ok) {
    const data = await res.json();
    if (!data || typeof data !== 'object' || !parseSemver(data.version)) {
      throw new Error('Malformed update-manifest.json');
    }
    return data;
  }

  // Fallback to GitHub Releases API (e.g., if latest release was published before manifest existed)
  if (!process.env.EVA_UPDATE_MANIFEST_URL && res.status === 404) {
    const apiRes = await fetchWithSafeRedirects(DEFAULT_API_LATEST_URL, {
      headers: {
        'User-Agent': `EVA-Telemetry-Studio/${currentAppVersion}`,
        Accept: 'application/vnd.github+json',
      },
      timeoutMs: 7000,
    });
    if (!apiRes.ok) {
      throw new Error(`Update check returned HTTP ${apiRes.status}`);
    }
    const rel = await apiRes.json();
    const parsedVer = parseSemver(rel.tag_name);
    if (!parsedVer) throw new Error('Latest GitHub release tag is not valid semver.');
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const pick = (re) => {
      const a = assets.find((x) => re.test(x.name || ''));
      return a ? { file: a.name, url: a.browser_download_url, size: a.size } : null;
    };
    return {
      schemaVersion: 1,
      version: parsedVer.normalized,
      tag: rel.tag_name || `v${parsedVer.normalized}`,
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
  // Use lstatSync so broken symlinks are detected and replaced cleanly
  try {
    const lst = fs.lstatSync(dstDir);
    if (lst.isSymbolicLink()) {
      fs.unlinkSync(dstDir);
    } else {
      return;
    }
  } catch {
    // does not exist yet
  }
  try {
    // 'junction' works on Windows WITHOUT admin privileges, and behaves as directory symlink on macOS/Linux
    fs.symlinkSync(srcDir, dstDir, process.platform === 'win32' ? 'junction' : 'dir');
  } catch {
    // Fallback copy if filesystem disallows symlinks/junctions (e.g., exFAT)
    fs.cpSync(srcDir, dstDir, { recursive: true, dereference: true });
  }
}

async function downloadBufferWithProgress(url, expectedSize, onProgress) {
  const res = await fetchWithSafeRedirects(url, {
    headers: { 'User-Agent': `EVA-Telemetry-Studio/${currentAppVersion}` },
    timeoutMs: 90000,
  });
  if (!res.ok) {
    throw new Error(`Patch download failed (HTTP ${res.status})`);
  }

  const headerLen = Number(res.headers.get('content-length') || 0);
  const totalBytes = headerLen > 0 ? headerLen : Number(expectedSize || 0);
  if (totalBytes > MAX_PATCH_DOWNLOAD_BYTES) {
    try { await res.body?.cancel(); } catch { /* ignore */ }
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
export async function applyHotUpdate({ isRenderBusyFn = () => false } = {}) {
  if (isRenderBusyFn()) {
    const err = new Error('A video render is currently active or queued. Wait for it to finish before updating.');
    err.statusCode = 409;
    throw err;
  }
  if (!IS_PACKAGED || !SUPPORTS_RESTART) {
    const err = new Error('Hot-update requires the packaged desktop app launcher.');
    err.statusCode = 400;
    throw err;
  }
  // Synchronous concurrency lock BEFORE any await!
  if (applyLock || activeUpdateJob.state === 'ready') {
    const err = new Error('An update is already in progress or restarting.');
    err.statusCode = 409;
    throw err;
  }
  applyLock = true;
  activeUpdateJob = {
    state: 'checking',
    percent: 1,
    receivedBytes: 0,
    totalBytes: 0,
    targetVersion: null,
    error: null,
  };

  let stageDir = null;
  try {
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

    const parsedTarget = parseSemver(info.latestVersion);
    if (!parsedTarget) {
      throw new Error(`Invalid target version in manifest: ${info.latestVersion}`);
    }
    const targetVersion = parsedTarget.normalized;
    stageDir = assertSubPath(STAGING_DIR, path.join(STAGING_DIR, `v${targetVersion}-${Date.now()}`), 'staging');
    const finalDir = assertSubPath(RELEASES_DIR, path.join(RELEASES_DIR, `v${targetVersion}`), 'release');

    activeUpdateJob = {
      state: 'downloading',
      percent: 4,
      receivedBytes: 0,
      totalBytes: info.patch.size || 0,
      targetVersion,
      error: null,
    };

    // 1. Download patch ZIP (per-hop redirect & host validated)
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
    const expectedSha = String(info.patch.sha256 || '').toLowerCase();
    const actualBuf = Buffer.from(actualSha, 'hex');
    const expectedBuf = Buffer.from(expectedSha, 'hex');
    if (actualBuf.length !== 32 || expectedBuf.length !== 32 || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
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
    const stagedPkg = JSON.parse(fs.readFileSync(stagedPkgPath, 'utf8').replace(/^\uFEFF/, ''));
    const parsedStaged = parseSemver(stagedPkg?.version);
    if (!parsedStaged || parsedStaged.normalized !== targetVersion) {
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

    // Re-check render queue right before committing active.json & exiting!
    if (isRenderBusyFn()) {
      const err = new Error('A video render started while downloading the update. Try again after the render finishes.');
      err.statusCode = 409;
      throw err;
    }

    // 6. Atomically promote staged dir -> releases/v<targetVersion> and write active.json
    if (fs.existsSync(finalDir)) {
      safeRemoveReleaseDir(finalDir);
    }
    safeRenameSync(stageDir, finalDir);
    stageDir = null;

    writeJsonAtomic(ACTIVE_FILE, {
      version: targetVersion,
      dir: finalDir,
      bundledAppDir: BUNDLED_APP_DIR,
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
    if (stageDir) {
      try { safeRemoveReleaseDir(stageDir); } catch { /* ignore */ }
    }
    activeUpdateJob = {
      ...activeUpdateJob,
      state: 'error',
      error: err?.message || 'Update failed',
    };
    throw err;
  } finally {
    if (activeUpdateJob.state !== 'ready') {
      applyLock = false;
    }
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
