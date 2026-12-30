import type {
  CarState,
  EmpWave,
  GhostReplay,
  GhostSample,
  OilHazard,
  Particle,
  PickupState,
  TrackDefinition,
  TrackProp,
  TrackTheme
} from './types';

interface TirePrevPos {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  tier: number;
}

export interface RenderOptions {
  track: TrackDefinition;
  cars: CarState[];
  oils: OilHazard[];
  emps: EmpWave[];
  pickups: PickupState[];
  ghostReplay: GhostReplay | null;
  raceTimeMs: number;
  selfCarId: string;
  showMinimap: boolean;
  wideCamera: boolean;
  reducedMotion: boolean;
  nowSec: number;
  dt: number;
}

const THEME_BG: Record<TrackTheme, { base: string; grid: string; road: string; roadEdge: string; curbA: string; curbB: string; shoulder: string; barrier: string; barrierEdge: string }> = {
  'Cyber City': {
    base: '#070C18',
    grid: 'rgba(56, 189, 248, 0.08)',
    road: '#141B2D',
    roadEdge: '#38BDF8',
    curbA: '#F43F5E',
    curbB: '#0E1729',
    shoulder: '#0F182B',
    barrier: '#1C2942',
    barrierEdge: '#38BDF8'
  },
  'Tabletop Desk': {
    base: '#332218',
    grid: 'rgba(255, 224, 178, 0.06)',
    road: '#232831',
    roadEdge: '#F59E0B',
    curbA: '#F59E0B',
    curbB: '#F8FAFC',
    shoulder: '#4B3626',
    barrier: '#78563C',
    barrierEdge: '#FDE68A'
  },
  'Desert Canyon': {
    base: '#5C2E1E',
    grid: 'rgba(251, 191, 36, 0.07)',
    road: '#2B2523',
    roadEdge: '#F97316',
    curbA: '#F97316',
    curbB: '#FEF3C7',
    shoulder: '#9A5233',
    barrier: '#7C3E24',
    barrierEdge: '#FDBA74'
  }
};

export class DriftRenderer {
  private trackId = '';
  private trackCanvas: HTMLCanvasElement | null = null;
  private skidCanvas: HTMLCanvasElement | null = null;
  private skidCtx: CanvasRenderingContext2D | null = null;
  private prevTires = new Map<string, TirePrevPos>();
  private particles: Particle[] = [];
  private camX = 1600;
  private camY = 1900;
  private camZoom = 0.88;
  private camInitialized = false;
  private shakeMag = 0;

  clearSkidsAndFx(): void {
    if (this.skidCtx && this.skidCanvas) {
      this.skidCtx.clearRect(0, 0, this.skidCanvas.width, this.skidCanvas.height);
    }
    this.prevTires.clear();
    this.particles = [];
    this.shakeMag = 0;
  }

  addShake(amount: number): void {
    this.shakeMag = Math.min(18, this.shakeMag + amount);
  }

