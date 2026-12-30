import type { ActiveRoomState } from '@shared/types';
import {
  ARENA,
  hasLineOfSight,
  resolveCircleArena,
  segmentHitsArena,
  type Vec2
} from './arena';
import {
  BASE_MOVE_SPEED,
  DODGE_COOLDOWN,
  DODGE_DURATION,
  DODGE_SPEED,
  FFA_COLORS,
  FLAG_AUTO_RETURN_SEC,
  FLAG_CARRIER_SPEED_MUL,
  LOADOUTS,
  LOADOUT_ORDER,
  MAX_PROJECTILES,
  MODE_LIST,
  PLAYER_RADIUS,
  TEAM_A_COLOR,
  TEAM_A_PALETTE,
  TEAM_B_COLOR,
  TEAM_B_PALETTE,
  type DomZoneState,
  type FlagState,
  type HudState,
  type KillFeedEntry,
  type LoadoutId,
  type MatchBanner,
  type MatchPhase,
  type PaintballMode,
  type PlayerInput,
  type PlayerState,
  type ProjectileState,
  type SimSoundEvent,
  type SplatterStamp,
  type TeamId,
  type WireSnapshotPacket
} from './types';

const BOT_NAMES = [
  'VEX',
  'NOVA',
  'KAI',
  'JYNX',
  'ECHO',
  'ZED',
  'LYRA',
  'BLITZ',
  'PULSE',
  'RAZE'
];

interface BotBrain {
  lane: -1 | 0 | 1;
  strafeDir: -1 | 1;
  strafeTimer: number;
  roleIndex: number;
  dodgeDecisionTimer: number;
  aimJitter: number;
  jitterTimer: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function resolveMode(raw: string): PaintballMode {
  if (MODE_LIST.includes(raw as PaintballMode)) {
    return raw as PaintballMode;
  }
  return 'Capture the Flag';
}

function resolveScoreLimit(mode: PaintballMode, rawSetting: unknown): number {
  const n = Number(rawSetting);
  const base = Number.isFinite(n) && n > 0 ? Math.round(n) : 5;
  if (mode === 'Domination') {
    return base <= 20 ? base * 20 : base;
  }
  if (mode === 'Insta-Gib FFA') {
    return base <= 20 ? base * 3 : base;
  }
  return Math.max(1, base);
}

export class CyberPaintballSim {
  public readonly mode: PaintballMode;
  public readonly scoreLimit: number;
  public readonly respawnDelay: number;
  public readonly splattersEnabled: boolean;

  public phase: MatchPhase = 'countdown';
  public phaseTimer = 2.0;
  public matchTime = 0;

  public teamAScore = 0;
  public teamBScore = 0;
  public winnerText: string | null = null;
  public winnerColor: string | null = null;
  public banner: MatchBanner | null = null;

  public players: PlayerState[] = [];
  public projectiles: ProjectileState[] = [];
  public flags: FlagState[] = [];
  public zones: DomZoneState[] = [];
  public killFeed: KillFeedEntry[] = [];

  private inputs = new Map<string, PlayerInput>();
  private botBrains = new Map<string, BotBrain>();
  private nextProjId = 1;
  private nextKillId = 1;
  private snapSeq = 0;

  // Queues drained on snapshot / local frame
  private pendingSplatters: SplatterStamp[] = [];
  private pendingSounds: SimSoundEvent[] = [];
  private localSplatters: SplatterStamp[] = [];
  private localSounds: SimSoundEvent[] = [];
  private spawnCounter = 0;

  constructor(private room: ActiveRoomState) {
    this.mode = resolveMode(room.mode);
    this.scoreLimit = resolveScoreLimit(this.mode, room.settings.scoreLimit);
    this.respawnDelay = clamp(Number(room.settings.respawnTime) || 2, 1, 6);
    this.splattersEnabled = room.settings.splatters !== false;

    this.initRoster();
    this.resetMatchState();
  }

