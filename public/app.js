import { TelemetryEngine, formatLapTime } from '/shared/telemetry-engine.js';
import {
  EvaHudRenderer,
  BASE_THEME,
  resolveTheme,
  MAGI_CHANNEL_PRIORITY,
  MAGI_GPS_CHANNELS,
  resolveMagiSlots,
} from '/shared/hud-renderer.js';
import { VisorWarpGL } from '/visor-warp.js';
import { I18N, detectDefaultLang } from '/i18n.js';

const STORAGE_KEY = 'eva_telemetry_studio_prefs_v2';
const TOUR_STORAGE_KEY = 'eva_telemetry_studio_tour_v1';

const videoEl = document.getElementById('videoEl');
const demoBgCanvas = document.getElementById('demoBgCanvas');
const demoBgCtx = demoBgCanvas ? demoBgCanvas.getContext('2d') : null;
let hudCanvas = document.getElementById('hudCanvas');
const stageFrame = document.getElementById('stageFrame');
const verticalControls = document.getElementById('verticalControls');
const canvasResMeta = document.getElementById('canvasResMeta');
const verticalPanField = document.getElementById('verticalPanField');
const verticalPanSlider = document.getElementById('verticalPanSlider');
const verticalPanVal = document.getElementById('verticalPanVal');
// Full native 1920x1080 preview matching Backend Skia export 1:1 in sharpness
// (runs at silky 60fps thanks to axis-aligned offscreen panel caching & zero-MSAA WebGL visor warp!)
const hudSourceCanvas = document.createElement('canvas');
hudSourceCanvas.width = 1920;
hudSourceCanvas.height = 1080;
const ctx = hudSourceCanvas.getContext('2d', { alpha: true });
const visorGl = new VisorWarpGL(hudCanvas);
let fallback2dCtx = null;
if (!visorGl.ready) {
  // Per HTML5 Canvas spec, getContext('2d') returns null on a canvas already bound to a WebGL context;
  // replace it with a clean canvas element so 2D fallback ALWAYS works if WebGL shader init fails!
  const freshCanvas = document.createElement('canvas');
  freshCanvas.id = 'hudCanvas';
  freshCanvas.width = hudCanvas.width;
  freshCanvas.height = hudCanvas.height;
  hudCanvas.replaceWith(freshCanvas);
  hudCanvas = freshCanvas;
  fallback2dCtx = hudCanvas.getContext('2d');
}

const topbarUnitChip = document.getElementById('topbarUnitChip');
const sessionTrigger = document.getElementById('sessionTrigger');
const sessionTriggerBadge = document.getElementById('sessionTriggerBadge');
const sessionTriggerLabel = document.getElementById('sessionTriggerLabel');
const sessionPopover = document.getElementById('sessionPopover');
const sessionPopoverTitle = document.getElementById('sessionPopoverTitle');
const sessionListEl = document.getElementById('sessionList');
const refreshSessionsBtn = document.getElementById('refreshSessionsBtn');
const popoverImportBtn = document.getElementById('popoverImportBtn');
const restoreHiddenBtn = document.getElementById('restoreHiddenBtn');
const syncBadge = document.getElementById('syncBadge');
const syncDetail = document.getElementById('syncDetail');
const topbarQueuePill = document.getElementById('topbarQueuePill');
const topbarQueueText = document.getElementById('topbarQueueText');
const tabQueueCount = document.getElementById('tabQueueCount');
const uiLangSelect = document.getElementById('uiLangSelect');

const playBtn = document.getElementById('playBtn');
const stepBackBtn = document.getElementById('stepBackBtn');
const stepFwdBtn = document.getElementById('stepFwdBtn');
const speedBtn = document.getElementById('speedBtn');
const muteBtn = document.getElementById('muteBtn');
const snapshotBtn = document.getElementById('snapshotBtn');
const timelineTrack = document.getElementById('timelineTrack');
const timelineCanvas = document.getElementById('timelineCanvas');
const timelineMarkers = document.getElementById('timelineMarkers');
const timelinePlayhead = document.getElementById('timelinePlayhead');
const timelineTooltip = document.getElementById('timelineTooltip');
const toggleHighlightsBtn = document.getElementById('toggleHighlightsBtn');
const scrubSlider = document.getElementById('scrubSlider');
const scrubRangeLayer = document.getElementById('scrubRangeLayer');
const scrubRangeBar = document.getElementById('scrubRangeBar');
const scrubTickIn = document.getElementById('scrubTickIn');
const scrubTickOut = document.getElementById('scrubTickOut');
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
const hudLangSelect = document.getElementById('hudLangSelect');
const speedUnitSelect = document.getElementById('speedUnitSelect');
const tempUnitSelect = document.getElementById('tempUnitSelect');
const pressureUnitSelect = document.getElementById('pressureUnitSelect');
const magiSlotSelects = [
  document.getElementById('magiSlot0Select'),
  document.getElementById('magiSlot1Select'),
  document.getElementById('magiSlot2Select'),
];
const resetMagiSlotsBtn = document.getElementById('resetMagiSlotsBtn');
const magiDetectedHint = document.getElementById('magiDetectedHint');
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
const resetVisorBtn = document.getElementById('resetVisorBtn');
const chkCombatFx = document.getElementById('chkCombatFx');
const chkApexFx = document.getElementById('chkApexFx');
const chkShiftFx = document.getElementById('chkShiftFx');
const chkLapHoldFx = document.getElementById('chkLapHoldFx');
const chkBootIntro = document.getElementById('chkBootIntro');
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
const importQuickGrid = document.getElementById('importQuickGrid');
const pickFolderBtn = document.getElementById('pickFolderBtn');
const pickQuickVideoBtn = document.getElementById('pickQuickVideoBtn');
const pickVideoBtn = document.getElementById('pickVideoBtn');
const pickTelemetryBtn = document.getElementById('pickTelemetryBtn');
const clearMp4Btn = document.getElementById('clearMp4Btn');
const clearVboBtn = document.getElementById('clearVboBtn');
const videoSlot = document.getElementById('videoSlot');
const telemetrySlot = document.getElementById('telemetrySlot');
const importVideoStatus = document.getElementById('importVideoStatus');
const importChaptersBar = document.getElementById('importChaptersBar');
const chkStitchChapters = document.getElementById('chkStitchChapters');
const importChaptersText = document.getElementById('importChaptersText');
const importTelemetryStatus = document.getElementById('importTelemetryStatus');
const importSiblingBar = document.getElementById('importSiblingBar');
const importSiblingText = document.getElementById('importSiblingText');
const applySiblingBtn = document.getElementById('applySiblingBtn');
const importMp4Input = document.getElementById('importMp4Input');
const importVboInput = document.getElementById('importVboInput');
const importLabelInput = document.getElementById('importLabelInput');
const importError = document.getElementById('importError');
const confirmImportBtn = document.getElementById('confirmImportBtn');

const coarseSyncInput = document.getElementById('coarseSyncInput');
const syncSlider = document.getElementById('syncSlider');
const syncVal = document.getElementById('syncVal');
const resetSyncBtn = document.getElementById('resetSyncBtn');
const setSfBtn = document.getElementById('setSfBtn');
const resetSfBtn = document.getElementById('resetSfBtn');

const chkMagi = document.getElementById('chkMagi');
const chkMap = document.getElementById('chkMap');
const chkTelemetry = document.getElementById('chkTelemetry');
const chkThermalMap = document.getElementById('chkThermalMap');
const chkSectors = document.getElementById('chkSectors');
const chkAlerts = document.getElementById('chkAlerts');
const chkPreviewAlert = document.getElementById('chkPreviewAlert');
const chkPreviewPb = document.getElementById('chkPreviewPb');
const redlineInput = document.getElementById('redlineInput');
const coolantWarnInput = document.getElementById('coolantWarnInput');
const coolantAlertInput = document.getElementById('coolantAlertInput');
const oilWarnInput = document.getElementById('oilWarnInput');
const oilAlertInput = document.getElementById('oilAlertInput');
const coolantFHint = document.getElementById('coolantFHint');

const exportRangeSelect = document.getElementById('exportRangeSelect');
const codecSelect = document.getElementById('codecSelect');
const fpsModeSelect = document.getElementById('fpsModeSelect');
const outputNameInput = document.getElementById('outputNameInput');
const exportsDirInput = document.getElementById('exportsDirInput');
const exportsDirParent = document.getElementById('exportsDirParent');
const exportsDirLeaf = document.getElementById('exportsDirLeaf');
const pickExportsDirBtn = document.getElementById('pickExportsDirBtn');
const openExportsDirBtn = document.getElementById('openExportsDirBtn');
const resetExportsDirBtn = document.getElementById('resetExportsDirBtn');
const hwBackendSelect = document.getElementById('hwBackendSelect');
const resolutionSelect = document.getElementById('resolutionSelect');
const qualitySelect = document.getElementById('qualitySelect');
const audioModeSelect = document.getElementById('audioModeSelect');
const lapBufferSelect = document.getElementById('lapBufferSelect');
const chkNotifyDone = document.getElementById('chkNotifyDone');
const cockpitSchematic = document.getElementById('cockpitSchematic');
const layoutControlRows = document.getElementById('layoutControlRows');
const layoutPortraitNote = document.getElementById('layoutPortraitNote');
const schemMagi = document.getElementById('schemMagi');
const schemMap = document.getElementById('schemMap');
const schemTelemetry = document.getElementById('schemTelemetry');
const drivePresetBtns = [...document.querySelectorAll('.drive-btn[data-drive]')];
const layoutSegGroups = [...document.querySelectorAll('[data-layout-module]')];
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
let isDemoSession = false;
let demoTimeSec = 0;
let demoPlaying = false;
let demoLastTs = 0;
let demoRafId = null;
let playbackRate = 1;
const PLAYBACK_RATES = [1, 0.5, 2];
let coarseSyncSec = 0;
let fineSyncSec = 0;

function getCurrentMediaTime() {
  return isDemoSession ? demoTimeSec : videoEl.currentTime;
}

function setCurrentMediaTime(sec) {
  const dur = currentPayload?.video?.durationSec || (isDemoSession ? 28 : videoEl.duration || 0);
  const clamped = Math.max(0, Math.min(dur || sec, sec));
  if (isDemoSession) {
    demoTimeSec = clamped;
    scheduleRender(clamped);
  } else {
    videoEl.currentTime = clamped;
  }
}

function isMediaPaused() {
  return isDemoSession ? !demoPlaying : videoEl.paused;
}

function stopDemoPlayback() {
  demoPlaying = false;
  if (demoRafId !== null) {
    cancelAnimationFrame(demoRafId);
    demoRafId = null;
  }
  playBtn.textContent = t().play;
}

function startDemoPlayback() {
  if (!isDemoSession || demoPlaying) return;
  demoPlaying = true;
  playBtn.textContent = t().pause;
  demoLastTs = performance.now();
  const dur = currentPayload?.video?.durationSec || 28;
  const tick = (now) => {
    if (!demoPlaying || !isDemoSession) {
      demoRafId = null;
      return;
    }
    const dt = Math.min(0.1, (now - demoLastTs) / 1000) * playbackRate;
    demoLastTs = now;
    demoTimeSec += dt;
    if (demoTimeSec >= dur) demoTimeSec = 0;
    renderCurrentFrame(demoTimeSec);
    demoRafId = requestAnimationFrame(tick);
  };
  demoRafId = requestAnimationFrame(tick);
}

function renderDemoBackdrop(sample) {
  if (!demoBgCtx || !demoBgCanvas) return;
  const w = demoBgCanvas.width;
  const h = demoBgCanvas.height;
  const gctx = demoBgCtx;
  const spd = sample?.speedKph || 100;
  const gLat = sample?.gLat || 0;
  const gLon = sample?.gLon || 0;
  const timeSec = sample?.videoTimeSec || 0;

  // Deep atmospheric twilight sky + dark circuit asphalt
  const horizonY = Math.round(h * 0.48 - gLon * 14);
  const skyGrad = gctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, '#040812');
  skyGrad.addColorStop(0.65, '#0b182c');
  skyGrad.addColorStop(1, '#1a2f4d');
  gctx.fillStyle = skyGrad;
  gctx.fillRect(0, 0, w, horizonY + 2);

  const groundGrad = gctx.createLinearGradient(0, horizonY, 0, h);
  groundGrad.addColorStop(0, '#0f1622');
  groundGrad.addColorStop(1, '#05080f');
  gctx.fillStyle = groundGrad;
  gctx.fillRect(0, horizonY, w, h - horizonY);

  // Perspective vanishing-point asphalt ribbon curving smoothly with lateral G
  const vanishX = w * 0.5 + gLat * 140;
  const roadTopW = 28;
  const roadBotW = w * 0.86;
  gctx.beginPath();
  gctx.moveTo(vanishX - roadTopW / 2, horizonY);
  gctx.lineTo(vanishX + roadTopW / 2, horizonY);
  gctx.lineTo(w * 0.5 + roadBotW / 2, h);
  gctx.lineTo(w * 0.5 - roadBotW / 2, h);
  gctx.closePath();
  gctx.fillStyle = '#121822';
  gctx.fill();

  // Animated perspective grid & rumble-strip kerbs driven by speed
  const scroll = (timeSec * (spd / 22)) % 1;
  gctx.strokeStyle = 'rgba(104, 220, 255, 0.16)';
  gctx.lineWidth = 1.5;
  gctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const z = (i + scroll) / 12;
    const p = z * z;
    const y = horizonY + p * (h - horizonY);
    const halfW = (roadTopW + p * (roadBotW - roadTopW)) * 0.5;
    const cx = vanishX + p * (w * 0.5 - vanishX);
    gctx.moveTo(cx - halfW, y);
    gctx.lineTo(cx + halfW, y);
  }
  gctx.stroke();

  // Subtle track-edge kerbs
  gctx.strokeStyle = 'rgba(104, 220, 255, 0.34)';
  gctx.lineWidth = 2.5;
  gctx.beginPath();
  gctx.moveTo(vanishX - roadTopW / 2, horizonY);
  gctx.lineTo(w * 0.5 - roadBotW / 2, h);
  gctx.moveTo(vanishX + roadTopW / 2, horizonY);
  gctx.lineTo(w * 0.5 + roadBotW / 2, h);
  gctx.stroke();

  // Horizon scanline + subtle Demo watermark
  gctx.strokeStyle = 'rgba(104, 220, 255, 0.25)';
  gctx.lineWidth = 1;
  gctx.beginPath();
  gctx.moveTo(0, horizonY);
  gctx.lineTo(w, horizonY);
  gctx.stroke();

  gctx.fillStyle = 'rgba(210, 240, 255, 0.36)';
  gctx.font = '600 13px "DIN Alternate", "SF Mono", monospace';
  gctx.textAlign = 'center';
  gctx.fillText(t().demoWatermark, w / 2, h - 18);
}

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

let uiLangCustomized = Boolean(savedPrefs.uiLangCustomized);
let hudLangCustomized = Boolean(savedPrefs.hudLangCustomized);
let uiLang = uiLangCustomized && savedPrefs.uiLang && I18N[savedPrefs.uiLang]
  ? savedPrefs.uiLang
  : detectDefaultLang();
let lastJobsSnapshot = [];
let syncErrorKey = null;

function t() {
  return I18N[uiLang] || I18N['zh-Hant'];
}

function updateCoolantFHint() {
  if (!coolantFHint) return;
  if (config.tempUnit === 'f') {
    const warnC = config.coolantWarnC ?? 98;
    const alertC = Math.max(warnC + 1, config.coolantAlertC ?? 105);
    const wF = Math.round((warnC * 9) / 5 + 32);
    const aF = Math.round((alertC * 9) / 5 + 32);
    coolantFHint.textContent = t().coolantHintF(wF, aF);
    coolantFHint.hidden = false;
  } else {
    coolantFHint.hidden = true;
  }
}

function parseHexColorRgb(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function relativeLuminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function mixRgbHex(rgbA, rgbB, t) {
  const mix = (a, b) => Math.max(0, Math.min(255, Math.round(a + (b - a) * t)));
  const hex = (n) => n.toString(16).padStart(2, '0');
  return `#${hex(mix(rgbA[0], rgbB[0]))}${hex(mix(rgbA[1], rgbB[1]))}${hex(mix(rgbA[2], rgbB[2]))}`;
}

function contrastInkForLuminance(L) {
  // Exact WCAG 2.1 crossover between #06090f (L≈0.002) and #ffffff (L=1.0)
  return L > 0.182 ? '#06090f' : '#ffffff';
}

function applyConsoleThemeAccent(themeObj) {
  const th = resolveTheme(themeObj);
  const root = document.documentElement;
  const primary = th.palette?.primary || '#68DCFF';
  const secondary = th.palette?.secondary || '#1049B8';
  root.style.setProperty('--brand', primary);
  root.style.setProperty('--brand-deep', secondary);

  const pRgb = parseHexColorRgb(primary) || [104, 220, 255];
  const sRgb = parseHexColorRgb(secondary) || [16, 73, 184];
  const pLum = relativeLuminance(pRgb);
  const sLum = relativeLuminance(sRgb);

  const brandInk = contrastInkForLuminance(pLum);
  const deepInk = contrastInkForLuminance(sLum);
  root.style.setProperty('--brand-ink', brandInk);
  root.style.setProperty('--brand-deep-ink', deepInk);

  // Ensure both stops of the primary CTA gradient share the same contrast polarity so text is crisp end-to-end
  const samePolarity = (pLum > 0.182) === (sLum > 0.182);
  let ctaStart = secondary;
  let ctaEnd;
  if (samePolarity) {
    ctaEnd = mixRgbHex(sRgb, pRgb, 0.55);
  } else if (sLum > 0.182) {
    // Bright secondary (e.g. WILLE Wunder #D6FF00) + dark primary: keep gradient bright & legible with dark ink
    ctaEnd = mixRgbHex(sRgb, [255, 255, 255], 0.16);
  } else {
    // Dark secondary (e.g. Hyundai N #0B5FD6) + bright primary: keep gradient rich & deep with white ink
    ctaEnd = mixRgbHex(sRgb, pRgb, 0.24);
  }
  const endLum = relativeLuminance(parseHexColorRgb(ctaEnd) || sRgb);
  const ctaInk = contrastInkForLuminance((sLum + endLum) / 2);
  root.style.setProperty('--cta-bg-start', ctaStart);
  root.style.setProperty('--cta-bg-end', ctaEnd);
  root.style.setProperty('--cta-ink', ctaInk);
}

function updateSyncStatusLabels() {
  const nativeOpt = fpsModeSelect.querySelector('option[value="native"]');
  if (!currentPayload) {
    if (syncErrorKey && typeof t()[syncErrorKey] === 'string') {
      syncBadge.textContent = t()[syncErrorKey];
    }
    if (syncErrorKey === 'syncNoFiles') {
      syncDetail.textContent = t().syncDetailEmpty;
    }
    if (nativeOpt) {
      nativeOpt.textContent = `${t().fpsNativePrefix} 59.94 fps`;
    }
    return;
  }
  const data = currentPayload;
  const autoDelta =
    typeof data.video.videoStartUtcSec === 'number'
      ? (data.video.videoStartUtcSec - data.meta.startUtcSec).toFixed(2)
      : null;
  const dStr = autoDelta !== null ? `${Number(autoDelta) >= 0 ? '+' : ''}${autoDelta}` : '';
  if (isDemoSession || data.video.syncMethod === 'demo-exact') {
    syncBadge.textContent = t().syncDemo;
  } else if (data.video.syncMethod === 'gopro-gpmf') {
    syncBadge.textContent = t().syncGpmf;
  } else if (data.video.syncMethod === 'gopro-gps9' && autoDelta !== null) {
    syncBadge.textContent = t().syncGps9(dStr);
  } else if (data.video.syncMethod === 'gopro-gpsu' && autoDelta !== null) {
    syncBadge.textContent = t().syncGpsu(dStr);
  } else if (data.video.syncMethod === 'creation-time' && autoDelta !== null) {
    syncBadge.textContent = t().syncCreation(dStr);
  } else {
    syncBadge.textContent = t().syncManual;
  }
  syncDetail.textContent = t().syncDetailFmt(
    data.video.videoStartUtcSec?.toFixed(2) ?? 'N/A',
    data.meta.sampleCount,
    data.laps.length,
    data.meta?.inferredGears?.length || 0
  );
  if (nativeOpt && data.video.fps) {
    nativeOpt.textContent = `${t().fpsNativePrefix} ${data.video.fps.toFixed(2).replace(/\.00$/, '')} fps`;
  }
}

function applyUiLanguage(langCode) {
  uiLang = I18N[langCode] ? langCode : 'zh-Hant';
  document.documentElement.lang = uiLang;
  if (uiLangSelect) uiLangSelect.value = uiLang;
  syncTourLangBar();
  const dict = t();

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (typeof dict[key] === 'string') el.textContent = dict[key];
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (typeof dict[key] === 'string') el.title = dict[key];
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    if (typeof dict[key] === 'string') el.placeholder = dict[key];
  });

  playBtn.textContent = isMediaPaused() ? dict.play : dict.pause;
  updateSyncStatusLabels();
  syncMagiSlotsUI();
  updateCoolantFHint();
  populateHwBackends();
  updateSessionTrigger(activeProjectId);
  updateFooterSummary();
  renderSessionList();
  updateImportConfirmState();
  lastQueueStructSig = '';
  renderQueueUI(lastJobsSnapshot);
  if (typeof renderUpdateUI === 'function') renderUpdateUI();
  if (typeof syncExportsDirUI === 'function') syncExportsDirUI();
  if (typeof syncMagiSlotsUI === 'function') syncMagiSlotsUI();
  if (isTourOpen()) renderTourStep();
  if (isDemoSession) scheduleRender();
}

