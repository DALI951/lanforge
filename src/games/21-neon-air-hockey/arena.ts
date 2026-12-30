import {
  POLY_GOAL_RATIO,
  POLY_RADIUS,
  type PolygonEdge,
  type Vec2
} from './types';

export function buildPolygonEdges(sides: number, radius = POLY_RADIUS): PolygonEdge[] {
  const n = Math.max(3, Math.min(10, Math.round(sides)));
  const edges: PolygonEdge[] = [];
  // Orient so edge 0 sits cleanly along the bottom spanning left -> right (tx = +1, ny = -1)
  const step = (Math.PI * 2) / n;
  const startAngle = Math.PI / 2 + step / 2;

  const verts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = startAngle - i * step;
    verts.push({
      x: Math.cos(a) * radius,
      y: Math.sin(a) * radius
    });
  }

  for (let i = 0; i < n; i++) {
    const v1 = verts[i];
    const v2 = verts[(i + 1) % n];
    const dx = v2.x - v1.x;
    const dy = v2.y - v1.y;
    const length = Math.hypot(dx, dy);
    const tx = dx / length;
    const ty = dy / length;
    const mx = (v1.x + v2.x) * 0.5;
    const my = (v1.y + v2.y) * 0.5;

    // Inward normal points toward (0, 0)
    let nx = -ty;
    let ny = tx;
    if (nx * -mx + ny * -my < 0) {
      nx = -nx;
      ny = -ny;
    }

    const goalHalfLen = (length * POLY_GOAL_RATIO) * 0.5;
    const postLen = (length - goalHalfLen * 2) * 0.5;

    edges.push({
      index: i,
      x1: v1.x,
      y1: v1.y,
      x2: v2.x,
      y2: v2.y,
      mx,
      my,
      tx,
      ty,
      nx,
      ny,
      length,
      goalHalfLen,
      postLen,
      gx1: mx - tx * goalHalfLen,
      gy1: my - ty * goalHalfLen,
      gx2: mx + tx * goalHalfLen,
      gy2: my + ty * goalHalfLen
    });
  }

  return edges;
}

export function getPolygonPaddleHalfLength(edgeLength: number, sides: number): number {
  // Generous yet skill-testing paddle width that scales with polygon edge length
  const ratio = sides <= 4 ? 0.19 : sides <= 6 ? 0.22 : 0.25;
  return Math.max(36, Math.min(82, edgeLength * ratio));
}

export function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { x: number; y: number; t: number; distSq: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx, y: cy, t, distSq: dx * dx + dy * dy };
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
