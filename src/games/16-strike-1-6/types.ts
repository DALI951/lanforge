export type StrikeMode = 'Bomb Defusal 5v5' | 'Team Deathmatch' | 'Aim FFA';
export type StrikeMapId = 'Dust Yard' | 'Warehouse' | 'Aim Cross';
export type TeamSide = 'CT' | 'T' | 'FFA';

export type WeaponId =
  | 'knife'
  | 'usp'
  | 'glock'
  | 'deagle'
  | 'mp5'
  | 'ak47'
  | 'm4a1'
  | 'awp'
  | 'flash'
  | 'smoke'
  | 'c4';

export type WeaponSlot = 1 | 2 | 3 | 4 | 5;

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  slot: WeaponSlot;
  price: number;
  damage: number;
  headMult: number;
  armorPen: number; // 0..1 fraction of damage ignoring armor
  fireRate: number; // shots per second
  automatic: boolean;
  magSize: number;
  maxReserve: number;
  reloadTime: number; // seconds
  baseSpread: number; // radians
  moveSpread: number; // extra radians when moving
  recoilKick: number; // pitch kick per shot
  recoilSpread: number; // spread added per shot
  moveSpeedMult: number;
  range: number;
  canScope?: boolean;
  isMelee?: boolean;
  isGrenade?: boolean;
  isBomb?: boolean;
  killReward: number;
  teamOnly?: 'CT' | 'T';
  desc: string;
}

export interface PlayerAmmo {
  mag: number;
  reserve: number;
}

export interface PlayerState {
  id: string;
  name: string;
  team: TeamSide;
  isBot: boolean;
  disconnected?: boolean;
  avatarColor: string;

  // Spatial
  x: number;
  y: number;
  z: number; // jump height above ground (0 = grounded)
  vz: number;
  vx: number;
  vy: number;
  yaw: number; // radians
  pitch: number; // radians (-0.55 .. +0.55)
  crouch: boolean;
  walking: boolean;
  walkPhase: number;

  // Combat
  hp: number;
  armor: number;
  alive: boolean;
  spawnProtect: number;
  respawnTimer: number;

  // Economy & Score
  money: number;
  kills: number;
  deaths: number;

  // Loadout
  primary: WeaponId | null;
  secondary: WeaponId;
  hasFlash: boolean;
  hasSmoke: boolean;
  hasBomb: boolean;
  activeWeapon: WeaponId;
  ammo: Partial<Record<WeaponId, PlayerAmmo>>;
  reloadTimer: number;
  fireCooldown: number;
  recoilBloom: number;
  recoilPitch: number;
  scopeLevel: 0 | 1 | 2;

  // Visual / Feedback timers
  muzzleFlash: number;
  hurtFlash: number;
  hurtAngle: number;
  flashAlpha: number;
  hitMarker: number;
  hitMarkerHead: boolean;
  lastFiredAt: number;
  spottedTimer: number;

  // Bot AI state (host only)
  botTargetWp?: number;
  botNextThink?: number;
  botStrafeDir?: number;
  botStrafeTimer?: number;
  botAimYaw?: number;
  botReactionTimer?: number;
  botBurstTimer?: number;
  botRole?: 'rushA' | 'rushB' | 'mid' | 'defendA' | 'defendB' | 'roam';
  botPath?: Array<{ x: number; y: number }>;
  botPathIdx?: number;
  botRepathTimer?: number;
  botStuckTimer?: number;
  botLastX?: number;
  botLastY?: number;
  botRoamX?: number;
  botRoamY?: number;
}

export type BombStatus = 'carried' | 'dropped' | 'planted' | 'exploded' | 'defused';

export interface BombState {
  status: BombStatus;
  x: number;
  y: number;
  site: 'A' | 'B' | null;
  carrierId: string | null;
  fuseTimer: number;
  maxFuse: number;
  plantProgress: number;
  planterId: string | null;
  defuseProgress: number;
  defuserId: string | null;
  beepTimer: number;
}

export interface SmokeCloud {
  id: number;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface ThrownGrenade {
  id: number;
  kind: 'flash' | 'smoke';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
}

export interface BulletTracer {
  id: number;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  life: number;
  maxLife: number;
  color: string;
  thick: boolean;
}

export interface ImpactParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface KillFeedItem {
  id: number;
  killerName: string;
  killerTeam: TeamSide;
  victimName: string;
  victimTeam: TeamSide;
  weapon: string;
  headshot: boolean;
  time: number;
}

export type RoundPhase = 'freeze' | 'live' | 'roundEnd' | 'matchOver';

export interface LocalInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  walk: boolean;
  crouch: boolean;
  jump: boolean;
  fire: boolean;
  use: boolean;
  turnLeft: boolean;
  turnRight: boolean;
}

