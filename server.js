import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { parseVboFile } from './lib/vbo-parser.js';
import { probeGoProVideo } from './lib/gopro-sync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(__dirname, 'public');
const THEMES_DIR = path.join(__dirname, 'themes');
const SESSIONS_DIR = path.join(__dirname, 'sessions');
const EXPORTS_DIR = path.join(WORKSPACE_ROOT, 'exports');

const PORT = Number(process.env.PORT || 4000);
const projectCache = new Map();

function loadThemesFromDisk() {
  const themes = [];
  if (!fs.existsSync(THEMES_DIR)) return themes;
  const files = fs
    .readdirSync(THEMES_DIR)
    .filter((f) => f.endsWith('.theme.json'))
    .sort((a, b) => {
      if (a.startsWith('eva00-kai')) return -1;
      if (b.startsWith('eva00-kai')) return 1;
      return a.localeCompare(b);
    });

  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(THEMES_DIR, file), 'utf8'));
      if (parsed && parsed.id && parsed.name) {
        themes.push(parsed);
      }
    } catch (err) {
      console.warn(`Skipping invalid theme file ${file}:`, err.message);
    }
  }
  return themes;
}

/**
 * Scan both `sessions/` inside this repo and the parent workspace root
 * to discover folders containing both an MP4 video and a Dragy .vbo file.
 */
function discoverProjects() {
  const projects = [];
  const seen = new Set();
  const skipDirs = new Set(['node_modules', '.git', 'eva-telemetry-studio', 'exports', 'themes', 'public']);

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
        if (/\.mp4$/i.test(ent.name)) mp4s.push(full);
        else if (/\.vbo$/i.test(ent.name)) vbos.push(full);
      }
    }
    if (mp4s.length && vbos.length) {
      const key = `${mp4s[0]}|${vbos[0]}`;
      if (seen.has(key)) return;
      seen.add(key);
      const rel = path.relative(rootBase, dir) || path.basename(dir);
      projects.push({
        id: rel.replace(/[^a-zA-Z0-9_-]/g, '_'),
        label: rel,
        mp4Path: mp4s[0],
        vboPath: vbos[0],
        mp4Name: path.basename(mp4s[0]),
        vboName: path.basename(vbos[0]),
      });
    }
  }

  if (fs.existsSync(SESSIONS_DIR)) walk(SESSIONS_DIR, SESSIONS_DIR, 0);
  walk(WORKSPACE_ROOT, WORKSPACE_ROOT, 0);
  return projects;
}

function getProjectData(projectId) {
  const projects = discoverProjects();
  const proj = projects.find((p) => p.id === projectId) || projects[0];
  if (!proj) return null;

  const cacheKey = `${proj.mp4Path}|${proj.vboPath}`;
  if (projectCache.has(cacheKey)) {
    return { project: proj, data: projectCache.get(cacheKey) };
  }

  const video = probeGoProVideo(proj.mp4Path);
  const vbo = parseVboFile(proj.vboPath);
  const payload = {
    project: proj,
    video,
    ...vbo,
  };
  projectCache.set(cacheKey, payload);
  return { project: proj, data: payload };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, limitBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function streamVideoWithRange(req, res, filePath) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    const start = match ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? parseInt(match[2], 10) : Math.min(start + 8 * 1024 * 1024 - 1, total - 1);
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/projects' && req.method === 'GET') {
    return sendJson(res, 200, { projects: discoverProjects() });
  }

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
      fs.mkdirSync(THEMES_DIR, { recursive: true });
      const outFile = path.join(THEMES_DIR, `${safeId}.theme.json`);
      fs.writeFileSync(outFile, JSON.stringify(theme, null, 2) + '\n', 'utf8');
      return sendJson(res, 200, { saved: true, theme, themes: loadThemesFromDisk() });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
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
    if (!loaded) {
      res.writeHead(404);
      return res.end('Video not found');
    }
    return streamVideoWithRange(req, res, loaded.project.mp4Path);
  }

  let relPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const safePath = path.normalize(path.join(PUBLIC_DIR, relPath));
  if (!safePath.startsWith(PUBLIC_DIR) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const ext = path.extname(safePath);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(safePath).pipe(res);
});

