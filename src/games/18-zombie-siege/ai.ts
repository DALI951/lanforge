import {
  ARENA_H,
  ARENA_W,
  COMPOUND_BOTTOM,
  COMPOUND_LEFT,
  COMPOUND_RIGHT,
  COMPOUND_TOP,
  GATE_DEFS,
  IN_FIRE,
  IN_INTERACT,
  IN_LEFT,
  IN_RELOAD,
  IN_RIGHT,
  IN_UP,
  IN_DOWN,
  TURRET_COSTS,
  TURRET_PADS,
  type PlayerInput,
  type WeaponId
} from './types';
import { WEAPON_DEFS } from './weapons';

export interface AiPlayerView {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  dead: boolean;
  cash: number;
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

export interface AiDecision {
  input: PlayerInput;
  buyWeapon?: WeaponId;
  upgradeWeapon?: WeaponId;
  switchWeapon?: WeaponId;
  deployTurretPad?: number;
  buyAmmo?: boolean;
  buyMed?: boolean;
}

const BUY_PRIORITY: WeaponId[] = ['rifle', 'shotgun', 'railgun', 'plasma'];

export function computeBotDecision(
  bot: AiPlayerView,
  botIndex: number,
  allPlayers: AiPlayerView[],
  zombies: AiZombieView[],
  gates: AiGateView[],
  turrets: AiTurretView[],
  turretsEnabled: boolean,
  timeSec: number
): AiDecision {
  const decision: AiDecision = {
    input: { bits: 0, aimAngle: 0, aimX: bot.x + 100, aimY: bot.y }
  };

  if (bot.dead) return decision;

  // 1. Choose best owned weapon with ammo (or pistol fallback)
  let bestWeap: WeaponId = 'pistol';
  const order: WeaponId[] = ['plasma', 'railgun', 'rifle', 'shotgun', 'pistol'];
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

  // 2. Smart economy decisions (throttled naturally by cash thresholds)
  if (!bot.downed) {
    if (bot.hp < bot.maxHp * 0.45 && bot.cash >= 140) {
      decision.buyMed = true;
    } else if (bot.weap !== 'pistol' && bot.reserve <= 8 && bot.cash >= 100) {
      decision.buyAmmo = true;
    } else {
      // Buy new weapons or deploy turrets
      for (const w of BUY_PRIORITY) {
        if (!bot.owned.has(w) && bot.cash >= WEAPON_DEFS[w].cost + 80) {
          decision.buyWeapon = w;
          break;
        }
      }
      if (!decision.buyWeapon && turretsEnabled && bot.cash >= TURRET_COSTS[0] + 100) {
        const emptyPad = turrets.find((t) => t.level === 0);
        if (emptyPad) {
          const distToPad = Math.hypot(emptyPad.x - bot.x, emptyPad.y - bot.y);
          if (distToPad < 95) {
            decision.deployTurretPad = emptyPad.id;
          }
        }
      }
    }
  }

  // 3. Find nearest zombie threat
  let nearestZ: AiZombieView | null = null;
  let nearestDist = Infinity;
  for (let i = 0; i < zombies.length; i++) {
    const z = zombies[i];
    const d = Math.hypot(z.x - bot.x, z.y - bot.y);
    // Prioritize bosses & exploders slightly
    const score = z.k === 'exploder' ? d * 0.72 : z.k === 'juggernaut' ? d * 0.85 : d;
    if (score < nearestDist) {
      nearestDist = score;
      nearestZ = z;
    }
  }

  // 4. Determine movement target
  let moveX = ARENA_W * 0.5;
  let moveY = ARENA_H * 0.5;
  let wantsInteract = false;

  // Priority A: Revive downed teammate!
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

  if (downedAlly) {
    moveX = downedAlly.x;
    moveY = downedAlly.y;
    if (downedDist < 68) {
      wantsInteract = true;
    }
  } else if (!bot.downed) {
    // Priority B: Repair critically damaged gate if no zombie is right on top of us
    let urgentGate: AiGateView | null = null;
    let lowestRatio = 0.55;
    for (const g of gates) {
      const ratio = g.hp / g.maxHp;
      if (ratio < lowestRatio) {
        lowestRatio = ratio;
        urgentGate = g;
      }
    }

    if (urgentGate && (!nearestZ || nearestDist > 155)) {
      moveX = urgentGate.repairX;
      moveY = urgentGate.repairY;
      if (Math.hypot(urgentGate.repairX - bot.x, urgentGate.repairY - bot.y) < 68) {
        wantsInteract = true;
      }
    } else if (turretsEnabled && bot.cash >= TURRET_COSTS[0] + 100 && (!nearestZ || nearestDist > 210)) {
      const emptyPad = turrets.find((t) => t.level === 0);
      if (emptyPad) {
        const padDef = TURRET_PADS[emptyPad.id];
        moveX = padDef.x;
        moveY = padDef.y;
      }
    } else if (nearestZ) {
      const actualDist = Math.hypot(nearestZ.x - bot.x, nearestZ.y - bot.y);
      const desiredRange = nearestZ.k === 'exploder' ? 230 : 195;
      if (actualDist < desiredRange) {
        // Kite backward toward compound center
        const awayAng = Math.atan2(bot.y - nearestZ.y, bot.x - nearestZ.x);
        moveX = bot.x + Math.cos(awayAng) * 140;
        moveY = bot.y + Math.sin(awayAng) * 140;
      } else {
        // Hold tactical courtyard post near the gate facing the zombie
        const angle = (botIndex * 1.9) + Math.sin(timeSec * 0.45 + botIndex) * 0.55;
        moveX = ARENA_W * 0.5 + Math.cos(angle) * 185;
        moveY = ARENA_H * 0.5 + Math.sin(angle) * 135;
      }
    } else {
      // Patrol courtyard between waves
      const g = GATE_DEFS[botIndex % GATE_DEFS.length];
      moveX = g.repairX;
      moveY = g.repairY;
    }
  }

  // Clamp movement target inside compound courtyard so bots don't get trapped outside
  moveX = Math.max(COMPOUND_LEFT + 55, Math.min(COMPOUND_RIGHT - 55, moveX));
  moveY = Math.max(COMPOUND_TOP + 55, Math.min(COMPOUND_BOTTOM - 55, moveY));

  const dx = moveX - bot.x;
  const dy = moveY - bot.y;
  let bits = 0;
  if (Math.hypot(dx, dy) > 18) {
    if (dx < -12) bits |= IN_LEFT;
    if (dx > 12) bits |= IN_RIGHT;
    if (dy < -12) bits |= IN_UP;
    if (dy > 12) bits |= IN_DOWN;
  }

  if (wantsInteract) bits |= IN_INTERACT;

  // 5. Aim & fire at nearest zombie
  let aimAngle = 0;
  let aimX = bot.x + 120;
  let aimY = bot.y;
  if (nearestZ) {
    const leadT = Math.min(0.25, nearestDist / 1100);
    aimX = nearestZ.x + nearestZ.vx * leadT;
    aimY = nearestZ.y + nearestZ.vy * leadT;
    aimAngle = Math.atan2(aimY - bot.y, aimX - bot.x);
    if (!wantsInteract && nearestDist < 680) {
      bits |= IN_FIRE;
    }
  } else if (Math.hypot(dx, dy) > 10) {
    aimAngle = Math.atan2(dy, dx);
    aimX = moveX;
    aimY = moveY;
  }

  // Reload if empty or quiet and below 40% mag
  if (bot.reloadTimer <= 0 && (bot.ammo <= 0 || (!nearestZ && bot.ammo < bot.mag * 0.45))) {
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
