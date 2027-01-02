import * as THREE from 'three';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { getOptions, triggerHaptic } from '../core/options';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { loadGameSave, writeGameSave } from '../core/storage';
import { getTimeBucket, TelemetryClient } from '../core/telemetry';

const GAME_ID = 'office-smash-beat';
const SAVE_VERSION = 1;

const NORMAL_DURATION_MS = 30_000;
const TEST_DURATION_MS = 2_500;
const INTRO_DURATION_MS = 1_750;
const TEST_INTRO_DURATION_MS = 250;

const BPM = 124;
const BEAT_MS = 60_000 / BPM; // 約 483.87ms
const NOTE_LEAD_MS = BEAT_MS * 3.2; // 約 1548ms（通路の奥から主人公の横へ迫る時間）
const FIRST_NOTE_MS = BEAT_MS * 2;

const PERFECT_WINDOW_MS = 115;
const FEVER_PERFECT_WINDOW_MS = 145;
const GOOD_WINDOW_MS = 215;
const FEVER_DURATION_MS = 6_000;
const DESTRUCTION_100_YEN = 10_000_000;

const SPAWN_Z = -32;
const JUDGE_Z = 0.5;
const SIDE_LANE_X = 2.05;
const BASE_FOV = 60;

type SubPhase = 'title' | 'intro' | 'walking' | 'gameover';

type MeshKind =
  | 'sticky'
  | 'urgent'
  | 'papers'
  | 'mtg'
  | 'pc'
  | 'printer'
  | 'chair'
  | 'table'
  | 'glassroom'
  | 'hqsign';

interface OfficeTargetSpec {
  tier: number;
  kind: MeshKind;
  icon: string;
  label: string;
  baseYen: number;
  primaryColor: number;
  accentColor: number;
}

const TARGET_TIERS: OfficeTargetSpec[][] = [
  [
    {
      tier: 0,
      kind: 'sticky',
      icon: '📝',
      label: '仕様変更の付箋',
      baseYen: 6_000,
      primaryColor: 0xfde047,
      accentColor: 0x38bdf8,
    },
    {
      tier: 0,
      kind: 'urgent',
      icon: '💬',
      label: '急ぎでお願いします',
      baseYen: 9_000,
      primaryColor: 0x38bdf8,
      accentColor: 0xf43f5e,
    },
  ],
  [
    {
      tier: 1,
      kind: 'papers',
      icon: '📚',
      label: '山積み稟議書',
      baseYen: 18_000,
      primaryColor: 0xf8fafc,
      accentColor: 0xef4444,
    },
    {
      tier: 1,
      kind: 'mtg',
      icon: '📅',
      label: '金曜18時のMTG',
      baseYen: 26_000,
      primaryColor: 0xe879f9,
      accentColor: 0xf43f5e,
    },
  ],
  [
    {
      tier: 2,
      kind: 'pc',
      icon: '💻',
      label: '社内ノートPC',
      baseYen: 45_000,
      primaryColor: 0x64748b,
      accentColor: 0x38bdf8,
    },
    {
      tier: 2,
      kind: 'printer',
      icon: '🖨️',
      label: '紙詰まり複合機',
      baseYen: 62_000,
      primaryColor: 0xcbd5e1,
      accentColor: 0xc084fc,
    },
  ],
  [
    {
      tier: 3,
      kind: 'chair',
      icon: '🪑',
      label: '社長の革張り椅子',
      baseYen: 85_000,
      primaryColor: 0x7c2d12,
      accentColor: 0xfb923c,
    },
    {
      tier: 3,
      kind: 'table',
      icon: '🪵',
      label: '大会議テーブル',
      baseYen: 110_000,
      primaryColor: 0x92400e,
      accentColor: 0xfbbf24,
    },
  ],
  [
    {
      tier: 4,
      kind: 'glassroom',
      icon: '🏢',
      label: 'ガラス張り会議室',
      baseYen: 130_000,
      primaryColor: 0x38bdf8,
      accentColor: 0xf43f5e,
    },
    {
      tier: 4,
      kind: 'hqsign',
      icon: '💸',
      label: '本社ビルの看板',
      baseYen: 175_000,
      primaryColor: 0xfacc15,
      accentColor: 0xf43f5e,
    },
  ],
];

const TIER_BADGE_NAMES = [
  'Lv.1 付箋タイム',
  'Lv.2 残業キャンセル',
  'Lv.3 備品クラッシュ',
  'Lv.4 役員フロア突入',
  'Lv.5 本社ビル崩壊!!',
];

interface SaveData {
  bestYen: number;
  totalDestroyedYen: number;
  bestMaxCombo: number;
  plays: number;
}

const DEFAULT_SAVE: SaveData = {
  bestYen: 0,
  totalDestroyedYen: 0,
  bestMaxCombo: 0,
  plays: 0,
};

interface BeatNote3D {
  id: number;
  hitTimeMs: number;
  side: -1 | 1;
  spec: OfficeTargetSpec;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  lockRing: THREE.Mesh;
  resolved: boolean;
}

interface Debris3D {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  lifeMs: number;
  maxLifeMs: number;
}

interface Shockwave3D {
  mesh: THREE.Mesh;
  lifeMs: number;
  maxLifeMs: number;
  maxScale: number;
}

interface SalarymanRig {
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
}

function formatYen(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('ja-JP')}`;
}

function getTitleForYen(yen: number): string {
  if (yen >= 40_000_000) return '全社爆破の伝説CEO';
  if (yen >= 20_000_000) return '上場廃止の申し子';
  if (yen >= 8_000_000) return 'ちゃぶ台界のベートーヴェン';
  if (yen >= 2_500_000) return '定時退社の破壊神';
  if (yen >= 500_000) return '付箋クラッシャー';
  return 'おとなしい新入社員';
}

function getTierForCombo(combo: number, feverActive: boolean): number {
  if (feverActive) return 4;
  if (combo >= 15) return 4;
  if (combo >= 10) return 3;
  if (combo >= 6) return 2;
  if (combo >= 3) return 1;
  return 0;
}

/**
 * ストレス吹き出しスプライト（タイトル画面の席に座る限界社会人の頭上に漂う）
 */
function createStressBubbleSprite(text: string, borderHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(10, 10, 300, 76, 22);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 30px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 160, 49);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  sprite.scale.set(1.05, 0.32, 1);
  return sprite;
}

/**
 * 3Dオブジェクトの上に浮かぶ高解像度ラベルスプライト（CanvasTexture）
 */
function createLabelSprite(spec: OfficeTargetSpec, fever: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = fever ? 'rgba(136, 19, 55, 0.92)' : 'rgba(15, 23, 42, 0.92)';
  ctx.strokeStyle = fever ? '#facc15' : `#${spec.accentColor.toString(16).padStart(6, '0')}`;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(14, 14, 484, 116, 24);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 38px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${spec.icon} ${spec.label}`, 256, 55);

  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillStyle = '#fef08a';
  ctx.fillText(formatYen(spec.baseYen), 256, 102);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.75, 0.78, 1);
  return sprite;
}

/**
 * スーツ＋ネクタイ姿の3D社会人主人公キャラクター（関節可動）
 */
function buildSalaryman3D(): SalarymanRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.85;
  root.add(pelvis);

  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.15,
  });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xfcd5b5, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65 });
  const tieMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0x9f1239,
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.3 });

  // 胴体（スーツジャケット＋白ワイシャツ＋赤ネクタイ）
  const torso = new THREE.Group();
  pelvis.add(torso);

  const jacket = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.82, 0.36), suitMat);
  jacket.position.y = 0.41;
  torso.add(jacket);

  const shirtV = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.46, 0.05), shirtMat);
  shirtV.position.set(0, 0.56, 0.18);
  torso.add(shirtV);

  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.06), tieMat);
  tie.position.set(0, 0.5, 0.21);
  torso.add(tie);

  // 頭部（顔＋髪＋メガネ）
  const head = new THREE.Group();
  head.position.set(0, 0.86, 0);
  torso.add(head);

  const face = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.44), skinMat);
  face.position.y = 0.23;
  head.add(face);

  const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.48), hairMat);
  hairTop.position.set(0, 0.46, -0.02);
  head.add(hairTop);

  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.34, 0.16), hairMat);
  hairBack.position.set(0, 0.28, -0.2);
  head.add(hairBack);

  // メガネ（社会人感の象徴）
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.4,
    metalness: 0.7,
    roughness: 0.2,
  });
  for (const gx of [-0.11, 0.11]) {
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.04), glassMat);
    lens.position.set(gx, 0.25, 0.23);
    head.add(lens);
  }

  // 左腕・右腕（肩ピボット）
  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.74, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.64, 0.22), suitMat);
    sleeve.position.y = -0.3;
    pivot.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.2), shirtMat);
    cuff.position.y = -0.62;
    pivot.add(cuff);
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), skinMat);
    fist.position.y = -0.72;
    pivot.add(fist);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.46);
  const rightArm = makeArm(0.46);

  // 左脚・右脚（腰ピボット）
  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.26), suitMat);
    leg.position.y = -0.36;
    pivot.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.38), shoeMat);
    shoe.position.set(0, -0.78, 0.06);
    pivot.add(shoe);
    pelvis.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.18);
  const rightLeg = makeLeg(0.18);

  // FEVER時のネオンオーラリング
  const feverAura = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.07, 10, 32),
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.9,
    }),
  );
  feverAura.rotation.x = Math.PI / 2;
  feverAura.position.y = 0.08;
  feverAura.visible = false;
  root.add(feverAura);

  // 横殴りスマッシュ時の発光スイング軌道アーク
  const smashArc = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.12, 8, 24, Math.PI * 0.85),
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
    }),
  );
  smashArc.rotation.x = Math.PI / 2;
  smashArc.position.set(0, 1.25, 0);
  root.add(smashArc);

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
  };
}

