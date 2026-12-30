import { ARENA_H, ARENA_W, WALL_THICKNESS } from './types';

export interface Vec2 {
  x: number;
  y: number;
}

export type BunkerStyle = 'home' | 'snake' | 'dorito' | 'center' | 'wing';

export interface Bunker {
  id: string;
  style: BunkerStyle;
  accent: string;
  verts: Vec2[]; // Clockwise or CCW convex polygon
  normals: Vec2[]; // Outward unit edge normals
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
}

export interface ArenaSpawn {
  x: number;
  y: number;
  team: 'A' | 'B' | 'FFA';
}

export interface ArenaZoneDef {
  id: 'A' | 'B' | 'C';
  label: string;
  x: number;
  y: number;
  radius: number;
}

export interface ArenaData {
  width: number;
  height: number;
  wall: number;
  bunkers: Bunker[];
  flagA: Vec2;
  flagB: Vec2;
  zones: ArenaZoneDef[];
  spawnsA: Vec2[];
  spawnsB: Vec2[];
  spawnsFFA: Vec2[];
  waypoints: Vec2[];
}

function makePoly(
  id: string,
  style: BunkerStyle,
  accent: string,
  rawVerts: Vec2[]
): Bunker {
  // Ensure CCW winding (positive signed area in standard math, or consistent outward normal in screen coords)
  let area2 = 0;
  for (let i = 0; i < rawVerts.length; i++) {
    const a = rawVerts[i];
    const b = rawVerts[(i + 1) % rawVerts.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  // In screen space (Y down), positive area2 means clockwise visually.
  // For clockwise in Y-down, outward normal of edge (dx, dy) is (dy, -dx) normalized.
  const verts = area2 >= 0 ? rawVerts.slice() : rawVerts.slice().reverse();
  const normals: Vec2[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let cx = 0;
  let cy = 0;

  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    if (a.x < minX) minX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.x > maxX) maxX = a.x;
    if (a.y > maxY) maxY = a.y;
    cx += a.x;
    cy += a.y;

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Outward normal for CW polygon in Y-down screen space: (dy/len, -dx/len)
    normals.push({ x: dy / len, y: -dx / len });
  }

  return {
    id,
    style,
    accent,
    verts,
    normals,
    minX,
    minY,
    maxX,
    maxY,
    cx: cx / verts.length,
    cy: cy / verts.length
  };
}

function makeRotatedRect(
  id: string,
  style: BunkerStyle,
  accent: string,
  cx: number,
  cy: number,
  w: number,
  h: number,
  angleRad = 0
): Bunker {
  const hw = w / 2;
  const hh = h / 2;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const corners: Vec2[] = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh }
  ].map((p) => ({
    x: cx + p.x * cos - p.y * sin,
    y: cy + p.x * sin + p.y * cos
  }));
  return makePoly(id, style, accent, corners);
}

function makeDiamond(
  id: string,
  style: BunkerStyle,
  accent: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): Bunker {
  return makePoly(id, style, accent, [
    { x: cx, y: cy - ry },
    { x: cx + rx, y: cy },
    { x: cx, y: cy + ry },
    { x: cx - rx, y: cy }
  ]);
}

