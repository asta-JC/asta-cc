import * as THREE from 'three';

export function createHullTextures() {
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

function derivePlasmaPalette(accentHex: string) {
  const base = new THREE.Color(accentHex);
  const white = new THREE.Color(0xffffff);
  return {
    hotCore: base.clone().lerp(white, 0.56),
    midPlasma: base.clone(),
    tailEmber: base.clone().multiplyScalar(0.45),
  };
}

export function createPlasmaMaterial(isInner: boolean, accentHex = '#ff0033') {
  const pal = derivePlasmaPalette(accentHex);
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
      uHotCore: { value: pal.hotCore },
      uMidPlasma: { value: pal.midPlasma },
      uTailEmber: { value: pal.tailEmber },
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
      uniform vec3 uHotCore;
      uniform vec3 uMidPlasma;
      uniform vec3 uTailEmber;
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
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float edgeFade = pow(ndotv, mix(2.05, 1.2, uIsInner));

        float angle = vUv.x * 6.2831853;
        vec2 flowUv = vec2(cos(angle) * 1.4 + sin(angle) * 0.6, y * 4.5 - uTime * (4.5 + uSpeedNorm * 6.5));
        float n1 = vnoise(flowUv * 1.8);
        float n2 = vnoise(flowUv * 4.1 + vec2(3.7, -uTime * 3.2));
        float turb = n1 * 0.65 + n2 * 0.35;

        float machFreq = mix(18.0, 26.0, uSpeedNorm);
        float machWave = 0.5 + 0.5 * cos(y * machFreq - uTime * (7.0 + uSpeedNorm * 11.0));
        float mach = pow(machWave, 3.5) * exp(-y * 2.4) * (0.35 + 0.65 * uSpeedNorm);

        float entry = smoothstep(0.0, 0.05, y);
        float tailFade = pow(max(0.0, 1.0 - y), mix(1.45, 1.85, uIsInner));
        tailFade *= mix(0.65 + 0.55 * turb, 0.85 + 0.3 * turb, uIsInner);

        float alpha = edgeFade * entry * tailFade * uThrust;
        alpha += mach * edgeFade * uIsInner * 0.45 * uThrust;
        alpha = clamp(alpha, 0.0, 1.0);

        vec3 col = mix(uHotCore, uMidPlasma, smoothstep(0.04, mix(0.32, 0.55, uIsInner), y));
        col = mix(col, uTailEmber, smoothstep(0.45, 0.96, y));
        col += uHotCore * mach * 0.7;

        float intensity = mix(0.75, 1.35, uIsInner) * (0.78 + 0.22 * uSpeedNorm);
        gl_FragColor = vec4(col * intensity, alpha * mix(0.78, 0.94, uIsInner));
      }
    `,
  });
}

function createNameplateSprite(username: string, accentHex: string): {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
  redraw: (nextUsername: string, nextAccent: string, speaking?: boolean) => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  const draw = (text: string, color: string, speaking = false) => {
    const label = text.toUpperCase();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.font = '700 34px "Orbitron", ui-monospace, SFMono-Regular, monospace';
    const textWidth = ctx.measureText(label).width;
    const extraSpeakW = speaking ? 44 : 0;
    const pillW = Math.min(488, Math.max(240, textWidth + 102 + extraSpeakW));
    const pillH = 74;
    const x = (canvas.width - pillW) / 2;
    const y = (canvas.height - pillH) / 2;
    const cut = 14;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + pillW, y);
    ctx.lineTo(x + pillW, y + pillH - cut);
    ctx.lineTo(x + pillW - cut, y + pillH);
    ctx.lineTo(x, y + pillH);
    ctx.lineTo(x, y + cut);
    ctx.closePath();

    ctx.fillStyle = speaking ? 'rgba(4, 18, 14, 0.9)' : 'rgba(6, 9, 18, 0.84)';
    ctx.fill();

    ctx.lineWidth = speaking ? 4 : 3;
    ctx.strokeStyle = speaking ? '#00ff88' : color;
    ctx.shadowColor = speaking ? '#00ff88' : color;
    ctx.shadowBlur = speaking ? 20 : 14;
    ctx.stroke();
    ctx.restore();

    // Glowing green online indicator dot
    const dotX = x + 32;
    const dotY = y + pillH / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(dotX, dotY, speaking ? 9.5 : 8, 0, Math.PI * 2);
    ctx.fillStyle = '#00ff88';
    ctx.shadowColor = '#00ff88';
    ctx.shadowBlur = speaking ? 18 : 14;
    ctx.fill();
    ctx.restore();

    // Username text
    ctx.save();
    ctx.font = '700 34px "Orbitron", ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4f6fc';
    ctx.shadowColor = speaking ? '#00ff88' : color;
    ctx.shadowBlur = 8;
    ctx.fillText(label, dotX + 24, dotY + 2);
    ctx.restore();

    // Voice wave bars when speaking
    if (speaking) {
      const barsX = x + pillW - 50;
      const heights = [14, 28, 20];
      ctx.save();
      ctx.fillStyle = '#00ff88';
      ctx.shadowColor = '#00ff88';
      ctx.shadowBlur = 10;
      heights.forEach((h, i) => {
        ctx.fillRect(barsX + i * 9, dotY - h / 2, 5, h);
      });
      ctx.restore();
    }

    texture.needsUpdate = true;
  };

  draw(username, accentHex, false);

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const sprite = new THREE.Sprite(material);
  sprite.position.set(0, 4.1, 0);
  sprite.scale.set(9.4, 2.35, 1);

  return { sprite, texture, material, redraw: draw };
}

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

export interface KrakenShipMaterials {
  obsidianHull: THREE.MeshStandardMaterial;
  matteCarbon: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  chromeDark: THREE.MeshStandardMaterial;
  crimsonArmor: THREE.MeshStandardMaterial;
  canopyGlass: THREE.MeshStandardMaterial;
  neonRed: THREE.MeshStandardMaterial;
  neonCore: THREE.MeshStandardMaterial;
  neonSoft: THREE.MeshStandardMaterial;
  holoWire: THREE.MeshBasicMaterial;
}

export interface KrakenShipBuildOptions {
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  accentColor?: string;
  isRemote?: boolean;
  username?: string;
  includeWireframe?: boolean;
}

export interface KrakenShipInstance {
  shipRoot: THREE.Group;
  shipBody: THREE.Group;
  materials: KrakenShipMaterials;
  thrusterGroups: THREE.Group[];
  exhaustPlumes: THREE.Mesh[];
  exhaustCores: THREE.Mesh[];
  plasmaMaterials: THREE.ShaderMaterial[];
  thrusterLights: THREE.PointLight[];
  blinkingLights: { mat: THREE.MeshStandardMaterial; offset: number }[];
  wireframeGroup: THREE.Group | null;
  nameplateSprite: THREE.Sprite | null;
  setAccentColor: (accentHex: string, username?: string) => void;
  setSpeaking: (speaking: boolean) => void;
  dispose: () => void;
}

export function createKrakenShip(options: KrakenShipBuildOptions): KrakenShipInstance {
  const {
    bumpMap,
    roughnessMap,
    accentColor = '#ff0033',
    isRemote = false,
    username = '',
    includeWireframe = !isRemote,
  } = options;

  let currentAccentHex = accentColor;
  let currentUsername = username;
  let currentSpeaking = false;

  const accent = new THREE.Color(accentColor);
  const white = new THREE.Color(0xffffff);
  const armorCol = accent.clone().multiplyScalar(0.58);
  const armorEmissive = accent.clone().multiplyScalar(0.22);
  const coreCol = accent.clone().lerp(white, 0.52);
  const softCol = accent.clone().multiplyScalar(0.8);
  const canopyCol = accent.clone().multiplyScalar(0.14);

  const materials: KrakenShipMaterials = {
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
      color: armorCol,
      emissive: armorEmissive,
      emissiveIntensity: 0.9,
      metalness: 0.72,
      roughness: 0.3,
      bumpMap,
      bumpScale: 0.015,
    }),
    canopyGlass: new THREE.MeshStandardMaterial({
      color: canopyCol,
      metalness: 0.35,
      roughness: 0.08,
      transparent: true,
      opacity: 0.84,
    }),
    neonRed: new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 3.4,
      roughness: 0.2,
      metalness: 0.1,
    }),
    neonCore: new THREE.MeshStandardMaterial({
      color: coreCol,
      emissive: accent,
      emissiveIntensity: 5.5,
      roughness: 0.1,
    }),
    neonSoft: new THREE.MeshStandardMaterial({
      color: softCol,
      emissive: accent,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    }),
    holoWire: new THREE.MeshBasicMaterial({
      color: accent,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
    }),
  };

  const shipRoot = new THREE.Group();
  shipRoot.rotation.order = 'YXZ';
  shipRoot.scale.setScalar(0.55);

  const shipBody = new THREE.Group();
  shipRoot.add(shipBody);

  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // A. Central Fuselage
  const coreUpperGeo = trackGeo(
    createFlatExtrude([
      [0, 4.6], [0.75, 3.6], [1.45, 1.5], [1.65, -2.0],
      [1.35, -4.7], [-1.35, -4.7], [-1.65, -2.0], [-1.45, 1.5], [-0.75, 3.6],
    ], 0.72, 0.14)
  );
  const coreUpper = new THREE.Mesh(coreUpperGeo, materials.obsidianHull);
  coreUpper.position.y = 0.18;
  shipBody.add(coreUpper);

  const coreLowerGeo = trackGeo(
    createFlatExtrude([
      [0, 4.1], [0.65, 3.0], [1.25, 1.0], [1.4, -2.2],
      [1.1, -4.5], [-1.1, -4.5], [-1.4, -2.2], [-1.25, 1.0], [-0.65, 3.0],
    ], 0.52, 0.12)
  );
  const coreLower = new THREE.Mesh(coreLowerGeo, materials.matteCarbon);
  coreLower.position.y = -0.32;
  shipBody.add(coreLower);

  const spineCarapaceGeo = trackGeo(
    createFlatExtrude([
      [0, 0.3], [0.85, -0.3], [1.05, -2.8], [0.75, -4.6],
      [-0.75, -4.6], [-1.05, -2.8], [-0.85, -0.3],
    ], 0.42, 0.09)
  );
  const spineCarapace = new THREE.Mesh(spineCarapaceGeo, materials.obsidianHull);
  spineCarapace.position.y = 0.68;
  shipBody.add(spineCarapace);

  const spineChannel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.09, 3.8)), materials.neonRed);
  spineChannel.position.set(0, 0.94, -2.35);
  shipBody.add(spineChannel);

  for (let i = 0; i < 8; i++) {
    const zPos = -0.75 - i * 0.44;
    const rib = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.18 - i * 0.035, 0.14, 0.16)),
      materials.gunmetal
    );
    rib.position.set(0, 0.92, zPos);
    rib.rotation.x = 0.25;
    shipBody.add(rib);

    const ventGlow = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.85 - i * 0.025, 0.04, 0.09)),
      materials.neonSoft
    );
    ventGlow.position.set(0, 0.89, zPos - 0.16);
    shipBody.add(ventGlow);
  }

  // B. Twin Forward Split Mandibles
  addMirrored(shipBody, (side) => {
    const group = new THREE.Group();
    const mandibleGeo = trackGeo(
      createFlatExtrude([
        [side * 0.32, 7.6], [side * 0.56, 7.1], [side * 1.28, 3.6],
        [side * 1.48, 1.4], [side * 0.52, 1.6], [side * 0.34, 4.4], [side * 0.22, 6.9],
      ], 0.36, 0.07)
    );
    const blade = new THREE.Mesh(mandibleGeo, materials.obsidianHull);
    blade.position.y = 0.02;
    group.add(blade);

    const topPlateGeo = trackGeo(
      createFlatExtrude([
        [side * 0.42, 6.7], [side * 0.88, 3.8], [side * 1.02, 2.0],
        [side * 0.58, 2.2], [side * 0.38, 4.8],
      ], 0.12, 0.03)
    );
    const topPlate = new THREE.Mesh(topPlateGeo, materials.crimsonArmor);
    topPlate.position.y = 0.26;
    group.add(topPlate);

    const innerNeon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.12, 4.2)), materials.neonRed);
    innerNeon.position.set(side * 0.31, 0.04, 4.75);
    innerNeon.rotation.y = side * -0.045;
    group.add(innerNeon);

    const tipLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 0.06, 0.7)), materials.neonCore);
    tipLight.position.set(side * 0.36, 0.18, 7.05);
    tipLight.rotation.y = side * -0.14;
    group.add(tipLight);

    const piston = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 2.2, 8)), materials.chromeDark);
    piston.rotation.x = Math.PI / 2;
    piston.position.set(side * 0.25, -0.16, 4.2);
    group.add(piston);

    return group;
  });

  const sensorPod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.18, 1.5, 6)), materials.gunmetal);
  sensorPod.rotation.x = Math.PI / 2;
  sensorPod.position.set(0, -0.04, 4.85);
  shipBody.add(sensorPod);

  const sensorEye = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 12)), materials.neonCore);
  sensorEye.rotation.x = Math.PI / 2;
  sensorEye.position.set(0, -0.04, 5.62);
  shipBody.add(sensorEye);

  // C. Cockpit Canopy
  const cockpitGroup = new THREE.Group();
  cockpitGroup.position.set(0, 0.62, 1.35);
  shipBody.add(cockpitGroup);

  const collarGeo = trackGeo(
    createFlatExtrude([
      [0, 2.2], [0.66, 1.2], [0.76, -1.4], [-0.76, -1.4], [-0.66, 1.2],
    ], 0.24, 0.06)
  );
  cockpitGroup.add(new THREE.Mesh(collarGeo, materials.gunmetal));

  const canopyGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.72, 3.15, 6, 1));
  canopyGeo.rotateX(Math.PI / 2);
  canopyGeo.scale(1.02, 0.66, 1.0);
  const canopy = new THREE.Mesh(canopyGeo, materials.canopyGlass);
  canopy.position.set(0, 0.34, 0.05);
  canopy.rotation.x = 0.09;
  cockpitGroup.add(canopy);

  [-0.75, 0.15, 0.95].forEach((zOff, idx) => {
    const scale = 1.0 - idx * 0.16;
    const arch = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.58 * scale, 0.045, 6, 6, Math.PI)),
      materials.obsidianHull
    );
    arch.position.set(0, 0.12, zOff);
    arch.scale.set(1.12, 0.85, 1);
    cockpitGroup.add(arch);
  });

  const canopySpine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.08, 2.75)), materials.obsidianHull);
  canopySpine.position.set(0, 0.61, 0.18);
  canopySpine.rotation.x = 0.14;
  cockpitGroup.add(canopySpine);

  const pilotSeat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.56, 0.45)), materials.matteCarbon);
  pilotSeat.position.set(0, 0.26, -0.35);
  pilotSeat.rotation.x = -0.25;
  cockpitGroup.add(pilotSeat);

  const hudScreen = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.56, 0.24)), materials.neonRed);
  hudScreen.position.set(0, 0.34, 0.68);
  hudScreen.rotation.x = -0.4;
  cockpitGroup.add(hudScreen);

  addMirrored(cockpitGroup, (side) => {
    const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.05, 2.2)), materials.neonRed);
    strip.position.set(side * 0.68, 0.16, 0.0);
    strip.rotation.y = side * -0.09;
    return strip;
  });

  // D. Heavy Side Intakes
  addMirrored(shipBody, (side) => {
    const nacelle = new THREE.Group();
    const housingGeo = trackGeo(
      createFlatExtrude([
        [side * 1.25, 2.75], [side * 2.15, 2.15], [side * 2.45, -1.6],
        [side * 1.95, -4.3], [side * 1.15, -4.3], [side * 1.15, 2.2],
      ], 0.86, 0.1)
    );
    const housing = new THREE.Mesh(housingGeo, materials.obsidianHull);
    housing.position.y = 0.05;
    nacelle.add(housing);

    const intakeFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.62, 0.35)), materials.gunmetal);
    intakeFrame.position.set(side * 1.72, 0.06, 2.42);
    intakeFrame.rotation.y = side * -0.22;
    nacelle.add(intakeFrame);

    const intakeGlow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.38, 0.14)), materials.neonRed);
    intakeGlow.position.set(side * 1.72, 0.06, 2.48);
    intakeGlow.rotation.y = side * -0.22;
    nacelle.add(intakeGlow);

    for (let s = -1; s <= 1; s++) {
      const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.055, 0.24)), materials.matteCarbon);
      slat.position.set(side * 1.73, 0.06 + s * 0.13, 2.54);
      slat.rotation.y = side * -0.22;
      nacelle.add(slat);
    }

    const sideNeon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.09, 4.6)), materials.neonRed);
    sideNeon.position.set(side * 2.38, 0.28, -0.8);
    nacelle.add(sideNeon);

    for (let i = 0; i < 4; i++) {
      const pod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.16, 0.65)), materials.gunmetal);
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

    const mainWingGeo = trackGeo(
      createFlatExtrude([
        [side * 1.95, 1.35], [side * 6.55, -2.55], [side * 6.75, -3.75],
        [side * 4.55, -4.35], [side * 3.85, -3.45], [side * 1.95, -3.95],
      ], 0.22, 0.05)
    );
    const mainWing = new THREE.Mesh(mainWingGeo, materials.obsidianHull);
    mainWing.position.y = -0.02;
    wingGroup.add(mainWing);

    const upperPlateGeo = trackGeo(
      createFlatExtrude([
        [side * 2.15, 0.55], [side * 5.25, -2.1], [side * 5.15, -3.25], [side * 2.15, -2.85],
      ], 0.14, 0.04)
    );
    const upperPlate = new THREE.Mesh(upperPlateGeo, materials.matteCarbon);
    upperPlate.position.y = 0.16;
    wingGroup.add(upperPlate);

    const accentPlateGeo = trackGeo(
      createFlatExtrude([
        [side * 2.65, -0.35], [side * 4.65, -2.05], [side * 4.35, -2.55], [side * 2.65, -1.35],
      ], 0.06, 0.015)
    );
    const accentPlate = new THREE.Mesh(accentPlateGeo, materials.crimsonArmor);
    accentPlate.position.y = 0.25;
    wingGroup.add(accentPlate);

    const leadingStart = new THREE.Vector3(side * 2.15, 0.04, 1.25);
    const leadingEnd = new THREE.Vector3(side * 6.5, 0.04, -2.5);
    const leadNeon = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.075, 0.075, leadingStart.distanceTo(leadingEnd))),
      materials.neonRed
    );
    leadNeon.position.copy(leadingStart.clone().add(leadingEnd).multiplyScalar(0.5));
    leadNeon.lookAt(leadingEnd);
    wingGroup.add(leadNeon);

    const traceStart = new THREE.Vector3(side * 2.4, 0.26, -0.9);
    const traceEnd = new THREE.Vector3(side * 5.4, 0.12, -3.15);
    const traceNeon = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.05, 0.04, traceStart.distanceTo(traceEnd))),
      materials.neonSoft
    );
    traceNeon.position.copy(traceStart.clone().add(traceEnd).multiplyScalar(0.5));
    traceNeon.lookAt(traceEnd);
    wingGroup.add(traceNeon);

    const wingletGeo = trackGeo(
      createSideExtrude([
        [-2.35, 0.35], [-3.95, 0.15], [-4.95, -1.25], [-3.75, -1.35], [-2.55, -0.25],
      ], 0.14, 0.03)
    );
    const winglet = new THREE.Mesh(wingletGeo, materials.obsidianHull);
    winglet.position.set(side * 6.62, -0.05, 0);
    winglet.rotation.z = side * 0.24;
    wingGroup.add(winglet);

    const wingletEdge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 1.55, 0.08)), materials.neonRed);
    wingletEdge.position.set(side * 6.82, -0.62, -4.35);
    wingletEdge.rotation.z = side * 0.24;
    wingletEdge.rotation.x = 0.56;
    wingGroup.add(wingletEdge);

    const tipSpear = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.02, 0.065, 2.2, 8)), materials.chromeDark);
    tipSpear.rotation.x = Math.PI / 2;
    tipSpear.position.set(side * 6.6, 0.04, -2.05);
    wingGroup.add(tipSpear);

    const strobeMat = materials.neonCore.clone();
    const strobe = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.075, 10, 10)), strobeMat);
    strobe.position.set(side * 6.6, 0.04, -0.92);
    wingGroup.add(strobe);
    blinkingLights.push({ mat: strobeMat, offset: side > 0 ? 0 : Math.PI });

    for (let h = 0; h < 2; h++) {
      const actuator = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 8)), materials.gunmetal);
      actuator.rotation.x = Math.PI / 2;
      actuator.position.set(side * (3.1 + h * 1.4), -0.18, -3.55 - h * 0.45);
      wingGroup.add(actuator);
    }

    // Railguns
    const gunGroup = new THREE.Group();
    gunGroup.position.set(side * 3.15, -0.48, -0.6);

    const pylon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.44, 1.55)), materials.gunmetal);
    pylon.position.set(0, 0.22, -0.1);
    gunGroup.add(pylon);

    gunGroup.add(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.34, 2.3)), materials.matteCarbon));

    [-0.1, 0.1].forEach((bx) => {
      const barrel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.14, 2.9)), materials.chromeDark);
      barrel.position.set(bx, 0, 1.65);
      gunGroup.add(barrel);
    });

    const railGlow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.055, 0.06, 2.65)), materials.neonRed);
    railGlow.position.set(0, 0, 1.6);
    gunGroup.add(railGlow);

    for (let r = 0; r < 4; r++) {
      const ring = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.22, 0.08)), materials.gunmetal);
      ring.position.set(0, 0, 1.15 + r * 0.52);
      gunGroup.add(ring);
    }

    wingGroup.add(gunGroup);
    return wingGroup;
  });

  // G. Twin Canted Dorsal Tail Fins
  addMirrored(shipBody, (side) => {
    const finGroup = new THREE.Group();
    const finGeo = trackGeo(
      createSideExtrude([
        [-1.3, 0.0], [-4.5, 0.0], [-5.35, 1.85], [-4.35, 1.98], [-2.35, 0.55],
      ], 0.12, 0.03)
    );
    finGroup.add(new THREE.Mesh(finGeo, materials.obsidianHull));

    const finNeon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.06, 1.05)), materials.neonRed);
    finNeon.position.set(0, 1.9, -4.85);
    finNeon.rotation.x = 0.12;
    finGroup.add(finNeon);

    const antenna = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.035, 0.85, 6)), materials.chromeDark);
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
      trackGeo(new THREE.CylinderGeometry(0.76, 0.64, 1.15, 12, 1, true)),
      materials.gunmetal
    );
    shroud.rotation.x = Math.PI / 2;
    engineGroup.add(shroud);

    const petalCount = 12;
    const petalGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.72));
    for (let i = 0; i < petalCount; i++) {
      const angle = (i / petalCount) * Math.PI * 2;
      const petal = new THREE.Mesh(
        petalGeo,
        i % 2 === 0 ? materials.obsidianHull : materials.chromeDark
      );
      const r = 0.62;
      petal.position.set(Math.cos(angle) * r, Math.sin(angle) * r, -0.52);
      petal.rotation.z = angle + Math.PI / 2;
      petal.rotation.x = 0.16;
      engineGroup.add(petal);
    }

    const glowRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.49, 0.055, 10, 24)), materials.neonCore);
    glowRing.position.z = -0.58;
    engineGroup.add(glowRing);

    const coreDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.48, 24)), materials.neonCore);
    coreDisc.rotation.y = Math.PI;
    coreDisc.position.z = -0.35;
    engineGroup.add(coreDisc);

    // Multi-layered volumetric plasma exhaust (outer sheath + hot Mach-diamond core)
    const plumeGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.45, 3.8, 24, 14, true));
    plumeGeo.rotateX(-Math.PI / 2);
    plumeGeo.translate(0, 0, -1.9);
    const outerPlasmaMat = createPlasmaMaterial(false, accentColor);
    plasmaMaterials.push(outerPlasmaMat);
    const plume = new THREE.Mesh(plumeGeo, outerPlasmaMat);
    plume.position.z = -0.44;
    engineGroup.add(plume);
    exhaustPlumes.push(plume);

    const innerGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.23, 2.6, 18, 10, true));
    innerGeo.rotateX(-Math.PI / 2);
    innerGeo.translate(0, 0, -1.3);
    const innerPlasmaMat = createPlasmaMaterial(true, accentColor);
    plasmaMaterials.push(innerPlasmaMat);
    const innerPlume = new THREE.Mesh(innerGeo, innerPlasmaMat);
    innerPlume.position.z = -0.40;
    engineGroup.add(innerPlume);
    exhaustCores.push(innerPlume);

    if (!isRemote) {
      const eLight = new THREE.PointLight(accent, 1.8, 10, 2);
      eLight.position.set(0, 0, -1.5);
      engineGroup.add(eLight);
      thrusterLights.push(eLight);
    }
    thrusterGroups.push(engineGroup);

    return engineGroup;
  });

  const auxHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 0.42, 0.7)), materials.gunmetal);
  auxHousing.position.set(0, -0.05, -4.85);
  shipBody.add(auxHousing);

  const auxGlow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.58, 0.24)), materials.neonRed);
  auxGlow.rotation.y = Math.PI;
  auxGlow.position.set(0, -0.05, -5.21);
  shipBody.add(auxGlow);

  // I. Ventral Reactor & Greebles
  const ventralRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.58, 0.08, 8, 6)), materials.gunmetal);
  ventralRing.rotation.x = Math.PI / 2;
  ventralRing.position.set(0, -0.62, -0.85);
  shipBody.add(ventralRing);

  const ventralCore = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 6)), materials.neonRed);
  ventralCore.position.set(0, -0.61, -0.85);
  shipBody.add(ventralCore);

  addMirrored(shipBody, (side) => {
    const greebles = new THREE.Group();
    const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.85, 6));
    const ledGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.03, 0.14));
    for (let i = 0; i < 6; i++) {
      const pipe = new THREE.Mesh(pipeGeo, materials.chromeDark);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(side * (0.82 + (i % 2) * 0.12), -0.58, -3.5 + i * 0.95);
      greebles.add(pipe);
    }
    for (let j = 0; j < 5; j++) {
      const led = new THREE.Mesh(ledGeo, materials.neonRed);
      led.position.set(side * 1.48, -0.15, 2.2 - j * 1.15);
      greebles.add(led);
    }
    return greebles;
  });

  // J. Holographic Wireframe Overlay (local ship only)
  let wireframeGroup: THREE.Group | null = null;
  if (includeWireframe) {
    wireframeGroup = new THREE.Group();
    wireframeGroup.visible = false;
    shipBody.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        !exhaustPlumes.includes(child) &&
        !exhaustCores.includes(child)
      ) {
        if (!isRemote) child.castShadow = true;
        const wMesh = new THREE.Mesh(child.geometry, materials.holoWire);
        child.updateWorldMatrix(true, false);
        wMesh.applyMatrix4(child.matrixWorld);
        wMesh.scale.multiplyScalar(1.006);
        wireframeGroup!.add(wMesh);
      }
    });
    shipRoot.add(wireframeGroup);
  } else if (!isRemote) {
    shipBody.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        !exhaustPlumes.includes(child) &&
        !exhaustCores.includes(child)
      ) {
        child.castShadow = true;
      }
    });
  }

  // K. Floating Pilot Nameplate Sprite (remote ships)
  const nameplate = isRemote && username ? createNameplateSprite(username, accentColor) : null;
  if (nameplate) {
    shipRoot.add(nameplate.sprite);
  }

  const setAccentColor = (nextHex: string, nextUsername?: string) => {
    currentAccentHex = nextHex;
    if (nextUsername !== undefined) currentUsername = nextUsername;
    const next = new THREE.Color(nextHex);
    const nextCore = next.clone().lerp(white, 0.52);
    materials.neonRed.color.copy(next);
    materials.neonRed.emissive.copy(next);
    materials.neonCore.color.copy(nextCore);
    materials.neonCore.emissive.copy(next);
    materials.neonSoft.color.copy(next).multiplyScalar(0.8);
    materials.neonSoft.emissive.copy(next);
    materials.crimsonArmor.color.copy(next).multiplyScalar(0.58);
    materials.crimsonArmor.emissive.copy(next).multiplyScalar(0.22);
    materials.canopyGlass.color.copy(next).multiplyScalar(0.14);
    materials.holoWire.color.copy(next);
    blinkingLights.forEach(({ mat }) => {
      mat.color.copy(nextCore);
      mat.emissive.copy(next);
    });
    thrusterLights.forEach((light) => {
      light.color.copy(next);
    });
    const pal = derivePlasmaPalette(nextHex);
    plasmaMaterials.forEach((pm) => {
      pm.uniforms.uHotCore.value.copy(pal.hotCore);
      pm.uniforms.uMidPlasma.value.copy(pal.midPlasma);
      pm.uniforms.uTailEmber.value.copy(pal.tailEmber);
    });
    if (nameplate && currentUsername) {
      nameplate.redraw(currentUsername, nextHex, currentSpeaking);
    }
  };

  const setSpeaking = (speaking: boolean) => {
    if (speaking === currentSpeaking) return;
    currentSpeaking = speaking;
    if (nameplate && currentUsername) {
      nameplate.redraw(currentUsername, currentAccentHex, currentSpeaking);
    }
  };

  return {
    shipRoot,
    shipBody,
    materials,
    thrusterGroups,
    exhaustPlumes,
    exhaustCores,
    plasmaMaterials,
    thrusterLights,
    blinkingLights,
    wireframeGroup,
    nameplateSprite: nameplate ? nameplate.sprite : null,
    setAccentColor,
    setSpeaking,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      Object.values(materials).forEach((m) => m.dispose());
      blinkingLights.forEach(({ mat }) => mat.dispose());
      plasmaMaterials.forEach((m) => m.dispose());
      if (nameplate) {
        nameplate.texture.dispose();
        nameplate.material.dispose();
      }
    },
  };
}
