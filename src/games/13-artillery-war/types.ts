export const GAME_TAG = '13-aw' as const;

export const WORLD_W = 1920;
export const WORLD_H = 960;
export const BASE_WATER_Y = 895;
export const GRAVITY = 420; // px/s^2
export const WIND_ACCEL = 8.4; // px/s^2 per wind unit
export const MAX_FIRE_SPEED = 1040; // px/s at 100% power
export const MIN_FIRE_SPEED = 140; // px/s at 0% power
export const TANK_RADIUS = 17;
export const TANK_MAX_HP = 100;
export const TANK_MAX_FUEL = 100;

export type TerrainType = 'Canyon Ridge' | 'Twin Islands' | 'Cavern Arches';
export type GameMode = 'Classic Artillery' | 'Team War' | 'Simultaneous Aim' | 'High-Wind Chaos';
export type TeamId = 'A' | 'B' | 'FFA';

export type WeaponId =
  | 'bazooka'
  | 'mortar'
  | 'cluster'
  | 'digger'
  | 'grenade'
  | 'airstrike'
  | 'napalm'
  | 'homing'
  | 'laser'
  | 'earthquake'
  | 'teleport'
  | 'jetpack'
  | 'girder'
  | 'bunker_buster'
  | 'mirv'
  | 'roller'
  | 'emp_frost'
  | 'nuke';

export type WeaponCategory = 'ballistic' | 'special' | 'utility' | 'super';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  hotkey?: string;
  category: WeaponCategory;
  color: string;
  accent: string;
  startAmmo: number; // -1 for infinite
  crateWeight: number; // 0 = never in crate
  crateGrant: number;
  damage: number;
  blastRadius: number;
  knockback: number;
  windFactor: number;
  gravityFactor: number;
  fuseSec?: number;
  bounces?: number;
  targeted?: boolean; // Click/aim on map directly (airstrike, girder, laser)
  instant?: boolean; // Instant fire (laser, earthquake, girder, jetpack)
  desc: string;
}

export interface TankState {
  id: string;
  name: string;
  avatarColor: string;
  team: TeamId;
  isBot: boolean;
  disconnected?: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angleDeg: number; // 0 = right, 90 = up, 180 = left
  power: number; // 0..100
  hp: number;
  maxHp: number;
  alive: boolean;
  fuel: number;
  slopeAngle: number; // terrain tangent angle in radians
  facing: 1 | -1;
  grounded: boolean;
  fallStartY: number | null;
  weaponId: WeaponId;
  ammo: Record<WeaponId, number>;
  lastShotAngle: number | null;
  lastShotPower: number | null;
  kills: number;
  damageDealt: number;
  recoil: number; // 0..1 visual
  hitFlash: number; // 0..1 visual
  shieldFlash: number; // 0..1 visual
  targetX: number;
  targetY: number;
  frozenTurns: number;
  jetpackFuel: number; // active hop timer
  lockedShot: boolean; // Simultaneous Aim mode
  aiSkill: number; // 0.3..0.95
  pendingFallDeath?: boolean;
  lastAttackerId?: string | null;
  lastHitAge?: number;
}

export type ProjectileKind =
  | 'bazooka'
  | 'mortar'
  | 'cluster_parent'
  | 'cluster_child'
  | 'digger'
  | 'grenade'
  | 'airstrike_bomb'
  | 'napalm_parent'
  | 'napalm_drop'
  | 'homing'
  | 'teleport'
  | 'bunker_buster'
  | 'mirv_parent'
  | 'mirv_child'
  | 'roller'
  | 'emp_frost'
  | 'nuke';

export interface ProjectileState {
  id: number;
  ownerId: string;
  kind: ProjectileKind;
  weaponId: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  accent: string;
  age: number;
  maxAge: number;
  fuse: number; // >0 counts down
  bouncesLeft: number;
  windFactor: number;
  gravityFactor: number;
  splitDone: boolean;
  drillLeft: number; // for tunnel digger / bunker buster
  drilling: boolean;
  homingTargetId?: string;
  homingDelay?: number;
  trail: Array<{ x: number; y: number }>;
  burning?: boolean;
}

export interface CrateState {
  id: number;
  x: number;
  y: number;
  vy: number;
  grounded: boolean;
  kind: 'weapon' | 'medkit';
  weaponId?: WeaponId;
  amount: number;
  bobPhase: number;
}

export interface JetState {
  id: number;
  x: number;
  y: number;
  dir: 1 | -1;
  targetX: number;
  bombsDropped: number;
  nextDropX: number;
  ownerId: string;
  color: string;
}

export type TerrainOp =
  | { kind: 'crater'; x: number; y: number; r: number; scorch?: boolean }
  | { kind: 'laser'; x1: number; y1: number; x2: number; y2: number; r: number }
  | { kind: 'girder'; x: number; y: number; angle: number; len: number; thick: number }
  | { kind: 'quake'; seed: number; intensity: number };

