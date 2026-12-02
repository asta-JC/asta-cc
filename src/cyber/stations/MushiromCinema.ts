import * as THREE from 'three';
import { WATER_LEVEL, type GraphicsQuality } from '../environment';
import type { WorldZone } from '../types';
import {
  createAerospaceMetalPbrSuite,
  createCinemaLandingPadPbrSuite,
  ensureUv1,
} from './shared';
import type { Vec3Tuple } from '../soundEngine';
import type {
  HangarAudioCue,
  HangarSequenceState,
  HoverSurfaceData,
  OceanStation,
  OceanStationOptions,
  StationAudioTelemetry,
  StationCollider,
  StationPylon,
  StationUpdateContext,
  StationWaterLightData,
} from './types';

function setMatrixBetween(
  dummy: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  thicknessX: number,
  thicknessZ = thicknessX
) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  dummy.position.copy(a).add(b).multiplyScalar(0.5);
  dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  dummy.scale.set(thicknessX, len, thicknessZ);
  dummy.updateMatrix();
}

function scaleGeoUvs<T extends THREE.BufferGeometry>(geo: T, uScale: number, vScale: number): T {
  const uv = geo.getAttribute('uv');
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
    }
    uv.needsUpdate = true;
  }
  const uv1 = geo.getAttribute('uv1');
  if (uv1) {
    for (let i = 0; i < uv1.count; i++) {
      uv1.setXY(i, uv1.getX(i) * uScale, uv1.getY(i) * vScale);
    }
    uv1.needsUpdate = true;
  }
  return geo;
}

/**
 * Builds a precision beveled rectangular-section structural girder ring via LatheGeometry
 * so metallic edges catch realistic environment speculars instead of looking like plastic torus tubes.
 */
function buildChamferedRingGeo(
  innerR: number,
  outerR: number,
  halfH: number,
  chamfer: number,
  radialSegs: number,
  phiStart = 0,
  phiLength = Math.PI * 2
): THREE.LatheGeometry {
  const ch = Math.min(chamfer, (outerR - innerR) * 0.3, halfH * 0.45);
  const pts = [
    new THREE.Vector2(innerR + ch, -halfH),
    new THREE.Vector2(outerR - ch, -halfH),
    new THREE.Vector2(outerR, -halfH + ch),
    new THREE.Vector2(outerR, halfH - ch),
    new THREE.Vector2(outerR - ch, halfH),
    new THREE.Vector2(innerR + ch, halfH),
    new THREE.Vector2(innerR, halfH - ch),
    new THREE.Vector2(innerR, -halfH + ch),
    new THREE.Vector2(innerR + ch, -halfH),
  ];
  return ensureUv1(new THREE.LatheGeometry(pts, radialSegs, phiStart, phiLength));
}

function loadShowcaseImage(src: string): HTMLImageElement {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  return img;
}

/**
 * Draws an image preserving true natural aspect ratio inside a rectangular viewport
 * with optional smooth Ken Burns motion (never stretches 16:9 onto a wide billboard).
 */
