import { COURSE_PALETTES } from './courses';
import { getMovingWalls, getWindmillBlades, simulateAimPreview } from './physics';
import {
  BALL_RADIUS,
  POWERUP_META,
  WORLD_H,
  WORLD_W,
  type ActiveGluePatch,
  type ActivePowerUpOrb,
  type AimState,
  type BallState,
  type GhostSample,
  type HoleDefinition,
  type PlayerMeta,
  type SimEvent,
  type VisualState
} from './types';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function createVisualState(): VisualState {
  return {
    particles: [],
    floaters: [],
    bumperFlash: new Map(),
    shakeMag: 0,
    banner: null
  };
}

export function ingestSimEvents(vs: VisualState, events: SimEvent[], hole: HoleDefinition): void {
  for (const ev of events) {
    if (ev.kind === 'putt') {
      spawnBurst(vs, ev.x, ev.y, 7, '#CCFBF1', 80 + (ev.intensity ?? 0.5) * 100, 0.35, 'circle');
    } else if (ev.kind === 'wall') {
      spawnBurst(vs, ev.x, ev.y, 5, '#7DD3FC', 90 + (ev.intensity ?? 0.5) * 90, 0.28, 'circle');
    } else if (ev.kind === 'bumper') {
      const col = ev.color ?? '#FACC15';
      spawnBurst(vs, ev.x, ev.y, 12, col, 170, 0.42, 'circle');
      vs.particles.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, size: 12, life: 0.32, maxLife: 0.32, color: col, shape: 'ring' });
      vs.shakeMag = Math.max(vs.shakeMag, 4 * (ev.intensity ?? 0.8));
      for (const bp of hole.bumpers) {
        if (Math.hypot(bp.x - ev.x, bp.y - ev.y) < bp.r + 16) {
          vs.bumperFlash.set(`${bp.x},${bp.y}`, 1.0);
        }
      }
    } else if (ev.kind === 'clack') {
      spawnBurst(vs, ev.x, ev.y, 11, '#FDE047', 190 * (ev.intensity ?? 0.7) + 40, 0.38, 'square');
      vs.particles.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, size: 8, life: 0.24, maxLife: 0.24, color: '#FFFFFF', shape: 'ring' });
      vs.shakeMag = Math.max(vs.shakeMag, 5 * (ev.intensity ?? 0.6));
      if (ev.text) {
        spawnFloater(vs, ev.x, ev.y - 16, ev.text, '#FEF08A', 15);
      }
    } else if (ev.kind === 'windmill') {
      spawnBurst(vs, ev.x, ev.y, 9, '#FB923C', 175, 0.36, 'square');
      vs.shakeMag = Math.max(vs.shakeMag, 3.5);
    } else if (ev.kind === 'portal') {
      const col = ev.color ?? '#22D3EE';
      spawnBurst(vs, ev.x, ev.y, 16, col, 160, 0.5, 'circle');
      vs.particles.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, size: 10, life: 0.4, maxLife: 0.4, color: col, shape: 'ring' });
      if (ev.text) spawnFloater(vs, ev.x, ev.y - 18, ev.text, col, 14);
    } else if (ev.kind === 'jump') {
      spawnBurst(vs, ev.x, ev.y, 10, '#34D399', 140, 0.38, 'circle');
      vs.particles.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, size: 12, life: 0.36, maxLife: 0.36, color: '#34D399', shape: 'ring' });
      if (ev.text) spawnFloater(vs, ev.x, ev.y - 18, ev.text, '#6EE7B7', 13);
    } else if (ev.kind === 'splash') {
      spawnBurst(vs, ev.x, ev.y, 18, '#38BDF8', 150, 0.55, 'circle', 220);
      vs.particles.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, size: 8, life: 0.45, maxLife: 0.45, color: '#7DD3FC', shape: 'ring' });
      spawnFloater(vs, ev.x, ev.y - 14, '+1', '#7DD3FC', 18);
      vs.shakeMag = Math.max(vs.shakeMag, 4.5);
    } else if (ev.kind === 'lava') {
      spawnBurst(vs, ev.x, ev.y, 20, '#FB923C', 170, 0.6, 'circle', 180);
      spawnBurst(vs, ev.x, ev.y, 8, '#FACC15', 110, 0.45, 'square');
      spawnFloater(vs, ev.x, ev.y - 14, '+1', '#FDBA74', 18);
      vs.shakeMag = Math.max(vs.shakeMag, 6);
    } else if (ev.kind === 'pickup') {
      const t = (ev.text?.toLowerCase() ?? 'jump') as keyof typeof POWERUP_META;
      const col = POWERUP_META[t]?.color ?? '#FDE047';
      spawnBurst(vs, ev.x, ev.y, 14, col, 130, 0.45, 'circle');
      spawnFloater(vs, ev.x, ev.y - 18, POWERUP_META[t]?.short ?? 'POWER!', col, 13);
    } else if (ev.kind === 'glue') {
      spawnBurst(vs, ev.x, ev.y, 14, '#F59E0B', 110, 0.5, 'circle');
      spawnFloater(vs, ev.x, ev.y - 18, ev.text ?? 'GLUE!', '#FCD34D', 14);
    } else if (ev.kind === 'shockwave') {
      spawnBurst(vs, ev.x, ev.y, 24, '#F43F5E', 290, 0.5, 'circle');
      vs.particles.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, size: 18, life: 0.45, maxLife: 0.45, color: '#FB7185', shape: 'ring' });
      spawnFloater(vs, ev.x, ev.y - 22, 'BLAST!', '#FDA4AF', 16);
      vs.shakeMag = Math.max(vs.shakeMag, 9);
    } else if (ev.kind === 'cube') {
      spawnBurst(vs, ev.x, ev.y, 16, '#38BDF8', 180, 0.5, 'square');
      spawnFloater(vs, ev.x, ev.y - 18, ev.text ?? 'CUBED!', '#7DD3FC', 15);
    } else if (ev.kind === 'magnet') {
      vs.particles.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, size: 14, life: 0.45, maxLife: 0.45, color: '#A78BFA', shape: 'ring' });
      spawnFloater(vs, ev.x, ev.y - 18, 'MAGNET!', '#C4B5FD', 14);
    } else if (ev.kind === 'sink' || ev.kind === 'hole_in_one') {
      const isHio = ev.kind === 'hole_in_one';
      const confettiCount = Math.min(isHio ? 42 : 24, Math.max(0, 200 - vs.particles.length));
      const palette = ['#2DD4BF', '#FACC15', '#F472B6', '#38BDF8', '#34D399', '#FFFFFF'];
      for (let i = 0; i < confettiCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * (isHio ? 290 : 210);
        vs.particles.push({
          x: ev.x,
          y: ev.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 60,
          size: 4 + Math.random() * 4,
          life: 0.9 + Math.random() * 0.65,
          maxLife: 1.5,
          color: palette[i % palette.length],
          gravity: 210,
          shape: 'confetti',
          angle: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 14
        });
      }
      spawnFloater(vs, ev.x, ev.y - 24, ev.text ?? 'SUNK!', isHio ? '#FDE047' : '#6EE7B7', isHio ? 22 : 16);
      if (isHio) {
        vs.shakeMag = Math.max(vs.shakeMag, 8);
        vs.banner = {
          title: 'HOLE IN ONE!',
          subtitle: `${ev.playerName ?? 'Player'} drained an ace!`,
          color: '#FACC15',
          ttl: 2.3,
          maxTtl: 2.3
        };
      }
    }
  }
}

