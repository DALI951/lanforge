import type { LobbyPlayer } from '@shared/types';
import { computeBotDecision } from './ai';
import {
  AIRSTRIKE_COST,
  AMMO_COST,
  DEFAULT_COSMETICS,
  FRAG_COST,
  IN_DASH,
  IN_DOWN,
  IN_FIRE,
  IN_GRENADE,
  IN_INTERACT,
  IN_LEFT,
  IN_MINE,
  IN_RELOAD,
  IN_RIGHT,
  IN_UP,
  MAX_FRAGS,
  MAX_MINES,
  MAX_UPGRADE_TIER,
  MED_COST,
  MINE_COST,
  MYSTERY_BOX_COST,
  SHARE_CASH_AMOUNT,
  computeArenaLayout,
  formatCash,
  getAreaExpandCost,
  getBaseArenaScale,
  getGateTierName,
  getGateUpgradeCost,
  getPerkUpgradeCost,
  getTracerColor,
  getTurretUpgradeCost,
  sanitizeCosmetics,
  segmentHitsWall,
  type ArenaLayout,
  type ArenaSizeId,
  type ClientActionPacket,
  type DifficultyId,
  type FxEvent,
  type GateId,
  type HostSnapshotPacket,
  type MatchPhase,
  type ModeId,
  type PickupKind,
  type PlayerCosmetics,
  type PlayerInput,
  type ProjectileSnap,
  type TurretTargetMode,
  type WeaponId,
  type ZombieKind
} from './types';
import {
  WEAPON_DEFS,
  WEAPON_ORDER,
  getWeaponAoeRadius,
  getWeaponDamage,
  getWeaponFireRate,
  getWeaponMagSize,
  getWeaponMaxReserve,
  getWeaponPellets,
  getWeaponPierce,
  getWeaponUpgradeCost
} from './weapons';

const PLAYER_RADIUS = 17;
const MAX_ZOMBIES_ALIVE = 140;
const MAX_PROJECTILES = 220;
const MAX_ACID_POOLS = 16;
const MAX_PICKUPS = 14;
const MAX_GRENADES = 20;
const MAX_PLACED_MINES = 28;
const BLEEDOUT_SECONDS = 25;
const REVIVE_DURATION = 2.1;
const REVIVE_RADIUS = 80;
const GRID_CELL = 64;

interface SimPlayer {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  disconnected: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  dead: boolean;
  bleed: number;
  revProg: number;
  cash: number;
  kills: number;
  revives: number;
  combo: number;
  comboTimer: number;
  frags: number;
  fragCd: number;
  mines: number;
  mineCd: number;
  perkJugg: number;
  perkSpeed: number;
  perkCrit: number;
  perkGreed: number;
  cos: PlayerCosmetics;
  weap: WeaponId;
  owned: Set<WeaponId>;
  lvls: Record<WeaponId, number>;
  magMap: Record<WeaponId, number>;
  reserveMap: Record<WeaponId, number>;
  fireCd: number;
  reloadTimer: number;
  reloadDur: number;
  dashCd: number;
  dashTime: number;
  dashDx: number;
  dashDy: number;
  invuln: number;
  interactCd: number;
  input: PlayerInput;
}

interface SimZombie {
  id: number;
  k: ZombieKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  r: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  cash: number;
  atkCd: number;
  burnTimer: number;
  burnDps: number;
  burnOwnerId: string;
  slamTele: number;
  slamCd: number;
  flashTimer: number;
  checkTimer: number;
  lastCheckX: number;
  lastCheckY: number;
  unstuckTimer: number;
  unstuckAng: number;
  hitGateThisTick: boolean;
}

interface SimGate {
  id: GateId;
  x: number;
  y: number;
  w: number;
  h: number;
  horizontal: boolean;
  approachX: number;
  approachY: number;
  entryX: number;
  entryY: number;
  repairX: number;
  repairY: number;
  hp: number;
  maxHp: number;
  repairing: boolean;
  repairTickAccum: number;
}

interface SimTurret {
  id: number;
  level: number; // 0..20
  x: number;
  y: number;
  aim: number;
  ammo: number;
  maxAmmo: number;
  fireCd: number;
  ownerId: string;
  ownerName: string;
  tx: number;
  ty: number;
  lockTimer: number;
}

interface SimProjectile {
  id: number;
  ownerId: string;
  fromZombie: boolean;
  elevated: boolean;
  kind: ProjectileSnap['kind'];
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  knockback: number;
  pierceLeft: number;
  burnDps: number;
  aoeRadius: number;
  life: number;
  color: string;
  isCrit: boolean;
  hitIds: Set<number>;
}

interface SimGrenade {
  id: number;
  ownerId: string;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  t: number;
  flightDur: number;
  fuseDur: number;
}

interface SimPickup {
  id: number;
  k: PickupKind;
  x: number;
  y: number;
  t: number;
}

interface SimMine {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  armTimer: number;
}

interface SimAcidPool {
  id: number;
  x: number;
  y: number;
  r: number;
  t: number;
  dmgCd: number;
}

export interface SimConfig {
  mode: ModeId;
  difficulty: DifficultyId;
  arenaScale?: ArenaSizeId;
  startWave: number;
  turretsEnabled: boolean;
  players: LobbyPlayer[];
}

const BOT_NAMES = ['Sgt. Vance', 'Cpl. Reyes', 'Spc. Kovács', 'Lt. Mercer'];
const BOT_COLORS = ['#38BDF8', '#F59E0B', '#A78BFA', '#FB7185'];
const BOT_COSMETICS: PlayerCosmetics[] = [
  { skin: 'specops', hat: 'nvg', tracer: 'neon', aura: 'cyber' },
  { skin: 'ronin', hat: 'beret', tracer: 'molten', aura: 'embers' },
  { skin: 'cryo', hat: 'visor', tracer: 'neon', aura: 'frost' },
  { skin: 'phantom', hat: 'skull', tracer: 'void', aura: 'void' }
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function circleRectResolve(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): { x: number; y: number; hit: boolean } {
  const closestX = clamp(cx, rx, rx + rw);
  const closestY = clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) return { x: cx, y: cy, hit: false };
  const dist = Math.sqrt(distSq);
  if (dist < 0.0001) {
    const leftPen = cx - rx;
    const rightPen = rx + rw - cx;
    const topPen = cy - ry;
    const botPen = ry + rh - cy;
    const minPen = Math.min(leftPen, rightPen, topPen, botPen);
    if (minPen === leftPen) return { x: rx - r, y: cy, hit: true };
    if (minPen === rightPen) return { x: rx + rw + r, y: cy, hit: true };
    if (minPen === topPen) return { x: cx, y: ry - r, hit: true };
    return { x: cx, y: ry + rh + r, hit: true };
  }
  const push = r - dist;
  return {
    x: cx + (dx / dist) * push,
    y: cy + (dy / dist) * push,
    hit: true
  };
}

export class ZombieSiegeSimulation {
  epoch = 1;
  private seq = 0;
  private mode: ModeId;
  private difficulty: DifficultyId;
  private baseScale: number;
  private areaLevel = 1;
  private layout: ArenaLayout;
  private initialWave: number;
  private turretsEnabled: boolean;
  private turretTargetMode: TurretTargetMode = 'nearest';

  private phase: MatchPhase = 'wave_prep';
  private wave = 1;
  private maxWaves = 0;
  private prepTimer = 4.5;
  private extractTimer = 0;
  private elapsed = 0;
  private gateTier = 1;
  private doubleCashTimer = 0;
  private instaKillTimer = 0;
  private banner = '';
  private bannerTimer = 0;

  private players = new Map<string, SimPlayer>();
  private savedCosmetics = new Map<string, PlayerCosmetics>();
  private extraAiIds: string[] = [];
  private zombies: SimZombie[] = [];
  private gates: SimGate[] = [];
  private turrets: SimTurret[] = [];
  private projs: SimProjectile[] = [];
  private grenades: SimGrenade[] = [];
  private mines: SimMine[] = [];
  private pickups: SimPickup[] = [];
  private pools: SimAcidPool[] = [];
  private fxQueue: FxEvent[] = [];

  private spawnQueue: ZombieKind[] = [];
  private spawnTimer = 0;
  private nextEntityId = 1;

  // Dynamic spatial grid sized to active ArenaLayout
  private gridCols = 25;
  private gridRows = 16;
  private gridBuckets: SimZombie[][] = [];

  constructor(cfg: SimConfig) {
    this.mode = cfg.mode;
    this.difficulty = cfg.difficulty;
    this.baseScale = getBaseArenaScale(cfg.arenaScale);
    this.areaLevel = 1;
    this.layout = computeArenaLayout(this.baseScale, this.areaLevel);
    this.resizeSpatialGrid();

    this.initialWave = clamp(Math.round(cfg.startWave || 1), 1, 10);
    this.turretsEnabled = cfg.turretsEnabled;
    this.maxWaves = cfg.mode === '10-Wave Extraction' ? 10 : 0;

    this.initEntities(cfg.players);
  }

  private resizeSpatialGrid(): void {
    this.gridCols = Math.ceil(this.layout.arenaW / GRID_CELL);
    this.gridRows = Math.ceil(this.layout.arenaH / GRID_CELL);
    const total = this.gridCols * this.gridRows;
    this.gridBuckets = Array.from({ length: total }, () => []);
  }

  getLayout(): ArenaLayout {
    return this.layout;
  }

  getExtraAiCount(): number {
    return this.extraAiIds.length;
  }

  restart(players: LobbyPlayer[]): void {
    this.epoch++;
    this.seq = 0;
    this.areaLevel = 1;
    this.layout = computeArenaLayout(this.baseScale, this.areaLevel);
    this.resizeSpatialGrid();
    this.zombies = [];
    this.projs = [];
    this.grenades = [];
    this.mines = [];
    this.pickups = [];
    this.pools = [];
    this.fxQueue = [];
    this.spawnQueue = [];
    this.elapsed = 0;
    this.extractTimer = 0;
    this.doubleCashTimer = 0;
    this.instaKillTimer = 0;
    this.gateTier = 1;
    this.turretTargetMode = 'nearest';
    this.initEntities(players);
  }

