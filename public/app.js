import { TelemetryEngine, formatLapTime } from '/shared/telemetry-engine.js';
import { EvaHudRenderer, BASE_THEME, resolveTheme } from '/shared/hud-renderer.js';
import { VisorWarpGL } from '/visor-warp.js';

const STORAGE_KEY = 'eva_telemetry_studio_prefs_v2';

const videoEl = document.getElementById('videoEl');
const hudCanvas = document.getElementById('hudCanvas');
// Preview runs at crisp 1280x720 (2.25x faster WebGL texture upload & 2D raster at 60fps);
// Backend Skia Render Queue always renders full native 1920x1080!
const hudSourceCanvas = document.createElement('canvas');
hudSourceCanvas.width = 1280;
hudSourceCanvas.height = 720;
const ctx = hudSourceCanvas.getContext('2d', { alpha: true });
const visorGl = new VisorWarpGL(hudCanvas);
const fallback2dCtx = visorGl.ready ? null : hudCanvas.getContext('2d');

const topbarUnitChip = document.getElementById('topbarUnitChip');
const projectSelect = document.getElementById('projectSelect');
const syncBadge = document.getElementById('syncBadge');
const syncDetail = document.getElementById('syncDetail');
const topbarQueuePill = document.getElementById('topbarQueuePill');
const topbarQueueText = document.getElementById('topbarQueueText');
const tabQueueCount = document.getElementById('tabQueueCount');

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
const chkVisorCurve = document.getElementById('chkVisorCurve');
const visorCurveSlider = document.getElementById('visorCurveSlider');
const visorCurveVal = document.getElementById('visorCurveVal');
const chkVisorCA = document.getElementById('chkVisorCA');
const visorCASlider = document.getElementById('visorCASlider');
const visorCAVal = document.getElementById('visorCAVal');
const chkCombatFx = document.getElementById('chkCombatFx');
const chkApexFx = document.getElementById('chkApexFx');
const chkShiftFx = document.getElementById('chkShiftFx');
const chkLapHoldFx = document.getElementById('chkLapHoldFx');
const chkBootIntro = document.getElementById('chkBootIntro');
const chkOutroCard = document.getElementById('chkOutroCard');
const chkReticle = document.getElementById('chkReticle');
const chkSpatialMap3d = document.getElementById('chkSpatialMap3d');
const chkSpatialDepthGhost = document.getElementById('chkSpatialDepthGhost');

const hudScaleSlider = document.getElementById('hudScaleSlider');
const hudScaleVal = document.getElementById('hudScaleVal');
const topOffsetSlider = document.getElementById('topOffsetSlider');
const topOffsetVal = document.getElementById('topOffsetVal');
const bottomOffsetSlider = document.getElementById('bottomOffsetSlider');
const bottomOffsetVal = document.getElementById('bottomOffsetVal');
const sideInsetSlider = document.getElementById('sideInsetSlider');
const sideInsetVal = document.getElementById('sideInsetVal');
const resetMountBtn = document.getElementById('resetMountBtn');
const mountPresetBtns = [...document.querySelectorAll('.preset-btn[data-mount]')];

const openImportBtn = document.getElementById('openImportBtn');
const importDialog = document.getElementById('importDialog');
const closeImportBtn = document.getElementById('closeImportBtn');
const cancelImportBtn = document.getElementById('cancelImportBtn');
const pickFolderBtn = document.getElementById('pickFolderBtn');
const pickVideoBtn = document.getElementById('pickVideoBtn');
const pickTelemetryBtn = document.getElementById('pickTelemetryBtn');
const importMp4Input = document.getElementById('importMp4Input');
const importVboInput = document.getElementById('importVboInput');
const importLabelInput = document.getElementById('importLabelInput');
const importError = document.getElementById('importError');
const confirmImportBtn = document.getElementById('confirmImportBtn');

const syncSlider = document.getElementById('syncSlider');
const syncVal = document.getElementById('syncVal');
const resetSyncBtn = document.getElementById('resetSyncBtn');

const chkMagi = document.getElementById('chkMagi');
const chkMap = document.getElementById('chkMap');
const chkTelemetry = document.getElementById('chkTelemetry');
const chkThermalMap = document.getElementById('chkThermalMap');
const chkSectors = document.getElementById('chkSectors');
const chkAlerts = document.getElementById('chkAlerts');
const chkPreviewAlert = document.getElementById('chkPreviewAlert');
const chkPreviewOutro = document.getElementById('chkPreviewOutro');
const redlineInput = document.getElementById('redlineInput');
const coolantWarnInput = document.getElementById('coolantWarnInput');
const coolantAlertInput = document.getElementById('coolantAlertInput');

const exportRangeSelect = document.getElementById('exportRangeSelect');
const codecSelect = document.getElementById('codecSelect');
const fpsModeSelect = document.getElementById('fpsModeSelect');
const outputNameInput = document.getElementById('outputNameInput');
const enqueueBtn = document.getElementById('enqueueBtn');
const footerSummary = document.getElementById('footerSummary');
const footerToast = document.getElementById('footerToast');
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

// Migrate v1 saved prefs seamlessly if present (guard against JSON "null" or primitives)
const savedPrefs = (() => {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem('eva_telemetry_studio_prefs_v1') ||
        '{}'
    );
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
})();

let pilotCustomized = Boolean(
  savedPrefs.pilotCustomized ||
    (savedPrefs.pilotLabel &&
      !String(savedPrefs.pilotLabel).includes('// PILOT') &&
      !String(savedPrefs.pilotLabel).includes('// DRIVER'))
);

