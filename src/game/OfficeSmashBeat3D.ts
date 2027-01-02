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
const BPM = 124;
const BEAT_MS = 60_000 / BPM; // 約 483.87ms
const NOTE_LEAD_MS = BEAT_MS * 3.2; // 約 1548ms（奥から手前へ迫る時間）
const FIRST_NOTE_MS = BEAT_MS * 2;

const PERFECT_WINDOW_MS = 115;
const FEVER_PERFECT_WINDOW_MS = 145;
const GOOD_WINDOW_MS = 215;
const FEVER_DURATION_MS = 6_000;
const DESTRUCTION_100_YEN = 10_000_000;

const SPAWN_Z = -34;
const JUDGE_Z = 0;
const BASE_FOV = 60;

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
  spec: OfficeTargetSpec;
  group: THREE.Group;
  bodyGroup: THREE.Group;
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
 * 外部HDRなしで金属・ガラス反射を生む軽量プロシージャル環境マップ
 */
function buildOfficeEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1024);

  const panels: Array<{ pos: [number, number, number]; rot: [number, number, number]; size: [number, number]; color: number }> = [
    { pos: [0, 6, 0], rot: [Math.PI / 2, 0, 0], size: [14, 5], color: 0xe0f2fe },
    { pos: [-7, 2.5, 2], rot: [0, Math.PI / 2, 0], size: [9, 5], color: 0xf43f5e },
    { pos: [7, 2.5, 2], rot: [0, -Math.PI / 2, 0], size: [9, 5], color: 0xfacc15 },
    { pos: [0, 2, -9], rot: [0, 0, 0], size: [12, 4], color: 0x38bdf8 },
  ];

  for (const p of panels) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(p.size[0], p.size[1]),
      new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide }),
    );
    mesh.position.set(...p.pos);
    mesh.rotation.set(...p.rot);
    envScene.add(mesh);
  }

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/**
 * 3Dオブジェクトの上に浮かぶ高解像度ラベルスプライト（CanvasTexture）
 */
