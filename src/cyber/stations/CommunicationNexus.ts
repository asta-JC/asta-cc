import * as THREE from 'three';
import { WATER_LEVEL, type GraphicsQuality } from '../environment';
import type { WorldZone } from '../types';
import {
  createHoloSignTexture,
  createLandingPadTexture,
  createSignalBeamMaterial,
  createStationTextures,
} from './shared';
import type {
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
  thickness: number
) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  dummy.position.copy(a).add(b).multiplyScalar(0.5);
  dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  dummy.scale.set(thickness, len, thickness);
  dummy.updateMatrix();
}

export function createCommunicationNexusStation(
  zone: WorldZone,
  options: OceanStationOptions
): OceanStation {
  let quality: GraphicsQuality = options.quality;
  const isMobile = options.isMobile;

  // Position open docking apron toward spawn; anchor tower core behind it along outward ray
  const [zx, , zz] = zone.position;
  const lenXZ = Math.hypot(zx, zz) || 1;
  const outX = zx / lenXZ;
  const outZ = zz / lenXZ;

  const dockCenterX = zx - outX * 8.5;
  const dockCenterZ = zz - outZ * 8.5;
  const towerCenterX = zx + outX * 18.0;
  const towerCenterZ = zz + outZ * 18.0;

  const toDockX = dockCenterX - towerCenterX;
  const toDockZ = dockCenterZ - towerCenterZ;
  const dockLocalZ = Math.hypot(toDockX, toDockZ); // 26.5m separation between tower core and helideck center
  const facingYaw = Math.atan2(toDockX, toDockZ);
  const spawnYaw = Math.atan2(towerCenterX - dockCenterX, towerCenterZ - dockCenterZ);

  const root = new THREE.Group();
  root.name = 'station-communication-nexus';
  root.position.set(towerCenterX, WATER_LEVEL, towerCenterZ);
  root.rotation.y = facingYaw;

  const textures = createStationTextures();
  const landingPadTex = createLandingPadTexture();
  const disposableTex: THREE.Texture[] = [
    textures.metalBumpMap,
    textures.metalRoughMap,
    textures.grateAlphaMap,
    landingPadTex,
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

  // Realistic 80% industrial PBR palette + 20% restrained cyberpunk accents
  const matteSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      metalness: 0.48,
      roughness: 0.64,
      bumpMap: textures.metalBumpMap,
      bumpScale: 0.028,
      roughnessMap: textures.metalRoughMap,
      envMapIntensity: 0.9,
    })
  );

  const paintedMarineSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2b3444,
      metalness: 0.35,
      roughness: 0.56,
      bumpMap: textures.metalBumpMap,
      bumpScale: 0.022,
      roughnessMap: textures.metalRoughMap,
      envMapIntensity: 0.88,
    })
  );

  const brushedAluminumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c687a,
      metalness: 0.82,
      roughness: 0.34,
      envMapIntensity: 1.05,
    })
  );

  const carbonCompositeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x12151d,
      metalness: 0.25,
      roughness: 0.52,
      bumpMap: textures.metalBumpMap,
      bumpScale: 0.012,
      envMapIntensity: 0.85,
    })
  );

  const temperedGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0c1b26,
      metalness: 0.15,
      roughness: 0.08,
      transparent: true,
      opacity: 0.72,
      envMapIntensity: 1.45,
    })
  );

  const rubberDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: landingPadTex,
      metalness: 0.08,
      roughness: 0.88,
      envMapIntensity: 0.65,
    })
  );

  const deckGrateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a3342,
      metalness: 0.7,
      roughness: 0.55,
      alphaMap: textures.grateAlphaMap,
      transparent: true,
      alphaTest: 0.15,
      side: THREE.DoubleSide,
      envMapIntensity: 0.9,
    })
  );

  // Restrained architectural emissives (motivated indicators, fixtures, and beacons)
  const cyanFixtureMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x62dce8,
      emissive: 0x16b8cf,
      emissiveIntensity: 0.95,
      roughness: 0.28,
      metalness: 0.2,
    })
  );

  const interiorWarmCyanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x76c7d4,
      emissive: 0x1a7f94,
      emissiveIntensity: 0.65,
      roughness: 0.4,
    })
  );

  const radarStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8ea4b8,
      emissive: 0x236a7a,
      emissiveIntensity: 0.45,
      roughness: 0.32,
      metalness: 0.6,
    })
  );

  const crownStrobeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff6e8a,
      emissive: 0xd91c4b,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.1,
    })
  );

  const holoRingSubtleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x2bcfe3,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const beamMat = createSignalBeamMaterial(0x1ac8e0, 0xc93879);
  disposableMats.push(beamMat);

  // =========================================================================
  // 1. SEMI-SUBMERSIBLE BUOYANT FOUNDATION & SUPPORT COLUMNS
  // =========================================================================
  // Submerged twin pontoons anchor visually below waves (localY = -1.28..+0.58)
  const pontoonGeo = trackGeo(new THREE.BoxGeometry(3.6, 1.85, 24.0));
  [-8.0, 8.0].forEach((px) => {
    const pontoon = new THREE.Mesh(pontoonGeo, carbonCompositeMat);
    pontoon.position.set(px, -0.35, 0);
    pontoon.receiveShadow = true;
    root.add(pontoon);

    // Subtle tapered bow/stern pontoon endcaps
    const capGeo = trackGeo(new THREE.CylinderGeometry(0.92, 0.92, 3.6, 8));
    capGeo.rotateZ(Math.PI / 2);
    [-12.0, 12.0].forEach((pz) => {
      const cap = new THREE.Mesh(capGeo, carbonCompositeMat);
      cap.position.set(px, -0.35, pz);
      root.add(cap);
    });
  });

  // 4 Heavy Steel Support Columns lifting main deck safely above wave crests
  const pylons: StationPylon[] = [];
  const columnGeo = trackGeo(new THREE.CylinderGeometry(1.38, 1.65, 3.2, 12));
  const collarGeo = trackGeo(new THREE.CylinderGeometry(1.85, 2.05, 0.65, 12));
  const colPositions: [number, number][] = [
    [-8.0, -8.0],
    [8.0, -8.0],
    [-8.0, 8.0],
    [8.0, 8.0],
  ];

  const colPoints: THREE.Vector3[] = [];
  colPositions.forEach(([lx, lz]) => {
    colPoints.push(new THREE.Vector3(lx, 0, lz));

    const colMesh = new THREE.Mesh(columnGeo, matteSteelMat);
    colMesh.position.set(lx, 0.72, lz);
    colMesh.castShadow = true;
    colMesh.receiveShadow = true;
    root.add(colMesh);

    const splashCollar = new THREE.Mesh(collarGeo, carbonCompositeMat);
    splashCollar.position.set(lx, 0.16, lz);
    splashCollar.receiveShadow = true;
    root.add(splashCollar);

    const wp = new THREE.Vector3(lx, 0, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), facingYaw);
    pylons.push({
      x: towerCenterX + wp.x,
      z: towerCenterZ + wp.z,
      radius: 2.15,
    });
  });

  // Under-deck tubular steel cross-bracing (InstancedMesh -> 1 draw call)
  const braceGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 1, 8));
  const subBraceMesh = new THREE.InstancedMesh(braceGeo, paintedMarineSteelMat, 8);
  subBraceMesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  let sbIdx = 0;
  for (let i = 0; i < 4; i++) {
    const a = colPoints[i];
    const b = colPoints[(i + 1) % 4];
    setMatrixBetween(dummy, new THREE.Vector3(a.x, 0.78, a.z), new THREE.Vector3(b.x, 2.18, b.z), 1);
    subBraceMesh.setMatrixAt(sbIdx++, dummy.matrix);
    setMatrixBetween(dummy, new THREE.Vector3(b.x, 0.78, b.z), new THREE.Vector3(a.x, 2.18, a.z), 1);
    subBraceMesh.setMatrixAt(sbIdx++, dummy.matrix);
  }
  subBraceMesh.instanceMatrix.needsUpdate = true;
  root.add(subBraceMesh);

  // =========================================================================
  // 2. ELEVATED MAIN OPERATIONS PLATFORM & FUNCTIONAL MODULES
  // =========================================================================
  // Structural sub-frame & octagonal deck elevated cleanly at localY = 2.15..2.86
  const deckUnderFrame = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(11.45, 10.65, 0.65, 8)),
    matteSteelMat
  );
  deckUnderFrame.position.y = 2.15;
  deckUnderFrame.rotation.y = Math.PI / 8;
  deckUnderFrame.castShadow = true;
  deckUnderFrame.receiveShadow = true;
  root.add(deckUnderFrame);

  const mainDeck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(11.8, 11.8, 0.42, 8)),
    paintedMarineSteelMat
  );
  mainDeck.position.y = 2.65;
  mainDeck.rotation.y = Math.PI / 8;
  mainDeck.castShadow = true;
  mainDeck.receiveShadow = true;
  root.add(mainDeck);

  // Perimeter safety railing stanchions (InstancedMesh -> 1 draw call)
  const postGeo = trackGeo(new THREE.BoxGeometry(0.12, 1.05, 0.12));
  const railAngles: number[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const gz = Math.sin(a) * 11.2;
    const gx = Math.cos(a) * 11.2;
    if (gz > 8.1 && Math.abs(gx) < 4.95) continue;
    railAngles.push(a);
  }
  const railPosts = new THREE.InstancedMesh(postGeo, brushedAluminumMat, railAngles.length);
  railPosts.frustumCulled = false;
  railAngles.forEach((a, idx) => {
    dummy.position.set(Math.cos(a) * 11.2, 3.38, Math.sin(a) * 11.2);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    railPosts.setMatrixAt(idx, dummy.matrix);
  });
  railPosts.instanceMatrix.needsUpdate = true;
  root.add(railPosts);

  // Operations Control Cabin (left rear) with Tinted Tempered Glass & Soft Interior Glow
  const cabinGroup = new THREE.Group();
  cabinGroup.position.set(-5.7, 3.85, -3.0);
  cabinGroup.rotation.y = 0.44;

  const cabinBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.95, 2.05, 5.6)), paintedMarineSteelMat);
  cabinBody.castShadow = true;
  cabinBody.receiveShadow = true;
  cabinGroup.add(cabinBody);

  const cabinRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.35, 0.3, 5.95)), matteSteelMat);
  cabinRoof.position.y = 1.15;
  cabinRoof.castShadow = true;
  cabinGroup.add(cabinRoof);

  // Tempered glass panoramic window visor + subtle illuminated console bar inside
  const cabinWindow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.95, 0.86, 0.16)), temperedGlassMat);
  cabinWindow.position.set(0, 0.28, 2.78);
  cabinGroup.add(cabinWindow);

  const interiorConsole = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 0.28, 0.54)), interiorWarmCyanMat);
  interiorConsole.position.set(0, 0.08, 2.38);
  cabinGroup.add(interiorConsole);
  root.add(cabinGroup);

  // HVAC Chiller / Signal Amplifier Plant (right rear) with rotating roof fans
  const plantGroup = new THREE.Group();
  plantGroup.position.set(5.95, 3.78, -3.25);
  plantGroup.rotation.y = -0.38;

  const plantBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.15, 1.9, 4.95)), matteSteelMat);
  plantBox.castShadow = true;
  plantBox.receiveShadow = true;
  plantGroup.add(plantBox);

  const chillerCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.7, 0.3, 4.4)), brushedAluminumMat);
  chillerCap.position.y = 1.08;
  plantGroup.add(chillerCap);

  const coolingFans: THREE.Object3D[] = [];
  [-1.0, 1.0].forEach((fz) => {
    const shroud = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.78, 0.88, 0.24, 12)), carbonCompositeMat);
    shroud.position.set(0, 1.32, fz);
    plantGroup.add(shroud);

    const rotor = new THREE.Group();
    rotor.position.set(0, 1.36, fz);
    const bladeGeo = trackGeo(new THREE.BoxGeometry(1.28, 0.05, 0.18));
    const b1 = new THREE.Mesh(bladeGeo, brushedAluminumMat);
    const b2 = new THREE.Mesh(bladeGeo, brushedAluminumMat);
    b2.rotation.y = Math.PI / 2;
    rotor.add(b1, b2);
    plantGroup.add(rotor);
    coolingFans.push(rotor);
  });
  root.add(plantGroup);

  // Braided Coax & Power Conduit Trays connecting modules to central tower riser
  [-1, 1].forEach((side) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 4.4, 3.35, -2.0),
      new THREE.Vector3(side * 2.8, 2.95, -0.9),
      new THREE.Vector3(side * 1.5, 4.3, -0.35),
    ]);
    const conduit = new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(curve, 8, 0.15, 6, false)),
      carbonCompositeMat
    );
    root.add(conduit);
  });

  // =========================================================================
  // 3. OPEN CANTILEVERED HOVER / DOCKING DECK (ELEVATED ABOVE WAVES, CLEAR PATH)
  // =========================================================================
  const dockGroup = new THREE.Group();
  dockGroup.position.set(0, 0, dockLocalZ);
  root.add(dockGroup);

  // Heavy cantilevered structural steel access walkway connecting main deck to landing apron
  const gangway = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.44, 6.4)), matteSteelMat);
  gangway.position.set(0, 1.95, -13.0);
  gangway.rotation.x = 0.21;
  gangway.castShadow = true;
  gangway.receiveShadow = true;
  dockGroup.add(gangway);

  // Support flotation caissons cleanly anchoring outer docking apron above swells
  const dockSubSupportGeo = trackGeo(new THREE.CylinderGeometry(0.92, 1.12, 1.95, 10));
  [-6.5, 6.5].forEach((dx) => {
    const leg = new THREE.Mesh(dockSubSupportGeo, carbonCompositeMat);
    leg.position.set(dx, 0.25, 0.9);
    leg.castShadow = true;
    dockGroup.add(leg);
  });

  // Cantilevered octagonal landing platform (top at localY = 1.42 -> safely clear above waves & below Kraken-09 keel)
  const dockHull = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(11.1, 10.0, 0.46, 8)),
    matteSteelMat
  );
  dockHull.position.y = 1.12;
  dockHull.rotation.y = Math.PI / 8;
  dockHull.castShadow = true;
  dockHull.receiveShadow = true;
  dockGroup.add(dockHull);

  // Brushed aluminum safety edge trim ring
  const dockEdgeTrim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(11.3, 11.3, 0.14, 8)),
    brushedAluminumMat
  );
  dockEdgeTrim.position.y = 1.34;
  dockEdgeTrim.rotation.y = Math.PI / 8;
  dockGroup.add(dockEdgeTrim);

  // Matte rubberized non-skid landing surface with crisp industrial markings ("01 // NEXUS DOCK")
  const dockSurface = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(10.8, 8)),
    rubberDeckMat
  );
  dockSurface.rotation.x = -Math.PI / 2;
  dockSurface.rotation.z = Math.PI / 8;
  dockSurface.position.y = 1.42;
  dockSurface.receiveShadow = true;
  dockGroup.add(dockSurface);

  // 12 Discrete Flush Inset Perimeter Deck Guide Fixtures (subtle light pucks, zero obstructions!)
  const PUSS_COUNT = 12;
  const puckHousingGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.3, 0.08, 8));
  const puckBezelInst = new THREE.InstancedMesh(puckHousingGeo, matteSteelMat, PUSS_COUNT);
  puckBezelInst.frustumCulled = false;

  const puckLightGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 8));
  const puckLightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const puckLightsInst = new THREE.InstancedMesh(puckLightGeo, puckLightMat, PUSS_COUNT);
  puckLightsInst.frustumCulled = false;

  const tmpCol = new THREE.Color();
  const cIdle = new THREE.Color(0x133845);
  const cApproachCyan = new THREE.Color(0x1ce0f5);
  const cApproachMag = new THREE.Color(0xd9367a);

  for (let i = 0; i < PUSS_COUNT; i++) {
    const a = (i / PUSS_COUNT) * Math.PI * 2 + Math.PI / 12;
    const lx = Math.cos(a) * 9.95;
    const lz = Math.sin(a) * 9.95;

    dummy.position.set(lx, 1.43, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    puckBezelInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx, 1.45, lz);
    dummy.updateMatrix();
    puckLightsInst.setMatrixAt(i, dummy.matrix);
    puckLightsInst.setColorAt(i, cIdle);
  }
  puckBezelInst.instanceMatrix.needsUpdate = true;
  puckLightsInst.instanceMatrix.needsUpdate = true;
  if (puckLightsInst.instanceColor) puckLightsInst.instanceColor.needsUpdate = true;
  dockGroup.add(puckBezelInst, puckLightsInst);

  // =========================================================================
  // 4. TAPERED COMMUNICATION TOWER, LATTICE MAST, DISHES & RADAR CROWN
  // =========================================================================
  const towerCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(5.2, 6.1, 1.9, 8)),
    matteSteelMat
  );
  towerCollar.position.y = 3.7;
  towerCollar.castShadow = true;
  towerCollar.receiveShadow = true;
  root.add(towerCollar);

  // 4 Structural Corner Legs (y = 3.2 -> 38.8)
  const legBottomR = 4.55;
  const legTopR = 1.52;
  const legBotY = 3.2;
  const legTopY = 38.8;
  const bayHeights = [legBotY, 8.8, 14.6, 20.6, 26.6, 32.7, legTopY];
  const legCornersBottom: THREE.Vector3[] = [];
  const legCornersTop: THREE.Vector3[] = [];

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const pBot = new THREE.Vector3(Math.cos(a) * legBottomR, legBotY, Math.sin(a) * legBottomR);
    const pTop = new THREE.Vector3(Math.cos(a) * legTopR, legTopY, Math.sin(a) * legTopR);
    legCornersBottom.push(pBot);
    legCornersTop.push(pTop);

    const legLen = pTop.distanceTo(pBot);
    const legMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.24, 0.42, legLen, 8)),
      brushedAluminumMat
    );
    legMesh.position.copy(pBot).add(pTop).multiplyScalar(0.5);
    legMesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      pTop.clone().sub(pBot).normalize()
    );
    legMesh.castShadow = true;
    root.add(legMesh);
  }

  // Steel truss lattice X-bracing (InstancedMesh -> 1 draw call)
  const trussCount = (bayHeights.length - 1) * 4 * 3;
  const trussInstanced = new THREE.InstancedMesh(
    trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 1, 5)),
    matteSteelMat,
    trussCount
  );
  trussInstanced.frustumCulled = false;

  const getCornerAtY = (cornerIdx: number, yVal: number) => {
    const tY = (yVal - legBotY) / (legTopY - legBotY);
    return new THREE.Vector3().lerpVectors(legCornersBottom[cornerIdx], legCornersTop[cornerIdx], tY);
  };

  let tIdx = 0;
  for (let b = 0; b < bayHeights.length - 1; b++) {
    const y0 = bayHeights[b];
    const y1 = bayHeights[b + 1];
    for (let f = 0; f < 4; f++) {
      const fNext = (f + 1) % 4;
      const b0 = getCornerAtY(f, y0);
      const b1 = getCornerAtY(fNext, y0);
      const t0 = getCornerAtY(f, y1);
      const t1 = getCornerAtY(fNext, y1);

      setMatrixBetween(dummy, t0, t1, 1.0);
      trussInstanced.setMatrixAt(tIdx++, dummy.matrix);
      setMatrixBetween(dummy, b0, t1, 0.72);
      trussInstanced.setMatrixAt(tIdx++, dummy.matrix);
      setMatrixBetween(dummy, b1, t0, 0.72);
      trussInstanced.setMatrixAt(tIdx++, dummy.matrix);
    }
  }
  trussInstanced.instanceMatrix.needsUpdate = true;
  root.add(trussInstanced);

  // Central Shielded Waveguide Core & Metallic Coax Cable Bundle (no full-height neon lines)
  const waveguideCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.72, 1.15, 35.6, 10)),
    carbonCompositeMat
  );
  waveguideCore.position.y = 21.0;
  waveguideCore.castShadow = true;
  root.add(waveguideCore);

  // 2 Equipment Maintenance Galleries + Discrete Blinking Electronic Status Dots
  const galleryHeights = [13.2, 26.4];
  const galleryRadii = [5.1, 3.78];
  const ledSpecs: { pos: THREE.Vector3; phase: number; isRed: boolean }[] = [];

  galleryHeights.forEach((gy, gi) => {
    const r = galleryRadii[gi];
    const deck = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(r, r * 0.92, 0.36, 8)),
      paintedMarineSteelMat
    );
    deck.position.y = gy;
    deck.castShadow = true;
    root.add(deck);

    const grate = new THREE.Mesh(trackGeo(new THREE.RingGeometry(1.85, r * 0.96, 8)), deckGrateMat);
    grate.rotation.x = -Math.PI / 2;
    grate.position.y = gy + 0.2;
    root.add(grate);

    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + gi * 0.4;
      ledSpecs.push({
        pos: new THREE.Vector3(Math.cos(a) * (r - 0.22), gy + 0.32, Math.sin(a) * (r - 0.22)),
        phase: gi * 1.6 + k * 1.1,
        isRed: k % 2 === 1,
      });
    }
  });

  const ledGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.18, 0.18));
  const ledMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const blinkLedsMesh = new THREE.InstancedMesh(ledGeo, ledMat, ledSpecs.length);
  blinkLedsMesh.frustumCulled = false;
  ledSpecs.forEach((spec, idx) => {
    dummy.position.copy(spec.pos);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    blinkLedsMesh.setMatrixAt(idx, dummy.matrix);
    blinkLedsMesh.setColorAt(idx, spec.isRed ? cApproachMag : cApproachCyan);
  });
  blinkLedsMesh.instanceMatrix.needsUpdate = true;
  if (blinkLedsMesh.instanceColor) blinkLedsMesh.instanceColor.needsUpdate = true;
  root.add(blinkLedsMesh);

  // 2 Realistic Composite Parabolic Tracking Dishes (brushed metal bowl, dark carbon backing, metal feed horn)
  const dishPoints = [
    new THREE.Vector2(0.04, 0),
    new THREE.Vector2(1.0, 0.2),
    new THREE.Vector2(1.98, 0.58),
    new THREE.Vector2(2.6, 1.12),
  ];
  const dishGeo = trackGeo(new THREE.LatheGeometry(dishPoints, quality === 'low' ? 14 : 20));
  const dishFrontMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7b8696,
      metalness: 0.45,
      roughness: 0.36,
      side: THREE.FrontSide,
      envMapIntensity: 1.0,
    })
  );
  const dishBackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a202b,
      metalness: 0.3,
      roughness: 0.58,
      side: THREE.BackSide,
    })
  );

  const satelliteDishes: { pivot: THREE.Group; baseYaw: number; basePitch: number; speed: number }[] = [];
  [
    { y: 21.0, x: -4.6, z: 1.45, scale: 0.96, baseYaw: -0.45, basePitch: 0.72, speed: 0.19 },
    { y: 29.2, x: 3.95, z: -1.25, scale: 0.74, baseYaw: 1.25, basePitch: 0.62, speed: -0.26 },
  ].forEach((cfg) => {
    const boom = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(Math.abs(cfg.x) * 0.88, 0.28, 0.32)),
      matteSteelMat
    );
    boom.position.set(cfg.x * 0.5, cfg.y - 0.28, cfg.z * 0.5);
    root.add(boom);

    const gimbal = new THREE.Group();
    gimbal.position.set(cfg.x, cfg.y, cfg.z);
    gimbal.scale.setScalar(cfg.scale);

    const pedestal = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.36, 0.48, 0.92, 8)),
      carbonCompositeMat
    );
    pedestal.position.y = -0.38;
    gimbal.add(pedestal);

    const pivot = new THREE.Group();
    pivot.rotation.y = cfg.baseYaw;
    pivot.rotation.x = cfg.basePitch;

    const dishInner = new THREE.Mesh(dishGeo, dishFrontMat);
    const dishOuter = new THREE.Mesh(dishGeo, dishBackMat);
    pivot.add(dishInner, dishOuter);

    const horn = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 1.95, 6)), brushedAluminumMat);
    horn.position.y = 1.2;
    pivot.add(horn);

    const feedCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.16, 8, 8)), cyanFixtureMat);
    feedCap.position.y = 2.18;
    pivot.add(feedCap);

    gimbal.add(pivot);
    root.add(gimbal);
    satelliteDishes.push({ pivot, baseYaw: cfg.baseYaw, basePitch: cfg.basePitch, speed: cfg.speed });
  });

  // Upper Crown Bridge & Rotating Slotted-Waveguide Marine Radar Scanner
  const crownBridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 0.85, 1.95)), matteSteelMat);
  crownBridge.position.y = 39.2;
  crownBridge.castShadow = true;
  root.add(crownBridge);

  const radarPivot = new THREE.Group();
  radarPivot.position.y = 40.2;
  const radarBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.2, 0.46, 0.72)), brushedAluminumMat);
  radarPivot.add(radarBar);
  const radarFrontStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.5, 0.12, 0.76)), radarStripMat);
  radarPivot.add(radarFrontStrip);
  root.add(radarPivot);

  // Twin FAA-style Obstruction Warning Beacons + Communications Mast Spire
  const crownStrobes: THREE.Mesh[] = [];
  [-1.92, 1.92].forEach((sx) => {
    const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.1, 1.5, 6)), brushedAluminumMat);
    mast.position.set(sx, 40.4, 0);
    root.add(mast);

    const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 8, 8)), crownStrobeMat);
    bulb.position.set(sx, 41.25, 0);
    root.add(bulb);
    crownStrobes.push(bulb);
  });

  const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.065, 0.22, 6.8, 8)), brushedAluminumMat);
  spire.position.y = 43.3;
  root.add(spire);

  // Ultra-subtle microwave sky uplink trace + single hairline holographic telemetry ring
  const signalBeam = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.38, 0.96, 60, 10, 1, true)),
    beamMat
  );
  signalBeam.position.y = 74.0;
  root.add(signalBeam);

  const holoRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(4.0, 0.048, 6, 48)),
    holoRingSubtleMat
  );
  holoRing.rotation.x = Math.PI / 2;
  holoRing.position.y = 33.4;
  root.add(holoRing);

  // =========================================================================
  // 5. MODEST ARCHITECTURAL SIGNAGE ("COMMUNICATION NEXUS" & "01")
  // =========================================================================
  const badgeTex = createHoloSignTexture({
    width: 256,
    height: 150,
    eyebrow: 'OUTPOST',
    title: '01',
    accentHex: '#22c8de',
    secondaryHex: '#c83b78',
    compactBadge: true,
  });
  disposableTex.push(badgeTex);
  const badgeMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: badgeTex,
      transparent: true,
      side: THREE.DoubleSide,
    })
  );
  const badgeSign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.6, 2.1)), badgeMat);
  badgeSign.position.set(0, 4.9, 10.9);
  root.add(badgeSign);

  const nexusTex = createHoloSignTexture({
    width: 1024,
    height: 210,
    eyebrow: 'STATION 01 // RELAY',
    title: 'COMMUNICATION NEXUS',
    accentHex: '#22c8de',
    secondaryHex: '#c83b78',
  });
  disposableTex.push(nexusTex);
  const nexusSignMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: nexusTex,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
    })
  );
  const nexusSign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(9.8, 2.0)), nexusSignMat);
  nexusSign.position.set(0, 14.2, 5.15);
  root.add(nexusSign);

  // =========================================================================
  // 6. WORLD-SPACE MOTIVATED LIGHTING, RAYCAST HITBOX & SMOOTH SINGLE-CORE COLLIDER
  // =========================================================================
  // Motivated deck fixture light illuminating the rubberized landing markings cleanly
  const dockLight = new THREE.PointLight(0x6adcf0, 0.45, 34, 2);
  dockLight.position.set(0, 5.8, dockLocalZ - 2.6);
  root.add(dockLight);

  // Subtle architectural uplight on the communication tower truss
  const towerLight = new THREE.PointLight(0xd94885, 0.78, 38, 2);
  towerLight.position.set(0, 22.5, 2.6);
  root.add(towerLight);

  const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  const towerHitbox = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(12.2, 12.2, 44, 8)), hitMat);
  towerHitbox.position.y = 22;
  towerHitbox.userData = { zone };
  root.add(towerHitbox);

  const dockHitbox = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(11.4, 11.4, 7.5, 8)), hitMat);
  dockHitbox.position.set(0, 3.5, dockLocalZ);
  dockHitbox.userData = { zone };
  root.add(dockHitbox);

  // Single smooth circular core collider around main deck/tower (docking bay has 0 obstacles!)
  const colliders: StationCollider[] = [{ x: towerCenterX, z: towerCenterZ, radius: 12.2 }];

  let smoothApproach = 0;
  let lastDistToShip = 35;
  let lastDockDist = 35;
  let isDocked = false;

  const hoverSurfaceData: HoverSurfaceData = {
    centerX: dockCenterX,
    centerZ: dockCenterZ,
    surfaceY: WATER_LEVEL + 1.42,
    radius: 10.8,
    yaw: facingYaw,
    sides: 8,
  };

  const cosYaw = Math.cos(facingYaw);
  const sinYaw = Math.sin(facingYaw);
  const localXZToWorld = (lx: number, lz: number) => ({
    x: towerCenterX + lx * cosYaw + lz * sinYaw,
    z: towerCenterZ - lx * sinYaw + lz * cosYaw,
  });

  const worldLightA = new THREE.Vector3();
  const worldLightB = new THREE.Vector3();
  const waterColorA = new THREE.Color(0x1ac8e0);
  const waterColorB = new THREE.Color(0xd9367a);
  const tmpLightWorld = new THREE.Vector3();

  const lowDeckLight = localXZToWorld(0, dockLocalZ);
  worldLightA.set(lowDeckLight.x, WATER_LEVEL + 5.2, lowDeckLight.z);
  const highMastLight = localXZToWorld(0, 1.8);
  worldLightB.set(highMastLight.x, WATER_LEVEL + 28.0, highMastLight.z);

  const waterLightData: StationWaterLightData = {
    active: true,
    centerX: towerCenterX,
    centerZ: towerCenterZ,
    dockX: dockCenterX,
    dockZ: dockCenterZ,
    shadeRadius: 15.5,
    dockShadeRadius: 11.8,
    reflRadius: 115.0,
    lightA: worldLightA,
    colorA: waterColorA,
    lightB: worldLightB,
    colorB: waterColorB,
    accentStrength: 0.28,
    pylons,
  };

  return {
    id: zone.id,
    zone,
    group: root,
    hitboxes: [towerHitbox, dockHitbox],
    dockArea: {
      centerX: dockCenterX,
      centerZ: dockCenterZ,
      radius: 14.5,
      exitRadius: 17.0,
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
      lastDistToShip = Math.hypot(shipX - towerCenterX, shipZ - towerCenterZ);
      isDocked = distDock < 14.5;

      const targetApproach = THREE.MathUtils.clamp(1 - (distDock - 13.5) / 52.0, 0, 1);
      smoothApproach += (targetApproach - smoothApproach) * (1 - Math.exp(-dt * 4.5));

      const camDist = cameraPos.distanceTo(root.position);
      const nearLod = camDist < (quality === 'low' ? 110 : 155);

      // Subtle beam & radar / dish kinematics
      beamMat.uniforms.uTime.value = time;
      beamMat.uniforms.uIntensity.value = isSelected ? 1.15 : 0.8 + smoothApproach * 0.25;

      radarPivot.rotation.y = time * 0.86;
      satelliteDishes.forEach((d, idx) => {
        d.pivot.rotation.y = d.baseYaw + Math.sin(time * d.speed + idx * 1.3) * 0.52;
        d.pivot.rotation.x = d.basePitch + Math.cos(time * Math.abs(d.speed) * 0.7 + idx) * 0.08;
      });

      // Single restrained telemetry ring precession
      holoRing.rotation.z = time * 0.35;
      holoRing.rotation.x = Math.PI / 2 + Math.sin(time * 0.55) * 0.08;
      holoRing.position.y = 33.4 + Math.sin(time * 1.1) * 0.11;

      // Twin aviation beacons (clean dark-to-bright cycle)
      const strobeWave = 0.5 + 0.5 * Math.sin(time * 3.2);
      crownStrobeMat.emissiveIntensity = 0.25 + Math.pow(strobeWave, 5.0) * 1.65;

      // Gradually activate flush helideck guide pucks as the craft approaches
      const chaseSpeed = 2.0 + smoothApproach * 2.8;
      for (let i = 0; i < PUSS_COUNT; i++) {
        const wave = Math.pow(Math.max(0, Math.sin(time * chaseSpeed - i * 0.7)), 3.0);
        tmpCol.copy(cIdle).lerp(i % 2 === 0 ? cApproachCyan : cApproachMag, 0.15 + smoothApproach * 0.65);
        tmpCol.multiplyScalar(0.32 + smoothApproach * 0.52 + wave * (0.25 + smoothApproach * 0.35));
        puckLightsInst.setColorAt(i, tmpCol);
      }
      if (puckLightsInst.instanceColor) puckLightsInst.instanceColor.needsUpdate = true;

      const lodMult = nearLod ? 1.0 : Math.max(0, 1 - (camDist - 110) / 45);
      dockLight.intensity = (0.45 + smoothApproach * 1.15) * lodMult;
      towerLight.intensity = (isMobile ? 0.6 : 0.82) * lodMult;

      if (nearLod) {
        coolingFans.forEach((fan, idx) => {
          fan.rotation.y = time * (idx === 0 ? 3.8 : -4.2);
        });
        ledSpecs.forEach((spec, idx) => {
          const blink = Math.pow(Math.max(0, Math.sin(time * 2.6 + spec.phase)), 8.0);
          tmpCol.copy(spec.isRed ? cApproachMag : cApproachCyan);
          tmpCol.multiplyScalar(0.18 + blink * 0.68);
          blinkLedsMesh.setColorAt(idx, tmpCol);
        });
        if (blinkLedsMesh.instanceColor) blinkLedsMesh.instanceColor.needsUpdate = true;
      }

      tmpLightWorld.set(0, 5.2, dockLocalZ).applyMatrix4(root.matrixWorld);
      worldLightA.copy(tmpLightWorld);
    },
    setQuality: (nextQuality: GraphicsQuality) => {
      quality = nextQuality;
      towerLight.visible = nextQuality !== 'low' || !isMobile;
    },
    getWaterLightData: (): StationWaterLightData => {
      waterLightData.accentStrength = 0.24 + smoothApproach * 0.22;
      return waterLightData;
    },
    getHoverSurface: (): HoverSurfaceData | null => (lastDockDist < 54 ? hoverSurfaceData : null),
    getAudioTelemetry: (): StationAudioTelemetry => ({
      id: zone.id,
      humPos: { x: towerCenterX, y: WATER_LEVEL + 14.0, z: towerCenterZ },
      dockPos: { x: dockCenterX, y: WATER_LEVEL + 3.2, z: dockCenterZ },
      distance: lastDistToShip,
      approachFactor: smoothApproach,
      isDocked,
    }),
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
