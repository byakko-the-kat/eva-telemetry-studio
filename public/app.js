import { TelemetryEngine, formatLapTime } from './telemetry-engine.js';
import { EvaHudRenderer, BASE_THEME, resolveTheme } from './hud-renderer.js';

const STORAGE_KEY = 'eva_telemetry_studio_prefs_v1';

const videoEl = document.getElementById('videoEl');
const hudCanvas = document.getElementById('hudCanvas');
const ctx = hudCanvas.getContext('2d');

const topbarUnitChip = document.getElementById('topbarUnitChip');
const projectSelect = document.getElementById('projectSelect');
const syncBadge = document.getElementById('syncBadge');
const syncDetail = document.getElementById('syncDetail');
const playBtn = document.getElementById('playBtn');
const stepBackBtn = document.getElementById('stepBackBtn');
const stepFwdBtn = document.getElementById('stepFwdBtn');
const scrubSlider = document.getElementById('scrubSlider');
const timecodeOut = document.getElementById('timecodeOut');
const lapPills = document.getElementById('lapPills');
const markInBtn = document.getElementById('markInBtn');
const markOutBtn = document.getElementById('markOutBtn');
const rangeReadout = document.getElementById('rangeReadout');

const themeSelect = document.getElementById('themeSelect');
const importThemeBtn = document.getElementById('importThemeBtn');
const exportThemeBtn = document.getElementById('exportThemeBtn');
const themeFileInput = document.getElementById('themeFileInput');
const backdropSelect = document.getElementById('backdropSelect');
const unitNumberInput = document.getElementById('unitNumberInput');
const pilotInput = document.getElementById('pilotInput');
const trackInput = document.getElementById('trackInput');
const opacitySlider = document.getElementById('opacitySlider');
const opacityVal = document.getElementById('opacityVal');

const chkGSway = document.getElementById('chkGSway');
const gSwaySlider = document.getElementById('gSwaySlider');
const gSwayVal = document.getElementById('gSwayVal');
const chkCombatFx = document.getElementById('chkCombatFx');
const chkReticle = document.getElementById('chkReticle');

const syncSlider = document.getElementById('syncSlider');
const syncVal = document.getElementById('syncVal');
const resetSyncBtn = document.getElementById('resetSyncBtn');

const chkMagi = document.getElementById('chkMagi');
const chkMap = document.getElementById('chkMap');
const chkTelemetry = document.getElementById('chkTelemetry');
const chkAlerts = document.getElementById('chkAlerts');
const chkPreviewAlert = document.getElementById('chkPreviewAlert');
const redlineInput = document.getElementById('redlineInput');
const coolantAlertInput = document.getElementById('coolantAlertInput');

const exportRangeSelect = document.getElementById('exportRangeSelect');
const codecSelect = document.getElementById('codecSelect');
const fpsModeSelect = document.getElementById('fpsModeSelect');
const outputNameInput = document.getElementById('outputNameInput');
const exportBtn = document.getElementById('exportBtn');
const cancelExportBtn = document.getElementById('cancelExportBtn');
const exportProgressWrap = document.getElementById('exportProgressWrap');
const exportProgressBar = document.getElementById('exportProgressBar');
const exportStatusText = document.getElementById('exportStatusText');

const renderer = new EvaHudRenderer();
const themeMap = new Map();
let currentPayload = null;
let engine = null;
let activeProjectId = '';
let inPointSec = 0;
let outPointSec = 0;
let activeExportWs = null;
let exportCancelled = false;
let isExporting = false;

function setExportLocked(locked) {
  isExporting = locked;
  document.body.classList.toggle('is-exporting', locked);
  const controls = document.querySelectorAll(
    '.topbar-controls select, .topbar-controls button, .transport-bar button, .transport-bar input, .inspector input, .inspector select, .inspector button'
  );
  controls.forEach((el) => {
    if (el === cancelExportBtn) return;
    el.disabled = locked;
  });
  cancelExportBtn.hidden = !locked;
  cancelExportBtn.disabled = false;
}

