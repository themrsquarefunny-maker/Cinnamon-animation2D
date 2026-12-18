/**
 * Validación mínima y sin dependencias de un archivo MP4 generado por el
 * editor. Sirve para garantizar que nunca se entrega un archivo con extensión
 * .mp4 cuyo contenido sea otra cosa (por ejemplo un PNG).
 *
 * No decodifica vídeo: recorre las cajas ISO-BMFF de primer y segundo nivel
 * (ftyp, moov, trak, mvhd, hdlr) que cualquier reproductor necesita para
 * reconocer el archivo.
 */

export type Mp4Probe = {
  isMp4: boolean;
  brand: string;
  hasVideoTrack: boolean;
  durationSeconds: number;
  timescale: number;
  durationTicks: number;
  reason: string;
};

const EMPTY_PROBE: Mp4Probe = {
  isMp4: false,
  brand: '',
  hasVideoTrack: false,
  durationSeconds: 0,
  timescale: 0,
  durationTicks: 0,
  reason: 'sin datos',
};

function readAscii(bytes: Uint8Array, offset: number, length: number) {
  if (offset < 0 || offset + length > bytes.length) return '';
  let text = '';
  for (let index = 0; index < length; index += 1) text += String.fromCharCode(bytes[offset + index]);
  return text;
}

function readUint32(bytes: Uint8Array, offset: number) {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return ((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
}

type Box = { type: string; start: number; end: number; contentStart: number };

function readBoxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const boxes: Box[] = [];
  let offset = from;
  while (offset + 8 <= to) {
    let size = readUint32(bytes, offset);
    const type = readAscii(bytes, offset + 4, 4);
    let header = 8;
    if (size === 1) {
      // Caja de 64 bits: usamos solo la parte baja, suficiente para <4 GB.
      const high = readUint32(bytes, offset + 8);
      const low = readUint32(bytes, offset + 12);
      size = high === 0 ? low : Number.MAX_SAFE_INTEGER;
      header = 16;
    } else if (size === 0) {
      size = to - offset;
    }
    if (!type || size < header) break;
    const end = Math.min(to, offset + size);
    boxes.push({ type, start: offset, end, contentStart: offset + header });
    if (end <= offset) break;
    offset = end;
  }
  return boxes;
}

function findHandlerType(bytes: Uint8Array, box: Box, depth = 0): string {
  const children = readBoxes(bytes, box.contentStart, box.end);
  const handler = children.find((item) => item.type === 'hdlr');
  if (handler) return readAscii(bytes, handler.contentStart + 8, 4);
  if (depth >= 3) return '';
  for (const child of children) {
    if (!['mdia', 'minf', 'trak'].includes(child.type)) continue;
    const nested = findHandlerType(bytes, child, depth + 1);
    if (nested) return nested;
  }
  return '';
}

function parseMovieHeader(bytes: Uint8Array, contentStart: number) {
  // mvhd: version(1) flags(3) [creation/modification] timescale duration
  const version = bytes[contentStart];
  if (version === 1) {
    const timescale = readUint32(bytes, contentStart + 20);
    const high = readUint32(bytes, contentStart + 24);
    const low = readUint32(bytes, contentStart + 28);
    const duration = high === 0 ? low : high * 0x100000000 + low;
    return { timescale, duration };
  }
  const timescale = readUint32(bytes, contentStart + 12);
  const duration = readUint32(bytes, contentStart + 16);
  return { timescale, duration };
}

export function probeMp4(input: ArrayBuffer | Uint8Array | null | undefined): Mp4Probe {
  if (!input) return EMPTY_PROBE;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 16) return { ...EMPTY_PROBE, reason: 'archivo demasiado corto' };

  const topLevel = readBoxes(bytes, 0, bytes.length);
  const ftyp = topLevel.find((box) => box.type === 'ftyp');
  if (!ftyp) {
    return {
      ...EMPTY_PROBE,
      brand: readAscii(bytes, 8, 4),
      reason: 'falta la caja ftyp (no es un MP4)',
    };
  }
  const brand = readAscii(bytes, ftyp.contentStart, 4);
  const moov = topLevel.find((box) => box.type === 'moov');
  if (!moov) return { ...EMPTY_PROBE, brand, reason: 'falta moov' };

  let durationSeconds = 0;
  let timescale = 0;
  let durationTicks = 0;
  let hasVideoTrack = false;

  const movieChildren = readBoxes(bytes, moov.contentStart, moov.end);
  for (const child of movieChildren) {
    if (child.type === 'mvhd') {
      const header = parseMovieHeader(bytes, child.contentStart);
      timescale = header.timescale;
      durationTicks = header.duration;
      if (timescale > 0) durationSeconds = durationTicks / timescale;
    }
    if (child.type === 'trak') {
      // hdlr suele vivir en trak/mdia/hdlr, no en el primer nivel.
      if (findHandlerType(bytes, child) === 'vide') hasVideoTrack = true;
    }
  }

  const isMp4 = Boolean(brand) && durationSeconds > 0 && hasVideoTrack;
  return {
    isMp4,
    brand,
    hasVideoTrack,
    durationSeconds,
    timescale,
    durationTicks,
    reason: isMp4
      ? ''
      : !hasVideoTrack ? 'sin pista de vídeo' : (durationSeconds > 0 ? '' : 'duración desconocida'),
  };
}

/** Lanza un error claro si el contenido no es un MP4 reproducible. */
export function assertPlayableMp4(input: ArrayBuffer | Uint8Array, expectedFrames: number, fps: number): Mp4Probe {
  const probe = probeMp4(input);
  if (!probe.isMp4) throw new Error(`El archivo generado no es un MP4 válido: ${probe.reason}`);
  const expectedSeconds = Math.max(1, expectedFrames) / Math.max(1, fps);
  const tolerance = Math.max(0.25, 2 / Math.max(1, fps));
  if (Math.abs(probe.durationSeconds - expectedSeconds) > tolerance) {
    throw new Error(`El MP4 dura ${probe.durationSeconds.toFixed(2)} s y se esperaban ${expectedSeconds.toFixed(2)} s`);
  }
  return probe;
}
