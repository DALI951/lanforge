import type { SmokeCloud, StrikeMapId } from './types';

export interface SpawnPoint {
  x: number;
  y: number;
  yaw: number;
}

export interface BombSiteZone {
  id: 'A' | 'B';
  x: number;
  y: number;
  radius: number;
}

export interface Waypoint {
  x: number;
  y: number;
  tag?: 'A' | 'B' | 'mid' | 'ct' | 't';
  neighbors: number[];
}

export interface MapTheme {
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  floorNear: [number, number, number];
  floorFar: [number, number, number];
  fogColor: [number, number, number];
  sunDir: number; // angle for subtle directional wall lighting
}

export interface TacticalMap {
  id: StrikeMapId;
  w: number;
  h: number;
  grid: Uint8Array;
  ctSpawns: SpawnPoint[];
  tSpawns: SpawnPoint[];
  ffaSpawns: SpawnPoint[];
  siteA: BombSiteZone;
  siteB: BombSiteZone;
  waypoints: Waypoint[];
  theme: MapTheme;
}

// Tile Legend:
// 0 = Open floor
// 1 = Sandstone / Main Wall
// 2 = Concrete / Brick Arch Wall
// 3 = Wooden Tactical Crate (cover)
// 4 = Steel Double Door / Shutter
// 5 = Bombsite A Marked Wall
// 6 = Bombsite B Marked Wall
// 7 = Dark Reinforced Pillar / Trim

function parseMapGrid(rows: string[]): { w: number; h: number; grid: Uint8Array } {
  const h = rows.length;
  const w = rows[0].length;
  const grid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x] || '#';
      let v = 0;
      if (ch === '#') v = 1;
      else if (ch === '2') v = 2;
      else if (ch === 'C') v = 3;
      else if (ch === 'D') v = 4;
      else if (ch === 'A') v = 5;
      else if (ch === 'B') v = 6;
      else if (ch === 'P') v = 7;
      grid[y * w + x] = v;
    }
  }
  return { w, h, grid };
}

// 1. DUST YARD (24x24): Classic 3-lane Dust2-inspired layout
// North = CT Spawn, South = T Spawn
// West = B-Site + B-Tunnels, Center = Mid + Double Doors, East = A-Long + Catwalk + A-Site
const DUST_YARD_ROWS = [
  '########################',
  '#B....#..........#....A#',
  '#..C..#..2....2..#..C..#',
  '#.....D..........D.....#',
  '#..C..#..........#..C..#',
  '#.....#....CC....#.....#',
  '###.###..........###.###',
  '#.....#..P....P..#.....#',
  '#..P..#..........#..P..#',
  '#.....D....##....D.....#',
  '#.....#....##....#.....#',
  '#..C..#..........#..C..#',
  '#.....###..##..###.....#',
  '#......................#',
  '#..C..###..##..###..C..#',
  '#.....#..........#.....#',
  '#.....#..C....C..#.....#',
  '#..P..#..........#..P..#',
  '###.###..P....P..###.###',
  '#......................#',
  '#....C............C....#',
  '#......................#',
  '#......2........2......#',
  '########################'
];

// 2. WAREHOUSE (24x24): Industrial cargo depot with crate lanes, flanking halls & twin sites
const WAREHOUSE_ROWS = [
  '222222222222222222222222',
  '2B......2......2......A2',
  '2..CC...2......2...CC..2',
  '2.......D......D.......2',
  '2..C....2......2....C..2',
  '2.......2..PP..2.......2',
  '222..2222......2222..222',
  '2......................2',
  '2..P...CC......CC...P..2',
  '2......C........C......2',
  '2..D.......PP.......D..2',
  '2..D.......PP.......D..2',
  '2......C........C......2',
  '2..P...CC......CC...P..2',
  '2......................2',
  '222..2222......2222..222',
  '2.......2..CC..2.......2',
  '2..C....2......2....C..2',
  '2.......D......D.......2',
  '2..CC...2......2...CC..2',
  '2......................2',
  '2.......P......P.......2',
  '2......................2',
  '222222222222222222222222'
];

