import {
  AMMO_COST,
  MAX_UPGRADE_TIER,
  MED_COST,
  computeArenaLayout,
  formatCash,
  getTierBadgeColor,
  getTracerColor,
  getTurretUpgradeCost,
  type ArenaLayout,
  type FxEvent,
  type HostSnapshotPacket,
  type PickupSnap,
  type PlayerSnap,
  type ZombieSnap
} from './types';
import { WEAPON_DEFS } from './weapons';

const MAX_PARTICLES = 220;
const MAX_BEAMS = 18;
const MAX_RINGS = 24;
const MAX_TEXTS = 44;
const MAX_DECALS = 120;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  c: string;
}

interface BeamFx {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  c: string;
  life: number;
  maxLife: number;
}

interface RingFx {
  x: number;
  y: number;
  r: number;
  c: string;
  life: number;
  maxLife: number;
}

interface FloatingText {
  x: number;
  y: number;
  txt: string;
  c: string;
  life: number;
  maxLife: number;
}

interface Decal {
  x: number;
  y: number;
  r: number;
  c: string;
}

export interface VfxState {
  particles: Particle[];
  beams: BeamFx[];
  rings: RingFx[];
  texts: FloatingText[];
  decals: Decal[];
  nukeFlash: number;
  camX: number;
  camY: number;
  camInit: boolean;
  auraTrailAccum: number;
  cachedLayoutKey: string;
  cachedLayout: ArenaLayout | null;
  staticCanvas: HTMLCanvasElement | null;
  nightCanvas: HTMLCanvasElement | null;
  nightCtx: CanvasRenderingContext2D | null;
}

export function createVfxState(): VfxState {
  return {
    particles: [],
    beams: [],
    rings: [],
    texts: [],
    decals: [],
    nukeFlash: 0,
    camX: 800,
    camY: 500,
    camInit: false,
    auraTrailAccum: 0,
    cachedLayoutKey: '',
    cachedLayout: null,
    staticCanvas: null,
    nightCanvas: null,
    nightCtx: null
  };
}

function buildStaticArenaCanvas(layout: ArenaLayout): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = layout.arenaW;
  c.height = layout.arenaH;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const W = layout.arenaW;
  const H = layout.arenaH;
  const roadHalf = Math.max(108, layout.gateHalfSpan + 16);

  // 1. Outer darkened asphalt wasteland
  ctx.fillStyle = '#0F141B';
  ctx.fillRect(0, 0, W, H);

  // Subtle asphalt approach roads leading cleanly to all 4 gates
  ctx.fillStyle = '#141B24';
  ctx.fillRect(W * 0.5 - roadHalf, 0, roadHalf * 2, H);
  ctx.fillRect(0, H * 0.5 - roadHalf, W, roadHalf * 2);

  // Road dashed lane centerlines outside compound
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 16]);
  ctx.beginPath();
  ctx.moveTo(W * 0.5, 0);
  ctx.lineTo(W * 0.5, layout.compoundTop - 22);
  ctx.moveTo(W * 0.5, layout.compoundBottom + 22);
  ctx.lineTo(W * 0.5, H);
  ctx.moveTo(0, H * 0.5);
  ctx.lineTo(layout.compoundLeft - 22, H * 0.5);
  ctx.moveTo(layout.compoundRight + 22, H * 0.5);
  ctx.lineTo(W, H * 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // Outer perimeter tactical grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 80) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = 0; y <= H; y += 80) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Outer boundary border ring
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, W - 8, H - 8);

  // 2. Central Fortified Compound Courtyard (reinforced concrete slab)
  ctx.fillStyle = '#1A222E';
  ctx.fillRect(
    layout.compoundLeft,
    layout.compoundTop,
    layout.compoundRight - layout.compoundLeft,
    layout.compoundBottom - layout.compoundTop
  );

  // Subtle inner apron border
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(
    layout.compoundLeft + 18,
    layout.compoundTop + 18,
    layout.compoundRight - layout.compoundLeft - 36,
    layout.compoundBottom - layout.compoundTop - 36
  );

  // Concrete expansion seams
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = layout.compoundLeft; x <= layout.compoundRight; x += 80) {
    ctx.moveTo(x, layout.compoundTop);
    ctx.lineTo(x, layout.compoundBottom);
  }
  for (let y = layout.compoundTop; y <= layout.compoundBottom; y += 80) {
    ctx.moveTo(layout.compoundLeft, y);
    ctx.lineTo(layout.compoundRight, y);
  }
  ctx.stroke();

  // Warning hazard apron stripes inside each gate doorway
  for (const g of layout.gates) {
    ctx.save();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.09)';
    if (g.horizontal) {
      const stripY = g.id === 'north' ? g.y + g.h : g.y - 16;
      ctx.fillRect(g.x, stripY, g.w, 16);
    } else {
      const stripX = g.id === 'west' ? g.x + g.w : g.x - 16;
      ctx.fillRect(stripX, g.y, 16, g.h);
    }
    ctx.restore();
  }

  // 3. Solid Compound Concrete Walls (cached once per sector scale!)
  for (const w of layout.walls) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillRect(w.x + 4, w.y + 5, w.w, w.h);

    ctx.fillStyle = '#334155';
    ctx.fillRect(w.x, w.y, w.w, w.h);

    ctx.fillStyle = '#475569';
    ctx.fillRect(w.x + 3, w.y + 3, w.w - 6, w.h - 6);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
  }

  // Corner steel buttress caps on the 4 compound corners
  const corners = [
    [layout.compoundLeft, layout.compoundTop],
    [layout.compoundRight, layout.compoundTop],
    [layout.compoundLeft, layout.compoundBottom],
    [layout.compoundRight, layout.compoundBottom]
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 17, cy - 17, 34, 34);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 16, cy - 16, 32, 32);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(cx - 4, cy - 4, 8, 8);
  }

  return c;
}

function spawnParticle(
  vfx: VfxState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  r: number,
  life: number,
  c: string
): void {
  if (vfx.particles.length >= MAX_PARTICLES) {
    vfx.particles.shift();
  }
  vfx.particles.push({ x, y, vx, vy, r, life, maxLife: life, c });
}

