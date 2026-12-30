import type { SfxKey } from './types';

// Procedural zero-asset WebAudio SFX synthesizer for LANForge Dungeon Boss Rush
class DungeonAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastPlayed = new Map<SfxKey, number>();

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(m: boolean): void {
    this.muted = m;
  }

  unlock(): void {
    if (this.muted) return;
    try {
      if (!this.ctx && typeof window !== 'undefined') {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Audio unavailable in restricted environment
    }
  }

  play(key: SfxKey, volume = 1): void {
    if (this.muted) return;
    const nowMs = performance.now();
    // Rate-limit noisy overlapping SFX during 10-player raids
    const minGap =
      key === 'bolt' || key === 'arrow' || key === 'orb'
        ? 90
        : key === 'crit' || key === 'lightning'
          ? 70
          : key === 'cleave'
            ? 85
            : 45;
    const prev = this.lastPlayed.get(key) ?? 0;
    if (nowMs - prev < minGap) return;
    this.lastPlayed.set(key, nowMs);

    if (!this.ctx) this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    try {
    const t = ctx.currentTime;
    const v = Math.max(0.02, Math.min(1, volume)) * 0.16;

    switch (key) {
      case 'cleave':
        this.noiseBurst(ctx, t, 0.11, 680, 260, v * 0.8);
        this.tone(ctx, t, 'sawtooth', 240, 110, 0.1, v * 0.35);
        break;
      case 'shield':
        this.tone(ctx, t, 'triangle', 520, 880, 0.09, v * 0.65);
        this.tone(ctx, t, 'square', 1120, 740, 0.06, v * 0.25);
        break;
      case 'bolt':
        this.tone(ctx, t, 'sine', 960, 420, 0.08, v * 0.4);
        break;
      case 'arrow':
        this.noiseBurst(ctx, t, 0.055, 2200, 1200, v * 0.45);
        this.tone(ctx, t, 'triangle', 680, 260, 0.05, v * 0.28);
        break;
      case 'orb':
        this.tone(ctx, t, 'sine', 640, 920, 0.09, v * 0.35);
        break;
      case 'dash':
        this.noiseBurst(ctx, t, 0.14, 1500, 380, v * 0.65);
        break;
      case 'crit':
        this.tone(ctx, t, 'triangle', 740, 1240, 0.08, v * 0.42);
        break;
      case 'lightning':
        this.noiseBurst(ctx, t, 0.12, 3200, 800, v * 0.65);
        this.tone(ctx, t, 'sawtooth', 1200, 360, 0.11, v * 0.3);
        break;
      case 'sanctuary':
        this.chord(ctx, t, [523.25, 659.25, 783.99], 0.38, v * 0.42, 'sine');
        break;
      case 'ult_knight':
        this.tone(ctx, t, 'sawtooth', 130, 52, 0.38, v * 0.9);
        this.noiseBurst(ctx, t, 0.28, 900, 140, v * 0.9);
        this.chord(ctx, t + 0.03, [220, 330, 440], 0.32, v * 0.45, 'triangle');
        break;
      case 'ult_mage':
        this.tone(ctx, t, 'sawtooth', 420, 68, 0.42, v * 0.85);
        this.noiseBurst(ctx, t, 0.4, 1200, 120, v * 0.95);
        break;
      case 'ult_ranger':
        for (let i = 0; i < 4; i++) {
          this.noiseBurst(ctx, t + i * 0.06, 0.08, 2500, 900, v * 0.55);
        }
        break;
      case 'ult_healer':
        this.chord(ctx, t, [523.25, 659.25, 783.99, 1046.5], 0.72, v * 0.65, 'sine');
        break;
      case 'boss_slam':
        this.tone(ctx, t, 'sine', 110, 34, 0.34, v * 1.1);
        this.noiseBurst(ctx, t, 0.26, 480, 90, v * 0.95);
        break;
      case 'boss_laser':
        this.tone(ctx, t, 'sawtooth', 260, 420, 0.24, v * 0.5);
        this.tone(ctx, t, 'square', 520, 840, 0.18, v * 0.18);
        break;
      case 'boss_dash':
        this.noiseBurst(ctx, t, 0.24, 900, 220, v * 0.8);
        this.tone(ctx, t, 'sawtooth', 190, 95, 0.22, v * 0.55);
        break;
      case 'boss_phase':
        this.chord(ctx, t, [146.83, 220, 293.66], 0.55, v * 0.75, 'sawtooth');
        this.noiseBurst(ctx, t, 0.3, 1800, 320, v * 0.65);
        break;
      case 'boss_kill':
        this.tone(ctx, t, 'sine', 160, 32, 0.75, v * 1.2);
        this.noiseBurst(ctx, t, 0.55, 1600, 120, v * 1.0);
        this.chord(ctx, t + 0.15, [293.66, 440, 587.33, 880], 0.9, v * 0.5, 'triangle');
        break;
      case 'hero_down':
        this.tone(ctx, t, 'sawtooth', 260, 110, 0.36, v * 0.65);
        break;
      case 'revive':
        this.chord(ctx, t, [440, 554.37, 659.25, 880], 0.45, v * 0.6, 'triangle');
        break;
      case 'relic_pick':
        this.tone(ctx, t, 'triangle', 587.33, 880, 0.11, v * 0.55);
        this.tone(ctx, t + 0.06, 'sine', 880, 1174.66, 0.18, v * 0.45);
        break;
      case 'victory':
        this.chord(ctx, t, [261.63, 329.63, 392.0, 523.25], 0.5, v * 0.6, 'triangle');
        this.chord(ctx, t + 0.25, [392.0, 493.88, 587.33, 783.99], 0.9, v * 0.7, 'sine');
        break;
      case 'defeat':
        this.chord(ctx, t, [196.0, 233.08, 293.66], 0.65, v * 0.6, 'sawtooth');
        this.chord(ctx, t + 0.35, [146.83, 174.61, 220.0], 0.95, v * 0.65, 'sine');
        break;
    }
    } catch {
      // Safe audio playback fallback
    }
  }

  private tone(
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
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private chord(
    ctx: AudioContext,
    start: number,
    freqs: number[],
    dur: number,
    vol: number,
    type: OscillatorType
  ): void {
    const per = vol / Math.max(1, Math.sqrt(freqs.length));
    for (const f of freqs) {
      this.tone(ctx, start, type, f, f * 0.995, dur, per);
    }
  }

  private noiseBurst(
    ctx: AudioContext,
    start: number,
    dur: number,
    f0: number,
    f1: number,
    vol: number
  ): void {
    const samples = Math.max(256, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(f0, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, f1), start + dur);
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.02);
  }
}

export const dungeonAudio = new DungeonAudio();
