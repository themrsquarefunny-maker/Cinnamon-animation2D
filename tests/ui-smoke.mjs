// Prueba de humo del flujo principal (jsdom).
// Compila la app en un único bundle IIFE y simula el uso del editor:
// biblioteca de proyectos, fotogramas, portapapeles, paleta y ajustes.
// Uso: npm run test:ui
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = readFileSync('dist-test/index.html', 'utf8').replace(/<script[^>]*src="\/?assets?[^"]*"[^>]*><\/script>/g, '');
const bundle = readFileSync('dist-test/bundle.js', 'utf8');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errors.push('jsdomError: ' + e.message));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

const dom = new JSDOM(html, {
  url: 'http://localhost/',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(window) {
    const gradient = { addColorStop() {} };
    const makeCtx = (canvas) => new Proxy({
      canvas,
      getImageData: (x, y, w = 1, h = 1) => ({ data: w === 1 && h === 1 && window.__samplePixel ? new Uint8ClampedArray(window.__samplePixel) : new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
      createImageData: (w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      createPattern: () => ({}),
      arc: () => { window.__arcCalls = (window.__arcCalls || 0) + 1; },
      closePath: () => { window.__closePathCalls = (window.__closePathCalls || 0) + 1; },
      measureText: () => ({ width: 10 }),
      isPointInPath: () => false,
      isPointInStroke: () => false,
      getLineDash: () => [],
    }, {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'symbol') return undefined;
        return () => {};
      },
      set(target, prop, value) { target[prop] = value; return true; },
    });
    window.__alphas = [];
    window.HTMLCanvasElement.prototype.getContext = function getContext() {
      if (this.__ctx) return this.__ctx;
      const target = makeCtx(this);
      const proxy = new Proxy(target, {
        set(t, prop, value) {
          if (prop === 'globalAlpha') window.__alphas.push(value);
          t[prop] = value;
          return true;
        },
      });
      this.__ctx = proxy;
      return proxy;
    };
    window.HTMLCanvasElement.prototype.toDataURL = function toDataURL() {
      return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    };
    window.HTMLCanvasElement.prototype.toBlob = function toBlob(cb) { cb(new window.Blob([], { type: 'image/png' })); };
    class FakeImage {
      constructor() { this.naturalWidth = 1280; this.naturalHeight = 720; this.complete = false; this.width = 1280; this.height = 720; }
      set src(value) { this._src = value; setTimeout(() => { this.complete = true; this.onload?.(); }, 0); }
      get src() { return this._src; }
      decode() { return Promise.resolve(); }
    }
    window.Image = FakeImage;
    window.URL.createObjectURL = () => 'blob:cinnamon-test-image';
    window.URL.revokeObjectURL = () => {};
    window.HTMLMediaElement.prototype.play = () => Promise.resolve();
    window.HTMLMediaElement.prototype.pause = () => {};
    window.AudioContext = class { constructor() { this.state = 'running'; this.destination = {}; } decodeAudioData() { return Promise.resolve({}); } createBufferSource() { return { connect() {}, start() {}, stop() {}, buffer: null }; } close() { return Promise.resolve(); } };
  },
});

const { window } = dom;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (sel) => window.document.querySelector(sel);
const $$ = (sel) => [...window.document.querySelectorAll(sel)];
const click = (el, opts = {}) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, shiftKey: false, ...opts }));
const key = (k, opts = {}) => window.document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, ...opts }));
const problems = [];
const check = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} · ${label}${extra ? ' → ' + extra : ''}`); if (!cond) problems.push(label); };

window.eval(bundle);
await sleep(600);

check('la app arranca y abre el menú de proyectos', !$('#projectsModal').hidden);
check('hay una tarjeta de proyecto', $$('.project-card-main').length >= 1);
$('#projectsModal').scrollTop = 240;
window.document.documentElement.scrollTop = 240;
window.document.body.scrollTop = 240;
click($$('.project-card-main')[0]);
await sleep(700);
check('el proyecto se abre en el editor', $('#projectsModal').hidden);
check('al entrar al proyecto la vista vuelve arriba', $('#projectsModal').scrollTop === 0 && window.document.documentElement.scrollTop === 0 && window.document.body.scrollTop === 0,
  `${$('#projectsModal').scrollTop}/${window.document.documentElement.scrollTop}/${window.document.body.scrollTop}`);
check('el botón Salir conserva su texto', $('#exitEditorBtn span')?.textContent === 'Salir');
check('las herramientas están organizadas en grupos accesibles', Boolean($('.tool-group[aria-label="Herramientas de dibujo"] [data-tool="brush"]')) && Boolean($('.tool-group[aria-label="Vista y recursos"] #handTool')));
check('las herramientas de dibujo conservan su orden', $$('.tool-group[aria-label="Herramientas de dibujo"] [data-tool]').map((el) => el.dataset.tool).join(',') === 'brush,eraser,smudge,shape,text,eyedropper,fill,moveFrame');
check('la barra de tamaño y opacidad está encima de la línea de tiempo',
  Boolean($('#brushQuickbar')) && Boolean($('#brushQuickbar').compareDocumentPosition($('#timeline')) & window.Node.DOCUMENT_POSITION_FOLLOWING));
check('ya no existe el botón Usar color', !$('#applyColor') && !$('#cancelColor'));
$('#brushSize').value = '12';
$('#brushSize').dispatchEvent(new window.Event('input', { bubbles: true }));
$('#opacityRange').value = '40';
$('#opacityRange').dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(80);
check('tamaño y opacidad se sincronizan sin solaparse', $('#sizeValue').textContent === '12 px' && $('#opacityValue').textContent === '40%' && $('#thicknessRange').value === '12');
check('los fps ya no son editables en tiempo real', !$('#fpsControl') && !$('#fpsStepper') && Boolean($('#fpsControlValue')));
check('la piel de cebolla tiene colores configurables', Boolean($('#onionPrevColor')) && Boolean($('#onionNextColor')) && $('#onionSettingsEnabled') !== null);
click($('#shapeTool'));
await sleep(80);
check('el menú de formas se abre al tocar la herramienta', $('#shapeMenu').hidden === false);
click($('#shapeMenu [data-shape="rectangle"]'));
await sleep(80);
check('el rectángulo se puede elegir sin mantener pulsado', $('#currentToolName').textContent === 'Rectángulo' && $('#shapeMenu').hidden === true);
click($('#shapeMenu [data-shape="ellipse"]'));
await sleep(80);
check('el óvalo se puede elegir desde el menú', $('#currentToolName').textContent === 'Óvalo');
click($('#shapeMenu [data-shape="circle"]'));
check('se puede seleccionar el círculo', $('#currentToolName').textContent === 'Círculo');
click($('#shapeMenu [data-shape="polygon"]'));
check('se puede seleccionar el polígono', $('#currentToolName').textContent === 'Polígono');
check('el botón para ocultar la línea de tiempo existe', Boolean($('#toggleTimelineBtn')));
click($('#toggleTimelineBtn'));
await sleep(80);
check('el botón oculta y muestra la línea de tiempo', window.document.body.classList.contains('timeline-hidden') && $('#toggleTimelineBtn').getAttribute('aria-pressed') === 'true');
click($('#toggleTimelineBtn'));
await sleep(80);
check('la línea de tiempo vuelve a mostrarse', !window.document.body.classList.contains('timeline-hidden'));
click($('#newClipQuickBtn'));
await sleep(100);
check('el video ya no está marcado como beta', !$('#addVideoClipBtn').textContent.includes('BETA') && Boolean($('#addCameraClipBtn')));
click($('#closeClips'));
await sleep(80);
check('los controles de clips están disponibles', !$('#editClipFramesBtn').hidden);
click($('#editClipFramesBtn'));
await sleep(400);
check('se entra al editor de fotogramas', $$('.frame-cell').length >= 2, `${$$('.frame-cell').length} fotogramas`);
const stage = $('#canvasStage');
Object.defineProperty(stage, 'offsetWidth', { configurable: true, value: 1280 });
Object.defineProperty(stage, 'offsetHeight', { configurable: true, value: 720 });
$('#stageWrap').setPointerCapture = () => {};
window.__samplePixel = [18, 52, 86, 255];
click($('[data-tool="eyedropper"]'));
$('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, pointerId: 21, clientX: 10, clientY: 10 }));
$('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, pointerId: 21, clientX: 10, clientY: 10 }));
check('la pipeta aplica el color de la capa activa', $('#hexValue').textContent === '#123456');
window.__samplePixel = [0, 0, 0, 0];
$('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, pointerId: 22, clientX: 10, clientY: 10 }));
$('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, pointerId: 22, clientX: 10, clientY: 10 }));
check('la pipeta conserva el color al tocar transparencia', $('#hexValue').textContent === '#123456');
window.__samplePixel = null;
const drawShape = (shape, pointerId) => {
  click($(`#shapeMenu [data-shape="${shape}"]`));
  const opts = { bubbles: true, pointerId, clientX: 10, clientY: 10 };
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', opts));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointermove', { ...opts, clientX: 50, clientY: 50 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { ...opts, clientX: 50, clientY: 50 }));
};
const arcsBefore = window.__arcCalls || 0;
drawShape('circle', 23);
check('el círculo traza un arco en el lienzo', window.__arcCalls > arcsBefore);
const closesBefore = window.__closePathCalls || 0;
drawShape('polygon', 24);
check('el polígono traza un contorno cerrado', window.__closePathCalls > closesBefore);
click($('[data-tool="brush"]'));

