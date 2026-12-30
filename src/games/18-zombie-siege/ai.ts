import {
  ARENA_H,
  ARENA_W,
  COMPOUND_BOTTOM,
  COMPOUND_LEFT,
  COMPOUND_RIGHT,
  COMPOUND_TOP,
  GATE_DEFS,
  GATE_HALF_SPAN,
  IN_DOWN,
  IN_FIRE,
  IN_GRENADE,
  IN_INTERACT,
  IN_LEFT,
  IN_RELOAD,
  IN_RIGHT,
  IN_UP,
  JUGG_PERK_COST,
  OUTER_CORNERS,
  SPEED_PERK_COST,
  TURRET_COSTS,
  TURRET_PADS,
  WALL_THICK,
  segmentHitsWall,
  type PlayerInput,
  type WeaponId
} from './types';
import { WEAPON_DEFS, getWeaponUpgradeCost } from './weapons';

export interface AiPlayerView {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  dead: boolean;
  cash: number;
  frags: number;
  perkJugg: boolean;
  perkSpeed: boolean;
  weap: WeaponId;
  owned: Set<WeaponId>;
  lvls: Record<WeaponId, number>;
  ammo: number;
  mag: number;
  reserve: number;
  reloadTimer: number;
}

export interface AiZombieView {
  id: number;
  k: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
}

export interface AiGateView {
  id: string;
  hp: number;
  maxHp: number;
  repairX: number;
  repairY: number;
}

export interface AiTurretView {
  id: number;
  level: number;
  x: number;
  y: number;
  ammo: number;
  maxAmmo: number;
}

export interface AiPickupView {
  id: number;
  k: string;
  x: number;
  y: number;
}

export interface AiDecision {
  input: PlayerInput;
  buyWeapon?: WeaponId;
  upgradeWeapon?: WeaponId;
  switchWeapon?: WeaponId;
  deployTurretPad?: number;
  buyAmmo?: boolean;
  buyMed?: boolean;
  buyPerkJugg?: boolean;
  buyPerkSpeed?: boolean;
}

const BUY_PRIORITY: WeaponId[] = ['rifle', 'shotgun', 'railgun', 'plasma', 'minigun'];

function isInsideCompound(x: number, y: number, margin = 12): boolean {
  return (
    x > COMPOUND_LEFT + margin &&
    x < COMPOUND_RIGHT - margin &&
    y > COMPOUND_TOP + margin &&
    y < COMPOUND_BOTTOM - margin
  );
}

/**
 * Gate-aware indoor <-> outdoor pathfinder for AI squadmates!
 * Allows bots to freely sally OUTSIDE through any of the 4 gates to revive allies,
 * collect Supply Drops, or hunt outer zombies, and smoothly return INSIDE without getting stuck on walls.
 */
