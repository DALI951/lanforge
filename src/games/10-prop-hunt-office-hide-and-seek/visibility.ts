import type { DoorState, Rect, Segment, Vec2 } from './types';

export function rectToSegments(r: Rect): Segment[] {
  return [
    { x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y },
    { x1: r.x + r.w, y1: r.y, x2: r.x + r.w, y2: r.y + r.h },
    { x1: r.x + r.w, y1: r.y + r.h, x2: r.x, y2: r.y + r.h },
    { x1: r.x, y1: r.y + r.h, x2: r.x, y2: r.y }
  ];
}

export function getDoorRect(d: DoorState): Rect {
  const thick = 10;
  if (d.openAmt > 0.55) {
    // Swung open out of the doorway axis
    if (d.orientation === 'h') {
      return {
        x: d.x - thick / 2,
        y: d.openDir > 0 ? d.y : d.y - d.w,
        w: thick,
        h: d.w
      };
    }
    return {
      x: d.openDir > 0 ? d.x : d.x - d.w,
      y: d.y - thick / 2,
      w: d.w,
      h: thick
    };
  }
  if (d.orientation === 'h') {
    return { x: d.x, y: d.y - thick / 2, w: d.w, h: thick };
  }
  return { x: d.x - thick / 2, y: d.y, w: thick, h: d.w };
}

export function getDoorSegments(d: DoorState): Segment[] {
  if (d.openAmt > 0.45) return [];
  if (d.orientation === 'h') {
    return [{ x1: d.x, y1: d.y, x2: d.x + d.w, y2: d.y }];
  }
  return [{ x1: d.x, y1: d.y, x2: d.x, y2: d.y + d.w }];
}

const wallSegmentCache = new WeakMap<Rect[], Segment[]>();

export function buildOcclusionSegments(walls: Rect[], doors: DoorState[]): Segment[] {
  let base = wallSegmentCache.get(walls);
  if (!base) {
    base = [];
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      base.push(
        { x1: w.x, y1: w.y, x2: w.x + w.w, y2: w.y },
        { x1: w.x + w.w, y1: w.y, x2: w.x + w.w, y2: w.y + w.h },
        { x1: w.x + w.w, y1: w.y + w.h, x2: w.x, y2: w.y + w.h },
        { x1: w.x, y1: w.y + w.h, x2: w.x, y2: w.y }
      );
    }
    wallSegmentCache.set(walls, base);
  }

  let closedDoors = 0;
  for (let i = 0; i < doors.length; i++) {
    if (!doors[i].open && doors[i].openAmt < 0.45) closedDoors++;
  }
  if (closedDoors === 0) return base;

  const segs = base.slice();
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (!d.open && d.openAmt < 0.45) {
      if (d.orientation === 'h') {
        segs.push({ x1: d.x, y1: d.y, x2: d.x + d.w, y2: d.y });
      } else {
        segs.push({ x1: d.x, y1: d.y, x2: d.x, y2: d.y + d.w });
      }
    }
  }
  return segs;
}

/**
 * Ray-segment intersection with fast AABB range rejection. Returns ray distance t in [0, maxDist] or maxDist.
 */
export function castRay(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  segments: Segment[]
): number {
  let closest = maxDist;
  const minX = ox - maxDist;
  const maxX = ox + maxDist;
  const minY = oy - maxDist;
  const maxY = oy + maxDist;

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    // Fast AABB reject skips ~75-90% of distant walls before division
    if (
      (s.x1 < minX && s.x2 < minX) ||
      (s.x1 > maxX && s.x2 > maxX) ||
      (s.y1 < minY && s.y2 < minY) ||
      (s.y1 > maxY && s.y2 > maxY)
    ) {
      continue;
    }
    const sx = s.x2 - s.x1;
    const sy = s.y2 - s.y1;
    const denom = dx * sy - dy * sx;
    if (denom > -1e-7 && denom < 1e-7) continue;
    const qx = s.x1 - ox;
    const qy = s.y1 - oy;
    const t = (qx * sy - qy * sx) / denom;
    if (t < 0 || t >= closest) continue;
    const u = (qx * dy - qy * dx) / denom;
    if (u >= 0 && u <= 1) {
      closest = t;
    }
  }
  return closest;
}