const savedPrefs = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
})();

const config = {
  themeId: savedPrefs.themeId || 'eva00-kai',
  backdrop: savedPrefs.backdrop || 'none',
  unitNumber: savedPrefs.unitNumber || '00',
  pilotLabel: savedPrefs.pilotLabel || 'EVA-00 零號機 // PILOT',
  trackLabel: '',
  opacity: savedPrefs.opacity ?? 0.95,
  gSwayEnabled: savedPrefs.gSwayEnabled ?? true,
  gSwayIntensity: savedPrefs.gSwayIntensity ?? 100,
  combatFx: savedPrefs.combatFx ?? true,
  showReticle: savedPrefs.showReticle ?? true,
  syncOffsetSec: 0,
  showMagi: true,
  showMap: true,
  showTelemetry: true,
  showAlerts: true,
  previewAlert: false,
  redlineRpm: savedPrefs.redlineRpm ?? 6350,
  coolantWarnC: 100,
  coolantAlertC: savedPrefs.coolantAlertC ?? 105,
};

function savePrefs() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        themeId: config.themeId,
        backdrop: config.backdrop,
        unitNumber: config.unitNumber,
        pilotLabel: config.pilotLabel,
        opacity: config.opacity,
        gSwayEnabled: config.gSwayEnabled,
        gSwayIntensity: config.gSwayIntensity,
        combatFx: config.combatFx,
        showReticle: config.showReticle,
        redlineRpm: config.redlineRpm,
        coolantAlertC: config.coolantAlertC,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function getActiveTheme() {
  return themeMap.get(config.themeId) || BASE_THEME;
}

function syncRangeCss(slider) {
  slider.style.setProperty('--attr-min', slider.min || 0);
  slider.style.setProperty('--attr-max', slider.max || 100);
  slider.style.setProperty('--control-value', slider.value);
}

