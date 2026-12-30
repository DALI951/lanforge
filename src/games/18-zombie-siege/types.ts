export const ARENA_W = 1600;
export const ARENA_H = 1000;

// Compound perimeter bounds (inner courtyard)
export const COMPOUND_LEFT = 400;
export const COMPOUND_RIGHT = 1200;
export const COMPOUND_TOP = 220;
export const COMPOUND_BOTTOM = 780;
export const WALL_THICK = 26;
export const GATE_HALF_SPAN = 92; // 184px wide breachable gates (generous clearance even for Juggernauts)

export type ModeId = 'Endless Waves' | '10-Wave Extraction' | 'Hardcore Night';
export type DifficultyId = 'Standard' | 'Frenzy' | 'Nightmare';

export type WeaponId = 'pistol' | 'shotgun' | 'rifle' | 'railgun' | 'plasma' | 'minigun';
export type ZombieKind = 'walker' | 'runner' | 'spitter' | 'exploder' | 'charger' | 'juggernaut';
export type GateId = 'north' | 'south' | 'west' | 'east';
export type PickupKind = 'max_ammo' | 'double_cash' | 'insta_kill' | 'nuke' | 'medkit';

export type MatchPhase = 'wave_prep' | 'combat' | 'extraction' | 'victory' | 'defeat';

// Input bitmask
export const IN_UP = 1 << 0;
export const IN_DOWN = 1 << 1;
export const IN_LEFT = 1 << 2;
export const IN_RIGHT = 1 << 3;
export const IN_FIRE = 1 << 4;
export const IN_RELOAD = 1 << 5;
export const IN_INTERACT = 1 << 6;
export const IN_DASH = 1 << 7;
export const IN_GRENADE = 1 << 8;
export const IN_MINE = 1 << 9;

export interface PlayerInput {
  bits: number;
  aimAngle: number;
  aimX: number;
  aimY: number;
}

export interface GateDef {
  id: GateId;
  label: string;
  shortLabel: string;
  x: number;
  y: number;
  w: number;
  h: number;
  horizontal: boolean;
  // Funnel waypoints: zombies outside route to approach -> through doorway -> entry deep inside compound
  approachX: number;
  approachY: number;
  entryX: number;
  entryY: number;
  repairX: number;
  repairY: number;
}

export const GATE_DEFS: GateDef[] = [
  {
    id: 'north',
    label: 'North Gate',
    shortLabel: 'N',
    x: ARENA_W * 0.5 - GATE_HALF_SPAN,
    y: COMPOUND_TOP - WALL_THICK * 0.5,
    w: GATE_HALF_SPAN * 2,
    h: WALL_THICK,
    horizontal: true,
    approachX: ARENA_W * 0.5,
    approachY: COMPOUND_TOP - 78,
    entryX: ARENA_W * 0.5,
    entryY: COMPOUND_TOP + 82,
    repairX: ARENA_W * 0.5,
    repairY: COMPOUND_TOP + 48
  },
  {
    id: 'south',
    label: 'South Gate',
    shortLabel: 'S',
    x: ARENA_W * 0.5 - GATE_HALF_SPAN,
    y: COMPOUND_BOTTOM - WALL_THICK * 0.5,
    w: GATE_HALF_SPAN * 2,
    h: WALL_THICK,
    horizontal: true,
    approachX: ARENA_W * 0.5,
    approachY: COMPOUND_BOTTOM + 78,
    entryX: ARENA_W * 0.5,
    entryY: COMPOUND_BOTTOM - 82,
    repairX: ARENA_W * 0.5,
    repairY: COMPOUND_BOTTOM - 48
  },
  {
    id: 'west',
    label: 'West Gate',
    shortLabel: 'W',
    x: COMPOUND_LEFT - WALL_THICK * 0.5,
    y: ARENA_H * 0.5 - GATE_HALF_SPAN,
    w: WALL_THICK,
    h: GATE_HALF_SPAN * 2,
    horizontal: false,
    approachX: COMPOUND_LEFT - 78,
    approachY: ARENA_H * 0.5,
    entryX: COMPOUND_LEFT + 82,
    entryY: ARENA_H * 0.5,
    repairX: COMPOUND_LEFT + 48,
    repairY: ARENA_H * 0.5
  },
  {
    id: 'east',
    label: 'East Gate',
    shortLabel: 'E',
    x: COMPOUND_RIGHT - WALL_THICK * 0.5,
    y: ARENA_H * 0.5 - GATE_HALF_SPAN,
    w: WALL_THICK,
    h: GATE_HALF_SPAN * 2,
    horizontal: false,
    approachX: COMPOUND_RIGHT + 78,
    approachY: ARENA_H * 0.5,
    entryX: COMPOUND_RIGHT - 82,
    entryY: ARENA_H * 0.5,
    repairX: COMPOUND_RIGHT - 48,
    repairY: ARENA_H * 0.5
  }
];

