export const GAME_ID = '02-blast-grid';
export const GAME_VERSION = '1.0.0';

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
export const SNAPSHOT_HZ = 25;
export const SNAPSHOT_INTERVAL = 1 / SNAPSHOT_HZ;

export const BOMB_FUSE_SEC = 2.65;
export const REMOTE_MAX_FUSE_SEC = 10.0;
export const CHAIN_DELAY_SEC = 0.055;
export const FLAME_DURATION_SEC = 0.52;
export const POWERUP_IMMUNITY_SEC = 0.85;
export const GHOST_COOLDOWN_SEC = 3.8;
export const GHOST_FLIGHT_SEC = 0.62;
export const THROW_FLIGHT_SEC = 0.42;
export const IRON_WARNING_SEC = 0.9;
export const CURSE_DURATION_SEC = 10.0;
export const CURSE_PASS_COOLDOWN_SEC = 0.95;
export const SHIELD_INVULN_SEC = 1.25;
export const COUNTDOWN_SEC = 2.6;
export const ROUND_OVER_SEC = 3.4;
export const PLAYER_RADIUS = 0.32;
export const CORNER_ASSIST = 0.43;
export const RAIL_OFFSET = 0.6;

export const BASE_SPEED = 4.1; // tiles/sec
export const SPEED_STEP = 0.62;
export const MAX_SPEED_LEVEL = 4;
export const MAX_BOMBS = 8;
export const MAX_FIRE = 9;
export const KICK_SPEED = 9.4;

export const TILE_EMPTY = 0;
export const TILE_WALL = 1; // Outer perimeter & odd-grid steel pillars
export const TILE_CRATE = 2; // Destructible neon crate
export const TILE_IRON = 3; // Sudden-death falling iron block

export type TileType = 0 | 1 | 2 | 3;

export type PowerUpType = 'bomb' | 'fire' | 'speed' | 'kick' | 'remote' | 'shield' | 'skull';

export type CurseType = 'none' | 'reverse' | 'autobomb' | 'hyper' | 'microfire';

export type Direction = 0 | 1 | 2 | 3; // 0: up, 1: right, 2: down, 3: left

export type GameMode =
  | 'Last Bomber Standing'
  | 'Team Blast'
  | 'Sudden Death Chaos'
  | 'Solo vs AI';

export type PowerUpRate = 'Low' | 'Standard' | 'Overdrive';

export type MatchPhase = 'countdown' | 'playing' | 'round_over' | 'match_over';

export interface BlastGridSettings {
  roundsToWin: number;
  powerupRate: PowerUpRate;
  revengeCarts: boolean;
  mode: GameMode;
  botCountOverride: number; // 0 = auto (fill to 4 when solo)
}

export interface PlayerConfig {
  id: string;
  name: string;
  color: string;
  badge: string;
  team: 'A' | 'B' | 'FFA';
  isBot: boolean;
  isHost: boolean;
}

export interface PlayerEntity {
  id: string;
  idx: number;
  name: string;
  color: string;
  badge: string;
  team: 'A' | 'B' | 'FFA';
  isBot: boolean;
  isHost: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: Direction;
  alive: boolean;
  ghost: boolean;
  ghostDist: number;
  ghostCooldown: number;
  bombsMax: number;
  bombsActive: number;
  fireRange: number;
  speedLevel: number;
  hasKick: boolean;
  hasRemote: boolean;
  hasShield: boolean;
  curse: CurseType;
  curseTimer: number;
  cursePassCooldown: number;
  invulnTimer: number;
  stunTimer: number;
  dropCooldown: number;
  actionCooldown: number;
  kills: number;
  ghostKills: number;
  cratesBroken: number;
  wins: number;
  survivedRounds: number;
  walkPhase: number;
  deadAt: number | null;
}

export interface BombEntity {
  id: number;
  ownerId: string;
  tx: number;
  ty: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  range: number;
  fuse: number;
  maxFuse: number;
  remote: boolean;
  isGhost: boolean;
  passThroughIds: string[];
  // Flight state for thrown or ghost-lobbed bombs
  flying: boolean;
  flyStartX: number;
  flyStartY: number;
  flyTargetX: number;
  flyTargetY: number;
  flyTimer: number;
  flyDuration: number;
  flyHeight: number;
}

