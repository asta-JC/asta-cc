import * as THREE from 'three';
import type { StationCollider } from './types';

export interface StationTextureSet {
  metalBumpMap: THREE.CanvasTexture;
  metalRoughMap: THREE.CanvasTexture;
  grateAlphaMap: THREE.CanvasTexture;
}

/**
 * Generates shared procedural painted-steel, louver vent, and walkway grating maps
 * calibrated for physically grounded roughness variation without plastic sheen.
 */
export function createStationTextures(): StationTextureSet {
  const size = 512;
  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#929292';
  rCtx.fillRect(0, 0, size, size);

  // Fine brushed steel & weathered surface micro-grain
  bCtx.strokeStyle = 'rgba(255,255,255,0.03)';
  bCtx.lineWidth = 1;
  for (let y = 0; y < size; y += 5) {
    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.lineTo(size, y);
    bCtx.stroke();
  }

  const plates: [number, number, number, number][] = [
    [10, 10, 236, 152],
    [258, 10, 244, 152],
    [10, 174, 154, 162],
    [176, 174, 326, 162],
    [10, 348, 294, 154],
    [316, 348, 186, 154],
  ];

  plates.forEach(([x, y, w, h], idx) => {
    bCtx.fillStyle = idx % 2 === 0 ? '#8d8d8d' : '#737373';
    bCtx.fillRect(x, y, w, h);

    // Vary plate roughness cleanly (matte painted steel vs slightly smoother brushed panels)
    rCtx.fillStyle = idx % 3 === 0 ? '#787878' : idx % 3 === 1 ? '#9d9d9d' : '#b4b4b4';
    rCtx.fillRect(x, y, w, h);

    bCtx.strokeStyle = '#242424';
    bCtx.lineWidth = 3;
    bCtx.strokeRect(x, y, w, h);

    bCtx.strokeStyle = '#a8a8a8';
    bCtx.lineWidth = 1;
    bCtx.strokeRect(x + 3, y + 3, w - 6, h - 6);

    // Subtle edge wear & bolts
    bCtx.fillStyle = '#2e2e2e';
    const rOff = 10;
    [
      [x + rOff, y + rOff],
      [x + w - rOff, y + rOff],
      [x + rOff, y + h - rOff],
      [x + w - rOff, y + h - rOff],
    ].forEach(([rx, ry]) => {
      bCtx.beginPath();
      bCtx.arc(rx, ry, 2, 0, Math.PI * 2);
      bCtx.fill();
    });

    if (idx % 2 === 1) {
      bCtx.fillStyle = '#2e2e2e';
      rCtx.fillStyle = '#c4c4c4';
      for (let vy = y + 28; vy < y + h - 22; vy += 13) {
        bCtx.fillRect(x + 18, vy, w - 36, 4.5);
        rCtx.fillRect(x + 18, vy, w - 36, 4.5);
      }
    }
  });

  const metalBumpMap = new THREE.CanvasTexture(bCanvas);
  metalBumpMap.wrapS = metalBumpMap.wrapT = THREE.RepeatWrapping;
  metalBumpMap.repeat.set(2, 2);

  const metalRoughMap = new THREE.CanvasTexture(rCanvas);
  metalRoughMap.wrapS = metalRoughMap.wrapT = THREE.RepeatWrapping;
  metalRoughMap.repeat.set(2, 2);

  // Industrial steel deck grating map
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 128;
  gCanvas.height = 128;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.fillStyle = '#222222';
  gCtx.fillRect(0, 0, 128, 128);
  gCtx.strokeStyle = '#d4d4d4';
  gCtx.lineWidth = 3;
  for (let i = 0; i <= 128; i += 16) {
    gCtx.beginPath();
    gCtx.moveTo(i, 0);
    gCtx.lineTo(i, 128);
    gCtx.moveTo(0, i);
    gCtx.lineTo(128, i);
    gCtx.stroke();
  }
  const grateAlphaMap = new THREE.CanvasTexture(gCanvas);
  grateAlphaMap.wrapS = grateAlphaMap.wrapT = THREE.RepeatWrapping;
  grateAlphaMap.repeat.set(4, 4);

  return { metalBumpMap, metalRoughMap, grateAlphaMap };
}

export interface AncientStoneTextureSet {
  albedoMap: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
  carveGlowMask: THREE.DataTexture;
}

/**
 * Generates a cohesive 5-map PBR suite (albedo, tangent-space Sobel normal,
 * non-metallic stone roughness, crevice ambient occlusion, and lower-channel glow mask)
 * driven by a unified 512x1024 architectural height field matching ancient carved basalt.
 */
