import type { ActiveRoomState, LobbyPlayer } from '@shared/types';
import { planAiShot } from './ai';
import { DestructibleTerrain, mulberry32 } from './terrain';
import {
  BASE_WATER_Y,
  CompactCrateSnap,
  CompactJetSnap,
  CompactProjSnap,
  CompactTankSnap,
  CrateState,
  FxEvent,
  GameMode,
  GAME_TAG,
  GRAVITY,
  HostToClientPacket,
  JetState,
  MatchPhase,
  MAX_FIRE_SPEED,
  MIN_FIRE_SPEED,
  ProjectileState,
  SimMatchConfig,
  StandingEntry,
  TankState,
  TANK_MAX_FUEL,
  TANK_MAX_HP,
  TANK_RADIUS,
  TeamId,
  TerrainOp,
  TerrainType,
  WeaponId,
  WIND_ACCEL,
  WORLD_H,
  WORLD_W
} from './types';
import { createStartingAmmo, pickCrateWeapon, WEAPONS_BY_ID } from './weapons';

const AUTO_BOT_ROSTER = [
  { name: 'Viper-AI', color: '#FB7185' },
  { name: 'Ironclad', color: '#A78BFA' },
  { name: 'Nova-Bot', color: '#34D399' }
];

const TEAM_COLORS: Record<'A' | 'B', string[]> = {
  A: ['#38BDF8', '#22D3EE', '#60A5FA', '#2DD4BF', '#818CF8'],
  B: ['#FB7185', '#F97316', '#F43F5E', '#FACC15', '#E879F9']
};

export interface SimCallbacks {
  onPacket: (pkt: HostToClientPacket) => void;
  onLocalTerrainOp: (op: TerrainOp) => void;
  onLocalFx: (fx: FxEvent) => void;
}

export class ArtillerySimulation {
  public config: SimMatchConfig;
  public terrain: DestructibleTerrain;
  public tanks: TankState[] = [];
  public projectiles: ProjectileState[] = [];
  public crates: CrateState[] = [];
  public jets: JetState[] = [];
  public opLog: TerrainOp[] = [];

  public phase: MatchPhase = 'turn_intro';
  public round = 1;
  public turnIndex = 0;
  public turnTimer = 20;
  public phaseDelay = 0;
  public wind = 0;
  public waterLevel = BASE_WATER_Y;
  public targetWaterLevel = BASE_WATER_Y;
  public suddenDeath = false;
  public banner = '';
  public camX = WORLD_W * 0.5;
  public camY = WORLD_H * 0.5;
  public camZoom = 1.0;

  private rng: () => number;
  private nextEntityId = 1;
  private seq = 0;
  private snapAccum = 0;
  private activeMoveDir: Record<string, -1 | 0 | 1> = {};
  private aiThinkTimer = 0;
  private aiPlanned = false;
  private aiPlan: ReturnType<typeof planAiShot> | null = null;
  private simAiTimers: Record<string, number> = {};
  private callbacks: SimCallbacks;
  private winnerBroadcast = false;
  private winnerLabel = '';
  private winnerTeam: TeamId | null = null;
  private standings: StandingEntry[] = [];
  private postShotWait = 0;
  private humanElimTimer = 0;
  private drillTickMap: Record<number, number> = {};

  constructor(room: ActiveRoomState, callbacks: SimCallbacks, seedOverride?: number) {
    this.callbacks = callbacks;

    const rawTerrain = String(room.settings.terrain ?? 'Canyon Ridge');
    const terrainType: TerrainType =
      rawTerrain === 'Twin Islands' || rawTerrain === 'Cavern Arches'
        ? rawTerrain
        : 'Canyon Ridge';

    const mode: GameMode =
      room.mode === 'Team War' ||
      room.mode === 'Simultaneous Aim' ||
      room.mode === 'High-Wind Chaos'
        ? room.mode
        : 'Classic Artillery';

    const turnSeconds = Math.max(10, Math.min(45, Number(room.settings.turnSeconds) || 20));
    const windShifts =
      room.settings.windShifts === undefined ? true : Boolean(room.settings.windShifts);

    const seed = seedOverride ?? ((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0);
    this.config = { seed, terrainType, mode, turnSeconds, windShifts };
    this.rng = mulberry32(seed + 1337);
    this.terrain = new DestructibleTerrain(seed, terrainType, false);

    this.initRoster(room);
    this.rollWind(true);
    this.spawnInitialCrates();

    if (this.config.mode === 'Simultaneous Aim') {
      this.startSimultaneousPhase();
    } else {
      this.startTurn(0);
    }
  }

  public getInitPacket(): HostToClientPacket {
    return {
      g: GAME_TAG,
      t: 'init',
      config: this.config,
      tanks: this.tanks.map((t) => ({ ...t, ammo: { ...t.ammo } })),
      wind: this.wind,
      waterLevel: this.waterLevel,
      round: this.round,
      activePlayerId: this.getActiveTank()?.id ?? '',
      phase: this.phase,
      turnTimer: this.turnTimer,
      opLog: this.opLog,
      winnerLabel: this.winnerLabel,
      winnerTeam: this.winnerTeam,
      standings: this.standings
    };
  }

  public syncRoster(players: LobbyPlayer[]): void {
    // Non-deleting roster sync: track disconnected status while preserving HP, ammo, kills, and position!
    const byId = new Map(players.map((p) => [p.id, p]));
    for (const t of this.tanks) {
      if (t.isBot) continue;
      const lp = byId.get(t.id);
      const nowDisc = lp ? Boolean(lp.disconnected) : true;
      t.disconnected = nowDisc;
      if (lp) {
        t.name = lp.name;
      }
      if (nowDisc) {
        this.activeMoveDir[t.id] = 0;
      }
    }
    if (this.phase === 'aiming') {
      const active = this.getActiveTank();
      if (active && !active.isBot && active.disconnected && this.turnTimer > 1.5) {
        this.turnTimer = 1.5;
      }
    } else if (this.phase === 'simultaneous_aim') {
      this.checkAllSimultaneousLocked();
    }
  }

  private initRoster(room: ActiveRoomState): void {
    const isTeamWar = this.config.mode === 'Team War';
    const isChaos = this.config.mode === 'High-Wind Chaos';

    const rawPlayers = [...room.players];
    // Auto-spawn 3 lively AI bots if launching solo with only 1 player!
    if (rawPlayers.length === 1) {
      for (let i = 0; i < AUTO_BOT_ROSTER.length; i++) {
        rawPlayers.push({
          id: `auto-bot-${i + 1}`,
          name: AUTO_BOT_ROSTER[i].name,
          avatarColor: AUTO_BOT_ROSTER[i].color,
          avatarBadge: 'AI',
          isHost: false,
          isBot: true,
          ready: true,
          team: isTeamWar ? (i === 0 ? 'A' : 'B') : 'FFA',
          pingMs: 0,
          appVersion: '1.0.0',
          connectedAt: Date.now()
        });
      }
    }

    const total = rawPlayers.slice(0, 10);

    // Assign balanced teams in Team War if lobby didn't split both sides
    let hasA = total.some((p) => p.team === 'A');
    let hasB = total.some((p) => p.team === 'B');
    const assignedTeams: TeamId[] = total.map((p, idx) => {
      if (!isTeamWar) return 'FFA';
      if (hasA && hasB && (p.team === 'A' || p.team === 'B')) return p.team;
      return idx % 2 === 0 ? 'A' : 'B';
    });

    // Build spread-out spawn X positions avoiding deep water gaps
    let teamACount = 0;
    let teamBCount = 0;
    const spawnXs = this.computeSpawnXs(total.length, assignedTeams, isTeamWar);

    this.tanks = total.map((p, idx) => {
      const team = assignedTeams[idx];
      let color = p.avatarColor || '#38BDF8';
      if (isTeamWar && (team === 'A' || team === 'B')) {
        const list = TEAM_COLORS[team];
        const ci = team === 'A' ? teamACount++ : teamBCount++;
        color = list[ci % list.length];
      }

      const sx = spawnXs[idx];
      const sy = this.findSafeSpawnY(sx);
      const facing: 1 | -1 = sx < WORLD_W * 0.5 ? 1 : -1;
      const startAngle = facing === 1 ? 48 : 132;

      return {
        id: p.id,
        name: p.name,
        avatarColor: color,
        team,
        isBot: p.isBot,
        disconnected: Boolean(p.disconnected),
        x: sx,
        y: sy,
        vx: 0,
        vy: 0,
        angleDeg: startAngle,
        power: 62,
        hp: TANK_MAX_HP,
        maxHp: TANK_MAX_HP,
        alive: true,
        fuel: TANK_MAX_FUEL,
        slopeAngle: this.terrain.getSlopeAngle(sx, sy),
        facing,
        grounded: true,
        fallStartY: null,
        weaponId: 'bazooka',
        ammo: createStartingAmmo(isChaos),
        lastShotAngle: null,
        lastShotPower: null,
        kills: 0,
        damageDealt: 0,
        recoil: 0,
        hitFlash: 0,
        shieldFlash: 0,
        targetX: sx + facing * 260,
        targetY: Math.max(120, sy - 80),
        frozenTurns: 0,
        jetpackFuel: 0,
        lockedShot: false,
        aiSkill: 0.58 + this.rng() * 0.28
      };
    });

    // Clear tiny flat pad beneath each tank so spawns look grounded & fair
    // Push to opLog so host visual canvas & all LAN clients stay byte-identical!
    for (const t of this.tanks) {
      const padOp: TerrainOp = { kind: 'crater', x: Math.round(t.x), y: Math.round(t.y - 12), r: 22, scorch: false };
      this.terrain.applyOp(padOp);
      this.opLog.push(padOp);
      const groundY = this.terrain.getSurfaceY(t.x, Math.max(0, t.y - 16));
      if (groundY < WORLD_H) {
        t.y = groundY - TANK_RADIUS + 4;
      }
    }
  }

  private computeSpawnXs(count: number, teams: TeamId[], isTeamWar: boolean): number[] {
    const minX = 140;
    const maxX = WORLD_W - 140;
    const span = maxX - minX;
    const raw: number[] = [];

    if (isTeamWar) {
      const aIdxs: number[] = [];
      const bIdxs: number[] = [];
      teams.forEach((tm, i) => (tm === 'A' ? aIdxs.push(i) : bIdxs.push(i)));
      const out = new Array<number>(count);
      aIdxs.forEach((ti, k) => {
        const u = aIdxs.length === 1 ? 0.5 : k / (aIdxs.length - 1);
        out[ti] = this.snapToLandX(160 + u * (WORLD_W * 0.34 - 140) + (this.rng() - 0.5) * 40);
      });
      bIdxs.forEach((ti, k) => {
        const u = bIdxs.length === 1 ? 0.5 : k / (bIdxs.length - 1);
        out[ti] = this.snapToLandX(WORLD_W * 0.66 + u * (WORLD_W * 0.34 - 160) + (this.rng() - 0.5) * 40);
      });
      return out;
    }

    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0.5 : i / (count - 1);
      raw.push(this.snapToLandX(minX + u * span + (this.rng() - 0.5) * 34));
    }
    // Lightly shuffle positions so players aren't ordered strictly left-to-right
    for (let i = raw.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [raw[i], raw[j]] = [raw[j], raw[i]];
    }
    return raw;
  }