function fmtMMSS(sec) {
  const s = Math.max(0, sec || 0);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

function updateRangeDisplay() {
  rangeReadout.textContent = `IN ${fmtMMSS(inPointSec)} — OUT ${fmtMMSS(outPointSec)}`;
}

function renderCurrentFrame(videoTime = videoEl.currentTime) {
  if (!engine || !currentPayload) return;
  const sample = engine.sampleAtVideoTime(videoTime, config.syncOffsetSec);
  renderer.render(ctx, sample, currentPayload.track, config, getActiveTheme());

  const dur = currentPayload.video.durationSec || videoEl.duration || 0;
  timecodeOut.textContent = `${fmtMMSS(videoTime)} / ${fmtMMSS(dur)}`;

  if (!scrubSlider.matches(':active')) {
    scrubSlider.value = String(videoTime);
    syncRangeCss(scrubSlider);
  }
}

function startRenderLoop() {
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const onFrame = (_now, metadata) => {
      renderCurrentFrame(metadata.mediaTime);
      videoEl.requestVideoFrameCallback(onFrame);
    };
    videoEl.requestVideoFrameCallback(onFrame);
  } else {
    const tick = () => {
      if (!videoEl.paused) renderCurrentFrame(videoEl.currentTime);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

function populateThemes(themes) {
  themeMap.clear();
  themeSelect.innerHTML = '';
  for (const t of themes) {
    themeMap.set(t.id, t);
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.name;
    themeSelect.appendChild(opt);
  }
  if (!themeMap.has(config.themeId) && themes.length) {
    config.themeId = themes[0].id;
  }
  themeSelect.value = config.themeId;
}

function applyThemeSelection(themeId, updateDefaults = false) {
  config.themeId = themeId;
  const t = resolveTheme(getActiveTheme());
  if (updateDefaults) {
    config.unitNumber = t.unitNumber;
    unitNumberInput.value = config.unitNumber;
    topbarUnitChip.textContent = config.unitNumber;
    config.showReticle = Boolean(t.chrome.showReticle);
    chkReticle.checked = config.showReticle;
    // Only auto-replace pilotLabel if user hasn't entered a custom name yet
    if (!savedPrefs.pilotLabel || pilotInput.value.includes('// PILOT') || pilotInput.value.includes('// DRIVER')) {
      config.pilotLabel = t.defaultPilotLabel;
      pilotInput.value = config.pilotLabel;
    }
  }
  savePrefs();
  renderCurrentFrame();
}

function renderLapPills() {
  lapPills.innerHTML = '';
  if (!engine || !currentPayload) return;

  const laps = currentPayload.laps || [];
  const bestIdx = currentPayload.bestLapIndex;

  laps.forEach((lap, idx) => {
    const startVid = Math.max(0, engine.utcToVideoTime(lap.startUtc, config.syncOffsetSec));
    const endVid = Math.min(
      currentPayload.video.durationSec,
      engine.utcToVideoTime(lap.endUtc, config.syncOffsetSec)
    );
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `lap-pill${idx === bestIdx ? ' best' : ''}`;
    btn.textContent = `Lap ${lap.lapNumber} · ${formatLapTime(lap.durationSec)}${idx === bestIdx ? ' ★' : ''}`;
    btn.addEventListener('click', () => {
      videoEl.currentTime = startVid;
      inPointSec = Math.max(0, startVid - 1.5);
      outPointSec = Math.min(currentPayload.video.durationSec, endVid + 2.0);
      updateRangeDisplay();
      renderCurrentFrame(startVid);
      document.querySelectorAll('.lap-pill').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
    });
    lapPills.appendChild(btn);
  });
}

async function loadProject(projectId) {
  syncBadge.textContent = '解析中...';
  const res = await fetch(`/api/telemetry?project=${encodeURIComponent(projectId)}`);
  if (!res.ok) {
    syncBadge.textContent = '載入失敗';
    return;
  }
  const data = await res.json();
  currentPayload = data;
  activeProjectId = data.project.id;
  engine = new TelemetryEngine(data);

  config.trackLabel = data.track.shortName || data.track.name;
  trackInput.value = config.trackLabel;

  const autoDelta = (data.video.videoStartUtcSec - data.meta.startUtcSec).toFixed(2);
  syncBadge.textContent =
    data.video.syncMethod === 'gopro-gps9'
      ? `GPS9 自動同步 (${Number(autoDelta) >= 0 ? '+' : ''}${autoDelta}s)`
      : `手動同步模式`;
  syncDetail.textContent = `影片起始 UTC ${data.video.videoStartUtcSec?.toFixed(2) ?? 'N/A'}s · Dragy 20Hz (${data.meta.sampleCount} 點) · 偵測到 ${data.laps.length} 圈`;

  scrubSlider.max = String(data.video.durationSec);
  syncRangeCss(scrubSlider);

  if (data.bestLapIndex >= 0) {
    const best = data.laps[data.bestLapIndex];
    inPointSec = Math.max(0, engine.utcToVideoTime(best.startUtc, 0) - 1.5);
    outPointSec = Math.min(data.video.durationSec, engine.utcToVideoTime(best.endUtc, 0) + 2.0);
  } else {
    inPointSec = 0;
    outPointSec = data.video.durationSec;
  }
  updateRangeDisplay();
  renderLapPills();

  videoEl.src = `/api/video?project=${encodeURIComponent(activeProjectId)}`;
  await new Promise((resolve) => {
    videoEl.addEventListener('loadeddata', resolve, { once: true });
  });

  const initialJump = data.bestLapIndex >= 0 ? inPointSec + 2.0 : Math.min(180, data.video.durationSec / 2);
  videoEl.currentTime = initialJump;
  videoEl.addEventListener('seeked', () => renderCurrentFrame(videoEl.currentTime), { once: true });
  renderCurrentFrame(initialJump);
}

async function runExport(overrideOpts = null) {
  if (!engine || !currentPayload || isExporting) return;

  // Pause live preview playback & freeze all UI controls immediately at click time
  videoEl.pause();
  setExportLocked(true);

  // Capture immutable deep snapshots so ZERO frontend mutations can ever affect an active render
  const frozenProjectId = activeProjectId;
  const frozenEngine = engine;
  const frozenVideo = structuredClone(currentPayload.video);
  const frozenTrack = structuredClone(currentPayload.track);
  const frozenLaps = structuredClone(currentPayload.laps || []);
  const frozenBestLapIndex = currentPayload.bestLapIndex;
  const frozenTheme = Object.freeze(structuredClone(getActiveTheme()));
  const frozenConfig = Object.freeze(
    structuredClone({
      ...config,
      // Never bake UI-only "Preview Emergency Alert" into exported MP4s unless explicitly requested by CLI
      previewAlert: Boolean(overrideOpts?.previewAlert),
    })
  );
  const exportRenderer = new EvaHudRenderer();

  const rangeMode = overrideOpts?.rangeMode || exportRangeSelect.value;
  let startSec = 0;
  let endSec = frozenVideo.durationSec;

  if (overrideOpts?.startSec !== undefined && overrideOpts?.endSec !== undefined) {
    startSec = overrideOpts.startSec;
    endSec = overrideOpts.endSec;
  } else if (rangeMode === 'best-lap' && frozenBestLapIndex >= 0) {
    const best = frozenLaps[frozenBestLapIndex];
    startSec = Math.max(0, frozenEngine.utcToVideoTime(best.startUtc, frozenConfig.syncOffsetSec) - 1.5);
    endSec = Math.min(frozenVideo.durationSec, frozenEngine.utcToVideoTime(best.endUtc, frozenConfig.syncOffsetSec) + 2.0);
  } else if (rangeMode === 'custom') {
    startSec = Math.max(0, Math.min(inPointSec, outPointSec));
    endSec = Math.min(frozenVideo.durationSec, Math.max(inPointSec, outPointSec));
  }

  const use30 = (overrideOpts?.fpsMode || fpsModeSelect.value) === '30';
  const fps = use30 ? 30 : frozenVideo.fps;
  const fpsFraction = use30 ? '30/1' : frozenVideo.fpsFraction;
  const totalFrames = Math.max(1, Math.ceil((endSec - startSec) * fps));
  const codec = overrideOpts?.codec || codecSelect.value;
  const outputName = overrideOpts?.outputName || outputNameInput.value.trim() || 'EVA_HUD_Export.mp4';

  const offCanvas = document.createElement('canvas');
  offCanvas.width = frozenVideo.width || 1920;
  offCanvas.height = frozenVideo.height || 1080;
  const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });

  exportProgressWrap.hidden = false;
  exportProgressBar.value = 0;
  exportStatusText.textContent = `已鎖定設定 · 連線本機 FFmpeg 硬體編碼器 (${totalFrames} 幀)...`;
  exportCancelled = false;

  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${wsProto}//${location.host}/ws/export`);
  activeExportWs = ws;

  return new Promise((resolve, reject) => {
    let settled = false;
    let ackedFrame = -1;
    let ackWaiter = null;

    const finishUnlock = () => {
      activeExportWs = null;
      setExportLocked(false);
    };

    const waitForDrain = (sentFrame) =>
      new Promise((res) => {
        if (sentFrame - ackedFrame < 2 || exportCancelled) return res();
        ackWaiter = () => {
          if (sentFrame - ackedFrame < 2 || exportCancelled) {
            ackWaiter = null;
            res();
          }
        };
      });

    ws.addEventListener('open', () => {
      ws.send(
        JSON.stringify({
          type: 'start',
          projectId: frozenProjectId,
          startSec,
          endSec,
          width: offCanvas.width,
          height: offCanvas.height,
          fpsFraction,
          codec,
          outputName,
        })
      );
    });

    ws.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      exportStatusText.textContent = '錯誤：WebSocket 連線中斷。';
      finishUnlock();
      reject(new Error('WebSocket connection error'));
    });

    ws.addEventListener('close', () => {
      if (settled) return;
      settled = true;
      if (!exportCancelled) exportStatusText.textContent = '導出連線已關閉。';
      finishUnlock();
      resolve({ cancelled: true });
    });

    ws.addEventListener('message', async (ev) => {
      const msg = JSON.parse(ev.data);

      if (msg.type === 'ready') {
        const tStart = performance.now();
        for (let i = 0; i < totalFrames; i++) {
          if (exportCancelled || ws.readyState !== WebSocket.OPEN) break;
          const tVid = startSec + i / fps;
          const sample = frozenEngine.sampleAtVideoTime(tVid, frozenConfig.syncOffsetSec);
          exportRenderer.render(offCtx, sample, frozenTrack, frozenConfig, frozenTheme);
          const img = offCtx.getImageData(0, 0, offCanvas.width, offCanvas.height);
          ws.send(img.data.buffer);
          await waitForDrain(i);

          if (i % 10 === 0 || i === totalFrames - 1) {
            const pct = ((i + 1) / totalFrames) * 100;
            const elapsed = Math.max(0.1, (performance.now() - tStart) / 1000);
            const curFps = (i + 1) / elapsed;
            const eta = (totalFrames - i - 1) / Math.max(0.1, curFps);
            exportProgressBar.value = pct;
            exportStatusText.textContent = `鎖定渲染中 ${i + 1}/${totalFrames} (${pct.toFixed(1)}%) · ${curFps.toFixed(1)} fps · 剩餘 ~${eta.toFixed(0)}s`;
          }
        }
        if (!exportCancelled && ws.readyState === WebSocket.OPEN) {
          exportStatusText.textContent = 'FFmpeg 正在封裝 MP4 與音軌...';
          ws.send(JSON.stringify({ type: 'finish' }));
        }
      } else if (msg.type === 'ack') {
        ackedFrame = msg.frame;
        if (ackWaiter) ackWaiter();
      } else if (msg.type === 'done') {
        settled = true;
        exportProgressBar.value = 100;
        const mb = (msg.fileSizeBytes / (1024 * 1024)).toFixed(1);
        exportStatusText.textContent = `導出完成！${msg.fileName} (${mb} MB) → exports/`;
        finishUnlock();
        ws.close();
        resolve(msg);
      } else if (msg.type === 'cancelled') {
        settled = true;
        exportStatusText.textContent = '已取消導出。';
        finishUnlock();
        ws.close();
        resolve({ cancelled: true });
      } else if (msg.type === 'error') {
        settled = true;
        exportStatusText.textContent = `錯誤：${msg.message}`;
        finishUnlock();
        ws.close();
        reject(new Error(msg.message));
      }
    });
  });
}

