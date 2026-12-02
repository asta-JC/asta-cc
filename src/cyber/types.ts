import type { CmsProject } from '../cms/content';

export type ZoneKind = 'plaza' | 'project' | 'notes' | 'comms';

export interface WorldZone {
  id: string;
  kind: ZoneKind;
  title: string;
  subtitle: string;
  position: [number, number, number];
  radius: number;
  color: string;
  project?: CmsProject;
}

export interface ControlInput {
  forward: number; // -1..1
  turn: number; // -1..1
  boost: boolean;
}

export interface CraftState {
  x: number;
  z: number;
  yaw: number;
  speed: number;
}