function routeBotWaypoint(
  bx: number,
  by: number,
  tx: number,
  ty: number
): { x: number; y: number } {
  // Direct move if clear of solid concrete walls!
  if (!segmentHitsWall(bx, by, tx, ty)) {
    return { x: tx, y: ty };
  }

  const botIn = isInsideCompound(bx, by, WALL_THICK * 0.5 + 10);
  const tgtIn = isInsideCompound(tx, ty, WALL_THICK * 0.5 + 10);

  // Case 1: Crossing between inside <-> outside: route cleanly through the best gate!
  if (botIn !== tgtIn) {
    let bestGate = GATE_DEFS[0];
    let bestDist = Infinity;
    for (const g of GATE_DEFS) {
      const gx = g.x + g.w * 0.5;
      const gy = g.y + g.h * 0.5;
      const d = Math.hypot(gx - bx, gy - by) + Math.hypot(tx - gx, ty - gy);
      if (d < bestDist) {
        bestDist = d;
        bestGate = g;
      }
    }

    const aligned = bestGate.horizontal
      ? Math.abs(bx - bestGate.entryX) <= GATE_HALF_SPAN - 26
      : Math.abs(by - bestGate.entryY) <= GATE_HALF_SPAN - 26;

    if (botIn) {
      // Going INSIDE -> OUTSIDE
      if (!aligned) return { x: bestGate.entryX, y: bestGate.entryY };
      return { x: bestGate.approachX, y: bestGate.approachY };
    } else {
      // Going OUTSIDE -> INSIDE (clear corners first if on another side)
      const isLeft = bx < COMPOUND_LEFT - WALL_THICK * 0.5;
      const isRight = bx > COMPOUND_RIGHT + WALL_THICK * 0.5;
      const isTop = by < COMPOUND_TOP - WALL_THICK * 0.5;
      const isBottom = by > COMPOUND_BOTTOM + WALL_THICK * 0.5;

      if (bestGate.id === 'north' && !isTop) return bx < ARENA_W * 0.5 ? OUTER_CORNERS.nw : OUTER_CORNERS.ne;
      if (bestGate.id === 'south' && !isBottom) return bx < ARENA_W * 0.5 ? OUTER_CORNERS.sw : OUTER_CORNERS.se;
      if (bestGate.id === 'west' && !isLeft) return by < ARENA_H * 0.5 ? OUTER_CORNERS.nw : OUTER_CORNERS.sw;
      if (bestGate.id === 'east' && !isRight) return by < ARENA_H * 0.5 ? OUTER_CORNERS.ne : OUTER_CORNERS.se;

      if (!aligned) return { x: bestGate.approachX, y: bestGate.approachY };
      return { x: bestGate.entryX, y: bestGate.entryY };
    }
  }

  // Case 2: Both bot and target are OUTSIDE on opposite sides -> route around nearest outer corner!
  if (!botIn && !tgtIn) {
    const corners = [OUTER_CORNERS.nw, OUTER_CORNERS.ne, OUTER_CORNERS.sw, OUTER_CORNERS.se];
    let bestC: { x: number; y: number } = corners[0];
    let bestD = Infinity;
    for (const c of corners) {
      if (segmentHitsWall(bx, by, c.x, c.y)) continue;
      const d = Math.hypot(c.x - bx, c.y - by) + Math.hypot(tx - c.x, ty - c.y);
      if (d < bestD) {
        bestD = d;
        bestC = c;
      }
    }
    return bestC;
  }

  return { x: tx, y: ty };
}

