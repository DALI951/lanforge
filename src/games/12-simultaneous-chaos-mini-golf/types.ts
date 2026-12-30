export type CourseThemeId = 'Neon Dunes' | 'Skyline Rooftop' | 'Volcano Foundry';

export type GameModeId =
  | '9-Hole Chaos Cup'
  | '18-Hole Championship'
  | 'Speed Golf Race'
  | 'Pure No-Collision';

export type SurfaceType = 'fast' | 'sand' | 'ice' | 'conveyor';

export type HazardType = 'water' | 'lava' | 'chasm';

export type PowerUpType = 'glue' | 'shockwave' | 'magnet' | 'cube' | 'jump';

export type MedalTier = 'none' | 'bronze' | 'silver' | 'gold';

export type MatchPhase = 'intro' | 'playing' | 'scorecard' | 'victory';

export interface Vec2 {
  x: number;
  y: number;
}

export interface RectDef {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness?: number;
  restitution?: number;
  low?: boolean; // Low walls can be hopped over with Jump Hop or Jump Pad
  color?: string;
}

export interface SurfaceZone extends RectDef {
  type: SurfaceType;
  angle?: number; // Conveyor push angle in radians
  force?: number; // Conveyor acceleration px/s^2
  radius?: number; // Rounded rect corner radius
}

export interface WindZone extends RectDef {
  fx: number; // px/s^2
  fy: number;
  radius?: number;
}

export interface HazardZone extends RectDef {
  type: HazardType;
  radius?: number;
}

export interface BumperDef {
  x: number;
  y: number;
  r: number;
  boost?: number; // Exit speed kick
  color?: string;
}

export interface WindmillDef {
  id: string;
  x: number;
  y: number;
  bladeLength: number;
  bladeWidth: number;
  bladeCount: 2 | 3 | 4;
  speed: number; // rad/s
  phase: number;
  color?: string;
}

export interface MovingWallDef {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dx: number;
  dy: number;
  speed: number; // rad/s sine angular velocity
  phase: number;
  thickness: number;
  restitution?: number;
  low?: boolean;
  kind: 'door' | 'piston';
  color?: string;
}

export interface PortalPairDef {
  id: string;
  ax: number;
  ay: number;
  aAngle: number; // Exit direction when emerging from A
  bx: number;
  by: number;
  bAngle: number; // Exit direction when emerging from B
  r: number;
  colorA: string;
  colorB: string;
}

export interface JumpPadDef {
  x: number;
  y: number;
  r: number;
  vz: number; // Initial upward z velocity
  boostX?: number;
  boostY?: number;
}

export interface PowerUpSpawnDef {
  id: string;
  x: number;
  y: number;
  fixedType?: PowerUpType;
}

export interface HoleDefinition {
  id: string;
  course: CourseThemeId;
  number: number; // 1..9 within course
  name: string;
  par: number;
  tagline: string;
  tee: Vec2;
  cup: Vec2;
  cupRadius: number;
  /** Playable floor shapes (union defines valid fairway; leaving all floor resets as hazard/OOB). */
  floors: (RectDef & { radius?: number })[];
  walls: WallSegment[];
  surfaces: SurfaceZone[];
  winds: WindZone[];
  hazards: HazardZone[];
  bumpers: BumperDef[];
  windmills: WindmillDef[];
  movingWalls: MovingWallDef[];
  portals: PortalPairDef[];
  jumpPads: JumpPadDef[];
  powerUpSpawns: PowerUpSpawnDef[];
  /** Ordered hints for AI navigation; final point is always cup. */
  aiWaypoints: Vec2[];
  /** Decorative ramp / double-deck visual strips */
  decor?: { x: number; y: number; w: number; h: number; label?: string; kind: 'deck' | 'chevron' | 'skylight' }[];
}

export interface PlayerMeta {
  id: string;
  name: string;
  color: string;
  badge: string;
  isBot: boolean;
  isHost: boolean;
  isPracticeBot?: boolean;
  disconnected?: boolean;
}

export interface BallState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  lastSafeX: number;
  lastSafeY: number;
  strokes: number;
  penalties: number;
  finished: boolean;
  finishTimeMs: number;
  /** Held sabotage power-up ready for Space/E */
  heldPowerUp: PowerUpType | null;
  /** Timers in seconds */
  glueTimer: number;
  cubeTimer: number;
  cubeAngle: number;
  magnetTimer: number;
  portalCooldown: number;
  jumpCooldown: number;
  /** Rolling trail for visual juice */
  trail: { x: number; y: number; z: number }[];
  /** Whether ball is currently stationary and putt-ready */
  atRest: boolean;
  /** Rest timer (used by AI + settle logic) */
  restElapsed: number;
  /** Shot cooldown to prevent spam */
  puttCooldown: number;
  /** Cumulative stats for end-of-match awards */
  collisionsDealt: number;
  hazardsHit: number;
  powerUpsUsed: number;
  holeInOnes: number;
  birdiesOrBetter: number;
  totalTimeMs: number;
}

export interface ActivePowerUpOrb {
  id: string;
  x: number;
  y: number;
  type: PowerUpType;
  respawnTimer: number; // 0 = active
}

export interface ActiveGluePatch {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  r: number;
  ttl: number;
}

export interface HoleScoreEntry {
  strokes: number;
  penalties: number;
  timeMs: number;
  finished: boolean;
}

export interface MatchSettings {
  course: CourseThemeId;
  mode: GameModeId;
  collisions: boolean;
  powerups: boolean;
  totalHoles: number;
}