// CLI headless hook
window.__EVA_STUDIO__ = {
  isReady: () => Boolean(engine && currentPayload && themeMap.size > 0),
  setConfig: (patch) => {
    if (patch.theme && !patch.themeId) patch.themeId = patch.theme;
    Object.assign(config, patch);
    if (patch.themeId && themeMap.has(patch.themeId)) {
      themeSelect.value = patch.themeId;
      const t = resolveTheme(getActiveTheme());
      if (!patch.unitNumber) config.unitNumber = t.unitNumber;
      if (!patch.pilotLabel) config.pilotLabel = t.defaultPilotLabel;
    }
    renderCurrentFrame(videoEl.currentTime);
  },
  seek: (sec) => {
    videoEl.currentTime = sec;
    renderCurrentFrame(sec);
  },
  runExport,
};

// Event bindings
playBtn.addEventListener('click', () => (videoEl.paused ? videoEl.play() : videoEl.pause()));
videoEl.addEventListener('play', () => (playBtn.textContent = '❚❚ 暫停'));
videoEl.addEventListener('pause', () => {
  playBtn.textContent = '▶ 播放';
  renderCurrentFrame(videoEl.currentTime);
});
videoEl.addEventListener('seeked', () => renderCurrentFrame(videoEl.currentTime));

