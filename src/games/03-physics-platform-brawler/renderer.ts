import {
  ARENA_H,
  ARENA_W,
  type ArenaDef,
  type CrateState,
  type FighterState,
  type PlatformRuntime,
  type ProjectileState,
  type WeaponId,
  type WorldState
} from './types';
import { WEAPON_DEFS } from './weapons';

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
}

export interface RenderOptions {
  selfId: string;
  aimScreenX: number | null;
  aimScreenY: number | null;
  time: number;
}

let ambientCache: { theme: string; list: AmbientParticle[] } | null = null;

function ensureAmbient(arena: ArenaDef): AmbientParticle[] {
  if (ambientCache && ambientCache.theme === arena.id) return ambientCache.list;
  const list: AmbientParticle[] = [];
  const count = arena.ambient === 'stars' ? 75 : arena.ambient === 'rain' ? 60 : 42;
  for (let i = 0; i < count; i++) {
    list.push({
      x: Math.random() * ARENA_W,
      y: Math.random() * ARENA_H,
      vx:
        arena.ambient === 'rain' ? -140 : arena.ambient === 'snow' ? -25 + Math.random() * 50 : (Math.random() - 0.5) * 18,
      vy:
        arena.ambient === 'embers'
          ? -35 - Math.random() * 75
          : arena.ambient === 'snow'
            ? 28 + Math.random() * 48
            : arena.ambient === 'rain'
              ? 420 + Math.random() * 180
              : arena.ambient === 'stars'
                ? 0
                : -12 + Math.random() * 24,
      size: arena.ambient === 'stars' ? 1 + Math.random() * 2.2 : arena.ambient === 'rain' ? 12 : 2 + Math.random() * 3.2,
      alpha: 0.2 + Math.random() * 0.55
    });
  }
  ambientCache = { theme: arena.id, list };
  return list;
}