  private snapToLandX(desired: number): number {
    const clamped = Math.max(100, Math.min(WORLD_W - 100, Math.round(desired)));
    const testY = this.terrain.getSurfaceY(clamped, 100);
    if (testY < BASE_WATER_Y - 50) return clamped;
    // Search outward for nearest solid dry land
    for (let d = 12; d < 420; d += 12) {
      for (const sign of [-1, 1]) {
        const cx = clamped + sign * d;
        if (cx < 90 || cx > WORLD_W - 90) continue;
        const sy = this.terrain.getSurfaceY(cx, 100);
        if (sy < BASE_WATER_Y - 55) return cx;
      }
    }
    return clamped;
  }

  private findSafeSpawnY(x: number): number {
    const sy = this.terrain.getSurfaceY(x, 120);
    if (sy >= BASE_WATER_Y - 24) return BASE_WATER_Y - 120;
    return Math.max(160, sy - TANK_RADIUS + 3);
  }

  private spawnInitialCrates(): void {
    this.dropCrate();
    if (this.tanks.length >= 4 || this.config.mode === 'High-Wind Chaos') {
      this.dropCrate();
    }
  }

  private rollWind(force = false): void {
    if (!force && !this.config.windShifts && this.config.mode !== 'High-Wind Chaos') {
      return;
    }
    const maxW = this.config.mode === 'High-Wind Chaos' ? 38 : 22;
    this.wind = Math.round((this.rng() * 2 - 1) * maxW * 10) / 10;
  }

  public getActiveTank(): TankState | undefined {
    if (this.config.mode === 'Simultaneous Aim') return undefined;
    return this.tanks[this.turnIndex];
  }

  private emitOp(op: TerrainOp): void {
    this.terrain.applyOp(op);
    const idx = this.opLog.length;
    this.opLog.push(op);
    this.callbacks.onLocalTerrainOp(op);
    this.callbacks.onPacket({ g: GAME_TAG, t: 'op', idx, op });
  }

  private emitFx(fx: FxEvent): void {
    this.callbacks.onLocalFx(fx);
    this.callbacks.onPacket({ g: GAME_TAG, t: 'fx', fx });
  }

  /* --------------------------------------------------------------
     PLAYER INPUT HANDLERS (called locally by Host OR via LAN packet)
     -------------------------------------------------------------- */
  public handleAim(
    playerId: string,
    angle?: number,
    power?: number,
    weaponId?: WeaponId,
    targetX?: number,
    targetY?: number
  ): void {
    const t = this.tanks.find((x) => x.id === playerId && x.alive);
    if (!t) return;
    if (this.config.mode !== 'Simultaneous Aim') {
      if (this.phase !== 'aiming' || this.getActiveTank()?.id !== playerId) return;
    } else if (this.phase !== 'simultaneous_aim' || t.lockedShot) {
      return;
    }

    if (typeof angle === 'number' && Number.isFinite(angle)) {
      t.angleDeg = Math.max(0, Math.min(180, angle));
      t.facing = t.angleDeg <= 90 ? 1 : -1;
    }
    if (typeof power === 'number' && Number.isFinite(power)) {
      t.power = Math.max(5, Math.min(100, power));
    }
    if (weaponId && WEAPONS_BY_ID[weaponId]) {
      const rem = t.ammo[weaponId];
      if (rem === -1 || rem > 0) {
        t.weaponId = weaponId;
      }
    }
    if (typeof targetX === 'number' && Number.isFinite(targetX)) {
      t.targetX = Math.max(40, Math.min(WORLD_W - 40, targetX));
    }
    if (typeof targetY === 'number' && Number.isFinite(targetY)) {
      t.targetY = Math.max(40, Math.min(WORLD_H - 40, targetY));
    }
  }

  public handleMove(playerId: string, dir: -1 | 0 | 1): void {
    const t = this.tanks.find((x) => x.id === playerId && x.alive);
    if (!t) return;
    if (this.config.mode !== 'Simultaneous Aim') {
      if (this.phase !== 'aiming' || this.getActiveTank()?.id !== playerId) {
        this.activeMoveDir[playerId] = 0;
        return;
      }
    } else if (this.phase !== 'simultaneous_aim' || t.lockedShot) {
      this.activeMoveDir[playerId] = 0;
      return;
    }
    this.activeMoveDir[playerId] = dir;
  }