stepBackBtn.addEventListener('click', () => {
  videoEl.pause();
  const dt = 1 / (currentPayload?.video?.fps || 60);
  videoEl.currentTime = Math.max(0, videoEl.currentTime - dt);
});
stepFwdBtn.addEventListener('click', () => {
  videoEl.pause();
  const dt = 1 / (currentPayload?.video?.fps || 60);
  videoEl.currentTime = Math.min(videoEl.duration || 9999, videoEl.currentTime + dt);
});

scrubSlider.addEventListener('input', () => {
  syncRangeCss(scrubSlider);
  videoEl.currentTime = parseFloat(scrubSlider.value);
  renderCurrentFrame(videoEl.currentTime);
});

markInBtn.addEventListener('click', () => {
  inPointSec = videoEl.currentTime;
  exportRangeSelect.value = 'custom';
  updateRangeDisplay();
});
markOutBtn.addEventListener('click', () => {
  outPointSec = videoEl.currentTime;
  exportRangeSelect.value = 'custom';
  updateRangeDisplay();
});

themeSelect.addEventListener('change', () => applyThemeSelection(themeSelect.value, true));

importThemeBtn.addEventListener('click', () => themeFileInput.click());
themeFileInput.addEventListener('change', async () => {
  const file = themeFileInput.files?.[0];
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    const resp = await fetch('/api/themes/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(json),
    });
    const result = await resp.json();
    if (!resp.ok) throw new Error(result.error || 'Import failed');
    populateThemes(result.themes);
    applyThemeSelection(result.theme.id, true);
  } catch (err) {
    alert(`主題匯入失敗：${err.message}`);
  } finally {
    themeFileInput.value = '';
  }
});

