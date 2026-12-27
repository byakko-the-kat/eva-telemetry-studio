#!/usr/bin/env node
/**
 * Builds a self-contained, zero-dependency Windows x64 portable ZIP for EVA Telemetry Studio.
 * Designed to run on GitHub Actions `windows-latest` (or any Windows x64 machine).
 *
 * Usage:
 *   node packaging/build-win.mjs [--out-dir dist] [--skip-smoke]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;

const args = process.argv.slice(2);
const getArg = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : def;
};
const OUT_DIR = path.resolve(getArg('--out-dir', path.join(REPO_ROOT, 'dist')));
const SKIP_SMOKE = args.includes('--skip-smoke');
const NODE_VERSION = process.env.EVA_BUNDLE_NODE_VERSION || '22.14.0';
const FFMPEG_URLS = process.env.EVA_BUNDLE_WIN_FFMPEG_URL
  ? [process.env.EVA_BUNDLE_WIN_FFMPEG_URL]
  : [
      'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-n8.1-latest-win64-gpl-8.1.zip',
      'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
    ];

const FOLDER_NAME = `EVA-Telemetry-Studio-v${VERSION}-Windows-x64`;
const ZIP_NAME = `${FOLDER_NAME}.zip`;

const CACHE_DIR = path.join(os.tmpdir(), 'eva-pack-cache-win-x64');
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'eva-win-build-'));
const STAGE_DIR = path.join(WORK_DIR, FOLDER_NAME);
const RUNTIME_DIR = path.join(STAGE_DIR, 'runtime');
const BIN_DIR = path.join(STAGE_DIR, 'bin');
const PAYLOAD_DIR = path.join(STAGE_DIR, 'app');
const LICENSES_DIR = path.join(STAGE_DIR, 'licenses');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(RUNTIME_DIR, { recursive: true });
fs.mkdirSync(BIN_DIR, { recursive: true });
fs.mkdirSync(PAYLOAD_DIR, { recursive: true });
fs.mkdirSync(LICENSES_DIR, { recursive: true });

function run(cmd, cmdArgs, opts = {}) {
  console.log(`$ ${cmd} ${cmdArgs.join(' ')}`);
  return execFileSync(cmd, cmdArgs, { stdio: 'inherit', ...opts });
}

function downloadCached(url, filename) {
  const dest = path.join(CACHE_DIR, filename);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 10000) {
    console.log(`[Cache hit] ${filename}`);
    return dest;
  }
  console.log(`[Download] ${url}`);
  const tmp = `${dest}.tmp`;
  run('curl.exe', ['-fL', '--retry', '3', '--retry-delay', '2', '-o', tmp, url]);
  fs.renameSync(tmp, dest);
  return dest;
}

const WIN_TAR_BIN = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe');
function getTarBin() {
  return fs.existsSync(WIN_TAR_BIN) ? WIN_TAR_BIN : 'tar.exe';
}

function extractZip(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  // Use Windows System32 bsdtar explicitly (avoids Git Bash GNU tar on PATH and PS5.1/PS7 Expand-Archive mismatch)
  run(getTarBin(), ['-xf', zipPath, '-C', destDir]);
}

function copyFiltered(src, dst) {
  fs.cpSync(src, dst, {
    recursive: true,
    filter: (p) => {
      const base = path.basename(p);
      return base !== '.DS_Store' && !base.startsWith('._');
    },
  });
}

function findFileRecursive(dir, targetName) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const hit = findFileRecursive(full, targetName);
      if (hit) return hit;
    } else if (ent.name.toLowerCase() === targetName.toLowerCase()) {
      return full;
    }
  }
  return null;
}

console.log(`=== Building ${ZIP_NAME} (Node=${NODE_VERSION}) ===`);

try {
  // 1. Download official Node.js Windows x64 ZIP
  const nodeZipName = `node-v${NODE_VERSION}-win-x64.zip`;
  const nodeZip = downloadCached(`https://nodejs.org/dist/v${NODE_VERSION}/${nodeZipName}`, nodeZipName);
  const nodeEx = path.join(WORK_DIR, 'node_extract');
  extractZip(nodeZip, nodeEx);
  const nodeRoot = path.join(nodeEx, `node-v${NODE_VERSION}-win-x64`);
  fs.copyFileSync(path.join(nodeRoot, 'node.exe'), path.join(RUNTIME_DIR, 'node.exe'));
  fs.copyFileSync(path.join(nodeRoot, 'LICENSE'), path.join(LICENSES_DIR, 'NODE-LICENSE.txt'));

  // Copy app-local MSVC runtime DLLs if available on runner so clean VMs without VC++ Redist work seamlessly
  const sys32 = path.join(process.env.WINDIR || 'C:\\Windows', 'System32');
  for (const dll of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']) {
    const srcDll = path.join(sys32, dll);
    if (fs.existsSync(srcDll)) {
      fs.copyFileSync(srcDll, path.join(RUNTIME_DIR, dll));
    }
  }

  // 2. Download BtbN / FFmpeg-Builds stable GPL static FFmpeg (includes NVENC/QSV/AMF + libx264/libx265!)
  let ffZip = null;
  let lastDlErr = null;
  for (const url of FFMPEG_URLS) {
    try {
      const urlHash = crypto.createHash('sha256').update(url).digest('hex').slice(0, 10);
      ffZip = downloadCached(url, `ffmpeg-win64-gpl-${urlHash}.zip`);
      break;
    } catch (e) {
      lastDlErr = e;
      console.warn(`[Download fallback] Failed ${url}, trying next candidate...`);
    }
  }
  if (!ffZip) throw lastDlErr || new Error('Failed to download Windows FFmpeg archive');
  const ffEx = path.join(WORK_DIR, 'ff_extract');
  extractZip(ffZip, ffEx);
  const ffBin = findFileRecursive(ffEx, 'ffmpeg.exe');
  const fpBin = findFileRecursive(ffEx, 'ffprobe.exe');
  const ffLic = findFileRecursive(ffEx, 'LICENSE.txt');
  if (!ffBin || !fpBin) throw new Error('Could not find ffmpeg.exe / ffprobe.exe in BtbN archive');
  fs.copyFileSync(ffBin, path.join(BIN_DIR, 'ffmpeg.exe'));
  fs.copyFileSync(fpBin, path.join(BIN_DIR, 'ffprobe.exe'));
  if (ffLic) fs.copyFileSync(ffLic, path.join(LICENSES_DIR, 'FFMPEG-LICENSE.txt'));

  const buildConf = execFileSync(path.join(BIN_DIR, 'ffmpeg.exe'), ['-hide_banner', '-buildconf'], { encoding: 'utf8' });
  fs.writeFileSync(path.join(LICENSES_DIR, 'FFMPEG-BUILDCONF.txt'), buildConf, 'utf8');
  const encoders = execFileSync(path.join(BIN_DIR, 'ffmpeg.exe'), ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  for (const reqEnc of ['h264_nvenc', 'h264_qsv', 'h264_amf', 'libx264']) {
    if (!encoders.includes(reqEnc)) {
      throw new Error(`Bundled Windows ffmpeg missing required encoder: ${reqEnc}`);
    }
  }

  // 3. Compile native C# (.NET Framework 4.8) WinExe tray launcher via built-in csc.exe
  const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) throw new Error(`Built-in .NET csc.exe not found at ${csc}`);
  run(csc, [
    '/nologo',
    '/codepage:65001',
    '/target:winexe',
    '/platform:x64',
    '/optimize+',
    `/win32icon:${path.join(REPO_ROOT, 'packaging', 'assets', 'app.ico')}`,
    `/win32manifest:${path.join(REPO_ROOT, 'packaging', 'assets', 'app.manifest')}`,
    '/r:System.dll',
    '/r:System.Drawing.dll',
    '/r:System.Web.Extensions.dll',
    '/r:System.Windows.Forms.dll',
    `/out:${path.join(STAGE_DIR, 'EVA Telemetry Studio.exe')}`,
    path.join(REPO_ROOT, 'packaging', 'win', 'EvaStudioLauncher.cs'),
  ]);

  // 4. Copy strictly whitelisted app payload
  const rootFiles = ['LICENSE', 'THIRD_PARTY_NOTICES.txt', 'README.md'];
  for (const f of rootFiles) {
    fs.copyFileSync(path.join(REPO_ROOT, f), path.join(STAGE_DIR, f));
  }
  const appFiles = ['server.js', 'package.json', 'package-lock.json', 'LICENSE', 'THIRD_PARTY_NOTICES.txt', 'README.md', 'THEME_SPEC.md'];
  for (const f of appFiles) {
    fs.copyFileSync(path.join(REPO_ROOT, f), path.join(PAYLOAD_DIR, f));
  }
  const appDirs = ['lib', 'shared', 'public', 'themes', 'fonts', 'demo', 'licenses'];
  for (const d of appDirs) {
    copyFiltered(path.join(REPO_ROOT, d), path.join(PAYLOAD_DIR, d));
  }
  copyFiltered(path.join(REPO_ROOT, 'node_modules'), path.join(PAYLOAD_DIR, 'node_modules'));
  // Copy bundled font license into root licenses/ too
  copyFiltered(path.join(REPO_ROOT, 'licenses'), LICENSES_DIR);

  fs.writeFileSync(
    path.join(STAGE_DIR, 'FIRST_LAUNCH_README.txt'),
    [
      'EVA Telemetry Studio — Windows First Launch Guide',
      '=================================================',
      '',
      '1. Extract this ENTIRE ZIP folder (do not run from inside the ZIP preview).',
      '2. Double-click "EVA Telemetry Studio.exe".',
      '   - No Node.js or FFmpeg installation required — everything is bundled!',
      '',
      'Because this is a free open-source build without a paid EV signing certificate,',
      'Windows SmartScreen may show "Windows protected your PC" on the first launch:',
      '  -> Click "More info" -> Click "Run anyway".',
      '',
      'Exported videos are saved to: Videos\\EVA Telemetry Studio',
      'Right-click the EVA icon in your Windows System Tray (bottom-right) to open or quit cleanly.',
      '',
    ].join('\r\n'),
    'utf8'
  );

  // 5. Run full end-to-end smoke test against staged Windows portable folder!
  if (!SKIP_SMOKE) {
    run(path.join(RUNTIME_DIR, 'node.exe'), [
      path.join(REPO_ROOT, 'packaging', 'smoke-test.mjs'),
      '--app-dir', PAYLOAD_DIR,
      '--node-bin', path.join(RUNTIME_DIR, 'node.exe'),
      '--bin-dir', BIN_DIR,
    ]);
  }

  // 6. Pack final ZIP using Windows System32 bsdtar (-a auto-selects standard ZIP format)
  const zipOut = path.join(OUT_DIR, ZIP_NAME);
  if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);
  run(getTarBin(), ['-a', '-c', '-f', zipOut, '-C', WORK_DIR, FOLDER_NAME]);
  const mb = (fs.statSync(zipOut).size / 1048576).toFixed(1);
  console.log(`=== SUCCESS: ${zipOut} (${mb} MB) ===`);
} finally {
  fs.rmSync(WORK_DIR, { recursive: true, force: true });
}
