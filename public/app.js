import { TelemetryEngine, formatLapTime } from '/shared/telemetry-engine.js';
import { EvaHudRenderer, BASE_THEME, resolveTheme } from '/shared/hud-renderer.js';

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
const enqueueBtn = document.getElementById('enqueueBtn');
const queueSummary = document.getElementById('queueSummary');
const clearQueueBtn = document.getElementById('clearQueueBtn');
const queueList = document.getElementById('queueList');

const renderer = new EvaHudRenderer();
const themeMap = new Map();
let currentPayload = null;
let engine = null;
let activeProjectId = '';
let inPointSec = 0;
let outPointSec = 0;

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
    // ignore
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
      exportRangeSelect.value = 'custom';
      outputNameInput.value = `EVA_${config.themeId}_Lap${lap.lapNumber}.mp4`;
      updateRangeDisplay();
      renderCurrentFrame(startVid);
      document.querySelectorAll('.lap-pill').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
    });
    lapPills.appendChild(btn);
  });
}

// ============================================================
// DECOUPLED BACKEND RENDER QUEUE (POST /api/jobs + SSE updates)
// ============================================================
const STATUS_LABELS = {
  queued: '排隊中',
  rendering: '渲染中',
  done: '已完成',
  cancelled: '已取消',
  failed: '失敗',
};

function renderQueueUI(jobs) {
  const activeCount = jobs.filter((j) => j.status === 'queued' || j.status === 'rendering').length;
  queueSummary.textContent = `渲染隊列 (${activeCount} 進行中 / 共 ${jobs.length})`;
  queueList.innerHTML = '';

  if (!jobs.length) {
    const p = document.createElement('p');
    p.className = 'queue-empty';
    p.textContent = '尚無排程任務 — 設定好樣式後點擊上方按鈕加入隊列。';
    queueList.appendChild(p);
    return;
  }

  for (const job of jobs) {
    const card = document.createElement('div');
    card.className = `job-card status-${job.status}`;

    const top = document.createElement('div');
    top.className = 'job-top';
    const nameEl = document.createElement('span');
    nameEl.className = 'job-name';
    nameEl.title = job.outputName;
    nameEl.textContent = job.outputName;
    const badge = document.createElement('span');
    badge.className = 'job-badge';
    badge.textContent = STATUS_LABELS[job.status] || job.status;
    top.append(nameEl, badge);

    const meta = document.createElement('div');
    meta.className = 'job-meta';
    const rangeSpan = document.createElement('span');
    rangeSpan.textContent = `${fmtMMSS(job.startSec)} → ${fmtMMSS(job.endSec)} (${job.codec.toUpperCase()})`;
    const themeSpan = document.createElement('span');
    themeSpan.textContent = job.themeId;
    meta.append(rangeSpan, themeSpan);

    card.append(top, meta);

    if (job.status === 'rendering' || job.status === 'queued') {
      const prog = document.createElement('progress');
      prog.max = 100;
      prog.value = job.progressPct || 0;
      card.appendChild(prog);
    }

    const actions = document.createElement('div');
    actions.className = 'job-actions';
    const stat = document.createElement('span');
    stat.className = 'job-stat';
    if (job.status === 'rendering') {
      stat.textContent = `${job.progressPct}% · ${job.fps} fps · 剩 ~${job.etaSec}s`;
    } else if (job.status === 'done') {
      const mb = (job.fileSizeBytes / (1024 * 1024)).toFixed(1);
      stat.textContent = `exports/${job.outputName} (${mb} MB)`;
    } else if (job.status === 'failed') {
      stat.textContent = job.error || '渲染失敗';
    } else if (job.status === 'queued') {
      stat.textContent = `等待中 (${job.totalFrames} 幀)`;
    } else {
      stat.textContent = '已取消';
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm';
    delBtn.textContent = job.status === 'rendering' || job.status === 'queued' ? '取消' : '移除';
    delBtn.addEventListener('click', async () => {
      await fetch(`/api/jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
    });

    actions.append(stat, delBtn);
    card.appendChild(actions);
    queueList.appendChild(card);
  }
}

function connectQueueEvents() {
  const es = new EventSource('/api/jobs/events');
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (Array.isArray(msg.jobs)) renderQueueUI(msg.jobs);
    } catch {
      // ignore
    }
  };
  es.onerror = () => {
    // EventSource auto-reconnects automatically
  };
}

async function enqueueCurrentRender() {
  if (!engine || !currentPayload) return;
  const vid = currentPayload.video;
  const rangeMode = exportRangeSelect.value;
  let startSec = 0;
  let endSec = vid.durationSec;

  if (rangeMode === 'best-lap' && currentPayload.bestLapIndex >= 0) {
    const best = currentPayload.laps[currentPayload.bestLapIndex];
    startSec = Math.max(0, engine.utcToVideoTime(best.startUtc, config.syncOffsetSec) - 1.5);
    endSec = Math.min(vid.durationSec, engine.utcToVideoTime(best.endUtc, config.syncOffsetSec) + 2.0);
  } else if (rangeMode === 'custom') {
    startSec = Math.max(0, Math.min(inPointSec, outPointSec));
    endSec = Math.min(vid.durationSec, Math.max(inPointSec, outPointSec));
  }

  // Send a compact immutable job spec JSON to backend — frontend never freezes!
  const jobSpec = {
    projectId: activeProjectId,
    themeId: config.themeId,
    themeSnapshot: structuredClone(getActiveTheme()),
    startSec,
    endSec,
    codec: codecSelect.value,
    fpsMode: fpsModeSelect.value,
    outputName: outputNameInput.value.trim() || `EVA_HUD_${Date.now()}.mp4`,
    config: structuredClone({ ...config, previewAlert: false }),
  };

  enqueueBtn.disabled = true;
  try {
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(jobSpec),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Enqueue failed');
    if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
  } catch (err) {
    alert(`無法加入渲染隊列：${err.message}`);
  } finally {
    enqueueBtn.disabled = false;
  }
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

enqueueBtn.addEventListener('click', enqueueCurrentRender);
clearQueueBtn.addEventListener('click', async () => {
  const res = await fetch('/api/jobs/clear', { method: 'POST' });
  const data = await res.json();
  if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
});

window.addEventListener('keydown', (e) => {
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
  connectQueueEvents();

  const [themesRes, projRes, jobsRes] = await Promise.all([
    fetch('/api/themes'),
    fetch('/api/projects'),
    fetch('/api/jobs'),
  ]);
  const { themes } = await themesRes.json();
  const { projects } = await projRes.json();
  const { jobs } = await jobsRes.json();

  populateThemes(themes || [BASE_THEME]);
  renderQueueUI(jobs || []);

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
