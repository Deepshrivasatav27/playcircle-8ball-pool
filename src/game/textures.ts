import * as THREE from 'three';
import { BALL_PALETTE, TABLE_LENGTH, TABLE_WIDTH } from './constants';
import type { TableSkin } from './types';

function configureColorTexture(tex: THREE.CanvasTexture, anisotropy: number): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configureDataTexture(tex: THREE.CanvasTexture, anisotropy: number): THREE.CanvasTexture {
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a >= 1 ? `rgb(${cr},${cg},${cb})` : `rgba(${cr},${cg},${cb},${a})`;
}

/** Generate high-resolution Aramith Pro-Cup style CanvasTexture (1024x512) for each billiard ball */
export function createBallTexture(id: number, anisotropy = 8): THREE.CanvasTexture {
  const palette = BALL_PALETTE[id];
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const ivory = '#e5ddcc';

  if (id === 0) {
    // Aramith Pro-Cup tournament cue ball: 6 crimson dots (orthogonally distributed around sphere)
    ctx.fillStyle = ivory;
    ctx.fillRect(0, 0, width, height);

    // Subtle warm ivory pearlescent polish variation (kept well below white clipping)
    const pearl = ctx.createRadialGradient(width * 0.5, height * 0.45, 30, width * 0.5, height * 0.5, width * 0.55);
    pearl.addColorStop(0, 'rgba(244,238,225,0.22)');
    pearl.addColorStop(1, 'rgba(186,174,150,0.22)');
    ctx.fillStyle = pearl;
    ctx.fillRect(0, 0, width, height);

    // 4 equatorial dots + 2 polar dots (visible rotation on every spin axis!)
    const eqDots = [0, 0.25, 0.5, 0.75];
    for (const u of eqDots) {
      const cx = width * u;
      const cy = height * 0.5;
      // Draw soft contact bleed + crisp crimson dot (wrapping seam at u=0)
      const drawDot = (x: number, y: number, rx: number, ry: number) => {
        ctx.fillStyle = 'rgba(130, 18, 22, 0.25)';
        ctx.beginPath();
        ctx.ellipse(x, y, rx + 3, ry + 3, 0, 0, Math.PI * 2);
        ctx.fill();

        const dg = ctx.createRadialGradient(x - rx * 0.2, y - ry * 0.2, 2, x, y, Math.max(rx, ry));
        dg.addColorStop(0, '#d83834');
        dg.addColorStop(0.75, '#a81c1a');
        dg.addColorStop(1, '#7d1212');
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      };
      drawDot(cx, cy, 20, 20);
      if (u === 0) drawDot(width, cy, 20, 20);
    }

    // North & south pole dot bands (stretched horizontally to compensate equirectangular projection)
    ctx.fillStyle = '#a81c1a';
    ctx.fillRect(0, 0, width, 24);
    ctx.fillRect(0, height - 24, width, 24);
    ctx.fillStyle = 'rgba(216,56,52,0.45)';
    ctx.fillRect(0, 24, width, 4);
    ctx.fillRect(0, height - 28, width, 4);

    return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
  }

  if (palette.isStripe) {
    // Rich ivory poles + deep saturated equatorial band
    ctx.fillStyle = ivory;
    ctx.fillRect(0, 0, width, height);

    const bandTop = height * 0.22;
    const bandH = height * 0.56;
    ctx.fillStyle = palette.hex;
    ctx.fillRect(0, bandTop, width, bandH);

    // Subtle internal phenolic band sheen
    const [r, g, b] = parseHexRgb(palette.hex);
    const bandGrad = ctx.createLinearGradient(0, bandTop, 0, bandTop + bandH);
    bandGrad.addColorStop(0, 'rgba(0,0,0,0.14)');
    bandGrad.addColorStop(0.18, rgbStr(r + 18, g + 18, b + 18, 0.14));
    bandGrad.addColorStop(0.5, 'rgba(255,255,255,0.06)');
    bandGrad.addColorStop(0.82, rgbStr(r + 12, g + 12, b + 12, 0.08));
    bandGrad.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, bandTop, width, bandH);

    // Crisp micro-bevel seam where colored resin meets ivory resin
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, bandTop, width, 3);
    ctx.fillRect(0, bandTop + bandH - 3, width, 3);
    ctx.fillStyle = 'rgba(255,252,244,0.28)';
    ctx.fillRect(0, bandTop - 2, width, 2);
    ctx.fillRect(0, bandTop + bandH, width, 2);
  } else {
    ctx.fillStyle = palette.hex;
    ctx.fillRect(0, 0, width, height);

    // Subtle depth curvature gradient across poles
    const shade = ctx.createLinearGradient(0, 0, 0, height);
    shade.addColorStop(0, 'rgba(0,0,0,0.16)');
    shade.addColorStop(0.28, 'rgba(255,255,255,0.03)');
    shade.addColorStop(0.5, 'rgba(255,255,255,0.07)');
    shade.addColorStop(0.72, 'rgba(255,255,255,0.02)');
    shade.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
  }

  // Two opposite high-contrast number medallions (front & back equators)
  for (const cx of [width * 0.25, width * 0.75]) {
    const cy = height * 0.5;
    // Soft resin edge ring
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 93, 93, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ivory medallion disc
    const mg = ctx.createRadialGradient(cx - 18, cy - 22, 12, cx, cy, 90);
    mg.addColorStop(0, '#ffffff');
    mg.addColorStop(0.7, '#f8f2e4');
    mg.addColorStop(1, '#e8dfd0');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 88, 88, 0, 0, Math.PI * 2);
    ctx.fill();

    // Thin dark tournament rim for crisp silhouette at distance
    ctx.strokeStyle = 'rgba(14,12,10,0.52)';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Bold crisp numeral
    ctx.fillStyle = '#090b0d';
    ctx.font = '800 98px "DM Sans", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(palette.label, cx, cy + 4);

    // Classic underline bar under 6 and 9
    if (id === 6 || id === 9) {
      ctx.fillRect(cx - 32, cy + 50, 64, 9);
    }
  }

  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
}

