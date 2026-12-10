import { useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  Ban,
  CheckCircle2,
  Compass,
  Megaphone,
  MessageSquareOff,
  Mic,
  MicOff,
  Monitor,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Smartphone,
  Tablet,
  Trash2,
  UserX,
} from 'lucide-react';
import { supabase } from './supabase';
import { formatGuestUsername, getPilotAccentColor } from '../cyber/multiplayer';
import type { AdminCommandAction, ChatMessage, FlightPacket, VoiceStatusPayload } from '../cyber/types';

interface LivePilot {
  id: string;
  visitorId: string;
  username: string;
  number: number;
  color: string;
  joinedAt: number;
  deviceSummary: string;
  micOn: boolean;
  speaking: boolean;
  flight?: {
    x: number;
    z: number;
    yaw: number;
    spd: number;
    bst: 0 | 1;
    updatedAt: number;
  };
}

interface ModerationRow {
  visitor_id: string;
  guest_label: string;
  muted_text: boolean;
  muted_voice: boolean;
  banned: boolean;
  reason: string;
  expires_at: string | null;
  updated_at: string;
}

interface VisitLogRow {
  id: string;
  visitor_id: string;
  client_id: string;
  guest_label: string;
  device_type: 'mobile' | 'tablet' | 'desktop' | string;
  os: string;
  browser: string;
  screen: string;
  language: string;
  timezone: string;
  touch_points: number;
  user_agent: string;
  entered_at: string;
}

interface PresenceMeta {
  id?: string;
  joinedAt?: number;
  number?: number;
  username?: string;
  color?: string;
  visitorId?: string;
  deviceSummary?: string;
}

const LANDMARKS = [
  { label: 'PLAZA', x: 0, z: 0, color: '#dfbc68' },
  { label: 'COMMS', x: 62, z: 42, color: '#ff2a85' },
  { label: 'MUSHIROM', x: -78, z: 92, color: '#00f0ff' },
  { label: 'MONOLITH', x: 18, z: 152, color: '#a97bff' },
];

