export type HeroClassId = 'knight' | 'mage' | 'ranger' | 'healer';

export type BossId = 'golem' | 'hydra' | 'lich' | 'drakes' | 'sovereign';

export type GamePhase = 'class_select' | 'fighting' | 'relic_draft' | 'victory' | 'defeat';

export type DifficultyId = 'Normal' | 'Heroic' | 'Mythic';

export type ModeId =
  | '5-Boss Campaign'
  | 'Endless Ascension'
  | 'Hardcore One-Life'
  | 'Solo Trial';

export type RelicId =
  | 'chain_lightning'
  | 'vampiric_blades'
  | 'double_dash'
  | 'frost_blades'
  | 'giant_projectiles'
  | 'revive_shield'
  | 'chrono_sigil'
  | 'eagle_precision'
  | 'titan_heart'
  | 'ember_boots'
  | 'echo_cast'
  | 'phoenix_feather';

export type RelicRarity = 'common' | 'rare' | 'mythic';

export interface HeroClassDef {
  id: HeroClassId;
  name: string;
  role: 'Tank' | 'Arcane DPS' | 'Ranged DPS' | 'Support';
  color: string;
  glow: string;
  accent: string;
  maxHp: number;
  speed: number;
  radius: number;
  primaryName: string;
  primaryDesc: string;
  primaryCd: number;
  secondaryName: string;
  secondaryDesc: string;
  secondaryCd: number;
  dashName: string;
  dashDesc: string;
  dashCd: number;
  dashDist: number;
  dashIFrames: number;
  ultName: string;
  ultDesc: string;
  summary: string;
}

export interface RelicDef {
  id: RelicId;
  name: string;
  rarity: RelicRarity;
  color: string;
  shortTag: string;
  desc: string;
}

export interface BossDef {
  id: BossId;
  chamber: number;
  name: string;
  title: string;
  baseHp: number;
  color: string;
  accent: string;
  floorTint: string;
  radius: number;
  speed: number;
  phaseThresholds: number[];
  isTwin?: boolean;
}

// Input bitmask flags
export const IN_UP = 1;
export const IN_DOWN = 2;
export const IN_LEFT = 4;
export const IN_RIGHT = 8;
export const IN_PRIMARY = 16;
export const IN_SECONDARY = 32;
export const IN_DASH = 64;
export const IN_ULT = 128;
export const IN_REVIVE = 256;

export interface HeroInput {
  bits: number;
  aimAngle: number;
  aimX: number;
  aimY: number;
}

export interface SimHero {
  id: string;
  name: string;
  avatarColor: string;
  isBot: boolean;
  isHost: boolean;
  disconnected: boolean;
  classId: HeroClassId;
  lockedClass: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number; // Temp barrier HP (Taunt Slam, Revive Shield)
  energy: number; // 0-100 Knight Aegis stamina
  ultCharge: number; // 0-100
  status: 'alive' | 'downed' | 'dead';
  reviveProgress: number; // 0-1
  downedTimer: number;
  iFrames: number;
  dashTimer: number;
  dashDirX: number;
  dashDirY: number;
  dashCharges: number;
  dashMaxCharges: number;
  dashRechargeTimer: number;
  primaryCd: number;
  secondaryCd: number;
  blocking: boolean;
  hitFlash: number;
  swingAnim: number;
  swingAngle: number;
  slowTimer: number;
  speedBuffTimer: number;
  echoCounter: number;
  phoenixUsed: number;
  relics: Partial<Record<RelicId, number>>;
  draftOptions: RelicId[];
  draftPicked: boolean;
  // Stats for MVP summary
  damageDealt: number;
  healingDone: number;
  revivesDone: number;
  deaths: number;
  damageTaken: number;
  // Internal bot state
  aiStrafeDir: number;
  aiStrafeTimer: number;
  aiDodgeCd: number;
}

export interface SimBoss {
  id: string;
  bossType: BossId;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  phase: number;
  enraged: boolean;
  color: string;
  accent: string;
  hitFlash: number;
  attackTimer: number;
  patternIdx: number;
  tauntTargetId: string | null;
  tauntTimer: number;
  // Twin drake index (0 or 1)
  subIndex: number;
  alive: boolean;
  // Active dash state (drakes)
  dashActive: boolean;
  dashTargetX: number;
  dashTargetY: number;
  dashSpeed: number;
  dashTrailTimer: number;
  // Spiral cast state (lich / sovereign)
  spiralTimer: number;
  spiralTicksLeft: number;
  spiralAngle: number;
  // Head angles (hydra)
  headAngles: number[];
  // Invuln/transition flash
  phaseFlash: number;
  // Teleport cooldown
  teleportCd: number;
}

export interface SimMinion {
  id: number;
  kind: 'wisp' | 'astral_wisp';
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  attackCd: number;
  hitFlash: number;
  slowTimer: number;
  color: string;
}

export type ProjectileKind =
  | 'bolt'
  | 'prism_shard'
  | 'arrow'
  | 'light_orb'
  | 'plasma_split'
  | 'plasma_shard'
  | 'lich_orb'
  | 'astral_orb'
  | 'astral_blade'
  | 'spark';

export interface SimProjectile {
  id: number;
  ownerId: string;
  isEnemy: boolean;
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  life: number;
  maxLife: number;
  color: string;
  pierce: number;
  hitIds: Set<string>;
  homing: boolean;
  splitTime?: number;
  splitDone?: boolean;
  isCrit?: boolean;
}

export type TelegraphShape = 'circle' | 'ring' | 'line' | 'cone' | 'safe_circle' | 'collapse';

