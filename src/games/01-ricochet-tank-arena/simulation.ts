import type { LobbyPlayer } from '@shared/types';
import { computeBotInput, createBotMemory, type BotMemory } from './ai';
import { generateMaze } from './maze';
import {
  resolveCircleMaze,
  segmentHitsCircle,
  sweepCircleVsMaze,
  traceBounceBeam,
  turnToward,
  wrapAngle
} from './physics';
import {
  CRATE_RADIUS,
  CRATE_WEAPONS,
  DASH_COOLDOWN,
  DASH_DURATION,
  DASH_SPEED,
  EMP_RADIUS,
  HOMING_RADIUS,
  INSTAGIB_RELOAD,
  MAX_ACTIVE_SHELLS_PER_TANK,
  MINI_SHELL_RADIUS,
  MINE_BLAST_RADIUS,
  MINE_RADIUS,
  MINE_TRIGGER_RADIUS,
  MODE_ORDER,
  PROJECTILE_KINDS,
  RC_RADIUS,
  ROUND_COUNTDOWN_SEC,
  ROUND_END_SEC,
  SHELL_LIFETIME,
  SHELL_RADIUS,
  SHELL_SPEED,
  STANDARD_RELOAD,
  SUDDEN_DEATH_DELAY,
  SUDDEN_DEATH_DURATION,
  TANK_PALETTE,
  TANK_RADIUS,
  TANK_REVERSE_SPEED,
  TANK_SPEED,
  TANK_TURN_SPEED,
  TEAM_A_COLOR,
  TEAM_B_COLOR,
  WALL_HALF_T,
  WEAPON_META,
  WEAPON_ORDER,
  type CrateEntity,
  type CrateWeaponId,
  type KillFeedItem,
  type MatchBanner,
  type MatchPhase,
  type MazeData,
  type PlayerInputState,
  type ProjectileEntity,
  type RoundZoneState,
  type SimEvent,
  type TankEntity,
  type TankMode,
  type TankSettings,
  type WeaponId,
  type WireCrateTuple,
  type WireMazePacket,
  type WireMineTuple,
  type WireProjectileTuple,
  type WireSnapshotPacket,
  type WireTankTuple
} from './types';

const BOT_NAMES = [
  'Volt-AI',
  'Nova-Bot',
  'Kilo-AI',
  'Pixel-Bot',
  'Apex-AI',
  'Echo-Bot',
  'Vex-AI',
  'Flux-Bot',
  'Orbit-AI'
];

export interface SimulationConfig {
  players: LobbyPlayer[];
  settings: TankSettings;
}

export class TankArenaSimulation {
  settings: TankSettings;
  maze: MazeData;
  tanks: TankEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  mines: {
    id: number;
    ownerId: string;
    ownerTeam: 'A' | 'B' | 'FFA';
    color: string;
    x: number;
    y: number;
    age: number;
    armed: boolean;
    pulse: number;
  }[] = [];
  crates: CrateEntity[] = [];
  killFeed: KillFeedItem[] = [];

  phase: MatchPhase = 'countdown';
  phaseTimer = ROUND_COUNTDOWN_SEC;
  roundNumber = 1;
  roundTime = 0;
  tick = 0;
  teamAScore = 0;
  teamBScore = 0;
  banner: MatchBanner | null = null;
  zone: RoundZoneState;

  private nextMazeId = 1;
  private nextEntityId = 1;
  private nextKillId = 1;
  private crateSpawnTimer = 3.2;
  private inputs = new Map<string, PlayerInputState>();
  private botMemories = new Map<string, BotMemory>();
  private pendingEvents: SimEvent[] = [];
  private baseLobbyPlayers: LobbyPlayer[];
  private hitstopTimer = 0;
  private humanElimTimer = 0;

  constructor(config: SimulationConfig) {
    this.settings = {
      scoreLimit: Math.max(3, Math.min(30, Number(config.settings.scoreLimit) || 10)),
      bounces: Math.max(1, Math.min(6, Number(config.settings.bounces) || 3)),
      suddenDeath: Boolean(config.settings.suddenDeath),
      mode: config.settings.mode || 'Free-for-All'
    };
    this.baseLobbyPlayers = [...config.players];
    this.maze = generateMaze(this.nextMazeId++, Math.max(2, this.baseLobbyPlayers.length), this.isTeamMode());
    this.zone = this.createInitialZone();
    this.resetMatch();
  }

  isTeamMode(): boolean {
    return this.settings.mode === 'Team Deathmatch';
  }

  isGauntletMode(): boolean {
    return this.settings.mode === 'Solo Bot Gauntlet';
  }

  isInstagibMode(): boolean {
    return this.settings.mode === 'One-Shot Instagib';
  }

  private createInitialZone(): RoundZoneState {
    return {
      enabled: this.settings.suddenDeath,
      active: false,
      progress: 0,
      minX: WALL_HALF_T,
      minY: WALL_HALF_T,
      maxX: this.maze.width - WALL_HALF_T,
      maxY: this.maze.height - WALL_HALF_T,
      countdown: this.settings.suddenDeath ? SUDDEN_DEATH_DELAY : 0
    };
  }

  private buildRoster(): LobbyPlayer[] {
    const roster = [...this.baseLobbyPlayers];
    const teamMode = this.isTeamMode();

    if (this.isGauntletMode()) {
      // Keep humans + ensure escalating bot wave
      const humans = roster.filter((p) => !p.isBot);
      const waveBotCount = Math.min(9, 2 + this.roundNumber);
      const bots: LobbyPlayer[] = [];
      for (let i = 0; i < waveBotCount; i++) {
        bots.push({
          id: `gauntlet-bot-${i}`,
          name: BOT_NAMES[i % BOT_NAMES.length],
          avatarColor: TANK_PALETTE[(i + 1) % TANK_PALETTE.length],
          avatarBadge: 'AI',
          isHost: false,
          isBot: true,
          ready: true,
          team: 'B',
          pingMs: 0,
          appVersion: '1.0.0',
          connectedAt: 0
        });
      }
      return [
        ...humans.map((h) => ({ ...h, team: 'A' as const })),
        ...bots
      ];
    }

    // Guarantee instant fun in 1-player solo mode!
    if (roster.length === 1) {
      const targetBots = 3;
      for (let i = 0; i < targetBots; i++) {
        roster.push({
          id: `solo-bot-${i}`,
          name: BOT_NAMES[i % BOT_NAMES.length],
          avatarColor: TANK_PALETTE[(i + 1) % TANK_PALETTE.length],
          avatarBadge: 'AI',
          isHost: false,
          isBot: true,
          ready: true,
          team: teamMode ? (i === 0 ? 'A' : 'B') : 'FFA',
          pingMs: 0,
          appVersion: '1.0.0',
          connectedAt: 0
        });
      }
    }

    if (teamMode) {
      // Auto-balance any unassigned FFA players cleanly between Team A and B
      let countA = roster.filter((p) => p.team === 'A').length;
      let countB = roster.filter((p) => p.team === 'B').length;
      return roster.map((p) => {
        if (p.team === 'A' || p.team === 'B') return p;
        const assign = countA <= countB ? 'A' : 'B';
        if (assign === 'A') countA++;
        else countB++;
        return { ...p, team: assign };
      });
    }

    return roster.map((p) => ({ ...p, team: 'FFA' as const }));
  }