/**
 * タイトル画面・イントロ用の主人公デスク＆椅子セット
 */
function buildIntroDeskSet(): {
  deskGroup: THREE.Group;
  chairGroup: THREE.Group;
  bubbles: THREE.Sprite[];
} {
  const deskGroup = new THREE.Group();

  const deskMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.25 });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.25 });

  // デスク天板＆脚
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 1.1), deskMat);
  top.position.set(0, 0.92, -0.78);
  deskGroup.add(top);

  for (const [lx, lz] of [
    [-0.95, -1.25],
    [0.95, -1.25],
    [-0.95, -0.32],
    [0.95, -0.32],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), legMat);
    leg.position.set(lx, 0.46, lz);
    deskGroup.add(leg);
  }

  // デスク上のPCモニター（光る画面）＋キーボード＋山積み書類
  const monitor = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.62, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.5, roughness: 0.3 }),
  );
  monitor.position.set(0, 1.4, -1.05);
  deskGroup.add(monitor);

  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.88, 0.5),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
    }),
  );
  screen.position.set(0, 1.4, -1.0);
  deskGroup.add(screen);

  const kb = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 0.05, 0.26),
    new THREE.MeshStandardMaterial({ color: 0x1e293b }),
  );
  kb.position.set(0, 1.0, -0.55);
  deskGroup.add(kb);

  const paperStack = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.35, 0.34),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc }),
  );
  paperStack.position.set(0.72, 1.14, -0.78);
  paperStack.rotation.y = 0.22;
  deskGroup.add(paperStack);

  // 主人公が座るオフィスチェア（イントロで後ろに蹴り飛ばされる！）
  const chairGroup = new THREE.Group();
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.12, 0.68), chairMat);
  seat.position.y = 0.54;
  chairGroup.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.85, 0.12), chairMat);
  back.position.set(0, 0.96, 0.32);
  chairGroup.add(back);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.48, 10), legMat);
  pole.position.y = 0.26;
  chairGroup.add(pole);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 0.06, 5), legMat);
  base.position.y = 0.04;
  chairGroup.add(base);

  // 頭上に漂う社会人ストレス吹き出し（見切れずコンパクトに配置）
  const b1 = createStressBubbleSprite('📝 仕様変更です', '#38bdf8');
  b1.position.set(-0.75, 2.15, 0.05);
  const b2 = createStressBubbleSprite('💬 急ぎでお願い', '#f43f5e');
  b2.position.set(0.75, 2.35, -0.15);
  const b3 = createStressBubbleSprite('📅 金曜18時MTG', '#e879f9');
  b3.position.set(0.0, 2.68, -0.35);
  deskGroup.add(b1, b2, b3);

  return { deskGroup, chairGroup, bubbles: [b1, b2, b3] };
}

/**
 * 5段階の立体3Dオフィス備品＆社会人ストレスオブジェクト造形
 */
function buildOfficeMesh3D(spec: OfficeTargetSpec, fever: boolean): {
  root: THREE.Group;
  body: THREE.Group;
  lockRing: THREE.Mesh;
} {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const accentEmissive = fever ? 0xfacc15 : spec.accentColor;

  switch (spec.kind) {
    case 'sticky': {
      const colors = [0xfde047, 0xf472b6, 0x38bdf8, 0x4ade80, 0xfb923c];
      for (let i = 0; i < 5; i++) {
        const note = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 0.76, 0.08),
          new THREE.MeshStandardMaterial({
            color: colors[i],
            emissive: colors[i],
            emissiveIntensity: 0.28,
            roughness: 0.4,
          }),
        );
        const angle = (i - 2) * 0.36;
        note.position.set((i - 2) * 0.28, 0.9 + Math.abs(i - 2) * 0.12, (i - 2) * 0.1);
        note.rotation.set(0.15 * i, angle, -angle * 0.5);
        body.add(note);
      }
      break;
    }

    case 'urgent': {
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(1.75, 0.98, 0.22),
        new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: 0x0284c7,
          emissiveIntensity: 0.55,
          metalness: 0.4,
          roughness: 0.25,
        }),
      );
      panel.position.y = 1.0;
      body.add(panel);

      const bar1 = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.12, 0.06),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
      );
      bar1.position.set(-0.12, 1.14, 0.14);
      body.add(bar1);

      const badge = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 14, 14),
        new THREE.MeshStandardMaterial({
          color: 0xf43f5e,
          emissive: 0xe11d48,
          emissiveIntensity: 0.9,
        }),
      );
      badge.position.set(0.84, 1.44, 0.18);
      body.add(badge);
      break;
    }

    case 'papers': {
      for (let i = 0; i < 6; i++) {
        const stack = new THREE.Mesh(
          new THREE.BoxGeometry(1.25, 0.22, 0.95),
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? 0xf8fafc : 0xe2e8f0,
            roughness: 0.55,
          }),
        );
        stack.position.set(Math.sin(i * 0.8) * 0.12, 0.2 + i * 0.24, Math.cos(i) * 0.06);
        stack.rotation.y = (i - 2.5) * 0.16;
        body.add(stack);
      }
      const seal = new THREE.Mesh(
        new THREE.BoxGeometry(1.32, 0.16, 0.2),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.55 }),
      );
      seal.position.set(0, 1.0, 0.44);
      body.add(seal);
      break;
    }

    case 'mtg': {
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 1.38, 0.55),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }),
      );
      base.position.y = 0.92;
      body.add(base);

      const header = new THREE.Mesh(
        new THREE.BoxGeometry(1.58, 0.38, 0.58),
        new THREE.MeshStandardMaterial({ color: 0xe11d48, emissive: 0xbe123c, emissiveIntensity: 0.6 }),
      );
      header.position.y = 1.5;
      body.add(header);

      const clockRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.36, 0.06, 10, 22),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.65 }),
      );
      clockRing.position.set(0, 0.82, 0.3);
      body.add(clockRing);
      break;
    }

    case 'pc': {
      const desk = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.1, 0.95),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4 }),
      );
      desk.position.y = 0.72;
      body.add(desk);

      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 1.0, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.3 }),
      );
      bezel.position.set(0, 1.38, -0.1);
      body.add(bezel);

      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(1.42, 0.82),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 0.95,
        }),
      );
      screen.position.set(0, 1.38, -0.03);
      body.add(screen);

      const kb = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.07, 0.38),
        new THREE.MeshStandardMaterial({ color: 0x334155 }),
      );
      kb.position.set(0, 0.8, 0.25);
      body.add(kb);
      break;
    }

    case 'printer': {
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 1.45, 1.15),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.25, roughness: 0.4 }),
      );
      chassis.position.y = 0.82;
      body.add(chassis);

      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(1.58, 0.18, 1.18),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.3 }),
      );
      lid.position.y = 1.62;
      body.add(lid);

      const errorLed = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xff2a55, emissive: 0xff1144, emissiveIntensity: 1.4 }),
      );
      errorLed.position.set(0.56, 1.42, 0.62);
      body.add(errorLed);

      const jammedPaper = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.04, 0.72),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfef08a, emissiveIntensity: 0.2 }),
      );
      jammedPaper.position.set(-0.12, 1.2, 0.78);
      jammedPaper.rotation.set(0.35, 0.2, -0.18);
      body.add(jammedPaper);
      break;
    }

    case 'chair': {
      const leatherMat = new THREE.MeshStandardMaterial({
        color: 0x6b210e,
        emissive: 0x3b0f05,
        emissiveIntensity: 0.28,
        roughness: 0.32,
        metalness: 0.25,
      });
      const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.9, roughness: 0.16 });

      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.24, 1.15), leatherMat);
      seat.position.y = 0.78;
      body.add(seat);

      const backrest = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.45, 0.24), leatherMat);
      backrest.position.set(0, 1.56, -0.45);
      backrest.rotation.x = -0.12;
      body.add(backrest);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.68, 12), chromeMat);
      pole.position.y = 0.38;
      body.add(pole);

      const star = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.09, 5), chromeMat);
      star.position.y = 0.06;
      body.add(star);
      break;
    }

    case 'table': {
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, emissive: 0x451a03, emissiveIntensity: 0.25 });
      const legMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.2 });

      const top = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 1.25), woodMat);
      top.position.y = 1.05;
      body.add(top);

      for (const [lx, lz] of [
        [-0.88, -0.46],
        [0.88, -0.46],
        [-0.88, 0.46],
        [0.88, 0.46],
      ]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), legMat);
        leg.position.set(lx, 0.5, lz);
        body.add(leg);
      }
      break;
    }

    case 'glassroom': {
      const glassCube = new THREE.Mesh(
        new THREE.BoxGeometry(2.05, 1.85, 1.75),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: accentEmissive,
          emissiveIntensity: 0.32,
          metalness: 0.8,
          roughness: 0.1,
          transparent: true,
          opacity: 0.44,
        }),
      );
      glassCube.position.y = 1.02;
      body.add(glassCube);

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(2.09, 1.89, 1.79)),
        new THREE.LineBasicMaterial({ color: fever ? 0xfacc15 : 0xf43f5e }),
      );
      edges.position.y = 1.02;
      body.add(edges);

      const miniTable = new THREE.Mesh(
        new THREE.BoxGeometry(1.05, 0.48, 0.68),
        new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.5, roughness: 0.3 }),
      );
      miniTable.position.y = 0.48;
      body.add(miniTable);
      break;
    }

    case 'hqsign': {
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.2 });
      for (const sx of [-0.82, 0.82]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.9, 0.18), pillarMat);
        p.position.set(sx, 0.95, 0);
        body.add(p);
      }

      const board = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 1.05, 0.32),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xd97706,
          emissiveIntensity: 0.9,
          metalness: 0.82,
          roughness: 0.18,
        }),
      );
      board.position.y = 1.5;
      body.add(board);

      const crown = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.38, 0),
        new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xe11d48, emissiveIntensity: 1.0 }),
      );
      crown.position.y = 2.35;
      body.add(crown);
      break;
    }
  }

  // 主人公と横切る瞬間に収束・発光する3Dロックオンリング
  const lockRing = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.24, 28),
    new THREE.MeshBasicMaterial({
      color: accentEmissive,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    }),
  );
  lockRing.rotation.x = -Math.PI / 2;
  lockRing.position.y = 0.05;
  root.add(lockRing);

  const label = createLabelSprite(spec, fever);
  label.position.set(0, spec.tier >= 4 ? 2.95 : 2.35, 0);
  root.add(label);

  return { root, body, lockRing };
}

