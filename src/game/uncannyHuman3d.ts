import * as THREE from 'three';
import {
  getPs1FabricTexture,
  getPs1FaceTexture,
  type Ps1FaceKind,
} from './ps1Textures';

export type UncannyFaceKind = Ps1FaceKind;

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

// PS1風カクカク・ローポリ頭蓋骨＆顔シェル（共有ジオメトリを1度だけ構築）
let sharedSkullGeo: THREE.BufferGeometry | null = null;
let sharedFaceGeo: THREE.BufferGeometry | null = null;
let sharedNeckGeo: THREE.CylinderGeometry | null = null;
let sharedEarGeo: THREE.BoxGeometry | null = null;
let sharedNoseGeo: THREE.ConeGeometry | null = null;

function sculptPs1HeadVertices(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // 1. リアル頭蓋骨の縦横比（やや細面・顎先をシャープに絞る）
    x *= 0.86;
    y *= 1.18;
    z *= 0.94;

    if (y < -0.02) {
      // 下顎・顎先をキュッと細くカクカク造形
      const jawT = Math.min(1, (-y - 0.02) / 0.22);
      x *= 1 - jawT * 0.34;
      z *= 1 - jawT * 0.14;
      if (z > 0) z += jawT * 0.018;
    }

    // 2. 眼窩のわずかな落ちくぼみ（+Z正面の目元を少し引っ込める）
    if (z > 0.1 && y > 0.0 && y < 0.085 && Math.abs(x) > 0.025 && Math.abs(x) < 0.12) {
      z -= 0.016;
    }

    // 3. 鼻筋のわずかな盛り上がり
    if (z > 0.12 && y > -0.06 && y < 0.045 && Math.abs(x) < 0.032) {
      z += 0.024;
    }

    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

function getPs1HeadGeometries() {
  if (!sharedSkullGeo) {
    // 8角×6段のカクカクPS1頭蓋骨
    sharedSkullGeo = new THREE.SphereGeometry(0.185, 8, 6);
    sculptPs1HeadVertices(sharedSkullGeo);

    // +Z正面の低分割フェイスパネル（64〜72px NearestFilter顔テクスチャーが立体的にハマる）
    sharedFaceGeo = new THREE.SphereGeometry(
      0.19,
      8,
      6,
      Math.PI / 2 - 0.86,
      1.72,
      0.44,
      Math.PI - 0.88,
    );
    sculptPs1HeadVertices(sharedFaceGeo);

    sharedNeckGeo = new THREE.CylinderGeometry(0.06, 0.072, 0.15, 6);
    sharedEarGeo = new THREE.BoxGeometry(0.03, 0.085, 0.045);
    // 立体的に突き出たPS1ローポリ鼻プリズム
    sharedNoseGeo = new THREE.ConeGeometry(0.028, 0.078, 3);
  }
  return {
    skullGeo: sharedSkullGeo,
    faceGeo: sharedFaceGeo!,
    neckGeo: sharedNeckGeo!,
    earGeo: sharedEarGeo!,
    noseGeo: sharedNoseGeo!,
  };
}

function makePs1Mat(
  colorOrHex: number,
  map?: THREE.Texture,
  roughness = 0.84,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: colorOrHex,
    map,
    roughness,
    metalness: 0.04,
    flatShading: true,
  });
}

function buildPs1HeadCore(
  faceKind: Ps1FaceKind,
  skinColorHex: number,
): { head: THREE.Group; faceMat: THREE.MeshStandardMaterial; skinMat: THREE.MeshStandardMaterial } {
  const { skullGeo, faceGeo, neckGeo, earGeo, noseGeo } = getPs1HeadGeometries();
  const head = new THREE.Group();
  const skinMat = makePs1Mat(skinColorHex, undefined, 0.78);

  // 細い角張った首
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.y = 0.05;
  head.add(neck);

  // 低分割カクカク頭蓋骨
  const skull = new THREE.Mesh(skullGeo, skinMat);
  skull.position.y = 0.255;
  head.add(skull);

  // 72×72 粗画質実写風顔シェル（NearestFilter＋flatShading）
  const faceMat = new THREE.MeshStandardMaterial({
    map: getPs1FaceTexture(faceKind),
    roughness: 0.76,
    metalness: 0.04,
    flatShading: true,
  });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.position.y = 0.255;
  head.add(faceMesh);

  // 突き出たローポリ立体鼻プリズム
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, 0.235, 0.185);
  nose.rotation.x = Math.PI * 0.44;
  head.add(nose);

  // 角張った小さな耳
  for (const ex of [-0.165, 0.165]) {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.position.set(ex, 0.25, -0.01);
    head.add(ear);
  }

  return { head, faceMat, skinMat };
}

