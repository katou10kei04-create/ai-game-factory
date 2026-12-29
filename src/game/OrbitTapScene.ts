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

const GAME_ID = 'orbit-tap-60';
const NORMAL_DURATION_MS = 60_000;
const TEST_DURATION_MS = 2_500;
const MAX_LIVES = 3;

const CENTER_X = GAME_WIDTH / 2;
const CENTER_Y = GAME_HEIGHT * 0.52;
const RING_RADIUS = 116;

function normalizeAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

function shortestAngleDiff(a: number, b: number): number {
  const diff = Math.abs(normalizeAngle(a) - normalizeAngle(b));
  return Math.min(diff, Math.PI * 2 - diff);
}

/**
 * 2本目: ORBIT TAP（回転リング・タイミング＆コンボ型60秒ゲーム）
 * - 光点がターゲット弧と重なった瞬間にタップ / Space でヒット！
 * - ヒットごとに回転方向が反転し、コンボで加速＆高倍率
 * - 3回ミスでゲームオーバー、60秒生き残ればクリア
 */
export class OrbitTapScene extends Phaser.Scene {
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

  private lives = MAX_LIVES;
  private hits = 0;
  private perfects = 0;
  private combo = 0;
  private maxCombo = 0;
  private gameOverAtMs = 0;

  private cursorAngle = 0;
  private direction: 1 | -1 = 1;
  private angularSpeed = 2.0; // rad/s
  private targetAngle = Math.PI;
  private targetHalfArc = 0.34; // rad (約±19.5度)

  private ringGraphics!: Phaser.GameObjects.Graphics;
  private cursorDot!: Phaser.GameObjects.Arc;
  private cursorHalo!: Phaser.GameObjects.Arc;
  private centerComboText!: Phaser.GameObjects.Text;
  private centerSubText!: Phaser.GameObjects.Text;

