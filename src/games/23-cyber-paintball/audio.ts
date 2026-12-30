import type { LoadoutId, SimSoundEvent } from './types';

export class PaintballAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;
  private lastShotAt = 0;
  private lastSplatAt = 0;

  public unlock(): void {
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.buildNoiseBuffer();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Safe fallback when audio is unavailable
    }
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const len = Math.floor(sampleRate * 0.25);
    const buffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  public playEvent(ev: SimSoundEvent, listenerX?: number, listenerY?: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;

    // Distance attenuation for spatial clarity
    let gainScale = 1;
    if (listenerX !== undefined && listenerY !== undefined) {
      const dist = Math.hypot(ev.x - listenerX, ev.y - listenerY);
      if (ev.type === 'shot' || ev.type === 'splat' || ev.type === 'dodge') {
        gainScale = Math.max(0.14, 1 - dist / 1450);
      }
    }

    switch (ev.type) {
      case 'shot':
        this.playShot(ev.loadout ?? 'smg', gainScale);
        break;
      case 'splat':
        this.playSplat(false, gainScale);
        break;
      case 'kill':
        this.playSplat(true, Math.max(0.45, gainScale));
        break;
      case 'dodge':
        this.playDodge(gainScale);
        break;
      case 'flag_pickup':
        this.playToneSequence([523.25, 659.25], 0.08, 0.16, 'triangle');
        break;
      case 'flag_return':
        this.playToneSequence([659.25, 523.25, 783.99], 0.075, 0.16, 'triangle');
        break;
      case 'flag_capture':
        this.playToneSequence([523.25, 659.25, 783.99, 1046.5], 0.095, 0.22, 'triangle');
        break;
      case 'zone_capture':
        this.playToneSequence([440, 659.25, 880], 0.08, 0.16, 'sine');
        break;
      case 'match_win':
        this.playToneSequence(
          [523.25, 659.25, 783.99, 1046.5, 1318.5],
          0.11,
          0.22,
          'triangle'
        );
        break;
    }
  }

  private playShot(loadout: LoadoutId, scale: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShotAt < 0.032) return;
    this.lastShotAt = now;

    // Pneumatic paintball pop
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.ctx.destination);

    if (loadout === 'smg') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.055);
      gain.gain.setValueAtTime(0.11 * scale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (loadout === 'shotgun') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.12);
      gain.gain.setValueAtTime(0.17 * scale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.start(now);
      osc.stop(now + 0.14);
      this.playNoiseBurst(0.09, 1200, 0.14 * scale);
    } else if (loadout === 'sniper') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.14);
      gain.gain.setValueAtTime(0.16 * scale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.16);
      this.playNoiseBurst(0.07, 2600, 0.12 * scale);
    } else {
      // burst rifle
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.065);
      gain.gain.setValueAtTime(0.12 * scale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.start(now);
      osc.stop(now + 0.075);
    }
  }

  private playSplat(isKill: boolean, scale: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!isKill && now - this.lastSplatAt < 0.04) return;
    this.lastSplatAt = now;

    // Juicy wet paint burst (bandpass noise + low pitch drop)
    this.playNoiseBurst(isKill ? 0.14 : 0.07, isKill ? 900 : 1400, (isKill ? 0.18 : 0.09) * scale);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isKill ? 300 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(isKill ? 65 : 90, now + (isKill ? 0.13 : 0.06));
    gain.gain.setValueAtTime((isKill ? 0.18 : 0.08) * scale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isKill ? 0.14 : 0.065));
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + (isKill ? 0.15 : 0.07));

    if (isKill) {
      // Crisp elimination confirmation ping
      const ping = this.ctx.createOscillator();
      const pg = this.ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(740, now + 0.03);
      ping.frequency.exponentialRampToValueAtTime(1120, now + 0.12);
      pg.gain.setValueAtTime(0.12 * scale, now + 0.03);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      ping.connect(pg);
      pg.connect(this.ctx.destination);
      ping.start(now + 0.03);
      ping.stop(now + 0.16);
    }
  }

  private playDodge(scale: number): void {
    if (!this.ctx) return;
    this.playNoiseBurst(0.15, 750, 0.12 * scale);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.11);
    gain.gain.setValueAtTime(0.09 * scale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  private playNoiseBurst(duration: number, freq: number, volume: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.01);
  }

  private playToneSequence(
    freqs: number[],
    stepSec: number,
    volume: number,
    type: OscillatorType
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    freqs.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + idx * stepSec;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + stepSec * 1.45);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + stepSec * 1.5);
    });
  }
}
