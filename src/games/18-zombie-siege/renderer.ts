import {
  AMMO_COST,
  ARENA_H,
  ARENA_W,
  COMPOUND_BOTTOM,
  COMPOUND_LEFT,
  COMPOUND_RIGHT,
  COMPOUND_TOP,
  GATE_DEFS,
  MED_COST,
  STATIONS,
  TURRET_COSTS,
  WALL_RECTS,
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
const MAX_TEXTS = 40;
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
  shake: number;
  nukeFlash: number;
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
    shake: 0,
    nukeFlash: 0,
    staticCanvas: null,
    nightCanvas: null,
    nightCtx: null
  };
}

function buildStaticArenaCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = ARENA_W;
  c.height = ARENA_H;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  // 1. Outer darkened asphalt wasteland
  ctx.fillStyle = '#0F141B';
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);

  // Subtle asphalt approach roads leading cleanly to all 4 gates
  ctx.fillStyle = '#141B24';
  ctx.fillRect(ARENA_W * 0.5 - 108, 0, 216, ARENA_H);
  ctx.fillRect(0, ARENA_H * 0.5 - 108, ARENA_W, 216);

  // Road dashed lane centerlines outside compound
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 16]);
  ctx.beginPath();
  ctx.moveTo(ARENA_W * 0.5, 0);
  ctx.lineTo(ARENA_W * 0.5, COMPOUND_TOP - 22);
  ctx.moveTo(ARENA_W * 0.5, COMPOUND_BOTTOM + 22);
  ctx.lineTo(ARENA_W * 0.5, ARENA_H);
  ctx.moveTo(0, ARENA_H * 0.5);
  ctx.lineTo(COMPOUND_LEFT - 22, ARENA_H * 0.5);
  ctx.moveTo(COMPOUND_RIGHT + 22, ARENA_H * 0.5);
  ctx.lineTo(ARENA_W, ARENA_H * 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // Outer perimeter tactical grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= ARENA_W; x += 80) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, ARENA_H);
  }
  for (let y = 0; y <= ARENA_H; y += 80) {
    ctx.moveTo(0, y);
    ctx.lineTo(ARENA_W, y);
  }
  ctx.stroke();

  // 2. Central Fortified Compound Courtyard (reinforced concrete slab)
  ctx.fillStyle = '#1A222E';
  ctx.fillRect(
    COMPOUND_LEFT,
    COMPOUND_TOP,
    COMPOUND_RIGHT - COMPOUND_LEFT,
    COMPOUND_BOTTOM - COMPOUND_TOP
  );

  // Subtle inner apron border
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(
    COMPOUND_LEFT + 18,
    COMPOUND_TOP + 18,
    COMPOUND_RIGHT - COMPOUND_LEFT - 36,
    COMPOUND_BOTTOM - COMPOUND_TOP - 36
  );

  // Concrete expansion seams
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = COMPOUND_LEFT; x <= COMPOUND_RIGHT; x += 80) {
    ctx.moveTo(x, COMPOUND_TOP);
    ctx.lineTo(x, COMPOUND_BOTTOM);
  }
  for (let y = COMPOUND_TOP; y <= COMPOUND_BOTTOM; y += 80) {
    ctx.moveTo(COMPOUND_LEFT, y);
    ctx.lineTo(COMPOUND_RIGHT, y);
  }
  ctx.stroke();

  // Warning hazard apron stripes inside each gate doorway
  for (const g of GATE_DEFS) {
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

  // 3. Solid Compound Concrete Walls (machined 3D bevel look — cached once!)
  for (const w of WALL_RECTS) {
    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillRect(w.x + 4, w.y + 5, w.w, w.h);

    // Base concrete
    ctx.fillStyle = '#334155';
    ctx.fillRect(w.x, w.y, w.w, w.h);

    // Top steel cap highlight
    ctx.fillStyle = '#475569';
    ctx.fillRect(w.x + 3, w.y + 3, w.w - 6, w.h - 6);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
  }

  // Corner steel buttress caps on the 4 compound corners
  const corners = [
    [COMPOUND_LEFT, COMPOUND_TOP],
    [COMPOUND_RIGHT, COMPOUND_TOP],
    [COMPOUND_LEFT, COMPOUND_BOTTOM],
    [COMPOUND_RIGHT, COMPOUND_BOTTOM]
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
      vfx.nukeFlash = 0.65;
      vfx.shake = 16;
      if (vfx.rings.length >= MAX_RINGS) vfx.rings.shift();
      vfx.rings.push({ x, y, r: 620, c: '#F59E0B', life: 0.6, maxLife: 0.6 });
    } else if (ev.t === 'explode' || ev.t === 'slam') {
      const rad = ev.r ?? 60;
      if (vfx.rings.length >= MAX_RINGS) vfx.rings.shift();
      vfx.rings.push({ x, y, r: rad, c, life: 0.36, maxLife: 0.36 });
      vfx.shake = Math.min(14, vfx.shake + (ev.t === 'slam' ? 11 : rad > 60 ? 10 : 3));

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
      vfx.shake = Math.min(10, vfx.shake + 4);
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
  if (vfx.shake > 0) vfx.shake = Math.max(0, vfx.shake - dt * 28);
  if (vfx.nukeFlash > 0) vfx.nukeFlash = Math.max(0, vfx.nukeFlash - dt * 1.4);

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
  nowSec: number
): { scale: number; offsetX: number; offsetY: number } {
  if (!vfx.staticCanvas) {
    vfx.staticCanvas = buildStaticArenaCanvas();
  }

  const scale = Math.min(width / ARENA_W, height / ARENA_H);
  const offsetX = (width - ARENA_W * scale) * 0.5;
  const offsetY = (height - ARENA_H * scale) * 0.5;

  ctx.fillStyle = '#07090D';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  const shakeX = vfx.shake > 0.2 ? (Math.random() - 0.5) * vfx.shake : 0;
  const shakeY = vfx.shake > 0.2 ? (Math.random() - 0.5) * vfx.shake : 0;
  ctx.translate(offsetX + shakeX * scale, offsetY + shakeY * scale);
  ctx.scale(scale, scale);

  // 1. Blit pre-rendered static compound + roads + walls (ultra fast!)
  ctx.drawImage(vfx.staticCanvas, 0, 0);

  // Helipad / extraction circle in center
  ctx.strokeStyle = snap.phase === 'extraction' ? 'rgba(52, 211, 153, 0.85)' : 'rgba(245, 158, 11, 0.22)';
  ctx.lineWidth = snap.phase === 'extraction' ? 4 : 2;
  ctx.beginPath();
  ctx.arc(ARENA_W * 0.5, ARENA_H * 0.5, 68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = snap.phase === 'extraction' ? 'rgba(52, 211, 153, 0.32)' : 'rgba(148, 163, 184, 0.14)';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', ARENA_W * 0.5, ARENA_H * 0.5 + 2);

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

  const selfP = snap.players.find((p) => p.id === selfPlayerId);

  // 4. Interactable Stations (Arsenal Crate & Med/Ammo)
  for (const st of STATIONS) {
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

  // 5. Breachable Barricade Gates (Wood Tier 1 / Steel Tier 2 / Plasma Laser Tier 3)
  for (let i = 0; i < GATE_DEFS.length; i++) {
    const def = GATE_DEFS[i];
    const g = snap.gates[i];
    if (!g) continue;
    const ratio = g.maxHp > 0 ? g.hp / g.maxHp : 0;

    if (g.hp > 0) {
      const fillCol =
        g.tier === 3
          ? ratio > 0.35
            ? 'rgba(56, 189, 248, 0.55)'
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
        : g.tier === 3
          ? '#38BDF8'
          : g.tier === 2
            ? '#CBD5E1'
            : '#F59E0B';

      ctx.fillStyle = fillCol;
      ctx.fillRect(def.x, def.y, def.w, def.h);
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = g.repairing ? 3 : 2;
      ctx.strokeRect(def.x + 1, def.y + 1, def.w - 2, def.h - 2);

      // Crossbeam detail
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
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
      ctx.fillRect(cx - 30, cy - 4, 60, 8);
      ctx.fillStyle = ratio > 0.5 ? '#34D399' : ratio > 0.25 ? '#F59E0B' : '#EF4444';
      ctx.fillRect(cx - 29, cy - 3, 58 * ratio, 6);
    } else {
      // Open breached threshold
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
      ctx.fillText(g.repairing ? 'REPAIRING (+$12)...' : 'HOLD [E] REPAIR GATE', def.repairX, def.repairY);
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

  // 8. Players
  for (let i = 0; i < snap.players.length; i++) {
    drawPlayer(ctx, snap.players[i], snap.players[i].id === selfPlayerId, nowSec);
  }

  // 9. Elevated Corner Watchtower Turrets (drawn ABOVE walls/units to convey height!)
  if (snap.turretsEnabled) {
    for (const t of snap.turrets) {
      const near = selfP && !selfP.dead && Math.hypot(selfP.x - t.x, selfP.y - t.y) <= 74;
      const range = t.level === 3 ? 650 : t.level === 2 ? 550 : 460;

      // Subtle range preview ring when standing near tower pad
      if (near) {
        ctx.strokeStyle = t.level > 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(245, 158, 11, 0.2)';
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.level > 0 ? range : 460, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Faint lock-on laser sightline over walls when firing
      if (t.level > 0 && t.ammo > 0 && typeof t.tx === 'number' && typeof t.ty === 'number') {
        ctx.strokeStyle =
          t.level === 3
            ? 'rgba(245, 158, 11, 0.24)'
            : t.level === 2
              ? 'rgba(52, 211, 153, 0.22)'
              : 'rgba(56, 189, 248, 0.2)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.tx, t.ty);
        ctx.stroke();
      }

      // Steel watchtower scaffold shadow + octagonal elevated platform
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.arc(t.x + 5, t.y + 6, 27, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = t.level > 0 ? '#1E293B' : 'rgba(15, 23, 42, 0.84)';
      ctx.strokeStyle = near
        ? '#38BDF8'
        : t.level === 3
          ? '#F59E0B'
          : t.level === 2
            ? '#34D399'
            : t.level === 1
              ? '#38BDF8'
              : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = near ? 3 : 2.5;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Tower corner struts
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
        ctx.fillText(`$${TURRET_COSTS[0]}`, t.x, t.y + 10);
      } else {
        // Rotating elevated turret gun mount
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.aim);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-12, -12, 24, 24);
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-12, -12, 24, 24);

        const gunCol = t.level === 3 ? '#F59E0B' : t.level === 2 ? '#34D399' : '#38BDF8';
        ctx.fillStyle = gunCol;
        if (t.level === 3) {
          // Heavy mortar twin-pod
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

        // Ammo bar under tower
        const ammoRatio = t.maxAmmo > 0 ? t.ammo / t.maxAmmo : 0;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(t.x - 20, t.y + 29, 40, 5);
        ctx.fillStyle = ammoRatio > 0.25 ? '#38BDF8' : '#F87171';
        ctx.fillRect(t.x - 20, t.y + 29, 40 * ammoRatio, 5);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = '800 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`TOWER MK ${t.level}`, t.x, t.y - 32);
      }

      if (near) {
        ctx.fillStyle = '#BAE6FD';
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        const prompt =
          t.level < 3
            ? `[E] ${t.level === 0 ? 'Build Watchtower' : `Upgrade Mk ${t.level + 1}`} ($${TURRET_COSTS[t.level]})`
            : `[E] Refill Tower ($${AMMO_COST})`;
        ctx.fillText(prompt, t.x, t.y + 46);
      }
    }
  }

  // 10. Projectiles (Watchtower elevated rounds drawn bright over walls!)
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

  // 11. Lobbed Frag Grenades (parabolic height arc + pulsing blast warning ring!)
  for (let i = 0; i < snap.grenades.length; i++) {
    const g = snap.grenades[i];
    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(g.x, g.y + 4, 6 + (1 - g.z) * 3, 0, Math.PI * 2);
    ctx.fill();

    // Danger blast indicator ring as fuse nears detonation
    if (g.fuse > 0.35) {
      const alpha = 0.25 + g.fuse * 0.55;
      ctx.strokeStyle = `rgba(255, 107, 43, ${alpha})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(g.x, g.y, 18 + g.fuse * 44, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Elevated grenade body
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

  // 12. Railgun Beams
  for (let i = 0; i < vfx.beams.length; i++) {
    const b = vfx.beams[i];
    const alpha = Math.max(0, b.life / b.maxLife);
    ctx.strokeStyle = `rgba(56, 189, 248, ${alpha * 0.45})`;
    ctx.lineWidth = 12 * alpha;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(224, 242, 254, ${alpha})`;
    ctx.lineWidth = 3.5 * alpha;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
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

  // Nuke screen flash
  if (vfx.nukeFlash > 0) {
    ctx.fillStyle = `rgba(254, 240, 138, ${vfx.nukeFlash * 0.55})`;
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);
  }

  // 15. Hardcore Night Dynamic Flashlight Cone Lighting
  if (snap.mode === 'Hardcore Night') {
    renderHardcoreNightMask(ctx, snap, vfx);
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
  return { scale, offsetX, offsetY };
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

  // Blink when about to expire
  if (pk.t < 3.5 && Math.floor(nowSec * 10) % 2 === 0) return;

  // Outer halo ring (no shadowBlur!)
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

  // Outstretched arms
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

  // Body circle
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
    // Heavy front battering-ram plate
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

  // Eyes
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
    const ratio = Math.max(0, z.hp / z.mhp);
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(z.x - bw * 0.5, z.y - r - 10, bw, bh);
    ctx.fillStyle = isBoss ? '#F59E0B' : '#EF4444';
    ctx.fillRect(z.x - bw * 0.5, z.y - r - 10, bw * ratio, bh);
  }
}

function drawPlayer(ctx: CanvasRenderingContext2D, p: PlayerSnap, isSelf: boolean, nowSec: number): void {
  if (p.dead) return;

  ctx.save();
  ctx.translate(p.x, p.y);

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

  if (p.invuln > 0 && Math.floor(nowSec * 16) % 2 === 0) {
    ctx.globalAlpha = 0.55;
  }

  ctx.rotate(p.aim);

  const weapCol = WEAPON_DEFS[p.weap]?.color ?? '#E2E8F0';
  const gunLen = p.weap === 'railgun' ? 25 : p.weap === 'minigun' ? 24 : p.weap === 'rifle' ? 21 : 17;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(6, p.weap === 'minigun' ? -6 : -4, gunLen, p.weap === 'minigun' ? 12 : 8);
  ctx.fillStyle = weapCol;
  ctx.fillRect(10, -2, gunLen - 5, 4);

  // Body
  ctx.fillStyle = p.downed ? '#7F1D1D' : p.color;
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = p.perkJugg ? '#FB7185' : isSelf ? '#FFFFFF' : '#0F172A';
  ctx.lineWidth = isSelf ? 3 : 2;
  ctx.stroke();

  // Visor
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(6, -6, 6, 12);

  ctx.restore();
  ctx.globalAlpha = 1;

  // Name & HP bar
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = p.downed ? '#FCA5A5' : isSelf ? '#FFFFFF' : '#CBD5E1';
  ctx.fillText(p.downed ? `DOWN (${Math.ceil(p.bleed)}s) [E]` : p.name, p.x, p.y - 26);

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
  vfx: VfxState
): void {
  const nw = ARENA_W * 0.5;
  const nh = ARENA_H * 0.5;
  if (!vfx.nightCanvas) {
    vfx.nightCanvas = document.createElement('canvas');
    vfx.nightCanvas.width = nw;
    vfx.nightCanvas.height = nh;
    vfx.nightCtx = vfx.nightCanvas.getContext('2d');
  }
  const nctx = vfx.nightCtx;
  if (!nctx || !vfx.nightCanvas) return;

  nctx.globalCompositeOperation = 'source-over';
  nctx.fillStyle = 'rgba(2, 6, 14, 0.92)';
  nctx.fillRect(0, 0, nw, nh);

  nctx.globalCompositeOperation = 'destination-out';

  for (const p of snap.players) {
    if (p.dead) continue;
    const px = p.x * 0.5;
    const py = p.y * 0.5;

    const halo = nctx.createRadialGradient(px, py, 10, px, py, 78);
    halo.addColorStop(0, 'rgba(0,0,0,0.95)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = halo;
    nctx.beginPath();
    nctx.arc(px, py, 78, 0, Math.PI * 2);
    nctx.fill();

    const coneLen = p.downed ? 125 : 265;
    const grad = nctx.createRadialGradient(px, py, 8, px, py, coneLen);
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

  // Elevated Watchtowers illuminate their perimeter zone
  for (const t of snap.turrets) {
    if (t.level <= 0) continue;
    const tx = t.x * 0.5;
    const ty = t.y * 0.5;
    const g = nctx.createRadialGradient(tx, ty, 8, tx, ty, 115);
    g.addColorStop(0, 'rgba(0,0,0,0.9)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(tx, ty, 115, 0, Math.PI * 2);
    nctx.fill();
  }

  for (const st of STATIONS) {
    const sx = st.x * 0.5;
    const sy = st.y * 0.5;
    const g = nctx.createRadialGradient(sx, sy, 4, sx, sy, 52);
    g.addColorStop(0, 'rgba(0,0,0,0.65)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(sx, sy, 52, 0, Math.PI * 2);
    nctx.fill();
  }

  for (const r of vfx.rings) {
    const rx = r.x * 0.5;
    const ry = r.y * 0.5;
    const rad = Math.max(40, r.r * 0.9);
    const g = nctx.createRadialGradient(rx, ry, 5, rx, ry, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.95)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(rx, ry, rad, 0, Math.PI * 2);
    nctx.fill();
  }

  ctx.drawImage(vfx.nightCanvas, 0, 0, ARENA_W, ARENA_H);
}
