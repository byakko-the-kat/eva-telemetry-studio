import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';

let cachedLinuxTool = undefined;

function detectLinuxDialogTool() {
  if (cachedLinuxTool !== undefined) return cachedLinuxTool;
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    cachedLinuxTool = null;
    return null;
  }
  for (const tool of ['zenity', 'kdialog']) {
    try {
      const res = spawnSync(tool, ['--version'], { stdio: 'ignore', timeout: 2000 });
      if (!res.error && res.status === 0) {
        cachedLinuxTool = tool;
        return tool;
      }
    } catch {
      // ignore
    }
  }
  cachedLinuxTool = null;
  return null;
}

export function canUseNativePicker() {
  if (process.platform === 'darwin' || process.platform === 'win32') return true;
  return Boolean(detectLinuxDialogTool());
}

function readState(stateFile) {
  if (!stateFile || !fs.existsSync(stateFile)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getLastPickerDir(stateFile) {
  const st = readState(stateFile);
  if (typeof st.lastPickerDir === 'string' && fs.existsSync(st.lastPickerDir)) {
    try {
      if (fs.statSync(st.lastPickerDir).isDirectory()) return st.lastPickerDir;
    } catch {
      // ignore
    }
  }
  return null;
}

export function rememberPickerDir(stateFile, selectedPath) {
  if (!stateFile || !selectedPath) return;
  try {
    const resolved = path.resolve(selectedPath);
    const dir =
      fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
        ? resolved
        : path.dirname(resolved);
    if (!fs.existsSync(dir)) return;
    const st = readState(stateFile);
    st.lastPickerDir = dir;
    fs.writeFileSync(stateFile, JSON.stringify(st, null, 2) + '\n', 'utf8');
  } catch {
    // non-fatal
  }
}

function pickMacOs(kind, initDir, promptOverride = null) {
  return new Promise((resolve, reject) => {
    const safePrompt = String(promptOverride || '').replace(/["\\\r\n]/g, '');
    let script;
    if (kind === 'folder') {
      const promptTxt = safePrompt || 'Select Session Folder';
      script = `on run argv
  set initDir to item 1 of argv
  if initDir is not "" then
    return POSIX path of (choose folder with prompt "${promptTxt}" default location (POSIX file initDir))
  else
    return POSIX path of (choose folder with prompt "${promptTxt}")
  end if
end run`;
    } else if (kind === 'video') {
      script = `on run argv
  set initDir to item 1 of argv
  if initDir is not "" then
    return POSIX path of (choose file with prompt "Select Track Video (.MP4 / .MOV)" of type {"public.mpeg-4", "com.apple.quicktime-movie", "mp4", "mov"} default location (POSIX file initDir))
  else
    return POSIX path of (choose file with prompt "Select Track Video (.MP4 / .MOV)" of type {"public.mpeg-4", "com.apple.quicktime-movie", "mp4", "mov"})
  end if
end run`;
    } else {
      script = `on run argv
  set initDir to item 1 of argv
  if initDir is not "" then
    return POSIX path of (choose file with prompt "Select Telemetry File (.vbo / .csv / .gpx)" of type {"vbo", "csv", "gpx", "public.comma-separated-values-text", "public.xml", "public.plain-text"} default location (POSIX file initDir))
  else
    return POSIX path of (choose file with prompt "Select Telemetry File (.vbo / .csv / .gpx)")
  end if
end run`;
    }

    execFile('osascript', ['-e', script, initDir || ''], { timeout: 600000 }, (err, stdout) => {
      if (err) {
        if (/User canceled|-128/i.test(err.message || '')) return resolve(null);
        return reject(new Error('Failed to open macOS file dialog.'));
      }
      const trimmed = stdout.trim();
      resolve(trimmed || null);
    });
  });
}

function resolveWindowsPowerShell() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const full = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(full) ? full : 'powershell.exe';
}

function pickWindows(kind, initDir, promptOverride = null) {
  return new Promise((resolve, reject) => {
    // Emit pure ASCII Base64 of UTF-8 path to stdout: 100% immune to Windows console handle errors,
    // BOM prefixes, and GBK/CP936 Chinese path mojibake!
    let psScript;
    if (kind === 'folder') {
      const folderTitle = String(promptOverride || 'Select Track Session Folder').replace(/["`$]/g, '');
      // OpenFileDialog with ValidateNames=$false + CheckFileExists=$false renders the MODERN Windows 10/11
      // Explorer folder picker (with address bar, Quick Access, and path paste) even in PowerShell 5.1!
      psScript = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = "${folderTitle}"
$dlg.ValidateNames = $false
$dlg.CheckFileExists = $false
$dlg.CheckPathExists = $true
$dlg.FileName = "Select Folder"
if ($env:EVA_INIT_DIR -and (Test-Path -LiteralPath $env:EVA_INIT_DIR -PathType Container)) {
  $dlg.InitialDirectory = $env:EVA_INIT_DIR
}
try {
  if ($dlg.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {
    $picked = [System.IO.Path]::GetDirectoryName($dlg.FileName)
    if ($picked) {
      [Console]::WriteLine([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($picked)))
    }
  }
} finally {
  $dlg.Dispose()
  $form.Dispose()
}
`;
    } else {
      const filter =
        kind === 'video'
          ? 'Track Video (*.mp4;*.mov)|*.mp4;*.mov|All Files (*.*)|*.*'
          : 'Telemetry Files (*.vbo;*.csv;*.gpx)|*.vbo;*.csv;*.gpx|All Files (*.*)|*.*';
      const title = kind === 'video' ? 'Select Track Video (.MP4 / .MOV)' : 'Select Telemetry File (.vbo / .csv / .gpx)';
      psScript = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = "${title}"
$dlg.Filter = "${filter}"
$dlg.Multiselect = $false
if ($env:EVA_INIT_DIR -and (Test-Path -LiteralPath $env:EVA_INIT_DIR -PathType Container)) {
  $dlg.InitialDirectory = $env:EVA_INIT_DIR
}
try {
  if ($dlg.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::WriteLine([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($dlg.FileName)))
  }
} finally {
  $dlg.Dispose()
  $form.Dispose()
}
`;
    }

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    execFile(
      resolveWindowsPowerShell(),
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-STA', '-EncodedCommand', encoded],
      {
        encoding: 'utf8',
        timeout: 600000,
        windowsHide: true,
        env: { ...process.env, EVA_INIT_DIR: initDir || '' },
      },
      (err, stdout) => {
        if (err) {
          return reject(new Error('Failed to open Windows file dialog. You can paste file paths directly instead.'));
        }
        const b64 = String(stdout || '').trim();
        if (!b64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(b64)) return resolve(null);
        try {
          const decoded = Buffer.from(b64, 'base64').toString('utf8').trim();
          resolve(decoded || null);
        } catch {
          resolve(null);
        }
      }
    );
  });
}

function pickLinux(kind, initDir, promptOverride = null) {
  return new Promise((resolve, reject) => {
    const tool = detectLinuxDialogTool();
    if (!tool) {
      return reject(new Error('No native file dialog (zenity/kdialog) available. Paste file paths directly instead.'));
    }
    const startArg = initDir ? (initDir.endsWith('/') ? initDir : `${initDir}/`) : '';
    const folderTitle = String(promptOverride || 'Select Session Folder').replace(/[\r\n]/g, ' ');
    let args;
    if (tool === 'zenity') {
      if (kind === 'folder') {
        args = ['--file-selection', '--directory', `--title=${folderTitle}`];
      } else if (kind === 'video') {
        args = [
          '--file-selection',
          '--title=Select Track Video',
          '--file-filter=Video | *.[mM][pP]4 *.[mM][oO][vV]',
          '--file-filter=All Files | *',
        ];
      } else {
        args = [
          '--file-selection',
          '--title=Select Telemetry File',
          '--file-filter=Telemetry | *.[vV][bB][oO] *.[cC][sS][vV] *.[gG][pP][xX]',
          '--file-filter=All Files | *',
        ];
      }
      if (startArg) args.push(`--filename=${startArg}`);
    } else {
      if (kind === 'folder') {
        args = ['--getexistingdirectory', startArg || '.'];
      } else if (kind === 'video') {
        args = ['--getopenfilename', startArg || '.', '*.mp4 *.MP4 *.mov *.MOV|Video'];
      } else {
        args = ['--getopenfilename', startArg || '.', '*.vbo *.VBO *.csv *.CSV *.gpx *.GPX|Telemetry'];
      }
    }

    execFile(tool, args, { encoding: 'utf8', timeout: 600000 }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 1 && !/cannot open display|Gtk-WARNING/i.test(String(stderr || ''))) {
          return resolve(null);
        }
        return reject(new Error('Failed to open Linux file dialog.'));
      }
      const trimmed = String(stdout || '').trim();
      resolve(trimmed || null);
    });
  });
}

export async function pickNativePath(kind, stateFile = null, opts = {}) {
  const initDir =
    opts.initialDir && fs.existsSync(opts.initialDir)
      ? opts.initialDir
      : getLastPickerDir(stateFile);
  const prompt = opts.prompt || null;
  let selected = null;
  if (process.platform === 'darwin') {
    selected = await pickMacOs(kind, initDir, prompt);
  } else if (process.platform === 'win32') {
    selected = await pickWindows(kind, initDir, prompt);
  } else {
    selected = await pickLinux(kind, initDir, prompt);
  }
  if (selected && stateFile && opts.remember !== false) {
    rememberPickerDir(stateFile, selected);
  }
  return selected;
}
