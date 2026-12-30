import { HEX_RING_RADIUS, HEX_SIZE } from './types';

export interface HexTileMeta {
  index: number;
  q: number;
  r: number;
  x: number;
  y: number;
  distFromCenter: number;
  neighbors: number[];
}

const SQRT3 = Math.sqrt(3);
const GRID_SPAN = HEX_RING_RADIUS * 2 + 1;

// Pointy-top hex axial directions
const AXIAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1]
];

export const HEX_TILES: HexTileMeta[] = [];
const axialLookup = new Int16Array(GRID_SPAN * GRID_SPAN).fill(-1);

// Build all hex tiles within ring radius R
{
  let idx = 0;
  for (let r = -HEX_RING_RADIUS; r <= HEX_RING_RADIUS; r++) {
    const qMin = Math.max(-HEX_RING_RADIUS, -r - HEX_RING_RADIUS);
    const qMax = Math.min(HEX_RING_RADIUS, -r + HEX_RING_RADIUS);
    for (let q = qMin; q <= qMax; q++) {
      const x = HEX_SIZE * SQRT3 * (q + r * 0.5);
      const y = HEX_SIZE * 1.5 * r;
      const distFromCenter = Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));
      HEX_TILES.push({
        index: idx,
        q,
        r,
        x,
        y,
        distFromCenter,
        neighbors: []
      });
      axialLookup[(r + HEX_RING_RADIUS) * GRID_SPAN + (q + HEX_RING_RADIUS)] = idx;
      idx++;
    }
  }

  // Precompute neighbor index lists for O(1) graph traversal & AI
  for (let i = 0; i < HEX_TILES.length; i++) {
    const tile = HEX_TILES[i];
    for (let d = 0; d < 6; d++) {
      const nq = tile.q + AXIAL_DIRS[d][0];
      const nr = tile.r + AXIAL_DIRS[d][1];
      const nIdx = getTileIndexByAxial(nq, nr);
      if (nIdx !== -1) {
        tile.neighbors.push(nIdx);
      }
    }
  }
}

export const TILES_PER_LAYER = HEX_TILES.length; // 127 for radius 6
export const ARENA_OUTER_RADIUS = HEX_SIZE * SQRT3 * (HEX_RING_RADIUS + 0.65);

/** O(1) axial coordinate -> tile index lookup (-1 if outside hex arena) */
export function getTileIndexByAxial(q: number, r: number): number {
  if (
    q < -HEX_RING_RADIUS ||
    q > HEX_RING_RADIUS ||
    r < -HEX_RING_RADIUS ||
    r > HEX_RING_RADIUS
  ) {
    return -1;
  }
  return axialLookup[(r + HEX_RING_RADIUS) * GRID_SPAN + (q + HEX_RING_RADIUS)];
}

/** O(1) world (x, y) -> hex tile index lookup using pointy-top fractional axial + cube rounding */
export function getTileIndexAtWorld(x: number, y: number): number {
  const fq = ((SQRT3 / 3) * x - (1 / 3) * y) / HEX_SIZE;
  const fr = ((2 / 3) * y) / HEX_SIZE;
  const fs = -fq - fr;

  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);

  const qDiff = Math.abs(rq - fq);
  const rDiff = Math.abs(rr - fr);
  const sDiff = Math.abs(rs - fs);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }

  return getTileIndexByAxial(rq, rr);
}

/** Precomputed unit pointy-top hex corner offsets (scaled by 0.94 for crisp inter-tile gap) */
export const HEX_CORNERS: ReadonlyArray<readonly [number, number]> = Array.from(
  { length: 6 },
  (_, i) => {
    const angle = (Math.PI / 180) * (60 * i - 30);
    return [Math.cos(angle) * HEX_SIZE * 0.94, Math.sin(angle) * HEX_SIZE * 0.94] as const;
  }
);
