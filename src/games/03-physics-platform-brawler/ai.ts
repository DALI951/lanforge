import { ARENA_W, type FighterState, type PlayerInput, type WorldState } from './types';
import { WEAPON_DEFS } from './weapons';

interface BotBrainMemory {
  aimJitter: number;
  jitterTimer: number;
  jumpCooldown: number;
  thinkTimer: number;
  preferredSide: -1 | 1;
}

const memories = new Map<string, BotBrainMemory>();

function getMem(id: string): BotBrainMemory {
  let m = memories.get(id);
  if (!m) {
    m = {
      aimJitter: (Math.random() - 0.5) * 0.25,
      jitterTimer: 0.2 + Math.random() * 0.35,
      jumpCooldown: 0,
      thinkTimer: Math.random() * 0.2,
      preferredSide: Math.random() < 0.5 ? -1 : 1
    };
    memories.set(id, m);
  }
  return m;
}

export function clearBotMemories(): void {
  memories.clear();
}

export function computeBotInput(bot: FighterState, world: WorldState, dt: number): PlayerInput {
  const input: PlayerInput = {
    left: false,
    right: false,
    up: false,
    jumpPressed: false,
    down: false,
    attack: false,
    attackPressed: false,
    altPressed: false,
    pickupPressed: false,
    rollPressed: false,
    aimAngle: bot.facing === 1 ? 0 : Math.PI,
    seq: world.tick
  };

  if (!bot.alive || bot.frozenTimer > 0) return input;

  const mem = getMem(bot.id);
  mem.jumpCooldown = Math.max(0, mem.jumpCooldown - dt);
  mem.jitterTimer -= dt;
  if (mem.jitterTimer <= 0) {
    const spread = bot.isBoss ? 0.08 : 0.22;
    mem.aimJitter = (Math.random() - 0.5) * spread * 2;
    mem.jitterTimer = 0.16 + Math.random() * 0.28;
  }

  const cx = bot.x + bot.w * 0.5;
  const cy = bot.y + bot.h * 0.5;

  // Check if a solid platform exists directly beneath the bot
  const hasFloorBelow = world.platforms.some((pl) => {
    if (pl.destroyed) return false;
    return cx >= pl.x - 16 && cx <= pl.x + pl.w + 16 && pl.y >= bot.y + bot.h - 10 && pl.y <= 760;
  });

  // 1. EMERGENCY RECOVERY — highest priority if off-stage or falling low without floor
  const dangerEdge = cx < 130 || cx > ARENA_W - 130 || (!hasFloorBelow && cy > 500) || cy > 630;
  if (dangerEdge) {
    const goRight = cx < ARENA_W * 0.5;
    input.left = !goRight;
    input.right = goRight;
    input.aimAngle = goRight ? -Math.PI * 0.25 : -Math.PI * 0.75;

    if ((bot.vy > 40 || cy > 580) && bot.jumpsLeft > 0 && mem.jumpCooldown <= 0) {
      input.jumpPressed = true;
      input.up = true;
      mem.jumpCooldown = 0.28;
    }
    if (bot.wallSlide !== 0 && mem.jumpCooldown <= 0) {
      input.jumpPressed = true;
      input.up = true;
      mem.jumpCooldown = 0.22;
    }
    if (bot.weapon === 'jetpack' && bot.jetpackFuel > 0.1) {
      input.up = true;
      input.attack = true;
    } else if (bot.weapon === 'grapple' && !bot.grappleActive && cy > 460) {
      input.aimAngle = Math.atan2(280 - cy, ARENA_W * 0.5 - cx);
      input.attackPressed = true;
      input.attack = true;
    } else if (bot.weapon === 'unarmed' && bot.grappleCooldown <= 0 && !hasFloorBelow && cy > 520) {
      input.aimAngle = Math.atan2(260 - cy, ARENA_W * 0.5 - cx);
      input.altPressed = true;
    }
    return input;
  }

  // 2. Dodge incoming dangerous projectiles / black holes
  for (const pr of world.projectiles) {
    if (pr.ownerId === bot.id) continue;
    const dx = pr.x - cx;
    const dy = pr.y - cy;
    const dist = Math.hypot(dx, dy);
    if (pr.kind === 'blackhole' && pr.state === 1 && dist < 210) {
      input.left = dx > 0;
      input.right = dx < 0;
      if (bot.rollCooldown <= 0 && dist < 150) input.rollPressed = true;
      if (bot.jumpsLeft > 0 && mem.jumpCooldown <= 0) {
        input.jumpPressed = true;
        mem.jumpCooldown = 0.35;
      }
      return input;
    }
    if ((pr.kind === 'rocket' || pr.kind === 'meteor') && dist < 130 && bot.rollCooldown <= 0) {
      input.rollPressed = true;
    }
  }

  // 3. Pick nearest valid target rival
  let target: FighterState | null = null;
  let bestTargetScore = Infinity;
  for (const other of world.fighters) {
    if (other.id === bot.id || !other.alive) continue;
    if (bot.team !== 'FFA' && other.team === bot.team) continue;
    if (world.mode === 'Solo Tower' && bot.isBot && other.isBot) continue;
    const d = Math.hypot(other.x - bot.x, other.y - bot.y);
    const score = d - (other.onCrown ? 160 : 0);
    if (score < bestTargetScore) {
      bestTargetScore = score;
      target = other;
    }
  }

  // 4. Seek weapon crate if unarmed or low utility
  let desiredX = ARENA_W * 0.5;
  let desiredY = 360;
  let chasingCrate = false;

  if (bot.weapon === 'unarmed' && world.crates.length > 0) {
    let nearestCrate = null;
    let bestCrateD = 540;
    for (const c of world.crates) {
      const d = Math.hypot(c.x - cx, c.y - cy);
      if (d < bestCrateD) {
        bestCrateD = d;
        nearestCrate = c;
      }
    }
    if (nearestCrate) {
      desiredX = nearestCrate.x;
      desiredY = nearestCrate.y;
      chasingCrate = true;
      if (bestCrateD < 64) {
        input.pickupPressed = true;
      }
    }
  }

  // 5. King of the Sky crown objective
  const pursuingCrown =
    !chasingCrate && world.mode === 'King of the Sky' && world.crown.active && !bot.onCrown;
  if (pursuingCrown) {
    desiredX = world.crown.x;
    desiredY = world.crown.y;
  } else if (!chasingCrate && target) {
    const wDef = WEAPON_DEFS[bot.weapon];
    const tcx = target.x + target.w * 0.5;
    const tcy = target.y + target.h * 0.5;
    const dx = tcx - cx;
    const idealDist = wDef.isMelee ? 46 : Math.min(240, wDef.range * 0.6);
    if (Math.abs(dx) > idealDist) {
      desiredX = tcx;
    } else if (!wDef.isMelee && Math.abs(dx) < idealDist * 0.55) {
      desiredX = cx - Math.sign(dx || 1) * 140;
    } else {
      desiredX = cx;
    }
    desiredY = tcy;
  }

  // Movement steering toward desiredX/Y
  const dxMove = desiredX - cx;
  const dyMove = desiredY - cy;
  if (dxMove < -22) input.left = true;
  else if (dxMove > 22) input.right = true;

  // Avoid casually running off the edge of the stage
  if (cx < 155) { input.left = false; input.right = true; }
  if (cx > ARENA_W - 155) { input.right = false; input.left = true; }

  // Jump up when destination is higher or obstacle ahead
  if (dyMove < -72 && bot.jumpsLeft > 0 && mem.jumpCooldown <= 0) {
    input.jumpPressed = true;
    input.up = true;
    mem.jumpCooldown = 0.36;
  } else if (dyMove > 95 && bot.grounded && Math.random() < 0.08) {
    input.down = true;
  } else if (bot.grounded && !hasFloorBelow && mem.jumpCooldown <= 0) {
    input.jumpPressed = true;
    mem.jumpCooldown = 0.4;
  } else if (Math.random() < 0.008 && bot.grounded && mem.jumpCooldown <= 0) {
    input.jumpPressed = true;
    mem.jumpCooldown = 0.6;
  }

  // 6. Combat aiming & firing
  if (target) {
    const tcx = target.x + target.w * 0.5;
    const tcy = target.y + target.h * 0.5;
    const dist = Math.hypot(tcx - cx, tcy - cy);
    // Light velocity lead for ranged projectiles
    const leadT = Math.min(0.28, dist / 1400);
    const lx = tcx + target.vx * leadT;
    const ly = tcy + target.vy * leadT * 0.4;
    input.aimAngle = Math.atan2(ly - cy, lx - cx) + mem.aimJitter;

    const wDef = WEAPON_DEFS[bot.weapon];
    const inRange = dist <= wDef.range * (bot.isBoss ? 1.15 : 1.0);

    // Avoid point-blank self-blast with rockets / blackholes
    const tooCloseExplosive =
      (bot.weapon === 'rocket' || bot.weapon === 'blackhole' || bot.weapon === 'meteor') && dist < 115;

    if (inRange && !tooCloseExplosive && bot.attackCooldown <= 0) {
      if (bot.weapon === 'grapple') {
        if (!bot.grappleActive && Math.random() < 0.08) {
          input.attackPressed = true;
          input.attack = true;
        }
      } else if (bot.weapon === 'jetpack') {
        if (cy > tcy - 20 || !hasFloorBelow) {
          input.attack = true;
          input.up = true;
        }
      } else {
        const fireChance = bot.weapon === 'minigun' ? 0.55 : bot.isBoss ? 0.28 : 0.14;
        if (Math.random() < fireChance) {
          input.attackPressed = true;
          input.attack = true;
        }
      }
    } else if (tooCloseExplosive && bot.weapon !== 'unarmed' && Math.random() < 0.03) {
      // Occasionally toss explosive weapon right in rival's face
      input.altPressed = true;
    }

    // Release grapple after yanking close
    if (bot.weapon === 'grapple' && bot.grappleActive && Math.random() < 0.04) {
      input.attackPressed = true;
    }

    // Occasional stylish dodge roll when engaging
    if (dist < 220 && bot.rollCooldown <= 0 && Math.random() < (bot.isBoss ? 0.015 : 0.008)) {
      input.rollPressed = true;
    }
  }

  return input;
}
