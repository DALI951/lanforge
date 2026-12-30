export const WORLD_W = 1600;
export const WORLD_H = 1000;

export const PLAYER_RADIUS = 15;
export const GUARD_RADIUS = 15;

export const PLAYER_BASE_SPEED = 228;
export const PLAYER_SNEAK_SPEED = 148;
export const PLAYER_CARRY_MULT = 0.82;
export const PLAYER_DOWNED_SPEED = 52;

export const EMP_RADIUS = 205;
export const EMP_CAM_RADIUS = 250;
export const EMP_STUN_SEC = 5.5;
export const EMP_CAM_DISABLE_SEC = 10;
export const EMP_COOLDOWN_SEC = 12;
export const EMP_LOUD_COOLDOWN_SEC = 8;

export const TERMINAL_HACK_SEC = 2.5;
export const TERMINAL_DISABLE_SEC = 20;
export const DRILL_DURATION_SEC = 12;
export const REVIVE_SEC = 2.4;

export const IN_UP = 1 << 0;
export const IN_DOWN = 1 << 1;
export const IN_LEFT = 1 << 2;
export const IN_RIGHT = 1 << 3;
export const IN_STEALTH = 1 << 4;
export const IN_INTERACT = 1 << 5;
export const IN_EMP = 1 << 6;
export const IN_DROP = 1 << 7;

export type ModeId = 'Silent Ghost' | 'Loud Assault' | 'Speedrun Heist';
export type SecurityLevel = 'Standard' | 'High' | 'Fort Knox';
export type HeistPhase = 'infiltrate' | 'drilling' | 'loot' | 'escape' | 'victory' | 'failed';
export type AlarmState = 'stealth' | 'suspicious' | 'loud';
export type InteractKind = 'none' | 'hack' | 'drill' | 'revive';
export type GuardState = 'patrol' | 'alert' | 'chase' | 'stunned';

export type SfxKey =
  | 'drill'
  | 'laser_zap'
  | 'emp'
  | 'alarm'
  | 'cash'
  | 'pickup'
  | 'drop'
  | 'hack_done'
  | 'vault_open'
  | 'hit'
  | 'revive'
  | 'escape'
  | 'fail';

export interface PlayerInput {
  bits: number;
  aimAngle: number;
}

export interface PlayerSnap {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  x: number;
  y: number;
  ang: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  reviveProg: number;
  carrying: number; // bag id or -1
  sneaking: boolean;
  empCd: number;
  empCharges: number;
  empMaxCharges: number;
  interactProg: number;
  interactKind: InteractKind;
  spotted: number; // 0..1
  inVan: boolean;
  bagsDelivered: number;
  hacksDone: number;
  stunsDone: number;
}

export interface GuardSnap {
  id: number;
  x: number;
  y: number;
  ang: number;
  swat: boolean;
  state: GuardState;
  alert: number; // 0..1
  stunSec: number;
}

export interface CameraSnap {
  id: number;
  x: number;
  y: number;
  ang: number;
  fov: number;
  range: number;
  disabledSec: number;
  alert: number; // 0..1
}

export interface LaserSnap {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  active: boolean;
  disabledSec: number;
}

export interface TerminalSnap {
  id: 'cameras' | 'lasers';
  label: string;
  x: number;
  y: number;
  hackProg: number; // 0..1
  disableSec: number; // >0 means system currently offline
}

export interface BagSnap {
  id: number;
  x: number;
  y: number;
  carrierId: string | null;
  secured: boolean;
}

export interface VaultSnap {
  x: number;
  y: number;
  doorOpen: boolean;
  doorSlide: number; // 0..1
  drillPlanted: boolean;
  drillProg: number; // 0..1
  noisePulse: number; // 0..1
}

export interface FxEvent {
  t: 'emp' | 'zap' | 'spark' | 'cash' | 'hit' | 'revive' | 'alarm' | 'vault_open' | 'sfx' | 'toast';
  x?: number;
  y?: number;
  r?: number;
  k?: SfxKey;
  txt?: string;
  c?: string;
}

export interface HostSnapshotPacket {
  tag: 'lf22';
  type: 'snap';
  epoch: number;
  seq: number;
  phase: HeistPhase;
  mode: ModeId;
  security: SecurityLevel;
  empEnabled: boolean;
  alarm: AlarmState;
  alarmLevel: number; // 0..100
  ghostIntact: boolean;
  timeSec: number;
  timeLimitSec: number;
  lootSecured: number;
  lootGoal: number;
  cashTotal: number;
  escapeTimer: number; // 0..1 progress when crew is in van
  vault: VaultSnap;
  players: PlayerSnap[];
  guards: GuardSnap[];
  cameras: CameraSnap[];
  lasers: LaserSnap[];
  terminals: TerminalSnap[];
  bags: BagSnap[];
  fx?: FxEvent[];
  banner: string;
}

export interface ClientInputPacket {
  tag: 'lf22';
  type: 'in';
  epoch: number;
  bits: number;
  aimAngle: number;
}

export interface ClientActionPacket {
  tag: 'lf22';
  type: 'action';
  epoch: number;
  action: 'restart';
}

export type GamePacket = HostSnapshotPacket | ClientInputPacket | ClientActionPacket;
