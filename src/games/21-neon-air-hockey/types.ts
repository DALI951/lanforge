import type { ActiveRoomState } from '@shared/types';

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
export const SUBSTEPS = 4;
export const SUB_DT = SIM_DT / SUBSTEPS;
export const SNAPSHOT_INTERVAL_SEC = 1 / 25; // 25Hz compact snapshots
export const HUD_THROTTLE_MS = 90; // ~11Hz React HUD updates (<= 12Hz)
export const MAX_PARTICLES = 180;

export type HockeyMode = 'classic' | 'royale' | 'frenzy';
export type SpeedPreset = 'Standard' | 'Turbo' | 'Hypersonic';
export type MatchPhase = 'countdown' | 'playing' | 'goal' | 'gameover';
export type PuckKind = 0 | 1 | 2; // 0 = standard, 1 = golden (2x), 2 = chaos (mini/fast)

export interface SimConfig {
  mode: HockeyMode;
  modeLabel: string;
  scoreLimit: number;
  puckSpeed: SpeedPreset;
  multiPuck: boolean;
}

export const NEON_PALETTE: string[] = [
  '#22D3EE', // Cyan
  '#EC4899', // Magenta
  '#A855F7', // Violet
  '#84CC16', // Lime
  '#F59E0B', // Amber
  '#FB7185', // Coral
  '#34D399', // Emerald
  '#38BDF8', // Sky
  '#F97316', // Orange
  '#FACC15'  // Gold
];

export const CLASSIC_W = 1200;
export const CLASSIC_H = 680;
export const CLASSIC_HALF_W = CLASSIC_W / 2;
export const CLASSIC_HALF_H = CLASSIC_H / 2;
export const CLASSIC_CORNER_R = 54;
export const CLASSIC_GOAL_HALF_H = 114;
export const CLASSIC_MALLET_R = 34;

export const POLY_RADIUS = 420;
export const POLY_GOAL_RATIO = 0.68; // 68% of each polygon wall is the goal opening
export const POLY_PADDLE_INSET = 34;
export const POLY_PADDLE_THICKNESS = 16;

export const PUCK_RADIUS_STD = 20;
export const PUCK_RADIUS_GOLD = 22;
export const PUCK_RADIUS_CHAOS = 15;

export interface SpeedProfile {
  serveSpeed: number;
  minSpeed: number;
  maxSpeed: number;
  smashBonus: number;
  paddleSpeed: number;
  drag: number;
}

export const SPEED_PROFILES: Record<SpeedPreset, SpeedProfile> = {
  Standard: {
    serveSpeed: 540,
    minSpeed: 290,
    maxSpeed: 1280,
    smashBonus: 360,
    paddleSpeed: 980,
    drag: 0.9992
  },
  Turbo: {
    serveSpeed: 680,
    minSpeed: 370,
    maxSpeed: 1580,
    smashBonus: 440,
    paddleSpeed: 1180,
    drag: 0.9995
  },
  Hypersonic: {
    serveSpeed: 840,
    minSpeed: 460,
    maxSpeed: 1920,
    smashBonus: 540,
    paddleSpeed: 1400,
    drag: 0.9997
  }
};

export interface Vec2 {
  x: number;
  y: number;
}

export interface PolygonEdge {
  index: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  mx: number;
  my: number;
  tx: number; // unit tangent from v1 -> v2
  ty: number;
  nx: number; // unit inward normal
  ny: number;
  length: number;
  goalHalfLen: number;
  postLen: number;
  // Goal opening endpoints
  gx1: number;
  gy1: number;
  gx2: number;
  gy2: number;
}

export interface ClientInputState {
  mx: number; // world X pointer
  my: number; // world Y pointer
  pm: boolean; // pointer active
  ax: number; // -1..1 horizontal / tangent key axis
  ay: number; // -1..1 vertical key axis
  sm: boolean; // power-smash pressed
  seq: number;
}