check('el botón de acciones de fotogramas está visible', !$('#frameActionsBtn').hidden);

const cells = () => $$('.frame-cell');
click(cells()[0]);
await sleep(60);
click(cells()[3], { shiftKey: true });
await sleep(60);
check('Shift + clic selecciona un rango', $('#frameSelectionBar').hidden === false && $('#frameSelectionCount').textContent === '4');
const before = cells().length;
click($('#frameCopyBtn'));
click($('#framePasteBtn'));
await sleep(200);
check('copiar y pegar añade fotogramas', cells().length === before + 4, `${before} → ${cells().length}`);
check('pegar deja la selección de lo pegado', $('#frameSelectionCount').textContent === '4');

key('d', { ctrlKey: true });
await sleep(200);
const afterDup = cells().length;
check('Ctrl + D duplica la selección', afterDup === before + 8, `${before + 4} → ${afterDup}`);

key('Delete');
await sleep(200);
check('Supr elimina la selección', cells().length === before + 4, `${afterDup} → ${cells().length}`);

key('Escape');
await sleep(120);
check('Esc cierra la selección múltiple', $('#frameSelectionBar').hidden === true);

// menú de acciones
click($('#frameActionsBtn'));
await sleep(80);
check('el menú de fotogramas se abre', !$('#frameActionsMenu').hidden);
click($('#frameSelectAllBtn'));
await sleep(150);
check('Seleccionar todo marca todos los fotogramas', $('#frameSelectionCount').textContent === String(cells().length));
click($('#frameSelectionCloseBtn'));
await sleep(100);

