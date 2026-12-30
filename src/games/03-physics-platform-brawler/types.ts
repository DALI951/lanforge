export type BrawlerMode =
  | 'Last Standing'
  | 'King of the Sky'
  | 'Weapon Roulette'
  | 'Solo Tower';

export type GravityPreset = 'Moon' | 'Standard' | 'Heavy';

export type WeaponId =
  | 'unarmed'
  | 'grapple'
  | 'jetpack'
  | 'hammer'
  | 'shotgun'
  | 'blackhole'
  | 'katana'
  | 'minigun'
  | 'freezeray'
  | 'mine'
  | 'rocket'
  | 'boxing'
  | 'swapper'
  | 'railgun'
  | 'boomerang'
  | 'airhorn'
  | 'meteor';

export type PlatformKind =
  | 'solid'
  | 'thin'
  | 'wood'
  | 'ice'
  | 'bridge'
  | 'conveyor'
  | 'elevator'
  | 'bounce'
  | 'crumble';

export type ArenaTheme =
  | 'foundry'
  | 'towers'
  | 'bridge'
  | 'conveyor'
  | 'elevator'
  | 'temple'
  | 'zerog'
  | 'ice'
  | 'pinball'
  | 'airship'
  | 'clockwork'
  | 'scaffold';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  color: string;
  accent: string;
  ammo: number; // -1 = unlimited
  cooldown: number; // seconds
  damage: number;
  knockback: number;
  recoil: number;
  isMelee?: boolean;
  isThrowable?: boolean;
  range: number; // ideal AI range
  rarity: number; // higher = more common
  hint: string;
}

export interface PlatformDef {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: PlatformKind;
  maxHp: number; // 0 = indestructible
  /** Moving platform oscillation */
  moveX?: number;
  moveY?: number;
  moveSpeed?: number;
  movePhase?: number;
  /** Conveyor belt push velocity */
  conveyorSpeed?: number;
  /** Bounce pad launch velocity */
  bounceVy?: number;
  bounceVx?: number;
  /** Visual angle for swinging bridge planks */
  swingRadius?: number;
}

export interface HazardLaserDef {
  id: number;
  orientation: 'h' | 'v';
  pos: number; // base y for h, base x for v
  min: number;
  max: number;
  period: number; // total cycle seconds
  warnDuration: number;
  activeDuration: number;
  phase: number;
}

export interface ZeroGZoneDef {
  cx: number;
  cy: number;
  r: number;
  gravityScale: number;
}

export interface WindVentDef {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
}

export interface ArenaDef {
  id: string;
  index: number;
  name: string;
  theme: ArenaTheme;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  platformFill: string;
  platformCap: string;
  accent: string;
  platforms: PlatformDef[];
  lasers: HazardLaserDef[];
  zeroGZones: ZeroGZoneDef[];
  windVents: WindVentDef[];
  spawns: [number, number][];
  crownSpots: [number, number][];
  friction?: number; // default 1, ice ~0.18
  ambient: 'embers' | 'snow' | 'stars' | 'dust' | 'sparks' | 'rain';
  tagline: string;
}

export interface PlatformRuntime {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  baseX: number;
  baseY: number;
  vx: number;
  vy: number;
  kind: PlatformKind;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  crumbleTimer: number; // > 0 when stepped on crumble plank
  shake: number;
  angle: number;
  conveyorSpeed: number;
  bounceVy: number;
  bounceVx: number;
}

export interface LaserRuntime {
  id: number;
  orientation: 'h' | 'v';
  pos: number;
  min: number;
  max: number;
  state: 'idle' | 'warn' | 'active';
  progress: number;
}

export interface FighterState {
  id: string;
  name: string;
  color: string;
  accent: string;
  team: 'A' | 'B' | 'FFA';
  isBot: boolean;
  isBoss: boolean;
  scale: number; // 1 normal, 1.32 boss
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: 1 | -1;
  aimAngle: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  grounded: boolean;
  wallSlide: -1 | 0 | 1;
  jumpsLeft: number;
  crouching: boolean;
  dropThroughTimer: number;
  /** Roll / dash */
  rollTimer: number;
  rollCooldown: number;
  rollDir: 1 | -1;
  /** Weapons & combat */
  weapon: WeaponId;
  ammo: number;
  attackCooldown: number;
  attackAnim: number; // 0..1 swing / recoil animation timer
  attackAnimDuration: number;
  /** Status effects */
  stunTimer: number; // hit-stun tumble
  frozenTimer: number; // encased in sliding ice
  invulnTimer: number;
  hitFlashTimer: number;
  jetpackFuel: number; // 0..1
  jetpackActive: boolean;
  /** Grapple state */
  grappleActive: boolean;
  grappleCooldown: number;
  grappleX: number;
  grappleY: number;
  grappleTargetId: string | null;
  grappleLen: number;
  /** Expression & animation */
  runPhase: number;
  ragdollSpin: number;
  spinAngle: number;
  lastHitBy: string | null;
  lastHitAt: number;
  respawnTimer: number;
  lives: number;
  /** Scorekeeping */
  wins: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  crownScore: number;
  onCrown: boolean;
  /** Trail points for high-speed smears */
  trail: [number, number][];
}

