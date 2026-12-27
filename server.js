import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseTelemetryFile, recomputeLapsForPayload } from './lib/vbo-parser.js';
import { probeGoProVideo } from './lib/gopro-sync.js';
import { extractGoProTelemetry } from './lib/gopro-telemetry.js';
import { detectGoProChapters, stitchGoProChapters, cleanupStaleStitchTemps } from './lib/gopro-chapters.js';
import { probeHardwareEncodersAsync } from './lib/hw-encoders.js';
import { pickNativePath, canUseNativePicker, rememberPickerDir } from './lib/native-picker.js';
import { RenderQueue } from './lib/render-queue.js';
import { DEMO_PROJECT_ID, buildDemoSessionPayload } from './lib/demo-session.js';
import {
  APP_ROOT,
  BUNDLED_APP_DIR,
  IS_PACKAGED,
  IS_HOT_PATCHED,
  SUPPORTS_RESTART,
  RESTART_EXIT_CODE,
  BUNDLED_VERSION,
  RUNTIME_API_VERSION,
  DISABLE_PARENT_SCAN,
  DATA_DIR,
  EXPORTS_DIR,
  BUNDLED_THEMES_DIR,
  USER_THEMES_DIR,
  BUNDLED_FONTS_DIR,
  STITCHED_DIR,
  HISTORY_FILE,
  REGISTRY_FILE,
  HIDDEN_FILE,
  SF_OVERRIDES_FILE,
  STATE_FILE,
  ensureWritableDir,
} from './lib/runtime-paths.js';
import {
  checkForUpdates,
  getUpdateSnapshot,
  setSkippedVersion,
  applyHotUpdate,
  rollbackToBundled,
  confirmActiveHotUpdateHealthy,
  isUpdateApplying,
} from './lib/updater.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(APP_ROOT, '..');
const PUBLIC_DIR = path.join(APP_ROOT, 'public');
const SHARED_DIR = path.join(APP_ROOT, 'shared');
const DEMO_DIR = fs.existsSync(path.join(APP_ROOT, 'demo'))
  ? path.join(APP_ROOT, 'demo')
  : path.join(BUNDLED_APP_DIR, 'demo');
const DEMO_MP4_PATH = path.join(DEMO_DIR, 'nerv-tmp-demo.mp4');
const DEMO_VBO_PATH = path.join(DEMO_DIR, 'nerv-tmp-demo.vbo');
const SESSIONS_DIR = IS_PACKAGED ? path.join(DATA_DIR, 'sessions') : path.join(APP_ROOT, 'sessions');
const INSTANCE_TOKEN = process.env.EVA_INSTANCE_TOKEN || null;

ensureWritableDir(DATA_DIR);
ensureWritableDir(EXPORTS_DIR);
ensureWritableDir(USER_THEMES_DIR);

const REQUESTED_PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 4000;
let boundPort = REQUESTED_PORT;
let APP_VERSION = '1.3.1';
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
  if (pkg?.version) APP_VERSION = pkg.version;
} catch {
  // ignore
}
const MAX_PROJECT_CACHE = 8;
const projectCache = new Map();
let demoPayloadCache = null;

