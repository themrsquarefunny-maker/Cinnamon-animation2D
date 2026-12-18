// Pruebas de regresión de la 0.7: cabezal/selección tras estirar exposiciones,
// selección por regla/tacto, arrastre del tirador y vecinos de la piel de cebolla
// tras copiar, duplicar, pegar, crear, deshacer y cambiar de capa.
// Uso: node tests/regression.mjs (requiere dist-test/bundle.js de test:ui)
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = readFileSync('dist-test/index.html', 'utf8').replace(/<script[^>]*src="\/?assets?[^\"]*"[^>]*><\/script>/g, '');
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
    window.__canvases = [];
    const makeCtx = (canvas) => {
      canvas.__draws = [];
      window.__canvases.push(canvas);
      const record = (type, extra = {}) => canvas.__draws.push({ type, ...extra });
      const target = {
        canvas,
        getImageData: (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
        createImageData: (w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
        createLinearGradient: () => gradient,
        createRadialGradient: () => gradient,
        createPattern: () => ({}),
        measureText: () => ({ width: 10 }),
        isPointInPath: () => false,
        isPointInStroke: () => false,
        getLineDash: () => [],
        drawImage(source, ...rest) { record('drawImage', { source }); },
        clearRect() { record('clearRect'); },
        moveTo(x, y) { record('moveTo', { x, y }); },
        lineTo(x, y) { record('lineTo', { x, y }); },
        arc(x, y, r) { record('arc', { x, y, r }); },
        fillRect(x, y, w, h) { record('fillRect', { x, y, w, h }); },
        stroke() { record('stroke'); },
        fill() { record('fill'); },
        putImageData() { record('putImageData'); },
      };
      return new Proxy(target, {
        get(t, prop) {
          if (prop in t) return t[prop];
          if (typeof prop === 'symbol') return undefined;
          return () => {};
        },
        set(t, prop, value) {
          if (prop === 'lineWidth' || prop === 'globalAlpha' || prop === 'globalCompositeOperation') {
            canvas.__draws.push({ type: prop, value });
          }
          t[prop] = value;
          return true;
        },
      });
    };
    window.HTMLCanvasElement.prototype.getContext = function getContext() {
      if (this.__ctx) return this.__ctx;
      this.__ctx = makeCtx(this);
      return this.__ctx;
    };
    window.HTMLCanvasElement.prototype.toDataURL = function toDataURL() {
      return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAYAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAgKHidcAAAAASUVORK5CYII=';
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
const pointer = (el, type, init) => el.dispatchEvent(new window.PointerEvent(type, { bubbles: true, ...init }));
const problems = [];
const check = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} · ${label}${extra ? ' → ' + extra : ''}`); if (!cond) problems.push(label); };

window.eval(bundle);
await sleep(600);

// Estructura de layout (CSS): guardas para las correcciones de la galería,
// los ajustes y el editor — si la regla desaparece, el test falla.
{
  const cinnamonCss = readFileSync('cinnamon07-ui.css', 'utf8');
  const stylesCss = readFileSync('styles.css', 'utf8');
  check('regresión: la galería es columna con la lista desplazable por CSS',
    /#projectsModal\s*{[^}]*display:\s*flex/.test(cinnamonCss)
    && /\.projects-modal > \.project-list\s*{[^}]*overflow-y:\s*auto/.test(cinnamonCss)
    && /\.project-list\s*{[^}]*grid-auto-rows:\s*min-content/.test(cinnamonCss),
    'faltan reglas de la galería');
  check('regresión: el panel de Configuración es deslizable en cualquier pantalla',
    /\.project-settings-modal\s*{[^}]*max-height:\s*calc\(100dvh - 40px\)[^}]*overflow-y:\s*auto/.test(cinnamonCss),
    'falta scroll en ajustes');
  check('regresión: el editor encaja en el viewport sin espacio vacío',
    /body{[^}]*overflow:hidden}/.test(stylesCss)
    && !/body{overflow:auto}/.test(stylesCss)
    && !/minmax\(520px/.test(stylesCss)
    && !/min-height:520px/.test(stylesCss),
    'quedan reglas que desbordan el editor');
  check('regresión: la barra superior y el rail de herramientas son deslizables',
    /\.topbar\s*{[^}]*overflow-x:\s*auto/.test(cinnamonCss)
    && /\.tool-rail\s*{[^}]*overflow-y:\s*auto/.test(cinnamonCss),
    'faltan reglas de desplazamiento de barras');
}

// Abrir el proyecto de demostración y entrar al editor de fotogramas.
click($$('.project-card-main')[0]);
await sleep(700);
click($('#editClipFramesBtn'));
await sleep(400);
const cells = () => $$('.frame-cell');
check('regresión: se abre el editor de fotogramas', cells().length >= 2, `${cells().length} fotogramas`);

const unitOf = () => {
  const v = Number.parseFloat(window.getComputedStyle($('#framesViewport')).getPropertyValue('--timeline-unit'));
  return Number.isFinite(v) && v > 0 ? v : 59;
};
const padOf = () => {
  const v = Number.parseFloat(window.getComputedStyle($('#framesViewport')).getPropertyValue('--timeline-pad'));
  return Number.isFinite(v) && v >= 0 ? v : 10;
};
const playheadLeft = () => $('#playhead').style.left;
const statusText = () => $('#frameStatus').textContent;
const selectedIndex = () => cells().findIndex((c) => c.classList.contains('selected'));

// Identidad de los lienzos de cada fotograma (miniaturas de la línea de tiempo).
const frameCanvases = () => cells().map((cell) => {
  const thumb = cell.querySelector('canvas');
  const draw = (thumb?.getContext('2d') && thumb.__draws || []).find((d) => d.type === 'drawImage');
  return draw ? draw.source : null;
});
// Dibujos de la piel de cebolla desde el último clearRect. Con tinte activo la
// cebolla primero tiñe el fotograma en un lienzo intermedio: se resuelve ese
// salto para identificar el fotograma vecino real.
const onionDraws = () => {
  const draws = $('#onionCanvas').__draws;
  let lastClear = -1;
  draws.forEach((d, i) => { if (d.type === 'clearRect') lastClear = i; });
  const frames = frameCanvases();
  return draws.slice(lastClear + 1).filter((d) => d.type === 'drawImage').map((d) => {
    if (frames.includes(d.source)) return d.source;
    const inner = d.source?.__draws?.find((x) => x.type === 'drawImage');
    return inner ? inner.source : d.source;
  });
};
const sameSet = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---------------------------------------------------------------------------
// 1) Cabezal y selección tras alargar la exposición de un fotograma
// ---------------------------------------------------------------------------
const unit = unitOf();
const pad = padOf();

// Doble clic en el fotograma 0 activa la barra de estirar.
click(cells()[0]);
await sleep(60);
click(cells()[0]);
await sleep(60);
check('regresión: el doble clic abre la barra de estirar', $('#inlineStretchBar').hidden === false, $('#inlineStretchLabel')?.textContent);
// +5 fotogramas de exposición → exposición 6 en el fotograma 0.
for (let i = 0; i < 5; i += 1) click($('#inlineStretchPlus'));
await sleep(120);
check('regresión: la exposición del fotograma 0 llega a 6f', $('#inlineStretchLabel').textContent.includes('6f'), $('#inlineStretchLabel').textContent);
const widthF0 = Number.parseFloat(cells()[0].style.width);
check('regresión: la celda del fotograma 0 ensancha con la exposición', Math.abs(widthF0 - Math.max(49, 6 * unit - 3)) < 0.5, `${widthF0}px`);

// Seleccionar otro fotograma: selección y cabezal deben seguir el tiempo real
// (inicio del fotograma = suma de exposiciones previas), no el índice crudo.
click(cells()[2]);
await sleep(80);
const expectedLeft = `${pad + 7 * unit + unit / 2}px`; // exposiciones [6,1,1,…] → inicio del fotograma 2 = 7
check('regresión: la selección salta al fotograma 2', selectedIndex() === 2, `índice ${selectedIndex()}`);
check('regresión: el estado muestra el fotograma 2', statusText().includes('Fotograma 3 de'), statusText());
check('regresión: el cabezal marca el tiempo real tras estirar', playheadLeft() === expectedLeft, `${playheadLeft()} (esperado ${expectedLeft})`);

// Seleccionar el fotograma 0 otra vez (su inicio es 0).
click(cells()[0]);
await sleep(60);
check('regresión: el cabezal vuelve al inicio del fotograma 0', playheadLeft() === `${pad + 0 * unit + unit / 2}px`, playheadLeft());

// Arrastre del tirador ↔: la exposición cambia y la selección no salta sola.
click(cells()[1]);
await sleep(60);
click(cells()[1]);
await sleep(60);
const grip = cells()[1].querySelector('.frame-stretch-grip');
check('regresión: el fotograma activo muestra el tirador ↔', Boolean(grip));
if (grip) {
  grip.setPointerCapture = () => {};
  pointer(grip, 'pointerdown', { pointerId: 88, clientX: 100, clientY: 0, pointerType: 'mouse' });
  window.dispatchEvent(new window.PointerEvent('pointermove', { bubbles: true, pointerId: 88, clientX: 100 + 3 * unit, clientY: 0 }));
  await sleep(60);
  window.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, pointerId: 88, clientX: 100 + 3 * unit, clientY: 0 }));
  await sleep(80);
  check('regresión: el tirador estira la exposición del fotograma 1 a 4f',
    $('#inlineStretchLabel').textContent.includes('4f') || Number.parseFloat(cells()[1].style.width) >= Math.max(49, 4 * unit - 3) - 0.5,
    `${$('#inlineStretchLabel').textContent} / ${cells()[1].style.width}`);
  // Soltar sobre otra celda no debe cambiar la selección por sí solo.
  check('regresión: soltar el tirador no cambia la selección', selectedIndex() === 1, `índice ${selectedIndex()}`);
  // Ahora sí: un clic deliberado (fuera de la ventana anti-clic-espurio) en el
  // fotograma 3 lo selecciona.
  await sleep(500);
  click(cells()[3]);
  await sleep(60);
  const expectedLeft2 = `${pad + (6 + 4 + 1) * unit + unit / 2}px`; // inicio fotograma 3 = 11
  check('regresión: tras estirar dos fotogramas el cabezal usa el tiempo',
    selectedIndex() === 3 && playheadLeft() === expectedLeft2,
    `${selectedIndex()} · ${playheadLeft()} (esperado ${expectedLeft2})`);
}

// Selección múltiple tras estirar.
click(cells()[0]);
await sleep(50);
click(cells()[3], { shiftKey: true });
await sleep(80);
check('regresión: shift+clic selecciona el rango tras estirar',
  $('#frameSelectionBar').hidden === false && $('#frameSelectionCount').textContent === '4',
  $('#frameSelectionCount').textContent);
key('Escape');
await sleep(80);

// Deshacer el último estirado (el del fotograma 1) y comprobar cabezal/estado:
// el fotograma 0 conserva sus 6f, así que el inicio del fotograma 1 es 6.
key('z', { ctrlKey: true });
await sleep(150);
const expectedAfterUndo = `${pad + 6 * unit + unit / 2}px`;
check('regresión: deshacer restaura exposiciones y el cabezal coherente',
  selectedIndex() === 1 && playheadLeft() === expectedAfterUndo,
  `${selectedIndex()} · ${playheadLeft()} (esperado ${expectedAfterUndo})`);

// Selección táctil: pulsar un fotograma lo selecciona.
const touchTarget = cells()[4];
touchTarget.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 41, isPrimary: true }));
await sleep(60);
touchTarget.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 41, isPrimary: true }));
await sleep(60);
click(touchTarget);
await sleep(80);
check('regresión: el toque selecciona el fotograma 4', selectedIndex() === 4, `índice ${selectedIndex()}`);

// ---------------------------------------------------------------------------
// 2) Piel de cebolla: vecinos correctos tras crear, copiar, pegar, duplicar
// ---------------------------------------------------------------------------
click($('#onionToggle'));
await sleep(60);
check('regresión: la piel de cebolla se activa',
  $('#onionToggle').classList.contains('selected') && $('#onionBtn').classList.contains('active'));

click(cells()[0]);
await sleep(80);
{
  const f = frameCanvases();
  check('regresión: cebolla en el fotograma 0 dibuja solo el siguiente',
    sameSet(onionDraws(), [f[1]]), `dibujos ${onionDraws().length}`);
}
click(cells()[3]);
await sleep(80);
{
  const f = frameCanvases();
  check('regresión: cebolla dibuja los vecinos anterior y siguiente',
    sameSet(onionDraws(), [f[2], f[4]]), `dibujos ${onionDraws().length}`);
}

// Copiar el fotograma 0 y pegarlo mientras estamos en el fotograma 1.
click(cells()[0]);
await sleep(60);
click($('#frameActionsBtn'));
await sleep(60);
click($('#frameCopyMenuBtn'));
await sleep(80);
click(cells()[1]);
await sleep(60);
click($('#frameActionsBtn'));
await sleep(60);
click($('#framePasteMenuBtn'));
await sleep(150);
check('regresión: pegar inserta un fotograma tras el actual', cells().length === 9, `${cells().length} fotogramas`);
{
  const f = frameCanvases();
  check('regresión: tras pegar, la cebolla cuenta el fotograma nuevo (actual = pegado)',
    selectedIndex() === 2 && sameSet(onionDraws(), [f[1], f[3]]),
    `selección ${selectedIndex()} · dibujos ${onionDraws().length}`);
}

// Crear un fotograma nuevo en blanco.
click($('#addFrameBtn'));
await sleep(120);
check('regresión: crear fotograma añade una celda', cells().length === 10, `${cells().length} fotogramas`);
{
  const f = frameCanvases();
  check('regresión: tras crear, la cebolla usa los vecinos del nuevo fotograma',
    selectedIndex() === 3 && sameSet(onionDraws(), [f[2], f[4]]),
    `selección ${selectedIndex()} · dibujos ${onionDraws().length}`);
}

// Deshacer la creación: la cebolla vuelve a los vecinos restaurados.
key('z', { ctrlKey: true });
await sleep(150);
{
  const f = frameCanvases();
  check('regresión: al deshacer, la cebolla sigue a los fotogramas restaurados',
    sameSet(onionDraws(), [f[selectedIndex() - 1], f[selectedIndex() + 1]].filter(Boolean)),
    `selección ${selectedIndex()} · dibujos ${onionDraws().length}`);
}
key('z', { ctrlKey: true, shiftKey: true });
await sleep(150);
check('regresión: rehacer vuelve a 10 fotogramas', cells().length === 10, `${cells().length}`);

// Duplicar el fotograma 0: el clon debe ser un lienzo distinto y la cebolla
// debe usar los vecinos reales del duplicado.
click(cells()[0]);
await sleep(60);
click($('#duplicateFrameBtn'));
await sleep(120);
{
  const f = frameCanvases();
  check('regresión: duplicar deja dos lienzos distintos para el mismo dibujo',
    f[0] && f[1] && f[0] !== f[1]);
  check('regresión: la cebolla del duplicado usa sus vecinos reales',
    selectedIndex() === 1 && sameSet(onionDraws(), [f[0], f[2]]),
    `selección ${selectedIndex()} · dibujos ${onionDraws().length}`);
}

// Estirar el fotograma 0 y comprobar la cebolla con exposiciones largas.
click(cells()[0]);
await sleep(60);
click(cells()[0]);
await sleep(60);
for (let i = 0; i < 3; i += 1) click($('#inlineStretchPlus'));
await sleep(100);
click(cells()[1]);
await sleep(80);
{
  const f = frameCanvases();
  check('regresión: la cebolla respeta los vecinos con exposiciones alargadas',
    sameSet(onionDraws(), [f[0], f[2]]), `dibujos ${onionDraws().length}`);
}

// Cambiar de capa: la cebolla debe leer los fotogramas de la capa nueva.
click($('#sublayersBtn'));
await sleep(100);
click($('#addSublayerBtn'));
await sleep(150);
click($('#closeSublayers'));
await sleep(150);
click(cells()[1]);
await sleep(80);
{
  const f = frameCanvases();
  check('regresión: al cambiar de capa la cebolla usa los fotogramas de esa capa',
    f.length > 2 && sameSet(onionDraws(), [f[0], f[2]]),
    `celdas ${f.length} · dibujos ${onionDraws().length}`);
}

// ---------------------------------------------------------------------------
// 3) Regla guía: restricción real del trazo, ajustes, bloqueo y visibilidad
// ---------------------------------------------------------------------------
const stageEl = $('#canvasStage');
Object.defineProperty(stageEl, 'offsetWidth', { configurable: true, value: 1280 });
Object.defineProperty(stageEl, 'offsetHeight', { configurable: true, value: 720 });
$('#stageWrap').setPointerCapture = () => {};
const canvasH = $('#artCanvas').height;
const canvasW = $('#artCanvas').width;

// Aís los dibujos producidos desde un punto concreto (los lienzos nuevos o
// las llamadas nuevos de los existentes), ignorando la guía.
const captureFrom = () => {
  const seen = new Map(window.__canvases.map((c) => [c, (c.__draws || []).length]));
  return () => {
    const points = [];
    const records = [];
    const artImages = [];
    let painted = false;
    window.__canvases.forEach((c) => {
      const from = seen.get(c) ?? 0;
      (c.__draws || []).slice(from).forEach((d) => {
        records.push({ canvas: c, draw: d });
        if (c !== $('#guideCanvas') && (d.type === 'moveTo' || d.type === 'lineTo')) points.push(d);
        if (c === $('#artCanvas') && d.type === 'drawImage') { painted = true; artImages.push(d.source); }
      });
    });
    return { points, records, artImages, painted };
  };
};
const stroke = async (pointerId, from, to, extras = []) => {
  const opts = { bubbles: true, pointerId, pointerType: 'mouse' };
  const capture = captureFrom();
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { ...opts, clientX: from.x, clientY: from.y }));
  [{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, ...extras].forEach((mid) => {
    $('#artCanvas').dispatchEvent(new window.PointerEvent('pointermove', { ...opts, clientX: mid.x, clientY: mid.y }));
  });
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointermove', { ...opts, clientX: to.x, clientY: to.y }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { ...opts, clientX: to.x, clientY: to.y }));
  await sleep(80);
  return capture();
};

click($('[data-preset="technical"]'));
await sleep(60);
click($('#rulerToggle'));
await sleep(60);
check('regresión: la regla se activa con su barra de control',
  $('#rulerBar').hidden === false && $('#rulerToggle').getAttribute('aria-pressed') === 'true');
check('regresión: la regla dibuja su guía en el lienzo de guía',
  ($('#guideCanvas').__draws || []).some((d) => d.type === 'lineTo'));

// Trazo con regla recta: todos los puntos quedan sobre la línea (y = H/2).
{
  const { points, painted } = await stroke(91, { x: 200, y: 120 }, { x: 700, y: 90 }, [{ x: 420, y: 520 }]);
  const onLine = points.length >= 2 && points.every((p) => Math.abs(p.y - canvasH / 2) < 0.01);
  check('regresión: el trazo real se restringe a la línea de la regla', onLine,
    `${points.length} puntos, y=${[...new Set(points.map((p) => Math.round(p.y)))].join('/')}`);
  check('regresión: con la regla activa el pincel sigue pintando', painted);
}

// La guía nunca se pinta en el arte ni en los fotogramas.
{
  const leaked = window.__canvases.some((c) => (c.__draws || [])
    .some((d) => d.type === 'drawImage' && d.source === $('#guideCanvas')));
  check('regresión: la guía no se pinta en ningún fotograma ni en el arte', !leaked);
}

// Mover la regla desde el agarre central y volver a trazar.
{
  const opts = { bubbles: true, pointerId: 92, pointerType: 'mouse' };
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { ...opts, clientX: canvasW / 2, clientY: canvasH / 2 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointermove', { ...opts, clientX: canvasW / 2, clientY: canvasH / 2 - 160 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { ...opts, clientX: canvasW / 2, clientY: canvasH / 2 - 160 }));
  await sleep(60);
  const { points } = await stroke(93, { x: 180, y: 100 }, { x: 640, y: 620 });
  const movedY = canvasH / 2 - 160;
  check('regresión: la regla se desplaza y el trazo sigue su nueva posición',
    points.length >= 2 && points.every((p) => Math.abs(p.y - movedY) < 0.01),
    `y=${[...new Set(points.map((p) => Math.round(p.y)))].join('/')}`);
}

// Bloquear: la regla no se mueve y el trazo sigue ajustándose.
click($('#rulerLockBtn'));
await sleep(60);
check('regresión: la regla se bloquea desde su barra',
  $('#rulerLockBtn').getAttribute('aria-pressed') === 'true' && $('#rulerLockBtn').textContent === 'Bloqueada');
{
  const opts = { bubbles: true, pointerId: 94, pointerType: 'mouse' };
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { ...opts, clientX: canvasW / 2, clientY: canvasH / 2 - 160 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointermove', { ...opts, clientX: canvasW / 2, clientY: 300 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { ...opts, clientX: canvasW / 2, clientY: 300 }));
  await sleep(60);
  const guideDraws = $('#guideCanvas').__draws || [];
  let guideLastClear = -1;
  guideDraws.forEach((d, i) => { if (d.type === 'clearRect') guideLastClear = i; });
  const guideYs = guideDraws.slice(guideLastClear + 1).filter((d) => d.type === 'lineTo').map((d) => d.y);
  const movedY = canvasH / 2 - 160;
  const stillInPlace = guideYs.length > 0 && guideYs.every((y) => Math.abs(y - movedY) < 0.01);
  const { points } = await stroke(95, { x: 220, y: 140 }, { x: 660, y: 540 });
  check('regresión: con la regla bloqueada el arrastre no la mueve', stillInPlace,
    `y guía=${[...new Set(guideYs.map((y) => Math.round(y)))].join('/')}`);
  check('regresión: con la regla bloqueada el trazo sigue ajustándose',
    points.length >= 2 && points.every((p) => Math.abs(p.y - movedY) < 0.01),
    `y=${[...new Set(points.map((p) => Math.round(p.y)))].join('/')}`);
}
click($('#rulerLockBtn'));
await sleep(40);

// Regla circular: el trazo se ajusta a la circunferencia.
click($('#rulerTypeBtn'));
await sleep(60);
check('regresión: la regla cambia a círculo', $('#rulerTypeBtn').textContent.includes('Círculo'));
{
  // El trazo empieza lejos del tirador del borde para no capturar la regla.
  const radius = Math.min(canvasW, canvasH) * 0.3;
  const from = { x: canvasW / 2 + radius * 0.5, y: canvasH / 2 - radius * 0.866 };
  const { points } = await stroke(96, from, { x: canvasW / 2, y: canvasH / 2 + radius }, [{ x: canvasW / 2 - radius * 0.7, y: canvasH / 2 - radius * 0.7 }]);
  const onCircle = points.length >= 2 && points.every((p) => Math.abs(Math.hypot(p.x - canvasW / 2, p.y - canvasH / 2) - radius) < 0.5);
  check('regresión: el trazo real se restringe al círculo de la regla', onCircle,
    `${points.length} puntos, radios=${[...new Set(points.map((p) => Math.round(Math.hypot(p.x - canvasW / 2, p.y - canvasH / 2))))].join('/')}`);
}

// Ocultar: la regla deja de restringir el trazo.
click($('#rulerTypeBtn'));
await sleep(40);
click($('#rulerVisibleBtn'));
await sleep(60);
check('regresión: ocultar la regla actualiza su control',
  $('#rulerVisibleBtn').getAttribute('aria-pressed') === 'true' && $('#rulerVisibleBtn').textContent === 'Mostrar');
{
  const { points } = await stroke(97, { x: 260, y: 140 }, { x: 700, y: 500 });
  const rawStart = points.some((p) => Math.abs(p.y - 140) < 0.01);
  check('regresión: con la regla oculta el trazo sigue libre', rawStart && points.length >= 2,
    `y=${[...new Set(points.map((p) => Math.round(p.y)))].join('/')}`);
}

// Quitar: desactiva la guía y la barra.
click($('#rulerClearBtn'));
await sleep(60);
{
  const draws = $('#guideCanvas').__draws || [];
  let lastClear = -1;
  draws.forEach((d, i) => { if (d.type === 'clearRect') lastClear = i; });
  const guideGone = draws.slice(lastClear + 1).every((d) => d.type !== 'lineTo');
  check('regresión: quitar la regla desactiva la guía',
    $('#rulerBar').hidden === true && $('#rulerToggle').getAttribute('aria-pressed') === 'false' && guideGone);
}

// ---------------------------------------------------------------------------
// 4) Alpha Lock: protege de verdad la transparencia de la capa
// ---------------------------------------------------------------------------
click($('[data-tool="brush"]'));
click($('[data-preset="technical"]'));
await sleep(60);
click($('#alphaLockBtn'));
await sleep(450);
check('regresión: Alpha Lock se activa desde la barra de contexto',
  $('#alphaLockBtn').getAttribute('aria-pressed') === 'true');
check('regresión: Alpha Lock se guarda en el proyecto',
  (window.localStorage.getItem('lig-projects-v1') || '').includes('"alphaLock":true'));
{
  // Con Alpha Lock el trazo se enmascara con la alfa previa (destination-in
  // en el lienzo de máscara) antes de componerse sobre el fotograma.
  const { records } = await stroke(101, { x: 300, y: 300 }, { x: 520, y: 340 });
  const masked = records.some(({ draw }) => draw.type === 'globalCompositeOperation' && draw.value === 'destination-in');
  check('regresión: con Alpha Lock el trazo se enmascara con la alfa previa', masked);
}
{
  // El borrador queda bloqueado: no debe tocar el lienzo.
  click($('[data-tool="eraser"]'));
  await sleep(60);
  const capture = captureFrom();
  const opts = { bubbles: true, pointerId: 102, pointerType: 'mouse' };
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { ...opts, clientX: 400, clientY: 400 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { ...opts, clientX: 440, clientY: 440 }));
  await sleep(60);
  const { artImages } = capture();
  check('regresión: con Alpha Lock el borrador no modifica la capa', artImages.length === 0,
    `${artImages.length} operaciones`);
  click($('[data-tool="brush"]'));
  await sleep(40);
}
{
  // El relleno no entra en la transparencia bloqueada…
  click($('[data-tool="fill"]'));
  await sleep(60);
  const capture = captureFrom();
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, pointerId: 103, clientY: 400, clientX: 400 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, pointerId: 103, clientY: 400, clientX: 400 }));
  await sleep(60);
  const lockedWrites = capture().records.filter(({ draw }) => draw.type === 'putImageData').length;
  check('regresión: con Alpha Lock el relleno no pinta transparencia', lockedWrites === 0, `${lockedWrites} escrituras`);
  // …y sin Alpha Lock sí rellena.
  click($('#alphaLockBtn'));
  await sleep(60);
  const capture2 = captureFrom();
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, pointerId: 104, clientX: 400, clientY: 400 }));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, pointerId: 104, clientX: 400, clientY: 400 }));
  await sleep(60);
  const freeWrites = capture2().records.filter(({ draw }) => draw.type === 'putImageData').length;
  check('regresión: sin Alpha Lock el relleno funciona', freeWrites >= 1, `${freeWrites} escrituras`);
  click($('[data-tool="brush"]'));
  await sleep(40);
}

// ---------------------------------------------------------------------------
// 5) Difuminar: arrastra y mezcla los colores del lienzo
// ---------------------------------------------------------------------------
click($('[data-tool="smudge"]'));
await sleep(60);
check('regresión: la herramienta Difuminar se activa', $('#currentToolName').textContent === 'Difuminar');
{
  const { artImages } = await stroke(105, { x: 300, y: 300 }, { x: 520, y: 360 });
  const selfCopy = artImages.some((source) => source === $('#artCanvas'));
  check('regresión: difuminar arrastra los píxeles del propio lienzo', selfCopy,
    `${artImages.length} copias`);
}
click($('[data-tool="brush"]'));

// ---------------------------------------------------------------------------
// 6) Pinceles nuevos con trazo diferenciado
// ---------------------------------------------------------------------------
const strokeRecordsFor = async (preset, pointerId) => {
  click($(`[data-preset="${preset}"]`));
  await sleep(50);
  const { records } = await stroke(pointerId, { x: 300, y: 300 }, { x: 520, y: 340 });
  // Los lienzos desvinculados del DOM son el búfer del trazo.
  return records.filter(({ canvas }) => !canvas.isConnected);
};
{
  const records = await strokeRecordsFor('pencil', 111);
  const strokes = records.filter(({ draw }) => draw.type === 'stroke').length;
  check('regresión: el lápiz traza pasadas granuladas múltiples', strokes >= 4, `${strokes} trazos`);
}
{
  const records = await strokeRecordsFor('ink', 112);
  const widths = [...new Set(records.filter(({ draw }) => draw.type === 'lineWidth').map(({ draw }) => Number(draw.value.toFixed(3))))];
  check('regresión: la tinta modula el grosor con la velocidad', widths.length >= 2, `grosor ${widths.join('/')}`);
}
{
  const records = await strokeRecordsFor('watercolor', 113);
  const fills = records.filter(({ draw }) => draw.type === 'fill').length;
  check('regresión: la acuarela dibuja manchas suaves múltiples', fills >= 3, `${fills} manchas`);
}
{
  const records = await strokeRecordsFor('charcoal', 114);
  const strokes = records.filter(({ draw }) => draw.type === 'stroke').length;
  const grains = records.filter(({ draw }) => draw.type === 'fillRect').length;
  check('regresión: el carboncillo usa pasadas gruesas con grano', strokes >= 5 && grains >= 2,
    `${strokes} trazos · ${grains} motas`);
}
{
  const records = await strokeRecordsFor('marker', 115);
  const stamps = records.filter(({ draw }) => draw.type === 'fillRect').length;
  const localStamp = records.find(({ draw }) => draw.type === 'fillRect');
  check('regresión: el marcador estampa plumilla inclinada', stamps >= 5 && localStamp.draw.x < 0,
    `${stamps} sellos`);
}
{
  const records = await strokeRecordsFor('pixel', 116);
  const cells = records.filter(({ draw }) => draw.type === 'fillRect');
  const aligned = cells.length >= 4 && cells.every(({ draw }) => draw.x % 8 === 0 && draw.y % 8 === 0);
  const noLines = records.filter(({ draw }) => draw.type === 'lineTo').length === 0;
  check('regresión: pixel art usa rejilla entera sin trazos suaves', aligned && noLines,
    `${cells.length} celdas · ${records.filter(({ draw }) => draw.type === 'lineTo').length} líneas`);
}

// ---------------------------------------------------------------------------
// 7) Texto editable: persiste, se reedita y sobrevive a los trazos
// ---------------------------------------------------------------------------
const canvasTap = async (pointerId, x, y) => {
  const opts = { bubbles: true, pointerId, pointerType: 'mouse', clientX: x, clientY: y };
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerdown', opts));
  $('#artCanvas').dispatchEvent(new window.PointerEvent('pointerup', opts));
  await sleep(80);
};
click($('[data-tool="text"]'));
await sleep(60);
check('regresión: la herramienta Texto se activa', $('#currentToolName').textContent === 'Texto');
await canvasTap(118, 360, 240);
check('regresión: texto desde una capa normal muestra el aviso explicativo',
  $('#textModal').hidden && /capa de texto/i.test($('#toast').textContent),
  $('#toast').textContent);
click($('#sublayersBtn'));
await sleep(100);
check('regresión: el panel de capas ofrece crear una capa de texto', !!$('#addTextLayerBtn'));
click($('#addTextLayerBtn'));
await sleep(150);
{
  const selectedCard = $('#sublayersList .sublayer-card.selected');
  check('regresión: la capa de texto se crea, se marca como texto y queda activa',
    Boolean(selectedCard) && selectedCard.textContent.includes('Texto') && selectedCard.textContent.includes('texto'),
    selectedCard ? selectedCard.textContent.slice(0, 80) : 'sin capa seleccionada');
}
click($('#closeSublayers'));
await sleep(80);
await canvasTap(120, 400, 300);
check('regresión: tocar el lienzo con Texto abre el editor', !$('#textModal').hidden);
$('#textInput').value = 'Hola Cinnamon';
$('#textSizeInput').value = '48';
click($('#applyTextBtn'));
await sleep(450);
check('regresión: aplicar el texto cierra el editor', $('#textModal').hidden);
let textStorage = window.localStorage.getItem('lig-projects-v1') || '';
check('regresión: el texto se guarda en el proyecto', textStorage.includes('Hola Cinnamon'), 'sin texto en storage');
check('regresión: el fotograma con texto se guarda con su imagen base', textStorage.includes('"image":"data:image'),
  'sin imagen base');
await canvasTap(121, 415, 315);
check('regresión: tocar el texto existente lo abre para editar',
  !$('#textModal').hidden && $('#textModalTitle').textContent === 'Editar texto',
  $('#textModalTitle').textContent);
click($('#cancelTextBtn'));
await sleep(60);
{
  // Un trazo sobre el fotograma no debe rasterizar el texto: sigue editable
  // y el proyecto sigue guardando la imagen base separada.
  click($('[data-tool="brush"]'));
  click($('[data-preset="technical"]'));
  await sleep(60);
  await stroke(122, { x: 640, y: 520 }, { x: 820, y: 560 });
  await sleep(450);
  textStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: el texto sobrevive a un trazo (no se rasteriza)',
    textStorage.includes('Hola Cinnamon') && textStorage.includes('"image":"data:image'),
    'el texto se perdió al pintar');
}
click($('[data-tool="text"]'));
await sleep(60);
await canvasTap(123, 415, 315);
check('regresión: el texto sigue editable tras pintar',
  !$('#textModal').hidden && $('#textModalTitle').textContent === 'Editar texto',
  $('#textModal').hidden ? 'editor cerrado' : $('#textModalTitle').textContent);
click($('#deleteTextBtn'));
await sleep(450);
textStorage = window.localStorage.getItem('lig-projects-v1') || '';
check('regresión: eliminar el texto limpia el proyecto',
  !textStorage.includes('Hola Cinnamon') && !textStorage.includes('"image":"data:image'),
  'el texto o la base quedaron huérfanos');

// ---------------------------------------------------------------------------
// 8) Modo Huesos: selector de modos, bolita + panel, jerarquía, capas y mover
// ---------------------------------------------------------------------------
check('regresión: el selector de modos ofrece Normal y Huesos',
  $('#modeNormalBtn')?.getAttribute('aria-pressed') === 'true'
  && $('#modeBonesBtn')?.getAttribute('aria-pressed') === 'false');
check('regresión: la bolita de huesos está oculta en modo Normal', $('#bonesFab').hidden === true);
click($('#modeBonesBtn'));
await sleep(80);
check('regresión: el modo Huesos se activa desde la barra superior',
  $('#modeBonesBtn').getAttribute('aria-pressed') === 'true'
  && $('#modeNormalBtn').getAttribute('aria-pressed') === 'false');
check('regresión: la bolita aparece solo en modo Huesos', $('#bonesFab').hidden === false);
check('regresión: la UI de huesos ya no muestra etiqueta Beta',
  !$('#bonesFabPanel').querySelector('.bones-beta-chip') && !/beta/i.test($('#bonesFabPanel').textContent));
click($('#bonesFab'));
await sleep(80);
check('regresión: la bolita abre el panel con sus cuatro secciones',
  !$('#bonesFabPanel').hidden && !!$('#bonesTree') && !!$('#bonesLayersList')
  && !!$('#boneMoveToolBtn') && !!$('.bones-move-pad'));
click($('#boneAddRootBtn'));
await sleep(80);
click($('#boneAddBtn'));
await sleep(450);
let bonesStorage = window.localStorage.getItem('lig-projects-v1') || '';
check('regresión: la cadena de huesos se crea y persiste desde el panel',
  bonesStorage.includes('"bones":[') && (bonesStorage.match(/"length":110/g) || []).length >= 2,
  `${(bonesStorage.match(/"length":110/g) || []).length} huesos`);
check('regresión: el árbol de jerarquía pinta las dos filas',
  $$('#bonesTree .bones-tree-row').length === 2,
  `${$$('#bonesTree .bones-tree-row').length} filas`);
{
  const layerRow = $('#bonesLayersList .bones-layer-row');
  check('regresión: la lista de capas muestra la capa del clip', !!layerRow,
    layerRow ? layerRow.textContent : 'sin filas de capa');
  if (layerRow) click(layerRow);
}
await sleep(450);
bonesStorage = window.localStorage.getItem('lig-projects-v1') || '';
check('regresión: tocar la capa la adjunta al hueso seleccionado',
  bonesStorage.includes('"bind":{"boneId"'),
  bonesStorage.includes('"bind":{"boneId"') ? 'bind guardado' : 'sin bind en la capa');
{
  // Arrastrar el hueso raíz (640,360)→(640,250) desde (640,300) hasta
  // (740,360) rota +90°: la capa adjunta debe recibir la pose como keyframe.
  const guide = $('#guideCanvas');
  const drawsBefore = (guide.__draws || []).length;
  const opts = { bubbles: true, pointerId: 130, pointerType: 'mouse', clientX: 640, clientY: 300 };
  $('#stageWrap').dispatchEvent(new window.PointerEvent('pointerdown', opts));
  const drawsAfterDown = (guide.__draws || []).length;
  $('#stageWrap').dispatchEvent(new window.PointerEvent('pointermove', { ...opts, clientX: 740, clientY: 360 }));
  $('#stageWrap').dispatchEvent(new window.PointerEvent('pointerup', { ...opts, clientX: 740, clientY: 360 }));
  await sleep(450);
  bonesStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: rotar un hueso registra la pose en la capa (keyframe)',
    bonesStorage.includes('"rotation":90'),
    `dibujo down=${drawsAfterDown - drawsBefore} toast=${$('#toast').textContent}`);
}
{
  // Trasladar con la herramienta Mover: el hueso raíz nace en x=640 y un
  // empujón a la derecha debe guardarlo en x=648 (las capas siguen al hueso).
  const rootLabel = $('#bonesTree .bones-tree-row .bones-tree-label');
  if (rootLabel) click(rootLabel);
  await sleep(60);
  click($('#boneMoveToolBtn'));
  await sleep(60);
  check('regresión: la herramienta Mover se activa',
    $('#boneMoveToolBtn').getAttribute('aria-pressed') === 'true');
  click($('#bonesFabPanel [data-nudge="right"]'));
  await sleep(450);
  bonesStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: el empujón traslada el hueso y se persiste',
    bonesStorage.includes('"x":648'), `x guardada en ${bonesStorage.match(/"x":\d+/g)?.slice(0, 3).join(',')}`);
  click($('#boneMoveToolBtn'));
  await sleep(60);
}
{
  // Reubicar el hijo bajo una segunda raíz con el botón ⤴ de la jerarquía.
  click($('#boneAddRootBtn'));
  await sleep(80);
  const rows = $$('#bonesTree .bones-tree-row');
  check('regresión: cada fila del árbol ofrece reparentizar',
    rows.length === 3 && rows.every((row) => row.querySelector('[data-bone-action="reparent"]')),
    `${rows.length} filas`);
  if (rows.length === 3) {
    click(rows[1].querySelector('.bones-tree-label'));
    await sleep(60);
    // La selección reconstruye el árbol: se consultan las filas frescas.
    // El hijo sigue seleccionado; antes del reparent el orden es raíz1, hijo,
    // raíz2, así que ⤴ en la fila de la raíz2 lo cuelga de ella.
    const freshRows = $$('#bonesTree .bones-tree-row');
    check('regresión: el árbol fresco conserva las tres filas', freshRows.length === 3,
      `${freshRows.length} filas`);
    click(freshRows[2].querySelector('[data-bone-action="reparent"]'));
  }
  await sleep(450);
  bonesStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: reparentizar mantiene la jerarquía válida',
    (bonesStorage.match(/"parent":"[^"]+"/g) || []).length >= 1
    && bonesStorage.includes('"parent":""'),
    (bonesStorage.match(/"parent":"[^"]*"/g) || []).join(' | '));
}
{
  const layerRow = $('#bonesLayersList .bones-layer-row');
  if (layerRow) click(layerRow);
}
await sleep(450);
bonesStorage = window.localStorage.getItem('lig-projects-v1') || '';
check('regresión: volver a tocar la capa la suelta', !bonesStorage.includes('"bind":{"boneId"'),
  !bonesStorage.includes('"bind":{"boneId"') ? 'bind retirado' : 'el bind sigue ahí');
{
  // Eliminar la raíz que contiene al hijo arrastra todo su subárbol.
  const rows = $$('#bonesTree .bones-tree-row');
  // Tras el reparent el orden es: raíz1, raíz2 (con el hijo), hijo.
  if (rows.length >= 2) click(rows[1].querySelector('.bones-tree-label'));
  await sleep(60);
  click($('#boneDeleteBtn'));
  await sleep(450);
  bonesStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: eliminar una raíz borra su subárbol completo',
    (bonesStorage.match(/"length":110/g) || []).length === 1
    && (bonesStorage.match(/"parent":"[^"]+"/g) || []).length === 0,
    `${(bonesStorage.match(/"length":110/g) || []).length} huesos, ${(bonesStorage.match(/"parent":"[^"]+"/g) || []).length} con padre`);
}
click($('#bonesPanelClose'));
await sleep(60);
check('regresión: el panel se cierra desde su botón', $('#bonesFabPanel').hidden === true);
click($('#modeNormalBtn'));
await sleep(80);
check('regresión: volver a modo Normal oculta la bolita',
  $('#modeNormalBtn').getAttribute('aria-pressed') === 'true' && $('#bonesFab').hidden === true);

// ---------------------------------------------------------------------------
// 9) Modo Libre de la capa de texto: claves fraccionarias, interpolación,
//    reproducción y persistencia por capa
// ---------------------------------------------------------------------------
click($('#sublayersBtn'));
await sleep(100);
{
  const selectedCard = $('#sublayersList .sublayer-card.selected');
  const modeSwitch = selectedCard?.querySelector('.sublayer-mode-switch');
  check('regresión: la capa de texto ofrece Frame by Frame y Modo Libre',
    Boolean(modeSwitch) && modeSwitch.textContent.includes('Frame by Frame') && modeSwitch.textContent.includes('Modo Libre'),
    modeSwitch ? 'selector presente' : 'sin selector');
  const normalCard = [...window.document.querySelectorAll('.sublayer-card')]
    .find((card) => !card.classList.contains('selected'));
  check('regresión: una capa normal no ofrece el selector de modos',
    Boolean(normalCard) && !normalCard.querySelector('.sublayer-mode-switch'),
    normalCard ? 'la capa normal no debería tener selector' : 'sin segunda capa');
  if (modeSwitch) click(modeSwitch.querySelector('[data-layer-mode="free"]'));
}
await sleep(450);
let freeStorage = window.localStorage.getItem('lig-projects-v1') || '';
check('regresión: el Modo Libre se guarda en la capa de texto',
  freeStorage.includes('"animationMode":"free"'), 'sin animationMode en storage');
{
  // Duplicar la capa de texto conserva el tipo y el modo; tras borrar la
  // copia se vuelve a seleccionar la original para continuar con el flujo.
  const textCard = [...window.document.querySelectorAll('.sublayer-card')]
    .find((card) => card.classList.contains('selected'));
  const dupBtn = textCard?.querySelector('[data-sublayer-action="duplicate"]');
  if (dupBtn) click(dupBtn);
  await sleep(250);
  const copyCard = [...window.document.querySelectorAll('.sublayer-card')]
    .find((card) => card.textContent.includes('copia'));
  check('regresión: duplicar una capa de texto conserva tipo y modo Libre',
    Boolean(copyCard) && Boolean(copyCard.querySelector('.sublayer-mode-switch'))
    && copyCard.querySelector('[data-layer-mode="free"]')?.classList.contains('active'),
    copyCard ? 'copia con selector en Libre' : 'sin copia');
  if (copyCard) click(copyCard.querySelector('[data-sublayer-action="delete"]'));
  await sleep(250);
  const originalCard = [...window.document.querySelectorAll('.sublayer-card')]
    .find((card) => card.textContent.includes('Texto 1') && !card.textContent.includes('copia'));
  if (originalCard) click(originalCard.querySelector('[data-sublayer-action="select"]'));
  await sleep(350);
}
click($('#closeSublayers'));
await sleep(80);
check('regresión: en Modo Libre la línea cambia a pista continua sin celdas',
  $('#framesViewport').querySelectorAll('.frame-cell').length === 0
  && Boolean($('#framesViewport').querySelector('.free-track')));
check('regresión: la barra de propiedades del Modo Libre aparece', !$('#freeKeyframeBar').hidden);
check('regresión: sin clave seleccionada los campos están inactivos',
  $('#freeKfX').disabled === true && $('#freeKfDelete').disabled === true);
click($('#freeKfAdd'));
await sleep(450);
freeStorage = window.localStorage.getItem('lig-projects-v1') || '';
check('regresión: la clave fraccionaria se agrega en el cursor',
  /"frame":0[,}]/.test(freeStorage), 'sin clave en 0');
{
  // Doble clic en la pista a clientX=305 → t = (305 - 10) / 59 = 5.00f
  const track = $('#framesViewport .free-track');
  const opts = { bubbles: true, pointerId: 140, pointerType: 'mouse', clientX: 305, clientY: 0 };
  track.dispatchEvent(new window.PointerEvent('pointerdown', opts));
  track.dispatchEvent(new window.PointerEvent('pointerup', opts));
  track.dispatchEvent(new window.PointerEvent('pointerdown', opts));
  track.dispatchEvent(new window.PointerEvent('pointerup', opts));
  track.dispatchEvent(new window.MouseEvent('dblclick', opts));
  await sleep(450);
  freeStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: la clave en tiempo libre se crea en la posición exacta',
    freeStorage.includes('"frame":5'), (freeStorage.match(/"frame":[\d.]+/g) || []).join(' | '));
}
{
  // Seleccionar la clave de 5f y editar X: los campos quedan activos.
  const diamond = [...window.document.querySelectorAll('.free-diamond')]
    .find((item) => item.dataset.kfFrame === '5');
  check('regresión: la pista pinta un rombo por clave', Boolean(diamond));
  if (diamond) {
    const dOpts = { bubbles: true, pointerId: 142, pointerType: 'mouse', clientX: 305, clientY: 0 };
    diamond.dispatchEvent(new window.PointerEvent('pointerdown', dOpts));
    diamond.dispatchEvent(new window.PointerEvent('pointerup', dOpts));
  }
  await sleep(80);
  check('regresión: al seleccionar una clave se activan los campos',
    $('#freeKfX').disabled === false && $('#freeKfDelete').disabled === false);
  $('#freeKfX').value = '200';
  $('#freeKfX').dispatchEvent(new window.Event('input', { bubbles: true }));
  $('#freeKfX').dispatchEvent(new window.Event('change', { bubbles: true }));
  $('#freeKfEase').value = 'easeInOut';
  $('#freeKfEase').dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(450);
  freeStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: editar la clave guarda la posición y el suavizado',
    freeStorage.includes('"x":200') && freeStorage.includes('"ease":"easeInOut"'),
    `${freeStorage.includes('"x":200') ? 'x ok' : 'sin x'} · ${freeStorage.includes('"ease":"easeInOut"') ? 'ease ok' : 'sin ease'}`);
}
{
  // Interpolación: el cursor en 0f y en 5f deben producir transforms distintos.
  const track = $('#framesViewport .free-track');
  const opts = (clientX) => ({ bubbles: true, pointerId: 141, pointerType: 'mouse', clientX, clientY: 0 });
  track.dispatchEvent(new window.PointerEvent('pointerdown', opts(11)));
  track.dispatchEvent(new window.PointerEvent('pointerup', opts(11)));
  await sleep(120);
  const transformStart = $('#artCanvas').style.transform;
  track.dispatchEvent(new window.PointerEvent('pointerdown', opts(305)));
  track.dispatchEvent(new window.PointerEvent('pointerup', opts(305)));
  await sleep(120);
  const transformEnd = $('#artCanvas').style.transform;
  check('regresión: el cursor en posiciones distintas interpola la transformación',
    Boolean(transformStart) && Boolean(transformEnd) && transformStart !== transformEnd
    && transformStart.includes('0.6') && transformEnd.includes('200'),
    `start="${transformStart}" end="${transformEnd}"`);
  check('regresión: el estado del tiempo refleja el Modo Libre',
    /Modo Libre/.test($('#frameStatus').textContent) && /\d+\.\d+s/.test($('#frameStatus').textContent),
    $('#frameStatus').textContent);
}
{
  // Reproducción: el cabezal avanza en tiempo continuo sobre la pista libre.
  click($('#playBtn'));
  await sleep(420);
  const statusDuringPlayback = $('#frameStatus').textContent;
  click($('#playBtn'));
  await sleep(120);
  const playbackTime = statusDuringPlayback.match(/(\d+\.\d+)s/);
  check('regresión: reproducir en Modo Libre mueve el tiempo continuo',
    /Modo Libre/.test(statusDuringPlayback) && Boolean(playbackTime) && Number(playbackTime[1]) > 0,
    statusDuringPlayback);
}
{
  // Quitar la clave de 5f desde la propia barra.
  const diamond = [...window.document.querySelectorAll('.free-diamond')]
    .find((item) => item.dataset.kfFrame === '5');
  if (diamond) {
    const dOpts = { bubbles: true, pointerId: 143, pointerType: 'mouse', clientX: 305, clientY: 0 };
    diamond.dispatchEvent(new window.PointerEvent('pointerdown', dOpts));
    diamond.dispatchEvent(new window.PointerEvent('pointerup', dOpts));
  }
  await sleep(80);
  click($('#freeKfDelete'));
  await sleep(450);
  freeStorage = window.localStorage.getItem('lig-projects-v1') || '';
  check('regresión: la barra elimina la clave seleccionada',
    !freeStorage.includes('"frame":5'), (freeStorage.match(/"frame":[\d.]+/g) || []).join(' | '));
}
{
  // Volver a Frame by Frame: la pista recupera las celdas y el modo queda en la capa.
  click($('#sublayersBtn'));
  await sleep(100);
  const modeSwitch = $('#sublayersList .sublayer-card.selected .sublayer-mode-switch');
  if (modeSwitch) click(modeSwitch.querySelector('[data-layer-mode="frames"]'));
  await sleep(450);
  freeStorage = window.localStorage.getItem('lig-projects-v1') || '';
  click($('#closeSublayers'));
  await sleep(80);
  check('regresión: volver a Frame by Frame restaura las celdas',
    !freeStorage.includes('"animationMode":"free"')
    && $('#framesViewport').querySelectorAll('.frame-cell').length > 0
    && $('#freeKeyframeBar').hidden === true);
}

check('sin errores de ejecución en consola', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log(problems.length ? `\nPROBLEMAS: ${problems.join(' | ')}` : '\nTODO OK');
process.exit(problems.length ? 1 : 0);