/**
 * Returns ray distance hitting a circle (for Tag Blaster hit detection).
 */
export function rayCircleDist(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number,
  maxDist: number
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  let disc = b * b - 4 * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  const t1 = (-b - disc) * 0.5;
  if (t1 >= 0 && t1 <= maxDist) return t1;
  const t2 = (-b + disc) * 0.5;
  if (t2 >= 0 && t2 <= maxDist) return 0; // already inside
  return null;
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDiff(a: number, b: number): number {
  return normalizeAngle(a - b);
}

/**
 * Real-time line-of-sight check between two points against walls & closed doors.
 */
export function hasLineOfSight(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments: Segment[]
): boolean {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const dist = Math.hypot(vx, vy);
  if (dist < 1e-4) return true;
  const hit = castRay(x1, y1, vx / dist, vy / dist, dist - 2, segments);
  return hit >= dist - 2.5;
}

/**
 * Builds a smooth raycasted flashlight/scanner cone polygon occluded by walls & closed doors.
 */
export function computeVisibilityCone(
  ox: number,
  oy: number,
  facingAngle: number,
  halfFov: number,
  range: number,
  segments: Segment[],
  steps = 44
): Vec2[] {
  const pts: Vec2[] = [{ x: ox, y: oy }];
  for (let i = 0; i <= steps; i++) {
    const a = facingAngle - halfFov + (i / steps) * (halfFov * 2);
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const d = castRay(ox, oy, dx, dy, range, segments);
    pts.push({ x: ox + dx * d, y: oy + dy * d });
  }
  return pts;
}

/**
 * Computes a short 360-degree ambient awareness polygon so Seekers see close walls.
 */
export function computeAmbientPolygon(
  ox: number,
  oy: number,
  range: number,
  segments: Segment[],
  steps = 32
): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const d = castRay(ox, oy, dx, dy, range, segments);
    pts.push({ x: ox + dx * d, y: oy + dy * d });
  }
  return pts;
}

/**
 * Resolve circle vs axis-aligned rectangle collision cleanly.
 */
export function resolveCircleRect(
  pos: Vec2,
  radius: number,
  rect: Rect
): boolean {
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) return false;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const overlap = radius - dist;
    pos.x += (dx / dist) * overlap;
    pos.y += (dy / dist) * overlap;
    return true;
  }

  // Center is inside rect — push out shortest axis
  const left = pos.x - rect.x;
  const right = rect.x + rect.w - pos.x;
  const top = pos.y - rect.y;
  const bottom = rect.y + rect.h - pos.y;
  const m = Math.min(left, right, top, bottom);
  if (m === left) pos.x = rect.x - radius;
  else if (m === right) pos.x = rect.x + rect.w + radius;
  else if (m === top) pos.y = rect.y - radius;
  else pos.y = rect.y + rect.h + radius;
  return true;
}

/**
 * Find closest wall snap angle (0, 90, 180, 270 deg) for flush disguise locking.
 */
export function snapAngleTo90(angle: number): number {
  const step = Math.PI / 2;
  return Math.round(angle / step) * step;
}

export function isPointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/**
 * Determine whether a target point lies inside a Seeker's active vision cone (with wall occlusion).
 */
export function isPointInSeekerVision(
  sx: number,
  sy: number,
  sAngle: number,
  tx: number,
  ty: number,
  segments: Segment[],
  coneRange = 355,
  halfFov = 0.68,
  ambientRange = 76
): boolean {
  const dist = Math.hypot(tx - sx, ty - sy);
  if (dist > coneRange) return false;
  if (dist > ambientRange) {
    const dir = Math.atan2(ty - sy, tx - sx);
    if (Math.abs(angleDiff(dir, sAngle)) > halfFov) return false;
  }
  return hasLineOfSight(sx, sy, tx, ty, segments);
}
