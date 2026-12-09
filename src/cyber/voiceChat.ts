import type { RtcSignalPayload } from './types';

export interface VoiceChatManagerOptions {
  sendSignal: (signal: Omit<RtcSignalPayload, 'from'>) => void;
  onLocalStateChange: (state: { micOn: boolean; speaking: boolean; error: string | null }) => void;
  onRemoteSpeakingChange: (peerId: string, speaking: boolean) => void;
}

export interface VoiceChatManager {
  setLocalId: (id: string) => void;
  syncPeers: (peerIds: string[]) => void;
  handleSignal: (signal: RtcSignalPayload) => void;
  toggleMic: () => Promise<void>;
  setMicActive: (active: boolean) => Promise<void>;
  setOutputVolume: (gain: number) => void;
  unlockPlayback: () => void;
  dispose: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface PeerConnectionEntry {
  peerId: string;
  pc: RTCPeerConnection;
  sender: RTCRtpSender | null;
  audioEl: HTMLAudioElement;
  pendingIce: RTCIceCandidateInit[];
  makingOffer: boolean;
  ignoreOffer: boolean;
  analyser: AnalyserNode | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  speaking: boolean;
  lastLoudAt: number;
}

export function createVoiceChatManager(options: VoiceChatManagerOptions): VoiceChatManager {
  let localId = '';
  let disposed = false;
  let micOn = false;
  let localSpeaking = false;
  let lastLocalLoudAt = 0;
  let outputGain = 0.45;
  let localStream: MediaStream | null = null;
  let localTrack: MediaStreamTrack | null = null;
  let audioCtx: AudioContext | null = null;
  let localAnalyser: AnalyserNode | null = null;
  let localSource: MediaStreamAudioSourceNode | null = null;
  let micAcquirePromise: Promise<boolean> | null = null;

  const peers = new Map<string, PeerConnectionEntry>();
  const sampleBuf = new Uint8Array(128);

  const ensureAudioContext = () => {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }
    const Ctor =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
    return audioCtx;
  };

  const emitLocalState = (error: string | null = null) => {
    options.onLocalStateChange({ micOn, speaking: micOn && localSpeaking, error });
  };