/** Subtle micro-polish roughness map so balls show realistic phenolic resin reflections */
export function createBallRoughnessTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(4207);

  ctx.fillStyle = 'rgb(28,28,28)'; // ~0.11 controlled phenolic polish base
  ctx.fillRect(0, 0, w, h);

  // Subtle chalk smudge micro-variation across play surface
  for (let i = 0; i < 650; i++) {
    const v = 22 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 6, 1 + rand() * 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generate worsted wool baize cloth albedo (2048x1024), diagonal twill weave bumpMap,
 * and soft satin matte roughnessMap with realistic subtle chalk wear marks.
 */
export function createFeltTextures(
  skin: TableSkin,
  anisotropy = 8,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(9103);

  // Base cloth radial overhead lamp illumination gradient baked gently into albedo
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 90, w * 0.5, h * 0.5, w * 0.62);
  grad.addColorStop(0, skin.feltColor);
  grad.addColorStop(0.65, skin.feltColor);
  grad.addColorStop(1, skin.feltDarkColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine woven worsted wool nap & subtle directional brush streaks
  const [br, bg, bb] = parseHexRgb(skin.feltColor);
  for (let y = 0; y < h; y += 2) {
    const streak = (Math.sin(y * 0.31) * 0.5 + Math.sin(y * 1.13) * 0.5) * 0.015;
    ctx.fillStyle = streak > 0 ? `rgba(255,255,245,${streak})` : `rgba(0,0,0,${-streak * 1.2})`;
    ctx.fillRect(0, y, w, 1);
  }

  // Subtle ambient shadow vignette hugging all four cushion walls
  const edgeTop = ctx.createLinearGradient(0, 0, 0, 62);
  edgeTop.addColorStop(0, 'rgba(0,0,0,0.34)');
  edgeTop.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = edgeTop;
  ctx.fillRect(0, 0, w, 62);

  const edgeBot = ctx.createLinearGradient(0, h, 0, h - 62);
  edgeBot.addColorStop(0, 'rgba(0,0,0,0.34)');
  edgeBot.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = edgeBot;
  ctx.fillRect(0, h - 62, w, 62);

  const edgeLeft = ctx.createLinearGradient(0, 0, 62, 0);
  edgeLeft.addColorStop(0, 'rgba(0,0,0,0.32)');
  edgeLeft.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = edgeLeft;
  ctx.fillRect(0, 0, 62, h);

  const edgeRight = ctx.createLinearGradient(w, 0, w - 62, 0);
  edgeRight.addColorStop(0, 'rgba(0,0,0,0.32)');
  edgeRight.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = edgeRight;
  ctx.fillRect(w - 62, 0, 62, h);

  // Subtle fiber mottling + realistic faint chalk dust speckles around break & rack areas
  for (let i = 0; i < 22000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? rgbStr(br + 24, bg + 24, bb + 22, 0.032) : 'rgba(0,0,0,0.028)';
    ctx.fillRect(x, y, 2, 1);
  }
  for (let i = 0; i < 360; i++) {
    // Subtle micro-fine break-line chalk dust (no chunky dots up close)
    const cx = w * 0.25 + (rand() - 0.5) * 240;
    const cy = h * 0.5 + (rand() - 0.5) * 280;
    ctx.fillStyle = `rgba(224,236,238,${0.007 + rand() * 0.011})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 0.8 + rand() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 200; i++) {
    // Faint foot-spot ball impact scuff specks
    const cx = w * 0.75 + (rand() - 0.5) * 200;
    const cy = h * 0.5 + (rand() - 0.5) * 200;
    ctx.fillStyle = `rgba(236,240,234,${0.006 + rand() * 0.010})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 0.8 + rand() * 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tournament chalk lines: Head string, center spot, head spot, foot spot sticker
  ctx.strokeStyle = 'rgba(245, 240, 224, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.25, 0);
  ctx.lineTo(w * 0.25, h);
  ctx.stroke();

  // Center table spot
  ctx.fillStyle = 'rgba(245, 240, 224, 0.36)';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 7, 0, Math.PI * 2);
  ctx.fill();

  // Head spot (kitchen dot)
  ctx.beginPath();
  ctx.arc(w * 0.25, h * 0.5, 9, 0, Math.PI * 2);
  ctx.fill();

  // Foot spot tournament sticker
  ctx.fillStyle = 'rgba(18, 20, 22, 0.78)';
  ctx.beginPath();
  ctx.arc(w * 0.75, h * 0.5, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245,240,224,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(245, 240, 224, 0.9)';
  ctx.beginPath();
  ctx.arc(w * 0.75, h * 0.5, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Subtle classic PlayCircle crest circle & diamond at center of cloth
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.strokeStyle = 'rgba(245, 240, 224, 0.08)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.rotate(Math.PI / 4);
  ctx.strokeRect(-42, -42, 84, 84);
  ctx.restore();

  // Tileable diagonal twill weave bumpMap
  const bw = 256;
  const bh = 256;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bw;
  bumpCanvas.height = bh;
  const bctx = bumpCanvas.getContext('2d')!;
  const bImg = bctx.createImageData(bw, bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const idx = (y * bw + x) * 4;
      const twill = ((x + y) % 4 < 2 ? 14 : -14) + ((x - y + 512) % 6 === 0 ? 7 : 0);
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const val = Math.max(85, Math.min(172, 128 + twill + Math.floor((Math.abs(grain) - 0.5) * 26)));
      bImg.data[idx] = val;
      bImg.data[idx + 1] = val;
      bImg.data[idx + 2] = val;
      bImg.data[idx + 3] = 255;
    }
  }
  bctx.putImageData(bImg, 0, 0);

  // Matte worsted wool roughnessMap (range ~0.86 to 0.96 -> 219..245)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = 'rgb(230,230,230)';
  rctx.fillRect(0, 0, 512, 256);
  const rRand = seededRand(5519);
  for (let i = 0; i < 4200; i++) {
    const v = 216 + Math.floor(rRand() * 30);
    rctx.fillStyle = `rgb(${v},${v},${v})`;
    rctx.fillRect(rRand() * 512, rRand() * 256, 3, 2);
  }

  const map = configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
  const bumpMap = configureDataTexture(new THREE.CanvasTexture(bumpCanvas), anisotropy);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(TABLE_LENGTH * 8.5, TABLE_WIDTH * 8.5);

  const roughnessMap = configureDataTexture(new THREE.CanvasTexture(roughCanvas), anisotropy);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  return { map, bumpMap, roughnessMap };
}

/** Generate figured walnut/mahogany hardwood grain + bump + satin roughness maps (1024x1024) */
export function createWoodTextures(
  baseHex: string,
  anisotropy = 8,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bctx = bCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = 512;
  rCanvas.height = 512;
  const rctx = rCanvas.getContext('2d')!;

  const [br, bg, bb] = parseHexRgb(baseHex);
  const rand = seededRand(1371 + br * 13);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(104,104,104)'; // ~0.41 satin varnish base
  rctx.fillRect(0, 0, 512, 512);

  // Figured cathedral wood grain bands
  for (let y = 0; y < size; y++) {
    const wave =
      Math.sin(y * 0.042 + Math.sin(y * 0.008) * 3.1) * 0.5 +
      Math.sin(y * 0.14 + 1.2) * 0.28 +
      Math.sin(y * 0.011) * 0.22;
    const band = (wave + 1) * 0.5;
    const alpha = 0.05 + Math.abs(wave) * 0.12;
    ctx.fillStyle =
      wave > 0
        ? rgbStr(br + 48, bg + 34, bb + 18, alpha)
        : rgbStr(br * 0.35, bg * 0.32, bb * 0.3, alpha * 1.45);
    ctx.fillRect(0, y, size, 1);

    const bVal = 104 + Math.floor(band * 46);
    bctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bctx.fillRect(0, y, size, 1);

    if (y % 2 === 0) {
      const rVal = 84 + Math.floor((1 - band) * 54);
      rctx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rctx.fillRect(0, y / 2, 512, 1);
    }
  }

  // Organic fine elongated pores
  for (let i = 0; i < 2200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 18 + rand() * 90;
    ctx.fillStyle = 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, y, len, 1.2);
    bctx.fillStyle = 'rgba(70,70,70,0.35)';
    bctx.fillRect(x, y, len, 1);
  }

  // Subtle horizontal cathedral knot shimmer
  for (let k = 0; k < 3; k++) {
    const kx = 180 + rand() * (size - 360);
    const ky = 160 + rand() * (size - 320);
    const kg = ctx.createRadialGradient(kx, ky, 4, kx, ky, 48 + rand() * 36);
    kg.addColorStop(0, 'rgba(0,0,0,0.22)');
    kg.addColorStop(0.55, 'rgba(0,0,0,0.06)');
    kg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = kg;
    ctx.save();
    ctx.translate(kx, ky);
    ctx.scale(2.4, 0.55);
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const map = configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);

  const bumpMap = configureDataTexture(new THREE.CanvasTexture(bCanvas), anisotropy);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 1);

  const roughnessMap = configureDataTexture(new THREE.CanvasTexture(rCanvas), anisotropy);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 1);

  return { map, bumpMap, roughnessMap };
}

