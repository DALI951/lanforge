export type PaintballMode = 'Capture the Flag' | 'Domination' | 'Insta-Gib FFA';

export type LoadoutId = 'smg' | 'shotgun' | 'sniper' | 'burst';

export type TeamId = 'A' | 'B' | 'FFA';

export type MatchPhase = 'countdown' | 'playing' | 'match-end';

export const ARENA_W = 1920;
export const ARENA_H = 1080;
export const WALL_THICKNESS = 36;
export const PLAYER_RADIUS = 17;

export const FIXED_DT = 1 / 60;
export const SNAPSHOT_HZ = 25;
export const MAX_PARTICLES = 180;
export const MAX_PROJECTILES = 180;

export const DODGE_DURATION = 0.24;
export const DODGE_COOLDOWN = 2.1;
export const DODGE_SPEED = 700;
export const BASE_MOVE_SPEED = 315;
export const FLAG_CARRIER_SPEED_MUL = 0.92;
export const FLAG_AUTO_RETURN_SEC = 14;

export const TEAM_A_COLOR = '#22d3ee';
export const TEAM_A_DARK = '#0e7490';
export const TEAM_B_COLOR = '#fb7185';
export const TEAM_B_DARK = '#be123c';

export const TEAM_A_PALETTE = ['#22d3ee', '#06b6d4', '#38bdf8', '#67e8f9'];
export const TEAM_B_PALETTE = ['#fb7185', '#f43f5e', '#e879f9', '#fda4af'];

export const FFA_COLORS = [
  '#22d3ee',
  '#fb7185',
  '#34d399',
  '#fbbf24',
  '#a78bfa',
  '#a3e635',
  '#fb923c',
  '#38bdf8',
  '#e879f9',
  '#f87171'
];

export const MODE_LIST: PaintballMode[] = [
  'Capture the Flag',
  'Domination',
  'Insta-Gib FFA'
];

export const LOADOUT_ORDER: LoadoutId[] = ['smg', 'shotgun', 'sniper', 'burst'];

export interface LoadoutSpec {
  id: LoadoutId;
  key: '1' | '2' | '3' | '4';
  name: string;
  shortName: string;
  tagline: string;
  fireCooldown: number;
  damage: number;
  projectileSpeed: number;
  pellets: number;
  spreadRad: number;
  range: number;
  projectileRadius: number;
  moveMul: number;
  burstCount: number;
  burstInterval: number;
  splatScale: number;
}

export const LOADOUTS: Record<LoadoutId, LoadoutSpec> = {
  smg: {
    id: 'smg',
    key: '1',
    name: 'Rapid SMG',
    shortName: 'SMG',
    tagline: 'Fast fire • Nimble',
    fireCooldown: 0.105,
    damage: 19,
    projectileSpeed: 1080,
    pellets: 1,
    spreadRad: 0.065,
    range: 600,
    projectileRadius: 4.5,
    moveMul: 1.12,
    burstCount: 1,
    burstInterval: 0,
    splatScale: 0.85
  },
  shotgun: {
    id: 'shotgun',
    key: '2',
    name: 'Tri-Shotgun',
    shortName: 'Shotgun',
    tagline: '5-pellet close shred',
    fireCooldown: 0.66,
    damage: 23,
    projectileSpeed: 930,
    pellets: 5,
    spreadRad: 0.34,
    range: 365,
    projectileRadius: 4.8,
    moveMul: 1.0,
    burstCount: 1,
    burstInterval: 0,
    splatScale: 0.95
  },
  sniper: {
    id: 'sniper',
    key: '3',
    name: 'Rail Sniper',
    shortName: 'Rail',
    tagline: 'Ultra-fast heavy slug',
    fireCooldown: 0.92,
    damage: 80,
    projectileSpeed: 1860,
    pellets: 1,
    spreadRad: 0.006,
    range: 1080,
    projectileRadius: 5.8,
    moveMul: 0.94,
    burstCount: 1,
    burstInterval: 0,
    splatScale: 1.35
  },
  burst: {
    id: 'burst',
    key: '4',
    name: 'Burst Rifle',
    shortName: 'Burst',
    tagline: '3-round tactical burst',
    fireCooldown: 0.44,
    damage: 27,
    projectileSpeed: 1320,
    pellets: 1,
    spreadRad: 0.022,
    range: 780,
    projectileRadius: 4.8,
    moveMul: 1.02,
    burstCount: 3,
    burstInterval: 0.062,
    splatScale: 1.0
  }
};

