export const ARENA_W = 1600;
export const ARENA_H = 1000;

// Compound perimeter bounds (inner courtyard)
export const COMPOUND_LEFT = 400;
export const COMPOUND_RIGHT = 1200;
export const COMPOUND_TOP = 220;
export const COMPOUND_BOTTOM = 780;
export const WALL_THICK = 26;
export const GATE_HALF_SPAN = 88; // 176px wide breachable gates

export type ModeId = 'Endless Waves' | '10-Wave Extraction' | 'Hardcore Night';
export type DifficultyId = 'Standard' | 'Frenzy' | 'Nightmare';

export type WeaponId = 'pistol' | 'shotgun' | 'rifle' | 'railgun' | 'plasma';
export type ZombieKind = 'walker' | 'runner' | 'spitter' | 'exploder' | 'juggernaut';
export type GateId = 'north' | 'south' | 'west' | 'east';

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

export interface PlayerInput {
  bits: number;
  aimAngle: number;
  aimX: number;
  aimY: number;
}

export interface GateDef {
  id: GateId;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  horizontal: boolean;
  repairX: number;
  repairY: number;
}

export const GATE_DEFS: GateDef[] = [
  {
    id: 'north',
    label: 'North Gate',
    x: ARENA_W * 0.5 - GATE_HALF_SPAN,
    y: COMPOUND_TOP - WALL_THICK * 0.5,
    w: GATE_HALF_SPAN * 2,
    h: WALL_THICK,
    horizontal: true,
    repairX: ARENA_W * 0.5,
    repairY: COMPOUND_TOP + 44
  },
  {
    id: 'south',
    label: 'South Gate',
    x: ARENA_W * 0.5 - GATE_HALF_SPAN,
    y: COMPOUND_BOTTOM - WALL_THICK * 0.5,
    w: GATE_HALF_SPAN * 2,
    h: WALL_THICK,
    horizontal: true,
    repairX: ARENA_W * 0.5,
    repairY: COMPOUND_BOTTOM - 44
  },
  {
    id: 'west',
    label: 'West Gate',
    x: COMPOUND_LEFT - WALL_THICK * 0.5,
    y: ARENA_H * 0.5 - GATE_HALF_SPAN,
    w: WALL_THICK,
    h: GATE_HALF_SPAN * 2,
    horizontal: false,
    repairX: COMPOUND_LEFT + 44,
    repairY: ARENA_H * 0.5
  },
  {
    id: 'east',
    label: 'East Gate',
    x: COMPOUND_RIGHT - WALL_THICK * 0.5,
    y: ARENA_H * 0.5 - GATE_HALF_SPAN,
    w: WALL_THICK,
    h: GATE_HALF_SPAN * 2,
    horizontal: false,
    repairX: COMPOUND_RIGHT - 44,
    repairY: ARENA_H * 0.5
  }
];

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Solid wall segments around the compound perimeter (leaving 4 gate openings)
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
  { id: 'arsenal', label: 'Arsenal Crate', x: 650, y: 410, radius: 56 },
  { id: 'medammo', label: 'Med / Ammo Station', x: 950, y: 590, radius: 56 }
];

export interface TurretPadDef {
  id: number;
  label: string;
  x: number;
  y: number;
}

export const TURRET_PADS: TurretPadDef[] = [
  { id: 0, label: 'NW Turret Pad', x: 515, y: 320 },
  { id: 1, label: 'NE Turret Pad', x: 1085, y: 320 },
  { id: 2, label: 'SW Turret Pad', x: 515, y: 680 },
  { id: 3, label: 'SE Turret Pad', x: 1085, y: 680 }
];

export const TURRET_COSTS = [300, 450, 650]; // Mk I deploy, Mk II upgrade, Mk III upgrade
export const MED_COST = 120;
export const AMMO_COST = 80;

export type SfxKey =
  | 'pistol'
  | 'shotgun'
  | 'rifle'
  | 'railgun'
  | 'plasma'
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
  | 'victory'
  | 'defeat';

export interface FxEvent {
  t: 'muzzle' | 'hit' | 'explode' | 'rail' | 'slam' | 'repair' | 'revive' | 'text' | 'sfx' | 'burn';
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
  bleed: number; // seconds left
  revProg: number; // 0..1
  cash: number;
  kills: number;
  revives: number;
  weap: WeaponId;
  owned: WeaponId[];
  lvls: Record<WeaponId, number>;
  ammo: number;
  mag: number;
  reserve: number;
  reload: number; // 0..1 progress if >0
  dashCd: number;
  invuln: number;
}

// Compact zombie snap for 120+ simultaneous zombies at 20Hz
export interface ZombieSnap {
  id: number;
  k: ZombieKind;
  x: number;
  y: number;
  a: number;
  hp: number;
  mhp: number;
  burn: number; // >0 burning
  tele: number; // >0 juggernaut slam telegraph 0..1
}

export interface GateSnap {
  id: GateId;
  hp: number;
  maxHp: number;
  repairing: boolean;
}

export interface TurretSnap {
  id: number;
  level: number; // 0 = empty pad, 1..3 = active turret
  x: number;
  y: number;
  aim: number;
  ammo: number;
  maxAmmo: number;
  ownerName: string;
}

export interface ProjectileSnap {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: 'bullet' | 'pellet' | 'plasma' | 'acid' | 'turret';
  c: string;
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
  maxWaves: number; // 0 for endless, 10 for extraction
  prepTimer: number;
  extractTimer: number;
  elapsed: number;
  zombiesRemaining: number; // alive + queued
  banner: string;
  players: PlayerSnap[];
  zombies: ZombieSnap[];
  gates: GateSnap[];
  turrets: TurretSnap[];
  projs: ProjectileSnap[];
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
  action: 'switch_weapon' | 'buy_weapon' | 'upgrade_weapon' | 'buy_ammo' | 'buy_med' | 'deploy_turret' | 'restart';
  weaponId?: WeaponId;
  padId?: number;
}

export type GamePacket = HostSnapshotPacket | ClientInputPacket | ClientActionPacket;
