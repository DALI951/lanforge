import { bfsNextWaypoint } from './maze';
import {
  hasLineOfSight,
  segmentHitsCircle,
  traceBounceBeam,
  wrapAngle
} from './physics';
import {
  EMP_RADIUS,
  MINE_TRIGGER_RADIUS,
  TANK_RADIUS,
  type CrateEntity,
  type MazeData,
  type MineEntity,
  type PlayerInputState,
  type ProjectileEntity,
  type RoundZoneState,
  type TankEntity
} from './types';

export interface BotMemory {
  lastX: number;
  lastY: number;
  stuckTimer: number;
  wiggleTimer: number;
  wiggleAngle: number;
  rethinkTimer: number;
  goalX: number;
  goalY: number;
  aimWobble: number;
  fireCooldown: number;
  cachedBankAngle: number | null;
  bankEvalTimer: number;
}

export function createBotMemory(x: number, y: number): BotMemory {
  return {
    lastX: x,
    lastY: y,
    stuckTimer: 0,
    wiggleTimer: 0,
    wiggleAngle: 0,
    rethinkTimer: Math.random() * 0.25,
    goalX: x,
    goalY: y,
    aimWobble: (Math.random() - 0.5) * 0.14,
    fireCooldown: 0.35 + Math.random() * 0.4,
    cachedBankAngle: null,
    bankEvalTimer: Math.random() * 0.2
  };
}

function isHostile(me: TankEntity, other: TankEntity): boolean {
  if (me.id === other.id) return false;
  if (me.team !== 'FFA' && me.team === other.team) return false;
  return true;
}

/**
 * Evaluate candidate shot angle for friendly-fire/self-ricochet safety and
 * check whether any bounce segment clips a hostile tank.
 */
function findBankShotAngle(
  maze: MazeData,
  bot: TankEntity,
  target: TankEntity,
  maxBounces: number,
  tanks: TankEntity[]
): number | null {
  const candidates = 28;
  const searchBounces = Math.min(2, Math.max(1, maxBounces));
  let bestAngle: number | null = null;
  let bestPathLen = Infinity;

  for (let i = 0; i < candidates; i++) {
    const angle = (i / candidates) * Math.PI * 2;
    const muzzleX = bot.x + Math.cos(angle) * (TANK_RADIUS + 8);
    const muzzleY = bot.y + Math.sin(angle) * (TANK_RADIUS + 8);
    const pts = traceBounceBeam(maze, muzzleX, muzzleY, angle, searchBounces, 780);
    if (pts.length < 3) continue; // Only test actual bank shots (bounce >= 1)

    let totalLen = 0;
    let hitsSelfOrAlly = false;
    let hitsTargetAt = -1;

    for (let s = 0; s < pts.length - 1; s++) {
      const a = pts[s];
      const b = pts[s + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);

      // Avoid self-kill on bounce >= 1
      if (s >= 1 && segmentHitsCircle(a.x, a.y, b.x, b.y, bot.x, bot.y, TANK_RADIUS + 14)) {
        hitsSelfOrAlly = true;
        break;
      }

      // Check teammates
      for (const t of tanks) {
        if (!t.alive || t.id === bot.id) continue;
        if (!isHostile(bot, t) && segmentHitsCircle(a.x, a.y, b.x, b.y, t.x, t.y, TANK_RADIUS + 8)) {
          hitsSelfOrAlly = true;
          break;
        }
      }
      if (hitsSelfOrAlly) break;

      if (segmentHitsCircle(a.x, a.y, b.x, b.y, target.x, target.y, TANK_RADIUS + 10)) {
        hitsTargetAt = totalLen + Math.hypot(target.x - a.x, target.y - a.y);
        break;
      }
      totalLen += segLen;
    }

    if (!hitsSelfOrAlly && hitsTargetAt > 0 && hitsTargetAt < bestPathLen) {
      bestPathLen = hitsTargetAt;
      bestAngle = angle;
    }
  }

  return bestAngle;
}