export interface ClientInputPacket {
  t: 'ah:in';
  mx: number;
  my: number;
  pm: boolean;
  ax: number;
  ay: number;
  sm: boolean;
  seq: number;
}

export interface RematchPacket {
  t: 'ah:rematch';
}

export interface SnapPlayer {
  id: string;
  nm: string; // name
  cl: string; // color
  bt: 0 | 1; // isBot
  si: number; // slot/edge index
  x: number;
  y: number;
  vx: number;
  vy: number;
  sl: number; // slide param in polygon mode (-1..1) or unused in classic
  ln: number; // smash lunge progress 0..1
  cd: number; // smash cooldown 0..1
  sc: number; // score (classic) or lives remaining (royale)
  gl: number; // goals scored
  sv: number; // saves / touches
  el: 0 | 1; // eliminated (wall sealed)
  hl: number; // paddle half-length (polygon) or radius (classic)
}

export interface SnapPuck {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  sp: number; // spin rad/s
  kd: PuckKind;
  lc: string; // last touched player id
  sm: number; // super-charged timer > 0
}

export interface SnapEvent {
  seq: number;
  ty: 'pad' | 'wall' | 'sealed' | 'smash' | 'goal' | 'elim' | 'spawn' | 'count' | 'go' | 'win';
  x: number;
  y: number;
  cl: string;
  v?: number; // speed or value
  tx?: string; // callout text
}

export interface GoalBanner {
  title: string;
  subtitle: string;
  color: string;
  timer: number;
}

export interface HostSnapshotPacket {
  t: 'ah:snap';
  tk: number;
  ph: MatchPhase;
  md: HockeyMode;
  sl: number; // scoreLimit
  sp: SpeedPreset;
  mp: 0 | 1; // multiPuck
  tm: number; // elapsed match seconds
  cd: number; // countdown seconds
  ns: number; // number of polygon sides (2 for classic, 3..10 for royale)
  ps: SnapPlayer[];
  pk: SnapPuck[];
  ev: SnapEvent[];
  gb: GoalBanner | null;
  wn: string | null; // winner player id
  topKmh: number;
  warn: number; // bonus puck spawn warning timer (0..1)
}

export type AirHockeyWirePacket = ClientInputPacket | HostSnapshotPacket | RematchPacket;

export function parseSimConfig(room: ActiveRoomState): SimConfig {
  const modeRaw = (room.mode || '').toLowerCase();
  let mode: HockeyMode = 'royale';
  if (modeRaw.includes('1v1') || modeRaw.includes('classic')) {
    mode = 'classic';
  } else if (modeRaw.includes('frenzy') || modeRaw.includes('multi')) {
    mode = 'frenzy';
  } else {
    mode = 'royale';
  }

  const rawLimit = Number(room.settings?.scoreLimit ?? 7);
  const scoreLimit = Number.isFinite(rawLimit) ? Math.max(3, Math.min(15, Math.round(rawLimit))) : 7;

  const rawSpeed = String(room.settings?.puckSpeed ?? 'Standard');
  const puckSpeed: SpeedPreset =
    rawSpeed === 'Turbo' || rawSpeed === 'Hypersonic' ? rawSpeed : 'Standard';

  const rawMulti = room.settings?.multiPuck;
  const multiPuck = mode === 'frenzy' ? true : rawMulti === undefined ? true : Boolean(rawMulti);

  return {
    mode,
    modeLabel: room.mode || (mode === 'classic' ? '1v1 Classic' : mode === 'frenzy' ? 'Multi-Puck Frenzy' : 'Polygon Royale (3–10P)'),
    scoreLimit,
    puckSpeed,
    multiPuck
  };
}

export function isAirHockeyPacket(payload: unknown): payload is AirHockeyWirePacket {
  if (!payload || typeof payload !== 'object') return false;
  const t = (payload as { t?: unknown }).t;
  return t === 'ah:in' || t === 'ah:snap' || t === 'ah:rematch';
}