export function createAncientObeliskTextures(): AncientStoneTextureSet {
  const W = 512;
  const H = 1024;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = W;
  hCanvas.height = H;
  const ctx = hCanvas.getContext('2d')!;

  // Raised weathered stone datum = 216
  ctx.fillStyle = 'rgb(216, 216, 216)';
  ctx.fillRect(0, 0, W, H);

  // Subtle macro erosion patches across natural basalt
  for (let i = 0; i < 65; i++) {
    const px = (i * 173 + 29) % W;
    const py = (i * 317 + 53) % H;
    const rad = 28 + (i % 6) * 18;
    const g = ctx.createRadialGradient(px, py, 2, px, py, rad);
    const val = i % 2 === 0 ? 228 : 196;
    g.addColorStop(0, `rgba(${val},${val},${val},0.35)`);
    g.addColorStop(1, 'rgba(216,216,216,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  // Helper to carve chamfered geometric paths symmetrically across vertical axis x = W/2
  const carveBeveledPath = (drawFn: (mirrorSign: 1 | -1) => void, outerW: number, innerW: number) => {
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ([-1, 1] as const).forEach((s) => {
      // Chamfer lip bevel
      ctx.strokeStyle = 'rgb(132, 132, 132)';
      ctx.lineWidth = outerW;
      ctx.beginPath();
      drawFn(s);
      ctx.stroke();

      // Deep carved stone trough
      ctx.strokeStyle = 'rgb(42, 42, 42)';
      ctx.lineWidth = innerW;
      ctx.beginPath();
      drawFn(s);
      ctx.stroke();
    });
  };

  const cx = W * 0.5;

  // Outer vertical pilaster frame channels
  carveBeveledPath((s) => {
    ctx.moveTo(cx + s * 212, 24);
    ctx.lineTo(cx + s * 212, H - 24);
    ctx.moveTo(cx + s * 190, 44);
    ctx.lineTo(cx + s * 190, H - 44);
  }, 11, 5);

  // Divider horizontal lintel bands separating the 5 carved registers
  [185, 395, 620, 835].forEach((yBand) => {
    carveBeveledPath((s) => {
      ctx.moveTo(cx, yBand);
      ctx.lineTo(cx + s * 190, yBand);
      ctx.moveTo(cx + s * 18, yBand + 14);
      ctx.lineTo(cx + s * 176, yBand + 14);
    }, 10, 4.5);
  });

  // Register 1 (y: 44..178) — Nested geometric triangular chevrons & axial conduit
  carveBeveledPath((s) => {
    ctx.moveTo(cx, 54);
    ctx.lineTo(cx + s * 155, 166);
    ctx.lineTo(cx + s * 24, 166);
    ctx.moveTo(cx, 88);
    ctx.lineTo(cx + s * 98, 152);
    ctx.lineTo(cx + s * 30, 152);
    ctx.moveTo(cx + s * 155, 58);
    ctx.lineTo(cx + s * 155, 126);
  }, 10, 4.5);

  // Register 2 (y: 210..380) — Interlocking ancient stepped meander frames
  carveBeveledPath((s) => {
    ctx.moveTo(cx + s * 18, 222);
    ctx.lineTo(cx + s * 168, 222);
    ctx.lineTo(cx + s * 168, 368);
    ctx.lineTo(cx + s * 18, 368);

    ctx.moveTo(cx + s * 42, 244);
    ctx.lineTo(cx + s * 144, 244);
    ctx.lineTo(cx + s * 144, 304);
    ctx.lineTo(cx + s * 78, 304);
    ctx.lineTo(cx + s * 78, 272);
    ctx.lineTo(cx + s * 112, 272);

    ctx.moveTo(cx + s * 42, 348);
    ctx.lineTo(cx + s * 144, 348);
    ctx.lineTo(cx + s * 144, 322);
    ctx.lineTo(cx + s * 42, 322);
    ctx.lineTo(cx + s * 42, 272);
  }, 11, 5);

  // Register 3 (y: 418..605) — Symmetrical diamond-chevron glyph & sacred axial triad
  carveBeveledPath((s) => {
    ctx.moveTo(cx, 428);
    ctx.lineTo(cx + s * 154, 474);
    ctx.lineTo(cx + s * 154, 558);
    ctx.lineTo(cx, 598);

    ctx.moveTo(cx, 456);
    ctx.lineTo(cx + s * 92, 514);
    ctx.lineTo(cx, 572);

    ctx.moveTo(cx + s * 48, 434);
    ctx.lineTo(cx + s * 48, 588);

    ctx.moveTo(cx + s * 124, 488);
    ctx.lineTo(cx + s * 124, 544);
    ctx.lineTo(cx + s * 86, 544);
  }, 10.5, 4.8);

  // Register 4 (y: 644..818) — Angular labyrinthine conduits & lower energy channel frame
  carveBeveledPath((s) => {
    ctx.moveTo(cx + s * 22, 650);
    ctx.lineTo(cx + s * 166, 650);
    ctx.lineTo(cx + s * 166, 810);
    ctx.lineTo(cx + s * 46, 810);
    ctx.lineTo(cx + s * 46, 750);
    ctx.lineTo(cx + s * 126, 750);
    ctx.lineTo(cx + s * 126, 686);
    ctx.lineTo(cx + s * 58, 686);
    ctx.lineTo(cx + s * 58, 720);

    // Central split flanking vertical grooves
    ctx.moveTo(cx + s * 20, 666);
    ctx.lineTo(cx + s * 20, 830);
  }, 10.5, 4.8);

  // Register 5 (y: 856..1010) — Deep vertical monolithic base channels descending to water
  carveBeveledPath((s) => {
    ctx.moveTo(cx + s * 26, 856);
    ctx.lineTo(cx + s * 26, H - 10);
    ctx.moveTo(cx + s * 68, 864);
    ctx.lineTo(cx + s * 68, H - 10);
    ctx.moveTo(cx + s * 114, 856);
    ctx.lineTo(cx + s * 114, H - 10);
    ctx.moveTo(cx + s * 158, 870);
    ctx.lineTo(cx + s * 158, H - 10);
    ctx.moveTo(cx + s * 68, 912);
    ctx.lineTo(cx + s * 158, 912);
  }, 11, 5);

  // Fine natural stone fractures & edge chips
  ctx.strokeStyle = 'rgba(72, 72, 72, 0.55)';
  ctx.lineWidth = 1.4;
  for (let c = 0; c < 34; c++) {
    let fx = (c * 137 + 41) % W;
    let fy = (c * 263 + 19) % H;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    for (let seg = 0; seg < 4; seg++) {
      fx += (((c + seg) * 47) % 29) - 14;
      fy += 8 + (((c * 3 + seg) * 19) % 18);
      ctx.lineTo(fx, fy);
    }
    ctx.stroke();
  }

  // Raw height pixels
  const rawH = ctx.getImageData(0, 0, W, H).data;
  const hFloat = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    // Add crisp mineral basalt micro-grain per texel
    const ix = i % W;
    const iy = (i - ix) / W;
    const n1 = Math.sin(ix * 12.9898 + iy * 78.233) * 43758.5453;
    const grain = (n1 - Math.floor(n1) - 0.5) * 0.085;
    hFloat[i] = Math.min(1, Math.max(0, rawH[i * 4] / 255 + grain));
  }

  const albedoData = new Uint8Array(W * H * 4);
  const normalData = new Uint8Array(W * H * 4);
  const roughData = new Uint8Array(W * H * 4);
  const aoData = new Uint8Array(W * H * 4);
  const glowMaskData = new Uint8Array(W * H * 4);

  const sampleH = (x: number, y: number) => {
    const cxIdx = (x + W) % W;
    const cyIdx = Math.min(H - 1, Math.max(0, y));
    return hFloat[cyIdx * W + cxIdx];
  };

  const normalStrength = 4.2;
  for (let y = 0; y < H; y++) {
    const vNorm = y / H; // 0 top -> 1 bottom base
    const lowerEnergyBias = Math.max(0, (vNorm - 0.52) / 0.48);

    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const p4 = idx * 4;
      const h = hFloat[idx];

      // 3x3 Sobel normal computation
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      normalData[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[p4 + 3] = 255;

      // Ambient Occlusion & Cavity Factor (dark inside carved stone grooves)
      const groove = Math.max(0, Math.min(1, (0.82 - h) / 0.65));
      const ao = Math.max(0.24, Math.min(1.0, 1.0 - groove * 0.72));
      const aoByte = Math.round(ao * 255);
      aoData[p4] = aoByte;
      aoData[p4 + 1] = aoByte;
      aoData[p4 + 2] = aoByte;
      aoData[p4 + 3] = 255;

      // Non-metallic basalt/obsidian roughness: rougher in eroded pits & deep crevices (0.52..0.88)
      const mineralJitter = (hFloat[(idx * 7) % (W * H)] - 0.5) * 0.14;
      const rough = Math.min(0.92, Math.max(0.48, 0.64 + groove * 0.24 + mineralJitter));
      const roughByte = Math.round(rough * 255);
      roughData[p4] = roughByte;
      roughData[p4 + 1] = roughByte;
      roughData[p4 + 2] = roughByte;
      roughData[p4 + 3] = 255;

      // Natural charcoal/obsidian stone albedo with faint slate mineral dust & dark grooves
      const ridgeDust = Math.max(0, h - 0.85) * 2.2;
      const tone = 0.085 + h * 0.065 + ridgeDust * 0.045 - groove * 0.065;
      albedoData[p4] = Math.round(Math.min(255, Math.max(8, tone * 215)));
      albedoData[p4 + 1] = Math.round(Math.min(255, Math.max(10, tone * 235)));
      albedoData[p4 + 2] = Math.round(Math.min(255, Math.max(14, tone * 268)));
      albedoData[p4 + 3] = 255;

      // Subtle energy catch strictly inside deep carved channels of lower registers
      const glow = Math.pow(groove, 2.2) * Math.pow(lowerEnergyBias, 1.4) * 255;
      const glowByte = Math.round(Math.min(255, glow));
      glowMaskData[p4] = glowByte;
      glowMaskData[p4 + 1] = glowByte;
      glowMaskData[p4 + 2] = glowByte;
      glowMaskData[p4 + 3] = 255;
    }
  }

  const makeTex = (buf: Uint8Array<ArrayBuffer>, isSrgb: boolean) => {
    const t = new THREE.DataTexture(buf, W, H, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };

  return {
    albedoMap: makeTex(albedoData, true),
    normalMap: makeTex(normalData, false),
    roughnessMap: makeTex(roughData, false),
    aoMap: makeTex(aoData, false),
    carveGlowMask: makeTex(glowMaskData, false),
  };
}

/**
 * Generates a subtle atmospheric lower-energy mist volume sheath around the obelisk fissure.
 */
export function createEnergyMistMaterial(colorHex = 0x18c4ff): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.75 },
      uColor: { value: new THREE.Color(colorHex) },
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
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;

      void main() {
        float y = vUv.y;
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float edge = pow(ndotv, 2.2);
        float verticalFade = smoothstep(0.0, 0.14, y) * pow(max(0.0, 1.0 - y), 1.65);
        float breathe = 0.85 + 0.15 * sin(uTime * 1.15 - y * 5.0);
        float alpha = edge * verticalFade * breathe * 0.24 * uIntensity;
        gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.32));
      }
    `,
  });
}

/**
 * Generates a realistic matte rubberized non-skid helideck / landing apron surface
 * with painted industrial markings, subtle tire/thruster wear, and muted cyber guide ticks.
 */
export function createLandingPadTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Matte dark rubberized marine deck base
  ctx.fillStyle = '#181c24';
  ctx.fillRect(0, 0, size, size);

  // Subtle radial thruster scorch/wear variation at center
  const wear = ctx.createRadialGradient(512, 512, 40, 512, 512, 460);
  wear.addColorStop(0, 'rgba(30, 35, 45, 0.55)');
  wear.addColorStop(0.55, 'rgba(18, 22, 30, 0.25)');
  wear.addColorStop(1, 'rgba(10, 12, 18, 0.55)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, size, size);

  // Subtle asphalt/non-skid micro speckle
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let i = 0; i < 1600; i++) {
    const x = ((i * 73) % 997) * (size / 997);
    const y = ((i * 197 + 41) % 991) * (size / 991);
    ctx.fillRect(x, y, 2, 2);
  }

  // Painted structural deck panel joints
  ctx.strokeStyle = 'rgba(10, 13, 19, 0.72)';
  ctx.lineWidth = 3;
  for (let p = 128; p < size; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Outer painted safety perimeter ring (restrained slate-grey & muted teal)
  ctx.strokeStyle = 'rgba(138, 160, 184, 0.52)';
  ctx.lineWidth = 10;
  ctx.setLineDash([42, 22]);
  ctx.beginPath();
  ctx.arc(512, 512, 408, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Muted cyan painted touchdown target ring
  ctx.strokeStyle = 'rgba(28, 194, 214, 0.58)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(512, 512, 265, 0, Math.PI * 2);
  ctx.stroke();

  // Thin magenta approach alignment ticks along bow/stern axis
  ctx.fillStyle = 'rgba(204, 48, 114, 0.65)';
  ctx.fillRect(505, 86, 14, 90);
  ctx.fillRect(505, 848, 14, 90);
  ctx.fillRect(108, 505, 72, 14);
  ctx.fillRect(844, 505, 72, 14);

  // Clean stenciled helideck designation
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 94px Orbitron, "Space Grotesk", sans-serif';
  ctx.fillStyle = 'rgba(205, 216, 228, 0.52)';
  ctx.fillText('01', 512, 492);

  ctx.font = '700 24px Orbitron, "Space Grotesk", sans-serif';
  ctx.fillStyle = 'rgba(138, 165, 186, 0.55)';
  ctx.fillText('NEXUS DOCK', 512, 570);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface HoloSignOptions {
  width: number;
  height: number;
  eyebrow?: string;
  title: string;
  accentHex?: string;
  secondaryHex?: string;
  compactBadge?: boolean;
}

/**
 * Renders understated anodized steel & subtly backlit acrylic station signage
 * so the facility reads like realistic industrial architecture instead of bright billboards.
 */
export function createHoloSignTexture(opts: HoloSignOptions): THREE.CanvasTexture {
  const {
    width,
    height,
    eyebrow,
    title,
    accentHex = '#22c8de',
    secondaryHex = '#c83b78',
    compactBadge = false,
  } = opts;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);

  const cut = compactBadge ? 18 : 20;
  ctx.beginPath();
  ctx.moveTo(cut, 6);
  ctx.lineTo(width - 6, 6);
  ctx.lineTo(width - 6, height - cut);
  ctx.lineTo(width - cut, height - 6);
  ctx.lineTo(6, height - 6);
  ctx.lineTo(6, cut);
  ctx.closePath();

  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, 'rgba(13, 17, 25, 0.96)');
  bgGrad.addColorStop(1, 'rgba(20, 24, 34, 0.96)');
  ctx.fillStyle = bgGrad;
  ctx.fill();

  ctx.strokeStyle = '#39455a';
  ctx.lineWidth = compactBadge ? 5 : 4;
  ctx.stroke();

  // Restrained architectural accent bar along left edge
  ctx.fillStyle = accentHex;
  ctx.fillRect(16, 22, compactBadge ? 7 : 8, height - 44);
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(width - 26, height - 22, 12, 4);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (eyebrow) {
    ctx.font = `600 ${compactBadge ? 22 : 24}px Orbitron, "Space Grotesk", sans-serif`;
    ctx.fillStyle = '#8b9db5';
    ctx.fillText(eyebrow, width / 2, height * 0.29);
  }

  const titleSize = compactBadge ? Math.round(height * 0.44) : Math.round(height * 0.29);
  ctx.font = `700 ${titleSize}px Orbitron, "Space Grotesk", sans-serif`;
  ctx.shadowColor = 'rgba(34, 200, 222, 0.35)';
  ctx.shadowBlur = 5;
  ctx.fillStyle = '#dbe7f3';
  ctx.fillText(title, width / 2, eyebrow ? height * 0.65 : height * 0.52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a very restrained, atmospheric sky uplink trace with gentle Fresnel edge fade.
 */
export function createSignalBeamMaterial(
  colorBottom = 0x1ac8e0,
  colorTop = 0xc93879
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uColorA: { value: new THREE.Color(colorBottom) },
      uColorB: { value: new THREE.Color(colorTop) },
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
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDirV;

      void main() {
        float y = clamp(vUv.y, 0.0, 1.0);
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float radialFade = pow(ndotv, 2.4);
        float baseFade = smoothstep(0.0, 0.1, y);
        float heightFade = pow(max(0.0, 1.0 - y), 2.1);

        float pulse = 0.4 + 0.6 * pow(0.5 + 0.5 * sin(y * 16.0 - uTime * 2.4), 4.0);
        vec3 col = mix(uColorA, uColorB, smoothstep(0.15, 0.85, y));
        float alpha = radialFade * baseFade * heightFade * pulse * 0.075 * uIntensity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.14));
      }
    `,
  });
}