function spawnBurst(
  vs: VisualState,
  x: number,
  y: number,
  count: number,
  color: string,
  maxSpeed: number,
  life: number,
  shape: 'circle' | 'square',
  gravity = 0
): void {
  const MAX_PARTICLES = 200;
  const avail = Math.max(0, MAX_PARTICLES - vs.particles.length);
  const n = Math.min(count, avail);
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2 + Math.random() * 0.5;
    const spd = maxSpeed * (0.35 + Math.random() * 0.65);
    vs.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      size: 2.5 + Math.random() * 3,
      life: life * (0.65 + Math.random() * 0.45),
      maxLife: life,
      color,
      gravity,
      shape
    });
  }
}

function spawnFloater(vs: VisualState, x: number, y: number, text: string, color: string, size: number): void {
  if (vs.floaters.length >= 32) vs.floaters.shift();
  vs.floaters.push({ x, y, vy: -48, text, color, life: 1.05, maxLife: 1.05, size });
}

export function stepVisuals(vs: VisualState, dt: number): void {
  vs.shakeMag = Math.max(0, vs.shakeMag - dt * 24);
  for (const [k, v] of vs.bumperFlash.entries()) {
    const next = v - dt * 4.5;
    if (next <= 0) vs.bumperFlash.delete(k);
    else vs.bumperFlash.set(k, next);
  }
  if (vs.banner) {
    vs.banner.ttl -= dt;
    if (vs.banner.ttl <= 0) vs.banner = null;
  }
  for (let i = vs.particles.length - 1; i >= 0; i--) {
    const p = vs.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      vs.particles.splice(i, 1);
      continue;
    }
    if (p.shape === 'ring') {
      p.size += dt * 165;
    } else {
      p.vy += (p.gravity ?? 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      if (p.angle !== undefined && p.spin !== undefined) p.angle += p.spin * dt;
    }
  }
  for (let i = vs.floaters.length - 1; i >= 0; i--) {
    const f = vs.floaters[i];
    f.life -= dt;
    if (f.life <= 0) {
      vs.floaters.splice(i, 1);
      continue;
    }
    f.y += f.vy * dt;
    f.vy *= 0.94;
  }
}

export interface RenderFrameParams {
  ctx: CanvasRenderingContext2D;
  canvasW: number;
  canvasH: number;
  hole: HoleDefinition;
  players: PlayerMeta[];
  balls: BallState[];
  orbs: ActivePowerUpOrb[];
  glues: ActiveGluePatch[];
  selfPlayerId: string;
  aim: AimState;
  worldTime: number;
  holeTimeMs: number;
  ghostSamples: GhostSample[] | null;
  vs: VisualState;
  reducedMotion: boolean;
}

export interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function computeViewport(canvasW: number, canvasH: number): ViewportTransform {
  const scale = Math.min(canvasW / WORLD_W, canvasH / WORLD_H);
  const offsetX = (canvasW - WORLD_W * scale) * 0.5;
  const offsetY = (canvasH - WORLD_H * scale) * 0.5;
  return { scale, offsetX, offsetY };
}

export class GolfRenderer {
  private cachedHoleId = '';
  private baseCanvas: HTMLCanvasElement | null = null;
  private skySeeds: { x: number; y: number; r: number; speed: number; phase: number }[] = [];

