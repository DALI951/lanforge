import { clamp, normalizeAngle } from './physics';
import type {
  ArenaDims,
  BallState,
  BoostPadDef,
  BoostPadState,
  CarState,
  ClientInputState
} from './types';

/**
 * Role-aware AI Soccer Bot controller supporting 1–9 bots across 1v1..5v5 and Multi-Ball Mayhem.
 * - Designated Goalie defends own goal mouth arc, intercepts shots, clears wide to corners.
 * - Strikers position BEHIND the ball along (opponentGoal - ball) vector to avoid own-goals,
 *   separate from teammates, grab boost pads when low, and power-dash on clean shots!
 */
export function computeBotInput(
  bot: CarState,
  allCars: CarState[],
  balls: BallState[],
  pads: BoostPadDef[],
  padStates: BoostPadState[],
  arena: ArenaDims,
  infiniteBoost: boolean,
  isKickoffRush: boolean
): ClientInputState {
  if (balls.length === 0) {
    return { mx: 0, my: 0, boost: false, dash: false, dashAimActive: false, dashAimAngle: bot.angle, seq: 0 };
  }

  const isCyan = bot.team === 'A';
  const dir = isCyan ? 1 : -1;
  const ownGoalX = isCyan ? 0 : arena.width;
  const oppGoalX = isCyan ? arena.width : 0;
  const goalY = arena.height * 0.5;

  // Pick highest-priority ball (threat-weighted for Goalie, distance+opportunity for Striker)
  let targetBall = balls[0];
  let bestScore = -Infinity;
  for (const b of balls) {
    const dist = Math.hypot(b.x - bot.x, b.y - bot.y);
    const distOwnGoal = Math.hypot(b.x - ownGoalX, b.y - goalY);
    const movingTowardOwnGoal = b.vx * -dir > 120;
    let score = -dist * 0.9;
    if (bot.role === 'goalie') {
      score = -distOwnGoal * 1.45 + (movingTowardOwnGoal ? 420 : 0) - dist * 0.3;
    } else {
      const alignedAttack = (oppGoalX - b.x) * dir > 0 ? 120 : -80;
      score += alignedAttack + (movingTowardOwnGoal && distOwnGoal < 360 ? 220 : 0);
    }
    if (score > bestScore) {
      bestScore = score;
      targetBall = b;
    }
  }

  // Predict short future ball position for crisp interceptions
  const distToBall = Math.hypot(targetBall.x - bot.x, targetBall.y - bot.y);
  const leadTime = clamp(distToBall / 780, 0.08, 0.42);
  const predX = clamp(targetBall.x + targetBall.vx * leadTime, 36, arena.width - 36);
  const predY = clamp(targetBall.y + targetBall.vy * leadTime, 36, arena.height - 36);

  let targetX = predX;
  let targetY = predY;
  let wantBoost = false;
  let wantDash = false;
  let dashAimAngle = bot.angle;

  const ballInOwnHalf = isCyan ? targetBall.x < arena.width * 0.52 : targetBall.x > arena.width * 0.48;
  const ballThreat = isCyan
    ? targetBall.x < arena.width * 0.36 && targetBall.vx < -40
    : targetBall.x > arena.width * 0.64 && targetBall.vx > 40;

  if (bot.role === 'goalie' && !isKickoffRush) {
    // Guard goal crease arc unless ball is very close and slow enough to rush clear
    const shouldChallenge =
      ballThreat ||
      (Math.hypot(targetBall.x - ownGoalX, targetBall.y - goalY) < 235 && distToBall < 185);

    if (shouldChallenge) {
      // Clear toward opponent half / corner wide
      const clearTargetX = oppGoalX;
      const clearTargetY = targetBall.y < goalY ? arena.height * 0.16 : arena.height * 0.84;
      const cx = clearTargetX - predX;
      const cy = clearTargetY - predY;
      const cLen = Math.hypot(cx, cy) || 1;
      targetX = predX - (cx / cLen) * (targetBall.radius + arena.carRadius * 1.1);
      targetY = predY - (cy / cLen) * (targetBall.radius + arena.carRadius * 1.1);

      const angleToBall = Math.atan2(targetBall.y - bot.y, targetBall.x - bot.x);
      const facingOwn = Math.abs(normalizeAngle(angleToBall - Math.atan2(goalY - bot.y, ownGoalX - bot.x))) < 0.7;
      if (distToBall < 130 && !facingOwn && bot.dashCooldown <= 0) {
        wantDash = true;
        dashAimAngle = angleToBall;
      }
      wantBoost = distToBall > 140 && (infiniteBoost || bot.boost > 20);
    } else {
      // Patrol smooth arc across goal mouth mirroring ball Y
      const guardX = ownGoalX + dir * 88;
      const guardOffsetY = clamp(targetBall.y - goalY, -arena.goalHalfHeight * 0.82, arena.goalHalfHeight * 0.82);
      targetX = guardX + (ballInOwnHalf ? dir * 24 : dir * 95);
      targetY = goalY + guardOffsetY * 0.72;
      wantBoost = Math.hypot(targetX - bot.x, targetY - bot.y) > 210 && (infiniteBoost || bot.boost > 35);
    }
  } else {
    // STRIKER: Aim behind the ball relative to opponent goal mouth
    const goalOffsetY = clamp((targetBall.y - goalY) * 0.25, -arena.goalHalfHeight * 0.45, arena.goalHalfHeight * 0.45);
    const shotGoalY = goalY + goalOffsetY;
    const gx = oppGoalX - predX;
    const gy = shotGoalY - predY;
    const gLen = Math.hypot(gx, gy) || 1;
    const shotDirX = gx / gLen;
    const shotDirY = gy / gLen;

    const standOff = targetBall.radius + arena.carRadius * 1.4;
    const approachX = predX - shotDirX * standOff;
    const approachY = predY - shotDirY * standOff;

    // Check if bot is on the WRONG side of the ball (closer to oppGoal than ball)
    const wrongSide = isCyan ? bot.x > targetBall.x + 18 : bot.x < targetBall.x - 18;
    const botDistToBall = Math.hypot(bot.x - targetBall.x, bot.y - targetBall.y);

    if (wrongSide && botDistToBall < 220 && !isKickoffRush) {
      // Swing around outside (top or bottom flank) so we don't own-goal!
      const swingDir = bot.y <= targetBall.y ? -1 : 1;
      targetX = approachX - dir * 75;
      targetY = clamp(targetBall.y + swingDir * 120, 60, arena.height - 60);
    } else if (distToBall < 92 && !wrongSide) {
      // Close & aligned -> drive straight through ball toward goal!
      targetX = targetBall.x + shotDirX * 40;
      targetY = targetBall.y + shotDirY * 40;
    } else {
      targetX = clamp(approachX, 42, arena.width - 42);
      targetY = clamp(approachY, 42, arena.height - 42);
    }

    // Grab nearby active boost pad if boost is low and we aren't immediately taking a shot
    if (!infiniteBoost && bot.boost < 32 && distToBall > 280 && !isKickoffRush) {
      let bestPad: BoostPadDef | null = null;
      let bestPadDist = 260;
      for (const pad of pads) {
        const st = padStates[pad.id];
        if (st && st.cooldown > 0) continue;
        const pd = Math.hypot(pad.x - bot.x, pad.y - bot.y);
        if (pd < bestPadDist) {
          bestPadDist = pd;
          bestPad = pad;
        }
      }
      if (bestPad) {
        targetX = bestPad.x;
        targetY = bestPad.y;
      }
    }

    // Soft teammate separation so multi-bot squads spread into passing lanes
    for (const other of allCars) {
      if (other.id === bot.id || other.team !== bot.team) continue;
      const ox = bot.x - other.x;
      const oy = bot.y - other.y;
      const od = Math.hypot(ox, oy);
      if (od > 1 && od < 110 && distToBall > 95) {
        const push = (110 - od) * 1.1;
        targetX += (ox / od) * push;
        targetY += (oy / od) * push;
      }
    }

    // Kickoff rush burst!
    const distToTarget = Math.hypot(targetX - bot.x, targetY - bot.y);
    wantBoost =
      (isKickoffRush && distToBall > 90) ||
      (!wrongSide && distToBall > 155 && (infiniteBoost || bot.boost > 18)) ||
      (distToTarget > 320 && (infiniteBoost || bot.boost > 40));

    // Power-dash strike when lined up toward opponent goal
    if (!wrongSide && distToBall < 145 && bot.dashCooldown <= 0) {
      const toBallAngle = Math.atan2(targetBall.y - bot.y, targetBall.x - bot.x);
      const goalAngle = Math.atan2(shotGoalY - targetBall.y, oppGoalX - targetBall.x);
      if (Math.abs(normalizeAngle(toBallAngle - goalAngle)) < 0.92) {
        wantDash = true;
        dashAimAngle = toBallAngle;
      }
    }
    if (isKickoffRush && distToBall < 240 && distToBall > 80 && bot.dashCooldown <= 0) {
      wantDash = true;
      dashAimAngle = Math.atan2(targetBall.y - bot.y, targetBall.x - bot.x);
    }
  }

  const dx = targetX - bot.x;
  const dy = targetY - bot.y;
  const len = Math.hypot(dx, dy);
  let mx = 0;
  let my = 0;
  if (len > 14) {
    mx = dx / len;
    my = dy / len;
  }

  return {
    mx,
    my,
    boost: wantBoost && (infiniteBoost || bot.boost > 4),
    dash: wantDash,
    dashAimActive: wantDash,
    dashAimAngle,
    seq: 0
  };
}
