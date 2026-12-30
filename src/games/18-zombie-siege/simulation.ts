import type { LobbyPlayer } from '@shared/types';
import { computeBotDecision } from './ai';
import {
  AMMO_COST,
  ARENA_H,
  ARENA_W,
  COMPOUND_BOTTOM,
  COMPOUND_LEFT,
  COMPOUND_RIGHT,
  COMPOUND_TOP,
  GATE_DEFS,
  IN_DASH,
  IN_DOWN,
  IN_FIRE,
  IN_INTERACT,
  IN_LEFT,
  IN_RELOAD,
  IN_RIGHT,
  IN_UP,
  MED_COST,
  STATIONS,
  TURRET_COSTS,
  TURRET_PADS,
  WALL_RECTS,
  type AcidPoolSnap,
  type DifficultyId,
  type FxEvent,
  type GateId,
  type HostSnapshotPacket,
  type MatchPhase,
  type ModeId,
  type PlayerInput,
  type ProjectileSnap,
  type WeaponId,
  type ZombieKind
} from './types';
import {
  WEAPON_DEFS,
  WEAPON_ORDER,
  getWeaponDamage,
  getWeaponMagSize,
  getWeaponUpgradeCost
} from './weapons';

const PLAYER_RADIUS = 17;
const MAX_ZOMBIES_ALIVE = 135;
const MAX_PROJECTILES = 180;
const MAX_ACID_POOLS = 16;
const BLEEDOUT_SECONDS = 25;
const REVIVE_DURATION = 2.2;
const REVIVE_RADIUS = 76;

// Fast O(N) spatial hash grid for 120+ zombies
const GRID_CELL = 64;
const GRID_COLS = Math.ceil(ARENA_W / GRID_CELL);
const GRID_ROWS = Math.ceil(ARENA_H / GRID_CELL);
const GRID_TOTAL = GRID_COLS * GRID_ROWS;

interface SimPlayer {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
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
  slamTele: number; // 0..1 when telegraphing slam
  slamCd: number;
}

interface SimGate {
  id: GateId;
  x: number;
  y: number;
  w: number;
  h: number;
  repairX: number;
  repairY: number;
  hp: number;
  maxHp: number;
  repairing: boolean;
  repairTickAccum: number;
}

interface SimTurret {
  id: number;
  level: number;
  x: number;
  y: number;
  aim: number;
  ammo: number;
  maxAmmo: number;
  fireCd: number;
  ownerId: string;
  ownerName: string;
}

interface SimProjectile {
  id: number;
  ownerId: string;
  fromZombie: boolean;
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
  hitIds: Set<number>;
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
  startWave: number;
  turretsEnabled: boolean;
  players: LobbyPlayer[];
}

