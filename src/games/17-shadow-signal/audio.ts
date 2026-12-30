export class ShadowSignalAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastSirenAt = 0;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.14,
    delay = 0,
    endFreq?: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore audio errors safely
    }
  }

  playMeetingAlarm(): void {
    this.tone(587.33, 0.22, 'sawtooth', 0.12, 0, 520);
    this.tone(440, 0.28, 'sawtooth', 0.12, 0.24, 392);
    this.tone(587.33, 0.32, 'triangle', 0.14, 0.52, 440);
  }

  playKillSting(): void {
    this.tone(190, 0.26, 'sawtooth', 0.18, 0, 48);
    this.tone(740, 0.14, 'square', 0.09, 0.02, 160);
  }

  playTaskChime(): void {
    this.tone(523.25, 0.12, 'triangle', 0.12, 0);
    this.tone(659.25, 0.12, 'triangle', 0.12, 0.09);
    this.tone(783.99, 0.22, 'sine', 0.14, 0.18);
  }

  playTaskClick(): void {
    this.tone(680, 0.05, 'sine', 0.07, 0, 520);
  }

  playSabotageSiren(): void {
    const now = performance.now();
    if (now - this.lastSirenAt < 1400) return;
    this.lastSirenAt = now;
    this.tone(320, 0.32, 'sawtooth', 0.09, 0, 480);
    this.tone(480, 0.32, 'sawtooth', 0.09, 0.34, 280);
  }

  playVentWhoosh(): void {
    this.tone(240, 0.14, 'triangle', 0.09, 0, 95);
    this.tone(140, 0.11, 'sine', 0.07, 0.06, 260);
  }

  playVoteClick(): void {
    this.tone(440, 0.07, 'triangle', 0.09, 0, 620);
  }

  playEjectWhoosh(): void {
    this.tone(420, 0.7, 'sine', 0.11, 0, 90);
  }

  playVictory(crewWon: boolean): void {
    if (crewWon) {
      this.tone(440, 0.16, 'triangle', 0.13, 0);
      this.tone(554.37, 0.16, 'triangle', 0.13, 0.14);
      this.tone(659.25, 0.18, 'triangle', 0.13, 0.28);
      this.tone(880, 0.35, 'sine', 0.15, 0.44);
    } else {
      this.tone(293.66, 0.22, 'sawtooth', 0.11, 0);
      this.tone(261.63, 0.22, 'sawtooth', 0.11, 0.2);
      this.tone(220, 0.42, 'sawtooth', 0.12, 0.42, 165);
    }
  }
}