function loadSfOverrides() {
  if (!fs.existsSync(SF_OVERRIDES_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(SF_OVERRIDES_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveSfOverrides(map) {
  try {
    fs.writeFileSync(SF_OVERRIDES_FILE, JSON.stringify(map, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.warn('Failed to save S/F overrides:', err.message);
  }
}
let projectsListCache = null;
let projectsListCacheTs = 0;
const PROJECTS_TTL_MS = 5000;

function invalidateProjectsCache() {
  projectsListCache = null;
  projectsListCacheTs = 0;
}

const THEME_ORDER = [
  'eva00-kai',
  'eva01-awakened',
  'eva02-beast',
  'eva08-mari',
  'nerv-tactical',
  'seele-monolith',
  'wille-wunder',
  'n-performance',
  'jdm-90s-vfd',
  'track-clean',
];

function loadThemesFromDisk() {
  const byId = new Map();
  const dirs = BUNDLED_THEMES_DIR === USER_THEMES_DIR
    ? [BUNDLED_THEMES_DIR]
    : [BUNDLED_THEMES_DIR, USER_THEMES_DIR];

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => f.endsWith('.theme.json'));
    } catch {
      continue;
    }
    for (const file of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        if (parsed && parsed.id && parsed.name) {
          byId.set(parsed.id, parsed);
        }
      } catch (err) {
        console.warn(`Skipping invalid theme file ${file}:`, err.message);
      }
    }
  }

  const themes = [...byId.values()];
  themes.sort((a, b) => {
    const ia = THEME_ORDER.indexOf(a.id);
    const ib = THEME_ORDER.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.id.localeCompare(b.id);
  });
  return themes;
}

function getThemeById(id) {
  const themes = loadThemesFromDisk();
  return themes.find((t) => t.id === id) || themes[0] || null;
}

function readSessionRegistryRaw() {
  if (!fs.existsSync(REGISTRY_FILE)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'));
    return Array.isArray(raw) ? raw.filter((item) => item && item.mp4Path) : [];
  } catch {
    return [];
  }
}

function loadSessionRegistry() {
  return readSessionRegistryRaw().filter(
    (item) => fs.existsSync(item.mp4Path) && (!item.vboPath || fs.existsSync(item.vboPath))
  );
}

function saveSessionRegistry(entries) {
  try {
    fs.writeFileSync(REGISTRY_FILE, JSON.stringify(entries, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.warn('Failed to save session registry:', err.message);
  }
}

function loadHiddenSessions() {
  if (!fs.existsSync(HIDDEN_FILE)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(HIDDEN_FILE, 'utf8'));
    return Array.isArray(raw) ? raw.filter((k) => typeof k === 'string' && k.length > 0) : [];
  } catch {
    return [];
  }
}

function saveHiddenSessions(keys) {
  try {
    const uniq = [...new Set(keys)];
    fs.writeFileSync(HIDDEN_FILE, JSON.stringify(uniq, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.warn('Failed to save hidden sessions:', err.message);
  }
}

function sessionKeyFor(mp4Path, vboPath) {
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === 'win32' || process.platform === 'darwin' ? r.toLowerCase() : r;
  };
  const m = mp4Path ? norm(mp4Path) : '';
  const v = vboPath ? norm(vboPath) : 'gopro-gpmf';
  return `${m}|${v}`;
}

function detectSourceKind(vboPath, isDemo = false) {
  if (isDemo) return 'demo';
  if (!vboPath) return 'gpmf';
  const ext = path.extname(vboPath).toLowerCase();
  if (ext === '.gpx') return 'gpx';
  if (ext === '.csv') return 'csv';
  return 'vbo';
}

// Cross-platform native file/folder picker (macOS AppleScript, Windows PowerShell STA, Linux zenity/kdialog)
function pickOsPath(kind) {
  return pickNativePath(kind, STATE_FILE);
}

function discoverProjects(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && projectsListCache && now - projectsListCacheTs < PROJECTS_TTL_MS) {
    return projectsListCache;
  }
  const projects = [];
  const seen = new Set();
  const usedIds = new Set();
  const hiddenSet = new Set(loadHiddenSessions());
  const skipDirs = new Set(['node_modules', '.git', 'eva-telemetry-studio', 'exports', 'themes', 'public', 'shared', 'demo']);

  // 1. User-imported local sessions from .sessions-registry.json (shown first!)
  for (const item of loadSessionRegistry()) {
    const mp4Resolved = path.resolve(item.mp4Path);
    const vboResolved = item.vboPath ? path.resolve(item.vboPath) : null;
    const key = sessionKeyFor(mp4Resolved, vboResolved);
    if (seen.has(key)) continue;
    seen.add(key);
    usedIds.add(item.id);
    projects.push({
      id: item.id,
      label: item.label || path.basename(path.dirname(mp4Resolved)),
      mp4Path: mp4Resolved,
      vboPath: vboResolved,
      mp4Name: path.basename(mp4Resolved),
      vboName: vboResolved ? path.basename(vboResolved) : 'GoPro GPMF (GPS+IMU)',
      sourceKind: detectSourceKind(vboResolved, false),
      imported: true,
      goproStandalone: !vboResolved,
    });
  }

  function walk(rootBase, dir, depth = 0) {
    if (depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const mp4s = [];
    const vbos = [];
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!skipDirs.has(ent.name)) walk(rootBase, full, depth + 1);
      } else if (ent.isFile()) {
        if (/\.(mp4|mov)$/i.test(ent.name)) mp4s.push(full);
        else if (/\.(vbo|csv|gpx)$/i.test(ent.name)) vbos.push(full);
      }
    }
    if (mp4s.length && vbos.length) {
      mp4s.sort((a, b) => a.localeCompare(b));
      vbos.sort((a, b) => a.localeCompare(b));
      const key = sessionKeyFor(mp4s[0], vbos[0]);
      if (seen.has(key) || hiddenSet.has(key)) return;
      seen.add(key);
      const rel = path.relative(rootBase, dir) || path.basename(dir);
      const baseId = rel.replace(/[^a-zA-Z0-9_-]/g, '_') || 'session';
      let id = baseId;
      let suffix = 2;
      while (usedIds.has(id)) {
        id = `${baseId}_${suffix++}`;
      }
      usedIds.add(id);
      projects.push({
        id,
        label: rel,
        mp4Path: path.resolve(mp4s[0]),
        vboPath: path.resolve(vbos[0]),
        mp4Name: path.basename(mp4s[0]),
        vboName: path.basename(vbos[0]),
        sourceKind: detectSourceKind(vbos[0], false),
        imported: false,
      });
    }
  }

  if (fs.existsSync(SESSIONS_DIR)) walk(SESSIONS_DIR, SESSIONS_DIR, 0);
  if (!DISABLE_PARENT_SCAN) {
    walk(WORKSPACE_ROOT, WORKSPACE_ROOT, 0);
  }

  // Always include built-in Demo: real 3D NERV Simulator MP4 + anonymized 2-lap TMP VBO when present,
  // or zero-asset synthetic 2D fallback otherwise.
  const hasRealDemo = fs.existsSync(DEMO_MP4_PATH) && fs.existsSync(DEMO_VBO_PATH);
  if (hasRealDemo) {
    projects.push({
      id: DEMO_PROJECT_ID,
      label: 'DEMO // NERV SIMULATOR · TMP CAYUGA',
      mp4Path: DEMO_MP4_PATH,
      vboPath: DEMO_VBO_PATH,
      mp4Name: path.basename(DEMO_MP4_PATH),
      vboName: path.basename(DEMO_VBO_PATH),
      sourceKind: 'demo',
      imported: false,
      isDemo: true,
      hasVideo: true,
    });
  } else {
    projects.push({
      id: DEMO_PROJECT_ID,
      label: 'DEMO // TOKYO-3 TEST CIRCUIT',
      mp4Path: null,
      vboPath: null,
      mp4Name: 'Built-in Synthetic Demo',
      vboName: '20Hz Simulated',
      sourceKind: 'demo',
      imported: false,
      isDemo: true,
      hasVideo: false,
    });
  }

  projectsListCache = projects;
  projectsListCacheTs = Date.now();
  return projects;
}

function getProjectData(projectId) {
  const projects = discoverProjects();
  const proj = projectId ? projects.find((p) => p.id === projectId) : projects[0];
  if (!proj) return null;

  if ((proj.isDemo || proj.id === DEMO_PROJECT_ID) && !proj.hasVideo) {
    if (!demoPayloadCache) demoPayloadCache = buildDemoSessionPayload();
    return { project: demoPayloadCache.project, data: demoPayloadCache };
  }

  const cacheKey = `${proj.mp4Path}|${proj.vboPath || 'gopro-gpmf'}`;
  if (projectCache.has(cacheKey)) {
    const cached = projectCache.get(cacheKey);
    // Refresh LRU order
    projectCache.delete(cacheKey);
    projectCache.set(cacheKey, cached);
    return { project: proj, data: cached };
  }

  const video = probeGoProVideo(proj.mp4Path);
  const overrides = loadSfOverrides();
  const customSf = overrides[cacheKey] || null;
  let vbo;
  if (proj.vboPath) {
    vbo = parseTelemetryFile(proj.vboPath, { customSf });
  } else {
    const gp = extractGoProTelemetry(proj.mp4Path, video, { customSf });
    vbo = gp.payload;
    video.videoStartUtcSec = gp.videoStartUtcSec;
    video.syncMethod = gp.syncMethod;
  }
  if (proj.isDemo && proj.hasVideo) {
    // 3D Blender NERV Simulator Demo is rendered frame-locked to vbo.meta.startUtcSec (t=0)
    video.videoStartUtcSec = vbo.meta.startUtcSec;
    video.syncMethod = 'demo-exact';
  }
  const payload = {
    project: proj,
    video,
    ...vbo,
  };
  if (projectCache.size >= MAX_PROJECT_CACHE) {
    const oldestKey = projectCache.keys().next().value;
    if (oldestKey !== undefined) projectCache.delete(oldestKey);
  }
  projectCache.set(cacheKey, payload);
  return { project: proj, data: payload };
}

function readStudioState() {
  if (!fs.existsSync(STATE_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStudioState(patch) {
  const next = { ...readStudioState(), ...patch };
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

function probeDirectoryWritable(dirPath) {
  const probe = path.join(dirPath, `.eva-write-probe-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  fs.writeFileSync(probe, '');
  fs.unlinkSync(probe);
}

function loadSavedExportsDir() {
  const st = readStudioState();
  if (typeof st.customExportsDir === 'string' && st.customExportsDir.trim()) {
    const resolved = path.resolve(st.customExportsDir.trim());
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        probeDirectoryWritable(resolved);
        return resolved;
      }
    } catch {
      // Fall back cleanly if drive disconnected or NTFS ACLs deny write
    }
  }
  return EXPORTS_DIR;
}

let activeExportsDir = loadSavedExportsDir();

function getExportsDirPayload() {
  return {
    exportsDir: activeExportsDir,
    defaultExportsDir: EXPORTS_DIR,
    isCustom: path.resolve(activeExportsDir) !== path.resolve(EXPORTS_DIR),
  };
}

function setCustomExportsDir(rawPath) {
  if (rawPath === null || rawPath === undefined || String(rawPath).trim() === '') {
    ensureWritableDir(EXPORTS_DIR);
    writeStudioState({ customExportsDir: null });
    activeExportsDir = EXPORTS_DIR;
    renderQueue.setExportsDir(EXPORTS_DIR);
    return getExportsDirPayload();
  }
  const normalized = normalizeUserPath(String(rawPath), { requireAbsolute: true });
  if (!normalized) {
    throw new Error('Invalid export directory path.');
  }
  const resolved = path.resolve(normalized);
  if (fs.existsSync(resolved)) {
    if (!fs.statSync(resolved).isDirectory()) {
      throw new Error('Selected export path is a file, not a folder.');
    }
  } else {
    fs.mkdirSync(resolved, { recursive: true });
  }
  // Real write-and-unlink probe works reliably on Windows NTFS ACLs (unlike fs.accessSync W_OK)
  probeDirectoryWritable(resolved);
  const isDefault = path.resolve(resolved) === path.resolve(EXPORTS_DIR);
  writeStudioState({ customExportsDir: isDefault ? null : resolved });
  activeExportsDir = resolved;
  renderQueue.setExportsDir(resolved);
  return getExportsDirPayload();
}

// Independent Multi-Threaded Background Render Queue
const renderQueue = new RenderQueue({
  exportsDir: activeExportsDir,
  historyFile: HISTORY_FILE,
  getProjectData,
  getThemeById,
});

// Connected Server-Sent Events (SSE) clients for real-time queue progress
const sseClients = new Set();

renderQueue.on('update', (payload) => {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

/**
 * Cross-platform safe containment check (works reliably with Windows case-insensitive drive letters,
 * allows filenames starting with `..` like `..mp4`, and blocks symlink escapes).
 */
function isPathInside(baseDir, targetPath) {
  let resolvedBase = path.resolve(baseDir);
  let resolvedTarget = path.resolve(targetPath);
  try {
    if (fs.existsSync(resolvedBase)) resolvedBase = fs.realpathSync(resolvedBase);
    if (fs.existsSync(resolvedTarget)) resolvedTarget = fs.realpathSync(resolvedTarget);
  } catch {
    return false;
  }
  const rel = path.relative(resolvedBase, resolvedTarget);
  return Boolean(rel) && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

/**
 * Clean pasted local file paths (strips Windows "Copy as path" quotes and local file:// prefixes;
 * rejects remote UNC / SMB paths for security).
 */
function normalizeUserPath(input, { requireAbsolute = false } = {}) {
  let s = String(input || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  if (/^file:\/\//i.test(s)) {
    let parsed;
    try {
      parsed = new URL(s);
    } catch {
      throw new Error('Malformed file:// path.');
    }
    if (parsed.hostname && parsed.hostname.toLowerCase() !== 'localhost') {
      throw new Error('Remote file:// network paths are not allowed.');
    }
    s = fileURLToPath(parsed);
  }
  if (/^(\\\\|\/\/)/.test(s)) {
    throw new Error('Network UNC paths are not allowed. Please use a local drive path.');
  }
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) {
    const home = process.env.HOME || process.env.USERPROFILE || '';
    if (home) s = path.join(home, s.slice(1));
  }
  if (!s) return '';
  if (requireAbsolute && !path.isAbsolute(s)) {
    throw new Error('Please provide a full absolute folder path.');
  }
  return path.resolve(s);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, limitBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limitBytes) {
        settled = true;
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function isAllowedLocalHostAndOrigin(req) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return false;
  if (boundPort > 0) {
    const hostPort = host.includes(':') ? host.split(':')[1] : '80';
    if (hostPort !== String(boundPort)) return false;
  }
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const origin = req.headers.origin;
  if (origin) {
    try {
      const u = new URL(origin);
      const h = u.hostname.toLowerCase();
      if (u.protocol !== 'http:' || (h !== '127.0.0.1' && h !== 'localhost')) return false;
      if (boundPort > 0 && u.port !== String(boundPort)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function isAllowedLocalMutation(req) {
  if (!isAllowedLocalHostAndOrigin(req)) return false;
  if (req.method === 'POST') {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    const hasLauncherToken = Boolean(req.headers['x-eva-token']);
    // Require JSON content-type (forces CORS preflight, blocking cross-port no-cors CSRF) or launcher token
    if (!ct.includes('application/json') && !hasLauncherToken) return false;
  }
  return true;
}

function pipeFileStream(res, filePath, opts = undefined) {
  const stream = fs.createReadStream(filePath, opts);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(404);
      res.end('File read error');
    } else {
      res.destroy();
    }
  });
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.pipe(res);
}

function streamVideoWithRange(req, res, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404);
    return res.end('Video file missing on disk');
  }
  const total = stat.size;
  if (total <= 0) {
    res.writeHead(416, { 'Content-Range': 'bytes */0' });
    return res.end();
  }
  const contentType = /\.mov$/i.test(filePath) ? 'video/quicktime' : 'video/mp4';
  const range = req.headers.range;

  if (range) {
    const match = range.match(/^bytes=(\d+)-(\d*)$/);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      return res.end();
    }
    const start = parseInt(match[1], 10);
    const reqEnd = match[2] ? parseInt(match[2], 10) : Math.min(start + 8 * 1024 * 1024 - 1, total - 1);
    const end = Math.min(reqEnd, total - 1);
    if (start >= total || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      return res.end();
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    return pipeFileStream(res, filePath, { start, end });
  } else {
    res.writeHead(200, {
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
    });
    return pipeFileStream(res, filePath);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || `127.0.0.1:${boundPort}`}`);
    } catch {
      return sendJson(res, 400, { error: 'Malformed request URL or Host header.' });
    }

    // Protect ALL /api/* routes (including GET & SSE) against DNS rebinding and cross-origin access
    if (url.pathname.startsWith('/api/') && !isAllowedLocalHostAndOrigin(req)) {
      return sendJson(res, 403, { error: 'Forbidden non-local Host or cross-origin API request.' });
    }

    if ((req.method === 'POST' || req.method === 'DELETE') && !isAllowedLocalMutation(req)) {
      return sendJson(res, 403, { error: 'Forbidden cross-origin or non-JSON mutation request.' });
    }

    // API: Projects & Telemetry
    if (url.pathname === '/api/projects' && req.method === 'GET') {
      const hwEncoders = await probeHardwareEncodersAsync();
      return sendJson(res, 200, {
        projects: discoverProjects(url.searchParams.get('refresh') === '1'),
        hiddenCount: loadHiddenSessions().length,
        platform: process.platform,
        nativePicker: canUseNativePicker(),
        hwEncoders,
        encoderLabel: hwEncoders.defaultLabel,
        ...getExportsDirPayload(),
      });
    }

    // API: Export Destination Settings
    if (url.pathname === '/api/settings/exports-dir' && req.method === 'GET') {
      return sendJson(res, 200, getExportsDirPayload());
    }

    if (url.pathname === '/api/settings/exports-dir' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const target = body?.reset ? null : body?.path;
        return sendJson(res, 200, { ok: true, ...setCustomExportsDir(target) });
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Cannot use selected export folder.' });
      }
    }

    if (url.pathname === '/api/settings/exports-dir/pick' && req.method === 'POST') {
      try {
        const selected = await pickNativePath('folder', STATE_FILE, {
          initialDir: activeExportsDir,
          prompt: 'Select Export Folder',
          remember: false,
        });
        if (!selected) return sendJson(res, 200, { cancelled: true, ...getExportsDirPayload() });
        return sendJson(res, 200, { cancelled: false, ok: true, ...setCustomExportsDir(selected) });
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Failed to pick export folder.' });
      }
    }

    if (url.pathname === '/api/settings/exports-dir/open' && req.method === 'POST') {
      try {
        if (!fs.existsSync(activeExportsDir)) {
          fs.mkdirSync(activeExportsDir, { recursive: true });
        }
        if (!fs.statSync(activeExportsDir).isDirectory()) {
          return sendJson(res, 400, { error: 'Export folder is no longer available.' });
        }
        let cmd;
        let args;
        let execOpts = undefined;
        if (process.platform === 'darwin') {
          cmd = 'open';
          args = [activeExportsDir];
        } else if (process.platform === 'win32') {
          cmd = 'explorer.exe';
          args = [activeExportsDir];
        } else {
          cmd = 'xdg-open';
          args = [activeExportsDir];
        }
        const openErr = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve(null), 1800);
          execFile(cmd, args, execOpts, (err) => {
            clearTimeout(timer);
            // Windows explorer.exe often exits with code 1 even on success; ignore exit-code-1 on win32
            if (err && !(process.platform === 'win32' && err.code === 1)) {
              return resolve(err);
            }
            resolve(null);
          });
        });
        if (openErr) {
          return sendJson(res, 500, { error: openErr.message || 'Failed to open export folder.' });
        }
        return sendJson(res, 200, { ok: true, ...getExportsDirPayload() });
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Cannot open export folder.' });
      }
    }

    if (url.pathname === '/api/projects/restore-hidden' && req.method === 'POST') {
      saveHiddenSessions([]);
      invalidateProjectsCache();
      return sendJson(res, 200, {
        ok: true,
        projects: discoverProjects(true),
        hiddenCount: 0,
      });
    }

    if (url.pathname === '/api/projects/inspect' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = { video: null, telemetry: null };

        if (body.mp4Path && String(body.mp4Path).trim()) {
          try {
            const mp4Path = normalizeUserPath(body.mp4Path);
            if (!/\.(mp4|mov)$/i.test(mp4Path)) {
              result.video = { ok: false, reason: 'invalid_ext' };
            } else if (!fs.existsSync(mp4Path) || !fs.statSync(mp4Path).isFile()) {
              result.video = { ok: false, reason: 'not_found' };
            } else {
              const info = probeGoProVideo(mp4Path);
              const dir = path.dirname(mp4Path);
              let siblingTelemetry = null;
              try {
                const sibs = fs
                  .readdirSync(dir)
                  .filter((f) => !f.startsWith('.') && /\.(vbo|csv|gpx)$/i.test(f))
                  .sort((a, b) => a.localeCompare(b));
                if (sibs.length) {
                  siblingTelemetry = {
                    path: path.join(dir, sibs[0]),
                    name: sibs[0],
                    kind: detectSourceKind(sibs[0], false),
                  };
                }
              } catch {
                // ignore directory scan error
              }
              const chaptersInfo = detectGoProChapters(mp4Path);
              result.video = {
                ok: true,
                path: mp4Path,
                name: path.basename(mp4Path),
                suggestedLabel: path.basename(dir) || path.parse(mp4Path).name,
                width: info.width,
                height: info.height,
                fps: info.fps,
                durationSec: info.durationSec,
                hasGpmd: info.hasGpmd,
                syncMethod: info.syncMethod,
                siblingTelemetry,
                chapters: chaptersInfo
                  ? {
                      count: chaptersInfo.count,
                      totalBytes: chaptersInfo.totalBytes,
                      names: chaptersInfo.chapters.map((c) => c.name),
                    }
                  : null,
              };
            }
          } catch (err) {
            result.video = { ok: false, reason: 'error', error: err.message };
          }
        }

        if (body.vboPath && String(body.vboPath).trim()) {
          try {
            const vboPath = normalizeUserPath(body.vboPath);
            if (!/\.(vbo|csv|gpx)$/i.test(vboPath)) {
              result.telemetry = { ok: false, reason: 'invalid_ext' };
            } else if (!fs.existsSync(vboPath) || !fs.statSync(vboPath).isFile()) {
              result.telemetry = { ok: false, reason: 'not_found' };
            } else {
              const stat = fs.statSync(vboPath);
              result.telemetry = {
                ok: true,
                path: vboPath,
                name: path.basename(vboPath),
                kind: detectSourceKind(vboPath, false),
                sizeBytes: stat.size,
              };
            }
          } catch (err) {
            result.telemetry = { ok: false, reason: 'error', error: err.message };
          }
        }

        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (url.pathname === '/api/projects/set-sf' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (typeof body.projectId !== 'string' || !body.projectId.trim()) {
          return sendJson(res, 400, { error: 'Missing required projectId.' });
        }
        const loaded = getProjectData(body.projectId.trim());
        if (!loaded) return sendJson(res, 404, { error: 'Project not found' });
        if (loaded.project.isDemo && !loaded.project.hasVideo) {
          return sendJson(res, 400, { error: 'Built-in synthetic demo uses a fixed test circuit.' });
        }
        const cacheKey = `${loaded.project.mp4Path}|${loaded.project.vboPath || 'gopro-gpmf'}`;
        const overrides = loadSfOverrides();
        let customSf = null;
        if (body.reset) {
          delete overrides[cacheKey];
        } else {
          if (typeof body.lat !== 'number' || typeof body.lon !== 'number') {
            return sendJson(res, 400, { error: 'lat and lon must be finite numbers.' });
          }
          const lat = body.lat;
          const lon = body.lon;
          const headingDeg = typeof body.headingDeg === 'number' ? body.headingDeg : 0;
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
            return sendJson(res, 400, { error: 'Invalid lat/lon bounds for Start/Finish gate.' });
          }
          customSf = { lat, lon, headingDeg: Number.isFinite(headingDeg) ? headingDeg : 0 };
          overrides[cacheKey] = customSf;
        }
        saveSfOverrides(overrides);
        recomputeLapsForPayload(loaded.data, customSf);
        return sendJson(res, 200, loaded.data);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (url.pathname === '/api/projects/pick' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const kind = body.kind === 'folder' ? 'folder' : body.kind === 'video' ? 'video' : 'telemetry';
        const selected = await pickOsPath(kind);
        if (!selected) return sendJson(res, 200, { cancelled: true });

        if (kind === 'folder') {
          const entries = fs
            .readdirSync(selected, { withFileTypes: true })
            .filter((e) => !e.name.startsWith('.') && e.isFile())
            .map((e) => e.name)
            .sort((a, b) => a.localeCompare(b));
          const mp4 = entries.find((f) => /\.(mp4|mov)$/i.test(f));
          const vbo = entries.find((f) => /\.(vbo|csv|gpx)$/i.test(f));
          return sendJson(res, 200, {
            cancelled: false,
            folderPath: selected,
            mp4Path: mp4 ? path.join(selected, mp4) : '',
            vboPath: vbo ? path.join(selected, vbo) : '',
            label: path.basename(selected),
          });
        }
        return sendJson(res, 200, { cancelled: false, path: selected });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (url.pathname === '/api/projects/register' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        let mp4Path = normalizeUserPath(body.mp4Path);
        let vboPath = normalizeUserPath(body.vboPath);
        const folderPath = normalizeUserPath(body.folderPath);

        if (folderPath && (!mp4Path || !vboPath)) {
          if (!fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) {
            return sendJson(res, 400, { error: `Folder not found: ${folderPath}` });
          }
          const entries = fs.readdirSync(folderPath).filter((f) => !f.startsWith('.')).sort((a, b) => a.localeCompare(b));
          if (!mp4Path) {
            const m = entries.find((f) => /\.(mp4|mov)$/i.test(f));
            if (m) mp4Path = path.join(folderPath, m);
          }
          if (!vboPath) {
            const v = entries.find((f) => /\.(vbo|csv|gpx)$/i.test(f));
            if (v) vboPath = path.join(folderPath, v);
          }
        }

        if (
          !mp4Path ||
          !/\.(mp4|mov)$/i.test(mp4Path) ||
          !fs.existsSync(mp4Path) ||
          !fs.statSync(mp4Path).isFile()
        ) {
          return sendJson(res, 400, { error: 'Please provide a valid local video file path (.MP4 / .MOV).' });
        }

        const origMp4Path = mp4Path;

        if (vboPath) {
          if (
            !/\.(vbo|csv|gpx)$/i.test(vboPath) ||
            !fs.existsSync(vboPath) ||
            !fs.statSync(vboPath).isFile()
          ) {
            return sendJson(res, 400, {
              error: 'Please provide a valid local telemetry file (.vbo / .csv / .gpx), or leave blank for GoPro GPMF built-in GPS+IMU.',
            });
          }
        } else {
          const video = probeGoProVideo(mp4Path);
          if (!video.hasGpmd) {
            return sendJson(res, 400, {
              error: 'No embedded GoPro GPMF telemetry found in this video. Please provide a .vbo / .csv / .gpx telemetry file.',
            });
          }
          vboPath = null;
        }

        // Optional lossless GoPro multi-chapter auto-stitch (GX01 + GX02 + ...) — async so event loop never blocks!
        let stitchedChaptersCount = 0;
        if (body.stitchChapters) {
          const chInfo = detectGoProChapters(origMp4Path);
          if (chInfo && chInfo.count >= 2) {
            mp4Path = await stitchGoProChapters(
              chInfo.chapters.map((c) => c.path),
              STITCHED_DIR,
              { requireGpmd: !vboPath }
            );
            stitchedChaptersCount = chInfo.count;
          }
        }

        rememberPickerDir(STATE_FILE, origMp4Path);

        const defaultBaseLabel = path.basename(path.dirname(origMp4Path)) || path.basename(origMp4Path);
        const chapterSuffix = stitchedChaptersCount >= 2 ? ` (${stitchedChaptersCount}ch)` : '';
        const label = (
          body.label ||
          (vboPath ? `${defaultBaseLabel}${chapterSuffix}` : `${path.parse(origMp4Path).name}${chapterSuffix} (GoPro GPMF)`)
        ).trim();
        const id = `imp_${crypto.randomUUID().slice(0, 8)}`;
        const key = sessionKeyFor(mp4Path, vboPath);
        // Unhide if the user is intentionally re-importing a previously hidden session
        const hidden = loadHiddenSessions().filter((k) => k !== key);
        saveHiddenSessions(hidden);
        // Preserve unplugged external-drive sessions when updating registry
        const reg = readSessionRegistryRaw().filter(
          (x) => sessionKeyFor(x.mp4Path, x.vboPath || null) !== key
        );
        const entry = { id, label, mp4Path, vboPath };
        reg.unshift(entry);
        saveSessionRegistry(reg);
        invalidateProjectsCache();

        return sendJson(res, 201, {
          project: entry,
          projects: discoverProjects(true),
          hiddenCount: hidden.length,
        });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    const projDelMatch = url.pathname.match(/^\/api\/projects\/([a-zA-Z0-9_-]+)$/);
    if (projDelMatch && req.method === 'DELETE') {
      const targetId = projDelMatch[1];
      if (targetId === DEMO_PROJECT_ID) {
        return sendJson(res, 400, { error: 'Built-in Demo session cannot be deleted.' });
      }
      const currentList = discoverProjects(true);
      const targetProj = currentList.find((p) => p.id === targetId);
      const reg = readSessionRegistryRaw();
      const removedReg = reg.find((x) => x.id === targetId);
      let changed = false;

      if (removedReg) {
        const nextReg = reg.filter((x) => x.id !== targetId);
        saveSessionRegistry(nextReg);
        const k = sessionKeyFor(removedReg.mp4Path, removedReg.vboPath || null);
        projectCache.delete(k);
        // Also hide matching auto-discovered workspace pair so it doesn't pop back after deletion
        const hidden = loadHiddenSessions();
        if (!hidden.includes(k)) {
          hidden.push(k);
          saveHiddenSessions(hidden);
        }
        changed = true;
      } else if (targetProj && !targetProj.isDemo) {
        const k = sessionKeyFor(targetProj.mp4Path, targetProj.vboPath || null);
        projectCache.delete(k);
        const hidden = loadHiddenSessions();
        if (!hidden.includes(k)) {
          hidden.push(k);
          saveHiddenSessions(hidden);
        }
        changed = true;
      }

      invalidateProjectsCache();
      return sendJson(res, 200, {
        ok: changed,
        projects: discoverProjects(true),
        hiddenCount: loadHiddenSessions().length,
      });
    }

    if (url.pathname === '/api/telemetry' && req.method === 'GET') {
      const id = url.searchParams.get('project') || '';
      const loaded = getProjectData(id);
      if (!loaded) return sendJson(res, 404, { error: 'No MP4 + VBO project found in workspace' });
      return sendJson(res, 200, loaded.data);
    }

    if (url.pathname === '/api/video' && req.method === 'GET') {
      const id = url.searchParams.get('project') || '';
      const loaded = getProjectData(id);
      if (!loaded || !loaded.project.mp4Path) {
        res.writeHead(404);
        return res.end('Video not found');
      }
      return streamVideoWithRange(req, res, loaded.project.mp4Path);
    }

    // API: Health & Launcher Handshake
    if (url.pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        app: 'eva-telemetry-studio',
        version: APP_VERSION,
        bundledVersion: BUNDLED_VERSION || APP_VERSION,
        hotPatched: IS_HOT_PATCHED,
        runtimeApi: RUNTIME_API_VERSION,
        supportsRestart: SUPPORTS_RESTART,
        port: boundPort,
        token: INSTANCE_TOKEN,
        packaged: IS_PACKAGED,
        exportsDir: activeExportsDir,
        dataDir: DATA_DIR,
        activeClients: sseClients.size,
      });
    }

    // API: Application-Layer Hot-Updater & Version Check
    if (url.pathname === '/api/update/status' && req.method === 'GET') {
      return sendJson(res, 200, getUpdateSnapshot());
    }

    if (url.pathname === '/api/update/check' && req.method === 'POST') {
      let force = false;
      try {
        const body = await readJsonBody(req);
        force = Boolean(body?.force);
      } catch {
        // empty body ok
      }
      const info = await checkForUpdates({ force });
      return sendJson(res, 200, info);
    }

    if (url.pathname === '/api/update/skip' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const info = setSkippedVersion(body?.version || null);
      return sendJson(res, 200, info);
    }

    if (url.pathname === '/api/update/apply' && req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Invalid JSON body.' });
      }
      const autoRestart = body?.autoRestart !== false;
      const isRenderBusyFn = () =>
        Boolean(renderQueue.activeCancelFn) ||
        renderQueue.jobs.some((j) => j.status === 'rendering' || j.status === 'queued');
      try {
        const result = await applyHotUpdate({ isRenderBusyFn });
        sendJson(res, 200, { ...result, restarting: autoRestart });
        if (autoRestart) {
          setTimeout(() => gracefulShutdown(RESTART_EXIT_CODE), 200);
        }
        return;
      } catch (err) {
        return sendJson(res, err?.statusCode || 500, {
          error: err?.message || 'Hot-update failed.',
          status: getUpdateSnapshot(),
        });
      }
    }

    if (url.pathname === '/api/update/rollback' && req.method === 'POST') {
      const busy =
        Boolean(renderQueue.activeCancelFn) ||
        renderQueue.jobs.some((j) => j.status === 'rendering' || j.status === 'queued');
      if (busy) {
        return sendJson(res, 409, { error: 'A video render is currently active or queued. Wait for it to finish before rolling back.' });
      }
      try {
        const result = rollbackToBundled();
        sendJson(res, 200, result);
        setTimeout(() => gracefulShutdown(RESTART_EXIT_CODE), 200);
        return;
      } catch (err) {
        return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Rollback failed.' });
      }
    }

    // API: Clean Shutdown (for Windows/macOS native desktop launchers)
    if (url.pathname === '/api/shutdown' && req.method === 'POST') {
      const reqToken = req.headers['x-eva-token'] || null;
      if (INSTANCE_TOKEN && reqToken !== INSTANCE_TOKEN) {
        return sendJson(res, 403, { error: 'Invalid shutdown token.' });
      }
      sendJson(res, 200, { ok: true, shuttingDown: true });
      setImmediate(() => gracefulShutdown());
      return;
    }

    // API: Pluggable Themes
    if (url.pathname === '/api/themes' && req.method === 'GET') {
      return sendJson(res, 200, { themes: loadThemesFromDisk() });
    }

    if (url.pathname === '/api/themes/import' && req.method === 'POST') {
      try {
        const theme = await readJsonBody(req);
        if (!theme || typeof theme.id !== 'string' || typeof theme.name !== 'string') {
          return sendJson(res, 400, { error: 'Theme JSON must include string "id" and "name".' });
        }
        const safeId = theme.id.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
        if (!safeId) return sendJson(res, 400, { error: 'Invalid theme id.' });
        theme.id = safeId;
        fs.mkdirSync(USER_THEMES_DIR, { recursive: true });
        fs.writeFileSync(path.join(USER_THEMES_DIR, `${safeId}.theme.json`), JSON.stringify(theme, null, 2) + '\n', 'utf8');
        return sendJson(res, 200, { saved: true, theme, themes: loadThemesFromDisk() });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    // API: Background Render Queue + SSE
    if (url.pathname === '/api/jobs' && req.method === 'GET') {
      return sendJson(res, 200, { jobs: renderQueue.listJobs(), workerCount: renderQueue.workerCount });
    }

    if (url.pathname === '/api/jobs' && req.method === 'POST') {
      if (isUpdateApplying()) {
        return sendJson(res, 409, { error: 'An update is currently being applied. Please wait a few seconds for Studio to restart.' });
      }
      try {
        const body = await readJsonBody(req);
        // Never allow HTTP clients to bypass overwrite protection
        const safeSpec = body && typeof body === 'object' ? { ...body, overwrite: false } : {};
        const job = renderQueue.enqueue(safeSpec);
        return sendJson(res, 201, { job, jobs: renderQueue.listJobs() });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (url.pathname === '/api/jobs/clear' && req.method === 'POST') {
      renderQueue.clearFinished();
      return sendJson(res, 200, { jobs: renderQueue.listJobs() });
    }

    if (url.pathname === '/api/jobs/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify({ type: 'queue_snapshot', jobs: renderQueue.listJobs() })}\n\n`);
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepAlive);
          sseClients.delete(res);
        }
      }, 15000);
      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
      return;
    }

    const jobRetryMatch = url.pathname.match(/^\/api\/jobs\/([a-zA-Z0-9_-]+)\/retry$/);
    if (jobRetryMatch && req.method === 'POST') {
      try {
        const job = renderQueue.retryJob(jobRetryMatch[1]);
        return sendJson(res, 201, { job, jobs: renderQueue.listJobs() });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    const jobMatch = url.pathname.match(/^\/api\/jobs\/([a-zA-Z0-9_-]+)$/);
    if (jobMatch && req.method === 'DELETE') {
      const ok = renderQueue.cancelOrRemove(jobMatch[1]);
      return sendJson(res, ok ? 200 : 404, { ok, jobs: renderQueue.listJobs() });
    }

    // Stream a finished exported video directly in browser (sandboxed to recorded job or active/default exports dir)
    const expMatch = url.pathname.match(/^\/api\/exports\/([^/]+)$/);
    if (expMatch && req.method === 'GET') {
      let decoded;
      try {
        decoded = decodeURIComponent(expMatch[1]);
      } catch {
        res.writeHead(400);
        return res.end('Invalid export filename encoding');
      }
      const safeFile = path.basename(decoded);
      const allowedDirs = [activeExportsDir, EXPORTS_DIR];
      let fullPath = null;
      if (safeFile && /\.(mp4|mov)$/i.test(safeFile)) {
        for (const dir of allowedDirs) {
          const cand = path.resolve(dir, safeFile);
          if (isPathInside(dir, cand) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            fullPath = cand;
            break;
          }
        }
      }
      if (!fullPath) {
        res.writeHead(404);
        return res.end('Export file not found');
      }
      return streamVideoWithRange(req, res, fullPath);
    }

    // Open finished exported video in native player or reveal in Finder / Explorer
    if (url.pathname === '/api/exports/open' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const safeFile = path.basename(String(body.filename || ''));
        const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
        let fullPath = null;

        // 1. Prefer the exact recorded outputPath of a completed job (supports opening older jobs after switching folders!)
        if (jobId) {
          const matchedJob = renderQueue.jobs.find((j) => j.id === jobId);
          if (
            matchedJob &&
            matchedJob.status === 'done' &&
            matchedJob.outputPath &&
            /\.(mp4|mov)$/i.test(matchedJob.outputPath) &&
            fs.existsSync(matchedJob.outputPath) &&
            fs.statSync(matchedJob.outputPath).isFile()
          ) {
            fullPath = path.resolve(matchedJob.outputPath);
          }
        }

        // 2. Fallback: look inside active custom exports dir, then default EXPORTS_DIR
        if (!fullPath && safeFile && /\.(mp4|mov)$/i.test(safeFile)) {
          for (const dir of [activeExportsDir, EXPORTS_DIR]) {
            const cand = path.resolve(dir, safeFile);
            if (isPathInside(dir, cand) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
              fullPath = cand;
              break;
            }
          }
        }

        if (!fullPath) {
          return sendJson(res, 404, { error: 'Exported video file not found.' });
        }
        const revealOnly = Boolean(body.reveal);
        let cmd;
        let args;
        let execOpts = undefined;
        if (process.platform === 'darwin') {
          cmd = 'open';
          args = revealOnly ? ['-R', fullPath] : [fullPath];
        } else if (process.platform === 'win32') {
          if (revealOnly) {
            if (fullPath.includes('"')) {
              return sendJson(res, 400, { error: 'Unsupported quote character in export path.' });
            }
            cmd = 'explorer.exe';
            args = [`/select,"${fullPath}"`];
            execOpts = { windowsVerbatimArguments: true };
          } else {
            // Pass path via env var so spaces & PowerShell metacharacters can never inject or break
            cmd = 'powershell.exe';
            args = ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Invoke-Item -LiteralPath $env:EVA_OPEN_PATH'];
            execOpts = { windowsHide: true, env: { ...process.env, EVA_OPEN_PATH: fullPath } };
          }
        } else {
          cmd = 'xdg-open';
          args = [revealOnly ? path.dirname(fullPath) : fullPath];
        }
        execFile(cmd, args, execOpts, (err) => {
          if (err) console.warn('[open export]', err.message);
        });
        return sendJson(res, 200, { ok: true, path: fullPath });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    // Serve bundled SIL OFL fonts (Barlow & Barlow Condensed) for consistent offline UI typography
    if (url.pathname.startsWith('/fonts/')) {
      const rel = url.pathname.slice('/fonts/'.length);
      const safePath = path.resolve(BUNDLED_FONTS_DIR, rel);
      if (
        !isPathInside(BUNDLED_FONTS_DIR, safePath) ||
        !fs.existsSync(safePath) ||
        fs.statSync(safePath).isDirectory()
      ) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(safePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=86400',
      });
      return pipeFileStream(res, safePath);
    }

    // Serve shared HUD/Telemetry ES modules to browser
    if (url.pathname.startsWith('/shared/')) {
      const rel = url.pathname.slice('/shared/'.length);
      const safePath = path.resolve(SHARED_DIR, rel);
      if (
        !isPathInside(SHARED_DIR, safePath) ||
        !fs.existsSync(safePath) ||
        fs.statSync(safePath).isDirectory()
      ) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(safePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      return pipeFileStream(res, safePath);
    }

    // Static files under public/
    const relPath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const safePath = path.resolve(PUBLIC_DIR, relPath);
    if (
      !isPathInside(PUBLIC_DIR, safePath) ||
      !fs.existsSync(safePath) ||
      fs.statSync(safePath).isDirectory()
    ) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(safePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    return pipeFileStream(res, safePath);
  } catch (err) {
    console.error('[HTTP Error]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || 'Internal server error' });
    } else {
      res.destroy();
    }
  }
});

let shuttingDown = false;
function gracefulShutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  const code = typeof exitCode === 'number' ? exitCode : 0;
  // Set process.exitCode immediately so even if the event loop drains naturally
  // after server.close() (e.g. macOS .app where stdin is /dev/null), Node exits
  // with `code` (42 for hot-update restart), never 0!
  process.exitCode = code;
  const hadActiveJob = Boolean(renderQueue.activeCancelFn);
  if (renderQueue.activeCancelFn) {
    try {
      renderQueue.activeCancelFn();
    } catch {
      // ignore
    }
  }
  for (const res of sseClients) {
    try {
      res.end();
    } catch {
      // ignore
    }
  }
  // Wait briefly when cancelling an active FFmpeg render so partial MP4 cleanup completes cleanly
  const exitDelayMs = hadActiveJob ? 1200 : 80;
  server.close(() => {
    setTimeout(() => process.exit(code), exitDelayMs);
  });
  // Close keep-alive sockets immediately so exit-42 hot-update restart does not stall 3.6s!
  if (typeof server.closeIdleConnections === 'function') {
    try { server.closeIdleConnections(); } catch { /* ignore */ }
  }
  setTimeout(() => process.exit(code), 3600).unref();
}

process.on('SIGINT', () => gracefulShutdown(0));
process.on('SIGTERM', () => gracefulShutdown(0));

// Allow desktop launchers on Windows to trigger clean shutdown via stdin "QUIT"
if (IS_PACKAGED && process.stdin && !process.stdin.isTTY) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    if (/\bQUIT\b/i.test(chunk)) gracefulShutdown();
  });
  process.stdin.resume();
}

