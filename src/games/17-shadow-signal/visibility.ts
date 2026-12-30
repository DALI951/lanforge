import type { Rect, Segment } from './types';

export interface VisPoint {
  x: number;
  y: number;
  angle: number;
}

const EPS = 0.0005;

function raySegmentIntersect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  seg: Segment,
  maxDist: number
): number {
  const sx = seg.bx - seg.ax;
  const sy = seg.by - seg.ay;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return maxDist;

  const qpx = seg.ax - ox;
  const qpy = seg.ay - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  if (t < 0 || t >= maxDist) return maxDist;

  const u = (qpx * dy - qpy * dx) / denom;
  if (u < -1e-6 || u > 1 + 1e-6) return maxDist;

  return t;
}

/**
 * Fast 2D visibility polygon clipped to `radius`.
 * Filters occlusion segments to the bounding box of the vision circle first
 * so raycasting runs in <0.15ms per frame.
 */
export function computeVisibilityPolygon(
  ox: number,
  oy: number,
  radius: number,
  segments: Segment[]
): VisPoint[] {
  const minX = ox - radius - 8;
  const maxX = ox + radius + 8;
  const minY = oy - radius - 8;
  const maxY = oy + radius + 8;

  const nearby: Segment[] = [];
  const angles: number[] = [];

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (
      Math.max(s.ax, s.bx) < minX ||
      Math.min(s.ax, s.bx) > maxX ||
      Math.max(s.ay, s.by) < minY ||
      Math.min(s.ay, s.by) > maxY
    ) {
      continue;
    }
    nearby.push(s);
    const a1 = Math.atan2(s.ay - oy, s.ax - ox);
    const a2 = Math.atan2(s.by - oy, s.bx - ox);
    angles.push(a1 - EPS, a1, a1 + EPS, a2 - EPS, a2, a2 + EPS);
  }

  // Add 36 uniform perimeter rays so the outer vision circle stays smooth
  const step = (Math.PI * 2) / 36;
  for (let i = 0; i < 36; i++) {
    angles.push(-Math.PI + i * step);
  }

  angles.sort((a, b) => a - b);

  const points: VisPoint[] = [];
  let prevAngle = -999;

  for (let i = 0; i < angles.length; i++) {
    const angle = angles[i];
    if (angle - prevAngle < 0.0002) continue;
    prevAngle = angle;

    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let bestT = radius;
    for (let j = 0; j < nearby.length; j++) {
      const t = raySegmentIntersect(ox, oy, dx, dy, nearby[j], bestT);
      if (t < bestT) bestT = t;
    }
    points.push({
      x: ox + dx * bestT,
      y: oy + dy * bestT,
      angle
    });
  }

  return points;
}

/**
 * Fast line-of-sight test between two points against occlusion segments.
 */
export function hasLineOfSight(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  segments: Segment[]
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return true;
  const ndx = dx / dist;
  const ndy = dy / dist;

  const minX = Math.min(ax, bx) - 2;
  const maxX = Math.max(ax, bx) + 2;
  const minY = Math.min(ay, by) - 2;
  const maxY = Math.max(ay, by) + 2;

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (
      Math.max(s.ax, s.bx) < minX ||
      Math.min(s.ax, s.bx) > maxX ||
      Math.max(s.ay, s.by) < minY ||
      Math.min(s.ay, s.by) > maxY
    ) {
      continue;
    }
    const t = raySegmentIntersect(ax, ay, ndx, ndy, s, dist - 2);
    if (t < dist - 2) return false;
  }
  return true;
}

/**
 * Smooth circle-vs-AABB collision resolution.
 */
export function resolveCircleWallCollisions(
  x: number,
  y: number,
  radius: number,
  walls: Rect[]
): { x: number; y: number } {
  let px = x;
  let py = y;
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (
        px + radius <= w.x ||
        px - radius >= w.x + w.w ||
        py + radius <= w.y ||
        py - radius >= w.y + w.h
      ) {
        continue;
      }
      const closestX = Math.max(w.x, Math.min(px, w.x + w.w));
      const closestY = Math.max(w.y, Math.min(py, w.y + w.h));
      const dx = px - closestX;
      const dy = py - closestY;
      const distSq = dx * dx + dy * dy;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          px += (dx / dist) * push;
          py += (dy / dist) * push;
        } else {
          // Center inside rect — push out along shallowest axis
          const dl = px - w.x;
          const dr = w.x + w.w - px;
          const dt = py - w.y;
          const db = w.y + w.h - py;
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) px = w.x - radius;
          else if (m === dr) px = w.x + w.w + radius;
          else if (m === dt) py = w.y - radius;
          else py = w.y + w.h + radius;
        }
      }
    }
  }
  return { x: px, y: py };
}
