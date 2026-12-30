import { WALL_HALF_T, type MazeData, type Vec2, type WallSegment } from './types';

export interface RaycastHit {
  t: number; // 0..1 fraction along swept segment (or distance for unit rays)
  x: number;
  y: number;
  nx: number;
  ny: number;
  segment: WallSegment;
}

/** Normalize angle to [-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/** Smooth shortest-arc angular lerp. */
export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

/** Move angle toward target by at most maxStep radians. */
export function turnToward(current: number, target: number, maxStep: number): number {
  const diff = wrapAngle(target - current);
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

/**
 * Resolve a circle (tank) colliding against all axis-aligned steel wall segments
 * treated as rounded capsules of radius WALL_HALF_T so corners never snag.
 */
export function resolveCircleMaze(
  maze: MazeData,
  x: number,
  y: number,
  radius: number
): Vec2 {
  let rx = x;
  let ry = y;
  const minDist = radius + WALL_HALF_T;
  const minDistSq = minDist * minDist;

  // Two passes handle corner wedges solidly
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < maze.segments.length; i++) {
      const s = maze.segments[i];
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      const lenSq = dx * dx + dy * dy;
      let t = 0;
      if (lenSq > 0.0001) {
        t = ((rx - s.x1) * dx + (ry - s.y1) * dy) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const cx = s.x1 + dx * t;
      const cy = s.y1 + dy * t;
      const ox = rx - cx;
      const oy = ry - cy;
      const dSq = ox * ox + oy * oy;
      if (dSq < minDistSq) {
        if (dSq > 0.00001) {
          const d = Math.sqrt(dSq);
          const push = minDist - d;
          rx += (ox / d) * push;
          ry += (oy / d) * push;
        } else {
          // Exact center fallback: push perpendicular away from wall normal
          if (Math.abs(dx) > Math.abs(dy)) ry += minDist;
          else rx += minDist;
        }
      }
    }
  }

  // Clamp strictly inside arena bounds
  const pad = WALL_HALF_T + radius + 0.5;
  if (rx < pad) rx = pad;
  if (ry < pad) ry = pad;
  if (rx > maze.width - pad) rx = maze.width - pad;
  if (ry > maze.height - pad) ry = maze.height - pad;
  return { x: rx, y: ry };
}

/**
 * Exact ray vs axis-aligned expanded capsule/rect approximation (Minkowski sum).
 * Used for swept circle-vs-wall projectile collision so projectiles NEVER tunnel!
 */
export function sweepCircleVsMaze(
  maze: MazeData,
  x0: number,
  y0: number,
  vx: number,
  vy: number,
  radius: number
): RaycastHit | null {
  const pad = WALL_HALF_T + radius;
  let bestT = 1.000001;
  let bestHit: RaycastHit | null = null;

  for (let i = 0; i < maze.segments.length; i++) {
    const s = maze.segments[i];
    const minX = Math.min(s.x1, s.x2) - pad;
    const maxX = Math.max(s.x1, s.x2) + pad;
    const minY = Math.min(s.y1, s.y2) - pad;
    const maxY = Math.max(s.y1, s.y2) + pad;

    // Slab intersection
    let tEnter = 0;
    let tExit = 1;
    let nx = 0;
    let ny = 0;

    if (Math.abs(vx) < 1e-8) {
      if (x0 < minX || x0 > maxX) continue;
    } else {
      const invX = 1 / vx;
      let t1 = (minX - x0) * invX;
      let t2 = (maxX - x0) * invX;
      let sideN = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sideN = 1;
      }
      if (t1 > tEnter) {
        tEnter = t1;
        nx = sideN;
        ny = 0;
      }
      if (t2 < tExit) tExit = t2;
      if (tEnter > tExit) continue;
    }

    if (Math.abs(vy) < 1e-8) {
      if (y0 < minY || y0 > maxY) continue;
    } else {
      const invY = 1 / vy;
      let t1 = (minY - y0) * invY;
      let t2 = (maxY - y0) * invY;
      let sideN = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sideN = 1;
      }
      if (t1 > tEnter) {
        tEnter = t1;
        nx = 0;
        ny = sideN;
      }
      if (t2 < tExit) tExit = t2;
      if (tEnter > tExit) continue;
    }

    if (tEnter < 0 || tEnter > 1 || tEnter >= bestT) continue;

    // If ray origin is already strictly inside this slab, push normal out cleanly
    if (nx === 0 && ny === 0) {
      const dLeft = Math.abs(x0 - minX);
      const dRight = Math.abs(maxX - x0);
      const dTop = Math.abs(y0 - minY);
      const dBottom = Math.abs(maxY - y0);
      const m = Math.min(dLeft, dRight, dTop, dBottom);
      if (m === dLeft) nx = -1;
      else if (m === dRight) nx = 1;
      else if (m === dTop) ny = -1;
      else ny = 1;
    }

    bestT = tEnter;
    bestHit = {
      t: tEnter,
      x: x0 + vx * tEnter,
      y: y0 + vy * tEnter,
      nx,
      ny,
      segment: s
    };
  }

  return bestHit;
}

/**
 * Trace a pure line ray up to maxDist against the maze wall segments (used for Rail Laser
 * preview beams, instant firing, and AI line-of-sight / bank-shot solving).
 */
export function raycastMaze(
  maze: MazeData,
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  wallPad = WALL_HALF_T * 0.72
): { dist: number; x: number; y: number; nx: number; ny: number } | null {
  const vx = dx * maxDist;
  const vy = dy * maxDist;
  const hit = sweepCircleVsMaze(maze, ox, oy, vx, vy, wallPad - WALL_HALF_T);
  if (!hit) return null;
  return {
    dist: hit.t * maxDist,
    x: hit.x,
    y: hit.y,
    nx: hit.nx,
    ny: hit.ny
  };
}

/** Trace a multi-bounce ricochet beam path (used for Rail Laser shot AND live dotted preview!). */
export function traceBounceBeam(
  maze: MazeData,
  startX: number,
  startY: number,
  angle: number,
  maxBounces: number,
  maxTotalLength = 2200
): Vec2[] {
  const points: Vec2[] = [{ x: startX, y: startY }];
  let x = startX;
  let y = startY;
  let dx = Math.cos(angle);
  let dy = Math.sin(angle);
  let remaining = maxTotalLength;

  for (let b = 0; b <= maxBounces && remaining > 4; b++) {
    const hit = raycastMaze(maze, x, y, dx, dy, remaining, WALL_HALF_T);
    if (!hit) {
      points.push({ x: x + dx * remaining, y: y + dy * remaining });
      break;
    }
    points.push({ x: hit.x, y: hit.y });
    remaining -= hit.dist;
    const dot = dx * hit.nx + dy * hit.ny;
    dx -= 2 * dot * hit.nx;
    dy -= 2 * dot * hit.ny;
    // Nudge strictly away from hit normal to avoid self-reintersection
    x = hit.x + hit.nx * 0.6;
    y = hit.y + hit.ny * 0.6;
  }

  return points;
}

/** Check whether a clear line of sight exists between two points. */
export function hasLineOfSight(
  maze: MazeData,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  wallPad = WALL_HALF_T
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return true;
  const hit = raycastMaze(maze, x1, y1, dx / dist, dy / dist, dist, wallPad);
  return hit === null;
}

/** Closest point distance from circle center to line segment [x1,y1] -> [x2,y2]. */
export function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

/** Continuous swept circle-vs-circle distance check between moving shell and tank center. */
export function segmentHitsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number
): boolean {
  return pointToSegmentDistSq(cx, cy, x1, y1, x2, y2) <= radius * radius;
}