export function computeBotInput(
  mem: BotMemory,
  bot: TankEntity,
  dt: number,
  maze: MazeData,
  tanks: TankEntity[],
  projectiles: ProjectileEntity[],
  mines: MineEntity[],
  crates: CrateEntity[],
  zone: RoundZoneState,
  maxBounces: number,
  skillLevel = 1 // 1 = standard, 1.35 = Gauntlet later waves
): PlayerInputState {
  mem.fireCooldown = Math.max(0, mem.fireCooldown - dt);
  mem.rethinkTimer -= dt;
  mem.bankEvalTimer -= dt;
  mem.stuckTimer += dt;

  if (mem.stuckTimer > 0.45) {
    const moved = Math.hypot(bot.x - mem.lastX, bot.y - mem.lastY);
    if (moved < 10 && !bot.activeRcId) {
      mem.wiggleTimer = 0.42;
      mem.wiggleAngle = Math.atan2(bot.y - mem.lastY, bot.x - mem.lastX) + Math.PI * (0.55 + Math.random() * 0.6);
    }
    mem.lastX = bot.x;
    mem.lastY = bot.y;
    mem.stuckTimer = 0;
  }

  // Locate nearest living hostile tank
  let nearestEnemy: TankEntity | null = null;
  let nearestEnemyDist = Infinity;
  for (const t of tanks) {
    if (!t.alive || !isHostile(bot, t)) continue;
    const d = Math.hypot(t.x - bot.x, t.y - bot.y);
    if (d < nearestEnemyDist) {
      nearestEnemyDist = d;
      nearestEnemy = t;
    }
  }

  // If guiding an RC shell, steer it straight toward nearest enemy!
  if (bot.activeRcId !== null && nearestEnemy) {
    const rc = projectiles.find((p) => p.id === bot.activeRcId);
    if (rc) {
      const aimAngle = Math.atan2(nearestEnemy.y - rc.y, nearestEnemy.x - rc.x);
      return {
        seq: bot.inputSeq + 1,
        mvx: 0,
        mvy: 0,
        aimAngle,
        fire: Math.hypot(nearestEnemy.x - rc.x, nearestEnemy.y - rc.y) < 34,
        dash: false,
        driveStyle: 'direct'
      };
    }
  }

  let steerX = 0;
  let steerY = 0;
  let wantDash = false;

  // 1) Danger evasion: dodge incoming projectiles heading toward us
  let imminentThreatDist = Infinity;
  for (const p of projectiles) {
    const selfSafe = p.ownerId === bot.id && p.bounces === 0 && p.kind !== 'rc';
    const allySafe = p.ownerTeam !== 'FFA' && p.ownerTeam === bot.team && p.ownerId !== bot.id;
    if (selfSafe || allySafe) continue;

    const dx = bot.x - p.x;
    const dy = bot.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 175 || dist < 1) continue;

    const speed = Math.hypot(p.vx, p.vy);
    if (speed < 10) continue;
    const approaching = (dx * p.vx + dy * p.vy) / (dist * speed);
    if (approaching > 0.35) {
      // Push perpendicular away from shell flight line
      const cross = p.vx * dy - p.vy * dx;
      const side = cross >= 0 ? 1 : -1;
      const weight = ((175 - dist) / 175) * 3.1;
      steerX += (-p.vy / speed) * side * weight;
      steerY += (p.vx / speed) * side * weight;
      if (dist < imminentThreatDist) imminentThreatDist = dist;
    }
  }

  if (imminentThreatDist < 76 && bot.dashCooldown <= 0) {
    wantDash = true;
  }

  // 2) Repel from armed enemy mines
  for (const m of mines) {
    if (!m.armed) continue;
    if (m.ownerTeam !== 'FFA' && m.ownerTeam === bot.team && m.ownerId !== bot.id) continue;
    const dx = bot.x - m.x;
    const dy = bot.y - m.y;
    const dist = Math.hypot(dx, dy);
    if (dist < MINE_TRIGGER_RADIUS + 56 && dist > 1) {
      const w = ((MINE_TRIGGER_RADIUS + 56 - dist) / 60) * 2.4;
      steerX += (dx / dist) * w;
      steerY += (dy / dist) * w;
    }
  }

  // 3) Sudden-death zone safety pull
  if (zone.active) {
    const pad = 54;
    if (bot.x < zone.minX + pad) steerX += 2.6;
    if (bot.x > zone.maxX - pad) steerX -= 2.6;
    if (bot.y < zone.minY + pad) steerY += 2.6;
    if (bot.y > zone.maxY - pad) steerY -= 2.6;
  }

  // 4) Pick macro navigation target (crate when unarmed & close, otherwise hostile tank)
  if (mem.rethinkTimer <= 0) {
    mem.rethinkTimer = 0.24 + Math.random() * 0.16;
    let targetX = maze.width * 0.5;
    let targetY = maze.height * 0.5;

    let bestCrate: CrateEntity | null = null;
    let bestCrateDist = 310;
    if (bot.weapon === 'standard' && crates.length > 0) {
      for (const c of crates) {
        if (zone.active && (c.x < zone.minX + 32 || c.x > zone.maxX - 32 || c.y < zone.minY + 32 || c.y > zone.maxY - 32)) {
          continue;
        }
        const d = Math.hypot(c.x - bot.x, c.y - bot.y);
        if (d < bestCrateDist) {
          bestCrateDist = d;
          bestCrate = c;
        }
      }
    }

    if (bestCrate) {
      targetX = bestCrate.x;
      targetY = bestCrate.y;
    } else if (nearestEnemy) {
      targetX = nearestEnemy.x;
      targetY = nearestEnemy.y;
    }

    const wp = bfsNextWaypoint(maze, bot.x, bot.y, targetX, targetY);
    if (wp) {
      mem.goalX = wp.x;
      mem.goalY = wp.y;
    } else {
      mem.goalX = targetX;
      mem.goalY = targetY;
    }

    // Gentle aim wobble refreshes periodically so bots feel human
    const wobbleAmp = Math.max(0.03, 0.14 / skillLevel);
    mem.aimWobble = (Math.random() - 0.5) * wobbleAmp;
  }

  // Follow waypoint unless dodging or keeping sweet-spot combat distance
  const gdx = mem.goalX - bot.x;
  const gdy = mem.goalY - bot.y;
  const gDist = Math.hypot(gdx, gdy);
  const directLos = nearestEnemy
    ? hasLineOfSight(maze, bot.x, bot.y, nearestEnemy.x, nearestEnemy.y)
    : false;

  if (mem.wiggleTimer > 0) {
    mem.wiggleTimer -= dt;
    steerX += Math.cos(mem.wiggleAngle) * 1.4;
    steerY += Math.sin(mem.wiggleAngle) * 1.4;
  } else if (nearestEnemy && directLos && nearestEnemyDist < 185) {
    // Strafe around target at medium distance instead of face-hugging
    const tx = (nearestEnemy.x - bot.x) / Math.max(1, nearestEnemyDist);
    const ty = (nearestEnemy.y - bot.y) / Math.max(1, nearestEnemyDist);
    const strafeSign = (bot.id.charCodeAt(bot.id.length - 1) & 1) === 0 ? 1 : -1;
    steerX += -ty * strafeSign * 0.9 - tx * 0.45;
    steerY += tx * strafeSign * 0.9 - ty * 0.45;
  } else if (gDist > 8) {
    steerX += (gdx / gDist) * 1.15;
    steerY += (gdy / gDist) * 1.15;
  }

  // Normalize move vector
  const sm = Math.hypot(steerX, steerY);
  const mvx = sm > 0.15 ? steerX / Math.max(1, sm) : 0;
  const mvy = sm > 0.15 ? steerY / Math.max(1, sm) : 0;

  // 5) Aiming & Firing intelligence
  let aimAngle = bot.turretAngle;
  let fire = false;

  if (nearestEnemy) {
    const enemyAngle = Math.atan2(nearestEnemy.y - bot.y, nearestEnemy.x - bot.x);

    if (bot.weapon === 'emp' && (nearestEnemyDist < EMP_RADIUS * 0.78 || imminentThreatDist < 90)) {
      fire = mem.fireCooldown <= 0;
      aimAngle = enemyAngle;
    } else if (bot.weapon === 'mine' && nearestEnemyDist < 145) {
      fire = mem.fireCooldown <= 0;
      aimAngle = enemyAngle;
    } else if (directLos) {
      // Subtle target lead for faster kills at mid-range
      const leadTime = Math.min(0.32, nearestEnemyDist / 460);
      const lx = nearestEnemy.x + nearestEnemy.vx * leadTime;
      const ly = nearestEnemy.y + nearestEnemy.vy * leadTime;
      aimAngle = Math.atan2(ly - bot.y, lx - bot.x) + mem.aimWobble;
      const aligned = Math.abs(wrapAngle(aimAngle - bot.turretAngle)) < 0.24;
      if (aligned && mem.fireCooldown <= 0 && nearestEnemyDist > TANK_RADIUS * 1.9) {
        fire = true;
      }
    } else {
      // Try 1-bounce bank shot around the steel corner (throttled ~4Hz per bot to save CPU!)
      if (mem.bankEvalTimer <= 0) {
        mem.bankEvalTimer = 0.22 + Math.random() * 0.12;
        mem.cachedBankAngle = findBankShotAngle(maze, bot, nearestEnemy, maxBounces, tanks);
      }
      const bank = mem.cachedBankAngle;
      if (bank !== null) {
        aimAngle = bank + mem.aimWobble * 0.55;
        if (Math.abs(wrapAngle(aimAngle - bot.turretAngle)) < 0.22 && mem.fireCooldown <= 0) {
          fire = true;
        }
      } else {
        aimAngle = Math.atan2(mem.goalY - bot.y, mem.goalX - bot.x);
      }
    }
  }

  if (fire) {
    mem.fireCooldown = bot.weapon === 'rail'
      ? Math.max(0.55, 0.95 / skillLevel)
      : Math.max(0.42, (0.78 + Math.random() * 0.36) / skillLevel);
  }

  return {
    seq: bot.inputSeq + 1,
    mvx,
    mvy,
    aimAngle,
    fire,
    dash: wantDash,
    driveStyle: 'direct'
  };
}