export interface AerospaceMetalPbrSuite {
  albedoTitaniumMap: THREE.DataTexture;
  albedoGunmetalMap: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
}

export interface CinemaPadPbrSuite {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/**
 * Copies UV channel 0 into UV channel 1 so MeshStandardMaterial.aoMap samples accurately.
 */
export function ensureUv1<T extends THREE.BufferGeometry>(geo: T): T {
  const uv = geo.getAttribute('uv');
  if (uv && !geo.getAttribute('uv1')) {
    geo.setAttribute('uv1', uv.clone());
  }
  return geo;
}

/**
 * Generates seamless 512x512 Sobel-normal, AO, roughness, and tonal albedo DataTextures
 * for brushed titanium, anodized aluminum, and industrial gunmetal armor plating.
 */
export function createAerospaceMetalPbrSuite(repeat = 3): AerospaceMetalPbrSuite {
  const S = 512;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = S;
  hCanvas.height = S;
  const hCtx = hCanvas.getContext('2d')!;

  // Base datum elevation
  hCtx.fillStyle = 'rgb(196, 196, 196)';
  hCtx.fillRect(0, 0, S, S);

  // Fine directional brushed-metal streaks + salt weathering
  for (let y = 0; y < S; y++) {
    const streak = 186 + (((y * 73 + 19) % 21) - 10);
    hCtx.fillStyle = `rgb(${streak},${streak},${streak})`;
    hCtx.fillRect(0, y, S, 1);
  }
  for (let i = 0; i < 420; i++) {
    const sx = (i * 197 + 13) % S;
    const sy = (i * 311 + 41) % S;
    const sw = 18 + (i % 56);
    const val = i % 2 === 0 ? 212 : 176;
    hCtx.fillStyle = `rgba(${val},${val},${val},0.28)`;
    hCtx.fillRect(sx, sy, sw, 1);
  }

  // Modular interlocked armor plate layout (panel variation, beveled seams, louver bays & bolts)
  const panels: [number, number, number, number, number][] = [
    [0, 0, 256, 170, 206],
    [256, 0, 256, 170, 188],
    [0, 170, 170, 172, 184],
    [170, 170, 342, 172, 210],
    [0, 342, 310, 170, 194],
    [310, 342, 202, 170, 182],
  ];

  panels.forEach(([px, py, pw, ph, elev], idx) => {
    hCtx.fillStyle = `rgba(${elev},${elev},${elev},0.48)`;
    hCtx.fillRect(px + 4, py + 4, pw - 8, ph - 8);

    // Chamfer bright bevel edge catching grazing environment reflections
    hCtx.strokeStyle = 'rgb(232, 232, 232)';
    hCtx.lineWidth = 2.5;
    hCtx.strokeRect(px + 3, py + 3, pw - 6, ph - 6);

    // Deep recessed seam channel
    hCtx.strokeStyle = 'rgb(48, 48, 48)';
    hCtx.lineWidth = 3.5;
    hCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

    // Maintenance sub-hatch in alternating plates
    if (idx === 1 || idx === 4) {
      const hx = px + 26;
      const hy = py + 24;
      const hw = pw - 52;
      const hh = ph - 48;
      hCtx.strokeStyle = 'rgb(224, 224, 224)';
      hCtx.lineWidth = 2;
      hCtx.strokeRect(hx + 2, hy + 2, hw - 4, hh - 4);
      hCtx.strokeStyle = 'rgb(64, 64, 64)';
      hCtx.lineWidth = 2;
      hCtx.strokeRect(hx, hy, hw, hh);
    }

    // Recessed cooling louver bank on panel 2 & 5
    if (idx === 2 || idx === 5) {
      const lx = px + 22;
      const lw = pw - 44;
      for (let ly = py + 28; ly < py + ph - 26; ly += 12) {
        hCtx.fillStyle = 'rgb(44, 44, 44)';
        hCtx.fillRect(lx, ly, lw, 5);
        hCtx.fillStyle = 'rgb(228, 228, 228)';
        hCtx.fillRect(lx, ly + 5, lw, 2);
      }
    }

    // Precision hex-fastener bolts along seam perimeter
    const boltStep = 44;
    for (let bx = px + 14; bx <= px + pw - 14; bx += boltStep) {
      [py + 12, py + ph - 12].forEach((by) => {
        hCtx.fillStyle = 'rgb(68, 68, 68)';
        hCtx.beginPath();
        hCtx.arc(bx, by, 3.2, 0, Math.PI * 2);
        hCtx.fill();
        hCtx.fillStyle = 'rgb(220, 220, 220)';
        hCtx.beginPath();
        hCtx.arc(bx, by, 1.5, 0, Math.PI * 2);
        hCtx.fill();
      });
    }
  });

  const hPixels = hCtx.getImageData(0, 0, S, S).data;
  const normBuf = new Uint8Array(S * S * 4);
  const roughBuf = new Uint8Array(S * S * 4);
  const aoBuf = new Uint8Array(S * S * 4);
  const tiAlbedoBuf = new Uint8Array(S * S * 4);
  const gunAlbedoBuf = new Uint8Array(S * S * 4);

  const sampleH = (x: number, y: number) => {
    const wx = ((x % S) + S) % S;
    const wy = ((y % S) + S) % S;
    return hPixels[(wy * S + wx) * 4] / 255.0;
  };

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const p4 = (y * S + x) * 4;
      const hC = sampleH(x, y);
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);
      const strength = 2.6;
      let nx = -dX * strength;
      let ny = -dY * strength;
      const nz = 1.0;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      const nnz = nz / nLen;

