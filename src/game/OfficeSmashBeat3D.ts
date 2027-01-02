import * as THREE from 'three';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { getOptions, triggerHaptic } from '../core/options';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { loadGameSave, writeGameSave } from '../core/storage';
import { getTimeBucket, TelemetryClient } from '../core/telemetry';
import {
  determineOfficeEnding,
  OFFICE_ENDINGS,
  type OfficeEndingId,
  type OfficeEndingSpec,
} from './officeSmashEndings';
import { createOfficeTexturePack } from './officeFloorAssets';
import {
  buildUncannyBoss3D,
  buildUncannyColleague3D,
  buildUncannyOtsubone3D,
  buildUncannySalaryman3D,
  type UncannyBossRig,
  type UncannyOtsuboneRig,
} from './uncannyHuman3d';

const GAME_ID = 'office-smash-beat';
const SAVE_VERSION = 1;

const NORMAL_DURATION_MS = 30_000;
const TEST_DURATION_MS = 2_500;
const INTRO_DURATION_MS = 1_750;
const TEST_INTRO_DURATION_MS = 250;
const ENDING_CUTSCENE_MS = 2_250;
const TEST_ENDING_CUTSCENE_MS = 350;
const ENDING_NEXT_DELAY_MS = 1_200;
const TEST_ENDING_NEXT_DELAY_MS = 250;
const RUSH_DURATION_MS = 1_800;
const TEST_RUSH_DURATION_MS = 650;
const OTSUBONE_TRIGGER_MS: ReadonlyArray<number> = [10_800, 21_800];
const OTSUBONE_WARN_MS = 650;
const OTSUBONE_WATCH_MS = 1_150;
const TEST_OTSUBONE_WARN_MS = 300;
const TEST_OTSUBONE_WATCH_MS = 750;
const RUSH_BEATS_NORMAL: ReadonlyArray<{ beatIndex: number; specIdx: number; hits: number }> = [
  { beatIndex: 14, specIdx: 0, hits: 3 }, // ~7.7s: 稟議書山 (3連打)
  { beatIndex: 32, specIdx: 1, hits: 4 }, // ~16.5s: 会議机 (4連打)
  { beatIndex: 50, specIdx: 4, hits: 5 }, // ~25.2s: 本社看板 (5連打)
];

const BPM = 124;
const BEAT_MS = 60_000 / BPM; // 約 483.87ms
const NOTE_LEAD_MS = BEAT_MS * 3.2; // 約 1548ms（通路の奥から主人公の横へ迫る時間）
const FIRST_NOTE_MS = BEAT_MS * 2;

const PERFECT_WINDOW_MS = 145;
const FEVER_PERFECT_WINDOW_MS = 175;
const GOOD_WINDOW_MS = 275;
const TABLE_FLIP_WINDOW_MS = 305;
const FEVER_SCRUB_WINDOW_MS = 320;
const INPUT_BUFFER_MS = 150;
const FEVER_DURATION_MS = 6_000;
const DESTRUCTION_100_YEN = 10_000_000;

const SWIPE_MIN_PX = 16;
const TABLE_FLIP_MIN_DY = -26;
const FEVER_SCRUB_STEP_PX = 28;

const SPAWN_Z = -32;
const JUDGE_Z = 0.5;
const SIDE_LANE_X = 2.05;
const BASE_FOV = 60;

type SubPhase = 'title' | 'intro' | 'walking' | 'gameover';
type InputMode = 'idle' | 'tap' | 'swipe' | 'table-flip' | 'fever-scrub' | 'keyboard';
type EndingAnimPhase = 'none' | 'cutscene' | 'result';
type OtsubonePhase = 'none' | 'warn' | 'watching' | 'safe' | 'caught';
type TelopStyle = 'gold' | 'crimson' | 'cyan' | 'news';

interface SeatedColleague {
  unit: THREE.Group;
  side: -1 | 1;
  seatGroup: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  outfitColor: number;
  hairColor: number;
  localPos: THREE.Vector3;
}

interface FlyingColleague3D {
  group: THREE.Group;
  head: THREE.Group;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  lifeMs: number;
  maxLifeMs: number;
}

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
      label: '付箋',
      baseYen: 6_000,
      primaryColor: 0xfde047,
      accentColor: 0x38bdf8,
    },
    {
      tier: 0,
      kind: 'urgent',
      icon: '💬',
      label: '急ぎ!',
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
      label: '稟議書',
      baseYen: 18_000,
      primaryColor: 0xf8fafc,
      accentColor: 0xef4444,
    },
    {
      tier: 1,
      kind: 'mtg',
      icon: '📅',
      label: '金曜MTG',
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
      label: '社内PC',
      baseYen: 45_000,
      primaryColor: 0x94a3b8,
      accentColor: 0x38bdf8,
    },
    {
      tier: 2,
      kind: 'printer',
      icon: '🖨️',
      label: '複合機',
      baseYen: 62_000,
      primaryColor: 0xe2e8f0,
      accentColor: 0xc084fc,
    },
  ],
  [
    {
      tier: 3,
      kind: 'chair',
      icon: '🪑',
      label: '社長椅子',
      baseYen: 85_000,
      primaryColor: 0x9a3412,
      accentColor: 0xfb923c,
    },
    {
      tier: 3,
      kind: 'table',
      icon: '🪵',
      label: '会議机',
      baseYen: 110_000,
      primaryColor: 0xb45309,
      accentColor: 0xfbbf24,
    },
  ],
  [
    {
      tier: 4,
      kind: 'glassroom',
      icon: '🏢',
      label: '会議室',
      baseYen: 130_000,
      primaryColor: 0x38bdf8,
      accentColor: 0xf43f5e,
    },
    {
      tier: 4,
      kind: 'hqsign',
      icon: '💸',
      label: '本社看板',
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
  unlockedEndings: OfficeEndingId[];
}

const DEFAULT_SAVE: SaveData = {
  bestYen: 0,
  totalDestroyedYen: 0,
  bestMaxCombo: 0,
  plays: 0,
  unlockedEndings: [],
};

const CENTER_TARGET_SPECS: OfficeTargetSpec[] = [
  {
    tier: 1,
    kind: 'papers',
    icon: '📚',
    label: '稟議書山',
    baseYen: 36_000,
    primaryColor: 0xf8fafc,
    accentColor: 0xf97316,
  },
  {
    tier: 3,
    kind: 'table',
    icon: '🪵',
    label: '会議机',
    baseYen: 125_000,
    primaryColor: 0xb45309,
    accentColor: 0xfacc15,
  },
  {
    tier: 3,
    kind: 'chair',
    icon: '🪑',
    label: '社長椅子',
    baseYen: 105_000,
    primaryColor: 0x9a3412,
    accentColor: 0xfb923c,
  },
  {
    tier: 4,
    kind: 'glassroom',
    icon: '🏢',
    label: '会議室',
    baseYen: 155_000,
    primaryColor: 0x38bdf8,
    accentColor: 0xfacc15,
  },
  {
    tier: 4,
    kind: 'hqsign',
    icon: '💸',
    label: '本社看板',
    baseYen: 195_000,
    primaryColor: 0xfacc15,
    accentColor: 0xf43f5e,
  },
];

interface BeatNote3D {
  id: number;
  hitTimeMs: number;
  side: -1 | 0 | 1;
  isCenter: boolean;
  rushRequiredHits: number;
  spec: OfficeTargetSpec;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  hitGlow: THREE.Mesh;
  labelSprite: THREE.Sprite;
  resolved: boolean;
}

interface LaunchedTarget3D {
  group: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  lifeMs: number;
  maxLifeMs: number;
  primaryColor: number;
  accentColor: number;
  isTableFlip: boolean;
}

interface TrailPoint {
  x: number;
  y: number;
  lifeMs: number;
  maxLifeMs: number;
  color: string;
  width: number;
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

type BossRig = UncannyBossRig;
const buildBoss3D = buildUncannyBoss3D;
const buildSalaryman3D = buildUncannySalaryman3D;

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
 * エンディング3Dオチ演出用の巨大フローティング看板スプライト
 */
function createEndingBannerSprite(
  mainText: string,
  subText: string,
  borderHex: string,
  bgRgba = 'rgba(15, 23, 42, 0.94)',
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgRgba;
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(14, 14, 612, 148, 26);
  ctx.fill();
  ctx.stroke();

  ctx.font = '900 42px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(mainText, 320, subText ? 66 : 90);

  if (subText) {
    ctx.font = 'bold 30px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
    ctx.fillStyle = '#fef08a';
    ctx.fillText(subText, 320, 122);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  sprite.scale.set(2.35, 0.65, 1);
  return sprite;
}

/**
 * 上司が上空でキラリ★と星になって消えるアニメ風スパークル
 */
function createTwinkleStarSprite(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const cx = 128;
  const cy = 128;

  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 110);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.28, 'rgba(254, 240, 138, 0.95)');
  grad.addColorStop(0.6, 'rgba(250, 204, 21, 0.35)');
  grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // 4芒星キラリ
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(cx, 12);
  ctx.quadraticCurveTo(cx + 16, cy - 16, 244, cy);
  ctx.quadraticCurveTo(cx + 16, cy + 16, cx, 244);
  ctx.quadraticCurveTo(cx - 16, cy + 16, 12, cy);
  ctx.quadraticCurveTo(cx - 16, cy - 16, cx, 12);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  sprite.scale.set(1.8, 1.8, 1);
  return sprite;
}

function renderEndingDexHtml(
  unlockedIds: OfficeEndingId[],
  currentEndingId?: OfficeEndingId,
  newlyUnlocked?: boolean,
): string {
  const unlockedSet = new Set(unlockedIds);
  const items = OFFICE_ENDINGS.map((ed) => {
    const unlocked = unlockedSet.has(ed.id);
    const isCurrent = currentEndingId === ed.id;
    const badgeClass = unlocked
      ? `osb3d-dex-item is-unlocked${isCurrent ? ' is-current' : ''}`
      : 'osb3d-dex-item is-locked';
    const label = unlocked ? `${ed.icon} ${ed.shortTitle}` : `🔒 ${ed.code}: ？？？`;
    const sub = unlocked
      ? `${ed.code}${isCurrent && newlyUnlocked ? ' <em class="osb3d-dex-new">NEW</em>' : ''}`
      : ed.hint;
    return `<div class="${badgeClass}" title="${ed.hint}">
      <span class="osb3d-dex-title">${label}</span>
      <span class="osb3d-dex-sub">${sub}</span>
    </div>`;
  }).join('');

  return `
    <div class="osb3d-dex-head">
      <span>📖 ED図鑑：<strong>${unlockedSet.size} / ${OFFICE_ENDINGS.length}</strong> 解放</span>
      <span class="osb3d-dex-tip">${unlockedSet.size === OFFICE_ENDINGS.length ? '✨ 全EDコンプリート!' : `条件を満たして全${OFFICE_ENDINGS.length}種集めよう`}</span>
    </div>
    <div class="osb3d-dex-grid">${items}</div>
  `;
}

/**
 * 3Dオブジェクトの上に浮かぶ超高視認性ラベルスプライト（0.2秒でパッと読める設計）
 */
function createLabelSprite(
  spec: OfficeTargetSpec,
  fever: boolean,
  isCenter = false,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = isCenter ? 176 : 144;
  const ctx = canvas.getContext('2d')!;

  // 濃い不透明黒背景＋くっきり白枠（真ん中大物は黄金太枠）
  ctx.fillStyle = isCenter
    ? 'rgba(20, 10, 4, 0.96)'
    : fever
      ? 'rgba(40, 8, 22, 0.95)'
      : 'rgba(6, 10, 22, 0.95)';
  ctx.strokeStyle = isCenter ? '#facc15' : '#ffffff';
  ctx.lineWidth = isCenter ? 11 : 8;
  ctx.beginPath();
  ctx.roundRect(12, 12, 488, (isCenter ? 176 : 144) - 24, 24);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  if (isCenter) {
    ctx.font = '900 32px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
    ctx.fillStyle = '#facc15';
    ctx.fillText('⬅ ⬆ ➡ スワイプ！', 256, 46);

    ctx.font = '900 54px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 8;
    const title = `${spec.icon} ${spec.label}`;
    ctx.strokeText(title, 256, 104);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, 256, 104);

    ctx.font = '900 28px system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText(`${formatYen(spec.baseYen)} ×1.8〜2.0`, 256, 148);
  } else {
    ctx.font = '900 54px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 8;
    const title = `${spec.icon} ${spec.label}`;
    ctx.strokeText(title, 256, 58);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, 256, 58);

    ctx.font = '900 32px system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText(formatYen(spec.baseYen), 256, 108);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 25;
  sprite.scale.set(isCenter ? 3.25 : 2.9, isCenter ? 1.12 : 0.86, 1);
  return sprite;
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

  // デスク上のPCモニター（主人公の顔と上半身を隠さないよう左脇へオフセット配置）＋キーボード＋山積み書類
  const monitor = new THREE.Mesh(
    new THREE.BoxGeometry(0.66, 0.44, 0.07),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.5, roughness: 0.3 }),
  );
  monitor.position.set(-0.68, 1.2, -0.92);
  monitor.rotation.y = 0.38;
  deskGroup.add(monitor);

  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.36),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
    }),
  );
  screen.position.set(-0.66, 1.2, -0.88);
  screen.rotation.y = 0.38;
  deskGroup.add(screen);

  const kb = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 0.05, 0.26),
    new THREE.MeshStandardMaterial({ color: 0x1e293b }),
  );
  kb.position.set(0, 1.0, -0.55);
  deskGroup.add(kb);

  const paperStack = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.26, 0.3),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc }),
  );
  paperStack.position.set(0.74, 1.1, -0.82);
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

  // 頭上に漂う社会人ストレス吹き出し（画面枠内にスッキリ収まるサイズ＆位置）
  const b1 = createStressBubbleSprite('📝 仕様変更です', '#38bdf8');
  b1.scale.set(0.82, 0.25, 1);
  b1.position.set(-0.62, 2.04, 0.15);
  const b2 = createStressBubbleSprite('💬 急ぎでお願い', '#f43f5e');
  b2.scale.set(0.82, 0.25, 1);
  b2.position.set(0.62, 2.12, 0.05);
  const b3 = createStressBubbleSprite('📅 金曜18時MTG', '#e879f9');
  b3.scale.set(0.82, 0.25, 1);
  b3.position.set(0.0, 2.38, -0.1);
  deskGroup.add(b1, b2, b3);

  return { deskGroup, chairGroup, bubbles: [b1, b2, b3] };
}

/**
 * 5段階の立体3Dオフィス備品＆社会人ストレスオブジェクト造形
 */
function buildOfficeMesh3D(
  spec: OfficeTargetSpec,
  fever: boolean,
  isCenter = false,
): {
  root: THREE.Group;
  body: THREE.Group;
  hitGlow: THREE.Mesh;
  labelSprite: THREE.Sprite;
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

  // 地面の楽譜サークルを撤去し、当たり判定ゾーン進入時に備品本体がクッキリ発光するアクション用ハイライト枠を付与
  const hitGlow = new THREE.Mesh(
    new THREE.BoxGeometry(isCenter ? 2.45 : 1.95, isCenter ? 2.1 : 1.75, isCenter ? 1.85 : 1.35),
    new THREE.MeshBasicMaterial({
      color: isCenter ? 0xfacc15 : fever ? 0xfacc15 : 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: isCenter ? 0.55 : 0,
    }),
  );
  hitGlow.position.y = isCenter ? 1.25 : 1.05;
  root.add(hitGlow);

  if (isCenter) {
    // 真ん中大物ターゲット：1.25倍スケール＋オレンジ金の発光オーラリング
    body.scale.setScalar(1.25);
    const auraRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.38, 0.09, 10, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.88,
      }),
    );
    auraRing.rotation.x = Math.PI / 2;
    auraRing.position.y = 0.9;
    body.add(auraRing);
  }

  const labelSprite = createLabelSprite(spec, fever, isCenter);
  labelSprite.position.set(0, isCenter ? 3.35 : spec.tier >= 4 ? 3.05 : 2.55, 0);
  root.add(labelSprite);

  return { root, body, hitGlow, labelSprite };
}

/**
 * #08 OFFICE SMASH BEAT 3D — 物語イントロ＋オフィス中央歩行＆横切り粉砕3Dリズムゲーム
 */