// WebSocket binary frame pipe -> FFmpeg VideoToolbox hardware encoder
const wss = new WebSocketServer({ server, path: '/ws/export', maxPayload: 64 * 1024 * 1024 });

wss.on('connection', (ws) => {
  let ff = null;
  let frameIndex = 0;
  let outputPath = '';
  let cancelled = false;
  let stderrLog = '';

  const cleanup = () => {
    if (ff && !ff.killed) {
      try {
        ff.stdin.end();
        ff.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    ff = null;
  };

  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      let msg;
      try {
        msg = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }

      if (msg.type === 'start') {
        const loaded = getProjectData(msg.projectId);
        if (!loaded) {
          ws.send(JSON.stringify({ type: 'error', message: 'Project not found' }));
          return;
        }
        fs.mkdirSync(EXPORTS_DIR, { recursive: true });
        const safeName = (msg.outputName || `EVA_HUD_export_${Date.now()}.mp4`)
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .replace(/(\.mp4)?$/i, '.mp4');
        outputPath = path.join(EXPORTS_DIR, safeName);

        const vid = loaded.data.video;
        const startSec = Math.max(0, Number(msg.startSec || 0));
        const endSec = Math.min(vid.durationSec, Number(msg.endSec || vid.durationSec));
        const durationSec = Math.max(0.1, endSec - startSec);
        const width = Number(msg.width || vid.width || 1920);
        const height = Number(msg.height || vid.height || 1080);
        const fpsFraction = msg.fpsFraction || vid.fpsFraction || '60000/1001';
        const useHevc = msg.codec === 'hevc';

        const videoCodecArgs = useHevc
          ? ['-c:v', 'hevc_videotoolbox', '-tag:v', 'hvc1', '-b:v', '18M', '-allow_sw', '1']
          : ['-c:v', 'h264_videotoolbox', '-b:v', '22M', '-allow_sw', '1'];

        const args = [
          '-y',
          '-ss',
          startSec.toFixed(6),
          '-t',
          durationSec.toFixed(6),
          '-i',
          loaded.project.mp4Path,
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          '-s',
          `${width}x${height}`,
          '-r',
          fpsFraction,
          '-i',
          'pipe:0',
          '-filter_complex',
          `[0:v]scale=${width}:${height}[bg];[bg][1:v]overlay=0:0:shortest=1,format=yuv420p[v]`,
          '-map',
          '[v]',
          '-map',
          '0:a?',
          ...videoCodecArgs,
          '-c:a',
          'copy',
          '-movflags',
          '+faststart',
          outputPath,
        ];

        frameIndex = 0;
        cancelled = false;
        stderrLog = '';

        ff = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
        ff.stderr.on('data', (chunk) => {
          stderrLog += chunk.toString('utf8');
          if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-8000);
        });
        ff.on('error', (err) => {
          ws.send(JSON.stringify({ type: 'error', message: `FFmpeg failed: ${err.message}` }));
        });
        ff.on('close', (code) => {
          if (cancelled) return;
          if (code === 0 && fs.existsSync(outputPath)) {
            const size = fs.statSync(outputPath).size;
            ws.send(
              JSON.stringify({
                type: 'done',
                outputPath,
                fileName: path.basename(outputPath),
                fileSizeBytes: size,
              })
            );
          } else {
            ws.send(
              JSON.stringify({
                type: 'error',
                message: `FFmpeg exited with code ${code}: ${stderrLog.slice(-400)}`,
              })
            );
          }
        });

        ws.send(JSON.stringify({ type: 'ready', outputPath }));
      } else if (msg.type === 'finish') {
        if (ff && ff.stdin.writable) {
          ff.stdin.end();
        }
      } else if (msg.type === 'cancel') {
        cancelled = true;
        cleanup();
        ws.send(JSON.stringify({ type: 'cancelled' }));
      }
      return;
    }

    if (!ff || !ff.stdin.writable) return;
    const currentFrame = frameIndex++;
    const ok = ff.stdin.write(data);
    if (ok) {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: 'ack', frame: currentFrame }));
      }
    } else {
      ff.stdin.once('drain', () => {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: 'ack', frame: currentFrame }));
        }
      });
    }
  });

  ws.on('close', () => {
    cancelled = true;
    cleanup();
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`EVA Telemetry Studio running at http://127.0.0.1:${PORT}`);
});