export function computeBotDecision(
  bot: AiPlayerView,
  botIndex: number,
  allPlayers: AiPlayerView[],
  zombies: AiZombieView[],
  gates: AiGateView[],
  turrets: AiTurretView[],
  pickups: AiPickupView[],
  turretsEnabled: boolean,
  timeSec: number
): AiDecision {
  const decision: AiDecision = {
    input: { bits: 0, aimAngle: 0, aimX: bot.x + 100, aimY: bot.y }
  };

  if (bot.dead) return decision;

  // 1. Choose best owned weapon with ammo
  let bestWeap: WeaponId = 'pistol';
  const order: WeaponId[] = ['minigun', 'plasma', 'railgun', 'rifle', 'shotgun', 'pistol'];
  for (const w of order) {
    if (!bot.owned.has(w)) continue;
    const def = WEAPON_DEFS[w];
    if (w === 'pistol' || def.maxReserve < 0 || bot.ammo > 0 || bot.reserve > 0) {
      bestWeap = w;
      break;
    }
  }
  if (!bot.downed && bestWeap !== bot.weap) {
    decision.switchWeapon = bestWeap;
  }

  // 2. Smart economy decisions (weapons, perks, weapon upgrades, turrets)
  if (!bot.downed) {
    if (bot.hp < bot.maxHp * 0.45 && bot.cash >= 140) {
      decision.buyMed = true;
    } else if (bot.weap !== 'pistol' && bot.reserve <= 10 && bot.cash >= 100) {
      decision.buyAmmo = true;
    } else if (!bot.perkJugg && bot.owned.size >= 2 && bot.cash >= JUGG_PERK_COST + 120) {
      decision.buyPerkJugg = true;
    } else if (!bot.perkSpeed && bot.owned.size >= 3 && bot.cash >= SPEED_PERK_COST + 120) {
      decision.buyPerkSpeed = true;
    } else {
      for (const w of BUY_PRIORITY) {
        if (!bot.owned.has(w) && bot.cash >= WEAPON_DEFS[w].cost + 80) {
          decision.buyWeapon = w;
          break;
        }
      }
      if (!decision.buyWeapon && bot.weap !== 'pistol') {
        const curLvl = bot.lvls[bot.weap] || 1;
        if (curLvl < 3 && bot.cash >= getWeaponUpgradeCost(bot.weap, curLvl) + 180) {
          decision.upgradeWeapon = bot.weap;
        }
      }
      if (!decision.buyWeapon && !decision.upgradeWeapon && turretsEnabled && bot.cash >= TURRET_COSTS[0] + 100) {
        const emptyPad = turrets.find((t) => t.level === 0);
        if (emptyPad && Math.hypot(emptyPad.x - bot.x, emptyPad.y - bot.y) < 92) {
          decision.deployTurretPad = emptyPad.id;
        }
      }
    }
  }

  // 3. Evaluate zombie threats (visible LOS targets + overall nearest)
  const weapIsBeam = WEAPON_DEFS[bot.weap]?.isBeam ?? false;
  let bestShootZ: AiZombieView | null = null;
  let bestShootScore = Infinity;
  let nearestAnyZ: AiZombieView | null = null;
  let nearestAnyDist = Infinity;
  let zombiesInsideCount = 0;

  for (let i = 0; i < zombies.length; i++) {
    const z = zombies[i];
    if (isInsideCompound(z.x, z.y, 10)) zombiesInsideCount++;
    const d = Math.hypot(z.x - bot.x, z.y - bot.y);
    if (d < nearestAnyDist) {
      nearestAnyDist = d;
      nearestAnyZ = z;
    }
    const blocked = !weapIsBeam && segmentHitsWall(bot.x, bot.y, z.x, z.y);
    if (blocked) continue;
    const priorityMul =
      z.k === 'exploder' ? 0.65 : z.k === 'charger' ? 0.76 : z.k === 'juggernaut' ? 0.84 : 1;
    const score = d * priorityMul;
    if (score < bestShootScore) {
      bestShootScore = score;
      bestShootZ = z;
    }
  }

  // 4. Determine high-level tactical objective (NOW CAN GO OUTSIDE FREELY!)
  let desiredX = ARENA_W * 0.5;
  let desiredY = ARENA_H * 0.5;
  let wantsInteract = false;

  // Priority A: Revive ANY downed teammate (inside OR outside!)
  let downedAlly: AiPlayerView | null = null;
  let downedDist = Infinity;
  if (!bot.downed) {
    for (const p of allPlayers) {
      if (p.id !== bot.id && p.downed && !p.dead) {
        const d = Math.hypot(p.x - bot.x, p.y - bot.y);
        if (d < downedDist) {
          downedDist = d;
          downedAlly = p;
        }
      }
    }
  }

  // Find nearby glowing supply drop (bots actively sprint outside to grab powerups!)
  let bestPickup: AiPickupView | null = null;
  let bestPickupDist = 480;
  if (!bot.downed && bot.hp > bot.maxHp * 0.35) {
    for (const pk of pickups) {
      const d = Math.hypot(pk.x - bot.x, pk.y - bot.y);
      if (d < bestPickupDist) {
        bestPickupDist = d;
        bestPickup = pk;
      }
    }
  }

  if (downedAlly) {
    desiredX = downedAlly.x;
    desiredY = downedAlly.y;
    if (downedDist < 76) {
      wantsInteract = true;
    }
  } else if (!bot.downed) {
    // Priority B: Grab valuable Supply Drop (even outside walls!)
    if (bestPickup && (!bestShootZ || bestShootScore > 140)) {
      desiredX = bestPickup.x;
      desiredY = bestPickup.y;
    } else {
      // Priority C: Repair critically damaged gate if compound is safe
      let urgentGate: AiGateView | null = null;
      let lowestRatio = 0.52;
      for (const g of gates) {
        const ratio = g.hp / g.maxHp;
        if (ratio < lowestRatio) {
          lowestRatio = ratio;
          urgentGate = g;
        }
      }

      if (urgentGate && zombiesInsideCount === 0 && (!bestShootZ || bestShootScore > 175)) {
        desiredX = urgentGate.repairX;
        desiredY = urgentGate.repairY;
        if (Math.hypot(urgentGate.repairX - bot.x, urgentGate.repairY - bot.y) < 76) {
          wantsInteract = true;
        }
      } else if (turretsEnabled && bot.cash >= TURRET_COSTS[0] + 100 && (!bestShootZ || bestShootScore > 220)) {
        const emptyPad = turrets.find((t) => t.level === 0);
        if (emptyPad) {
          const padDef = TURRET_PADS[emptyPad.id];
          desiredX = padDef.x;
          desiredY = padDef.y;
        }
      } else if (bot.hp < bot.maxHp * 0.42 && !isInsideCompound(bot.x, bot.y)) {
        // Low HP outside -> fall back inside compound!
        desiredX = ARENA_W * 0.5;
        desiredY = ARENA_H * 0.5;
      } else if (bestShootZ) {
        const actualDist = Math.hypot(bestShootZ.x - bot.x, bestShootZ.y - bot.y);
        const desiredRange = bestShootZ.k === 'exploder' ? 245 : 205;
        if (actualDist < desiredRange) {
          // Kite away cleanly from threat
          const awayAng = Math.atan2(bot.y - bestShootZ.y, bot.x - bestShootZ.x);
          desiredX = Math.max(70, Math.min(ARENA_W - 70, bot.x + Math.cos(awayAng) * 160));
          desiredY = Math.max(70, Math.min(ARENA_H - 70, bot.y + Math.sin(awayAng) * 160));
        } else if (actualDist > 360) {
          // Advance aggressively (even OUTSIDE!) to engage the zombie cleanly
          desiredX = bestShootZ.x;
          desiredY = bestShootZ.y;
        } else {
          // Strafe smoothly while firing
          const strafeAng = Math.atan2(bestShootZ.y - bot.y, bestShootZ.x - bot.x) + (botIndex % 2 === 0 ? 1.2 : -1.2);
          desiredX = Math.max(70, Math.min(ARENA_W - 70, bot.x + Math.cos(strafeAng) * 110));
          desiredY = Math.max(70, Math.min(ARENA_H - 70, bot.y + Math.sin(strafeAng) * 110));
        }
      } else if (nearestAnyZ) {
        // No zombie in sight -> SALLY OUTSIDE through nearest gate to hunt stragglers & clear perimeter!
        const sallyAllowed = botIndex % 2 === 0 || zombies.length <= 8 || nearestAnyDist < 520;
        if (sallyAllowed) {
          // Move to an engagement offset 210px in front of the outer zombie!
          const angToZ = Math.atan2(nearestAnyZ.y - ARENA_H * 0.5, nearestAnyZ.x - ARENA_W * 0.5);
          desiredX = Math.max(85, Math.min(ARENA_W - 85, nearestAnyZ.x - Math.cos(angToZ) * 160));
          desiredY = Math.max(85, Math.min(ARENA_H - 85, nearestAnyZ.y - Math.sin(angToZ) * 160));
        } else {
          // Hold near the gate facing the incoming horde
          let gateDef = GATE_DEFS[0];
          let bestGateD = Infinity;
          for (const g of GATE_DEFS) {
            const d = Math.hypot(g.approachX - nearestAnyZ.x, g.approachY - nearestAnyZ.y);
            if (d < bestGateD) {
              bestGateD = d;
              gateDef = g;
            }
          }
          desiredX = gateDef.approachX;
          desiredY = gateDef.approachY;
        }
      } else {
        // Patrol between gates & outer road between waves
        const g = GATE_DEFS[(botIndex + Math.floor(timeSec / 8)) % GATE_DEFS.length];
        desiredX = botIndex % 2 === 0 ? g.approachX : g.repairX;
        desiredY = botIndex % 2 === 0 ? g.approachY : g.repairY;
      }
    }
  }

  // Clamp to outer arena safely (NOT trapped inside the compound anymore!)
  desiredX = Math.max(58, Math.min(ARENA_W - 58, desiredX));
  desiredY = Math.max(58, Math.min(ARENA_H - 58, desiredY));

  // Route cleanly through compound gates when crossing indoor <-> outdoor!
  const stepGoal = routeBotWaypoint(bot.x, bot.y, desiredX, desiredY);
  const dx = stepGoal.x - bot.x;
  const dy = stepGoal.y - bot.y;

  let bits = 0;
  if (Math.hypot(dx, dy) > 16) {
    if (dx < -10) bits |= IN_LEFT;
    if (dx > 10) bits |= IN_RIGHT;
    if (dy < -10) bits |= IN_UP;
    if (dy > 10) bits |= IN_DOWN;
  }

  if (wantsInteract) bits |= IN_INTERACT;

  // 5. Aim, Fire, & Smart Frag Grenade Toss over walls at dense clusters!
  let aimAngle = 0;
  let aimX = bot.x + 120;
  let aimY = bot.y;

  // Check if bot can lob a Frag Grenade over walls at 4+ clustered zombies
  let fragTarget: AiZombieView | null = null;
  if (!bot.downed && bot.frags > 0 && zombies.length >= 4) {
    for (let i = 0; i < zombies.length; i += 2) {
      const z = zombies[i];
      const dist = Math.hypot(z.x - bot.x, z.y - bot.y);
      if (dist < 140 || dist > 390) continue;
      let cluster = 0;
      for (let j = 0; j < zombies.length; j++) {
        if (Math.hypot(zombies[j].x - z.x, zombies[j].y - z.y) <= 110) cluster++;
      }
      if (cluster >= 4) {
        fragTarget = z;
        break;
      }
    }
  }

  if (fragTarget) {
    aimX = fragTarget.x;
    aimY = fragTarget.y;
    aimAngle = Math.atan2(aimY - bot.y, aimX - bot.x);
    bits |= IN_GRENADE;
  } else if (bestShootZ) {
    const d = Math.hypot(bestShootZ.x - bot.x, bestShootZ.y - bot.y);
    const leadT = Math.min(0.24, d / 1100);
    aimX = bestShootZ.x + bestShootZ.vx * leadT;
    aimY = bestShootZ.y + bestShootZ.vy * leadT;
    aimAngle = Math.atan2(aimY - bot.y, aimX - bot.x);
    if (!wantsInteract && d < 740) {
      bits |= IN_FIRE;
    }
  } else if (Math.hypot(dx, dy) > 10) {
    aimAngle = Math.atan2(dy, dx);
    aimX = stepGoal.x;
    aimY = stepGoal.y;
  }

  if (bot.reloadTimer <= 0 && (bot.ammo <= 0 || (!bestShootZ && bot.ammo < bot.mag * 0.45))) {
    bits |= IN_RELOAD;
  }

  decision.input = {
    bits,
    aimAngle: Math.round(aimAngle * 100) / 100,
    aimX: Math.round(aimX),
    aimY: Math.round(aimY)
  };
  return decision;
}
