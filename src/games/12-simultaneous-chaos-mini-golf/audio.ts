// Procedural WebAudio API SFX engine — zero audio asset footprint for instant Hot-Delta patches

export type SoundKind =
  | 'putt'
  | 'wall'
  | 'bumper'
  | 'clack'
  | 'portal'
  | 'jump'
  | 'splash'
  | 'lava'
  | 'windmill'
  | 'pickup'
  | 'glue'
  | 'shockwave'
  | 'cube'
  | 'magnet'
  | 'sink'
  | 'hole_in_one'
  | 'countdown'
  | 'victory';

export class GolfAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastPlayed = new Map<string, number>();

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private throttle(key: string, minMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < minMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  play(kind: SoundKind, intensity = 1): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    try {
    const t = this.ctx.currentTime;
    const v = Math.max(0.15, Math.min(1.2, intensity));

    switch (kind) {
      case 'putt': {
        if (!this.throttle('putt', 45)) return;
        this.tone(t, 190 + v * 120, 75, 0.085, 'triangle', 0.24 * v);
        this.noise(t, 0.035, 1600, 0.09 * v);
        break;
      }
      case 'wall': {
        if (!this.throttle('wall', 40)) return;
        this.tone(t, 320 + Math.random() * 60, 140, 0.05, 'sine', 0.12 * v);
        break;
      }
      case 'bumper': {
        if (!this.throttle('bumper', 45)) return;
        this.tone(t, 440, 760, 0.09, 'triangle', 0.2 * v);
        this.tone(t + 0.03, 660, 990, 0.08, 'sine', 0.1 * v);
        break;
      }
      case 'clack': {
        if (!this.throttle('clack', 35)) return;
        this.tone(t, 760 + Math.random() * 140, 260, 0.045, 'square', 0.08 * v);
        this.tone(t, 1280, 460, 0.035, 'sine', 0.12 * v);
        break;
      }
      case 'windmill': {
        if (!this.throttle('windmill', 70)) return;
        this.tone(t, 160, 62, 0.12, 'sawtooth', 0.14 * v);
        break;
      }
      case 'portal': {
        if (!this.throttle('portal', 80)) return;
        this.tone(t, 280, 1080, 0.16, 'sine', 0.16);
        this.tone(t + 0.05, 420, 1460, 0.18, 'triangle', 0.09);
        break;
      }
      case 'jump': {
        if (!this.throttle('jump', 80)) return;
        this.tone(t, 210, 560, 0.14, 'sine', 0.16);
        break;
      }
      case 'splash': {
        if (!this.throttle('splash', 90)) return;
        this.noise(t, 0.22, 950, 0.18);
        this.tone(t, 360, 110, 0.14, 'sine', 0.1);
        break;
      }
      case 'lava': {
        if (!this.throttle('lava', 90)) return;
        this.noise(t, 0.26, 480, 0.2);
        this.tone(t, 120, 48, 0.24, 'sawtooth', 0.12);
        break;
      }
      case 'pickup': {
        if (!this.throttle('pickup', 60)) return;
        [523.25, 659.25, 783.99].forEach((f, idx) => {
          this.tone(t + idx * 0.045, f, f * 1.04, 0.09, 'triangle', 0.13);
        });
        break;
      }
      case 'glue': {
        this.tone(t, 160, 70, 0.16, 'sawtooth', 0.11);
        this.noise(t, 0.12, 600, 0.08);
        break;
      }
      case 'shockwave': {
        this.tone(t, 220, 42, 0.28, 'sawtooth', 0.22);
        this.noise(t, 0.18, 1200, 0.16);
        break;
      }
      case 'cube': {
        [330, 293.66, 220].forEach((f, idx) => {
          this.tone(t + idx * 0.055, f, f * 0.94, 0.08, 'square', 0.08);
        });
        break;
      }
      case 'magnet': {
        this.tone(t, 320, 640, 0.24, 'sine', 0.14);
        this.tone(t + 0.06, 480, 960, 0.22, 'sine', 0.09);
        break;
      }
      case 'sink': {
        // Classic cup rattle + cheerful chime
        this.tone(t, 220, 120, 0.055, 'triangle', 0.14);
        this.tone(t + 0.05, 190, 95, 0.05, 'triangle', 0.12);
        this.tone(t + 0.11, 523.25, 523.25, 0.14, 'triangle', 0.15);
        this.tone(t + 0.2, 659.25, 659.25, 0.2, 'triangle', 0.16);
        break;
      }
      case 'hole_in_one': {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((f, idx) => {
          this.tone(t + idx * 0.075, f, f, idx === notes.length - 1 ? 0.42 : 0.16, 'triangle', 0.18);
        });
        break;
      }
      case 'countdown': {
        if (!this.throttle('countdown', 400)) return;
        this.tone(t, 740, 740, 0.08, 'sine', 0.12);
        break;
      }
      case 'victory': {
        const chord = [392, 523.25, 659.25, 783.99, 1046.5];
        chord.forEach((f, idx) => {
          this.tone(t + idx * 0.08, f, f, 0.55, 'triangle', 0.15);
        });
        break;
      }
    }
    } catch {
      // Safe audio playback fallback
    }
  }

  private tone(
    start: number,
    f0: number,
    f1: number,
    dur: number,
    type: OscillatorType,
    gainPeak: number
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), start);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gainPeak, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private noise(start: number, dur: number, freq: number, gainPeak: number): void {
    if (!this.ctx) return;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq, start);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainPeak, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.02);
  }
}