  private initRoster(): void {
    this.players = [];
    this.botBrains.clear();
    this.inputs.clear();

    const isTeamMode = this.mode !== 'Insta-Gib FFA';
    const basePlayers = this.room.players.slice(0, 10);

    let countA = 0;
    let countB = 0;

    // Assign teams to existing lobby members
    const rosterSpecs: Array<{
      id: string;
      name: string;
      isBot: boolean;
      team: TeamId;
      preferredColor?: string;
    }> = [];

    for (const lp of basePlayers) {
      let team: TeamId = 'FFA';
      if (isTeamMode) {
        if (lp.team === 'A') {
          team = 'A';
          countA++;
        } else if (lp.team === 'B') {
          team = 'B';
          countB++;
        } else {
          if (countA <= countB) {
            team = 'A';
            countA++;
          } else {
            team = 'B';
            countB++;
          }
        }
      }
      rosterSpecs.push({
        id: lp.id,
        name: lp.name || 'Player',
        isBot: lp.isBot,
        team
      });
    }

    // Auto-fill tactical bots so solo & small lobbies are immediately action-packed
    const targetCount = isTeamMode
      ? Math.min(10, Math.max(8, rosterSpecs.length + (rosterSpecs.length % 2)))
      : Math.min(10, Math.max(6, rosterSpecs.length));

    let botIdx = 0;
    const usedNames = new Set(rosterSpecs.map((p) => p.name.toUpperCase()));

    while (rosterSpecs.length < targetCount) {
      let botName = BOT_NAMES[botIdx % BOT_NAMES.length];
      let suffix = 2;
      while (usedNames.has(botName)) {
        botName = `${BOT_NAMES[botIdx % BOT_NAMES.length]}-${suffix++}`;
      }
      usedNames.add(botName);

      let team: TeamId = 'FFA';
      if (isTeamMode) {
        if (countA <= countB) {
          team = 'A';
          countA++;
        } else {
          team = 'B';
          countB++;
        }
      }

      rosterSpecs.push({
        id: `bot_pb_${botIdx + 1}`,
        name: botName,
        isBot: true,
        team
      });
      botIdx++;
    }

    // Assign colors & create PlayerStates
    let aIdx = 0;
    let bIdx = 0;
    rosterSpecs.forEach((spec, idx) => {
      let color: string;
      if (spec.team === 'A') {
        color = TEAM_A_PALETTE[aIdx % TEAM_A_PALETTE.length];
        aIdx++;
      } else if (spec.team === 'B') {
        color = TEAM_B_PALETTE[bIdx % TEAM_B_PALETTE.length];
        bIdx++;
      } else {
        color = FFA_COLORS[idx % FFA_COLORS.length];
      }

      const defaultLoadout: LoadoutId = spec.isBot
        ? LOADOUT_ORDER[idx % LOADOUT_ORDER.length]
        : 'smg';

      const player: PlayerState = {
        id: spec.id,
        name: spec.name,
        team: spec.team,
        color,
        isBot: spec.isBot,
        x: ARENA.width / 2,
        y: ARENA.height / 2,
        vx: 0,
        vy: 0,
        aimAngle: spec.team === 'B' ? Math.PI : 0,
        hp: 100,
        maxHp: 100,
        alive: true,
        respawnTimer: 0,
        loadout: defaultLoadout,
        fireCooldown: 0,
        burstRemaining: 0,
        burstTimer: 0,
        rollTimer: 0,
        rollCooldown: 0,
        rollDirX: 1,
        rollDirY: 0,
        invulnTimer: 1.0,
        hitFlash: 0,
        kills: 0,
        deaths: 0,
        captures: 0,
        score: 0,
        streak: 0
      };

      this.players.push(player);
      this.inputs.set(player.id, {
        mx: 0,
        my: 0,
        aimAngle: player.aimAngle,
        fire: false,
        dodge: false,
        loadout: defaultLoadout
      });

      if (spec.isBot) {
        const lanes: Array<-1 | 0 | 1> = [-1, 0, 1];
        this.botBrains.set(player.id, {
          lane: lanes[idx % 3],
          strafeDir: idx % 2 === 0 ? 1 : -1,
          strafeTimer: 0.7 + Math.random() * 0.8,
          roleIndex: idx,
          dodgeDecisionTimer: 0.4 + Math.random() * 0.6,
          aimJitter: 0,
          jitterTimer: 0.2
        });
      }
    });
  }

  public resetMatchState(): void {
    this.phase = 'countdown';
    this.phaseTimer = 1.8;
    this.matchTime = 0;
    this.teamAScore = 0;
    this.teamBScore = 0;
    this.winnerText = null;
    this.winnerColor = null;
    this.banner = {
      text: this.mode.toUpperCase(),
      subtext:
        this.mode === 'Capture the Flag'
          ? `First to ${this.scoreLimit} flag captures`
          : this.mode === 'Domination'
            ? `Hold zones A • B • C to ${this.scoreLimit} pts`
            : `1-Hit Paint Splat • First to ${this.scoreLimit}`,
      color: '#34d399',
      timer: 2.2
    };
    this.projectiles = [];
    this.killFeed = [];
    this.pendingSplatters = [];
    this.pendingSounds = [];
    this.localSplatters = [];
    this.localSounds = [];
    this.spawnCounter = 0;

    this.flags = [
      {
        team: 'A',
        homeX: ARENA.flagA.x,
        homeY: ARENA.flagA.y,
        x: ARENA.flagA.x,
        y: ARENA.flagA.y,
        status: 'home',
        carrierId: null,
        dropTimer: 0
      },
      {
        team: 'B',
        homeX: ARENA.flagB.x,
        homeY: ARENA.flagB.y,
        x: ARENA.flagB.x,
        y: ARENA.flagB.y,
        status: 'home',
        carrierId: null,
        dropTimer: 0
      }
    ];

    this.zones = ARENA.zones.map((z) => ({
      id: z.id,
      label: z.label,
      x: z.x,
      y: z.y,
      radius: z.radius,
      owner: null,
      progress: 0,
      contested: false
    }));

    for (const p of this.players) {
      p.kills = 0;
      p.deaths = 0;
      p.captures = 0;
      p.score = 0;
      p.streak = 0;
      this.spawnPlayer(p);
    }
  }

  private pickSpawn(team: TeamId): Vec2 {
    const pool =
      team === 'A'
        ? ARENA.spawnsA
        : team === 'B'
          ? ARENA.spawnsB
          : ARENA.spawnsFFA;

    // Pick spawn farthest from enemies
    let best = pool[this.spawnCounter++ % pool.length];
    let bestMinDist = -1;

    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[(this.spawnCounter + i) % pool.length];
      let minEnemyDist = Infinity;
      for (const other of this.players) {
        if (!other.alive) continue;
        if (team !== 'FFA' && other.team === team) continue;
        const d = Math.hypot(other.x - candidate.x, other.y - candidate.y);
        if (d < minEnemyDist) minEnemyDist = d;
      }
      if (minEnemyDist > bestMinDist) {
        bestMinDist = minEnemyDist;
        best = candidate;
      }
    }
    return best;
  }

