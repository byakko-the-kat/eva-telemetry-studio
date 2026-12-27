#!/usr/bin/env node
/**
 * Builds a self-contained, zero-dependency macOS .app bundle + .dmg for EVA Telemetry Studio.
 * Works both locally on macOS and inside GitHub Actions (macos-15 arm64 / macos-15-intel x64).
 *
 * Usage:
 *   node packaging/build-mac.mjs [--arch arm64|x64] [--out-dir dist] [--skip-smoke]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
const ARCH = getArg('--arch', process.arch === 'arm64' ? 'arm64' : 'x64');
const OUT_DIR = path.resolve(getArg('--out-dir', path.join(REPO_ROOT, 'dist')));
const SKIP_SMOKE = args.includes('--skip-smoke');
const NODE_VERSION = process.env.EVA_BUNDLE_NODE_VERSION || '22.14.0';

const ARCH_LABEL = ARCH === 'arm64' ? 'AppleSilicon' : 'Intel';
const FFMPEG_ARCH = ARCH === 'arm64' ? 'arm64' : 'amd64';
const APP_NAME = 'EVA Telemetry Studio.app';
const DMG_NAME = `EVA-Telemetry-Studio-v${VERSION}-macOS-${ARCH_LABEL}.dmg`;

const CACHE_DIR = path.join(os.tmpdir(), `eva-pack-cache-mac-${ARCH}`);
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), `eva-mac-build-${ARCH}-`));
const APP_DIR = path.join(WORK_DIR, APP_NAME);
const CONTENTS = path.join(APP_DIR, 'Contents');
const MACOS_DIR = path.join(CONTENTS, 'MacOS');
const RES_DIR = path.join(CONTENTS, 'Resources');
const BIN_DIR = path.join(RES_DIR, 'bin');
const PAYLOAD_DIR = path.join(RES_DIR, 'app');
const LICENSES_DIR = path.join(PAYLOAD_DIR, 'licenses');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(MACOS_DIR, { recursive: true });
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
  run('curl', ['-fL', '--retry', '3', '--retry-delay', '2', '-o', tmp, url]);
  fs.renameSync(tmp, dest);
  return dest;
}

function copyFiltered(src, dst) {
  fs.cpSync(src, dst, {
    recursive: true,
    filter: (p) => {
      const base = path.basename(p);
      if (base === '.DS_Store' || base.startsWith('._')) return false;
      return true;
    },
  });
}

console.log(`=== Building ${DMG_NAME} (arch=${ARCH}, Node=${NODE_VERSION}) ===`);

try {
  // 1. Download official Node.js runtime tarball
  const nodeTarName = `node-v${NODE_VERSION}-darwin-${ARCH}.tar.gz`;
  const nodeTar = downloadCached(`https://nodejs.org/dist/v${NODE_VERSION}/${nodeTarName}`, nodeTarName);
  const nodeExtract = path.join(WORK_DIR, 'node_extract');
  fs.mkdirSync(nodeExtract, { recursive: true });
  run('tar', ['-xzf', nodeTar, '-C', nodeExtract]);
  const nodeRoot = path.join(nodeExtract, `node-v${NODE_VERSION}-darwin-${ARCH}`);
  fs.copyFileSync(path.join(nodeRoot, 'bin', 'node'), path.join(BIN_DIR, 'node'));
  fs.chmodSync(path.join(BIN_DIR, 'node'), 0o755);
  fs.copyFileSync(path.join(nodeRoot, 'LICENSE'), path.join(LICENSES_DIR, 'NODE-LICENSE.txt'));

  // 2. Download truly static macOS ffmpeg + ffprobe (Martin Riedl release builds with VideoToolbox!)
  for (const tool of ['ffmpeg', 'ffprobe']) {
    const zipName = `martin-riedl-${tool}-mac-${FFMPEG_ARCH}.zip`;
    const zipPath = downloadCached(
      `https://ffmpeg.martin-riedl.de/redirect/latest/macos/${FFMPEG_ARCH}/release/${tool}.zip`,
      zipName
    );
    const exDir = path.join(WORK_DIR, `ff_${tool}`);
    fs.mkdirSync(exDir, { recursive: true });
    run('unzip', ['-qo', zipPath, '-d', exDir]);
    const binPath = path.join(exDir, tool);
    if (!fs.existsSync(binPath)) throw new Error(`Expected ${tool} inside ${zipName}`);
    fs.copyFileSync(binPath, path.join(BIN_DIR, tool));
    fs.chmodSync(path.join(BIN_DIR, tool), 0o755);
  }

  // Record exact ffmpeg -buildconf & copy vendored GPLv3 text for license compliance (avoids www.gnu.org CI flakiness)
  const buildConf = execFileSync(path.join(BIN_DIR, 'ffmpeg'), ['-hide_banner', '-buildconf'], { encoding: 'utf8' });
  fs.writeFileSync(path.join(LICENSES_DIR, 'FFMPEG-BUILDCONF.txt'), buildConf, 'utf8');
  const vendoredGpl = path.join(REPO_ROOT, 'licenses', 'GPL-3.0.txt');
  const gplTxt = fs.existsSync(vendoredGpl)
    ? vendoredGpl
    : downloadCached('https://www.gnu.org/licenses/gpl-3.0.txt', 'gpl-3.0.txt');
  fs.copyFileSync(gplTxt, path.join(LICENSES_DIR, 'FFMPEG-LICENSE.txt'));

  // Verify VideoToolbox + libx264 encoders present
  const encoders = execFileSync(path.join(BIN_DIR, 'ffmpeg'), ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  for (const reqEnc of ['h264_videotoolbox', 'hevc_videotoolbox', 'libx264']) {
    if (!encoders.includes(reqEnc)) {
      throw new Error(`Bundled macOS ffmpeg missing required encoder: ${reqEnc}`);
    }
  }

  // 3. Build AppIcon.icns from padded 1024px PNG via sips + iconutil
  const iconPng = path.join(REPO_ROOT, 'packaging', 'assets', 'app-icon-1024.png');
  const iconset = path.join(WORK_DIR, 'AppIcon.iconset');
  fs.mkdirSync(iconset, { recursive: true });
  const sizes = [
    [16, 'icon_16x16.png'],
    [32, 'icon_16x16@2x.png'],
    [32, 'icon_32x32.png'],
    [64, 'icon_32x32@2x.png'],
    [128, 'icon_128x128.png'],
    [256, 'icon_128x128@2x.png'],
    [256, 'icon_256x256.png'],
    [512, 'icon_256x256@2x.png'],
    [512, 'icon_512x512.png'],
    [1024, 'icon_512x512@2x.png'],
  ];
  for (const [sz, name] of sizes) {
    execFileSync('sips', ['-z', String(sz), String(sz), iconPng, '--out', path.join(iconset, name)], { stdio: 'ignore' });
  }
  run('iconutil', ['-c', 'icns', iconset, '-o', path.join(RES_DIR, 'AppIcon.icns')]);

  // 4. Compile native Swift/AppKit launcher
  const targetTriple = ARCH === 'arm64' ? 'arm64-apple-macos12.0' : 'x86_64-apple-macos12.0';
  run('swiftc', [
    '-O',
    '-target', targetTriple,
    '-framework', 'Cocoa',
    '-framework', 'WebKit',
    path.join(REPO_ROOT, 'packaging', 'mac', 'EvaStudioLauncher.swift'),
    '-o', path.join(MACOS_DIR, 'EVAStudioLauncher'),
  ]);

  // 5. Write Info.plist
  const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleDisplayName</key><string>EVA Telemetry Studio</string>
  <key>CFBundleExecutable</key><string>EVAStudioLauncher</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundleIdentifier</key><string>com.byakko.eva-telemetry-studio</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>EVA Telemetry Studio</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
</dict>
</plist>
`;
  fs.writeFileSync(path.join(CONTENTS, 'Info.plist'), infoPlist, 'utf8');

  // 6. Copy strictly whitelisted app payload (NO exports/, NO dotfiles, NO docs/*.jpg, NO .git!)
  const files = ['server.js', 'package.json', 'package-lock.json', 'LICENSE', 'THIRD_PARTY_NOTICES.txt', 'README.md', 'THEME_SPEC.md'];
  for (const f of files) {
    fs.copyFileSync(path.join(REPO_ROOT, f), path.join(PAYLOAD_DIR, f));
  }
  const dirs = ['lib', 'shared', 'public', 'themes', 'fonts', 'demo', 'licenses'];
  for (const d of dirs) {
    copyFiltered(path.join(REPO_ROOT, d), path.join(PAYLOAD_DIR, d));
  }
  copyFiltered(path.join(REPO_ROOT, 'node_modules'), path.join(PAYLOAD_DIR, 'node_modules'));

  // 7. Strict dylib & architecture audit (fail if any /opt/homebrew or /usr/local leaks!)
  const checkBins = [
    path.join(BIN_DIR, 'ffmpeg'),
    path.join(BIN_DIR, 'ffprobe'),
    path.join(BIN_DIR, 'node'),
    path.join(MACOS_DIR, 'EVAStudioLauncher'),
  ];
  const findNodeAddons = (dir, acc = []) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) findNodeAddons(full, acc);
      else if (ent.name.endsWith('.node') || ent.name.endsWith('.dylib')) acc.push(full);
    }
    return acc;
  };
  const nativeAddons = findNodeAddons(path.join(PAYLOAD_DIR, 'node_modules'));
  const expectedLipoArch = ARCH === 'arm64' ? 'arm64' : 'x86_64';
  for (const bin of [...checkBins, ...nativeAddons]) {
    const selfId = execFileSync('otool', ['-D', bin], { encoding: 'utf8' })
      .split('\n').slice(1).map((l) => l.trim()).filter(Boolean)[0] || '';
    const otoolOut = execFileSync('otool', ['-L', bin], { encoding: 'utf8' });
    const deps = otoolOut.split('\n').slice(1).map((l) => l.trim().split(' ')[0]).filter((d) => d && d !== selfId);
    const bad = deps.filter((d) => /^\/(opt\/homebrew|opt\/local|usr\/local|Users\/)|^@(rpath|loader_path)\//.test(d));
    if (bad.length) {
      throw new Error(`Non-portable dylib links in ${bin}: ${bad.join(', ')}`);
    }
    const archs = execFileSync('lipo', ['-archs', bin], { encoding: 'utf8' }).trim();
    if (!archs.includes(expectedLipoArch)) {
      throw new Error(`Arch mismatch on ${bin}: expected ${expectedLipoArch}, got ${archs}`);
    }
  }
  console.log(`[Audit] Verified ${checkBins.length + nativeAddons.length} Mach-O binaries: zero Homebrew dylibs, arch=${expectedLipoArch}`);

  // 8. Ad-hoc codesign strictly inside-out (NO --options runtime so Node V8 JIT works!)
  run('xattr', ['-cr', APP_DIR]);
  for (const addon of nativeAddons) {
    run('codesign', ['--force', '--sign', '-', addon]);
  }
  for (const bin of [path.join(BIN_DIR, 'ffmpeg'), path.join(BIN_DIR, 'ffprobe'), path.join(BIN_DIR, 'node'), path.join(MACOS_DIR, 'EVAStudioLauncher')]) {
    run('codesign', ['--force', '--sign', '-', bin]);
  }
  run('codesign', ['--force', '--sign', '-', APP_DIR]);
  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', APP_DIR]);

  // 9. Run full end-to-end smoke test against the signed .app bundle!
  if (!SKIP_SMOKE) {
    run(path.join(BIN_DIR, 'node'), [
      path.join(REPO_ROOT, 'packaging', 'smoke-test.mjs'),
      '--app-dir', PAYLOAD_DIR,
      '--node-bin', path.join(BIN_DIR, 'node'),
      '--bin-dir', BIN_DIR,
    ]);
  }

  // 10. Pack drag-to-Applications DMG
  const dmgStage = path.join(WORK_DIR, 'dmg_stage');
  fs.mkdirSync(dmgStage, { recursive: true });
  run('ditto', [APP_DIR, path.join(dmgStage, APP_NAME)]);
  fs.symlinkSync('/Applications', path.join(dmgStage, 'Applications'));
  fs.writeFileSync(
    path.join(dmgStage, 'FIRST_LAUNCH_README.txt'),
    [
      'EVA Telemetry Studio — macOS First Launch Guide',
      '===============================================',
      '',
      '1. Drag "EVA Telemetry Studio.app" into the Applications folder.',
      '2. Double-click EVA Telemetry Studio in Applications.',
      '',
      'Because this is a free open-source build without a paid Apple Developer ID,',
      'macOS Gatekeeper may block the very first launch:',
      '  - On macOS 15 Sequoia / newer:',
      '    Click "Done" -> open System Settings -> Privacy & Security -> scroll down',
      '    to Security -> click "Open Anyway" -> confirm with Touch ID / password.',
      '  - Or run this one-liner in Terminal:',
      '    xattr -dr com.apple.quarantine "/Applications/EVA Telemetry Studio.app"',
      '',
      'Exported videos are saved to: ~/Movies/EVA Telemetry Studio (customizable in Studio)',
      'Quit cleanly anytime via the NERV menu bar icon -> Quit (or Cmd+Q).',
      '',
    ].join('\n'),
    'utf8'
  );

  const dmgOut = path.join(OUT_DIR, DMG_NAME);
  if (fs.existsSync(dmgOut)) fs.unlinkSync(dmgOut);
  // Retry hdiutil up to 3 times to ride out transient macOS CI "Resource busy" / 49153 errors
  let hdiErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      if (fs.existsSync(dmgOut)) fs.unlinkSync(dmgOut);
      run('hdiutil', [
        'create',
        '-volname', 'EVA Telemetry Studio',
        '-srcfolder', dmgStage,
        '-ov',
        '-format', 'UDZO',
        dmgOut,
      ]);
      hdiErr = null;
      break;
    } catch (err) {
      hdiErr = err;
      console.warn(`[hdiutil] Attempt ${attempt}/3 failed, retrying...`);
      execFileSync('sleep', [String(attempt * 2)]);
    }
  }
  if (hdiErr) throw hdiErr;
  const mb = (fs.statSync(dmgOut).size / 1048576).toFixed(1);
  console.log(`=== SUCCESS: ${dmgOut} (${mb} MB) ===`);
} finally {
  fs.rmSync(WORK_DIR, { recursive: true, force: true });
}