  private initEntities(lobbyPlayers: LobbyPlayer[]): void {
    this.players.clear();
    this.extraAiIds = [];
    this.wave = this.initialWave;
    this.phase = 'wave_prep';
    this.prepTimer = 4.0;
    this.gateTier = 1;
    this.setBanner(`WAVE ${this.wave} INCOMING — FORTIFY PERIMETER`, 4.0);

    const starterCash = 240 + (this.initialWave - 1) * 240;

    const baseList: Array<{ id: string; name: string; color: string; isBot: boolean }> =
      lobbyPlayers.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.avatarColor || '#34D399',
        isBot: p.isBot
      }));

    const humanCount = baseList.filter((p) => !p.isBot).length;
    if (baseList.length === 1 && humanCount === 1) {
      for (let i = 0; i < 2; i++) {
        const aiId = `ai-squad-${i + 1}`;
        this.extraAiIds.push(aiId);
        baseList.push({
          id: aiId,
          name: BOT_NAMES[i],
          color: BOT_COLORS[i],
          isBot: true
        });
      }
    }

    baseList.forEach((p, idx) => {
      this.players.set(
        p.id,
        this.createSimPlayer(p.id, p.name, p.color, p.isBot, idx, baseList.length, starterCash)
      );
    });

    const gateHp = this.getGateMaxHp();
    this.gates = this.layout.gates.map((g) => ({
      id: g.id,
      x: g.x,
      y: g.y,
      w: g.w,
      h: g.h,
      horizontal: g.horizontal,
      approachX: g.approachX,
      approachY: g.approachY,
      entryX: g.entryX,
      entryY: g.entryY,
      repairX: g.repairX,
      repairY: g.repairY,
      hp: gateHp,
      maxHp: gateHp,
      repairing: false,
      repairTickAccum: 0
    }));

    this.turrets = this.layout.turretPads.map((pad) => ({
      id: pad.id,
      level: 0,
      x: pad.x,
      y: pad.y,
      aim: 0,
      ammo: 0,
      maxAmmo: 0,
      fireCd: 0,
      ownerId: '',
      ownerName: '',
      tx: 0,
      ty: 0,
      lockTimer: 0
    }));
  }

  private getGateMaxHp(): number {
    const diffMul = this.difficulty === 'Nightmare' ? 0.85 : this.difficulty === 'Frenzy' ? 0.95 : 1.0;
    const tierMul = Math.pow(1.34, Math.max(0, this.gateTier - 1));
    const areaMul = 1 + (this.areaLevel - 1) * 0.08;
    return Math.round(300 * diffMul * tierMul * areaMul);
  }

  private createSimPlayer(
    id: string,
    name: string,
    color: string,
    isBot: boolean,
    idx: number,
    total: number,
    cash: number
  ): SimPlayer {
    const angle = (idx / Math.max(1, total)) * Math.PI * 2;
    const rad = total > 1 ? 85 : 0;
    const lvls: Record<WeaponId, number> = {
      pistol: 1,
      shotgun: 1,
      rifle: 1,
      railgun: 1,
      plasma: 1,
      minigun: 1
    };
    const magMap: Record<WeaponId, number> = {
      pistol: WEAPON_DEFS.pistol.magSize,
      shotgun: WEAPON_DEFS.shotgun.magSize,
      rifle: WEAPON_DEFS.rifle.magSize,
      railgun: WEAPON_DEFS.railgun.magSize,
      plasma: WEAPON_DEFS.plasma.magSize,
      minigun: WEAPON_DEFS.minigun.magSize
    };
    const reserveMap: Record<WeaponId, number> = {
      pistol: -1,
      shotgun: WEAPON_DEFS.shotgun.maxReserve,
      rifle: WEAPON_DEFS.rifle.maxReserve,
      railgun: WEAPON_DEFS.railgun.maxReserve,
      plasma: WEAPON_DEFS.plasma.maxReserve,
      minigun: WEAPON_DEFS.minigun.maxReserve
    };

    const cos = this.savedCosmetics.get(id)
      ? { ...this.savedCosmetics.get(id)! }
      : isBot
        ? { ...BOT_COSMETICS[idx % BOT_COSMETICS.length] }
        : { ...DEFAULT_COSMETICS };

    return {
      id,
      name,
      color,
      isBot,
      disconnected: false,
      x: this.layout.arenaW * 0.5 + Math.cos(angle) * rad,
      y: this.layout.arenaH * 0.5 + Math.sin(angle) * rad,
      vx: 0,
      vy: 0,
      aim: 0,
      hp: 100,
      maxHp: 100,
      downed: false,
      dead: false,
      bleed: BLEEDOUT_SECONDS,
      revProg: 0,
      cash,
      kills: 0,
      revives: 0,
      combo: 0,
      comboTimer: 0,
      frags: 2,
      fragCd: 0,
      mines: 2,
      mineCd: 0,
      perkJugg: 0,
      perkSpeed: 0,
      perkCrit: 0,
      perkGreed: 0,
      cos,
      weap: 'pistol',
      owned: new Set<WeaponId>(['pistol']),
      lvls,
      magMap,
      reserveMap,
      fireCd: 0,
      reloadTimer: 0,
      reloadDur: 1,
      dashCd: 0,
      dashTime: 0,
      dashDx: 0,
      dashDy: 0,
      invuln: 1.5,
      interactCd: 0,
      input: { bits: 0, aimAngle: 0, aimX: this.layout.arenaW * 0.5, aimY: this.layout.arenaH * 0.5 }
    };
  }

  syncPlayersRoster(lobbyPlayers: LobbyPlayer[]): void {
    const lobbyById = new Map(lobbyPlayers.map((p) => [p.id, p]));
    // NEVER delete disconnected players mid-match! Preserve their cash, weapons, Mk 1-20 upgrades, perks, kills & cosmetics!
    for (const [id, simP] of this.players) {
      if (this.extraAiIds.includes(id)) continue;
      const lp = lobbyById.get(id);
      const isNowDisconnected = !lp || Boolean(lp.disconnected);
      if (simP.disconnected && !isNowDisconnected) {
        // Rejoined! Give brief spawn safety & restore full control
        simP.disconnected = false;
        simP.invuln = Math.max(simP.invuln, 2.5);
        if (lp) {
          simP.name = lp.name;
          simP.color = lp.avatarColor || simP.color;
        }
        this.pushFx({ t: 'revive', x: simP.x, y: simP.y });
        this.pushFx({ t: 'text', x: simP.x, y: simP.y - 30, txt: `${simP.name} REJOINED!`, c: '#34D399' });
      } else {
        simP.disconnected = isNowDisconnected;
        if (isNowDisconnected) {
          simP.input = { bits: 0, aimAngle: simP.aim, aimX: simP.x, aimY: simP.y };
        }
      }
    }
    const starterCash = 240 + (this.wave - 1) * 180;
    lobbyPlayers.forEach((lp, idx) => {
      if (!this.players.has(lp.id)) {
        const created = this.createSimPlayer(
          lp.id,
          lp.name,
          lp.avatarColor || '#34D399',
          lp.isBot,
          idx,
          lobbyPlayers.length,
          starterCash
        );
        created.disconnected = Boolean(lp.disconnected);
        this.players.set(lp.id, created);
      }
    });
  }

  setPlayerInput(playerId: string, input: PlayerInput): void {
    const p = this.players.get(playerId);
    if (!p || p.isBot) return;
    p.input = input;
  }

  private expandPerimeterArea(buyer: SimPlayer): void {
    if (this.areaLevel >= MAX_UPGRADE_TIER) return;
    const cost = getAreaExpandCost(this.areaLevel);
    if (buyer.cash < cost) return;
    buyer.cash -= cost;

    const oldW = this.layout.arenaW;
    const oldH = this.layout.arenaH;
    const oldPadCount = this.layout.turretPads.length;

    this.areaLevel += 1;
    this.layout = computeArenaLayout(this.baseScale, this.areaLevel);
    this.resizeSpatialGrid();

    const rx = this.layout.arenaW / Math.max(1, oldW);
    const ry = this.layout.arenaH / Math.max(1, oldH);

    // Smoothly rescale all moving entities so compound expansion never clips anyone into walls
    for (const p of this.players.values()) {
      p.x = clamp(p.x * rx, 36, this.layout.arenaW - 36);
      p.y = clamp(p.y * ry, 36, this.layout.arenaH - 36);
      for (const w of this.layout.walls) {
        const res = circleRectResolve(p.x, p.y, PLAYER_RADIUS, w.x, w.y, w.w, w.h);
        p.x = res.x;
        p.y = res.y;
      }
    }
    for (const z of this.zombies) {
      z.x = clamp(z.x * rx, 20, this.layout.arenaW - 20);
      z.y = clamp(z.y * ry, 20, this.layout.arenaH - 20);
      z.lastCheckX = z.x;
      z.lastCheckY = z.y;
      for (const w of this.layout.walls) {
        const res = circleRectResolve(z.x, z.y, z.r, w.x, w.y, w.w, w.h);
        z.x = res.x;
        z.y = res.y;
      }
    }
    for (const pr of this.projs) {
      pr.x *= rx;
      pr.y *= ry;
    }
    for (const g of this.grenades) {
      g.sx *= rx;
      g.sy *= ry;
      g.tx *= rx;
      g.ty *= ry;
      g.x *= rx;
      g.y *= ry;
    }
    for (const m of this.mines) {
      m.x *= rx;
      m.y *= ry;
    }
    for (const pk of this.pickups) {
      pk.x *= rx;
      pk.y *= ry;
    }
    for (const pl of this.pools) {
      pl.x *= rx;
      pl.y *= ry;
    }

    // Update gates to new expanded layout & boost HP
    const newGateMax = this.getGateMaxHp();
    for (let i = 0; i < this.layout.gates.length; i++) {
      const def = this.layout.gates[i];
      const existing = this.gates[i];
      const prevRatio = existing && existing.maxHp > 0 ? existing.hp / existing.maxHp : 1;
      const nextHp = Math.min(newGateMax, Math.round(newGateMax * Math.min(1, prevRatio + 0.25)));
      this.gates[i] = {
        id: def.id,
        x: def.x,
        y: def.y,
        w: def.w,
        h: def.h,
        horizontal: def.horizontal,
        approachX: def.approachX,
        approachY: def.approachY,
        entryX: def.entryX,
        entryY: def.entryY,
        repairX: def.repairX,
        repairY: def.repairY,
        hp: nextHp,
        maxHp: newGateMax,
        repairing: false,
        repairTickAccum: 0
      };
    }

    // Update turret pad positions & unlock extra Watchtower pads when crossing Sector 3 / 6!
    for (let i = 0; i < this.layout.turretPads.length; i++) {
      const pad = this.layout.turretPads[i];
      if (this.turrets[i]) {
        this.turrets[i].x = pad.x;
        this.turrets[i].y = pad.y;
      } else {
        this.turrets.push({
          id: pad.id,
          level: 0,
          x: pad.x,
          y: pad.y,
          aim: 0,
          ammo: 0,
          maxAmmo: 0,
          fireCd: 0,
          ownerId: '',
          ownerName: '',
          tx: 0,
          ty: 0,
          lockTimer: 0
        });
      }
    }

    const unlockedTowers = this.layout.turretPads.length - oldPadCount;
    this.pushFx({ t: 'sfx', k: 'buy' });
    this.pushFx({ t: 'revive', x: this.layout.arenaW * 0.5, y: this.layout.arenaH * 0.5 });
    const extraMsg = unlockedTowers > 0 ? ` (+${unlockedTowers} NEW WATCHTOWERS!)` : '';
    this.setBanner(
      `${buyer.name.toUpperCase()} EXPANDED SECTOR LV ${this.areaLevel} (${this.layout.arenaW}×${this.layout.arenaH})${extraMsg}`,
      3.8
    );
  }

  handleAction(
    playerId: string,
    action: Exclude<ClientActionPacket['action'], 'restart'>,
    weaponId?: WeaponId,
    padId?: number,
    cosmetics?: PlayerCosmetics
  ): void {
    const p = this.players.get(playerId);
    if (!p) return;

    // Cosmetics can be changed anytime (even while downed/dead!)
    if (action === 'set_cosmetics' && cosmetics) {
      const clean = sanitizeCosmetics(cosmetics);
      p.cos = clean;
      this.savedCosmetics.set(playerId, clean);
      return;
    }

    if (p.dead) return;

    if (action === 'switch_weapon' && weaponId) {
      if (p.downed && weaponId !== 'pistol') return;
      if (p.owned.has(weaponId) && p.weap !== weaponId) {
        p.weap = weaponId;
        p.reloadTimer = 0;
      }
      return;
    }

    if (action === 'cycle_turret_target') {
      this.turretTargetMode =
        this.turretTargetMode === 'nearest'
          ? 'strongest'
          : this.turretTargetMode === 'strongest'
            ? 'weakest'
            : 'nearest';
      const label =
        this.turretTargetMode === 'strongest'
          ? 'BOSS / HEAVY FIRST'
          : this.turretTargetMode === 'weakest'
            ? 'FINISHER (LOWEST HP)'
            : 'NEAREST THREAT';
      this.pushFx({ t: 'sfx', k: 'repair' });
      this.setBanner(`WATCHTOWER TARGETING: ${label}`, 2.4);
      return;
    }

    if (p.downed) return;

    if (action === 'buy_weapon' && weaponId) {
      const def = WEAPON_DEFS[weaponId];
      if (!def || p.owned.has(weaponId)) return;
      if (p.cash < def.cost) return;
      p.cash -= def.cost;
      p.owned.add(weaponId);
      p.lvls[weaponId] = 1;
      p.magMap[weaponId] = getWeaponMagSize(weaponId, 1);
      p.reserveMap[weaponId] = getWeaponMaxReserve(weaponId, 1);
      p.weap = weaponId;
      p.reloadTimer = 0;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: `${def.shortName} ACQUIRED!`, c: '#34D399' });
      return;
    }

    if (action === 'upgrade_weapon' && weaponId) {
      if (!p.owned.has(weaponId)) return;
      const curLvl = p.lvls[weaponId] || 1;
      if (curLvl >= MAX_UPGRADE_TIER) return;
      const cost = getWeaponUpgradeCost(weaponId, curLvl);
      if (p.cash < cost) return;
      p.cash -= cost;
      const nextLvl = curLvl + 1;
      p.lvls[weaponId] = nextLvl;
      p.magMap[weaponId] = getWeaponMagSize(weaponId, nextLvl);
      const maxRes = getWeaponMaxReserve(weaponId, nextLvl);
      if (maxRes > 0) p.reserveMap[weaponId] = maxRes;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: `${WEAPON_DEFS[weaponId].shortName} MK ${nextLvl}!`, c: '#F59E0B' });
      return;
    }

    if (action === 'buy_ammo') {
      if (p.cash < AMMO_COST) return;
      let refilled = false;
      for (const w of p.owned) {
        const lvl = p.lvls[w] || 1;
        const maxMag = getWeaponMagSize(w, lvl);
        const maxRes = getWeaponMaxReserve(w, lvl);
        if (p.magMap[w] < maxMag) {
          p.magMap[w] = maxMag;
          refilled = true;
        }
        if (maxRes > 0 && p.reserveMap[w] < maxRes) {
          p.reserveMap[w] = maxRes;
          refilled = true;
        }
      }
      if (!refilled) return;
      p.cash -= AMMO_COST;
      this.pushFx({ t: 'sfx', k: 'reload' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: 'MAX AMMO!', c: '#38BDF8' });
      return;
    }

    if (action === 'buy_med') {
      if (p.hp >= p.maxHp || p.cash < MED_COST) return;
      p.cash -= MED_COST;
      p.hp = p.maxHp;
      this.pushFx({ t: 'sfx', k: 'revive' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: '+FULL HP', c: '#34D399' });
      return;
    }

    if (action === 'buy_frags') {
      if (p.frags >= MAX_FRAGS || p.cash < FRAG_COST) return;
      p.cash -= FRAG_COST;
      p.frags = MAX_FRAGS;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: `FRAGS FULL (${MAX_FRAGS})`, c: '#FB923C' });
      return;
    }

    if (action === 'buy_mines') {
      if (p.mines >= MAX_MINES || p.cash < MINE_COST) return;
      p.cash -= MINE_COST;
      p.mines = Math.min(MAX_MINES, p.mines + 3);
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: `+3 SHOCK MINES (${p.mines})`, c: '#38BDF8' });
      return;
    }

    if (action === 'share_cash') {
      if (p.cash < SHARE_CASH_AMOUNT) return;
      const allies = Array.from(this.players.values()).filter((a) => a.id !== p.id && !a.dead && !a.disconnected);
      if (allies.length === 0) return;
      p.cash -= SHARE_CASH_AMOUNT;
      const each = Math.round(SHARE_CASH_AMOUNT / allies.length);
      for (const a of allies) {
        a.cash += each;
        this.pushFx({ t: 'text', x: a.x, y: a.y - 28, txt: `+${formatCash(each)} FROM ${p.name}`, c: '#4ADE80' });
      }
      this.pushFx({ t: 'sfx', k: 'pickup' });
      return;
    }

    if (action === 'mystery_box') {
      if (p.cash < MYSTERY_BOX_COST) return;
      p.cash -= MYSTERY_BOX_COST;
      const pool: WeaponId[] = ['shotgun', 'rifle', 'railgun', 'plasma', 'minigun'];
      const unowned = pool.filter((w) => !p.owned.has(w));
      const pick =
        unowned.length > 0 && Math.random() < 0.78
          ? unowned[Math.floor(Math.random() * unowned.length)]
          : pool[Math.floor(Math.random() * pool.length)];
      const def = WEAPON_DEFS[pick];
      if (!p.owned.has(pick)) {
        p.owned.add(pick);
        p.lvls[pick] = 1;
        p.magMap[pick] = getWeaponMagSize(pick, 1);
        p.reserveMap[pick] = getWeaponMaxReserve(pick, 1);
        p.weap = pick;
        p.reloadTimer = 0;
        this.pushFx({ t: 'sfx', k: 'pickup' });
        this.pushFx({ t: 'text', x: p.x, y: p.y - 32, txt: `MYSTERY: ${def.name.toUpperCase()}!`, c: '#FACC15' });
      } else {
        const cur = p.lvls[pick] || 1;
        // Mystery Box can upgrade up to Mk 5 directly; higher tiers grant massive ammo + bonus cash!
        if (cur < 5) {
          p.lvls[pick] = cur + 1;
          p.magMap[pick] = getWeaponMagSize(pick, cur + 1);
          const maxRes = getWeaponMaxReserve(pick, cur + 1);
          if (maxRes > 0) p.reserveMap[pick] = maxRes;
          p.weap = pick;
          this.pushFx({ t: 'sfx', k: 'pickup' });
          this.pushFx({ t: 'text', x: p.x, y: p.y - 32, txt: `MYSTERY UP: ${def.shortName} MK ${cur + 1}!`, c: '#FACC15' });
        } else {
          p.magMap[pick] = getWeaponMagSize(pick, cur);
          const maxRes = getWeaponMaxReserve(pick, cur);
          if (maxRes > 0) p.reserveMap[pick] = maxRes;
          p.frags = MAX_FRAGS;
          p.cash += 300;
          this.pushFx({ t: 'sfx', k: 'pickup' });
          this.pushFx({ t: 'text', x: p.x, y: p.y - 32, txt: 'JACKPOT AMMO + FRAGS + $300!', c: '#FACC15' });
        }
      }
      return;
    }

    if (action === 'call_airstrike') {
      if (p.cash < AIRSTRIKE_COST) return;
      p.cash -= AIRSTRIKE_COST;
      const g = this.layout.gates;
      const targets = [
        { x: g[0].approachX - 48, y: g[0].approachY - 25 },
        { x: g[0].approachX + 48, y: g[0].approachY - 25 },
        { x: g[1].approachX - 48, y: g[1].approachY + 25 },
        { x: g[1].approachX + 48, y: g[1].approachY + 25 },
        { x: g[2].approachX - 25, y: g[2].approachY },
        { x: g[3].approachX + 25, y: g[3].approachY }
      ];
      targets.forEach((pt, idx) => {
        if (this.grenades.length < MAX_GRENADES + 8) {
          this.grenades.push({
            id: this.nextEntityId++,
            ownerId: p.id,
            sx: pt.x - 160,
            sy: pt.y - 120,
            tx: pt.x,
            ty: pt.y,
            x: pt.x - 160,
            y: pt.y - 120,
            t: -idx * 0.14,
            flightDur: 0.45,
            fuseDur: 0.62
          });
        }
      });
      this.pushFx({ t: 'sfx', k: 'wave' });
      this.setBanner(`${p.name.toUpperCase()} CALLED PERIMETER AIRSTRIKE!`, 3.0);
      return;
    }

    if (action === 'skip_prep') {
      if (this.phase === 'wave_prep') {
        this.prepTimer = 0.05;
      }
      return;
    }

    if (action === 'buy_perk_jugg') {
      if (p.perkJugg >= MAX_UPGRADE_TIER) return;
      const cost = getPerkUpgradeCost('jugg', p.perkJugg);
      if (p.cash < cost) return;
      p.cash -= cost;
      p.perkJugg += 1;
      p.maxHp = 100 + p.perkJugg * 35;
      p.hp = p.maxHp;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'revive', x: p.x, y: p.y });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 30, txt: `ARMOR LV ${p.perkJugg} (${p.maxHp} HP)!`, c: '#FB7185' });
      return;
    }

    if (action === 'buy_perk_speed') {
      if (p.perkSpeed >= MAX_UPGRADE_TIER) return;
      const cost = getPerkUpgradeCost('speed', p.perkSpeed);
      if (p.cash < cost) return;
      p.cash -= cost;
      p.perkSpeed += 1;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'revive', x: p.x, y: p.y });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 30, txt: `SPEED COLA LV ${p.perkSpeed}!`, c: '#38BDF8' });
      return;
    }

    if (action === 'buy_perk_crit') {
      if (p.perkCrit >= MAX_UPGRADE_TIER) return;
      const cost = getPerkUpgradeCost('crit', p.perkCrit);
      if (p.cash < cost) return;
      p.cash -= cost;
      p.perkCrit += 1;
      const chance = Math.min(88, 8 + p.perkCrit * 4);
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'revive', x: p.x, y: p.y });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 30, txt: `OPTICS LV ${p.perkCrit} (${chance}% CRIT)!`, c: '#FACC15' });
      return;
    }

    if (action === 'buy_perk_greed') {
      if (p.perkGreed >= MAX_UPGRADE_TIER) return;
      const cost = getPerkUpgradeCost('greed', p.perkGreed);
      if (p.cash < cost) return;
      p.cash -= cost;
      p.perkGreed += 1;
      const bonus = p.perkGreed * 15;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'revive', x: p.x, y: p.y });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 30, txt: `GREED LV ${p.perkGreed} (+${bonus}% $)!`, c: '#4ADE80' });
      return;
    }

    if (action === 'upgrade_gates') {
      if (this.gateTier >= MAX_UPGRADE_TIER) return;
      const cost = getGateUpgradeCost(this.gateTier);
      if (p.cash < cost) return;
      p.cash -= cost;
      this.gateTier += 1;
      const nextMax = this.getGateMaxHp();
      for (const g of this.gates) {
        g.maxHp = nextMax;
        g.hp = nextMax;
        this.pushFx({ t: 'repair', x: g.x + g.w * 0.5, y: g.y + g.h * 0.5 });
      }
      const label = `TIER ${this.gateTier} ${getGateTierName(this.gateTier).toUpperCase()}!`;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.setBanner(`${p.name.toUpperCase()} FORTIFIED GATES: ${label}`, 3.2);
      return;
    }

    if (action === 'expand_area') {
      this.expandPerimeterArea(p);
      return;
    }

    if (action === 'deploy_turret' && typeof padId === 'number') {
      if (!this.turretsEnabled) return;
      const turret = this.turrets[padId];
      if (!turret) return;
      if (turret.level < MAX_UPGRADE_TIER) {
        const cost = getTurretUpgradeCost(turret.level);
        if (p.cash >= cost) {
          p.cash -= cost;
          turret.level += 1;
          turret.maxAmmo = 200 + turret.level * 95;
          turret.ammo = turret.maxAmmo;
          turret.ownerId = p.id;
          turret.ownerName = p.name;
          this.pushFx({ t: 'sfx', k: 'buy' });
          this.pushFx({ t: 'text', x: turret.x, y: turret.y - 28, txt: `TOWER MK ${turret.level}!`, c: '#F59E0B' });
          return;
        }
      }
      // If cannot afford upgrade or already Mk 20, refill ammo if low!
      if (turret.level > 0 && turret.ammo < turret.maxAmmo * 0.85 && p.cash >= AMMO_COST) {
        p.cash -= AMMO_COST;
        turret.ammo = turret.maxAmmo;
        this.pushFx({ t: 'sfx', k: 'reload' });
        this.pushFx({ t: 'text', x: turret.x, y: turret.y - 28, txt: 'TOWER RELOADED', c: '#38BDF8' });
      }
    }
  }

  private setBanner(text: string, dur: number): void {
    this.banner = text;
    this.bannerTimer = dur;
  }

  private pushFx(ev: FxEvent): void {
    if (this.fxQueue.length < 64) {
      this.fxQueue.push(ev);
    }
  }

  private startWave(waveNum: number): void {
    this.wave = waveNum;
    this.phase = 'combat';
    const playerCount = Math.max(1, this.players.size);
    const diffCountMul = this.difficulty === 'Nightmare' ? 1.38 : this.difficulty === 'Frenzy' ? 1.18 : 1.0;

    const totalCount = Math.round((13 + waveNum * 7 + (playerCount - 1) * (4 + waveNum * 1.4)) * diffCountMul);
    const queue: ZombieKind[] = [];

    const hasBoss = waveNum % 3 === 0 || (this.maxWaves > 0 && waveNum === this.maxWaves);
    const bossCount = hasBoss ? (waveNum >= 12 ? 3 : waveNum >= 6 ? 2 : 1) : 0;

    for (let i = 0; i < totalCount; i++) {
      const r = Math.random();
      if (waveNum >= 4 && r < 0.12) {
        queue.push('charger');
      } else if (waveNum >= 4 && r < 0.22) {
        queue.push('exploder');
      } else if (waveNum >= 3 && r < 0.35) {
        queue.push('spitter');
      } else if (waveNum >= 2 && r < 0.58) {
        queue.push('runner');
      } else {
        queue.push('walker');
      }
    }

    for (let b = 0; b < bossCount; b++) {
      const idx = Math.min(queue.length, Math.floor(queue.length * 0.35) + b * 6);
      queue.splice(idx, 0, 'juggernaut');
    }

    this.spawnQueue = queue;
    this.spawnTimer = 0.2;
    this.pushFx({ t: 'sfx', k: 'wave' });

    if (hasBoss) {
      this.setBanner(`WAVE ${waveNum} — ${bossCount > 1 ? `${bossCount}x ` : ''}JUGGERNAUT BOSS DETECTED!`, 4.5);
    } else if (this.maxWaves > 0 && waveNum === this.maxWaves) {
      this.setBanner(`FINAL WAVE ${waveNum} — HOLD FOR EXTRACTION!`, 4.5);
    } else {
      this.setBanner(`WAVE ${waveNum} — ${totalCount + bossCount} HOSTILES`, 3.2);
    }

    for (const p of this.players.values()) {
      if (p.dead) {
        p.dead = false;
        p.downed = false;
        p.hp = Math.round(p.maxHp * 0.75);
        p.bleed = BLEEDOUT_SECONDS;
        p.invuln = 2.5;
        p.x = this.layout.arenaW * 0.5 + (Math.random() - 0.5) * 90;
        p.y = this.layout.arenaH * 0.5 + (Math.random() - 0.5) * 90;
      }
      p.frags = Math.min(MAX_FRAGS, p.frags + 1);
    }
  }

  private spawnZombie(kind: ZombieKind): void {
    const playerCount = Math.max(1, this.players.size);
    const diffHpMul = this.difficulty === 'Nightmare' ? 1.4 : this.difficulty === 'Frenzy' ? 1.18 : 1.0;
    const diffSpdMul = this.difficulty === 'Nightmare' ? 1.14 : this.difficulty === 'Frenzy' ? 1.07 : 1.0;
    // Scales smoothly early, ramps strongly in deep endless waves to challenge Mk 10–20 weapons!
    const waveHpScale = (1 + (this.wave - 1) * 0.18) * (this.wave > 10 ? Math.pow(1.13, this.wave - 10) : 1);
    const playerHpScale = 1 + (playerCount - 1) * 0.14;
    const cashMul = (this.mode === 'Hardcore Night' ? 1.35 : 1.0) * (1 + Math.max(0, this.wave - 1) * 0.08);

    const W = this.layout.arenaW;
    const H = this.layout.arenaH;
    const marginX = Math.min(260, W * 0.16);
    const marginY = Math.min(180, H * 0.18);

    const edge = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    if (edge === 0) {
      x = marginX + Math.random() * (W - marginX * 2);
      y = 26;
    } else if (edge === 1) {
      x = marginX + Math.random() * (W - marginX * 2);
      y = H - 26;
    } else if (edge === 2) {
      x = 26;
      y = marginY + Math.random() * (H - marginY * 2);
    } else {
      x = W - 26;
      y = marginY + Math.random() * (H - marginY * 2);
    }

    let r = 16;
    let baseHp = 54;
    let speed = 88;
    let damage = 14;
    let cash = 24;

    if (kind === 'runner') {
      r = 14;
      baseHp = 36;
      speed = 152;
      damage = 12;
      cash = 28;
    } else if (kind === 'spitter') {
      r = 15;
      baseHp = 48;
      speed = 96;
      damage = 15;
      cash = 38;
    } else if (kind === 'exploder') {
      r = 18;
      baseHp = 65;
      speed = 108;
      damage = 34;
      cash = 44;
    } else if (kind === 'charger') {
      r = 21;
      baseHp = 135;
      speed = 136;
      damage = 22;
      cash = 60;
    } else if (kind === 'juggernaut') {
      r = 31;
      baseHp = 700;
      speed = 70;
      damage = 30;
      cash = 320;
    }

    const maxHp = Math.max(
      1,
      Math.round(
        baseHp *
          waveHpScale *
          diffHpMul *
          (kind === 'juggernaut' ? playerHpScale * 1.15 : 1 + (playerCount - 1) * 0.06)
      )
    );

    this.zombies.push({
      id: this.nextEntityId++,
      k: kind,
      x,
      y,
      vx: 0,
      vy: 0,
      a: 0,
      r,
      hp: maxHp,
      maxHp,
      speed: speed * diffSpdMul * (1 + Math.min(0.38, (this.wave - 1) * 0.02)),
      damage: Math.round(damage * (1 + Math.min(1.5, (this.wave - 1) * 0.03))),
      cash: Math.round(cash * cashMul),
      atkCd: 0.35,
      burnTimer: 0,
      burnDps: 0,
      burnOwnerId: '',
      slamTele: 0,
      slamCd: 3.5,
      flashTimer: 0,
      checkTimer: 0.75,
      lastCheckX: x,
      lastCheckY: y,
      unstuckTimer: 0,
      unstuckAng: 0,
      hitGateThisTick: false
    });
  }

  /**
   * Ironclad safety sweep: guarantees NO zombie can EVER remain alive at 0 HP
   * under any splash, burn, thorns, chain-exploder, or rounding edge case.
   */
  private sweepDeadZombies(): void {
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      if (i >= this.zombies.length) continue;
      const z = this.zombies[i];
      if (!Number.isFinite(z.hp) || z.hp <= 0.5) {
        z.hp = 0;
        this.killZombie(z, z.burnOwnerId || '');
      }
    }
  }

  step(dtRaw: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    if (this.phase === 'victory' || this.phase === 'defeat') return;

    this.elapsed += dt;
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) this.banner = '';
    }
    if (this.doubleCashTimer > 0) this.doubleCashTimer = Math.max(0, this.doubleCashTimer - dt);
    if (this.instaKillTimer > 0) this.instaKillTimer = Math.max(0, this.instaKillTimer - dt);

    // Passive gate auto-regeneration for Tier 3+ fortified barriers
    if (this.gateTier >= 3) {
      const regenRate = (this.gateTier - 2) * 3.8 * dt;
      for (const g of this.gates) {
        if (g.hp > 0 && g.hp < g.maxHp) {
          g.hp = Math.min(g.maxHp, g.hp + regenRate);
        }
      }
    }

    // Phase management
    if (this.phase === 'wave_prep') {
      this.prepTimer -= dt;
      if (this.prepTimer <= 0) {
        this.startWave(this.wave);
      }
    } else if (this.phase === 'combat') {
      if (this.spawnQueue.length > 0 && this.zombies.length < MAX_ZOMBIES_ALIVE) {
        this.spawnTimer -= dt;
        const spawnInterval = Math.max(0.12, 0.7 - this.wave * 0.042 - this.players.size * 0.025);
        while (this.spawnTimer <= 0 && this.spawnQueue.length > 0 && this.zombies.length < MAX_ZOMBIES_ALIVE) {
          const nextKind = this.spawnQueue.shift()!;
          this.spawnZombie(nextKind);
          this.spawnTimer += spawnInterval;
        }
      } else if (this.spawnQueue.length === 0 && this.zombies.length === 0) {
        if (this.maxWaves > 0 && this.wave >= this.maxWaves) {
          this.phase = 'extraction';
          this.extractTimer = 6.0;
          this.setBanner('CHOPPER INBOUND — EXTRACTION IN 6s!', 6.0);
          this.pushFx({ t: 'sfx', k: 'victory' });
        } else {
          const bonus = Math.round((100 + this.wave * 36) * (1 + Math.max(0, this.wave - 5) * 0.08));
          for (const p of this.players.values()) {
            if (!p.dead) {
              const greedMul = 1 + p.perkGreed * 0.15;
              p.cash += Math.round(bonus * greedMul);
            }
          }
          for (const t of this.turrets) {
            if (t.level > 0) {
              t.ammo = Math.min(t.maxAmmo, t.ammo + Math.round(t.maxAmmo * 0.4));
            }
          }
          this.wave += 1;
          this.phase = 'wave_prep';
          this.prepTimer = 6.0;
          this.setBanner(`WAVE CLEARED (+${formatCash(bonus)}) — NEXT WAVE IN 6s`, 5.5);
        }
      }
    } else if (this.phase === 'extraction') {
      this.extractTimer -= dt;
      if (this.extractTimer <= 0) {
        this.phase = 'victory';
        this.setBanner('EXTRACTION COMPLETE — SQUAD SURVIVED!', 10);
        this.pushFx({ t: 'sfx', k: 'victory' });
        return;
      }
    }

    this.updateBots();
    this.updatePlayers(dt);
    this.rebuildSpatialGrid();
    this.updateZombies(dt);
    this.updateTurrets(dt);
    this.updateProjectiles(dt);
    this.updateGrenades(dt);
    this.updateMines(dt);
    this.sweepDeadZombies();
    this.updatePickups(dt);
    this.updateAcidPools(dt);

    // Check Squad Wipe OR Solo/All-Connected-Humans-Dead Clean Stop (disconnected players do not stall defeat!)
    let anySquadStanding = false;
    let totalConnectedHumans = 0;
    let anyHumanNotDead = false;
    for (const p of this.players.values()) {
      if (p.disconnected) continue;
      if (!p.downed && !p.dead) anySquadStanding = true;
      if (!p.isBot) {
        totalConnectedHumans++;
        if (!p.dead) anyHumanNotDead = true;
      }
    }
    const allHumansDead = totalConnectedHumans > 0 && !anyHumanNotDead;
    if ((!anySquadStanding || allHumansDead) && this.players.size > 0) {
      this.phase = 'defeat';
      this.setBanner(
        allHumansDead && anySquadStanding ? `SOLO DEFENDER FALLEN — WAVE ${this.wave}` : `OVERRUN ON WAVE ${this.wave}`,
        10
      );
      this.pushFx({ t: 'sfx', k: 'defeat' });
    }
  }

  private updateBots(): void {
    const allViews = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      hp: p.hp,
      maxHp: p.maxHp,
      downed: p.downed,
      dead: p.dead,
      cash: p.cash,
      frags: p.frags,
      perkJugg: p.perkJugg,
      perkSpeed: p.perkSpeed,
      perkCrit: p.perkCrit,
      perkGreed: p.perkGreed,
      weap: p.weap,
      owned: p.owned,
      lvls: p.lvls,
      ammo: p.magMap[p.weap],
      mag: getWeaponMagSize(p.weap, p.lvls[p.weap] || 1),
      reserve: p.reserveMap[p.weap],
      reloadTimer: p.reloadTimer
    }));

    const zViews = this.zombies.map((z) => ({
      id: z.id,
      k: z.k,
      x: z.x,
      y: z.y,
      vx: z.vx,
      vy: z.vy,
      hp: z.hp
    }));

    const gViews = this.gates.map((g) => ({
      id: g.id,
      hp: g.hp,
      maxHp: g.maxHp,
      repairX: g.repairX,
      repairY: g.repairY
    }));

    const tViews = this.turrets.map((t) => ({
      id: t.id,
      level: t.level,
      x: t.x,
      y: t.y,
      ammo: t.ammo,
      maxAmmo: t.maxAmmo
    }));

    const pkViews = this.pickups.map((pk) => ({
      id: pk.id,
      k: pk.k,
      x: pk.x,
      y: pk.y
    }));

    let botIdx = 0;
    for (const p of this.players.values()) {
      if (!p.isBot) continue;
      const view = allViews.find((v) => v.id === p.id)!;
      const dec = computeBotDecision(
        view,
        botIdx++,
        allViews,
        zViews,
        gViews,
        tViews,
        pkViews,
        this.layout,
        this.turretsEnabled,
        this.elapsed
      );
      p.input = dec.input;
      if (dec.switchWeapon) this.handleAction(p.id, 'switch_weapon', dec.switchWeapon);
      if (dec.buyMed) this.handleAction(p.id, 'buy_med');
      if (dec.buyAmmo) this.handleAction(p.id, 'buy_ammo');
      if (dec.buyPerkJugg) this.handleAction(p.id, 'buy_perk_jugg');
      if (dec.buyPerkSpeed) this.handleAction(p.id, 'buy_perk_speed');
      if (dec.buyPerkCrit) this.handleAction(p.id, 'buy_perk_crit');
      if (dec.buyPerkGreed) this.handleAction(p.id, 'buy_perk_greed');
      if (dec.buyWeapon) this.handleAction(p.id, 'buy_weapon', dec.buyWeapon);
      if (dec.upgradeWeapon) this.handleAction(p.id, 'upgrade_weapon', dec.upgradeWeapon);
      if (typeof dec.deployTurretPad === 'number') {
        this.handleAction(p.id, 'deploy_turret', undefined, dec.deployTurretPad);
      }
    }
  }

  private updatePlayers(dt: number): void {
    for (const g of this.gates) {
      g.repairing = false;
    }

    const activeReviveTargets = new Set<string>();
    const W = this.layout.arenaW;
    const H = this.layout.arenaH;

    for (const p of this.players.values()) {
      if (p.dead || p.disconnected) continue;

      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - dt);
      if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
      if (p.fragCd > 0) p.fragCd = Math.max(0, p.fragCd - dt);
      if (p.mineCd > 0) p.mineCd = Math.max(0, p.mineCd - dt);
      if (p.interactCd > 0) p.interactCd = Math.max(0, p.interactCd - dt);
      if (p.comboTimer > 0) {
        p.comboTimer = Math.max(0, p.comboTimer - dt);
        if (p.comboTimer === 0) p.combo = 0;
      }

      if (p.downed) {
        p.weap = 'pistol';
        p.bleed -= dt;
        if (p.bleed <= 0) {
          p.dead = true;
          p.bleed = 0;
          this.pushFx({ t: 'text', x: p.x, y: p.y - 20, txt: `${p.name} BLED OUT`, c: '#F87171' });
          continue;
        }
      }

      const bits = p.input.bits;
      p.aim = p.input.aimAngle;

      let mx = 0;
      let my = 0;
      if (bits & IN_LEFT) mx -= 1;
      if (bits & IN_RIGHT) mx += 1;
      if (bits & IN_UP) my -= 1;
      if (bits & IN_DOWN) my += 1;
      const mlen = Math.hypot(mx, my);
      if (mlen > 0) {
        mx /= mlen;
        my /= mlen;
      }

      if (!p.downed && (bits & IN_DASH) && p.dashCd <= 0 && mlen > 0) {
        p.dashCd = Math.max(1.15, 2.5 - p.perkSpeed * 0.08);
        p.dashTime = 0.16;
        p.dashDx = mx;
        p.dashDy = my;
        p.invuln = Math.max(p.invuln, 0.24);
      }

      const speedMul = 1 + Math.min(0.6, p.perkSpeed * 0.045);
      const baseSpeed = p.downed ? 76 : 220 * speedMul;
      if (p.dashTime > 0) {
        p.dashTime = Math.max(0, p.dashTime - dt);
        p.vx = p.dashDx * (550 * Math.min(1.28, speedMul));
        p.vy = p.dashDy * (550 * Math.min(1.28, speedMul));
      } else {
        p.vx = mx * baseSpeed;
        p.vy = my * baseSpeed;
      }

      p.x = clamp(p.x + p.vx * dt, 36, W - 36);
      p.y = clamp(p.y + p.vy * dt, 36, H - 36);

      for (const w of this.layout.walls) {
        const res = circleRectResolve(p.x, p.y, PLAYER_RADIUS, w.x, w.y, w.w, w.h);
        p.x = res.x;
        p.y = res.y;
      }

      if (!p.downed && (bits & IN_GRENADE) && p.frags > 0 && p.fragCd <= 0 && this.grenades.length < MAX_GRENADES) {
        p.frags -= 1;
        p.fragCd = 0.65;
        const dx = p.input.aimX - p.x;
        const dy = p.input.aimY - p.y;
        const rawDist = Math.hypot(dx, dy);
        const throwDist = clamp(rawDist, 75, 460);
        const ang = rawDist > 2 ? Math.atan2(dy, dx) : p.aim;
        const tx = clamp(p.x + Math.cos(ang) * throwDist, 30, W - 30);
        const ty = clamp(p.y + Math.sin(ang) * throwDist, 30, H - 30);
        this.grenades.push({
          id: this.nextEntityId++,
          ownerId: p.id,
          sx: p.x,
          sy: p.y,
          tx,
          ty,
          x: p.x,
          y: p.y,
          t: 0,
          flightDur: 0.42,
          fuseDur: 0.72
        });
        this.pushFx({ t: 'sfx', k: 'grenade' });
      }

      if (!p.downed && (bits & IN_MINE) && p.mines > 0 && p.mineCd <= 0 && this.mines.length < MAX_PLACED_MINES) {
        p.mines -= 1;
        p.mineCd = 0.55;
        this.mines.push({
          id: this.nextEntityId++,
          ownerId: p.id,
          x: p.x,
          y: p.y,
          armTimer: 0.45
        });
        this.pushFx({ t: 'sfx', k: 'repair' });
        this.pushFx({ t: 'text', x: p.x, y: p.y - 24, txt: 'MINE ARMED', c: '#38BDF8' });
      }

      const weapDef = WEAPON_DEFS[p.weap];
      const weapLvl = p.lvls[p.weap] || 1;
      const maxMag = getWeaponMagSize(p.weap, weapLvl);
      const reloadMul = Math.max(0.32, Math.pow(0.92, p.perkSpeed));
      const reloadSec = weapDef.reloadSec * reloadMul;

      if (p.reloadTimer > 0) {
        p.reloadTimer -= dt;
        if (p.reloadTimer <= 0) {
          p.reloadTimer = 0;
          const needed = maxMag - p.magMap[p.weap];
          if (weapDef.maxReserve < 0) {
            p.magMap[p.weap] = maxMag;
          } else {
            const take = Math.min(needed, p.reserveMap[p.weap]);
            p.magMap[p.weap] += take;
            p.reserveMap[p.weap] -= take;
          }
        }
      } else if (
        (bits & IN_RELOAD) &&
        p.magMap[p.weap] < maxMag &&
        (weapDef.maxReserve < 0 || p.reserveMap[p.weap] > 0)
      ) {
        p.reloadDur = reloadSec;
        p.reloadTimer = reloadSec;
        this.pushFx({ t: 'sfx', k: 'reload' });
      }

      if ((bits & IN_FIRE) && p.fireCd <= 0 && p.reloadTimer <= 0) {
        if (p.magMap[p.weap] > 0) {
          this.firePlayerWeapon(p);
        } else if (weapDef.maxReserve < 0 || p.reserveMap[p.weap] > 0) {
          p.reloadDur = reloadSec;
          p.reloadTimer = reloadSec;
          this.pushFx({ t: 'sfx', k: 'reload' });
        }
      }

      if (!p.downed && (bits & IN_INTERACT)) {
        let revivedSomeone = false;
        for (const ally of this.players.values()) {
          if (ally.id === p.id || !ally.downed || ally.dead) continue;
          if (Math.hypot(ally.x - p.x, ally.y - p.y) <= REVIVE_RADIUS) {
            activeReviveTargets.add(ally.id);
            ally.revProg += dt / REVIVE_DURATION;
            revivedSomeone = true;
            if (ally.revProg >= 1) {
              ally.downed = false;
              ally.revProg = 0;
              ally.bleed = BLEEDOUT_SECONDS;
              ally.hp = Math.round(ally.maxHp * 0.7);
              ally.invuln = 2.4;
              p.revives += 1;
              p.cash += 100;
              this.pushFx({ t: 'revive', x: ally.x, y: ally.y });
              this.pushFx({ t: 'sfx', k: 'revive' });
              this.pushFx({ t: 'text', x: ally.x, y: ally.y - 30, txt: 'REVIVED! +$100', c: '#34D399' });
            }
            break;
          }
        }

        let repairedGate = false;
        if (!revivedSomeone) {
          for (const g of this.gates) {
            if (g.hp < g.maxHp && Math.hypot(g.repairX - p.x, g.repairY - p.y) <= 88) {
              g.repairing = true;
              const repairRate = Math.max(60, g.maxHp * 0.22) * dt;
              g.hp = Math.min(g.maxHp, g.hp + repairRate);
              g.repairTickAccum += dt;
              repairedGate = true;
              if (g.repairTickAccum >= 0.45) {
                g.repairTickAccum = 0;
                p.cash += Math.round(14 * (1 + p.perkGreed * 0.15));
                this.pushFx({ t: 'repair', x: g.x + g.w * 0.5, y: g.y + g.h * 0.5 });
                this.pushFx({ t: 'sfx', k: 'repair' });
              }
              break;
            }
          }
        }

        if (!revivedSomeone && !repairedGate && p.interactCd <= 0) {
          if (this.turretsEnabled) {
            for (const t of this.turrets) {
              if (Math.hypot(t.x - p.x, t.y - p.y) <= 72) {
                this.handleAction(p.id, 'deploy_turret', undefined, t.id);
                p.interactCd = 0.45;
                break;
              }
            }
          }
          const medSt = this.layout.stations.find((s) => s.id === 'medammo');
          if (medSt && p.interactCd <= 0 && Math.hypot(medSt.x - p.x, medSt.y - p.y) <= medSt.radius + 22) {
            if (p.hp < p.maxHp * 0.95 && p.cash >= MED_COST) {
              this.handleAction(p.id, 'buy_med');
              p.interactCd = 0.45;
            } else if (p.cash >= AMMO_COST) {
              this.handleAction(p.id, 'buy_ammo');
              p.interactCd = 0.45;
            }
          }
        }
      }
    }

    for (const p of this.players.values()) {
      if (p.downed && !activeReviveTargets.has(p.id) && p.revProg > 0) {
        p.revProg = Math.max(0, p.revProg - dt * 0.4);
      }
    }
  }

  private firePlayerWeapon(p: SimPlayer): void {
    const def = WEAPON_DEFS[p.weap];
    const lvl = p.lvls[p.weap] || 1;
    const instaMul = this.instaKillTimer > 0 ? 4 : 1;
    const critChance = Math.min(0.88, 0.08 + p.perkCrit * 0.04);
    const isCrit = Math.random() < critChance;
    const critMul = isCrit ? 2.2 : 1.0;
    const dmg = Math.round(getWeaponDamage(p.weap, lvl) * instaMul * critMul);
    const shotColor = getTracerColor(p.cos.tracer, def.color);

    p.magMap[p.weap] -= 1;
    p.fireCd = 1 / getWeaponFireRate(p.weap, lvl);

    const muzzleX = p.x + Math.cos(p.aim) * 24;
    const muzzleY = p.y + Math.sin(p.aim) * 24;
    this.pushFx({ t: 'muzzle', x: muzzleX, y: muzzleY, c: shotColor });
    this.pushFx({ t: 'sfx', k: def.sfx });

    const pierce = getWeaponPierce(p.weap, lvl);
    const pellets = getWeaponPellets(p.weap, lvl);
    const aoeRadius = getWeaponAoeRadius(p.weap, lvl);

    if (def.isBeam) {
      const beamLen = Math.round(980 * Math.max(1, this.layout.scale * 0.92));
      const ex = muzzleX + Math.cos(p.aim) * beamLen;
      const ey = muzzleY + Math.sin(p.aim) * beamLen;
      this.pushFx({ t: 'rail', x: muzzleX, y: muzzleY, x2: ex, y2: ey, c: shotColor });

      const dx = Math.cos(p.aim);
      const dy = Math.sin(p.aim);
      let hits = 0;
      const targets: SimZombie[] = [];
      for (let i = 0; i < this.zombies.length; i++) {
        const z = this.zombies[i];
        const rx = z.x - muzzleX;
        const ry = z.y - muzzleY;
        const proj = rx * dx + ry * dy;
        if (proj < 0 || proj > beamLen) continue;
        const perp = Math.abs(rx * -dy + ry * dx);
        if (perp <= z.r + 14) {
          targets.push(z);
        }
      }
      for (const z of targets) {
        if (z.hp <= 0.5) continue;
        this.damageZombie(z, dmg, p.id, dx * def.knockback, dy * def.knockback, 0, isCrit);
        hits++;
        if (hits >= pierce) break;
      }
      return;
    }

    for (let i = 0; i < pellets; i++) {
      if (this.projs.length >= MAX_PROJECTILES) break;
      const spread = (Math.random() - 0.5) * def.spreadRad;
      const ang = p.aim + spread;
      this.projs.push({
        id: this.nextEntityId++,
        ownerId: p.id,
        fromZombie: false,
        elevated: false,
        kind: p.weap === 'shotgun' ? 'pellet' : p.weap === 'plasma' ? 'plasma' : 'bullet',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(ang) * def.projSpeed,
        vy: Math.sin(ang) * def.projSpeed,
        damage: dmg,
        knockback: def.knockback,
        pierceLeft: pierce,
        burnDps: def.burnDps > 0 ? Math.round(def.burnDps * Math.pow(1.22, lvl - 1)) : 0,
        aoeRadius,
        life: (p.weap === 'plasma' ? 0.6 : p.weap === 'shotgun' ? 0.56 : 1.1) * Math.max(1, this.layout.scale * 0.88),
        color: shotColor,
        isCrit,
        hitIds: new Set<number>()
      });
    }
  }

  private rebuildSpatialGrid(): void {
    const total = this.gridBuckets.length;
    for (let i = 0; i < total; i++) {
      this.gridBuckets[i].length = 0;
    }
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      const cx = clamp(Math.floor(z.x / GRID_CELL), 0, this.gridCols - 1);
      const cy = clamp(Math.floor(z.y / GRID_CELL), 0, this.gridRows - 1);
      this.gridBuckets[cy * this.gridCols + cx].push(z);
    }
  }

  private computeZombieGoal(z: SimZombie, targetP: SimPlayer | null): { x: number; y: number } {
    const L = this.layout;
    const padIn = L.wallThick * 0.5 + z.r + 4;
    const insideCompound =
      z.x > L.compoundLeft + padIn &&
      z.x < L.compoundRight - padIn &&
      z.y > L.compoundTop + padIn &&
      z.y < L.compoundBottom - padIn;

    const targetInside =
      !targetP ||
      (targetP.x > L.compoundLeft + 10 &&
        targetP.x < L.compoundRight - 10 &&
        targetP.y > L.compoundTop + 10 &&
        targetP.y < L.compoundBottom - 10);

    if (insideCompound) {
      if (targetP && targetInside) {
        return { x: targetP.x, y: targetP.y };
      }
      let exitGate = this.gates[0];
      let bestScore = Infinity;
      for (const g of this.gates) {
        const d = Math.hypot(g.entryX - z.x, g.entryY - z.y);
        const score = g.hp <= 0 ? d * 0.45 : d;
        if (score < bestScore) {
          bestScore = score;
          exitGate = g;
        }
      }
      const aligned = exitGate.horizontal
        ? Math.abs(z.x - exitGate.entryX) <= L.gateHalfSpan - z.r - 10
        : Math.abs(z.y - exitGate.entryY) <= L.gateHalfSpan - z.r - 10;
      if (!aligned) return { x: exitGate.entryX, y: exitGate.entryY };
      return { x: exitGate.approachX, y: exitGate.approachY };
    }

    if (targetP && !targetInside && !segmentHitsWall(z.x, z.y, targetP.x, targetP.y, L.walls)) {
      return { x: targetP.x, y: targetP.y };
    }

    const isLeft = z.x < L.compoundLeft - L.wallThick * 0.5;
    const isRight = z.x > L.compoundRight + L.wallThick * 0.5;
    const isTop = z.y < L.compoundTop - L.wallThick * 0.5;
    const isBottom = z.y > L.compoundBottom + L.wallThick * 0.5;

    let bestGate = this.gates[0];
    let bestScore = Infinity;
    for (const g of this.gates) {
      const gx = g.x + g.w * 0.5;
      const gy = g.y + g.h * 0.5;
      const d = Math.hypot(gx - z.x, gy - z.y);
      const sameSide =
        (g.id === 'north' && isTop) ||
        (g.id === 'south' && isBottom) ||
        (g.id === 'west' && isLeft) ||
        (g.id === 'east' && isRight);
      let score = d;
      if (g.hp <= 0) score *= 0.62;
      if (!sameSide) score += 160;
      if (score < bestScore) {
        bestScore = score;
        bestGate = g;
      }
    }

    const inDoorCorridor = bestGate.horizontal
      ? Math.abs(z.x - bestGate.entryX) <= L.gateHalfSpan - z.r - 8 &&
        Math.abs(z.y - (bestGate.y + bestGate.h * 0.5)) <= 76
      : Math.abs(z.y - bestGate.entryY) <= L.gateHalfSpan - z.r - 8 &&
        Math.abs(z.x - (bestGate.x + bestGate.w * 0.5)) <= 76;

    if (inDoorCorridor) {
      return { x: bestGate.entryX, y: bestGate.entryY };
    }

    if (bestGate.id === 'north' && !isTop) {
      return z.x < L.arenaW * 0.5 ? L.outerCorners.nw : L.outerCorners.ne;
    }
    if (bestGate.id === 'south' && !isBottom) {
      return z.x < L.arenaW * 0.5 ? L.outerCorners.sw : L.outerCorners.se;
    }
    if (bestGate.id === 'west' && !isLeft) {
      return z.y < L.arenaH * 0.5 ? L.outerCorners.nw : L.outerCorners.sw;
    }
    if (bestGate.id === 'east' && !isRight) {
      return z.y < L.arenaH * 0.5 ? L.outerCorners.ne : L.outerCorners.se;
    }

    const alignedWithOpening = bestGate.horizontal
      ? Math.abs(z.x - bestGate.entryX) <= L.gateHalfSpan - z.r - 12
      : Math.abs(z.y - bestGate.entryY) <= L.gateHalfSpan - z.r - 12;

    if (!alignedWithOpening) {
      return { x: bestGate.approachX, y: bestGate.approachY };
    }
    return { x: bestGate.entryX, y: bestGate.entryY };
  }

  private updateZombies(dt: number): void {
    const alivePlayers = Array.from(this.players.values()).filter((p) => !p.dead && !p.disconnected);
    const L = this.layout;

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      if (i >= this.zombies.length) continue;
      const z = this.zombies[i];

      // Ironclad 0-HP guard right at the top of each zombie update
      if (!Number.isFinite(z.hp) || z.hp <= 0.5) {
        z.hp = 0;
        this.killZombie(z, z.burnOwnerId || '');
        continue;
      }

      z.hitGateThisTick = false;

      if (z.flashTimer > 0) z.flashTimer = Math.max(0, z.flashTimer - dt);

      if (z.burnTimer > 0) {
        z.burnTimer -= dt;
        z.hp -= z.burnDps * dt;
        if (z.hp <= 0.5) {
          z.hp = 0;
          this.killZombie(z, z.burnOwnerId);
          continue;
        }
      }

      if (z.atkCd > 0) z.atkCd -= dt;
      if (z.slamCd > 0) z.slamCd -= dt;

      if (z.k === 'juggernaut' && z.slamTele > 0) {
        z.slamTele += dt * 1.15;
        z.vx *= 0.85;
        z.vy *= 0.85;
        if (z.slamTele >= 1) {
          z.slamTele = 0;
          z.slamCd = 5.0;
          const slamR = 152;
          this.pushFx({ t: 'slam', x: z.x, y: z.y, r: slamR, c: '#F59E0B' });
          this.pushFx({ t: 'sfx', k: 'slam' });
          for (const p of alivePlayers) {
            if (Math.hypot(p.x - z.x, p.y - z.y) <= slamR) {
              this.damagePlayer(p, 38);
            }
          }
          for (const g of this.gates) {
            if (g.hp > 0 && Math.hypot(g.x + g.w * 0.5 - z.x, g.y + g.h * 0.5 - z.y) <= slamR + 34) {
              g.hp = Math.max(0, g.hp - 95);
              if (g.hp === 0) {
                this.setBanner(`${g.id.toUpperCase()} GATE SMASHED BY JUGGERNAUT!`, 3.0);
                this.pushFx({ t: 'explode', x: g.x + g.w * 0.5, y: g.y + g.h * 0.5, r: 58, c: '#F59E0B' });
              }
            }
          }
        }
        continue;
      }

      let targetP: SimPlayer | null = null;
      let targetDist = Infinity;
      for (const p of alivePlayers) {
        const d = Math.hypot(p.x - z.x, p.y - z.y) * (p.downed ? 1.55 : 1);
        if (d < targetDist) {
          targetDist = d;
          targetP = p;
        }
      }

      const goal = this.computeZombieGoal(z, targetP);
      const dx = goal.x - z.x;
      const dy = goal.y - z.y;
      const dist = Math.hypot(dx, dy) || 1;
      z.a = Math.atan2(dy, dx);

      let spitterHeld = false;
      if (z.k === 'spitter' && targetP) {
        const pDist = Math.hypot(targetP.x - z.x, targetP.y - z.y);
        if (pDist < 370 && pDist > 115 && !segmentHitsWall(z.x, z.y, targetP.x, targetP.y, L.walls)) {
          spitterHeld = true;
          z.vx *= 0.85;
          z.vy *= 0.85;
          z.a = Math.atan2(targetP.y - z.y, targetP.x - z.x);
          if (z.atkCd <= 0 && this.projs.length < MAX_PROJECTILES) {
            z.atkCd = 2.3;
            this.projs.push({
              id: this.nextEntityId++,
              ownerId: '',
              fromZombie: true,
              elevated: false,
              kind: 'acid',
              x: z.x + Math.cos(z.a) * 18,
              y: z.y + Math.sin(z.a) * 18,
              vx: Math.cos(z.a) * 340,
              vy: Math.sin(z.a) * 340,
              damage: z.damage,
              knockback: 0,
              pierceLeft: 0,
              burnDps: 0,
              aoeRadius: 48,
              life: 1.5,
              color: '#A3E635',
              isCrit: false,
              hitIds: new Set<number>()
            });
            this.pushFx({ t: 'sfx', k: 'spit' });
          }
        }
      }

      if (!spitterHeld) {
        if (z.unstuckTimer > 0) {
          z.unstuckTimer = Math.max(0, z.unstuckTimer - dt);
          z.vx = Math.cos(z.unstuckAng) * z.speed * 1.1;
          z.vy = Math.sin(z.unstuckAng) * z.speed * 1.1;
        } else {
          const spd = z.k === 'charger' && dist < 290 ? z.speed * 1.22 : z.speed;
          z.vx = (dx / dist) * spd;
          z.vy = (dy / dist) * spd;
        }
      }

      const cx = clamp(Math.floor(z.x / GRID_CELL), 0, this.gridCols - 1);
      const cy = clamp(Math.floor(z.y / GRID_CELL), 0, this.gridRows - 1);
      let sepX = 0;
      let sepY = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = cy + oy;
        if (ny < 0 || ny >= this.gridRows) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = cx + ox;
          if (nx < 0 || nx >= this.gridCols) continue;
          const bucket = this.gridBuckets[ny * this.gridCols + nx];
          for (let b = 0; b < bucket.length; b++) {
            const other = bucket[b];
            if (other.id === z.id) continue;
            const sdx = z.x - other.x;
            const sdy = z.y - other.y;
            const minSep = z.r + other.r;
            const dSq = sdx * sdx + sdy * sdy;
            if (dSq > 0.01 && dSq < minSep * minSep) {
              const d = Math.sqrt(dSq);
              const f = (minSep - d) / minSep;
              sepX += (sdx / d) * f * 115;
              sepY += (sdy / d) * f * 115;
            }
          }
        }
      }

      z.x = clamp(z.x + (z.vx + sepX) * dt, 20, L.arenaW - 20);
      z.y = clamp(z.y + (z.vy + sepY) * dt, 20, L.arenaH - 20);

      let hitWall = false;
      for (const w of L.walls) {
        const res = circleRectResolve(z.x, z.y, z.r, w.x, w.y, w.w, w.h);
        if (res.hit) {
          z.x = res.x;
          z.y = res.y;
          hitWall = true;
        }
      }

      let diedOnThorns = false;
      for (const g of this.gates) {
        if (g.hp <= 0) continue;
        const res = circleRectResolve(z.x, z.y, z.r, g.x, g.y, g.w, g.h);
        if (res.hit) {
          z.x = res.x;
          z.y = res.y;
          z.hitGateThisTick = true;
          if (z.atkCd <= 0) {
            z.atkCd = z.k === 'charger' ? 0.55 : 0.82;
            const gateDmg =
              z.k === 'charger' ? z.damage * 1.9 : z.k === 'juggernaut' ? z.damage * 1.7 : z.damage * 1.15;
            g.hp = Math.max(0, g.hp - gateDmg);
            this.pushFx({ t: 'hit', x: z.x, y: z.y, c: '#F59E0B' });
            if (g.hp === 0) {
              this.setBanner(`${g.id.toUpperCase()} GATE BREACHED!`, 2.8);
              this.pushFx({ t: 'explode', x: g.x + g.w * 0.5, y: g.y + g.h * 0.5, r: 54, c: '#F59E0B' });
            }
            // Tier 3+ Plasma/Aegis/Quantum barriers reflect electric shock damage back at attackers!
            if (this.gateTier >= 3 && g.hp > 0) {
              const thorns = Math.round(10 * Math.pow(1.25, this.gateTier - 3));
              this.damageZombie(z, thorns, '', 0, 0, 0);
              if (z.hp <= 0.5) {
                diedOnThorns = true;
                break;
              }
            }
          }
        }
      }
      if (diedOnThorns) continue;

      z.checkTimer -= dt;
      if (z.checkTimer <= 0) {
        z.checkTimer = 0.75;
        const moved = Math.hypot(z.x - z.lastCheckX, z.y - z.lastCheckY);
        z.lastCheckX = z.x;
        z.lastCheckY = z.y;
        if (moved < 12 && !z.hitGateThisTick && !spitterHeld && z.slamTele <= 0) {
          const sign = z.id % 2 === 0 ? 1 : -1;
          z.unstuckAng = hitWall
            ? z.a + sign * (Math.PI * 0.55)
            : Math.atan2(L.arenaH * 0.5 - z.y, L.arenaW * 0.5 - z.x);
          z.unstuckTimer = 0.65;
        }
      }

      if (z.k === 'juggernaut' && z.slamCd <= 0 && targetP && Math.hypot(targetP.x - z.x, targetP.y - z.y) < 125) {
        z.slamTele = 0.01;
        continue;
      }

      if (targetP) {
        const pDist = Math.hypot(targetP.x - z.x, targetP.y - z.y);
        if (z.k === 'exploder' && pDist <= z.r + PLAYER_RADIUS + 26) {
          this.detonateExploder(z, '');
          continue;
        }
        if (pDist <= z.r + PLAYER_RADIUS + 7 && z.atkCd <= 0) {
          z.atkCd = z.k === 'runner' ? 0.62 : 0.92;
          this.damagePlayer(targetP, z.damage);
        }
      }
    }
  }

  /**
   * FIXED 0-HP BUG:
   * 1. Splice this exploder out FIRST so recursive chain detonations can never infinite-loop.
   * 2. Route splash damage through damageZombie() instead of raw `other.hp -= 60`,
   *    guaranteeing every zombie reduced to <= 0 HP dies cleanly and awards kill credit!
   */
  private detonateExploder(z: SimZombie, killerId: string): void {
    const idx = this.zombies.indexOf(z);
    if (idx === -1) return;
    this.zombies.splice(idx, 1);
    z.hp = 0;

    const blastR = 118;
    this.pushFx({ t: 'explode', x: z.x, y: z.y, r: blastR, c: '#FB923C' });
    this.pushFx({ t: 'sfx', k: 'explode' });
    this.awardKillCredit(z, killerId);

    for (const p of this.players.values()) {
      if (p.dead || p.disconnected) continue;
      const d = Math.hypot(p.x - z.x, p.y - z.y);
      if (d <= blastR) {
        this.damagePlayer(p, Math.round(34 * (1 - d / (blastR * 1.3))));
      }
    }
    for (const g of this.gates) {
      if (g.hp > 0 && Math.hypot(g.x + g.w * 0.5 - z.x, g.y + g.h * 0.5 - z.y) <= blastR + 24) {
        g.hp = Math.max(0, g.hp - 65);
      }
    }

    const splashVictims: SimZombie[] = [];
    for (let i = 0; i < this.zombies.length; i++) {
      const other = this.zombies[i];
      if (other.hp > 0.5 && Math.hypot(other.x - z.x, other.y - z.y) <= blastR) {
        splashVictims.push(other);
      }
    }
    for (const other of splashVictims) {
      if (other.hp <= 0.5) continue;
      const d = Math.hypot(other.x - z.x, other.y - z.y) || 1;
      this.damageZombie(
        other,
        65,
        killerId,
        ((other.x - z.x) / d) * 140,
        ((other.y - z.y) / d) * 140,
        0
      );
    }
  }

  private awardKillCredit(z: SimZombie, killerId: string): void {
    const doubleMul = this.doubleCashTimer > 0 ? 2 : 1;
    if (killerId) {
      const p = this.players.get(killerId);
      if (p) {
        p.kills += 1;
        p.combo += 1;
        p.comboTimer = 3.2;
        const comboBonus = p.combo >= 20 ? 1.85 : p.combo >= 10 ? 1.5 : p.combo >= 5 ? 1.25 : 1.0;
        const greedMul = 1 + p.perkGreed * 0.15;
        p.cash += Math.round(z.cash * doubleMul * comboBonus * greedMul);
        if (p.combo === 5 || p.combo === 10 || p.combo === 20 || p.combo === 50) {
          this.pushFx({
            t: 'text',
            x: p.x,
            y: p.y - 36,
            txt: `${p.combo}x STREAK!`,
            c: '#F59E0B'
          });
        }
      }
    }

    if (this.pickups.length < MAX_PICKUPS) {
      const dropChance = z.k === 'juggernaut' ? 1.0 : z.k === 'charger' ? 0.24 : 0.11;
      if (Math.random() < dropChance) {
        const roll = Math.random();
        const kind: PickupKind =
          z.k === 'juggernaut'
            ? roll < 0.5
              ? 'max_ammo'
              : 'double_cash'
            : roll < 0.28
              ? 'medkit'
              : roll < 0.54
                ? 'double_cash'
                : roll < 0.78
                  ? 'max_ammo'
                  : roll < 0.93
                    ? 'insta_kill'
                    : 'nuke';
        this.pickups.push({
          id: this.nextEntityId++,
          k: kind,
          x: clamp(z.x, 70, this.layout.arenaW - 70),
          y: clamp(z.y, 70, this.layout.arenaH - 70),
          t: 18.0
        });
      }
    }
  }

  private damagePlayer(p: SimPlayer, amount: number): void {
    if (p.dead || p.disconnected || p.invuln > 0) return;
    if (p.downed) {
      p.bleed = Math.max(0, p.bleed - amount * 0.14);
      return;
    }
    p.hp = Math.max(0, p.hp - amount);
    p.invuln = 0.25;
    this.pushFx({ t: 'sfx', k: 'hurt' });
    this.pushFx({ t: 'hit', x: p.x, y: p.y, c: '#F87171' });

    if (p.hp <= 0) {
      p.downed = true;
      p.bleed = BLEEDOUT_SECONDS;
      p.revProg = 0;
      p.weap = 'pistol';
      this.pushFx({ t: 'sfx', k: 'down' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 26, txt: `${p.name} DOWNED! HOLD [E]`, c: '#F87171' });
    }
  }

  private damageZombie(
    z: SimZombie,
    damage: number,
    ownerId: string,
    kbX: number,
    kbY: number,
    burnDps: number,
    isCrit = false
  ): void {
    if (z.hp <= 0.5) {
      z.hp = 0;
      this.killZombie(z, ownerId);
      return;
    }
    z.hp -= damage;
    z.flashTimer = 0.09;
    const kbMul = z.k === 'juggernaut' ? 0.1 : z.k === 'charger' ? 0.35 : 1;
    z.x = clamp(z.x + kbX * 0.08 * kbMul, 20, this.layout.arenaW - 20);
    z.y = clamp(z.y + kbY * 0.08 * kbMul, 20, this.layout.arenaH - 20);

    if (burnDps > 0) {
      z.burnTimer = 3.0;
      z.burnDps = Math.max(z.burnDps, burnDps);
      z.burnOwnerId = ownerId;
    }

    this.pushFx({ t: 'hit', x: z.x, y: z.y, c: isCrit ? '#FACC15' : z.k === 'juggernaut' ? '#F59E0B' : '#34D399' });
    if (isCrit) {
      this.pushFx({ t: 'text', x: z.x, y: z.y - z.r - 8, txt: `CRIT ${damage}!`, c: '#FACC15' });
    }

    if (z.hp <= 0.5) {
      z.hp = 0;
      this.killZombie(z, ownerId);
    } else {
      this.pushFx({ t: 'sfx', k: 'hit' });
    }
  }

  private killZombie(z: SimZombie, killerId: string): void {
    if (z.k === 'exploder') {
      this.detonateExploder(z, killerId);
      return;
    }
    const idx = this.zombies.indexOf(z);
    if (idx === -1) return;
    this.zombies.splice(idx, 1);
    z.hp = 0;

    this.pushFx({ t: 'sfx', k: 'kill' });
    this.pushFx({
      t: 'explode',
      x: z.x,
      y: z.y,
      r: z.k === 'juggernaut' ? 76 : 24,
      c: z.k === 'juggernaut' ? '#F59E0B' : '#EF4444'
    });

    this.awardKillCredit(z, killerId);

    if (z.k === 'juggernaut') {
      const squadBonus = this.doubleCashTimer > 0 ? 320 : 160;
      for (const p of this.players.values()) {
        if (!p.dead) {
          p.cash += Math.round(squadBonus * (1 + p.perkGreed * 0.15));
        }
      }
      this.pushFx({ t: 'text', x: z.x, y: z.y - 34, txt: `JUGGERNAUT DOWN! +$${squadBonus} SQUAD`, c: '#F59E0B' });
    }
  }

  /**
   * Elevated Watchtower Turrets (Tier 1 -> Tier 20, shoot OVER compound walls!):
   * Respects squad TurretTargetMode ('nearest' | 'strongest' | 'weakest').
   */
  private updateTurrets(dt: number): void {
    if (!this.turretsEnabled) return;
    const instaMul = this.instaKillTimer > 0 ? 3 : 1;

    for (const t of this.turrets) {
      if (t.lockTimer > 0) t.lockTimer = Math.max(0, t.lockTimer - dt);
      if (t.level <= 0 || t.ammo <= 0) continue;
      if (t.fireCd > 0) {
        t.fireCd -= dt;
        continue;
      }

      const range = Math.round(470 * Math.max(1, this.layout.scale * 0.92) + (t.level - 1) * 32);
      let bestZ: SimZombie | null = null;
      let bestScore = Infinity;

      for (let i = 0; i < this.zombies.length; i++) {
        const z = this.zombies[i];
        if (z.hp <= 0.5) continue;
        const d = Math.hypot(z.x - t.x, z.y - t.y);
        if (d > range) continue;

        let score = d;
        if (this.turretTargetMode === 'strongest') {
          score = -z.hp + d * 0.05;
        } else if (this.turretTargetMode === 'weakest') {
          score = z.hp + d * 0.05;
        } else {
          const prio = z.k === 'exploder' ? 0.72 : z.k === 'charger' ? 0.8 : z.k === 'juggernaut' ? 0.85 : 1.0;
          score = d * prio;
        }
        if (score < bestScore) {
          bestScore = score;
          bestZ = z;
        }
      }
      if (!bestZ) continue;

      const dist = Math.hypot(bestZ.x - t.x, bestZ.y - t.y);
      const isMortar = t.level >= 3;
      const projSpd = isMortar ? 1040 : 1260;
      const leadT = Math.min(0.22, dist / projSpd);
      const aimX = bestZ.x + bestZ.vx * leadT;
      const aimY = bestZ.y + bestZ.vy * leadT;

      t.aim = Math.atan2(aimY - t.y, aimX - t.x);
      t.tx = Math.round(bestZ.x);
      t.ty = Math.round(bestZ.y);
      t.lockTimer = 0.45;
      t.fireCd = Math.max(0.085, 0.24 - (t.level - 1) * 0.0085);
      t.ammo = Math.max(0, t.ammo - 1);

      const dmg = Math.round(24 * Math.pow(1.25, t.level - 1) * instaMul);
      const pierce = t.level >= 2 ? 1 + Math.floor(t.level / 3) : 0;
      const aoe = isMortar ? Math.min(130, 58 + (t.level - 2) * 5) : 0;
      const burn = isMortar ? Math.round(18 * Math.pow(1.2, t.level - 3)) : 0;
      const col =
        t.level >= 15
          ? '#FACC15'
          : t.level >= 10
            ? '#FB7185'
            : t.level >= 6
              ? '#C084FC'
              : t.level >= 3
                ? '#F59E0B'
                : t.level === 2
                  ? '#34D399'
                  : '#38BDF8';

      // Twin-volley bursts unlock at Mk 10+!
      const shots = t.level >= 10 ? 2 : 1;
      for (let s = 0; s < shots; s++) {
        if (this.projs.length >= MAX_PROJECTILES) break;
        const spread = shots > 1 ? (s === 0 ? -0.05 : 0.05) : 0;
        const ang = t.aim + spread;
        const mx = t.x + Math.cos(ang) * 24;
        const my = t.y + Math.sin(ang) * 24;
        this.projs.push({
          id: this.nextEntityId++,
          ownerId: t.ownerId,
          fromZombie: false,
          elevated: true, // Always shoots OVER walls!
          kind: isMortar ? 'turret_rocket' : 'turret',
          x: mx,
          y: my,
          vx: Math.cos(ang) * projSpd,
          vy: Math.sin(ang) * projSpd,
          damage: dmg,
          knockback: isMortar ? 95 : 42,
          pierceLeft: pierce,
          burnDps: burn,
          aoeRadius: aoe,
          life: 0.9 * Math.max(1, this.layout.scale * 0.92),
          color: col,
          isCrit: false,
          hitIds: new Set<number>()
        });
      }
      this.pushFx({ t: 'muzzle', x: t.x + Math.cos(t.aim) * 24, y: t.y + Math.sin(t.aim) * 24, c: col });
      this.pushFx({ t: 'sfx', k: 'turret' });
    }
  }

  private updateProjectiles(dt: number): void {
    const W = this.layout.arenaW;
    const H = this.layout.arenaH;

    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      if (pr.life <= 0 || pr.x < 0 || pr.x > W || pr.y < 0 || pr.y > H) {
        if (pr.fromZombie && pr.kind === 'acid') {
          this.spawnAcidPool(pr.x, pr.y);
        }
        this.projs.splice(i, 1);
        continue;
      }

      if (!pr.elevated) {
        let hitWall = false;
        for (const w of this.layout.walls) {
          if (pr.x >= w.x && pr.x <= w.x + w.w && pr.y >= w.y && pr.y <= w.y + w.h) {
            hitWall = true;
            break;
          }
        }
        if (hitWall) {
          this.pushFx({ t: 'hit', x: pr.x, y: pr.y, c: '#CBD5E1' });
          this.projs.splice(i, 1);
          continue;
        }
      }

      if (pr.fromZombie) {
        let hitPlayer = false;
        for (const p of this.players.values()) {
          if (p.dead || p.disconnected) continue;
          if (Math.hypot(p.x - pr.x, p.y - pr.y) <= PLAYER_RADIUS + 8) {
            this.damagePlayer(p, pr.damage);
            this.spawnAcidPool(pr.x, pr.y);
            hitPlayer = true;
            break;
          }
        }
        if (hitPlayer) {
          this.projs.splice(i, 1);
        }
        continue;
      }

      const cx = clamp(Math.floor(pr.x / GRID_CELL), 0, this.gridCols - 1);
      const cy = clamp(Math.floor(pr.y / GRID_CELL), 0, this.gridRows - 1);
      let consumed = false;

      for (let oy = -1; oy <= 1 && !consumed; oy++) {
        const ny = cy + oy;
        if (ny < 0 || ny >= this.gridRows) continue;
        for (let ox = -1; ox <= 1 && !consumed; ox++) {
          const nx = cx + ox;
          if (nx < 0 || nx >= this.gridCols) continue;
          const bucket = this.gridBuckets[ny * this.gridCols + nx];
          for (let b = 0; b < bucket.length; b++) {
            const z = bucket[b];
            if (z.hp <= 0.5 || pr.hitIds.has(z.id)) continue;
            const hitR = z.r + (pr.kind === 'plasma' || pr.kind === 'turret_rocket' ? 14 : 7);
            if (Math.hypot(z.x - pr.x, z.y - pr.y) <= hitR) {
              pr.hitIds.add(z.id);
              const spd = Math.hypot(pr.vx, pr.vy) || 1;
              this.damageZombie(
                z,
                pr.damage,
                pr.ownerId,
                (pr.vx / spd) * pr.knockback,
                (pr.vy / spd) * pr.knockback,
                pr.burnDps,
                pr.isCrit
              );

              if (pr.aoeRadius > 0) {
                this.pushFx({
                  t: pr.kind === 'turret_rocket' ? 'explode' : 'burn',
                  x: pr.x,
                  y: pr.y,
                  r: pr.aoeRadius,
                  c: pr.kind === 'turret_rocket' ? pr.color : '#FB7185'
                });
                const splashTargets: SimZombie[] = [];
                for (let k = 0; k < this.zombies.length; k++) {
                  const oz = this.zombies[k];
                  if (oz.id !== z.id && oz.hp > 0.5 && Math.hypot(oz.x - pr.x, oz.y - pr.y) <= pr.aoeRadius) {
                    splashTargets.push(oz);
                  }
                }
                for (const oz of splashTargets) {
                  this.damageZombie(oz, Math.round(pr.damage * 0.6), pr.ownerId, 0, 0, pr.burnDps);
                }
              }

              if (pr.pierceLeft > 0) {
                pr.pierceLeft -= 1;
              } else {
                consumed = true;
                break;
              }
            }
          }
        }
      }

      if (consumed) {
        this.projs.splice(i, 1);
      }
    }
  }

  private updateGrenades(dt: number): void {
    const instaMul = this.instaKillTimer > 0 ? 3 : 1;
    const waveScale = 1 + (this.wave - 1) * 0.14;
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt;
      if (g.t < 0) continue;
      const flyFrac = Math.min(1, g.t / g.flightDur);
      g.x = g.sx + (g.tx - g.sx) * flyFrac;
      g.y = g.sy + (g.ty - g.sy) * flyFrac;

      if (g.t >= g.fuseDur) {
        const blastR = 146;
        this.pushFx({ t: 'explode', x: g.x, y: g.y, r: blastR, c: '#FF6B2B' });
        this.pushFx({ t: 'sfx', k: 'explode' });

        const victims: SimZombie[] = [];
        for (let k = 0; k < this.zombies.length; k++) {
          const z = this.zombies[k];
          if (z.hp > 0.5 && Math.hypot(z.x - g.x, z.y - g.y) <= blastR + z.r) {
            victims.push(z);
          }
        }
        for (const z of victims) {
          const d = Math.hypot(z.x - g.x, z.y - g.y) || 1;
          const falloff = Math.max(0.45, 1 - d / (blastR * 1.45));
          const dmg = Math.round(230 * waveScale * falloff * instaMul);
          this.damageZombie(z, dmg, g.ownerId, ((z.x - g.x) / d) * 240, ((z.y - g.y) / d) * 240, 22);
        }

        this.grenades.splice(i, 1);
      }
    }
  }

  private updateMines(dt: number): void {
    const instaMul = this.instaKillTimer > 0 ? 3 : 1;
    const waveScale = 1 + (this.wave - 1) * 0.14;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (m.armTimer > 0) {
        m.armTimer = Math.max(0, m.armTimer - dt);
        continue;
      }

      let triggered = false;
      for (let k = 0; k < this.zombies.length; k++) {
        const z = this.zombies[k];
        if (z.hp > 0.5 && Math.hypot(z.x - m.x, z.y - m.y) <= z.r + 24) {
          triggered = true;
          break;
        }
      }
      if (!triggered) continue;

      const blastR = 132;
      this.pushFx({ t: 'explode', x: m.x, y: m.y, r: blastR, c: '#38BDF8' });
      this.pushFx({ t: 'sfx', k: 'explode' });

      const victims: SimZombie[] = [];
      for (let k = 0; k < this.zombies.length; k++) {
        const z = this.zombies[k];
        if (z.hp > 0.5 && Math.hypot(z.x - m.x, z.y - m.y) <= blastR + z.r) {
          victims.push(z);
        }
      }
      for (const z of victims) {
        const d = Math.hypot(z.x - m.x, z.y - m.y) || 1;
        this.damageZombie(
          z,
          Math.round(260 * waveScale * instaMul),
          m.ownerId,
          ((z.x - m.x) / d) * 220,
          ((z.y - m.y) / d) * 220,
          0
        );
      }
      this.mines.splice(i, 1);
    }
  }

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.t -= dt;
      if (pk.t <= 0) {
        this.pickups.splice(i, 1);
        continue;
      }

      let collector: SimPlayer | null = null;
      for (const p of this.players.values()) {
        if (p.dead || p.downed) continue;
        const magnetR = 120 + p.perkGreed * 22;
        const d = Math.hypot(p.x - pk.x, p.y - pk.y);
        if (d < magnetR && d > 1) {
          pk.x += ((p.x - pk.x) / d) * (240 + p.perkGreed * 15) * dt;
          pk.y += ((p.y - pk.y) / d) * (240 + p.perkGreed * 15) * dt;
        }
        if (d <= PLAYER_RADIUS + 20) {
          collector = p;
          break;
        }
      }

      if (!collector) continue;
      this.pickups.splice(i, 1);
      this.applyPickup(pk, collector);
    }
  }

  private applyPickup(pk: SimPickup, collector: SimPlayer): void {
    this.pushFx({ t: 'sfx', k: pk.k === 'nuke' ? 'nuke' : 'pickup' });
    this.pushFx({ t: 'revive', x: pk.x, y: pk.y });

    if (pk.k === 'max_ammo') {
      for (const p of this.players.values()) {
        if (p.dead) continue;
        for (const w of p.owned) {
          const lvl = p.lvls[w] || 1;
          p.magMap[w] = getWeaponMagSize(w, lvl);
          const maxRes = getWeaponMaxReserve(w, lvl);
          if (maxRes > 0) p.reserveMap[w] = maxRes;
        }
        p.frags = Math.min(MAX_FRAGS, p.frags + 1);
      }
      this.setBanner('MAX AMMO — FULL SQUAD RESUPPLIED!', 2.8);
      this.pushFx({ t: 'text', x: pk.x, y: pk.y - 24, txt: 'MAX AMMO!', c: '#38BDF8' });
    } else if (pk.k === 'double_cash') {
      this.doubleCashTimer = Math.max(this.doubleCashTimer, 16);
      this.setBanner('2X DOUBLE CASH ACTIVE (16s)!', 2.8);
      this.pushFx({ t: 'text', x: pk.x, y: pk.y - 24, txt: '2X CASH!', c: '#FACC15' });
    } else if (pk.k === 'insta_kill') {
      this.instaKillTimer = Math.max(this.instaKillTimer, 10);
      this.setBanner('INSTA-KILL OVERDRIVE (10s)!', 2.8);
      this.pushFx({ t: 'text', x: pk.x, y: pk.y - 24, txt: 'INSTA-KILL!', c: '#FB7185' });
    } else if (pk.k === 'medkit') {
      const heal = Math.round(collector.maxHp * 0.45);
      collector.hp = Math.min(collector.maxHp, collector.hp + heal);
      this.pushFx({ t: 'text', x: pk.x, y: pk.y - 24, txt: `+${heal} HP`, c: '#34D399' });
    } else if (pk.k === 'nuke') {
      this.pushFx({ t: 'nuke', x: pk.x, y: pk.y, r: Math.round(900 * this.layout.scale), c: '#F59E0B' });
      const survivors: SimZombie[] = [];
      for (const z of this.zombies) {
        if (z.k === 'juggernaut') {
          z.hp = Math.max(1, z.hp - Math.round(z.maxHp * 0.45));
          z.flashTimer = 0.25;
          survivors.push(z);
        } else {
          this.pushFx({ t: 'explode', x: z.x, y: z.y, r: 28, c: '#F59E0B' });
          collector.kills += 1;
        }
      }
      this.zombies = survivors;
      for (const p of this.players.values()) {
        if (!p.dead) p.cash += Math.round(180 * (1 + p.perkGreed * 0.15));
      }
      this.setBanner('TACTICAL AIRSTRIKE — HORDE VAPORIZED (+$180)!', 3.4);
    }
  }

  private spawnAcidPool(x: number, y: number): void {
    if (this.pools.length >= MAX_ACID_POOLS) {
      this.pools.shift();
    }
    this.pools.push({
      id: this.nextEntityId++,
      x: clamp(x, 30, this.layout.arenaW - 30),
      y: clamp(y, 30, this.layout.arenaH - 30),
      r: 42,
      t: 4.5,
      dmgCd: 0.25
    });
  }

  private updateAcidPools(dt: number): void {
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const pool = this.pools[i];
      pool.t -= dt;
      if (pool.t <= 0) {
        this.pools.splice(i, 1);
        continue;
      }
      pool.dmgCd -= dt;
      if (pool.dmgCd <= 0) {
        pool.dmgCd = 0.45;
        for (const p of this.players.values()) {
          if (p.dead || p.downed) continue;
          if (Math.hypot(p.x - pool.x, p.y - pool.y) <= pool.r) {
            this.damagePlayer(p, 7);
          }
        }
      }
    }
  }

  buildSnapshot(flushFx = true): HostSnapshotPacket {
    this.sweepDeadZombies();
    const fx = flushFx ? this.fxQueue.splice(0, this.fxQueue.length) : [];
    return {
      tag: 'lf18',
      type: 'snap',
      epoch: this.epoch,
      seq: ++this.seq,
      mode: this.mode,
      difficulty: this.difficulty,
      turretsEnabled: this.turretsEnabled,
      baseScale: this.baseScale,
      areaLevel: this.areaLevel,
      arenaW: this.layout.arenaW,
      arenaH: this.layout.arenaH,
      turretTargetMode: this.turretTargetMode,
      phase: this.phase,
      wave: this.wave,
      maxWaves: this.maxWaves,
      prepTimer: Math.round(this.prepTimer * 10) / 10,
      extractTimer: Math.round(this.extractTimer * 10) / 10,
      elapsed: Math.round(this.elapsed * 10) / 10,
      zombiesRemaining: this.zombies.length + this.spawnQueue.length,
      gateTier: this.gateTier,
      doubleCashTimer: Math.round(this.doubleCashTimer * 10) / 10,
      instaKillTimer: Math.round(this.instaKillTimer * 10) / 10,
      banner: this.banner,
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        isBot: p.isBot,
        off: p.disconnected ? 1 : undefined,
        x: Math.round(p.x),
        y: Math.round(p.y),
        aim: Math.round(p.aim * 100) / 100,
        hp: Math.round(p.hp),
        maxHp: p.maxHp,
        downed: p.downed,
        dead: p.dead,
        bleed: Math.round(p.bleed * 10) / 10,
        revProg: Math.round(p.revProg * 100) / 100,
        cash: Math.round(p.cash),
        kills: p.kills,
        revives: p.revives,
        combo: p.combo,
        frags: p.frags,
        mines: p.mines,
        perkJugg: p.perkJugg,
        perkSpeed: p.perkSpeed,
        perkCrit: p.perkCrit,
        perkGreed: p.perkGreed,
        cos: { ...p.cos },
        weap: p.weap,
        owned: WEAPON_ORDER.filter((w) => p.owned.has(w)),
        lvls: { ...p.lvls },
        ammo: p.magMap[p.weap],
        mag: getWeaponMagSize(p.weap, p.lvls[p.weap] || 1),
        reserve: p.reserveMap[p.weap],
        reload: p.reloadTimer > 0 ? Math.round((1 - p.reloadTimer / Math.max(0.1, p.reloadDur)) * 100) / 100 : 0,
        dashCd: Math.round(p.dashCd * 10) / 10,
        invuln: Math.round(p.invuln * 10) / 10
      })),
      zombies: this.zombies.map((z) => ({
        id: z.id,
        k: z.k,
        x: Math.round(z.x),
        y: Math.round(z.y),
        a: Math.round(z.a * 10) / 10,
        hp: Math.max(1, Math.ceil(z.hp)),
        mhp: z.maxHp,
        burn: z.burnTimer > 0 ? 1 : 0,
        tele: Math.round(z.slamTele * 100) / 100,
        fl: z.flashTimer > 0 ? 1 : 0
      })),
      gates: this.gates.map((g) => ({
        id: g.id,
        hp: Math.round(g.hp),
        maxHp: g.maxHp,
        tier: this.gateTier,
        repairing: g.repairing
      })),
      turrets: this.turrets.map((t) => ({
        id: t.id,
        level: t.level,
        x: t.x,
        y: t.y,
        aim: Math.round(t.aim * 100) / 100,
        ammo: t.ammo,
        maxAmmo: t.maxAmmo,
        ownerName: t.ownerName,
        tx: t.lockTimer > 0 ? t.tx : undefined,
        ty: t.lockTimer > 0 ? t.ty : undefined
      })),
      projs: this.projs.map((pr) => ({
        id: pr.id,
        x: Math.round(pr.x),
        y: Math.round(pr.y),
        vx: Math.round(pr.vx),
        vy: Math.round(pr.vy),
        kind: pr.kind,
        elev: pr.elevated ? 1 : 0,
        c: pr.color
      })),
      grenades: this.grenades
        .filter((g) => g.t >= 0)
        .map((g) => {
          const flyFrac = Math.min(1, g.t / g.flightDur);
          const arcZ = Math.sin(flyFrac * Math.PI);
          return {
            id: g.id,
            x: Math.round(g.x),
            y: Math.round(g.y),
            z: Math.round(arcZ * 100) / 100,
            fuse: Math.round(Math.min(1, g.t / g.fuseDur) * 100) / 100
          };
        }),
      mines: this.mines.map((m) => ({
        id: m.id,
        x: Math.round(m.x),
        y: Math.round(m.y),
        armed: m.armTimer <= 0 ? 1 : 0
      })),
      pickups: this.pickups.map((pk) => ({
        id: pk.id,
        k: pk.k,
        x: Math.round(pk.x),
        y: Math.round(pk.y),
        t: Math.round(pk.t * 10) / 10
      })),
      pools: this.pools.map((pl) => ({
        id: pl.id,
        x: Math.round(pl.x),
        y: Math.round(pl.y),
        r: pl.r,
        t: Math.round(pl.t * 10) / 10
      })),
      fx
    };
  }
}
