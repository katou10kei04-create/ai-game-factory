import * as THREE from 'three';

export type UncannyFaceKind =
  | 'salaryman'
  | 'salaryman-mad'
  | 'colleague'
  | 'boss'
  | 'otsubone';

export interface UncannySalarymanRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  tie: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  feverAura: THREE.Mesh;
  smashArc: THREE.Mesh;
  setMadFace: (mad: boolean) => void;
}

export interface UncannyBossRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  angerSprite: THREE.Sprite;
  speechSprite: THREE.Sprite | null;
}

export interface UncannyOtsuboneRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  speechSprite: THREE.Sprite;
  setSpeech: (text: string, borderHex?: string) => void;
}

export interface UncannyColleagueParts {
  group: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
}

const faceTexCache = new Map<UncannyFaceKind, THREE.CanvasTexture>();
let sharedHeadGeo: THREE.SphereGeometry | null = null;
let sharedFaceShellGeo: THREE.SphereGeometry | null = null;
let sharedNeckGeo: THREE.CylinderGeometry | null = null;
let sharedEarGeo: THREE.SphereGeometry | null = null;

function getSharedHeadGeometries() {
  if (!sharedHeadGeo) {
    // わずかに縦長で人間比率からズレた不気味な卵型ヘッド
    sharedHeadGeo = new THREE.SphereGeometry(0.245, 22, 18);
    sharedHeadGeo.scale(0.92, 1.15, 0.96);

    // +Z正面にぴったり沿う歪みのない顔テクスチャー用シェル（phi=PI/2 が +Z 正面）
    sharedFaceShellGeo = new THREE.SphereGeometry(
      0.251,
      20,
      16,
      Math.PI / 2 - 0.92,
      1.84,
      0.42,
      Math.PI - 0.84,
    );
    sharedFaceShellGeo.scale(0.92, 1.15, 0.96);

    sharedNeckGeo = new THREE.CylinderGeometry(0.082, 0.095, 0.2, 12);
    sharedEarGeo = new THREE.SphereGeometry(0.055, 10, 8);
    sharedEarGeo.scale(0.45, 1.1, 0.72);
  }
  return {
    headGeo: sharedHeadGeo,
    faceShellGeo: sharedFaceShellGeo!,
    neckGeo: sharedNeckGeo!,
    earGeo: sharedEarGeo!,
  };
}

/**
 * プロシージャル高解像度 512×512「不気味な谷（Uncanny Valley）」顔テクスチャー生成＆キャッシュ
 * - 生々しい白目＋見開いた黒目（目が笑っていない）
 * - 目の下のクマ・薄いほうれい線・鼻筋の陰影・蝋人形っぽい肌艶
 */