export interface FlameTile {
  x: number;
  y: number;
  timer: number;
  maxTimer: number;
  ownerId: string;
  isGhost: boolean;
  axis: 'center' | 'h' | 'v';
  tip: '' | 'u' | 'r' | 'd' | 'l';
}

export interface PowerUpEntity {
  id: number;
  x: number; // tile x
  y: number; // tile y
  type: PowerUpType;
  immuneTimer: number;
  age: number;
}

export interface FallingBlock {
  x: number;
  y: number;
  timer: number;
  duration: number;
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerColor: string;
  victimName: string;
  victimColor: string;
  cause: 'blast' | 'chain' | 'ghost' | 'iron' | 'self';
  at: number;
}

export interface RoundResult {
  winnerId: string | null;
  winnerName: string;
  winnerColor: string;
  winnerTeam: 'A' | 'B' | null;
  isDraw: boolean;
  isMatchOver: boolean;
  roundNumber: number;
}

export interface PlayerInputState {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
  drop: boolean;
  action: boolean;
  lastSeq: number;
  lastAxis: 'x' | 'y';
}

// Compact tuple formats for low-bandwidth 25Hz LAN sync
export type NetPlayerTuple = [
  idx: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  dir: Direction,
  flags: number, // bit0 alive, bit1 ghost, bit2 kick, bit3 remote, bit4 shield, bit5 stunned, bit6 invuln
  ghostDist: number,
  ghostCd: number,
  bombsMax: number,
  fireRange: number,
  speedLevel: number,
  curse: CurseType,
  curseT: number,
  kills: number,
  wins: number,
  ghostKills: number,
  cratesBroken: number
];

export type NetBombTuple = [
  id: number,
  ownerIdx: number,
  x: number,
  y: number,
  tx: number,
  ty: number,
  fuse: number,
  maxFuse: number,
  range: number,
  flags: number, // bit0 remote, bit1 isGhost, bit2 flying, bit3 moving
  flyT: number,
  flyDur: number,
  flySX: number,
  flySY: number,
  flyTX: number,
  flyTY: number,
  flyH: number
];

export type NetFlameTuple = [
  x: number,
  y: number,
  t: number,
  maxT: number,
  axisAndFlags: number, // bits 0-1: 0 center, 1 h, 2 v; bit 2 (4): isGhost
  tip: 0 | 1 | 2 | 3 | 4 // 0 none, 1 u, 2 r, 3 d, 4 l
];

export type NetPowerUpTuple = [id: number, x: number, y: number, type: PowerUpType, age: number];

export type NetFallingTuple = [x: number, y: number, t: number, dur: number];

export interface ClientInputPacket {
  t: 'bg:input';
  id: string;
  seq: number;
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
  drop: boolean;
  action: boolean;
  lastAxis: 'x' | 'y';
}

export interface HostFullPacket {
  t: 'bg:full';
  tick: number;
  round: number;
  phase: MatchPhase;
  phaseTimer: number;
  elapsed: number;
  suddenDeathStarted: boolean;
  suddenDeathAt: number;
  width: number;
  height: number;
  tiles: string; // digits '0'..'3', length width*height
  settings: BlastGridSettings;
  meta: {
    id: string;
    idx: number;
    name: string;
    color: string;
    badge: string;
    team: 'A' | 'B' | 'FFA';
    isBot: boolean;
    isHost: boolean;
  }[];
  players: NetPlayerTuple[];
  bombs: NetBombTuple[];
  flames: NetFlameTuple[];
  powerups: NetPowerUpTuple[];
  falling: NetFallingTuple[];
  killFeed: KillFeedEntry[];
  roundResult: RoundResult | null;
  teamWins: { A: number; B: number };
}

export interface HostSnapPacket {
  t: 'bg:snap';
  tick: number;
  round: number;
  phase: MatchPhase;
  phaseTimer: number;
  elapsed: number;
  suddenDeathStarted: boolean;
  tileDiffs: [number, number][]; // [index, tileValue]
  players: NetPlayerTuple[];
  bombs: NetBombTuple[];
  flames: NetFlameTuple[];
  powerups: NetPowerUpTuple[];
  falling: NetFallingTuple[];
  teamWins: { A: number; B: number };
}