export default function ArenaAdmin({ onNotice }: { onNotice?: (msg: string) => void }) {
  const [livePilots, setLivePilots] = useState<LivePilot[]>([]);
  const [selectedPilotId, setSelectedPilotId] = useState<string | null>(null);
  const [realtimeReady, setRealtimeReady] = useState(false);
  const [messages, setMessages] = useState<(ChatMessage & { visitorId?: string })[]>([]);
  const [modRows, setModRows] = useState<ModerationRow[]>([]);
  const [visitLogs, setVisitLogs] = useState<VisitLogRow[]>([]);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [announceText, setAnnounceText] = useState('');
  const [adminChatText, setAdminChatText] = useState('');
  const [reasonDraft, setReasonDraft] = useState('');
  const [deviceFilter, setDeviceFilter] = useState<'all' | 'mobile' | 'tablet' | 'desktop'>('all');

  const radarRef = useRef<HTMLCanvasElement>(null);
  const worldChannelRef = useRef<RealtimeChannel | null>(null);
  const flightsRef = useRef<Map<string, LivePilot['flight']>>(new Map());
  const voiceRef = useRef<Map<string, { micOn: boolean; speaking: boolean }>>(new Map());
  const livePilotsRef = useRef<LivePilot[]>([]);
  livePilotsRef.current = livePilots;

  const modByVisitor = useMemo(() => {
    const map = new Map<string, ModerationRow>();
    for (const r of modRows) map.set(r.visitor_id, r);
    return map;
  }, [modRows]);

  const notify = (msg: string) => {
    onNotice?.(msg);
  };

  const loadDbData = async () => {
    if (!supabase) return;
    try {
      const [modRes, msgRes, logRes] = await Promise.all([
        supabase.from('arena_moderation').select('*').order('updated_at', { ascending: false }).limit(100),
        supabase.from('arena_messages').select('*').order('created_at', { ascending: false }).limit(80),
        supabase.from('arena_visit_logs').select('*').order('entered_at', { ascending: false }).limit(120),
      ]);

      const err = modRes.error || msgRes.error || logRes.error;
      if (err) {
        if (/does not exist|schema cache|42P01|PGRST205/i.test(err.message)) {
          setSchemaMissing(true);
          return;
        }
        throw err;
      }

      setSchemaMissing(false);
      setModRows((modRes.data as ModerationRow[]) || []);
      setVisitLogs((logRes.data as VisitLogRow[]) || []);
      const rawMsgs = ((msgRes.data || []) as {
        id: string;
        visitor_id: string;
        client_id: string;
        username: string;
        color: string;
        body: string;
        created_at: string;
      }[]).reverse();
      setMessages(
        rawMsgs.map((m) => ({
          id: m.id,
          senderId: m.client_id,
          visitorId: m.visitor_id,
          username: m.username,
          color: m.color,
          text: m.body,
          ts: new Date(m.created_at).getTime(),
          isLocal: m.client_id === 'admin',
        }))
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (!supabase) return;
    void loadDbData();

    const ch = supabase.channel('cyber-ocean:world', {
      config: { broadcast: { self: false, ack: false } },
    });
    worldChannelRef.current = ch;

    const syncPilots = () => {
      const state = ch.presenceState<PresenceMeta>();
      const next: LivePilot[] = [];
      for (const key of Object.keys(state)) {
        const entries = state[key];
        if (!entries || entries.length === 0) continue;
        const rec = entries[entries.length - 1];
        const id = rec.id || key;
        const num = typeof rec.number === 'number' && rec.number > 0 ? rec.number : 999;
        const voice = voiceRef.current.get(id) || { micOn: false, speaking: false };
        next.push({
          id,
          visitorId: rec.visitorId || '',
          username: rec.username || formatGuestUsername(num),
          number: num,
          color: rec.color || getPilotAccentColor(num),
          joinedAt: typeof rec.joinedAt === 'number' ? rec.joinedAt : Date.now(),
          deviceSummary: rec.deviceSummary || 'Unknown device',
          micOn: voice.micOn,
          speaking: voice.speaking,
          flight: flightsRef.current.get(id),
        });
      }
      next.sort((a, b) => a.number - b.number || a.joinedAt - b.joinedAt);
      setLivePilots(next);
    };

    ch.on('presence', { event: 'sync' }, syncPilots)
      .on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
        const leftId = (leftPresences?.[0] as PresenceMeta | undefined)?.id || key;
        if (leftId) {
          flightsRef.current.delete(leftId);
          voiceRef.current.delete(leftId);
        }
      })
      .on<FlightPacket>('broadcast', { event: 'flight' }, ({ payload }) => {
        if (!payload?.id) return;
        flightsRef.current.set(payload.id, {
          x: payload.x,
          z: payload.z,
          yaw: payload.yaw,
          spd: payload.spd,
          bst: payload.bst,
          updatedAt: Date.now(),
        });
        setLivePilots((prev) =>
          prev.map((p) => (p.id === payload.id ? { ...p, flight: flightsRef.current.get(payload.id) } : p))
        );
      })
      .on<VoiceStatusPayload>('broadcast', { event: 'voice-state' }, ({ payload }) => {
        if (!payload?.id) return;
        voiceRef.current.set(payload.id, { micOn: payload.micOn, speaking: payload.speaking });
        setLivePilots((prev) =>
          prev.map((p) =>
            p.id === payload.id ? { ...p, micOn: payload.micOn, speaking: payload.speaking } : p
          )
        );
      })
      .on<ChatMessage>('broadcast', { event: 'chat' }, ({ payload }) => {
        if (!payload?.id) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === payload.id)) return prev;
          return [...prev.slice(-79), payload];
        });
      })
      .subscribe((status) => {
        setRealtimeReady(status === 'SUBSCRIBED');
      });

    const dbWatch = supabase
      .channel('cyber-ocean:admin-db-watch')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'arena_messages' }, () => {
        void loadDbData();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'arena_visit_logs' }, () => {
        void loadDbData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'arena_moderation' }, () => {
        void loadDbData();
      })
      .subscribe();

    return () => {
      worldChannelRef.current = null;
      void supabase?.removeChannel(ch);
      void supabase?.removeChannel(dbWatch);
    };
  }, []);

  // 2D Ocean Radar Canvas Loop
  useEffect(() => {
    let raf = 0;
    const drawRadar = () => {
      raf = requestAnimationFrame(drawRadar);
      const canvas = radarRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const maxRange = 285;
      const scale = (Math.min(w, h) * 0.44) / maxRange;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#070a14';
      ctx.fillRect(0, 0, w, h);

      // Concentric range rings
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.14)';
      ctx.lineWidth = 1;
      [90, 180, 270].forEach((r) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
        ctx.stroke();
      });

      // Crosshairs
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.beginPath();
      ctx.moveTo(cx, 12);
      ctx.lineTo(cx, h - 12);
      ctx.moveTo(12, cy);
      ctx.lineTo(w - 12, cy);
      ctx.stroke();

      // World landmarks (+X right, +Z up/forward on radar or -Z? Match world top-down: +X right, +Z down)
      LANDMARKS.forEach((lm) => {
        const lx = cx + lm.x * scale;
        const ly = cy - lm.z * scale;
        ctx.fillStyle = lm.color;
        ctx.beginPath();
        ctx.arc(lx, ly, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(230, 236, 250, 0.72)';
        ctx.fillText(lm.label, lx + 7, ly + 3);
      });

      // Live pilot ships
      for (const pilot of livePilotsRef.current) {
        const px = cx + (pilot.flight?.x ?? 0) * scale;
        const py = cy - (pilot.flight?.z ?? 0) * scale;
        const yaw = pilot.flight?.yaw ?? 0;

        ctx.save();
        ctx.translate(px, py);
        if (pilot.id === selectedPilotId) {
          ctx.beginPath();
          ctx.arc(0, 0, 13, 0, Math.PI * 2);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Heading arrow (in 3D: fwd = (sin(yaw), cos(yaw)), on radar Y is -Z -> angle = yaw)
        ctx.save();
        ctx.rotate(yaw);
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(5.5, 6);
        ctx.lineTo(0, 3);
        ctx.lineTo(-5.5, 6);
        ctx.closePath();
        ctx.fillStyle = pilot.color;
        ctx.shadowColor = pilot.color;
        ctx.shadowBlur = 10;
        ctx.fill();
        ctx.restore();

        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(pilot.username.toUpperCase(), 10, 4);
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(drawRadar);
    return () => cancelAnimationFrame(raf);
  }, [selectedPilotId]);

  const sendAdminCommand = async (
    action: AdminCommandAction,
    targetVisitorId = '',
    targetClientId = '',
    payload: Record<string, unknown> = {}
  ) => {
    if (!supabase) return;
    const { error } = await supabase.from('arena_commands').insert({
      action,
      target_visitor_id: targetVisitorId,
      target_client_id: targetClientId,
      payload,
    });
    if (error) throw error;
  };

  const upsertModeration = async (
    visitorId: string,
    guestLabel: string,
    patch: Partial<Pick<ModerationRow, 'muted_text' | 'muted_voice' | 'banned' | 'reason' | 'expires_at'>>
  ) => {
    if (!supabase) return;
    const existing = modByVisitor.get(visitorId);
    const nextRow = {
      visitor_id: visitorId,
      guest_label: guestLabel || existing?.guest_label || '',
      muted_text: patch.muted_text ?? existing?.muted_text ?? false,
      muted_voice: patch.muted_voice ?? existing?.muted_voice ?? false,
      banned: patch.banned ?? existing?.banned ?? false,
      reason: patch.reason ?? existing?.reason ?? '',
      expires_at: patch.expires_at !== undefined ? patch.expires_at : existing?.expires_at ?? null,
    };
    const { error } = await supabase.from('arena_moderation').upsert(nextRow);
    if (error) throw error;
  };

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyKey(key);
    try {
      await fn();
      await loadDbData();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleKick = (pilot: LivePilot) =>
    runAction(`kick-${pilot.id}`, async () => {
      const reason = reasonDraft.trim() || 'Removed by administrator.';
      await sendAdminCommand('kick', pilot.visitorId, pilot.id, { reason });
      notify(`Kicked ${pilot.username.toUpperCase()}.`);
    });

  const handleToggleTextMute = (visitorId: string, label: string, nextMuted: boolean, clientId = '') =>
    runAction(`tmute-${visitorId}`, async () => {
      if (!visitorId) throw new Error('Visitor ID unavailable for this session.');
      await upsertModeration(visitorId, label, { muted_text: nextMuted });
      await sendAdminCommand(nextMuted ? 'mute_text' : 'unmute_text', visitorId, clientId);
      notify(`${nextMuted ? 'Text-muted' : 'Text-unmuted'} ${label.toUpperCase()}.`);
    });

  const handleToggleVoiceMute = (visitorId: string, label: string, nextMuted: boolean, clientId = '') =>
    runAction(`vmute-${visitorId}`, async () => {
      if (!visitorId) throw new Error('Visitor ID unavailable for this session.');
      await upsertModeration(visitorId, label, { muted_voice: nextMuted });
      await sendAdminCommand(nextMuted ? 'mute_voice' : 'unmute_voice', visitorId, clientId);
      notify(`${nextMuted ? 'Voice-muted' : 'Voice-unmuted'} ${label.toUpperCase()}.`);
    });

  const handleBan = (visitorId: string, label: string, hours: number | null, clientId = '') =>
    runAction(`ban-${visitorId}`, async () => {
      if (!visitorId) throw new Error('Visitor ID unavailable for this session.');
      const expiresAt = hours ? new Date(Date.now() + hours * 3600 * 1000).toISOString() : null;
      const reason = reasonDraft.trim() || 'Banned from the Cyber-Ocean arena by administrator.';
      await upsertModeration(visitorId, label, { banned: true, reason, expires_at: expiresAt });
      await sendAdminCommand('ban', visitorId, clientId, { reason, expiresAt });
      notify(`Banned ${label.toUpperCase()}${hours ? ` for ${hours}h` : ' permanently'}.`);
    });

  const handleUnban = (row: ModerationRow) =>
    runAction(`unban-${row.visitor_id}`, async () => {
      if (!supabase) return;
      const { error } = await supabase.from('arena_moderation').delete().eq('visitor_id', row.visitor_id);
      if (error) throw error;
      await sendAdminCommand('unban', row.visitor_id, '');
      await sendAdminCommand('unmute_text', row.visitor_id, '');
      await sendAdminCommand('unmute_voice', row.visitor_id, '');
      notify(`Cleared all restrictions for ${row.guest_label || row.visitor_id.slice(0, 8)}.`);
    });

  const handleDeleteMessage = (msgId: string) =>
    runAction(`del-${msgId}`, async () => {
      if (!supabase) return;
      await supabase.from('arena_messages').delete().eq('id', msgId);
      await sendAdminCommand('delete_message', '', '', { messageId: msgId });
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      notify('Message deleted.');
    });

  const handleClearChat = () =>
    runAction('clear-chat', async () => {
      if (!supabase) return;
      await supabase.from('arena_messages').delete().neq('id', '');
      await sendAdminCommand('clear_chat', 'ALL', '');
      setMessages([]);
      notify('Cleared all squadron chat.');
    });

  const handleAnnounce = (e: React.FormEvent) => {
    e.preventDefault();
    const text = announceText.trim();
    if (!text) return;
    void runAction('announce', async () => {
      await sendAdminCommand('announce', 'ALL', '', { text });
      setAnnounceText('');
      notify('System broadcast sent to all pilots.');
    });
  };

  const handleRecallAll = () =>
    runAction('recall', async () => {
      await sendAdminCommand('recall_all', 'ALL', '');
      notify('Recalled all ships to Central Plaza.');
    });

  const handleSendAdminChat = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = adminChatText.trim().slice(0, 240);
    if (!clean || !supabase) return;
    void runAction('admin-chat', async () => {
      const msg: ChatMessage = {
        id: `admin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: 'admin',
        username: 'ADMIN',
        color: '#ffbe2e',
        text: clean,
        ts: Date.now(),
        isLocal: true,
      };
      if (worldChannelRef.current) {
        await worldChannelRef.current.send({ type: 'broadcast', event: 'chat', payload: msg });
      }
      await supabase!.from('arena_messages').insert({
        id: msg.id,
        visitor_id: 'ADMIN',
        client_id: 'admin',
        username: msg.username,
        color: msg.color,
        body: msg.text,
      });
      setMessages((prev) => [...prev.slice(-79), msg]);
      setAdminChatText('');
    });
  };

  const filteredLogs = useMemo(
    () =>
      deviceFilter === 'all'
        ? visitLogs
        : visitLogs.filter((l) => l.device_type === deviceFilter),
    [visitLogs, deviceFilter]
  );

  const DeviceIcon = ({ type }: { type: string }) =>
    type === 'mobile' ? <Smartphone size={13} /> : type === 'tablet' ? <Tablet size={13} /> : <Monitor size={13} />;

  return (
    <div className="arena-admin">
      {schemaMissing && (
        <div className="arena-setup-banner" role="alert">
          <ShieldAlert size={18} />
          <div>
            <strong>Database tables not found yet.</strong> Run{' '}
            <code>supabase/migrations/20261209_arena_moderation.sql</code> in your Supabase SQL Editor to enable
            persistent bans, mutes, chat deletion, and device entry logs. Live radar and presence monitoring still work below.
          </div>
        </div>
      )}

      {/* Top KPI + Global Commands */}
      <div className="arena-stats-grid">
        <div className="arena-stat-card">
          <span>LIVE PILOTS</span>
          <strong>
            <span className={`arena-dot${realtimeReady ? ' live' : ''}`} />
            {livePilots.length}
          </strong>
        </div>
        <div className="arena-stat-card">
          <span>LOGGED ENTRIES</span>
          <strong>{visitLogs.length}</strong>
        </div>
        <div className="arena-stat-card">
          <span>ACTIVE RESTRICTIONS</span>
          <strong>{modRows.filter((m) => m.banned || m.muted_text || m.muted_voice).length}</strong>
        </div>
        <div className="arena-stat-card">
          <span>CHAT MESSAGES</span>
          <strong>{messages.length}</strong>
        </div>
      </div>

      <div className="arena-command-bar">
        <form className="arena-inline-form" onSubmit={handleAnnounce}>
          <Megaphone size={15} />
          <input
            type="text"
            value={announceText}
            maxLength={180}
            onChange={(e) => setAnnounceText(e.target.value)}
            placeholder="Send system broadcast banner to all ships..."
            aria-label="System announcement"
          />
          <button type="submit" disabled={!announceText.trim() || busyKey === 'announce'}>
            Broadcast Alert
          </button>
        </form>

        <div className="arena-global-actions">
          <input
            type="text"
            className="arena-reason-input"
            value={reasonDraft}
            onChange={(e) => setReasonDraft(e.target.value)}
            placeholder="Optional kick/ban reason..."
            aria-label="Moderation reason"
          />
          <button type="button" onClick={() => void handleRecallAll()} disabled={busyKey === 'recall'}>
            <RotateCcw size={13} /> Recall All Ships
          </button>
          <button type="button" onClick={() => void handleClearChat()} disabled={busyKey === 'clear-chat'}>
            <Trash2 size={13} /> Clear Chat
          </button>
          <button type="button" onClick={() => void loadDbData()}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* Radar + Live Pilots */}
      <div className="arena-ops-grid">
        <section className="arena-panel">
          <header className="arena-panel-head">
            <h3><Compass size={15} /> Live Ocean Radar</h3>
            <span>{realtimeReady ? 'REALTIME CONNECTED' : 'CONNECTING…'}</span>
          </header>
          <canvas
            ref={radarRef}
            width={420}
            height={420}
            className="arena-radar-canvas"
            onClick={(e) => {
              const canvas = radarRef.current;
              if (!canvas) return;
              const rect = canvas.getBoundingClientRect();
              const mx = ((e.clientX - rect.left) / rect.width) * canvas.width;
              const my = ((e.clientY - rect.top) / rect.height) * canvas.height;
              const scale = (Math.min(canvas.width, canvas.height) * 0.44) / 285;
              const cx = canvas.width / 2;
              const cy = canvas.height / 2;
              let best: string | null = null;
              let bestD = 20;
              for (const p of livePilots) {
                const px = cx + (p.flight?.x ?? 0) * scale;
                const py = cy - (p.flight?.z ?? 0) * scale;
                const d = Math.hypot(mx - px, my - py);
                if (d < bestD) {
                  bestD = d;
                  best = p.id;
                }
              }
              setSelectedPilotId(best);
            }}
          />
        </section>

        <section className="arena-panel">
          <header className="arena-panel-head">
            <h3><Radio size={15} /> Active Pilots ({livePilots.length})</h3>
            <span>LIVE PRESENCE</span>
          </header>
          <div className="arena-pilots-scroll">
            {livePilots.length === 0 ? (
              <p className="arena-empty">No pilots currently flying in the ocean.</p>
            ) : (
              livePilots.map((pilot) => {
                const mod = pilot.visitorId ? modByVisitor.get(pilot.visitorId) : undefined;
                const isTextMuted = Boolean(mod?.muted_text);
                const isVoiceMuted = Boolean(mod?.muted_voice);
                const knots = Math.round((pilot.flight?.spd ?? 0) * 18);
                return (
                  <div
                    key={pilot.id}
                    className={`arena-pilot-card${selectedPilotId === pilot.id ? ' is-selected' : ''}`}
                    onClick={() => setSelectedPilotId(pilot.id)}
                  >
                    <div className="arena-pilot-top">
                      <div className="arena-pilot-id">
                        <span className="arena-swatch" style={{ backgroundColor: pilot.color }} />
                        <strong>{pilot.username.toUpperCase()}</strong>
                        {pilot.speaking ? (
                          <span className="arena-badge speaking"><Mic size={11} /> TALKING</span>
                        ) : pilot.micOn ? (
                          <span className="arena-badge mic"><Mic size={11} /> MIC ON</span>
                        ) : null}
                        {isTextMuted && <span className="arena-badge warn">TEXT MUTED</span>}
                        {isVoiceMuted && <span className="arena-badge warn">VOICE MUTED</span>}
                      </div>
                      <span className="arena-pilot-coords">
                        {knots} KTS · ({Math.round(pilot.flight?.x ?? 0)}, {Math.round(pilot.flight?.z ?? 0)})
                      </span>
                    </div>

                    <div className="arena-pilot-meta">
                      <span>{pilot.deviceSummary}</span>
                      <span>Visitor: {pilot.visitorId ? pilot.visitorId.slice(0, 8) : pilot.id.slice(0, 8)}</span>
                    </div>

                    <div className="arena-pilot-actions">
                      <button
                        type="button"
                        disabled={!pilot.visitorId || busyKey === `tmute-${pilot.visitorId}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleTextMute(pilot.visitorId, pilot.username, !isTextMuted, pilot.id);
                        }}
                      >
                        <MessageSquareOff size={12} /> {isTextMuted ? 'Unmute Text' : 'Mute Text'}
                      </button>
                      <button
                        type="button"
                        disabled={!pilot.visitorId || busyKey === `vmute-${pilot.visitorId}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleVoiceMute(pilot.visitorId, pilot.username, !isVoiceMuted, pilot.id);
                        }}
                      >
                        <MicOff size={12} /> {isVoiceMuted ? 'Unmute Voice' : 'Mute Voice'}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `kick-${pilot.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleKick(pilot);
                        }}
                      >
                        <UserX size={12} /> Kick
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={!pilot.visitorId || busyKey === `ban-${pilot.visitorId}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleBan(pilot.visitorId, pilot.username, 1, pilot.id);
                        }}
                      >
                        <Ban size={12} /> Ban 1h
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={!pilot.visitorId || busyKey === `ban-${pilot.visitorId}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleBan(pilot.visitorId, pilot.username, null, pilot.id);
                        }}
                      >
                        <Ban size={12} /> Ban Perm
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Live Chat Monitor */}
      <section className="arena-panel">
        <header className="arena-panel-head">
          <h3>Squadron Text Feed ({messages.length})</h3>
          <span>LIVE TEXT MONITOR</span>
        </header>
        <div className="arena-chat-feed">
          {messages.length === 0 ? (
            <p className="arena-empty">No chat messages yet.</p>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="arena-chat-row">
                <span className="arena-swatch" style={{ backgroundColor: msg.color }} />
                <strong style={{ color: msg.color }}>{msg.username.toUpperCase()}</strong>
                <span className="arena-chat-body">{msg.text}</span>
                <span className="arena-chat-time">
                  {new Date(msg.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
                <div className="arena-chat-actions">
                  {msg.visitorId && msg.visitorId !== 'ADMIN' && (
                    <>
                      <button
                        type="button"
                        title="Mute sender text"
                        onClick={() => void handleToggleTextMute(msg.visitorId!, msg.username, true, msg.senderId)}
                      >
                        Mute
                      </button>
                      <button
                        type="button"
                        className="danger"
                        title="Ban sender permanently"
                        onClick={() => void handleBan(msg.visitorId!, msg.username, null, msg.senderId)}
                      >
                        Ban
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    title="Delete message"
                    disabled={busyKey === `del-${msg.id}`}
                    onClick={() => void handleDeleteMessage(msg.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <form className="arena-inline-form arena-admin-chat-form" onSubmit={handleSendAdminChat}>
          <input
            type="text"
            value={adminChatText}
            maxLength={240}
            onChange={(e) => setAdminChatText(e.target.value)}
            placeholder="Reply in squadron chat as [ADMIN]..."
            aria-label="Send admin chat message"
          />
          <button type="submit" disabled={!adminChatText.trim() || busyKey === 'admin-chat'}>
            <Send size={13} /> Send as ADMIN
          </button>
        </form>
      </section>

      {/* Moderation Registry + Visitor Entry Logs */}
      <div className="arena-ops-grid">
        <section className="arena-panel">
          <header className="arena-panel-head">
            <h3>Bans & Mutes Registry ({modRows.length})</h3>
            <span>PERSISTENT RULES</span>
          </header>
          <div className="arena-table-wrap">
            {modRows.length === 0 ? (
              <p className="arena-empty">No active bans or mutes.</p>
            ) : (
              <table className="arena-table">
                <thead>
                  <tr>
                    <th>Guest / ID</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {modRows.map((row) => (
                    <tr key={row.visitor_id}>
                      <td>
                        <strong>{(row.guest_label || 'guest').toUpperCase()}</strong>
                        <div className="arena-sub-id">{row.visitor_id.slice(0, 12)}</div>
                      </td>
                      <td>
                        <div className="arena-badges-col">
                          {row.banned && <span className="arena-badge danger">BANNED</span>}
                          {row.muted_text && <span className="arena-badge warn">TEXT MUTED</span>}
                          {row.muted_voice && <span className="arena-badge warn">VOICE MUTED</span>}
                          {row.expires_at && (
                            <span className="arena-sub-id">
                              Until {new Date(row.expires_at).toLocaleString()}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>{row.reason || '—'}</td>
                      <td>
                        <button
                          type="button"
                          disabled={busyKey === `unban-${row.visitor_id}`}
                          onClick={() => void handleUnban(row)}
                        >
                          <CheckCircle2 size={12} /> Clear
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section className="arena-panel">
          <header className="arena-panel-head">
            <h3>Entry & Device Logs ({filteredLogs.length})</h3>
            <div className="arena-filter-pills">
              {(['all', 'mobile', 'tablet', 'desktop'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={deviceFilter === f}
                  onClick={() => setDeviceFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          </header>
          <div className="arena-table-wrap">
            {filteredLogs.length === 0 ? (
              <p className="arena-empty">No visitor entry logs recorded yet.</p>
            ) : (
              <table className="arena-table">
                <thead>
                  <tr>
                    <th>Guest</th>
                    <th>Device & OS</th>
                    <th>Entered</th>
                    <th>Mod</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((log) => (
                    <tr key={log.id}>
                      <td>
                        <strong>{(log.guest_label || 'guest').toUpperCase()}</strong>
                        <div className="arena-sub-id">{log.visitor_id.slice(0, 10)}</div>
                      </td>
                      <td>
                        <div className="arena-device-cell">
                          <DeviceIcon type={log.device_type} />
                          <span>{log.os} · {log.browser}</span>
                        </div>
                        <div className="arena-sub-id">
                          {log.screen} · {log.timezone || log.language}
                        </div>
                      </td>
                      <td>
                        <div>{new Date(log.entered_at).toLocaleDateString()}</div>
                        <div className="arena-sub-id">
                          {new Date(log.entered_at).toLocaleTimeString()}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="danger"
                          disabled={busyKey === `ban-${log.visitor_id}`}
                          onClick={() => void handleBan(log.visitor_id, log.guest_label || 'guest', null, log.client_id)}
                        >
                          Ban
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
