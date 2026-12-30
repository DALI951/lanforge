import { buildPolygonEdges } from './arena';
import {
  CLASSIC_CORNER_R,
  CLASSIC_GOAL_HALF_H,
  CLASSIC_HALF_H,
  CLASSIC_HALF_W,
  CLASSIC_MALLET_R,
  MAX_PARTICLES,
  POLY_PADDLE_THICKNESS,
  POLY_RADIUS,
  type HostSnapshotPacket,
  type PolygonEdge,
  type SnapEvent,
  type SnapPlayer,
  type SnapPuck
} from './types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface RingWave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface ViewportTransform {
  cx: number;
  cy: number;
  scale: number;
  shakeX: number;
  shakeY: number;
}

// Helper: layered neon stroke without ever touching ctx.shadowBlur (60 FPS locked)
function strokeNeonLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  coreWidth: number,
  glowAlpha = 0.22
): void {
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = glowAlpha;
  ctx.lineWidth = coreWidth * 4.2;
  ctx.stroke();

  ctx.globalAlpha = glowAlpha * 2.1;
  ctx.lineWidth = coreWidth * 2.1;
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = Math.max(1.2, coreWidth * 0.72);
  ctx.stroke();
}

function strokeNeonCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  coreWidth: number,
  glowAlpha = 0.22
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = glowAlpha;
  ctx.lineWidth = coreWidth * 4;
  ctx.stroke();

  ctx.globalAlpha = glowAlpha * 2.1;
  ctx.lineWidth = coreWidth * 2;
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = Math.max(1.1, coreWidth * 0.7);
  ctx.stroke();
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export class AirHockeyRenderer {
  private particles: Particle[] = [];
  private rings: RingWave[] = [];
  private texts: FloatingText[] = [];
  private trails = new Map<number, { x: number; y: number }[]>();
  private cachedSides = 0;
  private cachedEdges: PolygonEdge[] = [];
  private shakeMag = 0;
  private goalFlashAlpha = 0;
  private goalFlashColor = '#22D3EE';
  private lastTransform: ViewportTransform = { cx: 0, cy: 0, scale: 1, shakeX: 0, shakeY: 0 };

  public resetEffects(): void {
    this.particles.length = 0;
    this.rings.length = 0;
    this.texts.length = 0;
    this.trails.clear();
    this.shakeMag = 0;
    this.goalFlashAlpha = 0;
  }

  public getTransform(): ViewportTransform {
    return this.lastTransform;
  }

  public screenToWorld(cssX: number, cssY: number): { x: number; y: number } {
    const t = this.lastTransform;
    return {
      x: (cssX - t.cx - t.shakeX) / t.scale,
      y: (cssY - t.cy - t.shakeY) / t.scale
    };
  }

  private getEdges(sides: number): PolygonEdge[] {
    if (this.cachedSides !== sides) {
      this.cachedSides = sides;
      this.cachedEdges = buildPolygonEdges(sides, POLY_RADIUS);
    }
    return this.cachedEdges;
  }

  public ingestEvents(events: SnapEvent[]): void {
    for (const ev of events) {
      if (ev.ty === 'pad') {
        this.spawnSparks(ev.x, ev.y, ev.cl, Math.round(7 + (ev.v ?? 0.5) * 6), 240, 0.28);
        this.spawnRing(ev.x, ev.y, 14, 48, ev.cl, 2.2, 0.2);
      } else if (ev.ty === 'smash') {
        this.spawnSparks(ev.x, ev.y, ev.cl, 22, 460, 0.42);
        this.spawnSparks(ev.x, ev.y, '#FFFFFF', 8, 360, 0.28);
        this.spawnRing(ev.x, ev.y, 18, 96, ev.cl, 3.6, 0.3);
        this.shakeMag = Math.max(this.shakeMag, 8.5);
        if (ev.tx) this.spawnText(ev.x, ev.y - 26, ev.tx, ev.cl, 0.78);
      } else if (ev.ty === 'wall' || ev.ty === 'sealed') {
        this.spawnSparks(ev.x, ev.y, ev.cl, 7, 210, 0.24);
        this.spawnRing(ev.x, ev.y, 8, 34, ev.cl, 1.8, 0.16);
      } else if (ev.ty === 'goal') {
        this.spawnSparks(ev.x, ev.y, ev.cl, 38, 560, 0.65);
        this.spawnSparks(ev.x, ev.y, '#FFFFFF', 14, 420, 0.45);
        this.spawnRing(ev.x, ev.y, 20, 170, ev.cl, 4.5, 0.45);
        this.shakeMag = Math.max(this.shakeMag, 14);
        this.goalFlashAlpha = 0.26;
        this.goalFlashColor = ev.cl;
        if (ev.tx) this.spawnText(ev.x * 0.65, ev.y * 0.65, ev.tx, ev.cl, 1.05);
      } else if (ev.ty === 'elim') {
        this.spawnSparks(ev.x, ev.y, ev.cl, 44, 620, 0.78);
        this.spawnRing(ev.x, ev.y, 24, 210, ev.cl, 5, 0.55);
        this.shakeMag = Math.max(this.shakeMag, 16);
        this.goalFlashAlpha = 0.3;
        this.goalFlashColor = ev.cl;
        if (ev.tx) this.spawnText(ev.x * 0.55, ev.y * 0.55, ev.tx, ev.cl, 1.25);
      } else if (ev.ty === 'spawn') {
        this.spawnSparks(0, 0, ev.cl, 20, 320, 0.45);
        this.spawnRing(0, 0, 12, 110, ev.cl, 3.2, 0.38);
        if (ev.tx) this.spawnText(0, -34, ev.tx, ev.cl, 1.05);
      }
    }
  }

  private spawnSparks(
    x: number,
    y: number,
    color: string,
    count: number,
    speed: number,
    maxLife: number
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: maxLife * (0.7 + Math.random() * 0.4),
        maxLife,
        size: 2.2 + Math.random() * 2.8,
        color
      });
    }
  }

  private spawnRing(
    x: number,
    y: number,
    r: number,
    maxR: number,
    color: string,
    width: number,
    maxLife: number
  ): void {
    if (this.rings.length >= 24) this.rings.shift();
    this.rings.push({ x, y, r, maxR, life: maxLife, maxLife, color, width });
  }

  private spawnText(x: number, y: number, text: string, color: string, maxLife: number): void {
    if (this.texts.length >= 10) this.texts.shift();
    this.texts.push({ x, y, text, color, life: maxLife, maxLife });
  }

  public updateEffects(dt: number, snap: HostSnapshotPacket): void {
    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }

    // Update shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rw = this.rings[i];
      rw.life -= dt;
      if (rw.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const prog = 1 - rw.life / rw.maxLife;
      rw.r = rw.r + (rw.maxR - rw.r) * Math.min(1, prog * 0.35 + dt * 6);
    }

    // Update floating callouts
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const ft = this.texts[i];
      ft.life -= dt;
      ft.y -= 28 * dt;
      if (ft.life <= 0) {
        this.texts.splice(i, 1);
      }
    }

    // Decay camera shake & goal flash
    this.shakeMag *= Math.pow(0.001, dt);
    if (this.shakeMag < 0.25) this.shakeMag = 0;
    this.goalFlashAlpha = Math.max(0, this.goalFlashAlpha - dt * 0.75);

    // Update puck motion trails
    const aliveIds = new Set<number>();
    for (const puck of snap.pk) {
      aliveIds.add(puck.id);
      let list = this.trails.get(puck.id);
      if (!list) {
        list = [];
        this.trails.set(puck.id, list);
      }
      list.push({ x: puck.x, y: puck.y });
      if (list.length > 12) list.shift();
    }
    for (const id of this.trails.keys()) {
      if (!aliveIds.has(id)) this.trails.delete(id);
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    cssWidth: number,
    cssHeight: number,
    snap: HostSnapshotPacket,
    selfPlayerId: string,
    nowSec: number
  ): void {
    // 1. Background fill
    ctx.fillStyle = '#050814';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    // Subtle radial arena vignette
    const bgGrad = ctx.createRadialGradient(
      cssWidth * 0.5,
      cssHeight * 0.5,
      40,
      cssWidth * 0.5,
      cssHeight * 0.5,
      Math.max(cssWidth, cssHeight) * 0.65
    );
    bgGrad.addColorStop(0, '#0C1631');
    bgGrad.addColorStop(1, '#040711');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    // Compute world -> screen transform
    const padX = 56;
    const padY = 64;
    const availW = Math.max(200, cssWidth - padX * 2);
    const availH = Math.max(200, cssHeight - padY * 2);
    const worldW = snap.md === 'classic' ? CLASSIC_HALF_W * 2 + 80 : POLY_RADIUS * 2 + 190;
    const worldH = snap.md === 'classic' ? CLASSIC_HALF_H * 2 + 110 : POLY_RADIUS * 2 + 185;
    const scale = Math.min(availW / worldW, availH / worldH);

    const shakeX = this.shakeMag > 0 ? (Math.random() - 0.5) * 2 * this.shakeMag : 0;
    const shakeY = this.shakeMag > 0 ? (Math.random() - 0.5) * 2 * this.shakeMag : 0;
    const cx = cssWidth * 0.5;
    const cy = cssHeight * 0.5 + 10;

    this.lastTransform = { cx, cy, scale, shakeX, shakeY };

    ctx.save();
    ctx.translate(cx + shakeX, cy + shakeY);
    ctx.scale(scale, scale);

    if (snap.md === 'classic') {
      this.drawClassicArena(ctx, snap, selfPlayerId, nowSec);
    } else {
      this.drawPolygonArena(ctx, snap, selfPlayerId, nowSec);
    }

    // Bonus puck portal warning at center
    if (snap.warn > 0.01) {
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 22);
      const r = 18 + (1 - snap.warn) * 34;
      strokeNeonCircle(ctx, 0, 0, r, '#FACC15', 2 + pulse * 1.5, 0.25);
      ctx.fillStyle = '#FACC15';
      ctx.font = '700 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BONUS PUCK', 0, -r - 10);
    }

    // Shockwave rings
    for (const rw of this.rings) {
      const alpha = Math.max(0, rw.life / rw.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.7;
      ctx.strokeStyle = rw.color;
      ctx.lineWidth = rw.width * alpha + 0.8;
      ctx.beginPath();
      ctx.arc(rw.x, rw.y, rw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Pucks + trails
    for (const puck of snap.pk) {
      this.drawPuck(ctx, puck, nowSec);
    }

    // Paddles / Mallets
    if (snap.md === 'classic') {
      for (const p of snap.ps) {
        this.drawClassicMallet(ctx, p, p.id === selfPlayerId, nowSec);
      }
    } else {
      const edges = this.getEdges(snap.ns);
      for (const p of snap.ps) {
        if (p.el) continue;
        const edge = edges[p.si];
        if (edge) {
          this.drawPolygonPaddle(ctx, p, edge, p.id === selfPlayerId, nowSec);
        }
      }
    }

    // Sparks / Particles
    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.45 + 0.55 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating callout texts
    for (const ft of this.texts) {
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 18px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(5, 8, 20, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();

    // Screen-space goal flash
    if (this.goalFlashAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = this.goalFlashAlpha;
      ctx.fillStyle = this.goalFlashColor;
      ctx.fillRect(0, 0, cssWidth, cssHeight);
      ctx.restore();
    }
  }

  private drawClassicArena(
    ctx: CanvasRenderingContext2D,
    snap: HostSnapshotPacket,
    selfPlayerId: string,
    nowSec: number
  ): void {
    const hw = CLASSIC_HALF_W;
    const hh = CLASSIC_HALF_H;
    const cr = CLASSIC_CORNER_R;
    const leftColor = snap.ps[0]?.cl ?? '#22D3EE';
    const rightColor = snap.ps[1]?.cl ?? '#EC4899';

    // Table surface
    ctx.save();
    traceRoundedRect(ctx, -hw, -hh, hw * 2, hh * 2, cr);
    ctx.fillStyle = '#091024';
    ctx.fill();
    ctx.clip();

    // Subtle air-table perforation grid
    ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
    for (let gx = -hw + 40; gx < hw; gx += 48) {
      for (let gy = -hh + 40; gy < hh; gy += 48) {
        ctx.fillRect(gx - 1, gy - 1, 2, 2);
      }
    }

    // Half-court tinted zones
    ctx.fillStyle = leftColor;
    ctx.globalAlpha = 0.035;
    ctx.fillRect(-hw, -hh, hw, hh * 2);
    ctx.fillStyle = rightColor;
    ctx.fillRect(0, -hh, hw, hh * 2);
    ctx.globalAlpha = 1;

    // Center line & face-off circle
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.lineTo(0, hh);
    ctx.stroke();
    ctx.setLineDash([]);

    strokeNeonCircle(ctx, 0, 0, 92, '#38BDF8', 2.2, 0.14);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();

    // Goal crease arcs
    ctx.strokeStyle = leftColor;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-hw, 0, CLASSIC_GOAL_HALF_H + 26, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();

    ctx.strokeStyle = rightColor;
    ctx.beginPath();
    ctx.arc(hw, 0, CLASSIC_GOAL_HALF_H + 26, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();

    // Outer table neon rail
    ctx.save();
    traceRoundedRect(ctx, -hw, -hh, hw * 2, hh * 2, cr);
    ctx.strokeStyle = '#38BDF8';
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#E0F2FE';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Glowing Goal Openings (cut out visually on left and right)
    const pulse = 0.65 + 0.35 * Math.sin(nowSec * 6);
    strokeNeonLine(ctx, -hw, -CLASSIC_GOAL_HALF_H, -hw, CLASSIC_GOAL_HALF_H, leftColor, 4.5, 0.28 * pulse);
    strokeNeonLine(ctx, hw, -CLASSIC_GOAL_HALF_H, hw, CLASSIC_GOAL_HALF_H, rightColor, 4.5, 0.28 * pulse);

    // Goal posts
    const posts: [number, number, string][] = [
      [-hw, -CLASSIC_GOAL_HALF_H, leftColor],
      [-hw, CLASSIC_GOAL_HALF_H, leftColor],
      [hw, -CLASSIC_GOAL_HALF_H, rightColor],
      [hw, CLASSIC_GOAL_HALF_H, rightColor]
    ];
    for (const [px, py, col] of posts) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player labels above table corners
    for (const p of snap.ps) {
      const isLeft = p.si === 0;
      const isSelf = p.id === selfPlayerId;
      ctx.font = '800 18px Inter, system-ui, sans-serif';
      ctx.textAlign = isLeft ? 'left' : 'right';
      ctx.fillStyle = p.cl;
      const label = `${p.nm}${p.bt ? ' [AI]' : ''}${isSelf ? ' • YOU' : ''}`;
      ctx.fillText(label, isLeft ? -hw + 24 : hw - 24, -hh - 18);
    }
  }

  private drawPolygonArena(
    ctx: CanvasRenderingContext2D,
    snap: HostSnapshotPacket,
    selfPlayerId: string,
    nowSec: number
  ): void {
    const edges = this.getEdges(snap.ns);
    if (edges.length === 0) return;

    // 1. Polygon floor fill
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(edges[0].x1, edges[0].y1);
    for (let i = 1; i < edges.length; i++) {
      ctx.lineTo(edges[i].x1, edges[i].y1);
    }
    ctx.closePath();
    ctx.fillStyle = '#080F22';
    ctx.fill();
    ctx.clip();

    // Subtle radial rings + air dots on arena floor
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1.5;
    for (const rr of [90, 190, 290]) {
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Center emblem
    strokeNeonCircle(ctx, 0, 0, 62, '#38BDF8', 1.8, 0.12);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();

    // Sector dividers from center to vertices (very faint)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1.2;
    for (const e of edges) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(e.x1, e.y1);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Draw each wall (Active Goal Wall vs Sealed Bumper Wall)
    const pulse = 0.7 + 0.3 * Math.sin(nowSec * 6.5);
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const owner = snap.ps[i];
      if (!owner) continue;
      const isSelf = owner.id === selfPlayerId;

      if (owner.el) {
        // Sealed solid neon bumper wall
        strokeNeonLine(ctx, e.x1, e.y1, e.x2, e.y2, '#64748B', 4.5, 0.22);
        // Subtle shield chevrons along sealed wall
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(e.x1 + e.nx * 7, e.y1 + e.ny * 7);
        ctx.lineTo(e.x2 + e.nx * 7, e.y2 + e.ny * 7);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // Active corner bumper posts (solid)
        strokeNeonLine(ctx, e.x1, e.y1, e.gx1, e.gy1, owner.cl, 4.2, 0.22);
        strokeNeonLine(ctx, e.gx2, e.gy2, e.x2, e.y2, owner.cl, 4.2, 0.22);

        // Glowing goal laser line (dashed energy beam)
        ctx.save();
        ctx.strokeStyle = owner.cl;
        ctx.globalAlpha = (isSelf ? 0.55 : 0.35) * pulse;
        ctx.lineWidth = isSelf ? 9 : 6;
        ctx.beginPath();
        ctx.moveTo(e.gx1, e.gy1);
        ctx.lineTo(e.gx2, e.gy2);
        ctx.stroke();

        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(e.gx1, e.gy1);
        ctx.lineTo(e.gx2, e.gy2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Goal post caps
        for (const [px, py] of [
          [e.gx1, e.gy1],
          [e.gx2, e.gy2]
        ]) {
          ctx.fillStyle = owner.cl;
          ctx.beginPath();
          ctx.arc(px, py, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(px, py, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Corner vertex node
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.arc(e.x1, e.y1, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Outside-edge player nameplate + life pips
      this.drawPolygonEdgeLabel(ctx, e, owner, snap.sl, isSelf);
    }
  }

  private drawPolygonEdgeLabel(
    ctx: CanvasRenderingContext2D,
    e: PolygonEdge,
    owner: SnapPlayer,
    maxLives: number,
    isSelf: boolean
  ): void {
    const outDist = 34;
    const lx = e.mx - e.nx * outDist;
    const ly = e.my - e.ny * outDist;

    ctx.save();
    ctx.translate(lx, ly);

    // Keep text upright regardless of edge orientation
    let angle = Math.atan2(e.ty, e.tx);
    if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
      angle += Math.PI;
    }
    ctx.rotate(angle);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (owner.el) {
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.fillText(`${owner.nm} • SEALED`, 0, 0);
    } else {
      ctx.font = isSelf ? '800 14px Inter, system-ui, sans-serif' : '700 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = isSelf ? '#FFFFFF' : owner.cl;
      const tag = isSelf ? `★ ${owner.nm} (YOU)` : owner.nm;
      ctx.fillText(tag, 0, -7);

      // Compact life pips (or numeric if > 9)
      if (maxLives <= 9) {
        const pipR = 3.5;
        const gap = 10;
        const totalW = (maxLives - 1) * gap;
        for (let k = 0; k < maxLives; k++) {
          const px = -totalW * 0.5 + k * gap;
          ctx.beginPath();
          ctx.arc(px, 8, pipR, 0, Math.PI * 2);
          if (k < owner.sc) {
            ctx.fillStyle = owner.cl;
            ctx.fill();
          } else {
            ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
            ctx.fill();
          }
        }
      } else {
        ctx.font = '700 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = owner.cl;
        ctx.fillText(`♥ ${owner.sc}/${maxLives}`, 0, 8);
      }
    }
    ctx.restore();
  }

  private drawClassicMallet(
    ctx: CanvasRenderingContext2D,
    p: SnapPlayer,
    isSelf: boolean,
    nowSec: number
  ): void {
    const r = CLASSIC_MALLET_R;
    const isSmashing = p.ln > 0.01;

    // Smash aura
    if (isSmashing) {
      strokeNeonCircle(ctx, p.x, p.y, r + 9 + p.ln * 6, p.cl, 3.2, 0.3);
    }

    // Mallet body
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();

    strokeNeonCircle(ctx, p.x, p.y, r, p.cl, isSmashing ? 4 : 3, 0.25);

    // Inner handle ring
    ctx.strokeStyle = p.cl;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = isSmashing ? '#FFFFFF' : p.cl;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.22, 0, Math.PI * 2);
    ctx.fill();

    // Self ring + smash ready arc
    if (isSelf) {
      const readyFrac = 1 - p.cd;
      ctx.strokeStyle = readyFrac >= 0.99 ? '#34D399' : '#94A3B8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(
        p.x,
        p.y,
        r + 7,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * readyFrac
      );
      ctx.stroke();
      if (readyFrac >= 0.99) {
        const pulse = 0.4 + 0.3 * Math.sin(nowSec * 7);
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  private drawPolygonPaddle(
    ctx: CanvasRenderingContext2D,
    p: SnapPlayer,
    edge: PolygonEdge,
    isSelf: boolean,
    nowSec: number
  ): void {
    const ax = p.x - edge.tx * p.hl;
    const ay = p.y - edge.ty * p.hl;
    const bx = p.x + edge.tx * p.hl;
    const by = p.y + edge.ty * p.hl;
    const isSmashing = p.ln > 0.01;

    // Power-Smash thrust wake behind paddle
    if (isSmashing) {
      const backX = p.x - edge.nx * 24;
      const backY = p.y - edge.ny * 24;
      ctx.save();
      ctx.globalAlpha = 0.32 * p.ln;
      ctx.strokeStyle = p.cl;
      ctx.lineCap = 'round';
      ctx.lineWidth = POLY_PADDLE_THICKNESS + 10;
      ctx.beginPath();
      ctx.moveTo(backX - edge.tx * p.hl * 0.8, backY - edge.ty * p.hl * 0.8);
      ctx.lineTo(backX + edge.tx * p.hl * 0.8, backY + edge.ty * p.hl * 0.8);
      ctx.stroke();
      ctx.restore();
    }

    // Outer neon glow + paddle capsule
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.strokeStyle = p.cl;
    ctx.globalAlpha = isSmashing ? 0.38 : 0.24;
    ctx.lineWidth = POLY_PADDLE_THICKNESS + 14;
    ctx.stroke();

    ctx.globalAlpha = 0.95;
    ctx.lineWidth = POLY_PADDLE_THICKNESS;
    ctx.stroke();

    // Inner bright core stripe
    ctx.globalAlpha = 1;
    ctx.strokeStyle = isSmashing ? '#FFFFFF' : '#F1F5F9';
    ctx.lineWidth = isSmashing ? 7 : 4.5;
    ctx.stroke();
    ctx.restore();

    // Self smash-ready indicator dot on paddle center
    if (isSelf) {
      const ready = p.cd <= 0.02;
      const pulse = ready ? 0.75 + 0.25 * Math.sin(nowSec * 9) : 0.4;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = ready ? '#34D399' : '#64748B';
      ctx.beginPath();
      ctx.arc(p.x - edge.nx * 13, p.y - edge.ny * 13, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawPuck(ctx: CanvasRenderingContext2D, puck: SnapPuck, nowSec: number): void {
    const color =
      puck.kd === 1 ? '#FACC15' : puck.kd === 2 ? '#F472B6' : puck.sm > 0 ? '#38BDF8' : '#22D3EE';

    // Motion trail
    const trail = this.trails.get(puck.id);
    if (trail && trail.length > 1) {
      for (let i = 0; i < trail.length - 1; i++) {
        const frac = (i + 1) / trail.length;
        ctx.save();
        ctx.globalAlpha = frac * (puck.sm > 0 ? 0.42 : 0.22);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(trail[i].x, trail[i].y, puck.r * frac * 0.88, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Super-smash outer ring
    if (puck.sm > 0.05) {
      strokeNeonCircle(ctx, puck.x, puck.y, puck.r + 7, '#FFFFFF', 2.2, 0.28);
    }

    // Puck disc
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(puck.x, puck.y, puck.r, 0, Math.PI * 2);
    ctx.fill();

    strokeNeonCircle(ctx, puck.x, puck.y, puck.r, color, 2.8, 0.28);

    // Inner core + spin indicator notch
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(puck.x, puck.y, puck.r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Spin visual chevron
    const spinAngle = nowSec * (puck.sp * 1.4 + 2.5);
    const sx = puck.x + Math.cos(spinAngle) * (puck.r * 0.65);
    const sy = puck.y + Math.sin(spinAngle) * (puck.r * 0.65);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
    ctx.fill();

    if (puck.kd === 1) {
      ctx.font = '800 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#090D1A';
      ctx.fillText('2X', puck.x, puck.y + 0.5);
    }
  }
}
