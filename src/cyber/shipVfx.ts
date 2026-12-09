import * as THREE from 'three';
import { WATER_LEVEL } from './environment';
import type { HoverSurfaceData } from './stations/types';

export interface ThrusterImpactData {
  x: number;
  y: number;
  z: number;
  force: number;
  waterForce: number;
  dirX: number;
  dirZ: number;
  rayDist: number;
  onSolidDeck: boolean;
}

export interface ShipVfxOptions {
  scene: THREE.Scene;
  shipRoot: THREE.Group;
  shipBody: THREE.Group;
  thrusterGroups: THREE.Group[];
  isMobile: boolean;
}

export interface ShipVfxUpdateInput {
  time: number;
  delta: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  accel: number;
  turnRate: number;
  heightAboveWater: number;
  heightAboveSurface: number;
  groundY: number;
  onSolidDeck: boolean;
  deckSurface: HoverSurfaceData | null;
  boost: boolean;
  overdrive: boolean;
  stealth: boolean;
  thrusterL: ThrusterImpactData;
  thrusterR: ThrusterImpactData;
}

export interface ShipVfxController {
  update: (input: ShipVfxUpdateInput) => void;
  setReflectionVisibility: (visible: boolean) => void;
  setAccentColor: (hex: string) => void;
  dispose: () => void;
}

/**
 * Evaluates smooth signed coverage [0..1] of a world XZ point inside a station deck surface.
 * Matches exact regular polygon orientation (e.g. octagonal helideck apothem) with a 0.22m rim transition.
 */
export function getPolygonDeckCoverage(wx: number, wz: number, deck: HoverSurfaceData): number {
  const dx = wx - deck.centerX;
  const dz = wz - deck.centerZ;
  const r = Math.hypot(dx, dz);
  if (r > deck.radius + 0.35) return 0;

  let edgeDist = r;
  let maxRadius = deck.radius;
  if (deck.sides >= 3) {
    const sector = (Math.PI * 2) / deck.sides;
    const halfSector = sector * 0.5;
    const rawAng = Math.atan2(dz, dx) - deck.yaw;
    const modAng = ((((rawAng + halfSector) % sector) + sector) % sector) - halfSector;
    edgeDist = r * Math.cos(modAng);
    maxRadius = deck.radius * Math.cos(halfSector);
  }

  return THREE.MathUtils.clamp((maxRadius + 0.14 - edgeDist) / 0.24, 0, 1);
}

