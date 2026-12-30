import { HERO_CLASSES } from './classes';
import {
  ARENA_H,
  ARENA_PAD,
  ARENA_W,
  IN_DASH,
  IN_DOWN,
  IN_LEFT,
  IN_PRIMARY,
  IN_REVIVE,
  IN_RIGHT,
  IN_SECONDARY,
  IN_ULT,
  IN_UP,
  type HeroClassId,
  type HeroInput,
  type SimBoss,
  type SimHero,
  type SimMinion,
  type SimProjectile,
  type SimTelegraph,
  type SimZone
} from './types';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): { dist: number; nx: number; ny: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) {
    const ox = px - x1;
    const oy = py - y1;
    const d = Math.hypot(ox, oy) || 1;
    return { dist: d, nx: ox / d, ny: oy / d };
  }
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  const cx = x1 + dx * t;
  const cy = y1 + dy * t;
  const ox = px - cx;
  const oy = py - cy;
  const d = Math.hypot(ox, oy) || 1;
  return { dist: d, nx: ox / d, ny: oy / d };
}

export function pickBalancedBotClass(existing: SimHero[]): HeroClassId {
  const counts: Record<HeroClassId, number> = { knight: 0, healer: 0, mage: 0, ranger: 0 };
  for (const h of existing) counts[h.classId]++;

  // Guarantee Tank + Healer early for great co-op synergy!
  if (counts.knight === 0) return 'knight';
  if (counts.healer === 0) return 'healer';
  if (counts.mage <= counts.ranger) {
    if (existing.length >= 5 && counts.knight < 2) return 'knight';
    if (existing.length >= 6 && counts.healer < 2) return 'healer';
    return 'mage';
  }
  return 'ranger';
}

export interface AiContext {
  heroes: SimHero[];
  bosses: SimBoss[];
  minions: SimMinion[];
  projs: SimProjectile[];
  teles: SimTelegraph[];
  zones: SimZone[];
  revivesLeft: number;
  dt: number;
}

