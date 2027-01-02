import { getOptions, updateOptions } from './options';

/**
 * Web Audio API を使った外部アセット不要のプロシージャルSEエンジン。
 * 共通オプション基盤（muted / volume）と自動連動する。
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;

  unlock(): void {
    if (getOptions().muted) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  isMuted(): boolean {
    return getOptions().muted;
  }

  toggleMute(): boolean {
    const next = updateOptions({ muted: !getOptions().muted });
    return next.muted;
  }

  private getContext(): AudioContext | null {
    const opts = getOptions();
    if (opts.muted || opts.volume <= 0) return null;
    if (!this.ctx) {
      this.unlock();
    }
    if (!this.ctx || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  playStart(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 440, 660, 0.08, 'triangle', 0.14, now);
    this.tone(ctx, 660, 880, 0.1, 'triangle', 0.14, now + 0.07);
  }

  playFlip(toRight: boolean): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // 左右でわずかにピッチを変えてリズム感を生む
    const startFreq = toRight ? 260 : 320;
    const endFreq = toRight ? 580 : 480;
    this.tone(ctx, startFreq, endFreq, 0.09, 'sine', 0.16, now);
    this.tone(ctx, startFreq * 1.5, endFreq * 1.2, 0.05, 'triangle', 0.07, now);
  }

  playLand(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 140, 65, 0.05, 'triangle', 0.12, now);
  }

  playPass(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 520, 620, 0.04, 'sine', 0.05, now);
  }

  /**
   * ニアミス時の上昇音階チャイム（コンボ数でペンタトニック音階が上がる）
   */
  playNearMiss(combo: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
    const base = scale[Math.min(Math.max(0, combo - 1), scale.length - 1)];
    this.tone(ctx, base, base * 1.25, 0.11, 'sine', 0.18, now);
    this.tone(ctx, base * 1.5, base * 2, 0.13, 'triangle', 0.1, now + 0.03);
  }

  playPhaseUp(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 392, 523.25, 0.09, 'sawtooth', 0.08, now);
    this.tone(ctx, 523.25, 783.99, 0.14, 'sawtooth', 0.08, now + 0.08);
  }

  playHit(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // 低音インパクト
    this.tone(ctx, 180, 38, 0.28, 'sawtooth', 0.24, now);
    // ノイズバースト
    this.noiseBurst(ctx, 0.18, 0.18, now);
  }

  playClear(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.tone(ctx, freq, freq * 1.02, 0.18, 'triangle', 0.16, now + i * 0.09);
    });
  }

  /** ガチャ／発掘チャージ音（0.45秒かけて上昇） */
  playCharge(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 180, 720, 0.44, 'sine', 0.14, now);
    this.tone(ctx, 270, 1080, 0.44, 'triangle', 0.08, now + 0.04);
  }

  /** 昇格（Fake-out）時のガラスが割れて跳ね上がるような衝撃音 */
  playUpgradeCrack(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, 0.12, 0.2, now);
    this.tone(ctx, 620, 1480, 0.18, 'sawtooth', 0.11, now);
    this.tone(ctx, 930, 1860, 0.22, 'sine', 0.15, now + 0.05);
  }

  /** レア度別の解放ファンファーレ */
  playRarityReveal(rarity: 'COMMON' | 'RARE' | 'EPIC' | 'LEGEND'): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (rarity === 'COMMON') {
      this.tone(ctx, 440, 587.33, 0.14, 'triangle', 0.14, now);
      return;
    }
    if (rarity === 'RARE') {
      [523.25, 659.25, 783.99].forEach((f, i) => {
        this.tone(ctx, f, f * 1.01, 0.16, 'triangle', 0.15, now + i * 0.07);
      });
      return;
    }
    if (rarity === 'EPIC') {
      [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((f, i) => {
        this.tone(ctx, f, f * 1.02, 0.22, 'triangle', 0.17, now + i * 0.065);
      });
      return;
    }
    // LEGEND: 重厚な和音＋キラキラ高音アルペジオ
    this.tone(ctx, 261.63, 261.63, 0.55, 'sawtooth', 0.08, now);
    [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
      this.tone(ctx, f, f * 1.02, 0.28, 'sine', 0.18, now + i * 0.07);
      this.tone(ctx, f * 1.5, f * 1.5, 0.18, 'triangle', 0.08, now + i * 0.07 + 0.03);
    });
  }

  /** UI クリック・タブ切替の軽快なポップ音 */
  playUiClick(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 640, 860, 0.045, 'sine', 0.11, now);
  }

  /** タメ中のスネア風ドラムロール（ダダダダダッ！） */
  playDrumroll(durationSec = 0.36): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const hits = Math.max(4, Math.floor(durationSec / 0.055));
    for (let i = 0; i < hits; i++) {
      const t = now + i * 0.052;
      const ratio = i / hits;
      this.noiseBurst(ctx, 0.032, 0.07 + ratio * 0.06, t);
      this.tone(ctx, 190 + ratio * 160, 140 + ratio * 120, 0.035, 'triangle', 0.09, t);
    }
  }

  /** 銀クロッシュが開く「パカッ！シュポン！」音 */
  playClocheOpen(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 320, 980, 0.09, 'sine', 0.18, now);
    this.tone(ctx, 1180, 1560, 0.08, 'triangle', 0.11, now + 0.04);
  }

  /** カオス罠を引いたときのバラエティ風「デデーン！／ズコーッ！」 */
  playChaosGag(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // 衝撃の低音＋不協和音スライド
    this.noiseBurst(ctx, 0.16, 0.18, now);
    this.tone(ctx, 220, 110, 0.24, 'sawtooth', 0.18, now);
    this.tone(ctx, 311.13, 146.83, 0.28, 'sawtooth', 0.14, now + 0.04);
    this.tone(ctx, 165, 73.42, 0.34, 'square', 0.11, now + 0.12);
  }

  /** 当たり（神引き）の華やかな「ジャジャーン！」 */
  playHeavenJackpot(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => {
      this.tone(ctx, f, f * 1.01, 0.26, 'triangle', 0.16, now + i * 0.045);
    });
    this.tone(ctx, 1567.98, 2093.0, 0.18, 'sine', 0.11, now + 0.14);
  }

  /** 予想的中「ピンポーン！」 */
  playQuizCorrect(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 880, 880, 0.11, 'sine', 0.18, now);
    this.tone(ctx, 1174.66, 1174.66, 0.24, 'sine', 0.2, now + 0.11);
  }

  /** 予想外れ「ブブー！」 */
  playQuizWrong(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 175, 165, 0.12, 'sawtooth', 0.15, now);
    this.tone(ctx, 145, 130, 0.18, 'sawtooth', 0.16, now + 0.14);
  }

  /** リズムビート用キックドラム（BPM同期） */
  playBeatKick(fever = false): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, fever ? 170 : 145, 42, 0.11, 'sine', fever ? 0.2 : 0.15, now);
    this.tone(ctx, 95, 36, 0.08, 'triangle', fever ? 0.12 : 0.08, now);
  }

  /** リズムビート用スネア */
  playBeatSnare(fever = false): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, 0.085, fever ? 0.14 : 0.1, now);
    this.tone(ctx, 240, 140, 0.07, 'triangle', fever ? 0.1 : 0.07, now);
  }

  /** リズムビート用ハイハット */
  playBeatHiHat(accent = false): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, accent ? 0.045 : 0.025, accent ? 0.07 : 0.045, now);
    this.tone(ctx, accent ? 5400 : 4200, 3200, 0.025, 'square', 0.02, now);
  }

  /** オフィス備品スマッシュ破壊SE（コンボ・Tier・PERFECT・FEVER連動） */
  playOfficeSmash(
    tier: number,
    combo: number,
    perfect: boolean,
    fever: boolean,
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
    const baseFreq = scale[Math.min(combo, scale.length - 1)] * (1 + tier * 0.06);

    // 豪快な破砕ノイズ＋低音パンチ
    this.noiseBurst(ctx, perfect ? 0.13 : 0.085, perfect ? 0.2 : 0.13, now);
    this.tone(ctx, 180 + tier * 20, 55, 0.12, 'sawtooth', perfect ? 0.16 : 0.11, now);

    // 上昇音階シンセヒット
    this.tone(ctx, baseFreq, baseFreq * 1.18, perfect ? 0.14 : 0.09, 'triangle', perfect ? 0.17 : 0.12, now);
    if (perfect) {
      this.tone(ctx, baseFreq * 1.5, baseFreq * 2.0, 0.16, 'sine', 0.13, now + 0.025);
    }
    if (fever) {
      this.tone(ctx, baseFreq * 2.0, baseFreq * 2.5, 0.18, 'square', 0.09, now + 0.04);
    }
  }

  /** キチゲ解放フィーバー突入ファンファーレ */
  playFeverTrigger(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(ctx, f, f * 1.06, 0.22, 'sawtooth', 0.14, now + i * 0.045);
    });
    this.noiseBurst(ctx, 0.22, 0.18, now + 0.15);
  }

  /** 軽いミスブザー（リズム復帰を妨げない短音） */
  playRhythmMiss(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 155, 110, 0.09, 'sawtooth', 0.11, now);
  }

  /** 30秒完走フィニッシュ・特大達成ファンファーレ */
  playFinishFanfare(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((f, i) => {
      this.tone(ctx, f, f * 1.02, 0.38, 'triangle', 0.15, now + i * 0.06);
    });
    this.noiseBurst(ctx, 0.24, 0.16, now + 0.28);
  }

  /** イントロで椅子を蹴り飛ばして立ち上がる衝撃SE */
  playChairKick(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, 0.15, 0.2, now);
    this.tone(ctx, 210, 62, 0.16, 'sawtooth', 0.18, now);
    this.tone(ctx, 380, 620, 0.14, 'triangle', 0.14, now + 0.05);
  }

  /** ちゃぶ台返し（上フリック）専用SE：重量級の跳ね上げ＋豪快炸裂 */
  playTableFlip(fever = false): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, 0.18, 0.22, now);
    this.tone(ctx, 140, 560, 0.19, 'sawtooth', 0.18, now);
    this.tone(ctx, 280, fever ? 1120 : 880, 0.22, 'triangle', 0.17, now + 0.04);
    this.tone(ctx, 523.25, 1046.5, 0.2, 'sine', 0.14, now + 0.09);
  }

  /** 上司打ち上げ専用SE：ヒューーーン…ドカーン！ */
  playBossLaunch(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // 打ち上げ衝撃
    this.noiseBurst(ctx, 0.18, 0.22, now);
    this.tone(ctx, 130, 52, 0.18, 'sawtooth', 0.2, now);
    // ヒューーーーン上昇ホイッスル
    this.tone(ctx, 320, 1680, 0.68, 'sine', 0.15, now + 0.06);
    this.tone(ctx, 480, 2100, 0.65, 'triangle', 0.08, now + 0.08);
  }

  /** 上空でキラリ★と星になって消えるSE */
  playTwinkleStar(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 1567.98, 2093.0, 0.14, 'sine', 0.15, now);
    this.tone(ctx, 2093.0, 3135.96, 0.22, 'triangle', 0.13, now + 0.07);
  }

  /** 巨大ハンコ／書類ドスン落下SE（ED4・ED5用） */
  playStampSlam(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, 0.11, 0.18, now);
    this.tone(ctx, 165, 48, 0.15, 'sawtooth', 0.18, now);
  }

  /** 同僚が巻き込まれて吹っ飛ぶコミカルSE（「うわぁ〜！」風ピッチスライド） */
  playColleagueLaunch(index = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBase = 340 + (index % 4) * 55;
    this.tone(ctx, pitchBase, pitchBase * 2.15, 0.22, 'triangle', 0.13, now);
    this.tone(ctx, pitchBase * 1.4, pitchBase * 0.78, 0.16, 'sine', 0.08, now + 0.09);
  }

  /** 2カメ横アングル・スローモーションラッシュ突入SE（ドラマチック減速音） */
  playRushStart(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 720, 180, 0.24, 'sawtooth', 0.14, now);
    this.tone(ctx, 523.25, 1046.5, 0.18, 'triangle', 0.13, now + 0.06);
  }

  /** お局予兆SE（不気味な低音＋首がギギギと回るきしみ音） */
  playOtsuboneWarn(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 110, 92, 0.55, 'sawtooth', 0.12, now);
    this.tone(ctx, 155.56, 146.83, 0.55, 'triangle', 0.09, now);
    // 首きしみクリック3連
    for (let i = 0; i < 3; i++) {
      this.tone(ctx, 360 - i * 40, 190, 0.06, 'square', 0.07, now + 0.1 + i * 0.14);
    }
  }

  /** お局に見つかった瞬間のホラー衝撃SE */
  playOtsuboneCaught(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, 0.22, 0.22, now);
    this.tone(ctx, 880, 622.25, 0.45, 'sawtooth', 0.16, now);
    this.tone(ctx, 622.25, 440, 0.48, 'square', 0.12, now + 0.03);
    this.tone(ctx, 110, 48, 0.45, 'sawtooth', 0.18, now);
  }

  /** お局監視を耐え切った時の安堵＆反動ボーナスSE */
  playOtsuboneSafe(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 523.25, 783.99, 0.14, 'triangle', 0.13, now);
    this.tone(ctx, 783.99, 1046.5, 0.2, 'sine', 0.13, now + 0.08);
  }

  /** エンディング分岐別の専用フィニッシュ音 */
  playEndingSting(endingId: string): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (endingId === 'otsubone-endless-lecture') {
      // 不気味なオルゴール風ホラーコメディ下降音
      [587.33, 554.37, 466.16, 392.0, 293.66].forEach((f, i) => {
        this.tone(ctx, f, f * 0.98, 0.24, 'triangle', 0.13, now + i * 0.13);
      });
      return;
    }
    if (endingId === 'apology-letters-1000') {
      // 警告パトランプ＋絶望下降音
      this.tone(ctx, 440, 311.13, 0.22, 'sawtooth', 0.14, now);
      this.tone(ctx, 311.13, 196, 0.34, 'sawtooth', 0.15, now + 0.2);
      return;
    }
    if (endingId === 'iron-mental-promotion') {
      // 学校のチャイム風＋軽いズコー
      [523.25, 659.25, 587.33, 392.0].forEach((f, i) => {
        this.tone(ctx, f, f, 0.18, 'sine', 0.13, now + i * 0.12);
      });
      return;
    }
    if (endingId === 'space-table-flip') {
      // 宇宙ワープ上昇アルペジオ
      [392.0, 523.25, 659.25, 987.77, 1318.5, 1760.0].forEach((f, i) => {
        this.tone(ctx, f, f * 1.08, 0.26, 'sine', 0.15, now + i * 0.065);
      });
      return;
    }
    // legendary-clockout / new-ceo: 豪華ファンファーレ
    this.playFinishFanfare();
  }

  private tone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startTime: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, endFreq),
      startTime + duration,
    );

    const masterVol = getOptions().volume;
    const scaledVol = Math.max(0.0001, volume * masterVol);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(scaledVol, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseBurst(
    ctx: AudioContext,
    duration: number,
    volume: number,
    startTime: number,
  ): void {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, startTime);
    filter.frequency.exponentialRampToValueAtTime(140, startTime + duration);

    const masterVol = getOptions().volume;
    const scaledVol = Math.max(0.001, volume * masterVol);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(scaledVol, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    source.start(startTime);
  }
}
