import type { SfxKey } from './types';

class SkyFallAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastPlayed = new Map<SfxKey, number>();

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public play(key: SfxKey): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const nowMs = performance.now();
    const minGap = key === 'crack' || key === 'drop' ? 45 : 35;
    const prev = this.lastPlayed.get(key) ?? 0;
    if (nowMs - prev < minGap) return;
    this.lastPlayed.set(key, nowMs);

    const t = ctx.currentTime;
    try {
      switch (key) {
        case 'crack':
          this.playTone(ctx, t, 'triangle', 920, 540, 0.055, 0.075);
          break;
        case 'drop':
          this.playTone(ctx, t, 'sine', 340, 120, 0.11, 0.07);
          break;
        case 'jump':
          this.playTone(ctx, t, 'sine', 240, 590, 0.12, 0.12);
          this.playTone(ctx, t + 0.02, 'triangle', 420, 740, 0.08, 0.05);
          break;
        case 'dive':
          this.playTone(ctx, t, 'sawtooth', 260, 90, 0.14, 0.09);
          this.playTone(ctx, t, 'triangle', 520, 210, 0.12, 0.08);
          break;
        case 'bump':
          this.playTone(ctx, t, 'sine', 180, 340, 0.09, 0.16);
          this.playTone(ctx, t + 0.03, 'triangle', 140, 75, 0.11, 0.14);
          break;
        case 'laserHit':
          this.playTone(ctx, t, 'sawtooth', 620, 140, 0.18, 0.13);
          this.playTone(ctx, t + 0.02, 'square', 310, 95, 0.16, 0.08);
          break;
        case 'layerFall':
          this.playTone(ctx, t, 'sine', 520, 190, 0.24, 0.11);
          this.playTone(ctx, t + 0.06, 'triangle', 380, 150, 0.2, 0.08);
          break;
        case 'elim':
          this.playTone(ctx, t, 'sawtooth', 280, 62, 0.34, 0.14);
          this.playTone(ctx, t + 0.05, 'sine', 190, 48, 0.38, 0.15);
          break;
        case 'countdown':
          this.playTone(ctx, t, 'triangle', 440, 440, 0.11, 0.11);
          break;
        case 'go':
          this.playTone(ctx, t, 'triangle', 660, 880, 0.18, 0.15);
          this.playTone(ctx, t + 0.04, 'sine', 880, 1100, 0.22, 0.12);
          break;
        case 'crown':
          this.playArpeggio(ctx, t, [523.25, 659.25, 783.99, 1046.5], 0.075, 0.13);
          break;
        case 'victory':
          this.playArpeggio(ctx, t, [523.25, 659.25, 783.99, 1046.5, 1318.5], 0.085, 0.15);
          break;
      }
    } catch {
      // Ignore Web Audio scheduling edge cases
    }
  }

  private playTone(
    ctx: AudioContext,
    start: number,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private playArpeggio(
    ctx: AudioContext,
    start: number,
    freqs: number[],
    step: number,
    vol: number
  ): void {
    for (let i = 0; i < freqs.length; i++) {
      this.playTone(ctx, start + i * step, 'triangle', freqs[i], freqs[i] * 1.01, 0.22, vol);
    }
  }
}

export const skyFallAudio = new SkyFallAudio();
