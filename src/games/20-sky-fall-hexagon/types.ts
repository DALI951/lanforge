export type SkyFallMode = 'Hex-A-Gone 3-Layer' | 'Laser Sweeper' | 'Crown Gauntlet';
export type TileDecaySpeed = 'Relaxed' | 'Standard' | 'Hyper';
export type MatchPhase = 'countdown' | 'playing' | 'round_over' | 'match_over';

export interface SkyFallSettings {
  mode: SkyFallMode;
  roundsToWin: number;
  tileDecay: TileDecaySpeed;
  lasers: boolean;
}

// Input bitmask flags
export const IN_UP = 1 << 0;
export const IN_DOWN = 1 << 1;
export const IN_LEFT = 1 << 2;
export const IN_RIGHT = 1 << 3;
export const IN_JUMP = 1 << 4;
export const IN_DIVE = 1 << 5;

// Hex grid & arena constants
export const LAYER_COUNT = 3; // 0 = bottom (L1), 1 = mid (L2), 2 = top (L3)
export const HEX_RING_RADIUS = 6; // 1 + 3*6*7 = 127 tiles per layer
export const HEX_SIZE = 34; // world units (center to corner)
export const ISO_Y_SCALE = 0.78; // 2.5D vertical foreshortening

// Physics constants
export const PLAYER_RADIUS = 13;
export const MOVE_SPEED = 238;
export const AIR_ACCEL = 9.5;
export const GROUND_ACCEL = 16.5;
export const JUMP_VELOCITY = 355;
export const GRAVITY = 980;
export const DIVE_SPEED = 425;
export const DIVE_UP_BOOST = 135;
export const DIVE_DURATION = 0.27;
export const DIVE_RECOVER = 0.24;
export const DIVE_COOLDOWN = 0.95;
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER_TIME = 0.11;
export const LASER_CLEAR_Z = 22;
export const LAYER_DROP_Z = -95;
export const LAYER_ENTRY_Z = 145;
export const ELIM_DROP_Z = -135;

export const LAYER_PALETTES = [
  {
    name: 'FLOOR 1',
    short: 'L1',
    fill: '#F59E0B',
    fillDark: '#B45309',
    rim: '#FDE68A',
    crack: '#FEF3C7',
    glow: 'rgba(245, 158, 11, 0.35)'
  },
  {
    name: 'FLOOR 2',
    short: 'L2',
    fill: '#EC4899',
    fillDark: '#9D174D',
    rim: '#FBCFE8',
    crack: '#FCE7F3',
    glow: 'rgba(236, 72, 153, 0.35)'
  },
  {
    name: 'FLOOR 3',
    short: 'L3',
    fill: '#0EA5E9',
    fillDark: '#0369A1',
    rim: '#BAE6FD',
    crack: '#E0F2FE',
    glow: 'rgba(14, 165, 233, 0.35)'
  }
] as const;

export type SfxKey =
  | 'crack'
  | 'drop'
  | 'jump'
  | 'dive'
  | 'bump'
  | 'laserHit'
  | 'layerFall'
  | 'elim'
  | 'countdown'
  | 'go'
  | 'crown'
  | 'victory';

export interface SimPlayer {
  id: string;
  name: string;
  color: string;
  badge: string;
  isBot: boolean;
  disconnected?: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  layer: number; // 2 = top, 1 = mid, 0 = bottom
  facing: number;
  grounded: boolean;
  diveTimer: number;
  recoverTimer: number;
  diveCooldown: number;
  stunTimer: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  prevJumpHeld: boolean;
  prevDiveHeld: boolean;
  alive: boolean;
  eliminatedAt: number;
  crowns: number;
  tilesBroken: number;
  bumpsLanded: number;
  // AI internal state
  aiTargetTile: number;
  aiRetargetTimer: number;
  aiSkill: number;
  aiAggression: number;
}

export interface LaserBeamState {
  layer: number;
  angle: number;
  speed: number; // rad/s
  arms: number; // 1 or 2
  active: boolean;
  length: number;
}

export interface NetPlayerState {
  id: string;
  name: string;
  color: string;
  badge: string;
  isBot: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  layer: number;
  facing: number;
  grounded: boolean;
  diving: boolean;
  recovering: boolean;
  stunned: boolean;
  diveCd: number;
  alive: boolean;
  crowns: number;
  tilesBroken: number;
  bumpsLanded: number;
}

export interface NetLaserState {
  layer: number;
  angle: number;
  arms: number;
  active: boolean;
  length: number;
}

export interface FxEvent {
  type: 'jump' | 'dive' | 'bump' | 'laserHit' | 'layerFall' | 'elim' | 'tileDrop';
  x: number;
  y: number;
  z: number;
  layer: number;
  color?: string;
  tileIdx?: number;
}

export interface SkyFallSnapshot {
  type: 'sf:snap';
  epoch: number;
  seq: number;
  phase: MatchPhase;
  round: number;
  roundsToWin: number;
  timer: number; // countdown remaining, round elapsed, or round_over remaining
  mode: SkyFallMode;
  roundWinnerId: string | null;
  roundWinnerName: string | null;
  matchWinnerId: string | null;
  matchWinnerName: string | null;
  players: NetPlayerState[];
  lasers: NetLaserState[];
  // Compact tile state encoding:
  // '0' = intact, '1'..'8' = cracking progress, '9' = gone
  tileFull?: string; // 3 * 127 = 381 chars on keyframes/resets
  tileDiff?: Array<[number, string]>; // [globalTileIdx, stateChar] on delta ticks
  fx: FxEvent[];
  sfx: SfxKey[];
}

export interface SkyFallInputPacket {
  type: 'sf:input';
  epoch: number;
  mask: number;
}

export interface SkyFallRematchPacket {
  type: 'sf:rematch';
  epoch: number;
}

export type SkyFallPacket = SkyFallSnapshot | SkyFallInputPacket | SkyFallRematchPacket;

export interface HudPlayerSummary {
  id: string;
  name: string;
  color: string;
  badge: string;
  isBot: boolean;
  alive: boolean;
  layer: number;
  crowns: number;
  tilesBroken: number;
  bumpsLanded: number;
}

export interface HudState {
  phase: MatchPhase;
  round: number;
  roundsToWin: number;
  timer: number;
  mode: SkyFallMode;
  aliveCount: number;
  totalCount: number;
  selfAlive: boolean;
  selfLayer: number;
  selfDiveReadyPct: number;
  selfCrowns: number;
  spectatingName: string | null;
  roundWinnerName: string | null;
  matchWinnerName: string | null;
  players: HudPlayerSummary[];
}
