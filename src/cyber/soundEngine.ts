export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface StationSoundInput {
  id: string;
  profile?: 'tech' | 'monolith' | 'cinema';
  pos: Vec3Tuple;
  approachFactor: number;
  isDocked: boolean;
  waveImpact?: number;
}

export interface AudioVolumes {
  master: number;
  music: number;
  engine: number;
  environment: number;
  interface: number;
  voice: number;
}

export type AudioBusKey = keyof AudioVolumes;

export interface SoundFlightState {
  speed: number;
  accel: number;
  turnRate: number;
  boost: boolean;
  heightAboveWater: number;
  thrusterForce: number;
  thrusterLeftForce?: number;
  thrusterRightForce?: number;
  thrusterLeftPos?: Vec3Tuple;
  thrusterRightPos?: Vec3Tuple;
  waterLeftPos?: Vec3Tuple;
  waterRightPos?: Vec3Tuple;
  shipPos?: Vec3Tuple;
  shipForward?: Vec3Tuple;
  shipVelocity?: Vec3Tuple;
  listenerPos?: Vec3Tuple;
  listenerForward?: Vec3Tuple;
  listenerUp?: Vec3Tuple;
  listenerVelocity?: Vec3Tuple;
  isHovering: boolean;
  turningInPlace?: boolean;
  stations?: StationSoundInput[];
}

export interface SoundEngineOptions {
  isMobile?: boolean;
}

export interface SoundEngine {
  unlock: () => void;
  setDucked: (ducked: boolean) => void;
  setCinematicFade: (gainScale: number, rampSec?: number) => void;
  getVolumes: () => AudioVolumes;
  setVolume: (channel: AudioBusKey, value: number) => void;
  isReady: () => boolean;
  isUnlocked: () => boolean;
  onStateChange: (listener: () => void) => () => void;
  update: (state: SoundFlightState, deltaSec?: number) => void;
  playBootReady: () => void;
  playIgnite: (isBoost: boolean) => void;
  playAirbrake: () => void;
  playDecelRelease: (intensity?: number) => void;
  playVtolShift: (toHover: boolean) => void;
  playTurnBurst: (side: 'left' | 'right', pos?: Vec3Tuple) => void;
  playStationConnect: (pos?: Vec3Tuple) => void;
  playMonolithEnter: (pos?: Vec3Tuple) => void;
  playCinemaEnter: (pos?: Vec3Tuple) => void;
  playHangarUnlock: (pos?: Vec3Tuple) => void;
  playHangarDoorSlide: (opening: boolean, pos?: Vec3Tuple) => void;
  playHangarDoorStop: (pos?: Vec3Tuple) => void;
  playZoneEnter: (targetPos?: Vec3Tuple | number) => void;
  playModalOpen: () => void;
  playModalClose: () => void;
  playUiHover: () => void;
  playUiClick: () => void;
  dispose: () => void;
}

type AssetKey =
  | 'engineSub'
  | 'engineTurbine'
  | 'enginePlasma'
  | 'windAero'
  | 'oceanA'
  | 'oceanB'
  | 'waterTurbulence'
  | 'boostIgnite'
  | 'cruiseIgnite'
  | 'decelRelease'
  | 'vtolServo'
  | 'bootReady'
  | 'hudMarker'
  | 'holoOpen'
  | 'holoClose'
  | 'uiClick'
  | 'uiHover';

const ASSET_PATHS: Record<AssetKey, string> = {
  engineSub: '/audio/engine-sub-rumble.wav',
  engineTurbine: '/audio/engine-turbine-loop.wav',
  enginePlasma: '/audio/engine-plasma-loop.wav',
  windAero: '/audio/wind-aero-loop.wav',
  oceanA: '/audio/ocean-swell-a.wav',
  oceanB: '/audio/ocean-swell-b.wav',
  waterTurbulence: '/audio/water-turbulence-loop.wav',
  boostIgnite: '/audio/boost-ignite.wav',
  cruiseIgnite: '/audio/cruise-ignite.wav',
  decelRelease: '/audio/decel-release.wav',
  vtolServo: '/audio/vtol-servo.wav',
  bootReady: '/audio/boot-ready.wav',
  hudMarker: '/audio/hud-marker.wav',
  holoOpen: '/audio/holo-open.wav',
  holoClose: '/audio/holo-close.wav',
  uiClick: '/audio/ui-click.wav',
  uiHover: '/audio/ui-hover.wav',
};

const MUSIC_URL = '/audio/ambient-music.m4a';
const MUSIC_HEADROOM = 0.36;

const STORAGE_KEY = 'krk_audio_volumes_v3';

const DEFAULT_VOLUMES: AudioVolumes = {
  master: 0.50,
  music: 0.80,
  engine: 0.10,
  environment: 0.70,
  interface: 0.70,
  voice: 0.90,
};

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
}

function loadSavedVolumes(): AudioVolumes {
  if (typeof window === 'undefined') return { ...DEFAULT_VOLUMES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOLUMES };
    const parsed = JSON.parse(raw) as Partial<AudioVolumes>;
    return {
      master: clamp01(parsed.master ?? DEFAULT_VOLUMES.master),
      music: clamp01(parsed.music ?? DEFAULT_VOLUMES.music),
      engine: clamp01(parsed.engine ?? DEFAULT_VOLUMES.engine),
      environment: clamp01(parsed.environment ?? DEFAULT_VOLUMES.environment),
      interface: clamp01(parsed.interface ?? DEFAULT_VOLUMES.interface),
      voice: clamp01(parsed.voice ?? DEFAULT_VOLUMES.voice),
    };
  } catch {
    return { ...DEFAULT_VOLUMES };
  }
}

function saveVolumes(volumes: AudioVolumes): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(volumes));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function setPannerPosition(panner: PannerNode, pos: Vec3Tuple, now: number, tc = 0.03): void {
  if (panner.positionX) {
    panner.positionX.setTargetAtTime(pos.x, now, tc);
    panner.positionY.setTargetAtTime(pos.y, now, tc);
    panner.positionZ.setTargetAtTime(pos.z, now, tc);
  } else {
    panner.setPosition(pos.x, pos.y, pos.z);
  }
}

function setListenerPose(
  ctx: AudioContext,
  pos: Vec3Tuple,
  fwd: Vec3Tuple,
  up: Vec3Tuple,
  now: number
): void {
  const listener = ctx.listener;
  if (listener.positionX && listener.forwardX && listener.upX) {
    listener.positionX.setTargetAtTime(pos.x, now, 0.025);
    listener.positionY.setTargetAtTime(pos.y, now, 0.025);
    listener.positionZ.setTargetAtTime(pos.z, now, 0.025);
    listener.forwardX.setTargetAtTime(fwd.x, now, 0.025);
    listener.forwardY.setTargetAtTime(fwd.y, now, 0.025);
    listener.forwardZ.setTargetAtTime(fwd.z, now, 0.025);
    listener.upX.setTargetAtTime(up.x, now, 0.025);
    listener.upY.setTargetAtTime(up.y, now, 0.025);
    listener.upZ.setTargetAtTime(up.z, now, 0.025);
  } else {
    listener.setPosition(pos.x, pos.y, pos.z);
    listener.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
  }
}

