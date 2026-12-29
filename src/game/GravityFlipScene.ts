import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { bindPrimaryAction } from '../core/input';
import { TelemetryClient } from '../core/telemetry';

const GAME_ID = 'gravity-flip-60';
const NORMAL_DURATION_MS = 60_000;
const TEST_DURATION_MS = 2_500;

const WALL_WIDTH = 28;
const PLAYER_SIZE = 28;
const PLAYER_Y = GAME_HEIGHT * 0.72;
const LEFT_X = WALL_WIDTH + PLAYER_SIZE / 2 + 4;
const RIGHT_X = GAME_WIDTH - WALL_WIDTH - PLAYER_SIZE / 2 - 4;

type Side = 'left' | 'right';

interface Obstacle {
  rect: Phaser.GameObjects.Rectangle;
  glow: Phaser.GameObjects.Rectangle;
  side: Side | 'center';
  passed: boolean;
  width: number;
  height: number;
}

/**
 * 1本目: 重力を切り替えて障害物を避けるゲーム（1プレイ60秒・スマホ対応）
 * - タップ / クリック / Space / Enter で重力を左右反転
 * - 上から迫る障害物を避け続け、60秒生存でクリア
 */
export class GravityFlipScene extends Phaser.Scene {
  private readonly telemetry = new TelemetryClient(GAME_ID);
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
  private flipCount = 0;
  private dodgedCount = 0;

  private spawnTimerMs = 0;
  private lastSpawnSide: Side = 'right';
  private obstacles: Obstacle[] = [];
  private speedLines: Phaser.GameObjects.Rectangle[] = [];
  private trails: Phaser.GameObjects.Rectangle[] = [];

  private player!: Phaser.GameObjects.Rectangle;
  private playerCore!: Phaser.GameObjects.Rectangle;
  private scoreText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private progressBarBg!: Phaser.GameObjects.Rectangle;
  private progressBarFill!: Phaser.GameObjects.Rectangle;

  private titleGroup!: Phaser.GameObjects.Container;
  private gameOverGroup!: Phaser.GameObjects.Container;
  private overHeading!: Phaser.GameObjects.Text;
  private resultText!: Phaser.GameObjects.Text;
  private unbindInput?: () => void;