  private spawnPlayer(p: PlayerState): void {
    const sp = this.pickSpawn(p.team);
    p.x = sp.x;
    p.y = sp.y;
    p.vx = 0;
    p.vy = 0;
    p.hp = p.maxHp;
    p.alive = true;
    p.respawnTimer = 0;
    p.fireCooldown = 0.15;
    p.burstRemaining = 0;
    p.burstTimer = 0;
    p.rollTimer = 0;
    p.rollCooldown = 0;
    p.invulnTimer = 1.2;
    p.hitFlash = 0;
    p.aimAngle = p.team === 'B' ? Math.PI : 0;
  }

  public setPlayerInput(playerId: string, input: PlayerInput): void {
    const prev = this.inputs.get(playerId);
    this.inputs.set(playerId, {
      mx: clamp(input.mx, -1, 1),
      my: clamp(input.my, -1, 1),
      aimAngle: Number.isFinite(input.aimAngle) ? input.aimAngle : prev?.aimAngle ?? 0,
      fire: Boolean(input.fire),
      dodge: Boolean(input.dodge) || Boolean(prev?.dodge),
      loadout: LOADOUTS[input.loadout] ? input.loadout : prev?.loadout ?? 'smg'
    });
  }

  private emitSplatter(stamp: SplatterStamp): void {
    if (!this.splattersEnabled) return;
    this.localSplatters.push(stamp);
    if (this.pendingSplatters.length < 48) {
      this.pendingSplatters.push(stamp);
    }
  }

  private emitSound(ev: SimSoundEvent): void {
    this.localSounds.push(ev);
    if (this.pendingSounds.length < 24) {
      this.pendingSounds.push(ev);
    }
  }

  public drainLocalEvents(): { splatters: SplatterStamp[]; sounds: SimSoundEvent[] } {
    const splatters = this.localSplatters;
    const sounds = this.localSounds;
    this.localSplatters = [];
    this.localSounds = [];
    return { splatters, sounds };
  }

