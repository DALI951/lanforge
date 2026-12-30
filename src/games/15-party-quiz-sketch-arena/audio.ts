import type { SfxCue } from './types';

const MUTE_KEY = 'lanforge-pq-muted';

class PartyAudioEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private lastTickMs = 0;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(value: boolean): void {
    this.muted = value;
    try {
      localStorage.setItem(MUTE_KEY, value ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
      this.play('pop');
    }
    return this.muted;
  }

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.14,
    delay = 0,
    freqEnd?: number
  ): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freqEnd !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + duration);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  private noiseBurst(duration: number, gainPeak: number, delay = 0, bandpassHz = 1200): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    try {
      const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = bandpassHz;
      filter.Q.value = 1.4;
      const gain = ctx.createGain();
      const t0 = ctx.currentTime + delay;
      gain.gain.setValueAtTime(gainPeak, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t0);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  play(cue: SfxCue, streak = 0): void {
    if (this.muted) return;
    const ctx = this.getCtx();
    if (!ctx) return;

    const pitchBoost = Math.min(streak * 35, 220);

    switch (cue) {
      case 'intro': {
        this.tone(261.6, 0.22, 'triangle', 0.14, 0);
        this.tone(329.6, 0.22, 'triangle', 0.14, 0.08);
        this.tone(392.0, 0.26, 'triangle', 0.15, 0.16);
        this.tone(523.2, 0.48, 'sawtooth', 0.08, 0.25);
        this.tone(523.2, 0.52, 'triangle', 0.15, 0.25);
        break;
      }
      case 'tick': {
        const now = performance.now();
        if (now - this.lastTickMs < 180) return;
        this.lastTickMs = now;
        this.tone(920, 0.055, 'square', 0.045, 0, 620);
        break;
      }
      case 'pop': {
        this.tone(520, 0.075, 'sine', 0.11, 0, 780);
        break;
      }
      case 'close': {
        this.tone(440, 0.1, 'triangle', 0.1, 0);
        this.tone(554, 0.12, 'triangle', 0.1, 0.08);
        break;
      }
      case 'correct': {
        this.tone(523 + pitchBoost, 0.12, 'triangle', 0.15, 0);
        this.tone(659 + pitchBoost, 0.12, 'triangle', 0.15, 0.07);
        this.tone(784 + pitchBoost, 0.18, 'triangle', 0.16, 0.14);
        this.tone(1046 + pitchBoost, 0.28, 'sine', 0.13, 0.21);
        break;
      }
      case 'wrong':
      case 'buzz': {
        this.tone(165, 0.24, 'sawtooth', 0.12, 0, 128);
        this.tone(155, 0.26, 'square', 0.07, 0.02, 118);
        break;
      }
      case 'green': {
        this.tone(880, 0.16, 'sine', 0.16, 0, 1175);
        this.tone(1320, 0.22, 'triangle', 0.1, 0.04);
        break;
      }
      case 'reveal': {
        this.tone(392, 0.15, 'triangle', 0.13, 0);
        this.tone(494, 0.15, 'triangle', 0.13, 0.08);
        this.tone(587, 0.3, 'triangle', 0.14, 0.16);
        break;
      }
      case 'scoreboard': {
        this.tone(330, 0.12, 'triangle', 0.12, 0);
        this.tone(440, 0.12, 'triangle', 0.12, 0.07);
        this.tone(554, 0.15, 'triangle', 0.13, 0.14);
        this.tone(659, 0.32, 'triangle', 0.14, 0.22);
        break;
      }
      case 'podium': {
        const notes = [261.6, 329.6, 392.0, 523.2, 659.2, 784.0];
        notes.forEach((n, i) => {
          this.tone(n, i === notes.length - 1 ? 0.65 : 0.16, 'triangle', 0.14, i * 0.085);
        });
        this.tone(1046.4, 0.72, 'sine', 0.11, 0.48);
        this.noiseBurst(0.28, 0.05, 0.5, 2200);
        break;
      }
      case 'reaction-clap': {
        this.noiseBurst(0.06, 0.08, 0, 1500);
        this.noiseBurst(0.06, 0.07, 0.09, 1700);
        this.noiseBurst(0.07, 0.06, 0.18, 1400);
        break;
      }
      case 'reaction-fire': {
        this.tone(240, 0.16, 'sawtooth', 0.06, 0, 620);
        this.noiseBurst(0.14, 0.05, 0.02, 900);
        break;
      }
      case 'reaction-laugh': {
        this.tone(580, 0.07, 'triangle', 0.07, 0, 440);
        this.tone(620, 0.07, 'triangle', 0.07, 0.09, 470);
        this.tone(660, 0.08, 'triangle', 0.07, 0.18, 500);
        break;
      }
      case 'reaction-wow': {
        this.tone(360, 0.22, 'sine', 0.1, 0, 740);
        break;
      }
      case 'reaction-art': {
        this.tone(660, 0.1, 'sine', 0.09, 0);
        this.tone(880, 0.14, 'sine', 0.08, 0.07);
        break;
      }
      case 'reaction-zap': {
        this.tone(1120, 0.11, 'square', 0.05, 0, 220);
        break;
      }
      case 'simon-0':
        this.tone(329.63, 0.22, 'triangle', 0.15, 0); // E4 Cyan
        break;
      case 'simon-1':
        this.tone(440.0, 0.22, 'triangle', 0.15, 0); // A4 Magenta
        break;
      case 'simon-2':
        this.tone(554.37, 0.22, 'triangle', 0.15, 0); // C#5 Gold
        break;
      case 'simon-3':
        this.tone(659.25, 0.22, 'triangle', 0.15, 0); // E5 Emerald
        break;
    }
  }
}

export const partyAudio = new PartyAudioEngine();
