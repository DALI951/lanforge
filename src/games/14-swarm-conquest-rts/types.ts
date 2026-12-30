export type PlanetType = 'standard' | 'forge' | 'bastion' | 'relay' | 'core';

export type GameModeId =
  | 'Galactic Free-for-All'
  | 'Team Sector War'
  | 'King of the Core'
  | 'Blitz 2x Speed';

export type MapDensity = 'Compact' | 'Balanced' | 'Massive';

export type TeamId = 'FFA' | 'A' | 'B';

export type AiArchetype = 'expansionist' | 'fortress' | 'raider' | 'corehunter';

export interface SwarmSettings {
  planetCount: MapDensity;
  fogOfWar: boolean;
  productionRate: number; // 1 | 2 | 3
  clashesEnabled: boolean;
}

export interface Commander {
  idx: number;
  id: string;
  name: string;
  color: string;
  colorDim: string;
  team: TeamId;
  isBot: boolean;
  isHost: boolean;
  aiArchetype: AiArchetype;
  alive: boolean;
  coreHoldSec: number;
  eliminatedAt: number | null;
  // Stats
  planetsCaptured: number;
  shipsLaunched: number;
  shipsLostInClash: number;
  peakDominance: number;
  // AI runtime scheduling (host only)
  aiCooldown: number;
}

export interface Planet {
  id: number;
  x: number;
  y: number;
  radius: number;
  type: PlanetType;
  ownerIdx: number; // -1 = neutral, otherwise index into commanders[]
  ships: number;
  baseProduction: number; // ships per second before multipliers
  maxCap: number;
  growthAccum: number; // 0..1 visual arc progress toward next ship
  rallyTargetId: number; // -1 = none
  rallyCooldown: number;
  // Visual transient state (local)
  pulse: number; // 0..1 flip/hit pulse
  captureFlash: number;
  lastKnownOwner: number; // for Fog of War memory
  lastKnownShips: number | null;
  hasBeenScouted: boolean;
  ringPhase: number;
}

export interface FleetGroup {
  id: number;
  ownerIdx: number;
  team: TeamId;
  sourceId: number;
  targetId: number;
  ships: number;
  initialShips: number;
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  ctrlX: number; // quadratic bezier control point
  ctrlY: number;
  dist: number;
  speed: number; // world units per second
  progress: number; // 0..1
  curveSign: number;
  // Host runtime tracking
  clashedWith: Set<number>;
}

