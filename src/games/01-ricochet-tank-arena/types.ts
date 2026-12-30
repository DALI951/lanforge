export type TankMode =
  | 'Free-for-All'
  | 'Team Deathmatch'
  | 'One-Shot Instagib'
  | 'Solo Bot Gauntlet';

export type DriveStyle = 'direct' | 'hull';

export type WeaponId =
  | 'standard'
  | 'spread'
  | 'rail'
  | 'homing'
  | 'mine'
  | 'shield'
  | 'gatling'
  | 'emp'
  | 'rc';

export type CrateWeaponId = Exclude<WeaponId, 'standard'>;

export const CRATE_WEAPONS: readonly CrateWeaponId[] = [
  'spread',
  'rail',
  'homing',
  'mine',
  'shield',
  'gatling',
  'emp',
  'rc'
] as const;

export interface WeaponMeta {
  id: WeaponId;
  label: string;
  shortLabel: string;
  color: string;
  glow: string;
  charges: number;
  desc: string;
}

export const WEAPON_META: Record<WeaponId, WeaponMeta> = {
  standard: {
    id: 'standard',
    label: 'Ricochet Shell',
    shortLabel: 'SHELL',
    color: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.5)',
    charges: 0,
    desc: 'Classic steel-bouncing plasma shell'
  },
  spread: {
    id: 'spread',
    label: 'Triple Spread',
    shortLabel: 'SPREAD',
    color: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.55)',
    charges: 2,
    desc: '3-way ricochet fan burst'
  },
  rail: {
    id: 'rail',
    label: 'Rail Laser',
    shortLabel: 'LASER',
    color: '#22D3EE',
    glow: 'rgba(34, 211, 238, 0.65)',
    charges: 1,
    desc: 'Instant bounce beam with aim preview'
  },
  homing: {
    id: 'homing',
    label: 'Homing Missile',
    shortLabel: 'HOMING',
    color: '#FB923C',
    glow: 'rgba(251, 146, 60, 0.6)',
    charges: 1,
    desc: 'Tracks nearest enemy around corners'
  },
  mine: {
    id: 'mine',
    label: 'Proximity Mine',
    shortLabel: 'MINE',
    color: '#F43F5E',
    glow: 'rgba(244, 63, 94, 0.6)',
    charges: 2,
    desc: 'Cloaked floor trap with blast ring'
  },
  shield: {
    id: 'shield',
    label: 'Shield Dome',
    shortLabel: 'SHIELD',
    color: '#34D399',
    glow: 'rgba(52, 211, 153, 0.6)',
    charges: 1,
    desc: 'Deflects 1 lethal impact or beam'
  },
  gatling: {
    id: 'gatling',
    label: 'Gatling Burst',
    shortLabel: 'GATLING',
    color: '#FACC15',
    glow: 'rgba(250, 204, 21, 0.55)',
    charges: 1,
    desc: '6-round rapid suppression burst'
  },
  emp: {
    id: 'emp',
    label: 'EMP Blast',
    shortLabel: 'EMP',
    color: '#818CF8',
    glow: 'rgba(129, 140, 248, 0.65)',
    charges: 1,
    desc: 'Clears shells, breaks shields, stuns foes'
  },
  rc: {
    id: 'rc',
    label: 'RC Guided Shell',
    shortLabel: 'RC SHELL',
    color: '#F472B6',
    glow: 'rgba(244, 114, 182, 0.65)',
    charges: 1,
    desc: 'Steer shell mid-flight with your aim'
  }
};

export const TANK_PALETTE = [
  '#38BDF8', // Sky Cyan
  '#F43F5E', // Crimson Rose
  '#F59E0B', // Amber Gold
  '#34D399', // Emerald
  '#A78BFA', // Violet
  '#FB923C', // Tangerine
  '#22D3EE', // Electric Aqua
  '#F472B6', // Hot Pink
  '#FACC15', // Volt Yellow
  '#818CF8'  // Indigo Pulse
];

export const TEAM_A_COLOR = '#38BDF8';
export const TEAM_B_COLOR = '#F43F5E';

export const CELL_SIZE = 96;
export const WALL_HALF_T = 5.5;
export const TANK_RADIUS = 16.5;
export const SHELL_RADIUS = 4.6;
export const MINI_SHELL_RADIUS = 3.6;
export const HOMING_RADIUS = 5.8;
export const RC_RADIUS = 6.2;
export const MINE_RADIUS = 10.5;
export const MINE_TRIGGER_RADIUS = 42;
export const MINE_BLAST_RADIUS = 88;
export const CRATE_RADIUS = 14.5;
export const EMP_RADIUS = 195;

