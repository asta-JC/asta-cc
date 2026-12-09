import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../cms/supabase';
import type {
  ChatMessage,
  FlightPacket,
  LocalFlightSnapshot,
  MultiplayerHudState,
  PilotIdentity,
  RtcSignalPayload,
  VoiceStatusPayload,
} from './types';

export const PILOT_ACCENT_PALETTE = [
  '#ff0033', // 001 - Kraken Crimson
  '#00f0ff', // 002 - Cyber Cyan
  '#00ff88', // 003 - Emerald Plasma
  '#ffbe2e', // 004 - Solar Gold
  '#b84dff', // 005 - Ion Violet
  '#ff2a85', // 006 - Neon Magenta
  '#55aaff', // 007 - Arctic Pulse
  '#ff6b35', // 008 - Afterburn Amber
] as const;

export function formatGuestUsername(num: number): string {
  return `guest ${String(Math.max(1, num)).padStart(3, '0')}`;
}

export function getPilotAccentColor(num: number): string {
  const idx = Math.max(0, num - 1) % PILOT_ACCENT_PALETTE.length;
  return PILOT_ACCENT_PALETTE[idx];
}

interface PresenceRecord {
  id: string;
  joinedAt: number;
  number: number;
  username: string;
  color: string;
}

export interface MultiplayerClientOptions {
  onRosterChange: (hud: MultiplayerHudState) => void;
  onLocalPilotAssigned?: (pilot: PilotIdentity) => void;
  onRemoteFlight: (packet: FlightPacket) => void;
  onRemoteLeave: (pilotId: string) => void;
  onChatMessage?: (message: ChatMessage) => void;
  onRtcSignal?: (signal: RtcSignalPayload) => void;
  onVoiceState?: (status: VoiceStatusPayload) => void;
}

export interface MultiplayerClient {
  publishFlight: (snapshot: LocalFlightSnapshot, force?: boolean) => void;
  sendChat: (text: string) => ChatMessage | null;
  sendRtcSignal: (signal: Omit<RtcSignalPayload, 'from'>) => void;
  sendVoiceState: (micOn: boolean, speaking: boolean) => void;
  getLocalPilot: () => PilotIdentity;
  dispose: () => void;
}

const CHANNEL_NAME = 'cyber-ocean:world';
const ACTIVE_SEND_INTERVAL_MS = 40; // 25 Hz when flying/turning/boosting
const IDLE_SEND_INTERVAL_MS = 500; // 2 Hz keepalive when hovering still

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function compareByJoinOrder(a: { joinedAt: number; id: string }, b: { joinedAt: number; id: string }) {
  if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
  return a.id.localeCompare(b.id);
}