      normBuf[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      normBuf[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normBuf[p4 + 2] = Math.round((nnz * 0.5 + 0.5) * 255);
      normBuf[p4 + 3] = 255;

      // Recess / cavity vs chamfer edge wear
      const groove = THREE.MathUtils.clamp((0.76 - hC) / 0.58, 0, 1);
      const edgeWear = THREE.MathUtils.clamp((hC - 0.82) / 0.14, 0, 1);
      const microGrain = (((x * 37 + y * 97) & 31) / 31 - 0.5) * 0.06;

      // Roughness: brushed panels ~0.38, smooth worn edges ~0.24, recessed seams/louvers matte ~0.78
      const rVal = THREE.MathUtils.clamp(0.39 - edgeWear * 0.14 + groove * 0.38 + microGrain, 0.22, 0.86);
      const rByte = Math.round(rVal * 255);
      roughBuf[p4] = rByte;
      roughBuf[p4 + 1] = rByte;
      roughBuf[p4 + 2] = rByte;
      roughBuf[p4 + 3] = 255;

      // Ambient occlusion inside seams & vents
      const aoVal = THREE.MathUtils.clamp(1.0 - groove * 0.72, 0.24, 1.0);
      const aoByte = Math.round(aoVal * 255);
      aoBuf[p4] = aoByte;
      aoBuf[p4 + 1] = aoByte;
      aoBuf[p4 + 2] = aoByte;
      aoBuf[p4 + 3] = 255;

      // Satin Brushed Titanium Albedo (neutral slate-silver, darker crevices, subtle chamfer wear)
      const tiBase = THREE.MathUtils.clamp(0.42 + edgeWear * 0.12 - groove * 0.28 + microGrain * 0.45, 0.1, 0.72);
      tiAlbedoBuf[p4] = Math.round(tiBase * 0.92 * 255);
      tiAlbedoBuf[p4 + 1] = Math.round(tiBase * 0.96 * 255);
      tiAlbedoBuf[p4 + 2] = Math.round(tiBase * 1.05 * 255);
      tiAlbedoBuf[p4 + 3] = 255;

      // Dark Anodized Aluminum / Gunmetal Albedo
      const gBase = THREE.MathUtils.clamp(0.2 + edgeWear * 0.08 - groove * 0.14 + microGrain * 0.25, 0.05, 0.42);
      gunAlbedoBuf[p4] = Math.round(gBase * 0.9 * 255);
      gunAlbedoBuf[p4 + 1] = Math.round(gBase * 0.95 * 255);
      gunAlbedoBuf[p4 + 2] = Math.round(gBase * 1.08 * 255);
      gunAlbedoBuf[p4 + 3] = 255;
    }
  }