export const TANK_SPEED = 205;
export const TANK_REVERSE_SPEED = 145;
export const TANK_TURN_SPEED = 4.3;
export const DASH_SPEED = 560;
export const DASH_DURATION = 0.16;
export const DASH_COOLDOWN = 2.6;
export const SHELL_SPEED = 420;
export const INSTAGIB_RELOAD = 0.92;
export const STANDARD_RELOAD = 0.34;
export const MAX_ACTIVE_SHELLS_PER_TANK = 5;
export const SHELL_LIFETIME = 7.5;
export const SUDDEN_DEATH_DELAY = 45;
export const SUDDEN_DEATH_DURATION = 42;

export const FIXED_DT = 1 / 60;
export const SNAPSHOT_HZ = 30;
export const ROUND_COUNTDOWN_SEC = 1.6;
export const ROUND_END_SEC = 2.3;

export interface Vec2 {
  x: number;
  y: number;
}

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isBorder: boolean;
}

export interface MazeData {
  mazeId: number;
  cols: number;
  rows: number;
  cellSize: number;
  width: number;
  height: number;
  /** Row-major horizontal walls: hWalls[r * cols + c] sits on the top edge of cell (c,r), r in 0..rows */
  hWalls: number[];
  /** Row-major vertical walls: vWalls[r * (cols + 1) + c] sits on the left edge of cell (c,r), c in 0..cols */
  vWalls: number[];
  segments: WallSegment[];
  spawns: Vec2[];
}

export interface TankSettings {
  scoreLimit: number;
  bounces: number;
  suddenDeath: boolean;
  mode: TankMode;
}

export interface TankEntity {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  team: 'A' | 'B' | 'FFA';
  x: number;
  y: number;
  vx: number;
  vy: number;
  hullAngle: number;
  turretAngle: number;
  alive: boolean;
  shieldHp: number;
  shieldTimer: number;
  weapon: WeaponId;
  ammo: number;
  reloadTimer: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirY: number;
  stunTimer: number;
  zoneExposure: number;
  gatlingRemaining: number;
  gatlingTimer: number;
  recoil: number;
  activeRcId: number | null;
  activeShells: number;
  lives: number;
  kills: number;
  deaths: number;
  bankKills: number;
  roundWins: number;
  streak: number;
  bestStreak: number;
  score: number;
  inputSeq: number;
  lastFirePressed: boolean;
  lastDashPressed: boolean;
  treadAccum: number;
  disconnected?: boolean;
  rejoinInvulnTimer?: number;
}

export type ProjectileKind = 'shell' | 'mini' | 'spread' | 'homing' | 'rc';

export interface ProjectileEntity {
  id: number;
  kind: ProjectileKind;
  ownerId: string;
  ownerTeam: 'A' | 'B' | 'FFA';
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  bounces: number;
  maxBounces: number;
  age: number;
  maxAge: number;
  targetId: string | null;
}

export interface MineEntity {
  id: number;
  ownerId: string;
  ownerTeam: 'A' | 'B' | 'FFA';
  color: string;
  x: number;
  y: number;
  age: number;
  armed: boolean;
  pulse: number;
}

export interface CrateEntity {
  id: number;
  weapon: CrateWeaponId;
  x: number;
  y: number;
  age: number;
  bobPhase: number;
}

export interface LaserBeamTrace {
  id: number;
  ownerId: string;
  color: string;
  points: Vec2[];
  life: number;
  maxLife: number;
}