  updateLobbyPlayers(players: LobbyPlayer[]): void {
    // Merge incoming lobby roster without EVER dropping existing match participants or tanks
    const incomingById = new Map(players.map((p) => [p.id, p]));
    const mergedBase: LobbyPlayer[] = [];
    const seen = new Set<string>();

    for (const prev of this.baseLobbyPlayers) {
      seen.add(prev.id);
      const inc = incomingById.get(prev.id);
      if (inc) {
        mergedBase.push({ ...prev, ...inc, disconnected: Boolean(inc.disconnected) });
      } else {
        mergedBase.push({ ...prev, disconnected: true });
      }
    }
    for (const inc of players) {
      if (!seen.has(inc.id)) {
        seen.add(inc.id);
        mergedBase.push({ ...inc, disconnected: Boolean(inc.disconnected) });
      }
    }
    this.baseLobbyPlayers = mergedBase;

    // Update disconnected flags in-place on existing match tanks (NEVER delete!)
    for (const t of this.tanks) {
      if (t.id.startsWith('solo-bot-') || t.id.startsWith('gauntlet-bot-')) continue;
      const lp = incomingById.get(t.id);
      const wasDisconnected = Boolean(t.disconnected);
      const nowDisconnected = lp ? Boolean(lp.disconnected) : true;
      t.disconnected = nowDisconnected;
      if (lp) {
        t.name = lp.name;
      }
      if (nowDisconnected) {
        this.inputs.delete(t.id);
        t.vx = 0;
        t.vy = 0;
        t.lastFirePressed = false;
        t.lastDashPressed = false;
      } else if (wasDisconnected && !nowDisconnected) {
        // Rejoined mid-match: restore full control with brief spawn-protection invulnerability
        this.inputs.delete(t.id);
        t.lastFirePressed = false;
        t.lastDashPressed = false;
        t.rejoinInvulnTimer = Math.max(t.rejoinInvulnTimer ?? 0, 2.5);
      }
    }
  }

  resetMatch(): void {
    this.roundNumber = 1;
    this.teamAScore = 0;
    this.teamBScore = 0;
    this.killFeed = [];
    this.tanks = [];
    this.botMemories.clear();
    this.inputs.clear();
    this.setupRosterTanks(true);
    this.startRound();
  }

  private setupRosterTanks(resetStats: boolean): void {
    const roster = this.buildRoster();
    const prevMap = new Map(this.tanks.map((t) => [t.id, t]));
    const nextTanks: TankEntity[] = [];

    roster.forEach((p, idx) => {
      const existing = prevMap.get(p.id);
      const color = this.isTeamMode()
        ? (p.team === 'A' ? TEAM_A_COLOR : TEAM_B_COLOR)
        : (p.avatarColor || TANK_PALETTE[idx % TANK_PALETTE.length]);

      if (existing && !resetStats) {
        existing.team = p.team;
        existing.color = color;
        existing.disconnected = Boolean(p.disconnected);
        nextTanks.push(existing);
      } else {
        nextTanks.push({
          id: p.id,
          name: p.name,
          color,
          isBot: p.isBot,
          team: p.team,
          x: 100,
          y: 100,
          vx: 0,
          vy: 0,
          hullAngle: 0,
          turretAngle: 0,
          alive: true,
          shieldHp: 0,
          shieldTimer: 0,
          weapon: this.isInstagibMode() ? 'rail' : 'standard',
          ammo: this.isInstagibMode() ? 999 : 0,
          reloadTimer: 0,
          dashTimer: 0,
          dashCooldown: 0,
          dashDirX: 1,
          dashDirY: 0,
          stunTimer: 0,
          zoneExposure: 0,
          gatlingRemaining: 0,
          gatlingTimer: 0,
          recoil: 0,
          activeRcId: null,
          activeShells: 0,
          lives: this.isGauntletMode() && !p.isBot ? 3 : 1,
          kills: 0,
          deaths: 0,
          bankKills: 0,
          roundWins: 0,
          streak: 0,
          bestStreak: 0,
          score: 0,
          inputSeq: 0,
          lastFirePressed: false,
          lastDashPressed: false,
          treadAccum: 0,
          disconnected: Boolean(p.disconnected),
          rejoinInvulnTimer: 0
        });
      }
    });

    // Never drop any previously active non-bot tank during mid-match Gauntlet wave rebuilds
    if (!resetStats) {
      const nextIds = new Set(nextTanks.map((t) => t.id));
      for (const prev of this.tanks) {
        if (!prev.isBot && !nextIds.has(prev.id)) {
          prev.disconnected = true;
          nextTanks.push(prev);
        }
      }
    }

    this.tanks = nextTanks;
  }

  private startRound(): void {
    if (this.isGauntletMode()) {
      this.setupRosterTanks(false);
    }
    this.maze = generateMaze(
      this.nextMazeId++,
      Math.max(2, this.tanks.length),
      this.isTeamMode(),
      Date.now() & 0xffff
    );
    this.projectiles = [];
    this.mines = [];
    this.crates = [];
    this.roundTime = 0;
    this.zone = this.createInitialZone();
    this.crateSpawnTimer = this.isInstagibMode() ? 5.5 : 2.6;
    this.phase = 'countdown';
    this.phaseTimer = ROUND_COUNTDOWN_SEC;
    this.hitstopTimer = 0;
    this.humanElimTimer = 0;

    const cx = this.maze.width * 0.5;
    const cy = this.maze.height * 0.5;

    let teamAIdx = 0;
    let teamBIdx = 0;
    const teamMode = this.isTeamMode();

    this.tanks.forEach((t, i) => {
      let spawnIdx = i;
      if (teamMode && this.maze.spawns.length >= 2) {
        // Interleaved spawns: even indices = Team A (left), odd indices = Team B (right)
        spawnIdx = t.team === 'A' ? teamAIdx++ * 2 : teamBIdx++ * 2 + 1;
      }
      const sp = this.maze.spawns[spawnIdx % this.maze.spawns.length] ?? { x: cx, y: cy };
      t.x = sp.x;
      t.y = sp.y;
      t.vx = 0;
      t.vy = 0;
      const aimCenter = Math.atan2(cy - sp.y, cx - sp.x);
      t.hullAngle = aimCenter;
      t.turretAngle = aimCenter;
      t.alive = !this.isGauntletMode() || t.isBot || t.lives > 0;
      t.shieldHp = 0;
      t.shieldTimer = 0;
      t.weapon = this.isInstagibMode() ? 'rail' : 'standard';
      t.ammo = this.isInstagibMode() ? 999 : 0;
      t.reloadTimer = 0.2;
      t.dashTimer = 0;
      t.dashCooldown = 0;
      t.stunTimer = 0;
      t.zoneExposure = 0;
      t.gatlingRemaining = 0;
      t.gatlingTimer = 0;
      t.recoil = 0;
      t.activeRcId = null;
      t.activeShells = 0;
      t.lastFirePressed = false;
      t.lastDashPressed = false;

      if (t.isBot) {
        this.botMemories.set(t.id, createBotMemory(sp.x, sp.y));
      }
    });

    this.banner = {
      title: this.isGauntletMode() ? `WAVE ${this.roundNumber}` : `ROUND ${this.roundNumber}`,
      subtitle: this.isInstagibMode()
        ? 'ONE-SHOT INSTAGIB · RAIL LASERS'
        : this.isTeamMode()
          ? `TEAM A ${this.teamAScore}  —  TEAM B ${this.teamBScore}`
          : `${this.settings.bounces}-BOUNCE RICOCHET ARENA`,
      accent: '#38BDF8'
    };

    this.pendingEvents.push({ kind: 'round-start', round: this.roundNumber });
  }

  setInput(playerId: string, input: PlayerInputState): void {
    this.inputs.set(playerId, input);
  }