const MOUNT_PRESETS = {
  helmet: { hudScale: 100, topOffsetY: 0, bottomOffsetY: 0, sideInsetX: 0 },
  headrest: { hudScale: 96, topOffsetY: 14, bottomOffsetY: -22, sideInsetX: 18 },
  windshield: { hudScale: 92, topOffsetY: -18, bottomOffsetY: 22, sideInsetX: -12 },
};

const config = {
  themeId: savedPrefs.themeId || 'eva00-kai',
  backdrop: savedPrefs.backdrop || 'none',
  unitNumber: savedPrefs.unitNumber || '00',
  pilotLabel: savedPrefs.pilotLabel || 'EVA-00 零號機 // PILOT',
  trackLabel: '',
  opacity: savedPrefs.opacity ?? 0.95,
  mountPreset: savedPrefs.mountPreset || 'helmet',
  hudScale: savedPrefs.hudScale ?? 100,
  topOffsetY: savedPrefs.topOffsetY ?? 0,
  bottomOffsetY: savedPrefs.bottomOffsetY ?? 0,
  sideInsetX: savedPrefs.sideInsetX ?? 0,
  gSwayEnabled: savedPrefs.gSwayEnabled ?? true,
  gSwayIntensity: savedPrefs.gSwayIntensity ?? 100,
  visorCurveEnabled: savedPrefs.visorCurveEnabled ?? true,
  visorCurve: savedPrefs.visorCurve ?? 55,
  visorCAEnabled: savedPrefs.visorCAEnabled ?? true,
  visorCA: savedPrefs.visorCA ?? 55,
  combatFx: savedPrefs.combatFx ?? true,
  apexFx: savedPrefs.apexFx ?? true,
  shiftFx: savedPrefs.shiftFx ?? true,
  lapHoldFx: savedPrefs.lapHoldFx ?? true,
  bootIntro: savedPrefs.bootIntro ?? true,
  outroCard: savedPrefs.outroCard ?? true,
  showReticle: savedPrefs.showReticle ?? true,
  spatialMap3d: savedPrefs.spatialMap3d ?? true,
  spatialDepthGhost: savedPrefs.spatialDepthGhost ?? true,
  syncOffsetSec: 0,
  showMagi: true,
  showMap: true,
  showTelemetry: true,
  thermalMap: savedPrefs.thermalMap ?? true,
  showSectors: savedPrefs.showSectors ?? true,
  showAlerts: true,
  previewAlert: false,
  previewAlertProgress: 0,
  previewOutro: false,
  previewOutroProgress: 0,
  clipSummary: null,
  redlineRpm: savedPrefs.redlineRpm ?? 6350,
  coolantWarnC: savedPrefs.coolantWarnC ?? 98,
  coolantAlertC: savedPrefs.coolantAlertC ?? 105,
};

let savePrefsTimer = null;
function flushSavePrefs() {
  if (savePrefsTimer !== null) {
    clearTimeout(savePrefsTimer);
    savePrefsTimer = null;
  }
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        themeId: config.themeId,
        backdrop: config.backdrop,
        unitNumber: config.unitNumber,
        pilotLabel: config.pilotLabel,
        pilotCustomized,
        opacity: config.opacity,
        mountPreset: config.mountPreset,
        hudScale: config.hudScale,
        topOffsetY: config.topOffsetY,
        bottomOffsetY: config.bottomOffsetY,
        sideInsetX: config.sideInsetX,
        gSwayEnabled: config.gSwayEnabled,
        gSwayIntensity: config.gSwayIntensity,
        visorCurveEnabled: config.visorCurveEnabled,
        visorCurve: config.visorCurve,
        visorCAEnabled: config.visorCAEnabled,
        visorCA: config.visorCA,
        combatFx: config.combatFx,
        apexFx: config.apexFx,
        shiftFx: config.shiftFx,
        lapHoldFx: config.lapHoldFx,
        bootIntro: config.bootIntro,
        outroCard: config.outroCard,
        showReticle: config.showReticle,
        spatialMap3d: config.spatialMap3d,
        spatialDepthGhost: config.spatialDepthGhost,
        thermalMap: config.thermalMap,
        showSectors: config.showSectors,
        redlineRpm: config.redlineRpm,
        coolantWarnC: config.coolantWarnC,
        coolantAlertC: config.coolantAlertC,
      })
    );
  } catch {
    // ignore
  }
}

function savePrefs() {
  if (savePrefsTimer !== null) clearTimeout(savePrefsTimer);
  savePrefsTimer = setTimeout(flushSavePrefs, 250);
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
  rangeReadout.textContent = `${fmtMMSS(inPointSec)} → ${fmtMMSS(outPointSec)}`;
  updateFooterSummary();
}

function computeSelectedExportRange() {
  if (!engine || !currentPayload) return { startSec: 0, endSec: 0 };
  const vid = currentPayload.video;
  const rangeMode = exportRangeSelect.value;
  let startSec = 0;
  let endSec = vid.durationSec;
  if (rangeMode === 'best-lap' && currentPayload.bestLapIndex >= 0) {
    const best = currentPayload.laps[currentPayload.bestLapIndex];
    startSec = Math.max(0, engine.utcToVideoTime(best.startUtc, config.syncOffsetSec) - 1.5);
    endSec = Math.min(vid.durationSec, engine.utcToVideoTime(best.endUtc, config.syncOffsetSec) + 4.5);
  } else if (rangeMode === 'custom') {
    startSec = Math.max(0, Math.min(inPointSec, outPointSec));
    endSec = Math.min(vid.durationSec, Math.max(inPointSec, outPointSec));
  }
  return { startSec, endSec };
}

