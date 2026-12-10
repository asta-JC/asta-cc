import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../cms/supabase';
import type {
  AdminCommandRecord,
  ChatMessage,
  DeviceInfo,
  FlightPacket,
  LocalFlightSnapshot,
  ModerationStatus,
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
  visitorId?: string;
  deviceSummary?: string;
}

export interface MultiplayerClientOptions {
  onRosterChange: (hud: MultiplayerHudState) => void;
  onLocalPilotAssigned?: (pilot: PilotIdentity) => void;
  onRemoteFlight: (packet: FlightPacket) => void;
  onRemoteLeave: (pilotId: string) => void;
  onChatMessage?: (message: ChatMessage) => void;
  onChatHistory?: (messages: ChatMessage[]) => void;
  onDeleteMessage?: (messageId: string) => void;
  onClearChat?: () => void;
  onModerationChange?: (status: ModerationStatus) => void;
  onAnnouncement?: (text: string) => void;
  onRecallAll?: () => void;
  onRtcSignal?: (signal: RtcSignalPayload) => void;
  onVoiceState?: (status: VoiceStatusPayload) => void;
}

export interface MultiplayerClient {
  publishFlight: (snapshot: LocalFlightSnapshot, force?: boolean) => void;
  sendChat: (text: string) => ChatMessage | null;
  sendRtcSignal: (signal: Omit<RtcSignalPayload, 'from'>) => void;
  sendVoiceState: (micOn: boolean, speaking: boolean) => void;
  getLocalPilot: () => PilotIdentity;
  getModerationStatus: () => ModerationStatus;
  dispose: () => void;
}

const VISITOR_STORAGE_KEY = 'krk_visitor_id_v1';

function getOrCreateVisitorId(): string {
  const gen = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `v-${Math.random().toString(36).slice(2, 12)}`;
  if (typeof window === 'undefined') return gen();
  try {
    const existing = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (existing && existing.length >= 6) return existing;
    const created = gen();
    window.localStorage.setItem(VISITOR_STORAGE_KEY, created);
    return created;
  } catch {
    return gen();
  }
}