  public handleFire(
    playerId: string,
    angle?: number,
    power?: number,
    weaponId?: WeaponId,
    targetX?: number,
    targetY?: number
  ): void {
    const t = this.tanks.find((x) => x.id === playerId && x.alive);
    if (!t) return;

    this.handleAim(playerId, angle, power, weaponId, targetX, targetY);

    if (this.config.mode === 'Simultaneous Aim') {
      if (this.phase !== 'simultaneous_aim') return;
      if (t.weaponId === 'jetpack') {
        this.triggerJetpack(t);
        return;
      }
      if (t.weaponId === 'girder') {
        this.triggerGirder(t);
        return;
      }
      t.lockedShot = true;
      this.activeMoveDir[playerId] = 0;
      this.emitFx({ kind: 'sfx', sound: 'lock', gain: 0.9 });
      this.checkAllSimultaneousLocked();
      return;
    }

    if (this.phase !== 'aiming' || this.getActiveTank()?.id !== playerId) return;

    const wDef = WEAPONS_BY_ID[t.weaponId];
    // Utility free-actions: Jetpack Hop & Steel Girder let you reposition/shield AND still fire!
    if (wDef.id === 'jetpack') {
      this.triggerJetpack(t);
      return;
    }
    if (wDef.id === 'girder') {
      this.triggerGirder(t);
      return;
    }

    this.activeMoveDir[playerId] = 0;
    this.fireTankWeapon(t);
    this.phase = 'resolving';
    this.postShotWait = 0.55;
  }

  private checkAllSimultaneousLocked(): void {
    const alive = this.tanks.filter((t) => t.alive && !t.disconnected);
    if (alive.length > 0 && alive.every((t) => t.lockedShot)) {
      this.releaseSimultaneousSalvo();
    }
  }

  private releaseSimultaneousSalvo(): void {
    this.phase = 'resolving';
    this.banner = 'SALVO AWAY!';
    this.postShotWait = 0.8;
    const alive = this.tanks.filter((t) => t.alive);
    for (const t of alive) {
      this.activeMoveDir[t.id] = 0;
      t.lockedShot = false;
      if (!t.disconnected) {
        this.fireTankWeapon(t);
      }
    }
  }

  private consumeAmmo(t: TankState, wId: WeaponId): boolean {
    const rem = t.ammo[wId];
    if (rem === -1) return true;
    if (rem <= 0) {
      t.weaponId = 'bazooka';
      return false;
    }
    t.ammo[wId] = rem - 1;
    if (t.ammo[wId] <= 0) {
      t.weaponId = 'bazooka';
    }
    return true;
  }

  private triggerJetpack(t: TankState): void {
    if (!this.consumeAmmo(t, 'jetpack')) return;
    const rad = (t.angleDeg * Math.PI) / 180;
    t.vx += Math.cos(rad) * 210;
    t.vy = -345 - Math.sin(rad) * 110;
    t.grounded = false;
    t.fallStartY = t.y - 30;
    t.jetpackFuel = 0.48;
    this.emitFx({ kind: 'sfx', sound: 'jetpack', gain: 1.0 });
    this.emitFx({ kind: 'damage', x: t.x, y: t.y - 26, text: 'BOOST!', color: '#FACC15' });
  }

  private triggerGirder(t: TankState): void {
    if (!this.consumeAmmo(t, 'girder')) return;
    const angle = Math.abs(Math.cos((t.angleDeg * Math.PI) / 180)) < 0.35 ? Math.PI * 0.5 : 0;
    const len = 112;
    const thick = 16;
    this.emitOp({ kind: 'girder', x: t.targetX, y: t.targetY, angle, len, thick });
    this.emitFx({ kind: 'girder', x: t.targetX, y: t.targetY });
    this.emitFx({ kind: 'sfx', sound: 'girder', gain: 1.0 });
  }

  private fireTankWeapon(t: TankState): void {
    let wId = t.weaponId;
    if (t.ammo[wId] !== -1 && t.ammo[wId] <= 0) {
      wId = 'bazooka';
      t.weaponId = 'bazooka';
    }
    const wDef = WEAPONS_BY_ID[wId];
    this.consumeAmmo(t, wId);

    // Save previous shot ghost marker for ballistic feel!
    if (wDef.category !== 'utility' || wId === 'teleport') {
      t.lastShotAngle = t.angleDeg;
      t.lastShotPower = t.power;
    }

    t.recoil = 1;
    const rad = (t.angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const mx = t.x + cos * (TANK_RADIUS + 11);
    const my = t.y - 5 - sin * (TANK_RADIUS + 11);

    if (wId === 'airstrike') {
      const dir: 1 | -1 = t.targetX >= t.x ? 1 : -1;
      const startX = dir === 1 ? -90 : WORLD_W + 90;
      const jet: JetState = {
        id: this.nextEntityId++,
        x: startX,
        y: 88,
        dir,
        targetX: t.targetX,
        bombsDropped: 0,
        nextDropX: t.targetX - dir * 100,
        ownerId: t.id,
        color: t.avatarColor
      };
      this.jets.push(jet);
      this.emitFx({ kind: 'jet', x: startX, y: 88, dir });
      this.emitFx({ kind: 'sfx', sound: 'jet', gain: 1.0 });
      this.emitFx({ kind: 'damage', x: t.targetX, y: 120, text: 'INCOMING!', color: '#EF4444' });
      return;
    }

    if (wId === 'laser') {
      this.fireLaserBeam(t, mx, my, cos, -sin);
      return;
    }

    if (wId === 'earthquake') {
      const qSeed = (this.rng() * 0xffffffff) >>> 0;
      this.emitOp({ kind: 'quake', seed: qSeed, intensity: 1.25 });
      this.emitFx({ kind: 'quake', intensity: 1.25 });
      this.emitFx({ kind: 'sfx', sound: 'quake', gain: 1.15 });
      this.banner = 'EARTHQUAKE!';
      for (const victim of this.tanks) {
        if (!victim.alive) continue;
        const dmg = victim.id === t.id ? 8 : 18;
        this.applyTankDamage(victim, dmg, t.id, (this.rng() - 0.5) * 90, -185);
        victim.grounded = false;
        victim.fallStartY = victim.y - 20;
      }
      return;
    }

    // Standard ballistic / special projectile launch
    const speed = MIN_FIRE_SPEED + (MAX_FIRE_SPEED - MIN_FIRE_SPEED) * (t.power / 100);
    const kindMap: Record<string, ProjectileState['kind']> = {
      bazooka: 'bazooka',
      mortar: 'mortar',
      cluster: 'cluster_parent',
      digger: 'digger',
      grenade: 'grenade',
      napalm: 'napalm_parent',
      homing: 'homing',
      teleport: 'teleport',
      bunker_buster: 'bunker_buster',
      mirv: 'mirv_parent',
      roller: 'roller',
      emp_frost: 'emp_frost',
      nuke: 'nuke'
    };

    const proj: ProjectileState = {
      id: this.nextEntityId++,
      ownerId: t.id,
      kind: kindMap[wId] || 'bazooka',
      weaponId: wId,
      x: mx,
      y: my,
      vx: cos * speed,
      vy: -sin * speed,
      radius: wId === 'nuke' ? 9 : wId === 'mortar' || wId === 'roller' ? 8 : 6,
      color: wDef.color,
      accent: wDef.accent,
      age: 0,
      maxAge: 14,
      fuse: wDef.fuseSec ?? 0,
      bouncesLeft: wDef.bounces ?? 0,
      windFactor: wDef.windFactor,
      gravityFactor: wDef.gravityFactor,
      splitDone: false,
      drillLeft: wId === 'digger' ? 1.08 : wId === 'bunker_buster' ? 0.92 : 0,
      drilling: false,
      homingDelay: wId === 'homing' ? 0.42 : undefined,
      trail: [{ x: mx, y: my }]
    };

    this.projectiles.push(proj);
    this.emitFx({ kind: 'fire_shot', x: mx, y: my, angleDeg: t.angleDeg, weaponId: wId, ownerId: t.id });
    this.emitFx({ kind: 'sfx', sound: 'fire', gain: wId === 'nuke' ? 1.3 : 1.0 });
  }

  private fireLaserBeam(t: TankState, mx: number, my: number, dx: number, dy: number): void {
    const maxLen = 1350;
    let ex = mx + dx * maxLen;
    let ey = my + dy * maxLen;
    const hitTanks = new Set<string>();

    const step = 8;
    for (let dist = 10; dist <= maxLen; dist += step) {
      const px = mx + dx * dist;
      const py = my + dy * dist;
      if (px < 0 || px > WORLD_W || py < 0 || py > WORLD_H) {
        ex = px;
        ey = py;
        break;
      }
      for (const victim of this.tanks) {
        if (!victim.alive || victim.id === t.id || hitTanks.has(victim.id)) continue;
        if (Math.hypot(px - victim.x, py - victim.y) <= TANK_RADIUS + 14) {
          hitTanks.add(victim.id);
          this.applyTankDamage(victim, 42, t.id, dx * 290, dy * 180 - 140);
        }
      }
    }

    this.emitOp({ kind: 'laser', x1: mx, y1: my, x2: ex, y2: ey, r: 15 });
    this.emitFx({ kind: 'laser', x1: mx, y1: my, x2: ex, y2: ey, color: '#22D3EE' });
    this.emitFx({ kind: 'sfx', sound: 'laser', gain: 1.05 });
  }

  /* --------------------------------------------------------------
     FIXED-TIMESTEP SIMULATION UPDATE (60 Hz tick)
     -------------------------------------------------------------- */
  public step(dt: number): void {
    if (this.phase === 'game_over') {
      this.snapAccum += dt;
      if (this.snapAccum >= 0.15) {
        this.snapAccum = 0;
        this.broadcastSnapshot();
      }
      return;
    }

    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    // Smooth rising sudden-death water
    if (this.waterLevel > this.targetWaterLevel) {
      this.waterLevel = Math.max(this.targetWaterLevel, this.waterLevel - 28 * safeDt);
    }

    // Decay visual flashes & track recent-hit attribution window
    for (const t of this.tanks) {
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - safeDt * 4.5);
      if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - safeDt * 3.5);
      if (t.jetpackFuel > 0) t.jetpackFuel = Math.max(0, t.jetpackFuel - safeDt);
      if (t.lastAttackerId) {
        t.lastHitAge = (t.lastHitAge ?? 0) + safeDt;
        if (t.lastHitAge > 6.5) {
          t.lastAttackerId = null;
          t.lastHitAge = 0;
        }
      }
    }