// Clean outer corner roundabout waypoints so zombies NEVER wedge on L-shaped wall corners
export const OUTER_CORNERS = {
  nw: { x: COMPOUND_LEFT - 108, y: COMPOUND_TOP - 102 },
  ne: { x: COMPOUND_RIGHT + 108, y: COMPOUND_TOP - 102 },
  sw: { x: COMPOUND_LEFT - 108, y: COMPOUND_BOTTOM + 102 },
  se: { x: COMPOUND_RIGHT + 108, y: COMPOUND_BOTTOM + 102 }
} as const;

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Solid wall segments around the compound perimeter (leaving 4 wide gate openings)
export const WALL_RECTS: WallRect[] = [
  // Top-left & Top-right
  {
    x: COMPOUND_LEFT - WALL_THICK * 0.5,
    y: COMPOUND_TOP - WALL_THICK * 0.5,
    w: ARENA_W * 0.5 - GATE_HALF_SPAN - (COMPOUND_LEFT - WALL_THICK * 0.5),
    h: WALL_THICK
  },
  {
    x: ARENA_W * 0.5 + GATE_HALF_SPAN,
    y: COMPOUND_TOP - WALL_THICK * 0.5,
    w: COMPOUND_RIGHT + WALL_THICK * 0.5 - (ARENA_W * 0.5 + GATE_HALF_SPAN),
    h: WALL_THICK
  },
  // Bottom-left & Bottom-right
  {
    x: COMPOUND_LEFT - WALL_THICK * 0.5,
    y: COMPOUND_BOTTOM - WALL_THICK * 0.5,
    w: ARENA_W * 0.5 - GATE_HALF_SPAN - (COMPOUND_LEFT - WALL_THICK * 0.5),
    h: WALL_THICK
  },
  {
    x: ARENA_W * 0.5 + GATE_HALF_SPAN,
    y: COMPOUND_BOTTOM - WALL_THICK * 0.5,
    w: COMPOUND_RIGHT + WALL_THICK * 0.5 - (ARENA_W * 0.5 + GATE_HALF_SPAN),
    h: WALL_THICK
  },
  // Left-top & Left-bottom
  {
    x: COMPOUND_LEFT - WALL_THICK * 0.5,
    y: COMPOUND_TOP + WALL_THICK * 0.5,
    w: WALL_THICK,
    h: ARENA_H * 0.5 - GATE_HALF_SPAN - (COMPOUND_TOP + WALL_THICK * 0.5)
  },
  {
    x: COMPOUND_LEFT - WALL_THICK * 0.5,
    y: ARENA_H * 0.5 + GATE_HALF_SPAN,
    w: WALL_THICK,
    h: COMPOUND_BOTTOM - WALL_THICK * 0.5 - (ARENA_H * 0.5 + GATE_HALF_SPAN)
  },
  // Right-top & Right-bottom
  {
    x: COMPOUND_RIGHT - WALL_THICK * 0.5,
    y: COMPOUND_TOP + WALL_THICK * 0.5,
    w: WALL_THICK,
    h: ARENA_H * 0.5 - GATE_HALF_SPAN - (COMPOUND_TOP + WALL_THICK * 0.5)
  },
  {
    x: COMPOUND_RIGHT - WALL_THICK * 0.5,
    y: ARENA_H * 0.5 + GATE_HALF_SPAN,
    w: WALL_THICK,
    h: COMPOUND_BOTTOM - WALL_THICK * 0.5 - (ARENA_H * 0.5 + GATE_HALF_SPAN)
  }
];

