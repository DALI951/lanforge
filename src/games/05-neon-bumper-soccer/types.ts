export type TeamSide = 'A' | 'B'; // A = Cyan (left, defends x=0), B = Violet (right, defends x=W)

export type MatchMode =
  | 'Standard Match'
  | 'Multi-Ball Mayhem'
  | 'Giant Ball'
  | 'Golden Goal Overtime';

export type MatchPhase = 'countdown' | 'playing' | 'goal' | 'overtime' | 'finished';

export type BallScaleSetting = 'Small' | 'Standard' | 'Giant';

export interface SoccerSettings {
  matchMinutes: number;
  ballSize: BallScaleSetting;
  infiniteBoost: boolean;
}

export interface ArenaDims {
  width: number;
  height: number;
  cornerRadius: number;
  goalHalfHeight: number;
  goalDepth: number;
  postRadius: number;
  carRadius: number;
  carHalfLength: number; // capsule center-to-endpoint offset along heading
  ballRadius: number;
  ballMass: number;
  ballCount: number;
  isLarge: boolean;
}

export interface BoostPadDef {
  id: number;
  x: number;
  y: number;
  radius: number;
  amount: number; // 0..100
  respawnTime: number; // seconds
  isCorner: boolean;
}

export interface BoostPadState {
  id: number;
  cooldown: number; // 0 = active
}

export interface PlayerStats {
  goals: number;
  ownGoals: number;
  assists: number;
  saves: number;
  shots: number;
  dashes: number;
  topShotKmh: number;
}

export interface CarState {
  id: string;
  name: string;
  badge: string;
  color: string;
  team: TeamSide;
  isBot: boolean;
  isHost: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  boost: number; // 0..100
  boosting: boolean;
  dashTimer: number; // >0 while dashing burst active
  dashCooldown: number; // >0 before next dash
  dashSpinSign: number; // -1, 0, 1 for curve kick spin
  stunTimer: number; // brief blast impulse timer after goal shockwave
  steerX: number;
  steerY: number;
  role: 'goalie' | 'striker';
  stats: PlayerStats;
}

export interface BallTouchRecord {
  playerId: string;
  playerName: string;
  team: TeamSide;
  time: number;
}

export interface BallState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  angle: number;
  spin: number; // rad/s (visual + Magnus curve force)
  lastTouch: BallTouchRecord | null;
  prevTouch: BallTouchRecord | null;
  accent: string;
  trail: { x: number; y: number; speed: number }[];
  superTimer: number;
  lastPostTime: number;
  shotCreditTime: number;
  shotCreditId: string | null;
}

export interface GoalBannerState {
  team: TeamSide; // scoring team
  scorerName: string;
  scorerId: string;
  assisterName: string | null;
  ownGoal: boolean;
  speedKmh: number;
  tag: string;
  x: number;
  y: number;
  timer: number; // counts down from GOAL_CELEBRATION_SEC
  maxTimer: number;
}

export interface MatchEvent {
  seq: number;
  kind:
    | 'kick'
    | 'dash'
    | 'supersonic'
    | 'post'
    | 'wall'
    | 'bump'
    | 'pad'
    | 'goal'
    | 'save'
    | 'countdown'
    | 'go'
    | 'overtime'
    | 'matchEnd';
  x: number;
  y: number;
  intensity: number; // 0..1+
  team?: TeamSide;
  actorId?: string;
  value?: number; // e.g., countdown digit or speedKmh or pad id
  text?: string;
}

export interface ClientInputState {
  mx: number; // -1..1
  my: number; // -1..1
  boost: boolean;
  dash: boolean; // edge/press pulse
  dashAimActive: boolean;
  dashAimAngle: number;
  seq: number;
}

/* ----------------------------------------------------------
   COMPACT WIRE PACKET SCHEMAS (LANForge WebSocket Bridge)
   ---------------------------------------------------------- */
export interface ClientInputPacket {
  t: 'soccer:in';
  id: string;
  mx: number;
  my: number;
  b: 0 | 1;
  d: 0 | 1;
  da?: number; // dash aim angle if cursor-aimed
  s: number; // sequence number
}

export interface HostRematchPacket {
  t: 'soccer:rematch';
}

export interface CompactCar {
  i: string; // id
  n: string; // name
  bg: string; // badge
  cl: string; // color
  tm: 0 | 1; // 0 = Cyan (A), 1 = Violet (B)
  bt: 0 | 1; // isBot
  hs: 0 | 1; // isHost
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  bo: number; // boost 0..100
  bu: 0 | 1; // boosting
  dt: number; // dashTimer
  dc: number; // dashCooldown
  rl: 0 | 1; // 0=striker, 1=goalie
  st: [number, number, number, number, number, number, number]; // goals, ownGoals, assists, saves, shots, dashes, topShotKmh
}

export interface CompactBall {
  i: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  sp: number;
  ac: string;
  lc: 0 | 1 | 2; // 2=none, 0=A, 1=B
}

