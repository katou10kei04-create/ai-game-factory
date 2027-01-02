import * as THREE from 'three';

export type Ps1FaceKind =
  | 'salaryman'
  | 'salaryman-mad'
  | 'colleague'
  | 'boss'
  | 'otsubone';

export type Ps1FabricKind =
  | 'suit-navy'
  | 'suit-boss'
  | 'cardigan-otsubone'
  | 'skirt-dark'
  | 'hair-dark'
  | 'hair-gray';

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const faceCache = new Map<Ps1FaceKind, THREE.CanvasTexture>();
const fabricCache = new Map<string, THREE.CanvasTexture>();

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function hashNoise(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * PS1風 4×4 Bayer ディザリング＋減色量子化＋微細ノイズ焼き込み
 * アニメ調の滑らかさを消し、「低画質の実写写真を無理やり貼った」不気味な質感を作る。
 */
function applyPs1QuantizeAndDither(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  levels = 20,
  noiseAmp = 7,
  seed = 1,
): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const step = 255 / (levels - 1);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const bayer = (BAYER_4X4[y & 3][x & 3] / 16 - 0.5) * step * 0.92;
      const grain = (hashNoise(x, y, seed) - 0.5) * noiseAmp;

      for (let c = 0; c < 3; c++) {
        const val = d[idx + c] + bayer + grain;
        const q = Math.round(clamp255(val) / step) * step;
        d[idx + c] = clamp255(q);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function makeNearestTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 72×72 超低解像度・PS1実写写真風フェイス（輪郭線ゼロ、陰影と色ムラのみで構成）
 */
export function getPs1FaceTexture(kind: Ps1FaceKind): THREE.CanvasTexture {
  const cached = faceCache.get(kind);
  if (cached) return cached;

  const W = 72;
  const H = 72;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const data = img.data;

  // キャラ別の実写肌トーン（蛍光灯下のやや青白いリアル肌）
  const skinBase: [number, number, number] =
    kind === 'otsubone'
      ? [214, 192, 182]
      : kind === 'boss'
        ? [198, 158, 136]
        : kind === 'colleague'
          ? [202, 180, 168]
          : [204, 178, 164];

  const seed =
    kind === 'salaryman'
      ? 11
      : kind === 'salaryman-mad'
        ? 17
        : kind === 'boss'
          ? 23
          : kind === 'otsubone'
            ? 31
            : 41;

  for (let y = 0; y < H; y++) {
    const ny = (y / (H - 1)) * 2 - 1; // -1 (top) .. +1 (bottom)
    for (let x = 0; x < W; x++) {
      const nx = (x / (W - 1)) * 2 - 1; // -1 (left) .. +1 (right)

      // 1. ベース肌＋3D立体ライティング（額・鼻筋・頬骨が明るく、側面・顎下が暗い）
      const sideFalloff = Math.min(1, nx * nx * 0.72 + Math.max(0, ny - 0.3) * 0.45);
      let r = skinBase[0] * (1.02 - sideFalloff * 0.36);
      let g = skinBase[1] * (1.01 - sideFalloff * 0.39);
      let b = skinBase[2] * (1.0 - sideFalloff * 0.34);

      // 額＆頬骨の蛍光灯ハイライト
      const foreheadHi = Math.exp(-((nx * nx) / 0.24 + ((ny + 0.52) * (ny + 0.52)) / 0.1));
      const cheekL = Math.exp(-(((nx + 0.44) * (nx + 0.44)) / 0.08 + ((ny - 0.16) * (ny - 0.16)) / 0.06));
      const cheekR = Math.exp(-(((nx - 0.44) * (nx - 0.44)) / 0.08 + ((ny - 0.16) * (ny - 0.16)) / 0.06));
      const hi = foreheadHi * 22 + (cheekL + cheekR) * 14;
      r += hi;
      g += hi * 0.96;
      b += hi * 0.92;

      // 2. 暗い眼窩の彫り（目のくぼみ陰影）＆目の下のクマ
      for (const ex of [-0.31, 0.31]) {
        const dx = nx - ex;
        const dy = ny + 0.12;
        const socket = Math.exp(-((dx * dx) / 0.048 + (dy * dy) / 0.022));
        r -= socket * 46;
        g -= socket * 50;
        b -= socket * 44;

        // 目の下の暗いクマ（青紫系の疲労ムラ）
        const bagDy = ny - 0.02;
        const bag = Math.exp(-((dx * dx) / 0.045 + (bagDy * bagDy) / 0.01));
        const bagStr = kind === 'salaryman' || kind === 'salaryman-mad' ? 38 : 24;
        r -= bag * bagStr;
        g -= bag * (bagStr + 6);
        b -= bag * (bagStr - 8);
      }

      // 3. リアル寄り眉（毛の陰影のみ、線画なし）
      for (const ex of [-0.31, 0.31]) {
        const dx = nx - ex;
        const arch =
          kind === 'boss'
            ? -0.27 + Math.abs(dx) * -0.14
            : kind === 'otsubone'
              ? -0.32 + dx * dx * 0.85
              : -0.29 + dx * dx * 0.4;
        const dy = ny - arch;
        const browW = kind === 'boss' ? 0.036 : 0.032;
        const browH = kind === 'otsubone' ? 0.0012 : kind === 'boss' ? 0.0038 : 0.0022;
        const brow = Math.exp(-((dx * dx) / browW + (dy * dy) / browH));
        if (brow > 0.15) {
          const k = Math.min(1, brow * 0.82);
          r = r * (1 - k) + 36 * k;
          g = g * (1 - k) + 29 * k;
          b = b * (1 - k) + 26 * k;
        }
      }

      // 4. 小さめのリアル白目＋暗い瞳（アニメ目禁止・目が笑っていない）
      for (const ex of [-0.31, 0.31]) {
        const dx = nx - ex;
        const dy = ny + 0.11;
        const eyeDist = (dx * dx) / (0.145 * 0.145) + (dy * dy) / (0.068 * 0.068);
        if (eyeDist < 1.0) {
          // 眼球の丸み陰影付きオフホワイト白目
          const lidShade = dy < -0.025 ? 0.68 : 0.94 - eyeDist * 0.16;
          r = 218 * lidShade;
          g = 212 * lidShade;
          b = 206 * lidShade;

          // 暗い虹彩＋瞳孔
          const irisR = kind === 'otsubone' || kind === 'salaryman-mad' ? 0.056 : 0.062;
          const irisDist = Math.hypot(dx, dy);
          if (irisDist < irisR) {
            r = 24;
            g = 20;
            b = 20;
            if (irisDist < irisR * 0.55) {
              r = 6;
              g = 5;
              b = 8;
            }
          }
          // 極めて小さな冷たいキャッチライト
          if (Math.hypot(dx + 0.018, dy + 0.018) < 0.018) {
            r = 240;
            g = 242;
            b = 248;
          }
        }
      }

      // 5. 鼻筋ハイライト＋鼻側面シャドウ＋鼻孔の影
      const noseRidge = Math.exp(-((nx * nx) / 0.0045 + ((ny - 0.06) * (ny - 0.06)) / 0.06));
      r += noseRidge * 28;
      g += noseRidge * 25;
      b += noseRidge * 22;

      const noseUnder = Math.exp(-((nx * nx) / 0.018 + ((ny - 0.255) * (ny - 0.255)) / 0.0035));
      r -= noseUnder * 54;
      g -= noseUnder * 58;
      b -= noseUnder * 54;

      for (const nostX of [-0.055, 0.055]) {
        const nd = Math.hypot(nx - nostX, ny - 0.235);
        if (nd < 0.028) {
          r -= 68;
          g -= 72;
          b -= 68;
        }
      }

      // 6. ほうれい線の陰影（線画ではなく柔らかい影の帯）
      for (const s of [-1, 1]) {
        const foldX = s * (0.14 + Math.max(0, ny - 0.2) * 0.52);
        if (ny > 0.18 && ny < 0.62) {
          const fold = Math.exp(-(((nx - foldX) * (nx - foldX)) / 0.0032));
          const foldStr = kind === 'boss' || kind === 'otsubone' ? 38 : 22;
          r -= fold * foldStr;
          g -= fold * (foldStr + 4);
          b -= fold * foldStr;
        }
      }

      // 7. 青髭のうっすら色ムラ（主人公＆上司）＋上司のちょび髭
      if ((kind === 'salaryman' || kind === 'salaryman-mad' || kind === 'boss') && ny > 0.34 && ny < 0.86) {
        const stubble = Math.exp(-((nx * nx) / 0.26 + ((ny - 0.62) * (ny - 0.62)) / 0.07));
        r -= stubble * 24;
        g -= stubble * 18;
        b -= stubble * 10;
      }
      if (kind === 'boss' && Math.abs(nx) < 0.19 && ny > 0.28 && ny < 0.37) {
        const m = 0.72 + hashNoise(x, y, 99) * 0.22;
        r = r * (1 - m) + 34 * m;
        g = g * (1 - m) + 30 * m;
        b = b * (1 - m) + 30 * m;
      }

      // 8. リアルな唇の陰影（上唇は影・下唇は光・キャラ別表情）
      const mouthY = 0.48;
      const smileCurve =
        kind === 'otsubone'
          ? -nx * nx * 0.28
          : kind === 'salaryman-mad'
            ? -nx * nx * 0.38
            : kind === 'boss'
              ? nx * nx * 0.18
              : -nx * nx * 0.06;
      const mdy = ny - (mouthY + smileCurve);
      const mouthW = kind === 'salaryman-mad' ? 0.3 : kind === 'otsubone' ? 0.26 : 0.22;

      if (Math.abs(nx) < mouthW) {
        const taper = 1 - Math.abs(nx) / mouthW;
        const lipH = (kind === 'salaryman-mad' ? 0.085 : 0.062) * taper;
        if (Math.abs(mdy) < lipH) {
          if (kind === 'otsubone') {
            // 深いローズ口紅＋硬直した微笑み
            const shade = mdy < 0 ? 0.78 : 1.05;
            r = 148 * shade;
            g = 52 * shade;
            b = 74 * shade;
          } else if (kind === 'salaryman-mad' && Math.abs(mdy) < lipH * 0.56) {
            // キレた不気味な白い歯の覗く硬直笑顔
            r = 212;
            g = 206;
            b = 192;
          } else {
            // 自然なリアル唇トーン
            const shade = mdy < 0 ? 0.82 : 1.02;
            r = 156 * shade;
            g = 104 * shade;
            b = 98 * shade;
          }
          // 口の合わせ目の暗い影
          if (Math.abs(mdy) < 0.015 && kind !== 'salaryman-mad') {
            r *= 0.45;
            g *= 0.42;
            b *= 0.44;
          }
        }
      }

      // 下唇のすぐ下のくぼみ影
      const chinShadow = Math.exp(-((nx * nx) / 0.04 + ((ny - 0.59) * (ny - 0.59)) / 0.005));
      r -= chinShadow * 28;
      g -= chinShadow * 30;
      b -= chinShadow * 28;

      const idx = (y * W + x) * 4;
      data[idx] = clamp255(r);
      data[idx + 1] = clamp255(g);
      data[idx + 2] = clamp255(b);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  // PS1 減色＋4×4 Bayer ディザリング＋微細ノイズを焼き込む！
  applyPs1QuantizeAndDither(ctx, W, H, 18, 9, seed);

  const tex = makeNearestTexture(canvas);
  faceCache.set(kind, tex);
  return tex;
}

/**
 * 64×64 PS1風 粗い布目・シワ・毛束テクスチャー（NearestFilter + Bayerディザ）
 */
export function getPs1FabricTexture(
  kind: Ps1FabricKind,
  customHex?: number,
): THREE.CanvasTexture {
  const key = `${kind}:${customHex ?? ''}`;
  const cached = fabricCache.get(key);
  if (cached) return cached;

  const W = 64;
  const H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const baseColor = new THREE.Color(
    customHex !== undefined
      ? customHex
      : kind === 'suit-navy'
        ? 0x1b2436
        : kind === 'suit-boss'
          ? 0x525e6e
          : kind === 'cardigan-otsubone'
            ? 0x4d1934
            : kind === 'skirt-dark'
              ? 0x1a1826
              : kind === 'hair-gray'
                ? 0x9aa4b2
                : 0x141318,
  );
  const br = Math.round(baseColor.r * 255);
  const bg = Math.round(baseColor.g * 255);
  const bb = Math.round(baseColor.b * 255);

  const img = ctx.createImageData(W, H);
  const d = img.data;
  const isHair = kind === 'hair-dark' || kind === 'hair-gray';

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      let mod = 0;
      if (isHair) {
        // 縦方向の粗い毛束ノイズ
        const strand = hashNoise(x, Math.floor(y / 6), 5) - 0.5;
        mod = strand * 32 + Math.sin(x * 0.7) * 6;
      } else {
        // スーツ／ニットの布目＋シワ陰影
        const weave = ((x + y) % 2 === 0 ? 4 : -4) + (hashNoise(x, y, 3) - 0.5) * 14;
        const crease = Math.sin(y * 0.24 + x * 0.08) * 9;
        mod = weave + crease;
      }
      d[idx] = clamp255(br + mod);
      d[idx + 1] = clamp255(bg + mod);
      d[idx + 2] = clamp255(bb + mod);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  applyPs1QuantizeAndDither(ctx, W, H, 16, 6, 7);

  const tex = makeNearestTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  fabricCache.set(key, tex);
  return tex;
}
