import {
  DIR_DX,
  DIR_DY,
  type CycleState,
  type SimulationState,
  type WorldEventPacket
} from './types';

interface GlassShard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

interface ShockRing {
  x: number;
  y: number;
  color: string;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  lineWidth: number;
}

interface FloatingCallout {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface SparkDot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

/**
 * High-FPS HTML5 Canvas 2D renderer for Light-Cycle Royale.
 * Uses cached offscreen grid rendering + additive multi-pass neon ribbon strokes
 * so 10 glowing bikes + particles stay locked at 60-144Hz with zero frame drops.
 */
export class LightCycleRenderer {
  private shards: GlassShard[] = [];
  private rings: ShockRing[] = [];
  private callouts: FloatingCallout[] = [];
  private sparks: SparkDot[] = [];

  private gridCache: HTMLCanvasElement | null = null;
  private gridCacheKey = '';

  private shakeMag = 0;
  private shakeX = 0;
  private shakeY = 0;
  private flashAlpha = 0;
  private flashColor = '#FFFFFF';
  private hitstopTimer = 0;
  private lastRenderMs = 0;
  private animTime = 0;
  private lastSlipCalloutAt = 0;

  clearEffects(): void {
    this.shards = [];
    this.rings = [];
    this.callouts = [];
    this.sparks = [];
    this.shakeMag = 0;
    this.flashAlpha = 0;
    this.hitstopTimer = 0;
  }

  triggerEvents(
    events: WorldEventPacket[],
    state: SimulationState,
    localPlayerId: string,
    reducedMotion: boolean
  ): void {
    for (const ev of events) {
      const c = state.cycles[ev.cIdx];
      const isLocal = c?.id === localPlayerId;

      if (ev.k === 'die') {
        const col = c?.color ?? '#22D3EE';
        this.spawnShatter(ev.x, ev.y, col, isLocal ? 32 : 20);
        this.rings.push({
          x: ev.x,
          y: ev.y,
          color: col,
          radius: 0.4,
          maxRadius: isLocal ? 9.5 : 6.2,
          life: 0.48,
          maxLife: 0.48,
          lineWidth: isLocal ? 3.5 : 2.2
        });
        if (!reducedMotion) {
          this.shakeMag = Math.max(this.shakeMag, isLocal ? 11 : 5.5);
          if (isLocal) {
            this.hitstopTimer = 0.042;
            this.flashAlpha = 0.24;
            this.flashColor = col;
          }
        }
        if (ev.otherIdx !== undefined && ev.otherIdx >= 0 && ev.otherIdx !== ev.cIdx) {
          const killer = state.cycles[ev.otherIdx];
          if (killer?.id === localPlayerId) {
            this.callouts.push({
              x: ev.x,
              y: ev.y - 1.2,
              text: ev.reason === 'head-on' ? 'HEAD-ON!' : 'CUT +1!',
              color: '#FDE047',
              life: 0.9,
              maxLife: 0.9
            });
          }
        }
      } else if (ev.k === 'jump') {
        const col = c?.color ?? '#A78BFA';
        this.rings.push({
          x: ev.x,
          y: ev.y,
          color: '#E0E7FF',
          radius: 0.3,
          maxRadius: 3.8,
          life: 0.28,
          maxLife: 0.28,
          lineWidth: 2
        });
        if (isLocal) {
          this.callouts.push({
            x: ev.x,
            y: ev.y - 1,
            text: 'PHASE!',
            color: col,
            life: 0.65,
            maxLife: 0.65
          });
        }
      } else if (ev.k === 'land') {
        const col = c?.color ?? '#22D3EE';
        this.rings.push({
          x: ev.x,
          y: ev.y,
          color: col,
          radius: 0.4,
          maxRadius: 4.2,
          life: 0.32,
          maxLife: 0.32,
          lineWidth: 2.2
        });
        if (!reducedMotion && isLocal) {
          this.shakeMag = Math.max(this.shakeMag, 3.2);
        }
      } else if (ev.k === 'orb') {
        const col = c?.color ?? '#34D399';
        this.rings.push({
          x: ev.x,
          y: ev.y,
          color: col,
          radius: 0.3,
          maxRadius: 3.2,
          life: 0.3,
          maxLife: 0.3,
          lineWidth: 2
        });
        this.spawnSparks(ev.x, ev.y, col, 10);
        if (isLocal) {
          this.callouts.push({
            x: ev.x,
            y: ev.y - 1,
            text: '+TAIL',
            color: '#86EFAC',
            life: 0.7,
            maxLife: 0.7
          });
        }
      }
    }
  }