  const attachRemoteAnalyser = (entry: PeerConnectionEntry, stream: MediaStream) => {
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      entry.sourceNode?.disconnect();
      entry.analyser?.disconnect();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      entry.sourceNode = source;
      entry.analyser = analyser;
    } catch {
      // Ignore analyser errors on restricted autoplay contexts
    }
  };

  const createPeerEntry = (peerId: string): PeerConnectionEntry => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.volume = outputGain;

    let sender: RTCRtpSender | null = null;
    if (localTrack && localStream) {
      sender = pc.addTrack(localTrack, localStream);
    } else {
      const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
      sender = transceiver.sender;
    }

    const entry: PeerConnectionEntry = {
      peerId,
      pc,
      sender,
      audioEl,
      pendingIce: [],
      makingOffer: false,
      ignoreOffer: false,
      analyser: null,
      sourceNode: null,
      speaking: false,
      lastLoudAt: 0,
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !disposed) {
        options.sendSignal({
          to: peerId,
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onnegotiationneeded = async () => {
      if (disposed || !localId) return;
      // Deterministic initial offerer avoids glare; renegotiation also guarded
      if (localId > peerId && pc.signalingState === 'stable' && !pc.remoteDescription) {
        return;
      }
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) {
          options.sendSignal({
            to: peerId,
            kind: 'offer',
            sdp: pc.localDescription.toJSON(),
          });
        }
      } catch {
        // Ignore transient negotiation errors
      } finally {
        entry.makingOffer = false;
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] || new MediaStream([ev.track]);
      if (audioEl.srcObject !== stream) {
        audioEl.srcObject = stream;
      }
      audioEl.volume = outputGain;
      void audioEl.play().catch(() => {});
      attachRemoteAnalyser(entry, stream);
    };

    peers.set(peerId, entry);

    // Initiate offer if we are the designated offerer
    if (localId && localId < peerId) {
      void (async () => {
        try {
          entry.makingOffer = true;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            options.sendSignal({
              to: peerId,
              kind: 'offer',
              sdp: pc.localDescription.toJSON(),
            });
          }
        } catch {
          // Ignore transient offer error
        } finally {
          entry.makingOffer = false;
        }
      })();
    }

    return entry;
  };

  const cleanupPeer = (peerId: string) => {
    const entry = peers.get(peerId);
    if (!entry) return;
    if (entry.speaking) {
      options.onRemoteSpeakingChange(peerId, false);
    }
    entry.sourceNode?.disconnect();
    entry.analyser?.disconnect();
    entry.audioEl.pause();
    entry.audioEl.srcObject = null;
    entry.pc.onicecandidate = null;
    entry.pc.onnegotiationneeded = null;
    entry.pc.ontrack = null;
    entry.pc.close();
    peers.delete(peerId);
  };

  const acquireMicrophone = async (): Promise<boolean> => {
    if (localTrack && localStream) return true;
    if (micAcquirePromise) return micAcquirePromise;
    if (!navigator.mediaDevices?.getUserMedia) {
      emitLocalState('Microphone unavailable in this browser.');
      return false;
    }

    micAcquirePromise = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        if (disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }
        localStream = stream;
        localTrack = stream.getAudioTracks()[0] || null;
        if (!localTrack) return false;
        localTrack.enabled = micOn;

        // Attach local VAD analyser
        const ctx = ensureAudioContext();
        if (ctx) {
          localSource?.disconnect();
          localAnalyser?.disconnect();
          localSource = ctx.createMediaStreamSource(stream);
          localAnalyser = ctx.createAnalyser();
          localAnalyser.fftSize = 256;
          localSource.connect(localAnalyser);
        }

        // Bind track to all existing peer connections without tearing down sessions
        for (const entry of peers.values()) {
          if (entry.sender) {
            await entry.sender.replaceTrack(localTrack).catch(() => {});
          } else {
            entry.sender = entry.pc.addTrack(localTrack, stream);
          }
        }
        return true;
      } catch {
        emitLocalState('Microphone permission denied.');
        return false;
      } finally {
        micAcquirePromise = null;
      }
    })();

    return micAcquirePromise;
  };

  const measureSpeaking = (analyser: AnalyserNode | null): boolean => {
    if (!analyser) return false;
    analyser.getByteTimeDomainData(sampleBuf);
    let sumSq = 0;
    for (let i = 0; i < sampleBuf.length; i++) {
      const v = (sampleBuf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / sampleBuf.length);
    return rms > 0.028;
  };

  // ~12 Hz Voice Activity Detection loop for local & remote speaking rings
  const vadTimer = window.setInterval(() => {
    if (disposed) return;
    const now = performance.now();

    if (micOn && localAnalyser) {
      const loud = measureSpeaking(localAnalyser);
      if (loud) lastLocalLoudAt = now;
      const nextSpeak = loud || now - lastLocalLoudAt < 260;
      if (nextSpeak !== localSpeaking) {
        localSpeaking = nextSpeak;
        emitLocalState();
      }
    } else if (localSpeaking) {
      localSpeaking = false;
      emitLocalState();
    }

    for (const entry of peers.values()) {
      if (!entry.analyser) continue;
      const loud = measureSpeaking(entry.analyser);
      if (loud) entry.lastLoudAt = now;
      const nextSpeak = loud || now - entry.lastLoudAt < 280;
      if (nextSpeak !== entry.speaking) {
        entry.speaking = nextSpeak;
        options.onRemoteSpeakingChange(entry.peerId, nextSpeak);
      }
    }
  }, 85);

  const setMicActiveImpl = async (active: boolean) => {
    if (active === micOn) return;
    if (!active) {
      micOn = false;
      localSpeaking = false;
      if (localTrack) localTrack.enabled = false;
      emitLocalState();
      return;
    }
    micOn = true;
    emitLocalState();
    const ok = await acquireMicrophone();
    if (!ok) {
      micOn = false;
      localSpeaking = false;
      return;
    }
    if (localTrack) localTrack.enabled = micOn;
    emitLocalState();
  };

  return {
    setLocalId: (id: string) => {
      localId = id;
    },
    syncPeers: (peerIds: string[]) => {
      if (disposed || !localId) return;
      const wanted = new Set(peerIds.filter((id) => id && id !== localId));
      for (const existingId of peers.keys()) {
        if (!wanted.has(existingId)) {
          cleanupPeer(existingId);
        }
      }
      for (const pid of wanted) {
        if (!peers.has(pid)) {
          createPeerEntry(pid);
        }
      }
    },
    handleSignal: (signal: RtcSignalPayload) => {
      if (disposed || !localId || !signal.from || signal.from === localId) return;
      const entry = peers.get(signal.from) || createPeerEntry(signal.from);
      const pc = entry.pc;
      const polite = localId > signal.from;

      if (signal.kind === 'offer' || signal.kind === 'answer') {
        if (!signal.sdp) return;
        void (async () => {
          try {
            const offerCollision =
              signal.kind === 'offer' && (entry.makingOffer || pc.signalingState !== 'stable');
            entry.ignoreOffer = !polite && offerCollision;
            if (entry.ignoreOffer) return;

            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp!));
            while (entry.pendingIce.length > 0) {
              const ice = entry.pendingIce.shift()!;
              await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
            }
            if (signal.kind === 'offer') {
              await pc.setLocalDescription();
              if (pc.localDescription) {
                options.sendSignal({
                  to: signal.from,
                  kind: 'answer',
                  sdp: pc.localDescription.toJSON(),
                });
              }
            }
          } catch {
            // Ignore transient signaling race errors
          }
        })();
      } else if (signal.kind === 'ice' && signal.candidate) {
        if (entry.ignoreOffer) return;
        if (pc.remoteDescription) {
          void pc.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch(() => {});
        } else {
          entry.pendingIce.push(signal.candidate);
        }
      }
    },
    toggleMic: async () => {
      await setMicActiveImpl(!micOn);
    },
    setMicActive: async (active: boolean) => {
      await setMicActiveImpl(active);
    },
    setOutputVolume: (gain: number) => {
      outputGain = Math.min(1, Math.max(0, gain));
      for (const entry of peers.values()) {
        entry.audioEl.volume = outputGain;
      }
    },
    unlockPlayback: () => {
      ensureAudioContext();
      for (const entry of peers.values()) {
        if (entry.audioEl.srcObject && entry.audioEl.paused) {
          void entry.audioEl.play().catch(() => {});
        }
      }
    },
    dispose: () => {
      disposed = true;
      window.clearInterval(vadTimer);
      for (const pid of Array.from(peers.keys())) {
        cleanupPeer(pid);
      }
      localSource?.disconnect();
      localAnalyser?.disconnect();
      if (localStream) {
        localStream.getTracks().forEach((t) => t.stop());
        localStream = null;
      }
      localTrack = null;
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    },
  };
}
