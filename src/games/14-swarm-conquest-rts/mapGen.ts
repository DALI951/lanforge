import {
  CORE_PROD_MULT,
  FORGE_PROD_MULT,
  type GameModeId,
  type MapDensity,
  type Planet,
  type PlanetType,
  WORLD_H,
  WORLD_W
} from './types';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CX = WORLD_W * 0.5;
const CY = WORLD_H * 0.5 + 4; // slight offset balancing top bar vs bottom dock
const MARGIN_X = 112;
const MARGIN_TOP = 116;
const MARGIN_BOTTOM = 118;

function clampToArena(x: number, y: number, r: number): { x: number; y: number } {
  return {
    x: Math.max(MARGIN_X + r, Math.min(WORLD_W - MARGIN_X - r, x)),
    y: Math.max(MARGIN_TOP + r, Math.min(WORLD_H - MARGIN_BOTTOM - r, y))
  };
}

function collidesAny(planets: Planet[], x: number, y: number, r: number, pad = 34): boolean {
  for (const p of planets) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < p.radius + r + pad) return true;
  }
  return false;
}

function makePlanet(
  id: number,
  x: number,
  y: number,
  radius: number,
  type: PlanetType,
  ownerIdx: number,
  ships: number,
  ringPhase: number
): Planet {
  let baseProduction = 0.8 + (radius - 20) * 0.042;
  let maxCap = 120;

  if (type === 'forge') {
    baseProduction = 0.85 * FORGE_PROD_MULT;
    maxCap = 165;
  } else if (type === 'bastion') {
    baseProduction = 0.92;
    maxCap = 145;
  } else if (type === 'relay') {
    baseProduction = 0.85;
    maxCap = 105;
  } else if (type === 'core') {
    baseProduction = 0.92 * CORE_PROD_MULT;
    maxCap = 240;
  }

  return {
    id,
    x: Math.round(x),
    y: Math.round(y),
    radius: Math.round(radius),
    type,
    ownerIdx,
    ships,
    baseProduction: Math.round(baseProduction * 100) / 100,
    maxCap,
    growthAccum: 0,
    rallyTargetId: -1,
    rallyCooldown: 0,
    pulse: 0,
    captureFlash: 0,
    lastKnownOwner: ownerIdx,
    lastKnownShips: ownerIdx === -1 ? null : ships,
    hasBeenScouted: false,
    ringPhase
  };
}

function neutralShipsForType(type: PlanetType, rng: () => number): number {
  switch (type) {
    case 'core':
      return 44 + Math.floor(rng() * 7);
    case 'forge':
      return 22 + Math.floor(rng() * 11);
    case 'bastion':
      return 15 + Math.floor(rng() * 9);
    case 'relay':
      return 11 + Math.floor(rng() * 7);
    default:
      return 7 + Math.floor(rng() * 9);
  }
}

function radiusForType(type: PlanetType): number {
  switch (type) {
    case 'core':
      return 48;
    case 'forge':
      return 31;
    case 'bastion':
      return 29;
    case 'relay':
      return 25;
    default:
      return 24;
  }
}

export interface GeneratedMap {
  planets: Planet[];
  corePlanetId: number;
}

/**
 * Radially symmetric star map generator for 1..10 commanders.
 * Every player receives identical distance/type geometry around the galaxy center.
 */