export function ingestFxEvents(vfx: VfxState, events: FxEvent[]): void {
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const x = ev.x ?? 0;
    const y = ev.y ?? 0;
    const c = ev.c ?? '#FDE68A';

    if (ev.t === 'muzzle') {
      for (let k = 0; k < 3; k++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 70 + Math.random() * 140;
        spawnParticle(vfx, x, y, Math.cos(ang) * spd, Math.sin(ang) * spd, 2.4 + Math.random() * 1.8, 0.14, c);
      }
    } else if (ev.t === 'hit') {
      for (let k = 0; k < 4; k++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 55 + Math.random() * 135;
        spawnParticle(vfx, x, y, Math.cos(ang) * spd, Math.sin(ang) * spd, 2 + Math.random() * 2.4, 0.22, c);
      }
    } else if (ev.t === 'nuke') {
      vfx.nukeFlash = 0.42;
      if (vfx.rings.length >= MAX_RINGS) vfx.rings.shift();
      vfx.rings.push({ x, y, r: ev.r ?? 620, c: '#F59E0B', life: 0.6, maxLife: 0.6 });
    } else if (ev.t === 'explode' || ev.t === 'slam') {
      const rad = ev.r ?? 60;
      if (vfx.rings.length >= MAX_RINGS) vfx.rings.shift();
      vfx.rings.push({ x, y, r: rad, c, life: 0.36, maxLife: 0.36 });

      if (vfx.decals.length >= MAX_DECALS) vfx.decals.shift();
      vfx.decals.push({
        x,
        y,
        r: Math.min(36, rad * 0.42),
        c: ev.t === 'slam' ? 'rgba(15, 23, 42, 0.55)' : rad > 80 ? 'rgba(24, 24, 27, 0.55)' : 'rgba(127, 29, 29, 0.36)'
      });

      const count = rad > 60 ? 14 : 6;
      for (let k = 0; k < count; k++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 85 + Math.random() * 270;
        spawnParticle(vfx, x, y, Math.cos(ang) * spd, Math.sin(ang) * spd, 3 + Math.random() * 3.8, 0.38, c);
      }
    } else if (ev.t === 'burn') {
      if (vfx.rings.length >= MAX_RINGS) vfx.rings.shift();
      vfx.rings.push({ x, y, r: ev.r ?? 52, c, life: 0.22, maxLife: 0.22 });
    } else if (ev.t === 'rail') {
      if (vfx.beams.length >= MAX_BEAMS) vfx.beams.shift();
      vfx.beams.push({
        x1: x,
        y1: y,
        x2: ev.x2 ?? x,
        y2: ev.y2 ?? y,
        c,
        life: 0.24,
        maxLife: 0.24
      });
    } else if (ev.t === 'repair' || ev.t === 'revive') {
      const col = ev.t === 'revive' ? '#34D399' : '#F59E0B';
      if (vfx.rings.length >= MAX_RINGS) vfx.rings.shift();
      vfx.rings.push({ x, y, r: ev.t === 'revive' ? 58 : 34, c: col, life: 0.35, maxLife: 0.35 });
      for (let k = 0; k < 6; k++) {
        const ang = Math.random() * Math.PI * 2;
        spawnParticle(vfx, x, y, Math.cos(ang) * 90, Math.sin(ang) * 90, 2.4, 0.3, col);
      }
    } else if (ev.t === 'text' && ev.txt) {
      if (vfx.texts.length >= MAX_TEXTS) vfx.texts.shift();
      vfx.texts.push({ x, y, txt: ev.txt, c, life: 1.35, maxLife: 1.35 });
    }
  }
}

export function stepVfx(vfx: VfxState, dt: number): void {
  if (vfx.nukeFlash > 0) vfx.nukeFlash = Math.max(0, vfx.nukeFlash - dt * 1.4);
  vfx.auraTrailAccum += dt;

  for (let i = vfx.particles.length - 1; i >= 0; i--) {
    const p = vfx.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      vfx.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
  }

  for (let i = vfx.beams.length - 1; i >= 0; i--) {
    vfx.beams[i].life -= dt;
    if (vfx.beams[i].life <= 0) vfx.beams.splice(i, 1);
  }

  for (let i = vfx.rings.length - 1; i >= 0; i--) {
    vfx.rings[i].life -= dt;
    if (vfx.rings[i].life <= 0) vfx.rings.splice(i, 1);
  }

  for (let i = vfx.texts.length - 1; i >= 0; i--) {
    const t = vfx.texts[i];
    t.life -= dt;
    t.y -= 28 * dt;
    if (t.life <= 0) vfx.texts.splice(i, 1);
  }
}