function refreshPreviewClipSummary() {
  if (!engine || !currentPayload) return;
  const { startSec, endSec } = computeSelectedExportRange();
  config.clipSummary = engine.computeClipStats(startSec, endSec, config.syncOffsetSec);
}

function updateFooterSummary() {
  refreshPreviewClipSummary();
  const rangeTxt =
    exportRangeSelect.value === 'best-lap'
      ? '最佳單圈'
      : exportRangeSelect.value === 'custom'
        ? `${fmtMMSS(inPointSec)}→${fmtMMSS(outPointSec)}`
        : '完整影片';
  const codecTxt = codecSelect.value === 'hevc' ? 'HEVC' : 'H.264';
  const nativeFps = currentPayload?.video?.fps;
  const nativeFpsStr = nativeFps ? `${nativeFps.toFixed(2).replace(/\.00$/, '')}fps` : '原生幀率';
  const fpsTxt = fpsModeSelect.value === '30' ? '30fps' : nativeFpsStr;
  footerSummary.textContent = `${rangeTxt} · ${codecTxt} ${fpsTxt}`;
  if (config.previewOutro && videoEl.paused) {
    scheduleRender();
  }
}

// Tab switching
function activateTab(tabName) {
  document.querySelectorAll('.dock-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-pane').forEach((pane) => {
    const active = pane.dataset.pane === tabName;
    pane.classList.toggle('active', active);
    pane.hidden = !active;
  });
}

document.querySelectorAll('.dock-tab').forEach((btn) => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});
topbarQueuePill.addEventListener('click', () => activateTab('queue'));

let lastScrubSyncSec = -1;
let lastTimecodePaintMs = 0;
let lastActiveLapPill = -1;
let isScrubbing = false;
let pendingRenderRaf = null;
let pendingRenderTime = null;
const lapPillMap = new Map();

function scheduleRender(videoTime = null) {
  pendingRenderTime = videoTime;
  if (pendingRenderRaf !== null) return;
  pendingRenderRaf = requestAnimationFrame(() => {
    pendingRenderRaf = null;
    const t = pendingRenderTime ?? videoEl.currentTime;
    pendingRenderTime = null;
    renderCurrentFrame(t);
  });
}

function renderCurrentFrame(videoTime = videoEl.currentTime) {
  if (!engine || !currentPayload) return;
  const sample = engine.sampleAtVideoTime(videoTime, config.syncOffsetSec);
  renderer.render(ctx, sample, currentPayload.track, config, getActiveTheme());

  if (visorGl.ready) {
    visorGl.present(
      hudSourceCanvas,
      config.visorCurveEnabled,
      config.visorCurve,
      config.visorCAEnabled,
      config.visorCA
    );
  } else if (fallback2dCtx) {
    fallback2dCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
    fallback2dCtx.drawImage(hudSourceCanvas, 0, 0);
  }

  const nowMs = performance.now();
  if (videoEl.paused || isScrubbing || nowMs - lastTimecodePaintMs >= 50) {
    lastTimecodePaintMs = nowMs;
    const dur = currentPayload.video.durationSec || videoEl.duration || 0;
    timecodeOut.textContent = `${fmtMMSS(videoTime)} / ${fmtMMSS(dur)}`;
  }

  if (!isScrubbing && (videoEl.paused || Math.abs(videoTime - lastScrubSyncSec) >= 0.06)) {
    lastScrubSyncSec = videoTime;
    scrubSlider.value = String(videoTime);
    syncRangeCss(scrubSlider);
  }

  const curLapNum = sample?.lapNumber || sample?.lapHold?.lapNumber || 0;
  if (curLapNum !== lastActiveLapPill) {
    const prevBtn = lapPillMap.get(lastActiveLapPill);
    if (prevBtn) prevBtn.classList.remove('active');
    const nextBtn = lapPillMap.get(curLapNum);
    if (nextBtn) nextBtn.classList.add('active');
    lastActiveLapPill = curLapNum;
  }
}

let fallbackLoopRaf = null;
function startFallbackTick() {
  if (fallbackLoopRaf !== null || videoEl.paused) return;
  const tick = () => {
    if (videoEl.paused) {
      fallbackLoopRaf = null;
      return;
    }
    renderCurrentFrame(videoEl.currentTime);
    fallbackLoopRaf = requestAnimationFrame(tick);
  };
  fallbackLoopRaf = requestAnimationFrame(tick);
}

function startRenderLoop() {
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const onFrame = (_now, metadata) => {
      renderCurrentFrame(metadata.mediaTime);
      videoEl.requestVideoFrameCallback(onFrame);
    };
    videoEl.requestVideoFrameCallback(onFrame);
  } else {
    videoEl.addEventListener('play', startFallbackTick);
    if (!videoEl.paused) startFallbackTick();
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
    if (!pilotCustomized) {
      config.pilotLabel = t.defaultPilotLabel;
      pilotInput.value = config.pilotLabel;
    }
  }
  savePrefs();
  scheduleRender();
}

