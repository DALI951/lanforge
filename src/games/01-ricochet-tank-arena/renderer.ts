import { traceBounceBeam } from './physics';
import {
  CRATE_RADIUS,
  MINE_RADIUS,
  TANK_RADIUS,
  WALL_HALF_T,
  WEAPON_META,
  type CrateWeaponId,
  type EmpWave,
  type LaserBeamTrace,
  type MazeData,
  type RoundZoneState,
  type SimEvent,
  type Vec2,
  type WeaponId
} from './types';

export interface RenderTank {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  team: 'A' | 'B' | 'FFA';
  x: number;
  y: number;
  hullAngle: number;
  turretAngle: number;
  alive: boolean;
  shield: boolean;
  stunned: boolean;
  dashing: boolean;
  hasRc: boolean;
  weapon: WeaponId;
  ammo: number;
  dashReadyPct: number;
  recoil: number;
  zoneExposure: number;
  streak: number;
}

export interface RenderProjectile {
  id: number;
  kind: 'shell' | 'mini' | 'spread' | 'homing' | 'rc';
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bounces: number;
  maxBounces: number;
  radius: number;
}

export interface RenderMine {
  id: number;
  color: string;
  x: number;
  y: number;
  armed: boolean;
}

export interface RenderCrate {
  id: number;
  weapon: CrateWeaponId;
  x: number;
  y: number;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  additive: boolean;
  drag: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

interface FloatText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface TreadMark {
  x: number;
  y: number;
  angle: number;
  alpha: number;
}

const MAX_PARTICLES = 250;
const MAX_TREADS = 110;

export class TankArenaRenderer {
  private particles: Particle[] = [];
  private particleCursor = 0;
  private shockwaves: Shockwave[] = [];
  private lasers: LaserBeamTrace[] = [];
  private empWaves: EmpWave[] = [];
  private floatTexts: FloatText[] = [];
  private treads: TreadMark[] = [];
  private treadCursor = 0;
  private lastTreadPos = new Map<string, Vec2>();
  private nextFxId = 1;

  // Offscreen static maze cache for blazing 120Hz+ rendering
  private staticCanvas: HTMLCanvasElement | null = null;
  private cachedMazeId = -1;
  private cachedScale = -1;

  shakeMag = 0;
  flashAlpha = 0;
  time = 0;

