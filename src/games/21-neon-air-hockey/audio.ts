// Safe, zero-dependency Web Audio synthesizer for Neon Air Hockey

export class AirHockeyAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastClackAt = 0;
  private lastWallAt = 0;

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
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Ignore audio errors on restricted environments
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  public playPaddleHit(intensity = 0.6, isSmash = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (!isSmash && now - this.lastClackAt < 0.032) return;
    this.lastClackAt = now;

    try {
      const clamped = Math.max(0.2, Math.min(1.4, intensity));

      // Crisp polycarbonate puck clack
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = isSmash ? 320 : 520 + clamped * 220;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(isSmash ? 95 : 170, now + (isSmash ? 0.14 : 0.065));

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(Math.min(0.32, 0.14 * clamped + (isSmash ? 0.12 : 0)), now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isSmash ? 0.16 : 0.075));

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + (isSmash ? 0.17 : 0.08));

      // High snap transient
      const snap = ctx.createOscillator();
      const snapGain = ctx.createGain();
      snap.type = 'sine';
      snap.frequency.setValueAtTime(1450 + clamped * 500, now);
      snap.frequency.exponentialRampToValueAtTime(420, now + 0.03);
      snapGain.gain.setValueAtTime(0.09 * clamped, now);
      snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      snap.connect(snapGain);
      snapGain.connect(ctx.destination);
      snap.start(now);
      snap.stop(now + 0.04);

      if (isSmash) {
        // Sub-bass power-smash boom
        const sub = ctx.createOscillator();
        const subGain = ctx.createGain();
        sub.type = 'sawtooth';
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(420, now);
        filter.frequency.exponentialRampToValueAtTime(80, now + 0.22);

        sub.frequency.setValueAtTime(135, now);
        sub.frequency.exponentialRampToValueAtTime(44, now + 0.22);
        subGain.gain.setValueAtTime(0.24, now);
        subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

        sub.connect(filter);
        filter.connect(subGain);
        subGain.connect(ctx.destination);
        sub.start(now);
        sub.stop(now + 0.25);
      }
    } catch {
      // Safe fallback
    }
  }

  public playWallPing(intensity = 0.5, isSealed = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastWallAt < 0.028) return;
    this.lastWallAt = now;

    try {
      const clamped = Math.max(0.15, Math.min(1.2, intensity));
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isSealed ? 'square' : 'sine';
      const freq = isSealed ? 760 + clamped * 280 : 620 + clamped * 260;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.62, now + 0.055);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime((isSealed ? 0.08 : 0.11) * clamped, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } catch {
      // Safe fallback
    }
  }

  public playGoalHorn(isElimination = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    try {
      const freqs = isElimination ? [196, 146.8, 98] : [220, 277.18, 329.63];
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(isElimination ? 900 : 1400, now);
        filter.frequency.exponentialRampToValueAtTime(260, now + 0.55);

        osc.type = i === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freqs[i], now);
        if (isElimination) {
          osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, now + 0.55);
        }

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.6);
      }
    } catch {
      // Safe fallback
    }
  }

  public playCountdownBeep(isGo: boolean): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
      if (isGo) {
        osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.14);
      }
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(isGo ? 0.16 : 0.11, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.24 : 0.12));

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + (isGo ? 0.26 : 0.14));
    } catch {
      // Safe fallback
    }
  }

  public playPuckSpawn(isGolden: boolean): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    try {
      const notes = isGolden ? [587.33, 880, 1174.66] : [493.88, 739.99, 987.77];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.1, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.18);
      });
    } catch {
      // Safe fallback
    }
  }

  public playVictoryFanfare(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    try {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + idx * 0.09;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.13, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.45);
      });
    } catch {
      // Safe fallback
    }
  }

  public dispose(): void {
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        // ignore
      }
      this.ctx = null;
    }
  }
}
