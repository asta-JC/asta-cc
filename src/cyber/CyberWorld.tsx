import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  ExternalLink,
  Flame,
  Github,
  Mail,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Send,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { safeUrl, useContent } from '../cms/content';
import { createKrakenScene, type KrakenSceneHandle } from './KrakenScene';
import {
  createSoundEngine,
  type AudioBusKey,
  type AudioVolumes,
  type SoundEngine,
} from './soundEngine';
import {
  createMultiplayerClient,
  formatGuestUsername,
  getPilotAccentColor,
  type MultiplayerClient,
} from './multiplayer';
import { createVoiceChatManager, type VoiceChatManager } from './voiceChat';
import { buildWorldZones } from './worldLayout';
import type {
  ChatMessage,
  ControlInput,
  CraftState,
  ModerationStatus,
  MultiplayerHudState,
  WorldZone,
} from './types';
import './cyber.css';

interface CyberWorldProps {
  theme?: 'dark' | 'light';
  onToggleTheme?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onSwitchClassic?: () => void;
}

type CinemaTransitionPhase =
  | 'NONE'
  | 'DOOR_CLOSING_WAIT'
  | 'FADING_TO_BLACK'
  | 'POPUP'
  | 'FADING_FROM_BLACK';

export default function CyberWorld(_props: CyberWorldProps) {
  const { settings, projects, posts } = useContent();
  const zones = useMemo(() => buildWorldZones(settings, projects, posts), [settings, projects, posts]);

  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<KrakenSceneHandle | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  const prevSelectedRef = useRef<WorldZone | null>(null);
  const inputRef = useRef<ControlInput>({ forward: 0, turn: 0, boost: false });
  const craftRef = useRef<CraftState>({ x: 0, z: 0, yaw: 0, speed: 0 });
  const keysRef = useRef(new Set<string>());
  const joyOriginRef = useRef<{ id: number; cx: number; cy: number } | null>(null);
  const joyWrapRef = useRef<HTMLDivElement>(null);
  const joyKnobRef = useRef<HTMLDivElement>(null);
  const joyStickVecRef = useRef({ forward: 0, turn: 0 });
  const boostBtnRef = useRef<HTMLButtonElement>(null);
  const boostPointerIdRef = useRef<number | null>(null);
  const mobileBoostRef = useRef(false);
  const brakeBtnRef = useRef<HTMLButtonElement>(null);
  const brakePointerIdRef = useRef<number | null>(null);
  const mobileBrakeRef = useRef(false);

  // Live HUD refs (updated at 60fps via rAF with zero React re-renders)
  const speedBoxRef = useRef<HTMLDivElement>(null);
  const speedValRef = useRef<HTMLSpanElement>(null);
  const speedArcRef = useRef<SVGPathElement>(null);
  const speedModeRef = useRef<HTMLSpanElement>(null);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const keyWRef = useRef<HTMLSpanElement>(null);
  const keyARef = useRef<HTMLSpanElement>(null);
  const keySRef = useRef<HTMLSpanElement>(null);
  const keyDRef = useRef<HTMLSpanElement>(null);
  const keyShiftRef = useRef<HTMLSpanElement>(null);

  const detectMobileDevice = () =>
    typeof window !== 'undefined' &&
    (window.innerWidth <= 920 ||
      window.matchMedia('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024));

  const detectPortrait = () =>
    typeof window !== 'undefined' && window.innerHeight > window.innerWidth;

  const [isMobile, setIsMobile] = useState(detectMobileDevice);
  const [isPortrait, setIsPortrait] = useState(detectPortrait);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [selectedZone, setSelectedZone] = useState<WorldZone | null>(null);
  const [promptZone, setPromptZone] = useState<WorldZone | null>(null);
  const [inOuterZone, setInOuterZone] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loaderFading, setLoaderFading] = useState(false);
  const [loaderMounted, setLoaderMounted] = useState(true);
  const [audioOpen, setAudioOpen] = useState(false);
  const [pilotsOpen, setPilotsOpen] = useState(false);
  const [multiplayer, setMultiplayer] = useState<MultiplayerHudState>(() => ({
    connected: false,
    onlineCount: 1,
    localPilot: {
      id: 'local',
      number: 1,
      username: formatGuestUsername(1),
      color: getPilotAccentColor(1),
      joinedAt: 0,
      isLocal: true,
    },
    pilots: [],
  }));
  const multiplayerRef = useRef<MultiplayerClient | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);
  const [micOn, setMicOn] = useState(false);
  const micOnRef = useRef(false);
  const pttActiveRef = useRef(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingMap, setSpeakingMap] = useState<Record<string, boolean>>({});
  const [micOnMap, setMicOnMap] = useState<Record<string, boolean>>({});
  const [chatOpen, setChatOpen] = useState(false);
  const chatOpenRef = useRef(false);
  const [chatDraft, setChatDraft] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toastIds, setToastIds] = useState<string[]>([]);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const chatFeedRef = useRef<HTMLDivElement>(null);
  const toastTimersRef = useRef<number[]>([]);
  const announceTimerRef = useRef<number>(0);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [moderation, setModeration] = useState<ModerationStatus>({
    banned: false,
    mutedText: false,
    mutedVoice: false,
    reason: '',
    expiresAt: null,
    kickedReason: null,
  });
  const moderationRef = useRef(moderation);
  moderationRef.current = moderation;
  const [audioVolumes, setAudioVolumes] = useState<AudioVolumes>({
    master: 0.50,
    music: 0.80,
    engine: 0.10,
    environment: 0.70,
    interface: 0.70,
    voice: 0.90,
  });
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [cinemaPhase, setCinemaPhase] = useState<CinemaTransitionPhase>('NONE');
  const cinemaPhaseRef = useRef<CinemaTransitionPhase>('NONE');
  const cinemaTimerRef = useRef<number>(0);
  const audioPanelRef = useRef<HTMLDivElement>(null);
  const prevBusLevelsRef = useRef<AudioVolumes>({
    master: 0.50,
    music: 0.80,
    engine: 0.10,
    environment: 0.70,
    interface: 0.70,
    voice: 0.90,
  });

  const activeZone = zones.find((z) => z.id === activeZoneId) || null;
  const promptVisible = Boolean(activeZone && !selectedZone);

  useEffect(() => {
    if (activeZone) setPromptZone(activeZone);
  }, [activeZone]);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen && chatFeedRef.current) {
      chatFeedRef.current.scrollTop = chatFeedRef.current.scrollHeight;
    }
  }, [chatOpen, messages]);

  useEffect(() => {
    voiceRef.current?.setOutputVolume(audioVolumes.master * audioVolumes.voice);
  }, [audioVolumes.master, audioVolumes.voice]);

  useEffect(() => {
    if (!voiceError) return;
    const id = window.setTimeout(() => setVoiceError(null), 4000);
    return () => window.clearTimeout(id);
  }, [voiceError]);

  useEffect(() => {
    const onResize = () => {
      setIsMobile(detectMobileDevice());
      setIsPortrait(detectPortrait());
    };
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!audioOpen && !pilotsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (audioPanelRef.current && !audioPanelRef.current.contains(e.target as Node)) {
        setAudioOpen(false);
        setPilotsOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setAudioOpen(false);
        setPilotsOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [audioOpen, pilotsOpen]);

  // Mount Three.js KrakenScene once (never tear down & restart when async CMS zones arrive)
  const initialZonesRef = useRef(zones);
  const initialMobileRef = useRef(isMobile);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const sound = createSoundEngine({ isMobile: initialMobileRef.current });
    soundRef.current = sound;
    setAudioVolumes(sound.getVolumes());
    const unsubAudio = sound.onStateChange(() => {
      setAudioVolumes(sound.getVolumes());
      setAudioUnlocked(sound.isUnlocked());
    });

    const handle = createKrakenScene({
      container: el,
      zones: initialZonesRef.current,
      isMobile: initialMobileRef.current,
      soundEngine: sound,
      inputRef,
      craftRef,
      onActiveZoneChange: setActiveZoneId,
      onSelectZone: setSelectedZone,
      onOuterZoneChange: setInOuterZone,
      onCinemaSequenceStart: () => {
        if (cinemaPhaseRef.current !== 'NONE') return;
        window.clearTimeout(cinemaTimerRef.current);
        cinemaPhaseRef.current = 'DOOR_CLOSING_WAIT';
        setCinemaPhase('DOOR_CLOSING_WAIT');
        setAudioOpen(false);
        setPilotsOpen(false);
        keysRef.current.clear();
        joyOriginRef.current = null;
        joyStickVecRef.current = { forward: 0, turn: 0 };
        mobileBoostRef.current = false;
        boostPointerIdRef.current = null;
        mobileBrakeRef.current = false;
        brakePointerIdRef.current = null;
        if (joyKnobRef.current) joyKnobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
        joyWrapRef.current?.classList.remove('is-active');
        boostBtnRef.current?.classList.remove('is-active');
        brakeBtnRef.current?.classList.remove('is-active');
        inputRef.current = { forward: 0, turn: 0, boost: false };
      },
      onCinemaBlackoutStart: () => {
        if (cinemaPhaseRef.current !== 'DOOR_CLOSING_WAIT' && cinemaPhaseRef.current !== 'NONE') return;
        window.clearTimeout(cinemaTimerRef.current);
        cinemaPhaseRef.current = 'FADING_TO_BLACK';
        setCinemaPhase('FADING_TO_BLACK');
        sound.setCinematicFade(0.0, 1.35);
        cinemaTimerRef.current = window.setTimeout(() => {
          cinemaPhaseRef.current = 'POPUP';
          setCinemaPhase('POPUP');
        }, 1350);
      },
      onLocalFlightUpdate: (snapshot) => {
        multiplayerRef.current?.publishFlight(snapshot);
      },
      onReady: () => setSceneReady(true),
    });
    sceneRef.current = handle;

    let mp: MultiplayerClient | null = null;
    const voice = createVoiceChatManager({
      sendSignal: (signal) => {
        mp?.sendRtcSignal(signal);
      },
      onLocalStateChange: ({ micOn: nextMic, speaking, error }) => {
        micOnRef.current = nextMic;
        setMicOn(nextMic);
        setLocalSpeaking(speaking);
        if (error) setVoiceError(error);
        mp?.sendVoiceState(nextMic, speaking);
      },
      onRemoteSpeakingChange: (peerId, speaking) => {
        setSpeakingMap((prev) => (prev[peerId] === speaking ? prev : { ...prev, [peerId]: speaking }));
        handle.setRemotePilotSpeaking(peerId, speaking);
      },
    });
    const initVols = sound.getVolumes();
    voice.setOutputVolume(initVols.master * initVols.voice);
    voiceRef.current = voice;

    mp = createMultiplayerClient({
      onRosterChange: (hud) => {
        setMultiplayer(hud);
        voice.setLocalId(hud.localPilot.id);
        voice.syncPeers(hud.pilots.map((p) => p.id));
      },
      onLocalPilotAssigned: (pilot) => {
        handle.applyPilotIdentity(pilot.number, pilot.color);
      },
      onRemoteFlight: (packet) => {
        handle.pushRemoteFlight(packet);
      },
      onRemoteLeave: (id) => {
        handle.removeRemotePilot(id);
        setSpeakingMap((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setMicOnMap((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      },
      onChatHistory: (history) => {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = [...history.filter((m) => !seen.has(m.id)), ...prev];
          return merged.slice(-50);
        });
      },
      onChatMessage: (msg) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev.slice(-49), msg];
        });
        if (!msg.isLocal) {
          sound.playUiHover();
          if (!chatOpenRef.current) {
            setUnreadCount((c) => Math.min(99, c + 1));
            setToastIds((prev) => [...prev.slice(-2), msg.id]);
            const timerId = window.setTimeout(() => {
              setToastIds((prev) => prev.filter((id) => id !== msg.id));
            }, 6500);
            toastTimersRef.current.push(timerId);
          }
        }
      },
      onDeleteMessage: (messageId) => {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
        setToastIds((prev) => prev.filter((id) => id !== messageId));
      },
      onClearChat: () => {
        setMessages([]);
        setToastIds([]);
        setUnreadCount(0);
      },
      onModerationChange: (nextMod) => {
        setModeration(nextMod);
        if (nextMod.mutedVoice || nextMod.banned || nextMod.kickedReason) {
          pttActiveRef.current = false;
          void voice.setMicActive(false);
        }
        if (nextMod.banned || nextMod.kickedReason) {
          setChatOpen(false);
          setPilotsOpen(false);
          setAudioOpen(false);
        }
      },
      onAnnouncement: (text) => {
        setAnnouncement(text);
        sound.playModalOpen();
        window.clearTimeout(announceTimerRef.current);
        announceTimerRef.current = window.setTimeout(() => setAnnouncement(null), 10000);
      },
      onRecallAll: () => {
        handle.teleportToOrigin();
      },
      onRtcSignal: (signal) => {
        voice.handleSignal(signal);
      },
      onVoiceState: ({ id, micOn: remoteMic, speaking }) => {
        setMicOnMap((prev) => (prev[id] === remoteMic ? prev : { ...prev, [id]: remoteMic }));
        setSpeakingMap((prev) => (prev[id] === speaking ? prev : { ...prev, [id]: speaking }));
        handle.setRemotePilotSpeaking(id, speaking);
      },
    });
    multiplayerRef.current = mp;

    return () => {
      window.clearTimeout(cinemaTimerRef.current);
      window.clearTimeout(announceTimerRef.current);
      toastTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      toastTimersRef.current = [];
      voice.dispose();
      voiceRef.current = null;
      mp?.dispose();
      multiplayerRef.current = null;
      unsubAudio();
      handle.dispose();
      sound.dispose();
      sceneRef.current = null;
      soundRef.current = null;
    };
  }, []);

  useEffect(() => {
    const blocked = moderation.banned || Boolean(moderation.kickedReason);
    sceneRef.current?.setPaused(!!selectedZone || blocked);
    soundRef.current?.setDucked(!!selectedZone || blocked);
    if (selectedZone && !prevSelectedRef.current) {
      soundRef.current?.playModalOpen();
      resetJoy();
      setMobileBoost(false);
      setMobileBrake(false);
    } else if (!selectedZone && prevSelectedRef.current) {
      soundRef.current?.playModalClose();
    }
    prevSelectedRef.current = selectedZone;
  }, [selectedZone, moderation.banned, moderation.kickedReason]);

  // 60fps HUD speedometer & reactive keycap telemetry loop
  useEffect(() => {
    let raf = 0;
    let smoothedSpeed = 0;
    const updateHud = () => {
      raf = requestAnimationFrame(updateHud);
      const rawSpeed = craftRef.current.speed;
      smoothedSpeed += (rawSpeed - smoothedSpeed) * 0.2;
      const knots = Math.round(smoothedSpeed * 18);
      const pct = Math.min(100, Math.max(0, (smoothedSpeed / 26) * 100));
      const boosting = inputRef.current.boost && inputRef.current.forward > 0.05;

      if (speedValRef.current) {
        speedValRef.current.textContent = String(knots).padStart(3, '0');
      }
      if (speedArcRef.current) {
        speedArcRef.current.style.strokeDashoffset = String(100 - pct);
      }
      if (speedModeRef.current) {
        speedModeRef.current.textContent =
          knots < 8 ? 'HOVER' : boosting ? 'BOOST' : 'FLYING';
      }
      if (speedBoxRef.current) {
        speedBoxRef.current.classList.toggle('is-boosting', boosting && knots >= 8);
      }

      const litCount = Math.round((pct / 100) * 16);
      for (let i = 0; i < 16; i++) {
        const seg = barRefs.current[i];
        if (!seg) continue;
        const lit = i < litCount;
        seg.classList.toggle('lit', lit);
        seg.classList.toggle('boost', lit && (i >= 11 || boosting));
      }

      const k = keysRef.current;
      keyWRef.current?.classList.toggle('active', k.has('KeyW') || k.has('ArrowUp'));
      keyARef.current?.classList.toggle('active', k.has('KeyA') || k.has('ArrowLeft'));
      keySRef.current?.classList.toggle('active', k.has('KeyS') || k.has('ArrowDown'));
      keyDRef.current?.classList.toggle('active', k.has('KeyD') || k.has('ArrowRight'));
      keyShiftRef.current?.classList.toggle('active', k.has('ShiftLeft') || k.has('ShiftRight'));
    };
    raf = requestAnimationFrame(updateHud);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Smooth 0% -> 100% startup loader until 3D shaders & first frames are ready
  useEffect(() => {
    if (!loaderMounted) return;
    let raf = 0;
    let fadeTimer = 0;
    let unmountTimer = 0;
    const tick = () => {
      setLoadProgress((prev) => {
        if (sceneReady) {
          const next = Math.min(100, prev + 8);
          if (next === 100 && !fadeTimer) {
            soundRef.current?.playBootReady();
            fadeTimer = window.setTimeout(() => {
              setLoaderFading(true);
              unmountTimer = window.setTimeout(() => setLoaderMounted(false), 420);
            }, 180);
          }
          return next;
        }
        return Math.min(86, prev + Math.max(1.2, (86 - prev) * 0.08));
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fadeTimer);
      clearTimeout(unmountTimer);
    };
  }, [sceneReady, loaderMounted]);

  const handleReturnToFlight = () => {
    if (cinemaPhaseRef.current !== 'POPUP') return;
    window.clearTimeout(cinemaTimerRef.current);
    soundRef.current?.playUiClick();
    sceneRef.current?.exitCinemaEntry();
    soundRef.current?.setCinematicFade(1.0, 0.85);
    cinemaPhaseRef.current = 'FADING_FROM_BLACK';
    setCinemaPhase('FADING_FROM_BLACK');
    cinemaTimerRef.current = window.setTimeout(() => {
      cinemaPhaseRef.current = 'NONE';
      setCinemaPhase('NONE');
    }, 760);
  };

  const handleEnterMushirom = () => {
    soundRef.current?.playUiClick();
    window.location.assign('https://mushirom.site');
  };

  // Keyboard flight controls
  useEffect(() => {
    const sync = () => {
      if (cinemaPhaseRef.current !== 'NONE') {
        inputRef.current.forward = 0;
        inputRef.current.turn = 0;
        inputRef.current.boost = false;
        return;
      }
      const k = keysRef.current;
      let forward = 0;
      let turn = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) forward += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) forward -= 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) turn -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) turn += 1;
      inputRef.current.forward = forward;
      inputRef.current.turn = turn;
      inputRef.current.boost = k.has('ShiftLeft') || k.has('ShiftRight');
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (cinemaPhaseRef.current === 'POPUP') {
        if (e.code === 'Escape') {
          handleReturnToFlight();
        }
        return;
      }
      if (cinemaPhaseRef.current !== 'NONE') return;
      if (e.code === 'KeyT' && !e.repeat && !selectedZone) {
        e.preventDefault();
        keysRef.current.clear();
        sync();
        setChatOpen(true);
        setUnreadCount(0);
        setToastIds([]);
        requestAnimationFrame(() => chatInputRef.current?.focus());
        return;
      }
      if (e.code === 'KeyV' && !e.repeat && !selectedZone) {
        if (moderationRef.current.mutedVoice || moderationRef.current.banned || moderationRef.current.kickedReason) {
          setVoiceError('Voice comms muted by administrator.');
          return;
        }
        soundRef.current?.unlock();
        voiceRef.current?.unlockPlayback();
        if (!micOnRef.current) {
          pttActiveRef.current = true;
          void voiceRef.current?.setMicActive(true);
        }
        return;
      }
      if ((e.code === 'Escape' || (e.code === 'KeyE' && !e.repeat)) && selectedZone) {
        setSelectedZone(null);
        return;
      }
      if ((e.code === 'KeyE' || e.code === 'Enter') && !e.repeat && !selectedZone && activeZone) {
        setSelectedZone(activeZone);
        return;
      }
      keysRef.current.add(e.code);
      sync();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyV' && pttActiveRef.current) {
        pttActiveRef.current = false;
        void voiceRef.current?.setMicActive(false);
      }
      keysRef.current.delete(e.code);
      sync();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [activeZone, selectedZone]);

  // Mobile Virtual Joystick & Multitouch Boost / Brake
  const maxJoy = 34;
  const syncMobileInput = () => {
    const joy = joyStickVecRef.current;
    const braking = mobileBrakeRef.current;
    const boosting = mobileBoostRef.current && !braking;
    inputRef.current.turn = joy.turn;
    inputRef.current.boost = boosting;
    if (braking) {
      inputRef.current.forward = -1;
      return;
    }
    inputRef.current.forward = boosting
      ? joy.forward < -0.1
        ? joy.forward
        : Math.max(joy.forward, 0.92)
      : joy.forward;
  };

  const updateJoy = (clientX: number, clientY: number) => {
    if (cinemaPhaseRef.current !== 'NONE') return;
    const origin = joyOriginRef.current;
    if (!origin) return;
    const dx = clientX - origin.cx;
    const dy = clientY - origin.cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxJoy);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;

    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;
    }

    const normMag = clamped / maxJoy;
    const deadzone = 0.1;
    if (normMag <= deadzone) {
      joyStickVecRef.current = { forward: 0, turn: 0 };
      syncMobileInput();
      return;
    }

    const scaled = (normMag - deadzone) / (1 - deadzone);
    const normX = Math.cos(angle) * scaled;
    const normY = Math.sin(angle) * scaled;
    const progressiveTurn = Math.sign(normX) * Math.pow(Math.abs(normX), 1.2);

    // Keep lateral steering smooth without accidentally triggering airbrake on slight downward thumb drift
    let forward = 0;
    if (normY < 0) {
      forward = -normY;
    } else if (normY > 0.36) {
      forward = -((normY - 0.36) / 0.64);
    }

    joyStickVecRef.current = { forward, turn: progressiveTurn };
    syncMobileInput();
  };

  const resetJoy = () => {
    joyOriginRef.current = null;
    joyStickVecRef.current = { forward: 0, turn: 0 };
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    joyWrapRef.current?.classList.remove('is-active');
    syncMobileInput();
  };

  const setMobileBoost = (active: boolean) => {
    if (cinemaPhaseRef.current !== 'NONE' && active) return;
    mobileBoostRef.current = active;
    boostBtnRef.current?.classList.toggle('is-active', active);
    syncMobileInput();
  };

  const setMobileBrake = (active: boolean) => {
    if (cinemaPhaseRef.current !== 'NONE' && active) return;
    mobileBrakeRef.current = active;
    brakeBtnRef.current?.classList.toggle('is-active', active);
    syncMobileInput();
  };

  useEffect(() => {
    const releaseAllInputs = () => {
      keysRef.current.clear();
      joyOriginRef.current = null;
      joyStickVecRef.current = { forward: 0, turn: 0 };
      mobileBoostRef.current = false;
      boostPointerIdRef.current = null;
      mobileBrakeRef.current = false;
      brakePointerIdRef.current = null;
      if (joyKnobRef.current) joyKnobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
      joyWrapRef.current?.classList.remove('is-active');
      boostBtnRef.current?.classList.remove('is-active');
      brakeBtnRef.current?.classList.remove('is-active');
      inputRef.current = { forward: 0, turn: 0, boost: false };
      if (pttActiveRef.current) {
        pttActiveRef.current = false;
        void voiceRef.current?.setMicActive(false);
      }
    };
    const onVisibility = () => {
      if (document.hidden) releaseAllInputs();
    };
    window.addEventListener('blur', releaseAllInputs);
    window.addEventListener('pagehide', releaseAllInputs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', releaseAllInputs);
      window.removeEventListener('pagehide', releaseAllInputs);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const handleToggleFullscreen = async (lockLandscape = false) => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const activeFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);

    try {
      if (!activeFs || lockLandscape) {
        if (!activeFs) {
          if (rootEl.requestFullscreen) {
            await rootEl.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
          } else if (rootEl.webkitRequestFullscreen) {
            await rootEl.webkitRequestFullscreen();
          }
        }
        const orient = screen.orientation as
          | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
          | undefined;
        await orient?.lock?.('landscape').catch(() => {});
      } else {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      }
    } catch {
      // Ignore browser gesture/iOS Safari restrictions gracefully
    }
  };

  const handleVolumeChange = (channel: AudioBusKey, pct: number) => {
    soundRef.current?.unlock();
    const val = Math.min(1, Math.max(0, pct / 100));
    if (val > 0.01) prevBusLevelsRef.current[channel] = val;
    soundRef.current?.setVolume(channel, val);
  };

  const toggleChannelMute = (channel: AudioBusKey) => {
    soundRef.current?.unlock();
    const cur = audioVolumes[channel];
    const restore = prevBusLevelsRef.current[channel] > 0.05 ? prevBusLevelsRef.current[channel] : 0.8;
    soundRef.current?.setVolume(channel, cur > 0.01 ? 0 : restore);
    soundRef.current?.playUiClick();
  };

  const audioChannels: { key: AudioBusKey; label: string }[] = [
    { key: 'master', label: 'Master' },
    { key: 'music', label: 'Music' },
    { key: 'engine', label: 'Engine' },
    { key: 'environment', label: 'Ocean & Wind' },
    { key: 'interface', label: 'Interface' },
    { key: 'voice', label: 'Voice Chat' },
  ];
  const isMasterMuted = audioVolumes.master <= 0.01;

  const handleToggleMic = () => {
    if (moderation.mutedVoice || moderation.banned || moderation.kickedReason) {
      setVoiceError('Voice comms muted by administrator.');
      return;
    }
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    voiceRef.current?.unlockPlayback();
    pttActiveRef.current = false;
    void voiceRef.current?.toggleMic();
  };

  const handleSendChat = (e?: React.FormEvent) => {
    e?.preventDefault();
    const sent = multiplayerRef.current?.sendChat(chatDraft);
    if (sent) {
      soundRef.current?.playUiClick();
      setChatDraft('');
    }
  };

  const formatChatTime = (ts: number) => {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const toastMessages = !chatOpen
    ? messages.filter((m) => toastIds.includes(m.id)).slice(-3)
    : [];

  return (
    <div className={`cyber-world${cinemaPhase !== 'NONE' ? ' is-cinema-transition' : ''}`}>
      <div className="cyber-canvas-container" ref={containerRef} />
      <div className="cyber-vignette" />

      {loaderMounted && (
        <div className={`cyber-loader${loaderFading ? ' fade-out' : ''}`} aria-label="Loading 3D scene">
          <div className="cyber-loader-inner">
            <svg
              className="cyber-loader-pixel-ship"
              viewBox="0 0 16 16"
              width="72"
              height="72"
              shapeRendering="crispEdges"
              aria-hidden="true"
            >
              {/* Tip of Kraken-09 Interceptor (pixel art) */}
              <rect x="7" y="1" width="2" height="2" fill="#ff0033" />
              <rect x="7" y="3" width="2" height="2" fill="#2c2e3b" />
              <rect x="6" y="4" width="1" height="2" fill="#ff0033" />
              <rect x="9" y="4" width="1" height="2" fill="#ff0033" />
              <rect x="6" y="5" width="4" height="3" fill="#1b1c24" />
              <rect x="7" y="6" width="2" height="3" fill="#ff3355" />
              <rect x="5" y="7" width="1" height="3" fill="#ff0033" />
              <rect x="10" y="7" width="1" height="3" fill="#ff0033" />
              <rect x="5" y="8" width="6" height="3" fill="#13141b" />
              <rect x="7" y="9" width="2" height="2" fill="#ff8877" />
              <rect x="3" y="10" width="2" height="2" fill="#ff0033" />
              <rect x="11" y="10" width="2" height="2" fill="#ff0033" />
              <rect x="4" y="11" width="8" height="3" fill="#1b1c24" />
              <rect x="1" y="12" width="3" height="2" fill="#ff0033" />
              <rect x="12" y="12" width="3" height="2" fill="#ff0033" />
              <rect x="2" y="13" width="12" height="2" fill="#0d0e14" />
              <rect x="6" y="12" width="4" height="2" fill="#550618" />
            </svg>

            <div className="cyber-loader-bar-track">
              <div className="cyber-loader-bar-fill" style={{ width: `${Math.round(loadProgress)}%` }} />
            </div>
            <div className="cyber-loader-percent">{Math.round(loadProgress)}%</div>
          </div>
        </div>
      )}

      <div className="cyber-hud">
        <div className="hud-top">
          <div className="brand-block">
            <div className="brand-tag">KRAKEN-01</div>
            <div className="brand-title">Nurmuhammad&apos;s World</div>
            <div className="brand-sub">
              {settings.keywords.replace(/open\s*source/gi, 'Software Developer')}
            </div>
            <div className="cyber-pilot-tag" aria-label={`Assigned callsign ${multiplayer.localPilot.username}`}>
              <span
                className="cyber-pilot-swatch"
                style={{
                  backgroundColor: multiplayer.localPilot.color,
                  boxShadow: `0 0 8px ${multiplayer.localPilot.color}`,
                }}
                aria-hidden="true"
              />
              <span>{multiplayer.localPilot.username.toUpperCase()}</span>
            </div>
          </div>

          <div className="hud-top-right" ref={audioPanelRef}>
            <div className="hud-nav-row">
              <button
                type="button"
                className={`cyber-btn cyber-mic-btn${micOn ? ' live' : ''}${localSpeaking ? ' speaking' : ''}${moderation.mutedVoice ? ' is-muted-admin' : ''}`}
                aria-pressed={micOn}
                aria-label={moderation.mutedVoice ? 'Voice muted by admin' : micOn ? 'Mute microphone' : 'Enable voice chat microphone'}
                title={
                  moderation.mutedVoice
                    ? 'Voice muted by administrator'
                    : isMobile
                      ? 'Toggle Voice Mic'
                      : 'Toggle Mic (or hold V to talk)'
                }
                onMouseEnter={() => soundRef.current?.playUiHover()}
                onClick={handleToggleMic}
              >
                {micOn ? <Mic size={13} /> : <MicOff size={13} />}
                <span>{moderation.mutedVoice ? 'MUTED' : micOn ? (localSpeaking ? 'TALKING' : 'MIC ON') : 'MIC'}</span>
              </button>
              <button
                type="button"
                className={`cyber-btn cyber-online-pill${pilotsOpen ? ' active' : ''}`}
                aria-expanded={pilotsOpen}
                aria-label={`${multiplayer.onlineCount} pilots online`}
                onMouseEnter={() => soundRef.current?.playUiHover()}
                onClick={() => {
                  soundRef.current?.unlock();
                  soundRef.current?.playUiClick();
                  voiceRef.current?.unlockPlayback();
                  setAudioOpen(false);
                  setPilotsOpen((prev) => !prev);
                }}
              >
                <span className="online-green-dot" aria-hidden="true" />
                <span className="online-count-num">{multiplayer.onlineCount}</span>
                <span className="online-count-label">ONLINE</span>
              </button>
              {isMobile && (
                <button
                  type="button"
                  className={`cyber-btn${isFullscreen ? ' active' : ''}`}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  onClick={() => handleToggleFullscreen(false)}
                >
                  {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  <span>{isFullscreen ? 'EXIT FULL' : 'FULL'}</span>
                </button>
              )}
              <button
                type="button"
                className={`cyber-btn cyber-audio-toggle${audioOpen ? ' active' : ''}`}
                aria-expanded={audioOpen}
                aria-label="Audio mixer controls"
                onMouseEnter={() => soundRef.current?.playUiHover()}
                onClick={() => {
                  soundRef.current?.unlock();
                  soundRef.current?.playUiClick();
                  voiceRef.current?.unlockPlayback();
                  setPilotsOpen(false);
                  setAudioOpen((prev) => !prev);
                }}
              >
                {isMasterMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                <span>AUDIO</span>
              </button>
            </div>

            {voiceError && (
              <div className="cyber-voice-toast" role="status">
                {voiceError}
              </div>
            )}

            {pilotsOpen && (
              <div className="cyber-pilots-panel" role="dialog" aria-label="Online pilots">
                <div className="cyber-audio-header">
                  <span>OCEAN SQUADRON</span>
                  <span className={`cyber-audio-status${multiplayer.connected ? ' live' : ''}`}>
                    {multiplayer.connected ? '1:1 SYNC' : 'LOCAL'}
                  </span>
                </div>
                <div className="cyber-pilots-list">
                  {(multiplayer.pilots.length > 0 ? multiplayer.pilots : [multiplayer.localPilot]).map((pilot) => {
                    const isPilotSpeaking = pilot.isLocal ? localSpeaking : Boolean(speakingMap[pilot.id]);
                    const isPilotMicOn = pilot.isLocal ? micOn : Boolean(micOnMap[pilot.id]);
                    return (
                      <div
                        key={pilot.id}
                        className={`cyber-pilot-row${pilot.isLocal ? ' is-self' : ''}${isPilotSpeaking ? ' is-speaking' : ''}`}
                      >
                        <span
                          className="cyber-pilot-swatch"
                          style={{
                            backgroundColor: pilot.color,
                            boxShadow: `0 0 8px ${pilot.color}`,
                          }}
                          aria-hidden="true"
                        />
                        <span className="cyber-pilot-name">{pilot.username.toUpperCase()}</span>
                        {isPilotSpeaking ? (
                          <span className="cyber-pilot-speaking" aria-label="Speaking">
                            <i /><i /><i />
                          </span>
                        ) : isPilotMicOn ? (
                          <Mic size={11} className="cyber-pilot-mic-idle" />
                        ) : null}
                        {pilot.isLocal && <span className="cyber-pilot-you">YOU</span>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {audioOpen && (
              <div className="cyber-audio-panel" role="dialog" aria-label="Audio mixer">
                <div className="cyber-audio-header">
                  <span>3D AUDIO MIXER</span>
                  <span className={`cyber-audio-status${audioUnlocked && !isMasterMuted ? ' live' : ''}`}>
                    {isMasterMuted ? 'MUTED' : audioUnlocked ? 'SPATIAL 3D' : 'STANDBY'}
                  </span>
                </div>
                <div className="cyber-audio-rows">
                  {audioChannels.map(({ key, label }) => {
                    const pct = Math.round(audioVolumes[key] * 100);
                    const chMuted = pct <= 1;
                    return (
                      <div key={key} className="cyber-audio-row">
                        <div className="cyber-audio-label-line">
                          <button
                            type="button"
                            className={`cyber-audio-ch-mute${chMuted ? ' muted' : ''}`}
                            onClick={() => toggleChannelMute(key)}
                            aria-label={`Toggle ${label} mute`}
                          >
                            {chMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                            <span>{label}</span>
                          </button>
                          <span className="cyber-audio-pct">{pct}%</span>
                        </div>
                        <input
                          type="range"
                          className="cyber-audio-slider"
                          min={0}
                          max={100}
                          value={pct}
                          aria-label={`${label} volume`}
                          style={{ '--pct': `${pct}%` } as React.CSSProperties}
                          onChange={(e) => handleVolumeChange(key, Number(e.target.value))}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Proximity Terminal Prompt */}
      {promptZone && (
        <div
          className={`cyber-prompt${promptVisible ? ' is-visible' : ''}`}
          aria-hidden={!promptVisible}
        >
          <div className="cyber-prompt-meta">
            <span className="cyber-prompt-eyebrow">{promptZone.subtitle}</span>
            <strong>{promptZone.title}</strong>
          </div>
          <button
            type="button"
            className="cyber-btn active"
            disabled={!promptVisible}
            tabIndex={promptVisible ? 0 : -1}
            onMouseEnter={() => {
              if (promptVisible) soundRef.current?.playUiHover();
            }}
            onClick={() => {
              if (!promptVisible) return;
              soundRef.current?.playUiClick();
              setSelectedZone(promptZone);
            }}
          >
            <span>
              {promptZone.project?.id === 'mushirom' || /mushirom/i.test(promptZone.title)
                ? isMobile
                  ? 'EXPLORE MUSHIROM'
                  : '[E] EXPLORE MUSHIROM'
                : isMobile
                  ? 'OPEN'
                  : '[E] OPEN'}
            </span>
            <ArrowUpRight size={14} />
          </button>
        </div>
      )}

      {inOuterZone && !activeZone && !selectedZone && (
        <div className="cyber-perimeter-notice" role="status">
          <span className="pulse-dot" />
          <span>OPEN SEA PERIMETER · AUTO-RETURN</span>
        </div>
      )}

      {/* Bottom-Center Cyberpunk Speedometer */}
      {!selectedZone && (
        <div
          ref={speedBoxRef}
          className={`cyber-speedometer${loaderFading || !loaderMounted ? ' is-entered' : ''}`}
          aria-label="Ship speed telemetry"
        >
          <div className="speedo-arc-wrap">
            <svg className="speedo-svg" viewBox="0 0 196 64" aria-hidden="true">
              <defs>
                <linearGradient id="speedoGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#9fb8e8" />
                  <stop offset="45%" stopColor="#ff0033" />
                  <stop offset="100%" stopColor="#ff7799" />
                </linearGradient>
              </defs>
              <path className="speedo-arc-bg" d="M 22 58 A 76 52 0 0 1 174 58" pathLength={100} />
              <path className="speedo-arc-ticks" d="M 16 58 A 82 58 0 0 1 180 58" pathLength={100} />
              <path
                ref={speedArcRef}
                className="speedo-arc-fill"
                d="M 22 58 A 76 52 0 0 1 174 58"
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset="100"
              />
            </svg>
            <div className="speedo-center-readout">
              <span className="speedo-label-top">SPEED</span>
              <div className="speedo-value-row">
                <span ref={speedValRef} className="speedo-value">000</span>
                <span className="speedo-unit">KM/H</span>
              </div>
            </div>
          </div>

          <div className="speedo-bars" aria-hidden="true">
            {Array.from({ length: 16 }, (_, i) => (
              <span
                key={i}
                ref={(el) => {
                  barRefs.current[i] = el;
                }}
                className="speedo-bar-seg"
              />
            ))}
          </div>

          <div className="speedo-footer">
            <span>POWER</span>
            <span ref={speedModeRef} className="speedo-mode">HOVER</span>
          </div>
        </div>
      )}

      {/* Desktop Right-Side Control Hint */}
      {!isMobile && !selectedZone && (
        <aside className="cyber-controls-hint" aria-label="Flight controls">
          <div className="hint-header">CONTROLS</div>
          <div className="hint-wasd-grid">
            <div className="hint-row">
              <span ref={keyWRef} className="cyber-key">W</span>
            </div>
            <div className="hint-row">
              <span ref={keyARef} className="cyber-key">A</span>
              <span ref={keySRef} className="cyber-key">S</span>
              <span ref={keyDRef} className="cyber-key">D</span>
            </div>
          </div>
          <div className="hint-boost-row">
            <span ref={keyShiftRef} className="cyber-key wide">SHIFT</span>
            <span>BOOST</span>
          </div>
        </aside>
      )}

      {/* Mobile Left Flight Joystick & Right Brake/Boost Controls */}
      {isMobile && !selectedZone && (
        <>
          <div
            ref={joyWrapRef}
            className="cyber-joystick-wrap"
            onTouchStart={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div
              className="cyber-joystick"
              aria-label="Flight joystick"
              onPointerDown={(e) => {
                e.stopPropagation();
                soundRef.current?.unlock();
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                joyOriginRef.current = {
                  id: e.pointerId,
                  cx: rect.left + rect.width / 2,
                  cy: rect.top + rect.height / 2,
                };
                joyWrapRef.current?.classList.add('is-active');
                updateJoy(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (joyOriginRef.current?.id === e.pointerId) updateJoy(e.clientX, e.clientY);
              }}
              onPointerUp={(e) => {
                if (joyOriginRef.current?.id === e.pointerId) resetJoy();
              }}
              onPointerCancel={resetJoy}
              onLostPointerCapture={resetJoy}
            >
              <div className="cyber-joystick-ring" />
              <div ref={joyKnobRef} className="cyber-joystick-knob" />
            </div>
            <span className="cyber-joystick-label">MOVE</span>
          </div>

          <div
            className="cyber-right-controls"
            onTouchStart={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button
              ref={brakeBtnRef}
              type="button"
              className="cyber-brake-btn"
              aria-label="Stop ship"
              onPointerDown={(e) => {
                e.stopPropagation();
                soundRef.current?.unlock();
                e.currentTarget.setPointerCapture(e.pointerId);
                brakePointerIdRef.current = e.pointerId;
                setMobileBrake(true);
              }}
              onPointerUp={(e) => {
                if (brakePointerIdRef.current === e.pointerId) {
                  brakePointerIdRef.current = null;
                  setMobileBrake(false);
                }
              }}
              onPointerCancel={() => {
                brakePointerIdRef.current = null;
                setMobileBrake(false);
              }}
              onLostPointerCapture={() => {
                brakePointerIdRef.current = null;
                setMobileBrake(false);
              }}
            >
              <ArrowDown size={15} strokeWidth={2.4} />
              <span>STOP</span>
            </button>

            <div className="cyber-boost-wrap">
              <button
                ref={boostBtnRef}
                type="button"
                className="cyber-boost-btn"
                aria-label="Speed boost"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundRef.current?.unlock();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  boostPointerIdRef.current = e.pointerId;
                  setMobileBoost(true);
                }}
                onPointerUp={(e) => {
                  if (boostPointerIdRef.current === e.pointerId) {
                    boostPointerIdRef.current = null;
                    setMobileBoost(false);
                  }
                }}
                onPointerCancel={() => {
                  boostPointerIdRef.current = null;
                  setMobileBoost(false);
                }}
                onLostPointerCapture={() => {
                  boostPointerIdRef.current = null;
                  setMobileBoost(false);
                }}
              >
                <Flame size={20} strokeWidth={2.2} />
                <span>BOOST</span>
              </button>
              <span className="cyber-joystick-label">GO FAST</span>
            </div>
          </div>
        </>
      )}

      {/* Portrait Mobile Orientation + Fullscreen Gate */}
      {isMobile && isPortrait && !selectedZone && cinemaPhase === 'NONE' && (
        <div className="cyber-rotate-overlay" role="dialog" aria-modal="true" aria-label="Rotate device to landscape">
          <div className="cyber-rotate-card">
            <div className="cyber-rotate-icon" aria-hidden="true">
              <Smartphone size={36} strokeWidth={1.6} />
            </div>
            <span className="cyber-rotate-eyebrow">MOBILE FLIGHT DECK</span>
            <h2>ROTATE PHONE TO LANDSCAPE</h2>
            <p>
              Turn your phone sideways and enable fullscreen to fly your ship.
            </p>
            <div className="cyber-rotate-actions">
              <button
                type="button"
                className="cyber-btn active cyber-rotate-cta"
                onClick={() => handleToggleFullscreen(true)}
              >
                <Maximize2 size={14} />
                <span>FULLSCREEN + LANDSCAPE</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CMS Terminal Modal */}
      {selectedZone && (
        <div className="cyber-modal-backdrop" onClick={() => setSelectedZone(null)}>
          <article
            className="cyber-modal"
            onClick={(e) => {
              e.stopPropagation();
              if ((e.target as HTMLElement).closest('a, button')) soundRef.current?.playUiClick();
            }}
            onMouseOver={(e) => {
              const target = (e.target as HTMLElement).closest('a, button');
              if (target && (!e.relatedTarget || !target.contains(e.relatedTarget as Node))) {
                soundRef.current?.playUiHover();
              }
            }}
            aria-label={selectedZone.title}
          >
            <div className="cyber-modal-header">
              <div>
                <span className="cyber-modal-eyebrow">
                  {selectedZone.project?.id === 'mushirom' || /mushirom/i.test(selectedZone.title)
                    ? 'PROJECT 01 · VIDEO STREAMING PLATFORM'
                    : selectedZone.subtitle}
                </span>
                <h2>{selectedZone.title}</h2>
              </div>
              <button type="button" className="cyber-btn" onClick={() => setSelectedZone(null)} aria-label="Close">
                {!isMobile && <span>[E]</span>}
                <X size={15} />
              </button>
            </div>

            <div className="cyber-modal-body">
              {selectedZone.kind === 'plaza' && (
                <>
                  <p>{settings.subtitle}</p>
                  <p>{settings.heroText}</p>
                  <div className="cyber-modal-actions">
                    <a className="cyber-btn active" href="/about/">Profile & Timeline <ArrowUpRight size={14} /></a>
                  </div>
                </>
              )}

              {selectedZone.kind === 'project' && selectedZone.project && (() => {
                const isMushirom =
                  selectedZone.project.id === 'mushirom' || /mushirom/i.test(selectedZone.project.title);
                const websiteUrl = isMushirom
                  ? 'https://mushirom.site'
                  : safeUrl(selectedZone.project.liveUrl);

                return (
                  <>
                    {safeUrl(selectedZone.project.image_url) && (
                      <img
                        className="cyber-project-img"
                        src={selectedZone.project.image_url}
                        alt={selectedZone.project.title}
                      />
                    )}
                    <p>
                      {isMushirom
                        ? 'A fast, full-stack video streaming platform for movies, series, and multilingual dubbed releases with synchronized playback and user accounts.'
                        : selectedZone.project.description}
                    </p>
                    {isMushirom && (
                      <div className="cyber-modal-highlights">
                        <div className="cyber-highlight-item">
                          <span>STREAMING</span>
                          <strong>Movies, Series &amp; Dubs</strong>
                        </div>
                        <div className="cyber-highlight-item">
                          <span>DELIVERY</span>
                          <strong>Cloudflare R2 HD Media</strong>
                        </div>
                        <div className="cyber-highlight-item">
                          <span>ACCOUNTS</span>
                          <strong>Supabase Auth &amp; Lists</strong>
                        </div>
                      </div>
                    )}
                    {!isMushirom && selectedZone.project.metrics && (
                      <div className="cyber-modal-section-label">{selectedZone.project.metrics}</div>
                    )}
                    {selectedZone.project.technologies.length > 0 && (
                      <>
                        <div className="cyber-modal-section-label">BUILT WITH</div>
                        <div className="cyber-tags">
                          {selectedZone.project.technologies.map((tech) => (
                            <span key={tech}>{tech}</span>
                          ))}
                        </div>
                      </>
                    )}
                    <div className="cyber-modal-actions">
                      {websiteUrl && (
                        <a
                          className="cyber-btn active"
                          href={websiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {isMushirom ? 'Open Platform' : 'Live Demo'} <ExternalLink size={14} />
                        </a>
                      )}
                      {safeUrl(selectedZone.project.githubUrl) && (
                        <a
                          className="cyber-btn"
                          href={safeUrl(selectedZone.project.githubUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Github size={14} /> GitHub
                        </a>
                      )}
                    </div>
                  </>
                );
              })()}

              {selectedZone.kind === 'notes' && (
                <>
                  <p>{settings.blogDescription}</p>
                  <div className="cyber-notes-list">
                    {posts.slice(0, 4).map((post) => (
                      <a key={post.id} className="cyber-note-item" href={`/blog/${post.slug}/`}>
                        <div>
                          <strong>{post.title}</strong>
                          <p>{post.summary}</p>
                        </div>
                        <ArrowUpRight size={15} />
                      </a>
                    ))}
                  </div>
                  <div className="cyber-modal-actions">
                    <a className="cyber-btn active" href="/blog/">All Notes <ArrowUpRight size={14} /></a>
                  </div>
                </>
              )}

              {selectedZone.kind === 'comms' && (
                <>
                  <p>{settings.helloText}</p>
                  <div className="cyber-skills-grid">
                    {settings.skills.map((group) => (
                      <div key={group.title} className="cyber-skill-card">
                        <h3>{group.title}</h3>
                        <div className="cyber-tags">
                          {group.items.map((item) => <span key={item}>{item}</span>)}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cyber-modal-actions">
                    {safeUrl(settings.github) && (
                      <a className="cyber-btn" href={safeUrl(settings.github)} target="_blank" rel="noopener noreferrer">
                        <Github size={14} /> GitHub
                      </a>
                    )}
                    {safeUrl(settings.telegram) && (
                      <a className="cyber-btn" href={safeUrl(settings.telegram)} target="_blank" rel="noopener noreferrer">
                        <Send size={14} /> Telegram
                      </a>
                    )}
                    <a className="cyber-btn active" href={`mailto:${settings.email}`}>
                      <Mail size={14} /> Email
                    </a>
                  </div>
                </>
              )}
            </div>
          </article>
        </div>
      )}

      {/* Cyber Squadron Text Comms */}
      {!selectedZone && (
        <div className={`cyber-comms-dock${chatOpen ? ' is-open' : ''}`}>
          {toastMessages.length > 0 && (
            <div className="cyber-comms-toasts" aria-live="polite">
              {toastMessages.map((msg) => (
                <div key={msg.id} className="cyber-comms-toast">
                  <span
                    className="cyber-pilot-swatch"
                    style={{ backgroundColor: msg.color, boxShadow: `0 0 8px ${msg.color}` }}
                    aria-hidden="true"
                  />
                  <strong style={{ color: msg.color }}>{msg.username.toUpperCase()}:</strong>
                  <span>{msg.text}</span>
                </div>
              ))}
            </div>
          )}

          {chatOpen ? (
            <div className="cyber-comms-panel" role="dialog" aria-label="Squadron text chat">
              <div className="cyber-comms-header">
                <div className="cyber-comms-title">
                  <span className="online-green-dot" aria-hidden="true" />
                  <span>SQUADRON COMMS</span>
                </div>
                <button
                  type="button"
                  className="cyber-comms-close"
                  aria-label="Close chat"
                  onClick={() => {
                    soundRef.current?.playUiClick();
                    setChatOpen(false);
                  }}
                >
                  <X size={13} />
                </button>
              </div>

              <div className="cyber-comms-messages" ref={chatFeedRef}>
                {messages.length === 0 ? (
                  <div className="cyber-comms-empty">
                    Channel open. Say hello to nearby pilots or hold [V] for voice.
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div key={msg.id} className={`cyber-comms-msg${msg.isLocal ? ' is-local' : ''}`}>
                      <div className="cyber-comms-msg-meta">
                        <span
                          className="cyber-pilot-swatch"
                          style={{ backgroundColor: msg.color, boxShadow: `0 0 7px ${msg.color}` }}
                          aria-hidden="true"
                        />
                        <span className="cyber-comms-sender" style={{ color: msg.color }}>
                          {msg.username.toUpperCase()}
                        </span>
                        <span className="cyber-comms-time">{formatChatTime(msg.ts)}</span>
                      </div>
                      <p className="cyber-comms-text">{msg.text}</p>
                    </div>
                  ))
                )}
              </div>

              <form className="cyber-comms-input-row" onSubmit={handleSendChat}>
                <input
                  ref={chatInputRef}
                  type="text"
                  className="cyber-comms-input"
                  value={chatDraft}
                  maxLength={240}
                  disabled={moderation.mutedText || moderation.banned}
                  placeholder={moderation.mutedText ? 'Text chat muted by admin' : 'Transmit message...'}
                  aria-label="Chat message"
                  onFocus={() => {
                    keysRef.current.clear();
                    inputRef.current = { forward: 0, turn: 0, boost: false };
                  }}
                  onKeyDown={(e) => {
                    if (e.code === 'Escape') {
                      e.stopPropagation();
                      setChatOpen(false);
                      chatInputRef.current?.blur();
                    }
                  }}
                  onChange={(e) => setChatDraft(e.target.value)}
                />
                <button
                  type="submit"
                  className="cyber-comms-send"
                  aria-label="Send message"
                  disabled={moderation.mutedText || moderation.banned || !chatDraft.trim()}
                >
                  <Send size={13} />
                </button>
              </form>
            </div>
          ) : (
            <button
              type="button"
              className="cyber-btn cyber-comms-toggle"
              aria-label="Open squadron text chat"
              onMouseEnter={() => soundRef.current?.playUiHover()}
              onClick={() => {
                soundRef.current?.unlock();
                soundRef.current?.playUiClick();
                voiceRef.current?.unlockPlayback();
                setChatOpen(true);
                setUnreadCount(0);
                setToastIds([]);
                requestAnimationFrame(() => chatInputRef.current?.focus());
              }}
            >
              <MessageSquare size={13} />
              <span>{isMobile ? 'CHAT' : 'COMMS [T]'}</span>
              {unreadCount > 0 && <span className="cyber-comms-badge">{unreadCount}</span>}
            </button>
          )}
        </div>
      )}

      {/* Admin System Broadcast Banner */}
      {announcement && !moderation.banned && !moderation.kickedReason && (
        <div className="cyber-admin-announce" role="alert">
          <span className="pulse-dot" />
          <strong>ADMIN BROADCAST:</strong>
          <span>{announcement}</span>
          <button
            type="button"
            className="cyber-comms-close"
            aria-label="Dismiss announcement"
            onClick={() => setAnnouncement(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Admin Kick / Ban Lock Screen */}
      {(moderation.banned || moderation.kickedReason) && (
        <div className="cyber-mod-lock" role="alertdialog" aria-modal="true" aria-label="Arena access notice">
          <div className="cyber-mod-card">
            <span className="cyber-cinema-kicker">
              {moderation.banned ? 'SECTOR ACCESS DENIED' : 'DISCONNECTED FROM SECTOR'}
            </span>
            <h2>{moderation.banned ? 'PILOT BANNED' : 'REMOVED BY ADMIN'}</h2>
            <p>
              {moderation.banned
                ? moderation.reason || 'Your vessel has been banned from the Cyber-Ocean arena by an administrator.'
                : moderation.kickedReason}
            </p>
            {moderation.banned && moderation.expiresAt && (
              <p className="cyber-mod-expiry">
                Expires: {new Date(moderation.expiresAt).toLocaleString()}
              </p>
            )}
            <div className="cyber-mod-actions">
              {!moderation.banned && (
                <button
                  type="button"
                  className="cyber-btn active"
                  onClick={() => window.location.reload()}
                >
                  RECONNECT TO ARENA
                </button>
              )}
              <a className="cyber-btn" href="/about/">
                VIEW PORTFOLIO
              </a>
            </div>
          </div>
        </div>
      )}

      {/* MushiroM Hangar Entry Fade-to-Black & Red Cyberpunk Destination Popup */}
      {(cinemaPhase === 'FADING_TO_BLACK' || cinemaPhase === 'POPUP' || cinemaPhase === 'FADING_FROM_BLACK') && (
        <div
          className={`cyber-cinema-blackout${
            cinemaPhase === 'FADING_TO_BLACK' || cinemaPhase === 'POPUP' ? ' is-black' : ' is-returning'
          }`}
          role={cinemaPhase === 'POPUP' ? 'dialog' : undefined}
          aria-modal={cinemaPhase === 'POPUP' ? true : undefined}
          aria-label={cinemaPhase === 'POPUP' ? 'MushiroM Cinematic Nexus Docking Complete' : undefined}
        >
          {cinemaPhase === 'POPUP' && (
            <div className="cyber-cinema-popup">
              <div className="cyber-cinema-topline" />
              <span className="cyber-cinema-kicker">CINEMATIC NEXUS</span>
              <h1 className="cyber-cinema-title">MUSHIROM</h1>
              <div className="cyber-cinema-status">
                <span className="pulse-dot" />
                <span>DOCKING COMPLETE</span>
              </div>
              <p className="cyber-cinema-lead">Your next story awaits.</p>
              <p className="cyber-cinema-sub">
                You are about to enter the MushiroM streaming platform.
              </p>
              <div className="cyber-cinema-actions">
                <button
                  type="button"
                  className="cyber-cinema-btn-primary"
                  onMouseEnter={() => soundRef.current?.playUiHover()}
                  onClick={handleEnterMushirom}
                >
                  <span>ENTER MUSHIROM</span>
                  <ArrowUpRight size={15} />
                </button>
                <button
                  type="button"
                  className="cyber-cinema-btn-secondary"
                  onMouseEnter={() => soundRef.current?.playUiHover()}
                  onClick={handleReturnToFlight}
                >
                  <span>RETURN TO FLIGHT</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