function createSpeechSprite(text: string, borderHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 104;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 14, 24, 0.94)';
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(10, 10, 400, 84, 20);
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
  sprite.scale.set(1.72, 0.42, 1);
  return sprite;
}

/**
 * 7頭身リアル等身 PS1風ローポリ主人公（限界社会人）
 */
export function buildUncannySalaryman3D(): UncannySalarymanRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.88;
  root.add(pelvis);

  const suitMat = makePs1Mat(0xffffff, getPs1FabricTexture('suit-navy'), 0.86);
  const pantsMat = makePs1Mat(0xdbe2ee, getPs1FabricTexture('suit-navy'), 0.88);
  const shirtMat = makePs1Mat(0xe8eef5, undefined, 0.85);
  const hairMat = makePs1Mat(0xffffff, getPs1FabricTexture('hair-dark'), 0.82);
  const tieMat = makePs1Mat(0xc8233f, undefined, 0.65);
  const shoeMat = makePs1Mat(0x11131a, undefined, 0.55);

  const torso = new THREE.Group();
  pelvis.add(torso);

  // リアル等身の逆三角形テーパード胸板＋肩パッド
  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.175, 0.66, 6),
    suitMat,
  );
  chest.scale.set(1.12, 1, 0.68);
  chest.position.y = 0.34;
  torso.add(chest);

  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.24), suitMat);
  shoulders.position.y = 0.62;
  torso.add(shoulders);

  const shirtV = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.04), shirtMat);
  shirtV.position.set(0, 0.47, 0.145);
  torso.add(shirtV);

  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.38, 0.045), tieMat);
  tie.position.set(0, 0.42, 0.165);
  torso.add(tie);

  // PS1リアル頭身ヘッド（7頭身バランス）
  const { head, faceMat, skinMat } = buildPs1HeadCore('salaryman', 0xc8aea0);
  head.position.set(0, 0.69, 0);
  torso.add(head);

  // 角張ったローポリ七三髪（頭蓋骨を完全に覆い、目元を隠さない高さ）
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.204, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.48),
    hairMat,
  );
  hairCap.scale.set(0.93, 1.24, 1.02);
  hairCap.position.set(0, 0.275, -0.015);
  head.add(hairCap);

  // 角張った細縁メガネ（6角ローポリ・奥の目がハッキリ見える細フレーム）
  const rimMat = makePs1Mat(0x283244, undefined, 0.35);
  const rimGeo = new THREE.TorusGeometry(0.044, 0.0042, 4, 6);
  for (const gx of [-0.056, 0.056]) {
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.set(gx, 0.275, 0.172);
    head.add(rim);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.008, 0.008), rimMat);
  bridge.position.set(0, 0.278, 0.174);
  head.add(bridge);

  // 細身のリアル等身テーパード腕
  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.63, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.058, 0.34, 6), suitMat);
    upper.position.y = -0.17;
    pivot.add(upper);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.32, 6), suitMat);
    lower.position.y = -0.47;
    pivot.add(lower);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.07), skinMat);
    hand.position.y = -0.66;
    pivot.add(hand);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.32);
  const rightArm = makeArm(0.32);

  // 長めのリアル等身テーパード脚＋革靴
  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.074, 0.42, 6), pantsMat);
    thigh.position.y = -0.21;
    pivot.add(thigh);
    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.058, 0.4, 6), pantsMat);
    calf.position.y = -0.6;
    pivot.add(calf);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.28), shoeMat);
    shoe.position.set(0, -0.83, 0.06);
    pivot.add(shoe);
    pelvis.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.125);
  const rightLeg = makeLeg(0.125);

  const feverAura = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.08, 8, 24),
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
    new THREE.RingGeometry(0.85, 1.55, 18, 1, 0, Math.PI * 0.8),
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
    faceMat.map = getPs1FaceTexture(mad ? 'salaryman-mad' : 'salaryman');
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
 * 7頭身リアル等身 PS1風ローポリ上司（がっちり体型＋白髪側頭＋ちょび髭＋粗画質実写顔）
 */