function createThrusterRig(
  ctx: AudioContext,
  targetBus: AudioNode,
  panningModel: PanningModelType,
  buffers: Partial<Record<AssetKey, AudioBuffer>>,
  stoppables: { stop: () => void }[],
  phaseOffsetSec: number,
  microDetune: number
) {
  const panner = ctx.createPanner();
  panner.panningModel = panningModel;
  panner.distanceModel = 'inverse';
  panner.refDistance = 10.5;
  panner.maxDistance = 95;
  panner.rolloffFactor = 0.62;
  panner.coneInnerAngle = 360;
  panner.coneOuterAngle = 360;
  panner.connect(targetBus);

  const subFilter = ctx.createBiquadFilter();
  subFilter.type = 'lowpass';
  subFilter.frequency.setValueAtTime(160, ctx.currentTime);
  subFilter.Q.setValueAtTime(0.85, ctx.currentTime);
  const subGain = ctx.createGain();
  subGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  subFilter.connect(subGain);
  subGain.connect(panner);

  const turbineFilter = ctx.createBiquadFilter();
  turbineFilter.type = 'lowpass';
  turbineFilter.frequency.setValueAtTime(620, ctx.currentTime);
  turbineFilter.Q.setValueAtTime(1.25, ctx.currentTime);
  const turbineGain = ctx.createGain();
  turbineGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  turbineFilter.connect(turbineGain);
  turbineGain.connect(panner);

  const plasmaFilter = ctx.createBiquadFilter();
  plasmaFilter.type = 'bandpass';
  plasmaFilter.frequency.setValueAtTime(480, ctx.currentTime);
  plasmaFilter.Q.setValueAtTime(0.75, ctx.currentTime);
  const plasmaGain = ctx.createGain();
  plasmaGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  plasmaFilter.connect(plasmaGain);
  plasmaGain.connect(panner);

  let subSrc: AudioBufferSourceNode | null = null;
  let turbineSrc: AudioBufferSourceNode | null = null;
  let plasmaSrc: AudioBufferSourceNode | null = null;

  const startLoopSources = () => {
    const t0 = ctx.currentTime;
    if (!subSrc && buffers.engineSub) {
      subSrc = ctx.createBufferSource();
      subSrc.buffer = buffers.engineSub;
      subSrc.loop = true;
      subSrc.playbackRate.setValueAtTime(0.92 * microDetune, t0);
      subSrc.connect(subFilter);
      subSrc.start(t0, phaseOffsetSec % buffers.engineSub.duration);
      stoppables.push(subSrc);
    }
    if (!turbineSrc && buffers.engineTurbine) {
      turbineSrc = ctx.createBufferSource();
      turbineSrc.buffer = buffers.engineTurbine;
      turbineSrc.loop = true;
      turbineSrc.playbackRate.setValueAtTime(0.82 * microDetune, t0);
      turbineSrc.connect(turbineFilter);
      turbineSrc.start(t0, phaseOffsetSec % buffers.engineTurbine.duration);
      stoppables.push(turbineSrc);
    }
    if (!plasmaSrc && buffers.enginePlasma) {
      plasmaSrc = ctx.createBufferSource();
      plasmaSrc.buffer = buffers.enginePlasma;
      plasmaSrc.loop = true;
      plasmaSrc.playbackRate.setValueAtTime(0.95 * microDetune, t0);
      plasmaSrc.connect(plasmaFilter);
      plasmaSrc.start(t0, phaseOffsetSec % buffers.enginePlasma.duration);
      stoppables.push(plasmaSrc);
    }
  };

  return {
    panner,
    subFilter,
    subGain,
    turbineFilter,
    turbineGain,
    plasmaFilter,
    plasmaGain,
    microDetune,
    getSources: () => ({ subSrc, turbineSrc, plasmaSrc }),
    startLoopSources,
  };
}