export interface GhostSample {
  t: number; // ms since hole start
  x: number;
  y: number;
  z: number;
}

export interface HoleBestRecord {
  bestStrokes: number;
  bestTimeMs: number;
  medal: MedalTier;
  ghost: GhostSample[];
}

export interface CourseBestRecord {
  totalBestStrokes: number;
  totalBestTimeMs: number;
  medal: MedalTier;
}

export interface SimEvent {
  id: number;
  kind:
    | 'putt'
    | 'wall'
    | 'bumper'
    | 'clack'
    | 'portal'
    | 'jump'
    | 'splash'
    | 'lava'
    | 'windmill'
    | 'pickup'
    | 'glue'
    | 'shockwave'
    | 'cube'
    | 'magnet'
    | 'sink'
    | 'hole_in_one'
    | 'countdown'
    | 'banner';
  x: number;
  y: number;
  color?: string;
  intensity?: number;
  text?: string;
  playerId?: string;
  playerName?: string;
}

/** Compact ball tuple for 30Hz LAN snapshots */
export interface SnapshotBall {
  i: string; // id
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  r: number; // atRest (0/1)
  f: number; // finished (0/1)
  s: number; // strokes
  p: number; // penalties
  ft: number; // finishTimeMs
  tt: number; // totalTimeMs
  hp: PowerUpType | null;
  gt: number; // glueTimer
  ct: number; // cubeTimer
  ca: number; // cubeAngle
  mt: number; // magnetTimer
  cd: number; // collisionsDealt
  hh: number; // hazardsHit
  pu: number; // powerUpsUsed
  hi: number; // holeInOnes
  bb: number; // birdiesOrBetter
}

export interface SnapshotOrb {
  i: string;
  x: number;
  y: number;
  t: PowerUpType;
  a: number; // active 0/1
}

export interface SnapshotGlue {
  i: string;
  o: string;
  x: number;
  y: number;
  r: number;
  l: number; // ttl
}

export interface HostSnapshotPacket {
  k: 'mg:snap';
  seq: number;
  tick: number;
  phase: MatchPhase;
  phaseTimer: number; // seconds remaining (intro/countdown/scorecard)
  holeIdx: number; // 0-based index into playlist
  holeId: string;
  holeTimeMs: number;
  countdownActive: boolean;
  countdownRemaining: number; // seconds
  settings: MatchSettings;
  players: PlayerMeta[];
  balls: SnapshotBall[];
  orbs: SnapshotOrb[];
  glues: SnapshotGlue[];
  scorecard: Record<string, HoleScoreEntry[]>; // playerId -> array indexed by holeIdx
  playlistIds: string[];
  events: SimEvent[];
}

export interface ClientPuttPacket {
  k: 'mg:putt';
  seq: number;
  playerId: string;
  dx: number; // normalized unit vector x * power (0..1)
  dy: number;
  power: number; // 0..1
}

export interface ClientPowerUpPacket {
  k: 'mg:powerup';
  seq: number;
  playerId: string;
}

export interface ClientRequestResyncPacket {
  k: 'mg:sync-req';
  playerId: string;
}

export interface ClientCommandPacket {
  k: 'mg:cmd';
  cmd: 'next-hole' | 'rematch';
}

export type GamePacketPayload =
  | HostSnapshotPacket
  | ClientPuttPacket
  | ClientPowerUpPacket
  | ClientRequestResyncPacket
  | ClientCommandPacket;

export interface AimState {
  active: boolean;
  startX: number; // world coordinates of drag start (ball center)
  startY: number;
  currX: number; // world coordinates of pointer
  currY: number;
  dirX: number;
  dirY: number;
  power: number; // 0..1
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  gravity?: number;
  shape?: 'circle' | 'square' | 'confetti' | 'ring';
  angle?: number;
  spin?: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface VisualState {
  particles: Particle[];
  floaters: FloatingText[];
  bumperFlash: Map<string, number>;
  shakeMag: number;
  banner: { title: string; subtitle: string; color: string; ttl: number; maxTtl: number } | null;
}

export const WORLD_W = 1280;
export const WORLD_H = 720;
export const BALL_RADIUS = 10;
export const MAX_PUTT_SPEED = 780;
export const MIN_PUTT_POWER = 0.06;
export const HOLE_COUNTDOWN_SECONDS = 15;
export const INTRO_DURATION_SECONDS = 1.0;
export const SCORECARD_AUTO_SECONDS = 8.0;
export const PHYSICS_HZ = 60;
export const PHYSICS_SUBSTEPS = 6;
export const SNAPSHOT_HZ = 30;
export const MAX_STROKES_CAP = 12;

export const POWERUP_META: Record<PowerUpType, { label: string; short: string; color: string; hint: string }> = {
  glue: { label: 'Glue Trap', short: 'GLUE', color: '#F59E0B', hint: 'Drops sticky tar that slows rivals' },
  shockwave: { label: 'Shockwave', short: 'BLAST', color: '#F43F5E', hint: 'Blasts nearby balls away' },
  magnet: { label: 'Magnet Cup', short: 'MAGNET', color: '#A78BFA', hint: 'Curves your ball toward the hole' },
  cube: { label: 'Cube Ball', short: 'CUBE', color: '#38BDF8', hint: 'Turns nearby rival balls into tumbling cubes' },
  jump: { label: 'Jump Hop', short: 'HOP', color: '#34D399', hint: 'Leap cleanly over walls & hazards' }
};
