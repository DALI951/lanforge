import { MAX_PUTT_SPEED } from './types';
import type { BallState, HoleDefinition, Vec2, WallSegment } from './types';

function segsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const denom = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(denom) < 1e-6) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / denom;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / denom;
  return t > 0.02 && t < 0.98 && u > 0.0 && u < 1.0;
}

function hasLineOfSight(hole: HoleDefinition, from: Vec2, to: Vec2): boolean {
  for (const w of hole.walls as WallSegment[]) {
    if (segsIntersect(from.x, from.y, to.x, to.y, w.x1, w.y1, w.x2, w.y2)) {
      return false;
    }
  }
  return true;
}

function chooseTarget(hole: HoleDefinition, ball: BallState): Vec2 {
  const pos = { x: ball.x, y: ball.y };

  // Prefer direct shot to cup whenever clear and reasonably close or unobstructed
  if (hasLineOfSight(hole, pos, hole.cup)) {
    const dCup = Math.hypot(hole.cup.x - pos.x, hole.cup.y - pos.y);
    // Avoid shooting straight over a hazard when an earlier waypoint routes around it
    const midX = (pos.x + hole.cup.x) * 0.5;
    const midY = (pos.y + hole.cup.y) * 0.5;
    const midHazard = hole.hazards.some(
      (hz) => midX >= hz.x && midX <= hz.x + hz.w && midY >= hz.y && midY <= hz.y + hz.h
    );
    if (!midHazard || dCup < 190) {
      return hole.cup;
    }
  }

  // Try waypoints from furthest forward (closest to cup) back to first
  for (let i = hole.aiWaypoints.length - 1; i >= 0; i--) {
    const wp = hole.aiWaypoints[i];
    const d = Math.hypot(wp.x - pos.x, wp.y - pos.y);
    if (d < 46) continue;
    if (hasLineOfSight(hole, pos, wp)) {
      return wp;
    }
  }

  // Fallback: closest waypoint strictly further ahead than current ball
  let best = hole.cup;
  let bestDist = Infinity;
  for (const wp of hole.aiWaypoints) {
    const d = Math.hypot(wp.x - pos.x, wp.y - pos.y);
    if (d > 38 && d < bestDist) {
      bestDist = d;
      best = wp;
    }
  }
  return best;
}

export interface AiDecision {
  putt?: { dx: number; dy: number; power: number };
  usePowerUp?: boolean;
}

export class AiBrain {
  private nextPuttDelay = new Map<string, number>();

  resetForHole(botIds: string[]): void {
    this.nextPuttDelay.clear();
    botIds.forEach((id, i) => {
      // Stagger simultaneous opening putts so bots launch in a lively wave!
      this.nextPuttDelay.set(id, 0.35 + (i % 5) * 0.22 + Math.random() * 0.35);
    });
  }

  think(
    hole: HoleDefinition,
    bot: BallState,
    allBalls: BallState[],
    dt: number,
    rngSeedOffset: number
  ): AiDecision {
    if (bot.finished) return {};

    // Opportunistic sabotage power-up usage while moving or waiting
    let usePowerUp = false;
    if (bot.heldPowerUp) {
      const nearestRivalDist = allBalls
        .filter((o) => o.id !== bot.id && !o.finished)
        .reduce((min, o) => Math.min(min, Math.hypot(o.x - bot.x, o.y - bot.y)), Infinity);
      const cupDist = Math.hypot(hole.cup.x - bot.x, hole.cup.y - bot.y);

      if (bot.heldPowerUp === 'shockwave' && nearestRivalDist < 95) usePowerUp = true;
      else if (bot.heldPowerUp === 'cube' && nearestRivalDist < 240 && Math.random() < dt * 1.4) usePowerUp = true;
      else if (bot.heldPowerUp === 'glue' && nearestRivalDist < 140 && Math.random() < dt * 1.2) usePowerUp = true;
      else if (bot.heldPowerUp === 'magnet' && cupDist < 290) usePowerUp = true;
      else if (bot.heldPowerUp === 'jump' && Math.hypot(bot.vx, bot.vy) > 120 && Math.random() < dt * 1.1) usePowerUp = true;
    }

    if (!bot.atRest || bot.puttCooldown > 0) {
      return usePowerUp ? { usePowerUp } : {};
    }

    const rem = (this.nextPuttDelay.get(bot.id) ?? 0.65) - dt;
    if (rem > 0) {
      this.nextPuttDelay.set(bot.id, rem);
      return usePowerUp ? { usePowerUp } : {};
    }

    // Plan next shot
    const target = chooseTarget(hole, bot);
    let dx = target.x - bot.x;
    let dy = target.y - bot.y;
    const dist = Math.hypot(dx, dy) || 1;
    let angle = Math.atan2(dy, dx);

    // If direct line is blocked, try radial clear escape angle
    if (!hasLineOfSight(hole, { x: bot.x, y: bot.y }, target)) {
      for (let k = 1; k <= 8; k++) {
        const testA = angle + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * 0.34;
        const probe = { x: bot.x + Math.cos(testA) * 140, y: bot.y + Math.sin(testA) * 140 };
        if (hasLineOfSight(hole, { x: bot.x, y: bot.y }, probe)) {
          angle = testA;
          break;
        }
      }
    }

    // Human-like slight variance
    const spread = 0.065 + ((rngSeedOffset % 3) * 0.015);
    angle += (Math.random() * 2 - 1) * spread;

    // Distance -> calibrated power curve matching drag = 1.48 on normal turf (v ≈ dist * drag)
    const desiredSpeed = Math.min(MAX_PUTT_SPEED, Math.max(115, dist * 1.56));
    let power = Math.pow(desiredSpeed / MAX_PUTT_SPEED, 1 / 1.18);
    power *= 0.92 + Math.random() * 0.16;
    if (bot.glueTimer > 0) power = Math.min(1, power * 1.35);
    power = Math.max(0.14, Math.min(0.98, power));

    dx = Math.cos(angle);
    dy = Math.sin(angle);

    // Reset wait timer for next stroke
    this.nextPuttDelay.set(bot.id, 0.55 + Math.random() * 0.9);
    return { putt: { dx, dy, power }, usePowerUp };
  }
}
