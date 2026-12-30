import type { ActiveRoomState, LobbyPlayer } from '@shared/types';
import { strikeAudio } from './audio';
import {
  castWallRay,
  findGridPath,
  getMap,
  getSiteAt,
  hasLineOfSight,
  isSolidTile,
  resolvePlayerCollision,
  type TacticalMap
} from './maps';
import type {
  BombState,
  BulletTracer,
  HudState,
  ImpactParticle,
  KillFeedItem,
  LocalInputState,
  NetPacket,
  PlayerState,
  RoundPhase,
  SmokeCloud,
  StrikeMapId,
  StrikeMode,
  TeamSide,
  ThrownGrenade,
  WeaponId,
  WeaponSlot
} from './types';
import { computeWeaponSpread, getWeaponForSlot, initWeaponAmmo, WEAPONS } from './weapons';

const BOT_NAMES_CT = ['BOT Vance', 'BOT Miller', 'BOT Bishop', 'BOT Grant', 'BOT Mercer'];
const BOT_NAMES_T = ['BOT Viktor', 'BOT Kestrel', 'BOT Novak', 'BOT Drago', 'BOT Sergei'];
const BOT_COLORS = ['#38bdf8', '#f59e0b', '#34d399', '#f472b6', '#a78bfa', '#fb7185', '#22d3ee', '#facc15'];

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngle(b - a) * t;
}

export class StrikeEngine {
  public room: ActiveRoomState;
  public isHost: boolean;
  public selfId: string;
  public mode: StrikeMode;
  public map: TacticalMap;
  public roundsToWin: number;
  public scoreTarget: number;
  public startMoney: number;

  public players: PlayerState[] = [];
  public bomb: BombState;
  public smokes: SmokeCloud[] = [];
  public grenades: ThrownGrenade[] = [];
  public tracers: BulletTracer[] = [];
  public particles: ImpactParticle[] = [];
  public killFeed: KillFeedItem[] = [];

  public phase: RoundPhase = 'freeze';
  public roundNumber = 1;
  public ctScore = 0;
  public tScore = 0;
  public phaseTimer = 5;
  public buyTimeLeft = 18;
  public bannerText = '';
  public bannerSub = '';
  public winnerText = '';

  public spectateIndex = 0;
  public nowSec = 0;
  public fps = 60;

  private nextId = 1;
  private snapSeq = 0;
  private hasReceivedSnap = false;
  private netAccum = 0;
  private footstepAccum = 0;
  private noHumanTimer = 0;
  private tAttackSite: 'A' | 'B' = 'A';
  private remoteTargets = new Map<string, { x: number; y: number; z: number; yaw: number; pitch: number }>();