export interface PlayerInput {
  mx: number; // -1..1
  my: number; // -1..1
  aimAngle: number;
  fire: boolean;
  dodge: boolean;
  loadout: LoadoutId;
}

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  color: string;
  isBot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  loadout: LoadoutId;
  fireCooldown: number;
  burstRemaining: number;
  burstTimer: number;
  rollTimer: number;
  rollCooldown: number;
  rollDirX: number;
  rollDirY: number;
  invulnTimer: number;
  hitFlash: number;
  kills: number;
  deaths: number;
  captures: number;
  score: number;
  streak: number;
}

export interface ProjectileState {
  id: number;
  ownerId: string;
  team: TeamId;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  distLeft: number;
  loadout: LoadoutId;
  splatScale: number;
}

export interface FlagState {
  team: 'A' | 'B';
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  status: 'home' | 'carried' | 'dropped';
  carrierId: string | null;
  dropTimer: number;
}

export interface DomZoneState {
  id: 'A' | 'B' | 'C';
  label: string;
  x: number;
  y: number;
  radius: number;
  owner: 'A' | 'B' | null;
  progress: number; // -1 (Team A) .. +1 (Team B)
  contested: boolean;
}

export interface SplatterStamp {
  x: number;
  y: number;
  color: string;
  size: number;
  seed: number;
  kind: 'hit' | 'kill' | 'wall' | 'drop';
}

export type SoundEventType =
  | 'shot'
  | 'splat'
  | 'kill'
  | 'dodge'
  | 'flag_pickup'
  | 'flag_return'
  | 'flag_capture'
  | 'zone_capture'
  | 'match_win';

export interface SimSoundEvent {
  type: SoundEventType;
  x: number;
  y: number;
  loadout?: LoadoutId;
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerColor: string;
  victimName: string;
  victimColor: string;
  verb: string;
  time: number;
}

export interface MatchBanner {
  text: string;
  subtext?: string;
  color: string;
  timer: number;
}

// Compact wire representation for 25Hz LAN sync
export interface WirePlayer {
  id: string;
  n: string;
  t: TeamId;
  c: string;
  b: 0 | 1;
  x: number;
  y: number;
  a: number; // aimAngle
  hp: number;
  al: 0 | 1;
  rt: number; // respawnTimer
  l: LoadoutId;
  rl: number; // rollTimer
  rc: number; // rollCooldown
  iv: number; // invulnTimer
  hf: number; // hitFlash
  k: number;
  d: number;
  cp: number;
  sc: number;
}

export interface WireProjectile {
  id: number;
  c: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  l: LoadoutId;
}

export interface WireFlag {
  t: 'A' | 'B';
  x: number;
  y: number;
  s: 'home' | 'carried' | 'dropped';
  cid: string | null;
  dt: number;
}

export interface WireZone {
  id: 'A' | 'B' | 'C';
  o: 'A' | 'B' | null;
  p: number;
  ct: 0 | 1;
}

export interface WireSnapshotPacket {
  kind: 'pb_snap';
  seq: number;
  phase: MatchPhase;
  phaseTimer: number;
  matchTime: number;
  mode: PaintballMode;
  scoreLimit: number;
  splattersEnabled: boolean;
  teamAScore: number;
  teamBScore: number;
  winnerText: string | null;
  winnerColor: string | null;
  banner: MatchBanner | null;
  players: WirePlayer[];
  projectiles: WireProjectile[];
  flags: WireFlag[];
  zones: WireZone[];
  splatters: SplatterStamp[];
  sounds: SimSoundEvent[];
  killFeed: KillFeedEntry[];
}

export interface WireInputPacket {
  kind: 'pb_input';
  mx: number;
  my: number;
  a: number;
  f: 0 | 1;
  dg: 0 | 1;
  l: LoadoutId;
}

export interface WireRematchPacket {
  kind: 'pb_rematch';
}

export type PaintballWirePacket =
  | WireSnapshotPacket
  | WireInputPacket
  | WireRematchPacket;

export interface HudState {
  phase: MatchPhase;
  phaseTimer: number;
  matchTime: number;
  mode: PaintballMode;
  scoreLimit: number;
  splattersEnabled: boolean;
  teamAScore: number;
  teamBScore: number;
  winnerText: string | null;
  winnerColor: string | null;
  banner: MatchBanner | null;
  self: PlayerState | null;
  players: PlayerState[];
  flags: FlagState[];
  zones: DomZoneState[];
  killFeed: KillFeedEntry[];
  connected: boolean;
}