export interface EmpWave {
  id: number;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface KillFeedItem {
  id: number;
  killerName: string;
  killerColor: string;
  victimName: string;
  victimColor: string;
  weapon: WeaponId;
  bounces: number;
  selfKill: boolean;
  zoneKill: boolean;
  timestamp: number;
}

export interface RoundZoneState {
  enabled: boolean;
  active: boolean;
  progress: number; // 0 = full open, 1 = fully closed
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  countdown: number;
}

export type MatchPhase = 'countdown' | 'playing' | 'round-end' | 'match-end';

export interface PlayerInputState {
  seq: number;
  /** Direct mode: desired move X/Y (-1..1). Hull mode: mvx = turn (-1 left, +1 right), mvy = throttle (-1 rev, +1 fwd) */
  mvx: number;
  mvy: number;
  aimAngle: number;
  fire: boolean;
  dash: boolean;
  driveStyle: DriveStyle;
}

export interface MatchBanner {
  title: string;
  subtitle: string;
  accent: string;
}

/* ----------------------------------------------------------
   COMPACT WIRE PACKETS (LAN Host <-> Client)
   ---------------------------------------------------------- */
export interface WireInputPacket {
  t: 'in';
  seq: number;
  mx: number;
  my: number;
  a: number;
  f: number; // bit 0 fire, bit 1 dash, bit 2 hull-mode
}

export interface WireSyncRequestPacket {
  t: 'rq';
}

export interface WireMazePacket {
  t: 'mz';
  id: number;
  c: number;
  r: number;
  cs: number;
  h: number[];
  v: number[];
}

export type WireTankTuple = [
  string, // 0 id
  string, // 1 name
  string, // 2 color
  number, // 3 flags: bit0 alive, bit1 bot, bit2 shield, bit3 stunned, bit4 dashing, bit5 hasRc
  number, // 4 x (1 decimal)
  number, // 5 y
  number, // 6 hullAngle (rad 3 dec)
  number, // 7 turretAngle
  number, // 8 weapon index
  number, // 9 ammo
  number, // 10 dashCdPct (0..100)
  number, // 11 recoil (0..100)
  number, // 12 score / kills
  number, // 13 deaths
  number, // 14 bankKills
  number, // 15 lives
  number, // 16 team (0=FFA, 1=A, 2=B)
  number, // 17 zoneExposure (0..100)
  number  // 18 streak
];

export type WireProjectileTuple = [
  number, // 0 id
  number, // 1 kind index
  string, // 2 color
  number, // 3 x
  number, // 4 y
  number, // 5 vx
  number, // 6 vy
  number, // 7 bounces
  number, // 8 maxBounces
  number  // 9 radius
];

export type WireMineTuple = [
  number, // 0 id
  string, // 1 color
  number, // 2 x
  number, // 3 y
  number  // 4 armed (0/1)
];

export type WireCrateTuple = [
  number, // 0 id
  number, // 1 weapon index (CrateWeaponId)
  number, // 2 x
  number  // 3 y
];

export interface WireSnapshotPacket {
  t: 'sn';
  tick: number;
  mz: number;
  ph: number; // 0 countdown, 1 playing, 2 round-end, 3 match-end
  pt: number; // phase timer
  rt: number; // round elapsed time
  rn: number; // round number / wave
  sl: number; // scoreLimit
  bn: number; // max bounces
  md: number; // mode index
  ta: number; // team A score
  tb: number; // team B score
  z: [number, number, number, number, number, number, number]; // enabled, active, progress, minX, minY, maxX, maxY
  b?: MatchBanner | null;
  tk: WireTankTuple[];
  pr: WireProjectileTuple[];
  mn: WireMineTuple[];
  cr: WireCrateTuple[];
}

export type SimEvent =
  | { kind: 'shot'; x: number; y: number; angle: number; color: string; weapon: WeaponId }
  | { kind: 'bounce'; x: number; y: number; nx: number; ny: number; bounces: number; color: string }
  | { kind: 'explode'; x: number; y: number; color: string; size: number }
  | { kind: 'pickup'; x: number; y: number; color: string; weapon: WeaponId; playerName: string; playerId: string }
  | { kind: 'shield-hit'; x: number; y: number; color: string }
  | { kind: 'dash'; x: number; y: number; angle: number; color: string }
  | { kind: 'laser'; points: Vec2[]; color: string; ownerId: string }
  | { kind: 'emp'; x: number; y: number; maxRadius: number; color: string }
  | { kind: 'kill'; item: KillFeedItem; x: number; y: number }
  | { kind: 'mine-arm'; x: number; y: number }
  | { kind: 'round-start'; round: number }
  | { kind: 'round-end'; winnerName: string; color: string }
  | { kind: 'match-end'; winnerName: string; color: string }
  | { kind: 'zone-tick'; x: number; y: number };

export interface WireEventPacket {
  t: 'ev';
  ev: SimEvent;
}

export type GameWirePacket =
  | WireInputPacket
  | WireSyncRequestPacket
  | WireMazePacket
  | WireSnapshotPacket
  | WireEventPacket;

export const WEAPON_ORDER: WeaponId[] = [
  'standard',
  'spread',
  'rail',
  'homing',
  'mine',
  'shield',
  'gatling',
  'emp',
  'rc'
];

export const PROJECTILE_KINDS: ProjectileKind[] = [
  'shell',
  'mini',
  'spread',
  'homing',
  'rc'
];

export const MODE_ORDER: TankMode[] = [
  'Free-for-All',
  'Team Deathmatch',
  'One-Shot Instagib',
  'Solo Bot Gauntlet'
];

export interface HudPlayerSummary {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  team: 'A' | 'B' | 'FFA';
  alive: boolean;
  score: number;
  deaths: number;
  bankKills: number;
  lives: number;
  streak: number;
  weapon: WeaponId;
  ammo: number;
  shield: boolean;
  dashReadyPct: number;
  hasActiveRc: boolean;
}

export interface HudSnapshot {
  phase: MatchPhase;
  phaseTimer: number;
  roundNumber: number;
  roundTime: number;
  mode: TankMode;
  scoreLimit: number;
  bounces: number;
  teamAScore: number;
  teamBScore: number;
  zoneEnabled: boolean;
  zoneActive: boolean;
  zoneCountdown: number;
  banner: MatchBanner | null;
  players: HudPlayerSummary[];
  self: HudPlayerSummary | null;
  killFeed: KillFeedItem[];
  mazeCols: number;
  mazeRows: number;
  connected: boolean;
}