export function buildUncannyBoss3D(
  speechText?: string,
  speechBorder = '#f43f5e',
): UncannyBossRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.88;
  root.add(pelvis);

  const suitMat = makePs1Mat(0xffffff, getPs1FabricTexture('suit-boss'), 0.86);
  const pantsMat = makePs1Mat(0xcbd5e1, getPs1FabricTexture('suit-boss'), 0.88);
  const shirtMat = makePs1Mat(0xe8eef5, undefined, 0.85);
  const hairMat = makePs1Mat(0xffffff, getPs1FabricTexture('hair-gray'), 0.84);
  const tieMat = makePs1Mat(0x7e22ce, undefined, 0.65);
  const goldPinMat = makePs1Mat(0xfacc15, undefined, 0.3);
  const shoeMat = makePs1Mat(0x11131a, undefined, 0.55);

  const torso = new THREE.Group();
  pelvis.add(torso);

  // がっちり貫禄のある役員体型
  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.24, 0.7, 6),
    suitMat,
  );
  chest.scale.set(1.16, 1, 0.76);
  chest.position.y = 0.36;
  torso.add(chest);

  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.15, 0.28), suitMat);
  shoulders.position.y = 0.65;
  torso.add(shoulders);

  const shirtV = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.4, 0.05), shirtMat);
  shirtV.position.set(0, 0.5, 0.19);
  torso.add(shirtV);

  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.4, 0.055), tieMat);
  tie.position.set(0, 0.45, 0.21);
  torso.add(tie);

  const tiePin = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.03), goldPinMat);
  tiePin.position.set(0, 0.48, 0.235);
  torso.add(tiePin);

  const { head, skinMat } = buildPs1HeadCore('boss', 0xc69e88);
  head.position.set(0, 0.72, 0);
  torso.add(head);

  const hairBack = new THREE.Mesh(
    new THREE.SphereGeometry(0.194, 8, 5, Math.PI, Math.PI, Math.PI * 0.28, Math.PI * 0.42),
    hairMat,
  );
  hairBack.scale.set(0.9, 1.12, 0.96);
  hairBack.position.set(0, 0.26, -0.015);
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
  angerSprite.position.set(0.28, 0.56, 0.1);
  angerSprite.scale.set(0.42, 0.42, 1);
  head.add(angerSprite);

  let speechSprite: THREE.Sprite | null = null;
  if (speechText) {
    speechSprite = createSpeechSprite(speechText, speechBorder);
    speechSprite.position.set(0, 2.05, 0.1);
    root.add(speechSprite);
  }

  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.66, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.35, 6), suitMat);
    upper.position.y = -0.18;
    pivot.add(upper);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.32, 6), suitMat);
    lower.position.y = -0.49;
    pivot.add(lower);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.115, 0.08), skinMat);
    hand.position.y = -0.68;
    pivot.add(hand);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.39);
  const rightArm = makeArm(0.39);

  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.088, 0.42, 6), pantsMat);
    thigh.position.y = -0.21;
    pivot.add(thigh);
    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.068, 0.4, 6), pantsMat);
    calf.position.y = -0.6;
    pivot.add(calf);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.095, 0.3), shoeMat);
    shoe.position.set(0, -0.83, 0.06);
    pivot.add(shoe);
    pelvis.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.15);
  const rightLeg = makeLeg(0.15);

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
 * 7頭身リアル等身 PS1風ローポリお局（OTSUBONE）
 * 粗画質実写顔＋角張ったボブ＆お団子＋銀縁メガネ＋カーディガン＋タイトスカート
 * 体はそのままで首（head）だけギギギと180度回転して凝視する！
 */
