import * as THREE from 'three';
import { WATER_LEVEL, type GraphicsQuality } from '../environment';
import type { WorldZone } from '../types';
import { createAncientObeliskTextures, createEnergyMistMaterial } from './shared';
import type {
  MonolithWaterData,
  OceanStation,
  OceanStationOptions,
  StationAudioTelemetry,
  StationCollider,
  StationUpdateContext,
} from './types';

/**
 * Builds a 4-sided tapered obelisk shaft with chamfered corner strips,
 * recessed architectural side panels, and sharp pyramidal crown apex.
 * Local X/Z faces align flat to +/-X, +/-Z (rotate Y by PI/4 for corner-forward alignment).
 */
function buildMainObeliskGeometry(
  baseHalf: number,
  topHalf: number,
  bottomY: number,
  shoulderY: number,
  apexY: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, u0 = 0, u1 = 1, v0 = 0, v1 = 1) => {
    positions.push(
      a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
      a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z
    );
    uvs.push(
      u0, v0, u1, v0, u1, v1,
      u0, v0, u1, v1, u0, v1
    );
  };

  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, u0: number, v0: number, u1: number, v1: number, u2: number, v2: number) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uvs.push(u0, v0, u1, v1, u2, v2);
  };

  const cornersAt = (yVal: number, inset = 0) => {
    const t = THREE.MathUtils.clamp((yVal - bottomY) / (shoulderY - bottomY), 0, 1);
    const h = THREE.MathUtils.lerp(baseHalf, topHalf, t) - inset;
    const bev = h * 0.11;
    // Octagonal chamfered square corners per quadrant (clean 45-degree stone bevels)
    return {
      h,
      bev,
      pts: [
        new THREE.Vector3(-h + bev, yVal, h),   // 0: front face left
        new THREE.Vector3(h - bev, yVal, h),    // 1: front face right
        new THREE.Vector3(h, yVal, h - bev),    // 2: right face front
        new THREE.Vector3(h, yVal, -h + bev),   // 3: right face back
        new THREE.Vector3(h - bev, yVal, -h),   // 4: back face right
        new THREE.Vector3(-h + bev, yVal, -h),  // 5: back face left
        new THREE.Vector3(-h, yVal, -h + bev),  // 6: left face back
        new THREE.Vector3(-h, yVal, h - bev),   // 7: left face front
      ],
    };
  };

  const bot = cornersAt(bottomY);
  const top = cornersAt(shoulderY);
  const apex = new THREE.Vector3(0, apexY, 0);

  // Build 4 chamfered corner bevel strips + 4 main carved shaft faces
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const isMainFace = i % 2 === 0;
    if (isMainFace) {
      // Main shaft face maps full architectural carving sheet (u: 0..1, v: 0 top -> 1 bottom)
      pushQuad(bot.pts[i], bot.pts[j], top.pts[j], top.pts[i], 0, 1, 1, 0);
    } else {
      // Narrow stone edge chamfer strip
      pushQuad(bot.pts[i], bot.pts[j], top.pts[j], top.pts[i], 0.04, 0.14, 1, 0);
    }
  }

  // Build sharp 4-sided pyramidion cap matching chamfered corner edges
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const isMainFace = i % 2 === 0;
    if (isMainFace) {
      pushTri(top.pts[i], top.pts[j], apex, 0.08, 0.18, 0.92, 0.18, 0.5, 0.04);
    } else {
      pushTri(top.pts[i], top.pts[j], apex, 0.04, 0.16, 0.14, 0.16, 0.09, 0.04);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds one levitating double-pointed narrow stone obelisk with beveled corners
 * and distinct upper/lower pyramidal dagger points.
 */
function buildFloatingObeliskGeometry(
  halfW: number,
  shaftHalfH: number,
  topTipH: number,
  botTipH: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, u0: number, u1: number, v0: number, v1: number) => {
    positions.push(
      a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
      a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z
    );
    uvs.push(
      u0, v0, u1, v0, u1, v1,
      u0, v0, u1, v1, u0, v1
    );
  };
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, u0: number, v0: number, u1: number, v1: number, u2: number, v2: number) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uvs.push(u0, v0, u1, v1, u2, v2);
  };

  const makeRing = (y: number, h: number) => {
    const bev = h * 0.14;
    return [
      new THREE.Vector3(-h + bev, y, h),
      new THREE.Vector3(h - bev, y, h),
      new THREE.Vector3(h, y, h - bev),
      new THREE.Vector3(h, y, -h + bev),
      new THREE.Vector3(h - bev, y, -h),
      new THREE.Vector3(-h + bev, y, -h),
      new THREE.Vector3(-h, y, -h + bev),
      new THREE.Vector3(-h, y, h - bev),
    ];
  };

  const botRing = makeRing(-shaftHalfH, halfW * 0.92);
  const topRing = makeRing(shaftHalfH, halfW);
  const topApex = new THREE.Vector3(0, shaftHalfH + topTipH, 0);
  const botApex = new THREE.Vector3(0, -shaftHalfH - botTipH, 0);

  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const isMain = i % 2 === 0;
    const u0 = isMain ? 0.14 : 0.04;
    const u1 = isMain ? 0.86 : 0.12;
    pushQuad(botRing[i], botRing[j], topRing[j], topRing[i], u0, u1, 0.72, 0.18);
    pushTri(topRing[i], topRing[j], topApex, u0, 0.18, u1, 0.18, 0.5, 0.04);
    pushTri(botRing[j], botRing[i], botApex, u1, 0.72, u0, 0.72, 0.5, 0.96);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function createMysteryMonolithStation(
  zone: WorldZone,
  options: OceanStationOptions
): OceanStation {
  let quality: GraphicsQuality = options.quality;
  const isMobile = options.isMobile;

  const [zx, , zz] = zone.position;
  const lenXZ = Math.hypot(zx, zz) || 1;
  const outX = zx / lenXZ;
  const outZ = zz / lenXZ;

  // Frame landmark cleanly from spawn & give spacious safe hover zone ahead of submerged base
  const towerCenterX = zx + outX * 11.5;
  const towerCenterZ = zz + outZ * 11.5;
  const dockCenterX = zx - outX * 19.5;
  const dockCenterZ = zz - outZ * 19.5;

  const toDockX = dockCenterX - towerCenterX;
  const toDockZ = dockCenterZ - towerCenterZ;
  const facingYaw = Math.atan2(toDockX, toDockZ);
  const spawnYaw = Math.atan2(towerCenterX - dockCenterX, towerCenterZ - dockCenterZ);

  const root = new THREE.Group();
  root.name = 'station-ancient-obsidian-obelisk';
  root.position.set(towerCenterX, WATER_LEVEL, towerCenterZ);
  root.rotation.y = facingYaw;

  const tex = createAncientObeliskTextures();
  const disposableTex: THREE.Texture[] = [
    tex.albedoMap,
    tex.normalMap,
    tex.roughnessMap,
    tex.aoMap,
    tex.carveGlowMask,
  ];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // =========================================================================
  // 1. ANCIENT CARVED BASALT / OBSIDIAN PBR MATERIAL (NON-METALLIC STONE)
  // =========================================================================
  const wetSurgeUniform = { value: 0.0 };
  const energyPulseUniform = { value: 0.42 };
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tex.albedoMap,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughnessMap: tex.roughnessMap,
      roughness: 1.0,
      metalness: 0.07,
      aoMap: tex.aoMap,
      aoMapIntensity: 0.88,
      emissive: new THREE.Color(0x16a8f0),
      emissiveMap: tex.carveGlowMask,
      emissiveIntensity: 0.35,
      envMapIntensity: 0.85,
    })
  );

  // Inject waterline wetness sheen (realistic dark wet basalt near ocean impact)
  stoneMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetSurge = wetSurgeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vObLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vObLocalPos = (modelMatrix * vec4(position, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWetSurge;
         varying vec3 vObLocalPos;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float waveReachY = ${WATER_LEVEL.toFixed(2)} + 2.6 + uWetSurge * 1.65;
         float wetBand = 1.0 - smoothstep(${WATER_LEVEL.toFixed(2)} + 0.25, waveReachY, vObLocalPos.y);
         roughnessFactor = mix(roughnessFactor, 0.18, wetBand * 0.85);
         diffuseColor.rgb *= mix(1.0, 0.68, wetBand);`
      );
  };

  // Recessed interior stone & glowing cyan-blue core material
  const energyCoreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xaef6ff,
      emissive: 0x18c4ff,
      emissiveIntensity: 2.35,
      roughness: 0.12,
      metalness: 0.0,
    })
  );

  const energyAuraMat = createEnergyMistMaterial(0x1cb8ff);
  disposableMats.push(energyAuraMat);

  // =========================================================================
  // 2. MAIN CENTRAL OBELISK (CORNER-FORWARD DIAMOND ALIGNMENT: ROT Y = PI/4)
  // =========================================================================
  const mainPivot = new THREE.Group();
  mainPivot.rotation.y = Math.PI * 0.25;
  root.add(mainPivot);

  const obeliskGeo = trackGeo(buildMainObeliskGeometry(3.85, 3.05, -6.0, 32.0, 38.0));
  const obeliskMesh = new THREE.Mesh(obeliskGeo, stoneMat);
  obeliskMesh.castShadow = true;
  obeliskMesh.receiveShadow = true;
  mainPivot.add(obeliskMesh);

  // Real 3D recessed architectural panel border steps wrapping the upper & mid registers
  const trimBands = [10.0, 20.2, 30.5];
  trimBands.forEach((by, idx) => {
    const t = THREE.MathUtils.clamp((by + 6.0) / (32.0 + 6.0), 0, 1);
    const halfSpan = THREE.MathUtils.lerp(3.85, 3.05, t) * 2.02;
    const collar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(halfSpan, idx === 2 ? 0.72 : 0.48, halfSpan)),
      stoneMat
    );
    collar.position.y = by;
    collar.castShadow = true;
    collar.receiveShadow = true;
    mainPivot.add(collar);
  });

  // Recessed vertical cyan-blue energy cleft running along lower central front edge (+Z in root!)
  const fissureGroup = new THREE.Group();
  fissureGroup.position.set(0, 3.6, 5.18);
  root.add(fissureGroup);

  const fissureChannel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.075, 0.19, 14.2, 6)),
    energyCoreMat
  );
  fissureChannel.position.y = 0.45;
  fissureGroup.add(fissureChannel);

  // Soft cyan atmospheric scatter column strictly over the lower energy source
  const energyMist = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.05, 3.3, 12.4, 14, 1, true)),
    energyAuraMat
  );
  energyMist.position.y = 0.45;
  fissureGroup.add(energyMist);

  // Localized world-space cyan-blue energy light illuminating nearby carved stone & water
  const energyLight = new THREE.PointLight(0x1ec2ff, 3.4, 42, 2);
  energyLight.position.set(0, 4.2, 6.8);
  root.add(energyLight);

  // Subtle moonlight rim catch on upper rear faces so shadow planes read crisply
  const rearRimLight = new THREE.PointLight(0x3a5482, 1.15, 52, 2);
  rearRimLight.position.set(-3.5, 26.5, -11.5);
  root.add(rearRimLight);

  // =========================================================================
  // 3. THREE FLOATING SECONDARY OBELISKS (MATCHING REFERENCE COMPOSITION)
  // =========================================================================
  const floatSpecs: {
    name: string;
    x: number;
    y: number;
    z: number;
    halfW: number;
    shaftHalfH: number;
    topTipH: number;
    botTipH: number;
    amp: number;
    freq: number;
    phase: number;
    rotAmp: number;
  }[] = [
    {
      name: 'floating-obelisk-left-medium',
      x: -9.5,
      y: 19.3,
      z: 1.0,
      halfW: 1.28,
      shaftHalfH: 5.4,
      topTipH: 2.4,
      botTipH: 3.55,
      amp: 0.22,
      freq: 0.32,
      phase: 0.4,
      rotAmp: 0.024,
    },
    {
      name: 'floating-obelisk-upper-right',
      x: 9.1,
      y: 26.5,
      z: -0.8,
      halfW: 1.06,
      shaftHalfH: 5.85,
      topTipH: 2.4,
      botTipH: 3.8,
      amp: 0.18,
      freq: 0.27,
      phase: 2.3,
      rotAmp: -0.022,
    },
    {
      name: 'floating-obelisk-lower-right',
      x: 7.9,
      y: 9.5,
      z: 3.1,
      halfW: 0.78,
      shaftHalfH: 2.88,
      topTipH: 1.42,
      botTipH: 2.25,
      amp: 0.16,
      freq: 0.39,
      phase: 4.1,
      rotAmp: 0.028,
    },
  ];

  const floatNodes: {
    mesh: THREE.Mesh;
    baseY: number;
    baseRotY: number;
    amp: number;
    freq: number;
    phase: number;
    rotAmp: number;
  }[] = [];

  floatSpecs.forEach((f) => {
    const fGeo = trackGeo(
      buildFloatingObeliskGeometry(f.halfW, f.shaftHalfH, f.topTipH, f.botTipH)
    );
    const fMesh = new THREE.Mesh(fGeo, stoneMat);
    fMesh.name = f.name;
    fMesh.position.set(f.x, f.y, f.z);
    fMesh.rotation.y = Math.PI * 0.25;
    fMesh.castShadow = true;
    fMesh.receiveShadow = true;
    root.add(fMesh);

    floatNodes.push({
      mesh: fMesh,
      baseY: f.y,
      baseRotY: Math.PI * 0.25,
      amp: f.amp,
      freq: f.freq,
      phase: f.phase,
      rotAmp: f.rotAmp,
    });
  });

  // =========================================================================
  // 4. CLICK HITBOXES, MULTI-OBELISK COLLISION BOUNDS & WATER COUPLING
  // =========================================================================
  const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  const mainHitbox = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.8, 8.6, 44, 8)), hitMat);
  mainHitbox.position.y = 19;
  mainHitbox.userData = { zone };
  root.add(mainHitbox);

  // Convert local XZ offsets of main & floating stones into reliable circular collision bounds
  const cosYaw = Math.cos(facingYaw);
  const sinYaw = Math.sin(facingYaw);
  const toWorldXZ = (lx: number, lz: number) => ({
    x: towerCenterX + lx * cosYaw + lz * sinYaw,
    z: towerCenterZ - lx * sinYaw + lz * cosYaw,
  });

  const colliders: StationCollider[] = [{ x: towerCenterX, z: towerCenterZ, radius: 7.6 }];
  floatSpecs.forEach((f) => {
    const wPos = toWorldXZ(f.x, f.z);
    colliders.push({ x: wPos.x, z: wPos.z, radius: f.halfW * 2.15 });
  });

  const slitWorldPos = new THREE.Vector3(towerCenterX, WATER_LEVEL + 4.2, towerCenterZ);
  const slitWorldColor = new THREE.Color(0x1cc4ff);
  const tmpWorldPt = new THREE.Vector3();

  const monolithWaterData: MonolithWaterData = {
    active: true,
    centerX: towerCenterX,
    centerZ: towerCenterZ,
    yaw: facingYaw,
    baseRadius: 5.45,
    slitLightPos: slitWorldPos,
    slitColor: slitWorldColor,
    slitStrength: 1.25,
  };

  let smoothApproach = 0;
  let lastDistToShip = 50;
  let isDocked = false;
  let currentWaveImpact = 0;

  return {
    id: zone.id,
    zone,
    group: root,
    hitboxes: [mainHitbox],
    dockArea: {
      centerX: dockCenterX,
      centerZ: dockCenterZ,
      radius: 13.5,
      exitRadius: 16.0,
      spawnYaw,
      approachRadius: 68,
    },
    colliders,
    pylons: [],
    update: (ctx: StationUpdateContext) => {
      const { time, delta, shipX, shipZ, cameraPos, isSelected } = ctx;
      const dt = Math.min(0.05, Math.max(0.001, delta));

      const distDock = Math.hypot(shipX - dockCenterX, shipZ - dockCenterZ);
      lastDistToShip = Math.hypot(shipX - towerCenterX, shipZ - towerCenterZ);
      isDocked = distDock < 13.5;

      const targetApproach = THREE.MathUtils.clamp(1 - (distDock - 12.5) / 52.0, 0, 1);
      smoothApproach += (targetApproach - smoothApproach) * (1 - Math.exp(-dt * 4.0));

      const mainWave = Math.sin(time * 1.45);
      const impactWindward = THREE.MathUtils.clamp(Math.pow(Math.max(0, mainWave), 1.65), 0, 1.0);
      currentWaveImpact = impactWindward;
      wetSurgeUniform.value = impactWindward;

      // Subtle slow gravitational float & near-imperceptible rotation on the 3 suspended obelisks
      for (const fn of floatNodes) {
        fn.mesh.position.y = fn.baseY + Math.sin(time * fn.freq + fn.phase) * fn.amp;
        fn.mesh.rotation.y = fn.baseRotY + Math.sin(time * 0.17 + fn.phase) * fn.rotAmp;
        fn.mesh.rotation.z = Math.cos(time * 0.21 + fn.phase) * 0.008;
      }

      // Soft pulsing inside lower cyan-blue ancient energy channel
      const pulse = 0.85 + 0.15 * Math.sin(time * 0.95) + smoothApproach * 0.25 + (isSelected ? 0.25 : 0);
      energyCoreMat.emissiveIntensity = 1.95 + pulse * 0.55;
      stoneMat.emissiveIntensity = 0.26 + pulse * 0.14;
      energyPulseUniform.value = pulse;

      energyAuraMat.uniforms.uTime.value = time;
      energyAuraMat.uniforms.uIntensity.value = 0.55 + smoothApproach * 0.35;

      const camDist = cameraPos.distanceTo(root.position);
      const lodScale = camDist < (quality === 'low' ? 135 : 210) ? 1.0 : Math.max(0, 1 - (camDist - 135) / 45);
      energyLight.intensity = (2.6 + pulse * 0.95) * lodScale;
      rearRimLight.intensity = 1.05 * lodScale;

      tmpWorldPt.set(0, 4.2, 5.8).applyMatrix4(root.matrixWorld);
      slitWorldPos.copy(tmpWorldPt);
    },
    setQuality: (nextQuality: GraphicsQuality) => {
      quality = nextQuality;
      rearRimLight.visible = nextQuality !== 'low' || !isMobile;
    },
    getWaterLightData: () => null,
    getMonolithWaterData: (): MonolithWaterData => {
      monolithWaterData.slitStrength = 1.05 + smoothApproach * 0.45;
      return monolithWaterData;
    },
    getAudioTelemetry: (): StationAudioTelemetry => ({
      id: zone.id,
      profile: 'monolith',
      humPos: { x: towerCenterX, y: WATER_LEVEL + 9.0, z: towerCenterZ },
      dockPos: { x: dockCenterX, y: WATER_LEVEL + 3.0, z: dockCenterZ },
      distance: lastDistToShip,
      approachFactor: smoothApproach,
      isDocked,
      waveImpact: currentWaveImpact,
    }),
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
