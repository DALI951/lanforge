import { getRailPerimeter, getTile, ghostTargetTile, inBounds, railDistToWorld } from './grid';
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
  x: number;
  y: number;
  vy: number;
  vx: number;
  size: number;
  alpha: number;
  phase: number;
}

const BLAST_DIRS = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 }
];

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
  private wickSparkAccum = 0;

  constructor() {
    for (let i = 0; i < 28; i++) {
      this.embers.push({
        x: Math.random(),
        y: Math.random(),
        vy: 0.014 + Math.random() * 0.03,
        vx: (Math.random() - 0.5) * 0.012,
        size: 1 + Math.random() * 1.9,
        alpha: 0.12 + Math.random() * 0.22,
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
    const mult = reducedMotion ? 0.22 : 1;
    switch (ev.kind) {
      case 'explode': {
        const power = ev.power ?? 1;
        this.shakeMag = Math.min(18, Math.max(this.shakeMag, (4.8 + power * 2.1) * mult));
        this.flashAlpha = Math.max(this.flashAlpha, Math.min(0.22, (0.055 + power * 0.025) * mult));
        this.flashColor = ev.color || '#FB923C';
        if (ev.x !== undefined && ev.y !== undefined) {
          this.scorches.push({ x: Math.floor(ev.x), y: Math.floor(ev.y), alpha: 0.42 });
          if (this.scorches.length > 75) this.scorches.shift();
          this.spawnBurst(ev.x, ev.y, 14 + power * 3, ev.color || '#FDBA74', 'spark', 4.8);
          this.spawnBurst(ev.x, ev.y, 4, '#FEF08A', 'ember', 2.8);
          this.spawnRing(ev.x, ev.y, ev.color || '#FDBA74', 1.55);
          if (ev.text) {
            this.spawnText(ev.x, ev.y - 0.45, ev.text, '#FDE047', 1.2);
          }
        }
        break;
      }
      case 'crateBreak':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 10, '#F59E0B', 'debris', 3.6);
          this.spawnBurst(ev.x, ev.y, 4, '#94A3B8', 'smoke', 1.4);
        }
        break;
      case 'ironSlam':
        this.shakeMag = Math.min(16, Math.max(this.shakeMag, 6.2 * mult));
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 12, '#FACC15', 'spark', 3.4);
          this.spawnBurst(ev.x, ev.y, 7, '#64748B', 'smoke', 1.9);
          this.spawnRing(ev.x, ev.y, '#FACC15', 1.3);
        }
        break;
      case 'death':
        this.shakeMag = Math.min(18, Math.max(this.shakeMag, 8.5 * mult));
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 26, ev.color || '#F43F5E', 'spark', 5.4);
          this.spawnRing(ev.x, ev.y, ev.color || '#F43F5E', 1.95);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.6, ev.text, ev.color || '#FDA4AF', 1.22);
        }
        break;
      case 'shieldBreak':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 18, '#34D399', 'spark', 4.6);
          this.spawnRing(ev.x, ev.y, '#34D399', 1.55);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.55, ev.text, '#6EE7B7', 1.1);
        }
        break;
      case 'pickup':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 12, ev.color || '#38BDF8', 'ember', 3.0);
          this.spawnRing(ev.x, ev.y, ev.color || '#38BDF8', 1.0);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.48, ev.text, ev.color || '#FFFFFF', 1.0);
        }
        break;
      case 'curse':
      case 'cursePass':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 14, '#F43F5E', 'spark', 3.6);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.6, ev.text, '#FDA4AF', 1.05);
        }
        break;
      case 'kick':
      case 'throw':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnBurst(ev.x, ev.y, 7, ev.color || '#FACC15', 'spark', 2.7);
          if (ev.text) this.spawnText(ev.x, ev.y - 0.38, ev.text, ev.color || '#FDE047', 0.9);
        }
        break;
      case 'ghostLob':
        if (ev.x !== undefined && ev.y !== undefined) {
          this.spawnRing(ev.x, ev.y, '#C084FC', 1.15);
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
      const maxLife = kind === 'smoke' ? 0.52 + Math.random() * 0.3 : 0.26 + Math.random() * 0.32;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (kind === 'debris' ? 1.2 : 0),
        life: maxLife,
        maxLife,
        size:
          kind === 'debris'
            ? 0.1 + Math.random() * 0.11
            : kind === 'smoke'
              ? 0.22 + Math.random() * 0.16
              : 0.06 + Math.random() * 0.085,
        color,
        kind,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 11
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
      life: 0.94,
      maxLife: 0.94,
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

    // Emit live fuse wick sparks from ticking bombs
    if (!reducedMotion) {
      this.wickSparkAccum += dt;
      if (this.wickSparkAccum >= 0.055) {
        this.wickSparkAccum = 0;
        for (const b of state.bombs) {
          if (b.flying || b.remote) continue;
          this.particles.push({
            x: b.x + 0.22,
            y: b.y - 0.36,
            vx: (Math.random() - 0.3) * 1.4,
            vy: -0.9 - Math.random() * 1.2,
            life: 0.18 + Math.random() * 0.12,
            maxLife: 0.3,
            size: 0.045 + Math.random() * 0.035,
            color: Math.random() > 0.4 ? '#FEF08A' : '#FB923C',
            kind: 'spark',
            rot: 0,
            vrot: 0
          });
        }
      }
    }

    this.updateFX(dt, reducedMotion);

    // 1. Atmospheric Obsidian-Navy Foundry Backdrop (clean contrast against warm amber crates & flames)
    const bgGrad = ctx.createRadialGradient(
      canvasW * 0.5,
      canvasH * 0.46,
      canvasW * 0.06,
      canvasW * 0.5,
      canvasH * 0.5,
      Math.max(canvasW, canvasH) * 0.72
    );
    bgGrad.addColorStop(0, '#161C2E');
    bgGrad.addColorStop(0.55, '#0C101B');
    bgGrad.addColorStop(1, '#06080F');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Subtle foundry background blueprint grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.03)';
    ctx.lineWidth = 1;
    const bgStep = 40;
    ctx.beginPath();
    for (let x = 0; x < canvasW; x += bgStep) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasH);
    }
    for (let y = 0; y < canvasH; y += bgStep) {
      ctx.moveTo(0, y);
      ctx.lineTo(canvasW, y);
    }
    ctx.stroke();

    // Floating warm embers in background void
    if (!reducedMotion) {
      for (const m of this.embers) {
        m.y -= m.vy * dt;
        m.x += (m.vx + Math.sin(this.time * 1.3 + m.phase) * 0.007) * dt;
        if (m.y < -0.02) {
          m.y = 1.02;
          m.x = Math.random();
        }
        if (m.x < -0.02) m.x = 1.02;
        if (m.x > 1.02) m.x = -0.02;
        ctx.fillStyle = `rgba(251, 146, 60, ${m.alpha * (0.65 + 0.35 * Math.sin(this.time * 2.8 + m.phase))})`;
        ctx.beginPath();
        ctx.arc(m.x * canvasW, m.y * canvasH, m.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. Tight, Generous Arena Sizing (maximizes playable tile clarity!)
    const railPad = state.settings.revengeCarts ? 1.12 : 0.38;
    const totalCols = state.width + railPad * 2;
    const totalRows = state.height + railPad * 2;
    const tile = Math.floor(Math.min((canvasW - 18) / totalCols, (canvasH - 16) / totalRows));
    const clampedTile = Math.max(22, tile);

    const gridW = state.width * clampedTile;
    const gridH = state.height * clampedTile;
    const ox = Math.floor((canvasW - gridW) / 2 + this.shakeX);
    const oy = Math.floor((canvasH - gridH) / 2 + this.shakeY);

    ctx.save();
    ctx.translate(ox, oy);

    // 3. Warm Foundry Chassis Aura & Outer Frame
    this.drawArenaChassis(ctx, gridW, gridH, clampedTile, state.suddenDeathStarted && state.phase === 'playing');

    // 4. Outer Ghost Revenge Rail Track
    if (state.settings.revengeCarts) {
      this.drawRevengeRail(ctx, state.width, state.height, clampedTile);
    }

    // 5. Recessed Slate Arena Floor + Cast Ambient Occlusion Shadows
    this.drawFloor(ctx, state, clampedTile);

    // 6. Subtle Imminent Blast-Lane Danger Shimmer (helps read chains & escape cleanly!)
    const imminentDangerTiles = this.drawBlastLanePreview(ctx, state, clampedTile);

    // 7. Fading Scorch Decals & Dynamic Flame/Bomb Light Bounce
    this.drawScorches(ctx, clampedTile);
    this.drawDynamicGlows(ctx, state, clampedTile);

    // 8. Sudden-Death Falling Block Floor Telegraphs
    this.drawFallingWarnings(ctx, state, clampedTile);

    // 9. Revealed Power-Ups
    for (const pu of state.powerups) {
      this.drawPowerUp(ctx, pu, clampedTile);
    }

    // 10. 2.5D Walls, Crates, Iron Blocks (Row-sorted for crisp depth overlap)
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const t = state.tiles[y * state.width + x];
        if (t === TILE_WALL) {
          this.drawSteelPillar(
            ctx,
            x,
            y,
            clampedTile,
            x === 0 || y === 0 || x === state.width - 1 || y === state.height - 1
          );
        } else if (t === TILE_CRATE) {
          this.drawCrate(ctx, x, y, clampedTile);
        } else if (t === TILE_IRON) {
          this.drawIronBlock(ctx, x, y, clampedTile);
        }
      }
    }

    // 11. Local Ghost Mortar Reticle
    const me = state.players.find((p) => p.id === selfId);
    if (me && !me.alive && me.ghost && state.settings.revengeCarts) {
      this.drawGhostReticle(ctx, me, state, clampedTile);
    }

    // 12. Ground Bombs
    for (const b of state.bombs) {
      if (!b.flying) this.drawBomb(ctx, b, clampedTile);
    }

    // 13. Multi-Layer Plasma Flames
    this.drawFlames(ctx, state.flames, clampedTile);

    // 14. Living Bombers (Y-sorted for natural 2.5D overlap)
    const living = state.players.filter((p) => p.alive).sort((a, b) => a.y - b.y);
    for (const p of living) {
      const pIdx = Math.floor(p.y) * state.width + Math.floor(p.x);
      const inPanic = imminentDangerTiles.has(pIdx);
      this.drawPlayer(ctx, p, p.id === selfId, inPanic, clampedTile);
    }

    // 15. Flying / Lobbed Bombs (rendered above walls & characters with Z-arc)
    for (const b of state.bombs) {
      if (b.flying) this.drawBomb(ctx, b, clampedTile);
    }

    // 16. Descending Sudden-Death Iron Slams
    this.drawFallingSlams(ctx, state, clampedTile);

    // 17. Ghost Revenge Rail Carts
    if (state.settings.revengeCarts) {
      for (const p of state.players) {
        if (!p.alive && p.ghost) {
          this.drawGhostCart(ctx, p, p.id === selfId, state.width, state.height, clampedTile);
        }
      }
    }

    // 18. World-Space Particles & Floating Callouts
    this.drawParticles(ctx, clampedTile);
    this.drawFloatingTexts(ctx, clampedTile);

    ctx.restore();

    // Screen-space explosion flash
    if (this.flashAlpha > 0.005) {
      ctx.fillStyle = this.hexWithAlpha(this.flashColor, this.flashAlpha);
      ctx.fillRect(0, 0, canvasW, canvasH);
    }
  }

  private updateFX(dt: number, reducedMotion: boolean): void {
    if (this.shakeMag > 0.05) {
      const decay = Math.pow(0.0018, dt);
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
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.5);
    }

    for (let i = this.scorches.length - 1; i >= 0; i--) {
      this.scorches[i].alpha -= dt * 0.014;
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
        p.vy += 9.0 * dt;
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
      tx.y -= dt * 1.1;
    }
  }

  private drawArenaChassis(
    ctx: CanvasRenderingContext2D,
    gridW: number,
    gridH: number,
    tile: number,
    suddenDeathActive: boolean
  ): void {
    ctx.save();
    // Deep drop shadow under arena deck
    ctx.shadowColor = suddenDeathActive ? 'rgba(244, 63, 94, 0.35)' : 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = '#0D121E';
    this.roundRect(ctx, -5, -5, gridW + 10, gridH + 10, Math.max(8, tile * 0.24));
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Crisp outer metallic trim
    const rimColor = suddenDeathActive
      ? `rgba(244, 63, 94, ${0.55 + 0.35 * Math.sin(this.time * 7)})`
      : 'rgba(148, 163, 184, 0.28)';
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = suddenDeathActive ? 2.5 : 1.5;
    this.roundRect(ctx, -4, -4, gridW + 8, gridH + 8, Math.max(7, tile * 0.22));
    ctx.stroke();

    // Accent corner brackets
    const bLen = Math.min(22, tile * 0.55);
    ctx.strokeStyle = suddenDeathActive ? '#FB7185' : '#FB923C';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    const corners: [number, number, number, number][] = [
      [-6, -6, 1, 1],
      [gridW + 6, -6, -1, 1],
      [-6, gridH + 6, 1, -1],
      [gridW + 6, gridH + 6, -1, -1]
    ];
    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + sy * bLen);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + sx * bLen, cy);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRevengeRail(ctx: CanvasRenderingContext2D, width: number, height: number, tile: number): void {
    const off = 0.6 * tile;
    const x0 = -off;
    const y0 = -off;
    const rw = width * tile + off * 2;
    const rh = height * tile + off * 2;
    const r = tile * 0.36;

    ctx.save();
    // Recessed dark track channel
    ctx.strokeStyle = 'rgba(15, 20, 36, 0.9)';
    ctx.lineWidth = Math.max(8, tile * 0.24);
    this.roundRect(ctx, x0, y0, rw, rh, r);
    ctx.stroke();

    // Metallic rail guide
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.28)';
    ctx.lineWidth = Math.max(2, tile * 0.055);
    this.roundRect(ctx, x0, y0, rw, rh, r);
    ctx.stroke();

    // Animated directional pulse along rail
    ctx.setLineDash([tile * 0.26, tile * 0.54]);
    ctx.lineDashOffset = -this.time * tile * 0.85;
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.45)';
    ctx.lineWidth = Math.max(1.5, tile * 0.045);
    this.roundRect(ctx, x0, y0, rw, rh, r);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawFloor(ctx: CanvasRenderingContext2D, state: RenderState, tile: number): void {
    const { width, height, tiles } = state;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = x * tile;
        const py = y * tile;
        const alt = (x + y) % 2 === 0;
        ctx.fillStyle = alt ? '#171D2C' : '#1D2436';
        ctx.fillRect(px, py, tile + 0.5, tile + 0.5);

        // Crisp subtle bevel grout
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.032)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, tile - 1, tile - 1);

        // Subtle corridor intersection pip
        if (x > 0 && y > 0 && x < width - 1 && y < height - 1 && x % 2 === 1 && y % 2 === 1) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
          ctx.beginPath();
          ctx.arc(px + tile * 0.5, py + tile * 0.5, Math.max(1.5, tile * 0.045), 0, Math.PI * 2);
          ctx.fill();
        }

        // Cast 2.5D ambient occlusion shadow from any solid block immediately above this empty tile!
        if (tiles[y * width + x] === 0 && y > 0 && tiles[(y - 1) * width + x] !== 0) {
          const sh = Math.max(4, tile * 0.22);
          const ao = ctx.createLinearGradient(px, py, px, py + sh);
          ao.addColorStop(0, 'rgba(3, 5, 11, 0.56)');
          ao.addColorStop(1, 'rgba(3, 5, 11, 0)');
          ctx.fillStyle = ao;
          ctx.fillRect(px, py, tile, sh);
        }
      }
    }
  }

  /**
   * Subtle floor warning shimmer along unobstructed blast lanes in the final 0.8s of a bomb's fuse.
   */
  private drawBlastLanePreview(
    ctx: CanvasRenderingContext2D,
    state: RenderState,
    tile: number
  ): Set<number> {
    const dangerSet = new Set<number>();
    const { width, height, tiles } = state;

    for (const b of state.bombs) {
      if (b.flying) continue;
      if (b.remote) continue;
      if (b.fuse > 0.85) continue;

      const urgency = Math.max(0, Math.min(1, 1 - b.fuse / 0.85));
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 24);
      const alpha = (0.08 + urgency * 0.16) * (0.7 + pulse * 0.3);
      const fill = b.isGhost
        ? `rgba(192, 132, 252, ${alpha})`
        : `rgba(244, 63, 94, ${alpha})`;

      const mark = (tx: number, ty: number) => {
        dangerSet.add(ty * width + tx);
        ctx.fillStyle = fill;
        ctx.fillRect(tx * tile + 1, ty * tile + 1, tile - 2, tile - 2);
      };

      mark(b.tx, b.ty);
      for (const d of BLAST_DIRS) {
        for (let r = 1; r <= b.range; r++) {
          const nx = b.tx + d.dx * r;
          const ny = b.ty + d.dy * r;
          if (!inBounds(nx, ny, width, height)) break;
          const t = getTile(tiles, nx, ny, width, height);
          if (t === TILE_WALL || t === TILE_IRON) break;
          mark(nx, ny);
          if (t === TILE_CRATE) break;
        }
      }
    }

    return dangerSet;
  }

  private drawScorches(ctx: CanvasRenderingContext2D, tile: number): void {
    for (const s of this.scorches) {
      const cx = (s.x + 0.5) * tile;
      const cy = (s.y + 0.5) * tile;
      const g = ctx.createRadialGradient(cx, cy, tile * 0.05, cx, cy, tile * 0.62);
      g.addColorStop(0, `rgba(6, 8, 14, ${s.alpha})`);
      g.addColorStop(1, 'rgba(6, 8, 14, 0)');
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
      const r = tile * 1.25;
      const g = ctx.createRadialGradient(cx, cy, tile * 0.05, cx, cy, r);
      const rgb = f.isGhost ? '192, 132, 252' : '251, 146, 60';
      g.addColorStop(0, `rgba(${rgb}, ${0.26 * ratio})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }

    for (const b of state.bombs) {
      if (b.flying) continue;
      const urgency = b.remote
        ? 0.4 + 0.35 * Math.sin(this.time * 9)
        : Math.max(0, 1 - b.fuse / Math.max(0.1, b.maxFuse));
      if (urgency < 0.3 && !b.isGhost) continue;
      const cx = b.x * tile;
      const cy = b.y * tile;
      const r = tile * (0.85 + urgency * 0.45);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      const rgb = b.isGhost ? '192, 132, 252' : b.remote ? '217, 70, 239' : '251, 113, 133';
      g.addColorStop(0, `rgba(${rgb}, ${0.14 + urgency * 0.16})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  /**
   * 2.5D Machined Titanium Pillar with bright beveled top plate and dark extruded front face.
   */
  private drawSteelPillar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    tile: number,
    isBorder: boolean
  ): void {
    const px = x * tile;
    const py = y * tile;
    const pad = isBorder ? 0.5 : Math.max(1.5, tile * 0.045);
    const w = tile - pad * 2;
    const h = tile - pad * 2;
    const lip = isBorder ? Math.max(3, tile * 0.12) : Math.max(4, tile * 0.17);
    const rad = Math.max(3, tile * 0.14);

    // Extruded dark 3D front face
    ctx.fillStyle = isBorder ? '#1A2233' : '#1E293B';
    this.roundRect(ctx, px + pad, py + pad + 1, w, h, rad);
    ctx.fill();

    // Raised metallic top face
    const topH = h - lip;
    const faceGrad = ctx.createLinearGradient(px + pad, py + pad, px + pad + w, py + pad + topH);
    if (isBorder) {
      faceGrad.addColorStop(0, '#475569');
      faceGrad.addColorStop(1, '#334155');
    } else {
      faceGrad.addColorStop(0, '#64748B');
      faceGrad.addColorStop(1, '#475569');
    }
    ctx.fillStyle = faceGrad;
    this.roundRect(ctx, px + pad, py + pad, w, topH, rad);
    ctx.fill();

    // Recessed inner armor cap
    const ip = pad + tile * 0.13;
    const innerH = Math.max(4, topH - tile * 0.24);
    ctx.fillStyle = isBorder ? '#2C384E' : '#3B495E';
    this.roundRect(ctx, px + ip, py + ip, tile - ip * 2, innerH, Math.max(2, rad * 0.6));
    ctx.fill();

    // Top-left bright metallic specular rim
    ctx.strokeStyle = isBorder ? 'rgba(226, 232, 240, 0.22)' : 'rgba(241, 245, 249, 0.36)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, px + pad + 0.5, py + pad + 0.5, w - 1, topH - 1, rad);
    ctx.stroke();

    // Corner titanium bolts on interior pillars
    if (!isBorder && tile >= 28) {
      const rx = tile * 0.21;
      const ryTop = pad + tile * 0.15;
      const ryBot = pad + topH - tile * 0.15;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
      const dots = [
        [px + rx, py + ryTop],
        [px + tile - rx, py + ryTop],
        [px + rx, py + ryBot],
        [px + tile - rx, py + ryBot]
      ];
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, Math.max(1.2, tile * 0.036), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /**
   * 2.5D Vibrant Ember-Gold Supply Crate (high contrast against slate floor & silver pillars!).
   */
  private drawCrate(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number): void {
    const px = x * tile;
    const py = y * tile;
    const pad = Math.max(2, tile * 0.06);
    const w = tile - pad * 2;
    const h = tile - pad * 2;
    const lip = Math.max(4, tile * 0.17);
    const topH = h - lip;
    const rad = Math.max(3, tile * 0.15);

    // Extruded dark amber 3D front lip
    ctx.fillStyle = '#7C2D12';
    this.roundRect(ctx, px + pad, py + pad + 1, w, h, rad);
    ctx.fill();

    // Bright top bevel body
    const g = ctx.createLinearGradient(px + pad, py + pad, px + pad + w, py + pad + topH);
    g.addColorStop(0, '#F59E0B');
    g.addColorStop(0.55, '#D97706');
    g.addColorStop(1, '#B45309');
    ctx.fillStyle = g;
    this.roundRect(ctx, px + pad, py + pad, w, topH, rad);
    ctx.fill();

    // Recessed warm slatted inner well
    const ip = pad + tile * 0.13;
    const iw = tile - ip * 2;
    const ih = Math.max(4, topH - tile * 0.22);
    ctx.fillStyle = '#78350F';
    this.roundRect(ctx, px + ip, py + ip, iw, ih, Math.max(2, rad * 0.45));
    ctx.fill();

    // Crisp glowing amber cross-brace + center core diamond
    ctx.strokeStyle = '#FCD34D';
    ctx.lineWidth = Math.max(1.8, tile * 0.06);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px + ip + 2, py + ip + 2);
    ctx.lineTo(px + ip + iw - 2, py + ip + ih - 2);
    ctx.moveTo(px + ip + iw - 2, py + ip + 2);
    ctx.lineTo(px + ip + 2, py + ip + ih - 2);
    ctx.stroke();

    // Specular golden highlight edge
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.58)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, px + pad + 0.5, py + pad + 0.5, w - 1, topH - 1, rad);
    ctx.stroke();
  }

  /**
   * 2.5D Heavy Sudden-Death Tungsten Crusher Block with Caution Stripes.
   */
  private drawIronBlock(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number): void {
    const px = x * tile;
    const py = y * tile;
    const pad = Math.max(1, tile * 0.035);
    const w = tile - pad * 2;
    const h = tile - pad * 2;
    const lip = Math.max(4, tile * 0.16);
    const topH = h - lip;

    // Extruded iron skirt
    ctx.fillStyle = '#09090B';
    this.roundRect(ctx, px + pad, py + pad + 1, w, h, 4);
    ctx.fill();

    // Forged dark-steel top plate
    ctx.save();
    this.roundRect(ctx, px + pad, py + pad, w, topH, 4);
    ctx.fillStyle = '#27272A';
    ctx.fill();
    ctx.clip();

    // High-contrast diagonal caution hazard stripes at corners
    ctx.fillStyle = '#EAB308';
    ctx.beginPath();
    ctx.moveTo(px, py + tile * 0.28);
    ctx.lineTo(px + tile * 0.28, py);
    ctx.lineTo(px + tile * 0.44, py);
    ctx.lineTo(px, py + tile * 0.44);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(px + tile, py + topH - tile * 0.22);
    ctx.lineTo(px + tile * 0.72, py + topH + pad);
    ctx.lineTo(px + tile * 0.56, py + topH + pad);
    ctx.lineTo(px + tile, py + topH - tile * 0.38);
    ctx.fill();
    ctx.restore();

    // Molten crimson outline & inner bolted plate
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.52)';
    ctx.lineWidth = 1.2;
    this.roundRect(ctx, px + pad + 0.5, py + pad + 0.5, w - 1, topH - 1, 4);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + tile * 0.24, py + tile * 0.18, tile * 0.52, topH - tile * 0.32);
  }

  private drawFallingWarnings(ctx: CanvasRenderingContext2D, state: RenderState, tile: number): void {
    for (const fb of state.falling) {
      const p = 1 - fb.timer / Math.max(0.01, fb.duration);
      const px = fb.x * tile;
      const py = fb.y * tile;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 20);

      ctx.save();
      ctx.fillStyle = `rgba(244, 63, 94, ${0.16 + p * 0.32})`;
      ctx.fillRect(px + 2, py + 2, tile - 4, tile - 4);

      ctx.strokeStyle = `rgba(250, 204, 21, ${0.62 + pulse * 0.38})`;
      ctx.lineWidth = Math.max(1.8, tile * 0.065);
      const inset = tile * (0.34 - p * 0.27);
      ctx.strokeRect(px + inset, py + inset, tile - inset * 2, tile - inset * 2);

      // Center warning X
      ctx.beginPath();
      ctx.moveTo(px + tile * 0.3, py + tile * 0.3);
      ctx.lineTo(px + tile * 0.7, py + tile * 0.7);
      ctx.moveTo(px + tile * 0.7, py + tile * 0.3);
      ctx.lineTo(px + tile * 0.3, py + tile * 0.7);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawFallingSlams(ctx: CanvasRenderingContext2D, state: RenderState, tile: number): void {
    for (const fb of state.falling) {
      if (fb.timer > 0.32) continue;
      const drop = 1 - fb.timer / 0.32;
      const lift = (1 - drop * drop) * tile * 4.0;
      ctx.save();
      ctx.globalAlpha = 0.45 + drop * 0.55;
      ctx.translate(0, -lift);
      this.drawIronBlock(ctx, fb.x, fb.y, tile);
      ctx.restore();
    }
  }

  /**
   * High-contrast floating holo-tile power-up with vector glyph AND legible bottom micro-label.
   */
  private drawPowerUp(ctx: CanvasRenderingContext2D, pu: PowerUpEntity, tile: number): void {
    const info = POWERUP_INFO[pu.type];
    const cx = (pu.x + 0.5) * tile;
    const bob = Math.sin(this.time * 4.4 + pu.id) * tile * 0.055;
    const cy = (pu.y + 0.5) * tile + bob;
    const s = tile * 0.38;

    const pop = Math.min(1, pu.age / 0.16);
    const scale = pop < 1 ? 0.4 + Math.sin(pop * Math.PI * 0.65) * 0.74 : 1;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Rotating subtle aura ring
    ctx.save();
    ctx.rotate(this.time * 1.4 + pu.id);
    ctx.strokeStyle = this.hexWithAlpha(info.color, 0.38);
    ctx.lineWidth = Math.max(1.5, tile * 0.045);
    ctx.setLineDash([s * 0.6, s * 0.45]);
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Soft radial glow
    ctx.fillStyle = this.hexWithAlpha(info.color, 0.24);
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Crisp dark-outlined holo-badge
    ctx.fillStyle = info.bg;
    ctx.strokeStyle = '#070910';
    ctx.lineWidth = Math.max(3, tile * 0.09);
    this.roundRect(ctx, -s, -s, s * 2, s * 2, s * 0.44);
    ctx.stroke();
    ctx.fill();

    ctx.strokeStyle = info.color;
    ctx.lineWidth = Math.max(1.8, tile * 0.055);
    this.roundRect(ctx, -s, -s, s * 2, s * 2, s * 0.44);
    ctx.stroke();

    // Vector Icon (shifted slightly up when micro-label fits)
    const hasLabel = tile >= 34;
    ctx.save();
    if (hasLabel) ctx.translate(0, -s * 0.14);
    const is = hasLabel ? s * 0.8 : s;

    ctx.fillStyle = info.color;
    ctx.strokeStyle = info.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pu.type === 'bomb') {
      ctx.beginPath();
      ctx.arc(0, is * 0.1, is * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = is * 0.16;
      ctx.beginPath();
      ctx.moveTo(is * 0.18, -is * 0.28);
      ctx.lineTo(is * 0.42, -is * 0.58);
      ctx.stroke();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(is * 0.46, -is * 0.6, is * 0.15, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'fire') {
      ctx.beginPath();
      ctx.moveTo(0, -is * 0.66);
      ctx.quadraticCurveTo(is * 0.6, -is * 0.05, is * 0.36, is * 0.45);
      ctx.quadraticCurveTo(0, is * 0.72, -is * 0.36, is * 0.45);
      ctx.quadraticCurveTo(-is * 0.6, -is * 0.05, 0, -is * 0.66);
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(0, is * 0.18, is * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'speed') {
      ctx.beginPath();
      ctx.moveTo(is * 0.14, -is * 0.66);
      ctx.lineTo(-is * 0.44, is * 0.08);
      ctx.lineTo(0, is * 0.08);
      ctx.lineTo(-is * 0.16, is * 0.66);
      ctx.lineTo(is * 0.46, -is * 0.1);
      ctx.lineTo(is * 0.04, -is * 0.1);
      ctx.closePath();
      ctx.fill();
    } else if (pu.type === 'kick') {
      ctx.beginPath();
      ctx.arc(-is * 0.36, 0, is * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = is * 0.18;
      ctx.beginPath();
      ctx.moveTo(-is * 0.02, -is * 0.34);
      ctx.lineTo(is * 0.36, 0);
      ctx.lineTo(-is * 0.02, is * 0.34);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(is * 0.28, -is * 0.34);
      ctx.lineTo(is * 0.6, 0);
      ctx.lineTo(is * 0.28, is * 0.34);
      ctx.stroke();
    } else if (pu.type === 'remote') {
      ctx.fillRect(-is * 0.36, -is * 0.1, is * 0.72, is * 0.66);
      ctx.lineWidth = is * 0.14;
      ctx.beginPath();
      ctx.moveTo(0, -is * 0.1);
      ctx.lineTo(0, -is * 0.56);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -is * 0.56, is * 0.18, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, is * 0.24, is * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -is * 0.64);
      ctx.lineTo(is * 0.54, -is * 0.32);
      ctx.lineTo(is * 0.44, is * 0.2);
      ctx.lineTo(0, is * 0.66);
      ctx.lineTo(-is * 0.44, is * 0.2);
      ctx.lineTo(-is * 0.54, -is * 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#D1FAE5';
      ctx.beginPath();
      ctx.arc(0, -is * 0.04, is * 0.17, 0, Math.PI * 2);
      ctx.fill();
    } else if (pu.type === 'skull') {
      ctx.beginPath();
      ctx.arc(0, -is * 0.12, is * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-is * 0.28, is * 0.14, is * 0.56, is * 0.36);
      ctx.fillStyle = info.bg;
      ctx.beginPath();
      ctx.arc(-is * 0.16, -is * 0.12, is * 0.11, 0, Math.PI * 2);
      ctx.arc(is * 0.16, -is * 0.12, is * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Legible micro-label pill on bottom rim
    if (hasLabel) {
      const fSize = Math.max(7, Math.min(10, Math.floor(tile * 0.2)));
      ctx.font = `800 ${fSize}px 'JetBrains Mono', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(info.short, 0, s * 0.66);
    }

    ctx.restore();
  }

  private drawBomb(ctx: CanvasRenderingContext2D, b: BombEntity, tile: number): void {
    const cx = b.x * tile;
    const cy = b.y * tile;

    let zLift = 0;
    if (b.flying) {
      const p = Math.max(0, Math.min(1, b.flyTimer / Math.max(0.01, b.flyDuration)));
      zLift = Math.sin(p * Math.PI) * b.flyHeight * tile * 0.64;
    }

    // Contact shadow
    const shadowScale = b.flying ? Math.max(0.42, 1 - zLift / (tile * 2.8)) : 1;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + tile * 0.27, tile * 0.34 * shadowScale, tile * 0.15 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ghost landing warning reticle while mid-air
    if (b.flying && b.isGhost) {
      const p = Math.min(1, b.flyTimer / Math.max(0.01, b.flyDuration));
      ctx.save();
      ctx.strokeStyle = `rgba(192, 132, 252, ${0.5 + 0.4 * Math.sin(this.time * 16)})`;
      ctx.lineWidth = Math.max(1.8, tile * 0.055);
      ctx.beginPath();
      ctx.arc(b.flyTargetX * tile, b.flyTargetY * tile, tile * (0.45 - p * 0.14), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const urgency = b.remote ? 0 : Math.max(0, 1 - b.fuse / Math.max(0.1, b.maxFuse));
    const pulseFreq = 6 + urgency * 22;
    const pulse = 1 + Math.sin(this.time * pulseFreq) * (0.045 + urgency * 0.1);
    const r = tile * 0.36 * pulse;

    ctx.save();
    ctx.translate(cx, cy - zLift);

    // Kicked slide motion blur
    if (!b.flying && (Math.abs(b.vx) > 0.1 || Math.abs(b.vy) > 0.1)) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.32)';
      ctx.beginPath();
      ctx.arc(-Math.sign(b.vx) * tile * 0.28, -Math.sign(b.vy) * tile * 0.28, r * 0.86, 0, Math.PI * 2);
      ctx.fill();
    }

    // Thick dark arcade ink outline
    ctx.fillStyle = '#05070D';
    ctx.beginPath();
    ctx.arc(0, 0, r + Math.max(1.5, tile * 0.05), 0, Math.PI * 2);
    ctx.fill();

    // Glossy 3D sphere gradient
    const bodyGrad = ctx.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.1, 0, 0, r * 1.1);
    if (b.isGhost) {
      bodyGrad.addColorStop(0, '#F3E8FF');
      bodyGrad.addColorStop(0.35, '#9333EA');
      bodyGrad.addColorStop(1, '#3B0764');
    } else if (b.remote) {
      bodyGrad.addColorStop(0, '#94A3B8');
      bodyGrad.addColorStop(0.45, '#312E81');
      bodyGrad.addColorStop(1, '#0F172A');
    } else {
      const hot = urgency > 0.65 && Math.sin(this.time * 30) > 0;
      bodyGrad.addColorStop(0, hot ? '#FECACA' : '#94A3B8');
      bodyGrad.addColorStop(0.35, hot ? '#DC2626' : '#334155');
      bodyGrad.addColorStop(1, '#090B12');
    }
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Crescent specular glass gleam
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.32, r * 0.28, r * 0.15, -Math.PI / 4, 0, Math.PI * 2);
    ctx.fill();

    // Glowing fuse timer ring
    const ringColor = b.isGhost ? '#E879F9' : b.remote ? '#D946EF' : urgency > 0.66 ? '#F43F5E' : '#FB923C';
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = Math.max(2.2, tile * 0.068);
    ctx.beginPath();
    const frac = b.remote ? 1 : Math.max(0.05, b.fuse / Math.max(0.1, b.maxFuse));
    ctx.arc(0, 0, r * 0.58, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();

    // Top metal collar
    ctx.fillStyle = '#64748B';
    this.roundRect(ctx, -r * 0.24, -r * 1.04, r * 0.48, r * 0.24, r * 0.08);
    ctx.fill();

    // Fuse wick OR Remote antenna
    if (b.remote) {
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(2, tile * 0.055);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.96);
      ctx.lineTo(0, -r * 1.44);
      ctx.stroke();
      const blink = Math.sin(this.time * 12) > 0;
      ctx.fillStyle = blink ? '#F43F5E' : '#A21CAF';
      ctx.beginPath();
      ctx.arc(0, -r * 1.48, tile * 0.1, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = Math.max(2.2, tile * 0.062);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(r * 0.05, -r * 0.96);
      ctx.quadraticCurveTo(r * 0.48, -r * 1.42, r * 0.7, -r * 1.12);
      ctx.stroke();

      // Starburst spark tip
      const sparkR = tile * (0.11 + 0.055 * Math.sin(this.time * 38));
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(r * 0.7, -r * 1.12, sparkR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(r * 0.7, -r * 1.12, sparkR * 0.48, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawFlames(ctx: CanvasRenderingContext2D, flames: FlameTile[], tile: number): void {
    ctx.save();
    for (const f of flames) {
      const life = Math.max(0, f.timer / Math.max(0.01, f.maxTimer));
      const wobble = 1 + 0.08 * Math.sin(this.time * 34 + f.x * 2 + f.y * 3);
      const thickness = tile * (0.38 + 0.44 * Math.sin(Math.min(1, life * 1.2) * Math.PI * 0.5)) * wobble;
      const cx = (f.x + 0.5) * tile;
      const cy = (f.y + 0.5) * tile;

      const outerColor = f.isGhost ? '#7E22CE' : '#DC2626';
      const midColor = f.isGhost ? '#C084FC' : '#FB923C';
      const coreColor = f.isGhost ? '#FAE8FF' : '#FFFBEB';

      const drawLayer = (scale: number, color: string) => {
        ctx.fillStyle = color;
        const w = thickness * scale;
        if (f.axis === 'center') {
          const r = tile * 0.5 * scale * (0.86 + life * 0.2);
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.axis === 'h') {
          const left = f.tip === 'l' ? cx - tile * 0.47 : cx - tile * 0.53;
          const right = f.tip === 'r' ? cx + tile * 0.47 : cx + tile * 0.53;
          this.roundRect(ctx, left, cy - w / 2, right - left, w, f.tip ? w * 0.48 : 2);
          ctx.fill();
        } else {
          const top = f.tip === 'u' ? cy - tile * 0.47 : cy - tile * 0.53;
          const bot = f.tip === 'd' ? cy + tile * 0.47 : cy + tile * 0.53;
          this.roundRect(ctx, cx - w / 2, top, w, bot - top, f.tip ? w * 0.48 : 2);
          ctx.fill();
        }
      };

      ctx.globalAlpha = Math.min(1, life * 1.9);
      drawLayer(1.08, outerColor);
      drawLayer(0.76, midColor);
      drawLayer(0.42, coreColor);
    }
    ctx.restore();
  }

  /**
   * Iconic, chunky 2.5D arcade Bomberman sprite with ink outline, colored bobble antenna & expressive visor!
   */
  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    p: PlayerEntity,
    isSelf: boolean,
    inPanic: boolean,
    tile: number
  ): void {
    const cx = p.x * tile;
    const cy = p.y * tile;
    const r = tile * 0.38;
    const moving = Math.hypot(p.vx, p.vy) > 0.25;
    const bob = moving
      ? Math.abs(Math.sin(p.walkPhase)) * tile * 0.095
      : Math.sin(this.time * 4.2 + p.idx) * tile * 0.03;

    ctx.save();

    if (p.invulnTimer > 0 && Math.floor(this.time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    // Contact drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + tile * 0.28, r * 0.96, r * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // Local Player unmistakable pulsing floor beacon ring
    if (isSelf) {
      const pulse = 0.65 + 0.3 * Math.sin(this.time * 5.6);
      ctx.strokeStyle = `rgba(255, 255, 255, ${pulse})`;
      ctx.lineWidth = Math.max(2, tile * 0.06);
      ctx.beginPath();
      ctx.ellipse(cx, cy + tile * 0.25, r * 1.24, r * 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.translate(cx, cy - bob);

    // Team under-aura
    if (p.team !== 'FFA') {
      ctx.fillStyle = p.team === 'A' ? 'rgba(56, 189, 248, 0.24)' : 'rgba(251, 113, 133, 0.24)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.22, 0, Math.PI * 2);
      ctx.fill();
    }

    const inkW = Math.max(2, tile * 0.065);

    // Swinging boots
    const stride = moving ? Math.sin(p.walkPhase) * r * 0.36 : 0;
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = '#05070D';
    ctx.lineWidth = inkW * 0.8;
    ctx.beginPath();
    ctx.ellipse(-r * 0.38, r * 0.62 + stride * 0.35, r * 0.28, r * 0.19, 0, 0, Math.PI * 2);
    ctx.ellipse(r * 0.38, r * 0.62 - stride * 0.35, r * 0.28, r * 0.19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Armored Torso Suit
    ctx.fillStyle = p.color;
    ctx.strokeStyle = '#05070D';
    ctx.lineWidth = inkW;
    this.roundRect(ctx, -r * 0.78, -r * 0.12, r * 1.56, r * 0.82, r * 0.4);
    ctx.fill();
    ctx.stroke();

    // Belt buckle highlight
    ctx.fillStyle = '#F8FAFC';
    this.roundRect(ctx, -r * 0.22, r * 0.22, r * 0.44, r * 0.18, r * 0.06);
    ctx.fill();

    // Bouncing Helmet Antenna + Colored Bobble
    const antSway = moving ? Math.sin(p.walkPhase) * r * 0.18 : Math.sin(this.time * 3 + p.idx) * r * 0.08;
    ctx.strokeStyle = '#05070D';
    ctx.lineWidth = Math.max(2.2, tile * 0.07);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.92);
    ctx.lineTo(antSway, -r * 1.28);
    ctx.stroke();

    ctx.fillStyle = p.color;
    ctx.strokeStyle = '#05070D';
    ctx.lineWidth = inkW * 0.8;
    ctx.beginPath();
    ctx.arc(antSway, -r * 1.32, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glossy Helmet Dome
    const helmGrad = ctx.createRadialGradient(-r * 0.28, -r * 0.56, r * 0.1, 0, -r * 0.26, r * 0.95);
    helmGrad.addColorStop(0, '#FFFFFF');
    helmGrad.addColorStop(0.68, '#E2E8F0');
    helmGrad.addColorStop(1, '#94A3B8');
    ctx.fillStyle = helmGrad;
    ctx.strokeStyle = '#05070D';
    ctx.lineWidth = inkW;
    ctx.beginPath();
    ctx.arc(0, -r * 0.26, r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Helmet Colored Crest Band
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.72, r * 0.36, r * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    // Facing Visor & Expressive Blinking/Panic Eyes
    const vx = p.dir === 1 ? r * 0.26 : p.dir === 3 ? -r * 0.26 : 0;
    const vy = p.dir === 0 ? -r * 0.56 : p.dir === 2 ? -r * 0.08 : -r * 0.2;
    if (p.dir !== 0) {
      ctx.fillStyle = '#0A0F1E';
      this.roundRect(ctx, vx - r * 0.44, vy - r * 0.2, r * 0.88, r * 0.4, r * 0.18);
      ctx.fill();

      const blinking = !inPanic && Math.sin(this.time * 1.1 + p.idx * 2.3) > 0.975;
      const eyeColor = p.curse !== 'none' ? '#FB7185' : inPanic ? '#FDE047' : '#38BDF8';
      ctx.fillStyle = eyeColor;
      if (blinking) {
        ctx.fillRect(vx - r * 0.26, vy - 1, r * 0.18, 2);
        ctx.fillRect(vx + r * 0.08, vy - 1, r * 0.18, 2);
      } else {
        const ew = inPanic ? r * 0.13 : r * 0.1;
        const eh = inPanic ? r * 0.16 : r * 0.14;
        ctx.beginPath();
        ctx.ellipse(vx - r * 0.18, vy, ew, eh, 0, 0, Math.PI * 2);
        ctx.ellipse(vx + r * 0.18, vy, ew, eh, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Back jetpack detail when facing up
      ctx.fillStyle = '#1E293B';
      this.roundRect(ctx, -r * 0.36, -r * 0.12, r * 0.72, r * 0.5, r * 0.15);
      ctx.fill();
    }

    // Stun Stars
    if (p.stunTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = this.time * 9 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.92, -r * 1.2 + Math.sin(a) * r * 0.28, r * 0.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Shield Vest Energy Bubble
    if (p.hasShield) {
      ctx.save();
      ctx.strokeStyle = `rgba(52, 211, 153, ${0.7 + 0.25 * Math.sin(this.time * 6)})`;
      ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
      ctx.lineWidth = Math.max(2, tile * 0.058);
      ctx.beginPath();
      ctx.arc(0, -r * 0.06, r * 1.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Skull Curse Swirl Ring
    if (p.curse !== 'none') {
      ctx.save();
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.65 + 0.35 * Math.sin(this.time * 12)})`;
      ctx.lineWidth = Math.max(2.2, tile * 0.06);
      ctx.setLineDash([r * 0.45, r * 0.32]);
      ctx.lineDashOffset = -this.time * 26;
      ctx.beginPath();
      ctx.arc(0, -r * 0.08, r * 1.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Compact Crisp Nameplate / Curse Pill
    if (tile >= 24) {
      const label = p.curse !== 'none' ? CURSE_LABELS[p.curse] : isSelf ? 'YOU' : p.name.slice(0, 9);
      const fontSize = Math.max(9, Math.min(12, Math.floor(tile * 0.22)));
      ctx.font = `800 ${fontSize}px 'JetBrains Mono', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const labelY = -r * 1.56;
      const metrics = ctx.measureText(label);
      const pw = metrics.width + 10;
      const ph = fontSize + 5;
      ctx.fillStyle =
        p.curse !== 'none'
          ? 'rgba(159, 18, 57, 0.94)'
          : isSelf
            ? 'rgba(14, 116, 144, 0.92)'
            : 'rgba(9, 12, 22, 0.8)';
      ctx.strokeStyle =
        p.curse !== 'none'
          ? 'rgba(253, 164, 175, 0.65)'
          : isSelf
            ? 'rgba(103, 232, 249, 0.7)'
            : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      this.roundRect(ctx, -pw / 2, labelY - ph, pw, ph, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = p.curse !== 'none' ? '#FFE4E6' : isSelf ? '#FFFFFF' : '#E2E8F0';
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
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = ready ? 'rgba(192, 132, 252, 0.65)' : 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(me.x * tile, me.y * tile);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    const pulse = 1 + 0.08 * Math.sin(this.time * 8);
    ctx.strokeStyle = ready ? '#E879F9' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = Math.max(2, tile * 0.065);
    ctx.beginPath();
    ctx.arc(tx, ty, tile * 0.38 * pulse, 0, Math.PI * 2);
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

    ctx.fillStyle = isSelf ? 'rgba(192, 132, 252, 0.38)' : 'rgba(148, 163, 184, 0.24)';
    ctx.strokeStyle = isSelf ? '#E879F9' : p.color;
    ctx.lineWidth = 2;
    this.roundRect(ctx, -s * 1.15, -s * 0.85, s * 2.3, s * 1.7, s * 0.55);
    ctx.fill();
    ctx.stroke();

    ctx.globalAlpha = 0.9;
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

    ctx.fillStyle = '#09090B';
    ctx.beginPath();
    ctx.arc(-s * 0.18, -s * 0.08, s * 0.11, 0, Math.PI * 2);
    ctx.arc(s * 0.18, -s * 0.08, s * 0.11, 0, Math.PI * 2);
    ctx.fill();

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
        ctx.strokeStyle = this.hexWithAlpha(p.color, ratio * 0.88);
        ctx.lineWidth = Math.max(1.6, tile * 0.1 * ratio);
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
      ctx.strokeStyle = 'rgba(6, 8, 15, 0.94)';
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
