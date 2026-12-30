import {
  BALL_MAX_SPEED,
  MAGNUS_STRENGTH,
  SPEED_TO_KMH,
  type ArenaDims,
  type BallState,
  type CarState,
  type TeamSide
} from './types';

export interface CollisionCallback {
  onWallHit: (x: number, y: number, speed: number, isBall: boolean) => void;
  onPostHit: (x: number, y: number, speed: number) => void;
  onKick: (car: CarState, ball: BallState, speed: number, isDashHit: boolean) => void;
  onBump: (carA: CarState, carB: CarState, speed: number) => void;
  onGoal: (ball: BallState, scoringTeam: TeamSide) => void;
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngle(b - a) * t;
}

/**
 * Closest point on car's oriented capsule spine to point (px, py).
 * Car spine runs from rear (-halfLen) to nose (+halfLen) along car.angle.
 */
export function getCarCapsuleEndpoints(
  car: CarState,
  halfLen: number
): { ax: number; ay: number; bx: number; by: number; cos: number; sin: number } {
  const cos = Math.cos(car.angle);
  const sin = Math.sin(car.angle);
  return {
    ax: car.x - cos * halfLen,
    ay: car.y - sin * halfLen,
    bx: car.x + cos * halfLen,
    by: car.y + sin * halfLen,
    cos,
    sin
  };
}

function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { cx: number; cy: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return { cx: ax, cy: ay, t: 0.5 };
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return { cx: ax + abx * t, cy: ay + aby * t, t };
}

/**
 * Collide a circular entity against the four circular goalposts.
 */
function collideGoalPosts(
  x: number,
  y: number,
  vx: number,
  vy: number,
  radius: number,
  restitution: number,
  arena: ArenaDims,
  isBall: boolean,
  cb: CollisionCallback
): { x: number; y: number; vx: number; vy: number } {
  const cy = arena.height * 0.5;
  const postYTop = cy - arena.goalHalfHeight;
  const postYBot = cy + arena.goalHalfHeight;
  const posts: [number, number][] = [
    [0, postYTop],
    [0, postYBot],
    [arena.width, postYTop],
    [arena.width, postYBot]
  ];

  const minDist = radius + arena.postRadius;
  const minDistSq = minDist * minDist;

  for (const [px, py] of posts) {
    const dx = x - px;
    const dy = y - py;
    const dSq = dx * dx + dy * dy;
    if (dSq < minDistSq && dSq > 1e-6) {
      const d = Math.sqrt(dSq);
      const nx = dx / d;
      const ny = dy / d;
      const pen = minDist - d;
      x += nx * pen;
      y += ny * pen;

      const vn = vx * nx + vy * ny;
      if (vn < 0) {
        vx -= (1 + restitution) * vn * nx;
        vy -= (1 + restitution) * vn * ny;
        if (isBall && -vn > 110) {
          cb.onPostHit(px + nx * arena.postRadius, py + ny * arena.postRadius, -vn);
        }
      }
    }
  }
  return { x, y, vx, vy };
}

/**
 * Collide a circle against the rounded-corner stadium pitch + recessed goal pockets.
 * Ensures the ball glides smoothly around corners and centers across goal mouths—never stuck!
 */
