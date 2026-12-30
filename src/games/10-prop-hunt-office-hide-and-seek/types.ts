export type MapName = 'Midnight Office' | 'Retro Arcade' | 'Cargo Warehouse';

export type PropHuntMode =
  | 'Classic Prop Hunt'
  | 'Infection Seekers'
  | 'Tiny Props Only'
  | 'Solo AI Practice';

export type PlayerRole = 'hider' | 'seeker' | 'spectator';

export type MatchPhase = 'hide' | 'hunt' | 'round_end';

export type PropSizeClass = 'tiny' | 'small' | 'medium' | 'large';

export type PropTheme = 'office' | 'arcade' | 'warehouse';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PropDef {
  id: string;
  label: string;
  theme: PropTheme;
  size: PropSizeClass;
  w: number; // visual width (logical world px)
  h: number; // visual height
  radius: number; // collision radius (approx)
  hp: number;
  speedMult: number;
  tauntPitch: number; // frequency multiplier for whistle
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

export interface MapRoom {
  id: string;
  name: string;
  code: string;
  x: number;
  y: number;
  w: number;
  h: number;
  floor: 'carpet' | 'wood' | 'tile' | 'marble' | 'arcade_carpet' | 'checker' | 'metal' | 'concrete' | 'loading' | 'lobby';
  tint: string;
}

export interface DoorState {
  id: string;
  x: number; // hinge x
  y: number; // hinge y
  w: number; // door length
  orientation: 'h' | 'v';
  openDir: 1 | -1; // swing direction
  open: boolean;
  openAmt: number; // 0..1 smooth animation
  openCooldown: number;
}

export interface StaticProp {
  uid: number;
  defId: string;
  x: number;
  y: number;
  angle: number; // radians
  roomId: string;
  hitFlash: number; // 0..1 wobble/flash when blasted
  isExtra?: boolean;
}

export interface MapDefinition {
  name: MapName;
  subtitle: string;
  width: number;
  height: number;
  blueprintAccent: string;
  rooms: MapRoom[];
  walls: Rect[];
  doors: Omit<DoorState, 'openAmt' | 'openCooldown'>[];
  seekerLobby: Rect;
  seekerSpawns: Vec2[];
  hiderSpawns: Vec2[];
  patrolPoints: Vec2[];
  staticProps: StaticProp[];
}

export interface PlayerRoundStats {
  taunts: number;
  morphs: number;
  wrongShots: number;
  hits: number;
  catches: number;
  distanceMoved: number;
  timeAlive: number;
  timeNearSeeker: number;
  damageTaken: number;
  survivalBonus: number;
  scoreGained: number;
}

export interface SimPlayer {
  id: string;
  name: string;
  color: string;
  badge: string;
  isBot: boolean;
  isHost: boolean;
  disconnected?: boolean;
  role: PlayerRole;
  originalRole: PlayerRole;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number; // aim / facing
  propDefId: string;
  propAngle: number;
  locked: boolean;
  hp: number;
  maxHp: number;
  score: number;
  alive: boolean;
  spottedTimer: number; // >0 when currently inside a seeker cone / recently hit
  tauntCooldown: number;
  autoTauntTimer: number;
  fireCooldown: number;
  radarCooldown: number;
  morphCooldown: number;
  stunTimer: number; // >0 when seeker overloaded from wrong shots or newly infected
  hitFlash: number;
  morphFlash: number;
  respawnTimer: number;
  timesSeeker: number;
  roundStats: PlayerRoundStats;
}

export interface TauntRipple {
  id: number;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  age: number;
  maxAge: number;
  isAuto: boolean;
  label: string;
  ownerId: string;
}

export interface BlasterBeam {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hitKind: 'hider' | 'prop' | 'wall' | 'none';
  age: number;
  maxAge: number;
  ownerId: string;
}

export interface RadarPing {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  targetAngle: number;
  distanceMeters: number;
  age: number;
  maxAge: number;
}

export interface FloatingCallout {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  maxAge: number;
}

export interface AwardCard {
  id: string;
  title: string;
  winnerId: string;
  winnerName: string;
  winnerColor: string;
  statText: string;
  quip: string;
}

export interface RoundSummary {
  winner: 'hiders' | 'seekers';
  reason: string;
  roundNumber: number;
  awards: AwardCard[];
  hidersRemaining: number;
  totalHiders: number;
  durationUsed: number;
}

export interface GameConfig {
  mapName: MapName;
  mode: PropHuntMode;
  roundSeconds: number;
  autoTaunt: boolean;
  hideSeconds: number;
}

export interface ClientInputState {
  moveX: number; // -1..1
  moveY: number; // -1..1
  angle: number; // radians
  actionSeq: number; // monotonically incremented on discrete actions
  actionType?: 'morph' | 'lock' | 'taunt' | 'rotate' | 'door' | 'fire' | 'radar';
  targetPropUid?: number | null;
}

/* ---------- Network Packet Schemas ---------- */

export interface SnapshotPlayer {
  id: string;
  name: string;
  color: string;
  badge: string;
  bot: 0 | 1;
  role: PlayerRole;
  x: number;
  y: number;
  a: number; // aim angle
  pd: string; // propDefId
  pa: number; // propAngle
  lk: 0 | 1; // locked
  hp: number;
  mhp: number;
  sc: number; // score
  al: 0 | 1; // alive
  sp: number; // spotted timer
  tc: number; // taunt cooldown
  fc: number; // fire cooldown
  rc: number; // radar cooldown
  st: number; // stun timer
  hf: number; // hit flash
  mf: number; // morph flash
  rs: number; // respawn timer
  at: number; // autoTauntTimer
}

export interface SnapshotDoor {
  id: string;
  o: 0 | 1;
  a: number; // openAmt 0..1
}

export interface SnapshotPacket {
  t: 'ph:snap';
  seq: number;
  round: number;
  seed: number;
  phase: MatchPhase;
  phaseLeft: number;
  roundTotal: number;
  map: MapName;
  mode: PropHuntMode;
  autoTaunt: boolean;
  players: SnapshotPlayer[];
  doors: SnapshotDoor[];
  ripples: TauntRipple[];
  beams: BlasterBeam[];
  radars: RadarPing[];
  callouts: FloatingCallout[];
  propHits: Array<{ uid: number; f: number }>;
  summary: RoundSummary | null;
}

export interface InputPacket {
  t: 'ph:in';
  input: ClientInputState;
}

export type GameEventKind =
  | 'morph'
  | 'lock'
  | 'unlock'
  | 'taunt'
  | 'auto_taunt'
  | 'blaster_hit'
  | 'blaster_miss'
  | 'blaster_wall'
  | 'caught'
  | 'infected'
  | 'door'
  | 'radar'
  | 'hunt_start'
  | 'round_end'
  | 'stun'
  | 'countdown_tick';

export interface EventPacket {
  t: 'ph:ev';
  kind: GameEventKind;
  x: number;
  y: number;
  playerId?: string;
  targetName?: string;
  actorName?: string;
  pitch?: number;
  text?: string;
}

export type PropHuntPacket = SnapshotPacket | InputPacket | EventPacket;