export type ProjectileKind =
  | 'pellet'
  | 'rocket'
  | 'blackhole'
  | 'freeze'
  | 'mine'
  | 'boxing'
  | 'swapper'
  | 'boomerang'
  | 'meteor'
  | 'thrownWeapon'
  | 'minigun';

export interface ProjectileState {
  id: number;
  ownerId: string;
  kind: ProjectileKind;
  weaponId?: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
  bounces: number;
  damage: number;
  knockback: number;
  angle: number;
  spin: number;
  state: number; // blackhole 0=flight, 1=pulling; mine 0=flying, 1=armed; boomerang 0=out, 1=return
  originX: number;
  originY: number;
  stuckPlatformId: number | null;
}

export interface CrateState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  weaponId: WeaponId;
  parachuting: boolean;
  grounded: boolean;
  life: number;
  bobPhase: number;
}

export interface DebrisState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  angle: number;
  spin: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface BeamEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  life: number;
  maxLife: number;
}

export interface RingEffect {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  lineWidth: number;
  life: number;
  maxLife: number;
}

export interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
}

export interface CalloutText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface SlashArcEffect {
  x: number;
  y: number;
  angle: number;
  arc: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface CrownZoneState {
  active: boolean;
  x: number;
  y: number;
  r: number;
  holderId: string | null;
  shiftTimer: number;
}

export interface PlayerInput {
  left: boolean;
  right: boolean;
  up: boolean;
  jumpPressed: boolean; // edge-triggered jump
  down: boolean;
  attack: boolean; // left click held
  attackPressed: boolean; // left click edge
  altPressed: boolean; // right click edge (throw / emergency grapple)
  pickupPressed: boolean; // E edge
  rollPressed: boolean; // shift edge
  aimAngle: number;
  seq: number;
}

export type MatchPhase = 'countdown' | 'playing' | 'roundEnd' | 'matchEnd';

export interface SimEvent {
  kind:
    | 'hit'
    | 'ko'
    | 'ringout'
    | 'explosion'
    | 'sfx'
    | 'beam'
    | 'ring'
    | 'slash'
    | 'callout'
    | 'shatter'
    | 'swap'
    | 'roulette'
    | 'roundEnd'
    | 'shake';
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  r?: number;
  color?: string;
  text?: string;
  sfx?: SfxId;
  gain?: number;
  amount?: number;
  width?: number;
  angle?: number;
  arc?: number;
  count?: number;
  scale?: number;
  side?: 'left' | 'right' | 'bottom' | 'top';
  fighterId?: string;
}

export type SfxId =
  | 'jump'
  | 'doubleJump'
  | 'wallKick'
  | 'roll'
  | 'punch'
  | 'hammer'
  | 'shotgun'
  | 'minigun'
  | 'rocket'
  | 'explosion'
  | 'katana'
  | 'freeze'
  | 'shatter'
  | 'blackhole'
  | 'blackholePop'
  | 'grapple'
  | 'boxing'
  | 'swap'
  | 'railgun'
  | 'airhorn'
  | 'boomerang'
  | 'meteor'
  | 'mineBeep'
  | 'mineArm'
  | 'pickup'
  | 'throw'
  | 'bounce'
  | 'ko'
  | 'ringout'
  | 'roundStart'
  | 'roundWin'
  | 'matchWin'
  | 'roulette'
  | 'crownTick'
  | 'laserWarn'
  | 'laserZap'
  | 'jetpack';

export interface MatchSummaryRow {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  wins: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  crownScore: number;
}

export interface WorldState {
  mode: BrawlerMode;
  gravityPreset: GravityPreset;
  gravityValue: number;
  destructible: boolean;
  maxRounds: number;
  roundNumber: number;
  waveNumber: number;
  phase: MatchPhase;
  phaseTimer: number;
  roundTime: number;
  roundLimit: number;
  suddenDeath: boolean;
  suddenDeathTimer: number;
  rouletteTimer: number;
  rouletteWeapon: WeaponId;
  arenaIndex: number;
  arena: ArenaDef;
  platforms: PlatformRuntime[];
  lasers: LaserRuntime[];
  fighters: FighterState[];
  projectiles: ProjectileState[];
  crates: CrateState[];
  crown: CrownZoneState;
  crateSpawnTimer: number;
  hitStopTimer: number;
  winnerId: string | null;
  winnerName: string | null;
  winnerColor: string | null;
  tick: number;
  nextEntityId: number;
  pendingEvents: SimEvent[];
  standings: MatchSummaryRow[];
  bestWave: number;
  // Local-only visual effects (not serialized inside snapshots)
  debris: DebrisState[];
  beams: BeamEffect[];
  rings: RingEffect[];
  sparks: SparkParticle[];
  callouts: CalloutText[];
  slashes: SlashArcEffect[];
  shakeMag: number;
  flashAlpha: number;
  flashColor: string;
}

/* ---------------- Compact Wire Packet Protocol ---------------- */

export interface CompactFighter {
  i: string; // id
  n: string; // name
  c: string; // color
  a: string; // accent
  t: 'A' | 'B' | 'FFA';
  b: number; // bitflags: 1=isBot,2=alive,4=grounded,8=crouching,16=grappleActive,32=jetpackActive,64=onCrown,128=isBoss
  s: number; // scale
  x: number;
  y: number;
  vx: number;
  vy: number;
  f: 1 | -1; // facing
  aa: number; // aimAngle
  hp: number;
  mh: number;
  ws: -1 | 0 | 1; // wallSlide
  rt: number; // rollTimer
  wp: WeaponId;
  am: number; // ammo
  an: number; // attackAnim
  ad: number; // attackAnimDuration
  st: number; // stunTimer
  fz: number; // frozenTimer
  iv: number; // invulnTimer
  hf: number; // hitFlashTimer
  jf: number; // jetpackFuel
  gx: number;
  gy: number;
  sa: number; // spinAngle
  rp: number; // runPhase
  lv: number; // lives
  wn: number; // wins
  kl: number; // kills
  dt: number; // deaths
  dm: number; // damageDealt
  cs: number; // crownScore
  rs: number; // respawnTimer
}

export interface CompactPlatform {
  i: number;
  x: number;
  y: number;
  hp: number;
  d: number; // destroyed (0/1)
  c: number; // crumbleTimer
  k: number; // shake
  an: number; // angle
}

export interface CompactProjectile {
  i: number;
  k: ProjectileKind;
  w?: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  c: string;
  a: number;
  s: number;
  ox: number;
  oy: number;
}

export interface CompactCrate {
  i: number;
  w: WeaponId;
  x: number;
  y: number;
  p: number; // parachuting (0/1)
  b: number; // bobPhase
}

export interface CompactLaser {
  i: number;
  s: 'idle' | 'warn' | 'active';
  p: number;
}

export interface SnapshotPacket {
  __g: '03-ppb';
  kind: 'snap';
  tk: number;
  ts: number;
  md: BrawlerMode;
  gp: GravityPreset;
  ds: boolean;
  mr: number;
  rn: number;
  wv: number;
  ph: MatchPhase;
  pt: number;
  rt: number;
  rl: number;
  sd: boolean;
  rut: number;
  ruw: WeaponId;
  ai: number;
  wi: string | null;
  wn: string | null;
  wc: string | null;
  bw: number;
  cr: { a: boolean; x: number; y: number; r: number; h: string | null };
  pl: CompactPlatform[];
  ls: CompactLaser[];
  ft: CompactFighter[];
  pr: CompactProjectile[];
  ct: CompactCrate[];
}

export interface EventPacket {
  __g: '03-ppb';
  kind: 'evt';
  ev: SimEvent[];
}

export interface InputPacket {
  __g: '03-ppb';
  kind: 'in';
  id: string;
  l: number; // left
  r: number; // right
  u: number; // up
  jp: number; // jumpPressed
  d: number; // down
  atk: number;
  ap: number;
  alt: number;
  pk: number;
  rl: number;
  aa: number; // aimAngle (2 decimals)
  sq: number;
}

export type BrawlerWirePacket = SnapshotPacket | EventPacket | InputPacket;

export const ARENA_W = 1280;
export const ARENA_H = 720;
export const BLAST_LEFT = -140;
export const BLAST_RIGHT = 1420;
export const BLAST_TOP = -240;
export const BLAST_BOTTOM = 840;

export const PLAYER_PALETTE: [string, string][] = [
  ['#FACC15', '#FEF08A'], // Solar Gold
  ['#EC4899', '#F9A8D4'], // Hot Magenta
  ['#38BDF8', '#BAE6FD'], // Sky Cyan
  ['#34D399', '#A7F3D0'], // Mint Emerald
  ['#FB923C', '#FED7AA'], // Blaze Orange
  ['#A78BFA', '#DDD6FE'], // Neon Violet
  ['#F43F5E', '#FECDD3'], // Crimson Rose
  ['#2DD4BF', '#99F6E4'], // Electric Teal
  ['#E2E8F0', '#FFFFFF'], // Frost Silver
  ['#84CC16', '#D9F99D']  // Acid Lime
];