function buildSymmetricArena(): ArenaData {
  const midX = ARENA_W / 2; // 960
  const midY = ARENA_H / 2; // 540
  const bunkers: Bunker[] = [];

  const addMirroredRect = (
    id: string,
    style: BunkerStyle,
    dxFromMid: number,
    y: number,
    w: number,
    h: number,
    angleRad = 0
  ) => {
    bunkers.push(
      makeRotatedRect(`${id}_L`, style, '#22d3ee', midX - dxFromMid, y, w, h, angleRad)
    );
    bunkers.push(
      makeRotatedRect(`${id}_R`, style, '#fb7185', midX + dxFromMid, y, w, h, -angleRad)
    );
  };

  const addMirroredDiamond = (
    id: string,
    style: BunkerStyle,
    dxFromMid: number,
    y: number,
    rx: number,
    ry: number
  ) => {
    bunkers.push(
      makeDiamond(`${id}_L`, style, '#22d3ee', midX - dxFromMid, y, rx, ry)
    );
    bunkers.push(
      makeDiamond(`${id}_R`, style, '#fb7185', midX + dxFromMid, y, rx, ry)
    );
  };

  // 1. Home Flag Guard Bunkers (angled chevrons protecting flag pedestals with clean flank lanes)
  addMirroredRect('home_top', 'home', 635, midY - 145, 44, 150, -0.34);
  addMirroredRect('home_bot', 'home', 635, midY + 145, 44, 150, 0.34);

  // 2. Back-corner speedball pillars (cover for spawns & flag runners)
  addMirroredRect('back_top', 'wing', 790, 210, 88, 38, 0.25);
  addMirroredRect('back_bot', 'wing', 790, ARENA_H - 210, 88, 38, -0.25);

  // 3. Top Flanking Corridor ("Snake" speedball beams)
  addMirroredRect('snake_outer', 'snake', 430, 175, 130, 34, 0);
  addMirroredRect('snake_inner', 'snake', 190, 275, 115, 34, 0.22);

  // 4. Bottom Flanking Corridor ("Dorito" angled diamonds)
  addMirroredDiamond('dorito_outer', 'dorito', 430, ARENA_H - 175, 58, 44);
  addMirroredDiamond('dorito_inner', 'dorito', 200, ARENA_H - 280, 48, 42);

  // 5. Mid-Approach Angled Bunkers (create classic speedball crossfire triangles)
  addMirroredRect('mid_wing_top', 'wing', 355, midY - 115, 40, 125, 0.42);
  addMirroredRect('mid_wing_bot', 'wing', 355, midY + 115, 40, 125, -0.42);

  // 6. Center Split Cover (leaves center Zone B at (960, 540) open to contest while giving top/bottom cover!)
  bunkers.push(
    makeRotatedRect('center_north', 'center', '#34d399', midX, midY - 125, 118, 34, 0)
  );
  bunkers.push(
    makeRotatedRect('center_south', 'center', '#34d399', midX, midY + 125, 118, 34, 0)
  );

  // Flag pedestals
  const flagA: Vec2 = { x: 175, y: midY };
  const flagB: Vec2 = { x: ARENA_W - 175, y: midY };

  // 3 Domination Control Pads (Top A, Mid B, Bottom C)
  const zones: ArenaZoneDef[] = [
    { id: 'A', label: 'ZONE A', x: midX, y: 155, radius: 74 },
    { id: 'B', label: 'ZONE B', x: midX, y: midY, radius: 78 },
    { id: 'C', label: 'ZONE C', x: midX, y: ARENA_H - 155, radius: 74 }
  ];

  // Team spawn points (safe behind home cover)
  const spawnsA: Vec2[] = [
    { x: 115, y: midY - 190 },
    { x: 115, y: midY + 190 },
    { x: 115, y: midY - 95 },
    { x: 115, y: midY + 95 },
    { x: 240, y: midY }
  ];
  const spawnsB: Vec2[] = [
    { x: ARENA_W - 115, y: midY - 190 },
    { x: ARENA_W - 115, y: midY + 190 },
    { x: ARENA_W - 115, y: midY - 95 },
    { x: ARENA_W - 115, y: midY + 95 },
    { x: ARENA_W - 240, y: midY }
  ];

  // FFA distributed spawn points around the arena
  const spawnsFFA: Vec2[] = [
    { x: 130, y: 150 },
    { x: ARENA_W - 130, y: 150 },
    { x: 130, y: ARENA_H - 150 },
    { x: ARENA_W - 130, y: ARENA_H - 150 },
    { x: 215, y: midY },
    { x: ARENA_W - 215, y: midY },
    { x: midX, y: 105 },
    { x: midX, y: ARENA_H - 105 },
    { x: 480, y: 340 },
    { x: ARENA_W - 480, y: ARENA_H - 340 }
  ];

  // Clean tactical waypoints for AI navigation
  const waypoints: Vec2[] = [
    { x: 175, y: midY },
    { x: ARENA_W - 175, y: midY },
    { x: 310, y: 140 },
    { x: 310, y: ARENA_H - 140 },
    { x: ARENA_W - 310, y: 140 },
    { x: ARENA_W - 310, y: ARENA_H - 140 },
    { x: 470, y: midY },
    { x: ARENA_W - 470, y: midY },
    { x: 700, y: 165 },
    { x: 700, y: ARENA_H - 165 },
    { x: ARENA_W - 700, y: 165 },
    { x: ARENA_W - 700, y: ARENA_H - 165 },
    { x: midX, y: 155 },
    { x: midX, y: midY },
    { x: midX, y: ARENA_H - 155 }
  ];

  return {
    width: ARENA_W,
    height: ARENA_H,
    wall: WALL_THICKNESS,
    bunkers,
    flagA,
    flagB,
    zones,
    spawnsA,
    spawnsB,
    spawnsFFA,
    waypoints
  };
}