const autoPortFallback = process.env.EVA_AUTO_PORT === '1';
let listenPort = Number.isFinite(REQUESTED_PORT) ? REQUESTED_PORT : 4000;
let fallbackAttempts = 0;

server.on('error', (err) => {
  if ((err?.code === 'EADDRINUSE' || err?.code === 'EACCES') && autoPortFallback && listenPort > 0 && fallbackAttempts < 20) {
    fallbackAttempts++;
    listenPort++;
    server.listen(listenPort, '127.0.0.1');
    return;
  }
  if (err?.code === 'EADDRINUSE') {
    console.error(`[ERROR] Port ${listenPort} is already in use. EVA Telemetry Studio may already be running at http://127.0.0.1:${listenPort}`);
  } else {
    console.error('[Server Error]', err);
  }
  process.exit(1);
});

server.listen(listenPort, '127.0.0.1', () => {
  const addr = server.address();
  boundPort = typeof addr === 'object' && addr ? addr.port : listenPort;
  cleanupStaleStitchTemps(STITCHED_DIR);
  confirmActiveHotUpdateHealthy();
  console.log(
    `EVA Telemetry Studio running at http://127.0.0.1:${boundPort} (v${APP_VERSION}${IS_HOT_PATCHED ? ' hot-patch' : ''} · Skia Queue: ${renderQueue.workerCount} workers · exports: ${activeExportsDir} · probing GPU encoders...)`
  );
  probeHardwareEncodersAsync().then((hw) => {
    console.log(`[HW Encoders] Ready: ${hw.defaultLabel} (${hw.backends.map((b) => b.id).join(', ')})`);
  });
  if (process.env.EVA_DISABLE_AUTO_UPDATE_CHECK !== '1') {
    setTimeout(() => {
      checkForUpdates({ force: false }).catch(() => {});
    }, 1800).unref();
  }
});