  constructor() {
    for (let i = 0; i < 42; i++) {
      this.skySeeds.push({
        x: Math.random(),
        y: Math.random(),
        r: 1 + Math.random() * 2.2,
        speed: 0.4 + Math.random() * 1.1,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  private ensureBaseCache(hole: HoleDefinition): HTMLCanvasElement {
    if (this.cachedHoleId === hole.id && this.baseCanvas) return this.baseCanvas;
    this.cachedHoleId = hole.id;
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const ctx = c.getContext('2d')!;
    const pal = COURSE_PALETTES[hole.course];

    // 1. Extruded floor slab drop shadow + depth skirt
    for (const f of hole.floors) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      roundRectPath(ctx, f.x + 6, f.y + 18, f.w, f.h, f.radius ?? 20);
      ctx.fill();
      ctx.fillStyle = pal.wallSide;
      roundRectPath(ctx, f.x, f.y + 10, f.w, f.h, f.radius ?? 20);
      ctx.fill();
      ctx.restore();
    }

    // 2. Clipped mowed turf stripes + subtle grass grain
    for (const f of hole.floors) {
      ctx.save();
      roundRectPath(ctx, f.x, f.y, f.w, f.h, f.radius ?? 20);
      ctx.clip();

      ctx.fillStyle = pal.turfA;
      ctx.fillRect(f.x, f.y, f.w, f.h);

      // Crisp mowed diagonal stripes
      ctx.fillStyle = pal.turfB;
      const stripeW = 34;
      for (let sx = f.x - f.h; sx < f.x + f.w + f.h; sx += stripeW * 2) {
        ctx.beginPath();
        ctx.moveTo(sx, f.y);
        ctx.lineTo(sx + stripeW, f.y);
        ctx.lineTo(sx + stripeW + f.h * 0.45, f.y + f.h);
        ctx.lineTo(sx + f.h * 0.45, f.y + f.h);
        ctx.closePath();
        ctx.fill();
      }

      // Soft inner ambient shadow along edges
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 14;
      roundRectPath(ctx, f.x, f.y, f.w, f.h, f.radius ?? 20);
      ctx.stroke();

      // Subtle tactile surface grain dots
      ctx.fillStyle = 'rgba(255,255,255,0.032)';
      for (let i = 0; i < 160; i++) {
        const gx = f.x + ((i * 97) % Math.max(1, Math.floor(f.w)));
        const gy = f.y + ((i * 53 + Math.floor(i / 7) * 19) % Math.max(1, Math.floor(f.h)));
        ctx.fillRect(gx, gy, 2, 2);
      }

      ctx.restore();

      // Outer luminous turf trim
      ctx.strokeStyle = `${pal.turfBorder}55`;
      ctx.lineWidth = 2;
      roundRectPath(ctx, f.x, f.y, f.w, f.h, f.radius ?? 20);
      ctx.stroke();
    }

    // 3. Static surface zones (fast, sand, ice; conveyor animation goes on live layer)
    for (const s of hole.surfaces) {
      const r = s.radius ?? 14;
      ctx.save();
      roundRectPath(ctx, s.x, s.y, s.w, s.h, r);
      if (s.type === 'sand') {
        ctx.fillStyle = pal.sandFill;
        ctx.fill();
        ctx.strokeStyle = pal.sandEdge;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.clip();
        // Curved inner sand contour & grain
        ctx.strokeStyle = 'rgba(110, 74, 24, 0.25)';
        ctx.lineWidth = 2;
        for (let oy = 10; oy < s.h; oy += 18) {
          ctx.beginPath();
          ctx.moveTo(s.x, s.y + oy);
          ctx.quadraticCurveTo(s.x + s.w * 0.5, s.y + oy + 8, s.x + s.w, s.y + oy - 4);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(85,55,15,0.22)';
        for (let i = 0; i < 55; i++) {
          ctx.fillRect(s.x + ((i * 41) % s.w), s.y + ((i * 29) % s.h), 2, 2);
        }
      } else if (s.type === 'fast') {
        ctx.fillStyle = pal.fastFill;
        ctx.fill();
        ctx.strokeStyle = `${pal.fastAccent}88`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.clip();
        ctx.strokeStyle = `${pal.fastAccent}33`;
        ctx.lineWidth = 2;
        for (let x = s.x - 20; x < s.x + s.w + 20; x += 22) {
          ctx.beginPath();
          ctx.moveTo(x, s.y);
          ctx.lineTo(x + 16, s.y + s.h * 0.5);
          ctx.lineTo(x, s.y + s.h);
          ctx.stroke();
        }
      } else if (s.type === 'ice') {
        const g = ctx.createLinearGradient(s.x, s.y, s.x + s.w, s.y + s.h);
        g.addColorStop(0, 'rgba(186, 230, 253, 0.58)');
        g.addColorStop(0.5, 'rgba(125, 211, 252, 0.42)');
        g.addColorStop(1, 'rgba(56, 189, 248, 0.56)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.clip();
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        for (let x = s.x - s.h; x < s.x + s.w; x += 58) {
          ctx.beginPath();
          ctx.moveTo(x, s.y + s.h);
          ctx.lineTo(x + 22, s.y + s.h);
          ctx.lineTo(x + 22 + s.h * 0.65, s.y);
          ctx.lineTo(x + s.h * 0.65, s.y);
          ctx.closePath();
          ctx.fill();
        }
      } else if (s.type === 'conveyor') {
        ctx.fillStyle = '#151E2B';
        ctx.fill();
        ctx.strokeStyle = `${pal.accent}88`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Decor overlays (subtle deck labels / skylights)
    if (hole.decor) {
      for (const d of hole.decor) {
        if (d.label) {
          ctx.save();
          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.fillStyle = 'rgba(255,255,255,0.34)';
          ctx.textAlign = 'center';
          ctx.fillText(d.label, d.x + d.w * 0.5, d.y + 15);
          ctx.restore();
        }
      }
    }

    // 5. Static tee pad marker
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeStyle = `${pal.turfBorder}88`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hole.tee.x, hole.tee.y, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = '800 9px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.58)';
    ctx.textAlign = 'center';
    ctx.fillText('TEE', hole.tee.x, hole.tee.y + 38);
    ctx.restore();

    // 6. Extruded 2.5D static walls
    ctx.lineCap = 'round';
    for (const w of hole.walls) {
      const th = w.thickness ?? 12;
      // Drop shadow
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = th + 4;
      ctx.beginPath();
      ctx.moveTo(w.x1 + 2, w.y1 + 6);
      ctx.lineTo(w.x2 + 2, w.y2 + 6);
      ctx.stroke();
    }
    for (const w of hole.walls) {
      const th = w.thickness ?? 12;
      // Extruded side body
      ctx.strokeStyle = w.low ? '#3B2F12' : pal.wallSide;
      ctx.lineWidth = th + 2;
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1 + 3);
      ctx.lineTo(w.x2, w.y2 + 3);
      ctx.stroke();
      // Top bevel
      ctx.strokeStyle = w.low ? '#785A14' : pal.wallTop;
      ctx.lineWidth = th;
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
      // Specular neon rim
      ctx.strokeStyle = w.color ?? (w.low ? pal.wallLowRim : pal.wallRim);
      ctx.lineWidth = w.low ? 2.5 : 2;
      if (w.low) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    this.baseCanvas = c;
    return c;
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    canvasW: number,
    canvasH: number,
    hole: HoleDefinition,
    worldTime: number,
    reducedMotion: boolean
  ): void {
    const pal = COURSE_PALETTES[hole.course];
    ctx.fillStyle = pal.bgDeep;
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Dual atmospheric radial glows
    const gA = ctx.createRadialGradient(canvasW * 0.2, canvasH * 0.15, 20, canvasW * 0.2, canvasH * 0.15, canvasW * 0.55);
    gA.addColorStop(0, pal.bgGlowA);
    gA.addColorStop(1, 'transparent');
    ctx.fillStyle = gA;
    ctx.fillRect(0, 0, canvasW, canvasH);

    const gB = ctx.createRadialGradient(canvasW * 0.85, canvasH * 0.82, 20, canvasW * 0.85, canvasH * 0.82, canvasW * 0.5);
    gB.addColorStop(0, pal.bgGlowB);
    gB.addColorStop(1, 'transparent');
    ctx.fillStyle = gB;
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Subtle theme-specific world storytelling
    const t = reducedMotion ? 0 : worldTime;
    if (hole.course === 'Skyline Rooftop') {
      // Distant skyline towers
      ctx.fillStyle = 'rgba(12, 22, 42, 0.72)';
      const count = 18;
      for (let i = 0; i < count; i++) {
        const bw = canvasW / count;
        const bh = 60 + ((i * 53) % 140);
        ctx.fillRect(i * bw, canvasH - bh, bw - 6, bh);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        for (let wy = canvasH - bh + 12; wy < canvasH - 12; wy += 16) {
          if ((i + wy) % 3 === 0) ctx.fillRect(i * bw + 8, wy, 5, 4);
          if ((i * 2 + wy) % 4 === 0) ctx.fillRect(i * bw + bw - 22, wy, 5, 4);
        }
        ctx.fillStyle = 'rgba(12, 22, 42, 0.72)';
      }
    } else if (hole.course === 'Volcano Foundry') {
      // Rising caldera embers
      for (const s of this.skySeeds) {
        const ex = (s.x * canvasW + Math.sin(t * s.speed + s.phase) * 18) % canvasW;
        const ey = ((s.y - t * 0.04 * s.speed) % 1 + 1) % 1 * canvasH;
        const alpha = 0.25 + 0.35 * Math.sin(t * 2.5 + s.phase);
        ctx.fillStyle = `rgba(251, 146, 60, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(ex, ey, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Subtle resort grid dots & oasis shimmer
      ctx.fillStyle = 'rgba(45, 212, 191, 0.14)';
      for (const s of this.skySeeds) {
        const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.speed * 1.4 + s.phase));
        ctx.globalAlpha = twinkle;
        ctx.beginPath();
        ctx.arc(s.x * canvasW, s.y * canvasH, s.r * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  render(p: RenderFrameParams): ViewportTransform {
    const { ctx, canvasW, canvasH, hole, players, balls, orbs, glues, selfPlayerId, aim, worldTime, holeTimeMs, ghostSamples, vs, reducedMotion } = p;
    const t = reducedMotion ? worldTime * 0.35 : worldTime;

    // 1. Edge-to-edge themed world backdrop
    this.drawBackdrop(ctx, canvasW, canvasH, hole, worldTime, reducedMotion);

    const vp = computeViewport(canvasW, canvasH);
    const shakeX = reducedMotion ? 0 : (Math.random() - 0.5) * vs.shakeMag;
    const shakeY = reducedMotion ? 0 : (Math.random() - 0.5) * vs.shakeMag;

    ctx.save();
    ctx.translate(vp.offsetX + shakeX * vp.scale, vp.offsetY + shakeY * vp.scale);
    ctx.scale(vp.scale, vp.scale);

    // 2. Cached static course base (turf, sand, ice, static walls)
    ctx.drawImage(this.ensureBaseCache(hole), 0, 0);

    const pal = COURSE_PALETTES[hole.course];

    // 3. Animated conveyor chevrons
    for (const s of hole.surfaces) {
      if (s.type !== 'conveyor') continue;
      const ang = s.angle ?? 0;
      const r = s.radius ?? 12;
      ctx.save();
      roundRectPath(ctx, s.x, s.y, s.w, s.h, r);
      ctx.clip();
      const cx = s.x + s.w * 0.5;
      const cy = s.y + s.h * 0.5;
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      const span = Math.max(s.w, s.h) + 60;
      const speed = 78;
      const phase = ((t * speed) % 34 + 34) % 34;
      ctx.strokeStyle = `${pal.accent}BB`;
      ctx.lineWidth = 4;
      for (let x = -span * 0.65 + phase; x < span * 0.65; x += 34) {
        ctx.beginPath();
        ctx.moveTo(x - 10, -span * 0.5);
        ctx.lineTo(x + 8, 0);
        ctx.lineTo(x - 10, span * 0.5);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Animated hazards (water caustics / lava glow / chasm grid)
    for (const hz of hole.hazards) {
      ctx.save();
      roundRectPath(ctx, hz.x, hz.y, hz.w, hz.h, hz.radius ?? 14);
      ctx.clip();
      if (hz.type === 'lava') {
        const lg = ctx.createLinearGradient(hz.x, hz.y, hz.x + hz.w, hz.y + hz.h);
        lg.addColorStop(0, '#B91C1C');
        lg.addColorStop(0.5, '#EA580C');
        lg.addColorStop(1, '#991B1B');
        ctx.fillStyle = lg;
        ctx.fillRect(hz.x, hz.y, hz.w, hz.h);
        // Glowing magma veins & bubbles
        for (let i = 0; i < 6; i++) {
          const bx = hz.x + ((i * 53 + 22) % Math.max(10, hz.w));
          const by = hz.y + ((i * 37 + 18) % Math.max(10, hz.h));
          const br = 4 + Math.sin(t * 2.4 + i * 1.4) * 3.2;
          ctx.fillStyle = 'rgba(253, 224, 71, 0.52)';
          ctx.beginPath();
          ctx.arc(bx, by, Math.max(2, br), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (hz.type === 'water') {
        const wg = ctx.createLinearGradient(hz.x, hz.y, hz.x, hz.y + hz.h);
        wg.addColorStop(0, '#0C7494');
        wg.addColorStop(1, '#064E6B');
        ctx.fillStyle = wg;
        ctx.fillRect(hz.x, hz.y, hz.w, hz.h);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.36)';
        ctx.lineWidth = 2;
        for (let y = hz.y + 12; y < hz.y + hz.h; y += 22) {
          const wave = Math.sin(t * 2.2 + y * 0.08) * 10;
          ctx.beginPath();
          ctx.moveTo(hz.x - 10, y + wave * 0.3);
          ctx.quadraticCurveTo(hz.x + hz.w * 0.5, y - wave, hz.x + hz.w + 10, y + wave * 0.3);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#060811';
        ctx.fillRect(hz.x, hz.y, hz.w, hz.h);
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.22)';
        ctx.lineWidth = 1;
        for (let x = hz.x; x < hz.x + hz.w; x += 20) {
          ctx.beginPath(); ctx.moveTo(x, hz.y); ctx.lineTo(x, hz.y + hz.h); ctx.stroke();
        }
        for (let y = hz.y; y < hz.y + hz.h; y += 20) {
          ctx.beginPath(); ctx.moveTo(hz.x, y); ctx.lineTo(hz.x + hz.w, y); ctx.stroke();
        }
      }
      ctx.restore();
      ctx.strokeStyle = hz.type === 'lava' ? '#FACC15' : hz.type === 'water' ? '#38BDF8' : '#A78BFA';
      ctx.lineWidth = 2.5;
      roundRectPath(ctx, hz.x, hz.y, hz.w, hz.h, hz.radius ?? 14);
      ctx.stroke();
    }

    // 5. Crosswind zones with drifting wind ribbons
    for (const wz of hole.winds) {
      ctx.save();
      roundRectPath(ctx, wz.x, wz.y, wz.w, wz.h, wz.radius ?? 14);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.08)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.clip();

      const wlen = Math.hypot(wz.fx, wz.fy) || 1;
      const ux = wz.fx / wlen;
      const uy = wz.fy / wlen;
      const streakCount = 7;
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < streakCount; i++) {
        const pNorm = ((t * 0.72 + i / streakCount) % 1);
        const rx = wz.x + ((i * 89) % Math.max(20, wz.w));
        const ry = wz.y + ((i * 53) % Math.max(20, wz.h));
        const px = wz.x + ((rx - wz.x + ux * pNorm * wz.w + wz.w) % wz.w);
        const py = wz.y + ((ry - wz.y + uy * pNorm * wz.h + wz.h) % wz.h);
        ctx.beginPath();
        ctx.moveTo(px - ux * 18, py - uy * 18);
        ctx.lineTo(px + ux * 18, py + uy * 18);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Active glue traps
    for (const gp of glues) {
      ctx.save();
      const fade = Math.min(1, gp.ttl / 1.5);
      ctx.globalAlpha = fade * 0.85;
      const gg = ctx.createRadialGradient(gp.x, gp.y, 4, gp.x, gp.y, gp.r);
      gg.addColorStop(0, '#F59E0B');
      gg.addColorStop(0.75, '#B45309');
      gg.addColorStop(1, 'rgba(180,83,9,0.2)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, gp.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FCD34D';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Paired Warp Portals
    for (const pt of hole.portals) {
      this.drawPortal(ctx, pt.ax, pt.ay, pt.r, pt.aAngle, pt.colorA, t);
      this.drawPortal(ctx, pt.bx, pt.by, pt.r, pt.bAngle, pt.colorB, -t);
      // Subtle dotted link curve
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 8]);
      ctx.beginPath();
      ctx.moveTo(pt.ax, pt.ay);
      ctx.lineTo(pt.bx, pt.by);
      ctx.stroke();
      ctx.restore();
    }

    // 8. Jump Pads
    for (const jp of hole.jumpPads) {
      const pulse = (Math.sin(t * 5) + 1) * 0.5;
      ctx.save();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(jp.x, jp.y, jp.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = `rgba(110, 231, 183, ${(0.45 + pulse * 0.45).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(jp.x, jp.y, jp.r * (0.45 + pulse * 0.35), 0, Math.PI * 2);
      ctx.stroke();

      // Directional boost chevron arrow
      const ang = Math.atan2(jp.boostY ?? -1, jp.boostX ?? 0);
      ctx.translate(jp.x, jp.y);
      ctx.rotate(ang);
      ctx.strokeStyle = '#ECFDF5';
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-4, -7);
      ctx.lineTo(6, 0);
      ctx.lineTo(-4, 7);
      ctx.stroke();
      ctx.restore();
    }

    // 9. Cup & Flag
    const selfBall = balls.find((b) => b.id === selfPlayerId);
    const magnetOn = (selfBall?.magnetTimer ?? 0) > 0;
    this.drawCupAndFlag(ctx, hole, t, magnetOn, selfBall);

    // 10. Power-Up Orbs
    for (const orb of orbs) {
      if (orb.respawnTimer > 0) continue;
      const meta = POWERUP_META[orb.type];
      const bob = Math.sin(t * 4 + orb.x * 0.05) * 3.5;
      ctx.save();
      ctx.fillStyle = `${meta.color}30`;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y + bob, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0B141A';
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y + bob, 12.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = meta.color;
      ctx.font = '900 8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const glyph =
        orb.type === 'glue' ? 'G' : orb.type === 'shockwave' ? '!' : orb.type === 'magnet' ? 'M' : orb.type === 'cube' ? '□' : '↑';
      ctx.fillText(glyph, orb.x, orb.y + bob + 0.5);
      ctx.restore();
    }

    // 11. Pinball Bumpers
    for (const bp of hole.bumpers) {
      const flash = vs.bumperFlash.get(`${bp.x},${bp.y}`) ?? 0;
      const col = bp.color ?? '#FACC15';
      const rDraw = bp.r * (1 + flash * 0.14);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.arc(bp.x + 2, bp.y + 6, rDraw, 0, Math.PI * 2);
      ctx.fill();

      const bg = ctx.createRadialGradient(bp.x - rDraw * 0.25, bp.y - rDraw * 0.3, 2, bp.x, bp.y, rDraw);
      bg.addColorStop(0, flash > 0.2 ? '#FFFFFF' : '#263844');
      bg.addColorStop(0.75, '#0F1B24');
      bg.addColorStop(1, col);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, rDraw, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = flash > 0.1 ? '#FFFFFF' : col;
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, rDraw * 0.52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 12. Moving Doors & Forge Pistons
    const mws = getMovingWalls(hole, worldTime);
    for (const mw of mws) {
      ctx.save();
      // Subtle travel track rail
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo((mw.def.x1 + mw.def.x2) * 0.5, (mw.def.y1 + mw.def.y2) * 0.5);
      ctx.lineTo((mw.def.x1 + mw.def.x2) * 0.5 + mw.def.dx, (mw.def.y1 + mw.def.y2) * 0.5 + mw.def.dy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.42)';
      ctx.lineWidth = mw.def.thickness + 4;
      ctx.beginPath();
      ctx.moveTo(mw.x1 + 2, mw.y1 + 6);
      ctx.lineTo(mw.x2 + 2, mw.y2 + 6);
      ctx.stroke();

      ctx.strokeStyle = mw.def.kind === 'piston' ? (mw.def.color ?? '#F97316') : '#1E293B';
      ctx.lineWidth = mw.def.thickness;
      ctx.beginPath();
      ctx.moveTo(mw.x1, mw.y1);
      ctx.lineTo(mw.x2, mw.y2);
      ctx.stroke();

      ctx.strokeStyle = mw.def.kind === 'piston' ? '#FEF08A' : pal.accent2;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(mw.x1, mw.y1);
      ctx.lineTo(mw.x2, mw.y2);
      ctx.stroke();
      ctx.restore();
    }

    // 13. Rotating Windmill Blades
    const blades = getWindmillBlades(hole, worldTime);
    ctx.save();
    ctx.lineCap = 'round';
    for (const bl of blades) {
      ctx.strokeStyle = 'rgba(0,0,0,0.38)';
      ctx.lineWidth = bl.wm.bladeWidth + 2;
      ctx.beginPath();
      ctx.moveTo(bl.x1 + 2, bl.y1 + 6);
      ctx.lineTo(bl.x2 + 2, bl.y2 + 6);
      ctx.stroke();

      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = bl.wm.bladeWidth;
      ctx.beginPath();
      ctx.moveTo(bl.x1, bl.y1);
      ctx.lineTo(bl.x2, bl.y2);
      ctx.stroke();

      ctx.strokeStyle = bl.wm.color ?? '#FACC15';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bl.x1, bl.y1);
      ctx.lineTo(bl.x2, bl.y2);
      ctx.stroke();
    }
    for (const wm of hole.windmills) {
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = wm.color ?? '#FACC15';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(wm.x, wm.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // 14. Solo Personal Best Ghost Ball
    if (ghostSamples && ghostSamples.length >= 2) {
      this.drawGhostBall(ctx, ghostSamples, holeTimeMs);
    }

    // 15. Slingshot Aim Guide (under balls so ball stays crisp)
    if (aim.active && selfBall && !selfBall.finished && selfBall.atRest) {
      this.drawSlingshotAim(ctx, hole, selfBall, aim);
    }

    // 16. Player Trails
    const playerMap = new Map(players.map((pl) => [pl.id, pl]));
    for (const b of balls) {
      if (b.finished || b.trail.length < 2) continue;
      const meta = playerMap.get(b.id);
      const col = meta?.color ?? '#FFFFFF';
      for (let i = 1; i < b.trail.length; i++) {
        const p0 = b.trail[i - 1];
        const p1 = b.trail[i];
        if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 90) continue; // skip portal jump segment
        const ratio = i / b.trail.length;
        ctx.strokeStyle = col;
        ctx.globalAlpha = ratio * 0.42;
        ctx.lineWidth = BALL_RADIUS * 1.15 * ratio;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y - p0.z * 0.55);
        ctx.lineTo(p1.x, p1.y - p1.z * 0.55);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 17. Player Balls (sort by y + z so airborne balls always draw cleanly on top)
    const sortedBalls = [...balls].filter((b) => !b.finished).sort((a, b) => a.z - b.z || a.y - b.y);
    for (const b of sortedBalls) {
      const meta = playerMap.get(b.id);
      const isSelf = b.id === selfPlayerId;
      this.drawBall(ctx, b, meta, isSelf, t);
    }

    // 18. Smart anti-overlapping floating name pills
    this.drawNamePills(ctx, sortedBalls, playerMap, selfPlayerId);

    // Gentle first-stroke drag prompt right near player's ball
    if (selfBall && !selfBall.finished && selfBall.atRest && selfBall.strokes === 0 && !aim.active) {
      const bob = Math.sin(t * 4) * 3;
      const hx = selfBall.x;
      const hy = selfBall.y + 34 + bob;
      ctx.save();
      ctx.font = '800 10px "JetBrains Mono", monospace';
      const txt = 'DRAG BACK TO PUTT';
      const tw = ctx.measureText(txt).width + 18;
      ctx.fillStyle = 'rgba(7, 23, 23, 0.9)';
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.72)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, hx - tw * 0.5, hy - 11, tw, 22, 11);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#99F6E4';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, hx, hy + 0.5);
      ctx.restore();
    }

    // 19. Particles & Floating Combat/Golf Popups
    for (const pt of vs.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.shape === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3 * alpha + 1;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.shape === 'confetti') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle ?? 0);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size, -pt.size * 0.55, pt.size * 2, pt.size * 1.1);
      } else if (pt.shape === 'square') {
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const fl of vs.floaters) {
      const alpha = Math.min(1, (fl.life / fl.maxLife) * 1.8);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${fl.size}px "Outfit", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(6, 9, 17, 0.9)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }

    // Center celebratory banner (Hole in One!)
    if (vs.banner) {
      const fade = Math.min(1, vs.banner.ttl * 2.5);
      ctx.save();
      ctx.globalAlpha = fade;
      const bw = 420;
      const bh = 78;
      const bx = (WORLD_W - bw) * 0.5;
      const by = 64;
      ctx.fillStyle = 'rgba(7, 17, 22, 0.9)';
      ctx.strokeStyle = vs.banner.color;
      ctx.lineWidth = 2.5;
      roundRectPath(ctx, bx, by, bw, bh, 18);
      ctx.fill();
      ctx.stroke();

      ctx.font = '900 32px "Outfit", system-ui, sans-serif';
      ctx.fillStyle = vs.banner.color;
      ctx.textAlign = 'center';
      ctx.fillText(vs.banner.title, WORLD_W * 0.5, by + 44);
      ctx.font = '600 14px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = '#F4F7FE';
      ctx.fillText(vs.banner.subtitle, WORLD_W * 0.5, by + 68);
      ctx.restore();
    }

    ctx.restore();
    return vp;
  }

  private drawPortal(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    exitAngle: number,
    color: string,
    t: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    const gg = ctx.createRadialGradient(0, 0, 2, 0, 0, r + 10);
    gg.addColorStop(0, '#FFFFFF');
    gg.addColorStop(0.45, color);
    gg.addColorStop(1, 'transparent');
    ctx.fillStyle = gg;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.arc(0, 0, r + 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.rotate(t * 2.8);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Exit vector indicator chevron
    ctx.save();
    ctx.translate(x + Math.cos(exitAngle) * (r + 8), y + Math.sin(exitAngle) * (r + 8));
    ctx.rotate(exitAngle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawCupAndFlag(
    ctx: CanvasRenderingContext2D,
    hole: HoleDefinition,
    t: number,
    magnetOn: boolean,
    selfBall?: BallState
  ): void {
    const { x, y } = hole.cup;
    const r = hole.cupRadius;
    const pulse = (Math.sin(t * 3.8) + 1) * 0.5;

    ctx.save();
    // Pulsing neon landing halo
    ctx.strokeStyle = magnetOn ? `rgba(167,139,250,${0.5 + pulse * 0.45})` : `rgba(45,212,191,${0.25 + pulse * 0.35})`;
    ctx.lineWidth = magnetOn ? 3.5 : 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 8 + pulse * (magnetOn ? 14 : 6), 0, Math.PI * 2);
    ctx.stroke();

    // Dark recessed cup
    const cg = ctx.createRadialGradient(x, y + 3, 2, x, y, r);
    cg.addColorStop(0, '#010406');
    cg.addColorStop(0.78, '#071216');
    cg.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Flag lifts/fades gently when self ball approaches cup
    const distSelf = selfBall ? Math.hypot(selfBall.x - x, selfBall.y - y) : 999;
    const alpha = distSelf < 68 ? 0.32 : 0.96;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 54);
    ctx.stroke();

    const wave = Math.sin(t * 4.5) * 4;
    ctx.fillStyle = '#F43F5E';
    ctx.beginPath();
    ctx.moveTo(x, y - 54);
    ctx.quadraticCurveTo(x + 17, y - 48 + wave, x + 32, y - 43);
    ctx.quadraticCurveTo(x + 16, y - 38 + wave * 0.6, x, y - 34);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(String(hole.number), x + 5, y - 40);
    ctx.restore();
  }

  private drawGhostBall(ctx: CanvasRenderingContext2D, samples: GhostSample[], holeTimeMs: number): void {
    let idx = 0;
    while (idx < samples.length - 1 && samples[idx + 1].t < holeTimeMs) idx += 1;
    const a = samples[idx];
    const b = samples[Math.min(samples.length - 1, idx + 1)];
    const span = Math.max(1, b.t - a.t);
    const f = Math.max(0, Math.min(1, (holeTimeMs - a.t) / span));
    const gx = a.x + (b.x - a.x) * f;
    const gy = a.y + (b.y - a.y) * f;
    const gz = a.z + (b.z - a.z) * f;

    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = '#5EEAD4';
    ctx.fillStyle = 'rgba(94, 234, 212, 0.18)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(gx, gy - gz * 0.55, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.fillStyle = '#99F6E4';
    ctx.textAlign = 'center';
    ctx.fillText('PB', gx, gy - gz * 0.55 - 14);
    ctx.restore();
  }

  private drawSlingshotAim(
    ctx: CanvasRenderingContext2D,
    hole: HoleDefinition,
    ball: BallState,
    aim: AimState
  ): void {
    const p = aim.power;
    const powerColor =
      p < 0.4 ? '#34D399' : p < 0.72 ? '#FACC15' : '#F472B6';

    // Real physics 1-bounce dotted preview
    const preview = simulateAimPreview(hole, ball.x, ball.y, aim.dirX, aim.dirY, p, ball.glueTimer > 0);
    ctx.save();
    for (let i = 0; i < preview.points.length; i++) {
      const pt = preview.points[i];
      const fade = 1 - i / (preview.points.length + 2);
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = powerColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2 + fade * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (preview.bouncedAt) {
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(preview.bouncedAt.x, preview.bouncedAt.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Tactile slingshot pull ribbon backward
    const pullLen = Math.min(135, 14 + p * 120);
    const px = ball.x - aim.dirX * pullLen;
    const py = ball.y - aim.dirY * pullLen;
    ctx.strokeStyle = powerColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ball.x, ball.y);
    ctx.lineTo(px, py);
    ctx.stroke();

    ctx.fillStyle = '#071717';
    ctx.strokeStyle = powerColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Numeric power readout pill next to pull knob
    const label = `${Math.round(p * 100)}%`;
    ctx.fillStyle = 'rgba(7, 17, 22, 0.92)';
    ctx.strokeStyle = powerColor;
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, px - 22, py + 12, 44, 20, 10);
    ctx.fill();
    ctx.stroke();
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px, py + 22);
    ctx.restore();
  }

  private drawBall(
    ctx: CanvasRenderingContext2D,
    b: BallState,
    meta: PlayerMeta | undefined,
    isSelf: boolean,
    t: number
  ): void {
    const col = meta?.color ?? '#FFFFFF';
    const liftY = b.z * 0.58;
    const scale = 1 + b.z * 0.011;
    const r = BALL_RADIUS * scale;

    ctx.save();
    // Ground contact shadow separated vertically with height
    ctx.fillStyle = `rgba(0,0,0,${Math.max(0.14, 0.42 - b.z * 0.005).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(b.x + 2, b.y + 4, BALL_RADIUS * (1 - Math.min(0.45, b.z * 0.006)), BALL_RADIUS * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    // Self ready beacon ring so you never lose your ball in a 10-player pileup
    if (isSelf && b.atRest) {
      const pulse = (Math.sin(t * 5) + 1) * 0.5;
      ctx.strokeStyle = `rgba(45, 212, 191, ${(0.55 + pulse * 0.45).toFixed(2)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y - liftY, r + 5 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Magnet active halo
    if (b.magnetTimer > 0) {
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.8)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(b.x, b.y - liftY, r + 7, t * 4, t * 4 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Glued amber slime ring
    if (b.glueTimer > 0) {
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(b.x, b.y - liftY, r + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.translate(b.x, b.y - liftY);

    if (b.cubeTimer > 0) {
      // Tumbling sabotage Cube Ball!
      ctx.rotate(b.cubeAngle);
      ctx.fillStyle = col;
      roundRectPath(ctx, -r * 0.95, -r * 0.95, r * 1.9, r * 1.9, 3);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-r * 0.55, -r * 0.55, r * 0.65, r * 0.65);
    } else {
      // Glossy 3D sphere shading
      const grad = ctx.createRadialGradient(-r * 0.34, -r * 0.36, 1, 0, 0, r);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.32, col);
      grad.addColorStop(1, '#0F172A');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isSelf ? '#FFFFFF' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = isSelf ? 2 : 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawNamePills(
    ctx: CanvasRenderingContext2D,
    balls: BallState[],
    playerMap: Map<string, PlayerMeta>,
    selfPlayerId: string
  ): void {
    const placed: { x: number; y: number }[] = [];
    for (const b of balls) {
      const meta = playerMap.get(b.id);
      if (!meta) continue;
      const isSelf = b.id === selfPlayerId;
      const label = isSelf ? `${meta.name} (YOU)` : meta.name;
      let px = b.x;
      let py = b.y - b.z * 0.58 - 22;

      // Vertical anti-overlap stacking for crowded tee clusters
      let tries = 0;
      while (tries < 10) {
        const hit = placed.find((prev) => Math.abs(prev.x - px) < 74 && Math.abs(prev.y - py) < 18);
        if (!hit) break;
        py = hit.y - 19;
        tries++;
      }
      placed.push({ x: px, y: py });

      ctx.save();
      ctx.font = `${isSelf ? 800 : 700} 9.5px "Plus Jakarta Sans", system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const pw = tw + 12;
      const ph = 15;
      ctx.fillStyle = isSelf ? 'rgba(13, 40, 40, 0.92)' : 'rgba(6, 12, 20, 0.72)';
      ctx.strokeStyle = isSelf ? '#2DD4BF' : `${meta.color}88`;
      ctx.lineWidth = isSelf ? 1.5 : 1;
      roundRectPath(ctx, px - pw * 0.5, py - ph * 0.5, pw, ph, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isSelf ? '#CCFBF1' : '#E2E8F0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px, py + 0.5);
      ctx.restore();
    }
  }
}