exportThemeBtn.addEventListener('click', () => {
  const theme = resolveTheme(getActiveTheme());
  const blob = new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${theme.id}.theme.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

backdropSelect.addEventListener('change', () => {
  config.backdrop = backdropSelect.value;
  savePrefs();
  renderCurrentFrame();
});

unitNumberInput.addEventListener('input', () => {
  config.unitNumber = unitNumberInput.value.toUpperCase() || '00';
  topbarUnitChip.textContent = config.unitNumber;
  savePrefs();
  renderCurrentFrame();
});

pilotInput.addEventListener('input', () => {
  config.pilotLabel = pilotInput.value;
  savePrefs();
  renderCurrentFrame();
});

trackInput.addEventListener('input', () => {
  config.trackLabel = trackInput.value;
  renderCurrentFrame();
});

opacitySlider.addEventListener('input', () => {
  syncRangeCss(opacitySlider);
  config.opacity = parseInt(opacitySlider.value, 10) / 100;
  opacityVal.textContent = `${opacitySlider.value}%`;
  savePrefs();
  renderCurrentFrame();
});

chkGSway.addEventListener('change', () => {
  config.gSwayEnabled = chkGSway.checked;
  savePrefs();
  renderCurrentFrame();
});

gSwaySlider.addEventListener('input', () => {
  syncRangeCss(gSwaySlider);
  config.gSwayIntensity = parseInt(gSwaySlider.value, 10);
  gSwayVal.textContent = `${config.gSwayIntensity}%`;
  savePrefs();
  renderCurrentFrame();
});

chkCombatFx.addEventListener('change', () => {
  config.combatFx = chkCombatFx.checked;
  savePrefs();
  renderCurrentFrame();
});

chkReticle.addEventListener('change', () => {
  config.showReticle = chkReticle.checked;
  savePrefs();
  renderCurrentFrame();
});

function setSyncOffset(sec) {
  const clamped = Math.max(-2.0, Math.min(2.0, Math.round(sec * 1000) / 1000));
  config.syncOffsetSec = clamped;
  syncSlider.value = String(clamped);
  syncRangeCss(syncSlider);
  syncVal.textContent = `${clamped >= 0 ? '+' : ''}${clamped.toFixed(3)}s`;
  renderCurrentFrame();
}

syncSlider.addEventListener('input', () => setSyncOffset(parseFloat(syncSlider.value)));
resetSyncBtn.addEventListener('click', () => setSyncOffset(0));
document.querySelectorAll('[data-nudge]').forEach((btn) => {
  btn.addEventListener('click', () => setSyncOffset(config.syncOffsetSec + parseFloat(btn.dataset.nudge)));
});

chkMagi.addEventListener('change', () => {
  config.showMagi = chkMagi.checked;
  renderCurrentFrame();
});
chkMap.addEventListener('change', () => {
  config.showMap = chkMap.checked;
  renderCurrentFrame();
});
chkTelemetry.addEventListener('change', () => {
  config.showTelemetry = chkTelemetry.checked;
  renderCurrentFrame();
});
chkAlerts.addEventListener('change', () => {
  config.showAlerts = chkAlerts.checked;
  renderCurrentFrame();
});
chkPreviewAlert.addEventListener('change', () => {
  config.previewAlert = chkPreviewAlert.checked;
  renderCurrentFrame();
});
redlineInput.addEventListener('input', () => {
  config.redlineRpm = parseInt(redlineInput.value, 10) || 6350;
  savePrefs();
  renderCurrentFrame();
});
coolantAlertInput.addEventListener('input', () => {
  config.coolantAlertC = parseInt(coolantAlertInput.value, 10) || 105;
  savePrefs();
  renderCurrentFrame();
});

exportBtn.addEventListener('click', () => runExport().catch(console.error));
cancelExportBtn.addEventListener('click', () => {
  exportCancelled = true;
  if (activeExportWs && activeExportWs.readyState === WebSocket.OPEN) {
    activeExportWs.send(JSON.stringify({ type: 'cancel' }));
  }
});

window.addEventListener('keydown', (e) => {
  if (isExporting) return;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    playBtn.click();
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault();
    stepBackBtn.click();
  } else if (e.code === 'ArrowRight') {
    e.preventDefault();
    stepFwdBtn.click();
  }
});

async function init() {
  // Restore saved local preferences into form controls
  backdropSelect.value = config.backdrop;
  unitNumberInput.value = config.unitNumber;
  topbarUnitChip.textContent = config.unitNumber;
  pilotInput.value = config.pilotLabel;
  opacitySlider.value = String(Math.round(config.opacity * 100));
  opacityVal.textContent = `${opacitySlider.value}%`;
  chkGSway.checked = config.gSwayEnabled;
  gSwaySlider.value = String(config.gSwayIntensity);
  gSwayVal.textContent = `${config.gSwayIntensity}%`;
  chkCombatFx.checked = config.combatFx;
  chkReticle.checked = config.showReticle;
  redlineInput.value = String(config.redlineRpm);
  coolantAlertInput.value = String(config.coolantAlertC);

  syncRangeCss(opacitySlider);
  syncRangeCss(gSwaySlider);
  syncRangeCss(syncSlider);
  syncRangeCss(scrubSlider);
  startRenderLoop();

  // Load pluggable themes + auto-discovered projects in parallel
  const [themesRes, projRes] = await Promise.all([fetch('/api/themes'), fetch('/api/projects')]);
  const { themes } = await themesRes.json();
  const { projects } = await projRes.json();

  populateThemes(themes || [BASE_THEME]);

  projectSelect.innerHTML = '';
  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.label} (${p.mp4Name})`;
    projectSelect.appendChild(opt);
  }
  projectSelect.addEventListener('change', () => loadProject(projectSelect.value));

  if (projects.length > 0) {
    await loadProject(projects[0].id);
  } else {
    syncBadge.textContent = '未找到 MP4 + VBO 檔案';
  }
}

init();