  private spawnShatter(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const spd = 6 + Math.random() * 24;
      const maxLife = 0.45 + Math.random() * 0.58;
      this.shards.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 16,
        size: 0.45 + Math.random() * 0.85,
        color: i % 4 === 0 ? '#FFFFFF' : color,
        life: maxLife,
        maxLife
      });
    }
    this.spawnSparks(x, y, '#FFFFFF', 12);
  }

  private spawnSparks(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 5 + Math.random() * 16;
      const maxLife = 0.18 + Math.random() * 0.25;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color,
        life: maxLife,
        maxLife,
        size: 0.18 + Math.random() * 0.22
      });
    }
  }

  private updateParticles(dt: number, state: SimulationState, localPlayerId: string): void {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      dt *= 0.2;
    }

    for (let i = this.shards.length - 1; i >= 0; i--) {
      const p = this.shards[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.shards.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.28, dt);
      p.vy *= Math.pow(0.28, dt);
      p.rot += p.vrot * dt;
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - p, 3);
      r.radius = 0.35 + (r.maxRadius - 0.35) * eased;
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= 0.92;
      sp.vy *= 0.92;
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const co = this.callouts[i];
      co.life -= dt;
      co.y -= dt * 2.2;
      if (co.life <= 0) this.callouts.splice(i, 1);
    }

    // Emit boost & slipstream exhaust sparks while playing
    if (state.phase === 'playing') {
      for (const c of state.cycles) {
        if (!c.alive) continue;
        if (c.boosting && Math.random() < 0.72) {
          const bx = c.x - DIR_DX[c.dir] * 0.55;
          const by = c.y - DIR_DY[c.dir] * 0.55;
          this.sparks.push({
            x: bx + (Math.random() - 0.5) * 0.25,
            y: by + (Math.random() - 0.5) * 0.25,
            vx: -DIR_DX[c.dir] * (8 + Math.random() * 8) + (Math.random() - 0.5) * 3,
            vy: -DIR_DY[c.dir] * (8 + Math.random() * 8) + (Math.random() - 0.5) * 3,
            color: Math.random() < 0.45 ? '#FFFFFF' : c.color,
            life: 0.16 + Math.random() * 0.12,
            maxLife: 0.28,
            size: 0.16 + Math.random() * 0.18
          });
        }
        if (c.slipActive && Math.random() < 0.55) {
          this.sparks.push({
            x: (c.x + c.slipWallX) * 0.5,
            y: (c.y + c.slipWallY) * 0.5,
            vx: -DIR_DX[c.dir] * 6 + (Math.random() - 0.5) * 4,
            vy: -DIR_DY[c.dir] * 6 + (Math.random() - 0.5) * 4,
            color: '#E0F2FE',
            life: 0.15,
            maxLife: 0.15,
            size: 0.18
          });
          if (c.id === localPlayerId && performance.now() - this.lastSlipCalloutAt > 1100) {
            this.lastSlipCalloutAt = performance.now();
            this.callouts.push({
              x: c.x,
              y: c.y - 1.3,
              text: 'SLIP +ENERGY',
              color: '#7DD3FC',
              life: 0.65,
              maxLife: 0.65
            });
          }
        }
      }
    }

    // Clamp particles to protect low-end GPUs in chaotic 10-bike crashes
    if (this.sparks.length > 200) this.sparks.splice(0, this.sparks.length - 200);
    if (this.shards.length > 200) this.shards.splice(0, this.shards.length - 200);
    if (this.rings.length > 32) this.rings.splice(0, this.rings.length - 32);
    if (this.callouts.length > 16) this.callouts.splice(0, this.callouts.length - 16);

    if (this.shakeMag > 0.1) {
      this.shakeMag *= Math.pow(0.015, dt);
      this.shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
      this.shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
    } else {
      this.shakeMag = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }

    if (this.flashAlpha > 0.005) {
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.4);
    } else {
      this.flashAlpha = 0;
    }
  }

  private ensureGridCache(
    arenaW: number,
    arenaH: number,
    cellPx: number,
    mode: SimulationState['settings']['mode']
  ): HTMLCanvasElement {
    const drawW = Math.max(1, Math.round(arenaW * cellPx));
    const drawH = Math.max(1, Math.round(arenaH * cellPx));
    const key = `${drawW}x${drawH}:${arenaW}x${arenaH}:${mode}`;
    if (this.gridCache && this.gridCacheKey === key) return this.gridCache;

    const cv = document.createElement('canvas');
    cv.width = drawW;
    cv.height = drawH;
    const ctx = cv.getContext('2d')!;

    // Deep synth-obsidian base gradient
    const bg = ctx.createRadialGradient(
      drawW * 0.5,
      drawH * 0.5,
      drawW * 0.08,
      drawW * 0.5,
      drawH * 0.5,
      drawW * 0.68
    );
    if (mode === 'Hyper Speed') {
      bg.addColorStop(0, '#120A24');
      bg.addColorStop(0.65, '#09071A');
      bg.addColorStop(1, '#05040D');
    } else if (mode === 'Team Ribbons') {
      bg.addColorStop(0, '#090B1A');
      bg.addColorStop(1, '#060711');
    } else {
      bg.addColorStop(0, '#0B0B1E');
      bg.addColorStop(0.7, '#070714');
      bg.addColorStop(1, '#04040C');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, drawW, drawH);

    // Subtle team hemisphere tint in Team Ribbons
    if (mode === 'Team Ribbons') {
      const leftG = ctx.createRadialGradient(0, drawH * 0.5, 4, 0, drawH * 0.5, drawW * 0.45);
      leftG.addColorStop(0, 'rgba(34, 211, 238, 0.08)');
      leftG.addColorStop(1, 'transparent');
      ctx.fillStyle = leftG;
      ctx.fillRect(0, 0, drawW, drawH);

      const rightG = ctx.createRadialGradient(
        drawW,
        drawH * 0.5,
        4,
        drawW,
        drawH * 0.5,
        drawW * 0.45
      );
      rightG.addColorStop(0, 'rgba(251, 113, 133, 0.08)');
      rightG.addColorStop(1, 'transparent');
      ctx.fillStyle = rightG;
      ctx.fillRect(0, 0, drawW, drawH);
    }

    // Fine synth grid
    ctx.lineWidth = 1;
    const fineAlpha = mode === 'Hyper Speed' ? 0.11 : 0.08;
    ctx.strokeStyle =
      mode === 'Hyper Speed'
        ? `rgba(192, 132, 252, ${fineAlpha})`
        : `rgba(125, 211, 252, ${fineAlpha})`;

    ctx.beginPath();
    for (let x = 0; x <= arenaW; x += 2) {
      const px = Math.round(x * cellPx) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, drawH);
    }
    for (let y = 0; y <= arenaH; y += 2) {
      const py = Math.round(y * cellPx) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(drawW, py);
    }
    ctx.stroke();

    // Major tactical sector grid every 10 cells
    ctx.strokeStyle =
      mode === 'Hyper Speed' ? 'rgba(244, 114, 182, 0.16)' : 'rgba(167, 139, 250, 0.16)';
    ctx.beginPath();
    for (let x = 0; x <= arenaW; x += 10) {
      const px = Math.round(x * cellPx) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, drawH);
    }
    for (let y = 0; y <= arenaH; y += 10) {
      const py = Math.round(y * cellPx) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(drawW, py);
    }
    ctx.stroke();

    // Intersection micro-dots on major grid
    ctx.fillStyle = 'rgba(224, 242, 254, 0.18)';
    for (let x = 10; x < arenaW; x += 10) {
      for (let y = 10; y < arenaH; y += 10) {
        ctx.fillRect(x * cellPx - 1, y * cellPx - 1, 2, 2);
      }
    }

    // Subtle center crest reticle
    const cx = drawW * 0.5;
    const cy = drawH * 0.5;
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(drawW, drawH) * 0.11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(drawW, drawH) * 0.04, 0, Math.PI * 2);
    ctx.stroke();

    // Corner L-brackets
    const bLen = Math.max(16, cellPx * 2.5);
    ctx.strokeStyle = mode === 'Hyper Speed' ? 'rgba(244, 114, 182, 0.55)' : 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 2;
    const corners: Array<[number, number, number, number]> = [
      [8, 8, 1, 1],
      [drawW - 8, 8, -1, 1],
      [8, drawH - 8, 1, -1],
      [drawW - 8, drawH - 8, -1, -1]
    ];
    for (const [x, y, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + sx * bLen, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * bLen);
      ctx.stroke();
    }

    this.gridCache = cv;
    this.gridCacheKey = key;
    return cv;
  }

  render(
    canvas: HTMLCanvasElement,
    state: SimulationState,
    localPlayerId: string,
    reducedMotion: boolean
  ): void {
    const now = performance.now();
    const dt = this.lastRenderMs > 0 ? Math.min(0.05, (now - this.lastRenderMs) / 1000) : 1 / 60;
    this.lastRenderMs = now;
    this.animTime += dt;

    this.updateParticles(dt, state, localPlayerId);

    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const tw = Math.round(rect.width * dpr);
    const th = Math.round(rect.height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Outer ambient backdrop around arena frame
    const viewW = rect.width;
    const viewH = rect.height;
    ctx.fillStyle = '#04050C';
    ctx.fillRect(0, 0, viewW, viewH);

    const padX = 16;
    const padY = 14;
    const cellPx = Math.min((viewW - padX * 2) / state.arenaW, (viewH - padY * 2) / state.arenaH);
    const arenaPxW = state.arenaW * cellPx;
    const arenaPxH = state.arenaH * cellPx;
    const offsetX = (viewW - arenaPxW) * 0.5 + (reducedMotion ? 0 : this.shakeX);
    const offsetY = (viewH - arenaPxH) * 0.5 + (reducedMotion ? 0 : this.shakeY);

    // Subtle atmospheric outer border glow
    const localCycle = state.cycles.find((c) => c.id === localPlayerId);
    const isHyper = state.settings.mode === 'Hyper Speed';
    const borderGlowCol = localCycle?.slipActive
      ? '#7DD3FC'
      : isHyper
        ? '#EC4899'
        : '#38BDF8';

    ctx.save();
    ctx.translate(offsetX, offsetY);

    // Blit cached grid floor
    const gridCv = this.ensureGridCache(state.arenaW, state.arenaH, cellPx, state.settings.mode);
    ctx.drawImage(gridCv, 0, 0, arenaPxW, arenaPxH);

    // Glowing arena perimeter plasma barrier
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = isHyper ? 'rgba(236, 72, 153, 0.25)' : 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 7;
    ctx.strokeRect(0, 0, arenaPxW, arenaPxH);
    ctx.restore();

    ctx.strokeStyle = borderGlowCol;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, arenaPxW, arenaPxH);
    ctx.globalAlpha = 1;

    // Speed vignette lines when local player is boosting or slipping!
    if (localCycle && localCycle.alive && (localCycle.boosting || localCycle.slipActive) && !reducedMotion) {
      const intense = localCycle.boosting ? 0.22 : 0.14;
      ctx.save();
      ctx.strokeStyle = localCycle.slipActive ? `rgba(125,211,252,${intense})` : `rgba(167,139,250,${intense})`;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 12; i++) {
        const phase = (this.animTime * 4.5 + i * 0.37) % 1;
        const side = i % 4;
        if (side === 0) {
          const x = phase * arenaPxW;
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - 24, 10); ctx.stroke();
        } else if (side === 1) {
          const x = (1 - phase) * arenaPxW;
          ctx.beginPath(); ctx.moveTo(x, arenaPxH); ctx.lineTo(x + 24, arenaPxH - 10); ctx.stroke();
        } else if (side === 2) {
          const y = phase * arenaPxH;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(10, y - 24); ctx.stroke();
        } else {
          const y = (1 - phase) * arenaPxH;
          ctx.beginPath(); ctx.moveTo(arenaPxW, y); ctx.lineTo(arenaPxW - 10, y + 24); ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Draw Endless Tail energy orbs
    if (state.orbs.length > 0) {
      for (const orb of state.orbs) {
        this.drawOrb(ctx, orb.x * cellPx, orb.y * cellPx, cellPx, orb.hue, orb.pulsePhase);
      }
    }

    // Draw solid energy ribbons (dead fading ribbons first, live ribbons crisp on top)
    for (const c of state.cycles) {
      if (!c.alive && c.deadFadeTimer > 0) {
        this.drawCycleRibbon(ctx, c, cellPx, localCycle, state);
      }
    }
    for (const c of state.cycles) {
      if (c.alive) {
        this.drawCycleRibbon(ctx, c, cellPx, localCycle, state);
      }
    }

    // Draw Slipstream spark arcs snapping from nearby enemy wall to drafting cycle
    for (const c of state.cycles) {
      if (c.alive && c.slipActive) {
        this.drawSlipArc(ctx, c, cellPx);
      }
    }

    // Draw shockwave rings
    for (const r of this.rings) {
      const alpha = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = alpha * 0.8;
      ctx.lineWidth = r.lineWidth * alpha;
      ctx.beginPath();
      ctx.arc(r.x * cellPx, r.y * cellPx, r.radius * cellPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Draw light-cycles (grounded first, airborne jumping cycles on top!)
    for (const c of state.cycles) {
      if (c.alive && c.jumpTimer <= 0) {
        this.drawCycleSprite(ctx, c, cellPx, c.id === localPlayerId, state);
      }
    }
    for (const c of state.cycles) {
      if (c.alive && c.jumpTimer > 0) {
        this.drawCycleSprite(ctx, c, cellPx, c.id === localPlayerId, state);
      }
    }

    // Draw sparks & glass-shard explosion debris
    if (this.sparks.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const sp of this.sparks) {
        const a = Math.max(0, sp.life / sp.maxLife);
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(sp.x * cellPx, sp.y * cellPx, Math.max(1.2, sp.size * cellPx), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (this.shards.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const sh of this.shards) {
        const a = Math.max(0, sh.life / sh.maxLife);
        const s = sh.size * cellPx * (0.45 + 0.55 * a);
        ctx.save();
        ctx.translate(sh.x * cellPx, sh.y * cellPx);
        ctx.rotate(sh.rot);
        ctx.globalAlpha = a * 0.95;
        ctx.fillStyle = sh.color;
        ctx.beginPath();
        ctx.moveTo(s, 0);
        ctx.lineTo(-s * 0.7, -s * 0.55);
        ctx.lineTo(-s * 0.3, s * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // Floating crisp callouts (+TAIL, SLIP, PHASE!, CUT +1!)
    if (this.callouts.length > 0) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `800 ${Math.max(10, Math.round(cellPx * 1.05))}px "JetBrains Mono", monospace`;
      for (const co of this.callouts) {
        const a = Math.max(0, Math.min(1, (co.life / co.maxLife) * 1.6));
        ctx.globalAlpha = a;
        ctx.fillStyle = '#05060F';
        ctx.fillText(co.text, co.x * cellPx + 1, co.y * cellPx + 1);
        ctx.fillStyle = co.color;
        ctx.fillText(co.text, co.x * cellPx, co.y * cellPx);
      }
      ctx.restore();
    }

    // Countdown facing direction chevrons & player badges so nobody crashes blind on frame 1!
    if (state.phase === 'countdown') {
      for (const c of state.cycles) {
        if (!c.alive) continue;
        this.drawSpawnGuide(ctx, c, cellPx, c.id === localPlayerId);
      }
    }

    ctx.restore();

    // Subtle impact screen flash when local bike shatters
    if (this.flashAlpha > 0 && !reducedMotion) {
      ctx.save();
      ctx.fillStyle = this.flashColor;
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawCycleRibbon(
    ctx: CanvasRenderingContext2D,
    c: CycleState,
    cellPx: number,
    localCycle: CycleState | undefined,
    state: SimulationState
  ): void {
    const verts = c.vertices;
    if (verts.length === 0) return;

    const isTeammateSafe =
      state.settings.mode === 'Team Ribbons' &&
      localCycle !== undefined &&
      localCycle.idx !== c.idx &&
      localCycle.team === c.team;

    let alphaMul = 1;
    let flickerDead = false;
    if (!c.alive) {
      const ratio = Math.max(0, c.deadFadeTimer / Math.max(0.01, state.settings.deadRibbonSec));
      flickerDead = true;
      // Accelerating disintegration flicker before opening the corridor!
      const flicker = 0.55 + 0.45 * Math.sin(this.animTime * (28 + (1 - ratio) * 45) + c.idx);
      alphaMul = ratio * flicker;
    }

    // Build path runs split by phase-jump gaps
    const solidPath = new Path2D();
    const gapPath = new Path2D();
    let hasSolid = false;
    let hasGap = false;

    for (let i = 0; i < verts.length - 1; i++) {
      const a = verts[i];
      const b = verts[i + 1];
      if (b.gap) {
        gapPath.moveTo(a.x * cellPx, a.y * cellPx);
        gapPath.lineTo(b.x * cellPx, b.y * cellPx);
        hasGap = true;
      } else {
        solidPath.moveTo(a.x * cellPx, a.y * cellPx);
        solidPath.lineTo(b.x * cellPx, b.y * cellPx);
        hasSolid = true;
      }
    }

    if (c.alive) {
      const last = verts[verts.length - 1];
      if (c.jumpTimer > 0) {
        gapPath.moveTo(last.x * cellPx, last.y * cellPx);
        gapPath.lineTo(c.x * cellPx, c.y * cellPx);
        hasGap = true;
      } else {
        solidPath.moveTo(last.x * cellPx, last.y * cellPx);
        solidPath.lineTo(c.x * cellPx, c.y * cellPx);
        hasSolid = true;
      }
    }

    // Draw dashed ghost lines across phase-jump gaps
    if (hasGap) {
      ctx.save();
      ctx.strokeStyle = c.color;
      ctx.globalAlpha = 0.34 * alphaMul;
      ctx.lineWidth = Math.max(1.5, cellPx * 0.16);
      ctx.setLineDash([cellPx * 0.45, cellPx * 0.45]);
      ctx.stroke(gapPath);
      ctx.restore();
    }

    if (!hasSolid) return;

    const baseW = Math.max(2.2, cellPx * 0.34);

    if (isTeammateSafe) {
      // Friendly ribbons glow softly dashed so players instantly read them as safe to cross!
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = c.color;
      ctx.globalAlpha = 0.13 * alphaMul;
      ctx.lineWidth = baseW * 2.8;
      ctx.stroke(solidPath);

      ctx.setLineDash([cellPx * 0.9, cellPx * 0.45]);
      ctx.globalAlpha = 0.5 * alphaMul;
      ctx.lineWidth = baseW * 0.95;
      ctx.stroke(solidPath);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (flickerDead) {
      ctx.setLineDash([cellPx * 1.1, cellPx * 0.55]);
      ctx.lineDashOffset = -this.animTime * cellPx * 6;
    }

    // Pass 1: wide additive outer neon bloom
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = c.color;
    ctx.globalAlpha = (c.boosting ? 0.24 : 0.16) * alphaMul;
    ctx.lineWidth = baseW * (c.boosting ? 4.4 : 3.4);
    ctx.stroke(solidPath);

    // Pass 2: vibrant saturated mid-ribbon
    ctx.globalAlpha = 0.85 * alphaMul;
    ctx.lineWidth = baseW * 1.35;
    ctx.stroke(solidPath);

    // Pass 3: crisp hot white-tinted plasma core
    ctx.strokeStyle = c.killFlashTimer > 0 ? '#FEF08A' : '#FFFFFF';
    ctx.globalAlpha = 0.92 * alphaMul;
    ctx.lineWidth = Math.max(1.2, baseW * 0.46);
    ctx.stroke(solidPath);

    ctx.restore();
  }

  private drawSlipArc(ctx: CanvasRenderingContext2D, c: CycleState, cellPx: number): void {
    const x1 = c.x * cellPx;
    const y1 = c.y * cellPx;
    const x2 = c.slipWallX * cellPx;
    const y2 = c.slipWallY * cellPx;
    const midX = (x1 + x2) * 0.5 + (Math.random() - 0.5) * cellPx * 0.65;
    const midY = (y1 + y2) * 0.5 + (Math.random() - 0.5) * cellPx * 0.65;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#7DD3FC';
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(midX, midY);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = 0.9;
    ctx.stroke();
    ctx.restore();
  }

  private drawOrb(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    cellPx: number,
    hue: number,
    phase: number
  ): void {
    const pulse = 0.85 + Math.sin(this.animTime * 5 + phase) * 0.18;
    const r = Math.max(3.5, cellPx * 0.62 * pulse);
    const col = `hsl(${hue}, 95%, 65%)`;

    ctx.save();
    ctx.translate(px, py);

    // Pulsing pickup aura
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2);
    ctx.stroke();

    // Faceted rotating diamond core
    ctx.rotate(this.animTime * 2.2 + phase);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.78, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.78, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawCycleSprite(
    ctx: CanvasRenderingContext2D,
    c: CycleState,
    cellPx: number,
    isLocal: boolean,
    state: SimulationState
  ): void {
    const px = c.x * cellPx;
    const py = c.y * cellPx;
    const angles: Record<number, number> = { 0: -Math.PI / 2, 1: 0, 2: Math.PI / 2, 3: Math.PI };
    const angle = angles[c.dir] ?? 0;

    // Parabolic aerial scale when Phase-Jumping!
    let elev = 0;
    if (c.jumpTimer > 0) {
      const frac = 1 - Math.max(0, Math.min(1, c.jumpTimer / state.settings.jumpDurationSec));
      elev = Math.sin(frac * Math.PI);
    }

    const scale = 1 + elev * 0.44;
    const bodyLen = Math.max(10, cellPx * 1.48);
    const bodyWid = Math.max(4.5, cellPx * 0.64);

    // Ground contact shadow while airborne
    if (elev > 0.02) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, elev * cellPx * 0.55, bodyLen * 0.46, bodyWid * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(px, py - elev * cellPx * 0.58);

    // Subtle local player tracking ring so your eye locks onto yourself even in 10P chaos
    if (isLocal) {
      ctx.save();
      ctx.strokeStyle = elev > 0.05 ? '#E0E7FF' : c.color;
      ctx.globalAlpha = 0.36 + 0.14 * Math.sin(this.animTime * 6);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bodyLen * 0.92, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Phase-jump halo aura
    if (elev > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#C4B5FD';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.7 * elev;
      ctx.beginPath();
      ctx.arc(0, 0, bodyLen * 0.8 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.rotate(angle);
    ctx.scale(scale, scale);

    // Engine thruster cone (expands dramatically during Turbo Boost / Slipstream!)
    const thrustLen = bodyLen * (c.boosting ? 0.98 : c.slipActive ? 0.72 : 0.42);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const tg = ctx.createLinearGradient(-bodyLen * 0.45, 0, -bodyLen * 0.45 - thrustLen, 0);
    tg.addColorStop(0, '#FFFFFF');
    tg.addColorStop(0.35, c.color);
    tg.addColorStop(1, 'transparent');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(-bodyLen * 0.4, -bodyWid * 0.38);
    ctx.lineTo(-bodyLen * 0.4 - thrustLen, 0);
    ctx.lineTo(-bodyLen * 0.4, bodyWid * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Headlight glow bloom
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const rg = ctx.createRadialGradient(bodyLen * 0.35, 0, 1, bodyLen * 0.35, 0, bodyLen * 1.1);
    rg.addColorStop(0, c.color);
    rg.addColorStop(1, 'transparent');
    ctx.globalAlpha = c.boosting ? 0.55 : 0.32;
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(bodyLen * 0.35, 0, bodyLen * 1.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Sleek armored light-cycle chassis silhouette
    ctx.fillStyle = '#090D18';
    ctx.strokeStyle = c.color;
    ctx.lineWidth = Math.max(1.2, cellPx * 0.14);
    ctx.beginPath();
    ctx.moveTo(bodyLen * 0.56, 0); // Sharp nose
    ctx.lineTo(bodyLen * 0.2, -bodyWid * 0.56);
    ctx.lineTo(-bodyLen * 0.48, -bodyWid * 0.5);
    ctx.lineTo(-bodyLen * 0.56, 0);
    ctx.lineTo(-bodyLen * 0.48, bodyWid * 0.5);
    ctx.lineTo(bodyLen * 0.2, bodyWid * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing front & rear energy wheels
    ctx.fillStyle = c.color;
    ctx.fillRect(bodyLen * 0.1, -bodyWid * 0.4, bodyLen * 0.26, bodyWid * 0.18);
    ctx.fillRect(bodyLen * 0.1, bodyWid * 0.22, bodyLen * 0.26, bodyWid * 0.18);
    ctx.fillRect(-bodyLen * 0.44, -bodyWid * 0.38, bodyLen * 0.24, bodyWid * 0.18);
    ctx.fillRect(-bodyLen * 0.44, bodyWid * 0.2, bodyLen * 0.24, bodyWid * 0.18);

    // Hot white canopy spine stripe
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(-bodyLen * 0.28, -bodyWid * 0.14, bodyLen * 0.62, bodyWid * 0.28, 2);
    ctx.fill();

    ctx.restore();

    // Compact name tag above cycle in Team / 1-player orientation or countdown
    if (state.phase === 'countdown' || isLocal) {
      ctx.save();
      ctx.font = `700 ${Math.max(9, Math.round(cellPx * 0.85))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = isLocal ? '#F8FAFC' : c.color;
      ctx.globalAlpha = state.phase === 'countdown' ? 0.92 : 0.65;
      const label = isLocal ? 'YOU' : c.name.slice(0, 8);
      ctx.fillText(label, px, py - bodyLen * 1.15 - elev * cellPx * 0.5);
      ctx.restore();
    }
  }

  private drawSpawnGuide(
    ctx: CanvasRenderingContext2D,
    c: CycleState,
    cellPx: number,
    isLocal: boolean
  ): void {
    const dx = DIR_DX[c.dir];
    const dy = DIR_DY[c.dir];
    const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 9);

    ctx.save();
    ctx.strokeStyle = c.color;
    ctx.globalAlpha = (isLocal ? 0.85 : 0.5) * (0.65 + 0.35 * pulse);
    ctx.lineWidth = isLocal ? 2.4 : 1.6;
    ctx.setLineDash([cellPx * 0.55, cellPx * 0.4]);
    ctx.beginPath();
    ctx.moveTo(c.x * cellPx + dx * cellPx * 1.2, c.y * cellPx + dy * cellPx * 1.2);
    ctx.lineTo(c.x * cellPx + dx * cellPx * 5.2, c.y * cellPx + dy * cellPx * 5.2);
    ctx.stroke();

    // Forward chevron tip
    ctx.setLineDash([]);
    const tipX = c.x * cellPx + dx * cellPx * 5.4;
    const tipY = c.y * cellPx + dy * cellPx * 5.4;
    const px = -dy * cellPx * 0.55;
    const py = dx * cellPx * 0.55;
    ctx.beginPath();
    ctx.moveTo(tipX - dx * cellPx * 0.9 + px, tipY - dy * cellPx * 0.9 + py);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX - dx * cellPx * 0.9 - px, tipY - dy * cellPx * 0.9 - py);
    ctx.stroke();
    ctx.restore();
  }
}