export type GameEventKind =
  | 'drop'
  | 'explode'
  | 'kick'
  | 'throw'
  | 'ghostLob'
  | 'pickup'
  | 'curse'
  | 'cursePass'
  | 'shieldBreak'
  | 'death'
  | 'ironSlam'
  | 'remote'
  | 'suddenDeath'
  | 'countdown'
  | 'roundStart'
  | 'roundEnd'
  | 'matchEnd'
  | 'powerupBurn'
  | 'crateBreak';

export interface HostEventPacket {
  t: 'bg:evt';
  kind: GameEventKind;
  x?: number;
  y?: number;
  power?: number; // e.g. chain count or flame size
  text?: string;
  color?: string;
  killFeed?: KillFeedEntry;
  roundResult?: RoundResult;
  id?: string;
}

export interface GameControlPacket {
  t: 'bg:cmd';
  cmd: 'syncReq' | 'rematch';
  id?: string;
}

export type BlastGridPacket =
  | ClientInputPacket
  | HostFullPacket
  | HostSnapPacket
  | HostEventPacket
  | GameControlPacket;

// Client-side render snapshot (interpolatable)
export interface RenderState {
  tick: number;
  round: number;
  phase: MatchPhase;
  phaseTimer: number;
  elapsed: number;
  suddenDeathStarted: boolean;
  suddenDeathAt: number;
  width: number;
  height: number;
  tiles: Uint8Array;
  settings: BlastGridSettings;
  players: PlayerEntity[];
  bombs: BombEntity[];
  flames: FlameTile[];
  powerups: PowerUpEntity[];
  falling: FallingBlock[];
  killFeed: KillFeedEntry[];
  roundResult: RoundResult | null;
  teamWins: { A: number; B: number };
}

export interface SimEvent {
  kind: GameEventKind;
  x?: number;
  y?: number;
  power?: number;
  text?: string;
  color?: string;
  killFeed?: KillFeedEntry;
  roundResult?: RoundResult;
  id?: string;
}

export const POWERUP_INFO: Record<
  PowerUpType,
  { label: string; color: string; bg: string; short: string }
> = {
  bomb: { label: '+BOMB', color: '#38BDF8', bg: '#0C2B42', short: 'B+' },
  fire: { label: '+FIRE', color: '#FB923C', bg: '#3E1C0E', short: 'F+' },
  speed: { label: 'TURBO', color: '#FACC15', bg: '#3A3109', short: 'SPD' },
  kick: { label: 'KICK', color: '#22D3EE', bg: '#092F3B', short: 'KCK' },
  remote: { label: 'REMOTE', color: '#C084FC', bg: '#2C1440', short: 'DET' },
  shield: { label: 'SHIELD', color: '#34D399', bg: '#0B3325', short: 'SHD' },
  skull: { label: 'CURSE', color: '#F43F5E', bg: '#3D0F1C', short: 'HEX' }
};

export const CURSE_LABELS: Record<CurseType, string> = {
  none: '',
  reverse: 'REVERSED!',
  autobomb: 'AUTO-BOMB!',
  hyper: 'HYPER!',
  microfire: 'STUBBY!'
};

export const BOT_ROSTER: { name: string; color: string; badge: string }[] = [
  { name: 'Pyro-AI', color: '#38BDF8', badge: 'PY' },
  { name: 'Cinder-Bot', color: '#F43F5E', badge: 'CN' },
  { name: 'Volt-AI', color: '#34D399', badge: 'VL' },
  { name: 'Kilo-Bot', color: '#A78BFA', badge: 'KL' },
  { name: 'Fuse-AI', color: '#FACC15', badge: 'FS' },
  { name: 'Ash-Bot', color: '#22D3EE', badge: 'AS' },
  { name: 'Flare-AI', color: '#F472B6', badge: 'FL' },
  { name: 'Spark-Bot', color: '#84CC16', badge: 'SP' },
  { name: 'Magma-AI', color: '#FB923C', badge: 'MG' }
];