export function buildUncannyOtsubone3D(): UncannyOtsuboneRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.86;
  root.add(pelvis);

  const cardiganMat = makePs1Mat(0xffffff, getPs1FabricTexture('cardigan-otsubone'), 0.88);
  const blouseMat = makePs1Mat(0xe5e9f0, undefined, 0.86);
  const skirtMat = makePs1Mat(0xffffff, getPs1FabricTexture('skirt-dark'), 0.88);
  const hairMat = makePs1Mat(0xffffff, getPs1FabricTexture('hair-dark'), 0.82);
  const silverMat = makePs1Mat(0xdbe2ea, undefined, 0.3);
  const shoeMat = makePs1Mat(0x11131a, undefined, 0.5);

  const torso = new THREE.Group();
  pelvis.add(torso);

  // 細身のリアル等身カーディガン上半身
  const upperBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.195, 0.145, 0.62, 6),
    cardiganMat,
  );
  upperBody.scale.set(1.12, 1, 0.66);
  upperBody.position.y = 0.32;
  torso.add(upperBody);

  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.2), cardiganMat);
  shoulders.position.y = 0.58;
  torso.add(shoulders);

  const blouseV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.035), blouseMat);
  blouseV.position.set(0, 0.44, 0.125);
  torso.add(blouseV);

  const pearlMat = makePs1Mat(0xf5f0e2, undefined, 0.4);
  const necklace = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 5, 10), pearlMat);
  necklace.rotation.x = Math.PI / 2.2;
  necklace.position.set(0, 0.61, 0.065);
  torso.add(necklace);

  // タイトスカート
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.2, 0.5, 6), skirtMat);
  skirt.scale.set(1.08, 1, 0.78);
  skirt.position.set(0, -0.2, 0);
  pelvis.add(skirt);

  // PS1リアル頭身お局ヘッド（首180度回転）
  const { head, skinMat } = buildPs1HeadCore('otsubone', 0xd6c0b6);
  head.position.set(0, 0.65, 0);
  torso.add(head);

  // カクカクPS1ボブヘア＋後頭部お団子（頭蓋骨突き抜けなし＋目元クリア）
  const bobHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.206, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.52),
    hairMat,
  );
  bobHair.scale.set(0.95, 1.24, 1.03);
  bobHair.position.set(0, 0.275, -0.018);
  head.add(bobHair);

  const hairBun = new THREE.Mesh(new THREE.DodecahedronGeometry(0.095, 0), hairMat);
  hairBun.position.set(0, 0.31, -0.22);
  head.add(hairBun);

  // 細い銀縁ローポリメガネ（奥で白目＆黒目がギラリ）
  const rimGeo = new THREE.TorusGeometry(0.045, 0.0042, 4, 6);
  for (const gx of [-0.058, 0.058]) {
    const rim = new THREE.Mesh(rimGeo, silverMat);
    rim.position.set(gx, 0.275, 0.175);
    head.add(rim);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.008, 0.008), silverMat);
  bridge.position.set(0, 0.278, 0.177);
  head.add(bridge);

  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.59, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.32, 6), cardiganMat);
    upper.position.y = -0.16;
    pivot.add(upper);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.3, 6), cardiganMat);
    lower.position.y = -0.44;
    pivot.add(lower);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.1, 0.06), skinMat);
    hand.position.y = -0.62;
    pivot.add(hand);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.26);
  const rightArm = makeArm(0.26);

  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, -0.44, 0);
    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.04, 0.36, 6), skinMat);
    calf.position.y = -0.18;
    pivot.add(calf);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.08, 0.22), shoeMat);
    shoe.position.set(0, -0.39, 0.04);
    pivot.add(shoe);
    pelvis.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.095);
  const rightLeg = makeLeg(0.095);

  let speechSprite = createSpeechSprite('👁️ あら…見てるわよ', '#c084fc');
  speechSprite.position.set(0, 2.02, 0.1);
  speechSprite.visible = false;
  root.add(speechSprite);

  const setSpeech = (text: string, borderHex = '#c084fc') => {
    root.remove(speechSprite);
    (speechSprite.material as THREE.SpriteMaterial).map?.dispose();
    (speechSprite.material as THREE.SpriteMaterial).dispose();
    speechSprite = createSpeechSprite(text, borderHex);
    speechSprite.position.set(0, 2.02, 0.1);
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
 * 7頭身リアル等身 PS1風ローポリ同僚（着席＆吹っ飛び共通）
 * 吹っ飛び中も粗画質の虚無顔でカメラ方向をじっと見つめる！
 */
export function buildUncannyColleague3D(
  outfitColor: number,
  hairColor: number,
  seated: boolean,
): UncannyColleagueParts {
  const group = new THREE.Group();
  const outfitMat = makePs1Mat(0xffffff, getPs1FabricTexture('suit-navy', outfitColor), 0.86);
  const hairMat = makePs1Mat(0xffffff, getPs1FabricTexture('hair-dark', hairColor), 0.84);

  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.16, 0.62, 6),
    outfitMat,
  );
  torso.scale.set(1.1, 1, 0.66);
  torso.position.y = 0.34;
  group.add(torso);

  const { head } = buildPs1HeadCore('colleague', 0xcab4a8);
  head.scale.setScalar(0.92);
  head.position.set(0, 0.64, 0);
  head.rotation.y = seated ? Math.PI : 0;
  group.add(head);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.195, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairMat,
  );
  hairCap.scale.set(0.89, 1.15, 0.97);
  hairCap.position.set(0, 0.27, -0.018);
  head.add(hairCap);

  const armGeo = new THREE.CylinderGeometry(0.06, 0.048, 0.48, 5);
  const leftArm = new THREE.Mesh(armGeo, outfitMat);
  const rightArm = new THREE.Mesh(armGeo, outfitMat);
  if (seated) {
    leftArm.position.set(-0.26, 0.42, -0.2);
    leftArm.rotation.x = -1.1;
    rightArm.position.set(0.26, 0.42, -0.2);
    rightArm.rotation.x = -1.1;
  } else {
    leftArm.position.set(-0.3, 0.78, 0);
    leftArm.rotation.z = 0.55;
    rightArm.position.set(0.3, 0.78, 0);
    rightArm.rotation.z = -0.55;
    const legGeo = new THREE.CylinderGeometry(0.075, 0.056, 0.6, 5);
    const leftLeg = new THREE.Mesh(legGeo, outfitMat);
    leftLeg.position.set(-0.11, -0.22, 0);
    leftLeg.rotation.z = 0.22;
    const rightLeg = new THREE.Mesh(legGeo, outfitMat);
    rightLeg.position.set(0.11, -0.22, 0);
    rightLeg.rotation.z = -0.22;
    group.add(leftLeg, rightLeg);
  }
  group.add(leftArm, rightArm);

  return { group, head, leftArm, rightArm };
}