function renderLapPills() {
  lapPills.innerHTML = '';
  lapPillMap.clear();
  lastActiveLapPill = -1;
  if (!engine || !currentPayload) return;

  const laps = currentPayload.laps || [];
  const bestIdx = currentPayload.bestLapIndex;

  laps.forEach((lap, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.lap = String(lap.lapNumber);
    btn.className = `lap-pill${idx === bestIdx ? ' best' : ''}`;
    btn.textContent = `Lap ${lap.lapNumber} · ${formatLapTime(lap.durationSec)}${idx === bestIdx ? ' ★' : ''}`;
    btn.addEventListener('click', () => {
      if (!engine || !currentPayload) return;
      const startVid = Math.max(0, engine.utcToVideoTime(lap.startUtc, config.syncOffsetSec));
      const endVid = Math.min(
        currentPayload.video.durationSec,
        engine.utcToVideoTime(lap.endUtc, config.syncOffsetSec)
      );
      const jumpVid = Math.min(currentPayload.video.durationSec, startVid + 0.02);
      videoEl.currentTime = jumpVid;
      inPointSec = Math.max(0, startVid - 1.5);
      outPointSec = Math.min(currentPayload.video.durationSec, endVid + 4.5);
      exportRangeSelect.value = 'custom';
      outputNameInput.value = `EVA_${config.themeId}_Lap${lap.lapNumber}.mp4`;
      updateRangeDisplay();
      scheduleRender(jumpVid);
    });
    lapPills.appendChild(btn);
    lapPillMap.set(lap.lapNumber, btn);
  });
}

// Decoupled Backend Render Queue UI (SSE)
const STATUS_LABELS = {
  queued: '排隊中',
  rendering: '渲染中',
  done: '已完成',
  cancelled: '已取消',
  failed: '失敗',
};

let lastQueueStructSig = '';
const jobCardNodes = new Map();

function formatJobStat(job) {
  if (job.status === 'rendering') {
    return `${job.progressPct}% · ${job.fps} fps · 剩 ~${job.etaSec}s`;
  }
  if (job.status === 'done') {
    const mb = (job.fileSizeBytes / (1024 * 1024)).toFixed(1);
    return `exports/${job.outputName} (${mb} MB)`;
  }
  if (job.status === 'failed') {
    return job.error || '渲染失敗';
  }
  if (job.status === 'queued') {
    return `等待中 (${job.totalFrames} 幀)`;
  }
  return '已取消';
}

