import type { CycleState, GameModeId, RibbonVertex } from './types';

export interface SolidSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ownerIdx: number;
  ownerTeam: 'A' | 'B' | 'FFA';
  isLiveHeadSeg: boolean;
}

export function isWallSolidForCycle(
  mover: CycleState,
  owner: CycleState,
  mode: GameModeId
): boolean {
  if (!owner.alive && owner.deadFadeTimer <= 0) return false;
  if (mode === 'Team Ribbons' && mover.idx !== owner.idx && mover.team === owner.team) {
    return false; // Teammate trails are safe to cross!
  }
  return true;
}

/**
 * Axis-aligned swept segment collision test against a single wall segment.
 * Both segments are axis-aligned (horizontal or vertical), which makes the
 * check exact, fast, and immune to tunneling at any speed!
 */
export function sweptHitsSegment(
  px: number,
  py: number,
  nx: number,
  ny: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number,
  eps: number
): boolean {
  const mMinX = Math.min(px, nx);
  const mMaxX = Math.max(px, nx);
  const mMinY = Math.min(py, ny);
  const mMaxY = Math.max(py, ny);

  const wMinX = Math.min(sx1, sx2) - eps;
  const wMaxX = Math.max(sx1, sx2) + eps;
  const wMinY = Math.min(sy1, sy2) - eps;
  const wMaxY = Math.max(sy1, sy2) + eps;

  return mMaxX >= wMinX && mMinX <= wMaxX && mMaxY >= wMinY && mMinY <= wMaxY;
}

export interface RibbonHitResult {
  hit: boolean;
  ownerIdx: number;
  isSelf: boolean;
}

/**
 * Checks if moving from (px, py) -> (nx, ny) collides with any active solid ribbon.
 * Skips the mover's own active trailing segment and immediate perpendicular segment
 * so tight 1-cell U-turns never trigger false self-collisions.
 */
export function checkRibbonCollision(
  mover: CycleState,
  px: number,
  py: number,
  nx: number,
  ny: number,
  cycles: CycleState[],
  mode: GameModeId,
  eps = 0.24
): RibbonHitResult {
  for (let i = 0; i < cycles.length; i++) {
    const owner = cycles[i];
    if (!isWallSolidForCycle(mover, owner, mode)) continue;

    const verts = owner.vertices;
    const isSelf = owner.idx === mover.idx;
    const vCount = verts.length;

    // For own trail, skip the last finalized segment perpendicular to current heading
    // (indices vCount-2 -> vCount-1) and the live tail (vCount-1 -> head).
    // For enemy trails, check all finalized segments AND live tail.
    const maxFinalSeg = isSelf ? vCount - 2 : vCount - 1;

    for (let k = 0; k < maxFinalSeg; k++) {
      const a = verts[k];
      const b = verts[k + 1];
      if (b.gap) continue; // Phase-jump gap is non-solid!
      if (Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) < 0.001) continue;

      if (sweptHitsSegment(px, py, nx, ny, a.x, a.y, b.x, b.y, eps)) {
        return { hit: true, ownerIdx: owner.idx, isSelf };
      }
    }

    // Check enemy's live segment from last vertex to current head (if alive & grounded)
    if (!isSelf && owner.alive && owner.jumpTimer <= 0 && vCount > 0) {
      const last = verts[vCount - 1];
      // Trim a small cap off the very front of the enemy's live head so head-on checks
      // are cleanly adjudicated by head-to-head distance instead of asymmetric order bias.
      let hx = owner.x;
      let hy = owner.y;
      const dx = hx - last.x;
      const dy = hy - last.y;
      const segLen = Math.hypot(dx, dy);
      if (segLen > 0.45) {
        const trim = 0.32;
        hx = last.x + (dx / segLen) * (segLen - trim);
        hy = last.y + (dy / segLen) * (segLen - trim);
        if (sweptHitsSegment(px, py, nx, ny, last.x, last.y, hx, hy, eps)) {
          return { hit: true, ownerIdx: owner.idx, isSelf: false };
        }
      }
    }
  }

  return { hit: false, ownerIdx: -1, isSelf: false };
}

/**
 * Checks if a stationary point (x, y) is dangerously close to any solid ribbon
 * (used for Phase-Jump touchdown safety extension).
 */
export function pointOverlapsRibbon(
  mover: CycleState,
  x: number,
  y: number,
  cycles: CycleState[],
  mode: GameModeId,
  eps = 0.44
): boolean {
  return checkRibbonCollision(mover, x, y, x, y, cycles, mode, eps).hit;
}

/**
 * Detects whether a cycle is riding parallel near an ENEMY ribbon wall (Slipstream Surfing).
 * Returns the nearest qualifying point on the wall so the renderer can draw spark arcs!
 */
