/**
 * Procedural WebAudio arcade SFX engine for Blast Grid.
 * Zero external audio assets -> tiny Hot-Delta patch size!
 */
export class BlastAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastExplosionMs = 0;

  setMuted(m: boolean): void {
    this.muted = m;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (this.muted || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.buildNoiseBuffer();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.noiseBuffer = null;
    }
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 0.9;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private ready(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  bombDrop(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.11);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  explosion(power = 1): void {
    const ctx = this.ready();
    if (!ctx) return;
    const nowMs = performance.now();
    // Avoid clipping when 6 bombs chain on the exact same tick
    const damp = nowMs - this.lastExplosionMs < 40 ? 0.52 : 1.0;
    this.lastExplosionMs = nowMs;

    const t = ctx.currentTime;
    const boost = Math.min(1.5, 0.9 + power * 0.12);

    // Sub-bass boom
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125 + Math.min(40, power * 8), t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.34);
    og.gain.setValueAtTime(0.32 * damp, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    osc.connect(og).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.4);

    // Filtered crackle roar
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1850 * boost, t);
      filter.frequency.exponentialRampToValueAtTime(190, t + 0.42);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.28 * damp, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      src.connect(filter).connect(ng).connect(ctx.destination);
      src.start(t);
      src.stop(t + 0.46);
    }
  }

  kick(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(88, t + 0.09);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  throwBomb(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.14);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  ghostLob(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, t);
    osc.frequency.exponentialRampToValueAtTime(190, t + 0.22);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  remoteBeep(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1040, t);
    osc.frequency.setValueAtTime(1480, t + 0.04);
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  pickup(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const s = t + i * 0.042;
      osc.frequency.setValueAtTime(freq, s);
      g.gain.setValueAtTime(0.14, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.12);
      osc.connect(g).connect(ctx.destination);
      osc.start(s);
      osc.stop(s + 0.13);
    });
  }

  curse(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.linearRampToValueAtTime(145, t + 0.12);
    osc.frequency.linearRampToValueAtTime(240, t + 0.22);
    osc.frequency.linearRampToValueAtTime(98, t + 0.34);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.37);
  }

  shieldBreak(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    [1320, 990, 660].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const s = t + i * 0.03;
      osc.frequency.setValueAtTime(f, s);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, s + 0.15);
      g.gain.setValueAtTime(0.14, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.17);
      osc.connect(g).connect(ctx.destination);
      osc.start(s);
      osc.stop(s + 0.18);
    });
  }

  death(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.38);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.42);
  }

  ironSlam(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    // Deep metallic thud
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.24);
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.29);

    // Metallic ring
    const ring = ctx.createOscillator();
    const rg = ctx.createGain();
    ring.type = 'triangle';
    ring.frequency.setValueAtTime(465, t);
    ring.frequency.exponentialRampToValueAtTime(280, t + 0.18);
    rg.gain.setValueAtTime(0.08, t);
    rg.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    ring.connect(rg).connect(ctx.destination);
    ring.start(t);
    ring.stop(t + 0.21);
  }

  countdownPip(finalGo = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = finalGo ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(finalGo ? 880 : 440, t);
    if (finalGo) osc.frequency.exponentialRampToValueAtTime(1174, t + 0.18);
    g.gain.setValueAtTime(finalGo ? 0.16 : 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (finalGo ? 0.3 : 0.12));
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + (finalGo ? 0.32 : 0.14));
  }

  roundWin(matchEnd = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const seq = matchEnd ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [440, 554.37, 659.25, 880];
    seq.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const s = t + i * 0.085;
      osc.frequency.setValueAtTime(f, s);
      g.gain.setValueAtTime(0.15, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + (i === seq.length - 1 ? 0.45 : 0.18));
      osc.connect(g).connect(ctx.destination);
      osc.start(s);
      osc.stop(s + 0.48);
    });
  }
}