/** Generate straight-grain hardrock maple texture for the cue shaft */
export function createCueShaftTexture(baseHex: string, anisotropy = 8): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const [br, bg, bb] = parseHexRgb(baseHex);
  const rand = seededRand(8221 + br);

  // Warm honey hardrock maple base (natural wood value without white blow-out)
  ctx.fillStyle = rgbStr(br * 0.88, bg * 0.82, bb * 0.72);
  ctx.fillRect(0, 0, w, h);

  // Fine straight grain lines running lengthwise (Y axis wraps circumference on CylinderGeometry)
  for (let x = 0; x < w; x++) {
    const wave = Math.sin(x * 0.14) * 0.5 + Math.sin(x * 0.39 + 1.1) * 0.3 + Math.sin(x * 0.82) * 0.2;
    const alpha = 0.10 + Math.abs(wave) * 0.17;
    ctx.fillStyle =
      wave > 0
        ? rgbStr(br + 12, bg + 4, bb - 10, alpha * 0.55)
        : rgbStr(br - 74, bg - 80, bb - 76, alpha);
    ctx.fillRect(x, 0, 1, h);
  }

  // Subtle maple mineral flecks
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = 'rgba(84,52,26,0.22)';
    ctx.fillRect(rand() * w, rand() * h, 1.3, 18 + rand() * 44);
  }

  // Subtle blue chalk tinting fading softly from tip
  const tipTint = ctx.createLinearGradient(0, 0, 0, h);
  tipTint.addColorStop(0, 'rgba(54,116,152,0.28)');
  tipTint.addColorStop(0.16, 'rgba(54,116,152,0)');
  tipTint.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = tipTint;
  ctx.fillRect(0, 0, w, h);

  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
}

