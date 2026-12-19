import type {
  RigConnection,
  RigLayerBinding,
  RigLayerMode,
  RigPoint,
  RigPointRole,
} from './model';

export type RigTool = 'select' | 'add' | 'connect';

export interface RigPointSnapshot extends RigPoint {
  restX: number;
  restY: number;
  layerIds: string[];
}

export interface RigLayerSnapshot {
  id: string;
  name: string;
  color: string;
  legacyBoneId: string;
  binding: RigLayerBinding | null;
}

export interface RigSnapshot {
  ready: boolean;
  revision: number;
  open: boolean;
  clipId: string;
  frame: number;
  tool: RigTool;
  connectSourceId: string;
  selectedPointId: string;
  selectedLayerId: string;
  poseCount: number;
  points: RigPointSnapshot[];
  connections: RigConnection[];
  layers: RigLayerSnapshot[];
}

export interface RigBridge {
  getSnapshot(): RigSnapshot;
  setPanelOpen(open: boolean): boolean;
  setTool(tool: RigTool): void;
  selectLayer(layerId: string): void;
  selectPoint(pointId: string): boolean;
  addChild(): unknown;
  deletePoint(): void;
  deleteConnection(connectionId: string): void;
  insertJoint(connectionId: string): void;
  setPointRole(role: RigPointRole): void;
  setAssociation(layerId: string, pointId: string, associated: boolean): void;
  setPrimaryPoint(layerId: string, pointId: string): void;
  setLayerMode(layerId: string, mode: RigLayerMode): void;
  setMeshResolution(layerId: string, columns: number, rows: number): void;
  translate(dx: number, dy: number): void;
  rotate(degrees: number): void;
  resetPose(): void;
}

declare global {
  interface Window {
    CinnamonRigBridge?: RigBridge;
  }
}

export function getRigBridge(): RigBridge | undefined {
  return window.CinnamonRigBridge;
}

export const EMPTY_RIG_SNAPSHOT: RigSnapshot = {
  ready: false,
  revision: 0,
  open: false,
  clipId: '',
  frame: 0,
  tool: 'select',
  connectSourceId: '',
  selectedPointId: '',
  selectedLayerId: '',
  poseCount: 0,
  points: [],
  connections: [],
  layers: [],
};