function createSoftMistSprite(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(220, 232, 246, 0.48)');
  g.addColorStop(0.38, 'rgba(176, 198, 224, 0.24)');
  g.addColorStop(0.72, 'rgba(120, 146, 178, 0.08)');
  g.addColorStop(1, 'rgba(70, 94, 128, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Dual-jet radial surface air-force & wall-jet impingement shader.
 * Evaluates true outward advection from left & right thruster footprints, center fountain
 * collision stagnation ridge, directional yaw-vector wash, and octagonal deck containment.
 */
function createSurfaceWashShader(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uSolidDeck: { value: 0 },
      uSurfaceY: { value: WATER_LEVEL },
      uDeckCenter: { value: new THREE.Vector2() },
      uDeckParams: { value: new THREE.Vector3(4.82, 0, 8) }, // radius, yaw, sides
      uJetL: { value: new THREE.Vector4() }, // x, z, force, dirMag
      uJetR: { value: new THREE.Vector4() },
      uDirL: { value: new THREE.Vector2() },
      uDirR: { value: new THREE.Vector2() },
      uClearance: { value: 1.5 },
      uAccentColor: { value: new THREE.Color(0xff2244) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSolidDeck;
      uniform vec2 uDeckCenter;
      uniform vec3 uDeckParams;
      uniform vec4 uJetL;
      uniform vec4 uJetR;
      uniform vec2 uDirL;
      uniform vec2 uDirR;
      uniform float uClearance;
      uniform vec3 uAccentColor;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.17);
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

      float fbm(vec2 p) {
        float s = 0.0;
        float a = 0.55;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          s += a * vnoise(p);
          p = rot * p * 2.07;
          a *= 0.5;
        }
        return s;
      }

      float deckMask(vec2 p) {
        if (uSolidDeck < 0.05) return 1.0;
        vec2 d = p - uDeckCenter;
        float r = length(d);
        float sides = uDeckParams.z;
        float apothem = uDeckParams.x;
        float edgeDist = r;
        if (sides >= 3.0) {
          float sector = 6.2831853 / sides;
          float halfSec = sector * 0.5;
          float ang = atan(d.y, d.x) - uDeckParams.y;
          float modA = mod(ang + halfSec, sector) - halfSec;
          edgeDist = r * cos(modA);
          apothem = uDeckParams.x * cos(halfSec);
        }
        return 1.0 - smoothstep(apothem - 0.16, apothem + 0.35, edgeDist);
      }

      void main() {
        if (uIntensity < 0.01) discard;
        vec2 p = vWorldPos.xz;
        float onPadMask = deckMask(p);
        if (onPadMask < 0.01) discard;

        vec2 relL = p - uJetL.xy;
        vec2 relR = p - uJetR.xy;
        float rL = length(relL) + 0.001;
        float rR = length(relR) + 0.001;
        vec2 outL = relL / rL;
        vec2 outR = relR / rR;

        float tight = mix(1.28, 0.92, clamp((uClearance - 0.85) / 1.4, 0.0, 1.0));
        float wL = exp(-rL * 0.72 * tight) * uJetL.z;
        float wR = exp(-rR * 0.72 * tight) * uJetR.z;
        float totalW = wL + wR;
        if (totalW < 0.004) discard;

        // Combined fluid wall-jet flow vector (radial from nozzles + horizontal jet vectoring)
        vec2 jetVec = (outL + uDirL * 0.65) * wL + (outR + uDirR * 0.65) * wR;
        float jetMag = length(jetVec) + 0.001;
        vec2 flowDir = jetVec / jetMag;

        // Twin-jet center stagnation collision ridge between left & right nozzles
        float opp = max(0.0, -dot(outL, outR));
        float stagCollision = opp * exp(-abs(rL - rR) * 1.9) * min(wL, wR) * 2.4;

        // Seamless dual-phase radial flow advection along flowDir
        float advSpeed = 2.8 + totalW * 2.1;
        float phA = fract(uTime * advSpeed * 0.42);
        float phB = fract(phA + 0.5);
        float blendA = 1.0 - abs(phA * 2.0 - 1.0);
        float blendB = 1.0 - abs(phB * 2.0 - 1.0);

        vec2 stretchUvA = p * 1.85 - flowDir * phA * 3.1;
        vec2 stretchUvB = p * 1.85 - flowDir * phB * 3.1 + vec2(4.3, 2.1);

        // Directional shear grain aligned along flowDir
        vec2 ortho = vec2(-flowDir.y, flowDir.x);
        vec2 shearCoord = vec2(dot(p, flowDir) * 0.95, dot(p, ortho) * 3.4);
        float sA = fbm(shearCoord - vec2(phA * 3.8, 0.0));
        float sB = fbm(shearCoord - vec2(phB * 3.8, 3.7));
        float shearWisps = smoothstep(0.36, 0.84, sA * blendA + sB * blendB);

        float turb = fbm(stretchUvA) * blendA + fbm(stretchUvB) * blendB;

        // Radial pressure wave expanding from impingement footprints
        float minR = min(rL, rR);
        float waveA = 0.5 + 0.5 * sin(minR * 5.2 - uTime * 11.5 + turb * 2.4);
        float boundaryWave = pow(waveA, 2.2) * exp(-minR * 0.36) * smoothstep(0.18, 0.72, minR);

        // Crisp nozzle core impingement glow right below exhaust + thermal bounce
        float coreL = exp(-rL * rL * 2.3) * uJetL.z;
        float coreR = exp(-rR * rR * 2.3) * uJetR.z;
        float coreImp = clamp(coreL + coreR, 0.0, 1.35);

        // Air-shear dust & mist opacity (strongest on solid helideck, restrained over ocean)
        float surfaceBoost = mix(0.28, 1.0, uSolidDeck);
        float spreadZone = clamp(totalW * 1.35, 0.0, 1.0) * smoothstep(0.08, 0.42, minR);
        float airDensity = (shearWisps * 0.65 + boundaryWave * 0.32 + stagCollision * 0.55) * spreadZone;
        float alpha = (airDensity * 0.36 + coreImp * 0.24) * uIntensity * surfaceBoost * onPadMask;
        alpha = clamp(alpha, 0.0, 0.62);
        if (alpha < 0.005) discard;

        // Physically grounded colors: warm engine-scatter strictly under nozzle -> cool turbulent air/dust shear outward
        vec3 dustAirCol = mix(vec3(0.56, 0.65, 0.78), vec3(0.76, 0.84, 0.94), clamp(shearWisps + stagCollision * 0.5, 0.0, 1.0));
        vec3 coreScatterCol = mix(uAccentColor, mix(uAccentColor, vec3(1.0), 0.55), turb);
        vec3 col = mix(dustAirCol, coreScatterCol, clamp(coreImp * 0.85, 0.0, 0.92));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Conformal over-wing strake / fuselage boundary-layer atmospheric vapor condensation shader.
 * Renders natural pale moisture mist during high-speed cruise and Shift boost without hard neon strips.
 */
function createConformalVaporShader(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 37.2);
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

      float fbm(vec2 p) {
        float s = 0.0;
        float a = 0.55;
        for (int i = 0; i < 3; i++) {
          s += a * vnoise(p);
          p = p * 2.1 + vec2(1.7, -2.3);
          a *= 0.5;
        }
        return s;
      }

      void main() {
        if (uIntensity < 0.01) discard;
        float chordFade = smoothstep(0.0, 0.24, vUv.x) * pow(max(0.0, 1.0 - vUv.x), 1.85);
        float spanFade = smoothstep(0.0, 0.26, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float softVol = smoothstep(0.06, 0.58, ndotv);

        float cloud1 = fbm(vec2(vUv.x * 4.5 - uTime * 9.5, vUv.y * 8.0));
        float cloud2 = vnoise(vec2(vUv.x * 11.0 - uTime * 16.0, vUv.y * 19.0));
        float mist = smoothstep(0.38, 0.85, cloud1 * 0.7 + cloud2 * 0.3);

        float alpha = chordFade * spanFade * softVol * mist * uIntensity * 0.22;
        if (alpha < 0.005) discard;

        vec3 mistCol = mix(vec3(0.74, 0.82, 0.93), vec3(0.92, 0.96, 1.0), mist);
        gl_FragColor = vec4(mistCol, alpha);
      }
    `,
  });
}

/**
 * Transient transonic Prandtl-Glauert compression vapor collar active briefly on boost acceleration surge.
 */
function createShockCollarShader(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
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
        if (uPulse < 0.01) discard;
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float softCone = smoothstep(0.08, 0.55, ndotv);
        float lenBell = smoothstep(0.0, 0.18, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 2.1);

        float ang = vUv.x * 6.2831853;
        vec2 cylUv = vec2(cos(ang) * 2.4 + sin(ang) * 1.1, vUv.y * 5.0 - uTime * 11.0);
        float wisp = smoothstep(0.32, 0.85, vnoise(cylUv * 2.2) * 0.65 + vnoise(cylUv * 4.8) * 0.35);

        float alpha = softCone * lenBell * wisp * uPulse * 0.24;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vec3(0.86, 0.91, 0.98), alpha);
      }
    `,
  });
}

/**
 * Refined near-clear heat turbulence sheath strictly tight behind engine nozzles.
 */
function createHeatHazeShader(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uBoost: { value: 0 },
      uAccentColor: { value: new THREE.Color(0xff4455) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uBoost;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;
      void main() {
        vUv = uv;
        vec3 p = position;
        float shimmer = sin(uv.y * 19.0 - uTime * 28.0 + position.x * 6.0) * 0.038 * uv.y * uBoost;
        p.x += shimmer;
        p.y += cos(uv.y * 15.0 - uTime * 23.0) * 0.032 * uv.y * uBoost;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBoost;
      uniform vec3 uAccentColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;

      void main() {
        if (uBoost < 0.02) discard;
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float coreOnly = pow(ndotv, 2.8);
        float lenFade = smoothstep(0.0, 0.1, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 2.35);
        float shockBand = 0.6 + 0.4 * pow(0.5 + 0.5 * cos(vUv.y * 22.0 - uTime * 28.0), 3.0);
        float alpha = coreOnly * lenFade * shockBand * uBoost * 0.095;
        vec3 col = mix(mix(uAccentColor, vec3(1.0), 0.45), mix(uAccentColor, vec3(0.78), 0.35), vUv.y);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createConformalWingMistStrip(points: [number, number, number][]): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const half = points.length / 2;

  for (let i = 0; i < half; i++) {
    const lead = points[i * 2];
    const trail = points[i * 2 + 1];
    const vCoord = i / Math.max(1, half - 1);
    positions.push(lead[0], lead[1], lead[2], trail[0], trail[1], trail[2]);
    uvs.push(0, vCoord, 1, vCoord);
    if (i < half - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createShipVfxController(options: ShipVfxOptions): ShipVfxController {
  const { scene, shipBody, thrusterGroups, isMobile } = options;

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTex: THREE.Texture[] = [];

  const shipFxGroup = new THREE.Group();
  shipFxGroup.name = 'kraken-aerodynamic-vfx';
  shipBody.add(shipFxGroup);

  const worldFxGroup = new THREE.Group();
  worldFxGroup.name = 'kraken-surface-downwash-vfx';
  scene.add(worldFxGroup);

  // =========================================================================
  // 1. CONFORMAL OVER-WING / STRAKE CONDENSATION VAPOR (HIGH SPEED & BOOST)
  // =========================================================================
  const vaporMat = createConformalVaporShader();
  disposableMats.push(vaporMat);

  [-1, 1].forEach((side) => {
    // Curves softly across the upper intake shoulder -> swept inner wing camber
    const wingVaporGeo = createConformalWingMistStrip([
      [side * 1.92, 0.22, 1.15],
      [side * 2.02, 0.34, -2.55],
      [side * 3.15, 0.25, 0.05],
      [side * 3.25, 0.3, -3.15],
      [side * 4.45, 0.19, -1.1],
      [side * 4.55, 0.21, -3.45],
      [side * 5.65, 0.11, -2.15],
      [side * 5.75, 0.12, -3.65],
    ]);
    disposableGeos.push(wingVaporGeo);
    shipFxGroup.add(new THREE.Mesh(wingVaporGeo, vaporMat));
  });

  // =========================================================================
  // 2. TRANSIENT TRANSONIC COMPRESSION VAPOR COLLAR (ON BOOST ENGAGE SURGE)
  // =========================================================================
  const shockMat = createShockCollarShader();
  disposableMats.push(shockMat);
  const shockGeo = new THREE.CylinderGeometry(1.18, 4.15, 2.75, 32, 8, true);
  shockGeo.rotateX(Math.PI / 2);
  shockGeo.translate(0, 0.18, -1.45);
  disposableGeos.push(shockGeo);
  const shockCollar = new THREE.Mesh(shockGeo, shockMat);
  shipFxGroup.add(shockCollar);

  // =========================================================================
  // 3. HELICAL WINGTIP CONDENSATION VORTICES (TETHERED AT x = ±6.60)
  // =========================================================================
  const VORTEX_SEGS = 16;
  const vortexMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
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
        if (uOpacity < 0.01) discard;
        float core = pow(sin(vUv.x * 3.14159265), 1.4);
        float tail = pow(max(0.0, 1.0 - vUv.y), 1.85) * smoothstep(0.0, 0.08, vUv.y);
        float breakup = smoothstep(0.22 + vUv.y * 0.35, 0.85, vnoise(vec2(vUv.x * 3.0, vUv.y * 9.0 - uTime * 15.0)));
        float alpha = core * tail * (0.55 + 0.45 * breakup) * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vec3(0.84, 0.90, 0.97), alpha);
      }
    `,
  });
  disposableMats.push(vortexMat);

  const wingtipRibbons: { geo: THREE.BufferGeometry; side: -1 | 1 }[] = [];
  ([-1, 1] as const).forEach((side) => {
    const posArr = new Float32Array(VORTEX_SEGS * 2 * 3);
    const uvArr = new Float32Array(VORTEX_SEGS * 2 * 2);
    const idxArr: number[] = [];
    for (let i = 0; i < VORTEX_SEGS; i++) {
      const v = i / (VORTEX_SEGS - 1);
      uvArr[i * 4 + 0] = 0;
      uvArr[i * 4 + 1] = v;
      uvArr[i * 4 + 2] = 1;
      uvArr[i * 4 + 3] = v;
      if (i < VORTEX_SEGS - 1) {
        const a = i * 2;
        idxArr.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setIndex(idxArr);
    disposableGeos.push(geo);
    const mesh = new THREE.Mesh(geo, vortexMat);
    mesh.frustumCulled = false;
    shipFxGroup.add(mesh);
    wingtipRibbons.push({ geo, side });
  });

  // =========================================================================
  // 4. COMPACT ENGINE AFT THERMAL REFRACTION CORE (NO PINK/PURPLE CONES)
  // =========================================================================
  const hazeMat = createHeatHazeShader();
  disposableMats.push(hazeMat);
  const hazeGeo = new THREE.CylinderGeometry(0.14, 0.48, 3.6, 14, 8, true);
  hazeGeo.rotateX(-Math.PI / 2);
  hazeGeo.translate(0, 0, -2.25);
  disposableGeos.push(hazeGeo);

  const hazeMeshes: THREE.Mesh[] = [];
  thrusterGroups.forEach((tg) => {
    const hm = new THREE.Mesh(hazeGeo, hazeMat);
    hm.position.z = -0.46;
    tg.add(hm);
    hazeMeshes.push(hm);
  });

  // =========================================================================
  // 5. WORLD-SPACE DRIFTING AIR-PARCEL WISPS (REPLACES FAKE LINE SEGMENTS)
  // =========================================================================
  const parcelCount = isMobile ? 16 : 26;
  const parcelPlaneGeo = new THREE.PlaneGeometry(0.16, 1.35);
  parcelPlaneGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(parcelPlaneGeo);

  const parcelMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        if (uOpacity < 0.01) discard;
        float across = sin(vUv.x * 3.14159265);
        float along = sin(vUv.y * 3.14159265);
        float shape = pow(max(0.0, across * along), 1.6);
        float alpha = shape * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vec3(0.84, 0.90, 0.97), alpha);
      }
    `,
  });
  disposableMats.push(parcelMat);

  const parcelInstanced = new THREE.InstancedMesh(parcelPlaneGeo, parcelMat, parcelCount);
  parcelInstanced.frustumCulled = false;
  worldFxGroup.add(parcelInstanced);

  const parcelDummy = new THREE.Object3D();
  const parcels = Array.from({ length: parcelCount }, () => ({
    x: 0,
    y: 0.3,
    z: 0,
    vx: 0,
    vz: 0,
    yaw: 0,
    lenScale: 1,
    life: Math.random(),
  }));

  // =========================================================================
  // 6. WORLD-SPACE SURFACE DUAL-JET WALL WASH & RADIAL DECK/WATER SPRAY MIST
  // =========================================================================
  const surfaceWashMat = createSurfaceWashShader();
  disposableMats.push(surfaceWashMat);
  const surfaceWashGeo = new THREE.PlaneGeometry(18, 18);
  surfaceWashGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(surfaceWashGeo);

  const surfaceWashMesh = new THREE.Mesh(surfaceWashGeo, surfaceWashMat);
  surfaceWashMesh.frustumCulled = false;
  worldFxGroup.add(surfaceWashMesh);

  const mistTex = createSoftMistSprite();
  disposableTex.push(mistTex);
  const mistCount = isMobile ? 28 : 44;
  const mistPositions = new Float32Array(mistCount * 3);
  const mistData = Array.from({ length: mistCount }, (_, i) => ({
    srcIdx: i % 2,
    wx: 0,
    wy: WATER_LEVEL,
    wz: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: Math.random(),
    maxAge: 0.42 + Math.random() * 0.32,
  }));

  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
  disposableGeos.push(mistGeo);

  const mistMat = new THREE.PointsMaterial({
    color: 0xc8daf0,
    map: mistTex,
    size: 1.18,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    sizeAttenuation: true,
  });
  disposableMats.push(mistMat);

  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.frustumCulled = false;
  worldFxGroup.add(mistPoints);

  let smoothBoost = 0;
  let smoothSpeedNorm = 0;
  let shockPulse = 0;
  let prevBoostActive = false;

  const respawnMistParticle = (
    p: (typeof mistData)[number],
    imp: ThrusterImpactData,
    otherImp: ThrusterImpactData
  ) => {
    p.age = 0;
    p.maxAge = 0.36 + Math.random() * 0.28;
    const ang = Math.random() * Math.PI * 2;
    const jitterR = 0.1 + Math.random() * 0.32;
    p.wx = imp.x + Math.cos(ang) * jitterR;
    p.wz = imp.z + Math.sin(ang) * jitterR;
    p.wy = imp.y + 0.04 + Math.random() * 0.08;

    let outX = Math.cos(ang) + imp.dirX * 1.15;
    let outZ = Math.sin(ang) + imp.dirZ * 1.15;
    // Detect twin-jet interior collision zone -> deflect into upwash stagnation fountain
    const toOtherX = otherImp.x - imp.x;
    const toOtherZ = otherImp.z - imp.z;
    const otherDist = Math.hypot(toOtherX, toOtherZ) || 1;
    const towardOther = (outX * toOtherX + outZ * toOtherZ) / otherDist;
    let upVel = 0.16 + Math.random() * 0.22;
    if (towardOther > 0.55) {
      outX -= (toOtherX / otherDist) * 0.65;
      outZ -= (toOtherZ / otherDist) * 0.65;
      upVel += 0.55;
    }

    const norm = Math.hypot(outX, outZ) || 1;
    const radialSpeed = (4.6 + Math.random() * 3.4) * (0.65 + 0.55 * imp.force);
    p.vx = (outX / norm) * radialSpeed;
    p.vz = (outZ / norm) * radialSpeed;
    p.vy = upVel;
  };

  const respawnParcel = (p: (typeof parcels)[number], x: number, z: number, yaw: number, speed: number) => {
    p.life = Math.random() * 0.25;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const sideOff = (Math.random() < 0.5 ? -1 : 1) * (1.4 + Math.random() * 6.2);
    const fwdOff = 6.5 + Math.random() * 8.0;
    p.x = x + fwdX * fwdOff + rightX * sideOff;
    p.z = z + fwdZ * fwdOff + rightZ * sideOff;
    p.y = -0.35 + Math.random() * 1.45;
    p.vx = -fwdX * (3.2 + speed * 0.25);
    p.vz = -fwdZ * (3.2 + speed * 0.25);
    p.yaw = yaw;
    p.lenScale = 0.75 + Math.random() * 0.75;
  };

  return {
    setReflectionVisibility: (visible: boolean) => {
      shipFxGroup.visible = visible;
      worldFxGroup.visible = visible;
    },
    setAccentColor: (hex: string) => {
      surfaceWashMat.uniforms.uAccentColor.value.set(hex);
      hazeMat.uniforms.uAccentColor.value.set(hex);
    },
    update: (input: ShipVfxUpdateInput) => {
      const {
        time,
        delta,
        x,
        z,
        yaw,
        speed,
        accel,
        turnRate,
        heightAboveSurface,
        groundY,
        onSolidDeck,
        deckSurface,
        boost,
        overdrive,
        stealth,
        thrusterL,
        thrusterR,
      } = input;
      const dt = Math.min(0.05, Math.max(0.001, delta));

      const boostingNow = (boost && speed > 1.8) || overdrive;
      if (boostingNow && !prevBoostActive) {
        shockPulse = Math.max(shockPulse, 0.95);
      }
      prevBoostActive = boostingNow;
      if (accel > 8.5 && boost) {
        shockPulse = Math.max(shockPulse, THREE.MathUtils.clamp((accel - 8.0) / 14.0, 0, 1));
      }
      shockPulse *= Math.exp(-dt * 4.2);

      const targetBoost = boostingNow ? 1 : 0;
      const boostAlpha = targetBoost > smoothBoost ? 1 - Math.exp(-dt * 6.2) : 1 - Math.exp(-dt * 3.0);
      smoothBoost += (targetBoost - smoothBoost) * boostAlpha;

      const rawSpeedNorm = THREE.MathUtils.clamp(speed / 16.0, 0, 1.6);
      smoothSpeedNorm += (rawSpeedNorm - smoothSpeedNorm) * (1 - Math.exp(-dt * 5.0));

      const stealthDamp = stealth ? 0.35 : 1.0;

      // 1. Conformal over-wing & strake vapor condensation
      const vaporStrength =
        (THREE.MathUtils.clamp((smoothSpeedNorm - 0.55) * 0.35, 0, 0.25) + smoothBoost * 0.85) * stealthDamp;
      vaporMat.uniforms.uTime.value = time;
      vaporMat.uniforms.uIntensity.value = vaporStrength;

      // 2. Transient transonic boost-onset compression collar
      shockMat.uniforms.uTime.value = time;
      shockMat.uniforms.uPulse.value = shockPulse * stealthDamp;
      shockCollar.visible = shockPulse > 0.02;

      // 3. Helical wingtip vortices tethered tightly to wingtips (x = ±6.60)
      const turnLoad = Math.abs(turnRate) * THREE.MathUtils.clamp(smoothSpeedNorm * 0.7, 0, 1);
      const vortexOpacity =
        (smoothBoost * 0.14 + THREE.MathUtils.clamp((smoothSpeedNorm - 0.65) * 0.06, 0, 0.07) + turnLoad * 0.08) *
        stealthDamp;
      vortexMat.uniforms.uTime.value = time;
      vortexMat.uniforms.uOpacity.value = vortexOpacity;

      if (vortexOpacity > 0.006) {
        const trailLen = 3.4 + smoothSpeedNorm * 3.6 + smoothBoost * 4.6;
        wingtipRibbons.forEach(({ geo, side }) => {
          const arr = geo.attributes.position.array as Float32Array;
          for (let i = 0; i < VORTEX_SEGS; i++) {
            const frac = i / (VORTEX_SEGS - 1);
            const curZ = -3.72 - frac * trailLen;
            const curveX = side * 6.6 + turnRate * frac * frac * 1.55 - side * frac * 0.12;
            const curveY = 0.04 - frac * 0.18 + Math.sin(time * 8.0 - frac * 5.5 + side) * 0.025 * frac;
            const twist = frac * 7.2 * side + time * 13.0;
            const radius = (0.032 + frac * 0.078) * (0.65 + smoothBoost * 0.45);
            const offX = Math.cos(twist) * radius;
            const offY = Math.sin(twist) * radius;

            arr[i * 6 + 0] = curveX - offX;
            arr[i * 6 + 1] = curveY - offY;
            arr[i * 6 + 2] = curZ;

            arr[i * 6 + 3] = curveX + offX;
            arr[i * 6 + 4] = curveY + offY;
            arr[i * 6 + 5] = curZ;
          }
          geo.attributes.position.needsUpdate = true;
        });
      }

      // 4. Compact aft engine heat shimmer
      hazeMat.uniforms.uTime.value = time;
      hazeMat.uniforms.uBoost.value = (smoothBoost * 0.92 + smoothSpeedNorm * 0.18) * stealthDamp;
      const hazeLen = 0.68 + smoothSpeedNorm * 0.32 + smoothBoost * 0.56;
      hazeMeshes.forEach((hm) => {
        hm.scale.set(0.85 + smoothBoost * 0.2, 0.85 + smoothBoost * 0.2, hazeLen);
      });

      // 5. World-space drifting air-parcel shear wisps (genuine curved turns)
      const parcelAlpha =
        (smoothBoost * 0.15 + THREE.MathUtils.clamp((smoothSpeedNorm - 0.65) * 0.05, 0, 0.05)) * stealthDamp;
      parcelMat.uniforms.uOpacity.value = parcelAlpha;
      parcelInstanced.visible = parcelAlpha > 0.008;
      if (parcelInstanced.visible) {
        const stretchZ = 0.8 + smoothSpeedNorm * 0.7 + smoothBoost * 1.1;
        for (let i = 0; i < parcelCount; i++) {
          const p = parcels[i];
          p.life += dt * (2.0 + smoothBoost * 1.6);
          p.x += p.vx * dt;
          p.z += p.vz * dt;
          const relDist = Math.hypot(p.x - x, p.z - z);
          if (p.life > 1.0 || relDist > 16.5) {
            respawnParcel(p, x, z, yaw, speed);
          }
          parcelDummy.position.set(p.x, p.y, p.z);
          parcelDummy.rotation.set(0, p.yaw, 0);
          parcelDummy.scale.set(0.85 + smoothBoost * 0.25, 1, p.lenScale * stretchZ);
          parcelDummy.updateMatrix();
          parcelInstanced.setMatrixAt(i, parcelDummy.matrix);
        }
        parcelInstanced.instanceMatrix.needsUpdate = true;
      }

      // 6. Dual-Jet Wall-Jet Surface Shader & Radial Outward Spray/Dust Mist
      const surfaceProx = Math.exp(-Math.max(0, heightAboveSurface - 0.85) * 0.68);
      const maxJetForce = Math.max(thrusterL.force, thrusterR.force);
      const washIntensity =
        surfaceProx * THREE.MathUtils.clamp(maxJetForce * (0.75 + smoothBoost * 0.35), 0, 1.35) * stealthDamp;

      surfaceWashMesh.visible = washIntensity > 0.025;
      if (surfaceWashMesh.visible) {
        surfaceWashMesh.position.set(
          (thrusterL.x + thrusterR.x) * 0.5,
          groundY + (onSolidDeck ? 0.018 : 0.028),
          (thrusterL.z + thrusterR.z) * 0.5
        );
        surfaceWashMat.uniforms.uTime.value = time;
        surfaceWashMat.uniforms.uIntensity.value = washIntensity;
        surfaceWashMat.uniforms.uSolidDeck.value = onSolidDeck ? 1.0 : 0.0;
        surfaceWashMat.uniforms.uClearance.value = heightAboveSurface;
        surfaceWashMat.uniforms.uJetL.value.set(thrusterL.x, thrusterL.z, thrusterL.force, thrusterL.rayDist);
        surfaceWashMat.uniforms.uJetR.value.set(thrusterR.x, thrusterR.z, thrusterR.force, thrusterR.rayDist);
        surfaceWashMat.uniforms.uDirL.value.set(thrusterL.dirX, thrusterL.dirZ);
        surfaceWashMat.uniforms.uDirR.value.set(thrusterR.dirX, thrusterR.dirZ);

        if (deckSurface && onSolidDeck) {
          surfaceWashMat.uniforms.uDeckCenter.value.set(deckSurface.centerX, deckSurface.centerZ);
          surfaceWashMat.uniforms.uDeckParams.value.set(deckSurface.radius, deckSurface.yaw, deckSurface.sides);
        }
      }

      mistMat.opacity = THREE.MathUtils.clamp(washIntensity * (onSolidDeck ? 0.25 : 0.16), 0, 0.27);
      mistPoints.visible = mistMat.opacity > 0.01;
      if (mistPoints.visible) {
        const mArr = mistGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < mistCount; i++) {
          const m = mistData[i];
          const primary = m.srcIdx === 0 ? thrusterL : thrusterR;
          const secondary = m.srcIdx === 0 ? thrusterR : thrusterL;
          m.age += dt;
          if (m.age >= m.maxAge || Math.hypot(m.wx - primary.x, m.wz - primary.z) > 6.5) {
            respawnMistParticle(m, primary, secondary);
          } else {
            const drag = Math.exp(-dt * 2.1);
            m.vx *= drag;
            m.vz *= drag;
            m.wx += m.vx * dt;
            m.wz += m.vz * dt;
            if (deckSurface && onSolidDeck) {
              const padCov = getPolygonDeckCoverage(m.wx, m.wz, deckSurface);
              if (padCov > 0.35) {
                // Hug the solid helideck wall-jet boundary and curl mildly near rim
                m.wy = Math.max(deckSurface.surfaceY + 0.04, m.wy + m.vy * dt * 0.45);
              } else {
                // Cascade off the cantilevered deck edge toward ocean surface
                m.wy = THREE.MathUtils.lerp(m.wy, WATER_LEVEL + 0.22, dt * 4.5);
              }
            } else {
              m.wy += m.vy * dt * 0.6;
            }
          }
          mArr[i * 3 + 0] = m.wx;
          mArr[i * 3 + 1] = m.wy;
          mArr[i * 3 + 2] = m.wz;
        }
        mistGeo.attributes.position.needsUpdate = true;
      }
    },
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