export interface HudPlayerRow {
  id: string;
  name: string;
  team: TeamSide;
  isBot: boolean;
  alive: boolean;
  kills: number;
  deaths: number;
  money: number;
  hasBomb: boolean;
  primary: WeaponId | null;
}

export interface HudState {
  mode: StrikeMode;
  mapId: StrikeMapId;
  phase: RoundPhase;
  roundNumber: number;
  roundsToWin: number;
  scoreTarget: number;
  ctScore: number;
  tScore: number;
  ctAlive: number;
  tAlive: number;
  phaseTimer: number;
  buyTimeLeft: number;
  bannerText: string;
  bannerSub: string;
  winnerText: string;

  // Local / spectated player
  selfId: string;
  viewPlayerId: string;
  viewPlayerName: string;
  isSpectating: boolean;
  team: TeamSide;
  alive: boolean;
  hp: number;
  armor: number;
  money: number;
  activeWeapon: WeaponId;
  primary: WeaponId | null;
  secondary: WeaponId;
  hasFlash: boolean;
  hasSmoke: boolean;
  hasBomb: boolean;
  mag: number;
  reserve: number;
  reloading: boolean;
  scopeLevel: 0 | 1 | 2;
  respawnTimer: number;
  canBuy: boolean;

  // Bomb prompts
  bombStatus: BombStatus;
  bombFuse: number;
  bombSite: 'A' | 'B' | null;
  onSite: 'A' | 'B' | null;
  canPlant: boolean;
  canDefuse: boolean;
  plantProgress: number;
  defuseProgress: number;

  // Feed & Scoreboard
  killFeed: KillFeedItem[];
  scoreboard: HudPlayerRow[];
  fps: number;
}

// Network packets over window.lanforge.lan.sendGamePacket
export type NetPacket =
  | {
      t: 's16-input';
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      crouch: boolean;
      walking: boolean;
      use: boolean;
    }
  | {
      t: 's16-action';
      kind: 'fire' | 'reload' | 'switch' | 'buy' | 'scope' | 'throw';
      weapon?: WeaponId;
      buyItem?: WeaponId | 'kevlar';
      yaw?: number;
      pitch?: number;
    }
  | {
      t: 's16-snap';
      seq: number;
      phase: RoundPhase;
      roundNumber: number;
      ctScore: number;
      tScore: number;
      phaseTimer: number;
      buyTimeLeft: number;
      bannerText: string;
      bannerSub: string;
      winnerText: string;
      bomb: {
        s: BombStatus;
        x: number;
        y: number;
        site: 'A' | 'B' | null;
        cid: string | null;
        ft: number;
        pp: number;
        dp: number;
      };
      smokes: Array<{ id: number; x: number; y: number; r: number; l: number; ml: number }>;
      grenades: Array<{ id: number; k: 'flash' | 'smoke'; x: number; y: number; z: number }>;
      players: Array<{
        id: string;
        n: string;
        tm: TeamSide;
        b: boolean;
        c: string;
        x: number;
        y: number;
        z: number;
        yw: number;
        pt: number;
        cr: boolean;
        wk: boolean;
        hp: number;
        ar: number;
        al: boolean;
        mn: number;
        k: number;
        d: number;
        pr: WeaponId | null;
        sc: WeaponId;
        fl: boolean;
        sm: boolean;
        bm: boolean;
        aw: WeaponId;
        mg: number;
        rs: number;
        rl: number;
        sl: 0 | 1 | 2;
        mf: number;
        rt: number;
      }>;
      killFeed: KillFeedItem[];
    }
  | {
      t: 's16-ev';
      kind: 'tracer' | 'flash' | 'hit' | 'sound';
      x1?: number;
      y1?: number;
      z1?: number;
      x2?: number;
      y2?: number;
      z2?: number;
      color?: string;
      thick?: boolean;
      targetId?: string;
      amount?: number;
      head?: boolean;
      sound?: string;
      sx?: number;
      sy?: number;
    }
  | {
      t: 's16-rematch';
    };
