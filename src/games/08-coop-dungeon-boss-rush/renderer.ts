import { HERO_CLASSES } from './classes';
import {
  ARENA_H,
  ARENA_PAD,
  ARENA_W,
  type BossSnap,
  type HeroSnap,
  type HostSnapshotPacket,
  type ProjSnap,
  type TeleSnap,
  type VisualFxEvent,
  type ZoneSnap
} from './types';

export interface ActiveFloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  kind: string;
  life: number;
  maxLife: number;
}

export interface ActiveParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface ActiveSlash {
  x: number;
  y: number;
  r: number;
  a: number;
  arc: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface ActiveRing {
  x: number;
  y: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface ActiveLightning {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface EmberMote {
  x: number;
  y: number;
  vy: number;
  vx: number;
  r: number;
  alpha: number;
  phase: number;
}

export interface ClientVfxState {
  texts: ActiveFloatingText[];
  particles: ActiveParticle[];
  slashes: ActiveSlash[];
  rings: ActiveRing[];
  bolts: ActiveLightning[];
  embers: EmberMote[];
  shake: number;
  hitstop: number;
}

export function createVfxState(): ClientVfxState {
  const embers: EmberMote[] = [];
  for (let i = 0; i < 42; i++) {
    embers.push({
      x: Math.random() * ARENA_W,
      y: Math.random() * ARENA_H,
      vy: 14 + Math.random() * 26,
      vx: (Math.random() - 0.5) * 14,
      r: 1.2 + Math.random() * 2.2,
      alpha: 0.16 + Math.random() * 0.35,
      phase: Math.random() * Math.PI * 2
    });
  }
  return {
    texts: [],
    particles: [],
    slashes: [],
    rings: [],
    bolts: [],
    embers,
    shake: 0,
    hitstop: 0
  };
}

export function ingestFxEvents(vfx: ClientVfxState, events: VisualFxEvent[]): void {
  const MAX_TEXTS = 64;
  const MAX_PARTICLES = 180;
  const MAX_SLASHES = 32;
  const MAX_RINGS = 32;
  const MAX_BOLTS = 24;

  for (const ev of events) {
    if (ev.t === 'txt' && ev.x !== undefined && ev.y !== undefined && ev.v) {
      if (vfx.texts.length >= MAX_TEXTS) vfx.texts.shift();
      vfx.texts.push({
        x: ev.x,
        y: ev.y,
        vy: ev.k === 'crit' || ev.k === 'revive' ? -62 : -44,
        text: ev.v,
        color: ev.c || '#F8FAFC',
        kind: ev.k || 'dmg',
        life: ev.k === 'status' || ev.k === 'revive' ? 1.35 : 0.78,
        maxLife: ev.k === 'status' || ev.k === 'revive' ? 1.35 : 0.78
      });
    } else if (ev.t === 'slash' && ev.x !== undefined && ev.y !== undefined) {
      if (vfx.slashes.length >= MAX_SLASHES) vfx.slashes.shift();
      vfx.slashes.push({
        x: ev.x,
        y: ev.y,
        r: ev.r ?? 100,
        a: ev.a ?? 0,
        arc: ev.arc ?? 2.2,
        color: ev.c || '#FBBF24',
        life: 0.22,
        maxLife: 0.22
      });
    } else if (ev.t === 'ring' && ev.x !== undefined && ev.y !== undefined) {
      if (vfx.rings.length >= MAX_RINGS) vfx.rings.shift();
      vfx.rings.push({
        x: ev.x,
        y: ev.y,
        maxR: ev.r ?? 120,
        color: ev.c || '#FB7185',
        life: 0.42,
        maxLife: 0.42
      });
    } else if (ev.t === 'lightning' && ev.x !== undefined && ev.y !== undefined && ev.x2 !== undefined && ev.y2 !== undefined) {
      if (vfx.bolts.length >= MAX_BOLTS) vfx.bolts.shift();
      vfx.bolts.push({
        x1: ev.x,
        y1: ev.y,
        x2: ev.x2,
        y2: ev.y2,
        color: ev.c || '#38BDF8',
        life: 0.2,
        maxLife: 0.2
      });
    } else if (ev.t === 'burst' && ev.x !== undefined && ev.y !== undefined) {
      const avail = Math.max(0, MAX_PARTICLES - vfx.particles.length);
      const count = Math.min(28, ev.n ?? 12, avail);
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 65 + Math.random() * 240;
        vfx.particles.push({
          x: ev.x,
          y: ev.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 2.2 + Math.random() * 3.8,
          color: ev.c || '#FBBF24',
          life: 0.35 + Math.random() * 0.4,
          maxLife: 0.75
        });
      }
    } else if (ev.t === 'shake') {
      vfx.shake = Math.min(18, Math.max(vfx.shake, ev.n ?? 6));
    } else if (ev.t === 'hitstop') {
      vfx.hitstop = Math.max(vfx.hitstop, ev.n ?? 0.05);
    }
  }
}

export function stepVfx(vfx: ClientVfxState, dt: number): void {
  vfx.shake = Math.max(0, vfx.shake - dt * 36);
  vfx.hitstop = Math.max(0, vfx.hitstop - dt);

  for (let i = vfx.texts.length - 1; i >= 0; i--) {
    const t = vfx.texts[i];
    t.life -= dt;
    t.y += t.vy * dt;
    t.vy *= 0.94;
    if (t.life <= 0) vfx.texts.splice(i, 1);
  }
  for (let i = vfx.particles.length - 1; i >= 0; i--) {
    const p = vfx.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.93;
    p.vy *= 0.93;
    if (p.life <= 0) vfx.particles.splice(i, 1);
  }
  for (let i = vfx.slashes.length - 1; i >= 0; i--) {
    vfx.slashes[i].life -= dt;
    if (vfx.slashes[i].life <= 0) vfx.slashes.splice(i, 1);
  }
  for (let i = vfx.rings.length - 1; i >= 0; i--) {
    vfx.rings[i].life -= dt;
    if (vfx.rings[i].life <= 0) vfx.rings.splice(i, 1);
  }
  for (let i = vfx.bolts.length - 1; i >= 0; i--) {
    vfx.bolts[i].life -= dt;
    if (vfx.bolts[i].life <= 0) vfx.bolts.splice(i, 1);
  }
  for (const e of vfx.embers) {
    e.y -= e.vy * dt;
    e.x += (e.vx + Math.sin(e.phase + e.y * 0.01) * 8) * dt;
    if (e.y < 10) {
      e.y = ARENA_H - 12;
      e.x = Math.random() * ARENA_W;
    }
  }
}

export interface RenderOptions {
  ctx: CanvasRenderingContext2D;
  canvasW: number;
  canvasH: number;
  snap: HostSnapshotPacket;
  selfId: string;
  vfx: ClientVfxState;
  timeSec: number;
  mouseWorldX: number;
  mouseWorldY: number;
  showReticle: boolean;
}

export function renderDungeonFrame(opts: RenderOptions): { scale: number; offsetX: number; offsetY: number } {
  const { ctx, canvasW, canvasH, snap, selfId, vfx, timeSec, mouseWorldX, mouseWorldY, showReticle } = opts;

  ctx.save();
  // Deep void surround
  ctx.fillStyle = '#09040A';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Aspect-preserving fit of 1440 x 880 arena
  const scale = Math.min(canvasW / ARENA_W, canvasH / ARENA_H);
  const offsetX = (canvasW - ARENA_W * scale) * 0.5;
  const offsetY = (canvasH - ARENA_H * scale) * 0.5;

  const shakeX = vfx.shake > 0.2 ? (Math.random() - 0.5) * vfx.shake * 2 : 0;
  const shakeY = vfx.shake > 0.2 ? (Math.random() - 0.5) * vfx.shake * 2 : 0;

  ctx.translate(offsetX + shakeX * scale, offsetY + shakeY * scale);
  ctx.scale(scale, scale);

  // 1. Arcane Ember Sanctuary Arena Floor
  drawArenaFloor(ctx, snap.arenaTint, timeSec, snap.bossIdx);

  // 2. Ground Zones (Sanctuary, Fire Trails, Gravity Wells, Meteor Craters, Arrow Rain)
  for (const z of snap.zones) {
    drawZone(ctx, z, timeSec);
  }

  // 3. Safe Rune / Eclipse Collapse overlays & Danger Telegraphs
  const safeCircles = snap.teles.filter((t) => t.sh === 'safe_circle');
  const collapse = snap.teles.find((t) => t.sh === 'collapse');
  if (safeCircles.length > 0) {
    drawSafeRunesOverlay(ctx, safeCircles, timeSec);
  } else if (collapse) {
    drawCollapseOverlay(ctx, collapse, timeSec);
  }
  for (const t of snap.teles) {
    if (t.sh !== 'safe_circle' && t.sh !== 'collapse') {
      drawTelegraph(ctx, t, timeSec);
    }
  }

  // 4. Expanding Shockwave Rings & Melee Slash Arcs
  for (const r of vfx.rings) {
    const p = 1 - r.life / r.maxLife;
    ctx.save();
    ctx.globalAlpha = Math.max(0, (1 - p) * 0.72);
    ctx.strokeStyle = r.color;
    ctx.lineWidth = Math.max(2, 10 * (1 - p));
    ctx.beginPath();
    ctx.arc(r.x, r.y, Math.max(4, r.maxR * p), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (const s of vfx.slashes) {
    const p = 1 - s.life / s.maxLife;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - p);
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 22 * (1 - p * 0.55);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * (0.72 + p * 0.25), s.a - s.arc * 0.5, s.a + s.arc * 0.5);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5 * (1 - p);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * (0.78 + p * 0.24), s.a - s.arc * 0.45, s.a + s.arc * 0.45);
    ctx.stroke();
    ctx.restore();
  }

  // 5. Minions (Skeletal Wisps)
  for (const m of snap.minions) {
    drawMinion(ctx, m, timeSec);
  }

  // 6. Bosses
  for (const b of snap.bosses) {
    if (b.al === 1) drawBoss(ctx, b, timeSec);
  }

  // 7. Heroes (Draw self last so always readable on top!)
  const sortedHeroes = [...snap.heroes].sort((a, b) => (a.id === selfId ? 1 : b.id === selfId ? -1 : a.y - b.y));
  const selfHero = snap.heroes.find((h) => h.id === selfId);
  for (const h of sortedHeroes) {
    drawHero(ctx, h, h.id === selfId, selfHero, timeSec, snap.revivesLeft > 0);
  }

  // 8. Projectiles
  for (const p of snap.projs) {
    drawProjectile(ctx, p, timeSec);
  }

  // 9. Chain Lightning Bolts (layered alpha strokes instead of shadowBlur)
  for (const b of vfx.bolts) {
    const p = b.life / b.maxLife;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    const segs = 5;
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const mx = b.x1 + (b.x2 - b.x1) * f + (Math.random() - 0.5) * 28;
      const my = b.y1 + (b.y2 - b.y1) * f + (Math.random() - 0.5) * 28;
      ctx.lineTo(mx, my);
    }
    ctx.lineTo(b.x2, b.y2);
    ctx.globalAlpha = p * 0.32;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.globalAlpha = p;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  // 10. Particles & Floating Embers
  for (const pt of vfx.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  for (const e of vfx.embers) {
    ctx.globalAlpha = e.alpha * (0.65 + Math.sin(timeSec * 2.4 + e.phase) * 0.35);
    ctx.fillStyle = snap.bossIdx === 1 ? '#E879F9' : snap.bossIdx === 2 ? '#A78BFA' : snap.bossIdx === 4 ? '#FDE68A' : '#FB923C';
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 11. Floating Tabular Damage / Heal Numbers
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const ft of vfx.texts) {
    const a = Math.max(0, Math.min(1, (ft.life / ft.maxLife) * 1.4));
    ctx.globalAlpha = a;
    const isBig = ft.kind === 'crit' || ft.kind === 'status' || ft.kind === 'revive';
    ctx.font = `900 ${isBig ? 20 : 15}px "Outfit", "Segoe UI", sans-serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(10, 4, 12, 0.85)';
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.restore();

  // 12. Crisp Aim Reticle
  if (showReticle && snap.phase === 'fighting') {
    const col = selfHero ? HERO_CLASSES[selfHero.cl].color : '#38BDF8';
    ctx.save();
    ctx.translate(mouseWorldX, mouseWorldY);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-16, 0); ctx.lineTo(-7, 0);
    ctx.moveTo(7, 0); ctx.lineTo(16, 0);
    ctx.moveTo(0, -16); ctx.lineTo(0, -7);
    ctx.moveTo(0, 7); ctx.lineTo(0, 16);
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  return { scale, offsetX, offsetY };
}

function drawArenaFloor(ctx: CanvasRenderingContext2D, tint: string, t: number, bossIdx: number): void {
  // Base Arcane Ember Sanctuary radial gradient (#190B16 core)
  const bg = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.48, 80, ARENA_W * 0.5, ARENA_H * 0.5, ARENA_W * 0.62);
  bg.addColorStop(0, '#2B1326');
  bg.addColorStop(0.55, '#190B16');
  bg.addColorStop(1, '#0C050C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);

  // Inner chamber tint
  ctx.fillStyle = tint;
  ctx.fillRect(ARENA_PAD, ARENA_PAD, ARENA_W - ARENA_PAD * 2, ARENA_H - ARENA_PAD * 2);

  // Engraved flagstone tiles
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 224, 178, 0.055)';
  ctx.lineWidth = 1.5;
  const tile = 90;
  for (let x = ARENA_PAD; x <= ARENA_W - ARENA_PAD; x += tile) {
    ctx.beginPath();
    ctx.moveTo(x, ARENA_PAD);
    ctx.lineTo(x, ARENA_H - ARENA_PAD);
    ctx.stroke();
  }
  for (let y = ARENA_PAD; y <= ARENA_H - ARENA_PAD; y += tile) {
    ctx.beginPath();
    ctx.moveTo(ARENA_PAD, y);
    ctx.lineTo(ARENA_W - ARENA_PAD, y);
    ctx.stroke();
  }

  // Ornate central sanctuary rune circle
  const cx = ARENA_W * 0.5;
  const cy = ARENA_H * 0.5;
  const runeColors = ['#F59E0B', '#E879F9', '#A78BFA', '#FB923C', '#FB7185'];
  const rc = runeColors[bossIdx % 5];

  ctx.strokeStyle = `${rc}28`;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(cx, cy, 240, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 254, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 128, 0, Math.PI * 2); ctx.stroke();

  // Rotating subtle rune ticks
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.06);
  ctx.strokeStyle = `${rc}24`;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 232, Math.sin(a) * 232);
    ctx.lineTo(Math.cos(a) * 260, Math.sin(a) * 260);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // Stone Perimeter Wall
  ctx.save();
  ctx.strokeStyle = '#3B1E30';
  ctx.lineWidth = 14;
  ctx.strokeRect(ARENA_PAD - 7, ARENA_PAD - 7, ARENA_W - ARENA_PAD * 2 + 14, ARENA_H - ARENA_PAD * 2 + 14);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(ARENA_PAD, ARENA_PAD, ARENA_W - ARENA_PAD * 2, ARENA_H - ARENA_PAD * 2);

  // Corner & Mid Braziers (warm flickering glow pools)
  const braziers = [
    [ARENA_PAD + 10, ARENA_PAD + 10],
    [ARENA_W * 0.5, ARENA_PAD - 2],
    [ARENA_W - ARENA_PAD - 10, ARENA_PAD + 10],
    [ARENA_PAD - 2, ARENA_H * 0.5],
    [ARENA_W - ARENA_PAD + 2, ARENA_H * 0.5],
    [ARENA_PAD + 10, ARENA_H - ARENA_PAD - 10],
    [ARENA_W * 0.5, ARENA_H - ARENA_PAD + 2],
    [ARENA_W - ARENA_PAD - 10, ARENA_H - ARENA_PAD - 10]
  ];
  for (let i = 0; i < braziers.length; i++) {
    const [bx, by] = braziers[i];
    const flick = 0.85 + Math.sin(t * 7.5 + i * 2.1) * 0.15;
    const g = ctx.createRadialGradient(bx, by, 4, bx, by, 92 * flick);
    g.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
    g.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(bx, by, 92 * flick, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#2A1624';
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(bx, by, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#FBBF24';
    ctx.beginPath(); ctx.arc(bx, by, 6.5 * flick, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath(); ctx.arc(bx, by, 3.2 * flick, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawZone(ctx: CanvasRenderingContext2D, z: ZoneSnap, t: number): void {
  const fade = Math.min(1, z.lf / 0.5);
  ctx.save();
  ctx.globalAlpha = fade;

  if (z.k === 'sanctuary') {
    const g = ctx.createRadialGradient(z.x, z.y, 12, z.x, z.y, z.r);
    g.addColorStop(0, 'rgba(251, 113, 133, 0.28)');
    g.addColorStop(0.75, 'rgba(74, 222, 128, 0.18)');
    g.addColorStop(1, 'rgba(251, 113, 133, 0.04)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = '#4ADE80';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.r, t * 0.5, t * 0.5 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Floating cross motif
    ctx.fillStyle = 'rgba(254, 205, 211, 0.45)';
    ctx.fillRect(z.x - 16, z.y - 4, 32, 8);
    ctx.fillRect(z.x - 4, z.y - 16, 8, 32);
  } else if (z.k === 'fire_trail') {
    const g = ctx.createRadialGradient(z.x, z.y, 4, z.x, z.y, z.r);
    g.addColorStop(0, 'rgba(254, 240, 138, 0.5)');
    g.addColorStop(0.45, 'rgba(251, 146, 60, 0.42)');
    g.addColorStop(1, 'rgba(225, 29, 72, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
  } else if (z.k === 'meteor_burn') {
    const g = ctx.createRadialGradient(z.x, z.y, 8, z.x, z.y, z.r);
    g.addColorStop(0, 'rgba(186, 230, 253, 0.35)');
    g.addColorStop(0.6, 'rgba(34, 211, 238, 0.2)');
    g.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.stroke();
  } else if (z.k === 'arrow_rain') {
    ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, -t * 1.4, -t * 1.4 + Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.setLineDash([]);
    // Rain streaks inside zone
    ctx.strokeStyle = 'rgba(167, 243, 208, 0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = t * 5 + i * 1.1;
      const dist = ((i * 37 + t * 90) % z.r) * 0.85;
      const ax = z.x + Math.cos(a) * dist;
      const ay = z.y + Math.sin(a) * dist;
      ctx.beginPath(); ctx.moveTo(ax + 12, ay - 30); ctx.lineTo(ax, ay); ctx.stroke();
    }
  } else if (z.k === 'gravity_well') {
    const g = ctx.createRadialGradient(z.x, z.y, 10, z.x, z.y, z.r);
    g.addColorStop(0, 'rgba(15, 6, 40, 0.9)');
    g.addColorStop(0.5, 'rgba(129, 140, 248, 0.25)');
    g.addColorStop(1, 'rgba(129, 140, 248, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#A78BFA';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const rr = ((t * 95 + i * 58) % z.r);
      ctx.globalAlpha = fade * (rr / z.r) * 0.55;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r - rr, 0, Math.PI * 2); ctx.stroke();
    }
  }

  ctx.restore();
}

function drawSafeRunesOverlay(ctx: CanvasRenderingContext2D, runes: TeleSnap[], t: number): void {
  const prog = Math.min(1, runes[0].el / Math.max(0.1, runes[0].dl));
  ctx.save();
  // Dim danger everywhere outside runes
  ctx.beginPath();
  ctx.rect(ARENA_PAD, ARENA_PAD, ARENA_W - ARENA_PAD * 2, ARENA_H - ARENA_PAD * 2);
  for (const r of runes) {
    ctx.moveTo(r.x + r.r, r.y);
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2, true);
  }
  ctx.fillStyle = `rgba(168, 85, 247, ${0.14 + prog * 0.28})`;
  ctx.fill('evenodd');

  // Bright safe rune borders + countdown ring
  for (const r of runes) {
    ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = '#A7F3D0';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r - 8, -Math.PI / 2, -Math.PI / 2 + (1 - prog) * Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(t * 0.8);
    ctx.strokeStyle = 'rgba(167, 243, 208, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-28, -28, 56, 56);
    ctx.restore();
  }
  ctx.restore();
}

function drawCollapseOverlay(ctx: CanvasRenderingContext2D, c: TeleSnap, t: number): void {
  const ready = c.tr === 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ARENA_PAD, ARENA_PAD, ARENA_W - ARENA_PAD * 2, ARENA_H - ARENA_PAD * 2);
  ctx.moveTo(c.x + c.r, c.y);
  ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2, true);
  ctx.fillStyle = ready ? 'rgba(225, 29, 72, 0.3)' : 'rgba(56, 189, 248, 0.12)';
  ctx.fill('evenodd');

  ctx.strokeStyle = ready ? '#FDE68A' : '#38BDF8';
  ctx.lineWidth = ready ? 5 : 3;
  ctx.setLineDash(ready ? [] : [14, 10]);
  ctx.beginPath();
  ctx.arc(c.x, c.y, c.r, t * 0.3, t * 0.3 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawTelegraph(ctx: CanvasRenderingContext2D, tele: TeleSnap, t: number): void {
  const prog = Math.min(1, tele.el / Math.max(0.05, tele.dl));
  const active = tele.tr === 1;

  ctx.save();
  if (tele.sh === 'circle') {
    // Ground warning circle + rising inner fill
    ctx.fillStyle = 'rgba(225, 29, 72, 0.16)';
    ctx.beginPath(); ctx.arc(tele.x, tele.y, tele.r, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = active ? 'rgba(254, 240, 138, 0.65)' : 'rgba(251, 146, 60, 0.28)';
    ctx.beginPath(); ctx.arc(tele.x, tele.y, tele.r * (active ? 1 : prog), 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = active ? '#FFFFFF' : tele.cl;
    ctx.lineWidth = active ? 5 : 2.5 + prog * 1.5;
    ctx.beginPath(); ctx.arc(tele.x, tele.y, tele.r, 0, Math.PI * 2); ctx.stroke();
  } else if (tele.sh === 'ring') {
    const ir = tele.ir ?? tele.r * 0.6;
    ctx.beginPath();
    ctx.arc(tele.x, tele.y, tele.r, 0, Math.PI * 2);
    ctx.arc(tele.x, tele.y, ir, 0, Math.PI * 2, true);
    ctx.fillStyle = active ? 'rgba(254, 240, 138, 0.6)' : `rgba(244, 63, 94, ${0.14 + prog * 0.34})`;
    ctx.fill('evenodd');

    ctx.strokeStyle = tele.cl;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(tele.x, tele.y, tele.r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(tele.x, tele.y, ir, 0, Math.PI * 2); ctx.stroke();
  } else if (tele.sh === 'line' && tele.x2 !== undefined && tele.y2 !== undefined) {
    const w = tele.w ?? 30;
    ctx.lineCap = 'round';
    if (!active) {
      // Crisp pre-fire telegraph lane
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(tele.x, tele.y); ctx.lineTo(tele.x2, tele.y2); ctx.stroke();

      ctx.strokeStyle = tele.cl;
      ctx.lineWidth = Math.max(2, w * prog * 0.7);
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.moveTo(tele.x, tele.y); ctx.lineTo(tele.x2, tele.y2); ctx.stroke();

      ctx.globalAlpha = 0.95;
      ctx.setLineDash([12, 8]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tele.x, tele.y); ctx.lineTo(tele.x2, tele.y2); ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Blazing ACTIVE LASER BEAM (layered alpha glow, no shadowBlur)
      const pulse = 1.1 + Math.sin(t * 40) * 0.12;
      ctx.strokeStyle = tele.cl;
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = w * (pulse + 0.75);
      ctx.beginPath(); ctx.moveTo(tele.x, tele.y); ctx.lineTo(tele.x2, tele.y2); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = w * pulse;
      ctx.beginPath(); ctx.moveTo(tele.x, tele.y); ctx.lineTo(tele.x2, tele.y2); ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = w * 0.42;
      ctx.beginPath(); ctx.moveTo(tele.x, tele.y); ctx.lineTo(tele.x2, tele.y2); ctx.stroke();
    }
  } else if (tele.sh === 'cone' && tele.a !== undefined && tele.arc !== undefined) {
    ctx.beginPath();
    ctx.moveTo(tele.x, tele.y);
    ctx.arc(tele.x, tele.y, tele.r, tele.a - tele.arc * 0.5, tele.a + tele.arc * 0.5);
    ctx.closePath();
    ctx.fillStyle = active ? 'rgba(251, 146, 60, 0.72)' : 'rgba(244, 63, 94, 0.16)';
    ctx.fill();

    if (!active) {
      ctx.beginPath();
      ctx.moveTo(tele.x, tele.y);
      ctx.arc(tele.x, tele.y, tele.r * prog, tele.a - tele.arc * 0.5, tele.a + tele.arc * 0.5);
      ctx.closePath();
      ctx.fillStyle = 'rgba(251, 146, 60, 0.32)';
      ctx.fill();
    }

    ctx.strokeStyle = tele.cl;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(tele.x, tele.y);
    ctx.arc(tele.x, tele.y, tele.r, tele.a - tele.arc * 0.5, tele.a + tele.arc * 0.5);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawMinion(ctx: CanvasRenderingContext2D, m: { x: number; y: number; r: number; hp: number; mhp: number; hf: number; cl: string }, t: number): void {
  ctx.save();
  ctx.translate(m.x, m.y + Math.sin(t * 6 + m.x) * 3);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(0, m.r, m.r * 0.8, 5, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = m.cl;
  ctx.globalAlpha = 0.24;
  ctx.beginPath(); ctx.arc(0, 0, m.r + 6, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = m.hf > 0.1 ? '#FFFFFF' : '#1E1B2E';
  ctx.strokeStyle = m.cl;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, m.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Eerie skull eyes
  ctx.fillStyle = m.cl;
  ctx.beginPath(); ctx.arc(-5, -2, 3, 0, Math.PI * 2); ctx.arc(5, -2, 3, 0, Math.PI * 2); ctx.fill();

  // Mini hp bar
  if (m.hp < m.mhp) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(-16, -m.r - 10, 32, 4);
    ctx.fillStyle = m.cl;
    ctx.fillRect(-16, -m.r - 10, 32 * Math.max(0, m.hp / m.mhp), 4);
  }
  ctx.restore();
}

function drawBoss(ctx: CanvasRenderingContext2D, b: BossSnap, t: number): void {
  ctx.save();
  ctx.translate(b.x, b.y);

  // Ground shadow & subtle threat ring + ominous aura
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath(); ctx.ellipse(0, b.r * 0.72, b.r * 1.15, b.r * 0.36, 0, 0, Math.PI * 2); ctx.fill();

  ctx.save();
  ctx.rotate(t * (b.en === 1 ? 1.2 : 0.45));
  ctx.strokeStyle = b.en === 1 ? 'rgba(244, 63, 94, 0.55)' : `${b.cl}44`;
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath(); ctx.arc(0, 0, b.r + 14, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  if (b.en === 1 || b.pf > 0.05) {
    const g = ctx.createRadialGradient(0, 0, b.r * 0.3, 0, 0, b.r * 1.9);
    g.addColorStop(0, `${b.cl}44`);
    g.addColorStop(1, `${b.cl}00`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, b.r * 1.9, 0, Math.PI * 2); ctx.fill();
  }

  const flash = b.hf > 0.25;

  if (b.bt === 'golem') {
    // Giant floating boulder fists
    const sway = Math.sin(t * 2.8) * 9;
    ctx.fillStyle = flash ? '#FEF08A' : '#2D1D24';
    ctx.strokeStyle = b.cl;
    ctx.lineWidth = 3.5;
    [-1, 1].forEach((side) => {
      ctx.save();
      ctx.translate(side * (b.r + 16), sway * side + 8);
      ctx.beginPath(); ctx.roundRect(-18, -22, 36, 44, 10); ctx.fill(); ctx.stroke();
      ctx.fillStyle = b.ac;
      ctx.fillRect(-10, -4, 20, 6);
      ctx.restore();
    });

    // Cracked octagonal obsidian torso
    ctx.fillStyle = flash ? '#FFFBEB' : '#1E141C';
    ctx.strokeStyle = b.en === 1 ? '#F43F5E' : b.cl;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const rr = i % 2 === 0 ? b.r : b.r * 0.94;
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing magma core & runes
    if (b.ph >= 2) {
      ctx.strokeStyle = b.en === 1 ? '#F43F5E' : '#FBBF24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 6); ctx.lineTo(-28, 22);
      ctx.moveTo(0, 6); ctx.lineTo(30, 18);
      ctx.moveTo(0, 6); ctx.lineTo(-14, -34);
      ctx.moveTo(0, 6); ctx.lineTo(22, -30);
      ctx.stroke();
    }
    const coreR = 16 + Math.sin(t * 5) * 2;
    ctx.fillStyle = b.en === 1 ? '#F43F5E' : b.cl;
    ctx.globalAlpha = 0.26;
    ctx.beginPath(); ctx.arc(0, 6, coreR + 10, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(0, 6, coreR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath(); ctx.arc(0, 6, 7, 0, Math.PI * 2); ctx.fill();
    // Glowing slit eyes
    ctx.fillRect(-20, -18, 12, 6);
    ctx.fillRect(8, -18, 12, 6);
  } else if (b.bt === 'hydra') {
    // 3 undulating crystalline hydra necks & heads!
    const heads = b.ha.length >= 3 ? b.ha : [Math.PI * 0.3, Math.PI * 0.5, Math.PI * 0.7];
    heads.forEach((ha, idx) => {
      const hx = (idx - 1) * 56 + Math.cos(t * 2.5 + idx) * 10;
      const hy = 38 + Math.sin(t * 3 + idx * 1.4) * 14;
      ctx.strokeStyle = idx === 1 ? '#22D3EE' : '#E879F9';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo((idx - 1) * 18, -8);
      ctx.quadraticCurveTo((idx - 1) * 44, 18, hx, hy);
      ctx.stroke();

      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(ha);
      ctx.fillStyle = flash ? '#FFFFFF' : '#2E1042';
      ctx.strokeStyle = idx === 1 ? '#22D3EE' : '#E879F9';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-10, -14); ctx.lineTo(-14, 0); ctx.lineTo(-10, 14); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath(); ctx.arc(6, 0, 4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });

    // Main prismatic crystal carapace
    ctx.fillStyle = flash ? '#FFFFFF' : '#1E0E2F';
    ctx.strokeStyle = b.ac;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -b.r); ctx.lineTo(b.r * 0.85, -10); ctx.lineTo(b.r * 0.55, b.r * 0.5);
    ctx.lineTo(-b.r * 0.55, b.r * 0.5); ctx.lineTo(-b.r * 0.85, -10); ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (b.bt === 'lich') {
    // Rotating necrotic vortex ring
    ctx.save();
    ctx.rotate(t * 1.4);
    ctx.strokeStyle = '#A78BFA';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    ctx.beginPath(); ctx.arc(0, 0, b.r + 16, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    // Tattered royal mantle
    ctx.fillStyle = flash ? '#FFFFFF' : '#1E1136';
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, -b.r); ctx.lineTo(b.r * 0.88, b.r * 0.55); ctx.lineTo(0, b.r * 0.25); ctx.lineTo(-b.r * 0.88, b.r * 0.55);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Horned skull hood
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath(); ctx.arc(0, -6, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#34D399';
    ctx.globalAlpha = 0.3;
    ctx.beginPath(); ctx.arc(-6, -6, 8.5, 0, Math.PI * 2); ctx.arc(6, -6, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(-6, -6, 4.5, 0, Math.PI * 2); ctx.arc(6, -6, 4.5, 0, Math.PI * 2); ctx.fill();

    // Orbiting phylactery runes
    for (let i = 0; i < 3; i++) {
      const a = t * 2.1 + (i * Math.PI * 2) / 3;
      ctx.fillStyle = i % 2 === 0 ? '#34D399' : '#A78BFA';
      ctx.beginPath(); ctx.arc(Math.cos(a) * (b.r + 8), Math.sin(a) * (b.r + 8), 6, 0, Math.PI * 2); ctx.fill();
    }
  } else if (b.bt === 'drakes') {
    ctx.rotate(b.a);
    const flap = Math.sin(t * (b.da === 1 ? 22 : 10)) * 12;
    // Swept dragon wings
    ctx.fillStyle = flash ? '#FFFFFF' : '#451214';
    ctx.strokeStyle = b.cl;
    ctx.lineWidth = 3.5;
    [-1, 1].forEach((side) => {
      ctx.beginPath();
      ctx.moveTo(8, side * 12);
      ctx.lineTo(-22, side * (b.r + 22 + flap));
      ctx.lineTo(-42, side * (b.r * 0.6));
      ctx.lineTo(-14, side * 10);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    });
    // Drake body & snout
    ctx.fillStyle = flash ? '#FEF08A' : '#2C0E10';
    ctx.strokeStyle = b.en === 1 ? '#F43F5E' : b.ac;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(b.r + 12, 0); ctx.lineTo(12, -22); ctx.lineTo(-b.r, -10);
    ctx.lineTo(-b.r - 18, 0); ctx.lineTo(-b.r, 10); ctx.lineTo(12, 22);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Glowing eyes
    ctx.fillStyle = b.ac;
    ctx.beginPath(); ctx.arc(16, -8, 4, 0, Math.PI * 2); ctx.arc(16, 8, 4, 0, Math.PI * 2); ctx.fill();
  } else {
    // Astral Sovereign finale archon!
    ctx.save();
    ctx.rotate(t * 0.9);
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, b.r + 24, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = i % 2 === 0 ? '#FB7185' : '#38BDF8';
      ctx.beginPath(); ctx.moveTo(b.r + 34, 0); ctx.lineTo(b.r + 14, -7); ctx.lineTo(b.r + 14, 7); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    ctx.save();
    ctx.rotate(-t * 1.1);
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.arc(0, 0, b.r + 10, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    ctx.fillStyle = flash ? '#FFFFFF' : '#210B1F';
    ctx.strokeStyle = b.ac;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -b.r); ctx.lineTo(b.r * 0.85, 0); ctx.lineTo(0, b.r); ctx.lineTo(-b.r * 0.85, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Supernova core (layered alpha halo)
    const novaR = 18 + Math.sin(t * 7) * 3;
    ctx.fillStyle = b.cl;
    ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(0, 0, novaR + 14, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#FB7185';
    ctx.beginPath(); ctx.arc(0, 0, novaR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
}

function drawHero(
  ctx: CanvasRenderingContext2D,
  h: HeroSnap,
  isSelf: boolean,
  selfHero: HeroSnap | undefined,
  t: number,
  canRevivePool: boolean
): void {
  const def = HERO_CLASSES[h.cl];
  ctx.save();
  ctx.translate(h.x, h.y);

  // Dead spectator faint marker
  if (h.st === 2) {
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('✕', 0, 4);
    ctx.restore();
    return;
  }

  // Downed state + pulsing revive ring!
  if (h.st === 1) {
    const pulse = 0.7 + Math.sin(t * 6) * 0.3;
    ctx.strokeStyle = `rgba(251, 113, 133, ${pulse})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.stroke();

    if (h.rv > 0) {
      ctx.strokeStyle = '#4ADE80';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + h.rv * Math.PI * 2); ctx.stroke();
    }

    ctx.fillStyle = '#1E1120';
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FB7185';
    ctx.font = '900 14px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('+', 0, 5);

    const selfNear = selfHero && selfHero.id !== h.id && selfHero.st === 0 && Math.hypot(selfHero.x - h.x, selfHero.y - h.y) <= 84;
    if (selfNear && canRevivePool) {
      ctx.fillStyle = '#0B1220';
      ctx.strokeStyle = '#4ADE80';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-42, -52, 84, 20, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#86EFAC';
      ctx.font = '800 10px "JetBrains Mono", monospace';
      ctx.fillText('HOLD E REVIVE', 0, -39);
    }
    ctx.restore();
    return;
  }

  // Contact shadow
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(0, 12, 16, 7, 0, 0, Math.PI * 2); ctx.fill();

  // Frost Orbiters relic!
  const frostEntry = h.rl.find(([id]) => id === 'frost_blades');
  if (frostEntry && frostEntry[1] > 0) {
    const blades = frostEntry[1] * 2;
    const orbitR = 58 + Math.min(24, frostEntry[1] * 6);
    for (let i = 0; i < blades; i++) {
      const a = t * 3.2 + (i * Math.PI * 2) / blades;
      ctx.save();
      ctx.translate(Math.cos(a) * orbitR, Math.sin(a) * orbitR);
      ctx.rotate(a + Math.PI * 0.5);
      ctx.fillStyle = '#67E8F9';
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(5, 0); ctx.lineTo(0, 10); ctx.lineTo(-5, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // Self highlight aura ring + class ring
  ctx.strokeStyle = isSelf ? def.color : `${def.color}66`;
  ctx.lineWidth = isSelf ? 3 : 1.5;
  ctx.beginPath(); ctx.arc(0, 0, isSelf ? 24 : 20, 0, Math.PI * 2); ctx.stroke();

  if (h.sh > 0) {
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.stroke();
  }

  // Body (i-frame shimmer)
  if (h.if === 1) ctx.globalAlpha = 0.65 + Math.sin(t * 32) * 0.3;

  ctx.save();
  ctx.rotate(h.a);

  // Weapon / Shield silhouette
  if (h.cl === 'knight') {
    if (h.bl === 1) {
      // Glowing directional Aegis Shield arc (layered glow)
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(0, 0, 27, -1.15, 1.15); ctx.stroke();
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.arc(0, 0, 27, -1.15, 1.15); ctx.stroke();
    } else {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(10, 6, 18, 5);
    }
  } else if (h.cl === 'mage') {
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(4, 10); ctx.lineTo(24, 10); ctx.stroke();
    ctx.fillStyle = '#BAE6FD';
    ctx.beginPath(); ctx.arc(26, 10, 4.5, 0, Math.PI * 2); ctx.fill();
  } else if (h.cl === 'ranger') {
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(8, 0, 14, -0.95, 0.95); ctx.stroke();
  } else {
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(6, -10); ctx.lineTo(24, -10); ctx.stroke();
    ctx.fillStyle = '#FECDD3';
    ctx.beginPath(); ctx.arc(26, -10, 5, 0, Math.PI * 2); ctx.fill();
  }

  // Hero torso disk
  ctx.fillStyle = h.hf > 0.2 ? '#FFFFFF' : '#14101C';
  ctx.strokeStyle = def.color;
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.arc(0, 0, def.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Visor / directional face gem
  ctx.fillStyle = def.accent;
  ctx.beginPath(); ctx.arc(7, 0, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;

  // Compact overhead HP bar & name
  const bw = 38;
  ctx.fillStyle = 'rgba(0,0,0,0.68)';
  ctx.fillRect(-bw / 2, -def.radius - 13, bw, 5);
  ctx.fillStyle = isSelf ? '#4ADE80' : def.color;
  ctx.fillRect(-bw / 2, -def.radius - 13, bw * Math.max(0, h.hp / Math.max(1, h.mhp)), 5);

  ctx.fillStyle = isSelf ? '#FFFFFF' : 'rgba(241, 245, 249, 0.82)';
  ctx.font = `${isSelf ? 800 : 600} 11px "Plus Jakarta Sans", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(h.nm.slice(0, 12), 0, -def.radius - 19);

  ctx.restore();
}

function drawProjectile(ctx: CanvasRenderingContext2D, p: ProjSnap, _t: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);

  if (p.k === 'arrow') {
    const a = Math.atan2(p.vy, p.vx);
    ctx.rotate(a);
    ctx.strokeStyle = p.cl;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = Math.max(7, p.r * 1.25);
    ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(10, 0); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(3, p.r * 0.55);
    ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(10, 0); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(4, -4.5); ctx.lineTo(4, 4.5); ctx.closePath(); ctx.fill();
  } else if (p.k === 'prism_shard') {
    const a = Math.atan2(p.vy, p.vx);
    ctx.rotate(a);
    ctx.fillStyle = p.cl;
    ctx.globalAlpha = 0.28;
    ctx.beginPath(); ctx.arc(0, 0, p.r * 1.45, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.moveTo(p.r * 1.6, 0); ctx.lineTo(0, -p.r * 0.7); ctx.lineTo(-p.r, 0); ctx.lineTo(0, p.r * 0.7); ctx.closePath(); ctx.fill();
  } else {
    ctx.fillStyle = p.cl;
    ctx.globalAlpha = p.e === 1 ? 0.3 : 0.24;
    ctx.beginPath(); ctx.arc(0, 0, p.r * (p.e === 1 ? 1.65 : 1.5), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(0, 0, p.r * 0.48, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