// paleta
click($('#colorSwatch'));
await sleep(150);
check('el selector de color se abre', !$('#colorModal').hidden);
click($('#saveColorToPalette'));
await sleep(100);
check('se guarda un color en Mi paleta', $$('#savedColorPalette button').length === 1);
click($('#editSavedPalette'));
await sleep(100);
check('el modo edición de paleta se activa', $('#savedColorPalette').classList.contains('editing') && !$('#paletteEditHint').hidden);
click($$('#savedColorPalette button')[0]);
await sleep(100);
check('tocar un color lo quita de la paleta', $$('#savedColorPalette button').length === 0);
check('el selector avisa que el color se aplica al instante', Boolean($('#colorLiveHint')));
click($$('#colorPaletteLarge button')[11]);
await sleep(100);
check('el color se aplica sin confirmar', $('#hexValue').textContent === '#FFFFFF');
click($('#closeColorModal'));
await sleep(100);
check('cerrar el selector conserva el color elegido', $('#colorModal').hidden && $('#verticalColorChip').style.background.includes('255'));

// renombrar desde configuración
window.prompt = () => 'Proyecto renombrado';
click($('#exitEditorBtn'));
await sleep(300);
click($('#betaSettingsBtn'));
await sleep(150);
click($('#renameActiveProjectBtn'));
await sleep(150);
check('Configuración permite renombrar el proyecto', $('#settingsProjectName').textContent === 'Proyecto renombrado');
click($('#closeProjectSettings'));
await sleep(200);

