import type * as THREE from 'three';
import type { GraphicsQuality } from '../environment';
import type { WorldZone } from '../types';
import type { Vec3Tuple } from '../soundEngine';

export interface StationCollider {
  /** World-space XZ center X */
  x: number;
  /** World-space XZ center Z */
  z: number;
  /** Solid obstacle radius in world meters */
  radius: number;
  /** Optional minimum height above WATER_LEVEL where collider applies */
  minY?: number;
  /** Optional maximum height above WATER_LEVEL where collider applies */
  maxY?: number;
}

export interface StationPylon {
  x: number;
  z: number;
  radius: number;
}

export interface HoverSurfaceData {
  centerX: number;
  centerZ: number;
  /** World-space Y height of the solid deck surface */
  surfaceY: number;
  /** Circumradius of the landing apron */
  radius: number;
  /** Flat-face world yaw alignment in radians */
  yaw: number;
  /** Polygon sides (8 = octagon, 0 = circle) */
  sides: number;
}

export interface StationDockArea {
  centerX: number;
  centerZ: number;
  radius: number;
  exitRadius?: number;
  spawnYaw: number;
  approachRadius: number;
}

export interface StationUpdateContext {
  time: number;
  delta: number;
  shipX: number;
  shipY: number;
  shipZ: number;
  cameraPos: THREE.Vector3;
  isSelected: boolean;
}

export interface StationWaterLightData {
  active: boolean;
  centerX: number;
  centerZ: number;
  dockX: number;
  dockZ: number;
  reflRadius: number;
  shadeRadius?: number;
  dockShadeRadius?: number;
  lightA: THREE.Vector3;
  colorA: THREE.Color;
  lightB: THREE.Vector3;
  colorB: THREE.Color;
  accentStrength: number;
  pylons: StationPylon[];
}

export interface StationAudioTelemetry {
  id: string;
  profile?: 'tech' | 'monolith' | 'cinema';
  humPos: Vec3Tuple;
  dockPos: Vec3Tuple;
  distance: number;
  approachFactor: number;
  isDocked: boolean;
  waveImpact?: number;
}

export type HangarSequenceState =
  | 'IDLE'
  | 'APPROACHING'
  | 'UNLOCKING'
  | 'DOOR_OPENING'
  | 'DOOR_OPEN'
  | 'ENTERING'
  | 'CINEMATIC_TRANSITION'
  | 'DESTINATION_POPUP'
  | 'RETURNING'
  | 'DOOR_CLOSING';

export type HangarAudioCue = 'unlock' | 'slideOpen' | 'slideClose' | 'stop';

export interface MonolithWaterData {
  active: boolean;
  centerX: number;
  centerZ: number;
  yaw: number;
  baseRadius: number;
  slitLightPos: THREE.Vector3;
  slitColor: THREE.Color;
  slitStrength: number;
}

export interface OceanStationOptions {
  quality: GraphicsQuality;
  isMobile: boolean;
}

export interface OceanStation {
  id: string;
  zone: WorldZone;
  group: THREE.Group;
  hitboxes: THREE.Object3D[];
  dockArea: StationDockArea;
  colliders: StationCollider[];
  pylons: StationPylon[];
  update: (ctx: StationUpdateContext) => void;
  setQuality: (quality: GraphicsQuality) => void;
  getWaterLightData: () => StationWaterLightData | null;
  getMonolithWaterData?: () => MonolithWaterData | null;
  getHoverSurface?: () => HoverSurfaceData | null;
  getDynamicColliders?: () => StationCollider[];
  getHangarControl?: () => {
    state: HangarSequenceState;
    inCorridorEntry: boolean;
    readyForBlackout: boolean;
    inDockPromptRange: boolean;
    berthPos: Vec3Tuple;
    berthYaw: number;
    thresholdCamPos: Vec3Tuple;
    thresholdLookAt: Vec3Tuple;
    releaseForReturn: () => void;
    setExternalState: (next: HangarSequenceState) => void;
  };
  consumeHangarAudioCue?: () => { cue: HangarAudioCue; pos: Vec3Tuple } | null;
  getAudioTelemetry: () => StationAudioTelemetry;
  dispose: () => void;
}
