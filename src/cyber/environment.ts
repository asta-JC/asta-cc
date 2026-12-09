import * as THREE from 'three';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export const QUALITY_PRESETS: Record<
  GraphicsQuality,
  {
    maxPixelRatio: number;
    shadows: boolean;
    shadowSize: number;
    waterSegments: number;
    bloom: boolean;
    bloomScale: number;
  }
> = {
  low: {
    maxPixelRatio: 1.0,
    shadows: false,
    shadowSize: 512,
    waterSegments: 64,
    bloom: false,
    bloomScale: 0.35,
  },
  medium: {
    maxPixelRatio: 1.25,
    shadows: true,
    shadowSize: 1024,
    waterSegments: 104,
    bloom: true,
    bloomScale: 0.4,
  },
  high: {
    maxPixelRatio: 1.5,
    shadows: true,
    shadowSize: 2048,
    waterSegments: 144,
    bloom: true,
    bloomScale: 0.5,
  },
  ultra: {
    maxPixelRatio: 2.0,
    shadows: true,
    shadowSize: 2048,
    waterSegments: 192,
    bloom: true,
    bloomScale: 0.65,
  },
};

export const WATER_LEVEL = -2.35;

export interface ShipWaterInput {
  time: number;
  delta: number;
  x: number;
  z: number;
  heightAboveWater: number;
  yaw: number;
  speed: number;
  accel: number;
  turnRate: number;
  boost?: number;
  thrusterLeftX: number;
  thrusterLeftZ: number;
  thrusterLeftForce: number;
  thrusterRightX: number;
  thrusterRightZ: number;
  thrusterRightForce: number;
  engineLWorld: THREE.Vector3;
  engineRWorld: THREE.Vector3;
  engineGlow: number;
  engineColor?: THREE.Color;
  shipReflMap?: THREE.Texture | null;
  shipReflMatrix?: THREE.Matrix4;
  usePlanarRefl?: number;
  stationActive?: number;
  stationCenter?: THREE.Vector2;
  stationDockCenter?: THREE.Vector2;
  stationReflRadius?: number;
  stationShadeRadius?: number;
  stationDockShadeRadius?: number;
  stationLightA?: THREE.Vector3;
  stationColorA?: THREE.Color;
  stationLightB?: THREE.Vector3;
  stationColorB?: THREE.Color;
  stationAccent?: number;
  stationPylons?: { x: number; z: number; radius: number }[];
  monolithActive?: number;
  monolithCenter?: THREE.Vector2;
  monolithBaseRadius?: number;
  monolithSlitPos?: THREE.Vector3;
  monolithSlitColor?: THREE.Color;
  monolithSlitStrength?: number;
}

export interface OceanEnvironment {
  skyMesh: THREE.Mesh;
  starMesh: THREE.Points;
  waterMesh: THREE.Mesh;
  moonLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  ambientLight: THREE.AmbientLight;
  update: (ship: ShipWaterInput) => void;
  applyQuality: (quality: GraphicsQuality, renderer: THREE.WebGLRenderer) => void;
  dispose: () => void;
}

/**
 * Generates a 360-degree physically balanced night-sky IBL environment map
 * so metallic hull and ocean-facing ship surfaces stay coherently lit from every angle.
 */
export function createNightSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(24, 32, 20);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 nadir = vec3(0.055, 0.075, 0.15);
        vec3 horizon = vec3(0.32, 0.27, 0.54);
        vec3 midSky = vec3(0.18, 0.30, 0.68);
        vec3 zenith = vec3(0.09, 0.16, 0.38);

        vec3 col = y < 0.0
          ? mix(horizon, nadir, smoothstep(0.0, -0.55, y))
          : mix(horizon, midSky, smoothstep(0.0, 0.34, y));
        col = mix(col, zenith, smoothstep(0.30, 0.90, y));

        // 360-degree balanced starlight lobes so rear, flank, and nose metals catch clean specular
        vec3 keyLobe = normalize(vec3(-0.34, 0.58, 0.74));
        vec3 rearFill = normalize(vec3(0.34, 0.54, -0.77));
        vec3 portLobe = normalize(vec3(0.86, 0.42, 0.26));
        vec3 stbdLobe = normalize(vec3(-0.86, 0.42, -0.26));
        col += vec3(0.72, 0.80, 1.05) * pow(max(dot(vDir, keyLobe), 0.0), 4.0) * 0.72;
        col += vec3(0.45, 0.58, 0.96) * pow(max(dot(vDir, rearFill), 0.0), 3.0) * 0.58;
        col += vec3(0.42, 0.50, 0.88) * (pow(max(dot(vDir, portLobe), 0.0), 3.0) + pow(max(dot(vDir, stbdLobe), 0.0), 3.0)) * 0.38;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(domeMesh);

  const envTex = pmrem.fromScene(envScene, 0.04).texture;
  domeGeo.dispose();
  domeMat.dispose();
  pmrem.dispose();
  return envTex;
}

