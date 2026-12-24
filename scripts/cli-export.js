#!/usr/bin/env node
/**
 * Headless Chrome CLI exporter for EVA-00 Telemetry Studio.
 * Uses local macOS Google Chrome + Node 26 built-in WebSocket CDP (zero Puppeteer/Playwright bloat!).
 *
 * Usage:
 *   node scripts/cli-export.js --start 242 --end 252 --theme eva00-kai --out sample_eva00.mp4
 *   node scripts/cli-export.js --best-lap --theme nerv-tactical --out best_lap_amber.mp4
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = Number(process.env.PORT || 4000);
const CDP_PORT = 9229;

function parseArgs(argv) {
  const args = { theme: 'eva00-kai', codec: 'h264', fpsMode: 'native', out: 'EVA_HUD_sample.mp4' };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--start') args.startSec = parseFloat(argv[++i]);
    else if (k === '--end') args.endSec = parseFloat(argv[++i]);
    else if (k === '--best-lap') args.rangeMode = 'best-lap';
    else if (k === '--full') args.rangeMode = 'full';
    else if (k === '--theme') args.theme = argv[++i];
    else if (k === '--codec') args.codec = argv[++i];
    else if (k === '--fps') args.fpsMode = argv[++i];
    else if (k === '--out') args.out = argv[++i];
    else if (k === '--alert') args.previewAlert = true;
    else if (k === '--screenshot') args.screenshotPath = argv[++i];
  }
  return args;
}

async function waitForHttp(url, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
  }
  async connect() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalAsync(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    }
    return r.result?.value;
  }
  close() {
    this.ws.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv);

  // Check if studio server is already running; if not, start it for this export
  let ownServer = null;
  try {
    await fetch(`http://127.0.0.1:${PORT}/api/projects`);
  } catch {
    ownServer = spawn('node', [path.resolve(process.cwd(), 'server.js')], {
      stdio: 'ignore',
      env: { ...process.env, PORT: String(PORT) },
    });
    await waitForHttp(`http://127.0.0.1:${PORT}/api/projects`);
  }

  const userDataDir = `/tmp/eva_studio_chrome_${Date.now()}`;
  const chrome = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=1920,1080',
      '--autoplay-policy=no-user-gesture-required',
      `http://127.0.0.1:${PORT}/`,
    ],
    { stdio: 'ignore' }
  );

  try {
    const resp = await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await resp.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');

    // Wait for Studio + telemetry + video loaded
    await cdp.evalAsync(`(async () => {
      const t0 = Date.now();
      while ((!window.__EVA_STUDIO__ || !window.__EVA_STUDIO__.isReady()) && Date.now() - t0 < 20000) {
        await new Promise(r => setTimeout(r, 100));
      }
      await document.fonts.ready;
      return window.__EVA_STUDIO__?.isReady();
    })()`);

    await cdp.evalAsync(`window.__EVA_STUDIO__.setConfig(${JSON.stringify({
      theme: opts.theme,
      previewAlert: Boolean(opts.previewAlert),
    })})`);

    if (opts.screenshotPath) {
      const seekT = opts.startSec ?? 258.5;
      await cdp.evalAsync(`(async () => {
        const v = document.getElementById('videoEl');
        v.currentTime = ${seekT};
        await new Promise(r => v.addEventListener('seeked', r, { once: true }));
        window.__EVA_STUDIO__.seek(${seekT});
        await new Promise(r => setTimeout(r, 150));
      })()`);
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(opts.screenshotPath, Buffer.from(shot.data, 'base64'));
      console.log('Saved Studio screenshot:', opts.screenshotPath);
    }

    if (opts.out !== 'NONE') {
      console.log('Starting hardware-accelerated FFmpeg export...', opts);
      const result = await cdp.evalAsync(`window.__EVA_STUDIO__.runExport(${JSON.stringify({
        rangeMode: opts.rangeMode,
        startSec: opts.startSec,
        endSec: opts.endSec,
        codec: opts.codec,
        fpsMode: opts.fpsMode,
        outputName: opts.out,
      })})`);
      console.log('Export finished:', result);
    }

    cdp.close();
  } finally {
    chrome.kill('SIGTERM');
    if (ownServer) ownServer.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore lingering chrome profile lock
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