export function mountOfficeSmashBeat3D(root: HTMLElement): void {
  const testMode = isTestMode();
  const forceOtsubone =
    new URLSearchParams(window.location.search).get('forceOtsubone') === '1';
  const roundDurationMs = testMode ? TEST_DURATION_MS : NORMAL_DURATION_MS;
  const introDurationMs = testMode ? TEST_INTRO_DURATION_MS : INTRO_DURATION_MS;
  const endingCutsceneDurationMs = testMode ? TEST_ENDING_CUTSCENE_MS : ENDING_CUTSCENE_MS;
  const endingNextDelayMs = testMode ? TEST_ENDING_NEXT_DELAY_MS : ENDING_NEXT_DELAY_MS;
  const otsuboneWarnDurationMs = testMode ? TEST_OTSUBONE_WARN_MS : OTSUBONE_WARN_MS;
  const otsuboneWatchDurationMs = testMode ? TEST_OTSUBONE_WATCH_MS : OTSUBONE_WATCH_MS;
  const telemetry = new TelemetryClient(GAME_ID);
  const sound = new SoundEngine();

  let saveData: SaveData = loadGameSave<SaveData>(
    GAME_ID,
    SAVE_VERSION,
    DEFAULT_SAVE,
  ).data;
  if (!Array.isArray(saveData.unlockedEndings)) {
    saveData.unlockedEndings = [];
  } else {
    const validIds = new Set<string>(OFFICE_ENDINGS.map((e) => e.id));
    saveData.unlockedEndings = Array.from(
      new Set(saveData.unlockedEndings.filter((id) => validIds.has(id))),
    );
  }

  root.innerHTML = `
    <div class="osb3d-stage" id="osb3d-stage">
      <div class="osb3d-canvas-host" id="osb3d-canvas-host"></div>
      <canvas class="osb3d-trail-canvas" id="osb3d-trail-canvas"></canvas>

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

      <div class="osb3d-flip-cutin osb3d-hidden" id="osb3d-flip-cutin">
        💥 ちゃぶ台返し！！ 💥
      </div>

      <div class="osb3d-cutin osb3d-cutin-rush osb3d-hidden" id="osb3d-cutin">
        <span class="osb3d-cutin-icon" id="osb3d-cutin-icon">💢</span>
        <span class="osb3d-cutin-text" id="osb3d-cutin-text">どけェェェ！！ 2CAM RUSH!!</span>
      </div>

      <div class="osb3d-horror-vignette osb3d-hidden" id="osb3d-horror-vignette"></div>
      <div class="osb3d-otsubone-banner osb3d-otsubone-warn osb3d-hidden" id="osb3d-otsubone-banner">
        👁️ 【警告】お局がこっちを向く…！
      </div>

      <div class="osb3d-center-swipe-prompt osb3d-hidden" id="osb3d-center-swipe-prompt">
        ⬅ ⬆ ➡ 真ん中大物接近！2カメラッシュ準備！
      </div>

      <div class="osb3d-rush-hud osb3d-hidden" id="osb3d-rush-hud">
        <div class="osb3d-cinema-bar osb3d-cinema-top"></div>
        <div class="osb3d-rush-panel">
          <div class="osb3d-rush-kicker">🎬 2CAM SLOW-MO RUSH!!</div>
          <div class="osb3d-rush-count" id="osb3d-rush-count">⚡ スワイプ連打！ 0 / 3</div>
          <div class="osb3d-rush-sub" id="osb3d-rush-sub">往復スワイプ／上フリックでちゃぶ台フィニッシュ！</div>
          <div class="osb3d-rush-bar"><div class="osb3d-rush-fill" id="osb3d-rush-fill"></div></div>
        </div>
        <div class="osb3d-cinema-bar osb3d-cinema-bottom"></div>
      </div>

      <div class="osb3d-ending-cutscene-hud osb3d-hidden" id="osb3d-ending-cutscene-hud">
        <div class="osb3d-cutscene-pill" id="osb3d-cutscene-pill">
          <span class="osb3d-cutscene-pill-text" id="osb3d-cutscene-pill-text">🔥 ED1 伝説の定時退社!!</span>
        </div>
        <div class="osb3d-cutscene-quote" id="osb3d-cutscene-quote">
          <span class="osb3d-cutscene-quote-text" id="osb3d-cutscene-quote-text">上司「おい待てェェェ！！」</span>
        </div>
      </div>

      <div class="osb3d-ending-next-wrap osb3d-hidden" id="osb3d-ending-next-wrap">
        <button type="button" class="osb3d-ending-next-btn" id="osb3d-ending-next-btn">▶ 結果・スコアを見る</button>
      </div>

      <div class="osb3d-fever-banner osb3d-hidden" id="osb3d-fever-banner">
        🔥 FEVER!! 長押しグリグリで両側連続なぎ払い!! (×2.5) 🔥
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
        👆 左右はタップ！真ん中大物は2カメ・スロー中にスワイプ連打！
      </div>

      <div class="osb3d-telop osb3d-telop-gold osb3d-hidden" id="osb3d-telop">
        <span class="osb3d-telop-tag" id="osb3d-telop-tag">速報</span>
        <span class="osb3d-telop-text" id="osb3d-telop-text"></span>
      </div>

      <div class="osb3d-overlay osb3d-title-split" id="osb3d-title">
        <div class="osb3d-title-top">
          <div class="osb3d-kicker">THREE.JS 3D / PS1風ホラーコメディ / 全6種ED</div>
          <h2>OFFICE SMASH BEAT 3D</h2>
        </div>
        <div class="osb3d-title-bottom">
          <div class="osb3d-title-telop">左右タップ粉砕 ／ 真ん中2カメ連打 ／ お局が睨んだら止まれ！</div>
          <button type="button" class="osb3d-cta-btn" id="osb3d-start-btn">▶ スタート（タップ / SPACE）</button>
          <div class="osb3d-title-meta-row">
            <span class="osb3d-title-dex-pill" id="osb3d-title-dex">📖 ED図鑑：0 / 6 解放</span>
            <span class="osb3d-title-best-inline" id="osb3d-title-best"></span>
          </div>
        </div>
      </div>

      <div class="osb3d-overlay osb3d-overlay-result osb3d-hidden" id="osb3d-gameover">
        <div class="osb3d-card osb3d-result-card" id="osb3d-result-card">
          <div class="osb3d-ending-pill" id="osb3d-ending-pill">ED1：伝説の定時退社</div>
          <h2 id="osb3d-over-heading">🎉 定時退社完了!!</h2>
          <p class="osb3d-ending-story" id="osb3d-ending-story"></p>
          <div class="osb3d-over-yen" id="osb3d-over-yen">¥0</div>
          <div class="osb3d-title-badge" id="osb3d-over-title-badge">称号：おとなしい新入社員</div>
          <div class="osb3d-over-stats" id="osb3d-over-stats"></div>
          <div class="osb3d-dex-box" id="osb3d-result-dex"></div>
          <button type="button" class="osb3d-retry-btn" id="osb3d-retry-btn">🔁 タップ / SPACE でもう一回ぶっ壊す！</button>
        </div>
      </div>
    </div>
  `;

  const stageEl = root.querySelector<HTMLElement>('#osb3d-stage')!;
  const hostEl = root.querySelector<HTMLElement>('#osb3d-canvas-host')!;
  const trailCanvas = root.querySelector<HTMLCanvasElement>('#osb3d-trail-canvas')!;
  const trailCtx = trailCanvas.getContext('2d')!;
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
  const flipCutinEl = root.querySelector<HTMLElement>('#osb3d-flip-cutin')!;
  const animeCutinEl = root.querySelector<HTMLElement>('#osb3d-cutin')!;
  const animeCutinIconEl = root.querySelector<HTMLElement>('#osb3d-cutin-icon')!;
  const animeCutinTextEl = root.querySelector<HTMLElement>('#osb3d-cutin-text')!;
  const horrorVignetteEl = root.querySelector<HTMLElement>('#osb3d-horror-vignette')!;
  const otsuboneBannerEl = root.querySelector<HTMLElement>('#osb3d-otsubone-banner')!;
  const centerSwipePromptEl = root.querySelector<HTMLElement>('#osb3d-center-swipe-prompt')!;
  const rushHudEl = root.querySelector<HTMLElement>('#osb3d-rush-hud')!;
  const rushCountEl = root.querySelector<HTMLElement>('#osb3d-rush-count')!;
  const rushFillEl = root.querySelector<HTMLElement>('#osb3d-rush-fill')!;
  const endingCutsceneHudEl = root.querySelector<HTMLElement>('#osb3d-ending-cutscene-hud')!;
  const cutscenePillEl = root.querySelector<HTMLElement>('#osb3d-cutscene-pill')!;
  const cutscenePillTextEl = root.querySelector<HTMLElement>('#osb3d-cutscene-pill-text')!;
  const cutsceneQuoteEl = root.querySelector<HTMLElement>('#osb3d-cutscene-quote')!;
  const cutsceneQuoteTextEl = root.querySelector<HTMLElement>('#osb3d-cutscene-quote-text')!;
  const endingNextWrapEl = root.querySelector<HTMLElement>('#osb3d-ending-next-wrap')!;
  const endingNextBtn = root.querySelector<HTMLButtonElement>('#osb3d-ending-next-btn')!;
  const feverBannerEl = root.querySelector<HTMLElement>('#osb3d-fever-banner')!;
  const centerFxEl = root.querySelector<HTMLElement>('#osb3d-center-fx')!;
  const comboBoxEl = root.querySelector<HTMLElement>('#osb3d-combo-box')!;
  const comboNumEl = root.querySelector<HTMLElement>('#osb3d-combo-num')!;
  const judgeEl = root.querySelector<HTMLElement>('#osb3d-judge')!;
  const floatYenEl = root.querySelector<HTMLElement>('#osb3d-float-yen')!;
  const bottomHintEl = root.querySelector<HTMLElement>('#osb3d-bottom-hint')!;
  const telopEl = root.querySelector<HTMLElement>('#osb3d-telop')!;
  const telopTagEl = root.querySelector<HTMLElement>('#osb3d-telop-tag')!;
  const telopTextEl = root.querySelector<HTMLElement>('#osb3d-telop-text')!;
  const titleOverlay = root.querySelector<HTMLElement>('#osb3d-title')!;
  const titleBestEl = root.querySelector<HTMLElement>('#osb3d-title-best')!;
  const titleDexEl = root.querySelector<HTMLElement>('#osb3d-title-dex')!;
  const overOverlay = root.querySelector<HTMLElement>('#osb3d-gameover')!;
  const resultCardEl = root.querySelector<HTMLElement>('#osb3d-result-card')!;
  const endingPillEl = root.querySelector<HTMLElement>('#osb3d-ending-pill')!;
  const overHeadingEl = root.querySelector<HTMLElement>('#osb3d-over-heading')!;
  const endingStoryEl = root.querySelector<HTMLElement>('#osb3d-ending-story')!;
  const overYenEl = root.querySelector<HTMLElement>('#osb3d-over-yen')!;
  const overTitleBadgeEl = root.querySelector<HTMLElement>('#osb3d-over-title-badge')!;
  const overStatsEl = root.querySelector<HTMLElement>('#osb3d-over-stats')!;
  const resultDexEl = root.querySelector<HTMLElement>('#osb3d-result-dex')!;
  const startBtn = root.querySelector<HTMLButtonElement>('#osb3d-start-btn')!;
  const retryBtn = root.querySelector<HTMLButtonElement>('#osb3d-retry-btn')!;

  // ---------------------------------------------------------------------------
  // Three.js WebGL 3D オフィス空間＆主人公の構築
  // ---------------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1024);
  scene.fog = new THREE.FogExp2(0x0b1024, 0.032);

  const camera = new THREE.PerspectiveCamera(
    BASE_FOV,
    GAME_WIDTH / GAME_HEIGHT,
    0.1,
    120,
  );
  // タイトル画面カメラ：デスクワーク中のPS1限界社会人（顔・上半身・キーボードを叩く両手）が中央にハッキリ正面〜斜め前から映るアングル
  const titleCamPos = new THREE.Vector3(0.45, 1.76, -2.18);
  const titleCamLook = new THREE.Vector3(0.0, 1.18, 0.35);
  const chaseCamPos = new THREE.Vector3(0, 3.35, 6.2);
  const chaseCamLook = new THREE.Vector3(0, 1.15, -9.0);
  // 2カメ横アングル（側面から左に主人公・右に巨大備品が横並び対峙する映画的構図）
  const sideRushCamPos = new THREE.Vector3(6.2, 1.78, -0.48);
  const sideRushCamLook = new THREE.Vector3(0, 1.48, -0.48);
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
    stageEl.style.setProperty('--osb3d-frame-w', `${w}px`);
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    const dpr = testMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    trailCanvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    trailCanvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    trailCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

  // プロシージャルオフィス質感テクスチャー群（1度だけ生成して使い回す）
  const officeTex = createOfficeTexturePack();

  // オフィス用市松タイルカーペット床＋中央通路ランナー
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 90),
    new THREE.MeshStandardMaterial({
      map: officeTex.carpetFloor,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -22);
  scene.add(floor);

  const aisleCarpet = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 86),
    new THREE.MeshStandardMaterial({
      map: officeTex.aisleRunner,
      roughness: 0.65,
      metalness: 0.1,
    }),
  );
  aisleCarpet.rotation.x = -Math.PI / 2;
  aisleCarpet.position.set(0, 0.015, -22);
  scene.add(aisleCarpet);

  // 左右の窓壁（定時18時の夕焼け〜夜景高層ビルシルエット）
  const cityWindowMat = new THREE.MeshBasicMaterial({
    map: officeTex.cityWindow,
    side: THREE.DoubleSide,
  });
  const leftWindowWall = new THREE.Mesh(new THREE.PlaneGeometry(76, 5.2), cityWindowMat);
  leftWindowWall.position.set(-6.6, 2.7, -22);
  leftWindowWall.rotation.y = Math.PI / 2;
  scene.add(leftWindowWall);

  const rightWindowWall = new THREE.Mesh(new THREE.PlaneGeometry(76, 5.2), cityWindowMat);
  rightWindowWall.position.set(6.6, 2.7, -22);
  rightWindowWall.rotation.y = -Math.PI / 2;
  scene.add(rightWindowWall);

  // 共有ジオメトリ＆マテリアル（背景は静かに間引き・低彩度化して主役と備品を引き立てる）
  const CORRIDOR_SPACING = 7.4;
  const CORRIDOR_COUNT = 6;
  const corridorUnits: THREE.Group[] = [];
  const rightSideOccluders: THREE.Object3D[] = [rightWindowWall];
  const seatedColleagues: SeatedColleague[] = [];
  let flyingColleagues: FlyingColleague3D[] = [];

  const archMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.7,
    metalness: 0.1,
  });
  const ceilingLightMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: 0x94a3b8,
    emissiveIntensity: 0.52,
    roughness: 0.35,
  });
  const officeDeskTopMat = new THREE.MeshStandardMaterial({
    map: officeTex.deskWood,
    roughness: 0.65,
    metalness: 0.05,
  });
  const officeDeskLegMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.35,
    roughness: 0.5,
  });
  const officePartMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.75,
  });
  const monitorBezelMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.3,
    roughness: 0.45,
  });
  const excelScreenMat = new THREE.MeshBasicMaterial({ map: officeTex.screenExcel });
  const chatScreenMat = new THREE.MeshBasicMaterial({ map: officeTex.screenChat });
  const chairFabricMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const fileStandMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 });
  const posterMats = officeTex.posters.map(
    (tex) => new THREE.MeshBasicMaterial({ map: tex }),
  );

  // 共有ジオメトリ
  const pillarGeo = new THREE.BoxGeometry(0.36, 5.1, 0.36);
  const beamGeo = new THREE.BoxGeometry(11.6, 0.24, 0.36);
  const lightPanelGeo = new THREE.BoxGeometry(2.6, 0.08, 0.65);
  const posterGeo = new THREE.PlaneGeometry(0.68, 0.95);
  const deskTopGeo = new THREE.BoxGeometry(2.15, 0.09, 1.35);
  const deskPanelGeo = new THREE.BoxGeometry(0.08, 0.72, 1.3);
  const partGeo = new THREE.BoxGeometry(2.15, 0.55, 0.08);
  const monGeo = new THREE.BoxGeometry(0.66, 0.42, 0.06);
  const screenGeo = new THREE.PlaneGeometry(0.58, 0.35);
  const chairSeatGeo = new THREE.BoxGeometry(0.56, 0.09, 0.54);
  const chairBackGeo = new THREE.BoxGeometry(0.54, 0.64, 0.09);
  const fileGeo = new THREE.BoxGeometry(0.24, 0.34, 0.28);

  const colleagueOutfits = [0x1e3a5f, 0x334155, 0xe2e8f0, 0x0f766e, 0x4338ca, 0x7c2d12];
  const colleagueHairs = [0x0f172a, 0x3b2314, 0x1e293b, 0x5c3a21];

  for (let i = 0; i < CORRIDOR_COUNT; i++) {
    const unit = new THREE.Group();

    // 左右柱＋天井梁＋オフィス蛍光灯パネル
    const lp = new THREE.Mesh(pillarGeo, archMat);
    lp.position.set(-5.5, 2.55, 0);
    const rp = new THREE.Mesh(pillarGeo, archMat);
    rp.position.set(5.5, 2.55, 0);
    rightSideOccluders.push(rp);
    const beam = new THREE.Mesh(beamGeo, archMat);
    beam.position.set(0, 5.1, 0);
    const lightCenter = new THREE.Mesh(lightPanelGeo, ceilingLightMat);
    lightCenter.position.set(0, 4.98, -CORRIDOR_SPACING * 0.45);
    const lightLeft = new THREE.Mesh(lightPanelGeo, ceilingLightMat);
    lightLeft.position.set(-3.4, 4.98, -CORRIDOR_SPACING * 0.45);
    const lightRight = new THREE.Mesh(lightPanelGeo, ceilingLightMat);
    lightRight.position.set(3.4, 4.98, -CORRIDOR_SPACING * 0.45);
    rightSideOccluders.push(lightRight);
    unit.add(lp, rp, beam, lightCenter, lightLeft, lightRight);

    // 柱の内側に貼られた社内標語ポスター（「報連相」「残業ゼロ目標」「安全第一」「〆切厳守」）
    const leftPoster = new THREE.Mesh(posterGeo, posterMats[i % posterMats.length]);
    leftPoster.position.set(-5.31, 2.45, 0);
    leftPoster.rotation.y = Math.PI / 2;
    const rightPoster = new THREE.Mesh(posterGeo, posterMats[(i + 2) % posterMats.length]);
    rightPoster.position.set(5.31, 2.45, 0);
    rightPoster.rotation.y = -Math.PI / 2;
    rightSideOccluders.push(rightPoster);
    unit.add(leftPoster, rightPoster);

    // 左右のオフィスデスク島（外側寄り配置で中央視界をスッキリ確保）
    for (const side of [-1, 1] as Array<-1 | 1>) {
      const islandContainer = new THREE.Group();
      unit.add(islandContainer);
      if (side === 1) rightSideOccluders.push(islandContainer);
      const islandX = side * 3.85;
      const islandZ = -2.6;

      // デスク天板＆側面パネル
      const deskTop = new THREE.Mesh(deskTopGeo, officeDeskTopMat);
      deskTop.position.set(islandX, 0.74, islandZ);
      const legL = new THREE.Mesh(deskPanelGeo, officeDeskLegMat);
      legL.position.set(islandX - 1.0, 0.36, islandZ);
      const legR = new THREE.Mesh(deskPanelGeo, officeDeskLegMat);
      legR.position.set(islandX + 1.0, 0.36, islandZ);
      const part = new THREE.Mesh(partGeo, officePartMat);
      part.position.set(islandX, 1.06, islandZ);
      islandContainer.add(deskTop, legL, legR, part);

      // 2台のPCモニター（エクセル表＆ビジネスチャット画面テクスチャー）
      for (let m = 0; m < 2; m++) {
        const mx = islandX + (m === 0 ? -0.45 : 0.45);
        const mz = islandZ + 0.14;
        const mon = new THREE.Mesh(monGeo, monitorBezelMat);
        mon.position.set(mx, 1.04, mz);
        const scr = new THREE.Mesh(
          screenGeo,
          (i + m + (side === 1 ? 1 : 0)) % 2 === 0 ? excelScreenMat : chatScreenMat,
        );
        scr.position.set(mx, 1.04, mz + 0.036);
        islandContainer.add(mon, scr);
      }

      // 書類ファイル立て
      const fileBox = new THREE.Mesh(fileGeo, fileStandMat);
      fileBox.position.set(islandX - side * 0.85, 0.96, islandZ + 0.28);
      islandContainer.add(fileBox);

      // オフィスチェア
      const chairX = islandX - side * 0.32;
      const chairZ = islandZ + 0.95;
      const cSeat = new THREE.Mesh(chairSeatGeo, chairFabricMat);
      cSeat.position.set(chairX, 0.48, chairZ);
      const cBack = new THREE.Mesh(chairBackGeo, chairFabricMat);
      cBack.position.set(chairX, 0.82, chairZ + 0.25);
      islandContainer.add(cSeat, cBack);

      // 着席している不気味な谷3D同僚（備品を吹っ飛ばすと一緒に巻き込まれて吹っ飛ぶ！）
      const outfitColor = colleagueOutfits[(i * 2 + (side === 1 ? 1 : 0)) % colleagueOutfits.length];
      const hairColor = colleagueHairs[(i + (side === 1 ? 2 : 0)) % colleagueHairs.length];
      const builtCol = buildUncannyColleague3D(outfitColor, hairColor, true);
      builtCol.group.position.set(chairX, 0.52, chairZ);
      islandContainer.add(builtCol.group);

      seatedColleagues.push({
        unit,
        side,
        seatGroup: builtCol.group,
        leftArm: builtCol.leftArm,
        rightArm: builtCol.rightArm,
        outfitColor,
        hairColor,
        localPos: new THREE.Vector3(chairX, 0.52, chairZ),
      });
    }

    unit.position.z = -i * CORRIDOR_SPACING;
    scene.add(unit);
    corridorUnits.push(unit);
  }

  const spawnFlyingColleague3D = (
    worldPos: THREE.Vector3,
    outfitColor: number,
    hairColor: number,
    launchDir: -1 | 1,
    isTableFlip: boolean,
    speedFactor: number,
  ) => {
    const built = buildUncannyColleague3D(outfitColor, hairColor, false);
    const group = built.group;
    group.position.copy(worldPos);

    // 頭上のコミカルミニ吹き出し（「うわぁぁ！」「巻き込まれた！」「ついでに帰ろ！」等）
    const bubbleTex =
      officeTex.colleagueBubbles[colleaguesLaunched % officeTex.colleagueBubbles.length];
    const bubble = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: bubbleTex, transparent: true, depthTest: false }),
    );
    bubble.position.set(0, 1.55, 0);
    bubble.scale.set(1.75, 0.58, 1);
    group.add(bubble);

    scene.add(group);

    // 縦画面(390x844)でも視界中央を横切って豪快に吹っ飛ぶ放物線（通路中央〜前方上空へ弧を描く！）
    const inwardX = -Math.sign(worldPos.x || launchDir);
    flyingColleagues.push({
      group,
      head: built.head,
      vel: new THREE.Vector3(
        isTableFlip
          ? inwardX * (2.2 + Math.random() * 1.8)
          : inwardX * (3.2 + speedFactor * 1.1),
        isTableFlip ? 10.5 + speedFactor * 1.8 : 7.8 + speedFactor * 1.4,
        -5.5 - Math.random() * 2.5,
      ),
      spin: new THREE.Vector3(
        (Math.random() - 0.5) * 5,
        launchDir * 4.5,
        -launchDir * 6,
      ),
      lifeMs: 0,
      maxLifeMs: 1350,
    });
  };

  // 主人公＆監視用3Dお局＆タイトル用デスク席セット
  const salaryman = buildSalaryman3D();
  salaryman.root.position.set(0, 0, JUDGE_Z);
  scene.add(salaryman.root);

  const otsubone: UncannyOtsuboneRig = buildUncannyOtsubone3D();
  otsubone.root.visible = false;
  scene.add(otsubone.root);

  const { deskGroup: introDeskGroup, chairGroup: introChairGroup, bubbles: stressBubbles } =
    buildIntroDeskSet();
  introDeskGroup.position.set(0, 0, JUDGE_Z);
  introChairGroup.position.set(0, 0, JUDGE_Z + 0.08);
  scene.add(introDeskGroup);
  scene.add(introChairGroup);

  // エンディング専用3Dプロップ群（ED1〜ED5で動的切替＋上司アニメーション）
  const endingPropsGroup = new THREE.Group();
  scene.add(endingPropsGroup);
  let endingBoss: BossRig | null = null;
  let endingTwinkleStar: THREE.Sprite | null = null;
  let endingCrown: THREE.Mesh | null = null;
  let endingGiantTable: THREE.Group | null = null;
  let endingStamp: THREE.Sprite | null = null;
  let endingFallingPapers: Array<{
    mesh: THREE.Mesh;
    targetY: number;
    delayMs: number;
    landed: boolean;
  }> = [];
  let endingApologyTowers: Array<{
    group: THREE.Group;
    delayMs: number;
  }> = [];
  let endingConfetti: Array<{ mesh: THREE.Mesh; speedY: number; spin: number }> = [];
  let endingSpaceFloaters: Array<{
    mesh: THREE.Object3D;
    baseY: number;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    phase: number;
    spinX: number;
    spinY: number;
  }> = [];
  let endingWarnRed: THREE.PointLight | null = null;
  let endingWarnBlue: THREE.PointLight | null = null;
  let endingOtsubone: UncannyOtsuboneRig | null = null;
  let endingOtsuboneSecondQuote = false;

  // ---------------------------------------------------------------------------
  // ゲーム状態
  // ---------------------------------------------------------------------------
  let phase: GamePhase = 'title';
  let subPhase: SubPhase = 'title';
  let endingAnimPhase: EndingAnimPhase = 'none';
  let endingNextReady = false;
  let endingStartedAtMs = 0;
  let endingTwinklePlayed = false;
  let endingTrailAccumMs = 0;
  let endingSlamCount = 0;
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
  let destroyedCount = 0;
  let maxTierDestroyed = -1;
  let tableFlips = 0;
  let centerTargetsSmashed = 0;
  let colleaguesLaunched = 0;
  let rushActive = false;
  let rushNote: BeatNote3D | null = null;
  let rushHits = 0;
  let rushTargetHits = 0;
  let rushCompletedCount = 0;
  let rushRemainingMs = 0;
  let rushTotalMs = RUSH_DURATION_MS;
  let rushUsedTableFlip = false;
  let rushPropRecoilMs = 0;
  let rushPunchMs = 0;
  let rushPunchSide: -1 | 1 = 1;
  let rushPunchUpper = false;
  let rushCountAnim: Animation | null = null;
  let otsubonePhase: OtsubonePhase = 'none';
  let otsuboneNextIndex = 0;
  let otsuboneTimerMs = 0;
  let otsuboneSurvivedCount = 0;
  let caughtByOtsubone = false;
  let lastTelopText = '';
  let lastCutinText = '';
  let animeCutinTimeout = 0;
  let telopTimeout = 0;
  let telopPriority = 0;
  let telopExpiresAtMs = 0;
  let finalSpurtTelopShown = false;
  let inputMode: InputMode = 'idle';
  let currentEnding: OfficeEndingSpec | null = null;

  let feverGauge = 0;
  let feverActive = false;
  let feverRemainingMs = 0;
  let feverCount = 0;

  let nextBeatIndex = 0;
  let nextNoteIndex = 0;
  let nextNoteId = 1;
  let notes: BeatNote3D[] = [];
  let launchedTargets: LaunchedTarget3D[] = [];
  let debrisList: Debris3D[] = [];
  let shockwaves: Shockwave3D[] = [];
  let trailPoints: TrailPoint[] = [];
  let finishTimeouts: number[] = [];
  let flipCutinTimeout = 0;

  // 演出・キャラクターモーション状態
  let camShakeMs = 0;
  let camShakeIntensity = 0;
  let fovPunch = 0;
  let smashSwingSide: -1 | 0 | 1 = 0;
  let smashSwingMs = 0;
  let tableFlipAnimMs = 0;
  let chairKicked = false;
  const chairVel = new THREE.Vector3();
  const chairSpin = new THREE.Vector3();
  const currentCamLook = titleCamLook.clone();
  const activeFinishCamPos = finishCamPos.clone();
  const activeFinishCamLook = finishCamLook.clone();

  // game-feedback スキル準拠: 連打時アニメーション上書きハンドル
  let yenAnim: Animation | null = null;
  let judgeAnim: Animation | null = null;
  let comboAnim: Animation | null = null;
  let floatAnim: Animation | null = null;

  const refreshTitleBest = () => {
    if (saveData.bestYen > 0) {
      titleBestEl.textContent = `BEST ${formatYen(saveData.bestYen)}`;
    } else {
      titleBestEl.textContent = '30秒でオフィスをぶっ壊せ！';
    }
    titleDexEl.textContent = `📖 ED図鑑：${saveData.unlockedEndings.length} / ${OFFICE_ENDINGS.length} 解放`;
  };
  refreshTitleBest();

  const clearEndingProps = () => {
    while (endingPropsGroup.children.length > 0) {
      endingPropsGroup.remove(endingPropsGroup.children[0]);
    }
    endingBoss = null;
    endingTwinkleStar = null;
    endingCrown = null;
    endingGiantTable = null;
    endingStamp = null;
    endingFallingPapers = [];
    endingApologyTowers = [];
    endingConfetti = [];
    endingSpaceFloaters = [];
    endingWarnRed = null;
    endingWarnBlue = null;
    endingOtsubone = null;
    endingOtsuboneSecondQuote = false;
    otsubone.root.visible = false;
    floor.visible = true;
    aisleCarpet.visible = true;
    leftWindowWall.visible = true;
    rightWindowWall.visible = true;
    for (const unit of corridorUnits) unit.visible = true;
  };

  const getEndingCutsceneQuote = (endingId: OfficeEndingId): string => {
    switch (endingId) {
      case 'legendary-clockout':
        return '上司「おい待てェェェ！！定時で帰るなァァ！！」→ 打ち上げ★';
      case 'new-ceo':
        return '旧社長「わしの社長椅子がァァァ！！」→ 新CEO爆誕👑';
      case 'space-table-flip':
        return '上司「うわあああ！！オフィスごと宇宙へェェ！！」→ 星になった★';
      case 'iron-mental-promotion':
        return '上司「君に全部任せた！」→ 明日の業務量×200% ドスン！！';
      case 'otsubone-endless-lecture':
        return 'お局「あら…今、壊したわよね？給湯室で3時間ほどお話しましょうか」';
      default:
        return '上司「始末書1000枚だァァ！！」→ 説教＆残業ループ🚨';
    }
  };

  const setupEndingScene3D = (ending: OfficeEndingSpec) => {
    clearEndingProps();
    introDeskGroup.visible = false;
    introChairGroup.visible = false;
    endingTwinklePlayed = false;
    endingTrailAccumMs = 0;
    endingSlamCount = 0;

    if (ending.id === 'legendary-clockout') {
      // ED1: 燃えるオフィスを背に主人公が振り返らずガッツポーズ＋背後から上司が空高く打ち上げられキラリ★
      activeFinishCamPos.set(1.65, 2.25, 5.1);
      activeFinishCamLook.set(0.25, 2.0, -1.5);
      const fireLight = new THREE.PointLight(0xf97316, 4.5, 26);
      fireLight.position.set(0, 2.5, -5.0);
      endingPropsGroup.add(fireLight);

      endingBoss = buildBoss3D('💢 おい待てェェェ！！', '#f97316');
      endingBoss.root.position.set(0.7, 0.2, -1.8);
      endingPropsGroup.add(endingBoss.root);

      endingTwinkleStar = createTwinkleStarSprite();
      endingTwinkleStar.position.set(2.3, 6.2, -10.5);
      endingTwinkleStar.visible = false;
      endingPropsGroup.add(endingTwinkleStar);
      return;
    }

    if (ending.id === 'new-ceo') {
      // ED2: 旧社長（上司）がロケット打ち上げ退場→空いた巨大社長椅子に主人公が君臨＋王冠降臨！
      activeFinishCamPos.set(0, 2.35, 5.35);
      activeFinishCamLook.set(0, 1.9, -0.2);

      const goldSpot = new THREE.Mesh(
        new THREE.ConeGeometry(2.6, 9.2, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      goldSpot.position.set(0, 4.5, JUDGE_Z);
      endingPropsGroup.add(goldSpot);

      // 巨大黄金社長椅子（玉座）
      const throne = new THREE.Group();
      const leatherMat = new THREE.MeshStandardMaterial({
        color: 0x7f1d1d,
        roughness: 0.35,
        metalness: 0.25,
      });
      const goldTrimMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xb45309,
        emissiveIntensity: 0.65,
        metalness: 0.9,
        roughness: 0.15,
      });
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, 1.25), leatherMat);
      seat.position.set(0, 0.68, JUDGE_Z - 0.15);
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.55, 2.15, 0.24), leatherMat);
      back.position.set(0, 1.75, JUDGE_Z - 0.68);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.72, 2.32, 0.14), goldTrimMat);
      frame.position.set(0, 1.78, JUDGE_Z - 0.74);
      throne.add(seat, back, frame);
      endingPropsGroup.add(throne);

      // 旧社長（上司）ロケット打ち上げ！
      endingBoss = buildBoss3D('💢 社長のイスがァ！！', '#facc15');
      endingBoss.root.position.set(0, 0.3, JUDGE_Z - 0.1);
      endingPropsGroup.add(endingBoss.root);

      endingTwinkleStar = createTwinkleStarSprite();
      endingTwinkleStar.position.set(0.2, 6.8, -8.5);
      endingTwinkleStar.visible = false;
      endingPropsGroup.add(endingTwinkleStar);

      // 頭上から降りてくる黄金の王冠
      endingCrown = new THREE.Mesh(
        new THREE.CylinderGeometry(0.34, 0.25, 0.3, 6),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xd97706,
          emissiveIntensity: 0.95,
          metalness: 0.9,
          roughness: 0.12,
        }),
      );
      endingCrown.position.set(0, 5.2, JUDGE_Z);
      endingPropsGroup.add(endingCrown);

      const confettiColors = [0xfacc15, 0xfef08a, 0xf43f5e, 0x38bdf8, 0xffffff];
      const count = getOptions().reducedMotion ? 16 : 42;
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(0.18, 0.1),
          new THREE.MeshBasicMaterial({
            color: confettiColors[i % confettiColors.length],
            side: THREE.DoubleSide,
          }),
        );
        mesh.position.set(
          (Math.random() - 0.5) * 6.5,
          1.0 + Math.random() * 5.2,
          JUDGE_Z + (Math.random() - 0.5) * 4.5,
        );
        endingPropsGroup.add(mesh);
        endingConfetti.push({
          mesh,
          speedY: 1.1 + Math.random() * 1.6,
          spin: (Math.random() - 0.5) * 8,
        });
      }
      return;
    }

    if (ending.id === 'space-table-flip') {
      // ED3: 主人公が超巨大ちゃぶ台をひっくり返し、上司＋備品まとめて成層圏へロケット打ち上げ＆星になる！
      activeFinishCamPos.set(1.15, 2.55, 5.9);
      activeFinishCamLook.set(0, 2.25, -1.5);
      floor.visible = false;
      aisleCarpet.visible = false;
      leftWindowWall.visible = false;
      rightWindowWall.visible = false;
      for (const unit of corridorUnits) unit.visible = false;

      const starCount = 180;
      const starPos = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        starPos[i * 3] = (Math.random() - 0.5) * 38;
        starPos[i * 3 + 1] = (Math.random() - 0.2) * 26;
        starPos[i * 3 + 2] = -4 - Math.random() * 34;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
      const stars = new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.16 }),
      );
      endingPropsGroup.add(stars);

      const earth = new THREE.Mesh(
        new THREE.SphereGeometry(14, 28, 20),
        new THREE.MeshStandardMaterial({
          color: 0x0284c7,
          emissive: 0x0369a1,
          emissiveIntensity: 0.55,
          roughness: 0.6,
        }),
      );
      earth.position.set(0, -15.2, -9);
      endingPropsGroup.add(earth);

      // 超巨大ちゃぶ台（主人公がひっくり返して宇宙へ飛ばす）
      const giantTable = buildOfficeMesh3D(TARGET_TIERS[3][1], false);
      giantTable.hitGlow.visible = false;
      giantTable.body.scale.setScalar(1.25);
      giantTable.body.position.set(0, 0.2, -1.2);
      endingPropsGroup.add(giantTable.body);
      endingGiantTable = giantTable.body;

      // 上司も一緒に成層圏へ打ち上げられクルクル回転＆キラリ★
      endingBoss = buildBoss3D('🌀 うわあああ！！', '#38bdf8');
      endingBoss.root.position.set(0.3, 0.6, -1.6);
      endingPropsGroup.add(endingBoss.root);

      endingTwinkleStar = createTwinkleStarSprite();
      endingTwinkleStar.position.set(1.6, 6.8, -11.5);
      endingTwinkleStar.visible = false;
      endingPropsGroup.add(endingTwinkleStar);

      const floatKinds: OfficeTargetSpec[] = [
        TARGET_TIERS[3][0],
        TARGET_TIERS[2][0],
        TARGET_TIERS[1][0],
        TARGET_TIERS[4][1],
      ];
      floatKinds.forEach((spec, idx) => {
        const built = buildOfficeMesh3D(spec, false);
        built.hitGlow.visible = false;
        built.body.scale.setScalar(0.62);
        const angle = (idx / floatKinds.length) * Math.PI * 2 + 0.4;
        const baseY = 2.0 + (idx % 3) * 0.7;
        const startPos = new THREE.Vector3((idx - 1.5) * 0.8, 0.3, -1.5);
        const endPos = new THREE.Vector3(
          Math.cos(angle) * 2.8,
          baseY,
          -2.2 + Math.sin(angle) * 1.6,
        );
        built.body.position.copy(startPos);
        endingPropsGroup.add(built.body);
        endingSpaceFloaters.push({
          mesh: built.body,
          baseY,
          startPos,
          endPos,
          phase: idx * 1.3,
          spinX: 0.7 + idx * 0.2,
          spinY: 0.9 + idx * 0.16,
        });
      });
      return;
    }

    if (ending.id === 'iron-mental-promotion') {
      // ED4（隠し）: 上司がニヤリと歩み寄って肩バンバン＋大量書類＆「業務量×200%」ハンコがドスン！
      activeFinishCamPos.set(0.35, 2.25, 4.85);
      activeFinishCamLook.set(0.1, 1.55, 0.1);

      const spotCone = new THREE.Mesh(
        new THREE.ConeGeometry(2.3, 8.6, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      spotCone.position.set(0, 4.2, JUDGE_Z);
      endingPropsGroup.add(spotCone);

      // 上司が歩み寄って肩をバンバン叩く（怒りマーク非表示でニヤリ感）
      endingBoss = buildBoss3D('👍 君に全部任せた！', '#34d399');
      endingBoss.angerSprite.visible = false;
      endingBoss.root.position.set(2.3, 0, JUDGE_Z + 0.05);
      endingBoss.root.rotation.y = -0.35;
      endingPropsGroup.add(endingBoss.root);

      // 上からドサドサ落ちてくる大量の書類束
      const paperMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
      for (let i = 0; i < 6; i++) {
        const stack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.48), paperMat);
        const colX = i % 2 === 0 ? -0.82 : 0.0;
        const targetY = 0.2 + Math.floor(i / 2) * 0.26 + (i % 2 === 1 ? 1.85 : 0);
        stack.position.set(colX, 6.2 + i * 0.5, JUDGE_Z + 0.1);
        endingPropsGroup.add(stack);
        endingFallingPapers.push({
          mesh: stack,
          targetY,
          delayMs: 220 + i * 190,
          landed: false,
        });
      }

      // 巨大赤ハンコ「業務量 ×200%」
      endingStamp = createEndingBannerSprite(
        '🏅 表彰状：鋼のメンタル',
        '📈 明日の業務量 ×200% 決定！',
        '#f43f5e',
        'rgba(127, 29, 29, 0.94)',
      );
      endingStamp.position.set(0, 6.2, JUDGE_Z - 0.15);
      endingPropsGroup.add(endingStamp);
      return;
    }

    if (ending.id === 'otsubone-endless-lecture') {
      // ED6（ホラーコメディ）: 冷たい青緑の蛍光灯下、PS1粗画質のお局がカメラ目の前ドアップまでジワジワ迫る！
      activeFinishCamPos.set(0, 1.76, 3.65);
      activeFinishCamLook.set(0, 1.74, 0.4);
      endingOtsuboneSecondQuote = false;

      const coldLight = new THREE.PointLight(0x2dd4bf, 4.2, 16);
      coldLight.position.set(0, 2.8, 2.6);
      endingPropsGroup.add(coldLight);

      const underLight = new THREE.PointLight(0xa855f7, 2.6, 12);
      underLight.position.set(0, 1.1, 3.0);
      endingPropsGroup.add(underLight);

      endingOtsubone = buildUncannyOtsubone3D();
      endingOtsubone.root.position.set(0, 0.1, 0.7);
      endingOtsubone.root.rotation.set(0, 0, 0);
      // 上部HUDにセリフが出るため3D吹き出しは非表示にし、不気味な谷の顔を画面中央にドアップで見せる！
      endingOtsubone.speechSprite.visible = false;
      endingPropsGroup.add(endingOtsubone.root);
      return;
    }

    // ED5: 始末書1000枚 — 赤青パトランプ点滅＋上司が腕組み仁王立ち説教＋6本の始末書タワーがニョキニョキ積み上がる！
    activeFinishCamPos.set(2.35, 2.35, -2.85);
    activeFinishCamLook.set(0.15, 1.35, 0.3);
    introDeskGroup.visible = true;
    introDeskGroup.position.set(0, 0, JUDGE_Z);
    for (const b of stressBubbles) b.visible = false;
    introChairGroup.visible = true;
    introChairGroup.position.set(0, 0, JUDGE_Z + 0.08);
    introChairGroup.rotation.set(0, 0, 0);

    endingWarnRed = new THREE.PointLight(0xff1e42, 4.5, 20);
    endingWarnRed.position.set(-2.8, 3.4, 0.4);
    endingPropsGroup.add(endingWarnRed);

    endingWarnBlue = new THREE.PointLight(0x2563eb, 4.5, 20);
    endingWarnBlue.position.set(2.8, 3.4, 0.4);
    endingPropsGroup.add(endingWarnBlue);

    // 腕組み仁王立ちで怒鳴る上司
    endingBoss = buildBoss3D('💢 始末書1000枚だ！！', '#f43f5e');
    endingBoss.root.position.set(1.25, 0, JUDGE_Z - 0.75);
    endingBoss.root.rotation.y = -0.65;
    endingPropsGroup.add(endingBoss.root);

    // 周囲にニョキニョキ積み上がる始末書タワー6本
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xb91c1c,
      emissiveIntensity: 0.5,
    });
    const towerSpots: Array<[number, number, number]> = [
      [-1.15, -0.55, 1.85],
      [1.15, 0.42, 2.05],
      [-0.78, 0.45, 1.45],
      [-0.28, -1.2, 2.3],
      [0.42, -1.15, 2.0],
      [-1.35, 0.15, 1.65],
    ];
    towerSpots.forEach(([tx, tz, height], idx) => {
      const grp = new THREE.Group();
      grp.position.set(tx, 0, JUDGE_Z + tz);
      grp.rotation.y = (tx + tz) * 0.4;
      const stack = new THREE.Mesh(new THREE.BoxGeometry(0.46, height, 0.36), paperMat);
      stack.position.y = height / 2;
      grp.add(stack);

      const band = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.38), bandMat);
      band.position.y = height * 0.68;
      grp.add(band);

      grp.scale.set(1, 0.04, 1);
      endingPropsGroup.add(grp);
      endingApologyTowers.push({ group: grp, delayMs: 120 + idx * 170 });
    });
  };

  const applySeatedPose = (now: number) => {
    salaryman.root.position.set(0, -0.18, JUDGE_Z);
    salaryman.root.rotation.set(0, Math.PI, 0); // デスク（-Z側）の方を向いて座る
    salaryman.pelvis.position.y = 0.76;
    salaryman.torso.rotation.set(0.14 + Math.sin(now * 0.0025) * 0.04, 0, 0);
    salaryman.head.rotation.set(0.04 + Math.sin(now * 0.0025) * 0.04, 0, 0);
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
  };

  applySeatedPose(performance.now());

  const clearFinishTimers = () => {
    for (const id of finishTimeouts) window.clearTimeout(id);
    finishTimeouts = [];
    if (flipCutinTimeout) {
      window.clearTimeout(flipCutinTimeout);
      flipCutinTimeout = 0;
    }
    if (telopTimeout) {
      window.clearTimeout(telopTimeout);
      telopTimeout = 0;
    }
    if (animeCutinTimeout) {
      window.clearTimeout(animeCutinTimeout);
      animeCutinTimeout = 0;
    }
  };

  const clearNotesAndFx = () => {
    for (const n of notes) scene.remove(n.group);
    notes = [];
    for (const lt of launchedTargets) scene.remove(lt.group);
    launchedTargets = [];
    for (const fc of flyingColleagues) scene.remove(fc.group);
    flyingColleagues = [];
    for (const sc of seatedColleagues) sc.seatGroup.visible = true;
    for (const d of debrisList) scene.remove(d.mesh);
    debrisList = [];
    for (const s of shockwaves) scene.remove(s.mesh);
    shockwaves = [];
    trailPoints = [];
    trailCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  };

  const showTelop = (
    tag: string,
    text: string,
    style: TelopStyle = 'gold',
    durationMs = 1550,
    priority = 1,
  ) => {
    const now = performance.now();
    if (priority < telopPriority && now < telopExpiresAtMs) return;

    lastTelopText = `${tag ? `【${tag}】` : ''}${text}`;
    telopPriority = priority;
    telopExpiresAtMs = now + durationMs;

    telopTagEl.textContent = tag;
    telopTagEl.style.display = tag ? 'inline-block' : 'none';
    telopTextEl.textContent = text;
    telopEl.className = `osb3d-telop osb3d-telop-${style}`;

    if (getOptions().reducedMotion) {
      telopEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 140,
        easing: 'ease-out',
      });
    } else {
      telopEl.animate(
        [
          {
            transform:
              'translateX(-50%) translate(-42px, 14px) rotate(-8.5deg) skewX(-12deg) scale(1.14)',
            opacity: 0,
          },
          {
            transform:
              'translateX(-50%) translate(4px, -2px) rotate(-5.2deg) skewX(-5deg) scale(1.03)',
            opacity: 1,
            offset: 0.68,
          },
          {
            transform: 'translateX(-50%) translate(0, 0) rotate(-6deg) skewX(-6deg) scale(1)',
            opacity: 1,
          },
        ],
        { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }

    if (telopTimeout) window.clearTimeout(telopTimeout);
    telopTimeout = window.setTimeout(() => {
      telopEl.classList.add('osb3d-hidden');
      telopPriority = 0;
      telopTimeout = 0;
    }, durationMs);
  };

  const COLLEAGUE_TELOPS = [
    ['悲報', '隣の同僚も巻き添え！！'],
    ['実況', '同僚、ついでに定時退社！！'],
    ['速報', '社内ボーリング状態！！'],
  ] as const;

  const launchNearbyColleagues = (
    targetSide: -1 | 0 | 1,
    launchDir: -1 | 1,
    isTableFlip: boolean,
    speedFactor: number,
    isCenterSwipe = false,
  ): number => {
    const maxLaunch = isCenterSwipe ? 2 : 1;
    let launchedNow = 0;

    // 近く（z: -11 .. +3.5）の席に座っている同僚を優先して巻き込む
    const candidates = seatedColleagues
      .filter((sc) => {
        if (!sc.seatGroup.visible) return false;
        const wz = sc.unit.position.z + sc.localPos.z;
        if (wz < -12.5 || wz > 4.0) return false;
        if (!isCenterSwipe && !isTableFlip && !feverActive && targetSide !== 0 && sc.side !== targetSide) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Math.abs(a.unit.position.z + a.localPos.z - JUDGE_Z) -
          Math.abs(b.unit.position.z + b.localPos.z - JUDGE_Z),
      );

    for (const sc of candidates) {
      if (launchedNow >= maxLaunch) break;
      sc.seatGroup.visible = false;
      const worldPos = new THREE.Vector3(
        sc.localPos.x,
        sc.localPos.y,
        sc.unit.position.z + sc.localPos.z,
      );
      spawnFlyingColleague3D(
        worldPos,
        sc.outfitColor,
        sc.hairColor,
        isTableFlip ? sc.side : launchDir,
        isTableFlip,
        speedFactor,
      );
      colleaguesLaunched += 1;
      launchedNow += 1;
    }

    if (launchedNow > 0) {
      sound.playColleagueLaunch(colleaguesLaunched);
      const [tag, msg] =
        COLLEAGUE_TELOPS[(colleaguesLaunched - 1) % COLLEAGUE_TELOPS.length];
      showTelop(tag, msg, 'cyan', 1350, 2);
    }
    return launchedNow;
  };

  const pushTrailPoint = (x: number, y: number, color: string, width = 10) => {
    if (getOptions().reducedMotion) return;
    trailPoints.push({
      x,
      y,
      lifeMs: 0,
      maxLifeMs: 240,
      color,
      width,
    });
    if (trailPoints.length > 48) {
      trailPoints.splice(0, trailPoints.length - 48);
    }
  };

  const showAnimeCutin = (
    icon: string,
    text: string,
    variant: 'rush' | 'fever' | 'flip',
    durationMs = 520,
  ) => {
    lastCutinText = text;
    animeCutinIconEl.textContent = icon;
    animeCutinTextEl.textContent = text;
    animeCutinEl.className = `osb3d-cutin osb3d-cutin-${variant}`;

    if (getOptions().reducedMotion) {
      animeCutinEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 120,
        easing: 'ease-out',
      });
    } else {
      animeCutinEl.animate(
        [
          { transform: 'translate(-50%, -50%) skewX(-10deg) scale(1.22)', opacity: 0.15 },
          { transform: 'translate(-50%, -50%) skewX(-10deg) scale(1)', opacity: 1, offset: 0.18 },
          { transform: 'translate(-50%, -50%) skewX(-10deg) scale(1.02)', opacity: 1, offset: 0.8 },
          { transform: 'translate(-50%, -50%) skewX(-10deg) scale(0.92)', opacity: 0 },
        ],
        { duration: durationMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
      );
    }

    if (animeCutinTimeout) window.clearTimeout(animeCutinTimeout);
    animeCutinTimeout = window.setTimeout(() => {
      animeCutinEl.classList.add('osb3d-hidden');
      animeCutinTimeout = 0;
    }, durationMs);
  };

  const showTableFlipCutin = () => {
    flipCutinEl.classList.remove('osb3d-hidden');
    if (flipCutinTimeout) window.clearTimeout(flipCutinTimeout);
    if (!getOptions().reducedMotion) {
      flipCutinEl.animate(
        [
          { transform: 'translateX(-50%) scale(1.35) rotate(-4deg)', opacity: 0.2 },
          { transform: 'translateX(-50%) scale(1) rotate(-2deg)', opacity: 1 },
        ],
        { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
    flipCutinTimeout = window.setTimeout(() => {
      flipCutinEl.classList.add('osb3d-hidden');
      flipCutinTimeout = 0;
    }, 620);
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
        maxLifeMs: explosive ? 640 : 460,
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
    side: -1 | 0 | 1 | null;
    isCenter: boolean;
  } => {
    let bestDelta = 9999;
    let bestAbs = Number.POSITIVE_INFINITY;
    let bestId: number | null = null;
    let bestSide: -1 | 0 | 1 | null = null;
    let bestCenter = false;
    for (const n of notes) {
      if (n.resolved) continue;
      const d = n.hitTimeMs - elapsedMs;
      const abs = Math.abs(d);
      if (abs < bestAbs) {
        bestAbs = abs;
        bestDelta = d;
        bestId = n.id;
        bestSide = n.side;
        bestCenter = n.isCenter;
      }
    }
    return { deltaMs: Math.round(bestDelta), noteId: bestId, side: bestSide, isCenter: bestCenter };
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
        destroyedCount,
        maxTierDestroyed,
        tableFlips,
        centerTargetsSmashed,
        colleaguesLaunched,
        lastTelopText,
        lastCutinText,
        inputMode,
        cameraMode:
          subPhase === 'gameover'
            ? 'ending'
            : rushActive
              ? 'side-rush'
              : 'main',
        rushActive,
        rushCompletedCount,
        rushHits,
        rushTargetHits,
        otsubonePhase,
        otsuboneSurvivedCount,
        caughtByOtsubone,
        endingId: currentEnding?.id ?? null,
        endingTitle: currentEnding?.fullTitle ?? null,
        endingAnimPhase,
        endingNextReady,
        unlockedEndingsCount: saveData.unlockedEndings.length,
        unlockedEndings: [...saveData.unlockedEndings],
        feverGauge,
        feverActive,
        feverCount,
        bpm: BPM,
        nearestNoteDeltaMs: nearest.deltaMs,
        nearestNoteId: nearest.noteId,
        nearestNoteSide: nearest.side,
        nearestNoteIsCenter: nearest.isCenter,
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
      // 真ん中大物ターゲット：30秒中にちょうど3回（約8〜9秒ごと）、testMode時は1回（2発目）
      const rushSpec = testMode
        ? nextNoteIndex === 1
          ? { beatIndex: 1, specIdx: 0, hits: 2 }
          : undefined
        : RUSH_BEATS_NORMAL.find((r) => r.beatIndex === nextNoteIndex);
      const isCenter = Boolean(rushSpec);

      let spec: OfficeTargetSpec;
      let side: -1 | 0 | 1;
      let rushRequiredHits = 0;
      if (rushSpec) {
        spec = CENTER_TARGET_SPECS[rushSpec.specIdx % CENTER_TARGET_SPECS.length];
        side = 0;
        rushRequiredHits = rushSpec.hits;
      } else {
        const candidates = TARGET_TIERS[tier];
        spec = candidates[nextNoteIndex % candidates.length];
        const pattern: Array<-1 | 1> = [-1, 1, -1, 1, 1, -1, 1, -1];
        side = pattern[nextNoteIndex % pattern.length];
      }

      const { root: noteGroup, body, hitGlow, labelSprite } = buildOfficeMesh3D(
        spec,
        feverActive,
        isCenter,
      );
      noteGroup.position.set(isCenter ? 0 : side * SIDE_LANE_X, 0, SPAWN_Z);
      body.rotation.y = isCenter ? 0 : side === -1 ? 0.35 : -0.35;
      scene.add(noteGroup);

      notes.push({
        id: nextNoteId++,
        hitTimeMs,
        side,
        isCenter,
        rushRequiredHits,
        spec,
        group: noteGroup,
        bodyGroup: body,
        hitGlow,
        labelSprite,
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
    bottomHintEl.textContent = '🔥 長押しグリグリで両側連続なぎ払い！↑上ドラッグでちゃぶ台返し！';
    salaryman.feverAura.visible = true;
    sound.playFeverTrigger();
    triggerHaptic([30, 30, 60]);
    showAnimeCutin('🔥', '理性リミッター解除！！ FEVER!!', 'fever', 540);
    showTelop(
      '超速報',
      feverCount % 2 === 1
        ? '理性リミッター完全解除！！'
        : '全フロア壊滅モード突入！！',
      'crimson',
      1900,
      3,
    );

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

  interface SmashAction {
    kind: 'tap' | 'swipe' | 'table-flip' | 'fever-scrub';
    dir: -1 | 0 | 1;
    speed: number;
    mode: InputMode;
    silentMiss?: boolean;
    fromBuffer?: boolean;
  }

  let pendingBufferedAction: { action: SmashAction; expiresAtMs: number } | null = null;

  const startOtsuboneWarn = () => {
    otsubonePhase = 'warn';
    otsuboneTimerMs = otsuboneWarnDurationMs;
    pendingBufferedAction = null;

    // 通路脇（右側）に3Dお局が出現、最初は後ろを向いており、首だけギギギと180度こちらへ回り始める！
    otsubone.root.visible = true;
    otsubone.root.position.set(1.38, 0, JUDGE_Z - 2.35);
    otsubone.root.rotation.set(0, Math.PI, 0);
    otsubone.head.rotation.set(0, 0, 0);
    otsubone.leftArm.rotation.set(0.1, 0, 0.12);
    otsubone.rightArm.rotation.set(0.1, 0, -0.12);
    otsubone.setSpeech('👁️ ギギギ…', '#c084fc');
    otsubone.speechSprite.position.set(0, 2.35, 0);
    otsubone.speechSprite.scale.set(1.38, 0.34, 1);

    otsuboneBannerEl.textContent = '👁️ 【警告】お局がこっちを向く…！';
    otsuboneBannerEl.className = 'osb3d-otsubone-banner osb3d-otsubone-warn';
    horrorVignetteEl.classList.add('osb3d-hidden');

    sound.playOtsuboneWarn();
    syncHudAndState();
  };

  const enterOtsuboneWatching = () => {
    otsubonePhase = 'watching';
    otsuboneTimerMs = otsuboneWatchDurationMs;
    pendingBufferedAction = null;

    otsubone.head.rotation.set(0, Math.PI, 0);
    otsubone.setSpeech('👁️ 見てるわよ…', '#f43f5e');
    otsubone.speechSprite.position.set(0, 2.35, 0);
    otsubone.speechSprite.scale.set(1.38, 0.34, 1);
    otsuboneBannerEl.textContent = '👁️ 監視中！！動くな！！（手を止めろ）';
    otsuboneBannerEl.className = 'osb3d-otsubone-banner osb3d-otsubone-watching';
    horrorVignetteEl.classList.remove('osb3d-hidden');
    syncHudAndState();
  };

  const finishOtsuboneSafe = () => {
    otsubonePhase = 'safe';
    otsuboneSurvivedCount += 1;
    otsubone.root.visible = false;
    otsuboneBannerEl.classList.add('osb3d-hidden');
    horrorVignetteEl.classList.add('osb3d-hidden');

    score += 150_000;
    if (!feverActive) {
      feverGauge = Math.min(100, feverGauge + 20);
      if (feverGauge >= 100) activateFever();
    }
    sound.playOtsuboneSafe();
    showTelop('セーフ', '反動キチゲ +20% ＆ ボーナス!!', 'cyan', 1500, 3);
    playHitFeedback150ms('💨 お局回避!! +20%', '#38bdf8', 150_000, true);
    otsubonePhase = 'none';
    syncHudAndState();
  };

  const triggerOtsuboneCaught = () => {
    if (caughtByOtsubone || phase !== 'playing') return;
    caughtByOtsubone = true;
    otsubonePhase = 'caught';
    otsubone.root.visible = false;
    otsuboneBannerEl.classList.add('osb3d-hidden');
    horrorVignetteEl.classList.add('osb3d-hidden');
    sound.playOtsuboneCaught();
    triggerHaptic([50, 40, 80]);
    finishRound();
  };

  const updateRushUi = () => {
    rushCountEl.textContent = `⚡ スワイプ連打！ ${rushHits} / ${rushTargetHits}`;
    const ratio = Math.max(0, Math.min(1, rushRemainingMs / Math.max(1, rushTotalMs)));
    rushFillEl.style.width = `${(ratio * 100).toFixed(1)}%`;
  };

  const enterSideRush = (note: BeatNote3D) => {
    rushActive = true;
    rushNote = note;
    rushHits = 0;
    rushTargetHits = Math.max(2, note.rushRequiredHits || 3);
    rushUsedTableFlip = false;
    rushTotalMs = testMode ? TEST_RUSH_DURATION_MS : RUSH_DURATION_MS;
    rushRemainingMs = rushTotalMs;
    rushPropRecoilMs = 0;
    rushPunchMs = 0;
    pendingBufferedAction = null;

    // 2カメ横アングルで見やすい対峙位置へスナップ（左に主人公 z=+0.5、右に巨大備品 z=-1.45）
    note.group.position.set(0, 0, JUDGE_Z - 1.95);
    note.bodyGroup.rotation.set(0, 0, 0);
    note.hitGlow.visible = false;
    // ラッシュパネルと重ならないよう3Dラベルスプライトを一時非表示にし、パネル内に備品名を表示
    note.labelSprite.visible = false;

    // 2カメ（+X側）の視界を遮る全オブジェクト（右窓壁・右柱・ポスター・右照明・右デスク島・他ノート・飛翔同僚）を完全非表示
    for (const obj of rightSideOccluders) obj.visible = false;
    for (const other of notes) {
      if (other.id !== note.id) other.group.visible = false;
    }
    for (const fc of flyingColleagues) fc.group.visible = false;
    const rushKicker = rushHudEl.querySelector<HTMLElement>('.osb3d-rush-kicker');
    if (rushKicker) {
      rushKicker.textContent = `🎬 2CAM SLOW-MO RUSH!! — ${note.spec.icon} ${note.spec.label}`;
    }
    centerSwipePromptEl.classList.add('osb3d-hidden');
    centerFxEl.classList.add('osb3d-hidden');
    bottomHintEl.classList.add('osb3d-hidden');
    rushHudEl.classList.remove('osb3d-hidden');
    updateRushUi();

    sound.playRushStart();
    showAnimeCutin('💢', 'どけェェェ！！ 2CAM RUSH!!', 'rush', 520);
    if (!getOptions().reducedMotion) {
      fovPunch = 4.5;
      spawnShockwave3D(0, 0.3, JUDGE_Z - 1.95, 0xfacc15, 3.6, 420);
    }
    syncHudAndState();
  };

  const exitSideRushCleanup = () => {
    rushActive = false;
    rushNote = null;
    rushRemainingMs = 0;
    rushHudEl.classList.add('osb3d-hidden');
    for (const obj of rightSideOccluders) obj.visible = true;
    for (const n of notes) n.group.visible = true;
    for (const fc of flyingColleagues) fc.group.visible = true;
    if (subPhase === 'walking') {
      centerFxEl.classList.remove('osb3d-hidden');
      bottomHintEl.classList.remove('osb3d-hidden');
    }
  };

  const exitSideRushNoHit = () => {
    // 無操作時は破壊せずスッと1カメへ戻る（隠しED4「逆に昇進」を壊さない！）
    if (rushNote) {
      rushNote.resolved = true;
      scene.remove(rushNote.group);
      notes = notes.filter((n) => n.id !== rushNote!.id);
    }
    exitSideRushCleanup();
    registerMiss('スルー MISS');
    syncHudAndState();
  };

  const finishSideRush = (fullClear: boolean) => {
    if (!rushNote) {
      exitSideRushCleanup();
      return;
    }
    const target = rushNote;
    const spec = target.spec;
    const hitPos = target.group.position.clone();
    const isFlipFinish = rushUsedTableFlip;

    target.resolved = true;
    const flyingBody = target.bodyGroup;
    target.group.remove(flyingBody);
    flyingBody.position.copy(hitPos);
    scene.add(flyingBody);
    scene.remove(target.group);
    notes = notes.filter((n) => n.id !== target.id);

    exitSideRushCleanup();

    const launchDir: -1 | 1 = rushCompletedCount % 2 === 0 ? 1 : -1;
    if (isFlipFinish) {
      launchedTargets.push({
        group: flyingBody,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3, 18.5, -6.5),
        spin: new THREE.Vector3(-18, 6, launchDir * 9),
        lifeMs: 0,
        maxLifeMs: 380,
        primaryColor: spec.primaryColor,
        accentColor: 0xfacc15,
        isTableFlip: true,
      });
    } else {
      launchedTargets.push({
        group: flyingBody,
        vel: new THREE.Vector3(launchDir * 19, 7.2, -9.5),
        spin: new THREE.Vector3(-8, launchDir * 14, -launchDir * 16),
        lifeMs: 0,
        maxLifeMs: 300,
        primaryColor: spec.primaryColor,
        accentColor: 0xfacc15,
        isTableFlip: false,
      });
    }

    rushCompletedCount += 1;
    centerTargetsSmashed += 1;
    combo += 1;
    destroyedCount += 1;
    if (spec.tier > maxTierDestroyed) maxTierDestroyed = spec.tier;
    if (combo > maxCombo) maxCombo = combo;
    perfects += 1;
    if (isFlipFinish) tableFlips += 1;

    const comboMult = 1 + Math.min(combo, 30) * 0.08;
    const feverMult = feverActive ? 2.5 : 1;
    const rushMult = isFlipFinish ? 2.2 : fullClear ? 2.0 : 1.5;
    const gainedYen = Math.round(spec.baseYen * 2 * comboMult * feverMult * rushMult);
    score += gainedYen;

    if (!feverActive) {
      feverGauge = Math.min(100, feverGauge + (fullClear ? 26 : 16));
      if (feverGauge >= 100) activateFever();
    }

    if (isFlipFinish) {
      sound.playTableFlip(feverActive);
      showTableFlipCutin();
      showAnimeCutin('💥', '超・ちゃぶ台返し炸裂！！', 'flip', 540);
      tableFlipAnimMs = 320;
      showTelop('超神業', '2カメ超ちゃぶ台返しフィニッシュ！！', 'gold', 1550, 3);
    } else {
      sound.playOfficeSmash(spec.tier, combo, true, true);
      showTelop('大爆発', 'スロー連打ラッシュ完全粉砕！！', 'gold', 1550, 3);
    }
    triggerHaptic([24, 24, 40]);

    launchNearbyColleagues(0, launchDir, isFlipFinish, 1.8, true);
    spawnShatterDebris3D(
      hitPos.x,
      hitPos.y,
      hitPos.z,
      spec.primaryColor,
      0xfacc15,
      14,
      true,
      isFlipFinish ? 0 : launchDir * 1.4,
    );
    spawnShockwave3D(hitPos.x, 0.25, hitPos.z, 0xfacc15, 5.4, 520);

    if (!getOptions().reducedMotion) {
      camShakeMs = 240;
      camShakeIntensity = 0.24;
      fovPunch = 7.5;
    }

    playHitFeedback150ms(
      isFlipFinish ? '💥 超ちゃぶ台フィニッシュ!! ×2.2' : '⚡ RUSH FINISH!! ×2.0',
      '#facc15',
      gainedYen,
      true,
    );
    syncHudAndState();
  };

  const registerRushHit = (isTableFlip: boolean, dir: -1 | 0 | 1, mode: InputMode) => {
    if (!rushActive || !rushNote) return;
    inputMode = mode;
    rushHits += 1;
    if (isTableFlip) rushUsedTableFlip = true;
    rushPropRecoilMs = 150;
    rushPunchMs = 160;
    rushPunchUpper = isTableFlip;
    rushPunchSide = dir !== 0 ? dir : rushHits % 2 === 0 ? 1 : -1;

    sound.playOfficeSmash(rushNote.spec.tier, combo + rushHits, true, feverActive);
    triggerHaptic(14);
    updateRushUi();

    if (!getOptions().reducedMotion) {
      rushCountAnim?.cancel();
      rushCountAnim = rushCountEl.animate(
        [{ transform: 'scale(1.26)' }, { transform: 'scale(1)' }],
        { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
      camShakeMs = 85;
      camShakeIntensity = 0.1;
      spawnShatterDebris3D(
        0,
        1.1,
        JUDGE_Z - 1.95,
        rushNote.spec.primaryColor,
        0xfacc15,
        4,
        false,
        rushPunchSide * 0.6,
      );
    }

    if (rushHits >= rushTargetHits) {
      finishSideRush(true);
    } else {
      syncHudAndState();
    }
  };

  const trySmash = (action: SmashAction): boolean => {
    // お局の監視中に動いた → 即現行犯逮捕＆ED6！
    if (otsubonePhase === 'watching') {
      triggerOtsuboneCaught();
      return false;
    }

    // 2カメ・スローラッシュ中はスワイプ／上フリック入力をすべて連打ヒットへルーティング！
    if (rushActive) {
      if (action.kind !== 'tap') {
        registerRushHit(action.kind === 'table-flip', action.dir, action.mode);
        return true;
      }
      return false;
    }

    inputMode = action.mode;

    let nearest: BeatNote3D | null = null;
    let nearestAbsDelta = Number.POSITIVE_INFINITY;

    for (const n of notes) {
      // 真ん中大物（isCenter）は1カメ通常判定の対象外とし、100% 2カメ横アングル・ラッシュへ導く！
      if (n.resolved || n.isCenter) continue;
      const absDelta = Math.abs(n.hitTimeMs - elapsedMs);
      if (absDelta < nearestAbsDelta) {
        nearestAbsDelta = absDelta;
        nearest = n;
      }
    }

    const perfectWindow = feverActive ? FEVER_PERFECT_WINDOW_MS : PERFECT_WINDOW_MS;
    const hitWindow =
      action.kind === 'fever-scrub'
        ? FEVER_SCRUB_WINDOW_MS
        : action.kind === 'table-flip'
          ? TABLE_FLIP_WINDOW_MS
          : GOOD_WINDOW_MS;

    if (!nearest || nearestAbsDelta > hitWindow) {
      // 150ms先行入力バッファ：対象がもうすぐウィンドウに入るなら入力を保持して吸い付かせる！
      if (
        !action.fromBuffer &&
        nearest &&
        nearest.hitTimeMs - elapsedMs > 0 &&
        nearest.hitTimeMs - elapsedMs <= hitWindow + INPUT_BUFFER_MS + 90
      ) {
        pendingBufferedAction = {
          action: { ...action, fromBuffer: true },
          expiresAtMs: performance.now() + INPUT_BUFFER_MS,
        };
        return false;
      }
      if (!action.silentMiss) {
        registerMiss('空振り MISS');
        syncHudAndState();
      }
      return false;
    }

    pendingBufferedAction = null;

    const isCenterTarget = nearest.isCenter;
    const isTableFlip = action.kind === 'table-flip';
    const isSwipeAction =
      action.kind === 'swipe' || action.kind === 'table-flip' || action.kind === 'fever-scrub';
    const isCenterSwipe = isCenterTarget && isSwipeAction;
    const isCenterTap = isCenterTarget && action.kind === 'tap';
    const isPerfect = nearestAbsDelta <= perfectWindow || isTableFlip || isCenterSwipe;
    const hitPos = nearest.group.position.clone();
    const spec = nearest.spec;
    const side = nearest.side;

    // 払った方向（真ん中ターゲットのタップ時は交互に左右へ飛ばす）
    const launchDir: -1 | 1 =
      action.dir !== 0 ? action.dir : side !== 0 ? side : destroyedCount % 2 === 0 ? 1 : -1;
    const directionMatch = action.dir !== 0 && side !== 0 && action.dir === side;
    const speedFactor = Math.max(0.7, Math.min(2.4, action.speed));

    nearest.resolved = true;
    // 3D本体をシーンへ切り出して、払った方向／天井方向へ物理吹っ飛びさせる！
    const flyingBody = nearest.bodyGroup;
    nearest.group.remove(flyingBody);
    flyingBody.position.copy(hitPos);
    scene.add(flyingBody);
    scene.remove(nearest.group);
    notes = notes.filter((n) => n.id !== nearest!.id);

    if (isTableFlip) {
      launchedTargets.push({
        group: flyingBody,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 3.2,
          16.5 + speedFactor * 4.4,
          -4.8,
        ),
        spin: new THREE.Vector3(-16, (Math.random() - 0.5) * 10, launchDir * 8),
        lifeMs: 0,
        maxLifeMs: 360,
        primaryColor: spec.primaryColor,
        accentColor: 0xfacc15,
        isTableFlip: true,
      });
    } else {
      const lateralBoost = isCenterSwipe ? 1.35 : 1.0;
      launchedTargets.push({
        group: flyingBody,
        vel: new THREE.Vector3(
          launchDir * (14.5 + speedFactor * 7.5) * lateralBoost,
          (isCenterSwipe ? 5.8 : 4.2) + speedFactor * 2.1,
          -2.8,
        ),
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          launchDir * 12,
          -launchDir * 14,
        ),
        lifeMs: 0,
        maxLifeMs: isCenterSwipe ? 260 : 220,
        primaryColor: spec.primaryColor,
        accentColor: feverActive || isCenterSwipe ? 0xfacc15 : spec.accentColor,
        isTableFlip: false,
      });
    }

    combo += 1;
    destroyedCount += 1;
    if (spec.tier > maxTierDestroyed) maxTierDestroyed = spec.tier;
    if (combo > maxCombo) maxCombo = combo;
    if (isPerfect) perfects += 1;
    else goods += 1;
    if (isTableFlip) tableFlips += 1;
    if (isCenterSwipe) centerTargetsSmashed += 1;

    const judgeMult = isPerfect ? 2 : 1;
    const comboMult = 1 + Math.min(combo, 30) * 0.08;
    const feverMult = feverActive ? 2.5 : 1;
    const isHeavyProp = spec.tier >= 2;
    const actionMult =
      isCenterTarget && isTableFlip
        ? 2.0
        : isCenterSwipe
          ? 1.8
          : isTableFlip
            ? isHeavyProp || feverActive
              ? 1.75
              : 1.45
            : directionMatch
              ? 1.2
              : 1.0;
    const gainedYen = Math.round(
      spec.baseYen * judgeMult * comboMult * feverMult * actionMult,
    );
    score += gainedYen;

    if (!feverActive) {
      feverGauge = Math.min(
        100,
        feverGauge + (isCenterSwipe ? 20 : isTableFlip ? 18 : isPerfect ? 14 : 8),
      );
      if (feverGauge >= 100) activateFever();
    }

    if (isTableFlip) {
      sound.playTableFlip(feverActive);
      triggerHaptic([18, 20, 28]);
      showTableFlipCutin();
      tableFlipAnimMs = 300;
      smashSwingMs = 0;
      showTelop(
        isCenterTarget ? '超神業' : '神業',
        isCenterTarget
          ? '正面の大物を天井へぶち抜いた！！'
          : tableFlips % 2 === 1
            ? '伝統芸能・ちゃぶ台返し炸裂！！'
            : '机が天井を突き破った！！',
        'gold',
        1550,
        3,
      );
    } else {
      sound.playOfficeSmash(spec.tier, combo, isPerfect, feverActive);
      triggerHaptic(isCenterSwipe ? 24 : isPerfect ? 16 : 8);
      smashSwingSide = launchDir;
      smashSwingMs = 220;
      salaryman.smashArc.rotation.z =
        launchDir === -1 ? Math.PI * 0.55 : -Math.PI * 0.35;
      (salaryman.smashArc.material as THREE.MeshBasicMaterial).color.setHex(
        isCenterSwipe || feverActive ? 0xfacc15 : directionMatch ? 0xf43f5e : 0x38bdf8,
      );
      (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0.92;
      if (isCenterSwipe) {
        showTelop('大爆発', '正面バリケードを豪快スワイプ粉砕！！', 'gold', 1500, 3);
      }
    }

    // ここぞの節目（真ん中大物スワイプ・ちゃぶ台返し・5コンボ節目・FEVER中）で同僚をスッキリ巻き込む！
    const shouldLaunchColleague =
      isCenterSwipe || isTableFlip || feverActive || (combo >= 5 && combo % 5 === 0);
    if (shouldLaunchColleague) {
      launchNearbyColleagues(
        side,
        launchDir,
        isTableFlip,
        speedFactor,
        isCenterSwipe,
      );
    }

    // 初撃の破片＆ショックウェーブ（破片数を引き算して視界をクリアに保つ）
    spawnShatterDebris3D(
      hitPos.x,
      hitPos.y,
      hitPos.z,
      spec.primaryColor,
      feverActive || isTableFlip || isCenterSwipe ? 0xfacc15 : spec.accentColor,
      isCenterSwipe ? 13 : isTableFlip ? 11 : feverActive ? 9 : isPerfect ? 7 : 5,
      feverActive || isPerfect || isTableFlip || isCenterSwipe,
      isTableFlip ? 0 : launchDir * (1 + speedFactor * 0.45),
    );
    spawnShockwave3D(
      hitPos.x,
      0.16,
      hitPos.z,
      isTableFlip || isCenterSwipe
        ? 0xfacc15
        : feverActive
          ? 0xfacc15
          : isPerfect
            ? 0xf43f5e
            : spec.accentColor,
      isCenterSwipe ? 5.2 : isTableFlip ? 4.8 : feverActive ? 4.2 : isPerfect ? 3.4 : 2.5,
    );

    if (!getOptions().reducedMotion) {
      camShakeMs = isCenterSwipe || isTableFlip ? 220 : feverActive ? 150 : isPerfect ? 110 : 70;
      camShakeIntensity = isCenterSwipe || isTableFlip ? 0.25 : feverActive ? 0.2 : isPerfect ? 0.13 : 0.07;
      fovPunch = isCenterSwipe || isTableFlip ? 7.2 : feverActive ? 5.5 : isPerfect ? 3.8 : 2.0;
    }

    const labelText = isCenterTap
      ? '💡 真ん中はスワイプで大爆発！'
      : isCenterTarget && isTableFlip
        ? '💥 超ちゃぶ台返し!! ×2.0'
        : isCenterSwipe
          ? '⚡ CENTER SMASH!! ×1.8'
          : isTableFlip
            ? '💥 ちゃぶ台返し!! ×1.7'
            : action.kind === 'fever-scrub'
              ? '🔥 連続なぎ払い!!'
              : directionMatch && isPerfect
                ? '⚡ SUPER SMASH! ×1.2'
                : feverActive
                  ? '🔥 FEVER SMASH!!'
                  : isPerfect
                    ? 'PERFECT!! ×2'
                    : 'GOOD!';
    const colorHex = isCenterTap
      ? '#fde047'
      : isCenterSwipe || isTableFlip
        ? '#facc15'
        : directionMatch
          ? '#f472b6'
          : feverActive
            ? '#fef08a'
            : isPerfect
              ? '#fb7185'
              : '#38bdf8';
    playHitFeedback150ms(labelText, colorHex, gainedYen, isPerfect);

    if (combo >= 5 && combo % 5 === 0) {
      playComboMilestone600ms(combo);
      showTelop(
        `${combo}連撃`,
        combo >= 15 ? 'もう誰も止められない！！' : '残業拒否パワー解放！！',
        'crimson',
        1450,
        2,
      );
    }

    syncHudAndState();
    return true;
  };

  let pendingShareInfo: {
    ending: OfficeEndingSpec;
    rate: number;
    titleName: string;
    unlockedCount: number;
  } | null = null;

  const revealEndingResult = () => {
    if (endingAnimPhase === 'result' || !pendingShareInfo) return;
    endingAnimPhase = 'result';
    endingNextReady = false;
    gameOverAtMs = performance.now();
    endingCutsceneHudEl.classList.add('osb3d-hidden');
    endingNextWrapEl.classList.add('osb3d-hidden');
    telopEl.classList.add('osb3d-hidden');
    overOverlay.classList.remove('osb3d-hidden');
    playFinishCelebration1300ms();

    const { ending, rate, titleName, unlockedCount } = pendingShareInfo;
    const customShareText = `【OFFICE SMASH BEAT 3D】${ending.icon}【${ending.code} ${ending.shortTitle}】達成！（ED図鑑 ${unlockedCount}/${OFFICE_ENDINGS.length}）30秒で3Dオフィスを${formatYen(score)}破壊・壊滅率${rate}%・ちゃぶ台返し${tableFlips}回！ #OfficeSmashBeat #AIGameFactory`;

    showShareOverlay({
      gameId: GAME_ID,
      gameTitle: 'OFFICE SMASH BEAT 3D',
      score,
      cleared: true,
      extraText: `${ending.code} ${ending.shortTitle}・壊滅率${rate}%`,
      customShareText,
      onShareClick: (channel) => {
        telemetry.track('share_click', {
          channel,
          score,
          destructionRate: rate,
          titleName,
          endingId: ending.id,
          unlockedEndingsCount: unlockedCount,
        });
      },
    });
    syncHudAndState();
  };

  const finishRound = () => {
    phase = 'gameover';
    subPhase = 'gameover';
    endingAnimPhase = 'cutscene';
    endingNextReady = false;
    endingStartedAtMs = performance.now();
    cleared = true;
    gameOverAtMs = endingStartedAtMs;
    hideShareOverlay();
    overOverlay.classList.add('osb3d-hidden');
    endingNextWrapEl.classList.add('osb3d-hidden');
    hudEl.classList.add('osb3d-hidden');
    feverBannerEl.classList.add('osb3d-hidden');
    flipCutinEl.classList.add('osb3d-hidden');
    animeCutinEl.classList.add('osb3d-hidden');
    otsuboneBannerEl.classList.add('osb3d-hidden');
    horrorVignetteEl.classList.add('osb3d-hidden');
    otsubone.root.visible = false;
    centerSwipePromptEl.classList.add('osb3d-hidden');
    rushHudEl.classList.add('osb3d-hidden');
    for (const obj of rightSideOccluders) obj.visible = true;
    rushActive = false;
    rushNote = null;
    centerFxEl.classList.add('osb3d-hidden');
    bottomHintEl.classList.add('osb3d-hidden');
    salaryman.feverAura.visible = false;
    (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0;

    for (const n of notes) scene.remove(n.group);
    notes = [];
    for (const lt of launchedTargets) scene.remove(lt.group);
    launchedTargets = [];

    const rate = getDestructionRate();
    const titleName = getTitleForYen(score);
    const isNewBest = score > saveData.bestYen;

    // 全6種エンディング分岐判定＆図鑑永続保存
    const ending = determineOfficeEnding({
      score,
      destructionRate: rate,
      maxCombo,
      destroyedCount,
      tableFlips,
      feverCount,
      maxTierDestroyed,
      caughtByOtsubone,
    });
    currentEnding = ending;
    const newlyUnlocked = !saveData.unlockedEndings.includes(ending.id);
    if (newlyUnlocked) {
      saveData.unlockedEndings = [...saveData.unlockedEndings, ending.id];
    }

    saveData.plays += 1;
    saveData.totalDestroyedYen += score;
    if (isNewBest) saveData.bestYen = score;
    if (maxCombo > saveData.bestMaxCombo) saveData.bestMaxCombo = maxCombo;
    writeGameSave(GAME_ID, SAVE_VERSION, saveData);
    refreshTitleBest();

    // エンディング専用3Dカットシーン構築＆SE再生
    setupEndingScene3D(ending);

    cutscenePillTextEl.textContent = `${ending.icon} ${ending.code} ${ending.shortTitle}!!${newlyUnlocked ? ' ✨NEW!' : ''}`;
    cutscenePillEl.style.setProperty('--ed-accent', ending.accentHex);
    cutsceneQuoteEl.style.setProperty('--ed-accent', ending.accentHex);
    cutsceneQuoteTextEl.textContent = getEndingCutsceneQuote(ending.id);
    endingCutsceneHudEl.classList.remove('osb3d-hidden');
    if (getOptions().reducedMotion) {
      endingCutsceneHudEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 160,
        easing: 'ease-out',
      });
    } else {
      cutscenePillEl.animate(
        [
          { transform: 'translate(-44px, -10px) rotate(-9deg) skewX(-14deg) scale(1.12)', opacity: 0 },
          { transform: 'translate(3px, 1px) rotate(-5.4deg) skewX(-7deg) scale(1.02)', opacity: 1, offset: 0.72 },
          { transform: 'translate(0, 0) rotate(-6deg) skewX(-8deg) scale(1)', opacity: 1 },
        ],
        { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
      cutsceneQuoteEl.animate(
        [
          { transform: 'translate(44px, -6px) rotate(-7.5deg) skewX(-11deg) scale(1.08)', opacity: 0 },
          { transform: 'translate(-3px, 1px) rotate(-4deg) skewX(-5deg) scale(1.02)', opacity: 1, offset: 0.74 },
          { transform: 'translate(0, 0) rotate(-4.5deg) skewX(-6deg) scale(1)', opacity: 1 },
        ],
        { duration: 290, delay: 70, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
      );
    }

    endingPillEl.textContent = `${ending.icon} ${ending.fullTitle}${newlyUnlocked ? ' ✨NEW!' : ''}`;
    endingPillEl.style.borderColor = ending.accentHex;
    endingPillEl.style.color = ending.accentHex;
    overHeadingEl.textContent = ending.headline;
    endingStoryEl.textContent = ending.story;
    overYenEl.textContent = formatYen(score);
    overTitleBadgeEl.textContent = `称号：${titleName}`;
    overStatsEl.innerHTML = [
      `壊滅率：<strong>${rate}%</strong>${isNewBest ? ' ✨NEW BEST!' : ''}　破壊数：<strong>${destroyedCount}件</strong>`,
      `最大コンボ：<strong>${maxCombo}</strong>　ちゃぶ台返し：<strong>${tableFlips}回</strong>`,
      `巻き込んだ同僚：<strong>${colleaguesLaunched}人</strong>　FEVER：<strong>${feverCount}回</strong>`,
    ].join('<br/>');
    resultDexEl.innerHTML = renderEndingDexHtml(
      saveData.unlockedEndings,
      ending.id,
      newlyUnlocked,
    );

    const unlockedCount = saveData.unlockedEndings.length;
    pendingShareInfo = { ending, rate, titleName, unlockedCount };

    const endingTelops: Record<OfficeEndingId, [string, string, TelopStyle]> = {
      'legendary-clockout': ['実況', '上司、定時の空へ打ち上げ──', 'gold'],
      'new-ceo': ['速報', '株主総会、まさかの満場一致！！', 'gold'],
      'space-table-flip': ['速報', '上司、成層圏へ── 宇宙定時退社！！', 'cyan'],
      'iron-mental-promotion': ['悲報', '明日の仕事が2倍になりました', 'news'],
      'apology-letters-1000': ['緊急', '始末書タワー建設・残業確定！！', 'crimson'],
      'otsubone-endless-lecture': ['ホラー', 'お局に見つかり給湯室3時間確定…', 'crimson'],
    };
    const [eTag, eMsg, eStyle] = endingTelops[ending.id];
    showTelop(eTag, eMsg, eStyle, Math.max(900, endingNextDelayMs - 100), 3);

    if (
      ending.id === 'legendary-clockout' ||
      ending.id === 'new-ceo' ||
      ending.id === 'space-table-flip'
    ) {
      sound.playBossLaunch();
      if (!getOptions().reducedMotion) {
        camShakeMs = 240;
        camShakeIntensity = 0.2;
        spawnShockwave3D(0, 0.35, -1.4, 0xfacc15, 5.2, 540);
      }
    }
    sound.playEndingSting(ending.id);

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
      tableFlips,
      destroyedCount,
      endingId: ending.id,
      unlockedEndingsCount: unlockedCount,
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
    bottomHintEl.textContent = '👆 左右はタップ！真ん中大物は2カメ・スロー中にスワイプ連打！';
    bottomHintEl.classList.remove('osb3d-hidden');

    salaryman.root.position.set(0, 0, JUDGE_Z);
    salaryman.root.rotation.set(0, Math.PI, 0); // 通路の奥(-Z)を向いて歩く
    salaryman.pelvis.position.y = 0.85;
    salaryman.torso.rotation.set(0, 0, 0);
    salaryman.head.rotation.set(0, 0, 0);
    salaryman.setMadFace(true);

    spawnUpcomingNotes();
    showTelop('注釈', '※このオフィスはフィクションです', 'news', 1500, 2);
    syncHudAndState();
  };

  const startRound = (isRetry: boolean) => {
    clearFinishTimers();
    clearNotesAndFx();
    clearEndingProps();
    hideShareOverlay();

    if (isRetry) {
      retryCount += 1;
      telemetry.track('retry', { retryCount });
    }

    phase = 'playing';
    subPhase = 'intro';
    endingAnimPhase = 'none';
    endingNextReady = false;
    pendingShareInfo = null;
    introStartedAtMs = performance.now();
    score = 0;
    elapsedMs = 0;
    cleared = false;
    combo = 0;
    maxCombo = 0;
    perfects = 0;
    goods = 0;
    misses = 0;
    destroyedCount = 0;
    maxTierDestroyed = -1;
    tableFlips = 0;
    centerTargetsSmashed = 0;
    colleaguesLaunched = 0;
    rushActive = false;
    rushNote = null;
    rushHits = 0;
    rushTargetHits = 0;
    rushCompletedCount = 0;
    rushRemainingMs = 0;
    rushUsedTableFlip = false;
    otsubonePhase = 'none';
    otsuboneNextIndex = 0;
    otsuboneTimerMs = 0;
    otsuboneSurvivedCount = 0;
    caughtByOtsubone = false;
    otsubone.root.visible = false;
    salaryman.setMadFace(false);
    pendingBufferedAction = null;
    lastTelopText = '';
    lastCutinText = '';
    telopPriority = 0;
    telopExpiresAtMs = 0;
    finalSpurtTelopShown = false;
    inputMode = 'idle';
    currentEnding = null;
    feverGauge = 0;
    feverActive = false;
    feverRemainingMs = 0;
    feverCount = 0;
    nextBeatIndex = 0;
    nextNoteIndex = 0;
    smashSwingSide = 0;
    smashSwingMs = 0;
    tableFlipAnimMs = 0;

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
    endingCutsceneHudEl.classList.add('osb3d-hidden');
    endingNextWrapEl.classList.add('osb3d-hidden');
    feverBannerEl.classList.add('osb3d-hidden');
    flipCutinEl.classList.add('osb3d-hidden');
    animeCutinEl.classList.add('osb3d-hidden');
    otsuboneBannerEl.classList.add('osb3d-hidden');
    horrorVignetteEl.classList.add('osb3d-hidden');
    centerSwipePromptEl.classList.add('osb3d-hidden');
    rushHudEl.classList.add('osb3d-hidden');
    for (const obj of rightSideOccluders) obj.visible = true;
    hudEl.classList.add('osb3d-hidden');
    centerFxEl.classList.add('osb3d-hidden');
    bottomHintEl.classList.add('osb3d-hidden');
    introCutinEl.classList.remove('osb3d-hidden');
    telopEl.classList.add('osb3d-hidden');
    showTelop('緊急速報', '限界社会人、ついにキレる！！', 'crimson', 1650, 3);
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
      if (endingAnimPhase === 'cutscene') {
        if (endingNextReady) {
          revealEndingResult();
        }
        return;
      }
      const cooldownMs = testMode ? 0 : 280;
      if (performance.now() - gameOverAtMs < cooldownMs) return;
      startRound(true);
      return;
    }
    if (subPhase === 'intro') {
      return;
    }
    trySmash({ kind: 'tap', dir: 0, speed: 1.2, mode: 'keyboard' });
  };

  // ---------------------------------------------------------------------------
  // 入力バインド（Pointer Events ドラッグ／スワイプ統一 ＋ キーボード補助）
  // ---------------------------------------------------------------------------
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

  endingNextBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  endingNextBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    revealEndingResult();
  });

  let pointerActive = false;
  let activePointerId = -1;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragLastX = 0;
  let dragLastY = 0;
  let dragStartMs = 0;
  let dragFiredCount = 0;
  let lastSwipeDir: -1 | 0 | 1 = 0;
  let lastSwipeAtMs = 0;
  let feverScrubDist = 0;

  const onStagePointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;
    sound.unlock();

    if (phase === 'title') {
      handlePrimaryAction();
      return;
    }
    if (phase === 'gameover') {
      // エンディング鑑賞中は誤タップによる自動遷移を防ぎ、明示ボタン「▶ 結果・スコアを見る」で進行する
      if (endingAnimPhase === 'result') {
        handlePrimaryAction();
      }
      return;
    }
    if (subPhase !== 'walking') return;
    if (otsubonePhase === 'watching') {
      triggerOtsuboneCaught();
      return;
    }

    pointerActive = true;
    activePointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    dragStartMs = performance.now();
    dragFiredCount = 0;
    lastSwipeDir = 0;
    feverScrubDist = 0;

    try {
      stageEl.setPointerCapture(e.pointerId);
    } catch {
      // synthetic pointer events may not support capture
    }
    pushTrailPoint(e.clientX, e.clientY, feverActive ? '#facc15' : '#38bdf8', 11);
  };

  const onStagePointerMove = (e: PointerEvent) => {
    if (!pointerActive || e.pointerId !== activePointerId) return;
    if (subPhase !== 'walking') return;

    const now = performance.now();
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    const stepDx = e.clientX - dragLastX;
    const stepDy = e.clientY - dragLastY;
    const stepDist = Math.hypot(stepDx, stepDy);

    if (otsubonePhase === 'watching' && stepDist > 4) {
      triggerOtsuboneCaught();
      return;
    }

    // 真上 ±45° の自然な斜め上フリックも上ドラッグとして認識！
    const isUpwardIntent = dy < -14 && Math.abs(dy) >= Math.abs(dx);
    const trailColor = feverActive
      ? '#facc15'
      : isUpwardIntent
        ? '#fb923c'
        : stepDx >= 0
          ? '#f43f5e'
          : '#38bdf8';
    pushTrailPoint(e.clientX, e.clientY, trailColor, feverActive ? 14 : 11);

    // 1. 上フリック／斜め上ドラッグ（ちゃぶ台返し！ 26px・±45°で即発火）
    if (
      dy <= TABLE_FLIP_MIN_DY &&
      Math.abs(dy) >= Math.abs(dx) &&
      (dragFiredCount === 0 || now - lastSwipeAtMs >= 110)
    ) {
      const speed = Math.hypot(dx, dy) / Math.max(16, now - dragStartMs);
      trySmash({
        kind: 'table-flip',
        dir: 0,
        speed,
        mode: 'table-flip',
      });
      dragFiredCount += 1;
      lastSwipeDir = 0;
      lastSwipeAtMs = now;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartMs = now;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      return;
    }

    // 2. FEVER 中の長押しグリグリ連続なぎ払い（※2カメラッシュ中は1スワイプ＝1ヒットの明快な連打にする）
    if (feverActive && !rushActive) {
      feverScrubDist += stepDist;
      if (feverScrubDist >= FEVER_SCRUB_STEP_PX) {
        feverScrubDist = 0;
        const dir: -1 | 1 = stepDx >= 0 ? 1 : -1;
        const speed = Math.max(1.2, stepDist / 12);
        trySmash({
          kind: 'fever-scrub',
          dir,
          speed,
          mode: 'fever-scrub',
          silentMiss: true,
        });
        dragFiredCount += 1;
        lastSwipeDir = dir;
        lastSwipeAtMs = now;
      }
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      return;
    }

    // 3. 左右スワイプ／往復スワイプ（16pxで即発火＋指を離さず逆方向へ切り返し連続発火！）
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy)) {
      const dir: -1 | 1 = dx > 0 ? 1 : -1;
      const canFire =
        dragFiredCount === 0 ||
        (dir !== lastSwipeDir && now - lastSwipeAtMs >= 70) ||
        now - lastSwipeAtMs >= 180;
      if (canFire) {
        const speed = Math.abs(dx) / Math.max(16, now - dragStartMs);
        trySmash({
          kind: 'swipe',
          dir,
          speed,
          mode: 'swipe',
        });
        dragFiredCount += 1;
        lastSwipeDir = dir;
        lastSwipeAtMs = now;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        dragStartMs = now;
      }
    }

    dragLastX = e.clientX;
    dragLastY = e.clientY;
  };

  const onStagePointerUp = (e: PointerEvent) => {
    if (!pointerActive || e.pointerId !== activePointerId) return;
    pointerActive = false;
    activePointerId = -1;
    try {
      if (stageEl.hasPointerCapture(e.pointerId)) {
        stageEl.releasePointerCapture(e.pointerId);
      }
    } catch {
      // noop
    }

    if (subPhase !== 'walking' || dragFiredCount > 0) return;

    const now = performance.now();
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    const dist = Math.hypot(dx, dy);

    if (dy <= TABLE_FLIP_MIN_DY + 4 && Math.abs(dy) >= Math.abs(dx)) {
      const speed = dist / Math.max(16, now - dragStartMs);
      trySmash({ kind: 'table-flip', dir: 0, speed, mode: 'table-flip' });
    } else if (Math.abs(dx) >= SWIPE_MIN_PX) {
      const dir: -1 | 1 = dx > 0 ? 1 : -1;
      const speed = Math.abs(dx) / Math.max(16, now - dragStartMs);
      trySmash({ kind: 'swipe', dir, speed, mode: 'swipe' });
    } else {
      // 短いタップ（16px未満）：左右対象を軽快スマッシュ！（真ん中対象でも通してヒント表示）
      trySmash({ kind: 'tap', dir: 0, speed: 1.1, mode: 'tap' });
    }
  };

  stageEl.addEventListener('pointerdown', onStagePointerDown);
  stageEl.addEventListener('pointermove', onStagePointerMove);
  stageEl.addEventListener('pointerup', onStagePointerUp);
  stageEl.addEventListener('pointercancel', onStagePointerUp);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (
      document.getElementById('agf-guide-modal') ||
      document.getElementById('agf-options-modal') ||
      document.getElementById('agf-leaderboard-modal')
    ) {
      return;
    }

    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      handlePrimaryAction();
      return;
    }
    if (subPhase !== 'walking') return;
    sound.unlock();
    if (e.code === 'ArrowLeft') {
      e.preventDefault();
      trySmash({ kind: 'swipe', dir: -1, speed: 1.4, mode: 'keyboard' });
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      trySmash({ kind: 'swipe', dir: 1, speed: 1.4, mode: 'keyboard' });
    } else if (e.code === 'ArrowUp') {
      e.preventDefault();
      trySmash({ kind: 'table-flip', dir: 0, speed: 1.6, mode: 'keyboard' });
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
  const bgFire = new THREE.Color(0x2c0d04);
  const bgGold = new THREE.Color(0x231704);
  const bgSpace = new THREE.Color(0x020617);
  const bgPromo = new THREE.Color(0x0e2230);
  const bgApology = new THREE.Color(0x130816);
  const bgOtsubone = new THREE.Color(0x051c1d);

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

    // 3. 歩行＆横切りスマッシュ本番フェーズ（＋2カメ・スローモーションラッシュ）
    if (subPhase === 'walking') {
      if (rushActive && rushNote) {
        // ラッシュ中：ラウンド残り時間＆ノート進行を一時停止し、1.8秒のスロー猶予で連打させる！
        playStartedAtMs += dt;
        rushRemainingMs -= dt;
        updateRushUi();

        // 主人公の連続フック・アッパーラッシュモーション
        salaryman.leftLeg.rotation.set(-0.25, 0, 0.08);
        salaryman.rightLeg.rotation.set(0.25, 0, -0.08);
        salaryman.pelvis.position.y = 0.84;
        if (rushPunchMs > 0) {
          rushPunchMs = Math.max(0, rushPunchMs - dt);
          const p = rushPunchMs / 160;
          if (rushPunchUpper) {
            salaryman.torso.rotation.set(-0.28 * p, 0, 0);
            salaryman.leftArm.rotation.set(-2.7 * p, 0, 0.3 * p);
            salaryman.rightArm.rotation.set(-2.7 * p, 0, -0.3 * p);
          } else {
            salaryman.torso.rotation.set(0, rushPunchSide * -0.65 * p, 0);
            if (rushPunchSide === -1) {
              salaryman.leftArm.rotation.set(-1.55 * p, 0, 0.35 * p);
              salaryman.rightArm.rotation.set(-0.5, 0, -0.2);
            } else {
              salaryman.rightArm.rotation.set(-1.55 * p, 0, -0.35 * p);
              salaryman.leftArm.rotation.set(-0.5, 0, 0.2);
            }
          }
        } else {
          // ファイティング構え
          salaryman.torso.rotation.set(0.08, 0, 0);
          salaryman.leftArm.rotation.set(-1.1, 0, 0.22);
          salaryman.rightArm.rotation.set(-1.1, 0, -0.22);
        }

        // 巨大備品の被弾ガクン揺れリアクション
        if (rushPropRecoilMs > 0) {
          rushPropRecoilMs = Math.max(0, rushPropRecoilMs - dt);
          const rp = rushPropRecoilMs / 150;
          const shake = getOptions().reducedMotion ? 0 : Math.sin(now * 0.08) * 0.22 * rp;
          rushNote.bodyGroup.position.set(shake, rp * 0.28, -rp * 0.35);
          rushNote.bodyGroup.rotation.x = -0.24 * rp;
        } else {
          rushNote.bodyGroup.position.set(0, Math.sin(now * 0.005) * 0.04, 0);
          rushNote.bodyGroup.rotation.x *= 0.85;
        }

        if (rushRemainingMs <= 0) {
          if (rushHits > 0) {
            finishSideRush(false);
          } else {
            exitSideRushNoHit();
          }
        } else {
          syncHudAndState();
        }
      } else if (otsubonePhase === 'watching') {
        // お局監視中：理不尽ミスを防ぐため進行＆ノートを一時停止、お局がギロリと凝視し主人公は直立硬直！
        playStartedAtMs += dt;
        otsuboneTimerMs -= dt;
        const tilt = Math.sin(now * 0.008) * 0.16;
        otsubone.head.rotation.set(0.06, Math.PI, tilt);
        salaryman.torso.rotation.set(0, 0, 0);
        salaryman.leftArm.rotation.set(0.08, 0, 0.06);
        salaryman.rightArm.rotation.set(0.08, 0, -0.06);
        salaryman.leftLeg.rotation.set(0, 0, 0);
        salaryman.rightLeg.rotation.set(0, 0, 0);

        if (otsuboneTimerMs <= 0) {
          finishOtsuboneSafe();
        } else {
          syncHudAndState();
        }
      } else {
        elapsedMs = Math.max(0, now - playStartedAtMs);
        if (elapsedMs >= roundDurationMs) {
          elapsedMs = roundDurationMs;
          finishRound();
        } else {
          // お局監視トリガー（本番30秒中に2回：10.8s・21.8s、?forceOtsubone=1時は650ms）
          const otsuboneSchedule = forceOtsubone
            ? [650]
            : testMode
              ? []
              : OTSUBONE_TRIGGER_MS;
          if (
            otsubonePhase === 'none' &&
            otsuboneNextIndex < otsuboneSchedule.length &&
            elapsedMs >= otsuboneSchedule[otsuboneNextIndex]
          ) {
            otsuboneNextIndex += 1;
            startOtsuboneWarn();
          }
          if (otsubonePhase === 'warn') {
            otsuboneTimerMs -= dt;
            const warnP = 1 - Math.max(0, otsuboneTimerMs) / Math.max(1, otsuboneWarnDurationMs);
            // 体はそのままで首だけギギギ…と180度こちらへ回転！
            otsubone.head.rotation.set(0, Math.PI * warnP, Math.sin(warnP * 18) * 0.04);
            if (otsuboneTimerMs <= 0) {
              enterOtsuboneWatching();
            }
          }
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
              bottomHintEl.textContent = '👆 左右はタップ！真ん中大物は2カメ・スロー中にスワイプ連打！';
            }
          }

          // BPM 124 ビート同期
          const currentBeat = Math.floor(elapsedMs / BEAT_MS);
          while (nextBeatIndex <= currentBeat) {
            const step = nextBeatIndex % 4;
            if (step === 0 || step === 2) sound.playBeatKick(feverActive);
            else sound.playBeatSnare(feverActive);
            sound.playBeatHiHat(step % 2 === 1);
            nextBeatIndex += 1;
          }

          // 主人公のBPM 124歩行＆横殴りスマッシュモーション
          const strideAngle = (elapsedMs / BEAT_MS) * Math.PI;
          const swingAmp = feverActive ? 0.95 : 0.65;
          salaryman.leftLeg.rotation.x = Math.sin(strideAngle) * swingAmp;
          salaryman.rightLeg.rotation.x = -Math.sin(strideAngle) * swingAmp;
          salaryman.pelvis.position.y = 0.85 + Math.abs(Math.sin(strideAngle)) * (feverActive ? 0.16 : 0.09);
          salaryman.tie.rotation.z = Math.sin(strideAngle) * 0.25;

          if (tableFlipAnimMs > 0) {
            tableFlipAnimMs = Math.max(0, tableFlipAnimMs - dt);
            const p = tableFlipAnimMs / 300;
            salaryman.torso.rotation.set(-0.32 * p, 0, 0);
            salaryman.leftArm.rotation.set(-2.9 * p, 0, 0.35 * p);
            salaryman.rightArm.rotation.set(-2.9 * p, 0, -0.35 * p);
            (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0;
          } else if (smashSwingMs > 0) {
            smashSwingMs = Math.max(0, smashSwingMs - dt);
            const p = smashSwingMs / 220;
            salaryman.torso.rotation.set(0, smashSwingSide * -0.95 * p, 0);
            if (smashSwingSide === -1) {
              salaryman.leftArm.rotation.set(-1.35 * p, 0, 1.35 * p);
              salaryman.rightArm.rotation.set(0.3, 0, -0.2);
            } else {
              salaryman.rightArm.rotation.set(-1.35 * p, 0, -1.35 * p);
              salaryman.leftArm.rotation.set(0.3, 0, 0.2);
            }
            (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = p * 0.88;
          } else {
            salaryman.torso.rotation.x *= 0.82;
            salaryman.torso.rotation.y *= 0.82;
            salaryman.leftArm.rotation.set(-Math.sin(strideAngle) * swingAmp * 0.8, 0, 0.16);
            salaryman.rightArm.rotation.set(Math.sin(strideAngle) * swingAmp * 0.8, 0, -0.16);
            (salaryman.smashArc.material as THREE.MeshBasicMaterial).opacity = 0;
          }

          if (feverActive) {
            salaryman.feverAura.rotation.z += sec * 5;
          }

          spawnUpcomingNotes();

          // 150ms 先行入力バッファの自動消費
          if (pendingBufferedAction) {
            if (now > pendingBufferedAction.expiresAtMs) {
              const expired = pendingBufferedAction.action;
              pendingBufferedAction = null;
              if (!expired.silentMiss) {
                registerMiss('空振り MISS');
              }
            } else {
              const hitWin =
                pendingBufferedAction.action.kind === 'fever-scrub'
                  ? FEVER_SCRUB_WINDOW_MS
                  : pendingBufferedAction.action.kind === 'table-flip'
                    ? TABLE_FLIP_WINDOW_MS
                    : GOOD_WINDOW_MS;
              const ready = notes.some(
                (n) => !n.resolved && !n.isCenter && Math.abs(n.hitTimeMs - elapsedMs) <= hitWin,
              );
              if (ready) {
                const act = pendingBufferedAction.action;
                pendingBufferedAction = null;
                trySmash(act);
              }
            }
          }

          // 壊滅対象を通路の左右脇／真ん中レーンに沿って主人公の横（JUDGE_Z）へスクロール
          let centerApproaching = false;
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
            n.bodyGroup.rotation.y =
              (n.isCenter ? 0 : n.side === -1 ? 0.35 : -0.35) +
              Math.sin(now * 0.004 + n.id) * (n.isCenter ? 0.08 : 0.15);

            // 真ん中大物が主人公の正面ジャッジ位置へ到達 → 2カメ横アングル＆スローモーションラッシュ突入！
            if (n.isCenter && deltaMs <= 95 && deltaMs >= -140) {
              enterSideRush(n);
              break;
            }

            if (n.isCenter && deltaMs > 95 && deltaMs <= 950) {
              centerApproaching = true;
            }

            // 当たり判定ゾーン突入時の備品本体発光＆拡大パルス（地面サークルなしの直感アクション表現！）
            const absDelta = Math.abs(deltaMs);
            const inHitZone = !n.isCenter && absDelta <= GOOD_WINDOW_MS;
            const isPerfectZone = !n.isCenter && absDelta <= PERFECT_WINDOW_MS;
            const baseScale = n.isCenter ? 1.25 : 1.0;
            if (inHitZone) {
              const pulse = getOptions().reducedMotion ? 1.08 : 1.1 + Math.sin(now * 0.03) * 0.06;
              n.bodyGroup.scale.setScalar(baseScale * pulse);
              n.hitGlow.visible = true;
              const glowMat = n.hitGlow.material as THREE.MeshBasicMaterial;
              glowMat.color.setHex(isPerfectZone || feverActive ? 0xfacc15 : 0x38bdf8);
              glowMat.opacity = isPerfectZone ? 0.58 : 0.36;
              n.hitGlow.scale.setScalar(pulse * 1.08);
              n.labelSprite.scale.set(2.95, 0.84, 1);
            } else {
              n.bodyGroup.scale.setScalar(baseScale);
              n.hitGlow.visible = false;
              n.labelSprite.scale.set(n.isCenter ? 3.2 : 2.65, n.isCenter ? 0.9 : 0.74, 1);
            }

            if (deltaMs < -GOOD_WINDOW_MS) {
              n.resolved = true;
              scene.remove(n.group);
              notes.splice(i, 1);
              registerMiss('スルー MISS');
            }
          }

          if (!rushActive) {
            centerSwipePromptEl.classList.toggle('osb3d-hidden', !centerApproaching);

            // 残り5秒ラストスパートテロップ
            if (
              !finalSpurtTelopShown &&
              roundDurationMs >= 10_000 &&
              roundDurationMs - elapsedMs <= 5_000
            ) {
              finalSpurtTelopShown = true;
              showTelop(
                '残り5秒',
                '定時チャイムまであと5秒！！全部ぶっ壊せ！！',
                'crimson',
                2200,
                3,
              );
            }

            // オフィス柱＆デスク島＆着席同僚を手前へスクロール
            const scrollSpeed = feverActive ? 22 : 15;
            for (const unit of corridorUnits) {
              unit.position.z += scrollSpeed * sec;
              if (unit.position.z > 6) {
                unit.position.z -= CORRIDOR_COUNT * CORRIDOR_SPACING;
                for (const sc of seatedColleagues) {
                  if (sc.unit === unit) sc.seatGroup.visible = true;
                }
              }
            }
            for (let i = 0; i < seatedColleagues.length; i++) {
              const sc = seatedColleagues[i];
              if (!sc.seatGroup.visible) continue;
              const tWave = Math.sin(now * 0.015 + i * 1.3) * 0.14;
              sc.leftArm.rotation.x = -1.1 + tWave;
              sc.rightArm.rotation.x = -1.1 - tWave;
            }
            officeTex.carpetFloor.offset.y -= scrollSpeed * sec * 0.18;
            officeTex.aisleRunner.offset.y -= scrollSpeed * sec * 0.36;

            syncHudAndState();
          }
        }
      }
    }

    // 4. 30秒完走／お局捕獲：全6種エンディング別の3Dショートカットシーン＆ループ余韻アニメーション！
    // 自動遷移を廃止し、約1.2秒後（testMode 0.25秒後）に「▶ 結果・スコアを見る」ボタンを表示して明示的に進行させる。
    if (subPhase === 'gameover') {
      const edId = currentEnding?.id ?? 'legendary-clockout';
      const edElapsed = Math.max(0, now - endingStartedAtMs);

      if (endingAnimPhase === 'cutscene' && !endingNextReady && edElapsed >= endingNextDelayMs) {
        endingNextReady = true;
        endingNextWrapEl.classList.remove('osb3d-hidden');
        syncHudAndState();
      }

      // カットシーン進行度（0..1）＆ループ余韻用サイクル（0..1）
      const cutT = Math.min(1, edElapsed / Math.max(1, endingCutsceneDurationMs));
      const loopCycleMs = 3400;
      const launchT =
        edElapsed < endingCutsceneDurationMs
          ? cutT
          : ((edElapsed - endingCutsceneDurationMs) % loopCycleMs) / loopCycleMs;

      if (edId === 'legendary-clockout') {
        // ED1: 燃えるオフィスを背に主人公は振り返らずガッツポーズ！背後で上司がクルクル回転しながら空へ打ち上げられキラリ★
        salaryman.root.position.set(-0.35, 0, JUDGE_Z);
        salaryman.root.rotation.y += (Math.PI - 0.35 - salaryman.root.rotation.y) * 0.14;
        salaryman.pelvis.position.y = 0.85 + Math.abs(Math.sin(now * 0.005)) * 0.05;
        salaryman.torso.rotation.set(0, 0, 0);
        salaryman.head.rotation.set(0, 0, 0);
        salaryman.leftLeg.rotation.set(0, 0, 0.08);
        salaryman.rightLeg.rotation.set(0, 0, -0.08);
        salaryman.leftArm.rotation.set(0.1, 0, 0.22);
        salaryman.rightArm.rotation.set(-2.75, 0, -0.25);

        if (endingBoss) {
          if (launchT < 0.78) {
            const p = launchT / 0.78;
            const arc = p * p;
            endingBoss.root.visible = true;
            endingBoss.root.position.set(
              0.7 + p * 2.1,
              0.3 + p * 6.8 + Math.sin(p * Math.PI) * 1.4,
              -1.8 - arc * 9.5,
            );
            endingBoss.root.scale.setScalar(Math.max(0.16, 1 - p * 0.78));
            endingBoss.root.rotation.set(p * 15, p * 11, p * 13);
            // 手足をバタつかせる
            const flail = Math.sin(now * 0.045) * 1.3;
            endingBoss.leftArm.rotation.set(-2.4 + flail, 0, 0.7);
            endingBoss.rightArm.rotation.set(-2.4 - flail, 0, -0.7);
            endingBoss.leftLeg.rotation.set(flail * 0.8, 0, 0.25);
            endingBoss.rightLeg.rotation.set(-flail * 0.8, 0, -0.25);

            // 煙＆火花トレイル
            endingTrailAccumMs += dt;
            if (endingTrailAccumMs >= 75 && !getOptions().reducedMotion) {
              endingTrailAccumMs = 0;
              spawnShatterDebris3D(
                endingBoss.root.position.x,
                endingBoss.root.position.y,
                endingBoss.root.position.z,
                0xf97316,
                0xe2e8f0,
                3,
                false,
                0,
              );
            }
          } else {
            endingBoss.root.visible = false;
          }
        }
        if (endingTwinkleStar) {
          if (launchT >= 0.76 && launchT <= 0.98) {
            const tp = (launchT - 0.76) / 0.22;
            endingTwinkleStar.visible = true;
            const s = Math.sin(tp * Math.PI) * 2.3;
            endingTwinkleStar.scale.set(s, s, 1);
            if (!endingTwinklePlayed && endingAnimPhase === 'cutscene') {
              endingTwinklePlayed = true;
              sound.playTwinkleStar();
            }
          } else {
            endingTwinkleStar.visible = false;
          }
        }
      } else if (edId === 'new-ceo') {
        // ED2: 旧社長（上司）ロケット打ち上げ退場→主人公が巨大社長椅子に君臨＋王冠がスッと降臨！
        const settleP = Math.min(1, cutT * 1.6);
        salaryman.root.position.set(0, 0.22 * settleP, JUDGE_Z - 0.12 * settleP);
        salaryman.root.rotation.y += (0 - salaryman.root.rotation.y) * 0.15;
        salaryman.pelvis.position.y = 0.85 + Math.abs(Math.sin(now * 0.004)) * 0.04;
        salaryman.torso.rotation.set(-0.08, 0, 0);
        salaryman.head.rotation.set(-0.06, 0, 0);
        salaryman.leftLeg.rotation.set(0, 0, 0.16);
        salaryman.rightLeg.rotation.set(0, 0, -0.16);
        salaryman.leftArm.rotation.set(-2.45 * settleP, 0, 0.45);
        salaryman.rightArm.rotation.set(-2.45 * settleP, 0, -0.45);

        if (endingCrown) {
          const crownP = Math.min(1, Math.max(0, (cutT - 0.22) / 0.45));
          const easeCrown = 1 - Math.pow(1 - crownP, 3);
          endingCrown.position.y = 5.2 - (5.2 - 2.62) * easeCrown;
          endingCrown.rotation.y += sec * 2.4;
        }

        if (endingBoss) {
          if (launchT < 0.72) {
            const p = launchT / 0.72;
            endingBoss.root.visible = true;
            endingBoss.root.position.set(
              Math.sin(p * 8) * 0.35,
              0.5 + p * 8.2,
              JUDGE_Z - 0.2 - p * 8.5,
            );
            endingBoss.root.scale.setScalar(Math.max(0.16, 1 - p * 0.78));
            endingBoss.root.rotation.set(p * 12, p * 16, 0);
            const flail = Math.sin(now * 0.05) * 1.4;
            endingBoss.leftArm.rotation.set(-2.6 + flail, 0, 0.6);
            endingBoss.rightArm.rotation.set(-2.6 - flail, 0, -0.6);
            endingBoss.leftLeg.rotation.set(flail * 0.7, 0, 0.2);
            endingBoss.rightLeg.rotation.set(-flail * 0.7, 0, -0.2);

            endingTrailAccumMs += dt;
            if (endingTrailAccumMs >= 75 && !getOptions().reducedMotion) {
              endingTrailAccumMs = 0;
              spawnShatterDebris3D(
                endingBoss.root.position.x,
                endingBoss.root.position.y,
                endingBoss.root.position.z,
                0xfacc15,
                0xf43f5e,
                3,
                false,
                0,
              );
            }
          } else {
            endingBoss.root.visible = false;
          }
        }
        if (endingTwinkleStar) {
          if (launchT >= 0.7 && launchT <= 0.94) {
            const tp = (launchT - 0.7) / 0.24;
            endingTwinkleStar.visible = true;
            const s = Math.sin(tp * Math.PI) * 2.4;
            endingTwinkleStar.scale.set(s, s, 1);
            if (!endingTwinklePlayed && endingAnimPhase === 'cutscene') {
              endingTwinklePlayed = true;
              sound.playTwinkleStar();
            }
          } else {
            endingTwinkleStar.visible = false;
          }
        }

        for (const c of endingConfetti) {
          c.mesh.position.y -= c.speedY * sec;
          c.mesh.rotation.x += c.spin * sec;
          c.mesh.rotation.y += c.spin * 0.8 * sec;
          if (c.mesh.position.y < 0.2) c.mesh.position.y = 5.6;
        }
      } else if (edId === 'space-table-flip') {
        // ED3: 主人公が超巨大ちゃぶ台をひっくり返し、上司＋備品ごと成層圏へロケット打ち上げ＆キラリ★
        const flipP = Math.min(1, cutT * 2.5);
        salaryman.root.position.set(
          -0.25,
          0.15 + flipP * 0.55 + Math.sin(now * 0.0028) * 0.24,
          JUDGE_Z,
        );
        salaryman.root.rotation.y += sec * 0.55;
        salaryman.pelvis.position.y = 0.85;
        salaryman.torso.rotation.set(-0.22, 0, Math.sin(now * 0.002) * 0.12);
        salaryman.head.rotation.set(-0.1, 0, 0);
        salaryman.leftLeg.rotation.set(0.32, 0, 0.22);
        salaryman.rightLeg.rotation.set(-0.22, 0, -0.22);
        salaryman.leftArm.rotation.set(-2.75, 0, 0.55);
        salaryman.rightArm.rotation.set(-2.75, 0, -0.55);

        if (endingGiantTable) {
          const tableP = Math.min(1, launchT * 1.35);
          endingGiantTable.position.set(
            -0.8 * tableP,
            0.3 + tableP * 5.2,
            -1.2 - tableP * 5.8,
          );
          endingGiantTable.rotation.set(-tableP * 9.5, tableP * 3.5, tableP * 4.2);
        }

        if (endingBoss) {
          if (launchT < 0.78) {
            const p = launchT / 0.78;
            endingBoss.root.visible = true;
            endingBoss.root.position.set(
              0.3 + p * 1.6,
              0.6 + p * 6.8,
              -1.6 - p * 10.2,
            );
            endingBoss.root.scale.setScalar(Math.max(0.14, 1 - p * 0.82));
            endingBoss.root.rotation.set(-p * 14, p * 10, p * 12);
            const flail = Math.sin(now * 0.048) * 1.4;
            endingBoss.leftArm.rotation.set(-2.5 + flail, 0, 0.75);
            endingBoss.rightArm.rotation.set(-2.5 - flail, 0, -0.75);
            endingBoss.leftLeg.rotation.set(flail * 0.8, 0, 0.25);
            endingBoss.rightLeg.rotation.set(-flail * 0.8, 0, -0.25);

            endingTrailAccumMs += dt;
            if (endingTrailAccumMs >= 75 && !getOptions().reducedMotion) {
              endingTrailAccumMs = 0;
              spawnShatterDebris3D(
                endingBoss.root.position.x,
                endingBoss.root.position.y,
                endingBoss.root.position.z,
                0x38bdf8,
                0xfacc15,
                3,
                false,
                0,
              );
            }
          } else {
            endingBoss.root.visible = false;
          }
        }
        if (endingTwinkleStar) {
          if (launchT >= 0.76 && launchT <= 0.98) {
            const tp = (launchT - 0.76) / 0.22;
            endingTwinkleStar.visible = true;
            const s = Math.sin(tp * Math.PI) * 2.5;
            endingTwinkleStar.scale.set(s, s, 1);
            if (!endingTwinklePlayed && endingAnimPhase === 'cutscene') {
              endingTwinklePlayed = true;
              sound.playTwinkleStar();
            }
          } else {
            endingTwinkleStar.visible = false;
          }
        }

        const blastP = Math.min(1, cutT * 1.4);
        const easeBlast = 1 - Math.pow(1 - blastP, 3);
        for (const f of endingSpaceFloaters) {
          f.mesh.position.lerpVectors(f.startPos, f.endPos, easeBlast);
          f.mesh.position.y += Math.sin(now * 0.002 + f.phase) * 0.32 * easeBlast;
          f.mesh.rotation.x += f.spinX * sec;
          f.mesh.rotation.y += f.spinY * sec;
        }
      } else if (edId === 'iron-mental-promotion') {
        // ED4（隠し）: 上司が歩み寄って肩バンバン＋大量書類＆業務量×200%ハンコがドスン→主人公じわじわ沈む！
        const sinkP = Math.min(1, Math.max(0, (cutT - 0.25) / 0.75));
        salaryman.root.position.set(-0.25, 0, JUDGE_Z);
        salaryman.root.rotation.y += (0 - salaryman.root.rotation.y) * 0.14;
        salaryman.pelvis.position.y = 0.85 - sinkP * 0.32;
        salaryman.torso.rotation.set(0.35 + sinkP * 0.55 + Math.sin(now * 0.004) * 0.03, 0, 0);
        salaryman.head.rotation.set(0.25 + sinkP * 0.3, 0, 0);
        salaryman.leftLeg.rotation.set(-sinkP * 0.65, 0, 0);
        salaryman.rightLeg.rotation.set(-sinkP * 0.65, 0, 0);
        salaryman.leftArm.rotation.set(0.25, 0, 0.08);
        salaryman.rightArm.rotation.set(0.25, 0, -0.08);

        if (endingBoss) {
          const walkP = Math.min(1, cutT * 2.2);
          endingBoss.root.position.x = 2.2 - walkP * 1.25;
          endingBoss.pelvis.position.y = 0.85 + Math.abs(Math.sin(now * 0.012)) * 0.05;
          // 左腕で主人公の肩をバンバン叩き続ける！
          const pat = Math.sin(now * 0.018);
          endingBoss.leftArm.rotation.set(-1.1 + pat * 0.45, 0, 0.45);
          endingBoss.rightArm.rotation.set(0.15, 0, -0.2);
          endingBoss.head.rotation.x = Math.sin(now * 0.012) * 0.12;
        }

        // 書類束がドサドサ降下
        for (const fp of endingFallingPapers) {
          if (edElapsed >= fp.delayMs) {
            fp.mesh.position.y += (fp.targetY - fp.mesh.position.y) * Math.min(1, sec * 14);
            if (!fp.landed && Math.abs(fp.mesh.position.y - fp.targetY) < 0.08) {
              fp.landed = true;
              if (endingSlamCount < 3) {
                endingSlamCount += 1;
                sound.playStampSlam();
              }
            }
          }
        }

        // 巨大ハンコ「明日の業務量 ×200%」ドスン！
        if (endingStamp) {
          const stampP = Math.min(1, Math.max(0, (cutT - 0.42) / 0.25));
          const easeStamp = 1 - Math.pow(1 - stampP, 3);
          endingStamp.position.y = 6.2 - (6.2 - 2.85) * easeStamp;
        }
      } else if (edId === 'otsubone-endless-lecture') {
        // ED6（ホラーコメディ）: 不気味な谷のお局が首をかしげながらカメラ目の前ドアップまでジワジワ迫り、背後で主人公が正座してガクブル震える！
        const tremble = getOptions().reducedMotion ? 0 : Math.sin(now * 0.07) * 0.045;
        salaryman.setMadFace(false);
        salaryman.root.position.set(-0.75 + tremble, -0.45, -1.25);
        salaryman.root.rotation.set(0, 0.25, 0);
        salaryman.pelvis.position.y = 0.65;
        salaryman.torso.rotation.set(0.45, 0, tremble);
        salaryman.head.rotation.set(0.35, 0, 0);
        salaryman.leftLeg.rotation.set(-1.55, 0, 0);
        salaryman.rightLeg.rotation.set(-1.55, 0, 0);
        salaryman.leftArm.rotation.set(-0.9, 0, -0.35);
        salaryman.rightArm.rotation.set(-0.9, 0, 0.35);

        if (endingOtsubone) {
          const creepP = Math.min(1, cutT * 1.15);
          const easeCreep = 1 - Math.pow(1 - creepP, 2);
          endingOtsubone.root.position.set(
            0,
            0.05 + easeCreep * 0.12,
            0.7 + easeCreep * 1.65,
          );
          // 不気味な首かしげ（じわっと傾いて見つめ続ける）
          endingOtsubone.head.rotation.set(
            0.04,
            Math.sin(now * 0.0025) * 0.05,
            0.18 + Math.sin(now * 0.004) * 0.07,
          );
          endingOtsubone.leftArm.rotation.set(-0.25, 0, 0.12);
          endingOtsubone.rightArm.rotation.set(-0.25, 0, -0.12);

          if (cutT >= 0.48 && !endingOtsuboneSecondQuote) {
            endingOtsuboneSecondQuote = true;
            cutsceneQuoteTextEl.textContent = 'お局「給湯室で3時間ほどお話しましょうか☕」';
            if (!getOptions().reducedMotion) {
              cutsceneQuoteEl.animate(
                [
                  { transform: 'translate(22px, 0) rotate(-6.5deg) skewX(-9deg) scale(1.06)', opacity: 0.4 },
                  { transform: 'translate(0, 0) rotate(-4.5deg) skewX(-6deg) scale(1)', opacity: 1 },
                ],
                { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
              );
            }
          }
        }
      } else {
        // ED5: 始末書1000枚 — 上司が腕組み仁王立ちで怒りマーク連発説教＋始末書タワーがニョキニョキ積み上がる＋主人公ガクブル！
        const tremble = getOptions().reducedMotion ? 0 : Math.sin(now * 0.065) * 0.05;
        salaryman.root.position.set(tremble, -0.18, JUDGE_Z);
        salaryman.root.rotation.set(0, Math.PI, 0);
        salaryman.pelvis.position.y = 0.72;
        salaryman.torso.rotation.set(0.42 + Math.sin(now * 0.015) * 0.04, 0, tremble * 1.4);
        salaryman.head.rotation.set(0.4, 0, 0);
        salaryman.leftLeg.rotation.set(-1.38, 0, 0);
        salaryman.rightLeg.rotation.set(-1.38, 0, 0);
        // 両手で頭を抱えてガクブル！
        salaryman.leftArm.rotation.set(-2.25, 0, -0.45);
        salaryman.rightArm.rotation.set(-2.25, 0, 0.45);

        if (endingBoss) {
          // 腕組み仁王立ち＆説教ボブ＆怒りマーク脈動
          endingBoss.pelvis.position.y = 0.85 + Math.abs(Math.sin(now * 0.016)) * 0.06;
          endingBoss.torso.rotation.x = 0.14 + Math.sin(now * 0.016) * 0.08;
          endingBoss.leftArm.rotation.set(-1.15, 0, -0.75);
          endingBoss.rightArm.rotation.set(-1.15, 0, 0.75);
          const angerScale = 0.42 + Math.abs(Math.sin(now * 0.018)) * 0.22;
          endingBoss.angerSprite.scale.set(angerScale, angerScale, 1);
        }

        // 始末書タワー6本がニョキニョキ積み上がる！
        for (const tower of endingApologyTowers) {
          if (edElapsed >= tower.delayMs) {
            const tp = Math.min(1, (edElapsed - tower.delayMs) / 420);
            const easeTower = 1 - Math.pow(1 - tp, 3);
            tower.group.scale.y = Math.max(0.05, easeTower);
          }
        }

        if (endingWarnRed && endingWarnBlue) {
          if (getOptions().reducedMotion) {
            endingWarnRed.intensity = 2.4;
            endingWarnBlue.intensity = 2.4;
          } else {
            const flash = Math.sin(now * 0.012) > 0;
            endingWarnRed.intensity = flash ? 6.0 : 0.4;
            endingWarnBlue.intensity = flash ? 0.4 : 6.0;
          }
        }
      }

      if (camShakeMs > 0 && !getOptions().reducedMotion) {
        camShakeMs -= dt;
        camera.position.set(
          activeFinishCamPos.x + (Math.random() - 0.5) * camShakeIntensity * 2,
          activeFinishCamPos.y + (Math.random() - 0.5) * camShakeIntensity * 1.4,
          activeFinishCamPos.z,
        );
      } else {
        camera.position.lerp(activeFinishCamPos, 0.1);
      }
      currentCamLook.lerp(activeFinishCamLook, 0.1);
      camera.lookAt(currentCamLook);
    }

    // 3Dライト＆背景の動的カラー演出（FEVER / 5種ED対応）
    const targetBg =
      subPhase === 'gameover' && currentEnding
        ? currentEnding.id === 'legendary-clockout'
          ? bgFire
          : currentEnding.id === 'new-ceo'
            ? bgGold
            : currentEnding.id === 'space-table-flip'
              ? bgSpace
              : currentEnding.id === 'iron-mental-promotion'
                ? bgPromo
                : currentEnding.id === 'otsubone-endless-lecture'
                  ? bgOtsubone
                  : bgApology
        : feverActive
          ? bgFever
          : bgNormal;
    (scene.background as THREE.Color).lerp(targetBg, 0.08);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.lerp(targetBg, 0.08);
    }

    if (feverActive && !getOptions().reducedMotion) {
      const hue = (now * 0.00055) % 1;
      feverLightLeft.color.setHSL(hue, 0.95, 0.58);
      feverLightRight.color.setHSL((hue + 0.35) % 1, 0.95, 0.58);
      ceilingLightMat.emissive.setHSL((hue + 0.12) % 1, 0.95, 0.58);
      ceilingLightMat.emissiveIntensity = 1.65;
    } else {
      feverLightLeft.color.setHex(0xf43f5e);
      feverLightRight.color.setHex(0xfacc15);
      ceilingLightMat.emissive.setHex(0x94a3b8);
      ceilingLightMat.emissiveIntensity = 0.52;
    }

    // 吹っ飛んでいる3D同僚の物理アニメーション（バンザイ回転＆重力）
    for (let i = flyingColleagues.length - 1; i >= 0; i--) {
      const fc = flyingColleagues[i];
      fc.lifeMs += dt;
      if (fc.lifeMs >= fc.maxLifeMs) {
        scene.remove(fc.group);
        flyingColleagues.splice(i, 1);
        continue;
      }
      fc.vel.y -= 17 * sec;
      fc.group.position.addScaledVector(fc.vel, sec);
      fc.group.rotation.x += fc.spin.x * sec;
      fc.group.rotation.y += fc.spin.y * sec;
      fc.group.rotation.z += fc.spin.z * sec;
      // 吹っ飛ぶ最中も無表情でカメラ方向へじっと視線を向ける不気味さ！
      fc.head.lookAt(camera.position);
      const remain = 1 - fc.lifeMs / fc.maxLifeMs;
      if (remain < 0.25) {
        fc.group.scale.setScalar(Math.max(0.05, remain / 0.25));
      }
    }

    // 物理吹っ飛び中の3Dターゲット更新（壁衝突／天井爆散）
    for (let i = launchedTargets.length - 1; i >= 0; i--) {
      const lt = launchedTargets[i];
      lt.lifeMs += dt;
      lt.vel.y -= (lt.isTableFlip ? 12 : 16) * sec;
      lt.group.position.addScaledVector(lt.vel, sec);
      lt.group.rotation.x += lt.spin.x * sec;
      lt.group.rotation.y += lt.spin.y * sec;
      lt.group.rotation.z += lt.spin.z * sec;

      const hitWall = !lt.isTableFlip && Math.abs(lt.group.position.x) >= 4.4;
      const hitCeiling = lt.isTableFlip && lt.group.position.y >= 4.6;
      if (lt.lifeMs >= lt.maxLifeMs || hitWall || hitCeiling) {
        const p = lt.group.position;
        spawnShatterDebris3D(
          p.x,
          Math.max(0.5, p.y),
          p.z,
          lt.primaryColor,
          lt.accentColor,
          lt.isTableFlip ? 9 : 6,
          true,
          lt.isTableFlip ? 0 : Math.sign(lt.vel.x) * -0.4,
        );
        spawnShockwave3D(
          p.x,
          Math.max(0.3, p.y),
          p.z,
          lt.isTableFlip ? 0xfacc15 : lt.accentColor,
          lt.isTableFlip ? 3.8 : 2.6,
          360,
        );
        scene.remove(lt.group);
        launchedTargets.splice(i, 1);
      }
    }

    // ネオン斬撃スワイプ軌跡（2Dオーバーレイキャンバス）
    trailCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (trailPoints.length > 0) {
      for (let i = trailPoints.length - 1; i >= 0; i--) {
        trailPoints[i].lifeMs += dt;
        if (trailPoints[i].lifeMs >= trailPoints[i].maxLifeMs) {
          trailPoints.splice(i, 1);
        }
      }
      if (trailPoints.length >= 2) {
        trailCtx.save();
        trailCtx.lineCap = 'round';
        trailCtx.lineJoin = 'round';
        for (let i = 1; i < trailPoints.length; i++) {
          const prev = trailPoints[i - 1];
          const cur = trailPoints[i];
          const alpha = Math.max(0, 1 - cur.lifeMs / cur.maxLifeMs);
          trailCtx.strokeStyle = cur.color;
          trailCtx.globalAlpha = alpha * 0.88;
          trailCtx.lineWidth = Math.max(2, cur.width * alpha);
          trailCtx.shadowColor = cur.color;
          trailCtx.shadowBlur = 14;
          trailCtx.beginPath();
          trailCtx.moveTo(prev.x, prev.y);
          trailCtx.lineTo(cur.x, cur.y);
          trailCtx.stroke();

          // 芯の白発光ライン
          trailCtx.strokeStyle = '#ffffff';
          trailCtx.globalAlpha = alpha * 0.9;
          trailCtx.lineWidth = Math.max(1, cur.width * 0.34 * alpha);
          trailCtx.shadowBlur = 0;
          trailCtx.beginPath();
          trailCtx.moveTo(prev.x, prev.y);
          trailCtx.lineTo(cur.x, cur.y);
          trailCtx.stroke();
        }
        trailCtx.restore();
      }
    }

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

    // 歩行フェーズ中のカメラ制御（1カメ後方追従 ⇄ 2カメ横アングル・スローラッシュ）
    if (subPhase === 'walking') {
      const targetCamPos = rushActive ? sideRushCamPos : chaseCamPos;
      const targetCamLook = rushActive ? sideRushCamLook : chaseCamLook;
      const camLerp = rushActive ? 0.28 : 0.18;
      if (camShakeMs > 0 && !getOptions().reducedMotion) {
        camShakeMs -= dt;
        camera.position.set(
          targetCamPos.x + (Math.random() - 0.5) * camShakeIntensity * 2,
          targetCamPos.y + (Math.random() - 0.5) * camShakeIntensity * 1.4,
          targetCamPos.z,
        );
      } else {
        camera.position.lerp(targetCamPos, camLerp);
      }
      currentCamLook.lerp(targetCamLook, camLerp);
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
      stageEl.removeEventListener('pointermove', onStagePointerMove);
      stageEl.removeEventListener('pointerup', onStagePointerUp);
      stageEl.removeEventListener('pointercancel', onStagePointerUp);
      unbindAbandon();
      hideShareOverlay();
      renderer.dispose();
    },
    { once: true },
  );
}
