import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, canEncodeAudio, getFirstEncodableVideoCodec } from 'mediabunny';
import { assertPlayableMp4 } from './src/export/mp4.ts';
import {
  chooseExportFolder, folderExportSupported, forgetExportFolder, getRememberedFolder,
  queryFolderPermission, requestFolderPermission, reuseExportFolder, writeFileToFolder,
} from './src/export/folder.ts';
import {
  RIG_CHANGE_EVENT, RIG_VISIBILITY_EVENT,
  addRigPoint, basePositions, captureRigPose, cloneRig, computeMeshGeometry,
  computeRigidPieces, computeRigidTransform, connectRigPoints, emptyRig, insertJointOnConnection,
  layerBinding, moveRigPoint, normalizeRig, pointLayerIds, positionsAtFrame,
  removeRigConnection, removeRigPoint, rotateRigPoints, setLayerMode,
  setMeshResolution, setPointAssociation, setPrimaryPoint, translateRigPoints,
  writeRigPositions,
} from './src/rig/model.ts';
import { drawMeshGeometry, drawRigidGeometry } from './src/rig/render.ts';

(() => {
  let W = 1280;
  let H = 720;
  const MAX_DRAWING_FRAMES = 2400;
  const MAX_TIMELINE_SECONDS = 200;
  const BRUSH_STYLES = ['solid', 'storyboard', 'graphite', 'shading', 'calligraphy', 'crayon', 'airbrush', 'technical',
    'pencil', 'ink', 'watercolor', 'charcoal', 'marker', 'pixel'];
  const BETA_BRUSH_LABELS = { solid: 'Pincel', storyboard: 'Storyboard', graphite: 'Lápiz real', shading: 'Sombreado', calligraphy: 'Caligráfico', crayon: 'Cera', airbrush: 'Aerógrafo', technical: 'Técnico', pencil: 'Lápiz', ink: 'Tinta', watercolor: 'Acuarela', charcoal: 'Carboncillo', marker: 'Marcador', pixel: 'Pixel art' };
  const STORAGE_KEY = 'lig-projects-v1';
  const LEGACY_KEY = 'lig-project';
  const $ = (selector) => document.querySelector(selector);
  const backgroundCanvas = $('#backgroundCanvas');
  const referenceCanvas = $('#referenceCanvas');
  const art = $('#artCanvas');
  const onion = $('#onionCanvas');
  const sublayerBelowCanvas = $('#sublayerBelowCanvas');
  const sublayerAboveCanvas = $('#sublayerAboveCanvas');
  const preview = $('#previewCanvas');
  const framesRow = $('#framesRow');
  const ruler = $('#frameRuler');
  const playhead = $('#playhead');
  const guideCanvas = $('#guideCanvas');
  const pointRigCanvas = $('#pointRigCanvas');
  [backgroundCanvas, referenceCanvas, art, onion, sublayerBelowCanvas, sublayerAboveCanvas, preview, guideCanvas, pointRigCanvas].forEach((canvas) => {
    canvas.width = W;
    canvas.height = H;
  });
  const bgctx = backgroundCanvas.getContext('2d');
  const refctx = referenceCanvas.getContext('2d');
  const ctx = art.getContext('2d');
  const octx = onion.getContext('2d');
  const sbctx = sublayerBelowCanvas.getContext('2d');
  const sactx = sublayerAboveCanvas.getContext('2d');
  const pctx = preview.getContext('2d');
  const gctx = guideCanvas.getContext('2d');
  const rigctx = pointRigCanvas.getContext('2d');
  function setProjectCanvasSize(width, height) {
    W = Math.max(64, Math.min(4096, Math.round(Number(width) || 1280)));
    H = Math.max(64, Math.min(4096, Math.round(Number(height) || 720)));
    [backgroundCanvas, referenceCanvas, art, onion, sublayerBelowCanvas, sublayerAboveCanvas, preview, guideCanvas, pointRigCanvas].forEach((canvas) => {
      canvas.width = W;
      canvas.height = H;
    });
    const stage = $('#canvasStage');
    if (stage) {
      stage.style.setProperty('--canvas-aspect', `${W} / ${H}`);
      stage.style.aspectRatio = `${W} / ${H}`;
    }
    const caption = $('.stage-caption > span:last-child');
    if (caption) {
      const gcd = (a, b) => b ? gcd(b, a % b) : a;
      const ratio = gcd(W, H);
      caption.innerHTML = `${W} × ${H} px <span class="caption-separator">·</span> ${W / ratio}:${H / ratio}`;
    }
  }

  let projects = [];
  let activeProjectId = '';
  let projectName = 'Pequeño salto';
  let frames = [];
  let clips = [];
  let activeClipId = '';
  let activeSublayerId = '';
  let stretchFrameEnabled = true;
  let activeStretchBarFrame = null;
  let inlineStretchHistoryKey = '';
  let stretchGripDragState = null;
  let lastGripDragEnd = 0;
  // Regla guía: vive en su propio lienzo (#guideCanvas), nunca se pinta en el
  // arte ni entra en la exportación; solo restringe los trazos al activarse.
  const rulerGuide = {
    active: false, visible: true, locked: false, type: 'line',
    line: { x1: 0, y1: 0, x2: 0, y2: 0 },
    circle: { cx: 0, cy: 0, r: 0 },
  };
  let guideDrag = null;
  let bonesMode = false;
  let activeBoneId = '';
  let boneDrag = null;
  let boneMoveMode = false;
  // Rig por puntos: el diálogo React comparte este estado con el lienzo legacy.
  let rigPanelOpen = false;
  let rigInteractionEnabled = false;
  let activeRigPointId = '';
  let activeRigLayerId = '';
  let rigTool = 'select';
  let rigConnectSourceId = '';
  let rigDrag = null;
  let rigRevision = 0;
  const RIG_LAYER_COLORS = ['#f39a7f', '#78c6b1', '#8ea7ef', '#e5bd68', '#c695e8', '#e77fa4', '#75c7df', '#a9d47a'];
  // Modo Libre: clave seleccionada en la pista continua y su arrastre.
  let freeSelectedFrame = null;
  let freeKfDrag = null;
  let freeKfEditHistory = false;
  let lastFrameTap = { index: -1, time: 0 };
  let lastClipTap = { id: '', time: 0 };
  let editingClipSettingsId = '';
  let rulerScrubActive = false;
  let resourceGroups = [];
  let activeResourceGroupId = 'all';
  let selectedStretchFrames = new Set();
  let lastFrameAnchor = 0;
  let frameClipboard = null;
  let paletteEditMode = false;
  let motionEditorFrame = 0;
  let motionTransformDraft = null;
  let frameTransformState = null;
  let shapeType = 'line';
  let shapeHoldTimer = null;
  let shapeHoldTriggered = false;
  let exportInProgress = false;
  let keyframeDraft = null;
  let keyframeDraftKey = '';
  let timelineMode = 'clips';
  let globalPlaybackFrame = 0;
  let framePlaybackCursor = 0;
  let clipMoveState = null;
  let lastClipDragId = '';
  let pendingAssetClipId = '';
  let pendingAssetType = '';
  const MEDIA_CACHE_LIMIT = 140;
  const mediaImageCache = new Map();
  const frameDataCache = new WeakMap();
  const audioElements = new Map();
  let current = 0;
  let fps = 12;
  let fillTolerance = 18;
  let fillHoldTimer = null;
  let fillHoldTriggered = false;
  let clipResizeState = null;
  let tool = 'brush';
  let color = '#26252b';
  let size = 5;
  let opacity = 1;
  let brushTip = 'round';
  let brushStyle = 'solid';
  let brushStampCache = null;
  let smoothing = 0.18;
  let hue = 0;
  let saturation = 0.15;
  let brightness = 0.17;
  let colorBeforePicker = '#26252b';
  let colorRecents = [];
  let drawing = false;
  let startPoint = null;
  let previousPoint = null;
  let onionOn = false;
  let betaPreferences = {
    onionEnabled: false, onionFrames: 1, onionOpacity: 18, loopPlayback: true,
    onionTintEnabled: true, onionPrevColor: '#f37c65', onionNextColor: '#5c9bea',
    brushesEnabled: false, brushStoryboard: true, brushGraphite: true, brushShading: true,
  };
  let isPlaying = false;
  let playTimer = 0;
  let playbackClock = null;
  let zoom = 1;
  let cameraRotation = 0;
  let panX = 0;
  let panY = 0;
  let navigationMode = false;
  let activePointers = new Map();
  let gestureMode = 'none';
  let gestureBaseline = null;
  let navigationStart = null;
  let drawPointerId = null;
  let strokeFrameSnapshot = null;
  let strokeBuffer = null;
  let strokeBase = null;
  const videoElements = new Map();
  const videoSeekResolvers = new Map();
  let pendingImagePlacement = null;
  let imagePlacementDrag = null;
  let undoStackBeforeStroke = [];
  let redoStackBeforeStroke = [];
  let gestureHideTimer = null;
  let spaceDown = false;
  let undoStack = [];
  let redoStack = [];
  let toastTimer = null;
  let saveDelay = null;
  let loadSequence = 0;
  let databasePromise = null;

  function createId() {
    return globalThis.crypto?.randomUUID?.() || `lig-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function makeCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    return canvas;
  }

  function blankFrame() {
    return makeCanvas();
  }

  function seedFrame(index) {
    const canvas = makeCanvas();
    const g = canvas.getContext('2d');
    g.save();
    g.strokeStyle = '#ede7df';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(110, 570);
    g.lineTo(1170, 570);
    g.stroke();
    g.restore();

    const t = index / 7;
    const bounce = Math.abs(Math.sin(t * Math.PI * 2));
    const x = 270 + t * 680;
    const y = 468 - bounce * 175;
    const squash = index === 0 || index === 4 ? 1.07 : 1;
    g.save();
    g.translate(x, y);
    g.scale(1 / squash, squash);
    g.save();
    g.globalAlpha = 0.13 + (1 - bounce) * 0.12;
    g.fillStyle = '#49454b';
    g.beginPath();
    g.ellipse(0, 116, 55 + bounce * 28, 9, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.fillStyle = '#f47d60';
    g.strokeStyle = '#342b2a';
    g.lineWidth = 5;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-48, 18);
    g.bezierCurveTo(-60, -18, -45, -75, -13, -88);
    g.bezierCurveTo(15, -101, 49, -75, 49, -36);
    g.bezierCurveTo(58, 4, 38, 31, 2, 34);
    g.bezierCurveTo(-21, 37, -40, 31, -48, 18);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#f47d60';
    g.beginPath();
    g.moveTo(-17, -78);
    g.quadraticCurveTo(-35, -124, -4, -96);
    g.quadraticCurveTo(2, -89, 3, -82);
    g.fill();
    g.stroke();
    g.fillStyle = '#29272a';
    if (index === 5) {
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(5, -44);
      g.quadraticCurveTo(12, -50, 19, -44);
      g.stroke();
    } else {
      g.beginPath();
      g.ellipse(12, -44, 4, 6, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.beginPath();
    g.ellipse(34, -39, 3, 4, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#342b2a';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(22, -28, 9, 0.2, 1.4);
    g.stroke();
    g.strokeStyle = '#342b2a';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-23, 27);
    g.lineTo(-32, 39);
    g.moveTo(24, 26);
    g.lineTo(34, 37);
    g.stroke();
    g.restore();
    if (index === 2 || index === 3) {
      g.strokeStyle = '#f1bd56';
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x - 93, y - 53);
      g.lineTo(x - 105, y - 61);
      g.moveTo(x + 78, y - 83);
      g.lineTo(x + 91, y - 94);
      g.stroke();
    }
    return canvas;
  }

  function invalidateFrameCache(canvas) {
    if (canvas) frameDataCache.delete(canvas);
  }

  function frameData(canvas) {
    if (!canvas) return '';
    if (frameDataCache.has(canvas)) return frameDataCache.get(canvas);
    const data = canvas.toDataURL('image/png');
    frameDataCache.set(canvas, data);
    return data;
  }

  function restoreData(data) {
    return new Promise((resolve) => {
      const canvas = makeCanvas();
      if (typeof data !== 'string' || !data.startsWith('data:image/')) {
        resolve(canvas);
        return;
      }
      const image = new Image();
      image.onload = () => {
        canvas.getContext('2d').drawImage(image, 0, 0, W, H);
        frameDataCache.set(canvas, data);
        resolve(canvas);
      };
      image.onerror = () => resolve(canvas);
      image.src = data;
    });
  }

  function activeRecord() {
    return projects.find((project) => project.id === activeProjectId);
  }
  function activeClip() {
    return clips.find((clip) => clip.id === activeClipId);
  }
  function timelineUnit() {
    const value = Number.parseFloat(getComputedStyle($('#framesViewport')).getPropertyValue('--timeline-unit'));
    return Number.isFinite(value) && value > 0 ? value : 59;
  }
  function syncTimelineScale() {
    const viewport = $('#framesViewport');
    if (!viewport) return;
    const base = Number(window.innerWidth) <= 760 ? 52 : 59;
    const unit = timelineMode === 'clips' ? Math.max(8, base * 12 / Math.max(1, fps)) : base;
    viewport.style.setProperty('--timeline-unit', `${unit.toFixed(3)}px`);
  }
  function timelinePad() {
    const value = Number.parseFloat(getComputedStyle($('#framesViewport')).getPropertyValue('--timeline-pad'));
    return Number.isFinite(value) && value >= 0 ? value : 10;
  }
  function setPlayheadPosition(cursor, mode = timelineMode) {
    const unit = timelineUnit();
    const pad = timelinePad();
    const safeCursor = Math.max(0, Number(cursor) || 0);
    const freeActive = mode === 'frames' && layerIsFreeLayer(activeSublayer(activeClip()));
    // En Modo Libre no hay celdas: el cabezal marca el tiempo exacto (sin
    // el medio fotograma que centra las celdas tradicionales).
    playhead.style.left = mode === 'clips' || freeActive
      ? `${pad + safeCursor * unit}px`
      : `${pad + safeCursor * unit + unit / 2}px`;
  }
  // Cursor del cabezal en el editor de fotogramas: tiempo real (suma de
  // exposiciones) y nunca el índice crudo; si no, al estirar un fotograma el
  // cabezal se desalineaba de la regla y de la celda seleccionada.
  function framesPlayheadCursor() {
    if (isPlaying) return framePlaybackCursor;
    const clip = activeClip();
    const layer = timelineMode === 'frames' && isEditableClip(clip) ? activeSublayer(clip) : null;
    if (layerIsFreeLayer(layer)) return framePlaybackCursor;
    return layer ? sublayerFrameStartTime(clip, layer, current) : current;
  }
  function normalizeFps(value, fallback = 12) {
    const numeric = Number(value);
    return Math.max(1, Math.min(60, Math.round(Number.isFinite(numeric) && numeric > 0 ? numeric : fallback)));
  }
  function timelineFrameLimit(rate = fps) {
    return Math.max(MAX_DRAWING_FRAMES, MAX_TIMELINE_SECONDS * normalizeFps(rate));
  }
  function clipStartSeconds(clip, sourceFps = fps) {
    const saved = Number(clip?.startSeconds);
    return Number.isFinite(saved) && saved >= 0 ? saved : Math.max(0, Number(clip?.start) || 0) / Math.max(1, sourceFps);
  }
  function clipDurationSeconds(clip, sourceFps = fps) {
    const saved = Number(clip?.durationSeconds);
    if (Number.isFinite(saved) && saved > 0) return saved;
    const sourceDuration = Number(clip?.sourceDuration);
    if (clip?.type === 'audio' && Number.isFinite(sourceDuration) && sourceDuration > 0) return sourceDuration;
    return Math.max(0.001, Number(clip?.duration) || 1) / Math.max(1, sourceFps);
  }
  function syncClipTimeSeconds(clip) {
    if (!clip) return;
    clip.startSeconds = Math.max(0, Number(clip.start) || 0) / Math.max(1, fps);
    clip.durationSeconds = Math.max(0.001, Number(clip.duration) || 1) / Math.max(1, fps);
  }
  function formatTimelineSeconds(frameCount, decimals = 2) {
    const seconds = Math.max(0, Number(frameCount) || 0) / Math.max(1, fps);
    return `${seconds.toFixed(decimals).replace('.', ',')} s`;
  }
  function parseSecondsInput(value) {
    const text = String(value ?? '').trim().replace(/\s*s$/i, '').replace(',', '.');
    if (!text) return NaN;
    const seconds = Number(text);
    return Number.isFinite(seconds) ? seconds : NaN;
  }
  function updateTimelineTimeInput(frame = globalPlaybackFrame, force = false) {
    const input = $('#timelineTimeInput');
    if (!input || (!force && document.activeElement === input)) return;
    input.value = (Math.max(0, Number(frame) || 0) / Math.max(1, fps)).toFixed(2).replace('.', ',');
  }
  function motionKeyframeTime(keyframe, sourceFps = fps) {
    const savedTime = Number(keyframe?.time);
    return Number.isFinite(savedTime) ? Math.max(0, savedTime)
      : Math.max(0, Number(keyframe?.frame) || 0) / Math.max(1, sourceFps);
  }
  function motionKeyframeAtFrame(clip, frame) {
    const time = Math.max(0, Number(frame) || 0) / Math.max(1, fps);
    return (clip?.keyframes || []).find((keyframe) => Math.abs(motionKeyframeTime(keyframe) - time) < 0.000001) || null;
  }
  function motionClipDurationFrames(clip) {
    return Math.max(0.001, Number(clip?.duration) || 1);
  }
  function motionClipLastPosition(clip) {
    return Math.max(0, motionClipDurationFrames(clip) - 0.000001);
  }
  function clipFrameBudget(clip) {
    return Math.max(0.001, timelineFrameLimit() - Math.max(0, Number(clip?.start) || 0));
  }
  function isEditableClip(clip) {
    return ['animation', 'reference'].includes(clip?.type);
  }
  function defaultLayerTransform() {
    return { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  }
  function normalizedTransform(value = {}) {
    return {
      x: Math.max(-1280, Math.min(1280, Number(value.x) || 0)),
      y: Math.max(-720, Math.min(720, Number(value.y) || 0)),
      scale: Math.max(0.25, Math.min(3, Number(value.scale) || 1)),
      rotation: Math.max(-180, Math.min(180, Number(value.rotation) || 0)),
      opacity: Math.max(0, Math.min(1, Number.isFinite(Number(value.opacity)) ? Number(value.opacity) : 1)),
    };
  }
  function getClipSublayers(clip) {
    if (!isEditableClip(clip)) return [];
    if (!Array.isArray(clip.sublayers) || !clip.sublayers.length) {
      const id = createId();
      clip.baseSublayerId = id;
      clip.activeSublayerId = id;
      clip.sublayers = [{ id, name: 'Capa 1', type: clip.type, visible: true, opacity: 1, keyframes: [], current: Number(clip.current) || 0 }];
      if (!Array.isArray(clip.frames) || !clip.frames.length) clip.frames = [frameData(blankFrame())];
    }
    if (!clip.sublayers.some((layer) => layer.id === clip.baseSublayerId)) clip.baseSublayerId = clip.sublayers[0].id;
    if (!clip.sublayers.some((layer) => layer.id === clip.activeSublayerId)) clip.activeSublayerId = clip.baseSublayerId;
    return clip.sublayers;
  }
  function getSublayerFrames(clip, layer) {
    if (!clip || !layer) return [];
    if (layer.id === clip.baseSublayerId) return Array.isArray(clip.frames) ? clip.frames : [];
    return Array.isArray(layer.frames) ? layer.frames : [];
  }
  function setSublayerFrames(clip, layer, frameDataList) {
    if (!clip || !layer) return;
    const saved = Array.isArray(frameDataList) ? frameDataList : [];
    const previousDurations = getSublayerDurations(clip, layer);
    if (layer.id === clip.baseSublayerId) clip.frames = saved;
    else layer.frames = saved;
    setSublayerDurations(clip, layer, saved.map((_, index) => previousDurations[index] || 1));
  }
  function normalizeFrameDurations(values, length, frameLimit = timelineFrameLimit()) {
    const limit = Math.max(1, Number(frameLimit) || timelineFrameLimit());
    let remaining = limit;
    const minimumExposure = 0.000001;
    return Array.from({ length }, (_, index) => {
      const raw = Number(values?.[index]);
      const requested = Number.isFinite(raw) && raw > 0 ? Math.max(minimumExposure, Math.min(limit, raw)) : 1;
      const minimumForRest = Math.max(0, length - index - 1) * minimumExposure;
      const exposure = Math.max(minimumExposure, Math.min(requested, remaining - minimumForRest));
      remaining -= exposure;
      return exposure;
    });
  }
  function getSublayerDurations(clip, layer) {
    const length = getSublayerFrames(clip, layer).length;
    const saved = layer?.id === clip?.baseSublayerId ? clip?.frameDurations : layer?.frameDurations;
    return normalizeFrameDurations(saved, length);
  }
  function getSublayerDurationSeconds(clip, layer, sourceFps = fps) {
    const durations = getSublayerDurations(clip, layer);
    const saved = layer?.id === clip?.baseSublayerId ? clip?.frameDurationSeconds : layer?.frameDurationSeconds;
    if (Array.isArray(saved) && saved.length === durations.length
      && saved.every((value) => Number.isFinite(Number(value)) && Number(value) > 0)) {
      return saved.map((value) => Number(value));
    }
    return durations.map((duration) => duration / Math.max(1, sourceFps));
  }
  function setSublayerDurations(clip, layer, values) {
    if (!clip || !layer) return;
    const length = getSublayerFrames(clip, layer).length;
    const durations = normalizeFrameDurations(values, length);
    const durationSeconds = durations.map((duration) => duration / Math.max(1, fps));
    if (layer.id === clip.baseSublayerId) {
      clip.frameDurations = durations;
      clip.frameDurationSeconds = durationSeconds;
    } else {
      layer.frameDurations = durations;
      layer.frameDurationSeconds = durationSeconds;
    }
  }
  function setSublayerDurationsFromSeconds(clip, layer, values, targetFps = fps) {
    if (!clip || !layer) return;
    const length = getSublayerFrames(clip, layer).length;
    const safeFps = Math.max(1, targetFps);
    const requestedSeconds = Array.from({ length }, (_, index) => {
      const value = Number(values?.[index]);
      return Number.isFinite(value) && value > 0 ? value : 1 / safeFps;
    });
    const durations = normalizeFrameDurations(requestedSeconds.map((seconds) => seconds * safeFps), length, timelineFrameLimit(safeFps));
    const durationSeconds = durations.map((duration) => duration / safeFps);
    if (layer.id === clip.baseSublayerId) {
      clip.frameDurations = durations;
      clip.frameDurationSeconds = durationSeconds;
    } else {
      layer.frameDurations = durations;
      layer.frameDurationSeconds = durationSeconds;
    }
  }
  function insertActiveFrame(index, canvas, exposure = 1) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    const durations = layer ? getSublayerDurations(clip, layer) : frames.map(() => 1);
    frames.splice(index, 0, canvas);
    frameTextBases.splice(index, 0, null);
    durations.splice(index, 0, Math.max(1, Math.min(120, Math.round(exposure))));
    if (layer) {
      layer.texts = activeLayerTexts(layer).map((entry) => ({
        ...entry, frame: entry.frame >= index ? entry.frame + 1 : entry.frame,
      }));
      setSublayerFrames(clip, layer, serializeFrames());
      setSublayerDurations(clip, layer, durations);
      layer.keyframes = (layer.keyframes || []).map((keyframe) => ({
        ...keyframe, frame: keyframe.frame >= index ? keyframe.frame + 1 : keyframe.frame,
      }));
      clip.duration = Math.max(Number(clip.duration) || 0, clipTimelineDuration(clip));
      syncClipTimeSeconds(clip);
    }
  }
  function removeActiveFrame(index) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    const durations = layer ? getSublayerDurations(clip, layer) : frames.map(() => 1);
    frames.splice(index, 1);
    frameTextBases.splice(index, 1);
    durations.splice(index, 1);
    if (layer) {
      if (!frames.length) {
        frames.push(blankFrame());
        frameTextBases.push(null);
        durations.push(1);
      }
      layer.texts = activeLayerTexts(layer)
        .filter((entry) => entry.frame !== index)
        .map((entry) => ({ ...entry, frame: entry.frame > index ? entry.frame - 1 : entry.frame }));
      setSublayerFrames(clip, layer, serializeFrames());
      setSublayerDurations(clip, layer, durations);
      layer.keyframes = (layer.keyframes || []).filter((keyframe) => keyframe.frame !== index)
        .map((keyframe) => ({ ...keyframe, frame: keyframe.frame > index ? keyframe.frame - 1 : keyframe.frame }));
      clip.duration = Math.max(1, Math.min(Number(clip.duration) || 1, Math.max(1, clipTimelineDuration(clip))));
      syncClipTimeSeconds(clip);
    }
    return durations;
  }
  function sublayerTimelineDuration(clip, layer) {
    return Math.min(timelineFrameLimit(), getSublayerDurations(clip, layer).reduce((sum, duration) => sum + duration, 0));
  }
  function clipTimelineDuration(clip) {
    return getClipSublayers(clip).reduce((duration, layer) => Math.max(duration, sublayerTimelineDuration(clip, layer)), 0);
  }
  function sublayerFrameIndexAtTime(clip, layer, time) {
    const durations = getSublayerDurations(clip, layer);
    if (!durations.length) return 0;
    const localTime = Math.max(0, Number(time) || 0);
    let end = 0;
    for (let index = 0; index < durations.length; index++) {
      end += durations[index];
      if (localTime < end) return index;
    }
    return durations.length - 1;
  }
  function sublayerFrameStartTime(clip, layer, frameIndex) {
    return getSublayerDurations(clip, layer).slice(0, Math.max(0, frameIndex)).reduce((sum, duration) => sum + duration, 0);
  }
  function syncFramePlaybackPosition() {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    framePlaybackCursor = layer ? sublayerFrameStartTime(clip, layer, current) : current;
    if (clip?.type === 'animation' && layer) {
      globalPlaybackFrame = (Number(clip.start) || 0) + framePlaybackCursor;
    }
  }
  function activeSublayer(clip = activeClip()) {
    const layers = getClipSublayers(clip);
    if (!layers.length) return null;
    const preferredId = clip.id === activeClipId ? activeSublayerId : clip.activeSublayerId;
    const layer = layers.find((item) => item.id === preferredId) || layers[0];
    clip.activeSublayerId = layer.id;
    if (clip.id === activeClipId) activeSublayerId = layer.id;
    return layer;
  }
  function sublayerFramesCount(clip) {
    return getClipSublayers(clip).reduce((count, layer) => Math.max(count, getSublayerFrames(clip, layer).length), 0);
  }
  function keyframeDraftIdentity(clip = activeClip(), layer = activeSublayer(clip), frame = current) {
    return clip && layer ? `${clip.id}:${layer.id}:${frame}` : '';
  }
  // Capas en Modo Libre: keyframes en posiciones de tiempo fraccionarias y
  // línea de tiempo continua. Cada capa guarda su propio modo.
  function layerIsFreeLayer(layer) {
    return Boolean(layer && layer.animationMode === 'free');
  }
  function layerEvalFrame(layer) {
    return layerIsFreeLayer(layer) ? Math.round(framePlaybackCursor * 1000) / 1000 : current;
  }
  function keyframeAtFrame(layer, frame) {
    const list = Array.isArray(layer?.keyframes) ? layer.keyframes : [];
    if (layerIsFreeLayer(layer)) {
      return list.find((keyframe) => Math.abs((Number(keyframe.frame) || 0) - frame) <= 0.001) || null;
    }
    return list.find((keyframe) => keyframe.frame === frame) || null;
  }
  function applyKeyframeEase(progress, ease) {
    const t = Math.max(0, Math.min(1, progress));
    if (ease === 'easeIn') return t * t;
    if (ease === 'easeOut') return 1 - (1 - t) * (1 - t);
    if (ease === 'easeInOut') return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    return t;
  }
  function interpolateKeyframes(keyframes, frame) {
    const ordered = Array.isArray(keyframes) ? keyframes.slice().sort((a, b) => a.frame - b.frame) : [];
    if (!ordered.length) return defaultLayerTransform();
    const before = [...ordered].reverse().find((keyframe) => keyframe.frame <= frame);
    const after = ordered.find((keyframe) => keyframe.frame >= frame);
    if (!before) return normalizedTransform(after);
    if (!after || before.frame === after.frame) return normalizedTransform(before);
    const left = normalizedTransform(before);
    const right = normalizedTransform(after);
    const progress = applyKeyframeEase((frame - before.frame) / (after.frame - before.frame), before.ease);
    let rotationDelta = right.rotation - left.rotation;
    if (rotationDelta > 180) rotationDelta -= 360;
    if (rotationDelta < -180) rotationDelta += 360;
    return normalizedTransform({
      x: left.x + (right.x - left.x) * progress,
      y: left.y + (right.y - left.y) * progress,
      scale: left.scale + (right.scale - left.scale) * progress,
      rotation: left.rotation + rotationDelta * progress,
      opacity: left.opacity + (right.opacity - left.opacity) * progress,
    });
  }
  function transformAtFrame(layer, frame) {
    return interpolateKeyframes(layer?.keyframes, frame);
  }
  function motionTransformAtFrame(clip, frame) {
    if (motionTransformDraft?.clipId === clip?.id && motionTransformDraft.frame === frame) {
      return normalizedTransform(motionTransformDraft.value);
    }
    if (frameTransformState?.kind === 'motion' && frameTransformState.clipId === clip?.id
      && frameTransformState.frame === frame) return normalizedTransform(frameTransformState.previewTransform);
    return interpolateKeyframes(clip?.keyframes, frame);
  }
  function composeTransforms(child, parent) {
    const inner = normalizedTransform(child);
    const outer = normalizedTransform(parent);
    const radians = outer.rotation * Math.PI / 180;
    return normalizedTransform({
      x: outer.x + outer.scale * (inner.x * Math.cos(radians) - inner.y * Math.sin(radians)),
      y: outer.y + outer.scale * (inner.x * Math.sin(radians) + inner.y * Math.cos(radians)),
      scale: inner.scale * outer.scale,
      rotation: inner.rotation + outer.rotation,
      opacity: inner.opacity * outer.opacity,
    });
  }
  function removeParentTransform(combined, parent) {
    const result = normalizedTransform(combined);
    const outer = normalizedTransform(parent);
    const radians = outer.rotation * Math.PI / 180;
    const dx = result.x - outer.x;
    const dy = result.y - outer.y;
    const safeScale = Math.max(0.25, outer.scale);
    return normalizedTransform({
      x: (dx * Math.cos(radians) + dy * Math.sin(radians)) / safeScale,
      y: (-dx * Math.sin(radians) + dy * Math.cos(radians)) / safeScale,
      scale: result.scale / safeScale,
      rotation: result.rotation - outer.rotation,
      opacity: outer.opacity > 0 ? result.opacity / outer.opacity : result.opacity,
    });
  }
  function transformPoint(point, transform) {
    const value = normalizedTransform(transform);
    const radians = value.rotation * Math.PI / 180;
    const x = point.x - W / 2;
    const y = point.y - H / 2;
    return {
      x: W / 2 + value.x + value.scale * (x * Math.cos(radians) - y * Math.sin(radians)),
      y: H / 2 + value.y + value.scale * (x * Math.sin(radians) + y * Math.cos(radians)),
    };
  }
  function transformVector(vector, transform) {
    const value = normalizedTransform(transform);
    const radians = value.rotation * Math.PI / 180;
    return {
      x: value.scale * (vector.x * Math.cos(radians) - vector.y * Math.sin(radians)),
      y: value.scale * (vector.x * Math.sin(radians) + vector.y * Math.cos(radians)),
    };
  }
  function currentLayerTransform() {
    const clip = activeClip();
    const layer = activeSublayer(clip);
    if (!clip || !layer) return defaultLayerTransform();
    const evalFrame = layerIsFreeLayer(layer) ? framePlaybackCursor : current;
    const identity = keyframeDraftIdentity(clip, layer, evalFrame);
    return keyframeDraftKey === identity && keyframeDraft ? normalizedTransform(keyframeDraft) : transformAtFrame(layer, evalFrame);
  }
  function motionTransformForLayer(clip, layer, globalFrame, excludeMotionId = '') {
    const targetKey = `${clip.id}:${layer.id}`;
    const activeMotions = clips.filter((motion) => motion.type === 'motion' && motion.id !== excludeMotionId
      && (motion.targets || []).some((target) => `${target.clipId}:${target.sublayerId}` === targetKey)
      && globalFrame >= (Number(motion.start) || 0)
      && globalFrame - (Number(motion.start) || 0) < motionClipDurationFrames(motion))
      .sort((a, b) => (Number(a.layer) || 0) - (Number(b.layer) || 0));
    return activeMotions.reduce((combined, motion) => composeTransforms(combined, motionTransformAtFrame(
      motion, globalFrame - (Number(motion.start) || 0),
    )), defaultLayerTransform());
  }
  function currentRenderedLayerTransform() {
    const clip = activeClip();
    const layer = activeSublayer(clip);
    if (!clip || !layer) return defaultLayerTransform();
    const localFrame = layerIsFreeLayer(layer) ? framePlaybackCursor : sublayerFrameStartTime(clip, layer, current);
    const globalFrame = (Number(clip.start) || 0) + localFrame;
    return composeTransforms(currentLayerTransform(), motionTransformForLayer(clip, layer, globalFrame));
  }
  function drawTransformedImage(context, image, transform, alpha = 1) {
    const value = normalizedTransform(transform);
    context.save();
    context.globalAlpha = Math.max(0, Math.min(1, alpha)) * value.opacity;
    context.translate(W / 2 + value.x, H / 2 + value.y);
    context.rotate(value.rotation * Math.PI / 180);
    context.scale(value.scale, value.scale);
    context.drawImage(image, -W / 2, -H / 2, W, H);
    context.restore();
  }
  function rigBindingForLayer(clip, layer) {
    return clip?.rig && layer ? layerBinding(clip.rig, layer.id) || null : null;
  }
  function drawLayerImageWithRig(context, image, clip, layer, localTime, baseTransform, alpha = 1) {
    const binding = rigBindingForLayer(clip, layer);
    if (!binding?.pointIds.length) {
      drawTransformedImage(context, image, baseTransform, alpha);
      return 'base';
    }
    if (binding.mode === 'deform') {
      const geometry = computeMeshGeometry(clip.rig, binding, localTime, W, H, baseTransform);
      const deformed = geometry?.vertices.some((vertex) => Math.hypot(
        vertex.destination.x - vertex.source.x, vertex.destination.y - vertex.source.y,
      ) > 0.0001);
      if (geometry && deformed) {
        // La malla lee una copia ya transformada. Jamás se usa el fotograma
        // original como destino, por lo que deformar es opcional y reversible.
        const baseCanvas = makeCanvas();
        const baseContext = baseCanvas.getContext('2d');
        drawTransformedImage(baseContext, image, baseTransform, alpha);
        drawMeshGeometry(context, baseCanvas, geometry);
        return 'mesh';
      }
    }
    const rigid = computeRigidTransform(clip.rig, binding, localTime);
    if (rigid) {
      context.save();
      context.translate(rigid.currentPivot.x, rigid.currentPivot.y);
      context.rotate(rigid.rotation * Math.PI / 180);
      context.translate(-rigid.pivot.x, -rigid.pivot.y);
      drawTransformedImage(context, image, baseTransform, alpha);
      context.restore();
      return 'rigid';
    }
    const pieces = computeRigidPieces(clip.rig, binding, localTime);
    const hasBranchPose = pieces.some((piece) => Math.abs(piece.rotation) > 0.0001 || Math.hypot(
      piece.currentPivot.x - piece.pivot.x, piece.currentPivot.y - piece.pivot.y,
    ) > 0.0001);
    if (hasBranchPose) {
      // Independent branches need local rigid regions. A single affine transform
      // would incorrectly rotate the siblings too; mesh interpolation is only
      // used when the layer explicitly selects Deformable.
      const baseCanvas = makeCanvas();
      drawTransformedImage(baseCanvas.getContext('2d'), image, baseTransform, alpha);
      drawRigidGeometry(context, baseCanvas, pieces, W, H);
      return 'rigid-branches';
    }
    drawTransformedImage(context, image, baseTransform, alpha);
    return 'base';
  }
  function drawSublayerFrame(context, clip, layer, frameNumber, parentOpacity = 1) {
    if (!layer?.visible) return;
    const layerFrames = getSublayerFrames(clip, layer);
    if (!layerFrames.length) return;
    const localTime = Math.max(0, frameNumber - (Number(clip.start) || 0));
    const localFrame = sublayerFrameIndexAtTime(clip, layer, localTime);
    const imageData = layerFrames[localFrame];
    const image = mediaImage(imageData);
    if (!image?.complete || !image.naturalWidth) return;
    const layerTransform = transformAtFrame(layer, layerIsFreeLayer(layer) ? localTime : localFrame);
    const motionTransform = motionTransformForLayer(clip, layer, frameNumber);
    drawLayerImageWithRig(context, image, clip, layer, localTime,
      composeTransforms(layerTransform, motionTransform), parentOpacity * (Number(layer.opacity) || 0));
  }
  function staticReferenceFrame() {
    const selected = activeClip();
    const selectedLayer = isEditableClip(selected) ? activeSublayer(selected) : null;
    const localTime = isPlaying ? framePlaybackCursor
      : selectedLayer ? sublayerFrameStartTime(selected, selectedLayer, current) : current;
    return timelineMode === 'frames' && selected?.type === 'reference'
      ? (Number(selected.start) || 0) + localTime : globalPlaybackFrame;
  }
  function skippedReferenceSublayer() {
    return timelineMode === 'frames' && activeClip()?.type === 'reference' ? activeSublayerId : '';
  }
  function mediaImage(data) {
    // Los fotogramas con texto editable se guardan como { image, … }.
    const source = typeof data === 'object' && data !== null ? data.image : data;
    if (!source || typeof source !== 'string') return null;
    if (mediaImageCache.has(source)) {
      const cached = mediaImageCache.get(source);
      mediaImageCache.delete(source);
      mediaImageCache.set(source, cached);
      return cached;
    }
    if (mediaImageCache.size >= MEDIA_CACHE_LIMIT) {
      const oldestKey = mediaImageCache.keys().next().value;
      if (oldestKey !== undefined) mediaImageCache.delete(oldestKey);
    }
    const image = new Image();
    mediaImageCache.set(source, image);
    image.onload = () => {
      if (drawing) return;
      if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
      else drawMain();
    };
    image.src = source;
    return image;
  }
  function videoElementFor(clip) {
    if (!clip?.mediaData) return null;
    let video = videoElements.get(clip.id);
    if (video && video.__cinnamonMedia === clip.mediaData) return video;
    if (video) {
      video.pause();
      video.remove();
      videoElements.delete(clip.id);
    }
    video = document.createElement('video');
    video.__cinnamonMedia = clip.mediaData;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.style.display = 'none';
    video.src = clip.mediaData;
    video.addEventListener('loadeddata', () => {
      if (!isPlaying && timelineMode === 'clips') renderComposition(globalPlaybackFrame);
    });
    video.addEventListener('seeked', () => {
      if (!isPlaying && timelineMode === 'clips') renderComposition(globalPlaybackFrame);
      const resolver = videoSeekResolvers.get(clip.id);
      if (resolver) { videoSeekResolvers.delete(clip.id); resolver(); }
    });
    video.addEventListener('error', () => {
      const resolver = videoSeekResolvers.get(clip.id);
      if (resolver) { videoSeekResolvers.delete(clip.id); resolver(); }
    });
    document.body.appendChild(video);
    videoElements.set(clip.id, video);
    return video;
  }
  function videoLocalSeconds(clip, frameNumber) {
    const localFrames = frameNumber - (Number(clip.start) || 0);
    if (localFrames < 0 || localFrames >= (Number(clip.duration) || 1)) return -1;
    return Math.max(0, localFrames / Math.max(1, fps));
  }
  function drawVideoClip(context, clip, frameNumber) {
    const seconds = videoLocalSeconds(clip, frameNumber);
    if (seconds < 0) return false;
    const video = videoElementFor(clip);
    if (!video) return false;
    if (isPlaying) {
      video.muted = true;
      if (Math.abs(video.currentTime - seconds) > 0.35) video.currentTime = seconds;
      if (video.paused) video.play().catch(() => {});
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(video.currentTime - seconds) > 1 / Math.max(1, fps) * 0.5) video.currentTime = seconds;
    }
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return false;
    const scale = Math.min(W / video.videoWidth, H / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    context.drawImage(video, (W - width) / 2, (H - height) / 2, width, height);
    return true;
  }
  function pauseAllVideos() {
    videoElements.forEach((video) => video.pause());
  }
  function clearVideoElements() {
    videoElements.forEach((video) => { video.pause(); video.remove(); });
    videoElements.clear();
    videoSeekResolvers.clear();
  }
  function seekVideoForExport(clip, seconds) {
    const video = videoElementFor(clip);
    if (!video) return Promise.resolve();
    const target = Math.max(0, seconds);
    if (video.readyState >= 2 && Math.abs(video.currentTime - target) < 0.001) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('seeked', finish);
        video.removeEventListener('loadeddata', finish);
        video.removeEventListener('loadedmetadata', finish);
        video.removeEventListener('error', finish);
        clearTimeout(timer);
        if (videoSeekResolvers.get(clip.id) === finish) videoSeekResolvers.delete(clip.id);
        resolve();
      };
      timer = setTimeout(finish, 1600);
      video.addEventListener('seeked', finish, { once: true });
      video.addEventListener('loadeddata', finish, { once: true });
      video.addEventListener('loadedmetadata', finish, { once: true });
      video.addEventListener('error', finish, { once: true });
      videoSeekResolvers.set(clip.id, finish);
      try { video.currentTime = target; } catch (error) { finish(); }
    });
  }
  async function drawVideoClipForExport(context, clip, frameNumber) {
    const seconds = videoLocalSeconds(clip, frameNumber);
    if (seconds < 0) return;
    const video = videoElementFor(clip);
    if (!video) return;
    video.pause();
    if (video.readyState < 2) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('loadeddata', finish);
          video.removeEventListener('error', finish);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, 4000);
        video.addEventListener('loadeddata', finish, { once: true });
        video.addEventListener('error', finish, { once: true });
      });
    }
    if (video.readyState < 2) return;
    await seekVideoForExport(clip, seconds);
    if (video.readyState < 2 || !video.videoWidth) return;
    const scale = Math.min(W / video.videoWidth, H / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    context.drawImage(video, (W - width) / 2, (H - height) / 2, width, height);
  }
  function drawStaticMedia(includeReference = true, frameNumber = staticReferenceFrame(), skipSublayerId = skippedReferenceSublayer()) {
    bgctx.clearRect(0, 0, W, H);
    refctx.clearRect(0, 0, W, H);
    [...clips].sort((a, b) => (Number(a.layer) || 0) - (Number(b.layer) || 0)).forEach((clip) => {
      if (clip.type === 'background' && clip.mediaData) {
        const image = mediaImage(clip.mediaData);
        if (image?.complete && image.naturalWidth) bgctx.drawImage(image, 0, 0, W, H);
      }
      if (clip.type !== 'reference' || !includeReference) return;
      const referenceOpacity = Math.max(0, Math.min(1, Number.isFinite(Number(clip.opacity)) ? Number(clip.opacity) : 0.26));
      if (clip.mediaData) {
        const image = mediaImage(clip.mediaData);
        if (image?.complete && image.naturalWidth) {
          refctx.save();
          refctx.globalAlpha = referenceOpacity;
          refctx.drawImage(image, 0, 0, W, H);
          refctx.restore();
        }
      }
      getClipSublayers(clip).forEach((layer) => {
        if (layer.id !== skipSublayerId) drawSublayerFrame(refctx, clip, layer, frameNumber, referenceOpacity);
      });
    });
  }
  function makeSublayer(name, layerFrames = [], id = createId(), type = 'animation') {
    return { id, name, type, frames: layerFrames, current: 0, visible: true, locked: false, opacity: 1, keyframes: [] };
  }
  function makeAnimationClip(name = `Animación ${clips.filter((clip) => clip.type === 'animation').length + 1}`, source = frames) {
    const clipFrames = source.length ? source.map((frame) => {
      const copy = makeCanvas();
      copy.getContext('2d').drawImage(frame, 0, 0);
      return frameData(copy);
    }) : [frameData(blankFrame())];
    const id = createId();
    const sublayerId = createId();
    return {
      id, name, type: 'animation', frames: clipFrames, frameDurations: clipFrames.map(() => 1), current: 0, duration: clipFrames.length, start: 0, layer: 1,
      baseSublayerId: sublayerId, activeSublayerId: sublayerId,
      sublayers: [{ id: sublayerId, name: 'Capa 1', type: 'animation', current: 0, visible: true, locked: false, opacity: 1, keyframes: [] }],
    };
  }
  function makeReferenceClip(name = `Referencia ${clips.filter((clip) => clip.type === 'reference').length + 1}`) {
    const id = createId();
    const sublayerId = createId();
    const blank = frameData(blankFrame());
    return {
      id, name, type: 'reference', frames: [blank], frameDurations: [1], current: 0, duration: Math.max(1, timelineLength()), start: 0,
      layer: Math.max(1, ...clips.map((item) => (Number(item.layer) || 0) + 1)), opacity: 0.26, mediaData: '',
      baseSublayerId: sublayerId, activeSublayerId: sublayerId,
      sublayers: [{ id: sublayerId, name: 'Capa 1', type: 'reference', current: 0, visible: true, locked: false, opacity: 1, keyframes: [] }],
    };
  }
  function saveActiveClipFrames() {
    const clip = activeClip();
    const layer = activeSublayer(clip);
    if (!isEditableClip(clip) || !layer || !frames.length) return;
    setSublayerFrames(clip, layer, serializeFrames());
    layer.current = current;
    clip.current = current;
    clip.duration = Math.max(Number(clip.duration) || 0, clipTimelineDuration(clip));
    syncClipTimeSeconds(clip);
  }
  function clipTypeName(type) {
    return ({ animation: 'ANIMACIÓN', motion: 'MOVIMIENTO · KEYFRAMES', video: 'VIDEO', camera: 'CÁMARA', background: 'FONDO', reference: 'REFERENCIA', audio: 'AUDIO · MP3' })[type] || 'CAPA';
  }
  function normalizedCamera(value = {}) {
    const width = Math.max(0.05, Math.min(1, Number(value.width) || 0.8));
    const height = Math.max(0.05, Math.min(1, Number(value.height) || 0.8));
    return {
      x: Math.max(0, Math.min(1 - width, Number(value.x) || 0.1)),
      y: Math.max(0, Math.min(1 - height, Number(value.y) || 0.1)),
      width,
      height,
    };
  }
  function activeCameraAt(frameNumber) {
    return clips.filter((clip) => clip.type === 'camera'
      && frameNumber >= (Number(clip.start) || 0)
      && frameNumber < (Number(clip.start) || 0) + (Number(clip.duration) || 1))
      .sort((a, b) => (Number(b.layer) || 0) - (Number(a.layer) || 0))[0] || null;
  }
  function updateFrameEditorControls() {
    const clip = activeClip();
    const editable = timelineMode === 'frames' && isEditableClip(clip);
    const isMotion = timelineMode === 'clips' && clip?.type === 'motion';
    $('#sublayersBtn').hidden = !editable;
    const alphaLockButton = $('#alphaLockBtn');
    if (alphaLockButton) {
      alphaLockButton.hidden = !editable;
      alphaLockButton.setAttribute('aria-pressed', String(Boolean(activeAlphaLock())));
    }
    $('#editClipFramesBtn').hidden = !(timelineMode === 'clips' && isEditableClip(clip));
    $('#keyframeBtn').hidden = false;
    $('#stretchFrameBtn').hidden = !editable;
    $('#stretchFrameBtn').classList.toggle('selected', activeStretchBarFrame !== null || (selectedStretchFrames.size > 0 && selectedStretchFrames.has(current)));
    if (editable) {
      const layer = activeSublayer();
      const hasKeyframe = Boolean(keyframeAtFrame(layer, layerEvalFrame(layer)));
      $('#keyframeBtn').classList.toggle('selected', hasKeyframe);
      $('#keyframeBtn').textContent = hasKeyframe ? '◆' : '◇';
      $('#keyframeBtn').title = hasKeyframe
        ? (layerIsFreeLayer(layer) ? 'Quitar la clave en el cursor' : 'Quitar/editar fotograma clave')
        : (layerIsFreeLayer(layer) ? 'Agregar clave en el cursor (tiempo libre)' : 'Agregar fotograma clave');
    } else if (isMotion) {
      const localFrame = globalPlaybackFrame - (Number(clip.start) || 0);
      const inRange = localFrame >= 0 && localFrame < motionClipDurationFrames(clip);
      const hasKeyframe = inRange && Boolean(motionKeyframeAtFrame(clip, localFrame));
      $('#keyframeBtn').classList.toggle('selected', hasKeyframe);
      $('#keyframeBtn').textContent = hasKeyframe ? '◆' : '◇';
      $('#keyframeBtn').title = hasKeyframe ? 'Quitar keyframe de movimiento aquí' : 'Agregar keyframe de movimiento (Alight Motion)';
    } else {
      $('#keyframeBtn').classList.remove('selected');
      $('#keyframeBtn').textContent = '◇';
      $('#keyframeBtn').title = 'Rombo de keyframe (solo disponible en Movimiento de keyframes)';
    }
    updateTimelineSubbars();
  }
  function syncFreeKeyframeBar() {
    const bar = $('#freeKeyframeBar');
    if (!bar) return;
    const clip = activeClip();
    const layer = timelineMode === 'frames' && isEditableClip(clip) ? activeSublayer(clip) : null;
    const show = layerIsFreeLayer(layer) && !isPlaying;
    bar.hidden = !show;
    if (!show) return;
    const selected = freeSelectedFrame !== null ? keyframeAtFrame(layer, freeSelectedFrame) : null;
    const value = selected ? normalizedTransform(selected) : transformAtFrame(layer, framePlaybackCursor);
    $('#freeKfTime').textContent = `${(framePlaybackCursor / fps).toFixed(2)}s`;
    $('#freeKfX').value = String(Math.round(value.x));
    $('#freeKfY').value = String(Math.round(value.y));
    $('#freeKfScale').value = String(Math.round(value.scale * 100));
    $('#freeKfRotation').value = String(Math.round(value.rotation));
    $('#freeKfOpacity').value = String(Math.round(value.opacity * 100));
    $('#freeKfXVal').textContent = `${Math.round(value.x)}`;
    $('#freeKfYVal').textContent = `${Math.round(value.y)}`;
    $('#freeKfScaleVal').textContent = `${Math.round(value.scale * 100)}%`;
    $('#freeKfRotationVal').textContent = `${Math.round(value.rotation)}°`;
    $('#freeKfOpacityVal').textContent = `${Math.round(value.opacity * 100)}%`;
    ['#freeKfX', '#freeKfY', '#freeKfScale', '#freeKfRotation', '#freeKfOpacity'].forEach((id) => {
      $(id).disabled = !selected;
    });
    const ease = $('#freeKfEase');
    ease.disabled = !selected;
    ease.value = selected?.ease || 'linear';
    $('#freeKfDelete').disabled = !selected;
    $('#freeKfStatus').textContent = selected
      ? `Clave seleccionada · ${(freeSelectedFrame / fps).toFixed(2)}s`
      : 'Toca una clave de la línea para editarla';
  }
  function updateSelectedFreeKeyframe() {
    const layer = activeSublayer();
    const keyframe = freeSelectedFrame !== null ? keyframeAtFrame(layer, freeSelectedFrame) : null;
    if (!keyframe) return;
    if (!freeKfEditHistory) {
      pushHistory();
      freeKfEditHistory = true;
    }
    Object.assign(keyframe, normalizedTransform({
      x: Number($('#freeKfX').value),
      y: Number($('#freeKfY').value),
      scale: Number($('#freeKfScale').value) / 100,
      rotation: Number($('#freeKfRotation').value),
      opacity: Number($('#freeKfOpacity').value) / 100,
    }));
    // La clave se edita directamente: se descarta el borrador para que la
    // interpolación lea el valor real en el siguiente dibujado.
    keyframeDraft = null;
    keyframeDraftKey = '';
    drawMain();
  }
  ['#freeKfX', '#freeKfY', '#freeKfScale', '#freeKfRotation', '#freeKfOpacity'].forEach((id) => {
    $(id).addEventListener('input', updateSelectedFreeKeyframe);
    $(id).addEventListener('change', () => {
      updateSelectedFreeKeyframe();
      if (freeKfEditHistory) {
        freeKfEditHistory = false;
        persist();
        syncFreeKeyframeBar();
      }
    });
  });
  $('#freeKfEase').addEventListener('change', () => {
    const layer = activeSublayer();
    const keyframe = freeSelectedFrame !== null ? keyframeAtFrame(layer, freeSelectedFrame) : null;
    if (!keyframe) return;
    pushHistory();
    keyframe.ease = $('#freeKfEase').value;
    keyframeDraft = null;
    keyframeDraftKey = '';
    drawMain();
    persist();
    notify('Suavizado aplicado al tramo que sale de la clave');
  });
  $('#freeKfAdd').addEventListener('click', () => {
    const layer = activeSublayer();
    if (!layerIsFreeLayer(layer)) return;
    freeSelectedFrame = layerEvalFrame(layer);
    saveCurrentKeyframe();
  });
  $('#freeKfDelete').addEventListener('click', () => {
    const layer = activeSublayer();
    if (!layerIsFreeLayer(layer) || freeSelectedFrame === null) return;
    const keyframe = keyframeAtFrame(layer, freeSelectedFrame);
    if (!keyframe) return;
    const previousCursor = framePlaybackCursor;
    framePlaybackCursor = keyframe.frame;
    deleteCurrentKeyframe();
    framePlaybackCursor = previousCursor;
    freeSelectedFrame = null;
    syncFrameData();
    persist();
  });
  function updateTimelineSubbars() {
    const clip = activeClip();
    const showMotionBar = timelineMode === 'clips' && clip?.type === 'motion' && !isPlaying;
    const showStretchBar = timelineMode === 'frames' && isEditableClip(clip) && activeStretchBarFrame !== null && !isPlaying;
    $('#motionKeyframeBar').hidden = !showMotionBar;
    $('#inlineStretchBar').hidden = !showStretchBar;
    syncFreeKeyframeBar();
    const showFreeBar = !$('#freeKeyframeBar').hidden;
    $('#timeline').classList.toggle('has-subbar', showMotionBar || showStretchBar || showFreeBar);
    if (showMotionBar) renderMotionKeyframeBar(clip);
    if (showStretchBar) renderInlineStretchBar();
  }
  function syncClipHeader() {
    const clip = activeClip();
    if (!clip) return;
    const layer = timelineMode === 'frames' && isEditableClip(clip) ? activeSublayer(clip) : null;
    $('#activeClipTitle').textContent = layer ? `${clip.name} · ${layer.name}` : clip.name;
    $('#activeClipType').textContent = `CLIP DE ${clipTypeName(clip.type)}${layer ? ' · CAPA' : ''}`;
    $('#artCanvas').style.visibility = '';
    $('#onionCanvas').style.visibility = '';
    $('#previewCanvas').style.visibility = '';
    updateFrameEditorControls();
  }
  function openDatabase() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open('lig-animation-projects', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('library')) request.result.createObjectStore('library');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch (error) {
        resolve(null);
      }
    });
    return databasePromise;
  }

  async function readProjectLibrary() {
    const db = await openDatabase();
    if (db) {
      const result = await new Promise((resolve) => {
        const transaction = db.transaction('library', 'readonly');
        const request = transaction.objectStore('library').get('state');
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
      });
      if (result) return result;
    }
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (error) {
      return null;
    }
  }

  async function writeProjectLibrary(library) {
    const db = await openDatabase();
    if (db) {
      const saved = await new Promise((resolve) => {
        const transaction = db.transaction('library', 'readwrite');
        transaction.objectStore('library').put(library, 'state');
        transaction.oncomplete = () => resolve(true);
        transaction.onerror = () => resolve(false);
        transaction.onabort = () => resolve(false);
      });
      if (saved) return true;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
      return true;
    } catch (error) {
      return false;
    }
  }

  function cloneClipRecord(clip) {
    const copy = { ...clip };
    if (Array.isArray(clip.frames)) copy.frames = [...clip.frames];
    if (Array.isArray(clip.frameDurations)) copy.frameDurations = [...clip.frameDurations];
    if (Array.isArray(clip.frameDurationSeconds)) copy.frameDurationSeconds = [...clip.frameDurationSeconds];
    if (Array.isArray(clip.keyframes)) copy.keyframes = clip.keyframes.map((keyframe) => ({ ...keyframe }));
    if (Array.isArray(clip.targets)) copy.targets = clip.targets.map((target) => ({ ...target }));
    if (Array.isArray(clip.bones)) copy.bones = clip.bones.map((bone) => ({ ...bone }));
    if (clip.rig) copy.rig = cloneRig(clip.rig);
    if (Array.isArray(clip.sublayers)) {
      copy.sublayers = clip.sublayers.map((layer) => ({
        ...layer,
        ...(layer.bind ? { bind: { ...layer.bind } } : {}),
        ...(Array.isArray(layer.frames) ? { frames: [...layer.frames] } : {}),
        ...(Array.isArray(layer.frameDurations) ? { frameDurations: [...layer.frameDurations] } : {}),
        ...(Array.isArray(layer.frameDurationSeconds) ? { frameDurationSeconds: [...layer.frameDurationSeconds] } : {}),
        keyframes: Array.isArray(layer.keyframes) ? layer.keyframes.map((keyframe) => ({ ...keyframe })) : [],
      }));
    }
    return copy;
  }
  function updateActiveRecord() {
    const project = activeRecord();
    if (!project) return;
    const selected = activeClip();
    if (isEditableClip(selected) && frames.length) saveActiveClipFrames();
    const lastAnimation = selected?.type === 'animation' ? selected : clips.find((clip) => clip.type === 'animation');
    project.name = projectName;
    project.width = W;
    project.height = H;
    project.fps = fps;
    project.current = Number(lastAnimation?.current) || 0;
    project.frames = lastAnimation?.frames || (frames.length ? serializeFrames() : []);
    project.clips = clips.map(cloneClipRecord);
    project.activeClipId = activeClipId;
    project.activeSublayerId = activeSublayerId;
    project.stretchFrameEnabled = stretchFrameEnabled;
    project.fillTolerance = fillTolerance;
    project.brush = { size, opacity, smoothing, tip: brushTip, color, style: brushStyle };
    project.updatedAt = Date.now();
  }

  function setSaveStatus(message = 'Guardado') {
    const state = $('.save-state');
    if (state) state.innerHTML = `<i></i> ${message}`;
  }

  function persist() {
    updateActiveRecord();
    setSaveStatus('Guardando…');
    clearTimeout(saveDelay);
    saveDelay = setTimeout(async () => {
      const saved = await writeProjectLibrary({ activeProjectId, projects, resourceGroups });
      if (saved) setSaveStatus('Guardado');
      else {
        console.warn('No se pudo guardar el proyecto localmente.');
        setSaveStatus('Almacenamiento lleno');
      }
    }, 250);
  }

  function cssTransformForLayer(transform) {
    const value = normalizedTransform(transform);
    const cssScale = ($('#canvasStage').clientWidth || W) / W;
    return `translate(${value.x * cssScale}px, ${value.y * cssScale}px) rotate(${value.rotation}deg) scale(${value.scale})`;
  }
  function canvasAlphaBounds(canvas) {
    const context = canvas.getContext('2d');
    const pixels = context.getImageData(0, 0, W, H).data;
    let minX = W;
    let minY = H;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!pixels[(y * W + x) * 4 + 3]) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    return maxX < 0 ? { x: W * 0.2, y: H * 0.2, width: W * 0.6, height: H * 0.6 }
      : { x: minX, y: minY, width: Math.max(12, maxX - minX), height: Math.max(12, maxY - minY) };
  }
  function transformedBounds(bounds, transform) {
    const corners = [
      { x: bounds.x, y: bounds.y }, { x: bounds.x + bounds.width, y: bounds.y },
      { x: bounds.x + bounds.width, y: bounds.y + bounds.height }, { x: bounds.x, y: bounds.y + bounds.height },
    ].map((corner) => transformPoint(corner, transform));
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);
    return {
      corners,
      center: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 },
    };
  }
  function transformSelectionHandles(bounds) {
    if (!bounds) return null;
    const topLeft = { x: bounds.x, y: bounds.y };
    const topRight = { x: bounds.x + bounds.width, y: bounds.y };
    const bottomRight = { x: bounds.x + bounds.width, y: bounds.y + bounds.height };
    const bottomLeft = { x: bounds.x, y: bounds.y + bounds.height };
    const centerTop = { x: (topLeft.x + topRight.x) / 2, y: (topLeft.y + topRight.y) / 2 };
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const outward = { x: centerTop.x - center.x, y: centerTop.y - center.y };
    const outwardLength = Math.max(1, Math.hypot(outward.x, outward.y));
    const rotationHandle = { x: centerTop.x + outward.x / outwardLength * 30, y: centerTop.y + outward.y / outwardLength * 30 };
    return { topLeft, topRight, bottomRight, bottomLeft, centerTop, center, rotationHandle };
  }
  function drawTransformSelection(context, bounds, transform = null) {
    if (!bounds) return;
    const baseHandles = transformSelectionHandles(bounds);
    const box = transform ? transformedBounds(bounds, transform) : {
      corners: [baseHandles.topLeft, baseHandles.topRight, baseHandles.bottomRight, baseHandles.bottomLeft],
      center: baseHandles.center,
    };
    const handles = box.corners;
    const [topLeft, topRight, bottomRight, bottomLeft] = handles;
    const centerTop = { x: (topLeft.x + topRight.x) / 2, y: (topLeft.y + topRight.y) / 2 };
    const center = box.center || { x: (topLeft.x + bottomRight.x) / 2, y: (topLeft.y + bottomRight.y) / 2 };
    const outward = { x: centerTop.x - center.x, y: centerTop.y - center.y };
    const outwardLength = Math.max(1, Math.hypot(outward.x, outward.y));
    const rotationHandle = { x: centerTop.x + outward.x / outwardLength * 30, y: centerTop.y + outward.y / outwardLength * 30 };
    context.save();
    context.strokeStyle = '#8d9cff';
    context.fillStyle = '#171925';
    context.lineWidth = 2;
    context.setLineDash([8, 5]);
    context.beginPath();
    context.moveTo(topLeft.x, topLeft.y);
    context.lineTo(topRight.x, topRight.y);
    context.lineTo(bottomRight.x, bottomRight.y);
    context.lineTo(bottomLeft.x, bottomLeft.y);
    context.closePath();
    context.stroke();
    context.setLineDash([]);
    context.beginPath();
    context.moveTo(centerTop.x, centerTop.y);
    context.lineTo(rotationHandle.x, rotationHandle.y);
    context.stroke();
    [topLeft, topRight, bottomRight, bottomLeft].forEach((corner) => {
      context.fillRect(corner.x - 5, corner.y - 5, 10, 10);
      context.strokeRect(corner.x - 5, corner.y - 5, 10, 10);
    });
    context.beginPath();
    context.arc(rotationHandle.x, rotationHandle.y, 6, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.restore();
    return { topLeft, topRight, bottomRight, bottomLeft, centerTop, center, rotationHandle };
  }
  function motionSelectionBounds(motion, globalFrame, excludeMotionId = motion.id) {
    const scratch = makeCanvas();
    const context = scratch.getContext('2d');
    (motion.targets || []).forEach((target) => {
      const clip = clips.find((item) => item.id === target.clipId && item.type === 'animation');
      const layer = clip && getClipSublayers(clip).find((item) => item.id === target.sublayerId);
      if (!clip || !layer || !layer.visible) return;
      const localTime = Math.floor(globalFrame - (Number(clip.start) || 0));
      if (localTime < 0 || localTime >= (Number(clip.duration) || clipTimelineDuration(clip))) return;
      const frameIndex = sublayerFrameIndexAtTime(clip, layer, localTime);
      const data = getSublayerFrames(clip, layer)[frameIndex];
      const image = mediaImage(data);
      if (!image?.complete || !image.naturalWidth) return;
      const baseTransform = composeTransforms(transformAtFrame(layer, frameIndex),
        motionTransformForLayer(clip, layer, globalFrame, excludeMotionId));
      drawLayerImageWithRig(context, image, clip, layer, localTime, baseTransform, Number(layer.opacity) || 0);
    });
    const pixels = context.getImageData(0, 0, W, H).data;
    let minX = W;
    let minY = H;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!pixels[(y * W + x) * 4 + 3]) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    return maxX < 0 ? null : { x: minX, y: minY, width: Math.max(12, maxX - minX), height: Math.max(12, maxY - minY) };
  }
  function drawFrameTransformOverlay() {
    if (tool !== 'moveFrame' || isPlaying) return;
    const clip = activeClip();
    if (timelineMode === 'frames' && isEditableClip(clip)) {
      const layer = activeSublayer(clip);
      const bounds = frameTransformState?.kind === 'layer' ? frameTransformState.bounds : canvasAlphaBounds(frames[current] || blankFrame());
      drawTransformSelection(pctx, bounds);
      return;
    }
    if (timelineMode === 'clips' && clip?.type === 'motion') {
      const globalFrame = globalPlaybackFrame;
      const bounds = frameTransformState?.kind === 'motion'
        ? frameTransformState.bounds : motionSelectionBounds(clip, globalFrame);
      if (!bounds) return;
      const localFrame = Math.max(0, globalFrame - (Number(clip.start) || 0));
      drawTransformSelection(pctx, bounds, motionTransformAtFrame(clip, localFrame));
    }
  }
  function drawMain() {
    $('#canvasStage')?.classList.remove('camera-active');
    drawStaticMedia(true, staticReferenceFrame(), skippedReferenceSublayer());
    ctx.clearRect(0, 0, W, H);
    sbctx.clearRect(0, 0, W, H);
    sactx.clearRect(0, 0, W, H);
    pctx.clearRect(0, 0, W, H);
    const clip = activeClip();
    const editingLayer = timelineMode === 'frames' && isEditableClip(clip) ? activeSublayer(clip) : null;
    if (editingLayer) {
      const layers = getClipSublayers(clip);
      const activeIndex = layers.findIndex((layer) => layer.id === editingLayer.id);
      const editorLocalTime = isPlaying ? framePlaybackCursor : sublayerFrameStartTime(clip, editingLayer, current);
      const editorGlobalTime = (Number(clip.start) || 0) + editorLocalTime;
      if (clip.type === 'animation') {
        layers.slice(0, activeIndex).forEach((layer) => drawSublayerFrame(sbctx, clip, layer, editorGlobalTime));
        layers.slice(activeIndex + 1).forEach((layer) => drawSublayerFrame(sactx, clip, layer, editorGlobalTime));
      }
      const layerTransform = isPlaying && !layerIsFreeLayer(editingLayer)
        ? transformAtFrame(editingLayer, current)
        : currentLayerTransform();
      const motionTransform = motionTransformForLayer(clip, editingLayer, editorGlobalTime);
      const transform = composeTransforms(layerTransform, motionTransform);
      const groupOpacity = clip.type === 'reference' ? Math.max(0, Math.min(1, Number(clip.opacity) || 0.26)) : 1;
      const layerOpacity = editingLayer.visible ? Math.max(0, Math.min(1, Number(editingLayer.opacity) || 0)) : 0;
      const editorOpacity = groupOpacity * layerOpacity * transform.opacity;
      const hasPointRig = Boolean(rigBindingForLayer(clip, editingLayer)?.pointIds.length);
      if (hasPointRig) {
        if (editingLayer.visible && frames[current]) {
          drawLayerImageWithRig(ctx, frames[current], clip, editingLayer, editorLocalTime, transform, groupOpacity * layerOpacity);
        }
        art.style.transform = '';
        preview.style.transform = '';
        art.style.opacity = String(editingLayer.visible ? 1 : 0);
        preview.style.opacity = '';
      } else {
        if (editingLayer.visible && frames[current]) ctx.drawImage(frames[current], 0, 0);
        const editorTransform = cssTransformForLayer(transform);
        art.style.transform = editorTransform;
        preview.style.transform = editorTransform;
        art.style.opacity = String(editorOpacity);
        preview.style.opacity = String(editorOpacity);
      }
    } else {
      if (frames[current]) ctx.drawImage(frames[current], 0, 0);
      art.style.transform = '';
      preview.style.transform = '';
      art.style.opacity = '';
      preview.style.opacity = '';
    }
    drawOnion();
    drawFrameTransformOverlay();
    drawRulerGuide();
    drawBones();
    updateBrushPreview();
  }

  function drawOnion() {
    octx.clearRect(0, 0, W, H);
    if (!onionOn || frames.length < 2) return;
    const neighborCount = betaPreferences.onionEnabled ? betaPreferences.onionFrames : 1;
    const baseAlpha = betaPreferences.onionEnabled ? betaPreferences.onionOpacity / 100 : 0.18;
    const drawNeighbor = (frame, tintColor, alpha) => {
      if (!frame) return;
      if (!betaPreferences.onionTintEnabled) {
        octx.save();
        octx.globalAlpha = alpha;
        octx.drawImage(frame, 0, 0);
        octx.restore();
        return;
      }
      const layer = makeCanvas();
      const layerContext = layer.getContext('2d');
      layerContext.drawImage(frame, 0, 0);
      layerContext.globalCompositeOperation = 'source-in';
      layerContext.globalAlpha = 1;
      layerContext.fillStyle = tintColor;
      layerContext.fillRect(0, 0, W, H);
      octx.save();
      octx.globalAlpha = alpha;
      octx.drawImage(layer, 0, 0);
      octx.restore();
    };
    for (let distance = neighborCount; distance >= 1; distance -= 1) {
      const previous = frames[current - distance];
      const next = frames[current + distance];
      const alpha = baseAlpha / distance;
      drawNeighbor(previous, betaPreferences.onionPrevColor || '#f37c65', alpha);
      drawNeighbor(next, betaPreferences.onionNextColor || '#5c9bea', alpha * 0.72);
    }
  }

  // ---- Regla guía (guías de dibujo) ---------------------------------------
  function drawRulerGuide() {
    if (!gctx) return;
    gctx.clearRect(0, 0, W, H);
    if (!rulerGuide.active || !rulerGuide.visible) return;
    gctx.save();
    const accent = rulerGuide.locked ? '#9d9fb2' : '#f4775d';
    if (rulerGuide.type === 'line') {
      const { x1, y1, x2, y2 } = rulerGuide.line;
      gctx.lineCap = 'round';
      gctx.setLineDash([11, 8]);
      gctx.strokeStyle = 'rgba(9, 10, 13, 0.9)';
      gctx.lineWidth = 6;
      gctx.beginPath();
      gctx.moveTo(x1, y1);
      gctx.lineTo(x2, y2);
      gctx.stroke();
      gctx.strokeStyle = accent;
      gctx.lineWidth = 2.5;
      gctx.beginPath();
      gctx.moveTo(x1, y1);
      gctx.lineTo(x2, y2);
      gctx.stroke();
      gctx.setLineDash([]);
      if (!rulerGuide.locked) {
        [{ x: x1, y: y1 }, { x: x2, y: y2 }].forEach((handle) => {
          gctx.beginPath();
          gctx.arc(handle.x, handle.y, 9, 0, Math.PI * 2);
          gctx.fillStyle = '#17181d';
          gctx.fill();
          gctx.lineWidth = 2.5;
          gctx.strokeStyle = accent;
          gctx.stroke();
        });
        // Agarre central: mover la regla sin capturar los trazos que la siguen.
        gctx.beginPath();
        gctx.arc((x1 + x2) / 2, (y1 + y2) / 2, 8, 0, Math.PI * 2);
        gctx.fillStyle = accent;
        gctx.fill();
        gctx.lineWidth = 2.5;
        gctx.strokeStyle = '#17181d';
        gctx.stroke();
      }
    } else {
      const { cx, cy, r } = rulerGuide.circle;
      gctx.lineCap = 'round';
      gctx.setLineDash([11, 8]);
      gctx.strokeStyle = 'rgba(9, 10, 13, 0.9)';
      gctx.lineWidth = 6;
      gctx.beginPath();
      gctx.arc(cx, cy, Math.max(1, r), 0, Math.PI * 2);
      gctx.stroke();
      gctx.strokeStyle = accent;
      gctx.lineWidth = 2.5;
      gctx.beginPath();
      gctx.arc(cx, cy, Math.max(1, r), 0, Math.PI * 2);
      gctx.stroke();
      gctx.setLineDash([]);
      gctx.beginPath();
      gctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      gctx.fillStyle = accent;
      gctx.fill();
      if (!rulerGuide.locked) {
        gctx.beginPath();
        gctx.arc(cx + Math.max(1, r), cy, 9, 0, Math.PI * 2);
        gctx.fillStyle = '#17181d';
        gctx.fill();
        gctx.lineWidth = 2.5;
        gctx.strokeStyle = accent;
        gctx.stroke();
      }
    }
    gctx.restore();
  }
  function guideSnapsStrokes() {
    return Boolean(rulerGuide.active && rulerGuide.visible && !navigationMode);
  }
  function snapPointToGuide(value) {
    if (!guideSnapsStrokes() || !value) return value;
    if (rulerGuide.type === 'line') {
      const { x1, y1, x2, y2 } = rulerGuide.line;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1) return value;
      const t = ((value.x - x1) * dx + (value.y - y1) * dy) / len2;
      return { x: x1 + dx * t, y: y1 + dy * t };
    }
    const { cx, cy, r } = rulerGuide.circle;
    const vx = value.x - cx;
    const vy = value.y - cy;
    const len = Math.hypot(vx, vy);
    if (len < 0.0001 || r <= 0) return value;
    return { x: cx + (vx / len) * r, y: cy + (vy / len) * r };
  }
  function guideShouldSnapTool() {
    return guideSnapsStrokes() && (tool === 'brush' || tool === 'eraser' || tool === 'smudge'
      || (tool === 'shape' && shapeType === 'line'));
  }
  function hitTestRulerGuide(value) {
    if (!rulerGuide.active || !rulerGuide.visible || rulerGuide.locked) return null;
    const threshold = 15;
    if (rulerGuide.type === 'line') {
      const { x1, y1, x2, y2 } = rulerGuide.line;
      if (Math.hypot(value.x - x1, value.y - y1) <= threshold) return 'p1';
      if (Math.hypot(value.x - x2, value.y - y2) <= threshold) return 'p2';
      // El cuerpo de la línea no captura arrastres: solo el agarre central,
      // para que empezar un trazo sobre la regla la siga (snap) en vez de
      // moverla.
      if (Math.hypot(value.x - (x1 + x2) / 2, value.y - (y1 + y2) / 2) <= threshold + 3) return 'move';
      return null;
    }
    const { cx, cy, r } = rulerGuide.circle;
    const distance = Math.hypot(value.x - cx, value.y - cy);
    if (r > 40 && distance <= 14) return 'center';
    // Solo el tirador del borde (no toda la circunferencia) captura el
    // arrastre: así un trazo que empieza sobre el círculo se dibuja (y se
    // ajusta) en lugar de mover la regla.
    if (Math.hypot(value.x - (cx + r), value.y - cy) <= 16) return 'edge';
    return null;
  }
  function updateRulerGuideDrag(value) {
    if (!guideDrag) return;
    const dx = value.x - guideDrag.startX;
    const dy = value.y - guideDrag.startY;
    if (guideDrag.mode === 'move') {
      if (rulerGuide.type === 'line') {
        rulerGuide.line = {
          x1: guideDrag.line.x1 + dx, y1: guideDrag.line.y1 + dy,
          x2: guideDrag.line.x2 + dx, y2: guideDrag.line.y2 + dy,
        };
      } else {
        rulerGuide.circle = {
          cx: guideDrag.circle.cx + dx, cy: guideDrag.circle.cy + dy, r: guideDrag.circle.r,
        };
      }
    } else if (guideDrag.mode === 'p1') {
      rulerGuide.line.x1 = value.x;
      rulerGuide.line.y1 = value.y;
    } else if (guideDrag.mode === 'p2') {
      rulerGuide.line.x2 = value.x;
      rulerGuide.line.y2 = value.y;
    } else if (guideDrag.mode === 'center') {
      rulerGuide.circle.cx = value.x;
      rulerGuide.circle.cy = value.y;
    } else if (guideDrag.mode === 'edge') {
      rulerGuide.circle.r = Math.max(24, Math.hypot(value.x - rulerGuide.circle.cx, value.y - rulerGuide.circle.cy));
    }
    drawRulerGuide();
  }
  function syncRulerGuideUI() {
    const toggle = $('#rulerToggle');
    if (toggle) {
      toggle.classList.toggle('active', rulerGuide.active);
      toggle.setAttribute('aria-pressed', String(rulerGuide.active));
    }
    const bar = $('#rulerBar');
    if (bar) bar.hidden = !rulerGuide.active;
    const typeBtn = $('#rulerTypeBtn');
    if (typeBtn) typeBtn.textContent = rulerGuide.type === 'line' ? '╱ Línea' : '○ Círculo';
    const lockBtn = $('#rulerLockBtn');
    if (lockBtn) {
      lockBtn.setAttribute('aria-pressed', String(rulerGuide.locked));
      lockBtn.textContent = rulerGuide.locked ? 'Bloqueada' : 'Bloquear';
    }
    const visibleBtn = $('#rulerVisibleBtn');
    if (visibleBtn) {
      visibleBtn.setAttribute('aria-pressed', String(!rulerGuide.visible));
      visibleBtn.textContent = rulerGuide.visible ? 'Ocultar' : 'Mostrar';
    }
  }
  function defaultRulerGuide(type) {
    if (type === 'circle') {
      rulerGuide.circle = { cx: W / 2, cy: H / 2, r: Math.max(40, Math.min(W, H) * 0.3) };
    } else {
      rulerGuide.line = { x1: W * 0.12, y1: H / 2, x2: W * 0.88, y2: H / 2 };
    }
  }
  function setRulerGuideActive(active) {
    rulerGuide.active = active;
    if (active) defaultRulerGuide(rulerGuide.type);
    guideDrag = null;
    drawRulerGuide();
    syncRulerGuideUI();
    notify(active
      ? (rulerGuide.type === 'line' ? 'Regla activa · el trazo se ajusta a la línea' : 'Regla circular activa · el trazo se ajusta al círculo')
      : 'Regla desactivada');
  }
  function toggleRulerGuide() {
    setRulerGuideActive(!rulerGuide.active);
  }

  function cloneSingleCanvas(source) {
    const clone = makeCanvas();
    if (source) clone.getContext('2d').drawImage(source, 0, 0);
    return clone;
  }

  function cloneFrames(source = frames, onlyIndex = -1) {
    return source.map((frame, index) => (onlyIndex < 0 || index === onlyIndex ? cloneSingleCanvas(frame) : frame));
  }

  function frameIsInHistory(frame) {
    return undoStack.some((state) => state.frames.includes(frame))
      || redoStack.some((state) => state.frames.includes(frame));
  }

  function ensureFrameWritable(index) {
    const frame = frames[index];
    if (frame && frameIsInHistory(frame)) frames[index] = cloneSingleCanvas(frame);
    return frames[index];
  }

  function captureHistoryState(cloneAll = false) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    return {
      frames: cloneFrames(frames, cloneAll ? -1 : current),
      current,
      clipId: clip?.id || '',
      sublayerId: layer?.id || '',
      frameDurations: layer ? getSublayerDurations(clip, layer) : null,
      frameDurationSeconds: layer ? getSublayerDurationSeconds(clip, layer) : null,
      keyframes: layer ? (layer.keyframes || []).map((keyframe) => ({ ...keyframe })) : null,
      animationMode: layer ? (layer.animationMode || 'frames') : null,
      texts: layer ? (layer.texts || []).map((entry) => ({ ...entry })) : null,
      frameBases: frameTextBases.map((base) => (base ? cloneSingleCanvas(base) : null)),
      bones: isEditableClip(clip) && Array.isArray(clip?.bones) ? clip.bones.map((bone) => ({ ...bone })) : null,
      rig: isEditableClip(clip) && clip?.rig ? cloneRig(clip.rig) : null,
      bind: layer ? (layer.bind ? { ...layer.bind } : null) : null,
      motionKeyframes: clip?.type === 'motion' ? (clip.keyframes || []).map((keyframe) => ({ ...keyframe })) : null,
      motionTargets: clip?.type === 'motion' ? (clip.targets || []).map((target) => ({ ...target })) : null,
      clipDuration: clip?.duration,
      clipDurationSeconds: clip ? clipDurationSeconds(clip) : null,
      framePlaybackCursor,
      framePlaybackSeconds: framePlaybackCursor / Math.max(1, fps),
      globalPlaybackFrame,
      globalPlaybackSeconds: globalPlaybackFrame / Math.max(1, fps),
      selectedStretchFrames: [...selectedStretchFrames],
    };
  }
  function pushHistory(cloneAll = false) {
    undoStack.push(captureHistoryState(cloneAll));
    if (undoStack.length > 15) undoStack.shift();
    redoStack = [];
  }
  function resetFrameEditorContext() {
    if (rigPanelOpen) setRigPanelOpen(false);
    resetRigContext();
    undoStack = [];
    redoStack = [];
    selectedStretchFrames.clear();
    lastFrameAnchor = 0;
    activeStretchBarFrame = null;
    inlineStretchHistoryKey = '';
  }

  function timelineEndFrame() {
    const relevant = clips.filter((clip) => ['animation', 'motion', 'video', 'camera', 'audio'].includes(clip.type));
    if (!relevant.length) return 1;
    return Math.min(timelineFrameLimit(), Math.max(1, ...relevant.map((clip) => {
      const frameCount = isEditableClip(clip) ? clipTimelineDuration(clip) : 1;
      const duration = Number(clip.duration) || frameCount || 1;
      const timedDuration = ['motion', 'video', 'audio'].includes(clip.type)
        ? Math.max(0.001, duration) : Math.max(1, duration);
      // Camera clips use whole-frame ranges.
      return (Number(clip.start) || 0) + timedDuration;
    })));
  }

  function timelineLength() {
    return timelineEndFrame();
  }

  function setTimelineMode(mode) {
    if (timelineMode !== mode && isPlaying) stopPlayback();
    // Los controles de Huesos solo existen en el editor de fotogramas: al
    // volver a la composición se apagan sin tocar los datos del rig.
    if (mode !== 'frames') exitBonesModeForContext();
    if (mode !== 'frames' && rigPanelOpen) setRigPanelOpen(false);
    timelineMode = mode === 'frames' ? 'frames' : 'clips';
    syncTimelineScale();
    if (timelineMode === 'clips') {
      activeStretchBarFrame = null;
      inlineStretchHistoryKey = '';
    }
    $('#clipsTrack').hidden = timelineMode !== 'clips';
    $('#framesRow').hidden = timelineMode === 'clips';
    $('#clipViewBackBtn').hidden = timelineMode !== 'frames';
    ['addFrameBtn', 'duplicateFrameBtn', 'deleteFrameBtn', 'onionToggle', 'frameActionsBtn'].forEach((id) => {
      $(`#${id}`).hidden = timelineMode !== 'frames';
    });
    if (timelineMode !== 'frames' || $('#frameActionsMenu').hidden === false) setFrameActionsMenu(false);
    syncFrameSelectionUI();
    $('#timeline').classList.toggle('frame-editor-mode', timelineMode === 'frames');
    $('#timeline').classList.toggle('clip-editor-mode', timelineMode === 'clips');
    $('#timelineTimeControl').hidden = timelineMode !== 'clips';
    if (timelineMode === 'clips') {
      $('#frameStatus').textContent = `${formatTimelineSeconds(globalPlaybackFrame)} / ${formatTimelineSeconds(timelineEndFrame())} · ${clips.length} clips`;
      drawStaticMedia();
      if (!isPlaying) renderComposition(globalPlaybackFrame);
    } else {
      $('#frameStatus').textContent = `Fotograma ${current + 1} de ${frames.length}`;
      drawMain();
    }
    renderClips();
  }

  function renderClipRuler(length = timelineLength()) {
    ruler.replaceChildren();
    const totalTicks = Math.max(length + 2, 12);
    const unit = timelineUnit();
    const halfStep = fps >= 8 && fps <= 30 && fps % 2 === 0 ? fps / 2 : 0;
    const labelStep = fps <= 12 ? 1 : halfStep || fps;
    ruler.style.position = 'relative';
    ruler.style.backgroundImage = `repeating-linear-gradient(90deg, #32333a 0 1px, transparent 1px ${unit}px)`;
    ruler.style.backgroundSize = `${unit}px 100%`;
    ruler.style.width = `${Math.max($('#framesViewport').clientWidth - timelinePad(), totalTicks * unit)}px`;
    for (let frame = 0; frame < totalTicks; frame += labelStep) {
      const tick = document.createElement('div');
      const isMajor = frame % fps === 0;
      const isHalf = !isMajor && halfStep > 0 && frame % halfStep === 0;
      tick.className = `ruler-tick${isMajor ? ' second-major' : isHalf ? ' second-half' : ''}`;
      tick.style.position = 'absolute';
      tick.style.left = `${frame * unit}px`;
      tick.style.width = `${unit}px`;
      tick.style.flex = 'none';
      if (isMajor) tick.textContent = `${Math.round(frame / fps)}s`;
      else if (isHalf) tick.textContent = `${(frame / fps).toFixed(1)}s`;
      else if (fps <= 12) tick.textContent = `${frame + 1}`;
      ruler.appendChild(tick);
    }
  }

  function renderClips() {
    const list = $('#clipsList');
    const track = $('#clipsTrack');
    if (!list || !track) return;
    list.replaceChildren();
    track.replaceChildren();
    const maxLayer = Math.max(0, ...clips.map((clip) => Number(clip.layer) || 0));
    for (let layer = 0; layer <= maxLayer; layer++) {
      const lane = document.createElement('div');
      lane.className = `clip-lane${layer === 0 ? ' base-lane' : ''}`;
      lane.dataset.layer = String(layer);
      lane.style.top = `${layer * 36}px`;
      track.appendChild(lane);
    }
    const unit = timelineUnit();
    clips.forEach((clip) => {
      const clipFrameCount = isEditableClip(clip) ? clipTimelineDuration(clip) : clip.frames?.length || 1;
      const subframeTimed = ['motion', 'audio', 'video'].includes(clip.type);
      const duration = subframeTimed ? Math.max(0.001, Number(clip.duration) || 1)
        : Math.max(1, Number(clip.duration) || clipFrameCount || 1);
      const layer = Math.max(0, Number(clip.layer) || 0);
      const card = document.createElement('div');
      card.className = `clip-layer-card${clip.id === activeClipId ? ' selected' : ''}${clip.type !== 'animation' ? ` ${clip.type}` : ''}`;
      card.dataset.clipId = clip.id;
      const icon = document.createElement('span');
      icon.className = 'clip-layer-icon';
      icon.textContent = ({ animation: '▤', motion: '◇', video: '▶', camera: '◉', background: '▧', reference: '◌', audio: '♫' })[clip.type] || '▤';
      const copy = document.createElement('span');
      copy.className = 'clip-layer-copy';
      const title = document.createElement('strong');
      title.textContent = clip.name;
      const meta = document.createElement('span');
      const durationLabel = clip.type === 'motion' ? formatTimelineSeconds(duration) : `${duration}f (${formatTimelineSeconds(duration)})`;
      meta.textContent = `${clipTypeName(clip.type)} · ${durationLabel}`;
      copy.append(title, meta);
      const actions = document.createElement('span');
      actions.className = 'clip-layer-actions';
      if (clip.type === 'motion') {
        const layersBtn = document.createElement('button');
        layersBtn.type = 'button';
        layersBtn.className = 'clip-motion-layers-card-btn';
        layersBtn.dataset.action = 'motion-targets';
        layersBtn.title = 'Ver o elegir clips dentro del movimiento';
        layersBtn.textContent = '⊞ Capas';
        actions.appendChild(layersBtn);
      }
      const select = document.createElement('button');
      select.type = 'button';
      select.dataset.action = 'select';
      select.title = isEditableClip(clip) ? 'Editar fotogramas del clip' : 'Seleccionar clip';
      select.setAttribute('aria-label', `Seleccionar ${clip.name}`);
      select.textContent = '↗';
      const settings = document.createElement('button');
      settings.type = 'button';
      settings.className = 'clip-settings-button';
      settings.dataset.action = 'settings';
      settings.title = 'Ajustes del clip';
      settings.setAttribute('aria-label', `Ajustes de ${clip.name}`);
      settings.textContent = '⚙';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'clip-delete';
      remove.dataset.action = 'delete';
      remove.title = 'Eliminar clip';
      remove.setAttribute('aria-label', `Eliminar ${clip.name}`);
      remove.textContent = '×';
      if (['background', 'reference', 'audio', 'video'].includes(clip.type)) {
        const changeAsset = document.createElement('button');
        changeAsset.type = 'button';
        changeAsset.dataset.action = 'asset';
        changeAsset.title = 'Cambiar archivo';
        changeAsset.setAttribute('aria-label', `Cambiar archivo de ${clip.name}`);
        changeAsset.textContent = '↑';
        actions.appendChild(changeAsset);
      }
      actions.append(settings, select, remove);
      card.append(icon, copy, actions);
      list.appendChild(card);

      const block = document.createElement('button');
      block.type = 'button';
      block.className = `timeline-clip-block ${clip.type}${clip.id === activeClipId ? ' selected' : ''}`;
      block.dataset.clipId = clip.id;
      block.dataset.layer = String(layer);
      block.style.left = `${Math.max(0, Number(clip.start) || 0) * unit}px`;
      block.style.top = `${layer * 36 + 4}px`;
      block.style.width = `${Math.max(subframeTimed ? 14 : unit - 7, duration * unit - 4)}px`;
      block.title = clip.type === 'motion'
        ? `${clip.name} · toca para seleccionar; pulsa ⊞ para ver los clips dentro`
        : `${clip.name} · ${duration}f · clic para seleccionar, doble clic para editar`;
      const blockName = document.createElement('strong');
      blockName.textContent = `${icon.textContent} ${clip.name}`;
      const blockDuration = document.createElement('small');
      blockDuration.textContent = clip.type === 'motion' ? formatTimelineSeconds(duration) : `${duration}f`;
      block.append(blockName, blockDuration);
      if (clip.type === 'motion') {
        const kfOverlay = document.createElement('span');
        kfOverlay.className = 'clip-inline-kfs';
        const activeLocalFrame = clip.id === activeClipId
          ? globalPlaybackFrame - (Number(clip.start) || 0) : -1;
        (clip.keyframes || []).forEach((keyframe) => {
          const dot = document.createElement('span');
          const isActiveKeyframe = clip.id === activeClipId && motionKeyframeAtFrame(clip, activeLocalFrame) === keyframe;
          dot.className = `clip-inline-kf-dot${isActiveKeyframe ? ' active' : ''}`;
          dot.dataset.motionKfFrame = String(keyframe.frame);
          dot.dataset.clipId = clip.id;
          dot.style.left = `${Math.max(6, keyframe.frame * unit)}px`;
          dot.title = `Keyframe en ${formatTimelineSeconds((Number(clip.start) || 0) + keyframe.frame)}`;
          kfOverlay.appendChild(dot);
        });
        block.appendChild(kfOverlay);
        const targetsBtn = document.createElement('span');
        targetsBtn.className = 'clip-motion-layers-btn';
        targetsBtn.dataset.motionTargets = clip.id;
        targetsBtn.title = 'Ver clips dentro de Movimiento de keyframes';
        targetsBtn.setAttribute('aria-label', `Ver capas dentro de ${clip.name}`);
        targetsBtn.textContent = '⊞';
        block.appendChild(targetsBtn);
      }
      if (!['background', 'reference'].includes(clip.type)) {
        const resize = document.createElement('span');
        resize.className = 'clip-resize';
        resize.dataset.resizeClip = clip.id;
        resize.title = 'Arrastra para cambiar la duración';
        block.appendChild(resize);
      }
      track.appendChild(block);
    });
    const length = timelineLength();
    const width = Math.max($('#framesViewport').clientWidth - timelinePad(), (length + 2) * unit);
    track.style.width = `${width}px`;
    track.style.height = `${Math.max(1, maxLayer + 1) * 36}px`;
    track.dataset.length = String(length);
    $('#clipsCountLabel').textContent = `${clips.length} ${clips.length === 1 ? 'clip' : 'clips'}`;
    if (timelineMode === 'clips') {
      renderClipRuler(length);
      $('#durationLabel').textContent = formatTimelineSeconds(length);
      $('#frameStatus').textContent = `${formatTimelineSeconds(globalPlaybackFrame)} / ${formatTimelineSeconds(length)} · ${clips.length} clips`;
    }
    const cursor = timelineMode === 'clips' ? globalPlaybackFrame : framesPlayheadCursor();
    setPlayheadPosition(cursor, timelineMode);
    if (timelineMode === 'clips') updateTimelineTimeInput(cursor);
    syncClipHeader();
  }

  async function selectClip(id, options = {}) {
    const target = clips.find((clip) => clip.id === id);
    if (!target) return;
    if (isPlaying) stopPlayback();
    if (activeClipId !== id) {
      saveActiveClipFrames();
      resetFrameEditorContext();
    }
    activeClipId = id;
    if (isEditableClip(target)) {
      activeSublayerId = target.activeSublayerId || target.baseSublayerId || '';
      const layer = activeSublayer(target);
      const savedFrames = getSublayerFrames(target, layer);
      frames = await restoreFrameList(savedFrames);
      composeLayerTexts(layer);
      current = Math.max(0, Math.min(Number(layer.current ?? target.current) || 0, frames.length - 1));
      syncFramePlaybackPosition();
      if (options.stayInClipMode) {
        setTimelineMode('clips');
        renderComposition(globalPlaybackFrame);
      } else {
        setTimelineMode('frames');
        drawMain();
        syncFrameData();
      }
    } else if (target.type === 'motion') {
      activeSublayerId = '';
      const start = Math.max(0, Number(target.start) || 0);
      const duration = motionClipDurationFrames(target);
      if (globalPlaybackFrame < start || globalPlaybackFrame >= start + duration) globalPlaybackFrame = start;
      motionEditorFrame = Math.max(0, Math.min(motionClipLastPosition(target), globalPlaybackFrame - start));
      motionTransformDraft = null;
      setTimelineMode('clips');
      renderComposition(globalPlaybackFrame);
      if (options.openTargetsModal) openMotionEditor(target);
    } else {
      activeSublayerId = '';
      globalPlaybackFrame = Math.max(0, Number(target.start) || 0);
      setTimelineMode('clips');
      drawStaticMedia();
      renderComposition(globalPlaybackFrame);
    }
    renderClips();
    $('#clipsModal').hidden = true;
    persist();
  }

  function addAnimationClip() {
    if (isPlaying) stopPlayback();
    saveActiveClipFrames();
    resetFrameEditorContext();
    const clip = makeAnimationClip(undefined, [blankFrame()]);
    clip.start = globalPlaybackFrame;
    syncClipTimeSeconds(clip);
    clip.layer = Math.max(1, ...clips.map((item) => (Number(item.layer) || 0) + 1));
    clips.push(clip);
    activeClipId = clip.id;
    activeSublayerId = clip.activeSublayerId;
    frames = [blankFrame()];
    current = 0;
    framePlaybackCursor = 0;
    keyframeDraft = null;
    keyframeDraftKey = '';
    setTimelineMode('frames');
    syncFrameData();
    renderClips();
    $('#clipTypeMenu').hidden = true;
    $('#clipsModal').hidden = true;
    persist();
    notify('Nuevo clip de animación');
  }
  function makeMotionClip(name) {
    const count = clips.filter((clip) => clip.type === 'motion').length + 1;
    const currentClip = activeClip();
    const targetClips = currentClip?.type === 'animation'
      ? [currentClip] : clips.filter((clip) => clip.type === 'animation');
    const targets = targetClips.flatMap((clip) => getClipSublayers(clip)
      .map((layer) => ({ clipId: clip.id, sublayerId: layer.id })));
    const start = Math.max(0, Math.min(timelineFrameLimit() - 1, Number(globalPlaybackFrame) || 0));
    const duration = Math.max(0.001, Math.min(timelineLength(), timelineFrameLimit() - start));
    return {
      id: createId(), name: name || `Movimiento De keyframes${count > 1 ? ` ${count}` : ''}`, type: 'motion',
      start,
      startSeconds: start / Math.max(1, fps),
      layer: Math.max(1, ...clips.map((item) => (Number(item.layer) || 0) + 1)),
      duration,
      durationSeconds: duration / Math.max(1, fps),
      keyframes: [], targets,
    };
  }
  function addMotionClip() {
    if (isPlaying) stopPlayback();
    saveActiveClipFrames();
    resetFrameEditorContext();
    const clip = makeMotionClip();
    clips.push(clip);
    activeClipId = clip.id;
    activeSublayerId = '';
    motionEditorFrame = 0;
    motionTransformDraft = null;
    setTimelineMode('clips');
    renderClips();
    $('#clipTypeMenu').hidden = true;
    $('#clipsModal').hidden = true;
    globalPlaybackFrame = clip.start;
    renderComposition(globalPlaybackFrame);
    persist();
    notify('Movimiento De keyframes creado · usa ◇ para keyframes y ⊞ para elegir capas');
  }
  function addReferenceClip(importImage = false) {
    if (isPlaying) stopPlayback();
    saveActiveClipFrames();
    resetFrameEditorContext();
    const clip = makeReferenceClip();
    syncClipTimeSeconds(clip);
    clips.push(clip);
    activeClipId = clip.id;
    activeSublayerId = clip.activeSublayerId;
    frames = [blankFrame()];
    current = 0;
    framePlaybackCursor = 0;
    keyframeDraft = null;
    keyframeDraftKey = '';
    $('#clipTypeMenu').hidden = true;
    $('#clipsModal').hidden = true;
    setTimelineMode('frames');
    syncFrameData();
    renderClips();
    persist();
    if (importImage) chooseClipAsset(clip);
    else notify('Referencia dibujable creada');
  }
  function addVideoClip() {
    if (isPlaying) stopPlayback();
    saveActiveClipFrames();
    resetFrameEditorContext();
    const number = clips.filter((clip) => clip.type === 'video').length + 1;
    const start = Math.max(0, Math.min(timelineFrameLimit() - 1, Number(globalPlaybackFrame) || 0));
    const clip = { id: createId(), name: `Video ${number}`, type: 'video', start, layer: clips.length, duration: Math.min(24, timelineFrameLimit() - start) };
    syncClipTimeSeconds(clip);
    clips.push(clip);
    activeClipId = clip.id;
    activeSublayerId = '';
    $('#clipTypeMenu').hidden = true;
    $('#clipsModal').hidden = true;
    setTimelineMode('clips');
    renderClips();
    persist();
    chooseClipAsset(clip);
    notify('Clip de video creado · elige el archivo');
  }
  function addCameraClip() {
    if (isPlaying) stopPlayback();
    saveActiveClipFrames();
    resetFrameEditorContext();
    const number = clips.filter((clip) => clip.type === 'camera').length + 1;
    const start = Math.max(0, Math.min(timelineFrameLimit() - 1, Number(globalPlaybackFrame) || 0));
    const duration = Math.max(1, Math.min(48, timelineFrameLimit() - start));
    const clip = {
      id: createId(), name: `Cámara ${number}`, type: 'camera', start,
      layer: Math.max(1, ...clips.map((item) => (Number(item.layer) || 0) + 1)),
      duration, camera: normalizedCamera({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 }),
    };
    syncClipTimeSeconds(clip);
    clips.push(clip);
    activeClipId = clip.id;
    activeSublayerId = '';
    setTimelineMode('clips');
    renderClips();
    renderComposition(globalPlaybackFrame);
    $('#clipTypeMenu').hidden = true;
    $('#clipsModal').hidden = true;
    openClipSettings(clip.id);
    persist();
    notify('Clip Cámara creado · ajusta el área y su duración');
  }
  function addAssetClip(type) {
    if (type === 'reference') return addReferenceClip(true);
    if (isPlaying) stopPlayback();
    saveActiveClipFrames();
    resetFrameEditorContext();
    const counts = clips.filter((clip) => clip.type === type).length + 1;
    const isBackground = type === 'background';
    const start = isBackground ? 0 : Math.max(0, Math.min(timelineFrameLimit() - 1, Number(globalPlaybackFrame) || 0));
    const clip = {
      id: createId(),
      name: ({ background: 'Fondo', reference: 'Referencia', audio: 'Audio' })[type] + ` ${counts}`,
      type,
      start,
      layer: isBackground ? 0 : Math.max(1, ...clips.map((item) => (Number(item.layer) || 0) + 1)),
      duration: type === 'audio' ? 1 : Math.min(Math.max(1, timelineLength()), timelineFrameLimit() - start),
      opacity: type === 'reference' ? 0.26 : 1,
      mediaData: '',
    };
    syncClipTimeSeconds(clip);
    clips.push(clip);
    activeClipId = clip.id;
    activeSublayerId = '';
    setTimelineMode('clips');
    renderClips();
    $('#clipTypeMenu').hidden = true;
    $('#clipsModal').hidden = true;
    chooseClipAsset(clip);
    persist();
  }
  function chooseClipAsset(clip) {
    pendingAssetClipId = clip.id;
    pendingAssetType = clip.type;
    const input = $('#clipAssetInput');
    input.value = '';
    input.accept = clip.type === 'audio' ? 'audio/mpeg,.mp3,audio/*'
      : clip.type === 'video' ? 'video/*,.mp4,.webm,.mov,.m4v' : 'image/*';
    input.click();
  }
  function getKeyframeDraft() {
    const clip = activeClip();
    const layer = activeSublayer(clip);
    const evalFrame = layerIsFreeLayer(layer) ? framePlaybackCursor : current;
    const identity = keyframeDraftIdentity(clip, layer, evalFrame);
    if (identity && keyframeDraftKey !== identity) {
      keyframeDraft = transformAtFrame(layer, evalFrame);
      keyframeDraftKey = identity;
    }
    return keyframeDraft ? normalizedTransform(keyframeDraft) : defaultLayerTransform();
  }
  function renderKeyframeEditor() {
    const clip = activeClip();
    const editable = isEditableClip(clip);
    const panel = $('#keyframeEditor');
    const editorLayer = isEditableClip(clip) ? activeSublayer(clip) : null;
    // En Modo Libre la barra de la línea de tiempo es el editor de claves.
    panel.hidden = !editable || layerIsFreeLayer(editorLayer);
    if (panel.hidden) return;
    const layer = activeSublayer(clip);
    const value = getKeyframeDraft();
    const hasKeyframe = Boolean(keyframeAtFrame(layer, layerEvalFrame(layer)));
    $('#keyframeX').value = String(Math.round(value.x));
    $('#keyframeY').value = String(Math.round(value.y));
    $('#keyframeScale').value = String(Math.round(value.scale * 100));
    $('#keyframeRotation').value = String(Math.round(value.rotation));
    $('#keyframeXValue').textContent = `${Math.round(value.x)} px`;
    $('#keyframeYValue').textContent = `${Math.round(value.y)} px`;
    $('#keyframeScaleValue').textContent = `${Math.round(value.scale * 100)}%`;
    $('#keyframeRotationValue').textContent = `${Math.round(value.rotation)}°`;
    $('#keyframeStatus').textContent = hasKeyframe ? `Clave · fotograma ${current + 1}` : `Interpolado · fotograma ${current + 1}`;
    $('#keyframeApplyBtn').textContent = hasKeyframe ? 'Actualizar fotograma clave' : 'Crear fotograma clave';
    $('#keyframeDeleteBtn').hidden = !hasKeyframe;
  }
  function renderSublayers() {
    const clip = activeClip();
    const list = $('#sublayersList');
    list.replaceChildren();
    if (!isEditableClip(clip)) return;
    const layers = getClipSublayers(clip);
    $('#sublayersTitle').textContent = `Capas · ${clip.name}`;
    $('#sublayerCountLabel').textContent = `${layers.length} ${layers.length === 1 ? 'capa' : 'capas'}`;
    [...layers].reverse().forEach((layer) => {
      const order = layers.indexOf(layer);
      const card = document.createElement('article');
      card.className = `sublayer-card${layer.id === activeSublayerId ? ' selected' : ''}${layer.visible ? '' : ' hidden-layer'}${layer.locked ? ' locked-layer' : ''}`;
      card.dataset.sublayerId = layer.id;
      const select = document.createElement('button');
      select.type = 'button';
      select.className = 'sublayer-select';
      select.dataset.sublayerAction = 'select';
      select.dataset.sublayerId = layer.id;
      const title = document.createElement('strong');
      title.textContent = layer.name;
      const details = document.createElement('small');
      const frameCount = getSublayerFrames(clip, layer).length;
      details.textContent = `${frameCount} ${frameCount === 1 ? 'fotograma' : 'fotogramas'} · ${order === clip.sublayers.length - 1 ? 'arriba' : `orden ${order + 1}`}${layer.id === clip.baseSublayerId ? ' · base' : ''}${layer.kind === 'text' ? ' · texto' : ''}`;
      select.append(title, details);
      const actions = document.createElement('span');
      actions.className = 'sublayer-actions';
      const makeAction = (action, label, text, disabled = false) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.sublayerAction = action;
        button.dataset.sublayerId = layer.id;
        button.title = label;
        button.setAttribute('aria-label', `${label}: ${layer.name}`);
        button.textContent = text;
        button.disabled = disabled;
        if (action === 'lock') {
          button.classList.add('layer-lock-button');
          if (layer.locked) button.classList.add('locked');
        }
        return button;
      };
      actions.append(
        makeAction('visibility', layer.visible ? 'Ocultar capa' : 'Mostrar capa', layer.visible ? '◉' : '○'),
        makeAction('lock', layer.locked ? 'Desbloquear capa' : 'Bloquear capa', layer.locked ? '🔒' : '🔓'),
        makeAction('duplicate', 'Duplicar capa', '▣'),
        makeAction('up', 'Subir capa', '↑', order === layers.length - 1),
        makeAction('down', 'Bajar capa', '↓', order === 0),
        makeAction('rename', 'Renombrar capa', '✎'),
        makeAction('delete', 'Eliminar capa', '×', layers.length <= 1),
      );
      const opacityControl = document.createElement('label');
      opacityControl.className = 'sublayer-opacity';
      const opacityLabel = document.createElement('span');
      opacityLabel.textContent = 'Opacidad';
      const opacityValue = document.createElement('b');
      opacityValue.textContent = `${Math.round((Number(layer.opacity) || 0) * 100)}%`;
      const opacityRange = document.createElement('input');
      opacityRange.type = 'range';
      opacityRange.min = '0';
      opacityRange.max = '100';
      opacityRange.value = String(Math.round((Number(layer.opacity) || 0) * 100));
      opacityRange.dataset.sublayerOpacity = layer.id;
      opacityRange.setAttribute('aria-label', `Opacidad de ${layer.name}`);
      opacityControl.append(opacityLabel, opacityRange, opacityValue);
      card.append(select, actions);
      if (layer.kind === 'text') {
        // Selector de modo por capa de texto: cada capa conserva su elección.
        const modeRow = document.createElement('div');
        modeRow.className = 'sublayer-mode-switch';
        modeRow.setAttribute('role', 'group');
        modeRow.setAttribute('aria-label', `Modo de animación de ${layer.name}`);
        [['frames', 'Frame by Frame'], ['free', 'Modo Libre']].forEach(([mode, label]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.sublayerAction = 'setMode';
          button.dataset.sublayerId = layer.id;
          button.dataset.layerMode = mode;
          button.textContent = label;
          const isActive = (layer.animationMode || 'frames') === mode;
          button.classList.toggle('active', isActive);
          button.setAttribute('aria-pressed', String(isActive));
          modeRow.appendChild(button);
        });
        card.append(modeRow);
      }
      card.append(opacityControl);
      list.appendChild(card);
    });
    renderKeyframeEditor();
  }
  function addTextLayer() {
    const clip = activeClip();
    if (!isEditableClip(clip)) return notify('Abre un clip de animación o referencia');
    saveActiveClipFrames();
    resetFrameEditorContext();
    const layers = getClipSublayers(clip);
    const textCount = layers.filter((layer) => layer.kind === 'text').length;
    const blankStored = frameData(blankFrame());
    const layer = makeSublayer(`Texto ${textCount + 1}`, [blankStored], undefined, clip.type);
    layer.kind = 'text';
    layer.animationMode = 'frames';
    layers.push(layer);
    clip.activeSublayerId = layer.id;
    activeSublayerId = layer.id;
    frames = [blankFrame()];
    current = 0;
    layer.current = 0;
    syncFramePlaybackPosition();
    keyframeDraft = null;
    keyframeDraftKey = '';
    freeSelectedFrame = null;
    drawMain();
    syncFrameData();
    renderClips();
    renderSublayers();
    persist();
    notify('Capa de texto creada: elige Texto y toca el lienzo para escribir');
  }
  async function loadSublayer(clip, layer) {
    if (!clip || !layer) return;
    resetFrameEditorContext();
    activeSublayerId = layer.id;
    clip.activeSublayerId = layer.id;
    keyframeDraft = null;
    keyframeDraftKey = '';
    freeSelectedFrame = null;
    const restored = await Promise.all(getSublayerFrames(clip, layer).map(restoreData));
    frames = restored.length ? restored : [blankFrame()];
    current = Math.max(0, Math.min(Number(layer.current ?? clip.current) || 0, frames.length - 1));
    syncFramePlaybackPosition();
    setTimelineMode('frames');
    drawMain();
    syncFrameData();
    renderClips();
    renderSublayers();
    persist();
  }
  async function selectSublayer(id) {
    const clip = activeClip();
    if (!isEditableClip(clip)) return;
    const target = getClipSublayers(clip).find((layer) => layer.id === id);
    if (!target || target.id === activeSublayerId) return;
    saveActiveClipFrames();
    await loadSublayer(clip, target);
  }
  function addSublayer() {
    const clip = activeClip();
    if (!isEditableClip(clip)) return;
    saveActiveClipFrames();
    resetFrameEditorContext();
    const layers = getClipSublayers(clip);
    // La capa nueva copia el número de fotogramas de dibujo de la capa activa
    // (no la duración en tiempo, que crece al estirar exposiciones).
    const count = Math.max(1, Math.min(240, frames.length || Number(clip.duration) || 1));
    const blank = frameData(blankFrame());
    const layer = makeSublayer(`Capa ${layers.length + 1}`, Array.from({ length: count }, () => blank), undefined, clip.type);
    layers.push(layer);
    clip.activeSublayerId = layer.id;
    activeSublayerId = layer.id;
      frames = Array.from({ length: count }, () => blankFrame());
    current = Math.min(current, frames.length - 1);
    layer.current = current;
    syncFramePlaybackPosition();
    keyframeDraft = null;
    keyframeDraftKey = '';
    drawMain();
    syncFrameData();
    renderClips();
    renderSublayers();
    persist();
    notify(`${layer.name} añadida`);
  }
  async function duplicateSublayer(id) {
    const clip = activeClip();
    if (!isEditableClip(clip)) return;
    const source = getClipSublayers(clip).find((layer) => layer.id === id);
    if (!source) return;
    saveActiveClipFrames();
    const sourceFrames = [...getSublayerFrames(clip, source)];
    const duplicate = makeSublayer(`${source.name} copia`, sourceFrames, undefined, clip.type);
    duplicate.current = Number(source.current) || 0;
    duplicate.visible = source.visible !== false;
    duplicate.locked = false;
    duplicate.opacity = Number.isFinite(Number(source.opacity)) ? source.opacity : 1;
    duplicate.frameDurations = getSublayerDurations(clip, source);
    duplicate.frameDurationSeconds = getSublayerDurationSeconds(clip, source);
    duplicate.keyframes = (source.keyframes || []).map((keyframe) => ({ ...keyframe }));
    if (source.kind) duplicate.kind = source.kind;
    if (source.animationMode) duplicate.animationMode = source.animationMode;
    const sourceRigBinding = clip.rig ? layerBinding(clip.rig, source.id) : null;
    const layers = getClipSublayers(clip);
    layers.splice(layers.indexOf(source) + 1, 0, duplicate);
    // Legacy bind deliberately keeps its old no-copy behavior. A new rig copy
    // shares the same controls through a many-to-many association instead of
    // duplicating points or silently losing the source layer's pose.
    if (clip.rig && sourceRigBinding) {
      clip.rig.layers.push({
        ...sourceRigBinding,
        layerId: duplicate.id,
        pointIds: [...sourceRigBinding.pointIds],
        mesh: { ...sourceRigBinding.mesh, pointIds: [...sourceRigBinding.mesh.pointIds] },
      });
    }
    clip.activeSublayerId = duplicate.id;
    activeSublayerId = duplicate.id;
    await loadSublayer(clip, duplicate);
    renderSublayers();
    emitRigChange();
    notify(`${duplicate.name} creada${sourceRigBinding ? ' · comparte los puntos del rig' : ''}`);
  }

  async function removeSublayer(id) {
    const clip = activeClip();
    const layers = getClipSublayers(clip);
    if (layers.length <= 1) return notify('Debe quedar al menos una capa');
    const index = layers.findIndex((layer) => layer.id === id);
    if (index < 0) return;
    const removed = layers[index];
    const wasActive = removed.id === activeSublayerId;
    const next = layers.find((layer) => layer.id !== id);
    const nextFrames = next ? [...getSublayerFrames(clip, next)] : [];
    const nextDurations = next ? getSublayerDurations(clip, next) : [];
    const nextDurationSeconds = next ? getSublayerDurationSeconds(clip, next) : [];
    layers.splice(index, 1);
    const hadRigBinding = Boolean(clip.rig && layerBinding(clip.rig, id));
    const rigSelectionChanged = activeRigLayerId === id;
    if (clip.rig) clip.rig.layers = clip.rig.layers.filter((binding) => binding.layerId !== id);
    if (rigSelectionChanged) {
      activeRigLayerId = next?.id || '';
      activeRigPointId = '';
    }
    if (hadRigBinding || rigSelectionChanged) emitRigChange();
    if (removed.id === clip.baseSublayerId && next) {
      clip.baseSublayerId = next.id;
      clip.frames = nextFrames;
      clip.frameDurations = nextDurations;
      clip.frameDurationSeconds = nextDurationSeconds;
      delete next.frames;
      delete next.frameDurations;
      delete next.frameDurationSeconds;
    }
    if (wasActive && next) {
      activeSublayerId = next.id;
      clip.activeSublayerId = next.id;
      await loadSublayer(clip, next);
    } else {
      drawMain();
      syncFrameData();
      renderClips();
      renderSublayers();
      persist();
    }
    notify(`${removed.name} eliminada`);
  }
  function renameSublayer(id) {
    const layer = getClipSublayers(activeClip()).find((item) => item.id === id);
    if (!layer) return;
    const name = prompt('Nombre de la capa', layer.name);
    if (!name || !name.trim()) return;
    layer.name = name.trim();
    renderClips();
    renderSublayers();
    persist();
  }
  function moveSublayer(id, delta) {
    const layers = getClipSublayers(activeClip());
    const index = layers.findIndex((layer) => layer.id === id);
    const nextIndex = index + delta;
    if (index < 0 || nextIndex < 0 || nextIndex >= layers.length) return;
    [layers[index], layers[nextIndex]] = [layers[nextIndex], layers[index]];
    drawMain();
    renderClips();
    renderSublayers();
    persist();
  }
  function saveCurrentKeyframe() {
    const clip = activeClip();
    const layer = activeSublayer(clip);
    if (!isEditableClip(clip) || !layer) return;
    saveActiveClipFrames();
    const free = layerIsFreeLayer(layer);
    const frame = layerEvalFrame(layer);
    const value = normalizedTransform(getKeyframeDraft());
    pushHistory();
    if (!Array.isArray(layer.keyframes)) layer.keyframes = [];
    const existing = keyframeAtFrame(layer, frame);
    if (existing) Object.assign(existing, value);
    else layer.keyframes.push({ frame, ...value });
    layer.keyframes.sort((a, b) => a.frame - b.frame);
    keyframeDraft = value;
    keyframeDraftKey = keyframeDraftIdentity(clip, layer, frame);
    drawMain();
    syncFrameData();
    renderSublayers();
    persist();
    notify(free ? `Clave en ${(frame / fps).toFixed(2)}s guardada` : `Fotograma clave ${current + 1} guardado`);
  }
  function deleteCurrentKeyframe() {
    const clip = activeClip();
    const layer = activeSublayer(clip);
    if (!layer) return;
    const frame = layerEvalFrame(layer);
    const existing = keyframeAtFrame(layer, frame);
    if (!existing) return;
    pushHistory();
    layer.keyframes = (layer.keyframes || []).filter((keyframe) => keyframe !== existing);
    keyframeDraft = null;
    keyframeDraftKey = '';
    drawMain();
    syncFrameData();
    renderSublayers();
    persist();
    notify(layerIsFreeLayer(layer) ? `Clave en ${(frame / fps).toFixed(2)}s eliminada` : 'Fotograma clave eliminado');
  }
  function updateKeyframeDraftFromControls() {
    const clip = activeClip();
    const layer = activeSublayer(clip);
    if (!layer) return;
    keyframeDraft = normalizedTransform({
      x: Number($('#keyframeX').value),
      y: Number($('#keyframeY').value),
      scale: Number($('#keyframeScale').value) / 100,
      rotation: Number($('#keyframeRotation').value),
    });
    keyframeDraftKey = keyframeDraftIdentity(clip, layer, current);
    $('#keyframeXValue').textContent = `${Math.round(keyframeDraft.x)} px`;
    $('#keyframeYValue').textContent = `${Math.round(keyframeDraft.y)} px`;
    $('#keyframeScaleValue').textContent = `${Math.round(keyframeDraft.scale * 100)}%`;
    $('#keyframeRotationValue').textContent = `${Math.round(keyframeDraft.rotation)}°`;
    $('#keyframeStatus').textContent = `Edición · fotograma ${current + 1}`;
    drawMain();
  }
  function motionTargetsFor(clip) {
    return Array.isArray(clip?.targets) ? clip.targets : [];
  }
  function renderMotionTargets(clip) {
    const container = $('#motionTargets');
    container.replaceChildren();
    const allTargets = clips.filter((item) => item.type === 'animation').flatMap((item) =>
      getClipSublayers(item).map((layer) => ({ clipId: item.id, sublayerId: layer.id, clipName: item.name, layerName: layer.name })));
    const selected = new Set(motionTargetsFor(clip).map((target) => `${target.clipId}:${target.sublayerId}`));
    if (!allTargets.length) {
      const empty = document.createElement('p');
      empty.className = 'motion-empty';
      empty.textContent = 'Añade primero un clip de animación para poder agrupar sus capas.';
      container.appendChild(empty);
    }
    allTargets.forEach((target) => {
      const label = document.createElement('label');
      label.className = 'motion-target-card';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selected.has(`${target.clipId}:${target.sublayerId}`);
      checkbox.dataset.motionTargetClip = target.clipId;
      checkbox.dataset.motionTargetLayer = target.sublayerId;
      const copy = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = `${target.clipName} · ${target.layerName}`;
      const description = document.createElement('small');
      const targetClip = clips.find((item) => item.id === target.clipId);
      const targetLayer = getClipSublayers(targetClip).find((layer) => layer.id === target.sublayerId);
      description.textContent = `${getSublayerFrames(targetClip, targetLayer).length} dibujos · Capa ${Number(targetClip?.layer || 0) + 1}`;
      copy.append(title, description);
      label.append(checkbox, copy);
      container.appendChild(label);
    });
    $('#motionSelectAllBtn').disabled = !allTargets.length;
    $('#motionSelectAllBtn').textContent = allTargets.length && selected.size === allTargets.length
      ? 'Deseleccionar todas' : 'Seleccionar todas';
  }
  function motionTimelineFrameWidth() {
    return Math.max(5, 480 / Math.max(1, fps));
  }
  function renderMotionTimeline(clip) {
    const duration = motionClipDurationFrames(clip);
    const visibleFrames = Math.max(1, Math.ceil(duration));
    const viewport = $('#motionTimelineViewport');
    const track = $('#motionTimelineTrack');
    const frameWidth = motionTimelineFrameWidth();
    track.replaceChildren();
    track.style.width = `${Math.max(viewport.clientWidth, visibleFrames * frameWidth)}px`;
    track.style.setProperty('--motion-frame-width', `${frameWidth}px`);
    const ruler = document.createElement('div');
    ruler.className = 'motion-timeline-ruler';
    ruler.setAttribute('aria-hidden', 'true');
    track.appendChild(ruler);
    (clip.keyframes || []).forEach((keyframe) => {
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = `motion-keyframe-marker${motionKeyframeAtFrame(clip, motionEditorFrame) === keyframe ? ' selected' : ''}`;
      marker.dataset.motionFrame = String(keyframe.frame);
      marker.style.left = `${keyframe.frame * frameWidth + frameWidth / 2}px`;
      marker.title = `Keyframe · ${formatTimelineSeconds(keyframe.frame)}`;
      marker.setAttribute('aria-label', `Ir al keyframe en ${formatTimelineSeconds(keyframe.frame)}`);
      marker.textContent = '◆';
      track.appendChild(marker);
    });
    const playheadMarker = document.createElement('span');
    playheadMarker.className = 'motion-track-playhead';
    playheadMarker.style.left = `${motionEditorFrame * frameWidth + frameWidth / 2}px`;
    playheadMarker.setAttribute('aria-hidden', 'true');
    track.appendChild(playheadMarker);
    $('#motionFrameRange').max = String(motionClipLastPosition(clip));
    $('#motionFrameRange').value = String(motionEditorFrame);
    $('#motionFrameLabel').textContent = `${formatTimelineSeconds(motionEditorFrame)} · f${(motionEditorFrame + 1).toFixed(2)}`;
  }
  function renderMotionEditor(clip = activeClip()) {
    if (!clip || clip.type !== 'motion') return;
    motionEditorFrame = Math.max(0, Math.min(motionClipLastPosition(clip), motionEditorFrame));
    $('#motionEditorTitle').textContent = clip.name;
    renderMotionTargets(clip);
    renderMotionTimeline(clip);
    const value = motionTransformAtFrame(clip, motionEditorFrame);
    motionTransformDraft = { clipId: clip.id, frame: motionEditorFrame, value: normalizedTransform(value) };
    $('#motionX').value = String(Math.round(value.x));
    $('#motionY').value = String(Math.round(value.y));
    $('#motionScale').value = String(Math.round(value.scale * 100));
    $('#motionRotation').value = String(Math.round(value.rotation));
    $('#motionXValue').textContent = `${Math.round(value.x)} px`;
    $('#motionYValue').textContent = `${Math.round(value.y)} px`;
    $('#motionScaleValue').textContent = `${Math.round(value.scale * 100)}%`;
    $('#motionRotationValue').textContent = `${Math.round(value.rotation)}°`;
    const hasKeyframe = Boolean(motionKeyframeAtFrame(clip, motionEditorFrame));
    $('#motionSaveKeyframeBtn').textContent = hasKeyframe ? 'Actualizar fotograma clave' : 'Crear fotograma clave';
    $('#motionDeleteKeyframeBtn').hidden = !hasKeyframe;
  }
  function openMotionEditor(clip = activeClip()) {
    if (!clip || clip.type !== 'motion') return;
    if (isPlaying) stopPlayback();
    const start = Math.max(0, Number(clip.start) || 0);
    motionEditorFrame = Math.max(0, Math.min(motionClipLastPosition(clip), globalPlaybackFrame - start));
    globalPlaybackFrame = start + motionEditorFrame;
    renderMotionEditor(clip);
    $('#motionEditorModal').hidden = false;
    renderComposition(globalPlaybackFrame);
    renderClips();
  }
  function setMotionEditorFrame(frame) {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    motionEditorFrame = Math.max(0, Math.min(motionClipLastPosition(clip), Number(frame) || 0));
    globalPlaybackFrame = (Number(clip.start) || 0) + motionEditorFrame;
    motionTransformDraft = null;
    renderMotionEditor(clip);
    renderComposition(globalPlaybackFrame);
    renderClips();
  }
  function updateMotionTransformDraftFromControls() {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    motionTransformDraft = {
      clipId: clip.id,
      frame: motionEditorFrame,
      value: normalizedTransform({
        x: Number($('#motionX').value),
        y: Number($('#motionY').value),
        scale: Number($('#motionScale').value) / 100,
        rotation: Number($('#motionRotation').value),
      }),
    };
    const value = motionTransformDraft.value;
    $('#motionXValue').textContent = `${Math.round(value.x)} px`;
    $('#motionYValue').textContent = `${Math.round(value.y)} px`;
    $('#motionScaleValue').textContent = `${Math.round(value.scale * 100)}%`;
    $('#motionRotationValue').textContent = `${Math.round(value.rotation)}°`;
    renderComposition(globalPlaybackFrame);
  }
  function saveMotionKeyframe(clip = activeClip()) {
    if (!clip || clip.type !== 'motion') return;
    pushHistory();
    if (!Array.isArray(clip.keyframes)) clip.keyframes = [];
    const value = motionTransformDraft?.clipId === clip.id && motionTransformDraft.frame === motionEditorFrame
      ? normalizedTransform(motionTransformDraft.value) : motionTransformAtFrame(clip, motionEditorFrame);
    const time = Math.max(0, motionEditorFrame / Math.max(1, fps));
    const existing = motionKeyframeAtFrame(clip, motionEditorFrame);
    if (existing) Object.assign(existing, { frame: motionEditorFrame, time, ...value });
    else clip.keyframes.push({ frame: motionEditorFrame, time, ...value });
    clip.keyframes.sort((a, b) => a.frame - b.frame);
    motionTransformDraft = null;
    renderMotionEditor(clip);
    renderComposition(globalPlaybackFrame);
    renderClips();
    persist();
    notify(`Keyframe guardado · ${formatTimelineSeconds(motionEditorFrame)}`);
  }
  function deleteMotionKeyframe() {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    const target = motionKeyframeAtFrame(clip, motionEditorFrame);
    if (!target) return;
    pushHistory();
    clip.keyframes = (clip.keyframes || []).filter((keyframe) => keyframe !== target);
    motionTransformDraft = null;
    renderMotionEditor(clip);
    renderComposition(globalPlaybackFrame);
    renderClips();
    persist();
    notify('Fotograma clave del movimiento eliminado');
  }
  function toggleMotionKeyframeAtPlayhead(clip = activeClip()) {
    if (!clip || clip.type !== 'motion') return false;
    const start = Math.max(0, Number(clip.start) || 0);
    const duration = motionClipDurationFrames(clip);
    const localFrame = globalPlaybackFrame - start;
    if (localFrame < 0 || localFrame >= duration) {
      notify('Coloca el cabezal sobre el clip de Movimiento para añadir un keyframe');
      return false;
    }
    motionEditorFrame = localFrame;
    const exists = Boolean(motionKeyframeAtFrame(clip, localFrame));
    if (exists) {
      deleteMotionKeyframe();
    } else {
      saveMotionKeyframe(clip);
    }
    return true;
  }
  function renderMotionKeyframeBar(clip = activeClip()) {
    if (!clip || clip.type !== 'motion') return;
    const start = Math.max(0, Number(clip.start) || 0);
    const duration = motionClipDurationFrames(clip);
    const rawLocal = globalPlaybackFrame - start;
    const clampedLocal = Math.max(0, Math.min(motionClipLastPosition(clip), rawLocal));
    const inRange = rawLocal >= 0 && rawLocal < duration;
    const value = motionTransformAtFrame(clip, clampedLocal);
    const keyframes = (clip.keyframes || []).slice().sort((a, b) => a.frame - b.frame);
    const hasHere = inRange && Boolean(motionKeyframeAtFrame(clip, rawLocal));
    $('#mkbClipName').textContent = `${clip.name} (${(clip.targets || []).length} capas)`;
    $('#mkbTimeLabel').textContent = `${formatTimelineSeconds(globalPlaybackFrame)} · f${(clampedLocal + 1).toFixed(2)}${inRange ? '' : ' (fuera)'}`;
    $('#mkbToggleBtn').textContent = hasHere ? '◆' : '◇';
    $('#mkbToggleBtn').classList.toggle('active', hasHere);
    $('#mkbPrevBtn').disabled = !keyframes.some((keyframe) => keyframe.frame < rawLocal);
    $('#mkbNextBtn').disabled = !keyframes.some((keyframe) => keyframe.frame > rawLocal);
    $('#mkbX').value = String(Math.round(value.x));
    $('#mkbY').value = String(Math.round(value.y));
    $('#mkbScale').value = String(Math.round(value.scale * 100));
    $('#mkbRot').value = String(Math.round(value.rotation));
    $('#mkbXVal').textContent = `${Math.round(value.x)}`;
    $('#mkbYVal').textContent = `${Math.round(value.y)}`;
    $('#mkbScaleVal').textContent = `${Math.round(value.scale * 100)}%`;
    $('#mkbRotVal').textContent = `${Math.round(value.rotation)}°`;
  }
  function updateMotionBarTransform(commitKeyframe = false) {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    const start = Math.max(0, Number(clip.start) || 0);
    const duration = motionClipDurationFrames(clip);
    let localFrame = globalPlaybackFrame - start;
    if (localFrame < 0 || localFrame >= duration) {
      localFrame = Math.max(0, Math.min(motionClipLastPosition(clip), localFrame));
      globalPlaybackFrame = start + localFrame;
    }
    motionEditorFrame = localFrame;
    const nextValue = normalizedTransform({
      x: Number($('#mkbX').value),
      y: Number($('#mkbY').value),
      scale: Number($('#mkbScale').value) / 100,
      rotation: Number($('#mkbRot').value),
    });
    motionTransformDraft = { clipId: clip.id, frame: localFrame, value: nextValue };
    $('#mkbXVal').textContent = `${Math.round(nextValue.x)}`;
    $('#mkbYVal').textContent = `${Math.round(nextValue.y)}`;
    $('#mkbScaleVal').textContent = `${Math.round(nextValue.scale * 100)}%`;
    $('#mkbRotVal').textContent = `${Math.round(nextValue.rotation)}°`;
    if (commitKeyframe) {
      saveMotionKeyframe(clip);
    } else {
      renderComposition(globalPlaybackFrame);
    }
  }
  function openSublayers() {
    if (!isEditableClip(activeClip())) return notify('Selecciona un clip de animación o referencia');
    if (isPlaying) stopPlayback();
    renderSublayers();
    $('#sublayersModal').hidden = false;
  }
  function openClips() {
    renderClips();
    $('#clipTypeMenu').hidden = true;
    $('#clipsModal').hidden = false;
  }
  function showClipTypeMenu() {
    openClips();
    $('#clipTypeMenu').hidden = false;
  }
  function openClipSettings(id) {
    const clip = clips.find((item) => item.id === id);
    if (!clip) return;
    editingClipSettingsId = clip.id;
    $('#clipSettingsTitle').textContent = `Ajustes · ${clip.name}`;
    $('#clipSettingsName').value = clip.name;
    $('#clipSettingsStart').value = ((Number(clip.start) || 0) / Math.max(1, fps)).toFixed(2).replace('.', ',');
    $('#clipSettingsDuration').value = (Math.max(0.001, Number(clip.duration) || 1) / Math.max(1, fps)).toFixed(2).replace('.', ',');
    $('#clipSettingsLayer').value = String(Math.max(1, (Number(clip.layer) || 0) + 1));
    $('#clipSettingsLayer').disabled = clip.type === 'background';
    $('#clipSettingsStart').disabled = clip.type === 'background';
    $('#clipSettingsOpacityWrap').hidden = clip.type !== 'reference';
    const referenceOpacity = Math.max(0.05, Math.min(1, Number(clip.opacity) || 0.26));
    $('#clipSettingsOpacity').value = String(Math.round(referenceOpacity * 100));
    $('#clipSettingsOpacityValue').textContent = `${Math.round(referenceOpacity * 100)}%`;
    const cameraControls = $('#clipCameraControls');
    cameraControls.hidden = clip.type !== 'camera';
    if (clip.type === 'camera') {
      const camera = normalizedCamera(clip.camera);
      $('#clipCameraWidth').value = String(Math.round(camera.width * 100));
      $('#clipCameraHeight').value = String(Math.round(camera.height * 100));
      $('#clipCameraX').value = String(Math.round(camera.x * 100));
      $('#clipCameraY').value = String(Math.round(camera.y * 100));
      syncCameraControlLabels();
    }
    $('#clipSettingsHint').textContent = clip.type === 'camera'
      ? 'La cámara solo se muestra durante su rango. Ajusta el área que quieres ver en pantalla.'
      : clip.type === 'motion'
      ? 'El movimiento conserva sus tiempos y keyframes en segundos aunque cambies los FPS.'
      : isEditableClip(clip) ? 'La duración del dibujo se ajusta a fotogramas completos; el inicio admite decimales.'
        : 'Los tiempos se editan en segundos. También puedes cambiar la pista desde aquí.';
    $('#clipSettingsModal').hidden = false;
  }
  function closeClipSettings() {
    $('#clipSettingsModal').hidden = true;
    editingClipSettingsId = '';
  }
  function saveClipSettings() {
    const clip = clips.find((item) => item.id === editingClipSettingsId);
    if (!clip) return closeClipSettings();
    const name = $('#clipSettingsName').value.trim();
    const startSeconds = parseSecondsInput($('#clipSettingsStart').value);
    const durationSeconds = parseSecondsInput($('#clipSettingsDuration').value);
    if (!name) return notify('Escribe un nombre para el clip');
    if (!Number.isFinite(startSeconds) || startSeconds < 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      return notify('Inicio y duración deben ser tiempos válidos en segundos');
    }
    const requestedStart = clip.type === 'background' ? 0 : startSeconds * fps;
    const nextStart = Math.max(0, Math.min(timelineFrameLimit() - 1, requestedStart));
    const requestedDuration = durationSeconds * fps;
    clip.name = name.slice(0, 48);
    clip.start = nextStart;
    clip.startSeconds = nextStart / Math.max(1, fps);
    if (clip.type === 'motion') {
      clip.startSeconds = nextStart / Math.max(1, fps);
      clip.duration = Math.max(0.001, Math.min(timelineFrameLimit() - nextStart, requestedDuration));
      clip.durationSeconds = clip.duration / Math.max(1, fps);
      clip.keyframes = (clip.keyframes || []).filter((keyframe) => motionKeyframeTime(keyframe) < clip.durationSeconds);
      motionTransformDraft = null;
    } else if (isEditableClip(clip)) {
      applyClipDuration(clip, Math.max(1, Math.min(timelineFrameLimit(), Math.round(requestedDuration))));
    } else if (clip.type === 'camera') {
      clip.duration = Math.max(1, Math.min(timelineFrameLimit() - nextStart, Math.round(requestedDuration)));
    } else {
      clip.duration = Math.max(0.001, Math.min(timelineFrameLimit() - nextStart, requestedDuration));
    }
    syncClipTimeSeconds(clip);
    const requestedLayer = Number($('#clipSettingsLayer').value);
    if (clip.type !== 'background' && Number.isFinite(requestedLayer)) {
      clip.layer = Math.max(0, Math.min(32, Math.floor(requestedLayer) - 1));
    }
    if (clip.type === 'reference') clip.opacity = Math.max(0.05, Math.min(1, Number($('#clipSettingsOpacity').value) / 100));
    if (clip.type === 'camera') {
      clip.camera = normalizedCamera({
        width: Number($('#clipCameraWidth').value) / 100,
        height: Number($('#clipCameraHeight').value) / 100,
        x: Number($('#clipCameraX').value) / 100,
        y: Number($('#clipCameraY').value) / 100,
      });
    }
    const maxPlayhead = timelineLength();
    globalPlaybackFrame = Math.max(0, Math.min(maxPlayhead, globalPlaybackFrame));
    closeClipSettings();
    renderClips();
    if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
    else drawMain();
    persist();
    notify(`${clip.name}: ajustes guardados`);
  }
  $('#closeClipSettings').addEventListener('click', closeClipSettings);
  $('#cancelClipSettings').addEventListener('click', closeClipSettings);
  $('#clipSettingsModal').addEventListener('click', (event) => {
    if (event.target.id === 'clipSettingsModal') closeClipSettings();
  });
  $('#saveClipSettings').addEventListener('click', saveClipSettings);
  $('#clipSettingsOpacity').addEventListener('input', (event) => {
    $('#clipSettingsOpacityValue').textContent = `${event.target.value}%`;
  });
  function syncCameraControlLabels() {
    $('#clipCameraWidthValue').textContent = `${$('#clipCameraWidth').value}%`;
    $('#clipCameraHeightValue').textContent = `${$('#clipCameraHeight').value}%`;
    $('#clipCameraXValue').textContent = `${$('#clipCameraX').value}%`;
    $('#clipCameraYValue').textContent = `${$('#clipCameraY').value}%`;
  }
  ['#clipCameraWidth', '#clipCameraHeight', '#clipCameraX', '#clipCameraY'].forEach((selector) => {
    $(selector).addEventListener('input', syncCameraControlLabels);
  });

  async function removeClip(id) {
    if (clips.length <= 1) return notify('Debe quedar al menos un clip');
    const removed = clips.find((clip) => clip.id === id);
    if (!removed) return;
    clips = clips.filter((clip) => clip.id !== id);
    audioElements.get(id)?.pause();
    audioElements.delete(id);
    videoElements.get(id)?.pause();
    videoElements.get(id)?.remove();
    videoElements.delete(id);
    if (activeClipId === id) {
      activeClipId = '';
      const next = clips.find((clip) => clip.type === 'animation') || clips[0];
      await selectClip(next.id);
    } else {
      renderClips();
      if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
      else drawMain();
    }
    persist();
    notify(`Se eliminó ${removed.name}`);
  }
  function applyClipDuration(clip, duration) {
    const subframeTimed = ['motion', 'audio', 'video'].includes(clip?.type);
    const requestedLength = Number(duration);
    const nextLength = subframeTimed
      ? Math.max(0.001, Math.min(clipFrameBudget(clip), Number.isFinite(requestedLength) ? requestedLength : 1))
      : Math.max(1, Math.min(clipFrameBudget(clip), Math.round(Number.isFinite(requestedLength) ? requestedLength : 1)));
    if (isEditableClip(clip)) {
      getClipSublayers(clip).forEach((layer) => {
        const layerFrames = getSublayerFrames(clip, layer);
        const durations = getSublayerDurations(clip, layer);
        let remaining = nextLength;
        let keepCount = 0;
        const keptDurations = [];
        while (keepCount < layerFrames.length && remaining > 0) {
          const exposure = Math.min(durations[keepCount] || 1, remaining);
          keptDurations.push(exposure);
          remaining -= exposure;
          keepCount++;
        }
        if (!keepCount) {
          keepCount = 1;
          keptDurations.push(1);
          setSublayerFrames(clip, layer, [frameData(blankFrame())]);
        } else if (keepCount < layerFrames.length) {
          setSublayerFrames(clip, layer, layerFrames.slice(0, keepCount));
        }
        setSublayerDurations(clip, layer, keptDurations);
        layer.keyframes = (layer.keyframes || []).filter((keyframe) => keyframe.frame < keepCount);
        layer.texts = (layer.texts || []).filter((entry) => Number(entry.frame) < keepCount);
      });
      if (clip.id === activeClipId && timelineMode === 'frames') {
        const layer = activeSublayer(clip);
        frames.length = Math.max(1, getSublayerFrames(clip, layer).length);
        frameTextBases.length = frames.length;
        current = Math.min(current, frames.length - 1);
        syncFramePlaybackPosition();
        drawMain();
        syncFrameData();
      }
    } else if (clip.type === 'motion') {
      clip.keyframes = (clip.keyframes || []).filter((keyframe) => keyframe.frame < nextLength);
      clip.durationSeconds = nextLength / Math.max(1, fps);
      motionTransformDraft = null;
    }
    clip.duration = nextLength;
    syncClipTimeSeconds(clip);
    renderClips();
    if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
    persist();
  }

  function singleFrameExposureChange(index, nextExposure) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return null;
    const durations = getSublayerDurations(clip, layer);
    if (index < 0 || index >= durations.length) return null;
    const current = durations[index] || 1;
    const untouchedDuration = durations.reduce((sum, duration, i) => sum + (i === index ? 0 : duration), 0);
    const maxExposure = Math.max(1, Math.min(120, clipFrameBudget(clip) - untouchedDuration));
    const applied = Math.max(1, Math.min(maxExposure, Math.round(nextExposure)));
    return { clip, layer, durations, current, applied };
  }

  function applySingleFrameExposure(index, nextExposure, recordHistory = true) {
    const change = singleFrameExposureChange(index, nextExposure);
    if (!change) return 1;
    if (change.applied === change.current) return change.applied;
    if (recordHistory) pushHistory();
    change.durations[index] = change.applied;
    setSublayerDurations(change.clip, change.layer, change.durations);
    change.clip.duration = clipTimelineDuration(change.clip);
    syncClipTimeSeconds(change.clip);
    syncFramePlaybackPosition();
    drawMain();
    syncFrameData();
    renderClips();
    persist();
    return change.applied;
  }

  function applyInlineStretchExposure(nextExposure, finish = false) {
    const index = activeStretchBarFrame;
    if (index === null) return;
    const change = singleFrameExposureChange(index, nextExposure);
    if (!change) return;
    const historyKey = `${change.clip.id}:${change.layer.id}:${index}`;
    if (change.applied !== change.current && inlineStretchHistoryKey !== historyKey) {
      pushHistory();
      inlineStretchHistoryKey = historyKey;
    }
    applySingleFrameExposure(index, change.applied, false);
    if (finish) inlineStretchHistoryKey = '';
  }

  function renderInlineStretchBar() {
    const bar = $('#inlineStretchBar');
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!bar || !layer || activeStretchBarFrame === null) return;
    const idx = Math.max(0, Math.min(frames.length - 1, activeStretchBarFrame));
    const exposure = getSublayerDurations(clip, layer)[idx] || 1;
    $('#inlineStretchLabel').textContent = `Fotograma ${idx + 1} · ${exposure}f (${formatTimelineSeconds(exposure)})`;
    $('#inlineStretchRange').value = String(exposure);
  }

  function freeTrackSpanFrames(clip, layer) {
    const keyframeMax = (layer?.keyframes || []).reduce((max, keyframe) => Math.max(max, Number(keyframe.frame) || 0), 0);
    return Math.max(1,
      Math.ceil(Math.max(clipTimelineDuration(clip), Number(clip?.duration) || 0)),
      Math.ceil(keyframeMax) + 1,
      layer ? sublayerTimelineDuration(clip, layer) : 1);
  }
  function freeTimeFromClientX(clientX, unit) {
    const viewport = $('#framesViewport');
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left + viewport.scrollLeft - timelinePad();
    return Math.max(0, x / unit);
  }
  function refreshFreeSeekView() {
    setPlayheadPosition(framePlaybackCursor, 'frames');
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (layerIsFreeLayer(layer)) {
      $('#frameStatus').textContent = `${layer.name} · ${(framePlaybackCursor / fps).toFixed(2)}s · Modo Libre`;
    }
  }
  function seekFreeTime(t, { rebuild = true } = {}) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layerIsFreeLayer(layer)) return;
    const span = freeTrackSpanFrames(clip, layer);
    framePlaybackCursor = Math.max(0, Math.min(span, Number(t) || 0));
    current = sublayerFrameIndexAtTime(clip, layer, framePlaybackCursor);
    layer.current = current;
    clip.current = current;
    freeSelectedFrame = null;
    drawMain();
    if (rebuild) syncFrameData();
    else refreshFreeSeekView();
  }
  function attachFreeTrackHandlers(track, unit, spanFrames) {
    track.addEventListener('pointerdown', (event) => {
      if (isPlaying) stopPlayback();
      const diamond = event.target.closest('.free-diamond');
      const time = freeTimeFromClientX(event.clientX, unit);
      if (diamond) {
        const frame = Number(diamond.dataset.kfFrame);
        freeSelectedFrame = frame;
        freeKfDrag = { frame, startX: event.clientX, moved: false, history: false, diamond };
        diamond.classList.add('selected');
        syncFreeKeyframeBar();
        try { track.setPointerCapture?.(event.pointerId); } catch { /* sin puntero activo (jsdom) */ }
        return;
      }
      freeKfDrag = { scrub: true, startX: event.clientX };
      seekFreeTime(time, { rebuild: false });
      try { track.setPointerCapture?.(event.pointerId); } catch { /* sin puntero activo (jsdom) */ }
    });
    track.addEventListener('pointermove', (event) => {
      if (!freeKfDrag) return;
      const time = freeTimeFromClientX(event.clientX, unit);
      if (freeKfDrag.scrub) {
        seekFreeTime(time, { rebuild: false });
        return;
      }
      const dx = event.clientX - freeKfDrag.startX;
      if (!freeKfDrag.moved && Math.abs(dx) < 3) return;
      if (!freeKfDrag.history) {
        pushHistory();
        freeKfDrag.history = true;
      }
      freeKfDrag.moved = true;
      const clip = activeClip();
      const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
      const keyframe = layer ? keyframeAtFrame(layer, freeKfDrag.frame) : null;
      if (!layer || !keyframe) return;
      const nextFrame = Math.round(Math.max(0, Math.min(spanFrames, time)) * 1000) / 1000;
      keyframe.frame = nextFrame;
      freeKfDrag.frame = nextFrame;
      freeSelectedFrame = nextFrame;
      layer.keyframes.sort((a, b) => a.frame - b.frame);
      keyframeDraft = null;
      keyframeDraftKey = '';
      if (freeKfDrag.diamond) freeKfDrag.diamond.style.left = `${nextFrame * unit}px`;
      drawMain();
      syncFreeKeyframeBar();
    });
    const finish = () => {
      if (!freeKfDrag) return;
      const drag = freeKfDrag;
      freeKfDrag = null;
      if (drag.moved) {
        persist();
        syncFrameData();
        notify('Clave reubicada en el tiempo');
      } else if (drag.scrub) {
        syncFrameData();
        persist();
      }
    };
    track.addEventListener('pointerup', finish);
    track.addEventListener('pointercancel', finish);
    track.addEventListener('dblclick', (event) => {
      if (event.target.closest('.free-diamond')) return;
      seekFreeTime(freeTimeFromClientX(event.clientX, unit), { rebuild: false });
      saveCurrentKeyframe();
    });
  }
  function buildFreeTrack(clip, layer, unit, spanFrames) {
    const track = document.createElement('div');
    track.className = 'free-track';
    track.style.width = `${spanFrames * unit}px`;
    const line = document.createElement('div');
    line.className = 'free-track-line';
    track.appendChild(line);
    (layer.keyframes || []).forEach((keyframe) => {
      const frame = Number(keyframe.frame) || 0;
      const diamond = document.createElement('button');
      diamond.type = 'button';
      diamond.className = 'free-diamond';
      if (freeSelectedFrame !== null && Math.abs(freeSelectedFrame - frame) <= 0.001) diamond.classList.add('selected');
      diamond.style.left = `${frame * unit}px`;
      diamond.dataset.kfFrame = String(frame);
      diamond.title = `Clave · ${(frame / fps).toFixed(2)}s${keyframe.ease && keyframe.ease !== 'linear' ? ` · ${keyframe.ease}` : ''}`;
      diamond.setAttribute('aria-label', diamond.title);
      track.appendChild(diamond);
    });
    attachFreeTrackHandlers(track, unit, spanFrames);
    return track;
  }
  function syncFrameData() {
    framesRow.replaceChildren();
    framesRow.classList.remove('free-row');
    if (timelineMode !== 'clips') {
      ruler.replaceChildren();
      ruler.style.position = '';
      ruler.style.backgroundImage = '';
      ruler.style.backgroundSize = '';
    }
    const clip = activeClip();
    const timelineLayer = isEditableClip(clip) ? activeSublayer(clip) : null;
    const freeActive = timelineMode === 'frames' && layerIsFreeLayer(timelineLayer);
    const durations = timelineLayer ? getSublayerDurations(clip, timelineLayer) : frames.map(() => 1);
    const totalTimelineFrames = Math.min(timelineFrameLimit(), Math.max(1, durations.reduce((sum, value) => sum + value, 0)));
    if (timelineMode !== 'clips') {
      for (let frame = 0; frame < totalTimelineFrames; frame++) {
        const tick = document.createElement('div');
        tick.className = 'ruler-tick';
        tick.textContent = String(frame + 1).padStart(2, '0');
        ruler.appendChild(tick);
      }
    }
    const unit = timelineUnit();
    let freeSpanFrames = totalTimelineFrames;
    if (freeActive) {
      freeSpanFrames = freeTrackSpanFrames(clip, timelineLayer);
      framesRow.classList.add('free-row');
      framesRow.appendChild(buildFreeTrack(clip, timelineLayer, unit, freeSpanFrames));
    } else {
    frames.forEach((frame, index) => {
      const exposure = durations[index] || 1;
      const hasKeyframe = Boolean(timelineLayer?.keyframes?.some((keyframe) => keyframe.frame === index));
      const isStretchSelected = selectedStretchFrames.has(index);
      const isStretchActive = activeStretchBarFrame === index;
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `frame-cell${index === current ? ' selected' : ''}${hasKeyframe ? ' keyframe' : ''}${isStretchSelected ? ' stretch-selected' : ''}${isStretchActive ? ' stretch-active' : ''}`;
      cell.dataset.frameIndex = String(index);
      cell.style.width = `${Math.max(49, exposure * unit - 3)}px`;
      cell.setAttribute('aria-label', `Fotograma ${index + 1}, exposición ${exposure} ${exposure === 1 ? 'fotograma' : 'fotogramas'}${hasKeyframe ? ', con fotograma clave' : ''}`);
      cell.title = `Fotograma ${index + 1} · exposición ${exposure}f · doble clic para estirar`;
      const thumb = document.createElement('canvas');
      thumb.width = 160;
      thumb.height = 90;
      thumb.getContext('2d').drawImage(frame, 0, 0, 160, 90);
      cell.appendChild(thumb);
      if (exposure > 1) {
        const expPill = document.createElement('span');
        expPill.className = 'frame-exposure-pill';
        expPill.textContent = `${exposure}f`;
        cell.appendChild(expPill);
      }
      const number = document.createElement('span');
      number.className = 'frame-number';
      number.textContent = String(index + 1).padStart(2, '0');
      cell.appendChild(number);
      if (isStretchActive) {
        const grip = document.createElement('span');
        grip.className = 'frame-stretch-grip';
        grip.textContent = '↔';
        grip.title = 'Arrastra horizontalmente para estirar o encoger';
        grip.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          grip.classList.add('dragging');
          grip.setPointerCapture?.(event.pointerId);
          stretchGripDragState = {
            index,
            startX: event.clientX,
            startExposure: exposure,
            lastApplied: exposure,
            historyRecorded: false,
            pointerId: event.pointerId,
          };
        });
        cell.appendChild(grip);
      }
      let frameHoldTimer = null;
      let frameHoldTriggered = false;
      cell.addEventListener('pointerdown', (event) => {
        if (event.target.closest('.frame-stretch-grip')) return;
        clearTimeout(frameHoldTimer);
        frameHoldTriggered = false;
        if (event.pointerType === 'mouse') return;
        frameHoldTimer = setTimeout(() => {
          frameHoldTriggered = true;
          selectFrame(index, { toggle: true });
        }, 460);
      });
      cell.addEventListener('pointerup', () => clearTimeout(frameHoldTimer));
      cell.addEventListener('pointerleave', () => clearTimeout(frameHoldTimer));
      cell.addEventListener('pointercancel', () => {
        clearTimeout(frameHoldTimer);
        frameHoldTriggered = false;
      });
      cell.addEventListener('click', (event) => {
        if (event.target.closest('.frame-stretch-grip')) return;
        if (frameHoldTriggered) { frameHoldTriggered = false; return; }
        if (lastGripDragEnd && Date.now() - lastGripDragEnd < 450) { lastGripDragEnd = 0; return; }
        const now = Date.now();
        const isDouble = lastFrameTap.index === index && (now - lastFrameTap.time) < 380;
        lastFrameTap = { index, time: now };
        if (isDouble && !event.shiftKey) {
          activeStretchBarFrame = activeStretchBarFrame === index ? null : index;
          selectFrame(index);
          if (activeStretchBarFrame === index) notify('Arrastra la barra ↔ del fotograma o usa el deslizador para estirarlo');
          return;
        }
        if (activeStretchBarFrame !== null && activeStretchBarFrame !== index) activeStretchBarFrame = null;
        selectFrame(index, { range: event.shiftKey });
      });
      framesRow.appendChild(cell);
    });
    }
    const editableLayer = timelineMode === 'frames' && isEditableClip(clip) ? activeSublayer(clip) : null;
    const currentExposure = editableLayer ? (durations[current] || 1) : 1;
    $('#frameStatus').textContent = timelineMode === 'clips'
      ? `${formatTimelineSeconds(globalPlaybackFrame)} / ${formatTimelineSeconds(timelineEndFrame())} · ${clips.length} clips`
      : freeActive
        ? `${editableLayer ? `${editableLayer.name} · ` : ''}${(framesPlayheadCursor() / fps).toFixed(2)}s · Modo Libre`
        : `${editableLayer ? `${editableLayer.name} · ` : ''}Fotograma ${current + 1} de ${frames.length} · ${currentExposure}f`;
    if (timelineMode !== 'clips') {
      ruler.style.width = `${Math.max($('#framesViewport').clientWidth - timelinePad(), totalTimelineFrames * unit)}px`;
    }
    framesRow.style.width = `${Math.max($('#framesViewport').clientWidth - timelinePad(), (freeActive ? freeSpanFrames : totalTimelineFrames) * unit)}px`;
    $('#timeline').classList.toggle('free-mode', freeActive);
    $('#frameCountMetric').textContent = String(frames.length).padStart(2, '0');
    const clipDurationFrames = timelineMode === 'frames' ? Math.max(clipTimelineDuration(clip), Number(clip?.duration) || 0) : timelineLength();
    $('#durationLabel').textContent = formatTimelineSeconds(clipDurationFrames);
    const cursor = timelineMode === 'clips' ? globalPlaybackFrame : framesPlayheadCursor();
    setPlayheadPosition(cursor, timelineMode);
    if (timelineMode === 'clips') updateTimelineTimeInput(cursor);
    $('#playBtn').classList.toggle('playing', isPlaying);
    $('#playBtn').innerHTML = isPlaying
      ? '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zm7 0h4v14h-4z"/></svg><span>Pausar</span>'
      : '<svg viewBox="0 0 24 24"><path d="m8 5 12 7-12 7z"/></svg><span>Reproducir</span>';
    if (editableLayer) {
      setSublayerFrames(clip, editableLayer, serializeFrames());
      editableLayer.current = current;
      clip.current = current;
      clip.duration = Math.max(Number(clip.duration) || 0, clipTimelineDuration(clip));
      syncClipTimeSeconds(clip);
      renderClips();
      if (!$('#sublayersModal').hidden) renderKeyframeEditor();
    }
    updateFrameEditorControls();
    syncFrameSelectionUI();
  }

  function selectFrame(index, options = {}) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    current = Math.max(0, Math.min(frames.length - 1, index));
    const hasSelection = selectedStretchFrames.size > 0;
    if (options.toggle) {
      if (!hasSelection) selectedStretchFrames = new Set([current]);
      else if (selectedStretchFrames.has(current) && selectedStretchFrames.size > 1) selectedStretchFrames.delete(current);
      else selectedStretchFrames.add(current);
      lastFrameAnchor = current;
    } else if (options.range) {
      const anchor = hasSelection ? Math.max(0, Math.min(frames.length - 1, lastFrameAnchor)) : current;
      const from = Math.min(anchor, current);
      const to = Math.max(anchor, current);
      const range = new Set();
      for (let frame = from; frame <= to; frame += 1) range.add(frame);
      selectedStretchFrames = range;
    } else {
      selectedStretchFrames = new Set([current]);
      lastFrameAnchor = current;
    }
    if (layer) layer.current = current;
    syncFramePlaybackPosition();
    keyframeDraft = null;
    keyframeDraftKey = '';
    freeSelectedFrame = null;
    drawMain();
    syncFrameData();
    renderKeyframeEditor();
    persist();
  }
  function frameSelectionIndexes() {
    const valid = [...selectedStretchFrames]
      .filter((index) => Number.isInteger(index) && index >= 0 && index < frames.length)
      .sort((a, b) => a - b);
    return valid.length ? valid : [Math.max(0, Math.min(current, Math.max(0, frames.length - 1)))];
  }
  function editableTimelineLayer() {
    const clip = activeClip();
    return timelineMode === 'frames' && isEditableClip(clip) ? activeSublayer(clip) : null;
  }
  // Alpha Lock: protege la transparencia de la capa activa (la 0.7 lo
  // aplica de verdad en pincel, formas, relleno y borrador).
  function activeAlphaLock() {
    return Boolean(editableTimelineLayer()?.alphaLock);
  }
  let alphaMaskCanvas = null;
  function maskedByFrameAlpha(source, base) {
    if (!alphaMaskCanvas) alphaMaskCanvas = makeCanvas();
    const maskContext = alphaMaskCanvas.getContext('2d');
    maskContext.clearRect(0, 0, W, H);
    maskContext.globalCompositeOperation = 'source-over';
    maskContext.globalAlpha = 1;
    maskContext.drawImage(source, 0, 0);
    maskContext.globalCompositeOperation = 'destination-in';
    maskContext.drawImage(base, 0, 0);
    maskContext.globalCompositeOperation = 'source-over';
    return alphaMaskCanvas;
  }

  // ---- Texto editable -----------------------------------------------------
  // Cada fotograma con textos guarda una base de píxeles sin ellos
  // (frameTextBases) y los textos viven como objetos en layer.texts; la
  // visualización se recomponiendo base + textos. Los proyectos antiguos
  // (solo cadenas) siguen funcionando igual.
  let frameTextBases = [];
  let textDraft = null;
  let importedFonts = [];
  const SYSTEM_FONTS = ['sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'Arial', 'Georgia', 'Courier New', 'Verdana', 'Trebuchet MS'];
  function activeLayerTexts(layer = editableTimelineLayer()) {
    if (!layer) return [];
    if (!Array.isArray(layer.texts)) layer.texts = [];
    return layer.texts;
  }
  function textsForFrame(index, layer = editableTimelineLayer()) {
    return activeLayerTexts(layer).filter((entry) => Number(entry.frame) === index);
  }
  function frameHasEditableTexts(index) {
    return textsForFrame(index).length > 0;
  }
  function ensureFrameTextBase(index) {
    if (frameTextBases[index]) return frameTextBases[index];
    const base = makeCanvas();
    base.getContext('2d').drawImage(frames[index] || blankFrame(), 0, 0);
    frameTextBases[index] = base;
    return base;
  }
  function drawTextOn(context, entry) {
    context.save();
    context.fillStyle = /^#[0-9a-f]{6}$/i.test(entry.color || '') ? entry.color : '#1b1c22';
    const weight = entry.bold ? 'bold ' : '';
    const style = entry.italic ? 'italic ' : '';
    const family = entry.font || 'sans-serif';
    context.font = `${style}${weight}${Math.max(8, Number(entry.size) || 32)}px ${family}`;
    context.textBaseline = 'top';
    context.fillText(String(entry.text ?? ''), Number(entry.x) || 0, Number(entry.y) || 0);
    context.restore();
  }
  function redrawFrameDisplay(index) {
    const base = frameTextBases[index];
    const display = frames[index];
    if (!base || !display) return;
    const context = display.getContext('2d');
    context.clearRect(0, 0, W, H);
    context.drawImage(base, 0, 0);
    textsForFrame(index).forEach((entry) => drawTextOn(context, entry));
    invalidateFrameCache(display);
  }
  function composeLayerTexts(layer) {
    const list = Array.isArray(layer?.texts) ? layer.texts : [];
    const seen = new Set();
    list.forEach((entry) => {
      const index = Number(entry.frame);
      if (!Number.isInteger(index) || index < 0 || index >= frames.length || seen.has(index)) return;
      seen.add(index);
      if (!frameTextBases[index]) ensureFrameTextBase(index);
      redrawFrameDisplay(index);
    });
  }
  function frameEntryData(canvas, index) {
    const texts = textsForFrame(index);
    if (!texts.length) {
      frameTextBases[index] = null;
      return frameData(canvas);
    }
    const base = frameTextBases[index] || canvas;
    return { image: frameData(base) };
  }
  function serializeFrames() {
    return frames.map((canvas, index) => frameEntryData(canvas, index));
  }
  async function restoreFrameList(entries) {
    const list = Array.isArray(entries) && entries.length ? entries : [null];
    const restored = [];
    const bases = [];
    for (const entry of list) {
      if (entry && typeof entry === 'object' && typeof entry.image === 'string') {
        const base = await restoreData(entry.image);
        bases.push(base);
        const display = makeCanvas();
        display.getContext('2d').drawImage(base, 0, 0);
        restored.push(display);
      } else {
        bases.push(null);
        restored.push(await restoreData(entry));
      }
    }
    frameTextBases = bases;
    return restored;
  }
  function previewTextFrame() {
    const index = current;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(strokeBase, 0, 0);
    textsForFrame(index).forEach((entry) => drawTextOn(ctx, entry));
  }
  function syncFrameSelectionUI() {
    const bar = $('#frameSelectionBar');
    if (!bar) return;
    const selected = frameSelectionIndexes();
    const multiple = selected.length > 1 && Boolean(editableTimelineLayer());
    bar.hidden = !multiple;
    const count = $('#frameSelectionCount');
    if (count) count.textContent = String(selected.length);
    const clipboardReady = Boolean(frameClipboard?.frames?.length);
    [$('#framePasteBtn'), $('#framePasteMenuBtn')].forEach((button) => { if (button) button.disabled = !clipboardReady; });
    const reachedLimit = frames.length >= MAX_DRAWING_FRAMES;
    [$('#frameDuplicateSelectionBtn'), $('#frameDuplicateMenuBtn')].forEach((button) => { if (button) button.disabled = reachedLimit; });
    const cannotDeleteAll = selected.length >= frames.length;
    [$('#frameDeleteSelectionBtn'), $('#frameDeleteMenuBtn')].forEach((button) => { if (button) button.disabled = cannotDeleteAll; });
    const menu = $('#frameActionsMenu');
    if (menu && !menu.hidden) {
      $('#frameSelectAllBtn').disabled = !editableTimelineLayer();
      $('#frameCopyMenuBtn').disabled = !editableTimelineLayer();
      $('#frameCutMenuBtn').disabled = !editableTimelineLayer() || cannotDeleteAll;
    }
  }
  function setFrameActionsMenu(open) {
    const menu = $('#frameActionsMenu');
    const button = $('#frameActionsBtn');
    if (!menu || !button) return;
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(Boolean(open)));
    if (!open) return;
    // El menú se muestra fuera del carrusel de controles para no quedar recortado.
    const rect = button.getBoundingClientRect();
    const width = menu.offsetWidth || 232;
    const height = menu.offsetHeight || 250;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width));
    const below = rect.bottom + 7;
    const top = below + height > window.innerHeight - 8
      ? Math.max(8, rect.top - height - 7) : below;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    syncFrameSelectionUI();
  }
  function scaleCanvasToProject(source) {
    if (!source) return blankFrame();
    if (!source.width || !source.height) return makeCanvas();
    const target = makeCanvas();
    const scale = Math.min(W / source.width, H / source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    target.getContext('2d').drawImage(source, Math.round((W - width) / 2), Math.round((H - height) / 2), width, height);
    return target;
  }
  function keyframeTransformAt(layer, index) {
    const keyframe = (layer?.keyframes || []).find((entry) => entry.frame === index);
    return keyframe ? normalizedTransform(keyframe) : null;
  }
  function insertFramesAt(position, items) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    const durations = layer ? getSublayerDurations(clip, layer) : frames.map(() => 1);
    const start = Math.max(0, Math.min(frames.length, position));
    items.forEach((item, offset) => {
      frames.splice(start + offset, 0, item.canvas);
      frameTextBases.splice(start + offset, 0, null);
      durations.splice(start + offset, 0, Math.max(1, Math.round(Number(item.exposure) || 1)));
    });
    if (layer) {
      const shift = items.length;
      const movedTexts = activeLayerTexts(layer)
        .map((entry) => ({ ...entry, frame: entry.frame >= start ? entry.frame + shift : entry.frame }));
      items.forEach((item, offset) => {
        (Array.isArray(item.texts) ? item.texts : []).forEach((entry) => {
          movedTexts.push({ ...entry, id: createId(), frame: start + offset });
        });
      });
      layer.texts = movedTexts.sort((a, b) => a.frame - b.frame);
      const moved = (layer.keyframes || []).map((keyframe) => ({
        ...keyframe,
        frame: keyframe.frame >= start ? keyframe.frame + shift : keyframe.frame,
      }));
      items.forEach((item, offset) => {
        if (item.transform) moved.push({ frame: start + offset, ...item.transform });
      });
      layer.keyframes = moved.sort((a, b) => a.frame - b.frame);
      setSublayerFrames(clip, layer, serializeFrames());
      setSublayerDurations(clip, layer, durations);
      clip.duration = Math.max(Number(clip.duration) || 0, clipTimelineDuration(clip));
      syncClipTimeSeconds(clip);
    }
    return { first: start, last: start + items.length - 1 };
  }
  function pushFrameClipboard(indexes) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return 0;
    const durations = getSublayerDurations(clip, layer);
    const items = indexes
      .filter((index) => index >= 0 && index < frames.length)
      .map((index) => ({
        canvas: cloneSingleCanvas(frames[index]),
        exposure: Math.max(1, Math.round(durations[index] || 1)),
        transform: keyframeTransformAt(layer, index),
        texts: textsForFrame(index, layer).map((entry) => ({ ...entry })),
      }));
    if (!items.length) return 0;
    frameClipboard = { frames: items, fps, width: W, height: H, copiedAt: Date.now() };
    syncFrameSelectionUI();
    return items.length;
  }
  function copySelectedFrames() {
    if (!editableTimelineLayer()) return notify('Abre primero un clip de animación o referencia');
    const count = pushFrameClipboard(frameSelectionIndexes());
    if (!count) return notify('No hay fotogramas para copiar');
    notify(`${count} fotograma${count === 1 ? '' : 's'} copiado${count === 1 ? '' : 's'}`);
    return count;
  }
  function cutSelectedFrames() {
    if (!editableTimelineLayer()) return notify('Abre primero un clip de animación o referencia');
    const selected = frameSelectionIndexes();
    if (selected.length >= frames.length) return notify('Debe quedar al menos un fotograma');
    const count = pushFrameClipboard(selected);
    if (!count) return notify('No hay fotogramas para cortar');
    deleteSelectedFrames({ silent: true });
    notify(`${count} fotograma${count === 1 ? '' : 's'} cortado${count === 1 ? '' : 's'}`);
    return count;
  }
  function pasteFrames() {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return notify('Abre primero un clip de animación o referencia');
    if (!frameClipboard?.frames?.length) return notify('Copia o corta fotogramas primero');
    const durations = getSublayerDurations(clip, layer);
    let remainingBudget = clipFrameBudget(clip) - durations.reduce((sum, value) => sum + value, 0);
    let remainingSlots = MAX_DRAWING_FRAMES - frames.length;
    const accepted = [];
    for (const entry of frameClipboard.frames) {
      if (remainingSlots < 1 || remainingBudget < 1) break;
      const exposure = Math.max(1, Math.min(120, Math.round(Number(entry.exposure) || 1), Math.floor(remainingBudget)));
      if (exposure < 1) break;
      remainingBudget -= exposure;
      remainingSlots -= 1;
      accepted.push({ entry, exposure });
    }
    if (!accepted.length) return notify('El clip ya alcanzó su límite de fotogramas');
    const items = accepted.map(({ entry, exposure }) => ({
      canvas: scaleCanvasToProject(entry.canvas),
      exposure,
      transform: entry.transform,
      texts: Array.isArray(entry.texts) ? entry.texts.map((textEntry) => ({ ...textEntry })) : [],
    }));
    pushHistory(true);
    const result = insertFramesAt(current + 1, items);
    current = result.first;
    selectedStretchFrames = new Set(items.map((_, offset) => result.first + offset));
    lastFrameAnchor = result.first;
    activeStretchBarFrame = null;
    keyframeDraft = null;
    keyframeDraftKey = '';
    syncFramePlaybackPosition();
    drawMain();
    syncFrameData();
    renderClips();
    persist();
    notify(items.length < accepted.length || items.length < frameClipboard.frames.length
      ? `${items.length} fotograma${items.length === 1 ? '' : 's'} pegado${items.length === 1 ? '' : 's'}; el resto no cabía en el clip`
      : `${items.length} fotograma${items.length === 1 ? '' : 's'} pegado${items.length === 1 ? '' : 's'}`);
    return items.length;
  }
  function duplicateSelectedFrames() {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return notify('Abre primero un clip de animación o referencia');
    const selected = frameSelectionIndexes();
    const durations = getSublayerDurations(clip, layer);
    let remainingBudget = clipFrameBudget(clip) - durations.reduce((sum, value) => sum + value, 0);
    let remainingSlots = MAX_DRAWING_FRAMES - frames.length;
    const items = [];
    for (const index of selected) {
      if (remainingSlots < 1 || remainingBudget < 1) break;
      const exposure = Math.max(1, Math.min(120, Math.round(durations[index] || 1), Math.floor(remainingBudget)));
      if (exposure < 1) break;
      remainingBudget -= exposure;
      remainingSlots -= 1;
      items.push({
        canvas: cloneSingleCanvas(frames[index]),
        exposure,
        transform: keyframeTransformAt(layer, index),
        texts: textsForFrame(index, layer).map((entry) => ({ ...entry })),
      });
    }
    if (!items.length) return notify('El clip ya alcanzó su límite de fotogramas');
    pushHistory(true);
    const result = insertFramesAt(Math.min(selected[selected.length - 1] + 1, frames.length), items);
    current = result.first;
    selectedStretchFrames = new Set(items.map((_, offset) => result.first + offset));
    lastFrameAnchor = result.first;
    activeStretchBarFrame = null;
    keyframeDraft = null;
    keyframeDraftKey = '';
    syncFramePlaybackPosition();
    drawMain();
    syncFrameData();
    renderClips();
    persist();
    notify(`${items.length} fotograma${items.length === 1 ? '' : 's'} duplicado${items.length === 1 ? '' : 's'}`);
    return items.length;
  }
  function deleteSelectedFrames(options = {}) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    const selected = frameSelectionIndexes();
    if (selected.length >= frames.length) return notify('Debe quedar al menos un fotograma');
    const durations = layer ? getSublayerDurations(clip, layer) : frames.map(() => 1);
    pushHistory(true);
    const removed = new Set(selected);
    [...selected].sort((a, b) => b - a).forEach((index) => {
      frames.splice(index, 1);
      frameTextBases.splice(index, 1);
      durations.splice(index, 1);
    });
    const nextIndex = Math.max(0, Math.min(selected[0], frames.length - 1));
    if (layer) {
      layer.texts = activeLayerTexts(layer)
        .filter((entry) => !removed.has(entry.frame))
        .map((entry) => ({
          ...entry,
          frame: entry.frame - selected.filter((index) => index < entry.frame).length,
        }));
      layer.keyframes = (layer.keyframes || [])
        .filter((keyframe) => !removed.has(keyframe.frame))
        .map((keyframe) => ({
          ...keyframe,
          frame: keyframe.frame - selected.filter((index) => index < keyframe.frame).length,
        }));
      setSublayerFrames(clip, layer, serializeFrames());
      setSublayerDurations(clip, layer, durations);
      clip.duration = Math.max(1, Math.min(Number(clip.duration) || 1, Math.max(1, clipTimelineDuration(clip))));
      syncClipTimeSeconds(clip);
    }
    current = nextIndex;
    selectedStretchFrames = new Set([current]);
    lastFrameAnchor = current;
    activeStretchBarFrame = null;
    keyframeDraft = null;
    keyframeDraftKey = '';
    syncFramePlaybackPosition();
    drawMain();
    syncFrameData();
    renderClips();
    persist();
    if (!options.silent) notify(`${selected.length} fotograma${selected.length === 1 ? '' : 's'} eliminado${selected.length === 1 ? '' : 's'}`);
    return selected.length;
  }
  function selectAllFrames() {
    if (!editableTimelineLayer()) return notify('Abre primero un clip de animación o referencia');
    selectedStretchFrames = new Set(frames.map((_, index) => index));
    lastFrameAnchor = 0;
    syncFrameData();
    notify(`${frames.length} fotograma${frames.length === 1 ? '' : 's'} seleccionado${frames.length === 1 ? '' : 's'}`);
  }
  function clearFrameSelection() {
    selectedStretchFrames = new Set([current]);
    lastFrameAnchor = current;
    syncFrameData();
  }
  function refreshStretchFrameSelectionLabel() {
    const selected = [...selectedStretchFrames].sort((a, b) => a - b);
    $('#stretchFrameSelectionLabel').textContent = selected.length > 1
      ? `Se aplicará a ${selected.length} fotogramas seleccionados.`
      : selected.length === 1 ? `Se aplicará al fotograma ${selected[0] + 1}.` : 'Se aplicará al fotograma actual.';
  }
  function openStretchFrameEditor() {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return notify('Abre primero un clip de animación o referencia');
    if (selectedStretchFrames.size > 1) {
      const exposure = getSublayerDurations(clip, layer)[current] || 1;
      $('#stretchFrameRange').value = String(exposure);
      $('#stretchFrameValue').textContent = `${exposure} ${exposure === 1 ? 'fotograma' : 'fotogramas'}`;
      refreshStretchFrameSelectionLabel();
      $('#stretchFrameModal').hidden = false;
      return;
    }
    activeStretchBarFrame = activeStretchBarFrame === current ? null : current;
    syncFrameData();
    if (activeStretchBarFrame !== null) notify('Arrastra ↔ en el fotograma o usa la barra para estirarlo');
  }
  function applyFrameExposureToSelection(allFrames = false) {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return;
    const nextExposure = Math.max(1, Math.min(120, Number($('#stretchFrameRange').value) || 1));
    const durations = getSublayerDurations(clip, layer);
    let indexes = allFrames ? durations.map((_, index) => index)
      : selectedStretchFrames.size ? [...selectedStretchFrames] : [current];
    indexes = indexes.filter((index) => index >= 0 && index < durations.length);
    if (!indexes.length) indexes = [current];
    const selectedIndexes = new Set(indexes);
    const untouchedDuration = durations.reduce((sum, duration, index) =>
      sum + (selectedIndexes.has(index) ? 0 : duration), 0);
    const maxExposure = Math.max(1, Math.floor((clipFrameBudget(clip) - untouchedDuration) / indexes.length));
    const appliedExposure = Math.min(nextExposure, maxExposure);
    pushHistory();
    indexes.forEach((index) => { durations[index] = appliedExposure; });
    setSublayerDurations(clip, layer, durations);
    clip.duration = clipTimelineDuration(clip);
    syncClipTimeSeconds(clip);
    syncFramePlaybackPosition();
    $('#stretchFrameModal').hidden = true;
    drawMain();
    syncFrameData();
    renderClips();
    persist();
    const targetLabel = allFrames ? 'todos los fotogramas' : `${indexes.length} fotograma${indexes.length === 1 ? '' : 's'}`;
    notify(appliedExposure < nextExposure
      ? `Exposición aplicada a ${targetLabel}; ajustada a ${appliedExposure}f por el tiempo máximo del clip`
      : `Exposición aplicada a ${targetLabel}`);
  }

  function brushIsAvailable(style) {
    if (style === 'solid') return true;
    if (['calligraphy', 'crayon', 'airbrush', 'technical'].includes(style)) return true;
    // Pinceles nuevos de la 0.7: disponibles sin beta, con trazo diferenciado.
    if (['pencil', 'ink', 'watercolor', 'charcoal', 'marker', 'pixel'].includes(style)) return true;
    if (!betaPreferences.brushesEnabled) return false;
    if (style === 'storyboard') return betaPreferences.brushStoryboard;
    if (style === 'graphite') return betaPreferences.brushGraphite;
    if (style === 'shading') return betaPreferences.brushShading;
    return false;
  }
  function activeBrushStyle() {
    return brushIsAvailable(brushStyle) ? brushStyle : 'solid';
  }
  function syncBrushPresetAvailability() {
    $('#brushPresets')?.querySelectorAll('[data-beta-brush]').forEach((button) => {
      button.hidden = !brushIsAvailable(button.dataset.betaBrush);
    });
  }
  function syncQuickBrush() {
    const style = activeBrushStyle();
    const toolLabels = { brush: 'Pincel', eraser: 'Borrador', smudge: 'Difuminar', fill: 'Relleno', moveFrame: 'Mover', shape: 'Forma', text: 'Texto', eyedropper: 'Pipeta' };
    const name = $('#quickBrushName');
    if (name) name.textContent = tool === 'brush' ? (BETA_BRUSH_LABELS[style] || 'Pincel') : (toolLabels[tool] || 'Pincel');
    const badge = $('#quickBrushBadge');
    if (badge) badge.hidden = tool !== 'brush' || !BETA_BRUSH_LABELS[style];
    const icon = $('#quickBrushIcon');
    if (icon) {
      if (tool === 'eraser') icon.textContent = '⌫';
      else if (tool === 'smudge') icon.textContent = '≈';
      else if (tool === 'fill') icon.textContent = '◈';
      else if (tool === 'moveFrame') icon.textContent = '⤢';
      else if (tool === 'shape') icon.textContent = '／';
      else if (tool === 'text') icon.textContent = 'T';
      else icon.textContent = style === 'storyboard' ? '▤' : style === 'shading' ? '◍' : '✳';
    }
    $('#brushQuickbar')?.classList.toggle('is-beta', style !== 'solid');
    [$('#brushPreview'), $('#brushPreviewLarge')].forEach((element) => {
      if (element) element.dataset.style = style;
    });
  }
  function updateBrushPreview() {
    const style = activeBrushStyle();
    const diameter = Math.max(3, Math.min(42, size * (style === 'shading' ? 1.8 : 1.5)));
    const previews = [$('#brushPreview'), $('#brushPreviewLarge')];
    previews.forEach((element) => {
      if (!element) return;
      element.style.width = `${diameter}px`;
      element.style.height = `${diameter}px`;
      element.style.background = style === 'shading'
        ? `radial-gradient(circle, ${color} 0%, ${color}00 72%)`
        : color;
      element.style.opacity = opacity;
      element.style.borderRadius = brushTip === 'round' ? '50%' : '2px';
    });
    const label = $('#brushPreviewSize');
    if (label) label.textContent = `${size} px · ${Math.round(opacity * 100)}%`;
    const sizeInput = $('#brushSize');
    const modalSizeInput = $('#modalBrushSize');
    const inspectorSizeInput = $('#thicknessRange');
    if (sizeInput) sizeInput.value = size;
    if (modalSizeInput) modalSizeInput.value = size;
    if (inspectorSizeInput) inspectorSizeInput.value = size;
    if ($('#sizeValue')) $('#sizeValue').textContent = `${size} px`;
    if ($('#thicknessLabel')) $('#thicknessLabel').textContent = `${size} px`;
    if ($('#modalSizeValue')) $('#modalSizeValue').textContent = `${size} px`;
    if ($('#opacityRange')) $('#opacityRange').value = Math.round(opacity * 100);
    if ($('#modalBrushOpacity')) $('#modalBrushOpacity').value = Math.round(opacity * 100);
    if ($('#opacityValue')) $('#opacityValue').textContent = `${Math.round(opacity * 100)}%`;
    if ($('#modalOpacityValue')) $('#modalOpacityValue').textContent = `${Math.round(opacity * 100)}%`;
    if ($('#stabilizerRange')) $('#stabilizerRange').value = Math.round(smoothing * 100);
    if ($('#stabilizerValue')) $('#stabilizerValue').textContent = `${Math.round(smoothing * 100)}%`;
    $('#roundTipBtn')?.classList.toggle('active', brushTip === 'round');
    $('#squareTipBtn')?.classList.toggle('active', brushTip === 'square');
    if ($('#tipName')) $('#tipName').textContent = brushTip === 'round' ? 'Redonda' : 'Cuadrada';
    $('#brushPresets')?.querySelectorAll('[data-preset]').forEach((button) => {
      button.classList.toggle('selected', brushPresets[button.dataset.preset]?.style === style);
    });
    syncBrushPresetAvailability();
    syncQuickBrush();
    $('#brushPresets')?.querySelectorAll('[data-beta-brush]').forEach((button) => {
      button.classList.toggle('selected', button.dataset.betaBrush === activeBrushStyle());
    });
  }

  function openBrushSettings() {
    updateBrushPreview();
    $('#brushSettingsModal').hidden = false;
  }
  $('#quickAdjustBtn').addEventListener('click', openBrushSettings);
  $('#closeBrushSettings').addEventListener('click', () => { $('#brushSettingsModal').hidden = true; });
  $('#brushSettingsModal').addEventListener('click', (event) => {
    if (event.target.id === 'brushSettingsModal') event.currentTarget.hidden = true;
  });
  $('#modalBrushSize').addEventListener('input', (event) => {
    size = Number(event.target.value);
    updateBrushPreview();
    persist();
  });
  $('#modalBrushOpacity').addEventListener('input', (event) => {
    opacity = Number(event.target.value) / 100;
    updateBrushPreview();
    persist();
  });
  $('#stabilizerRange').addEventListener('input', (event) => {
    smoothing = Number(event.target.value) / 100;
    updateBrushPreview();
    persist();
  });
  $('#roundTipBtn').addEventListener('click', () => { brushTip = 'round'; updateBrushPreview(); persist(); });
  $('#squareTipBtn').addEventListener('click', () => { brushTip = 'square'; updateBrushPreview(); persist(); });
  const brushPresets = {
    pencil: { size: 4, opacity: 0.8, smoothing: 0.3, tip: 'round', style: 'pencil' },
    ink: { size: 6, opacity: 1, smoothing: 0.45, tip: 'round', style: 'ink' },
    marker: { size: 20, opacity: 0.55, smoothing: 0.1, tip: 'square', style: 'marker' },
    watercolor: { size: 30, opacity: 0.85, smoothing: 0.3, tip: 'round', style: 'watercolor' },
    charcoal: { size: 16, opacity: 0.75, smoothing: 0.15, tip: 'round', style: 'charcoal' },
    pixel: { size: 8, opacity: 1, smoothing: 0, tip: 'square', style: 'pixel' },
    storyboard: { size: 20, opacity: 0.62, smoothing: 0.1, tip: 'square', style: 'storyboard' },
    graphite: { size: 5, opacity: 0.82, smoothing: 0.4, tip: 'round', style: 'graphite' },
    shading: { size: 30, opacity: 0.4, smoothing: 0.2, tip: 'round', style: 'shading' },
    calligraphy: { size: 14, opacity: 0.9, smoothing: 0.25, tip: 'square', style: 'calligraphy' },
    crayon: { size: 10, opacity: 0.72, smoothing: 0.12, tip: 'round', style: 'crayon' },
    airbrush: { size: 34, opacity: 0.5, smoothing: 0.35, tip: 'round', style: 'airbrush' },
    technical: { size: 3, opacity: 1, smoothing: 0.55, tip: 'square', style: 'technical' },
  };
  $('#brushPresets').addEventListener('click', (event) => {
    const button = event.target.closest('[data-preset]');
    if (!button) return;
    const preset = brushPresets[button.dataset.preset];
    if (!preset || button.hidden) return;
    size = preset.size;
    opacity = preset.opacity;
    smoothing = preset.smoothing;
    brushTip = preset.tip;
    brushStyle = preset.style || 'solid';
    if (tool !== 'brush') setTool('brush');
    $('#brushPresets').querySelectorAll('button').forEach((item) => item.classList.toggle('selected', item === button));
    updateBrushPreview();
    persist();
  });
  $('#openColorFromBrush').addEventListener('click', openColorPicker);
  let brushHoldTimer = null;
  let brushHoldTriggered = false;
  const brushToolButton = document.querySelector('.tool[data-tool="brush"]');
  brushToolButton.addEventListener('pointerdown', () => {
    clearTimeout(brushHoldTimer);
    brushHoldTriggered = false;
    brushHoldTimer = setTimeout(() => {
      brushHoldTriggered = true;
      openBrushSettings();
    }, 475);
  });
  brushToolButton.addEventListener('pointercancel', () => {
    clearTimeout(brushHoldTimer);
    if (brushHoldTriggered) setTimeout(() => { brushHoldTriggered = false; }, 700);
  });
  brushToolButton.addEventListener('pointerup', () => {
    clearTimeout(brushHoldTimer);
    if (brushHoldTriggered) setTimeout(() => { brushHoldTriggered = false; }, 700);
  });
  brushToolButton.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    brushHoldTriggered = true;
    openBrushSettings();
    setTimeout(() => { brushHoldTriggered = false; }, 700);
  });
  function openShapeMenu() {
    const menu = $('#shapeMenu');
    if (!menu) return;
    menu.hidden = false;
    const rect = shapeToolButton.getBoundingClientRect();
    const menuWidth = 168;
    const menuHeight = menu.offsetHeight || 220;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right + 8));
    const top = Math.max(8, Math.min(window.innerHeight - menuHeight - 8, rect.top));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }
  const shapeToolButton = $('#shapeTool');
  shapeToolButton.addEventListener('pointerdown', () => {
    clearTimeout(shapeHoldTimer);
    shapeHoldTriggered = false;
    shapeHoldTimer = setTimeout(() => {
      shapeHoldTriggered = true;
      openShapeMenu();
    }, 475);
  });
  shapeToolButton.addEventListener('pointerup', () => {
    clearTimeout(shapeHoldTimer);
    if (shapeHoldTriggered) setTimeout(() => { shapeHoldTriggered = false; }, 700);
  });
  shapeToolButton.addEventListener('pointercancel', () => {
    clearTimeout(shapeHoldTimer);
    if (shapeHoldTriggered) setTimeout(() => { shapeHoldTriggered = false; }, 700);
  });
  shapeToolButton.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    shapeHoldTriggered = true;
    openShapeMenu();
    setTimeout(() => { shapeHoldTriggered = false; }, 700);
  });
  shapeToolButton.addEventListener('click', () => {
    clearTimeout(shapeHoldTimer);
    if (shapeHoldTriggered) return;
    openShapeMenu();
  });
  $('#shapeMenu').addEventListener('click', (event) => {
    const button = event.target.closest('[data-shape]');
    if (!button) return;
    setShapeType(button.dataset.shape);
    setTool('shape');
  });
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('.shape-tool-wrap')) $('#shapeMenu').hidden = true;
  });

  function setTool(nextTool) {
    tool = nextTool;
    document.querySelectorAll('.tool[data-tool]').forEach((button) => {
      button.classList.toggle('active', button.dataset.tool === tool);
    });
    const shapeLabels = {
      line: ['／', 'Línea'], rectangle: ['□', 'Rectángulo'], ellipse: ['◯', 'Óvalo'], circle: ['◯', 'Círculo'], polygon: ['⬡', 'Polígono'],
    };
    const labels = {
      brush: ['✳', 'Pincel'], eraser: ['⌫', 'Borrador'], smudge: ['≈', 'Difuminar'], shape: shapeLabels[shapeType],
      text: ['T', 'Texto'], fill: ['◈', 'Relleno'], eyedropper: ['', 'Pipeta'], moveFrame: ['⤢', 'Mover frame'],
    };
    $('#currentToolIcon').textContent = labels[tool]?.[0] || '✳';
    $('#currentToolName').textContent = labels[tool]?.[1] || 'Pincel';
    syncQuickBrush();
    art.style.cursor = tool === 'eraser' || tool === 'smudge' ? 'cell' : tool === 'moveFrame' ? 'move' : tool === 'text' ? 'text' : 'crosshair';
    if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
    else drawMain();
  }
  function setShapeType(nextShape) {
    if (!['line', 'rectangle', 'ellipse', 'circle', 'polygon'].includes(nextShape)) return;
    shapeType = nextShape;
    $('#shapeMenu').hidden = true;
    $('#shapeMenu').querySelectorAll('[data-shape]').forEach((button) => {
      button.classList.toggle('selected', button.dataset.shape === shapeType);
    });
  }

  function cameraCenterOnScreen() {
    const wrapRect = $('#stageWrap').getBoundingClientRect();
    const stage = $('#canvasStage');
    return {
      x: wrapRect.left + stage.offsetLeft + stage.offsetWidth / 2,
      y: wrapRect.top + stage.offsetTop + stage.offsetHeight / 2,
    };
  }
  function point(event, transformOverride) {
    const center = cameraCenterOnScreen();
    const dx = event.clientX - (center.x + panX);
    const dy = event.clientY - (center.y + panY);
    const radians = cameraRotation * Math.PI / 180;
    const localX = (dx * Math.cos(radians) + dy * Math.sin(radians)) / zoom;
    const localY = (-dx * Math.sin(radians) + dy * Math.cos(radians)) / zoom;
    const stage = $('#canvasStage');
    let x = (localX + stage.offsetWidth / 2) / stage.offsetWidth * W;
    let y = (localY + stage.offsetHeight / 2) / stage.offsetHeight * H;
    let transform = transformOverride;
    if (transform === undefined && timelineMode === 'frames' && isEditableClip(activeClip())) transform = currentRenderedLayerTransform();
    if (transform === undefined && timelineMode === 'clips' && tool === 'moveFrame' && activeClip()?.type === 'motion') {
      const clip = activeClip();
      transform = motionTransformAtFrame(clip, Math.max(0, globalPlaybackFrame - (Number(clip.start) || 0)));
    }
    if (transform) {
      const value = normalizedTransform(transform);
      const relativeX = x - W / 2 - value.x;
      const relativeY = y - H / 2 - value.y;
      const rotation = value.rotation * Math.PI / 180;
      const safeScale = Math.max(0.25, value.scale);
      x = W / 2 + (relativeX * Math.cos(rotation) + relativeY * Math.sin(rotation)) / safeScale;
      y = H / 2 + (-relativeX * Math.sin(rotation) + relativeY * Math.cos(rotation)) / safeScale;
    }
    return { x, y };
  }

  function transformPointFromEvent(event) {
    return point(event, defaultLayerTransform());
  }
  function distanceBetween(left, right) {
    return Math.hypot(left.x - right.x, left.y - right.y);
  }
  function activeFrameTransformTarget() {
    if (timelineMode === 'frames' && isEditableClip(activeClip())) {
      const clip = activeClip();
      const layer = activeSublayer(clip);
      const globalFrame = (Number(clip.start) || 0) + sublayerFrameStartTime(clip, layer, current);
      return {
        kind: 'layer', clip, layer, frame: current,
        bounds: canvasAlphaBounds(frames[current] || blankFrame()),
        parentTransform: motionTransformForLayer(clip, layer, globalFrame),
        transform: currentRenderedLayerTransform(),
      };
    }
    if (timelineMode === 'clips' && activeClip()?.type === 'motion') {
      const clip = activeClip();
      const frame = Math.max(0, globalPlaybackFrame - (Number(clip.start) || 0));
      return {
        kind: 'motion', clip, frame,
        bounds: motionSelectionBounds(clip, globalPlaybackFrame),
        parentTransform: defaultLayerTransform(),
        transform: motionTransformAtFrame(clip, frame),
      };
    }
    return null;
  }
  function beginFrameTransform(event) {
    const target = activeFrameTransformTarget();
    if (!target?.bounds) {
      notify(target?.kind === 'motion' ? 'No hay dibujos visibles en este fotograma del grupo' : 'Selecciona un dibujo para transformarlo');
      return false;
    }
    const localPointer = point(event, target.transform);
    const handles = transformSelectionHandles(target.bounds);
    let handle = '';
    if (distanceBetween(localPointer, handles.rotationHandle) <= 18) handle = 'rotate';
    else {
      const corners = [
        ['scale-nw', handles.topLeft], ['scale-ne', handles.topRight],
        ['scale-se', handles.bottomRight], ['scale-sw', handles.bottomLeft],
      ];
      handle = corners.find(([, position]) => distanceBetween(localPointer, position) <= 17)?.[0] || '';
    }
    const inside = localPointer.x >= target.bounds.x - 8
      && localPointer.x <= target.bounds.x + target.bounds.width + 8
      && localPointer.y >= target.bounds.y - 8
      && localPointer.y <= target.bounds.y + target.bounds.height + 8;
    if (!handle && !inside) return false;
    if (!handle) handle = 'move';
    const pointer = transformPointFromEvent(event);
    const visualBounds = transformedBounds(target.bounds, target.transform);
    const center = visualBounds.center;
    const previousKeyframeDraft = keyframeDraft ? { ...keyframeDraft } : null;
    frameTransformState = {
      kind: target.kind,
      clipId: target.clip.id,
      sublayerId: target.layer?.id || '',
      frame: target.frame,
      bounds: target.bounds,
      parentTransform: target.parentTransform,
      startTransform: normalizedTransform(target.transform),
      previewTransform: normalizedTransform(target.transform),
      startPointer: pointer,
      startAngle: Math.atan2(pointer.y - center.y, pointer.x - center.x),
      startDistance: Math.max(1, distanceBetween(pointer, center)),
      handle,
      center,
      pointerId: event.pointerId,
      moved: false,
      previousKeyframeDraft,
      previousKeyframeDraftKey: keyframeDraftKey,
      previousMotionTransformDraft: motionTransformDraft ? { ...motionTransformDraft, value: { ...motionTransformDraft.value } } : null,
    };
    gestureMode = 'transform';
    return true;
  }
  function updateFrameTransform(event) {
    const state = frameTransformState;
    if (!state || state.pointerId !== event.pointerId) return;
    const pointer = transformPointFromEvent(event);
    const deltaX = pointer.x - state.startPointer.x;
    const deltaY = pointer.y - state.startPointer.y;
    if (Math.hypot(deltaX, deltaY) > 0.5) state.moved = true;
    let next = { ...state.startTransform };
    if (state.handle === 'move') {
      next.x += deltaX;
      next.y += deltaY;
    } else if (state.handle === 'rotate') {
      let angleDelta = Math.atan2(pointer.y - state.center.y, pointer.x - state.center.x) - state.startAngle;
      while (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
      while (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
      next.rotation += angleDelta * 180 / Math.PI;
    } else {
      const nextDistance = Math.max(1, distanceBetween(pointer, state.center));
      next.scale *= nextDistance / state.startDistance;
    }
    state.previewTransform = normalizedTransform(next);
    if (state.kind === 'layer') {
      keyframeDraft = removeParentTransform(state.previewTransform, state.parentTransform);
      keyframeDraftKey = keyframeDraftIdentity(activeClip(), activeSublayer(), current);
    } else {
      motionTransformDraft = { clipId: state.clipId, frame: state.frame, value: state.previewTransform };
    }
    if (timelineMode === 'clips') {
      renderComposition(globalPlaybackFrame);
      if (state.kind === 'motion') renderMotionKeyframeBar(activeClip());
    }
    else drawMain();
  }
  function cancelFrameTransform() {
    const state = frameTransformState;
    if (!state) return;
    frameTransformState = null;
    keyframeDraft = state.previousKeyframeDraft;
    keyframeDraftKey = state.previousKeyframeDraftKey;
    motionTransformDraft = state.previousMotionTransformDraft;
    if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
    else drawMain();
  }
  function finishFrameTransform(event) {
    const state = frameTransformState;
    if (!state) return;
    updateFrameTransform(event);
    frameTransformState = null;
    if (!state.moved) {
      keyframeDraft = state.previousKeyframeDraft;
      keyframeDraftKey = state.previousKeyframeDraftKey;
      motionTransformDraft = state.previousMotionTransformDraft;
      if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
      else drawMain();
      return;
    }
    if (state.kind === 'layer') {
      const clip = clips.find((item) => item.id === state.clipId);
      const layer = clip && getClipSublayers(clip).find((item) => item.id === state.sublayerId);
      if (!clip || !layer) {
        keyframeDraft = state.previousKeyframeDraft;
        keyframeDraftKey = state.previousKeyframeDraftKey;
        motionTransformDraft = state.previousMotionTransformDraft;
        return;
      }
      keyframeDraft = removeParentTransform(state.previewTransform, state.parentTransform);
      keyframeDraftKey = keyframeDraftIdentity(clip, layer, layerEvalFrame(layer));
      saveCurrentKeyframe();
    } else {
      const clip = clips.find((item) => item.id === state.clipId && item.type === 'motion');
      if (!clip) {
        keyframeDraft = state.previousKeyframeDraft;
        keyframeDraftKey = state.previousKeyframeDraftKey;
        motionTransformDraft = state.previousMotionTransformDraft;
        return;
      }
      motionEditorFrame = state.frame;
      globalPlaybackFrame = (Number(clip.start) || 0) + state.frame;
      motionTransformDraft = { clipId: clip.id, frame: state.frame, value: state.previewTransform };
      saveMotionKeyframe(clip);
    }
  }

  function setStrokeStyle(context, alpha = opacity) {
    context.lineWidth = size;
    context.lineCap = tool === 'brush' && brushTip === 'square' ? 'butt' : 'round';
    context.lineJoin = 'round';
    context.strokeStyle = color;
    context.globalAlpha = alpha;
  }

  function colorWithAlpha(value, alpha) {
    const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : '#26252b';
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
  }
  function shadingStamp() {
    const radius = Math.max(9, Math.round(size * 1.9));
    const key = `${color}|${radius}`;
    if (brushStampCache?.key === key) return brushStampCache;
    const stamp = document.createElement('canvas');
    stamp.width = radius * 2;
    stamp.height = radius * 2;
    const g = stamp.getContext('2d');
    const gradient = g.createRadialGradient(radius, radius, 0, radius, radius, radius);
    gradient.addColorStop(0, colorWithAlpha(color, 0.5));
    gradient.addColorStop(0.55, colorWithAlpha(color, 0.22));
    gradient.addColorStop(1, colorWithAlpha(color, 0));
    g.fillStyle = gradient;
    g.beginPath();
    g.arc(radius, radius, radius, 0, Math.PI * 2);
    g.fill();
    brushStampCache = { key, radius, stamp };
    return brushStampCache;
  }
  function drawShadingSegment(from, to, target = ctx) {
    const { radius, stamp } = shadingStamp();
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(2, radius * 0.32);
    const steps = Math.max(1, Math.ceil(distance / step));
    target.save();
    target.globalCompositeOperation = 'source-over';
    target.globalAlpha = 1;
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      target.drawImage(stamp, x - radius, y - radius, radius * 2, radius * 2);
    }
    target.restore();
  }
  function drawGraphiteSegment(from, to, target = ctx) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const spread = Math.max(0.8, size * 0.42);
    target.save();
    target.lineCap = 'round';
    target.lineJoin = 'round';
    target.strokeStyle = color;
    target.globalCompositeOperation = 'source-over';
    target.globalAlpha = 1;
    for (let pass = 0; pass < 3; pass += 1) {
      const offset = (Math.random() - 0.5) * spread;
      target.lineWidth = Math.max(0.8, size * (0.16 + pass * 0.08));
      target.beginPath();
      target.moveTo(from.x + nx * offset, from.y + ny * offset);
      target.lineTo(to.x + nx * offset + (Math.random() - 0.5) * size * 0.16, to.y + ny * offset);
      target.stroke();
    }
    target.lineWidth = Math.max(0.8, size * 0.18);
    target.beginPath();
    target.moveTo(from.x, from.y);
    target.lineTo(to.x, to.y);
    target.stroke();
    target.restore();
  }
  function drawStoryboardSegment(from, to, target = ctx) {
    target.save();
    target.lineCap = 'square';
    target.lineJoin = 'miter';
    target.strokeStyle = color;
    target.globalCompositeOperation = 'source-over';
    target.globalAlpha = 1;
    target.lineWidth = Math.max(2, size * 2.1);
    target.beginPath();
    target.moveTo(from.x, from.y);
    target.lineTo(to.x, to.y);
    target.stroke();
    target.lineWidth = Math.max(0.8, size * 0.13);
    target.beginPath();
    target.moveTo(from.x, from.y);
    target.lineTo(to.x, to.y);
    target.stroke();
    target.restore();
  }
  function drawCalligraphySegment(from, to, target = ctx) {
    const angle = (45 + (Number(target.__calligraphyAngle) || 0)) * Math.PI / 180;
    const nibWidth = Math.max(2, size * 1.4);
    const nibHeight = Math.max(1, size * 0.32);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(1.5, nibHeight * 0.6);
    const steps = Math.max(1, Math.ceil(distance / step));
    target.save();
    target.globalAlpha = 1;
    target.fillStyle = color;
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      target.save();
      target.translate(x, y);
      target.rotate(angle);
      target.fillRect(-nibWidth / 2, -nibHeight / 2, nibWidth, nibHeight);
      target.restore();
    }
    target.restore();
  }
  function drawCrayonSegment(from, to, target = ctx) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    target.save();
    target.lineCap = 'round';
    target.strokeStyle = color;
    target.globalAlpha = 1;
    for (let pass = 0; pass < 5; pass += 1) {
      const offset = (Math.random() - 0.5) * size * 0.7;
      target.lineWidth = Math.max(0.7, size * (0.14 + Math.random() * 0.12));
      target.beginPath();
      target.moveTo(from.x + nx * offset, from.y + ny * offset);
      target.lineTo(to.x + nx * offset + (Math.random() - 0.5) * size * 0.22, to.y + ny * offset);
      target.stroke();
    }
    target.restore();
  }
  function drawAirbrushSegment(from, to, target = ctx) {
    const radius = Math.max(12, Math.round(size * 2.6));
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(2, radius * 0.22);
    const steps = Math.max(1, Math.ceil(distance / step));
    target.save();
    target.globalAlpha = 1;
    target.fillStyle = colorWithAlpha(color, 0.055);
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      target.beginPath();
      target.arc(x, y, radius, 0, Math.PI * 2);
      target.fill();
    }
    target.restore();
  }
  function drawTechnicalSegment(from, to, target = ctx) {
    target.save();
    target.lineCap = 'square';
    target.lineJoin = 'miter';
    target.strokeStyle = color;
    target.globalAlpha = 1;
    target.lineWidth = Math.max(1, size);
    target.beginPath();
    target.moveTo(from.x, from.y);
    target.lineTo(to.x, to.y);
    target.stroke();
    target.restore();
  }
  // ---- Pinceles nuevos de la 0.7: trazos realmente diferenciados -----------
  function drawPencilSegment(from, to, target) {
    // Lápiz: grafito fino y granulado, dos pasadas desviadas con opacidad media.
    target.save();
    target.lineCap = 'round';
    target.lineJoin = 'round';
    target.strokeStyle = color;
    target.lineWidth = Math.max(0.8, size * 0.45);
    for (let pass = 0; pass < 2; pass += 1) {
      target.globalAlpha = 0.3 + Math.random() * 0.2;
      const jitter = size * 0.4;
      const ox = (Math.random() - 0.5) * jitter;
      const oy = (Math.random() - 0.5) * jitter;
      target.beginPath();
      target.moveTo(from.x + ox, from.y + oy);
      target.lineTo(to.x + ox, to.y + oy);
      target.stroke();
    }
    target.restore();
  }
  function drawInkSegment(from, to, target) {
    // Tinta: opacidad plena y grosor según velocidad (rápido = más fino).
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const speed = Math.min(1, distance / Math.max(6, size * 3));
    target.save();
    target.lineCap = 'round';
    target.lineJoin = 'round';
    target.strokeStyle = color;
    target.globalAlpha = 1;
    target.lineWidth = Math.max(0.8, size * (1.05 - speed * 0.7));
    target.beginPath();
    target.moveTo(from.x, from.y);
    target.lineTo(to.x, to.y);
    target.stroke();
    target.restore();
  }
  function drawWatercolorSegment(from, to, target) {
    // Acuarela: manchas suaves translúcidas que se solapan sin acumular oscuro.
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(3, size * 0.22);
    const steps = Math.max(1, Math.ceil(distance / step));
    target.save();
    target.globalAlpha = 1;
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const radius = Math.max(2, size * (0.55 + Math.random() * 0.35));
      const gradient = target.createRadialGradient(x, y, radius * 0.15, x, y, radius);
      gradient.addColorStop(0, colorWithAlpha(color, 0.12));
      gradient.addColorStop(0.72, colorWithAlpha(color, 0.06));
      gradient.addColorStop(1, colorWithAlpha(color, 0));
      target.fillStyle = gradient;
      target.beginPath();
      target.arc(x, y, radius, 0, Math.PI * 2);
      target.fill();
    }
    target.restore();
  }
  function drawCharcoalSegment(from, to, target) {
    // Carboncillo: trazo grueso, granuloso y con moteado.
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(2, size * 0.18);
    const steps = Math.max(1, Math.ceil(distance / step));
    target.save();
    target.lineCap = 'round';
    target.strokeStyle = color;
    for (let pass = 0; pass < 5; pass += 1) {
      target.globalAlpha = 0.14 + Math.random() * 0.16;
      target.lineWidth = Math.max(1, size * (0.3 + Math.random() * 0.4));
      const offset = (Math.random() - 0.5) * size * 0.7;
      target.beginPath();
      for (let index = 0; index <= steps; index += 1) {
        const t = index / steps;
        const x = from.x + (to.x - from.x) * t + (Math.random() - 0.5) * size * 0.2;
        const y = from.y + (to.y - from.y) * t + offset + (Math.random() - 0.5) * size * 0.2;
        if (index === 0) target.moveTo(x, y); else target.lineTo(x, y);
      }
      target.stroke();
    }
    // Grano: motas puntuales alrededor del trazo.
    target.globalAlpha = 0.5;
    target.fillStyle = color;
    const speckles = Math.max(2, Math.round(steps * 1.5));
    for (let index = 0; index < speckles; index += 1) {
      const t = Math.random();
      const x = from.x + (to.x - from.x) * t + (Math.random() - 0.5) * size;
      const y = from.y + (to.y - from.y) * t + (Math.random() - 0.5) * size;
      const grain = Math.max(1, size * 0.12);
      target.fillRect(Math.round(x), Math.round(y), Math.ceil(grain), Math.ceil(grain));
    }
    target.restore();
  }
  function drawMarkerSegment(from, to, target) {
    // Marcador: plumilla rectangular inclinada, sin acumulación dentro del trazo.
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(1.5, size * 0.14);
    const steps = Math.max(1, Math.ceil(distance / step));
    const width = Math.max(3, size);
    const thick = Math.max(2, size * 0.42);
    const angle = Math.atan2(to.y - from.y, to.x - from.x) + Math.PI / 4;
    target.save();
    target.globalAlpha = 1;
    target.fillStyle = color;
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      target.save();
      target.translate(x, y);
      target.rotate(angle);
      target.fillRect(-width / 2, -thick / 2, width, thick);
      target.restore();
    }
    target.restore();
  }
  function drawPixelSegment(from, to, target) {
    // Pixel art: rejilla entera, sin antialias y sin suavizado.
    const cell = Math.max(2, Math.round(size));
    target.save();
    target.globalAlpha = 1;
    target.fillStyle = color;
    let x0 = Math.round(from.x / cell);
    let y0 = Math.round(from.y / cell);
    const x1 = Math.round(to.x / cell);
    const y1 = Math.round(to.y / cell);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let error = dx + dy;
    // Limita el número de celdas por segmento (evita bucles con coords enormes).
    let guard = 0;
    for (;;) {
      target.fillRect(x0 * cell, y0 * cell, cell, cell);
      if ((x0 === x1 && y0 === y1) || guard > 4096) break;
      const twice = 2 * error;
      if (twice >= dy) { error += dy; x0 += sx; }
      if (twice <= dx) { error += dx; y0 += sy; }
      guard += 1;
    }
    target.restore();
  }
  function drawSegment(from, to) {
    const target = tool === 'brush' && strokeBuffer
      ? strokeBuffer.getContext('2d')
      : (tool === 'eraser' && frameHasEditableTexts(current)) ? strokeBase.getContext('2d')
      : ctx;
    if (tool === 'brush') {
      const style = activeBrushStyle();
      if (style === 'shading') { drawShadingSegment(from, to, target); return; }
      if (style === 'graphite') { drawGraphiteSegment(from, to, target); return; }
      if (style === 'storyboard') { drawStoryboardSegment(from, to, target); return; }
      if (style === 'calligraphy') { drawCalligraphySegment(from, to, target); return; }
      if (style === 'crayon') { drawCrayonSegment(from, to, target); return; }
      if (style === 'airbrush') { drawAirbrushSegment(from, to, target); return; }
      if (style === 'technical') { drawTechnicalSegment(from, to, target); return; }
      if (style === 'pencil') { drawPencilSegment(from, to, target); return; }
      if (style === 'ink') { drawInkSegment(from, to, target); return; }
      if (style === 'watercolor') { drawWatercolorSegment(from, to, target); return; }
      if (style === 'charcoal') { drawCharcoalSegment(from, to, target); return; }
      if (style === 'marker') { drawMarkerSegment(from, to, target); return; }
      if (style === 'pixel') { drawPixelSegment(from, to, target); return; }
    }
    target.save();
    setStrokeStyle(target, 1);
    if (tool === 'eraser') {
      target.globalCompositeOperation = 'destination-out';
      target.globalAlpha = 1;
    }
    target.beginPath();
    target.moveTo(from.x, from.y);
    target.lineTo(to.x, to.y);
    target.stroke();
    target.restore();
  }
  // Difuminar: arrastra los píxeles bajo el cursor para mezclar colores.
  // La opacidad actúa como fuerza de mezcla del trazo.
  function smudgeAt(from, to, targetContext = ctx, sourceCanvas = art) {
    const patch = Math.max(8, Math.min(96, size * 2.2));
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(96, Math.ceil(distance / Math.max(2, patch * 0.3))));
    const strength = 0.25 + Math.max(0, Math.min(1, opacity)) * 0.6;
    targetContext.save();
    targetContext.globalAlpha = strength;
    targetContext.globalCompositeOperation = 'source-over';
    for (let index = 1; index <= steps; index += 1) {
      const t = index / steps;
      const x = from.x + dx * t;
      const y = from.y + dy * t;
      targetContext.drawImage(sourceCanvas, from.x - patch / 2, from.y - patch / 2, patch, patch,
        x - patch / 2, y - patch / 2, patch, patch);
    }
    targetContext.restore();
  }

  function flushStrokePreview() {
    if (!strokeBase || !strokeBuffer) return;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(strokeBase, 0, 0);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
    ctx.globalCompositeOperation = 'source-over';
    // Alpha Lock: el trazo nuevo solo se compone donde ya había píxeles.
    ctx.drawImage(activeAlphaLock() ? maskedByFrameAlpha(strokeBuffer, strokeBase) : strokeBuffer, 0, 0);
    ctx.restore();
    if (frameHasEditableTexts(current)) textsForFrame(current).forEach((entry) => drawTextOn(ctx, entry));
    invalidateFrameCache(art);
  }

  function renderShape(to) {
    pctx.clearRect(0, 0, W, H);
    pctx.save();
    pctx.lineWidth = size;
    pctx.lineCap = 'round';
    pctx.strokeStyle = color;
    pctx.globalAlpha = opacity;
    pctx.beginPath();
    if (shapeType === 'line') {
      pctx.moveTo(startPoint.x, startPoint.y);
      pctx.lineTo(to.x, to.y);
    } else if (shapeType === 'rectangle') {
      pctx.rect(startPoint.x, startPoint.y, to.x - startPoint.x, to.y - startPoint.y);
    } else if (shapeType === 'ellipse') {
      pctx.ellipse((startPoint.x + to.x) / 2, (startPoint.y + to.y) / 2,
        Math.abs(to.x - startPoint.x) / 2, Math.abs(to.y - startPoint.y) / 2, 0, 0, Math.PI * 2);
    }
    if (shapeType === 'circle') {
      const radius = Math.hypot(to.x - startPoint.x, to.y - startPoint.y);
      pctx.arc(startPoint.x, startPoint.y, radius, 0, Math.PI * 2);
    } else if (shapeType === 'polygon') {
      const radius = Math.hypot(to.x - startPoint.x, to.y - startPoint.y);
      const angle = Math.atan2(to.y - startPoint.y, to.x - startPoint.x);
      for (let i = 0; i < 6; i++) {
        const x = startPoint.x + Math.cos(angle + i * Math.PI / 3) * radius;
        const y = startPoint.y + Math.sin(angle + i * Math.PI / 3) * radius;
        if (i === 0) pctx.moveTo(x, y); else pctx.lineTo(x, y);
      }
      pctx.closePath();
    }
    pctx.stroke();
    pctx.restore();
  }

  function commitCanvasToCurrentFrame() {
    const index = current;
    const texts = textsForFrame(index);
    const base = frameTextBases[index];
    if (!texts.length || !base) {
      const frame = ensureFrameWritable(index);
      const frameContext = frame.getContext('2d');
      frameContext.clearRect(0, 0, W, H);
      frameContext.drawImage(art, 0, 0);
      invalidateFrameCache(frame);
      return;
    }
    // Con texto editable el fotograma guardado es la base sin textos; los
    // textos se recomponen sobre la visualización.
    const baseContext = base.getContext('2d');
    baseContext.clearRect(0, 0, W, H);
    if (tool === 'brush' && strokeBase && strokeBuffer) {
      baseContext.drawImage(strokeBase, 0, 0);
      baseContext.save();
      baseContext.globalAlpha = Math.max(0, Math.min(1, opacity));
      baseContext.globalCompositeOperation = 'source-over';
      baseContext.drawImage(activeAlphaLock() ? maskedByFrameAlpha(strokeBuffer, strokeBase) : strokeBuffer, 0, 0);
      baseContext.restore();
    } else if (tool === 'shape' && strokeBase && typeof preview !== 'undefined' && preview) {
      baseContext.drawImage(strokeBase, 0, 0);
      baseContext.drawImage(activeAlphaLock() ? maskedByFrameAlpha(preview, strokeBase) : preview, 0, 0);
    } else if (strokeBase) {
      // Eraser y difuminar actualizaron strokeBase en sitio.
      baseContext.drawImage(strokeBase, 0, 0);
    }
    redrawFrameDisplay(index);
    invalidateFrameCache(frames[index]);
  }

  function showGestureHud(message, timeout = 0) {
    const hud = $('#gestureHud');
    $('#gestureHudText').textContent = message;
    hud.classList.add('visible');
    clearTimeout(gestureHideTimer);
    if (timeout) gestureHideTimer = setTimeout(() => hud.classList.remove('visible'), timeout);
  }
  function rotationLabel() {
    const rounded = Math.round(cameraRotation);
    return `${Object.is(rounded, -0) ? 0 : rounded}°`;
  }
  function applyCameraView() {
    const stage = $('#canvasStage');
    stage.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom}) rotate(${cameraRotation}deg)`;
    $('#zoomValue').textContent = `${Math.round(zoom * 100)}%`;
    $('#rotationValue').textContent = rotationLabel();
    const navigating = navigationMode || gestureMode === 'pan' || gestureMode === 'pinch';
    stage.classList.toggle('navigating', navigating);
    $('#stageWrap').classList.toggle('navigation-mode', navigating);
    art.style.cursor = gestureMode === 'pan' || gestureMode === 'pinch' ? 'grabbing' : navigationMode ? 'grab' : 'crosshair';
  }
  function setNavigationMode(enabled) {
    navigationMode = enabled;
    $('#handTool').classList.toggle('active', navigationMode);
    applyCameraView();
    if (navigationMode) showGestureHud('MOVER · arrastra con un dedo o usa dos dedos para zoom y rotación');
    else if (gestureMode === 'none') $('#gestureHud').classList.remove('visible');
  }
  $('#handTool').addEventListener('click', () => setNavigationMode(!navigationMode));

  function gestureMetrics() {
    const points = [...activePointers.values()].slice(0, 2);
    if (points.length < 2) return null;
    return {
      center: { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 },
      distance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)),
      angle: Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x),
    };
  }
  function beginPinchGesture() {
    if (gestureMode === 'pinch') return;
    if (frameTransformState) cancelFrameTransform();
    if (drawing && strokeFrameSnapshot) {
      frames[current] = strokeFrameSnapshot;
      undoStack = undoStackBeforeStroke;
      redoStack = redoStackBeforeStroke;
      drawing = false;
      drawPointerId = null;
      pctx.clearRect(0, 0, W, H);
      drawMain();
    }
    const metrics = gestureMetrics();
    if (!metrics) return;
    const screenCenter = cameraCenterOnScreen();
    const startDx = metrics.center.x - (screenCenter.x + panX);
    const startDy = metrics.center.y - (screenCenter.y + panY);
    const angle = cameraRotation * Math.PI / 180;
    const anchor = {
      x: (startDx * Math.cos(angle) + startDy * Math.sin(angle)) / zoom,
      y: (-startDx * Math.sin(angle) + startDy * Math.cos(angle)) / zoom,
    };
    gestureBaseline = {
      ...metrics, zoom, rotation: cameraRotation, panX, panY, anchor,
    };
    gestureMode = 'pinch';
    navigationStart = null;
    showGestureHud(`VISTA · ${Math.round(zoom * 100)}% · ${rotationLabel()}`);
    applyCameraView();
  }
  function updatePinchGesture() {
    if (!gestureBaseline) return;
    const metrics = gestureMetrics();
    if (!metrics) return;
    const distanceRatio = metrics.distance / gestureBaseline.distance;
    zoom = Math.max(0.2, Math.min(8, gestureBaseline.zoom * distanceRatio));
    let angleDelta = metrics.angle - gestureBaseline.angle;
    while (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
    while (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
    cameraRotation = gestureBaseline.rotation + angleDelta * 180 / Math.PI;
    const screenCenter = cameraCenterOnScreen();
    const rotatedAnchorX = Math.cos(cameraRotation * Math.PI / 180) * gestureBaseline.anchor.x
      - Math.sin(cameraRotation * Math.PI / 180) * gestureBaseline.anchor.y;
    const rotatedAnchorY = Math.sin(cameraRotation * Math.PI / 180) * gestureBaseline.anchor.x
      + Math.cos(cameraRotation * Math.PI / 180) * gestureBaseline.anchor.y;
    panX = metrics.center.x - screenCenter.x - zoom * rotatedAnchorX;
    panY = metrics.center.y - screenCenter.y - zoom * rotatedAnchorY;
    applyCameraView();
    showGestureHud(`VISTA · ${Math.round(zoom * 100)}% · ${rotationLabel()}`);
  }
  function fillAt(location) {
    const x = Math.floor(location.x);
    const y = Math.floor(location.y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    // Con texto editable el relleno trabaja sobre la base sin textos.
    const textFrameBase = frameHasEditableTexts(current) ? frameTextBases[current] : null;
    const fillContext = textFrameBase ? textFrameBase.getContext('2d') : ctx;
    const image = fillContext.getImageData(0, 0, W, H);
    const pixels = image.data;
    const start = (y * W + x) * 4;
    const target = [pixels[start], pixels[start + 1], pixels[start + 2], pixels[start + 3]];
    const replacement = [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16), 255];
    if (target.every((channel, index) => channel === replacement[index])) return;
    if (activeAlphaLock() && target[3] === 0) {
      notify('Alpha Lock activo: el relleno no entra en la transparencia');
      return;
    }
    const threshold = fillTolerance * 2.55;
    const thresholdSquared = threshold * threshold * 3;
    const visited = new Uint8Array(W * H);
    const targetAlpha = target[3] / 255;
    const targetPremultiplied = [target[0] * targetAlpha, target[1] * targetAlpha, target[2] * targetAlpha];
    const matches = (pixelIndex) => {
      if (visited[pixelIndex]) return false;
      const i = pixelIndex * 4;
      const alpha = pixels[i + 3];
      if (Math.abs(alpha - target[3]) > threshold) return false;
      const pixelAlpha = alpha / 255;
      const dr = pixels[i] * pixelAlpha - targetPremultiplied[0];
      const dg = pixels[i + 1] * pixelAlpha - targetPremultiplied[1];
      const db = pixels[i + 2] * pixelAlpha - targetPremultiplied[2];
      return dr * dr + dg * dg + db * db <= thresholdSquared;
    };
    const stack = [[x, y]];
    while (stack.length) {
      const [seedX, seedY] = stack.pop();
      const seedIndex = seedY * W + seedX;
      if (!matches(seedIndex)) continue;
      let left = seedX;
      let right = seedX;
      while (left > 0 && matches(seedY * W + left - 1)) left--;
      while (right < W - 1 && matches(seedY * W + right + 1)) right++;
      for (let fillX = left; fillX <= right; fillX++) {
        const pixelIndex = seedY * W + fillX;
        const i = pixelIndex * 4;
        visited[pixelIndex] = 1;
        pixels[i] = replacement[0];
        pixels[i + 1] = replacement[1];
        pixels[i + 2] = replacement[2];
        pixels[i + 3] = replacement[3];
      }
      for (const neighborY of [seedY - 1, seedY + 1]) {
        if (neighborY < 0 || neighborY >= H) continue;
        let inRun = false;
        for (let scanX = left; scanX <= right; scanX++) {
          const matched = matches(neighborY * W + scanX);
          if (matched && !inRun) stack.push([scanX, neighborY]);
          inRun = matched;
        }
      }
    }
    pushHistory();
    fillContext.putImageData(image, 0, 0);
    if (textFrameBase) {
      redrawFrameDisplay(current);
      invalidateFrameCache(frames[current]);
    } else {
      commitCanvasToCurrentFrame();
    }
    drawMain();
    syncFrameData();
    persist();
  }

  function openFillSettings() {
    $('#fillColorPreview').style.background = color;
    $('#fillColorHex').textContent = color.toUpperCase();
    $('#fillToleranceRange').value = fillTolerance;
    $('#fillToleranceValue').textContent = `${fillTolerance}%`;
    $('#fillSettingsModal').hidden = false;
  }
  const fillToolButton = document.querySelector('.tool[data-tool="fill"]');
  fillToolButton.addEventListener('pointerdown', () => {
    clearTimeout(fillHoldTimer);
    fillHoldTriggered = false;
    fillHoldTimer = setTimeout(() => {
      fillHoldTriggered = true;
      openFillSettings();
    }, 475);
  });
  fillToolButton.addEventListener('pointerup', () => {
    clearTimeout(fillHoldTimer);
    if (fillHoldTriggered) setTimeout(() => { fillHoldTriggered = false; }, 700);
  });
  fillToolButton.addEventListener('pointercancel', () => clearTimeout(fillHoldTimer));
  fillToolButton.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    fillHoldTriggered = true;
    openFillSettings();
    setTimeout(() => { fillHoldTriggered = false; }, 700);
  });
  $('#closeFillSettings').addEventListener('click', () => { $('#fillSettingsModal').hidden = true; });
  $('#fillSettingsModal').addEventListener('click', (event) => {
    if (event.target.id === 'fillSettingsModal') event.currentTarget.hidden = true;
  });
  $('#fillToleranceRange').addEventListener('input', (event) => {
    fillTolerance = Number(event.target.value);
    $('#fillToleranceValue').textContent = `${fillTolerance}%`;
    persist();
  });

  function beginDrawing(event) {
    drawing = true;
    drawPointerId = event.pointerId;
    strokeFrameSnapshot = makeCanvas();
    strokeFrameSnapshot.getContext('2d').drawImage(frames[current], 0, 0);
    strokeBuffer = makeCanvas();
    strokeBase = makeCanvas();
    const textFrame = frameHasEditableTexts(current);
    if (textFrame) strokeBase.getContext('2d').drawImage(ensureFrameTextBase(current), 0, 0);
    else strokeBase.getContext('2d').drawImage(art, 0, 0);
    undoStackBeforeStroke = undoStack.slice();
    redoStackBeforeStroke = redoStack.slice();
    pushHistory();
    startPoint = guideShouldSnapTool() ? snapPointToGuide(point(event)) : point(event);
    previousPoint = startPoint;
    if (tool === 'brush') {
      const strokeCtx = strokeBuffer.getContext('2d');
      const style = activeBrushStyle();
      if (style === 'solid' && brushTip === 'square') {
        strokeCtx.save();
        strokeCtx.globalAlpha = 1;
        strokeCtx.fillStyle = color;
        strokeCtx.fillRect(startPoint.x - size / 2, startPoint.y - size / 2, size, size);
        strokeCtx.restore();
      } else if (style === 'solid' && brushTip === 'round') {
        strokeCtx.save();
        strokeCtx.globalAlpha = 1;
        strokeCtx.fillStyle = color;
        strokeCtx.beginPath();
        strokeCtx.arc(startPoint.x, startPoint.y, size / 2, 0, Math.PI * 2);
        strokeCtx.fill();
        strokeCtx.restore();
      } else {
        drawSegment(startPoint, { x: startPoint.x + 0.01, y: startPoint.y });
      }
      flushStrokePreview();
    } else if (tool === 'eraser') {
      const eraseTarget = textFrame ? strokeBase.getContext('2d') : ctx;
      eraseTarget.save();
      setStrokeStyle(eraseTarget);
      eraseTarget.globalCompositeOperation = 'destination-out';
      eraseTarget.globalAlpha = 1;
      eraseTarget.beginPath();
      eraseTarget.arc(startPoint.x, startPoint.y, size / 2, 0, Math.PI * 2);
      eraseTarget.fill();
      eraseTarget.restore();
      if (textFrame) previewTextFrame();
    } else if (tool === 'smudge') {
      // El muestreo ocurre al mover: el primer punto es el origen del arrastre.
      previousPoint = startPoint;
    }
  }
  // ---- Huesos (beta) ------------------------------------------------------
  // Cadena de huesos por clip: adjunta capas, rota con IK básico (FK) y
  // registra la pose como keyframes de capa en el fotograma actual.
  function editableBonesClip() {
    const clip = activeClip();
    return isEditableClip(clip) && timelineMode === 'frames' ? clip : null;
  }
  function clipBones() {
    const clip = editableBonesClip();
    if (!clip) return [];
    if (!Array.isArray(clip.bones)) clip.bones = [];
    return clip.bones;
  }
  function activeBone() {
    return clipBones().find((bone) => bone.id === activeBoneId) || null;
  }
  function boneParent(bone, bones = clipBones()) {
    return bones.find((item) => item.id === bone.parent) || null;
  }
  function boneRoot(bone, bones = clipBones()) {
    const parent = boneParent(bone, bones);
    if (!parent) return { x: Number(bone.x) || 0, y: Number(bone.y) || 0 };
    const tip = boneTip(parent, bones);
    // ox/oy es el desfase respecto a la punta del padre: al girar o mover el
    // padre la raíz sigue derivándose de su punta (jerarquía respetada).
    return { x: tip.x + (Number(bone.ox) || 0), y: tip.y + (Number(bone.oy) || 0) };
  }
  function boneTip(bone, bones = clipBones()) {
    const root = boneRoot(bone, bones);
    const radians = (Number(bone.angle) || 0) * Math.PI / 180;
    const length = Number(bone.length) || 110;
    return { x: root.x + Math.cos(radians) * length, y: root.y + Math.sin(radians) * length };
  }
  function boneSubtree(bone, bones = clipBones()) {
    const ids = new Set([bone.id]);
    let grew = true;
    while (grew) {
      grew = false;
      bones.forEach((item) => {
        if (item.parent && ids.has(item.parent) && !ids.has(item.id)) {
          ids.add(item.id);
          grew = true;
        }
      });
    }
    return bones.filter((item) => ids.has(item.id));
  }
  function boneDistanceTo(location, bone, bones) {
    const root = boneRoot(bone, bones);
    const tip = boneTip(bone, bones);
    const dx = tip.x - root.x;
    const dy = tip.y - root.y;
    const lengthSquared = dx * dx + dy * dy || 1;
    let t = ((location.x - root.x) * dx + (location.y - root.y) * dy) / lengthSquared;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(location.x - (root.x + dx * t), location.y - (root.y + dy * t));
  }
  function hitTestBone(location) {
    if (!bonesMode) return null;
    const bones = clipBones();
    for (let index = bones.length - 1; index >= 0; index -= 1) {
      if (boneDistanceTo(location, bones[index], bones) <= 14) return bones[index];
    }
    return null;
  }
  function bonePointerAngle(bone, location) {
    const root = boneRoot(bone);
    return Math.atan2(location.y - root.y, location.x - root.x) * 180 / Math.PI;
  }
  function rotatePointAround(point, center, deltaDegrees) {
    const radians = deltaDegrees * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
  }
  function applyBoneRotation(bone, deltaDegrees) {
    if (!Number.isFinite(deltaDegrees) || Math.abs(deltaDegrees) < 0.0001) return;
    const bones = clipBones();
    const subtree = boneSubtree(bone, bones);
    const subtreeIds = new Set(subtree.map((item) => item.id));
    subtree.forEach((item) => {
      item.angle = Math.max(-360, Math.min(360, (Number(item.angle) || 0) + deltaDegrees));
    });
    const root = boneRoot(bone, bones);
    const clip = editableBonesClip();
    if (!clip) return;
    getClipSublayers(clip).forEach((layer) => {
      if (!layer.bind?.boneId || !subtreeIds.has(layer.bind.boneId)) return;
      const value = normalizedTransform(transformAtFrame(layer, layerEvalFrame(layer)));
      const canvasPoint = rotatePointAround({ x: W / 2 + value.x, y: H / 2 + value.y }, root, deltaDegrees);
      const next = normalizedTransform({
        ...value,
        x: canvasPoint.x - W / 2,
        y: canvasPoint.y - H / 2,
        rotation: (value.rotation || 0) + deltaDegrees,
      });
      if (!Array.isArray(layer.keyframes)) layer.keyframes = [];
      const poseFrame = layerEvalFrame(layer);
      const existing = keyframeAtFrame(layer, poseFrame);
      if (existing) Object.assign(existing, next);
      else layer.keyframes.push({ frame: poseFrame, ...next });
      layer.keyframes.sort((a, b) => a.frame - b.frame);
    });
  }
  function drawBones() {
    // Cada overlay limpia solo su propio lienzo, también al volver a Normal.
    rigctx?.clearRect(0, 0, W, H);
    if (!bonesMode) return;
    const bones = clipBones();
    const guideContext = rigctx;
    if (bones.length && !rigInteractionEnabled && guideContext) {
      guideContext.save();
      guideContext.lineCap = 'round';
      bones.forEach((bone) => {
        const root = boneRoot(bone, bones);
        const tip = boneTip(bone, bones);
        const isActive = bone.id === activeBoneId;
        guideContext.strokeStyle = isActive ? '#e9896e' : 'rgba(223, 222, 228, 0.85)';
        guideContext.fillStyle = isActive ? '#e9896e' : '#8f8e99';
        guideContext.lineWidth = isActive ? 4 : 3;
        guideContext.beginPath();
        guideContext.moveTo(root.x, root.y);
        guideContext.lineTo(tip.x, tip.y);
        guideContext.stroke();
        guideContext.beginPath();
        guideContext.arc(root.x, root.y, isActive ? 6 : 5, 0, Math.PI * 2);
        guideContext.fill();
        guideContext.beginPath();
        guideContext.arc(tip.x, tip.y, isActive ? 5 : 4, 0, Math.PI * 2);
        guideContext.fill();
        if (isActive) {
          guideContext.fillStyle = '#f4a58d';
          guideContext.font = '700 11px sans-serif';
          guideContext.fillText(bone.name, tip.x + 8, tip.y - 8);
        }
      });
      guideContext.restore();
    }
    drawPointRig();
  }
  function syncWorkModeUI() {
    const normalBtn = $('#modeNormalBtn');
    const bonesBtn = $('#modeBonesBtn');
    if (normalBtn) {
      normalBtn.classList.toggle('active', !bonesMode);
      normalBtn.setAttribute('aria-pressed', String(!bonesMode));
    }
    if (bonesBtn) {
      bonesBtn.classList.toggle('active', bonesMode);
      bonesBtn.setAttribute('aria-pressed', String(bonesMode));
    }
    const fab = $('#bonesFab');
    const panel = $('#bonesFabPanel');
    if (fab) {
      fab.hidden = !bonesMode;
      fab.setAttribute('aria-expanded', String(bonesMode && !!panel && !panel.hidden));
    }
    // En Normal el overlay desaparece aunque un redibujado llegue tarde.
    if (pointRigCanvas) pointRigCanvas.hidden = !bonesMode;
    if (!bonesMode) rigctx?.clearRect(0, 0, W, H);
    syncStageSheets();
  }
  // En móvil los paneles se abren como hoja inferior dentro del área de
  // trabajo; el lienzo sube para seguir visible y tocable.
  function syncStageSheets() {
    const wrap = $('#stageWrap');
    if (!wrap) return;
    const bonesPanel = $('#bonesFabPanel');
    wrap.classList.toggle('bones-panel-open', Boolean(bonesPanel && !bonesPanel.hidden));
    wrap.classList.toggle('rig-panel-open', Boolean(rigPanelOpen));
  }
  // Al cambiar de clip el contexto del rig sí se reinicia: otra capa, otro
  // fotograma y otro grafo. Plegar paneles nunca debe hacerlo.
  function resetRigContext() {
    rigTool = 'select';
    rigConnectSourceId = '';
    rigDrag = null;
    if (gestureMode === 'rig') gestureMode = 'none';
  }
  function exitBonesModeForContext() {
    if (!bonesMode) return;
    bonesMode = false;
    if (rigPanelOpen) {
      rigPanelOpen = false;
      rigInteractionEnabled = false;
    }
    boneDrag = null;
    boneMoveMode = false;
    if (gestureMode === 'bone' || gestureMode === 'rig') gestureMode = 'none';
    const panel = $('#bonesFabPanel');
    if (panel) panel.hidden = true;
    syncWorkModeUI();
    emitRigVisibility();
  }
  // Si el usuario pulsa Huesos desde la composición, abrimos el clip de
  // animación activo en modo Fotogramas en lugar de rechazar la acción.
  async function ensureEditableBonesClip() {
    let clip = editableBonesClip();
    if (clip) return clip;
    const fallback = [activeClip(), ...clips].find((item) => isEditableClip(item));
    if (!fallback) {
      notify('Crea un clip de animación para usar Huesos');
      return null;
    }
    if (isPlaying) stopPlayback();
    await selectClip(fallback.id);
    clip = editableBonesClip();
    if (!clip) notify('No se pudo abrir el clip de animación para Huesos');
    return clip;
  }
  async function setWorkMode(mode) {
    const wantBones = mode === 'bones';
    if (wantBones && !editableBonesClip()) {
      const clip = await ensureEditableBonesClip();
      if (!clip) return false;
    }
    if (bonesMode === wantBones) {
      syncWorkModeUI();
      return true;
    }
    bonesMode = wantBones;
    if (!bonesMode) {
      if (rigPanelOpen) setRigPanelOpen(false);
      boneDrag = null;
      boneMoveMode = false;
      if (gestureMode === 'bone' || gestureMode === 'rig') gestureMode = 'none';
      const panel = $('#bonesFabPanel');
      if (panel) panel.hidden = true;
    }
    syncWorkModeUI();
    syncBonesUI();
    drawMain();
    notify(wantBones ? 'Modo Huesos activo' : 'Modo Normal activo');
    return true;
  }
  function toggleBonesPanel(force) {
    const panel = $('#bonesFabPanel');
    if (!panel || !bonesMode) return;
    panel.hidden = typeof force === 'boolean' ? !force : !panel.hidden;
    if (!panel.hidden && rigPanelOpen) setRigPanelOpen(false);
    if (!panel.hidden) renderBonesPanel();
    syncStageSheets();
    syncWorkModeUI();
  }
  function addBoneAt(parent) {
    const clip = editableBonesClip();
    if (!clip) {
      notify('Abre un clip de animación en modo Fotogramas');
      return null;
    }
    const bones = clipBones();
    if (bones.length >= 64) {
      notify('Máximo de huesos alcanzado');
      return null;
    }
    const root = parent ? boneTip(parent, bones) : { x: W / 2, y: H / 2 };
    pushHistory();
    const bone = {
      id: createId(),
      name: `Hueso ${bones.length + 1}`,
      parent: parent ? parent.id : '',
      x: root.x,
      y: root.y,
      angle: parent ? Number(parent.angle) || 0 : -90,
      length: 110,
    };
    bones.push(bone);
    activeBoneId = bone.id;
    syncBonesUI();
    drawMain();
    persist();
    notify(`${bone.name} añadido${parent ? ` a ${parent.name}` : ''}`);
    return bone;
  }
  function deleteBoneSubtree(bone) {
    const clip = editableBonesClip();
    if (!clip) return notify('Abre un clip de animación en modo Fotogramas');
    const doomed = new Set(boneSubtree(bone).map((item) => item.id));
    pushHistory();
    clip.bones = clipBones().filter((item) => !doomed.has(item.id));
    getClipSublayers(clip).forEach((layer) => {
      if (layer.bind && doomed.has(layer.bind.boneId)) delete layer.bind;
    });
    if (doomed.has(activeBoneId)) activeBoneId = '';
    syncBonesUI();
    drawMain();
    syncFrameData();
    persist();
    notify('Hueso eliminado con sus hijos');
  }
  function reparentBone(child, newParent) {
    if (!child) return notify('Selecciona primero el hueso que quieres reubicar');
    if (!newParent) return notify('Elige el nuevo padre en la jerarquía');
    if (child.id === newParent.id) return notify('Un hueso no puede ser su propio padre');
    const bones = clipBones();
    if (boneSubtree(child, bones).some((item) => item.id === newParent.id)) {
      return notify('Ese padre está dentro del subárbol: crearía un ciclo');
    }
    const world = boneRoot(child, bones);
    pushHistory();
    child.parent = newParent.id;
    const parentTip = boneTip(newParent, bones);
    // Conserva la posición visual: el desfase pasa a medirse desde la nueva punta.
    child.ox = world.x - parentTip.x;
    child.oy = world.y - parentTip.y;
    syncBonesUI();
    drawMain();
    persist();
    notify(`${child.name} ahora cuelga de ${newParent.name}`);
  }
  function makeBoneRoot(bone) {
    if (!bone) return notify('Selecciona un hueso primero');
    const world = boneRoot(bone);
    pushHistory();
    bone.parent = '';
    bone.x = world.x;
    bone.y = world.y;
    delete bone.ox;
    delete bone.oy;
    syncBonesUI();
    drawMain();
    persist();
    notify(`${bone.name} es ahora una raíz`);
  }
  function applyBoneTranslation(bone, dx, dy) {
    if (!bone || (!dx && !dy)) return;
    const bones = clipBones();
    const parent = boneParent(bone, bones);
    if (parent) {
      bone.ox = Math.max(-4000, Math.min(4000, (Number(bone.ox) || 0) + dx));
      bone.oy = Math.max(-4000, Math.min(4000, (Number(bone.oy) || 0) + dy));
    } else {
      bone.x = Math.max(-2000, Math.min(4000, (Number(bone.x) || 0) + dx));
      bone.y = Math.max(-2000, Math.min(4000, (Number(bone.y) || 0) + dy));
    }
    // Las capas del subárbol comparten el mismo desplazamiento: la traslación
    // se propaga de forma uniforme por toda la jerarquía.
    const subtreeIds = new Set(boneSubtree(bone, bones).map((item) => item.id));
    const clip = editableBonesClip();
    if (!clip) return;
    getClipSublayers(clip).forEach((layer) => {
      if (!layer.bind?.boneId || !subtreeIds.has(layer.bind.boneId)) return;
      const value = normalizedTransform(transformAtFrame(layer, layerEvalFrame(layer)));
      const next = normalizedTransform({
        ...value,
        x: value.x + dx,
        y: value.y + dy,
      });
      if (!Array.isArray(layer.keyframes)) layer.keyframes = [];
      const poseFrame = layerEvalFrame(layer);
      const existing = keyframeAtFrame(layer, poseFrame);
      if (existing) Object.assign(existing, next);
      else layer.keyframes.push({ frame: poseFrame, ...next });
      layer.keyframes.sort((a, b) => a.frame - b.frame);
    });
  }
  function toggleLayerBoneBinding(layer) {
    const bone = activeBone();
    if (!bone) return notify('Selecciona un hueso primero en la jerarquía');
    const clip = editableBonesClip();
    if (!clip) return notify('Abre un clip de animación en modo Fotogramas');
    pushHistory();
    if (layer.bind?.boneId === bone.id) {
      delete layer.bind;
      notify(`Capa “${layer.name}” suelta de ${bone.name}`);
    } else {
      layer.bind = { boneId: bone.id };
      notify(`Capa “${layer.name}” adjuntada a ${bone.name}`);
    }
    drawMain();
    syncFrameData();
    persist();
    renderBonesPanel();
  }
  function renderBonesPanel() {
    const tree = $('#bonesTree');
    if (tree) {
      tree.innerHTML = '';
      const bones = clipBones();
      const buildRow = (bone, depth) => {
        const row = document.createElement('div');
        row.className = 'bones-tree-row';
        if (bone.id === activeBoneId) row.classList.add('selected');
        row.dataset.boneId = bone.id;
        const label = document.createElement('button');
        label.type = 'button';
        label.className = 'bones-tree-label';
        label.style.paddingLeft = `${6 + depth * 14}px`;
        label.textContent = bone.name;
        label.title = 'Seleccionar hueso';
        row.appendChild(label);
        const actions = document.createElement('span');
        actions.className = 'bones-tree-actions';
        ['child:Añadir hijo:＋', 'reparent:Poner el seleccionado bajo este:⤴', 'delete:Eliminar con sus hijos:✕'].forEach((spec) => {
          const [action, title, glyph] = spec.split(':');
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.boneAction = action;
          button.title = title;
          button.textContent = glyph;
          actions.appendChild(button);
        });
        row.appendChild(actions);
        tree.appendChild(row);
      };
      if (!bones.length) {
        const empty = document.createElement('p');
        empty.className = 'bones-empty';
        empty.textContent = 'Sin huesos todavía: usa “＋ Raíz” o “＋ Añadir”.';
        tree.appendChild(empty);
      } else {
        const rendered = new Set();
        const renderLevel = (parentId, depth) => {
          bones.filter((item) => (item.parent || '') === parentId).forEach((bone) => {
            if (rendered.has(bone.id)) return;
            rendered.add(bone.id);
            buildRow(bone, depth);
            renderLevel(bone.id, depth + 1);
          });
        };
        renderLevel('', 0);
        // Hueos con padre inexistente: se muestran en vez de perderlos.
        bones.forEach((bone) => {
          if (rendered.has(bone.id)) return;
          rendered.add(bone.id);
          buildRow(bone, 0);
        });
      }
    }
    const layersList = $('#bonesLayersList');
    if (layersList) {
      layersList.innerHTML = '';
      const clip = editableBonesClip();
      const layers = clip ? getClipSublayers(clip) : [];
      if (!layers.length) {
        const empty = document.createElement('p');
        empty.className = 'bones-empty';
        empty.textContent = 'Sin capas en este clip.';
        layersList.appendChild(empty);
      } else {
        const bones = clipBones();
        layers.forEach((layer) => {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'bones-layer-row';
          const bound = layer.bind?.boneId ? bones.find((item) => item.id === layer.bind.boneId) : null;
          row.classList.toggle('bound', !!bound);
          const name = document.createElement('span');
          name.className = 'bones-layer-name';
          name.textContent = layer.name;
          const bind = document.createElement('span');
          bind.className = 'bones-layer-bind';
          bind.textContent = bound ? `↔ ${bound.name}` : 'sin hueso';
          row.append(name, bind);
          row.addEventListener('click', () => toggleLayerBoneBinding(layer));
          layersList.appendChild(row);
        });
      }
    }
    const moveBtn = $('#boneMoveToolBtn');
    if (moveBtn) {
      moveBtn.classList.toggle('active', boneMoveMode);
      moveBtn.setAttribute('aria-pressed', String(boneMoveMode));
    }
    const stateChip = $('#bonesPanelState');
    if (stateChip) {
      const selected = activeBone();
      // El chip conserva y muestra la herramienta activa al plegar y abrir.
      stateChip.textContent = `${boneMoveMode ? 'Mover' : 'Girar'} · ${selected ? selected.name : 'sin hueso'}`;
      stateChip.title = boneMoveMode ? 'Herramienta activa: mover huesos' : 'Herramienta activa: girar huesos';
    }
    const fab = $('#bonesFab');
    if (fab) fab.setAttribute('aria-expanded', String(Boolean(bonesMode && $('#bonesFabPanel') && !$('#bonesFabPanel').hidden)));
    const note = $('#bonesHierarchyNote');
    if (note) {
      const selected = activeBone();
      note.textContent = selected
        ? `${selected.name} seleccionado · arrastra en el lienzo para ${boneMoveMode ? 'trasladarlo' : 'girarlo'}`
        : 'Toca un hueso para seleccionarlo; reordena con los botones de cada fila.';
    }
  }
  function syncBonesUI() {
    syncWorkModeUI();
    renderBonesPanel();
  }
  $('#modeNormalBtn').addEventListener('click', () => setWorkMode('normal'));
  $('#modeBonesBtn').addEventListener('click', () => setWorkMode('bones'));
  $('#bonesFab').addEventListener('click', () => toggleBonesPanel());
  $('#bonesPanelClose').addEventListener('click', () => toggleBonesPanel(false));
  $('#openPointRigBtn').addEventListener('click', () => setRigPanelOpen(true));
  $('#boneAddRootBtn').addEventListener('click', () => addBoneAt(null));
  $('#boneAddChildBtn').addEventListener('click', () => {
    const parent = activeBone();
    if (!parent) return notify('Selecciona un hueso padre primero');
    addBoneAt(parent);
  });
  $('#boneAddBtn').addEventListener('click', () => addBoneAt(activeBone()));
  $('#boneDeleteBtn').addEventListener('click', () => {
    const bone = activeBone();
    if (!bone) return notify('Selecciona un hueso primero');
    deleteBoneSubtree(bone);
  });
  $('#boneMoveToolBtn').addEventListener('click', () => {
    boneMoveMode = !boneMoveMode;
    renderBonesPanel();
    notify(boneMoveMode ? 'Arrastrar un hueso ahora lo traslada' : 'Arrastrar un hueso ahora lo gira');
  });
  $('#bonesTree').addEventListener('click', (event) => {
    const row = event.target.closest('.bones-tree-row');
    if (!row) return;
    const bone = clipBones().find((item) => item.id === row.dataset.boneId);
    if (!bone) return;
    const actionBtn = event.target.closest('[data-bone-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.boneAction;
      if (action === 'child') addBoneAt(bone);
      else if (action === 'reparent') reparentBone(activeBone(), bone);
      else if (action === 'delete') deleteBoneSubtree(bone);
      return;
    }
    activeBoneId = bone.id;
    syncBonesUI();
    drawMain();
  });
  $('#bonesFabPanel').addEventListener('click', (event) => {
    const nudge = event.target.closest('[data-nudge]');
    if (!nudge) return;
    const bone = activeBone();
    if (!bone) return notify('Selecciona un hueso primero');
    const step = 8;
    const deltas = { up: [0, -step], down: [0, step], left: [-step, 0], right: [step, 0] };
    const [dx, dy] = deltas[nudge.dataset.nudge] || [0, 0];
    pushHistory();
    applyBoneTranslation(bone, dx, dy);
    drawMain();
    syncFrameData();
    persist();
    notify(`${bone.name} movido`);
  });

  // ---- Rig por puntos: modelo compartido con React y con el lienzo ---------
  function ensureClipRig(clip = editableBonesClip()) {
    if (!clip) return null;
    const layers = getClipSublayers(clip);
    clip.rig = normalizeRig(clip.rig, Array.isArray(clip.bones) ? clip.bones : [], layers);
    return clip.rig;
  }
  function currentRigFrame(clip = editableBonesClip()) {
    if (!clip) return 0;
    const layer = activeSublayer(clip);
    if (!layer) return current;
    return layerIsFreeLayer(layer) ? framePlaybackCursor : sublayerFrameStartTime(clip, layer, current);
  }
  function emitRigChange() {
    rigRevision += 1;
    window.dispatchEvent(new CustomEvent(RIG_CHANGE_EVENT, { detail: rigRevision }));
  }
  function emitRigVisibility() {
    window.dispatchEvent(new CustomEvent(RIG_VISIBILITY_EVENT, { detail: rigPanelOpen }));
  }
  function selectedRigBinding(clip = editableBonesClip()) {
    if (!clip?.rig) return null;
    if (activeRigLayerId) {
      const selected = layerBinding(clip.rig, activeRigLayerId);
      if (selected) return selected;
    }
    if (activeRigPointId) {
      const layerId = pointLayerIds(clip.rig, activeRigPointId)[0] || '';
      return layerId ? layerBinding(clip.rig, layerId) || null : null;
    }
    return null;
  }
  function prepareLegacyLayersForRig(clip, layerIds) {
    const ids = new Set(layerIds.filter(Boolean));
    getClipSublayers(clip).forEach((layer) => {
      // El bind 1:1 sigue disponible para la herramienta legacy, pero no debe
      // competir con el nuevo rig cuando el usuario posa la misma capa.
      if (ids.has(layer.id) && layer.bind) delete layer.bind;
    });
  }
  function commitRigDraft(clip, draft, message = '', legacyLayerIds = []) {
    pushHistory();
    clip.rig = draft;
    prepareLegacyLayersForRig(clip, legacyLayerIds);
    drawMain();
    persist();
    emitRigChange();
    if (message) notify(message);
  }
  function copyRigBindingForSnapshot(binding) {
    if (!binding) return null;
    return {
      ...binding,
      pointIds: [...binding.pointIds],
      mesh: { ...binding.mesh, pointIds: [...binding.mesh.pointIds] },
    };
  }
  function rigSnapshot() {
    const clip = editableBonesClip();
    const layers = clip ? getClipSublayers(clip) : [];
    const frame = currentRigFrame(clip);
    const rig = clip?.rig || null;
    const positions = rig ? positionsAtFrame(rig, frame) : {};
    return {
      ready: true,
      revision: rigRevision,
      open: rigPanelOpen,
      clipId: clip?.id || '',
      frame,
      tool: rigTool,
      connectSourceId: rigConnectSourceId,
      selectedPointId: activeRigPointId,
      selectedLayerId: activeRigLayerId,
      poseCount: rig?.poses.length || 0,
      points: rig ? rig.points.map((point) => ({
        ...point,
        x: positions[point.id]?.x ?? point.x,
        y: positions[point.id]?.y ?? point.y,
        restX: point.x,
        restY: point.y,
        layerIds: pointLayerIds(rig, point.id),
      })) : [],
      connections: rig ? rig.connections.map((connection) => ({ ...connection })) : [],
      layers: layers.map((layer, index) => ({
        id: layer.id,
        name: layer.name,
        color: RIG_LAYER_COLORS[index % RIG_LAYER_COLORS.length],
        legacyBoneId: layer.bind?.boneId || '',
        binding: copyRigBindingForSnapshot(rig ? layerBinding(rig, layer.id) : null),
      })),
    };
  }
  function setRigPanelOpen(open) {
    const clip = editableBonesClip();
    if (open && !clip) {
      notify('Abre un clip de animación en modo Fotogramas para usar el rig por puntos');
      return false;
    }
    rigPanelOpen = Boolean(open && clip);
    rigInteractionEnabled = rigPanelOpen;
    if (rigPanelOpen) {
      ensureClipRig(clip);
      const layers = getClipSublayers(clip);
      if (!layers.some((layer) => layer.id === activeRigLayerId)) {
        activeRigLayerId = activeSublayerId || layers[0]?.id || '';
      }
      const legacyPanel = $('#bonesFabPanel');
      if (legacyPanel) legacyPanel.hidden = true;
      syncWorkModeUI();
    } else {
      rigDrag = null;
      if (gestureMode === 'rig') gestureMode = 'none';
    }
    syncStageSheets();
    drawMain();
    emitRigVisibility();
    emitRigChange();
    return true;
  }
  function setRigTool(nextTool) {
    rigTool = ['select', 'add', 'connect'].includes(nextTool) ? nextTool : 'select';
    rigConnectSourceId = '';
    emitRigChange();
    notify(rigTool === 'add' ? 'Toca el lienzo para colocar un punto'
      : rigTool === 'connect' ? 'Toca un punto de origen y después uno de destino' : 'Selecciona y arrastra los puntos del rig');
  }
  function selectRigLayer(layerId) {
    const clip = editableBonesClip();
    if (!clip || !getClipSublayers(clip).some((layer) => layer.id === layerId)) return;
    activeRigLayerId = layerId;
    const binding = clip.rig ? layerBinding(clip.rig, layerId) : null;
    if (binding?.pointIds.length && !binding.pointIds.includes(activeRigPointId)) activeRigPointId = binding.primaryPointId || binding.pointIds[0];
    drawMain();
    emitRigChange();
  }
  function selectRigPoint(pointId, fromCanvas = false) {
    const clip = editableBonesClip();
    const point = clip?.rig?.points.find((item) => item.id === pointId);
    if (!clip || !point) return false;
    activeRigPointId = pointId;
    const associations = pointLayerIds(clip.rig, pointId);
    if (associations.length && !associations.includes(activeRigLayerId)) activeRigLayerId = associations[0];
    if (fromCanvas && rigTool === 'connect') {
      if (!rigConnectSourceId) {
        rigConnectSourceId = pointId;
        notify(`Origen: ${point.name}. Ahora toca el destino`);
      } else if (rigConnectSourceId === pointId) {
        rigConnectSourceId = '';
        notify('Conexión cancelada');
      } else {
        const draft = cloneRig(clip.rig);
        const connection = connectRigPoints(draft, rigConnectSourceId, pointId);
        if (!connection) {
          notify('Esa conexión ya existe o crearía un ciclo');
          return false;
        }
        const source = clip.rig.points.find((item) => item.id === rigConnectSourceId);
        rigConnectSourceId = '';
        commitRigDraft(clip, draft, `${source?.name || 'Punto'} conectado con ${point.name}`);
        return true;
      }
    }
    drawMain();
    emitRigChange();
    return true;
  }
  function createRigPointAt(location, connectTo = '') {
    const clip = editableBonesClip();
    if (!clip) return null;
    const rig = ensureClipRig(clip);
    if (rig.points.length >= 256) return notify('Máximo de 256 puntos alcanzado'), null;
    const draft = cloneRig(rig);
    const point = addRigPoint(draft, {
      x: location.x,
      y: location.y,
      name: `Punto ${draft.points.length + 1}`,
      role: connectTo ? 'joint' : 'pivot',
    });
    if (!point) return null;
    if (connectTo && !connectRigPoints(draft, connectTo, point.id)) return notify('No se pudo conectar el nuevo punto'), null;
    if (activeRigLayerId) setPointAssociation(draft, activeRigLayerId, point.id, true);
    captureRigPose(draft, currentRigFrame(clip));
    activeRigPointId = point.id;
    commitRigDraft(clip, draft, `${point.name} añadido${activeRigLayerId ? ' y vinculado a la capa seleccionada' : ''}`);
    return point;
  }
  function addChildRigPoint() {
    const clip = editableBonesClip();
    const source = clip?.rig?.points.find((point) => point.id === activeRigPointId);
    if (!clip || !source) return notify('Selecciona un punto de origen primero');
    const positions = positionsAtFrame(clip.rig, currentRigFrame(clip));
    const origin = positions[source.id] || source;
    return createRigPointAt({ x: origin.x + 80, y: origin.y + 80 }, source.id);
  }
  function deleteActiveRigPoint() {
    const clip = editableBonesClip();
    if (!clip?.rig || !activeRigPointId) return notify('Selecciona un punto primero');
    const draft = cloneRig(clip.rig);
    if (!removeRigPoint(draft, activeRigPointId)) return;
    activeRigPointId = '';
    rigConnectSourceId = '';
    commitRigDraft(clip, draft, 'Punto y sus asociaciones eliminados');
  }
  function deleteRigConnection(connectionId) {
    const clip = editableBonesClip();
    if (!clip?.rig) return;
    const draft = cloneRig(clip.rig);
    if (!removeRigConnection(draft, connectionId)) return;
    commitRigDraft(clip, draft, 'Conexión eliminada; los puntos se conservan');
  }
  function insertRigJoint(connectionId) {
    const clip = editableBonesClip();
    if (!clip?.rig) return;
    const connection = clip.rig.connections.find((item) => item.id === connectionId);
    if (!connection) return;
    const before = positionsAtFrame(clip.rig, currentRigFrame(clip));
    const draft = cloneRig(clip.rig);
    const joint = insertJointOnConnection(draft, connectionId);
    if (!joint) return notify('No se pudo insertar la articulación');
    const midpoint = {
      x: ((before[connection.from]?.x ?? 0) + (before[connection.to]?.x ?? 0)) / 2,
      y: ((before[connection.from]?.y ?? 0) + (before[connection.to]?.y ?? 0)) / 2,
    };
    const positions = positionsAtFrame(draft, currentRigFrame(clip));
    positions[joint.id] = midpoint;
    writeRigPositions(draft, currentRigFrame(clip), positions);
    const layerIds = new Set([...pointLayerIds(clip.rig, connection.from), ...pointLayerIds(clip.rig, connection.to)]);
    layerIds.forEach((layerId) => setPointAssociation(draft, layerId, joint.id, true));
    activeRigPointId = joint.id;
    commitRigDraft(clip, draft, 'Articulación insertada en el punto medio');
  }
  function setActiveRigPointRole(role) {
    const clip = editableBonesClip();
    if (!clip?.rig || !['pivot', 'joint', 'end'].includes(role)) return;
    const draft = cloneRig(clip.rig);
    const point = draft.points.find((item) => item.id === activeRigPointId);
    if (!point) return notify('Selecciona un punto primero');
    point.role = role;
    commitRigDraft(clip, draft, `Función del punto: ${role === 'pivot' ? 'pivote' : role === 'joint' ? 'articulación' : 'extremo'}`);
  }
  function changeRigAssociation(layerId, pointId, associated) {
    const clip = editableBonesClip();
    if (!clip) return;
    const rig = ensureClipRig(clip);
    const draft = cloneRig(rig);
    if (!setPointAssociation(draft, layerId, pointId, associated)) return;
    activeRigLayerId = layerId;
    activeRigPointId = pointId;
    commitRigDraft(clip, draft, associated ? 'Punto asociado a la capa' : 'Asociación eliminada; la capa no se duplica');
  }
  function changePrimaryRigPoint(layerId, pointId) {
    const clip = editableBonesClip();
    if (!clip?.rig) return;
    const draft = cloneRig(clip.rig);
    if (!setPrimaryPoint(draft, layerId, pointId)) return notify('Asocia el punto a la capa antes de hacerlo principal');
    activeRigLayerId = layerId;
    activeRigPointId = pointId;
    commitRigDraft(clip, draft, 'Punto principal de transformación actualizado');
  }
  function changeRigLayerMode(layerId, mode) {
    const clip = editableBonesClip();
    if (!clip) return;
    const rig = ensureClipRig(clip);
    const draft = cloneRig(rig);
    const binding = setLayerMode(draft, layerId, mode);
    activeRigLayerId = layerId;
    commitRigDraft(clip, draft, mode === 'deform'
      ? `Deformable: malla no destructiva${binding.pointIds.length < 3 ? ' (necesita 3 puntos para deformar)' : ''}`
      : 'Transformación rígida: se conservan forma y escala');
  }
  function changeRigMeshResolution(layerId, columns, rows) {
    const clip = editableBonesClip();
    if (!clip?.rig) return;
    const draft = cloneRig(clip.rig);
    setMeshResolution(draft, layerId, columns, rows);
    commitRigDraft(clip, draft, `Malla actualizada: ${Math.round(columns)} × ${Math.round(rows)}`);
  }
  function translateActiveRig(dx, dy) {
    const clip = editableBonesClip();
    const binding = selectedRigBinding(clip);
    if (!clip?.rig || !binding?.pointIds.length) return notify('Selecciona una capa con puntos asociados');
    const draft = cloneRig(clip.rig);
    translateRigPoints(draft, binding.pointIds, { x: dx, y: dy }, currentRigFrame(clip));
    commitRigDraft(clip, draft, 'Desplazamiento registrado en la pose', [binding.layerId]);
  }
  function rotateActiveRig(degrees) {
    const clip = editableBonesClip();
    const binding = selectedRigBinding(clip);
    if (!clip?.rig || !binding?.pointIds.length || !binding.primaryPointId) return notify('Selecciona una capa y su punto principal');
    const draft = cloneRig(clip.rig);
    rotateRigPoints(draft, binding.pointIds, binding.primaryPointId, degrees, currentRigFrame(clip));
    commitRigDraft(clip, draft, `Rotación de ${degrees}° registrada en la pose`, [binding.layerId]);
  }
  function resetActiveRigPose() {
    const clip = editableBonesClip();
    const binding = selectedRigBinding(clip);
    if (!clip?.rig || !binding?.pointIds.length) return notify('Selecciona una capa con puntos asociados');
    const frame = currentRigFrame(clip);
    const base = basePositions(clip.rig);
    const draft = cloneRig(clip.rig);
    const positions = positionsAtFrame(draft, frame);
    binding.pointIds.forEach((id) => { if (base[id]) positions[id] = { ...base[id] }; });
    writeRigPositions(draft, frame, positions);
    commitRigDraft(clip, draft, 'Puntos restablecidos en este fotograma', [binding.layerId]);
  }
  function hitTestRigPoint(location) {
    const clip = editableBonesClip();
    if (!clip?.rig || !rigInteractionEnabled) return null;
    const positions = positionsAtFrame(clip.rig, currentRigFrame(clip));
    for (let index = clip.rig.points.length - 1; index >= 0; index -= 1) {
      const point = clip.rig.points[index];
      const position = positions[point.id] || point;
      if (Math.hypot(location.x - position.x, location.y - position.y) <= 15) return point;
    }
    return null;
  }
  function moveActiveRigPoint(location) {
    const clip = editableBonesClip();
    if (!clip?.rig || !rigDrag) return;
    if (!rigDrag.history) {
      pushHistory();
      rigDrag.history = true;
      if (rigDrag.layerId) prepareLegacyLayersForRig(clip, [rigDrag.layerId]);
    }
    const binding = rigDrag.layerId ? layerBinding(clip.rig, rigDrag.layerId) : null;
    moveRigPoint(clip.rig, rigDrag.pointId, location, rigDrag.frame, binding || undefined);
    drawMain();
    emitRigChange();
  }
  function drawPointRig() {
    const clip = editableBonesClip();
    const guideContext = rigctx;
    if (!bonesMode || !rigInteractionEnabled || !clip?.rig || !guideContext) return;
    const frame = currentRigFrame(clip);
    const positions = positionsAtFrame(clip.rig, frame);
    const layers = getClipSublayers(clip);
    // El lienzo lógico puede verse mucho más pequeño (móvil): compensamos para
    // que los grosores se lean igual en pantalla sin depender del zoom.
    const shownWidth = pointRigCanvas.clientWidth || W;
    const density = Math.max(1, Math.min(6, W / shownWidth));
    const px = (value) => value * density;
    const selectedBinding = activeRigLayerId ? layerBinding(clip.rig, activeRigLayerId) : null;
    const layerColor = (layerId) => {
      const index = layers.findIndex((layer) => layer.id === layerId);
      return RIG_LAYER_COLORS[Math.max(0, index) % RIG_LAYER_COLORS.length];
    };
    guideContext.save();
    guideContext.lineCap = 'round';
    guideContext.lineJoin = 'round';
    guideContext.setLineDash([]);

    // Silueta cyan inspirada en la referencia. El trazo oscuro exterior es
    // sutil y mantiene la lectura tanto sobre papel blanco como sobre tinta.
    clip.rig.connections.forEach((connection) => {
      const from = positions[connection.from];
      const to = positions[connection.to];
      if (!from || !to) return;
      const highlighted = selectedBinding?.pointIds.includes(connection.from)
        && selectedBinding.pointIds.includes(connection.to);
      const alpha = activeRigLayerId ? (highlighted ? 0.96 : 0.22) : 0.82;
      guideContext.beginPath();
      guideContext.moveTo(from.x, from.y);
      guideContext.lineTo(to.x, to.y);
      guideContext.globalAlpha = alpha * 0.42;
      guideContext.strokeStyle = '#06272d';
      guideContext.lineWidth = px(highlighted ? 8.4 : 6.6);
      guideContext.stroke();
      guideContext.globalAlpha = alpha;
      guideContext.strokeStyle = highlighted ? '#20ddd4' : '#12bdb7';
      guideContext.lineWidth = px(highlighted ? 5.2 : 4.2);
      guideContext.stroke();
    });

    clip.rig.points.forEach((point) => {
      const position = positions[point.id] || point;
      const layerIds = pointLayerIds(clip.rig, point.id);
      const belongsToSelected = Boolean(selectedBinding?.pointIds.includes(point.id));
      const selected = point.id === activeRigPointId;
      const connecting = point.id === rigConnectSourceId;
      const primary = selectedBinding?.primaryPointId === point.id;
      const alpha = selected || connecting ? 1 : activeRigLayerId ? (belongsToSelected ? 1 : 0.22) : 0.88;

      // Cada asociación ocupa un segmento del halo. Así muchos vínculos no
      // producen cilindros de anillos ni ocultan el nodo cyan.
      const segment = Math.PI * 2 / Math.max(1, layerIds.length);
      const gap = layerIds.length > 1 ? Math.min(0.2, segment * 0.18) : 0;
      layerIds.forEach((layerId, index) => {
        guideContext.globalAlpha = alpha * 0.9;
        guideContext.strokeStyle = layerColor(layerId);
        guideContext.lineWidth = px(belongsToSelected ? 3.1 : 2.4);
        guideContext.beginPath();
        guideContext.arc(position.x, position.y, px(selected ? 14.5 : 12.5),
          -Math.PI / 2 + index * segment + gap / 2,
          -Math.PI / 2 + (index + 1) * segment - gap / 2);
        guideContext.stroke();
      });

      const radius = px(selected || connecting ? 9.5 : point.role === 'pivot' ? 8.5 : point.role === 'joint' ? 7.5 : 6.5);
      guideContext.globalAlpha = alpha;
      guideContext.fillStyle = connecting ? '#ffe08a' : selected ? '#ffb38a' : layerIds.length ? '#18d7cf' : '#8b9aa3';
      guideContext.strokeStyle = selected || connecting ? '#fff5ec' : '#073c44';
      guideContext.lineWidth = px(selected || connecting ? 2.6 : 1.8);
      guideContext.beginPath();
      guideContext.arc(position.x, position.y, radius, 0, Math.PI * 2);
      guideContext.fill();
      guideContext.stroke();
      if (primary) {
        guideContext.beginPath();
        guideContext.arc(position.x, position.y, px(2.5), 0, Math.PI * 2);
        guideContext.fillStyle = selected || connecting ? '#07333a' : '#eafffd';
        guideContext.fill();
      }

      // Solo el punto consultado lleva nombre; el resto del esqueleto queda limpio.
      if (selected) {
        guideContext.globalAlpha = 1;
        guideContext.font = `600 ${Math.round(px(13))}px system-ui, sans-serif`;
        guideContext.textAlign = 'left';
        guideContext.textBaseline = 'middle';
        const labelWidth = guideContext.measureText(point.name).width + px(8);
        const labelX = Math.max(px(6), Math.min(W - labelWidth - px(6), position.x + px(17)));
        const labelY = Math.max(px(14), Math.min(H - px(10), position.y - px(16)));
        guideContext.strokeStyle = 'rgba(5, 18, 24, 0.88)';
        guideContext.lineWidth = px(3);
        guideContext.strokeText(point.name, labelX, labelY);
        guideContext.fillStyle = '#f4fffd';
        guideContext.fillText(point.name, labelX, labelY);
      }
    });
    guideContext.restore();
  }

  // Interfaz pública estrechamente tipada en src/rig/bridge.ts. El motor sigue
  // siendo propietario de los datos; React solo solicita comandos y snapshots.
  window.CinnamonRigBridge = {
    getSnapshot: rigSnapshot,
    setPanelOpen: setRigPanelOpen,
    setTool: setRigTool,
    selectLayer: selectRigLayer,
    selectPoint: (pointId) => selectRigPoint(pointId, false),
    addChild: addChildRigPoint,
    deletePoint: deleteActiveRigPoint,
    deleteConnection: deleteRigConnection,
    insertJoint: insertRigJoint,
    setPointRole: setActiveRigPointRole,
    setAssociation: changeRigAssociation,
    setPrimaryPoint: changePrimaryRigPoint,
    setLayerMode: changeRigLayerMode,
    setMeshResolution: changeRigMeshResolution,
    translate: translateActiveRig,
    rotate: rotateActiveRig,
    resetPose: resetActiveRigPose,
  };
  window.dispatchEvent(new CustomEvent('cinnamon:rig-ready'));

  // ---- Herramienta Texto + importación de fuentes TTF/OTF ----------------
  function syncTextFontOptions() {
    const select = $('#textFontSelect');
    if (!select) return;
    const previous = select.value;
    select.innerHTML = '';
    [...SYSTEM_FONTS, ...importedFonts.map((font) => font.name)].forEach((family) => {
      const option = document.createElement('option');
      option.value = family;
      option.textContent = importedFonts.some((font) => font.name === family) ? `${family} (importada)` : family;
      select.append(option);
    });
    if ([...select.options].some((option) => option.value === previous)) select.value = previous;
    const status = $('#textFontStatus');
    if (status) status.textContent = importedFonts.length
      ? `Fuentes del sistema · ${importedFonts.length} importada${importedFonts.length === 1 ? '' : 's'}`
      : 'Fuentes del sistema';
  }
  async function registerImportedFont(font, save = true) {
    if (!font?.name || typeof font.dataURL !== 'string') return false;
    if (!importedFonts.some((item) => item.name === font.name)) {
      importedFonts.push({ name: font.name, dataURL: font.dataURL });
    }
    if (typeof window.FontFace === 'function') {
      try {
        const face = new window.FontFace(font.name, `url(${font.dataURL})`);
        await face.load();
        document.fonts.add(face);
      } catch (error) {
        console.warn('No se pudo cargar la fuente importada', font.name, error);
      }
    }
    if (save) {
      try {
        localStorage.setItem('cinnamon-fonts-v1', JSON.stringify(importedFonts));
      } catch (error) {
        notify('No se pudo guardar la fuente: almacenamiento lleno');
        return false;
      }
    }
    syncTextFontOptions();
    return true;
  }
  (async function loadImportedFonts() {
    try {
      const saved = JSON.parse(localStorage.getItem('cinnamon-fonts-v1') || '[]');
      if (Array.isArray(saved)) {
        for (const font of saved) await registerImportedFont(font, false);
      }
    } catch (error) { /* fuente opcional */ }
    syncTextFontOptions();
  })();
  function textEntryAt(location) {
    const entries = textsForFrame(current);
    if (!entries.length) return null;
    const context = art.getContext('2d');
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      context.save();
      context.font = `${entry.italic ? 'italic ' : ''}${entry.bold ? 'bold ' : ''}${Math.max(8, Number(entry.size) || 32)}px ${entry.font || 'sans-serif'}`;
      const width = context.measureText(entry.text).width || 0;
      context.restore();
      const height = (Number(entry.size) || 32) * 1.25;
      if (location.x >= entry.x - 6 && location.x <= entry.x + width + 6
        && location.y >= entry.y - 6 && location.y <= entry.y + height) return entry;
    }
    return null;
  }
  function openTextEditor(target) {
    const layer = editableTimelineLayer();
    if (!layer) {
      notify('Abre primero un clip de animación o referencia');
      setTool('brush');
      return;
    }
    const existing = target && target.id ? target : null;
    textDraft = existing
      ? { id: existing.id, frame: existing.frame, x: existing.x, y: existing.y }
      : { id: null, frame: current, x: Math.max(0, Math.round(target?.x ?? 48)), y: Math.max(0, Math.round(target?.y ?? 48)) };
    $('#textModalTitle').textContent = existing ? 'Editar texto' : 'Agregar texto';
    $('#textInput').value = existing?.text ?? '';
    $('#textSizeInput').value = String(existing?.size ?? 42);
    $('#textColorInput').value = existing?.color ?? '#1b1c22';
    syncTextFontOptions();
    const fontSelect = $('#textFontSelect');
    const wantedFont = existing?.font || 'sans-serif';
    fontSelect.value = [...fontSelect.options].some((option) => option.value === wantedFont) ? wantedFont : 'sans-serif';
    $('#deleteTextBtn').hidden = !existing;
    $('#textModal').hidden = false;
    setTimeout(() => $('#textInput').focus(), 40);
  }
  function closeTextEditor() {
    $('#textModal').hidden = true;
    textDraft = null;
  }
  function applyTextFromModal() {
    const layer = editableTimelineLayer();
    if (!layer || !textDraft) return closeTextEditor();
    const text = $('#textInput').value;
    if (!text.trim()) return notify('Escribe un texto o cancela');
    const frame = textDraft.frame;
    if (!Number.isInteger(frame) || frame < 0 || frame >= frames.length) {
      closeTextEditor();
      return notify('Fotograma no disponible');
    }
    const size = Math.max(8, Math.min(400, Number($('#textSizeInput').value) || 32));
    const color = $('#textColorInput').value || '#1b1c22';
    const font = $('#textFontSelect').value || 'sans-serif';
    pushHistory();
    ensureFrameTextBase(frame);
    const list = activeLayerTexts(layer);
    const existing = textDraft.id ? list.find((item) => item.id === textDraft.id) : null;
    if (existing) {
      Object.assign(existing, { text, size, color, font });
    } else {
      list.push({
        id: createId(), frame, text, x: textDraft.x, y: textDraft.y,
        size, color, font, bold: false, italic: false,
      });
    }
    redrawFrameDisplay(frame);
    closeTextEditor();
    drawMain();
    syncFrameData();
    persist();
    notify('Texto aplicado');
  }
  function deleteTextFromModal() {
    const layer = editableTimelineLayer();
    if (!layer || !textDraft?.id) return closeTextEditor();
    const frame = textDraft.frame;
    pushHistory();
    const list = activeLayerTexts(layer);
    const index = list.findIndex((item) => item.id === textDraft.id);
    if (index >= 0) list.splice(index, 1);
    if (frame >= 0 && frame < frames.length) {
      redrawFrameDisplay(frame);
      if (!textsForFrame(frame, layer).length) frameTextBases[frame] = null;
    }
    closeTextEditor();
    drawMain();
    syncFrameData();
    persist();
    notify('Texto eliminado');
  }
  $('#closeTextModal').addEventListener('click', closeTextEditor);
  $('#cancelTextBtn').addEventListener('click', closeTextEditor);
  $('#applyTextBtn').addEventListener('click', applyTextFromModal);
  $('#deleteTextBtn').addEventListener('click', deleteTextFromModal);
  $('#textModal').addEventListener('click', (event) => {
    if (event.target === $('#textModal')) closeTextEditor();
  });
  $('#importFontBtn').addEventListener('click', () => $('#fontFileInput').click());
  $('#fontFileInput').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.(ttf|otf|woff2?|ttc)$/i.test(file.name)) return notify('Formato no soportado: usa TTF, OTF o WOFF');
    const reader = new FileReader();
    reader.onload = async () => {
      const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^\w \-ÁÉÍÓÚáéíóúñÑ]/g, '').trim().slice(0, 40) || 'Fuente importada';
      const ok = await registerImportedFont({ name: baseName, dataURL: String(reader.result) });
      if (ok) notify(`Fuente “${baseName}” instalada`);
    };
    reader.onerror = () => notify('No se pudo leer el archivo de fuente');
    reader.readAsDataURL(file);
  });
  $('#stageWrap').addEventListener('pointerdown', (event) => {
    if (isPlaying || event.target.closest('button,input,select,textarea,.point-rig-panel,#bonesFabPanel,#bonesFab,canvas:not(#artCanvas)')) return;
    const location = point(event);
    const insideCanvas = location.x >= 0 && location.y >= 0 && location.x < W && location.y < H;
    const editableLayer = timelineMode === 'frames' && isEditableClip(activeClip()) ? activeSublayer() : null;
    if (insideCanvas && editableLayer?.locked && !navigationMode && tool !== 'eyedropper') {
      notify(`${editableLayer.name} está bloqueada; desbloquéala para editar`);
      return;
    }
    if (bonesMode && editableBonesClip() && insideCanvas && !navigationMode) {
      $('#stageWrap').setPointerCapture(event.pointerId);
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (rigInteractionEnabled) {
        const rigLocation = transformPointFromEvent(event);
        const rigPoint = hitTestRigPoint(rigLocation);
        if (rigTool === 'add') {
          createRigPointAt(rigLocation);
          return;
        }
        if (rigTool === 'connect') {
          if (rigPoint) selectRigPoint(rigPoint.id, true);
          else notify('Toca un punto visible para crear la conexión');
          return;
        }
        if (rigPoint) {
          selectRigPoint(rigPoint.id, true);
          const clip = editableBonesClip();
          const associations = clip?.rig ? pointLayerIds(clip.rig, rigPoint.id) : [];
          const binding = associations.includes(activeRigLayerId)
            ? layerBinding(clip.rig, activeRigLayerId)
            : layerBinding(clip.rig, associations[0] || '');
          gestureMode = 'rig';
          rigDrag = {
            pointerId: event.pointerId,
            pointId: rigPoint.id,
            layerId: binding?.layerId || '',
            frame: currentRigFrame(clip),
            history: false,
          };
          const layerNames = associations.map((id) => getClipSublayers(clip).find((layer) => layer.id === id)?.name).filter(Boolean);
          notify(layerNames.length ? `${rigPoint.name} · ${layerNames.join(', ')}` : `${rigPoint.name} · sin capa asociada`);
          return;
        }
        return;
      }
      const bone = hitTestBone(location);
      if (bone) {
        activeBoneId = bone.id;
        gestureMode = 'bone';
        boneDrag = {
          boneId: bone.id,
          mode: boneMoveMode ? 'move' : 'rotate',
          lastAngle: bonePointerAngle(bone, location),
          lastX: location.x,
          lastY: location.y,
          history: false,
        };
        syncBonesUI();
        drawMain();
        return;
      }
      // En modo huesos el lienzo no dibuja: evita trazos accidentales.
      return;
    }
    if (insideCanvas && tool === 'text' && !navigationMode) {
      if (!editableLayer) {
        notify('Abre un clip de animación o referencia para editar texto');
        return;
      }
      if (editableLayer.kind !== 'text') {
        notify('Esta es una capa normal: crea una capa de texto desde Capas → ＋ Texto para escribir y editar texto');
        return;
      }
      gestureMode = 'none';
      openTextEditor(textEntryAt(location) || { x: location.x, y: location.y });
      return;
    }
    const canTransform = tool === 'moveFrame'
      && ((timelineMode === 'frames' && isEditableClip(activeClip()))
        || (timelineMode === 'clips' && activeClip()?.type === 'motion'));
    if (timelineMode === 'clips' && insideCanvas && !navigationMode && !canTransform) return;
    const startedOnSurroundingSpace = !insideCanvas || event.target === $('#stageWrap');
    const shouldPan = navigationMode || (startedOnSurroundingSpace && !canTransform);
    $('#stageWrap').setPointerCapture(event.pointerId);
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activePointers.size >= 2) {
      beginPinchGesture();
      return;
    }
    if (shouldPan) {
      gestureMode = 'pan';
      navigationStart = { x: event.clientX, y: event.clientY, panX, panY };
      showGestureHud(startedOnSurroundingSpace && !navigationMode
        ? 'MOVER · arrastra desde el espacio exterior al lienzo'
        : 'MOVER · arrastra para desplazar el lienzo');
      applyCameraView();
      return;
    }
    // La regla guía captura el arrastre antes que el pincel: moverla, girarla
    // o redimensionarla nunca debe pintar sobre el fotograma.
    if (!navigationMode && insideCanvas) {
      const guideHit = hitTestRulerGuide(location);
      if (guideHit) {
        gestureMode = 'guide';
        guideDrag = {
          mode: guideHit,
          startX: location.x,
          startY: location.y,
          line: { ...rulerGuide.line },
          circle: { ...rulerGuide.circle },
        };
        showGestureHud(rulerGuide.locked ? 'REGLA · bloqueada' : 'REGLA · agarre central para mover · extremos para girar o cambiar tamaño');
        return;
      }
    }
    if (tool === 'moveFrame') {
      beginFrameTransform(event);
      return;
    }
    if (tool === 'eyedropper') {
      // Sample raw pixels of the active layer, not the background or onion skin.
      const [r, g, b, a] = ctx.getImageData(Math.floor(location.x), Math.floor(location.y), 1, 1).data;
      if (a === 0) notify('No hay color en este punto de la capa activa');
      else {
        updateColor(`#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`, true);
        showGestureHud('COLOR SELECCIONADO', 1100);
      }
      gestureMode = 'eyedropper';
      return;
    }
    if (tool === 'fill') {
      gestureMode = 'fill';
      fillAt(location);
      return;
    }
    if (tool === 'eraser' && activeAlphaLock()) {
      // Con Alpha Lock el borrador no puede crear transparencia: se bloquea
      // explícitamente en lugar de ignorar el toque en silencio.
      notify('Alpha Lock activo: el borrador no puede modificar la transparencia');
      return;
    }
    gestureMode = 'draw';
    beginDrawing(event);
  });
  $('#stageWrap').addEventListener('pointermove', (event) => {
    if (activePointers.has(event.pointerId)) activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activePointers.size >= 2) {
      if (gestureMode !== 'pinch') beginPinchGesture();
      updatePinchGesture();
      return;
    }
    if (gestureMode === 'pan' && navigationStart && activePointers.has(event.pointerId)) {
      panX = navigationStart.panX + event.clientX - navigationStart.x;
      panY = navigationStart.panY + event.clientY - navigationStart.y;
      applyCameraView();
      return;
    }
    if (gestureMode === 'transform' && frameTransformState?.pointerId === event.pointerId) {
      updateFrameTransform(event);
      return;
    }
    if (gestureMode === 'guide' && guideDrag && activePointers.has(event.pointerId)) {
      updateRulerGuideDrag(point(event));
      return;
    }
    if (gestureMode === 'rig' && rigDrag && activePointers.has(event.pointerId)) {
      moveActiveRigPoint(transformPointFromEvent(event));
      return;
    }
    if (gestureMode === 'bone' && boneDrag && activePointers.has(event.pointerId)) {
      const bone = clipBones().find((item) => item.id === boneDrag.boneId);
      if (!bone) {
        boneDrag = null;
        gestureMode = 'none';
        return;
      }
      if (boneDrag.mode === 'move') {
        const now = point(event);
        const dx = now.x - (boneDrag.lastX ?? now.x);
        const dy = now.y - (boneDrag.lastY ?? now.y);
        boneDrag.lastX = now.x;
        boneDrag.lastY = now.y;
        if (dx || dy) {
          if (!boneDrag.history) {
            pushHistory();
            boneDrag.history = true;
          }
          applyBoneTranslation(bone, dx, dy);
          drawMain();
        }
        return;
      }
      const angle = bonePointerAngle(bone, point(event));
      const delta = angle - boneDrag.lastAngle;
      boneDrag.lastAngle = angle;
      if (Math.abs(delta) > 0.001) {
        if (!boneDrag.history) {
          pushHistory();
          boneDrag.history = true;
        }
        applyBoneRotation(bone, delta);
        drawMain();
      }
      return;
    }
    if (!drawing || drawPointerId !== event.pointerId) return;
    const rawLocation = point(event);
    if (tool === 'brush' || tool === 'eraser') {
      const factor = tool === 'brush' ? smoothing * 0.82 : 0;
      let location = {
        x: previousPoint.x + (rawLocation.x - previousPoint.x) * (1 - factor),
        y: previousPoint.y + (rawLocation.y - previousPoint.y) * (1 - factor),
      };
      if (guideShouldSnapTool()) location = snapPointToGuide(location);
      drawSegment(previousPoint, location);
      if (tool === 'brush') flushStrokePreview();
      else if (tool === 'eraser' && frameHasEditableTexts(current)) previewTextFrame();
      previousPoint = location;
    } else if (tool === 'smudge') {
      let location = {
        x: previousPoint.x + (rawLocation.x - previousPoint.x) * 0.5,
        y: previousPoint.y + (rawLocation.y - previousPoint.y) * 0.5,
      };
      if (guideShouldSnapTool()) location = snapPointToGuide(location);
      if (frameHasEditableTexts(current)) {
        smudgeAt(previousPoint, location, strokeBase.getContext('2d'), strokeBase);
        previewTextFrame();
      } else {
        smudgeAt(previousPoint, location);
      }
      previousPoint = location;
    } else {
      renderShape(guideShouldSnapTool() ? snapPointToGuide(rawLocation) : rawLocation);
    }
  });
  function endDraw(event) {
    if (!drawing || drawPointerId !== event.pointerId) return;
    drawing = false;
    drawPointerId = null;
    if (tool === 'shape') {
      renderShape(guideShouldSnapTool() ? snapPointToGuide(point(event)) : point(event));
      if (activeAlphaLock() && strokeBase) ctx.drawImage(maskedByFrameAlpha(preview, strokeBase), 0, 0);
      else ctx.drawImage(preview, 0, 0);
      pctx.clearRect(0, 0, W, H);
    } else {
      let last = point(event);
      if (guideShouldSnapTool()) last = snapPointToGuide(last);
      if (Math.hypot(last.x - previousPoint.x, last.y - previousPoint.y) > 0.5) {
        if (tool === 'smudge') {
          if (frameHasEditableTexts(current)) smudgeAt(previousPoint, last, strokeBase.getContext('2d'), strokeBase);
          else smudgeAt(previousPoint, last);
        } else drawSegment(previousPoint, last);
      }
      if (tool === 'brush') flushStrokePreview();
      else if (tool === 'eraser' && frameHasEditableTexts(current)) previewTextFrame();
    }
    commitCanvasToCurrentFrame();
    drawMain();
    syncFrameData();
    persist();
    strokeFrameSnapshot = null;
    strokeBuffer = null;
    strokeBase = null;
    gestureMode = 'none';
    applyCameraView();
  }
  function endPointer(event) {
    const wasPinching = gestureMode === 'pinch';
    if (gestureMode === 'rig') {
      const posed = Boolean(rigDrag?.history);
      rigDrag = null;
      gestureMode = 'none';
      activePointers.delete(event.pointerId);
      if (posed) {
        syncFrameData();
        persist();
        emitRigChange();
        notify('Pose de puntos registrada en el fotograma');
      }
      return;
    }
    if (gestureMode === 'bone') {
      const posed = !!boneDrag?.history;
      const moved = boneDrag?.mode === 'move';
      boneDrag = null;
      gestureMode = 'none';
      activePointers.delete(event.pointerId);
      if (posed) {
        syncFrameData();
        persist();
        notify(moved ? 'Posición registrada en el fotograma' : 'Pose registrada en el fotograma');
      }
      return;
    }
    if (gestureMode === 'transform' && frameTransformState?.pointerId === event.pointerId) {
      if (event.type === 'pointercancel') cancelFrameTransform();
      else finishFrameTransform(event);
      activePointers.delete(event.pointerId);
      if (activePointers.size === 0) gestureMode = 'none';
      return;
    }
    if (gestureMode === 'guide') {
      gestureMode = 'none';
      guideDrag = null;
      activePointers.delete(event.pointerId);
      if (activePointers.size === 0) $('#gestureHud').classList.remove('visible');
      return;
    }
    activePointers.delete(event.pointerId);
    if (wasPinching) {
      if (activePointers.size < 2) {
        gestureMode = 'none';
        gestureBaseline = null;
        activePointers.clear();
        drawPointerId = null;
        drawing = false;
        applyCameraView();
        showGestureHud(`VISTA · ${Math.round(zoom * 100)}% · ${rotationLabel()}`, 1100);
      }
      return;
    }
    if (gestureMode === 'pan') {
      if (activePointers.size === 0) {
        gestureMode = 'none';
        navigationStart = null;
        applyCameraView();
        showGestureHud(`MODO NAVEGACIÓN · ${Math.round(zoom * 100)}% · ${rotationLabel()}`, 1100);
      }
      return;
    }
    if (drawing && drawPointerId === event.pointerId) endDraw(event);
    activePointers.delete(event.pointerId);
    if (activePointers.size === 0) gestureMode = 'none';
  }
  $('#stageWrap').addEventListener('pointerup', endPointer);
  $('#stageWrap').addEventListener('pointercancel', endPointer);
  $('#stageWrap').addEventListener('dblclick', () => resetCameraView());

  document.querySelectorAll('.tool[data-tool]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.tool === 'brush' && brushHoldTriggered) {
        brushHoldTriggered = false;
        return;
      }
      if (button.dataset.tool === 'fill' && fillHoldTriggered) {
        fillHoldTriggered = false;
        return;
      }
      if (button.dataset.tool === 'shape' && shapeHoldTriggered) {
        shapeHoldTriggered = false;
        return;
      }
      setTool(button.dataset.tool);
    });
  });
  $('#brushSize').addEventListener('input', (event) => {
    size = Number(event.target.value);
    updateBrushPreview();
    persist();
  });
  $('#thicknessRange').addEventListener('input', (event) => {
    size = Number(event.target.value);
    updateBrushPreview();
    persist();
  });
  $('#opacityRange').addEventListener('input', (event) => {
    opacity = Number(event.target.value) / 100;
    updateBrushPreview();
    persist();
  });
  $('#verticalColorBtn').addEventListener('click', openColorPicker);
  function hexToHsv(hex) {
    const value = hex.replace('#', '');
    const r = parseInt(value.slice(0, 2), 16) / 255;
    const g = parseInt(value.slice(2, 4), 16) / 255;
    const b = parseInt(value.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let h = 0;
    if (delta) {
      if (max === r) h = 60 * (((g - b) / delta) % 6);
      else if (max === g) h = 60 * ((b - r) / delta + 2);
      else h = 60 * ((r - g) / delta + 4);
    }
    if (h < 0) h += 360;
    return { h, s: max === 0 ? 0 : delta / max, v: max };
  }
  function hsvToHex(h, s, v) {
    const chroma = v * s;
    const section = (((h % 360) + 360) % 360) / 60;
    const x = chroma * (1 - Math.abs((section % 2) - 1));
    const m = v - chroma;
    let rgb;
    if (section < 1) rgb = [chroma, x, 0];
    else if (section < 2) rgb = [x, chroma, 0];
    else if (section < 3) rgb = [0, chroma, x];
    else if (section < 4) rgb = [0, x, chroma];
    else if (section < 5) rgb = [x, 0, chroma];
    else rgb = [chroma, 0, x];
    return `#${rgb.map((channel) => Math.round((channel + m) * 255).toString(16).padStart(2, '0')).join('')}`;
  }
  function rememberColor(value) {
    colorRecents = [value.toLowerCase(), ...colorRecents.filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(0, 10);
    try { localStorage.setItem('lig-color-recents', JSON.stringify(colorRecents)); } catch (error) { /* optional convenience */ }
    renderColorRecents();
    persist();
  }
  function updateColor(value, remember = false, preserveHsv = false) {
    if (!/^#[0-9a-f]{6}$/i.test(value)) return;
    color = value.toLowerCase();
    if (!preserveHsv) {
      const hsv = hexToHsv(color);
      if (hsv.s > 0) hue = hsv.h;
      saturation = hsv.s;
      brightness = hsv.v;
    }
    $('#colorPicker').value = color;
    $('#hexValue').textContent = color.toUpperCase();
    $('#hexInput').value = color.toUpperCase();
    $('#colorSwatch span').style.background = color;
    $('#selectedColorChip').style.background = color;
    $('#verticalColorChip').style.background = color;
    $('#topColorChip').style.background = color;
    updateBrushPreview();
    if (!$('#colorModal').hidden) drawSaturationValue();
    if (remember) rememberColor(color);
  }
  function drawSaturationValue() {
    const canvas = $('#svCanvas');
    const context = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    context.clearRect(0, 0, width, height);
    context.fillStyle = `hsl(${hue}, 100%, 50%)`;
    context.fillRect(0, 0, width, height);
    const white = context.createLinearGradient(0, 0, width, 0);
    white.addColorStop(0, '#fff');
    white.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = white;
    context.fillRect(0, 0, width, height);
    const black = context.createLinearGradient(0, 0, 0, height);
    black.addColorStop(0, 'rgba(0,0,0,0)');
    black.addColorStop(1, '#000');
    context.fillStyle = black;
    context.fillRect(0, 0, width, height);
    $('#svCursor').style.left = `${saturation * 100}%`;
    $('#svCursor').style.top = `${(1 - brightness) * 100}%`;
    $('#hueRange').value = Math.round(hue);
  }
  function applyHsv(commit = false) {
    updateColor(hsvToHex(hue, saturation, brightness), false, true);
    drawSaturationValue();
    if (commit) rememberColor(color);
  }
  function openColorPicker() {
    colorBeforePicker = color;
    paletteEditMode = false;
    setColorTab('picker');
    renderSavedColorPalette();
    $('#colorModal').hidden = false;
    $('#hexInput').value = color.toUpperCase();
    drawSaturationValue();
    renderColorRecents();
  }
  function closeColorPicker() {
    if (color !== colorBeforePicker) rememberColor(color);
    else persist();
    $('#colorModal').hidden = true;
    notify('Color aplicado');
  }
  function renderColorRecents() {
    const container = $('#colorRecents');
    if (!container) return;
    container.innerHTML = '';
    colorRecents.forEach((value) => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.style.setProperty('--swatch', value);
      swatch.title = value.toUpperCase();
      swatch.setAttribute('aria-label', value.toUpperCase());
      swatch.addEventListener('click', () => updateColor(value, true));
      container.appendChild(swatch);
    });
  }
  let savedColorPalette = [];
  function persistSavedColorPalette() {
    try { localStorage.setItem('cinnamon-color-palette-v1', JSON.stringify(savedColorPalette)); } catch (error) { /* optional convenience */ }
  }
  function removeSavedPaletteColor(value) {
    savedColorPalette = savedColorPalette.filter((item) => item !== value);
    persistSavedColorPalette();
    renderSavedColorPalette();
    notify('Color quitado de Mi paleta');
  }
  function renderSavedColorPalette() {
    const container = $('#savedColorPalette');
    container.replaceChildren();
    container.classList.toggle('editing', paletteEditMode);
    savedColorPalette.forEach((value) => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.dataset.color = value;
      swatch.style.setProperty('--swatch', value);
      swatch.title = paletteEditMode ? `Quitar ${value.toUpperCase()}` : value.toUpperCase();
      swatch.setAttribute('aria-label', paletteEditMode ? `Quitar ${value.toUpperCase()} de Mi paleta` : `Seleccionar ${value.toUpperCase()}`);
      swatch.addEventListener('click', () => {
        if (paletteEditMode) removeSavedPaletteColor(value);
        else updateColor(value, true);
      });
      container.appendChild(swatch);
    });
    syncPaletteEditMode();
  }
  function setPaletteEditMode(active) {
    paletteEditMode = Boolean(active) && savedColorPalette.length > 0;
    renderSavedColorPalette();
    if (paletteEditMode) notify('Toca un color para quitarlo de Mi paleta');
  }
  function syncPaletteEditMode() {
    const button = $('#editSavedPalette');
    const hint = $('#paletteEditHint');
    if (!button) return;
    if (!savedColorPalette.length) paletteEditMode = false;
    button.textContent = paletteEditMode ? 'Listo' : 'Editar';
    button.setAttribute('aria-pressed', String(paletteEditMode));
    button.disabled = savedColorPalette.length === 0;
    $('#savedColorPalette')?.classList.toggle('editing', paletteEditMode);
    if (hint) hint.hidden = !paletteEditMode;
  }
  function setColorTab(tab) {
    const modal = $('#colorModal');
    modal.dataset.colorTab = tab;
    document.querySelectorAll('.color-tab').forEach((button) => {
      const active = button.dataset.colorTab === tab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
  }
  document.querySelectorAll('.color-tab').forEach((button) => button.addEventListener('click', () => setColorTab(button.dataset.colorTab)));
  $('#saveColorToPalette').addEventListener('click', () => {
    savedColorPalette = [color, ...savedColorPalette.filter((value) => value !== color)].slice(0, 24);
    persistSavedColorPalette();
    renderSavedColorPalette();
    setColorTab('palette');
    notify('Color guardado en Mi paleta');
  });
  $('#editSavedPalette').addEventListener('click', () => setPaletteEditMode(!paletteEditMode));
  $('#savedColorPalette').addEventListener('contextmenu', (event) => {
    const swatch = event.target.closest('button');
    if (!swatch) return;
    event.preventDefault();
    event.stopPropagation();
    const value = swatch.dataset.color || getComputedStyle(swatch).getPropertyValue('--swatch').trim();
    if (value) removeSavedPaletteColor(value);
  });
  $('#colorSwatch').addEventListener('click', openColorPicker);
  $('#colorPicker').addEventListener('input', (event) => updateColor(event.target.value, true));
  $('#nativeColorButton').addEventListener('click', () => $('#colorPicker').click());
  $('#swatches').addEventListener('click', (event) => {
    const swatch = event.target.closest('button');
    if (swatch) updateColor(getComputedStyle(swatch).getPropertyValue('--swatch').trim(), true);
  });
  $('#brushColorSwatches').addEventListener('click', (event) => {
    const swatch = event.target.closest('button');
    if (swatch) updateColor(getComputedStyle(swatch).getPropertyValue('--swatch').trim(), true);
  });
  $('#colorPaletteLarge').addEventListener('click', (event) => {
    const swatch = event.target.closest('button');
    if (swatch) updateColor(getComputedStyle(swatch).getPropertyValue('--swatch').trim(), true);
  });
  $('#randomColorBtn').addEventListener('click', () => {
    const colors = ['#f46b55', '#f2b84b', '#65b99a', '#6091e8', '#9b75db', '#e787ab'];
    updateColor(colors[Math.floor(Math.random() * colors.length)], true);
  });
  $('#svCanvas').addEventListener('pointerdown', (event) => {
    $('#svCanvas').setPointerCapture(event.pointerId);
    updateSaturationValue(event);
  });
  $('#svCanvas').addEventListener('pointermove', (event) => {
    if (event.buttons || event.pressure > 0) updateSaturationValue(event);
  });
  $('#svCanvas').addEventListener('pointerup', () => rememberColor(color));
  $('#svCanvas').addEventListener('pointercancel', () => rememberColor(color));
  function updateSaturationValue(event) {
    const rect = $('#svCanvas').getBoundingClientRect();
    saturation = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    brightness = 1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    applyHsv();
  }
  $('#hueRange').addEventListener('input', (event) => {
    hue = Number(event.target.value);
    applyHsv();
  });
  $('#hueRange').addEventListener('change', () => rememberColor(color));
  $('#hexInput').addEventListener('input', (event) => {
    let value = event.target.value.trim();
    if (/^[0-9a-f]{6}$/i.test(value)) value = `#${value}`;
    if (/^#[0-9a-f]{6}$/i.test(value)) updateColor(value);
  });
  $('#hexInput').addEventListener('change', () => rememberColor(color));
  $('#closeColorModal').addEventListener('click', () => closeColorPicker());
  $('#colorModal').addEventListener('click', (event) => {
    if (event.target.id === 'colorModal') closeColorPicker();
  });
  $('#clearRecentColors').addEventListener('click', () => {
    colorRecents = [];
    try { localStorage.removeItem('lig-color-recents'); } catch (error) { /* optional convenience */ }
    renderColorRecents();
  });

  $('#addFrameBtn').addEventListener('click', () => {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    const totalDuration = layer ? sublayerTimelineDuration(clip, layer) : frames.length;
    if (frames.length >= MAX_DRAWING_FRAMES || totalDuration >= clipFrameBudget(clip)) return notify(`El clip ya alcanzó el límite de ${MAX_DRAWING_FRAMES} fotogramas`);
    pushHistory(true);
    current += 1;
    insertActiveFrame(current, blankFrame(), 1);
    activeStretchBarFrame = null;
    selectedStretchFrames = new Set([current]);
    keyframeDraft = null;
    keyframeDraftKey = '';
    syncFramePlaybackPosition();
    drawMain();
    syncFrameData();
    persist();
    notify('Nuevo fotograma listo');
  });
  $('#duplicateFrameBtn').addEventListener('click', () => {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    const durations = layer ? getSublayerDurations(clip, layer) : frames.map(() => 1);
    const totalDuration = durations.reduce((sum, value) => sum + value, 0);
    const remainingDuration = clipFrameBudget(clip) - totalDuration;
    if (frames.length >= MAX_DRAWING_FRAMES || remainingDuration < 1) return notify(`El clip ya alcanzó el límite de ${MAX_DRAWING_FRAMES} fotogramas`);
    pushHistory(true);
    const exposure = Math.min(durations[current] || 1, remainingDuration);
    const duplicatedTransform = layer?.keyframes?.length ? transformAtFrame(layer, current) : null;
    const clone = makeCanvas();
    clone.getContext('2d').drawImage(frames[current], 0, 0);
    current += 1;
    insertActiveFrame(current, clone, exposure);
    if (layer && duplicatedTransform) {
      layer.keyframes.push({ frame: current, ...duplicatedTransform });
      layer.keyframes.sort((a, b) => a.frame - b.frame);
    }
    activeStretchBarFrame = null;
    selectedStretchFrames = new Set([current]);
    keyframeDraft = null;
    keyframeDraftKey = '';
    syncFramePlaybackPosition();
    drawMain();
    syncFrameData();
    persist();
    notify('Fotograma duplicado');
  });
  $('#deleteFrameBtn').addEventListener('click', () => {
    if (frames.length <= 1) return notify('Debe quedar al menos un fotograma');
    pushHistory(true);
    removeActiveFrame(current);
    current = Math.min(current, frames.length - 1);
    activeStretchBarFrame = null;
    selectedStretchFrames = new Set([current]);
    keyframeDraft = null;
    keyframeDraftKey = '';
    syncFramePlaybackPosition();
    drawMain();
    syncFrameData();
    persist();
    notify('Fotograma eliminado');
  });

  $('#frameActionsBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    setFrameActionsMenu($('#frameActionsMenu').hidden);
  });
  $('#frameActionsMenu').addEventListener('click', (event) => {
    const action = event.target.closest('button');
    if (!action) return;
    setFrameActionsMenu(false);
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.frame-actions-wrap')) setFrameActionsMenu(false);
  });
  $('#frameSelectAllBtn').addEventListener('click', selectAllFrames);
  $('#frameSelectAllBarBtn').addEventListener('click', selectAllFrames);
  $('#frameCopyBtn').addEventListener('click', copySelectedFrames);
  $('#frameCopyMenuBtn').addEventListener('click', copySelectedFrames);
  $('#frameCutBtn').addEventListener('click', cutSelectedFrames);
  $('#frameCutMenuBtn').addEventListener('click', cutSelectedFrames);
  $('#framePasteBtn').addEventListener('click', pasteFrames);
  $('#framePasteMenuBtn').addEventListener('click', pasteFrames);
  $('#frameDuplicateSelectionBtn').addEventListener('click', duplicateSelectedFrames);
  $('#frameDuplicateMenuBtn').addEventListener('click', duplicateSelectedFrames);
  $('#frameDeleteSelectionBtn').addEventListener('click', () => deleteSelectedFrames());
  $('#frameDeleteMenuBtn').addEventListener('click', () => deleteSelectedFrames());
  $('#frameSelectionCloseBtn').addEventListener('click', clearFrameSelection);

  $('#clipsTool').addEventListener('click', openClips);
  $('#clipsMenuBtn').addEventListener('click', openClips);
  $('#newClipQuickBtn').addEventListener('click', showClipTypeMenu);
  $('#closeClips').addEventListener('click', () => {
    $('#clipsModal').hidden = true;
    $('#clipTypeMenu').hidden = true;
  });
  $('#clipsModal').addEventListener('click', (event) => {
    if (event.target.id === 'clipsModal') {
      event.currentTarget.hidden = true;
      $('#clipTypeMenu').hidden = true;
    }
  });
  $('#clipAddBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    $('#clipTypeMenu').hidden = !$('#clipTypeMenu').hidden;
  });
  $('#addAnimationClipBtn').addEventListener('click', addAnimationClip);
  $('#addMotionClipBtn').addEventListener('click', addMotionClip);
  $('#addVideoClipBtn').addEventListener('click', addVideoClip);
  $('#addCameraClipBtn').addEventListener('click', addCameraClip);
  $('#addBackgroundClipBtn').addEventListener('click', () => addAssetClip('background'));
  $('#addReferenceClipBtn').addEventListener('click', () => addReferenceClip(false));
  $('#addReferenceImageClipBtn').addEventListener('click', () => addReferenceClip(true));
  $('#addAudioClipBtn').addEventListener('click', () => addAssetClip('audio'));
  $('#sublayersBtn').addEventListener('click', openSublayers);
  $('#closeSublayers').addEventListener('click', () => { $('#sublayersModal').hidden = true; });
  $('#sublayersModal').addEventListener('click', (event) => {
    if (event.target.id === 'sublayersModal') event.currentTarget.hidden = true;
  });
  $('#addSublayerBtn').addEventListener('click', addSublayer);
  $('#addTextLayerBtn').addEventListener('click', addTextLayer);
  $('#sublayersList').addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-sublayer-action]');
    if (!actionButton) return;
    const { sublayerAction: action, sublayerId: id } = actionButton.dataset;
    const layer = getClipSublayers(activeClip()).find((item) => item.id === id);
    if (!layer) return;
    if (action === 'select') selectSublayer(id);
    else if (action === 'visibility') {
      layer.visible = !layer.visible;
      drawMain();
      renderSublayers();
      renderClips();
      persist();
    } else if (action === 'lock') {
      layer.locked = !layer.locked;
      renderSublayers();
      syncClipHeader();
      persist();
      notify(layer.locked ? `${layer.name} bloqueada` : `${layer.name} desbloqueada`);
    } else if (action === 'duplicate') duplicateSublayer(id);
    else if (action === 'up') moveSublayer(id, 1);
    else if (action === 'down') moveSublayer(id, -1);
    else if (action === 'rename') renameSublayer(id);
    else if (action === 'delete') removeSublayer(id);
    else if (action === 'setMode') {
      const mode = actionButton.dataset.layerMode === 'free' ? 'free' : 'frames';
      if ((layer.animationMode || 'frames') === mode) return;
      pushHistory();
      layer.animationMode = mode;
      if (layer.id === activeSublayerId) {
        framePlaybackCursor = sublayerFrameStartTime(activeClip(), layer, current);
        freeSelectedFrame = null;
        syncFrameData();
        drawMain();
      }
      renderSublayers();
      persist();
      notify(mode === 'free'
        ? `${layer.name}: Modo Libre — línea continua con claves en posiciones libres`
        : `${layer.name}: Frame by Frame — fotogramas independientes`);
    }
  });
  $('#sublayersList').addEventListener('input', (event) => {
    const input = event.target.closest('[data-sublayer-opacity]');
    if (!input) return;
    const layer = getClipSublayers(activeClip()).find((item) => item.id === input.dataset.sublayerOpacity);
    if (!layer) return;
    layer.opacity = Math.max(0, Math.min(1, Number(input.value) / 100));
    input.parentElement.querySelector('b').textContent = `${Math.round(layer.opacity * 100)}%`;
    drawMain();
    renderClips();
    persist();
  });
  function seekClipEditorTo(frame) {
    const length = timelineLength();
    const requested = Number(frame);
    globalPlaybackFrame = Math.max(0, Math.min(length, Number.isFinite(requested) ? requested : 0));
    const clip = activeClip();
    if (clip?.type === 'motion') {
      motionEditorFrame = Math.max(0, Math.min(motionClipLastPosition(clip),
        globalPlaybackFrame - (Number(clip.start) || 0)));
      motionTransformDraft = null;
      if (!$('#motionEditorModal').hidden) renderMotionEditor(clip);
    }
    renderComposition(globalPlaybackFrame);
    renderClips();
  }
  function triggerKeyframeWarning(message) {
    const btn = $('#keyframeBtn');
    btn.classList.remove('warning-shake');
    void btn.offsetWidth;
    btn.classList.add('warning-shake');
    setTimeout(() => btn.classList.remove('warning-shake'), 380);
    notify(message);
  }
  $('#keyframeBtn').addEventListener('click', () => {
    if (isPlaying) stopPlayback();
    if (timelineMode === 'clips') {
      const clip = activeClip();
      if (clip?.type !== 'motion') {
        triggerKeyframeWarning('⚠ El rombo de keyframes solo funciona en un clip de Movimiento de keyframes');
        return;
      }
      if (!toggleMotionKeyframeAtPlayhead(clip)) {
        const btn = $('#keyframeBtn');
        btn.classList.remove('warning-shake');
        void btn.offsetWidth;
        btn.classList.add('warning-shake');
        setTimeout(() => btn.classList.remove('warning-shake'), 380);
      }
      return;
    }
    const layer = activeSublayer();
    if (keyframeAtFrame(layer, layerEvalFrame(layer))) deleteCurrentKeyframe();
    else saveCurrentKeyframe();
  });
  $('#jumpStartBtn').addEventListener('click', () => {
    if (isPlaying) stopPlayback();
    $('#framesViewport').scrollLeft = 0;
    if (timelineMode === 'clips') {
      seekClipEditorTo(0);
    } else {
      selectFrame(0);
    }
  });
  $('#jumpEndBtn').addEventListener('click', () => {
    if (isPlaying) stopPlayback();
    const viewport = $('#framesViewport');
    if (timelineMode === 'clips') {
      const endFrame = timelineEndFrame();
      seekClipEditorTo(endFrame);
      viewport.scrollLeft = Math.max(0, timelinePad() + endFrame * timelineUnit() - viewport.clientWidth + 64);
    } else {
      const clip = activeClip();
      const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
      if (layerIsFreeLayer(layer)) seekFreeTime(freeTrackSpanFrames(clip, layer));
      else selectFrame(frames.length - 1);
      viewport.scrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    }
  });
  $('#editClipFramesBtn').addEventListener('click', () => {
    const clip = activeClip();
    if (isEditableClip(clip)) selectClip(clip.id);
  });
  $('#mkbToggleBtn').addEventListener('click', () => {
    if (isPlaying) stopPlayback();
    toggleMotionKeyframeAtPlayhead(activeClip());
  });
  $('#mkbPrevBtn').addEventListener('click', () => {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    const local = globalPlaybackFrame - (Number(clip.start) || 0);
    const prev = [...(clip.keyframes || [])].sort((a, b) => a.frame - b.frame).reverse().find((k) => k.frame < local);
    if (prev) seekClipEditorTo((Number(clip.start) || 0) + prev.frame);
  });
  $('#mkbNextBtn').addEventListener('click', () => {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    const local = globalPlaybackFrame - (Number(clip.start) || 0);
    const next = [...(clip.keyframes || [])].sort((a, b) => a.frame - b.frame).find((k) => k.frame > local);
    if (next) seekClipEditorTo((Number(clip.start) || 0) + next.frame);
  });
  ['mkbX', 'mkbY', 'mkbScale', 'mkbRot'].forEach((id) => {
    $(`#${id}`).addEventListener('input', () => updateMotionBarTransform(false));
    $(`#${id}`).addEventListener('change', () => updateMotionBarTransform(true));
  });
  $('#mkbMoveCanvasBtn').addEventListener('click', () => setTool('moveFrame'));
  $('#mkbTargetsBtn').addEventListener('click', () => {
    const clip = activeClip();
    if (clip?.type === 'motion') openMotionEditor(clip);
  });
  $('#keyframeEditor').addEventListener('input', updateKeyframeDraftFromControls);
  $('#keyframeApplyBtn').addEventListener('click', saveCurrentKeyframe);
  $('#keyframeDeleteBtn').addEventListener('click', deleteCurrentKeyframe);
  $('#stretchFrameBtn').addEventListener('click', openStretchFrameEditor);
  $('#inlineStretchRange').addEventListener('input', (event) => {
    applyInlineStretchExposure(Number(event.target.value) || 1);
  });
  $('#inlineStretchRange').addEventListener('change', (event) => {
    applyInlineStretchExposure(Number(event.target.value) || 1, true);
  });
  $('#inlineStretchMinus').addEventListener('click', () => {
    if (activeStretchBarFrame === null) return;
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return;
    const cur = getSublayerDurations(clip, layer)[activeStretchBarFrame] || 1;
    applySingleFrameExposure(activeStretchBarFrame, Math.max(1, cur - 1), true);
  });
  $('#inlineStretchPlus').addEventListener('click', () => {
    if (activeStretchBarFrame === null) return;
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return;
    const cur = getSublayerDurations(clip, layer)[activeStretchBarFrame] || 1;
    applySingleFrameExposure(activeStretchBarFrame, Math.min(120, cur + 1), true);
  });
  $('#inlineStretchModalBtn').addEventListener('click', () => {
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (!layer) return;
    const exposure = getSublayerDurations(clip, layer)[current] || 1;
    $('#stretchFrameRange').value = String(exposure);
    $('#stretchFrameValue').textContent = `${exposure} ${exposure === 1 ? 'fotograma' : 'fotogramas'}`;
    refreshStretchFrameSelectionLabel();
    $('#stretchFrameModal').hidden = false;
  });
  $('#inlineStretchDoneBtn').addEventListener('click', () => {
    activeStretchBarFrame = null;
    syncFrameData();
  });
  $('#stretchFrameRange').addEventListener('input', (event) => {
    const exposure = Math.max(1, Number(event.target.value) || 1);
    $('#stretchFrameValue').textContent = `${exposure} ${exposure === 1 ? 'fotograma' : 'fotogramas'}`;
  });
  $('#stretchFrameApplyBtn').addEventListener('click', () => applyFrameExposureToSelection(false));
  $('#stretchFrameApplyAllBtn').addEventListener('click', () => applyFrameExposureToSelection(true));
  $('#closeStretchFrame').addEventListener('click', () => { $('#stretchFrameModal').hidden = true; });
  $('#stretchFrameModal').addEventListener('click', (event) => {
    if (event.target.id === 'stretchFrameModal') event.currentTarget.hidden = true;
  });
  $('#motionTargets').addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-motion-target-clip]');
    const clip = activeClip();
    if (!checkbox || clip?.type !== 'motion') return;
    const key = `${checkbox.dataset.motionTargetClip}:${checkbox.dataset.motionTargetLayer}`;
    const selected = new Map(motionTargetsFor(clip).map((target) => [`${target.clipId}:${target.sublayerId}`, target]));
    if (checkbox.checked) selected.set(key, { clipId: checkbox.dataset.motionTargetClip, sublayerId: checkbox.dataset.motionTargetLayer });
    else selected.delete(key);
    pushHistory();
    clip.targets = [...selected.values()];
    renderMotionTargets(clip);
    renderClips();
    renderComposition(globalPlaybackFrame);
    persist();
  });
  $('#motionSelectAllBtn').addEventListener('click', () => {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    const all = clips.filter((item) => item.type === 'animation').flatMap((item) =>
      getClipSublayers(item).map((layer) => ({ clipId: item.id, sublayerId: layer.id })));
    pushHistory();
    clip.targets = clip.targets?.length === all.length ? [] : all;
    renderMotionEditor(clip);
    renderClips();
    renderComposition(globalPlaybackFrame);
    persist();
  });
  $('#motionFrameRange').addEventListener('input', (event) => setMotionEditorFrame(Number(event.target.value)));
  $('#motionTimelineTrack').addEventListener('click', (event) => {
    const clip = activeClip();
    if (clip?.type !== 'motion') return;
    const marker = event.target.closest('[data-motion-frame]');
    const viewport = $('#motionTimelineViewport');
    const rect = $('#motionTimelineTrack').getBoundingClientRect();
    const frameWidth = motionTimelineFrameWidth();
    const frame = marker ? Number(marker.dataset.motionFrame)
      : Math.max(0, (event.clientX - rect.left + viewport.scrollLeft) / frameWidth - 0.5);
    setMotionEditorFrame(frame);
  });
  $('#motionTransformControls').addEventListener('input', updateMotionTransformDraftFromControls);
  $('#motionSaveKeyframeBtn').addEventListener('click', () => saveMotionKeyframe());
  $('#motionDeleteKeyframeBtn').addEventListener('click', deleteMotionKeyframe);
  $('#closeMotionEditor').addEventListener('click', () => { $('#motionEditorModal').hidden = true; });
  $('#motionEditorModal').addEventListener('click', (event) => {
    if (event.target.id === 'motionEditorModal') event.currentTarget.hidden = true;
  });
  $('#clipAssetInput').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const clip = clips.find((item) => item.id === pendingAssetClipId);
    const type = pendingAssetType;
    pendingAssetClipId = '';
    pendingAssetType = '';
    if (!file || !clip || !type) return;
    if (type === 'audio' && file.type !== 'audio/mpeg' && !/\.mp3$/i.test(file.name)) {
      notify('Selecciona un archivo de audio MP3');
      return;
    }
    if (type === 'video' && !file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
      notify('Selecciona un archivo de video (MP4, WebM o MOV)');
      return;
    }
    if (type === 'video' && file.size > 60 * 1024 * 1024) {
      notify('Ese video pesa más de 60 MB; usa un archivo más pequeño');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      clip.mediaData = String(reader.result || '');
      if (type === 'audio' && clip.mediaData.startsWith('data:application/octet-stream')) {
        clip.mediaData = clip.mediaData.replace('data:application/octet-stream', 'data:audio/mpeg');
      }
      if (type === 'video' && clip.mediaData.startsWith('data:application/octet-stream')) {
        clip.mediaData = clip.mediaData.replace('data:application/octet-stream', 'data:video/mp4');
      }
      if (type === 'audio') {
        const probe = new Audio();
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => {
          clip.sourceDuration = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 0;
          clip.duration = Math.max(0.001, Math.min(clipFrameBudget(clip), (clip.sourceDuration || 1) * fps));
          syncClipTimeSeconds(clip);
          renderClips();
          persist();
        };
        probe.src = clip.mediaData;
        audioElements.get(clip.id)?.pause();
        audioElements.set(clip.id, new Audio(clip.mediaData));
      } else if (type === 'video') {
        const video = videoElementFor(clip);
        video.addEventListener('loadedmetadata', () => {
          clip.sourceDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
          const usableSeconds = Math.max(1 / Math.max(1, fps), (clip.sourceDuration || 1) - 0.05);
          clip.duration = Math.max(1 / Math.max(1, fps), Math.min(clipFrameBudget(clip), usableSeconds * fps));
          syncClipTimeSeconds(clip);
          if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
          renderClips();
          persist();
          notify(`${clip.name}: video listo (${formatTimelineSeconds(clip.duration)})`);
        }, { once: true });
      } else {
        mediaImageCache.delete(clip.mediaData);
        if (timelineMode === 'frames') drawMain();
        else renderComposition(globalPlaybackFrame);
      }
      renderClips();
      persist();
      if (type !== 'video') notify(`${clip.name}: archivo agregado`);
    };
    reader.onerror = () => notify('No se pudo leer ese archivo');
    reader.readAsDataURL(file);
  });
  $('#clipsList').addEventListener('click', (event) => {
    const card = event.target.closest('.clip-layer-card');
    if (!card) return;
    const action = event.target.closest('[data-action]')?.dataset.action;
    const clip = clips.find((item) => item.id === card.dataset.clipId);
    if (action === 'delete') removeClip(card.dataset.clipId);
    else if (action === 'asset' && clip) chooseClipAsset(clip);
    else if (action === 'settings' && clip) openClipSettings(clip.id);
    else if (action === 'motion-targets' && clip) selectClip(clip.id, { openTargetsModal: true });
    else selectClip(card.dataset.clipId);
  });
  function scrubRulerAtClientX(clientX) {
    const unit = timelineUnit();
    const rulerRect = ruler.getBoundingClientRect();
    const rawFrame = (clientX - rulerRect.left + 4) / unit;
    if (timelineMode === 'clips') {
      seekClipEditorTo(Math.max(0, Math.min(timelineLength(), rawFrame)));
    } else {
      const clip = activeClip();
      const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
      const targetIndex = layer ? sublayerFrameIndexAtTime(clip, layer, Math.max(0, rawFrame)) : Math.max(0, Math.min(frames.length - 1, rawFrame));
      if (targetIndex !== current) selectFrame(targetIndex);
    }
  }
  ruler.addEventListener('pointerdown', (event) => {
    if (isPlaying) stopPlayback();
    rulerScrubActive = true;
    ruler.setPointerCapture?.(event.pointerId);
    scrubRulerAtClientX(event.clientX);
  });
  ruler.addEventListener('pointermove', (event) => {
    if (!rulerScrubActive) return;
    scrubRulerAtClientX(event.clientX);
  });
  ruler.addEventListener('pointerup', () => { rulerScrubActive = false; });
  ruler.addEventListener('pointercancel', () => { rulerScrubActive = false; });

  $('#clipsTrack').addEventListener('click', (event) => {
    const kfDot = event.target.closest('[data-motion-kf-frame]');
    if (kfDot) {
      event.stopPropagation();
      const clip = clips.find((item) => item.id === kfDot.dataset.clipId);
      if (clip) {
        activeClipId = clip.id;
        seekClipEditorTo((Number(clip.start) || 0) + Number(kfDot.dataset.motionKfFrame));
      }
      return;
    }
    const motionTargetsBtn = event.target.closest('[data-motion-targets]');
    if (motionTargetsBtn) {
      event.stopPropagation();
      selectClip(motionTargetsBtn.dataset.motionTargets, { openTargetsModal: true });
      return;
    }
    const block = event.target.closest('.timeline-clip-block');
    if (block) {
      if (lastClipDragId === block.dataset.clipId) {
        lastClipDragId = '';
        return;
      }
      if (!event.target.closest('.clip-resize')) {
        const clip = clips.find((item) => item.id === block.dataset.clipId);
        if (!clip) return;
        const now = Date.now();
        const isDouble = lastClipTap.id === clip.id && (now - lastClipTap.time) < 380;
        lastClipTap = { id: clip.id, time: now };
        if (isEditableClip(clip)) {
          if (isDouble) selectClip(clip.id);
          else selectClip(clip.id, { stayInClipMode: true });
        } else {
          selectClip(clip.id, { openTargetsModal: false });
        }
      }
      return;
    }
    const trackRect = $('#clipsTrack').getBoundingClientRect();
    const frame = Math.max(0, Math.min(timelineLength(), (event.clientX - trackRect.left + 4) / timelineUnit()));
    seekClipEditorTo(frame);
  });
  $('#clipsTrack').addEventListener('pointerdown', (event) => {
    if (event.target.closest('[data-motion-targets], [data-motion-kf-frame]')) return;
    const handle = event.target.closest('[data-resize-clip]');
    if (handle) {
      const clip = clips.find((item) => item.id === handle.dataset.resizeClip);
      if (!clip) return;
      event.preventDefault();
      event.stopPropagation();
      clipResizeState = { id: clip.id, type: clip.type, startX: event.clientX, duration: clip.duration || clip.frames?.length || 1 };
      document.body.classList.add('clips-track-resize-active');
      handle.setPointerCapture?.(event.pointerId);
      return;
    }
    const block = event.target.closest('.timeline-clip-block');
    const clip = block && clips.find((item) => item.id === block.dataset.clipId);
    if (!clip) return;
    clipMoveState = { id: clip.id, type: clip.type, startX: event.clientX, startY: event.clientY, startFrame: Number(clip.start) || 0, startLayer: Number(clip.layer) || 0, moved: false };
    document.body.classList.add('clips-track-move-active');
    block.setPointerCapture?.(event.pointerId);
  });
  window.addEventListener('pointermove', (event) => {
    if (stretchGripDragState && stretchGripDragState.pointerId === event.pointerId) {
      const unit = timelineUnit();
      const rawNext = Math.max(1, Math.min(120, Math.round(stretchGripDragState.startExposure + (event.clientX - stretchGripDragState.startX) / unit)));
      if (rawNext !== stretchGripDragState.lastApplied) {
        const change = singleFrameExposureChange(stretchGripDragState.index, rawNext);
        if (change && change.applied !== change.current && !stretchGripDragState.historyRecorded) {
          pushHistory();
          stretchGripDragState.historyRecorded = true;
        }
        const applied = applySingleFrameExposure(stretchGripDragState.index, rawNext, false);
        stretchGripDragState.lastApplied = applied;
      }
      return;
    }
    if (clipResizeState) {
      const clip = clips.find((item) => item.id === clipResizeState.id);
      if (!clip) return;
      const unit = timelineUnit();
      const subframeTimed = ['motion', 'audio', 'video'].includes(clipResizeState.type);
      const rawDuration = clipResizeState.duration + (event.clientX - clipResizeState.startX) / unit;
      const duration = subframeTimed
        ? Math.max(0.001, Math.min(clipFrameBudget(clip), rawDuration))
        : Math.max(1, Math.min(clipFrameBudget(clip), Math.round(rawDuration)));
      const block = $('#clipsTrack').querySelector(`[data-clip-id="${CSS.escape(clip.id)}"]`);
      if (block) {
        block.style.width = `${Math.max(subframeTimed ? 14 : unit - 7, duration * unit - 4)}px`;
        const label = block.querySelector('small');
        if (label) label.textContent = clip.type === 'motion' ? formatTimelineSeconds(duration) : `${duration}f`;
      }
    }
    if (clipMoveState) {
      const clip = clips.find((item) => item.id === clipMoveState.id);
      const block = $('#clipsTrack').querySelector(`[data-clip-id="${CSS.escape(clipMoveState.id)}"]`);
      if (!clip || !block) return;
      const deltaX = event.clientX - clipMoveState.startX;
      const deltaY = event.clientY - clipMoveState.startY;
      if (Math.hypot(deltaX, deltaY) > 5) clipMoveState.moved = true;
      if (!clipMoveState.moved) return;
      const subframeTimed = ['motion', 'audio', 'video'].includes(clip.type);
      const clipDuration = Math.max(subframeTimed ? 0.001 : 1, Math.min(timelineFrameLimit(), Number(clip.duration) || 1));
      const maxStart = Math.max(0, timelineFrameLimit() - clipDuration);
      clip.start = Math.max(0, Math.min(maxStart, clipMoveState.startFrame + deltaX / timelineUnit()));
      clip.startSeconds = clip.start / Math.max(1, fps);
      if (clip.type !== 'background') {
        const trackRect = $('#clipsTrack').getBoundingClientRect();
        clip.layer = Math.max(0, Math.min(32, Math.floor((event.clientY - trackRect.top) / 36)));
      }
      block.style.left = `${clip.start * timelineUnit()}px`;
      block.style.top = `${clip.layer * 36 + 4}px`;
      $('#clipsTrack').style.height = `${Math.max(1, ...clips.map((item) => (Number(item.layer) || 0) + 1)) * 36}px`;
    }
  });
  window.addEventListener('pointerup', (event) => {
    if (stretchGripDragState && stretchGripDragState.pointerId === event.pointerId) {
      stretchGripDragState = null;
      // Al soltar el tirador el navegador puede emitir un clic sobre la celda
      // que quedó debajo del puntero: se ignora para no cambiar la selección
      // ni cerrar la barra de estirar sin una pulsación deliberada.
      lastGripDragEnd = Date.now();
      syncFrameData();
      persist();
      return;
    }
    if (clipResizeState) {
      const state = clipResizeState;
      const clip = clips.find((item) => item.id === state.id);
      const rawDuration = state.duration + (event.clientX - state.startX) / timelineUnit();
      const subframeTimed = ['motion', 'audio', 'video'].includes(state.type);
      const duration = subframeTimed
        ? Math.max(0.001, Math.min(clip ? clipFrameBudget(clip) : timelineFrameLimit(), rawDuration))
        : Math.max(1, Math.min(clip ? clipFrameBudget(clip) : timelineFrameLimit(), Math.round(rawDuration)));
      clipResizeState = null;
      document.body.classList.remove('clips-track-resize-active');
      if (clip) applyClipDuration(clip, duration);
    }
    if (clipMoveState) {
      const state = clipMoveState;
      clipMoveState = null;
      document.body.classList.remove('clips-track-move-active');
      if (state.moved) {
        lastClipDragId = state.id;
        setTimeout(() => { if (lastClipDragId === state.id) lastClipDragId = ''; }, 300);
        renderClips();
        renderComposition(globalPlaybackFrame);
        persist();
      }
    }
  });
  window.addEventListener('pointercancel', () => {
    if (stretchGripDragState) {
      stretchGripDragState = null;
      syncFrameData();
    }
    if (!clipResizeState && !clipMoveState) return;
    clipResizeState = null;
    clipMoveState = null;
    document.body.classList.remove('clips-track-resize-active', 'clips-track-move-active');
    renderClips();
  });
  $('#clipViewBackBtn').addEventListener('click', () => {
    saveActiveClipFrames();
    setTimelineMode('clips');
    renderComposition(globalPlaybackFrame);
    persist();
  });

  $('#importImageBtn').addEventListener('click', () => $('#imageInput').click());
  function drawImagePlacementPreview() {
    const state = pendingImagePlacement;
    const canvas = $('#imagePlacementCanvas');
    if (!state || !canvas) return;
    const previewCtx = canvas.getContext('2d');
    const canvasWidth = canvas.width;
    const canvasHeight = canvas.height;
    const ratio = canvasWidth / Math.max(1, W);
    previewCtx.clearRect(0, 0, canvasWidth, canvasHeight);
    previewCtx.save();
    previewCtx.globalAlpha = 0.9;
    previewCtx.fillStyle = '#1c1d23';
    previewCtx.fillRect(0, 0, canvasWidth, canvasHeight);
    previewCtx.strokeStyle = '#34353f';
    previewCtx.lineWidth = 1;
    for (let x = 0; x < canvasWidth; x += 18) {
      previewCtx.beginPath();
      previewCtx.moveTo(x, 0);
      previewCtx.lineTo(x, canvasHeight);
      previewCtx.stroke();
    }
    for (let y = 0; y < canvasHeight; y += 18) {
      previewCtx.beginPath();
      previewCtx.moveTo(0, y);
      previewCtx.lineTo(canvasWidth, y);
      previewCtx.stroke();
    }
    previewCtx.restore();
    previewCtx.save();
    previewCtx.translate(canvasWidth / 2 + state.x * ratio, canvasHeight / 2 + state.y * ratio);
    previewCtx.rotate(state.rotation * Math.PI / 180);
    previewCtx.scale(state.scale * ratio, state.scale * ratio);
    previewCtx.drawImage(state.image, -state.image.width / 2, -state.image.height / 2);
    previewCtx.restore();
    const halfWidth = state.image.width * state.scale * ratio / 2;
    const halfHeight = state.image.height * state.scale * ratio / 2;
    const centerX = canvasWidth / 2 + state.x * ratio;
    const centerY = canvasHeight / 2 + state.y * ratio;
    const radians = state.rotation * Math.PI / 180;
    const corners = [[-halfWidth, -halfHeight], [halfWidth, -halfHeight], [halfWidth, halfHeight], [-halfWidth, halfHeight]]
      .map(([x, y]) => ({
        x: centerX + x * Math.cos(radians) - y * Math.sin(radians),
        y: centerY + x * Math.sin(radians) + y * Math.cos(radians),
      }));
    previewCtx.save();
    previewCtx.strokeStyle = '#f4a18b';
    previewCtx.lineWidth = 1.5;
    previewCtx.setLineDash([5, 4]);
    previewCtx.beginPath();
    corners.forEach((point, index) => {
      if (index === 0) previewCtx.moveTo(point.x, point.y);
      else previewCtx.lineTo(point.x, point.y);
    });
    previewCtx.closePath();
    previewCtx.stroke();
    previewCtx.restore();
  }
  function syncImagePlacementControls() {
    const state = pendingImagePlacement;
    if (!state) return;
    const scalePercent = Math.max(10, Math.min(400, Math.round(state.scale * 100)));
    $('#imagePlacementScale').value = String(scalePercent);
    $('#imagePlacementScaleValue').textContent = `${scalePercent}%`;
    $('#imagePlacementRotation').value = String(Math.round(state.rotation));
    $('#imagePlacementRotationValue').textContent = `${Math.round(state.rotation)}°`;
    const xPercent = Math.max(-100, Math.min(100, Math.round(state.x / Math.max(1, W) * 100)));
    const yPercent = Math.max(-100, Math.min(100, Math.round(state.y / Math.max(1, H) * 100)));
    $('#imagePlacementX').value = String(xPercent);
    $('#imagePlacementXValue').textContent = `${xPercent}%`;
    $('#imagePlacementY').value = String(yPercent);
    $('#imagePlacementYValue').textContent = `${yPercent}%`;
  }
  function closeImagePlacement(save = false) {
    const state = pendingImagePlacement;
    if (!state) return;
    if (save) {
      pushHistory();
      const frame = ensureFrameWritable(current);
      const frameContext = frame.getContext('2d');
      frameContext.save();
      frameContext.translate(W / 2 + state.x, H / 2 + state.y);
      frameContext.rotate(state.rotation * Math.PI / 180);
      frameContext.scale(state.scale, state.scale);
      frameContext.drawImage(state.image, -state.image.width / 2, -state.image.height / 2);
      frameContext.restore();
      invalidateFrameCache(frame);
      drawMain();
      syncFrameData();
      persist();
      notify('Imagen colocada en el fotograma');
    }
    URL.revokeObjectURL(state.url);
    pendingImagePlacement = null;
    imagePlacementDrag = null;
    $('#imagePlacementModal').hidden = true;
  }
  $('#imageInput').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const fitScale = Math.min(1, (W * 0.82) / image.width, (H * 0.82) / image.height);
      pendingImagePlacement = {
        image, url: url,
        scale: Math.max(0.1, Math.min(4, fitScale)),
        rotation: 0, x: 0, y: 0,
      };
      const canvas = $('#imagePlacementCanvas');
      canvas.width = 640;
      canvas.height = Math.max(240, Math.round(640 * H / Math.max(1, W)));
      $('.image-placement-viewport').style.aspectRatio = `${W} / ${H}`;
      syncImagePlacementControls();
      drawImagePlacementPreview();
      $('#imagePlacementModal').hidden = false;
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      notify('No se pudo abrir esa imagen');
    };
    image.src = url;
  });
  $('#imagePlacementScale').addEventListener('input', (event) => {
    if (!pendingImagePlacement) return;
    pendingImagePlacement.scale = Math.max(0.1, Math.min(4, Number(event.target.value) / 100));
    syncImagePlacementControls();
    drawImagePlacementPreview();
  });
  $('#imagePlacementRotation').addEventListener('input', (event) => {
    if (!pendingImagePlacement) return;
    pendingImagePlacement.rotation = Number(event.target.value);
    syncImagePlacementControls();
    drawImagePlacementPreview();
  });
  $('#imagePlacementX').addEventListener('input', (event) => {
    if (!pendingImagePlacement) return;
    pendingImagePlacement.x = Number(event.target.value) / 100 * W;
    syncImagePlacementControls();
    drawImagePlacementPreview();
  });
  $('#imagePlacementY').addEventListener('input', (event) => {
    if (!pendingImagePlacement) return;
    pendingImagePlacement.y = Number(event.target.value) / 100 * H;
    syncImagePlacementControls();
    drawImagePlacementPreview();
  });
  function imagePlacementPoint(event) {
    const canvas = $('#imagePlacementCanvas');
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / Math.max(1, rect.width) * canvas.width,
      y: (event.clientY - rect.top) / Math.max(1, rect.height) * canvas.height,
    };
  }
  function startImagePlacementDrag(event, mode = 'move') {
    if (!pendingImagePlacement) return;
    event.preventDefault();
    const point = imagePlacementPoint(event);
    const canvas = $('#imagePlacementCanvas');
    const ratio = canvas.width / Math.max(1, W);
    const centerX = canvas.width / 2 + pendingImagePlacement.x * ratio;
    const centerY = canvas.height / 2 + pendingImagePlacement.y * ratio;
    imagePlacementDrag = {
      mode,
      startX: point.x,
      startY: point.y,
      startOffsetX: pendingImagePlacement.x,
      startOffsetY: pendingImagePlacement.y,
      startScale: pendingImagePlacement.scale,
      startDistance: Math.max(6, Math.hypot(point.x - centerX, point.y - centerY)),
      ratio,
    };
    try { $('#imagePlacementCanvas').setPointerCapture?.(event.pointerId); } catch (error) { /* optional */ }
  }
  $('#imagePlacementCanvas').addEventListener('pointerdown', (event) => startImagePlacementDrag(event, 'move'));
  $('#imagePlacementCorner').addEventListener('pointerdown', (event) => startImagePlacementDrag(event, 'scale'));
  $('#imagePlacementModal').addEventListener('pointermove', (event) => {
    const drag = imagePlacementDrag;
    if (!drag || !pendingImagePlacement) return;
    const point = imagePlacementPoint(event);
    if (drag.mode === 'scale') {
      const canvas = $('#imagePlacementCanvas');
      const ratio = canvas.width / Math.max(1, W);
      const centerX = canvas.width / 2 + pendingImagePlacement.x * ratio;
      const centerY = canvas.height / 2 + pendingImagePlacement.y * ratio;
      const distance = Math.max(6, Math.hypot(point.x - centerX, point.y - centerY));
      pendingImagePlacement.scale = Math.max(0.1, Math.min(4, drag.startScale * distance / drag.startDistance));
    } else {
      pendingImagePlacement.x = drag.startOffsetX + (point.x - drag.startX) / drag.ratio;
      pendingImagePlacement.y = drag.startOffsetY + (point.y - drag.startY) / drag.ratio;
      pendingImagePlacement.x = Math.max(-W, Math.min(W, pendingImagePlacement.x));
      pendingImagePlacement.y = Math.max(-H, Math.min(H, pendingImagePlacement.y));
    }
    syncImagePlacementControls();
    drawImagePlacementPreview();
  });
  window.addEventListener('pointerup', () => { imagePlacementDrag = null; });
  $('#closeImagePlacement').addEventListener('click', () => closeImagePlacement(false));
  $('#cancelImagePlacement').addEventListener('click', () => closeImagePlacement(false));
  $('#saveImagePlacement').addEventListener('click', () => closeImagePlacement(true));
  $('#imagePlacementModal').addEventListener('click', (event) => {
    if (event.target.id === 'imagePlacementModal') closeImagePlacement(false);
  });

  $('#onionBtn').addEventListener('click', toggleOnion);
  $('#onionToggle').addEventListener('click', toggleOnion);
  function toggleOnion() {
    onionOn = !onionOn;
    $('#onionBtn').classList.toggle('active', onionOn);
    $('#onionToggle').classList.toggle('selected', onionOn);
    drawOnion();
    notify(onionOn ? 'Piel de cebolla activada' : 'Piel de cebolla desactivada');
  }
  $('#gridBtn').addEventListener('click', (event) => {
    const enabled = $('#canvasGrid').classList.toggle('visible');
    event.currentTarget.classList.toggle('active', enabled);
  });
  $('#rulerToggle').addEventListener('click', toggleRulerGuide);
  $('#rulerTypeBtn').addEventListener('click', () => {
    rulerGuide.type = rulerGuide.type === 'line' ? 'circle' : 'line';
    defaultRulerGuide(rulerGuide.type);
    drawRulerGuide();
    syncRulerGuideUI();
    notify(rulerGuide.type === 'line' ? 'Regla recta · el trazo se ajusta a la línea' : 'Regla circular · el trazo se ajusta al círculo');
  });
  $('#rulerLockBtn').addEventListener('click', () => {
    rulerGuide.locked = !rulerGuide.locked;
    guideDrag = null;
    drawRulerGuide();
    syncRulerGuideUI();
    notify(rulerGuide.locked ? 'Regla bloqueada · el trazo sigue ajustándose' : 'Regla desbloqueada');
  });
  $('#rulerVisibleBtn').addEventListener('click', () => {
    rulerGuide.visible = !rulerGuide.visible;
    drawRulerGuide();
    syncRulerGuideUI();
    notify(rulerGuide.visible ? 'Regla visible · el trazo se ajusta a la guía' : 'Regla oculta · el trazo ya no se ajusta');
  });
  $('#rulerClearBtn').addEventListener('click', () => setRulerGuideActive(false));
  $('#alphaLockBtn').addEventListener('click', () => {
    const layer = editableTimelineLayer();
    if (!layer) return notify('Alpha Lock solo funciona en capas de dibujo');
    layer.alphaLock = !layer.alphaLock;
    updateFrameEditorControls();
    persist();
    notify(layer.alphaLock
      ? 'Alpha Lock activo: la transparencia de la capa está protegida'
      : 'Alpha Lock desactivado');
  });
  function applyCameraCrop(frameNumber) {
    const stage = $('#canvasStage');
    const cameraClip = activeCameraAt(frameNumber);
    if (!cameraClip) {
      stage?.classList.remove('camera-active');
      return;
    }
    const camera = normalizedCamera(cameraClip.camera);
    const composite = makeCanvas();
    const compositeContext = composite.getContext('2d');
    compositeContext.drawImage(backgroundCanvas, 0, 0);
    compositeContext.drawImage(referenceCanvas, 0, 0);
    compositeContext.drawImage(art, 0, 0);
    const sx = camera.x * W;
    const sy = camera.y * H;
    const sw = Math.max(1, camera.width * W);
    const sh = Math.max(1, camera.height * H);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(composite, sx, sy, sw, sh, 0, 0, W, H);
    ctx.restore();
    stage?.classList.add('camera-active');
  }

  function renderComposition(frameNumber, includeReference = !isPlaying) {
    drawStaticMedia(includeReference, frameNumber, '');
    ctx.clearRect(0, 0, W, H);
    octx.clearRect(0, 0, W, H);
    sbctx.clearRect(0, 0, W, H);
    sactx.clearRect(0, 0, W, H);
    pctx.clearRect(0, 0, W, H);
    art.style.transform = '';
    preview.style.transform = '';
    art.style.opacity = '';
    preview.style.opacity = '';
    const ordered = clips.filter((clip) => clip.type === 'animation' || (clip.type === 'video' && clip.mediaData))
      .sort((a, b) => (Number(a.layer) || 0) - (Number(b.layer) || 0));
    ordered.forEach((clip) => {
      if (clip.type === 'video') {
        drawVideoClip(ctx, clip, frameNumber);
        return;
      }
      const start = Math.max(0, Number(clip.start) || 0);
      const localFrame = frameNumber - start;
      const duration = Number(clip.duration) || sublayerFramesCount(clip);
      if (localFrame < 0 || localFrame >= duration) return;
      getClipSublayers(clip).forEach((layer) => drawSublayerFrame(ctx, clip, layer, frameNumber));
    });
    applyCameraCrop(frameNumber);
    drawFrameTransformOverlay();
    if (timelineMode === 'clips') {
      setPlayheadPosition(frameNumber, 'clips');
      updateTimelineTimeInput(frameNumber);
      $('#frameStatus').textContent = `${formatTimelineSeconds(frameNumber)} / ${formatTimelineSeconds(timelineEndFrame())} · ${clips.length} clips`;
      if (activeClip()?.type === 'motion' && !isPlaying) renderMotionKeyframeBar(activeClip());
      if (isPlaying) syncAudioToFrame(frameNumber);
    }
  }
  function waitForImage(data) {
    const image = mediaImage(data);
    if (!image) return Promise.resolve(null);
    if (image.complete) return Promise.resolve(image.naturalWidth ? image : null);
    return new Promise((resolve) => {
      image.addEventListener('load', () => resolve(image), { once: true });
      image.addEventListener('error', () => resolve(null), { once: true });
    });
  }
  function currentCompositeFrame() {
    if (timelineMode === 'frames' && activeClip()?.type === 'animation') {
      const clip = activeClip();
      return (Number(clip.start) || 0) + sublayerFrameStartTime(clip, activeSublayer(clip), current);
    }
    return Math.max(0, Number(globalPlaybackFrame) || 0);
  }
  async function renderExportFrame(context, frameNumber, opaque = false) {
    context.clearRect(0, 0, W, H);
    if (opaque) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, W, H);
    }
    const backgrounds = clips.filter((clip) => clip.type === 'background' && clip.mediaData)
      .sort((a, b) => (Number(a.layer) || 0) - (Number(b.layer) || 0));
    for (const clip of backgrounds) {
      const image = await waitForImage(clip.mediaData);
      if (image) context.drawImage(image, 0, 0, W, H);
    }
    const visualClips = clips.filter((clip) => clip.type === 'animation' || (clip.type === 'video' && clip.mediaData))
      .sort((a, b) => (Number(a.layer) || 0) - (Number(b.layer) || 0));
    for (const clip of visualClips) {
      if (clip.type === 'video') {
        await drawVideoClipForExport(context, clip, frameNumber);
        continue;
      }
      const localTime = frameNumber - (Number(clip.start) || 0);
      const duration = Number(clip.duration) || clipTimelineDuration(clip);
      if (localTime < 0 || localTime >= duration) continue;
      for (const layer of getClipSublayers(clip)) {
        if (!layer.visible) continue;
        const layerFrames = getSublayerFrames(clip, layer);
        if (!layerFrames.length) continue;
        const frameIndex = sublayerFrameIndexAtTime(clip, layer, localTime);
        const image = await waitForImage(layerFrames[frameIndex]);
        if (!image) continue;
        // En Modo Libre la transformación se evalúa en tiempo continuo
        // (keyframes fraccionarios), no en el índice entero del fotograma.
        const layerTransform = transformAtFrame(layer, layerIsFreeLayer(layer) ? localTime : frameIndex);
        const motionTransform = motionTransformForLayer(clip, layer, frameNumber);
        drawLayerImageWithRig(context, image, clip, layer, localTime,
          composeTransforms(layerTransform, motionTransform),
          Math.max(0, Math.min(1, Number(layer.opacity) || 0)));
      }
    }
    const cameraClip = activeCameraAt(frameNumber);
    if (cameraClip) {
      const camera = normalizedCamera(cameraClip.camera);
      const composite = makeCanvas();
      composite.getContext('2d').drawImage(context.canvas, 0, 0);
      context.clearRect(0, 0, W, H);
      if (opaque) {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, W, H);
      }
      context.drawImage(composite,
        camera.x * W, camera.y * H, Math.max(1, camera.width * W), Math.max(1, camera.height * H),
        0, 0, W, H);
    }
  }
  async function exportCompositeData() {
    saveActiveClipFrames();
    const canvas = makeCanvas();
    await renderExportFrame(canvas.getContext('2d'), currentCompositeFrame());
    return canvas.toDataURL('image/png');
  }
  function audioDataUrlToBuffer(dataUrl) {
    const separator = dataUrl.indexOf(',');
    if (separator < 0) throw new Error('Audio sin datos');
    const binary = atob(dataUrl.slice(separator + 1));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  }
  async function prepareAudioTracks(totalFrames) {
    const sources = clips.filter((clip) => clip.type === 'audio' && clip.mediaData);
    if (!sources.length) return [];
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return [];
    let audioContext;
    try {
      if (!await canEncodeAudio('aac')) return [];
      audioContext = new AudioContextClass();
      const durationSeconds = totalFrames / fps;
      const prepared = [];
      for (const clip of sources) {
        const startFrame = Math.max(0, Number(clip.start) || 0);
        if (startFrame >= totalFrames) continue;
        const start = startFrame / fps;
        const remaining = Math.min(Number(clip.duration) || durationSeconds * fps, totalFrames - startFrame) / fps;
        if (remaining <= 0) continue;
        try {
          const decoded = await audioContext.decodeAudioData(audioDataUrlToBuffer(clip.mediaData));
          const seconds = Math.min(decoded.duration, remaining);
          const sampleCount = Math.max(1, Math.min(decoded.length, Math.floor(seconds * decoded.sampleRate)));
          const trimmed = audioContext.createBuffer(decoded.numberOfChannels, sampleCount, decoded.sampleRate);
          for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
            trimmed.copyToChannel(decoded.getChannelData(channel).subarray(0, sampleCount), channel);
          }
          const source = new AudioBufferSource({ codec: 'aac', quality: new Quality('medium') }, { startTimestamp: start });
          prepared.push({ clip, source, buffer: trimmed });
        } catch (error) {
          console.warn(`No se pudo preparar el audio ${clip.name} para MP4.`, error);
        }
      }
      return prepared;
    } catch (error) {
      console.warn('No se pudieron exportar las pistas de audio a MP4.', error);
      return [];
    } finally {
      if (audioContext) audioContext.close().catch(() => {});
    }
  }
  function syncAudioToFrame(frameNumber) {
    const audioClips = clips.filter((clip) => clip.type === 'audio' && clip.mediaData);
    const activeIds = new Set();
    audioClips.forEach((clip) => {
      const localFrame = frameNumber - (Number(clip.start) || 0);
      if (localFrame < 0 || localFrame >= Number(clip.duration || 1)) return;
      if (Number(clip.sourceDuration) > 0 && localFrame / fps >= Number(clip.sourceDuration)) return;
      activeIds.add(clip.id);
      let audio = audioElements.get(clip.id);
      if (!audio) {
        audio = new Audio(clip.mediaData);
        audioElements.set(clip.id, audio);
      }
      const targetTime = Math.max(0, localFrame / fps);
      if (audio.paused || Math.abs(audio.currentTime - targetTime) > 0.35) audio.currentTime = targetTime;
      if (audio.paused) audio.play().catch(() => {});
    });
    audioElements.forEach((audio, id) => {
      if (!activeIds.has(id)) audio.pause();
    });
  }
  function pauseAllAudio() {
    audioElements.forEach((audio) => audio.pause());
  }
  function updatePlaybackFrameView() {
    const selected = activeClip();
    const layer = activeSublayer(selected);
    if (isEditableClip(selected)) {
      selected.current = current;
      if (layer) layer.current = current;
    }
    const exposure = layer ? getSublayerDurations(selected, layer)[current] || 1 : 1;
    $('#frameStatus').textContent = layerIsFreeLayer(layer)
      ? `${layer ? `${layer.name} · ` : ''}${(framePlaybackCursor / fps).toFixed(2)}s · Modo Libre`
      : `${layer ? `${layer.name} · ` : ''}Fotograma ${current + 1} de ${frames.length} · ${exposure}f`;
    framesRow.querySelectorAll('.frame-cell').forEach((cell, index) => cell.classList.toggle('selected', index === current));
    setPlayheadPosition(framePlaybackCursor, 'frames');
    updateFrameEditorControls();
    if (!$('#sublayersModal').hidden) renderKeyframeEditor();
  }
  function playbackTick(timestamp = performance.now()) {
    if (!isPlaying || !playbackClock) return;
    const elapsedSeconds = Math.max(0, (timestamp - playbackClock.startedAt) / 1000);
    if (timelineMode === 'clips') {
      const length = timelineLength();
      const loopSeconds = Math.max(1 / fps, length / fps);
      const rawPosition = playbackClock.startFrame / fps + elapsedSeconds;
      if (!betaPreferences.loopPlayback && rawPosition >= loopSeconds) {
        globalPlaybackFrame = length;
        renderComposition(globalPlaybackFrame, false);
        updateTimelineTimeInput(globalPlaybackFrame);
        stopPlayback();
        return;
      }
      const positionSeconds = betaPreferences.loopPlayback ? rawPosition % loopSeconds : rawPosition;
      globalPlaybackFrame = positionSeconds * fps;
      renderComposition(globalPlaybackFrame, false);
      updateTimelineTimeInput(globalPlaybackFrame);
    } else {
      const selected = activeClip();
      const layer = activeSublayer(selected);
      const clipDuration = Math.max(sublayerTimelineDuration(selected, layer), Number(selected?.duration) || 1);
      const rawCursor = playbackClock.startCursor + elapsedSeconds * fps;
      if (!betaPreferences.loopPlayback && rawCursor >= clipDuration) {
        framePlaybackCursor = Math.max(0, clipDuration - Number.EPSILON);
        current = sublayerFrameIndexAtTime(selected, layer, framePlaybackCursor);
        if (isEditableClip(selected)) globalPlaybackFrame = (Number(selected.start) || 0) + framePlaybackCursor;
        drawMain();
        updatePlaybackFrameView();
        stopPlayback();
        return;
      }
      framePlaybackCursor = betaPreferences.loopPlayback ? rawCursor % clipDuration : rawCursor;
      current = sublayerFrameIndexAtTime(selected, layer, framePlaybackCursor);
      if (isEditableClip(selected)) globalPlaybackFrame = (Number(selected.start) || 0) + framePlaybackCursor;
      drawMain();
      updatePlaybackFrameView();
    }
    playTimer = requestAnimationFrame(playbackTick);
  }
  function startPlaybackTimer() {
    if (playTimer) cancelAnimationFrame(playTimer);
    const now = performance.now();
    playbackClock = { startedAt: now, startFrame: globalPlaybackFrame, startCursor: framePlaybackCursor };
    if (timelineMode === 'clips') {
      renderComposition(globalPlaybackFrame, false);
      syncAudioToFrame(globalPlaybackFrame);
    }
    playTimer = requestAnimationFrame(playbackTick);
  }
  function syncFpsControls() {
    $('#fpsLabel').textContent = fps;
    $('#fpsMetric').innerHTML = `${fps} <small>fps</small>`;
    if ($('#fpsControlValue')) $('#fpsControlValue').textContent = `${fps} fps`;
  }
  function commitTimelineTimeInput() {
    const input = $('#timelineTimeInput');
    const seconds = parseSecondsInput(input.value);
    if (!Number.isFinite(seconds) || seconds < 0) {
      updateTimelineTimeInput(globalPlaybackFrame, true);
      notify('Escribe un tiempo válido, por ejemplo 1,25');
      return;
    }
    if (isPlaying) stopPlayback();
    const maximumSeconds = timelineLength() / Math.max(1, fps);
    const position = Math.max(0, Math.min(maximumSeconds, seconds));
    seekClipEditorTo(position * fps);
    updateTimelineTimeInput(globalPlaybackFrame, true);
    if (position !== seconds) notify('El cabezal se ajustó al final de la composición');
  }
  $('#timelineTimeInput').addEventListener('change', commitTimelineTimeInput);
  $('#timelineTimeInput').addEventListener('blur', () => updateTimelineTimeInput(globalPlaybackFrame, true));
  $('#timelineTimeInput').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    commitTimelineTimeInput();
    event.currentTarget.blur();
  });
  function stopPlayback() {
    isPlaying = false;
    if (playTimer) cancelAnimationFrame(playTimer);
    playTimer = 0;
    playbackClock = null;
    pauseAllAudio();
    pauseAllVideos();
    syncFrameData();
  }
  function togglePlayback() {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (timelineMode === 'frames') {
      const clip = activeClip();
      const layer = activeSublayer(clip);
      framePlaybackCursor = layer ? sublayerFrameStartTime(clip, layer, current) : current;
    }
    isPlaying = true;
    syncFrameData();
    startPlaybackTimer();
  }
  $('#playBtn').addEventListener('click', togglePlayback);
  function safeFileName(value) {
    return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  let exportCounter = 0;
  let pendingMediaExport = '';
  function numberedExportName(extension, label) {
    exportCounter += 1;
    const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
    const sequence = String(exportCounter).padStart(3, '0');
    return `${safeFileName(projectName) || 'animacion'}-${label}-${timestamp}-${sequence}.${extension}`;
  }
  async function shareFile(name, data, dialogTitle = 'Compartir archivo') {
    const file = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: name, files: [file.uri], dialogTitle });
  }
  // ---- Carpeta de exportación recordada -----------------------------------
  let rememberedExportFolder = null;
  let exportFolderPermission = 'unknown';
  let activeExportFolder = null;
  function exportFolderLabel(handle = rememberedExportFolder) {
    return handle?.name?.trim() || (handle ? 'Carpeta elegida' : 'Descargas del navegador');
  }
  function syncExportFolderUI() {
    const row = $('#exportFolderRow');
    if (!row) return;
    const supported = !Capacitor.isNativePlatform() && folderExportSupported();
    row.hidden = !supported;
    if (!supported) return;
    const name = $('#exportFolderName');
    const status = $('#exportFolderStatus');
    const forget = $('#exportFolderForgetBtn');
    const pick = $('#exportFolderPickBtn');
    if (!name || !status || !forget || !pick) return;
    if (rememberedExportFolder) {
      name.textContent = exportFolderLabel();
      status.textContent = exportFolderPermission === 'granted'
        ? 'Se reutilizará sin volver a preguntar.'
        : 'El navegador pedirá permiso la próxima vez que exportes.';
      pick.textContent = 'Cambiar';
      forget.hidden = false;
    } else {
      name.textContent = 'Descargas del navegador';
      status.textContent = 'Elige una carpeta para reutilizarla en las próximas exportaciones.';
      pick.textContent = 'Elegir carpeta';
      forget.hidden = true;
    }
  }
  async function loadExportFolder() {
    if (Capacitor.isNativePlatform() || !folderExportSupported()) {
      syncExportFolderUI();
      return;
    }
    const handle = await getRememberedFolder().catch(() => null);
    rememberedExportFolder = handle;
    // Solo consulta: pedir permiso aquí rompería la regla de gesto del usuario.
    exportFolderPermission = handle ? await queryFolderPermission(handle).catch(() => 'prompt') : 'unknown';
    syncExportFolderUI();
  }
  async function pickExportFolder() {
    if (!folderExportSupported()) {
      notify('Este navegador no permite elegir carpeta; se usará la descarga');
      return;
    }
    try {
      const handle = await chooseExportFolder();
      if (!handle) return;
      rememberedExportFolder = handle;
      exportFolderPermission = await requestFolderPermission(handle);
      syncExportFolderUI();
      notify(exportFolderPermission === 'granted'
        ? `Carpeta recordada: ${exportFolderLabel(handle)}`
        : 'Carpeta elegida; el navegador pedirá permiso al guardar');
      // Si ya había una exportación esperando, continúa directamente en ella.
      if (pendingMediaExport) await saveMediaExport('file');
    } catch (error) {
      console.warn('No se pudo elegir la carpeta de exportación', error);
      notify('No se pudo usar esa carpeta; se guardará como descarga');
    }
  }
  async function resolveExportFolder() {
    if (Capacitor.isNativePlatform() || !folderExportSupported()) return null;
    const handle = rememberedExportFolder || await reuseExportFolder().catch(() => null);
    if (!handle) {
      rememberedExportFolder = null;
      exportFolderPermission = 'unknown';
      syncExportFolderUI();
      return null;
    }
    try {
      // Dentro del gesto del usuario: el navegador puede pedir permiso aquí.
      exportFolderPermission = await requestFolderPermission(handle);
    } catch {
      exportFolderPermission = 'denied';
    }
    if (exportFolderPermission === 'denied') {
      await forgetExportFolder().catch(() => {});
      rememberedExportFolder = null;
      syncExportFolderUI();
      notify('Permiso de carpeta denegado; se guardará como descarga');
      return null;
    }
    rememberedExportFolder = handle;
    syncExportFolderUI();
    return exportFolderPermission === 'granted' ? handle : null;
  }
  async function deliverExport(name, data, mimeType, destination = 'file') {
    const payload = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
    if (Capacitor.isNativePlatform()) {
      if (destination === 'gallery') {
        const base64 = typeof payload === 'string' && payload.startsWith('data:') ? payload.split(',')[1] : bytesToBase64(payload);
        await shareFile(name, base64, 'Guardar en la galería');
        notify('Elige Fotos o Galería para guardar la exportación');
      } else {
        const base64 = typeof payload === 'string' && payload.startsWith('data:') ? payload.split(',')[1] : bytesToBase64(payload);
        await Filesystem.writeFile({ path: name, data: base64, directory: Directory.Documents });
        notify('Archivo guardado en Documentos');
      }
      return;
    }
    const blob = data instanceof Blob ? data : (typeof data === 'string' && data.startsWith('data:')
      ? await (await fetch(data)).blob() : new Blob([data], { type: mimeType }));
    // Reutiliza la carpeta recordada sin abrir el selector otra vez.
    if (destination === 'file' && activeExportFolder) {
      try {
        await writeFileToFolder(activeExportFolder, name, blob);
        notify(`Guardado en ${exportFolderLabel(activeExportFolder)}/${name}`);
        return;
      } catch (error) {
        console.warn('No se pudo escribir en la carpeta recordada; se descarga', error);
        notify('La carpeta ya no está disponible; se guardó como descarga');
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    notify(destination === 'gallery' ? 'Descarga lista; puedes añadirla a tu galería' : 'Archivo descargado');
  }
  function openExportDestination(type) {
    pendingMediaExport = type;
    closeExportMenu();
    syncExportFolderUI();
    $('#exportDestinationTitle').textContent = type === 'image' ? 'Guardar imagen' : 'Guardar vídeo';
    const mediaName = type === 'image' ? 'La imagen' : 'El vídeo';
    const destinationNote = Capacitor.isNativePlatform()
      ? 'Se abrirá el selector para elegir Fotos o Galería.'
      : 'Se descargará el archivo; después podrás añadirlo a tu galería.';
    $('#exportDestinationDescription').textContent = `${mediaName} recibirá un nombre numerado para conservar tus versiones. ${destinationNote}`;
    $('#saveToGalleryBtn').querySelector('small').textContent = Capacitor.isNativePlatform()
      ? 'Elige Fotos o Galería en el menú del dispositivo'
      : 'Descarga el archivo para añadirlo a tu galería';
    $('#exportDestinationModal').hidden = false;
  }
  async function saveMediaExport(destination) {
    $('#exportDestinationModal').hidden = true;
    const type = pendingMediaExport;
    pendingMediaExport = '';
    activeExportFolder = destination === 'file' ? await resolveExportFolder() : null;
    try {
      if (type === 'image') await exportPng(destination);
      if (type === 'video') await exportMp4(destination);
    } finally {
      activeExportFolder = null;
    }
  }
  $('#closeExportDestination').addEventListener('click', () => { $('#exportDestinationModal').hidden = true; });
  $('#exportDestinationModal').addEventListener('click', (event) => {
    if (event.target.id === 'exportDestinationModal') event.currentTarget.hidden = true;
  });
  $('#saveAsFileBtn').addEventListener('click', () => saveMediaExport('file'));
  $('#saveToGalleryBtn').addEventListener('click', () => saveMediaExport('gallery'));
  $('#exportFolderPickBtn')?.addEventListener('click', () => { pickExportFolder(); });
  $('#exportFolderForgetBtn')?.addEventListener('click', async () => {
    await forgetExportFolder().catch(() => {});
    rememberedExportFolder = null;
    exportFolderPermission = 'unknown';
    syncExportFolderUI();
    notify('Se volverá a usar la descarga del navegador');
  });
  loadExportFolder();
  function bytesToBase64(value) {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return btoa(binary);
  }
  function setExportStatus(message) {
    const status = $('#exportStatus');
    const progress = $('.video-export-track');
    const progressBar = $('#exportProgressBar');
    if (status) status.textContent = message;
    const percentage = Number(message.match(/(\d+)%/)?.[1] ?? 0);
    if (progress) progress.setAttribute('aria-valuenow', String(percentage));
    if (progressBar) progressBar.style.width = `${percentage}%`;
  }
  async function exportPng(destination = 'file') {
    if (exportInProgress) return;
    exportInProgress = true;
    setExportProgress(true);
    const frame = currentCompositeFrame();
    const name = numberedExportName('png', `fotograma-${String(Math.floor(frame) + 1).padStart(2, '0')}`);
    try {
      const dataUrl = await exportCompositeData();
      await deliverExport(name, dataUrl, 'image/png', destination);
    } catch (error) {
      console.error(error);
      notify('No se pudo exportar el fotograma');
    } finally {
      exportInProgress = false;
      setExportProgress(false);
      closeExportMenu();
    }
  }
  async function exportMp4(destination = 'file') {
    if (exportInProgress) return;
    exportInProgress = true;
    setExportProgress(true);
    let output = null;
    let finalized = false;
    const exportButton = $('#exportBtn');
    const pngButton = $('#exportPngBtn');
    const mp4Button = $('#exportMp4Btn');
    [exportButton, pngButton, mp4Button].forEach((button) => { if (button) button.disabled = true; });
    closeExportMenu();
    $('#videoExportModal').hidden = false;
    setExportStatus('Preparando exportación…');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (isPlaying) stopPlayback();
    saveActiveClipFrames();
    const totalFrames = Math.max(1, Math.ceil(timelineLength()));
    const exportFps = Math.max(1, Number(fps) || 12);
    const target = new BufferTarget();
    const audioTracks = [];
    try {
      setExportStatus(`Preparando ${totalFrames} fotogramas…`);
      // H.264 es el códec con más compatibilidad externa; VP9/AV1 dentro de
      // MP4 cubren equipos donde el codificador H.264 no está disponible.
      const videoCodec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], {
        width: W, height: H, frameRate: exportFps, quality: new Quality('medium'),
      });
      if (!videoCodec) throw new Error('Este dispositivo no admite codificación de vídeo MP4 (H.264, VP9 ni AV1).');
      const preparedAudio = await prepareAudioTracks(totalFrames);
      const videoCanvas = makeCanvas();
      const videoSource = new CanvasSource(videoCanvas, {
        codec: videoCodec, quality: new Quality('medium'), keyFrameInterval: 2,
      });
      output = new Output({ format: new Mp4OutputFormat(), target });
      output.addVideoTrack(videoSource, { name: projectName });
      preparedAudio.forEach((track) => {
        output.addAudioTrack(track.source, { name: track.clip.name });
        audioTracks.push(track);
      });
      await output.start();
      const audioWork = Promise.all(audioTracks.map(async ({ source, buffer, clip }) => {
        try {
          await source.add(buffer);
          source.close();
        } catch (error) {
          console.warn(`No se pudo codificar la pista ${clip.name}.`, error);
          throw error;
        }
      }));
      const context = videoCanvas.getContext('2d');
      for (let frame = 0; frame < totalFrames; frame++) {
        await renderExportFrame(context, frame, true);
        await videoSource.add(frame / exportFps, 1 / exportFps);
        if (frame % 4 === 0 || frame === totalFrames - 1) {
          setExportStatus(`Renderizando MP4 · ${Math.floor((frame + 1) / totalFrames * 100)}%`);
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
      }
      videoSource.close();
      await audioWork;
      setExportStatus('Finalizando MP4…');
      await output.finalize();
      finalized = true;
      const buffer = target.buffer;
      if (!buffer) throw new Error('El MP4 quedó vacío.');
      // Nunca entregamos un archivo .mp4 con otro contenido: comprobamos el
      // contenedor y la duración real antes de guardarlo.
      const probe = assertPlayableMp4(buffer, totalFrames, exportFps);
      const name = numberedExportName('mp4', 'animacion');
      await deliverExport(name, buffer, 'video/mp4', destination);
      notify(videoCodec === 'avc'
        ? `MP4 listo · ${totalFrames} fotogramas · ${probe.durationSeconds.toFixed(2)} s`
        : `MP4 listo en ${videoCodec.toUpperCase()} · H.264 no disponible en este equipo`);
    } catch (error) {
      console.error('Error al exportar MP4:', error);
      notify(error?.message?.includes('MP4') || error?.message?.includes('códec')
        ? error.message
        : 'No se pudo generar el MP4. Revisa la compatibilidad del navegador.');
    } finally {
      if (output && !finalized) await output.cancel().catch(() => {});
      [exportButton, pngButton, mp4Button].forEach((button) => { if (button) button.disabled = false; });
      exportInProgress = false;
      setExportProgress(false);
      setExportStatus('');
      $('#videoExportModal').hidden = true;
      closeExportMenu();
    }
  }
  function setExportButtonExpanded(expanded) {
    $('#exportBtn')?.setAttribute('aria-expanded', String(expanded));
  }
  function closeExportMenu() {
    // React owns the portal and its open state. Keeping the DOM hidden as well
    // makes the legacy engine safe during the same event turn.
    window.dispatchEvent(new CustomEvent('cinnamon:export-close'));
    const menu = $('#exportMenu');
    if (menu) menu.hidden = true;
    setExportButtonExpanded(false);
  }
  function setExportProgress(value) {
    window.dispatchEvent(new CustomEvent('cinnamon:export-progress', { detail: value }));
  }
  window.addEventListener('cinnamon:export-action', (event) => {
    if (exportInProgress) return;
    if (event.detail === 'project') exportProjectFile();
    else if (event.detail === 'image') openExportDestination('image');
    else if (event.detail === 'video') openExportDestination('video');
  });
  function currentProjectFile() {
    updateActiveRecord();
    return {
      format: 'lig-animation-project', version: 1, id: activeProjectId, name: projectName,
      width: W, height: H, fps, current, fillTolerance, activeClipId, activeSublayerId, stretchFrameEnabled: true,
      brush: { size, opacity, smoothing, tip: brushTip, color, style: brushStyle }, frames: serializeFrames(),
      clips: clips.map(cloneClipRecord),
      resourceGroups: cloneResourceGroups(resourceGroups),
    };
  }
  async function exportProjectFile() {
    if (exportInProgress) return;
    exportInProgress = true;
    setExportProgress(true);
    try {
      const content = JSON.stringify(currentProjectFile());
      const name = numberedExportName('cinnamon.json', 'proyecto');
      await deliverExport(name, new Blob([content], { type: 'application/json' }), 'application/json', 'file');
    } catch (error) {
      console.error(error);
      notify('No se pudo exportar el proyecto');
    } finally {
      exportInProgress = false;
      setExportProgress(false);
      closeExportMenu();
    }
  }

  function defaultBrushSettings() {
    return { size: 5, opacity: 1, smoothing: 0.18, tip: 'round', color: '#26252b', style: 'solid' };
  }
  function applyProjectBrush(settings = {}) {
    size = Math.max(1, Math.min(80, Number(settings.size) || 5));
    opacity = Math.max(0.01, Math.min(1, Number(settings.opacity) || 1));
    smoothing = Math.max(0, Math.min(0.8, Number(settings.smoothing ?? 0.18)));
    brushTip = settings.tip === 'square' ? 'square' : 'round';
    brushStyle = BRUSH_STYLES.includes(settings.style) ? settings.style : 'solid';
    updateColor(/^#[0-9a-f]{6}$/i.test(settings.color || '') ? settings.color : '#26252b');
    updateBrushPreview();
  }
  function newProjectRecord(name, frameCanvases = [blankFrame()], projectFps = 12) {
    const id = createId();
    const cappedFrames = frameCanvases.slice(0, MAX_DRAWING_FRAMES);
    const savedFrames = cappedFrames.map(frameData);
    const clip = makeAnimationClip('Animación 1', cappedFrames);
    return {
      id, name, width: W, height: H, fps: projectFps, current: 0, brush: defaultBrushSettings(), stretchFrameEnabled: false,
      frames: [...savedFrames], clips: [clip], activeClipId: clip.id, activeSublayerId: clip.activeSublayerId, updatedAt: Date.now(),
    };
  }
  function renderProjectList() {
    const list = $('#projectList');
    list.innerHTML = '';
    if (!projects.length) {
      const empty = document.createElement('div');
      empty.className = 'project-list-empty';
      empty.textContent = 'Aún no tienes proyectos. Crea uno para empezar.';
      list.appendChild(empty);
      return;
    }
    [...projects].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).forEach((project) => {
      const card = document.createElement('div');
      card.className = `project-card${project.id === activeProjectId ? ' active' : ''}`;
      const main = document.createElement('button');
      main.className = 'project-card-main';
      main.type = 'button';
      const preview = document.createElement('span');
      preview.className = 'project-card-preview';
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'lazy';
      const projectFrameIndex = Math.min(Number(project.current) || 0, Math.max(0, (project.frames?.length || 1) - 1));
      const previewData = project.id === activeProjectId && frames[current]
        ? frameData(frames[current]) : project.frames?.[projectFrameIndex];
      if (previewData) image.src = previewData;
      preview.appendChild(image);
      const details = document.createElement('span');
      details.className = 'project-card-details';
      const title = document.createElement('strong');
      title.textContent = project.name;
      const meta = document.createElement('span');
      const frameCount = project.id === activeProjectId ? frames.length : (project.frames?.length || 1);
      meta.textContent = `${frameCount} ${frameCount === 1 ? 'fotograma' : 'fotogramas'} · ${project.width || 1280} × ${project.height || 720} px · ${project.fps || 12} fps`;
      details.append(title, meta);
      main.append(preview, details);
      main.addEventListener('click', () => activateProject(project.id));
      const actions = document.createElement('div');
      actions.className = 'project-card-actions';
      const rename = document.createElement('button');
      rename.type = 'button';
      rename.title = 'Renombrar proyecto';
      rename.setAttribute('aria-label', `Renombrar ${project.name}`);
      rename.textContent = '✎';
      rename.addEventListener('click', () => renameProject(project.id));
      const duplicate = document.createElement('button');
      duplicate.type = 'button';
      duplicate.title = 'Duplicar proyecto';
      duplicate.setAttribute('aria-label', `Duplicar ${project.name}`);
      duplicate.textContent = '▣';
      duplicate.addEventListener('click', () => duplicateProject(project.id));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'delete-project';
      remove.title = 'Eliminar proyecto';
      remove.setAttribute('aria-label', `Eliminar ${project.name}`);
      remove.textContent = '⌫';
      remove.addEventListener('click', () => deleteProject(project.id));
      actions.append(rename, duplicate, remove);
      card.append(main, actions);
      list.appendChild(card);
    });
  }
  function resetEditorScroll() {
    const scrollers = [
      document.scrollingElement, document.documentElement, document.body,
      $('#projectsModal'), $('#projectList'), document.querySelector('.projects-modal'),
      document.querySelector('.editor-column'), $('#stageWrap'),
    ];
    scrollers.forEach((element) => { if (element) element.scrollTop = 0; });
    requestAnimationFrame(() => {
      scrollers.forEach((element) => { if (element) element.scrollTop = 0; });
    });
  }
  function openProjects() {
    if (isPlaying) stopPlayback();
    persist();
    renderProjectList();
    $('#projectsModal').hidden = false;
  }
  function syncBetaSettings() {
    if ($('#onionSettingsEnabled')) $('#onionSettingsEnabled').checked = betaPreferences.onionEnabled;
    if ($('#onionCount')) $('#onionCount').value = String(betaPreferences.onionFrames);
    if ($('#onionCountLabel')) $('#onionCountLabel').textContent = String(betaPreferences.onionFrames);
    if ($('#onionOpacity')) $('#onionOpacity').value = String(betaPreferences.onionOpacity);
    if ($('#onionOpacityLabel')) $('#onionOpacityLabel').textContent = `${betaPreferences.onionOpacity}%`;
    if ($('#onionTintEnabled')) $('#onionTintEnabled').checked = betaPreferences.onionTintEnabled;
    if ($('#onionPrevColor')) $('#onionPrevColor').value = betaPreferences.onionPrevColor;
    if ($('#onionNextColor')) $('#onionNextColor').value = betaPreferences.onionNextColor;
    $('#betaLoopEnabled').checked = betaPreferences.loopPlayback;
    ['#onionCount', '#onionOpacity'].forEach((selector) => {
      $(selector)?.closest('.beta-setting-row, .onion-color-row')?.classList.toggle('disabled', !betaPreferences.onionEnabled);
    });
    $('.onion-color-row')?.classList.toggle('disabled', !betaPreferences.onionEnabled || !betaPreferences.onionTintEnabled);
    if ($('#betaBrushesEnabled')) $('#betaBrushesEnabled').checked = betaPreferences.brushesEnabled;
    if ($('#betaBrushStoryboard')) $('#betaBrushStoryboard').checked = betaPreferences.brushStoryboard;
    if ($('#betaBrushGraphite')) $('#betaBrushGraphite').checked = betaPreferences.brushGraphite;
    if ($('#betaBrushShading')) $('#betaBrushShading').checked = betaPreferences.brushShading;
    $('#betaBrushOptions')?.classList.toggle('disabled', !betaPreferences.brushesEnabled);
    syncBrushPresetAvailability();
    syncQuickBrush();
  }
  function saveBetaSettings() {
    try { localStorage.setItem('cinnamon-beta-settings-v1', JSON.stringify(betaPreferences)); } catch (error) { /* optional convenience */ }
    syncBetaSettings();
    updateBrushPreview();
    drawOnion();
    if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
    persist();
  }
  let settingsOpenedFromHome = false;
  $('#betaSettingsBtn').addEventListener('click', () => {
    settingsOpenedFromHome = true;
    $('#projectsModal').hidden = true;
    syncBetaSettings();
    $('#projectSettingsModal').hidden = false;
  });
  $('#topSettingsBtn').addEventListener('click', () => {
    settingsOpenedFromHome = false;
    syncBetaSettings();
    $('#projectSettingsModal').hidden = false;
  });
  $('#topColorBtn').addEventListener('click', openColorPicker);
  $('#onionSettingsEnabled').addEventListener('change', (event) => { betaPreferences.onionEnabled = event.target.checked; saveBetaSettings(); });
  $('#onionCount').addEventListener('input', (event) => { betaPreferences.onionFrames = Math.max(1, Math.min(3, Number(event.target.value) || 1)); saveBetaSettings(); });
  $('#onionOpacity').addEventListener('input', (event) => { betaPreferences.onionOpacity = Math.max(5, Math.min(50, Number(event.target.value) || 18)); saveBetaSettings(); });
  $('#onionTintEnabled').addEventListener('change', (event) => { betaPreferences.onionTintEnabled = event.target.checked; saveBetaSettings(); });
  $('#onionPrevColor').addEventListener('input', (event) => { betaPreferences.onionPrevColor = event.target.value; saveBetaSettings(); });
  $('#onionNextColor').addEventListener('input', (event) => { betaPreferences.onionNextColor = event.target.value; saveBetaSettings(); });
  $('#betaLoopEnabled').addEventListener('change', (event) => { betaPreferences.loopPlayback = event.target.checked; saveBetaSettings(); });
  $('#betaBrushesEnabled').addEventListener('change', (event) => { betaPreferences.brushesEnabled = event.target.checked; saveBetaSettings(); });
  $('#betaBrushStoryboard').addEventListener('change', (event) => { betaPreferences.brushStoryboard = event.target.checked; saveBetaSettings(); });
  $('#betaBrushGraphite').addEventListener('change', (event) => { betaPreferences.brushGraphite = event.target.checked; saveBetaSettings(); });
  $('#betaBrushShading').addEventListener('change', (event) => { betaPreferences.brushShading = event.target.checked; saveBetaSettings(); });
  $('#closeProjectSettings').addEventListener('click', () => {
    $('#projectSettingsModal').hidden = true;
    if (settingsOpenedFromHome) { settingsOpenedFromHome = false; openProjects(); }
  });
  $('#projectSettingsModal').addEventListener('click', (event) => {
    if (event.target.id !== 'projectSettingsModal') return;
    event.currentTarget.hidden = true;
    if (settingsOpenedFromHome) { settingsOpenedFromHome = false; openProjects(); }
  });
  function leaveProject() {
    persist();
    if (isPlaying) stopPlayback();
    $('#projectSettingsModal').hidden = true;
    openProjects();
  }
  $('#leaveProjectBtn').addEventListener('click', leaveProject);
  $('#changeProjectBtn').addEventListener('click', leaveProject);
  $('#exitEditorBtn').addEventListener('click', leaveProject);
  $('#closeProjects').addEventListener('click', () => { $('#projectsModal').hidden = true; resetEditorScroll(); });
  async function activateProject(id) {
    const record = projects.find((project) => project.id === id);
    if (!record) return;
    if (id === activeProjectId) {
      $('#projectsModal').hidden = true;
      resetEditorScroll();
      return;
    }
    if (rigPanelOpen) setRigPanelOpen(false);
    persist();
    stopPlayback();
    clearVideoElements();
    setProjectCanvasSize(record.width || 1280, record.height || 720);
    const sequence = ++loadSequence;
    const incoming = await Promise.all((record.frames || []).map(restoreData));
    if (sequence !== loadSequence) return;
    activeProjectId = record.id;
    projectName = record.name || 'Sin título';
    fps = normalizeFps(record.fps);
    fillTolerance = Number.isFinite(Number(record.fillTolerance)) ? Math.max(0, Math.min(100, Number(record.fillTolerance))) : 18;
    stretchFrameEnabled = true;
    activeStretchBarFrame = null;
    selectedStretchFrames.clear();
    frames = incoming.length ? incoming : [blankFrame()];
    current = Math.max(0, Math.min(Number(record.current) || 0, frames.length - 1));
    clips = normalizeClipData(record.clips, record.frames || [], record.current, fps);
    activeClipId = clips.some((clip) => clip.id === record.activeClipId)
      ? record.activeClipId : (clips.find((clip) => clip.type === 'animation') || clips[0]).id;
    const loadedClip = activeClip();
    activeSublayerId = loadedClip?.activeSublayerId || loadedClip?.baseSublayerId || record.activeSublayerId || '';
    if (isEditableClip(loadedClip)) {
      const layer = activeSublayer(loadedClip);
      const savedFrames = getSublayerFrames(loadedClip, layer);
      frames = await restoreFrameList(savedFrames);
      composeLayerTexts(layer);
      if (!frames.length) frames = [blankFrame()];
      current = Math.max(0, Math.min(Number(layer.current ?? loadedClip.current) || 0, frames.length - 1));
    }
    lastFrameAnchor = current;
    selectedStretchFrames = new Set([current]);
    const loadedLayer = isEditableClip(loadedClip) ? activeSublayer(loadedClip) : null;
    framePlaybackCursor = loadedLayer ? sublayerFrameStartTime(loadedClip, loadedLayer, current) : current;
    globalPlaybackFrame = (Number(loadedClip?.start) || 0) + (loadedClip?.type === 'animation' ? framePlaybackCursor : 0);
    keyframeDraft = null;
    keyframeDraftKey = '';
    applyProjectBrush(record.brush);
    undoStack = [];
    redoStack = [];
    $('#projectName').textContent = projectName;
    $('#settingsProjectName').textContent = projectName;
    $('.info-card strong').textContent = projectName;
    setNavigationMode(false);
    setFpsDisplay();
    setTimelineMode('clips');
    syncFrameData();
    renderClips();
    renderProjectList();
    $('#projectsModal').hidden = true;
    resetEditorScroll();
    resetCameraView();
    persist();
  }
  function setFpsDisplay() {
    syncFpsControls();
    updateTimelineTimeInput(globalPlaybackFrame, true);
  }
  let createProjectFps = 12;
  function updateCreateFps() {
    $('#createFpsValue').textContent = `${createProjectFps} FPS`;
    $('#createFpsDown').disabled = createProjectFps <= 1;
    $('#createFpsUp').disabled = createProjectFps >= 60;
  }
  $('#newProjectBtn').addEventListener('click', () => {
    createProjectFps = fps;
    $('#createProjectName').value = 'Mi animación';
    $('#createCanvasWidth').value = W;
    $('#createCanvasHeight').value = H;
    updateCreateFps();
    $('#createProjectModal').hidden = false;
    $('#createProjectName').focus();
  });
  $('#createFpsDown').addEventListener('click', () => { createProjectFps = Math.max(1, createProjectFps - 1); updateCreateFps(); });
  $('#createFpsUp').addEventListener('click', () => { createProjectFps = Math.min(60, createProjectFps + 1); updateCreateFps(); });
  function closeCreateProject() { $('#createProjectModal').hidden = true; }
  $('#closeCreateProject').addEventListener('click', closeCreateProject);
  $('#cancelCreateProject').addEventListener('click', closeCreateProject);
  $('#createProjectModal').addEventListener('click', (event) => { if (event.target.id === 'createProjectModal') closeCreateProject(); });
  $('#confirmCreateProject').addEventListener('click', async () => {
    const name = $('#createProjectName').value.trim();
    const width = Number($('#createCanvasWidth').value);
    const height = Number($('#createCanvasHeight').value);
    if (!name) { $('#createProjectName').focus(); notify('Escribe un nombre para el proyecto'); return; }
    if (!Number.isInteger(width) || width < 64 || width > 4096 || !Number.isInteger(height) || height < 64 || height > 4096) {
      notify('El lienzo debe medir entre 64 y 4096 px por lado');
      return;
    }
    persist();
    setProjectCanvasSize(width, height);
    const record = newProjectRecord(name, [blankFrame()], createProjectFps);
    projects.push(record);
    closeCreateProject();
    await activateProject(record.id);
    renderProjectList();
    notify('Proyecto creado');
  });
  function duplicateProject(id) {
    if (id === activeProjectId) updateActiveRecord();
    const source = projects.find((project) => project.id === id);
    if (!source) return;
    const sublayerIdMaps = new Map();
    const clipIdMaps = new Map();
    const copiedClips = (source.clips || []).map((clip) => {
      const copied = cloneClipRecord(clip);
      copied.id = createId();
      clipIdMaps.set(clip.id, copied.id);
      if (Array.isArray(copied.sublayers)) {
        const ids = new Map(copied.sublayers.map((layer) => [layer.id, createId()]));
        sublayerIdMaps.set(clip.id, ids);
        copied.sublayers = copied.sublayers.map((layer) => ({ ...layer, id: ids.get(layer.id) }));
        copied.baseSublayerId = ids.get(copied.baseSublayerId) || copied.sublayers[0]?.id;
        copied.activeSublayerId = ids.get(copied.activeSublayerId) || copied.baseSublayerId;
      }
      return copied;
    });
    copiedClips.forEach((clip) => {
      if (clip.type !== 'motion') return;
      clip.targets = (clip.targets || []).flatMap((target) => {
        const copiedClipId = clipIdMaps.get(target.clipId);
        const copiedSublayerId = sublayerIdMaps.get(target.clipId)?.get(target.sublayerId);
        return copiedClipId && copiedSublayerId
          ? [{ clipId: copiedClipId, sublayerId: copiedSublayerId }]
          : [];
      });
    });
    const activeClipIndex = (source.clips || []).findIndex((clip) => clip.id === source.activeClipId);
    const activeSourceClip = source.clips?.[activeClipIndex];
    const activeIds = activeSourceClip ? sublayerIdMaps.get(activeSourceClip.id) : null;
    const copy = {
      ...source,
      id: createId(),
      name: `${source.name} (copia)`,
      frames: [...(source.frames || [])],
      clips: copiedClips,
      activeClipId: copiedClips[activeClipIndex]?.id || copiedClips[0]?.id || '',
      activeSublayerId: activeIds?.get(source.activeSublayerId) || copiedClips[activeClipIndex]?.activeSublayerId || '',
      current: source.current || 0,
      updatedAt: Date.now(),
    };
    projects.push(copy);
    persist();
    renderProjectList();
    notify('Proyecto duplicado');
  }
  $('#duplicateProjectBtn').addEventListener('click', () => duplicateProject(activeProjectId));
  async function deleteProject(id) {
    if (projects.length <= 1) return notify('Crea otro proyecto antes de eliminar este');
    const record = projects.find((project) => project.id === id);
    if (!record || !confirm(`¿Eliminar “${record.name}”? Esta acción no se puede deshacer.`)) return;
    const wasActive = id === activeProjectId;
    projects = projects.filter((project) => project.id !== id);
    if (wasActive) {
      const next = projects[0];
      activeProjectId = '';
      await activateProject(next.id);
    } else {
      persist();
      renderProjectList();
    }
    notify('Proyecto eliminado');
  }
  function renameProject(id) {
    const record = projects.find((project) => project.id === id);
    if (!record) return;
    const name = prompt('Nuevo nombre del proyecto', record.name);
    if (!name || !name.trim()) return;
    record.name = name.trim();
    if (id === activeProjectId) {
      projectName = record.name;
      $('#projectName').textContent = projectName;
      $('#settingsProjectName').textContent = projectName;
      $('.info-card strong').textContent = projectName;
    }
    persist();
    renderProjectList();
    notify('Proyecto renombrado');
  }
  $('#renameBtn').addEventListener('click', () => renameProject(activeProjectId));
  $('#renameActiveProjectBtn').addEventListener('click', () => renameProject(activeProjectId));

  $('#importProjectBtn').addEventListener('click', () => $('#projectFileInput').click());
  $('#projectFileInput').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.frames) || !data.frames.length || !data.frames.every((frame) => typeof frame === 'string' && frame.startsWith('data:image/'))) {
        throw new Error('El JSON no contiene fotogramas compatibles.');
      }
      persist();
      const imported = {
        id: createId(), name: `${data.name || file.name.replace(/\.json$/i, '')} (importado)`,
        fps: Number(data.fps) || 12, current: Math.min(Number(data.current) || 0, data.frames.length - 1),
        brush: { ...defaultBrushSettings(), ...(data.brush || {}) },
        frames: data.frames, clips: Array.isArray(data.clips) ? data.clips : undefined,
        activeClipId: data.activeClipId, activeSublayerId: data.activeSublayerId,
        stretchFrameEnabled: true, fillTolerance: data.fillTolerance, updatedAt: Date.now(),
      };
      if (Array.isArray(data.resourceGroups)) mergeImportedResources(data.resourceGroups);
      projects.push(imported);
      await activateProject(imported.id);
      renderProjectList();
      notify('Proyecto importado');
    } catch (error) {
      console.error(error);
      notify('No se pudo importar. Elige un JSON exportado desde Cinnamon-animation2D.');
    }
  });

  function setZoom(value) {
    zoom = Math.max(0.2, Math.min(8, value));
    applyCameraView();
    showGestureHud(`VISTA · ${Math.round(zoom * 100)}% · ${rotationLabel()}`, 1200);
  }
  function resetCameraView() {
    zoom = 1;
    cameraRotation = 0;
    panX = 0;
    panY = 0;
    applyCameraView();
    showGestureHud('VISTA RESTABLECIDA · 100% · 0°', 1000);
  }
  $('#zoomIn').addEventListener('click', () => setZoom(zoom * 1.2));
  $('#zoomOut').addEventListener('click', () => setZoom(zoom / 1.2));
  $('#fitCanvas').addEventListener('click', resetCameraView);
  $('#toggleTimelineBtn').addEventListener('click', () => {
    const hidden = document.body.classList.toggle('timeline-hidden');
    $('#toggleTimelineBtn').setAttribute('aria-pressed', String(hidden));
    $('#toggleTimelineBtn').title = hidden ? 'Mostrar la línea de tiempo' : 'Ocultar la línea de tiempo';
    $('#toggleTimelineBtn').textContent = hidden ? '▥' : '▤';
    requestAnimationFrame(() => {
      applyCameraView();
      if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
      else drawMain();
    });
  });

  $('#helpBtn').addEventListener('click', () => { $('#helpModal').hidden = false; });
  $('#closeHelp').addEventListener('click', () => { $('#helpModal').hidden = true; });
  $('#helpModal').addEventListener('click', (event) => {
    if (event.target.id === 'helpModal') event.currentTarget.hidden = true;
  });
  function applyHistory(from, to) {
    if (!from.length) return;
    if (isPlaying) stopPlayback();
    const state = from[from.length - 1];
    const clip = activeClip();
    const layer = isEditableClip(clip) ? activeSublayer(clip) : null;
    if (state.clipId !== (clip?.id || '') || state.sublayerId !== (layer?.id || '')) {
      undoStack = [];
      redoStack = [];
      return notify('El historial se reinició al cambiar de clip o capa');
    }
    to.push(captureHistoryState(true));
    from.pop();
    frames = state.frames;
    current = Math.max(0, Math.min(Number(state.current) || 0, frames.length - 1));
    invalidateFrameCache(frames[current]);
    const savedCursorSeconds = Number(state.framePlaybackSeconds);
    framePlaybackCursor = Number.isFinite(savedCursorSeconds) ? savedCursorSeconds * fps
      : Number.isFinite(Number(state.framePlaybackCursor)) ? Number(state.framePlaybackCursor) : current;
    const savedGlobalSeconds = Number(state.globalPlaybackSeconds);
    globalPlaybackFrame = Number.isFinite(savedGlobalSeconds) ? savedGlobalSeconds * fps
      : Number.isFinite(Number(state.globalPlaybackFrame)) ? Number(state.globalPlaybackFrame) : globalPlaybackFrame;
    selectedStretchFrames = new Set(state.selectedStretchFrames || [current]);
    lastFrameAnchor = current;
    if (layer) {
      if (state.animationMode) layer.animationMode = state.animationMode;
      if (Array.isArray(state.texts)) layer.texts = state.texts.map((entry) => ({ ...entry }));
      if (Array.isArray(state.frameBases)) {
        frameTextBases = state.frameBases.map((base) => (base ? base : null));
      }
      if (Array.isArray(state.bones) && isEditableClip(clip)) clip.bones = state.bones.map((bone) => ({ ...bone }));
      if ('rig' in state && isEditableClip(clip)) {
        if (state.rig) clip.rig = cloneRig(state.rig);
        else delete clip.rig;
      }
      if ('bind' in state) {
        if (state.bind) layer.bind = { ...state.bind };
        else delete layer.bind;
      }
      if (activeBoneId && !(clip.bones || []).some((bone) => bone.id === activeBoneId)) activeBoneId = '';
      if (activeRigPointId && !(clip.rig?.points || []).some((point) => point.id === activeRigPointId)) activeRigPointId = '';
      if (activeRigLayerId && !(clip.rig?.layers || []).some((binding) => binding.layerId === activeRigLayerId)) activeRigLayerId = '';
      setSublayerFrames(clip, layer, serializeFrames());
      if (Array.isArray(state.frameDurationSeconds)) setSublayerDurationsFromSeconds(clip, layer, state.frameDurationSeconds, fps);
      else if (Array.isArray(state.frameDurations)) setSublayerDurations(clip, layer, state.frameDurations);
      layer.keyframes = (state.keyframes || []).map((keyframe) => ({ ...keyframe }));
      const savedClipDurationSeconds = Number(state.clipDurationSeconds);
      const savedClipDuration = Number.isFinite(savedClipDurationSeconds) && savedClipDurationSeconds > 0
        ? savedClipDurationSeconds * fps : Number(state.clipDuration) || 1;
      clip.duration = Math.max(savedClipDuration, clipTimelineDuration(clip));
      syncClipTimeSeconds(clip);
    } else if (clip?.type === 'motion') {
      clip.keyframes = (state.motionKeyframes || []).map((keyframe) => {
        const time = Number(keyframe.time);
        return Number.isFinite(time) ? { ...keyframe, frame: time * fps } : { ...keyframe };
      });
      clip.targets = (state.motionTargets || []).map((target) => ({ ...target }));
      const savedClipDurationSeconds = Number(state.clipDurationSeconds);
      if (Number.isFinite(savedClipDurationSeconds) && savedClipDurationSeconds > 0) {
        clip.duration = savedClipDurationSeconds * fps;
        clip.durationSeconds = savedClipDurationSeconds;
      }
      motionTransformDraft = null;
    }
    keyframeDraft = null;
    keyframeDraftKey = '';
    if (clip?.type === 'motion' && !$('#motionEditorModal').hidden) renderMotionEditor(clip);
    if (timelineMode === 'clips') renderComposition(globalPlaybackFrame);
    else drawMain();
    syncFrameData();
    renderClips();
    persist();
    emitRigChange();
  }
  $('#undoBtn').addEventListener('click', () => applyHistory(undoStack, redoStack));
  $('#redoBtn').addEventListener('click', () => applyHistory(redoStack, undoStack));

  function defaultResourceGroups() {
    return [
      { id: 'grp-bocas', name: 'Bocas', items: [] },
      { id: 'grp-ojos', name: 'Ojos', items: [] },
      { id: 'grp-general', name: 'General', items: [] },
    ];
  }
  function cloneResourceGroups(groups = []) {
    return (Array.isArray(groups) ? groups : []).map((group) => ({
      id: group.id,
      name: group.name,
      items: (Array.isArray(group.items) ? group.items : []).map((item) => ({ ...item })),
    }));
  }
  function normalizeResourceGroups(input) {
    if (!Array.isArray(input) || !input.length) return defaultResourceGroups();
    const cleaned = input
      .filter((group) => group && typeof group.name === 'string' && group.name.trim())
      .map((group) => ({
        id: typeof group.id === 'string' && group.id ? group.id : createId(),
        name: group.name.trim().slice(0, 32),
        items: (Array.isArray(group.items) ? group.items : [])
          .filter((item) => item && typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image/'))
          .map((item) => ({
            id: typeof item.id === 'string' && item.id ? item.id : createId(),
            name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 40) : 'Símbolo',
            dataUrl: item.dataUrl,
            createdAt: Number(item.createdAt) || Date.now(),
          })),
      }));
    return cleaned.length ? cleaned : defaultResourceGroups();
  }
  function mergeImportedResources(importedGroups) {
    const normalized = normalizeResourceGroups(importedGroups);
    normalized.forEach((group) => {
      let target = resourceGroups.find((g) => g.name.toLowerCase() === group.name.toLowerCase());
      if (!target) {
        target = { id: createId(), name: group.name, items: [] };
        resourceGroups.push(target);
      }
      const existingData = new Set(target.items.map((item) => item.dataUrl));
      group.items.forEach((item) => {
        if (!existingData.has(item.dataUrl)) target.items.push({ ...item, id: createId() });
      });
    });
  }
  function canvasHasInk(canvas) {
    if (!canvas) return false;
    const pixels = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 0) return true;
    }
    return false;
  }
  function renderResourcesModal() {
    const select = $('#resourceGroupSelect');
    const tabs = $('#resourceGroupTabs');
    const grid = $('#resourcesGrid');
    if (!select || !tabs || !grid) return;
    if (!resourceGroups.length) resourceGroups = defaultResourceGroups();
    if (activeResourceGroupId !== 'all' && !resourceGroups.some((g) => g.id === activeResourceGroupId)) {
      activeResourceGroupId = 'all';
    }
    const previousSelection = select.value;
    select.replaceChildren();
    resourceGroups.forEach((group) => {
      const opt = document.createElement('option');
      opt.value = group.id;
      opt.textContent = group.name;
      select.appendChild(opt);
    });
    if (previousSelection && resourceGroups.some((g) => g.id === previousSelection)) {
      select.value = previousSelection;
    } else if (activeResourceGroupId !== 'all') {
      select.value = activeResourceGroupId;
    }

    tabs.replaceChildren();
    const totalCount = resourceGroups.reduce((sum, g) => sum + g.items.length, 0);
    const allChip = document.createElement('button');
    allChip.type = 'button';
    allChip.className = `resource-group-chip${activeResourceGroupId === 'all' ? ' active' : ''}`;
    allChip.dataset.groupTab = 'all';
    allChip.innerHTML = `<span>Todos</span><small>${totalCount}</small>`;
    tabs.appendChild(allChip);

    resourceGroups.forEach((group) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `resource-group-chip${activeResourceGroupId === group.id ? ' active' : ''}`;
      chip.dataset.groupTab = group.id;
      const label = document.createElement('span');
      label.textContent = group.name;
      const count = document.createElement('small');
      count.textContent = String(group.items.length);
      chip.append(label, count);
      if (resourceGroups.length > 1) {
        const delBtn = document.createElement('span');
        delBtn.className = 'resource-group-delete';
        delBtn.dataset.deleteGroup = group.id;
        delBtn.title = `Eliminar grupo ${group.name}`;
        delBtn.textContent = '×';
        chip.appendChild(delBtn);
      }
      tabs.appendChild(chip);
    });

    grid.replaceChildren();
    const entries = activeResourceGroupId === 'all'
      ? resourceGroups.flatMap((g) => g.items.map((item) => ({ group: g, item })))
      : (resourceGroups.find((g) => g.id === activeResourceGroupId)?.items || [])
        .map((item) => ({ group: resourceGroups.find((g) => g.id === activeResourceGroupId), item }));

    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'resources-empty';
      empty.textContent = 'Este grupo aún no tiene símbolos. Dibuja algo en una capa (ej. una boca o un ojo) y pulsa "Guardar capa".';
      grid.appendChild(empty);
      return;
    }
    entries.forEach(({ group, item }) => {
      const card = document.createElement('article');
      card.className = 'resource-card';
      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'resource-thumb-btn';
      thumbBtn.dataset.insertResource = item.id;
      thumbBtn.dataset.resourceGroup = group.id;
      thumbBtn.title = `Insertar "${item.name}" en el fotograma actual`;
      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = item.name;
      thumbBtn.appendChild(img);

      const foot = document.createElement('div');
      foot.className = 'resource-card-foot';
      const meta = document.createElement('div');
      meta.className = 'resource-card-meta';
      const title = document.createElement('strong');
      title.textContent = item.name;
      const sub = document.createElement('small');
      sub.textContent = group.name;
      meta.append(title, sub);
      const actions = document.createElement('div');
      actions.className = 'resource-card-actions';
      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.dataset.renameResource = item.id;
      renameBtn.dataset.resourceGroup = group.id;
      renameBtn.title = 'Renombrar símbolo';
      renameBtn.textContent = '✎';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-resource';
      delBtn.dataset.deleteResource = item.id;
      delBtn.dataset.resourceGroup = group.id;
      delBtn.title = 'Eliminar símbolo';
      delBtn.textContent = '×';
      actions.append(renameBtn, delBtn);
      foot.append(meta, actions);
      card.append(thumbBtn, foot);
      grid.appendChild(card);
    });
  }
  function openResourcesModal() {
    if (isPlaying) stopPlayback();
    renderResourcesModal();
    $('#resourcesModal').hidden = false;
  }
  async function insertResourceIntoCurrentFrame(groupId, itemId) {
    const group = resourceGroups.find((g) => g.id === groupId);
    const item = group?.items.find((entry) => entry.id === itemId);
    if (!item) return;
    if (!isEditableClip(activeClip())) {
      const firstAnim = clips.find((c) => isEditableClip(c));
      if (!firstAnim) return notify('Abre un clip de animación para insertar un recurso');
      await selectClip(firstAnim.id);
    } else if (timelineMode === 'clips') {
      await selectClip(activeClip().id);
    }
    const image = await waitForImage(item.dataUrl);
    if (!image) return notify('No se pudo cargar el símbolo');
    pushHistory();
    const frame = ensureFrameWritable(current);
    const frameCtx = frame.getContext('2d');
    if ($('#resourceReplaceToggle')?.checked) frameCtx.clearRect(0, 0, W, H);
    frameCtx.drawImage(image, 0, 0, W, H);
    invalidateFrameCache(frame);
    drawMain();
    syncFrameData();
    persist();
    if ($('#resourceCloseToggle')?.checked) $('#resourcesModal').hidden = true;
    notify(`Símbolo "${item.name}" insertado`);
  }
  $('#resourcesTool').addEventListener('click', openResourcesModal);
  $('#closeResources').addEventListener('click', () => { $('#resourcesModal').hidden = true; });
  $('#resourcesModal').addEventListener('click', (event) => {
    if (event.target.id === 'resourcesModal') event.currentTarget.hidden = true;
  });
  $('#toggleNewResourceGroupBtn').addEventListener('click', () => {
    const row = $('#newResourceGroupRow');
    row.hidden = !row.hidden;
    if (!row.hidden) {
      $('#newResourceGroupInput').value = '';
      $('#newResourceGroupInput').focus();
    }
  });
  $('#cancelNewResourceGroupBtn').addEventListener('click', () => {
    $('#newResourceGroupRow').hidden = true;
  });
  $('#createResourceGroupBtn').addEventListener('click', () => {
    const name = $('#newResourceGroupInput').value.trim();
    if (!name) return notify('Escribe un nombre para el grupo');
    const group = { id: createId(), name: name.slice(0, 32), items: [] };
    resourceGroups.push(group);
    activeResourceGroupId = group.id;
    $('#newResourceGroupRow').hidden = true;
    renderResourcesModal();
    $('#resourceGroupSelect').value = group.id;
    persist();
    notify(`Grupo "${group.name}" creado`);
  });
  $('#saveCurrentAsResourceBtn').addEventListener('click', () => {
    let sourceCanvas = frames[current];
    if (!isEditableClip(activeClip()) || !sourceCanvas) {
      return notify('Selecciona una capa de animación o referencia con un dibujo');
    }
    if (!canvasHasInk(sourceCanvas)) {
      return notify('Dibuja algo en la capa actual antes de guardar un recurso');
    }
    const groupId = $('#resourceGroupSelect').value || resourceGroups[0]?.id;
    let group = resourceGroups.find((g) => g.id === groupId);
    if (!group) {
      group = defaultResourceGroups()[0];
      resourceGroups.push(group);
    }
    const rawName = $('#resourceNameInput').value.trim();
    const symbolName = rawName || `${group.name} ${group.items.length + 1}`;
    const dataUrl = frameData(sourceCanvas);
    group.items.unshift({ id: createId(), name: symbolName.slice(0, 40), dataUrl, createdAt: Date.now() });
    $('#resourceNameInput').value = '';
    activeResourceGroupId = group.id;
    renderResourcesModal();
    persist();
    notify(`Símbolo "${symbolName}" guardado en ${group.name}`);
  });
  $('#resourceGroupTabs').addEventListener('click', (event) => {
    const delGroup = event.target.closest('[data-delete-group]');
    if (delGroup) {
      event.stopPropagation();
      if (resourceGroups.length <= 1) return notify('Debe quedar al menos un grupo');
      const id = delGroup.dataset.deleteGroup;
      const target = resourceGroups.find((g) => g.id === id);
      if (!target) return;
      if (target.items.length && !confirm(`¿Eliminar el grupo "${target.name}" y sus ${target.items.length} símbolos?`)) return;
      resourceGroups = resourceGroups.filter((g) => g.id !== id);
      if (activeResourceGroupId === id) activeResourceGroupId = 'all';
      renderResourcesModal();
      persist();
      notify(`Grupo "${target.name}" eliminado`);
      return;
    }
    const tab = event.target.closest('[data-group-tab]');
    if (!tab) return;
    activeResourceGroupId = tab.dataset.groupTab;
    renderResourcesModal();
  });
  $('#resourcesGrid').addEventListener('click', (event) => {
    const insertBtn = event.target.closest('[data-insert-resource]');
    if (insertBtn) {
      insertResourceIntoCurrentFrame(insertBtn.dataset.resourceGroup, insertBtn.dataset.insertResource);
      return;
    }
    const renameBtn = event.target.closest('[data-rename-resource]');
    if (renameBtn) {
      const group = resourceGroups.find((g) => g.id === renameBtn.dataset.resourceGroup);
      const item = group?.items.find((entry) => entry.id === renameBtn.dataset.renameResource);
      if (!item) return;
      const nextName = prompt('Nuevo nombre del símbolo', item.name);
      if (!nextName || !nextName.trim()) return;
      item.name = nextName.trim().slice(0, 40);
      renderResourcesModal();
      persist();
      return;
    }
    const delBtn = event.target.closest('[data-delete-resource]');
    if (delBtn) {
      const group = resourceGroups.find((g) => g.id === delBtn.dataset.resourceGroup);
      if (!group) return;
      group.items = group.items.filter((entry) => entry.id !== delBtn.dataset.deleteResource);
      renderResourcesModal();
      persist();
      notify('Símbolo eliminado');
    }
  });

  function notify(message) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 2100);
  }
  document.addEventListener('keydown', (event) => {
    if (event.target.matches('input, textarea') && event.key !== 'Escape') return;
    if (event.key === 'Escape') {
      $('#helpModal').hidden = true;
      $('#sublayersModal').hidden = true;
      $('#projectsModal').hidden = true;
      $('#projectSettingsModal').hidden = true;
      $('#brushSettingsModal').hidden = true;
      $('#fillSettingsModal').hidden = true;
      $('#clipsModal').hidden = true;
      $('#clipTypeMenu').hidden = true;
      closeClipSettings();
      $('#motionEditorModal').hidden = true;
      $('#stretchFrameModal').hidden = true;
      $('#resourcesModal').hidden = true;
      if (!$('#imagePlacementModal').hidden) closeImagePlacement(false);
      $('#shapeMenu').hidden = true;
      closeExportMenu();
      if (bonesMode) setWorkMode('normal');
      setFrameActionsMenu(false);
      if (activeStretchBarFrame !== null) {
        activeStretchBarFrame = null;
        syncFrameData();
      }
      if (!$('#colorModal').hidden) closeColorPicker();
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      applyHistory(event.shiftKey ? redoStack : undoStack, event.shiftKey ? undoStack : redoStack);
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      $('#addFrameBtn').click();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      openProjects();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      const command = event.key.toLowerCase();
      if (timelineMode === 'frames' && ['c', 'x', 'v', 'd', 'a'].includes(command)) {
        event.preventDefault();
        if (command === 'c') copySelectedFrames();
        else if (command === 'x') cutSelectedFrames();
        else if (command === 'v') pasteFrames();
        else if (command === 'd') duplicateSelectedFrames();
        else selectAllFrames();
        return;
      }
    }
    if (timelineMode === 'frames' && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      deleteSelectedFrames();
      return;
    }
    if (event.key === 'Escape' && selectedStretchFrames.size > 1) clearFrameSelection();
    if (event.code === 'Space') {
      event.preventDefault();
      if (!spaceDown) {
        spaceDown = true;
        togglePlayback();
      }
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'b') setTool('brush');
    if (key === 'e') setTool('eraser');
    if (key === 's') setTool('smudge');
    if (key === 'i') $('#imageInput').click();
    if (key === 'l') { setShapeType('line'); setTool('shape'); }
    if (key === 'r') { setShapeType('rectangle'); setTool('shape'); }
    if (key === 'o') { setShapeType('ellipse'); setTool('shape'); }
    if (key === 'm') setTool('moveFrame');
    if (key === 't') setTool('text');
    if (key === 'v') setNavigationMode(!navigationMode);
    if (key === 'g') toggleRulerGuide();
  });
  document.addEventListener('keyup', (event) => {
    if (event.code === 'Space') spaceDown = false;
  });

  function normalizeClipData(inputClips, fallbackFrames = [], fallbackCurrent = 0, savedFps = fps) {
    const dataFps = normalizeFps(savedFps);
    const dataFrameLimit = timelineFrameLimit(dataFps);
    const types = new Set(['animation', 'motion', 'video', 'camera', 'background', 'reference', 'audio']);
    const validFrames = (value) => Array.isArray(value)
      ? value.filter((frame) => (typeof frame === 'string' && frame.startsWith('data:image/'))
        || (frame && typeof frame === 'object' && typeof frame.image === 'string' && frame.image.startsWith('data:image/')))
        .slice(0, MAX_DRAWING_FRAMES) : [];
    const normalizedTexts = (texts, frameCount) => (Array.isArray(texts) ? texts : [])
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const frame = Number(entry.frame);
        if (!Number.isInteger(frame) || frame < 0 || frame >= frameCount) return null;
        return {
          id: typeof entry.id === 'string' && entry.id ? entry.id : createId(),
          frame,
          text: String(entry.text ?? '').slice(0, 2000),
          x: Number(entry.x) || 0,
          y: Number(entry.y) || 0,
          size: Math.min(400, Math.max(8, Number(entry.size) || 32)),
          color: /^#[0-9a-f]{6}$/i.test(entry.color || '') ? entry.color : '#1b1c22',
          font: typeof entry.font === 'string' && entry.font ? entry.font.slice(0, 80) : 'sans-serif',
          bold: !!entry.bold,
          italic: !!entry.italic,
        };
      })
      .filter(Boolean);
    const normalizedDurations = (saved, count) => normalizeFrameDurations(saved, count, dataFrameLimit);
    const normalizedDurationSeconds = (saved, frameDurations, sourceFps) => Array.from({ length: frameDurations.length }, (_, index) => {
      const value = Number(saved?.[index]);
      return Number.isFinite(value) && value > 0 ? value : frameDurations[index] / Math.max(1, sourceFps);
    });
    const KEYFRAME_EASES = ['linear', 'easeIn', 'easeOut', 'easeInOut'];
    const normalizedKeyframes = (saved, maxFrame, stableSeconds = false, maxSeconds = Infinity, allowFractional = false) => (Array.isArray(saved) ? saved : [])
      .filter((keyframe) => keyframe && (Number.isFinite(Number(keyframe.frame))
        || (stableSeconds && Number.isFinite(Number(keyframe.time)))))
      .map((keyframe) => {
        const ease = KEYFRAME_EASES.includes(keyframe.ease) ? { ease: keyframe.ease } : {};
        if (stableSeconds) {
          const legacyTime = Math.max(0, Number(keyframe.frame) || 0) / dataFps;
          const time = Math.max(0, Math.min(maxSeconds,
            Number.isFinite(Number(keyframe.time)) ? Number(keyframe.time) : legacyTime));
          return { frame: Math.max(0, Math.min(maxFrame, time * dataFps)), time, ...normalizedTransform(keyframe), ...ease };
        }
        const rawFrame = Math.max(0, Number(keyframe.frame) || 0);
        return {
          // El Modo Libre guarda posiciones fraccionarias (p. ej. 1.25f);
          // el tradicional mantiene el índice entero de fotograma.
          frame: Math.max(0, Math.min(maxFrame, allowFractional ? rawFrame : Math.floor(rawFrame))),
          ...normalizedTransform(keyframe),
          ...ease,
        };
      })
      .sort((a, b) => a.frame - b.frame);
    const blankData = frameData(blankFrame());
    const safeFallbackFrames = validFrames(fallbackFrames);
    if (!Array.isArray(inputClips)) inputClips = [];
    let cursor = 0;
    const validClips = inputClips.filter((clip) => clip && types.has(clip.type));
    const normalized = validClips.map((clip, index) => {
      const id = typeof clip.id === 'string' ? clip.id : createId();
      const savedStart = Number(clip.start);
      const isMotion = clip.type === 'motion';
      const rawLayerData = isEditableClip(clip) && Array.isArray(clip.sublayers) ? clip.sublayers.filter(Boolean) : [];
      const rawBaseLayer = rawLayerData.find((layer) => layer.id === clip.baseSublayerId) || rawLayerData[0] || null;
      const baseSublayerId = typeof rawBaseLayer?.id === 'string' ? rawBaseLayer.id : createId();
      const legacyFrames = validFrames(clip.frames);
      const baseFrames = isEditableClip(clip)
        ? (legacyFrames.length ? legacyFrames : validFrames(rawBaseLayer?.frames).length ? validFrames(rawBaseLayer.frames)
          : clip.type === 'animation' && safeFallbackFrames.length ? [...safeFallbackFrames] : [blankData])
        : [];
      const savedBaseDurations = Array.isArray(clip.frameDurations) && clip.frameDurations.length
        ? clip.frameDurations : rawBaseLayer?.frameDurations;
      const baseDurations = normalizedDurations(savedBaseDurations, baseFrames.length);
      const savedBaseDurationSeconds = Array.isArray(clip.frameDurationSeconds) && clip.frameDurationSeconds.length
        ? clip.frameDurationSeconds : rawBaseLayer?.frameDurationSeconds;
      const baseDurationSeconds = normalizedDurationSeconds(savedBaseDurationSeconds, baseDurations, dataFps);
      const sublayers = [];
      const seenLayerIds = new Set();
      const sourceLayers = rawLayerData.length ? rawLayerData : [{ id: baseSublayerId, name: 'Capa 1', visible: true, opacity: 1, current: clip.current }];
      sourceLayers.forEach((rawLayer, layerIndex) => {
        const isBase = rawLayer === rawBaseLayer || (!rawBaseLayer && layerIndex === 0);
        let layerId = isBase ? baseSublayerId : (typeof rawLayer.id === 'string' ? rawLayer.id : createId());
        if (seenLayerIds.has(layerId)) layerId = createId();
        seenLayerIds.add(layerId);
        const savedLayerFrames = validFrames(rawLayer.frames);
        const layerFrames = isBase ? baseFrames : (savedLayerFrames.length ? savedLayerFrames : [blankData]);
        const layerDurations = isBase ? baseDurations : normalizedDurations(rawLayer.frameDurations, layerFrames.length);
        const layerDurationSeconds = isBase ? baseDurationSeconds
          : normalizedDurationSeconds(rawLayer.frameDurationSeconds, layerDurations, dataFps);
        const layerIsFree = rawLayer.animationMode === 'free';
        const normalizedLayer = {
          id: layerId,
          type: clip.type,
          name: typeof rawLayer.name === 'string' && rawLayer.name.trim() ? rawLayer.name.trim() : `Capa ${layerIndex + 1}`,
          current: Math.max(0, Math.min(Number(rawLayer.current) || 0, Math.max(0, layerFrames.length - 1))),
          visible: rawLayer.visible !== false,
          locked: rawLayer.locked === true,
          alphaLock: rawLayer.alphaLock === true,
          opacity: Number.isFinite(Number(rawLayer.opacity)) ? Math.max(0, Math.min(1, Number(rawLayer.opacity))) : 1,
          // Las claves del Modo Libre viven en el eje de tiempo del clip
          // (fraccionarias), no atadas al número de fotogramas de la capa.
          keyframes: normalizedKeyframes(rawLayer.keyframes,
            layerIsFree ? dataFrameLimit - 1 : Math.max(0, layerFrames.length - 1),
            false, Infinity, layerIsFree),
          texts: normalizedTexts(rawLayer.texts, Math.max(1, layerFrames.length)),
        };
        if (rawLayer.kind === 'text') normalizedLayer.kind = 'text';
        if (layerIsFree) normalizedLayer.animationMode = 'free';
        if (rawLayer.bind && typeof rawLayer.bind.boneId === 'string' && rawLayer.bind.boneId) {
          normalizedLayer.bind = { boneId: rawLayer.bind.boneId };
        }
        normalizedLayer.frameDurations = layerDurations;
        if (!isBase) {
          normalizedLayer.frames = layerFrames;
          normalizedLayer.frameDurationSeconds = layerDurationSeconds;
        }
        sublayers.push(normalizedLayer);
      });
      const finalBaseLayer = sublayers.find((layer) => layer.id === baseSublayerId) || sublayers[0];
      const finalBaseId = finalBaseLayer.id;
      const frameDuration = Math.max(baseDurations.reduce((sum, value) => sum + value, 0),
        ...sublayers.map((layer) => layer.frameDurations.reduce((sum, value) => sum + value, 0)), 1);
      const frameDurationSeconds = Math.max(baseDurationSeconds.reduce((sum, value) => sum + value, 0),
        ...sublayers.map((layer) => (layer.id === baseSublayerId ? baseDurationSeconds : layer.frameDurationSeconds)
          .reduce((sum, value) => sum + value, 0)), 1 / dataFps);
      const rawDefaultDuration = isEditableClip(clip) ? frameDuration : clip.type === 'video' || isMotion ? 24
        : clip.type === 'camera' ? 48 : 1;
      const savedDurationSeconds = Number(clip.durationSeconds);
      const hasSavedDurationSeconds = Number.isFinite(savedDurationSeconds) && savedDurationSeconds > 0;
      const sourceDuration = Number(clip.sourceDuration);
      const requestedDuration = hasSavedDurationSeconds ? savedDurationSeconds * dataFps
        : clip.type === 'audio' && Number.isFinite(sourceDuration) && sourceDuration > 0 ? sourceDuration * dataFps
          : Number(clip.duration) || rawDefaultDuration;
      const subframeDuration = isEditableClip(clip) || isMotion || ['audio', 'video'].includes(clip.type);
      const duration = subframeDuration
        ? Math.max(0.001, Math.min(dataFrameLimit, requestedDuration))
        : Math.max(1, Math.min(dataFrameLimit, Math.round(requestedDuration)));
      const clipDuration = isEditableClip(clip) ? Math.min(dataFrameLimit, Math.max(frameDuration, duration)) : duration;
      const savedStartSeconds = Number(clip.startSeconds);
      const hasSavedStartSeconds = Number.isFinite(savedStartSeconds) && savedStartSeconds >= 0;
      const requestedStart = hasSavedStartSeconds
        ? Math.max(0, Math.min(dataFrameLimit - 1, savedStartSeconds * dataFps))
        : Number.isFinite(savedStart) ? Math.max(0, Math.min(dataFrameLimit - 1, savedStart))
          : ['animation', 'motion', 'video', 'camera', 'audio'].includes(clip.type) ? cursor : 0;
      const start = Math.min(requestedStart, Math.max(0, dataFrameLimit - clipDuration));
      const startSeconds = start / dataFps;
      const durationSeconds = clipDuration / dataFps;
      if (['animation', 'motion', 'video', 'camera', 'audio'].includes(clip.type)) cursor = Math.max(cursor, start + clipDuration);
      const motionCount = validClips.slice(0, index).filter((item) => item.type === 'motion').length;
      const defaultMotionName = `Movimiento De keyframes${motionCount ? ` ${motionCount + 1}` : ''}`;
      const normalizedClip = {
        id,
        name: typeof clip.name === 'string' && clip.name.trim() ? clip.name.trim()
          : isMotion ? defaultMotionName : `${clipTypeName(clip.type)} ${index + 1}`,
        type: clip.type,
        start,
        startSeconds,
        layer: Math.max(0, Math.min(32, Number.isFinite(Number(clip.layer)) ? Number(clip.layer) : clip.type === 'background' ? 0 : index + 1)),
        duration: clipDuration,
        durationSeconds,
      };
      if (clip.type === 'camera') normalizedClip.camera = normalizedCamera(clip.camera);
      if (isEditableClip(clip)) {
        normalizedClip.frames = baseFrames;
        normalizedClip.frameDurations = baseDurations;
        normalizedClip.frameDurationSeconds = baseDurationSeconds;
        normalizedClip.current = Math.max(0, Math.min(Number(clip.current) || Number(finalBaseLayer.current) || 0, baseFrames.length - 1));
        normalizedClip.baseSublayerId = finalBaseId;
        normalizedClip.activeSublayerId = sublayers.some((layer) => layer.id === clip.activeSublayerId) ? clip.activeSublayerId : finalBaseId;
        normalizedClip.sublayers = sublayers;
        // Esqueleto (beta): cadena de huesos con jerarquía.
        const savedBones = Array.isArray(clip.bones) ? clip.bones.filter((bone) => bone && typeof bone === 'object') : [];
        const boneIds = new Set(savedBones.map((bone) => (typeof bone.id === 'string' && bone.id ? bone.id : '')).filter(Boolean));
        normalizedClip.bones = savedBones.slice(0, 64).map((bone, boneIndex) => ({
          id: typeof bone.id === 'string' && bone.id ? bone.id : createId(),
          name: typeof bone.name === 'string' && bone.name.trim() ? bone.name.trim().slice(0, 40) : `Hueso ${boneIndex + 1}`,
          parent: typeof bone.parent === 'string' && boneIds.has(bone.parent) ? bone.parent : '',
          x: Math.max(-2000, Math.min(4000, Number(bone.x) || 0)),
          y: Math.max(-2000, Math.min(4000, Number(bone.y) || 0)),
          ox: Math.max(-4000, Math.min(4000, Number(bone.ox) || 0)),
          oy: Math.max(-4000, Math.min(4000, Number(bone.oy) || 0)),
          angle: Math.max(-360, Math.min(360, Number(bone.angle) || 0)),
          length: Math.max(10, Math.min(600, Number(bone.length) || 110)),
        }));
        // Extensión aditiva: los proyectos version 1 y la clave de storage no
        // cambian. Los binds legacy se adaptan al grafo sin eliminar los datos
        // que todavía necesitan las versiones anteriores de Cinnamon.
        if (clip.rig || normalizedClip.bones.length || sublayers.some((layer) => layer.bind?.boneId)) {
          normalizedClip.rig = normalizeRig(clip.rig, normalizedClip.bones, sublayers);
        }
        if (clip.type === 'reference') normalizedClip.opacity = Math.max(0.05, Math.min(1, Number(clip.opacity) || 0.26));
      }
      if (isMotion) {
        normalizedClip.startSeconds = startSeconds;
        normalizedClip.durationSeconds = durationSeconds;
        normalizedClip.keyframes = normalizedKeyframes(clip.keyframes, dataFrameLimit - 1, true, Math.max(0, durationSeconds - 0.000001));
        normalizedClip.targets = Array.isArray(clip.targets) ? clip.targets
          .filter((target) => target && typeof target.clipId === 'string' && typeof target.sublayerId === 'string')
          .map((target) => ({ clipId: target.clipId, sublayerId: target.sublayerId })) : [];
      }
      if (typeof clip.mediaData === 'string') {
        const validImage = ['background', 'reference'].includes(clip.type) && clip.mediaData.startsWith('data:image/');
        const validAudio = clip.type === 'audio' && clip.mediaData.startsWith('data:audio/');
        const validVideo = clip.type === 'video' && clip.mediaData.startsWith('data:video/');
        if (validImage || validAudio || validVideo) normalizedClip.mediaData = clip.mediaData;
      }
      if (Number.isFinite(Number(clip.sourceDuration)) && Number(clip.sourceDuration) > 0) normalizedClip.sourceDuration = Number(clip.sourceDuration);
      return normalizedClip;
    });
    if (!normalized.some((clip) => clip.type === 'animation')) {
      const rootId = createId();
      const seedFrames = safeFallbackFrames.length ? [...safeFallbackFrames] : [blankData];
      normalized.unshift({
        id: createId(), name: 'Animación 1', type: 'animation', frames: seedFrames, frameDurations: seedFrames.map(() => 1),
        frameDurationSeconds: seedFrames.map(() => 1 / dataFps),
        current: Math.max(0, Math.min(Number(fallbackCurrent) || 0, seedFrames.length - 1)),
        duration: Math.max(1, seedFrames.length), start: 0, startSeconds: 0, durationSeconds: seedFrames.length / dataFps,
        layer: 1, baseSublayerId: rootId, activeSublayerId: rootId,
        sublayers: [{ id: rootId, name: 'Capa 1', type: 'animation', current: Number(fallbackCurrent) || 0, visible: true, locked: false, opacity: 1, keyframes: [] }],
      });
    }
    const validTargetIds = new Set(normalized.filter((clip) => clip.type === 'animation')
      .flatMap((clip) => getClipSublayers(clip).map((layer) => `${clip.id}:${layer.id}`)));
    normalized.filter((clip) => clip.type === 'motion').forEach((clip) => {
      clip.targets = clip.targets.filter((target) => validTargetIds.has(`${target.clipId}:${target.sublayerId}`));
    });
    return normalized;
  }
  function normalizeProjectRecord(project) {
    const id = typeof project.id === 'string' ? project.id : createId();
    const projectFps = normalizeFps(project.fps);
    const savedFrames = Array.isArray(project.frames) ? project.frames.slice(0, MAX_DRAWING_FRAMES) : [];
    const clips = normalizeClipData(project.clips, savedFrames, Number(project.current) || 0, projectFps);
    const activeClipId = clips.some((clip) => clip.id === project.activeClipId)
      ? project.activeClipId : clips.find((clip) => clip.type === 'animation')?.id || clips[0].id;
    const active = clips.find((clip) => clip.id === activeClipId);
    return {
      id,
      name: typeof project.name === 'string' && project.name.trim() ? project.name : 'Sin título',
      width: Math.max(64, Math.min(4096, Math.round(Number(project.width) || 1280))),
      height: Math.max(64, Math.min(4096, Math.round(Number(project.height) || 720))),
      fps: projectFps,
      current: Number(project.current) || 0,
      fillTolerance: Number.isFinite(Number(project.fillTolerance)) ? Math.max(0, Math.min(100, Number(project.fillTolerance))) : 18,
      brush: { ...defaultBrushSettings(), ...(project.brush || {}) },
      stretchFrameEnabled: project.stretchFrameEnabled === true,
      frames: savedFrames,
      clips,
      activeClipId,
      activeSublayerId: active?.sublayers?.some((layer) => layer.id === project.activeSublayerId)
        ? project.activeSublayerId : active?.activeSublayerId || active?.baseSublayerId || '',
      updatedAt: Number(project.updatedAt) || Date.now(),
    };
  }
  async function init() {
    const stored = await readProjectLibrary();
    resourceGroups = normalizeResourceGroups(stored?.resourceGroups);
    if (stored && Array.isArray(stored.projects) && stored.projects.length) {
      projects = stored.projects.map(normalizeProjectRecord);
      activeProjectId = projects.some((project) => project.id === stored.activeProjectId)
        ? stored.activeProjectId : projects[0].id;
    } else {
      let legacy;
      try {
        legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
      } catch (error) {
        legacy = null;
      }
      if (legacy && Array.isArray(legacy.frames) && legacy.frames.length) {
        const migrated = normalizeProjectRecord({ ...legacy, id: createId(), updatedAt: Date.now() });
        projects = [migrated];
        activeProjectId = migrated.id;
      } else {
        const demo = newProjectRecord('Pequeño salto', Array.from({ length: 8 }, (_, index) => seedFrame(index)));
        projects = [demo];
        activeProjectId = demo.id;
      }
    }
    const record = activeRecord();
    setProjectCanvasSize(record.width || 1280, record.height || 720);
    projectName = record.name;
    fps = normalizeFps(record.fps);
    fillTolerance = Number.isFinite(Number(record.fillTolerance)) ? Math.max(0, Math.min(100, Number(record.fillTolerance))) : 18;
    stretchFrameEnabled = true;
    applyProjectBrush(record.brush);
    try {
      const savedRecents = JSON.parse(localStorage.getItem('lig-color-recents') || '[]');
      colorRecents = Array.isArray(savedRecents) ? savedRecents.filter((item) => /^#[0-9a-f]{6}$/i.test(item)).slice(0, 10) : [];
      const storedPalette = JSON.parse(localStorage.getItem('cinnamon-color-palette-v1') || '[]');
      savedColorPalette = Array.isArray(storedPalette) ? storedPalette.filter((item) => /^#[0-9a-f]{6}$/i.test(item)).slice(0, 24) : [];
      const storedBeta = JSON.parse(localStorage.getItem('cinnamon-beta-settings-v1') || 'null');
      if (storedBeta && typeof storedBeta === 'object') {
        betaPreferences = {
          onionEnabled: storedBeta.onionEnabled === true,
          onionFrames: Math.max(1, Math.min(3, Number(storedBeta.onionFrames) || 1)),
          onionOpacity: Math.max(5, Math.min(50, Number(storedBeta.onionOpacity) || 18)),
          onionTintEnabled: storedBeta.onionTintEnabled !== false,
          onionPrevColor: /^#[0-9a-f]{6}$/i.test(storedBeta.onionPrevColor) ? storedBeta.onionPrevColor : '#f37c65',
          onionNextColor: /^#[0-9a-f]{6}$/i.test(storedBeta.onionNextColor) ? storedBeta.onionNextColor : '#5c9bea',
          loopPlayback: storedBeta.loopPlayback !== false,
          brushesEnabled: storedBeta.brushesEnabled === true,
          brushStoryboard: storedBeta.brushStoryboard !== false,
          brushGraphite: storedBeta.brushGraphite !== false,
          brushShading: storedBeta.brushShading !== false,
        };
      }
    } catch (error) { colorRecents = []; savedColorPalette = []; }
    renderColorRecents();
    renderSavedColorPalette();
    syncBetaSettings();
    frames = await Promise.all((record.frames || []).map(restoreData));
    if (!frames.length) frames = [blankFrame()];
    current = Math.max(0, Math.min(Number(record.current) || 0, frames.length - 1));
    clips = normalizeClipData(record.clips, record.frames || [], record.current, fps);
    activeClipId = clips.some((clip) => clip.id === record.activeClipId)
      ? record.activeClipId : (clips.find((clip) => clip.type === 'animation') || clips[0]).id;
    const startupClip = activeClip();
    activeSublayerId = startupClip?.activeSublayerId || startupClip?.baseSublayerId || record.activeSublayerId || '';
    if (isEditableClip(startupClip)) {
      const layer = activeSublayer(startupClip);
      const savedFrames = getSublayerFrames(startupClip, layer);
      frames = await restoreFrameList(savedFrames);
      composeLayerTexts(layer);
      if (!frames.length) frames = [blankFrame()];
      current = Math.max(0, Math.min(Number(layer.current ?? startupClip.current) || 0, frames.length - 1));
    }
    const startupLayer = isEditableClip(startupClip) ? activeSublayer(startupClip) : null;
    globalPlaybackFrame = (Number(startupClip?.start) || 0) + (startupClip?.type === 'animation' && startupLayer
      ? sublayerFrameStartTime(startupClip, startupLayer, current) : 0);
    keyframeDraft = null;
    keyframeDraftKey = '';
    $('#projectName').textContent = projectName;
    $('#settingsProjectName').textContent = projectName;
    $('.info-card strong').textContent = projectName;
    setFpsDisplay();
    resetCameraView();
    setTimelineMode('clips');
    syncFrameData();
    renderClips();
    persist();
    openProjects();
    document.body.classList.add('app-ready');
  }

  let resizeSyncRaf = 0;
  function handleViewportResize() {
    cancelAnimationFrame(resizeSyncRaf);
    resizeSyncRaf = requestAnimationFrame(() => {
      syncTimelineScale();
      applyCameraView();
      if (timelineMode === 'clips') {
        renderComposition(globalPlaybackFrame);
        renderClips();
      } else {
        drawMain();
        syncFrameData();
      }
    });
  }
  window.addEventListener('resize', handleViewportResize);
  window.addEventListener('resize', () => setFrameActionsMenu(false));
  window.addEventListener('orientationchange', handleViewportResize);
  if (typeof ResizeObserver === 'function' && $('#stageWrap')) {
    new ResizeObserver(handleViewportResize).observe($('#stageWrap'));
  }

  init();
})();