function collideStadiumWalls(
  x: number,
  y: number,
  vx: number,
  vy: number,
  radius: number,
  restitution: number,
  arena: ArenaDims,
  isBall: boolean,
  cb: CollisionCallback
): { x: number; y: number; vx: number; vy: number } {
  const W = arena.width;
  const H = arena.height;
  const R = arena.cornerRadius;
  const cy = H * 0.5;
  const gTop = cy - arena.goalHalfHeight;
  const gBot = cy + arena.goalHalfHeight;
  const gDepth = arena.goalDepth;

  // Goalposts first for crisp bar-down deflections
  ({ x, y, vx, vy } = collideGoalPosts(x, y, vx, vy, radius, isBall ? 0.94 : 0.45, arena, isBall, cb));

  // Is entity horizontally inside either goal mouth opening?
  const inGoalMouthY = y > gTop && y < gBot;
  const insideLeftPocket = x < 0 && y >= gTop && y <= gBot;
  const insideRightPocket = x > W && y >= gTop && y <= gBot;

  // Top & Bottom flat main walls
  if (!insideLeftPocket && !insideRightPocket) {
    if (y - radius < 0) {
      y = radius;
      if (vy < 0) {
        if (-vy > 130) cb.onWallHit(x, 0, -vy, isBall);
        vy = -vy * restitution;
      }
    } else if (y + radius > H) {
      y = H - radius;
      if (vy > 0) {
        if (vy > 130) cb.onWallHit(x, H, vy, isBall);
        vy = -vy * restitution;
      }
    }
  }

  // Left goal pocket walls or main left wall
  if (insideLeftPocket || (inGoalMouthY && x - radius < 0)) {
    const pocketTop = gTop + radius;
    const pocketBot = gBot - radius;
    if (x < 0) {
      if (y < pocketTop) {
        y = pocketTop;
        if (vy < 0) vy = -vy * (isBall ? 0.55 : 0.35);
      } else if (y > pocketBot) {
        y = pocketBot;
        if (vy > 0) vy = -vy * (isBall ? 0.55 : 0.35);
      }
    }
    const backWallX = -gDepth + radius;
    if (x < backWallX) {
      x = backWallX;
      if (vx < 0) vx = -vx * (isBall ? 0.25 : 0.2);
    }
  } else if (x - radius < 0 && (y <= gTop || y >= gBot)) {
    x = radius;
    if (vx < 0) {
      if (-vx > 130) cb.onWallHit(0, y, -vx, isBall);
      vx = -vx * restitution;
    }
  }

  // Right goal pocket walls or main right wall
  if (insideRightPocket || (inGoalMouthY && x + radius > W)) {
    const pocketTop = gTop + radius;
    const pocketBot = gBot - radius;
    if (x > W) {
      if (y < pocketTop) {
        y = pocketTop;
        if (vy < 0) vy = -vy * (isBall ? 0.55 : 0.35);
      } else if (y > pocketBot) {
        y = pocketBot;
        if (vy > 0) vy = -vy * (isBall ? 0.55 : 0.35);
      }
    }
    const backWallX = W + gDepth - radius;
    if (x > backWallX) {
      x = backWallX;
      if (vx > 0) vx = -vx * (isBall ? 0.25 : 0.2);
    }
  } else if (x + radius > W && (y <= gTop || y >= gBot)) {
    x = W - radius;
    if (vx > 0) {
      if (vx > 130) cb.onWallHit(W, y, vx, isBall);
      vx = -vx * restitution;
    }
  }

  // Rounded corners (4 quarter-arcs of radius R, inner navigable radius = R - entityRadius)
  const corners: [number, number][] = [
    [R, R], // top-left
    [W - R, R], // top-right
    [R, H - R], // bottom-left
    [W - R, H - R] // bottom-right
  ];
  const innerR = Math.max(8, R - radius);

  for (let i = 0; i < 4; i++) {
    const [ccx, ccy] = corners[i];
    const isLeft = i % 2 === 0;
    const isTop = i < 2;
    const inQuadX = isLeft ? x < ccx : x > ccx;
    const inQuadY = isTop ? y < ccy : y > ccy;
    if (inQuadX && inQuadY) {
      const dx = x - ccx;
      const dy = y - ccy;
      const d = Math.hypot(dx, dy);
      if (d > innerR && d > 1e-6) {
        // Inward normal pointing toward corner arc center
        const nx = -dx / d;
        const ny = -dy / d;
        x = ccx - nx * innerR;
        y = ccy - ny * innerR;
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          if (-vn > 130) cb.onWallHit(x - nx * radius, y - ny * radius, -vn, isBall);
          vx -= (1 + restitution) * vn * nx;
          vy -= (1 + restitution) * vn * ny;
          // Subtle tangential preserve so corner rolls smoothly toward goal mouth
        }
      }
    }
  }

  return { x, y, vx, vy };
}

/**
 * Elastic capsule-vs-circle bumper collision between a Car and a Ball.
 * Applies momentum transfer, Power-Dash strike impulse, and Magnus curve spin!
 */