  drainEvents(): SimEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  step(dt: number): void {
    this.tick++;

    // Brief celebratory hitstop micro-freeze on dramatic eliminations
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    if (this.phase === 'countdown') {
      this.phaseTimer -= dt;
      // Let players aim turrets during countdown!
      for (const t of this.tanks) {
        const inp = this.inputs.get(t.id);
        if (inp && !t.isBot) {
          t.turretAngle = turnToward(t.turretAngle, inp.aimAngle, dt * 14);
        }
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.banner = null;
      }
      return;
    }

    if (this.phase === 'round-end') {
      this.phaseTimer -= dt;
      // Keep particles/projectiles drifting subtly? Clearing velocities keeps end crisp
      this.updateProjectiles(dt);
      if (this.phaseTimer <= 0) {
        if (this.checkMatchWinner()) {
          return;
        }
        this.roundNumber++;
        this.startRound();
      }
      return;
    }

    if (this.phase === 'match-end') {
      return;
    }

    // Active Playing Phase
    this.roundTime += dt;
    this.updateZone(dt);
    this.updateCrates(dt);
    this.updateTanks(dt);
    this.updateProjectiles(dt);
    this.updateMines(dt);
    this.checkRoundOutcome(dt);
  }

  private updateZone(dt: number): void {
    if (!this.zone.enabled) return;
    const rem = SUDDEN_DEATH_DELAY - this.roundTime;
    this.zone.countdown = Math.max(0, rem);
    if (rem <= 0) {
      this.zone.active = true;
      const p = Math.min(1, Math.max(0, (-rem) / SUDDEN_DEATH_DURATION));
      this.zone.progress = p;
      const halfW = this.maze.width * 0.5;
      const halfH = this.maze.height * 0.5;
      const targetHalfW = 72;
      const targetHalfH = 72;
      const curHalfW = halfW - (halfW - targetHalfW) * p;
      const curHalfH = halfH - (halfH - targetHalfH) * p;
      this.zone.minX = halfW - curHalfW;
      this.zone.maxX = halfW + curHalfW;
      this.zone.minY = halfH - curHalfH;
      this.zone.maxY = halfH + curHalfH;
    }
    void dt;
  }

  private updateCrates(dt: number): void {
    this.crateSpawnTimer -= dt;
    const maxCrates = Math.min(5, Math.max(2, Math.floor(this.tanks.length / 2) + 1));

    if (this.crateSpawnTimer <= 0 && this.crates.length < maxCrates) {
      this.spawnCrate();
      this.crateSpawnTimer = this.isInstagibMode() ? 7.5 : 4.2 + Math.random() * 2.2;
    }

    for (const c of this.crates) {
      c.age += dt;
      c.bobPhase += dt * 3.4;
    }
  }

  private spawnCrate(): void {
    const pool: CrateWeaponId[] = this.isInstagibMode()
      ? ['shield', 'emp', 'mine']
      : [...CRATE_WEAPONS];
    const weapon = pool[Math.floor(Math.random() * pool.length)];

    for (let attempt = 0; attempt < 30; attempt++) {
      const col = Math.floor(Math.random() * this.maze.cols);
      const row = Math.floor(Math.random() * this.maze.rows);
      const x = (col + 0.5) * this.maze.cellSize;
      const y = (row + 0.5) * this.maze.cellSize;

      if (this.zone.active) {
        if (x < this.zone.minX + 30 || x > this.zone.maxX - 30 || y < this.zone.minY + 30 || y > this.zone.maxY - 30) {
          continue;
        }
      }

      let blocked = false;
      for (const t of this.tanks) {
        if (t.alive && Math.hypot(t.x - x, t.y - y) < 88) { blocked = true; break; }
      }
      if (blocked) continue;
      for (const c of this.crates) {
        if (Math.hypot(c.x - x, c.y - y) < 64) { blocked = true; break; }
      }
      if (blocked) continue;

      this.crates.push({
        id: this.nextEntityId++,
        weapon,
        x,
        y,
        age: 0,
        bobPhase: Math.random() * Math.PI * 2
      });
      return;
    }
  }

