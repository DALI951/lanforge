export type TrackTheme = 'Cyber City' | 'Tabletop Desk' | 'Desert Canyon';

export type TrackPackOption = TrackTheme | 'Random Mix';

export type TrackId =
  | 'neon-bay'
  | 'kyoto-switch'
  | 'studio-desk'
  | 'blueprint-oval'
  | 'mesa-hairpins'
  | 'mirage-dune';

export type RaceMode =
  | 'Grand Prix Cup'
  | 'Knockout Elimination'
  | 'Pure Drift Time Trial'
  | 'Hazard Chaos';

export type GadgetKind = 'oil' | 'emp' | 'shield' | 'magnet';

export type RacePhase =
  | 'countdown'
  | 'racing'
  | 'cup_intermission'
  | 'finished';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TrackSample {
  x: number;
  y: number;
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  nx: number; // unit right-hand normal x
  ny: number; // unit right-hand normal y
  s: number; // cumulative arc length from start
  curvature: number; // signed curvature rad/px
}

export interface BoostPadDef {
  id: string;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
}

export interface JumpRampDef {
  id: string;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  airDuration: number;
  launchBoost: number;
  label?: string;
}

export interface PickupPadDef {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface TrackProp {
  kind:
    | 'tower'
    | 'billboard'
    | 'neon-tree'
    | 'solar'
    | 'mug'
    | 'pencil'
    | 'ruler'
    | 'sticky'
    | 'keycap'
    | 'eraser'
    | 'clip'
    | 'mesa'
    | 'boulder'
    | 'cactus'
    | 'tires'
    | 'oasis';
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  color: string;
  accent?: string;
  label?: string;
}

export interface TrackDefinition {
  id: TrackId;
  name: string;
  subtitle: string;
  theme: TrackTheme;
  accent: string;
  accent2: string;
  worldWidth: number;
  worldHeight: number;
  trackWidth: number;
  halfWidth: number;
  shoulderWidth: number;
  barrierWidth: number;
  totalLength: number;
  samples: TrackSample[];
  checkpointIndices: number[]; // indices into samples (0 is start/finish)
  boostPads: BoostPadDef[];
  ramps: JumpRampDef[];
  pickupPads: PickupPadDef[];
  props: TrackProp[];
  parLapMs: number;
}

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  nitro: boolean;
  gadget: boolean;
}

export const INPUT_THROTTLE = 1 << 0;
export const INPUT_BRAKE = 1 << 1;
export const INPUT_LEFT = 1 << 2;
export const INPUT_RIGHT = 1 << 3;
export const INPUT_DRIFT = 1 << 4;
export const INPUT_NITRO = 1 << 5;
export const INPUT_GADGET = 1 << 6;

export function encodeInputMask(inp: InputState): number {
  return (
    (inp.throttle ? INPUT_THROTTLE : 0) |
    (inp.brake ? INPUT_BRAKE : 0) |
    (inp.left ? INPUT_LEFT : 0) |
    (inp.right ? INPUT_RIGHT : 0) |
    (inp.drift ? INPUT_DRIFT : 0) |
    (inp.nitro ? INPUT_NITRO : 0) |
    (inp.gadget ? INPUT_GADGET : 0)
  );
}

export function decodeInputMask(mask: number): InputState {
  return {
    throttle: (mask & INPUT_THROTTLE) !== 0,
    brake: (mask & INPUT_BRAKE) !== 0,
    left: (mask & INPUT_LEFT) !== 0,
    right: (mask & INPUT_RIGHT) !== 0,
    drift: (mask & INPUT_DRIFT) !== 0,
    nitro: (mask & INPUT_NITRO) !== 0,
    gadget: (mask & INPUT_GADGET) !== 0
  };
}

export interface CarState {
  id: string;
  name: string;
  color: string;
  accentColor: string;
  badge: string;
  isBot: boolean;
  isLocal?: boolean;
  disconnected?: boolean;
  gridSlot: number;

  // Spatial physics
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number; // heading radians
  angularVel: number;
  slipAngle: number; // angle diff between heading and velocity
  steerVisual: number; // -1..1 front wheels visual angle
  speed: number; // signed forward speed
  totalSpeed: number;

  // Drift & boost
  drifting: boolean;
  driftDir: number; // -1, 0, 1
  driftCharge: number; // seconds charged
  driftTier: 0 | 1 | 2 | 3; // 0 none, 1 cyan, 2 amber, 3 crimson
  nitro: number; // 0..100
  nitroActive: boolean;
  miniTurboTimer: number;
  miniTurboPower: number;
  padBoostTimer: number;

  // Airborne jump state
  airTimer: number;
  airDuration: number;
  airHeight: number; // 0..1 normalized parabola

  // Hazards & gadgets
  gadget: GadgetKind | null;
  shieldTimer: number;
  magnetTimer: number;
  magnetTargetId: string | null;
  empSlowTimer: number;
  spinTimer: number;
  spinDir: number;
  offTrack: boolean;
  onCurb: boolean;
  wrongWay: boolean;
  braking: boolean;
  lastPadId: string;
  lastRampId: string;

