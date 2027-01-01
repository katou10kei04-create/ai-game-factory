import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { bindPrimaryAction } from '../core/input';
import {
  ensureCommonTextures,
  spawnBurst,
  spawnFloatingText,
  spawnShockwave,
} from '../core/juice';
import { getOptions } from '../core/options';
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
const NOTE_LEAD_MS = BEAT_MS * 3; // 約 1451.6ms（3拍かけて降下）
const FIRST_NOTE_MS = BEAT_MS * 2; // 開始2拍目で最初のターゲット到達

const PERFECT_WINDOW_MS = 115;
const FEVER_PERFECT_WINDOW_MS = 145;
const GOOD_WINDOW_MS = 215;
const FEVER_DURATION_MS = 6_000;
const DESTRUCTION_100_YEN = 10_000_000; // 1,000万円でオフィス壊滅率100%

const CENTER_X = GAME_WIDTH / 2;
const SPAWN_Y = 208;
const JUDGE_Y = 648;

interface OfficeTargetSpec {
  tier: number;
  icon: string;
  label: string;
  baseYen: number;
  cardColor: number;
  accentColor: number;
}

const TARGET_TIERS: OfficeTargetSpec[][] = [
  [
    {
      tier: 0,
      icon: '📝',
      label: '仕様変更の付箋',
      baseYen: 6_000,
      cardColor: 0x1e293b,
      accentColor: 0x38bdf8,
    },
    {
      tier: 0,
      icon: '💬',
      label: '急ぎでお願いします',
      baseYen: 9_000,
      cardColor: 0x1e293b,
      accentColor: 0x22d3ee,
    },
  ],
  [
    {
      tier: 1,
      icon: '📚',
      label: '山積み稟議書',
      baseYen: 18_000,
      cardColor: 0x1e1b4b,
      accentColor: 0x818cf8,
    },
    {
      tier: 1,
      icon: '📅',
      label: '金曜18時のMTG',
      baseYen: 26_000,
      cardColor: 0x31102f,
      accentColor: 0xe879f9,
    },
  ],
  [
    {
      tier: 2,
      icon: '💻',
      label: '社内ノートPC',
      baseYen: 45_000,
      cardColor: 0x172554,
      accentColor: 0x60a5fa,
    },
    {
      tier: 2,
      icon: '🖨️',
      label: '紙詰まり複合機',
      baseYen: 62_000,
      cardColor: 0x2e1065,
      accentColor: 0xc084fc,
    },
  ],
  [
    {
      tier: 3,
      icon: '🪑',
      label: '社長の革張り椅子',
      baseYen: 85_000,
      cardColor: 0x431407,
      accentColor: 0xfb923c,
    },
    {
      tier: 3,
      icon: '🪵',
      label: '大会議テーブル',
      baseYen: 110_000,
      cardColor: 0x451a03,
      accentColor: 0xfbbf24,
    },
  ],
  [
    {
      tier: 4,
      icon: '🏢',
      label: 'ガラス張り会議室',
      baseYen: 130_000,
      cardColor: 0x4c0519,
      accentColor: 0xf43f5e,
    },
    {
      tier: 4,
      icon: '💸',
      label: '本社ビルの看板',
      baseYen: 175_000,
      cardColor: 0x450a0a,
      accentColor: 0xfacc15,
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

interface BeatNote {
  id: number;
  hitTimeMs: number;
  spec: OfficeTargetSpec;
  container: Phaser.GameObjects.Container;
  resolved: boolean;
}

interface DebrisPiece {
  rect: Phaser.GameObjects.Rectangle;
  vx: number;
  vy: number;
  vRot: number;
  lifeMs: number;
  maxLifeMs: number;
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
 * #08: OFFICE SMASH BEAT（オフィス大壊滅ビート）
 * - BPM 124 のビートに合わせてオフィス備品＆社会人ストレスを片手タップで粉砕する30秒リズム破壊ゲーム
 * - コンボで対象がデカく高額に進化し、キチゲ100%で【理性ゼロ・ちゃぶ台大爆発フィーバー】発動
 * - game-feedback スキル準拠: 単発150ms弾み・コンボ節目600ms展開・完走1.3秒特大演出
 */
export class OfficeSmashBeatScene extends Phaser.Scene {
  private readonly telemetry = new TelemetryClient(GAME_ID);
  private readonly soundEngine = new SoundEngine();
  private readonly testMode = isTestMode();
  private readonly roundDurationMs = this.testMode
    ? TEST_DURATION_MS
    : NORMAL_DURATION_MS;

  private saveData: SaveData = structuredClone(DEFAULT_SAVE);
  private phase: GamePhase = 'title';
  private score = 0; // 破壊総額（円）
  private elapsedMs = 0;
  private retryCount = 0;
  private cleared = false;
  private gameOverAtMs = 0;

  private combo = 0;
  private maxCombo = 0;
  private perfects = 0;
  private goods = 0;
  private misses = 0;

  private feverGauge = 0; // 0..100
  private feverActive = false;
  private feverRemainingMs = 0;
  private feverCount = 0;

  private nextBeatIndex = 0;
  private nextNoteIndex = 0;
  private nextNoteId = 1;
  private notes: BeatNote[] = [];
  private debris: DebrisPiece[] = [];
  private finishEffectTimers: Phaser.Time.TimerEvent[] = [];

  // Visual objects
  private bgGraphics!: Phaser.GameObjects.Graphics;
  private laneGraphics!: Phaser.GameObjects.Graphics;
  private feverBanner!: Phaser.GameObjects.Text;
  private judgeRing!: Phaser.GameObjects.Arc;
  private judgeOuterRing!: Phaser.GameObjects.Arc;
  private comboNumText!: Phaser.GameObjects.Text;
  private tierBadgeText!: Phaser.GameObjects.Text;
  private judgeLabel!: Phaser.GameObjects.Text;

  // HUD
  private scoreText!: Phaser.GameObjects.Text;
  private rateText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private muteButton!: Phaser.GameObjects.Text;
  private timeBarFill!: Phaser.GameObjects.Rectangle;
  private feverLabelText!: Phaser.GameObjects.Text;
  private feverBarFill!: Phaser.GameObjects.Rectangle;

  // Overlays
  private titleGroup!: Phaser.GameObjects.Container;
  private titleBestText!: Phaser.GameObjects.Text;
  private gameOverGroup!: Phaser.GameObjects.Container;
  private overHeading!: Phaser.GameObjects.Text;
  private overYenText!: Phaser.GameObjects.Text;
  private overTitleBadge!: Phaser.GameObjects.Text;
  private overStatsText!: Phaser.GameObjects.Text;

  private unbindInput?: () => void;
  private unbindAbandon?: () => void;
  private suppressNextAction = false;

  constructor() {
    super('OfficeSmashBeatScene');
  }

  create(): void {
    ensureCommonTextures(this);
    const loaded = loadGameSave<SaveData>(GAME_ID, SAVE_VERSION, DEFAULT_SAVE);
    this.saveData = loaded.data;

    this.cameras.main.setBackgroundColor('#0c0a1d');

    this.createArena();
    this.createHud();
    this.createOverlays();

    this.unbindInput = bindPrimaryAction(this, () => {
      if (this.suppressNextAction) {
        this.suppressNextAction = false;
        return;
      }
      this.handlePrimaryAction();
    });

    this.telemetry.track('page_open', {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      isTestMode: this.testMode,
    });

    this.unbindAbandon = this.telemetry.bindAbandonTracking(() => ({
      phase: this.phase,
      score: this.score,
      durationMs: Math.round(this.elapsedMs),
      timeBucket: getTimeBucket(this.elapsedMs, this.cleared),
      retryCount: this.retryCount,
    }));

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.clearFinishTimers();
      this.unbindInput?.();
      this.unbindAbandon?.();
      hideShareOverlay();
    });

    this.drawBackground(0);
    this.syncHudAndState();
  }

  private createArena(): void {
    this.bgGraphics = this.add.graphics().setDepth(0);
    this.laneGraphics = this.add.graphics().setDepth(2);

    // フィーバー演出バナー
    this.feverBanner = this.add
      .text(CENTER_X, 206, '🔥 理性ゼロ・ちゃぶ台大爆発フィーバー!! 🔥', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#fef08a',
        backgroundColor: '#be123c',
        padding: { x: 10, y: 4 },
      })
      .setOrigin(0.5)
      .setDepth(12)
      .setVisible(false);

    // 中央コンボ＆現在Tier表示（ノートの邪魔にならない薄め配置）
    this.comboNumText = this.add
      .text(CENTER_X, 282, '0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '56px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5)
      .setAlpha(0.28)
      .setDepth(3);

    this.add
      .text(CENTER_X, 320, 'COMBO', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#94a3b8',
        letterSpacing: 3,
      })
      .setOrigin(0.5)
      .setAlpha(0.55)
      .setDepth(3);

    this.tierBadgeText = this.add
      .text(CENTER_X, 342, TIER_BADGE_NAMES[0], {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(0.5)
      .setDepth(3);

    // 判定ライン＆ターゲットリング（スマホ親指で押しやすい下部中央）
    this.add
      .rectangle(CENTER_X, JUDGE_Y, GAME_WIDTH - 48, 3, 0xf43f5e, 0.75)
      .setDepth(4);

    this.judgeOuterRing = this.add
      .circle(CENTER_X, JUDGE_Y, 46, 0xf43f5e, 0.14)
      .setStrokeStyle(3, 0xf43f5e, 0.9)
      .setDepth(5);

    this.judgeRing = this.add
      .circle(CENTER_X, JUDGE_Y, 32, 0x0f172a, 0.65)
      .setStrokeStyle(3, 0xfef08a, 0.95)
      .setDepth(6);

    this.add
      .text(CENTER_X, JUDGE_Y, 'SMASH', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fef08a',
      })
      .setOrigin(0.5)
      .setDepth(7);

    // 判定フィードバックテキスト（150ms弾み対象）
    this.judgeLabel = this.add
      .text(CENTER_X, 552, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#fef08a',
        stroke: '#090d1a',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setDepth(18)
      .setAlpha(0);

    // 下部親指ガイド
    this.add
      .text(CENTER_X, 742, '👆 画面どこでもタップ / SPACE で粉砕！', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#cbd5e1',
      })
      .setOrigin(0.5)
      .setAlpha(0.75)
      .setDepth(8);
  }

  private createHud(): void {
    // 上部HUDカード背景（スマホの共通「← Games」「⚙️」ボタン下部 y=58 から開始して重なり防止）
    this.add
      .rectangle(CENTER_X, 122, GAME_WIDTH - 16, 124, 0x0f172a, 0.9)
      .setStrokeStyle(1.5, 0x334155, 0.9)
      .setDepth(20);

    this.add
      .text(20, 74, '本日のオフィス破壊総額', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#94a3b8',
      })
      .setOrigin(0, 0.5)
      .setDepth(21);

    this.scoreText = this.add
      .text(20, 99, '¥0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setOrigin(0, 0.5)
      .setDepth(21);

    this.timerText = this.add
      .text(332, 79, '30.0s', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(1, 0.5)
      .setDepth(21);

    this.muteButton = this.add
      .text(368, 79, this.soundEngine.isMuted() ? '🔇' : '🔊', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '19px',
      })
      .setOrigin(1, 0.5)
      .setDepth(25)
      .setInteractive({ useHandCursor: true });

    this.muteButton.on(
      'pointerdown',
      (
        _p: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData,
      ) => {
        event.stopPropagation();
        this.suppressNextAction = true;
        const muted = this.soundEngine.toggleMute();
        this.muteButton.setText(muted ? '🔇' : '🔊');
      },
    );

    this.rateText = this.add
      .text(368, 103, '壊滅率 0%', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#f472b6',
      })
      .setOrigin(1, 0.5)
      .setDepth(21);

    // 30秒タイムバー
    this.add
      .rectangle(20, 124, GAME_WIDTH - 40, 6, 0x1e293b)
      .setOrigin(0, 0.5)
      .setDepth(21);
    this.timeBarFill = this.add
      .rectangle(20, 124, GAME_WIDTH - 40, 6, 0x38bdf8)
      .setOrigin(0, 0.5)
      .setDepth(22);

    // キチゲ解放ゲージ
    this.feverLabelText = this.add
      .text(20, 145, '⚡ キチゲ解放ゲージ 0%', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fb923c',
      })
      .setOrigin(0, 0.5)
      .setDepth(21);

    this.add
      .rectangle(20, 165, GAME_WIDTH - 40, 12, 0x1e293b)
      .setOrigin(0, 0.5)
      .setStrokeStyle(1, 0x475569)
      .setDepth(21);

    this.feverBarFill = this.add
      .rectangle(20, 165, 0, 10, 0xf97316)
      .setOrigin(0, 0.5)
      .setDepth(22);
  }

  private createOverlays(): void {
    // タイトル画面
    const titleBg = this.add
      .rectangle(CENTER_X, 468, GAME_WIDTH - 32, 470, 0x0f172a, 0.94)
      .setStrokeStyle(2, 0xf43f5e, 0.9);

    const badge = this.add
      .text(CENTER_X, 270, 'BPM 124 / 30秒ストレス発散リズム', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fef08a',
        backgroundColor: '#be123c',
        padding: { x: 10, y: 4 },
      })
      .setOrigin(0.5);

    const mainTitle = this.add
      .text(CENTER_X, 326, 'OFFICE SMASH\nBEAT', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '36px',
        fontStyle: 'bold',
        color: '#f8fafc',
        align: 'center',
        lineSpacing: 2,
      })
      .setOrigin(0.5);

    const subTitle = this.add
      .text(CENTER_X, 386, 'オフィス大壊滅ビート', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#fb7185',
      })
      .setOrigin(0.5);

    const desc = this.add
      .text(
        CENTER_X,
        460,
        'ビートに合わせて親指1本でオフィスを粉砕！\n📝付箋 → 💻社内PC → 🪑社長椅子 → 🏢会議室\nキチゲ100%で【ちゃぶ台大爆発フィーバー】発動！',
        {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '13px',
          color: '#cbd5e1',
          align: 'center',
          lineSpacing: 8,
        },
      )
      .setOrigin(0.5);

    this.titleBestText = this.add
      .text(CENTER_X, 536, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#fbbf24',
        align: 'center',
      })
      .setOrigin(0.5);

    const startCta = this.add
      .text(CENTER_X, 616, '▶ タップ / SPACE で出社（破壊開始）', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#0f172a',
        backgroundColor: '#fbbf24',
        padding: { x: 16, y: 12 },
      })
      .setOrigin(0.5);

    this.tweens.add({
      targets: startCta,
      scale: { from: 0.97, to: 1.03 },
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.titleGroup = this.add
      .container(0, 0, [
        titleBg,
        badge,
        mainTitle,
        subTitle,
        desc,
        this.titleBestText,
        startCta,
      ])
      .setDepth(35);

    this.refreshTitleBestText();

    // リザルト画面（上部HUD y=184 と下部シェアバーの間に収める）
    const overBg = this.add
      .rectangle(CENTER_X, 412, GAME_WIDTH - 28, 424, 0x0f172a, 0.95)
      .setStrokeStyle(2.5, 0xfbbf24, 0.95);

    this.overHeading = this.add
      .text(CENTER_X, 236, '定時退社完了!!', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '27px',
        fontStyle: 'bold',
        color: '#fef08a',
      })
      .setOrigin(0.5);

    const yenCaption = this.add
      .text(CENTER_X, 276, '本日のオフィス破壊総額', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#94a3b8',
      })
      .setOrigin(0.5);

    this.overYenText = this.add
      .text(CENTER_X, 314, '¥0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setOrigin(0.5);

    this.overTitleBadge = this.add
      .text(CENTER_X, 366, '称号：おとなしい新入社員', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffffff',
        backgroundColor: '#be123c',
        padding: { x: 14, y: 7 },
      })
      .setOrigin(0.5);

    this.overStatsText = this.add
      .text(CENTER_X, 460, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        color: '#e2e8f0',
        align: 'center',
        lineSpacing: 7,
      })
      .setOrigin(0.5);

    const retryPrompt = this.add
      .text(CENTER_X, 574, '🔁 タップ / SPACE でもう一回ぶっ壊す！', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#0f172a',
        backgroundColor: '#38bdf8',
        padding: { x: 16, y: 11 },
      })
      .setOrigin(0.5);

    this.gameOverGroup = this.add
      .container(0, 0, [
        overBg,
        this.overHeading,
        yenCaption,
        this.overYenText,
        this.overTitleBadge,
        this.overStatsText,
        retryPrompt,
      ])
      .setDepth(35)
      .setVisible(false);
  }

  private refreshTitleBestText(): void {
    if (this.saveData.bestYen > 0) {
      this.titleBestText.setText(
        `自己ベスト: ${formatYen(this.saveData.bestYen)}\n累計破壊額: ${formatYen(this.saveData.totalDestroyedYen)}`,
      );
    } else {
      this.titleBestText.setText('30秒でどれだけ会社を壊滅できるか挑戦！');
    }
  }

  private handlePrimaryAction(): void {
    this.soundEngine.unlock();

    if (this.phase === 'title') {
      this.startRound(false);
      return;
    }

    if (this.phase === 'gameover') {
      // クリア直後の誤連打防止（?testMode=1 は 0ms、本番も短い 280ms で即リトライ可）
      const cooldownMs = this.testMode ? 0 : 280;
      if (this.time.now - this.gameOverAtMs < cooldownMs) {
        return;
      }
      this.startRound(true);
      return;
    }

    this.trySmash();
  }

  private startRound(isRetry: boolean): void {
    this.clearFinishTimers();
    this.clearNotesAndDebris();
    hideShareOverlay();

    if (isRetry) {
      this.retryCount += 1;
      this.telemetry.track('retry', { retryCount: this.retryCount });
    }

    this.phase = 'playing';
    this.score = 0;
    this.elapsedMs = 0;
    this.cleared = false;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfects = 0;
    this.goods = 0;
    this.misses = 0;
    this.feverGauge = 0;
    this.feverActive = false;
    this.feverRemainingMs = 0;
    this.feverCount = 0;
    this.nextBeatIndex = 0;
    this.nextNoteIndex = 0;

    this.titleGroup.setVisible(false);
    this.gameOverGroup.setVisible(false);
    this.feverBanner.setVisible(false);
    this.judgeLabel.setAlpha(0);

    this.soundEngine.playStart();
    this.telemetry.track('game_start', {
      retryCount: this.retryCount,
      isTestMode: this.testMode,
    });

    // 開始直後に最初の数拍分のノートを先行スポーン
    this.spawnUpcomingNotes();
    this.syncHudAndState();
  }

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs, 50);

    this.updateDebris(dt);

    if (this.phase !== 'playing') {
      return;
    }

    this.elapsedMs += dt;

    // 30秒（テスト時は2.5秒）完走チェック
    if (this.elapsedMs >= this.roundDurationMs) {
      this.elapsedMs = this.roundDurationMs;
      this.finishRound();
      return;
    }

    // フィーバータイマー進行
    if (this.feverActive) {
      this.feverRemainingMs -= dt;
      this.feverGauge = Math.max(
        0,
        Math.round((this.feverRemainingMs / FEVER_DURATION_MS) * 100),
      );
      if (this.feverRemainingMs <= 0) {
        this.feverActive = false;
        this.feverRemainingMs = 0;
        this.feverGauge = 0;
        this.feverBanner.setVisible(false);
      }
    }

    // BPM 124 ビート同期（キック / スネア / ハイハット + ビジュアル脈動）
    const currentBeat = Math.floor(this.elapsedMs / BEAT_MS);
    while (this.nextBeatIndex <= currentBeat) {
      this.triggerBeatPulse(this.nextBeatIndex);
      this.nextBeatIndex += 1;
    }

    // ノートスポーン＆移動＆見逃し判定
    this.spawnUpcomingNotes();
    this.updateNotes();

    const beatPhase = (this.elapsedMs % BEAT_MS) / BEAT_MS;
    this.drawBackground(beatPhase);
    this.syncHudAndState();
  }

  private triggerBeatPulse(beatIdx: number): void {
    const step = beatIdx % 4;
    if (step === 0 || step === 2) {
      this.soundEngine.playBeatKick(this.feverActive);
    } else {
      this.soundEngine.playBeatSnare(this.feverActive);
    }
    this.soundEngine.playBeatHiHat(step % 2 === 1);

    if (!getOptions().reducedMotion) {
      this.tweens.killTweensOf(this.judgeOuterRing);
      this.judgeOuterRing.setScale(this.feverActive ? 1.2 : 1.12);
      this.tweens.add({
        targets: this.judgeOuterRing,
        scale: 1,
        duration: 180,
        ease: 'Quad.easeOut',
      });
    }
  }

  private spawnUpcomingNotes(): void {
    const horizonMs = this.elapsedMs + NOTE_LEAD_MS;
    const stopSpawningAfterMs = this.roundDurationMs - 220;

    while (true) {
      const hitTimeMs = FIRST_NOTE_MS + this.nextNoteIndex * BEAT_MS;
      if (hitTimeMs > horizonMs || hitTimeMs > stopSpawningAfterMs) {
        break;
      }

      const tier = getTierForCombo(this.combo, this.feverActive);
      const candidates = TARGET_TIERS[tier];
      const spec = candidates[this.nextNoteIndex % candidates.length];
      const note = this.createNoteVisual(this.nextNoteId++, hitTimeMs, spec);
      this.notes.push(note);
      this.nextNoteIndex += 1;
    }
  }

  private createNoteVisual(
    id: number,
    hitTimeMs: number,
    spec: OfficeTargetSpec,
  ): BeatNote {
    const width = 204 + spec.tier * 12;
    const height = 60 + spec.tier * 4;
    const strokeColor = this.feverActive ? 0xfacc15 : spec.accentColor;

    const bg = this.add
      .rectangle(0, 0, width, height, spec.cardColor, 0.96)
      .setStrokeStyle(this.feverActive ? 3 : 2, strokeColor, 1);

    const icon = this.add
      .text(-width / 2 + 28, 0, spec.icon, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: `${26 + spec.tier * 2}px`,
      })
      .setOrigin(0.5);

    const label = this.add
      .text(-width / 2 + 54, -10, spec.label, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0, 0.5);

    const price = this.add
      .text(-width / 2 + 54, 12, formatYen(spec.baseYen), {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fef08a',
      })
      .setOrigin(0, 0.5);

    const container = this.add
      .container(CENTER_X, SPAWN_Y, [bg, icon, label, price])
      .setDepth(10);

    return {
      id,
      hitTimeMs,
      spec,
      container,
      resolved: false,
    };
  }

  private updateNotes(): void {
    const travelDistance = JUDGE_Y - SPAWN_Y;

    for (let i = this.notes.length - 1; i >= 0; i--) {
      const note = this.notes[i];
      if (note.resolved) {
        note.container.destroy();
        this.notes.splice(i, 1);
        continue;
      }

      const deltaMs = note.hitTimeMs - this.elapsedMs;
      const progress = 1 - deltaMs / NOTE_LEAD_MS;
      const y = SPAWN_Y + progress * travelDistance;
      note.container.setY(y);

      // 近づくにつれて立体的に大きく見せる
      const scale = Phaser.Math.Clamp(0.68 + progress * 0.36, 0.65, 1.12);
      note.container.setScale(scale);

      // 判定ウィンドウを通り過ぎたらMISS
      if (deltaMs < -GOOD_WINDOW_MS) {
        note.resolved = true;
        note.container.destroy();
        this.notes.splice(i, 1);
        this.registerMiss('スルー MISS');
      }
    }
  }

  private trySmash(): void {
    // 最もジャッジラインに近い未処理ノートを探す
    let nearest: BeatNote | null = null;
    let nearestAbsDelta = Number.POSITIVE_INFINITY;

    for (const note of this.notes) {
      if (note.resolved) continue;
      const absDelta = Math.abs(note.hitTimeMs - this.elapsedMs);
      if (absDelta < nearestAbsDelta) {
        nearestAbsDelta = absDelta;
        nearest = note;
      }
    }

    const perfectWindow = this.feverActive
      ? FEVER_PERFECT_WINDOW_MS
      : PERFECT_WINDOW_MS;

    if (!nearest || nearestAbsDelta > GOOD_WINDOW_MS) {
      this.registerMiss('空振り MISS');
      return;
    }

    const isPerfect = nearestAbsDelta <= perfectWindow;
    const hitY = Phaser.Math.Clamp(nearest.container.y, SPAWN_Y, JUDGE_Y + 40);
    const spec = nearest.spec;

    nearest.resolved = true;
    nearest.container.destroy();
    this.notes = this.notes.filter((n) => n.id !== nearest!.id);

    this.combo += 1;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }

    if (isPerfect) {
      this.perfects += 1;
    } else {
      this.goods += 1;
    }

    // 破壊額計算: 基本額 × (PERFECT=2 / GOOD=1) × コンボ補正 × (FEVER=2.5)
    const judgeMult = isPerfect ? 2 : 1;
    const comboMult = 1 + Math.min(this.combo, 30) * 0.08;
    const feverMult = this.feverActive ? 2.5 : 1;
    const gainedYen = Math.round(
      spec.baseYen * judgeMult * comboMult * feverMult,
    );
    this.score += gainedYen;

    // キチゲゲージ加算（フィーバー中でなければ）
    if (!this.feverActive) {
      this.feverGauge = Math.min(
        100,
        this.feverGauge + (isPerfect ? 14 : 7),
      );
      if (this.feverGauge >= 100) {
        this.activateFever();
      }
    }

    // SE再生
    this.soundEngine.playOfficeSmash(
      spec.tier,
      this.combo,
      isPerfect,
      this.feverActive,
    );

    // game-feedback 原則1: 単発成功は入力受理瞬間に150ms弾ませる（連打時は前を上書き）
    this.playHitBounce150ms(isPerfect);

    // 破片＆パーティクル演出
    const burstColor = this.feverActive
      ? 0xfacc15
      : isPerfect
        ? 0xf43f5e
        : spec.accentColor;

    spawnBurst(
      this,
      CENTER_X,
      hitY,
      burstColor,
      this.feverActive ? 24 : isPerfect ? 18 : 10,
      [110, 320],
    );
    spawnShockwave(
      this,
      CENTER_X,
      hitY,
      burstColor,
      this.feverActive ? 118 : isPerfect ? 86 : 58,
    );
    this.spawnOfficeDebris(CENTER_X, hitY, spec.accentColor, isPerfect);

    // フローティング破壊額（390×844内にクランプ）
    const floatX = Phaser.Math.Clamp(
      CENTER_X + Phaser.Math.Between(-56, 56),
      84,
      GAME_WIDTH - 84,
    );
    spawnFloatingText(
      this,
      floatX,
      Math.max(200, hitY - 36),
      `+${formatYen(gainedYen)}`,
      this.feverActive ? '#fef08a' : isPerfect ? '#fb7185' : '#38bdf8',
    );

    if (!getOptions().reducedMotion) {
      const shakePower = this.feverActive ? 0.011 : isPerfect ? 0.007 : 0.003;
      this.cameras.main.shake(95, shakePower);
    }

    // game-feedback 原則2: 連続成功の節目（5, 10, 15, ...）で約600msの星・光展開
    if (this.combo >= 5 && this.combo % 5 === 0) {
      this.playComboMilestone600ms(this.combo);
    }

    this.syncHudAndState();
  }

  private playHitBounce150ms(isPerfect: boolean): void {
    const labelText = this.feverActive
      ? '🔥 FEVER SMASH!!'
      : isPerfect
        ? 'PERFECT!! ×2'
        : 'GOOD!';
    const labelColor = this.feverActive
      ? '#fef08a'
      : isPerfect
        ? '#fb7185'
        : '#38bdf8';

    this.judgeLabel.setText(labelText).setColor(labelColor).setAlpha(1);

    if (getOptions().reducedMotion) {
      // 動きを減らす設定時は静的な色と文字で明確に伝える
      this.scoreText.setScale(1);
      this.judgeRing.setScale(1);
      this.judgeLabel.setScale(1);
      return;
    }

    // 連打時は前の動きを即座に置き換える
    this.tweens.killTweensOf(this.scoreText);
    this.scoreText.setScale(1.22);
    this.tweens.add({
      targets: this.scoreText,
      scale: 1,
      duration: 150,
      ease: 'Back.easeOut',
    });

    this.tweens.killTweensOf(this.judgeRing);
    this.judgeRing.setScale(isPerfect ? 1.28 : 1.16);
    this.tweens.add({
      targets: this.judgeRing,
      scale: 1,
      duration: 150,
      ease: 'Quad.easeOut',
    });

    this.tweens.killTweensOf(this.judgeLabel);
    this.judgeLabel.setScale(isPerfect ? 1.26 : 1.12);
    this.tweens.add({
      targets: this.judgeLabel,
      scale: 1,
      duration: 150,
      ease: 'Back.easeOut',
    });
  }

  private playComboMilestone600ms(comboCount: number): void {
    const reduced = getOptions().reducedMotion;

    spawnFloatingText(
      this,
      CENTER_X,
      362,
      `★ ${comboCount} COMBO!! ★`,
      '#fef08a',
    );

    if (reduced) {
      return;
    }

    // 約600msかけて星・光パーティクルと衝撃波を広げる
    spawnBurst(this, CENTER_X, 260, 0xfef08a, 24, [120, 340]);
    spawnShockwave(this, CENTER_X, 260, 0xfef08a, 145);

    const ring = this.add
      .circle(CENTER_X, 260, 20)
      .setStrokeStyle(4, 0xfbbf24, 0.95)
      .setDepth(16);

    this.tweens.add({
      targets: ring,
      scale: 7.2,
      alpha: 0,
      duration: 600,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  private activateFever(): void {
    this.feverActive = true;
    this.feverRemainingMs = FEVER_DURATION_MS;
    this.feverCount += 1;
    this.feverBanner.setVisible(true);
    this.soundEngine.playFeverTrigger();

    spawnFloatingText(
      this,
      CENTER_X,
      440,
      '🔥 キチゲ解放!! ちゃぶ台大爆発!! 🔥',
      '#fef08a',
    );
    if (!getOptions().reducedMotion) {
      spawnBurst(this, CENTER_X, 460, 0xfacc15, 32, [140, 360]);
      spawnShockwave(this, CENTER_X, 460, 0xf43f5e, 180);
      this.cameras.main.flash(180, 251, 191, 36, false);
    }
  }

  private registerMiss(reason: string): void {
    this.misses += 1;
    this.combo = 0;
    this.soundEngine.playRhythmMiss();

    this.judgeLabel.setText(reason).setColor('#94a3b8').setAlpha(0.95);
    if (!getOptions().reducedMotion) {
      this.tweens.killTweensOf(this.judgeLabel);
      this.judgeLabel.setScale(0.92);
      this.tweens.add({
        targets: this.judgeLabel,
        scale: 1,
        duration: 150,
        ease: 'Quad.easeOut',
      });
    }
  }

  private spawnOfficeDebris(
    x: number,
    y: number,
    color: number,
    isPerfect: boolean,
  ): void {
    const count = getOptions().reducedMotion ? 2 : isPerfect ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const w = Phaser.Math.Between(10, 24);
      const h = Phaser.Math.Between(6, 16);
      const rect = this.add
        .rectangle(
          x + Phaser.Math.Between(-36, 36),
          y + Phaser.Math.Between(-12, 12),
          w,
          h,
          i % 2 === 0 ? color : 0xfef08a,
          0.95,
        )
        .setDepth(14);
      this.debris.push({
        rect,
        vx: Phaser.Math.Between(-260, 260),
        vy: Phaser.Math.Between(-380, -140),
        vRot: Phaser.Math.Between(-10, 10),
        lifeMs: 0,
        maxLifeMs: Phaser.Math.Between(360, 560),
      });
    }
  }

  private updateDebris(dt: number): void {
    const sec = dt / 1000;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const p = this.debris[i];
      p.lifeMs += dt;
      if (p.lifeMs >= p.maxLifeMs) {
        p.rect.destroy();
        this.debris.splice(i, 1);
        continue;
      }
      p.vy += 980 * sec;
      p.rect.x += p.vx * sec;
      p.rect.y += p.vy * sec;
      p.rect.rotation += p.vRot * sec;
      p.rect.setAlpha(1 - p.lifeMs / p.maxLifeMs);
    }
  }

  private finishRound(): void {
    this.phase = 'gameover';
    this.cleared = true;
    this.gameOverAtMs = this.time.now;
    this.feverBanner.setVisible(false);

    // 残ノートを片付ける
    for (const note of this.notes) {
      note.container.destroy();
    }
    this.notes = [];

    const destructionRate = this.getDestructionRate();
    const titleName = getTitleForYen(this.score);
    const isNewBest = this.score > this.saveData.bestYen;

    this.saveData.plays += 1;
    this.saveData.totalDestroyedYen += this.score;
    if (isNewBest) {
      this.saveData.bestYen = this.score;
    }
    if (this.maxCombo > this.saveData.bestMaxCombo) {
      this.saveData.bestMaxCombo = this.maxCombo;
    }
    writeGameSave(GAME_ID, SAVE_VERSION, this.saveData);
    this.refreshTitleBestText();

    this.overHeading.setText(
      destructionRate >= 100 ? '💥 オフィス完全壊滅!!' : '🎉 定時退社完了!!',
    );
    this.overYenText.setText(formatYen(this.score));
    this.overTitleBadge.setText(`称号：${titleName}`);
    this.overStatsText.setText(
      [
        `オフィス壊滅率：${destructionRate}%${isNewBest ? '  ✨NEW BEST!' : ''}`,
        `最大コンボ：${this.maxCombo}   PERFECT：${this.perfects} / GOOD：${this.goods}`,
        `キチゲ解放フィーバー：${this.feverCount}回`,
        `累計オフィス破壊額：${formatYen(this.saveData.totalDestroyedYen)}`,
      ].join('\n'),
    );

    // game-feedback 原則3: クリア時は結果をすぐ表示し、周囲に約1.3秒の特大演出を1度だけ出す
    this.gameOverGroup.setVisible(true);
    this.soundEngine.playFinishFanfare();
    this.playFinishCelebration1300ms();

    const customShareText = `【OFFICE SMASH BEAT】30秒でオフィスを${formatYen(this.score)}破壊！（壊滅率${destructionRate}%・最大${this.maxCombo}コンボ）称号「${titleName}」 #OfficeSmashBeat #AIGameFactory`;

    showShareOverlay({
      gameId: GAME_ID,
      gameTitle: 'OFFICE SMASH BEAT',
      score: this.score,
      cleared: true,
      extraText: `壊滅率${destructionRate}%・${titleName}`,
      customShareText,
      onShareClick: (channel) => {
        this.telemetry.track('share_click', {
          channel,
          score: this.score,
          destructionRate,
          titleName,
        });
      },
    });

    this.telemetry.track('game_over', {
      score: this.score,
      durationMs: Math.round(this.elapsedMs),
      timeBucket: getTimeBucket(this.elapsedMs, true),
      cleared: true,
      retryCount: this.retryCount,
      destructionRate,
      maxCombo: this.maxCombo,
      perfects: this.perfects,
      feverCount: this.feverCount,
      titleName,
    });

    this.syncHudAndState();
  }

  private playFinishCelebration1300ms(): void {
    this.clearFinishTimers();
    if (getOptions().reducedMotion) {
      return;
    }

    const burstPoints: Array<{ delay: number; x: number; y: number; color: number }> = [
      { delay: 0, x: 76, y: 205, color: 0xfbbf24 },
      { delay: 220, x: 314, y: 215, color: 0xf43f5e },
      { delay: 480, x: 64, y: 495, color: 0x38bdf8 },
      { delay: 760, x: 326, y: 485, color: 0xfacc15 },
      { delay: 1050, x: CENTER_X, y: 178, color: 0xe879f9 },
    ];

    for (const pt of burstPoints) {
      const timer = this.time.delayedCall(pt.delay, () => {
        if (this.phase !== 'gameover') return;
        spawnBurst(this, pt.x, pt.y, pt.color, 22, [100, 290]);
        spawnShockwave(this, pt.x, pt.y, pt.color, 96);
      });
      this.finishEffectTimers.push(timer);
    }

    // 1.3秒フィニッシュ演出の締めに軽く光るフラッシュ
    const endTimer = this.time.delayedCall(1280, () => {
      if (this.phase !== 'gameover') return;
      spawnShockwave(this, CENTER_X, 388, 0xfef08a, 190);
    });
    this.finishEffectTimers.push(endTimer);
  }

  private clearFinishTimers(): void {
    for (const t of this.finishEffectTimers) {
      t.remove(false);
    }
    this.finishEffectTimers = [];
  }

  private clearNotesAndDebris(): void {
    for (const n of this.notes) {
      n.container.destroy();
    }
    this.notes = [];
    for (const p of this.debris) {
      p.rect.destroy();
    }
    this.debris = [];
  }

  private drawBackground(beatPhase: number): void {
    const bg = this.bgGraphics;
    bg.clear();

    // フィーバー時は赤〜金のネオン背景、通常時はディープナイトオフィス
    const topColor = this.feverActive ? 0x2e0717 : 0x0c0a1d;
    bg.fillStyle(topColor, 1);
    bg.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // 遠景オフィスビルのシルエット
    bg.fillStyle(this.feverActive ? 0x4c0519 : 0x131630, 0.85);
    bg.fillRect(14, 210, 56, 540);
    bg.fillRect(320, 230, 56, 520);

    // レーン本体
    const lane = this.laneGraphics;
    lane.clear();
    const laneLeft = CENTER_X - 126;
    const laneW = 252;
    lane.fillStyle(this.feverActive ? 0x1f0915 : 0x111827, 0.82);
    lane.fillRect(laneLeft, 192, laneW, 594);

    lane.lineStyle(2, this.feverActive ? 0xfacc15 : 0x334155, 0.9);
    lane.strokeRect(laneLeft, 192, laneW, 594);

    // ビートに合わせて流れる水平ビートバー
    const spacing = (JUDGE_Y - SPAWN_Y) / 3;
    lane.lineStyle(1.5, this.feverActive ? 0xfb7185 : 0x38bdf8, 0.25);
    for (let i = 0; i < 4; i++) {
      const y = SPAWN_Y + ((i + beatPhase) % 3) * spacing;
      lane.lineBetween(laneLeft + 8, y, laneLeft + laneW - 8, y);
    }
  }

  private getDestructionRate(): number {
    return Math.min(999, Math.round((this.score / DESTRUCTION_100_YEN) * 100));
  }

  private getNearestNoteInfo(): { deltaMs: number; noteId: number | null } {
    let bestDelta = 9999;
    let bestAbs = Number.POSITIVE_INFINITY;
    let bestId: number | null = null;

    for (const note of this.notes) {
      if (note.resolved) continue;
      const delta = note.hitTimeMs - this.elapsedMs;
      const abs = Math.abs(delta);
      if (abs < bestAbs) {
        bestAbs = abs;
        bestDelta = delta;
        bestId = note.id;
      }
    }
    return { deltaMs: Math.round(bestDelta), noteId: bestId };
  }

  private syncHudAndState(): void {
    const remainingSec = Math.max(0, (this.roundDurationMs - this.elapsedMs) / 1000);
    const destructionRate = this.getDestructionRate();
    const tier = getTierForCombo(this.combo, this.feverActive);

    this.scoreText.setText(formatYen(this.score));
    this.timerText.setText(`${remainingSec.toFixed(1)}s`);
    this.rateText.setText(`壊滅率 ${destructionRate}%`);

    const timeRatio = Phaser.Math.Clamp(
      1 - this.elapsedMs / this.roundDurationMs,
      0,
      1,
    );
    this.timeBarFill.width = (GAME_WIDTH - 40) * timeRatio;
    this.timeBarFill.setFillStyle(
      remainingSec <= 5 ? 0xf43f5e : this.feverActive ? 0xfacc15 : 0x38bdf8,
    );

    const feverWidth = (GAME_WIDTH - 40) * (this.feverGauge / 100);
    this.feverBarFill.width = feverWidth;
    this.feverBarFill.setFillStyle(this.feverActive ? 0xfacc15 : 0xf97316);
    this.feverLabelText.setText(
      this.feverActive
        ? `🔥 理性ゼロ・ちゃぶ台フィーバー!! (×2.5)`
        : `⚡ キチゲ解放ゲージ ${this.feverGauge}%`,
    );
    this.feverLabelText.setColor(this.feverActive ? '#fef08a' : '#fb923c');

    this.comboNumText.setText(String(this.combo));
    this.comboNumText.setColor(this.feverActive ? '#fef08a' : '#f8fafc');
    this.tierBadgeText.setText(TIER_BADGE_NAMES[tier]);
    this.tierBadgeText.setColor(this.feverActive ? '#facc15' : '#38bdf8');

    const nearest = this.getNearestNoteInfo();

    publishGameState({
      gameId: GAME_ID,
      phase: this.phase,
      score: this.score,
      bestScore: Math.max(this.saveData.bestYen, this.score),
      elapsedMs: Math.round(this.elapsedMs),
      remainingMs: Math.max(0, Math.round(this.roundDurationMs - this.elapsedMs)),
      retryCount: this.retryCount,
      isTestMode: this.testMode,
      custom: {
        cleared: this.cleared,
        destructionYen: this.score,
        destructionRate,
        titleName: getTitleForYen(this.score),
        combo: this.combo,
        maxCombo: this.maxCombo,
        perfects: this.perfects,
        goods: this.goods,
        misses: this.misses,
        feverGauge: this.feverGauge,
        feverActive: this.feverActive,
        feverCount: this.feverCount,
        bpm: BPM,
        nearestNoteDeltaMs: nearest.deltaMs,
        nearestNoteId: nearest.noteId,
        bestYen: this.saveData.bestYen,
        totalDestroyedYen: this.saveData.totalDestroyedYen,
      },
    });
  }
}
