import { WORLD_H, WORLD_W } from './types';

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'exterior' | 'interior' | 'vault' | 'pillar' | 'desk';
}

export interface Point2D {
  x: number;
  y: number;
}

export interface TerminalDef {
  id: 'cameras' | 'lasers';
  label: string;
  x: number;
  y: number;
  radius: number;
}

export interface CameraDef {
  id: number;
  x: number;
  y: number;
  baseAngle: number;
  sweepAmp: number;
  sweepSpeed: number;
  phase: number;
  fov: number;
  range: number;
}

export interface LaserDef {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface GuardRouteDef {
  id: number;
  points: Point2D[];
  speed: number;
  swatOnly?: boolean;
}

// Getaway Van drop-off & extraction zone (south street)
export const VAN_ZONE = {
  x: 685,
  y: 848,
  w: 230,
  h: 98,
  cx: 800,
  cy: 896
};

// Vault door solid blocker (active until vault opens)
export const VAULT_DOOR_RECT: WallRect = {
  x: 742,
  y: 350,
  w: 116,
  h: 22,
  kind: 'vault'
};

export const VAULT_CONSOLE = {
  x: 800,
  y: 404,
  radius: 56
};

export const TERMINALS: TerminalDef[] = [
  { id: 'cameras', label: 'CAM-SYS', x: 145, y: 355, radius: 52 },
  { id: 'lasers', label: 'LSR-GRID', x: 1455, y: 355, radius: 52 }
];

// Bank architectural walls (1600 x 1000)
export const STATIC_WALLS: WallRect[] = [
  // Exterior North Wall
  { x: 56, y: 44, w: 1488, h: 20, kind: 'exterior' },
  // Exterior West Wall
  { x: 56, y: 44, w: 20, h: 786, kind: 'exterior' },
  // Exterior East Wall
  { x: 1524, y: 44, w: 20, h: 786, kind: 'exterior' },
  // Exterior South Wall (3 entrances: West Service 180-270, Main Lobby 700-900, East Service 1330-1420)
  { x: 56, y: 810, w: 124, h: 20, kind: 'exterior' },
  { x: 270, y: 810, w: 430, h: 20, kind: 'exterior' },
  { x: 900, y: 810, w: 430, h: 20, kind: 'exterior' },
  { x: 1420, y: 810, w: 124, h: 20, kind: 'exterior' },

  // West Wing / Security Room dividers (doorways at y: 475-560 and y: 155-245)
  { x: 332, y: 64, w: 16, h: 95, kind: 'interior' },
  { x: 332, y: 245, w: 16, h: 230, kind: 'interior' },
  { x: 332, y: 560, w: 16, h: 170, kind: 'interior' },
  // Security room horizontal dividers (doorways inside west corridor)
  { x: 76, y: 245, w: 150, h: 14, kind: 'interior' },
  { x: 76, y: 462, w: 150, h: 14, kind: 'interior' },

  // East Wing / Laser Control Room dividers (mirror of West Wing)
  { x: 1252, y: 64, w: 16, h: 95, kind: 'interior' },
  { x: 1252, y: 245, w: 16, h: 230, kind: 'interior' },
  { x: 1252, y: 560, w: 16, h: 170, kind: 'interior' },
  { x: 1374, y: 245, w: 150, h: 14, kind: 'interior' },
  { x: 1374, y: 462, w: 150, h: 14, kind: 'interior' },

  // Main Lobby <-> Vault Vestibule divider (center opening 710-890, side openings 410-495 & 1105-1190)
  { x: 348, y: 545, w: 62, h: 16, kind: 'interior' },
  { x: 495, y: 545, w: 215, h: 16, kind: 'interior' },
  { x: 890, y: 545, w: 215, h: 16, kind: 'interior' },
  { x: 1190, y: 545, w: 62, h: 16, kind: 'interior' },

  // Armored Central Vault (x: 565..1035, y: 92..372, door gap x: 742..858 on south wall)
  { x: 565, y: 92, w: 470, h: 22, kind: 'vault' },
  { x: 565, y: 92, w: 22, h: 280, kind: 'vault' },
  { x: 1013, y: 92, w: 22, h: 280, kind: 'vault' },
  { x: 565, y: 350, w: 177, h: 22, kind: 'vault' },
  { x: 858, y: 350, w: 177, h: 22, kind: 'vault' },

  // Lobby marble cover pillars (great for breaking camera & guard LOS!)
  { x: 530, y: 650, w: 44, h: 44, kind: 'pillar' },
  { x: 1026, y: 650, w: 44, h: 44, kind: 'pillar' },
  { x: 650, y: 715, w: 36, h: 36, kind: 'pillar' },
  { x: 914, y: 715, w: 36, h: 36, kind: 'pillar' },

  // Lobby central reception / teller desk
  { x: 730, y: 645, w: 140, h: 26, kind: 'desk' },

  // Vestibule cover pillars
  { x: 460, y: 425, w: 36, h: 36, kind: 'pillar' },
  { x: 1104, y: 425, w: 36, h: 36, kind: 'pillar' }
];

export const CAMERA_DEFS: CameraDef[] = [
  // Main lobby northwest & northeast cameras
  { id: 1, x: 354, y: 568, baseAngle: 0.68, sweepAmp: 0.58, sweepSpeed: 0.72, phase: 0, fov: 0.64, range: 265 },
  { id: 2, x: 1246, y: 568, baseAngle: Math.PI - 0.68, sweepAmp: 0.58, sweepSpeed: 0.72, phase: 1.8, fov: 0.64, range: 265 },
  // Vault vestibule cameras flanking the drill console
  { id: 3, x: 575, y: 382, baseAngle: 1.25, sweepAmp: 0.62, sweepSpeed: 0.85, phase: 0.7, fov: 0.62, range: 235 },
  { id: 4, x: 1025, y: 382, baseAngle: Math.PI - 1.25, sweepAmp: 0.62, sweepSpeed: 0.85, phase: 2.5, fov: 0.62, range: 235 },
  // West & East wing corridor cameras
  { id: 5, x: 84, y: 798, baseAngle: -0.95, sweepAmp: 0.46, sweepSpeed: 0.78, phase: 1.1, fov: 0.58, range: 230 },
  { id: 6, x: 1516, y: 798, baseAngle: -Math.PI + 0.95, sweepAmp: 0.46, sweepSpeed: 0.78, phase: 3.0, fov: 0.58, range: 230 }
];

export const LASER_DEFS: LaserDef[] = [
  // Central Lobby -> Vestibule laser gate
  { id: 1, x1: 710, y1: 553, x2: 890, y2: 553 },
  // West & East corridor security laser gates
  { id: 2, x1: 226, y1: 469, x2: 332, y2: 469 },
  { id: 3, x1: 1268, y1: 469, x2: 1374, y2: 469 },
  // North vestibule flanking lasers
  { id: 4, x1: 348, y1: 356, x2: 565, y2: 356 },
  { id: 5, x1: 1035, y1: 356, x2: 1252, y2: 356 }
];

export const GUARD_ROUTES: GuardRouteDef[] = [
  // Lobby patroller
  {
    id: 1,
    speed: 96,
    points: [
      { x: 430, y: 615 },
      { x: 1170, y: 615 },
      { x: 1170, y: 760 },
      { x: 430, y: 760 }
    ]
  },
  // Vault vestibule patroller
  {
    id: 2,
    speed: 94,
    points: [
      { x: 420, y: 495 },
      { x: 1180, y: 495 },
      { x: 1180, y: 415 },
      { x: 420, y: 415 }
    ]
  },
  // West corridor patroller
  {
    id: 3,
    speed: 90,
    points: [
      { x: 278, y: 750 },
      { x: 278, y: 185 },
      { x: 180, y: 185 },
      { x: 278, y: 525 }
    ]
  },
  // East corridor patroller
  {
    id: 4,
    speed: 90,
    points: [
      { x: 1322, y: 750 },
      { x: 1322, y: 185 },
      { x: 1420, y: 185 },
      { x: 1322, y: 525 }
    ]
  },
  // North vault perimeter patroller (added on High / Fort Knox or Loud)
  {
    id: 5,
    speed: 102,
    points: [
      { x: 440, y: 195 },
      { x: 440, y: 295 },
      { x: 525, y: 495 },
      { x: 1075, y: 495 },
      { x: 1160, y: 295 },
      { x: 1160, y: 195 }
    ]
  }
];

// Gold loot bag spawn points inside the vault (up to 14 slots)
export const VAULT_LOOT_SLOTS: Point2D[] = [
  { x: 640, y: 165 },
  { x: 720, y: 155 },
  { x: 800, y: 150 },
  { x: 880, y: 155 },
  { x: 960, y: 165 },
  { x: 635, y: 245 },
  { x: 720, y: 240 },
  { x: 800, y: 235 },
  { x: 880, y: 240 },
  { x: 965, y: 245 },
  { x: 655, y: 310 },
  { x: 745, y: 305 },
  { x: 855, y: 305 },
  { x: 945, y: 310 }
];

// Waypoint navigation graph for AI accomplices & SWAT pathing
export const NAV_NODES: Point2D[] = [
  { x: 800, y: 896 }, // 0: Van center
  { x: 800, y: 780 }, // 1: Main lobby south entrance
  { x: 455, y: 760 }, // 2: Lobby SW
  { x: 1145, y: 760 }, // 3: Lobby SE
  { x: 455, y: 600 }, // 4: Lobby NW (near west vestibule door)
  { x: 1145, y: 600 }, // 5: Lobby NE (near east vestibule door)
  { x: 800, y: 595 }, // 6: Lobby north center
  { x: 455, y: 500 }, // 7: Vestibule SW
  { x: 1145, y: 500 }, // 8: Vestibule SE
  { x: 800, y: 495 }, // 9: Vestibule center
  { x: 800, y: 404 }, // 10: Vault drill console
  { x: 800, y: 270 }, // 11: Inside Vault
  { x: 225, y: 860 }, // 12: South street west
  { x: 225, y: 760 }, // 13: West corridor south
  { x: 280, y: 515 }, // 14: West corridor mid
  { x: 185, y: 355 }, // 15: Security room (CAM-SYS)
  { x: 280, y: 200 }, // 16: West corridor north
  { x: 1375, y: 860 }, // 17: South street east
  { x: 1375, y: 760 }, // 18: East corridor south
  { x: 1320, y: 515 }, // 19: East corridor mid
  { x: 1415, y: 355 }, // 20: Laser room (LSR-GRID)
  { x: 1320, y: 200 }, // 21: East corridor north
  { x: 420, y: 200 }, // 22: North-west hall
  { x: 1180, y: 200 } // 23: North-east hall
];

export const NAV_EDGES: [number, number][] = [
  [0, 1], [0, 12], [0, 17],
  [1, 2], [1, 3], [1, 6],
  [2, 4], [2, 13],
  [3, 5], [3, 18],
  [4, 6], [4, 7],
  [5, 6], [5, 8],
  [6, 9],
  [7, 9], [7, 14],
  [8, 9], [8, 19],
  [9, 10],
  [10, 11],
  [12, 13],
  [13, 14],
  [14, 15], [14, 16],
  [15, 16],
  [16, 22],
  [17, 18],
  [18, 19],
  [19, 20], [19, 21],
  [20, 21],
  [21, 23]
];

const NAV_ADJ: number[][] = NAV_NODES.map(() => []);
for (const [a, b] of NAV_EDGES) {
  NAV_ADJ[a].push(b);
  NAV_ADJ[b].push(a);
}

// Precompute next-hop table via BFS for instant O(1) pathfinding at 60 FPS
const NEXT_HOP: number[][] = NAV_NODES.map(() => new Array(NAV_NODES.length).fill(-1));
for (let src = 0; src < NAV_NODES.length; src++) {
  const dist = new Array(NAV_NODES.length).fill(Infinity);
  const firstStep = new Array(NAV_NODES.length).fill(-1);
  dist[src] = 0;
  const q: number[] = [src];
  while (q.length > 0) {
    const u = q.shift()!;
    for (const v of NAV_ADJ[u]) {
      if (dist[v] === Infinity) {
        dist[v] = dist[u] + 1;
        firstStep[v] = u === src ? v : firstStep[u];
        q.push(v);
      }
    }
  }
  NEXT_HOP[src] = firstStep;
}

export function nearestNavNode(x: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < NAV_NODES.length; i++) {
    const dx = NAV_NODES[i].x - x;
    const dy = NAV_NODES[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export function getNextWaypoint(fromX: number, fromY: number, toX: number, toY: number, vaultOpen: boolean): Point2D {
  // Direct line of sight? Go straight!
  if (!segmentIntersectsWalls(fromX, fromY, toX, toY, !vaultOpen)) {
    return { x: toX, y: toY };
  }
  const s = nearestNavNode(fromX, fromY);
  const t = nearestNavNode(toX, toY);
  if (s === t) return { x: toX, y: toY };
  const hop = NEXT_HOP[s][t];
  if (hop < 0) return { x: toX, y: toY };
  return NAV_NODES[hop];
}

export function resolveCircleWalls(
  x: number,
  y: number,
  r: number,
  includeVaultDoor: boolean
): Point2D {
  let cx = Math.max(r + 8, Math.min(WORLD_W - r - 8, x));
  let cy = Math.max(r + 8, Math.min(WORLD_H - r - 8, y));

  const walls = includeVaultDoor ? [...STATIC_WALLS, VAULT_DOOR_RECT] : STATIC_WALLS;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      const nearestX = Math.max(w.x, Math.min(cx, w.x + w.w));
      const nearestY = Math.max(w.y, Math.min(cy, w.y + w.h));
      const dx = cx - nearestX;
      const dy = cy - nearestY;
      const d2 = dx * dx + dy * dy;
      if (d2 < r * r) {
        const d = Math.sqrt(d2);
        if (d > 0.0001) {
          const push = r - d;
          cx += (dx / d) * push;
          cy += (dy / d) * push;
        } else {
          // Center inside rect — push out along shallowest axis
          const dl = cx - w.x;
          const dr = w.x + w.w - cx;
          const dt = cy - w.y;
          const db = w.y + w.h - cy;
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) cx = w.x - r;
          else if (m === dr) cx = w.x + w.w + r;
          else if (m === dt) cy = w.y - r;
          else cy = w.y + w.h + r;
        }
      }
    }
  }
  return { x: cx, y: cy };
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rx, rx + rw - x1, y1 - ry, ry + rh - y1];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-8) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

