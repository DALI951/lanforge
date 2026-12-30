import {
  RAIL_OFFSET,
  TILE_CRATE,
  TILE_EMPTY,
  TILE_WALL,
  type Direction,
  type PowerUpRate,
  type PowerUpType,
  type TileType
} from './types';

export interface GridDimensions {
  width: number;
  height: number;
}

export function getGridDimensions(playerCount: number): GridDimensions {
  if (playerCount <= 4) return { width: 13, height: 11 };
  if (playerCount <= 7) return { width: 17, height: 13 };
  return { width: 21, height: 15 };
}

export function tileIndex(x: number, y: number, width: number): number {
  return y * width + x;
}

export function inBounds(x: number, y: number, width: number, height: number): boolean {
  return x >= 0 && y >= 0 && x < width && y < height;
}

export function getTile(tiles: Uint8Array, x: number, y: number, width: number, height: number): TileType {
  if (!inBounds(x, y, width, height)) return TILE_WALL;
  return tiles[y * width + x] as TileType;
}

export function isSolidTile(t: TileType): boolean {
  return t === TILE_WALL || t === TILE_CRATE || t === 3;
}

/**
 * Returns well-spaced odd-coordinate spawn tiles for up to 10 players.
 * Every spawn sits cleanly on an odd (x, y) intersection away from steel pillars.
 */
export function getSpawnPoints(width: number, height: number): { x: number; y: number }[] {
  const maxX = width - 2; // odd
  const maxY = height - 2; // odd

  if (width === 13 && height === 11) {
    return [
      { x: 1, y: 1 },
      { x: maxX, y: maxY },
      { x: maxX, y: 1 },
      { x: 1, y: maxY },
      { x: 7, y: 1 },
      { x: 5, y: maxY },
      { x: 1, y: 5 },
      { x: maxX, y: 5 },
      { x: 5, y: 5 },
      { x: 7, y: 5 }
    ];
  }

  if (width === 17 && height === 13) {
    return [
      { x: 1, y: 1 },
      { x: maxX, y: maxY },
      { x: maxX, y: 1 },
      { x: 1, y: maxY },
      { x: 9, y: 1 },
      { x: 7, y: maxY },
      { x: 1, y: 5 },
      { x: maxX, y: 7 },
      { x: 5, y: 5 },
      { x: 11, y: 7 }
    ];
  }

  // 21 x 15
  return [
    { x: 1, y: 1 },
    { x: maxX, y: maxY },
    { x: maxX, y: 1 },
    { x: 1, y: maxY },
    { x: 7, y: 1 },
    { x: 13, y: maxY },
    { x: 13, y: 1 },
    { x: 7, y: maxY },
    { x: 1, y: 7 },
    { x: maxX, y: 7 }
  ];
}