export type FxEvent =
  | { kind: 'explode'; x: number; y: number; r: number; color: string; heavy?: boolean; nuke?: boolean; frost?: boolean }
  | { kind: 'laser'; x1: number; y1: number; x2: number; y2: number; color: string }
  | { kind: 'damage'; x: number; y: number; text: string; color: string }
  | { kind: 'splash'; x: number; y: number; color?: string }
  | { kind: 'teleport'; x1: number; y1: number; x2: number; y2: number; color: string }
  | { kind: 'crate'; x: number; y: number; text: string; color: string }
  | { kind: 'fire_shot'; x: number; y: number; angleDeg: number; weaponId: WeaponId; ownerId: string }
  | { kind: 'bounce'; x: number; y: number }
  | { kind: 'split'; x: number; y: number; color: string }
  | { kind: 'quake'; intensity: number }
  | { kind: 'jet'; x: number; y: number; dir: 1 | -1 }
  | { kind: 'girder'; x: number; y: number }
  | { kind: 'turn'; name: string; color: string; wind: number; round: number }
  | { kind: 'sfx'; sound: string; gain?: number };

export type MatchPhase =
  | 'turn_intro'
  | 'aiming'
  | 'simultaneous_aim'
  | 'resolving'
  | 'post_shot'
  | 'game_over';

export interface StandingEntry {
  id: string;
  name: string;
  color: string;
  team: TeamId;
  alive: boolean;
  hp: number;
  kills: number;
  damageDealt: number;
  isBot: boolean;
}

export interface CompactTankSnap {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number; // angleDeg
  p: number; // power
  hp: number;
  al: boolean; // alive
  f: number; // fuel
  sl: number; // slopeAngle
  fc: 1 | -1; // facing
  g: boolean; // grounded
  w: WeaponId;
  am: Record<WeaponId, number>;
  la: number | null;
  lp: number | null;
  k: number; // kills
  dd: number; // damageDealt
  rc: number; // recoil
  hf: number; // hitFlash
  tx: number;
  ty: number;
  fr: number; // frozenTurns
  lk: boolean; // lockedShot
  jp: number; // jetpackFuel
}

export interface CompactProjSnap {
  id: number;
  ow: string;
  k: ProjectileKind;
  w: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  c: string;
  ac: string;
  fu: number;
  dr: boolean;
}

export interface CompactCrateSnap {
  id: number;
  x: number;
  y: number;
  g: boolean;
  k: 'weapon' | 'medkit';
  w?: WeaponId;
  am: number;
}

export interface CompactJetSnap {
  id: number;
  x: number;
  y: number;
  d: 1 | -1;
  c: string;
}

export interface SimMatchConfig {
  seed: number;
  terrainType: TerrainType;
  mode: GameMode;
  turnSeconds: number;
  windShifts: boolean;
}

export interface ClientToHostPacket {
  g: typeof GAME_TAG;
  t: 'aim' | 'move' | 'fire' | 'lock' | 'sync_req' | 'jet_end';
  playerId: string;
  angle?: number;
  power?: number;
  weaponId?: WeaponId;
  targetX?: number;
  targetY?: number;
  dir?: -1 | 0 | 1;
}

export type HostToClientPacket =
  | {
      g: typeof GAME_TAG;
      t: 'init';
      config: SimMatchConfig;
      tanks: TankState[];
      wind: number;
      waterLevel: number;
      round: number;
      activePlayerId: string;
      phase: MatchPhase;
      turnTimer: number;
      opLog: TerrainOp[];
      winnerLabel?: string;
      winnerTeam?: TeamId | null;
      standings?: StandingEntry[];
    }
  | {
      g: typeof GAME_TAG;
      t: 'snap';
      seq: number;
      phase: MatchPhase;
      round: number;
      turnIndex: number;
      turnTimer: number;
      wind: number;
      waterLevel: number;
      activePlayerId: string;
      tanks: CompactTankSnap[];
      projs: CompactProjSnap[];
      crates: CompactCrateSnap[];
      jets: CompactJetSnap[];
      camX: number;
      camY: number;
      camZoom: number;
      banner: string;
      suddenDeath: boolean;
      opCount: number;
    }
  | {
      g: typeof GAME_TAG;
      t: 'op';
      idx: number;
      op: TerrainOp;
    }
  | {
      g: typeof GAME_TAG;
      t: 'fx';
      fx: FxEvent;
    }
  | {
      g: typeof GAME_TAG;
      t: 'over';
      winnerLabel: string;
      winnerTeam: TeamId | null;
      standings: StandingEntry[];
    };

export type AnyGamePacket = ClientToHostPacket | HostToClientPacket;