let pilotCustomized = Boolean(
  savedPrefs.pilotCustomized ||
    (savedPrefs.pilotLabel &&
      !String(savedPrefs.pilotLabel).includes('// PILOT') &&
      !String(savedPrefs.pilotLabel).includes('// DRIVER'))
);
let redlineCustomized = Boolean(savedPrefs.redlineCustomized);

const MOUNT_PRESETS = {
  helmet: { hudScale: 100, topOffsetY: 0, bottomOffsetY: 0, sideInsetX: 0 },
  headrest: { hudScale: 96, topOffsetY: 14, bottomOffsetY: -22, sideInsetX: 18 },
  windshield: { hudScale: 92, topOffsetY: -18, bottomOffsetY: 22, sideInsetX: -12 },
};

const VISOR_DEFAULTS = {
  visorCurveEnabled: true,
  visorCurve: 75,
  visorCAEnabled: true,
  visorCA: 100,
};

const config = {
  themeId: savedPrefs.themeId || 'eva00-kai',
  backdrop: savedPrefs.backdrop || 'none',
  unitNumber: savedPrefs.unitNumber || '00',
  pilotLabel: savedPrefs.pilotLabel || 'EVA-00 零號機 // PILOT',
  trackLabel: '',
  hudLang:
    hudLangCustomized && savedPrefs.hudLang
      ? (savedPrefs.hudLang === 'ja' ? 'ja' : 'zh-Hant')
      : (uiLang === 'ja' ? 'ja' : 'zh-Hant'),
  speedUnit: savedPrefs.speedUnit === 'mph' ? 'mph' : 'kph',
  tempUnit: savedPrefs.tempUnit === 'f' ? 'f' : 'c',
  pressureUnit: savedPrefs.pressureUnit === 'psi' ? 'psi' : 'bar',
  magiSlots:
    Array.isArray(savedPrefs.magiSlots) && savedPrefs.magiSlots.length === 3
      ? savedPrefs.magiSlots.map((s) => (s === 'auto' || MAGI_CHANNEL_PRIORITY.includes(s) ? s : 'auto'))
      : ['auto', 'auto', 'auto'],
  opacity: savedPrefs.opacity ?? 0.95,
  mountPreset: savedPrefs.mountPreset || 'helmet',
  aspectRatio: savedPrefs.aspectRatio === '9:16' ? '9:16' : '16:9',
  verticalFit: savedPrefs.verticalFit === 'letterbox' ? 'letterbox' : 'crop',
  verticalPan: Number.isFinite(savedPrefs.verticalPan) ? savedPrefs.verticalPan : 0,
  hudScale: savedPrefs.hudScale ?? 100,
  topOffsetY: savedPrefs.topOffsetY ?? 0,
  bottomOffsetY: savedPrefs.bottomOffsetY ?? 0,
  sideInsetX: savedPrefs.sideInsetX ?? 0,
  posMagi: savedPrefs.posMagi === 'right' ? 'right' : 'left',
  posMap: savedPrefs.posMap === 'left' ? 'left' : 'right',
  posTelemetry:
    savedPrefs.posTelemetry === 'left' || savedPrefs.posTelemetry === 'center'
      ? savedPrefs.posTelemetry
      : 'right',
  gSwayEnabled: savedPrefs.gSwayEnabled ?? true,
  gSwayIntensity: savedPrefs.gSwayIntensity ?? 100,
  visorCurveEnabled: savedPrefs.visorCurveEnabled ?? VISOR_DEFAULTS.visorCurveEnabled,
  visorCurve: savedPrefs.visorCurve ?? VISOR_DEFAULTS.visorCurve,
  visorCAEnabled: savedPrefs.visorCAEnabled ?? VISOR_DEFAULTS.visorCAEnabled,
  visorCA: savedPrefs.visorCA ?? VISOR_DEFAULTS.visorCA,
  combatFx: savedPrefs.combatFx ?? true,
  apexFx: savedPrefs.apexFx ?? true,
  shiftFx: savedPrefs.shiftFx ?? true,
  lapHoldFx: savedPrefs.lapHoldFx ?? true,
  bootIntro: savedPrefs.bootIntro ?? true,
  outroCard: false,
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
  previewPbAgeSec: null,
  clipSummary: null,
  redlineRpm: savedPrefs.redlineRpm ?? 6350,
  coolantWarnC: savedPrefs.coolantWarnC ?? 98,
  coolantAlertC: savedPrefs.coolantAlertC ?? 105,
  oilWarnC: savedPrefs.oilWarnC ?? 118,
  oilAlertC: savedPrefs.oilAlertC ?? 128,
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
        uiLang,
        uiLangCustomized,
        hudLang: config.hudLang,
        hudLangCustomized,
        unitNumber: config.unitNumber,
        pilotLabel: config.pilotLabel,
        pilotCustomized,
        speedUnit: config.speedUnit,
        tempUnit: config.tempUnit,
        pressureUnit: config.pressureUnit,
        magiSlots: config.magiSlots,
        opacity: config.opacity,
        mountPreset: config.mountPreset,
        aspectRatio: config.aspectRatio,
        verticalFit: config.verticalFit,
        verticalPan: config.verticalPan,
        hudScale: config.hudScale,
        topOffsetY: config.topOffsetY,
        bottomOffsetY: config.bottomOffsetY,
        sideInsetX: config.sideInsetX,
        posMagi: config.posMagi,
        posMap: config.posMap,
        posTelemetry: config.posTelemetry,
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
        showReticle: config.showReticle,
        spatialMap3d: config.spatialMap3d,
        spatialDepthGhost: config.spatialDepthGhost,
        thermalMap: config.thermalMap,
        showSectors: config.showSectors,
        redlineRpm: config.redlineRpm,
        redlineCustomized,
        coolantWarnC: config.coolantWarnC,
        coolantAlertC: config.coolantAlertC,
        oilWarnC: config.oilWarnC,
        oilAlertC: config.oilAlertC,
        hwBackend: hwBackendSelect?.value || 'auto',
        resolution: resolutionSelect?.value || 'source',
        quality: qualitySelect?.value || 'balanced',
        audioMode: audioModeSelect?.value || 'keep',
        lapBuffer: lapBufferSelect?.value || 'standard',
        notifyDone: chkNotifyDone ? chkNotifyDone.checked : true,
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

let showTimelineHighlights = true;
let timelineHighlights = [];
let timelineSnapPoints = [];
let hoveredPin = null;

function computeTimelineHighlights() {
  timelineHighlights = [];
  timelineSnapPoints = [];
  if (!engine || !currentPayload) return;
  const dur = currentPayload.video?.durationSec || 0;
  if (dur <= 0) return;

  timelineSnapPoints.push(0, dur);
  for (const lap of currentPayload.laps || []) {
    const s = Math.max(0, Math.min(dur, engine.utcToVideoTime(lap.startUtc, config.syncOffsetSec)));
    const e = Math.max(0, Math.min(dur, engine.utcToVideoTime(lap.endUtc, config.syncOffsetSec)));
    timelineSnapPoints.push(s, e);
  }

  // 1. Purple / New Record S/F crossings
  for (const c of engine.lapCompletions || []) {
    if (!c.isNewBest) continue;
    const vidSec = engine.utcToVideoTime(c.utcSec, config.syncOffsetSec);
    if (vidSec >= 0 && vidSec <= dur) {
      timelineHighlights.push({
        type: 'pb',
        vidSec,
        lapNumber: c.lapNumber,
        durationSec: c.durationSec,
      });
      timelineSnapPoints.push(vidSec);
    }
  }

  // 2. Scan samples for Hard Brake peaks & High-G Apex / Grip Limit peaks (greedy NMS within 4.5s)
  const samples = currentPayload.samples || [];
  const gripLimit = engine.gripLimitG || 1.25;
  const brakeCands = [];
  const apexCands = [];

  for (let i = 1; i < samples.length - 1; i++) {
    const s = samples[i];
    const vidSec = engine.utcToVideoTime(s.utcSec, config.syncOffsetSec);
    if (vidSec < 0 || vidSec > dur || (s.speedKph || 0) < 20) continue;

    const brakeG = -(s.gLon || 0);
    if (
      brakeG >= 0.82 &&
      brakeG >= -(samples[i - 1].gLon || 0) &&
      brakeG >= -(samples[i + 1].gLon || 0)
    ) {
      brakeCands.push({ type: 'brake', vidSec, val: brakeG });
    }

    const latG = Math.abs(s.gLat || 0);
    const totG = Math.hypot(s.gLon || 0, s.gLat || 0);
    const gripRatio = totG / gripLimit;
    if (
      (latG >= 0.92 || gripRatio >= 0.93) &&
      latG >= Math.abs(samples[i - 1].gLat || 0) &&
      latG >= Math.abs(samples[i + 1].gLat || 0)
    ) {
      apexCands.push({ type: 'apex', vidSec, val: Math.max(latG, totG), gripRatio });
    }
  }

  const pickClusteredPeaks = (cands, maxCount, minGapSec) => {
    cands.sort((a, b) => b.val - a.val);
    const picked = [];
    for (const c of cands) {
      if (picked.length >= maxCount) break;
      if (picked.every((p) => Math.abs(p.vidSec - c.vidSec) >= minGapSec)) {
        picked.push(c);
      }
    }
    return picked;
  };

  for (const p of pickClusteredPeaks(brakeCands, 6, 4.5)) {
    timelineHighlights.push(p);
    timelineSnapPoints.push(p.vidSec);
  }
  for (const p of pickClusteredPeaks(apexCands, 6, 4.5)) {
    timelineHighlights.push(p);
    timelineSnapPoints.push(p.vidSec);
  }
  timelineSnapPoints.sort((a, b) => a - b);
}

function renderTelemetryTimeline() {
  if (!timelineCanvas || !timelineTrack) return;
  const rect = timelineTrack.getBoundingClientRect();
  const cssW = Math.max(100, Math.round(rect.width));
  const cssH = Math.max(36, Math.round(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  if (timelineCanvas.width !== Math.round(cssW * dpr) || timelineCanvas.height !== Math.round(cssH * dpr)) {
    timelineCanvas.width = Math.round(cssW * dpr);
    timelineCanvas.height = Math.round(cssH * dpr);
  }

  const tctx = timelineCanvas.getContext('2d');
  tctx.save();
  tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  tctx.clearRect(0, 0, cssW, cssH);

  if (!engine || !currentPayload) {
    tctx.restore();
    return;
  }

  const dur = currentPayload.video?.durationSec || 0;
  if (dur <= 0) {
    tctx.restore();
    return;
  }

  const th = resolveTheme(getActiveTheme());
  const brandCol = th.palette?.primary || '#68DCFF';
  const samples = currentPayload.samples || [];
  const toX = (vidSec) => Math.max(0, Math.min(cssW, (vidSec / dur) * cssW));

  // STRATA 1 (y = 2..20): Subtle speed-terrain sparkline across session
  const maxSpd = Math.max(80, currentPayload.meta?.maxSpeedKph || 180);
  const sparkTop = 3;
  const sparkBot = 20;
  const sparkH = sparkBot - sparkTop;
  if (samples.length > 4) {
    const cols = Math.min(cssW, 240);
    const pts = [];
    for (let c = 0; c <= cols; c++) {
      const vt = (c / cols) * dur;
      const utc = engine.videoTimeToUtc(vt, config.syncOffsetSec);
      const idx = engine.findIndexAtUtc(utc);
      const s = samples[idx];
      const inRange = s && Math.abs(s.utcSec - utc) < 2.0;
      const spd = inRange ? Math.max(0, s.speedKph || 0) : 0;
      const px = (c / cols) * cssW;
      const py = sparkBot - Math.min(1, spd / maxSpd) * sparkH;
      pts.push({ x: px, y: py });
    }
    tctx.beginPath();
    tctx.moveTo(pts[0].x, sparkBot);
    for (const p of pts) tctx.lineTo(p.x, p.y);
    tctx.lineTo(pts[pts.length - 1].x, sparkBot);
    tctx.closePath();
    const grad = tctx.createLinearGradient(0, sparkTop, 0, sparkBot);
    grad.addColorStop(0, 'rgba(104, 220, 255, 0.24)');
    grad.addColorStop(1, 'rgba(104, 220, 255, 0.03)');
    tctx.fillStyle = grad;
    tctx.fill();

    tctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) tctx.moveTo(pts[i].x, pts[i].y);
      else tctx.lineTo(pts[i].x, pts[i].y);
    }
    tctx.strokeStyle = brandCol;
    tctx.globalAlpha = 0.48;
    tctx.lineWidth = 1.1;
    tctx.stroke();
    tctx.globalAlpha = 1;
  }

  // STRATA 2 (y = 21..37): Lap Segment Track (Out/In muted slate, Timed Laps tactical cyan, Best Lap F1 Purple)
  const lapY = 21;
  const lapH = 16;
  tctx.fillStyle = 'rgba(30, 44, 66, 0.50)';
  tctx.fillRect(0, lapY, cssW, lapH);

  const laps = currentPayload.laps || [];
  const bestIdx = currentPayload.bestLapIndex;
  tctx.font = '700 10px "DIN Alternate", "SF Mono", monospace';
  tctx.textBaseline = 'middle';
  tctx.textAlign = 'center';

  laps.forEach((lap, idx) => {
    const x0 = toX(engine.utcToVideoTime(lap.startUtc, config.syncOffsetSec));
    const x1 = toX(engine.utcToVideoTime(lap.endUtc, config.syncOffsetSec));
    const segW = x1 - x0;
    if (segW < 1) return;

    const isBest = idx === bestIdx;
    tctx.fillStyle = isBest ? 'rgba(192, 107, 255, 0.44)' : 'rgba(104, 220, 255, 0.22)';
    tctx.fillRect(x0 + 1, lapY, Math.max(1, segW - 2), lapH);

    // Top accent cap on each lap segment (always tactical cyan for regular laps, F1 purple for PB)
    tctx.fillStyle = isBest ? '#D896FF' : 'rgba(126, 226, 255, 0.85)';
    tctx.fillRect(x0 + 1, lapY, Math.max(1, segW - 2), isBest ? 2 : 1.2);

    // Crisp 2px dark S/F boundary dividers
    tctx.fillStyle = '#05070b';
    tctx.fillRect(Math.max(0, x0 - 1), lapY, 2, lapH);
    tctx.fillRect(Math.max(0, x1 - 1), lapY, 2, lapH);

    if (segW >= 26) {
      tctx.fillStyle = isBest ? '#F4E2FF' : 'rgba(232, 246, 255, 0.88)';
      const lbl = isBest && segW >= 46 ? `★ L${lap.lapNumber}` : `L${lap.lapNumber}`;
      tctx.fillText(lbl, x0 + segW / 2, lapY + lapH / 2 + 0.5);
    }
  });

  // STRATA 3 (y = 38..42): Overheat Emergency Strip (live-coupled to coolantAlertC & oilAlertC!)
  const hasCoolant = currentPayload.meta?.channels?.hasCoolant !== false;
  const hasOilTemp = Boolean(currentPayload.meta?.channels?.hasOilTemp);
  const warnC = config.coolantWarnC ?? 98;
  const alertC = Math.max(warnC + 1, config.coolantAlertC ?? 105);
  const oilWarnC = config.oilWarnC ?? 118;
  const oilAlertC = Math.max(oilWarnC + 1, config.oilAlertC ?? 128);
  if ((hasCoolant || hasOilTemp) && samples.length > 1) {
    const heatY = cssH - 4;
    const heatH = 4;
    let segStart = null;
    tctx.fillStyle = '#FF242E';
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const hotCool = hasCoolant && Number.isFinite(s.coolantC) && Math.round(s.coolantC) >= alertC;
      const hotOil = hasOilTemp && Number.isFinite(s.oilTempC) && Math.round(s.oilTempC) >= oilAlertC;
      const hot = hotCool || hotOil;
      const vidSec = engine.utcToVideoTime(s.utcSec, config.syncOffsetSec);
      if (hot && segStart === null) {
        segStart = vidSec;
      } else if ((!hot || i === samples.length - 1) && segStart !== null) {
        const x0 = toX(segStart);
        const x1 = toX(vidSec);
        if (x1 > x0) tctx.fillRect(x0, heatY, Math.max(2, x1 - x0), heatH);
        segStart = null;
      }
    }
  }

  // Subtle vertical violet line on PB crossings
  if (showTimelineHighlights) {
    for (const h of timelineHighlights) {
      if (h.type === 'pb') {
        const px = toX(h.vidSec);
        tctx.fillStyle = 'rgba(216, 150, 255, 0.75)';
        tctx.fillRect(px - 0.5, 0, 1.5, cssH);
      }
    }
  }

  tctx.restore();

  // Render interactive highlight pins
  if (timelineMarkers) {
    timelineMarkers.innerHTML = '';
    timelineMarkers.hidden = !showTimelineHighlights;
    if (showTimelineHighlights) {
      for (const h of timelineHighlights) {
        const pct = Math.max(0.5, Math.min(99.5, (h.vidSec / dur) * 100));
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = `tl-pin ${h.type}`;
        pin.style.left = `${pct}%`;
        pin.setAttribute('aria-label', `${h.type} ${fmtMMSS(h.vidSec)}`);
        pin.addEventListener('pointerenter', () => {
          hoveredPin = h;
          showTimelineTooltipAt(h.vidSec, pct, h);
        });
        pin.addEventListener('pointerleave', () => {
          hoveredPin = null;
        });
        pin.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
        });
        pin.addEventListener('click', (e) => {
          e.stopPropagation();
          setCurrentMediaTime(h.vidSec);
          scheduleRender(h.vidSec);
        });
        timelineMarkers.appendChild(pin);
      }
    }
  }
}