export function generateArena(
  width: number,
  height: number,
  spawns: { x: number; y: number }[],
  powerupRate: PowerUpRate,
  isChaos: boolean,
  seed: number
): { tiles: Uint8Array; hiddenPowerups: Map<number, PowerUpType> } {
  // Deterministic Mulberry32 PRNG for crisp fair layouts
  let s = (seed >>> 0) || 1;
  const rand = () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const tiles = new Uint8Array(width * height);
  const safeSet = new Set<number>();

  // Reserve L-shaped safe pockets around every spawn so no player is ever trapped
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];
  for (const sp of spawns) {
    safeSet.add(tileIndex(sp.x, sp.y, width));
    for (const [dx, dy] of dirs) {
      const nx = sp.x + dx;
      const ny = sp.y + dy;
      if (nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1) {
        if (!(nx % 2 === 0 && ny % 2 === 0)) {
          safeSet.add(tileIndex(nx, ny, width));
          const nx2 = sp.x + dx * 2;
          const ny2 = sp.y + dy * 2;
          if (nx2 > 0 && ny2 > 0 && nx2 < width - 1 && ny2 < height - 1) {
            if (!(nx2 % 2 === 0 && ny2 % 2 === 0)) {
              safeSet.add(tileIndex(nx2, ny2, width));
            }
          }
        }
      }
    }
  }

  const crateIndices: number[] = [];
  const crateDensity = isChaos ? 0.68 : 0.74;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = tileIndex(x, y, width);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        tiles[idx] = TILE_WALL;
      } else if (x % 2 === 0 && y % 2 === 0) {
        tiles[idx] = TILE_WALL;
      } else if (safeSet.has(idx)) {
        tiles[idx] = TILE_EMPTY;
      } else if (rand() < crateDensity) {
        tiles[idx] = TILE_CRATE;
        crateIndices.push(idx);
      } else {
        tiles[idx] = TILE_EMPTY;
      }
    }
  }

  // Shuffle crate indices to seed hidden power-ups fairly
  for (let i = crateIndices.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = crateIndices[i];
    crateIndices[i] = crateIndices[j];
    crateIndices[j] = tmp;
  }

  const hiddenPowerups = new Map<number, PowerUpType>();
  const dropChance =
    powerupRate === 'Low' ? 0.3 : powerupRate === 'Overdrive' ? 0.78 : isChaos ? 0.68 : 0.5;
  const targetCount = Math.floor(crateIndices.length * dropChance);

  // Weighted pool favoring classic fun upgrades + occasional hilarious skull curse
  const pool: { type: PowerUpType; w: number }[] =
    powerupRate === 'Overdrive'
      ? [
          { type: 'bomb', w: 24 },
          { type: 'fire', w: 24 },
          { type: 'speed', w: 16 },
          { type: 'kick', w: 12 },
          { type: 'remote', w: 10 },
          { type: 'shield', w: 8 },
          { type: 'skull', w: 6 }
        ]
      : powerupRate === 'Low'
        ? [
            { type: 'bomb', w: 30 },
            { type: 'fire', w: 30 },
            { type: 'speed', w: 18 },
            { type: 'kick', w: 8 },
            { type: 'remote', w: 6 },
            { type: 'shield', w: 5 },
            { type: 'skull', w: 3 }
          ]
        : [
            { type: 'bomb', w: 26 },
            { type: 'fire', w: 26 },
            { type: 'speed', w: 16 },
            { type: 'kick', w: 11 },
            { type: 'remote', w: 8 },
            { type: 'shield', w: 7 },
            { type: 'skull', w: 6 }
          ];

  const totalW = pool.reduce((acc, item) => acc + item.w, 0);
  const pickPowerup = (): PowerUpType => {
    let r = rand() * totalW;
    for (const item of pool) {
      r -= item.w;
      if (r <= 0) return item.type;
    }
    return 'bomb';
  };

  for (let i = 0; i < targetCount; i++) {
    hiddenPowerups.set(crateIndices[i], pickPowerup());
  }

  return { tiles, hiddenPowerups };
}

/**
 * Generates clockwise inward spiral coordinates for sudden-death falling iron blocks.
 * Leaves the single center tile open so the final showdown stays dramatic!
 */
export function buildSuddenDeathSpiral(width: number, height: number): { x: number; y: number }[] {
  const order: { x: number; y: number }[] = [];
  let left = 1;
  let right = width - 2;
  let top = 1;
  let bottom = height - 2;

  while (left <= right && top <= bottom) {
    for (let x = left; x <= right; x++) order.push({ x, y: top });
    for (let y = top + 1; y <= bottom; y++) order.push({ x: right, y });
    if (bottom > top) {
      for (let x = right - 1; x >= left; x--) order.push({ x, y: bottom });
    }
    if (right > left) {
      for (let y = bottom - 1; y > top; y--) order.push({ x: left, y });
    }
    left++;
    right--;
    top++;
    bottom--;
  }

  // Keep the innermost 3 tiles open for a frantic last-stand duel
  return order.slice(0, Math.max(0, order.length - 3));
}

export function getRailPerimeter(width: number, height: number): number {
  const spanX = width + RAIL_OFFSET * 2;
  const spanY = height + RAIL_OFFSET * 2;
  return 2 * spanX + 2 * spanY;
}

export function normalizeRailDist(dist: number, width: number, height: number): number {
  const p = getRailPerimeter(width, height);
  return ((dist % p) + p) % p;
}

