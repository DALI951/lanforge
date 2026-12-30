// Procedural WebAudio synthesizer for Artillery War — zero heavy asset files

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const len = Math.floor(this.ctx.sampleRate * 1.6);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buf;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public unlock(): void {
    this.ensureContext();
  }

  public play(name: string, gainScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;
    try {
      this.playInternal(ctx, name, gainScale);
    } catch {
      // Ignore WebAudio scheduling errors on restricted devices
    }
  }

  private playInternal(ctx: AudioContext, name: string, gainScale: number): void {
    const now = ctx.currentTime;
    const g = Math.max(0.05, Math.min(1.5, gainScale));

    switch (name) {
      case 'fire': {
        // Punchy cannon thump + transient crack
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(165, now);
        osc.frequency.exponentialRampToValueAtTime(36, now + 0.22);
        og.gain.setValueAtTime(0.32 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.25);
        this.noiseBurst(ctx, now, 0.14, 900, 180, 0.2 * g);
        break;
      }
      case 'explode': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115, now);
        osc.frequency.exponentialRampToValueAtTime(24, now + 0.42);
        og.gain.setValueAtTime(0.36 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.46);
        this.noiseBurst(ctx, now, 0.52, 620, 95, 0.34 * g);
        break;
      }
      case 'nuke': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(92, now);
        osc.frequency.exponentialRampToValueAtTime(18, now + 1.35);
        og.gain.setValueAtTime(0.42 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(240, now);
        osc.connect(lp).connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.42);
        this.noiseBurst(ctx, now, 1.45, 500, 55, 0.44 * g);
        break;
      }
      case 'laser': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1480, now);
        osc.frequency.exponentialRampToValueAtTime(160, now + 0.36);
        og.gain.setValueAtTime(0.2 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(900, now);
        osc.connect(bp).connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.39);
        this.noiseBurst(ctx, now, 0.16, 2200, 600, 0.12 * g);
        break;
      }
      case 'split': {
        for (let i = 0; i < 3; i++) {
          const osc = ctx.createOscillator();
          const og = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(520 - i * 80, now + i * 0.03);
          osc.frequency.exponentialRampToValueAtTime(180, now + i * 0.03 + 0.1);
          og.gain.setValueAtTime(0.14 * g, now + i * 0.03);
          og.gain.exponentialRampToValueAtTime(0.001, now + i * 0.03 + 0.11);
          osc.connect(og).connect(ctx.destination);
          osc.start(now + i * 0.03);
          osc.stop(now + i * 0.03 + 0.12);
        }
        break;
      }
      case 'bounce': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.04);
        og.gain.setValueAtTime(0.1 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.08);
        break;
      }
      case 'teleport': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(310, now);
        osc.frequency.exponentialRampToValueAtTime(1240, now + 0.2);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.36);
        og.gain.setValueAtTime(0.18 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.4);
        break;
      }
      case 'jet': {
        this.noiseBurst(ctx, now, 0.9, 1400, 320, 0.2 * g);
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.linearRampToValueAtTime(95, now + 0.85);
        og.gain.setValueAtTime(0.08 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.9);
        break;
      }
      case 'jetpack': {
        this.noiseBurst(ctx, now, 0.35, 950, 260, 0.16 * g);
        break;
      }
      case 'quake': {
        this.noiseBurst(ctx, now, 1.0, 180, 48, 0.38 * g);
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(55, now);
        osc.frequency.linearRampToValueAtTime(30, now + 0.95);
        og.gain.setValueAtTime(0.35 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.02);
        break;
      }
      case 'splash': {
        this.noiseBurst(ctx, now, 0.45, 1800, 240, 0.22 * g);
        break;
      }
      case 'crate': {
        const notes = [523, 659, 784, 1046];
        notes.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const og = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + i * 0.055);
          og.gain.setValueAtTime(0.14 * g, now + i * 0.055);
          og.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.16);
          osc.connect(og).connect(ctx.destination);
          osc.start(now + i * 0.055);
          osc.stop(now + i * 0.055 + 0.17);
        });
        break;
      }
      case 'girder': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.16);
        og.gain.setValueAtTime(0.12 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.19);
        break;
      }
      case 'turn': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554.37, now + 0.08);
        og.gain.setValueAtTime(0.09 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.25);
        break;
      }
      case 'lock': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
        og.gain.setValueAtTime(0.1 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.12);
        break;
      }
      case 'victory': {
        const notes = [392, 523.25, 659.25, 783.99];
        notes.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const og = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + i * 0.11);
          og.gain.setValueAtTime(0.16 * g, now + i * 0.11);
          og.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.45);
          osc.connect(og).connect(ctx.destination);
          osc.start(now + i * 0.11);
          osc.stop(now + i * 0.11 + 0.46);
        });
        break;
      }
      case 'ui': {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(720, now);
        og.gain.setValueAtTime(0.05 * g, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
        osc.connect(og).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.045);
        break;
      }
    }
  }

  private noiseBurst(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    startFreq: number,
    endFreq: number,
    peakGain: number
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(startFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
