import { ARENA } from './arena';
import {
  ARENA_H,
  ARENA_W,
  DODGE_COOLDOWN,
  FLAG_AUTO_RETURN_SEC,
  MAX_PARTICLES,
  PLAYER_RADIUS,
  TEAM_A_COLOR,
  TEAM_B_COLOR,
  WALL_THICKNESS,
  type DomZoneState,
  type FlagState,
  type LoadoutId,
  type PaintballMode,
  type PlayerState,
  type ProjectileState,
  type SplatterStamp
} from './types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface RenderFrameState {
  mode: PaintballMode;
  matchTime: number;
  selfId: string;
  players: PlayerState[];
  projectiles: ProjectileState[];
  flags: FlagState[];
  zones: DomZoneState[];
  mouseArenaX: number;
  mouseArenaY: number;
  mouseInside: boolean;
}

export interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  cssWidth: number;
  cssHeight: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class CyberPaintballRenderer {
  private staticCanvas: HTMLCanvasElement;
  private staticCtx: CanvasRenderingContext2D;
  private splatterCanvas: HTMLCanvasElement;
  private splatterCtx: CanvasRenderingContext2D;

  private particles: Particle[] = [];
  public transform: ViewTransform = {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    cssWidth: 1280,
    cssHeight: 720
  };

  constructor() {
    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = ARENA_W;
    this.staticCanvas.height = ARENA_H;
    this.staticCtx = this.staticCanvas.getContext('2d')!;

    this.splatterCanvas = document.createElement('canvas');
    this.splatterCanvas.width = ARENA_W;
    this.splatterCanvas.height = ARENA_H;
    this.splatterCtx = this.splatterCanvas.getContext('2d')!;

    this.bakeStaticArena();
  }

  private bakeStaticArena(): void {
    const ctx = this.staticCtx;
    const W = ARENA_W;
    const H = ARENA_H;
    const wall = WALL_THICKNESS;

    // 1. Deep cyber speedball turf base
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, W, H);

    // Subtle radial arena spotlight (baked once)
    const floorGrad = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 1080);
    floorGrad.addColorStop(0, '#0f172a');
    floorGrad.addColorStop(0.65, '#090e1c');
    floorGrad.addColorStop(1, '#050811');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(wall, wall, W - wall * 2, H - wall * 2);

    // 2. Team Endzone Tints (Left Cyan, Right Magenta)
    const leftGrad = ctx.createLinearGradient(wall, 0, 360, 0);
    leftGrad.addColorStop(0, 'rgba(34, 211, 238, 0.14)');
    leftGrad.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = leftGrad;
    ctx.fillRect(wall, wall, 330, H - wall * 2);

    const rightGrad = ctx.createLinearGradient(W - wall, 0, W - 360, 0);
    rightGrad.addColorStop(0, 'rgba(251, 113, 133, 0.14)');
    rightGrad.addColorStop(1, 'rgba(251, 113, 133, 0)');
    ctx.fillStyle = rightGrad;
    ctx.fillRect(W - wall - 330, wall, 330, H - wall * 2);

    // 3. Tactical Speedball Grid & Court Lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = wall + 60; x < W - wall; x += 60) {
      ctx.moveTo(x, wall);
      ctx.lineTo(x, H - wall);
    }
    for (let y = wall + 60; y < H - wall; y += 60) {
      ctx.moveTo(wall, y);
      ctx.lineTo(W - wall, y);
    }
    ctx.stroke();

    // Center court dividing line & tactical rings
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.18)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(W / 2, wall);
    ctx.lineTo(W / 2, H - wall);
    ctx.stroke();
    ctx.setLineDash([]);

    // Lane guide lines (Top Snake & Bottom Dorito lanes)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(280, 175);
    ctx.lineTo(W - 280, 175);
    ctx.moveTo(280, H - 175);
    ctx.lineTo(W - 280, H - 175);
    ctx.stroke();

    // Team base rings
    this.drawBasePad(ctx, ARENA.flagA.x, ARENA.flagA.y, TEAM_A_COLOR, 'CYAN BASE');
    this.drawBasePad(ctx, ARENA.flagB.x, ARENA.flagB.y, TEAM_B_COLOR, 'MAGENTA BASE');

    // 4. Baked static drop-shadows under bunkers (zero runtime shadowBlur!)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    for (const b of ARENA.bunkers) {
      ctx.beginPath();
      for (let i = 0; i < b.verts.length; i++) {
        const v = b.verts[i];
        if (i === 0) ctx.moveTo(v.x + 8, v.y + 10);
        else ctx.lineTo(v.x + 8, v.y + 10);
      }
      ctx.closePath();
      ctx.fill();
    }

    // 5. Outer Perimeter Walls with Neon Trim
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, wall);
    ctx.fillRect(0, H - wall, W, wall);
    ctx.fillRect(0, 0, wall, H);
    ctx.fillRect(W - wall, 0, wall, H);

    // Inner glowing wall border (Cyan left half, Magenta right half)
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
    ctx.beginPath();
    ctx.moveTo(W / 2, wall);
    ctx.lineTo(wall, wall);
    ctx.lineTo(wall, H - wall);
    ctx.lineTo(W / 2, H - wall);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)';
    ctx.beginPath();
    ctx.moveTo(W / 2, wall);
    ctx.lineTo(W - wall, wall);
    ctx.lineTo(W - wall, H - wall);
    ctx.lineTo(W / 2, H - wall);
    ctx.stroke();
  }

  private drawBasePad(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
    label: string
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 52, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.12;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.45;
    ctx.fillStyle = color;
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + 68);
    ctx.restore();
  }

  /**
   * Zero-lag persistent paint splatter stamping!
   * Drawn ONCE onto the offscreen splatterCanvas and blitted every frame at O(1) cost.
   */
  public stampSplatter(stamp: SplatterStamp): void {
    const ctx = this.splatterCtx;
    const rng = mulberry32(stamp.seed || 1337);
    const { x, y, color, size, kind } = stamp;

    ctx.save();
    ctx.fillStyle = color;

    if (kind === 'drop') {
      ctx.globalAlpha = 0.62;
      ctx.beginPath();
      ctx.arc(x, y, size * (0.45 + rng() * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Core organic paint splat (overlapping lobes)
    const lobes = kind === 'kill' ? 9 : kind === 'hit' ? 6 : 5;
    ctx.globalAlpha = kind === 'kill' ? 0.78 : 0.68;

    ctx.beginPath();
    ctx.arc(x, y, size * 0.52, 0, Math.PI * 2);
    for (let i = 0; i < lobes; i++) {
      const ang = (i / lobes) * Math.PI * 2 + (rng() - 0.5) * 0.55;
      const dist = size * (0.28 + rng() * 0.52);
      const r = size * (0.18 + rng() * 0.34);
      ctx.moveTo(x + Math.cos(ang) * dist + r, y + Math.sin(ang) * dist);
      ctx.arc(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, r, 0, Math.PI * 2);
    }
    ctx.fill();

    // Radial spray droplets
    const drops = kind === 'kill' ? 14 : 7;
    ctx.globalAlpha = 0.74;
    ctx.beginPath();
    for (let i = 0; i < drops; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = size * (0.7 + rng() * (kind === 'kill' ? 1.45 : 1.05));
      const r = Math.max(1.5, size * (0.06 + rng() * 0.14));
      const dx = x + Math.cos(ang) * dist;
      const dy = y + Math.sin(ang) * dist;
      ctx.moveTo(dx + r, dy);
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
    }
    ctx.fill();

    // Subtle glossy wet-paint specular fleck
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(x - size * 0.14, y - size * 0.14, Math.max(1.5, size * 0.16), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Also spawn dynamic airborne paint mist particles
    this.spawnSplashParticles(x, y, color, kind === 'kill' ? 14 : 5);
  }

  public clearSplatters(): void {
    this.splatterCtx.clearRect(0, 0, ARENA_W, ARENA_H);
    this.particles.length = 0;
  }

  public spawnSplashParticles(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 240;
      const maxLife = 0.18 + Math.random() * 0.26;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 2 + Math.random() * 3.5,
        color,
        life: maxLife,
        maxLife
      });
    }
  }

  public resize(canvas: HTMLCanvasElement, cssWidth: number, cssHeight: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(320, Math.floor(cssWidth));
    const h = Math.max(240, Math.floor(cssHeight));
    const pxW = Math.floor(w * dpr);
    const pxH = Math.floor(h * dpr);

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    const scale = Math.min(w / ARENA_W, h / ARENA_H);
    const offsetX = (w - ARENA_W * scale) * 0.5;
    const offsetY = (h - ARENA_H * scale) * 0.5;

    this.transform = { scale, offsetX, offsetY, cssWidth: w, cssHeight: h };
  }

  public screenToArena(clientX: number, clientY: number, rect: DOMRect): { x: number; y: number } {
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { scale, offsetX, offsetY } = this.transform;
    return {
      x: (sx - offsetX) / (scale || 1),
      y: (sy - offsetY) / (scale || 1)
    };
  }

  public render(
    canvas: HTMLCanvasElement,
    state: RenderFrameState,
    dt: number
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const { scale, offsetX, offsetY, cssWidth, cssHeight } = this.transform;

    // Step particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.91;
      pt.vy *= 0.91;
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
      }
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#03060c';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // 1. Blit pre-baked static arena (O(1))
    ctx.drawImage(this.staticCanvas, 0, 0);

    // 2. Blit persistent paint splatters (O(1) — thousands of splatters at zero extra cost!)
    ctx.drawImage(this.splatterCanvas, 0, 0);

    // 3. Domination Zones (glowing pads)
    if (state.mode === 'Domination') {
      this.drawDomZones(ctx, state.zones, state.matchTime);
    }

    // 4. Inflatable / Angled Speedball Bunkers (drawn clean with slight top bevel)
    this.drawBunkers(ctx);

    // 5. CTF Flags
    if (state.mode === 'Capture the Flag') {
      this.drawFlags(ctx, state.flags, state.matchTime);
    }

    // 6. Projectiles
    this.drawProjectiles(ctx, state.projectiles);

    // 7. Players
    const carriedBy = new Map<string, 'A' | 'B'>();
    if (state.mode === 'Capture the Flag') {
      for (const f of state.flags) {
        if (f.status === 'carried' && f.carrierId) {
          carriedBy.set(f.carrierId, f.team);
        }
      }
    }
    for (const p of state.players) {
      if (!p.alive) continue;
      this.drawPlayer(ctx, p, p.id === state.selfId, carriedBy.get(p.id) ?? null, state.matchTime);
    }

    // 8. Airborne Paint Mist Particles
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 9. Crisp Tactical Reticle
    if (state.mouseInside) {
      const self = state.players.find((p) => p.id === state.selfId);
      this.drawReticle(ctx, state.mouseArenaX, state.mouseArenaY, self ?? null);
    }

    ctx.restore();
  }

  private drawBunkers(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < ARENA.bunkers.length; i++) {
      const b = ARENA.bunkers[i];
      const verts = b.verts;

      // Bunker body
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let j = 1; j < verts.length; j++) {
        ctx.lineTo(verts[j].x, verts[j].y);
      }
      ctx.closePath();

      ctx.fillStyle = '#131c31';
      ctx.fill();

      // Subtle inflatable speedball inner highlight
      ctx.strokeStyle = b.accent;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Inner bevel cap
      ctx.beginPath();
      for (let j = 0; j < verts.length; j++) {
        const vx = b.cx + (verts[j].x - b.cx) * 0.72;
        const vy = b.cy + (verts[j].y - b.cy) * 0.72;
        if (j === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fillStyle = '#1b2742';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private drawDomZones(
    ctx: CanvasRenderingContext2D,
    zones: DomZoneState[],
    matchTime: number
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(matchTime * 5);

    for (const z of zones) {
      const baseColor =
        z.owner === 'A'
          ? TEAM_A_COLOR
          : z.owner === 'B'
            ? TEAM_B_COLOR
            : '#94a3b8';

      // Outer zone ring
      ctx.save();
      ctx.fillStyle = baseColor;
      ctx.globalAlpha = z.owner ? 0.13 + pulse * 0.05 : 0.07;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.fill();

      // Base border
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = z.contested ? '#fbbf24' : baseColor;
      ctx.lineWidth = z.contested ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.stroke();

      // Progress arc
      const absP = Math.abs(z.progress);
      if (absP > 0.02) {
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = z.progress < 0 ? TEAM_A_COLOR : TEAM_B_COLOR;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(
          z.x,
          z.y,
          z.radius - 7,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * absP
        );
        ctx.stroke();
      }

      // Label
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = z.contested ? '#fbbf24' : baseColor;
      ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(z.id, z.x, z.y);

      if (z.contested) {
        ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText('CONTESTED', z.x, z.y + 24);
      }
      ctx.restore();
    }
  }

  private drawFlags(
    ctx: CanvasRenderingContext2D,
    flags: FlagState[],
    matchTime: number
  ): void {
    const wave = Math.sin(matchTime * 7) * 4;

    for (const f of flags) {
      const color = f.team === 'A' ? TEAM_A_COLOR : TEAM_B_COLOR;

      // Pedestal ring at home
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(f.homeX, f.homeY, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (f.status === 'carried') continue;

      ctx.save();
      // Pulsing beacon ring
      const pulseR = 22 + Math.sin(matchTime * 5) * 4;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(f.x, f.y, pulseR, 0, Math.PI * 2);
      ctx.stroke();

      // Drop auto-return countdown arc
      if (f.status === 'dropped' && f.dropTimer > 0) {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(
          f.x,
          f.y,
          29,
          -Math.PI / 2,
          -Math.PI / 2 + (Math.PI * 2 * f.dropTimer) / FLAG_AUTO_RETURN_SEC
        );
        ctx.stroke();
      }

      // Flag pole & waving neon pennant
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y + 12);
      ctx.lineTo(f.x, f.y - 24);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(f.x + 1, f.y - 23);
      ctx.lineTo(f.x + 26, f.y - 16 + wave * 0.5);
      ctx.lineTo(f.x + 1, f.y - 7);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(f.x, f.y + 12, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    projectiles: ProjectileState[]
  ): void {
    for (let i = 0; i < projectiles.length; i++) {
      const pr = projectiles[i];
      const spd = Math.hypot(pr.vx, pr.vy) || 1;
      const tailLen = pr.loadout === 'sniper' ? 38 : 16;
      const tx = pr.x - (pr.vx / spd) * tailLen;
      const ty = pr.y - (pr.vy / spd) * tailLen;

      // Velocity streak
      ctx.strokeStyle = pr.color;
      ctx.globalAlpha = pr.loadout === 'sniper' ? 0.8 : 0.55;
      ctx.lineWidth = pr.radius * 1.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(pr.x, pr.y);
      ctx.stroke();

      // Bright paintball core
      ctx.globalAlpha = 1;
      ctx.fillStyle = pr.color;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    p: PlayerState,
    isSelf: boolean,
    carryingFlagTeam: 'A' | 'B' | null,
    matchTime: number
  ): void {
    const rolling = p.rollTimer > 0;
    const invuln = p.invulnTimer > 0;

    ctx.save();

    // Dodge-roll afterimage ghost
    if (rolling) {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x - p.vx * 0.032, p.y - p.vy * 0.032, PLAYER_RADIUS * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.arc(p.x - p.vx * 0.06, p.y - p.vy * 0.06, PLAYER_RADIUS * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.translate(p.x, p.y);

    // Self highlight ring or invulnerability halo
    if (isSelf) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (rolling || invuln) {
      ctx.strokeStyle = rolling ? '#f8fafc' : p.color;
      ctx.globalAlpha = rolling ? 0.85 : 0.45 + 0.3 * Math.sin(matchTime * 18);
      ctx.lineWidth = 2.5;
      ctx.setLineDash(rolling ? [6, 4] : [4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // Rotate for body & marker
    ctx.save();
    ctx.rotate(p.aimAngle);

    // Paintball Marker Barrel (distinct silhouette per loadout)
    this.drawMarkerSilhouette(ctx, p.loadout, p.color);

    // Cyber-paintballer body
    ctx.fillStyle = p.hitFlash > 0 ? '#ffffff' : '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Neon team armor rim
    ctx.strokeStyle = p.hitFlash > 0 ? '#ffffff' : p.color;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Paintball mask / visor
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(6, 0, 7.5, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(8.5, -2, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.restore(); // undo rotation

    // Flag carrier glowing pennant badge
    if (carryingFlagTeam) {
      const fColor = carryingFlagTeam === 'A' ? TEAM_A_COLOR : TEAM_B_COLOR;
      ctx.fillStyle = fColor;
      ctx.beginPath();
      ctx.moveTo(0, -PLAYER_RADIUS - 26);
      ctx.lineTo(14, -PLAYER_RADIUS - 21);
      ctx.lineTo(0, -PLAYER_RADIUS - 15);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -PLAYER_RADIUS - 27);
      ctx.lineTo(0, -PLAYER_RADIUS - 10);
      ctx.stroke();
    }

    // Compact HP bar (when damaged or self)
    if (p.hp < p.maxHp || isSelf) {
      const barW = 34;
      const barH = 4;
      const bx = -barW / 2;
      const by = PLAYER_RADIUS + 8;
      ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = p.hp > 40 ? p.color : '#f59e0b';
      ctx.fillRect(bx, by, barW * Math.max(0, p.hp / p.maxHp), barH);
    }

    // Player name tag
    ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isSelf ? '#ffffff' : 'rgba(226, 232, 240, 0.85)';
    ctx.fillText(p.name, 0, -PLAYER_RADIUS - (carryingFlagTeam ? 30 : 9));

    ctx.restore();
  }

  private drawMarkerSilhouette(
    ctx: CanvasRenderingContext2D,
    loadout: LoadoutId,
    color: string
  ): void {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;

    if (loadout === 'smg') {
      // Compact rapid barrel + side hopper
      ctx.fillRect(8, -3.5, 17, 7);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(13, -7, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (loadout === 'shotgun') {
      // Wide triple-barrel paint scattergun
      ctx.fillRect(8, -6.5, 18, 13);
      ctx.fillStyle = color;
      ctx.fillRect(22, -5.5, 5, 3);
      ctx.fillRect(22, -1.5, 5, 3);
      ctx.fillRect(22, 2.5, 5, 3);
    } else if (loadout === 'sniper') {
      // Long glowing rail barrel
      ctx.fillRect(8, -3, 28, 6);
      ctx.fillStyle = color;
      ctx.fillRect(14, -1.2, 22, 2.4);
    } else {
      // Tactical burst rifle
      ctx.fillRect(8, -4, 23, 8);
      ctx.fillStyle = color;
      ctx.fillRect(18, -2, 11, 4);
    }
  }

  private drawReticle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    self: PlayerState | null
  ): void {
    ctx.save();
    ctx.translate(x, y);

    const color = self?.color ?? '#22d3ee';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;

    // Crosshair ticks
    const gap = 6;
    const len = 7;
    ctx.beginPath();
    ctx.moveTo(-gap - len, 0);
    ctx.lineTo(-gap, 0);
    ctx.moveTo(gap, 0);
    ctx.lineTo(gap + len, 0);
    ctx.moveTo(0, -gap - len);
    ctx.lineTo(0, -gap);
    ctx.moveTo(0, gap);
    ctx.lineTo(0, gap + len);
    ctx.stroke();

    // Center dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Dodge-roll cooldown arc around reticle
    if (self && self.rollCooldown > 0) {
      const pct = 1 - Math.min(1, self.rollCooldown / DODGE_COOLDOWN);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
      ctx.stroke();
    }

    ctx.restore();
  }
}
