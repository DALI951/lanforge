import type { GameEventKind } from './types';

const MUTE_KEY = 'lanforge_drift_muted_v1';

export class DriftAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private screechSrc: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private unlocked = false;
  private lastWallSfx = 0;

  constructor() {
    let saved = false;
    try {
      saved = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      saved = false;
    }
    this.muted = saved;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    try {
      localStorage.setItem(MUTE_KEY, mute ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // White noise buffer for tire screech, nitro roar, wall sparks
      const len = ctx.sampleRate * 1.5;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Continuous engine hum (dual oscillators)
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 320;
      engFilter.Q.value = 2.8;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0001;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 72;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 144;

      osc1.connect(engFilter);
      osc2.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // Continuous tire screech loop
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = buf;
      screechSrc.loop = true;

      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1520;
      screechFilter.Q.value = 5.5;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0.0001;

      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechSrc.start();

      this.screechSrc = screechSrc;
      this.screechFilter = screechFilter;
      this.screechGain = screechGain;
      this.unlocked = true;
    } catch {
      // Ignore environments without audio
    }
  }

  updateContinuous(params: {
    active: boolean;
    speedRatio: number; // 0..1.5
    driftIntensity: number; // 0..1
    boosting: boolean;
    airborne: boolean;
  }): void {
    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain || !this.screechGain || !this.screechFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!params.active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
      this.screechGain.gain.setTargetAtTime(0.0001, now, 0.06);
      return;
    }

    const r = Math.max(0, Math.min(1.6, params.speedRatio));
    const baseFreq = 58 + r * 112 + (params.boosting ? 28 : 0) + (params.airborne ? 18 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(280 + r * 720 + (params.boosting ? 600 : 0), now, 0.05);
    this.engineGain.gain.setTargetAtTime(0.045 + Math.min(0.08, r * 0.055), now, 0.06);

    const screechTarget = params.airborne ? 0.0001 : Math.min(0.11, params.driftIntensity * 0.11);
    this.screechFilter.frequency.setTargetAtTime(1320 + r * 420, now, 0.05);
    this.screechGain.gain.setTargetAtTime(Math.max(0.0001, screechTarget), now, 0.04);
  }

  playEvent(kind: GameEventKind, intensity = 1): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;

    switch (kind) {
      case 'countdown':
        this.tone(440, 440, 0.14, 'triangle', 0.22, now);
        break;
      case 'go':
        this.tone(587.3, 880, 0.28, 'sawtooth', 0.2, now);
        this.tone(880, 1174.6, 0.32, 'triangle', 0.16, now + 0.03);
        break;
      case 'drift-release': {
        const tier = Math.max(1, Math.min(3, Math.round(intensity)));
        const freqs = [0, 320, 460, 620];
        this.tone(freqs[tier], freqs[tier] * 1.85, 0.26 + tier * 0.06, 'sawtooth', 0.16, now);
        this.noiseBurst(0.24 + tier * 0.07, 900 + tier * 400, 1.4, 0.14, now);
        break;
      }
      case 'nitro':
        this.noiseBurst(0.32, 650, 0.9, 0.22, now);
        this.tone(180, 520, 0.28, 'sawtooth', 0.13, now);
        break;
      case 'pad-boost':
        this.tone(420, 1180, 0.22, 'sine', 0.18, now);
        this.tone(620, 1460, 0.22, 'triangle', 0.12, now + 0.03);
        break;
      case 'jump':
        this.tone(180, 620, 0.24, 'sine', 0.18, now);
        this.noiseBurst(0.16, 1200, 2.0, 0.08, now);
        break;
      case 'land':
        this.tone(120, 48, 0.14, 'sine', 0.24, now);
        this.noiseBurst(0.08, 420, 1.0, 0.08, now);
        break;
      case 'bump':
        this.tone(145, 58, 0.12, 'square', Math.min(0.2, 0.08 + intensity * 0.12), now);
        this.noiseBurst(0.07, 700, 1.2, Math.min(0.16, 0.06 + intensity * 0.09), now);
        break;
      case 'wall':
        if (performance.now() - this.lastWallSfx < 110) return;
        this.lastWallSfx = performance.now();
        this.noiseBurst(0.07, 2100, 2.6, Math.min(0.12, 0.04 + intensity * 0.07), now);
        break;
      case 'pickup':
        this.tone(523.25, 783.99, 0.11, 'sine', 0.16, now);
        this.tone(783.99, 1046.5, 0.15, 'triangle', 0.14, now + 0.07);
        break;
      case 'oil-drop':
        this.tone(280, 120, 0.18, 'sine', 0.16, now);
        break;
      case 'oil-spin':
        this.tone(520, 140, 0.34, 'sawtooth', 0.18, now);
        this.tone(240, 420, 0.22, 'sine', 0.1, now + 0.14);
        break;
      case 'emp':
        this.tone(240, 42, 0.48, 'sawtooth', 0.26, now);
        this.noiseBurst(0.28, 320, 0.8, 0.18, now);
        break;
      case 'shield':
        this.tone(330, 660, 0.18, 'sine', 0.15, now);
        this.tone(495, 990, 0.26, 'triangle', 0.12, now + 0.06);
        break;
      case 'magnet':
        this.tone(220, 880, 0.26, 'square', 0.1, now);
        this.tone(330, 660, 0.26, 'sine', 0.12, now + 0.05);
        break;
      case 'lap':
        this.tone(523.25, 523.25, 0.1, 'triangle', 0.16, now);
        this.tone(659.25, 659.25, 0.12, 'triangle', 0.16, now + 0.09);
        this.tone(783.99, 1046.5, 0.22, 'triangle', 0.18, now + 0.18);
        break;
      case 'final-lap':
        this.tone(587.33, 587.33, 0.09, 'sawtooth', 0.14, now);
        this.tone(783.99, 783.99, 0.09, 'sawtooth', 0.14, now + 0.09);
        this.tone(1046.5, 1174.66, 0.34, 'triangle', 0.2, now + 0.18);
        break;
      case 'eliminated':
        this.tone(260, 95, 0.42, 'sawtooth', 0.24, now);
        break;
      case 'finish':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          this.tone(f, f * 1.01, 0.28, 'triangle', 0.16, now + idx * 0.09);
        });
        break;
      default:
        break;
    }
  }

  private tone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    when: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), when);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), when + duration);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(volume, when + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  private noiseBurst(
    duration: number,
    centerFreq: number,
    q: number,
    volume: number,
    when: number
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, when);
    filter.Q.setValueAtTime(q, when);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(volume, when + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(when);
    src.stop(when + duration + 0.03);
  }

  dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.screechSrc?.stop();
      this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.masterGain = null;
    this.unlocked = false;
  }
}
