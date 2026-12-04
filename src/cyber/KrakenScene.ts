import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ControlInput, CraftState, WorldZone } from './types';
import {
  createNightSkyEnvironment,
  createOceanEnvironment,
  QUALITY_PRESETS,
  WATER_LEVEL,
  type GraphicsQuality,
} from './environment';
import type { SoundEngine, StationSoundInput } from './soundEngine';
import {
  createShipVfxController,
  getPolygonDeckCoverage,
  type ThrusterImpactData,
} from './shipVfx';
import type { HoverSurfaceData } from './stations/types';
import {
  createCustomStationForZone,
  resolveCircleColliders,
  type OceanStation,
  type StationCollider,
} from './stations';

export type CameraPresetKey = 'hero' | 'rear' | 'cockpit' | 'top';

export interface KrakenSceneOptions {
  container: HTMLElement;
  zones: WorldZone[];
  isMobile: boolean;
  initialQuality?: GraphicsQuality;
  soundEngine?: SoundEngine;
  inputRef: React.MutableRefObject<ControlInput>;
  craftRef: React.MutableRefObject<CraftState>;
  onActiveZoneChange: (zoneId: string | null) => void;
  onSelectZone?: (zone: WorldZone) => void;
  onOuterZoneChange?: (inOuter: boolean) => void;
  onCinemaSequenceStart?: (zoneId: string) => void;
  onCinemaBlackoutStart?: () => void;
  onReady?: () => void;
}

export interface KrakenSceneHandle {
  setOverdrive: (v: boolean) => void;
  setStealth: (v: boolean) => void;
  setWireframe: (v: boolean) => void;
  setAutoOrbit: (v: boolean) => void;
  setCameraPreset: (preset: CameraPresetKey) => void;
  teleportToZone: (zone: WorldZone) => void;
  exitCinemaEntry: () => void;
  setPaused: (paused: boolean) => void;
  setQuality: (quality: GraphicsQuality) => void;
  dispose: () => void;
}

function createHullTextures() {
  const size = 1024;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#757575';
  rCtx.fillRect(0, 0, size, size);

  bCtx.strokeStyle = 'rgba(255,255,255,0.045)';
  bCtx.lineWidth = 1;
  for (let i = 0; i < size; i += 8) {
    bCtx.beginPath(); bCtx.moveTo(i, 0); bCtx.lineTo(i, size); bCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(0, i); bCtx.lineTo(size, i); bCtx.stroke();
  }

  const panels = [
    [20, 20, 460, 220], [500, 20, 504, 300], [20, 260, 220, 340],
    [260, 260, 220, 340], [500, 340, 240, 260], [760, 340, 244, 420],
    [20, 620, 460, 384], [500, 620, 240, 384], [760, 780, 244, 224],
  ];

  panels.forEach(([x, y, w, h], idx) => {
    bCtx.fillStyle = idx % 2 === 0 ? '#969696' : '#6c6c6c';
    bCtx.fillRect(x, y, w, h);

    rCtx.fillStyle = idx % 3 === 0 ? '#555555' : '#909090';
    rCtx.fillRect(x, y, w, h);

    bCtx.strokeStyle = '#1a1a1a';
    bCtx.lineWidth = 5;
    bCtx.strokeRect(x, y, w, h);

    bCtx.strokeStyle = '#c8c8c8';
    bCtx.lineWidth = 1.5;
    bCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);

    bCtx.fillStyle = '#202020';
    const rOff = 14;
    [
      [x + rOff, y + rOff], [x + w - rOff, y + rOff],
      [x + rOff, y + h - rOff], [x + w - rOff, y + h - rOff],
    ].forEach(([rx, ry]) => {
      bCtx.beginPath();
      bCtx.arc(rx, ry, 3, 0, Math.PI * 2);
      bCtx.fill();
    });

    if (idx % 3 === 1) {
      bCtx.fillStyle = '#252525';
      for (let vx = x + 28; vx < x + w - 28; vx += 18) {
        bCtx.fillRect(vx, y + h - 38, 10, 18);
      }
    }
  });

  bCtx.strokeStyle = '#151515';
  bCtx.lineWidth = 4;
  bCtx.beginPath();
  bCtx.moveTo(0, 512); bCtx.lineTo(512, 0);
  bCtx.moveTo(512, 1024); bCtx.lineTo(1024, 512);
  bCtx.stroke();

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.2, 2.2);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.2, 2.2);

  return { bumpMap, roughnessMap };
}