export function findSlipstreamWall(
  mover: CycleState,
  cycles: CycleState[],
  mode: GameModeId,
  range: number
): { active: boolean; wallX: number; wallY: number; dist: number } {
  const isHoriz = mover.dir === 1 || mover.dir === 3;
  let bestDist = range + 0.001;
  let bestX = mover.x;
  let bestY = mover.y;
  let found = false;

  for (let i = 0; i < cycles.length; i++) {
    const owner = cycles[i];
    if (owner.idx === mover.idx) continue;
    if (!owner.alive && owner.deadFadeTimer <= 0) continue;
    if (mode === 'Team Ribbons' && mover.team === owner.team) continue;

    const verts = owner.vertices;
    const checkSeg = (ax: number, ay: number, bx: number, by: number) => {
      const segHoriz = Math.abs(ay - by) < 0.05;
      // Only parallel walls create aerodynamic slipstream drafting!
      if (segHoriz !== isHoriz) return;

      if (isHoriz) {
        const minX = Math.min(ax, bx) - 0.5;
        const maxX = Math.max(ax, bx) + 0.5;
        if (mover.x < minX || mover.x > maxX) return;
        const d = Math.abs(mover.y - ay);
        if (d > 0.2 && d < bestDist) {
          bestDist = d;
          bestX = mover.x;
          bestY = ay;
          found = true;
        }
      } else {
        const minY = Math.min(ay, by) - 0.5;
        const maxY = Math.max(ay, by) + 0.5;
        if (mover.y < minY || mover.y > maxY) return;
        const d = Math.abs(mover.x - ax);
        if (d > 0.2 && d < bestDist) {
          bestDist = d;
          bestX = ax;
          bestY = mover.y;
          found = true;
        }
      }
    };

    for (let k = 0; k < verts.length - 1; k++) {
      const a = verts[k];
      const b = verts[k + 1];
      if (b.gap) continue;
      checkSeg(a.x, a.y, b.x, b.y);
    }

    if (owner.alive && owner.jumpTimer <= 0 && verts.length > 0) {
      const last = verts[verts.length - 1];
      checkSeg(last.x, last.y, owner.x, owner.y);
    }
  }

  return { active: found, wallX: bestX, wallY: bestY, dist: found ? bestDist : 0 };
}

/**
 * Computes total polyline arc length (ignoring phase gaps for snake tail retraction).
 */
export function computeRibbonLength(verts: RibbonVertex[], headX: number, headY: number): number {
  let len = 0;
  for (let i = 0; i < verts.length - 1; i++) {
    len += Math.hypot(verts[i + 1].x - verts[i].x, verts[i + 1].y - verts[i].y);
  }
  if (verts.length > 0) {
    const last = verts[verts.length - 1];
    len += Math.hypot(headX - last.x, headY - last.y);
  }
  return len;
}

/**
 * Trims oldest vertices from the cycle's trail so its length never exceeds maxTail
 * (used for Endless Tail mode).
 */
export function trimRibbonToLength(cycle: CycleState, maxTail: number): void {
  if (!Number.isFinite(maxTail) || cycle.vertices.length < 1) return;
  let total = computeRibbonLength(cycle.vertices, cycle.x, cycle.y);
  let excess = total - maxTail;
  while (excess > 0.001 && cycle.vertices.length >= 2) {
    const a = cycle.vertices[0];
    const b = cycle.vertices[1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen <= excess + 0.001) {
      cycle.vertices.shift();
      excess -= segLen;
    } else {
      const ratio = excess / segLen;
      a.x += dx * ratio;
      a.y += dy * ratio;
      excess = 0;
    }
  }
}

let cachedOccGrid = new Uint8Array(0);

/**
 * Builds a fast integer occupancy grid for AI flood-fill / Voronoi lookahead.
 * Reuses a module-level typed array to avoid per-think GC churn.
 * Value: 0 = free, 1 = solid obstacle (wall or active ribbon).
 */
export function buildOccupancyGrid(
  arenaW: number,
  arenaH: number,
  cycles: CycleState[],
  mover: CycleState,
  mode: GameModeId
): Uint8Array {
  const w = arenaW + 1;
  const h = arenaH + 1;
  const needed = w * h;
  if (cachedOccGrid.length < needed) {
    cachedOccGrid = new Uint8Array(needed);
  } else {
    cachedOccGrid.fill(0, 0, needed);
  }
  const grid = cachedOccGrid;

  // Outer arena walls
  for (let x = 0; x <= arenaW; x++) {
    grid[x] = 1;
    grid[arenaH * w + x] = 1;
  }
  for (let y = 0; y <= arenaH; y++) {
    grid[y * w] = 1;
    grid[y * w + arenaW] = 1;
  }

  const stampSegment = (ax: number, ay: number, bx: number, by: number) => {
    const x1 = Math.max(0, Math.min(arenaW, Math.round(ax)));
    const y1 = Math.max(0, Math.min(arenaH, Math.round(ay)));
    const x2 = Math.max(0, Math.min(arenaW, Math.round(bx)));
    const y2 = Math.max(0, Math.min(arenaH, Math.round(by)));
    if (x1 === x2) {
      const lo = Math.min(y1, y2);
      const hi = Math.max(y1, y2);
      for (let y = lo; y <= hi; y++) grid[y * w + x1] = 1;
    } else if (y1 === y2) {
      const lo = Math.min(x1, x2);
      const hi = Math.max(x1, x2);
      const row = y1 * w;
      for (let x = lo; x <= hi; x++) grid[row + x] = 1;
    }
  };

  for (let i = 0; i < cycles.length; i++) {
    const c = cycles[i];
    if (!isWallSolidForCycle(mover, c, mode)) continue;
    const verts = c.vertices;
    for (let k = 0; k < verts.length - 1; k++) {
      if (verts[k + 1].gap) continue;
      stampSegment(verts[k].x, verts[k].y, verts[k + 1].x, verts[k + 1].y);
    }
    if (c.alive && c.jumpTimer <= 0 && verts.length > 0) {
      const last = verts[verts.length - 1];
      stampSegment(last.x, last.y, c.x, c.y);
    }
  }

  return grid;
}
