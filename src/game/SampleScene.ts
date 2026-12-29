import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { bindPrimaryAction } from '../core/input';
import { TelemetryClient } from '../core/telemetry';

const GAME_ID = 'template-sample';
const NORMAL_DURATION_MS = 15_000;
const TEST_DURATION_MS = 2_000;

/**
 * テンプレート動作確認用のサンプルシーン。
 * 新しいゲームを作る際は、このファイルを差し替えるだけで
 * 共通基盤（状態フック・テレメトリ・スマホ対応・Playwrightテスト）がそのまま動く。
 */
export class SampleScene extends Phaser.Scene {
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

  private titleGroup!: Phaser.GameObjects.Container;
  private gameOverGroup!: Phaser.GameObjects.Container;
  private scoreText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private resultText!: Phaser.GameObjects.Text;
  private orb!: Phaser.GameObjects.Arc;
  private unbindInput?: () => void;

  constructor() {
    super('SampleScene');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#0f172a');

    // HUD
    this.scoreText = this.add
      .text(24, 24, 'SCORE 0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setDepth(10);

    this.timerText = this.add
      .text(GAME_WIDTH - 24, 24, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(1, 0)
      .setDepth(10);

    // プレイ中のターゲットオブジェクト
    this.orb = this.add.circle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 46, 0x38bdf8);
    this.orb.setStrokeStyle(4, 0xe0f2fe);
    this.orb.setVisible(false);

    // タイトル画面
    const titleHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.36, 'AI GAME FACTORY', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '30px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    const titleSub = this.add
      .text(
        GAME_WIDTH / 2,
        GAME_HEIGHT * 0.48,
        'タップ または Space でスタート\nプレイ中に連打してスコアを伸ばそう',
        {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '18px',
          color: '#cbd5e1',
          align: 'center',
          lineSpacing: 8,
        },
      )
      .setOrigin(0.5);

    this.titleGroup = this.add.container(0, 0, [titleHeading, titleSub]);

    // ゲームオーバー画面
    const overHeading = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.36, 'TIME UP!', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '36px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setOrigin(0.5);

    this.resultText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.48, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '22px',
        color: '#f8fafc',
        align: 'center',
        lineSpacing: 8,
      })
      .setOrigin(0.5);

    const retryHint = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT * 0.62, 'タップ または Space でリトライ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        color: '#38bdf8',
      })
      .setOrigin(0.5);

    this.gameOverGroup = this.add
      .container(0, 0, [overHeading, this.resultText, retryHint])
      .setVisible(false);

    this.unbindInput = bindPrimaryAction(this, () => this.handlePrimaryAction());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unbindInput?.();
    });

    this.syncHudAndState();
  }

  private handlePrimaryAction(): void {
    if (this.phase === 'title') {
      this.startRound(false);
      return;
    }

    if (this.phase === 'playing') {
      this.score += 10;
      this.orb.setScale(1.22);
      this.tweens.add({
        targets: this.orb,
        scale: 1,
        duration: 120,
        ease: 'Quad.easeOut',
      });
      this.syncHudAndState();
      return;
    }

    if (this.phase === 'gameover') {
      this.retryCount += 1;
      this.startRound(true);
    }
  }

  private startRound(isRetry: boolean): void {
    this.phase = 'playing';
    this.score = 0;
    this.elapsedMs = 0;

    this.titleGroup.setVisible(false);
    this.gameOverGroup.setVisible(false);
    this.orb.setVisible(true);

    if (isRetry) {
      this.telemetry.track('retry', { retryCount: this.retryCount });
    }
    this.telemetry.track('game_start', {
      isRetry,
      isTestMode: this.testMode,
    });

    this.syncHudAndState();
  }

  private finishRound(): void {
    this.phase = 'gameover';
    this.bestScore = Math.max(this.bestScore, this.score);
    this.orb.setVisible(false);
    this.resultText.setText(
      `SCORE: ${this.score}\nBEST: ${this.bestScore}`,
    );
    this.gameOverGroup.setVisible(true);

    this.telemetry.track('game_over', {
      score: this.score,
      bestScore: this.bestScore,
      durationMs: Math.round(this.elapsedMs),
      reason: 'time_up',
    });

    this.syncHudAndState();
  }

  update(_time: number, delta: number): void {
    if (this.phase !== 'playing') {
      return;
    }

    this.elapsedMs += delta;
    const remaining = Math.max(0, this.roundDurationMs - this.elapsedMs);

    // オーブを軽く浮遊させて描画更新を視覚化
    this.orb.y = GAME_HEIGHT / 2 + Math.sin(this.elapsedMs / 250) * 18;

    if (remaining <= 0) {
      this.finishRound();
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
    });
  }
}