  // Race progress
  nearestSegIdx: number;
  lap: number; // 1-indexed current lap
  maxCheckpoint: number; // highest sequential checkpoint passed on current lap
  checkpointsVisited: number; // bitmask of visited checkpoint gates this lap
  progress: number; // monotonic sorting score
  position: number; // 1..N
  lapStartMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  finishTimeMs: number | null;
  finished: boolean;
  eliminated: boolean;
  eliminatedAtMs: number | null;
  cupPoints: number;

  // AI internal
  aiLaneOffset: number;
  aiLaneTimer: number;
  aiSkill: number;
  aiGadgetDelay: number;
}

export interface OilHazard {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface EmpWave {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  age: number;
  duration: number;
}

export interface PickupState {
  id: string;
  padId: string;
  x: number;
  y: number;
  active: boolean;
  respawnTimer: number;
}

export interface GhostSample {
  t: number; // ms since race start
  x: number;
  y: number;
  a: number; // angle rad
  h: number; // air height 0..1
}

export interface GhostReplay {
  trackId: TrackId;
  totalMs: number;
  bestLapMs: number;
  samples: GhostSample[];
  isPaceGhost?: boolean;
}

export interface RaceConfig {
  mode: RaceMode;
  laps: number;
  trackPack: TrackPackOption;
  weaponsEnabled: boolean;
  cupTracks: TrackId[];
  cupIndex: number; // 0..3
}

export interface CupStandingEntry {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  points: number;
  wins: number;
  bestLapMs: number | null;
}

export interface SimulationState {
  track: TrackDefinition;
  config: RaceConfig;
  phase: RacePhase;
  raceTimeMs: number; // elapsed since GO
  countdownRemaining: number; // seconds left in countdown
  knockoutTimer: number; // seconds until next elimination
  knockoutRound: number;
  postLeaderTimer: number | null; // seconds until forced finish after 1st finishes
  cars: CarState[];
  oils: OilHazard[];
  emps: EmpWave[];
  pickups: PickupState[];
  cupStandings: CupStandingEntry[];
  ghostReplay: GhostReplay | null;
  recordingGhost: GhostSample[];
  lastGhostSampleMs: number;
  seq: number;
  raceId: number;
  overallBestLapMs: number | null;
  overallBestCarId: string | null;
  splitFlash: {
    carId: string;
    deltaMs: number;
    label: string;
    timestamp: number;
  } | null;
}

// Compact network packets
export interface ClientInputPacket {
  t: 'inp';
  seq: number;
  m: number; // input bitmask
}

// Compact car tuple sent in 30Hz snapshots
export interface CompactCarSnapshot {
  id: string;
  nm: string;
  c: string;
  ac: string;
  b: string;
  bt: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  sl: number;
  sv: number;
  sp: number;
  dr: 0 | 1;
  dc: number;
  dt: 0 | 1 | 2 | 3;
  n: number;
  na: 0 | 1;
  mt: number;
  ah: number;
  g: GadgetKind | null;
  sh: number;
  mg: number;
  mgt: string | null;
  es: number;
  sn: number;
  ot: 0 | 1;
  ww: 0 | 1;
  br: 0 | 1;
  lp: number;
  po: number;
  pr: number;
  bl: number | null;
  ll: number | null;
  cl: number;
  ft: number | null;
  fi: 0 | 1;
  el: 0 | 1;
  cp: number;
}

export interface HostSnapshotPacket {
  t: 'snap';
  seq: number;
  rid: number;
  tid: TrackId;
  cfg: RaceConfig;
  ph: RacePhase;
  rt: number;
  cd: number;
  kt: number;
  plt: number | null;
  obl: number | null;
  obc: string | null;
  cars: CompactCarSnapshot[];
  oils: Array<{ id: string; x: number; y: number; r: number; l: number; ml: number }>;
  emps: Array<{ id: string; x: number; y: number; r: number; mr: number; ag: number; du: number }>;
  pks: Array<{ id: string; x: number; y: number; act: 0 | 1 }>;
  cup: CupStandingEntry[];
}

export type GameEventKind =
  | 'countdown'
  | 'go'
  | 'drift-release'
  | 'nitro'
  | 'pad-boost'
  | 'jump'
  | 'land'
  | 'bump'
  | 'wall'
  | 'pickup'
  | 'oil-drop'
  | 'oil-spin'
  | 'emp'
  | 'shield'
  | 'magnet'
  | 'lap'
  | 'final-lap'
  | 'eliminated'
  | 'finish'
  | 'reset';

export interface GameEventPacket {
  t: 'ev';
  k: GameEventKind;
  cid?: string;
  x?: number;
  y?: number;
  val?: number;
  txt?: string;
  col?: string;
}

export type RacerPacket = ClientInputPacket | HostSnapshotPacket | GameEventPacket;

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  endSize: number;
  color: string;
  alpha: number;
  kind: 'smoke' | 'spark' | 'flame' | 'ring' | 'confetti' | 'debris';
  angle?: number;
  spin?: number;
}