function showTimelineTooltipAt(vidSec, pct, pinObj = null) {
  if (!timelineTooltip || !engine || !currentPayload) return;
  const sample = engine.sampleAtVideoTime(vidSec, config.syncOffsetSec);
  if (!sample) {
    timelineTooltip.hidden = true;
    return;
  }
  const d = t();
  timelineTooltip.innerHTML = '';

  // Optional colored highlight / overheat badge row
  let badgeText = '';
  let badgeCls = '';
  if (pinObj?.type === 'brake') {
    badgeText = d.tlBrakeBadge(pinObj.val.toFixed(2));
    badgeCls = 'brake';
  } else if (pinObj?.type === 'apex') {
    badgeText = d.tlApexBadge(pinObj.val.toFixed(2));
    badgeCls = 'apex';
  } else if (pinObj?.type === 'pb') {
    badgeText = d.tlPbBadge(pinObj.lapNumber, formatLapTime(pinObj.durationSec));
    badgeCls = 'pb';
  } else {
    const warnC = config.coolantWarnC ?? 98;
    const alertC = Math.max(warnC + 1, config.coolantAlertC ?? 105);
    const hasCoolant = sample.channels?.hasCoolant !== false && Number.isFinite(sample.coolantC);
    if (hasCoolant && sample.coolantC >= alertC) {
      const tVal =
        config.tempUnit === 'f' ? `${Math.round((sample.coolantC * 9) / 5 + 32)}°F` : `${sample.coolantC}°C`;
      badgeText = d.tlOverheatBadge(tVal);
      badgeCls = 'overheat';
    }
  }

  if (badgeText) {
    const badge = document.createElement('span');
    badge.className = `tt-badge ${badgeCls}`;
    badge.textContent = badgeText;
    timelineTooltip.appendChild(badge);
  }

  const spdVal = Math.round(config.speedUnit === 'mph' ? sample.speedKph * 0.621371 : sample.speedKph);
  const spdUnit = config.speedUnit === 'mph' ? 'MPH' : 'KM/H';
  const lapTxt = sample.lapNumber > 0 ? `Lap ${sample.lapNumber}` : d.tlOutLap;
  const hasCoolant = sample.channels?.hasCoolant !== false && Number.isFinite(sample.coolantC);
  const tempTxt = hasCoolant
    ? config.tempUnit === 'f'
      ? ` · ${Math.round((sample.coolantC * 9) / 5 + 32)}°F`
      : ` · ${sample.coolantC}°C`
    : '';

  const line = document.createElement('span');
  line.textContent = `${fmtMMSS(vidSec)} · ${lapTxt} · ${spdVal} ${spdUnit} · ${sample.gTotal.toFixed(2)}G${tempTxt}`;
  timelineTooltip.appendChild(line);

  const clampedPct = Math.max(12, Math.min(88, pct));
  timelineTooltip.style.left = `${clampedPct}%`;
  timelineTooltip.hidden = false;
}

function snapTimestamp(rawSec, dur) {
  const thresh = Math.max(0.4, dur * 0.008);
  let best = rawSec;
  let bestDist = thresh;
  for (const pt of timelineSnapPoints) {
    const dist = Math.abs(pt - rawSec);
    if (dist < bestDist) {
      bestDist = dist;
      best = pt;
    }
  }
  return best;
}

function rebuildTelemetryTimeline() {
  computeTimelineHighlights();
  renderTelemetryTimeline();
}

if (timelineTrack && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => renderTelemetryTimeline()).observe(timelineTrack);
}

function updateScrubRangeMarkers() {
  if (!scrubRangeLayer || !currentPayload) return;
  const dur = currentPayload.video?.durationSec || 0;
  if (dur <= 0 || exportRangeSelect.value === 'full') {
    scrubRangeLayer.hidden = true;
    return;
  }
  const { startSec, endSec } = computeSelectedExportRange();
  const inPct = Math.max(0, Math.min(100, (startSec / dur) * 100));
  const outPct = Math.max(inPct, Math.min(100, (endSec / dur) * 100));
  scrubRangeLayer.hidden = false;
  scrubRangeBar.style.left = `${inPct}%`;
  scrubRangeBar.style.width = `${Math.max(0.4, outPct - inPct)}%`;
  scrubTickIn.style.left = `${inPct}%`;
  scrubTickOut.style.left = `${outPct}%`;
  scrubTickIn.classList.toggle('near-start', inPct < 3.5);
  scrubTickOut.classList.toggle('near-end', outPct > 96.5);
  scrubRangeLayer.classList.toggle('ticks-close', outPct - inPct < 5.5);
}

function updateRangeDisplay() {
  const { startSec, endSec } = computeSelectedExportRange();
  rangeReadout.textContent = `${fmtMMSS(startSec)} → ${fmtMMSS(endSec)}`;
  updateScrubRangeMarkers();
  syncLayoutUI();
  updateFooterSummary();
}

let serverHwEncoders = { defaultBackend: 'cpu', defaultLabel: 'CPU', backends: [] };

function getLapBufferSec() {
  const mode = lapBufferSelect?.value || 'standard';
  if (mode === '0') return { pre: 0, post: 0 };
  if (mode === 'long') return { pre: 3.0, post: 3.0 };
  return { pre: 1.5, post: 2.0 };
}

function updateExportAdvSummary() {
  // Advanced export options are always visible in the Export tab
}

function populateHwBackends(hwInfo) {
  if (hwInfo) serverHwEncoders = hwInfo;
  if (!hwBackendSelect) return;
  const prev = hwBackendSelect.value || savedPrefs.hwBackend || 'auto';
  hwBackendSelect.innerHTML = '';
  const autoOpt = document.createElement('option');
  autoOpt.value = 'auto';
  autoOpt.textContent = `${t().optHwAuto} (${serverHwEncoders.defaultLabel || 'CPU'})`;
  hwBackendSelect.appendChild(autoOpt);
  for (const b of serverHwEncoders.backends || []) {
    const opt = document.createElement('option');
    opt.value = b.id;
    opt.textContent = b.label;
    hwBackendSelect.appendChild(opt);
  }
  if ([...hwBackendSelect.options].some((o) => o.value === prev)) {
    hwBackendSelect.value = prev;
  } else if (savedPrefs.hwBackend && [...hwBackendSelect.options].some((o) => o.value === savedPrefs.hwBackend)) {
    hwBackendSelect.value = savedPrefs.hwBackend;
  }
  updateExportAdvSummary();
}

function computeSelectedExportRange() {
  if (!engine || !currentPayload) return { startSec: 0, endSec: 0 };
  const vid = currentPayload.video;
  const dur = vid.durationSec || 0;
  const rangeMode = exportRangeSelect.value;
  const buf = getLapBufferSec();
  let startSec = 0;
  let endSec = dur;
  if ((rangeMode === 'best-lap' || rangeMode === 'all-laps') && currentPayload.bestLapIndex >= 0) {
    const pickValidRange = (lap) => {
      const s = Math.max(0, engine.utcToVideoTime(lap.startUtc, config.syncOffsetSec) - buf.pre);
      const e = Math.min(dur, engine.utcToVideoTime(lap.endUtc, config.syncOffsetSec) + buf.post);
      return e - s >= 2 && s < dur - 1 ? { s, e } : null;
    };
    let chosen = pickValidRange(currentPayload.laps[currentPayload.bestLapIndex]);
    if (!chosen && Array.isArray(currentPayload.laps)) {
      // Best lap falls outside this video clip — pick the fastest lap that overlaps [0, dur]
      const sorted = [...currentPayload.laps].sort((a, b) => a.durationSec - b.durationSec);
      for (const lap of sorted) {
        chosen = pickValidRange(lap);
        if (chosen) break;
      }
    }
    if (chosen) {
      startSec = chosen.s;
      endSec = chosen.e;
    } else {
      startSec = 0;
      endSec = dur;
    }
  } else if (rangeMode === 'custom') {
    startSec = Math.max(0, Math.min(dur, inPointSec));
    endSec = Math.max(startSec, Math.min(dur, outPointSec));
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
  updateExportAdvSummary();
  const { startSec, endSec } = computeSelectedExportRange();
  const lapCount = currentPayload?.laps?.length || 0;
  const rangeTxt =
    exportRangeSelect.value === 'best-lap'
      ? t().rangeBestShort
      : exportRangeSelect.value === 'all-laps'
        ? t().rangeAllLapsShort(lapCount)
        : exportRangeSelect.value === 'custom'
          ? `${fmtMMSS(startSec)}→${fmtMMSS(endSec)}`
          : t().rangeFullShort;
  const codecTxt = codecSelect.value === 'hevc' ? 'HEVC' : 'H.264';
  const nativeFps = currentPayload?.video?.fps;
  const nativeFpsStr = nativeFps ? `${nativeFps.toFixed(2).replace(/\.00$/, '')}fps` : t().fpsNativePrefix;
  const fpsTxt = fpsModeSelect.value === '30' ? '30fps' : nativeFpsStr;
  const aspectTxt = config.aspectRatio === '9:16' ? '9:16 · ' : '';
  footerSummary.textContent = `${aspectTxt}${rangeTxt} · ${codecTxt} ${fpsTxt}`;
  updateScrubRangeMarkers();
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
let cachedTimelineTrackW = 0;
const lapPillMap = new Map();

function syncTimelineTrackWidth() {
  if (timelineTrack) cachedTimelineTrackW = timelineTrack.clientWidth || 0;
}
if (typeof ResizeObserver === 'function' && timelineTrack) {
  new ResizeObserver(syncTimelineTrackWidth).observe(timelineTrack);
}

function scheduleRender(videoTime = null) {
  pendingRenderTime = videoTime;
  if (pendingRenderRaf !== null) return;
  pendingRenderRaf = requestAnimationFrame(() => {
    pendingRenderRaf = null;
    const t = pendingRenderTime ?? getCurrentMediaTime();
    pendingRenderTime = null;
    renderCurrentFrame(t);
  });
}

function renderCurrentFrame(videoTime = getCurrentMediaTime()) {
  if (!engine || !currentPayload) return;
  const sample = engine.sampleAtVideoTime(videoTime, config.syncOffsetSec);
  if (isDemoSession) {
    renderDemoBackdrop(sample);
  }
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

  const dur = currentPayload.video.durationSec || videoEl.duration || 0;
  const nowMs = performance.now();
  const pausedNow = isMediaPaused();
  if (pausedNow || isScrubbing || nowMs - lastTimecodePaintMs >= 50) {
    lastTimecodePaintMs = nowMs;
    timecodeOut.textContent = `${fmtMMSS(videoTime)} / ${fmtMMSS(dur)}`;
  }

  if (timelinePlayhead && dur > 0) {
    const trackW = cachedTimelineTrackW || (timelineTrack ? timelineTrack.clientWidth : 0);
    const frac = Math.max(0, Math.min(1, videoTime / dur));
    const px = trackW > 0 ? Math.round(frac * trackW) - 1 : 0;
    timelinePlayhead.style.transform = `translate3d(${px}px, 0, 0)`;
  }

  if (!isScrubbing && (pausedNow || Math.abs(videoTime - lastScrubSyncSec) >= 0.12)) {
    lastScrubSyncSec = videoTime;
    scrubSlider.value = String(videoTime);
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
  const th = resolveTheme(getActiveTheme());
  applyConsoleThemeAccent(th);
  if (updateDefaults) {
    config.unitNumber = th.unitNumber;
    unitNumberInput.value = config.unitNumber;
    topbarUnitChip.textContent = config.unitNumber;
    config.showReticle = Boolean(th.chrome.showReticle);
    chkReticle.checked = config.showReticle;
    if (!pilotCustomized) {
      config.pilotLabel = th.defaultPilotLabel;
      pilotInput.value = config.pilotLabel;
    }
  }
  savePrefs();
  renderTelemetryTimeline();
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
      setCurrentMediaTime(jumpVid);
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

function getStatusLabel(status) {
  const d = t();
  if (status === 'queued') return d.statusQueued;
  if (status === 'rendering') return d.statusRendering;
  if (status === 'done') return d.statusDone;
  if (status === 'cancelled') return d.statusCancelled;
  if (status === 'failed') return d.statusFailed;
  return status;
}

let lastQueueStructSig = '';
const jobCardNodes = new Map();

function formatJobStat(job) {
  const d = t();
  if (job.status === 'rendering') {
    return d.jobStatRendering(job.progressPct, job.fps, job.etaSec);
  }
  if (job.status === 'done') {
    const mb = (job.fileSizeBytes / (1024 * 1024)).toFixed(1);
    return `exports/${job.outputName} (${mb} MB)`;
  }
  if (job.status === 'failed') {
    return job.error || d.jobStatFailed;
  }
  if (job.status === 'queued') {
    return d.jobStatQueued(job.totalFrames);
  }
  return d.statusCancelled;
}

const prevJobStatuses = new Map();

function playMagiConfirmChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = [
      { freq: 880, start: 0, dur: 0.09 },
      { freq: 1318.5, start: 0.095, dur: 0.16 },
    ];
    for (const tn of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tn.freq, now + tn.start);
      gain.gain.setValueAtTime(0.0001, now + tn.start);
      gain.gain.exponentialRampToValueAtTime(0.07, now + tn.start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tn.start + tn.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + tn.start);
      osc.stop(now + tn.start + tn.dur + 0.02);
    }
    setTimeout(() => ctx.close().catch(() => {}), 500);
  } catch {
    // ignore autoplay restriction
  }
}

function notifyRenderCompleted(job) {
  if (!chkNotifyDone?.checked) return;
  playMagiConfirmChime();
  showFooterToast(t().toastJobDoneNotify(job.outputName));
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification('EVA Telemetry Studio', {
        body: t().toastJobDoneNotify(job.outputName),
      });
    } catch {
      // ignore
    }
  }
}

function renderQueueUI(jobs) {
  // Detect rendering -> done transitions for completion chime & desktop notification
  for (const job of jobs || []) {
    const prev = prevJobStatuses.get(job.id);
    if (prev && (prev === 'rendering' || prev === 'queued') && job.status === 'done') {
      notifyRenderCompleted(job);
    }
    prevJobStatuses.set(job.id, job.status);
  }
  lastJobsSnapshot = jobs || [];
  const d = t();
  const activeJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'rendering');
  const rendering = jobs.find((j) => j.status === 'rendering');

  tabQueueCount.textContent = String(activeJobs.length || jobs.length);
  tabQueueCount.classList.toggle('has-active', activeJobs.length > 0);
  topbarQueuePill.classList.toggle('active', activeJobs.length > 0);

  if (rendering) {
    topbarQueueText.textContent = d.queueRenderingSummary(rendering.progressPct, rendering.fps);
  } else if (activeJobs.length > 0) {
    topbarQueueText.textContent = d.queueQueuedSummary(activeJobs.length);
  } else {
    topbarQueueText.textContent = jobs.length ? d.queueDoneSummary(jobs.length) : d.queueIdle;
  }

  queueSummary.textContent = d.queueHeaderSummary(activeJobs.length, jobs.length);

  // Fast in-place patch when only progress/fps/eta changed (avoids tearing down DOM 4x/sec during SSE!)
  const structSig =
    `${uiLang}|` +
    jobs
      .map((j) => `${j.id}:${j.status}:${j.hwBackendUsed || ''}:${j.hwFallbackFrom || ''}:${j.canRetry ? 1 : 0}`)
      .join('|');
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
    p.textContent = d.queueEmpty;
    queueList.appendChild(p);
    return;
  }

  for (const job of jobs) {
    const card = document.createElement('div');
    card.className = `job-card status-${job.status}`;

    const openExport = async (reveal = false) => {
      try {
        const res = await fetch('/api/exports/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId: job.id, filename: job.outputName, reveal }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Open failed');
        showFooterToast(reveal ? t().toastRevealedFolder(job.outputName) : t().toastOpenedVideo(job.outputName));
      } catch (err) {
        showFooterToast(err.message || t().toastOpFail);
      }
    };

    const top = document.createElement('div');
    top.className = 'job-top';
    const nameEl = document.createElement('span');
    nameEl.className = `job-name${job.status === 'done' ? ' clickable' : ''}`;
    nameEl.title = job.outputPath || job.outputName;
    nameEl.textContent = job.outputName;
    if (job.status === 'done') {
      nameEl.addEventListener('click', () => openExport(false));
    }
    const badge = document.createElement('span');
    badge.className = 'job-badge';
    badge.textContent = getStatusLabel(job.status);
    top.append(nameEl, badge);

    const meta = document.createElement('div');
    meta.className = 'job-meta';
    const rangeSpan = document.createElement('span');
    const resTag = job.width && job.height ? ` · ${job.width}×${job.height}` : '';
    const muteTag = job.audioMode === 'mute' ? ' · 🔇' : '';
    rangeSpan.textContent = `${fmtMMSS(job.startSec)} → ${fmtMMSS(job.endSec)} (${job.codec.toUpperCase()}${resTag}${muteTag})`;
    const rightMeta = document.createElement('span');
    rightMeta.style.display = 'inline-flex';
    rightMeta.style.alignItems = 'center';
    rightMeta.style.gap = '5px';
    if (job.hwFallbackFrom) {
      const fb = document.createElement('span');
      fb.className = 'job-hw-tag fallback';
      fb.textContent = `${job.hwFallbackFrom}→CPU`;
      rightMeta.appendChild(fb);
    } else if (job.hwBackendUsed) {
      const hw = document.createElement('span');
      hw.className = 'job-hw-tag';
      hw.textContent = job.hwBackendUsed;
      rightMeta.appendChild(hw);
    }
    const themeSpan = document.createElement('span');
    themeSpan.textContent = job.themeId;
    rightMeta.appendChild(themeSpan);
    meta.append(rangeSpan, rightMeta);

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

    const btns = document.createElement('div');
    btns.className = 'job-btns';

    if (job.status === 'done') {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-ghost btn-open';
      openBtn.textContent = d.btnOpenVideo;
      openBtn.addEventListener('click', () => openExport(false));

      const revealBtn = document.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'btn btn-ghost';
      revealBtn.textContent = d.btnRevealFolder;
      revealBtn.addEventListener('click', () => openExport(true));

      btns.append(openBtn, revealBtn);
    } else if ((job.status === 'failed' || job.status === 'cancelled') && job.canRetry) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn btn-ghost btn-open';
      retryBtn.textContent = `↻ ${d.btnRetry}`;
      retryBtn.addEventListener('click', async () => {
        retryBtn.disabled = true;
        try {
          const res = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/retry`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || t().toastOpFail);
          if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
          showFooterToast(t().toastEnqueued(data.job.id));
        } catch (err) {
          showFooterToast(err.message || t().toastOpFail);
        } finally {
          retryBtn.disabled = false;
        }
      });
      btns.appendChild(retryBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost';
    delBtn.textContent = job.status === 'rendering' || job.status === 'queued' ? d.btnCancel : d.btnRemove;
    delBtn.addEventListener('click', async () => {
      delBtn.disabled = true;
      try {
        const res = await fetch(`/api/jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || t().toastOpFail);
        if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
      } catch {
        showFooterToast(t().toastOpFail);
      } finally {
        delBtn.disabled = false;
      }
    });

    btns.appendChild(delBtn);
    actions.append(stat, btns);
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
  if (sseReconnectTimer !== null) {
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = null;
  }
  if (queueEventSource) {
    queueEventSource.close();
    queueEventSource = null;
  }
});