// --- exposiciones y portapapeles conservan tiempos ---
const cellsAgain = () => $$('.frame-cell');
const beforeCut = cellsAgain().length;
click(cellsAgain()[0]);
await sleep(50);
click(cellsAgain()[2], { shiftKey: true });
await sleep(80);
key('x', { ctrlKey: true });
await sleep(200);
check('Ctrl + X corta la selección', cellsAgain().length === beforeCut - 3, `${beforeCut} → ${cellsAgain().length}`);
key('v', { ctrlKey: true });
await sleep(200);
check('Ctrl + V recupera lo cortado', cellsAgain().length === beforeCut, `${beforeCut - 3} → ${cellsAgain().length}`);
key('z', { ctrlKey: true });
await sleep(200);
check('Ctrl + Z deshace el pegado', cellsAgain().length === beforeCut - 3, `${beforeCut} → ${cellsAgain().length}`);
key('z', { ctrlKey: true, shiftKey: true });
await sleep(200);
check('Ctrl + Shift + Z rehace el pegado', cellsAgain().length === beforeCut, `${beforeCut - 3} → ${cellsAgain().length}`);

// --- pulsación prolongada alterna la selección ---
const touchCell = cellsAgain()[5];
touchCell.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 1, isPrimary: true }));
await sleep(560);
check('mantener pulsado suma el fotograma a la selección', !$('#frameSelectionBar').hidden, $('#frameSelectionCount').textContent);
touchCell.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 1, isPrimary: true }));

// --- piel de cebolla avanzada visible ---
click($('#exitEditorBtn'));
await sleep(250);
click($('#betaSettingsBtn'));
await sleep(150);
$('#onionSettingsEnabled').checked = true;
$('#onionSettingsEnabled').dispatchEvent(new window.Event('change', { bubbles: true }));
$('#onionOpacity').value = '40';
$('#onionOpacity').dispatchEvent(new window.Event('input', { bubbles: true }));
click($('#closeProjectSettings'));
await sleep(250);
window.__alphas.length = 0;
if ($('#projectsModal').hidden === false) { click($$('.project-card-main')[0]); await sleep(600); }
click($('#editClipFramesBtn'));
await sleep(300);
if ($('#onionToggle').classList.contains('active') === false) click($('#onionToggle'));
await sleep(100);
click(cellsAgain()[1]);
await sleep(150);
const onionAlphas = window.__alphas.filter((value) => value > 0 && value <= 1);
check('la piel de cebolla avanzada usa la opacidad configurada', onionAlphas.some((value) => Math.abs(value - 0.4) < 0.001), JSON.stringify(onionAlphas.slice(0, 6)));

// --- el editor de clips oculta las acciones de fotogramas ---
click($('#clipViewBackBtn'));
await sleep(250);
check('las acciones de fotogramas se ocultan en modo clips', $('#frameActionsBtn').hidden === true && $('#frameSelectionBar').hidden === true);

// --- pinceles beta ---
click($('#exitEditorBtn'));
await sleep(250);
click($('#betaSettingsBtn'));
await sleep(150);
check('los pinceles beta empiezan apagados', $('#betaBrushesEnabled').checked === false && $('#betaBrushOptions').classList.contains('disabled') && $('[data-preset="storyboard"]').hidden === true);
$('#betaBrushesEnabled').checked = true;
$('#betaBrushesEnabled').dispatchEvent(new window.Event('change', { bubbles: true }));
await sleep(120);
check('activar pinceles beta habilita sus opciones', !$('#betaBrushOptions').classList.contains('disabled') && $('#betaBrushOptions').querySelectorAll('input:checked').length === 3);
click($('#closeProjectSettings'));
await sleep(250);
if ($('#projectsModal').hidden === false) { click($$('.project-card-main')[0]); await sleep(600); }
click($('#quickAdjustBtn'));
await sleep(150);
check('los presets beta aparecen al activarlos', !$('[data-preset="storyboard"]').hidden && !$('[data-preset="graphite"]').hidden && !$('[data-preset="shading"]').hidden);
click($('[data-preset="storyboard"]'));
await sleep(150);
check('el pincel de storyboard queda activo', $('#quickBrushName').textContent === 'Storyboard' && $('#quickBrushBadge').hidden === false);
check('hay pinceles nuevos disponibles sin beta', Boolean($('[data-preset="calligraphy"]')) && Boolean($('[data-preset="crayon"]')) && Boolean($('[data-preset="airbrush"]')) && Boolean($('[data-preset="technical"]')));
click($('[data-preset="calligraphy"]'));
await sleep(150);
check('el pincel caligráfico se activa', $('#quickBrushName').textContent === 'Caligráfico');
click($('#closeBrushSettings'));
await sleep(100);
check('el estilo beta se guarda en el proyecto', (window.localStorage.getItem('lig-projects-v1') || '').includes('"style":"calligraphy"'));