  private scoreText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private livesText!: Phaser.GameObjects.Text;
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
    super('OrbitTapScene');
  }

  create(): void {
    ensureCommonTextures(this);
    this.cameras.main.setBackgroundColor('#090d1a');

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
      this.unbindInput?.();
      this.unbindAbandon?.();
      hideShareOverlay();
    });

    this.redrawRing();
    this.syncHudAndState();
  }

  private createArena(): void {
    // 装飾的な外周ガイド円
    this.add
      .circle(CENTER_X, CENTER_Y, RING_RADIUS + 26)
      .setStrokeStyle(1, 0x1e293b, 0.7)
      .setDepth(1);
    this.add
      .circle(CENTER_X, CENTER_Y, RING_RADIUS - 26)
      .setStrokeStyle(1, 0x1e293b, 0.7)
      .setDepth(1);

    this.ringGraphics = this.add.graphics().setDepth(4);

    this.cursorHalo = this.add
      .circle(CENTER_X + RING_RADIUS, CENTER_Y, 18, 0x38bdf8, 0.25)
      .setDepth(6);
    this.cursorDot = this.add
      .circle(CENTER_X + RING_RADIUS, CENTER_Y, 10, 0xf8fafc)
      .setStrokeStyle(3, 0x38bdf8)
      .setDepth(7);

    this.centerComboText = this.add
      .text(CENTER_X, CENTER_Y - 8, '0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '46px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5)
      .setDepth(5);

    this.centerSubText = this.add
      .text(CENTER_X, CENTER_Y + 30, 'COMBO', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#94a3b8',
      })
      .setOrigin(0.5)
      .setDepth(5);
  }

  private createHud(): void {
    this.progressBarBg = this.add
      .rectangle(GAME_WIDTH / 2, 16, GAME_WIDTH - 76, 8, 0x1e293b)
      .setDepth(10);
    this.progressBarFill = this.add
      .rectangle(38, 16, 0, 8, 0xa855f7)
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

    this.livesText = this.add
      .text(38, 58, '♥♥♥', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        color: '#fb7185',
      })
      .setDepth(10);

    this.timerText = this.add
      .text(GAME_WIDTH - 72, 30, '60.0s', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '21px',
        fontStyle: 'bold',
        color: '#c084fc',
      })
      .setOrigin(1, 0)
      .setDepth(10);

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
    const titleBackdrop = this.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.44,
        GAME_WIDTH - 64,
        280,
        0x0f172a,
        0.9,
      )
      .setStrokeStyle(2, 0xa855f7, 0.75);

    const titleHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.35, 'ORBIT TAP', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    const titleSub = this.add
      .text(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.45,
        '光点がターゲットに重なった瞬間にタップ！\n連続ヒットでコンボ倍率アップ\n60秒間 撃ち抜け！',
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
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.56, '▶ タップしてスタート', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#c084fc',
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

    const overBackdrop = this.add
      .rectangle(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.42,
        GAME_WIDTH - 64,
        280,
        0x0f172a,
        0.92,
      )
      .setStrokeStyle(2, 0xfbbf24, 0.75);

    this.overHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.31, 'GAME OVER', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#f87171',
      })
      .setOrigin(0.5);

    this.resultText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.43, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        color: '#f8fafc',
        align: 'center',
        lineSpacing: 8,
      })
      .setOrigin(0.5);

    const retryHint = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.54, '↻ タップ / Space でリトライ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#c084fc',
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
      this.attemptHit();
      return;
    }

    if (this.phase === 'gameover') {
      const cooldownMs = this.testMode ? 0 : 350;
      if (this.time.now - this.gameOverAtMs < cooldownMs) {
        return;
      }
      this.retryCount += 1;
      this.startRound(true);
    }
  }

  private startRound(isRetry: boolean): void {
    hideShareOverlay();
    this.phase = 'playing';
    this.score = 0;
    this.elapsedMs = 0;
    this.cleared = false;
    this.lives = MAX_LIVES;
    this.hits = 0;
    this.perfects = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.cursorAngle = 0;
    this.direction = 1;
    this.angularSpeed = 2.05;
    this.targetHalfArc = 0.36;
    this.targetAngle = Math.PI * 0.85;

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

    this.redrawRing();
    this.syncHudAndState();
  }

  private spawnNextTarget(): void {
    // 現在のカーソルから 105°〜245° 離れた位置に次のターゲットを配置
    const offset = Phaser.Math.FloatBetween(1.85, 4.25) * this.direction;
    this.targetAngle = normalizeAngle(this.cursorAngle + offset);

    // コンボ＆時間に応じて徐々にスリリングに（下限を設けて常にフェア）
    const progress = Math.min(1, this.elapsedMs / this.roundDurationMs);
    this.angularSpeed = Math.min(4.2, 2.05 + progress * 1.45 + Math.min(this.combo, 20) * 0.045);
    this.targetHalfArc = Math.max(0.22, 0.36 - progress * 0.09);
  }

  private attemptHit(): void {
    const diff = shortestAngleDiff(this.cursorAngle, this.targetAngle);
    const dotX = CENTER_X + Math.cos(this.cursorAngle) * RING_RADIUS;
    const dotY = CENTER_Y + Math.sin(this.cursorAngle) * RING_RADIUS;

    if (diff <= this.targetHalfArc) {
      const isPerfect = diff <= this.targetHalfArc * 0.42;
      this.hits += 1;
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      if (isPerfect) this.perfects += 1;

      const mult = Math.min(5, 1 + Math.floor(this.combo / 4));
      const gain = (isPerfect ? 100 : 50) * mult;
      this.score += gain;

      // 回転反転＋気持ちいい演出
      this.direction = this.direction === 1 ? -1 : 1;
      this.soundEngine.playNearMiss(this.combo);
      spawnBurst(this, dotX, dotY, isPerfect ? 0xfbbf24 : 0xc084fc, isPerfect ? 18 : 10, [80, 240]);
      spawnShockwave(this, dotX, dotY, isPerfect ? 0xfbbf24 : 0x38bdf8, isPerfect ? 54 : 38);
      spawnFloatingText(
        this,
        dotX,
        dotY - 20,
        isPerfect ? `PERFECT! +${gain}` : `GOOD +${gain}`,
        isPerfect ? '#fbbf24' : '#38bdf8',
        isPerfect ? '18px' : '15px',
      );

      this.centerComboText.setScale(1.3);
      this.tweens.add({
        targets: this.centerComboText,
        scale: 1,
        duration: 140,
        ease: 'Quad.easeOut',
      });

      this.spawnNextTarget();
      this.redrawRing();
      this.syncHudAndState();
      return;
    }

    // ミス判定
    this.combo = 0;
    this.lives -= 1;
    this.soundEngine.playHit();
    this.cameras.main.shake(150, 0.01);
    spawnFloatingText(this, dotX, dotY - 20, 'MISS!', '#f87171', '18px');

    if (this.lives <= 0) {
      this.finishRound(false);
      return;
    }

    this.syncHudAndState();
  }

  private finishRound(didClear: boolean): void {
    this.phase = 'gameover';
    this.cleared = didClear;
    this.gameOverAtMs = this.time.now;

    if (didClear) {
      this.score += 500;
      this.soundEngine.playClear();
      spawnBurst(this, CENTER_X, CENTER_Y - 80, 0x34d399, 26, [110, 300]);
      spawnBurst(this, CENTER_X - 70, CENTER_Y, 0xc084fc, 22, [100, 260]);
      spawnBurst(this, CENTER_X + 70, CENTER_Y, 0xfbbf24, 22, [100, 260]);
    }

    this.bestScore = Math.max(this.bestScore, this.score);
    this.overHeading.setText(didClear ? '60s CLEAR!' : 'GAME OVER');
    this.overHeading.setColor(didClear ? '#34d399' : '#f87171');
    this.resultText.setText(
      `SCORE: ${this.score}  (BEST: ${this.bestScore})\nHITS: ${this.hits}  /  PERFECT: ${this.perfects}\nMAX COMBO: x${this.maxCombo}`,
    );
    this.gameOverGroup.setVisible(true);

    if (!this.testMode) {
      showShareOverlay({
        gameId: GAME_ID,
        gameTitle: 'ORBIT TAP',
        score: this.score,
        cleared: didClear,
        extraText: `最大コンボx${this.maxCombo} / PERFECT ${this.perfects}`,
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
      cleared: didClear,
      hits: this.hits,
      perfects: this.perfects,
      maxCombo: this.maxCombo,
      reason: didClear ? 'survived_60s' : 'out_of_lives',
    });

    this.syncHudAndState();
  }

  private redrawRing(): void {
    const g = this.ringGraphics;
    g.clear();

    // ベースリング
    g.lineStyle(12, 0x1e293b, 1);
    g.beginPath();
    g.arc(CENTER_X, CENTER_Y, RING_RADIUS, 0, Math.PI * 2, false);
    g.strokePath();

    // ターゲット弧（ヒットゾーン）
    const start = this.targetAngle - this.targetHalfArc;
    const end = this.targetAngle + this.targetHalfArc;
    g.lineStyle(14, 0xa855f7, 0.92);
    g.beginPath();
    g.arc(CENTER_X, CENTER_Y, RING_RADIUS, start, end, false);
    g.strokePath();

    // パーフェクト中央ゾーン（金色ハイライト）
    const pStart = this.targetAngle - this.targetHalfArc * 0.42;
    const pEnd = this.targetAngle + this.targetHalfArc * 0.42;
    g.lineStyle(16, 0xfbbf24, 0.95);
    g.beginPath();
    g.arc(CENTER_X, CENTER_Y, RING_RADIUS, pStart, pEnd, false);
    g.strokePath();
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;

    if (this.phase === 'title') {
      this.cursorAngle = normalizeAngle(this.cursorAngle + 1.2 * dt);
      this.updateCursorPosition();
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    this.elapsedMs += delta;
    this.cursorAngle = normalizeAngle(
      this.cursorAngle + this.angularSpeed * this.direction * dt,
    );
    this.updateCursorPosition();

    const remaining = Math.max(0, this.roundDurationMs - this.elapsedMs);
    if (remaining <= 0) {
      this.finishRound(true);
      return;
    }

    this.syncHudAndState();
  }

  private updateCursorPosition(): void {
    const x = CENTER_X + Math.cos(this.cursorAngle) * RING_RADIUS;
    const y = CENTER_Y + Math.sin(this.cursorAngle) * RING_RADIUS;
    this.cursorDot.setPosition(x, y);
    this.cursorHalo.setPosition(x, y);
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
    this.livesText.setText('♥'.repeat(Math.max(0, this.lives)) + '♡'.repeat(Math.max(0, MAX_LIVES - this.lives)));
    this.centerComboText.setText(`${this.combo}`);
    this.centerSubText.setText(this.combo >= 4 ? `x${Math.min(5, 1 + Math.floor(this.combo / 4))} MULTIPLIER` : 'COMBO');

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
        cursorAngle: Number(this.cursorAngle.toFixed(4)),
        targetAngle: Number(this.targetAngle.toFixed(4)),
        targetHalfArc: Number(this.targetHalfArc.toFixed(4)),
        angleDiff: Number(shortestAngleDiff(this.cursorAngle, this.targetAngle).toFixed(4)),
        lives: this.lives,
        hits: this.hits,
        perfects: this.perfects,
        combo: this.combo,
        maxCombo: this.maxCombo,
        cleared: this.cleared,
      },
    });
  }
}