// 3. AIM CROSS (24x24): Symmetric fast-action CS aim arena with crisp sightlines
const AIM_CROSS_ROWS = [
  'PPPPPPPPPPPPPPPPPPPPPPPP',
  'P......................P',
  'P..C....P......P....C..P',
  'P.......P......P.......P',
  'P..A....C......C....B..P',
  'P......................P',
  'P....CC..........CC....P',
  'P......................P',
  'P..P.......##.......P..P',
  'P..P......####......P..P',
  'P.........#..#.........P',
  'P....C....#..#....C....P',
  'P....C....#..#....C....P',
  'P.........#..#.........P',
  'P..P......####......P..P',
  'P..P.......##.......P..P',
  'P......................P',
  'P....CC..........CC....P',
  'P......................P',
  'P..C....C......C....C..P',
  'P.......P......P.......P',
  'P..C....P......P....C..P',
  'P......................P',
  'PPPPPPPPPPPPPPPPPPPPPPPP'
];

function buildWaypoints(coords: Array<[number, number, Waypoint['tag']?]>): Waypoint[] {
  const wps: Waypoint[] = coords.map(([x, y, tag]) => ({ x, y, tag, neighbors: [] }));
  // Connect pairs within reasonable distance
  for (let i = 0; i < wps.length; i++) {
    for (let j = i + 1; j < wps.length; j++) {
      const dx = wps[i].x - wps[j].x;
      const dy = wps[i].y - wps[j].y;
      if (dx * dx + dy * dy <= 72) {
        wps[i].neighbors.push(j);
        wps[j].neighbors.push(i);
      }
    }
  }
  return wps;
}

const DUST_YARD_MAP: TacticalMap = (() => {
  const { w, h, grid } = parseMapGrid(DUST_YARD_ROWS);
  return {
    id: 'Dust Yard',
    w,
    h,
    grid,
    ctSpawns: [
      { x: 10.5, y: 2.5, yaw: Math.PI / 2 },
      { x: 12.0, y: 2.5, yaw: Math.PI / 2 },
      { x: 13.5, y: 2.5, yaw: Math.PI / 2 },
      { x: 11.2, y: 3.8, yaw: Math.PI / 2 },
      { x: 12.8, y: 3.8, yaw: Math.PI / 2 }
    ],
    tSpawns: [
      { x: 9.5, y: 21.5, yaw: -Math.PI / 2 },
      { x: 11.0, y: 21.5, yaw: -Math.PI / 2 },
      { x: 12.5, y: 21.5, yaw: -Math.PI / 2 },
      { x: 14.0, y: 21.5, yaw: -Math.PI / 2 },
      { x: 11.8, y: 20.2, yaw: -Math.PI / 2 }
    ],
    ffaSpawns: [
      { x: 3.5, y: 3.5, yaw: 0.4 },
      { x: 20.5, y: 3.5, yaw: 2.6 },
      { x: 12.0, y: 3.5, yaw: Math.PI / 2 },
      { x: 3.5, y: 13.5, yaw: 0 },
      { x: 20.5, y: 13.5, yaw: Math.PI },
      { x: 12.0, y: 13.5, yaw: -Math.PI / 2 },
      { x: 3.5, y: 20.5, yaw: -0.5 },
      { x: 20.5, y: 20.5, yaw: -2.5 },
      { x: 12.0, y: 21.0, yaw: -Math.PI / 2 },
      { x: 12.0, y: 8.0, yaw: Math.PI / 2 }
    ],
    siteB: { id: 'B', x: 3.5, y: 3.5, radius: 2.3 },
    siteA: { id: 'A', x: 20.5, y: 3.5, radius: 2.3 },
    waypoints: buildWaypoints([
      [12.0, 3.0, 'ct'],
      [3.5, 3.5, 'B'],
      [20.5, 3.5, 'A'],
      [3.5, 7.5],
      [20.5, 7.5],
      [12.0, 7.5, 'mid'],
      [8.5, 11.5, 'mid'],
      [15.5, 11.5, 'mid'],
      [3.5, 13.5],
      [12.0, 13.5, 'mid'],
      [20.5, 13.5],
      [3.5, 19.5],
      [12.0, 19.5, 't'],
      [20.5, 19.5]
    ]),
    theme: {
      skyTop: [62, 112, 178],
      skyHorizon: [218, 196, 158],
      floorNear: [164, 142, 108],
      floorFar: [110, 96, 74],
      fogColor: [182, 165, 136],
      sunDir: 0.7
    }
  };
})();