    this.updateJets(safeDt);
    this.updateProjectiles(safeDt);
    this.updateCrates(safeDt);
    this.updateTanks(safeDt);

    // Phase state machine
    if (this.phase === 'turn_intro') {
      this.phaseDelay -= safeDt;
      if (this.phaseDelay <= 0) {
        this.phase = 'aiming';
        this.banner = '';
        this.aiThinkTimer = 0.65 + this.rng() * 0.4;
        this.aiPlanned = false;
      }
    } else if (this.phase === 'aiming') {
      const active = this.getActiveTank();
      if (!active || !active.alive) {
        const humans = this.tanks.filter((t) => !t.isBot && !t.disconnected);
        const aliveHumans = humans.filter((t) => t.alive);
        if (humans.length > 0 && aliveHumans.length === 0) {
          this.phase = 'post_shot';
          this.postShotWait = 0.85;
        } else {
          this.advanceTurn();
        }
      } else {
        // Speed up turn auto-skip if active tank's player is currently disconnected
        if (!active.isBot && active.disconnected && this.turnTimer > 1.5) {
          this.turnTimer = 1.5;
          this.activeMoveDir[active.id] = 0;
        }
        this.turnTimer -= safeDt;
        if (active.isBot) {
          this.stepActiveBot(active, safeDt);
        }
        if (this.turnTimer <= 0) {
          this.activeMoveDir[active.id] = 0;
          this.banner = active.disconnected ? `${active.name.toUpperCase()} OFFLINE — SKIPPING` : "TIME'S UP!";
          this.phase = 'post_shot';
          this.postShotWait = 0.9;
        }
      }
    } else if (this.phase === 'simultaneous_aim') {
      this.turnTimer -= safeDt;
      this.stepSimultaneousBots(safeDt);
      if (this.turnTimer <= 0) {
        this.releaseSimultaneousSalvo();
      }
    } else if (this.phase === 'resolving') {
      const busy =
        this.projectiles.length > 0 ||
        this.jets.length > 0 ||
        this.tanks.some((t) => t.alive && !t.grounded && Math.abs(t.vy) > 15);
      if (!busy) {
        this.postShotWait -= safeDt;
        if (this.postShotWait <= 0) {
          if (!this.checkVictory()) {
            this.advanceTurn();
          }
        }
      } else {
        this.postShotWait = 0.55;
      }
    } else if (this.phase === 'post_shot') {
      this.postShotWait -= safeDt;
      if (this.postShotWait <= 0) {
        if (!this.checkVictory()) {
          this.advanceTurn();
        }
      }
    }

    // If all connected human players died during aiming/turn_intro/simultaneous_aim (e.g. rising water or bot turn), conclude cleanly after a short beat
    if (
      !this.winnerBroadcast &&
      (this.phase === 'turn_intro' || this.phase === 'aiming' || this.phase === 'simultaneous_aim')
    ) {
      const humans = this.tanks.filter((t) => !t.isBot && !t.disconnected);
      const aliveHumans = humans.filter((t) => t.alive);
      if (humans.length > 0 && aliveHumans.length === 0) {
        this.humanElimTimer += safeDt;
        if (this.humanElimTimer >= 0.85) {
          this.humanElimTimer = 0;
          this.checkVictory();
        }
      } else {
        this.humanElimTimer = 0;
      }
    } else {
      this.humanElimTimer = 0;
    }

    this.updateCamera(safeDt);