window.addEventListener('pageshow', (event) => {
  if (event.persisted && !queueEventSource) {
    connectQueueEvents();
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

  // Request desktop notification permission lazily on user click if enabled
  if (chkNotifyDone?.checked && 'Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }

  const isVertical = config.aspectRatio === '9:16';
  const rawName = outputNameInput.value.trim() || `EVA_HUD_${Date.now()}.mp4`;
  const baseWithAspect =
    isVertical && !/9x16|vertical|reels/i.test(rawName)
      ? rawName.replace(/(\.mp4)?$/i, '_9x16.mp4')
      : rawName;

  const frozenCfg = structuredClone({
    ...config,
    outroCard: false,
    previewAlert: false,
    previewAlertProgress: 0,
    previewPbAgeSec: null,
    clipSummary: null,
  });

  const sharedOpts = {
    projectId: activeProjectId,
    themeId: config.themeId,
    themeSnapshot: structuredClone(getActiveTheme()),
    codec: codecSelect.value,
    hwBackend: hwBackendSelect?.value || 'auto',
    resolution: resolutionSelect?.value || 'source',
    quality: qualitySelect?.value || 'balanced',
    audioMode: audioModeSelect?.value || 'keep',
    fpsMode: fpsModeSelect.value,
    config: frozenCfg,
  };

  // Batch enqueue ALL valid laps if selected!
  if (exportRangeSelect.value === 'all-laps' && currentPayload.laps.length > 0) {
    const dur = currentPayload.video.durationSec || 0;
    const buf = getLapBufferSec();
    const cleanStem = rawName
      .replace(/\.mp4$/i, '')
      .replace(/_BestLap$/i, '')
      .replace(/_Lap\d+$/i, '')
      .replace(/_AllLaps$/i, '');
    const aspectSuffix = isVertical && !/9x16|vertical|reels/i.test(cleanStem) ? '_9x16' : '';
    enqueueBtn.disabled = true;
    let lastJobs = null;
    let count = 0;
    try {
      for (const lap of currentPayload.laps) {
        const sSec = Math.max(0, engine.utcToVideoTime(lap.startUtc, config.syncOffsetSec) - buf.pre);
        const eSec = Math.min(dur, engine.utcToVideoTime(lap.endUtc, config.syncOffsetSec) + buf.post);
        if (eSec - sSec < 0.05) continue;
        const res = await fetch('/api/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...sharedOpts,
            startSec: sSec,
            endSec: eSec,
            outputName: `${cleanStem}_Lap${lap.lapNumber}${aspectSuffix}.mp4`,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Enqueue failed');
        lastJobs = data.jobs;
        count++;
      }
      if (Array.isArray(lastJobs)) renderQueueUI(lastJobs);
      showFooterToast(t().toastBatchEnqueued(count));
    } catch (err) {
      if (Array.isArray(lastJobs)) renderQueueUI(lastJobs);
      alert(t().alertEnqueueFail(count > 0 ? `(${count} queued) ${err.message}` : err.message));
    } finally {
      enqueueBtn.disabled = isDemoSession;
    }
    return;
  }

  const { startSec, endSec } = computeSelectedExportRange();
  if (endSec - startSec < 0.05) {
    showFooterToast(t().toastRangeTooShort);
    return;
  }

  enqueueBtn.disabled = true;
  try {
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...sharedOpts,
        startSec,
        endSec,
        outputName: baseWithAspect,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Enqueue failed');
    if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
    showFooterToast(t().toastEnqueued(data.job.id));
  } catch (err) {
    alert(t().alertEnqueueFail(err.message));
  } finally {
    enqueueBtn.disabled = isDemoSession;
  }
}

/**
 * 1-Click High-Res PNG Screenshot (Video/Demo + Live Curved WebGL HUD composited 1:1).
 */
function captureHighResSnapshot() {
  if (!engine || !currentPayload) return;
  const isVertical = config.aspectRatio === '9:16';
  const outW = isVertical ? 1080 : 1920;
  const outH = isVertical ? 1920 : 1080;

  // Ensure hudCanvas holds a freshly rendered frame synchronously right before readback
  if (typeof renderCurrentFrame === 'function') renderCurrentFrame();

  const snap = document.createElement('canvas');
  snap.width = outW;
  snap.height = outH;
  const sctx = snap.getContext('2d');
  sctx.fillStyle = '#05070b';
  sctx.fillRect(0, 0, outW, outH);

  const srcEl = isDemoSession ? demoBgCanvas : videoEl;
  const srcW = isDemoSession ? demoBgCanvas.width : videoEl.videoWidth || 1920;
  const srcH = isDemoSession ? demoBgCanvas.height : videoEl.videoHeight || 1080;
  if (srcW > 0 && srcH > 0) {
    if (isVertical) {
      if (config.verticalFit === 'letterbox') {
        const scale = Math.min(outW / srcW, outH / srcH);
        const dw = srcW * scale;
        const dh = srcH * scale;
        sctx.drawImage(srcEl, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
      } else {
        const scale = Math.max(outW / srcW, outH / srcH);
        const dw = srcW * scale;
        const dh = srcH * scale;
        const panFactor = Math.max(0, Math.min(1, 0.5 + (Number(config.verticalPan) || 0) / 100));
        const dx = -(dw - outW) * panFactor;
        const dy = -(dh - outH) * 0.5;
        sctx.drawImage(srcEl, dx, dy, dw, dh);
      }
    } else {
      // Preserve aspect ratio cleanly for non-16:9 sources (e.g. GoPro 4:3 or 8:7 Open Gate)
      const scale = Math.min(outW / srcW, outH / srcH);
      const dw = srcW * scale;
      const dh = srcH * scale;
      sctx.drawImage(srcEl, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
    }
  }

  try {
    const hudDrawSource = visorGl && visorGl.ready ? hudCanvas : hudSourceCanvas;
    sctx.drawImage(hudDrawSource, 0, 0, outW, outH);
  } catch {
    // ignore
  }

  const tc = fmtMMSS(getCurrentMediaTime()).replace(':', '-');
  const fileName = `EVA_${config.themeId}_${isVertical ? '9x16_' : ''}${tc}.png`;
  snap.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    showFooterToast(t().toastSnapSaved(fileName));
  }, 'image/png');
}

let loadSeq = 0;
let loadAbort = null;

async function loadProject(projectId) {
  const seq = ++loadSeq;
  if (loadAbort) loadAbort.abort();
  const abortController = new AbortController();
  loadAbort = abortController;

  if (pendingRenderRaf !== null) {
    cancelAnimationFrame(pendingRenderRaf);
    pendingRenderRaf = null;
  }
  pendingRenderTime = null;
  stopDemoPlayback();
  videoEl.pause();
  playBtn.textContent = t().play;
  syncErrorKey = null;
  syncBadge.classList.remove('error');
  syncBadge.textContent = t().parsing;

  let data;
  try {
    const res = await fetch(`/api/telemetry?project=${encodeURIComponent(projectId)}`, {
      signal: abortController.signal,
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || `HTTP ${res.status}`);
    }
    data = await res.json();
  } catch (err) {
    if (err.name === 'AbortError' || seq !== loadSeq) return;
    syncErrorKey = 'syncLoadFail';
    syncBadge.classList.add('error');
    syncBadge.textContent = t().syncLoadFail;
    syncDetail.textContent = err.message || t().syncLoadFail;
    updateSessionTrigger(activeProjectId);
    return;
  }
  if (seq !== loadSeq) return;

  // Re-ensure playback stopped in case user hit Space/Play while telemetry fetch was in flight
  stopDemoPlayback();
  videoEl.pause();
  playBtn.textContent = t().play;

  currentPayload = data;
  activeProjectId = data.project.id;
  updateSessionTrigger(activeProjectId);
  renderSessionList();
  // Synthetic 2D fallback mode only when the built-in Demo has no real MP4 video asset
  isDemoSession = Boolean((data.project.isDemo || data.video?.isDemo) && !data.project.hasVideo);
  engine = new TelemetryEngine(data);

  // Reset per-session state cleanly so previous project's sync offset / scrub / pills never leak
  coarseSyncSec = 0;
  fineSyncSec = 0;
  config.syncOffsetSec = 0;
  coarseSyncInput.value = '0';
  syncSlider.value = '0';
  syncVal.textContent = '+0.000s';
  syncRangeCss(syncSlider);
  lastScrubSyncSec = -1;
  lastActiveLapPill = -1;

  // Auto-adapt redline RPM to the loaded car's actual RPM ceiling if user hasn't manually overridden it
  if (!redlineCustomized && data.meta?.suggestedRedlineRpm) {
    config.redlineRpm = data.meta.suggestedRedlineRpm;
    redlineInput.value = String(config.redlineRpm);
  }

  config.trackLabel = data.track.shortName || data.track.name;
  trackInput.value = config.trackLabel;

  updateSyncStatusLabels();
  syncMagiSlotsUI();

  setSfBtn.disabled = isDemoSession;
  resetSfBtn.disabled = isDemoSession || !data.track?.customSf;
  enqueueBtn.disabled = isDemoSession;
  playBtn.disabled = false;

  const bestLapOpt = exportRangeSelect.querySelector('option[value="best-lap"]');
  const allLapsOpt = exportRangeSelect.querySelector('option[value="all-laps"]');
  if (bestLapOpt) {
    bestLapOpt.disabled = data.bestLapIndex < 0;
    if (allLapsOpt) allLapsOpt.disabled = !data.laps || data.laps.length === 0;
    if (data.bestLapIndex < 0 && (exportRangeSelect.value === 'best-lap' || exportRangeSelect.value === 'all-laps')) {
      exportRangeSelect.value = 'full';
    }
  }

  scrubSlider.max = String(data.video.durationSec);
  syncRangeCss(scrubSlider);

  if (data.bestLapIndex >= 0) {
    const best = data.laps[data.bestLapIndex];
    const candIn = Math.max(0, engine.utcToVideoTime(best.startUtc, 0) - 1.5);
    const candOut = Math.min(data.video.durationSec, engine.utcToVideoTime(best.endUtc, 0) + 4.5);
    if (candOut - candIn >= 2 && candIn < data.video.durationSec - 1) {
      inPointSec = candIn;
      outPointSec = candOut;
    } else {
      inPointSec = 0;
      outPointSec = data.video.durationSec;
    }
  } else {
    inPointSec = 0;
    outPointSec = data.video.durationSec;
  }
  updateRangeDisplay();
  renderLapPills();
  rebuildTelemetryTimeline();

  if (isDemoSession) {
    videoEl.hidden = true;
    videoEl.removeAttribute('src');
    videoEl.load();
    if (demoBgCanvas) demoBgCanvas.hidden = false;
    demoTimeSec = 1.5;
    renderCurrentFrame(demoTimeSec);
    startDemoPlayback();
    return;
  }

  videoEl.hidden = false;
  if (demoBgCanvas) demoBgCanvas.hidden = true;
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
    const onAbort = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      videoEl.removeEventListener('loadeddata', onReady);
      videoEl.removeEventListener('error', onErr);
      abortController.signal.removeEventListener('abort', onAbort);
    };
    videoEl.addEventListener('loadeddata', onReady);
    videoEl.addEventListener('error', onErr);
    abortController.signal.addEventListener('abort', onAbort);
  });
  if (seq !== loadSeq) return;
  if (!videoOk) {
    syncErrorKey = 'syncVideoFail';
    syncBadge.classList.add('error');
    syncBadge.textContent = t().syncVideoFail;
    playBtn.disabled = true;
    enqueueBtn.disabled = true;
    return;
  }

  const initialJump = data.bestLapIndex >= 0 ? inPointSec + 2.0 : Math.min(180, data.video.durationSec / 2);
  videoEl.playbackRate = playbackRate;
  videoEl.currentTime = initialJump;
  scheduleRender(initialJump);
}

function togglePlayPause() {
  if (isDemoSession) {
    if (demoPlaying) stopDemoPlayback();
    else startDemoPlayback();
    return;
  }
  if (videoEl.paused) {
    videoEl.play().catch(() => {
      playBtn.textContent = t().play;
    });
  } else {
    videoEl.pause();
  }
}

// Event bindings
playBtn.addEventListener('click', togglePlayPause);
videoEl.addEventListener('play', () => (playBtn.textContent = t().pause));
videoEl.addEventListener('pause', () => {
  playBtn.textContent = t().play;
  scheduleRender(videoEl.currentTime);
});
videoEl.addEventListener('seeked', () => scheduleRender(videoEl.currentTime));

stepBackBtn.addEventListener('click', () => {
  if (isDemoSession) stopDemoPlayback();
  else videoEl.pause();
  const dt = 1 / (currentPayload?.video?.fps || 60);
  setCurrentMediaTime(Math.max(0, getCurrentMediaTime() - dt));
});
stepFwdBtn.addEventListener('click', () => {
  if (isDemoSession) stopDemoPlayback();
  else videoEl.pause();
  const dt = 1 / (currentPayload?.video?.fps || 60);
  const dur = currentPayload?.video?.durationSec || videoEl.duration || 9999;
  setCurrentMediaTime(Math.min(dur, getCurrentMediaTime() + dt));
});

speedBtn.addEventListener('click', () => {
  const nextIdx = (PLAYBACK_RATES.indexOf(playbackRate) + 1) % PLAYBACK_RATES.length;
  playbackRate = PLAYBACK_RATES[nextIdx];
  videoEl.playbackRate = playbackRate;
  speedBtn.textContent = `${playbackRate}×`;
  speedBtn.classList.toggle('active', playbackRate !== 1);
});

function toggleMute() {
  videoEl.muted = !videoEl.muted;
  muteBtn.setAttribute('aria-pressed', String(videoEl.muted));
  muteBtn.classList.toggle('active', videoEl.muted);
}
muteBtn.addEventListener('click', toggleMute);

rangeReadout.addEventListener('click', () => {
  if (!currentPayload) return;
  const { startSec } = computeSelectedExportRange();
  setCurrentMediaTime(startSec);
  scheduleRender(startSec);
});

scrubSlider.addEventListener('pointerdown', () => {
  isScrubbing = true;
});
const endScrub = () => {
  isScrubbing = false;
};
window.addEventListener('pointerup', endScrub);
window.addEventListener('pointercancel', endScrub);
scrubSlider.addEventListener('blur', endScrub);

scrubSlider.addEventListener('input', () => {
  syncRangeCss(scrubSlider);
  const t = parseFloat(scrubSlider.value);
  setCurrentMediaTime(t);
  scheduleRender(t);
});

// Direct Pointer Scrubbing + Hover Telemetry Tooltip + Double-Click Lap Select on Tactical Timeline
let draggingHandle = null; // 'in' | 'out' | 'playhead' | null

function clientXToTimeline(clientX) {
  const rect = timelineTrack.getBoundingClientRect();
  const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  const dur = currentPayload?.video?.durationSec || 0;
  return { frac, pct: frac * 100, sec: frac * dur, dur };
}

function startHandleDrag(which, e) {
  if (!currentPayload) return;
  e.stopPropagation();
  e.preventDefault();
  if (exportRangeSelect.value !== 'custom') {
    const cur = computeSelectedExportRange();
    inPointSec = cur.startSec;
    outPointSec = cur.endSec;
    exportRangeSelect.value = 'custom';
  }
  draggingHandle = which;
  isScrubbing = true;
  const el = which === 'in' ? scrubTickIn : scrubTickOut;
  el.classList.add('dragging');
  try {
    timelineTrack.setPointerCapture(e.pointerId);
  } catch {
    // ignore
  }
}

scrubTickIn.addEventListener('pointerdown', (e) => startHandleDrag('in', e));
scrubTickOut.addEventListener('pointerdown', (e) => startHandleDrag('out', e));

timelineTrack.addEventListener('pointerdown', (e) => {
  if (!currentPayload || draggingHandle) return;
  draggingHandle = 'playhead';
  isScrubbing = true;
  try {
    timelineTrack.setPointerCapture(e.pointerId);
  } catch {
    // ignore
  }
  const { sec, pct } = clientXToTimeline(e.clientX);
  setCurrentMediaTime(sec);
  scheduleRender(sec);
  showTimelineTooltipAt(sec, pct);
});

timelineTrack.addEventListener('pointermove', (e) => {
  if (!currentPayload) return;
  const { sec, pct, dur } = clientXToTimeline(e.clientX);
  if (draggingHandle === 'playhead') {
    setCurrentMediaTime(sec);
    scheduleRender(sec);
    showTimelineTooltipAt(sec, pct);
  } else if (draggingHandle === 'in') {
    const snapped = snapTimestamp(sec, dur);
    inPointSec = Math.max(0, Math.min(outPointSec - 0.1, snapped));
    updateRangeDisplay();
    setCurrentMediaTime(inPointSec);
    scheduleRender(inPointSec);
    showTimelineTooltipAt(inPointSec, (inPointSec / Math.max(0.01, dur)) * 100);
  } else if (draggingHandle === 'out') {
    const snapped = snapTimestamp(sec, dur);
    outPointSec = Math.min(dur, Math.max(inPointSec + 0.1, snapped));
    updateRangeDisplay();
    setCurrentMediaTime(outPointSec);
    scheduleRender(outPointSec);
    showTimelineTooltipAt(outPointSec, (outPointSec / Math.max(0.01, dur)) * 100);
  } else if (!hoveredPin) {
    showTimelineTooltipAt(sec, pct);
  }
});

const finishTimelineDrag = () => {
  if (!draggingHandle) return;
  scrubTickIn.classList.remove('dragging');
  scrubTickOut.classList.remove('dragging');
  draggingHandle = null;
  isScrubbing = false;
};

timelineTrack.addEventListener('pointerup', finishTimelineDrag);
timelineTrack.addEventListener('pointercancel', finishTimelineDrag);
window.addEventListener('pointerup', finishTimelineDrag);
window.addEventListener('pointercancel', finishTimelineDrag);

timelineTrack.addEventListener('pointerleave', () => {
  if (!draggingHandle && timelineTooltip) {
    timelineTooltip.hidden = true;
  }
});

// Double-click any lap segment on the timeline to snap IN/OUT directly to that lap!
timelineTrack.addEventListener('dblclick', (e) => {
  if (!engine || !currentPayload) return;
  const { sec, dur } = clientXToTimeline(e.clientX);
  const utc = engine.videoTimeToUtc(sec, config.syncOffsetSec);
  const lap = (currentPayload.laps || []).find((l) => utc >= l.startUtc && utc <= l.endUtc);
  if (!lap) return;
  const startVid = Math.max(0, engine.utcToVideoTime(lap.startUtc, config.syncOffsetSec));
  const endVid = Math.min(dur, engine.utcToVideoTime(lap.endUtc, config.syncOffsetSec));
  inPointSec = Math.max(0, startVid - 1.5);
  outPointSec = Math.min(dur, endVid + 4.5);
  exportRangeSelect.value = 'custom';
  outputNameInput.value = `EVA_${config.themeId}_Lap${lap.lapNumber}.mp4`;
  updateRangeDisplay();
  const jumpVid = Math.min(dur, startVid + 0.02);
  setCurrentMediaTime(jumpVid);
  scheduleRender(jumpVid);
});

if (toggleHighlightsBtn) {
  toggleHighlightsBtn.addEventListener('click', () => {
    showTimelineHighlights = !showTimelineHighlights;
    toggleHighlightsBtn.classList.toggle('active-pin', showTimelineHighlights);
    renderTelemetryTimeline();
  });
}

function markInAt(sec) {
  if (!currentPayload) return;
  const dur = currentPayload.video?.durationSec || 0;
  if (exportRangeSelect.value !== 'custom') {
    const cur = computeSelectedExportRange();
    inPointSec = cur.startSec;
    outPointSec = cur.endSec;
  }
  const t = Math.max(0, Math.min(dur, sec));
  inPointSec = t;
  // Standard NLE rule (Premiere / DaVinci): placing IN past OUT opens OUT to the end of the timeline
  if (inPointSec > outPointSec) {
    outPointSec = dur;
  }
  exportRangeSelect.value = 'custom';
  updateRangeDisplay();
}

function markOutAt(sec) {
  if (!currentPayload) return;
  const dur = currentPayload.video?.durationSec || 0;
  if (exportRangeSelect.value !== 'custom') {
    const cur = computeSelectedExportRange();
    inPointSec = cur.startSec;
    outPointSec = cur.endSec;
  }
  const t = Math.max(0, Math.min(dur, sec));
  outPointSec = t;
  // Standard NLE rule (Premiere / DaVinci): placing OUT before IN opens IN to the start of the timeline
  if (outPointSec < inPointSec) {
    inPointSec = 0;
  }
  exportRangeSelect.value = 'custom';
  updateRangeDisplay();
}

markInBtn.addEventListener('click', () => markInAt(getCurrentMediaTime()));
markOutBtn.addEventListener('click', () => markOutAt(getCurrentMediaTime()));

  exportRangeSelect.addEventListener('change', () => {
    if (exportRangeSelect.value === 'all-laps') {
      const cur = outputNameInput.value.trim();
      if (!cur || /_BestLap(\.mp4)?$/i.test(cur) || /_Lap\d+(\.mp4)?$/i.test(cur)) {
        outputNameInput.value = `EVA_${config.themeId}_AllLaps.mp4`;
      }
    } else if (exportRangeSelect.value === 'best-lap' && /_AllLaps(\.mp4)?$/i.test(outputNameInput.value.trim())) {
      outputNameInput.value = `EVA_${config.themeId}_BestLap.mp4`;
    }
    updateRangeDisplay();
  });
  codecSelect.addEventListener('change', updateFooterSummary);
  fpsModeSelect.addEventListener('change', updateFooterSummary);
  hwBackendSelect?.addEventListener('change', () => {
    savePrefs();
    updateFooterSummary();
  });
  resolutionSelect?.addEventListener('change', () => {
    savePrefs();
    updateFooterSummary();
  });
  qualitySelect?.addEventListener('change', () => {
    savePrefs();
    updateFooterSummary();
  });
  audioModeSelect?.addEventListener('change', () => {
    savePrefs();
    updateFooterSummary();
  });
  lapBufferSelect?.addEventListener('change', () => {
    savePrefs();
    updateRangeDisplay();
  });
  chkNotifyDone?.addEventListener('change', savePrefs);
  snapshotBtn?.addEventListener('click', captureHighResSnapshot);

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
    alert(t().alertThemeImportFail(err.message));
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
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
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

function setUserUiLanguage(langCode) {
  uiLangCustomized = true;
  applyUiLanguage(langCode);
  if (!hudLangCustomized) {
    config.hudLang = uiLang === 'ja' ? 'ja' : 'zh-Hant';
    if (hudLangSelect) hudLangSelect.value = config.hudLang;
    scheduleRender();
  }
  savePrefs();
}

hudLangSelect.addEventListener('change', () => {
  hudLangCustomized = true;
  config.hudLang = hudLangSelect.value === 'ja' ? 'ja' : 'zh-Hant';
  savePrefs();
  scheduleRender();
});

uiLangSelect.addEventListener('change', () => {
  setUserUiLanguage(uiLangSelect.value);
});

window.addEventListener('languagechange', () => {
  if (uiLangCustomized) return;
  const nextLang = detectDefaultLang();
  if (nextLang !== uiLang) {
    applyUiLanguage(nextLang);
    if (!hudLangCustomized) {
      config.hudLang = nextLang === 'ja' ? 'ja' : 'zh-Hant';
      if (hudLangSelect) hudLangSelect.value = config.hudLang;
      scheduleRender();
    }
  }
});

speedUnitSelect.addEventListener('change', () => {
  config.speedUnit = speedUnitSelect.value === 'mph' ? 'mph' : 'kph';
  savePrefs();
  scheduleRender();
});

tempUnitSelect.addEventListener('change', () => {
  config.tempUnit = tempUnitSelect.value === 'f' ? 'f' : 'c';
  updateCoolantFHint();
  savePrefs();
  scheduleRender();
});

if (pressureUnitSelect) {
  pressureUnitSelect.addEventListener('change', () => {
    config.pressureUnit = pressureUnitSelect.value === 'psi' ? 'psi' : 'bar';
    savePrefs();
    scheduleRender();
  });
}

function getAvailableChannelsForUI() {
  if (engine && Array.isArray(engine.availableChannels)) return engine.availableChannels;
  if (Array.isArray(currentPayload?.meta?.availableChannels)) return currentPayload.meta.availableChannels;
  return ['coolantC', 'oilTempC', 'boostBar', 'intakeC', 'engineLoad', 'combinedG', 'altitudeM', 'speedPeak'];
}

function syncMagiSlotsUI() {
  const dict = t();
  const chLabels = dict.magiChannels || {};
  const labelOf = (key) => chLabels[key] || key;
  const avail = getAvailableChannelsForUI();
  const availSet = new Set(avail);
  const resolved = resolveMagiSlots(avail, config.magiSlots);

  const liveObd = MAGI_CHANNEL_PRIORITY.filter((k) => !MAGI_GPS_CHANNELS.has(k) && availSet.has(k));
  const gpsList = MAGI_CHANNEL_PRIORITY.filter((k) => MAGI_GPS_CHANNELS.has(k));
  const missingObd = MAGI_CHANNEL_PRIORITY.filter((k) => !MAGI_GPS_CHANNELS.has(k) && !availSet.has(k));

  magiSlotSelects.forEach((sel, idx) => {
    if (!sel) return;
    sel.innerHTML = '';
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = typeof dict.magiAutoLabel === 'function' ? dict.magiAutoLabel(labelOf(resolved[idx])) : `AUTO (${labelOf(resolved[idx])})`;
    sel.appendChild(autoOpt);

    const addGroup = (title, keys, prefix = '') => {
      if (!keys.length) return;
      const og = document.createElement('optgroup');
      og.label = title;
      for (const k of keys) {
        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = `${prefix}${labelOf(k)}`;
        og.appendChild(opt);
      }
      sel.appendChild(og);
    };

    addGroup(dict.magiGroupLive || 'Detected in File', liveObd, '● ');
    addGroup(dict.magiGroupGps || 'GPS Universal', gpsList);
    addGroup(dict.magiGroupMissing || 'Not in File', missingObd);

    sel.value = config.magiSlots[idx] || 'auto';
  });

  if (magiDetectedHint) {
    if (liveObd.length > 0) {
      const names = liveObd.map(labelOf).join(' · ');
      magiDetectedHint.textContent =
        typeof dict.magiDetectedChannels === 'function' ? dict.magiDetectedChannels(names) : names;
    } else {
      magiDetectedHint.textContent = dict.magiDetectedGpsOnly || '';
    }
  }
  if (resetMagiSlotsBtn) {
    const isAllAuto = config.magiSlots.every((s) => !s || s === 'auto');
    resetMagiSlotsBtn.disabled = isAllAuto;
  }
}

magiSlotSelects.forEach((sel, idx) => {
  if (!sel) return;
  sel.addEventListener('change', () => {
    config.magiSlots = [...config.magiSlots];
    config.magiSlots[idx] = sel.value || 'auto';
    syncMagiSlotsUI();
    savePrefs();
    scheduleRender();
  });
});

if (resetMagiSlotsBtn) {
  resetMagiSlotsBtn.addEventListener('click', () => {
    config.magiSlots = ['auto', 'auto', 'auto'];
    syncMagiSlotsUI();
    savePrefs();
    scheduleRender();
  });
}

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

function syncVisorUI() {
  chkVisorCurve.checked = config.visorCurveEnabled;
  visorCurveSlider.value = String(config.visorCurve);
  visorCurveVal.textContent = `${config.visorCurve}%`;
  chkVisorCA.checked = config.visorCAEnabled;
  visorCASlider.value = String(config.visorCA);
  visorCAVal.textContent = `${config.visorCA}%`;
  syncRangeCss(visorCurveSlider);
  syncRangeCss(visorCASlider);
}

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

if (resetVisorBtn) {
  resetVisorBtn.addEventListener('click', () => {
    config.visorCurveEnabled = VISOR_DEFAULTS.visorCurveEnabled;
    config.visorCurve = VISOR_DEFAULTS.visorCurve;
    config.visorCAEnabled = VISOR_DEFAULTS.visorCAEnabled;
    config.visorCA = VISOR_DEFAULTS.visorCA;
    syncVisorUI();
    savePrefs();
    scheduleRender();
  });
}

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
bindToggle(chkReticle, 'showReticle');
bindToggle(chkSpatialMap3d, 'spatialMap3d');
bindToggle(chkSpatialDepthGhost, 'spatialDepthGhost');

// Cockpit LHD / RHD & Per-Module Left/Right Placement
function syncLayoutUI() {
  const isVert = config.aspectRatio === '9:16';
  const isLhd = config.posMagi === 'left' && config.posMap === 'right' && config.posTelemetry === 'right';
  const isRhd = config.posMagi === 'right' && config.posMap === 'left' && config.posTelemetry === 'left';

  drivePresetBtns.forEach((b) => {
    const active = (b.dataset.drive === 'lhd' && isLhd) || (b.dataset.drive === 'rhd' && isRhd);
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
    b.disabled = isVert;
  });

  layoutSegGroups.forEach((group) => {
    const mod = group.dataset.layoutModule;
    const cur =
      mod === 'magi' ? config.posMagi : mod === 'map' ? config.posMap : config.posTelemetry;
    group.querySelectorAll('.seg-btn').forEach((btn) => {
      const active = btn.dataset.pos === cur;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = isVert;
    });
  });

  if (cockpitSchematic) {
    cockpitSchematic.classList.toggle('is-disabled', isVert);
    const topRow = cockpitSchematic.querySelector('.schem-top');
    const botRow = cockpitSchematic.querySelector('.schem-bot');
    if (topRow) topRow.classList.toggle('is-swapped', config.posMagi === 'right');
    if (botRow) botRow.dataset.tele = config.posTelemetry;
  }
  if (schemMagi) schemMagi.classList.toggle('is-hidden-mod', config.showMagi === false);
  if (schemMap) schemMap.classList.toggle('is-hidden-mod', config.showMap === false);
  if (schemTelemetry) schemTelemetry.classList.toggle('is-hidden-mod', config.showTelemetry === false);
  if (layoutControlRows) layoutControlRows.classList.toggle('is-disabled', isVert);
  if (layoutPortraitNote) layoutPortraitNote.hidden = !isVert;
}

function applyDrivePreset(side) {
  if (side === 'rhd') {
    config.posMagi = 'right';
    config.posMap = 'left';
    config.posTelemetry = 'left';
  } else {
    config.posMagi = 'left';
    config.posMap = 'right';
    config.posTelemetry = 'right';
  }
  syncLayoutUI();
  savePrefs();
  scheduleRender();
}

function setModulePosition(mod, pos) {
  if (mod === 'magi') {
    config.posMagi = pos === 'right' ? 'right' : 'left';
    // Keep the two top-row modules from overlapping by auto-swapping Map to the opposite side
    config.posMap = config.posMagi === 'right' ? 'left' : 'right';
  } else if (mod === 'map') {
    config.posMap = pos === 'left' ? 'left' : 'right';
    config.posMagi = config.posMap === 'left' ? 'right' : 'left';
  } else if (mod === 'telemetry') {
    config.posTelemetry = pos === 'left' || pos === 'center' ? pos : 'right';
  }
  syncLayoutUI();
  savePrefs();
  scheduleRender();
}

drivePresetBtns.forEach((b) => b.addEventListener('click', () => applyDrivePreset(b.dataset.drive)));
layoutSegGroups.forEach((group) => {
  const mod = group.dataset.layoutModule;
  group.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setModulePosition(mod, btn.dataset.pos));
  });
});