export function createSoundEngine(options: SoundEngineOptions = {}): SoundEngine {
  const isMobile = Boolean(options.isMobile);
  const panningModel: PanningModelType = isMobile ? 'equalpower' : 'HRTF';

  const volumes = loadSavedVolumes();
  const listeners = new Set<() => void>();
  const notifyListeners = () => {
    listeners.forEach((cb) => cb());
  };

  let ctx: AudioContext | null = null;
  let masterBus: GainNode | null = null;
  let musicBus: GainNode | null = null;
  let musicFilter: BiquadFilterNode | null = null;
  let musicEl: HTMLAudioElement | null = null;
  let musicSrc: MediaElementAudioSourceNode | null = null;
  let engineBus: GainNode | null = null;
  let environmentBus: GainNode | null = null;
  let interfaceBus: GainNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;

  let leftEngineRig: ReturnType<typeof createThrusterRig> | null = null;
  let rightEngineRig: ReturnType<typeof createThrusterRig> | null = null;

  let aeroWindFilter: BiquadFilterNode | null = null;
  let aeroWindGain: GainNode | null = null;
  let aeroWindSrc: AudioBufferSourceNode | null = null;

  let nightBreezeFilter: BiquadFilterNode | null = null;
  let nightBreezeGain: GainNode | null = null;
  let nightBreezeSrc: AudioBufferSourceNode | null = null;

  let oceanGainA: GainNode | null = null;
  let oceanFilterA: BiquadFilterNode | null = null;
  let oceanPanA: StereoPannerNode | null = null;
  let oceanSrcA: AudioBufferSourceNode | null = null;

  let oceanGainB: GainNode | null = null;
  let oceanFilterB: BiquadFilterNode | null = null;
  let oceanPanB: StereoPannerNode | null = null;
  let oceanSrcB: AudioBufferSourceNode | null = null;

  let waterLeftPanner: PannerNode | null = null;
  let waterLeftFilter: BiquadFilterNode | null = null;
  let waterLeftGain: GainNode | null = null;
  let waterLeftSrc: AudioBufferSourceNode | null = null;

  let waterRightPanner: PannerNode | null = null;
  let waterRightFilter: BiquadFilterNode | null = null;
  let waterRightGain: GainNode | null = null;
  let waterRightSrc: AudioBufferSourceNode | null = null;

  const buffers: Partial<Record<AssetKey, AudioBuffer>> = {};
  const stoppables: { stop: () => void }[] = [];

  interface StationAudioRig {
    panner: PannerNode;
    oscA: OscillatorNode;
    oscB: OscillatorNode;
    humGain: GainNode;
    humFilter: BiquadFilterNode;
    carrierGain: GainNode;
    carrierFilter: BiquadFilterNode;
    carrierSrc: AudioBufferSourceNode | null;
    surfGain: GainNode;
    surfFilter: BiquadFilterNode;
    surfSrc: AudioBufferSourceNode | null;
    nextPingAt: number;
    pingPhase: number;
  }
  const stationRigs = new Map<string, StationAudioRig>();

  let ducked = false;
  let cinematicFadeScale = 1.0;
  let disposed = false;
  let initialized = false;
  let assetsReady = false;
  let assetsLoading = false;

  // Smoothed continuous flight telemetry for seamless audio transitions
  let smoothSpeedNorm = 0;
  let smoothBoost = 0;
  let smoothHeightAtten = 1;
  let smoothLeftTurbineLoad = 0;
  let smoothRightTurbineLoad = 0;
  let smoothLeftTurnJet = 0;
  let smoothRightTurnJet = 0;
  let prevSampleSpeed = 0;
  let musicFlightDuck = 1;

  // Cooldown timestamps (AudioContext seconds) to eliminate duplicate/overlapping triggers
  let lastIgniteAt = -10;
  let lastBoostIgniteAt = -10;
  let lastBrakeAt = -10;
  let lastDecelAt = -10;
  let lastVtolAt = -10;
  let lastTurnBurstAt = -10;
  let lastStationConnectAt = -10;
  let lastZoneAt = -10;
  let lastHoverAt = -10;
  let lastClickAt = -10;

  const applyBusGains = () => {
    if (!ctx || !masterBus || !engineBus || !environmentBus || !interfaceBus) return;
    const now = ctx.currentTime;
    const hidden = typeof document !== 'undefined' && document.hidden;
    const masterTarget = hidden ? 0.0001 : Math.max(0.0001, volumes.master);
    const engineDuck = ducked ? 0.34 : 1.0;
    const envDuck = ducked ? 0.5 : 1.0;
    const musicDuck = ducked ? 0.55 : 1.0;

    masterBus.gain.setTargetAtTime(masterTarget, now, 0.055);
    if (musicBus) {
      musicBus.gain.setTargetAtTime(
        Math.max(0.0001, volumes.music * MUSIC_HEADROOM * musicDuck * musicFlightDuck * Math.max(0.06, cinematicFadeScale)),
        now,
        0.14
      );
    }
    engineBus.gain.setTargetAtTime(Math.max(0.0001, volumes.engine * engineDuck * cinematicFadeScale), now, 0.08);
    environmentBus.gain.setTargetAtTime(Math.max(0.0001, volumes.environment * envDuck * cinematicFadeScale), now, 0.08);
    interfaceBus.gain.setTargetAtTime(Math.max(0.0001, volumes.interface), now, 0.04);
  };

  const attachEnvironmentLoops = () => {
    if (!ctx || !environmentBus || !engineBus) return;
    const now = ctx.currentTime;

    if (!oceanSrcA && buffers.oceanA && oceanFilterA) {
      oceanSrcA = ctx.createBufferSource();
      oceanSrcA.buffer = buffers.oceanA;
      oceanSrcA.loop = true;
      oceanSrcA.connect(oceanFilterA);
      oceanSrcA.start(now, 0.4);
      stoppables.push(oceanSrcA);
    }
    if (!oceanSrcB && buffers.oceanB && oceanFilterB) {
      oceanSrcB = ctx.createBufferSource();
      oceanSrcB.buffer = buffers.oceanB;
      oceanSrcB.loop = true;
      oceanSrcB.playbackRate.setValueAtTime(0.96, now);
      oceanSrcB.connect(oceanFilterB);
      oceanSrcB.start(now, 3.1);
      stoppables.push(oceanSrcB);
    }
    if (!nightBreezeSrc && buffers.windAero && nightBreezeFilter) {
      nightBreezeSrc = ctx.createBufferSource();
      nightBreezeSrc.buffer = buffers.windAero;
      nightBreezeSrc.loop = true;
      nightBreezeSrc.playbackRate.setValueAtTime(0.84, now);
      nightBreezeSrc.connect(nightBreezeFilter);
      nightBreezeSrc.start(now, 1.2);
      stoppables.push(nightBreezeSrc);
    }
    if (!aeroWindSrc && buffers.windAero && aeroWindFilter) {
      aeroWindSrc = ctx.createBufferSource();
      aeroWindSrc.buffer = buffers.windAero;
      aeroWindSrc.loop = true;
      aeroWindSrc.playbackRate.setValueAtTime(1.0, now);
      aeroWindSrc.connect(aeroWindFilter);
      aeroWindSrc.start(now, 4.7);
      stoppables.push(aeroWindSrc);
    }
    if (!waterLeftSrc && buffers.waterTurbulence && waterLeftFilter) {
      waterLeftSrc = ctx.createBufferSource();
      waterLeftSrc.buffer = buffers.waterTurbulence;
      waterLeftSrc.loop = true;
      waterLeftSrc.playbackRate.setValueAtTime(0.98, now);
      waterLeftSrc.connect(waterLeftFilter);
      waterLeftSrc.start(now, 0.3);
      stoppables.push(waterLeftSrc);
    }
    if (!waterRightSrc && buffers.waterTurbulence && waterRightFilter) {
      waterRightSrc = ctx.createBufferSource();
      waterRightSrc.buffer = buffers.waterTurbulence;
      waterRightSrc.loop = true;
      waterRightSrc.playbackRate.setValueAtTime(1.03, now);
      waterRightSrc.connect(waterRightFilter);
      waterRightSrc.start(now, 2.8);
      stoppables.push(waterRightSrc);
    }
    leftEngineRig?.startLoopSources();
    rightEngineRig?.startLoopSources();
    stationRigs.forEach((rig) => {
      if (!rig.carrierSrc && buffers.enginePlasma && ctx) {
        const src = ctx.createBufferSource();
        src.buffer = buffers.enginePlasma;
        src.loop = true;
        src.playbackRate.setValueAtTime(0.56, ctx.currentTime);
        src.connect(rig.carrierFilter);
        src.start(ctx.currentTime, 1.4);
        rig.carrierSrc = src;
        stoppables.push(src);
      }
      if (!rig.surfSrc && buffers.waterTurbulence && ctx) {
        const src = ctx.createBufferSource();
        src.buffer = buffers.waterTurbulence;
        src.loop = true;
        src.playbackRate.setValueAtTime(0.82, ctx.currentTime);
        src.connect(rig.surfFilter);
        src.start(ctx.currentTime, 0.7);
        rig.surfSrc = src;
        stoppables.push(src);
      }
    });
  };

  const ensureStationRig = (id: string): StationAudioRig | null => {
    const existing = stationRigs.get(id);
    if (existing) return existing;
    if (!ctx || !environmentBus) return null;

    const now = ctx.currentTime;
    const panner = ctx.createPanner();
    panner.panningModel = panningModel;
    panner.distanceModel = 'inverse';
    panner.refDistance = 12;
    panner.maxDistance = 110;
    panner.rolloffFactor = 1.0;
    panner.coneInnerAngle = 360;
    panner.coneOuterAngle = 360;
    panner.connect(environmentBus);

    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.setValueAtTime(220, now);
    humFilter.Q.setValueAtTime(1.1, now);
    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.0001, now);
    humFilter.connect(humGain);
    humGain.connect(panner);

    const oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(110, now);
    oscA.connect(humFilter);
    oscA.start(now);
    stoppables.push(oscA);

    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(55, now);
    oscB.connect(humFilter);
    oscB.start(now);
    stoppables.push(oscB);

    const carrierFilter = ctx.createBiquadFilter();
    carrierFilter.type = 'bandpass';
    carrierFilter.frequency.setValueAtTime(920, now);
    carrierFilter.Q.setValueAtTime(2.4, now);
    const carrierGain = ctx.createGain();
    carrierGain.gain.setValueAtTime(0.0001, now);
    carrierFilter.connect(carrierGain);
    carrierGain.connect(panner);

    let carrierSrc: AudioBufferSourceNode | null = null;
    if (buffers.enginePlasma) {
      carrierSrc = ctx.createBufferSource();
      carrierSrc.buffer = buffers.enginePlasma;
      carrierSrc.loop = true;
      carrierSrc.playbackRate.setValueAtTime(0.56, now);
      carrierSrc.connect(carrierFilter);
      carrierSrc.start(now, 1.4);
      stoppables.push(carrierSrc);
    }

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.setValueAtTime(420, now);
    surfFilter.Q.setValueAtTime(0.8, now);
    const surfGain = ctx.createGain();
    surfGain.gain.setValueAtTime(0.0001, now);
    surfFilter.connect(surfGain);
    surfGain.connect(panner);

    let surfSrc: AudioBufferSourceNode | null = null;
    if (buffers.waterTurbulence) {
      surfSrc = ctx.createBufferSource();
      surfSrc.buffer = buffers.waterTurbulence;
      surfSrc.loop = true;
      surfSrc.playbackRate.setValueAtTime(0.82, now);
      surfSrc.connect(surfFilter);
      surfSrc.start(now, 0.7);
      stoppables.push(surfSrc);
    }

    const rig: StationAudioRig = {
      panner,
      oscA,
      oscB,
      humGain,
      humFilter,
      carrierGain,
      carrierFilter,
      carrierSrc,
      surfGain,
      surfFilter,
      surfSrc,
      nextPingAt: now + 1.2,
      pingPhase: 0,
    };
    stationRigs.set(id, rig);
    return rig;
  };

  const loadAudioAssets = async () => {
    if (!ctx || assetsLoading || assetsReady || disposed) return;
    assetsLoading = true;
    const entries = Object.entries(ASSET_PATHS) as [AssetKey, string][];

    await Promise.allSettled(
      entries.map(async ([key, url]) => {
        if (!ctx || disposed) return;
        const resp = await fetch(url);
        if (!resp.ok) return;
        const ab = await resp.arrayBuffer();
        if (!ctx || disposed) return;
        buffers[key] = await ctx.decodeAudioData(ab);
      })
    );

    if (!disposed && ctx) {
      attachEnvironmentLoops();
      assetsReady = true;
      assetsLoading = false;
      notifyListeners();
    }
  };

  const initGraph = () => {
    if (initialized || disposed || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx({ latencyHint: isMobile ? 'playback' : 'interactive' });
    const now = ctx.currentTime;

    // 2-stage soft mastering chain (warm glue + brickwall clip safety)
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, now);
    compressor.knee.setValueAtTime(16, now);
    compressor.ratio.setValueAtTime(3.2, now);
    compressor.attack.setValueAtTime(0.008, now);
    compressor.release.setValueAtTime(0.18, now);

    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-1.5, now);
    limiter.knee.setValueAtTime(0, now);
    limiter.ratio.setValueAtTime(16, now);
    limiter.attack.setValueAtTime(0.002, now);
    limiter.release.setValueAtTime(0.08, now);

    masterBus = ctx.createGain();
    masterBus.gain.setValueAtTime(0.0001, now);
    masterBus.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(ctx.destination);

    // Engine Bus (+ subtle 72 Hz low-shelf weight)
    engineBus = ctx.createGain();
    engineBus.gain.setValueAtTime(volumes.engine, now);
    const engineWeight = ctx.createBiquadFilter();
    engineWeight.type = 'lowshelf';
    engineWeight.frequency.setValueAtTime(82, now);
    engineWeight.gain.setValueAtTime(2.6, now);
    engineBus.connect(engineWeight);
    engineWeight.connect(masterBus);

    // Environment & Interface Buses
    environmentBus = ctx.createGain();
    environmentBus.gain.setValueAtTime(volumes.environment, now);
    environmentBus.connect(masterBus);

    interfaceBus = ctx.createGain();
    interfaceBus.gain.setValueAtTime(volumes.interface, now);
    interfaceBus.connect(masterBus);

    // Lowered background ambient music bed (streamed cleanly via MediaElementSource)
    musicBus = ctx.createGain();
    musicBus.gain.setValueAtTime(0.0001, now);
    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.setValueAtTime(5200, now);
    musicFilter.Q.setValueAtTime(0.5, now);
    musicFilter.connect(musicBus);
    musicBus.connect(masterBus);

    musicEl = new Audio(MUSIC_URL);
    musicEl.loop = true;
    musicEl.preload = 'auto';
    musicSrc = ctx.createMediaElementSource(musicEl);
    musicSrc.connect(musicFilter);

    // Dual 3D spatialized thruster propulsion rigs (left & right engine nacelles)
    leftEngineRig = createThrusterRig(ctx, engineBus, panningModel, buffers, stoppables, 0.18, 0.996);
    rightEngineRig = createThrusterRig(ctx, engineBus, panningModel, buffers, stoppables, 2.34, 1.004);

    // High-speed hull airflow slipstream
    aeroWindFilter = ctx.createBiquadFilter();
    aeroWindFilter.type = 'bandpass';
    aeroWindFilter.frequency.setValueAtTime(360, now);
    aeroWindFilter.Q.setValueAtTime(0.6, now);
    aeroWindGain = ctx.createGain();
    aeroWindGain.gain.setValueAtTime(0.0001, now);
    aeroWindFilter.connect(aeroWindGain);
    aeroWindGain.connect(engineBus);

    // Night ocean waves (two asynchronous prime-length wave banks + gentle stereo drift)
    oceanFilterA = ctx.createBiquadFilter();
    oceanFilterA.type = 'lowpass';
    oceanFilterA.frequency.setValueAtTime(520, now);
    oceanGainA = ctx.createGain();
    oceanGainA.gain.setValueAtTime(0.0001, now);
    oceanPanA = ctx.createStereoPanner();
    oceanPanA.pan.setValueAtTime(-0.42, now);
    oceanFilterA.connect(oceanGainA);
    oceanGainA.connect(oceanPanA);
    oceanPanA.connect(environmentBus);

    oceanFilterB = ctx.createBiquadFilter();
    oceanFilterB.type = 'lowpass';
    oceanFilterB.frequency.setValueAtTime(480, now);
    oceanGainB = ctx.createGain();
    oceanGainB.gain.setValueAtTime(0.0001, now);
    oceanPanB = ctx.createStereoPanner();
    oceanPanB.pan.setValueAtTime(0.42, now);
    oceanFilterB.connect(oceanGainB);
    oceanGainB.connect(oceanPanB);
    oceanPanB.connect(environmentBus);

    // Subtle open-ocean night wind ambience
    nightBreezeFilter = ctx.createBiquadFilter();
    nightBreezeFilter.type = 'lowpass';
    nightBreezeFilter.frequency.setValueAtTime(340, now);
    nightBreezeGain = ctx.createGain();
    nightBreezeGain.gain.setValueAtTime(0.0001, now);
    nightBreezeFilter.connect(nightBreezeGain);
    nightBreezeGain.connect(environmentBus);

    // Dual 3D water downwash / wake turbulence positioned under left and right thrusters
    const makeWaterNode = () => {
      if (!ctx || !environmentBus) throw new Error('AudioContext not ready');
      const panner = ctx.createPanner();
      panner.panningModel = panningModel;
      panner.distanceModel = 'inverse';
      panner.refDistance = 10.5;
      panner.maxDistance = 85;
      panner.rolloffFactor = 0.68;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(560, now);
      filter.Q.setValueAtTime(0.7, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);

      filter.connect(gain);
      gain.connect(panner);
      panner.connect(environmentBus);
      return { panner, filter, gain };
    };

    const wL = makeWaterNode();
    waterLeftPanner = wL.panner;
    waterLeftFilter = wL.filter;
    waterLeftGain = wL.gain;

    const wR = makeWaterNode();
    waterRightPanner = wR.panner;
    waterRightFilter = wR.filter;
    waterRightGain = wR.gain;

    initialized = true;
    applyBusGains();
    void loadAudioAssets();
    notifyListeners();
  };

  const ensureMusicPlaying = () => {
    if (!musicEl || disposed) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (musicEl.paused) {
      void musicEl.play().catch(() => {});
    }
  };

  const unlock = () => {
    if (disposed) return;
    if (!initialized) initGraph();
    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          applyBusGains();
          ensureMusicPlaying();
          notifyListeners();
        })
        .catch(() => {});
    } else {
      applyBusGains();
      ensureMusicPlaying();
    }
  };

  const onFirstGesture = () => unlock();
  const onVisibilityChange = () => {
    applyBusGains();
    if (typeof document !== 'undefined' && document.hidden) {
      if (musicEl && !musicEl.paused) musicEl.pause();
    } else if (initialized && ctx?.state === 'running') {
      ensureMusicPlaying();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });
    window.addEventListener('touchstart', onFirstGesture, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  const canPlay = () => Boolean(ctx && initialized && ctx.state === 'running');

  const playBufferOneShot = (
    key: AssetKey,
    targetNode: AudioNode | null,
    gainLevel: number,
    playbackRate = 1.0,
    whenOffset = 0,
    filterHz?: number
  ): void => {
    if (!canPlay() || !ctx || !targetNode) return;
    const buf = buffers[key];
    if (!buf) return;

    const now = ctx.currentTime + whenOffset;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(playbackRate, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gainLevel), now);

    let filtNode: BiquadFilterNode | null = null;
    if (filterHz) {
      filtNode = ctx.createBiquadFilter();
      filtNode.type = 'lowpass';
      filtNode.frequency.setValueAtTime(filterHz, now);
      src.connect(filtNode);
      filtNode.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(targetNode);
    src.onended = () => {
      src.disconnect();
      if (filtNode) filtNode.disconnect();
      g.disconnect();
    };
    src.start(now);
  };

  const triggerSpatialTone = (
    targetNode: AudioNode,
    freqStart: number,
    freqEnd: number,
    delaySec: number,
    durationSec: number,
    peakGain: number,
    wave: OscillatorType = 'sine'
  ): void => {
    if (!canPlay() || !ctx) return;
    const t0 = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + durationSec * 0.75);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), t0 + Math.min(0.014, durationSec * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

    osc.connect(g);
    g.connect(targetNode);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(t0);
    osc.stop(t0 + durationSec + 0.02);
  };

  const computeDopplerRatio = (
    srcPos: Vec3Tuple,
    srcVel: Vec3Tuple,
    lisPos: Vec3Tuple,
    lisVel: Vec3Tuple
  ): number => {
    const dx = lisPos.x - srcPos.x;
    const dy = lisPos.y - srcPos.y;
    const dz = lisPos.z - srcPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.05) return 1.0;
    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    // Approach rate along line of sight
    const vRel = (srcVel.x - lisVel.x) * nx + (srcVel.y - lisVel.y) * ny + (srcVel.z - lisVel.z) * nz;
    const clampedRel = Math.max(-18, Math.min(18, vRel));
    const virtualSoundSpeed = 165;
    return virtualSoundSpeed / (virtualSoundSpeed - clampedRel);
  };

  return {
    unlock,
    setDucked: (nextDucked) => {
      ducked = nextDucked;
      applyBusGains();
    },
    setCinematicFade: (gainScale, rampSec = 0.5) => {
      cinematicFadeScale = clamp01(gainScale);
      if (!ctx || !engineBus || !environmentBus) return;
      const now = ctx.currentTime;
      const tau = Math.max(0.05, rampSec * 0.35);
      const engineDuck = ducked ? 0.34 : 1.0;
      const envDuck = ducked ? 0.5 : 1.0;
      const musicDuck = ducked ? 0.55 : 1.0;
      engineBus.gain.setTargetAtTime(Math.max(0.0001, volumes.engine * engineDuck * cinematicFadeScale), now, tau);
      environmentBus.gain.setTargetAtTime(Math.max(0.0001, volumes.environment * envDuck * cinematicFadeScale), now, tau);
      if (musicBus) {
        musicBus.gain.setTargetAtTime(
          Math.max(0.0001, volumes.music * MUSIC_HEADROOM * musicDuck * musicFlightDuck * Math.max(0.06, cinematicFadeScale)),
          now,
          tau
        );
      }
    },
    getVolumes: () => ({ ...volumes }),
    setVolume: (channel, value) => {
      volumes[channel] = clamp01(value);
      saveVolumes(volumes);
      applyBusGains();
      notifyListeners();
    },
    isReady: () => assetsReady,
    isUnlocked: () => Boolean(ctx && ctx.state === 'running'),
    onStateChange: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    update: (s, deltaSec = 0.016) => {
      if (!canPlay() || !ctx) return;
      const now = ctx.currentTime;
      const dt = Math.min(0.05, Math.max(0.001, deltaSec));

      // Smooth input curves so rapid key taps or framerate jitter never step-jump parameters
      const rawSpeedNorm = Math.min(1.5, Math.max(0, s.speed / 16));
      const speedAlpha = rawSpeedNorm > smoothSpeedNorm ? 1 - Math.exp(-dt * 4.5) : 1 - Math.exp(-dt * 2.2);
      smoothSpeedNorm += (rawSpeedNorm - smoothSpeedNorm) * speedAlpha;

      const targetBoost = s.boost && s.speed > 1.5 ? 1 : 0;
      const boostAlpha = targetBoost > smoothBoost ? 1 - Math.exp(-dt * 7.0) : 1 - Math.exp(-dt * 2.6);
      smoothBoost += (targetBoost - smoothBoost) * boostAlpha;

      const rawHeightAtten = Math.exp(-Math.max(0, s.heightAboveWater - 1.15) * 0.28);
      smoothHeightAtten += (rawHeightAtten - smoothHeightAtten) * (1 - Math.exp(-dt * 5.0));

      const accelNorm = Math.min(1, Math.max(0, s.accel / 20));
      const decelNorm = Math.min(1, Math.max(0, -s.accel / 18));

      // Natural coasting bypass bleed when dropping quickly from high cruise/afterburner
      if (s.accel < -5.5 && prevSampleSpeed > 8.5 && now - lastDecelAt > 0.95) {
        lastDecelAt = now;
        playBufferOneShot('decelRelease', engineBus, 0.14 + Math.min(0.1, decelNorm * 0.1), 0.96);
      }
      prevSampleSpeed = s.speed;

      // Update Web Audio 3D Listener from live Three.js camera
      const lisPos = s.listenerPos ?? { x: 0, y: 3.5, z: -10.9 };
      const lisFwd = s.listenerForward ?? { x: 0, y: -0.22, z: 0.97 };
      const lisUp = s.listenerUp ?? { x: 0, y: 1, z: 0 };
      const lisVel = s.listenerVelocity ?? { x: 0, y: 0, z: 0 };
      setListenerPose(ctx, lisPos, lisFwd, lisUp, now);

      const shipPos = s.shipPos ?? { x: 0, y: 0, z: 0 };
      const shipFwd = s.shipForward ?? { x: 0, y: 0, z: 1 };
      const shipVel = s.shipVelocity ?? { x: 0, y: 0, z: 0 };

      // Acoustic camera aspect: behind exhaust nozzles (1) vs in front of fuselage nose (0)
      const camToShipX = lisPos.x - shipPos.x;
      const camToShipY = lisPos.y - shipPos.y;
      const camToShipZ = lisPos.z - shipPos.z;
      const camDist = Math.hypot(camToShipX, camToShipY, camToShipZ) || 1;
      const exhaustDot =
        (camToShipX * -shipFwd.x + camToShipY * -shipFwd.y + camToShipZ * -shipFwd.z) / camDist;
      const exhaustFacing = 0.5 + 0.5 * Math.max(-1, Math.min(1, exhaustDot));

      const lPos = s.thrusterLeftPos ?? { x: shipPos.x + 1.18, y: shipPos.y, z: shipPos.z - 4.65 };
      const rPos = s.thrusterRightPos ?? { x: shipPos.x - 1.18, y: shipPos.y, z: shipPos.z - 4.65 };
      const wLPos = s.waterLeftPos ?? { x: lPos.x, y: -2.35, z: lPos.z };
      const wRPos = s.waterRightPos ?? { x: rPos.x, y: -2.35, z: rPos.z };

      // Subtle turn/maneuver thruster differential load + stationary vectored-turn jet
      const turnLoadL = Math.max(0, -s.turnRate) * 0.16;
      const turnLoadR = Math.max(0, s.turnRate) * 0.16;
      smoothLeftTurbineLoad += (turnLoadL - smoothLeftTurbineLoad) * (1 - Math.exp(-dt * 7.0));
      smoothRightTurbineLoad += (turnLoadR - smoothRightTurbineLoad) * (1 - Math.exp(-dt * 7.0));

      const leftTurnJetTarget = s.turningInPlace && s.turnRate < -0.05 ? Math.min(1, Math.abs(s.turnRate) * 1.15) : 0;
      const rightTurnJetTarget = s.turningInPlace && s.turnRate > 0.05 ? Math.min(1, Math.abs(s.turnRate) * 1.15) : 0;
      smoothLeftTurnJet += (leftTurnJetTarget - smoothLeftTurnJet) * (1 - Math.exp(-dt * 11.0));
      smoothRightTurnJet += (rightTurnJetTarget - smoothRightTurnJet) * (1 - Math.exp(-dt * 11.0));

      const baseTurbineRate = 0.8 + smoothSpeedNorm * 0.46 + accelNorm * 0.08 + smoothBoost * 0.34;
      const baseSubRate = 0.9 + smoothSpeedNorm * 0.24 + smoothBoost * 0.18;
      const basePlasmaRate = 0.94 + smoothSpeedNorm * 0.28 + smoothBoost * 0.24;

      const updateRig = (
        rig: ReturnType<typeof createThrusterRig> | null,
        pos: Vec3Tuple,
        extraLoad: number,
        turnJet: number,
        jitterPhase: number
      ) => {
        if (!rig) return;
        setPannerPosition(rig.panner, pos, now, 0.025);
        const doppler = computeDopplerRatio(pos, shipVel, lisPos, lisVel);
        const { subSrc, turbineSrc, plasmaSrc } = rig.getSources();

        // Organic hover micro-drift so stationary hover breathes realistically
        const hoverFlutter = Math.sin(now * 1.45 + jitterPhase) * 0.012 + Math.sin(now * 2.9 + jitterPhase) * 0.006;

        if (subSrc) {
          subSrc.playbackRate.setTargetAtTime((baseSubRate + extraLoad * 0.06 + turnJet * 0.08) * rig.microDetune * doppler, now, 0.09);
        }
        if (turbineSrc) {
          turbineSrc.playbackRate.setTargetAtTime(
            (baseTurbineRate + extraLoad * 0.18 + turnJet * 0.26 + hoverFlutter) * rig.microDetune * doppler,
            now,
            0.09
          );
        }
        if (plasmaSrc) {
          plasmaSrc.playbackRate.setTargetAtTime(
            (basePlasmaRate + extraLoad * 0.1 + turnJet * 0.16) * rig.microDetune * doppler,
            now,
            0.09
          );
        }

        const rearWeight = 0.78 + exhaustFacing * 0.32;
        const subTarget = (0.24 + smoothSpeedNorm * 0.18 + smoothBoost * 0.16 + extraLoad * 0.08 + turnJet * 0.13) * rearWeight;
        const turbTarget =
          (0.11 + smoothSpeedNorm * 0.22 + accelNorm * 0.06 + smoothBoost * 0.14 + extraLoad * 0.09 + turnJet * 0.16) *
          (0.86 + exhaustFacing * 0.22);
        const plasmaTarget =
          (0.055 + smoothSpeedNorm * 0.12 + accelNorm * 0.04 + smoothBoost * 0.14 + extraLoad * 0.05 + turnJet * 0.09) *
          (0.82 + exhaustFacing * 0.28);

        rig.subGain.gain.setTargetAtTime(subTarget, now, 0.09);
        rig.subFilter.frequency.setTargetAtTime(145 + smoothSpeedNorm * 95 + smoothBoost * 65 + turnJet * 55 + exhaustFacing * 35, now, 0.09);

        rig.turbineGain.gain.setTargetAtTime(turbTarget, now, 0.09);
        rig.turbineFilter.frequency.setTargetAtTime(
          (s.isHovering ? 640 : 880) + smoothSpeedNorm * 1650 + smoothBoost * 950 + turnJet * 620 - (1 - exhaustFacing) * 280,
          now,
          0.1
        );

        rig.plasmaGain.gain.setTargetAtTime(plasmaTarget, now, 0.09);
        rig.plasmaFilter.frequency.setTargetAtTime(420 + smoothSpeedNorm * 920 + smoothBoost * 780 + turnJet * 420, now, 0.1);
      };

      updateRig(leftEngineRig, lPos, smoothLeftTurbineLoad, smoothLeftTurnJet, 0.2);
      updateRig(rightEngineRig, rPos, smoothRightTurbineLoad, smoothRightTurnJet, 1.9);

      // Aerodynamic wind & high-speed pressure rush past the cockpit
      if (aeroWindGain && aeroWindFilter) {
        const speedWind = Math.pow(Math.min(1.4, smoothSpeedNorm), 1.45);
        const turnWash = (smoothLeftTurnJet + smoothRightTurnJet) * 0.045;
        const aeroLevel = 0.008 + speedWind * 0.24 + smoothBoost * 0.22 + turnWash;
        aeroWindGain.gain.setTargetAtTime(aeroLevel, now, 0.11);
        aeroWindFilter.frequency.setTargetAtTime(240 + speedWind * 620 + smoothBoost * 360 + turnWash * 900, now, 0.11);
        if (aeroWindSrc) {
          aeroWindSrc.playbackRate.setTargetAtTime(0.86 + speedWind * 0.34 + smoothBoost * 0.2, now, 0.12);
        }
      }

      // Ocean Swell Layers + Gentle Night Breeze
      if (oceanGainA && oceanPanA && oceanFilterA && oceanGainB && oceanPanB && oceanFilterB && nightBreezeGain) {
        const swellDriftA = Math.sin(now * 0.17) * 0.22;
        const swellDriftB = Math.cos(now * 0.13) * 0.22;
        oceanPanA.pan.setTargetAtTime(-0.44 + swellDriftA, now, 0.2);
        oceanPanB.pan.setTargetAtTime(0.44 + swellDriftB, now, 0.2);
        // Subtle open-water loudness drop when soaring high above the ocean
        const envPresence = 0.72 + 0.28 * smoothHeightAtten;
        oceanGainA.gain.setTargetAtTime(0.19 * envPresence, now, 0.18);
        oceanGainB.gain.setTargetAtTime(0.19 * envPresence, now, 0.18);
        oceanFilterA.frequency.setTargetAtTime(460 + Math.sin(now * 0.23) * 85, now, 0.25);
        oceanFilterB.frequency.setTargetAtTime(440 + Math.cos(now * 0.19) * 85, now, 0.25);
        nightBreezeGain.gain.setTargetAtTime(0.068 + (1 - smoothHeightAtten) * 0.025, now, 0.2);
      }

      // Dual 3D Water Downwash / Wake Turbulence synchronized with height, nozzle tilt, and V-wake energy
      const fLeft = s.thrusterLeftForce ?? s.thrusterForce;
      const fRight = s.thrusterRightForce ?? s.thrusterForce;
      const wakeDrive = Math.pow(smoothSpeedNorm, 1.15) * 0.19 * smoothHeightAtten;
      const boostSpray = smoothBoost * 0.11 * smoothHeightAtten;

      if (waterLeftPanner && waterLeftFilter && waterLeftGain) {
        setPannerPosition(waterLeftPanner, wLPos, now, 0.03);
        const leftTurb = (fLeft * smoothHeightAtten * 0.16 + wakeDrive + boostSpray) * (0.85 + 0.15 * smoothLeftTurbineLoad);
        waterLeftGain.gain.setTargetAtTime(0.008 * smoothHeightAtten + leftTurb + smoothLeftTurnJet * smoothHeightAtten * 0.12, now, 0.09);
        waterLeftFilter.frequency.setTargetAtTime(
          420 + smoothSpeedNorm * 580 + fLeft * 260 + smoothBoost * 240 + smoothLeftTurnJet * 380,
          now,
          0.1
        );
      }
      if (waterRightPanner && waterRightFilter && waterRightGain) {
        setPannerPosition(waterRightPanner, wRPos, now, 0.03);
        const rightTurb = (fRight * smoothHeightAtten * 0.16 + wakeDrive + boostSpray) * (0.85 + 0.15 * smoothRightTurbineLoad);
        waterRightGain.gain.setTargetAtTime(0.008 * smoothHeightAtten + rightTurb + smoothRightTurnJet * smoothHeightAtten * 0.12, now, 0.09);
        waterRightFilter.frequency.setTargetAtTime(
          430 + smoothSpeedNorm * 580 + fRight * 260 + smoothBoost * 240 + smoothRightTurnJet * 380,
          now,
          0.1
        );
      }

      // Gently duck & warm background music under heavy thrust/boost or modal focus
      if (musicBus && musicFilter) {
        musicFlightDuck = Math.max(0.54, 1 - smoothBoost * 0.34 - Math.min(1, smoothSpeedNorm) * 0.12);
        const musicDuck = ducked ? 0.55 : 1.0;
        musicBus.gain.setTargetAtTime(
          Math.max(0.0001, volumes.music * MUSIC_HEADROOM * musicDuck * musicFlightDuck),
          now,
          0.16
        );
        musicFilter.frequency.setTargetAtTime(
          ducked ? 2800 : 5200 - smoothBoost * 1800,
          now,
          0.2
        );
      }

      // 3D Spatial Audio for offshore stations & monolith (electrical hum, surf crashes, pings)
      if (s.stations && s.stations.length > 0) {
        for (const st of s.stations) {
          const rig = ensureStationRig(st.id);
          if (!rig) continue;
          setPannerPosition(rig.panner, st.pos, now, 0.05);

          const stDist = Math.hypot(st.pos.x - lisPos.x, st.pos.y - lisPos.y, st.pos.z - lisPos.z);
          const distEnv = Math.exp(-Math.max(0, stDist - 12) * 0.026);
          const isMono = st.profile === 'monolith';
          const isCinema = st.profile === 'cinema';

          if (isCinema) {
            rig.oscA.frequency.setTargetAtTime(110.0, now, 0.12);
            rig.oscB.frequency.setTargetAtTime(55.0, now, 0.12);

            const impact = Math.max(0, Math.min(1.0, st.waveImpact ?? 0.25));
            const humTarget = Math.max(0.0001, (0.044 + st.approachFactor * 0.048) * distEnv);
            const warmPad = Math.max(0.0001, (0.012 + st.approachFactor * 0.026) * distEnv);
            const surfTarget = Math.max(0.0001, (0.028 + impact * 0.065) * distEnv);

            rig.humGain.gain.setTargetAtTime(humTarget, now, 0.16);
            rig.humFilter.frequency.setTargetAtTime(175 + st.approachFactor * 120, now, 0.18);
            rig.carrierGain.gain.setTargetAtTime(warmPad, now, 0.16);
            rig.carrierFilter.frequency.setTargetAtTime(520 + st.approachFactor * 260, now, 0.2);
            rig.surfGain.gain.setTargetAtTime(surfTarget, now, 0.14);
            rig.surfFilter.frequency.setTargetAtTime(320 + impact * 420, now, 0.16);

            if (stDist < 84 && now >= rig.nextPingAt) {
              rig.nextPingAt = now + 4.4 + ((rig.pingPhase * 0.618) % 1) * 1.8;
              rig.pingPhase += 1;
              const padPeak = (0.018 + st.approachFactor * 0.026) * distEnv;
              triggerSpatialTone(rig.panner, 440, 554.37, 0, 0.42, padPeak, 'sine');
              triggerSpatialTone(rig.panner, 659.25, 659.25, 0.1, 0.36, padPeak * 0.6, 'triangle');
            }
          } else if (isMono) {
            rig.oscA.frequency.setTargetAtTime(73.4, now, 0.1);
            rig.oscB.frequency.setTargetAtTime(36.7, now, 0.1);

            const impact = Math.max(0, Math.min(1.2, st.waveImpact ?? 0));
            const humTarget = Math.max(0.0001, (0.056 + st.approachFactor * 0.052) * distEnv);
            const energyVib = Math.max(0.0001, (0.014 + st.approachFactor * 0.032) * (0.85 + 0.15 * Math.sin(now * 0.95)) * distEnv);
            const surfTarget = Math.max(0.0001, (0.042 + impact * 0.11 + st.approachFactor * 0.048) * distEnv);

            rig.humGain.gain.setTargetAtTime(humTarget, now, 0.16);
            rig.humFilter.frequency.setTargetAtTime(125 + st.approachFactor * 85, now, 0.18);
            rig.carrierGain.gain.setTargetAtTime(energyVib, now, 0.16);
            rig.carrierFilter.frequency.setTargetAtTime(380 + st.approachFactor * 160 + Math.sin(now * 0.65) * 75, now, 0.2);
            rig.surfGain.gain.setTargetAtTime(surfTarget, now, 0.12);
            rig.surfFilter.frequency.setTargetAtTime(340 + impact * 620 + st.approachFactor * 200, now, 0.14);

            if (stDist < 82 && now >= rig.nextPingAt) {
              rig.nextPingAt = now + 5.2 + ((rig.pingPhase * 0.618) % 1) * 2.2;
              rig.pingPhase += 1;
              const fathomPeak = (0.024 + st.approachFactor * 0.032) * distEnv;
              triggerSpatialTone(rig.panner, 185, 110, 0, 0.55, fathomPeak, 'sine');
            }
          } else {
            const humTarget = Math.max(0.0001, (0.042 + st.approachFactor * 0.044) * distEnv);
            const carrierTarget = Math.max(0.0001, (0.015 + st.approachFactor * 0.028) * distEnv);

            rig.humGain.gain.setTargetAtTime(humTarget, now, 0.14);
            rig.humFilter.frequency.setTargetAtTime(200 + st.approachFactor * 145, now, 0.16);
            rig.carrierGain.gain.setTargetAtTime(carrierTarget, now, 0.14);
            rig.carrierFilter.frequency.setTargetAtTime(
              780 + st.approachFactor * 520 + Math.sin(now * 0.85) * 140,
              now,
              0.18
            );
            rig.surfGain.gain.setTargetAtTime(0.0001, now, 0.15);

            if (stDist < 88 && now >= rig.nextPingAt) {
              rig.nextPingAt = now + 2.7 + ((rig.pingPhase * 0.618) % 1) * 1.3;
              rig.pingPhase += 1;
              const pingPeak = (0.02 + st.approachFactor * 0.036) * distEnv;
              const fBase = rig.pingPhase % 2 === 0 ? 960 : 1140;
              triggerSpatialTone(rig.panner, fBase, fBase * 1.32, 0, 0.16, pingPeak, 'sine');
              triggerSpatialTone(rig.panner, fBase * 1.5, fBase * 1.5, 0.14, 0.11, pingPeak * 0.65, 'triangle');
            }
          }
        }
      }
    },
    playBootReady: () => {
      if (!canPlay()) return;
      playBufferOneShot('bootReady', interfaceBus, 0.34, 1.0);
    },
    playIgnite: (isBoost) => {
      if (!canPlay() || !ctx) return;
      const now = ctx.currentTime;
      if (isBoost) {
        if (now - lastBoostIgniteAt < 0.72) return;
        lastBoostIgniteAt = now;
        lastIgniteAt = now;
        playBufferOneShot('boostIgnite', engineBus, 0.56, 1.0);
      } else {
        if (now - lastIgniteAt < 0.45) return;
        lastIgniteAt = now;
        playBufferOneShot('cruiseIgnite', engineBus, 0.32, 0.98 + Math.random() * 0.05);
      }
    },
    playAirbrake: () => {
      if (!canPlay() || !ctx) return;
      const now = ctx.currentTime;
      if (now - lastBrakeAt < 0.52) return;
      lastBrakeAt = now;
      lastDecelAt = now;
      playBufferOneShot('decelRelease', engineBus, 0.3, 1.04);
    },
    playDecelRelease: (intensity = 0.7) => {
      if (!canPlay() || !ctx) return;
      const now = ctx.currentTime;
      if (now - lastDecelAt < 0.85) return;
      lastDecelAt = now;
      playBufferOneShot('decelRelease', engineBus, 0.22 * clamp01(intensity), 0.95);
    },
    playVtolShift: (toHover) => {
      if (!canPlay() || !ctx) return;
      const now = ctx.currentTime;
      if (now - lastVtolAt < 0.28) return;
      lastVtolAt = now;
      playBufferOneShot('vtolServo', engineBus, 0.22, toHover ? 0.92 : 1.08);
    },
    playTurnBurst: (side, pos) => {
      if (!canPlay() || !ctx || !engineBus) return;
      const now = ctx.currentTime;
      if (now - lastTurnBurstAt < 0.28) return;
      lastTurnBurstAt = now;

      let targetNode: AudioNode = engineBus;
      let panner: PannerNode | null = null;
      if (pos) {
        panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 11;
        panner.maxDistance = 85;
        panner.rolloffFactor = 0.6;
        panner.coneInnerAngle = 360;
        panner.coneOuterAngle = 360;
        setPannerPosition(panner, pos, now, 0.005);
        panner.connect(engineBus);
        targetNode = panner;
      }

      const layers: Array<{ key: AssetKey; gain: number; rate: number; filterHz?: number }> = [
        { key: 'vtolServo', gain: 0.26, rate: side === 'left' ? 1.04 : 1.08 },
        { key: 'cruiseIgnite', gain: 0.24, rate: 1.22, filterHz: 1450 },
      ];
      let activeCount = 0;

      for (const layer of layers) {
        const buf = buffers[layer.key];
        if (!buf) continue;
        activeCount += 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(layer.rate, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(layer.gain, now);

        let filtNode: BiquadFilterNode | null = null;
        if (layer.filterHz) {
          filtNode = ctx.createBiquadFilter();
          filtNode.type = 'lowpass';
          filtNode.frequency.setValueAtTime(layer.filterHz, now);
          src.connect(filtNode);
          filtNode.connect(g);
        } else {
          src.connect(g);
        }
        g.connect(targetNode);
        src.onended = () => {
          src.disconnect();
          if (filtNode) filtNode.disconnect();
          g.disconnect();
          activeCount -= 1;
          if (activeCount <= 0 && panner) panner.disconnect();
        };
        src.start(now);
      }

      if (activeCount === 0 && panner) {
        panner.disconnect();
      }
    },
    playStationConnect: (pos) => {
      if (!canPlay() || !ctx || !interfaceBus) return;
      const now = ctx.currentTime;
      if (now - lastStationConnectAt < 0.65) return;
      lastStationConnectAt = now;

      let targetNode: AudioNode = interfaceBus;
      let panner: PannerNode | null = null;
      if (pos) {
        panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 14;
        panner.maxDistance = 95;
        panner.rolloffFactor = 0.55;
        setPannerPosition(panner, pos, now, 0.005);
        panner.connect(interfaceBus);
        targetNode = panner;
      }

      // Futuristic 3-step comms handshake harmonic + soft spatial carrier shimmer
      triggerSpatialTone(targetNode, 660, 740, 0, 0.14, 0.09, 'sine');
      triggerSpatialTone(targetNode, 990, 1080, 0.06, 0.16, 0.1, 'sine');
      triggerSpatialTone(targetNode, 1320, 1480, 0.12, 0.24, 0.11, 'triangle');
      playBufferOneShot('hudMarker', targetNode, 0.18, 1.12, 0, 2600);

      if (panner) {
        window.setTimeout(() => {
          panner?.disconnect();
        }, 900);
      }
    },
    playMonolithEnter: (pos) => {
      if (!canPlay() || !ctx || !interfaceBus) return;
      const now = ctx.currentTime;
      if (now - lastStationConnectAt < 0.75) return;
      lastStationConnectAt = now;

      let targetNode: AudioNode = interfaceBus;
      let panner: PannerNode | null = null;
      if (pos) {
        panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 14;
        panner.maxDistance = 100;
        panner.rolloffFactor = 0.55;
        setPannerPosition(panner, pos, now, 0.005);
        panner.connect(interfaceBus);
        targetNode = panner;
      }

      // Deep haunting sub-resonance chord for approaching the classified obsidian monolith
      triggerSpatialTone(targetNode, 196, 147, 0, 0.58, 0.11, 'sine');
      triggerSpatialTone(targetNode, 294, 220, 0.08, 0.52, 0.08, 'triangle');
      playBufferOneShot('holoOpen', targetNode, 0.16, 0.72, 0, 1100);

      if (panner) {
        window.setTimeout(() => {
          panner?.disconnect();
        }, 1100);
      }
    },
    playCinemaEnter: (pos) => {
      if (!canPlay() || !ctx || !interfaceBus) return;
      const now = ctx.currentTime;
      if (now - lastStationConnectAt < 0.7) return;
      lastStationConnectAt = now;

      let targetNode: AudioNode = interfaceBus;
      let panner: PannerNode | null = null;
      if (pos) {
        panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 14;
        panner.maxDistance = 100;
        panner.rolloffFactor = 0.55;
        setPannerPosition(panner, pos, now, 0.005);
        panner.connect(interfaceBus);
        targetNode = panner;
      }

      // Warm anamorphic cinema activation triad (soft bass foundation + rising harmonic chime)
      triggerSpatialTone(targetNode, 110, 146.83, 0, 0.65, 0.11, 'sine');
      triggerSpatialTone(targetNode, 440, 554.37, 0.05, 0.48, 0.08, 'triangle');
      triggerSpatialTone(targetNode, 880, 1108.73, 0.12, 0.52, 0.075, 'sine');
      playBufferOneShot('holoOpen', targetNode, 0.2, 0.94, 0, 2200);

      if (panner) {
        window.setTimeout(() => {
          panner?.disconnect();
        }, 1100);
      }
    },
    playHangarUnlock: (pos) => {
      if (!canPlay() || !ctx || !environmentBus) return;
      const now = ctx.currentTime;
      let target: AudioNode = environmentBus;
      let panner: PannerNode | null = null;
      if (pos) {
        panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 16;
        panner.maxDistance = 120;
        panner.rolloffFactor = 0.55;
        setPannerPosition(panner, pos, now, 0.005);
        panner.connect(environmentBus);
        target = panner;
      }
      // Subtle access confirmation + pneumatic lock disengagement clack
      triggerSpatialTone(target, 560, 840, 0, 0.16, 0.08, 'sine');
      triggerSpatialTone(target, 165, 92, 0.06, 0.19, 0.12, 'triangle');
      playBufferOneShot('vtolServo', target, 0.2, 0.85, 0.04, 1400);
      if (panner) {
        window.setTimeout(() => panner?.disconnect(), 900);
      }
    },
    playHangarDoorSlide: (opening, pos) => {
      if (!canPlay() || !ctx || !environmentBus) return;
      const now = ctx.currentTime;
      let target: AudioNode = environmentBus;
      let panner: PannerNode | null = null;
      if (pos) {
        panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 18;
        panner.maxDistance = 125;
        panner.rolloffFactor = 0.52;
        setPannerPosition(panner, pos, now, 0.005);
        panner.connect(environmentBus);
        target = panner;
      }

      // Deep hydraulic motor & track drive rumble (~1.9s heavy mechanical sweep)
      const motor = ctx.createOscillator();
      motor.type = 'sawtooth';
      motor.frequency.setValueAtTime(opening ? 68 : 96, now);
      motor.frequency.exponentialRampToValueAtTime(opening ? 104 : 62, now + 1.85);

      const mFilter = ctx.createBiquadFilter();
      mFilter.type = 'lowpass';
      mFilter.frequency.setValueAtTime(210, now);
      mFilter.frequency.linearRampToValueAtTime(opening ? 360 : 185, now + 1.4);

      const mGain = ctx.createGain();
      mGain.gain.setValueAtTime(0.0001, now);
      mGain.gain.linearRampToValueAtTime(0.11, now + 0.16);
      mGain.gain.setValueAtTime(0.1, now + 1.5);
      mGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.02);

      motor.connect(mFilter);
      mFilter.connect(mGain);
      mGain.connect(target);
      motor.onended = () => {
        motor.disconnect();
        mFilter.disconnect();
        mGain.disconnect();
      };
      motor.start(now);
      motor.stop(now + 2.05);

      // Filtered rail friction metallic slide layered over buffer noise
      const noiseBuf = buffers.windAero || buffers.oceanA;
      if (noiseBuf) {
        const slideSrc = ctx.createBufferSource();
        slideSrc.buffer = noiseBuf;
        slideSrc.loop = true;
        slideSrc.playbackRate.setValueAtTime(opening ? 1.05 : 0.88, now);

        const sFilt = ctx.createBiquadFilter();
        sFilt.type = 'bandpass';
        sFilt.frequency.setValueAtTime(opening ? 280 : 380, now);
        sFilt.frequency.linearRampToValueAtTime(opening ? 440 : 220, now + 1.8);
        sFilt.Q.setValueAtTime(2.4, now);

        const sGain = ctx.createGain();
        sGain.gain.setValueAtTime(0.0001, now);
        sGain.gain.linearRampToValueAtTime(0.14, now + 0.18);
        sGain.gain.setValueAtTime(0.12, now + 1.55);
        sGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.98);

        slideSrc.connect(sFilt);
        sFilt.connect(sGain);
        sGain.connect(target);
        slideSrc.onended = () => {
          slideSrc.disconnect();
          sFilt.disconnect();
          sGain.disconnect();
        };
        slideSrc.start(now);
        slideSrc.stop(now + 2.0);
      }

      if (panner) {
        window.setTimeout(() => panner?.disconnect(), 2300);
      }
    },
    playHangarDoorStop: (pos) => {
      if (!canPlay() || !ctx || !environmentBus) return;
      const now = ctx.currentTime;
      let target: AudioNode = environmentBus;
      let panner: PannerNode | null = null;
      if (pos) {
        panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 16;
        panner.maxDistance = 120;
        panner.rolloffFactor = 0.55;
        setPannerPosition(panner, pos, now, 0.005);
        panner.connect(environmentBus);
        target = panner;
      }
      // Heavy mechanical end-stop dampened impact & lock engagement
      triggerSpatialTone(target, 68, 28, 0, 0.34, 0.22, 'triangle');
      triggerSpatialTone(target, 145, 72, 0.03, 0.16, 0.1, 'sine');
      if (panner) {
        window.setTimeout(() => panner?.disconnect(), 700);
      }
    },
    playZoneEnter: (targetPos) => {
      if (!canPlay() || !ctx || !interfaceBus) return;
      const now = ctx.currentTime;
      if (now - lastZoneAt < 0.45) return;
      lastZoneAt = now;
      const buf = buffers.hudMarker;
      if (!buf) return;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.32, now);

      if (typeof targetPos === 'object' && targetPos !== null) {
        const panner = ctx.createPanner();
        panner.panningModel = panningModel;
        panner.distanceModel = 'inverse';
        panner.refDistance = 12;
        panner.maxDistance = 85;
        panner.rolloffFactor = 0.5;
        setPannerPosition(panner, targetPos, now, 0.005);
        src.connect(g);
        g.connect(panner);
        panner.connect(interfaceBus);
        src.onended = () => {
          src.disconnect();
          g.disconnect();
          panner.disconnect();
        };
      } else {
        const stereo = ctx.createStereoPanner();
        const panVal = typeof targetPos === 'number' ? Math.max(-0.75, Math.min(0.75, targetPos)) : 0;
        stereo.pan.setValueAtTime(panVal, now);
        src.connect(g);
        g.connect(stereo);
        stereo.connect(interfaceBus);
        src.onended = () => {
          src.disconnect();
          g.disconnect();
          stereo.disconnect();
        };
      }
      src.start(now);
    },
    playModalOpen: () => {
      playBufferOneShot('holoOpen', interfaceBus, 0.32, 1.0);
    },
    playModalClose: () => {
      playBufferOneShot('holoClose', interfaceBus, 0.3, 1.0);
    },
    playUiHover: () => {
      if (!canPlay() || !ctx) return;
      const now = ctx.currentTime;
      if (now - lastHoverAt < 0.065) return;
      lastHoverAt = now;
      playBufferOneShot('uiHover', interfaceBus, 0.14, 0.98 + Math.random() * 0.04);
    },
    playUiClick: () => {
      if (!canPlay() || !ctx) return;
      const now = ctx.currentTime;
      if (now - lastClickAt < 0.06) return;
      lastClickAt = now;
      playBufferOneShot('uiClick', interfaceBus, 0.28, 0.99 + Math.random() * 0.03);
    },
    dispose: () => {
      disposed = true;
      listeners.clear();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', onFirstGesture);
        window.removeEventListener('keydown', onFirstGesture);
        window.removeEventListener('touchstart', onFirstGesture);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      stoppables.forEach((node) => {
        try {
          node.stop();
        } catch {
          // Already stopped
        }
      });
      if (musicSrc) {
        try {
          musicSrc.disconnect();
        } catch {
          // Already disconnected
        }
        musicSrc = null;
      }
      if (musicEl) {
        musicEl.pause();
        musicEl.removeAttribute('src');
        musicEl.load();
        musicEl = null;
      }
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