  constructor() {
    super('GravityFlipScene');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#090d1a');
    this.createArenaVisuals();
    this.createPlayer();
    this.createHud();
    this.createOverlays();

    this.unbindInput = bindPrimaryAction(this, () => this.handlePrimaryAction());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unbindInput?.();
    });

    this.syncHudAndState();
  }

  private createArenaVisuals(): void {
    // 背景スピードライン
    for (let i = 0; i < 14; i++) {
      const line = this.add.rectangle(
        Phaser.Math.Between(WALL_WIDTH + 16, GAME_WIDTH - WALL_WIDTH - 16),
        Phaser.Math.Between(0, GAME_HEIGHT),
        2,
        Phaser.Math.Between(28, 70),
        0x1e293b,
        0.7,
      );
      this.speedLines.push(line);
    }

    // 左右の壁
    this.add
      .rectangle(WALL_WIDTH / 2, GAME_HEIGHT / 2, WALL_WIDTH, GAME_HEIGHT, 0x162033)
      .setDepth(2);
    this.add
      .rectangle(
        GAME_WIDTH - WALL_WIDTH / 2,
        GAME_HEIGHT / 2,
        WALL_WIDTH,
        GAME_HEIGHT,
        0x162033,
      )
      .setDepth(2);

    // 壁のネオンエッジ
    this.add
      .rectangle(WALL_WIDTH, GAME_HEIGHT / 2, 3, GAME_HEIGHT, 0x38bdf8, 0.85)
      .setDepth(3);
    this.add
      .rectangle(
        GAME_WIDTH - WALL_WIDTH,
        GAME_HEIGHT / 2,
        3,
        GAME_HEIGHT,
        0xf472b6,
        0.85,
      )
      .setDepth(3);
  }

  private createPlayer(): void {
    this.player = this.add
      .rectangle(this.playerX, PLAYER_Y, PLAYER_SIZE, PLAYER_SIZE, 0x38bdf8)
      .setStrokeStyle(3, 0xe0f2fe)
      .setDepth(6);

    this.playerCore = this.add
      .rectangle(this.playerX, PLAYER_Y, 10, 10, 0xffffff)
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
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setDepth(10);

    this.timerText = this.add
      .text(GAME_WIDTH - 38, 30, '60.0s', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(1, 0)
      .setDepth(10);
  }

  private createOverlays(): void {
    // タイトル画面
    const titleBackdrop = this.add.rectangle(
      GAME_WIDTH / 2,
      GAME_HEIGHT * 0.42,
      GAME_WIDTH - 68,
      260,
      0x0f172a,
      0.86,
    );
    titleBackdrop.setStrokeStyle(2, 0x38bdf8, 0.6);

    const titleHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.34, 'GRAVITY FLIP', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    const titleSub = this.add
      .text(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.44,
        'タップ / Space で重力を左右反転\n障害物をかわして 60秒 生き残れ！',
        {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '16px',
          color: '#cbd5e1',
          align: 'center',
          lineSpacing: 8,
        },
      )
      .setOrigin(0.5);

    const startPrompt = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.53, '▶ タップしてスタート', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(0.5);

    this.tweens.add({
      targets: startPrompt,
      alpha: 0.35,
      duration: 650,
      yoyo: true,
      repeat: -1,
    });

    this.titleGroup = this.add
      .container(0, 0, [titleBackdrop, titleHeading, titleSub, startPrompt])
      .setDepth(20);

    // ゲームオーバー / クリア画面
    const overBackdrop = this.add.rectangle(
      GAME_WIDTH / 2,
      GAME_HEIGHT * 0.44,
      GAME_WIDTH - 68,
      270,
      0x0f172a,
      0.9,
    );
    overBackdrop.setStrokeStyle(2, 0xfbbf24, 0.7);

    this.overHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.34, 'GAME OVER', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#f87171',
      })
      .setOrigin(0.5);

    this.resultText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.45, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '20px',
        color: '#f8fafc',
        align: 'center',
        lineSpacing: 8,
      })
      .setOrigin(0.5);

    const retryHint = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.56, '↻ タップ / Space でリトライ', {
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
    if (this.phase === 'title') {
      this.startRound(false);
      return;
    }

    if (this.phase === 'playing') {
      this.flipGravity();
      return;
    }

    if (this.phase === 'gameover') {
      this.retryCount += 1;
      this.startRound(true);
    }
  }

  private flipGravity(): void {
    this.gravitySide = this.gravitySide === 'left' ? 'right' : 'left';
    this.flipCount += 1;

    // 進行方向へ初速を与え、キレのある重力切替を実現
    this.playerVx = this.gravitySide === 'right' ? 920 : -920;

    // 反転時の色とスケール演出
    const tint = this.gravitySide === 'left' ? 0x38bdf8 : 0xf472b6;
    this.player.setFillStyle(tint);
    this.player.setScale(1.28, 0.78);
    this.tweens.add({
      targets: this.player,
      scaleX: 1,
      scaleY: 1,
      duration: 140,
      ease: 'Quad.easeOut',
    });

    this.syncHudAndState();
  }

  private startRound(isRetry: boolean): void {
    this.clearObstacles();
    this.clearTrails();

    this.phase = 'playing';
    this.score = 0;
    this.elapsedMs = 0;
    this.cleared = false;
    this.flipCount = 0;
    this.dodgedCount = 0;
    this.spawnTimerMs = 450;

    this.gravitySide = 'left';
    this.playerX = LEFT_X;
    this.playerVx = 0;
    this.player.setPosition(this.playerX, PLAYER_Y);
    this.player.setFillStyle(0x38bdf8);
    this.playerCore.setPosition(this.playerX, PLAYER_Y);

    this.titleGroup.setVisible(false);
    this.gameOverGroup.setVisible(false);

    if (isRetry) {
      this.telemetry.track('retry', { retryCount: this.retryCount });
    }
    this.telemetry.track('game_start', {
      isRetry,
      isTestMode: this.testMode,
    });

    this.syncHudAndState();
  }

  private finishRound(didClear: boolean): void {
    this.phase = 'gameover';
    this.cleared = didClear;
    if (didClear) {
      this.score += 500; // 60秒完走ボーナス
    }
    this.bestScore = Math.max(this.bestScore, this.score);

    this.overHeading.setText(didClear ? '60s CLEAR!' : 'GAME OVER');
    this.overHeading.setColor(didClear ? '#34d399' : '#f87171');
    this.resultText.setText(
      `SCORE: ${this.score}\nBEST: ${this.bestScore}\nTIME: ${(this.elapsedMs / 1000).toFixed(1)}s`,
    );
    this.gameOverGroup.setVisible(true);

    if (!didClear) {
      this.cameras.main.shake(180, 0.012);
    }

    this.telemetry.track('game_over', {
      score: this.score,
      bestScore: this.bestScore,
      durationMs: Math.round(this.elapsedMs),
      cleared: didClear,
      flipCount: this.flipCount,
      dodgedCount: this.dodgedCount,
      reason: didClear ? 'survived_60s' : 'obstacle_hit',
    });

    this.syncHudAndState();
  }

  private spawnObstacle(progress: number): void {
    // テストモードでは衝突で即死しないよう障害物を出さず、タイマー完走まで安全に動作検証する
    if (this.testMode) {
      return;
    }

    const playableWidth = GAME_WIDTH - WALL_WIDTH * 2;
    const minW = Math.round(playableWidth * 0.42);
    const maxW = Math.round(playableWidth * (0.52 + progress * 0.12));
    const width = Phaser.Math.Between(minW, maxW);
    const height = Phaser.Math.Between(24, 34);

    // 同じ側に連続しすぎないよう交互寄りのランダム
    const side: Side =
      Math.random() < 0.72
        ? this.lastSpawnSide === 'left'
          ? 'right'
          : 'left'
        : this.lastSpawnSide;
    this.lastSpawnSide = side;

    const x =
      side === 'left'
        ? WALL_WIDTH + width / 2
        : GAME_WIDTH - WALL_WIDTH - width / 2;
    const y = -height;
    const color = side === 'left' ? 0xfb923c : 0xf43f5e;

    const glow = this.add
      .rectangle(x, y, width + 6, height + 6, color, 0.22)
      .setDepth(4);
    const rect = this.add
      .rectangle(x, y, width, height, color)
      .setStrokeStyle(2, 0xfef2f2, 0.85)
      .setDepth(5);

    this.obstacles.push({
      rect,
      glow,
      side,
      passed: false,
      width,
      height,
    });
  }

  private spawnTrail(): void {
    const color = this.gravitySide === 'left' ? 0x38bdf8 : 0xf472b6;
    const trail = this.add
      .rectangle(this.playerX, PLAYER_Y, PLAYER_SIZE * 0.72, PLAYER_SIZE * 0.72, color, 0.45)
      .setDepth(5);
    this.trails.push(trail);
    this.tweens.add({
      targets: trail,
      alpha: 0,
      scale: 0.3,
      duration: 180,
      onComplete: () => {
        trail.destroy();
        this.trails = this.trails.filter((t) => t !== trail);
      },
    });
  }

  private clearObstacles(): void {
    for (const obs of this.obstacles) {
      obs.rect.destroy();
      obs.glow.destroy();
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
    const dt = Math.min(delta, 50) / 1000;
    const progress = Math.min(1, this.elapsedMs / this.roundDurationMs);
    const scrollSpeed =
      this.phase === 'playing' ? 320 + progress * 240 : 120;

    // 背景スピードライン更新
    for (const line of this.speedLines) {
      line.y += scrollSpeed * 0.65 * dt;
      if (line.y > GAME_HEIGHT + 40) {
        line.y = -40;
        line.x = Phaser.Math.Between(WALL_WIDTH + 16, GAME_WIDTH - WALL_WIDTH - 16);
      }
    }

    if (this.phase !== 'playing') {
      return;
    }

    this.elapsedMs += delta;
    const remaining = Math.max(0, this.roundDurationMs - this.elapsedMs);

    // プレイヤー横移動（重力加速度）
    const accel = this.gravitySide === 'right' ? 4200 : -4200;
    this.playerVx += accel * dt;
    const prevX = this.playerX;
    this.playerX += this.playerVx * dt;

    if (this.playerX <= LEFT_X) {
      this.playerX = LEFT_X;
      this.playerVx = 0;
    } else if (this.playerX >= RIGHT_X) {
      this.playerX = RIGHT_X;
      this.playerVx = 0;
    }

    if (Math.abs(this.playerX - prevX) > 3) {
      this.spawnTrail();
    }

    this.player.setPosition(this.playerX, PLAYER_Y);
    this.playerCore.setPosition(this.playerX, PLAYER_Y);

    // 障害物スポーン（後半ほどテンポアップ）
    this.spawnTimerMs -= delta;
    if (this.spawnTimerMs <= 0) {
      this.spawnObstacle(progress);
      const baseInterval = 880 - progress * 340;
      this.spawnTimerMs = Phaser.Math.Between(
        Math.round(baseInterval * 0.85),
        Math.round(baseInterval * 1.15),
      );
    }

    // 障害物移動・通過スコア・当たり判定
    const hitHalf = PLAYER_SIZE * 0.42; // 少し優しめの当たり判定で爽快感を出す
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.rect.y += scrollSpeed * dt;
      obs.glow.y = obs.rect.y;

      // 当たり判定（AABB）
      const dx = Math.abs(this.playerX - obs.rect.x);
      const dy = Math.abs(PLAYER_Y - obs.rect.y);
      if (dx < hitHalf + obs.width / 2 && dy < hitHalf + obs.height / 2) {
        this.finishRound(false);
        return;
      }

      // 通過ボーナス
      if (!obs.passed && obs.rect.y > PLAYER_Y + PLAYER_SIZE) {
        obs.passed = true;
        this.dodgedCount += 1;
        this.score += 25;
      }

      // 画面外で破棄
      if (obs.rect.y > GAME_HEIGHT + 60) {
        obs.rect.destroy();
        obs.glow.destroy();
        this.obstacles.splice(i, 1);
      }
    }

    // 時間経過スコア（1秒あたり10点ベース）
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
        flipCount: this.flipCount,
        dodgedCount: this.dodgedCount,
        obstacleCount: this.obstacles.length,
        cleared: this.cleared,
      },
    });
  }
}