// Camera Mount Presets + Fine-Tune Layout Sliders
function syncMountUI() {
  syncLayoutUI();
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

let availableProjects = [];
let hiddenSessionsCount = 0;
let armedDeleteId = null;
let armedDeleteTimer = null;

function formatKindBadge(kind) {
  const k = String(kind || 'vbo').toLowerCase();
  if (k === 'demo') return { text: 'DEMO', cls: 'kind-demo' };
  if (k === 'gpmf') return { text: 'GPMF', cls: 'kind-gpmf' };
  if (k === 'csv') return { text: 'CSV', cls: 'kind-csv' };
  if (k === 'gpx') return { text: 'GPX', cls: 'kind-gpx' };
  return { text: 'VBO', cls: 'kind-vbo' };
}

function updateSessionTrigger(selectedId = activeProjectId) {
  const proj =
    availableProjects.find((p) => p.id === selectedId) ||
    availableProjects[0] ||
    null;
  if (!proj) {
    sessionTriggerBadge.textContent = '---';
    sessionTriggerBadge.className = 'session-badge kind-demo';
    sessionTriggerLabel.textContent = t().syncNoFiles;
    return;
  }
  const badge = formatKindBadge(proj.sourceKind || (proj.isDemo ? 'demo' : proj.goproStandalone ? 'gpmf' : 'vbo'));
  sessionTriggerBadge.textContent = badge.text;
  sessionTriggerBadge.className = `session-badge ${badge.cls}`;
  sessionTriggerLabel.textContent = proj.label;
  sessionTrigger.title = `${proj.label} (${proj.mp4Name})`;
}

function clearArmedDelete() {
  armedDeleteId = null;
  if (armedDeleteTimer) {
    clearTimeout(armedDeleteTimer);
    armedDeleteTimer = null;
  }
}

function renderSessionList() {
  if (!sessionListEl) return;
  const dict = t();
  sessionPopoverTitle.textContent = dict.sessionListCount(availableProjects.length);
  sessionListEl.innerHTML = '';

  const localProjects = availableProjects.filter((p) => !p.isDemo);
  const demoProjects = availableProjects.filter((p) => p.isDemo);

  const appendRow = (p) => {
    const row = document.createElement('div');
    row.className = `session-row${p.id === activeProjectId ? ' is-active' : ''}`;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'session-row-main';
    mainBtn.addEventListener('click', () => {
      clearArmedDelete();
      try {
        sessionPopover.hidePopover();
      } catch {
        // ignore if already closed
      }
      if (p.id !== activeProjectId) {
        loadProject(p.id);
      }
    });

    const top = document.createElement('div');
    top.className = 'session-row-top';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'session-row-name';
    nameSpan.textContent = p.label;

    const badgeInfo = formatKindBadge(p.sourceKind || (p.isDemo ? 'demo' : p.goproStandalone ? 'gpmf' : 'vbo'));
    const badgeSpan = document.createElement('span');
    badgeSpan.className = `session-badge ${badgeInfo.cls}`;
    badgeSpan.textContent = badgeInfo.text;

    top.append(nameSpan, badgeSpan);

    const metaSpan = document.createElement('span');
    metaSpan.className = 'session-row-meta';
    metaSpan.textContent = p.vboName && !p.isDemo ? `${p.mp4Name} · ${p.vboName}` : p.mp4Name;

    mainBtn.append(top, metaSpan);
    row.appendChild(mainBtn);

    if (!p.isDemo) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      const isArmed = armedDeleteId === p.id;
      delBtn.className = `session-del-btn${isArmed ? ' armed' : ''}`;
      delBtn.textContent = isArmed ? dict.sessionRemoveConfirm : '✕';
      delBtn.title = dict.sessionRemoveTitle;
      delBtn.setAttribute('aria-label', isArmed ? dict.sessionRemoveConfirm : dict.sessionRemoveTitle);

      delBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (armedDeleteId !== p.id) {
          clearArmedDelete();
          armedDeleteId = p.id;
          renderSessionList();
          armedDeleteTimer = setTimeout(() => {
            if (armedDeleteId === p.id) {
              armedDeleteId = null;
              renderSessionList();
            }
          }, 3500);
          return;
        }

        clearArmedDelete();
        delBtn.disabled = true;
        try {
          const res = await fetch(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || dict.toastOpFail);
          const wasActive = p.id === activeProjectId;
          populateProjectsSelect(data.projects || [], wasActive ? null : activeProjectId, data.hiddenCount ?? hiddenSessionsCount);
          showFooterToast(dict.toastSessionRemoved);
          if (wasActive && availableProjects.length) {
            await loadProject(availableProjects[0].id);
          }
        } catch (err) {
          showFooterToast(err.message || dict.toastOpFail);
          renderSessionList();
        }
      });

      row.appendChild(delBtn);
    }

    sessionListEl.appendChild(row);
  };

  if (localProjects.length) {
    const sec = document.createElement('div');
    sec.className = 'session-section-label';
    sec.textContent = dict.sessionSecLocal;
    sessionListEl.appendChild(sec);
    localProjects.forEach(appendRow);
  }

  if (demoProjects.length) {
    if (localProjects.length) {
      const hr = document.createElement('hr');
      hr.className = 'session-divider';
      hr.setAttribute('aria-hidden', 'true');
      sessionListEl.appendChild(hr);
    }
    const sec = document.createElement('div');
    sec.className = 'session-section-label';
    sec.textContent = dict.sessionSecDemo;
    sessionListEl.appendChild(sec);
    demoProjects.forEach(appendRow);
  }

  if (restoreHiddenBtn) {
    if (hiddenSessionsCount > 0) {
      restoreHiddenBtn.hidden = false;
      restoreHiddenBtn.textContent = dict.restoreHidden(hiddenSessionsCount);
    } else {
      restoreHiddenBtn.hidden = true;
    }
  }
}

function populateProjectsSelect(projects, selectedId = null, hiddenCount = null) {
  availableProjects = Array.isArray(projects) ? projects : [];
  if (typeof hiddenCount === 'number') hiddenSessionsCount = hiddenCount;
  if (selectedId && availableProjects.some((p) => p.id === selectedId)) {
    activeProjectId = selectedId;
  } else if (!availableProjects.some((p) => p.id === activeProjectId)) {
    activeProjectId = availableProjects[0]?.id ?? null;
  }
  updateSessionTrigger(activeProjectId);
  renderSessionList();
}

// Anchor-position fallback for browsers lacking CSS `position-area`
function positionSessionPopoverFallback() {
  if (window.CSS?.supports?.('position-area', 'block-end')) return;
  const r = sessionTrigger.getBoundingClientRect();
  const popW = Math.min(372, window.innerWidth - 24);
  const left = Math.max(12, Math.min(window.innerWidth - popW - 12, r.right - popW));
  const top = Math.min(window.innerHeight - 120, r.bottom + 6);
  sessionPopover.style.left = `${Math.round(left)}px`;
  sessionPopover.style.top = `${Math.round(top)}px`;
}

if (sessionPopover && sessionTrigger) {
  sessionPopover.addEventListener('toggle', (ev) => {
    const isOpen = ev.newState === 'open';
    sessionTrigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (isOpen) {
      renderSessionList();
      positionSessionPopoverFallback();
    } else {
      clearArmedDelete();
    }
  });
}

if (refreshSessionsBtn) {
  refreshSessionsBtn.addEventListener('click', async () => {
    refreshSessionsBtn.disabled = true;
    try {
      const res = await fetch('/api/projects?refresh=1');
      const data = await res.json();
      if (res.ok) {
        populateProjectsSelect(data.projects || [], activeProjectId, data.hiddenCount ?? 0);
      }
    } finally {
      refreshSessionsBtn.disabled = false;
    }
  });
}

if (popoverImportBtn) {
  popoverImportBtn.addEventListener('click', () => {
    try {
      sessionPopover.hidePopover();
    } catch {
      // ignore
    }
    openImportDialog();
  });
}

if (restoreHiddenBtn) {
  restoreHiddenBtn.addEventListener('click', async () => {
    restoreHiddenBtn.disabled = true;
    try {
      const res = await fetch('/api/projects/restore-hidden', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      if (res.ok) {
        populateProjectsSelect(data.projects || [], activeProjectId, data.hiddenCount ?? 0);
        showFooterToast(t().toastSessionRestored);
      }
    } finally {
      restoreHiddenBtn.disabled = false;
    }
  });
}

// Smooth top-layer dialog exit fallback for browsers without CSS `overlay` / discrete `display` transition (Safari/Firefox)
let _canTransitionDisplay;
function canTransitionDisplay() {
  if (_canTransitionDisplay !== undefined) return _canTransitionDisplay;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) return false;
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  _canTransitionDisplay = getComputedStyle(probe).display === 'block';
  probe.remove();
  return _canTransitionDisplay;
}

