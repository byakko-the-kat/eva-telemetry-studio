#!/usr/bin/env node
/**
 * Builds the lightweight (~1.5 MB) cross-platform application-layer hot-update patch ZIP
 * and `update-manifest.json` for EVA Telemetry Studio.
 *
 * Usage:
 *   node packaging/build-patch.mjs --out-dir dist [--release-dir dist] [--tag v1.2.2] [--notes "..."]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createZipBuffer } from '../lib/mini-zip.js';
import { RUNTIME_API_VERSION } from '../lib/runtime-paths.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const REPO_SLUG = 'byakko-the-kat/eva-telemetry-studio';

const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;

const args = process.argv.slice(2);
const getArg = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : def;
};

const OUT_DIR = path.resolve(getArg('--out-dir', path.join(REPO_ROOT, 'dist')));
const RELEASE_DIR = getArg('--release-dir') ? path.resolve(getArg('--release-dir')) : OUT_DIR;
const TAG = getArg('--tag', `v${VERSION}`);
const NOTES_ARG = getArg('--notes', '');
const REQUIRE_INSTALLERS = args.includes('--require-installers');
const OVERRIDE_VERSION = getArg('--override-version', null);
const EFFECTIVE_VERSION = OVERRIDE_VERSION ? String(OVERRIDE_VERSION).replace(/^v/i, '') : VERSION;

if (!OVERRIDE_VERSION && TAG.replace(/^v/i, '') !== VERSION) {
  throw new Error(`Release tag (${TAG}) does not match package.json version (v${VERSION})!`);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const PATCH_FILES = [
  'server.js',
  'package.json',
  'package-lock.json',
  'LICENSE',
  'THIRD_PARTY_NOTICES.txt',
  'README.md',
  'THEME_SPEC.md',
];
const PATCH_DIRS = ['lib', 'shared', 'public', 'themes', 'fonts', 'licenses'];

const entries = [];

function addDirRecursive(absDir, relPrefix) {
  const items = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    if (item.name.startsWith('.')) continue;
    const absPath = path.join(absDir, item.name);
    const relPath = `${relPrefix}/${item.name}`;
    if (item.isDirectory()) {
      addDirRecursive(absPath, relPath);
    } else if (item.isFile()) {
      entries.push({ name: relPath, data: fs.readFileSync(absPath) });
    }
  }
}

for (const file of PATCH_FILES) {
  const abs = path.join(REPO_ROOT, file);
  if (fs.existsSync(abs)) {
    if (file === 'package.json' && OVERRIDE_VERSION) {
      const cloned = JSON.parse(fs.readFileSync(abs, 'utf8'));
      cloned.version = EFFECTIVE_VERSION;
      entries.push({ name: file, data: Buffer.from(JSON.stringify(cloned, null, 2) + '\n', 'utf8') });
    } else {
      entries.push({ name: file, data: fs.readFileSync(abs) });
    }
  }
}
for (const dir of PATCH_DIRS) {
  const abs = path.join(REPO_ROOT, dir);
  if (fs.existsSync(abs)) {
    addDirRecursive(abs, dir);
  }
}

const patchFilename = `EVA-Telemetry-Studio-v${EFFECTIVE_VERSION}-AppPatch.zip`;
const patchPath = path.join(OUT_DIR, patchFilename);
const zipBuf = createZipBuffer(entries);
fs.writeFileSync(patchPath, zipBuf);

const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
const baseDownloadUrl = `https://github.com/${REPO_SLUG}/releases/download/${TAG}`;

function findInstaller(pattern, label) {
  if (fs.existsSync(RELEASE_DIR)) {
    const files = fs.readdirSync(RELEASE_DIR);
    const hit = files.find((f) => pattern.test(f));
    if (hit) {
      const size = fs.statSync(path.join(RELEASE_DIR, hit)).size;
      if (size > 1024 * 1024) {
        return { file: hit, url: `${baseDownloadUrl}/${hit}`, size };
      }
    }
  }
  if (REQUIRE_INSTALLERS) {
    throw new Error(`Missing or empty installer artifact for ${label} in ${RELEASE_DIR}`);
  }
  return null;
}

const manifest = {
  schemaVersion: 1,
  version: EFFECTIVE_VERSION,
  tag: TAG,
  publishedAt: new Date().toISOString(),
  minRuntimeApi: RUNTIME_API_VERSION,
  releaseUrl: `https://github.com/${REPO_SLUG}/releases/tag/${TAG}`,
  notes:
    NOTES_ARG ||
    `EVA Telemetry Studio ${TAG} — includes built-in hot-update engine, automatic rollback protection, and latest HUD/Studio improvements.`,
  patch: {
    file: patchFilename,
    url: `${baseDownloadUrl}/${patchFilename}`,
    sha256,
    size: zipBuf.length,
  },
  installers: {
    'win32-x64': findInstaller(/Windows-x64\.zip$/i, 'win32-x64') || {
      file: `EVA-Telemetry-Studio-v${EFFECTIVE_VERSION}-Windows-x64.zip`,
      url: `${baseDownloadUrl}/EVA-Telemetry-Studio-v${EFFECTIVE_VERSION}-Windows-x64.zip`,
      size: 0,
    },
    'darwin-arm64': findInstaller(/macOS-AppleSilicon\.dmg$/i, 'darwin-arm64') || {
      file: `EVA-Telemetry-Studio-v${EFFECTIVE_VERSION}-macOS-AppleSilicon.dmg`,
      url: `${baseDownloadUrl}/EVA-Telemetry-Studio-v${EFFECTIVE_VERSION}-macOS-AppleSilicon.dmg`,
      size: 0,
    },
    'darwin-x64': findInstaller(/macOS-Intel\.dmg$/i, 'darwin-x64') || {
      file: `EVA-Telemetry-Studio-v${EFFECTIVE_VERSION}-macOS-Intel.dmg`,
      url: `${baseDownloadUrl}/EVA-Telemetry-Studio-v${EFFECTIVE_VERSION}-macOS-Intel.dmg`,
      size: 0,
    },
  },
};

const manifestPath = path.join(OUT_DIR, 'update-manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(
  `[Patch] Built ${patchFilename} (${(zipBuf.length / 1024).toFixed(1)} KB, ${entries.length} files, sha256=${sha256.slice(0, 12)}...)`
);
console.log(`[Patch] Wrote ${manifestPath}`);