    this.snapAccum += safeDt;
    if (this.snapAccum >= 0.04) {
      // ~25 Hz LAN snapshots
      this.snapAccum = 0;
      this.broadcastSnapshot();
    }
  }

  private stepActiveBot(bot: TankState, dt: number): void {
    if (!this.aiPlanned) {
      this.aiPlan = planAiShot(bot, this.tanks, this.crates, this.terrain, this.wind, this.waterLevel, this.rng);
      this.aiPlanned = true;
      this.activeMoveDir[bot.id] = this.aiPlan.moveDir;
    }
    if (!this.aiPlan) return;

    // Smoothly swivel bot turret toward chosen angle so spectators see it dial in!
    const diff = this.aiPlan.angleDeg - bot.angleDeg;
    bot.angleDeg += Math.sign(diff) * Math.min(Math.abs(diff), 130 * dt);
    bot.facing = bot.angleDeg <= 90 ? 1 : -1;
    const pDiff = this.aiPlan.power - bot.power;
    bot.power += Math.sign(pDiff) * Math.min(Math.abs(pDiff), 95 * dt);
    bot.weaponId = this.aiPlan.weaponId;
    bot.targetX = this.aiPlan.targetX;
    bot.targetY = this.aiPlan.targetY;

    this.aiThinkTimer -= dt;
    if (this.aiThinkTimer <= 0) {
      this.activeMoveDir[bot.id] = 0;
      this.handleFire(
        bot.id,
        this.aiPlan.angleDeg,
        this.aiPlan.power,
        this.aiPlan.weaponId,
        this.aiPlan.targetX,
        this.aiPlan.targetY
      );
    }
  }

  private stepSimultaneousBots(dt: number): void {
    for (const bot of this.tanks) {
      if (!bot.alive || !bot.isBot || bot.lockedShot) continue;
      if (this.simAiTimers[bot.id] === undefined) {
        this.simAiTimers[bot.id] = 1.6 + this.rng() * 3.8;
      }
      this.simAiTimers[bot.id] -= dt;
      if (this.simAiTimers[bot.id] <= 0) {
        const plan = planAiShot(bot, this.tanks, this.crates, this.terrain, this.wind, this.waterLevel, this.rng);
        bot.angleDeg = plan.angleDeg;
        bot.facing = plan.angleDeg <= 90 ? 1 : -1;
        bot.power = plan.power;
        bot.weaponId = plan.weaponId;
        bot.targetX = plan.targetX;
        bot.targetY = plan.targetY;
        bot.lockedShot = true;
        this.checkAllSimultaneousLocked();
      }
    }
  }

  private updateJets(dt: number): void {
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const jet = this.jets[i];
      jet.x += jet.dir * 660 * dt;

      if (jet.bombsDropped < 5) {
        const crossed =
          jet.dir === 1 ? jet.x >= jet.nextDropX : jet.x <= jet.nextDropX;
        if (crossed) {
          jet.bombsDropped++;
          jet.nextDropX += jet.dir * 52;
          const b: ProjectileState = {
            id: this.nextEntityId++,
            ownerId: jet.ownerId,
            kind: 'airstrike_bomb',
            weaponId: 'airstrike',
            x: jet.x,
            y: jet.y + 18,
            vx: jet.dir * 82,
            vy: 90,
            radius: 6,
            color: '#EF4444',
            accent: '#FEF08A',
            age: 0,
            maxAge: 8,
            fuse: 0,
            bouncesLeft: 0,
            windFactor: 0.3,
            gravityFactor: 1.15,
            splitDone: false,
            drillLeft: 0,
            drilling: false,
            trail: []
          };
          this.projectiles.push(b);
          this.emitFx({ kind: 'sfx', sound: 'fire', gain: 0.5 });
        }
      }

      if (jet.x < -220 || jet.x > WORLD_W + 220) {
        this.jets.splice(i, 1);
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      if (p.age > p.maxAge) {
        if (p.kind !== 'teleport') this.detonateProjectile(p);
        this.projectiles.splice(i, 1);
        continue;
      }

      // Timed fuses (Bouncy Grenade / Seismic Roller)
      if (p.fuse > 0) {
        p.fuse -= dt;
        if (p.fuse <= 0) {
          this.detonateProjectile(p);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // Homing missile steering
      if (p.kind === 'homing' && p.homingDelay !== undefined && p.age > p.homingDelay) {
        const target = this.findNearestEnemy(p.ownerId, p.x, p.y);
        if (target) {
          const desiredAng = Math.atan2(target.y - p.y, target.x - p.x);
          const curAng = Math.atan2(p.vy, p.vx);
          let diff = desiredAng - curAng;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const turnRate = 4.6 * dt;
          const nextAng = curAng + Math.max(-turnRate, Math.min(turnRate, diff));
          const spd = Math.max(460, Math.min(640, Math.hypot(p.vx, p.vy) + 180 * dt));
          p.vx = Math.cos(nextAng) * spd;
          p.vy = Math.sin(nextAng) * spd;
        }
      }

      // Apex splits!
      if (!p.splitDone && p.vy > -18 && p.age > 0.25) {
        if (p.kind === 'cluster_parent') {
          p.splitDone = true;
          this.spawnSplitChildren(p, 'cluster_child', 'cluster', 5, 195);
          this.projectiles.splice(i, 1);
          continue;
        }
        if (p.kind === 'mirv_parent') {
          p.splitDone = true;
          this.spawnSplitChildren(p, 'mirv_child', 'mirv', 7, 265);
          this.projectiles.splice(i, 1);
          continue;
        }
        if (p.kind === 'napalm_parent') {
          p.splitDone = true;
          this.spawnSplitChildren(p, 'napalm_drop', 'napalm', 8, 220);
          this.projectiles.splice(i, 1);
          continue;
        }
        if (p.kind === 'bunker_buster') {
          p.splitDone = true;
          p.vx *= 0.12;
          p.vy = 620;
        }
      }

      // Integrate velocity
      if (!p.drilling) {
        p.vx += this.wind * WIND_ACCEL * p.windFactor * dt;
        p.vy += GRAVITY * p.gravityFactor * dt;
      }

      // Sub-step raymarch to prevent fast projectiles tunneling through thin girders/tanks
      const steps = Math.max(2, Math.ceil(Math.hypot(p.vx * dt, p.vy * dt) / 5));
      const subDt = dt / steps;
      let removed = false;

      for (let s = 0; s < steps; s++) {
        p.x += p.vx * subDt;
        p.y += p.vy * subDt;

        // Out-of-bounds or water splash
        if (p.x < -120 || p.x > WORLD_W + 120 || p.y > this.waterLevel) {
          if (p.y > this.waterLevel) {
            this.emitFx({ kind: 'splash', x: p.x, y: this.waterLevel });
            this.emitFx({ kind: 'sfx', sound: 'splash', gain: 0.7 });
          }
          removed = true;
          break;
        }

        // Direct tank hit check (ignore shooter for first 0.18s)
        const hitTank = this.tanks.find(
          (t) =>
            t.alive &&
            (t.id !== p.ownerId || p.age > 0.22) &&
            Math.hypot(p.x - t.x, p.y - t.y) <= TANK_RADIUS + p.radius + 2
        );
        if (hitTank && p.kind !== 'grenade' && p.kind !== 'teleport') {
          this.detonateProjectile(p);
          removed = true;
          break;
        }

        // Terrain collision check
        if (this.terrain.isSolid(p.x, p.y)) {
          if (p.kind === 'grenade' || p.kind === 'roller' || p.kind === 'napalm_drop') {
            const norm = this.terrain.getNormal(p.x, p.y);
            // Push back out of ground
            p.x += norm.nx * 3.5;
            p.y += norm.ny * 3.5;
            const dot = p.vx * norm.nx + p.vy * norm.ny;
            if (dot < 0) {
              const rest = p.kind === 'grenade' ? 0.56 : p.kind === 'roller' ? 0.18 : 0.35;
              const damp = p.kind === 'roller' ? 0.985 : 0.86;
              p.vx = (p.vx - (1 + rest) * dot * norm.nx) * damp;
              p.vy = (p.vy - (1 + rest) * dot * norm.ny) * damp;
              if (p.kind === 'grenade' && Math.abs(dot) > 70) {
                this.emitFx({ kind: 'bounce', x: p.x, y: p.y });
                this.emitFx({ kind: 'sfx', sound: 'bounce', gain: 0.65 });
              }
            }
            if (p.kind === 'napalm_drop' && p.age > 1.8) {
              this.detonateProjectile(p);
              removed = true;
              break;
            }
            break;
          }

          if (p.kind === 'digger' || p.kind === 'bunker_buster') {
            p.drilling = true;
            p.drillLeft -= subDt;
            // Carve narrow tunnel continuously while drilling
            this.drillTickMap[p.id] = (this.drillTickMap[p.id] ?? 0) + subDt;
            if (this.drillTickMap[p.id] >= 0.04) {
              this.drillTickMap[p.id] = 0;
              this.emitOp({ kind: 'crater', x: p.x, y: p.y, r: p.kind === 'bunker_buster' ? 16 : 13, scorch: true });
              this.emitFx({ kind: 'bounce', x: p.x, y: p.y });
            }
            if (p.drillLeft <= 0) {
              this.detonateProjectile(p);
              removed = true;
              break;
            }
            continue;
          }

          if (p.kind === 'teleport') {
            this.executeTeleport(p.ownerId, p.x, p.y - 18);
            removed = true;
            break;
          }

          // Standard impact detonation!
          this.detonateProjectile(p);
          removed = true;
          break;
        } else if (p.drilling && p.kind === 'digger' && p.drillLeft < 0.85) {
          // Exited rock after burrowing through a wall — resume flight!
          p.drilling = false;
        }
      }

      if (removed) {
        delete this.drillTickMap[p.id];
        this.projectiles.splice(i, 1);
      } else {
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 18) p.trail.shift();
      }
    }
  }

  private spawnSplitChildren(
    parent: ProjectileState,
    kind: ProjectileState['kind'],
    weaponId: WeaponId,
    count: number,
    spread: number
  ): void {
    const wDef = WEAPONS_BY_ID[weaponId];
    this.emitFx({ kind: 'split', x: parent.x, y: parent.y, color: wDef.color });
    this.emitFx({ kind: 'sfx', sound: 'split', gain: 0.95 });

    for (let k = 0; k < count; k++) {
      const u = count === 1 ? 0 : k / (count - 1) - 0.5;
      const child: ProjectileState = {
        id: this.nextEntityId++,
        ownerId: parent.ownerId,
        kind,
        weaponId,
        x: parent.x + u * 12,
        y: parent.y + (kind === 'napalm_drop' ? -4 : 2),
        vx: parent.vx * 0.82 + u * spread * 2,
        vy: parent.vy + (kind === 'napalm_drop' ? -75 - Math.abs(u) * 40 : 40 + (this.rng() - 0.5) * 30),
        radius: kind === 'napalm_drop' ? 5 : 4.5,
        color: wDef.color,
        accent: wDef.accent,
        age: 0,
        maxAge: kind === 'napalm_drop' ? 4.2 : 9,
        fuse: kind === 'napalm_drop' ? 2.4 + this.rng() * 1.1 : 0,
        bouncesLeft: kind === 'napalm_drop' ? 4 : 0,
        windFactor: wDef.windFactor,
        gravityFactor: wDef.gravityFactor,
        splitDone: true,
        drillLeft: 0,
        drilling: false,
        trail: [],
        burning: kind === 'napalm_drop'
      };
      this.projectiles.push(child);
    }
  }

  private executeTeleport(ownerId: string, tx: number, ty: number): void {
    const t = this.tanks.find((x) => x.id === ownerId && x.alive);
    if (!t) return;
    const ox = t.x;
    const oy = t.y;
    const safeX = Math.max(48, Math.min(WORLD_W - 48, tx));
    let safeY = Math.max(60, Math.min(this.waterLevel - 38, ty));
    // Carve tiny clearance pocket if overlapping edge
    while (safeY > 60 && this.terrain.isSolid(safeX, safeY)) {
      safeY -= 8;
    }
    t.x = safeX;
    t.y = safeY;
    t.vx = 0;
    t.vy = 0;
    t.grounded = false;
    t.fallStartY = safeY;
    this.emitFx({ kind: 'teleport', x1: ox, y1: oy, x2: safeX, y2: safeY, color: '#2DD4BF' });
    this.emitFx({ kind: 'sfx', sound: 'teleport', gain: 1.0 });
  }

  private detonateProjectile(p: ProjectileState): void {
    const wDef = WEAPONS_BY_ID[p.weaponId];
    const radius = wDef.blastRadius || 42;
    const maxDmg = wDef.damage || 30;
    const knock = wDef.knockback || 240;

    this.emitOp({ kind: 'crater', x: p.x, y: p.y, r: radius, scorch: true });
    this.emitFx({
      kind: 'explode',
      x: p.x,
      y: p.y,
      r: radius,
      color: wDef.color,
      heavy: radius >= 56,
      nuke: p.kind === 'nuke',
      frost: p.kind === 'emp_frost'
    });
    this.emitFx({
      kind: 'sfx',
      sound: p.kind === 'nuke' ? 'nuke' : 'explode',
      gain: p.kind === 'nuke' ? 1.35 : Math.min(1.2, 0.65 + radius / 120)
    });

    const hitRadius = radius + TANK_RADIUS + 20;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      const dist = Math.hypot(t.x - p.x, t.y - p.y);
      if (dist <= hitRadius) {
        const falloff = Math.max(0.18, 1 - dist / hitRadius);
        const dmg = Math.max(4, Math.round(maxDmg * falloff));
        const ang = Math.atan2(t.y - p.y, t.x - p.x);
        const kx = Math.cos(ang) * knock * falloff;
        const ky = Math.sin(ang) * knock * falloff - 120 * falloff;
        this.applyTankDamage(t, dmg, p.ownerId, kx, ky);
        if (p.kind === 'emp_frost') {
          t.frozenTurns = 1;
          t.fuel = 0;
          this.emitFx({ kind: 'damage', x: t.x, y: t.y - 34, text: 'FROZEN!', color: '#93C5FD' });
        }
      }
    }
  }

  private applyTankDamage(victim: TankState, dmg: number, attackerId: string, kx: number, ky: number): void {
    victim.hp = Math.max(0, victim.hp - dmg);
    victim.vx += kx;
    victim.vy += ky;
    victim.grounded = false;
    if (victim.fallStartY === null) victim.fallStartY = victim.y;
    victim.hitFlash = 1;

    const attacker = this.tanks.find((x) => x.id === attackerId);
    if (attacker && attacker.id !== victim.id) {
      attacker.damageDealt += dmg;
      victim.lastAttackerId = attacker.id;
      victim.lastHitAge = 0;
    }

    this.emitFx({
      kind: 'damage',
      x: victim.x + (this.rng() - 0.5) * 14,
      y: victim.y - 22,
      text: `-${dmg}`,
      color: dmg >= 40 ? '#FACC15' : '#FDA4AF'
    });

    if (victim.hp <= 0 && victim.alive) {
      this.killTank(victim, attackerId, false);
    }
  }

  private killTank(victim: TankState, attackerId: string | null, drowned: boolean): void {
    if (!victim.alive) return;
    victim.alive = false;
    victim.hp = 0;
    const attacker = attackerId ? this.tanks.find((x) => x.id === attackerId) : null;
    if (attacker && attacker.id !== victim.id) {
      attacker.kills++;
    }
    if (drowned) {
      this.emitFx({ kind: 'splash', x: victim.x, y: this.waterLevel, color: victim.avatarColor });
      this.emitFx({ kind: 'sfx', sound: 'splash', gain: 1.0 });
      this.emitFx({ kind: 'damage', x: victim.x, y: this.waterLevel - 26, text: 'SPLASHED!', color: '#38BDF8' });
    } else {
      this.emitOp({ kind: 'crater', x: victim.x, y: victim.y, r: 36, scorch: true });
      this.emitFx({ kind: 'explode', x: victim.x, y: victim.y, r: 44, color: victim.avatarColor, heavy: true });
      this.emitFx({ kind: 'sfx', sound: 'explode', gain: 1.05 });
    }
  }

  private updateTanks(dt: number): void {
    for (const t of this.tanks) {
      if (!t.alive) continue;

      // Active horizontal walking / slope climbing
      const dir = this.activeMoveDir[t.id] ?? 0;
      if (dir !== 0 && t.fuel > 0 && t.grounded && t.frozenTurns === 0) {
        const moveStep = dir * 96 * dt;
        const nextX = Math.max(24, Math.min(WORLD_W - 24, t.x + moveStep));
        // Check climbable terrain height (up to 11px step up)
        const feetY = t.y + TANK_RADIUS - 3;
        let climbY = -1;
        for (let up = 0; up <= 11; up++) {
          if (!this.terrain.isSolid(nextX, feetY - up)) {
            climbY = feetY - up;
            break;
          }
        }
        if (climbY !== -1) {
          t.x = nextX;
          t.y = climbY - TANK_RADIUS + 3;
          t.facing = dir;
          t.fuel = Math.max(0, t.fuel - 36 * dt);
        }
      }

      // Gravity + knockback physics
      const footY = t.y + TANK_RADIUS - 2;
      const onSolid = this.terrain.isSolid(t.x, footY) || this.terrain.isSolid(t.x - 6, footY) || this.terrain.isSolid(t.x + 6, footY);

      if (!onSolid || t.vy < -15) {
        if (t.grounded) {
          t.grounded = false;
          t.fallStartY = t.y;
        }
        t.vy += GRAVITY * dt;
        t.vx *= 0.992;

        const nx = Math.max(20, Math.min(WORLD_W - 20, t.x + t.vx * dt));
        const ny = t.y + t.vy * dt;

        // Horizontal wall stop
        if (!this.terrain.isSolid(nx, t.y)) {
          t.x = nx;
        } else {
          t.vx *= -0.25;
        }

        // Vertical land / ceiling check
        if (t.vy >= 0 && this.terrain.isSolid(t.x, ny + TANK_RADIUS - 2)) {
          let landY = ny;
          while (landY > t.y - 20 && this.terrain.isSolid(t.x, landY + TANK_RADIUS - 3)) {
            landY -= 1;
          }
          t.y = landY;
          const fallDist = t.fallStartY !== null ? t.y - t.fallStartY : 0;
          if (fallDist > 68 && Math.abs(t.vy) > 170) {
            const fallDmg = Math.min(30, Math.round((fallDist - 68) * 0.2));
            if (fallDmg > 0) {
              t.hp = Math.max(0, t.hp - fallDmg);
              this.emitFx({ kind: 'damage', x: t.x, y: t.y - 22, text: `FALL -${fallDmg}`, color: '#FDBA74' });
              if (t.hp <= 0) this.killTank(t, t.lastAttackerId ?? null, false);
            }
          }
          t.vx *= 0.2;
          t.vy = 0;
          t.grounded = true;
          t.fallStartY = null;
        } else if (t.vy < 0 && this.terrain.isSolid(t.x, ny - TANK_RADIUS)) {
          t.vy *= -0.3;
        } else {
          t.y = ny;
        }
      } else {
        t.grounded = true;
        t.vy = 0;
        t.vx *= 0.72;
        t.fallStartY = null;
        // Gently hug downward contour
        if (!this.terrain.isSolid(t.x, t.y + TANK_RADIUS - 1) && this.terrain.isSolid(t.x, t.y + TANK_RADIUS + 5)) {
          t.y += 2;
        }
      }

      t.slopeAngle = this.terrain.getSlopeAngle(t.x, t.y + TANK_RADIUS - 2);

      // Drowning check (credit recent enemy knockback!)
      if (t.y + 4 >= this.waterLevel) {
        this.killTank(t, t.lastAttackerId ?? null, true);
      }
    }
  }

  private updateCrates(dt: number): void {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      c.bobPhase += dt * 3;
      if (!c.grounded) {
        // Gentle wind-drifting parachute descent!
        c.x = Math.max(60, Math.min(WORLD_W - 60, c.x + this.wind * 1.45 * dt));
        c.y += 66 * dt;
        if (this.terrain.isSolid(c.x, c.y + 12)) {
          c.grounded = true;
        } else if (c.y >= this.waterLevel) {
          this.emitFx({ kind: 'splash', x: c.x, y: this.waterLevel });
          this.crates.splice(i, 1);
          continue;
        }
      } else if (!this.terrain.isSolid(c.x, c.y + 14)) {
        c.grounded = false;
      }

      // Check pickup by any alive tank
      const collector = this.tanks.find((t) => t.alive && Math.hypot(t.x - c.x, t.y - c.y) <= TANK_RADIUS + 18);
      if (collector) {
        if (c.kind === 'medkit') {
          const heal = Math.min(collector.maxHp - collector.hp, c.amount);
          collector.hp = Math.min(collector.maxHp, collector.hp + c.amount);
          this.emitFx({ kind: 'crate', x: c.x, y: c.y - 16, text: `+${heal || c.amount} HP`, color: '#4ADE80' });
        } else if (c.weaponId) {
          collector.ammo[c.weaponId] = (collector.ammo[c.weaponId] || 0) + c.amount;
          const def = WEAPONS_BY_ID[c.weaponId];
          this.emitFx({
            kind: 'crate',
            x: c.x,
            y: c.y - 16,
            text: `+${c.amount} ${def.shortName.toUpperCase()}`,
            color: def.color
          });
        }
        this.emitFx({ kind: 'sfx', sound: 'crate', gain: 0.95 });
        this.crates.splice(i, 1);
      }
    }
  }

  private dropCrate(): void {
    if (this.crates.length >= 4) return;
    const x = this.snapToLandX(180 + this.rng() * (WORLD_W - 360));
    const isMed = this.rng() < 0.3;
    const wId = isMed ? undefined : pickCrateWeapon(this.rng);
    this.crates.push({
      id: this.nextEntityId++,
      x,
      y: 42,
      vy: 66,
      grounded: false,
      kind: isMed ? 'medkit' : 'weapon',
      weaponId: wId,
      amount: isMed ? 35 : WEAPONS_BY_ID[wId!].crateGrant,
      bobPhase: this.rng() * Math.PI * 2
    });
  }

  private findNearestEnemy(ownerId: string, x: number, y: number): TankState | undefined {
    const owner = this.tanks.find((t) => t.id === ownerId);
    const enemies = this.tanks.filter(
      (t) =>
        t.alive &&
        t.id !== ownerId &&
        (!owner || owner.team === 'FFA' || t.team === 'FFA' || t.team !== owner.team)
    );
    if (enemies.length === 0) return undefined;
    return enemies.reduce((best, cur) =>
      Math.hypot(cur.x - x, cur.y - y) < Math.hypot(best.x - x, best.y - y) ? cur : best
    );
  }

  private startSimultaneousPhase(): void {
    this.phase = 'simultaneous_aim';
    this.turnTimer = 12;
    this.simAiTimers = {};
    this.banner = `ROUND ${this.round} — AIM & LOCK!`;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      t.fuel = t.frozenTurns > 0 ? 0 : TANK_MAX_FUEL;
      t.frozenTurns = 0;
      t.lockedShot = false;
    }
    this.emitFx({ kind: 'turn', name: 'ALL GUNNERS', color: '#FACC15', wind: this.wind, round: this.round });
    this.emitFx({ kind: 'sfx', sound: 'turn', gain: 0.9 });
  }

  private startTurn(index: number): void {
    this.turnIndex = index % this.tanks.length;
    const t = this.tanks[this.turnIndex];
    if (!t || !t.alive) {
      this.advanceTurn();
      return;
    }
    t.fuel = t.frozenTurns > 0 ? 0 : TANK_MAX_FUEL;
    if (t.frozenTurns > 0) {
      this.emitFx({ kind: 'damage', x: t.x, y: t.y - 26, text: 'THAWING...', color: '#93C5FD' });
    }
    t.frozenTurns = 0;
    this.activeMoveDir = {};
    this.turnTimer = !t.isBot && t.disconnected ? Math.min(this.config.turnSeconds, 1.5) : this.config.turnSeconds;
    this.phase = 'turn_intro';
    this.phaseDelay = 0.72;
    this.banner = `${t.name.toUpperCase()}'S TURN`;
    this.emitFx({ kind: 'turn', name: t.name, color: t.avatarColor, wind: this.wind, round: this.round });
    this.emitFx({ kind: 'sfx', sound: 'turn', gain: 0.85 });
  }

  private advanceTurn(): void {
    if (this.checkVictory()) return;

    if (this.config.mode === 'Simultaneous Aim') {
      this.round++;
      this.rollWind();
      if (this.round % 2 === 0) this.dropCrate();
      if (this.round >= 6) {
        this.suddenDeath = true;
        this.targetWaterLevel = Math.max(460, this.targetWaterLevel - 34);
      }
      this.startSimultaneousPhase();
      return;
    }

    const prev = this.turnIndex;
    let next = (prev + 1) % this.tanks.length;
    let wrapped = next <= prev;
    let guard = 0;
    while (!this.tanks[next].alive && guard < this.tanks.length) {
      const old = next;
      next = (next + 1) % this.tanks.length;
      if (next <= old) wrapped = true;
      guard++;
    }

    if (wrapped) {
      this.round++;
      this.rollWind();
      if (this.round % 2 === 0 || this.config.mode === 'High-Wind Chaos') {
        this.dropCrate();
      }
      const sdRound = this.config.mode === 'High-Wind Chaos' ? 5 : 8;
      if (this.round >= sdRound) {
        this.suddenDeath = true;
        this.targetWaterLevel = Math.max(440, this.targetWaterLevel - 30);
      }
    }

    this.startTurn(next);
  }

  private checkVictory(): boolean {
    if (this.winnerBroadcast) return true;
    const alive = this.tanks.filter((t) => t.alive);
    const humans = this.tanks.filter((t) => !t.isBot && !t.disconnected);
    const aliveHumans = alive.filter((t) => !t.isBot && !t.disconnected);
    const allHumansEliminated = humans.length > 0 && aliveHumans.length === 0;

    if (this.config.mode === 'Team War') {
      const aAlive = alive.filter((t) => t.team === 'A');
      const bAlive = alive.filter((t) => t.team === 'B');
      if (aAlive.length === 0 || bAlive.length === 0) {
        const winnerTeam: TeamId | null =
          aAlive.length > 0 ? 'A' : bAlive.length > 0 ? 'B' : null;
        const label =
          winnerTeam === 'A' ? 'TEAM A VICTORY!' : winnerTeam === 'B' ? 'TEAM B VICTORY!' : 'MUTUAL ANNIHILATION!';
        this.finishMatch(label, winnerTeam);
        return true;
      }
      if (allHumansEliminated) {
        const aHp = aAlive.reduce((sum, t) => sum + t.hp, 0);
        const bHp = bAlive.reduce((sum, t) => sum + t.hp, 0);
        const aKills = this.tanks.filter((t) => t.team === 'A').reduce((sum, t) => sum + t.kills, 0);
        const bKills = this.tanks.filter((t) => t.team === 'B').reduce((sum, t) => sum + t.kills, 0);
        const aDmg = this.tanks.filter((t) => t.team === 'A').reduce((sum, t) => sum + t.damageDealt, 0);
        const bDmg = this.tanks.filter((t) => t.team === 'B').reduce((sum, t) => sum + t.damageDealt, 0);
        const winnerTeam: TeamId =
          aAlive.length !== bAlive.length
            ? aAlive.length > bAlive.length
              ? 'A'
              : 'B'
            : aHp !== bHp
              ? aHp > bHp
                ? 'A'
                : 'B'
              : aKills !== bKills
                ? aKills > bKills
                  ? 'A'
                  : 'B'
                : aDmg >= bDmg
                  ? 'A'
                  : 'B';
        this.finishMatch(winnerTeam === 'A' ? 'TEAM A VICTORY!' : 'TEAM B VICTORY!', winnerTeam);
        return true;
      }
      return false;
    }

    if (alive.length <= 1) {
      const winner = alive[0];
      const label = winner ? `${winner.name.toUpperCase()} WINS!` : 'DRAW — TOTAL CARNAGE!';
      this.finishMatch(label, winner?.team ?? null);
      return true;
    }

    if (allHumansEliminated) {
      const leader = [...alive].sort(
        (a, b) => b.kills - a.kills || b.hp - a.hp || b.damageDealt - a.damageDealt
      )[0];
      const label = leader ? `${leader.name.toUpperCase()} WINS!` : 'DRAW — TOTAL CARNAGE!';
      this.finishMatch(label, leader?.team ?? null);
      return true;
    }
    return false;
  }

  private finishMatch(winnerLabel: string, winnerTeam: TeamId | null): void {
    this.phase = 'game_over';
    this.banner = winnerLabel;
    this.winnerBroadcast = true;
    const standings: StandingEntry[] = [...this.tanks]
      .sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (b.kills !== a.kills) return b.kills - a.kills;
        if (b.hp !== a.hp) return b.hp - a.hp;
        return b.damageDealt - a.damageDealt;
      })
      .map((t) => ({
        id: t.id,
        name: t.name,
        color: t.avatarColor,
        team: t.team,
        alive: t.alive,
        hp: t.hp,
        kills: t.kills,
        damageDealt: t.damageDealt,
        isBot: t.isBot
      }));
    this.winnerLabel = winnerLabel;
    this.winnerTeam = winnerTeam;
    this.standings = standings;
    this.emitFx({ kind: 'sfx', sound: 'victory', gain: 1.0 });
    this.callbacks.onPacket({
      g: GAME_TAG,
      t: 'over',
      winnerLabel,
      winnerTeam,
      standings
    });
  }

  private updateCamera(dt: number): void {
    let tx = WORLD_W * 0.5;
    let ty = WORLD_H * 0.5;
    let tz = 1.0;

    if (this.projectiles.length > 0 && this.projectiles.length <= 3) {
      // Smoothly track hero projectile flight!
      const p = this.projectiles[0];
      tx = p.x;
      ty = Math.max(220, Math.min(WORLD_H - 220, p.y));
      tz = 1.08;
    } else if (this.jets.length > 0) {
      tx = this.jets[0].targetX;
      ty = WORLD_H * 0.48;
      tz = 1.02;
    } else if (this.phase === 'aiming' || this.phase === 'turn_intro') {
      const a = this.getActiveTank();
      if (a && a.alive) {
        tx = a.x * 0.35 + WORLD_W * 0.5 * 0.65;
        ty = WORLD_H * 0.5;
        tz = 1.0;
      }
    }

    const lerp = 1 - Math.exp(-5 * dt);
    this.camX += (tx - this.camX) * lerp;
    this.camY += (ty - this.camY) * lerp;
    this.camZoom += (tz - this.camZoom) * lerp;
  }

  public getSnapshotPacket(): HostToClientPacket {
    const tanks: CompactTankSnap[] = this.tanks.map((t) => ({
      id: t.id,
      x: Math.round(t.x * 10) / 10,
      y: Math.round(t.y * 10) / 10,
      vx: Math.round(t.vx),
      vy: Math.round(t.vy),
      a: Math.round(t.angleDeg * 10) / 10,
      p: Math.round(t.power * 10) / 10,
      hp: t.hp,
      al: t.alive,
      f: Math.round(t.fuel),
      sl: Math.round(t.slopeAngle * 100) / 100,
      fc: t.facing,
      g: t.grounded,
      w: t.weaponId,
      am: { ...t.ammo },
      la: t.lastShotAngle,
      lp: t.lastShotPower,
      k: t.kills,
      dd: t.damageDealt,
      rc: Math.round(t.recoil * 100) / 100,
      hf: Math.round(t.hitFlash * 100) / 100,
      tx: Math.round(t.targetX),
      ty: Math.round(t.targetY),
      fr: t.frozenTurns,
      lk: t.lockedShot,
      jp: Math.round(t.jetpackFuel * 100) / 100
    }));

    const projs: CompactProjSnap[] = this.projectiles.map((p) => ({
      id: p.id,
      ow: p.ownerId,
      k: p.kind,
      w: p.weaponId,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      r: p.radius,
      c: p.color,
      ac: p.accent,
      fu: Math.max(0, Math.round(p.fuse * 10) / 10),
      dr: p.drilling
    }));

    const crates: CompactCrateSnap[] = this.crates.map((c) => ({
      id: c.id,
      x: Math.round(c.x),
      y: Math.round(c.y),
      g: c.grounded,
      k: c.kind,
      w: c.weaponId,
      am: c.amount
    }));

    const jets: CompactJetSnap[] = this.jets.map((j) => ({
      id: j.id,
      x: Math.round(j.x),
      y: Math.round(j.y),
      d: j.dir,
      c: j.color
    }));

    return {
      g: GAME_TAG,
      t: 'snap',
      seq: ++this.seq,
      phase: this.phase,
      round: this.round,
      turnIndex: this.turnIndex,
      turnTimer: Math.max(0, Math.round(this.turnTimer * 10) / 10),
      wind: this.wind,
      waterLevel: Math.round(this.waterLevel * 10) / 10,
      activePlayerId: this.getActiveTank()?.id ?? '',
      tanks,
      projs,
      crates,
      jets,
      camX: Math.round(this.camX),
      camY: Math.round(this.camY),
      camZoom: Math.round(this.camZoom * 100) / 100,
      banner: this.banner,
      suddenDeath: this.suddenDeath,
      opCount: this.opLog.length
    };
  }

  private broadcastSnapshot(): void {
    this.callbacks.onPacket(this.getSnapshotPacket());
  }
}