export function resolveCarBallCollision(
  car: CarState,
  ball: BallState,
  arena: ArenaDims,
  cb: CollisionCallback
): void {
  const { ax, ay, bx, by, cos, sin } = getCarCapsuleEndpoints(car, arena.carHalfLength);
  const { cx, cy, t } = closestPointOnSegment(ball.x, ball.y, ax, ay, bx, by);

  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const minDist = arena.carRadius + ball.radius;
  const dSq = dx * dx + dy * dy;
  if (dSq >= minDist * minDist || dSq < 1e-8) return;

  const d = Math.sqrt(dSq);
  const nx = dx / d;
  const ny = dy / d;
  const pen = minDist - d;

  // Separate ball & car proportional to mass (car heavier than ball)
  const carMass = 3.2;
  const ballMass = ball.mass;
  const invCar = 1 / carMass;
  const invBall = 1 / ballMass;
  const invSum = invCar + invBall;

  ball.x += nx * pen * (invBall / invSum);
  ball.y += ny * pen * (invBall / invSum);
  car.x -= nx * pen * (invCar / invSum);
  car.y -= ny * pen * (invCar / invSum);

  // Relative velocity along contact normal
  const rvx = ball.vx - car.vx;
  const rvy = ball.vy - car.vy;
  const velAlongNormal = rvx * nx + rvy * ny;

  if (velAlongNormal < 0) {
    const isDashHit = car.dashTimer > 0;
    const isFrontNose = t > 0.65;
    const restitution = isDashHit ? 1.18 : isFrontNose ? 0.92 : 0.78;
    const j = (-(1 + restitution) * velAlongNormal) / invSum;

    ball.vx += j * nx * invBall;
    ball.vy += j * ny * invBall;
    car.vx -= j * nx * invCar * 0.42; // Arcade feel: car keeps momentum through kicks
    car.vy -= j * ny * invCar * 0.42;

    // Arcade directional shot pop when hitting with the front bumper or power-dash
    if (isDashHit) {
      const dashBonus = (isFrontNose ? 340 : 250) / Math.sqrt(ballMass);
      ball.vx += nx * dashBonus + cos * 115;
      ball.vy += ny * dashBonus + sin * 115;

      // Impart juicy Magnus spin curve based on car lateral steering/tangent velocity
      const tx = -ny;
      const ty = nx;
      const tangentCarVel = car.vx * tx + car.vy * ty;
      const spinBurst = clamp(tangentCarVel * 0.022 + car.dashSpinSign * 6.5, -13, 13);
      ball.spin = clamp(ball.spin * 0.4 + spinBurst, -14, 14);
      car.dashTimer = Math.min(car.dashTimer, 0.05); // slight follow-through
    } else if (isFrontNose) {
      const pop = 115 / Math.sqrt(ballMass);
      ball.vx += nx * pop;
      ball.vy += ny * pop;
    }

    // Add natural spin from glancing tangent contact
    const tx = -ny;
    const ty = nx;
    const relTangent = rvx * tx + rvy * ty;
    ball.spin = clamp(ball.spin + relTangent * 0.0085, -13, 13);

    // Clamp max ball speed cleanly
    const spd = Math.hypot(ball.vx, ball.vy);
    if (spd > BALL_MAX_SPEED) {
      const k = BALL_MAX_SPEED / spd;
      ball.vx *= k;
      ball.vy *= k;
    }

    const impactSpeed = Math.abs(velAlongNormal) + (isDashHit ? 320 : 0);
    if (impactSpeed > 45 || isDashHit) {
      cb.onKick(car, ball, impactSpeed, isDashHit);
    }
  }
}

/**
 * Elastic car-vs-car bumper collision with dash knockback.
 */
