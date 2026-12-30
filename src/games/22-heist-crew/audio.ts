import type { SfxKey } from './types';

class HeistAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastPlayed = new Map<SfxKey, number>();

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(m: boolean): void {
    this.muted = m;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Audio unavailable
    }
  }

  play(key: SfxKey): void {
    if (this.muted) return;
    const nowMs = performance.now();
    const minGap = key === 'drill' ? 180 : key === 'alarm' ? 900 : 55;
    if (nowMs - (this.lastPlayed.get(key) ?? 0) < minGap) return;
    this.lastPlayed.set(key, nowMs);

    try {
      if (!this.ctx) this.unlock();
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime;

      switch (key) {
        case 'drill': {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(115 + Math.random() * 22, t);
          osc.frequency.linearRampToValueAtTime(88, t + 0.14);
          gain.gain.setValueAtTime(0.055, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.17);
          break;
        }
        case 'laser_zap': {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(920, t);
          osc.frequency.exponentialRampToValueAtTime(140, t + 0.18);
          gain.gain.setValueAtTime(0.14, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.21);
          break;
        }
        case 'emp': {
          const osc = ctx.createOscillator();
          const sub = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          sub.type = 'triangle';
          osc.frequency.setValueAtTime(520, t);
          osc.frequency.exponentialRampToValueAtTime(52, t + 0.36);
          sub.frequency.setValueAtTime(160, t);
          sub.frequency.exponentialRampToValueAtTime(36, t + 0.36);
          gain.gain.setValueAtTime(0.18, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
          osc.connect(gain);
          sub.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          sub.start(t);
          osc.stop(t + 0.4);
          sub.stop(t + 0.4);
          break;
        }
        case 'alarm': {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(660, t);
          osc.frequency.setValueAtTime(495, t + 0.22);
          osc.frequency.setValueAtTime(660, t + 0.44);
          gain.gain.setValueAtTime(0.075, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.66);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.68);
          break;
        }
        case 'cash': {
          const notes = [659.25, 880, 1174.66];
          notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            const st = t + idx * 0.065;
            osc.frequency.setValueAtTime(freq, st);
            gain.gain.setValueAtTime(0.12, st);
            gain.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(st);
            osc.stop(st + 0.24);
          });
          break;
        }
        case 'pickup': {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(260, t);
          osc.frequency.exponentialRampToValueAtTime(440, t + 0.09);
          gain.gain.setValueAtTime(0.1, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.12);
          break;
        }
        case 'drop': {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(320, t);
          osc.frequency.exponentialRampToValueAtTime(170, t + 0.09);
          gain.gain.setValueAtTime(0.09, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.12);
          break;
        }
        case 'hack_done': {
          const notes = [523.25, 659.25, 783.99, 1046.5];
          notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            const st = t + idx * 0.055;
            osc.frequency.setValueAtTime(freq, st);
            gain.gain.setValueAtTime(0.1, st);
            gain.gain.exponentialRampToValueAtTime(0.001, st + 0.18);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(st);
            osc.stop(st + 0.2);
          });
          break;
        }
        case 'vault_open': {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(130, t);
          osc.frequency.linearRampToValueAtTime(72, t + 0.45);
          gain.gain.setValueAtTime(0.15, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.52);
          break;
        }
        case 'hit': {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(190, t);
          osc.frequency.exponentialRampToValueAtTime(65, t + 0.12);
          gain.gain.setValueAtTime(0.12, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.15);
          break;
        }
        case 'revive': {
          const notes = [440, 554.37, 659.25];
          notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            const st = t + idx * 0.07;
            osc.frequency.setValueAtTime(freq, st);
            gain.gain.setValueAtTime(0.11, st);
            gain.gain.exponentialRampToValueAtTime(0.001, st + 0.25);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(st);
            osc.stop(st + 0.27);
          });
          break;
        }
        case 'escape': {
          const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
          notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            const st = t + idx * 0.09;
            osc.frequency.setValueAtTime(freq, st);
            gain.gain.setValueAtTime(0.13, st);
            gain.gain.exponentialRampToValueAtTime(0.001, st + 0.36);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(st);
            osc.stop(st + 0.38);
          });
          break;
        }
        case 'fail': {
          const notes = [392, 349.23, 311.13, 261.63];
          notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sawtooth';
            const st = t + idx * 0.13;
            osc.frequency.setValueAtTime(freq, st);
            gain.gain.setValueAtTime(0.09, st);
            gain.gain.exponentialRampToValueAtTime(0.001, st + 0.3);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(st);
            osc.stop(st + 0.32);
          });
          break;
        }
      }
    } catch {
      // Safe no-op
    }
  }
}

export const heistAudio = new HeistAudio();