// --- clip cámara ---
click($('#newClipQuickBtn'));
await sleep(100);
click($('#addCameraClipBtn'));
await sleep(250);
check('el clip Cámara abre sus ajustes de área', $('#clipCameraControls').hidden === false && $('#clipSettingsModal').hidden === false);
$('#clipCameraWidth').value = '50';
$('#clipCameraWidth').dispatchEvent(new window.Event('input', { bubbles: true }));
$('#clipCameraHeight').value = '50';
$('#clipCameraHeight').dispatchEvent(new window.Event('input', { bubbles: true }));
click($('#saveClipSettings'));
await sleep(300);
check('el clip Cámara queda en la lista', $('#clipsList').textContent.includes('Cámara'));
check('la cámara recorta la composición en su rango', $('#canvasStage').classList.contains('camera-active'));

// --- clip video sin beta ---
click($('#newClipQuickBtn'));
await sleep(100);
click($('#addVideoClipBtn'));
await sleep(200);
check('el clip de video se agrega sin beta', $('#clipsList').textContent.includes('Video') && !$('#clipsList').textContent.includes('BETA'));

// --- imagen: interfaz de colocación con guardar cambios ---
const imageInput = $('#imageInput');
const fakeImageFile = new window.File(['x'], 'dibujo.png', { type: 'image/png' });
Object.defineProperty(imageInput, 'files', { value: [fakeImageFile], configurable: true });
imageInput.dispatchEvent(new window.Event('change', { bubbles: true }));
await sleep(150);
check('importar imagen abre la interfaz de colocación', $('#imagePlacementModal').hidden === false && Boolean($('#saveImagePlacement')));
$('#imagePlacementScale').value = '150';
$('#imagePlacementScale').dispatchEvent(new window.Event('input', { bubbles: true }));
$('#imagePlacementRotation').value = '12';
$('#imagePlacementRotation').dispatchEvent(new window.Event('input', { bubbles: true }));
check('la escala y la rotación se actualizan', $('#imagePlacementScaleValue').textContent === '150%' && $('#imagePlacementRotationValue').textContent === '12°');
click($('#saveImagePlacement'));
await sleep(200);
check('guardar cambios cierra la interfaz de imagen', $('#imagePlacementModal').hidden === true);

// --- la barra de selección admite pegar sin selección múltiple desde el menú ---
click($('#editClipFramesBtn'));
await sleep(250);
click($('#frameActionsBtn'));
await sleep(100);
check('el menú ofrece pegar con portapapeles lleno', $('#framePasteMenuBtn').disabled === false);

// proyecto nuevo con otro tamaño de lienzo
click($('#newProjectBtn'));
await sleep(150);
$('#createProjectName').value = 'Lienzo grande';
$('#createCanvasWidth').value = '1920';
$('#createCanvasHeight').value = '1080';
click($('#confirmCreateProject'));
await sleep(800);
check('el lienzo nuevo aplica el tamaño elegido', $('#artCanvas').width === 1920 && $('#artCanvas').height === 1080, `${$('#artCanvas').width}x${$('#artCanvas').height}`);
check('el nuevo proyecto se abre en el editor', $('#projectsModal').hidden);
check('la proporción del escenario se actualiza', ($('#canvasStage').style.aspectRatio || '').includes('1920'));


const storage = window.localStorage.getItem('lig-projects-v1') || '';
check('el guardado local contiene los proyectos', storage.includes('Lienzo grande'));
check('sin errores de ejecución en consola', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log(problems.length ? `\nPROBLEMAS: ${problems.join(', ')}` : '\nTODO OK');
process.exit(problems.length ? 1 : 0);