export function segmentIntersectsWalls(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  includeVaultDoor: boolean
): boolean {
  for (let i = 0; i < STATIC_WALLS.length; i++) {
    const w = STATIC_WALLS[i];
    if (w.kind === 'desk') continue; // Low desk doesn't block high camera/guard sight completely
    if (segmentIntersectsRect(x1, y1, x2, y2, w.x, w.y, w.w, w.h)) return true;
  }
  if (
    includeVaultDoor &&
    segmentIntersectsRect(
      x1,
      y1,
      x2,
      y2,
      VAULT_DOOR_RECT.x,
      VAULT_DOOR_RECT.y,
      VAULT_DOOR_RECT.w,
      VAULT_DOOR_RECT.h
    )
  ) {
    return true;
  }
  return false;
}

export function pointInVisionCone(
  ox: number,
  oy: number,
  ang: number,
  fov: number,
  range: number,
  tx: number,
  ty: number,
  includeVaultDoor: boolean
): boolean {
  const dx = tx - ox;
  const dy = ty - oy;
  const d2 = dx * dx + dy * dy;
  if (d2 > range * range) return false;
  if (d2 < 100) return true;
  const inv = 1 / Math.sqrt(d2);
  const dot = (dx * Math.cos(ang) + dy * Math.sin(ang)) * inv;
  if (dot < Math.cos(fov * 0.5)) return false;
  return !segmentIntersectsWalls(ox, oy, tx, ty, includeVaultDoor);
}

export function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return (px - x1) ** 2 + (py - y1) ** 2;
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

export function isPointInVanZone(x: number, y: number): boolean {
  return (
    x >= VAN_ZONE.x &&
    x <= VAN_ZONE.x + VAN_ZONE.w &&
    y >= VAN_ZONE.y &&
    y <= VAN_ZONE.y + VAN_ZONE.h
  );
}