  private updateTanks(dt: number): void {
    const skill = this.isGauntletMode() ? Math.min(1.55, 0.92 + this.roundNumber * 0.11) : 1.0;

    for (const t of this.tanks) {
      if (!t.alive) continue;

      t.reloadTimer = Math.max(0, t.reloadTimer - dt);
      t.dashCooldown = Math.max(0, t.dashCooldown - dt);
      t.recoil = Math.max(0, t.recoil - dt * 5.5);

      if (t.shieldTimer > 0) {
        t.shieldTimer -= dt;
        if (t.shieldTimer <= 0) {
          t.shieldTimer = 0;
          t.shieldHp = 0;
        }
      }

      if (t.stunTimer > 0) {
        t.stunTimer = Math.max(0, t.stunTimer - dt);
      }

      if ((t.rejoinInvulnTimer ?? 0) > 0) {
        t.rejoinInvulnTimer = Math.max(0, (t.rejoinInvulnTimer ?? 0) - dt);
      }

      if (t.disconnected && !t.isBot) {
        t.vx = 0;
        t.vy = 0;
        t.dashTimer = 0;
        t.lastFirePressed = false;
        t.lastDashPressed = false;
        continue;
      }

      // Compute input (AI bot or human)
      let inp: PlayerInputState;
      if (t.isBot) {
        let mem = this.botMemories.get(t.id);
        if (!mem) {
          mem = createBotMemory(t.x, t.y);
          this.botMemories.set(t.id, mem);
        }
        inp = computeBotInput(
          mem,
          t,
          dt,
          this.maze,
          this.tanks,
          this.projectiles,
          this.mines,
          this.crates,
          this.zone,
          this.settings.bounces,
          skill
        );
      } else {
        inp = this.inputs.get(t.id) ?? {
          seq: 0,
          mvx: 0,
          mvy: 0,
          aimAngle: t.turretAngle,
          fire: false,
          dash: false,
          driveStyle: 'direct'
        };
      }

      // Check RC active shell guidance
      if (t.activeRcId !== null) {
        const rc = this.projectiles.find((p) => p.id === t.activeRcId);
        if (!rc) {
          t.activeRcId = null;
        } else {
          const desired = inp.aimAngle;
          const curAng = Math.atan2(rc.vy, rc.vx);
          const nextAng = turnToward(curAng, desired, dt * 6.8);
          const spd = Math.hypot(rc.vx, rc.vy);
          rc.vx = Math.cos(nextAng) * spd;
          rc.vy = Math.sin(nextAng) * spd;
          t.turretAngle = turnToward(t.turretAngle, nextAng, dt * 10);

          const fireEdge = inp.fire && !t.lastFirePressed;
          if (fireEdge) {
            this.detonateProjectile(rc, true);
            t.activeRcId = null;
          }
          t.lastFirePressed = inp.fire;
          t.lastDashPressed = inp.dash;
          t.vx *= 0.85;
          t.vy *= 0.85;
          continue; // Tank stays planted while guiding RC shell!
        }
      }

      // Dash trigger
      const dashEdge = inp.dash && !t.lastDashPressed;
      t.lastDashPressed = inp.dash;
      if (dashEdge && t.dashCooldown <= 0 && t.stunTimer <= 0) {
        let dx = Math.cos(t.hullAngle);
        let dy = Math.sin(t.hullAngle);
        if (inp.driveStyle === 'direct' && Math.hypot(inp.mvx, inp.mvy) > 0.2) {
          const m = Math.hypot(inp.mvx, inp.mvy);
          dx = inp.mvx / m;
          dy = inp.mvy / m;
        }
        t.dashDirX = dx;
        t.dashDirY = dy;
        t.dashTimer = DASH_DURATION;
        t.dashCooldown = DASH_COOLDOWN;
        this.pendingEvents.push({
          kind: 'dash',
          x: t.x,
          y: t.y,
          angle: Math.atan2(dy, dx),
          color: t.color
        });
      }

      // Locomotion
      const speedMult = t.stunTimer > 0 ? 0.34 : 1.0;
      if (t.dashTimer > 0) {
        t.dashTimer = Math.max(0, t.dashTimer - dt);
        t.vx = t.dashDirX * DASH_SPEED * speedMult;
        t.vy = t.dashDirY * DASH_SPEED * speedMult;
        t.hullAngle = turnToward(t.hullAngle, Math.atan2(t.dashDirY, t.dashDirX), dt * 22);
      } else if (inp.driveStyle === 'hull') {
        t.hullAngle = wrapAngle(t.hullAngle + inp.mvx * TANK_TURN_SPEED * speedMult * dt);
        const fwd = inp.mvy;
        const spd = (fwd >= 0 ? TANK_SPEED : TANK_REVERSE_SPEED) * speedMult;
        t.vx = Math.cos(t.hullAngle) * fwd * spd;
        t.vy = Math.sin(t.hullAngle) * fwd * spd;
      } else {
        const mag = Math.min(1, Math.hypot(inp.mvx, inp.mvy));
        if (mag > 0.08) {
          const desired = Math.atan2(inp.mvy, inp.mvx);
          t.hullAngle = turnToward(t.hullAngle, desired, dt * 13);
          t.vx = (inp.mvx / Math.max(1, mag)) * mag * TANK_SPEED * speedMult;
          t.vy = (inp.mvy / Math.max(1, mag)) * mag * TANK_SPEED * speedMult;
        } else {
          t.vx = 0;
          t.vy = 0;
        }
      }

      t.x += t.vx * dt;
      t.y += t.vy * dt;
      const resolved = resolveCircleMaze(this.maze, t.x, t.y, TANK_RADIUS);
      t.x = resolved.x;
      t.y = resolved.y;

      // Turret tracks aim angle crisply
      t.turretAngle = turnToward(t.turretAngle, inp.aimAngle, dt * (t.stunTimer > 0 ? 5 : 18));

      // Active Gatling auto-burst sequence
      if (t.gatlingRemaining > 0) {
        t.gatlingTimer -= dt;
        if (t.gatlingTimer <= 0) {
          t.gatlingTimer = 0.085;
          t.gatlingRemaining--;
          const spread = (Math.random() - 0.5) * 0.14;
          this.spawnShell(t, t.turretAngle + spread, 'mini', SHELL_SPEED * 1.15, Math.min(this.settings.bounces, 2), MINI_SHELL_RADIUS);
          t.recoil = 0.55;
          this.pendingEvents.push({
            kind: 'shot',
            x: t.x + Math.cos(t.turretAngle) * 20,
            y: t.y + Math.sin(t.turretAngle) * 20,
            angle: t.turretAngle,
            color: WEAPON_META.gatling.color,
            weapon: 'gatling'
          });
        }
      }

      // Firing
      const fireEdge = inp.fire && !t.lastFirePressed;
      t.lastFirePressed = inp.fire;
      if ((fireEdge || (inp.fire && t.weapon === 'standard' && t.reloadTimer <= 0)) && t.reloadTimer <= 0 && t.stunTimer <= 0) {
        this.fireTankWeapon(t);
      }

      // Power-up crate pickups
      for (let i = this.crates.length - 1; i >= 0; i--) {
        const c = this.crates[i];
        if (Math.hypot(c.x - t.x, c.y - t.y) <= TANK_RADIUS + CRATE_RADIUS + 2) {
          this.crates.splice(i, 1);
          this.grantWeapon(t, c.weapon);
          this.pendingEvents.push({
            kind: 'pickup',
            x: c.x,
            y: c.y,
            color: WEAPON_META[c.weapon].color,
            weapon: c.weapon,
            playerName: t.name,
            playerId: t.id
          });
        }
      }

      // Shrinking Sudden-Death Zone burn
      if (this.zone.active && (t.rejoinInvulnTimer ?? 0) <= 0) {
        const outside =
          t.x - TANK_RADIUS < this.zone.minX ||
          t.x + TANK_RADIUS > this.zone.maxX ||
          t.y - TANK_RADIUS < this.zone.minY ||
          t.y + TANK_RADIUS > this.zone.maxY;
        if (outside) {
          const prevTick = Math.floor(t.zoneExposure * 4);
          t.zoneExposure += dt / 0.85;
          if (Math.floor(t.zoneExposure * 4) > prevTick) {
            this.pendingEvents.push({ kind: 'zone-tick', x: t.x, y: t.y });
          }
          if (t.zoneExposure >= 1) {
            this.killTank(t, null, 'standard', 0, true);
          }
        } else {
          t.zoneExposure = Math.max(0, t.zoneExposure - dt * 1.4);
        }
      }
    }

    // Tank-to-tank solid separation
    for (let i = 0; i < this.tanks.length; i++) {
      const a = this.tanks[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.tanks.length; j++) {
        const b = this.tanks[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = TANK_RADIUS * 2;
        if (d < minD && d > 0.01) {
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          const ra = resolveCircleMaze(this.maze, a.x, a.y, TANK_RADIUS);
          const rb = resolveCircleMaze(this.maze, b.x, b.y, TANK_RADIUS);
          a.x = ra.x; a.y = ra.y;
          b.x = rb.x; b.y = rb.y;
        }
      }
    }
  }

  private grantWeapon(t: TankEntity, weapon: CrateWeaponId): void {
    if (weapon === 'shield') {
      // Instant rewarding activation without overwriting your offensive weapon!
      t.shieldHp = 1;
      t.shieldTimer = 14;
      return;
    }
    t.weapon = weapon;
    t.ammo = WEAPON_META[weapon].charges;
  }

  private consumeAmmo(t: TankEntity): void {
    if (this.isInstagibMode()) return;
    t.ammo--;
    if (t.ammo <= 0) {
      t.weapon = 'standard';
      t.ammo = 0;
    }
  }

  private fireTankWeapon(t: TankEntity): void {
    const mx = t.x + Math.cos(t.turretAngle) * (TANK_RADIUS + 6);
    const my = t.y + Math.sin(t.turretAngle) * (TANK_RADIUS + 6);
    const w = t.weapon;

    if (w === 'standard') {
      if (t.activeShells >= MAX_ACTIVE_SHELLS_PER_TANK) return;
      this.spawnShell(t, t.turretAngle, 'shell', SHELL_SPEED, this.settings.bounces, SHELL_RADIUS);
      t.reloadTimer = STANDARD_RELOAD;
      t.recoil = 1;
      this.pendingEvents.push({ kind: 'shot', x: mx, y: my, angle: t.turretAngle, color: t.color, weapon: 'standard' });
      return;
    }

    if (w === 'spread') {
      const angles = [-0.24, 0, 0.24];
      for (const off of angles) {
        this.spawnShell(t, t.turretAngle + off, 'spread', SHELL_SPEED * 1.02, Math.max(1, this.settings.bounces), SHELL_RADIUS * 0.92);
      }
      t.reloadTimer = 0.48;
      t.recoil = 1;
      this.consumeAmmo(t);
      this.pendingEvents.push({ kind: 'shot', x: mx, y: my, angle: t.turretAngle, color: WEAPON_META.spread.color, weapon: 'spread' });
      return;
    }

    if (w === 'rail') {
      // Prevent rail laser from originating on the far side of a thin wall when hugging it
      const muzzleHit = sweepCircleVsMaze(this.maze, t.x, t.y, mx - t.x, my - t.y, 1.5);
      const railX = muzzleHit ? muzzleHit.x + muzzleHit.nx * 0.6 : mx;
      const railY = muzzleHit ? muzzleHit.y + muzzleHit.ny * 0.6 : my;
      const pts = traceBounceBeam(this.maze, railX, railY, t.turretAngle, this.settings.bounces, 2200);
      this.pendingEvents.push({
        kind: 'laser',
        points: pts,
        color: this.isInstagibMode() ? t.color : WEAPON_META.rail.color,
        ownerId: t.id
      });
      this.pendingEvents.push({
        kind: 'shot',
        x: mx,
        y: my,
        angle: t.turretAngle,
        color: WEAPON_META.rail.color,
        weapon: 'rail'
      });

      // Hit check along every laser segment!
      for (let s = 0; s < pts.length - 1; s++) {
        const a = pts[s];
        const b = pts[s + 1];

        for (const other of this.tanks) {
          if (!other.alive) continue;
          // Direct shot (bounce 0) ignores shooter; bounced beam hits shooter too!
          if (other.id === t.id && s === 0) continue;
          // Friendly fire disabled in Team Deathmatch
          if (this.isTeamMode() && other.id !== t.id && other.team === t.team) continue;

          if (segmentHitsCircle(a.x, a.y, b.x, b.y, other.x, other.y, TANK_RADIUS + 3)) {
            this.hitTank(other, t, 'rail', s);
          }
        }

        // Laser also detonates mines on contact!
        for (let m = this.mines.length - 1; m >= 0; m--) {
          if (m >= this.mines.length) continue;
          const mine = this.mines[m];
          if (segmentHitsCircle(a.x, a.y, b.x, b.y, mine.x, mine.y, MINE_RADIUS + 4)) {
            this.detonateMine(mine, t);
          }
        }
      }

      t.reloadTimer = this.isInstagibMode() ? INSTAGIB_RELOAD : 0.45;
      t.recoil = 1;
      this.consumeAmmo(t);
      return;
    }

    if (w === 'homing') {
      const p = this.spawnShell(t, t.turretAngle, 'homing', SHELL_SPEED * 0.9, Math.max(2, this.settings.bounces + 1), HOMING_RADIUS);
      p.maxAge = 8.5;
      t.reloadTimer = 0.45;
      t.recoil = 1;
      this.consumeAmmo(t);
      this.pendingEvents.push({ kind: 'shot', x: mx, y: my, angle: t.turretAngle, color: WEAPON_META.homing.color, weapon: 'homing' });
      return;
    }

    if (w === 'mine') {
      const dropX = t.x - Math.cos(t.hullAngle) * (TANK_RADIUS + 8);
      const dropY = t.y - Math.sin(t.hullAngle) * (TANK_RADIUS + 8);
      const pos = resolveCircleMaze(this.maze, dropX, dropY, MINE_RADIUS);
      this.mines.push({
        id: this.nextEntityId++,
        ownerId: t.id,
        ownerTeam: t.team,
        color: t.color,
        x: pos.x,
        y: pos.y,
        age: 0,
        armed: false,
        pulse: 0
      });
      t.reloadTimer = 0.4;
      this.consumeAmmo(t);
      this.pendingEvents.push({ kind: 'shot', x: pos.x, y: pos.y, angle: t.hullAngle, color: WEAPON_META.mine.color, weapon: 'mine' });
      return;
    }

    if (w === 'gatling') {
      t.gatlingRemaining = 6;
      t.gatlingTimer = 0;
      t.reloadTimer = 0.72;
      this.consumeAmmo(t);
      return;
    }

    if (w === 'emp') {
      this.triggerEmp(t);
      t.reloadTimer = 0.45;
      this.consumeAmmo(t);
      return;
    }

    if (w === 'rc') {
      const p = this.spawnShell(t, t.turretAngle, 'rc', SHELL_SPEED * 0.78, Math.max(2, this.settings.bounces + 1), RC_RADIUS);
      p.maxAge = 5.5;
      t.activeRcId = p.id;
      t.reloadTimer = 0.35;
      t.recoil = 0.9;
      this.consumeAmmo(t);
      this.pendingEvents.push({ kind: 'shot', x: mx, y: my, angle: t.turretAngle, color: WEAPON_META.rc.color, weapon: 'rc' });
    }
  }

  private triggerEmp(owner: TankEntity): void {
    this.pendingEvents.push({
      kind: 'emp',
      x: owner.x,
      y: owner.y,
      maxRadius: EMP_RADIUS,
      color: WEAPON_META.emp.color
    });

    // Vaporize enemy/all nearby projectiles inside radius
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (Math.hypot(p.x - owner.x, p.y - owner.y) <= EMP_RADIUS) {
        this.pendingEvents.push({ kind: 'explode', x: p.x, y: p.y, color: '#818CF8', size: 0.35 });
        this.decrementOwnerShell(p);
        this.projectiles.splice(i, 1);
      }
    }

    // Disarm/remove nearby mines
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (Math.hypot(m.x - owner.x, m.y - owner.y) <= EMP_RADIUS) {
        this.pendingEvents.push({ kind: 'explode', x: m.x, y: m.y, color: '#818CF8', size: 0.45 });
        this.mines.splice(i, 1);
      }
    }

