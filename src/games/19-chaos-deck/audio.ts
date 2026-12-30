import type { SfxName } from './types';

class ChaosAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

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

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tone(
    ctx: AudioContext,
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0
  ): void {
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseBurst(ctx: AudioContext, duration: number, freq: number, gainPeak: number, delay = 0): void {
    const now = ctx.currentTime + delay;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  public play(name: SfxName, meta = 0): void {
    try {
      const ctx = this.getCtx();
      if (!ctx) return;

      switch (name) {
        case 'card-play': {
          this.noiseBurst(ctx, 0.055, 2200, 0.14);
          this.tone(ctx, 360, 560, 0.065, 'triangle', 0.11);
          break;
        }
        case 'card-draw': {
          this.noiseBurst(ctx, 0.06, 1500, 0.1);
          this.tone(ctx, 260, 190, 0.06, 'sine', 0.07);
          break;
        }
        case 'reverse': {
          this.tone(ctx, 320, 740, 0.14, 'sawtooth', 0.07);
          this.tone(ctx, 740, 380, 0.16, 'triangle', 0.09, 0.1);
          break;
        }
        case 'skip': {
          this.tone(ctx, 540, 320, 0.08, 'square', 0.07);
          this.tone(ctx, 320, 210, 0.1, 'square', 0.06, 0.075);
          break;
        }
        case 'stack': {
          const boost = Math.min(12, Math.max(2, meta));
          const base = 180 + boost * 28;
          this.tone(ctx, base, base * 1.45, 0.14, 'sawtooth', 0.1);
          this.tone(ctx, 110, 75, 0.18, 'triangle', 0.14);
          this.tone(ctx, base * 1.5, base * 2, 0.12, 'triangle', 0.08, 0.08);
          break;
        }
        case 'wild': {
          const notes = [392, 493.88, 587.33, 739.99, 880];
          notes.forEach((n, idx) => {
            this.tone(ctx, n, n * 1.02, 0.24, 'triangle', 0.065, idx * 0.032);
          });
          break;
        }
        case 'swap': {
          const seq = [330, 440, 554.37, 659.25, 440];
          seq.forEach((n, idx) => {
            this.tone(ctx, n, n, 0.09, 'sine', 0.08, idx * 0.045);
          });
          break;
        }
        case 'chaos': {
          this.tone(ctx, 523.25, 523.25, 0.11, 'sawtooth', 0.09, 0);
          this.tone(ctx, 659.25, 659.25, 0.11, 'sawtooth', 0.09, 0.07);
          this.tone(ctx, 1046.5, 1046.5, 0.24, 'triangle', 0.12, 0.14);
          break;
        }
        case 'catch': {
          this.tone(ctx, 310, 140, 0.22, 'sawtooth', 0.11);
          this.tone(ctx, 220, 95, 0.26, 'square', 0.08, 0.12);
          break;
        }
        case 'turn': {
          this.tone(ctx, 660, 880, 0.1, 'sine', 0.065);
          break;
        }
        case 'win': {
          const fanfare = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
          const times = [0, 0.09, 0.18, 0.28, 0.42, 0.52];
          const durs = [0.12, 0.12, 0.14, 0.2, 0.12, 0.42];
          fanfare.forEach((f, i) => {
            this.tone(ctx, f, f, durs[i], 'triangle', 0.11, times[i]);
            this.tone(ctx, f * 0.5, f * 0.5, durs[i], 'sine', 0.06, times[i]);
          });
          break;
        }
      }
    } catch {
      // Safe no-op
    }
  }
}

export const chaosAudio = new ChaosAudioEngine();
