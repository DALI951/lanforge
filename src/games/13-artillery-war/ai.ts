import {
  BASE_WATER_Y,
  CrateState,
  GRAVITY,
  MAX_FIRE_SPEED,
  MIN_FIRE_SPEED,
  TankState,
  TANK_RADIUS,
  WIND_ACCEL,
  WeaponId,
  WORLD_H,
  WORLD_W
} from './types';
import { DestructibleTerrain } from './terrain';
import { WEAPONS_BY_ID } from './weapons';

export interface AiShotPlan {
  angleDeg: number;
  power: number;
  weaponId: WeaponId;
  targetX: number;
  targetY: number;
  moveDir: -1 | 0 | 1;
}

export function planAiShot(
  me: TankState,
  allTanks: TankState[],
  crates: CrateState[],
  terrain: DestructibleTerrain,
  wind: number,
  waterLevel: number,
  rng: () => number
): AiShotPlan {
  const enemies = allTanks.filter(
    (t) =>
      t.alive &&
      t.id !== me.id &&
      (me.team === 'FFA' || t.team === 'FFA' || t.team !== me.team)
  );

  // Fallback idle shot
  if (enemies.length === 0) {
    return {
      angleDeg: 90,
      power: 45,
      weaponId: 'bazooka',
      targetX: me.x,
      targetY: me.y,
      moveDir: 0
    };
  }

  // Pick closest enemy biased toward low HP targets for smart finishing shots
  const target = enemies.reduce((best, cur) => {
    const scoreCur = Math.hypot(cur.x - me.x, cur.y - me.y) + cur.hp * 2.2;
    const scoreBest = Math.hypot(best.x - me.x, best.y - me.y) + best.hp * 2.2;
    return scoreCur < scoreBest ? cur : best;
  });

  // Check if a crate is super close (< 130px) to grab while adjusting
  let moveDir: -1 | 0 | 1 = 0;
  const nearCrate = crates.find((c) => c.grounded && Math.abs(c.x - me.x) < 120 && Math.abs(c.y - me.y) < 42);
  if (nearCrate && Math.abs(nearCrate.x - me.x) > 14) {
    moveDir = nearCrate.x > me.x ? 1 : -1;
  } else if (me.y > waterLevel - 70) {
    moveDir = me.x < WORLD_W * 0.5 ? 1 : -1;
  }

  // Smart weapon choice
  const hasAmmo = (id: WeaponId) => me.ammo[id] === -1 || me.ammo[id] > 0;
  const dist = Math.hypot(target.x - me.x, target.y - me.y);

  // Evaluate special instant weapons first if smart
  if (hasAmmo('airstrike') && target.y < BASE_WATER_Y - 30 && rng() < 0.24 * me.aiSkill) {
    const scatter = (1 - me.aiSkill) * 90;
    return {
      angleDeg: target.x >= me.x ? 45 : 135,
      power: 65,
      weaponId: 'airstrike',
      targetX: Math.max(80, Math.min(WORLD_W - 80, target.x + (rng() - 0.5) * scatter)),
      targetY: target.y,
      moveDir
    };
  }

  if (hasAmmo('laser') && dist < 820 && rng() < 0.22 * me.aiSkill) {
    const rawAng = Math.atan2(-(target.y - me.y), target.x - me.x) * (180 / Math.PI);
    const normAng = Math.max(0, Math.min(180, rawAng < 0 ? (target.x >= me.x ? 0 : 180) : rawAng));
    const scatter = (1 - me.aiSkill) * 7;
    return {
      angleDeg: Math.max(0, Math.min(180, normAng + (rng() - 0.5) * scatter)),
      power: 80,
      weaponId: 'laser',
      targetX: target.x,
      targetY: target.y,
      moveDir
    };
  }

  if (hasAmmo('homing') && dist > 260 && rng() < 0.26 * me.aiSkill) {
    const ang = target.x >= me.x ? 64 : 116;
    return {
      angleDeg: ang + (rng() - 0.5) * 14,
      power: 68,
      weaponId: 'homing',
      targetX: target.x,
      targetY: target.y,
      moveDir
    };
  }

  if (hasAmmo('earthquake') && enemies.length >= 2 && rng() < 0.14 * me.aiSkill) {
    return {
      angleDeg: 90,
      power: 50,
      weaponId: 'earthquake',
      targetX: target.x,
      targetY: target.y,
      moveDir
    };
  }

  // Pick ballistic candidate weapon
  let weaponId: WeaponId = 'bazooka';
  const r = rng();
  if (hasAmmo('nuke') && dist > 360 && r < 0.28) weaponId = 'nuke';
  else if (hasAmmo('mirv') && dist > 300 && r < 0.26) weaponId = 'mirv';
  else if (hasAmmo('cluster') && dist > 210 && r < 0.34) weaponId = 'cluster';
  else if (hasAmmo('napalm') && r < 0.25) weaponId = 'napalm';
  else if (hasAmmo('mortar') && r < 0.42) weaponId = 'mortar';
  else if (hasAmmo('emp_frost') && r < 0.18) weaponId = 'emp_frost';
  else if (hasAmmo('grenade') && dist < 390 && r < 0.32) weaponId = 'grenade';
  else if (hasAmmo('roller') && dist < 360 && r < 0.28) weaponId = 'roller';

  const wDef = WEAPONS_BY_ID[weaponId];
  const muzzleBaseX = me.x;
  const muzzleBaseY = me.y - 6;
  const wantRight = target.x >= me.x;

  // Sample real trajectories with actual gravity & wind against the pixel mask!
  let bestErr = Infinity;
  let bestAngle = wantRight ? 52 : 128;
  let bestPower = 62;
  let bestBlocked = true;

  const angleCandidates = wantRight
    ? [22, 32, 42, 50, 58, 66, 74, 82]
    : [158, 148, 138, 130, 122, 114, 106, 98];

  for (const ang of angleCandidates) {
    const rad = (ang * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    for (let pwr = 22; pwr <= 100; pwr += 7) {
      const spd = MIN_FIRE_SPEED + (MAX_FIRE_SPEED - MIN_FIRE_SPEED) * (pwr / 100);
      let px = muzzleBaseX + cos * (TANK_RADIUS + 8);
      let py = muzzleBaseY - sin * (TANK_RADIUS + 8);
      let vx = cos * spd;
      let vy = -sin * spd;

      let closestToTarget = Infinity;
      let hitSolidEarly = false;

      const dt = 0.04;
      for (let step = 0; step < 120; step++) {
        vx += wind * WIND_ACCEL * wDef.windFactor * dt;
        vy += GRAVITY * wDef.gravityFactor * dt;
        px += vx * dt;
        py += vy * dt;

        if (px < -40 || px > WORLD_W + 40 || py > WORLD_H + 30) break;

        const d = Math.hypot(px - target.x, py - target.y);
        if (d < closestToTarget) closestToTarget = d;

        if (terrain.isSolid(px, py)) {
          const hitDist = Math.hypot(px - target.x, py - target.y);
          if (hitDist < closestToTarget) closestToTarget = hitDist;
          if (hitDist > 90 && step < 18) hitSolidEarly = true;
          break;
        }
      }

      if (closestToTarget < bestErr) {
        bestErr = closestToTarget;
        bestAngle = ang;
        bestPower = pwr;
        bestBlocked = hitSolidEarly;
      }
    }
  }

  // If the AI's path is blocked by a steep rock ridge, switch smartly to Tunnel Digger or Laser!
  if (bestErr > 78 && bestBlocked) {
    if (hasAmmo('digger')) {
      weaponId = 'digger';
      const rawAng = Math.atan2(-(target.y - me.y), target.x - me.x) * (180 / Math.PI);
      bestAngle = Math.max(0, Math.min(180, rawAng < 0 ? (wantRight ? 8 : 172) : rawAng));
      bestPower = Math.min(95, Math.max(40, dist * 0.16 + 32));
    } else if (hasAmmo('airstrike') && target.y < BASE_WATER_Y - 25) {
      return {
        angleDeg: wantRight ? 45 : 135,
        power: 65,
        weaponId: 'airstrike',
        targetX: target.x + (rng() - 0.5) * (1 - me.aiSkill) * 75,
        targetY: target.y,
        moveDir
      };
    }
  }

  // Apply difficulty-tuned human-like scatter so bots feel competitive yet beatable
  const angleScatter = (1 - me.aiSkill) * 9.5;
  const powerScatter = (1 - me.aiSkill) * 14.5;

  const finalAngle = Math.max(2, Math.min(178, bestAngle + (rng() - 0.5) * angleScatter));
  const finalPower = Math.max(12, Math.min(100, bestPower + (rng() - 0.5) * powerScatter));

  return {
    angleDeg: finalAngle,
    power: finalPower,
    weaponId,
    targetX: target.x,
    targetY: target.y,
    moveDir
  };
}