export function createMultiplayerClient(options: MultiplayerClientOptions): MultiplayerClient {
  const clientId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `pilot-${Math.random().toString(36).slice(2, 11)}`;
  const joinedAt = Date.now();

  let localPilot: PilotIdentity = {
    id: clientId,
    number: 1,
    username: formatGuestUsername(1),
    color: getPilotAccentColor(1),
    joinedAt,
    isLocal: true,
  };
  let assignedNumber = 0; // 0 until first Presence sync settles our slot
  let disposed = false;
  let subscribed = false;
  let lastSendAt = 0;
  let lastSnapshot: LocalFlightSnapshot | null = null;
  let trackingInFlight = false;
  let pendingTrackNumber = 0;
  let currentVoiceStatus: Omit<VoiceStatusPayload, 'id'> = { micOn: false, speaking: false };

  const client = supabase;
  if (!client) {
    options.onRosterChange({
      connected: false,
      onlineCount: 1,
      localPilot,
      pilots: [localPilot],
    });
    options.onLocalPilotAssigned?.(localPilot);
    return {
      publishFlight: () => {},
      sendChat: (text: string) => {
        const clean = text.trim().slice(0, 240);
        if (!clean) return null;
        const msg: ChatMessage = {
          id: `${clientId}-${Date.now()}`,
          senderId: clientId,
          username: localPilot.username,
          color: localPilot.color,
          text: clean,
          ts: Date.now(),
          isLocal: true,
        };
        options.onChatMessage?.(msg);
        return msg;
      },
      sendRtcSignal: () => {},
      sendVoiceState: () => {},
      getLocalPilot: () => localPilot,
      dispose: () => {
        disposed = true;
      },
    };
  }

  let channel: RealtimeChannel | null = client.channel(CHANNEL_NAME, {
    config: {
      presence: { key: clientId },
      broadcast: { self: false, ack: false },
    },
  });

  const syncTrackPresence = async (num: number) => {
    if (!channel || disposed || !subscribed) return;
    if (trackingInFlight) {
      pendingTrackNumber = num;
      return;
    }
    trackingInFlight = true;
    try {
      await channel.track({
        id: clientId,
        joinedAt,
        number: num,
        username: num > 0 ? formatGuestUsername(num) : '',
        color: num > 0 ? getPilotAccentColor(num) : '',
      } satisfies PresenceRecord);
    } catch {
      // Ignore transient reconnect errors
    } finally {
      trackingInFlight = false;
      if (pendingTrackNumber > 0 && pendingTrackNumber !== num && !disposed) {
        const next = pendingTrackNumber;
        pendingTrackNumber = 0;
        void syncTrackPresence(next);
      } else {
        pendingTrackNumber = 0;
      }
    }
  };

  const sendFlightPacket = (snapshot: LocalFlightSnapshot, now: number) => {
    if (!channel || disposed || !subscribed) return;
    lastSendAt = now;
    const packet: FlightPacket = {
      id: clientId,
      u: localPilot.username,
      c: localPilot.color,
      x: round3(snapshot.x),
      y: round3(snapshot.y),
      z: round3(snapshot.z),
      yaw: round3(snapshot.yaw),
      rx: round3(snapshot.rx),
      rz: round3(snapshot.rz),
      spd: round3(snapshot.spd),
      bst: snapshot.bst,
      tilt: round3(snapshot.tilt),
      ty0: round3(snapshot.ty0),
      ty1: round3(snapshot.ty1),
      t: Math.round(now),
    };
    void channel.send({
      type: 'broadcast',
      event: 'flight',
      payload: packet,
    });
  };

  const evaluatePresence = (allowAssign: boolean) => {
    if (!channel || disposed) return;
    const rawState = channel.presenceState<PresenceRecord>();
    const byId = new Map<string, PresenceRecord>();

    for (const key of Object.keys(rawState)) {
      const entries = rawState[key];
      if (!entries || entries.length === 0) continue;
      // Keep the latest presence record per key
      const rec = entries[entries.length - 1];
      const pid = rec.id || key;
      byId.set(pid, {
        id: pid,
        joinedAt: typeof rec.joinedAt === 'number' ? rec.joinedAt : joinedAt,
        number: typeof rec.number === 'number' ? rec.number : 0,
        username: rec.username || '',
        color: rec.color || '',
      });
    }

    // Ensure local entry is represented even before the echo returns
    if (!byId.has(clientId)) {
      byId.set(clientId, {
        id: clientId,
        joinedAt,
        number: assignedNumber,
        username: assignedNumber > 0 ? localPilot.username : '',
        color: assignedNumber > 0 ? localPilot.color : '',
      });
    }

    const allRecords = Array.from(byId.values());
    const usedNumbers = new Set<number>();
    const collidingIds = new Set<string>();

    // Resolve any duplicate settled numbers deterministically (earlier joiner keeps the slot)
    const settled = allRecords
      .filter((r) => r.number > 0)
      .sort(compareByJoinOrder);
    for (const r of settled) {
      if (usedNumbers.has(r.number)) {
        collidingIds.add(r.id);
      } else {
        usedNumbers.add(r.number);
      }
    }

    // If our slot is unassigned or collided with an earlier joiner, claim lowest free number
    if (allowAssign && (assignedNumber <= 0 || collidingIds.has(clientId))) {
      const unsettled = allRecords
        .filter((r) => r.number <= 0 || collidingIds.has(r.id))
        .sort(compareByJoinOrder);
      let candidate = 1;
      for (const r of unsettled) {
        while (usedNumbers.has(candidate)) candidate += 1;
        if (r.id === clientId) {
          const prevNumber = assignedNumber;
          assignedNumber = candidate;
          localPilot = {
            id: clientId,
            number: assignedNumber,
            username: formatGuestUsername(assignedNumber),
            color: getPilotAccentColor(assignedNumber),
            joinedAt,
            isLocal: true,
          };
          usedNumbers.add(assignedNumber);
          void syncTrackPresence(assignedNumber);
          if (prevNumber !== assignedNumber) {
            options.onLocalPilotAssigned?.(localPilot);
          }
          break;
        }
        usedNumbers.add(candidate);
      }
    }

    const pilots: PilotIdentity[] = allRecords
      .map((r) => {
        if (r.id === clientId) return localPilot;
        const num = r.number > 0 ? r.number : 999;
        return {
          id: r.id,
          number: num,
          username: r.username || formatGuestUsername(num),
          color: r.color || getPilotAccentColor(num),
          joinedAt: r.joinedAt,
          isLocal: false,
        };
      })
      .sort((a, b) => a.number - b.number || compareByJoinOrder(a, b));

    options.onRosterChange({
      connected: subscribed,
      onlineCount: Math.max(1, pilots.length),
      localPilot,
      pilots,
    });
  };

  channel
    .on('presence', { event: 'sync' }, () => {
      evaluatePresence(true);
    })
    .on<PresenceRecord>('presence', { event: 'join' }, ({ key, newPresences }) => {
      const joinedId = newPresences?.[0]?.id || key;
      if (joinedId && joinedId !== clientId) {
        if (lastSnapshot) {
          // Immediately share our position so newly joined pilots see us right away
          sendFlightPacket(lastSnapshot, performance.now());
        }
        if (subscribed && (currentVoiceStatus.micOn || currentVoiceStatus.speaking)) {
          void channel?.send({
            type: 'broadcast',
            event: 'voice-state',
            payload: {
              id: clientId,
              micOn: currentVoiceStatus.micOn,
              speaking: currentVoiceStatus.speaking,
            } satisfies VoiceStatusPayload,
          });
        }
      }
    })
    .on<PresenceRecord>('presence', { event: 'leave' }, ({ key, leftPresences }) => {
      const leftId = leftPresences?.[0]?.id || key;
      if (leftId && leftId !== clientId) {
        options.onRemoteLeave(leftId);
      }
    })
    .on<FlightPacket>('broadcast', { event: 'flight' }, ({ payload }) => {
      if (disposed || !payload || !payload.id || payload.id === clientId) return;
      options.onRemoteFlight(payload);
    })
    .on<ChatMessage>('broadcast', { event: 'chat' }, ({ payload }) => {
      if (disposed || !payload || !payload.senderId || payload.senderId === clientId) return;
      options.onChatMessage?.({ ...payload, isLocal: false });
    })
    .on<RtcSignalPayload>('broadcast', { event: 'rtc-signal' }, ({ payload }) => {
      if (disposed || !payload || payload.from === clientId) return;
      if (payload.to && payload.to !== clientId) return;
      options.onRtcSignal?.(payload);
    })
    .on<VoiceStatusPayload>('broadcast', { event: 'voice-state' }, ({ payload }) => {
      if (disposed || !payload || !payload.id || payload.id === clientId) return;
      options.onVoiceState?.(payload);
    })
    .subscribe((status) => {
      if (disposed) return;
      if (status === 'SUBSCRIBED') {
        subscribed = true;
        void syncTrackPresence(assignedNumber);
        evaluatePresence(false);
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        subscribed = false;
        evaluatePresence(false);
      }
    });

  return {
    publishFlight: (snapshot: LocalFlightSnapshot, force = false) => {
      lastSnapshot = snapshot;
      if (disposed || !subscribed || assignedNumber <= 0) return;
      const now = performance.now();
      const moving = snapshot.spd > 0.12 || Math.abs(snapshot.rz) > 0.03 || snapshot.bst === 1;
      const interval = moving ? ACTIVE_SEND_INTERVAL_MS : IDLE_SEND_INTERVAL_MS;
      if (force || now - lastSendAt >= interval) {
        sendFlightPacket(snapshot, now);
      }
    },
    sendChat: (text: string) => {
      const clean = text.trim().slice(0, 240);
      if (!clean || disposed) return null;
      const msg: ChatMessage = {
        id: `${clientId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: clientId,
        username: localPilot.username,
        color: localPilot.color,
        text: clean,
        ts: Date.now(),
        isLocal: true,
      };
      options.onChatMessage?.(msg);
      if (channel && subscribed) {
        void channel.send({
          type: 'broadcast',
          event: 'chat',
          payload: msg,
        });
      }
      return msg;
    },
    sendRtcSignal: (signal) => {
      if (!channel || disposed || !subscribed) return;
      void channel.send({
        type: 'broadcast',
        event: 'rtc-signal',
        payload: { ...signal, from: clientId } satisfies RtcSignalPayload,
      });
    },
    sendVoiceState: (micOn, speaking) => {
      currentVoiceStatus = { micOn, speaking };
      if (!channel || disposed || !subscribed) return;
      void channel.send({
        type: 'broadcast',
        event: 'voice-state',
        payload: { id: clientId, micOn, speaking } satisfies VoiceStatusPayload,
      });
    },
    getLocalPilot: () => localPilot,
    dispose: () => {
      disposed = true;
      subscribed = false;
      const ch = channel;
      channel = null;
      if (ch) {
        void ch.untrack().catch(() => {});
        void client.removeChannel(ch);
      }
    },
  };
}