  constructor() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 2,
        color: '#38BDF8',
        additive: true,
        drag: 0.94
      });
    }
  }

  resetFx(): void {
    for (const p of this.particles) p.active = false;
    this.shockwaves = [];
    this.lasers = [];
    this.empWaves = [];
    this.floatTexts = [];
    this.treads = [];
    this.lastTreadPos.clear();
    this.shakeMag = 0;
    this.flashAlpha = 0;
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    maxLife: number,
    additive = true,
    drag = 0.93
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.color = color;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.additive = additive;
    p.drag = drag;
  }

  private spawnFloatText(x: number, y: number, text: string, color: string, scale = 1): void {
    if (this.floatTexts.length > 14) this.floatTexts.shift();
    this.floatTexts.push({
      x,
      y,
      vy: -36,
      text,
      color,
      life: 1.05,
      maxLife: 1.05,
      scale
    });
  }

  handleEvent(ev: SimEvent): void {
    switch (ev.kind) {
      case 'shot': {
        for (let i = 0; i < (ev.weapon === 'gatling' ? 4 : 9); i++) {
          const sp = ev.angle + (Math.random() - 0.5) * 0.85;
          const spd = 70 + Math.random() * 190;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(sp) * spd,
            Math.sin(sp) * spd,
            2 + Math.random() * 2.5,
            i % 2 === 0 ? '#FEF08A' : ev.color,
            0.16 + Math.random() * 0.14,
            true,
            0.88
          );
        }
        this.shakeMag = Math.max(this.shakeMag, ev.weapon === 'rail' ? 7 : ev.weapon === 'gatling' ? 1.5 : 3.2);
        break;
      }
      case 'bounce': {
        const baseAngle = Math.atan2(ev.ny, ev.nx);
        const count = Math.min(12, 6 + ev.bounces * 2);
        for (let i = 0; i < count; i++) {
          const ang = baseAngle + (Math.random() - 0.5) * 1.45;
          const spd = 65 + Math.random() * 210;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            1.8 + Math.random() * 2.2,
            i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FEF08A' : ev.color,
            0.18 + Math.random() * 0.22,
            true,
            0.9
          );
        }
        if (this.shockwaves.length > 28) this.shockwaves.shift();
        this.shockwaves.push({
          x: ev.x,
          y: ev.y,
          radius: 3,
          maxRadius: 16 + ev.bounces * 4,
          color: ev.bounces >= 2 ? '#FEF08A' : ev.color,
          life: 0.22,
          maxLife: 0.22,
          lineWidth: 2
        });
        break;
      }
      case 'explode': {
        const n = Math.min(34, Math.round(18 * ev.size));
        for (let i = 0; i < n; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (55 + Math.random() * 270) * ev.size * 0.85;
          const palette = ['#FFFFFF', '#FEF08A', '#FB923C', ev.color, '#F43F5E'];
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            2.2 + Math.random() * 3.8 * Math.min(1.4, ev.size),
            palette[i % palette.length],
            0.28 + Math.random() * 0.36,
            true,
            0.91
          );
        }
        // Subtle dark smoke puffs
        if (ev.size >= 0.9) {
          for (let i = 0; i < 6; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 20 + Math.random() * 65;
            this.spawnParticle(
              ev.x,
              ev.y,
              Math.cos(ang) * spd,
              Math.sin(ang) * spd,
              8 + Math.random() * 8,
              'rgba(148,163,184,0.28)',
              0.55 + Math.random() * 0.35,
              false,
              0.94
            );
          }
        }
        if (this.shockwaves.length > 28) this.shockwaves.shift();
        this.shockwaves.push({
          x: ev.x,
          y: ev.y,
          radius: 4,
          maxRadius: 36 * ev.size,
          color: ev.color,
          life: 0.32,
          maxLife: 0.32,
          lineWidth: Math.max(2, 3.2 * ev.size)
        });
        this.shakeMag = Math.max(this.shakeMag, 8.5 * ev.size);
        if (ev.size >= 1.4) this.flashAlpha = Math.max(this.flashAlpha, 0.14);
        break;
      }
      case 'pickup': {
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * 115,
            Math.sin(ang) * 115,
            2.6,
            ev.color,
            0.35,
            true,
            0.9
          );
        }
        this.spawnFloatText(ev.x, ev.y - 18, WEAPON_META[ev.weapon].shortLabel, ev.color, 0.95);
        break;
      }
      case 'shield-hit': {
        this.shockwaves.push({
          x: ev.x,
          y: ev.y,
          radius: TANK_RADIUS,
          maxRadius: 48,
          color: ev.color,
          life: 0.36,
          maxLife: 0.36,
          lineWidth: 3.5
        });
        this.spawnFloatText(ev.x, ev.y - 22, 'BLOCKED!', '#34D399', 1.0);
        break;
      }
      case 'dash': {
        for (let i = 0; i < 10; i++) {
          const ang = ev.angle + Math.PI + (Math.random() - 0.5) * 0.9;
          const spd = 60 + Math.random() * 140;
          this.spawnParticle(ev.x, ev.y, Math.cos(ang) * spd, Math.sin(ang) * spd, 2.8, ev.color, 0.24, true, 0.89);
        }
        break;
      }
      case 'laser': {
        if (this.lasers.length > 12) this.lasers.shift();
        this.lasers.push({
          id: this.nextFxId++,
          ownerId: ev.ownerId,
          color: ev.color,
          points: ev.points,
          life: 0.36,
          maxLife: 0.36
        });
        this.shakeMag = Math.max(this.shakeMag, 8);
        this.flashAlpha = Math.max(this.flashAlpha, 0.11);
        break;
      }
      case 'emp': {
        if (this.empWaves.length > 8) this.empWaves.shift();
        this.empWaves.push({
          id: this.nextFxId++,
          x: ev.x,
          y: ev.y,
          radius: 8,
          maxRadius: ev.maxRadius,
          color: ev.color,
          life: 0.45,
          maxLife: 0.45
        });
        this.shakeMag = Math.max(this.shakeMag, 6);
        this.spawnFloatText(ev.x, ev.y - 22, 'EMP!', ev.color, 1.15);
        break;
      }
      case 'kill': {
        if (ev.item.bounces >= 1 && !ev.item.selfKill && !ev.item.zoneKill) {
          this.spawnFloatText(
            ev.x,
            ev.y - 26,
            `BANK ×${ev.item.bounces}!`,
            '#FACC15',
            1.28
          );
        } else if (ev.item.selfKill) {
          this.spawnFloatText(ev.x, ev.y - 24, 'SELF-KO!', '#FB923C', 1.05);
        }
        break;
      }
      case 'zone-tick': {
        for (let i = 0; i < 6; i++) {
          const ang = Math.random() * Math.PI * 2;
          this.spawnParticle(ev.x, ev.y, Math.cos(ang) * 90, Math.sin(ang) * 90, 2.2, '#F43F5E', 0.22, true, 0.9);
        }
        break;
      }
      case 'round-start': {
        this.treads = [];
        this.lastTreadPos.clear();
        break;
      }
      default:
        break;
    }
  }

  update(dt: number, tanks: RenderTank[]): void {
    this.time += dt;
    this.shakeMag *= Math.pow(0.002, dt);
    if (this.shakeMag < 0.2) this.shakeMag = 0;
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 0.9);

    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp;
      p.vy *= damp;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      s.radius = s.maxRadius * (1 - Math.pow(1 - prog, 3));
    }

    for (let i = this.lasers.length - 1; i >= 0; i--) {
      this.lasers[i].life -= dt;
      if (this.lasers[i].life <= 0) this.lasers.splice(i, 1);
    }

    for (let i = this.empWaves.length - 1; i >= 0; i--) {
      const w = this.empWaves[i];
      w.life -= dt;
      if (w.life <= 0) {
        this.empWaves.splice(i, 1);
        continue;
      }
      const prog = 1 - w.life / w.maxLife;
      w.radius = w.maxRadius * (1 - Math.pow(1 - prog, 2.4));
    }

    for (let i = this.floatTexts.length - 1; i >= 0; i--) {
      const f = this.floatTexts[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.floatTexts.splice(i, 1);
        continue;
      }
      f.y += f.vy * dt;
      f.vy *= Math.pow(0.25, dt);
    }

    // Record crisp caterpillar tread decals when tanks move
    for (const t of tanks) {
      if (!t.alive) {
        this.lastTreadPos.delete(t.id);
        continue;
      }
      const prev = this.lastTreadPos.get(t.id);
      if (!prev) {
        this.lastTreadPos.set(t.id, { x: t.x, y: t.y });
        continue;
      }
      if (Math.hypot(t.x - prev.x, t.y - prev.y) > 10) {
        if (this.treads.length < MAX_TREADS) {
          this.treads.push({ x: t.x, y: t.y, angle: t.hullAngle, alpha: 0.28 });
        } else {
          this.treads[this.treadCursor] = { x: t.x, y: t.y, angle: t.hullAngle, alpha: 0.28 };
          this.treadCursor = (this.treadCursor + 1) % MAX_TREADS;
        }
        prev.x = t.x;
        prev.y = t.y;
      }
    }
    for (const tr of this.treads) {
      tr.alpha = Math.max(0, tr.alpha - dt * 0.032);
    }
  }

  private ensureStaticMazeCache(maze: MazeData, scale: number): void {
    const roundedScale = Math.max(0.5, Math.min(1.75, Math.round(scale * 4) / 4));
    if (this.staticCanvas && this.cachedMazeId === maze.mazeId && this.cachedScale === roundedScale) {
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((maze.width + 24) * roundedScale);
    canvas.height = Math.ceil((maze.height + 24) * roundedScale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(roundedScale, roundedScale);
    ctx.translate(12, 12);

    // 1) Deep obsidian blueprint floor
    const floorGrad = ctx.createRadialGradient(
      maze.width * 0.5,
      maze.height * 0.45,
      40,
      maze.width * 0.5,
      maze.height * 0.5,
      Math.max(maze.width, maze.height) * 0.72
    );
    floorGrad.addColorStop(0, '#0C172B');
    floorGrad.addColorStop(1, '#060C16');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, 0, maze.width, maze.height);

    // 2) Fine tactical drafting grid lines
    const sub = maze.cellSize / 4;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= maze.width; x += sub) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, maze.height);
    }
    for (let y = 0; y <= maze.height; y += sub) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(maze.width, y + 0.5);
    }
    ctx.stroke();

    // Major cell grid lines & junction crosshairs
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.beginPath();
    for (let c = 0; c <= maze.cols; c++) {
      const x = c * maze.cellSize + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, maze.height);
    }
    for (let r = 0; r <= maze.rows; r++) {
      const y = r * maze.cellSize + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(maze.width, y);
    }
    ctx.stroke();

    // Subtle cell center crosshair ticks & sector IDs
    ctx.fillStyle = 'rgba(136, 152, 182, 0.14)';
    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let r = 0; r < maze.rows; r++) {
      for (let c = 0; c < maze.cols; c++) {
        const cx = (c + 0.5) * maze.cellSize;
        const cy = (r + 0.5) * maze.cellSize;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.11)';
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy);
        ctx.lineTo(cx + 4, cy);
        ctx.moveTo(cx, cy - 4);
        ctx.lineTo(cx, cy + 4);
        ctx.stroke();
        if ((r + c) % 2 === 0) {
          ctx.fillText(`${String.fromCharCode(65 + r)}${c + 1}`, cx, cy - 30);
        }
      }
    }

    // 3) Cast floor shadow underneath every steel wall segment
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = WALL_HALF_T * 2 + 4;
    ctx.beginPath();
    for (const s of maze.segments) {
      ctx.moveTo(s.x1 + 3, s.y1 + 5);
      ctx.lineTo(s.x2 + 3, s.y2 + 5);
    }
    ctx.stroke();

    // 4) Soft cyan rim glow behind steel walls
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = WALL_HALF_T * 2 + 5;
    ctx.beginPath();
    for (const s of maze.segments) {
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
    }
    ctx.stroke();

    // 5) Dark brushed-steel outer wall casing
    ctx.strokeStyle = '#1E3454';
    ctx.lineWidth = WALL_HALF_T * 2;
    ctx.beginPath();
    for (const s of maze.segments) {
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
    }
    ctx.stroke();

    // 6) Elevated inner steel bevel core
    ctx.strokeStyle = '#2B4A73';
    ctx.lineWidth = WALL_HALF_T * 1.15;
    ctx.beginPath();
    for (const s of maze.segments) {
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
    }
    ctx.stroke();

    // 7) Crisp cyan neon top edge highlight (brighter on perimeter borders!)
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const s of maze.segments) {
      if (s.isBorder) continue;
      ctx.moveTo(s.x1, s.y1 - 0.5);
      ctx.lineTo(s.x2, s.y2 - 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (const s of maze.segments) {
      if (!s.isBorder) continue;
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
    }
    ctx.stroke();

    // 8) Corner steel rivets on grid intersections touched by walls
    ctx.fillStyle = '#0B1629';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.7)';
    ctx.lineWidth = 1.2;
    for (let r = 0; r <= maze.rows; r++) {
      for (let c = 0; c <= maze.cols; c++) {
        const hasH =
          (c < maze.cols && maze.hWalls[r * maze.cols + c] === 1) ||
          (c > 0 && maze.hWalls[r * maze.cols + (c - 1)] === 1);
        const hasV =
          (r < maze.rows && maze.vWalls[r * (maze.cols + 1) + c] === 1) ||
          (r > 0 && maze.vWalls[(r - 1) * (maze.cols + 1) + c] === 1);
        if (hasH && hasV) {
          const x = c * maze.cellSize;
          const y = r * maze.cellSize;
          ctx.beginPath();
          ctx.arc(x, y, WALL_HALF_T * 0.92, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    this.staticCanvas = canvas;
    this.cachedMazeId = maze.mazeId;
    this.cachedScale = roundedScale;
  }

  render(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    dpr: number,
    maze: MazeData,
    tanks: RenderTank[],
    projectiles: RenderProjectile[],
    mines: RenderMine[],
    crates: RenderCrate[],
    zone: RoundZoneState,
    localPlayerId: string,
    maxBounces: number,
    reducedMotion: boolean
  ): { scale: number; offsetX: number; offsetY: number } {
    // Clear deep obsidian background
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#050912';
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle outer ambient radial glow
    const bg = ctx.createRadialGradient(viewW * 0.5, viewH * 0.48, 30, viewW * 0.5, viewH * 0.5, Math.max(viewW, viewH) * 0.6);
    bg.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    bg.addColorStop(1, 'rgba(5, 9, 18, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, viewW, viewH);

    // Fit maze cleanly inside viewport with generous breathing padding
    const padX = 28;
    const padY = 24;
    const scale = Math.min((viewW - padX * 2) / maze.width, (viewH - padY * 2) / maze.height);
    const drawW = maze.width * scale;
    const drawH = maze.height * scale;
    let offsetX = (viewW - drawW) * 0.5;
    let offsetY = (viewH - drawH) * 0.5;

    if (!reducedMotion && this.shakeMag > 0.2) {
      offsetX += (Math.random() - 0.5) * this.shakeMag * 2;
      offsetY += (Math.random() - 0.5) * this.shakeMag * 2;
    }

    this.ensureStaticMazeCache(maze, scale * dpr);

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // Draw cached steel maze + floor
    if (this.staticCanvas) {
      ctx.drawImage(this.staticCanvas, -12, -12, maze.width + 24, maze.height + 24);
    }

    // Tread marks layer
    for (const tr of this.treads) {
      if (tr.alpha <= 0.01) continue;
      ctx.save();
      ctx.translate(tr.x, tr.y);
      ctx.rotate(tr.angle);
      ctx.fillStyle = `rgba(56, 189, 248, ${tr.alpha * 0.35})`;
      ctx.fillRect(-3, -11, 6, 4);
      ctx.fillRect(-3, 7, 6, 4);
      ctx.restore();
    }

    // Local Player Laser Aim Preview (full multi-bounce dotted beam for Rail Laser!)
    const me = tanks.find((t) => t.id === localPlayerId && t.alive);
    if (me && !me.hasRc) {
      const mx = me.x + Math.cos(me.turretAngle) * (TANK_RADIUS + 6);
      const my = me.y + Math.sin(me.turretAngle) * (TANK_RADIUS + 6);
      if (me.weapon === 'rail') {
        const pts = traceBounceBeam(maze, mx, my, me.turretAngle, maxBounces, 2200);
        this.drawLaserPreview(ctx, pts, WEAPON_META.rail.color);
      } else if (me.weapon === 'standard' || me.weapon === 'spread' || me.weapon === 'homing') {
        const pts = traceBounceBeam(maze, mx, my, me.turretAngle, Math.min(1, maxBounces), 260);
        this.drawSubtleSight(ctx, pts, me.color);
      }
    }

    // Proximity Mines
    for (const m of mines) {
      this.drawMine(ctx, m);
    }

    // Weapon Power-Up Crates
    for (const c of crates) {
      this.drawCrate(ctx, c);
    }

    // RC Guided Shell Antenna Tether
    for (const t of tanks) {
      if (!t.alive || !t.hasRc) continue;
      const rc = projectiles.find((p) => p.kind === 'rc');
      if (rc) {
        ctx.save();
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 6]);
        ctx.lineDashOffset = -this.time * 48;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(rc.x, rc.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Tanks
    for (const t of tanks) {
      if (!t.alive) continue;
      this.drawTank(ctx, t, t.id === localPlayerId);
    }

    // Projectiles (additive plasma glow)
    for (const p of projectiles) {
      this.drawProjectile(ctx, p);
    }

    // Rail Laser afterglow beams
    for (const l of this.lasers) {
      this.drawLaserBeam(ctx, l);
    }

    // EMP expanding waves
    for (const w of this.empWaves) {
      const a = Math.max(0, w.life / w.maxLife);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(129, 140, 248, ${a * 0.9})`;
      ctx.lineWidth = 6 * a + 1.5;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(224, 231, 255, ${a * 0.65})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius * 0.88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Shockwave rings
    for (const s of this.shockwaves) {
      const a = Math.max(0, s.life / s.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.lineWidth * a;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Pooled particle ring buffer (batched by blend mode to avoid per-particle save/restore)
    ctx.save();
    for (const p of this.particles) {
      if (!p.active || p.additive) continue;
      const a = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      if (!p.active || !p.additive) continue;
      const a = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Sudden-Death Electrified Red Zone Overlay
    if (zone.enabled && zone.active) {
      this.drawSuddenDeathZone(ctx, maze, zone);
    }

    // Floating combat callouts ("BANK ×2!", "BLOCKED!", "EMP!")
    for (const f of this.floatTexts) {
      const a = Math.min(1, (f.life / f.maxLife) * 1.6);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${Math.round(13 * f.scale)}px "Outfit", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(5, 9, 18, 0.9)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }

    // Subtle impact screen flash
    if (!reducedMotion && this.flashAlpha > 0.005) {
      ctx.restore();
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = `rgba(186, 230, 253, ${this.flashAlpha})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    ctx.restore();
    return { scale, offsetX, offsetY };
  }

  private drawLaserPreview(ctx: CanvasRenderingContext2D, pts: Vec2[], color: string): void {
    if (pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.68;
    ctx.lineWidth = 1.9;
    ctx.setLineDash([7, 7]);
    ctx.lineDashOffset = -this.time * 42;
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    // Small diamond markers at bounce reflection points
    ctx.setLineDash([]);
    ctx.fillStyle = '#E0F2FE';
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.save();
      ctx.translate(pts[i].x, pts[i].y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawSubtleSight(ctx: CanvasRenderingContext2D, pts: Vec2[], color: string): void {
    if (pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.stroke();
    ctx.restore();
  }

  private drawLaserBeam(ctx: CanvasRenderingContext2D, l: LaserBeamTrace): void {
    if (l.points.length < 2) return;
    const a = Math.max(0, l.life / l.maxLife);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeStyle = l.color;
    ctx.globalAlpha = a * 0.55;
    ctx.lineWidth = 14 * a + 2;
    ctx.beginPath();
    l.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.globalAlpha = a * 0.95;
    ctx.lineWidth = 4.2 * a + 0.8;
    ctx.stroke();
    ctx.restore();
  }

  private drawMine(ctx: CanvasRenderingContext2D, m: RenderMine): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (m.armed ? 10 : 3.5));
    ctx.save();
    ctx.translate(m.x, m.y);

    if (m.armed) {
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.14 + pulse * 0.16})`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.globalAlpha = m.armed ? 0.65 : 0.92;
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = m.armed ? '#F43F5E' : m.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, MINE_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Corner prongs
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (MINE_RADIUS - 2), Math.sin(a) * (MINE_RADIUS - 2));
      ctx.lineTo(Math.cos(a) * (MINE_RADIUS + 3), Math.sin(a) * (MINE_RADIUS + 3));
      ctx.stroke();
    }

    ctx.fillStyle = m.armed ? (pulse > 0.55 ? '#FFFFFF' : '#F43F5E') : '#FACC15';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawCrate(ctx: CanvasRenderingContext2D, c: RenderCrate): void {
    const meta = WEAPON_META[c.weapon];
    const bob = Math.sin(this.time * 3.5 + c.id) * 2.2;
    ctx.save();
    ctx.translate(c.x, c.y + bob);

    // Ambient glow halo
    const g = ctx.createRadialGradient(0, 0, 3, 0, 0, CRATE_RADIUS * 1.9);
    g.addColorStop(0, meta.glow);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, CRATE_RADIUS * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Rotating corner brackets
    ctx.save();
    ctx.rotate(this.time * 0.9);
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.6;
    const br = CRATE_RADIUS + 4;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(br - 4, -br);
      ctx.lineTo(br, -br);
      ctx.lineTo(br, -br + 4);
      ctx.stroke();
    }
    ctx.restore();

    // Dark bevelled crate box
    ctx.fillStyle = '#0D1729';
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-CRATE_RADIUS + 1, -CRATE_RADIUS + 1, (CRATE_RADIUS - 1) * 2, (CRATE_RADIUS - 1) * 2, 5);
    ctx.fill();
    ctx.stroke();

    // Crisp weapon icon glyph inside crate
    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = meta.color;
    ctx.lineWidth = 2;
    if (c.weapon === 'spread') {
      [-0.45, 0, 0.45].forEach((a) => {
        ctx.beginPath();
        ctx.arc(Math.cos(a - Math.PI / 2) * 5, Math.sin(a - Math.PI / 2) * 5 + 3, 2.4, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (c.weapon === 'rail') {
      ctx.strokeStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(-7, 6); ctx.lineTo(0, -1); ctx.lineTo(7, -6);
      ctx.stroke();
      ctx.fillStyle = meta.color;
      ctx.beginPath(); ctx.arc(0, -1, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (c.weapon === 'homing') {
      ctx.beginPath();
      ctx.moveTo(0, -7); ctx.lineTo(6, 5); ctx.lineTo(0, 2); ctx.lineTo(-6, 5);
      ctx.closePath();
      ctx.fill();
    } else if (c.weapon === 'mine') {
      ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(0, 0, 2, 0, Math.PI * 2); ctx.fill();
    } else if (c.weapon === 'shield') {
      ctx.strokeStyle = meta.color;
      ctx.beginPath();
      ctx.moveTo(0, -7); ctx.lineTo(6, -3); ctx.lineTo(5, 3); ctx.lineTo(0, 7); ctx.lineTo(-5, 3); ctx.lineTo(-6, -3);
      ctx.closePath();
      ctx.stroke();
    } else if (c.weapon === 'gatling') {
      [-4, 0, 4].forEach((ox) => {
        ctx.fillRect(ox - 1.2, -6, 2.4, 12);
      });
    } else if (c.weapon === 'emp') {
      ctx.strokeStyle = meta.color;
      ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 7.2, 0, Math.PI * 2); ctx.stroke();
    } else {
      // RC shell
      ctx.strokeStyle = meta.color;
      ctx.beginPath(); ctx.arc(0, 1, 5.5, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 2, 2.8, 0, Math.PI * 2); ctx.fill();
    }

    ctx.restore();
  }

  private drawTank(ctx: CanvasRenderingContext2D, t: RenderTank, isLocal: boolean): void {
    ctx.save();
    ctx.translate(t.x, t.y);

    // Subtle local player ground locator ring + live dash cooldown arc
    if (isLocal) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, TANK_RADIUS + 7, 0, Math.PI * 2);
      ctx.stroke();

      if (t.dashReadyPct < 100) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, TANK_RADIUS + 7, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * t.dashReadyPct) / 100);
        ctx.stroke();
      }
    }

    // Team ring accent in TDM
    if (t.team !== 'FFA') {
      ctx.strokeStyle = t.team === 'A' ? 'rgba(56,189,248,0.42)' : 'rgba(244,63,94,0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, TANK_RADIUS + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hull & Treads
    ctx.save();
    ctx.rotate(t.hullAngle);

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.roundRect(-14 + 2, -13 + 3.5, 28, 26, 5);
    ctx.fill();

    // Treads
    ctx.fillStyle = '#0A101D';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-15, -14.5, 30, 7, 2.5);
    ctx.roundRect(-15, 7.5, 30, 7, 2.5);
    ctx.fill();
    ctx.stroke();

    // Bevelled tank hull body
    const hullGrad = ctx.createLinearGradient(-13, -10, 13, 10);
    hullGrad.addColorStop(0, t.color);
    hullGrad.addColorStop(1, '#0F172A');
    ctx.fillStyle = t.dashing ? '#FFFFFF' : hullGrad;
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(-13, -9.5, 26, 19, 4.5);
    ctx.fill();
    ctx.stroke();

    // Front visor stripe
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fillRect(8.5, -5.5, 2.6, 11);
    ctx.restore();

    // Independent Turret & Weapon Barrel
    ctx.save();
    ctx.rotate(t.turretAngle);
    const kick = -t.recoil * 5.2;

    if (t.weapon === 'rail') {
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = WEAPON_META.rail.color;
      ctx.lineWidth = 1.8;
      ctx.fillRect(3 + kick, -5, 22, 3.2);
      ctx.fillRect(3 + kick, 1.8, 22, 3.2);
      ctx.strokeRect(3 + kick, -5, 22, 3.2);
      ctx.strokeRect(3 + kick, 1.8, 22, 3.2);
    } else if (t.weapon === 'spread') {
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = WEAPON_META.spread.color;
      ctx.lineWidth = 1.4;
      [-0.2, 0, 0.2].forEach((a) => {
        ctx.save();
        ctx.rotate(a);
        ctx.fillRect(4 + kick, -2.2, 16, 4.4);
        ctx.strokeRect(4 + kick, -2.2, 16, 4.4);
        ctx.restore();
      });
    } else if (t.weapon === 'gatling') {
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = WEAPON_META.gatling.color;
      ctx.lineWidth = 1.2;
      ctx.fillRect(4 + kick, -4.5, 19, 9);
      ctx.strokeRect(4 + kick, -4.5, 19, 9);
    } else if (t.weapon === 'homing' || t.weapon === 'rc') {
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = WEAPON_META[t.weapon].color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(2 + kick, -5.5, 17, 11, 2.5);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(4 + kick, -3.4, 18.5, 6.8, 2);
      ctx.fill();
      ctx.stroke();
    }

    // Turret dome cap
    ctx.fillStyle = t.zoneExposure > 0.1 ? '#F43F5E' : t.color;
    ctx.strokeStyle = '#060B14';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 8.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.arc(-2, -2, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Active Shield Dome Hex-Ring
    if (t.shield) {
      const shimmer = 0.55 + 0.35 * Math.sin(this.time * 8);
      ctx.save();
      ctx.rotate(this.time * 1.1);
      ctx.strokeStyle = `rgba(52, 211, 153, ${shimmer})`;
      ctx.fillStyle = `rgba(52, 211, 153, ${shimmer * 0.18})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = TANK_RADIUS + 8;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // EMP Stun crackle
    if (t.stunned) {
      ctx.save();
      ctx.strokeStyle = '#A5B4FC';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = this.time * 9 + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, TANK_RADIUS + 4, a, a + 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Crisp overhead player tag
    ctx.font = '700 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const tag = t.streak >= 3 ? `★ ${t.name}` : t.name;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(5, 9, 18, 0.88)';
    ctx.strokeText(tag, 0, -(TANK_RADIUS + 9));
    ctx.fillStyle = isLocal ? '#FFFFFF' : '#DCE7F8';
    ctx.fillText(tag, 0, -(TANK_RADIUS + 9));

    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, p: RenderProjectile): void {
    const spd = Math.hypot(p.vx, p.vy);
    const nx = spd > 1 ? p.vx / spd : 1;
    const ny = spd > 1 ? p.vy / spd : 0;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Glowing velocity tail
    const tailLen = p.kind === 'homing' || p.kind === 'rc' ? 24 : 15;
    const grad = ctx.createLinearGradient(p.x, p.y, p.x - nx * tailLen, p.y - ny * tailLen);
    grad.addColorStop(0, p.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = p.radius * 1.9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - nx * tailLen, p.y - ny * tailLen);
    ctx.stroke();

    // Armed self-damage warning ring once bounce >= 1!
    if (p.bounces >= 1) {
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 3.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Main core
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * 1.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * 0.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSuddenDeathZone(ctx: CanvasRenderingContext2D, maze: MazeData, zone: RoundZoneState): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 12);
    ctx.save();
    ctx.fillStyle = `rgba(225, 29, 72, ${0.18 + pulse * 0.08})`;
    ctx.beginPath();
    ctx.rect(0, 0, maze.width, maze.height);
    ctx.rect(zone.minX, zone.minY, Math.max(0, zone.maxX - zone.minX), Math.max(0, zone.maxY - zone.minY));
    ctx.fill('evenodd');

    ctx.strokeStyle = pulse > 0.5 ? '#FB7185' : '#F43F5E';
    ctx.lineWidth = 3;
    ctx.strokeRect(zone.minX, zone.minY, Math.max(0, zone.maxX - zone.minX), Math.max(0, zone.maxY - zone.minY));
    ctx.restore();
  }
}
