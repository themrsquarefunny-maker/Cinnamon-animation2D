// Arranque desde un proyecto 0.7 legacy real en localStorage: solo bones[] y
// bind.boneId, sin rig. Debe cargar, migrar de forma aditiva y conservar el original.
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = readFileSync('dist-test/index.html', 'utf8').replace(/<script[^>]*src="\/?assets?[^\"]*"[^>]*><\/script>/g, '');
const bundle = readFileSync('dist-test/bundle.js', 'utf8');
const frame = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAYAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAgKHidcAAAAASUVORK5CYII=';
const legacyClip = {
  id: 'clip-old', name: 'Clip legacy', type: 'animation',
  frames: [frame], frameDurations: [1], frameDurationSeconds: [1 / 12],
  current: 0, duration: 1, start: 0, startSeconds: 0, durationSeconds: 1 / 12, layer: 1,
  baseSublayerId: 'layer-old', activeSublayerId: 'layer-old',
  bones: [{ id: 'bone-old', name: 'Hueso antiguo', parent: '', x: 320, y: 240, ox: 0, oy: 0, angle: -90, length: 110 }],
  sublayers: [{
    id: 'layer-old', name: 'Capa antigua', type: 'animation', current: 0,
    visible: true, locked: false, opacity: 1, keyframes: [], bind: { boneId: 'bone-old' },
  }],
};
const legacyProject = {
  id: 'project-old', name: 'Proyecto antiguo', width: 1280, height: 720, fps: 12,
  current: 0, fillTolerance: 18, stretchFrameEnabled: false, frames: [frame], clips: [legacyClip],
  activeClipId: 'clip-old', activeSublayerId: 'layer-old', updatedAt: 1,
};
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error) => errors.push(error.message));
virtualConsole.on('error', (...args) => errors.push(args.join(' ')));