export function getUncannyFaceTexture(kind: UncannyFaceKind): THREE.CanvasTexture {
  const cached = faceTexCache.get(kind);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // 1. 蝋人形風のやや青白いワックス肌ベース＆立体陰影
  const baseTone =
    kind === 'otsubone'
      ? '#f3ded2'
      : kind === 'boss'
        ? '#ebc1a7'
        : kind === 'colleague'
          ? '#ecd3c3'
          : '#f0d3c2';
  const shadeTone =
    kind === 'otsubone'
      ? '#c8a79c'
      : kind === 'boss'
        ? '#be896d'
        : '#bfa091';

  const bgGrad = ctx.createRadialGradient(256, 224, 40, 256, 256, 290);
  bgGrad.addColorStop(0, baseTone);
  bgGrad.addColorStop(0.7, baseTone);
  bgGrad.addColorStop(1, shadeTone);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 512, 512);

  // ワックスのような不自然な額＆頬の光沢ハイライト
  const drawWaxHighlight = (x: number, y: number, r: number, alpha: number) => {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(255, 250, 245, ${alpha})`);
    g.addColorStop(1, 'rgba(255, 250, 245, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  drawWaxHighlight(256, 125, 76, 0.34);
  drawWaxHighlight(168, 280, 48, 0.24);
  drawWaxHighlight(344, 280, 48, 0.24);

  // 2. 目の下の深いクマ（不気味な疲労感）
  const bagAlpha =
    kind === 'salaryman' || kind === 'salaryman-mad'
      ? 0.42
      : kind === 'colleague'
        ? 0.32
        : 0.26;
  for (const ex of [176, 336]) {
    const bagGrad = ctx.createRadialGradient(ex, 244, 6, ex, 244, 52);
    bagGrad.addColorStop(0, `rgba(74, 56, 86, ${bagAlpha})`);
    bagGrad.addColorStop(1, 'rgba(74, 56, 86, 0)');
    ctx.fillStyle = bagGrad;
    ctx.beginPath();
    ctx.ellipse(ex, 246, 54, 24, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. 妙に生々しい白目＋見開いた黒目（目が笑っていない）
  const eyeY = 216;
  const eyeW = kind === 'boss' || kind === 'otsubone' ? 46 : 44;
  const eyeH = kind === 'salaryman-mad' || kind === 'otsubone' ? 27 : 23;
  for (const ex of [176, 336]) {
    // うっすら赤い目縁
    ctx.fillStyle = 'rgba(138, 62, 62, 0.45)';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, eyeW + 4, eyeH + 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // 生々しい白目（やや黄み〜充血がかった白）
    ctx.fillStyle = '#f8f6f2';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, eyeW, eyeH, 0, 0, Math.PI * 2);
    ctx.fill();

    // 充血の細い血管
    ctx.strokeStyle = 'rgba(185, 45, 55, 0.34)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ex - eyeW + 5, eyeY + 2);
    ctx.lineTo(ex - eyeW + 19, eyeY - 2);
    ctx.moveTo(ex + eyeW - 5, eyeY + 3);
    ctx.lineTo(ex + eyeW - 18, eyeY - 1);
    ctx.stroke();

    // 見開いた黒目（白目の中に浮くように小さめ〜中サイズで不気味さを強調）
    const irisR = kind === 'otsubone' || kind === 'salaryman-mad' ? 14 : 16;
    ctx.fillStyle = kind === 'otsubone' ? '#1e1624' : '#1b1411';
    ctx.beginPath();
    ctx.arc(ex, eyeY, irisR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#040406';
    ctx.beginPath();
    ctx.arc(ex, eyeY, irisR * 0.56, 0, Math.PI * 2);
    ctx.fill();

    // 蝋人形のような冷たい小さな点ハイライト
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - 4.5, eyeY - 5, 3.4, 0, Math.PI * 2);
    ctx.fill();

    // くっきりした上まぶた線
    ctx.strokeStyle = '#3a2722';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY - 1, eyeW + 1, eyeH + 1, 0, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();

    // 二重まぶたの薄い折り目
    ctx.strokeStyle = 'rgba(92, 58, 50, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY - 10, eyeW - 4, eyeH * 0.72, 0, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }

  // 4. 眉毛
  ctx.strokeStyle = kind === 'boss' ? '#2c292b' : '#241a18';
  ctx.lineCap = 'round';
  if (kind === 'boss') {
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(132, 162);
    ctx.lineTo(222, 184);
    ctx.moveTo(380, 162);
    ctx.lineTo(290, 184);
    ctx.stroke();
  } else if (kind === 'otsubone') {
    // 細く吊り上がった不気味なアーチ眉
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(132, 174);
    ctx.quadraticCurveTo(176, 152, 222, 170);
    ctx.moveTo(380, 174);
    ctx.quadraticCurveTo(336, 152, 290, 170);
    ctx.stroke();
  } else {
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(134, 172);
    ctx.quadraticCurveTo(176, 164, 218, 174);
    ctx.moveTo(378, 172);
    ctx.quadraticCurveTo(336, 164, 294, 174);
    ctx.stroke();
  }

  // 5. 鼻筋の陰影＋小鼻
  ctx.strokeStyle = 'rgba(115, 76, 62, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(246, 228);
  ctx.lineTo(239, 304);
  ctx.moveTo(266, 228);
  ctx.lineTo(273, 304);
  ctx.stroke();
  drawWaxHighlight(256, 272, 16, 0.35);

  ctx.fillStyle = 'rgba(92, 54, 46, 0.55)';
  ctx.beginPath();
  ctx.ellipse(244, 310, 7, 4, 0.25, 0, Math.PI * 2);
  ctx.ellipse(268, 310, 7, 4, -0.25, 0, Math.PI * 2);
  ctx.fill();

  // 6. 薄いほうれい線（不気味なリアル感の要）
  ctx.strokeStyle =
    kind === 'boss' || kind === 'otsubone'
      ? 'rgba(105, 62, 54, 0.55)'
      : 'rgba(115, 76, 66, 0.34)';
  ctx.lineWidth = kind === 'boss' || kind === 'otsubone' ? 4.5 : 3;
  ctx.beginPath();
  ctx.moveTo(212, 304);
  ctx.quadraticCurveTo(188, 344, 184, 382);
  ctx.moveTo(300, 304);
  ctx.quadraticCurveTo(324, 344, 328, 382);
  ctx.stroke();

  // 7. 硬直した口元（キャラ別の不気味な表情）
  if (kind === 'otsubone') {
    // 張り付いた怖い微笑み（深いローズ口紅＋笑っていない目とのギャップ）
    ctx.fillStyle = '#9f2a47';
    ctx.beginPath();
    ctx.moveTo(192, 368);
    ctx.quadraticCurveTo(256, 404, 320, 368);
    ctx.quadraticCurveTo(256, 382, 192, 368);
    ctx.fill();
    ctx.strokeStyle = '#5c1428';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(186, 364);
    ctx.quadraticCurveTo(256, 402, 326, 364);
    ctx.stroke();
  } else if (kind === 'salaryman-mad') {
    // キレた限界社会人：口角が不気味に上がり白い歯が並ぶ硬直笑顔
    ctx.fillStyle = '#702028';
    ctx.beginPath();
    ctx.moveTo(186, 362);
    ctx.quadraticCurveTo(256, 412, 326, 362);
    ctx.quadraticCurveTo(256, 380, 186, 362);
    ctx.fill();
    ctx.fillStyle = '#f8f7f2';
    ctx.beginPath();
    ctx.moveTo(198, 368);
    ctx.quadraticCurveTo(256, 396, 314, 368);
    ctx.quadraticCurveTo(256, 380, 198, 368);
    ctx.fill();
  } else if (kind === 'boss') {
    // ちょび髭＋しかめっ面
    ctx.fillStyle = '#241e20';
    ctx.fillRect(216, 326, 80, 16);
    ctx.strokeStyle = '#5c2a24';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(204, 380);
    ctx.quadraticCurveTo(256, 362, 308, 380);
    ctx.stroke();
  } else if (kind === 'colleague') {
    // 虚無の半開き口
    ctx.fillStyle = '#8b514e';
    ctx.beginPath();
    ctx.ellipse(256, 372, 34, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d1c1d';
    ctx.beginPath();
    ctx.ellipse(256, 372, 22, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // 通常主人公：張り付いた薄い真顔スマイル
    ctx.strokeStyle = '#7a4542';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(198, 372);
    ctx.quadraticCurveTo(256, 388, 314, 372);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  faceTexCache.set(kind, tex);
  return tex;
}

function createWaxSkinMat(colorHex: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.34,
    metalness: 0.05,
  });
}

function buildUncannyHeadCore(
  faceKind: UncannyFaceKind,
  skinColorHex: number,
): { head: THREE.Group; faceMat: THREE.MeshStandardMaterial; skinMat: THREE.MeshStandardMaterial } {
  const { headGeo, faceShellGeo, neckGeo, earGeo } = getSharedHeadGeometries();
  const head = new THREE.Group();
  const skinMat = createWaxSkinMat(skinColorHex);

  // 細い首
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.y = 0.06;
  head.add(neck);

  // わずかに縦長の卵型ベース頭部
  const skull = new THREE.Mesh(headGeo, skinMat);
  skull.position.y = 0.29;
  head.add(skull);

  // 高解像度不気味顔シェル（+Z正面）
  const faceMat = new THREE.MeshStandardMaterial({
    map: getUncannyFaceTexture(faceKind),
    roughness: 0.34,
    metalness: 0.05,
  });
  const faceShell = new THREE.Mesh(faceShellGeo, faceMat);
  faceShell.position.y = 0.29;
  head.add(faceShell);

  // リアル寄りの耳（左右）
  for (const ex of [-0.225, 0.225]) {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.position.set(ex, 0.28, -0.01);
    head.add(ear);
  }

  return { head, faceMat, skinMat };
}

function createSpeechSprite(text: string, borderHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 104;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(12, 16, 30, 0.94)';
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(10, 10, 400, 84, 22);
  ctx.fill();
  ctx.stroke();

  ctx.font = '900 28px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 210, 53);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  sprite.renderOrder = 30;
  sprite.scale.set(1.75, 0.44, 1);
  return sprite;
}

/**
 * 不気味な谷3D主人公（限界社会人）
 */
export function buildUncannySalaryman3D(): UncannySalarymanRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.85;
  root.add(pelvis);

  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.46,
    metalness: 0.14,
  });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x11131a, roughness: 0.55 });
  const tieMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0x9f1239,
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.3 });

  const torso = new THREE.Group();
  pelvis.add(torso);

  const jacket = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.82, 0.35), suitMat);
  jacket.position.y = 0.41;
  torso.add(jacket);

  const shirtV = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.46, 0.05), shirtMat);
  shirtV.position.set(0, 0.56, 0.18);
  torso.add(shirtV);

  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.06), tieMat);
  tie.position.set(0, 0.5, 0.21);
  torso.add(tie);

  const { head, faceMat, skinMat } = buildUncannyHeadCore('salaryman', 0xf0d3c2);
  head.position.set(0, 0.82, 0);
  torso.add(head);

  // 七三分けサラリーマン髪
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.258, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCap.scale.set(0.95, 1.12, 0.98);
  hairCap.position.set(0, 0.31, -0.02);
  head.add(hairCap);

  // 細縁メガネ（奥の見開いた目が透けて見える不気味仕様）
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.75,
    roughness: 0.25,
  });
  const ringGeo = new THREE.TorusGeometry(0.065, 0.008, 8, 20);
  for (const gx of [-0.082, 0.082]) {
    const rim = new THREE.Mesh(ringGeo, rimMat);
    rim.position.set(gx, 0.31, 0.228);
    head.add(rim);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.01, 0.01), rimMat);
  bridge.position.set(0, 0.315, 0.232);
  head.add(bridge);

  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.74, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.22), suitMat);
    sleeve.position.y = -0.3;
    pivot.add(sleeve);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), skinMat);
    fist.position.y = -0.66;
    pivot.add(fist);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.44);
  const rightArm = makeArm(0.44);

  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.26), suitMat);
    leg.position.y = -0.36;
    pivot.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.36), shoeMat);
    shoe.position.set(0, -0.78, 0.06);
    pivot.add(shoe);
    pelvis.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.18);
  const rightLeg = makeLeg(0.18);

  const feverAura = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.08, 10, 32),
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.75,
    }),
  );
  feverAura.rotation.x = Math.PI / 2;
  feverAura.position.y = 0.08;
  feverAura.visible = false;
  root.add(feverAura);

  const smashArc = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.55, 22, 1, 0, Math.PI * 0.8),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    }),
  );
  smashArc.rotation.x = Math.PI / 2;
  smashArc.position.y = 1.1;
  root.add(smashArc);

  let isMad = false;
  const setMadFace = (mad: boolean) => {
    if (isMad === mad) return;
    isMad = mad;
    faceMat.map = getUncannyFaceTexture(mad ? 'salaryman-mad' : 'salaryman');
    faceMat.needsUpdate = true;
  };

  return {
    root,
    pelvis,
    torso,
    head,
    tie,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    feverAura,
    smashArc,
    setMadFace,
  };
}

/**
 * 不気味な谷3D上司（ぎょろ目・濃いほうれい線・ちょび髭・蝋人形肌）
 */
export function buildUncannyBoss3D(
  speechText?: string,
  speechBorder = '#f43f5e',
): UncannyBossRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.85;
  root.add(pelvis);

  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.42,
    metalness: 0.2,
  });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.48 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55 });
  const tieMat = new THREE.MeshStandardMaterial({
    color: 0xa855f7,
    emissive: 0x7e22ce,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  const goldPinMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xd97706,
    emissiveIntensity: 0.7,
    metalness: 0.85,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 });

  const torso = new THREE.Group();
  pelvis.add(torso);

  const jacket = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.86, 0.44), suitMat);
  jacket.position.y = 0.43;
  torso.add(jacket);

  const shirtV = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.46, 0.06), shirtMat);
  shirtV.position.set(0, 0.58, 0.22);
  torso.add(shirtV);

  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.07), tieMat);
  tie.position.set(0, 0.52, 0.25);
  torso.add(tie);

  const tiePin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.04), goldPinMat);
  tiePin.position.set(0, 0.55, 0.28);
  torso.add(tiePin);

  const { head, skinMat } = buildUncannyHeadCore('boss', 0xebc1a7);
  head.position.set(0, 0.86, 0);
  torso.add(head);

  // 側頭・後頭部の白髪（頭頂部はワックス肌でツルッと）
  const hairBack = new THREE.Mesh(
    new THREE.SphereGeometry(0.252, 16, 12, Math.PI, Math.PI, Math.PI * 0.26, Math.PI * 0.44),
    hairMat,
  );
  hairBack.scale.set(0.96, 1.1, 0.98);
  hairBack.position.set(0, 0.3, -0.02);
  head.add(hairBack);

  const angerCanvas = document.createElement('canvas');
  angerCanvas.width = 128;
  angerCanvas.height = 128;
  const actx = angerCanvas.getContext('2d')!;
  actx.font = 'bold 92px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  actx.textAlign = 'center';
  actx.textBaseline = 'middle';
  actx.fillText('💢', 64, 68);
  const angerTex = new THREE.CanvasTexture(angerCanvas);
  const angerSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: angerTex, transparent: true, depthTest: false }),
  );
  angerSprite.position.set(0.32, 0.65, 0.1);
  angerSprite.scale.set(0.45, 0.45, 1);
  head.add(angerSprite);

  let speechSprite: THREE.Sprite | null = null;
  if (speechText) {
    speechSprite = createSpeechSprite(speechText, speechBorder);
    speechSprite.position.set(0, 2.15, 0.1);
    root.add(speechSprite);
  }

  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.76, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.64, 0.24), suitMat);
    sleeve.position.y = -0.3;
    pivot.add(sleeve);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), skinMat);
    fist.position.y = -0.68;
    pivot.add(fist);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.54);
  const rightArm = makeArm(0.54);

  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.72, 0.28), pantsMat);
    leg.position.y = -0.36;
    pivot.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.38), shoeMat);
    shoe.position.set(0, -0.78, 0.06);
    pivot.add(shoe);
    pelvis.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.2);
  const rightLeg = makeLeg(0.2);

  return {
    root,
    pelvis,
    torso,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    angerSprite,
    speechSprite,
  };
}

/**
 * 不気味な谷3Dお局（OTSUBONE）
 * ボブ＋お団子ヘア・細い銀縁メガネ・カーディガン・タイトスカート
 * 体はそのままで首（head）だけギギギと90〜180度回転して凝視する！
 */
export function buildUncannyOtsubone3D(): UncannyOtsuboneRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.84;
  root.add(pelvis);

  const cardiganMat = new THREE.MeshStandardMaterial({
    color: 0x581c3a,
    roughness: 0.62,
    metalness: 0.06,
  });
  const blouseMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x1e1b2e, roughness: 0.6 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x141016, roughness: 0.45 });
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.9,
    roughness: 0.18,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 });

  const torso = new THREE.Group();
  pelvis.add(torso);

  const upperBody = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.78, 0.3), cardiganMat);
  upperBody.position.y = 0.4;
  torso.add(upperBody);

  const blouseV = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.04), blouseMat);
  blouseV.position.set(0, 0.54, 0.155);
  torso.add(blouseV);

  // パール風ネックレス（お局ディテール）
  const pearlMat = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    roughness: 0.2,
    metalness: 0.25,
  });
  const necklace = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.016, 8, 16), pearlMat);
  necklace.rotation.x = Math.PI / 2.2;
  necklace.position.set(0, 0.76, 0.08);
  torso.add(necklace);

  // タイトスカート
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.28, 0.56, 14), skirtMat);
  skirt.position.set(0, -0.2, 0);
  pelvis.add(skirt);

  // 不気味な谷ヘッド（首が独立して180度回転可能）
  const { head, skinMat } = buildUncannyHeadCore('otsubone', 0xf3ded2);
  head.position.set(0, 0.81, 0);
  torso.add(head);

  // きっちりまとめたボブヘア＋後頭部お団子
  const bobHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairMat,
  );
  bobHair.scale.set(0.96, 1.13, 1.0);
  bobHair.position.set(0, 0.31, -0.025);
  head.add(bobHair);

  const hairBun = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), hairMat);
  hairBun.position.set(0, 0.36, -0.28);
  head.add(hairBun);

  // 細い銀縁メガネ（奥で白目＆黒目がギラリ）
  const rimGeo = new THREE.TorusGeometry(0.068, 0.0085, 8, 22);
  for (const gx of [-0.085, 0.085]) {
    const rim = new THREE.Mesh(rimGeo, silverMat);
    rim.position.set(gx, 0.31, 0.232);
    head.add(rim);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.01, 0.01), silverMat);
  bridge.position.set(0, 0.315, 0.235);
  head.add(bridge);

  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.72, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.58, 0.18), cardiganMat);
    sleeve.position.y = -0.28;
    pivot.add(sleeve);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), skinMat);
    hand.position.y = -0.62;
    pivot.add(hand);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.37);
  const rightArm = makeArm(0.37);

  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, -0.42, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.36, 10), skinMat);
    leg.position.y = -0.18;
    pivot.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.24), shoeMat);
    shoe.position.set(0, -0.38, 0.04);
    pivot.add(shoe);
    pelvis.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.12);
  const rightLeg = makeLeg(0.12);

  let speechSprite = createSpeechSprite('👁️ あら…見てるわよ', '#c084fc');
  speechSprite.position.set(0, 2.1, 0.1);
  speechSprite.visible = false;
  root.add(speechSprite);

  const setSpeech = (text: string, borderHex = '#c084fc') => {
    root.remove(speechSprite);
    (speechSprite.material as THREE.SpriteMaterial).map?.dispose();
    (speechSprite.material as THREE.SpriteMaterial).dispose();
    speechSprite = createSpeechSprite(text, borderHex);
    speechSprite.position.set(0, 2.1, 0.1);
    speechSprite.visible = true;
    root.add(speechSprite);
  };

  return {
    root,
    pelvis,
    torso,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    speechSprite,
    setSpeech,
  };
}

/**
 * 不気味な谷3D同僚（デスク着席＆吹っ飛び共通の軽量モデル）
 * 吹っ飛び中も虚無顔でカメラ方向をじっと見つめる！
 */
export function buildUncannyColleague3D(
  outfitColor: number,
  hairColor: number,
  seated: boolean,
): UncannyColleagueParts {
  const group = new THREE.Group();
  const outfitMat = new THREE.MeshStandardMaterial({ color: outfitColor, roughness: 0.5 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.6 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.64, 0.28), outfitMat);
  torso.position.y = 0.36;
  group.add(torso);

  const { head } = buildUncannyHeadCore('colleague', 0xecd3c3);
  head.scale.setScalar(0.84);
  head.position.set(0, 0.66, 0);
  // 着席時はPC側(-Z)を向き、吹っ飛び時はカメラ側(+Z)をじっと見る！
  head.rotation.y = seated ? Math.PI : 0;
  group.add(head);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.256, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCap.scale.set(0.95, 1.12, 0.98);
  hairCap.position.set(0, 0.31, -0.02);
  head.add(hairCap);

  const armGeo = new THREE.BoxGeometry(0.15, 0.48, 0.16);
  const leftArm = new THREE.Mesh(armGeo, outfitMat);
  const rightArm = new THREE.Mesh(armGeo, outfitMat);
  if (seated) {
    leftArm.position.set(-0.32, 0.44, -0.22);
    leftArm.rotation.x = -1.1;
    rightArm.position.set(0.32, 0.44, -0.22);
    rightArm.rotation.x = -1.1;
  } else {
    leftArm.position.set(-0.36, 0.82, 0);
    leftArm.rotation.z = 0.55;
    rightArm.position.set(0.36, 0.82, 0);
    rightArm.rotation.z = -0.55;
    const legGeo = new THREE.BoxGeometry(0.18, 0.52, 0.2);
    const leftLeg = new THREE.Mesh(legGeo, outfitMat);
    leftLeg.position.set(-0.14, -0.18, 0);
    leftLeg.rotation.z = 0.25;
    const rightLeg = new THREE.Mesh(legGeo, outfitMat);
    rightLeg.position.set(0.14, -0.18, 0);
    rightLeg.rotation.z = -0.25;
    group.add(leftLeg, rightLeg);
  }
  group.add(leftArm, rightArm);

  return { group, head, leftArm, rightArm };
}
