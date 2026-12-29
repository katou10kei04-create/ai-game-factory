/**
 * Web Audio API を使った外部アセット不要のプロシージャルSEエンジン。
 * 2本目以降のゲームでもそのまま使い回せる共通基盤。
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  unlock(): void {
    if (this.muted) return;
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
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private getContext(): AudioContext | null {
    if (this.muted) return null;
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

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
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

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    source.start(startTime);
  }
}