export interface HostSnapshotPacket {
  t: 'soccer:snap';
  tk: number; // host tick
  ts: number; // host timestamp ms
  ph: MatchPhase;
  md: MatchMode;
  ar: [number, number, number, number, number, number]; // W, H, cornerR, goalHalfH, goalDepth, postR
  sc: [number, number]; // Cyan, Violet
  tm: number; // remaining seconds (or elapsed OT seconds)
  ot: 0 | 1;
  cd: number; // countdown seconds remaining
  ib: 0 | 1; // infiniteBoost
  pd: number[]; // boost pad cooldowns in id order
  cs: CompactCar[];
  bs: CompactBall[];
  gb: {
    tm: 0 | 1;
    sn: string;
    si: string;
    an: string | null;
    og: 0 | 1;
    km: number;
    tg: string;
    x: number;
    y: number;
    tr: number;
    mt: number;
  } | null;
  ev: MatchEvent[]; // events emitted since previous snapshot
  wn: 0 | 1 | 2; // winner: 0=A, 1=B, 2=none/draw
}

export type SoccerWirePacket = ClientInputPacket | HostSnapshotPacket | HostRematchPacket;

/* ----------------------------------------------------------
   SHARED CONSTANTS (60Hz fixed host step, 2 physics substeps)
   ---------------------------------------------------------- */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
export const PHYSICS_SUBSTEPS = 2;
export const SNAPSHOT_EVERY_TICKS = 2; // 30 Hz snapshots

export const GOAL_CELEBRATION_SEC = 2.2;
export const KICKOFF_COUNTDOWN_SEC = 3.0;
export const OVERTIME_BANNER_SEC = 1.6;
export const SLOW_MO_SCALE = 0.28;

export const MAX_CAR_SPEED = 540;
export const BOOST_CAR_SPEED = 800;
export const DASH_IMPULSE = 540;
export const DASH_DURATION = 0.24;
export const DASH_COOLDOWN = 0.9;
export const BOOST_DRAIN_PER_SEC = 44;
export const BOOST_PASSIVE_REGEN = 4.2;

export const BALL_MAX_SPEED = 1320;
export const SUPERSONIC_BALL_SPEED = 660;
export const MAGNUS_STRENGTH = 0.56;
export const SPEED_TO_KMH = 0.145;

export const TEAM_CYAN = '#22D3EE';
export const TEAM_CYAN_DEEP = '#0891B2';
export const TEAM_VIOLET = '#A855F7';
export const TEAM_VIOLET_DEEP = '#7E22CE';

export const BALL_ACCENTS = ['#F4F7FE', '#38BDF8', '#FBBF24'];

export function computeArenaDims(
  playerCount: number,
  mode: MatchMode,
  ballSize: BallScaleSetting
): ArenaDims {
  const isLarge = playerCount >= 7; // 4v4 / 5v5 scales stadium up cleanly
  const width = isLarge ? 1480 : 1260;
  const height = isLarge ? 900 : 760;
  const cornerRadius = isLarge ? 132 : 112;
  const goalHalfHeight = isLarge ? 148 : 128;
  const postRadius = 11;
  const carRadius = 21;
  const carHalfLength = 13;

  let ballRadius = 25;
  let ballMass = 1.0;

  if (mode === 'Giant Ball') {
    ballRadius = ballSize === 'Giant' ? 48 : 42;
    ballMass = 1.75;
  } else if (ballSize === 'Small') {
    ballRadius = 19;
    ballMass = 0.78;
  } else if (ballSize === 'Giant') {
    ballRadius = 39;
    ballMass = 1.55;
  }

  // Always keep goal pocket deeper than the ball diameter so even Giant Ball fits cleanly inside!
  const goalDepth = Math.round(Math.max(isLarge ? 94 : 84, ballRadius * 2.18));

  let ballCount = 1;
  if (mode === 'Multi-Ball Mayhem') {
    ballCount = playerCount >= 6 ? 3 : 2;
  }

  return {
    width,
    height,
    cornerRadius,
    goalHalfHeight,
    goalDepth,
    postRadius,
    carRadius,
    carHalfLength,
    ballRadius,
    ballMass,
    ballCount,
    isLarge
  };
}

export function createBoostPads(arena: ArenaDims): BoostPadDef[] {
  const cx = arena.width * 0.5;
  const cy = arena.height * 0.5;
  const mx = Math.max(120, arena.cornerRadius * 0.96);
  const my = Math.max(116, arena.cornerRadius * 0.92);

  return [
    { id: 0, x: mx, y: my, radius: 22, amount: 100, respawnTime: 9.0, isCorner: true },
    { id: 1, x: arena.width - mx, y: my, radius: 22, amount: 100, respawnTime: 9.0, isCorner: true },
    { id: 2, x: mx, y: arena.height - my, radius: 22, amount: 100, respawnTime: 9.0, isCorner: true },
    { id: 3, x: arena.width - mx, y: arena.height - my, radius: 22, amount: 100, respawnTime: 9.0, isCorner: true },
    { id: 4, x: cx, y: 120, radius: 19, amount: 60, respawnTime: 6.0, isCorner: false },
    { id: 5, x: cx, y: arena.height - 120, radius: 19, amount: 60, respawnTime: 6.0, isCorner: false }
  ];
}

export function emptyStats(): PlayerStats {
  return {
    goals: 0,
    ownGoals: 0,
    assists: 0,
    saves: 0,
    shots: 0,
    dashes: 0,
    topShotKmh: 0
  };
}