function renderQueueUI(jobs) {
  const activeJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'rendering');
  const rendering = jobs.find((j) => j.status === 'rendering');

  tabQueueCount.textContent = String(activeJobs.length || jobs.length);
  tabQueueCount.classList.toggle('has-active', activeJobs.length > 0);
  topbarQueuePill.classList.toggle('active', activeJobs.length > 0);

  if (rendering) {
    topbarQueueText.textContent = `渲染中 ${rendering.progressPct}% · ${rendering.fps}fps`;
  } else if (activeJobs.length > 0) {
    topbarQueueText.textContent = `${activeJobs.length} 個任務排隊中`;
  } else {
    topbarQueueText.textContent = jobs.length ? `隊列完成 (${jobs.length})` : '隊列空閒';
  }

  queueSummary.textContent = `背景隊列 (${activeJobs.length} 進行中 / 共 ${jobs.length})`;

  // Fast in-place patch when only progress/fps/eta changed (avoids tearing down DOM 4x/sec during SSE!)
  const structSig = jobs.map((j) => `${j.id}:${j.status}`).join('|');
  if (structSig === lastQueueStructSig && jobs.length > 0) {
    for (const job of jobs) {
      const refs = jobCardNodes.get(job.id);
      if (!refs) continue;
      if (refs.prog) refs.prog.value = job.progressPct || 0;
      if (refs.stat) refs.stat.textContent = formatJobStat(job);
    }
    return;
  }

  lastQueueStructSig = structSig;
  jobCardNodes.clear();
  queueList.innerHTML = '';

  if (!jobs.length) {
    const p = document.createElement('p');
    p.className = 'queue-empty';
    p.textContent = '尚無排程任務 — 點擊下方按鈕即可把目前片段送進多核心背景隊列。';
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

    let prog = null;
    if (job.status === 'rendering' || job.status === 'queued') {
      prog = document.createElement('progress');
      prog.max = 100;
      prog.value = job.progressPct || 0;
      card.appendChild(prog);
    }

    const actions = document.createElement('div');
    actions.className = 'job-actions';
    const stat = document.createElement('span');
    stat.className = 'job-stat';
    stat.textContent = formatJobStat(job);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost';
    delBtn.textContent = job.status === 'rendering' || job.status === 'queued' ? '取消' : '移除';
    delBtn.addEventListener('click', async () => {
      delBtn.disabled = true;
      try {
        const res = await fetch(`/api/jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
        const data = await res.json();
        if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
      } catch {
        showFooterToast('操作失敗，請稍後再試');
      } finally {
        delBtn.disabled = false;
      }
    });

    actions.append(stat, delBtn);
    card.appendChild(actions);
    queueList.appendChild(card);
    jobCardNodes.set(job.id, { prog, stat });
  }
}

let queueEventSource = null;
let sseReconnectTimer = null;
function connectQueueEvents() {
  if (queueEventSource) {
    queueEventSource.close();
    queueEventSource = null;
  }
  const es = new EventSource('/api/jobs/events');
  queueEventSource = es;
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (Array.isArray(msg.jobs)) renderQueueUI(msg.jobs);
    } catch {
      // ignore
    }
  };
  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED && sseReconnectTimer === null) {
      sseReconnectTimer = setTimeout(() => {
        sseReconnectTimer = null;
        connectQueueEvents();
      }, 2500);
    }
  };
}

window.addEventListener('pagehide', () => {
  flushSavePrefs();
  if (queueEventSource) {
    queueEventSource.close();
    queueEventSource = null;
  }
});

let toastTimer = null;
function showFooterToast(text) {
  footerToast.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    footerToast.textContent = '';
  }, 3200);
}

async function enqueueCurrentRender() {
  if (!engine || !currentPayload) return;
  const { startSec, endSec } = computeSelectedExportRange();
  if (endSec - startSec < 0.05) {
    showFooterToast('匯出區間至少需 0.05 秒，請先設好 IN / OUT 起終點');
    return;
  }

  const jobSpec = {
    projectId: activeProjectId,
    themeId: config.themeId,
    themeSnapshot: structuredClone(getActiveTheme()),
    startSec,
    endSec,
    codec: codecSelect.value,
    fpsMode: fpsModeSelect.value,
    outputName: outputNameInput.value.trim() || `EVA_HUD_${Date.now()}.mp4`,
    config: structuredClone({
      ...config,
      previewAlert: false,
      previewAlertProgress: 0,
      previewOutro: false,
      previewOutroProgress: 0,
      clipSummary: null,
    }),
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
    showFooterToast(`已加入隊列 #${data.job.id}`);
  } catch (err) {
    alert(`無法加入渲染隊列：${err.message}`);
  } finally {
    enqueueBtn.disabled = false;
  }
}

let loadSeq = 0;
let loadAbort = null;

async function loadProject(projectId) {
  const seq = ++loadSeq;
  if (loadAbort) loadAbort.abort();
  loadAbort = new AbortController();

  videoEl.pause();
  playBtn.textContent = '▶ 播放';
  syncBadge.classList.remove('error');
  syncBadge.textContent = '解析中...';

  let data;
  try {
    const res = await fetch(`/api/telemetry?project=${encodeURIComponent(projectId)}`, {
      signal: loadAbort.signal,
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || `HTTP ${res.status}`);
    }
    data = await res.json();
  } catch (err) {
    if (err.name === 'AbortError' || seq !== loadSeq) return;
    syncBadge.classList.add('error');
    syncBadge.textContent = '載入失敗';
    syncDetail.textContent = err.message || '無法讀取數據檔';
    return;
  }
  if (seq !== loadSeq) return;

  currentPayload = data;
  activeProjectId = data.project.id;
  engine = new TelemetryEngine(data);

  // Reset per-session state cleanly so previous project's sync offset / scrub / pills never leak
  config.syncOffsetSec = 0;
  syncSlider.value = '0';
  syncVal.textContent = '+0.000s';
  syncRangeCss(syncSlider);
  lastScrubSyncSec = -1;
  lastActiveLapPill = -1;

  config.trackLabel = data.track.shortName || data.track.name;
  trackInput.value = config.trackLabel;

  const autoDelta =
    typeof data.video.videoStartUtcSec === 'number'
      ? (data.video.videoStartUtcSec - data.meta.startUtcSec).toFixed(2)
      : null;
  syncBadge.textContent =
    data.video.syncMethod === 'gopro-gps9' && autoDelta !== null
      ? `GPS9 自動同步 (${Number(autoDelta) >= 0 ? '+' : ''}${autoDelta}s)`
      : `手動同步`;
  syncDetail.textContent = `起始 UTC ${data.video.videoStartUtcSec?.toFixed(2) ?? 'N/A'}s · 20Hz (${data.meta.sampleCount} 點) · ${data.laps.length} 圈`;

  // Update native FPS label & best-lap availability dynamically
  const nativeOpt = fpsModeSelect.querySelector('option[value="native"]');
  if (nativeOpt && data.video.fps) {
    nativeOpt.textContent = `原生 ${data.video.fps.toFixed(2).replace(/\.00$/, '')}fps`;
  }
  const bestLapOpt = exportRangeSelect.querySelector('option[value="best-lap"]');
  if (bestLapOpt) {
    bestLapOpt.disabled = data.bestLapIndex < 0;
    if (data.bestLapIndex < 0 && exportRangeSelect.value === 'best-lap') {
      exportRangeSelect.value = 'full';
    }
  }

  scrubSlider.max = String(data.video.durationSec);
  syncRangeCss(scrubSlider);

  if (data.bestLapIndex >= 0) {
    const best = data.laps[data.bestLapIndex];
    inPointSec = Math.max(0, engine.utcToVideoTime(best.startUtc, 0) - 1.5);
    outPointSec = Math.min(data.video.durationSec, engine.utcToVideoTime(best.endUtc, 0) + 4.5);
  } else {
    inPointSec = 0;
    outPointSec = data.video.durationSec;
  }
  updateRangeDisplay();
  renderLapPills();

  videoEl.src = `/api/video?project=${encodeURIComponent(activeProjectId)}`;
  const videoOk = await new Promise((resolve) => {
    const onReady = () => {
      cleanup();
      resolve(true);
    };
    const onErr = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      videoEl.removeEventListener('loadeddata', onReady);
      videoEl.removeEventListener('error', onErr);
    };
    videoEl.addEventListener('loadeddata', onReady);
    videoEl.addEventListener('error', onErr);
  });
  if (seq !== loadSeq) return;
  if (!videoOk) {
    syncBadge.classList.add('error');
    syncBadge.textContent = '影片載入失敗';
    return;
  }

  const initialJump = data.bestLapIndex >= 0 ? inPointSec + 2.0 : Math.min(180, data.video.durationSec / 2);
  videoEl.currentTime = initialJump;
  scheduleRender(initialJump);
}

// Event bindings
playBtn.addEventListener('click', () => {
  if (videoEl.paused) {
    videoEl.play().catch(() => {
      playBtn.textContent = '▶ 播放';
    });
  } else {
    videoEl.pause();
  }
});
videoEl.addEventListener('play', () => (playBtn.textContent = '❚❚ 暫停'));
videoEl.addEventListener('pause', () => {
  playBtn.textContent = '▶ 播放';
  scheduleRender(videoEl.currentTime);
});
videoEl.addEventListener('seeked', () => scheduleRender(videoEl.currentTime));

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

scrubSlider.addEventListener('pointerdown', () => {
  isScrubbing = true;
});
const endScrub = () => {
  isScrubbing = false;
};
scrubSlider.addEventListener('pointerup', endScrub);
scrubSlider.addEventListener('pointercancel', endScrub);
scrubSlider.addEventListener('blur', endScrub);

scrubSlider.addEventListener('input', () => {
  syncRangeCss(scrubSlider);
  const t = parseFloat(scrubSlider.value);
  videoEl.currentTime = t;
  scheduleRender(t);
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

exportRangeSelect.addEventListener('change', updateFooterSummary);
codecSelect.addEventListener('change', updateFooterSummary);
fpsModeSelect.addEventListener('change', updateFooterSummary);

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
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = `${theme.id}.theme.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
});

backdropSelect.addEventListener('change', () => {
  config.backdrop = backdropSelect.value;
  savePrefs();
  scheduleRender();
});

unitNumberInput.addEventListener('input', () => {
  config.unitNumber = unitNumberInput.value.toUpperCase() || '00';
  topbarUnitChip.textContent = config.unitNumber;
  savePrefs();
  scheduleRender();
});

pilotInput.addEventListener('input', () => {
  config.pilotLabel = pilotInput.value;
  pilotCustomized = Boolean(
    pilotInput.value.trim() &&
      !pilotInput.value.includes('// PILOT') &&
      !pilotInput.value.includes('// DRIVER')
  );
  savePrefs();
  scheduleRender();
});

trackInput.addEventListener('input', () => {
  config.trackLabel = trackInput.value;
  scheduleRender();
});

opacitySlider.addEventListener('input', () => {
  syncRangeCss(opacitySlider);
  config.opacity = parseInt(opacitySlider.value, 10) / 100;
  opacityVal.textContent = `${opacitySlider.value}%`;
  savePrefs();
  scheduleRender();
});

chkGSway.addEventListener('change', () => {
  config.gSwayEnabled = chkGSway.checked;
  savePrefs();
  scheduleRender();
});
gSwaySlider.addEventListener('input', () => {
  syncRangeCss(gSwaySlider);
  config.gSwayIntensity = parseInt(gSwaySlider.value, 10);
  gSwayVal.textContent = `${config.gSwayIntensity}%`;
  savePrefs();
  scheduleRender();
});

chkVisorCurve.addEventListener('change', () => {
  config.visorCurveEnabled = chkVisorCurve.checked;
  savePrefs();
  scheduleRender();
});

visorCurveSlider.addEventListener('input', () => {
  syncRangeCss(visorCurveSlider);
  config.visorCurve = parseInt(visorCurveSlider.value, 10);
  visorCurveVal.textContent = `${config.visorCurve}%`;
  savePrefs();
  scheduleRender();
});

chkVisorCA.addEventListener('change', () => {
  config.visorCAEnabled = chkVisorCA.checked;
  savePrefs();
  scheduleRender();
});

visorCASlider.addEventListener('input', () => {
  syncRangeCss(visorCASlider);
  config.visorCA = parseInt(visorCASlider.value, 10);
  visorCAVal.textContent = `${config.visorCA}%`;
  savePrefs();
  scheduleRender();
});

const bindToggle = (el, key, persist = true) => {
  el.addEventListener('change', () => {
    config[key] = el.checked;
    if (persist) savePrefs();
    scheduleRender();
  });
};

bindToggle(chkCombatFx, 'combatFx');
bindToggle(chkApexFx, 'apexFx');
bindToggle(chkShiftFx, 'shiftFx');
bindToggle(chkLapHoldFx, 'lapHoldFx');
bindToggle(chkBootIntro, 'bootIntro');
bindToggle(chkOutroCard, 'outroCard');
bindToggle(chkReticle, 'showReticle');
bindToggle(chkSpatialMap3d, 'spatialMap3d');
bindToggle(chkSpatialDepthGhost, 'spatialDepthGhost');

// Camera Mount Presets + Fine-Tune Layout Sliders
function syncMountUI() {
  hudScaleSlider.value = String(config.hudScale);
  hudScaleVal.textContent = `${config.hudScale}%`;
  topOffsetSlider.value = String(config.topOffsetY);
  topOffsetVal.textContent = `${config.topOffsetY > 0 ? '+' : ''}${config.topOffsetY}px`;
  bottomOffsetSlider.value = String(config.bottomOffsetY);
  bottomOffsetVal.textContent = `${config.bottomOffsetY > 0 ? '+' : ''}${config.bottomOffsetY}px`;
  sideInsetSlider.value = String(config.sideInsetX);
  sideInsetVal.textContent = `${config.sideInsetX > 0 ? '+' : ''}${config.sideInsetX}px`;
  syncRangeCss(hudScaleSlider);
  syncRangeCss(topOffsetSlider);
  syncRangeCss(bottomOffsetSlider);
  syncRangeCss(sideInsetSlider);
  mountPresetBtns.forEach((b) => b.classList.toggle('active', b.dataset.mount === config.mountPreset));
}

function applyMountPreset(name) {
  const p = MOUNT_PRESETS[name] || MOUNT_PRESETS.helmet;
  config.mountPreset = name;
  config.hudScale = p.hudScale;
  config.topOffsetY = p.topOffsetY;
  config.bottomOffsetY = p.bottomOffsetY;
  config.sideInsetX = p.sideInsetX;
  syncMountUI();
  savePrefs();
  scheduleRender();
}

mountPresetBtns.forEach((b) => b.addEventListener('click', () => applyMountPreset(b.dataset.mount)));
resetMountBtn.addEventListener('click', () => applyMountPreset('helmet'));

const bindMountSlider = (el, key) => {
  el.addEventListener('input', () => {
    config.mountPreset = 'custom';
    config[key] = parseInt(el.value, 10) || 0;
    syncMountUI();
    savePrefs();
    scheduleRender();
  });
};
bindMountSlider(hudScaleSlider, 'hudScale');
bindMountSlider(topOffsetSlider, 'topOffsetY');
bindMountSlider(bottomOffsetSlider, 'bottomOffsetY');
bindMountSlider(sideInsetSlider, 'sideInsetX');

// Native Local Session Importer Dialog
function showImportError(msg) {
  if (!msg) {
    importError.hidden = true;
    importError.textContent = '';
  } else {
    importError.hidden = false;
    importError.textContent = msg;
  }
}

function populateProjectsSelect(projects, selectedId = null) {
  projectSelect.innerHTML = '';
  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.imported ? '★ ' : ''}${p.label} (${p.mp4Name})`;
    projectSelect.appendChild(opt);
  }
  if (selectedId && projects.some((p) => p.id === selectedId)) {
    projectSelect.value = selectedId;
  }
}

openImportBtn.addEventListener('click', () => {
  showImportError('');
  importMp4Input.value = '';
  importVboInput.value = '';
  importLabelInput.value = '';
  importDialog.showModal();
});
closeImportBtn.addEventListener('click', () => importDialog.close());
cancelImportBtn.addEventListener('click', () => importDialog.close());

let nativePickerBusy = false;
async function triggerNativePick(kind) {
  if (nativePickerBusy) return;
  nativePickerBusy = true;
  pickFolderBtn.disabled = true;
  pickVideoBtn.disabled = true;
  pickTelemetryBtn.disabled = true;
  showImportError('');
  try {
    const res = await fetch('/api/projects/pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '無法開啟選檔視窗');
    if (data.cancelled) return;
    if (kind === 'folder') {
      if (data.mp4Path) importMp4Input.value = data.mp4Path;
      if (data.vboPath) importVboInput.value = data.vboPath;
      if (data.label && !importLabelInput.value) importLabelInput.value = data.label;
      if (!data.mp4Path || !data.vboPath) {
        showImportError('資料夾內未同時找到影片 (.MP4/.MOV) 與數據檔 (.vbo/.csv)，請手動補選缺少的檔案。');
      }
    } else if (kind === 'video' && data.path) {
      importMp4Input.value = data.path;
    } else if (kind === 'telemetry' && data.path) {
      importVboInput.value = data.path;
    }
  } catch (err) {
    showImportError(err.message);
  } finally {
    nativePickerBusy = false;
    pickFolderBtn.disabled = false;
    pickVideoBtn.disabled = false;
    pickTelemetryBtn.disabled = false;
  }
}

pickFolderBtn.addEventListener('click', () => triggerNativePick('folder'));
pickVideoBtn.addEventListener('click', () => triggerNativePick('video'));
pickTelemetryBtn.addEventListener('click', () => triggerNativePick('telemetry'));

confirmImportBtn.addEventListener('click', async () => {
  showImportError('');
  confirmImportBtn.disabled = true;
  try {
    const res = await fetch('/api/projects/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mp4Path: importMp4Input.value.trim(),
        vboPath: importVboInput.value.trim(),
        label: importLabelInput.value.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '匯入失敗');
    populateProjectsSelect(data.projects, data.project.id);
    importDialog.close();
    await loadProject(data.project.id);
    showFooterToast(`已載入：${data.project.label}`);
  } catch (err) {
    showImportError(err.message);
  } finally {
    confirmImportBtn.disabled = false;
  }
});
bindToggle(chkMagi, 'showMagi', false);
bindToggle(chkMap, 'showMap', false);
bindToggle(chkTelemetry, 'showTelemetry', false);
bindToggle(chkThermalMap, 'thermalMap');
bindToggle(chkSectors, 'showSectors');
bindToggle(chkAlerts, 'showAlerts', false);

let previewAlertRaf = null;
function animatePreviewAlert(target) {
  if (previewAlertRaf) cancelAnimationFrame(previewAlertRaf);
  const startVal = config.previewAlertProgress ?? 0;
  const durationMs = target > startVal ? 450 : 550;
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / durationMs);
    config.previewAlertProgress = startVal + (target - startVal) * p;
    scheduleRender();
    if (p < 1) {
      previewAlertRaf = requestAnimationFrame(step);
    } else {
      previewAlertRaf = null;
    }
  };
  previewAlertRaf = requestAnimationFrame(step);
}

chkPreviewAlert.addEventListener('change', () => {
  if (chkPreviewAlert.checked && !config.showAlerts) {
    config.showAlerts = true;
    chkAlerts.checked = true;
  }
  config.previewAlert = chkPreviewAlert.checked;
  animatePreviewAlert(chkPreviewAlert.checked ? 1 : 0);
});

let previewOutroRaf = null;
function animatePreviewOutro(target) {
  if (previewOutroRaf) cancelAnimationFrame(previewOutroRaf);
  const startVal = config.previewOutroProgress ?? 0;
  const durationMs = target > startVal ? 450 : 400;
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / durationMs);
    config.previewOutroProgress = startVal + (target - startVal) * p;
    scheduleRender();
    if (p < 1) {
      previewOutroRaf = requestAnimationFrame(step);
    } else {
      previewOutroRaf = null;
    }
  };
  previewOutroRaf = requestAnimationFrame(step);
}