export function renderZombieSiegeFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snap: HostSnapshotPacket,
  vfx: VfxState,
  selfPlayerId: string,
  nowSec: number,
  cameraZoomMul = 1.0,
  showMinimap = false
): { scale: number; offsetX: number; offsetY: number } {
  const layoutKey = `${snap.baseScale ?? 1}:${snap.areaLevel ?? 1}`;
  if (!vfx.cachedLayout || vfx.cachedLayoutKey !== layoutKey || !vfx.staticCanvas) {
    vfx.cachedLayoutKey = layoutKey;
    vfx.cachedLayout = computeArenaLayout(snap.baseScale ?? 1, snap.areaLevel ?? 1);
    vfx.staticCanvas = buildStaticArenaCanvas(vfx.cachedLayout);
    vfx.decals = [];
  }
  const layout = vfx.cachedLayout;

  const selfP = snap.players.find((p) => p.id === selfPlayerId);

  // Spawn lightweight ambient aura trail particles (every ~120ms, zero lag!)
  if (vfx.auraTrailAccum >= 0.12) {
    vfx.auraTrailAccum = 0;
    for (let i = 0; i < snap.players.length; i++) {
      const p = snap.players[i];
      if (p.dead || !p.cos || p.cos.aura === 'none') continue;
      const col =
        p.cos.aura === 'embers'
          ? '#FF6B2B'
          : p.cos.aura === 'frost'
            ? '#38BDF8'
            : p.cos.aura === 'cyber'
              ? '#2EE6A6'
              : p.cos.aura === 'void'
                ? '#C084FC'
                : '#FACC15';
      const ang = Math.random() * Math.PI * 2;
      spawnParticle(
        vfx,
        p.x + Math.cos(ang) * 14,
        p.y + Math.sin(ang) * 14,
        Math.cos(ang) * 20,
        Math.sin(ang) * 20 - 12,
        2.1,
        0.34,
        col
      );
    }
  }

  // Smooth rock-steady camera (ZERO screen shake!) supporting Fit OR Zoom-Follow on scalable arenas
  const fitScale = Math.min(width / layout.arenaW, height / layout.arenaH);
  const clampedZoom = Math.max(1.0, Math.min(2.6, cameraZoomMul));
  const scale = fitScale * clampedZoom;

  let offsetX: number;
  let offsetY: number;

  if (clampedZoom <= 1.01) {
    offsetX = (width - layout.arenaW * scale) * 0.5;
    offsetY = (height - layout.arenaH * scale) * 0.5;
    vfx.camX = layout.arenaW * 0.5;
    vfx.camY = layout.arenaH * 0.5;
    vfx.camInit = true;
  } else {
    const targetX = selfP && !selfP.dead ? selfP.x : layout.arenaW * 0.5;
    const targetY = selfP && !selfP.dead ? selfP.y : layout.arenaH * 0.5;
    if (!vfx.camInit) {
      vfx.camX = targetX;
      vfx.camY = targetY;
      vfx.camInit = true;
    } else {
      vfx.camX += (targetX - vfx.camX) * 0.14;
      vfx.camY += (targetY - vfx.camY) * 0.14;
    }
    const worldScreenW = layout.arenaW * scale;
    const worldScreenH = layout.arenaH * scale;
    if (worldScreenW <= width) {
      offsetX = (width - worldScreenW) * 0.5;
    } else {
      offsetX = Math.min(0, Math.max(width - worldScreenW, width * 0.5 - vfx.camX * scale));
    }
    if (worldScreenH <= height) {
      offsetY = (height - worldScreenH) * 0.5;
    } else {
      offsetY = Math.min(0, Math.max(height - worldScreenH, height * 0.5 - vfx.camY * scale));
    }
  }

  ctx.fillStyle = '#07090D';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  // 1. Blit pre-rendered static compound + roads + walls
  ctx.drawImage(vfx.staticCanvas, 0, 0);

  // Helipad / extraction circle in center
  ctx.strokeStyle = snap.phase === 'extraction' ? 'rgba(52, 211, 153, 0.85)' : 'rgba(245, 158, 11, 0.22)';
  ctx.lineWidth = snap.phase === 'extraction' ? 4 : 2;
  ctx.beginPath();
  ctx.arc(layout.arenaW * 0.5, layout.arenaH * 0.5, 68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = snap.phase === 'extraction' ? 'rgba(52, 211, 153, 0.32)' : 'rgba(148, 163, 184, 0.14)';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', layout.arenaW * 0.5, layout.arenaH * 0.5 + 2);

  // 2. Decals
  for (let i = 0; i < vfx.decals.length; i++) {
    const d = vfx.decals[i];
    ctx.fillStyle = d.c;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Acid Pools
  for (let i = 0; i < snap.pools.length; i++) {
    const pl = snap.pools[i];
    const alpha = Math.min(0.65, pl.t * 0.25);
    ctx.fillStyle = `rgba(132, 204, 22, ${alpha * 0.45})`;
    ctx.beginPath();
    ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(163, 230, 53, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // 4. Interactable Stations (Arsenal Crate & Med/Ammo)
  for (const st of layout.stations) {
    const isArsenal = st.id === 'arsenal';
    const col = isArsenal ? '#F59E0B' : '#34D399';
    const near = selfP && !selfP.dead && Math.hypot(selfP.x - st.x, selfP.y - st.y) <= st.radius + 26;

    ctx.fillStyle = near ? 'rgba(255,255,255,0.1)' : 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = near ? col : 'rgba(148, 163, 184, 0.34)';
    ctx.lineWidth = near ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(st.x - 32, st.y - 24, 64, 48, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = col;
    if (isArsenal) {
      ctx.fillRect(st.x - 16, st.y - 10, 32, 20);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(st.x - 10, st.y - 3, 20, 6);
    } else {
      ctx.fillRect(st.x - 12, st.y - 4, 24, 8);
      ctx.fillRect(st.x - 4, st.y - 12, 8, 24);
    }

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'center';
    ctx.fillText(isArsenal ? 'ARSENAL [B]' : 'MED / AMMO [E]', st.x, st.y + 36);

    if (near && !isArsenal) {
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.fillStyle = '#6EE7B7';
      ctx.fillText(`Heal $${MED_COST} • Ammo $${AMMO_COST}`, st.x, st.y - 34);
    }
  }

  // 5. Breachable Barricade Gates (Tiers 1..20 with escalating energy colors!)
  for (let i = 0; i < layout.gates.length; i++) {
    const def = layout.gates[i];
    const g = snap.gates[i];
    if (!g) continue;
    const ratio = g.maxHp > 0 ? g.hp / g.maxHp : 0;

    if (g.hp > 0) {
      const fillCol =
        g.tier >= 13
          ? ratio > 0.3
            ? 'rgba(250, 204, 21, 0.58)'
            : 'rgba(239, 68, 68, 0.65)'
          : g.tier >= 8
            ? ratio > 0.3
              ? 'rgba(192, 132, 252, 0.55)'
              : 'rgba(239, 68, 68, 0.62)'
            : g.tier >= 4
              ? ratio > 0.35
                ? 'rgba(56, 189, 248, 0.52)'
                : 'rgba(239, 68, 68, 0.6)'
              : g.tier === 3
                ? ratio > 0.35
                  ? 'rgba(56, 189, 248, 0.48)'
                  : 'rgba(239, 68, 68, 0.6)'
                : g.tier === 2
                  ? ratio > 0.4
                    ? '#475569'
                    : '#991B1B'
                  : ratio > 0.5
                    ? '#B45309'
                    : ratio > 0.2
                      ? '#DC2626'
                      : '#991B1B';
      const strokeCol = g.repairing
        ? '#34D399'
        : g.tier >= 3
          ? getTierBadgeColor(g.tier)
          : g.tier === 2
            ? '#CBD5E1'
            : '#F59E0B';

      ctx.fillStyle = fillCol;
      ctx.fillRect(def.x, def.y, def.w, def.h);
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = g.repairing ? 3 : 2;
      ctx.strokeRect(def.x + 1, def.y + 1, def.w - 2, def.h - 2);

      // Crossbeam / energy pulse line
      ctx.strokeStyle = g.tier >= 3 ? `rgba(255,255,255,${0.32 + Math.sin(nowSec * 8) * 0.18})` : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = g.tier >= 7 ? 2.5 : 1.5;
      ctx.beginPath();
      if (def.horizontal) {
        ctx.moveTo(def.x + 8, def.y + def.h * 0.5);
        ctx.lineTo(def.x + def.w - 8, def.y + def.h * 0.5);
      } else {
        ctx.moveTo(def.x + def.w * 0.5, def.y + 8);
        ctx.lineTo(def.x + def.w * 0.5, def.y + def.h - 8);
      }
      ctx.stroke();

      // Barricade HP bar
      const cx = def.x + def.w * 0.5;
      const cy = def.y + def.h * 0.5;
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      ctx.fillRect(cx - 32, cy - 4, 64, 8);
      ctx.fillStyle = ratio > 0.5 ? '#34D399' : ratio > 0.25 ? '#F59E0B' : '#EF4444';
      ctx.fillRect(cx - 31, cy - 3, 62 * ratio, 6);
    } else {
      const pulse = 0.4 + Math.sin(nowSec * 6) * 0.25;
      ctx.strokeStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.setLineDash([9, 6]);
      ctx.lineWidth = 2.5;
      ctx.strokeRect(def.x + 2, def.y + 2, def.w - 4, def.h - 4);
      ctx.setLineDash([]);
    }

    if (
      selfP &&
      !selfP.dead &&
      !selfP.downed &&
      g.hp < g.maxHp &&
      Math.hypot(selfP.x - def.repairX, selfP.y - def.repairY) <= 92
    ) {
      ctx.fillStyle = '#FDE68A';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(g.repairing ? 'REPAIRING (+$)...' : 'HOLD [E] REPAIR GATE', def.repairX, def.repairY);
    }
  }

  // 6. Placed Proximity Shock Mines
  for (let i = 0; i < snap.mines.length; i++) {
    const m = snap.mines[i];
    const pulse = m.armed ? 0.35 + Math.sin(nowSec * 9 + m.id) * 0.3 : 0.15;
    ctx.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = m.armed ? '#38BDF8' : '#64748B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = m.armed ? '#FF455E' : '#F59E0B';
    ctx.beginPath();
    ctx.arc(m.x, m.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6b. Battlefield Supply Pickups
  for (let i = 0; i < snap.pickups.length; i++) {
    drawPickup(ctx, snap.pickups[i], nowSec);
  }

  // 7. Zombies
  for (let i = 0; i < snap.zombies.length; i++) {
    drawZombie(ctx, snap.zombies[i], nowSec);
  }

  // 8. Players (with full custom Skins, Hats, Weapon Finishes & Movement Auras!)
  for (let i = 0; i < snap.players.length; i++) {
    drawPlayer(ctx, snap.players[i], snap.players[i].id === selfPlayerId, nowSec);
  }

  // 9. Elevated Watchtower Turrets (up to 8 pads, Mk 1..20, shoot OVER walls!)
  if (snap.turretsEnabled) {
    for (const t of snap.turrets) {
      const near = selfP && !selfP.dead && Math.hypot(selfP.x - t.x, selfP.y - t.y) <= 74;
      const range = Math.round(470 * Math.max(1, layout.scale * 0.92) + Math.max(0, t.level - 1) * 32);
      const tierCol = t.level > 0 ? getTierBadgeColor(t.level) : 'rgba(148, 163, 184, 0.35)';

      if (near) {
        ctx.strokeStyle = t.level > 0 ? `${tierCol}44` : 'rgba(245, 158, 11, 0.22)';
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(t.x, t.y, range, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (t.level > 0 && t.ammo > 0 && typeof t.tx === 'number' && typeof t.ty === 'number') {
        ctx.strokeStyle = `${tierCol}38`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.tx, t.ty);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.arc(t.x + 5, t.y + 6, 27, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = t.level > 0 ? '#1E293B' : 'rgba(15, 23, 42, 0.84)';
      ctx.strokeStyle = near ? '#38BDF8' : tierCol;
      ctx.lineWidth = near ? 3 : 2.5;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(t.x - 18, t.y - 18);
      ctx.lineTo(t.x + 18, t.y + 18);
      ctx.moveTo(t.x + 18, t.y - 18);
      ctx.lineTo(t.x - 18, t.y + 18);
      ctx.stroke();

      if (t.level === 0) {
        ctx.fillStyle = 'rgba(203, 213, 225, 0.82)';
        ctx.font = '800 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TOWER', t.x, t.y - 3);
        ctx.fillStyle = '#F59E0B';
        ctx.fillText(formatCash(getTurretUpgradeCost(0)), t.x, t.y + 10);
      } else {
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.aim);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-12, -12, 24, 24);
        ctx.strokeStyle = tierCol;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-12, -12, 24, 24);

        ctx.fillStyle = tierCol;
        if (t.level >= 10) {
          // Quad Omega Siege Pod
          ctx.fillRect(6, -11, 22, 4);
          ctx.fillRect(6, -5, 24, 4);
          ctx.fillRect(6, 1, 24, 4);
          ctx.fillRect(6, 7, 22, 4);
        } else if (t.level >= 3) {
          ctx.fillRect(6, -9, 20, 6);
          ctx.fillRect(6, 3, 20, 6);
          ctx.fillStyle = '#FEF08A';
          ctx.fillRect(22, -8, 4, 4);
          ctx.fillRect(22, 4, 4, 4);
        } else {
          ctx.fillRect(6, -6, 20, 4);
          ctx.fillRect(6, 2, 20, 4);
        }
        ctx.restore();

        const ammoRatio = t.maxAmmo > 0 ? t.ammo / t.maxAmmo : 0;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(t.x - 20, t.y + 29, 40, 5);
        ctx.fillStyle = ammoRatio > 0.25 ? '#38BDF8' : '#F87171';
        ctx.fillRect(t.x - 20, t.y + 29, 40 * ammoRatio, 5);

        ctx.fillStyle = tierCol;
        ctx.font = '800 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`MK ${t.level}`, t.x, t.y - 32);
      }

      if (near) {
        ctx.fillStyle = '#BAE6FD';
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        const upgCost = getTurretUpgradeCost(t.level);
        const prompt =
          t.level === 0
            ? `[E] Build Tower (${formatCash(upgCost)})`
            : t.level < MAX_UPGRADE_TIER
              ? `[E] Upgrade Mk ${t.level + 1} (${formatCash(upgCost)}) • Refill $${AMMO_COST}`
              : `[E] MAX MK 20 • Refill ($${AMMO_COST})`;
        ctx.fillText(prompt, t.x, t.y + 46);
      }
    }
  }

  // 10. Projectiles
  for (let i = 0; i < snap.projs.length; i++) {
    const pr = snap.projs[i];
    if (pr.kind === 'plasma' || pr.kind === 'turret_rocket') {
      ctx.fillStyle = pr.c;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.kind === 'turret_rocket' ? 7 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(254, 240, 138, 0.9)';
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (pr.kind === 'acid') {
      ctx.fillStyle = pr.c;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const ang = Math.atan2(pr.vy, pr.vx);
      const len = pr.kind === 'pellet' ? 9 : pr.elev ? 18 : 14;
      ctx.strokeStyle = pr.c;
      ctx.lineWidth = pr.elev ? 3.2 : 2.8;
      ctx.beginPath();
      ctx.moveTo(pr.x, pr.y);
      ctx.lineTo(pr.x - Math.cos(ang) * len, pr.y - Math.sin(ang) * len);
      ctx.stroke();
    }
  }

  // 11. Lobbed Frag Grenades
  for (let i = 0; i < snap.grenades.length; i++) {
    const g = snap.grenades[i];
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(g.x, g.y + 4, 6 + (1 - g.z) * 3, 0, Math.PI * 2);
    ctx.fill();

    if (g.fuse > 0.35) {
      const alpha = 0.25 + g.fuse * 0.55;
      ctx.strokeStyle = `rgba(255, 107, 43, ${alpha})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(g.x, g.y, 18 + g.fuse * 44, 0, Math.PI * 2);
      ctx.stroke();
    }

    const liftY = g.z * 38;
    ctx.fillStyle = '#FB923C';
    ctx.beginPath();
    ctx.arc(g.x, g.y - liftY, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(g.x, g.y - liftY, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // 12. Railgun Beams (colored by operator tracer skin!)
  for (let i = 0; i < vfx.beams.length; i++) {
    const b = vfx.beams[i];
    const alpha = Math.max(0, b.life / b.maxLife);
    ctx.strokeStyle = b.c;
    ctx.globalAlpha = alpha * 0.48;
    ctx.lineWidth = 12 * alpha;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();

    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 3.5 * alpha;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 13. Shockwave Rings
  for (let i = 0; i < vfx.rings.length; i++) {
    const r = vfx.rings[i];
    const prog = 1 - r.life / r.maxLife;
    const alpha = Math.max(0, 1 - prog);
    ctx.strokeStyle = r.c;
    ctx.globalAlpha = alpha * 0.85;
    ctx.lineWidth = 4 * (1 - prog * 0.5);
    ctx.beginPath();
    ctx.arc(r.x, r.y, Math.max(6, r.r * (0.25 + prog * 0.75)), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 14. Particles
  for (let i = 0; i < vfx.particles.length; i++) {
    const p = vfx.particles[i];
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.c;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Gentle nuke flash (no shake)
  if (vfx.nukeFlash > 0) {
    ctx.fillStyle = `rgba(254, 240, 138, ${vfx.nukeFlash * 0.42})`;
    ctx.fillRect(0, 0, layout.arenaW, layout.arenaH);
  }

  // 15. Hardcore Night Dynamic Flashlight Cone Lighting
  if (snap.mode === 'Hardcore Night') {
    renderHardcoreNightMask(ctx, snap, vfx, layout);
  }

  // 16. Floating Texts
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i < vfx.texts.length; i++) {
    const t = vfx.texts[i];
    ctx.globalAlpha = Math.min(1, (t.life / t.maxLife) * 1.4);
    ctx.fillStyle = '#020617';
    ctx.fillText(t.txt, t.x + 1, t.y + 1);
    ctx.fillStyle = t.c;
    ctx.fillText(t.txt, t.x, t.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // 17. Lightweight Tactical Minimap Radar (screen-space, bottom-left above weapon bar)
  if (showMinimap) {
    drawTacticalMinimap(ctx, width, height, snap, layout, selfPlayerId, offsetX, offsetY, scale);
  }

  return { scale, offsetX, offsetY };
}

function drawTacticalMinimap(
  ctx: CanvasRenderingContext2D,
  screenW: number,
  screenH: number,
  snap: HostSnapshotPacket,
  layout: ArenaLayout,
  selfPlayerId: string,
  offsetX: number,
  offsetY: number,
  scale: number
): void {
  const mapW = 166;
  const mapH = Math.round(mapW * (layout.arenaH / layout.arenaW));
  const mx = 14;
  const my = Math.max(80, screenH - mapH - 96);
  const sx = mapW / layout.arenaW;
  const sy = mapH / layout.arenaH;

  ctx.save();
  ctx.fillStyle = 'rgba(8, 11, 17, 0.86)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(mx, my, mapW, mapH, 8);
  ctx.fill();
  ctx.stroke();

  // Compound box
  ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
  ctx.fillRect(
    mx + layout.compoundLeft * sx,
    my + layout.compoundTop * sy,
    (layout.compoundRight - layout.compoundLeft) * sx,
    (layout.compoundBottom - layout.compoundTop) * sy
  );

  // Walls
  ctx.fillStyle = '#64748B';
  for (const w of layout.walls) {
    ctx.fillRect(mx + w.x * sx, my + w.y * sy, Math.max(2, w.w * sx), Math.max(2, w.h * sy));
  }

  // Gates
  for (let i = 0; i < layout.gates.length; i++) {
    const def = layout.gates[i];
    const g = snap.gates[i];
    ctx.fillStyle = !g || g.hp <= 0 ? '#EF4444' : '#34D399';
    ctx.fillRect(mx + def.x * sx, my + def.y * sy, Math.max(2, def.w * sx), Math.max(2, def.h * sy));
  }

  // Turrets
  for (const t of snap.turrets) {
    if (t.level <= 0) continue;
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(mx + t.x * sx - 2, my + t.y * sy - 2, 4, 4);
  }

  // Pickups
  ctx.fillStyle = '#FACC15';
  for (const pk of snap.pickups) {
    ctx.fillRect(mx + pk.x * sx - 1.5, my + pk.y * sy - 1.5, 3, 3);
  }

  // Zombies
  for (const z of snap.zombies) {
    ctx.fillStyle = z.k === 'juggernaut' ? '#F59E0B' : '#EF4444';
    const sz = z.k === 'juggernaut' ? 4 : 2;
    ctx.fillRect(mx + z.x * sx - sz * 0.5, my + z.y * sy - sz * 0.5, sz, sz);
  }

  // Players
  for (const p of snap.players) {
    if (p.dead) continue;
    ctx.fillStyle = p.id === selfPlayerId ? '#FFFFFF' : p.downed ? '#F87171' : '#34D399';
    ctx.beginPath();
    ctx.arc(mx + p.x * sx, my + p.y * sy, p.id === selfPlayerId ? 3.2 : 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Current viewport box when zoomed in
  const vx0 = Math.max(0, -offsetX / scale);
  const vy0 = Math.max(0, -offsetY / scale);
  const vw = Math.min(layout.arenaW - vx0, screenW / scale);
  const vh = Math.min(layout.arenaH - vy0, screenH / scale);
  if (vw < layout.arenaW * 0.98 || vh < layout.arenaH * 0.98) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mx + vx0 * sx, my + vy0 * sy, vw * sx, vh * sy);
  }

  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.font = '700 9px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`SECTOR ${layout.areaLevel} • ${layout.arenaW}×${layout.arenaH}`, mx + 6, my + 11);
  ctx.restore();
}

function drawPickup(ctx: CanvasRenderingContext2D, pk: PickupSnap, nowSec: number): void {
  const bob = Math.sin(nowSec * 5 + pk.id) * 3.5;
  const col =
    pk.k === 'max_ammo'
      ? '#38BDF8'
      : pk.k === 'double_cash'
        ? '#FACC15'
        : pk.k === 'insta_kill'
          ? '#FB7185'
          : pk.k === 'nuke'
            ? '#FF6B2B'
            : '#34D399';
  const label =
    pk.k === 'max_ammo'
      ? 'AMMO'
      : pk.k === 'double_cash'
        ? '2X $'
        : pk.k === 'insta_kill'
          ? 'INSTA'
          : pk.k === 'nuke'
            ? 'NUKE'
            : '+HP';

  if (pk.t < 3.5 && Math.floor(nowSec * 10) % 2 === 0) return;

  ctx.fillStyle = `${col}26`;
  ctx.beginPath();
  ctx.arc(pk.x, pk.y + bob, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(pk.x, pk.y + bob, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = col;
  ctx.font = '900 9px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, pk.x, pk.y + bob + 0.5);
}

function drawZombie(ctx: CanvasRenderingContext2D, z: ZombieSnap, nowSec: number): void {
  const isBoss = z.k === 'juggernaut';
  const isCharger = z.k === 'charger';
  const r = isBoss ? 31 : isCharger ? 21 : z.k === 'exploder' ? 18 : z.k === 'runner' ? 14 : 16;

  if (isBoss && z.tele > 0) {
    ctx.fillStyle = `rgba(245, 158, 11, ${0.12 + z.tele * 0.22})`;
    ctx.beginPath();
    ctx.arc(z.x, z.y, 152 * z.tele, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(z.x, z.y, 152, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(z.x, z.y);
  ctx.rotate(z.a);

  const bodyCol = z.fl
    ? '#F8FAFC'
    : z.k === 'runner'
      ? '#DC2626'
      : z.k === 'spitter'
        ? '#65A30D'
        : z.k === 'exploder'
          ? '#EA580C'
          : isCharger
            ? '#991B1B'
            : isBoss
              ? '#475569'
              : '#4D7C0F';

  const sway = Math.sin(nowSec * (z.k === 'runner' || isCharger ? 15 : 8) + z.id) * 3;
  ctx.strokeStyle = bodyCol;
  ctx.lineWidth = isBoss ? 9 : isCharger ? 6.5 : 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(2, -r * 0.65);
  ctx.lineTo(r + 6, -r * 0.45 + sway);
  ctx.moveTo(2, r * 0.65);
  ctx.lineTo(r + 6, r * 0.45 - sway);
  ctx.stroke();

  ctx.fillStyle = bodyCol;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  if (z.k === 'exploder' && !z.fl) {
    const pulse = 0.55 + Math.sin(nowSec * 12 + z.id) * 0.35;
    ctx.fillStyle = `rgba(253, 224, 71, ${pulse})`;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  } else if (isCharger && !z.fl) {
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r - 1, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();
  } else if (isBoss && !z.fl) {
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r - 2, -Math.PI * 0.75, Math.PI * 0.75);
    ctx.stroke();
  }

  ctx.fillStyle = z.k === 'spitter' ? '#D9F99D' : '#FEF08A';
  ctx.fillRect(r * 0.35, -5, 4, 3);
  ctx.fillRect(r * 0.35, 2, 4, 3);

  ctx.restore();

  if (z.burn > 0) {
    ctx.fillStyle = 'rgba(251, 146, 60, 0.8)';
    ctx.beginPath();
    ctx.arc(z.x, z.y - r * 0.5, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (z.hp < z.mhp) {
    const bw = isBoss ? 68 : isCharger ? 36 : 26;
    const bh = isBoss ? 6 : 3.5;
    const ratio = Math.max(0.02, z.hp / z.mhp);
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(z.x - bw * 0.5, z.y - r - 10, bw, bh);
    ctx.fillStyle = isBoss ? '#F59E0B' : '#EF4444';
    ctx.fillRect(z.x - bw * 0.5, z.y - r - 10, bw * ratio, bh);
  }
}

function drawPlayerAura(ctx: CanvasRenderingContext2D, aura: PlayerSnap['cos']['aura'], nowSec: number): void {
  if (aura === 'none') return;
  if (aura === 'embers') {
    const pulse = 0.28 + Math.sin(nowSec * 7) * 0.14;
    ctx.strokeStyle = `rgba(255, 107, 43, ${pulse})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const a = nowSec * 2.6 + (k * Math.PI * 2) / 3;
      ctx.fillStyle = k === 0 ? '#FDE047' : '#FF6B2B';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 23, Math.sin(a) * 23, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (aura === 'frost') {
    ctx.save();
    ctx.rotate(nowSec * 0.9);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const x = Math.cos(a) * 23;
      const y = Math.sin(a) * 23;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  } else if (aura === 'cyber') {
    ctx.save();
    ctx.rotate(nowSec * 2.1);
    ctx.strokeStyle = 'rgba(46, 230, 166, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 0.65);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
    ctx.beginPath();
    ctx.arc(0, 0, 22, Math.PI, Math.PI * 1.65);
    ctx.stroke();
    ctx.restore();
  } else if (aura === 'void') {
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 2; k++) {
      const a = nowSec * 3.4 + k * Math.PI;
      ctx.fillStyle = k === 0 ? '#E879F9' : '#A855F7';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 23, Math.sin(a) * 23, 3.3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (aura === 'royal') {
    ctx.save();
    ctx.rotate(-nowSec * 1.3);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 23, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}

function drawPlayer(ctx: CanvasRenderingContext2D, p: PlayerSnap, isSelf: boolean, nowSec: number): void {
  if (p.dead) return;
  const cos = p.cos ?? { skin: 'default', hat: 'visor', tracer: 'standard', aura: 'none' };

  ctx.save();
  ctx.translate(p.x, p.y);

  // Movement Aura underneath operator
  if (!p.downed) {
    drawPlayerAura(ctx, cos.aura, nowSec);
  }

  if (p.downed) {
    const pulse = 0.4 + Math.sin(nowSec * 9) * 0.35;
    ctx.strokeStyle = `rgba(239, 68, 68, ${pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.stroke();

    if (p.revProg > 0) {
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, 28, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * p.revProg);
      ctx.stroke();
    }
  }

  if (p.off) {
    ctx.globalAlpha = 0.38;
  } else if (p.invuln > 0 && Math.floor(nowSec * 16) % 2 === 0) {
    ctx.globalAlpha = 0.55;
  }

  ctx.rotate(p.aim);

  // Weapon with cosmetic finish
  const baseWeapCol = WEAPON_DEFS[p.weap]?.color ?? '#E2E8F0';
  const weapCol = getTracerColor(cos.tracer, baseWeapCol);
  const gunLen = p.weap === 'railgun' ? 25 : p.weap === 'minigun' ? 24 : p.weap === 'rifle' ? 21 : 17;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(6, p.weap === 'minigun' ? -6 : -4, gunLen, p.weap === 'minigun' ? 12 : 8);
  ctx.fillStyle = weapCol;
  ctx.fillRect(10, -2, gunLen - 5, 4);

  // Operator Body Skin
  let fillBody = p.color;
  let trimCol = isSelf ? '#FFFFFF' : '#0F172A';
  let stripeCol = '';

  if (p.downed) {
    fillBody = '#7F1D1D';
  } else if (cos.skin === 'specops') {
    fillBody = '#1E293B';
    trimCol = '#FF6B2B';
    stripeCol = '#334155';
  } else if (cos.skin === 'ronin') {
    fillBody = '#B91C1C';
    trimCol = '#22D3EE';
    stripeCol = '#0F172A';
  } else if (cos.skin === 'hazmat') {
    fillBody = '#EAB308';
    trimCol = '#1F2937';
    stripeCol = '#111827';
  } else if (cos.skin === 'cryo') {
    fillBody = '#BAE6FD';
    trimCol = '#0284C7';
    stripeCol = '#38BDF8';
  } else if (cos.skin === 'molten') {
    fillBody = '#292524';
    trimCol = '#F97316';
    stripeCol = '#EA580C';
  } else if (cos.skin === 'phantom') {
    fillBody = '#4C1D95';
    trimCol = '#E879F9';
    stripeCol = '#7E22CE';
  } else if (cos.skin === 'prestige') {
    fillBody = '#F59E0B';
    trimCol = '#FEF08A';
    stripeCol = '#34D399';
  }

  ctx.fillStyle = fillBody;
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();

  // Skin shoulder/core accent
  if (stripeCol && !p.downed) {
    ctx.fillStyle = stripeCol;
    ctx.fillRect(-10, -13, 8, 5);
    ctx.fillRect(-10, 8, 8, 5);
  }

  ctx.strokeStyle = p.perkJugg > 0 && cos.skin === 'default' ? '#FB7185' : trimCol;
  ctx.lineWidth = isSelf ? 3 : 2.2;
  ctx.stroke();

  // Headgear / Visor Accessory
  if (cos.hat === 'nvg') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(5, -8, 6, 16);
    ctx.fillStyle = '#4ADE80';
    ctx.fillRect(9, -7, 4, 3.5);
    ctx.fillRect(9, -1.7, 4, 3.5);
    ctx.fillRect(9, 3.5, 4, 3.5);
  } else if (cos.hat === 'crown') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(6, -5, 5, 10);
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.moveTo(-6, -8);
    ctx.lineTo(2, -10);
    ctx.lineTo(0, -4);
    ctx.lineTo(5, 0);
    ctx.lineTo(0, 4);
    ctx.lineTo(2, 10);
    ctx.lineTo(-6, 8);
    ctx.closePath();
    ctx.fill();
  } else if (cos.hat === 'horns') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(6, -6, 5, 12);
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.quadraticCurveTo(9, -16, 14, -10);
    ctx.moveTo(0, 11);
    ctx.quadraticCurveTo(9, 16, 14, 10);
    ctx.stroke();
  } else if (cos.hat === 'halo') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(6, -6, 5, 12);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(-4, 0, 11, 0, Math.PI * 2);
    ctx.stroke();
  } else if (cos.hat === 'beret') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(6, -5, 5, 10);
    ctx.fillStyle = '#991B1B';
    ctx.beginPath();
    ctx.ellipse(-2, -3, 12, 9, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(3, -5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (cos.hat === 'skull') {
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(4, 0, 8.5, -Math.PI * 0.55, Math.PI * 0.55);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(6, -5, 3.5, 3);
    ctx.fillRect(6, 2, 3.5, 3);
  } else if (cos.hat === 'mohawk') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(6, -6, 5, 12);
    ctx.fillStyle = '#EC4899';
    ctx.fillRect(-13, -3, 21, 6);
    ctx.fillStyle = '#22D3EE';
    ctx.fillRect(-10, -1.5, 15, 3);
  } else {
    // Classic tactical visor
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(6, -6, 6, 12);
  }

  ctx.restore();
  ctx.globalAlpha = 1;

  // Name & HP bar
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = p.off ? '#94A3B8' : p.downed ? '#FCA5A5' : isSelf ? '#FFFFFF' : '#CBD5E1';
  ctx.fillText(
    p.off ? `${p.name} (SAVED)` : p.downed ? `DOWN (${Math.ceil(p.bleed)}s) [E]` : p.name,
    p.x,
    p.y - 26
  );

  if (!p.downed) {
    const ratio = Math.max(0, p.hp / p.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(p.x - 18, p.y + 21, 36, 4.5);
    ctx.fillStyle = ratio > 0.5 ? '#34D399' : ratio > 0.25 ? '#F59E0B' : '#EF4444';
    ctx.fillRect(p.x - 18, p.y + 21, 36 * ratio, 4.5);

    if (p.reload > 0) {
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(p.x - 18, p.y + 27, 36 * p.reload, 3);
    }
  }
}

function renderHardcoreNightMask(
  ctx: CanvasRenderingContext2D,
  snap: HostSnapshotPacket,
  vfx: VfxState,
  layout: ArenaLayout
): void {
  // Cap offscreen mask dimensions so massive expanded arenas stay locked 60 FPS!
  const nw = Math.min(960, Math.round(layout.arenaW * 0.5));
  const nh = Math.min(600, Math.round(layout.arenaH * 0.5));
  if (!vfx.nightCanvas || vfx.nightCanvas.width !== nw || vfx.nightCanvas.height !== nh) {
    vfx.nightCanvas = document.createElement('canvas');
    vfx.nightCanvas.width = nw;
    vfx.nightCanvas.height = nh;
    vfx.nightCtx = vfx.nightCanvas.getContext('2d');
  }
  const nctx = vfx.nightCtx;
  if (!nctx || !vfx.nightCanvas) return;

  const sx = nw / layout.arenaW;
  const sy = nh / layout.arenaH;

  nctx.globalCompositeOperation = 'source-over';
  nctx.fillStyle = 'rgba(2, 6, 14, 0.92)';
  nctx.fillRect(0, 0, nw, nh);

  nctx.globalCompositeOperation = 'destination-out';

  for (const p of snap.players) {
    if (p.dead) continue;
    const px = p.x * sx;
    const py = p.y * sy;

    const haloR = 156 * sx;
    const halo = nctx.createRadialGradient(px, py, 10 * sx, px, py, haloR);
    halo.addColorStop(0, 'rgba(0,0,0,0.95)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = halo;
    nctx.beginPath();
    nctx.arc(px, py, haloR, 0, Math.PI * 2);
    nctx.fill();

    const coneLen = (p.downed ? 250 : 540) * sx;
    const grad = nctx.createRadialGradient(px, py, 8 * sx, px, py, coneLen);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0.85)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = grad;
    nctx.beginPath();
    nctx.moveTo(px, py);
    nctx.arc(px, py, coneLen, p.aim - 0.42, p.aim + 0.42);
    nctx.closePath();
    nctx.fill();
  }

  for (const t of snap.turrets) {
    if (t.level <= 0) continue;
    const tx = t.x * sx;
    const ty = t.y * sy;
    const rad = 230 * sx;
    const g = nctx.createRadialGradient(tx, ty, 8 * sx, tx, ty, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.9)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(tx, ty, rad, 0, Math.PI * 2);
    nctx.fill();
  }

  for (const st of layout.stations) {
    const px = st.x * sx;
    const py = st.y * sy;
    const rad = 104 * sx;
    const g = nctx.createRadialGradient(px, py, 4 * sx, px, py, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.65)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(px, py, rad, 0, Math.PI * 2);
    nctx.fill();
  }

  for (const r of vfx.rings) {
    const rx = r.x * sx;
    const ry = r.y * sy;
    const rad = Math.max(40, r.r * 1.8) * sx;
    const g = nctx.createRadialGradient(rx, ry, 5 * sx, rx, ry, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.95)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(rx, ry, rad, 0, Math.PI * 2);
    nctx.fill();
  }

  ctx.drawImage(vfx.nightCanvas, 0, 0, layout.arenaW, layout.arenaH);
}
