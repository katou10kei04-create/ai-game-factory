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
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { getTimeBucket, TelemetryClient } from '../core/telemetry';

const GAME_ID = 'gravity-flip-60';
const NORMAL_DURATION_MS = 60_000;
const TEST_DURATION_MS = 2_500;

const WALL_WIDTH = 28;
const PLAYER_SIZE = 28;
const PLAYER_Y = GAME_HEIGHT * 0.72;
const LEFT_X = WALL_WIDTH + PLAYER_SIZE / 2 + 4;
const RIGHT_X = GAME_WIDTH - WALL_WIDTH - PLAYER_SIZE / 2 - 4;

type Side = 'left' | 'right';
type ObstacleSide = Side | 'center';

interface Obstacle {
  container: Phaser.GameObjects.Container;
  side: ObstacleSide;
  passed: boolean;
  nearMissed: boolean;
  width: number;
  height: number;
}

interface PendingSpawn {
  delayMs: number;
  side: ObstacleSide;
  widthRatio?: number;
}

/**
 * 1本目: 重力を切り替えて障害物を避けるゲーム（1プレイ60秒・スマホ対応）
 * - Web Audio プロシージャルSE / 着地スパーク / ヒットストップ
 * - ニアミス（Graze）＆コンボ倍率によるリスク＆リターン
 * - 60秒の起承転結（4フェーズ難易度カーブ）
 */
export class GravityFlipScene extends Phaser.Scene {
  private readonly telemetry = new TelemetryClient(GAME_ID);
  private readonly soundEngine = new SoundEngine();
  private readonly testMode = isTestMode();
  private readonly roundDurationMs = this.testMode
    ? TEST_DURATION_MS
    : NORMAL_DURATION_MS;

  private phase: GamePhase = 'title';
  private score = 0;
  private bestScore = 0;
  private elapsedMs = 0;
  private retryCount = 0;
  private cleared = false;

  private gravitySide: Side = 'left';
  private playerX = LEFT_X;
  private playerVx = 0;
  private isGrounded = true;
  private flipCount = 0;
  private dodgedCount = 0;
  private nearMissCount = 0;
  private combo = 0;
  private comboDecayMs = 0;

  private difficultyStage = 1;
  private hitstopMs = 0;
  private pendingDeath = false;
  private gameOverAtMs = 0;

  private spawnTimerMs = 0;
  private lastSpawnSide: Side = 'right';
  private spawnQueue: PendingSpawn[] = [];
  private obstacles: Obstacle[] = [];
  private speedLines: Phaser.GameObjects.Rectangle[] = [];
  private trails: Phaser.GameObjects.Rectangle[] = [];

  private leftEdge!: Phaser.GameObjects.Rectangle;
  private rightEdge!: Phaser.GameObjects.Rectangle;
  private playerContainer!: Phaser.GameObjects.Container;
  private playerBody!: Phaser.GameObjects.Rectangle;
  private playerCore!: Phaser.GameObjects.Rectangle;

  private scoreText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private muteButton!: Phaser.GameObjects.Text;
  private progressBarBg!: Phaser.GameObjects.Rectangle;
  private progressBarFill!: Phaser.GameObjects.Rectangle;

  private titleGroup!: Phaser.GameObjects.Container;
  private gameOverGroup!: Phaser.GameObjects.Container;
  private overHeading!: Phaser.GameObjects.Text;
  private resultText!: Phaser.GameObjects.Text;
  private unbindInput?: () => void;
  private unbindAbandon?: () => void;
  private suppressNextAction = false;

  constructor() {
    super('GravityFlipScene');
  }

