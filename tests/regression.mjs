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
    const makeCtx = (canvas) => {
      canvas.__draws = [];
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
        drawImage(source, ...rest) { canvas.__draws.push({ type: 'drawImage', source }); },
        clearRect() { canvas.__draws.push({ type: 'clearRect' }); },
      };
      return new Proxy(target, {
        get(t, prop) {
          if (prop in t) return t[prop];
          if (typeof prop === 'symbol') return undefined;
          return () => {};
        },
        set(t, prop, value) { t[prop] = value; return true; },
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

check('sin errores de ejecución en consola', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log(problems.length ? `\nPROBLEMAS: ${problems.join(' | ')}` : '\nTODO OK');
process.exit(problems.length ? 1 : 0);