/**
 * #08 OFFICE SMASH BEAT 3D — 物語イントロ＋オフィス中央歩行＆横切り粉砕3Dリズムゲーム
 */
export function mountOfficeSmashBeat3D(root: HTMLElement): void {
  const testMode = isTestMode();
  const roundDurationMs = testMode ? TEST_DURATION_MS : NORMAL_DURATION_MS;
  const introDurationMs = testMode ? TEST_INTRO_DURATION_MS : INTRO_DURATION_MS;
  const telemetry = new TelemetryClient(GAME_ID);
  const sound = new SoundEngine();

  let saveData: SaveData = loadGameSave<SaveData>(
    GAME_ID,
    SAVE_VERSION,
    DEFAULT_SAVE,
  ).data;

  root.innerHTML = `
    <div class="osb3d-stage" id="osb3d-stage">
      <div class="osb3d-canvas-host" id="osb3d-canvas-host"></div>

      <div class="osb3d-hud osb3d-hidden" id="osb3d-hud">
        <div class="osb3d-hud-top">
          <div class="osb3d-yen-block">
            <span class="osb3d-label">本日のオフィス破壊総額</span>
            <strong class="osb3d-yen" id="osb3d-yen">¥0</strong>
          </div>
          <div class="osb3d-right-block">
            <div class="osb3d-timer-row">
              <strong class="osb3d-timer" id="osb3d-timer">${(roundDurationMs / 1000).toFixed(1)}s</strong>
              <button type="button" class="osb3d-mute-btn" id="osb3d-mute-btn" aria-label="ミュート切替">${sound.isMuted() ? '🔇' : '🔊'}</button>
            </div>
            <span class="osb3d-rate" id="osb3d-rate">壊滅率 0%</span>
          </div>
        </div>
        <div class="osb3d-time-bar"><div class="osb3d-time-fill" id="osb3d-time-fill"></div></div>
        <div class="osb3d-fever-row">
          <span class="osb3d-fever-label" id="osb3d-fever-label">⚡ キチゲ解放ゲージ 0%</span>
          <span class="osb3d-tier-badge" id="osb3d-tier-badge">${TIER_BADGE_NAMES[0]}</span>
        </div>
        <div class="osb3d-fever-bar"><div class="osb3d-fever-fill" id="osb3d-fever-fill"></div></div>
      </div>

      <div class="osb3d-intro-cutin osb3d-hidden" id="osb3d-intro-cutin">
        💢 もう限界だァァァ！！定時で帰る！！
      </div>

      <div class="osb3d-fever-banner osb3d-hidden" id="osb3d-fever-banner">
        🔥 理性ゼロ・暴走ちゃぶ台フィーバー!! (×2.5) 🔥
      </div>

      <div class="osb3d-center-fx osb3d-hidden" id="osb3d-center-fx">
        <div class="osb3d-combo-box" id="osb3d-combo-box">
          <div class="osb3d-combo-num" id="osb3d-combo-num">0</div>
          <div class="osb3d-combo-sub">COMBO</div>
        </div>
        <div class="osb3d-judge" id="osb3d-judge"></div>
        <div class="osb3d-float-yen" id="osb3d-float-yen"></div>
      </div>

      <div class="osb3d-bottom-hint osb3d-hidden" id="osb3d-bottom-hint">
        👆 対象を横切る瞬間にタップ / SPACE でぶっ壊せ！
      </div>

      <div class="osb3d-overlay osb3d-overlay-bottom" id="osb3d-title">
        <div class="osb3d-card osb3d-title-card-compact">
          <div class="osb3d-kicker">THREE.JS 3D / BPM 124 / 30秒ストレス発散</div>
          <h2>OFFICE SMASH BEAT 3D</h2>
          <p class="osb3d-desc">
            限界社会人が席を蹴って立ち上がり、オフィス中央を闊歩！<br/>
            左右に横切るオフィス備品をビートに合わせて片手タップで粉砕しろ！
          </p>
          <div class="osb3d-best" id="osb3d-title-best"></div>
          <button type="button" class="osb3d-cta-btn" id="osb3d-start-btn">▶ タップ / SPACE で限界突破（破壊開始）</button>
        </div>
      </div>

      <div class="osb3d-overlay osb3d-hidden" id="osb3d-gameover">
        <div class="osb3d-card osb3d-result-card" id="osb3d-result-card">
          <h2 id="osb3d-over-heading">🎉 定時退社完了!!</h2>
          <div class="osb3d-over-caption">本日のオフィス破壊総額</div>
          <div class="osb3d-over-yen" id="osb3d-over-yen">¥0</div>
          <div class="osb3d-title-badge" id="osb3d-over-title-badge">称号：おとなしい新入社員</div>
          <div class="osb3d-over-stats" id="osb3d-over-stats"></div>
          <button type="button" class="osb3d-retry-btn" id="osb3d-retry-btn">🔁 タップ / SPACE でもう一回ぶっ壊す！</button>
        </div>
      </div>
    </div>
  `;

  const stageEl = root.querySelector<HTMLElement>('#osb3d-stage')!;
  const hostEl = root.querySelector<HTMLElement>('#osb3d-canvas-host')!;
  const hudEl = root.querySelector<HTMLElement>('#osb3d-hud')!;
  const yenEl = root.querySelector<HTMLElement>('#osb3d-yen')!;
  const timerEl = root.querySelector<HTMLElement>('#osb3d-timer')!;
  const muteBtn = root.querySelector<HTMLButtonElement>('#osb3d-mute-btn')!;
  const rateEl = root.querySelector<HTMLElement>('#osb3d-rate')!;
  const timeFillEl = root.querySelector<HTMLElement>('#osb3d-time-fill')!;
  const feverLabelEl = root.querySelector<HTMLElement>('#osb3d-fever-label')!;
  const tierBadgeEl = root.querySelector<HTMLElement>('#osb3d-tier-badge')!;
  const feverFillEl = root.querySelector<HTMLElement>('#osb3d-fever-fill')!;
  const introCutinEl = root.querySelector<HTMLElement>('#osb3d-intro-cutin')!;
  const feverBannerEl = root.querySelector<HTMLElement>('#osb3d-fever-banner')!;
  const centerFxEl = root.querySelector<HTMLElement>('#osb3d-center-fx')!;
  const comboBoxEl = root.querySelector<HTMLElement>('#osb3d-combo-box')!;
  const comboNumEl = root.querySelector<HTMLElement>('#osb3d-combo-num')!;
  const judgeEl = root.querySelector<HTMLElement>('#osb3d-judge')!;
  const floatYenEl = root.querySelector<HTMLElement>('#osb3d-float-yen')!;
  const bottomHintEl = root.querySelector<HTMLElement>('#osb3d-bottom-hint')!;
  const titleOverlay = root.querySelector<HTMLElement>('#osb3d-title')!;
  const titleBestEl = root.querySelector<HTMLElement>('#osb3d-title-best')!;
  const overOverlay = root.querySelector<HTMLElement>('#osb3d-gameover')!;
  const resultCardEl = root.querySelector<HTMLElement>('#osb3d-result-card')!;
  const overHeadingEl = root.querySelector<HTMLElement>('#osb3d-over-heading')!;
  const overYenEl = root.querySelector<HTMLElement>('#osb3d-over-yen')!;
  const overTitleBadgeEl = root.querySelector<HTMLElement>('#osb3d-over-title-badge')!;
  const overStatsEl = root.querySelector<HTMLElement>('#osb3d-over-stats')!;
  const startBtn = root.querySelector<HTMLButtonElement>('#osb3d-start-btn')!;
  const retryBtn = root.querySelector<HTMLButtonElement>('#osb3d-retry-btn')!;

  // ---------------------------------------------------------------------------
  // Three.js WebGL 3D オフィス空間＆主人公の構築
  // ---------------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1024);
  scene.fog = new THREE.FogExp2(0x0b1024, 0.021);

  const camera = new THREE.PerspectiveCamera(
    BASE_FOV,
    GAME_WIDTH / GAME_HEIGHT,
    0.1,
    120,
  );
  // タイトル画面カメラ：斜め前からデスクに座ってうなだれる主人公の顔・ネクタイ・PCが画面上半分に映るアングル
  const titleCamPos = new THREE.Vector3(2.35, 2.25, -2.55);
  const titleCamLook = new THREE.Vector3(0.0, 0.95, 0.45);
  const chaseCamPos = new THREE.Vector3(0, 3.35, 6.2);
  const chaseCamLook = new THREE.Vector3(0, 1.15, -9.0);
  const finishCamPos = new THREE.Vector3(1.5, 2.1, 4.4);
  const finishCamLook = new THREE.Vector3(0, 1.35, 0.2);

  camera.position.copy(titleCamPos);
  camera.lookAt(titleCamLook);

  const renderer = new THREE.WebGLRenderer({
    antialias: !testMode,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(testMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  hostEl.appendChild(renderer.domElement);

  const resize = () => {
    const h = window.innerHeight;
    const w = Math.min(window.innerWidth, Math.round((h * GAME_WIDTH) / GAME_HEIGHT));
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  // 軽量かつ高発色なライティング
  scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x1e1b4b, 1.2));
  const keyLight = new THREE.DirectionalLight(0x93c5fd, 1.85);
  keyLight.position.set(5, 11, 7);
  scene.add(keyLight);

  const feverLightLeft = new THREE.PointLight(0xf43f5e, 2.4, 34);
  feverLightLeft.position.set(-4.5, 4.2, -2);
  scene.add(feverLightLeft);

  const feverLightRight = new THREE.PointLight(0xfacc15, 2.4, 34);
  feverLightRight.position.set(4.5, 4.2, -2);
  scene.add(feverLightRight);

  // オフィス床＋中央通路カーペット＋グリッド
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 90),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.35, roughness: 0.5 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -22);
  scene.add(floor);

  const aisleCarpet = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 86),
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x0f172a,
      roughness: 0.6,
    }),
  );
  aisleCarpet.rotation.x = -Math.PI / 2;
  aisleCarpet.position.set(0, 0.015, -22);
  scene.add(aisleCarpet);

  const gridHelper = new THREE.GridHelper(26, 30, 0x38bdf8, 0x1e293b);
  gridHelper.position.set(0, 0.02, -22);
  gridHelper.scale.z = 2.6;
  scene.add(gridHelper);

  // 中央通路の両脇ガイドライン
  const railMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 });
  for (const rx of [-1.15, 1.15]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 82), railMat);
    rail.position.set(rx, 0.03, -22);
    scene.add(rail);
  }

  // オフィス柱＋外側の背景デスク島（歩行に合わせて手前へスクロール）
  const corridorUnits: THREE.Group[] = [];
  const archMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.42,
    metalness: 0.55,
    roughness: 0.3,
  });
  const bgDeskMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
  const bgPartitionMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    emissive: 0x1e40af,
    emissiveIntensity: 0.25,
  });

  for (let i = 0; i < 8; i++) {
    const unit = new THREE.Group();
    const lp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.2, 0.32), archMat);
    lp.position.set(-4.8, 2.6, 0);
    const rp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.2, 0.32), archMat);
    rp.position.set(4.8, 2.6, 0);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.9, 0.24, 0.32), archMat);
    beam.position.set(0, 5.2, 0);
    unit.add(lp, rp, beam);

    // 左右外側の背景オフィスパーテーション＆机
    for (const sx of [-4.2, 4.2]) {
      const part = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.35, 0.14), bgPartitionMat);
      part.position.set(sx, 0.68, -2.5);
      const desk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.72, 0.8), bgDeskMat);
      desk.position.set(sx, 0.36, -1.9);
      unit.add(part, desk);
    }

    unit.position.z = -i * 6.5;
    scene.add(unit);
    corridorUnits.push(unit);
  }

  // 主人公の左右横（z = JUDGE_Z）に配置された3D横切りジャッジリング
  const judgeRingMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xf43f5e,
    emissiveIntensity: 0.9,
    metalness: 0.5,
    roughness: 0.2,
  });
  const leftJudgePad = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.075, 12, 36), judgeRingMat);
  leftJudgePad.rotation.x = Math.PI / 2;
  leftJudgePad.position.set(-SIDE_LANE_X, 0.07, JUDGE_Z);
  scene.add(leftJudgePad);

  const rightJudgePad = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.075, 12, 36), judgeRingMat);
  rightJudgePad.rotation.x = Math.PI / 2;
  rightJudgePad.position.set(SIDE_LANE_X, 0.07, JUDGE_Z);
  scene.add(rightJudgePad);

  const judgeLine = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 0.04, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.55 }),
  );
  judgeLine.position.set(0, 0.04, JUDGE_Z);
  scene.add(judgeLine);

  // 主人公＆タイトル用デスク席セット
  const salaryman = buildSalaryman3D();
  salaryman.root.position.set(0, 0, JUDGE_Z);
  scene.add(salaryman.root);

  const { deskGroup: introDeskGroup, chairGroup: introChairGroup, bubbles: stressBubbles } =
    buildIntroDeskSet();
  introDeskGroup.position.set(0, 0, JUDGE_Z);
  introChairGroup.position.set(0, 0, JUDGE_Z + 0.08);
  scene.add(introDeskGroup);
  scene.add(introChairGroup);

  // ---------------------------------------------------------------------------
  // ゲーム状態
  // ---------------------------------------------------------------------------
  let phase: GamePhase = 'title';
  let subPhase: SubPhase = 'title';
  let score = 0;
  let elapsedMs = 0; // walkingフェーズの経過時間（0..30000ms）
  let introStartedAtMs = 0;
  let playStartedAtMs = 0;
  let retryCount = 0;
  let cleared = false;
  let gameOverAtMs = 0;

  let combo = 0;
  let maxCombo = 0;
  let perfects = 0;
  let goods = 0;
  let misses = 0;

  let feverGauge = 0;
  let feverActive = false;
  let feverRemainingMs = 0;
  let feverCount = 0;

  let nextBeatIndex = 0;
  let nextNoteIndex = 0;
  let nextNoteId = 1;
  let notes: BeatNote3D[] = [];
  let debrisList: Debris3D[] = [];
  let shockwaves: Shockwave3D[] = [];
  let finishTimeouts: number[] = [];

  // 演出・キャラクターモーション状態
  let camShakeMs = 0;
  let camShakeIntensity = 0;
  let fovPunch = 0;
  let judgePulseScale = 1;
  let smashSwingSide: -1 | 0 | 1 = 0;
  let smashSwingMs = 0;
  let chairKicked = false;
  const chairVel = new THREE.Vector3();
  const chairSpin = new THREE.Vector3();
  const currentCamLook = titleCamLook.clone();

  // game-feedback スキル準拠: 連打時アニメーション上書きハンドル
  let yenAnim: Animation | null = null;
  let judgeAnim: Animation | null = null;
  let comboAnim: Animation | null = null;
  let floatAnim: Animation | null = null;

  const refreshTitleBest = () => {
    if (saveData.bestYen > 0) {
      titleBestEl.innerHTML = `自己ベスト: <strong>${formatYen(saveData.bestYen)}</strong> / 累計破壊額: ${formatYen(saveData.totalDestroyedYen)}`;
    } else {
      titleBestEl.textContent = '30秒でどれだけ3Dオフィスを壊滅できるか挑戦！';
    }
  };
  refreshTitleBest();

  const applySeatedPose = (now: number) => {
    salaryman.root.position.set(0, -0.18, JUDGE_Z);
    salaryman.root.rotation.set(0, Math.PI, 0); // デスク（-Z側）の方を向いて座る
    salaryman.pelvis.position.y = 0.72;
    salaryman.torso.rotation.set(0.24 + Math.sin(now * 0.0025) * 0.05, 0, 0);
    salaryman.head.rotation.set(0.22 + Math.sin(now * 0.0025) * 0.06, 0, 0);
    salaryman.leftLeg.rotation.set(-1.38, 0, 0);
    salaryman.rightLeg.rotation.set(-1.38, 0, 0);
    // キーボードをうなだれながらカタカタ打つ
    const typePhase = Math.sin(now * 0.016) * 0.14;
    salaryman.leftArm.rotation.set(-1.15 + typePhase, 0, 0.12);
    salaryman.rightArm.rotation.set(-1.15 - typePhase, 0, -0.12);
    salaryman.tie.rotation.set(0.2, 0, 0);
    salaryman.feverAura.visible = false;
    (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0;

    introDeskGroup.visible = true;
    introDeskGroup.position.set(0, 0, JUDGE_Z);
    for (const b of stressBubbles) b.visible = true;
    introChairGroup.visible = true;
    introChairGroup.position.set(0, 0, JUDGE_Z + 0.08);
    introChairGroup.rotation.set(0, 0, 0);
    leftJudgePad.visible = false;
    rightJudgePad.visible = false;
    judgeLine.visible = false;
  };

  applySeatedPose(performance.now());

  const clearFinishTimers = () => {
    for (const id of finishTimeouts) window.clearTimeout(id);
    finishTimeouts = [];
  };

  const clearNotesAndFx = () => {
    for (const n of notes) scene.remove(n.group);
    notes = [];
    for (const d of debrisList) scene.remove(d.mesh);
    debrisList = [];
    for (const s of shockwaves) scene.remove(s.mesh);
    shockwaves = [];
  };

  const spawnShockwave3D = (
    x: number,
    y: number,
    z: number,
    color: number,
    maxScale: number,
    durationMs = 420,
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.08, 10, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }),
    );
    mesh.position.set(x, y, z);
    mesh.rotation.x = Math.PI / 2;
    scene.add(mesh);
    shockwaves.push({ mesh, lifeMs: 0, maxLifeMs: durationMs, maxScale });
  };

  const spawnShatterDebris3D = (
    x: number,
    y: number,
    z: number,
    primaryColor: number,
    accentColor: number,
    count: number,
    explosive = false,
    pushDirX = 0,
  ) => {
    const actualCount = getOptions().reducedMotion
      ? Math.max(4, Math.round(count * 0.3))
      : count;

    for (let i = 0; i < actualCount; i++) {
      const shapeType = i % 3;
      const geo =
        shapeType === 0
          ? new THREE.BoxGeometry(
              0.2 + Math.random() * 0.32,
              0.16 + Math.random() * 0.26,
              0.14 + Math.random() * 0.24,
            )
          : shapeType === 1
            ? new THREE.TetrahedronGeometry(0.2 + Math.random() * 0.22)
            : new THREE.BoxGeometry(0.42, 0.05, 0.32);

      const color = i % 3 === 0 ? primaryColor : i % 3 === 1 ? accentColor : 0xfef08a;
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: explosive ? 0.65 : 0.35,
        metalness: 0.45,
        roughness: 0.25,
        transparent: true,
        opacity: 1,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        x + (Math.random() - 0.5) * 1.1,
        y + 0.55 + Math.random() * 1.1,
        z + (Math.random() - 0.5) * 0.7,
      );
      scene.add(mesh);

      const spread = explosive ? 11 : 8;
      debrisList.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * spread + pushDirX * (explosive ? 6.5 : 4.2),
          3.8 + Math.random() * (explosive ? 7.8 : 5.4),
          (Math.random() * 0.8 + 0.2) * (explosive ? 10 : 6.5),
        ),
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        ),
        lifeMs: 0,
        maxLifeMs: explosive ? 920 : 700,
      });
    }
  };

  // game-feedback 原則1: 単発成功150ms弾み（連打時は前を上書き）
  const playHitFeedback150ms = (
    labelText: string,
    colorHex: string,
    gainedYen: number,
    isPerfect: boolean,
  ) => {
    judgeEl.textContent = labelText;
    judgeEl.style.color = colorHex;
    judgeEl.style.opacity = '1';

    floatYenEl.textContent = `+${formatYen(gainedYen)}`;
    floatYenEl.style.color = colorHex;
    floatYenEl.style.opacity = '1';

    if (getOptions().reducedMotion) return;

    yenAnim?.cancel();
    yenAnim = yenEl.animate(
      [{ transform: 'scale(1.24)' }, { transform: 'scale(1)' }],
      { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );

    judgeAnim?.cancel();
    judgeAnim = judgeEl.animate(
      [
        { transform: `scale(${isPerfect ? 1.28 : 1.14})`, opacity: 1 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );

    floatAnim?.cancel();
    floatAnim = floatYenEl.animate(
      [
        { transform: 'translateY(8px) scale(1.15)', opacity: 1 },
        { transform: 'translateY(-26px) scale(1)', opacity: 0 },
      ],
      { duration: 520, easing: 'ease-out', fill: 'forwards' },
    );
  };

  // game-feedback 原則2: 連続成功節目（5/10/15...）600ms光・粒子爆発
  const playComboMilestone600ms = (comboCount: number) => {
    judgeEl.textContent = `★ ${comboCount} COMBO!! ★`;
    judgeEl.style.color = '#fef08a';

    if (getOptions().reducedMotion) return;

    comboAnim?.cancel();
    comboAnim = comboBoxEl.animate(
      [
        { transform: 'scale(1.42)', filter: 'drop-shadow(0 0 18px #facc15)' },
        { transform: 'scale(1)', filter: 'drop-shadow(0 0 0px transparent)' },
      ],
      { duration: 600, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );

    spawnShockwave3D(0, 0.5, JUDGE_Z, 0xfef08a, 4.5, 600);
    spawnShatterDebris3D(0, 1.3, JUDGE_Z, 0xfacc15, 0xf43f5e, 14, true);
  };

  // game-feedback 原則3: 30秒完走時1.3秒特大達成演出（爆発を背に定時退社ポーズ）
  const playFinishCelebration1300ms = () => {
    clearFinishTimers();
    if (getOptions().reducedMotion) return;

    resultCardEl.animate(
      [
        { transform: 'scale(0.92)', boxShadow: '0 0 42px rgba(250, 204, 21, 0.9)' },
        { transform: 'scale(1)', boxShadow: '0 20px 54px rgba(0, 0, 0, 0.55)' },
      ],
      { duration: 1300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );

    const bursts: Array<{ delay: number; x: number; y: number; z: number; c1: number; c2: number }> = [
      { delay: 0, x: -2.4, y: 1.9, z: -4.5, c1: 0xfacc15, c2: 0xf43f5e },
      { delay: 260, x: 2.4, y: 2.1, z: -5.2, c1: 0x38bdf8, c2: 0xfef08a },
      { delay: 560, x: 0, y: 2.6, z: -6.0, c1: 0xe879f9, c2: 0xfacc15 },
      { delay: 880, x: -2.0, y: 1.8, z: -3.8, c1: 0xf43f5e, c2: 0x38bdf8 },
      { delay: 1180, x: 0, y: 1.5, z: -4.0, c1: 0xfef08a, c2: 0xf43f5e },
    ];

    for (const b of bursts) {
      const id = window.setTimeout(() => {
        if (phase !== 'gameover') return;
        spawnShockwave3D(b.x, b.y * 0.4, b.z, b.c1, 4.8, 520);
        spawnShatterDebris3D(b.x, b.y, b.z, b.c1, b.c2, 14, true);
      }, b.delay);
      finishTimeouts.push(id);
    }
  };

  const getDestructionRate = () =>
    Math.min(999, Math.round((score / DESTRUCTION_100_YEN) * 100));

  const getNearestNoteInfo = (): {
    deltaMs: number;
    noteId: number | null;
    side: -1 | 1 | null;
  } => {
    let bestDelta = 9999;
    let bestAbs = Number.POSITIVE_INFINITY;
    let bestId: number | null = null;
    let bestSide: -1 | 1 | null = null;
    for (const n of notes) {
      if (n.resolved) continue;
      const d = n.hitTimeMs - elapsedMs;
      const abs = Math.abs(d);
      if (abs < bestAbs) {
        bestAbs = abs;
        bestDelta = d;
        bestId = n.id;
        bestSide = n.side;
      }
    }
    return { deltaMs: Math.round(bestDelta), noteId: bestId, side: bestSide };
  };

  const syncHudAndState = () => {
    const remainingSec = Math.max(0, (roundDurationMs - elapsedMs) / 1000);
    const rate = getDestructionRate();
    const tier = getTierForCombo(combo, feverActive);

    yenEl.textContent = formatYen(score);
    timerEl.textContent = `${remainingSec.toFixed(1)}s`;
    rateEl.textContent = `壊滅率 ${rate}%`;

    const timeRatio = Math.max(0, Math.min(1, 1 - elapsedMs / roundDurationMs));
    timeFillEl.style.width = `${(timeRatio * 100).toFixed(1)}%`;
    timeFillEl.style.background =
      remainingSec <= 5
        ? '#f43f5e'
        : feverActive
          ? 'linear-gradient(90deg, #facc15, #f43f5e)'
          : 'linear-gradient(90deg, #38bdf8, #818cf8)';

    feverFillEl.style.width = `${feverGauge}%`;
    feverFillEl.style.background = feverActive
      ? 'linear-gradient(90deg, #facc15, #f43f5e, #e879f9)'
      : 'linear-gradient(90deg, #f97316, #facc15)';

    feverLabelEl.textContent = feverActive
      ? '🔥 理性ゼロ・暴走フィーバー!! (×2.5)'
      : `⚡ キチゲ解放ゲージ ${feverGauge}%`;
    feverLabelEl.style.color = feverActive ? '#fef08a' : '#fb923c';

    tierBadgeEl.textContent = TIER_BADGE_NAMES[tier];
    tierBadgeEl.style.color = feverActive ? '#facc15' : '#38bdf8';

    comboNumEl.textContent = String(combo);
    comboNumEl.style.color = feverActive ? '#fef08a' : '#f8fafc';

    const nearest = getNearestNoteInfo();

    publishGameState({
      gameId: GAME_ID,
      phase,
      score,
      bestScore: Math.max(saveData.bestYen, score),
      elapsedMs: Math.round(elapsedMs),
      remainingMs: Math.max(0, Math.round(roundDurationMs - elapsedMs)),
      retryCount,
      isTestMode: testMode,
      custom: {
        engine: 'threejs-3d-story',
        subPhase,
        introDone: subPhase === 'walking' || subPhase === 'gameover',
        cleared,
        destructionYen: score,
        destructionRate: rate,
        titleName: getTitleForYen(score),
        combo,
        maxCombo,
        perfects,
        goods,
        misses,
        feverGauge,
        feverActive,
        feverCount,
        bpm: BPM,
        nearestNoteDeltaMs: nearest.deltaMs,
        nearestNoteId: nearest.noteId,
        nearestNoteSide: nearest.side,
        bestYen: saveData.bestYen,
        totalDestroyedYen: saveData.totalDestroyedYen,
      },
    });
  };

  const spawnUpcomingNotes = () => {
    const horizonMs = elapsedMs + NOTE_LEAD_MS;
    const stopSpawningAfterMs = roundDurationMs - 220;

    while (true) {
      const hitTimeMs = FIRST_NOTE_MS + nextNoteIndex * BEAT_MS;
      if (hitTimeMs > horizonMs || hitTimeMs > stopSpawningAfterMs) break;

      const tier = getTierForCombo(combo, feverActive);
      const candidates = TARGET_TIERS[tier];
      const spec = candidates[nextNoteIndex % candidates.length];
      // 左右交互ベース＋4拍ごとに少し変化をつけたリズム配置
      const pattern: Array<-1 | 1> = [-1, 1, -1, 1, 1, -1, 1, -1];
      const side = pattern[nextNoteIndex % pattern.length];

      const { root: noteGroup, body, lockRing } = buildOfficeMesh3D(spec, feverActive);
      noteGroup.position.set(side * SIDE_LANE_X, 0, SPAWN_Z);
      // 通路中央（主人公側）を少し向くように配置
      body.rotation.y = side === -1 ? 0.35 : -0.35;
      scene.add(noteGroup);

      notes.push({
        id: nextNoteId++,
        hitTimeMs,
        side,
        spec,
        group: noteGroup,
        bodyGroup: body,
        lockRing,
        resolved: false,
      });
      nextNoteIndex += 1;
    }
  };

  const activateFever = () => {
    feverActive = true;
    feverRemainingMs = FEVER_DURATION_MS;
    feverCount += 1;
    feverBannerEl.classList.remove('osb3d-hidden');
    salaryman.feverAura.visible = true;
    sound.playFeverTrigger();
    triggerHaptic([30, 30, 60]);

    if (!getOptions().reducedMotion) {
      camShakeMs = 260;
      camShakeIntensity = 0.24;
      fovPunch = 7.5;
      spawnShockwave3D(0, 0.3, JUDGE_Z, 0xfacc15, 5.2, 580);
      spawnShatterDebris3D(0, 1.5, JUDGE_Z, 0xfacc15, 0xf43f5e, 20, true);
    }
  };

  const registerMiss = (reason: string) => {
    misses += 1;
    combo = 0;
    sound.playRhythmMiss();
    judgeEl.textContent = reason;
    judgeEl.style.color = '#94a3b8';
    judgeEl.style.opacity = '0.95';
  };

  const trySmash = () => {
    let nearest: BeatNote3D | null = null;
    let nearestAbsDelta = Number.POSITIVE_INFINITY;

    for (const n of notes) {
      if (n.resolved) continue;
      const absDelta = Math.abs(n.hitTimeMs - elapsedMs);
      if (absDelta < nearestAbsDelta) {
        nearestAbsDelta = absDelta;
        nearest = n;
      }
    }

    const perfectWindow = feverActive ? FEVER_PERFECT_WINDOW_MS : PERFECT_WINDOW_MS;

    if (!nearest || nearestAbsDelta > GOOD_WINDOW_MS) {
      registerMiss('空振り MISS');
      syncHudAndState();
      return;
    }

    const isPerfect = nearestAbsDelta <= perfectWindow;
    const hitPos = nearest.group.position.clone();
    const spec = nearest.spec;
    const side = nearest.side;

    nearest.resolved = true;
    scene.remove(nearest.group);
    notes = notes.filter((n) => n.id !== nearest!.id);

    combo += 1;
    if (combo > maxCombo) maxCombo = combo;
    if (isPerfect) perfects += 1;
    else goods += 1;

    const judgeMult = isPerfect ? 2 : 1;
    const comboMult = 1 + Math.min(combo, 30) * 0.08;
    const feverMult = feverActive ? 2.5 : 1;
    const gainedYen = Math.round(spec.baseYen * judgeMult * comboMult * feverMult);
    score += gainedYen;

    if (!feverActive) {
      feverGauge = Math.min(100, feverGauge + (isPerfect ? 14 : 7));
      if (feverGauge >= 100) activateFever();
    }

    sound.playOfficeSmash(spec.tier, combo, isPerfect, feverActive);
    triggerHaptic(isPerfect ? 16 : 8);

    // 主人公がその方向（左または右）へ豪快な横殴りパンチ＆スイング軌道！
    smashSwingSide = side;
    smashSwingMs = 220;
    salaryman.smashArc.rotation.z = side === -1 ? Math.PI * 0.55 : -Math.PI * 0.35;
    (salaryman.smashArc.material as THREE.MeshBasicMaterial).color.setHex(
      feverActive ? 0xfacc15 : isPerfect ? 0xf43f5e : 0x38bdf8,
    );
    (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0.9;

    // 3D破片粉砕（横殴り方向へさらに豪快に吹っ飛ぶ！）
    spawnShatterDebris3D(
      hitPos.x,
      hitPos.y,
      hitPos.z,
      spec.primaryColor,
      feverActive ? 0xfacc15 : spec.accentColor,
      feverActive ? 22 : isPerfect ? 18 : 12,
      feverActive || isPerfect,
      side,
    );
    spawnShockwave3D(
      hitPos.x,
      0.16,
      hitPos.z,
      feverActive ? 0xfacc15 : isPerfect ? 0xf43f5e : spec.accentColor,
      feverActive ? 4.2 : isPerfect ? 3.4 : 2.5,
    );

    if (!getOptions().reducedMotion) {
      camShakeMs = feverActive ? 150 : isPerfect ? 110 : 70;
      camShakeIntensity = feverActive ? 0.2 : isPerfect ? 0.13 : 0.07;
      fovPunch = feverActive ? 5.5 : isPerfect ? 3.8 : 2.0;
      judgePulseScale = 1.28;
    }

    const labelText = feverActive
      ? '🔥 FEVER SMASH!!'
      : isPerfect
        ? 'PERFECT!! ×2'
        : 'GOOD!';
    const colorHex = feverActive ? '#fef08a' : isPerfect ? '#fb7185' : '#38bdf8';
    playHitFeedback150ms(labelText, colorHex, gainedYen, isPerfect);

    if (combo >= 5 && combo % 5 === 0) {
      playComboMilestone600ms(combo);
    }

    syncHudAndState();
  };

  const finishRound = () => {
    phase = 'gameover';
    subPhase = 'gameover';
    cleared = true;
    gameOverAtMs = performance.now();
    feverBannerEl.classList.add('osb3d-hidden');
    centerFxEl.classList.add('osb3d-hidden');
    bottomHintEl.classList.add('osb3d-hidden');
    salaryman.feverAura.visible = false;
    (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0;

    for (const n of notes) scene.remove(n.group);
    notes = [];

    const rate = getDestructionRate();
    const titleName = getTitleForYen(score);
    const isNewBest = score > saveData.bestYen;

    saveData.plays += 1;
    saveData.totalDestroyedYen += score;
    if (isNewBest) saveData.bestYen = score;
    if (maxCombo > saveData.bestMaxCombo) saveData.bestMaxCombo = maxCombo;
    writeGameSave(GAME_ID, SAVE_VERSION, saveData);
    refreshTitleBest();

    overHeadingEl.textContent =
      rate >= 100 ? '💥 オフィス完全壊滅!!' : '🎉 定時退社完了!!';
    overYenEl.textContent = formatYen(score);
    overTitleBadgeEl.textContent = `称号：${titleName}`;
    overStatsEl.innerHTML = [
      `オフィス壊滅率：<strong>${rate}%</strong>${isNewBest ? ' ✨NEW BEST!' : ''}`,
      `最大コンボ：<strong>${maxCombo}</strong>　PERFECT：${perfects} / GOOD：${goods}`,
      `キチゲ解放フィーバー：<strong>${feverCount}回</strong>`,
      `累計オフィス破壊額：${formatYen(saveData.totalDestroyedYen)}`,
    ].join('<br/>');

    overOverlay.classList.remove('osb3d-hidden');
    sound.playFinishFanfare();
    playFinishCelebration1300ms();

    const customShareText = `【OFFICE SMASH BEAT 3D】限界社会人が30秒で3Dオフィスを${formatYen(score)}破壊！（壊滅率${rate}%・最大${maxCombo}コンボ）称号「${titleName}」 #OfficeSmashBeat #AIGameFactory`;

    showShareOverlay({
      gameId: GAME_ID,
      gameTitle: 'OFFICE SMASH BEAT 3D',
      score,
      cleared: true,
      extraText: `壊滅率${rate}%・${titleName}`,
      customShareText,
      onShareClick: (channel) => {
        telemetry.track('share_click', {
          channel,
          score,
          destructionRate: rate,
          titleName,
        });
      },
    });

    telemetry.track('game_over', {
      score,
      durationMs: Math.round(elapsedMs),
      timeBucket: getTimeBucket(elapsedMs, true),
      cleared: true,
      retryCount,
      destructionRate: rate,
      maxCombo,
      perfects,
      feverCount,
      titleName,
    });

    syncHudAndState();
  };

  const enterWalkingPhase = (now: number) => {
    subPhase = 'walking';
    playStartedAtMs = now;
    elapsedMs = 0;
    introCutinEl.classList.add('osb3d-hidden');
    introDeskGroup.visible = false;
    introChairGroup.visible = false;
    hudEl.classList.remove('osb3d-hidden');
    centerFxEl.classList.remove('osb3d-hidden');
    bottomHintEl.classList.remove('osb3d-hidden');
    leftJudgePad.visible = true;
    rightJudgePad.visible = true;
    judgeLine.visible = true;

    salaryman.root.position.set(0, 0, JUDGE_Z);
    salaryman.root.rotation.set(0, Math.PI, 0); // 通路の奥(-Z)を向いて歩く
    salaryman.pelvis.position.y = 0.85;
    salaryman.torso.rotation.set(0, 0, 0);
    salaryman.head.rotation.set(0, 0, 0);

    spawnUpcomingNotes();
    syncHudAndState();
  };

  const startRound = (isRetry: boolean) => {
    clearFinishTimers();
    clearNotesAndFx();
    hideShareOverlay();

    if (isRetry) {
      retryCount += 1;
      telemetry.track('retry', { retryCount });
    }

    phase = 'playing';
    subPhase = 'intro';
    introStartedAtMs = performance.now();
    score = 0;
    elapsedMs = 0;
    cleared = false;
    combo = 0;
    maxCombo = 0;
    perfects = 0;
    goods = 0;
    misses = 0;
    feverGauge = 0;
    feverActive = false;
    feverRemainingMs = 0;
    feverCount = 0;
    nextBeatIndex = 0;
    nextNoteIndex = 0;
    smashSwingSide = 0;
    smashSwingMs = 0;

    // イントロ開始：デスク席に座った状態から立ち上がり＆椅子蹴り飛ばし！
    applySeatedPose(introStartedAtMs);
    for (const b of stressBubbles) b.visible = false;
    camera.position.copy(titleCamPos);
    currentCamLook.copy(titleCamLook);
    chairKicked = true;
    chairVel.set(-1.6, 3.8, 6.2);
    chairSpin.set(6.5, 4.2, -3.5);

    titleOverlay.classList.add('osb3d-hidden');
    overOverlay.classList.add('osb3d-hidden');
    feverBannerEl.classList.add('osb3d-hidden');
    hudEl.classList.add('osb3d-hidden');
    centerFxEl.classList.add('osb3d-hidden');
    bottomHintEl.classList.add('osb3d-hidden');
    introCutinEl.classList.remove('osb3d-hidden');
    judgeEl.textContent = '';
    floatYenEl.textContent = '';

    sound.playChairKick();
    sound.playStart();
    if (!getOptions().reducedMotion) {
      camShakeMs = 200;
      camShakeIntensity = 0.16;
      spawnShockwave3D(0, 0.2, JUDGE_Z, 0xf43f5e, 3.2, 420);
    }

    telemetry.track('game_start', {
      retryCount,
      isTestMode: testMode,
      engine: 'threejs-3d-story',
    });

    syncHudAndState();
  };

  const handlePrimaryAction = () => {
    sound.unlock();
    if (phase === 'title') {
      startRound(false);
      return;
    }
    if (phase === 'gameover') {
      const cooldownMs = testMode ? 0 : 280;
      if (performance.now() - gameOverAtMs < cooldownMs) return;
      startRound(true);
      return;
    }
    // イントロ中は誤ミスにせず待機
    if (subPhase === 'intro') {
      return;
    }
    trySmash();
  };

  // 入力バインド
  muteBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const muted = sound.toggleMute();
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  startBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  startBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    handlePrimaryAction();
  });

  retryBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  retryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    handlePrimaryAction();
  });

  const onStagePointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;
    handlePrimaryAction();
  };
  stageEl.addEventListener('pointerdown', onStagePointerDown);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      if (e.repeat) return;
      if (
        document.getElementById('agf-guide-modal') ||
        document.getElementById('agf-options-modal') ||
        document.getElementById('agf-leaderboard-modal')
      ) {
        return;
      }
      e.preventDefault();
      handlePrimaryAction();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  telemetry.track('page_open', {
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    isTestMode: testMode,
    engine: 'threejs-3d-story',
  });

  const unbindAbandon = telemetry.bindAbandonTracking(() => ({
    phase,
    score,
    durationMs: Math.round(elapsedMs),
    timeBucket: getTimeBucket(elapsedMs, cleared),
    retryCount,
  }));

  // ---------------------------------------------------------------------------
  // メイン 3D アニメーションループ
  // ---------------------------------------------------------------------------
  let lastFrameMs = performance.now();
  let rafId = 0;
  const bgNormal = new THREE.Color(0x0b1024);
  const bgFever = new THREE.Color(0x2a0616);

  const tick = (now: number) => {
    rafId = window.requestAnimationFrame(tick);
    const dt = Math.min(now - lastFrameMs, 50);
    lastFrameMs = now;
    const sec = dt / 1000;

    // 1. タイトル画面：席に座ってうなだれる限界社会人＋ストレス吹き出し
    if (subPhase === 'title') {
      applySeatedPose(now);
      for (let i = 0; i < stressBubbles.length; i++) {
        stressBubbles[i].position.y = 2.1 + i * 0.26 + Math.sin(now * 0.003 + i * 1.6) * 0.07;
      }
      camera.position.lerp(titleCamPos, 0.12);
      currentCamLook.lerp(titleCamLook, 0.12);
      camera.lookAt(currentCamLook);
    }

    // 2. イントロ演出：椅子を蹴り飛ばして立ち上がり→中央通路へ踏み出し→後方カメラ移行
    if (subPhase === 'intro') {
      const introElapsed = Math.max(0, now - introStartedAtMs);
      const t = Math.min(1, introElapsed / introDurationMs);
      const easeOut = 1 - Math.pow(1 - t, 3);

      // 主人公が立ち上がって背筋を伸ばす
      salaryman.root.position.set(0, -0.18 * (1 - easeOut), JUDGE_Z);
      salaryman.pelvis.position.y = 0.72 + 0.13 * easeOut;
      salaryman.torso.rotation.x = 0.24 * (1 - easeOut);
      salaryman.head.rotation.x = 0.22 * (1 - easeOut);
      salaryman.leftLeg.rotation.x = -1.38 * (1 - easeOut);
      salaryman.rightLeg.rotation.x = -1.38 * (1 - easeOut);
      salaryman.leftArm.rotation.set(-1.15 * (1 - easeOut), 0, 0.25 * easeOut);
      salaryman.rightArm.rotation.set(-1.15 * (1 - easeOut), 0, -0.25 * easeOut);

      // 椅子が後ろへ吹っ飛ぶ
      if (chairKicked) {
        chairVel.y -= 16 * sec;
        introChairGroup.position.addScaledVector(chairVel, sec);
        introChairGroup.rotation.x += chairSpin.x * sec;
        introChairGroup.rotation.y += chairSpin.y * sec;
        introChairGroup.rotation.z += chairSpin.z * sec;
      }

      // デスクが後ろへスライドして消える
      introDeskGroup.position.z = JUDGE_Z + easeOut * 5.5;

      // カメラが斜め前から三人称後方追従アングルへ滑らかに移行
      camera.position.lerpVectors(titleCamPos, chaseCamPos, easeOut);
      currentCamLook.lerpVectors(titleCamLook, chaseCamLook, easeOut);
      camera.lookAt(currentCamLook);

      if (introElapsed >= introDurationMs) {
        enterWalkingPhase(now);
      }
    }

    // 3. 歩行＆横切りスマッシュ本番フェーズ
    if (subPhase === 'walking') {
      elapsedMs = Math.max(0, now - playStartedAtMs);
      if (elapsedMs >= roundDurationMs) {
        elapsedMs = roundDurationMs;
        finishRound();
      } else {
        if (feverActive) {
          feverRemainingMs -= dt;
          feverGauge = Math.max(
            0,
            Math.round((feverRemainingMs / FEVER_DURATION_MS) * 100),
          );
          if (feverRemainingMs <= 0) {
            feverActive = false;
            feverRemainingMs = 0;
            feverGauge = 0;
            salaryman.feverAura.visible = false;
            feverBannerEl.classList.add('osb3d-hidden');
          }
        }

        // BPM 124 ビート同期
        const currentBeat = Math.floor(elapsedMs / BEAT_MS);
        while (nextBeatIndex <= currentBeat) {
          const step = nextBeatIndex % 4;
          if (step === 0 || step === 2) sound.playBeatKick(feverActive);
          else sound.playBeatSnare(feverActive);
          sound.playBeatHiHat(step % 2 === 1);
          if (!getOptions().reducedMotion) {
            judgePulseScale = feverActive ? 1.24 : 1.14;
          }
          nextBeatIndex += 1;
        }

        // 主人公のBPM 124歩行＆横殴りスマッシュモーション
        const strideAngle = (elapsedMs / BEAT_MS) * Math.PI;
        const swingAmp = feverActive ? 0.95 : 0.65;
        salaryman.leftLeg.rotation.x = Math.sin(strideAngle) * swingAmp;
        salaryman.rightLeg.rotation.x = -Math.sin(strideAngle) * swingAmp;
        salaryman.pelvis.position.y = 0.85 + Math.abs(Math.sin(strideAngle)) * (feverActive ? 0.16 : 0.09);
        salaryman.tie.rotation.z = Math.sin(strideAngle) * 0.25;

        if (smashSwingMs > 0) {
          smashSwingMs = Math.max(0, smashSwingMs - dt);
          const p = smashSwingMs / 220;
          // 対象のある左右方向へ豪快に体をひねって横殴り！
          salaryman.torso.rotation.y = smashSwingSide * -0.95 * p;
          if (smashSwingSide === -1) {
            salaryman.leftArm.rotation.set(-1.35 * p, 0, 1.35 * p);
            salaryman.rightArm.rotation.set(0.3, 0, -0.2);
          } else {
            salaryman.rightArm.rotation.set(-1.35 * p, 0, -1.35 * p);
            salaryman.leftArm.rotation.set(0.3, 0, 0.2);
          }
          (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = p * 0.88;
        } else {
          salaryman.torso.rotation.y *= 0.82;
          salaryman.leftArm.rotation.set(-Math.sin(strideAngle) * swingAmp * 0.8, 0, 0.16);
          salaryman.rightArm.rotation.set(Math.sin(strideAngle) * swingAmp * 0.8, 0, -0.16);
          (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0;
        }

        if (feverActive) {
          salaryman.feverAura.rotation.z += sec * 5;
        }

        spawnUpcomingNotes();

        // 壊滅対象を通路の左右脇に沿って主人公の横（JUDGE_Z）へスクロール
        for (let i = notes.length - 1; i >= 0; i--) {
          const n = notes[i];
          if (n.resolved) {
            scene.remove(n.group);
            notes.splice(i, 1);
            continue;
          }
          const deltaMs = n.hitTimeMs - elapsedMs;
          const progress = 1 - deltaMs / NOTE_LEAD_MS;
          const z = SPAWN_Z + progress * (JUDGE_Z - SPAWN_Z);
          n.group.position.z = z;
          n.bodyGroup.rotation.y = (n.side === -1 ? 0.35 : -0.35) + Math.sin(now * 0.004 + n.id) * 0.15;

          // 横切る瞬間に合わせてロックオンリングが収束＆発光
          const proximity = Math.max(0, 1 - Math.abs(deltaMs) / 500);
          n.lockRing.scale.setScalar(1.45 - proximity * 0.45);
          (n.lockRing.material as THREE.MeshBasicMaterial).color.setHex(
            Math.abs(deltaMs) <= PERFECT_WINDOW_MS
              ? 0xfef08a
              : feverActive
                ? 0xfacc15
                : n.spec.accentColor,
          );

          if (deltaMs < -GOOD_WINDOW_MS) {
            n.resolved = true;
            scene.remove(n.group);
            notes.splice(i, 1);
            registerMiss('スルー MISS');
          }
        }

        // オフィス柱＆背景デスク島を手前へスクロール
        const scrollSpeed = feverActive ? 22 : 15;
        for (const unit of corridorUnits) {
          unit.position.z += scrollSpeed * sec;
          if (unit.position.z > 6) unit.position.z -= 8 * 6.5;
        }
        gridHelper.position.z = -22 + ((elapsedMs * 0.015) % 2.4);

        syncHudAndState();
      }
    }

    // 4. 30秒完走：爆発を背に定時退社ガッツポーズ！
    if (subPhase === 'gameover') {
      salaryman.root.position.set(0, 0, JUDGE_Z);
      salaryman.root.rotation.y += (0.28 - salaryman.root.rotation.y) * 0.12; // カメラ側へ振り返ってキメる
      salaryman.pelvis.position.y = 0.85 + Math.abs(Math.sin(now * 0.005)) * 0.06;
      salaryman.torso.rotation.set(0, 0, 0);
      salaryman.leftLeg.rotation.set(0, 0, 0.08);
      salaryman.rightLeg.rotation.set(0, 0, -0.08);
      // 両手を高く掲げる定時退社ガッツポーズ
      salaryman.leftArm.rotation.set(-2.65, 0, 0.32);
      salaryman.rightArm.rotation.set(-2.65, 0, -0.32);

      camera.position.lerp(finishCamPos, 0.08);
      currentCamLook.lerp(finishCamLook, 0.08);
      camera.lookAt(currentCamLook);
    }

    // 3Dライト＆背景のFEVER動的カラー演出
    const targetBg = feverActive ? bgFever : bgNormal;
    (scene.background as THREE.Color).lerp(targetBg, 0.08);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.lerp(targetBg, 0.08);
    }

    if (feverActive && !getOptions().reducedMotion) {
      const hue = (now * 0.00055) % 1;
      feverLightLeft.color.setHSL(hue, 0.95, 0.58);
      feverLightRight.color.setHSL((hue + 0.35) % 1, 0.95, 0.58);
      archMat.emissive.setHSL((hue + 0.12) % 1, 0.9, 0.5);
      judgeRingMat.emissive.setHex(0xfacc15);
    } else {
      feverLightLeft.color.setHex(0xf43f5e);
      feverLightRight.color.setHex(0xfacc15);
      archMat.emissive.setHex(0x38bdf8);
      judgeRingMat.emissive.setHex(0xf43f5e);
    }

    // 左右ジャッジリング脈動
    judgePulseScale += (1 - judgePulseScale) * Math.min(1, sec * 12);
    leftJudgePad.scale.setScalar(judgePulseScale);
    rightJudgePad.scale.setScalar(judgePulseScale);

    // 3D破片の物理シミュレーション
    for (let i = debrisList.length - 1; i >= 0; i--) {
      const d = debrisList[i];
      d.lifeMs += dt;
      if (d.lifeMs >= d.maxLifeMs) {
        scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        (d.mesh.material as THREE.Material).dispose();
        debrisList.splice(i, 1);
        continue;
      }
      d.vel.y -= 18 * sec;
      d.mesh.position.addScaledVector(d.vel, sec);
      if (d.mesh.position.y < 0.12) {
        d.mesh.position.y = 0.12;
        d.vel.y = Math.abs(d.vel.y) * 0.45;
      }
      d.mesh.rotation.x += d.spin.x * sec;
      d.mesh.rotation.y += d.spin.y * sec;
      d.mesh.rotation.z += d.spin.z * sec;
      const mat = d.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = 1 - d.lifeMs / d.maxLifeMs;
    }

    // 3Dショックウェーブリング更新
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const s = shockwaves[i];
      s.lifeMs += dt;
      if (s.lifeMs >= s.maxLifeMs) {
        scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        (s.mesh.material as THREE.Material).dispose();
        shockwaves.splice(i, 1);
        continue;
      }
      const t = s.lifeMs / s.maxLifeMs;
      s.mesh.scale.setScalar(1 + (s.maxScale - 1) * (1 - Math.pow(1 - t, 3)));
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }

    // 歩行フェーズ中のカメラシェイク＆FOVパンチ
    if (subPhase === 'walking') {
      if (camShakeMs > 0 && !getOptions().reducedMotion) {
        camShakeMs -= dt;
        camera.position.set(
          chaseCamPos.x + (Math.random() - 0.5) * camShakeIntensity * 2,
          chaseCamPos.y + (Math.random() - 0.5) * camShakeIntensity * 1.4,
          chaseCamPos.z,
        );
      } else {
        camera.position.lerp(chaseCamPos, 0.2);
      }
      currentCamLook.lerp(chaseCamLook, 0.2);
      camera.lookAt(currentCamLook);
    }

    if (fovPunch > 0.05 && !getOptions().reducedMotion) {
      fovPunch *= Math.pow(0.06, sec);
      camera.fov = BASE_FOV + fovPunch;
      camera.updateProjectionMatrix();
    } else if (camera.fov !== BASE_FOV) {
      camera.fov = BASE_FOV;
      camera.updateProjectionMatrix();
    }

    renderer.render(scene, camera);
  };

  syncHudAndState();
  rafId = window.requestAnimationFrame(tick);

  window.addEventListener(
    'pagehide',
    () => {
      window.cancelAnimationFrame(rafId);
      clearFinishTimers();
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      stageEl.removeEventListener('pointerdown', onStagePointerDown);
      unbindAbandon();
      hideShareOverlay();
      renderer.dispose();
    },
    { once: true },
  );
}
