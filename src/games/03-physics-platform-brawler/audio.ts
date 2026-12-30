import type { SfxId } from './types';

class BrawlerAudio {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private lastPlayed = new Map<string, number>();

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (!this.noiseBuf && this.ctx) {
        const len = Math.floor(this.ctx.sampleRate * 0.5);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuf = buf;
      }
    } catch {
      // Audio unavailable
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, freqStart), t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private noise(duration: number, filterFreq: number, volume: number, q = 1.2, delay = 0): void {
    const ctx = this.getCtx();
    if (!ctx || !this.noiseBuf) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.setValueAtTime(q, t0);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  play(id: SfxId, gainScale = 1): void {
    if (this.muted) return;
    const now = performance.now();
    const minGap = id === 'minigun' || id === 'jetpack' ? 55 : id === 'bounce' ? 40 : 28;
    const prev = this.lastPlayed.get(id) ?? 0;
    if (now - prev < minGap) return;
    this.lastPlayed.set(id, now);

    const g = Math.max(0.1, Math.min(1.5, gainScale));
    switch (id) {
      case 'jump':
        this.tone(240, 480, 0.11, 'triangle', 0.12 * g);
        break;
      case 'doubleJump':
        this.tone(360, 720, 0.12, 'sine', 0.13 * g);
        this.tone(540, 880, 0.09, 'triangle', 0.08 * g, 0.03);
        break;
      case 'wallKick':
        this.tone(310, 620, 0.09, 'square', 0.09 * g);
        this.noise(0.06, 1200, 0.08 * g);
        break;
      case 'roll':
        this.noise(0.14, 900, 0.1 * g, 2.2);
        this.tone(220, 140, 0.12, 'sine', 0.08 * g);
        break;
      case 'punch':
        this.tone(180, 62, 0.12, 'triangle', 0.22 * g);
        this.noise(0.08, 1600, 0.14 * g);
        break;
      case 'hammer':
        this.tone(145, 36, 0.28, 'sawtooth', 0.24 * g);
        this.tone(95, 30, 0.34, 'sine', 0.28 * g);
        this.noise(0.22, 620, 0.24 * g, 0.9);
        break;
      case 'shotgun':
        this.noise(0.18, 1400, 0.26 * g, 0.7);
        this.tone(190, 48, 0.16, 'sawtooth', 0.16 * g);
        break;
      case 'minigun':
        this.noise(0.055, 2200, 0.12 * g, 1.1);
        this.tone(320, 120, 0.045, 'square', 0.06 * g);
        break;
      case 'rocket':
        this.noise(0.28, 850, 0.2 * g, 0.8);
        this.tone(160, 420, 0.22, 'sawtooth', 0.1 * g);
        break;
      case 'explosion':
        this.noise(0.42, 420, 0.32 * g, 0.5);
        this.tone(120, 28, 0.4, 'sawtooth', 0.24 * g);
        this.tone(72, 24, 0.48, 'sine', 0.26 * g);
        break;
      case 'katana':
        this.tone(980, 220, 0.14, 'sawtooth', 0.14 * g);
        this.noise(0.1, 3200, 0.14 * g, 2.5);
        break;
      case 'freeze':
        this.tone(1400, 2400, 0.18, 'sine', 0.13 * g);
        this.tone(980, 1850, 0.16, 'triangle', 0.1 * g, 0.02);
        break;
      case 'shatter':
        this.noise(0.22, 3400, 0.22 * g, 0.9);
        this.tone(1800, 620, 0.14, 'triangle', 0.1 * g);
        break;
      case 'blackhole':
        this.tone(180, 64, 0.42, 'sine', 0.2 * g);
        this.tone(340, 110, 0.38, 'triangle', 0.12 * g, 0.04);
        break;
      case 'blackholePop':
        this.tone(420, 42, 0.46, 'sawtooth', 0.24 * g);
        this.noise(0.38, 600, 0.3 * g, 0.6);
        break;
      case 'grapple':
        this.tone(620, 1340, 0.11, 'square', 0.09 * g);
        break;
      case 'boxing':
        this.tone(160, 440, 0.09, 'sine', 0.18 * g);
        this.tone(440, 180, 0.15, 'triangle', 0.16 * g, 0.06);
        break;
      case 'swap':
        this.tone(340, 1180, 0.12, 'sine', 0.14 * g);
        this.tone(1180, 420, 0.14, 'sine', 0.14 * g, 0.1);
        break;
      case 'railgun':
        this.tone(1600, 120, 0.26, 'sawtooth', 0.18 * g);
        this.noise(0.2, 2600, 0.18 * g, 1.5);
        break;
      case 'airhorn':
        this.tone(290, 282, 0.28, 'sawtooth', 0.15 * g);
        this.tone(436, 424, 0.28, 'sawtooth', 0.12 * g);
        this.tone(580, 560, 0.26, 'square', 0.08 * g);
        break;
      case 'boomerang':
        this.tone(480, 740, 0.12, 'triangle', 0.11 * g);
        break;
      case 'meteor':
        this.tone(260, 70, 0.44, 'sawtooth', 0.18 * g);
        this.noise(0.36, 520, 0.2 * g);
        break;
      case 'mineArm':
        this.tone(860, 1140, 0.07, 'square', 0.08 * g);
        break;
      case 'mineBeep':
        this.tone(1320, 1320, 0.05, 'sine', 0.09 * g);
        break;
      case 'pickup':
        this.tone(520, 780, 0.08, 'triangle', 0.12 * g);
        this.tone(780, 1080, 0.09, 'triangle', 0.12 * g, 0.05);
        break;
      case 'throw':
        this.tone(420, 180, 0.09, 'sine', 0.1 * g);
        break;
      case 'bounce':
        this.tone(280, 620, 0.08, 'sine', 0.09 * g);
        break;
      case 'ko':
        this.tone(240, 55, 0.28, 'sawtooth', 0.2 * g);
        this.noise(0.24, 900, 0.2 * g);
        break;
      case 'ringout':
        this.tone(560, 90, 0.42, 'sawtooth', 0.18 * g);
        this.noise(0.34, 1100, 0.22 * g, 0.7);
        break;
      case 'roundStart':
        this.tone(440, 440, 0.1, 'triangle', 0.13 * g, 0);
        this.tone(554, 554, 0.1, 'triangle', 0.13 * g, 0.1);
        this.tone(659, 659, 0.22, 'triangle', 0.16 * g, 0.2);
        break;
      case 'roundWin':
        this.tone(523, 523, 0.12, 'triangle', 0.14 * g, 0);
        this.tone(659, 659, 0.12, 'triangle', 0.14 * g, 0.1);
        this.tone(784, 784, 0.14, 'triangle', 0.15 * g, 0.2);
        this.tone(1046, 1046, 0.3, 'triangle', 0.16 * g, 0.32);
        break;
      case 'matchWin':
        [523, 659, 784, 1046, 1318].forEach((f, i) => {
          this.tone(f, f, i === 4 ? 0.48 : 0.14, 'triangle', 0.16 * g, i * 0.1);
        });
        break;
      case 'roulette':
        this.tone(660, 990, 0.12, 'square', 0.08 * g, 0);
        this.tone(880, 1320, 0.14, 'triangle', 0.1 * g, 0.08);
        break;
      case 'crownTick':
        this.tone(880, 1120, 0.08, 'sine', 0.08 * g);
        break;
      case 'laserWarn':
        this.tone(740, 920, 0.12, 'sine', 0.08 * g);
        break;
      case 'laserZap':
        this.tone(1200, 180, 0.18, 'sawtooth', 0.12 * g);
        break;
      case 'jetpack':
        this.noise(0.08, 420, 0.09 * g, 0.6);
        break;
    }
  }
}

export const brawlerAudio = new BrawlerAudio();