export interface ShockwaveFx {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

export interface SparkFx {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

export interface FloatingTextFx {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface StarSpec {
  x: number;
  y: number;
  size: number;
  alpha: number;
  twinklePhase: number;
  tint: string;
}

export interface NebulaSpec {
  x: number;
  y: number;
  r: number;
  color: string;
}

export interface CommanderSnapshot {
  idx: number;
  planets: number;
  garrisonShips: number;
  fleetShips: number;
  totalPower: number;
  sharePct: number;
  coreHoldSec: number;
  alive: boolean;
}

export interface MatchOverResult {
  winnerIdx: number; // -1 for team win or draw
  winnerTeam: TeamId | null;
  reason: 'conquest' | 'core' | 'timeout';
  durationSec: number;
  commanders: Commander[];
  finalPower: number[];
}

export interface SimWorldState {
  matchId: number;
  seed: number;
  mode: GameModeId;
  settings: SwarmSettings;
  commanders: Commander[];
  planets: Planet[];
  fleets: FleetGroup[];
  elapsed: number;
  overtime: boolean;
  gameOver: MatchOverResult | null;
  nextFleetId: number;
  corePlanetId: number; // -1 if none
  coreHolderIdx: number;
  tickCount: number;
  teamCoreHold: { A: number; B: number };
  lastCoreAlertSec: number;
}

/* ----------------------------------------------------------
   Compact LAN Network Packet Schemas
   ---------------------------------------------------------- */
export type ClientCommandPacket =
  | { t: 'cmd'; k: 'hello' }
  | { t: 'cmd'; k: 'launch'; sources: number[]; targetId: number; ratio: number }
  | { t: 'cmd'; k: 'rally'; sources: number[]; targetId: number; ratio: number }
  | { t: 'cmd'; k: 'clearRally'; sources: number[] };

// [id, ownerIdx, srcId, tgtId, ships, progressMilli, speed, curveSign]
export type FleetTuple = [number, number, number, number, number, number, number, number];
// [ownerIdx, ships, growthMilli, rallyTargetId]
export type PlanetTuple = [number, number, number, number];

export type HostPacket =
  | {
      t: 'init';
      matchId: number;
      seed: number;
      mode: GameModeId;
      settings: SwarmSettings;
      commanders: Array<{
        idx: number;
        id: string;
        name: string;
        color: string;
        colorDim: string;
        team: TeamId;
        isBot: boolean;
        isHost: boolean;
        aiArchetype: AiArchetype;
        alive: boolean;
        coreHoldSec: number;
        planetsCaptured: number;
        shipsLaunched: number;
        shipsLostInClash: number;
        peakDominance: number;
      }>;
      planets: Array<{
        id: number;
        x: number;
        y: number;
        radius: number;
        type: PlanetType;
        ownerIdx: number;
        ships: number;
        baseProduction: number;
        maxCap: number;
        rallyTargetId: number;
        ringPhase: number;
      }>;
      fleets: FleetTuple[];
      elapsed: number;
      overtime: boolean;
      corePlanetId: number;
      gameOver: MatchOverResult | null;
      teamCoreHold: { A: number; B: number };
    }
  | {
      t: 'snap';
      matchId: number;
      elapsed: number;
      overtime: boolean;
      planets: PlanetTuple[];
      coreHold: number[]; // per commander
      teamCoreHold: { A: number; B: number };
      alive: number[]; // 1 or 0
      fleets?: FleetTuple[]; // periodic reconciliation
      stats?: Array<[number, number, number, number]>; // [captured, launched, lostClash, peakDom*10]
    }
  | {
      t: 'evt';
      matchId: number;
      k: 'launch';
      fleet: FleetTuple;
      srcShips: number;
    }
  | {
      t: 'evt';
      matchId: number;
      k: 'clash';
      x: number;
      y: number;
      colorA: string;
      colorB: string;
      intensity: number;
      idA: number;
      shipsA: number;
      idB: number;
      shipsB: number;
    }
  | {
      t: 'evt';
      matchId: number;
      k: 'capture';
      planetId: number;
      oldOwnerIdx: number;
      newOwnerIdx: number;
      x: number;
      y: number;
      ships: number;
    }
  | {
      t: 'evt';
      matchId: number;
      k: 'over';
      result: MatchOverResult;
    }
  | {
      t: 'evt';
      matchId: number;
      k: 'clashes';
      enabled: boolean;
    }
  | {
      t: 'evt';
      matchId: number;
      k: 'arrive';
      fleetId: number;
      planetId: number;
      ships: number;
      isFriendly: boolean;
      color: string;
      x: number;
      y: number;
    };

export const WORLD_W = 1600;
export const WORLD_H = 900;
export const CORE_WIN_SECONDS = 60;
export const OVERTIME_SECONDS = 240; // 4:00 surge starts
export const MAX_MATCH_SECONDS = 480; // 8:00 hard decision timer
export const BASTION_ARMOR = 1.4;
export const RELAY_SPEED_MULT = 1.6;
export const FORGE_PROD_MULT = 2.0;
export const CORE_PROD_MULT = 2.6;
export const BASE_FLEET_SPEED = 138; // world units / sec

export const DISPATCH_RATIOS = [0.25, 0.5, 0.75, 1.0] as const;

export const COMMANDER_PALETTE: Array<{ hex: string; dim: string; name: string }> = [
  { hex: '#818CF8', dim: 'rgba(129, 140, 248, 0.24)', name: 'Indigo' },
  { hex: '#34D399', dim: 'rgba(52, 211, 153, 0.24)', name: 'Emerald' },
  { hex: '#F43F5E', dim: 'rgba(244, 63, 94, 0.24)', name: 'Crimson' },
  { hex: '#FBBF24', dim: 'rgba(251, 191, 36, 0.24)', name: 'Amber' },
  { hex: '#38BDF8', dim: 'rgba(56, 189, 248, 0.24)', name: 'Cyan' },
  { hex: '#F472B6', dim: 'rgba(244, 114, 182, 0.24)', name: 'Magenta' },
  { hex: '#FB923C', dim: 'rgba(251, 146, 60, 0.24)', name: 'Tangerine' },
  { hex: '#A78BFA', dim: 'rgba(167, 139, 250, 0.24)', name: 'Violet' },
  { hex: '#2DD4BF', dim: 'rgba(45, 212, 191, 0.24)', name: 'Teal' },
  { hex: '#E879F9', dim: 'rgba(232, 121, 249, 0.24)', name: 'Orchid' }
];

export const TEAM_COLORS: Record<'A' | 'B', { hex: string; dim: string; label: string }> = {
  A: { hex: '#38BDF8', dim: 'rgba(56, 189, 248, 0.26)', label: 'TEAM A' },
  B: { hex: '#FB7185', dim: 'rgba(251, 113, 133, 0.26)', label: 'TEAM B' }
};

export const BOT_NAMES = [
  'Vex-9',
  'Nyra',
  'Kestrel',
  'Solari',
  'Helios',
  'Onyx',
  'Lyra',
  'Aegis',
  'Orion'
];

export const AI_ARCHETYPES: AiArchetype[] = [
  'expansionist',
  'raider',
  'fortress',
  'corehunter'
];

export const PLANET_META: Record<
  PlanetType,
  { label: string; shortTag: string; badgeColor: string; desc: string; sensorRadius: number }
> = {
  standard: {
    label: 'Colony World',
    shortTag: 'STD',
    badgeColor: '#94A3B8',
    desc: 'Steady fleet production',
    sensorRadius: 270
  },
  forge: {
    label: 'Forge Core',
    shortTag: '2× PROD',
    badgeColor: '#FBBF24',
    desc: '2× ship growth rate',
    sensorRadius: 285
  },
  bastion: {
    label: 'Shield Bastion',
    shortTag: '1.4× ARM',
    badgeColor: '#38BDF8',
    desc: '1.4× defender armor',
    sensorRadius: 295
  },
  relay: {
    label: 'Warp Relay',
    shortTag: '1.6× SPD',
    badgeColor: '#C084FC',
    desc: '1.6× outgoing fleet speed',
    sensorRadius: 340
  },
  core: {
    label: 'Mega-Star Core',
    shortTag: 'MEGA CORE',
    badgeColor: '#FDE047',
    desc: '2.6× growth • Win target',
    sensorRadius: 380
  }
};

export function createBezierControl(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  curveSign: number
): { ctrlX: number; ctrlY: number; dist: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const nx = -dy / dist;
  const ny = dx / dist;
  const bend = Math.min(72, dist * 0.14) * curveSign;
  return {
    ctrlX: mx + nx * bend,
    ctrlY: my + ny * bend,
    dist
  };
}

export function evalQuadratic(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number
): { x: number; y: number; tx: number; ty: number } {
  const mt = 1 - t;
  const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
  const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
  const tx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
  const ty = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
  return { x, y, tx, ty };
}
