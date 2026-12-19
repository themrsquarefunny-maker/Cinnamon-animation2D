export type RigPointRole = 'pivot' | 'joint' | 'end';
export type RigLayerMode = 'rigid' | 'deform';

export interface RigPosition {
  x: number;
  y: number;
}

export interface RigPoint extends RigPosition {
  id: string;
  name: string;
  role: RigPointRole;
  legacyBoneId?: string;
  legacyPart?: 'root' | 'tip';
}

export interface RigConnection {
  id: string;
  from: string;
  to: string;
}

export interface RigMesh {
  columns: number;
  rows: number;
  pointIds: string[];
}

export interface RigLayerBinding {
  layerId: string;
  pointIds: string[];
  primaryPointId: string;
  mode: RigLayerMode;
  mesh: RigMesh;
}

export interface RigPose {
  frame: number;
  positions: Record<string, RigPosition>;
}

export interface ClipRig {
  version: 1;
  points: RigPoint[];
  connections: RigConnection[];
  layers: RigLayerBinding[];
  poses: RigPose[];
}

export interface LegacyBone {
  id: string;
  name?: string;
  parent?: string;
  x?: number;
  y?: number;
  ox?: number;
  oy?: number;
  angle?: number;
  length?: number;
}

export interface RigLayerLike {
  id: string;
  name?: string;
  bind?: { boneId?: string };
}

export interface LayerTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity?: number;
}

export interface RigidTransform {
  pivot: RigPosition;
  currentPivot: RigPosition;
  rotation: number;
  referencePointId: string;
}

export interface RigidPiece extends RigidTransform {
  pointId: string;
}

export interface MeshVertex {
  source: RigPosition;
  destination: RigPosition;
}

export interface RigMeshGeometry {
  vertices: MeshVertex[];
  triangles: Array<[number, number, number]>;
  columns: number;
  rows: number;
}

export const RIG_CHANGE_EVENT = 'cinnamon:rig-change';
export const RIG_VISIBILITY_EVENT = 'cinnamon:rig-visibility';
export const MAX_RIG_POINTS = 256;
export const MAX_RIG_POSES = 2400;

const ROLE_VALUES = new Set<RigPointRole>(['pivot', 'joint', 'end']);
const EPSILON = 0.0001;