export function railDistToWorld(
  dist: number,
  width: number,
  height: number
): { x: number; y: number; side: 'top' | 'right' | 'bottom' | 'left'; inwardDir: Direction } {
  const spanX = width + RAIL_OFFSET * 2;
  const spanY = height + RAIL_OFFSET * 2;
  const d = normalizeRailDist(dist, width, height);

  if (d < spanX) {
    return { x: -RAIL_OFFSET + d, y: -RAIL_OFFSET, side: 'top', inwardDir: 2 };
  }
  if (d < spanX + spanY) {
    return { x: width + RAIL_OFFSET, y: -RAIL_OFFSET + (d - spanX), side: 'right', inwardDir: 3 };
  }
  if (d < 2 * spanX + spanY) {
    return { x: width + RAIL_OFFSET - (d - spanX - spanY), y: height + RAIL_OFFSET, side: 'bottom', inwardDir: 0 };
  }
  return { x: -RAIL_OFFSET, y: height + RAIL_OFFSET - (d - 2 * spanX - spanY), side: 'left', inwardDir: 1 };
}

/**
 * Computes the screen-intuitive delta along the perimeter track given player dx, dy.
 */
export function railInputDelta(
  side: 'top' | 'right' | 'bottom' | 'left',
  dx: number,
  dy: number
): number {
  if (side === 'top') return dx !== 0 ? dx : dy * 0.6;
  if (side === 'right') return dy !== 0 ? dy : -dx * 0.6;
  if (side === 'bottom') return dx !== 0 ? -dx : -dy * 0.6;
  return dy !== 0 ? -dy : dx * 0.6;
}

/**
 * Converts a ghost rail cart position into an inward arena landing tile (avoiding walls/pillars).
 */
export function ghostTargetTile(
  dist: number,
  tiles: Uint8Array,
  width: number,
  height: number
): { tx: number; ty: number } {
  const { x, y, side } = railDistToWorld(dist, width, height);

  let cx = Math.max(1, Math.min(width - 2, Math.floor(x)));
  let cy = Math.max(1, Math.min(height - 2, Math.floor(y)));

  // Snap perpendicular axis off steel pillar row/column so bombs land inside usable corridors
  if (side === 'top' || side === 'bottom') {
    if (cx % 2 === 0) cx = cx + 1 <= width - 2 ? cx + 1 : cx - 1;
    const step = side === 'top' ? 1 : -1;
    const base = side === 'top' ? 1 : height - 2;
    const depths = [2, 3, 1, 4, 5];
    for (const d of depths) {
      const ty = base + step * d;
      if (ty >= 1 && ty <= height - 2 && getTile(tiles, cx, ty, width, height) !== TILE_WALL && getTile(tiles, cx, ty, width, height) !== 3) {
        return { tx: cx, ty };
      }
    }
    return { tx: cx, ty: base };
  }

  if (cy % 2 === 0) cy = cy + 1 <= height - 2 ? cy + 1 : cy - 1;
  const step = side === 'left' ? 1 : -1;
  const base = side === 'left' ? 1 : width - 2;
  const depths = [2, 3, 1, 4, 5];
  for (const d of depths) {
    const tx = base + step * d;
    if (tx >= 1 && tx <= width - 2 && getTile(tiles, tx, cy, width, height) !== TILE_WALL && getTile(tiles, tx, cy, width, height) !== 3) {
      return { tx, ty: cy };
    }
  }
  return { tx: base, ty: cy };
}

export function dirVector(dir: Direction): { dx: number; dy: number } {
  if (dir === 0) return { dx: 0, dy: -1 };
  if (dir === 1) return { dx: 1, dy: 0 };
  if (dir === 2) return { dx: 0, dy: 1 };
  return { dx: -1, dy: 0 };
}

export function deltaToDir(dx: number, dy: number, fallback: Direction): Direction {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
  if (Math.abs(dy) > 0) return dy > 0 ? 2 : 0;
  return fallback;
}

export function encodeTiles(tiles: Uint8Array): string {
  let out = '';
  for (let i = 0; i < tiles.length; i++) out += tiles[i];
  return out;
}

export function decodeTiles(encoded: string): Uint8Array {
  const arr = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i++) {
    const c = encoded.charCodeAt(i) - 48;
    arr[i] = c >= 0 && c <= 3 ? c : 0;
  }
  return arr;
}