export interface SimTelegraph {
  id: number;
  shape: TelegraphShape;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  radius: number;
  innerRadius?: number;
  width?: number;
  angle?: number;
  sweepRate?: number; // rad/s while active (beams!)
  arc?: number; // cone width
  delay: number; // windup duration
  duration: number; // active duration after windup
  elapsed: number;
  damage: number;
  color: string;
  triggered: boolean;
  sourceId: string;
  tag: string;
  tickAccum: number;
}

export type ZoneKind = 'sanctuary' | 'fire_trail' | 'meteor_burn' | 'gravity_well' | 'arrow_rain';

export interface SimZone {
  id: number;
  ownerId: string;
  kind: ZoneKind;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  power: number; // dmg/s or heal/s
  tickAccum: number;
  color: string;
}

export type FloatingTextKind = 'dmg' | 'crit' | 'heal' | 'block' | 'revive' | 'boss_hit' | 'status';

export type SfxKey =
  | 'cleave'
  | 'shield'
  | 'bolt'
  | 'arrow'
  | 'orb'
  | 'dash'
  | 'ult_knight'
  | 'ult_mage'
  | 'ult_ranger'
  | 'ult_healer'
  | 'sanctuary'
  | 'boss_slam'
  | 'boss_laser'
  | 'boss_dash'
  | 'boss_phase'
  | 'boss_kill'
  | 'hero_down'
  | 'revive'
  | 'crit'
  | 'relic_pick'
  | 'victory'
  | 'defeat'
  | 'lightning';

export interface VisualFxEvent {
  t: 'txt' | 'slash' | 'ring' | 'lightning' | 'sfx' | 'shake' | 'hitstop' | 'burst';
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  r?: number;
  a?: number;
  arc?: number;
  v?: string;
  c?: string;
  k?: FloatingTextKind | SfxKey;
  n?: number;
}

// Compact snapshot sent over LAN at 25Hz
export interface HeroSnap {
  id: string;
  nm: string;
  ac: string;
  bt: 0 | 1;
  hs: 0 | 1;
  cl: HeroClassId;
  lc: 0 | 1;
  x: number;
  y: number;
  a: number;
  hp: number;
  mhp: number;
  sh: number;
  en: number;
  ul: number;
  st: 0 | 1 | 2; // 0=alive, 1=downed, 2=dead
  rv: number;
  if: 0 | 1;
  bl: 0 | 1;
  sw: number;
  sa: number;
  hf: number;
  sl: number;
  pcd: number;
  pmcd: number;
  scd: number;
  smcd: number;
  dcd: number;
  dmcd: number;
  dc: number;
  dmc: number;
  rl: [RelicId, number][];
  do: RelicId[];
  dp: 0 | 1;
  dmg: number;
  hel: number;
  rvs: number;
  dth: number;
}

export interface BossSnap {
  id: string;
  bt: BossId;
  nm: string;
  x: number;
  y: number;
  a: number;
  r: number;
  hp: number;
  mhp: number;
  ph: number;
  en: 0 | 1;
  cl: string;
  ac: string;
  hf: number;
  si: number;
  al: 0 | 1;
  da: 0 | 1;
  pf: number;
  ha: number[];
}

export interface MinionSnap {
  id: number;
  kd: 'wisp' | 'astral_wisp';
  x: number;
  y: number;
  hp: number;
  mhp: number;
  r: number;
  hf: number;
  cl: string;
}

export interface ProjSnap {
  id: number;
  k: ProjectileKind;
  e: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  cl: string;
}

export interface TeleSnap {
  id: number;
  sh: TelegraphShape;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  r: number;
  ir?: number;
  w?: number;
  a?: number;
  arc?: number;
  dl: number;
  du: number;
  el: number;
  cl: string;
  tr: 0 | 1;
}

export interface ZoneSnap {
  id: number;
  k: ZoneKind;
  x: number;
  y: number;
  r: number;
  lf: number;
  ml: number;
  cl: string;
}

export interface HostSnapshotPacket {
  tag: 'lf08';
  type: 'snap';
  epoch: number;
  seq: number;
  phase: GamePhase;
  bossIdx: number; // 0..4
  ascension: number;
  mode: ModeId;
  diff: DifficultyId;
  revivesLeft: number;
  maxRevives: number;
  ff: 0 | 1;
  timer: number; // total raid elapsed seconds
  phaseTimer: number; // countdown for class select / relic draft
  arenaTint: string;
  bossName: string;
  bossTitle: string;
  heroes: HeroSnap[];
  bosses: BossSnap[];
  minions: MinionSnap[];
  projs: ProjSnap[];
  teles: TeleSnap[];
  zones: ZoneSnap[];
  fx: VisualFxEvent[];
}

export type GamePacket =
  | HostSnapshotPacket
  | {
      tag: 'lf08';
      type: 'in';
      epoch: number;
      bits: number;
      aimAngle: number;
      aimX: number;
      aimY: number;
    }
  | {
      tag: 'lf08';
      type: 'pick_class';
      epoch: number;
      classId: HeroClassId;
      lock?: boolean;
    }
  | {
      tag: 'lf08';
      type: 'pick_relic';
      epoch: number;
      relicId: RelicId;
    }
  | {
      tag: 'lf08';
      type: 'host_cmd';
      epoch: number;
      cmd: 'start_now' | 'set_ai_count' | 'rematch';
      val?: number;
    };

export const ARENA_W = 1440;
export const ARENA_H = 880;
export const ARENA_PAD = 58;