/** Generate figured spliced hardwood cue butt texture with inlaid veneer points & rings */
export function createCueButtTexture(
  baseHex: string,
  accentHex: string,
  anisotropy = 8,
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const [br, bg, bb] = parseHexRgb(baseHex);
  const rand = seededRand(3347 + bg);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Fine dark wood grain running lengthwise
  for (let x = 0; x < w; x++) {
    const wave = Math.sin(x * 0.22 + Math.sin(x * 0.04) * 2.0) * 0.5;
    ctx.fillStyle =
      wave > 0 ? rgbStr(br + 26, bg + 16, bb + 10, 0.09) : 'rgba(0,0,0,0.16)';
    ctx.fillRect(x, 0, 1, h);
  }

  // Four classic spliced spear veneer points wrapping cleanly around cylinder
  const points = 4;
  const segW = w / points;
  for (let i = 0; i < points; i++) {
    const cx = i * segW + segW * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx - segW * 0.34, h);
    ctx.lineTo(cx, h * 0.14);
    ctx.lineTo(cx + segW * 0.34, h);
    ctx.closePath();
    ctx.fillStyle = 'rgba(20,16,14,0.42)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    // Inner maple diamond inlay
    ctx.fillStyle = 'rgba(242,232,208,0.68)';
    ctx.beginPath();
    ctx.moveTo(cx, h * 0.58);
    ctx.lineTo(cx + 10, h * 0.72);
    ctx.lineTo(cx, h * 0.86);
    ctx.lineTo(cx - 10, h * 0.72);
    ctx.closePath();
    ctx.fill();
  }

  // Accent collar rings
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 8, w, 10);
  ctx.fillRect(0, h - 18, w, 8);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(rand() * w, rand() * h, 1, 18 + rand() * 32);
  }

  return configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
}