function drawSkyAndParallax(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  t: number
): void {
  const { arena } = world;
  const bg = ctx.createLinearGradient(0, 0, 0, ARENA_H);
  bg.addColorStop(0, arena.skyTop);
  bg.addColorStop(0.55, arena.skyMid);
  bg.addColorStop(1, arena.skyBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(-160, -160, ARENA_W + 320, ARENA_H + 320);

  // Subtle synth horizon glow
  const glow = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.78, 40, ARENA_W * 0.5, ARENA_H * 0.78, 680);
  glow.addColorStop(0, `${arena.accent}24`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(-100, -100, ARENA_W + 200, ARENA_H + 200);

  // Theme centerpiece celestial art
  if (arena.theme === 'zerog' || arena.theme === 'pinball') {
    ctx.save();
    ctx.strokeStyle = `${arena.accent}22`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(640, 220, 280, 72, -0.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `${arena.platformCap}18`;
    ctx.beginPath();
    ctx.arc(640, 220, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (arena.theme === 'ice') {
    // Aurora ribbon
    ctx.save();
    ctx.globalAlpha = 0.16;
    const aur = ctx.createLinearGradient(0, 60, ARENA_W, 240);
    aur.addColorStop(0, '#38BDF8');
    aur.addColorStop(0.5, '#34D399');
    aur.addColorStop(1, '#A78BFA');
    ctx.fillStyle = aur;
    ctx.beginPath();
    ctx.moveTo(0, 180);
    for (let x = 0; x <= ARENA_W; x += 64) {
      ctx.lineTo(x, 110 + Math.sin(x * 0.006 + t * 0.45) * 42);
    }
    ctx.lineTo(ARENA_W, 220);
    for (let x = ARENA_W; x >= 0; x -= 64) {
      ctx.lineTo(x, 210 + Math.sin(x * 0.006 + t * 0.45 + 1.2) * 32);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (arena.theme === 'clockwork') {
    // Rotating giant brass silhouettes
    const gears: [number, number, number, number][] = [
      [250, 420, 170, 0.18],
      [1030, 320, 190, -0.14],
      [640, 560, 210, 0.09]
    ];
    for (const [gx, gy, gr, spd] of gears) {
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(t * spd);
      ctx.strokeStyle = 'rgba(251,191,36,0.08)';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(0, 0, gr, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        ctx.rotate(Math.PI / 6);
        ctx.fillStyle = 'rgba(251,191,36,0.07)';
        ctx.fillRect(gr - 4, -10, 22, 20);
      }
      ctx.restore();
    }
  } else if (arena.theme === 'foundry' || arena.theme === 'bridge') {
    // Distant warm horizon sun/forge glow
    ctx.save();
    const sunG = ctx.createLinearGradient(0, 120, 0, 440);
    sunG.addColorStop(0, `${arena.platformCap}2A`);
    sunG.addColorStop(1, `${arena.accent}05`);
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(640, 300, 165, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle synth grid perspective lines in sky
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= ARENA_W; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, ARENA_H);
    ctx.stroke();
  }
  for (let y = 0; y <= ARENA_H; y += 80) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(ARENA_W, y);
    ctx.stroke();
  }
  ctx.restore();

  // Parallax city skyline silhouettes (far layer)
  ctx.fillStyle = 'rgba(8, 6, 18, 0.42)';
  const towersFar = [
    [0, 360, 110], [95, 290, 90], [170, 390, 130], [285, 250, 82],
    [350, 340, 115], [460, 295, 100], [545, 385, 95], [630, 220, 110],
    [735, 340, 120], [840, 270, 95], [925, 370, 130], [1040, 285, 96], [1120, 355, 165]
  ];
  for (const [bx, by, bw] of towersFar) {
    ctx.fillRect(bx, by, bw, ARENA_H - by + 120);
  }
  // Distant window pinpoints
  ctx.fillStyle = `${arena.accent}2A`;
  for (let i = 0; i < towersFar.length; i++) {
    const [bx, by, bw] = towersFar[i];
    for (let wx = bx + 12; wx < bx + bw - 14; wx += 18) {
      for (let wy = by + 18; wy < Math.min(by + 160, ARENA_H - 80); wy += 24) {
        if ((wx * 7 + wy * 3 + i) % 5 === 0) {
          ctx.fillRect(wx, wy, 4, 6);
        }
      }
    }
  }

  // Ambient weather particles
  const parts = ensureAmbient(arena);
  ctx.save();
  for (const p of parts) {
    const px = ((p.x + p.vx * t) % ARENA_W + ARENA_W) % ARENA_W;
    const py = ((p.y + p.vy * t) % ARENA_H + ARENA_H) % ARENA_H;
    ctx.globalAlpha = arena.ambient === 'stars' ? p.alpha * (0.55 + 0.45 * Math.sin(t * 2.4 + p.x)) : p.alpha;
    if (arena.ambient === 'rain') {
      ctx.strokeStyle = `${arena.accent}66`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 4, py + p.size);
      ctx.stroke();
    } else {
      ctx.fillStyle =
        arena.ambient === 'embers' ? '#FB923C' : arena.ambient === 'snow' ? '#E0F2FE' : arena.ambient === 'sparks' ? '#FACC15' : '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Blast-zone subtle bottom warning vignette
  const botMist = ctx.createLinearGradient(0, ARENA_H - 95, 0, ARENA_H + 60);
  botMist.addColorStop(0, 'transparent');
  botMist.addColorStop(1, world.suddenDeath ? 'rgba(244,63,94,0.34)' : 'rgba(236,72,153,0.16)');
  ctx.fillStyle = botMist;
  ctx.fillRect(-100, ARENA_H - 95, ARENA_W + 200, 160);
}

function drawZonesAndHazards(ctx: CanvasRenderingContext2D, world: WorldState, t: number): void {
  // Zero-G orbital bubbles
  for (const zg of world.arena.zeroGZones) {
    ctx.save();
    const g = ctx.createRadialGradient(zg.cx, zg.cy, 20, zg.cx, zg.cy, zg.r);
    g.addColorStop(0, 'rgba(167,139,250,0.14)');
    g.addColorStop(0.82, 'rgba(34,211,238,0.12)');
    g.addColorStop(1, 'rgba(34,211,238,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(zg.cx, zg.cy, zg.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(167,139,250,0.48)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -t * 36;
    ctx.beginPath();
    ctx.arc(zg.cx, zg.cy, zg.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(224,231,255,0.45)';
    ctx.font = '800 12px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LOW-G ZONE', zg.cx, zg.cy - zg.r + 22);
    ctx.restore();
  }

  // Updraft wind vents
  for (const wv of world.arena.windVents) {
    ctx.save();
    const g = ctx.createLinearGradient(0, wv.y + wv.h, 0, wv.y - 40);
    g.addColorStop(0, 'rgba(251,146,60,0.28)');
    g.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(wv.x, wv.y - 40, wv.w, wv.h + 40);
    ctx.strokeStyle = 'rgba(253,224,71,0.35)';
    ctx.lineWidth = 2;
    const lanes = Math.max(3, Math.floor(wv.w / 42));
    for (let i = 0; i < lanes; i++) {
      const lx = wv.x + ((i + 0.5) / lanes) * wv.w;
      const off = ((t * 280 + i * 71) % (wv.h + 60));
      const ly = wv.y + wv.h - off;
      ctx.beginPath();
      ctx.moveTo(lx + Math.sin(t * 6 + i) * 5, ly);
      ctx.lineTo(lx - Math.sin(t * 6 + i) * 5, ly - 32);
      ctx.stroke();
    }
    ctx.restore();
  }

  // King of the Sky Crown Zone
  if (world.crown.active) {
    const { x, y, r, holderId } = world.crown;
    ctx.save();
    const pulse = 1 + Math.sin(t * 6) * 0.06;
    const g = ctx.createRadialGradient(x, y, 8, x, y, r * pulse);
    g.addColorStop(0, holderId ? 'rgba(250,204,21,0.34)' : 'rgba(250,204,21,0.18)');
    g.addColorStop(1, 'rgba(250,204,21,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = holderId ? '#FACC15' : 'rgba(250,204,21,0.65)';
    ctx.lineWidth = holderId ? 3.5 : 2.5;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -t * 42;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Floating golden crown emblem
    const cy = y - r - 12 + Math.sin(t * 4.5) * 4;
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#140D26';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 14, cy + 8);
    ctx.lineTo(x - 17, cy - 8);
    ctx.lineTo(x - 6, cy - 1);
    ctx.lineTo(x, cy - 12);
    ctx.lineTo(x + 6, cy - 1);
    ctx.lineTo(x + 17, cy - 8);
    ctx.lineTo(x + 14, cy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Sweeping Laser Hazards
  for (const ls of world.lasers) {
    if (ls.state === 'idle') continue;
    ctx.save();
    const isH = ls.orientation === 'h';
    if (ls.state === 'warn') {
      ctx.strokeStyle = `rgba(244,63,94,${0.3 + ls.progress * 0.6})`;
      ctx.lineWidth = 2 + ls.progress * 3;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      if (isH) {
        ctx.moveTo(0, ls.pos);
        ctx.lineTo(ARENA_W, ls.pos);
      } else {
        ctx.moveTo(ls.pos, 0);
        ctx.lineTo(ls.pos, ARENA_H);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = 'rgba(244,63,94,0.32)';
      ctx.lineWidth = 42;
      ctx.beginPath();
      if (isH) { ctx.moveTo(0, ls.pos); ctx.lineTo(ARENA_W, ls.pos); }
      else { ctx.moveTo(ls.pos, 0); ctx.lineTo(ls.pos, ARENA_H); }
      ctx.stroke();
      ctx.strokeStyle = '#F43F5E';
      ctx.lineWidth = 24;
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 8;
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawPlatform(
  ctx: CanvasRenderingContext2D,
  pl: PlatformRuntime,
  arena: ArenaDef,
  t: number
): void {
  if (pl.destroyed) return;
  const sx = pl.shake > 0 ? (Math.random() - 0.5) * 6 * pl.shake : 0;
  const sy = pl.shake > 0 ? (Math.random() - 0.5) * 4 * pl.shake : 0;

  ctx.save();
  ctx.translate(pl.x + pl.w * 0.5 + sx, pl.y + pl.h * 0.5 + sy);
  if (pl.angle !== 0) ctx.rotate(pl.angle);

  const x = -pl.w * 0.5;
  const y = -pl.h * 0.5;

  // Drop shadow underneath deck
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 5, pl.w, pl.h, 5);
  ctx.fill();

  if (pl.kind === 'thin') {
    ctx.fillStyle = `${arena.platformFill}B8`;
    ctx.beginPath();
    ctx.roundRect(x, y, pl.w, pl.h, 4);
    ctx.fill();
    ctx.fillStyle = arena.platformCap;
    ctx.fillRect(x + 4, y, pl.w - 8, 3);
    ctx.strokeStyle = `${arena.platformCap}66`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x + 6, y + pl.h - 2);
    ctx.lineTo(x + pl.w - 6, y + pl.h - 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (pl.kind === 'wood' || pl.kind === 'bridge') {
    ctx.fillStyle = '#5C3A21';
    ctx.beginPath();
    ctx.roundRect(x, y, pl.w, pl.h, 4);
    ctx.fill();
    ctx.fillStyle = '#D97706';
    ctx.fillRect(x + 2, y, pl.w - 4, 4);
    // Plank seams
    ctx.strokeStyle = 'rgba(20,10,5,0.45)';
    ctx.lineWidth = 1.5;
    for (let px = x + 36; px < x + pl.w - 8; px += 36) {
      ctx.beginPath();
      ctx.moveTo(px, y);
      ctx.lineTo(px, y + pl.h);
      ctx.stroke();
    }
    if (pl.kind === 'bridge') {
      // Subtle suspension side pegs
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(x + 4, y + 3, 5, pl.h - 6);
      ctx.fillRect(x + pl.w - 9, y + 3, 5, pl.h - 6);
    }
  } else if (pl.kind === 'crumble') {
    const warn = pl.crumbleTimer > 0;
    ctx.fillStyle = warn ? '#7C2D12' : '#57362A';
    ctx.beginPath();
    ctx.roundRect(x, y, pl.w, pl.h, 4);
    ctx.fill();
    ctx.fillStyle = warn ? '#F43F5E' : '#F59E0B';
    ctx.fillRect(x + 2, y, pl.w - 4, 4);
  } else if (pl.kind === 'ice') {
    const g = ctx.createLinearGradient(0, y, 0, y + pl.h);
    g.addColorStop(0, '#BAE6FD');
    g.addColorStop(0.25, '#38BDF8');
    g.addColorStop(1, '#1E4068');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, pl.w, pl.h, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(x + 12, y + 2, Math.min(48, pl.w * 0.25), 3);
  } else if (pl.kind === 'conveyor') {
    ctx.fillStyle = '#1E2538';
    ctx.beginPath();
    ctx.roundRect(x, y, pl.w, pl.h, 8);
    ctx.fill();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Scrolling direction chevrons
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 4, y + 2, pl.w - 8, pl.h - 4);
    ctx.clip();
    const dir = Math.sign(pl.conveyorSpeed || 1);
    const step = 32;
    const shift = ((t * pl.conveyorSpeed) % step + step) % step;
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2.5;
    for (let cx = x - step + shift; cx < x + pl.w + step; cx += step) {
      ctx.beginPath();
      ctx.moveTo(cx - dir * 5, y + 5);
      ctx.lineTo(cx + dir * 5, y + pl.h * 0.5);
      ctx.lineTo(cx - dir * 5, y + pl.h - 5);
      ctx.stroke();
    }
    ctx.restore();
  } else if (pl.kind === 'bounce') {
    const pulse = Math.sin(t * 9) * 2;
    ctx.fillStyle = '#0F2540';
    ctx.beginPath();
    ctx.roundRect(x, y + 3, pl.w, pl.h - 3, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
    ctx.beginPath();
    ctx.roundRect(x, y - pulse - 3, pl.w, 13, 6);
    ctx.fill();
    ctx.fillStyle = '#22D3EE';
    ctx.beginPath();
    ctx.roundRect(x + 4, y - pulse, pl.w - 8, 7, 4);
    ctx.fill();
  } else {
    // Solid or elevator
    ctx.fillStyle = arena.platformFill;
    ctx.beginPath();
    ctx.roundRect(x, y, pl.w, pl.h, 5);
    ctx.fill();
    ctx.fillStyle = pl.kind === 'elevator' ? '#F43F5E' : arena.platformCap;
    ctx.fillRect(x, y, pl.w, 4.5);
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, pl.w - 1, pl.h - 1);
    // Steel rivets
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let rx = x + 16; rx < x + pl.w - 10; rx += 46) {
      ctx.beginPath();
      ctx.arc(rx, y + pl.h * 0.56, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crack overlays when damaged destructible platform!
  if (pl.maxHp > 0 && pl.hp < pl.maxHp * 0.85) {
    const dmgFrac = 1 - Math.max(0, pl.hp / pl.maxHp);
    ctx.strokeStyle = 'rgba(10, 6, 15, 0.82)';
    ctx.lineWidth = 2;
    const cracks = Math.ceil(dmgFrac * 5);
    for (let c = 0; c < cracks; c++) {
      const cx = x + (pl.w * (c + 1)) / (cracks + 1);
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx - 6, y + pl.h * 0.45);
      ctx.lineTo(cx + 5, y + pl.h * 0.8);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawWeaponGlyph(
  ctx: CanvasRenderingContext2D,
  wId: WeaponId,
  scale = 1
): void {
  const def = WEAPON_DEFS[wId];
  ctx.save();
  ctx.scale(scale, scale);
  switch (wId) {
    case 'hammer':
      ctx.fillStyle = '#92400E';
      ctx.fillRect(0, -2.5, 22, 5);
      ctx.fillStyle = def.color;
      ctx.strokeStyle = '#140D26';
      ctx.lineWidth = 1.5;
      ctx.fillRect(16, -12, 13, 24);
      ctx.strokeRect(16, -12, 13, 24);
      ctx.fillStyle = def.accent;
      ctx.fillRect(18, -10, 9, 4);
      break;
    case 'katana':
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(-2, -2.5, 9, 5);
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(6, -6, 3, 12);
      ctx.fillStyle = `${def.color}55`;
      ctx.fillRect(9, -4.5, 31, 9);
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.moveTo(9, -2.5);
      ctx.lineTo(36, -1);
      ctx.lineTo(40, 1);
      ctx.lineTo(9, 2.5);
      ctx.closePath();
      ctx.fill();
      break;
    case 'shotgun':
      ctx.fillStyle = '#78350F';
      ctx.fillRect(-2, -1, 10, 6);
      ctx.fillStyle = '#334155';
      ctx.fillRect(6, -4, 22, 6);
      ctx.fillStyle = def.color;
      ctx.fillRect(14, -2, 8, 4);
      break;
    case 'minigun':
      ctx.fillStyle = '#1F2937';
      ctx.fillRect(-2, -6, 16, 13);
      ctx.fillStyle = def.color;
      ctx.fillRect(14, -5, 18, 3);
      ctx.fillRect(14, 0, 18, 3);
      ctx.fillRect(14, 5, 16, 2.5);
      break;
    case 'rocket':
      ctx.fillStyle = '#334155';
      ctx.fillRect(-4, -5.5, 28, 11);
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.moveTo(24, -6);
      ctx.lineTo(32, 0);
      ctx.lineTo(24, 6);
      ctx.closePath();
      ctx.fill();
      break;
    case 'blackhole':
      ctx.fillStyle = '#1E1B4B';
      ctx.beginPath();
      ctx.arc(10, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = def.accent;
      ctx.beginPath();
      ctx.arc(10, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'freezeray':
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-2, -4.5, 18, 9);
      ctx.fillStyle = `${def.color}44`;
      ctx.fillRect(10, -5.5, 18, 11);
      ctx.fillStyle = def.color;
      ctx.fillRect(12, -3.5, 14, 7);
      break;
    case 'mine':
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(10, 1, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.arc(10, -2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'boxing':
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(12, 0);
      ctx.stroke();
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.arc(19, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(10, -5, 4, 10);
      break;
    case 'swapper':
      ctx.fillStyle = '#312E81';
      ctx.fillRect(0, -4, 16, 8);
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(20, 0, 6, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'railgun':
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-2, -5, 22, 10);
      ctx.fillStyle = def.color;
      ctx.fillRect(14, -5.5, 20, 3);
      ctx.fillRect(14, 2.5, 20, 3);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(18, -1.5, 13, 3);
      break;
    case 'boomerang':
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(12, 0, 9, 0, Math.PI * 1.65);
      ctx.stroke();
      ctx.fillStyle = def.accent;
      ctx.beginPath();
      ctx.arc(12, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'airhorn':
      ctx.fillStyle = '#334155';
      ctx.fillRect(-2, -3, 10, 6);
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.moveTo(8, -4);
      ctx.lineTo(24, -10);
      ctx.lineTo(24, 10);
      ctx.lineTo(8, 4);
      ctx.closePath();
      ctx.fill();
      break;
    case 'meteor':
      ctx.fillStyle = '#7C2D12';
      ctx.fillRect(0, -4, 18, 8);
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(20, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'grapple':
      ctx.fillStyle = '#0E7490';
      ctx.fillRect(-2, -4, 18, 8);
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(25, -6);
      ctx.moveTo(16, 0);
      ctx.lineTo(25, 6);
      ctx.stroke();
      break;
    case 'jetpack':
      ctx.fillStyle = def.color;
      ctx.fillRect(-4, -9, 10, 18);
      ctx.fillStyle = def.accent;
      ctx.fillRect(-2, 7, 6, 4);
      break;
    default:
      break;
  }
  ctx.restore();
}

function drawCrate(ctx: CanvasRenderingContext2D, c: CrateState, t: number): void {
  const def = WEAPON_DEFS[c.weaponId];
  ctx.save();
  ctx.translate(c.x, c.y + (c.grounded ? Math.sin(t * 3.5 + c.bobPhase) * 2.5 : 0));

  // Parachute canopy if airborne
  if (c.parachuting) {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-12, -14);
    ctx.lineTo(-22, -36);
    ctx.moveTo(12, -14);
    ctx.lineTo(22, -36);
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(0, -34, 24, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.arc(0, -34, 24, Math.PI * 1.32, Math.PI * 1.68);
    ctx.lineTo(0, -34);
    ctx.closePath();
    ctx.fill();
  }

  // Pulsing rarity halo
  const pulse = 1 + Math.sin(t * 7 + c.bobPhase) * 0.14;
  ctx.strokeStyle = `${def.color}66`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
  ctx.stroke();

  // Crate body
  ctx.fillStyle = '#1E1B36';
  ctx.strokeStyle = def.color;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h, 6);
  ctx.fill();
  ctx.stroke();

  // Floating weapon mini-glyph inside crate
  ctx.save();
  ctx.translate(-6, 0);
  drawWeaponGlyph(ctx, c.weaponId, 0.55);
  ctx.restore();

  // Crisp tiny label underneath/above crate
  ctx.fillStyle = def.color;
  ctx.font = '800 9px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(def.shortName, 0, -c.h * 0.5 - 6);
  ctx.restore();
}

function drawProjectile(ctx: CanvasRenderingContext2D, pr: ProjectileState, t: number): void {
  ctx.save();
  if (pr.kind === 'boxing') {
    // Draw coiled spring back to cannon origin!
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const sx = pr.originX + (pr.x - pr.originX) * f;
      const sy = pr.originY + (pr.y - pr.originY) * f;
      const perp = (i % 2 === 0 ? -1 : 1) * 7;
      const dx = pr.y - pr.originY;
      const dy = -(pr.x - pr.originX);
      const dl = Math.max(1, Math.hypot(dx, dy));
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx + (dx / dl) * perp, sy + (dy / dl) * perp);
    }
    ctx.stroke();
  }

  ctx.translate(pr.x, pr.y);
  ctx.rotate(pr.angle);

  switch (pr.kind) {
    case 'blackhole':
      if (pr.state === 1) {
        // Swirling void vortex field
        const g = ctx.createRadialGradient(0, 0, 8, 0, 0, 120);
        g.addColorStop(0, 'rgba(15, 5, 30, 0.95)');
        g.addColorStop(0.25, 'rgba(168, 85, 247, 0.55)');
        g.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 120, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#F0ABFC';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 1.4);
        ctx.stroke();
        ctx.fillStyle = '#090314';
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#1E1B4B';
        ctx.strokeStyle = '#C084FC';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, pr.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      break;
    case 'rocket':
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-10, -5, 16, 10);
      ctx.fillStyle = '#F43F5E';
      ctx.beginPath();
      ctx.moveTo(6, -6);
      ctx.lineTo(16, 0);
      ctx.lineTo(6, 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(-12, 0, 5 + Math.sin(t * 40) * 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'boxing':
      ctx.fillStyle = '#F43F5E';
      ctx.strokeStyle = '#140D26';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, pr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(5, -4, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'mine':
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#F43F5E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, pr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = Math.sin(t * 16) > 0 || pr.state === 0 ? '#EF4444' : '#FEF08A';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (pr.state === 1) {
        ctx.strokeStyle = 'rgba(239,68,68,0.3)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 50, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    case 'boomerang':
      ctx.fillStyle = '#34D399';
      ctx.strokeStyle = '#064E3B';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, -4);
        ctx.lineTo(pr.r + 3, 0);
        ctx.lineTo(0, 4);
        ctx.fill();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'meteor':
      ctx.fillStyle = 'rgba(249, 115, 22, 0.34)';
      ctx.beginPath();
      ctx.arc(0, 0, pr.r * 1.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7C2D12';
      ctx.beginPath();
      ctx.arc(0, 0, pr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(0, -3, pr.r * 0.65, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'thrownWeapon':
      if (pr.weaponId) drawWeaponGlyph(ctx, pr.weaponId, 0.85);
      break;
    default:
      ctx.fillStyle = `${pr.color}44`;
      ctx.beginPath();
      ctx.arc(0, 0, pr.r * 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pr.color;
      ctx.beginPath();
      ctx.arc(0, 0, pr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, pr.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
  ctx.restore();
}

function drawFighter(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  isSelf: boolean,
  isLeader: boolean,
  t: number
): void {
  if (!f.alive) return;

  const cx = f.x + f.w * 0.5;
  const cy = f.y + f.h * 0.5;

  // High-speed smear trail behind fighter
  if (f.trail.length >= 2) {
    ctx.save();
    for (let i = 1; i < f.trail.length; i++) {
      const a = i / f.trail.length;
      ctx.strokeStyle = f.color;
      ctx.globalAlpha = a * 0.42;
      ctx.lineWidth = a * 18 * f.scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(f.trail[i - 1][0], f.trail[i - 1][1]);
      ctx.lineTo(f.trail[i][0], f.trail[i][1]);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Active grappling tether line
  if (f.grappleActive) {
    ctx.save();
    ctx.strokeStyle = '#22D3EE';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, cy - 4);
    ctx.lineTo(f.grappleX, f.grappleY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#A5F3FC';
    ctx.beginPath();
    ctx.arc(f.grappleX, f.grappleY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, cy);
  if (f.invulnTimer > 0 && Math.floor(t * 20) % 2 === 0 && f.rollTimer <= 0) {
    ctx.globalAlpha = 0.65;
  }

  const speed = Math.hypot(f.vx, f.vy);
  const lean = f.stunTimer > 0 ? 0 : Math.max(-0.26, Math.min(0.26, f.vx * 0.00055));
  ctx.rotate(f.spinAngle + lean);
  ctx.scale(f.scale, f.scale);

  // Jetpack backpack worn behind torso
  if (f.weapon === 'jetpack') {
    ctx.save();
    ctx.translate(-f.facing * 9, -2);
    ctx.fillStyle = '#FB923C';
    ctx.strokeStyle = '#0F0A1A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-5, -9, 10, 18, 4);
    ctx.fill();
    ctx.stroke();
    // Fuel bar indicator
    ctx.fillStyle = '#0F0A1A';
    ctx.fillRect(-3, -6, 6, 12);
    ctx.fillStyle = '#FDE047';
    ctx.fillRect(-3, 6 - 12 * f.jetpackFuel, 6, 12 * f.jetpackFuel);
    ctx.restore();
  }

  const bodyCol = f.hitFlashTimer > 0 ? '#FFFFFF' : f.color;
  const strokeCol = '#090612';

  // Procedural IK-lite legs
  const crouchOff = f.crouching ? 5 : 0;
  const moving = Math.abs(f.vx) > 25 && f.grounded;
  const swing = moving ? Math.sin(f.runPhase) * 9 : f.grounded ? 3 : 6;
  const liftL = moving ? Math.max(0, Math.cos(f.runPhase) * 5) : f.grounded ? 0 : 4;
  const liftR = moving ? Math.max(0, -Math.cos(f.runPhase) * 5) : f.grounded ? 0 : 7;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const drawLimb = (x1: number, y1: number, x2: number, y2: number, width: number) => {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = width + 4;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = bodyCol;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  drawLimb(-3, 6 + crouchOff, -3 - swing, 21 - liftL, 5);
  drawLimb(3, 6 + crouchOff, 3 + swing, 21 - liftR, 5);

  // Back balance arm
  drawLimb(0, -6 + crouchOff, -f.facing * 12, 3 + Math.sin(f.runPhase + 1) * 4, 4.5);

  // Crisp Stick-Silhouette Torso
  drawLimb(0, -9 + crouchOff, 0, 7 + crouchOff, 7.5);

  // Head with crisp rim halo (zero shadowBlur for high FPS!)
  ctx.fillStyle = f.isBoss ? 'rgba(250, 204, 21, 0.28)' : `${f.color}33`;
  ctx.beginPath();
  ctx.arc(0, -16 + crouchOff, f.isBoss ? 15.5 : 13.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = bodyCol;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, -16 + crouchOff, 10.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Boss mini-crown
  if (f.isBoss) {
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.moveTo(-8, -26);
    ctx.lineTo(-9, -35);
    ctx.lineTo(-3, -30);
    ctx.lineTo(0, -37);
    ctx.lineTo(3, -30);
    ctx.lineTo(9, -35);
    ctx.lineTo(8, -26);
    ctx.closePath();
    ctx.fill();
  }

  // Expressive Visor & Eyes!
  const lookX = Math.cos(f.aimAngle) * 3.5;
  const lookY = Math.sin(f.aimAngle) * 2;
  ctx.fillStyle = '#090612';
  ctx.beginPath();
  ctx.roundRect(lookX - 6.5, -20 + crouchOff + lookY * 0.4, 13, 7, 3.5);
  ctx.fill();

  const shocked = f.stunTimer > 0 || speed > 720;
  ctx.fillStyle = f.frozenTimer > 0 ? '#67E8F9' : '#FFFFFF';
  if (shocked) {
    ctx.beginPath();
    ctx.arc(lookX - 3, -16.5 + crouchOff + lookY * 0.4, 2.3, 0, Math.PI * 2);
    ctx.arc(lookX + 3, -16.5 + crouchOff + lookY * 0.4, 2.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (f.attackAnim > 0.35) {
    // Determined squint while attacking!
    ctx.fillRect(lookX - 5, -17.5 + crouchOff, 4, 2);
    ctx.fillRect(lookX + 1, -17.5 + crouchOff, 4, 2);
  } else {
    ctx.beginPath();
    ctx.arc(lookX - 2.6, -16.5 + crouchOff + lookY * 0.3, 1.8, 0, Math.PI * 2);
    ctx.arc(lookX + 2.6, -16.5 + crouchOff + lookY * 0.3, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Weapon Arm + held weapon with snappy recoil & melee swing!
  ctx.save();
  ctx.translate(0, -4 + crouchOff);
  ctx.rotate(f.aimAngle - (f.spinAngle + lean));
  const recoilOff = f.attackAnim > 0 ? -Math.sin(f.attackAnim * Math.PI) * (WEAPON_DEFS[f.weapon].isMelee ? -8 : 7) : 0;
  if (WEAPON_DEFS[f.weapon].isMelee && f.attackAnim > 0) {
    ctx.rotate((0.5 - f.attackAnim) * 2.2 * f.facing);
  }
  const flipY = Math.cos(f.aimAngle) < 0 ? -1 : 1;
  ctx.scale(1, flipY);
  drawLimb(0, 0, 11 + recoilOff * 0.4, 0, 4.5);
  if (f.weapon !== 'unarmed' && f.weapon !== 'jetpack') {
    ctx.translate(8 + recoilOff, 0);
    drawWeaponGlyph(ctx, f.weapon, 0.92);
  } else {
    // Punch glove highlight
    ctx.fillStyle = f.attackAnim > 0 ? '#FEF08A' : bodyCol;
    ctx.beginPath();
    ctx.arc(13 + recoilOff, 0, f.attackAnim > 0 ? 5.5 : 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Frozen solid ice cube encasement!
  if (f.frozenTimer > 0) {
    ctx.fillStyle = 'rgba(103,232,249,0.42)';
    ctx.strokeStyle = '#E0F2FE';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-18, -28, 36, 52, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(-13, -24, 5, 22);
  }
  ctx.restore();

  // Floating Name Tag Pill + Mini HP Bar + Crown Indicator
  const tagY = f.y - (f.isBoss ? 24 : 15);
  ctx.save();
  ctx.font = '800 10px "Outfit", sans-serif';
  const label = f.name;
  const tw = ctx.measureText(label).width;
  const pw = Math.max(40, tw + 12);

  if (isSelf) {
    // Clear downward chevron pointing at local player
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(cx, tagY - 11);
    ctx.lineTo(cx - 5, tagY - 18);
    ctx.lineTo(cx + 5, tagY - 18);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(8, 6, 18, 0.78)';
  ctx.strokeStyle = f.onCrown || isLeader ? '#FACC15' : f.color;
  ctx.lineWidth = f.onCrown || isSelf ? 1.8 : 1.1;
  ctx.beginPath();
  ctx.roundRect(cx - pw * 0.5, tagY - 9, pw, 15, 7.5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, tagY - 1);

  // Miniature HP bar beneath tag when injured or boss
  if (f.hp < f.maxHp || f.isBoss) {
    const bw = 36 * (f.isBoss ? 1.35 : 1);
    const frac = Math.max(0, Math.min(1, f.hp / f.maxHp));
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(cx - bw * 0.5, tagY + 8, bw, 4);
    ctx.fillStyle = frac > 0.5 ? '#34D399' : frac > 0.25 ? '#FACC15' : '#F43F5E';
    ctx.fillRect(cx - bw * 0.5, tagY + 8, bw * frac, 4);
  }
  ctx.restore();
}

function drawOffscreenIndicators(ctx: CanvasRenderingContext2D, world: WorldState): void {
  for (const f of world.fighters) {
    if (!f.alive) continue;
    const cx = f.x + f.w * 0.5;
    const cy = f.y + f.h * 0.5;
    if (cx >= 0 && cx <= ARENA_W && cy >= 0 && cy <= ARENA_H) continue;

    const ix = Math.max(24, Math.min(ARENA_W - 24, cx));
    const iy = Math.max(24, Math.min(ARENA_H - 24, cy));
    const ang = Math.atan2(cy - iy, cx - ix);
    ctx.save();
    ctx.translate(ix, iy);
    ctx.rotate(ang);
    ctx.fillStyle = f.color;
    ctx.strokeStyle = '#090612';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-9, -9);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-9, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export function renderBrawlerWorld(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  world: WorldState,
  opts: RenderOptions
): void {
  const { time } = opts;
  ctx.save();
  ctx.fillStyle = '#060911';
  ctx.fillRect(0, 0, width, height);

  // Fit logical 1280x720 arena crisply inside any viewport aspect ratio
  const scale = Math.min(width / ARENA_W, height / ARENA_H);
  const offX = (width - ARENA_W * scale) * 0.5;
  const offY = (height - ARENA_H * scale) * 0.5;

  const shakeX = world.shakeMag > 0 ? (Math.random() - 0.5) * world.shakeMag * 1.4 : 0;
  const shakeY = world.shakeMag > 0 ? (Math.random() - 0.5) * world.shakeMag * 1.4 : 0;

  ctx.translate(offX + shakeX * scale, offY + shakeY * scale);
  ctx.scale(scale, scale);

  // Clip arena frame cleanly
  ctx.beginPath();
  ctx.rect(0, 0, ARENA_W, ARENA_H);
  ctx.clip();

  drawSkyAndParallax(ctx, world, time);
  drawZonesAndHazards(ctx, world, time);

  // Draw platforms
  for (const pl of world.platforms) {
    drawPlatform(ctx, pl, world.arena, time);
  }

  // Draw crates
  for (const c of world.crates) {
    drawCrate(ctx, c, time);
  }

  // Identify round leader for crown badge
  let leaderId: string | null = null;
  let bestScore = 0;
  for (const f of world.fighters) {
    const sc = world.mode === 'King of the Sky' ? f.crownScore : f.wins;
    if (sc > bestScore) { bestScore = sc; leaderId = f.id; }
  }

  // Draw fighters
  for (const f of world.fighters) {
    drawFighter(ctx, f, f.id === opts.selfId, f.id === leaderId, time);
  }

  // Draw projectiles
  for (const pr of world.projectiles) {
    drawProjectile(ctx, pr, time);
  }

  // Shatter debris
  for (const d of world.debris) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, d.life / d.maxLife);
    ctx.translate(d.x, d.y);
    ctx.rotate(d.angle);
    ctx.fillStyle = d.color;
    ctx.fillRect(-d.w * 0.5, -d.h * 0.5, d.w, d.h);
    ctx.restore();
  }

  // Slash arcs (layered additive glow without shadowBlur)
  if (world.slashes.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const sl of world.slashes) {
      const a = Math.max(0, sl.life / sl.maxLife);
      const rad = sl.radius * (1.05 - a * 0.15);
      ctx.strokeStyle = sl.color;
      ctx.globalAlpha = a * 0.28;
      ctx.lineWidth = 20 * a + 4;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, rad, sl.angle - sl.arc * 0.5, sl.angle + sl.arc * 0.5);
      ctx.stroke();
      ctx.globalAlpha = a * 0.92;
      ctx.lineWidth = 9 * a + 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Beams (railgun, blast ring-out beams, swap warp)
  if (world.beams.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const bm of world.beams) {
      const a = Math.max(0, bm.life / bm.maxLife);
      ctx.strokeStyle = bm.color;
      ctx.globalAlpha = a * 0.3;
      ctx.lineWidth = bm.width * a * 2.1;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.globalAlpha = a;
      ctx.lineWidth = bm.width * a;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Comic impact rings (single save/restore)
  if (world.rings.length > 0) {
    ctx.save();
    for (const r of world.rings) {
      const a = Math.max(0, r.life / r.maxLife);
      ctx.globalAlpha = a;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * a;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Hit sparks & smoke (single save/restore)
  if (world.sparks.length > 0) {
    ctx.save();
    for (const sp of world.sparks) {
      const a = Math.max(0, sp.life / sp.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Comic callout text ("SMASH!", "RING-OUT!", "YEET!")
  for (const c of world.callouts) {
    const a = Math.max(0, c.life / c.maxLife);
    const pop = Math.min(1.18, 1 + (1 - a) * 0.2);
    ctx.save();
    ctx.globalAlpha = Math.min(1, a * 1.4);
    ctx.translate(c.x, c.y);
    ctx.scale(c.scale * pop, c.scale * pop);
    ctx.font = '900 22px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#090612';
    ctx.strokeText(c.text, 0, 0);
    ctx.fillStyle = c.color;
    ctx.fillText(c.text, 0, 0);
    ctx.restore();
  }

  drawOffscreenIndicators(ctx, world);

  // Brief impact flash wash
  if (world.flashAlpha > 0.01) {
    ctx.fillStyle = world.flashColor;
    ctx.globalAlpha = world.flashAlpha;
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    ctx.globalAlpha = 1;
  }

  // Crisp subtle arena frame border
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, ARENA_W - 2, ARENA_H - 2);

  // Diegetic aim crosshair reticle when mouse is inside canvas
  if (opts.aimScreenX !== null && opts.aimScreenY !== null) {
    const rx = (opts.aimScreenX - offX) / scale;
    const ry = (opts.aimScreenY - offY) / scale;
    if (rx >= 0 && rx <= ARENA_W && ry >= 0 && ry <= ARENA_H) {
      ctx.save();
      ctx.translate(rx, ry);
      ctx.strokeStyle = 'rgba(250,204,21,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-15, 0); ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0); ctx.lineTo(15, 0);
      ctx.moveTo(0, -15); ctx.lineTo(0, -6);
      ctx.moveTo(0, 6); ctx.lineTo(0, 15);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

export function clientToArenaCoords(
  clientX: number,
  clientY: number,
  rect: DOMRect
): { x: number; y: number } {
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const scale = Math.min(rect.width / ARENA_W, rect.height / ARENA_H);
  const offX = (rect.width - ARENA_W * scale) * 0.5;
  const offY = (rect.height - ARENA_H * scale) * 0.5;
  return {
    x: (localX - offX) / scale,
    y: (localY - offY) / scale
  };
}
