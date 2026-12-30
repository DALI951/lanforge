import { getRailPerimeter, ghostTargetTile, railDistToWorld } from './grid';
import {
  CURSE_LABELS,
  POWERUP_INFO,
  TILE_CRATE,
  TILE_IRON,
  TILE_WALL,
  type BombEntity,
  type FlameTile,
  type PlayerEntity,
  type PowerUpEntity,
  type RenderState,
  type SimEvent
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
  kind: 'spark' | 'smoke' | 'debris' | 'ring' | 'ember';
  rot: number;
  vrot: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface ScorchDecal {
  x: number;
  y: number;
  alpha: number;
}

interface AmbientEmber {
  x: number; // 0..1 normalized canvas
  y: number;
  vy: number;
  vx: number;
  size: number;
  alpha: number;
  phase: number;
}

export class BlastGridRenderer {
  private particles: Particle[] = [];
  private texts: FloatingText[] = [];
  private scorches: ScorchDecal[] = [];
  private embers: AmbientEmber[] = [];
  private shakeMag = 0;
  private shakeX = 0;
  private shakeY = 0;
  private flashAlpha = 0;
  private flashColor = '#FB923C';
  private time = 0;
  private lastRoundSeen = 0;

  constructor() {
    for (let i = 0; i < 34; i++) {
      this.embers.push({
        x: Math.random(),
        y: Math.random(),
        vy: 0.015 + Math.random() * 0.035,
        vx: (Math.random() - 0.5) * 0.014,
        size: 1 + Math.random() * 2.1,
        alpha: 0.14 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  resetArenaEffects(): void {
    this.particles = [];
    this.texts = [];
    this.scorches = [];
    this.shakeMag = 0;
    this.flashAlpha = 0;
  }

  handleEvent(ev: SimEvent, reducedMotion: boolean): void {
    const mult = reducedMotion ? 0.25 : 1;
    switch (ev.kind) {
      case 'explode': {
        const power = ev.power ?? 1;
        this.shakeMag = Math.min(18, Math.max(this.shakeMag, (4.8 + power * 2.1) * mult));
        this.flashAlpha = Math.max(this.flashAlpha, Math.min(0.24, (0.06 + power * 0.028) * mult));
        this.flashColor = ev.color || '#FB923C';
        if (ev.x !== undefined && ev.y !== undefined) {
          this.scorches.push({ x: Math.floor(ev.x), y: Math.floor(ev.y), alpha: 0.45 });
          if (this.scorches.length > 75) this.scorches.shift();
          this.spawnBurst(ev.x, ev.y, 12 + power * 3, ev.color || '#FB923C', 'spark', 4.6);
          this.spawnRing(ev.x, ev.y, ev.color || '#FDBA74', 1.45);
          if (ev.text) {
            this.spawnText(ev.x, ev.y - 0.4, ev.text, '#FDE047', 1.15);
          }
        }
        break;
      }
      case 'crateBreak':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 9, '#D97706', 'debris', 3.4);
          this.spawnBurst(ev.x, ev.y, 4, '#52525B', 'smoke', 1.4);
        }
        break;
      case 'ironSlam':
        this.shakeMag = Math.min(16, Math.max(this.shakeMag, 6.2 * mult));
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 10, '#FACC15', 'spark', 3.2);
          this.spawnBurst(ev.x, ev.y, 7, '#78716C', 'smoke', 1.8);
          this.spawnRing(ev.x, ev.y, '#FACC15', 1.25);
        }
        break;
      case 'death':
        this.shakeMag = Math.min(18, Math.max(this.shakeMag, 8.5 * mult));
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 24, ev.color || '#F43F5E', 'spark', 5.2);
          this.spawnRing(ev.x, ev.y, ev.color || '#F43F5E', 1.9);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.55, ev.text, ev.color || '#FDA4AF', 1.2);
        }
        break;
      case 'shieldBreak':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 16, '#34D399', 'spark', 4.4);
          this.spawnRing(ev.x, ev.y, '#34D399', 1.5);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.5, ev.text, '#6EE7B7', 1.05);
        }
        break;
      case 'pickup':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 10, ev.color || '#38BDF8', 'ember', 2.8);
          this.spawnRing(ev.x, ev.y, ev.color || '#38BDF8', 0.95);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.45, ev.text, ev.color || '#FFFFFF', 0.95);
        }
        break;
      case 'curse':
      case 'cursePass':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 12, '#F43F5E', 'spark', 3.4);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.55, ev.text, '#FDA4AF', 1.0);
        }
        break;
      case 'kick':
      case 'throw':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 6, ev.color || '#FACC15', 'spark', 2.5);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.35, ev.text, ev.color || '#FDE047', 0.85);
        }
        break;
      case 'ghostLob':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnRing(ev.x, ev.y, '#A78BFA', 1.1);
        }
        break;
      case 'powerupBurn':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 7, '#FB923C', 'smoke', 1.5);
        }
        break;
      case 'suddenDeath':
        this.shakeMag = Math.max(this.shakeMag, 9 * mult);
        this.flashAlpha = Math.max(this.flashAlpha, 0.22 * mult);
        this.flashColor = '#F43F5E';
        break;
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    count: number,
    color: string,
    kind: Particle['kind'],
    speed: number
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      const maxLife = kind === 'smoke' ? 0.55 + Math.random() * 0.35 : 0.28 + Math.random() * 0.34;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (kind === 'debris' ? 1.1 : 0),
        life: maxLife,
        maxLife,
        size: kind === 'debris' ? 0.1 + Math.random() * 0.1 : kind === 'smoke' ? 0.22 + Math.random() * 0.16 : 0.06 + Math.random() * 0.08,
        color,
        kind,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10
      });
    }
  }

  private spawnRing(x: number, y: number, color: string, size: number): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.34,
      maxLife: 0.34,
      size,
      color,
      kind: 'ring',
      rot: 0,
      vrot: 0
    });
  }

  private spawnText(x: number, y: number, text: string, color: string, scale = 1): void {
    this.texts.push({
      x,
      y,
      text,
      color,
      life: 0.92,
      maxLife: 0.92,
      scale
    });
  }

  render(
    ctx: CanvasRenderingContext2D,
    canvasW: number,
    canvasH: number,
    state: RenderState,
    selfId: string,
    dt: number,
    reducedMotion: boolean
  ): void {
    this.time += dt;
    if (state.round !== this.lastRoundSeen) {
      this.lastRoundSeen = state.round;
      this.resetArenaEffects();
    }

    // Update particles & camera shake
    this.updateFX(dt, reducedMotion);

    // Clear with warm ember-obsidian industrial background
    const bgGrad = ctx.createRadialGradient(
      canvasW * 0.5,
      canvasH * 0.42,
      canvasW * 0.08,
      canvasW * 0.5,
      canvasH * 0.5,
      Math.max(canvasW, canvasH) * 0.72
    );
    bgGrad.addColorStop(0, '#221319');
    bgGrad.addColorStop(0.55, '#120A0E');
    bgGrad.addColorStop(1, '#080407');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Ambient floating ember motes
    if (!reducedMotion) {
      for (const m of this.embers) {
        m.y -= m.vy * dt;
        m.x += (m.vx + Math.sin(this.time * 1.4 + m.phase) * 0.008) * dt;
        if (m.y < -0.02) {
          m.y = 1.02;
          m.x = Math.random();
        }
        if (m.x < -0.02) m.x = 1.02;
        if (m.x > 1.02) m.x = -0.02;
        ctx.fillStyle = `rgba(251, 146, 60, ${m.alpha * (0.65 + 0.35 * Math.sin(this.time * 3 + m.phase))})`;
        ctx.beginPath();
        ctx.arc(m.x * canvasW, m.y * canvasH, m.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Compute centered arena transform (reserve space for outer revenge rail track!)
    const railPad = state.settings.revengeCarts ? 2.15 : 0.9;
    const totalCols = state.width + railPad * 2;
    const totalRows = state.height + railPad * 2;
    const tile = Math.floor(Math.min((canvasW - 24) / totalCols, (canvasH - 20) / totalRows));
    const clampedTile = Math.max(20, tile);

    const gridW = state.width * clampedTile;
    const gridH = state.height * clampedTile;
    const ox = Math.floor((canvasW - gridW) / 2 + this.shakeX);
    const oy = Math.floor((canvasH - gridH) / 2 + this.shakeY);

    ctx.save();
    ctx.translate(ox, oy);

    // 1. Arena floor plate & outer shadow
    this.drawArenaDropShadow(ctx, gridW, gridH, clampedTile);

    // 2. Outer Revenge Cart Rail Track
    if (state.settings.revengeCarts) {
      this.drawRevengeRail(ctx, state.width, state.height, clampedTile);
    }

    // 3. Floor checkerboard + subtle forge ticks
    this.drawFloor(ctx, state, clampedTile);

    // 4. Fading scorch decals
    this.drawScorches(ctx, clampedTile);

    // 5. Dynamic warm glow bounce under bombs & flames
    this.drawDynamicGlows(ctx, state, clampedTile);

    // 6. Sudden-death falling tile danger telegraphs
    this.drawFallingWarnings(ctx, state, clampedTile);

    // 7. Exposed Power-Ups
    for (const pu of state.powerups) {
      this.drawPowerUp(ctx, pu, clampedTile);
    }

    // 8. Static Walls, Crates, Iron Blocks (sorted row-by-row for subtle 2.5D bevel overlap)
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const t = state.tiles[y * state.width + x];
        if (t === TILE_WALL) {
          this.drawSteelPillar(ctx, x, y, clampedTile, x === 0 || y === 0 || x === state.width - 1 || y === state.height - 1);
        } else if (t === TILE_CRATE) {
          this.drawCrate(ctx, x, y, clampedTile);
        } else if (t === TILE_IRON) {
          this.drawIronBlock(ctx, x, y, clampedTile);
        }
      }
    }

    // 9. Ghost reticle target for local player (if in revenge cart!)
    const me = state.players.find((p) => p.id === selfId);
    if (me && !me.alive && me.ghost && state.settings.revengeCarts) {
      this.drawGhostReticle(ctx, me, state, clampedTile);
    }

    // 10. Ground Bombs (non-flying)
    for (const b of state.bombs) {
      if (!b.flying) this.drawBomb(ctx, b, clampedTile);
    }

    // 11. Plasma Flames
    this.drawFlames(ctx, state.flames, clampedTile);

    // 12. Living Players (Y-sorted so lower characters overlap neatly)
    const living = state.players.filter((p) => p.alive).sort((a, b) => a.y - b.y);
    for (const p of living) {
      this.drawPlayer(ctx, p, p.id === selfId, clampedTile);
    }

    // 13. Flying Bombs (drawn ABOVE walls/crates with parabolic Z shadow!)
    for (const b of state.bombs) {
      if (b.flying) this.drawBomb(ctx, b, clampedTile);
    }

    // 14. Descending Sudden-Death Iron Blocks
    this.drawFallingSlams(ctx, state, clampedTile);

    // 15. Ghost Revenge Rail Carts
    if (state.settings.revengeCarts) {
      for (const p of state.players) {
        if (!p.alive && p.ghost) {
          this.drawGhostCart(ctx, p, p.id === selfId, state.width, state.height, clampedTile);
        }
      }
    }

    // 16. World-space particles & floating callout texts
    this.drawParticles(ctx, clampedTile);
    this.drawFloatingTexts(ctx, clampedTile);

    // 17. Subtle arena vignette rim when sudden death is active
    if (state.suddenDeathStarted && state.phase === 'playing') {
      const pulse = 0.25 + 0.16 * Math.sin(this.time * 6.5);
      ctx.strokeStyle = `rgba(244, 63, 94, ${pulse})`;
      ctx.lineWidth = Math.max(3, clampedTile * 0.1);
      ctx.strokeRect(-2, -2, gridW + 4, gridH + 4);
    }

    ctx.restore();

    // Screen-space explosion flash
    if (this.flashAlpha > 0.005) {
      ctx.fillStyle = this.hexWithAlpha(this.flashColor, this.flashAlpha);
      ctx.fillRect(0, 0, canvasW, canvasH);
    }
  }

  private updateFX(dt: number, reducedMotion: boolean): void {
    if (this.shakeMag > 0.05) {
      const decay = Math.pow(0.002, dt);
      this.shakeMag *= decay;
      if (reducedMotion) {
        this.shakeX = 0;
        this.shakeY = 0;
      } else {
        this.shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
        this.shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
      }
    } else {
      this.shakeMag = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }

    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.45);
    }

    for (let i = this.scorches.length - 1; i >= 0; i--) {
      this.scorches[i].alpha -= dt * 0.015;
      if (this.scorches[i].alpha <= 0.01) this.scorches.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'debris') {
        p.vy += 8.5 * dt;
      } else if (p.kind === 'spark' || p.kind === 'ember') {
        p.vx *= Math.pow(0.18, dt);
        p.vy *= Math.pow(0.18, dt);
      } else if (p.kind === 'smoke') {
        p.vy -= 0.9 * dt;
      }
      p.rot += p.vrot * dt;
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const tx = this.texts[i];
      tx.life -= dt;
      if (tx.life <= 0) {
        this.texts.splice(i, 1);
        continue;
      }
      tx.y -= dt * 1.15;
    }
  }

  private drawArenaDropShadow(ctx: CanvasRenderingContext2D, gridW: number, gridH: number, tile: number): void {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    this.roundRect(ctx, -tile * 0.14, tile * 0.16, gridW + tile * 0.28, gridH + tile * 0.22, tile * 0.35);
    ctx.fill();
    ctx.restore();
  }

  private drawRevengeRail(ctx: CanvasRenderingContext2D, width: number, height: number, tile: number): void {
    const off = 0.6 * tile;
    const x0 = -off;
    const y0 = -off;
    const rw = width * tile + off * 2;
    const rh = height * tile + off * 2;

    ctx.save();
    // Outer track bed
    ctx.strokeStyle = 'rgba(42, 34, 52, 0.85)';
    ctx.lineWidth = Math.max(8, tile * 0.26);
    this.roundRect(ctx, x0, y0, rw, rh, tile * 0.38);
    ctx.stroke();

    // Inner glowing metallic rails
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.26)';
    ctx.lineWidth = Math.max(2, tile * 0.06);
    this.roundRect(ctx, x0, y0, rw, rh, tile * 0.38);
    ctx.stroke();

    // Animated dashed energy pulse along the rail
    ctx.setLineDash([tile * 0.28, tile * 0.52]);
    ctx.lineDashOffset = -this.time * tile * 0.9;
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.42)';
    ctx.lineWidth = Math.max(1.5, tile * 0.045);
    this.roundRect(ctx, x0, y0, rw, rh, tile * 0.38);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawFloor(ctx: CanvasRenderingContext2D, state: RenderState, tile: number): void {
    const { width, height } = state;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = x * tile;
        const py = y * tile;
        const alt = (x + y) % 2 === 0;
        ctx.fillStyle = alt ? '#1A1319' : '#211820';
        ctx.fillRect(px, py, tile + 0.5, tile + 0.5);

        // Subtle recessed grout bevel
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.028)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 1, py + 1, tile - 2, tile - 2);

        // Faint tactical crosshair dot on corridor intersections
        if (x > 0 && y > 0 && x < width - 1 && y < height - 1 && x % 2 === 1 && y % 2 === 1) {
          ctx.fillStyle = 'rgba(251, 146, 60, 0.075)';
          ctx.beginPath();
          ctx.arc(px + tile * 0.5, py + tile * 0.5, Math.max(1.5, tile * 0.05), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  private drawScorches(ctx: CanvasRenderingContext2D, tile: number): void {
    for (const s of this.scorches) {
      const cx = (s.x + 0.5) * tile;
      const cy = (s.y + 0.5) * tile;
      const g = ctx.createRadialGradient(cx, cy, tile * 0.05, cx, cy, tile * 0.62);
      g.addColorStop(0, `rgba(10, 6, 8, ${s.alpha})`);
      g.addColorStop(1, 'rgba(10, 6, 8, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - tile * 0.65, cy - tile * 0.65, tile * 1.3, tile * 1.3);
    }
  }

  private drawDynamicGlows(ctx: CanvasRenderingContext2D, state: RenderState, tile: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of state.flames) {
      const ratio = Math.max(0, f.timer / Math.max(0.01, f.maxTimer));
      const cx = (f.x + 0.5) * tile;
      const cy = (f.y + 0.5) * tile;
      const r = tile * 1.15;
      const g = ctx.createRadialGradient(cx, cy, tile * 0.05, cx, cy, r);
      const rgb = f.isGhost ? '167, 139, 250' : '251, 146, 60';
      g.addColorStop(0, `rgba(${rgb}, ${0.24 * ratio})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }

    for (const b of state.bombs) {
      if (b.flying) continue;
      const urgency = b.remote ? 0.45 + 0.35 * Math.sin(this.time * 9) : Math.max(0, 1 - b.fuse / Math.max(0.1, b.maxFuse));
      if (urgency < 0.35 && !b.isGhost) continue;
      const cx = b.x * tile;
      const cy = b.y * tile;
      const r = tile * (0.8 + urgency * 0.45);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      const rgb = b.isGhost ? '192, 132, 252' : b.remote ? '192, 132, 252' : '244, 63, 94';
      g.addColorStop(0, `rgba(${rgb}, ${0.14 + urgency * 0.16})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  private drawSteelPillar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    tile: number,
    isBorder: boolean
  ): void {
    const px = x * tile;
    const py = y * tile;
    const pad = isBorder ? 1 : Math.max(1.5, tile * 0.04);
    const w = tile - pad * 2;
    const h = tile - pad * 2;
    const rad = Math.max(3, tile * 0.13);

    // Lower skirt (2.5D thickness)
    ctx.fillStyle = '#150F16';
    this.roundRect(ctx, px + pad, py + pad + 2, w, h, rad);
    ctx.fill();

    // Base steel body
    const faceGrad = ctx.createLinearGradient(px, py, px + tile, py + tile);
    if (isBorder) {
      faceGrad.addColorStop(0, '#3D3340');
      faceGrad.addColorStop(1, '#261E29');
    } else {
      faceGrad.addColorStop(0, '#554759');
      faceGrad.addColorStop(1, '#312735');
    }
    ctx.fillStyle = faceGrad;
    this.roundRect(ctx, px + pad, py + pad, w, h - (isBorder ? 1 : tile * 0.08), rad);
    ctx.fill();

    // Inner chamfer plate
    const ip = pad + tile * 0.12;
    ctx.fillStyle = isBorder ? '#2C232F' : '#3E3342';
    this.roundRect(ctx, px + ip, py + ip, tile - ip * 2, tile - ip * 2 - (isBorder ? 0 : tile * 0.06), Math.max(2, rad * 0.65));
    ctx.fill();

    // Specular top bevel edge
    ctx.strokeStyle = isBorder ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, px + pad + 0.5, py + pad + 0.5, w - 1, h - (isBorder ? 2 : tile * 0.08) - 1, rad);
    ctx.stroke();

    // Corner rivets on inner pillars
    if (!isBorder && tile >= 28) {
      const ro = tile * 0.21;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      const dots = [
        [px + ro, py + ro],
        [px + tile - ro, py + ro],
        [px + ro, py + tile - ro - tile * 0.05],
        [px + tile - ro, py + tile - ro - tile * 0.05]
      ];
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, Math.max(1.2, tile * 0.036), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawCrate(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number): void {
    const px = x * tile;
    const py = y * tile;
    const pad = Math.max(2, tile * 0.06);
    const w = tile - pad * 2;
    const h = tile - pad * 2;
    const rad = Math.max(3, tile * 0.14);

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    this.roundRect(ctx, px + pad + 1, py + pad + 2, w, h, rad);
    ctx.fill();

    // Warm copper-amber destructible shell
    const g = ctx.createLinearGradient(px + pad, py + pad, px + pad + w, py + pad + h);
    g.addColorStop(0, '#9A4824');
    g.addColorStop(1, '#582413');
    ctx.fillStyle = g;
    this.roundRect(ctx, px + pad, py + pad, w, h - tile * 0.06, rad);
    ctx.fill();

    // Recessed dark core with neon seam
    const ip = pad + tile * 0.14;
    ctx.fillStyle = '#3C180E';
    this.roundRect(ctx, px + ip, py + ip, tile - ip * 2, tile - ip * 2 - tile * 0.06, Math.max(2, rad * 0.5));
    ctx.fill();

    // Glowing diagonal cross-brace
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.7)';
    ctx.lineWidth = Math.max(1.8, tile * 0.065);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px + ip + 2, py + ip + 2);
    ctx.lineTo(px + tile - ip - 2, py + tile - ip - tile * 0.06 - 2);
    ctx.moveTo(px + tile - ip - 2, py + ip + 2);
    ctx.lineTo(px + ip + 2, py + tile - ip - tile * 0.06 - 2);
    ctx.stroke();

    // Top specular border
    ctx.strokeStyle = 'rgba(253, 186, 116, 0.45)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, px + pad + 0.5, py + pad + 0.5, w - 1, h - tile * 0.06 - 1, rad);
    ctx.stroke();
  }

  private drawIronBlock(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number): void {
    const px = x * tile;
    const py = y * tile;
    const pad = Math.max(1, tile * 0.03);
    const w = tile - pad * 2;
    const h = tile - pad * 2;

    // Dark tungsten base
    ctx.fillStyle = '#18181B';
    this.roundRect(ctx, px + pad, py + pad, w, h, 3);
    ctx.fill();

    // Hazard stripe bevel
    ctx.save();
    this.roundRect(ctx, px + pad + 1.5, py + pad + 1.5, w - 3, h - 3, 2);
    ctx.clip();
    ctx.fillStyle = '#27272A';
    ctx.fillRect(px, py, tile, tile);

    // Subtle yellow/black corner hazard chevrons
    ctx.fillStyle = '#CA8A04';
    ctx.beginPath();
    ctx.moveTo(px, py + tile * 0.25);
    ctx.lineTo(px + tile * 0.25, py);
    ctx.lineTo(px + tile * 0.4, py);
    ctx.lineTo(px, py + tile * 0.4);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(px + tile, py + tile * 0.75);
    ctx.lineTo(px + tile * 0.75, py + tile);
    ctx.lineTo(px + tile * 0.6, py + tile);
    ctx.lineTo(px + tile, py + tile * 0.6);
    ctx.fill();
    ctx.restore();

    // Inner iron X plate
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1.2, tile * 0.045);
    ctx.strokeRect(px + tile * 0.22, py + tile * 0.22, tile * 0.56, tile * 0.56);
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.26)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, px + pad + 0.5, py + pad + 0.5, w - 1, h - 1, 3);
    ctx.stroke();
  }

  private drawFallingWarnings(ctx: CanvasRenderingContext2D, state: RenderState, tile: number): void {
    for (const fb of state.falling) {
      const p = 1 - fb.timer / Math.max(0.01, fb.duration);
      const px = fb.x * tile;
      const py = fb.y * tile;
      const pulse = 0.45 + 0.45 * Math.sin(this.time * 18);

      ctx.save();
      ctx.fillStyle = `rgba(244, 63, 94, ${0.14 + p * 0.28})`;
      ctx.fillRect(px + 2, py + 2, tile - 4, tile - 4);

      ctx.strokeStyle = `rgba(250, 204, 21, ${0.55 + pulse * 0.4})`;
      ctx.lineWidth = Math.max(1.6, tile * 0.06);
      const inset = tile * (0.34 - p * 0.26);
      ctx.strokeRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);

      // Center warning X
      ctx.beginPath();
      ctx.moveTo(px + tile * 0.32, py + tile * 0.32);
      ctx.lineTo(px + tile * 0.68, py + tile * 0.68);
      ctx.moveTo(px + tile * 0.68, py + tile * 0.32);
      ctx.lineTo(px + tile * 0.32, py + tile * 0.68);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawFallingSlams(ctx: CanvasRenderingContext2D, state: RenderState, tile: number): void {
    for (const fb of state.falling) {
      if (fb.timer > 0.3) continue;
      const drop = 1 - fb.timer / 0.3; // 0 -> 1 slam
      const lift = (1 - drop * drop) * tile * 3.8;
      ctx.save();
      ctx.globalAlpha = 0.4 + drop * 0.6;
      ctx.translate(0, -lift);
      this.drawIronBlock(ctx, fb.x, fb.y, tile);
      ctx.restore();
    }
  }

  private drawPowerUp(ctx: CanvasRenderingContext2D, pu: PowerUpEntity, tile: number): void {
    const info = POWERUP_INFO[pu.type];
    const cx = (pu.x + 0.5) * tile;
    const bob = Math.sin(this.time * 4.5 + pu.id) * tile * 0.055;
    const cy = (pu.y + 0.5) * tile + bob;
    const s = tile * 0.36;

    // Pop-in animation on reveal
    const pop = Math.min(1, pu.age / 0.16);
    const scale = pop < 1 ? 0.4 + Math.sin(pop * Math.PI * 0.65) * 0.72 : 1;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Glow halo
    ctx.fillStyle = this.hexWithAlpha(info.color, 0.25);
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.26, 0, Math.PI * 2);
    ctx.fill();

    // Chamfered badge card
    ctx.fillStyle = info.bg;
    ctx.strokeStyle = info.color;
    ctx.lineWidth = Math.max(1.8, tile * 0.055);
    this.roundRect(ctx, -s, -s, s * 2, s * 2, s * 0.42);
    ctx.fill();
    ctx.stroke();

    // Vector Icon inside badge
    ctx.fillStyle = info.color;
    ctx.strokeStyle = info.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pu.type === 'bomb') {
      ctx.beginPath();
      ctx.arc(0, s * 0.1, s * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = s * 0.16;
      ctx.beginPath();
      ctx.moveTo(s * 0.18, -s * 0.28);
      ctx.lineTo(s * 0.42, -s * 0.58);
      ctx.stroke();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(s * 0.45, -s * 0.6, s * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'fire') {
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.65);
      ctx.quadraticCurveTo(s * 0.58, -s * 0.05, s * 0.34, s * 0.45);
      ctx.quadraticCurveTo(0, s * 0.72, -s * 0.34, s * 0.45);
      ctx.quadraticCurveTo(-s * 0.58, -s * 0.05, 0, -s * 0.65);
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(0, s * 0.18, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'speed') {
      // Lightning bolt
      ctx.beginPath();
      ctx.moveTo(s * 0.14, -s * 0.64);
      ctx.lineTo(-s * 0.42, s * 0.08);
      ctx.lineTo(0, s * 0.08);
      ctx.lineTo(-s * 0.16, s * 0.66);
      ctx.lineTo(s * 0.44, -s * 0.1);
      ctx.lineTo(s * 0.04, -s * 0.1);
      ctx.closePath();
      ctx.fill();
    } else if (pu.type === 'kick') {
      // Double forward chevron arrow + mini ball
      ctx.beginPath();
      ctx.arc(-s * 0.36, 0, s * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = s * 0.18;
      ctx.beginPath();
      ctx.moveTo(-s * 0.02, -s * 0.34);
      ctx.lineTo(s * 0.36, 0);
      ctx.lineTo(-s * 0.02, s * 0.34);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.28, -s * 0.34);
      ctx.lineTo(s * 0.6, 0);
      ctx.lineTo(s * 0.28, s * 0.34);
      ctx.stroke();
    } else if (pu.type === 'remote') {
      // Radio antenna + signal arcs
      ctx.fillRect(-s * 0.36, -s * 0.1, s * 0.72, s * 0.66);
      ctx.lineWidth = s * 0.14;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.1);
      ctx.lineTo(0, -s * 0.56);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -s * 0.56, s * 0.16, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, s * 0.24, s * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.62);
      ctx.lineTo(s * 0.52, -s * 0.32);
      ctx.lineTo(s * 0.42, s * 0.2);
      ctx.lineTo(0, s * 0.64);
      ctx.lineTo(-s * 0.42, s * 0.2);
      ctx.lineTo(-s * 0.52, -s * 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#D1FAE5';
      ctx.beginPath();
      ctx.arc(0, -s * 0.04, s * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'skull') {
      // Crisp skull silhouette
      ctx.beginPath();
      ctx.arc(0, -s * 0.12, s * 0.44, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-s * 0.28, s * 0.14, s * 0.56, s * 0.36);
      ctx.fillStyle = info.bg;
      ctx.beginPath();
      ctx.arc(-s * 0.16, -s * 0.12, s * 0.11, 0, Math.PI * 2);
      ctx.arc(s * 0.16, -s * 0.12, s * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawBomb(ctx: CanvasRenderingContext2D, b: BombEntity, tile: number): void {
    const cx = b.x * tile;
    const cy = b.y * tile;

    // Parabolic Z height when thrown or ghost-lobbed
    let zLift = 0;
    if (b.flying) {
      const p = Math.max(0, Math.min(1, b.flyTimer / Math.max(0.01, b.flyDuration)));
      zLift = Math.sin(p * Math.PI) * b.flyHeight * tile * 0.62;
    }

    // Ground contact shadow (shrinks when higher in air)
    const shadowScale = b.flying ? Math.max(0.45, 1 - zLift / (tile * 2.8)) : 1;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + tile * 0.25, tile * 0.32 * shadowScale, tile * 0.14 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ghost landing warning ring while flying
    if (b.flying && b.isGhost) {
      const p = Math.min(1, b.flyTimer / Math.max(0.01, b.flyDuration));
      ctx.save();
      ctx.strokeStyle = `rgba(192, 132, 252, ${0.45 + 0.4 * Math.sin(this.time * 16)})`;
      ctx.lineWidth = Math.max(1.5, tile * 0.05);
      ctx.beginPath();
      ctx.arc(b.flyTargetX * tile, b.flyTargetY * tile, tile * (0.44 - p * 0.14), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Fuse urgency pulse
    const urgency = b.remote ? 0 : Math.max(0, 1 - b.fuse / Math.max(0.1, b.maxFuse));
    const pulseFreq = 6 + urgency * 20;
    const pulse = 1 + Math.sin(this.time * pulseFreq) * (0.04 + urgency * 0.09);
    const r = tile * 0.34 * pulse;

    ctx.save();
    ctx.translate(cx, cy - zLift);

    // Motion blur trail when sliding/kicked
    if (!b.flying && (Math.abs(b.vx) > 0.1 || Math.abs(b.vy) > 0.1)) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.beginPath();
      ctx.arc(-Math.sign(b.vx) * tile * 0.28, -Math.sign(b.vy) * tile * 0.28, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bomb sphere body
    const bodyGrad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.12, 0, 0, r * 1.1);
    if (b.isGhost) {
      bodyGrad.addColorStop(0, '#E9D5FF');
      bodyGrad.addColorStop(0.35, '#7E22CE');
      bodyGrad.addColorStop(1, '#2E1065');
    } else if (b.remote) {
      bodyGrad.addColorStop(0, '#64748B');
      bodyGrad.addColorStop(0.45, '#1E1B4B');
      bodyGrad.addColorStop(1, '#0B0A1A');
    } else {
      const hot = urgency > 0.65 && Math.sin(this.time * 28) > 0;
      bodyGrad.addColorStop(0, hot ? '#FCA5A5' : '#64748B');
      bodyGrad.addColorStop(0.45, hot ? '#991B1B' : '#27272A');
      bodyGrad.addColorStop(1, '#09090B');
    }
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Specular rim highlight
    ctx.strokeStyle = b.isGhost ? 'rgba(233, 213, 255, 0.55)' : 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Glowing core ring showing fuse countdown
    const ringColor = b.isGhost ? '#C084FC' : b.remote ? '#E879F9' : urgency > 0.68 ? '#F43F5E' : '#FB923C';
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = Math.max(2, tile * 0.065);
    ctx.beginPath();
    const frac = b.remote ? 1 : Math.max(0.04, b.fuse / Math.max(0.1, b.maxFuse));
    ctx.arc(0, 0, r * 0.58, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();

    // Fuse wick / Remote antenna
    if (b.remote) {
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = Math.max(1.8, tile * 0.055);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.lineTo(0, -r * 1.4);
      ctx.stroke();
      const blink = Math.sin(this.time * 12) > 0;
      ctx.fillStyle = blink ? '#F43F5E' : '#86198F';
      ctx.beginPath();
      ctx.arc(0, -r * 1.45, tile * 0.09, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = Math.max(2, tile * 0.06);
      ctx.beginPath();
      ctx.moveTo(r * 0.15, -r * 0.88);
      ctx.quadraticCurveTo(r * 0.55, -r * 1.35, r * 0.72, -r * 1.08);
      ctx.stroke();

      // Sizzling spark tip
      const sparkR = tile * (0.09 + 0.05 * Math.sin(this.time * 36));
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(r * 0.72, -r * 1.08, sparkR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FB923C';
      ctx.beginPath();
      ctx.arc(r * 0.72, -r * 1.08, sparkR * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawFlames(ctx: CanvasRenderingContext2D, flames: FlameTile[], tile: number): void {
    ctx.save();
    for (const f of flames) {
      const life = Math.max(0, f.timer / Math.max(0.01, f.maxTimer));
      const thickness = tile * (0.34 + 0.44 * Math.sin(Math.min(1, life * 1.15) * Math.PI * 0.5));
      const cx = (f.x + 0.5) * tile;
      const cy = (f.y + 0.5) * tile;

      const outerColor = f.isGhost ? '#7E22CE' : '#DC2626';
      const midColor = f.isGhost ? '#C084FC' : '#FB923C';
      const coreColor = f.isGhost ? '#F5D0FE' : '#FFF7ED';

      const drawLayer = (scale: number, color: string) => {
        ctx.fillStyle = color;
        const w = thickness * scale;
        if (f.axis === 'center') {
          const r = tile * 0.48 * scale * (0.85 + life * 0.2);
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.axis === 'h') {
          const left = f.tip === 'l' ? cx - tile * 0.46 : cx - tile * 0.52;
          const right = f.tip === 'r' ? cx + tile * 0.46 : cx + tile * 0.52;
          this.roundRect(ctx, left, cy - w / 2, right - left, w, f.tip ? w * 0.48 : 2);
          ctx.fill();
        } else {
          const top = f.tip === 'u' ? cy - tile * 0.46 : cy - tile * 0.52;
          const bot = f.tip === 'd' ? cy + tile * 0.46 : cy + tile * 0.52;
          this.roundRect(ctx, cx - w / 2, top, w, bot - top, f.tip ? w * 0.48 : 2);
          ctx.fill();
        }
      };

      ctx.globalAlpha = Math.min(1, life * 1.8);
      drawLayer(1.06, outerColor);
      drawLayer(0.76, midColor);
      drawLayer(0.42, coreColor);
    }
    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, p: PlayerEntity, isSelf: boolean, tile: number): void {
    const cx = p.x * tile;
    const cy = p.y * tile;
    const r = tile * 0.34;
    const moving = Math.hypot(p.vx, p.vy) > 0.25;
    const bob = moving ? Math.abs(Math.sin(p.walkPhase)) * tile * 0.08 : Math.sin(this.time * 4 + p.idx) * tile * 0.025;

    ctx.save();

    // Invulnerability blink
    if (p.invulnTimer > 0 && Math.floor(this.time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    // Grounded contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + tile * 0.26, r * 0.92, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Self-player high-readability ground ring
    if (isSelf) {
      const pulse = 0.55 + 0.3 * Math.sin(this.time * 5.2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${pulse})`;
      ctx.lineWidth = Math.max(1.8, tile * 0.055);
      ctx.beginPath();
      ctx.ellipse(cx, cy + tile * 0.23, r * 1.18, r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.translate(cx, cy - bob);

    // Subtle team/player underglow ring
    if (p.team !== 'FFA') {
      ctx.fillStyle = p.team === 'A' ? 'rgba(56, 189, 248, 0.25)' : 'rgba(251, 113, 133, 0.25)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated swinging boots
    const stride = moving ? Math.sin(p.walkPhase) * r * 0.34 : 0;
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.ellipse(-r * 0.38, r * 0.62 + stride * 0.35, r * 0.26, r * 0.18, 0, 0, Math.PI * 2);
    ctx.ellipse(r * 0.38, r * 0.62 - stride * 0.35, r * 0.26, r * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    // Body / Armored Vest
    ctx.fillStyle = p.color;
    ctx.strokeStyle = '#0A0609';
    ctx.lineWidth = Math.max(1.6, tile * 0.055);
    this.roundRect(ctx, -r * 0.78, -r * 0.15, r * 1.56, r * 0.85, r * 0.38);
    ctx.fill();
    ctx.stroke();

    // Tactical Helmet
    const helmGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.55, r * 0.1, 0, -r * 0.25, r * 0.92);
    helmGrad.addColorStop(0, '#F8FAFC');
    helmGrad.addColorStop(0.75, '#CBD5E1');
    helmGrad.addColorStop(1, '#64748B');
    ctx.fillStyle = helmGrad;
    ctx.beginPath();
    ctx.arc(0, -r * 0.24, r * 0.78, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0A0609';
    ctx.stroke();

    // Helmet colored stripe crest
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.68, r * 0.36, r * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Facing Visor & expressive eyes
    const vx = p.dir === 1 ? r * 0.24 : p.dir === 3 ? -r * 0.24 : 0;
    const vy = p.dir === 0 ? -r * 0.56 : p.dir === 2 ? -r * 0.08 : -r * 0.2;
    if (p.dir !== 0) {
      ctx.fillStyle = '#0B1120';
      this.roundRect(ctx, vx - r * 0.42, vy - r * 0.18, r * 0.84, r * 0.36, r * 0.16);
      ctx.fill();

      // Glowing visor eyes
      ctx.fillStyle = p.curse !== 'none' ? '#F43F5E' : p.color;
      ctx.beginPath();
      ctx.arc(vx - r * 0.18, vy, r * 0.09, 0, Math.PI * 2);
      ctx.arc(vx + r * 0.18, vy, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Back pack detail when facing up
      ctx.fillStyle = '#1E293B';
      this.roundRect(ctx, -r * 0.36, -r * 0.15, r * 0.72, r * 0.52, r * 0.14);
      ctx.fill();
    }

    // Stun stars
    if (p.stunTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = this.time * 9 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.9, -r * 1.15 + Math.sin(a) * r * 0.28, r * 0.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Shield Vest Hex Bubble
    if (p.hasShield) {
      ctx.save();
      ctx.strokeStyle = `rgba(52, 211, 153, ${0.65 + 0.25 * Math.sin(this.time * 6)})`;
      ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
      ctx.lineWidth = Math.max(2, tile * 0.055);
      ctx.beginPath();
      ctx.arc(0, -r * 0.05, r * 1.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Skull Curse Swirl Aura + Floating Pill
    if (p.curse !== 'none') {
      ctx.save();
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.6 + 0.35 * Math.sin(this.time * 12)})`;
      ctx.lineWidth = Math.max(2, tile * 0.055);
      ctx.setLineDash([r * 0.45, r * 0.32]);
      ctx.lineDashOffset = -this.time * 24;
      ctx.beginPath();
      ctx.arc(0, -r * 0.08, r * 1.15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Crisp micro nameplate / curse tag
    if (tile >= 24) {
      const label = p.curse !== 'none' ? CURSE_LABELS[p.curse] : (isSelf ? 'YOU' : p.name.slice(0, 9));
      const fontSize = Math.max(9, Math.min(12, Math.floor(tile * 0.23)));
      ctx.font = `700 ${fontSize}px 'JetBrains Mono', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const labelY = -r * 1.28;
      const metrics = ctx.measureText(label);
      const pw = metrics.width + 8;
      const ph = fontSize + 4;
      ctx.fillStyle = p.curse !== 'none' ? 'rgba(136, 19, 55, 0.92)' : isSelf ? 'rgba(12, 74, 110, 0.88)' : 'rgba(10, 6, 9, 0.72)';
      this.roundRect(ctx, -pw / 2, labelY - ph, pw, ph, 4);
      ctx.fill();
      ctx.fillStyle = p.curse !== 'none' ? '#FECDD3' : isSelf ? '#E0F2FE' : '#E2E8F0';
      ctx.fillText(label, 0, labelY - 2);
    }

    ctx.restore();
  }

  private drawGhostReticle(
    ctx: CanvasRenderingContext2D,
    me: PlayerEntity,
    state: RenderState,
    tile: number
  ): void {
    const target = ghostTargetTile(me.ghostDist, state.tiles, state.width, state.height);
    const tx = (target.tx + 0.5) * tile;
    const ty = (target.ty + 0.5) * tile;
    const ready = me.ghostCooldown <= 0;

    ctx.save();
    // Dashed aim beam from rail cart to landing tile
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = ready ? 'rgba(192, 132, 252, 0.55)' : 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(me.x * tile, me.y * tile);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    // Reticle ring on landing tile
    const pulse = 1 + 0.08 * Math.sin(this.time * 8);
    ctx.strokeStyle = ready ? '#C084FC' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = Math.max(2, tile * 0.06);
    ctx.beginPath();
    ctx.arc(tx, ty, tile * 0.36 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawGhostCart(
    ctx: CanvasRenderingContext2D,
    p: PlayerEntity,
    isSelf: boolean,
    width: number,
    height: number,
    tile: number
  ): void {
    const w = railDistToWorld(p.ghostDist, width, height);
    const cx = w.x * tile;
    const cy = w.y * tile;
    const s = tile * 0.34;
    const cdFrac = Math.max(0, Math.min(1, 1 - p.ghostCooldown / 3.8));

    ctx.save();
    ctx.translate(cx, cy);

    // Rail cart glowing platform
    ctx.fillStyle = isSelf ? 'rgba(192, 132, 252, 0.36)' : 'rgba(148, 163, 184, 0.22)';
    ctx.strokeStyle = isSelf ? '#E879F9' : p.color;
    ctx.lineWidth = 2;
    this.roundRect(ctx, -s * 1.15, -s * 0.85, s * 2.3, s * 1.7, s * 0.55);
    ctx.fill();
    ctx.stroke();

    // Ghostly helmet icon inside cart
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(0, -s * 0.12, s * 0.55, Math.PI, 0, false);
    ctx.lineTo(s * 0.55, s * 0.45);
    ctx.lineTo(s * 0.25, s * 0.25);
    ctx.lineTo(0, s * 0.45);
    ctx.lineTo(-s * 0.25, s * 0.25);
    ctx.lineTo(-s * 0.55, s * 0.45);
    ctx.closePath();
    ctx.fill();

    // Ghost eyes
    ctx.fillStyle = '#09090B';
    ctx.beginPath();
    ctx.arc(-s * 0.18, -s * 0.08, s * 0.11, 0, Math.PI * 2);
    ctx.arc(s * 0.18, -s * 0.08, s * 0.11, 0, Math.PI * 2);
    ctx.fill();

    // Cooldown arc around local ghost cart
    ctx.globalAlpha = 1;
    ctx.strokeStyle = cdFrac >= 0.99 ? '#34D399' : '#C084FC';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cdFrac);
    ctx.stroke();

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, tile: number): void {
    for (const p of this.particles) {
      const ratio = Math.max(0, p.life / Math.max(0.01, p.maxLife));
      const px = p.x * tile;
      const py = p.y * tile;

      ctx.save();
      if (p.kind === 'ring') {
        const rad = tile * p.size * (0.25 + (1 - ratio) * 0.85);
        ctx.strokeStyle = this.hexWithAlpha(p.color, ratio * 0.85);
        ctx.lineWidth = Math.max(1.5, tile * 0.1 * ratio);
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'debris') {
        ctx.translate(px, py);
        ctx.rotate(p.rot);
        ctx.globalAlpha = ratio;
        ctx.fillStyle = p.color;
        const s = p.size * tile;
        ctx.fillRect(-s / 2, -s / 2, s, s);
      } else {
        ctx.globalAlpha = ratio * (p.kind === 'smoke' ? 0.45 : 0.95);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, p.size * tile * (p.kind === 'smoke' ? 1.5 - ratio * 0.5 : ratio), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, tile: number): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tx of this.texts) {
      const ratio = Math.max(0, tx.life / tx.maxLife);
      const pop = ratio > 0.82 ? 1 + (1 - (ratio - 0.82) / 0.18) * 0.35 : 1;
      const fontSize = Math.max(12, Math.floor(tile * 0.34 * tx.scale * pop));
      ctx.font = `900 ${fontSize}px 'Outfit', system-ui, sans-serif`;
      ctx.globalAlpha = Math.min(1, ratio * 1.9);
      const px = tx.x * tile;
      const py = tx.y * tile;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(10, 6, 9, 0.9)';
      ctx.strokeText(tx.text, px, py);
      ctx.fillStyle = tx.color;
      ctx.fillText(tx.text, px, py);
    }
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  private hexWithAlpha(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return `rgba(251, 146, 60, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  static _keepUnusedPerimeter = getRailPerimeter;
}