/** Generate woven Irish linen cue wrap texture + matching bump map */
export function createCueWrapTexture(
  baseHex: string,
  anisotropy = 8,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bctx = bCanvas.getContext('2d')!;

  const [br, bg, bb] = parseHexRgb(baseHex);
  const rand = seededRand(6091);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Tight horizontal linen cord wraps with subtle speckled Irish twist
  for (let y = 0; y < size; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? rgbStr(br + 18, bg + 18, bb + 18, 0.25) : 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, size, 1.5);
    bctx.fillStyle = y % 6 === 0 ? '#a8a8a8' : '#585858';
    bctx.fillRect(0, y, size, 1.5);
  }
  for (let i = 0; i < 1200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y, 4, 2);
  }

  const map = configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const bumpMap = configureDataTexture(new THREE.CanvasTexture(bCanvas), anisotropy);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

/** Generate rich multi-plank oak club floor texture with real grain + satin roughnessMap (1024x1024) */
export function createFloorTextures(
  baseHex: string,
  anisotropy = 8,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = 512;
  rCanvas.height = 512;
  const rctx = rCanvas.getContext('2d')!;

  const [br, bg, bb] = parseHexRgb(baseHex);
  const rand = seededRand(2999 + br * 7);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(148,148,148)'; // ~0.58 warm satin oak floor
  rctx.fillRect(0, 0, 512, 512);

  const plankH = 128;
  const rows = size / plankH;
  for (let row = 0; row < rows; row++) {
    const y = row * plankH;
    const jointX = (row * 347 + 190) % size;

    // Slight natural plank-to-plank oak warmth variation
    const toneShift = (rand() - 0.5) * 28;
    ctx.fillStyle = rgbStr(br + toneShift, bg + toneShift * 0.78, bb + toneShift * 0.55);
    ctx.fillRect(0, y, size, plankH);

    // Individual grain lines inside each plank
    for (let gy = 0; gy < plankH; gy += 2) {
      const wave = Math.sin((y + gy) * 0.12 + row * 1.9) * 0.5 + Math.sin(gy * 0.31) * 0.3;
      ctx.fillStyle =
        wave > 0 ? rgbStr(br + 24, bg + 16, bb + 10, 0.08) : 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, y + gy, size, 1.5);
    }

    // Subtle specular sheen difference across planks in roughness map
    const rTone = 125 + Math.floor(rand() * 48);
    rctx.fillStyle = `rgb(${rTone},${rTone},${rTone})`;
    rctx.fillRect(0, y / 2, 512, plankH / 2);

    // Micro wood pores
    for (let p = 0; p < 120; p++) {
      ctx.fillStyle = 'rgba(0,0,0,0.11)';
      ctx.fillRect(rand() * size, y + rand() * plankH, 24 + rand() * 88, 1);
    }

    // Beveled plank horizontal seam
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.fillRect(0, y, size, 3);
    ctx.fillStyle = 'rgba(255,228,185,0.06)';
    ctx.fillRect(0, y + 3, size, 2);

    // Staggered vertical plank end joint
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.fillRect(jointX, y, 3, plankH);

    rctx.fillStyle = 'rgb(215,215,215)';
    rctx.fillRect(0, y / 2, 512, 2);
    rctx.fillRect(jointX / 2, y / 2, 2, plankH / 2);
  }

  const map = configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);

  const roughnessMap = configureDataTexture(new THREE.CanvasTexture(rCanvas), anisotropy);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(5, 5);

  return { map, roughnessMap };
}

