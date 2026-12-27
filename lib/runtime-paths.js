import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const APP_ROOT = path.resolve(__dirname, '..');
export const RUNTIME_API_VERSION = 1;
export const IS_PACKAGED =
  process.env.EVA_BUNDLED_APP === '1' || process.env.EVA_PACKAGED === '1';
export const BUNDLED_APP_DIR = process.env.EVA_BUNDLED_APP_DIR
  ? path.resolve(process.env.EVA_BUNDLED_APP_DIR)
  : APP_ROOT;
export const BUNDLED_VERSION = process.env.EVA_BUNDLED_VERSION || null;
export const IS_HOT_PATCHED = process.env.EVA_HOT_UPDATE_ACTIVE === '1';
export const SUPPORTS_RESTART = process.env.EVA_SUPPORTS_RESTART === '1';
export const RESTART_EXIT_CODE = 42;
export const DISABLE_PARENT_SCAN =
  IS_PACKAGED || process.env.EVA_DISABLE_PARENT_SCAN === '1';

const APP_FOLDER_NAME = 'EVA Telemetry Studio';

function defaultDataDir() {
  if (!IS_PACKAGED) return APP_ROOT;
  const home = os.homedir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', APP_FOLDER_NAME);
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appData, APP_FOLDER_NAME);
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(xdg, 'eva-telemetry-studio');
}

function defaultCacheDir() {
  if (!IS_PACKAGED) return APP_ROOT;
  const home = os.homedir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Caches', APP_FOLDER_NAME);
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(localAppData, APP_FOLDER_NAME);
  }
  const xdg = process.env.XDG_CACHE_HOME || path.join(home, '.cache');
  return path.join(xdg, 'eva-telemetry-studio');
}

function defaultExportsDir() {
  if (!IS_PACKAGED) return path.join(APP_ROOT, 'exports');
  const home = os.homedir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Movies', APP_FOLDER_NAME);
  }
  return path.join(home, 'Videos', APP_FOLDER_NAME);
}

export const DATA_DIR = process.env.EVA_DATA_DIR
  ? path.resolve(process.env.EVA_DATA_DIR)
  : defaultDataDir();

export const CACHE_DIR = process.env.EVA_CACHE_DIR
  ? path.resolve(process.env.EVA_CACHE_DIR)
  : defaultCacheDir();

export const EXPORTS_DIR = (process.env.EVA_EXPORTS_DIR || process.env.EXPORTS_DIR)
  ? path.resolve(process.env.EVA_EXPORTS_DIR || process.env.EXPORTS_DIR)
  : defaultExportsDir();

export const BUNDLED_THEMES_DIR = path.join(APP_ROOT, 'themes');
export const USER_THEMES_DIR = process.env.EVA_USER_THEMES_DIR
  ? path.resolve(process.env.EVA_USER_THEMES_DIR)
  : IS_PACKAGED
    ? path.join(DATA_DIR, 'themes')
    : BUNDLED_THEMES_DIR;

export const BUNDLED_FONTS_DIR = fs.existsSync(path.join(APP_ROOT, 'fonts'))
  ? path.join(APP_ROOT, 'fonts')
  : path.join(BUNDLED_APP_DIR, 'fonts');
export const UPDATES_DIR = path.join(DATA_DIR, 'updates');
export const STITCHED_DIR = IS_PACKAGED
  ? path.join(CACHE_DIR, 'stitched')
  : path.join(APP_ROOT, '.stitched');

export const HISTORY_FILE = path.join(DATA_DIR, '.jobs-history.json');
export const REGISTRY_FILE = path.join(DATA_DIR, '.sessions-registry.json');
export const HIDDEN_FILE = path.join(DATA_DIR, '.hidden-sessions.json');
export const SF_OVERRIDES_FILE = path.join(DATA_DIR, '.sf-overrides.json');
export const STATE_FILE = path.join(DATA_DIR, '.studio-state.json');

export function ensureWritableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // caller handles write errors cleanly
  }
}

function resolveBundledTool(name, envKeys) {
  for (const key of envKeys) {
    const val = process.env[key];
    if (val) {
      try {
        if (fs.existsSync(val) && fs.statSync(val).isFile()) return path.resolve(val);
      } catch {
        // ignore
      }
    }
  }
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [
    path.join(APP_ROOT, 'bin', exe),
    path.join(APP_ROOT, '..', 'bin', exe), // macOS .app: Contents/Resources/app -> Contents/Resources/bin
    path.join(BUNDLED_APP_DIR, 'bin', exe),
    path.join(BUNDLED_APP_DIR, '..', 'bin', exe),
  ];
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        return cand;
      }
    } catch {
      // ignore
    }
  }
  return name;
}

export const FFMPEG_BIN = resolveBundledTool('ffmpeg', ['EVA_FFMPEG_PATH', 'FFMPEG_BIN']);
export const FFPROBE_BIN = resolveBundledTool('ffprobe', ['EVA_FFPROBE_PATH', 'FFPROBE_BIN']);

const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
function sleepSyncMs(ms) {
  try {
    Atomics.wait(sleepBuf, 0, 0, ms);
  } catch {
    const until = Date.now() + ms;
    while (Date.now() < until) { /* fallback */ }
  }
}

/**
 * Windows Defender / Explorer can hold transient EBUSY/EPERM locks right after ffmpeg exits.
 */
export function safeUnlinkSync(filePath, retries = 5) {
  if (!filePath) return;
  for (let i = 0; i <= retries; i++) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return;
    } catch (err) {
      if ((err?.code === 'EBUSY' || err?.code === 'EPERM' || err?.code === 'EACCES') && i < retries) {
        sleepSyncMs(90 * (i + 1));
        continue;
      }
      return;
    }
  }
}

export function safeRenameSync(src, dst, retries = 5) {
  for (let i = 0; i <= retries; i++) {
    try {
      fs.renameSync(src, dst);
      return;
    } catch (err) {
      if ((err?.code === 'EBUSY' || err?.code === 'EPERM' || err?.code === 'EACCES') && i < retries) {
        sleepSyncMs(90 * (i + 1));
        continue;
      }
      throw err;
    }
  }
}