    // Crack shields & stun rivals
    for (const other of this.tanks) {
      if (!other.alive || other.id === owner.id) continue;
      if ((other.rejoinInvulnTimer ?? 0) > 0) continue;
      if (this.isTeamMode() && other.team === owner.team) continue;
      if (Math.hypot(other.x - owner.x, other.y - owner.y) <= EMP_RADIUS) {
        if (other.shieldHp > 0) {
          other.shieldHp = 0;
          other.shieldTimer = 0;
          this.pendingEvents.push({ kind: 'shield-hit', x: other.x, y: other.y, color: '#818CF8' });
        }
        other.stunTimer = 2.4;
      }
    }
  }

  private spawnShell(
    owner: TankEntity,
    angle: number,
    kind: ProjectileEntity['kind'],
    speed: number,
    maxBounces: number,
    radius: number
  ): ProjectileEntity {
    const targetX = owner.x + Math.cos(angle) * (TANK_RADIUS + radius + 2);
    const targetY = owner.y + Math.sin(angle) * (TANK_RADIUS + radius + 2);
    // Sweep from tank center to muzzle so shells never spawn on the far side of a thin wall
    const wallHit = sweepCircleVsMaze(this.maze, owner.x, owner.y, targetX - owner.x, targetY - owner.y, radius);
    const safeStart = wallHit
      ? { x: wallHit.x + wallHit.nx * 0.6, y: wallHit.y + wallHit.ny * 0.6 }
      : resolveCircleMaze(this.maze, targetX, targetY, radius);

    const p: ProjectileEntity = {
      id: this.nextEntityId++,
      kind,
      ownerId: owner.id,
      ownerTeam: owner.team,
      color: kind === 'shell' ? owner.color : WEAPON_META[kind === 'mini' ? 'gatling' : kind].color,
      x: safeStart.x,
      y: safeStart.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      bounces: 0,
      maxBounces,
      age: 0,
      maxAge: kind === 'mini' ? 3.5 : SHELL_LIFETIME,
      targetId: null
    };
    this.projectiles.push(p);
    owner.activeShells++;
    return p;
  }

  private decrementOwnerShell(p: ProjectileEntity): void {
    const owner = this.tanks.find((t) => t.id === p.ownerId);
    if (owner) {
      owner.activeShells = Math.max(0, owner.activeShells - 1);
      if (owner.activeRcId === p.id) owner.activeRcId = null;
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        if (p.kind === 'rc') {
          this.detonateProjectile(p, true);
        } else {
          this.decrementOwnerShell(p);
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      // Homing missile steering toward nearest hostile living tank
      if (p.kind === 'homing' && p.age > 0.16) {
        let target: TankEntity | null = null;
        let bestD = Infinity;
        for (const t of this.tanks) {
          if (!t.alive) continue;
          if (t.id === p.ownerId && p.age < 0.7 && p.bounces === 0) continue;
          if (this.isTeamMode() && t.team === p.ownerTeam && t.id !== p.ownerId) continue;
          const d = Math.hypot(t.x - p.x, t.y - p.y);
          if (d < bestD) { bestD = d; target = t; }
        }
        if (target) {
          p.targetId = target.id;
          const desired = Math.atan2(target.y - p.y, target.x - p.x);
          const cur = Math.atan2(p.vy, p.vx);
          const next = turnToward(cur, desired, dt * 3.8);
          const spd = Math.hypot(p.vx, p.vy);
          p.vx = Math.cos(next) * spd;
          p.vy = Math.sin(next) * spd;
        }
      }

      // Swept multi-bounce physics so fast shells NEVER tunnel through walls!
      let rem = dt;
      let alive = true;
      for (let sub = 0; sub < 3 && rem > 0.0001 && alive; sub++) {
        const dx = p.vx * rem;
        const dy = p.vy * rem;
        const hit = sweepCircleVsMaze(this.maze, p.x, p.y, dx, dy, p.radius);
        const endX = hit ? hit.x : p.x + dx;
        const endY = hit ? hit.y : p.y + dy;

        // Check mines along swept segment
        for (let m = this.mines.length - 1; m >= 0; m--) {
          if (m >= this.mines.length) continue;
          const mine = this.mines[m];
          if (mine.age < 0.25 && mine.ownerId === p.ownerId) continue;
          if (segmentHitsCircle(p.x, p.y, endX, endY, mine.x, mine.y, MINE_RADIUS + p.radius)) {
            const shooter = this.tanks.find((t) => t.id === p.ownerId) ?? null;
            this.detonateMine(mine, shooter);
            this.detonateProjectile(p, false);
            alive = false;
            break;
          }
        }
        if (!alive) break;

        // Check tanks along swept segment
        for (const t of this.tanks) {
          if (!t.alive) continue;
          // Self-damage armed after Bounce #1!
          if (t.id === p.ownerId && p.bounces === 0 && !(p.kind === 'rc' && p.age > 0.55)) continue;
          // No friendly fire in Team Deathmatch
          if (this.isTeamMode() && t.id !== p.ownerId && t.team === p.ownerTeam) continue;

          if (segmentHitsCircle(p.x, p.y, endX, endY, t.x, t.y, TANK_RADIUS + p.radius)) {
            const shooter = this.tanks.find((k) => k.id === p.ownerId) ?? null;
            const weaponId: WeaponId = p.kind === 'mini' ? 'gatling' : p.kind === 'shell' ? 'standard' : p.kind;
            const bouncedOffShield = this.hitTank(t, shooter, weaponId, p.bounces);
            if (bouncedOffShield) {
              // Reflect shell dramatically off the shield dome!
              const nx = (p.x - t.x) / Math.max(1, Math.hypot(p.x - t.x, p.y - t.y));
              const ny = (p.y - t.y) / Math.max(1, Math.hypot(p.x - t.x, p.y - t.y));
              const dot = p.vx * nx + p.vy * ny;
              p.vx -= 2 * dot * nx;
              p.vy -= 2 * dot * ny;
              p.x = t.x + nx * (TANK_RADIUS + p.radius + 5);
              p.y = t.y + ny * (TANK_RADIUS + p.radius + 5);
              p.bounces++;
              rem = 0;
            } else {
              this.detonateProjectile(p, p.kind === 'rc' || p.kind === 'homing');
              alive = false;
            }
            break;
          }
        }
        if (!alive) break;

        if (hit) {
          p.x = hit.x + hit.nx * 0.55;
          p.y = hit.y + hit.ny * 0.55;
          rem *= 1 - hit.t;

          if (p.bounces >= p.maxBounces) {
            this.pendingEvents.push({
              kind: 'explode',
              x: hit.x,
              y: hit.y,
              color: p.color,
              size: p.kind === 'rc' || p.kind === 'homing' ? 0.9 : 0.45
            });
            if (p.kind === 'rc') {
              this.detonateProjectile(p, true);
            } else {
              this.decrementOwnerShell(p);
              const idx = this.projectiles.indexOf(p);
              if (idx !== -1) this.projectiles.splice(idx, 1);
            }
            alive = false;
            break;
          }

          const dot = p.vx * hit.nx + p.vy * hit.ny;
          p.vx -= 2 * dot * hit.nx;
          p.vy -= 2 * dot * hit.ny;
          p.bounces++;
          this.pendingEvents.push({
            kind: 'bounce',
            x: hit.x,
            y: hit.y,
            nx: hit.nx,
            ny: hit.ny,
            bounces: p.bounces,
            color: p.color
          });
        } else {
          p.x = endX;
          p.y = endY;
          rem = 0;
        }
      }
    }
  }

  private detonateProjectile(p: ProjectileEntity, splash: boolean): void {
    const idx = this.projectiles.indexOf(p);
    if (idx !== -1) this.projectiles.splice(idx, 1);
    this.decrementOwnerShell(p);

    if (splash) {
      const blastR = p.kind === 'rc' ? 76 : 56;
      this.pendingEvents.push({ kind: 'explode', x: p.x, y: p.y, color: p.color, size: 1.15 });
      const shooter = this.tanks.find((t) => t.id === p.ownerId) ?? null;
      const wId: WeaponId = p.kind === 'mini' ? 'gatling' : p.kind === 'shell' ? 'standard' : p.kind;
      for (const t of this.tanks) {
        if (!t.alive) continue;
        if (this.isTeamMode() && t.team === p.ownerTeam && t.id !== p.ownerId) continue;
        if (Math.hypot(t.x - p.x, t.y - p.y) <= blastR) {
          this.hitTank(t, shooter, wId, p.bounces);
        }
      }
    }
  }

  private updateMines(dt: number): void {
    for (let i = this.mines.length - 1; i >= 0; i--) {
      if (i >= this.mines.length) continue;
      const m = this.mines[i];
      m.age += dt;
      m.pulse += dt * (m.armed ? 7.5 : 3);
      if (!m.armed && m.age >= 0.9) {
        m.armed = true;
        this.pendingEvents.push({ kind: 'mine-arm', x: m.x, y: m.y });
      }
      if (!m.armed) continue;

      let triggered = false;
      for (const t of this.tanks) {
        if (!t.alive) continue;
        if (t.id === m.ownerId && m.age < 1.8) continue;
        if (this.isTeamMode() && t.team === m.ownerTeam && t.id !== m.ownerId) continue;
        if (Math.hypot(t.x - m.x, t.y - m.y) <= MINE_TRIGGER_RADIUS) {
          triggered = true;
          break;
        }
      }

      if (triggered) {
        const owner = this.tanks.find((t) => t.id === m.ownerId) ?? null;
        this.detonateMine(m, owner);
      }
    }
  }

  private detonateMine(mine: { id: number; ownerId: string; ownerTeam: 'A' | 'B' | 'FFA'; x: number; y: number; color: string }, triggerBy: TankEntity | null): void {
    const idx = this.mines.findIndex((m) => m.id === mine.id);
    if (idx === -1) return;
    this.mines.splice(idx, 1);

    this.pendingEvents.push({ kind: 'explode', x: mine.x, y: mine.y, color: '#F43F5E', size: 1.45 });
    const killer = triggerBy ?? this.tanks.find((t) => t.id === mine.ownerId) ?? null;

    for (const t of this.tanks) {
      if (!t.alive) continue;
      if (this.isTeamMode() && t.team === mine.ownerTeam && t.id !== mine.ownerId) continue;
      if (Math.hypot(t.x - mine.x, t.y - mine.y) <= MINE_BLAST_RADIUS) {
        this.hitTank(t, killer, 'mine', 0);
      }
    }

    // Chain-reaction nearby mines
    for (let j = this.mines.length - 1; j >= 0; j--) {
      const other = this.mines[j];
      if (!other) continue;
      if (Math.hypot(other.x - mine.x, other.y - mine.y) <= MINE_BLAST_RADIUS * 0.9) {
        this.detonateMine(other, killer);
      }
    }
  }

  /** Returns true if a Shield Dome absorbed & deflected the hit. */
  private hitTank(victim: TankEntity, killer: TankEntity | null, weapon: WeaponId, bounces: number): boolean {
    if (this.phase !== 'playing' || !victim.alive) return false;
    if ((victim.rejoinInvulnTimer ?? 0) > 0) return false;
    if (victim.shieldHp > 0) {
      victim.shieldHp = 0;
      victim.shieldTimer = 0;
      this.pendingEvents.push({ kind: 'shield-hit', x: victim.x, y: victim.y, color: '#34D399' });
      return true;
    }
    this.killTank(victim, killer, weapon, bounces, false);
    return false;
  }

  private killTank(
    victim: TankEntity,
    killer: TankEntity | null,
    weapon: WeaponId,
    bounces: number,
    zoneKill: boolean
  ): void {
    if (!victim.alive) return;
    victim.alive = false;
    victim.deaths++;
    victim.streak = 0;
    victim.activeRcId = null;
    if (this.isGauntletMode() && !victim.isBot) {
      victim.lives = Math.max(0, victim.lives - 1);
    }

    const selfKill = Boolean(!zoneKill && killer && killer.id === victim.id);
    if (!zoneKill && killer && !selfKill) {
      killer.kills++;
      killer.score++;
      killer.streak++;
      if (killer.streak > killer.bestStreak) killer.bestStreak = killer.streak;
      if (bounces >= 1) killer.bankKills++;

      if (this.isTeamMode()) {
        if (killer.team === 'A') this.teamAScore++;
        else if (killer.team === 'B') this.teamBScore++;
      }
    }

    const feedItem: KillFeedItem = {
      id: this.nextKillId++,
      killerName: zoneKill ? 'ARENA ZONE' : selfKill ? victim.name : (killer?.name ?? 'UNKNOWN'),
      killerColor: zoneKill ? '#F43F5E' : selfKill ? victim.color : (killer?.color ?? '#38BDF8'),
      victimName: victim.name,
      victimColor: victim.color,
      weapon,
      bounces,
      selfKill,
      zoneKill,
      timestamp: Date.now()
    };

    this.killFeed.unshift(feedItem);
    if (this.killFeed.length > 5) this.killFeed.pop();

    this.pendingEvents.push({ kind: 'explode', x: victim.x, y: victim.y, color: victim.color, size: 1.55 });
    this.pendingEvents.push({ kind: 'kill', item: feedItem, x: victim.x, y: victim.y });
    this.hitstopTimer = 0.032;
  }

  private checkRoundOutcome(dt: number): void {
    const aliveTanks = this.tanks.filter((t) => t.alive);
    const aliveActiveTanks = aliveTanks.filter((t) => !t.disconnected);

    if (this.isGauntletMode()) {
      const aliveHumans = aliveActiveTanks.filter((t) => !t.isBot);
      const aliveBots = aliveTanks.filter((t) => t.isBot);

      if (aliveBots.length === 0) {
        this.phase = 'round-end';
        this.phaseTimer = ROUND_END_SEC;
        this.banner = {
          title: `WAVE ${this.roundNumber} CLEARED!`,
          subtitle: 'Advancing to tougher squad...',
          accent: '#34D399'
        };
        this.pendingEvents.push({ kind: 'round-end', winnerName: 'YOU', color: '#34D399' });
        return;
      }

      if (aliveHumans.length === 0) {
        this.phase = 'round-end';
        this.phaseTimer = ROUND_END_SEC;
        const connectedHumans = this.tanks.filter((t) => !t.isBot && !t.disconnected);
        const livesLeft = (connectedHumans.length > 0 ? connectedHumans : this.tanks.filter((t) => !t.isBot)).some(
          (t) => t.lives > 0
        );
        this.banner = {
          title: livesLeft ? 'TANK DESTROYED' : 'GAUNTLET OVER',
          subtitle: livesLeft ? 'Deploying replacement tank...' : `Survived to Wave ${this.roundNumber}`,
          accent: '#F43F5E'
        };
        this.pendingEvents.push({ kind: 'round-end', winnerName: 'BOTS', color: '#F43F5E' });
      }
      return;
    }

    const connectedHumans = this.tanks.filter((t) => !t.isBot && !t.disconnected);
    const aliveConnectedHumans = aliveActiveTanks.filter((t) => !t.isBot);
    const allHumansEliminated = connectedHumans.length > 0 && aliveConnectedHumans.length === 0;

    if (this.isTeamMode()) {
      const aliveTeamA = aliveActiveTanks.filter((t) => t.team === 'A');
      const aliveTeamB = aliveActiveTanks.filter((t) => t.team === 'B');
      const aliveA = aliveTeamA.length > 0;
      const aliveB = aliveTeamB.length > 0;
      if (!aliveA || !aliveB) {
        this.humanElimTimer = 0;
        this.phase = 'round-end';
        this.phaseTimer = ROUND_END_SEC;
        const winner = aliveA && !aliveB ? 'TEAM A' : aliveB && !aliveA ? 'TEAM B' : 'DRAW';
        const col = winner === 'TEAM A' ? TEAM_A_COLOR : winner === 'TEAM B' ? TEAM_B_COLOR : '#94A3B8';
        this.banner = {
          title: winner === 'DRAW' ? 'DOUBLE ELIMINATION' : `${winner} WINS ROUND ${this.roundNumber}`,
          subtitle: `SCORE: TEAM A ${this.teamAScore}  —  TEAM B ${this.teamBScore}`,
          accent: col
        };
        this.pendingEvents.push({ kind: 'round-end', winnerName: winner, color: col });
        return;
      }

      if (allHumansEliminated) {
        this.humanElimTimer += dt;
        if (this.humanElimTimer >= 0.9) {
          this.humanElimTimer = 0;
          const scoreSumA = aliveTeamA.reduce((sum, t) => sum + t.score, 0);
          const scoreSumB = aliveTeamB.reduce((sum, t) => sum + t.score, 0);
          const teamAWins =
            aliveTeamA.length !== aliveTeamB.length
              ? aliveTeamA.length > aliveTeamB.length
              : this.teamAScore !== this.teamBScore
                ? this.teamAScore > this.teamBScore
                : scoreSumA >= scoreSumB;
          const winner = teamAWins ? 'TEAM A' : 'TEAM B';
          const col = teamAWins ? TEAM_A_COLOR : TEAM_B_COLOR;
          this.phase = 'round-end';
          this.phaseTimer = ROUND_END_SEC;
          this.banner = {
            title: `${winner} WINS ROUND ${this.roundNumber}`,
            subtitle: `ALL PLAYERS ELIMINATED · TEAM A ${this.teamAScore} — TEAM B ${this.teamBScore}`,
            accent: col
          };
          this.pendingEvents.push({ kind: 'round-end', winnerName: winner, color: col });
        }
      } else {
        this.humanElimTimer = 0;
      }
      return;
    }

    // Free-for-All / One-Shot Instagib (treat disconnected tanks as non-blocking so suddenDeath=false never stalls)
    if (aliveActiveTanks.length <= 1) {
      this.humanElimTimer = 0;
      this.phase = 'round-end';
      this.phaseTimer = ROUND_END_SEC;
      const survivor = aliveActiveTanks[0] ?? (aliveTanks.length === 1 ? aliveTanks[0] : undefined);
      if (survivor) {
        survivor.roundWins++;
      }
      const winnerName = survivor ? survivor.name : 'NO SURVIVOR';
      const col = survivor ? survivor.color : '#94A3B8';
      this.banner = {
        title: survivor ? `${survivor.name.toUpperCase()} SURVIVES!` : 'MUTUAL ANNIHILATION',
        subtitle: `ROUND ${this.roundNumber} COMPLETE`,
        accent: col
      };
      this.pendingEvents.push({ kind: 'round-end', winnerName, color: col });
      return;
    }

    if (allHumansEliminated) {
      this.humanElimTimer += dt;
      if (this.humanElimTimer >= 0.9) {
        this.humanElimTimer = 0;
        const leader = [...aliveActiveTanks].sort(
          (a, b) => b.score - a.score || b.bankKills - a.bankKills || b.roundWins - a.roundWins
        )[0];
        if (leader) {
          leader.roundWins++;
        }
        const winnerName = leader ? leader.name : 'NO SURVIVOR';
        const col = leader ? leader.color : '#94A3B8';
        this.phase = 'round-end';
        this.phaseTimer = ROUND_END_SEC;
        this.banner = {
          title: leader ? `${leader.name.toUpperCase()} TAKES ROUND ${this.roundNumber}` : 'ROUND COMPLETE',
          subtitle: 'ALL PLAYERS ELIMINATED · NEXT ROUND...',
          accent: col
        };
        this.pendingEvents.push({ kind: 'round-end', winnerName, color: col });
      }
    } else {
      this.humanElimTimer = 0;
    }
  }

  private checkMatchWinner(): boolean {
    if (this.isGauntletMode()) {
      const humans = this.tanks.filter((t) => !t.isBot);
      const connectedHumans = humans.filter((t) => !t.disconnected);
      const topHuman = [...humans].sort((a, b) => b.score - a.score)[0];
      const anyLives = (connectedHumans.length > 0 ? connectedHumans : humans).some((t) => t.lives > 0);
      if (topHuman && topHuman.score >= this.settings.scoreLimit) {
        this.phase = 'match-end';
        this.banner = {
          title: 'GAUNTLET CONQUERED!',
          subtitle: `${topHuman.name} hit ${topHuman.score} kills`,
          accent: '#34D399'
        };
        this.pendingEvents.push({ kind: 'match-end', winnerName: topHuman.name, color: '#34D399' });
        return true;
      }
      if (!anyLives) {
        this.phase = 'match-end';
        this.banner = {
          title: 'GAUNTLET ENDED',
          subtitle: `Reached Wave ${this.roundNumber} · ${topHuman?.score ?? 0} Kills`,
          accent: '#F43F5E'
        };
        this.pendingEvents.push({ kind: 'match-end', winnerName: 'SWARM', color: '#F43F5E' });
        return true;
      }
      return false;
    }

    if (this.isTeamMode()) {
      if (this.teamAScore >= this.settings.scoreLimit || this.teamBScore >= this.settings.scoreLimit) {
        this.phase = 'match-end';
        const winA = this.teamAScore >= this.teamBScore;
        const winner = winA ? 'TEAM A' : 'TEAM B';
        const col = winA ? TEAM_A_COLOR : TEAM_B_COLOR;
        this.banner = {
          title: `${winner} VICTORY!`,
          subtitle: `Final Score ${this.teamAScore} — ${this.teamBScore}`,
          accent: col
        };
        this.pendingEvents.push({ kind: 'match-end', winnerName: winner, color: col });
        return true;
      }
      return false;
    }

    const sorted = [...this.tanks].sort((a, b) => b.score - a.score || b.bankKills - a.bankKills);
    if (sorted[0] && sorted[0].score >= this.settings.scoreLimit) {
      this.phase = 'match-end';
      this.banner = {
        title: `${sorted[0].name.toUpperCase()} WINS!`,
        subtitle: `${sorted[0].score} Kills · ${sorted[0].bankKills} Bank Shots`,
        accent: sorted[0].color
      };
      this.pendingEvents.push({ kind: 'match-end', winnerName: sorted[0].name, color: sorted[0].color });
      return true;
    }
    return false;
  }

  getMazePacket(): WireMazePacket {
    return {
      t: 'mz',
      id: this.maze.mazeId,
      c: this.maze.cols,
      r: this.maze.rows,
      cs: this.maze.cellSize,
      h: this.maze.hWalls,
      v: this.maze.vWalls
    };
  }

  getSnapshotPacket(): WireSnapshotPacket {
    const ph =
      this.phase === 'countdown' ? 0
      : this.phase === 'playing' ? 1
      : this.phase === 'round-end' ? 2
      : 3;

    const tk: WireTankTuple[] = this.tanks.map((t) => {
      let flags = 0;
      if (t.alive) flags |= 1;
      if (t.isBot) flags |= 2;
      if (t.shieldHp > 0) flags |= 4;
      if (t.stunTimer > 0) flags |= 8;
      if (t.dashTimer > 0) flags |= 16;
      if (t.activeRcId !== null) flags |= 32;

      return [
        t.id,
        t.name,
        t.color,
        flags,
        Math.round(t.x * 10) / 10,
        Math.round(t.y * 10) / 10,
        Math.round(t.hullAngle * 1000) / 1000,
        Math.round(t.turretAngle * 1000) / 1000,
        WEAPON_ORDER.indexOf(t.weapon),
        t.ammo,
        Math.round(Math.max(0, 1 - t.dashCooldown / DASH_COOLDOWN) * 100),
        Math.round(t.recoil * 100),
        t.score,
        t.deaths,
        t.bankKills,
        t.lives,
        t.team === 'A' ? 1 : t.team === 'B' ? 2 : 0,
        Math.round(Math.min(1, t.zoneExposure) * 100),
        t.streak
      ];
    });

    const pr: WireProjectileTuple[] = this.projectiles.map((p) => [
      p.id,
      PROJECTILE_KINDS.indexOf(p.kind),
      p.color,
      Math.round(p.x * 10) / 10,
      Math.round(p.y * 10) / 10,
      Math.round(p.vx),
      Math.round(p.vy),
      p.bounces,
      p.maxBounces,
      Math.round(p.radius * 10) / 10
    ]);

    const mn: WireMineTuple[] = this.mines.map((m) => [
      m.id,
      m.color,
      Math.round(m.x * 10) / 10,
      Math.round(m.y * 10) / 10,
      m.armed ? 1 : 0
    ]);

    const cr: WireCrateTuple[] = this.crates.map((c) => [
      c.id,
      CRATE_WEAPONS.indexOf(c.weapon),
      Math.round(c.x * 10) / 10,
      Math.round(c.y * 10) / 10
    ]);

    return {
      t: 'sn',
      tick: this.tick,
      mz: this.maze.mazeId,
      ph,
      pt: Math.round(this.phaseTimer * 100) / 100,
      rt: Math.round(this.roundTime * 10) / 10,
      rn: this.roundNumber,
      sl: this.settings.scoreLimit,
      bn: this.settings.bounces,
      md: MODE_ORDER.indexOf(this.settings.mode),
      ta: this.teamAScore,
      tb: this.teamBScore,
      z: [
        this.zone.enabled ? 1 : 0,
        this.zone.active ? 1 : 0,
        Math.round(this.zone.progress * 1000) / 1000,
        Math.round(this.zone.minX),
        Math.round(this.zone.minY),
        Math.round(this.zone.maxX),
        Math.round(this.zone.maxY)
      ],
      b: this.banner,
      tk,
      pr,
      mn,
      cr
    };
  }
}