export const ARENA: ArenaData = buildSymmetricArena();

/**
 * Closest point on segment AB to point P.
 */
function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): Vec2 {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return { x: ax, y: ay };
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return { x: ax + t * dx, y: ay + t * dy };
}

/**
 * Tests if point (px, py) is inside convex bunker polygon.
 */
export function pointInBunker(px: number, py: number, b: Bunker): boolean {
  if (px < b.minX || px > b.maxX || py < b.minY || py > b.maxY) return false;
  for (let i = 0; i < b.verts.length; i++) {
    const v = b.verts[i];
    const n = b.normals[i];
    if ((px - v.x) * n.x + (py - v.y) * n.y > 0) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves circle collision against arena outer walls and all bunkers.
 * Returns adjusted (x, y) and whether any collision occurred.
 */
export function resolveCircleArena(
  x: number,
  y: number,
  radius: number
): { x: number; y: number; hit: boolean } {
  let nx = x;
  let ny = y;
  let hit = false;

  const minX = WALL_THICKNESS + radius;
  const maxX = ARENA_W - WALL_THICKNESS - radius;
  const minY = WALL_THICKNESS + radius;
  const maxY = ARENA_H - WALL_THICKNESS - radius;

  if (nx < minX) {
    nx = minX;
    hit = true;
  } else if (nx > maxX) {
    nx = maxX;
    hit = true;
  }
  if (ny < minY) {
    ny = minY;
    hit = true;
  } else if (ny > maxY) {
    ny = maxY;
    hit = true;
  }

  const rSq = radius * radius;
  const bunkers = ARENA.bunkers;

  for (let bi = 0; bi < bunkers.length; bi++) {
    const b = bunkers[bi];
    if (
      nx + radius < b.minX ||
      nx - radius > b.maxX ||
      ny + radius < b.minY ||
      ny - radius > b.maxY
    ) {
      continue;
    }

    // Check if center is inside polygon
    let inside = true;
    let minPen = Infinity;
    let bestNormalX = 0;
    let bestNormalY = 0;

    for (let i = 0; i < b.verts.length; i++) {
      const v = b.verts[i];
      const n = b.normals[i];
      const dist = (nx - v.x) * n.x + (ny - v.y) * n.y;
      if (dist > 0) {
        inside = false;
        break;
      }
      const pen = -dist;
      if (pen < minPen) {
        minPen = pen;
        bestNormalX = n.x;
        bestNormalY = n.y;
      }
    }

    if (inside) {
      nx += bestNormalX * (minPen + radius);
      ny += bestNormalY * (minPen + radius);
      hit = true;
      continue;
    }

    // Outside polygon: find closest point on polygon edges
    let bestDistSq = Infinity;
    let bestCx = nx;
    let bestCy = ny;
    const len = b.verts.length;
    for (let i = 0; i < len; i++) {
      const a = b.verts[i];
      const c = b.verts[(i + 1) % len];
      const cp = closestPointOnSegment(nx, ny, a.x, a.y, c.x, c.y);
      const dx = nx - cp.x;
      const dy = ny - cp.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCx = cp.x;
        bestCy = cp.y;
      }
    }

    if (bestDistSq < rSq && bestDistSq > 1e-8) {
      const d = Math.sqrt(bestDistSq);
      const push = radius - d;
      nx += ((nx - bestCx) / d) * push;
      ny += ((ny - bestCy) / d) * push;
      hit = true;
    }
  }

  return { x: nx, y: ny, hit };
}

/**
 * Ray/segment vs convex polygon intersection (Cyrus-Beck).
 * Returns parametric t in [0, 1] and hit normal, or null if no hit.
 */
function segmentIntersectsBunker(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  b: Bunker
): { t: number; nx: number; ny: number } | null {
  const segMinX = x1 < x2 ? x1 : x2;
  const segMaxX = x1 > x2 ? x1 : x2;
  const segMinY = y1 < y2 ? y1 : y2;
  const segMaxY = y1 > y2 ? y1 : y2;

  if (segMaxX < b.minX || segMinX > b.maxX || segMaxY < b.minY || segMinY > b.maxY) {
    return null;
  }

  const dx = x2 - x1;
  const dy = y2 - y1;
  let tEnter = 0;
  let tLeave = 1;
  let hitNx = 0;
  let hitNy = 0;

  for (let i = 0; i < b.verts.length; i++) {
    const v = b.verts[i];
    const n = b.normals[i];
    const num = (x1 - v.x) * n.x + (y1 - v.y) * n.y;
    const den = dx * n.x + dy * n.y;

    if (Math.abs(den) < 1e-8) {
      if (num > 0) return null; // Parallel & outside
      continue;
    }

    const t = -num / den;
    if (den < 0) {
      // Entering half-space
      if (t > tEnter) {
        tEnter = t;
        hitNx = n.x;
        hitNy = n.y;
      }
    } else {
      // Leaving half-space
      if (t < tLeave) {
        tLeave = t;
      }
    }

    if (tEnter > tLeave) return null;
  }

  if (tEnter >= 0 && tEnter <= 1) {
    return { t: tEnter, nx: hitNx, ny: hitNy };
  }
  return null;
}

/**
 * Checks if segment (x1,y1)->(x2,y2) hits outer walls or any bunker.
 */
export function segmentHitsArena(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number; nx: number; ny: number; t: number } | null {
  let bestT = 2;
  let bestNx = 0;
  let bestNy = 0;

  const dx = x2 - x1;
  const dy = y2 - y1;

  // Outer walls
  const minX = WALL_THICKNESS;
  const maxX = ARENA_W - WALL_THICKNESS;
  const minY = WALL_THICKNESS;
  const maxY = ARENA_H - WALL_THICKNESS;

  if (x2 < minX && dx < -1e-6) {
    const t = (minX - x1) / dx;
    if (t >= 0 && t < bestT) {
      bestT = t;
      bestNx = 1;
      bestNy = 0;
    }
  } else if (x2 > maxX && dx > 1e-6) {
    const t = (maxX - x1) / dx;
    if (t >= 0 && t < bestT) {
      bestT = t;
      bestNx = -1;
      bestNy = 0;
    }
  }

  if (y2 < minY && dy < -1e-6) {
    const t = (minY - y1) / dy;
    if (t >= 0 && t < bestT) {
      bestT = t;
      bestNx = 0;
      bestNy = 1;
    }
  } else if (y2 > maxY && dy > 1e-6) {
    const t = (maxY - y1) / dy;
    if (t >= 0 && t < bestT) {
      bestT = t;
      bestNx = 0;
      bestNy = -1;
    }
  }

  const bunkers = ARENA.bunkers;
  for (let i = 0; i < bunkers.length; i++) {
    const hit = segmentIntersectsBunker(x1, y1, x2, y2, bunkers[i]);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      bestNx = hit.nx;
      bestNy = hit.ny;
    }
  }

  if (bestT <= 1) {
    return {
      x: x1 + dx * bestT,
      y: y1 + dy * bestT,
      nx: bestNx,
      ny: bestNy,
      t: bestT
    };
  }
  return null;
}

export function hasLineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
  return segmentHitsArena(x1, y1, x2, y2) === null;
}