  public input: LocalInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    walk: false,
    crouch: false,
    jump: false,
    fire: false,
    use: false,
    turnLeft: false,
    turnRight: false
  };
  private fireWasHeld = false;

  constructor(room: ActiveRoomState) {
    this.room = room;
    this.isHost = room.isHost;
    this.selfId = room.selfPlayerId;

    const rawMode = room.mode;
    this.mode =
      rawMode === 'Team Deathmatch' || rawMode === 'Aim FFA' ? rawMode : 'Bomb Defusal 5v5';

    const rawMap = String(room.settings?.map || 'Dust Yard');
    const mapId: StrikeMapId =
      rawMap === 'Warehouse' || rawMap === 'Aim Cross' ? rawMap : 'Dust Yard';
    this.map = getMap(mapId);

    this.roundsToWin = Math.max(3, Math.min(16, Number(room.settings?.roundsToWin) || 7));
    this.scoreTarget =
      this.mode === 'Bomb Defusal 5v5'
        ? this.roundsToWin
        : this.mode === 'Team Deathmatch'
          ? this.roundsToWin * 5
          : this.roundsToWin * 3;
    this.startMoney = Math.max(800, Math.min(16000, Number(room.settings?.startMoney) || 3200));

    this.bomb = this.createEmptyBomb();
    this.initRoster();
    if (this.isHost) {
      this.startRound(true);
    }
  }

  private createEmptyBomb(): BombState {
    return {
      status: 'carried',
      x: 0,
      y: 0,
      site: null,
      carrierId: null,
      fuseTimer: 35,
      maxFuse: 35,
      plantProgress: 0,
      planterId: null,
      defuseProgress: 0,
      defuserId: null,
      beepTimer: 1.0
    };
  }

  private initRoster(): void {
    const isFFA = this.mode === 'Aim FFA';
    const list: PlayerState[] = [];
    let ctCount = 0;
    let tCount = 0;

    const addPlayer = (
      id: string,
      name: string,
      team: TeamSide,
      isBot: boolean,
      avatarColor: string,
      disconnected = false
    ) => {
      const defPistol: WeaponId = team === 'T' ? 'glock' : 'usp';
      const p: PlayerState = {
        id,
        name,
        team,
        isBot,
        disconnected,
        avatarColor,
        x: 12,
        y: 12,
        z: 0,
        vz: 0,
        vx: 0,
        vy: 0,
        yaw: 0,
        pitch: 0,
        crouch: false,
        walking: false,
        walkPhase: 0,
        hp: 100,
        armor: this.mode === 'Bomb Defusal 5v5' ? 0 : 100,
        alive: true,
        spawnProtect: 1.0,
        respawnTimer: 0,
        money: this.mode === 'Bomb Defusal 5v5' ? this.startMoney : Math.max(this.startMoney, 12000),
        kills: 0,
        deaths: 0,
        primary: this.mode === 'Bomb Defusal 5v5' ? null : team === 'T' ? 'ak47' : 'm4a1',
        secondary: defPistol,
        hasFlash: false,
        hasSmoke: false,
        hasBomb: false,
        activeWeapon: this.mode === 'Bomb Defusal 5v5' ? defPistol : team === 'T' ? 'ak47' : 'm4a1',
        ammo: {
          [defPistol]: initWeaponAmmo(defPistol),
          ak47: initWeaponAmmo('ak47'),
          m4a1: initWeaponAmmo('m4a1')
        },
        reloadTimer: 0,
        fireCooldown: 0,
        recoilBloom: 0,
        recoilPitch: 0,
        scopeLevel: 0,
        muzzleFlash: 0,
        hurtFlash: 0,
        hurtAngle: 0,
        flashAlpha: 0,
        hitMarker: 0,
        hitMarkerHead: false,
        lastFiredAt: -10,
        spottedTimer: 0
      };
      list.push(p);
    };

    // Add real room players first
    for (const rp of this.room.players) {
      let team: TeamSide = 'FFA';
      if (!isFFA) {
        if (rp.team === 'A') {
          team = 'CT';
          ctCount++;
        } else if (rp.team === 'B') {
          team = 'T';
          tCount++;
        } else {
          if (ctCount <= tCount) {
            team = 'CT';
            ctCount++;
          } else {
            team = 'T';
            tCount++;
          }
        }
      }
      addPlayer(rp.id, rp.name, team, rp.isBot, rp.avatarColor, !rp.isBot && Boolean(rp.disconnected));
    }

    // Auto-fill smart bots so solo/small rooms are immediately full 5v5 or 8P FFA!
    if (isFFA) {
      let botIdx = 0;
      while (list.length < 8) {
        const bName = BOT_NAMES_CT[botIdx % BOT_NAMES_CT.length] || `BOT ${botIdx + 1}`;
        const label = botIdx < 5 ? bName : BOT_NAMES_T[(botIdx - 5) % BOT_NAMES_T.length];
        addPlayer(`bot-ffa-${botIdx}`, label, 'FFA', true, BOT_COLORS[botIdx % BOT_COLORS.length]);
        botIdx++;
      }
    } else {
      let ctBot = 0;
      while (ctCount < 5) {
        addPlayer(`bot-ct-${ctBot}`, BOT_NAMES_CT[ctBot % BOT_NAMES_CT.length], 'CT', true, '#38bdf8');
        ctCount++;
        ctBot++;
      }
      let tBot = 0;
      while (tCount < 5) {
        addPlayer(`bot-t-${tBot}`, BOT_NAMES_T[tBot % BOT_NAMES_T.length], 'T', true, '#f59e0b');
        tCount++;
        tBot++;
      }
    }

    this.players = list;
  }

  public syncRoster(lobbyPlayers: LobbyPlayer[]): void {
    const byId = new Map(lobbyPlayers.map((lp) => [lp.id, lp]));
    for (const p of this.players) {
      if (p.isBot) continue;
      const lp = byId.get(p.id);
      const nowDisconnected = !lp || Boolean(lp.disconnected);
      p.disconnected = nowDisconnected;
      if (nowDisconnected) {
        this.remoteUseFlags.set(p.id, false);
        p.vx = 0;
        p.vy = 0;
      } else if (lp) {
        p.name = lp.name;
        p.avatarColor = lp.avatarColor;
      }
    }
  }

  public getSelf(): PlayerState | undefined {
    return this.players.find((p) => p.id === this.selfId) || this.players[0];
  }

  public getViewer(): PlayerState {
    const self = this.getSelf();
    if (!self) return this.players[0];
    if (self.alive) return self;
    const aliveList = this.players.filter(
      (p) => p.alive && (self.team === 'FFA' || p.team === self.team)
    );
    const pool = aliveList.length > 0 ? aliveList : this.players.filter((p) => p.alive);
    if (pool.length === 0) return self;
    return pool[this.spectateIndex % pool.length];
  }

  public cycleSpectator(dir: 1 | -1): void {
    this.spectateIndex = (this.spectateIndex + dir + 100) % 100;
  }

  public resetMatch(): void {
    if (!this.isHost) {
      this.sendNet({ t: 's16-rematch' });
      return;
    }
    this.ctScore = 0;
    this.tScore = 0;
    this.roundNumber = 1;
    this.killFeed = [];
    this.winnerText = '';
    for (const p of this.players) {
      p.kills = 0;
      p.deaths = 0;
      p.money = this.mode === 'Bomb Defusal 5v5' ? this.startMoney : Math.max(this.startMoney, 12000);
      p.primary = this.mode === 'Bomb Defusal 5v5' ? null : p.team === 'T' ? 'ak47' : 'm4a1';
      p.secondary = p.team === 'T' ? 'glock' : 'usp';
      p.hasFlash = false;
      p.hasSmoke = false;
      p.armor = this.mode === 'Bomb Defusal 5v5' ? 0 : 100;
    }
    this.startRound(true);
  }

  private startRound(isFirst: boolean): void {
    this.smokes = [];
    this.grenades = [];
    this.tracers = [];
    this.particles = [];
    this.bomb = this.createEmptyBomb();
    this.noHumanTimer = 0;
    this.tAttackSite = Math.random() < 0.5 ? 'A' : 'B';

    const isDefusal = this.mode === 'Bomb Defusal 5v5';
    this.phase = isDefusal ? 'freeze' : 'live';
    this.phaseTimer = isDefusal ? 4.5 : 420;
    this.buyTimeLeft = isDefusal ? 22 : 999;
    this.bannerText = isDefusal ? `ROUND ${this.roundNumber}` : this.mode.toUpperCase();
    this.bannerSub = isDefusal
      ? isFirst
        ? 'Press B to Buy • Hold E on Site to Plant / Defuse'
        : 'Buy Phase — Press B for Arsenal'
      : `First to ${this.scoreTarget} kills wins! Press B to change weapons`;

    let ctIdx = 0;
    let tIdx = 0;
    let ffaIdx = 0;

    for (const p of this.players) {
      this.spawnPlayer(p, ctIdx, tIdx, ffaIdx, isDefusal);
      if (p.team === 'CT') ctIdx++;
      else if (p.team === 'T') tIdx++;
      else ffaIdx++;
    }

    // Assign C4 in Bomb Defusal (prefer a connected human T over offline players)
    if (isDefusal) {
      const tPlayers = this.players.filter((p) => p.team === 'T');
      const connectedHumanT = tPlayers.find((p) => !p.isBot && !p.disconnected);
      const connectedT = tPlayers.filter((p) => !p.disconnected);
      const pool = connectedT.length > 0 ? connectedT : tPlayers;
      const carrier = connectedHumanT || pool[Math.floor(Math.random() * pool.length)];
      if (carrier) {
        carrier.hasBomb = true;
        this.bomb.status = 'carried';
        this.bomb.carrierId = carrier.id;
        this.bomb.x = carrier.x;
        this.bomb.y = carrier.y;
      }
    }

    // Bots buy gear & receive coordinated roles at round start
    let ctRoleIdx = 0;
    let tEscortIdx = 0;
    for (const p of this.players) {
      if (p.isBot) {
        this.botBuyGear(p);
        this.assignBotRole(p, p.team === 'CT' ? ctRoleIdx++ : tEscortIdx++);
      }
    }
  }

  private spawnPlayer(
    p: PlayerState,
    ctIdx: number,
    tIdx: number,
    ffaIdx: number,
    preserveLoadout: boolean
  ): void {
    const sp =
      p.team === 'CT'
        ? this.map.ctSpawns[ctIdx % this.map.ctSpawns.length]
        : p.team === 'T'
          ? this.map.tSpawns[tIdx % this.map.tSpawns.length]
          : this.map.ffaSpawns[ffaIdx % this.map.ffaSpawns.length];

    p.x = sp.x;
    p.y = sp.y;
    p.z = 0;
    p.vz = 0;
    p.vx = 0;
    p.vy = 0;
    p.yaw = sp.yaw;
    p.pitch = 0;
    p.crouch = false;
    p.walking = false;
    p.hp = 100;
    p.alive = true;
    p.spawnProtect = this.mode === 'Bomb Defusal 5v5' ? 0 : 1.35;
    p.respawnTimer = 0;
    p.reloadTimer = 0;
    p.fireCooldown = 0;
    p.recoilBloom = 0;
    p.recoilPitch = 0;
    p.scopeLevel = 0;
    p.flashAlpha = 0;
    p.hurtFlash = 0;
    p.muzzleFlash = 0;
    p.hasBomb = false;
    p.spottedTimer = 0;
    p.botPath = [];
    p.botPathIdx = 0;
    p.botRepathTimer = Math.random() * 0.35;
    p.botStuckTimer = 0;
    p.botLastX = p.x;
    p.botLastY = p.y;
    p.botRoamX = undefined;
    p.botRoamY = undefined;

    if (!preserveLoadout) {
      p.armor = 100;
      if (!p.primary) p.primary = p.team === 'T' ? 'ak47' : 'm4a1';
    }
    // Refill ammo on all owned weapons
    if (p.primary) p.ammo[p.primary] = initWeaponAmmo(p.primary);
    p.ammo[p.secondary] = initWeaponAmmo(p.secondary);
    p.activeWeapon = p.primary || p.secondary;
  }

  private respawnDMPlayer(p: PlayerState): void {
    // Pick spawn farthest from alive enemies
    const pool =
      p.team === 'CT'
        ? this.map.ctSpawns
        : p.team === 'T'
          ? this.map.tSpawns
          : this.map.ffaSpawns;

    let bestIdx = Math.floor(Math.random() * pool.length);
    let bestScore = -1;
    for (let i = 0; i < pool.length; i++) {
      const sp = pool[i];
      let minD = 999;
      for (const other of this.players) {
        if (!other.alive || other.id === p.id) continue;
        if (p.team !== 'FFA' && other.team === p.team) continue;
        const d = Math.hypot(other.x - sp.x, other.y - sp.y);
        if (d < minD) minD = d;
      }
      if (minD > bestScore) {
        bestScore = minD;
        bestIdx = i;
      }
    }
    this.spawnPlayer(p, bestIdx, bestIdx, bestIdx, false);
    if (p.isBot) this.assignBotRole(p);
  }

  public addLookDelta(dx: number, dy: number, sensitivity: number): void {
    const self = this.getSelf();
    if (!self || !self.alive) return;
    const zoomScale = self.scopeLevel === 2 ? 0.25 : self.scopeLevel === 1 ? 0.5 : 1.0;
    self.yaw = normalizeAngle(self.yaw + dx * 0.0022 * sensitivity * zoomScale);
    // Moving mouse UP (negative dy) looks UP (positive pitch)
    self.pitch = Math.max(-0.52, Math.min(0.52, self.pitch - dy * 0.0018 * sensitivity * zoomScale));
  }

  public switchSlot(slot: WeaponSlot): void {
    const self = this.getSelf();
    if (!self || !self.alive) return;
    const w = getWeaponForSlot(self, slot);
    if (!w || w === self.activeWeapon) return;
    this.applyWeaponSwitch(self, w);
    if (!this.isHost) {
      this.sendNet({ t: 's16-action', kind: 'switch', weapon: w });
    }
  }

  private applyWeaponSwitch(p: PlayerState, w: WeaponId): void {
    p.activeWeapon = w;
    p.reloadTimer = 0;
    p.scopeLevel = 0;
    p.fireCooldown = Math.max(p.fireCooldown, 0.16);
  }

  public toggleScope(): void {
    const self = this.getSelf();
    if (!self || !self.alive) return;
    if (!WEAPONS[self.activeWeapon].canScope) return;
    self.scopeLevel = ((self.scopeLevel + 1) % 3) as 0 | 1 | 2;
    if (!this.isHost) {
      this.sendNet({ t: 's16-action', kind: 'scope' });
    }
  }

  public triggerReload(): void {
    const self = this.getSelf();
    if (!self || !self.alive) return;
    this.startReload(self);
    if (!this.isHost) {
      this.sendNet({ t: 's16-action', kind: 'reload' });
    }
  }

  private startReload(p: PlayerState): void {
    const def = WEAPONS[p.activeWeapon];
    if (def.magSize <= 0 || p.reloadTimer > 0) return;
    const a = p.ammo[p.activeWeapon];
    if (!a || a.mag >= def.magSize || a.reserve <= 0) return;
    p.reloadTimer = def.reloadTime;
    p.scopeLevel = 0;
    if (p.id === this.selfId) strikeAudio.playReload();
  }

  public canPlayerBuy(p: PlayerState): boolean {
    if (!p.alive || this.phase === 'matchOver') return false;
    if (this.mode !== 'Bomb Defusal 5v5') return true;
    return this.phase === 'freeze' || this.buyTimeLeft > 0;
  }

  public buyItem(item: WeaponId | 'kevlar'): boolean {
    const self = this.getSelf();
    if (!self || !this.canPlayerBuy(self)) return false;
    if (!this.isHost) {
      this.sendNet({ t: 's16-action', kind: 'buy', buyItem: item });
      strikeAudio.playBuy();
      return true;
    }
    const ok = this.executeBuy(self, item);
    if (ok) strikeAudio.playBuy();
    return ok;
  }

  private executeBuy(p: PlayerState, item: WeaponId | 'kevlar'): boolean {
    if (!this.canPlayerBuy(p)) return false;
    if (item === 'kevlar') {
      if (p.armor >= 100 || p.money < 650) return false;
      p.money -= 650;
      p.armor = 100;
      return true;
    }
    const def = WEAPONS[item];
    if (!def || def.price <= 0 || p.money < def.price) return false;
    if (item === 'flash') {
      if (p.hasFlash) return false;
      p.money -= def.price;
      p.hasFlash = true;
      return true;
    }
    if (item === 'smoke') {
      if (p.hasSmoke) return false;
      p.money -= def.price;
      p.hasSmoke = true;
      return true;
    }
    if (def.slot === 1) {
      p.money -= def.price;
      p.primary = item;
      p.ammo[item] = initWeaponAmmo(item);
      this.applyWeaponSwitch(p, item);
      return true;
    }
    if (def.slot === 2) {
      p.money -= def.price;
      p.secondary = item;
      p.ammo[item] = initWeaponAmmo(item);
      this.applyWeaponSwitch(p, item);
      return true;
    }
    return false;
  }

  public clearInputs(): void {
    this.input.forward = false;
    this.input.backward = false;
    this.input.left = false;
    this.input.right = false;
    this.input.walk = false;
    this.input.crouch = false;
    this.input.jump = false;
    this.input.fire = false;
    this.input.use = false;
    this.input.turnLeft = false;
    this.input.turnRight = false;
    this.fireWasHeld = false;
  }

  public step(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.nowSec += safeDt;

    // 1. Local player movement prediction + keyboard look fallback
    const self = this.getSelf();
    if (self && self.alive && this.phase !== 'matchOver' && (this.isHost || this.hasReceivedSnap)) {
      if (this.input.turnLeft) self.yaw = normalizeAngle(self.yaw - 2.35 * safeDt);
      if (this.input.turnRight) self.yaw = normalizeAngle(self.yaw + 2.35 * safeDt);

      const canMove = this.phase !== 'freeze';
      this.stepLocalMovement(self, safeDt, canMove);

      // Firing handling
      const def = WEAPONS[self.activeWeapon];
      const wantsFire = def.automatic ? this.input.fire : this.input.fire && !this.fireWasHeld;
      if (wantsFire && this.phase === 'live' && self.fireCooldown <= 0 && self.reloadTimer <= 0) {
        if (def.isGrenade) {
          if (this.isHost) {
            this.throwGrenade(self, self.activeWeapon === 'flash' ? 'flash' : 'smoke');
          } else {
            this.sendNet({ t: 's16-action', kind: 'throw', weapon: self.activeWeapon, yaw: self.yaw, pitch: self.pitch });
            self.fireCooldown = 0.5;
          }
        } else if (!def.isBomb) {
          if (this.isHost) {
            this.fireWeapon(self);
          } else {
            // Immediate local feedback + authoritative host shot
            this.applyLocalShotFeedback(self);
            this.sendNet({ t: 's16-action', kind: 'fire', yaw: self.yaw, pitch: self.pitch });
          }
        }
      }
      this.fireWasHeld = this.input.fire;
    }

    // 2. Host simulation (bots, bomb, round flow, projectiles, timers)
    if (this.isHost) {
      this.stepHostSimulation(safeDt);
    } else {
      // Client interpolates remote players & decays local visuals
      this.stepClientInterpolation(safeDt);
    }

    // 3. Visual FX decay (both host & client)
    this.stepVisualEffects(safeDt);

    // 4. 25Hz Network Sync (every 40ms)
    this.netAccum += safeDt;
    if (this.netAccum >= 0.04) {
      this.netAccum = 0;
      if (this.isHost) {
        this.broadcastSnapshot();
      } else if (self && this.hasReceivedSnap) {
        this.sendNet({
          t: 's16-input',
          x: Math.round(self.x * 100) / 100,
          y: Math.round(self.y * 100) / 100,
          z: Math.round(self.z * 100) / 100,
          yaw: Math.round(self.yaw * 1000) / 1000,
          pitch: Math.round(self.pitch * 1000) / 1000,
          crouch: self.crouch,
          walking: self.walking,
          use: this.input.use
        });
      }
    }
  }

  private stepLocalMovement(p: PlayerState, dt: number, canMove: boolean): void {
    p.crouch = this.input.crouch;
    p.walking = this.input.walk;

    if (!canMove) {
      p.vx = 0;
      p.vy = 0;
      return;
    }

    let fwd = 0;
    let strafe = 0;
    if (this.input.forward) fwd += 1;
    if (this.input.backward) fwd -= 1;
    if (this.input.right) strafe += 1;
    if (this.input.left) strafe -= 1;

    const len = Math.hypot(fwd, strafe);
    if (len > 0) {
      fwd /= len;
      strafe /= len;
    }

    const def = WEAPONS[p.activeWeapon];
    let maxSpeed = 4.65 * def.moveSpeedMult;
    if (p.crouch) maxSpeed *= 0.46;
    else if (p.walking) maxSpeed *= 0.56;
    if (p.scopeLevel > 0) maxSpeed *= 0.52;

    const cosY = Math.cos(p.yaw);
    const sinY = Math.sin(p.yaw);
    const targetVx = (cosY * fwd - sinY * strafe) * maxSpeed;
    const targetVy = (sinY * fwd + cosY * strafe) * maxSpeed;

    // Crisp CS acceleration / stop friction
    const accel = len > 0 ? 15 : 18;
    p.vx += (targetVx - p.vx) * Math.min(1, accel * dt);
    p.vy += (targetVy - p.vy) * Math.min(1, accel * dt);

    const moved = resolvePlayerCollision(this.map, p.x + p.vx * dt, p.y + p.vy * dt, 0.28);
    p.x = moved.x;
    p.y = moved.y;

    // Jump & Gravity
    if (this.input.jump && p.z <= 0.001) {
      p.vz = 2.65;
    }
    p.z += p.vz * dt;
    if (p.z > 0) {
      p.vz -= 7.4 * dt;
    } else {
      p.z = 0;
      p.vz = 0;
    }

    const speed = Math.hypot(p.vx, p.vy);
    if (speed > 0.35 && p.z <= 0.01) {
      p.walkPhase += speed * dt * 2.4;
      if (!p.walking && !p.crouch) {
        this.footstepAccum += speed * dt;
        if (this.footstepAccum >= 1.95) {
          this.footstepAccum = 0;
          strikeAudio.playStep();
        }
      }
    }
  }

  private stepHostSimulation(dt: number): void {
    // Phase timer
    if (this.phase === 'freeze') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'live';
        this.phaseTimer = 115;
        this.bannerText = '';
        this.bannerSub = '';
      }
    } else if (this.phase === 'live') {
      if (this.buyTimeLeft > 0 && this.mode === 'Bomb Defusal 5v5') {
        this.buyTimeLeft = Math.max(0, this.buyTimeLeft - dt);
      }
      if (this.mode === 'Bomb Defusal 5v5') {
        if (this.bomb.status !== 'planted') {
          this.phaseTimer -= dt;
          if (this.phaseTimer <= 0) {
            this.endDefusalRound('CT', 'TIME EXPIRED — TARGET SAVED');
          }
        }
      }
    } else if (this.phase === 'roundEnd') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.ctScore >= this.roundsToWin || this.tScore >= this.roundsToWin) {
          this.phase = 'matchOver';
          this.winnerText =
            this.ctScore >= this.roundsToWin
              ? 'COUNTER-TERRORISTS WIN THE MATCH'
              : 'TERRORISTS WIN THE MATCH';
        } else {
          this.roundNumber++;
          this.startRound(false);
        }
      }
    }

    // Per-player timers & reloads & bot AI
    for (const p of this.players) {
      this.tickPlayerTimers(p, dt);

      if (!p.alive) {
        if (this.mode !== 'Bomb Defusal 5v5' && this.phase === 'live') {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) {
            this.respawnDMPlayer(p);
          }
        }
        continue;
      }

      // Dropped C4 pickup for T
      if (
        this.mode === 'Bomb Defusal 5v5' &&
        this.bomb.status === 'dropped' &&
        p.team === 'T' &&
        Math.hypot(p.x - this.bomb.x, p.y - this.bomb.y) < 0.95
      ) {
        this.bomb.status = 'carried';
        this.bomb.carrierId = p.id;
        p.hasBomb = true;
        if (p.isBot && p.botRole !== 'rushA' && p.botRole !== 'rushB') {
          p.botRole = this.tAttackSite === 'A' ? 'rushA' : 'rushB';
        }
        this.invalidateBotPaths();
      }

      // Keep carried bomb coords synced
      if (this.bomb.status === 'carried' && this.bomb.carrierId === p.id) {
        this.bomb.x = p.x;
        this.bomb.y = p.y;
      }

      // Run Bot AI
      if (p.isBot && this.phase === 'live') {
        this.stepBotAI(p, dt);
      }
    }

    // Bomb plant / defuse / fuse logic
    if (this.mode === 'Bomb Defusal 5v5' && this.phase === 'live') {
      this.stepBombLogic(dt);
      this.checkDefusalElimination(dt);
    }

    // Grenades & Smokes
    this.stepGrenades(dt);
  }

  private tickPlayerTimers(p: PlayerState, dt: number): void {
    if (p.spawnProtect > 0) p.spawnProtect = Math.max(0, p.spawnProtect - dt);
    if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    if (p.muzzleFlash > 0) p.muzzleFlash = Math.max(0, p.muzzleFlash - dt);
    if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - dt * 1.9);
    if (p.flashAlpha > 0) p.flashAlpha = Math.max(0, p.flashAlpha - dt * 0.42);
    if (p.hitMarker > 0) p.hitMarker = Math.max(0, p.hitMarker - dt * 3.5);
    if (p.spottedTimer > 0) p.spottedTimer = Math.max(0, p.spottedTimer - dt);

    // Recoil recovery
    p.recoilBloom = Math.max(0, p.recoilBloom - dt * 0.085);
    p.recoilPitch = Math.max(0, p.recoilPitch - dt * 0.24);

    // Reload completion
    if (p.reloadTimer > 0) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.reloadTimer = 0;
        const def = WEAPONS[p.activeWeapon];
        const a = p.ammo[p.activeWeapon];
        if (a && def.magSize > 0) {
          const need = def.magSize - a.mag;
          const take = Math.min(need, a.reserve);
          a.mag += take;
          a.reserve -= take;
        }
      }
    }
  }

  private stepBombLogic(dt: number): void {
    // Check planting (human self or remote client or bot)
    let planting = false;
    if (this.bomb.status === 'carried' && this.bomb.carrierId) {
      const carrier = this.players.find((p) => p.id === this.bomb.carrierId);
      const wantsPlant =
        carrier &&
        carrier.alive &&
        ((carrier.id === this.selfId && this.input.use) ||
          (carrier.isBot && getSiteAt(this.map, carrier.x, carrier.y) !== null) ||
          (!carrier.isBot && carrier.id !== this.selfId && this.remoteUseFlags.get(carrier.id)));
      const site = carrier ? getSiteAt(this.map, carrier.x, carrier.y) : null;

      if (wantsPlant && site && carrier) {
        planting = true;
        this.bomb.planterId = carrier.id;
        this.bomb.plantProgress += dt / 3.0;
        if (this.bomb.plantProgress >= 1.0) {
          this.bomb.status = 'planted';
          this.bomb.site = site;
          this.bomb.x = carrier.x;
          this.bomb.y = carrier.y;
          this.bomb.carrierId = null;
          this.bomb.fuseTimer = this.bomb.maxFuse;
          this.bomb.plantProgress = 0;
          this.bomb.planterId = null;
          carrier.hasBomb = false;
          if (carrier.activeWeapon === 'c4') {
            carrier.activeWeapon = carrier.primary || carrier.secondary;
          }
          carrier.money = Math.min(16000, carrier.money + 300);
          this.bannerText = `BOMB PLANTED AT SITE ${site}`;
          this.bannerSub = 'Counter-Terrorists have 35 seconds to defuse!';
          this.emitSound('bomb-beep');
          this.invalidateBotPaths();
        }
      }
    }
    if (!planting) {
      this.bomb.plantProgress = 0;
      this.bomb.planterId = null;
    }

    // Planted bomb countdown & defusal
    if (this.bomb.status === 'planted') {
      this.bomb.fuseTimer -= dt;
      this.bomb.beepTimer -= dt;
      const beepInterval = this.bomb.fuseTimer < 5 ? 0.22 : this.bomb.fuseTimer < 12 ? 0.5 : 1.05;
      if (this.bomb.beepTimer <= 0) {
        this.bomb.beepTimer = beepInterval;
        this.emitSound(this.bomb.fuseTimer < 8 ? 'bomb-urgent' : 'bomb-beep');
      }

      // Check CT defusing
      let defusing = false;
      for (const p of this.players) {
        if (!p.alive || p.team !== 'CT') continue;
        const dist = Math.hypot(p.x - this.bomb.x, p.y - this.bomb.y);
        if (dist > 1.75) continue;
        const wantsDefuse =
          (p.id === this.selfId && this.input.use) ||
          p.isBot ||
          this.remoteUseFlags.get(p.id);
        if (wantsDefuse) {
          defusing = true;
          this.bomb.defuserId = p.id;
          this.bomb.defuseProgress += dt / 4.0;
          if (this.bomb.defuseProgress >= 1.0) {
            this.bomb.status = 'defused';
            this.bomb.defuseProgress = 0;
            p.money = Math.min(16000, p.money + 300);
            this.endDefusalRound('CT', 'BOMB HAS BEEN DEFUSED');
            return;
          }
          break;
        }
      }
      if (!defusing) {
        this.bomb.defuseProgress = 0;
        this.bomb.defuserId = null;
      }

      if (this.bomb.fuseTimer <= 0) {
        this.bomb.status = 'exploded';
        this.emitSound('explosion');
        // Blast damage nearby players
        for (const p of this.players) {
          if (!p.alive) continue;
          const d = Math.hypot(p.x - this.bomb.x, p.y - this.bomb.y);
          if (d < 8.5) {
            p.hp = 0;
            p.alive = false;
          }
        }
        this.endDefusalRound('T', 'TARGET DESTROYED — C4 DETONATED');
      }
    }
  }

  private checkDefusalElimination(dt: number): void {
    if (this.phase !== 'live') return;
    let ctAlive = 0;
    let tAlive = 0;
    let hasHuman = false;
    let aliveHumans = 0;
    for (const p of this.players) {
      if (!p.isBot && !p.disconnected) {
        hasHuman = true;
        if (p.alive) aliveHumans++;
      }
      if (!p.alive) continue;
      if (p.team === 'CT') ctAlive++;
      else if (p.team === 'T') tAlive++;
    }
    if (ctAlive === 0) {
      this.noHumanTimer = 0;
      this.endDefusalRound('T', 'TERRORISTS ELIMINATED ALL CTs');
      return;
    }
    if (tAlive === 0 && this.bomb.status !== 'planted') {
      this.noHumanTimer = 0;
      this.endDefusalRound('CT', 'COUNTER-TERRORISTS ELIMINATED ALL Ts');
      return;
    }

    // If humans are in the match and all humans are dead, finish the round after a brief 1.2s beat
    if (hasHuman && aliveHumans === 0) {
      this.noHumanTimer += dt;
      if (this.noHumanTimer >= 1.2) {
        this.noHumanTimer = 0;
        const winner: 'CT' | 'T' =
          tAlive > ctAlive
            ? 'T'
            : ctAlive > tAlive
              ? 'CT'
              : this.bomb.status === 'planted' && tAlive > 0
                ? 'T'
                : 'CT';
        this.endDefusalRound(
          winner,
          winner === 'T'
            ? 'ALL PLAYERS DOWN — TERRORISTS CLAIM ROUND'
            : 'ALL PLAYERS DOWN — COUNTER-TERRORISTS CLAIM ROUND'
        );
      }
    } else {
      this.noHumanTimer = 0;
    }
  }

  private endDefusalRound(winner: 'CT' | 'T', reason: string): void {
    if (this.phase !== 'live') return;
    this.phase = 'roundEnd';
    this.phaseTimer = 4.2;
    if (winner === 'CT') this.ctScore++;
    else this.tScore++;

    this.bannerText = winner === 'CT' ? 'COUNTER-TERRORISTS WIN' : 'TERRORISTS WIN';
    this.bannerSub = reason;

    // Economy rewards ($3250 win / $1900 loss)
    for (const p of this.players) {
      const reward = p.team === winner ? 3250 : 1900;
      p.money = Math.min(16000, p.money + reward);
    }

    const self = this.getSelf();
    strikeAudio.playRoundEnd(self?.team === winner);
  }

  private applyLocalShotFeedback(p: PlayerState): void {
    const def = WEAPONS[p.activeWeapon];
    p.fireCooldown = 1 / def.fireRate;
    p.muzzleFlash = 0.055;
    p.recoilPitch = Math.min(0.14, p.recoilPitch + def.recoilKick);
    p.recoilBloom = Math.min(0.12, p.recoilBloom + def.recoilSpread);
    const a = p.ammo[p.activeWeapon];
    if (a && def.magSize > 0) {
      a.mag = Math.max(0, a.mag - 1);
      if (a.mag === 0 && a.reserve > 0) this.startReload(p);
    }
    if (def.canScope && p.scopeLevel > 0) {
      p.scopeLevel = 0; // Unscope AWP after shot
    }
    strikeAudio.playGunshot(def.id, 0);
  }

  private fireWeapon(shooter: PlayerState): void {
    const def = WEAPONS[shooter.activeWeapon];
    if (def.isBomb || def.isGrenade) return;

    const a = shooter.ammo[shooter.activeWeapon];
    if (!def.isMelee) {
      if (!a || a.mag <= 0) {
        this.startReload(shooter);
        return;
      }
      a.mag--;
      if (a.mag === 0 && a.reserve > 0) {
        this.startReload(shooter);
      }
    }

    const speed = Math.hypot(shooter.vx, shooter.vy);
    const spread = computeWeaponSpread(shooter, speed);
    const yawErr = (Math.random() - 0.5) * 2 * spread;
    const pitchErr = (Math.random() - 0.5) * 1.4 * spread;

    const shotYaw = shooter.yaw + yawErr;
    const shotPitch = shooter.pitch + shooter.recoilPitch + pitchErr;

    // Apply recoil & cooldown
    shooter.fireCooldown = 1 / def.fireRate;
    shooter.muzzleFlash = 0.055;
    shooter.lastFiredAt = this.nowSec;
    shooter.spottedTimer = 2.5; // Firing reveals on enemy radar!
    shooter.recoilPitch = Math.min(0.14, shooter.recoilPitch + def.recoilKick);
    shooter.recoilBloom = Math.min(0.12, shooter.recoilBloom + def.recoilSpread);
    if (def.canScope && shooter.scopeLevel > 0) {
      shooter.scopeLevel = 0;
    }

    // Play positional gunshot sound
    const viewer = this.getViewer();
    const listenDist = shooter.id === viewer.id ? 0 : Math.hypot(shooter.x - viewer.x, shooter.y - viewer.y);
    strikeAudio.playGunshot(def.id, listenDist);
    if (this.isHost) {
      this.sendNet({ t: 's16-ev', kind: 'sound', sound: `gun:${def.id}`, sx: shooter.x, sy: shooter.y });
    }

    const dx = Math.cos(shotYaw);
    const dy = Math.sin(shotYaw);
    const eyeZ = 0.5 + shooter.z * 0.55 - (shooter.crouch ? 0.17 : 0);

    // Wall hit distance
    const wallHit = castWallRay(this.map, shooter.x, shooter.y, dx, dy, def.range);
    let bestDist = Math.min(def.range, wallHit.dist);
    let hitPlayer: PlayerState | null = null;
    let isHeadshot = false;

    // Match renderer's exact vertical projection slope for accurate head/body hits
    const fovDeg = shooter.scopeLevel === 2 ? 17 : shooter.scopeLevel === 1 ? 34 : 74;
    const slopePerUnit = (shotPitch * 360 * 0.72) / ((640 * 0.5) / Math.tan((fovDeg * Math.PI) / 360));

    for (const target of this.players) {
      if (!target.alive || target.id === shooter.id) continue;
      if (shooter.team !== 'FFA' && target.team === shooter.team) continue;

      const toX = target.x - shooter.x;
      const toY = target.y - shooter.y;
      const proj = toX * dx + toY * dy;
      if (proj < 0.15 || proj >= bestDist) continue;

      const perpSq = toX * toX + toY * toY - proj * proj;
      const hitRadius = def.isMelee ? 0.52 : 0.34;
      if (perpSq > hitRadius * hitRadius) continue;

      // Vertical hitbox check
      const hitZ = eyeZ + slopePerUnit * proj;
      const bodyTop = target.z + (target.crouch ? 0.65 : 0.90);
      const headBottom = target.z + (target.crouch ? 0.44 : 0.64);

      if (hitZ >= target.z - 0.15 && hitZ <= bodyTop + 0.12) {
        bestDist = proj;
        hitPlayer = target;
        // Tighter horizontal radius for clean headshot detection
        const perp = Math.sqrt(Math.max(0, perpSq));
        isHeadshot = hitZ >= headBottom && perp <= 0.22;
      }
    }

    const endX = shooter.x + dx * bestDist;
    const endY = shooter.y + dy * bestDist;
    const endZ = Math.max(0.05, Math.min(1.1, eyeZ + slopePerUnit * bestDist));

    if (!def.isMelee) {
      const trColor = def.id === 'awp' ? '#fef08a' : '#fde68a';
      this.spawnTracer(
        shooter.x + dx * 0.35,
        shooter.y + dy * 0.35,
        eyeZ - 0.06,
        endX,
        endY,
        endZ,
        trColor,
        def.id === 'awp'
      );
      if (this.isHost) {
        this.sendNet({
          t: 's16-ev',
          kind: 'tracer',
          x1: shooter.x + dx * 0.35,
          y1: shooter.y + dy * 0.35,
          z1: eyeZ - 0.06,
          x2: endX,
          y2: endY,
          z2: endZ,
          color: trColor,
          thick: def.id === 'awp'
        });
      }
    }

    if (hitPlayer) {
      this.applyDamage(shooter, hitPlayer, def.damage, def.headMult, def.armorPen, isHeadshot, def.shortName, def.killReward);
      this.spawnImpact(endX, endY, endZ, '#ef4444', 6);
    } else if (!def.isMelee && wallHit.dist <= def.range) {
      this.spawnImpact(endX, endY, endZ, '#fde047', 4);
    }
  }

  private applyDamage(
    attacker: PlayerState,
    victim: PlayerState,
    baseDmg: number,
    headMult: number,
    armorPen: number,
    headshot: boolean,
    weaponName: string,
    killReward: number
  ): void {
    if (victim.spawnProtect > 0) return;

    let dmg = baseDmg * (headshot ? headMult : 1);
    if (victim.armor > 0) {
      const armorReduction = headshot ? 0.15 : 0.35;
      const effectivePen = Math.max(armorPen, 1 - armorReduction);
      const hpDmg = dmg * effectivePen;
      const armorDmg = Math.min(victim.armor, (dmg - hpDmg) * 0.8 + 6);
      victim.armor = Math.max(0, Math.round(victim.armor - armorDmg));
      dmg = hpDmg;
    }

    victim.hp = Math.max(0, Math.round(victim.hp - dmg));
    victim.hurtFlash = 0.85;
    victim.hurtAngle = Math.atan2(attacker.y - victim.y, attacker.x - victim.x);

    attacker.hitMarker = 0.35;
    attacker.hitMarkerHead = headshot;
    if (attacker.id === this.selfId) {
      if (headshot) strikeAudio.playHeadshot();
      else strikeAudio.playHit();
    } else if (this.isHost && !attacker.isBot) {
      this.sendNet({ t: 's16-ev', kind: 'hit', targetId: attacker.id, head: headshot });
    }

    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deaths++;
      victim.scopeLevel = 0;
      victim.respawnTimer = 2.4;

      // Drop bomb if carrier dies
      if (victim.hasBomb && this.bomb.status === 'carried') {
        victim.hasBomb = false;
        this.bomb.status = 'dropped';
        this.bomb.carrierId = null;
        this.bomb.x = victim.x;
        this.bomb.y = victim.y;
        this.invalidateBotPaths();
      }

      attacker.kills++;
      attacker.money = Math.min(16000, attacker.money + killReward);

      this.killFeed.unshift({
        id: this.nextId++,
        killerName: attacker.name,
        killerTeam: attacker.team,
        victimName: victim.name,
        victimTeam: victim.team,
        weapon: weaponName,
        headshot,
        time: this.nowSec
      });
      if (this.killFeed.length > 6) this.killFeed.length = 6;

      // Score tracking for TDM & Aim FFA
      if (this.mode === 'Team Deathmatch') {
        if (attacker.team === 'CT') this.ctScore++;
        else if (attacker.team === 'T') this.tScore++;
        if (this.ctScore >= this.scoreTarget || this.tScore >= this.scoreTarget) {
          this.phase = 'matchOver';
          this.winnerText =
            this.ctScore >= this.scoreTarget
              ? 'COUNTER-TERRORISTS WIN TDM!'
              : 'TERRORISTS WIN TDM!';
        }
      } else if (this.mode === 'Aim FFA') {
        if (attacker.kills >= this.scoreTarget) {
          this.phase = 'matchOver';
          this.winnerText = `${attacker.name.toUpperCase()} WINS AIM FFA!`;
        }
      }
    }
  }

  private throwGrenade(p: PlayerState, kind: 'flash' | 'smoke'): void {
    if (kind === 'flash' && !p.hasFlash) return;
    if (kind === 'smoke' && !p.hasSmoke) return;
    if (kind === 'flash') p.hasFlash = false;
    else p.hasSmoke = false;

    const speed = 10.5;
    this.grenades.push({
      id: this.nextId++,
      kind,
      ownerId: p.id,
      x: p.x + Math.cos(p.yaw) * 0.4,
      y: p.y + Math.sin(p.yaw) * 0.4,
      z: 0.55,
      vx: Math.cos(p.yaw) * speed,
      vy: Math.sin(p.yaw) * speed,
      vz: 2.3 + p.pitch * 3.5,
      fuse: kind === 'flash' ? 1.25 : 1.4
    });

    p.activeWeapon = p.primary || p.secondary;
    p.fireCooldown = 0.45;
  }

  private stepGrenades(dt: number): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;

      const nx = g.x + g.vx * dt;
      const ny = g.y + g.vy * dt;
      const colX = resolvePlayerCollision(this.map, nx, g.y, 0.14);
      if (Math.abs(colX.x - nx) > 0.01) g.vx *= -0.55;
      else g.x = nx;

      const colY = resolvePlayerCollision(this.map, g.x, ny, 0.14);
      if (Math.abs(colY.y - ny) > 0.01) g.vy *= -0.55;
      else g.y = ny;

      g.z += g.vz * dt;
      g.vz -= 8.5 * dt;
      if (g.z <= 0.08) {
        g.z = 0.08;
        g.vz = Math.abs(g.vz) * 0.42;
        g.vx *= 0.72;
        g.vy *= 0.72;
      }

      if (g.fuse <= 0) {
        this.grenades.splice(i, 1);
        if (g.kind === 'smoke') {
          this.smokes.push({
            id: this.nextId++,
            x: g.x,
            y: g.y,
            radius: 2.15,
            life: 13.0,
            maxLife: 13.0
          });
          this.emitSound('smoke');
        } else {
          // Flashbang whiteout for players with LOS looking toward flash
          this.emitSound('flash');
          for (const p of this.players) {
            if (!p.alive) continue;
            const d = Math.hypot(p.x - g.x, p.y - g.y);
            if (d > 11) continue;
            if (!hasLineOfSight(this.map, p.x, p.y, g.x, g.y)) continue;
            const angToFlash = Math.atan2(g.y - p.y, g.x - p.x);
            const lookDot = Math.cos(normalizeAngle(angToFlash - p.yaw));
            const intensity = Math.max(0.22, (lookDot + 0.5) / 1.5) * Math.max(0.25, 1 - d / 12);
            p.flashAlpha = Math.min(1.0, p.flashAlpha + intensity * 1.15);
            if (this.isHost && !p.isBot && p.id !== this.selfId) {
              this.sendNet({ t: 's16-ev', kind: 'flash', targetId: p.id, amount: intensity * 1.15 });
            }
          }
        }
      }
    }

    for (let i = this.smokes.length - 1; i >= 0; i--) {
      this.smokes[i].life -= dt;
      if (this.smokes[i].life <= 0) this.smokes.splice(i, 1);
    }
  }

  // --- SMART TACTICAL AI BOTS ---
  private botBuyGear(p: PlayerState): void {
    if (p.money >= 650 && p.armor < 100) this.executeBuy(p, 'kevlar');
    if (!p.primary) {
      if (p.money >= 4750 && Math.random() < 0.2) this.executeBuy(p, 'awp');
      else if (p.team === 'T' && p.money >= 2700) this.executeBuy(p, 'ak47');
      else if (p.team === 'CT' && p.money >= 3100) this.executeBuy(p, 'm4a1');
      else if (p.money >= 2700) this.executeBuy(p, 'ak47');
      else if (p.money >= 1500) this.executeBuy(p, 'mp5');
      else if (p.money >= 700 && p.secondary !== 'deagle') this.executeBuy(p, 'deagle');
    }
    if (p.money >= 300 && !p.hasSmoke && Math.random() < 0.35) this.executeBuy(p, 'smoke');
    if (p.money >= 200 && !p.hasFlash && Math.random() < 0.3) this.executeBuy(p, 'flash');
  }

  private invalidateBotPaths(): void {
    for (const p of this.players) {
      if (p.isBot) {
        p.botRepathTimer = 0;
        p.botRoamX = undefined;
        p.botRoamY = undefined;
      }
    }
  }

  private assignBotRole(p: PlayerState, slotIdx = 0): void {
    if (this.mode === 'Bomb Defusal 5v5') {
      if (p.team === 'T') {
        const mainRush: 'rushA' | 'rushB' = this.tAttackSite === 'A' ? 'rushA' : 'rushB';
        if (p.hasBomb) {
          p.botRole = mainRush;
        } else {
          // Escorts push the same site as the bomb carrier; 1 lurker plays mid
          p.botRole = slotIdx % 4 === 3 ? 'mid' : mainRush;
        }
      } else {
        const ctRoles: Array<'defendA' | 'defendB' | 'mid'> = [
          'defendA',
          'defendB',
          'mid',
          'defendA',
          'defendB'
        ];
        p.botRole = ctRoles[(slotIdx + this.roundNumber) % ctRoles.length];
      }
    } else {
      p.botRole = 'roam';
    }
    p.botPath = [];
    p.botPathIdx = 0;
    p.botRepathTimer = Math.random() * 0.3;
    p.botStuckTimer = 0;
    p.botLastX = p.x;
    p.botLastY = p.y;
    p.botRoamX = undefined;
    p.botRoamY = undefined;
    p.botStrafeDir = Math.random() < 0.5 ? 1 : -1;
    p.botStrafeTimer = 0.8 + Math.random() * 1.2;
    p.botReactionTimer = 0;
  }

  private hasUsableWeaponAmmo(p: PlayerState, w: WeaponId): boolean {
    const def = WEAPONS[w];
    if (!def) return false;
    if (def.isMelee) return true;
    if (def.isGrenade || def.isBomb) return false;
    const a = p.ammo[w];
    return Boolean(a && (a.mag > 0 || a.reserve > 0));
  }

  private switchBotToBestWeapon(p: PlayerState): void {
    if (p.primary && this.hasUsableWeaponAmmo(p, p.primary)) {
      if (p.activeWeapon !== p.primary) this.applyWeaponSwitch(p, p.primary);
      return;
    }
    if (this.hasUsableWeaponAmmo(p, p.secondary)) {
      if (p.activeWeapon !== p.secondary) this.applyWeaponSwitch(p, p.secondary);
      return;
    }
    if (p.activeWeapon !== 'knife') {
      this.applyWeaponSwitch(p, 'knife');
    }
  }

  private ensureBotWeapon(p: PlayerState, inCombat: boolean): void {
    const def = WEAPONS[p.activeWeapon];
    if (!def || def.isGrenade || def.isBomb) {
      this.switchBotToBestWeapon(p);
      return;
    }
    if (def.isMelee) {
      if (
        (p.primary && this.hasUsableWeaponAmmo(p, p.primary)) ||
        this.hasUsableWeaponAmmo(p, p.secondary)
      ) {
        this.switchBotToBestWeapon(p);
      }
      return;
    }
    const a = p.ammo[p.activeWeapon];
    if (!a || (a.mag <= 0 && a.reserve <= 0)) {
      // Out of ammo on current gun -> fall back cleanly to pistol or knife
      this.switchBotToBestWeapon(p);
      return;
    }
    if (p.reloadTimer > 0) return;
    if (a.mag <= 0 && a.reserve > 0) {
      this.startReload(p);
    } else if (!inCombat && a.mag < Math.ceil(def.magSize * 0.4) && a.reserve > 0) {
      this.startReload(p);
    }
  }

  private findNearestEnemy(p: PlayerState, maxDist = Infinity, spottedOnly = false): PlayerState | null {
    let nearest: PlayerState | null = null;
    let bestD = maxDist;
    for (const other of this.players) {
      if (!other.alive || other.id === p.id) continue;
      if (p.team !== 'FFA' && other.team === p.team) continue;
      if (spottedOnly && other.spottedTimer <= 0) continue;
      const d = Math.hypot(other.x - p.x, other.y - p.y);
      if (d < bestD) {
        bestD = d;
        nearest = other;
      }
    }
    return nearest;
  }

  private pickOpenPointNear(cx: number, cy: number, radius: number): { x: number; y: number } {
    for (let attempt = 0; attempt < 14; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      const tx = Math.floor(cx + Math.cos(ang) * r);
      const ty = Math.floor(cy + Math.sin(ang) * r);
      if (!isSolidTile(this.map, tx, ty)) {
        return { x: tx + 0.5, y: ty + 0.5 };
      }
    }
    return { x: cx, y: cy };
  }

  private pickRoamPoint(p: PlayerState, preferredTag?: 'A' | 'B' | 'mid'): { x: number; y: number } {
    const wps = this.map.waypoints;
    const pool = preferredTag ? wps.filter((w) => w.tag === preferredTag) : wps;
    const list = pool.length > 0 ? pool : wps;
    if (list.length === 0) return { x: this.map.w * 0.5, y: this.map.h * 0.5 };
    let chosen = list[Math.floor(Math.random() * list.length)];
    for (let i = 0; i < 6; i++) {
      const cand = list[Math.floor(Math.random() * list.length)];
      if (Math.hypot(cand.x - p.x, cand.y - p.y) >= 4.0) {
        chosen = cand;
        break;
      }
    }
    return { x: chosen.x, y: chosen.y };
  }

  private pickBotDestination(p: PlayerState): { x: number; y: number } {
    // --- TDM / AIM FFA: constantly hunt nearest enemy or roam across bombsites & mid ---
    if (this.mode !== 'Bomb Defusal 5v5') {
      const enemy = this.findNearestEnemy(p);
      if (enemy) {
        return { x: enemy.x, y: enemy.y };
      }
      if (
        p.botRoamX === undefined ||
        p.botRoamY === undefined ||
        Math.hypot(p.botRoamX - p.x, p.botRoamY - p.y) < 1.3
      ) {
        const pt = this.pickRoamPoint(p);
        p.botRoamX = pt.x;
        p.botRoamY = pt.y;
      }
      return { x: p.botRoamX, y: p.botRoamY };
    }

    // --- BOMB DEFUSAL 5v5 ---
    // 1. Bomb planted: CTs path straight to defuse, Ts guard the bomb
    if (this.bomb.status === 'planted') {
      if (p.team === 'CT') {
        return { x: this.bomb.x, y: this.bomb.y };
      }
      const distToBomb = Math.hypot(p.x - this.bomb.x, p.y - this.bomb.y);
      if (distToBomb > 4.5) {
        const guardPt = this.pickOpenPointNear(this.bomb.x, this.bomb.y, 2.4);
        p.botRoamX = guardPt.x;
        p.botRoamY = guardPt.y;
        return guardPt;
      }
      const nearbySpotted = this.findNearestEnemy(p, 8.5, true);
      if (nearbySpotted) {
        return { x: nearbySpotted.x, y: nearbySpotted.y };
      }
      if (
        p.botRoamX === undefined ||
        p.botRoamY === undefined ||
        Math.hypot(p.botRoamX - this.bomb.x, p.botRoamY - this.bomb.y) > 4.2 ||
        Math.hypot(p.botRoamX - p.x, p.botRoamY - p.y) < 0.9
      ) {
        const guardPt = this.pickOpenPointNear(this.bomb.x, this.bomb.y, 3.0);
        p.botRoamX = guardPt.x;
        p.botRoamY = guardPt.y;
      }
      return { x: p.botRoamX, y: p.botRoamY };
    }

    // 2. Bomb dropped: Ts path straight to recover C4; nearby/mid CTs contest it
    if (this.bomb.status === 'dropped') {
      if (p.team === 'T') {
        return { x: this.bomb.x, y: this.bomb.y };
      }
      const distToBomb = Math.hypot(p.x - this.bomb.x, p.y - this.bomb.y);
      if (p.botRole === 'mid' || distToBomb < 10) {
        return { x: this.bomb.x, y: this.bomb.y };
      }
    }

    // 3. T side pre-plant: bomb carrier pushes site to plant; escorts push same site
    if (p.team === 'T') {
      if (p.hasBomb) {
        const site = p.botRole === 'rushB' ? this.map.siteB : this.map.siteA;
        return { x: site.x, y: site.y };
      }

      let targetSiteId: 'A' | 'B' = this.tAttackSite;
      const carrier = this.bomb.carrierId
        ? this.players.find((pl) => pl.id === this.bomb.carrierId && pl.alive)
        : undefined;
      if (carrier) {
        if (carrier.isBot) {
          targetSiteId = carrier.botRole === 'rushB' ? 'B' : 'A';
        } else {
          const dA = Math.hypot(carrier.x - this.map.siteA.x, carrier.y - this.map.siteA.y);
          const dB = Math.hypot(carrier.x - this.map.siteB.x, carrier.y - this.map.siteB.y);
          if (Math.min(dA, dB) < 11) {
            targetSiteId = dA <= dB ? 'A' : 'B';
          }
        }
      }

      if (p.botRole === 'mid' && this.phaseTimer > 95) {
        const spotted = this.findNearestEnemy(p, 14, true);
        if (spotted) return { x: spotted.x, y: spotted.y };
        if (
          p.botRoamX === undefined ||
          p.botRoamY === undefined ||
          Math.hypot(p.botRoamX - p.x, p.botRoamY - p.y) < 1.3
        ) {
          const pt = this.pickRoamPoint(p, 'mid');
          p.botRoamX = pt.x;
          p.botRoamY = pt.y;
        }
        return { x: p.botRoamX, y: p.botRoamY };
      }

      const site = targetSiteId === 'A' ? this.map.siteA : this.map.siteB;
      const distToSite = Math.hypot(p.x - site.x, p.y - site.y);
      if (distToSite > 3.2) {
        return { x: site.x, y: site.y };
      }
      const spotted = this.findNearestEnemy(p, 14, true);
      if (spotted) return { x: spotted.x, y: spotted.y };
      if (
        p.botRoamX === undefined ||
        p.botRoamY === undefined ||
        Math.hypot(p.botRoamX - site.x, p.botRoamY - site.y) > 4.0 ||
        Math.hypot(p.botRoamX - p.x, p.botRoamY - p.y) < 0.9
      ) {
        const pt = this.pickOpenPointNear(site.x, site.y, 2.8);
        p.botRoamX = pt.x;
        p.botRoamY = pt.y;
      }
      return { x: p.botRoamX, y: p.botRoamY };
    }

    // 4. CT side pre-plant: defend assigned site / patrol mid, rotate to nearby gunfire
    const spottedEnemy = this.findNearestEnemy(p, p.botRole === 'mid' ? 18 : 11, true);
    if (spottedEnemy) {
      return { x: spottedEnemy.x, y: spottedEnemy.y };
    }

    if (p.botRole === 'defendA' || p.botRole === 'defendB') {
      const site = p.botRole === 'defendA' ? this.map.siteA : this.map.siteB;
      const distToSite = Math.hypot(p.x - site.x, p.y - site.y);
      if (distToSite > 3.6) {
        return { x: site.x, y: site.y };
      }
      if (
        p.botRoamX === undefined ||
        p.botRoamY === undefined ||
        Math.hypot(p.botRoamX - site.x, p.botRoamY - site.y) > 4.2 ||
        Math.hypot(p.botRoamX - p.x, p.botRoamY - p.y) < 0.9
      ) {
        const pt = this.pickOpenPointNear(site.x, site.y, 3.0);
        p.botRoamX = pt.x;
        p.botRoamY = pt.y;
      }
      return { x: p.botRoamX, y: p.botRoamY };
    }

    // CT mid patrol
    if (
      p.botRoamX === undefined ||
      p.botRoamY === undefined ||
      Math.hypot(p.botRoamX - p.x, p.botRoamY - p.y) < 1.3
    ) {
      const pt = Math.random() < 0.65 ? this.pickRoamPoint(p, 'mid') : this.pickRoamPoint(p);
      p.botRoamX = pt.x;
      p.botRoamY = pt.y;
    }
    return { x: p.botRoamX, y: p.botRoamY };
  }

  private canBotStrafe(p: PlayerState, dir: number): boolean {
    const ang = p.yaw + Math.PI * 0.5 * dir;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const tx1 = Math.floor(p.x + cosA * 0.45);
    const ty1 = Math.floor(p.y + sinA * 0.45);
    const tx2 = Math.floor(p.x + cosA * 0.78);
    const ty2 = Math.floor(p.y + sinA * 0.78);
    return !isSolidTile(this.map, tx1, ty1) && !isSolidTile(this.map, tx2, ty2);
  }

  private stepBotAI(p: PlayerState, dt: number): void {
    // Blinded by flashbang -> wander slightly & don't aim accurately
    if (p.flashAlpha > 0.5) {
      p.yaw = normalizeAngle(p.yaw + 1.8 * dt);
      p.botStuckTimer = 0;
      p.botLastX = p.x;
      p.botLastY = p.y;
      return;
    }

    // Find closest visible enemy (smoke blocks bot vision!)
    let target: PlayerState | null = null;
    let targetDist = 999;
    for (const other of this.players) {
      if (!other.alive || other.id === p.id) continue;
      if (p.team !== 'FFA' && other.team === p.team) continue;
      const d = Math.hypot(other.x - p.x, other.y - p.y);
      if (d > 24 || d >= targetDist) continue;
      if (hasLineOfSight(this.map, p.x, p.y, other.x, other.y, this.smokes)) {
        target = other;
        targetDist = d;
      }
    }

    // Keep weapon valid, reload cleanly when empty, switch to pistol/knife if dry
    this.ensureBotWeapon(p, target !== null);

    // Pause movement when planting or defusing
    if (
      (this.bomb.planterId === p.id && this.bomb.plantProgress > 0) ||
      (this.bomb.defuserId === p.id && this.bomb.defuseProgress > 0)
    ) {
      p.vx = 0;
      p.vy = 0;
      p.crouch = true;
      p.botStuckTimer = 0;
      p.botLastX = p.x;
      p.botLastY = p.y;
      return;
    }
    p.crouch = false;

    const def = WEAPONS[p.activeWeapon];
    const moveSpeed = 3.75 * def.moveSpeedMult;

    if (target) {
      // Combat mode: reset nav timers so bot immediately repaths cleanly if target breaks LOS
      p.botStuckTimer = 0;
      p.botLastX = p.x;
      p.botLastY = p.y;
      p.botRepathTimer = 0;

      const desiredYaw = Math.atan2(target.y - p.y, target.x - p.x);
      p.yaw = lerpAngle(p.yaw, desiredYaw, Math.min(1, dt * 9.0));
      p.pitch = 0.015; // head-level aim

      if (def.isMelee) {
        // Out of ammo and wielding knife -> close distance directly into melee range
        if (targetDist > 1.2) {
          p.vx = Math.cos(desiredYaw) * moveSpeed;
          p.vy = Math.sin(desiredYaw) * moveSpeed;
          const moved = resolvePlayerCollision(this.map, p.x + p.vx * dt, p.y + p.vy * dt, 0.28);
          p.x = moved.x;
          p.y = moved.y;
          p.walkPhase += moveSpeed * dt * 2.2;
        } else {
          p.vx = 0;
          p.vy = 0;
        }
      } else {
        // Tactical wall-checked strafing during gunfights
        p.botStrafeTimer = (p.botStrafeTimer ?? 0) - dt;
        let strafeDir = p.botStrafeDir || 1;
        if (p.botStrafeTimer <= 0) {
          strafeDir = -strafeDir;
          p.botStrafeDir = strafeDir;
          p.botStrafeTimer = 0.65 + Math.random() * 0.9;
        }

        let chosenDir = 0;
        if (this.canBotStrafe(p, strafeDir)) {
          chosenDir = strafeDir;
        } else if (this.canBotStrafe(p, -strafeDir)) {
          chosenDir = -strafeDir;
          p.botStrafeDir = chosenDir;
          p.botStrafeTimer = 0.65 + Math.random() * 0.8;
        }

        if (chosenDir !== 0) {
          const strafeAng = p.yaw + Math.PI * 0.5 * chosenDir;
          const strafeSpd = p.reloadTimer > 0 ? 2.4 : targetDist < 5 ? 2.3 : 1.45;
          p.vx = Math.cos(strafeAng) * strafeSpd;
          p.vy = Math.sin(strafeAng) * strafeSpd;
          const moved = resolvePlayerCollision(this.map, p.x + p.vx * dt, p.y + p.vy * dt, 0.28);
          p.x = moved.x;
          p.y = moved.y;
          p.walkPhase += strafeSpd * dt * 2.2;
        } else {
          // Narrow doorway/corridor with walls on both sides -> hold angle cleanly instead of rubbing walls
          p.vx = 0;
          p.vy = 0;
          p.crouch = targetDist > 4.5 && p.reloadTimer <= 0;
        }
      }

      // Reaction delay + firing burst
      p.botReactionTimer = (p.botReactionTimer ?? 0) + dt;
      const angleDiff = Math.abs(normalizeAngle(desiredYaw - p.yaw));
      const inRange = targetDist <= def.range;
      if (
        inRange &&
        p.botReactionTimer > 0.22 &&
        angleDiff < 0.22 &&
        p.fireCooldown <= 0 &&
        p.reloadTimer <= 0
      ) {
        const savedYaw = p.yaw;
        p.yaw += (Math.random() - 0.5) * 0.075;
        this.fireWeapon(p);
        p.yaw = savedYaw;
      }
      return;
    }

    // --- GRID BFS NAVIGATION ---
    p.botReactionTimer = 0;

    // Stuck detection: moved < 0.15 over 0.6s -> force repath & clear stale roam target
    if (p.botLastX === undefined || p.botLastY === undefined) {
      p.botLastX = p.x;
      p.botLastY = p.y;
      p.botStuckTimer = 0;
    }
    p.botStuckTimer = (p.botStuckTimer ?? 0) + dt;
    let stuckRepath = false;
    if (p.botStuckTimer >= 0.6) {
      const movedDist = Math.hypot(p.x - p.botLastX, p.y - p.botLastY);
      p.botStuckTimer = 0;
      p.botLastX = p.x;
      p.botLastY = p.y;
      if (movedDist < 0.15) {
        stuckRepath = true;
        p.botRoamX = undefined;
        p.botRoamY = undefined;
      }
    }

    // Direct close-range objective finish (defuse planted C4 or pick up dropped C4)
    if (
      this.mode === 'Bomb Defusal 5v5' &&
      this.bomb.status === 'planted' &&
      p.team === 'CT' &&
      Math.hypot(this.bomb.x - p.x, this.bomb.y - p.y) < 1.55 &&
      hasLineOfSight(this.map, p.x, p.y, this.bomb.x, this.bomb.y)
    ) {
      // Already in defuse range -> stop and let stepBombLogic defuse cleanly
      p.vx = 0;
      p.vy = 0;
      p.botStuckTimer = 0;
      p.botLastX = p.x;
      p.botLastY = p.y;
      return;
    }

    // Periodic repath (~0.75s) or on path exhaustion / stuck
    p.botRepathTimer = (p.botRepathTimer ?? 0) - dt;
    const pathDone = !p.botPath || p.botPath.length === 0 || (p.botPathIdx ?? 0) >= p.botPath.length;
    if (stuckRepath || pathDone || p.botRepathTimer <= 0) {
      const dest = this.pickBotDestination(p);
      p.botPath = findGridPath(this.map, p.x, p.y, dest.x, dest.y);
      p.botPathIdx = 0;
      p.botRepathTimer = 0.65 + Math.random() * 0.22;
    }

    const path = p.botPath;
    if (!path || path.length === 0) {
      p.vx = 0;
      p.vy = 0;
      return;
    }

    let idx = p.botPathIdx ?? 0;
    while (idx < path.length && Math.hypot(path[idx].x - p.x, path[idx].y - p.y) < 0.45) {
      idx++;
    }
    p.botPathIdx = idx;

    if (idx >= path.length) {
      // Reached destination (e.g., T carrier arriving on bombsite to plant)
      p.vx = 0;
      p.vy = 0;
      return;
    }

    const nextNode = path[idx];
    const moveYaw = Math.atan2(nextNode.y - p.y, nextNode.x - p.x);
    p.yaw = lerpAngle(p.yaw, moveYaw, Math.min(1, dt * 8.0));
    p.pitch = 0;

    p.vx = Math.cos(moveYaw) * moveSpeed;
    p.vy = Math.sin(moveYaw) * moveSpeed;
    const moved = resolvePlayerCollision(this.map, p.x + p.vx * dt, p.y + p.vy * dt, 0.28);
    p.x = moved.x;
    p.y = moved.y;
    p.walkPhase += moveSpeed * dt * 2.1;
  }

  private stepClientInterpolation(dt: number): void {
    for (const p of this.players) {
      this.tickPlayerTimers(p, dt);
      if (p.id === this.selfId) continue;
      const tgt = this.remoteTargets.get(p.id);
      if (!tgt) continue;
      const k = Math.min(1, dt * 16);
      const oldX = p.x;
      const oldY = p.y;
      p.x += (tgt.x - p.x) * k;
      p.y += (tgt.y - p.y) * k;
      p.z += (tgt.z - p.z) * k;
      p.yaw = lerpAngle(p.yaw, tgt.yaw, k);
      p.pitch += (tgt.pitch - p.pitch) * k;
      const moved = Math.hypot(p.x - oldX, p.y - oldY);
      if (moved > 0.005) p.walkPhase += moved * 2.4;
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      this.smokes[i].life -= dt;
      if (this.smokes[i].life <= 0) this.smokes.splice(i, 1);
    }
  }

  private stepVisualEffects(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dt;
      if (this.tracers[i].life <= 0) this.tracers.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z = Math.max(0.02, pt.z + pt.vz * dt);
      pt.vz -= 6.5 * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
  }

  private spawnTracer(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    color: string,
    thick: boolean
  ): void {
    this.tracers.push({
      id: this.nextId++,
      x1,
      y1,
      z1,
      x2,
      y2,
      z2,
      life: thick ? 0.2 : 0.09,
      maxLife: thick ? 0.2 : 0.09,
      color,
      thick
    });
  }

  private spawnImpact(x: number, y: number, z: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * 2.6,
        vy: (Math.random() - 0.5) * 2.6,
        vz: 0.6 + Math.random() * 1.8,
        life: 0.22 + Math.random() * 0.16,
        maxLife: 0.38,
        color,
        size: 0.045
      });
    }
  }

  private emitSound(sound: string): void {
    this.playNamedSound(sound, 0);
    if (this.isHost) {
      this.sendNet({ t: 's16-ev', kind: 'sound', sound });
    }
  }

  private playNamedSound(sound: string, dist: number): void {
    if (sound.startsWith('gun:')) {
      strikeAudio.playGunshot(sound.slice(4), dist);
    } else if (sound === 'bomb-beep') {
      strikeAudio.playBombBeep(false);
    } else if (sound === 'bomb-urgent') {
      strikeAudio.playBombBeep(true);
    } else if (sound === 'explosion') {
      strikeAudio.playExplosion();
    } else if (sound === 'flash') {
      strikeAudio.playFlashbang();
    } else if (sound === 'smoke') {
      strikeAudio.playSmokeHiss();
    }
  }

  // --- NETWORKING ---
  private remoteUseFlags = new Map<string, boolean>();

  private sendNet(packet: NetPacket): void {
    try {
      void window.lanforge?.lan?.sendGamePacket(packet);
    } catch {
      // Ignore offline/solo errors
    }
  }

  private broadcastSnapshot(): void {
    const snap: NetPacket = {
      t: 's16-snap',
      seq: ++this.snapSeq,
      phase: this.phase,
      roundNumber: this.roundNumber,
      ctScore: this.ctScore,
      tScore: this.tScore,
      phaseTimer: Math.round(this.phaseTimer * 10) / 10,
      buyTimeLeft: Math.round(this.buyTimeLeft * 10) / 10,
      bannerText: this.bannerText,
      bannerSub: this.bannerSub,
      winnerText: this.winnerText,
      bomb: {
        s: this.bomb.status,
        x: Math.round(this.bomb.x * 100) / 100,
        y: Math.round(this.bomb.y * 100) / 100,
        site: this.bomb.site,
        cid: this.bomb.carrierId,
        ft: Math.round(this.bomb.fuseTimer * 10) / 10,
        pp: Math.round(this.bomb.plantProgress * 100) / 100,
        dp: Math.round(this.bomb.defuseProgress * 100) / 100
      },
      smokes: this.smokes.map((s) => ({
        id: s.id,
        x: Math.round(s.x * 100) / 100,
        y: Math.round(s.y * 100) / 100,
        r: s.radius,
        l: Math.round(s.life * 10) / 10,
        ml: s.maxLife
      })),
      grenades: this.grenades.map((g) => ({
        id: g.id,
        k: g.kind,
        x: Math.round(g.x * 100) / 100,
        y: Math.round(g.y * 100) / 100,
        z: Math.round(g.z * 100) / 100
      })),
      players: this.players.map((p) => {
        const a = p.ammo[p.activeWeapon];
        return {
          id: p.id,
          n: p.name,
          tm: p.team,
          b: p.isBot,
          c: p.avatarColor,
          x: Math.round(p.x * 100) / 100,
          y: Math.round(p.y * 100) / 100,
          z: Math.round(p.z * 100) / 100,
          yw: Math.round(p.yaw * 1000) / 1000,
          pt: Math.round(p.pitch * 1000) / 1000,
          cr: p.crouch,
          wk: p.walking,
          hp: p.hp,
          ar: p.armor,
          al: p.alive,
          mn: p.money,
          k: p.kills,
          d: p.deaths,
          pr: p.primary,
          sc: p.secondary,
          fl: p.hasFlash,
          sm: p.hasSmoke,
          bm: p.hasBomb,
          aw: p.activeWeapon,
          mg: a ? a.mag : 0,
          rs: a ? a.reserve : 0,
          rl: Math.round(p.reloadTimer * 10) / 10,
          sl: p.scopeLevel,
          mf: p.muzzleFlash > 0 ? 1 : 0,
          rt: Math.round(p.respawnTimer * 10) / 10
        };
      }),
      killFeed: this.killFeed
    };
    this.sendNet(snap);
  }

  public handlePacket(fromId: string, raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const pkt = raw as NetPacket;

    if (this.isHost) {
      if (pkt.t === 's16-input') {
        const p = this.players.find((pl) => pl.id === fromId);
        if (!p || !p.alive || this.phase === 'freeze') return;
        const clamped = resolvePlayerCollision(this.map, pkt.x, pkt.y, 0.28);
        p.vx = (clamped.x - p.x) * 25;
        p.vy = (clamped.y - p.y) * 25;
        p.x = clamped.x;
        p.y = clamped.y;
        p.z = Math.max(0, Math.min(1.2, pkt.z));
        p.yaw = pkt.yaw;
        p.pitch = Math.max(-0.52, Math.min(0.52, pkt.pitch));
        p.crouch = pkt.crouch;
        p.walking = pkt.walking;
        this.remoteUseFlags.set(fromId, pkt.use);
      } else if (pkt.t === 's16-action') {
        const p = this.players.find((pl) => pl.id === fromId);
        if (!p || !p.alive) return;
        if (pkt.yaw !== undefined) p.yaw = pkt.yaw;
        if (pkt.pitch !== undefined) p.pitch = pkt.pitch;
        if (pkt.kind === 'fire' && this.phase === 'live' && p.fireCooldown <= 0 && p.reloadTimer <= 0) {
          this.fireWeapon(p);
        } else if (pkt.kind === 'reload') {
          this.startReload(p);
        } else if (pkt.kind === 'switch' && pkt.weapon) {
          this.applyWeaponSwitch(p, pkt.weapon);
        } else if (pkt.kind === 'buy' && pkt.buyItem) {
          this.executeBuy(p, pkt.buyItem);
        } else if (pkt.kind === 'scope' && WEAPONS[p.activeWeapon].canScope) {
          p.scopeLevel = ((p.scopeLevel + 1) % 3) as 0 | 1 | 2;
        } else if (pkt.kind === 'throw' && pkt.weapon && this.phase === 'live') {
          this.throwGrenade(p, pkt.weapon === 'flash' ? 'flash' : 'smoke');
        }
      } else if (pkt.t === 's16-rematch') {
        this.resetMatch();
      }
      return;
    }

    // Client-side packet handling
    if (pkt.t === 's16-snap') {
      if (pkt.seq < this.snapSeq) return;
      const isFirstSnap = !this.hasReceivedSnap;
      this.hasReceivedSnap = true;
      this.snapSeq = pkt.seq;
      const prevRound = this.roundNumber;
      this.phase = pkt.phase;
      this.roundNumber = pkt.roundNumber;
      this.ctScore = pkt.ctScore;
      this.tScore = pkt.tScore;
      this.phaseTimer = pkt.phaseTimer;
      this.buyTimeLeft = pkt.buyTimeLeft;
      this.bannerText = pkt.bannerText;
      this.bannerSub = pkt.bannerSub;
      this.winnerText = pkt.winnerText;
      this.killFeed = pkt.killFeed;

      this.bomb.status = pkt.bomb.s;
      this.bomb.x = pkt.bomb.x;
      this.bomb.y = pkt.bomb.y;
      this.bomb.site = pkt.bomb.site;
      this.bomb.carrierId = pkt.bomb.cid;
      this.bomb.fuseTimer = pkt.bomb.ft;
      this.bomb.plantProgress = pkt.bomb.pp;
      this.bomb.defuseProgress = pkt.bomb.dp;

      this.smokes = pkt.smokes.map((s) => ({
        id: s.id,
        x: s.x,
        y: s.y,
        radius: s.r,
        life: s.l,
        maxLife: s.ml
      }));
      this.grenades = pkt.grenades.map((g) => ({
        id: g.id,
        kind: g.k,
        ownerId: '',
        x: g.x,
        y: g.y,
        z: g.z,
        vx: 0,
        vy: 0,
        vz: 0,
        fuse: 1
      }));

      for (const sp of pkt.players) {
        let p = this.players.find((pl) => pl.id === sp.id);
        if (!p) {
          p = {
            id: sp.id,
            name: sp.n,
            team: sp.tm,
            isBot: sp.b,
            avatarColor: sp.c,
            x: sp.x,
            y: sp.y,
            z: sp.z,
            vz: 0,
            vx: 0,
            vy: 0,
            yaw: sp.yw,
            pitch: sp.pt,
            crouch: sp.cr,
            walking: sp.wk,
            walkPhase: 0,
            hp: sp.hp,
            armor: sp.ar,
            alive: sp.al,
            spawnProtect: 0,
            respawnTimer: sp.rt,
            money: sp.mn,
            kills: sp.k,
            deaths: sp.d,
            primary: sp.pr,
            secondary: sp.sc,
            hasFlash: sp.fl,
            hasSmoke: sp.sm,
            hasBomb: sp.bm,
            activeWeapon: sp.aw,
            ammo: { [sp.aw]: { mag: sp.mg, reserve: sp.rs } },
            reloadTimer: sp.rl,
            fireCooldown: 0,
            recoilBloom: 0,
            recoilPitch: 0,
            scopeLevel: sp.sl,
            muzzleFlash: sp.mf ? 0.05 : 0,
            hurtFlash: 0,
            hurtAngle: 0,
            flashAlpha: 0,
            hitMarker: 0,
            hitMarkerHead: false,
            lastFiredAt: 0,
            spottedTimer: 0
          };
          this.players.push(p);
        } else {
          const wasDead = !p.alive;
          const tookDamage = sp.hp < p.hp;
          p.hp = sp.hp;
          p.armor = sp.ar;
          p.alive = sp.al;
          p.money = sp.mn;
          p.kills = sp.k;
          p.deaths = sp.d;
          p.primary = sp.pr;
          p.secondary = sp.sc;
          p.hasFlash = sp.fl;
          p.hasSmoke = sp.sm;
          p.hasBomb = sp.bm;
          p.activeWeapon = sp.aw;
          p.ammo[sp.aw] = { mag: sp.mg, reserve: sp.rs };
          p.reloadTimer = sp.rl;
          p.respawnTimer = sp.rt;
          if (sp.mf) {
            p.muzzleFlash = 0.06;
            p.spottedTimer = 2.0;
          }

          if (p.id === this.selfId) {
            if (tookDamage && !isFirstSnap) p.hurtFlash = 0.75;
            // Force-snap on first snapshot (rejoin/join), round reset, respawn, or major desync
            if (
              isFirstSnap ||
              prevRound !== this.roundNumber ||
              (wasDead && sp.al) ||
              Math.hypot(p.x - sp.x, p.y - sp.y) > 2.2
            ) {
              p.x = sp.x;
              p.y = sp.y;
              p.z = sp.z;
              p.vx = 0;
              p.vy = 0;
              p.vz = 0;
              p.yaw = sp.yw;
              if (isFirstSnap) {
                p.pitch = sp.pt;
                p.crouch = sp.cr;
                p.walking = sp.wk;
                p.scopeLevel = sp.sl;
              }
            }
          } else {
            p.name = sp.n;
            p.team = sp.tm;
            p.isBot = sp.b;
            p.avatarColor = sp.c;
            p.crouch = sp.cr;
            p.walking = sp.wk;
            p.scopeLevel = sp.sl;
            if (isFirstSnap) {
              p.x = sp.x;
              p.y = sp.y;
              p.z = sp.z;
              p.yaw = sp.yw;
              p.pitch = sp.pt;
            }
            this.remoteTargets.set(p.id, { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yw, pitch: sp.pt });
          }
        }
      }
    } else if (pkt.t === 's16-ev') {
      if (pkt.kind === 'tracer' && pkt.x1 !== undefined && pkt.x2 !== undefined) {
        this.spawnTracer(
          pkt.x1,
          pkt.y1 || 0,
          pkt.z1 || 0.5,
          pkt.x2,
          pkt.y2 || 0,
          pkt.z2 || 0.5,
          pkt.color || '#fde68a',
          Boolean(pkt.thick)
        );
      } else if (pkt.kind === 'flash' && pkt.targetId === this.selfId) {
        const self = this.getSelf();
        if (self) self.flashAlpha = Math.min(1, self.flashAlpha + (pkt.amount || 0.8));
      } else if (pkt.kind === 'hit' && pkt.targetId === this.selfId) {
        const self = this.getSelf();
        if (self) {
          self.hitMarker = 0.35;
          self.hitMarkerHead = Boolean(pkt.head);
          if (pkt.head) strikeAudio.playHeadshot();
          else strikeAudio.playHit();
        }
      } else if (pkt.kind === 'sound' && pkt.sound) {
        const viewer = this.getViewer();
        const dist =
          pkt.sx !== undefined && pkt.sy !== undefined
            ? Math.hypot(pkt.sx - viewer.x, pkt.sy - viewer.y)
            : 0;
        this.playNamedSound(pkt.sound, dist);
      }
    }
  }

  public getHudState(): HudState {
    const self = this.getSelf() || this.players[0];
    const viewer = this.getViewer();
    const isSpectating = !self.alive && viewer.id !== self.id;
    const ammo = viewer.ammo[viewer.activeWeapon];

    let ctAlive = 0;
    let tAlive = 0;
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.team === 'CT') ctAlive++;
      else if (p.team === 'T') tAlive++;
    }

    const onSite = self.alive ? getSiteAt(this.map, self.x, self.y) : null;
    const canPlant =
      this.mode === 'Bomb Defusal 5v5' &&
      this.phase === 'live' &&
      self.alive &&
      self.hasBomb &&
      this.bomb.status === 'carried' &&
      onSite !== null;
    const canDefuse =
      this.mode === 'Bomb Defusal 5v5' &&
      this.phase === 'live' &&
      self.alive &&
      self.team === 'CT' &&
      this.bomb.status === 'planted' &&
      Math.hypot(self.x - this.bomb.x, self.y - this.bomb.y) <= 1.75;

    const scoreboard = [...this.players]
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        alive: p.alive,
        kills: p.kills,
        deaths: p.deaths,
        money: p.money,
        hasBomb: p.hasBomb,
        primary: p.primary
      }));

    return {
      mode: this.mode,
      mapId: this.map.id,
      phase: this.phase,
      roundNumber: this.roundNumber,
      roundsToWin: this.roundsToWin,
      scoreTarget: this.scoreTarget,
      ctScore: this.ctScore,
      tScore: this.tScore,
      ctAlive,
      tAlive,
      phaseTimer: Math.max(0, this.phaseTimer),
      buyTimeLeft: Math.max(0, this.buyTimeLeft),
      bannerText: this.bannerText,
      bannerSub: this.bannerSub,
      winnerText: this.winnerText,
      selfId: self.id,
      viewPlayerId: viewer.id,
      viewPlayerName: viewer.name,
      isSpectating,
      team: self.team,
      alive: self.alive,
      hp: viewer.hp,
      armor: viewer.armor,
      money: self.money,
      activeWeapon: viewer.activeWeapon,
      primary: viewer.primary,
      secondary: viewer.secondary,
      hasFlash: viewer.hasFlash,
      hasSmoke: viewer.hasSmoke,
      hasBomb: viewer.hasBomb,
      mag: ammo ? ammo.mag : 0,
      reserve: ammo ? ammo.reserve : 0,
      reloading: viewer.reloadTimer > 0,
      scopeLevel: viewer.scopeLevel,
      respawnTimer: Math.max(0, self.respawnTimer),
      canBuy: this.canPlayerBuy(self),
      bombStatus: this.bomb.status,
      bombFuse: Math.max(0, this.bomb.fuseTimer),
      bombSite: this.bomb.site,
      onSite,
      canPlant,
      canDefuse,
      plantProgress: this.bomb.plantProgress,
      defuseProgress: this.bomb.defuseProgress,
      killFeed: this.killFeed.filter((k) => this.nowSec - k.time < 7.5),
      scoreboard,
      fps: this.fps
    };
  }
}