async function closeImportDialogSmooth() {
  if (!importDialog.open) return;
  const supportsTopLayerExit = window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
  if (!supportsTopLayerExit) {
    importDialog.setAttribute('data-closing', '');
    const anims = importDialog.getAnimations({ subtree: true });
    if (anims.length > 0) {
      await Promise.race([
        Promise.allSettled(anims.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    }
    if (!importDialog.hasAttribute('data-closing')) return;
    importDialog.removeAttribute('data-closing');
  }
  importDialog.close();
}

// Fallback for browsers without native `closedby="any"` light-dismiss (e.g. Safari)
// Only dismiss when BOTH pointerdown and click occurred outside the dialog rect (prevents drag-select dismissal!)
if (!('closedBy' in HTMLDialogElement.prototype)) {
  let pointerDownOutside = false;
  const isOutsideDialog = (ev) => {
    const rect = importDialog.getBoundingClientRect();
    return !(
      rect.top <= ev.clientY &&
      ev.clientY <= rect.top + rect.height &&
      rect.left <= ev.clientX &&
      ev.clientX <= rect.left + rect.width
    );
  };
  importDialog.addEventListener('pointerdown', (event) => {
    pointerDownOutside = event.target === importDialog && isOutsideDialog(event);
  });
  importDialog.addEventListener('click', (event) => {
    if (pointerDownOutside && event.target === importDialog && isOutsideDialog(event)) {
      closeImportDialogSmooth();
    }
    pointerDownOutside = false;
  });
}

importDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeImportDialogSmooth();
});

let importInspectSeq = 0;
let importInspectTimer = null;
let lastInspectResult = { video: null, telemetry: null };
let importSubmitting = false;

function fmtDurShort(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtSizeShort(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function setSlotStatus(slotEl, chipEl, level, text) {
  slotEl.classList.remove('is-ok', 'is-warn', 'is-err');
  if (level === 'ok') slotEl.classList.add('is-ok');
  else if (level === 'warn') slotEl.classList.add('is-warn');
  else if (level === 'err') slotEl.classList.add('is-err');

  if (!text) {
    chipEl.hidden = true;
    chipEl.textContent = '';
    chipEl.className = 'import-status-chip';
  } else {
    chipEl.hidden = false;
    chipEl.textContent = text;
    chipEl.className = `import-status-chip ${level || 'info'}`;
  }
}

function updateImportConfirmState() {
  if (!confirmImportBtn) return;
  const dict = t();
  const mp4Val = importMp4Input.value.trim();
  const vboVal = importVboInput.value.trim();
  clearMp4Btn.hidden = !mp4Val;
  clearVboBtn.hidden = !vboVal;

  const v = lastInspectResult.video;
  const tel = lastInspectResult.telemetry;

  // Render live video status chip
  if (!mp4Val) {
    setSlotStatus(videoSlot, importVideoStatus, '', '');
  } else if (v) {
    if (v.ok) {
      const resStr = `${v.width}×${v.height}`;
      const fpsStr = Number(v.fps || 0).toFixed(2).replace(/\.00$/, '');
      const durStr = fmtDurShort(v.durationSec);
      if (v.hasGpmd) {
        setSlotStatus(videoSlot, importVideoStatus, 'ok', dict.inspectVideoOk(resStr, fpsStr, durStr));
      } else {
        setSlotStatus(videoSlot, importVideoStatus, vboVal ? 'ok' : 'warn', dict.inspectVideoNoGps(resStr, fpsStr, durStr));
      }
    } else if (v.reason === 'invalid_ext') {
      setSlotStatus(videoSlot, importVideoStatus, 'err', dict.inspectInvalidVideo);
    } else if (v.reason === 'not_found') {
      setSlotStatus(videoSlot, importVideoStatus, 'err', dict.inspectNotFound);
    } else {
      setSlotStatus(videoSlot, importVideoStatus, 'err', v.error || dict.inspectNotFound);
    }
  }

  // Render GoPro multi-chapter auto-stitch checkbox when >= 2 sequential chapters exist
  if (importChaptersBar) {
    if (v?.ok && v.chapters && v.chapters.count >= 2) {
      importChaptersBar.hidden = false;
      const previewNames = v.chapters.names.slice(0, 3).join(' + ') + (v.chapters.names.length > 3 ? '…' : '');
      importChaptersText.textContent = dict.inspectChaptersFound(v.chapters.count, previewNames);
    } else {
      importChaptersBar.hidden = true;
    }
  }

  // Render sibling suggestion pill when user picked video only and a sibling telemetry file exists
  if (v?.ok && v.siblingTelemetry && !vboVal) {
    importSiblingBar.hidden = false;
    importSiblingText.textContent = dict.inspectSiblingFound(v.siblingTelemetry.name);
  } else {
    importSiblingBar.hidden = true;
  }

  // Render telemetry status chip
  if (!vboVal) {
    if (v?.ok && v.hasGpmd) {
      setSlotStatus(telemetrySlot, importTelemetryStatus, 'info', dict.inspectTelGoProReady);
    } else {
      setSlotStatus(telemetrySlot, importTelemetryStatus, '', '');
    }
  } else if (tel) {
    if (tel.ok) {
      setSlotStatus(telemetrySlot, importTelemetryStatus, 'ok', dict.inspectTelOk(tel.kind, fmtSizeShort(tel.sizeBytes)));
    } else if (tel.reason === 'invalid_ext') {
      setSlotStatus(telemetrySlot, importTelemetryStatus, 'err', dict.inspectInvalidTelemetry);
    } else if (tel.reason === 'not_found') {
      setSlotStatus(telemetrySlot, importTelemetryStatus, 'err', dict.inspectNotFound);
    } else {
      setSlotStatus(telemetrySlot, importTelemetryStatus, 'err', tel.error || dict.inspectNotFound);
    }
  }

  // Update CTA label & enabled state
  if (importSubmitting) {
    confirmImportBtn.disabled = true;
    confirmImportBtn.textContent = dict.confirmImportLoading;
    return;
  }

  const isGoProOnly = Boolean(mp4Val && !vboVal && v?.ok && v.hasGpmd);
  confirmImportBtn.textContent = isGoProOnly ? dict.confirmImportGoPro : dict.confirmImport;

  const hasInvalidVideo = Boolean(mp4Val && v && !v.ok);
  const hasInvalidTel = Boolean(vboVal && tel && !tel.ok);
  const needsTelemetry = Boolean(mp4Val && !vboVal && v?.ok && !v.hasGpmd);
  confirmImportBtn.disabled = !mp4Val || hasInvalidVideo || hasInvalidTel || needsTelemetry;
}

async function inspectImportInputsNow() {
  const mp4Path = importMp4Input.value.trim();
  const vboPath = importVboInput.value.trim();
  if (!mp4Path && !vboPath) {
    lastInspectResult = { video: null, telemetry: null };
    updateImportConfirmState();
    return;
  }
  const seq = ++importInspectSeq;
  try {
    const res = await fetch('/api/projects/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mp4Path, vboPath }),
    });
    if (seq !== importInspectSeq) return;
    if (res.ok) {
      lastInspectResult = await res.json();
      if (lastInspectResult.video?.ok && !importLabelInput.value.trim()) {
        importLabelInput.placeholder = lastInspectResult.video.suggestedLabel || t().phImportLabel;
      }
      updateImportConfirmState();
    }
  } catch {
    // Non-fatal; allow user to still attempt submit
  }
}

function scheduleImportInspect(delayMs = 260) {
  updateImportConfirmState();
  if (importInspectTimer) clearTimeout(importInspectTimer);
  importInspectTimer = setTimeout(inspectImportInputsNow, delayMs);
}

function openImportDialog() {
  if (isTourOpen()) closeTour(true);
  if (importInspectTimer) {
    clearTimeout(importInspectTimer);
    importInspectTimer = null;
  }
  importInspectSeq++;
  importDialog.removeAttribute('data-closing');
  showImportError('');
  importMp4Input.value = '';
  importVboInput.value = '';
  importLabelInput.value = '';
  importLabelInput.placeholder = t().phImportLabel;
  if (chkStitchChapters) chkStitchChapters.checked = true;
  if (importChaptersBar) importChaptersBar.hidden = true;
  lastInspectResult = { video: null, telemetry: null };
  importSubmitting = false;
  updateImportConfirmState();
  if (!importDialog.open) importDialog.showModal();
}

openImportBtn.addEventListener('click', openImportDialog);
closeImportBtn.addEventListener('click', () => closeImportDialogSmooth());
cancelImportBtn.addEventListener('click', () => closeImportDialogSmooth());

importMp4Input.addEventListener('input', () => {
  showImportError('');
  scheduleImportInspect(260);
});
importVboInput.addEventListener('input', () => {
  showImportError('');
  scheduleImportInspect(260);
});
importMp4Input.addEventListener('blur', () => inspectImportInputsNow());
importVboInput.addEventListener('blur', () => inspectImportInputsNow());

clearMp4Btn.addEventListener('click', () => {
  importMp4Input.value = '';
  lastInspectResult.video = null;
  showImportError('');
  updateImportConfirmState();
  importMp4Input.focus();
});

clearVboBtn.addEventListener('click', () => {
  importVboInput.value = '';
  lastInspectResult.telemetry = null;
  showImportError('');
  updateImportConfirmState();
  importVboInput.focus();
});

applySiblingBtn.addEventListener('click', () => {
  const sib = lastInspectResult.video?.siblingTelemetry;
  if (!sib) return;
  importVboInput.value = sib.path;
  showImportError('');
  inspectImportInputsNow();
});

let nativePickerBusy = false;
async function triggerNativePick(kind, clearTelemetryOnVideo = false, sourceBtn = null) {
  if (nativePickerBusy) return;
  nativePickerBusy = true;
  pickFolderBtn.disabled = true;
  pickQuickVideoBtn.disabled = true;
  pickVideoBtn.disabled = true;
  pickTelemetryBtn.disabled = true;
  showImportError('');

  const dict = t();
  const isCard = sourceBtn?.classList?.contains('import-quick-card');
  const titleEl = isCard ? sourceBtn.querySelector('.iq-title') : null;
  const origText = isCard ? titleEl?.textContent : sourceBtn?.textContent;
  if (sourceBtn) {
    sourceBtn.classList.add('is-loading');
    if (isCard && titleEl) titleEl.textContent = dict.pickingDialog;
    else if (sourceBtn) sourceBtn.textContent = '…';
  }

  try {
    const res = await fetch('/api/projects/pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || dict.errPickDialog);
    if (data.cancelled) return;
    if (kind === 'folder') {
      if (data.mp4Path) importMp4Input.value = data.mp4Path;
      importVboInput.value = data.vboPath || '';
      if (data.label && !importLabelInput.value) importLabelInput.value = data.label;
      if (!data.mp4Path) {
        showImportError(dict.errFolderIncomplete);
      }
    } else if (kind === 'video' && data.path) {
      importMp4Input.value = data.path;
      if (clearTelemetryOnVideo) importVboInput.value = '';
    } else if (kind === 'telemetry' && data.path) {
      importVboInput.value = data.path;
    }
    if (isCard && titleEl) titleEl.textContent = dict.inspectingFiles;
    await inspectImportInputsNow();
  } catch (err) {
    showImportError(err.message);
  } finally {
    nativePickerBusy = false;
    pickFolderBtn.disabled = false;
    pickQuickVideoBtn.disabled = false;
    pickVideoBtn.disabled = false;
    pickTelemetryBtn.disabled = false;
    if (sourceBtn) {
      sourceBtn.classList.remove('is-loading');
      if (isCard && titleEl && origText !== undefined) titleEl.textContent = origText;
      else if (origText !== undefined) sourceBtn.textContent = origText;
    }
  }
}

pickFolderBtn.addEventListener('click', () => triggerNativePick('folder', false, pickFolderBtn));
pickQuickVideoBtn.addEventListener('click', () => triggerNativePick('video', true, pickQuickVideoBtn));
pickVideoBtn.addEventListener('click', () => triggerNativePick('video', false, pickVideoBtn));
pickTelemetryBtn.addEventListener('click', () => triggerNativePick('telemetry', false, pickTelemetryBtn));

confirmImportBtn.addEventListener('click', async () => {
  showImportError('');
  importSubmitting = true;
  updateImportConfirmState();
  try {
    const res = await fetch('/api/projects/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mp4Path: importMp4Input.value.trim(),
        vboPath: importVboInput.value.trim(),
        label: importLabelInput.value.trim(),
        stitchChapters: Boolean(
          lastInspectResult.video?.chapters?.count >= 2 && chkStitchChapters?.checked
        ),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || t().errImportFail);
    // If user cancelled/closed the dialog while registration was in flight, update dropdown without hijacking playback
    if (!importDialog.open || importDialog.hasAttribute('data-closing')) {
      populateProjectsSelect(data.projects, activeProjectId, data.hiddenCount);
      return;
    }
    populateProjectsSelect(data.projects, data.project.id, data.hiddenCount);
    await closeImportDialogSmooth();
    await loadProject(data.project.id);
    showFooterToast(t().toastLoaded(data.project.label));
  } catch (err) {
    showImportError(err.message);
  } finally {
    importSubmitting = false;
    updateImportConfirmState();
  }
});
bindToggle(chkMagi, 'showMagi', false);
bindToggle(chkMap, 'showMap', false);
bindToggle(chkTelemetry, 'showTelemetry', false);
chkMagi?.addEventListener('change', syncLayoutUI);
chkMap?.addEventListener('change', syncLayoutUI);
chkTelemetry?.addEventListener('change', syncLayoutUI);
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

let previewPbRaf = null;
function stopPreviewPb() {
  if (previewPbRaf) {
    cancelAnimationFrame(previewPbRaf);
    previewPbRaf = null;
  }
  config.previewPbAgeSec = null;
  if (chkPreviewPb) chkPreviewPb.checked = false;
  scheduleRender();
}

chkPreviewPb?.addEventListener('change', () => {
  if (!chkPreviewPb.checked) {
    stopPreviewPb();
    return;
  }
  if (!config.lapHoldFx) {
    config.lapHoldFx = true;
    chkLapHoldFx.checked = true;
  }
  if (previewPbRaf) cancelAnimationFrame(previewPbRaf);
  const t0 = performance.now();
  const step = (now) => {
    const ageSec = (now - t0) / 1000;
    if (ageSec >= 3.92 || !chkPreviewPb.checked) {
      stopPreviewPb();
      return;
    }
    config.previewPbAgeSec = ageSec;
    scheduleRender();
    previewPbRaf = requestAnimationFrame(step);
  };
  previewPbRaf = requestAnimationFrame(step);
});

function applySyncOffset() {
  const total = Math.round((coarseSyncSec + fineSyncSec) * 1000) / 1000;
  config.syncOffsetSec = total;
  syncSlider.value = String(fineSyncSec);
  syncRangeCss(syncSlider);
  syncVal.textContent = `${total >= 0 ? '+' : ''}${total.toFixed(3)}s`;
  rebuildTelemetryTimeline();
  updateRangeDisplay();
  scheduleRender();
}

function setSyncOffset(fineSec) {
  fineSyncSec = Math.max(-2.0, Math.min(2.0, Math.round(fineSec * 1000) / 1000));
  applySyncOffset();
}

coarseSyncInput.addEventListener('input', () => {
  const v = parseFloat(coarseSyncInput.value);
  if (Number.isFinite(v) && Math.abs(v) <= 86400) {
    coarseSyncSec = v;
    applySyncOffset();
  }
});
coarseSyncInput.addEventListener('change', () => {
  const v = parseFloat(coarseSyncInput.value);
  coarseSyncSec = Number.isFinite(v) ? Math.max(-86400, Math.min(86400, v)) : 0;
  coarseSyncInput.value = String(coarseSyncSec);
  applySyncOffset();
});

syncSlider.addEventListener('input', () => setSyncOffset(parseFloat(syncSlider.value)));
resetSyncBtn.addEventListener('click', () => {
  coarseSyncSec = 0;
  fineSyncSec = 0;
  coarseSyncInput.value = '0';
  applySyncOffset();
});
document.querySelectorAll('[data-nudge]').forEach((btn) => {
  btn.addEventListener('click', () => setSyncOffset(fineSyncSec + parseFloat(btn.dataset.nudge)));
});

async function updateStartFinishGate(reset = false) {
  if (!engine || !currentPayload || isDemoSession) return;
  const sample = engine.sampleAtVideoTime(getCurrentMediaTime(), config.syncOffsetSec);
  if (!reset && (!sample || !Number.isFinite(sample.lat))) return;
  const reqProjectId = activeProjectId;
  const reqSeq = loadSeq;
  setSfBtn.disabled = true;
  resetSfBtn.disabled = true;
  try {
    const res = await fetch('/api/projects/set-sf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        reset
          ? { projectId: reqProjectId, reset: true }
          : { projectId: reqProjectId, lat: sample.lat, lon: sample.lon, headingDeg: sample.heading }
      ),
    });
    const updated = await res.json();
    if (reqProjectId !== activeProjectId || reqSeq !== loadSeq) return;
    if (!res.ok) throw new Error(updated.error || 'S/F update failed');
    currentPayload = updated;
    engine = new TelemetryEngine(updated);
    const bestLapOpt = exportRangeSelect.querySelector('option[value="best-lap"]');
    const allLapsOpt = exportRangeSelect.querySelector('option[value="all-laps"]');
    if (bestLapOpt) {
      bestLapOpt.disabled = updated.bestLapIndex < 0;
      if (allLapsOpt) allLapsOpt.disabled = !updated.laps || updated.laps.length === 0;
      if (updated.bestLapIndex < 0 && (exportRangeSelect.value === 'best-lap' || exportRangeSelect.value === 'all-laps')) {
        exportRangeSelect.value = 'full';
      }
    }
    renderLapPills();
    rebuildTelemetryTimeline();
    updateRangeDisplay();
    scheduleRender();
    updateSyncStatusLabels();
  syncMagiSlotsUI();
    showFooterToast(reset ? t().toastSfReset : t().toastSfSet(updated.laps.length));
  } catch (err) {
    if (reqProjectId === activeProjectId && reqSeq === loadSeq) {
      showFooterToast(t().toastSfFail(err.message));
    }
  } finally {
    if (reqProjectId === activeProjectId && reqSeq === loadSeq) {
      setSfBtn.disabled = isDemoSession;
      resetSfBtn.disabled = isDemoSession || !currentPayload?.track?.customSf;
    }
  }
}

setSfBtn.addEventListener('click', () => updateStartFinishGate(false));
resetSfBtn.addEventListener('click', () => updateStartFinishGate(true));

const bindNumberInput = (el, key, minVal, maxVal, fallback, onUserEdit = null) => {
  el.addEventListener('input', () => {
    const v = parseInt(el.value, 10);
    if (Number.isFinite(v) && v >= minVal && v <= maxVal) {
      config[key] = v;
      if (onUserEdit) onUserEdit();
      savePrefs();
      scheduleRender();
    }
  });
  el.addEventListener('change', () => {
    const raw = parseInt(el.value, 10);
    const clamped = Number.isFinite(raw) ? Math.max(minVal, Math.min(maxVal, raw)) : fallback;
    config[key] = clamped;
    el.value = String(clamped);
    if (onUserEdit) onUserEdit();
    savePrefs();
    scheduleRender();
  });
};
bindNumberInput(redlineInput, 'redlineRpm', 3000, 12000, 6350, () => {
  redlineCustomized = true;
});
bindNumberInput(coolantWarnInput, 'coolantWarnC', 60, 130, 98, () => {
  updateCoolantFHint();
  renderTelemetryTimeline();
});
bindNumberInput(coolantAlertInput, 'coolantAlertC', 65, 140, 105, () => {
  updateCoolantFHint();
  renderTelemetryTimeline();
});
if (oilWarnInput) {
  bindNumberInput(oilWarnInput, 'oilWarnC', 70, 150, 118, () => {
    renderTelemetryTimeline();
  });
}
if (oilAlertInput) {
  bindNumberInput(oilAlertInput, 'oilAlertC', 80, 165, 128, () => {
    renderTelemetryTimeline();
  });
}

enqueueBtn.addEventListener('click', enqueueCurrentRender);
clearQueueBtn.addEventListener('click', async () => {
  clearQueueBtn.disabled = true;
  try {
    const res = await fetch('/api/jobs/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || t().toastClearFail);
    if (Array.isArray(data.jobs)) renderQueueUI(data.jobs);
  } catch {
    showFooterToast(t().toastClearFail);
  } finally {
    clearQueueBtn.disabled = false;
  }
});

window.addEventListener(
  'keydown',
  (e) => {
    if (isTourOpen()) {
      if (e.code === 'Escape') {
        e.preventDefault();
        closeTour(true);
        return;
      }
      const inTour = onboardingTour && onboardingTour.contains(document.activeElement);
      if (inTour && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.code === 'ArrowRight') {
          e.preventDefault();
          advanceTour(1);
          return;
        }
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          advanceTour(-1);
          return;
        }
      }
      // Never leak global playback/stage shortcuts behind an active onboarding tour
      return;
    }
    if (importDialog.open || sessionPopover?.matches?.(':popover-open')) return;
    const active = document.activeElement;
    const tag = active?.tagName;
    const inputType = tag === 'INPUT' ? (active.type || 'text').toLowerCase() : '';
    const isTextEntry =
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      active?.isContentEditable ||
      (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'submit'].includes(inputType));

    if (isTextEntry) return;
    const noMod = !e.metaKey && !e.ctrlKey && !e.altKey;
    const totalDur = currentPayload?.video?.durationSec || (isDemoSession ? 28 : videoEl.duration || 0);

    if (noMod && e.code === 'Space') {
      // Let <summary> (collapsible disclosure) toggle natively when focused
      if (tag === 'SUMMARY') return;
      e.preventDefault();
      e.stopPropagation();
      // Blur clicked buttons/checkboxes so releasing Space can never re-trigger them
      if (tag === 'BUTTON' || inputType === 'checkbox' || inputType === 'radio') {
        active.blur();
      }
      togglePlayPause();
    } else if (noMod && e.code === 'ArrowLeft' && inputType !== 'range') {
      e.preventDefault();
      if (e.shiftKey) {
        setCurrentMediaTime(Math.max(0, getCurrentMediaTime() - 1.0));
      } else {
        stepBackBtn.click();
      }
    } else if (noMod && e.code === 'ArrowRight' && inputType !== 'range') {
      e.preventDefault();
      if (e.shiftKey) {
        setCurrentMediaTime(Math.min(totalDur, getCurrentMediaTime() + 1.0));
      } else {
        stepFwdBtn.click();
      }
    } else if (noMod && e.code === 'KeyI') {
      e.preventDefault();
      markInBtn.click();
    } else if (noMod && e.code === 'KeyO') {
      e.preventDefault();
      markOutBtn.click();
    } else if (noMod && e.code === 'KeyM') {
      e.preventDefault();
      toggleMute();
    } else if (noMod && e.code === 'KeyS') {
      e.preventDefault();
      captureHighResSnapshot();
    } else if (noMod && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
      const lapIdx = parseInt(e.code.slice(5), 10) - 1;
      const pills = lapPills.querySelectorAll('.lap-pill');
      if (pills[lapIdx]) {
        e.preventDefault();
        pills[lapIdx].click();
      }
    }
  },
  { capture: true }
);