chkPreviewOutro.addEventListener('change', () => {
  refreshPreviewClipSummary();
  config.previewOutro = chkPreviewOutro.checked;
  animatePreviewOutro(chkPreviewOutro.checked ? 1 : 0);
});

function setSyncOffset(sec) {
  const clamped = Math.max(-2.0, Math.min(2.0, Math.round(sec * 1000) / 1000));
  config.syncOffsetSec = clamped;
  syncSlider.value = String(clamped);
  syncRangeCss(syncSlider);
  syncVal.textContent = `${clamped >= 0 ? '+' : ''}${clamped.toFixed(3)}s`;
  refreshPreviewClipSummary();
  scheduleRender();
}

syncSlider.addEventListener('input', () => setSyncOffset(parseFloat(syncSlider.value)));
resetSyncBtn.addEventListener('click', () => setSyncOffset(0));
document.querySelectorAll('[data-nudge]').forEach((btn) => {
  btn.addEventListener('click', () => setSyncOffset(config.syncOffsetSec + parseFloat(btn.dataset.nudge)));
});

const bindNumberInput = (el, key, minVal, maxVal, fallback) => {
  el.addEventListener('input', () => {
    const v = parseInt(el.value, 10);
    if (Number.isFinite(v) && v >= minVal && v <= maxVal) {
      config[key] = v;
      savePrefs();
      scheduleRender();
    }
  });
  el.addEventListener('change', () => {
    const raw = parseInt(el.value, 10);
    const clamped = Number.isFinite(raw) ? Math.max(minVal, Math.min(maxVal, raw)) : fallback;
    config[key] = clamped;
    el.value = String(clamped);
    savePrefs();
    scheduleRender();
  });
};
bindNumberInput(redlineInput, 'redlineRpm', 3000, 12000, 6350);
bindNumberInput(coolantWarnInput, 'coolantWarnC', 60, 130, 98);
bindNumberInput(coolantAlertInput, 'coolantAlertC', 65, 140, 105);