  create(): void {
    ensureCommonTextures(this);
    this.cameras.main.setBackgroundColor('#090d1a');
    this.createArenaVisuals();
    this.createPlayer();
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
      difficultyStage: this.difficultyStage,
      retryCount: this.retryCount,
    }));

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unbindInput?.();
      this.unbindAbandon?.();
      hideShareOverlay();
    });

    this.syncHudAndState();
  }

  private createArenaVisuals(): void {
    // 縦の微かなレーンガイドライン
    for (let x = WALL_WIDTH + 48; x < GAME_WIDTH - WALL_WIDTH; x += 48) {
      this.add
        .rectangle(x, GAME_HEIGHT / 2, 1, GAME_HEIGHT, 0x1e293b, 0.35)
        .setDepth(0);
    }

    // 背景スピードライン（パララックス2層）
    for (let i = 0; i < 18; i++) {
      const fast = i % 2 === 0;
      const line = this.add
        .rectangle(
          Phaser.Math.Between(WALL_WIDTH + 14, GAME_WIDTH - WALL_WIDTH - 14),
          Phaser.Math.Between(0, GAME_HEIGHT),
          fast ? 2 : 1,
          Phaser.Math.Between(fast ? 34 : 18, fast ? 76 : 40),
          fast ? 0x334155 : 0x1e293b,
          fast ? 0.65 : 0.45,
        )
        .setDepth(1);
      line.setData('speedFactor', fast ? 0.85 : 0.45);
      this.speedLines.push(line);
    }

    // 左右の壁
    this.add
      .rectangle(WALL_WIDTH / 2, GAME_HEIGHT / 2, WALL_WIDTH, GAME_HEIGHT, 0x111a2e)
      .setDepth(2);
    this.add
      .rectangle(
        GAME_WIDTH - WALL_WIDTH / 2,
        GAME_HEIGHT / 2,
        WALL_WIDTH,
        GAME_HEIGHT,
        0x111a2e,
      )
      .setDepth(2);

    // 壁のネオンエッジ
    this.leftEdge = this.add
      .rectangle(WALL_WIDTH, GAME_HEIGHT / 2, 3, GAME_HEIGHT, 0x38bdf8, 0.9)
      .setDepth(3);
    this.rightEdge = this.add
      .rectangle(
        GAME_WIDTH - WALL_WIDTH,
        GAME_HEIGHT / 2,
        3,
        GAME_HEIGHT,
        0xf472b6,
        0.9,
      )
      .setDepth(3);
  }

  private createPlayer(): void {
    this.playerBody = this.add
      .rectangle(0, 0, PLAYER_SIZE, PLAYER_SIZE, 0x38bdf8)
      .setStrokeStyle(3, 0xe0f2fe);

    this.playerCore = this.add
      .rectangle(0, 0, 10, 10, 0xffffff)
      .setAngle(45);

    this.playerContainer = this.add
      .container(this.playerX, PLAYER_Y, [this.playerBody, this.playerCore])
      .setDepth(7);
  }

  private createHud(): void {
    // 上部プログレスバー（60秒の残り進捗）
    this.progressBarBg = this.add
      .rectangle(GAME_WIDTH / 2, 16, GAME_WIDTH - 76, 8, 0x1e293b)
      .setDepth(10);
    this.progressBarFill = this.add
      .rectangle(38, 16, 0, 8, 0x38bdf8)
      .setOrigin(0, 0.5)
      .setDepth(11);

    this.scoreText = this.add
      .text(38, 30, 'SCORE 0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '21px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setDepth(10);

    this.comboText = this.add
      .text(38, 56, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setDepth(10);

    this.timerText = this.add
      .text(GAME_WIDTH - 72, 30, '60.0s', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '21px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(1, 0)
      .setDepth(10);

    // ミュート切替ボタン（タップしても重力反転しないよう伝播を抑制）
    this.muteButton = this.add
      .text(GAME_WIDTH - 36, 28, '🔊', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '20px',
      })
      .setOrigin(1, 0)
      .setDepth(25)
      .setInteractive({ useHandCursor: true });

    this.muteButton.on('pointerdown', () => {
      this.suppressNextAction = true;
      const muted = this.soundEngine.toggleMute();
      this.muteButton.setText(muted ? '🔇' : '🔊');
    });
  }

  private createOverlays(): void {
    // タイトル画面
    const titleBackdrop = this.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.42,
        GAME_WIDTH - 64,
        280,
        0x0f172a,
        0.88,
      )
      .setStrokeStyle(2, 0x38bdf8, 0.7);

    const titleHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.33, 'GRAVITY FLIP', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    const titleSub = this.add
      .text(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.43,
        'タップ / Space で重力を左右反転\nギリギリ回避で NEAR MISS コンボ！\n60秒間 生き残れ！',
        {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '15px',
          color: '#cbd5e1',
          align: 'center',
          lineSpacing: 8,
        },
      )
      .setOrigin(0.5);

    const startPrompt = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.54, '▶ タップしてスタート', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(0.5);

    this.tweens.add({
      targets: startPrompt,
      alpha: 0.35,
      duration: 620,
      yoyo: true,
      repeat: -1,
    });

    this.titleGroup = this.add
      .container(0, 0, [titleBackdrop, titleHeading, titleSub, startPrompt])
      .setDepth(20);

    // ゲームオーバー / クリア画面
    const overBackdrop = this.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.44,
        GAME_WIDTH - 64,
        290,
        0x0f172a,
        0.92,
      )
      .setStrokeStyle(2, 0xfbbf24, 0.75);

    this.overHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.33, 'GAME OVER', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#f87171',
      })
      .setOrigin(0.5);

    this.resultText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.45, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        color: '#f8fafc',
        align: 'center',
        lineSpacing: 8,
      })
      .setOrigin(0.5);

    const retryHint = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.57, '↻ タップ / Space でリトライ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(0.5);

    this.gameOverGroup = this.add
      .container(0, 0, [overBackdrop, this.overHeading, this.resultText, retryHint])
      .setDepth(20)
      .setVisible(false);
  }

  private handlePrimaryAction(): void {
    this.soundEngine.unlock();

    if (this.phase === 'title') {
      this.startRound(false);
      return;
    }

    if (this.phase === 'playing') {
      if (this.pendingDeath) return;
      this.flipGravity();
      return;
    }

    if (this.phase === 'gameover') {
      // スマホでの連打による誤リトライを防止（テストモード時は即リトライ可）
      const cooldownMs = this.testMode ? 0 : 350;
      if (this.time.now - this.gameOverAtMs < cooldownMs) {
        return;
      }
      this.retryCount += 1;
      this.startRound(true);
    }
  }

  private flipGravity(): void {
    const previousSide = this.gravitySide;
    this.gravitySide = this.gravitySide === 'left' ? 'right' : 'left';
    this.flipCount += 1;
    this.isGrounded = false;

    // 進行方向へキレのある初速を与える
    this.playerVx = this.gravitySide === 'right' ? 980 : -980;

    // ニアミス判定：障害物がプレイヤー直上（ギリギリ）にある状態で回避した場合
    this.checkFlipNearMiss(previousSide);

    const tint = this.gravitySide === 'left' ? 0x38bdf8 : 0xf472b6;
    this.playerBody.setFillStyle(tint);
    this.playerContainer.setScale(1.32, 0.74);
    this.tweens.add({
      targets: this.playerContainer,
      scaleX: 1,
      scaleY: 1,
      duration: 140,
      ease: 'Quad.easeOut',
    });

    this.soundEngine.playFlip(this.gravitySide === 'right');
    this.syncHudAndState();
  }

  private checkFlipNearMiss(departedSide: Side): void {
    for (const obs of this.obstacles) {
      if (obs.nearMissed || obs.passed) continue;
      if (obs.side !== departedSide) continue;

      const dy = PLAYER_Y - obs.container.y;
      // プレイヤーの少し上（24〜115px）まで迫っていた障害物を寸前で回避したらニアミス！
      if (dy > 20 && dy < 120) {
        obs.nearMissed = true;
        this.triggerNearMiss();
        break;
      }
    }
  }

  private triggerNearMiss(): void {
    this.nearMissCount += 1;
    this.combo += 1;
    this.comboDecayMs = 4_500;

    const bonus = 50 * Math.min(this.combo, 5);
    this.score += bonus;

    this.soundEngine.playNearMiss(this.combo);
    spawnShockwave(this, this.playerX, PLAYER_Y, 0xfbbf24, 52);
    spawnFloatingText(
      this,
      this.playerX,
      PLAYER_Y - 26,
      this.combo > 1 ? `NEAR MISS! +${bonus} x${this.combo}` : `NEAR MISS! +${bonus}`,
      '#fbbf24',
      '17px',
    );
  }

  private startRound(isRetry: boolean): void {
    hideShareOverlay();
    this.clearObstacles();
    this.clearTrails();

    this.phase = 'playing';
    this.score = 0;
    this.elapsedMs = 0;
    this.cleared = false;
    this.flipCount = 0;
    this.dodgedCount = 0;
    this.nearMissCount = 0;
    this.combo = 0;
    this.comboDecayMs = 0;
    this.difficultyStage = 1;
    this.hitstopMs = 0;
    this.pendingDeath = false;
    this.spawnTimerMs = 480;
    this.spawnQueue = [];

    this.gravitySide = 'left';
    this.playerX = LEFT_X;
    this.playerVx = 0;
    this.isGrounded = true;

    this.cameras.main.setBackgroundColor('#090d1a');
    this.progressBarFill.setFillStyle(0x38bdf8);
    this.playerContainer.setVisible(true);
    this.playerContainer.setPosition(this.playerX, PLAYER_Y);
    this.playerContainer.setAngle(0);
    this.playerBody.setFillStyle(0x38bdf8);

    this.titleGroup.setVisible(false);
    this.gameOverGroup.setVisible(false);

    this.soundEngine.playStart();

    if (isRetry) {
      this.telemetry.track('retry', { retryCount: this.retryCount });
    }
    this.telemetry.track('game_start', {
      isRetry,
      isTestMode: this.testMode,
    });

    this.syncHudAndState();
  }

  private beginDeathSequence(): void {
    if (this.pendingDeath) return;
    this.pendingDeath = true;
    this.hitstopMs = 85;
    this.soundEngine.playHit();
    this.cameras.main.flash(110, 248, 113, 113, true);
  }

  private finishRound(didClear: boolean): void {
    this.phase = 'gameover';
    this.pendingDeath = false;
    this.cleared = didClear;
    this.gameOverAtMs = this.time.now;

    if (didClear) {
      this.score += 500;
      this.soundEngine.playClear();
      spawnBurst(this, GAME_WIDTH * 0.3, GAME_HEIGHT * 0.3, 0x34d399, 22, [100, 280]);
      spawnBurst(this, GAME_WIDTH * 0.7, GAME_HEIGHT * 0.28, 0x38bdf8, 22, [100, 280]);
      spawnBurst(this, GAME_WIDTH * 0.5, GAME_HEIGHT * 0.24, 0xfbbf24, 26, [120, 300]);
    } else {
      this.playerContainer.setVisible(false);
      spawnBurst(this, this.playerX, PLAYER_Y, 0xf87171, 26, [110, 320]);
      spawnShockwave(this, this.playerX, PLAYER_Y, 0xf87171, 72);
      this.cameras.main.shake(220, 0.014);
    }

    this.bestScore = Math.max(this.bestScore, this.score);

    this.overHeading.setText(didClear ? '60s CLEAR!' : 'GAME OVER');
    this.overHeading.setColor(didClear ? '#34d399' : '#f87171');
    this.resultText.setText(
      `SCORE: ${this.score}  (BEST: ${this.bestScore})\nTIME: ${(this.elapsedMs / 1000).toFixed(1)}s\nDODGED: ${this.dodgedCount}  /  NEAR MISS: ${this.nearMissCount}`,
    );
    this.gameOverGroup.setVisible(true);

    if (!this.testMode) {
      showShareOverlay({
        gameId: GAME_ID,
        gameTitle: 'GRAVITY FLIP',
        score: this.score,
        cleared: didClear,
        extraText: `回避${this.dodgedCount} / ニアミス${this.nearMissCount}`,
        onShareClick: (channel) => {
          this.telemetry.track('share_click', {
            channel,
            score: this.score,
            cleared: didClear,
          });
        },
      });
    }

    this.telemetry.track('game_over', {
      score: this.score,
      bestScore: this.bestScore,
      durationMs: Math.round(this.elapsedMs),
      timeBucket: getTimeBucket(this.elapsedMs, didClear),
      difficultyStage: this.difficultyStage,
      cleared: didClear,
      flipCount: this.flipCount,
      dodgedCount: this.dodgedCount,
      nearMissCount: this.nearMissCount,
      reason: didClear ? 'survived_60s' : 'obstacle_hit',
    });

    this.syncHudAndState();
  }

  private updateDifficultyStage(): void {
    if (this.testMode) return;
    const sec = this.elapsedMs / 1000;
    let nextStage = 1;
    if (sec >= 50) nextStage = 4;
    else if (sec >= 35) nextStage = 3;
    else if (sec >= 15) nextStage = 2;

    if (nextStage > this.difficultyStage) {
      this.difficultyStage = nextStage;
      this.soundEngine.playPhaseUp();

      if (nextStage === 2) {
        this.cameras.main.setBackgroundColor('#0c1226');
        this.progressBarFill.setFillStyle(0x818cf8);
        spawnFloatingText(this, GAME_WIDTH / 2, GAME_HEIGHT * 0.32, 'SPEED UP!', '#818cf8', '24px');
      } else if (nextStage === 3) {
        this.cameras.main.setBackgroundColor('#160d26');
        this.progressBarFill.setFillStyle(0xe879f9);
        spawnFloatingText(this, GAME_WIDTH / 2, GAME_HEIGHT * 0.32, 'OVERDRIVE!', '#e879f9', '26px');
      } else if (nextStage === 4) {
        this.cameras.main.setBackgroundColor('#1f0d1b');
        this.progressBarFill.setFillStyle(0xfb7185);
        spawnFloatingText(this, GAME_WIDTH / 2, GAME_HEIGHT * 0.32, 'FINAL 10s!', '#fb7185', '28px');
      }
    }
  }

  private scheduleNextPattern(progress: number): number {
    if (this.testMode) return 0;

    const altSide = (): Side => {
      this.lastSpawnSide = this.lastSpawnSide === 'left' ? 'right' : 'left';
      return this.lastSpawnSide;
    };

    const roll = Math.random();

    // Stage 2以降: 交互リズムの2連パターン（物理的に確実に回避できる間隔を保証）
    if (this.difficultyStage >= 2 && roll < 0.34) {
      const first = altSide();
      const second = altSide();
      const pairDelay = Math.max(420, Math.round(520 - progress * 100));
      this.spawnObstacle(first, 0.44 + progress * 0.05);
      this.spawnQueue.push({
        delayMs: pairDelay,
        side: second,
        widthRatio: 0.44 + progress * 0.05,
      });
      // 2個目の後に通常インターバルが来るよう追加遅延を返す
      return pairDelay;
    }

    // Stage 3以降: 中央浮遊エネルギーバリアで視覚的変化を作る
    if (this.difficultyStage >= 3 && roll < 0.52) {
      this.spawnObstacle('center', 0.32);
      return 0;
    }

    // 通常単発（交互寄りランダム）
    const side: Side =
      Math.random() < 0.74 ? altSide() : this.lastSpawnSide;
    this.spawnObstacle(side, 0.42 + progress * 0.08);
    return 0;
  }

  private spawnObstacle(side: ObstacleSide, widthRatio: number): void {
    if (this.testMode) return;

    const playableWidth = GAME_WIDTH - WALL_WIDTH * 2;
    const width = Math.round(playableWidth * widthRatio);
    const height = side === 'center' ? 26 : Phaser.Math.Between(24, 34);

    let x = GAME_WIDTH / 2;
    if (side === 'left') {
      x = WALL_WIDTH + width / 2;
    } else if (side === 'right') {
      x = GAME_WIDTH - WALL_WIDTH - width / 2;
    }

    const y = -height;
    const color =
      side === 'left' ? 0xfb923c : side === 'right' ? 0xf43f5e : 0xa855f7;

    // プロシージャル・ハザードバリア（警告斜線＋グロー外枠）
    const g = this.add.graphics();
    g.fillStyle(color, 0.22);
    g.fillRoundedRect(-width / 2 - 4, -height / 2 - 4, width + 8, height + 8, 6);
    g.fillStyle(color, 0.95);
    g.fillRoundedRect(-width / 2, -height / 2, width, height, 4);

    // 警告斜線ストライプ
    g.lineStyle(3, 0x090d1a, 0.35);
    for (let sx = -width / 2 + 8; sx < width / 2; sx += 16) {
      g.beginPath();
      g.moveTo(sx, -height / 2 + 2);
      g.lineTo(sx - 8, height / 2 - 2);
      g.strokePath();
    }

    // ハイライトエッジ
    g.lineStyle(2, 0xfef2f2, 0.85);
    g.strokeRoundedRect(-width / 2, -height / 2, width, height, 4);

    const container = this.add.container(x, y, [g]).setDepth(5);

    this.obstacles.push({
      container,
      side,
      passed: false,
      nearMissed: false,
      width,
      height,
    });
  }

  private spawnTrail(): void {
    const color = this.gravitySide === 'left' ? 0x38bdf8 : 0xf472b6;
    const trail = this.add
      .rectangle(
        this.playerX,
        PLAYER_Y,
        PLAYER_SIZE * 0.72,
        PLAYER_SIZE * 0.72,
        color,
        0.45,
      )
      .setDepth(5);
    this.trails.push(trail);
    this.tweens.add({
      targets: trail,
      alpha: 0,
      scale: 0.25,
      duration: 180,
      onComplete: () => {
        trail.destroy();
        this.trails = this.trails.filter((t) => t !== trail);
      },
    });
  }

  private clearObstacles(): void {
    for (const obs of this.obstacles) {
      obs.container.destroy();
    }
    this.obstacles = [];
  }

  private clearTrails(): void {
    for (const t of this.trails) {
      t.destroy();
    }
    this.trails = [];
  }

  update(_time: number, delta: number): void {
    // ヒットストップ処理（衝突の瞬間を一瞬止めて手触りを強調）
    if (this.hitstopMs > 0) {
      this.hitstopMs -= delta;
      if (this.hitstopMs <= 0 && this.pendingDeath) {
        this.finishRound(false);
      }
      return;
    }

    const dt = Math.min(delta, 50) / 1000;
    const progress = Math.min(1, this.elapsedMs / this.roundDurationMs);
    const scrollSpeed =
      this.phase === 'playing' ? 330 + progress * 290 : 120;

    // 背景スピードライン更新
    for (const line of this.speedLines) {
      const factor = (line.getData('speedFactor') as number) ?? 0.65;
      line.y += scrollSpeed * factor * dt;
      if (line.y > GAME_HEIGHT + 40) {
        line.y = -40;
        line.x = Phaser.Math.Between(WALL_WIDTH + 14, GAME_WIDTH - WALL_WIDTH - 14);
      }
    }

    if (this.phase !== 'playing') {
      return;
    }

    this.elapsedMs += delta;
    this.updateDifficultyStage();

    // コンボの自然減衰
    if (this.combo > 0) {
      this.comboDecayMs -= delta;
      if (this.comboDecayMs <= 0) {
        this.combo = 0;
      }
    }

    const remaining = Math.max(0, this.roundDurationMs - this.elapsedMs);

    // プレイヤー横移動（重力加速度）
    const accel = this.gravitySide === 'right' ? 4600 : -4600;
    this.playerVx += accel * dt;
    const prevX = this.playerX;
    this.playerX += this.playerVx * dt;

    let justLanded = false;
    if (this.playerX <= LEFT_X) {
      if (!this.isGrounded) justLanded = true;
      this.playerX = LEFT_X;
      this.playerVx = 0;
      this.isGrounded = true;
    } else if (this.playerX >= RIGHT_X) {
      if (!this.isGrounded) justLanded = true;
      this.playerX = RIGHT_X;
      this.playerVx = 0;
      this.isGrounded = true;
    }

    if (justLanded) {
      this.soundEngine.playLand();
      const wallX = this.gravitySide === 'left' ? WALL_WIDTH : GAME_WIDTH - WALL_WIDTH;
      const wallColor = this.gravitySide === 'left' ? 0x38bdf8 : 0xf472b6;
      spawnBurst(this, wallX, PLAYER_Y, wallColor, 8, [60, 160]);
      // 壁エッジが一瞬光る
      const edge = this.gravitySide === 'left' ? this.leftEdge : this.rightEdge;
      edge.setScale(2.5, 1);
      this.tweens.add({
        targets: edge,
        scaleX: 1,
        duration: 140,
      });
      // 着地スカッシュ
      this.playerContainer.setScale(0.78, 1.24);
      this.tweens.add({
        targets: this.playerContainer,
        scaleX: 1,
        scaleY: 1,
        duration: 110,
        ease: 'Quad.easeOut',
      });
    }

    if (Math.abs(this.playerX - prevX) > 3) {
      this.spawnTrail();
    }

    this.playerContainer.setPosition(this.playerX, PLAYER_Y);
    this.playerContainer.setAngle(
      this.isGrounded ? 0 : Phaser.Math.Clamp(this.playerVx * 0.02, -16, 16),
    );
    this.playerCore.angle += 240 * dt;

    // 予約パターンキュー処理
    for (let i = this.spawnQueue.length - 1; i >= 0; i--) {
      this.spawnQueue[i].delayMs -= delta;
      if (this.spawnQueue[i].delayMs <= 0) {
        const item = this.spawnQueue.splice(i, 1)[0];
        this.spawnObstacle(item.side, item.widthRatio ?? 0.48);
      }
    }

    // 障害物スポーン
    this.spawnTimerMs -= delta;
    if (this.spawnTimerMs <= 0) {
      const extraDelayMs = this.scheduleNextPattern(progress);
      const baseInterval = 860 - progress * 350;
      this.spawnTimerMs =
        extraDelayMs +
        Phaser.Math.Between(
          Math.round(baseInterval * 0.86),
          Math.round(baseInterval * 1.12),
        );
    }

    // 障害物移動・通過スコア・当たり判定
    const hitHalf = PLAYER_SIZE * 0.4; // 少し優しめの判定で納得感と爽快感を両立
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.container.y += scrollSpeed * dt;

      const dx = Math.abs(this.playerX - obs.container.x);
      const dy = Math.abs(PLAYER_Y - obs.container.y);
      if (dx < hitHalf + obs.width / 2 && dy < hitHalf + obs.height / 2) {
        this.beginDeathSequence();
        return;
      }

      if (!obs.passed && obs.container.y > PLAYER_Y + PLAYER_SIZE) {
        obs.passed = true;
        this.dodgedCount += 1;
        this.score += 25;
        this.soundEngine.playPass();
      }

      if (obs.container.y > GAME_HEIGHT + 60) {
        obs.container.destroy();
        this.obstacles.splice(i, 1);
      }
    }

    // 時間経過スコア
    const timeScore = Math.floor(this.elapsedMs / 100);
    this.score = Math.max(this.score, timeScore + this.dodgedCount * 25);

    if (remaining <= 0) {
      this.finishRound(true);
      return;
    }

    this.syncHudAndState();
  }

  private syncHudAndState(): void {
    const remainingMs =
      this.phase === 'playing'
        ? Math.max(0, Math.round(this.roundDurationMs - this.elapsedMs))
        : this.phase === 'title'
          ? this.roundDurationMs
          : 0;

    const progress =
      this.phase === 'playing'
        ? Math.min(1, this.elapsedMs / this.roundDurationMs)
        : this.phase === 'gameover' && this.cleared
          ? 1
          : 0;

    this.progressBarFill.width = this.progressBarBg.width * progress;
    this.scoreText.setText(`SCORE ${this.score}`);
    this.timerText.setText(`${(remainingMs / 1000).toFixed(1)}s`);
    this.comboText.setText(
      this.combo > 0 ? `NEAR MISS COMBO x${this.combo}` : '',
    );

    publishGameState({
      gameId: GAME_ID,
      phase: this.phase,
      score: this.score,
      bestScore: this.bestScore,
      elapsedMs: Math.round(this.elapsedMs),
      remainingMs,
      retryCount: this.retryCount,
      isTestMode: this.testMode,
      custom: {
        gravitySide: this.gravitySide,
        playerX: Math.round(this.playerX),
        playerY: Math.round(PLAYER_Y),
        scrollSpeed: Math.round(330 + progress * 290),
        flipCount: this.flipCount,
        dodgedCount: this.dodgedCount,
        nearMissCount: this.nearMissCount,
        combo: this.combo,
        difficultyStage: this.difficultyStage,
        obstacleCount: this.obstacles.length,
        obstacles: this.obstacles.map((o) => ({
          side: o.side,
          x: Math.round(o.container.x),
          y: Math.round(o.container.y),
          width: o.width,
          height: o.height,
        })),
        cleared: this.cleared,
      },
    });
  }
}