const WAREHOUSE_MAP: TacticalMap = (() => {
  const { w, h, grid } = parseMapGrid(WAREHOUSE_ROWS);
  return {
    id: 'Warehouse',
    w,
    h,
    grid,
    ctSpawns: [
      { x: 10.5, y: 2.5, yaw: Math.PI / 2 },
      { x: 12.0, y: 2.5, yaw: Math.PI / 2 },
      { x: 13.5, y: 2.5, yaw: Math.PI / 2 },
      { x: 11.2, y: 3.8, yaw: Math.PI / 2 },
      { x: 12.8, y: 3.8, yaw: Math.PI / 2 }
    ],
    tSpawns: [
      { x: 9.5, y: 21.5, yaw: -Math.PI / 2 },
      { x: 11.0, y: 21.5, yaw: -Math.PI / 2 },
      { x: 12.5, y: 21.5, yaw: -Math.PI / 2 },
      { x: 14.0, y: 21.5, yaw: -Math.PI / 2 },
      { x: 12.0, y: 20.0, yaw: -Math.PI / 2 }
    ],
    ffaSpawns: [
      { x: 4.5, y: 3.5, yaw: 0.4 },
      { x: 19.5, y: 3.5, yaw: 2.6 },
      { x: 12.0, y: 3.5, yaw: Math.PI / 2 },
      { x: 5.5, y: 11.5, yaw: 0 },
      { x: 18.5, y: 11.5, yaw: Math.PI },
      { x: 12.0, y: 7.5, yaw: Math.PI / 2 },
      { x: 12.0, y: 14.5, yaw: -Math.PI / 2 },
      { x: 4.5, y: 20.5, yaw: -0.4 },
      { x: 19.5, y: 20.5, yaw: -2.6 },
      { x: 12.0, y: 21.5, yaw: -Math.PI / 2 }
    ],
    siteB: { id: 'B', x: 4.5, y: 3.5, radius: 2.3 },
    siteA: { id: 'A', x: 19.5, y: 3.5, radius: 2.3 },
    waypoints: buildWaypoints([
      [12.0, 3.0, 'ct'],
      [4.5, 3.5, 'B'],
      [19.5, 3.5, 'A'],
      [4.5, 7.5],
      [12.0, 7.5, 'mid'],
      [19.5, 7.5],
      [5.5, 11.5],
      [18.5, 11.5],
      [4.5, 14.5],
      [12.0, 14.5, 'mid'],
      [19.5, 14.5],
      [4.5, 19.5],
      [12.0, 20.5, 't'],
      [19.5, 19.5]
    ]),
    theme: {
      skyTop: [28, 38, 54],
      skyHorizon: [64, 78, 96],
      floorNear: [86, 92, 102],
      floorFar: [52, 56, 64],
      fogColor: [64, 72, 84],
      sunDir: 1.2
    }
  };
})();