  spawnEventParticles(
    kind: 'bump' | 'wall' | 'drift-release' | 'jump' | 'land' | 'emp' | 'oil-spin' | 'pickup' | 'eliminated' | 'confetti',
    x: number,
    y: number,
    val = 1,
    color = '#38BDF8'
  ): void {
    if (this.particles.length > 260) return;

    if (kind === 'bump' || kind === 'wall') {
      const count = kind === 'bump' ? 10 : 7;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 90 + Math.random() * 240 * Math.max(0.5, val);
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0,
          maxLife: 0.22 + Math.random() * 0.2,
          size: 2.5 + Math.random() * 2,
          endSize: 0.5,
          color: i % 2 === 0 ? '#FEF08A' : '#FB923C',
          alpha: 1,
          kind: 'spark'
        });
      }
    } else if (kind === 'drift-release') {
      const col = val >= 3 ? '#F43F5E' : val === 2 ? '#F59E0B' : '#38BDF8';
      this.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.34,
        size: 16,
        endSize: 66 + val * 18,
        color: col,
        alpha: 0.85,
        kind: 'ring'
      });
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 70 + Math.random() * 190;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0,
          maxLife: 0.3 + Math.random() * 0.24,
          size: 4 + Math.random() * 3,
          endSize: 0.5,
          color: col,
          alpha: 1,
          kind: 'flame'
        });
      }
    } else if (kind === 'jump' || kind === 'land') {
      this.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.38,
        size: 14,
        endSize: kind === 'land' ? 62 : 46,
        color: kind === 'land' ? 'rgba(248,250,252,0.55)' : '#FACC15',
        alpha: 0.75,
        kind: 'ring'
      });
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 40 + Math.random() * 110;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0,
          maxLife: 0.35 + Math.random() * 0.2,
          size: 6,
          endSize: 16,
          color: '#CBD5E1',
          alpha: 0.45,
          kind: 'smoke'
        });
      }
    } else if (kind === 'emp') {
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * 260,
          vy: Math.sin(a) * 260,
          life: 0,
          maxLife: 0.4,
          size: 3.5,
          endSize: 0.5,
          color: '#38BDF8',
          alpha: 1,
          kind: 'spark'
        });
      }
    } else if (kind === 'oil-spin') {
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 35 + Math.random() * 95;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0,
          maxLife: 0.45,
          size: 6,
          endSize: 14,
          color: '#1E293B',
          alpha: 0.75,
          kind: 'smoke'
        });
      }
    } else if (kind === 'pickup') {
      this.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.32,
        size: 10,
        endSize: 54,
        color,
        alpha: 0.9,
        kind: 'ring'
      });
    } else if (kind === 'eliminated') {
      this.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.65,
        size: 16,
        endSize: 130,
        color: '#F43F5E',
        alpha: 0.95,
        kind: 'ring'
      });
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 80 + Math.random() * 300;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0,
          maxLife: 0.55 + Math.random() * 0.35,
          size: 5 + Math.random() * 4,
          endSize: 1,
          color: i % 2 === 0 ? '#F43F5E' : '#FACC15',
          alpha: 1,
          kind: 'flame'
        });
      }
    } else if (kind === 'confetti') {
      const cols = ['#F43F5E', '#38BDF8', '#FACC15', '#22C55E', '#A78BFA'];
      for (let i = 0; i < 36; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 90 + Math.random() * 340;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0,
          maxLife: 1.0 + Math.random() * 0.8,
          size: 6,
          endSize: 4,
          color: cols[i % cols.length],
          alpha: 1,
          kind: 'confetti',
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 14
        });
      }
    }
  }

  private ensureTrackBaked(track: TrackDefinition): void {
    if (this.trackId === track.id && this.trackCanvas && this.skidCanvas) return;
    this.trackId = track.id;
    this.prevTires.clear();
    this.particles = [];
    this.camInitialized = false;

    const w = track.worldWidth;
    const h = track.worldHeight;
    const scale = 0.75; // crisp + low GPU memory across 1080p/4K

    const cv = document.createElement('canvas');
    cv.width = Math.round(w * scale);
    cv.height = Math.round(h * scale);
    const ctx = cv.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.scale(scale, scale);
      bakeTrackSurface(ctx, track);
      ctx.restore();
    }
    this.trackCanvas = cv;

    // Persistent skid-mark canvas (0.5x scale for razor-fast compositing)
    const sk = document.createElement('canvas');
    sk.width = Math.round(w * 0.5);
    sk.height = Math.round(h * 0.5);
    this.skidCanvas = sk;
    this.skidCtx = sk.getContext('2d');
  }

  render(ctx: CanvasRenderingContext2D, viewW: number, viewH: number, opts: RenderOptions): void {
    this.ensureTrackBaked(opts.track);
    const dt = Math.min(0.05, Math.max(0.001, opts.dt));
    const theme = THEME_BG[opts.track.theme];

    // Pick camera target (self car, else leader, else first active)
    let focus = opts.cars.find((c) => c.id === opts.selfCarId && !c.eliminated);
    if (!focus) focus = opts.cars.find((c) => c.position === 1 && !c.eliminated) ?? opts.cars[0];

    if (focus) {
      // Smooth velocity-ahead camera framing
      const lookX = focus.x + focus.vx * 0.24;
      const lookY = focus.y + focus.vy * 0.24;
      const speedNorm = Math.min(1.2, focus.totalSpeed / 650);
      const baseZoom = opts.wideCamera ? 0.62 : 0.88;
      const fitScale = Math.min(viewW / 1280, viewH / 720);
      const targetZoom = Math.max(0.45, Math.min(1.18, (baseZoom - speedNorm * 0.14) * Math.max(0.76, Math.min(1.15, fitScale))));

      if (!this.camInitialized) {
        this.camX = lookX;
        this.camY = lookY;
        this.camZoom = targetZoom;
        this.camInitialized = true;
      } else {
        const lerp = 1 - Math.exp(-7.5 * dt);
        this.camX += (lookX - this.camX) * lerp;
        this.camY += (lookY - this.camY) * lerp;
        this.camZoom += (targetZoom - this.camZoom) * (1 - Math.exp(-4.5 * dt));
      }
    }

    // Clamp camera subtly near world edges
    const halfVisW = viewW / (2 * this.camZoom);
    const halfVisH = viewH / (2 * this.camZoom);
    const clampedX =
      opts.track.worldWidth > halfVisW * 2
        ? Math.max(halfVisW - 60, Math.min(opts.track.worldWidth - halfVisW + 60, this.camX))
        : opts.track.worldWidth / 2;
    const clampedY =
      opts.track.worldHeight > halfVisH * 2
        ? Math.max(halfVisH - 60, Math.min(opts.track.worldHeight - halfVisH + 60, this.camY))
        : opts.track.worldHeight / 2;

    // Camera shake decay
    let shakeX = 0;
    let shakeY = 0;
    if (!opts.reducedMotion && this.shakeMag > 0.15) {
      shakeX = (Math.random() - 0.5) * this.shakeMag * 2;
      shakeY = (Math.random() - 0.5) * this.shakeMag * 2;
      this.shakeMag *= Math.exp(-10 * dt);
    } else {
      this.shakeMag = 0;
    }

    // Paint tire skids & emit continuous drift/nitro particles
    this.updateSkidsAndContinuousParticles(opts.cars, dt);
    this.updateParticles(dt);

    // Clear viewport background
    ctx.fillStyle = theme.base;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-clampedX, -clampedY);

    // 1. Pre-baked track + environment props
    if (this.trackCanvas) {
      ctx.drawImage(this.trackCanvas, 0, 0, opts.track.worldWidth, opts.track.worldHeight);
    }

    // 2. Persistent twin tire skid marks
    if (this.skidCanvas) {
      ctx.drawImage(this.skidCanvas, 0, 0, opts.track.worldWidth, opts.track.worldHeight);
    }

    // 3. Animated Boost Pads & Jump Ramps
    this.drawBoostPads(ctx, opts.track, opts.nowSec);
    this.drawJumpRamps(ctx, opts.track, opts.nowSec);

    // 4. Oil slicks
    this.drawOils(ctx, opts.oils, opts.nowSec);

    // 5. Rotating Gadget Pickup Pods
    this.drawPickups(ctx, opts.pickups, opts.nowSec);

    // 6. Turbo Magnet electric tether lines
    this.drawMagnetTethers(ctx, opts.cars, opts.nowSec);

    // 7. Personal-best / Pace Ghost car (Time Trial)
    if (opts.ghostReplay) {
      const ghost = sampleGhost(opts.ghostReplay, opts.raceTimeMs);
      if (ghost) this.drawGhostCar(ctx, ghost, Boolean(opts.ghostReplay.isPaceGhost), opts.nowSec);
    }

    // 8. Grounded cars first, airborne cars rendered cleanly on top
    const sortedCars = [...opts.cars].sort((a, b) => a.airHeight - b.airHeight);
    for (const car of sortedCars) {
      if (car.eliminated) continue;
      this.drawCar(ctx, car, opts.track.theme, car.id === opts.selfCarId, opts.nowSec);
    }

    // 9. EMP expanding shockwaves
    this.drawEmps(ctx, opts.emps);

    // 10. Particles (smoke, sparks, nitro embers, confetti)
    this.drawParticles(ctx);

    ctx.restore();

    // Subtle atmospheric screen-space speed vignette when boosting hard
    if (focus && (focus.nitroActive || focus.miniTurboTimer > 0) && !opts.reducedMotion) {
      const vg = ctx.createRadialGradient(viewW * 0.5, viewH * 0.5, Math.min(viewW, viewH) * 0.34, viewW * 0.5, viewH * 0.5, Math.max(viewW, viewH) * 0.72);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, focus.driftTier >= 3 ? 'rgba(244,63,94,0.16)' : 'rgba(56,189,248,0.16)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // 11. Subtle corner vignette matching tabletop lamp or cyber night
    if (opts.track.theme === 'Tabletop Desk') {
      const deskLamp = ctx.createRadialGradient(viewW * 0.38, viewH * 0.25, 100, viewW * 0.5, viewH * 0.5, Math.max(viewW, viewH) * 0.85);
      deskLamp.addColorStop(0, 'rgba(255,244,214,0.06)');
      deskLamp.addColorStop(1, 'rgba(18,10,6,0.34)');
      ctx.fillStyle = deskLamp;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // 12. Tactical Minimap Overlay
    if (opts.showMinimap) {
      this.drawMinimap(ctx, viewW, viewH, opts.track, opts.cars, opts.emps, opts.selfCarId);
    }
  }

  private updateSkidsAndContinuousParticles(cars: CarState[], dt: number): void {
    const sctx = this.skidCtx;
    for (const car of cars) {
      if (car.eliminated || car.airHeight > 0.05) {
        this.prevTires.delete(car.id);
        continue;
      }
      const cos = Math.cos(car.angle);
      const sin = Math.sin(car.angle);
      const rx = -sin;
      const ry = cos;
      const rearDist = -14;
      const trackHalf = 9.5;
      const lx = car.x + cos * rearDist - rx * trackHalf;
      const ly = car.y + sin * rearDist - ry * trackHalf;
      const rtx = car.x + cos * rearDist + rx * trackHalf;
      const rty = car.y + sin * rearDist + ry * trackHalf;

      const prev = this.prevTires.get(car.id);
      const slipAbs = Math.abs(car.slipAngle);
      const leaveSkid =
        (car.drifting && car.totalSpeed > 150) ||
        slipAbs > 0.24 ||
        (car.braking && car.totalSpeed > 220) ||
        car.spinTimer > 0;

      if (sctx && leaveSkid && prev && Math.hypot(lx - prev.lx, ly - prev.ly) < 70) {
        sctx.save();
        sctx.scale(0.5, 0.5);
        sctx.lineCap = 'round';

        // Heated drift tier under-glow ribbon
        if (car.driftTier > 0) {
          sctx.strokeStyle =
            car.driftTier >= 3
              ? 'rgba(244,63,94,0.22)'
              : car.driftTier === 2
              ? 'rgba(245,158,11,0.2)'
              : 'rgba(56,189,248,0.18)';
          sctx.lineWidth = 8.5;
          sctx.beginPath();
          sctx.moveTo(prev.lx, prev.ly);
          sctx.lineTo(lx, ly);
          sctx.moveTo(prev.rx, prev.ry);
          sctx.lineTo(rtx, rty);
          sctx.stroke();
        }

        // Core dark rubber skid marks
        sctx.strokeStyle = car.offTrack ? 'rgba(66, 36, 20, 0.35)' : 'rgba(5, 7, 12, 0.42)';
        sctx.lineWidth = 4.2;
        sctx.beginPath();
        sctx.moveTo(prev.lx, prev.ly);
        sctx.lineTo(lx, ly);
        sctx.moveTo(prev.rx, prev.ry);
        sctx.lineTo(rtx, rty);
        sctx.stroke();
        sctx.restore();
      }

      this.prevTires.set(car.id, { lx, ly, rx: rtx, ry: rty, tier: car.driftTier });

      // Drift smoke puffs + tier charge sparks!
      if (leaveSkid && Math.random() < dt * 24 && this.particles.length < 240) {
        const useLeft = Math.random() < 0.5;
        const px = useLeft ? lx : rtx;
        const py = useLeft ? ly : rty;
        this.particles.push({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 45 - car.vx * 0.12,
          vy: (Math.random() - 0.5) * 45 - car.vy * 0.12,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.25,
          size: 4.5,
          endSize: 15,
          color: car.offTrack ? '#B47B56' : '#CBD5E1',
          alpha: car.offTrack ? 0.38 : 0.28,
          kind: 'smoke'
        });

        if (car.driftTier > 0) {
          const scol = car.driftTier >= 3 ? '#F43F5E' : car.driftTier === 2 ? '#FBBF24' : '#38BDF8';
          this.particles.push({
            x: px,
            y: py,
            vx: -car.vx * 0.25 + (Math.random() - 0.5) * 140,
            vy: -car.vy * 0.25 + (Math.random() - 0.5) * 140,
            life: 0,
            maxLife: 0.18 + Math.random() * 0.14,
            size: 2.8 + car.driftTier * 0.6,
            endSize: 0.4,
            color: scol,
            alpha: 1,
            kind: 'spark'
          });
        }
      }

      // Nitro / mini-turbo exhaust embers
      if ((car.nitroActive || car.miniTurboTimer > 0) && Math.random() < dt * 30 && this.particles.length < 260) {
        const ex = car.x - cos * 22 + (Math.random() - 0.5) * 10;
        const ey = car.y - sin * 22 + (Math.random() - 0.5) * 10;
        this.particles.push({
          x: ex,
          y: ey,
          vx: -cos * (120 + Math.random() * 140) + (Math.random() - 0.5) * 40,
          vy: -sin * (120 + Math.random() * 140) + (Math.random() - 0.5) * 40,
          life: 0,
          maxLife: 0.18 + Math.random() * 0.14,
          size: 4.5,
          endSize: 1.0,
          color: car.nitroActive ? '#38BDF8' : '#FB923C',
          alpha: 0.9,
          kind: 'flame'
        });
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'confetti') {
        p.vx *= Math.exp(-1.5 * dt);
        p.vy *= Math.exp(-1.5 * dt);
        p.angle = (p.angle ?? 0) + (p.spin ?? 0) * dt;
      } else if (p.kind === 'smoke') {
        p.vx *= Math.exp(-2.8 * dt);
        p.vy *= Math.exp(-2.8 * dt);
      }
    }
  }

  private drawBoostPads(ctx: CanvasRenderingContext2D, track: TrackDefinition, nowSec: number): void {
    for (const pad of track.boostPads) {
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.rotate(pad.angle);

      ctx.fillStyle = 'rgba(14, 165, 233, 0.22)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-pad.length / 2, -pad.width / 2, pad.length, pad.width, 8);
      ctx.fill();
      ctx.stroke();

      const phase = (nowSec * 3.8) % 1;
      for (let i = -1; i <= 1; i++) {
        const cx = i * 28 + phase * 18 - 8;
        const alpha = 0.55 + 0.45 * Math.sin(nowSec * 9 - i * 1.4);
        ctx.strokeStyle = i === 1 ? `rgba(250, 204, 21, ${alpha})` : `rgba(56, 189, 248, ${alpha})`;
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 10, -pad.width * 0.3);
        ctx.lineTo(cx + 8, 0);
        ctx.lineTo(cx - 10, pad.width * 0.3);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawJumpRamps(ctx: CanvasRenderingContext2D, track: TrackDefinition, nowSec: number): void {
    for (const ramp of track.ramps) {
      ctx.save();
      ctx.translate(ramp.x, ramp.y);
      ctx.rotate(ramp.angle);

      const g = ctx.createLinearGradient(-ramp.length / 2, 0, ramp.length / 2, 0);
      g.addColorStop(0, 'rgba(30, 41, 59, 0.92)');
      g.addColorStop(0.75, 'rgba(245, 158, 11, 0.9)');
      g.addColorStop(1, 'rgba(254, 240, 138, 0.98)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(-ramp.length / 2, -ramp.width / 2, ramp.length, ramp.width, 6);
      ctx.fill();

      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Diagonal hazard stripes along sides
      ctx.fillStyle = '#0F172A';
      for (let x = -ramp.length / 2 + 8; x < ramp.length / 2 - 12; x += 18) {
        ctx.fillRect(x, -ramp.width / 2 + 2, 8, 6);
        ctx.fillRect(x, ramp.width / 2 - 8, 8, 6);
      }

      // Animated launch chevrons
      const pulse = 0.55 + 0.45 * Math.sin(nowSec * 8);
      ctx.strokeStyle = `rgba(15, 23, 42, ${pulse})`;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      for (let i = -1; i <= 0; i++) {
        const cx = i * 22 + 12;
        ctx.beginPath();
        ctx.moveTo(cx - 10, -16);
        ctx.lineTo(cx + 8, 0);
        ctx.lineTo(cx - 10, 16);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawOils(ctx: CanvasRenderingContext2D, oils: OilHazard[], nowSec: number): void {
    for (const oil of oils) {
      const fade = Math.min(1, oil.life / 2.0);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(oil.x, oil.y);

      const g = ctx.createRadialGradient(-5, -5, 4, 0, 0, oil.radius);
      g.addColorStop(0, '#090D16');
      g.addColorStop(0.65, '#111827');
      g.addColorStop(1, 'rgba(17, 24, 39, 0.2)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, oil.radius, oil.radius * 0.86, 0.4, 0, Math.PI * 2);
      ctx.fill();

      // Iridescent sheen arc
      const hueShift = (nowSec * 45) % 360;
      ctx.strokeStyle = `hsla(${hueShift}, 85%, 65%, 0.48)`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(-4, -3, oil.radius * 0.48, 0.3, 2.3);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D, pickups: PickupState[], nowSec: number): void {
    for (const pk of pickups) {
      ctx.save();
      ctx.translate(pk.x, pk.y);
      if (!pk.active) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const bob = Math.sin(nowSec * 4.5 + pk.x * 0.02) * 3;
      ctx.translate(0, bob);
      ctx.rotate(nowSec * 1.9);

      // Glowing outer hex
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = 17;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.rotate(-nowSec * 1.9);
      ctx.fillStyle = '#FEF08A';
      ctx.font = '800 15px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 1);
      ctx.restore();
    }
  }

  private drawMagnetTethers(ctx: CanvasRenderingContext2D, cars: CarState[], nowSec: number): void {
    for (const car of cars) {
      if (car.magnetTimer <= 0 || !car.magnetTargetId || car.eliminated) continue;
      const target = cars.find((c) => c.id === car.magnetTargetId && !c.eliminated);
      if (!target) continue;

      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.5 + 0.3 * Math.sin(nowSec * 22)})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -nowSec * 90;
      ctx.beginPath();
      ctx.moveTo(car.x, car.y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawGhostCar(ctx: CanvasRenderingContext2D, g: GhostSample, isPace: boolean, nowSec: number): void {
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.a);
    const scale = 1 + g.h * 0.42;
    ctx.scale(scale, scale);
    ctx.globalAlpha = 0.38 + 0.08 * Math.sin(nowSec * 8);

    const col = isPace ? '#FACC15' : '#22D3EE';
    ctx.fillStyle = col;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-22, -12, 44, 24, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.roundRect(-8, -8, 16, 16, 4);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = isPace ? '#FDE68A' : '#67E8F9';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isPace ? 'PACE GHOST' : 'PB GHOST', g.x, g.y - 26);
    ctx.restore();
  }

  private drawCar(
    ctx: CanvasRenderingContext2D,
    car: CarState,
    theme: TrackTheme,
    isSelf: boolean,
    nowSec: number
  ): void {
    const airScale = 1 + car.airHeight * 0.44;
    const shadowOffX = 4 + car.airHeight * 18;
    const shadowOffY = 6 + car.airHeight * 24;

    // Ground drop shadow (shifts away as car launches airborne!)
    ctx.save();
    ctx.translate(car.x + shadowOffX, car.y + shadowOffY);
    ctx.rotate(car.angle);
    ctx.fillStyle = `rgba(0, 0, 0, ${0.42 - car.airHeight * 0.16})`;
    ctx.beginPath();
    ctx.roundRect(-23, -13, 46, 26, 8);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.scale(airScale, airScale);

    // Soft additive headlight cones in Cyber City
    if (theme === 'Cyber City') {
      const hg = ctx.createLinearGradient(18, 0, 145, 0);
      hg.addColorStop(0, 'rgba(254, 249, 195, 0.28)');
      hg.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(18, -9);
      ctx.lineTo(145, -36);
      ctx.lineTo(145, 36);
      ctx.lineTo(18, 9);
      ctx.closePath();
      ctx.fill();
    }

    // Drift Tier Neon Underglow!
    if (car.driftTier > 0 || car.nitroActive || car.miniTurboTimer > 0) {
      const glowColor = car.driftTier >= 3
        ? 'rgba(244, 63, 94, 0.55)'
        : car.driftTier === 2
        ? 'rgba(245, 158, 11, 0.5)'
        : 'rgba(56, 189, 248, 0.5)';
      ctx.fillStyle = glowColor;
      ctx.beginPath();
      ctx.roundRect(-26, -16, 52, 32, 11);
      ctx.fill();
    }

    // Dual Nitro Exhaust Flames
    if (car.nitroActive || car.miniTurboTimer > 0 || car.padBoostTimer > 0) {
      const flameLen = (car.nitroActive ? 28 : 22) + Math.random() * 14;
      const col = car.nitroActive ? '#38BDF8' : car.driftTier >= 3 ? '#F43F5E' : '#FACC15';
      [-6, 6].forEach((oy) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(-21, oy - 3.5);
        ctx.lineTo(-21 - flameLen, oy);
        ctx.lineTo(-21, oy + 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-21, oy - 1.8);
        ctx.lineTo(-21 - flameLen * 0.55, oy);
        ctx.lineTo(-21, oy + 1.8);
        ctx.closePath();
        ctx.fill();
      });
    }

    // Wheels (front pair turns visually!)
    const drawWheel = (wx: number, wy: number, steer: number) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(steer);
      ctx.fillStyle = '#090D16';
      ctx.beginPath();
      ctx.roundRect(-5.5, -3, 11, 6, 2);
      ctx.fill();
      ctx.restore();
    };
    drawWheel(-12, -12, 0);
    drawWheel(-12, 12, 0);
    drawWheel(12, -11.5, car.steerVisual * 0.42);
    drawWheel(12, 11.5, car.steerVisual * 0.42);

    // Widebody Drift Coupe Chassis
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-22, -12, 44, 24, 7);
    ctx.fill();

    // Subtle specular body rim highlight
    ctx.strokeStyle = isSelf ? 'rgba(255,255,255,0.82)' : 'rgba(255,255,255,0.3)';
    ctx.lineWidth = isSelf ? 1.8 : 1;
    ctx.stroke();

    // Center Racing Stripe
    ctx.fillStyle = car.accentColor;
    ctx.fillRect(-19, -2.5, 38, 5);

    // Tinted Wraparound Cockpit Windshield
    ctx.fillStyle = '#0B1222';
    ctx.beginPath();
    ctx.roundRect(-9, -8.5, 20, 17, 4.5);
    ctx.fill();

    // Roof panel with subtle gloss
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-6, -6.5, 11, 13, 3);
    ctx.fill();

    // Windshield highlight slash
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(6, -6);
    ctx.lineTo(9, 4);
    ctx.stroke();

    // Rear GT Wing Spoiler
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(-23.5, -13, 5.5, 26, 2);
    ctx.fill();
    ctx.fillStyle = car.accentColor;
    ctx.fillRect(-23.5, -13, 2, 26);

    // Headlight Lenses
    ctx.fillStyle = '#FEF9C3';
    ctx.fillRect(19, -9.5, 3, 5);
    ctx.fillRect(19, 4.5, 3, 5);

    // Glowing Crimson Brake / Drift Taillights (layered alpha glow, zero shadowBlur)
    if (car.braking || car.drifting) {
      ctx.fillStyle = 'rgba(255, 42, 95, 0.32)';
      ctx.fillRect(-25.5, -12, 8, 10);
      ctx.fillRect(-25.5, 2, 8, 10);
      ctx.fillStyle = '#FF2A5F';
      ctx.fillRect(-22.5, -9.5, 3, 5);
      ctx.fillRect(-22.5, 4.5, 3, 5);
    } else {
      ctx.fillStyle = 'rgba(244,63,94,0.65)';
      ctx.fillRect(-22.5, -9, 2.5, 4.5);
      ctx.fillRect(-22.5, 4.5, 2.5, 4.5);
    }

    // Active Shield Bumper Energy Bubble
    if (car.shieldTimer > 0) {
      const pulse = 0.5 + 0.35 * Math.sin(nowSec * 12);
      ctx.strokeStyle = `rgba(52, 211, 153, ${pulse})`;
      ctx.fillStyle = `rgba(52, 211, 153, ${pulse * 0.22})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 30, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // EMP slow lightning shimmer
    if (car.empSlowTimer > 0) {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 24 + Math.sin(nowSec * 30) * 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();

    // Floating crisp name / position indicator above car
    const tagY = car.y - 29 - car.airHeight * 18;
    ctx.save();
    ctx.font = isSelf ? '800 10px "JetBrains Mono", monospace' : '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const label = isSelf ? 'YOU' : car.name.slice(0, 8);
    const tw = ctx.measureText(label).width + 12;
    ctx.fillStyle = isSelf ? 'rgba(56, 189, 248, 0.92)' : 'rgba(6, 9, 17, 0.72)';
    ctx.beginPath();
    ctx.roundRect(car.x - tw / 2, tagY - 8, tw, 15, 7);
    ctx.fill();
    ctx.fillStyle = isSelf ? '#04101C' : '#E2E8F0';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, car.x, tagY);
    ctx.restore();
  }

  private drawEmps(ctx: CanvasRenderingContext2D, emps: EmpWave[]): void {
    for (const e of emps) {
      const p = Math.min(1, e.age / Math.max(0.01, e.duration));
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${1 - p})`;
      ctx.fillStyle = `rgba(56, 189, 248, ${(1 - p) * 0.16})`;
      ctx.lineWidth = 8 * (1 - p) + 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      const sz = p.size + (p.endSize - p.size) * t;
      ctx.save();
      ctx.globalAlpha = p.alpha * (1 - t);
      if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, 5 * (1 - t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, sz, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'confetti') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle ?? 0);
        ctx.fillStyle = p.color;
        ctx.fillRect(-sz, -sz * 0.45, sz * 2, sz * 0.9);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.5, sz), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    track: TrackDefinition,
    cars: CarState[],
    emps: EmpWave[],
    selfCarId: string
  ): void {
    const mw = 186;
    const mh = 132;
    const mx = viewW - mw - 18;
    const my = viewH - mh - 50;

    ctx.save();
    ctx.fillStyle = 'rgba(6, 9, 17, 0.78)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(mx, my, mw, mh, 14);
    ctx.fill();
    ctx.stroke();

    const pad = 14;
    const sx = (mw - pad * 2) / track.worldWidth;
    const sy = (mh - pad * 2) / track.worldHeight;
    const s = Math.min(sx, sy);
    const ox = mx + (mw - track.worldWidth * s) * 0.5;
    const oy = my + (mh - track.worldHeight * s) * 0.5;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = Math.max(6, track.trackWidth * s * 0.85);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.samples.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(ox + pt.x * s, oy + pt.y * s);
      else if (idx % 2 === 0) ctx.lineTo(ox + pt.x * s, oy + pt.y * s);
    });
    ctx.closePath();
    ctx.stroke();

    // Start line tick
    const st = track.samples[0];
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(ox + (st.x - st.nx * 90) * s, oy + (st.y - st.ny * 90) * s);
    ctx.lineTo(ox + (st.x + st.nx * 90) * s, oy + (st.y + st.ny * 90) * s);
    ctx.stroke();

    // Active EMP blips
    for (const e of emps) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ox + e.x * s, oy + e.y * s, Math.max(4, e.radius * s), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Racer dots
    for (const c of cars) {
      const isSelf = c.id === selfCarId;
      ctx.globalAlpha = c.eliminated ? 0.25 : 1;
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(ox + c.x * s, oy + c.y * s, isSelf ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (isSelf) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

function sampleGhost(replay: GhostReplay, raceTimeMs: number): GhostSample | null {
  const arr = replay.samples;
  if (arr.length === 0) return null;
  if (raceTimeMs <= arr[0].t) return arr[0];
  if (raceTimeMs >= arr[arr.length - 1].t) return null;

  // Binary search bracket
  let lo = 0;
  let hi = arr.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].t <= raceTimeMs) lo = mid;
    else hi = mid;
  }
  const a = arr[lo];
  const b = arr[hi];
  const span = Math.max(1, b.t - a.t);
  const u = (raceTimeMs - a.t) / span;
  let da = b.a - a.a;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  return {
    t: raceTimeMs,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    a: a.a + da * u,
    h: a.h + (b.h - a.h) * u
  };
}

function traceTrackLoop(ctx: CanvasRenderingContext2D, track: TrackDefinition): void {
  const s = track.samples;
  ctx.beginPath();
  ctx.moveTo(s[0].x, s[0].y);
  for (let i = 1; i < s.length; i++) {
    ctx.lineTo(s[i].x, s[i].y);
  }
  ctx.closePath();
}

function bakeTrackSurface(ctx: CanvasRenderingContext2D, track: TrackDefinition): void {
  const theme = THEME_BG[track.theme];
  const w = track.worldWidth;
  const h = track.worldHeight;

  // Base terrain backdrop
  ctx.fillStyle = theme.base;
  ctx.fillRect(0, 0, w, h);

  if (track.theme === 'Cyber City') {
    // Sleek cyber city grid lines + subtle district glow
    const rad = ctx.createRadialGradient(w * 0.5, h * 0.5, 180, w * 0.5, h * 0.5, w * 0.65);
    rad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    rad.addColorStop(1, 'rgba(6, 9, 17, 0.5)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += 80) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y <= h; y += 80) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  } else if (track.theme === 'Tabletop Desk') {
    // Warm satin oak wood grain stripes
    for (let y = 0; y < h; y += 16) {
      const shade = (Math.sin(y * 0.07) * 0.5 + 0.5) * 14;
      ctx.fillStyle = `rgba(${20 + shade}, ${10 + shade * 0.5}, 4, 0.14)`;
      ctx.fillRect(0, y, w, 9);
    }
    // Cutting mat subtle grid frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 100) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y <= h; y += 100) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  } else {
    // Desert topographic contour rings
    const sun = ctx.createRadialGradient(w * 0.25, h * 0.2, 80, w * 0.5, h * 0.5, w * 0.75);
    sun.addColorStop(0, 'rgba(253, 186, 116, 0.16)');
    sun.addColorStop(1, 'rgba(67, 20, 7, 0.35)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(251, 191, 36, 0.07)';
    ctx.lineWidth = 3;
    for (let r = 240; r < 1800; r += 160) {
      ctx.beginPath();
      ctx.ellipse(w * 0.52, h * 0.5, r * 1.35, r * 0.85, 0.15, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Draw outer props FIRST so road barriers never clip weirdly
  for (const prop of track.props) {
    drawProp(ctx, prop);
  }

  // Road Outer Barrier Drop Shadow
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  traceTrackLoop(ctx, track);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.lineWidth = (track.halfWidth + track.barrierWidth + 16) * 2;
  ctx.stroke();

  // Outer Barrier Structural Wall
  traceTrackLoop(ctx, track);
  ctx.strokeStyle = theme.barrier;
  ctx.lineWidth = (track.halfWidth + track.barrierWidth + 5) * 2;
  ctx.stroke();

  // Shoulder Runoff Apron
  traceTrackLoop(ctx, track);
  ctx.strokeStyle = theme.shoulder;
  ctx.lineWidth = (track.halfWidth + track.shoulderWidth) * 2;
  ctx.stroke();

  // Glowing outer barrier rails
  const samples = track.samples;
  const drawSideRail = (side: number) => {
    const off = track.halfWidth + track.barrierWidth;
    ctx.strokeStyle = theme.barrierEdge;
    ctx.lineWidth = 5;
    ctx.globalAlpha = track.theme === 'Cyber City' ? 0.72 : 0.45;
    ctx.beginPath();
    samples.forEach((p, idx) => {
      const rx = p.x + p.nx * side * off;
      const ry = p.y + p.ny * side * off;
      if (idx === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  drawSideRail(-1);
  drawSideRail(1);

  // Alternating Apex Curbs on curved sections!
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    const isTurn = Math.abs(a.curvature) > 0.0014;
    if (!isTurn) continue;
    const curbSide = a.curvature > 0 ? 1 : -1;
    [-curbSide, curbSide].forEach((side) => {
      if (side === -curbSide && Math.abs(a.curvature) < 0.003) return;
      const inner = track.halfWidth - 6;
      const outer = track.halfWidth + 18;
      ctx.fillStyle = i % 2 === 0 ? theme.curbA : theme.curbB;
      ctx.beginPath();
      ctx.moveTo(a.x + a.nx * side * inner, a.y + a.ny * side * inner);
      ctx.lineTo(a.x + a.nx * side * outer, a.y + a.ny * side * outer);
      ctx.lineTo(b.x + b.nx * side * outer, b.y + b.ny * side * outer);
      ctx.lineTo(b.x + b.nx * side * inner, b.y + b.ny * side * inner);
      ctx.closePath();
      ctx.fill();
    });
  }

  // Main Asphalt Road Ribbon
  traceTrackLoop(ctx, track);
  ctx.strokeStyle = theme.road;
  ctx.lineWidth = track.trackWidth;
  ctx.stroke();

  // Subtle darker rubber racing groove along centerline
  traceTrackLoop(ctx, track);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.lineWidth = track.trackWidth * 0.44;
  ctx.stroke();

  // Asphalt micro-grain speckles along track ribbon
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = track.trackWidth - 18;
  ctx.setLineDash([4, 14]);
  traceTrackLoop(ctx, track);
  ctx.stroke();
  ctx.setLineDash([]);

  // Crisp edge lane paint lines
  [-1, 1].forEach((side) => {
    const off = track.halfWidth - 10;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    samples.forEach((p, idx) => {
      const rx = p.x + p.nx * side * off;
      const ry = p.y + p.ny * side * off;
      if (idx === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    });
    ctx.closePath();
    ctx.stroke();
  });

  // Dashed Centerline
  ctx.strokeStyle = track.theme === 'Cyber City' ? 'rgba(56, 189, 248, 0.34)' : 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 3;
  ctx.setLineDash([28, 32]);
  traceTrackLoop(ctx, track);
  ctx.stroke();
  ctx.setLineDash([]);

  // Corner warning chevrons outside sharpest hairpins
  for (let i = 0; i < samples.length; i += 6) {
    const s = samples[i];
    if (Math.abs(s.curvature) < 0.0038) continue;
    const outSide = s.curvature > 0 ? -1 : 1;
    const cx = s.x + s.nx * outSide * (track.halfWidth + 46);
    const cy = s.y + s.ny * outSide * (track.halfWidth + 46);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(s.ty, s.tx));
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-16, -9, 32, 18);
    ctx.strokeStyle = track.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-6, -5);
    ctx.lineTo(5, 0);
    ctx.lineTo(-6, 5);
    ctx.stroke();
    ctx.restore();
  }

  // Starting Grid Boxes (10 slots behind start line)
  const n = samples.length;
  for (let slot = 0; slot < 10; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const backIdx = (n - 2 - row * 2 + n) % n;
    const p = samples[backIdx];
    const lx = p.x + p.nx * col * Math.min(46, track.halfWidth * 0.44);
    const ly = p.y + p.ny * col * Math.min(46, track.halfWidth * 0.44);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(Math.atan2(p.ty, p.tx));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(10, -15);
    ctx.lineTo(24, -15);
    ctx.lineTo(24, 15);
    ctx.lineTo(10, 15);
    ctx.stroke();
    ctx.restore();
  }

  // Checkered Start / Finish Line & Gantry Arch
  const st = samples[0];
  ctx.save();
  ctx.translate(st.x, st.y);
  ctx.rotate(Math.atan2(st.ty, st.tx));
  const sq = 16;
  const rows = Math.floor(track.trackWidth / sq);
  for (let c = 0; c < 2; c++) {
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = (c + r) % 2 === 0 ? '#F8FAFC' : '#090D16';
      ctx.fillRect(-sq + c * sq, -track.halfWidth + r * sq, sq, sq);
    }
  }
  // Accent side towers for finish line
  ctx.fillStyle = track.accent;
  ctx.fillRect(-10, -track.halfWidth - 28, 20, 22);
  ctx.fillRect(-10, track.halfWidth + 6, 20, 22);
  ctx.restore();

  ctx.restore();
}

function drawProp(ctx: CanvasRenderingContext2D, p: TrackProp): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);

  switch (p.kind) {
    case 'tower': {
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(-p.w / 2 + 12, -p.h / 2 + 14, p.w, p.h);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.strokeStyle = p.accent ?? '#38BDF8';
      ctx.lineWidth = 3;
      ctx.strokeRect(-p.w / 2 + 4, -p.h / 2 + 4, p.w - 8, p.h - 8);
      // Rooftop HVAC & lit windows
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(-p.w * 0.25, -p.h * 0.25, p.w * 0.5, p.h * 0.5);
      ctx.fillStyle = p.accent ?? '#38BDF8';
      ctx.globalAlpha = 0.35;
      for (let rx = -p.w / 2 + 14; rx < p.w / 2 - 14; rx += 22) {
        ctx.fillRect(rx, -p.h / 2 + 12, 10, 4);
        ctx.fillRect(rx, p.h / 2 - 16, 10, 4);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'solar': {
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.accent ?? '#38BDF8';
      ctx.lineWidth = 2;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
      for (let x = -p.w / 2 + 20; x < p.w / 2; x += 20) {
        ctx.beginPath(); ctx.moveTo(x, -p.h / 2); ctx.lineTo(x, p.h / 2); ctx.stroke();
      }
      break;
    }
    case 'neon-tree': {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.arc(4, 5, p.w * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.accent ?? '#2DD4BF';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, p.w * 0.48, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      break;
    }
    case 'sticky': {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(-p.w / 2 + 6, -p.h / 2 + 8, p.w, p.h);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, 18);
      if (p.label) {
        ctx.fillStyle = '#1E293B';
        ctx.font = '800 18px "Outfit", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.label, 0, 8);
      }
      break;
    }
    case 'mug': {
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath(); ctx.arc(8, 10, p.w * 0.5, 0, Math.PI * 2); ctx.fill();
      // Handle
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(p.w * 0.46, 0, 14, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(0, 0, p.w * 0.48, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.accent ?? '#3B2314';
      ctx.beginPath(); ctx.arc(0, 0, p.w * 0.37, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(-6, -6, p.w * 0.24, 0.2, 1.8); ctx.stroke();
      break;
    }
    case 'pencil': {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(-p.w / 2 + 4, -p.h / 2 + 6, p.w, p.h);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w - 30, p.h);
      ctx.fillStyle = '#F5DEB3';
      ctx.beginPath();
      ctx.moveTo(p.w / 2 - 30, -p.h / 2);
      ctx.lineTo(p.w / 2, 0);
      ctx.lineTo(p.w / 2 - 30, p.h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.moveTo(p.w / 2 - 9, -p.h * 0.16);
      ctx.lineTo(p.w / 2, 0);
      ctx.lineTo(p.w / 2 - 9, p.h * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = p.accent ?? '#F472B6';
      ctx.fillRect(-p.w / 2 - 14, -p.h / 2, 14, p.h);
      break;
    }
    case 'ruler': {
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(-p.w / 2 + 8, -p.h / 2 + 10, p.w, p.h);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 8); ctx.fill();
      ctx.strokeStyle = p.accent ?? '#713F12';
      ctx.lineWidth = 3;
      ctx.stroke();
      for (let x = -p.w / 2 + 22; x < p.w / 2 - 18; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, -p.h / 2);
        ctx.lineTo(x, -p.h / 2 + (Math.round(x) % 48 === 0 ? 22 : 13));
        ctx.stroke();
      }
      if (p.label) {
        ctx.fillStyle = '#422006';
        ctx.font = '800 18px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.label, 0, 12);
      }
      break;
    }
    case 'keycap': {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.roundRect(-p.w / 2 + 5, -p.h / 2 + 6, p.w, p.h, 10); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 10); ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.beginPath(); ctx.roundRect(-p.w * 0.39, -p.h * 0.42, p.w * 0.78, p.h * 0.74, 7); ctx.fill();
      if (p.label) {
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '800 20px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.label, 0, -2);
      }
      break;
    }
    case 'eraser': {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.roundRect(-p.w / 2 + 4, -p.h / 2 + 6, p.w, p.h, 8); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.roundRect(-p.w / 2, -p.h / 2, p.w * 0.65, p.h, 6); ctx.fill();
      ctx.fillStyle = p.accent ?? '#E2E8F0';
      ctx.beginPath(); ctx.roundRect(p.w * 0.08, -p.h / 2, p.w * 0.42, p.h, 6); ctx.fill();
      break;
    }
    case 'clip': {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, p.h / 2);
      ctx.stroke();
      break;
    }
    case 'mesa': {
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath(); ctx.ellipse(14, 16, p.w * 0.5, p.h * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.ellipse(0, 0, p.w * 0.5, p.h * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.accent ?? '#C4683E';
      ctx.beginPath(); ctx.ellipse(-6, -6, p.w * 0.34, p.h * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'boulder': {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(5, 6, p.w * 0.48, p.h * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.ellipse(0, 0, p.w * 0.48, p.h * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.accent ?? '#A96140';
      ctx.beginPath(); ctx.ellipse(-6, -5, p.w * 0.25, p.h * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'cactus': {
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath(); ctx.arc(4, 5, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-11, 2, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(11, -3, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.accent ?? '#34D399';
      ctx.beginPath(); ctx.arc(-2, -2, 4, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'oasis': {
      ctx.fillStyle = '#0369A1';
      ctx.beginPath(); ctx.ellipse(0, 0, p.w * 0.5, p.h * 0.46, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.ellipse(-4, -3, p.w * 0.38, p.h * 0.34, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.accent ?? '#15803D';
      ctx.beginPath(); ctx.arc(p.w * 0.42, -p.h * 0.25, 16, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-p.w * 0.38, p.h * 0.24, 13, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'tires': {
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 6); ctx.fill();
      ctx.fillStyle = p.accent ?? '#1E293B';
      ctx.beginPath(); ctx.arc(-7, 0, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(7, 0, 5.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default:
      break;
  }

  ctx.restore();
}