export function createOceanEnvironment(
  scene: THREE.Scene,
  quality: GraphicsQuality
): OceanEnvironment {
  const preset = QUALITY_PRESETS[quality];

  // 1. ASTROPHOTOGRAPHY GALAXY SKY DOME & CLUSTERED STARFIELD
  // Orthonormal galactic basis: bright core low-right ahead (+Z, -X), diagonal Milky Way arcing up-left (+X, +Y)
  const galCoreDir = new THREE.Vector3(-0.32, 0.16, 0.934).normalize();
  const galBandUpper = new THREE.Vector3(0.48, 0.62, 0.62).normalize();
  const galPoleDir = new THREE.Vector3().crossVectors(galCoreDir, galBandUpper).normalize();
  const galSweepDir = new THREE.Vector3().crossVectors(galPoleDir, galCoreDir).normalize();
  // High celestial light angle (~46 deg elevation) for consistent top/side/rear illumination across the sea
  const galLightDir = new THREE.Vector3(-0.34, 0.72, 0.60).normalize();

  const skyGeo = new THREE.SphereGeometry(780, 64, 40);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uGalCore: { value: galCoreDir },
      uGalPole: { value: galPoleDir },
      uGalSweep: { value: galSweepDir },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uGalCore;
      uniform vec3 uGalPole;
      uniform vec3 uGalSweep;
      varying vec3 vWorldDir;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      float vnoise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        vec3 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(
            mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), u.x),
            mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), u.x),
            u.y
          ),
          mix(
            mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), u.x),
            mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), u.x),
            u.y
          ),
          u.z
        );
      }

      float galFbm(vec3 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 5; i++) {
          v += a * vnoise3(p);
          p = p * 2.07 + vec3(1.9, 7.3, 4.1);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = max(dir.y, 0.0);

        // Balanced 360-degree deep midnight-cobalt sky gradient (never collapses to pitch black behind camera)
        vec3 zenithCol = vec3(0.008, 0.015, 0.042);
        vec3 midSkyCol = vec3(0.018, 0.038, 0.092);
        vec3 horizonBase = vec3(0.034, 0.052, 0.118);
        vec3 col = mix(horizonBase, midSkyCol, smoothstep(0.0, 0.26, h));
        col = mix(col, zenithCol, smoothstep(0.18, 0.78, h));

        // Continuous spherical galactic basis
        float gX = dot(dir, uGalCore);
        float gY = dot(dir, uGalPole);
        float gZ = dot(dir, uGalSweep);
        vec3 galP = vec3(gX * 1.15 + gZ * 0.42, gY * 2.15, gZ * 0.74 - gX * 0.42);

        // Domain-warped galactic cloud filaments & dust structures
        vec3 qWarp = vec3(
          galFbm(galP * 2.0 + vec3(0.0, 1.4, 2.7)),
          galFbm(galP * 2.0 + vec3(4.3, 0.5, 1.9)),
          galFbm(galP * 2.0 + vec3(2.4, 3.1, 0.8))
        );
        float cloudCoarse = galFbm(galP * 2.5 + (qWarp - 0.5) * 1.4);
        float cloudFine = galFbm(galP * 6.5 + qWarp * 1.75);
        float wisps = smoothstep(0.24, 0.80, cloudCoarse * 0.62 + cloudFine * 0.38);

        // Organic curve along galactic centerline extending subtly around the full celestial sphere
        float lat = gY + (cloudCoarse - 0.5) * 0.13;
        float coreFocus = pow(smoothstep(-0.32, 0.96, gX), 1.6);
        float bandArm = smoothstep(-0.22, 0.78, gZ) * 0.50 + coreFocus * 0.94;
        float wholePlane = 0.36 + 0.64 * clamp(bandArm, 0.0, 1.15);

        float outerBand = exp(-lat * lat * 4.6) * wholePlane;
        float midBand = exp(-lat * lat * 15.0) * wholePlane;
        float innerSpine = exp(-lat * lat * 38.0) * (0.28 + 0.95 * coreFocus);

        // Unresolved faint star-dust grain embedded inside luminous clusters
        float starDust = smoothstep(0.42, 0.88, vnoise3(galP * 26.0)) * 0.48 + 0.52;

        // Great Rift dark interstellar dust lanes carving high-contrast detail down the spine
        float riftCenter = lat - 0.015 + (cloudFine - 0.5) * 0.09;
        float riftBand = exp(-riftCenter * riftCenter * 210.0);
        float riftDensity = smoothstep(0.35, 0.72, galFbm(galP * 4.9 + vec3(7.1, 2.3, 4.4)));
        float dustLane = riftBand * riftDensity * smoothstep(-0.25, 0.88, gX + gZ * 0.5);
        float dustAtten = 1.0 - clamp(dustLane * 0.76, 0.0, 0.78);

        // Astrophotography palette: royal cobalt -> sapphire -> lavender-violet -> pale white core
        vec3 cobaltCloud = vec3(0.055, 0.18, 0.54) * outerBand * (0.40 + 0.82 * cloudCoarse);
        vec3 royalBlue = vec3(0.14, 0.38, 0.88) * midBand * wisps * (0.42 + 0.58 * clamp(gZ + 0.35, 0.0, 1.0));
        vec3 violetMix = mix(vec3(0.28, 0.28, 0.84), vec3(0.64, 0.42, 0.94), smoothstep(0.08, 0.88, coreFocus));
        vec3 violetNebula = violetMix * midBand * (0.34 + 0.76 * wisps) * (0.34 + 0.88 * coreFocus);

        float coreCluster = innerSpine * smoothstep(0.30, 0.82, cloudCoarse * 0.54 + cloudFine * 0.46);
        vec3 coreCol = vec3(0.94, 0.87, 1.0) * coreCluster * (0.55 + 0.45 * starDust) * 0.88;
        float coreBloom = pow(max(gX, 0.0), 7.5) * smoothstep(0.0, 0.36, h * 0.5 + 0.14);
        vec3 coreBloomCol = vec3(0.76, 0.54, 0.96) * coreBloom * 0.40;

        vec3 milkyWay = (cobaltCloud + royalBlue * 0.72 + violetNebula * 0.72 + coreCol + coreBloomCol) * dustAtten;
        col += milkyWay * (0.58 + 0.42 * smoothstep(0.0, 0.24, h));

        // Soft 360-degree atmospheric horizon glow (deep twilight cobalt behind -> violet-rose under core)
        vec2 horizDir = normalize(vec2(dir.x, dir.z) + vec2(0.0001));
        vec2 coreHoriz = normalize(vec2(uGalCore.x, uGalCore.z));
        float horizAlign = 0.5 + 0.5 * dot(horizDir, coreHoriz);
        float horizHeight = exp(-h * 6.0);
        float horizCenter = pow(horizAlign, 2.0);
        vec3 horizBlue = vec3(0.085, 0.145, 0.34);
        vec3 horizViolet = vec3(0.34, 0.18, 0.50);
        vec3 horizRose = vec3(0.66, 0.28, 0.54);
        vec3 horizGlowCol = mix(horizBlue, horizViolet, smoothstep(0.15, 0.65, horizAlign));
        horizGlowCol = mix(horizGlowCol, horizRose, smoothstep(0.45, 0.94, horizCenter));
        float horizMist = exp(-h * 14.0) * 0.045;
        col += horizGlowCol * horizHeight * (0.38 + 0.56 * horizCenter) + vec3(0.18, 0.20, 0.42) * horizMist;

        // Smooth photographic highlight roll-off so brightest galactic knots remain creamy
        col = col / (1.0 + col * 0.22);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.renderOrder = 0;
  scene.add(skyMesh);

  // Dense, crisp astrophotography starfield with realistic white/blue-white hues & Milky Way clustering
  const MAX_STARS = 4000;
  const starPos = new Float32Array(MAX_STARS * 3);
  const starColor = new Float32Array(MAX_STARS * 3);
  const starSize = new Float32Array(MAX_STARS);
  const starAlpha = new Float32Array(MAX_STARS);
  const starPhase = new Float32Array(MAX_STARS);

  // Pre-seed ~18 star clusters along the galactic plane for authentic astrophotography density
  const clusterCenters: THREE.Vector3[] = [];
  for (let c = 0; c < 18; c++) {
    const lon = -0.35 + (c / 17) * 1.95 + (Math.random() - 0.5) * 0.14;
    const lat = (Math.random() - 0.5) * 0.26;
    const cl = new THREE.Vector3()
      .addScaledVector(galCoreDir, Math.cos(lon))
      .addScaledVector(galSweepDir, Math.sin(lon))
      .addScaledVector(galPoleDir, lat)
      .normalize();
    if (cl.y > 0.03) clusterCenters.push(cl);
  }

  const tmpStarDir = new THREE.Vector3();
  const gaussianRand = () => {
    const u1 = Math.max(1e-5, Math.random());
    const u2 = Math.random();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  };

  for (let i = 0; i < MAX_STARS; i++) {
    const roll = Math.random();
    if (roll < 0.44) {
      // Galactic band stars hugging the tilted Milky Way plane
      const lon = -0.6 + Math.random() * 2.55;
      const lat = gaussianRand() * 0.19;
      tmpStarDir
        .set(0, 0, 0)
        .addScaledVector(galCoreDir, Math.cos(lon) * Math.cos(lat))
        .addScaledVector(galSweepDir, Math.sin(lon) * Math.cos(lat))
        .addScaledVector(galPoleDir, Math.sin(lat))
        .normalize();
      if (tmpStarDir.y < 0.015) tmpStarDir.y = Math.abs(tmpStarDir.y) + 0.02;
    } else if (roll < 0.60 && clusterCenters.length > 0) {
      // Dense localized clusters embedded near bright nebula edges
      const center = clusterCenters[i % clusterCenters.length];
      tmpStarDir
        .copy(center)
        .addScaledVector(galSweepDir, gaussianRand() * 0.055)
        .addScaledVector(galPoleDir, gaussianRand() * 0.045)
        .addScaledVector(galCoreDir, gaussianRand() * 0.045)
        .normalize();
      if (tmpStarDir.y < 0.015) tmpStarDir.y = 0.02 + Math.random() * 0.08;
    } else {
      // Full-hemisphere background starfield
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.96 + 0.015);
      tmpStarDir.set(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
    }

    const r = 680;
    starPos[i * 3] = tmpStarDir.x * r;
    starPos[i * 3 + 1] = tmpStarDir.y * r;
    starPos[i * 3 + 2] = tmpStarDir.z * r;

    // Power-law star size & brightness (many fine dust pinpoints, few bright anchor stars)
    const mag = Math.pow(Math.random(), 3.2);
    starSize[i] = 0.85 + mag * 2.45;
    starAlpha[i] = 0.24 + mag * 0.72;
    starPhase[i] = Math.random() * Math.PI * 2;

    // Natural astronomical color classes: crisp white, sapphire blue-white, subtle pale violet/cream
    const huePick = Math.random();
    if (huePick < 0.52) {
      starColor[i * 3] = 0.94;
      starColor[i * 3 + 1] = 0.96;
      starColor[i * 3 + 2] = 1.0;
    } else if (huePick < 0.84) {
      starColor[i * 3] = 0.72;
      starColor[i * 3 + 1] = 0.84;
      starColor[i * 3 + 2] = 1.0;
    } else if (huePick < 0.95) {
      starColor[i * 3] = 0.88;
      starColor[i * 3 + 1] = 0.85;
      starColor[i * 3 + 2] = 1.0;
    } else {
      starColor[i * 3] = 1.0;
      starColor[i * 3 + 1] = 0.94;
      starColor[i * 3 + 2] = 0.88;
    }
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColor, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aAlpha', new THREE.BufferAttribute(starAlpha, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  starGeo.setDrawRange(0, quality === 'low' ? 2600 : MAX_STARS);

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, preset.maxPixelRatio) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vColor;

      void main() {
        vec3 dir = normalize(position);
        float horizAtten = smoothstep(0.005, 0.14, dir.y) * 0.72 + 0.28;
        float twinkle = 0.93 + 0.07 * sin(uTime * 1.45 + aPhase);
        vAlpha = aAlpha * horizAtten * twinkle;
        vColor = aColor;

        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 18.0);
        float halo = exp(-d * d * 4.5) * 0.26;
        float intensity = (core + halo) * vAlpha;
        if (intensity < 0.008) discard;
        gl_FragColor = vec4(vColor, intensity);
      }
    `,
  });
  const starMesh = new THREE.Points(starGeo, starMat);
  starMesh.renderOrder = 1;
  scene.add(starMesh);

  // Subtle indigo-violet night horizon haze (seamlessly blended with sky horizon in water shader)
  const fogColor = new THREE.Color(0x160f2b);
  scene.fog = new THREE.FogExp2(fogColor.getHex(), 0.0032);

  // 2. PHYSICALLY BALANCED GLOBAL NIGHT SKY & CELESTIAL LIGHTING
  const ambientLight = new THREE.AmbientLight(0x28345e, 0.52);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(0x6c7ed8, 0x1a1e3a, 1.25);
  scene.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0xc8d8ff, 1.55);
  moonLight.position.copy(galLightDir).multiplyScalar(80);
  moonLight.castShadow = preset.shadows;
  moonLight.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
  moonLight.shadow.camera.near = 10;
  moonLight.shadow.camera.far = 170;
  moonLight.shadow.camera.left = -50;
  moonLight.shadow.camera.right = 50;
  moonLight.shadow.camera.top = 50;
  moonLight.shadow.camera.bottom = -50;
  moonLight.shadow.bias = -0.0005;
  scene.add(moonLight);
  scene.add(moonLight.target);

  // 3. INFINITE HORIZON OCEAN SHADER (Non-uniform horizon skirt + world-locked swells & wakes)
  const WATER_SNAP_STEP = 2.5;
  function buildWaterGeo(segs: number) {
    const geo = new THREE.PlaneGeometry(2, 2, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const half = segs * 0.5;
    const innerSteps = Math.max(8, Math.round(half * 0.56));
    const innerFrac = innerSteps / half;
    const innerSpan = innerSteps * WATER_SNAP_STEP;
    const maxRadius = 660;
    const remap = (t: number) => {
      const sign = t < 0 ? -1 : 1;
      const a = Math.abs(t);
      if (a <= innerFrac + 1e-6) {
        return sign * (a / innerFrac) * innerSpan;
      }
      const u = (a - innerFrac) / (1 - innerFrac);
      return sign * (innerSpan + (maxRadius - innerSpan) * Math.pow(u, 2.35));
    };
    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, remap(pos.getX(i)));
      pos.setZ(i, remap(pos.getZ(i)));
    }
    pos.needsUpdate = true;
    geo.computeBoundingSphere();
    return geo;
  }

  const WAKE_COUNT = 24;
  const wakeTrail = Array.from({ length: WAKE_COUNT }, () => new THREE.Vector4(0, 0, 99, 0));
  let wakeTimer = 0;
  let wakeHead = 0;
  const STATION_PYLON_SLOTS = 6;
  const stationPylonVecs = Array.from({ length: STATION_PYLON_SLOTS }, () => new THREE.Vector3(0, 0, 0));

  const fallbackReflTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  fallbackReflTex.needsUpdate = true;

  const waterMat = new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uMoonDir: { value: galLightDir },
      uGalCore: { value: galCoreDir },
      uGalPole: { value: galPoleDir },
      uGalSweep: { value: galSweepDir },
      uShipPos: { value: new THREE.Vector2(0, 0) },
      uShipHeight: { value: 2.35 },
      uShipDir: { value: new THREE.Vector2(0, 1) },
      uShipSpeed: { value: 0 },
      uShipAccel: { value: 0 },
      uShipTurn: { value: 0 },
      uShipBoost: { value: 0 },
      uThrusterL: { value: new THREE.Vector3(0.65, -2.5, 0) },
      uThrusterR: { value: new THREE.Vector3(-0.65, -2.5, 0) },
      uEngineL: { value: new THREE.Vector3(0.65, 0, -2.5) },
      uEngineR: { value: new THREE.Vector3(-0.65, 0, -2.5) },
      uEngineGlow: { value: 1.0 },
      uEngineColor: { value: new THREE.Color(0xff1e38) },
      uShipReflMap: { value: fallbackReflTex },
      uReflMatrix: { value: new THREE.Matrix4() },
      uUsePlanarRefl: { value: 1.0 },
      uWaterLevel: { value: WATER_LEVEL },
      uWakeTrail: { value: wakeTrail },
      uStationActive: { value: 0.0 },
      uStationCenter: { value: new THREE.Vector2(25, 17) },
      uStationDockCenter: { value: new THREE.Vector2(18, 12) },
      uStationReflRadius: { value: 62.0 },
      uStationShadeRadius: { value: 7.2 },
      uStationDockShadeRadius: { value: 6.6 },
      uStationLightA: { value: new THREE.Vector3(18, 0, 12) },
      uStationColorA: { value: new THREE.Color(0x00e8ff) },
      uStationLightB: { value: new THREE.Vector3(25, 11, 17) },
      uStationColorB: { value: new THREE.Color(0xff2a85) },
      uStationAccent: { value: 0.85 },
      uStationPylons: { value: stationPylonVecs },
      uStationPylonCount: { value: 0.0 },
      uMonolithActive: { value: 0.0 },
      uMonolithCenter: { value: new THREE.Vector2(0, 46) },
      uMonolithRadius: { value: 4.95 },
      uMonolithSlitPos: { value: new THREE.Vector3(0, 9, 43) },
      uMonolithSlitColor: { value: new THREE.Color(0xffb852) },
      uMonolithSlitStrength: { value: 0.8 },
      uFogColor: { value: fogColor },
      uFogDensity: { value: 0.0052 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uShipPos;
      uniform float uShipHeight;
      uniform vec2 uShipDir;
      uniform float uShipSpeed;
      uniform float uShipBoost;
      uniform vec3 uThrusterL;
      uniform vec3 uThrusterR;
      uniform vec3 uEngineL;
      uniform vec3 uEngineR;
      uniform float uEngineGlow;
      uniform mat4 uReflMatrix;
      uniform float uWaterLevel;
      uniform vec4 uWakeTrail[24];
      uniform float uMonolithActive;
      uniform vec2 uMonolithCenter;
      uniform float uMonolithRadius;

      varying vec3 vWorldPos;
      varying vec4 vReflCoord;

      // Directional Gerstner-inspired ocean swells (non-orthogonal directions prevent any grid pattern)
      float addSwellHeight(vec2 p, vec2 dir, float freq, float speed, float amp, float t) {
        return sin(dot(p, dir) * freq + t * speed) * amp;
      }

      void main() {
        vec3 p = position;
        vec4 wpBase = modelMatrix * vec4(p, 1.0);
        vec2 wxz = wpBase.xz;

        float disp = 0.0;
        disp += addSwellHeight(wxz, vec2(0.87, 0.49), 0.12, 0.95, 0.16, uTime);
        disp += addSwellHeight(wxz, vec2(-0.58, 0.81), 0.21, 1.32, 0.10, uTime);
        disp += addSwellHeight(wxz, vec2(0.32, -0.95), 0.37, 1.85, 0.055, uTime);
        disp += addSwellHeight(wxz, vec2(-0.92, -0.39), 0.61, 2.35, 0.028, uTime);
        disp += addSwellHeight(wxz, vec2(0.71, -0.70), 0.95, 2.90, 0.014, uTime);

        // Height-based coupling (closer to water = stronger physical depression & tighter cushion)
        float hAtten = exp(-max(0.0, uShipHeight - 1.35) * 0.44);
        float tight = mix(1.22, 0.84, clamp((2.65 - uShipHeight) / 0.75, 0.0, 1.0));

        // Localized air-pressure depression & concentric ring under each downward thruster
        vec2 dL = wxz - uThrusterL.xy;
        float rL = length(dL);
        disp += (-0.12 * exp(-rL * rL * 0.48) + 0.055 * sin(rL * 3.4 - uTime * 7.5) * exp(-rL * 0.34)) * uThrusterL.z * hAtten;

        vec2 dR = wxz - uThrusterR.xy;
        float rR = length(dR);
        disp += (-0.12 * exp(-rR * rR * 0.48) + 0.055 * sin(rR * 3.4 - uTime * 7.5) * exp(-rR * 0.34)) * uThrusterR.z * hAtten;

        // Slightly oval downward air cushion directly below hovering fuselage + outward pressure spread
        vec2 toShip = wxz - uShipPos;
        float dShip = length(toShip);
        float speedNorm = clamp(uShipSpeed / 16.0, 0.0, 1.4);
        float idleMix = 1.0 - smoothstep(0.35, 3.2, uShipSpeed);
        vec2 shipRight = vec2(uShipDir.y, -uShipDir.x);
        float fwdDot = dot(toShip, uShipDir);
        float sideDot = dot(toShip, shipRight);
        float ovalR = length(vec2(sideDot * 0.78, fwdDot * 0.56)) * tight;
        float cushionEnergy = (0.45 + 0.55 * idleMix + uShipBoost * 0.48) * hAtten;
        disp += (-0.15 * exp(-ovalR * ovalR * 0.28) + 0.068 * sin(ovalR * 2.7 - uTime * 7.2) * exp(-ovalR * 0.24)) * cushionEnergy;

        // Moving bow pressure push & boost compression wave
        disp += exp(-dShip * 0.22) * smoothstep(-1.5, 3.0, fwdDot) * speedNorm * (0.075 + uShipBoost * 0.075) * hAtten;

        // Trailing curved wake trough from trail history
        for (int i = 0; i < 24; i++) {
          vec4 wk = uWakeTrail[i];
          if (wk.z < 2.65 && wk.w > 0.35) {
            float d = length(wxz - wk.xy);
            float ageFade = exp(-wk.z * 1.15) * smoothstep(2.6, 1.7, wk.z);
            float ringR = 0.55 + wk.z * (1.8 + wk.w * 0.08);
            float wave = sin((d - ringR) * 2.4) * exp(-pow((d - ringR) * 0.72, 2.0));
            disp += wave * 0.08 * ageFade * clamp(wk.w / 14.0, 0.0, 1.2) * hAtten;
          }
        }

        // Dynamic storm swells bending, impacting windward wall & drawing back around Mystery Monolith
        if (uMonolithActive > 0.5) {
          vec2 mDiff = wxz - uMonolithCenter;
          float dMono = length(mDiff);
          if (dMono < 44.0) {
            float stormZone = 1.0 - smoothstep(14.0, 42.0, dMono);
            float dr = max(0.0, dMono - uMonolithRadius);
            vec2 wDir = normalize(vec2(0.65, 0.76));
            float along = dot(mDiff, wDir);
            float windward = smoothstep(2.8, -3.6, along);
            float bend = exp(-dr * 0.24) * 1.15 * (1.0 - windward * 0.35);

            float roll = sin(along * 0.23 - uTime * 1.95 + bend);
            float crossChop = sin(dot(mDiff, vec2(0.76, -0.65)) * 0.36 - uTime * 2.4);
            float impactClock = sin(uTime * 1.45);
            float surgeClimb = pow(max(0.0, impactClock), 1.65) * (0.28 + 0.95 * windward) * exp(-dr * 0.32);
            float retreatDraw = pow(max(0.0, -impactClock), 1.35) * (0.16 + 0.54 * windward) * exp(-dr * 0.28);
            float reflectedPush = sin(dr * 0.72 - uTime * 2.55 + bend) * exp(-dr * 0.16) * (0.18 + 0.26 * windward);
            float swellWall = (pow(max(0.0, roll), 1.35) * 0.86 - max(0.0, -roll) * 0.34) + crossChop * 0.24;
            disp += (swellWall + surgeClimb - retreatDraw + reflectedPush) * stormZone;
          }
        }

        // Confine physical vertex displacement strictly within uniform 2.5m inner grid (zero outer skirt faceting)
        float distFromShip = length(toShip);
        float innerVertFade = 1.0 - smoothstep(20.0, 42.0, distFromShip);
        p.y += disp * innerVertFade;

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vReflCoord = uReflMatrix * vec4(wp.x, uWaterLevel, wp.z, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uMoonDir;
      uniform vec3 uGalCore;
      uniform vec3 uGalPole;
      uniform vec3 uGalSweep;
      uniform vec2 uShipPos;
      uniform float uShipHeight;
      uniform vec2 uShipDir;
      uniform float uShipSpeed;
      uniform float uShipAccel;
      uniform float uShipTurn;
      uniform float uShipBoost;
      uniform vec3 uThrusterL;
      uniform vec3 uThrusterR;
      uniform vec3 uEngineL;
      uniform vec3 uEngineR;
      uniform float uEngineGlow;
      uniform vec3 uEngineColor;
      uniform sampler2D uShipReflMap;
      uniform float uUsePlanarRefl;
      uniform vec4 uWakeTrail[24];
      uniform float uStationActive;
      uniform vec2 uStationCenter;
      uniform vec2 uStationDockCenter;
      uniform float uStationReflRadius;
      uniform float uStationShadeRadius;
      uniform float uStationDockShadeRadius;
      uniform vec3 uStationLightA;
      uniform vec3 uStationColorA;
      uniform vec3 uStationLightB;
      uniform vec3 uStationColorB;
      uniform float uStationAccent;
      uniform vec3 uStationPylons[6];
      uniform float uStationPylonCount;
      uniform float uMonolithActive;
      uniform vec2 uMonolithCenter;
      uniform float uMonolithRadius;
      uniform vec3 uMonolithSlitPos;
      uniform vec3 uMonolithSlitColor;
      uniform float uMonolithSlitStrength;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec4 vReflCoord;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 43.17);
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

      // Rotated multi-octave FBM to eliminate any grid or square pattern
      float oceanFbm(vec2 p) {
        const mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        float v = vnoise(p) * 0.56;
        p = rot * p * 2.09;
        v += vnoise(p) * 0.29;
        p = rot * p * 2.13;
        v += vnoise(p) * 0.15;
        return v;
      }

      // World-locked lacy aerated ocean foam pattern (never rotates with ship heading)
      float foamPattern(vec2 p, float nearFade, float t) {
        vec2 baseP = p * 1.55;
        // Gentle ambient ocean current warp locked to world space
        float w = oceanFbm(baseP * 0.85 - vec2(t * 0.14, t * 0.11));
        vec2 wp = baseP + vec2(w - 0.5) * 1.25;
        // Ridge web creates lacy foam filaments & bubble clusters
        float web1 = 1.0 - abs(oceanFbm(wp * 1.4 - vec2(t * 0.10, -t * 0.08)) - 0.5) * 2.0;
        float web2 = vnoise(p * 6.8 + vec2(t * 0.24, -t * 0.18));
        float detailWeb = mix(0.45, web2, nearFade);
        float patchMask = smoothstep(0.32, 0.78, oceanFbm(wp * 0.75));
        return clamp((pow(web1, 2.1) * 0.65 + detailWeb * 0.35) * patchMask, 0.0, 1.0);
      }

      // Per-pixel thruster jet ripple height & gradient (time-continuous, zero radial*t strobing)
      void addThrusterRipple(vec2 p, vec3 thr, float hAtten, float t, inout vec2 grad, inout float turb) {
        if (thr.z < 0.02) return;
        vec2 d = p - thr.xy;
        float r = length(d) + 0.0001;
        vec2 radial = d / r;

        // World-space ambient turbulence + integer-harmonic angular shimmer (seamless over 2*PI)
        float n = oceanFbm(p * 1.45 + vec2(t * 0.24, -t * 0.19)) - 0.5;
        float angMod = sin(atan(d.y, d.x) * 3.0 + t * 2.2) * 0.28;
        float env = exp(-r * 0.34) * thr.z * hAtten;
        float phase = r * 4.5 - t * 8.4 + n * 1.5 + angMod;
        float dWaveDr = (4.5 * cos(phase) - 0.34 * sin(phase)) * 0.04 * env;

        // Inner depression slope pushing water outward
        float dDepDr = (0.3 * r * exp(-r * r * 0.55)) * thr.z * hAtten;

        grad += radial * (dWaveDr + dDepDr);
        // Stronger ring-edge aeration where pushed water meets surrounding swells
        float collar = exp(-pow(r - 1.35, 2.0) * 0.75);
        turb += env * (0.4 + 0.6 * collar) * (0.55 + 0.75 * max(0.0, n + 0.2));
      }

      void addSwellGrad(vec2 p, vec2 dir, float freq, float speed, float amp, float t, float fade, inout vec2 grad) {
        if (fade < 0.002) return;
        float c = cos(dot(p, dir) * freq + t * speed);
        grad += dir * (freq * amp * c * fade);
      }

      // Evaluate Milky Way galaxy sky & 360-degree horizon reflection in vector R
      vec3 sampleGalaxySky(vec3 R) {
        vec3 dir = normalize(R);
        float h = max(dir.y, 0.0);
        vec3 zenithCol = vec3(0.008, 0.015, 0.042);
        vec3 midSkyCol = vec3(0.018, 0.038, 0.092);
        vec3 horizonBase = vec3(0.034, 0.052, 0.118);
        vec3 col = mix(horizonBase, midSkyCol, smoothstep(0.0, 0.26, h));
        col = mix(col, zenithCol, smoothstep(0.18, 0.78, h));

        float gX = dot(dir, uGalCore);
        float gY = dot(dir, uGalPole);
        float gZ = dot(dir, uGalSweep);
        float cloud = oceanFbm(vec2(gX * 2.8 + gZ * 1.4, gY * 5.2));
        float lat = gY + (cloud - 0.5) * 0.11;
        float coreFocus = pow(smoothstep(-0.32, 0.96, gX), 1.6);
        float bandArm = smoothstep(-0.22, 0.78, gZ) * 0.50 + coreFocus * 0.94;
        float wholePlane = 0.36 + 0.64 * clamp(bandArm, 0.0, 1.15);

        float outerBand = exp(-lat * lat * 4.6) * wholePlane;
        float midBand = exp(-lat * lat * 15.0) * wholePlane;
        float innerSpine = exp(-lat * lat * 36.0) * (0.28 + 0.95 * coreFocus);

        vec3 cobaltCloud = vec3(0.055, 0.18, 0.54) * outerBand * (0.45 + 0.75 * cloud);
        vec3 royalBlue = vec3(0.14, 0.38, 0.88) * midBand * (0.55 + 0.45 * cloud);
        vec3 violetMix = mix(vec3(0.28, 0.28, 0.84), vec3(0.64, 0.42, 0.94), smoothstep(0.08, 0.88, coreFocus));
        vec3 violetNebula = violetMix * midBand * (0.34 + 0.88 * coreFocus) * (0.55 + 0.55 * cloud);
        vec3 coreCol = vec3(0.92, 0.84, 1.0) * innerSpine * smoothstep(0.25, 0.80, cloud) * 0.75;
        col += (cobaltCloud + royalBlue * 0.65 + violetNebula * 0.65 + coreCol) * (0.58 + 0.42 * smoothstep(0.0, 0.24, h));

        vec2 horizDir = normalize(vec2(dir.x, dir.z) + vec2(0.0001));
        vec2 coreHoriz = normalize(vec2(uGalCore.x, uGalCore.z));
        float horizAlign = 0.5 + 0.5 * dot(horizDir, coreHoriz);
        float horizHeight = exp(-h * 6.0);
        float horizCenter = pow(horizAlign, 2.0);
        vec3 horizBlue = vec3(0.085, 0.145, 0.34);
        vec3 horizViolet = vec3(0.34, 0.18, 0.50);
        vec3 horizRose = vec3(0.66, 0.28, 0.54);
        vec3 horizGlowCol = mix(horizBlue, horizViolet, smoothstep(0.15, 0.65, horizAlign));
        horizGlowCol = mix(horizGlowCol, horizRose, smoothstep(0.45, 0.94, horizCenter));
        float horizMist = exp(-h * 14.0) * 0.045;
        col += horizGlowCol * horizHeight * (0.38 + 0.56 * horizCenter) + vec3(0.18, 0.20, 0.42) * horizMist;

        return col / (1.0 + col * 0.22);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        vec3 V = normalize(cameraPosition - vWorldPos);
        float distCam = length(cameraPosition - vWorldPos);

        // 1. Multi-scale ambient ocean micro-ripples (zero grid/tiling)
        vec2 uvA = p * 0.42 + vec2(uTime * 0.22, -uTime * 0.17);
        vec2 uvB = p * 1.15 + vec2(-uTime * 0.28, uTime * 0.24);
        float eps = 0.09;
        float h0 = oceanFbm(uvA) * 0.62 + oceanFbm(uvB) * 0.38;
        float hx = oceanFbm(uvA + vec2(eps, 0.0)) * 0.62 + oceanFbm(uvB + vec2(eps, 0.0)) * 0.38;
        float hz = oceanFbm(uvA + vec2(0.0, eps)) * 0.62 + oceanFbm(uvB + vec2(0.0, eps)) * 0.38;
        vec2 microGrad = vec2((hx - h0) / eps, (hz - h0) / eps) * 0.14;

        // Fade micro-ripples smoothly over distance to avoid shimmer/aliasing
        float nearFade = 1.0 - smoothstep(18.0, 95.0, distCam);
        vec2 totalGrad = microGrad * nearFade;

        // 2. Physical Ship-Water Coupling
        float hAtten = exp(-max(0.0, uShipHeight - 1.35) * 0.44);
        float tight = mix(1.22, 0.84, clamp((2.65 - uShipHeight) / 0.75, 0.0, 1.0));
        float speedNorm = clamp(uShipSpeed / 16.0, 0.0, 1.4);
        float movingMix = smoothstep(0.35, 3.2, uShipSpeed);
        float idleMix = 1.0 - movingMix;
        float localTurb = 0.0;

        // 2a. Idle/VTOL downward thruster impact ripples directly below left/right nozzles
        addThrusterRipple(p, uThrusterL, hAtten, uTime, totalGrad, localTurb);
        addThrusterRipple(p, uThrusterR, hAtten, uTime, totalGrad, localTurb);

        // Slightly oval compressed air-cushion depression + outward spreading ripples under ship
        vec2 toShip = p - uShipPos;
        float dShip = length(toShip) + 0.0001;
        vec2 shipRight = vec2(uShipDir.y, -uShipDir.x);
        if (dShip < 13.5 && hAtten > 0.01) {
          float alongS = dot(toShip, uShipDir);
          float acrossS = dot(toShip, shipRight);
          float hoverWarp = (oceanFbm(p * 1.15 - vec2(uTime * 0.35, -uTime * 0.28)) - 0.5) * 0.62;
          float ovalR = max(0.0, length(vec2(acrossS * 0.78, alongS * 0.56)) * tight + hoverWarp);
          vec2 ovalGradDir = normalize(shipRight * (acrossS * 0.62) + uShipDir * (alongS * 0.32) + vec2(0.0001));
          float hoverStrength = (0.42 + 0.58 * idleMix + uShipBoost * 0.48) * hAtten;
          float spreadPhase = ovalR * 3.6 - uTime * 7.2 + hoverWarp * 2.2;
          float cushionEnv = exp(-ovalR * 0.28) * hoverStrength;
          totalGrad += ovalGradDir * (cos(spreadPhase) * 0.145 * cushionEnv + (0.22 * ovalR * exp(-ovalR * ovalR * 0.42)) * hoverStrength);
          float cushionCollar = exp(-pow(ovalR - 1.55, 2.0) * 0.62);
          localTurb += cushionEnv * (0.38 + 0.62 * cushionCollar) * 0.85;
        }

        // 2b. Moving Kelvin V-wake + curved wake trail
        float wakeEnergy = 0.0;

        // Directional Kelvin V-wake attached to current bow/stern motion
        if (movingMix > 0.01) {
          float backDist = -dot(toShip, uShipDir);
          float sideDist = dot(toShip, shipRight);
          // Smooth, bounded lateral curve so turning never snaps the distant wake
          float curvedSide = sideDist - clamp(uShipTurn, -1.0, 1.0) * backDist * backDist * 0.012;
          if (backDist > -1.5 && backDist < 12.0) {
            float kelvinAngle = 0.34 + 0.06 * speedNorm;
            float targetOffset = max(0.2, backDist + 1.0) * kelvinAngle;
            float vDist = abs(abs(curvedSide) - targetOffset);
            float vEnv = exp(-vDist * 1.45) * smoothstep(-1.5, 1.2, backDist) * exp(-max(0.0, backDist) * 0.14);
            float vPhase = vDist * 5.2 - uTime * 5.5;
            float sideSmooth = smoothstep(-0.45, 0.45, curvedSide) * 2.0 - 1.0;
            vec2 vGradDir = normalize(shipRight * sideSmooth - uShipDir * kelvinAngle + vec2(0.0001));
            float boostFactor = 1.0 + clamp(uShipAccel * 0.04, 0.0, 0.45) + uShipBoost * 0.72;
            float crestSign = (smoothstep(-0.35, 0.35, abs(curvedSide) - targetOffset) * 2.0 - 1.0);
            totalGrad += vGradDir * (crestSign * cos(vPhase) * 0.16 * vEnv * speedNorm * boostFactor * hAtten);
            wakeEnergy += vEnv * speedNorm * boostFactor * hAtten;
          }
        }

        // Curved historical wake trail (fades smoothly to 0 before ring buffer wraps)
        for (int i = 0; i < 24; i++) {
          vec4 wk = uWakeTrail[i];
          if (wk.z < 2.65 && wk.w > 0.35) {
            vec2 wd = p - wk.xy;
            float r = length(wd) + 0.0001;
            float ageFade = exp(-wk.z * 1.15) * smoothstep(2.6, 1.7, wk.z);
            float ringR = 0.55 + wk.z * (1.8 + wk.w * 0.08);
            float dr = r - ringR;
            float band = exp(-dr * dr * 0.95) * ageFade * clamp(wk.w / 14.0, 0.0, 1.25) * hAtten;
            float ripple = cos(dr * 4.2 - uTime * 3.5);
            totalGrad += (wd / r) * (ripple * 0.12 * band);
            wakeEnergy += band * 0.72;
          }
        }

        // Evaluate analytic ocean swells per-pixel with smooth Nyquist distance tapering (zero mesh faceting)
        vec2 swellGrad = vec2(0.0);
        addSwellGrad(p, vec2(0.87, 0.49), 0.12, 0.95, 0.16, uTime, 1.0 - smoothstep(130.0, 410.0, distCam), swellGrad);
        addSwellGrad(p, vec2(-0.58, 0.81), 0.21, 1.32, 0.10, uTime, 1.0 - smoothstep(85.0, 310.0, distCam), swellGrad);
        addSwellGrad(p, vec2(0.32, -0.95), 0.37, 1.85, 0.055, uTime, 1.0 - smoothstep(55.0, 210.0, distCam), swellGrad);
        addSwellGrad(p, vec2(-0.92, -0.39), 0.61, 2.35, 0.028, uTime, 1.0 - smoothstep(35.0, 145.0, distCam), swellGrad);
        addSwellGrad(p, vec2(0.71, -0.70), 0.95, 2.90, 0.014, uTime, 1.0 - smoothstep(22.0, 95.0, distCam), swellGrad);

        // Subtle wave diffraction & contact lap around offshore station structural pylons
        float dStation = length(p - uStationCenter);
        if (uStationActive > 0.5 && dStation < 85.0) {
          for (int i = 0; i < 6; i++) {
            if (float(i) < uStationPylonCount) {
              vec3 pyl = uStationPylons[i];
              vec2 pd = p - pyl.xy;
              float pr = length(pd) + 0.0001;
              float collarD = pr - pyl.z;
              if (collarD > -0.25 && collarD < 4.4) {
                float ringEnv = exp(-max(0.0, collarD) * 0.95) * smoothstep(-0.25, 0.06, collarD);
                float lapWave = cos(collarD * 4.8 - uTime * 2.6 + float(i) * 1.1);
                totalGrad += (pd / pr) * (lapWave * 0.065 * ringEnv);
                localTurb += ringEnv * 0.24;
              }
            }
          }
        }

        // Physically grounded directional wave bending, impact boil, side flow & drawdown around Mystery Monolith
        float dMono = length(p - uMonolithCenter);
        float stormZone = 0.0;
        float monolithFoam = 0.0;
        float monoDr = 99.0;
        vec2 monoAdvP = p;
        if (uMonolithActive > 0.5 && dMono < 84.0) {
          stormZone = 1.0 - smoothstep(22.0, 80.0, dMono);
          vec2 mDiff = p - uMonolithCenter;
          float mR = max(0.0001, dMono);
          vec2 mRad = mDiff / mR;
          monoDr = max(0.0, dMono - uMonolithRadius);

          vec2 wDir = normalize(vec2(0.65, 0.76));
          vec2 wRight = vec2(-wDir.y, wDir.x);
          vec2 wCross = normalize(vec2(0.76, -0.65));

          float along = dot(mDiff, wDir);
          float side = dot(mDiff, wRight);
          float windward = smoothstep(5.5, -7.2, along);
          float flank = smoothstep(1.2, 8.8, abs(side)) * exp(-abs(along) * 0.08);
          float leeEddy = smoothstep(-0.4, 10.5, along) * exp(-max(0.0, abs(side) - 6.8) * 0.18);

          // Wave fronts bend smoothly around flanks & break irregularly via multi-octave domain warp
          float bend = exp(-monoDr * 0.14) * 1.15 * (1.0 - windward * 0.35);
          float rollPhase = along * 0.20 - uTime * 1.95 + bend;
          swellGrad += wDir * (0.20 * cos(rollPhase) * 0.74 * stormZone);
          swellGrad += wCross * (0.32 * cos(dot(mDiff, wCross) * 0.32 - uTime * 2.4) * 0.26 * stormZone);

          float impactClock = sin(uTime * 1.45);
          float impactPulse = pow(max(0.0, impactClock), 1.65);
          float retreatPulse = pow(max(0.0, -impactClock), 1.35);

          float reflectedSwash = cos(monoDr * 0.48 - uTime * 2.55 + bend) * exp(-monoDr * 0.10);
          totalGrad += mRad * (reflectedSwash * (0.18 + 0.28 * windward) + exp(-monoDr * 0.20) * (retreatPulse * 0.34 - impactPulse * 0.56) * windward) * stormZone;

          // Swirling side currents wrapping shoulders + chaotic lee eddies behind monolith
          float flowRip = sin(along * 1.25 - uTime * 4.3 + oceanFbm(p * 0.72) * 2.9);
          totalGrad += (wRight * sign(side + 0.001) + wDir * 0.45) * (flowRip * 0.24 * flank * exp(-monoDr * 0.14) * stormZone);
          totalGrad += mRad * ((oceanFbm(p * 1.15 - wDir * uTime * 0.55) - 0.5) * 0.45 * leeEddy * stormZone);

          // Organic domain-warped base contact (completely eliminates uniform circular outlines)
          float warp = (oceanFbm(p * 0.26 + wDir * uTime * 0.22) - 0.5) * 5.2 + (oceanFbm(p * 0.72 - wDir * uTime * 0.42) - 0.5) * 2.1;
          float wDr = max(0.0, monoDr + warp);

          // Flow-advected coordinates so foam visibly sweeps with incoming & retreating currents
          monoAdvP = p - wDir * (uTime * 0.65) + mRad * (impactClock * 0.65 * windward);

          float impactBoil = windward * exp(-wDr * 0.32) * (0.28 + impactPulse * 1.25);
          float flankSweep = flank * exp(-wDr * 0.24) * (0.35 + 0.65 * oceanFbm(monoAdvP * 0.72));
          float drawdownLace = windward * exp(-max(0.0, wDr - 1.4) * 0.16) * retreatPulse * pow(oceanFbm(p * 0.58 + mRad * (uTime * 0.48)), 1.65) * 1.35;
          float breakerCrests = smoothstep(0.46, 0.96, sin(rollPhase) * 0.68 + (oceanFbm(p * 0.48 - wDir * uTime * 0.35) - 0.5) * 0.68) * 0.68;

          monolithFoam = (impactBoil + flankSweep * 0.88 + drawdownLace + breakerCrests * stormZone + leeEddy * 0.32) * stormZone;
          localTurb += clamp(impactBoil * 0.38 + flankSweep * 0.32, 0.0, 0.65);
        }

        vec3 N = normalize(vec3(-(swellGrad.x + totalGrad.x), 1.0, -(swellGrad.y + totalGrad.y)));

        // 3. Physically Balanced 360-Degree Starlit & Galactic Ocean Shading
        float cosTheta = max(dot(N, V), 0.0);
        float fresnel = 0.03 + 0.97 * pow(1.0 - cosTheta, 5.0);

        vec3 R = reflect(-V, N);
        vec3 skyRefl = sampleGalaxySky(R);

        // Omnidirectional sky-hemisphere irradiance keeps wave troughs & slopes readable in every heading
        float skyFacing = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
        float slopeCatch = clamp(dot(N, normalize(vec3(-V.x, 1.15, -V.z))), 0.0, 1.0);
        float dirLightWrap = clamp(dot(N, uMoonDir) * 0.5 + 0.5, 0.0, 1.0);
        float sss = pow(max(0.0, dot(V, normalize(-uMoonDir + N * 0.55))), 3.0);

        vec3 deepOcean = vec3(0.014, 0.026, 0.068) * (0.72 + 0.28 * skyFacing);
        vec3 waveDiffuse = vec3(0.022, 0.044, 0.108) * (0.45 * slopeCatch + 0.55 * dirLightWrap);
        vec3 scatterCol = vec3(0.030, 0.048, 0.120) * (0.38 * skyFacing + 0.62 * sss);
        vec3 bodyCol = deepOcean + waveDiffuse * 0.42 + scatterCol * 0.52;

        // Moody deep slate blue-gray storm sea palette around the Mystery Monolith
        if (stormZone > 0.01) {
          vec3 stormSlate = mix(vec3(0.008, 0.014, 0.022), vec3(0.044, 0.062, 0.084), slopeCatch * 0.72 + sss * 0.28);
          bodyCol = mix(bodyCol, stormSlate, stormZone * 0.84);
          skyRefl = mix(skyRefl, vec3(0.042, 0.056, 0.078) * (0.65 + 0.65 * skyFacing), stormZone * 0.64);
        }

        // Blend water body with Fresnel 360 sky reflection
        vec3 col = mix(bodyCol, skyRefl, fresnel * 0.90);

        // Single continuous atmospheric perspective curve fading ocean naturally into the horizon
        float fogFactor = clamp(1.0 - exp(-pow(distCam * 0.0056, 2.0)), 0.0, 1.0);

        // Directional galactic-core shimmer + omnidirectional overhead sky sheen across waves
        vec3 H = normalize(uMoonDir + V);
        float NdotH = max(dot(N, H), 0.0);
        vec3 Hzen = normalize(vec3(0.0, 1.0, 0.0) + V);
        float NdotHzen = max(dot(N, Hzen), 0.0);

        float turbRough = clamp(wakeEnergy * 0.45 + localTurb * 0.35, 0.0, 0.7);
        float specSharp = pow(NdotH, mix(150.0, 40.0, turbRough)) * (1.0 - turbRough * 0.4);
        float specBroad = pow(NdotH, 16.0) * 0.11;
        float specZenith = pow(NdotHzen, mix(36.0, 14.0, turbRough)) * 0.075;
        col += vec3(0.76, 0.74, 1.0) * (specSharp * 0.52 + specBroad) * (1.0 - fogFactor * 0.75);
        col += vec3(0.45, 0.58, 0.96) * specZenith * (1.0 - fogFactor * 0.75);

        // Swept delta-wing silhouette shadow cast by moonlight + station & monolith base occlusion
        vec2 shadowCenter = uShipPos - uMoonDir.xz * (uShipHeight / max(uMoonDir.y, 0.34)) * 0.30;
        vec2 sq = (p - shadowCenter) + N.xz * (0.35 + uShipHeight * 0.14);
        float sx = dot(sq, shipRight);
        float sz = dot(sq, uShipDir);
        float dBody = length(vec2(sx * 1.45, sz * 0.48)) - 0.85;
        float wingSpan = clamp((1.45 - sz) * 1.05, 0.0, 2.7);
        float dWings = max(abs(sx) - wingSpan, max(sz - 1.35, -1.65 - sz));
        float shipSdf = min(dBody, dWings);
        float shadowSpread = 0.55 + max(0.0, uShipHeight - 1.2) * 0.42;
        float castSilhouette = 1.0 - smoothstep(-0.3, shadowSpread, shipSdf);
        float castStrength = 0.52 * exp(-max(0.0, uShipHeight - 1.2) * 0.22);
        float contactDark = 0.22 * exp(-dShip * dShip * 0.20) * hAtten;
        float dStDock = length(p - uStationDockCenter);
        float stationShade = uStationActive * max(
          0.46 * (1.0 - smoothstep(uStationShadeRadius * 0.5, uStationShadeRadius, dStation)),
          0.38 * (1.0 - smoothstep(uStationDockShadeRadius * 0.5, uStationDockShadeRadius, dStDock))
        );
        float monoShade = uMonolithActive * 0.54 * exp(-monoDr * 0.16);
        col *= 1.0 - clamp(max(max(castSilhouette * castStrength + contactDark, stationShade), monoShade), 0.0, 0.65);

        // Wave-distorted & roughness-blurred planar reflection of ship + stations + black monolith
        float shipReflMask = (1.0 - smoothstep(9.0, 16.0, dShip)) * exp(-max(0.0, uShipHeight - 1.5) * 0.14);
        float stationReflMask = uStationActive * (1.0 - smoothstep(26.0, max(32.0, uStationReflRadius), dStation));
        float monolithReflMask = uMonolithActive * (1.0 - smoothstep(45.0, 120.0, dMono));
        float reflDistFade = max(max(shipReflMask, stationReflMask), monolithReflMask);

        if (uUsePlanarRefl > 0.5 && reflDistFade > 0.005 && vReflCoord.w > 0.001) {
          vec2 reflUv = (vReflCoord.xy / vReflCoord.w) * 0.5 + 0.5;
          vec2 waveDistort = N.xz * (0.044 + 0.035 * (1.0 - cosTheta));
          float blurR = 0.0032 + turbRough * 0.014 + length(N.xz) * 0.012;

          vec4 s0 = texture2D(uShipReflMap, clamp(reflUv + waveDistort, 0.002, 0.998));
          vec4 s1 = texture2D(uShipReflMap, clamp(reflUv + waveDistort + vec2(blurR, blurR * 0.6), 0.002, 0.998));
          vec4 s2 = texture2D(uShipReflMap, clamp(reflUv + waveDistort - vec2(blurR, blurR * 0.6), 0.002, 0.998));
          vec4 s3 = texture2D(uShipReflMap, clamp(reflUv + waveDistort + vec2(-blurR * 0.7, blurR), 0.002, 0.998));
          vec4 s4 = texture2D(uShipReflMap, clamp(reflUv + waveDistort + vec2(blurR * 0.7, -blurR), 0.002, 0.998));
          vec4 reflSample = (s0 * 1.4 + s1 + s2 + s3 + s4) / 5.4;

          float reflCoverage = clamp(max(reflSample.a, max(reflSample.r, max(reflSample.g, reflSample.b)) * 0.9), 0.0, 1.0);
          float waveBreakup = 1.0 - turbRough * 0.42;
          float reflWeight = reflCoverage * (0.28 + 0.72 * fresnel) * reflDistFade * waveBreakup * (1.0 - fogFactor * 0.72);

          vec3 waterReflCol = reflSample.rgb * mix(0.56, 0.92, fresnel);
          col = mix(col, max(col * 0.44, waterReflCol), clamp(reflWeight * 0.84, 0.0, 0.84));
        }

        // Subtle crimson specular + diffuse bounce from twin plasma engines across moving wave ripples
        vec3 toEngL = uEngineL - vWorldPos;
        vec3 toEngR = uEngineR - vWorldPos;
        float dEngL = length(toEngL);
        float dEngR = length(toEngR);
        vec3 dirEngL = toEngL / max(dEngL, 0.01);
        vec3 dirEngR = toEngR / max(dEngR, 0.01);
        float engSpecL = pow(max(dot(R, dirEngL), 0.0), 18.0) * exp(-dEngL * 0.16);
        float engSpecR = pow(max(dot(R, dirEngR), 0.0), 18.0) * exp(-dEngR * 0.16);
        float engBounce = (exp(-dEngL * 0.35) + exp(-dEngR * 0.35)) * 0.18;
        vec3 engCol = uEngineColor;
        col += engCol * (engSpecL * 0.62 + engSpecR * 0.62 + engBounce * (1.0 + uShipBoost * 0.4)) * uEngineGlow * hAtten;

        // Restrained physical cyan & magenta wave glints from station lighting fixtures
        if (uStationActive > 0.5 && dStation < 145.0) {
          float stFade = 1.0 - smoothstep(55.0, 125.0, dStation);
          vec3 toStA = uStationLightA - vWorldPos;
          vec3 toStB = uStationLightB - vWorldPos;
          float dStA = length(toStA);
          float dStB = length(toStB);
          vec3 dirStA = toStA / max(dStA, 0.01);
          vec3 dirStB = toStB / max(dStB, 0.01);

          float specA = pow(max(dot(R, dirStA), 0.0), mix(44.0, 16.0, turbRough)) * exp(-dStA * 0.045);
          float specB = pow(max(dot(R, dirStB), 0.0), mix(34.0, 14.0, turbRough)) * exp(-dStB * 0.032);
          float bounceA = exp(-dStA * 0.12) * 0.12;
          float bounceB = exp(-dStB * 0.075) * 0.07;

          vec3 stGlint = uStationColorA * (specA * 0.38 + bounceA) + uStationColorB * (specB * 0.30 + bounceB);
          col += stGlint * uStationAccent * stFade * (1.0 - fogFactor * 0.8);
        }

        // Soft cyan-blue lower-channel reflection & subsurface scatter on dark waves around the Obelisk
        if (uMonolithActive > 0.5 && dMono < 95.0) {
          vec3 toSlit = uMonolithSlitPos - vWorldPos;
          float dSlit = length(toSlit);
          vec3 dirSlit = toSlit / max(dSlit, 0.01);
          float slitSpec = pow(max(dot(R, dirSlit), 0.0), mix(26.0, 10.0, turbRough)) * exp(-dSlit * 0.025);
          float slitBounce = exp(-dSlit * 0.095) * 0.24;
          col += uMonolithSlitColor * (slitSpec * 0.58 + slitBounce) * uMonolithSlitStrength * (1.0 - fogFactor * 0.78);
        }

        // 4. Realistic lacy aerated ocean foam (wake + hover downwash cushion + subdued monolith surf)
        float foamTex = foamPattern(p, nearFade, uTime);
        float monoLace = stormZone > 0.01 ? foamPattern(monoAdvP * 1.15, nearFade, uTime) : 0.0;
        float wakeDrive = wakeEnergy * (0.65 + 0.55 * speedNorm + uShipBoost * 0.35);
        float hoverDrive = localTurb * 0.46 * (0.48 * idleMix + 0.52 * smoothstep(0.65, 1.35, max(uThrusterL.z, uThrusterR.z) + speedNorm) + uShipBoost * 0.38);
        float monoSurfDensity = smoothstep(0.46, 0.94, monolithFoam * (0.24 + 0.82 * monoLace));
        float foamDensity = clamp(
          smoothstep(0.28, 0.85, (wakeDrive + hoverDrive) * foamTex) +
          monoSurfDensity * 0.34,
          0.0,
          1.0
        );
        // Subdued overcast sea-foam shading: sparse aerated slate-blue froth strictly at crest impact
        vec3 shipFoamCol = vec3(0.36, 0.42, 0.58) * (0.55 + 0.45 * max(dot(N, uMoonDir), 0.0));
        vec3 stormFoamCol = mix(
          vec3(0.08, 0.13, 0.19),
          vec3(0.38, 0.46, 0.54) * (0.42 + 0.58 * slopeCatch),
          smoothstep(0.25, 0.88, monoSurfDensity)
        );
        vec3 foamBase = mix(shipFoamCol, stormFoamCol, clamp(stormZone * 0.92, 0.0, 1.0));
        foamBase += engCol * (engBounce * 1.4) * uEngineGlow;
        col = mix(col, foamBase, clamp(foamDensity * 0.68, 0.0, 0.68));

        // Seamless atmospheric horizon fade directly into the horizon galaxy sky
        vec3 horizRay = normalize(vec3(-V.x, 0.0, -V.z));
        vec3 horizonSkyCol = sampleGalaxySky(horizRay);
        col = mix(col, horizonSkyCol, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const waterMesh = new THREE.Mesh(buildWaterGeo(preset.waterSegments), waterMat);
  waterMesh.position.y = WATER_LEVEL;
  scene.add(waterMesh);

  return {
    skyMesh,
    starMesh,
    waterMesh,
    moonLight,
    hemiLight,
    ambientLight,
    update: (ship) => {
      // Keep galaxy sky dome, stars, and snapped ocean horizon endless relative to ship
      skyMesh.position.set(ship.x, 0, ship.z);
      starMesh.position.set(ship.x, 0, ship.z);
      starMat.uniforms.uTime.value = ship.time;

      const snapX = Math.round(ship.x / WATER_SNAP_STEP) * WATER_SNAP_STEP;
      const snapZ = Math.round(ship.z / WATER_SNAP_STEP) * WATER_SNAP_STEP;
      waterMesh.position.set(snapX, WATER_LEVEL, snapZ);

      moonLight.position.set(
        ship.x + galLightDir.x * 80,
        galLightDir.y * 80,
        ship.z + galLightDir.z * 80
      );
      moonLight.target.position.set(ship.x, 0, ship.z);
      moonLight.target.updateMatrixWorld();

      waterMat.uniforms.uTime.value = ship.time;
      waterMat.uniforms.uShipPos.value.set(ship.x, ship.z);
      waterMat.uniforms.uShipHeight.value = ship.heightAboveWater;
      waterMat.uniforms.uShipDir.value.set(Math.sin(ship.yaw), Math.cos(ship.yaw));
      waterMat.uniforms.uShipSpeed.value = ship.speed;
      waterMat.uniforms.uShipAccel.value = ship.accel;
      waterMat.uniforms.uShipTurn.value = ship.turnRate;
      waterMat.uniforms.uShipBoost.value = ship.boost ?? 0;
      waterMat.uniforms.uThrusterL.value.set(ship.thrusterLeftX, ship.thrusterLeftZ, ship.thrusterLeftForce);
      waterMat.uniforms.uThrusterR.value.set(ship.thrusterRightX, ship.thrusterRightZ, ship.thrusterRightForce);
      waterMat.uniforms.uEngineL.value.copy(ship.engineLWorld);
      waterMat.uniforms.uEngineR.value.copy(ship.engineRWorld);
      waterMat.uniforms.uEngineGlow.value = ship.engineGlow;
      if (ship.engineColor) {
        waterMat.uniforms.uEngineColor.value.copy(ship.engineColor);
      }
      if (ship.shipReflMap) {
        waterMat.uniforms.uShipReflMap.value = ship.shipReflMap;
      }
      if (ship.shipReflMatrix) {
        waterMat.uniforms.uReflMatrix.value.copy(ship.shipReflMatrix);
      }
      waterMat.uniforms.uUsePlanarRefl.value = ship.usePlanarRefl ?? 1.0;

      const stActive = ship.stationActive ?? 0;
      waterMat.uniforms.uStationActive.value = stActive;
      if (stActive > 0.5) {
        if (ship.stationCenter) waterMat.uniforms.uStationCenter.value.copy(ship.stationCenter);
        if (ship.stationDockCenter) waterMat.uniforms.uStationDockCenter.value.copy(ship.stationDockCenter);
        if (ship.stationReflRadius !== undefined) waterMat.uniforms.uStationReflRadius.value = ship.stationReflRadius;
        waterMat.uniforms.uStationShadeRadius.value = ship.stationShadeRadius ?? 7.2;
        waterMat.uniforms.uStationDockShadeRadius.value = ship.stationDockShadeRadius ?? 6.6;
        if (ship.stationLightA) waterMat.uniforms.uStationLightA.value.copy(ship.stationLightA);
        if (ship.stationColorA) waterMat.uniforms.uStationColorA.value.copy(ship.stationColorA);
        if (ship.stationLightB) waterMat.uniforms.uStationLightB.value.copy(ship.stationLightB);
        if (ship.stationColorB) waterMat.uniforms.uStationColorB.value.copy(ship.stationColorB);
        if (ship.stationAccent !== undefined) waterMat.uniforms.uStationAccent.value = ship.stationAccent;
        if (ship.stationPylons) {
          const cnt = Math.min(STATION_PYLON_SLOTS, ship.stationPylons.length);
          waterMat.uniforms.uStationPylonCount.value = cnt;
          for (let i = 0; i < cnt; i++) {
            const p = ship.stationPylons[i];
            stationPylonVecs[i].set(p.x, p.z, p.radius);
          }
        }
      }

      const monoActive = ship.monolithActive ?? 0;
      waterMat.uniforms.uMonolithActive.value = monoActive;
      if (monoActive > 0.5) {
        if (ship.monolithCenter) waterMat.uniforms.uMonolithCenter.value.copy(ship.monolithCenter);
        if (ship.monolithBaseRadius !== undefined) waterMat.uniforms.uMonolithRadius.value = ship.monolithBaseRadius;
        if (ship.monolithSlitPos) waterMat.uniforms.uMonolithSlitPos.value.copy(ship.monolithSlitPos);
        if (ship.monolithSlitColor) waterMat.uniforms.uMonolithSlitColor.value.copy(ship.monolithSlitColor);
        if (ship.monolithSlitStrength !== undefined) waterMat.uniforms.uMonolithSlitStrength.value = ship.monolithSlitStrength;
      }

      for (let i = 0; i < WAKE_COUNT; i++) {
        wakeTrail[i].z += ship.delta;
      }
      wakeTimer += ship.delta;
      if (ship.speed > 0.35 && wakeTimer > 0.11) {
        wakeTimer = 0;
        const tailX = ship.x - Math.sin(ship.yaw) * 1.9;
        const tailZ = ship.z - Math.cos(ship.yaw) * 1.9;
        wakeTrail[wakeHead].set(tailX, tailZ, 0, ship.speed);
        wakeHead = (wakeHead + 1) % WAKE_COUNT;
      }
    },
    applyQuality: (nextQuality, renderer) => {
      const p = QUALITY_PRESETS[nextQuality];
      const pr = Math.min(window.devicePixelRatio, p.maxPixelRatio);
      renderer.setPixelRatio(pr);
      starMat.uniforms.uPixelRatio.value = pr;
      starGeo.setDrawRange(0, nextQuality === 'low' ? 2600 : MAX_STARS);
      moonLight.castShadow = p.shadows;
      if (moonLight.shadow.mapSize.width !== p.shadowSize) {
        moonLight.shadow.mapSize.set(p.shadowSize, p.shadowSize);
        moonLight.shadow.map?.dispose();
        moonLight.shadow.map = null;
      }
      waterMesh.geometry.dispose();
      waterMesh.geometry = buildWaterGeo(p.waterSegments);
    },
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      fallbackReflTex.dispose();
      waterMesh.geometry.dispose();
      waterMat.dispose();
    },
  };
}