const AIM_CROSS_MAP: TacticalMap = (() => {
  const { w, h, grid } = parseMapGrid(AIM_CROSS_ROWS);
  return {
    id: 'Aim Cross',
    w,
    h,
    grid,
    ctSpawns: [
      { x: 9.5, y: 2.5, yaw: Math.PI / 2 },
      { x: 11.5, y: 2.5, yaw: Math.PI / 2 },
      { x: 13.5, y: 2.5, yaw: Math.PI / 2 },
      { x: 10.5, y: 4.5, yaw: Math.PI / 2 },
      { x: 12.5, y: 4.5, yaw: Math.PI / 2 }
    ],
    tSpawns: [
      { x: 9.5, y: 21.5, yaw: -Math.PI / 2 },
      { x: 11.5, y: 21.5, yaw: -Math.PI / 2 },
      { x: 13.5, y: 21.5, yaw: -Math.PI / 2 },
      { x: 10.5, y: 19.5, yaw: -Math.PI / 2 },
      { x: 12.5, y: 19.5, yaw: -Math.PI / 2 }
    ],
    ffaSpawns: [
      { x: 3.5, y: 3.5, yaw: 0.7 },
      { x: 20.5, y: 3.5, yaw: 2.4 },
      { x: 12.0, y: 2.5, yaw: Math.PI / 2 },
      { x: 2.5, y: 12.0, yaw: 0 },
      { x: 21.5, y: 12.0, yaw: Math.PI },
      { x: 7.5, y: 7.5, yaw: 0.7 },
      { x: 16.5, y: 7.5, yaw: 2.4 },
      { x: 7.5, y: 16.5, yaw: -0.7 },
      { x: 16.5, y: 16.5, yaw: -2.4 },
      { x: 12.0, y: 21.5, yaw: -Math.PI / 2 }
    ],
    siteA: { id: 'A', x: 4.5, y: 4.5, radius: 2.2 },
    siteB: { id: 'B', x: 19.5, y: 4.5, radius: 2.2 },
    waypoints: buildWaypoints([
      [12.0, 2.5, 'ct'],
      [4.5, 4.5, 'A'],
      [19.5, 4.5, 'B'],
      [6.5, 7.5],
      [17.5, 7.5],
      [3.0, 12.0],
      [7.5, 12.0, 'mid'],
      [16.5, 12.0, 'mid'],
      [21.0, 12.0],
      [6.5, 16.5],
      [17.5, 16.5],
      [12.0, 21.0, 't']
    ]),
    theme: {
      skyTop: [36, 62, 108],
      skyHorizon: [138, 164, 198],
      floorNear: [112, 118, 128],
      floorFar: [68, 74, 84],
      fogColor: [118, 134, 156],
      sunDir: 0.4
    }
  };
})();

export const MAPS: Record<StrikeMapId, TacticalMap> = {
  'Dust Yard': DUST_YARD_MAP,
  Warehouse: WAREHOUSE_MAP,
  'Aim Cross': AIM_CROSS_MAP
};

export function getMap(id: StrikeMapId): TacticalMap {
  return MAPS[id] || DUST_YARD_MAP;
}

export function isSolidTile(map: TacticalMap, gx: number, gy: number): boolean {
  if (gx < 0 || gy < 0 || gx >= map.w || gy >= map.h) return true;
  return map.grid[gy * map.w + gx] !== 0;
}

export function getTile(map: TacticalMap, gx: number, gy: number): number {
  if (gx < 0 || gy < 0 || gx >= map.w || gy >= map.h) return 1;
  return map.grid[gy * map.w + gx];
}

// Smooth circle vs tile-grid collision resolution
export function resolvePlayerCollision(
  map: TacticalMap,
  x: number,
  y: number,
  radius = 0.28
): { x: number; y: number } {
  let nx = x;
  let ny = y;
  const minGx = Math.floor(nx - radius) - 1;
  const maxGx = Math.floor(nx + radius) + 1;
  const minGy = Math.floor(ny - radius) - 1;
  const maxGy = Math.floor(ny + radius) + 1;

  for (let gy = minGy; gy <= maxGy; gy++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      if (!isSolidTile(map, gx, gy)) continue;
      const closestX = Math.max(gx, Math.min(nx, gx + 1));
      const closestY = Math.max(gy, Math.min(ny, gy + 1));
      const dx = nx - closestX;
      const dy = ny - closestY;
      const distSq = dx * dx + dy * dy;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          nx += (dx / dist) * push;
          ny += (dy / dist) * push;
        } else {
          // Inside tile fallback
          nx += 0.05;
        }
      }
    }
  }
  return {
    x: Math.max(1.2, Math.min(map.w - 1.2, nx)),
    y: Math.max(1.2, Math.min(map.h - 1.2, ny))
  };
}

