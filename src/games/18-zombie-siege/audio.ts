import type { SfxKey } from './types';

class ZombieAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastPlayed = new Map<SfxKey, number>();

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(v: boolean): void {
    this.muted = v;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore audio errors
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  play(key: SfxKey): void {
    const ctx = this.getCtx();
    if (!ctx) return;

    const nowMs = performance.now();
    const minGap =
      key === 'rifle' || key === 'plasma' || key === 'minigun' || key === 'turret' || key === 'hit'
        ? 42
        : key === 'kill'
          ? 52
          : 28;
    const prev = this.lastPlayed.get(key) ?? 0;
    if (nowMs - prev < minGap) return;
    this.lastPlayed.set(key, nowMs);

    const t = ctx.currentTime;
    try {
      switch (key) {
        case 'pistol':
          this.tone(ctx, t, 'triangle', 420, 110, 0.08, 0.14);
          this.noise(ctx, t, 0.055, 0.12, 1600);
          break;
        case 'shotgun':
          this.tone(ctx, t, 'sawtooth', 160, 42, 0.17, 0.22);
          this.noise(ctx, t, 0.16, 0.24, 900);
          break;
        case 'rifle':
          this.tone(ctx, t, 'square', 300, 95, 0.06, 0.11);
          this.noise(ctx, t, 0.045, 0.11, 2200);
          break;
        case 'minigun':
          this.tone(ctx, t, 'sawtooth', 220, 78, 0.048, 0.12);
          this.noise(ctx, t, 0.04, 0.13, 1800);
          break;
        case 'railgun':
          this.tone(ctx, t, 'sawtooth', 1250, 180, 0.24, 0.18);
          this.tone(ctx, t, 'sine', 640, 90, 0.22, 0.15);
          break;
        case 'plasma':
          this.tone(ctx, t, 'sawtooth', 520, 260, 0.08, 0.09);
          this.noise(ctx, t, 0.07, 0.07, 3200);
          break;
        case 'turret':
          this.tone(ctx, t, 'square', 680, 240, 0.045, 0.065);
          break;
        case 'reload':
          this.tone(ctx, t, 'triangle', 320, 480, 0.06, 0.09);
          this.tone(ctx, t + 0.08, 'triangle', 520, 740, 0.07, 0.09);
          break;
        case 'hit':
          this.tone(ctx, t, 'sine', 210, 105, 0.04, 0.07);
          break;
        case 'kill':
          this.tone(ctx, t, 'triangle', 260, 120, 0.09, 0.11);
          this.tone(ctx, t + 0.04, 'sine', 540, 720, 0.06, 0.06);
          break;
        case 'explode':
          this.tone(ctx, t, 'sawtooth', 120, 28, 0.36, 0.26);
          this.noise(ctx, t, 0.34, 0.26, 650);
          break;
        case 'grenade':
          this.tone(ctx, t, 'sine', 340, 560, 0.09, 0.09);
          break;
        case 'nuke':
          this.tone(ctx, t, 'sawtooth', 140, 22, 0.72, 0.3);
          this.noise(ctx, t, 0.65, 0.28, 520);
          break;
        case 'pickup':
          this.tone(ctx, t, 'sine', 520, 780, 0.07, 0.12);
          this.tone(ctx, t + 0.065, 'sine', 780, 1180, 0.12, 0.14);
          break;
        case 'spit':
          this.tone(ctx, t, 'sine', 420, 680, 0.09, 0.08);
          break;
        case 'slam':
          this.tone(ctx, t, 'sawtooth', 95, 24, 0.42, 0.28);
          this.noise(ctx, t, 0.32, 0.22, 480);
          break;
        case 'repair':
          this.tone(ctx, t, 'square', 220, 310, 0.055, 0.1);
          break;
        case 'buy':
          this.tone(ctx, t, 'sine', 587, 880, 0.08, 0.12);
          this.tone(ctx, t + 0.07, 'sine', 880, 1174, 0.11, 0.12);
          break;
        case 'wave':
          this.tone(ctx, t, 'sawtooth', 146, 110, 0.45, 0.16);
          this.tone(ctx, t + 0.12, 'triangle', 220, 165, 0.45, 0.14);
          break;
        case 'down':
          this.tone(ctx, t, 'sawtooth', 330, 110, 0.32, 0.18);
          break;
        case 'revive':
          this.tone(ctx, t, 'sine', 440, 660, 0.12, 0.13);
          this.tone(ctx, t + 0.11, 'sine', 660, 990, 0.16, 0.13);
          break;
        case 'hurt':
          this.tone(ctx, t, 'sawtooth', 190, 85, 0.1, 0.13);
          break;
        case 'victory':
          this.tone(ctx, t, 'triangle', 523, 523, 0.14, 0.15);
          this.tone(ctx, t + 0.14, 'triangle', 659, 659, 0.14, 0.15);
          this.tone(ctx, t + 0.28, 'triangle', 784, 1046, 0.32, 0.17);
          break;
        case 'defeat':
          this.tone(ctx, t, 'sawtooth', 240, 160, 0.22, 0.16);
          this.tone(ctx, t + 0.2, 'sawtooth', 160, 82, 0.42, 0.18);
          break;
      }
    } catch {
      // Ignore synth errors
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
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.01);
  }

  private noise(
    ctx: AudioContext,
    start: number,
    dur: number,
    vol: number,
    cutoffHz: number
  ): void {
    const frames = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, start);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.01);
  }
}

export const zombieAudio = new ZombieAudio();