async function init() {
  backdropSelect.value = config.backdrop;
  unitNumberInput.value = config.unitNumber;
  topbarUnitChip.textContent = config.unitNumber;
  pilotInput.value = config.pilotLabel;
  hudLangSelect.value = config.hudLang;
  speedUnitSelect.value = config.speedUnit;
  tempUnitSelect.value = config.tempUnit;
  if (pressureUnitSelect) pressureUnitSelect.value = config.pressureUnit;
  opacitySlider.value = String(Math.round(config.opacity * 100));
  opacityVal.textContent = `${opacitySlider.value}%`;
  chkGSway.checked = config.gSwayEnabled;
  gSwaySlider.value = String(config.gSwayIntensity);
  gSwayVal.textContent = `${config.gSwayIntensity}%`;
  syncVisorUI();
  chkCombatFx.checked = config.combatFx;
  chkApexFx.checked = config.apexFx;
  chkShiftFx.checked = config.shiftFx;
  chkLapHoldFx.checked = config.lapHoldFx;
  chkBootIntro.checked = config.bootIntro;
  chkReticle.checked = config.showReticle;
  chkSpatialMap3d.checked = config.spatialMap3d;
  chkSpatialDepthGhost.checked = config.spatialDepthGhost;
  syncMountUI();
  syncAspectRatioUI();
  chkThermalMap.checked = config.thermalMap;
  chkSectors.checked = config.showSectors;
  redlineInput.value = String(config.redlineRpm);
  coolantWarnInput.value = String(config.coolantWarnC);
  coolantAlertInput.value = String(config.coolantAlertC);
  if (oilWarnInput) oilWarnInput.value = String(config.oilWarnC);
  if (oilAlertInput) oilAlertInput.value = String(config.oilAlertC);
  syncMagiSlotsUI();
  if (resolutionSelect && ['source', '1080p', '720p'].includes(savedPrefs.resolution)) {
    resolutionSelect.value = savedPrefs.resolution;
  }
  if (qualitySelect && ['high', 'balanced', 'compact'].includes(savedPrefs.quality)) {
    qualitySelect.value = savedPrefs.quality;
  }
  if (audioModeSelect && ['keep', 'mute'].includes(savedPrefs.audioMode)) {
    audioModeSelect.value = savedPrefs.audioMode;
  }
  if (lapBufferSelect && ['0', 'standard', 'long'].includes(savedPrefs.lapBuffer)) {
    lapBufferSelect.value = savedPrefs.lapBuffer;
  }
  if (chkNotifyDone && typeof savedPrefs.notifyDone === 'boolean') {
    chkNotifyDone.checked = savedPrefs.notifyDone;
  }

  syncRangeCss(opacitySlider);
  syncRangeCss(gSwaySlider);
  syncRangeCss(visorCurveSlider);
  syncRangeCss(visorCASlider);
  syncRangeCss(syncSlider);
  syncRangeCss(scrubSlider);
  applyUiLanguage(uiLang);
  startRenderLoop();
  connectQueueEvents();
  initUpdateSystem();

  try {
    const [themesRes, projRes, jobsRes] = await Promise.all([
      fetch('/api/themes'),
      fetch('/api/projects'),
      fetch('/api/jobs'),
    ]);
    const { themes } = await themesRes.json();
    const {
      projects,
      hiddenCount,
      platform,
      nativePicker,
      hwEncoders,
      exportsDir,
      defaultExportsDir,
      isCustom,
    } = await projRes.json();
    const { jobs } = await jobsRes.json();

    populateHwBackends(hwEncoders);
    syncExportsDirUI({ exportsDir, defaultExportsDir, isCustom, nativePicker });

    // Hide native picker buttons ONLY on environments without macOS/Windows/Linux dialog support
    if (nativePicker === false) {
      importQuickGrid.hidden = true;
      pickVideoBtn.hidden = true;
      pickTelemetryBtn.hidden = true;
      if (pickExportsDirBtn) pickExportsDirBtn.hidden = true;
    }
    if (platform === 'win32') {
      importMp4Input.placeholder = 'C:\\Users\\...\\GX010034.MP4';
    } else if (platform && platform !== 'darwin') {
      importMp4Input.placeholder = '/home/.../GX010034.MP4';
    }

    populateThemes(themes || [BASE_THEME]);
    applyConsoleThemeAccent(getActiveTheme());
    renderQueueUI(jobs || []);

    populateProjectsSelect(projects || [], null, hiddenCount ?? 0);

    if (projects && projects.length > 0) {
      await loadProject(projects[0].id);
    } else {
      syncErrorKey = 'syncNoFiles';
      syncBadge.textContent = t().syncNoFiles;
      syncDetail.textContent = t().syncDetailEmpty;
    }

    // Launch first-time onboarding briefing smoothly after initial frame is visible
    if (!hasCompletedTour()) {
      setTimeout(() => {
        if (!importDialog.open && !isTourOpen()) {
          openTour({ manual: false });
        }
      }, 450);
    }
  } catch (err) {
    syncErrorKey = 'syncServerFail';
    syncBadge.classList.add('error');
    syncBadge.textContent = t().syncServerFail;
    syncDetail.textContent = err?.message || t().syncServerFail;
  }
}

// ===== FIRST-TIME PILOT BRIEFING GUIDED TOUR =====
const openGuideBtn = document.getElementById('openGuideBtn');
const tourBackdrop = document.getElementById('tourBackdrop');
const tourMaskHole = document.getElementById('tourMaskHole');
const tourSpotlight = document.getElementById('tourSpotlight');
const onboardingTour = document.getElementById('onboardingTour');
const tourStepBadge = document.getElementById('tourStepBadge');
const tourKicker = document.getElementById('tourKicker');
const tourTitle = document.getElementById('tourTitle');
const tourBody = document.getElementById('tourBody');
const tourTip = document.getElementById('tourTip');
const tourSegments = document.getElementById('tourSegments');
const tourCloseBtn = document.getElementById('tourCloseBtn');
const tourLangBar = document.getElementById('tourLangBar');
const tourSkipBtn = document.getElementById('tourSkipBtn');
const tourPrevBtn = document.getElementById('tourPrevBtn');
const tourNextBtn = document.getElementById('tourNextBtn');

function syncTourLangBar() {
  if (!tourLangBar) return;
  tourLangBar.querySelectorAll('.tour-lang-btn').forEach((btn) => {
    const isCurrent = btn.dataset.lang === uiLang;
    btn.classList.toggle('active', isCurrent);
    btn.setAttribute('aria-pressed', String(isCurrent));
  });
}

if (tourLangBar) {
  tourLangBar.addEventListener('click', (e) => {
    const btn = e.target.closest('.tour-lang-btn');
    if (!btn || !btn.dataset.lang) return;
    setUserUiLanguage(btn.dataset.lang);
  });
}

const TOUR_STEPS = [
  {
    selector: '.session-bar',
    placement: 'bottom',
    pad: 6,
    tab: 'style',
    titleKey: 'tourStep1Title',
    bodyKey: 'tourStep1Body',
    tipKey: 'tourStep1Tip',
  },
  {
    selector: '[data-pane="style"] .group:nth-child(2)',
    placement: 'left',
    pad: 6,
    tab: 'style',
    titleKey: 'tourStep2Title',
    bodyKey: 'tourStep2Body',
    tipKey: 'tourStep2Tip',
  },
  {
    selector: '[data-pane="mount"] .group:first-child',
    placement: 'left',
    pad: 6,
    tab: 'mount',
    titleKey: 'tourStep3Title',
    bodyKey: 'tourStep3Body',
    tipKey: 'tourStep3Tip',
  },
  {
    selector: '.transport-dock',
    placement: 'top',
    pad: 6,
    tab: 'style',
    titleKey: 'tourStep4Title',
    bodyKey: 'tourStep4Body',
    tipKey: 'tourStep4Tip',
  },
  {
    selector: '.dock-footer',
    placement: 'left',
    pad: 6,
    tab: 'queue',
    titleKey: 'tourStep5Title',
    bodyKey: 'tourStep5Body',
    tipKey: 'tourStep5Tip',
  },
];

let tourActive = false;
let tourStepIdx = 0;
let tourOpenedManually = false;

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

function hasCompletedTour() {
  try {
    return localStorage.getItem(TOUR_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

function markTourCompleted() {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, 'done');
  } catch {}
}

function isTourOpen() {
  return tourActive;
}

function positionTourCard(targetRect, preferredPlacement) {
  if (!onboardingTour) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 14;
  const gap = 14;
  const cardRect = onboardingTour.getBoundingClientRect();
  const cw = cardRect.width || 376;
  const ch = cardRect.height || 240;

  const tryPlace = (side) => {
    if (side === 'bottom') {
      return {
        top: targetRect.bottom + gap,
        left: targetRect.left + targetRect.width / 2 - cw / 2,
        fits: targetRect.bottom + gap + ch + margin <= vh,
      };
    }
    if (side === 'top') {
      return {
        top: targetRect.top - gap - ch,
        left: targetRect.left + targetRect.width / 2 - cw / 2,
        fits: targetRect.top - gap - ch >= margin,
      };
    }
    if (side === 'left') {
      return {
        top: targetRect.top + targetRect.height / 2 - ch / 2,
        left: targetRect.left - gap - cw,
        fits: targetRect.left - gap - cw >= margin,
      };
    }
    return {
      top: targetRect.top + targetRect.height / 2 - ch / 2,
      left: targetRect.right + gap,
      fits: targetRect.right + gap + cw + margin <= vw,
    };
  };

  const order = [preferredPlacement, 'left', 'bottom', 'top', 'right'].filter(
    (v, i, arr) => arr.indexOf(v) === i
  );
  let chosen = tryPlace(order[0]);
  for (const side of order) {
    const candidate = tryPlace(side);
    if (candidate.fits) {
      chosen = candidate;
      break;
    }
  }

  const clampedLeft = Math.max(margin, Math.min(vw - cw - margin, Math.round(chosen.left)));
  const clampedTop = Math.max(margin, Math.min(vh - ch - margin, Math.round(chosen.top)));
  onboardingTour.style.left = `${clampedLeft}px`;
  onboardingTour.style.top = `${clampedTop}px`;
}

function renderTourStep() {
  if (!tourActive || !onboardingTour) return;
  const step = TOUR_STEPS[tourStepIdx];
  if (!step) return;
  const dict = t();

  if (step.tab) {
    activateTab(step.tab);
    const dockBody = document.querySelector('.dock-body');
    if (dockBody) dockBody.scrollTop = 0;
  }

  tourStepBadge.textContent = `${String(tourStepIdx + 1).padStart(2, '0')} / ${String(TOUR_STEPS.length).padStart(2, '0')}`;
  tourKicker.textContent = dict.tourKicker;
  tourTitle.textContent = dict[step.titleKey] || '';
  tourBody.textContent = dict[step.bodyKey] || '';
  const tipText = dict[step.tipKey] || '';
  tourTip.textContent = tipText;
  tourTip.hidden = !tipText;

  tourSkipBtn.textContent = dict.tourSkip;
  tourPrevBtn.textContent = dict.tourPrev;
  tourPrevBtn.hidden = tourStepIdx === 0;
  tourNextBtn.textContent = tourStepIdx === TOUR_STEPS.length - 1 ? dict.tourDone : dict.tourNext;

  // Rebuild clickable progress segments
  tourSegments.innerHTML = '';
  TOUR_STEPS.forEach((_, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tour-seg${idx < tourStepIdx ? ' done' : ''}${idx === tourStepIdx ? ' active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(idx === tourStepIdx));
    btn.setAttribute('aria-label', `${idx + 1} / ${TOUR_STEPS.length}`);
    btn.addEventListener('click', () => {
      tourStepIdx = idx;
      renderTourStep();
    });
    tourSegments.appendChild(btn);
  });

  // Compute target rect after tab layout settles
  requestAnimationFrame(() => {
    if (!tourActive) return;
    const target = document.querySelector(step.selector);
    if (!target) return;
    const r = target.getBoundingClientRect();
    const pad = step.pad || 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x = Math.max(4, Math.round(r.left - pad));
    const y = Math.max(4, Math.round(r.top - pad));
    const w = Math.max(24, Math.min(vw - x - 4, Math.round(r.width + pad * 2)));
    const h = Math.max(24, Math.min(vh - y - 4, Math.round(r.height + pad * 2)));

    if (tourMaskHole) {
      tourMaskHole.setAttribute('x', String(x));
      tourMaskHole.setAttribute('y', String(y));
      tourMaskHole.setAttribute('width', String(w));
      tourMaskHole.setAttribute('height', String(h));
    }
    if (tourSpotlight) {
      tourSpotlight.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      tourSpotlight.style.width = `${w}px`;
      tourSpotlight.style.height = `${h}px`;
    }
    positionTourCard({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }, step.placement);
  });
}

function openTour({ manual = false } = {}) {
  if (!onboardingTour) return;
  tourActive = true;
  tourStepIdx = 0;
  tourOpenedManually = manual;
  onboardingTour.removeAttribute('data-closing');

  if (tourBackdrop) {
    tourBackdrop.hidden = false;
    requestAnimationFrame(() => tourBackdrop.classList.add('is-visible'));
  }

  if (typeof onboardingTour.showPopover === 'function') {
    try {
      if (!onboardingTour.matches(':popover-open')) onboardingTour.showPopover();
    } catch {
      onboardingTour.classList.add('is-fallback-open');
    }
  } else {
    onboardingTour.classList.add('is-fallback-open');
  }

  renderTourStep();

  // Route focus immediately only on explicit user invocation (avoid hijacking focus on initial page load)
  if (manual && tourNextBtn) {
    requestAnimationFrame(() => tourNextBtn.focus());
  }
}

async function closeTour(persist = true) {
  if (!tourActive || !onboardingTour) return;
  tourActive = false;
  if (persist) markTourCompleted();

  if (tourBackdrop) {
    tourBackdrop.classList.remove('is-visible');
  }

  if (!supportsTopLayerExit()) {
    onboardingTour.setAttribute('data-closing', '');
    const anims = onboardingTour.getAnimations({ subtree: true });
    if (anims.length > 0) {
      await Promise.race([
        Promise.allSettled(anims.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 350)),
      ]);
    }
    onboardingTour.removeAttribute('data-closing');
  }

  if (typeof onboardingTour.hidePopover === 'function') {
    try {
      if (onboardingTour.matches(':popover-open')) onboardingTour.hidePopover();
    } catch {}
  }
  onboardingTour.classList.remove('is-fallback-open');

  if (tourBackdrop) {
    setTimeout(() => {
      if (!tourActive) tourBackdrop.hidden = true;
    }, 220);
  }

  activateTab('style');
  if (tourOpenedManually && openGuideBtn) {
    openGuideBtn.focus();
  }
}

function advanceTour(delta) {
  const next = tourStepIdx + delta;
  if (next < 0) return;
  if (next >= TOUR_STEPS.length) {
    closeTour(true);
    return;
  }
  tourStepIdx = next;
  renderTourStep();
}

if (openGuideBtn) openGuideBtn.addEventListener('click', () => openTour({ manual: true }));
if (tourCloseBtn) tourCloseBtn.addEventListener('click', () => closeTour(true));
if (tourSkipBtn) tourSkipBtn.addEventListener('click', () => closeTour(true));
if (tourPrevBtn) tourPrevBtn.addEventListener('click', () => advanceTour(-1));
if (tourNextBtn) tourNextBtn.addEventListener('click', () => advanceTour(1));

// ===== 16:9 / 9:16 ASPECT RATIO & VERTICAL FRAMING CONTROLS =====
function syncAspectRatioUI() {
  const isVert = config.aspectRatio === '9:16';
  const targetW = isVert ? 1080 : 1920;
  const targetH = isVert ? 1920 : 1080;

  if (hudSourceCanvas.width !== targetW || hudSourceCanvas.height !== targetH) {
    hudSourceCanvas.width = targetW;
    hudSourceCanvas.height = targetH;
  }
  if (hudCanvas.width !== targetW || hudCanvas.height !== targetH) {
    hudCanvas.width = targetW;
    hudCanvas.height = targetH;
  }

  if (stageFrame) {
    stageFrame.classList.toggle('is-vertical', isVert);
    stageFrame.dataset.vfit = config.verticalFit;
    stageFrame.style.setProperty('--vpan', `${50 + (Number(config.verticalPan) || 0)}%`);
  }

  document.querySelectorAll('.aspect-btn').forEach((btn) => {
    const active = btn.dataset.aspect === config.aspectRatio;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  if (canvasResMeta) {
    canvasResMeta.textContent = isVert ? '1080×1920' : '1920×1080';
  }
  if (verticalControls) verticalControls.hidden = !isVert;
  document.querySelectorAll('[data-vfit]').forEach((btn) => {
    const active = btn.dataset.vfit === config.verticalFit;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  if (verticalPanField) verticalPanField.hidden = config.verticalFit !== 'crop';
  if (verticalPanSlider) {
    verticalPanSlider.value = String(config.verticalPan);
    syncRangeCss(verticalPanSlider);
  }
  if (verticalPanVal) {
    const v = Number(config.verticalPan) || 0;
    verticalPanVal.textContent = `${v > 0 ? '+' : ''}${v}%`;
  }
  syncLayoutUI();
  updateFooterSummary();
}

document.querySelectorAll('.aspect-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const next = btn.dataset.aspect === '9:16' ? '9:16' : '16:9';
    if (config.aspectRatio === next) return;
    config.aspectRatio = next;
    syncAspectRatioUI();
    savePrefs();
    scheduleRender();
  });
});

document.querySelectorAll('[data-vfit]').forEach((btn) => {
  btn.addEventListener('click', () => {
    config.verticalFit = btn.dataset.vfit === 'letterbox' ? 'letterbox' : 'crop';
    syncAspectRatioUI();
    savePrefs();
    scheduleRender();
  });
});

if (verticalPanSlider) {
  verticalPanSlider.addEventListener('input', () => {
    config.verticalPan = parseInt(verticalPanSlider.value, 10) || 0;
    syncAspectRatioUI();
    savePrefs();
    scheduleRender();
  });
}

window.addEventListener('resize', () => {
  if (tourActive) renderTourStep();
});

// ===== APPLICATION HOT-UPDATE & VERSION CONTROLLER =====
const updateBadgeBtn = document.getElementById('updateBadgeBtn');
const updateBadgeText = document.getElementById('updateBadgeText');
const updateDialog = document.getElementById('updateDialog');
const closeUpdateBtn = document.getElementById('closeUpdateBtn');
const updateCurrentLabel = document.getElementById('updateCurrentLabel');
const updateVerArrow = document.getElementById('updateVerArrow');
const updateTargetLabel = document.getElementById('updateTargetLabel');
const updateModeChip = document.getElementById('updateModeChip');
const updateStatusDesc = document.getElementById('updateStatusDesc');
const updateRollbackBanner = document.getElementById('updateRollbackBanner');
const updateNotesWrap = document.getElementById('updateNotesWrap');
const updateNotesBox = document.getElementById('updateNotesBox');
const updateProgressWrap = document.getElementById('updateProgressWrap');
const updateProgressLabel = document.getElementById('updateProgressLabel');
const updateProgressPct = document.getElementById('updateProgressPct');
const updateProgressFill = document.getElementById('updateProgressFill');
const updateErrorEl = document.getElementById('updateError');
const checkUpdateNowBtn = document.getElementById('checkUpdateNowBtn');
const rollbackUpdateBtn = document.getElementById('rollbackUpdateBtn');
const skipUpdateBtn = document.getElementById('skipUpdateBtn');
const applyUpdateBtn = document.getElementById('applyUpdateBtn');

let updateInfo = null;
let updateCheckingNow = false;
let updateBusy = false;

function formatPatchSize(bytes) {
  const n = Number(bytes || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n > 0) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return '~2 MB';
}

function renderUpdateUI() {
  if (!updateBadgeBtn || !updateDialog) return;
  const dict = I18N[uiLang] || I18N.en;
  const info = updateInfo;
  const curVer = info?.currentVersion || '1.3.2';
  if (updateDialog) {
    updateDialog.setAttribute('closedby', updateBusy ? 'none' : 'any');
  }

  // Topbar pill
  const hasNotify = Boolean(info?.shouldNotify && info?.latestVersion);
  updateBadgeBtn.classList.toggle('has-update', hasNotify);
  if (updateBadgeText) {
    updateBadgeText.textContent = hasNotify ? `↑ v${info.latestVersion}` : `v${curVer}`;
  }

  if (updateCurrentLabel) {
    updateCurrentLabel.textContent = `v${curVer}`;
  }

  const showTarget = Boolean(info?.updateAvailable && info?.latestVersion);
  if (updateVerArrow) updateVerArrow.hidden = !showTarget;
  if (updateTargetLabel) {
    updateTargetLabel.hidden = !showTarget;
    updateTargetLabel.textContent = showTarget ? `v${info.latestVersion}` : '';
  }

  if (updateModeChip) {
    updateModeChip.classList.remove('is-hot', 'is-full');
    if (updateCheckingNow) {
      updateModeChip.textContent = dict.updateChipChecking;
    } else if (!info || !info.updateAvailable) {
      updateModeChip.textContent = dict.updateChipUpToDate;
    } else if (info.updateMode === 'hot-patch') {
      updateModeChip.classList.add('is-hot');
      updateModeChip.textContent = dict.updateChipHot(formatPatchSize(info.patch?.size));
    } else if (info.updateMode === 'full-installer') {
      updateModeChip.classList.add('is-full');
      updateModeChip.textContent = dict.updateChipFull;
    } else {
      updateModeChip.textContent = dict.updateChipSource;
    }
  }

  if (updateStatusDesc) {
    if (updateCheckingNow) {
      updateStatusDesc.textContent = dict.updateChecking;
    } else if (info?.error && !info?.updateAvailable) {
      updateStatusDesc.textContent = dict.updateDescError(info.error);
    } else if (!info || !info.updateAvailable) {
      updateStatusDesc.textContent = dict.updateDescUpToDate(curVer, Boolean(info?.isHotPatched));
    } else if (info.updateMode === 'hot-patch') {
      updateStatusDesc.textContent = dict.updateDescHot(info.latestVersion, formatPatchSize(info.patch?.size));
    } else if (info.updateMode === 'full-installer') {
      updateStatusDesc.textContent = dict.updateDescFull(info.latestVersion);
    } else {
      updateStatusDesc.textContent = dict.updateDescSource(info.latestVersion);
    }
  }

  if (updateRollbackBanner) {
    const rb = info?.lastRollback;
    if (rb && rb.failedVersion) {
      updateRollbackBanner.hidden = false;
      updateRollbackBanner.textContent = dict.updateRollbackNotice(rb.failedVersion, rb.reason || 'boot error');
    } else {
      updateRollbackBanner.hidden = true;
    }
  }

  if (updateNotesWrap && updateNotesBox) {
    const cleanNotes = String(info?.notes || '').trim();
    if (info?.updateAvailable && cleanNotes) {
      updateNotesWrap.hidden = false;
      updateNotesBox.textContent = cleanNotes;
    } else {
      updateNotesWrap.hidden = true;
    }
  }

  if (rollbackUpdateBtn) {
    rollbackUpdateBtn.hidden = !(info?.isHotPatched && info?.supportsHotUpdate);
    rollbackUpdateBtn.disabled = updateBusy;
  }

  if (checkUpdateNowBtn) {
    checkUpdateNowBtn.disabled = updateCheckingNow || updateBusy;
    checkUpdateNowBtn.textContent = updateCheckingNow ? dict.updateChecking : dict.updateCheckNow;
  }

  if (skipUpdateBtn) {
    skipUpdateBtn.hidden = !(info?.updateAvailable && !updateBusy);
    skipUpdateBtn.disabled = updateBusy;
  }

  if (applyUpdateBtn) {
    if (!info?.updateAvailable) {
      applyUpdateBtn.hidden = true;
    } else {
      applyUpdateBtn.hidden = false;
      applyUpdateBtn.disabled = updateBusy;
      if (info.updateMode === 'hot-patch') {
        applyUpdateBtn.textContent = dict.updateBtnApplyHot;
      } else if (info.updateMode === 'full-installer') {
        applyUpdateBtn.textContent = dict.updateBtnDownloadFull;
      } else {
        applyUpdateBtn.textContent = dict.updateBtnOpenRelease;
      }
    }
  }
}

async function fetchUpdateCheck(force = false) {
  updateCheckingNow = true;
  if (updateErrorEl) updateErrorEl.hidden = true;
  renderUpdateUI();
  try {
    const res = await fetch('/api/update/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    });
    if (res.ok) {
      updateInfo = await res.json();
    }
  } catch {
    // offline safe
  } finally {
    updateCheckingNow = false;
    renderUpdateUI();
  }
}

async function waitForRestartAndReload(expectedVersion) {
  const dict = I18N[uiLang] || I18N.en;
  let sawDown = false;
  for (let i = 0; i < 65; i++) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.ok) {
        const health = await res.json();
        if ((expectedVersion && health.version === expectedVersion) || sawDown) {
          if (updateProgressLabel) {
            updateProgressLabel.textContent = dict.updatePhaseReloading(health.version || expectedVersion || '');
          }
          if (updateProgressPct) updateProgressPct.textContent = '100%';
          if (updateProgressFill) updateProgressFill.style.width = '100%';
          setTimeout(() => window.location.reload(), 450);
          return;
        }
      }
    } catch {
      sawDown = true;
    }
  }
  // If the server did not come back within timeout, surface a clear manual-reopen hint instead of reloading into a dead page
  updateBusy = false;
  if (updateErrorEl) {
    updateErrorEl.hidden = false;
    updateErrorEl.textContent = dict.updateRestartTimeout || 'Patch installed! Please quit and reopen EVA Telemetry Studio to launch the new version.';
  }
  renderUpdateUI();
}