enqueueBtn.addEventListener('click', enqueueCurrentRender);
clearQueueBtn.addEventListener('click', async () => {
  clearQueueBtn.disabled = true;
  try {
    const res = await fetch('/api/jobs/clear', { method: 'POST' });
    const data = await res.json();
    if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
  } catch {
    showFooterToast('清除失敗，請稍後再試');
  } finally {
    clearQueueBtn.disabled = false;
  }
});

window.addEventListener(
  'keydown',
  (e) => {
    if (importDialog.open) return;
    const active = document.activeElement;
    const tag = active?.tagName;
    const inputType = tag === 'INPUT' ? (active.type || 'text').toLowerCase() : '';
    const isTextEntry =
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      active?.isContentEditable ||
      (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'submit'].includes(inputType));

    if (isTextEntry) return;

    if (e.code === 'Space') {
      e.preventDefault();
      e.stopPropagation();
      // Blur clicked buttons/checkboxes so releasing Space can never re-trigger them
      if (tag === 'BUTTON' || inputType === 'checkbox' || inputType === 'radio') {
        active.blur();
      }
      if (videoEl.paused) {
        videoEl.play().catch(() => {
          playBtn.textContent = '▶ 播放';
        });
      } else {
        videoEl.pause();
      }
    } else if (e.code === 'ArrowLeft' && inputType !== 'range') {
      e.preventDefault();
      stepBackBtn.click();
    } else if (e.code === 'ArrowRight' && inputType !== 'range') {
      e.preventDefault();
      stepFwdBtn.click();
    }
  },
  { capture: true }
);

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
  chkVisorCurve.checked = config.visorCurveEnabled;
  visorCurveSlider.value = String(config.visorCurve);
  visorCurveVal.textContent = `${config.visorCurve}%`;
  chkVisorCA.checked = config.visorCAEnabled;
  visorCASlider.value = String(config.visorCA);
  visorCAVal.textContent = `${config.visorCA}%`;
  chkCombatFx.checked = config.combatFx;
  chkApexFx.checked = config.apexFx;
  chkShiftFx.checked = config.shiftFx;
  chkLapHoldFx.checked = config.lapHoldFx;
  chkBootIntro.checked = config.bootIntro;
  chkOutroCard.checked = config.outroCard;
  chkReticle.checked = config.showReticle;
  chkSpatialMap3d.checked = config.spatialMap3d;
  chkSpatialDepthGhost.checked = config.spatialDepthGhost;
  syncMountUI();
  chkThermalMap.checked = config.thermalMap;
  chkSectors.checked = config.showSectors;
  redlineInput.value = String(config.redlineRpm);
  coolantWarnInput.value = String(config.coolantWarnC);
  coolantAlertInput.value = String(config.coolantAlertC);

  syncRangeCss(opacitySlider);
  syncRangeCss(gSwaySlider);
  syncRangeCss(visorCurveSlider);
  syncRangeCss(visorCASlider);
  syncRangeCss(syncSlider);
  syncRangeCss(scrubSlider);
  updateFooterSummary();
  startRenderLoop();
  connectQueueEvents();

  try {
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

    populateProjectsSelect(projects || []);
    projectSelect.addEventListener('change', () => loadProject(projectSelect.value));

    if (projects && projects.length > 0) {
      await loadProject(projects[0].id);
    } else {
      syncBadge.textContent = '未找到 MP4 + VBO 檔案';
    }
  } catch (err) {
    syncBadge.classList.add('error');
    syncBadge.textContent = '伺服器連線失敗';
    syncDetail.textContent = err?.message || '請確認本地 Studio 伺服器是否正在執行';
  }
}

init();