export interface StationPos {
  id: 'arsenal' | 'medammo';
  label: string;
  x: number;
  y: number;
  radius: number;
}

export const STATIONS: StationPos[] = [
  { id: 'arsenal', label: 'Arsenal Crate', x: 645, y: 405, radius: 56 },
  { id: 'medammo', label: 'Med / Ammo Station', x: 955, y: 595, radius: 56 }
];

export interface TurretPadDef {
  id: number;
  label: string;
  x: number;
  y: number;
}

// Elevated Watchtower Pads mounted inside the 4 fortified compound corners (shoot OVER walls!)
export const TURRET_PADS: TurretPadDef[] = [
  { id: 0, label: 'NW Watchtower', x: 472, y: 292 },
  { id: 1, label: 'NE Watchtower', x: 1128, y: 292 },
  { id: 2, label: 'SW Watchtower', x: 472, y: 708 },
  { id: 3, label: 'SE Watchtower', x: 1128, y: 708 }
];

export const TURRET_COSTS = [300, 450, 650]; // Mk I Twin-Autocannon, Mk II Piercing Gatling, Mk III Inferno Mortar
export const MED_COST = 120;
export const AMMO_COST = 80;
export const FRAG_COST = 100;
export const MAX_FRAGS = 4;
export const MINE_COST = 120;
export const MAX_MINES = 5;
export const MYSTERY_BOX_COST = 450;
export const AIRSTRIKE_COST = 550;
export const JUGG_PERK_COST = 400;
export const SPEED_PERK_COST = 350;
export const GATE_UPGRADE_COSTS = [300, 480]; // Tier 1 -> 2 Steel, Tier 2 -> 3 Laser

export type SfxKey =
  | 'pistol'
  | 'shotgun'
  | 'rifle'
  | 'railgun'
  | 'plasma'
  | 'minigun'
  | 'turret'
  | 'reload'
  | 'hit'
  | 'kill'
  | 'explode'
  | 'spit'
  | 'slam'
  | 'repair'
  | 'buy'
  | 'wave'
  | 'down'
  | 'revive'
  | 'hurt'
  | 'pickup'
  | 'grenade'
  | 'nuke'
  | 'victory'
  | 'defeat';

export interface FxEvent {
  t: 'muzzle' | 'hit' | 'explode' | 'rail' | 'slam' | 'repair' | 'revive' | 'text' | 'sfx' | 'burn' | 'nuke';
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  r?: number;
  c?: string;
  txt?: string;
  k?: SfxKey;
}

export interface PlayerSnap {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  x: number;
  y: number;
  aim: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  dead: boolean;
  bleed: number;
  revProg: number;
  cash: number;
  kills: number;
  revives: number;
  combo: number;
  frags: number;
  mines: number;
  perkJugg: boolean;
  perkSpeed: boolean;
  weap: WeaponId;
  owned: WeaponId[];
  lvls: Record<WeaponId, number>;
  ammo: number;
  mag: number;
  reserve: number;
  reload: number;
  dashCd: number;
  invuln: number;
}

export interface ZombieSnap {
  id: number;
  k: ZombieKind;
  x: number;
  y: number;
  a: number;
  hp: number;
  mhp: number;
  burn: number;
  tele: number;
  fl: number; // hit-flash indicator (0 or 1)
}