  public step(dt: number): void {
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) {
        this.banner = null;
      }
    }

    if (this.phase === 'countdown') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.phaseTimer = 0;
        this.banner = {
          text: 'SPLASH TIME!',
          color: '#22d3ee',
          timer: 1.2
        };
      }
      return;
    }

    if (this.phase === 'match-end') {
      return;
    }

    this.matchTime += dt;

    // 1. Update Bot AI inputs
    for (const p of this.players) {
      if (p.isBot) {
        this.updateBotAI(p, dt);
      }
    }

    // 2. Update Players (movement, dodge-roll, firing, respawns)
    for (const p of this.players) {
      const inp = this.inputs.get(p.id);

      // Allow loadout switching even while dead/respawning
      if (inp && inp.loadout !== p.loadout) {
        p.loadout = inp.loadout;
        p.burstRemaining = 0;
        if (p.alive) {
          p.fireCooldown = Math.max(p.fireCooldown, 0.16);
        }
      }

      if (!p.alive) {
        p.respawnTimer -= dt;
        if (inp) inp.dodge = false;
        if (p.respawnTimer <= 0) {
          this.spawnPlayer(p);
        }
        continue;
      }

      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
      if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      if (p.rollCooldown > 0) p.rollCooldown = Math.max(0, p.rollCooldown - dt);

      const mx = inp?.mx ?? 0;
      const my = inp?.my ?? 0;
      if (inp) {
        p.aimAngle = inp.aimAngle;
      }

      // Trigger Dodge-Roll
      if (inp?.dodge && p.rollCooldown <= 0 && p.rollTimer <= 0) {
        const mLen = Math.hypot(mx, my);
        if (mLen > 0.15) {
          p.rollDirX = mx / mLen;
          p.rollDirY = my / mLen;
        } else {
          p.rollDirX = Math.cos(p.aimAngle);
          p.rollDirY = Math.sin(p.aimAngle);
        }
        p.rollTimer = DODGE_DURATION;
        p.rollCooldown = DODGE_COOLDOWN;
        this.emitSound({ type: 'dodge', x: p.x, y: p.y });
      }
      if (inp) inp.dodge = false;

      // Velocity calculation
      const spec = LOADOUTS[p.loadout];
      if (p.rollTimer > 0) {
        p.rollTimer = Math.max(0, p.rollTimer - dt);
        p.vx = p.rollDirX * DODGE_SPEED;
        p.vy = p.rollDirY * DODGE_SPEED;
      } else {
        const mLen = Math.hypot(mx, my);
        const carrying = this.isCarryingFlag(p.id);
        const speed =
          BASE_MOVE_SPEED * spec.moveMul * (carrying ? FLAG_CARRIER_SPEED_MUL : 1);
        if (mLen > 0.01) {
          const inv = mLen > 1 ? 1 / mLen : 1;
          p.vx = mx * inv * speed;
          p.vy = my * inv * speed;
        } else {
          p.vx = 0;
          p.vy = 0;
        }
      }

      const nextX = p.x + p.vx * dt;
      const nextY = p.y + p.vy * dt;
      const resolved = resolveCircleArena(nextX, nextY, PLAYER_RADIUS);
      p.x = resolved.x;
      p.y = resolved.y;

      // Firing & Burst Queue
      if (p.burstRemaining > 0) {
        p.burstTimer -= dt;
        if (p.burstTimer <= 0) {
          this.fireMarker(p, spec, false);
          p.burstRemaining--;
          p.burstTimer = spec.burstInterval;
        }
      } else if (inp?.fire && p.fireCooldown <= 0 && p.rollTimer <= 0.06) {
        this.fireMarker(p, spec, true);
        p.fireCooldown = spec.fireCooldown;
        if (spec.burstCount > 1) {
          p.burstRemaining = spec.burstCount - 1;
          p.burstTimer = spec.burstInterval;
        }
      }
    }

    // Soft player-player separation so teammates/enemies don't stack
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = PLAYER_RADIUS * 1.9;
        const dSq = dx * dx + dy * dy;
        if (dSq < minDist * minDist && dSq > 1e-4) {
          const d = Math.sqrt(dSq);
          const overlap = (minDist - d) * 0.4;
          const nx = dx / d;
          const ny = dy / d;
          const ra = resolveCircleArena(a.x - nx * overlap, a.y - ny * overlap, PLAYER_RADIUS);
          const rb = resolveCircleArena(b.x + nx * overlap, b.y + ny * overlap, PLAYER_RADIUS);
          a.x = ra.x;
          a.y = ra.y;
          b.x = rb.x;
          b.y = rb.y;
        }
      }
    }

    // 3. Step Projectiles
    this.updateProjectiles(dt);

    // 4. Mode Objectives
    if (this.mode === 'Capture the Flag') {
      this.updateCTF(dt);
    } else if (this.mode === 'Domination') {
      this.updateDomination(dt);
    }
  }

  private fireMarker(p: PlayerState, spec: (typeof LOADOUTS)[LoadoutId], playAudio: boolean): void {
    const muzzleDist = PLAYER_RADIUS + 10;
    const baseCos = Math.cos(p.aimAngle);
    const baseSin = Math.sin(p.aimAngle);
    const startX = p.x + baseCos * muzzleDist;
    const startY = p.y + baseSin * muzzleDist;

    // Ensure muzzle doesn't poke through a thin bunker wall
    const wallCheck = segmentHitsArena(p.x, p.y, startX, startY);
    const spawnX = wallCheck ? wallCheck.x + wallCheck.nx * 2 : startX;
    const spawnY = wallCheck ? wallCheck.y + wallCheck.ny * 2 : startY;

    for (let i = 0; i < spec.pellets; i++) {
      if (this.projectiles.length >= MAX_PROJECTILES) {
        this.projectiles.shift();
      }
      let angleOffset = 0;
      if (spec.pellets > 1) {
        const frac = i / (spec.pellets - 1) - 0.5;
        angleOffset = frac * spec.spreadRad + (Math.random() - 0.5) * 0.05;
      } else {
        angleOffset = (Math.random() - 0.5) * spec.spreadRad;
      }

      const ang = p.aimAngle + angleOffset;
      this.projectiles.push({
        id: this.nextProjId++,
        ownerId: p.id,
        team: p.team,
        color: p.color,
        x: spawnX,
        y: spawnY,
        vx: Math.cos(ang) * spec.projectileSpeed,
        vy: Math.sin(ang) * spec.projectileSpeed,
        radius: spec.projectileRadius,
        damage: this.mode === 'Insta-Gib FFA' ? 999 : spec.damage,
        distLeft: spec.range,
        loadout: p.loadout,
        splatScale: spec.splatScale
      });
    }

    if (playAudio || spec.burstCount > 1) {
      this.emitSound({ type: 'shot', x: p.x, y: p.y, loadout: p.loadout });
    }
  }

  private updateProjectiles(dt: number): void {
    const aliveList = this.players.filter((pl) => pl.alive);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const stepX = pr.vx * dt;
      const stepY = pr.vy * dt;
      const stepLen = Math.hypot(stepX, stepY);
      const nx = pr.x + stepX;
      const ny = pr.y + stepY;

      // Check wall / bunker impact
      const wallHit = segmentHitsArena(pr.x, pr.y, nx, ny);
      const maxT = wallHit ? wallHit.t : 1;

      // Check player hits along segment up to maxT
      let hitPlayer: PlayerState | null = null;
      let bestT = maxT;

      const segDx = nx - pr.x;
      const segDy = ny - pr.y;
      const segLenSq = segDx * segDx + segDy * segDy || 1;

      for (let pi = 0; pi < aliveList.length; pi++) {
        const target = aliveList[pi];
        if (target.id === pr.ownerId) continue;
        if (pr.team !== 'FFA' && target.team === pr.team) continue;
        // Invulnerable while dodge-rolling or brief spawn protection
        if (target.rollTimer > 0 || target.invulnTimer > 0) continue;

        const hitR = PLAYER_RADIUS + pr.radius;
        let t = ((target.x - pr.x) * segDx + (target.y - pr.y) * segDy) / segLenSq;
        if (t < 0) t = 0;
        else if (t > bestT) continue;

        const cx = pr.x + segDx * t;
        const cy = pr.y + segDy * t;
        const dx = target.x - cx;
        const dy = target.y - cy;
        if (dx * dx + dy * dy <= hitR * hitR) {
          bestT = t;
          hitPlayer = target;
        }
      }

      if (hitPlayer) {
        this.applyProjectileHit(pr, hitPlayer);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (wallHit) {
        this.emitSplatter({
          x: wallHit.x,
          y: wallHit.y,
          color: pr.color,
          size: 16 * pr.splatScale,
          seed: (pr.id * 9301 + 49297) % 233280,
          kind: 'wall'
        });
        this.emitSound({ type: 'splat', x: wallHit.x, y: wallHit.y });
        this.projectiles.splice(i, 1);
        continue;
      }

      // Rail sniper leaves subtle paint droplets along its path
      if (pr.loadout === 'sniper' && Math.random() < 0.35) {
        this.emitSplatter({
          x: nx,
          y: ny,
          color: pr.color,
          size: 7,
          seed: (pr.id * 31 + Math.floor(nx + ny)) % 99991,
          kind: 'drop'
        });
      }

      pr.x = nx;
      pr.y = ny;
      pr.distLeft -= stepLen;

      if (pr.distLeft <= 0) {
        this.emitSplatter({
          x: pr.x,
          y: pr.y,
          color: pr.color,
          size: 11 * pr.splatScale,
          seed: (pr.id * 4127) % 233280,
          kind: 'drop'
        });
        this.projectiles.splice(i, 1);
      }
    }
  }

  private applyProjectileHit(pr: ProjectileState, victim: PlayerState): void {
    victim.hp -= pr.damage;
    victim.hitFlash = 0.14;

    if (victim.hp > 0) {
      this.emitSplatter({
        x: victim.x + (Math.random() - 0.5) * 14,
        y: victim.y + (Math.random() - 0.5) * 14,
        color: pr.color,
        size: 17 * pr.splatScale,
        seed: (pr.id * 7919) % 233280,
        kind: 'hit'
      });
      this.emitSound({ type: 'splat', x: victim.x, y: victim.y });
      return;
    }

    // Elimination! Big juicy paint splat!
    victim.hp = 0;
    victim.alive = false;
    victim.respawnTimer = this.respawnDelay;
    victim.deaths++;
    victim.streak = 0;
    victim.burstRemaining = 0;
    victim.rollTimer = 0;

    // Drop flag if carrying
    for (const f of this.flags) {
      if (f.status === 'carried' && f.carrierId === victim.id) {
        f.status = 'dropped';
        f.carrierId = null;
        f.x = victim.x;
        f.y = victim.y;
        f.dropTimer = FLAG_AUTO_RETURN_SEC;
      }
    }

    this.emitSplatter({
      x: victim.x,
      y: victim.y,
      color: pr.color,
      size: 38 * pr.splatScale,
      seed: (pr.id * 15485863) % 233280,
      kind: 'kill'
    });
    this.emitSound({ type: 'kill', x: victim.x, y: victim.y });

    const killer = this.players.find((pl) => pl.id === pr.ownerId);
    if (killer) {
      killer.kills++;
      killer.streak++;
      killer.score += this.mode === 'Insta-Gib FFA' ? 1 : 25;

      const verb =
        pr.loadout === 'sniper'
          ? 'RAIL-SPLATTED'
          : pr.loadout === 'shotgun'
            ? 'BLASTED'
            : 'SPLATTED';

      this.pushKillFeed(killer.name, killer.color, victim.name, victim.color, verb);

      if (this.mode === 'Insta-Gib FFA' && killer.kills >= this.scoreLimit) {
        this.finishMatch(`${killer.name} WINS!`, killer.color);
      }
    }
  }

  private updateCTF(dt: number): void {
    for (const flag of this.flags) {
      if (flag.status === 'carried') {
        const carrier = this.players.find((p) => p.id === flag.carrierId);
        if (!carrier || !carrier.alive) {
          flag.status = 'dropped';
          flag.carrierId = null;
          flag.dropTimer = FLAG_AUTO_RETURN_SEC;
          continue;
        }
        flag.x = carrier.x;
        flag.y = carrier.y;

        // Check capture at carrier's own home base (own flag must be home)
        const ownFlag = this.flags.find((f) => f.team === carrier.team);
        if (ownFlag && ownFlag.status === 'home') {
          const distHome = Math.hypot(carrier.x - ownFlag.homeX, carrier.y - ownFlag.homeY);
          if (distHome < 46) {
            // CAPTURE!
            flag.status = 'home';
            flag.carrierId = null;
            flag.x = flag.homeX;
            flag.y = flag.homeY;

            carrier.captures++;
            carrier.score += 100;

            if (carrier.team === 'A') {
              this.teamAScore++;
              this.banner = {
                text: 'CYAN CAPTURED THE FLAG!',
                subtext: `Scored by ${carrier.name}`,
                color: TEAM_A_COLOR,
                timer: 2.2
              };
            } else {
              this.teamBScore++;
              this.banner = {
                text: 'MAGENTA CAPTURED THE FLAG!',
                subtext: `Scored by ${carrier.name}`,
                color: TEAM_B_COLOR,
                timer: 2.2
              };
            }

            // Paint celebration bursts at base!
            for (let k = 0; k < 4; k++) {
              const ang = (k / 4) * Math.PI * 2 + Math.random();
              this.emitSplatter({
                x: ownFlag.homeX + Math.cos(ang) * 42,
                y: ownFlag.homeY + Math.sin(ang) * 42,
                color: carrier.color,
                size: 32,
                seed: Math.floor(Math.random() * 100000),
                kind: 'kill'
              });
            }

            this.emitSound({ type: 'flag_capture', x: ownFlag.homeX, y: ownFlag.homeY });
            this.pushKillFeed(
              carrier.name,
              carrier.color,
              flag.team === 'A' ? 'CYAN FLAG' : 'MAGENTA FLAG',
              flag.team === 'A' ? TEAM_A_COLOR : TEAM_B_COLOR,
              'CAPTURED'
            );

            if (this.teamAScore >= this.scoreLimit) {
              this.finishMatch('CYAN TEAM WINS!', TEAM_A_COLOR);
              return;
            }
            if (this.teamBScore >= this.scoreLimit) {
              this.finishMatch('MAGENTA TEAM WINS!', TEAM_B_COLOR);
              return;
            }
          }
        }
        continue;
      }

      // Auto-return timer for dropped flags
      if (flag.status === 'dropped') {
        flag.dropTimer -= dt;
        if (flag.dropTimer <= 0) {
          flag.status = 'home';
          flag.x = flag.homeX;
          flag.y = flag.homeY;
          flag.dropTimer = 0;
          this.emitSound({ type: 'flag_return', x: flag.homeX, y: flag.homeY });
        }
      }

      // Check player interaction with home or dropped flag
      for (const p of this.players) {
        if (!p.alive) continue;
        const d = Math.hypot(p.x - flag.x, p.y - flag.y);
        if (d > 38) continue;

        if (p.team === flag.team) {
          // Return own dropped flag
          if (flag.status === 'dropped') {
            flag.status = 'home';
            flag.x = flag.homeX;
            flag.y = flag.homeY;
            flag.dropTimer = 0;
            p.score += 20;
            this.emitSound({ type: 'flag_return', x: flag.homeX, y: flag.homeY });
            this.pushKillFeed(
              p.name,
              p.color,
              flag.team === 'A' ? 'CYAN FLAG' : 'MAGENTA FLAG',
              flag.team === 'A' ? TEAM_A_COLOR : TEAM_B_COLOR,
              'RETURNED'
            );
            break;
          }
        } else {
          // Enemy picks up flag!
          flag.status = 'carried';
          flag.carrierId = p.id;
          flag.dropTimer = 0;
          this.emitSound({ type: 'flag_pickup', x: flag.x, y: flag.y });
          this.banner = {
            text:
              p.team === 'A'
                ? 'CYAN TOOK THE FLAG!'
                : 'MAGENTA TOOK THE FLAG!',
            subtext: `Carrier: ${p.name}`,
            color: p.team === 'A' ? TEAM_A_COLOR : TEAM_B_COLOR,
            timer: 1.5
          };
          break;
        }
      }
    }
  }

  private updateDomination(dt: number): void {
    let ownedA = 0;
    let ownedB = 0;

    for (const z of this.zones) {
      let inA = 0;
      let inB = 0;
      for (const p of this.players) {
        if (!p.alive) continue;
        const d = Math.hypot(p.x - z.x, p.y - z.y);
        if (d <= z.radius + 8) {
          if (p.team === 'A') inA++;
          else if (p.team === 'B') inB++;
        }
      }

      z.contested = inA > 0 && inB > 0;
      if (!z.contested && (inA > 0 || inB > 0)) {
        const net = inB - inA; // negative -> A, positive -> B
        const rate = 0.42 * Math.min(2.2, Math.abs(net));
        const prevOwner = z.owner;
        z.progress = clamp(z.progress + Math.sign(net) * rate * dt, -1, 1);

        if (z.progress <= -1 && prevOwner !== 'A') {
          z.owner = 'A';
          this.emitSound({ type: 'zone_capture', x: z.x, y: z.y });
          this.banner = {
            text: `${z.label} SECURED BY CYAN`,
            color: TEAM_A_COLOR,
            timer: 1.3
          };
        } else if (z.progress >= 1 && prevOwner !== 'B') {
          z.owner = 'B';
          this.emitSound({ type: 'zone_capture', x: z.x, y: z.y });
          this.banner = {
            text: `${z.label} SECURED BY MAGENTA`,
            color: TEAM_B_COLOR,
            timer: 1.3
          };
        }
      }

      if (z.owner === 'A') ownedA++;
      else if (z.owner === 'B') ownedB++;
    }

    const ptsPerZonePerSec = 1.65;
    if (ownedA > 0) this.teamAScore += ownedA * ptsPerZonePerSec * dt;
    if (ownedB > 0) this.teamBScore += ownedB * ptsPerZonePerSec * dt;

    if (this.teamAScore >= this.scoreLimit) {
      this.teamAScore = this.scoreLimit;
      this.finishMatch('CYAN TEAM WINS!', TEAM_A_COLOR);
    } else if (this.teamBScore >= this.scoreLimit) {
      this.teamBScore = this.scoreLimit;
      this.finishMatch('MAGENTA TEAM WINS!', TEAM_B_COLOR);
    }
  }

  private finishMatch(winnerText: string, winnerColor: string): void {
    this.phase = 'match-end';
    this.winnerText = winnerText;
    this.winnerColor = winnerColor;
    this.banner = {
      text: winnerText,
      subtext: 'MATCH COMPLETE',
      color: winnerColor,
      timer: 99
    };
    this.emitSound({ type: 'match_win', x: ARENA.width / 2, y: ARENA.height / 2 });
  }

  private pushKillFeed(
    killerName: string,
    killerColor: string,
    victimName: string,
    victimColor: string,
    verb: string
  ): void {
    this.killFeed.unshift({
      id: this.nextKillId++,
      killerName,
      killerColor,
      victimName,
      victimColor,
      verb,
      time: this.matchTime
    });
    if (this.killFeed.length > 5) {
      this.killFeed.length = 5;
    }
  }

  private isCarryingFlag(playerId: string): boolean {
    return this.flags.some((f) => f.status === 'carried' && f.carrierId === playerId);
  }

  private updateBotAI(bot: PlayerState, dt: number): void {
    const brain = this.botBrains.get(bot.id);
    if (!brain) return;

    if (!bot.alive) {
      this.inputs.set(bot.id, {
        mx: 0,
        my: 0,
        aimAngle: bot.aimAngle,
        fire: false,
        dodge: false,
        loadout: bot.loadout
      });
      return;
    }

    brain.strafeTimer -= dt;
    if (brain.strafeTimer <= 0) {
      brain.strafeDir = brain.strafeDir === 1 ? -1 : 1;
      brain.strafeTimer = 0.65 + Math.random() * 0.9;
    }

    brain.jitterTimer -= dt;
    if (brain.jitterTimer <= 0) {
      brain.aimJitter = (Math.random() - 0.5) * 0.14;
      brain.jitterTimer = 0.22 + Math.random() * 0.2;
    }

    // 1. Find nearest visible enemy & nearest overall enemy
    let nearestEnemy: PlayerState | null = null;
    let nearestDist = Infinity;
    let visibleEnemy: PlayerState | null = null;
    let visibleDist = Infinity;

    for (const other of this.players) {
      if (!other.alive || other.id === bot.id) continue;
      if (bot.team !== 'FFA' && other.team === bot.team) continue;
      const d = Math.hypot(other.x - bot.x, other.y - bot.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearestEnemy = other;
      }
      if (d < 860 && d < visibleDist && hasLineOfSight(bot.x, bot.y, other.x, other.y)) {
        visibleDist = d;
        visibleEnemy = other;
      }
    }

    // 2. Choose Tactical Objective Point
    let goalX = ARENA.width / 2;
    let goalY = ARENA.height / 2;

    if (this.mode === 'Capture the Flag') {
      const ownFlag = this.flags.find((f) => f.team === bot.team)!;
      const enemyFlag = this.flags.find((f) => f.team !== bot.team)!;
      const carrying = enemyFlag.status === 'carried' && enemyFlag.carrierId === bot.id;

      if (carrying) {
        // Run home! If not on home side yet, bias through chosen flank lane
        const homeX = ownFlag.homeX;
        const homeY = ownFlag.homeY;
        const distHome = Math.hypot(homeX - bot.x, homeY - bot.y);
        if (distHome > 680) {
          goalX = (bot.x + homeX) * 0.5;
          goalY =
            brain.lane === -1 ? 165 : brain.lane === 1 ? ARENA.height - 165 : ARENA.height / 2;
        } else {
          goalX = homeX;
          goalY = homeY;
        }
      } else if (ownFlag.status === 'dropped') {
        // Return dropped friendly flag
        goalX = ownFlag.x;
        goalY = ownFlag.y;
      } else if (enemyFlag.status === 'dropped') {
        // Grab dropped enemy flag
        goalX = enemyFlag.x;
        goalY = enemyFlag.y;
      } else if (ownFlag.status === 'carried' && brain.roleIndex % 2 === 0) {
        // Hunt enemy flag carrier
        goalX = ownFlag.x;
        goalY = ownFlag.y;
      } else if (enemyFlag.status === 'carried' && brain.roleIndex % 3 === 1) {
        // Escort friendly flag carrier
        goalX = enemyFlag.x;
        goalY = enemyFlag.y;
      } else {
        // Attack enemy flag via flank lane or mid
        const distToEnemyFlag = Math.hypot(enemyFlag.x - bot.x, enemyFlag.y - bot.y);
        if (distToEnemyFlag > 650 && Math.abs(bot.x - ARENA.width / 2) > 140) {
          goalX = ARENA.width / 2;
          goalY =
            brain.lane === -1 ? 165 : brain.lane === 1 ? ARENA.height - 165 : ARENA.height / 2;
        } else {
          goalX = enemyFlag.x;
          goalY = enemyFlag.y;
        }
      }
    } else if (this.mode === 'Domination') {
      // Pick highest-priority zone (prefer unowned/enemy/contested, distributed by roleIndex)
      let bestZone = this.zones[brain.roleIndex % this.zones.length];
      let bestScore = -999;
      for (const z of this.zones) {
        const d = Math.hypot(z.x - bot.x, z.y - bot.y);
        let prio = z.owner !== bot.team ? 450 : 120;
        if (z.contested) prio += 260;
        if (z.id === (['A', 'B', 'C'] as const)[brain.roleIndex % 3]) prio += 140;
        const score = prio - d * 0.25;
        if (score > bestScore) {
          bestScore = score;
          bestZone = z;
        }
      }
      goalX = bestZone.x;
      goalY = bestZone.y;
    } else {
      // Insta-Gib FFA: roam toward nearest opponent
      if (nearestEnemy) {
        goalX = nearestEnemy.x;
        goalY = nearestEnemy.y;
      }
    }

    // 3. Whisker-based obstacle-avoiding movement vector
    const toGoalAng = Math.atan2(goalY - bot.y, goalX - bot.x);
    const goalDist = Math.hypot(goalX - bot.x, goalY - bot.y);

    let moveX = 0;
    let moveY = 0;

    if (goalDist > 34) {
      const feelerDist = 66;
      const offsets = [0, 0.55, -0.55, 1.15, -1.15, 1.75, -1.75];
      let chosenAng = toGoalAng;
      for (let i = 0; i < offsets.length; i++) {
        const testAng = toGoalAng + offsets[i];
        const tx = bot.x + Math.cos(testAng) * feelerDist;
        const ty = bot.y + Math.sin(testAng) * feelerDist;
        if (!segmentHitsArena(bot.x, bot.y, tx, ty)) {
          chosenAng = testAng;
          break;
        }
      }
      moveX = Math.cos(chosenAng);
      moveY = Math.sin(chosenAng);
    }

    // Add combat strafing when engaging a visible enemy
    if (visibleEnemy) {
      const enemyAng = Math.atan2(visibleEnemy.y - bot.y, visibleEnemy.x - bot.x);
      const strafeAng = enemyAng + (Math.PI / 2) * brain.strafeDir;
      const spec = LOADOUTS[bot.loadout];
      const idealDist =
        bot.loadout === 'shotgun'
          ? 200
          : bot.loadout === 'sniper'
            ? 560
            : 340;

      if (visibleDist < idealDist * 0.72) {
        // Backpedal while strafing
        moveX = moveX * 0.35 - Math.cos(enemyAng) * 0.5 + Math.cos(strafeAng) * 0.55;
        moveY = moveY * 0.35 - Math.sin(enemyAng) * 0.5 + Math.sin(strafeAng) * 0.55;
      } else if (visibleDist < spec.range * 0.92) {
        moveX = moveX * 0.55 + Math.cos(strafeAng) * 0.55;
        moveY = moveY * 0.55 + Math.sin(strafeAng) * 0.55;
      }
    }

    const mLen = Math.hypot(moveX, moveY);
    if (mLen > 1) {
      moveX /= mLen;
      moveY /= mLen;
    }

    // 4. Aiming & Firing
    let aimAngle = bot.aimAngle;
    let fire = false;

    if (visibleEnemy) {
      const spec = LOADOUTS[bot.loadout];
      const travelTime = visibleDist / spec.projectileSpeed;
      const predX = visibleEnemy.x + visibleEnemy.vx * travelTime * 0.55;
      const predY = visibleEnemy.y + visibleEnemy.vy * travelTime * 0.55;
      const targetAng = Math.atan2(predY - bot.y, predX - bot.x) + brain.aimJitter;
      const diff = normalizeAngle(targetAng - bot.aimAngle);
      aimAngle = bot.aimAngle + clamp(diff, -8.5 * dt, 8.5 * dt);
      if (visibleDist <= spec.range * 0.96 && Math.abs(diff) < 0.28) {
        fire = true;
      }
    } else if (mLen > 0.1) {
      const moveAng = Math.atan2(moveY, moveX);
      const diff = normalizeAngle(moveAng - bot.aimAngle);
      aimAngle = bot.aimAngle + clamp(diff, -6 * dt, 6 * dt);
    }

    // 5. Smart Dodge-Roll when under fire or carrying flag in danger
    let dodge = false;
    brain.dodgeDecisionTimer -= dt;
    if (brain.dodgeDecisionTimer <= 0 && bot.rollCooldown <= 0) {
      brain.dodgeDecisionTimer = 0.35 + Math.random() * 0.5;
      if (
        (bot.hitFlash > 0 && Math.random() < 0.72) ||
        (visibleEnemy && visibleDist < 240 && Math.random() < 0.35)
      ) {
        dodge = true;
      }
    }

    this.inputs.set(bot.id, {
      mx: moveX,
      my: moveY,
      aimAngle,
      fire,
      dodge,
      loadout: bot.loadout
    });
  }

  public buildSnapshot(): WireSnapshotPacket {
    const splatters = this.pendingSplatters;
    const sounds = this.pendingSounds;
    this.pendingSplatters = [];
    this.pendingSounds = [];

    return {
      kind: 'pb_snap',
      seq: ++this.snapSeq,
      phase: this.phase,
      phaseTimer: Math.round(this.phaseTimer * 100) / 100,
      matchTime: Math.round(this.matchTime * 10) / 10,
      mode: this.mode,
      scoreLimit: this.scoreLimit,
      splattersEnabled: this.splattersEnabled,
      teamAScore: Math.round(this.teamAScore * 10) / 10,
      teamBScore: Math.round(this.teamBScore * 10) / 10,
      winnerText: this.winnerText,
      winnerColor: this.winnerColor,
      banner: this.banner ? { ...this.banner } : null,
      players: this.players.map((p) => ({
        id: p.id,
        n: p.name,
        t: p.team,
        c: p.color,
        b: p.isBot ? 1 : 0,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        a: Math.round(p.aimAngle * 1000) / 1000,
        hp: Math.round(p.hp),
        al: p.alive ? 1 : 0,
        rt: Math.round(p.respawnTimer * 10) / 10,
        l: p.loadout,
        rl: Math.round(p.rollTimer * 100) / 100,
        rc: Math.round(p.rollCooldown * 100) / 100,
        iv: Math.round(p.invulnTimer * 100) / 100,
        hf: Math.round(p.hitFlash * 100) / 100,
        k: p.kills,
        d: p.deaths,
        cp: p.captures,
        sc: p.score
      })),
      projectiles: this.projectiles.map((pr) => ({
        id: pr.id,
        c: pr.color,
        x: Math.round(pr.x),
        y: Math.round(pr.y),
        vx: Math.round(pr.vx),
        vy: Math.round(pr.vy),
        r: pr.radius,
        l: pr.loadout
      })),
      flags: this.flags.map((f) => ({
        t: f.team,
        x: Math.round(f.x),
        y: Math.round(f.y),
        s: f.status,
        cid: f.carrierId,
        dt: Math.round(f.dropTimer * 10) / 10
      })),
      zones: this.zones.map((z) => ({
        id: z.id,
        o: z.owner,
        p: Math.round(z.progress * 100) / 100,
        ct: z.contested ? 1 : 0
      })),
      splatters,
      sounds,
      killFeed: this.killFeed.slice(0, 5)
    };
  }

  public getHudState(selfPlayerId: string, connected: boolean): HudState {
    const self = this.players.find((p) => p.id === selfPlayerId) ?? null;
    return {
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      matchTime: this.matchTime,
      mode: this.mode,
      scoreLimit: this.scoreLimit,
      splattersEnabled: this.splattersEnabled,
      teamAScore: this.teamAScore,
      teamBScore: this.teamBScore,
      winnerText: this.winnerText,
      winnerColor: this.winnerColor,
      banner: this.banner ? { ...this.banner } : null,
      self: self ? { ...self } : null,
      players: this.players.map((p) => ({ ...p })),
      flags: this.flags.map((f) => ({ ...f })),
      zones: this.zones.map((z) => ({ ...z })),
      killFeed: this.killFeed.slice(0, 5),
      connected
    };
  }
}