/** Generate warm subtle plaster/club wall texture so backgrounds have real surface richness */
export function createWallTexture(baseHex: string, anisotropy = 4): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const [br, bg, bb] = parseHexRgb(baseHex);
  const rand = seededRand(7411);

  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0, rgbStr(br * 0.78, bg * 0.78, bb * 0.8));
  vGrad.addColorStop(0.5, baseHex);
  vGrad.addColorStop(1, rgbStr(br * 0.72, bg * 0.7, bb * 0.68));
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical heritage stripe / Venetian plaster sheen
  for (let x = 0; x < size; x += 32) {
    ctx.fillStyle = x % 64 === 0 ? 'rgba(255,244,225,0.025)' : 'rgba(0,0,0,0.03)';
    ctx.fillRect(x, 0, 32, size);
  }
  for (let i = 0; i < 3600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,245,230,0.022)' : 'rgba(0,0,0,0.03)';
    ctx.fillRect(rand() * size, rand() * size, 3 + rand() * 8, 2 + rand() * 5);
  }

  const tex = configureColorTexture(new THREE.CanvasTexture(canvas), anisotropy);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

/** High-contrast soft radial contact shadow disc for grounding billiard balls and table legs */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.80)');
  grad.addColorStop(0.42, 'rgba(0, 0, 0, 0.44)');
  grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.14)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Crisp small red prohibition marker (circle + diagonal slash) shown on illegal first-contact target balls */
export function createProhibitionMarkerTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const r = 46;

  // Subtle dark outer halo for instant contrast on any cloth or ball color
  ctx.beginPath();
  ctx.arc(c, c, r + 5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(12, 6, 6, 0.42)';
  ctx.fill();

  // Translucent dark-tinted interior so ball color remains subtly readable
  ctx.beginPath();
  ctx.arc(c, c, r - 6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(30, 6, 6, 0.28)';
  ctx.fill();

  // Crisp crimson prohibition ring
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 11;
  ctx.stroke();

  // Diagonal slash matching standard prohibition sign
  const d = (r - 2) * Math.SQRT1_2;
  ctx.beginPath();
  ctx.moveTo(c - d, c - d);
  ctx.lineTo(c + d, c + d);
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Crisp thin inner highlight edge
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 220, 220, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