export interface GateSnap {
  id: GateId;
  hp: number;
  maxHp: number;
  tier: number; // 1 = Wood, 2 = Steel, 3 = Plasma Laser
  repairing: boolean;
}

export interface TurretSnap {
  id: number;
  level: number; // 0 = empty tower, 1..3 = active elevated watchtower
  x: number;
  y: number;
  aim: number;
  ammo: number;
  maxAmmo: number;
  ownerName: string;
  tx?: number; // locked target X for subtle laser sightline
  ty?: number; // locked target Y
}

export interface ProjectileSnap {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: 'bullet' | 'pellet' | 'plasma' | 'acid' | 'turret' | 'turret_rocket';
  elev?: number; // 1 if flying over walls (elevated watchtower)
  c: string;
}

export interface GrenadeSnap {
  id: number;
  x: number;
  y: number;
  z: number; // height 0..1 for parabolic arc rendering
  fuse: number; // 0..1 progress to boom
}

export interface PickupSnap {
  id: number;
  k: PickupKind;
  x: number;
  y: number;
  t: number; // seconds left
}

export interface MineSnap {
  id: number;
  x: number;
  y: number;
  armed: number; // 1 when armed
}

export interface AcidPoolSnap {
  id: number;
  x: number;
  y: number;
  r: number;
  t: number;
}

export interface HostSnapshotPacket {
  tag: 'lf18';
  type: 'snap';
  epoch: number;
  seq: number;
  mode: ModeId;
  difficulty: DifficultyId;
  turretsEnabled: boolean;
  phase: MatchPhase;
  wave: number;
  maxWaves: number;
  prepTimer: number;
  extractTimer: number;
  elapsed: number;
  zombiesRemaining: number;
  gateTier: number;
  doubleCashTimer: number;
  instaKillTimer: number;
  banner: string;
  players: PlayerSnap[];
  zombies: ZombieSnap[];
  gates: GateSnap[];
  turrets: TurretSnap[];
  projs: ProjectileSnap[];
  grenades: GrenadeSnap[];
  mines: MineSnap[];
  pickups: PickupSnap[];
  pools: AcidPoolSnap[];
  fx: FxEvent[];
}

export interface ClientInputPacket {
  tag: 'lf18';
  type: 'in';
  epoch: number;
  bits: number;
  aimAngle: number;
  aimX: number;
  aimY: number;
}

export interface ClientActionPacket {
  tag: 'lf18';
  type: 'action';
  epoch: number;
  action:
    | 'switch_weapon'
    | 'buy_weapon'
    | 'upgrade_weapon'
    | 'buy_ammo'
    | 'buy_med'
    | 'buy_frags'
    | 'buy_mines'
    | 'mystery_box'
    | 'call_airstrike'
    | 'skip_prep'
    | 'buy_perk_jugg'
    | 'buy_perk_speed'
    | 'upgrade_gates'
    | 'deploy_turret'
    | 'restart';
  weaponId?: WeaponId;
  padId?: number;
}

export type GamePacket = HostSnapshotPacket | ClientInputPacket | ClientActionPacket;

// Fast analytical segment-vs-AABB intersection against the 8 solid compound walls
export function segmentHitsWall(x1: number, y1: number, x2: number, y2: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (let i = 0; i < WALL_RECTS.length; i++) {
    const w = WALL_RECTS[i];
    let tmin = 0;
    let tmax = 1;

    if (Math.abs(dx) < 1e-6) {
      if (x1 < w.x || x1 > w.x + w.w) continue;
    } else {
      const invD = 1 / dx;
      let t1 = (w.x - x1) * invD;
      let t2 = (w.x + w.w - x1) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (Math.abs(dy) < 1e-6) {
      if (y1 < w.y || y1 > w.y + w.h) continue;
    } else {
      const invD = 1 / dy;
      let t1 = (w.y - y1) * invD;
      let t2 = (w.y + w.h - y1) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    return true;
  }
  return false;
}