const BOT_NAMES = ['Sgt. Vance', 'Cpl. Reyes', 'Spc. Kovács', 'Lt. Mercer'];
const BOT_COLORS = ['#38BDF8', '#F59E0B', '#A78BFA', '#FB7185'];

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
    // Push out along shortest axis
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
  private initialWave: number;
  private turretsEnabled: boolean;

  private phase: MatchPhase = 'wave_prep';
  private wave = 1;
  private maxWaves = 0;
  private prepTimer = 4.5;
  private extractTimer = 0;
  private elapsed = 0;
  private banner = '';
  private bannerTimer = 0;

  private players = new Map<string, SimPlayer>();
  private extraAiIds: string[] = [];
  private zombies: SimZombie[] = [];
  private gates: SimGate[] = [];
  private turrets: SimTurret[] = [];
  private projs: SimProjectile[] = [];
  private pools: SimAcidPool[] = [];
  private fxQueue: FxEvent[] = [];

  private spawnQueue: ZombieKind[] = [];
  private spawnTimer = 0;
  private nextEntityId = 1;

  // Reusable spatial grid buckets to avoid GC churn
  private gridBuckets: SimZombie[][] = Array.from({ length: GRID_TOTAL }, () => []);

  constructor(cfg: SimConfig) {
    this.mode = cfg.mode;
    this.difficulty = cfg.difficulty;
    this.initialWave = clamp(Math.round(cfg.startWave || 1), 1, 10);
    this.turretsEnabled = cfg.turretsEnabled;
    this.maxWaves = cfg.mode === '10-Wave Extraction' ? 10 : 0;

    this.initEntities(cfg.players);
  }

  getExtraAiCount(): number {
    return this.extraAiIds.length;
  }

  restart(players: LobbyPlayer[]): void {
    this.epoch++;
    this.seq = 0;
    this.zombies = [];
    this.projs = [];
    this.pools = [];
    this.fxQueue = [];
    this.spawnQueue = [];
    this.elapsed = 0;
    this.extractTimer = 0;
    this.initEntities(players);
  }

  private initEntities(lobbyPlayers: LobbyPlayer[]): void {
    this.players.clear();
    this.extraAiIds = [];
    this.wave = this.initialWave;
    this.phase = 'wave_prep';
    this.prepTimer = 4.0;
    this.setBanner(`WAVE ${this.wave} INCOMING — FORTIFY PERIMETER`, 4.0);

    const starterCash = 180 + (this.initialWave - 1) * 180;

    const baseList: Array<{ id: string; name: string; color: string; isBot: boolean }> =
      lobbyPlayers.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.avatarColor || '#34D399',
        isBot: p.isBot
      }));

    // Solo player automatically gets 2 helpful AI squadmates!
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
      this.players.set(p.id, this.createSimPlayer(p.id, p.name, p.color, p.isBot, idx, baseList.length, starterCash));
    });

    const gateHp = this.getGateMaxHp();
    this.gates = GATE_DEFS.map((g) => ({
      id: g.id,
      x: g.x,
      y: g.y,
      w: g.w,
      h: g.h,
      repairX: g.repairX,
      repairY: g.repairY,
      hp: gateHp,
      maxHp: gateHp,
      repairing: false,
      repairTickAccum: 0
    }));

    this.turrets = TURRET_PADS.map((pad) => ({
      id: pad.id,
      level: 0,
      x: pad.x,
      y: pad.y,
      aim: 0,
      ammo: 0,
      maxAmmo: 0,
      fireCd: 0,
      ownerId: '',
      ownerName: ''
    }));
  }

  private getGateMaxHp(): number {
    const diffMul = this.difficulty === 'Nightmare' ? 0.85 : this.difficulty === 'Frenzy' ? 0.95 : 1.0;
    return Math.round(280 * diffMul);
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
      plasma: 1
    };
    const magMap: Record<WeaponId, number> = {
      pistol: WEAPON_DEFS.pistol.magSize,
      shotgun: WEAPON_DEFS.shotgun.magSize,
      rifle: WEAPON_DEFS.rifle.magSize,
      railgun: WEAPON_DEFS.railgun.magSize,
      plasma: WEAPON_DEFS.plasma.magSize
    };
    const reserveMap: Record<WeaponId, number> = {
      pistol: -1,
      shotgun: WEAPON_DEFS.shotgun.maxReserve,
      rifle: WEAPON_DEFS.rifle.maxReserve,
      railgun: WEAPON_DEFS.railgun.maxReserve,
      plasma: WEAPON_DEFS.plasma.maxReserve
    };

    return {
      id,
      name,
      color,
      isBot,
      x: ARENA_W * 0.5 + Math.cos(angle) * rad,
      y: ARENA_H * 0.5 + Math.sin(angle) * rad,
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
      input: { bits: 0, aimAngle: 0, aimX: ARENA_W * 0.5, aimY: ARENA_H * 0.5 }
    };
  }

  syncPlayersRoster(lobbyPlayers: LobbyPlayer[]): void {
    const lobbyIds = new Set(lobbyPlayers.map((p) => p.id));
    // Remove disconnected non-extra players
    for (const [id] of this.players) {
      if (!lobbyIds.has(id) && !this.extraAiIds.includes(id)) {
        this.players.delete(id);
      }
    }
    // Add newly joined players
    const starterCash = 180 + (this.wave - 1) * 140;
    lobbyPlayers.forEach((lp, idx) => {
      if (!this.players.has(lp.id)) {
        this.players.set(
          lp.id,
          this.createSimPlayer(lp.id, lp.name, lp.avatarColor || '#34D399', lp.isBot, idx, lobbyPlayers.length, starterCash)
        );
      }
    });
  }

  setPlayerInput(playerId: string, input: PlayerInput): void {
    const p = this.players.get(playerId);
    if (!p || p.isBot) return;
    p.input = input;
  }

  handleAction(
    playerId: string,
    action: 'switch_weapon' | 'buy_weapon' | 'upgrade_weapon' | 'buy_ammo' | 'buy_med' | 'deploy_turret',
    weaponId?: WeaponId,
    padId?: number
  ): void {
    const p = this.players.get(playerId);
    if (!p || p.dead) return;

    if (action === 'switch_weapon' && weaponId) {
      if (p.downed && weaponId !== 'pistol') return;
      if (p.owned.has(weaponId) && p.weap !== weaponId) {
        p.weap = weaponId;
        p.reloadTimer = 0;
      }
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
      p.reserveMap[weaponId] = def.maxReserve;
      p.weap = weaponId;
      p.reloadTimer = 0;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: `${def.shortName} ACQUIRED!`, c: '#34D399' });
      return;
    }

    if (action === 'upgrade_weapon' && weaponId) {
      if (!p.owned.has(weaponId)) return;
      const curLvl = p.lvls[weaponId] || 1;
      if (curLvl >= 3) return;
      const cost = getWeaponUpgradeCost(weaponId, curLvl);
      if (p.cash < cost) return;
      p.cash -= cost;
      p.lvls[weaponId] = curLvl + 1;
      p.magMap[weaponId] = getWeaponMagSize(weaponId, curLvl + 1);
      const def = WEAPON_DEFS[weaponId];
      if (def.maxReserve > 0) p.reserveMap[weaponId] = def.maxReserve;
      this.pushFx({ t: 'sfx', k: 'buy' });
      this.pushFx({ t: 'text', x: p.x, y: p.y - 28, txt: `${def.shortName} MK ${curLvl + 1}!`, c: '#F59E0B' });
      return;
    }

    if (action === 'buy_ammo') {
      if (p.cash < AMMO_COST) return;
      let refilled = false;
      for (const w of p.owned) {
        const def = WEAPON_DEFS[w];
        const maxMag = getWeaponMagSize(w, p.lvls[w] || 1);
        if (p.magMap[w] < maxMag) {
          p.magMap[w] = maxMag;
          refilled = true;
        }
        if (def.maxReserve > 0 && p.reserveMap[w] < def.maxReserve) {
          p.reserveMap[w] = def.maxReserve;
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

    if (action === 'deploy_turret' && typeof padId === 'number') {
      if (!this.turretsEnabled) return;
      const turret = this.turrets[padId];
      if (!turret) return;
      if (turret.level < 3) {
        const cost = TURRET_COSTS[turret.level];
        if (p.cash < cost) return;
        p.cash -= cost;
        turret.level += 1;
        turret.maxAmmo = 120 + turret.level * 60;
        turret.ammo = turret.maxAmmo;
        turret.ownerId = p.id;
        turret.ownerName = p.name;
        this.pushFx({ t: 'sfx', k: 'buy' });
        this.pushFx({
          t: 'text',
          x: turret.x,
          y: turret.y - 26,
          txt: `TURRET MK ${turret.level}!`,
          c: '#F59E0B'
        });
      } else if (turret.ammo < turret.maxAmmo * 0.7 && p.cash >= AMMO_COST) {
        p.cash -= AMMO_COST;
        turret.ammo = turret.maxAmmo;
        this.pushFx({ t: 'sfx', k: 'reload' });
        this.pushFx({ t: 'text', x: turret.x, y: turret.y - 26, txt: 'TURRET RELOADED', c: '#38BDF8' });
      }
    }
  }

  private setBanner(text: string, dur: number): void {
    this.banner = text;
    this.bannerTimer = dur;
  }

  private pushFx(ev: FxEvent): void {
    if (this.fxQueue.length < 48) {
      this.fxQueue.push(ev);
    }
  }

  private startWave(waveNum: number): void {
    this.wave = waveNum;
    this.phase = 'combat';
    const playerCount = Math.max(1, this.players.size);
    const diffCountMul = this.difficulty === 'Nightmare' ? 1.38 : this.difficulty === 'Frenzy' ? 1.18 : 1.0;

    // Smoothly scales zombie count from 1 to 10 players
    const totalCount = Math.round((12 + waveNum * 7 + (playerCount - 1) * (4 + waveNum * 1.4)) * diffCountMul);
    const queue: ZombieKind[] = [];

    const hasBoss = waveNum % 3 === 0 || (this.maxWaves > 0 && waveNum === this.maxWaves);
    const bossCount = hasBoss ? (waveNum >= 9 && playerCount >= 4 ? 2 : 1) : 0;

    for (let i = 0; i < totalCount; i++) {
      const r = Math.random();
      if (waveNum >= 4 && r < 0.12) {
        queue.push('exploder');
      } else if (waveNum >= 3 && r < 0.27) {
        queue.push('spitter');
      } else if (waveNum >= 2 && r < 0.54) {
        queue.push('runner');
      } else {
        queue.push('walker');
      }
    }

    // Insert Juggernaut Boss(es) partway into the wave
    for (let b = 0; b < bossCount; b++) {
      const idx = Math.min(queue.length, Math.floor(queue.length * 0.35) + b * 6);
      queue.splice(idx, 0, 'juggernaut');
    }

    this.spawnQueue = queue;
    this.spawnTimer = 0.2;
    this.pushFx({ t: 'sfx', k: 'wave' });

    if (hasBoss) {
      this.setBanner(`WAVE ${waveNum} — JUGGERNAUT BOSS DETECTED!`, 4.5);
    } else if (this.maxWaves > 0 && waveNum === this.maxWaves) {
      this.setBanner(`FINAL WAVE ${waveNum} — HOLD FOR EXTRACTION!`, 4.5);
    } else {
      this.setBanner(`WAVE ${waveNum} — ${totalCount + bossCount} HOSTILES`, 3.2);
    }

    // Respawn any fully dead players at wave start
    for (const p of this.players.values()) {
      if (p.dead) {
        p.dead = false;
        p.downed = false;
        p.hp = Math.round(p.maxHp * 0.75);
        p.bleed = BLEEDOUT_SECONDS;
        p.invuln = 2.5;
        p.x = ARENA_W * 0.5 + (Math.random() - 0.5) * 90;
        p.y = ARENA_H * 0.5 + (Math.random() - 0.5) * 90;
      }
    }
  }

  private spawnZombie(kind: ZombieKind): void {
    const playerCount = Math.max(1, this.players.size);
    const diffHpMul = this.difficulty === 'Nightmare' ? 1.4 : this.difficulty === 'Frenzy' ? 1.18 : 1.0;
    const diffSpdMul = this.difficulty === 'Nightmare' ? 1.15 : this.difficulty === 'Frenzy' ? 1.08 : 1.0;
    const waveHpScale = 1 + (this.wave - 1) * 0.16;
    const playerHpScale = 1 + (playerCount - 1) * 0.14;
    const cashMul = this.mode === 'Hardcore Night' ? 1.35 : 1.0;

    // Pick spawn edge around the outer arena perimeter
    const edge = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    if (edge === 0) {
      x = 120 + Math.random() * (ARENA_W - 240);
      y = 24;
    } else if (edge === 1) {
      x = 120 + Math.random() * (ARENA_W - 240);
      y = ARENA_H - 24;
    } else if (edge === 2) {
      x = 24;
      y = 120 + Math.random() * (ARENA_H - 240);
    } else {
      x = ARENA_W - 24;
      y = 120 + Math.random() * (ARENA_H - 240);
    }

    let r = 16;
    let baseHp = 54;
    let speed = 82;
    let damage = 14;
    let cash = 22;

    if (kind === 'runner') {
      r = 14;
      baseHp = 36;
      speed = 148;
      damage = 12;
      cash = 26;
    } else if (kind === 'spitter') {
      r = 15;
      baseHp = 48;
      speed = 92;
      damage = 15;
      cash = 36;
    } else if (kind === 'exploder') {
      r = 18;
      baseHp = 65;
      speed = 104;
      damage = 34;
      cash = 42;
    } else if (kind === 'juggernaut') {
      r = 32;
      baseHp = 680;
      speed = 66;
      damage = 30;
      cash = 280;
    }

    const maxHp = Math.round(baseHp * waveHpScale * diffHpMul * (kind === 'juggernaut' ? playerHpScale * 1.15 : 1 + (playerCount - 1) * 0.06));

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
      speed: speed * diffSpdMul * (1 + Math.min(0.28, (this.wave - 1) * 0.02)),
      damage,
      cash: Math.round(cash * cashMul),
      atkCd: 0.4,
      burnTimer: 0,
      burnDps: 0,
      burnOwnerId: '',
      slamTele: 0,
      slamCd: 3.5
    });
  }

  step(dtRaw: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    if (this.phase === 'victory' || this.phase === 'defeat') return;

    this.elapsed += dt;
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) this.banner = '';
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
        const spawnInterval = Math.max(0.14, 0.72 - this.wave * 0.045 - this.players.size * 0.025);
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
          // Wave cleared!
          const bonus = 80 + this.wave * 25;
          for (const p of this.players.values()) {
            if (!p.dead) p.cash += bonus;
          }
          this.wave += 1;
          this.phase = 'wave_prep';
          this.prepTimer = 6.0;
          this.setBanner(`WAVE CLEARED (+$${bonus}) — NEXT WAVE IN 6s`, 5.5);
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

    // 1. Update AI Bot Decisions
    this.updateBots();

    // 2. Update Players
    this.updatePlayers(dt);

    // 3. Rebuild Spatial Hash Grid for Zombies
    this.rebuildSpatialGrid();

    // 4. Update Zombies
    this.updateZombies(dt);

    // 5. Update Turrets
    this.updateTurrets(dt);

    // 6. Update Projectiles
    this.updateProjectiles(dt);

    // 7. Update Acid Pools
    this.updateAcidPools(dt);

    // 8. Check Squad Wipe (Defeat)
    let anyAlive = false;
    for (const p of this.players.values()) {
      if (!p.downed && !p.dead) {
        anyAlive = true;
        break;
      }
    }
    if (!anyAlive && this.players.size > 0) {
      this.phase = 'defeat';
      this.setBanner(`OVERRUN ON WAVE ${this.wave}`, 10);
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
        this.turretsEnabled,
        this.elapsed
      );
      p.input = dec.input;
      if (dec.switchWeapon) this.handleAction(p.id, 'switch_weapon', dec.switchWeapon);
      if (dec.buyMed) this.handleAction(p.id, 'buy_med');
      if (dec.buyAmmo) this.handleAction(p.id, 'buy_ammo');
      if (dec.buyWeapon) this.handleAction(p.id, 'buy_weapon', dec.buyWeapon);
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

    for (const p of this.players.values()) {
      if (p.dead) continue;

      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - dt);
      if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
      if (p.interactCd > 0) p.interactCd = Math.max(0, p.interactCd - dt);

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

      // Movement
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

      // Tactical dodge roll / sprint burst
      if (!p.downed && (bits & IN_DASH) && p.dashCd <= 0 && mlen > 0) {
        p.dashCd = 2.6;
        p.dashTime = 0.16;
        p.dashDx = mx;
        p.dashDy = my;
        p.invuln = Math.max(p.invuln, 0.22);
      }

      const baseSpeed = p.downed ? 72 : 215;
      if (p.dashTime > 0) {
        p.dashTime = Math.max(0, p.dashTime - dt);
        p.vx = p.dashDx * 540;
        p.vy = p.dashDy * 540;
      } else {
        p.vx = mx * baseSpeed;
        p.vy = my * baseSpeed;
      }

      p.x = clamp(p.x + p.vx * dt, 36, ARENA_W - 36);
      p.y = clamp(p.y + p.vy * dt, 36, ARENA_H - 36);

      // Collide player with solid compound walls (players CAN pass through gates!)
      for (const w of WALL_RECTS) {
        const res = circleRectResolve(p.x, p.y, PLAYER_RADIUS, w.x, w.y, w.w, w.h);
        p.x = res.x;
        p.y = res.y;
      }

      // Reload handling
      const weapDef = WEAPON_DEFS[p.weap];
      const maxMag = getWeaponMagSize(p.weap, p.lvls[p.weap] || 1);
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
        p.reloadDur = weapDef.reloadSec;
        p.reloadTimer = weapDef.reloadSec;
        this.pushFx({ t: 'sfx', k: 'reload' });
      }

      // Firing
      if ((bits & IN_FIRE) && p.fireCd <= 0 && p.reloadTimer <= 0) {
        if (p.magMap[p.weap] > 0) {
          this.firePlayerWeapon(p);
        } else if (weapDef.maxReserve < 0 || p.reserveMap[p.weap] > 0) {
          p.reloadDur = weapDef.reloadSec;
          p.reloadTimer = weapDef.reloadSec;
          this.pushFx({ t: 'sfx', k: 'reload' });
        }
      }

      // Context-sensitive [E] Interact (Revive > Barricade Repair > Turret Pad > Med/Ammo)
      if (!p.downed && (bits & IN_INTERACT)) {
        // 1. Revive nearest downed ally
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
              ally.hp = Math.round(ally.maxHp * 0.65);
              ally.invuln = 2.2;
              p.revives += 1;
              p.cash += 75;
              this.pushFx({ t: 'revive', x: ally.x, y: ally.y });
              this.pushFx({ t: 'sfx', k: 'revive' });
              this.pushFx({ t: 'text', x: ally.x, y: ally.y - 30, txt: 'REVIVED! +$75', c: '#34D399' });
            }
            break;
          }
        }

        // 2. Repair nearest damaged barricade gate
        let repairedGate = false;
        if (!revivedSomeone) {
          for (const g of this.gates) {
            if (g.hp < g.maxHp && Math.hypot(g.repairX - p.x, g.repairY - p.y) <= 84) {
              g.repairing = true;
              g.hp = Math.min(g.maxHp, g.hp + 52 * dt);
              g.repairTickAccum += dt;
              repairedGate = true;
              if (g.repairTickAccum >= 0.45) {
                g.repairTickAccum = 0;
                p.cash += 10;
                this.pushFx({ t: 'repair', x: g.x + g.w * 0.5, y: g.y + g.h * 0.5 });
                this.pushFx({ t: 'sfx', k: 'repair' });
              }
              break;
            }
          }
        }

        // 3. Turret Pad deploy / upgrade (with cooldown so single tap works cleanly)
        if (!revivedSomeone && !repairedGate && p.interactCd <= 0) {
          if (this.turretsEnabled) {
            for (const t of this.turrets) {
              if (Math.hypot(t.x - p.x, t.y - p.y) <= 68) {
                this.handleAction(p.id, 'deploy_turret', undefined, t.id);
                p.interactCd = 0.45;
                break;
              }
            }
          }
          // 4. Med/Ammo station quick use
          const medSt = STATIONS.find((s) => s.id === 'medammo');
          if (medSt && p.interactCd <= 0 && Math.hypot(medSt.x - p.x, medSt.y - p.y) <= medSt.radius + 20) {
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

    // Decay revive progress if nobody is holding E on a downed player
    for (const p of this.players.values()) {
      if (p.downed && !activeReviveTargets.has(p.id) && p.revProg > 0) {
        p.revProg = Math.max(0, p.revProg - dt * 0.4);
      }
    }
  }

  private firePlayerWeapon(p: SimPlayer): void {
    const def = WEAPON_DEFS[p.weap];
    const lvl = p.lvls[p.weap] || 1;
    const dmg = getWeaponDamage(p.weap, lvl);

    p.magMap[p.weap] -= 1;
    p.fireCd = 1 / (def.fireRate * (1 + (lvl - 1) * 0.08));

    const muzzleX = p.x + Math.cos(p.aim) * 24;
    const muzzleY = p.y + Math.sin(p.aim) * 24;
    this.pushFx({ t: 'muzzle', x: muzzleX, y: muzzleY, c: def.color });
    this.pushFx({ t: 'sfx', k: def.sfx });

    if (def.isBeam) {
      // Instant hitscan penetrating railgun beam!
      const beamLen = 920;
      const ex = muzzleX + Math.cos(p.aim) * beamLen;
      const ey = muzzleY + Math.sin(p.aim) * beamLen;
      this.pushFx({ t: 'rail', x: muzzleX, y: muzzleY, x2: ex, y2: ey, c: def.color });

      const dx = Math.cos(p.aim);
      const dy = Math.sin(p.aim);
      let hits = 0;
      for (let i = this.zombies.length - 1; i >= 0; i--) {
        const z = this.zombies[i];
        const rx = z.x - muzzleX;
        const ry = z.y - muzzleY;
        const proj = rx * dx + ry * dy;
        if (proj < 0 || proj > beamLen) continue;
        const perp = Math.abs(rx * -dy + ry * dx);
        if (perp <= z.r + 12) {
          this.damageZombie(z, dmg, p.id, dx * def.knockback, dy * def.knockback, 0);
          hits++;
          if (hits >= def.pierce) break;
        }
      }
      return;
    }

    for (let i = 0; i < def.pellets; i++) {
      if (this.projs.length >= MAX_PROJECTILES) break;
      const spread = (Math.random() - 0.5) * def.spreadRad;
      const ang = p.aim + spread;
      this.projs.push({
        id: this.nextEntityId++,
        ownerId: p.id,
        fromZombie: false,
        kind: p.weap === 'shotgun' ? 'pellet' : p.weap === 'plasma' ? 'plasma' : 'bullet',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(ang) * def.projSpeed,
        vy: Math.sin(ang) * def.projSpeed,
        damage: dmg,
        knockback: def.knockback,
        pierceLeft: def.pierce,
        burnDps: def.burnDps * (1 + (lvl - 1) * 0.25),
        aoeRadius: def.aoeRadius,
        life: p.weap === 'plasma' ? 0.55 : p.weap === 'shotgun' ? 0.52 : 1.05,
        color: def.color,
        hitIds: new Set<number>()
      });
    }
  }

  private rebuildSpatialGrid(): void {
    for (let i = 0; i < GRID_TOTAL; i++) {
      this.gridBuckets[i].length = 0;
    }
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      const cx = clamp(Math.floor(z.x / GRID_CELL), 0, GRID_COLS - 1);
      const cy = clamp(Math.floor(z.y / GRID_CELL), 0, GRID_ROWS - 1);
      this.gridBuckets[cy * GRID_COLS + cx].push(z);
    }
  }

  private updateZombies(dt: number): void {
    const alivePlayers = Array.from(this.players.values()).filter((p) => !p.dead);

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];

      // Burn DoT
      if (z.burnTimer > 0) {
        z.burnTimer -= dt;
        z.hp -= z.burnDps * dt;
        if (z.hp <= 0) {
          this.killZombie(z, z.burnOwnerId);
          continue;
        }
      }

      if (z.atkCd > 0) z.atkCd -= dt;
      if (z.slamCd > 0) z.slamCd -= dt;

      // Juggernaut slam telegraph execution
      if (z.k === 'juggernaut' && z.slamTele > 0) {
        z.slamTele += dt * 1.15;
        z.vx *= 0.85;
        z.vy *= 0.85;
        if (z.slamTele >= 1) {
          z.slamTele = 0;
          z.slamCd = 5.2;
          const slamR = 148;
          this.pushFx({ t: 'slam', x: z.x, y: z.y, r: slamR, c: '#F59E0B' });
          this.pushFx({ t: 'sfx', k: 'slam' });
          for (const p of alivePlayers) {
            const d = Math.hypot(p.x - z.x, p.y - z.y);
            if (d <= slamR) {
              this.damagePlayer(p, 38);
            }
          }
          for (const g of this.gates) {
            if (g.hp > 0 && Math.hypot(g.x + g.w * 0.5 - z.x, g.y + g.h * 0.5 - z.y) <= slamR + 30) {
              g.hp = Math.max(0, g.hp - 85);
            }
          }
        }
        continue;
      }

      // Find target player
      let targetP: SimPlayer | null = null;
      let targetDist = Infinity;
      for (const p of alivePlayers) {
        // Slightly prefer standing players over downed players
        const d = Math.hypot(p.x - z.x, p.y - z.y) * (p.downed ? 1.55 : 1);
        if (d < targetDist) {
          targetDist = d;
          targetP = p;
        }
      }

      let goalX = targetP ? targetP.x : ARENA_W * 0.5;
      let goalY = targetP ? targetP.y : ARENA_H * 0.5;

      // If zombie is outside the compound, route toward nearest gate
      const insideCompound =
        z.x > COMPOUND_LEFT + 8 &&
        z.x < COMPOUND_RIGHT - 8 &&
        z.y > COMPOUND_TOP + 8 &&
        z.y < COMPOUND_BOTTOM - 8;

      if (!insideCompound) {
        let bestGate = this.gates[0];
        let bestScore = Infinity;
        for (const g of this.gates) {
          const gx = g.x + g.w * 0.5;
          const gy = g.y + g.h * 0.5;
          const d = Math.hypot(gx - z.x, gy - z.y);
          // Strongly prefer already breached gates if reasonably close
          const score = g.hp <= 0 ? d * 0.65 : d;
          if (score < bestScore) {
            bestScore = score;
            bestGate = g;
          }
        }
        goalX = bestGate.x + bestGate.w * 0.5;
        goalY = bestGate.y + bestGate.h * 0.5;
      }

      const dx = goalX - z.x;
      const dy = goalY - z.y;
      const dist = Math.hypot(dx, dy) || 1;
      z.a = Math.atan2(dy, dx);

      // Spitter ranged attack
      if (z.k === 'spitter' && targetP) {
        const pDist = Math.hypot(targetP.x - z.x, targetP.y - z.y);
        if (pDist < 360 && pDist > 120) {
          z.vx *= 0.85;
          z.vy *= 0.85;
          if (z.atkCd <= 0 && this.projs.length < MAX_PROJECTILES) {
            z.atkCd = 2.4;
            const ang = Math.atan2(targetP.y - z.y, targetP.x - z.x);
            this.projs.push({
              id: this.nextEntityId++,
              ownerId: '',
              fromZombie: true,
              kind: 'acid',
              x: z.x + Math.cos(ang) * 18,
              y: z.y + Math.sin(ang) * 18,
              vx: Math.cos(ang) * 330,
              vy: Math.sin(ang) * 330,
              damage: z.damage,
              knockback: 0,
              pierceLeft: 0,
              burnDps: 0,
              aoeRadius: 48,
              life: 1.5,
              color: '#A3E635',
              hitIds: new Set<number>()
            });
            this.pushFx({ t: 'sfx', k: 'spit' });
          }
        } else {
          z.vx = (dx / dist) * z.speed;
          z.vy = (dy / dist) * z.speed;
        }
      } else {
        z.vx = (dx / dist) * z.speed;
        z.vy = (dy / dist) * z.speed;
      }

      // Lightweight O(1) spatial-grid separation
      const cx = clamp(Math.floor(z.x / GRID_CELL), 0, GRID_COLS - 1);
      const cy = clamp(Math.floor(z.y / GRID_CELL), 0, GRID_ROWS - 1);
      let sepX = 0;
      let sepY = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = cy + oy;
        if (ny < 0 || ny >= GRID_ROWS) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = cx + ox;
          if (nx < 0 || nx >= GRID_COLS) continue;
          const bucket = this.gridBuckets[ny * GRID_COLS + nx];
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
              sepX += (sdx / d) * f * 120;
              sepY += (sdy / d) * f * 120;
            }
          }
        }
      }

      z.x = clamp(z.x + (z.vx + sepX) * dt, 18, ARENA_W - 18);
      z.y = clamp(z.y + (z.vy + sepY) * dt, 18, ARENA_H - 18);

      // Collide with solid compound walls
      for (const w of WALL_RECTS) {
        const res = circleRectResolve(z.x, z.y, z.r, w.x, w.y, w.w, w.h);
        z.x = res.x;
        z.y = res.y;
      }

      // Collide with INTACT barricade gates & attack them
      for (const g of this.gates) {
        if (g.hp <= 0) continue;
        const res = circleRectResolve(z.x, z.y, z.r, g.x, g.y, g.w, g.h);
        if (res.hit) {
          z.x = res.x;
          z.y = res.y;
          if (z.atkCd <= 0) {
            z.atkCd = 0.85;
            g.hp = Math.max(0, g.hp - z.damage * 1.15);
            this.pushFx({ t: 'hit', x: z.x, y: z.y, c: '#F59E0B' });
            if (g.hp === 0) {
              this.setBanner(`${g.id.toUpperCase()} GATE BREACHED!`, 2.8);
              this.pushFx({ t: 'explode', x: g.x + g.w * 0.5, y: g.y + g.h * 0.5, r: 52, c: '#F59E0B' });
            }
          }
        }
      }

      // Juggernaut start slam telegraph when near a player
      if (z.k === 'juggernaut' && z.slamCd <= 0 && targetP && Math.hypot(targetP.x - z.x, targetP.y - z.y) < 120) {
        z.slamTele = 0.01;
        continue;
      }

      // Melee attack / Exploder detonation against players
      if (targetP) {
        const pDist = Math.hypot(targetP.x - z.x, targetP.y - z.y);
        if (z.k === 'exploder' && pDist <= z.r + PLAYER_RADIUS + 26) {
          this.detonateExploder(z, '');
          continue;
        }
        if (pDist <= z.r + PLAYER_RADIUS + 6 && z.atkCd <= 0) {
          z.atkCd = z.k === 'runner' ? 0.65 : 0.95;
          this.damagePlayer(targetP, z.damage);
        }
      }
    }
  }

  private detonateExploder(z: SimZombie, killerId: string): void {
    const blastR = 115;
    this.pushFx({ t: 'explode', x: z.x, y: z.y, r: blastR, c: '#FB923C' });
    this.pushFx({ t: 'sfx', k: 'explode' });

    for (const p of this.players.values()) {
      if (p.dead) continue;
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
    // Splash damage to nearby zombies!
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const other = this.zombies[i];
      if (other.id === z.id) continue;
      if (Math.hypot(other.x - z.x, other.y - z.y) <= blastR) {
        other.hp -= 55;
      }
    }

    const idx = this.zombies.indexOf(z);
    if (idx !== -1) this.zombies.splice(idx, 1);
    if (killerId) {
      const kp = this.players.get(killerId);
      if (kp) {
        kp.kills += 1;
        kp.cash += z.cash;
      }
    }
  }

  private damagePlayer(p: SimPlayer, amount: number): void {
    if (p.dead || p.invuln > 0) return;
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
    burnDps: number
  ): void {
    z.hp -= damage;
    const kbMul = z.k === 'juggernaut' ? 0.12 : 1;
    z.x = clamp(z.x + kbX * 0.08 * kbMul, 18, ARENA_W - 18);
    z.y = clamp(z.y + kbY * 0.08 * kbMul, 18, ARENA_H - 18);

    if (burnDps > 0) {
      z.burnTimer = 2.8;
      z.burnDps = Math.max(z.burnDps, burnDps);
      z.burnOwnerId = ownerId;
    }

    this.pushFx({ t: 'hit', x: z.x, y: z.y, c: z.k === 'juggernaut' ? '#F59E0B' : '#34D399' });

    if (z.hp <= 0) {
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
    if (idx !== -1) this.zombies.splice(idx, 1);

    this.pushFx({ t: 'sfx', k: 'kill' });
    this.pushFx({ t: 'explode', x: z.x, y: z.y, r: z.k === 'juggernaut' ? 70 : 24, c: z.k === 'juggernaut' ? '#F59E0B' : '#EF4444' });

    if (killerId) {
      const p = this.players.get(killerId);
      if (p) {
        p.kills += 1;
        p.cash += z.cash;
      }
    }
    if (z.k === 'juggernaut') {
      for (const p of this.players.values()) {
        if (!p.dead) p.cash += 120;
      }
      this.pushFx({ t: 'text', x: z.x, y: z.y - 34, txt: 'JUGGERNAUT ELIMINATED! +$120 SQUAD', c: '#F59E0B' });
    }
  }

  private updateTurrets(dt: number): void {
    if (!this.turretsEnabled) return;
    for (const t of this.turrets) {
      if (t.level <= 0 || t.ammo <= 0) continue;
      if (t.fireCd > 0) {
        t.fireCd -= dt;
        continue;
      }
      const range = 360 + t.level * 55;
      let bestZ: SimZombie | null = null;
      let bestDist = range;
      for (let i = 0; i < this.zombies.length; i++) {
        const z = this.zombies[i];
        const d = Math.hypot(z.x - t.x, z.y - t.y);
        if (d < bestDist) {
          bestDist = d;
          bestZ = z;
        }
      }
      if (!bestZ) continue;

      t.aim = Math.atan2(bestZ.y - t.y, bestZ.x - t.x);
      t.fireCd = t.level === 3 ? 0.13 : t.level === 2 ? 0.19 : 0.27;
      t.ammo = Math.max(0, t.ammo - 1);

      if (this.projs.length < MAX_PROJECTILES) {
        const mx = t.x + Math.cos(t.aim) * 22;
        const my = t.y + Math.sin(t.aim) * 22;
        this.projs.push({
          id: this.nextEntityId++,
          ownerId: t.ownerId,
          fromZombie: false,
          kind: 'turret',
          x: mx,
          y: my,
          vx: Math.cos(t.aim) * 1050,
          vy: Math.sin(t.aim) * 1050,
          damage: 16 + t.level * 9,
          knockback: 32,
          pierceLeft: 0,
          burnDps: 0,
          aoeRadius: 0,
          life: 0.7,
          color: '#38BDF8',
          hitIds: new Set<number>()
        });
        this.pushFx({ t: 'muzzle', x: mx, y: my, c: '#38BDF8' });
        this.pushFx({ t: 'sfx', k: 'turret' });
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      if (pr.life <= 0 || pr.x < 0 || pr.x > ARENA_W || pr.y < 0 || pr.y > ARENA_H) {
        if (pr.fromZombie && pr.kind === 'acid') {
          this.spawnAcidPool(pr.x, pr.y);
        }
        this.projs.splice(i, 1);
        continue;
      }

      // Check solid walls (projectiles shoot OVER gates, blocked only by solid walls)
      let hitWall = false;
      for (const w of WALL_RECTS) {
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

      if (pr.fromZombie) {
        let hitPlayer = false;
        for (const p of this.players.values()) {
          if (p.dead) continue;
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

      // Player/turret projectile vs zombies via spatial grid
      const cx = clamp(Math.floor(pr.x / GRID_CELL), 0, GRID_COLS - 1);
      const cy = clamp(Math.floor(pr.y / GRID_CELL), 0, GRID_ROWS - 1);
      let consumed = false;

      for (let oy = -1; oy <= 1 && !consumed; oy++) {
        const ny = cy + oy;
        if (ny < 0 || ny >= GRID_ROWS) continue;
        for (let ox = -1; ox <= 1 && !consumed; ox++) {
          const nx = cx + ox;
          if (nx < 0 || nx >= GRID_COLS) continue;
          const bucket = this.gridBuckets[ny * GRID_COLS + nx];
          for (let b = 0; b < bucket.length; b++) {
            const z = bucket[b];
            if (z.hp <= 0 || pr.hitIds.has(z.id)) continue;
            const hitR = z.r + (pr.kind === 'plasma' ? 14 : 6);
            if (Math.hypot(z.x - pr.x, z.y - pr.y) <= hitR) {
              pr.hitIds.add(z.id);
              const spd = Math.hypot(pr.vx, pr.vy) || 1;
              this.damageZombie(
                z,
                pr.damage,
                pr.ownerId,
                (pr.vx / spd) * pr.knockback,
                (pr.vy / spd) * pr.knockback,
                pr.burnDps
              );

              // Plasma AoE splash
              if (pr.aoeRadius > 0) {
                this.pushFx({ t: 'burn', x: pr.x, y: pr.y, r: pr.aoeRadius, c: '#FB7185' });
                for (let k = this.zombies.length - 1; k >= 0; k--) {
                  const oz = this.zombies[k];
                  if (oz.id === z.id || oz.hp <= 0) continue;
                  if (Math.hypot(oz.x - pr.x, oz.y - pr.y) <= pr.aoeRadius) {
                    this.damageZombie(oz, Math.round(pr.damage * 0.55), pr.ownerId, 0, 0, pr.burnDps);
                  }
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

  private spawnAcidPool(x: number, y: number): void {
    if (this.pools.length >= MAX_ACID_POOLS) {
      this.pools.shift();
    }
    this.pools.push({
      id: this.nextEntityId++,
      x: clamp(x, 30, ARENA_W - 30),
      y: clamp(y, 30, ARENA_H - 30),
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
    const fx = flushFx ? this.fxQueue.splice(0, this.fxQueue.length) : [];
    return {
      tag: 'lf18',
      type: 'snap',
      epoch: this.epoch,
      seq: ++this.seq,
      mode: this.mode,
      difficulty: this.difficulty,
      turretsEnabled: this.turretsEnabled,
      phase: this.phase,
      wave: this.wave,
      maxWaves: this.maxWaves,
      prepTimer: Math.round(this.prepTimer * 10) / 10,
      extractTimer: Math.round(this.extractTimer * 10) / 10,
      elapsed: Math.round(this.elapsed * 10) / 10,
      zombiesRemaining: this.zombies.length + this.spawnQueue.length,
      banner: this.banner,
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        isBot: p.isBot,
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
        hp: Math.round(z.hp),
        mhp: z.maxHp,
        burn: z.burnTimer > 0 ? 1 : 0,
        tele: Math.round(z.slamTele * 100) / 100
      })),
      gates: this.gates.map((g) => ({
        id: g.id,
        hp: Math.round(g.hp),
        maxHp: g.maxHp,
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
        ownerName: t.ownerName
      })),
      projs: this.projs.map((pr) => ({
        id: pr.id,
        x: Math.round(pr.x),
        y: Math.round(pr.y),
        vx: Math.round(pr.vx),
        vy: Math.round(pr.vy),
        kind: pr.kind,
        c: pr.color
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