async function runHotUpdateFlow() {
  if (!updateInfo || updateBusy) return;
  const dict = I18N[uiLang] || I18N.en;

  if (updateInfo.updateMode !== 'hot-patch') {
    const targetUrl = updateInfo.installer?.url || updateInfo.releaseUrl;
    if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  updateBusy = true;
  if (updateErrorEl) updateErrorEl.hidden = true;
  if (updateProgressWrap) updateProgressWrap.hidden = false;
  if (updateProgressLabel) updateProgressLabel.textContent = dict.updatePhaseDownloading;
  if (updateProgressPct) updateProgressPct.textContent = '5%';
  if (updateProgressFill) updateProgressFill.style.width = '5%';
  renderUpdateUI();

  const pollTimer = setInterval(async () => {
    try {
      const r = await fetch('/api/update/status', { cache: 'no-store' });
      if (!r.ok) return;
      const snap = await r.json();
      const job = snap?.job;
      if (!job) return;
      const pct = Math.max(2, Math.min(100, Number(job.percent || 0)));
      if (updateProgressPct) updateProgressPct.textContent = `${pct}%`;
      if (updateProgressFill) updateProgressFill.style.width = `${pct}%`;
      if (updateProgressLabel) {
        if (job.state === 'downloading') updateProgressLabel.textContent = dict.updatePhaseDownloading;
        else if (job.state === 'verifying') updateProgressLabel.textContent = dict.updatePhaseVerifying;
        else if (job.state === 'extracting') updateProgressLabel.textContent = dict.updatePhaseExtracting;
        else if (job.state === 'ready') updateProgressLabel.textContent = dict.updatePhaseRestarting;
      }
    } catch {
      // server may already be restarting
    }
  }, 300);

  try {
    const res = await fetch('/api/update/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoRestart: true }),
    });
    const body = await res.json().catch(() => ({}));
    clearInterval(pollTimer);
    if (!res.ok) {
      throw new Error(body?.error || `HTTP ${res.status}`);
    }
    if (updateProgressLabel) updateProgressLabel.textContent = dict.updatePhaseRestarting;
    if (updateProgressPct) updateProgressPct.textContent = '100%';
    if (updateProgressFill) updateProgressFill.style.width = '100%';
    await waitForRestartAndReload(body.targetVersion || updateInfo.latestVersion);
  } catch (err) {
    clearInterval(pollTimer);
    updateBusy = false;
    if (updateProgressWrap) updateProgressWrap.hidden = true;
    if (updateErrorEl) {
      updateErrorEl.hidden = false;
      updateErrorEl.textContent = err?.message || 'Update failed';
    }
    renderUpdateUI();
  }
}

async function runRollbackFlow() {
  if (updateBusy) return;
  const dict = I18N[uiLang] || I18N.en;
  if (!window.confirm(dict.updateRollbackConfirm)) return;

  updateBusy = true;
  if (updateErrorEl) updateErrorEl.hidden = true;
  if (updateProgressWrap) updateProgressWrap.hidden = false;
  if (updateProgressLabel) updateProgressLabel.textContent = dict.updatePhaseRestarting;
  if (updateProgressPct) updateProgressPct.textContent = '100%';
  if (updateProgressFill) updateProgressFill.style.width = '100%';
  renderUpdateUI();

  try {
    const res = await fetch('/api/update/rollback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
    await waitForRestartAndReload(body.bundledVersion || updateInfo?.bundledVersion);
  } catch (err) {
    updateBusy = false;
    if (updateProgressWrap) updateProgressWrap.hidden = true;
    if (updateErrorEl) {
      updateErrorEl.hidden = false;
      updateErrorEl.textContent = err?.message || 'Rollback failed';
    }
    renderUpdateUI();
  }
}

function initUpdateSystem() {
  if (!updateBadgeBtn || !updateDialog) return;

  // Prevent Escape key dismissal while a hot-update download/restart is active
  updateDialog.addEventListener('cancel', (event) => {
    if (updateBusy) event.preventDefault();
  });

  // Mandatory light-dismiss fallback for browsers without <dialog closedby="any"> (e.g., Safari)
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    updateDialog.addEventListener('click', (event) => {
      if (event.target !== updateDialog || updateBusy) return;
      const rect = updateDialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) updateDialog.close();
    });
  }

  updateBadgeBtn.addEventListener('click', () => {
    renderUpdateUI();
    if (!updateDialog.open) updateDialog.showModal();
    if (!updateCheckingNow && (!updateInfo || updateInfo.error)) fetchUpdateCheck(false);
  });

  if (closeUpdateBtn) {
    closeUpdateBtn.addEventListener('click', () => {
      if (!updateBusy) updateDialog.close();
    });
  }

  if (checkUpdateNowBtn) {
    checkUpdateNowBtn.addEventListener('click', () => fetchUpdateCheck(true));
  }

  if (skipUpdateBtn) {
    skipUpdateBtn.addEventListener('click', async () => {
      if (!updateInfo?.latestVersion) return;
      try {
        const res = await fetch('/api/update/skip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ version: updateInfo.latestVersion }),
        });
        if (res.ok) updateInfo = await res.json();
      } catch {
        // ignore
      }
      renderUpdateUI();
      updateDialog.close();
    });
  }

  if (applyUpdateBtn) {
    applyUpdateBtn.addEventListener('click', () => runHotUpdateFlow());
  }

  if (rollbackUpdateBtn) {
    rollbackUpdateBtn.addEventListener('click', () => runRollbackFlow());
  }

  // Fast initial version read + non-blocking update check
  fetch('/api/update/status')
    .then((r) => (r.ok ? r.json() : null))
    .then((snap) => {
      if (snap) {
        updateInfo = snap;
        renderUpdateUI();
      }
    })
    .catch(() => {})
    .finally(() => {
      setTimeout(() => fetchUpdateCheck(false), 1200);
    });
}

let activeExportsDirState = { exportsDir: '', defaultExportsDir: '', isCustom: false, nativePicker: true };

function formatExportsDirDisplay(fullPath) {
  if (!fullPath) return '';
  // Compact home prefix cleanly on macOS/Linux (e.g. /Users/name/Movies/... -> ~/Movies/...)
  const macMatch = fullPath.match(/^\/Users\/[^/]+(\/.*)?$/);
  if (macMatch) return `~${macMatch[1] || ''}`;
  const linuxMatch = fullPath.match(/^\/home\/[^/]+(\/.*)?$/);
  if (linuxMatch) return `~${linuxMatch[1] || ''}`;
  return fullPath;
}

function splitExportsDirDisplay(fullPath) {
  if (!fullPath) return { parent: '', leaf: '' };
  const compact = formatExportsDirDisplay(fullPath);
  if (/^[A-Za-z]:[\\/]?$/.test(compact)) {
    return { parent: '', leaf: `${compact.slice(0, 2)}\\` };
  }
  const trimmed = compact.replace(/[\\/]+$/, '');
  const sep = trimmed.includes('\\') && !trimmed.includes('/') ? '\\' : '/';
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 1) return { parent: '', leaf: trimmed || fullPath };
  const leaf = parts[parts.length - 1];
  const parentParts = parts.slice(0, -1);
  // Keep at most the root (~ or drive) + immediate parent so the actual target folder name is ALWAYS crystal clear!
  const shortParent =
    parentParts.length > 2
      ? `${parentParts[0]}${sep}…${sep}${parentParts[parentParts.length - 1]}${sep}`
      : `${parentParts.join(sep)}${sep}`;
  return { parent: shortParent, leaf };
}

function syncExportsDirUI(next = {}) {
  activeExportsDirState = { ...activeExportsDirState, ...next };
  const hasNative = activeExportsDirState.nativePicker !== false;
  if (pickExportsDirBtn) {
    pickExportsDirBtn.hidden = !hasNative;
    pickExportsDirBtn.title = activeExportsDirState.exportsDir || '';
  }
  if (exportsDirParent && exportsDirLeaf) {
    const { parent, leaf } = splitExportsDirDisplay(activeExportsDirState.exportsDir);
    exportsDirParent.textContent = parent;
    exportsDirLeaf.textContent = leaf;
  }
  if (exportsDirInput) {
    exportsDirInput.hidden = hasNative;
    exportsDirInput.value = activeExportsDirState.exportsDir || '';
    exportsDirInput.title = activeExportsDirState.exportsDir || '';
  }
  if (resetExportsDirBtn) {
    resetExportsDirBtn.hidden = !activeExportsDirState.isCustom;
  }
}

async function chooseExportsDirNative() {
  if (!pickExportsDirBtn || pickExportsDirBtn.disabled) return;
  pickExportsDirBtn.disabled = true;
  pickExportsDirBtn.classList.add('is-loading');
  pickExportsDirBtn.setAttribute('aria-busy', 'true');
  try {
    const res = await fetch('/api/settings/exports-dir/pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (!data.cancelled) {
      syncExportsDirUI(data);
      showFooterToast(t().toastExportsDirUpdated(formatExportsDirDisplay(data.exportsDir)));
    }
  } catch (err) {
    showFooterToast(err.message || t().toastOpFail);
  } finally {
    pickExportsDirBtn.disabled = false;
    pickExportsDirBtn.classList.remove('is-loading');
    pickExportsDirBtn.removeAttribute('aria-busy');
  }
}

if (pickExportsDirBtn) {
  pickExportsDirBtn.addEventListener('click', chooseExportsDirNative);
}

if (exportsDirInput) {
  exportsDirInput.addEventListener('change', async () => {
    const raw = exportsDirInput.value.trim();
    try {
      const res = await fetch('/api/settings/exports-dir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(raw ? { path: raw } : { reset: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      syncExportsDirUI(data);
      showFooterToast(
        data.isCustom
          ? t().toastExportsDirUpdated(formatExportsDirDisplay(data.exportsDir))
          : t().toastExportsDirReset
      );
    } catch (err) {
      showFooterToast(err.message || t().toastOpFail);
      syncExportsDirUI();
    }
  });
}

if (openExportsDirBtn) {
  openExportsDirBtn.addEventListener('click', async () => {
    if (openExportsDirBtn.disabled) return;
    openExportsDirBtn.disabled = true;
    openExportsDirBtn.classList.add('is-loading');
    openExportsDirBtn.setAttribute('aria-busy', 'true');
    const startedAt = performance.now();
    try {
      const res = await fetch('/api/settings/exports-dir/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Cannot open folder');
      }
      const elapsed = performance.now() - startedAt;
      if (elapsed < 320) {
        await new Promise((r) => setTimeout(r, 320 - elapsed));
      }
    } catch (err) {
      showFooterToast(err.message || t().toastOpFail);
    } finally {
      openExportsDirBtn.disabled = false;
      openExportsDirBtn.classList.remove('is-loading');
      openExportsDirBtn.removeAttribute('aria-busy');
    }
  });
}

if (resetExportsDirBtn) {
  resetExportsDirBtn.addEventListener('click', async () => {
    if (resetExportsDirBtn.disabled) return;
    resetExportsDirBtn.disabled = true;
    try {
      const res = await fetch('/api/settings/exports-dir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      syncExportsDirUI(data);
      showFooterToast(t().toastExportsDirReset);
    } catch (err) {
      showFooterToast(err.message || t().toastOpFail);
    } finally {
      resetExportsDirBtn.disabled = false;
    }
  });
}

init();