export function computeBotInput(hero: SimHero, ctx: AiContext): HeroInput {
  if (hero.status !== 'alive') {
    return { bits: 0, aimAngle: hero.angle, aimX: hero.x, aimY: hero.y };
  }

  const def = HERO_CLASSES[hero.classId];
  let bits = 0;
  let steerX = 0;
  let steerY = 0;
  let needDash = false;
  let dangerUrgency = 0;

  hero.aiDodgeCd = Math.max(0, hero.aiDodgeCd - ctx.dt);
  hero.aiStrafeTimer -= ctx.dt;
  if (hero.aiStrafeTimer <= 0) {
    hero.aiStrafeTimer = 1.6 + Math.random() * 1.8;
    hero.aiStrafeDir = Math.random() < 0.5 ? -1 : 1;
  }

  const aliveBosses = ctx.bosses.filter((b) => b.alive);
  const nearestBoss = aliveBosses.reduce<SimBoss | null>((best, b) => {
    if (!best) return b;
    return Math.hypot(b.x - hero.x, b.y - hero.y) < Math.hypot(best.x - hero.x, best.y - hero.y) ? b : best;
  }, null);

  // Healer Ult clutch: instantly pop Revival Pulse if ANY teammate is downed!
  const downedAllies = ctx.heroes.filter((h) => h.id !== hero.id && h.status === 'downed');
  const livingAllies = ctx.heroes.filter((h) => h.status === 'alive');
  const avgHpRatio = livingAllies.reduce((sum, h) => sum + h.hp / Math.max(1, h.maxHp), 0) / Math.max(1, livingAllies.length);

  if (hero.classId === 'healer' && hero.ultCharge >= 100 && (downedAllies.length > 0 || avgHpRatio < 0.55)) {
    bits |= IN_ULT;
  }

  // 1. Safe-zone override (Lich Safe Runes / Astral Collapse)
  const safeZones = ctx.teles.filter((t) => t.shape === 'safe_circle');
  const collapse = ctx.teles.find((t) => t.shape === 'collapse');
  let insideRequiredSafe = false;

  if (safeZones.length > 0) {
    const nearestSafe = safeZones.reduce((best, s) =>
      Math.hypot(s.x - hero.x, s.y - hero.y) < Math.hypot(best.x - hero.x, best.y - hero.y) ? s : best
    );
    const d = Math.hypot(hero.x - nearestSafe.x, hero.y - nearestSafe.y);
    if (d > nearestSafe.radius - hero.radius - 16) {
      const nx = (nearestSafe.x - hero.x) / (d || 1);
      const ny = (nearestSafe.y - hero.y) / (d || 1);
      steerX += nx * 5.2;
      steerY += ny * 5.2;
      if (nearestSafe.elapsed / Math.max(0.1, nearestSafe.delay) > 0.58) needDash = true;
    } else {
      insideRequiredSafe = true;
    }
  } else if (collapse) {
    const d = Math.hypot(hero.x - collapse.x, hero.y - collapse.y);
    if (d > collapse.radius - 42) {
      const nx = (collapse.x - hero.x) / (d || 1);
      const ny = (collapse.y - hero.y) / (d || 1);
      steerX += nx * 4.5;
      steerY += ny * 4.5;
      if (d > collapse.radius - 10) needDash = true;
    }
  }

  // 2. Dodge dangerous ground telegraphs
  for (const t of ctx.teles) {
    const progress = t.elapsed / Math.max(0.1, t.delay);
    if (t.shape === 'circle') {
      const ox = hero.x - t.x;
      const oy = hero.y - t.y;
      const d = Math.hypot(ox, oy) || 1;
      if (d < t.radius + 36) {
        const w = (1.6 + progress * 2.8) * (1 - d / (t.radius + 55) + 0.3);
        steerX += (ox / d) * w;
        steerY += (oy / d) * w;
        if (progress > 0.6 && d < t.radius + 6) {
          needDash = true;
          dangerUrgency = Math.max(dangerUrgency, progress);
        }
      }
    } else if (t.shape === 'ring') {
      const ir = t.innerRadius ?? t.radius * 0.65;
      const ox = hero.x - t.x;
      const oy = hero.y - t.y;
      const d = Math.hypot(ox, oy) || 1;
      if (d > ir - 26 && d < t.radius + 34) {
        // Go inward or outward depending on which boundary is closer
        const toIn = Math.abs(d - ir);
        const toOut = Math.abs(t.radius - d);
        const dir = toIn < toOut ? -1 : 1;
        const w = 1.9 + progress * 3.0;
        steerX += (ox / d) * dir * w;
        steerY += (oy / d) * dir * w;
        if (progress > 0.68 && d > ir && d < t.radius) {
          needDash = true;
          dangerUrgency = Math.max(dangerUrgency, progress);
        }
      }
    } else if (t.shape === 'line' && t.x2 !== undefined && t.y2 !== undefined) {
      const halfW = (t.width ?? 28) * 0.5 + hero.radius + 22;
      const { dist, nx, ny } = distToSegment(hero.x, hero.y, t.x, t.y, t.x2, t.y2);
      if (dist < halfW + 28) {
        const w = 2.8 + progress * 3.5;
        steerX += nx * w;
        steerY += ny * w;
        if (dist < halfW && (t.triggered || progress > 0.58)) {
          needDash = true;
          dangerUrgency = Math.max(dangerUrgency, 0.9);
        }
      }
    } else if (t.shape === 'cone' && t.angle !== undefined && t.arc !== undefined) {
      const ox = hero.x - t.x;
      const oy = hero.y - t.y;
      const d = Math.hypot(ox, oy) || 1;
      if (d < t.radius + 25) {
        const ang = Math.atan2(oy, ox);
        let diff = ang - t.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) < t.arc * 0.62) {
          const perp = diff >= 0 ? t.angle + Math.PI / 2 : t.angle - Math.PI / 2;
          steerX += Math.cos(perp) * 3.2;
          steerY += Math.sin(perp) * 3.2;
          if (progress > 0.62) needDash = true;
        }
      }
    }
  }

  // 3. Avoid fire trails & enemy gravity pulls
  for (const z of ctx.zones) {
    if (z.kind === 'fire_trail' || z.kind === 'gravity_well') {
      const ox = hero.x - z.x;
      const oy = hero.y - z.y;
      const d = Math.hypot(ox, oy) || 1;
      if (d < z.radius + 28) {
        steerX += (ox / d) * (z.kind === 'fire_trail' ? 2.6 : 1.7);
        steerY += (oy / d) * (z.kind === 'fire_trail' ? 2.6 : 1.7);
      }
    }
  }

  // 4. Dodge imminent enemy projectiles
  for (const p of ctx.projs) {
    if (!p.isEnemy) continue;
    const rx = hero.x - p.x;
    const ry = hero.y - p.y;
    const d = Math.hypot(rx, ry);
    if (d < 105 && d > 1) {
      const dot = rx * p.vx + ry * p.vy;
      if (dot > 0) {
        const pLen = Math.hypot(p.vx, p.vy) || 1;
        // Perpendicular side dodge
        const perpX = -p.vy / pLen;
        const perpY = p.vx / pLen;
        const side = rx * perpX + ry * perpY >= 0 ? 1 : -1;
        const w = (105 - d) / 42;
        steerX += perpX * side * w;
        steerY += perpY * side * w;
      }
    }
  }

  // 5. Revive priority (bots actively rush to revive downed humans first!)
  let revivingNow = false;
  if (downedAllies.length > 0 && ctx.revivesLeft > 0 && !insideRequiredSafe) {
    // Prefer downed human allies, then nearest
    const sorted = [...downedAllies].sort((a, b) => {
      if (a.isBot !== b.isBot) return a.isBot ? 1 : -1;
      return Math.hypot(a.x - hero.x, a.y - hero.y) - Math.hypot(b.x - hero.x, b.y - hero.y);
    });
    // Non-tank or closest bot goes to revive
    const target = sorted[0];
    const shouldGo =
      hero.classId === 'healer' ||
      hero.classId === 'ranger' ||
      Math.hypot(target.x - hero.x, target.y - hero.y) < 340 ||
      livingAllies.length <= 2;

    if (shouldGo) {
      const d = Math.hypot(target.x - hero.x, target.y - hero.y);
      if (d < 62) {
        bits |= IN_REVIVE;
        revivingNow = true;
      } else if (dangerUrgency < 0.75) {
        steerX += ((target.x - hero.x) / (d || 1)) * 2.4;
        steerY += ((target.y - hero.y) / (d || 1)) * 2.4;
      }
    }
  }

  // 6. Target selection (nearest wisp if close, else boss)
  const nearMinion = ctx.minions.reduce<SimMinion | null>((best, m) => {
    const dm = Math.hypot(m.x - hero.x, m.y - hero.y);
    if (dm > 360 && hero.classId !== 'mage' && hero.classId !== 'ranger') return best;
    if (!best) return m;
    return dm < Math.hypot(best.x - hero.x, best.y - hero.y) ? m : best;
  }, null);

  let aimTargetX = nearestBoss ? nearestBoss.x : ARENA_W * 0.5;
  let aimTargetY = nearestBoss ? nearestBoss.y : ARENA_H * 0.5;

  if (nearMinion && (!nearestBoss || Math.hypot(nearMinion.x - hero.x, nearMinion.y - hero.y) < 260)) {
    aimTargetX = nearMinion.x;
    aimTargetY = nearMinion.y;
  }

  const aimAngle = Math.atan2(aimTargetY - hero.y, aimTargetX - hero.x);

  // 7. Role combat positioning
  if (!revivingNow && nearestBoss && !insideRequiredSafe) {
    const dx = nearestBoss.x - hero.x;
    const dy = nearestBoss.y - hero.y;
    const d = Math.hypot(dx, dy) || 1;
    const desired =
      hero.classId === 'knight' ? nearestBoss.radius + 58 : hero.classId === 'healer' ? 285 : hero.classId === 'mage' ? 320 : 350;

    if (d > desired + 48) {
      steerX += (dx / d) * 1.15;
      steerY += (dy / d) * 1.15;
    } else if (d < desired - 52) {
      steerX -= (dx / d) * 1.1;
      steerY -= (dy / d) * 1.1;
    }
    // Gentle orbit strafe
    const perpX = -dy / d;
    const perpY = dx / d;
    steerX += perpX * hero.aiStrafeDir * 0.58;
    steerY += perpY * hero.aiStrafeDir * 0.58;

    // Healer drifts toward friendly sanctuary if hurt
    const friendlySanc = ctx.zones.find((z) => z.kind === 'sanctuary');
    if (friendlySanc && hero.hp < hero.maxHp * 0.65) {
      const sd = Math.hypot(friendlySanc.x - hero.x, friendlySanc.y - hero.y);
      if (sd > friendlySanc.radius - 20) {
        steerX += ((friendlySanc.x - hero.x) / (sd || 1)) * 1.4;
        steerY += ((friendlySanc.y - hero.y) / (sd || 1)) * 1.4;
      }
    }
  }

  // Keep inside arena margin
  const margin = ARENA_PAD + 34;
  if (hero.x < margin) steerX += 2.2;
  if (hero.x > ARENA_W - margin) steerX -= 2.2;
  if (hero.y < margin) steerY += 2.2;
  if (hero.y > ARENA_H - margin) steerY -= 2.2;

  // Convert steering vector to digital WASD bits
  const mag = Math.hypot(steerX, steerY);
  if (mag > 0.24) {
    if (steerX > 0.25) bits |= IN_RIGHT;
    if (steerX < -0.25) bits |= IN_LEFT;
    if (steerY > 0.25) bits |= IN_DOWN;
    if (steerY < -0.25) bits |= IN_UP;
  }

  // 8. Combat actions
  if (hero.classId === 'knight') {
    if (nearestBoss && dangerUrgency > 0.55 && hero.energy > 30) {
      bits |= IN_SECONDARY; // Raise Aegis Shield!
      needDash = false;
    } else if (!revivingNow && nearestBoss && Math.hypot(aimTargetX - hero.x, aimTargetY - hero.y) < nearestBoss.radius + 118) {
      bits |= IN_PRIMARY;
    } else if (nearMinion && Math.hypot(nearMinion.x - hero.x, nearMinion.y - hero.y) < 120) {
      bits |= IN_PRIMARY;
    }
    if (hero.ultCharge >= 100 && nearestBoss && Math.hypot(nearestBoss.x - hero.x, nearestBoss.y - hero.y) < 190) {
      bits |= IN_ULT;
    }
  } else if (hero.classId === 'mage') {
    if (!revivingNow && (nearestBoss || nearMinion)) {
      bits |= IN_PRIMARY;
      if (hero.secondaryCd <= 0 && nearestBoss && Math.hypot(aimTargetX - hero.x, aimTargetY - hero.y) < 480) {
        bits |= IN_SECONDARY;
      }
    }
    if (hero.ultCharge >= 100 && nearestBoss && !nearestBoss.dashActive) {
      bits |= IN_ULT;
    }
  } else if (hero.classId === 'ranger') {
    if (!revivingNow && (nearestBoss || nearMinion)) {
      bits |= IN_PRIMARY;
      if (hero.secondaryCd <= 0 && nearestBoss && Math.hypot(aimTargetX - hero.x, aimTargetY - hero.y) < 520) {
        bits |= IN_SECONDARY;
      }
    }
    if (hero.ultCharge >= 100 && nearestBoss && !nearestBoss.dashActive) {
      bits |= IN_ULT;
    }
  } else if (hero.classId === 'healer') {
    if (!revivingNow && (nearestBoss || nearMinion)) bits |= IN_PRIMARY;
    if (hero.secondaryCd <= 0) {
      const wounded = livingAllies.filter((h) => h.hp < h.maxHp * 0.78).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (wounded) {
        aimTargetX = wounded.x;
        aimTargetY = wounded.y;
        bits |= IN_SECONDARY;
      }
    }
  }

  // Trigger dash when escaping urgent telegraphs
  if (needDash && hero.dashCharges > 0 && hero.aiDodgeCd <= 0 && mag > 0.1) {
    bits |= IN_DASH;
    hero.aiDodgeCd = 0.7;
  }

  return {
    bits,
    aimAngle,
    aimX: clamp(aimTargetX, ARENA_PAD, ARENA_W - ARENA_PAD),
    aimY: clamp(aimTargetY, ARENA_PAD, ARENA_H - ARENA_PAD)
  };
}