export function generateSymmetricMap(
  seed: number,
  commanderCount: number,
  density: MapDensity,
  mode: GameModeId
): GeneratedMap {
  const rng = mulberry32(seed);
  const n = Math.max(1, Math.min(10, commanderCount));
  const planets: Planet[] = [];
  let nextId = 0;

  const isCoreMode = mode === 'King of the Core';
  const isBlitz = mode === 'Blitz 2x Speed';
  const baseAngle = rng() * Math.PI * 2;
  const homeShips = isBlitz ? 36 : isCoreMode ? 30 : 32;

  // 1) Central Mega-Star (always present in King of the Core; high-value Forge Core in Balanced/Massive >= 3 players)
  let corePlanetId = -1;
  if (isCoreMode || (density !== 'Compact' && n >= 2)) {
    const centerType: PlanetType = isCoreMode ? 'core' : rng() < 0.65 ? 'forge' : 'bastion';
    const centerR = radiusForType(centerType);
    const centerShips = isCoreMode ? 42 : neutralShipsForType(centerType, rng);
    const p = makePlanet(nextId++, CX, CY, centerR, centerType, -1, centerShips, rng() * Math.PI * 2);
    if (isCoreMode) corePlanetId = p.id;
    planets.push(p);
  }

  // 2) Radially symmetric commander homeworlds
  const homeRx = n <= 2 ? 545 : density === 'Compact' ? 535 : density === 'Balanced' ? 580 : 615;
  const homeRy = n <= 2 ? 225 : density === 'Compact' ? 280 : density === 'Balanced' ? 304 : 316;

  // Slightly nudge 2-player homeworlds diagonal for dramatic sweeping arcs across center
  const twoPlayerAngle = (rng() < 0.5 ? 0.24 : -0.24) + (rng() - 0.5) * 0.14;

  for (let i = 0; i < n; i++) {
    const ang = n === 2 ? twoPlayerAngle + i * Math.PI : baseAngle + (i / n) * Math.PI * 2;
    const rawX = CX + Math.cos(ang) * homeRx;
    const rawY = CY + Math.sin(ang) * homeRy;
    const pos = clampToArena(rawX, rawY, 34);
    const home = makePlanet(nextId++, pos.x, pos.y, 33, 'standard', i, homeShips, rng() * Math.PI * 2);
    home.baseProduction = 1.08;
    home.maxCap = 155;
    planets.push(home);
  }

  // 3) Compute symmetric ring layers depending on density and player count
  // Symmetry group count `sym` ensures equal distance advantages for every seat.
  const sym = n === 1 ? 4 : n;
  const targetTotal =
    density === 'Compact'
      ? Math.max(n * 2 + 2, 14)
      : density === 'Balanced'
      ? Math.max(n * 3 + 2, 22)
      : Math.max(n * 4 + 2, 32);

  // Inner guaranteed satellite per player (fair early expansion!)
  const innerTypes: PlanetType[] = ['standard', 'forge', 'bastion', 'relay'];
  const innerPick = innerTypes[Math.floor(rng() * innerTypes.length)];
  const innerSatType: PlanetType = n >= 7 ? 'standard' : innerPick === 'bastion' ? 'standard' : innerPick;
  const satShips = 7 + Math.floor(rng() * 5);
  const satDistFrac = 0.56;
  const satAngleOffset = (Math.PI / sym) * (0.48 + rng() * 0.24) * (rng() < 0.5 ? 1 : -1);

  const satCandidates: Array<{ x: number; y: number }> = [];
  let satOk = true;
  const satR = radiusForType(innerSatType);
  for (let i = 0; i < sym; i++) {
    const ang = (n === 2 ? twoPlayerAngle : baseAngle) + (i / sym) * Math.PI * 2 + satAngleOffset;
    const pos = clampToArena(
      CX + Math.cos(ang) * homeRx * satDistFrac,
      CY + Math.sin(ang) * homeRy * satDistFrac,
      satR
    );
    if (collidesAny(planets, pos.x, pos.y, satR, n >= 8 ? 22 : 34)) {
      satOk = false;
      break;
    }
    satCandidates.push(pos);
  }
  if (satOk) {
    satCandidates.forEach((pt, idx) => {
      planets.push(
        makePlanet(
          nextId++,
          pt.x,
          pt.y,
          satR,
          innerSatType,
          -1,
          satShips,
          rng() * Math.PI * 2 + idx * 0.4
        )
      );
    });
  }

  // 4) Additional symmetric rings of special planets (Forge Cores, Shield Bastions, Warp Relays)
  const minPad = n >= 8 ? 20 : n >= 6 ? 26 : 32;
  const ringOrder: PlanetType[] = ['forge', 'bastion', 'relay', 'standard', 'forge', 'relay'];
  let ringTypeCursor = Math.floor(rng() * ringOrder.length);

  // Try candidate symmetric rings until hitting target density or safe limit
  const maxRings = 44;
  for (let attempt = 0; attempt < maxRings && planets.length + sym <= Math.min(44, targetTotal + sym - 1); attempt++) {
    // Allow 2-fold or half-symmetry when n is large and even, keeping fairness intact!
    const useSym = n >= 7 && n % 2 === 0 && attempt > 10 ? n / 2 : sym;
    const fracR = 0.27 + rng() * 0.72;
    const offsetAng = rng() * ((Math.PI * 2) / useSym);
    const rx = homeRx * fracR;
    const ry = homeRy * (fracR * (0.9 + rng() * 0.24));

    const type =
      attempt < 6
        ? ringOrder[ringTypeCursor % ringOrder.length]
        : rng() < 0.26
        ? 'forge'
        : rng() < 0.46
        ? 'bastion'
        : rng() < 0.64
        ? 'relay'
        : 'standard';

    const r = radiusForType(type);
    const ships = neutralShipsForType(type, rng);
    const groupPts: Array<{ x: number; y: number }> = [];
    let valid = true;

    for (let k = 0; k < useSym; k++) {
      const a = (n === 2 ? twoPlayerAngle : baseAngle) + (k / useSym) * Math.PI * 2 + offsetAng;
      const p = clampToArena(CX + Math.cos(a) * rx, CY + Math.sin(a) * ry, r);

      // Check against existing planets AND previously placed peers in this ring
      if (collidesAny(planets, p.x, p.y, r, minPad)) {
        valid = false;
        break;
      }
      for (const prev of groupPts) {
        if (Math.hypot(prev.x - p.x, prev.y - p.y) < r * 2 + minPad) {
          valid = false;
          break;
        }
      }
      if (!valid) break;
      groupPts.push(p);
    }

    if (valid && groupPts.length === useSym) {
      for (const pt of groupPts) {
        planets.push(makePlanet(nextId++, pt.x, pt.y, r, type, -1, ships, rng() * Math.PI * 2));
      }
      ringTypeCursor++;
    }

    if (planets.length >= targetTotal) break;
  }

  // Ensure every map always has at least one Forge Core, one Shield Bastion, and one Warp Relay
  // Promote symmetrically (by matching radial distance group) so fairness stays exact.
  const ensureTypes: PlanetType[] = ['forge', 'bastion', 'relay'];
  const promotePlanet = (pick: Planet, req: PlanetType) => {
    pick.type = req;
    pick.radius = radiusForType(req);
    pick.baseProduction =
      req === 'forge' ? 0.85 * FORGE_PROD_MULT : req === 'bastion' ? 0.92 : 0.85;
    pick.maxCap = req === 'forge' ? 165 : req === 'bastion' ? 145 : 105;
    pick.ships = neutralShipsForType(req, rng);
  };

  for (const req of ensureTypes) {
    if (planets.some((p) => p.type === req)) continue;
    // Prefer center planet first if it isn't the Mega-Star Core and its type appears more than once
    const countByType = (t: PlanetType) => planets.filter((p) => p.ownerIdx === -1 && p.type === t).length;
    const neutrals = planets.filter((p) => p.ownerIdx === -1 && p.type !== 'core');
    if (neutrals.length === 0) continue;

    // 1) Prefer promoting neutral 'standard' group (smallest-group first so symmetry stays balanced)
    const eligible =
      neutrals.filter((p) => p.type === 'standard').length > 0
        ? neutrals.filter((p) => p.type === 'standard')
        : neutrals.filter((p) => countByType(p.type) > 1);

    const pool = eligible.length > 0 ? eligible : neutrals;
    // Sort by distance to center; pick center-most group matching distance ±6px
    pool.sort((a, b) => Math.hypot(a.x - CX, a.y - CY) - Math.hypot(b.x - CX, b.y - CY));
    const anchor = pool[0];
    const anchorDist = Math.hypot(anchor.x - CX, anchor.y - CY);
    const sameRing = pool.filter(
      (p) => p.type === anchor.type && Math.abs(Math.hypot(p.x - CX, p.y - CY) - anchorDist) <= 10
    );

    if (sameRing.length <= Math.max(1, n)) {
      for (const p of sameRing) promotePlanet(p, req);
    } else {
      promotePlanet(anchor, req);
    }
  }

  return { planets, corePlanetId };
}