function createPlasmaMaterial(isInner: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSpeedNorm: { value: 0 },
      uThrust: { value: 1 },
      uIsInner: { value: isInner ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeedNorm;
      uniform float uIsInner;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;

      void main() {
        vUv = uv;
        vec3 pos = position;

        // Subtle organic plasma flutter increasing toward the fading tail (uv.y -> 1)
        float amp = mix(0.055, 0.025, uIsInner) * uv.y * (0.45 + 0.75 * uSpeedNorm);
        float wave1 = sin(uv.y * 11.0 - uTime * (12.0 + uSpeedNorm * 16.0) + pos.x * 4.0);
        float wave2 = cos(uv.y * 17.0 - uTime * (16.0 + uSpeedNorm * 20.0) + pos.y * 4.0);
        pos.x += wave1 * amp;
        pos.y += wave2 * amp;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeedNorm;
      uniform float uThrust;
      uniform float uIsInner;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float y = clamp(vUv.y, 0.0, 1.0);
        // View-angle Fresnel soft edge so the cylinder never shows hard geometry borders
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float edgeFade = pow(ndotv, mix(2.05, 1.2, uIsInner));

        // Scrolling ionized plasma turbulence (seamless wrap around circumference uv.x)
        float angle = vUv.x * 6.2831853;
        vec2 flowUv = vec2(cos(angle) * 1.4 + sin(angle) * 0.6, y * 4.5 - uTime * (4.5 + uSpeedNorm * 6.5));
        float n1 = vnoise(flowUv * 1.8);
        float n2 = vnoise(flowUv * 4.1 + vec2(3.7, -uTime * 3.2));
        float turb = n1 * 0.65 + n2 * 0.35;

        // Supersonic Mach shock diamonds near nozzle
        float machFreq = mix(18.0, 26.0, uSpeedNorm);
        float machWave = 0.5 + 0.5 * cos(y * machFreq - uTime * (7.0 + uSpeedNorm * 11.0));
        float mach = pow(machWave, 3.5) * exp(-y * 2.4) * (0.35 + 0.65 * uSpeedNorm);

        // Smooth nozzle entry + organic turbulent tail fade
        float entry = smoothstep(0.0, 0.05, y);
        float tailFade = pow(max(0.0, 1.0 - y), mix(1.45, 1.85, uIsInner));
        tailFade *= mix(0.65 + 0.55 * turb, 0.85 + 0.3 * turb, uIsInner);

        float alpha = edgeFade * entry * tailFade * uThrust;
        alpha += mach * edgeFade * uIsInner * 0.45 * uThrust;
        alpha = clamp(alpha, 0.0, 1.0);

        // Realistic hot plasma color gradient: white-peach nozzle -> crimson plasma -> deep ember tail
        vec3 hotCore = vec3(1.0, 0.88, 0.80);
        vec3 midPlasma = vec3(1.0, 0.14, 0.28);
        vec3 tailEmber = vec3(0.48, 0.02, 0.09);

        vec3 col = mix(hotCore, midPlasma, smoothstep(0.04, mix(0.32, 0.55, uIsInner), y));
        col = mix(col, tailEmber, smoothstep(0.45, 0.96, y));
        col += hotCore * mach * 0.7;

        float intensity = mix(0.75, 1.35, uIsInner) * (0.78 + 0.22 * uSpeedNorm);
        gl_FragColor = vec4(col * intensity, alpha * mix(0.78, 0.94, uIsInner));
      }
    `,
  });
}

function createSparkTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,180,180,0.7)');
  grad.addColorStop(1, 'rgba(255,0,40,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(canvas);
}

export function createKrakenScene(options: KrakenSceneOptions): KrakenSceneHandle {
  const {
    container,
    zones,
    isMobile,
    initialQuality = 'low',
    soundEngine,
    inputRef,
    craftRef,
    onActiveZoneChange,
    onOuterZoneChange,
    onCinemaSequenceStart,
    onCinemaBlackoutStart,
    onReady,
  } = options;
  let currentQuality: GraphicsQuality = initialQuality;

  // 1. SCENE, RENDERER & POST-PROCESSING
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040714);

  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;
  const CHASE_DISTANCE = 17.0;
  const CHASE_PHI = 1.355; // ~12.4 deg down to look-ahead target (~17.3 deg down to ship, wider ocean & galaxy framing)
  const LOOK_AHEAD = 2.8;
  const TARGET_Y = 0.65;

  const getCameraFov = (w: number, h: number) => {
    const aspect = w / Math.max(h, 1);
    if (aspect < 0.9) return 56;
    if (aspect < 1.25) return 48;
    return 42;
  };

  const computeRenderPixelRatio = (w: number, h: number, quality: GraphicsQuality) => {
    const presetPr = QUALITY_PRESETS[quality].maxPixelRatio;
    const devicePr = window.devicePixelRatio || 1;
    if (!isMobile) return Math.min(devicePr, presetPr);
    // Keep mobile framebuffer within 720p bounds (<= 1280x720) for crispness and smooth frame pacing
    const capBy720p = Math.min(1280 / Math.max(w, 1), 720 / Math.max(h, 1));
    return THREE.MathUtils.clamp(Math.min(devicePr, 1.25, capBy720p), 0.6, 1.25);
  };

  let baseCameraFov = getCameraFov(width, height);
  const camera = new THREE.PerspectiveCamera(baseCameraFov, width / Math.max(height, 1), 0.1, 1200);
  camera.position.set(0, 4.29, -13.81);

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
    precision: 'highp',
  });
  const pixelRatio = computeRenderPixelRatio(width, height, currentQuality);
  renderer.setSize(width, height);
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = QUALITY_PRESETS[currentQuality].shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  const envTex = createNightSkyEnvironment(renderer);
  scene.environment = envTex;
  scene.environmentIntensity = 0.85;

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));

  const reflCamera = new THREE.PerspectiveCamera(getCameraFov(width, height), width / Math.max(height, 1), 0.1, 1200);
  const shipReflTarget = new THREE.Vector3();
  const shipReflMatrix = new THREE.Matrix4();
  const tmpClearCol = new THREE.Color();
  const getReflSize = (q: GraphicsQuality) => (q === 'high' || q === 'ultra' ? 512 : 320);
  const initialReflSize = getReflSize(currentQuality);
  const shipReflRT = new THREE.WebGLRenderTarget(initialReflSize, initialReflSize, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.floor(width * 0.5), Math.floor(height * 0.5)),
    0.34,
    0.38,
    0.86
  );
  bloomPass.enabled = QUALITY_PRESETS[currentQuality].bloom;
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = !isMobile;
  controls.enableDamping = true;
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.dampingFactor = 0.055;
  controls.minDistance = 11.5;
  controls.maxDistance = 24.0;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.ROTATE,
  };
  controls.target.set(0, TARGET_Y, LOOK_AHEAD);
  controls.autoRotate = false;

  // 2. MATERIALS
  const { bumpMap, roughnessMap } = createHullTextures();
  const materials = {
    obsidianHull: new THREE.MeshStandardMaterial({
      color: 0x181b24,
      metalness: 0.68,
      roughness: 0.4,
      bumpMap,
      bumpScale: 0.032,
      roughnessMap,
    }),
    matteCarbon: new THREE.MeshStandardMaterial({
      color: 0x11131a,
      metalness: 0.35,
      roughness: 0.62,
      bumpMap,
      bumpScale: 0.02,
    }),
    gunmetal: new THREE.MeshStandardMaterial({
      color: 0x2a2d3a,
      metalness: 0.82,
      roughness: 0.28,
    }),
    chromeDark: new THREE.MeshStandardMaterial({
      color: 0x454a5e,
      metalness: 0.9,
      roughness: 0.18,
    }),
    crimsonArmor: new THREE.MeshStandardMaterial({
      color: 0x520a18,
      metalness: 0.72,
      roughness: 0.3,
      bumpMap,
      bumpScale: 0.015,
    }),
    canopyGlass: new THREE.MeshStandardMaterial({
      color: 0x1a0006,
      metalness: 0.35,
      roughness: 0.08,
      transparent: true,
      opacity: 0.84,
    }),
    neonRed: new THREE.MeshStandardMaterial({
      color: 0xff0033,
      emissive: 0xff002b,
      emissiveIntensity: 3.4,
      roughness: 0.2,
      metalness: 0.1,
    }),
    neonCore: new THREE.MeshStandardMaterial({
      color: 0xff8866,
      emissive: 0xff1e38,
      emissiveIntensity: 5.5,
      roughness: 0.1,
    }),
    neonSoft: new THREE.MeshStandardMaterial({
      color: 0xcc0026,
      emissive: 0xff002b,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    }),
    holoWire: new THREE.MeshBasicMaterial({
      color: 0xff0033,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
    }),
  };

  // 3. KRAKEN-09 SPACESHIP BUILDER
  const shipRoot = new THREE.Group();
  shipRoot.rotation.order = 'YXZ';
  shipRoot.scale.setScalar(0.55);
  scene.add(shipRoot);

  const shipBody = new THREE.Group();
  shipRoot.add(shipBody);

  function createFlatExtrude(points: [number, number][], depth: number, bevel = 0.06) {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -depth / 2);
    geo.rotateX(Math.PI / 2);
    return geo;
  }

  function createSideExtrude(points: [number, number][], thickness: number, bevel = 0.04) {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -thickness / 2);
    geo.rotateY(-Math.PI / 2);
    return geo;
  }

  function addMirrored(parent: THREE.Object3D, builderFn: (side: 1 | -1) => THREE.Object3D) {
    const right = builderFn(1);
    const left = builderFn(-1);
    parent.add(right, left);
    return [right, left];
  }

  // A. Central Fuselage
  const coreUpperGeo = createFlatExtrude([
    [0, 4.6], [0.75, 3.6], [1.45, 1.5], [1.65, -2.0],
    [1.35, -4.7], [-1.35, -4.7], [-1.65, -2.0], [-1.45, 1.5], [-0.75, 3.6],
  ], 0.72, 0.14);
  const coreUpper = new THREE.Mesh(coreUpperGeo, materials.obsidianHull);
  coreUpper.position.y = 0.18;
  shipBody.add(coreUpper);

  const coreLowerGeo = createFlatExtrude([
    [0, 4.1], [0.65, 3.0], [1.25, 1.0], [1.4, -2.2],
    [1.1, -4.5], [-1.1, -4.5], [-1.4, -2.2], [-1.25, 1.0], [-0.65, 3.0],
  ], 0.52, 0.12);
  const coreLower = new THREE.Mesh(coreLowerGeo, materials.matteCarbon);
  coreLower.position.y = -0.32;
  shipBody.add(coreLower);

  const spineCarapaceGeo = createFlatExtrude([
    [0, 0.3], [0.85, -0.3], [1.05, -2.8], [0.75, -4.6],
    [-0.75, -4.6], [-1.05, -2.8], [-0.85, -0.3],
  ], 0.42, 0.09);
  const spineCarapace = new THREE.Mesh(spineCarapaceGeo, materials.obsidianHull);
  spineCarapace.position.y = 0.68;
  shipBody.add(spineCarapace);

  const spineChannel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 3.8), materials.neonRed);
  spineChannel.position.set(0, 0.94, -2.35);
  shipBody.add(spineChannel);

  for (let i = 0; i < 8; i++) {
    const zPos = -0.75 - i * 0.44;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(1.18 - i * 0.035, 0.14, 0.16), materials.gunmetal);
    rib.position.set(0, 0.92, zPos);
    rib.rotation.x = 0.25;
    shipBody.add(rib);

    const ventGlow = new THREE.Mesh(new THREE.BoxGeometry(0.85 - i * 0.025, 0.04, 0.09), materials.neonSoft);
    ventGlow.position.set(0, 0.89, zPos - 0.16);
    shipBody.add(ventGlow);
  }

  // B. Twin Forward Split Mandibles
  addMirrored(shipBody, (side) => {
    const group = new THREE.Group();
    const mandibleGeo = createFlatExtrude([
      [side * 0.32, 7.6], [side * 0.56, 7.1], [side * 1.28, 3.6],
      [side * 1.48, 1.4], [side * 0.52, 1.6], [side * 0.34, 4.4], [side * 0.22, 6.9],
    ], 0.36, 0.07);
    const blade = new THREE.Mesh(mandibleGeo, materials.obsidianHull);
    blade.position.y = 0.02;
    group.add(blade);

    const topPlateGeo = createFlatExtrude([
      [side * 0.42, 6.7], [side * 0.88, 3.8], [side * 1.02, 2.0],
      [side * 0.58, 2.2], [side * 0.38, 4.8],
    ], 0.12, 0.03);
    const topPlate = new THREE.Mesh(topPlateGeo, materials.crimsonArmor);
    topPlate.position.y = 0.26;
    group.add(topPlate);

    const innerNeon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 4.2), materials.neonRed);
    innerNeon.position.set(side * 0.31, 0.04, 4.75);
    innerNeon.rotation.y = side * -0.045;
    group.add(innerNeon);

    const tipLight = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.7), materials.neonCore);
    tipLight.position.set(side * 0.36, 0.18, 7.05);
    tipLight.rotation.y = side * -0.14;
    group.add(tipLight);

    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.2, 8), materials.chromeDark);
    piston.rotation.x = Math.PI / 2;
    piston.position.set(side * 0.25, -0.16, 4.2);
    group.add(piston);

    return group;
  });

  const sensorPod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 1.5, 6), materials.gunmetal);
  sensorPod.rotation.x = Math.PI / 2;
  sensorPod.position.set(0, -0.04, 4.85);
  shipBody.add(sensorPod);

  const sensorEye = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 12), materials.neonCore);
  sensorEye.rotation.x = Math.PI / 2;
  sensorEye.position.set(0, -0.04, 5.62);
  shipBody.add(sensorEye);

  // C. Cockpit Canopy
  const cockpitGroup = new THREE.Group();
  cockpitGroup.position.set(0, 0.62, 1.35);
  shipBody.add(cockpitGroup);

  const collarGeo = createFlatExtrude([
    [0, 2.2], [0.66, 1.2], [0.76, -1.4], [-0.76, -1.4], [-0.66, 1.2],
  ], 0.24, 0.06);
  cockpitGroup.add(new THREE.Mesh(collarGeo, materials.gunmetal));

  const canopyGeo = new THREE.CylinderGeometry(0.32, 0.72, 3.15, 6, 1);
  canopyGeo.rotateX(Math.PI / 2);
  canopyGeo.scale(1.02, 0.66, 1.0);
  const canopy = new THREE.Mesh(canopyGeo, materials.canopyGlass);
  canopy.position.set(0, 0.34, 0.05);
  canopy.rotation.x = 0.09;
  cockpitGroup.add(canopy);

  [-0.75, 0.15, 0.95].forEach((zOff, idx) => {
    const scale = 1.0 - idx * 0.16;
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(0.58 * scale, 0.045, 6, 6, Math.PI),
      materials.obsidianHull
    );
    arch.position.set(0, 0.12, zOff);
    arch.scale.set(1.12, 0.85, 1);
    cockpitGroup.add(arch);
  });

  const canopySpine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 2.75), materials.obsidianHull);
  canopySpine.position.set(0, 0.61, 0.18);
  canopySpine.rotation.x = 0.14;
  cockpitGroup.add(canopySpine);

  const pilotSeat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.45), materials.matteCarbon);
  pilotSeat.position.set(0, 0.26, -0.35);
  pilotSeat.rotation.x = -0.25;
  cockpitGroup.add(pilotSeat);

  const hudScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.24), materials.neonRed);
  hudScreen.position.set(0, 0.34, 0.68);
  hudScreen.rotation.x = -0.4;
  cockpitGroup.add(hudScreen);

  addMirrored(cockpitGroup, (side) => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 2.2), materials.neonRed);
    strip.position.set(side * 0.68, 0.16, 0.0);
    strip.rotation.y = side * -0.09;
    return strip;
  });

  // D. Heavy Side Intakes
  addMirrored(shipBody, (side) => {
    const nacelle = new THREE.Group();
    const housingGeo = createFlatExtrude([
      [side * 1.25, 2.75], [side * 2.15, 2.15], [side * 2.45, -1.6],
      [side * 1.95, -4.3], [side * 1.15, -4.3], [side * 1.15, 2.2],
    ], 0.86, 0.1);
    const housing = new THREE.Mesh(housingGeo, materials.obsidianHull);
    housing.position.y = 0.05;
    nacelle.add(housing);

    const intakeFrame = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.62, 0.35), materials.gunmetal);
    intakeFrame.position.set(side * 1.72, 0.06, 2.42);
    intakeFrame.rotation.y = side * -0.22;
    nacelle.add(intakeFrame);

    const intakeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.38, 0.14), materials.neonRed);
    intakeGlow.position.set(side * 1.72, 0.06, 2.48);
    intakeGlow.rotation.y = side * -0.22;
    nacelle.add(intakeGlow);

    for (let s = -1; s <= 1; s++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.055, 0.24), materials.matteCarbon);
      slat.position.set(side * 1.73, 0.06 + s * 0.13, 2.54);
      slat.rotation.y = side * -0.22;
      nacelle.add(slat);
    }

    const sideNeon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 4.6), materials.neonRed);
    sideNeon.position.set(side * 2.38, 0.28, -0.8);
    nacelle.add(sideNeon);

    for (let i = 0; i < 4; i++) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.16, 0.65), materials.gunmetal);
      pod.position.set(side * 1.78, 0.56, 0.9 - i * 1.15);
      nacelle.add(pod);
    }

    return nacelle;
  });

  // E. Swept Wings, Winglets & Railguns
  const blinkingLights: { mat: THREE.MeshStandardMaterial; offset: number }[] = [];
  const exhaustPlumes: THREE.Mesh[] = [];
  const thrusterGroups: THREE.Group[] = [];
  const exhaustCores: THREE.Mesh[] = [];
  const plasmaMaterials: THREE.ShaderMaterial[] = [];
  const thrusterLights: THREE.PointLight[] = [];

  addMirrored(shipBody, (side) => {
    const wingGroup = new THREE.Group();

    const mainWingGeo = createFlatExtrude([
      [side * 1.95, 1.35], [side * 6.55, -2.55], [side * 6.75, -3.75],
      [side * 4.55, -4.35], [side * 3.85, -3.45], [side * 1.95, -3.95],
    ], 0.22, 0.05);
    const mainWing = new THREE.Mesh(mainWingGeo, materials.obsidianHull);
    mainWing.position.y = -0.02;
    wingGroup.add(mainWing);

    const upperPlateGeo = createFlatExtrude([
      [side * 2.15, 0.55], [side * 5.25, -2.1], [side * 5.15, -3.25], [side * 2.15, -2.85],
    ], 0.14, 0.04);
    const upperPlate = new THREE.Mesh(upperPlateGeo, materials.matteCarbon);
    upperPlate.position.y = 0.16;
    wingGroup.add(upperPlate);

    const accentPlateGeo = createFlatExtrude([
      [side * 2.65, -0.35], [side * 4.65, -2.05], [side * 4.35, -2.55], [side * 2.65, -1.35],
    ], 0.06, 0.015);
    const accentPlate = new THREE.Mesh(accentPlateGeo, materials.crimsonArmor);
    accentPlate.position.y = 0.25;
    wingGroup.add(accentPlate);

    const leadingStart = new THREE.Vector3(side * 2.15, 0.04, 1.25);
    const leadingEnd = new THREE.Vector3(side * 6.5, 0.04, -2.5);
    const leadNeon = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.075, leadingStart.distanceTo(leadingEnd)),
      materials.neonRed
    );
    leadNeon.position.copy(leadingStart.clone().add(leadingEnd).multiplyScalar(0.5));
    leadNeon.lookAt(leadingEnd);
    wingGroup.add(leadNeon);

    const traceStart = new THREE.Vector3(side * 2.4, 0.26, -0.9);
    const traceEnd = new THREE.Vector3(side * 5.4, 0.12, -3.15);
    const traceNeon = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.04, traceStart.distanceTo(traceEnd)),
      materials.neonSoft
    );
    traceNeon.position.copy(traceStart.clone().add(traceEnd).multiplyScalar(0.5));
    traceNeon.lookAt(traceEnd);
    wingGroup.add(traceNeon);

    const wingletGeo = createSideExtrude([
      [-2.35, 0.35], [-3.95, 0.15], [-4.95, -1.25], [-3.75, -1.35], [-2.55, -0.25],
    ], 0.14, 0.03);
    const winglet = new THREE.Mesh(wingletGeo, materials.obsidianHull);
    winglet.position.set(side * 6.62, -0.05, 0);
    winglet.rotation.z = side * 0.24;
    wingGroup.add(winglet);

    const wingletEdge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.55, 0.08), materials.neonRed);
    wingletEdge.position.set(side * 6.82, -0.62, -4.35);
    wingletEdge.rotation.z = side * 0.24;
    wingletEdge.rotation.x = 0.56;
    wingGroup.add(wingletEdge);

    const tipSpear = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.065, 2.2, 8), materials.chromeDark);
    tipSpear.rotation.x = Math.PI / 2;
    tipSpear.position.set(side * 6.6, 0.04, -2.05);
    wingGroup.add(tipSpear);

    const strobeMat = materials.neonCore.clone();
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), strobeMat);
    strobe.position.set(side * 6.6, 0.04, -0.92);
    wingGroup.add(strobe);
    blinkingLights.push({ mat: strobeMat, offset: side > 0 ? 0 : Math.PI });

    for (let h = 0; h < 2; h++) {
      const actuator = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 8), materials.gunmetal);
      actuator.rotation.x = Math.PI / 2;
      actuator.position.set(side * (3.1 + h * 1.4), -0.18, -3.55 - h * 0.45);
      wingGroup.add(actuator);
    }

    // Railguns
    const gunGroup = new THREE.Group();
    gunGroup.position.set(side * 3.15, -0.48, -0.6);

    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.44, 1.55), materials.gunmetal);
    pylon.position.set(0, 0.22, -0.1);
    gunGroup.add(pylon);

    gunGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 2.3), materials.matteCarbon));

    [-0.1, 0.1].forEach((bx) => {
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 2.9), materials.chromeDark);
      barrel.position.set(bx, 0, 1.65);
      gunGroup.add(barrel);
    });

    const railGlow = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 2.65), materials.neonRed);
    railGlow.position.set(0, 0, 1.6);
    gunGroup.add(railGlow);

    for (let r = 0; r < 4; r++) {
      const ring = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.08), materials.gunmetal);
      ring.position.set(0, 0, 1.15 + r * 0.52);
      gunGroup.add(ring);
    }

    wingGroup.add(gunGroup);
    return wingGroup;
  });

  // G. Twin Canted Dorsal Tail Fins
  addMirrored(shipBody, (side) => {
    const finGroup = new THREE.Group();
    const finGeo = createSideExtrude([
      [-1.3, 0.0], [-4.5, 0.0], [-5.35, 1.85], [-4.35, 1.98], [-2.35, 0.55],
    ], 0.12, 0.03);
    finGroup.add(new THREE.Mesh(finGeo, materials.obsidianHull));

    const finNeon = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 1.05), materials.neonRed);
    finNeon.position.set(0, 1.9, -4.85);
    finNeon.rotation.x = 0.12;
    finGroup.add(finNeon);

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.035, 0.85, 6), materials.chromeDark);
    antenna.rotation.x = -0.45;
    antenna.position.set(0, 2.15, -4.95);
    finGroup.add(antenna);

    finGroup.position.set(side * 1.18, 0.52, 0);
    finGroup.rotation.z = side * -0.44;
    return finGroup;
  });

  // H. Twin Heavy Ion Thrusters
  addMirrored(shipBody, (side) => {
    const engineGroup = new THREE.Group();
    engineGroup.position.set(side * 1.18, 0.02, -4.65);

    const shroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.64, 1.15, 12, 1, true),
      materials.gunmetal
    );
    shroud.rotation.x = Math.PI / 2;
    engineGroup.add(shroud);

    const petalCount = 12;
    for (let i = 0; i < petalCount; i++) {
      const angle = (i / petalCount) * Math.PI * 2;
      const petal = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.72),
        i % 2 === 0 ? materials.obsidianHull : materials.chromeDark
      );
      const r = 0.62;
      petal.position.set(Math.cos(angle) * r, Math.sin(angle) * r, -0.52);
      petal.rotation.z = angle + Math.PI / 2;
      petal.rotation.x = 0.16;
      engineGroup.add(petal);
    }

    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.055, 10, 24), materials.neonCore);
    glowRing.position.z = -0.58;
    engineGroup.add(glowRing);

    const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(0.48, 24), materials.neonCore);
    coreDisc.rotation.y = Math.PI;
    coreDisc.position.z = -0.35;
    engineGroup.add(coreDisc);

    // Multi-layered volumetric plasma exhaust (outer sheath + hot Mach-diamond core)
    const plumeGeo = new THREE.CylinderGeometry(0.025, 0.45, 3.8, 24, 14, true);
    plumeGeo.rotateX(-Math.PI / 2);
    plumeGeo.translate(0, 0, -1.9);
    const outerPlasmaMat = createPlasmaMaterial(false);
    plasmaMaterials.push(outerPlasmaMat);
    const plume = new THREE.Mesh(plumeGeo, outerPlasmaMat);
    plume.position.z = -0.44;
    engineGroup.add(plume);
    exhaustPlumes.push(plume);

    const innerGeo = new THREE.CylinderGeometry(0.012, 0.23, 2.2, 18, 10, true);
    innerGeo.rotateX(-Math.PI / 2);
    innerGeo.translate(0, 0, -1.1);
    const innerPlasmaMat = createPlasmaMaterial(true);
    plasmaMaterials.push(innerPlasmaMat);
    const innerPlume = new THREE.Mesh(innerGeo, innerPlasmaMat);
    innerPlume.position.z = -0.40;
    engineGroup.add(innerPlume);
    exhaustCores.push(innerPlume);

    const eLight = new THREE.PointLight(0xff1438, 1.8, 10, 2);
    eLight.position.set(0, 0, -1.5);
    engineGroup.add(eLight);
    thrusterLights.push(eLight);
    thrusterGroups.push(engineGroup);

    return engineGroup;
  });

  const auxHousing = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.7), materials.gunmetal);
  auxHousing.position.set(0, -0.05, -4.85);
  shipBody.add(auxHousing);

  const auxGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.24), materials.neonRed);
  auxGlow.rotation.y = Math.PI;
  auxGlow.position.set(0, -0.05, -5.21);
  shipBody.add(auxGlow);

  // I. Ventral Reactor & Greebles
  const ventralRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.08, 8, 6), materials.gunmetal);
  ventralRing.rotation.x = Math.PI / 2;
  ventralRing.position.set(0, -0.62, -0.85);
  shipBody.add(ventralRing);

  const ventralCore = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 6), materials.neonRed);
  ventralCore.position.set(0, -0.61, -0.85);
  shipBody.add(ventralCore);

  addMirrored(shipBody, (side) => {
    const greebles = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.85, 6), materials.chromeDark);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(side * (0.82 + (i % 2) * 0.12), -0.58, -3.5 + i * 0.95);
      greebles.add(pipe);
    }
    for (let j = 0; j < 5; j++) {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.14), materials.neonRed);
      led.position.set(side * 1.48, -0.15, 2.2 - j * 1.15);
      greebles.add(led);
    }
    return greebles;
  });

  // J. Holographic Wireframe Overlay
  const wireframeGroup = new THREE.Group();
  wireframeGroup.visible = false;
  shipBody.traverse((child) => {
    if (
      child instanceof THREE.Mesh &&
      !exhaustPlumes.includes(child) &&
      !exhaustCores.includes(child)
    ) {
      child.castShadow = true;
      const wMesh = new THREE.Mesh(child.geometry, materials.holoWire);
      child.updateWorldMatrix(true, false);
      wMesh.applyMatrix4(child.matrixWorld);
      wMesh.scale.multiplyScalar(1.006);
      wireframeGroup.add(wMesh);
    }
  });
  shipRoot.add(wireframeGroup);

  // 4. REALISTIC OCEAN, NIGHT SKY, WHITE STARS & FULL MOON
  const oceanEnv = createOceanEnvironment(scene, currentQuality);

  // Exhaust Embers
  const emberCount = 80;
  const emberPos = new Float32Array(emberCount * 3);
  const emberVel = new Float32Array(emberCount);
  let thrusterTilt = 0;
  const thrusterYaw = [0, 0];
  function resetEmber(i: number) {
    const idx = i % 2;
    const side = idx === 0 ? 1 : -1;
    const ry = thrusterYaw[idx];
    emberPos[i * 3] = side * 1.18 - Math.sin(ry) * 0.8 + (Math.random() - 0.5) * 0.25;
    emberPos[i * 3 + 1] = 0.02 + Math.sin(thrusterTilt) * Math.cos(ry) * 0.8 + (Math.random() - 0.5) * 0.25;
    emberPos[i * 3 + 2] = -4.65 - Math.cos(thrusterTilt) * Math.cos(ry) * 0.8 - Math.random() * 0.6;
    emberVel[i] = 7 + Math.random() * 12;
  }
  for (let i = 0; i < emberCount; i++) {
    resetEmber(i);
    emberPos[i * 3 + 2] -= Math.random() * 7;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberSystem = new THREE.Points(
    emberGeo,
    new THREE.PointsMaterial({
      color: 0xff3355,
      map: createSparkTexture(),
      size: 0.14,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  shipRoot.add(emberSystem);

  const shipVfx = createShipVfxController({
    scene,
    shipRoot,
    shipBody,
    thrusterGroups,
    isMobile,
  });

  // 6. PORTFOLIO ZONE BEACONS & FULL 3D STATIONS ON THE OCEAN
  const beaconsGroup = new THREE.Group();
  scene.add(beaconsGroup);
  const stationsGroup = new THREE.Group();
  scene.add(stationsGroup);
  const beaconMeshes: { zone: WorldZone; ring: THREE.Mesh; crystal: THREE.Mesh; hitbox: THREE.Mesh }[] = [];
  const oceanStations: OceanStation[] = [];
  const allStationColliders: StationCollider[] = [];
  const beaconMaterials: THREE.Material[] = [];
  const beaconRingGeo = new THREE.RingGeometry(2.6, 2.85, 6);
  beaconRingGeo.rotateX(-Math.PI / 2);
  const beaconBeamGeo = new THREE.CylinderGeometry(0.04, 0.14, 7.5, 8);
  const beaconCrystalGeo = new THREE.OctahedronGeometry(0.85, 0);
  const beaconHitboxGeo = new THREE.CylinderGeometry(3.0, 3.0, 6.0, 8);
  const beaconHitboxMat = new THREE.MeshBasicMaterial({ visible: false });

  zones.forEach((zone) => {
    const customStation = createCustomStationForZone(zone, {
      quality: currentQuality,
      isMobile,
    });
    if (customStation) {
      stationsGroup.add(customStation.group);
      oceanStations.push(customStation);
      allStationColliders.push(...customStation.colliders);
      return;
    }

    const [zx, , zz] = zone.position;
    const zoneGroup = new THREE.Group();
    zoneGroup.position.set(zx, WATER_LEVEL + 0.14, zz);

    const ringMat = new THREE.MeshBasicMaterial({
      color: zone.color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    const ring = new THREE.Mesh(beaconRingGeo, ringMat);
    zoneGroup.add(ring);

    const beamMat = new THREE.MeshBasicMaterial({
      color: zone.color,
      transparent: true,
      opacity: 0.22,
    });
    const beam = new THREE.Mesh(beaconBeamGeo, beamMat);
    beam.position.y = 3.75;
    zoneGroup.add(beam);

    const crystalMat = new THREE.MeshStandardMaterial({
      color: zone.color,
      emissive: zone.color,
      emissiveIntensity: 1.2,
      metalness: 0.6,
      roughness: 0.2,
    });
    const crystal = new THREE.Mesh(beaconCrystalGeo, crystalMat);
    crystal.position.y = 2.6;
    zoneGroup.add(crystal);

    beaconMaterials.push(ringMat, beamMat, crystalMat);

    const markerLight = new THREE.PointLight(zone.color, 2.2, 16, 2);
    markerLight.position.y = 2.6;
    zoneGroup.add(markerLight);

    const hitbox = new THREE.Mesh(beaconHitboxGeo, beaconHitboxMat);
    hitbox.position.y = 2.5;
    hitbox.userData = { zone };
    zoneGroup.add(hitbox);

    beaconsGroup.add(zoneGroup);
    beaconMeshes.push({ zone, ring, crystal, hitbox });
  });

  // Click / Tap on 3D beacons + Right-click Mouse Lock for Free-Look
  let downPos = { x: 0, y: 0 };
  let isPointerDragging = false;
  const tmpLockOffset = new THREE.Vector3();
  const tmpLockSpherical = new THREE.Spherical();

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };
  const onPointerDown = (e: PointerEvent) => {
    if (isMobile || e.pointerType === 'touch') return;
    isPointerDragging = true;
    downPos = { x: e.clientX, y: e.clientY };
  };
  const onWindowPointerUp = () => {
    isPointerDragging = false;
  };
  const onPointerUp = (e: PointerEvent) => {
    isPointerDragging = false;
    if (isMobile || e.pointerType === 'touch') return;
    if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) return;

    // Right-click toggles browser mouse lock for free 360 look-around; modals open strictly with [E]
    if (e.button === 2) {
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock();
      } else {
        renderer.domElement.requestPointerLock?.();
      }
    }
  };
  const onLockedMouseMove = (e: MouseEvent) => {
    if (isMobile || document.pointerLockElement !== renderer.domElement) return;
    tmpLockOffset.copy(camera.position).sub(controls.target);
    tmpLockSpherical.setFromVector3(tmpLockOffset);
    tmpLockSpherical.theta -= e.movementX * 0.0032;
    tmpLockSpherical.phi = THREE.MathUtils.clamp(
      tmpLockSpherical.phi - e.movementY * 0.0032,
      controls.minPolarAngle,
      controls.maxPolarAngle
    );
    tmpLockOffset.setFromSpherical(tmpLockSpherical);
    camera.position.copy(controls.target).add(tmpLockOffset);
  };

  renderer.domElement.addEventListener('contextmenu', onContextMenu);
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);
  document.addEventListener('mousemove', onLockedMouseMove);

  // 8. STATE & CAMERA PRESETS
  const state = {
    overdrive: false,
    stealth: false,
    wireframe: false,
    autoOrbit: false,
    paused: false,
    targetCamPos: null as THREE.Vector3 | null,
    targetLookAt: null as THREE.Vector3 | null,
  };

  const cameraPresets: Record<CameraPresetKey, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
    hero: { pos: new THREE.Vector3(0, 4.29, -13.81), target: new THREE.Vector3(0, TARGET_Y, LOOK_AHEAD) },
    rear: { pos: new THREE.Vector3(-6.2, 2.5, -11.8), target: new THREE.Vector3(0, 0.0, -2.5) },
    cockpit: { pos: new THREE.Vector3(3.6, 2.2, 5.8), target: new THREE.Vector3(0, 0.65, 1.3) },
    top: { pos: new THREE.Vector3(0.01, 17.5, 0.8), target: new THREE.Vector3(0, 0, 0.2) },
  };

  const onControlStart = () => {
    state.targetCamPos = null;
    state.targetLookAt = null;
  };
  controls.addEventListener('start', onControlStart);

  // 9. ANIMATION LOOP
  const clock = new THREE.Clock();
  let rafId = 0;
  let velocity = 0;
  let prevVelocity = 0;
  let smoothBoost = 0;
  let smoothedTurn = 0;
  let smoothGroundLift = 0;
  let boostPitchSurge = 0;
  let prevBoostActiveFlag = false;
  let prevCamFov = baseCameraFov;
  let stoppedTimer = 0;
  let activeZoneId: string | null = null;
  let wasOuterZone = false;
  let cinematicEntryActive = false;
  let cinematicBlackoutDispatched = false;
  let cinematicZoneId: string | null = null;
  const frameColliders: StationCollider[] = [];
  const tmpCinemaCamPos = new THREE.Vector3();
  const tmpCinemaLook = new THREE.Vector3();
  let readyFrames = 0;
  let wasHovering = false;
  let wasAccelerating = false;
  let wasBoost = false;
  let wasBraking = false;
  let prevTurnSide: 'left' | 'right' | null = null;
  const tmpCamFwd = new THREE.Vector3();
  const tmpCamUp = new THREE.Vector3();
  const tmpPrevCamPos = new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z);
  const tmpCamVel = new THREE.Vector3();
  const tmpShipFwd = new THREE.Vector3();
  const audioThrusterL = { x: 0, y: 0, z: 0 };
  const audioThrusterR = { x: 0, y: 0, z: 0 };
  const audioWaterL = { x: 0, y: WATER_LEVEL, z: 0 };
  const audioWaterR = { x: 0, y: WATER_LEVEL, z: 0 };
  const audioShipPos = { x: 0, y: 0, z: 0 };
  const audioShipFwd = { x: 0, y: 0, z: 1 };
  const audioShipVel = { x: 0, y: 0, z: 0 };
  const audioLisPos = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  const audioLisFwd = { x: 0, y: 0, z: 1 };
  const audioLisUp = { x: 0, y: 1, z: 0 };
  const audioLisVel = { x: 0, y: 0, z: 0 };
  const tmpChaseTarget = new THREE.Vector3();
  const tmpCamOffset = new THREE.Vector3();
  const tmpCamSpherical = new THREE.Spherical();

  const tmpNozzlePos = new THREE.Vector3();
  const tmpNozzleDir = new THREE.Vector3();
  const engineLWorld = new THREE.Vector3();
  const engineRWorld = new THREE.Vector3();

  const sampleSurfaceAt = (wx: number, wz: number) => {
    let bestCov = 0;
    let bestDeck: HoverSurfaceData | null = null;
    for (const st of oceanStations) {
      const deck = st.getHoverSurface?.();
      if (!deck) continue;
      const cov = getPolygonDeckCoverage(wx, wz, deck);
      if (cov > bestCov) {
        bestCov = cov;
        bestDeck = deck;
      }
    }
    const surfaceY = bestDeck ? THREE.MathUtils.lerp(WATER_LEVEL, bestDeck.surfaceY, bestCov) : WATER_LEVEL;
    return {
      surfaceY,
      onSolidDeck: bestCov > 0.35,
      deck: bestDeck,
      coverage: bestCov,
    };
  };

  const sampleThrusterImpact = (
    tg: THREE.Group | undefined,
    outWorldPos: THREE.Vector3
  ): ThrusterImpactData => {
    if (!tg) {
      outWorldPos.set(0, 0, 0);
      return {
        x: 0,
        y: WATER_LEVEL,
        z: 0,
        force: 0,
        waterForce: 0,
        dirX: 0,
        dirZ: 0,
        rayDist: 8,
        onSolidDeck: false,
      };
    }
    tg.getWorldPosition(tmpNozzlePos);
    outWorldPos.copy(tmpNozzlePos);
    tmpNozzleDir.set(0, 0, -1).transformDirection(tg.matrixWorld);
    const downDot = Math.max(0, -tmpNozzleDir.y);
    if (downDot < 0.05) {
      return {
        x: tmpNozzlePos.x,
        y: WATER_LEVEL,
        z: tmpNozzlePos.z,
        force: 0,
        waterForce: 0,
        dirX: tmpNozzleDir.x,
        dirZ: tmpNozzleDir.z,
        rayDist: 8,
        onSolidDeck: false,
      };
    }

    // Two-pass iterative surface intersection so elevated decks catch rays accurately
    let rayT = THREE.MathUtils.clamp((tmpNozzlePos.y - WATER_LEVEL) / downDot, 0.25, 8);
    let surf = sampleSurfaceAt(
      tmpNozzlePos.x + tmpNozzleDir.x * rayT,
      tmpNozzlePos.z + tmpNozzleDir.z * rayT
    );
    rayT = THREE.MathUtils.clamp((tmpNozzlePos.y - surf.surfaceY) / downDot, 0.2, 8);
    surf = sampleSurfaceAt(
      tmpNozzlePos.x + tmpNozzleDir.x * rayT,
      tmpNozzlePos.z + tmpNozzleDir.z * rayT
    );
    rayT = THREE.MathUtils.clamp((tmpNozzlePos.y - surf.surfaceY) / downDot, 0.2, 8);

    const hitX = tmpNozzlePos.x + tmpNozzleDir.x * rayT;
    const hitZ = tmpNozzlePos.z + tmpNozzleDir.z * rayT;
    const thrustMult = state.overdrive ? 1.35 : state.stealth ? 0.35 : 1.0;
    const groundAmplify = THREE.MathUtils.clamp(2.25 / Math.max(0.7, rayT), 0.85, 1.8);
    const force = THREE.MathUtils.clamp(downDot * thrustMult * groundAmplify, 0, 1.6);
    const waterForce = surf.onSolidDeck
      ? force * (1 - surf.coverage) * 0.25
      : THREE.MathUtils.clamp(downDot * thrustMult, 0, 1.35);

    return {
      x: hitX,
      y: surf.surfaceY,
      z: hitZ,
      force,
      waterForce,
      dirX: tmpNozzleDir.x,
      dirZ: tmpNozzleDir.z,
      rayDist: rayT,
      onSolidDeck: surf.onSolidDeck,
    };
  };

  const waterClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_LEVEL);
  const tmpStationCenter = new THREE.Vector2();
  const tmpStationDockCenter = new THREE.Vector2();
  const tmpMonolithCenter = new THREE.Vector2();
  const stationAudioList: StationSoundInput[] = [];

  /**
   * Renders the spaceship and custom ocean stations from a camera mirrored across WATER_LEVEL
   * into shipReflRT so the water shader samples wave-distorted planar hull & tower reflections.
   */
  const renderShipReflection = () => {
    reflCamera.position.set(camera.position.x, 2 * WATER_LEVEL - camera.position.y, camera.position.z);
    shipReflTarget.set(controls.target.x, 2 * WATER_LEVEL - controls.target.y, controls.target.z);
    reflCamera.up.set(0, 1, 0);
    reflCamera.lookAt(shipReflTarget);
    reflCamera.updateMatrixWorld(true);
    shipReflMatrix.multiplyMatrices(reflCamera.projectionMatrix, reflCamera.matrixWorldInverse);

    const prevBackground = scene.background;
    const prevFog = scene.fog;
    const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const prevSkyVis = oceanEnv.skyMesh.visible;
    const prevStarVis = oceanEnv.starMesh.visible;
    const prevWaterVis = oceanEnv.waterMesh.visible;
    const prevBeaconsVis = beaconsGroup.visible;
    const prevClipPlanes = renderer.clippingPlanes;

    scene.background = null;
    scene.fog = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.clippingPlanes = [waterClipPlane];
    shipVfx.setReflectionVisibility(false);
    oceanEnv.skyMesh.visible = false;
    oceanEnv.starMesh.visible = false;
    oceanEnv.waterMesh.visible = false;
    beaconsGroup.visible = false;

    renderer.getClearColor(tmpClearCol);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevRenderTarget = renderer.getRenderTarget();

    renderer.setRenderTarget(shipReflRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, reflCamera);

    renderer.setRenderTarget(prevRenderTarget);
    renderer.setClearColor(tmpClearCol, prevClearAlpha);
    renderer.clippingPlanes = prevClipPlanes;
    shipVfx.setReflectionVisibility(true);
    renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
    scene.background = prevBackground;
    scene.fog = prevFog;
    oceanEnv.skyMesh.visible = prevSkyVis;
    oceanEnv.starMesh.visible = prevStarVis;
    oceanEnv.waterMesh.visible = prevWaterVis;
    beaconsGroup.visible = prevBeaconsVis;
  };

  const animate = () => {
    rafId = requestAnimationFrame(animate);
    if (document.hidden) return;
    const delta = Math.min(clock.getDelta(), 0.05);
    const t = clock.getElapsedTime();

    // Ship flight / piloting over the ocean (forward only, no reverse)
    const craft = craftRef.current;
    const controlsLocked = state.paused || cinematicEntryActive;
    const input = controlsLocked ? { forward: 0, turn: 0, boost: false } : inputRef.current;

    prevVelocity = velocity;
    if (cinematicEntryActive) {
      velocity *= Math.exp(-delta * 3.8);
      if (velocity < 0.04) velocity = 0;
    } else if (input.forward > 0.05) {
      velocity += input.forward * (input.boost ? 28 : 18) * delta;
    } else if (input.forward < -0.05) {
      // S key acts as airbrake only (no moving backward)
      velocity *= Math.pow(0.005, delta);
      if (velocity < 0.04) velocity = 0;
    } else {
      velocity *= Math.pow(0.08, delta);
      if (velocity < 0.04) velocity = 0;
    }
    velocity = THREE.MathUtils.clamp(velocity, 0, input.boost ? 26 : 16);
    const accel = (velocity - prevVelocity) / Math.max(delta, 0.001);
    smoothedTurn = THREE.MathUtils.lerp(smoothedTurn, input.turn, delta * 5.5);
    craft.yaw -= input.turn * 2.2 * delta;

    // Flight maneuver one-shot SFX triggers
    const isAccelerating = input.forward > 0.05;
    const isBraking = input.forward < -0.05 && velocity > 2.0;
    if ((isAccelerating && !wasAccelerating && prevVelocity < 2.5) || (isAccelerating && input.boost && !wasBoost)) {
      soundEngine?.playIgnite(input.boost);
    }
    if (isBraking && !wasBraking) {
      soundEngine?.playAirbrake();
    }
    wasAccelerating = isAccelerating;
    wasBoost = input.boost;
    wasBraking = isBraking;

    // VTOL thruster tilt: quickly tilt downward after releasing W for hover balance;
    // when W is pressed again, snap back to horizontal thrust
    if (input.forward > 0.05) {
      stoppedTimer = 0;
    } else {
      stoppedTimer += delta;
    }
    const isHovering = stoppedTimer > 0.15;
    if (isHovering !== wasHovering) {
      wasHovering = isHovering;
      if (readyFrames >= 2) soundEngine?.playVtolShift(isHovering);
    }
    const targetTilt = isHovering ? -1.48 : 0;
    thrusterTilt = THREE.MathUtils.lerp(thrusterTilt, targetTilt, delta * 11);

    // When rotating in place (A or D while stopped), vector the thruster on the turn side outward
    const turningInPlace = velocity < 0.8 && input.forward <= 0.05 && Math.abs(input.turn) > 0.05;
    const turnSide: 'left' | 'right' | null = turningInPlace ? (input.turn < 0 ? 'left' : 'right') : null;
    const targetYaw0 = turningInPlace && input.turn < 0 ? -0.95 : 0; // A -> left thruster (+X) blasts left
    const targetYaw1 = turningInPlace && input.turn > 0 ? 0.95 : 0;  // D -> right thruster (-X) blasts right
    thrusterYaw[0] = THREE.MathUtils.lerp(thrusterYaw[0], targetYaw0, delta * 12);
    thrusterYaw[1] = THREE.MathUtils.lerp(thrusterYaw[1], targetYaw1, delta * 12);

    thrusterGroups.forEach((tg, idx) => {
      tg.rotation.x = thrusterTilt;
      tg.rotation.y = thrusterYaw[idx];
    });

    const prevX = craft.x;
    const prevZ = craft.z;
    craft.x += Math.sin(craft.yaw) * velocity * delta;
    craft.z += Math.cos(craft.yaw) * velocity * delta;
    craft.speed = Math.abs(velocity);

    // Expansive open-ocean flight space (270m unconstrained around landmarks, auto-return bank out to 325m)
    const SOFT_BOUND_RADIUS = 270;
    const MAX_BOUND_RADIUS = 325;
    const dist = Math.hypot(craft.x, craft.z);
    if (dist > SOFT_BOUND_RADIUS) {
      const rx = craft.x / dist;
      const rz = craft.z / dist;
      const excess = THREE.MathUtils.clamp(
        (dist - SOFT_BOUND_RADIUS) / (MAX_BOUND_RADIUS - SOFT_BOUND_RADIUS),
        0,
        1
      );
      const outwardDot = Math.sin(craft.yaw) * rx + Math.cos(craft.yaw) * rz;
      if (outwardDot > 0 && Math.abs(input.turn) < 0.15) {
        const inwardYaw = Math.atan2(-craft.x, -craft.z);
        const dYaw = Math.atan2(Math.sin(inwardYaw - craft.yaw), Math.cos(inwardYaw - craft.yaw));
        craft.yaw += dYaw * Math.min(1, delta * (0.48 + excess * 1.9));
      }
      if (dist > SOFT_BOUND_RADIUS + 4) {
        const pull = (dist - (SOFT_BOUND_RADIUS + 4)) * (0.35 + excess * 1.65) * delta;
        craft.x -= rx * Math.min(pull, dist - SOFT_BOUND_RADIUS);
        craft.z -= rz * Math.min(pull, dist - SOFT_BOUND_RADIUS);
      }
      if (dist > MAX_BOUND_RADIUS) {
        craft.x = rx * MAX_BOUND_RADIUS;
        craft.z = rz * MAX_BOUND_RADIUS;
      }
    }

    // Physical obstacle avoidance around offshore ocean structures + dynamic closed hangar gates
    frameColliders.length = 0;
    for (let i = 0; i < allStationColliders.length; i++) frameColliders.push(allStationColliders[i]);
    for (const st of oceanStations) {
      const dyn = st.getDynamicColliders?.();
      if (dyn && dyn.length > 0) {
        for (let i = 0; i < dyn.length; i++) frameColliders.push(dyn[i]);
      }
    }
    if (frameColliders.length > 0) {
      const col = resolveCircleColliders(craft.x, craft.z, 2.25, frameColliders);
      if (col.collided) {
        craft.x = col.x;
        craft.z = col.z;
        const forwardDot = Math.sin(craft.yaw) * col.normalX + Math.cos(craft.yaw) * col.normalZ;
        if (forwardDot < 0) {
          velocity *= Math.max(0.18, 1 + forwardDot * 0.72);
          craft.speed = Math.abs(velocity);
        }
      }
    }

    const inOuterZone = dist > SOFT_BOUND_RADIUS + 6;
    if (inOuterZone !== wasOuterZone) {
      wasOuterZone = inOuterZone;
      onOuterZoneChange?.(inOuterZone);
    }

    const actualDx = craft.x - prevX;
    const actualDz = craft.z - prevZ;
    if (actualDx !== 0 || actualDz !== 0) {
      camera.position.x += actualDx;
      camera.position.z += actualDz;
      controls.target.x += actualDx;
      controls.target.z += actualDz;
    }

    // When moving forward (or continuously in mobile flight mode), smoothly arc POV behind Kraken-09
    const shouldChaseFollow = isMobile
      ? !cinematicEntryActive
      : input.forward > 0.05 && !isPointerDragging && document.pointerLockElement !== renderer.domElement;

    if (shouldChaseFollow) {
      const turnLead = isMobile ? smoothedTurn * 0.72 : 0;
      const rightX = Math.cos(craft.yaw);
      const rightZ = -Math.sin(craft.yaw);
      tmpChaseTarget.set(
        craft.x + Math.sin(craft.yaw) * LOOK_AHEAD + rightX * turnLead,
        TARGET_Y,
        craft.z + Math.cos(craft.yaw) * LOOK_AHEAD + rightZ * turnLead
      );
      controls.target.lerp(tmpChaseTarget, Math.min(1, delta * (isMobile ? 5.6 : 5.0)));

      tmpCamOffset.copy(camera.position).sub(controls.target);
      tmpCamSpherical.setFromVector3(tmpCamOffset);
      const targetTheta = craft.yaw + Math.PI;
      const dTheta = Math.atan2(
        Math.sin(targetTheta - tmpCamSpherical.theta),
        Math.cos(targetTheta - tmpCamSpherical.theta)
      );
      const chaseRate = isMobile ? (input.forward > 0.05 ? 4.8 : 3.2) : 4.5;
      const sLerp = Math.min(1, delta * chaseRate);
      const targetChaseDist = CHASE_DISTANCE + smoothBoost * 1.45;
      tmpCamSpherical.theta += dTheta * sLerp;
      tmpCamSpherical.phi = THREE.MathUtils.lerp(tmpCamSpherical.phi, CHASE_PHI, sLerp);
      tmpCamSpherical.radius = THREE.MathUtils.lerp(tmpCamSpherical.radius, targetChaseDist, sLerp);
      tmpCamOffset.setFromSpherical(tmpCamSpherical);
      camera.position.copy(controls.target).add(tmpCamOffset);
    }

    const boostActive = (input.boost && input.forward > 0.05 && velocity > 1.8) || state.overdrive;
    const targetBoost = boostActive ? 1 : 0;
    smoothBoost += (targetBoost - smoothBoost) * (targetBoost > smoothBoost ? 1 - Math.exp(-delta * 6.5) : 1 - Math.exp(-delta * 3.2));
    if (boostActive && !prevBoostActiveFlag) {
      boostPitchSurge = 0.055;
    }
    prevBoostActiveFlag = boostActive;
    boostPitchSurge *= Math.exp(-delta * 3.8);

    const targetFov = baseCameraFov + smoothBoost * 3.8 + THREE.MathUtils.clamp((craft.speed - 12) / 14, 0, 1) * 0.9;
    if (Math.abs(camera.fov - targetFov) > 0.015) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, delta * 5.2));
      if (Math.abs(camera.fov - prevCamFov) > 0.015) {
        camera.updateProjectionMatrix();
        prevCamFov = camera.fov;
      }
    }

    const shipSurf = sampleSurfaceAt(craft.x, craft.z);
    const groundTargetLift = shipSurf.onSolidDeck
      ? 0.28 * shipSurf.coverage * (1.0 - THREE.MathUtils.smoothstep(craft.speed, 2.0, 9.5))
      : 0;
    smoothGroundLift += (groundTargetLift - smoothGroundLift) * (1 - Math.exp(-delta * 5.0));

    const hoverAmp = state.overdrive ? 0.08 : shipSurf.onSolidDeck ? 0.14 : 0.22;
    const hoverFreq = state.overdrive ? 4.2 : 1.35;
    const deckBuffet = shipSurf.onSolidDeck ? Math.sin(t * 7.8) * 0.022 + Math.cos(t * 13.4) * 0.012 : 0;
    shipRoot.position.set(craft.x, Math.sin(t * hoverFreq) * hoverAmp + deckBuffet + smoothGroundLift, craft.z);
    shipRoot.rotation.y = craft.yaw;
    shipRoot.rotation.x = THREE.MathUtils.lerp(
      shipRoot.rotation.x,
      Math.cos(t * 0.7) * 0.018 - velocity * 0.0038 + boostPitchSurge,
      delta * 6
    );
    shipRoot.rotation.z = THREE.MathUtils.lerp(
      shipRoot.rotation.z,
      Math.sin(t * 0.9) * 0.045 + input.turn * 0.22,
      delta * 6
    );

    if (state.overdrive || smoothBoost > 0.06 || (shipSurf.onSolidDeck && isHovering)) {
      const aeroVib = state.overdrive ? 0.026 : smoothBoost * 0.011;
      const groundVib = shipSurf.onSolidDeck && isHovering ? 0.0045 * shipSurf.coverage : 0;
      const totalVib = Math.max(aeroVib, groundVib);
      shipBody.position.x = Math.sin(t * 43.0) * Math.cos(t * 19.7) * totalVib;
      shipBody.position.y = Math.cos(t * 37.0) * Math.sin(t * 23.1) * totalVib * 0.85;
    } else {
      shipBody.position.set(0, 0, 0);
    }

    // Neon & Bloom
    const targetNeon = state.stealth
      ? 0.45 + Math.sin(t * 2.4) * 0.35
      : state.overdrive
        ? 5.2 + Math.sin(t * 24) * 0.6
        : 3.2 + smoothBoost * 1.45 + Math.sin(t * 3.0) * 0.35;

    materials.neonRed.emissiveIntensity = THREE.MathUtils.lerp(
      materials.neonRed.emissiveIntensity,
      targetNeon,
      delta * 5
    );
    materials.neonCore.emissiveIntensity = THREE.MathUtils.lerp(
      materials.neonCore.emissiveIntensity,
      state.overdrive ? 4.2 : state.stealth ? 0.9 : 2.4 + smoothBoost * 1.65,
      delta * 5
    );
    bloomPass.strength = THREE.MathUtils.lerp(
      bloomPass.strength,
      state.overdrive ? 0.62 : state.stealth ? 0.22 : 0.34 + smoothBoost * 0.14,
      delta * 4
    );

    // Update ship matrix & physically sample thruster surface impact points before plume scaling
    shipRoot.updateMatrixWorld(true);
    const leftThrusterImpact = sampleThrusterImpact(thrusterGroups[0], engineLWorld);
    const rightThrusterImpact = sampleThrusterImpact(thrusterGroups[1], engineRWorld);
    const thrusterImpacts = [leftThrusterImpact, rightThrusterImpact];

    const speedNorm = THREE.MathUtils.clamp(craft.speed / 16, 0, 1.4);
    const accelBoost = THREE.MathUtils.clamp(accel * 0.025, 0, 0.35);
    const plumeScaleTarget = state.overdrive
      ? 2.05
      : state.stealth
        ? 0.34
        : 0.62 + speedNorm * 0.62 + smoothBoost * 0.68 + accelBoost;
    const radialScale = state.overdrive ? 1.18 : state.stealth ? 0.68 : 0.84 + speedNorm * 0.18 + smoothBoost * 0.18;
    const flicker = 1.0 + Math.sin(t * 36) * 0.045 + Math.cos(t * 23) * 0.035;
    const thrustShaderVal = state.overdrive ? 1.35 : state.stealth ? 0.35 : 0.78 + speedNorm * 0.32 + smoothBoost * 0.38;

    for (const pm of plasmaMaterials) {
      pm.uniforms.uTime.value = t;
      pm.uniforms.uSpeedNorm.value = THREE.MathUtils.lerp(pm.uniforms.uSpeedNorm.value, speedNorm, delta * 8);
      pm.uniforms.uThrust.value = THREE.MathUtils.lerp(pm.uniforms.uThrust.value, thrustShaderVal * flicker, delta * 9);
    }

    exhaustPlumes.forEach((p, idx) => {
      const imp = thrusterImpacts[idx];
      const maxRayLen = imp.force > 0.05 ? Math.max(0.24, (imp.rayDist - 0.38) / 3.8) : 99;
      const clampedZ = Math.min(plumeScaleTarget * flicker, maxRayLen);
      const flare = imp.onSolidDeck && imp.force > 0.05 ? 1 + THREE.MathUtils.clamp((2.0 - imp.rayDist) * 0.26, 0, 0.35) : 1;
      const curZ = THREE.MathUtils.lerp(p.scale.z, clampedZ, delta * 9);
      p.scale.set(
        THREE.MathUtils.lerp(p.scale.x, radialScale * flare, delta * 8),
        THREE.MathUtils.lerp(p.scale.y, radialScale * flare, delta * 8),
        curZ
      );
      thrusterLights[idx].intensity = (state.overdrive ? 3.2 : state.stealth ? 0.5 : 1.45 + speedNorm * 0.9 + smoothBoost * 1.35) * flicker;
    });

    exhaustCores.forEach((c, idx) => {
      const imp = thrusterImpacts[idx];
      const maxCoreLen = imp.force > 0.05 ? Math.max(0.28, (imp.rayDist - 0.36) / 2.2) : 99;
      const clampedCoreZ = Math.min(plumeScaleTarget * 1.06 * flicker, maxCoreLen);
      c.scale.set(
        THREE.MathUtils.lerp(c.scale.x, radialScale, delta * 8),
        THREE.MathUtils.lerp(c.scale.y, radialScale, delta * 8),
        THREE.MathUtils.lerp(c.scale.z, clampedCoreZ, delta * 9)
      );
    });

    blinkingLights.forEach(({ mat, offset }) => {
      const pulse = Math.pow(Math.max(0, Math.sin(t * 4.5 + offset)), 6);
      mat.emissiveIntensity = state.stealth ? 0.3 : 1.2 + pulse * 6.5;
    });

    if (turnSide !== prevTurnSide) {
      if (turnSide && readyFrames >= 2) {
        soundEngine?.playTurnBurst(turnSide, turnSide === 'left' ? engineLWorld : engineRWorld);
      }
      prevTurnSide = turnSide;
    }

    const ePos = emberGeo.attributes.position.array as Float32Array;
    const speedFactor = 0.65 + speedNorm * 1.15;
    const emberBoost = (state.overdrive ? 2.5 : state.stealth ? 0.35 : 1.0 + smoothBoost * 1.35) * speedFactor;
    const sinRx = Math.sin(thrusterTilt);
    const cosRx = Math.cos(thrusterTilt);
    for (let i = 0; i < emberCount; i++) {
      const idx = i % 2;
      const ry = thrusterYaw[idx];
      const cosRy = Math.cos(ry);
      const step = emberVel[i] * emberBoost * delta;
      ePos[i * 3] += -Math.sin(ry) * step;
      ePos[i * 3 + 1] += sinRx * cosRy * step;
      ePos[i * 3 + 2] += -cosRx * cosRy * step;
      const sideX = idx === 0 ? 1.18 : -1.18;
      const travel = Math.hypot(ePos[i * 3] - sideX, ePos[i * 3 + 1] - 0.02, ePos[i * 3 + 2] + 4.65);
      if (travel > 8.5 * emberBoost || ePos[i * 3 + 1] < -3.2) resetEmber(i);
    }
    emberGeo.attributes.position.needsUpdate = true;

    shipVfx.update({
      time: t,
      delta,
      x: craft.x,
      z: craft.z,
      yaw: craft.yaw,
      speed: craft.speed,
      accel,
      turnRate: smoothedTurn,
      heightAboveWater: shipRoot.position.y - WATER_LEVEL,
      heightAboveSurface: shipRoot.position.y - shipSurf.surfaceY,
      groundY: shipSurf.surfaceY,
      onSolidDeck: shipSurf.onSolidDeck,
      deckSurface: shipSurf.deck,
      boost: input.boost && input.forward > 0.05,
      overdrive: state.overdrive,
      stealth: state.stealth,
      thrusterL: leftThrusterImpact,
      thrusterR: rightThrusterImpact,
    });

    // Settle chase/orbit camera before rendering mirrored planar reflection
    if (state.targetCamPos && state.targetLookAt) {
      camera.position.lerp(state.targetCamPos, delta * 3.8);
      controls.target.lerp(state.targetLookAt, delta * 3.8);
      if (camera.position.distanceTo(state.targetCamPos) < 0.08) {
        state.targetCamPos = null;
        state.targetLookAt = null;
      }
    }
    if (!isMobile) {
      controls.update();
    } else {
      camera.lookAt(controls.target);
    }

    let closestStationWater: ReturnType<OceanStation['getWaterLightData']> = null;
    let closestStationDistSq = Infinity;
    let closestMonolithWater: ReturnType<NonNullable<OceanStation['getMonolithWaterData']>> = null;
    let closestMonolithDistSq = Infinity;
    stationAudioList.length = 0;

    for (const st of oceanStations) {
      st.update({
        time: t,
        delta,
        shipX: craft.x,
        shipY: shipRoot.position.y,
        shipZ: craft.z,
        cameraPos: camera.position,
        isSelected: activeZoneId === st.id,
      });

      const tel = st.getAudioTelemetry();
      stationAudioList.push({
        id: tel.id,
        profile: tel.profile,
        pos: tel.humPos,
        approachFactor: tel.approachFactor,
        isDocked: tel.isDocked,
        waveImpact: tel.waveImpact,
      });

      const hCue = st.consumeHangarAudioCue?.();
      if (hCue && readyFrames >= 2) {
        if (hCue.cue === 'unlock') soundEngine?.playHangarUnlock(hCue.pos);
        else if (hCue.cue === 'slideOpen') soundEngine?.playHangarDoorSlide(true, hCue.pos);
        else if (hCue.cue === 'slideClose') soundEngine?.playHangarDoorSlide(false, hCue.pos);
        else if (hCue.cue === 'stop') soundEngine?.playHangarDoorStop(hCue.pos);
      }

      const hc = st.getHangarControl?.();
      if (hc) {
        if (hc.inCorridorEntry && !cinematicEntryActive && !state.paused) {
          cinematicEntryActive = true;
          cinematicBlackoutDispatched = false;
          cinematicZoneId = st.id;
          soundEngine?.playCinemaEnter({
            x: st.dockArea.centerX,
            y: WATER_LEVEL + 4.5,
            z: st.dockArea.centerZ,
          });
          onCinemaSequenceStart?.(st.id);
        }
        if (cinematicEntryActive && cinematicZoneId === st.id) {
          // Gently settle ship into center hangar berth & sweep camera outside doorway to watch doors slide shut
          const settleLerp = 1 - Math.exp(-delta * 2.8);
          craft.x = THREE.MathUtils.lerp(craft.x, hc.berthPos.x, settleLerp);
          craft.z = THREE.MathUtils.lerp(craft.z, hc.berthPos.z, settleLerp);
          const dYaw = Math.atan2(
            Math.sin(hc.berthYaw - craft.yaw),
            Math.cos(hc.berthYaw - craft.yaw)
          );
          craft.yaw += dYaw * Math.min(1, delta * 3.5);

          tmpCinemaCamPos.set(hc.thresholdCamPos.x, hc.thresholdCamPos.y, hc.thresholdCamPos.z);
          tmpCinemaLook.set(hc.thresholdLookAt.x, hc.thresholdLookAt.y, hc.thresholdLookAt.z);
          camera.position.lerp(tmpCinemaCamPos, Math.min(1, delta * 3.0));
          controls.target.lerp(tmpCinemaLook, Math.min(1, delta * 3.4));
          if (!isMobile) {
            controls.update();
          } else {
            camera.lookAt(controls.target);
          }

          if (hc.readyForBlackout && !cinematicBlackoutDispatched) {
            cinematicBlackoutDispatched = true;
            onCinemaBlackoutStart?.();
          }
        }
      }

      const wd = st.getWaterLightData();
      if (wd) {
        const dx = wd.centerX - camera.position.x;
        const dz = wd.centerZ - camera.position.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < closestStationDistSq) {
          closestStationDistSq = dSq;
          closestStationWater = wd;
        }
      }

      const md = st.getMonolithWaterData?.() ?? null;
      if (md) {
        const dx = md.centerX - camera.position.x;
        const dz = md.centerZ - camera.position.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < closestMonolithDistSq) {
          closestMonolithDistSq = dSq;
          closestMonolithWater = md;
        }
      }
    }

    if (!isMobile) {
      renderShipReflection();
    }

    if (closestStationWater) {
      tmpStationCenter.set(closestStationWater.centerX, closestStationWater.centerZ);
      tmpStationDockCenter.set(closestStationWater.dockX, closestStationWater.dockZ);
    }
    if (closestMonolithWater) {
      tmpMonolithCenter.set(closestMonolithWater.centerX, closestMonolithWater.centerZ);
    }

    oceanEnv.update({
      time: t,
      delta,
      x: craft.x,
      z: craft.z,
      heightAboveWater: shipRoot.position.y - WATER_LEVEL,
      yaw: craft.yaw,
      speed: craft.speed,
      accel,
      turnRate: smoothedTurn,
      boost: smoothBoost,
      thrusterLeftX: leftThrusterImpact.x,
      thrusterLeftZ: leftThrusterImpact.z,
      thrusterLeftForce: leftThrusterImpact.waterForce,
      thrusterRightX: rightThrusterImpact.x,
      thrusterRightZ: rightThrusterImpact.z,
      thrusterRightForce: rightThrusterImpact.waterForce,
      engineLWorld,
      engineRWorld,
      engineGlow: thrustShaderVal,
      shipReflMap: shipReflRT.texture,
      shipReflMatrix,
      usePlanarRefl: isMobile ? 0 : 1,
      stationActive: closestStationWater ? 1 : 0,
      stationCenter: closestStationWater ? tmpStationCenter : undefined,
      stationDockCenter: closestStationWater ? tmpStationDockCenter : undefined,
      stationReflRadius: closestStationWater?.reflRadius,
      stationShadeRadius: closestStationWater?.shadeRadius,
      stationDockShadeRadius: closestStationWater?.dockShadeRadius,
      stationLightA: closestStationWater?.lightA,
      stationColorA: closestStationWater?.colorA,
      stationLightB: closestStationWater?.lightB,
      stationColorB: closestStationWater?.colorB,
      stationAccent: closestStationWater?.accentStrength,
      stationPylons: closestStationWater?.pylons,
      monolithActive: closestMonolithWater ? 1 : 0,
      monolithCenter: closestMonolithWater ? tmpMonolithCenter : undefined,
      monolithBaseRadius: closestMonolithWater?.baseRadius,
      monolithSlitPos: closestMonolithWater?.slitLightPos,
      monolithSlitColor: closestMonolithWater?.slitColor,
      monolithSlitStrength: closestMonolithWater?.slitStrength,
    });

    if (soundEngine) {
      camera.getWorldDirection(tmpCamFwd);
      tmpCamUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      tmpCamVel.copy(camera.position).sub(tmpPrevCamPos).divideScalar(Math.max(delta, 0.001));
      if (tmpCamVel.lengthSq() > 1600) tmpCamVel.set(0, 0, 0);
      tmpPrevCamPos.copy(camera.position);

      tmpShipFwd.set(Math.sin(craft.yaw), 0, Math.cos(craft.yaw));
      audioThrusterL.x = engineLWorld.x;
      audioThrusterL.y = engineLWorld.y;
      audioThrusterL.z = engineLWorld.z;
      audioThrusterR.x = engineRWorld.x;
      audioThrusterR.y = engineRWorld.y;
      audioThrusterR.z = engineRWorld.z;
      audioWaterL.x = leftThrusterImpact.x;
      audioWaterL.z = leftThrusterImpact.z;
      audioWaterR.x = rightThrusterImpact.x;
      audioWaterR.z = rightThrusterImpact.z;
      audioShipPos.x = shipRoot.position.x;
      audioShipPos.y = shipRoot.position.y;
      audioShipPos.z = shipRoot.position.z;
      audioShipFwd.x = tmpShipFwd.x;
      audioShipFwd.y = tmpShipFwd.y;
      audioShipFwd.z = tmpShipFwd.z;
      audioShipVel.x = tmpShipFwd.x * craft.speed;
      audioShipVel.y = 0;
      audioShipVel.z = tmpShipFwd.z * craft.speed;
      audioLisPos.x = camera.position.x;
      audioLisPos.y = camera.position.y;
      audioLisPos.z = camera.position.z;
      audioLisFwd.x = tmpCamFwd.x;
      audioLisFwd.y = tmpCamFwd.y;
      audioLisFwd.z = tmpCamFwd.z;
      audioLisUp.x = tmpCamUp.x;
      audioLisUp.y = tmpCamUp.y;
      audioLisUp.z = tmpCamUp.z;
      audioLisVel.x = tmpCamVel.x;
      audioLisVel.y = tmpCamVel.y;
      audioLisVel.z = tmpCamVel.z;

      soundEngine.update(
        {
          speed: craft.speed,
          accel,
          turnRate: smoothedTurn,
          boost: input.boost && isAccelerating,
          heightAboveWater: shipRoot.position.y - WATER_LEVEL,
          thrusterForce: Math.max(leftThrusterImpact.force, rightThrusterImpact.force),
          thrusterLeftForce: leftThrusterImpact.force,
          thrusterRightForce: rightThrusterImpact.force,
          thrusterLeftPos: audioThrusterL,
          thrusterRightPos: audioThrusterR,
          waterLeftPos: audioWaterL,
          waterRightPos: audioWaterR,
          shipPos: audioShipPos,
          shipForward: audioShipFwd,
          shipVelocity: audioShipVel,
          listenerPos: audioLisPos,
          listenerForward: audioLisFwd,
          listenerUp: audioLisUp,
          listenerVelocity: audioLisVel,
          isHovering,
          turningInPlace,
          stations: stationAudioList,
        },
        delta
      );
    }

    // Check docking stations (with hysteresis & hangar corridor guard) & spin diamond zone beacons
    let nearestZoneId: string | null = null;
    for (const st of oceanStations) {
      const hc = st.getHangarControl?.();
      if (hc && !hc.inDockPromptRange) continue;
      const dDock = Math.hypot(craft.x - st.dockArea.centerX, craft.z - st.dockArea.centerZ);
      const lockRadius =
        activeZoneId === st.zone.id
          ? (st.dockArea.exitRadius ?? st.dockArea.radius + 1.0)
          : st.dockArea.radius;
      if (dDock < lockRadius) {
        nearestZoneId = st.zone.id;
      }
    }
    for (const b of beaconMeshes) {
      b.crystal.rotation.y = t * 0.9;
      b.ring.rotation.z = t * 0.35;
      const d = Math.hypot(craft.x - b.zone.position[0], craft.z - b.zone.position[2]);
      if (d < 8.5) nearestZoneId = b.zone.id;
    }
    if (nearestZoneId !== activeZoneId) {
      activeZoneId = nearestZoneId;
      onActiveZoneChange(nearestZoneId);
      if (nearestZoneId && readyFrames >= 2) {
        const matchedStation = oceanStations.find((st) => st.zone.id === nearestZoneId);
        if (matchedStation) {
          const tel = matchedStation.getAudioTelemetry();
          const enterPos = {
            x: matchedStation.dockArea.centerX,
            y: WATER_LEVEL + 2.2,
            z: matchedStation.dockArea.centerZ,
          };
          if (tel.profile === 'monolith') {
            soundEngine?.playMonolithEnter(enterPos);
          } else if (tel.profile === 'cinema') {
            soundEngine?.playCinemaEnter(enterPos);
          } else {
            soundEngine?.playStationConnect(enterPos);
          }
        } else {
          const matched = zones.find((z) => z.id === nearestZoneId);
          if (matched) {
            soundEngine?.playZoneEnter({
              x: matched.position[0],
              y: WATER_LEVEL + 2.4,
              z: matched.position[2],
            });
          } else {
            soundEngine?.playZoneEnter();
          }
        }
      }
    }

    if (bloomPass.enabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
    if (readyFrames < 2) {
      readyFrames += 1;
      if (readyFrames === 2) onReady?.();
    }
  };
  animate();

  const onResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const fov = getCameraFov(w, h);
    baseCameraFov = fov;
    const pr = computeRenderPixelRatio(w, h, currentQuality);
    camera.fov = fov;
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    reflCamera.fov = fov;
    reflCamera.aspect = w / Math.max(h, 1);
    reflCamera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    bloomPass.resolution.set(Math.floor(w * 0.5), Math.floor(h * 0.5));
  };
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);

  return {
    setOverdrive: (v) => { state.overdrive = v; },
    setStealth: (v) => { state.stealth = v; },
    setWireframe: (v) => {
      state.wireframe = v;
      wireframeGroup.visible = v;
    },
    setAutoOrbit: (v) => {
      state.autoOrbit = v;
      controls.autoRotate = v;
    },
    setPaused: (paused) => { state.paused = paused; },
    setQuality: (q) => {
      currentQuality = q;
      const p = QUALITY_PRESETS[q];
      oceanEnv.applyQuality(q, renderer);
      oceanStations.forEach((st) => st.setQuality(q));
      const nextReflSize = getReflSize(q);
      shipReflRT.setSize(nextReflSize, nextReflSize);
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const pr = computeRenderPixelRatio(w, h, q);
      renderer.setPixelRatio(pr);
      composer.setPixelRatio(pr);
      bloomPass.enabled = p.bloom;
      bloomPass.resolution.set(Math.floor(w * p.bloomScale), Math.floor(h * p.bloomScale));
    },
    setCameraPreset: (presetKey) => {
      const p = cameraPresets[presetKey];
      const cx = craftRef.current.x;
      const cz = craftRef.current.z;
      state.targetCamPos = p.pos.clone().add(new THREE.Vector3(cx, 0, cz));
      state.targetLookAt = p.target.clone().add(new THREE.Vector3(cx, 0, cz));
    },
    teleportToZone: (zone) => {
      const matchedStation = oceanStations.find((st) => st.zone.id === zone.id);
      if (matchedStation) {
        const { centerX, centerZ, spawnYaw } = matchedStation.dockArea;
        craftRef.current.x = centerX;
        craftRef.current.z = centerZ;
        craftRef.current.yaw = spawnYaw;
        velocity = 0;
        const backX = -Math.sin(spawnYaw);
        const backZ = -Math.cos(spawnYaw);
        state.targetCamPos = new THREE.Vector3(centerX + backX * 14.5, 4.4, centerZ + backZ * 14.5);
        state.targetLookAt = new THREE.Vector3(
          centerX - backX * 2.8,
          0.65,
          centerZ - backZ * 2.8
        );
        return;
      }
      const [zx, , zz] = zone.position;
      const offsetZ = 6.2;
      craftRef.current.x = zx;
      craftRef.current.z = zz + offsetZ;
      craftRef.current.yaw = Math.PI;
      velocity = 0;
      state.targetCamPos = new THREE.Vector3(zx + 9.5, 4.2, zz + offsetZ + 10.5);
      state.targetLookAt = new THREE.Vector3(zx, 0.2, zz + offsetZ * 0.4);
    },
    exitCinemaEntry: () => {
      const targetId = cinematicZoneId || 'project-mushirom';
      const st = oceanStations.find((s) => s.id === targetId || /mushirom/i.test(s.zone.title));
      if (st) {
        st.getHangarControl?.()?.releaseForReturn();
        const { centerX, centerZ, spawnYaw } = st.dockArea;
        craftRef.current.x = centerX;
        craftRef.current.z = centerZ;
        craftRef.current.yaw = spawnYaw;
        craftRef.current.speed = 0;
        velocity = 0;
        const backX = -Math.sin(spawnYaw);
        const backZ = -Math.cos(spawnYaw);
        camera.position.set(centerX + backX * CHASE_DISTANCE, 4.3, centerZ + backZ * CHASE_DISTANCE);
        controls.target.set(centerX - backX * LOOK_AHEAD, TARGET_Y, centerZ - backZ * LOOK_AHEAD);
        if (!isMobile) {
          controls.update();
        } else {
          camera.lookAt(controls.target);
        }
      }
      cinematicEntryActive = false;
      cinematicBlackoutDispatched = false;
      cinematicZoneId = null;
      state.targetCamPos = null;
      state.targetLookAt = null;
    },
    dispose: () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      document.removeEventListener('mousemove', onLockedMouseMove);
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock();
      }
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      shipVfx.dispose();
      oceanStations.forEach((st) => st.dispose());
      beaconRingGeo.dispose();
      beaconBeamGeo.dispose();
      beaconCrystalGeo.dispose();
      beaconHitboxGeo.dispose();
      beaconHitboxMat.dispose();
      beaconMaterials.forEach((m) => m.dispose());
      emberGeo.dispose();
      (emberSystem.material as THREE.Material).dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
      Object.values(materials).forEach((m) => m.dispose());
      shipReflRT.dispose();
      composer.dispose();
      oceanEnv.dispose();
      plasmaMaterials.forEach((m) => m.dispose());
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
