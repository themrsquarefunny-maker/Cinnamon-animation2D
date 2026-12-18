import type { RigMeshGeometry, RigPosition, RigidPiece } from './model';

type Triangle = [RigPosition, RigPosition, RigPosition];

function affineForTriangle(source: Triangle, destination: Triangle) {
  const [s0, s1, s2] = source;
  const [d0, d1, d2] = destination;
  const denominator = s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
  if (Math.abs(denominator) < 0.000001) return null;
  return {
    a: (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / denominator,
    b: (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / denominator,
    c: (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / denominator,
    d: (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / denominator,
    e: (d0.x * (s1.x * s2.y - s2.x * s1.y)
      + d1.x * (s2.x * s0.y - s0.x * s2.y)
      + d2.x * (s0.x * s1.y - s1.x * s0.y)) / denominator,
    f: (d0.y * (s1.x * s2.y - s2.x * s1.y)
      + d1.y * (s2.x * s0.y - s0.x * s2.y)
      + d2.y * (s0.x * s1.y - s1.x * s0.y)) / denominator,
  };
}

/**
 * Draw a computed mesh from an offscreen source. Every triangle gets the exact
 * affine map between its source and destination vertices. The source canvas is
 * only read; original animation frames are never used as a render target here.
 */
export function drawMeshGeometry(
  context: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  geometry: RigMeshGeometry,
): number {
  let drawn = 0;
  context.save();
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  geometry.triangles.forEach(([aIndex, bIndex, cIndex]) => {
    const source = [geometry.vertices[aIndex], geometry.vertices[bIndex], geometry.vertices[cIndex]];
    if (source.some((vertex) => !vertex)) return;
    const sourceTriangle = source.map((vertex) => vertex.source) as Triangle;
    const destinationTriangle = source.map((vertex) => vertex.destination) as Triangle;
    const affine = affineForTriangle(sourceTriangle, destinationTriangle);
    if (!affine) return;
    context.save();
    context.beginPath();
    context.moveTo(destinationTriangle[0].x, destinationTriangle[0].y);
    context.lineTo(destinationTriangle[1].x, destinationTriangle[1].y);
    context.lineTo(destinationTriangle[2].x, destinationTriangle[2].y);
    context.closePath();
    context.clip();
    context.transform(affine.a, affine.b, affine.c, affine.d, affine.e, affine.f);
    context.drawImage(sourceCanvas, 0, 0);
    context.restore();
    drawn += 1;
  });
  context.restore();
  return drawn;
}

function clipHalfPlane(polygon: RigPosition[], a: RigPosition, b: RigPosition): RigPosition[] {
  // Keep the side closer to a than b: (b-a)·p <= (|b|²-|a|²)/2.
  const nx = b.x - a.x;
  const ny = b.y - a.y;
  const limit = (b.x * b.x + b.y * b.y - a.x * a.x - a.y * a.y) / 2;
  const distance = (point: RigPosition) => nx * point.x + ny * point.y - limit;
  const result: RigPosition[] = [];
  polygon.forEach((current, index) => {
    const next = polygon[(index + 1) % polygon.length];
    const currentDistance = distance(current);
    const nextDistance = distance(next);
    const currentInside = currentDistance <= 0.000001;
    const nextInside = nextDistance <= 0.000001;
    if (currentInside) result.push(current);
    if (currentInside !== nextInside) {
      const progress = currentDistance / (currentDistance - nextDistance);
      result.push({
        x: current.x + (next.x - current.x) * progress,
        y: current.y + (next.y - current.y) * progress,
      });
    }
  });
  return result;
}

/** Rest-pose regions used to keep every rigid branch free of scale/shear. */
export function rigidVoronoiCells(pieces: RigidPiece[], width: number, height: number): Record<string, RigPosition[]> {
  const cells: Record<string, RigPosition[]> = {};
  pieces.forEach((piece, index) => {
    let polygon = [
      { x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height },
    ];
    const duplicate = pieces.slice(0, index).find((other) => Math.hypot(
      other.pivot.x - piece.pivot.x, other.pivot.y - piece.pivot.y,
    ) < 0.000001);
    if (duplicate) {
      cells[piece.pointId] = [];
      return;
    }
    pieces.forEach((other, otherIndex) => {
      if (otherIndex === index || !polygon.length) return;
      if (Math.hypot(other.pivot.x - piece.pivot.x, other.pivot.y - piece.pivot.y) < 0.000001) return;
      polygon = clipHalfPlane(polygon, piece.pivot, other.pivot);
    });
    cells[piece.pointId] = polygon;
  });
  return cells;
}

/** Draw independent rigid regions from a read-only, already transformed copy. */
export function drawRigidGeometry(
  context: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  pieces: RigidPiece[],
  width: number,
  height: number,
): number {
  const cells = rigidVoronoiCells(pieces, width, height);
  let drawn = 0;
  context.save();
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  pieces.forEach((piece) => {
    const polygon = cells[piece.pointId] || [];
    if (polygon.length < 3) return;
    context.save();
    context.beginPath();
    context.moveTo(polygon[0].x, polygon[0].y);
    polygon.slice(1).forEach((point) => context.lineTo(point.x, point.y));
    context.closePath();
    context.clip();
    context.translate(piece.currentPivot.x, piece.currentPivot.y);
    context.rotate(piece.rotation * Math.PI / 180);
    context.translate(-piece.pivot.x, -piece.pivot.y);
    context.drawImage(sourceCanvas, 0, 0, width, height);
    context.restore();
    drawn += 1;
  });
  context.restore();
  return drawn;
}