export function rigId(prefix = 'point'): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `${prefix}-${uuid || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`}`;
}

function finite(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function cleanPosition(value: unknown): RigPosition {
  const candidate = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    x: clamp(finite(candidate.x), -8000, 12000),
    y: clamp(finite(candidate.y), -8000, 12000),
  };
}

export function emptyRig(): ClipRig {
  return { version: 1, points: [], connections: [], layers: [], poses: [] };
}

export function cloneRig(rig: ClipRig): ClipRig {
  return {
    version: 1,
    points: rig.points.map((point) => ({ ...point })),
    connections: rig.connections.map((connection) => ({ ...connection })),
    layers: rig.layers.map((layer) => ({
      ...layer,
      pointIds: [...layer.pointIds],
      mesh: { ...layer.mesh, pointIds: [...layer.mesh.pointIds] },
    })),
    poses: rig.poses.map((pose) => ({
      frame: pose.frame,
      positions: Object.fromEntries(Object.entries(pose.positions).map(([id, position]) => [id, { ...position }])),
    })),
  };
}

export function transformPoint(point: RigPosition, transform: LayerTransform, width: number, height: number): RigPosition {
  const radians = finite(transform.rotation) * Math.PI / 180;
  const scale = finite(transform.scale, 1) || 1;
  const x = point.x - width / 2;
  const y = point.y - height / 2;
  return {
    x: width / 2 + finite(transform.x) + scale * (x * Math.cos(radians) - y * Math.sin(radians)),
    y: height / 2 + finite(transform.y) + scale * (x * Math.sin(radians) + y * Math.cos(radians)),
  };
}

export function pointLayerIds(rig: ClipRig, pointId: string): string[] {
  return rig.layers.filter((layer) => layer.pointIds.includes(pointId)).map((layer) => layer.layerId);
}

export function layerBinding(rig: ClipRig, layerId: string): RigLayerBinding | undefined {
  return rig.layers.find((layer) => layer.layerId === layerId);
}

export function ensureLayerBinding(rig: ClipRig, layerId: string): RigLayerBinding {
  const existing = layerBinding(rig, layerId);
  if (existing) return existing;
  const created: RigLayerBinding = {
    layerId,
    pointIds: [],
    primaryPointId: '',
    mode: 'rigid',
    mesh: { columns: 6, rows: 6, pointIds: [] },
  };
  rig.layers.push(created);
  return created;
}

export function setPointAssociation(rig: ClipRig, layerId: string, pointId: string, associated: boolean): boolean {
  if (!rig.points.some((point) => point.id === pointId)) return false;
  const binding = ensureLayerBinding(rig, layerId);
  const exists = binding.pointIds.includes(pointId);
  if (associated && !exists) {
    binding.pointIds.push(pointId);
    if (!binding.primaryPointId) binding.primaryPointId = pointId;
  } else if (!associated && exists) {
    binding.pointIds = binding.pointIds.filter((id) => id !== pointId);
    binding.mesh.pointIds = binding.mesh.pointIds.filter((id) => id !== pointId);
    if (binding.primaryPointId === pointId) binding.primaryPointId = binding.pointIds[0] || '';
  }
  if (associated && !binding.mesh.pointIds.includes(pointId) && binding.mesh.pointIds.length < 16) {
    binding.mesh.pointIds.push(pointId);
  }
  return exists !== associated;
}

export function setPrimaryPoint(rig: ClipRig, layerId: string, pointId: string): boolean {
  const binding = layerBinding(rig, layerId);
  if (!binding?.pointIds.includes(pointId)) return false;
  binding.primaryPointId = pointId;
  return true;
}

export function setLayerMode(rig: ClipRig, layerId: string, mode: RigLayerMode): RigLayerBinding {
  const binding = ensureLayerBinding(rig, layerId);
  binding.mode = mode === 'deform' ? 'deform' : 'rigid';
  binding.mesh.pointIds = binding.pointIds.slice(0, 16);
  return binding;
}

export function setMeshResolution(rig: ClipRig, layerId: string, columns: number, rows: number): RigLayerBinding {
  const binding = ensureLayerBinding(rig, layerId);
  binding.mesh.columns = Math.round(clamp(finite(columns, 6), 2, 16));
  binding.mesh.rows = Math.round(clamp(finite(rows, 6), 2, 16));
  return binding;
}

export function addRigPoint(rig: ClipRig, point: Partial<RigPoint> & RigPosition): RigPoint | null {
  if (rig.points.length >= MAX_RIG_POINTS) return null;
  const created: RigPoint = {
    id: typeof point.id === 'string' && point.id && !rig.points.some((item) => item.id === point.id) ? point.id : rigId('point'),
    name: String(point.name || `Punto ${rig.points.length + 1}`).slice(0, 60),
    ...cleanPosition(point),
    role: ROLE_VALUES.has(point.role as RigPointRole) ? point.role as RigPointRole : 'joint',
    ...(point.legacyBoneId ? { legacyBoneId: point.legacyBoneId } : {}),
    ...(point.legacyPart ? { legacyPart: point.legacyPart } : {}),
  };
  rig.points.push(created);
  return created;
}

export function removeRigPoint(rig: ClipRig, pointId: string): boolean {
  const exists = rig.points.some((point) => point.id === pointId);
  if (!exists) return false;
  rig.points = rig.points.filter((point) => point.id !== pointId);
  rig.connections = rig.connections.filter((connection) => connection.from !== pointId && connection.to !== pointId);
  rig.layers.forEach((layer) => {
    layer.pointIds = layer.pointIds.filter((id) => id !== pointId);
    layer.mesh.pointIds = layer.mesh.pointIds.filter((id) => id !== pointId);
    if (layer.primaryPointId === pointId) layer.primaryPointId = layer.pointIds[0] || '';
  });
  rig.poses.forEach((pose) => { delete pose.positions[pointId]; });
  return true;
}

function pathExists(rig: ClipRig, from: string, to: string): boolean {
  const pending = [from];
  const visited = new Set<string>();
  while (pending.length) {
    const current = pending.pop() as string;
    if (current === to) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    rig.connections.filter((connection) => connection.from === current).forEach((connection) => pending.push(connection.to));
  }
  return false;
}

export function connectRigPoints(rig: ClipRig, from: string, to: string): RigConnection | null {
  if (from === to || !rig.points.some((point) => point.id === from) || !rig.points.some((point) => point.id === to)) return null;
  if (rig.connections.some((connection) => connection.from === from && connection.to === to)) return null;
  // Directions represent the skeleton hierarchy. Multiple outgoing edges are
  // allowed (branches), but a cycle would make poses ambiguous.
  if (pathExists(rig, to, from)) return null;
  const connection = { id: rigId('connection'), from, to };
  rig.connections.push(connection);
  return connection;
}

export function removeRigConnection(rig: ClipRig, connectionId: string): boolean {
  const previous = rig.connections.length;
  rig.connections = rig.connections.filter((connection) => connection.id !== connectionId);
  return rig.connections.length !== previous;
}

export function insertJointOnConnection(rig: ClipRig, connectionId: string, pointId?: string): RigPoint | null {
  const index = rig.connections.findIndex((connection) => connection.id === connectionId);
  if (index < 0) return null;
  const connection = rig.connections[index];
  const from = rig.points.find((point) => point.id === connection.from);
  const to = rig.points.find((point) => point.id === connection.to);
  if (!from || !to) return null;
  const joint = addRigPoint(rig, {
    id: pointId,
    name: `Articulación ${rig.points.length + 1}`,
    x: (from.x + to.x) / 2,
    y: (from.y + to.y) / 2,
    role: 'joint',
  });
  if (!joint) return null;
  rig.connections.splice(index, 1);
  connectRigPoints(rig, from.id, joint.id);
  connectRigPoints(rig, joint.id, to.id);
  return joint;
}

function normalizedPose(pose: unknown, pointIds: Set<string>): RigPose | null {
  if (!pose || typeof pose !== 'object') return null;
  const candidate = pose as Record<string, unknown>;
  const frame = finite(candidate.frame, -1);
  if (frame < 0 || !candidate.positions || typeof candidate.positions !== 'object') return null;
  const positions: Record<string, RigPosition> = {};
  Object.entries(candidate.positions as Record<string, unknown>).forEach(([id, value]) => {
    if (pointIds.has(id)) positions[id] = cleanPosition(value);
  });
  return { frame: clamp(frame, 0, 100000), positions };
}

function legacyRoot(bone: LegacyBone, bones: LegacyBone[], visiting = new Set<string>()): RigPosition {
  if (visiting.has(bone.id)) return cleanPosition(bone);
  const nextVisiting = new Set(visiting).add(bone.id);
  const parent = bones.find((item) => item.id === bone.parent);
  if (!parent) return cleanPosition(bone);
  const parentRoot = legacyRoot(parent, bones, nextVisiting);
  const radians = finite(parent.angle) * Math.PI / 180;
  const length = Math.max(10, finite(parent.length, 110));
  const parentTip = {
    x: parentRoot.x + Math.cos(radians) * length,
    y: parentRoot.y + Math.sin(radians) * length,
  };
  return { x: parentTip.x + finite(bone.ox), y: parentTip.y + finite(bone.oy) };
}

function legacyTip(bone: LegacyBone, bones: LegacyBone[]): RigPosition {
  const root = legacyRoot(bone, bones);
  const radians = finite(bone.angle) * Math.PI / 180;
  const length = Math.max(10, finite(bone.length, 110));
  return { x: root.x + Math.cos(radians) * length, y: root.y + Math.sin(radians) * length };
}

/**
 * Additive, idempotent migration. The original clip.bones and layer.bind are
 * deliberately left in place for old builds; rig.* is the new point graph.
 */
export function normalizeRig(input: unknown, legacyBones: LegacyBone[] = [], layers: RigLayerLike[] = []): ClipRig {
  const source = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const rig = emptyRig();
  const rawPoints = Array.isArray(source.points) ? source.points.slice(0, MAX_RIG_POINTS) : [];
  const usedIds = new Set<string>();
  rawPoints.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const candidate = raw as Record<string, unknown>;
    let id = typeof candidate.id === 'string' && candidate.id ? candidate.id : rigId('point');
    if (usedIds.has(id)) id = rigId('point');
    usedIds.add(id);
    const role = ROLE_VALUES.has(candidate.role as RigPointRole) ? candidate.role as RigPointRole : 'joint';
    rig.points.push({
      id,
      name: String(candidate.name || `Punto ${index + 1}`).slice(0, 60),
      ...cleanPosition(candidate),
      role,
      ...(typeof candidate.legacyBoneId === 'string' ? { legacyBoneId: candidate.legacyBoneId } : {}),
      ...(candidate.legacyPart === 'root' || candidate.legacyPart === 'tip' ? { legacyPart: candidate.legacyPart } : {}),
    });
  });

  const bones = Array.isArray(legacyBones) ? legacyBones.filter((bone) => bone && typeof bone.id === 'string') : [];
  bones.forEach((bone, index) => {
    if (rig.points.some((point) => point.legacyBoneId === bone.id && point.legacyPart === 'root')) return;
    const rootPosition = legacyRoot(bone, bones);
    const tipPosition = legacyTip(bone, bones);
    const baseId = `legacy-${bone.id}`;
    const root = addRigPoint(rig, {
      id: usedIds.has(`${baseId}-root`) ? undefined : `${baseId}-root`,
      name: `${bone.name || `Hueso ${index + 1}`} · inicio`,
      ...rootPosition,
      role: bone.parent ? 'joint' : 'pivot',
      legacyBoneId: bone.id,
      legacyPart: 'root',
    });
    const tip = addRigPoint(rig, {
      id: usedIds.has(`${baseId}-tip`) ? undefined : `${baseId}-tip`,
      name: `${bone.name || `Hueso ${index + 1}`} · fin`,
      ...tipPosition,
      role: 'end',
      legacyBoneId: bone.id,
      legacyPart: 'tip',
    });
    if (root) usedIds.add(root.id);
    if (tip) usedIds.add(tip.id);
    if (root && tip) connectRigPoints(rig, root.id, tip.id);
  });
  // Connect the migrated hierarchy after all endpoints exist.
  bones.forEach((bone) => {
    if (!bone.parent) return;
    const parentTip = rig.points.find((point) => point.legacyBoneId === bone.parent && point.legacyPart === 'tip');
    const childRoot = rig.points.find((point) => point.legacyBoneId === bone.id && point.legacyPart === 'root');
    if (parentTip && childRoot) connectRigPoints(rig, parentTip.id, childRoot.id);
  });

  const rawConnections = Array.isArray(source.connections) ? source.connections : [];
  const usedConnectionIds = new Set<string>();
  rawConnections.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    const candidate = raw as Record<string, unknown>;
    if (typeof candidate.from !== 'string' || typeof candidate.to !== 'string') return;
    if (!usedIds.has(candidate.from) || !usedIds.has(candidate.to)) return;
    const existing = rig.connections.find((connection) => connection.from === candidate.from && connection.to === candidate.to);
    const connection = existing || connectRigPoints(rig, candidate.from, candidate.to);
    if (connection && typeof candidate.id === 'string' && candidate.id && !usedConnectionIds.has(candidate.id)) {
      connection.id = candidate.id;
      usedConnectionIds.add(candidate.id);
    }
  });

  const validLayerIds = new Set(layers.map((layer) => layer.id));
  const rawLayers = Array.isArray(source.layers) ? source.layers : [];
  const seenLayers = new Set<string>();
  rawLayers.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    const candidate = raw as Record<string, unknown>;
    if (typeof candidate.layerId !== 'string' || !validLayerIds.has(candidate.layerId) || seenLayers.has(candidate.layerId)) return;
    seenLayers.add(candidate.layerId);
    const binding = ensureLayerBinding(rig, candidate.layerId);
    binding.pointIds = (Array.isArray(candidate.pointIds) ? candidate.pointIds : [])
      .filter((id): id is string => typeof id === 'string' && usedIds.has(id))
      .filter((id, index, list) => list.indexOf(id) === index)
      .slice(0, 64);
    binding.primaryPointId = binding.pointIds.includes(String(candidate.primaryPointId))
      ? String(candidate.primaryPointId) : binding.pointIds[0] || '';
    binding.mode = candidate.mode === 'deform' ? 'deform' : 'rigid';
    const mesh = candidate.mesh && typeof candidate.mesh === 'object' ? candidate.mesh as Record<string, unknown> : {};
    binding.mesh = {
      columns: Math.round(clamp(finite(mesh.columns, 6), 2, 16)),
      rows: Math.round(clamp(finite(mesh.rows, 6), 2, 16)),
      pointIds: (Array.isArray(mesh.pointIds) ? mesh.pointIds : binding.pointIds)
        .filter((id): id is string => typeof id === 'string' && binding.pointIds.includes(id))
        .slice(0, 16),
    };
  });

  // Adapt every legacy 1:1 bind to a two-point (root/tip) association. The
  // layer itself is never duplicated, even when several points reference it.
  layers.forEach((layer) => {
    const boneId = layer.bind?.boneId;
    if (!boneId) return;
    const root = rig.points.find((point) => point.legacyBoneId === boneId && point.legacyPart === 'root');
    const tip = rig.points.find((point) => point.legacyBoneId === boneId && point.legacyPart === 'tip');
    if (!root) return;
    const binding = ensureLayerBinding(rig, layer.id);
    [root.id, tip?.id].filter((id): id is string => Boolean(id)).forEach((id) => setPointAssociation(rig, layer.id, id, true));
    if (!binding.primaryPointId) binding.primaryPointId = root.id;
  });

  const pointIds = new Set(rig.points.map((point) => point.id));
  const rawPoses = Array.isArray(source.poses) ? source.poses : [];
  rig.poses = rawPoses.map((pose) => normalizedPose(pose, pointIds)).filter((pose): pose is RigPose => Boolean(pose))
    .sort((a, b) => a.frame - b.frame)
    .slice(0, MAX_RIG_POSES);
  return rig;
}

export function basePositions(rig: ClipRig): Record<string, RigPosition> {
  return Object.fromEntries(rig.points.map((point) => [point.id, { x: point.x, y: point.y }]));
}

function posePositions(rig: ClipRig, pose: RigPose): Record<string, RigPosition> {
  const positions = basePositions(rig);
  Object.entries(pose.positions).forEach(([id, position]) => {
    if (positions[id]) positions[id] = { ...position };
  });
  return positions;
}

export function positionsAtFrame(rig: ClipRig, frame: number): Record<string, RigPosition> {
  const base = basePositions(rig);
  if (!rig.poses.length) return base;
  const poses = [...rig.poses].sort((a, b) => a.frame - b.frame);
  const time = Math.max(0, finite(frame));
  const exact = poses.find((pose) => Math.abs(pose.frame - time) < EPSILON);
  if (exact) return posePositions(rig, exact);
  const nextIndex = poses.findIndex((pose) => pose.frame > time);
  if (nextIndex < 0) return posePositions(rig, poses[poses.length - 1]);
  if (nextIndex === 0) return posePositions(rig, poses[0]);
  const left = poses[nextIndex - 1];
  const right = poses[nextIndex];
  const leftPositions = posePositions(rig, left);
  const rightPositions = posePositions(rig, right);
  const progress = clamp((time - left.frame) / Math.max(EPSILON, right.frame - left.frame), 0, 1);
  return Object.fromEntries(rig.points.map((point) => {
    const a = leftPositions[point.id] || base[point.id];
    const b = rightPositions[point.id] || a;
    return [point.id, { x: a.x + (b.x - a.x) * progress, y: a.y + (b.y - a.y) * progress }];
  }));
}

export function captureRigPose(rig: ClipRig, frame: number): RigPose {
  const time = Math.max(0, finite(frame));
  const positions = positionsAtFrame(rig, time);
  const existing = rig.poses.find((pose) => Math.abs(pose.frame - time) < EPSILON);
  if (existing) {
    existing.positions = positions;
    return existing;
  }
  const pose = { frame: time, positions };
  rig.poses.push(pose);
  rig.poses.sort((a, b) => a.frame - b.frame);
  if (rig.poses.length > MAX_RIG_POSES) rig.poses.splice(0, rig.poses.length - MAX_RIG_POSES);
  return pose;
}

export function writeRigPositions(rig: ClipRig, frame: number, positions: Record<string, RigPosition>): void {
  const pose = captureRigPose(rig, frame);
  Object.entries(positions).forEach(([id, position]) => {
    if (rig.points.some((point) => point.id === id)) pose.positions[id] = cleanPosition(position);
  });
}

export function translateRigPoints(rig: ClipRig, pointIds: string[], delta: RigPosition, frame: number): void {
  const current = positionsAtFrame(rig, frame);
  const next = { ...current };
  new Set(pointIds).forEach((id) => {
    if (!current[id]) return;
    next[id] = { x: current[id].x + finite(delta.x), y: current[id].y + finite(delta.y) };
  });
  writeRigPositions(rig, frame, next);
}

export function rotatePointAround(point: RigPosition, pivot: RigPosition, degrees: number): RigPosition {
  const radians = finite(degrees) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - pivot.x;
  const dy = point.y - pivot.y;
  return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
}

export function rotateRigPoints(rig: ClipRig, pointIds: string[], pivotId: string, degrees: number, frame: number): void {
  const current = positionsAtFrame(rig, frame);
  const pivot = current[pivotId];
  if (!pivot || !Number.isFinite(degrees)) return;
  const next = { ...current };
  new Set(pointIds).forEach((id) => {
    if (current[id]) next[id] = rotatePointAround(current[id], pivot, degrees);
  });
  writeRigPositions(rig, frame, next);
}

/** Directed descendants, including the starting point. Branches may converge. */
export function descendantRigPointIds(rig: ClipRig, pointId: string, allowedIds?: string[]): string[] {
  const allowed = allowedIds ? new Set(allowedIds) : null;
  const visited = new Set<string>();
  const pending = [pointId];
  while (pending.length) {
    const id = pending.pop() as string;
    if (visited.has(id) || (allowed && !allowed.has(id))) continue;
    visited.add(id);
    rig.connections.filter((connection) => connection.from === id).forEach((connection) => pending.push(connection.to));
  }
  return [...visited];
}

/** Move a control without ever scaling a rigid layer or its branches. */
export function moveRigPoint(
  rig: ClipRig,
  pointId: string,
  nextPosition: RigPosition,
  frame: number,
  binding?: RigLayerBinding,
): void {
  const current = positionsAtFrame(rig, frame);
  const point = rig.points.find((item) => item.id === pointId);
  if (!current[pointId] || !point) return;
  if (binding?.mode === 'rigid' && binding.pointIds.includes(pointId) && current[binding.primaryPointId]) {
    const pivot = current[binding.primaryPointId];
    if (pointId === binding.primaryPointId) {
      translateRigPoints(rig, binding.pointIds, {
        x: nextPosition.x - pivot.x,
        y: nextPosition.y - pivot.y,
      }, frame);
      return;
    }
    const parentId = rig.connections.find((connection) => connection.to === pointId
      && binding.pointIds.includes(connection.from))?.from || '';
    const branchIds = descendantRigPointIds(rig, pointId, binding.pointIds);
    // A non-primary root pivot translates only its own branch. Articulations
    // and endpoints rotate their incoming bone around the parent; siblings and
    // ancestors stay fixed and every bone keeps its length.
    if (point.role === 'pivot' && !parentId) {
      translateRigPoints(rig, branchIds, {
        x: nextPosition.x - current[pointId].x,
        y: nextPosition.y - current[pointId].y,
      }, frame);
      return;
    }
    const rotationPivotId = parentId || binding.primaryPointId;
    const rotationPivot = current[rotationPivotId];
    const affectedIds = parentId ? branchIds : binding.pointIds;
    const oldVector = { x: current[pointId].x - rotationPivot.x, y: current[pointId].y - rotationPivot.y };
    const newVector = { x: nextPosition.x - rotationPivot.x, y: nextPosition.y - rotationPivot.y };
    if (Math.hypot(oldVector.x, oldVector.y) < EPSILON || Math.hypot(newVector.x, newVector.y) < EPSILON) return;
    const delta = (Math.atan2(newVector.y, newVector.x) - Math.atan2(oldVector.y, oldVector.x)) * 180 / Math.PI;
    rotateRigPoints(rig, affectedIds, rotationPivotId, delta, frame);
    return;
  }
  writeRigPositions(rig, frame, { ...current, [pointId]: cleanPosition(nextPosition) });
}

function angle(vector: RigPosition): number {
  return Math.atan2(vector.y, vector.x) * 180 / Math.PI;
}

function normalizedDegrees(value: number): number {
  let result = finite(value) % 360;
  if (result > 180) result -= 360;
  if (result < -180) result += 360;
  return result;
}

function mapRigidPoint(point: RigPosition, transform: RigidTransform): RigPosition {
  const rotated = rotatePointAround(point, transform.pivot, transform.rotation);
  return {
    x: rotated.x + transform.currentPivot.x - transform.pivot.x,
    y: rotated.y + transform.currentPivot.y - transform.pivot.y,
  };
}

type RigidCandidate = RigidTransform & { error: number; matches: number; parent: boolean };

function rigidCandidate(
  rig: ClipRig,
  current: Record<string, RigPosition>,
  pointId: string,
  referenceId: string,
  evaluatedIds: string[],
): RigidCandidate {
  const point = rig.points.find((item) => item.id === pointId) as RigPoint;
  const reference = referenceId ? rig.points.find((item) => item.id === referenceId) : null;
  const currentPivot = current[pointId];
  const currentReference = referenceId ? current[referenceId] : null;
  let rotation = 0;
  if (reference && currentReference
    && Math.hypot(reference.x - point.x, reference.y - point.y) > EPSILON
    && Math.hypot(currentReference.x - currentPivot.x, currentReference.y - currentPivot.y) > EPSILON) {
    rotation = normalizedDegrees(angle({ x: currentReference.x - currentPivot.x, y: currentReference.y - currentPivot.y })
      - angle({ x: reference.x - point.x, y: reference.y - point.y }));
  }
  const transform: RigidTransform = {
    pivot: { x: point.x, y: point.y },
    currentPivot: { ...currentPivot },
    rotation,
    referencePointId: referenceId,
  };
  let error = 0;
  let matches = 0;
  evaluatedIds.forEach((id) => {
    const rest = rig.points.find((item) => item.id === id);
    if (!rest || !current[id]) return;
    const residual = Math.hypot(mapRigidPoint(rest, transform).x - current[id].x,
      mapRigidPoint(rest, transform).y - current[id].y);
    error += residual;
    if (residual <= 0.05) matches += 1;
  });
  const parent = rig.connections.some((connection) => connection.from === referenceId && connection.to === pointId);
  return { ...transform, error, matches, parent };
}

function bestRigidCandidate(candidates: RigidCandidate[]): RigidCandidate | null {
  return [...candidates].sort((a, b) => b.matches - a.matches
    || Number(b.parent) - Number(a.parent)
    || a.error - b.error
    || Math.abs(a.rotation) - Math.abs(b.rotation)
    || a.referencePointId.localeCompare(b.referencePointId))[0] || null;
}

/**
 * A single similarity without scale, returned only when it maps every point in
 * the binding. Non-linear branch poses return null and use computeRigidPieces.
 */
export function computeRigidTransform(rig: ClipRig, binding: RigLayerBinding, frame: number): RigidTransform | null {
  const primary = rig.points.find((point) => point.id === binding.primaryPointId);
  const ids = binding.pointIds.filter((id) => rig.points.some((point) => point.id === id));
  if (!primary || !ids.includes(primary.id)) return null;
  const current = positionsAtFrame(rig, frame);
  if (!current[primary.id] || ids.some((id) => !current[id])) return null;
  const candidates = [
    rigidCandidate(rig, current, primary.id, '', ids),
    ...ids.filter((id) => id !== primary.id).map((id) => rigidCandidate(rig, current, primary.id, id, ids)),
  ];
  const best = bestRigidCandidate(candidates);
  if (!best || best.matches !== ids.length) return null;
  const translated = Math.hypot(best.currentPivot.x - best.pivot.x, best.currentPivot.y - best.pivot.y) > EPSILON;
  if (!translated && Math.abs(best.rotation) < EPSILON) return null;
  return {
    pivot: best.pivot,
    currentPivot: best.currentPivot,
    rotation: best.rotation,
    referencePointId: best.referencePointId,
  };
}

/**
 * Local rotation+translation for every point. The renderer clips these pieces
 * to rest-pose Voronoi regions, so independent branches never introduce scale.
 */
export function computeRigidPieces(rig: ClipRig, binding: RigLayerBinding, frame: number): RigidPiece[] {
  const ids = binding.pointIds.filter((id) => rig.points.some((point) => point.id === id));
  const current = positionsAtFrame(rig, frame);
  return ids.filter((id) => current[id]).map((pointId) => {
    const rest = rig.points.find((point) => point.id === pointId) as RigPoint;
    const neighbors = rig.connections.flatMap((connection) => {
      if (connection.from === pointId && ids.includes(connection.to)) return [connection.to];
      if (connection.to === pointId && ids.includes(connection.from)) return [connection.from];
      return [];
    });
    const evaluatedIds = [...new Set([pointId, ...neighbors])];
    const best = bestRigidCandidate([
      rigidCandidate(rig, current, pointId, '', evaluatedIds),
      ...neighbors.map((id) => rigidCandidate(rig, current, pointId, id, evaluatedIds)),
    ]);
    return {
      pointId,
      pivot: best?.pivot || { x: rest.x, y: rest.y },
      currentPivot: best?.currentPivot || { ...current[pointId] },
      rotation: best?.rotation || 0,
      referencePointId: best?.referencePointId || '',
    };
  });
}

function interpolatedDisplacement(
  source: RigPosition,
  controls: Array<{ source: RigPosition; delta: RigPosition }>,
): RigPosition {
  let totalWeight = 0;
  let x = 0;
  let y = 0;
  for (const control of controls) {
    const distance = Math.hypot(source.x - control.source.x, source.y - control.source.y);
    if (distance < 0.001) return { ...control.delta };
    const weight = 1 / Math.max(0.0001, distance * distance);
    totalWeight += weight;
    x += control.delta.x * weight;
    y += control.delta.y * weight;
  }
  return totalWeight ? { x: x / totalWeight, y: y / totalWeight } : { x: 0, y: 0 };
}

/**
 * Inverse-distance interpolation over a regular triangle mesh. Source pixels
 * are read from an offscreen, already transformed copy; this function only
 * computes geometry and never mutates a layer frame.
 */
export function computeMeshGeometry(
  rig: ClipRig,
  binding: RigLayerBinding,
  frame: number,
  width: number,
  height: number,
  baseTransform: LayerTransform = { x: 0, y: 0, scale: 1, rotation: 0 },
): RigMeshGeometry | null {
  const ids = binding.mesh.pointIds.filter((id) => binding.pointIds.includes(id)).slice(0, 16);
  if (ids.length < 3) return null;
  const current = positionsAtFrame(rig, frame);
  const controls = ids.map((id) => {
    const point = rig.points.find((item) => item.id === id);
    if (!point || !current[id]) return null;
    return {
      // Rig controls live in composition/output coordinates, after the layer's
      // own transform. The regular grid is transformed, but control deltas are
      // already measured where the user sees and drags them on the canvas.
      source: { x: point.x, y: point.y },
      delta: { x: current[id].x - point.x, y: current[id].y - point.y },
    };
  }).filter((control): control is { source: RigPosition; delta: RigPosition } => Boolean(control));
  if (controls.length < 3) return null;
  const columns = Math.round(clamp(binding.mesh.columns, 2, 16));
  const rows = Math.round(clamp(binding.mesh.rows, 2, 16));
  const vertices: MeshVertex[] = [];
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      const rest = { x: column / columns * width, y: row / rows * height };
      const source = transformPoint(rest, baseTransform, width, height);
      const delta = interpolatedDisplacement(source, controls);
      vertices.push({ source, destination: { x: source.x + delta.x, y: source.y + delta.y } });
    }
  }
  const triangles: Array<[number, number, number]> = [];
  const stride = columns + 1;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const topLeft = row * stride + column;
      const topRight = topLeft + 1;
      const bottomLeft = topLeft + stride;
      const bottomRight = bottomLeft + 1;
      triangles.push([topLeft, bottomLeft, topRight], [topRight, bottomLeft, bottomRight]);
    }
  }
  return { vertices, triangles, columns, rows };
}