  const makeTex = (buf: Uint8Array<ArrayBuffer>, isSrgb: boolean, rep = repeat) => {
    const t = new THREE.DataTexture(buf, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rep, rep);
    t.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };

  return {
    albedoTitaniumMap: makeTex(tiAlbedoBuf, true),
    albedoGunmetalMap: makeTex(gunAlbedoBuf, true),
    normalMap: makeTex(normBuf, false),
    roughnessMap: makeTex(roughBuf, false),
    aoMap: makeTex(aoBuf, false),
  };
}

/**
 * Generates a 1024x1024 radial aerospace landing apron PBR suite with segmented plates,
 * expansion seams, anti-skid diamond grit normal map, markings, and subtle operational wear.
 */
export function createCinemaLandingPadPbrSuite(): CinemaPadPbrSuite {
  const S = 1024;
  const cx = S / 2;
  const cy = S / 2;

  const aCanvas = document.createElement('canvas');
  aCanvas.width = S;
  aCanvas.height = S;
  const ctx = aCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = S;
  hCanvas.height = S;
  const hCtx = hCanvas.getContext('2d')!;

  // Base composite dark deck alloy
  ctx.fillStyle = '#181e28';
  ctx.fillRect(0, 0, S, S);
  hCtx.fillStyle = 'rgb(200, 200, 200)';
  hCtx.fillRect(0, 0, S, S);

  // Non-skid micro-grit noise
  const aImg = ctx.getImageData(0, 0, S, S);
  const hImg = hCtx.getImageData(0, 0, S, S);
  for (let i = 0; i < aImg.data.length; i += 4) {
    const n = ((i * 53 + 17) % 19) - 9;
    aImg.data[i] = Math.max(0, Math.min(255, aImg.data[i] + n * 0.6));
    aImg.data[i + 1] = Math.max(0, Math.min(255, aImg.data[i + 1] + n * 0.6));
    aImg.data[i + 2] = Math.max(0, Math.min(255, aImg.data[i + 2] + n * 0.7));
    const hn = 196 + n * 2;
    hImg.data[i] = hImg.data[i + 1] = hImg.data[i + 2] = Math.max(0, Math.min(255, hn));
  }
  ctx.putImageData(aImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);

  // Concentric & radial segmented titanium deck plates
  const rings = [140, 260, 380, 476];
  rings.forEach((r, ri) => {
    ctx.strokeStyle = 'rgba(8, 11, 16, 0.85)';
    ctx.lineWidth = ri === 3 ? 6 : 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    hCtx.strokeStyle = 'rgb(42, 42, 42)';
    hCtx.lineWidth = 5;
    hCtx.beginPath();
    hCtx.arc(cx, cy, r, 0, Math.PI * 2);
    hCtx.stroke();

    hCtx.strokeStyle = 'rgb(228, 228, 228)';
    hCtx.lineWidth = 2;
    hCtx.beginPath();
    hCtx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    hCtx.stroke();
  });

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r0 = i % 2 === 0 ? 140 : 260;
    const x0 = cx + Math.cos(a) * r0;
    const y0 = cy + Math.sin(a) * r0;
    const x1 = cx + Math.cos(a) * 488;
    const y1 = cy + Math.sin(a) * 488;

    ctx.strokeStyle = 'rgba(9, 12, 18, 0.82)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    hCtx.strokeStyle = 'rgb(48, 48, 48)';
    hCtx.lineWidth = 4;
    hCtx.beginPath();
    hCtx.moveTo(x0, y0);
    hCtx.lineTo(x1, y1);
    hCtx.stroke();
  }

  // Painted operational perimeter safety hashes & cobalt guide corridor
  ctx.strokeStyle = 'rgba(204, 152, 62, 0.56)';
  ctx.lineWidth = 10;
  ctx.setLineDash([36, 22]);
  ctx.beginPath();
  ctx.arc(cx, cy, 434, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(98, 166, 240, 0.58)';
  ctx.lineWidth = 5;
  ctx.setLineDash([42, 18]);
  ctx.beginPath();
  ctx.arc(cx, cy, 318, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(216, 226, 240, 0.42)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 186, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle thermal exhaust scorch wear inside landing circle
  const scorch = ctx.createRadialGradient(cx, cy, 30, cx, cy, 245);
  scorch.addColorStop(0, 'rgba(6, 8, 12, 0.34)');
  scorch.addColorStop(0.55, 'rgba(10, 12, 18, 0.16)');
  scorch.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = scorch;
  ctx.beginPath();
  ctx.arc(cx, cy, 245, 0, Math.PI * 2);
  ctx.fill();

  // Clean centered MushiroM landing pad stencil
  ctx.fillStyle = 'rgba(210, 224, 244, 0.68)';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MUSHIROM', cx, cy);

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  // Build normalMap & roughnessMap from deck heightfield
  const hp = hCtx.getImageData(0, 0, S, S).data;
  const nBuf = new Uint8Array(S * S * 4);
  const rBuf = new Uint8Array(S * S * 4);
  const samplePadH = (x: number, y: number) => {
    const cxC = Math.max(0, Math.min(S - 1, x));
    const cyC = Math.max(0, Math.min(S - 1, y));
    return hp[(cyC * S + cxC) * 4] / 255.0;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const p4 = (y * S + x) * 4;
      const hC = samplePadH(x, y);
      const dX = samplePadH(x + 1, y) - samplePadH(x - 1, y);
      const dY = samplePadH(x, y + 1) - samplePadH(x, y - 1);
      let nx = -dX * 2.2;
      let ny = -dY * 2.2;
      const nz = 1.0;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nBuf[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      nBuf[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nBuf[p4 + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
      nBuf[p4 + 3] = 255;

      const seam = THREE.MathUtils.clamp((0.75 - hC) / 0.55, 0, 1);
      const rough = THREE.MathUtils.clamp(0.74 + seam * 0.18, 0.55, 0.95);
      const rb = Math.round(rough * 255);
      rBuf[p4] = rb;
      rBuf[p4 + 1] = rb;
      rBuf[p4 + 2] = rb;
      rBuf[p4 + 3] = 255;
    }
  }

  const makePadTex = (buf: Uint8Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(buf, S, S, THREE.RGBAFormat);
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };

  return {
    map,
    normalMap: makePadTex(nBuf),
    roughnessMap: makePadTex(rBuf),
  };
}

export interface CollisionResolution {
  x: number;
  z: number;
  collided: boolean;
  normalX: number;
  normalZ: number;
}

/**
 * Resolves ship overlap against circular horizontal station colliders smoothly
 * so the craft glides along structures without trapping or teleporting.
 */
export function resolveCircleColliders(
  x: number,
  z: number,
  shipRadius: number,
  colliders: StationCollider[]
): CollisionResolution {
  let outX = x;
  let outZ = z;
  let collided = false;
  let normalX = 0;
  let normalZ = 0;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const minDist = c.radius + shipRadius;
    const dx = outX - c.x;
    const dz = outZ - c.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      let nx: number;
      let nz: number;
      if (dist > 0.0001) {
        nx = dx / dist;
        nz = dz / dist;
      } else {
        nx = 0;
        nz = -1;
      }
      const push = minDist - dist;
      outX += nx * push;
      outZ += nz * push;
      collided = true;
      normalX = nx;
      normalZ = nz;
    }
  }

  return { x: outX, z: outZ, collided, normalX, normalZ };
}
