import {
  AMMO_COST,
  IN_DOWN,
  IN_FIRE,
  IN_GRENADE,
  IN_INTERACT,
  IN_LEFT,
  IN_RELOAD,
  IN_RIGHT,
  IN_UP,
  MAX_UPGRADE_TIER,
  MED_COST,
  getPerkUpgradeCost,
  getTurretUpgradeCost,
  segmentHitsWall,
  type ArenaLayout,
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
  perkJugg: number;
  perkSpeed: number;
  perkCrit: number;
  perkGreed: number;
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
  buyPerkCrit?: boolean;
  buyPerkGreed?: boolean;
}

const BUY_PRIORITY: WeaponId[] = ['rifle', 'shotgun', 'railgun', 'plasma', 'minigun'];

function isInsideCompound(layout: ArenaLayout, x: number, y: number, margin = 12): boolean {
  return (
    x > layout.compoundLeft + margin &&
    x < layout.compoundRight - margin &&
    y > layout.compoundTop + margin &&
    y < layout.compoundBottom - margin
  );
}

/**
 * Gate-aware indoor <-> outdoor pathfinder for AI squadmates on ANY arena scale!
 */
function routeBotWaypoint(
  layout: ArenaLayout,
  bx: number,
  by: number,
  tx: number,
  ty: number
): { x: number; y: number } {
  if (!segmentHitsWall(bx, by, tx, ty, layout.walls)) {
    return { x: tx, y: ty };
  }

  const botIn = isInsideCompound(layout, bx, by, layout.wallThick * 0.5 + 10);
  const tgtIn = isInsideCompound(layout, tx, ty, layout.wallThick * 0.5 + 10);

  if (botIn !== tgtIn) {
    let bestGate = layout.gates[0];
    let bestDist = Infinity;
    for (const g of layout.gates) {
      const gx = g.x + g.w * 0.5;
      const gy = g.y + g.h * 0.5;
      const d = Math.hypot(gx - bx, gy - by) + Math.hypot(tx - gx, ty - gy);
      if (d < bestDist) {
        bestDist = d;
        bestGate = g;
      }
    }

    const aligned = bestGate.horizontal
      ? Math.abs(bx - bestGate.entryX) <= layout.gateHalfSpan - 26
      : Math.abs(by - bestGate.entryY) <= layout.gateHalfSpan - 26;

    if (botIn) {
      if (!aligned) return { x: bestGate.entryX, y: bestGate.entryY };
      return { x: bestGate.approachX, y: bestGate.approachY };
    } else {
      const isLeft = bx < layout.compoundLeft - layout.wallThick * 0.5;
      const isRight = bx > layout.compoundRight + layout.wallThick * 0.5;
      const isTop = by < layout.compoundTop - layout.wallThick * 0.5;
      const isBottom = by > layout.compoundBottom + layout.wallThick * 0.5;

      if (bestGate.id === 'north' && !isTop) {
        return bx < layout.arenaW * 0.5 ? layout.outerCorners.nw : layout.outerCorners.ne;
      }
      if (bestGate.id === 'south' && !isBottom) {
        return bx < layout.arenaW * 0.5 ? layout.outerCorners.sw : layout.outerCorners.se;
      }
      if (bestGate.id === 'west' && !isLeft) {
        return by < layout.arenaH * 0.5 ? layout.outerCorners.nw : layout.outerCorners.sw;
      }
      if (bestGate.id === 'east' && !isRight) {
        return by < layout.arenaH * 0.5 ? layout.outerCorners.ne : layout.outerCorners.se;
      }

      if (!aligned) return { x: bestGate.approachX, y: bestGate.approachY };
      return { x: bestGate.entryX, y: bestGate.entryY };
    }
  }

  if (!botIn && !tgtIn) {
    const corners = [
      layout.outerCorners.nw,
      layout.outerCorners.ne,
      layout.outerCorners.sw,
      layout.outerCorners.se
    ];
    let bestC: { x: number; y: number } = corners[0];
    let bestD = Infinity;
    for (const c of corners) {
      if (segmentHitsWall(bx, by, c.x, c.y, layout.walls)) continue;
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
  layout: ArenaLayout,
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

  // 2. Smart economy decisions across 20-tier upgrades, perks & watchtowers
  if (!bot.downed) {
    if (bot.hp < bot.maxHp * 0.45 && bot.cash >= MED_COST + 20) {
      decision.buyMed = true;
    } else if (bot.weap !== 'pistol' && bot.reserve <= 10 && bot.cash >= AMMO_COST + 20) {
      decision.buyAmmo = true;
    } else {
      // Acquire core weapons first
      for (const w of BUY_PRIORITY) {
        if (!bot.owned.has(w) && bot.cash >= WEAPON_DEFS[w].cost + 80) {
          decision.buyWeapon = w;
          break;
        }
      }
      // Upgrade perks up to Lv 20 smoothly as cash scales
      const juggCost = getPerkUpgradeCost('jugg', bot.perkJugg);
      const speedCost = getPerkUpgradeCost('speed', bot.perkSpeed);
      const critCost = getPerkUpgradeCost('crit', bot.perkCrit);
      const greedCost = getPerkUpgradeCost('greed', bot.perkGreed);

      if (!decision.buyWeapon && bot.owned.size >= 2) {
        if (bot.perkJugg < MAX_UPGRADE_TIER && bot.perkJugg <= bot.perkSpeed + 1 && bot.cash >= juggCost + 140) {
          decision.buyPerkJugg = true;
        } else if (bot.perkSpeed < MAX_UPGRADE_TIER && bot.perkSpeed <= bot.perkCrit && bot.cash >= speedCost + 140) {
          decision.buyPerkSpeed = true;
        } else if (bot.perkCrit < MAX_UPGRADE_TIER && bot.perkCrit <= bot.perkGreed && bot.cash >= critCost + 140) {
          decision.buyPerkCrit = true;
        } else if (bot.perkGreed < MAX_UPGRADE_TIER && bot.cash >= greedCost + 160) {
          decision.buyPerkGreed = true;
        }
      }

      if (!decision.buyWeapon && !decision.buyPerkJugg && !decision.buyPerkSpeed && !decision.buyPerkCrit && !decision.buyPerkGreed && bot.weap !== 'pistol') {
        const curLvl = bot.lvls[bot.weap] || 1;
        if (curLvl < MAX_UPGRADE_TIER && bot.cash >= getWeaponUpgradeCost(bot.weap, curLvl) + 180) {
          decision.upgradeWeapon = bot.weap;
        }
      }

      if (!decision.buyWeapon && !decision.upgradeWeapon && turretsEnabled) {
        const nearbyPad = turrets.find(
          (t) =>
            t.level < MAX_UPGRADE_TIER &&
            Math.hypot(t.x - bot.x, t.y - bot.y) < 92 &&
            bot.cash >= getTurretUpgradeCost(t.level) + 120
        );
        if (nearbyPad) {
          decision.deployTurretPad = nearbyPad.id;
        }
      }
    }
  }

  // 3. Evaluate zombie threats
  const weapIsBeam = WEAPON_DEFS[bot.weap]?.isBeam ?? false;
  let bestShootZ: AiZombieView | null = null;
  let bestShootScore = Infinity;
  let nearestAnyZ: AiZombieView | null = null;
  let nearestAnyDist = Infinity;
  let zombiesInsideCount = 0;

  for (let i = 0; i < zombies.length; i++) {
    const z = zombies[i];
    if (isInsideCompound(layout, z.x, z.y, 10)) zombiesInsideCount++;
    const d = Math.hypot(z.x - bot.x, z.y - bot.y);
    if (d < nearestAnyDist) {
      nearestAnyDist = d;
      nearestAnyZ = z;
    }
    const blocked = !weapIsBeam && segmentHitsWall(bot.x, bot.y, z.x, z.y, layout.walls);
    if (blocked) continue;
    const priorityMul =
      z.k === 'exploder' ? 0.65 : z.k === 'charger' ? 0.76 : z.k === 'juggernaut' ? 0.84 : 1;
    const score = d * priorityMul;
    if (score < bestShootScore) {
      bestShootScore = score;
      bestShootZ = z;
    }
  }

  // 4. High-level tactical objective (freely operates both INSIDE & OUTSIDE compound!)
  let desiredX = layout.arenaW * 0.5;
  let desiredY = layout.arenaH * 0.5;
  let wantsInteract = false;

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

  let bestPickup: AiPickupView | null = null;
  let bestPickupDist = 520 * layout.scale;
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
    if (bestPickup && (!bestShootZ || bestShootScore > 140)) {
      desiredX = bestPickup.x;
      desiredY = bestPickup.y;
    } else {
      let urgentGate: AiGateView | null = null;
      let lowestRatio = 0.52;
      for (const g of gates) {
        const ratio = g.hp / Math.max(1, g.maxHp);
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
      } else if (turretsEnabled && bot.cash >= getTurretUpgradeCost(0) + 120 && (!bestShootZ || bestShootScore > 220)) {
        const emptyPad = turrets.find((t) => t.level === 0);
        if (emptyPad) {
          desiredX = emptyPad.x;
          desiredY = emptyPad.y;
        }
      } else if (bot.hp < bot.maxHp * 0.42 && !isInsideCompound(layout, bot.x, bot.y)) {
        desiredX = layout.arenaW * 0.5;
        desiredY = layout.arenaH * 0.5;
      } else if (bestShootZ) {
        const actualDist = Math.hypot(bestShootZ.x - bot.x, bestShootZ.y - bot.y);
        const desiredRange = bestShootZ.k === 'exploder' ? 245 : 205;
        if (actualDist < desiredRange) {
          const awayAng = Math.atan2(bot.y - bestShootZ.y, bot.x - bestShootZ.x);
          desiredX = Math.max(70, Math.min(layout.arenaW - 70, bot.x + Math.cos(awayAng) * 160));
          desiredY = Math.max(70, Math.min(layout.arenaH - 70, bot.y + Math.sin(awayAng) * 160));
        } else if (actualDist > 360) {
          desiredX = bestShootZ.x;
          desiredY = bestShootZ.y;
        } else {
          const strafeAng =
            Math.atan2(bestShootZ.y - bot.y, bestShootZ.x - bot.x) + (botIndex % 2 === 0 ? 1.2 : -1.2);
          desiredX = Math.max(70, Math.min(layout.arenaW - 70, bot.x + Math.cos(strafeAng) * 110));
          desiredY = Math.max(70, Math.min(layout.arenaH - 70, bot.y + Math.sin(strafeAng) * 110));
        }
      } else if (nearestAnyZ) {
        const sallyAllowed = botIndex % 2 === 0 || zombies.length <= 8 || nearestAnyDist < 580 * layout.scale;
        if (sallyAllowed) {
          const angToZ = Math.atan2(nearestAnyZ.y - layout.arenaH * 0.5, nearestAnyZ.x - layout.arenaW * 0.5);
          desiredX = Math.max(85, Math.min(layout.arenaW - 85, nearestAnyZ.x - Math.cos(angToZ) * 160));
          desiredY = Math.max(85, Math.min(layout.arenaH - 85, nearestAnyZ.y - Math.sin(angToZ) * 160));
        } else {
          let gateDef = layout.gates[0];
          let bestGateD = Infinity;
          for (const g of layout.gates) {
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
        const g = layout.gates[(botIndex + Math.floor(timeSec / 8)) % layout.gates.length];
        desiredX = botIndex % 2 === 0 ? g.approachX : g.repairX;
        desiredY = botIndex % 2 === 0 ? g.approachY : g.repairY;
      }
    }
  }

  desiredX = Math.max(58, Math.min(layout.arenaW - 58, desiredX));
  desiredY = Math.max(58, Math.min(layout.arenaH - 58, desiredY));

  const stepGoal = routeBotWaypoint(layout, bot.x, bot.y, desiredX, desiredY);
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

  let aimAngle = 0;
  let aimX = bot.x + 120;
  let aimY = bot.y;

  let fragTarget: AiZombieView | null = null;
  if (!bot.downed && bot.frags > 0 && zombies.length >= 4) {
    for (let i = 0; i < zombies.length; i += 2) {
      const z = zombies[i];
      const dist = Math.hypot(z.x - bot.x, z.y - bot.y);
      if (dist < 140 || dist > 420) continue;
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
    if (!wantsInteract && d < 780 * Math.max(1, layout.scale * 0.9)) {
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