function createLabelSprite(spec: OfficeTargetSpec, fever: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;

  // 角丸バッジ背景
  ctx.fillStyle = fever ? 'rgba(136, 19, 55, 0.92)' : 'rgba(15, 23, 42, 0.9)';
  ctx.strokeStyle = fever ? '#facc15' : `#${spec.accentColor.toString(16).padStart(6, '0')}`;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(14, 14, 484, 116, 24);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 40px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${spec.icon} ${spec.label}`, 256, 56);

  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillStyle = '#fef08a';
  ctx.fillText(formatYen(spec.baseYen), 256, 102);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.9, 1);
  return sprite;
}

/**
 * 5段階の立体3Dオフィス備品＆社会人ストレスオブジェクト造形
 */
function buildOfficeMesh3D(spec: OfficeTargetSpec, fever: boolean): {
  root: THREE.Group;
  body: THREE.Group;
} {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const accentEmissive = fever ? 0xfacc15 : spec.accentColor;

  switch (spec.kind) {
    case 'sticky': {
      // Tier 1: 3D付箋キューブ群（カラフルに舞う立体付箋）
      const colors = [0xfde047, 0xf472b6, 0x38bdf8, 0x4ade80, 0xfb923c];
      for (let i = 0; i < 5; i++) {
        const note = new THREE.Mesh(
          new THREE.BoxGeometry(0.82, 0.82, 0.08),
          new THREE.MeshStandardMaterial({
            color: colors[i],
            emissive: colors[i],
            emissiveIntensity: 0.25,
            roughness: 0.4,
          }),
        );
        const angle = (i - 2) * 0.36;
        note.position.set((i - 2) * 0.34, 0.95 + Math.abs(i - 2) * 0.14, (i - 2) * 0.12);
        note.rotation.set(0.15 * i, angle, -angle * 0.5);
        body.add(note);
      }
      break;
    }

    case 'urgent': {
      // Tier 1: 急ぎチャット通知パネル＋赤い未読バッジ球
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 1.1, 0.24),
        new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: 0x0284c7,
          emissiveIntensity: 0.55,
          metalness: 0.4,
          roughness: 0.25,
        }),
      );
      panel.position.y = 1.05;
      body.add(panel);

      const bar1 = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.14, 0.06),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
      );
      bar1.position.set(-0.15, 1.2, 0.15);
      body.add(bar1);

      const bar2 = new THREE.Mesh(
        new THREE.BoxGeometry(1.0, 0.14, 0.06),
        new THREE.MeshBasicMaterial({ color: 0xbae6fd }),
      );
      bar2.position.set(-0.35, 0.92, 0.15);
      body.add(bar2);

      const badge = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 16, 16),
        new THREE.MeshStandardMaterial({
          color: 0xf43f5e,
          emissive: 0xe11d48,
          emissiveIntensity: 0.85,
          roughness: 0.2,
        }),
      );
      badge.position.set(1.0, 1.55, 0.2);
      body.add(badge);
      break;
    }

    case 'papers': {
      // Tier 2: 山積み3D稟議書タワー（傾いた書類スタック＋赤い帯）
      for (let i = 0; i < 6; i++) {
        const stack = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 0.24, 1.1),
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? 0xf8fafc : 0xe2e8f0,
            roughness: 0.6,
            metalness: 0.1,
          }),
        );
        stack.position.set(Math.sin(i * 0.8) * 0.14, 0.22 + i * 0.26, Math.cos(i) * 0.08);
        stack.rotation.y = (i - 2.5) * 0.16;
        body.add(stack);
      }
      const seal = new THREE.Mesh(
        new THREE.BoxGeometry(1.58, 0.18, 0.22),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xdc2626,
          emissiveIntensity: 0.55,
        }),
      );
      seal.position.set(0, 1.1, 0.52);
      body.add(seal);
      break;
    }

    case 'mtg': {
      // Tier 2: 金曜18時MTGカレンダー
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 1.6, 0.65),
        new THREE.MeshStandardMaterial({
          color: 0xf8fafc,
          roughness: 0.35,
          metalness: 0.15,
        }),
      );
      base.position.y = 1.0;
      body.add(base);

      const header = new THREE.Mesh(
        new THREE.BoxGeometry(1.94, 0.44, 0.7),
        new THREE.MeshStandardMaterial({
          color: 0xe11d48,
          emissive: 0xbe123c,
          emissiveIntensity: 0.6,
        }),
      );
      header.position.y = 1.66;
      body.add(header);

      const clockRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.07, 10, 24),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.65,
        }),
      );
      clockRing.position.set(0, 0.88, 0.36);
      body.add(clockRing);
      break;
    }

    case 'pc': {
      // Tier 3: 3DデスクトップPC（モニター＋光る画面＋キーボード）
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.55, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.25 }),
      );
      stand.position.set(0, 0.42, -0.15);
      body.add(stand);

      const foot = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.08, 0.55),
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8, roughness: 0.25 }),
      );
      foot.position.set(0, 0.12, -0.1);
      body.add(foot);

      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 1.35, 0.14),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.3 }),
      );
      bezel.position.set(0, 1.25, -0.1);
      body.add(bezel);

      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(1.98, 1.12),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 0.9,
          roughness: 0.1,
        }),
      );
      screen.position.set(0, 1.25, -0.02);
      body.add(screen);

      const keyboard = new THREE.Mesh(
        new THREE.BoxGeometry(1.65, 0.1, 0.58),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.4, roughness: 0.4 }),
      );
      keyboard.position.set(0, 0.14, 0.62);
      keyboard.rotation.x = 0.12;
      body.add(keyboard);
      break;
    }

    case 'printer': {
      // Tier 3: 紙詰まり複合機（本体＋赤い警告ランプ＋詰まった紙）
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(1.85, 1.65, 1.4),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.25, roughness: 0.4 }),
      );
      chassis.position.y = 0.92;
      body.add(chassis);

      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(1.88, 0.22, 1.42),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.3 }),
      );
      lid.position.y = 1.82;
      body.add(lid);

      const errorLed = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 12, 12),
        new THREE.MeshStandardMaterial({
          color: 0xff2a55,
          emissive: 0xff1144,
          emissiveIntensity: 1.4,
        }),
      );
      errorLed.position.set(0.68, 1.62, 0.74);
      body.add(errorLed);

      const jammedPaper = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.04, 0.85),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfef08a, emissiveIntensity: 0.2 }),
      );
      jammedPaper.position.set(-0.15, 1.38, 0.95);
      jammedPaper.rotation.set(0.35, 0.2, -0.18);
      body.add(jammedPaper);
      break;
    }

    case 'chair': {
      // Tier 4: 3D社長の革張り椅子（座面＋ハイバック＋肘掛け＋クローム脚）
      const leatherMat = new THREE.MeshStandardMaterial({
        color: 0x5c1d0c,
        emissive: 0x3b0f05,
        emissiveIntensity: 0.25,
        roughness: 0.32,
        metalness: 0.25,
      });
      const chromeMat = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        metalness: 0.92,
        roughness: 0.14,
      });

      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, 1.35), leatherMat);
      seat.position.y = 0.85;
      body.add(seat);

      const backrest = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.65, 0.28), leatherMat);
      backrest.position.set(0, 1.75, -0.55);
      backrest.rotation.x = -0.12;
      body.add(backrest);

      for (const sx of [-0.78, 0.78]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.15), chromeMat);
        arm.position.set(sx, 1.24, 0);
        body.add(arm);
      }

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.75, 12), chromeMat);
      pole.position.y = 0.42;
      body.add(pole);

      const star = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.88, 0.1, 5), chromeMat);
      star.position.y = 0.08;
      body.add(star);
      break;
    }

    case 'table': {
      // Tier 4: 3D大会議テーブル（ちゃぶ台返し対象）
      const woodMat = new THREE.MeshStandardMaterial({
        color: 0x92400e,
        emissive: 0x451a03,
        emissiveIntensity: 0.25,
        roughness: 0.35,
        metalness: 0.2,
      });
      const legMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.85,
        roughness: 0.2,
      });

      const top = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.2, 1.5), woodMat);
      top.position.y = 1.15;
      body.add(top);

      for (const [lx, lz] of [
        [-1.18, -0.56],
        [1.18, -0.56],
        [-1.18, 0.56],
        [1.18, 0.56],
      ]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.14), legMat);
        leg.position.set(lx, 0.55, lz);
        body.add(leg);
      }

      const mug = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.12, 0.28, 12),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.4 }),
      );
      mug.position.set(0.65, 1.39, 0.22);
      body.add(mug);
      break;
    }

    case 'glassroom': {
      // Tier 5: 3Dガラス張り会議室（半透明反射ガラスキューブ＋ネオン枠＋内部テーブル）
      const glassCube = new THREE.Mesh(
        new THREE.BoxGeometry(2.7, 2.1, 2.1),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: accentEmissive,
          emissiveIntensity: 0.28,
          metalness: 0.85,
          roughness: 0.08,
          transparent: true,
          opacity: 0.42,
        }),
      );
      glassCube.position.y = 1.15;
      body.add(glassCube);

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(2.74, 2.14, 2.14)),
        new THREE.LineBasicMaterial({ color: fever ? 0xfacc15 : 0xf43f5e }),
      );
      edges.position.y = 1.15;
      body.add(edges);

      const miniTable = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.55, 0.8),
        new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.5, roughness: 0.3 }),
      );
      miniTable.position.y = 0.55;
      body.add(miniTable);
      break;
    }

    case 'hqsign': {
      // Tier 5: 光る本社ビル看板（黄金モニュメント）
      const pillarMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.9,
        roughness: 0.18,
      });
      for (const sx of [-1.05, 1.05]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 0.22), pillarMat);
        p.position.set(sx, 1.1, 0);
        body.add(p);
      }

      const board = new THREE.Mesh(
        new THREE.BoxGeometry(2.85, 1.25, 0.36),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xd97706,
          emissiveIntensity: 0.85,
          metalness: 0.85,
          roughness: 0.18,
        }),
      );
      board.position.y = 1.68;
      body.add(board);

      const crown = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.45, 0),
        new THREE.MeshStandardMaterial({
          color: 0xf43f5e,
          emissive: 0xe11d48,
          emissiveIntensity: 1.0,
          metalness: 0.7,
          roughness: 0.2,
        }),
      );
      crown.position.y = 2.65;
      body.add(crown);
      break;
    }
  }

  // 足元に発光ベースリングを追加して視認性とスピード感をアップ
  const baseGlow = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.28, 28),
    new THREE.MeshBasicMaterial({
      color: accentEmissive,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    }),
  );
  baseGlow.rotation.x = -Math.PI / 2;
  baseGlow.position.y = 0.04;
  body.add(baseGlow);

  // オブジェクト上部に名前＆金額スプライトを浮かせる
  const label = createLabelSprite(spec, fever);
  label.position.set(0, spec.tier >= 4 ? 3.25 : 2.55, 0);
  root.add(label);

  const scaleBoost = 1 + spec.tier * 0.08;
  body.scale.setScalar(scaleBoost);

  return { root, body };
}

/**
 * #08 OFFICE SMASH BEAT — Three.js WebGL 3D リズムオフィス大壊滅ゲーム
 */
export function mountOfficeSmashBeat3D(root: HTMLElement): void {
  const testMode = isTestMode();
  const roundDurationMs = testMode ? TEST_DURATION_MS : NORMAL_DURATION_MS;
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

      <div class="osb3d-hud" id="osb3d-hud">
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

      <div class="osb3d-fever-banner osb3d-hidden" id="osb3d-fever-banner">
        🔥 理性ゼロ・ちゃぶ台大爆発フィーバー!! (×2.5) 🔥
      </div>

      <div class="osb3d-center-fx">
        <div class="osb3d-combo-box" id="osb3d-combo-box">
          <div class="osb3d-combo-num" id="osb3d-combo-num">0</div>
          <div class="osb3d-combo-sub">COMBO</div>
        </div>
        <div class="osb3d-judge" id="osb3d-judge"></div>
        <div class="osb3d-float-yen" id="osb3d-float-yen"></div>
      </div>

      <div class="osb3d-bottom-hint" id="osb3d-bottom-hint">
        👆 画面どこでもタップ / SPACE で 3D 粉砕スマッシュ！
      </div>

      <div class="osb3d-overlay" id="osb3d-title">
        <div class="osb3d-card osb3d-title-card">
          <div class="osb3d-kicker">THREE.JS 3D / BPM 124 / 30秒ストレス発散</div>
          <h2>OFFICE SMASH<br/>BEAT 3D</h2>
          <div class="osb3d-subtitle">オフィス大壊滅ビート 3D</div>
          <p class="osb3d-desc">
            迫り来る3Dオフィス備品をビートに合わせて親指1本で粉砕！<br/>
            📝付箋 → 💻PC → 🪑社長椅子 → 🏢ガラス会議室<br/>
            キチゲ100%で【ちゃぶ台大爆発フィーバー】発動！
          </p>
          <div class="osb3d-best" id="osb3d-title-best"></div>
          <button type="button" class="osb3d-cta-btn" id="osb3d-start-btn">▶ タップ / SPACE で出社（3D破壊開始）</button>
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
  const yenEl = root.querySelector<HTMLElement>('#osb3d-yen')!;
  const timerEl = root.querySelector<HTMLElement>('#osb3d-timer')!;
  const muteBtn = root.querySelector<HTMLButtonElement>('#osb3d-mute-btn')!;
  const rateEl = root.querySelector<HTMLElement>('#osb3d-rate')!;
  const timeFillEl = root.querySelector<HTMLElement>('#osb3d-time-fill')!;
  const feverLabelEl = root.querySelector<HTMLElement>('#osb3d-fever-label')!;
  const tierBadgeEl = root.querySelector<HTMLElement>('#osb3d-tier-badge')!;
  const feverFillEl = root.querySelector<HTMLElement>('#osb3d-fever-fill')!;
  const feverBannerEl = root.querySelector<HTMLElement>('#osb3d-fever-banner')!;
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
  // Three.js WebGL 3D オフィス破壊空間の構築
  // ---------------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0f22);
  scene.fog = new THREE.FogExp2(0x0b0f22, 0.024);

  const camera = new THREE.PerspectiveCamera(
    BASE_FOV,
    GAME_WIDTH / GAME_HEIGHT,
    0.1,
    120,
  );
  const baseCamPos = new THREE.Vector3(0, 3.15, 6.4);
  camera.position.copy(baseCamPos);
  camera.lookAt(0, 0.9, -10);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  hostEl.appendChild(renderer.domElement);

  const envMap = buildOfficeEnvMap(renderer);
  scene.environment = envMap;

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

  // ライティング（FEVER時にネオン赤・金・レインボーへ動的変化）
  const ambientLight = new THREE.AmbientLight(0x94a3b8, 0.95);
  scene.add(ambientLight);

  const keyLight = new THREE.DirectionalLight(0x7dd3fc, 1.8);
  keyLight.position.set(5, 11, 7);
  scene.add(keyLight);

  const feverLightLeft = new THREE.PointLight(0xf43f5e, 2.4, 34);
  feverLightLeft.position.set(-4.5, 4.2, -3);
  scene.add(feverLightLeft);

  const feverLightRight = new THREE.PointLight(0xfacc15, 2.4, 34);
  feverLightRight.position.set(4.5, 4.2, -3);
  scene.add(feverLightRight);

  // 3Dオフィス床＋ビートスクロールグリッド
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.45,
    roughness: 0.45,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 90), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -24);
  scene.add(floor);

  const gridHelper = new THREE.GridHelper(24, 30, 0x38bdf8, 0x1e293b);
  gridHelper.position.set(0, 0.01, -22);
  gridHelper.scale.z = 2.6;
  scene.add(gridHelper);

  // サイドネオンレール＆オフィス柱（奥から手前へ流れる）
  const railMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 });
  for (const rx of [-2.4, 2.4]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 80), railMat);
    rail.position.set(rx, 0.03, -24);
    scene.add(rail);
  }

  const corridorArches: THREE.Group[] = [];
  const archMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.45,
    metalness: 0.6,
    roughness: 0.3,
  });
  for (let i = 0; i < 8; i++) {
    const archGroup = new THREE.Group();
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.2, 0.32), archMat);
    leftPillar.position.set(-4.2, 2.6, 0);
    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.2, 0.32), archMat);
    rightPillar.position.set(4.2, 2.6, 0);
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.24, 0.32), archMat);
    topBeam.position.set(0, 5.2, 0);
    archGroup.add(leftPillar, rightPillar, topBeam);
    archGroup.position.z = -i * 6.5;
    scene.add(archGroup);
    corridorArches.push(archGroup);
  }

  // 3Dジャッジリング（z = 0、BPM 124 で脈動発光）
  const judgeRingMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xf43f5e,
    emissiveIntensity: 0.95,
    metalness: 0.5,
    roughness: 0.2,
  });
  const judgeRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.085, 14, 48), judgeRingMat);
  judgeRing.rotation.x = Math.PI / 2;
  judgeRing.position.set(0, 0.08, JUDGE_Z);
  scene.add(judgeRing);

  const judgeInnerRingMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.85,
  });
  const judgeInnerRing = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.045, 10, 40), judgeInnerRingMat);
  judgeInnerRing.rotation.x = Math.PI / 2;
  judgeInnerRing.position.set(0, 0.1, JUDGE_Z);
  scene.add(judgeInnerRing);

  const judgeLaser = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.05, 0.1),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.85 }),
  );
  judgeLaser.position.set(0, 0.06, JUDGE_Z);
  scene.add(judgeLaser);

  // タイトル画面用の回転3Dショーケース（真っ黒画面を防ぎ3D感を即訴求）
  const titleShowcase = buildOfficeMesh3D(TARGET_TIERS[2][0], false).body;
  titleShowcase.position.set(0, 0.3, -2.5);
  scene.add(titleShowcase);

  // ---------------------------------------------------------------------------
  // ゲーム状態
  // ---------------------------------------------------------------------------
  let phase: GamePhase = 'title';
  let score = 0;
  let elapsedMs = 0;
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

  let camShakeMs = 0;
  let camShakeIntensity = 0;
  let fovPunch = 0;
  let judgePulseScale = 1;

  // game-feedback スキル準拠: 連打時に前のアニメーションを即座に置き換えるハンドル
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

  const clearFinishTimers = () => {
    for (const id of finishTimeouts) {
      window.clearTimeout(id);
    }
    finishTimeouts = [];
  };

  const clearNotesAndFx = () => {
    for (const n of notes) {
      scene.remove(n.group);
    }
    notes = [];
    for (const d of debrisList) {
      scene.remove(d.mesh);
    }
    debrisList = [];
    for (const s of shockwaves) {
      scene.remove(s.mesh);
    }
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
      new THREE.TorusGeometry(0.9, 0.08, 10, 32),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
      }),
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
  ) => {
    const actualCount = getOptions().reducedMotion
      ? Math.max(4, Math.round(count * 0.3))
      : count;

    for (let i = 0; i < actualCount; i++) {
      const shapeType = i % 3;
      const geo =
        shapeType === 0
          ? new THREE.BoxGeometry(
              0.22 + Math.random() * 0.34,
              0.16 + Math.random() * 0.28,
              0.14 + Math.random() * 0.26,
            )
          : shapeType === 1
            ? new THREE.TetrahedronGeometry(0.22 + Math.random() * 0.22)
            : new THREE.BoxGeometry(0.45, 0.05, 0.35);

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
        x + (Math.random() - 0.5) * 1.4,
        y + 0.5 + Math.random() * 1.2,
        z + (Math.random() - 0.5) * 0.8,
      );
      scene.add(mesh);

      const spread = explosive ? 13 : 9;
      debrisList.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * spread,
          3.8 + Math.random() * (explosive ? 8.2 : 5.8),
          (Math.random() * 0.85 + 0.25) * (explosive ? 11 : 7.5), // 手前カメラ方向へ爽快に吹っ飛ぶ
        ),
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        ),
        lifeMs: 0,
        maxLifeMs: explosive ? 950 : 720,
      });
    }
  };

  // game-feedback 原則1: 単発成功150ms弾み（連打時は前の動きを上書き）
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

    if (getOptions().reducedMotion) {
      return;
    }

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

  // game-feedback 原則2: 連続成功の節目（5/10/15...）で600ms光・粒子展開
  const playComboMilestone600ms = (comboCount: number) => {
    judgeEl.textContent = `★ ${comboCount} COMBO!! ★`;
    judgeEl.style.color = '#fef08a';

    if (getOptions().reducedMotion) {
      return;
    }

    comboAnim?.cancel();
    comboAnim = comboBoxEl.animate(
      [
        { transform: 'scale(1.42)', filter: 'drop-shadow(0 0 18px #facc15)' },
        { transform: 'scale(1)', filter: 'drop-shadow(0 0 0px transparent)' },
      ],
      { duration: 600, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );

    spawnShockwave3D(0, 0.5, JUDGE_Z, 0xfef08a, 4.4, 600);
    spawnShatterDebris3D(0, 1.2, JUDGE_Z, 0xfacc15, 0xf43f5e, 14, true);
  };

  // game-feedback 原則3: 30秒完走時1.3秒特大達成演出（即リトライ受付）
  const playFinishCelebration1300ms = () => {
    clearFinishTimers();
    if (getOptions().reducedMotion) {
      return;
    }

    resultCardEl.animate(
      [
        { transform: 'scale(0.92)', boxShadow: '0 0 42px rgba(250, 204, 21, 0.9)' },
        { transform: 'scale(1)', boxShadow: '0 20px 54px rgba(0, 0, 0, 0.55)' },
      ],
      { duration: 1300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );

    const bursts: Array<{ delay: number; x: number; y: number; z: number; c1: number; c2: number }> = [
      { delay: 0, x: -2.2, y: 1.8, z: -2, c1: 0xfacc15, c2: 0xf43f5e },
      { delay: 260, x: 2.2, y: 2.0, z: -3, c1: 0x38bdf8, c2: 0xfef08a },
      { delay: 560, x: 0, y: 2.4, z: -1, c1: 0xe879f9, c2: 0xfacc15 },
      { delay: 880, x: -1.8, y: 1.6, z: -4, c1: 0xf43f5e, c2: 0x38bdf8 },
      { delay: 1180, x: 0, y: 1.2, z: 0, c1: 0xfef08a, c2: 0xf43f5e },
    ];

    for (const b of bursts) {
      const id = window.setTimeout(() => {
        if (phase !== 'gameover') return;
        spawnShockwave3D(b.x, b.y * 0.4, b.z, b.c1, 4.6, 520);
        spawnShatterDebris3D(b.x, b.y, b.z, b.c1, b.c2, 14, true);
      }, b.delay);
      finishTimeouts.push(id);
    }
  };

  const getDestructionRate = () =>
    Math.min(999, Math.round((score / DESTRUCTION_100_YEN) * 100));

  const getNearestNoteInfo = (): { deltaMs: number; noteId: number | null } => {
    let bestDelta = 9999;
    let bestAbs = Number.POSITIVE_INFINITY;
    let bestId: number | null = null;
    for (const n of notes) {
      if (n.resolved) continue;
      const d = n.hitTimeMs - elapsedMs;
      const abs = Math.abs(d);
      if (abs < bestAbs) {
        bestAbs = abs;
        bestDelta = d;
        bestId = n.id;
      }
    }
    return { deltaMs: Math.round(bestDelta), noteId: bestId };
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
      ? '🔥 理性ゼロ・ちゃぶ台フィーバー!! (×2.5)'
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
        engine: 'threejs-3d',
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
      if (hitTimeMs > horizonMs || hitTimeMs > stopSpawningAfterMs) {
        break;
      }

      const tier = getTierForCombo(combo, feverActive);
      const candidates = TARGET_TIERS[tier];
      const spec = candidates[nextNoteIndex % candidates.length];
      const { root: noteGroup, body } = buildOfficeMesh3D(spec, feverActive);
      noteGroup.position.set(0, 0, SPAWN_Z);
      scene.add(noteGroup);

      notes.push({
        id: nextNoteId++,
        hitTimeMs,
        spec,
        group: noteGroup,
        bodyGroup: body,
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
    sound.playFeverTrigger();
    triggerHaptic([30, 30, 60]);

    if (!getOptions().reducedMotion) {
      camShakeMs = 260;
      camShakeIntensity = 0.24;
      fovPunch = 7.5;
      spawnShockwave3D(0, 0.3, JUDGE_Z, 0xfacc15, 5.2, 580);
      spawnShatterDebris3D(0, 1.5, JUDGE_Z, 0xfacc15, 0xf43f5e, 22, true);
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
      if (feverGauge >= 100) {
        activateFever();
      }
    }

    sound.playOfficeSmash(spec.tier, combo, isPerfect, feverActive);
    triggerHaptic(isPerfect ? 16 : 8);

    // 3D破片粉砕＋ショックウェーブ＋カメラシェイク＆FOVパンチ
    spawnShatterDebris3D(
      hitPos.x,
      hitPos.y,
      hitPos.z,
      spec.primaryColor,
      feverActive ? 0xfacc15 : spec.accentColor,
      feverActive ? 22 : isPerfect ? 18 : 12,
      feverActive || isPerfect,
    );
    spawnShockwave3D(
      hitPos.x,
      0.16,
      hitPos.z,
      feverActive ? 0xfacc15 : isPerfect ? 0xf43f5e : spec.accentColor,
      feverActive ? 4.4 : isPerfect ? 3.5 : 2.6,
    );

    if (!getOptions().reducedMotion) {
      camShakeMs = feverActive ? 150 : isPerfect ? 110 : 70;
      camShakeIntensity = feverActive ? 0.2 : isPerfect ? 0.13 : 0.07;
      fovPunch = feverActive ? 5.5 : isPerfect ? 3.8 : 2.0;
      judgePulseScale = 1.26;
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
    cleared = true;
    gameOverAtMs = performance.now();
    feverBannerEl.classList.add('osb3d-hidden');

    for (const n of notes) {
      scene.remove(n.group);
    }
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
    bottomHintEl.classList.add('osb3d-hidden');
    sound.playFinishFanfare();
    playFinishCelebration1300ms();

    const customShareText = `【OFFICE SMASH BEAT 3D】30秒で3Dオフィスを${formatYen(score)}破壊！（壊滅率${rate}%・最大${maxCombo}コンボ）称号「${titleName}」 #OfficeSmashBeat #AIGameFactory`;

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

  const startRound = (isRetry: boolean) => {
    clearFinishTimers();
    clearNotesAndFx();
    hideShareOverlay();

    if (isRetry) {
      retryCount += 1;
      telemetry.track('retry', { retryCount });
    }

    phase = 'playing';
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

    titleShowcase.visible = false;
    titleOverlay.classList.add('osb3d-hidden');
    overOverlay.classList.add('osb3d-hidden');
    bottomHintEl.classList.remove('osb3d-hidden');
    feverBannerEl.classList.add('osb3d-hidden');
    judgeEl.textContent = '';
    floatYenEl.textContent = '';

    sound.playStart();
    telemetry.track('game_start', {
      retryCount,
      isTestMode: testMode,
      engine: 'threejs-3d',
    });

    spawnUpcomingNotes();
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
    trySmash();
  };

  // 入力バインド（スマホ片手どこでもタップ＋PCクリック・Space・Enter）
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
      // モーダル（ランキング・オプション・初回ガイド）が開いている間は奪わない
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
    engine: 'threejs-3d',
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
  const bgNormal = new THREE.Color(0x0b0f22);
  const bgFever = new THREE.Color(0x2a0616);

  const tick = (now: number) => {
    rafId = window.requestAnimationFrame(tick);
    const dt = Math.min(now - lastFrameMs, 50);
    lastFrameMs = now;
    const sec = dt / 1000;

    // タイトル待機中の3Dショーケース回転
    if (phase === 'title') {
      titleShowcase.visible = true;
      titleShowcase.rotation.y += sec * 1.1;
      titleShowcase.position.y = 0.35 + Math.sin(now * 0.003) * 0.14;
    }

    if (phase === 'playing') {
      elapsedMs += dt;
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
            judgePulseScale = feverActive ? 1.2 : 1.12;
          }
          nextBeatIndex += 1;
        }

        spawnUpcomingNotes();

        // 3Dノートを奥(SPAWN_Z)からジャッジリング(JUDGE_Z)へ滑らかに移動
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
          n.bodyGroup.rotation.y = Math.sin(now * 0.004 + n.id) * 0.22;

          if (deltaMs < -GOOD_WINDOW_MS) {
            n.resolved = true;
            scene.remove(n.group);
            notes.splice(i, 1);
            registerMiss('スルー MISS');
          }
        }

        // オフィス柱＆床グリッドを手前へスクロール
        const scrollSpeed = feverActive ? 22 : 15;
        for (const arch of corridorArches) {
          arch.position.z += scrollSpeed * sec;
          if (arch.position.z > 6) {
            arch.position.z -= 8 * 6.5;
          }
        }
        gridHelper.position.z = -22 + ((elapsedMs * 0.014) % 2.4);

        syncHudAndState();
      }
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

    // ジャッジリング脈動の減衰
    judgePulseScale += (1 - judgePulseScale) * Math.min(1, sec * 12);
    judgeRing.scale.setScalar(judgePulseScale);
    judgeInnerRing.scale.setScalar(1 + (judgePulseScale - 1) * 0.65);

    // 3D破片の物理シミュレーション（重力＋床バウンド＋回転）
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

    // カメラシェイク＆FOVパンチ
    if (camShakeMs > 0 && !getOptions().reducedMotion) {
      camShakeMs -= dt;
      camera.position.set(
        baseCamPos.x + (Math.random() - 0.5) * camShakeIntensity * 2,
        baseCamPos.y + (Math.random() - 0.5) * camShakeIntensity * 1.4,
        baseCamPos.z,
      );
    } else {
      camera.position.lerp(baseCamPos, 0.2);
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
      envMap.dispose();
      renderer.dispose();
    },
    { once: true },
  );
}