export function detectDeviceInfo(): DeviceInfo {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      deviceType: 'desktop',
      os: 'Unknown',
      browser: 'Unknown',
      screen: '0x0',
      language: 'en',
      timezone: 'UTC',
      touchPoints: 0,
      userAgent: '',
      summary: 'Desktop',
    };
  }
  const ua = navigator.userAgent || '';
  const touchPoints = navigator.maxTouchPoints || 0;
  const minDim = Math.min(window.innerWidth, window.innerHeight);

  let deviceType: DeviceInfo['deviceType'] = 'desktop';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (touchPoints > 1 && /Macintosh/i.test(ua)) || (touchPoints > 0 && minDim >= 600 && minDim <= 1024)) {
    deviceType = 'tablet';
  } else if (/Mobi|Android|iPhone|iPod/i.test(ua) || (touchPoints > 0 && window.innerWidth <= 920)) {
    deviceType = 'mobile';
  }

  let os = 'Unknown';
  if (/iPhone|iPad|iPod/i.test(ua) || (touchPoints > 1 && /Macintosh/i.test(ua))) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Unknown';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\/|CriOS\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const screen = `${window.screen?.width || window.innerWidth}x${window.screen?.height || window.innerHeight}`;
  const language = navigator.language || 'en';
  let timezone = 'UTC';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timezone = 'UTC';
  }
  const typeLabel = deviceType === 'mobile' ? 'Mobile' : deviceType === 'tablet' ? 'Tablet' : 'Desktop';
  return {
    deviceType,
    os,
    browser,
    screen,
    language,
    timezone,
    touchPoints,
    userAgent: ua.slice(0, 260),
    summary: `${typeLabel} · ${os} · ${browser}`,
  };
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
  const visitorId = getOrCreateVisitorId();
  const deviceInfo = detectDeviceInfo();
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
    visitorId,
    deviceSummary: deviceInfo.summary,
  };
  let moderation: ModerationStatus = {
    banned: false,
    mutedText: false,
    mutedVoice: false,
    reason: '',
    expiresAt: null,
    kickedReason: null,
  };
  let assignedNumber = 0; // 0 until first Presence sync settles our slot
  let disposed = false;
  let subscribed = false;
  let visitLogged = false;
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
      getModerationStatus: () => moderation,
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

  const emitModeration = (next: Partial<ModerationStatus>) => {
    moderation = { ...moderation, ...next };
    options.onModerationChange?.(moderation);
    if ((moderation.banned || moderation.kickedReason) && channel) {
      const ch = channel;
      channel = null;
      subscribed = false;
      void ch.untrack().catch(() => {});
      void client.removeChannel(ch);
    }
  };

  const logVisitOnce = (label: string) => {
    if (visitLogged || disposed || moderation.banned) return;
    visitLogged = true;
    void client
      .from('arena_visit_logs')
      .insert({
        visitor_id: visitorId,
        client_id: clientId,
        guest_label: label,
        device_type: deviceInfo.deviceType,
        os: deviceInfo.os,
        browser: deviceInfo.browser,
        screen: deviceInfo.screen,
        language: deviceInfo.language,
        timezone: deviceInfo.timezone,
        touch_points: deviceInfo.touchPoints,
        user_agent: deviceInfo.userAgent,
      })
      .then(() => {}, () => {});
  };

  const syncTrackPresence = async (num: number) => {
    if (!channel || disposed || !subscribed || moderation.banned || moderation.kickedReason) return;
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
        visitorId,
        deviceSummary: deviceInfo.summary,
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
        visitorId: rec.visitorId || '',
        deviceSummary: rec.deviceSummary || '',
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
        visitorId,
        deviceSummary: deviceInfo.summary,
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
            visitorId,
            deviceSummary: deviceInfo.summary,
          };
          usedNumbers.add(assignedNumber);
          void syncTrackPresence(assignedNumber);
          logVisitOnce(localPilot.username);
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
          visitorId: r.visitorId,
          deviceSummary: r.deviceSummary,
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

  const handleAdminCommand = (cmd: AdminCommandRecord) => {
    if (disposed || !cmd) return;
    const targetsSelf =
      cmd.target_visitor_id === visitorId ||
      cmd.target_client_id === clientId ||
      cmd.target_visitor_id === 'ALL';

    switch (cmd.action) {
      case 'kick':
        if (targetsSelf) {
          emitModeration({
            kickedReason: typeof cmd.payload?.reason === 'string' && cmd.payload.reason
              ? cmd.payload.reason
              : 'Removed from the arena by an administrator.',
          });
        }
        break;
      case 'ban':
        if (targetsSelf) {
          emitModeration({
            banned: true,
            reason: typeof cmd.payload?.reason === 'string' ? cmd.payload.reason : '',
            expiresAt: typeof cmd.payload?.expiresAt === 'string' ? cmd.payload.expiresAt : null,
          });
        }
        break;
      case 'unban':
        if (targetsSelf) {
          emitModeration({ banned: false, reason: '', expiresAt: null, kickedReason: null });
        }
        break;
      case 'mute_text':
        if (targetsSelf) emitModeration({ mutedText: true });
        break;
      case 'unmute_text':
        if (targetsSelf) emitModeration({ mutedText: false });
        break;
      case 'mute_voice':
        if (targetsSelf) emitModeration({ mutedVoice: true });
        break;
      case 'unmute_voice':
        if (targetsSelf) emitModeration({ mutedVoice: false });
        break;
      case 'delete_message':
        if (typeof cmd.payload?.messageId === 'string') {
          options.onDeleteMessage?.(cmd.payload.messageId);
        }
        break;
      case 'clear_chat':
        options.onClearChat?.();
        break;
      case 'announce':
        if (typeof cmd.payload?.text === 'string' && cmd.payload.text.trim()) {
          options.onAnnouncement?.(cmd.payload.text.trim());
        }
        break;
      case 'recall_all':
        options.onRecallAll?.();
        break;
    }
  };

  let commandChannel: RealtimeChannel | null = client
    .channel('cyber-ocean:admin-events')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'arena_commands' },
      (payload) => {
        handleAdminCommand(payload.new as AdminCommandRecord);
      }
    )
    .subscribe();

  void (async () => {
    try {
      const { data: modRows } = await client.rpc('get_arena_moderation', {
        p_visitor_id: visitorId,
      });
      if (disposed) return;
      const row = Array.isArray(modRows) ? modRows[0] : modRows;
      if (row) {
        emitModeration({
          banned: Boolean(row.banned),
          mutedText: Boolean(row.muted_text),
          mutedVoice: Boolean(row.muted_voice),
          reason: row.reason || '',
          expiresAt: row.expires_at || null,
        });
        if (row.banned) return;
      }
    } catch {
      // Migration may not be applied yet; continue with live Realtime mode
    }

    try {
      const { data: history } = await client
        .from('arena_messages')
        .select('id, client_id, username, color, body, created_at')
        .order('created_at', { ascending: false })
        .limit(30);
      if (!disposed && Array.isArray(history) && history.length > 0) {
        const mapped: ChatMessage[] = history.reverse().map((m) => ({
          id: m.id,
          senderId: m.client_id,
          username: m.username,
          color: m.color,
          text: m.body,
          ts: new Date(m.created_at).getTime(),
          isLocal: m.client_id === clientId,
        }));
        options.onChatHistory?.(mapped);
      }
    } catch {
      // Ignore if arena_messages table does not exist yet
    }
  })();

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
      if (disposed || moderation.banned || moderation.kickedReason) return;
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
      if (disposed || !subscribed || assignedNumber <= 0 || moderation.banned || moderation.kickedReason) return;
      const now = performance.now();
      const moving = snapshot.spd > 0.12 || Math.abs(snapshot.rz) > 0.03 || snapshot.bst === 1;
      const interval = moving ? ACTIVE_SEND_INTERVAL_MS : IDLE_SEND_INTERVAL_MS;
      if (force || now - lastSendAt >= interval) {
        sendFlightPacket(snapshot, now);
      }
    },
    sendChat: (text: string) => {
      if (moderation.banned || moderation.mutedText || moderation.kickedReason) return null;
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
      void client
        .from('arena_messages')
        .insert({
          id: msg.id,
          visitor_id: visitorId,
          client_id: clientId,
          username: msg.username,
          color: msg.color,
          body: msg.text,
        })
        .then(() => {}, () => {});
      return msg;
    },
    sendRtcSignal: (signal) => {
      if (!channel || disposed || !subscribed || moderation.banned || moderation.kickedReason) return;
      void channel.send({
        type: 'broadcast',
        event: 'rtc-signal',
        payload: { ...signal, from: clientId } satisfies RtcSignalPayload,
      });
    },
    sendVoiceState: (micOn, speaking) => {
      currentVoiceStatus = { micOn, speaking };
      if (!channel || disposed || !subscribed || moderation.banned || moderation.kickedReason) return;
      void channel.send({
        type: 'broadcast',
        event: 'voice-state',
        payload: { id: clientId, micOn, speaking } satisfies VoiceStatusPayload,
      });
    },
    getLocalPilot: () => localPilot,
    getModerationStatus: () => moderation,
    dispose: () => {
      disposed = true;
      subscribed = false;
      const ch = channel;
      channel = null;
      if (ch) {
        void ch.untrack().catch(() => {});
        void client.removeChannel(ch);
      }
      const cmdCh = commandChannel;
      commandChannel = null;
      if (cmdCh) {
        void client.removeChannel(cmdCh);
      }
    },
  };
}