const dom = new JSDOM(html, {
  url: 'http://localhost/',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole,
  beforeParse(window) {
    window.localStorage.setItem('lig-projects-v1', JSON.stringify({
      activeProjectId: 'project-old', projects: [legacyProject], resourceGroups: [],
    }));
    const gradient = { addColorStop() {} };
    window.HTMLCanvasElement.prototype.getContext = function getContext() {
      if (this.__ctx) return this.__ctx;
      const target = {
        canvas: this,
        getImageData: (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
        createImageData: (w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
        createLinearGradient: () => gradient,
        createRadialGradient: () => gradient,
        createPattern: () => ({}),
        measureText: () => ({ width: 10 }),
        isPointInPath: () => false,
        isPointInStroke: () => false,
        getLineDash: () => [],
      };
      this.__ctx = new Proxy(target, {
        get(object, property) {
          if (property in object) return object[property];
          if (typeof property === 'symbol') return undefined;
          return () => {};
        },
        set(object, property, value) { object[property] = value; return true; },
      });
      return this.__ctx;
    };
    window.HTMLCanvasElement.prototype.toDataURL = () => frame;
    window.HTMLCanvasElement.prototype.toBlob = (callback) => callback(new window.Blob([], { type: 'image/png' }));
    class FakeImage {
      constructor() {
        this.naturalWidth = 1280;
        this.naturalHeight = 720;
        this.complete = false;
        this.listeners = new Map();
      }
      set src(value) {
        this._src = value;
        setTimeout(() => {
          this.complete = true;
          this.onload?.();
          (this.listeners.get('load') || []).forEach((listener) => listener());
        }, 0);
      }
      get src() { return this._src; }
      addEventListener(type, listener) {
        const listeners = this.listeners.get(type) || [];
        listeners.push(listener);
        this.listeners.set(type, listeners);
      }
      decode() { return Promise.resolve(); }
    }
    window.Image = FakeImage;
    window.URL.createObjectURL = () => 'blob:legacy-rig';
    window.URL.revokeObjectURL = () => {};
    window.HTMLMediaElement.prototype.play = () => Promise.resolve();
    window.HTMLMediaElement.prototype.pause = () => {};
    window.HTMLAnchorElement.prototype.click = () => {};
    window.fetch = async () => ({ blob: async () => new window.Blob(['ok']) });
    window.AudioContext = class {
      constructor() { this.state = 'running'; this.destination = {}; }
      decodeAudioData() { return Promise.resolve({}); }
      createBufferSource() { return { connect() {}, start() {}, stop() {}, buffer: null }; }
      close() { return Promise.resolve(); }
    };
  },
});

const { window } = dom;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const $ = (selector) => window.document.querySelector(selector);
const click = (element) => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const problems = [];
const check = (label, condition, extra = '') => {
  console.log(`${condition ? 'PASS' : 'FAIL'} · ${label}${extra ? ` → ${extra}` : ''}`);
  if (!condition) problems.push(label);
};

window.eval(bundle);
await sleep(650);
check('carga legacy: el proyecto antiguo aparece sin conversión manual',
  !$('#projectsModal').hidden && $('.project-card-main')?.textContent.includes('Proyecto antiguo'));
click($('.project-card-main'));
await sleep(700);
click($('#editClipFramesBtn'));
await sleep(300);
click($('#modeBonesBtn'));
await sleep(80);
click($('#bonesFab'));
await sleep(80);
click($('#openPointRigBtn'));
await sleep(140);
{
  const snapshot = window.CinnamonRigBridge.getSnapshot();
  const binding = snapshot.layers[0]?.binding;
  const root = snapshot.points.find((point) => point.legacyPart === 'root');
  const tip = snapshot.points.find((point) => point.legacyPart === 'tip');
  check('carga legacy: bones[] se convierte en inicio/fin conectados',
    snapshot.points.length === 2 && snapshot.connections.length === 1 && Boolean(root && tip)
      && root.role === 'pivot' && tip.role === 'end',
    `${snapshot.points.length} puntos/${snapshot.connections.length} conexión`);
  check('carga legacy: bind.boneId se adapta a varios puntos sin duplicar la capa',
    snapshot.layers.length === 1 && binding?.pointIds.length === 2 && binding.primaryPointId === root?.id
      && snapshot.layers[0].legacyBoneId === 'bone-old',
    JSON.stringify(binding));
}
click($('#pointRigClose'));
await sleep(60);
click($('#bonesFab'));
await sleep(60);
click($('#openPointRigBtn'));
await sleep(120);
check('carga legacy: reabrir es idempotente',
  window.CinnamonRigBridge.getSnapshot().points.length === 2
    && window.CinnamonRigBridge.getSnapshot().layers[0].binding.pointIds.length === 2);

await sleep(450);
const stored = JSON.parse(window.localStorage.getItem('lig-projects-v1') || '{}');
const storedClip = stored.projects?.[0]?.clips?.[0];
check('carga legacy: se conservan clave, hueso, bind y fotograma original',
  Boolean(storedClip?.rig) && storedClip.bones?.[0]?.id === 'bone-old'
    && storedClip.sublayers?.[0]?.bind?.boneId === 'bone-old' && storedClip.frames?.[0] === frame,
  'lig-projects-v1');
window.CinnamonRigBridge.translate(8, 0);
await sleep(450);
const posedStored = JSON.parse(window.localStorage.getItem('lig-projects-v1') || '{}');
const posedClip = posedStored.projects?.[0]?.clips?.[0];
check('carga legacy: al posar con el nuevo rig se retira solo el bind activo anticuado',
  window.CinnamonRigBridge.getSnapshot().layers[0].legacyBoneId === ''
    && posedClip?.sublayers?.[0]?.bind === undefined && posedClip?.bones?.[0]?.id === 'bone-old'
    && posedClip?.rig?.poses?.length > 0 && posedClip?.rig?.points?.length === 2,
  'sin doble transformación; bones y rig conservados');
check('carga legacy: sin errores de ejecución', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log(problems.length ? `\nPROBLEMAS: ${problems.join(' | ')}` : '\nLEGACY LOAD OK');
process.exit(problems.length ? 1 : 0);