export interface RayHit {
  dist: number;
  tile: number;
  side: 0 | 1; // 0 = X wall face, 1 = Y wall face
  texU: number; // 0..1
  hitX: number;
  hitY: number;
}

export function castWallRay(
  map: TacticalMap,
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist = 48
): RayHit {
  let mapX = Math.floor(ox);
  let mapY = Math.floor(oy);

  const deltaDistX = dx === 0 ? 1e30 : Math.abs(1 / dx);
  const deltaDistY = dy === 0 ? 1e30 : Math.abs(1 / dy);

  let stepX = 1;
  let stepY = 1;
  let sideDistX = 0;
  let sideDistY = 0;

  if (dx < 0) {
    stepX = -1;
    sideDistX = (ox - mapX) * deltaDistX;
  } else {
    stepX = 1;
    sideDistX = (mapX + 1.0 - ox) * deltaDistX;
  }
  if (dy < 0) {
    stepY = -1;
    sideDistY = (oy - mapY) * deltaDistY;
  } else {
    stepY = 1;
    sideDistY = (mapY + 1.0 - oy) * deltaDistY;
  }

  let side: 0 | 1 = 0;
  let tile = 0;
  let dist = 0;

  for (let i = 0; i < 64; i++) {
    if (sideDistX < sideDistY) {
      sideDistX += deltaDistX;
      mapX += stepX;
      side = 0;
      dist = sideDistX - deltaDistX;
    } else {
      sideDistY += deltaDistY;
      mapY += stepY;
      side = 1;
      dist = sideDistY - deltaDistY;
    }
    if (dist > maxDist) {
      return {
        dist: maxDist,
        tile: 0,
        side,
        texU: 0,
        hitX: ox + dx * maxDist,
        hitY: oy + dy * maxDist
      };
    }
    tile = getTile(map, mapX, mapY);
    if (tile !== 0) {
      const hitX = ox + dx * dist;
      const hitY = oy + dy * dist;
      let wallX = side === 0 ? hitY : hitX;
      wallX -= Math.floor(wallX);
      if ((side === 0 && dx > 0) || (side === 1 && dy < 0)) {
        wallX = 1 - wallX;
      }
      return { dist: Math.max(0.05, dist), tile, side, texU: wallX, hitX, hitY };
    }
  }

  return {
    dist: maxDist,
    tile: 1,
    side,
    texU: 0,
    hitX: ox + dx * maxDist,
    hitY: oy + dy * maxDist
  };
}

export function hasLineOfSight(
  map: TacticalMap,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  smokes?: SmokeCloud[]
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.05) return true;
  const hit = castWallRay(map, x1, y1, dx / dist, dy / dist, dist);
  if (hit.dist < dist - 0.15) return false;

  // Smoke clouds block AI line of sight!
  if (smokes && smokes.length > 0) {
    const ux = dx / dist;
    const uy = dy / dist;
    for (let i = 0; i < smokes.length; i++) {
      const s = smokes[i];
      if (s.life <= 0) continue;
      const t = (s.x - x1) * ux + (s.y - y1) * uy;
      if (t < 0 || t > dist) continue;
      const px = x1 + ux * t;
      const py = y1 + uy * t;
      const dSq = (px - s.x) * (px - s.x) + (py - s.y) * (py - s.y);
      if (dSq < s.radius * s.radius * 0.85) return false;
    }
  }
  return true;
}

export function getSiteAt(map: TacticalMap, x: number, y: number): 'A' | 'B' | null {
  const da = Math.hypot(x - map.siteA.x, y - map.siteA.y);
  if (da <= map.siteA.radius) return 'A';
  const db = Math.hypot(x - map.siteB.x, y - map.siteB.y);
  if (db <= map.siteB.radius) return 'B';
  return null;
}
