/**
 * Procedural WebAudio SFX Engine for Prop Hunt / Office Hide & Seek.
 * Zero heavy assets — crisp synthesized comedy & stealth audio cues.
 */
export class PropHuntAudio {
  private ctx: AudioContext | null = null;
  public muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Safe fallback if audio context is unavailable
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  /** Comedic rising-falling whistle taunt (pitch scaled by prop size!) */
  public playWhistle(pitchMult = 1, isAuto = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = 760 * pitchMult;
    const fPeak = 1340 * pitchMult;
    const fDrop = 980 * pitchMult;

    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(fPeak, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(fDrop, now + 0.24);
    osc.frequency.exponentialRampToValueAtTime(fPeak * 1.12, now + 0.42);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.85, now + 0.56);

    const vol = isAuto ? 0.08 : 0.14;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.04);
    gain.gain.setValueAtTime(vol * 0.9, now + 0.42);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  /** Rubbery pop morph sound when copying a prop */
  public playMorph(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(390, now + 0.18);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playLock(locked: boolean): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(locked ? 460 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(locked ? 720 : 210, now + 0.06);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  /** Crisp scanner Tag Blaster */
  public playBlasterHit(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Zap + high ding
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'sawtooth';
    o1.frequency.setValueAtTime(520, now);
    o1.frequency.exponentialRampToValueAtTime(140, now + 0.14);
    g1.gain.setValueAtTime(0.1, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    o1.connect(g1); g1.connect(ctx.destination);
    o1.start(now); o1.stop(now + 0.16);

    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(980, now + 0.02);
    o2.frequency.exponentialRampToValueAtTime(1420, now + 0.13);
    g2.gain.setValueAtTime(0.12, now + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    o2.connect(g2); g2.connect(ctx.destination);
    o2.start(now + 0.02); o2.stop(now + 0.23);
  }

  /** Innocent prop hit buzzer */
  public playBlasterMiss(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(175, now);
    o.frequency.exponentialRampToValueAtTime(105, now + 0.18);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.21);
  }

  public playWallShot(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(320, now);
    o.frequency.exponentialRampToValueAtTime(90, now + 0.09);
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.11);
  }

  public playRadar(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(640, now);
    o.frequency.exponentialRampToValueAtTime(1280, now + 0.26);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.5);
  }

  public playDoor(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(210, now);
    o.frequency.exponentialRampToValueAtTime(135, now + 0.12);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.15);
  }

  public playCaught(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      const t0 = now + i * 0.06;
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + 0.25);
    });
  }

  public playHuntStart(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [330, 440, 660].forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      const t0 = now + i * 0.11;
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.075, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + 0.35);
    });
  }

  public playTick(urgent = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(urgent ? 880 : 580, now);
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.07);
  }

  public playRoundEnd(won: boolean): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const seq = won ? [392, 523.25, 659.25, 783.99] : [440, 392, 349.23, 293.66];
    seq.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      const t0 = now + i * 0.11;
      o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + 0.38);
    });
  }
}