function drawAspectFitCard(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  zoom: number,
  panX: number,
  alpha: number
) {
  if (!img.complete || img.naturalWidth === 0 || alpha <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.roundRect(rx, ry, rw, rh, 10);
  ctx.clip();

  const imgAspect = img.naturalWidth / img.naturalHeight;
  const dstAspect = rw / rh;
  let drawW = rw;
  let drawH = rh;
  if (imgAspect > dstAspect) {
    drawH = rh;
    drawW = rh * imgAspect;
  } else {
    drawW = rw;
    drawH = rw / imgAspect;
  }
  drawW *= zoom;
  drawH *= zoom;
  const dx = rx + (rw - drawW) * 0.5 + panX;
  const dy = ry + (rh - drawH) * 0.5;
  ctx.drawImage(img, dx, dy, drawW, drawH);

  // Subtle dark border & inner studio vignette
  const vig = ctx.createLinearGradient(rx, ry, rx, ry + rh);
  vig.addColorStop(0, 'rgba(5, 8, 15, 0.22)');
  vig.addColorStop(0.75, 'rgba(5, 8, 15, 0.04)');
  vig.addColorStop(1, 'rgba(5, 8, 15, 0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(rx, ry, rw, rh);
  ctx.restore();
}

function createTechStencilTexture(code: string, subtitle: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 144;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b222e';
  ctx.fillRect(0, 0, 512, 144);
  ctx.strokeStyle = 'rgba(130, 154, 188, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 500, 132);

  ctx.fillStyle = '#dce5f4';
  ctx.font = '800 50px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 256, 54);

  ctx.fillStyle = '#82b4f2';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 256, 106);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSeaMistSprite(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(182, 206, 232, 0.28)');
  g.addColorStop(0.5, 'rgba(126, 156, 192, 0.11)');
  g.addColorStop(1, 'rgba(60, 82, 112, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createMushiromCinemaStation(
  zone: WorldZone,
  options: OceanStationOptions
): OceanStation {
  let quality: GraphicsQuality = options.quality;
  const isMobile = options.isMobile;

  // Massive ~3x spatial layout: landing apron spans frontward facing spawn, citadel anchored behind
  const [zx, , zz] = zone.position;
  const lenXZ = Math.hypot(zx, zz) || 1;
  const outX = zx / lenXZ;
  const outZ = zz / lenXZ;

  const dockCenterX = zx - outX * 16.5;
  const dockCenterZ = zz - outZ * 16.5;
  const citadelCenterX = zx + outX * 16.0;
  const citadelCenterZ = zz + outZ * 16.0;

  const toDockX = dockCenterX - citadelCenterX;
  const toDockZ = dockCenterZ - citadelCenterZ;
  const dockLocalZ = Math.hypot(toDockX, toDockZ); // 32.5m separation cleanly linking apron rim (13.8m) to citadel front (18.7m)
  const facingYaw = Math.atan2(toDockX, toDockZ);
  const spawnYaw = Math.atan2(citadelCenterX - dockCenterX, citadelCenterZ - dockCenterZ);

  const root = new THREE.Group();
  root.name = 'station-mushirom-cinema';
  root.position.set(citadelCenterX, WATER_LEVEL, citadelCenterZ);
  root.rotation.y = facingYaw;

  const metalPbr = createAerospaceMetalPbrSuite(1);
  const padPbr = createCinemaLandingPadPbrSuite();
  const bayStencilTex = createTechStencilTexture('Project 1', 'Video streaming Platform');
  const seaMistTex = createSeaMistSprite();

  const disposableTex: THREE.Texture[] = [
    metalPbr.albedoTitaniumMap,
    metalPbr.albedoGunmetalMap,
    metalPbr.normalMap,
    metalPbr.roughnessMap,
    metalPbr.aoMap,
    padPbr.map,
    padPbr.normalMap,
    padPbr.roughnessMap,
    bayStencilTex,
    seaMistTex,
  ];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ensureUv1(g);
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // =========================================================================
  // 1. PHOTOREALISTIC AEROSPACE PBR METALS & REINFORCED GLASS PALETTE
  // =========================================================================
  const brushedTitaniumMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: metalPbr.albedoTitaniumMap,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughnessMap: metalPbr.roughnessMap,
      aoMap: metalPbr.aoMap,
      aoMapIntensity: 0.72,
      metalness: 0.76,
      roughness: 0.86,
      envMapIntensity: 1.08,
    })
  );

  const anodizedGunmetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: metalPbr.albedoGunmetalMap,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: metalPbr.roughnessMap,
      aoMap: metalPbr.aoMap,
      aoMapIntensity: 0.78,
      metalness: 0.68,
      roughness: 0.92,
      envMapIntensity: 0.94,
    })
  );

  const reinforcedSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c687c,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: metalPbr.roughnessMap,
      aoMap: metalPbr.aoMap,
      aoMapIntensity: 0.65,
      metalness: 0.84,
      roughness: 0.8,
      envMapIntensity: 1.14,
    })
  );

  const carbonCompositeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161b24,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: metalPbr.roughnessMap,
      aoMap: metalPbr.aoMap,
      aoMapIntensity: 0.8,
      metalness: 0.24,
      roughness: 1.0,
      envMapIntensity: 0.76,
    })
  );

  const darkGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0a1624,
      metalness: 0.14,
      roughness: 0.08,
      transparent: true,
      opacity: 0.72,
      envMapIntensity: 1.45,
    })
  );

  const apronDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: padPbr.map,
      normalMap: padPbr.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: padPbr.roughnessMap,
      metalness: 0.22,
      roughness: 0.94,
      envMapIntensity: 0.78,
    })
  );

  // Restrained architectural illumination materials (warm industrial, neutral service, subtle cobalt/violet)
  const warmInteriorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe4c2,
      emissive: 0xd19456,
      emissiveIntensity: 0.76,
      roughness: 0.42,
    })
  );

  const neutralMaintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe6f6,
      emissive: 0x7c9ec9,
      emissiveIntensity: 0.62,
      roughness: 0.35,
    })
  );

  const cobaltAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x62b4ff,
      emissive: 0x2270d8,
      emissiveIntensity: 0.82,
      roughness: 0.3,
      metalness: 0.25,
    })
  );

  const violetAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9f7cff,
      emissive: 0x5c32d4,
      emissiveIntensity: 0.78,
      roughness: 0.3,
      metalness: 0.25,
    })
  );

  const subseaDischargeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5bc2f5,
      emissive: 0x1678cf,
      emissiveIntensity: 0.92,
      roughness: 0.35,
    })
  );

  const aviationRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff6284,
      emissive: 0xd91a45,
      emissiveIntensity: 1.4,
      roughness: 0.22,
    })
  );

  const dummy = new THREE.Object3D();
  const pylons: StationPylon[] = [];
  const cosYaw = Math.cos(facingYaw);
  const sinYaw = Math.sin(facingYaw);
  const localXZToWorld = (lx: number, lz: number) => ({
    x: citadelCenterX + lx * cosYaw + lz * sinYaw,
    z: citadelCenterZ - lx * sinYaw + lz * cosYaw,
  });

  const cylSegs = quality === 'low' ? 32 : 48;

  // =========================================================================
  // 2. LOWER SECTION: HEAVY MARINE FOUNDATION, BUTTRESSES & VENTILATION BAYS
  // =========================================================================
  // Deep submerged foundation caisson anchoring citadel into ocean floor
  const mainCaisson = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(18.6, 20.6, 5.2, cylSegs)),
    carbonCompositeMat
  );
  mainCaisson.position.y = -0.8;
  mainCaisson.receiveShadow = true;
  root.add(mainCaisson);
  pylons.push({ ...localXZToWorld(0, 0), radius: 19.6 });

  // Lower beveled titanium skirt armor hollowed around front +Z hangar wedge (thetaStart = 0.54)
  const lowerDrum = new THREE.Mesh(
    scaleGeoUvs(
      trackGeo(new THREE.CylinderGeometry(18.2, 19.0, 6.8, cylSegs, 1, false, 0.54, Math.PI * 2 - 1.08)),
      16,
      1.1
    ),
    anodizedGunmetalMat
  );
  lowerDrum.position.y = 5.0;
  lowerDrum.castShadow = true;
  lowerDrum.receiveShadow = true;
  root.add(lowerDrum);

  // Heavy beveled waist collar ring & perimeter maintenance catwalk deck (notched open cleanly across front hangar)
  const catwalkDeck = new THREE.Mesh(
    buildChamferedRingGeo(18.8, 20.6, 0.28, 0.08, cylSegs, 0.54, Math.PI * 2 - 1.08),
    brushedTitaniumMat
  );
  catwalkDeck.position.y = 3.85;
  catwalkDeck.receiveShadow = true;
  root.add(catwalkDeck);

  // 20 Instanced Sloping Armor Buttresses, Bolt Gussets & Cooling Intake Louver Bays
  const BUTT_COUNT = 20;
  const buttressGeo = trackGeo(new THREE.BoxGeometry(1.15, 6.4, 2.35));
  const buttresses = new THREE.InstancedMesh(buttressGeo, brushedTitaniumMat, BUTT_COUNT);
  buttresses.castShadow = true;
  buttresses.receiveShadow = true;
  buttresses.frustumCulled = false;

  const ventBoxGeo = trackGeo(new THREE.BoxGeometry(2.1, 2.2, 0.75));
  const ventBays = new THREE.InstancedMesh(ventBoxGeo, anodizedGunmetalMat, BUTT_COUNT);
  ventBays.frustumCulled = false;

  const catPostGeo = trackGeo(new THREE.BoxGeometry(0.1, 1.05, 0.1));
  const RAIL_POSTS = 40;
  const railPosts = new THREE.InstancedMesh(catPostGeo, reinforcedSteelMat, RAIL_POSTS);
  railPosts.frustumCulled = false;

  for (let i = 0; i < BUTT_COUNT; i++) {
    const a = (i / BUTT_COUNT) * Math.PI * 2;
    const fx = Math.sin(a) * 18.85;
    const fz = Math.cos(a) * 18.85;
    const frontAng = Math.abs(Math.atan2(fx, fz));
    if (frontAng < 0.44) {
      dummy.scale.set(0, 0, 0);
    } else {
      dummy.position.set(fx, 4.9, fz);
      dummy.rotation.set(-0.14, a, 0);
      dummy.scale.set(1, 1, 1);
    }
    dummy.updateMatrix();
    buttresses.setMatrixAt(i, dummy.matrix);

    const vx = Math.sin(a + Math.PI / BUTT_COUNT) * 18.45;
    const vz = Math.cos(a + Math.PI / BUTT_COUNT) * 18.45;
    const vFront = Math.abs(Math.atan2(vx, vz));
    if (vFront < 0.48) {
      dummy.scale.set(0, 0, 0);
    } else {
      dummy.position.set(vx, 6.1, vz);
      dummy.rotation.set(0, a + Math.PI / BUTT_COUNT, 0);
      dummy.scale.set(1, 1, 1);
    }
    dummy.updateMatrix();
    ventBays.setMatrixAt(i, dummy.matrix);
  }
  buttresses.instanceMatrix.needsUpdate = true;
  ventBays.instanceMatrix.needsUpdate = true;
  root.add(buttresses, ventBays);

  for (let i = 0; i < RAIL_POSTS; i++) {
    const a = (i / RAIL_POSTS) * Math.PI * 2;
    const rx = Math.sin(a) * 20.35;
    const rz = Math.cos(a) * 20.35;
    if (Math.abs(Math.atan2(rx, rz)) < 0.44) {
      dummy.scale.set(0, 0, 0);
    } else {
      dummy.position.set(rx, 4.6, rz);
      dummy.rotation.set(0, a, 0);
      dummy.scale.set(1, 1, 1);
    }
    dummy.updateMatrix();
    railPosts.setMatrixAt(i, dummy.matrix);
  }
  railPosts.instanceMatrix.needsUpdate = true;
  root.add(railPosts);

  // External Mechanical Pipe Manifolds & High-Voltage Conduit Runs around lower hull
  [-1, 1].forEach((side) => {
    for (let p = 0; p < 2; p++) {
      const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 18.5, 2.2 + p * 0.65, -2.0),
        new THREE.Vector3(side * 18.8, 3.8 + p * 0.5, -10.5),
        new THREE.Vector3(side * 12.2, 6.8 + p * 0.4, -15.4),
      ]);
      root.add(
        new THREE.Mesh(
          trackGeo(new THREE.TubeGeometry(pipeCurve, 14, 0.22, 8, false)),
          reinforcedSteelMat
        )
      );
    }
  });

  // =========================================================================
  // 3. SPACIOUS 3D HANGAR INTERIOR (16M WIDE x 6.7M TALL x 19M DEEP) & SLIDING DOORS
  // =========================================================================
  const hangarGroup = new THREE.Group();
  root.add(hangarGroup);

  const doorStatusMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd92648,
      emissive: 0xd92648,
      emissiveIntensity: 1.15,
      roughness: 0.28,
    })
  );

  const corridorLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe4c4,
      emissive: 0xd49a5c,
      emissiveIntensity: 0.12,
      roughness: 0.35,
    })
  );

  const floorGuideMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x52c8ff,
      emissive: 0x2692e8,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    })
  );

  // Heavy sloped armor portal piers & door-pocket housings flanking 16m-wide entrance
  ([-1, 1] as const).forEach((s) => {
    const cheekPier = new THREE.Mesh(
      scaleGeoUvs(trackGeo(new THREE.BoxGeometry(3.4, 7.6, 18.2)), 3, 1.2),
      brushedTitaniumMat
    );
    cheekPier.position.set(s * 9.8, 5.1, 12.6);
    cheekPier.castShadow = true;
    cheekPier.receiveShadow = true;
    hangarGroup.add(cheekPier);

    // Armored inner corridor side wall panels (localX = ±8.0m, z = +3..+21.5m)
    const innerWall = new THREE.Mesh(
      scaleGeoUvs(trackGeo(new THREE.BoxGeometry(0.45, 6.7, 18.8)), 4, 1.1),
      anodizedGunmetalMat
    );
    innerWall.position.set(s * 8.05, 5.0, 12.1);
    innerWall.receiveShadow = true;
    hangarGroup.add(innerWall);

    // Interior lateral elevated maintenance mezzanine + steel railing + conduit pipes
    const innerCatwalk = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.15, 0.32, 17.6)),
      reinforcedSteelMat
    );
    innerCatwalk.position.set(s * 7.35, 4.35, 11.8);
    hangarGroup.add(innerCatwalk);

    const wallPipe = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 17.4, 8)),
      brushedTitaniumMat
    );
    wallPipe.rotation.x = Math.PI / 2;
    wallPipe.position.set(s * 7.68, 2.75, 11.8);
    hangarGroup.add(wallPipe);

    // Recessed entrance status beacon jamb (switches Standby Red -> Clear Green/Cyan)
    const jambStatus = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 5.2, 0.28)),
      doorStatusMat
    );
    jambStatus.position.set(s * 8.02, 4.9, 21.65);
    hangarGroup.add(jambStatus);

    // Exterior door pocket track stabilizer housing
    const pocketHood = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(8.6, 7.1, 1.45)),
      carbonCompositeMat
    );
    pocketHood.position.set(s * 12.3, 5.0, 20.3);
    hangarGroup.add(pocketHood);
  });

  // Heavy Hangar Roof Deck + Exposed Door Overhead I-Beam Track + Technical Plaque ("BAY 02")
  const hangarLintel = new THREE.Mesh(
    scaleGeoUvs(trackGeo(new THREE.BoxGeometry(23.2, 1.55, 19.2)), 4, 2),
    anodizedGunmetalMat
  );
  hangarLintel.position.set(0, 8.95, 12.6);
  hangarLintel.castShadow = true;
  hangarGroup.add(hangarLintel);

  const overheadTrackBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(28.4, 0.62, 1.15)),
    reinforcedSteelMat
  );
  overheadTrackBeam.position.set(0, 8.22, 20.3);
  hangarGroup.add(overheadTrackBeam);

  const bayPlaque = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(5.6, 1.38)),
    trackMat(new THREE.MeshBasicMaterial({ map: bayStencilTex }))
  );
  bayPlaque.position.set(0, 8.92, 22.25);
  hangarGroup.add(bayPlaque);

  // 7 Heavy Interior Structural Portal Rib Arches, Recessed Lighting & Ceiling Exhaust Fans
  const ceilingFans: THREE.Object3D[] = [];
  for (let i = 0; i < 7; i++) {
    const pz = 4.5 + i * 2.55;
    const beam = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(16.0, 0.52, 0.68)),
      brushedTitaniumMat
    );
    beam.position.set(0, 8.05, pz);
    hangarGroup.add(beam);

    const lightBar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(12.8, 0.14, 0.28)),
      corridorLightMat
    );
    lightBar.position.set(0, 7.72, pz);
    hangarGroup.add(lightBar);

    if (i % 2 === 1) {
      const ventShroud = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(1.15, 1.25, 0.42, 12)),
        carbonCompositeMat
      );
      ventShroud.position.set(0, 8.15, pz - 1.25);
      hangarGroup.add(ventShroud);

      const fanRotor = new THREE.Group();
      fanRotor.position.set(0, 7.98, pz - 1.25);
      const bladeGeo = trackGeo(new THREE.BoxGeometry(1.9, 0.05, 0.24));
      const b1 = new THREE.Mesh(bladeGeo, reinforcedSteelMat);
      const b2 = new THREE.Mesh(bladeGeo, reinforcedSteelMat);
      b2.rotation.y = Math.PI / 2;
      fanRotor.add(b1, b2);
      hangarGroup.add(fanRotor);
      ceilingFans.push(fanRotor);
    }
  }

  // Deep Inner Armored Bulkhead Terminal Wall (localZ = +2.8m)
  const backBulkhead = new THREE.Mesh(
    scaleGeoUvs(trackGeo(new THREE.BoxGeometry(16.4, 6.8, 1.4)), 3, 1.2),
    carbonCompositeMat
  );
  backBulkhead.position.set(0, 5.0, 2.8);
  hangarGroup.add(backBulkhead);

  const terminalFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(9.6, 4.8, 0.55)),
    brushedTitaniumMat
  );
  terminalFrame.position.set(0, 4.5, 3.6);
  hangarGroup.add(terminalFrame);

  const terminalAirlockDoor = new THREE.Mesh(
    scaleGeoUvs(trackGeo(new THREE.BoxGeometry(7.6, 3.8, 0.32)), 2, 1),
    anodizedGunmetalMat
  );
  terminalAirlockDoor.position.set(0, 4.35, 3.86);
  hangarGroup.add(terminalAirlockDoor);

  const terminalCenterSeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 3.8, 0.36)),
    carbonCompositeMat
  );
  terminalCenterSeam.position.set(0, 4.35, 3.9);
  hangarGroup.add(terminalCenterSeam);

  [-3.2, 3.2].forEach((tx) => {
    const slot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.14, 2.8, 0.36)),
      doorStatusMat
    );
    slot.position.set(tx, 4.35, 3.9);
    hangarGroup.add(slot);
  });

  // Segmented Reinforced Interior Blast Deck Floor + 9 Flush Floor Guidance Strips
  const hangarFloor = new THREE.Mesh(
    scaleGeoUvs(trackGeo(new THREE.BoxGeometry(16.2, 0.48, 19.5)), 4, 4),
    anodizedGunmetalMat
  );
  hangarFloor.position.set(0, 1.46, 12.2);
  hangarFloor.receiveShadow = true;
  hangarGroup.add(hangarFloor);

  const floorGuideBars: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const gz = 19.8 - i * 1.85;
    const guideMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4db4f0,
        emissive: 0x1a72c8,
        emissiveIntensity: 0.14,
        roughness: 0.32,
      })
    );
    const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.014, 0.22)), guideMat);
    bar.position.set(0, 1.703, gz);
    hangarGroup.add(bar);
    floorGuideBars.push(bar);
  }
  // Anchor unused shared floorGuideMat to keep reference clean
  void floorGuideMat;

  // Two Heavy Split Sliding Armored Hangar Doors & Telescoping Hydraulic Actuators (z = +20.25m)
  const leftDoorGroup = new THREE.Group();
  leftDoorGroup.position.set(0, 0, 20.25);
  const rightDoorGroup = new THREE.Group();
  rightDoorGroup.position.set(0, 0, 20.25);
  hangarGroup.add(leftDoorGroup, rightDoorGroup);

  const doorPistonRods: { mesh: THREE.Mesh; side: -1 | 1 }[] = [];
  const doorLockBolts: { mesh: THREE.Mesh; side: -1 | 1 }[] = [];

  ([-1, 1] as const).forEach((s) => {
    const dGroup = s < 0 ? leftDoorGroup : rightDoorGroup;
    const leafW = 8.1;
    const centerOffX = s * (leafW * 0.5);

    // Main heavy titanium armor leaf body
    const slab = new THREE.Mesh(
      scaleGeoUvs(trackGeo(new THREE.BoxGeometry(leafW, 6.45, 0.78)), 2, 1.5),
      anodizedGunmetalMat
    );
    slab.position.set(centerOffX, 4.9, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    dGroup.add(slab);

    // Beveled diagonal X-bracing & perimeter steel frame ribs
    const outerFrame = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(leafW - 0.15, 0.55, 0.92)),
      brushedTitaniumMat
    );
    outerFrame.position.set(centerOffX, 7.85, 0);
    dGroup.add(outerFrame);

    const midGirder = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(leafW - 0.2, 0.72, 0.94)),
      brushedTitaniumMat
    );
    midGirder.position.set(centerOffX, 4.9, 0);
    dGroup.add(midGirder);

    const botSill = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(leafW - 0.15, 0.45, 0.92)),
      brushedTitaniumMat
    );
    botSill.position.set(centerOffX, 1.92, 0);
    dGroup.add(botSill);

    // Chamfered meeting edge interlock collar + subtle status strip near center seam
    const seamStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.14, 5.4, 0.88)),
      doorStatusMat
    );
    seamStrip.position.set(s * 0.22, 4.9, 0);
    dGroup.add(seamStrip);

    // Mechanical retractable locking bolt bar engaging center seam
    const lockBolt = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.95, 0.32, 1.02)),
      reinforcedSteelMat
    );
    lockBolt.position.set(s * 0.42, 4.9, 0);
    dGroup.add(lockBolt);
    doorLockBolts.push({ mesh: lockBolt, side: s });

    // Overhead exterior hydraulic drive cylinder & telescoping piston rod mounted at z = 20.3
    const cylHousing = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 5.6, 10)),
      carbonCompositeMat
    );
    cylHousing.rotation.z = Math.PI / 2;
    cylHousing.position.set(s * 11.4, 8.25, 20.85);
    hangarGroup.add(cylHousing);

    const rod = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 7.6, 10)),
      reinforcedSteelMat
    );
    rod.rotation.z = Math.PI / 2;
    rod.position.set(s * 6.8, 8.25, 20.85);
    hangarGroup.add(rod);
    doorPistonRods.push({ mesh: rod, side: s });
  });

  // =========================================================================
  // 4. MIDDLE SECTION: PANORAMIC OBSERVATION CONCOURSE + GIANT CURVED LED DISPLAY
  // =========================================================================
  // Illuminated interior concourse decks (localY = 8.8 .. 10.6m) behind dark architectural glass
  const concourseBack = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(17.2, 17.2, 1.7, cylSegs)),
    carbonCompositeMat
  );
  concourseBack.position.y = 9.65;
  root.add(concourseBack);

  const concourseCeilingGlow = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(17.9, 17.9, 0.45, cylSegs)),
    warmInteriorMat
  );
  concourseCeilingGlow.position.y = 10.22;
  root.add(concourseCeilingGlow);

  const concourseFloorGlow = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(17.9, 17.9, 0.42, cylSegs)),
    neutralMaintMat
  );
  concourseFloorGlow.position.y = 9.05;
  root.add(concourseFloorGlow);

  const concourseGlass = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(18.55, 18.55, 1.75, cylSegs, 1, true)),
    darkGlassMat
  );
  concourseGlass.position.y = 9.65;
  root.add(concourseGlass);

  // 36 Vertical Titanium Window Mullions around panoramic gallery
  const MULLION_COUNT = 36;
  const mullionGeo = trackGeo(new THREE.BoxGeometry(0.28, 1.88, 0.45));
  const mullions = new THREE.InstancedMesh(mullionGeo, brushedTitaniumMat, MULLION_COUNT);
  mullions.frustumCulled = false;
  for (let i = 0; i < MULLION_COUNT; i++) {
    const a = (i / MULLION_COUNT) * Math.PI * 2;
    dummy.position.set(Math.sin(a) * 18.65, 9.65, Math.cos(a) * 18.65);
    dummy.rotation.set(0, a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mullions.setMatrixAt(i, dummy.matrix);
  }
  mullions.instanceMatrix.needsUpdate = true;
  root.add(mullions);

  // Beveled Lower Screen Sill Collar & Cantilevered Steel Support Outrigger Struts (localY = 10.65m)
  const lowerSillCollar = new THREE.Mesh(
    buildChamferedRingGeo(17.6, 19.65, 0.38, 0.12, cylSegs),
    brushedTitaniumMat
  );
  lowerSillCollar.position.y = 10.72;
  lowerSillCollar.castShadow = true;
  root.add(lowerSillCollar);

  const SILL_STRUT_COUNT = 16;
  const sillStrutGeo = trackGeo(new THREE.BoxGeometry(0.42, 1.85, 1.15));
  const sillStruts = new THREE.InstancedMesh(sillStrutGeo, reinforcedSteelMat, SILL_STRUT_COUNT);
  sillStruts.frustumCulled = false;
  for (let i = 0; i < SILL_STRUT_COUNT; i++) {
    const a = (i / SILL_STRUT_COUNT) * Math.PI * 2;
    dummy.position.set(Math.sin(a) * 18.9, 9.9, Math.cos(a) * 18.9);
    dummy.rotation.set(-0.32, a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sillStruts.setMatrixAt(i, dummy.matrix);
  }
  sillStruts.instanceMatrix.needsUpdate = true;
  root.add(sillStruts);

  // Main Structural Cinema Drum behind LED megascreen (localY = 11.0 .. 18.2m)
  const screenCoreDrum = new THREE.Mesh(
    scaleGeoUvs(trackGeo(new THREE.CylinderGeometry(18.1, 18.4, 7.5, cylSegs)), 15, 1.15),
    anodizedGunmetalMat
  );
  screenCoreDrum.position.y = 14.55;
  screenCoreDrum.castShadow = true;
  screenCoreDrum.receiveShadow = true;
  root.add(screenCoreDrum);

  // Rear structural heatsink fins around back half of cinema drum
  const REAR_FINS = 14;
  const finGeo = trackGeo(new THREE.BoxGeometry(0.35, 6.2, 1.25));
  const rearFins = new THREE.InstancedMesh(finGeo, brushedTitaniumMat, REAR_FINS);
  rearFins.frustumCulled = false;
  for (let i = 0; i < REAR_FINS; i++) {
    const a = Math.PI * 0.45 + (i / (REAR_FINS - 1)) * (Math.PI * 1.1);
    dummy.position.set(Math.sin(a) * 18.6, 14.55, Math.cos(a) * 18.6);
    dummy.rotation.set(0, a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    rearFins.setMatrixAt(i, dummy.matrix);
  }
  rearFins.instanceMatrix.needsUpdate = true;
  root.add(rearFins);

  // Massive Curved Panoramic LED Megascreen (radius = 18.75m, height = 6.95m, 122° arc ≈ 40m span!)
  const SCREEN_ARC = Math.PI * 0.68;
  const SCREEN_R = 18.75;
  const SCREEN_H = 6.95;

  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 2048;
  screenCanvas.height = 512;
  const sCtx = screenCanvas.getContext('2d')!;
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.minFilter = THREE.LinearFilter;
  screenTex.magFilter = THREE.LinearFilter;
  screenTex.anisotropy = 4;
  disposableTex.push(screenTex);

  const imgCinema = loadShowcaseImage('/mushirom/showcase-cinema.jpg');
  const imgPlatform = loadShowcaseImage('/mushirom/showcase-platform.jpg');

  const ledScreenMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: screenTex },
        uTime: { value: 0 },
        uPower: { value: 0.35 },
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
        uniform sampler2D uMap;
        uniform float uTime;
        uniform float uPower;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDirV;

        void main() {
          vec3 tex = texture2D(uMap, vUv).rgb;
          // Crisp modular micro-LED cabinet seams (32 columns x 8 rows) + subpixel louver pitch
          vec2 cabGrid = abs(fract(vUv * vec2(32.0, 8.0)) - 0.5);
          float cabinetSeam = smoothstep(0.478, 0.496, max(cabGrid.x, cabGrid.y)) * 0.18;
          float scan = 0.95 + 0.05 * sin(vUv.y * 540.0 + uTime * 1.5);
          float pixelPitch = 0.96 + 0.04 * sin(vUv.x * 1600.0);

          // Physical tempered protective anti-glare glass reflection at grazing angles
          float ndotv = clamp(abs(dot(normalize(vNormalV), normalize(vViewDirV))), 0.0, 1.0);
          float fresnel = pow(1.0 - ndotv, 3.2) * 0.16;
          vec3 skyGlint = vec3(0.22, 0.34, 0.56) * fresnel;

          // Bezel recess border along perimeter
          float edgePad = smoothstep(0.0, 0.016, vUv.x) * smoothstep(1.0, 0.984, vUv.x)
                        * smoothstep(0.0, 0.032, vUv.y) * smoothstep(1.0, 0.968, vUv.y);

          float lum = mix(0.42, 1.04, uPower);
          vec3 finalCol = tex * lum * scan * pixelPitch * (1.0 - cabinetSeam) * edgePad + skyGlint;
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    })
  );

  const ledScreenGeo = trackGeo(
    new THREE.CylinderGeometry(
      SCREEN_R,
      SCREEN_R,
      SCREEN_H,
      quality === 'low' ? 40 : 64,
      1,
      true,
      -SCREEN_ARC * 0.5,
      SCREEN_ARC
    )
  );
  const ledScreenMesh = new THREE.Mesh(ledScreenGeo, ledScreenMat);
  ledScreenMesh.position.y = 14.55;
  ledScreenMesh.userData = { zone };
  root.add(ledScreenMesh);

  // Heavy End Framing Bezel Piers & Mechanical Anchors framing screen arc left & right
  ([-1, 1] as const).forEach((s) => {
    const endAng = s * SCREEN_ARC * 0.5;
    const endPier = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.1, 7.6, 1.35)),
      brushedTitaniumMat
    );
    endPier.position.set(
      Math.sin(endAng) * (SCREEN_R + 0.15),
      14.55,
      Math.cos(endAng) * (SCREEN_R + 0.15)
    );
    endPier.rotation.y = endAng;
    endPier.castShadow = true;
    root.add(endPier);
  });

  // Upper Armor Canopy Hood protecting the megascreen (localY = 18.35m)
  const upperScreenBrow = new THREE.Mesh(
    buildChamferedRingGeo(17.5, 20.1, 0.52, 0.16, cylSegs),
    brushedTitaniumMat
  );
  upperScreenBrow.position.y = 18.42;
  upperScreenBrow.castShadow = true;
  root.add(upperScreenBrow);

  // =========================================================================
  // 5. UPPER SECTION: LAYERED ARMOR DOME, CHILLER PLANT & TWIN PROJECTION SPIRES
  // =========================================================================
  const upperDrum = new THREE.Mesh(
    scaleGeoUvs(trackGeo(new THREE.CylinderGeometry(14.5, 17.6, 3.2, cylSegs)), 14, 0.65),
    anodizedGunmetalMat
  );
  upperDrum.position.y = 20.5;
  upperDrum.castShadow = true;
  upperDrum.receiveShadow = true;
  root.add(upperDrum);

  const upperDeckPlate = new THREE.Mesh(
    scaleGeoUvs(buildChamferedRingGeo(9.5, 15.2, 0.38, 0.1, cylSegs), 12, 0.5),
    brushedTitaniumMat
  );
  upperDeckPlate.position.y = 22.3;
  root.add(upperDeckPlate);

  const observatoryCap = new THREE.Mesh(
    scaleGeoUvs(trackGeo(new THREE.CylinderGeometry(6.8, 10.8, 3.6, cylSegs)), 8, 0.7),
    brushedTitaniumMat
  );
  observatoryCap.position.y = 24.4;
  observatoryCap.castShadow = true;
  root.add(observatoryCap);

  const apexTurret = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.2, 5.2, 2.2, 24)),
    anodizedGunmetalMat
  );
  apexTurret.position.y = 27.1;
  apexTurret.castShadow = true;
  root.add(apexTurret);

  // Rooftop HVAC heat-exchangers & twin vertical antenna arrays (peaking ~36m!)
  const beaconPositions: THREE.Vector3[] = [];
  [-2.1, 2.1].forEach((ax, idx) => {
    const chiller = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.6, 1.25, 3.2)),
      anodizedGunmetalMat
    );
    chiller.position.set(ax * 2.2, 23.1, -2.5);
    chiller.castShadow = true;
    root.add(chiller);

    const mastH = idx === 0 ? 8.2 : 6.4;
    const mastBase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.42, mastH, 10)),
      reinforcedSteelMat
    );
    mastBase.position.set(ax * 0.65, 28.0 + mastH * 0.5, -0.6);
    root.add(mastBase);
    beaconPositions.push(new THREE.Vector3(ax * 0.65, 28.2 + mastH, -0.6));
  });

  // =========================================================================
  // 6. THREE INDEPENDENT ENGINEERED ROTATING MECHANICAL RING SYSTEMS
  // =========================================================================
  const staticBearingMounts: THREE.Vector3[] = [];

  // RING 1: Equatorial Precision Drive Ring (R = 21.0m, localY = 19.2m, safely above screen & inside outer towers)
  const ring1Pivot = new THREE.Group();
  ring1Pivot.position.y = 19.2;
  root.add(ring1Pivot);

  ring1Pivot.add(new THREE.Mesh(scaleGeoUvs(buildChamferedRingGeo(20.3, 21.7, 0.55, 0.12, 48), 18, 0.6), anodizedGunmetalMat));
  ring1Pivot.add(new THREE.Mesh(scaleGeoUvs(buildChamferedRingGeo(19.95, 20.32, 0.28, 0.05, 48), 18, 0.4), reinforcedSteelMat));

  const R1_SEGS = 36;
  const r1ArmorGeo = trackGeo(new THREE.BoxGeometry(2.35, 0.85, 0.62));
  const r1Armors = new THREE.InstancedMesh(r1ArmorGeo, brushedTitaniumMat, R1_SEGS);
  const r1RollGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.72, 8));
  const r1Rollers = new THREE.InstancedMesh(r1RollGeo, reinforcedSteelMat, R1_SEGS);
  r1Armors.frustumCulled = false;
  r1Rollers.frustumCulled = false;

  for (let i = 0; i < R1_SEGS; i++) {
    const a = (i / R1_SEGS) * Math.PI * 2;
    dummy.position.set(Math.sin(a) * 21.65, 0, Math.cos(a) * 21.65);
    dummy.rotation.set(0, a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    r1Armors.setMatrixAt(i, dummy.matrix);

    dummy.position.set(Math.sin(a) * 20.1, 0, Math.cos(a) * 20.1);
    dummy.rotation.set(0, a, 0);
    dummy.updateMatrix();
    r1Rollers.setMatrixAt(i, dummy.matrix);
  }
  r1Armors.instanceMatrix.needsUpdate = true;
  r1Rollers.instanceMatrix.needsUpdate = true;
  ring1Pivot.add(r1Armors, r1Rollers);

  // Static drive motor & clamping bearing housings anchored on Citadel collar cradling Ring 1
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const drivePod = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.4, 1.35, 2.2)),
      carbonCompositeMat
    );
    drivePod.position.set(Math.sin(a) * 19.35, 19.05, Math.cos(a) * 19.35);
    drivePod.rotation.y = a;
    root.add(drivePod);
  }

  // RING 2: Colossal Inclined Outer Gyro Ring (R = 29.8m, pitched up front to clear screen & outer towers!)
  const ring2Mount = new THREE.Group();
  ring2Mount.position.set(0, 18.6, -1.0);
  ring2Mount.rotation.x = -0.23; // Front +Z climbs cleanly to ~25.4m ABOVE the 18m megascreen!
  ring2Mount.rotation.z = -0.17;
  root.add(ring2Mount);

  const ring2Pivot = new THREE.Group();
  ring2Mount.add(ring2Pivot);

  // Dual heavy box-girder frame rails (inner & outer concentric steel hoops + cross truss web)
  ring2Mount.updateMatrix();
  ring2Pivot.add(new THREE.Mesh(scaleGeoUvs(buildChamferedRingGeo(28.4, 29.15, 0.72, 0.14, 64), 26, 0.7), anodizedGunmetalMat));
  ring2Pivot.add(new THREE.Mesh(scaleGeoUvs(buildChamferedRingGeo(30.35, 31.15, 0.72, 0.14, 64), 28, 0.7), anodizedGunmetalMat));

  const R2_SEGS = 48;
  const r2WebGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.85, 1.55));
  const r2Webs = new THREE.InstancedMesh(r2WebGeo, reinforcedSteelMat, R2_SEGS);
  r2Webs.frustumCulled = false;

  const r2PlateGeo = trackGeo(new THREE.BoxGeometry(2.95, 1.18, 0.72));
  const r2Plates = new THREE.InstancedMesh(r2PlateGeo, brushedTitaniumMat, R2_SEGS / 2);
  r2Plates.castShadow = true;
  r2Plates.frustumCulled = false;

  const r2SlotGeo = trackGeo(new THREE.BoxGeometry(1.6, 0.14, 0.16));
  const r2BlueLights = new THREE.InstancedMesh(r2SlotGeo, cobaltAccentMat, 12);
  const r2VioletLights = new THREE.InstancedMesh(r2SlotGeo, violetAccentMat, 12);
  r2BlueLights.frustumCulled = false;
  r2VioletLights.frustumCulled = false;

  for (let i = 0; i < R2_SEGS; i++) {
    const a = (i / R2_SEGS) * Math.PI * 2;
    dummy.position.set(Math.sin(a) * 29.75, 0, Math.cos(a) * 29.75);
    dummy.rotation.set(0, a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    r2Webs.setMatrixAt(i, dummy.matrix);

    if (i % 2 === 0) {
      dummy.position.set(Math.sin(a) * 31.1, 0, Math.cos(a) * 31.1);
      dummy.rotation.set(0, a, 0);
      dummy.updateMatrix();
      r2Plates.setMatrixAt(i / 2, dummy.matrix);
    }

    if (i % 4 === 0) {
      dummy.position.set(Math.sin(a) * 31.48, 0.12, Math.cos(a) * 31.48);
      dummy.rotation.set(0, a, 0);
      dummy.updateMatrix();
      r2BlueLights.setMatrixAt(i / 4, dummy.matrix);
    } else if (i % 4 === 2) {
      dummy.position.set(Math.sin(a) * 31.48, -0.12, Math.cos(a) * 31.48);
      dummy.rotation.set(0, a, 0);
      dummy.updateMatrix();
      r2VioletLights.setMatrixAt((i - 2) / 4, dummy.matrix);
    }
  }
  r2Webs.instanceMatrix.needsUpdate = true;
  r2Plates.instanceMatrix.needsUpdate = true;
  r2BlueLights.instanceMatrix.needsUpdate = true;
  r2VioletLights.instanceMatrix.needsUpdate = true;
  ring2Pivot.add(r2Webs, r2Plates, r2BlueLights, r2VioletLights);

  // RING 3: Upper Roof Telemetry & Radiator Stabilization Wheel (R = 13.0m at localY = 24.4m)
  const ring3Pivot = new THREE.Group();
  ring3Pivot.position.y = 24.4;
  root.add(ring3Pivot);

  ring3Pivot.add(new THREE.Mesh(buildChamferedRingGeo(12.2, 13.4, 0.42, 0.09, 40), brushedTitaniumMat));
  const R3_SEGS = 24;
  const r3FinGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.95, 0.95));
  const r3Fins = new THREE.InstancedMesh(r3FinGeo, anodizedGunmetalMat, R3_SEGS);
  r3Fins.frustumCulled = false;
  for (let i = 0; i < R3_SEGS; i++) {
    const a = (i / R3_SEGS) * Math.PI * 2;
    dummy.position.set(Math.sin(a) * 13.5, 0, Math.cos(a) * 13.5);
    dummy.rotation.set(0, a + 0.22, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    r3Fins.setMatrixAt(i, dummy.matrix);
  }
  r3Fins.instanceMatrix.needsUpdate = true;
  ring3Pivot.add(r3Fins);

  // =========================================================================
  // 7. FLANKING GANTRY TOWERS, RING BEARING TRUNNIONS & LEFT SKYWAY VIADUCT
  // =========================================================================
  const outerPiers: { x: number; z: number; r: number; towerH: number; isSkyway?: boolean }[] = [
    { x: -38.5, z: 4.5, r: 2.6, towerH: 8.5, isSkyway: true }, // Far-left viaduct ocean pier
    { x: -24.5, z: -4.2, r: 2.8, towerH: 27.5 },                // West brutalist elevator & gyro gantry tower
    { x: 25.4, z: -3.6, r: 3.1, towerH: 31.0 },                 // East primary relay & gyro bearing tower
  ];

  outerPiers.forEach((p) => {
    const wp = localXZToWorld(p.x, p.z);
    pylons.push({ x: wp.x, z: wp.z, radius: p.r });

    const caisson = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(p.r * 0.96, p.r * 1.24, 4.6, 16)),
      carbonCompositeMat
    );
    caisson.position.set(p.x, -0.45, p.z);
    caisson.receiveShadow = true;
    root.add(caisson);

    // Subtle underwater cyan-blue discharge vents below outer caissons
    const subCollar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(p.r * 0.9, p.r * 0.78, 0.55, 16)),
      subseaDischargeMat
    );
    subCollar.position.set(p.x, 0.12, p.z);
    root.add(subCollar);

    const pierDeck = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(p.r * 1.12, p.r * 1.02, 1.15, 16)),
      brushedTitaniumMat
    );
    pierDeck.position.set(p.x, 2.25, p.z);
    pierDeck.castShadow = true;
    root.add(pierDeck);

    if (p.towerH > 12) {
      // Heavy multi-tier vertical gantry column with exposed external skeletal steel trusses
      const colW = p.r * 1.15;
      const coreShaft = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(colW, p.towerH, colW * 1.2)),
        anodizedGunmetalMat
      );
      coreShaft.position.set(p.x, 2.6 + p.towerH * 0.5, p.z);
      coreShaft.castShadow = true;
      coreShaft.receiveShadow = true;
      root.add(coreShaft);

      // 4 External corner skeletal steel truss legs + diagonal cross ties
      const legOffsets = [
        [-colW * 0.56, -colW * 0.64],
        [colW * 0.56, -colW * 0.64],
        [-colW * 0.56, colW * 0.64],
        [colW * 0.56, colW * 0.64],
      ];
      legOffsets.forEach(([ox, oz]) => {
        const leg = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.18, 0.24, p.towerH, 8)),
          reinforcedSteelMat
        );
        leg.position.set(p.x + ox, 2.6 + p.towerH * 0.5, p.z + oz);
        root.add(leg);
      });

      // Illuminated vertical service compartments & elevator observation slits
      for (let w = 0; w < 6; w++) {
        const slot = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(colW * 0.66, 0.42, colW * 1.24)),
          w % 2 === 0 ? warmInteriorMat : neutralMaintMat
        );
        slot.position.set(p.x, 7.5 + w * 3.4, p.z);
        root.add(slot);
      }

      // Heavy radial steel bridge strut tying gantry tower directly into citadel mid hull (y = 14.5m)
      const bridgeIn = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.1, 1.35, 7.6)),
        brushedTitaniumMat
      );
      const aToCenter = Math.atan2(-p.x, -p.z);
      bridgeIn.position.set(p.x * 0.82, 13.8, p.z * 0.82);
      bridgeIn.rotation.y = aToCenter;
      bridgeIn.castShadow = true;
      root.add(bridgeIn);

      // Articulated Ring 2 Gimbal Bearing Trunnion Arm extending outward to grasp Ring 2 accurately!
      const radialLen = Math.hypot(p.x, p.z) || 1;
      const ux = p.x / radialLen;
      const uz = p.z / radialLen;
      const armB = new THREE.Vector3(ux * 28.35, 0, uz * 28.35).applyMatrix4(ring2Mount.matrix);
      const armA = new THREE.Vector3(p.x, Math.min(2.6 + p.towerH - 1.2, Math.max(8.5, armB.y)), p.z);
      const trunnionArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1, 1, 1)), reinforcedSteelMat);
      setMatrixBetween(trunnionArm, armA, armB, 1.25, 1.05);
      root.add(trunnionArm);

      const clampCollar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.2, 2.3, 2.5)),
        carbonCompositeMat
      );
      clampCollar.position.copy(armB);
      clampCollar.rotation.copy(ring2Mount.rotation);
      staticBearingMounts.push(armB);
      root.add(clampCollar);

      // Tower rooftop radar mast & aviation red warning beacon
      const mast = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.08, 0.24, 5.2, 8)),
        reinforcedSteelMat
      );
      mast.position.set(p.x, 2.6 + p.towerH + 2.6, p.z);
      root.add(mast);
      beaconPositions.push(new THREE.Vector3(p.x, 2.6 + p.towerH + 5.3, p.z));
    } else if (p.isSkyway) {
      // Multi-span structural steel skyway viaduct bridging left ocean pier into citadel catwalk (matching ref!)
      const spanA = new THREE.Vector3(p.x, 5.4, p.z);
      const spanB = new THREE.Vector3(-19.2, 5.4, 2.2);
      const spanLen = spanA.distanceTo(spanB);
      const viaductYaw = Math.atan2(spanB.x - spanA.x, spanB.z - spanA.z);

      const bridgeDeck = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.8, 0.65, spanLen + 1.5)),
        anodizedGunmetalMat
      );
      bridgeDeck.position.copy(spanA).add(spanB).multiplyScalar(0.5);
      bridgeDeck.rotation.y = viaductYaw;
      bridgeDeck.castShadow = true;
      bridgeDeck.receiveShadow = true;
      root.add(bridgeDeck);

      // Industrial side truss girders + maintenance walkway light strip along skyway
      const sideGirder = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(4.1, 1.35, spanLen + 1.2)),
        brushedTitaniumMat
      );
      sideGirder.position.copy(bridgeDeck.position).add(new THREE.Vector3(0, 0.85, 0));
      sideGirder.rotation.y = viaductYaw;
      root.add(sideGirder);

      const bridgeLight = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 0.14, spanLen)),
        neutralMaintMat
      );
      bridgeLight.position.copy(bridgeDeck.position).add(new THREE.Vector3(0, -0.36, 2.02));
      bridgeLight.rotation.y = viaductYaw;
      root.add(bridgeLight);

      const bridgePierCap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(1.4, 1.85, 3.2, 12)),
        brushedTitaniumMat
      );
      bridgePierCap.position.set(p.x, 3.6, p.z);
      root.add(bridgePierCap);
    }
  });

  // Aviation strobe beacons instanced
  const beaconGeo = trackGeo(new THREE.SphereGeometry(0.24, 8, 8));
  const beaconsInst = new THREE.InstancedMesh(beaconGeo, aviationRedMat, beaconPositions.length);
  beaconPositions.forEach((bp, idx) => {
    dummy.position.copy(bp);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    beaconsInst.setMatrixAt(idx, dummy.matrix);
  });
  beaconsInst.instanceMatrix.needsUpdate = true;
  root.add(beaconsInst);

  // =========================================================================
  // 8. MASSIVE MULTI-LAYER CIRCULAR LANDING PLATFORM (27.6M DIAMETER!)
  // =========================================================================
  const dockGroup = new THREE.Group();
  dockGroup.position.set(0, 0, dockLocalZ);
  root.add(dockGroup);

  // 4 Heavy Submerged Pad Support Pilings (piercing into ocean waves)
  const padLegOffsets: [number, number][] = [
    [-8.8, -5.5],
    [8.8, -5.5],
    [-8.8, 6.5],
    [8.8, 6.5],
  ];
  padLegOffsets.forEach(([lx, lz], idx) => {
    if (idx < 2) {
      const wp = localXZToWorld(lx, dockLocalZ + lz);
      pylons.push({ x: wp.x, z: wp.z, radius: 1.55 });
    }
    const leg = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.15, 1.55, 3.6, 12)),
      carbonCompositeMat
    );
    leg.position.set(lx, -0.25, lz);
    leg.receiveShadow = true;
    dockGroup.add(leg);

    const legCap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.45, 1.25, 0.75, 12)),
      brushedTitaniumMat
    );
    legCap.position.set(lx, 0.95, lz);
    dockGroup.add(legCap);
  });

  // Thick multi-tier metallic deck foundation (surfaceY = WATER_LEVEL + 1.652)
  const dockSubHull = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(14.3, 12.6, 0.95, cylSegs)),
    carbonCompositeMat
  );
  dockSubHull.position.y = 0.88;
  dockSubHull.receiveShadow = true;
  dockGroup.add(dockSubHull);

  const dockArmorRim = new THREE.Mesh(
    buildChamferedRingGeo(13.6, 14.55, 0.34, 0.12, cylSegs, Math.PI + 0.56, Math.PI * 2 - 1.12),
    brushedTitaniumMat
  );
  dockArmorRim.position.y = 1.32;
  dockArmorRim.castShadow = true;
  dockGroup.add(dockArmorRim);

  const dockTopSurface = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(13.8, cylSegs)),
    apronDeckMat
  );
  dockTopSurface.rotation.x = -Math.PI / 2;
  dockTopSurface.position.y = 1.652;
  dockTopSurface.receiveShadow = true;
  dockGroup.add(dockTopSurface);

  // Mechanical structural neck connecting landing apron flush into 16m-wide Hangar Portico entrance
  const approachNeck = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(16.8, 1.15, 7.2)),
    anodizedGunmetalMat
  );
  approachNeck.position.set(0, 1.06, -13.6);
  approachNeck.receiveShadow = true;
  dockGroup.add(approachNeck);

  // 24 Inset Perimeter Landing Approach Guidance Pucks
  const PUCK_COUNT = 24;
  const puckGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.06, 8));
  const puckMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const puckLights = new THREE.InstancedMesh(puckGeo, puckMat, PUCK_COUNT);
  puckLights.frustumCulled = false;

  const cIdle = new THREE.Color(0x16283e);
  const cCobalt = new THREE.Color(0x3a9cff);
  const cViolet = new THREE.Color(0x8e52ff);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < PUCK_COUNT; i++) {
    const a = (i / PUCK_COUNT) * Math.PI * 2;
    const pz = Math.sin(a) * 13.15;
    if (pz < -10.8) {
      dummy.scale.set(0, 0, 0);
    } else {
      dummy.position.set(Math.cos(a) * 13.15, 1.68, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
    }
    dummy.updateMatrix();
    puckLights.setMatrixAt(i, dummy.matrix);
    puckLights.setColorAt(i, cIdle);
  }
  puckLights.instanceMatrix.needsUpdate = true;
  if (puckLights.instanceColor) puckLights.instanceColor.needsUpdate = true;
  dockGroup.add(puckLights);

  // =========================================================================
  // 9. SUBTLE SEA MIST NEAR LOWER FOUNDATION CAISSONS (LOD GATED)
  // =========================================================================
  const MIST_COUNT = isMobile ? 16 : 26;
  const mistPos = new Float32Array(MIST_COUNT * 3);
  const mistSeeds = Array.from({ length: MIST_COUNT }, (_, i) => ({
    ang: (i / MIST_COUNT) * Math.PI * 2,
    r: 20.0 + (i % 4) * 2.2,
    speed: 0.06 + (i % 3) * 0.025,
    yBase: 0.45 + (i % 3) * 0.35,
  }));
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
  disposableGeos.push(mistGeo);
  const mistMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xaec4dc,
      map: seaMistTex,
      size: 6.5,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );
  const seaMistPoints = new THREE.Points(mistGeo, mistMat);
  seaMistPoints.frustumCulled = false;
  root.add(seaMistPoints);

  // =========================================================================
  // 10. REALISTIC WORLD LIGHTING, WATER DATA, HITBOXES & COLLIDERS
  // =========================================================================
  const screenWashLight = new THREE.PointLight(0x529eff, 1.45, 58, 1.8);
  screenWashLight.position.set(0, 13.5, 22.8);
  root.add(screenWashLight);

  const hangarLight = new THREE.PointLight(0xf6c78d, 0.35, 38, 1.8);
  hangarLight.position.set(0, 6.2, 17.5);
  root.add(hangarLight);

  const corridorDeepLight = new THREE.PointLight(0x6bb4ff, 0.2, 28, 1.8);
  corridorDeepLight.position.set(0, 5.8, 8.2);
  root.add(corridorDeepLight);

  const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  const citadelHitbox = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(19.5, 19.5, 28, 12)),
    hitMat
  );
  citadelHitbox.position.y = 14;
  citadelHitbox.userData = { zone };
  root.add(citadelHitbox);

  const dockHitbox = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(14.2, 14.2, 5.0, 12)),
    hitMat
  );
  dockHitbox.position.set(0, 2.5, dockLocalZ);
  dockHitbox.userData = { zone };
  root.add(dockHitbox);

  // U-shaped hollow collider ring around citadel leaving interior hangar corridor completely navigable
  const corridorWallColliders: [number, number, number][] = [
    [0, -7.2, 12.6],     // Rear core + deep bulkhead end
    [-11.2, 9.8, 2.7],   // Left interior corridor wall
    [11.2, 9.8, 2.7],    // Right interior corridor wall
    [-10.4, 15.6, 2.0],  // Left entrance cheek wall
    [10.4, 15.6, 2.0],   // Right entrance cheek wall
    [-10.4, 20.1, 2.0],  // Left door pocket jamb
    [10.4, 20.1, 2.0],   // Right door pocket jamb
    [-14.6, 3.2, 5.2],   // West citadel skirt
    [14.6, 3.2, 5.2],    // East citadel skirt
  ];
  const colliders: StationCollider[] = [
    ...corridorWallColliders.map(([lx, lz, radius]) => {
      const wp = localXZToWorld(lx, lz);
      return { x: wp.x, z: wp.z, radius };
    }),
    ...outerPiers.map((p) => {
      const wp = localXZToWorld(p.x, p.z);
      return { x: wp.x, z: wp.z, radius: p.r + 0.85 };
    }),
  ];

  const doorWorldXY = localXZToWorld(0, 20.25);
  const doorAudioPos: Vec3Tuple = { x: doorWorldXY.x, y: WATER_LEVEL + 4.8, z: doorWorldXY.z };
  const doorDynamicColliders: StationCollider[] = [{ x: doorWorldXY.x, z: doorWorldXY.z, radius: 4.3 }];

  const hoverSurfaceData: HoverSurfaceData = {
    centerX: dockCenterX,
    centerZ: dockCenterZ,
    surfaceY: WATER_LEVEL + 1.654,
    radius: 13.8,
    yaw: facingYaw,
    sides: 0,
  };

  const screenWorldPos = localXZToWorld(0, 19.5);
  const apronWorldPos = localXZToWorld(0, dockLocalZ);
  const waterLightData: StationWaterLightData = {
    active: true,
    centerX: citadelCenterX,
    centerZ: citadelCenterZ,
    dockX: dockCenterX,
    dockZ: dockCenterZ,
    reflRadius: 118.0,
    shadeRadius: 21.5,
    dockShadeRadius: 14.8,
    lightA: new THREE.Vector3(screenWorldPos.x, WATER_LEVEL + 13.8, screenWorldPos.z),
    colorA: new THREE.Color(0x3a9cff),
    lightB: new THREE.Vector3(apronWorldPos.x, WATER_LEVEL + 4.8, apronWorldPos.z),
    colorB: new THREE.Color(0x884eff),
    accentStrength: 0.36,
    pylons: pylons.slice(0, 6),
  };

  let smoothApproach = 0;
  let lastDistToShip = 65;
  let lastDockDist = 45;
  let isDocked = false;
  let screenTimer = 0;
  let imagesWereReady = false;

  // Complete 10-state Hangar Door & Cinematic Entry FSM
  let hangarState: HangarSequenceState = 'IDLE';
  let stateTimer = 0;
  let doorOpen = 0;
  let clearDoorwayTimer = 0;
  let reentryCooldown = 0;
  let waitExitCorridor = false;
  let inCorridorEntry = false;
  let readyForBlackout = false;
  let closeStopDispatched = false;
  let inDockPromptRange = false;
  const audioCueQueue: { cue: HangarAudioCue; pos: Vec3Tuple }[] = [];

  const berthXZ = localXZToWorld(0, 11.4);
  const thresholdCamXZ = localXZToWorld(2.8, 28.2);
  const thresholdLookXZ = localXZToWorld(0, 12.8);
  const berthPos: Vec3Tuple = { x: berthXZ.x, y: 0.25, z: berthXZ.z };
  const thresholdCamPos: Vec3Tuple = { x: thresholdCamXZ.x, y: WATER_LEVEL + 4.7, z: thresholdCamXZ.z };
  const thresholdLookAt: Vec3Tuple = { x: thresholdLookXZ.x, y: WATER_LEVEL + 3.4, z: thresholdLookXZ.z };

  const cStandbyRed = new THREE.Color(0xd92648);
  const cUnlockAmber = new THREE.Color(0xe6a234);
  const cClearCyan = new THREE.Color(0x2ae0a8);
  const statusWorkCol = new THREE.Color();

  const drawCinemaScreen = (t: number, approach: number) => {
    const W = screenCanvas.width; // 2048
    const H = screenCanvas.height; // 512

    sCtx.fillStyle = '#060911';
    sCtx.fillRect(0, 0, W, H);

    const studioBg = sCtx.createLinearGradient(0, 0, W, H);
    studioBg.addColorStop(0, '#070b16');
    studioBg.addColorStop(0.5, '#11172a');
    studioBg.addColorStop(1, '#080c18');
    sCtx.fillStyle = studioBg;
    sCtx.fillRect(0, 0, W, H);

    // Architectural side broadcast frame panels (keep center focal area wide & unstretched!)
    const padX = 36;
    const topBar = 44;
    const cardH = H - topBar - 52; // 416px tall cleanly

    if (approach < 0.08 && imagesWereReady) {
      sCtx.fillStyle = 'rgba(220, 232, 250, 0.88)';
      sCtx.font = '800 84px system-ui, -apple-system, sans-serif';
      sCtx.textAlign = 'center';
      sCtx.textBaseline = 'middle';
      sCtx.fillText('M U S H I R O M', W * 0.5, H * 0.46);

      sCtx.fillStyle = 'rgba(116, 174, 248, 0.72)';
      sCtx.font = '700 24px monospace';
      sCtx.fillText('CINEMA NEXUS // APPROACH BAY 02 TO ACTIVATE PREVIEW', W * 0.5, H * 0.66);
      screenTex.needsUpdate = true;
      return;
    }

    // Center hero stage displaying both provided showcase artworks in aspect-correct widescreen frames
    const cycle = t % 12.0;
    const blendSpan = 0.9;
    let w1 = 0;
    let w2 = 0;
    if (cycle < 6.0) {
      w1 = 1;
      if (cycle > 6.0 - blendSpan) {
        const u = (cycle - (6.0 - blendSpan)) / blendSpan;
        w1 = 1 - u;
        w2 = u;
      }
    } else {
      w2 = 1;
      if (cycle > 12.0 - blendSpan) {
        const u = (cycle - (12.0 - blendSpan)) / blendSpan;
        w2 = 1 - u;
        w1 = u;
      }
    }

    // Left Card (~800px wide, ~16:9 ratio = 800x416 -> 1.92:1): Image 1 primary widescreen cinema showcase
    const leftW = 810;
    // Right Card (~910px wide, ~2.2:1 ratio = 910x416): Image 2 streaming platform showcase
    const rightW = 910;
    const rightX = W - padX - rightW;

    // Crossfade center featured showcase smoothly, while side flank panel stays anchored as clean secondary reel!
    drawAspectFitCard(
      sCtx,
      imgCinema,
      padX,
      topBar,
      leftW,
      cardH,
      1.02 + Math.sin(t * 0.25) * 0.025,
      Math.cos(t * 0.2) * 10,
      0.88 * (0.45 + 0.55 * w1)
    );
    drawAspectFitCard(
      sCtx,
      imgPlatform,
      rightX,
      topBar,
      rightW,
      cardH,
      1.01 + Math.cos(t * 0.22) * 0.015,
      Math.sin(t * 0.2) * -8,
      0.92 * (0.48 + 0.52 * w2)
    );

    // Subtle divider bridge featuring the official MUSHIROM branding crest + animated feature telemetry
    const midX = padX + leftW + 18;
    const midW = rightX - 18 - midX;
    if (midW > 180) {
      sCtx.fillStyle = 'rgba(14, 20, 34, 0.86)';
      sCtx.fillRect(midX, topBar, midW, cardH);
      sCtx.strokeStyle = 'rgba(84, 152, 240, 0.45)';
      sCtx.lineWidth = 2;
      sCtx.strokeRect(midX, topBar, midW, cardH);

      sCtx.fillStyle = '#eef4ff';
      sCtx.font = '800 32px system-ui, -apple-system, sans-serif';
      sCtx.textAlign = 'center';
      sCtx.fillText('MUSHIROM', midX + midW * 0.5, topBar + 68);

      sCtx.fillStyle = '#7bb4fa';
      sCtx.font = '700 14px monospace';
      sCtx.fillText('1080P FHD · STREAMING', midX + midW * 0.5, topBar + 106);

      // Animated equalizer & live cinema timeline telemetry inside center bridge
      for (let b = 0; b < 12; b++) {
        const amp = 14 + Math.abs(Math.sin(t * 3.4 + b * 0.7)) * 78;
        sCtx.fillStyle = b % 2 === 0 ? 'rgba(66, 156, 255, 0.75)' : 'rgba(142, 82, 255, 0.72)';
        sCtx.fillRect(midX + 26 + b * 17, topBar + 260 - amp, 10, amp);
      }

      sCtx.fillStyle = '#9cb4d6';
      sCtx.font = '600 13px monospace';
      sCtx.fillText('NEXT.JS · R2 · SUPABASE', midX + midW * 0.5, topBar + 332);
      sCtx.fillStyle = '#5eb0ff';
      sCtx.fillText(w1 >= w2 ? 'REEL 01 // CINEMA' : 'REEL 02 // PLATFORM', midX + midW * 0.5, topBar + 368);
    }

    // Subtle LED frame borders around both main aspect panels
    sCtx.strokeStyle = `rgba(92, 168, 255, ${0.35 + 0.35 * w1})`;
    sCtx.lineWidth = 3;
    sCtx.strokeRect(padX, topBar, leftW, cardH);
    sCtx.strokeStyle = `rgba(146, 98, 255, ${0.35 + 0.35 * w2})`;
    sCtx.strokeRect(rightX, topBar, rightW, cardH);

    // Top studio marquee strip & bottom animated playback timeline
    sCtx.fillStyle = 'rgba(7, 11, 20, 0.78)';
    sCtx.fillRect(0, 0, W, topBar);
    sCtx.fillRect(0, H - 42, W, 42);

    sCtx.fillStyle = '#e4eeff';
    sCtx.font = '700 18px monospace';
    sCtx.textAlign = 'left';
    sCtx.fillText('MUSHIROM // CINEMATIC NEXUS 02', padX, 24);

    sCtx.textAlign = 'right';
    sCtx.fillStyle = '#82b8ff';
    sCtx.fillText(
      `mushirom-dub.vercel.app  ·  ${approach > 0.5 ? 'FEED LIVE' : 'STANDBY'}`,
      W - padX,
      24
    );

    const prog = (t * 0.083) % 1;
    sCtx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    sCtx.fillRect(padX, H - 22, W - padX * 2, 6);
    const barG = sCtx.createLinearGradient(padX, 0, W - padX, 0);
    barG.addColorStop(0, '#3a9cff');
    barG.addColorStop(1, '#8e52ff');
    sCtx.fillStyle = barG;
    sCtx.fillRect(padX, H - 22, (W - padX * 2) * prog, 6);

    imagesWereReady = imgCinema.complete && imgPlatform.complete;
    screenTex.needsUpdate = true;
  };

  drawCinemaScreen(0, 0.6);

  return {
    id: zone.id,
    zone,
    group: root,
    hitboxes: [citadelHitbox, dockHitbox],
    dockArea: {
      centerX: dockCenterX,
      centerZ: dockCenterZ,
      radius: 16.5,
      exitRadius: 18.8,
      spawnYaw,
      approachRadius: 68,
    },
    colliders,
    pylons,
    update: (ctx: StationUpdateContext) => {
      const { time, delta, shipX, shipZ, cameraPos, isSelected } = ctx;
      const dt = Math.min(0.05, Math.max(0.001, delta));

      const distDock = Math.hypot(shipX - dockCenterX, shipZ - dockCenterZ);
      lastDockDist = distDock;
      lastDistToShip = Math.hypot(shipX - citadelCenterX, shipZ - citadelCenterZ);
      isDocked = distDock < 16.5;

      const targetApproach = THREE.MathUtils.clamp(1 - (distDock - 16.0) / 48.0, 0, 1);
      smoothApproach += (targetApproach - smoothApproach) * (1 - Math.exp(-dt * 4.0));

      const camDist = cameraPos.distanceTo(root.position);
      const nearLod = camDist < (quality === 'low' ? 125 : 175);

      // Slow, heavy mechanical counter-rotation across all three independent ring assemblies
      ring1Pivot.rotation.y = time * 0.052;
      ring2Pivot.rotation.y = -time * 0.026;
      ring3Pivot.rotation.y = -time * 0.085;

      // Aviation strobe synchronization
      const strobeWave = 0.5 + 0.5 * Math.sin(time * 2.8);
      aviationRedMat.emissiveIntensity = 0.22 + Math.pow(strobeWave, 5.5) * 1.5;

      // Distance-based LED megascreen activation & aspect-correct media refresh
      ledScreenMat.uniforms.uTime.value = time;
      ledScreenMat.uniforms.uPower.value = isSelected ? 1.0 : 0.28 + smoothApproach * 0.72;

      screenTimer += dt;
      const updateRate = !imagesWereReady || (smoothApproach > 0.1 && nearLod) ? 0.05 : 0.75;
      if (screenTimer >= updateRate) {
        screenTimer = 0;
        drawCinemaScreen(time, smoothApproach);
      }

      // Dynamic LED screen light illuminating surrounding apron & hull armor cleanly
      const lodMult = nearLod ? 1.0 : Math.max(0, 1 - (camDist - 125) / 45);
      const colorMix = 0.5 + 0.5 * Math.sin(time * 0.42);
      screenWashLight.color.copy(cCobalt).lerp(cViolet, colorMix * 0.52);
      screenWashLight.intensity = (0.65 + smoothApproach * 1.45) * lodMult;
      hangarLight.intensity = (0.55 + smoothApproach * 0.95) * lodMult;

      // Landing pad guidance pucks
      const sweepSpeed = 1.7 + smoothApproach * 2.4;
      for (let i = 0; i < PUCK_COUNT; i++) {
        const wave = Math.pow(Math.max(0, Math.sin(time * sweepSpeed - i * 0.45)), 3.0);
        tmpCol.copy(cIdle).lerp(i % 2 === 0 ? cCobalt : cViolet, 0.2 + smoothApproach * 0.72);
        tmpCol.multiplyScalar(0.32 + smoothApproach * 0.5 + wave * (0.24 + smoothApproach * 0.34));
        puckLights.setColorAt(i, tmpCol);
      }
      if (puckLights.instanceColor) puckLights.instanceColor.needsUpdate = true;

      // Spin interior ceiling ventilation fans gently
      for (let i = 0; i < ceilingFans.length; i++) {
        ceilingFans[i].rotation.y = time * (i % 2 === 0 ? 2.4 : -2.8);
      }

      // 10-State Automatic Hangar Door & Entry Corridor State Machine
      const dxShip = shipX - citadelCenterX;
      const dzShip = shipZ - citadelCenterZ;
      const shipLocalX = dxShip * cosYaw - dzShip * sinYaw;
      const shipLocalZ = dxShip * sinYaw + dzShip * cosYaw;

      const inApproachZone = Math.abs(shipLocalX) < 12.5 && shipLocalZ > 18.0 && shipLocalZ < 41.5;
      const inDoorwayZone = Math.abs(shipLocalX) < 9.8 && shipLocalZ >= 12.5 && shipLocalZ <= 27.5;
      const inEnteringZone = Math.abs(shipLocalX) < 7.6 && shipLocalZ < 20.6 && shipLocalZ > 4.0;
      const inDeepTriggerZone = Math.abs(shipLocalX) < 6.8 && shipLocalZ <= 14.2 && shipLocalZ >= 4.0;

      if (reentryCooldown > 0) {
        reentryCooldown = Math.max(0, reentryCooldown - dt);
      }
      if (waitExitCorridor && !inDoorwayZone && !inEnteringZone) {
        waitExitCorridor = false;
      }
      const allowTrigger = reentryCooldown <= 0 && !waitExitCorridor;

      inCorridorEntry = false;
      inDockPromptRange = isDocked && !inEnteringZone && shipLocalZ > 22.0;
      stateTimer += dt;

      switch (hangarState) {
        case 'IDLE':
          doorOpen = 0;
          clearDoorwayTimer = 0;
          if (allowTrigger && (inApproachZone || inDoorwayZone)) {
            hangarState = 'APPROACHING';
            stateTimer = 0;
          }
          break;
        case 'APPROACHING':
          if (!inApproachZone && !inDoorwayZone) {
            hangarState = 'IDLE';
            stateTimer = 0;
          } else if (stateTimer >= 0.22) {
            hangarState = 'UNLOCKING';
            stateTimer = 0;
            audioCueQueue.push({ cue: 'unlock', pos: doorAudioPos });
          }
          break;
        case 'UNLOCKING':
          if (stateTimer >= 0.45) {
            hangarState = 'DOOR_OPENING';
            stateTimer = 0;
            audioCueQueue.push({ cue: 'slideOpen', pos: doorAudioPos });
          }
          break;
        case 'DOOR_OPENING':
          doorOpen = Math.min(1, doorOpen + dt / 2.05);
          if (doorOpen >= 1) {
            doorOpen = 1;
            hangarState = 'DOOR_OPEN';
            stateTimer = 0;
            clearDoorwayTimer = 0;
            audioCueQueue.push({ cue: 'stop', pos: doorAudioPos });
          }
          break;
        case 'DOOR_OPEN':
          doorOpen = 1;
          if (allowTrigger && inEnteringZone) {
            hangarState = 'ENTERING';
            stateTimer = 0;
          } else if (!inApproachZone && !inDoorwayZone) {
            clearDoorwayTimer += dt;
            if (clearDoorwayTimer >= 1.45) {
              hangarState = 'DOOR_CLOSING';
              stateTimer = 0;
              audioCueQueue.push({ cue: 'slideClose', pos: doorAudioPos });
            }
          } else {
            clearDoorwayTimer = 0;
          }
          break;
        case 'ENTERING':
          doorOpen = 1;
          if (!inEnteringZone && !inDoorwayZone) {
            hangarState = 'DOOR_OPEN';
            stateTimer = 0;
          } else if (allowTrigger && inDeepTriggerZone) {
            hangarState = 'CINEMATIC_TRANSITION';
            stateTimer = 0;
            inCorridorEntry = true;
            readyForBlackout = false;
            closeStopDispatched = false;
            audioCueQueue.push({ cue: 'slideClose', pos: doorAudioPos });
          }
          break;
        case 'CINEMATIC_TRANSITION':
          // Slide doors visibly ~86% shut behind settled craft before signaling screen blackout
          doorOpen = Math.max(0.14, doorOpen - dt / 1.45);
          if (doorOpen <= 0.28 && stateTimer >= 1.05) {
            readyForBlackout = true;
          }
          if (doorOpen <= 0.15 && !closeStopDispatched) {
            closeStopDispatched = true;
            audioCueQueue.push({ cue: 'stop', pos: doorAudioPos });
          }
          break;
        case 'DESTINATION_POPUP':
        case 'RETURNING':
          doorOpen = Math.max(0.14, doorOpen);
          break;
        case 'DOOR_CLOSING':
          // Never allow doors to close while spaceship occupies doorway or re-approaches
          if (allowTrigger && (inDoorwayZone || inApproachZone)) {
            hangarState = 'DOOR_OPENING';
            stateTimer = 0;
            audioCueQueue.push({ cue: 'slideOpen', pos: doorAudioPos });
          } else {
            doorOpen = Math.max(0, doorOpen - dt / 1.95);
            if (doorOpen <= 0) {
              doorOpen = 0;
              hangarState = 'IDLE';
              stateTimer = 0;
              audioCueQueue.push({ cue: 'stop', pos: doorAudioPos });
            }
          }
          break;
      }

      // Smooth cubic ease for heavy metallic leaf glide + bolt retraction + hydraulic rods
      const easedOpen = doorOpen * doorOpen * (3 - 2 * doorOpen);
      const slideDist = easedOpen * 7.85;
      leftDoorGroup.position.x = -slideDist;
      rightDoorGroup.position.x = slideDist;

      const boltPhase =
        hangarState === 'UNLOCKING'
          ? Math.min(1, stateTimer / 0.35)
          : doorOpen > 0.02 || hangarState === 'DOOR_OPEN'
            ? 1
            : 0;
      doorLockBolts.forEach(({ mesh, side }) => {
        mesh.position.x = side * (0.42 + boltPhase * 0.58);
      });
      doorPistonRods.forEach(({ mesh, side }) => {
        mesh.position.x = side * (6.8 + slideDist);
      });

      // Door status & corridor interior lighting cascade
      if (hangarState === 'UNLOCKING') {
        statusWorkCol.copy(cStandbyRed).lerp(cUnlockAmber, Math.min(1, stateTimer / 0.3));
      } else if (hangarState === 'CINEMATIC_TRANSITION' || hangarState === 'DESTINATION_POPUP') {
        statusWorkCol.copy(cUnlockAmber).lerp(cStandbyRed, Math.min(1, (1 - doorOpen) * 1.4));
      } else if (doorOpen > 0.12 || hangarState === 'DOOR_OPEN' || hangarState === 'ENTERING') {
        statusWorkCol.copy(cUnlockAmber).lerp(cClearCyan, Math.min(1, doorOpen * 1.4));
      } else {
        statusWorkCol.copy(cStandbyRed);
      }
      doorStatusMat.color.copy(statusWorkCol);
      doorStatusMat.emissive.copy(statusWorkCol);

      const corridorLit = THREE.MathUtils.clamp(
        hangarState === 'UNLOCKING' ? 0.35 + stateTimer : 0.15 + easedOpen * 0.85,
        0.15,
        1.0
      );
      corridorLightMat.emissiveIntensity = corridorLit * 0.92;
      hangarLight.intensity = (0.35 + corridorLit * 1.25) * lodMult;
      corridorDeepLight.intensity = (0.18 + corridorLit * 1.35) * lodMult;

      for (let i = 0; i < floorGuideBars.length; i++) {
        const gMat = floorGuideBars[i].material as THREE.MeshStandardMaterial;
        const chase = Math.pow(Math.max(0, Math.sin(time * 4.4 - i * 0.65)), 2.5);
        gMat.emissiveIntensity = 0.14 + easedOpen * (0.35 + chase * 1.15);
      }

      // Subtle low-lying ocean sea mist drifting around foundation caissons
      seaMistPoints.visible = lodMult > 0.05 && !(quality === 'low' && isMobile);
      if (seaMistPoints.visible) {
        const mArr = mistGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < MIST_COUNT; i++) {
          const ms = mistSeeds[i];
          const a = ms.ang + time * ms.speed;
          mArr[i * 3 + 0] = Math.cos(a) * ms.r;
          mArr[i * 3 + 1] = ms.yBase + Math.sin(time * 0.8 + i) * 0.18;
          mArr[i * 3 + 2] = Math.sin(a) * ms.r;
        }
        mistGeo.attributes.position.needsUpdate = true;
      }
    },
    setQuality: (nextQuality: GraphicsQuality) => {
      quality = nextQuality;
      hangarLight.visible = nextQuality !== 'low' || !isMobile;
    },
    getWaterLightData: (): StationWaterLightData => {
      waterLightData.accentStrength = 0.28 + smoothApproach * 0.3;
      waterLightData.colorA.copy(screenWashLight.color);
      return waterLightData;
    },
    getHoverSurface: (): HoverSurfaceData | null => (lastDockDist < 42 ? hoverSurfaceData : null),
    getDynamicColliders: (): StationCollider[] => (doorOpen < 0.72 ? doorDynamicColliders : []),
    getHangarControl: () => ({
      state: hangarState,
      inCorridorEntry,
      readyForBlackout,
      inDockPromptRange,
      berthPos,
      berthYaw: spawnYaw,
      thresholdCamPos,
      thresholdLookAt,
      releaseForReturn: () => {
        hangarState = 'DOOR_OPEN';
        doorOpen = 1;
        readyForBlackout = false;
        closeStopDispatched = false;
        clearDoorwayTimer = 0;
        reentryCooldown = 4.5;
        waitExitCorridor = true;
      },
      setExternalState: (next: HangarSequenceState) => {
        hangarState = next;
        stateTimer = 0;
      },
    }),
    consumeHangarAudioCue: () => (audioCueQueue.length > 0 ? audioCueQueue.shift() ?? null : null),
    getAudioTelemetry: (): StationAudioTelemetry => ({
      id: zone.id,
      profile: 'cinema',
      humPos: { x: citadelCenterX, y: WATER_LEVEL + 10.5, z: citadelCenterZ },
      dockPos: { x: dockCenterX, y: WATER_LEVEL + 2.5, z: dockCenterZ },
      distance: lastDistToShip,
      approachFactor: smoothApproach,
      isDocked,
      waveImpact: 0.32,
    }),
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