export function resolveCarCarCollision(
  a: CarState,
  b: CarState,
  arena: ArenaDims,
  cb: CollisionCallback
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minDist = arena.carRadius * 2.08;
  const dSq = dx * dx + dy * dy;
  if (dSq >= minDist * minDist || dSq < 1e-6) return;

  const d = Math.sqrt(dSq);
  const nx = dx / d;
  const ny = dy / d;
  const pen = (minDist - d) * 0.5;

  a.x -= nx * pen;
  a.y -= ny * pen;
  b.x += nx * pen;
  b.y += ny * pen;

  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const vn = rvx * nx + rvy * ny;
  if (vn > 0) return;

  const aDashing = a.dashTimer > 0;
  const bDashing = b.dashTimer > 0;
  const restitution = aDashing || bDashing ? 0.95 : 0.65;
  const imp = -(1 + restitution) * vn * 0.5;

  a.vx -= imp * nx;
  a.vy -= imp * ny;
  b.vx += imp * nx;
  b.vy += imp * ny;

  if (aDashing && !bDashing) {
    b.vx += nx * 240;
    b.vy += ny * 240;
    b.stunTimer = Math.max(b.stunTimer, 0.14);
  } else if (bDashing && !aDashing) {
    a.vx -= nx * 240;
    a.vy -= ny * 240;
    a.stunTimer = Math.max(a.stunTimer, 0.14);
  }

  if (-vn > 95 || aDashing || bDashing) {
    cb.onBump(a, b, -vn + (aDashing || bDashing ? 200 : 0));
  }
}

/**
 * Step a single ball substep with Magnus curve force, rolling drag, wall bounces, and goal detection.
 */
export function stepBallSubstep(
  ball: BallState,
  dt: number,
  arena: ArenaDims,
  detectGoals: boolean,
  cb: CollisionCallback
): boolean {
  // Magnus curve effect: perpendicular acceleration proportional to spin × velocity
  if (Math.abs(ball.spin) > 0.15) {
    const ax = -ball.spin * ball.vy * MAGNUS_STRENGTH;
    const ay = ball.spin * ball.vx * MAGNUS_STRENGTH;
    ball.vx += ax * dt;
    ball.vy += ay * dt;
  }

  // Subtle air-hockey turf drag & spin decay
  const drag = Math.exp(-0.56 * dt);
  ball.vx *= drag;
  ball.vy *= drag;
  ball.spin *= Math.exp(-1.15 * dt);

  const spd = Math.hypot(ball.vx, ball.vy);
  if (spd > BALL_MAX_SPEED) {
    const k = BALL_MAX_SPEED / spd;
    ball.vx *= k;
    ball.vy *= k;
  }

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // Spin angle advances visually from spin + rolling motion
  ball.angle += (ball.spin * 0.65 + (ball.vx * 0.008)) * dt;

  const res = collideStadiumWalls(ball.x, ball.y, ball.vx, ball.vy, ball.radius, 0.87, arena, true, cb);
  ball.x = res.x;
  ball.y = res.y;
  ball.vx = res.vx;
  ball.vy = res.vy;

  if (detectGoals) {
    const cy = arena.height * 0.5;
    const inGoalY = ball.y > cy - arena.goalHalfHeight && ball.y < cy + arena.goalHalfHeight;
    // Ball crosses at least ~halfway past goal line (works cleanly for Small, Standard, and Giant Ball!)
    if (inGoalY && ball.x < -ball.radius * 0.45) {
      cb.onGoal(ball, 'B'); // Entered left (Cyan) goal -> Violet scores!
      return true;
    }
    if (inGoalY && ball.x > arena.width + ball.radius * 0.45) {
      cb.onGoal(ball, 'A'); // Entered right (Violet) goal -> Cyan scores!
      return true;
    }
  }
  return false;
}

/**
 * Constrain a car inside the rounded stadium + allow driving inside goal pockets to save!
 */
export function constrainCarToArena(
  car: CarState,
  arena: ArenaDims,
  cb: CollisionCallback
): void {
  const res = collideStadiumWalls(car.x, car.y, car.vx, car.vy, arena.carRadius, 0.32, arena, false, cb);
  car.x = res.x;
  car.y = res.y;
  car.vx = res.vx;
  car.vy = res.vy;
}

export function ballSpeedKmh(ball: BallState): number {
  return Math.max(12, Math.round(Math.hypot(ball.vx, ball.vy) * SPEED_TO_KMH));
}
