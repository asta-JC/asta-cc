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

export interface PilotIdentity {
  id: string;
  username: string;
  number: number;
  color: string;
  joinedAt: number;
  isLocal?: boolean;
  visitorId?: string;
  deviceSummary?: string;
}

export interface FlightPacket {
  id: string;
  u: string;
  c: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  rx: number;
  rz: number;
  spd: number;
  bst: 0 | 1;
  tilt: number;
  ty0: number;
  ty1: number;
  t: number;
}

export type LocalFlightSnapshot = Omit<FlightPacket, 'id' | 'u' | 'c' | 't'>;

export interface MultiplayerHudState {
  connected: boolean;
  onlineCount: number;
  localPilot: PilotIdentity;
  pilots: PilotIdentity[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  username: string;
  color: string;
  text: string;
  ts: number;
  isLocal?: boolean;
}

export interface RtcSignalPayload {
  from: string;
  to: string;
  kind: 'offer' | 'answer' | 'ice' | 'voice-ready';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export interface VoiceStatusPayload {
  id: string;
  micOn: boolean;
  speaking: boolean;
}

export interface DeviceInfo {
  deviceType: 'mobile' | 'tablet' | 'desktop';
  os: string;
  browser: string;
  screen: string;
  language: string;
  timezone: string;
  touchPoints: number;
  userAgent: string;
  summary: string;
}

export interface ModerationStatus {
  banned: boolean;
  mutedText: boolean;
  mutedVoice: boolean;
  reason: string;
  expiresAt: string | null;
  kickedReason: string | null;
}

export type AdminCommandAction =
  | 'kick'
  | 'ban'
  | 'unban'
  | 'mute_text'
  | 'unmute_text'
  | 'mute_voice'
  | 'unmute_voice'
  | 'delete_message'
  | 'clear_chat'
  | 'announce'
  | 'recall_all';

export interface AdminCommandRecord {
  id: string;
  action: AdminCommandAction;
  target_visitor_id: string;
  target_client_id: string;
  payload: Record<string, unknown>;
  created_at: string;
}
