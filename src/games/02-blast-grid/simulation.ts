import { BlastAIController } from './ai';
import {
  buildSuddenDeathSpiral,
  deltaToDir,
  dirVector,
  encodeTiles,
  generateArena,
  getGridDimensions,
  getRailPerimeter,
  getSpawnPoints,
  getTile,
  ghostTargetTile,
  inBounds,
  isSolidTile,
  normalizeRailDist,
  railDistToWorld,
  railInputDelta,
  tileIndex
} from './grid';
import {
  BASE_SPEED,
  BOMB_FUSE_SEC,
  CHAIN_DELAY_SEC,
  CORNER_ASSIST,
  COUNTDOWN_SEC,
  CURSE_DURATION_SEC,
  CURSE_PASS_COOLDOWN_SEC,
  FLAME_DURATION_SEC,
  GHOST_COOLDOWN_SEC,
  GHOST_FLIGHT_SEC,
  IRON_WARNING_SEC,
  KICK_SPEED,
  MAX_BOMBS,
  MAX_FIRE,
  MAX_SPEED_LEVEL,
  PLAYER_RADIUS,
  POWERUP_IMMUNITY_SEC,
  REMOTE_MAX_FUSE_SEC,
  ROUND_OVER_SEC,
  SHIELD_INVULN_SEC,
  SPEED_STEP,
  THROW_FLIGHT_SEC,
  TILE_CRATE,
  TILE_EMPTY,
  TILE_IRON,
  TILE_WALL,
  type BlastGridSettings,
  type BombEntity,
  type CurseType,
  type Direction,
  type FallingBlock,
  type FlameTile,
  type HostFullPacket,
  type HostSnapPacket,
  type KillFeedEntry,
  type MatchPhase,
  type NetBombTuple,
  type NetFallingTuple,
  type NetFlameTuple,
  type NetPlayerTuple,
  type NetPowerUpTuple,
  type PlayerConfig,
  type PlayerEntity,
  type PlayerInputState,
  type PowerUpEntity,
  type PowerUpType,
  type RoundResult,
  type SimEvent
} from './types';

const CURSE_TYPES: CurseType[] = ['reverse', 'autobomb', 'hyper', 'microfire'];

export class BlastGridSimulation {
  width = 13;
  height = 11;
  tiles: Uint8Array = new Uint8Array(13 * 11);
  hiddenPowerups = new Map<number, PowerUpType>();
  settings: BlastGridSettings;
  configs: PlayerConfig[] = [];

  players: PlayerEntity[] = [];
  bombs: BombEntity[] = [];
  flames: FlameTile[] = [];
  powerups: PowerUpEntity[] = [];
  falling: FallingBlock[] = [];
  spiralOrder: { x: number; y: number }[] = [];
  spiralCursor = 0;
  ironDropAccum = 0;

  killFeed: KillFeedEntry[] = [];
  roundResult: RoundResult | null = null;
  teamWins = { A: 0, B: 0 };

  tick = 0;
  round = 1;
  phase: MatchPhase = 'countdown';
  phaseTimer = COUNTDOWN_SEC;
  lastCountdownSec = 3;
  elapsed = 0;
  suddenDeathStarted = false;
  suddenDeathAt = 75;

  private nextBombId = 1;
  private nextPowerUpId = 1;
  private nextKillId = 1;
  private chainCounter = 0;
  private lastChainResetTimer = 0;
  private inputs = new Map<string, PlayerInputState>();
  private ai = new BlastAIController();
  private dirtyTiles = new Map<number, number>();
  private pendingEvents: SimEvent[] = [];
  private roundSeed = Date.now() & 0xfffffff;
  private lastSentFull = false;
  private humanElimTimer = 0;

  constructor(configs: PlayerConfig[], settings: BlastGridSettings) {
    this.configs = configs;
    this.settings = settings;
    this.resetMatch(configs, settings);
  }

  resetMatch(configs?: PlayerConfig[], settings?: BlastGridSettings): void {
    if (configs) this.configs = configs;
    if (settings) this.settings = settings;
    this.round = 1;
    this.teamWins = { A: 0, B: 0 };
    this.killFeed = [];
    this.roundResult = null;
    this.initPlayersForMatch();
    this.startRound();
  }

  private initPlayersForMatch(): void {
    const dims = getGridDimensions(this.configs.length);
    this.width = dims.width;
    this.height = dims.height;

    const isTeamMode = this.settings.mode === 'Team Blast';
    const hasTeamA = this.configs.some((c) => c.team === 'A');
    const hasTeamB = this.configs.some((c) => c.team === 'B');
    const useExplicitTeams = isTeamMode && hasTeamA && hasTeamB;

    this.players = this.configs.map((cfg, idx) => {
      const team: 'A' | 'B' | 'FFA' = isTeamMode
        ? (useExplicitTeams && cfg.team !== 'FFA' ? cfg.team : idx % 2 === 0 ? 'A' : 'B')
        : 'FFA';
      return {
        id: cfg.id,
        idx,
        name: cfg.name,
        color: isTeamMode ? (team === 'A' ? '#38BDF8' : '#FB7185') : cfg.color,
        badge: cfg.badge,
        team,
        isBot: cfg.isBot,
        isHost: cfg.isHost,
        x: 1.5,
        y: 1.5,
        vx: 0,
        vy: 0,
        dir: 2,
        alive: true,
        ghost: false,
        ghostDist: 0,
        ghostCooldown: 0,
        bombsMax: 1,
        bombsActive: 0,
        fireRange: 2,
        speedLevel: 0,
        hasKick: false,
        hasRemote: false,
        hasShield: false,
        curse: 'none',
        curseTimer: 0,
        cursePassCooldown: 0,
        invulnTimer: 0,
        stunTimer: 0,
        dropCooldown: 0,
        actionCooldown: 0,
        kills: 0,
        ghostKills: 0,
        cratesBroken: 0,
        wins: 0,
        survivedRounds: 0,
        walkPhase: 0,
        deadAt: null
      };
    });
  }

  startRound(): void {
    const dims = getGridDimensions(this.players.length);
    this.width = dims.width;
    this.height = dims.height;
    this.roundSeed = (this.roundSeed * 1664525 + 1013904223 + Math.floor(Math.random() * 9999)) >>> 0;

    const isChaos = this.settings.mode === 'Sudden Death Chaos';
    this.suddenDeathAt = isChaos ? 18 : 75;
    this.suddenDeathStarted = false;
    this.spiralOrder = buildSuddenDeathSpiral(this.width, this.height);
    this.spiralCursor = 0;
    this.ironDropAccum = 0;

    const spawns = getSpawnPoints(this.width, this.height);
    const arena = generateArena(
      this.width,
      this.height,
      spawns.slice(0, this.players.length),
      this.settings.powerupRate,
      isChaos,
      this.roundSeed
    );
    this.tiles = arena.tiles;
    this.hiddenPowerups = arena.hiddenPowerups;
    this.bombs = [];
    this.flames = [];
    this.powerups = [];
    this.falling = [];
    this.dirtyTiles.clear();
    this.roundResult = null;
    this.ai.reset();
    this.elapsed = 0;
    this.phase = 'countdown';
    this.phaseTimer = COUNTDOWN_SEC;
    this.lastCountdownSec = 3;
    this.chainCounter = 0;
    this.lastChainResetTimer = 0;

    const perimeter = getRailPerimeter(this.width, this.height);
    this.players.forEach((p, idx) => {
      const sp = spawns[idx % spawns.length];
      p.x = sp.x + 0.5;
      p.y = sp.y + 0.5;
      p.vx = 0;
      p.vy = 0;
      p.dir = sp.y <= this.height / 2 ? 2 : 0;
      p.alive = true;
      p.ghost = false;
      p.ghostDist = (idx / Math.max(1, this.players.length)) * perimeter;
      p.ghostCooldown = 0;
      p.bombsMax = isChaos ? 2 : 1;
      p.bombsActive = 0;
      p.fireRange = isChaos ? 3 : 2;
      p.speedLevel = isChaos ? 1 : 0;
      p.hasKick = isChaos;
      p.hasRemote = false;
      p.hasShield = false;
      p.curse = 'none';
      p.curseTimer = 0;
      p.cursePassCooldown = 0;
      p.invulnTimer = 0;
      p.stunTimer = 0;
      p.dropCooldown = 0;
      p.actionCooldown = 0;
      p.deadAt = null;
    });

    this.inputs.clear();
    this.lastSentFull = false;
    this.humanElimTimer = 0;
    this.emit({ kind: 'countdown', power: 3, text: '3' });
  }

  setInput(playerId: string, input: PlayerInputState): void {
    const prev = this.inputs.get(playerId);
    // Latch edge-triggered presses so quick taps between sim ticks are NEVER lost
    this.inputs.set(playerId, {
      dx: input.dx,
      dy: input.dy,
      drop: Boolean(input.drop || prev?.drop),
      action: Boolean(input.action || prev?.action),
      lastSeq: input.lastSeq,
      lastAxis: input.lastAxis
    });
  }

  drainEvents(): SimEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  needsFullBroadcast(): boolean {
    return !this.lastSentFull;
  }

  markFullBroadcastSent(): void {
    this.lastSentFull = true;
    this.dirtyTiles.clear();
  }

  private emit(ev: SimEvent): void {
    this.pendingEvents.push(ev);
  }

  private setTile(x: number, y: number, val: number): void {
    if (!inBounds(x, y, this.width, this.height)) return;
    const idx = tileIndex(x, y, this.width);
    if (this.tiles[idx] !== val) {
      this.tiles[idx] = val;
      this.dirtyTiles.set(idx, val);
    }
  }

  step(dt: number): void {
    this.tick++;

    if (this.lastChainResetTimer > 0) {
      this.lastChainResetTimer -= dt;
      if (this.lastChainResetTimer <= 0) this.chainCounter = 0;
    }

    if (this.phase === 'countdown') {
      // Clear pre-GO bomb/action taps so players don't accidentally self-trap on frame 1
      for (const inp of this.inputs.values()) {
        inp.drop = false;
        inp.action = false;
      }
      this.phaseTimer -= dt;
      const sec = Math.ceil(this.phaseTimer);
      if (sec < this.lastCountdownSec && sec >= 1) {
        this.lastCountdownSec = sec;
        this.emit({ kind: 'countdown', power: sec, text: String(sec) });
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.phaseTimer = 0;
        this.emit({ kind: 'roundStart', text: 'BLAST!' });
      }
      return;
    }

    if (this.phase === 'round_over') {
      this.phaseTimer -= dt;
      this.updateFlames(dt);
      if (this.phaseTimer <= 0) {
        this.round++;
        this.startRound();
      }
      return;
    }

    if (this.phase === 'match_over') {
      this.updateFlames(dt);
      return;
    }

    // Active gameplay tick
    this.elapsed += dt;

    // 1. Update players (human + smart AI)
    for (const p of this.players) {
      let input: PlayerInputState;
      if (p.isBot) {
        input = this.ai.computeInput(
          p,
          this.elapsed,
          this.width,
          this.height,
          this.tiles,
          this.players,
          this.bombs,
          this.flames,
          this.powerups,
          this.falling,
          this.settings.revengeCarts
        );
      } else {
        const stored = this.inputs.get(p.id);
        input = stored
          ? { ...stored }
          : { dx: 0, dy: 0, drop: false, action: false, lastSeq: 0, lastAxis: 'x' };
        if (stored) {
          stored.drop = false;
          stored.action = false;
        }
      }

      if (p.alive) {
        this.updateLivingPlayer(p, input, dt);
      } else if (p.ghost && this.settings.revengeCarts) {
        this.updateGhostPlayer(p, input, dt);
      }
    }

    // 2. Passable Skull Curse touch transfer
    this.updateCurseTransfers();

    // 3. Pick up revealed power-ups
    this.updatePowerUps(dt);

    // 4. Update bombs (flights, kicks, fuses, chains)
    this.updateBombs(dt);

    // 5. Update flames & damage
    this.updateFlames(dt);

    // 6. Sudden-death falling iron blocks
    this.updateSuddenDeath(dt);

    // 7. Recompute active bomb counts
    for (const p of this.players) {
      p.bombsActive = 0;
    }
    for (const b of this.bombs) {
      if (b.isGhost) continue;
      const owner = this.players.find((pl) => pl.id === b.ownerId);
      if (owner) owner.bombsActive++;
    }

    // 8. Check win / draw condition
    this.checkRoundEnd(dt);
  }

  private updateLivingPlayer(p: PlayerEntity, input: PlayerInputState, dt: number): void {
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
    if (p.dropCooldown > 0) p.dropCooldown = Math.max(0, p.dropCooldown - dt);
    if (p.actionCooldown > 0) p.actionCooldown = Math.max(0, p.actionCooldown - dt);
    if (p.cursePassCooldown > 0) p.cursePassCooldown = Math.max(0, p.cursePassCooldown - dt);
    if (p.curseTimer > 0) {
      p.curseTimer -= dt;
      if (p.curseTimer <= 0) {
        p.curse = 'none';
        p.curseTimer = 0;
      }
    }

    // Stunned briefly from kicked bomb impact
    if (p.stunTimer > 0) {
      p.vx = 0;
      p.vy = 0;
      return;
    }

    let dx = input.dx;
    let dy = input.dy;
    if (p.curse === 'reverse') {
      dx = (-dx) as -1 | 0 | 1;
      dy = (-dy) as -1 | 0 | 1;
    }

    const baseSpd = BASE_SPEED + p.speedLevel * SPEED_STEP;
    const speed = p.curse === 'hyper' ? baseSpd * 1.48 : baseSpd;

    if (dx !== 0 || dy !== 0) {
      // Resolve axis priority smoothly for keyboard 8-way input
      let moveX = dx;
      let moveY = dy;
      if (dx !== 0 && dy !== 0) {
        if (input.lastAxis === 'x') {
          if (!this.canMoveAxis(p, dx * speed * dt, 0)) moveX = 0;
          else moveY = 0;
        } else {
          if (!this.canMoveAxis(p, 0, dy * speed * dt)) moveY = 0;
          else moveX = 0;
        }
      }

      const prevX = p.x;
      const prevY = p.y;
      if (moveX !== 0) {
        this.movePlayerWithCornerAssist(p, moveX * speed * dt, 0, speed * dt);
        p.dir = moveX > 0 ? 1 : 3;
      } else if (moveY !== 0) {
        this.movePlayerWithCornerAssist(p, 0, moveY * speed * dt, speed * dt);
        p.dir = moveY > 0 ? 2 : 0;
      }

      p.vx = (p.x - prevX) / dt;
      p.vy = (p.y - prevY) / dt;
      p.walkPhase += Math.hypot(p.x - prevX, p.y - prevY) * 6.5;

      // Update direction if player intentionally pressed blocked direction
      if (Math.hypot(p.x - prevX, p.y - prevY) < 0.001) {
        p.dir = deltaToDir(dx, dy, p.dir);
        this.tryBumpKick(p, dx, dy);
      }
    } else {
      p.vx = 0;
      p.vy = 0;
    }

    // Drop bomb (or hilarious autobomb curse!)
    const autoDrop = p.curse === 'autobomb' && p.bombsActive < p.bombsMax && p.dropCooldown <= 0;
    if ((input.drop || autoDrop) && p.dropCooldown <= 0) {
      this.tryDropBomb(p);
    }

    // Action key: Remote detonate OR Punch/Throw adjacent bomb!
    if (input.action && p.actionCooldown <= 0) {
      this.tryPlayerAction(p);
    }
  }

  private isBlockedForPlayer(tx: number, ty: number, playerId: string): boolean {
    if (!inBounds(tx, ty, this.width, this.height)) return true;
    const t = getTile(this.tiles, tx, ty, this.width, this.height);
    if (isSolidTile(t)) return true;
    for (const b of this.bombs) {
      if (b.flying) continue;
      if (b.tx === tx && b.ty === ty && !b.passThroughIds.includes(playerId)) {
        return true;
      }
    }
    return false;
  }

  private canMoveAxis(p: PlayerEntity, stepX: number, stepY: number): boolean {
    const r = PLAYER_RADIUS;
    const nx = p.x + stepX;
    const ny = p.y + stepY;
    const minTx = Math.floor(nx - r);
    const maxTx = Math.floor(nx + r);
    const minTy = Math.floor(ny - r);
    const maxTy = Math.floor(ny + r);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (this.isBlockedForPlayer(tx, ty, p.id)) return false;
      }
    }
    return true;
  }

  /**
   * AAA-snappy sub-tile movement with automatic ±43% tile corner-sliding around pillars!
   */
  private movePlayerWithCornerAssist(p: PlayerEntity, stepX: number, stepY: number, slideAmt: number): void {
    const r = PLAYER_RADIUS;
    const slideSpeed = slideAmt * 0.96;

    if (stepX !== 0) {
      const nx = p.x + stepX;
      const leadX = stepX > 0 ? nx + r : nx - r;
      const leadTx = Math.floor(leadX);
      const topTy = Math.floor(p.y - r);
      const botTy = Math.floor(p.y + r);

      const topBlocked = this.isBlockedForPlayer(leadTx, topTy, p.id);
      const botBlocked = this.isBlockedForPlayer(leadTx, botTy, p.id);

      if (!topBlocked && !botBlocked) {
        p.x = nx;
      } else {
        // Kick bomb if bumping it squarely with Kick power-up
        this.tryBumpKick(p, Math.sign(stepX), 0);

        if (topBlocked !== botBlocked) {
          // One corner clear! Slide smoothly toward clear corridor center
          const clearTy = topBlocked ? botTy : topTy;
          const overlap = topBlocked ? (topTy + 1) - (p.y - r) : (p.y + r) - botTy;
          if (overlap <= CORNER_ASSIST) {
            const targetY = clearTy + 0.5;
            const diff = targetY - p.y;
            const nudge = Math.sign(diff) * Math.min(Math.abs(diff), slideSpeed);
            if (this.canMoveAxis(p, 0, nudge)) {
              p.y += nudge;
              // Re-check slight forward creep
              if (this.canMoveAxis(p, stepX * 0.5, 0)) p.x += stepX * 0.5;
            }
          }
        }
        // Clamp softly against the obstacle face
        if (stepX > 0) {
          const maxX = leadTx - r - 0.001;
          if (p.x < maxX) p.x = Math.min(nx, maxX);
        } else {
          const minX = leadTx + 1 + r + 0.001;
          if (p.x > minX) p.x = Math.max(nx, minX);
        }
      }
    }

    if (stepY !== 0) {
      const ny = p.y + stepY;
      const leadY = stepY > 0 ? ny + r : ny - r;
      const leadTy = Math.floor(leadY);
      const leftTx = Math.floor(p.x - r);
      const rightTx = Math.floor(p.x + r);

      const leftBlocked = this.isBlockedForPlayer(leftTx, leadTy, p.id);
      const rightBlocked = this.isBlockedForPlayer(rightTx, leadTy, p.id);

      if (!leftBlocked && !rightBlocked) {
        p.y = ny;
      } else {
        this.tryBumpKick(p, 0, Math.sign(stepY));

        if (leftBlocked !== rightBlocked) {
          const clearTx = leftBlocked ? rightTx : leftTx;
          const overlap = leftBlocked ? (leftTx + 1) - (p.x - r) : (p.x + r) - rightTx;
          if (overlap <= CORNER_ASSIST) {
            const targetX = clearTx + 0.5;
            const diff = targetX - p.x;
            const nudge = Math.sign(diff) * Math.min(Math.abs(diff), slideSpeed);
            if (this.canMoveAxis(p, nudge, 0)) {
              p.x += nudge;
              if (this.canMoveAxis(p, 0, stepY * 0.5)) p.y += stepY * 0.5;
            }
          }
        }
        if (stepY > 0) {
          const maxY = leadTy - r - 0.001;
          if (p.y < maxY) p.y = Math.min(ny, maxY);
        } else {
          const minY = leadTy + 1 + r + 0.001;
          if (p.y > minY) p.y = Math.max(ny, minY);
        }
      }
    }

    // Safety clamp inside interior arena
    p.x = Math.max(1 + r, Math.min(this.width - 1 - r, p.x));
    p.y = Math.max(1 + r, Math.min(this.height - 1 - r, p.y));
  }

  private tryBumpKick(p: PlayerEntity, dx: number, dy: number): void {
    if (!p.hasKick) return;
    const ptx = Math.floor(p.x);
    const pty = Math.floor(p.y);
    const targetTx = ptx + (dx !== 0 ? Math.sign(dx) : 0);
    const targetTy = pty + (dy !== 0 ? Math.sign(dy) : 0);

    const bomb = this.bombs.find(
      (b) => !b.flying && Math.abs(b.vx) < 0.1 && Math.abs(b.vy) < 0.1 && b.tx === targetTx && b.ty === targetTy && !b.passThroughIds.includes(p.id)
    );
    if (!bomb) return;

    const aheadTx = bomb.tx + Math.sign(dx);
    const aheadTy = bomb.ty + Math.sign(dy);
    if (isSolidTile(getTile(this.tiles, aheadTx, aheadTy, this.width, this.height))) return;
    if (this.bombs.some((other) => other.id !== bomb.id && !other.flying && other.tx === aheadTx && other.ty === aheadTy)) return;

    bomb.vx = Math.sign(dx) * KICK_SPEED;
    bomb.vy = Math.sign(dy) * KICK_SPEED;
    bomb.passThroughIds = [];
    this.emit({ kind: 'kick', x: bomb.x, y: bomb.y, text: 'KICK!', color: '#22D3EE' });
  }

  private tryDropBomb(p: PlayerEntity): void {
    if (p.bombsActive >= p.bombsMax) return;
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    if (!inBounds(tx, ty, this.width, this.height)) return;
    if (isSolidTile(getTile(this.tiles, tx, ty, this.width, this.height))) return;
    if (this.bombs.some((b) => !b.flying && b.tx === tx && b.ty === ty)) return;

    const passIds: string[] = [];
    for (const pl of this.players) {
      if (pl.alive && Math.abs(pl.x - (tx + 0.5)) < 0.72 && Math.abs(pl.y - (ty + 0.5)) < 0.72) {
        passIds.push(pl.id);
      }
    }

    const isRemote = p.hasRemote && p.curse !== 'autobomb';
    const fuse = isRemote ? REMOTE_MAX_FUSE_SEC : BOMB_FUSE_SEC;
    const range = p.curse === 'microfire' ? 1 : p.fireRange;

    this.bombs.push({
      id: this.nextBombId++,
      ownerId: p.id,
      tx,
      ty,
      x: tx + 0.5,
      y: ty + 0.5,
      vx: 0,
      vy: 0,
      range,
      fuse,
      maxFuse: fuse,
      remote: isRemote,
      isGhost: false,
      passThroughIds: passIds,
      flying: false,
      flyStartX: tx + 0.5,
      flyStartY: ty + 0.5,
      flyTargetX: tx + 0.5,
      flyTargetY: ty + 0.5,
      flyTimer: 0,
      flyDuration: THROW_FLIGHT_SEC,
      flyHeight: 1.5
    });

    p.dropCooldown = 0.14;
    this.emit({ kind: 'drop', x: tx + 0.5, y: ty + 0.5 });
  }

  private tryPlayerAction(p: PlayerEntity): void {
    // 1. Remote Detonate oldest armed remote bomb first!
    const remoteBomb = this.bombs.find((b) => b.ownerId === p.id && b.remote && !b.flying);
    if (remoteBomb) {
      remoteBomb.fuse = 0;
      p.actionCooldown = 0.16;
      this.emit({ kind: 'remote', x: remoteBomb.x, y: remoteBomb.y, color: '#C084FC' });
      return;
    }

    // 2. Otherwise Punch-Throw an adjacent/standing bomb 3 tiles forward over walls!
    const v = dirVector(p.dir);
    const ptx = Math.floor(p.x);
    const pty = Math.floor(p.y);
    const bomb =
      this.bombs.find((b) => !b.flying && b.tx === ptx + v.dx && b.ty === pty + v.dy) ||
      this.bombs.find((b) => !b.flying && b.tx === ptx && b.ty === pty);

    if (!bomb) return;

    // Pick landing tile 3 tiles forward, wrapping cleanly inside arena interior
    let landX = ptx + v.dx * 3;
    let landY = pty + v.dy * 3;
    const innerW = this.width - 2;
    const innerH = this.height - 2;
    const wrap = (val: number, span: number) => ((((val - 1) % span) + span) % span) + 1;
    landX = wrap(landX, innerW);
    landY = wrap(landY, innerH);

    // Nudge forward if landing on a wall/crate/iron
    for (let tries = 0; tries < 6; tries++) {
      const t = getTile(this.tiles, landX, landY, this.width, this.height);
      const occupied = this.bombs.some((other) => other.id !== bomb.id && !other.flying && other.tx === landX && other.ty === landY);
      if (!isSolidTile(t) && !occupied) break;
      landX = wrap(landX + (v.dx || 1), innerW);
      landY = wrap(landY + v.dy, innerH);
    }

    bomb.flying = true;
    bomb.vx = 0;
    bomb.vy = 0;
    bomb.flyStartX = bomb.x;
    bomb.flyStartY = bomb.y;
    bomb.flyTargetX = landX + 0.5;
    bomb.flyTargetY = landY + 0.5;
    bomb.flyTimer = 0;
    bomb.flyDuration = THROW_FLIGHT_SEC;
    bomb.flyHeight = 2.0;
    bomb.passThroughIds = [];
    // Keep bomb alive while mid-air
    bomb.fuse = Math.max(bomb.fuse, bomb.flyDuration + 0.55);

    p.actionCooldown = 0.34;
    this.emit({ kind: 'throw', x: bomb.x, y: bomb.y, text: 'LOB!', color: '#FACC15' });
  }

  private updateGhostPlayer(p: PlayerEntity, input: PlayerInputState, dt: number): void {
    if (p.ghostCooldown > 0) p.ghostCooldown = Math.max(0, p.ghostCooldown - dt);

    const world = railDistToWorld(p.ghostDist, this.width, this.height);
    const delta = railInputDelta(world.side, input.dx, input.dy);
    const ghostSpeed = 6.8;
    if (Math.abs(delta) > 0.01) {
      p.ghostDist = normalizeRailDist(p.ghostDist + delta * ghostSpeed * dt, this.width, this.height);
      const updated = railDistToWorld(p.ghostDist, this.width, this.height);
      p.x = updated.x;
      p.y = updated.y;
      p.dir = updated.inwardDir;
    } else {
      p.x = world.x;
      p.y = world.y;
      p.dir = world.inwardDir;
    }

    if ((input.drop || input.action) && p.ghostCooldown <= 0) {
      const target = ghostTargetTile(p.ghostDist, this.tiles, this.width, this.height);
      this.bombs.push({
        id: this.nextBombId++,
        ownerId: p.id,
        tx: target.tx,
        ty: target.ty,
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        range: 2,
        fuse: GHOST_FLIGHT_SEC + 1.45,
        maxFuse: GHOST_FLIGHT_SEC + 1.45,
        remote: false,
        isGhost: true,
        passThroughIds: [],
        flying: true,
        flyStartX: p.x,
        flyStartY: p.y,
        flyTargetX: target.tx + 0.5,
        flyTargetY: target.ty + 0.5,
        flyTimer: 0,
        flyDuration: GHOST_FLIGHT_SEC,
        flyHeight: 2.8
      });
      p.ghostCooldown = GHOST_COOLDOWN_SEC;
      this.emit({ kind: 'ghostLob', x: target.tx + 0.5, y: target.ty + 0.5, color: '#A78BFA' });
    }
  }

  private updateCurseTransfers(): void {
    const alive = this.players.filter((p) => p.alive);
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      if (a.curse === 'none' || a.cursePassCooldown > 0) continue;
      for (let j = 0; j < alive.length; j++) {
        if (i === j) continue;
        const b = alive[j];
        if (b.curse !== 'none' || b.cursePassCooldown > 0 || b.hasShield) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 0.68) {
          b.curse = a.curse;
          b.curseTimer = CURSE_DURATION_SEC;
          b.cursePassCooldown = CURSE_PASS_COOLDOWN_SEC;
          a.curse = 'none';
          a.curseTimer = 0;
          a.cursePassCooldown = CURSE_PASS_COOLDOWN_SEC;
          this.emit({
            kind: 'cursePass',
            x: b.x,
            y: b.y,
            text: `TAGGED ${b.name}!`,
            color: '#F43F5E'
          });
          break;
        }
      }
    }
  }

  private updatePowerUps(dt: number): void {
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i];
      pu.age += dt;
      if (pu.immuneTimer > 0) pu.immuneTimer = Math.max(0, pu.immuneTimer - dt);

      const picker = this.players.find(
        (p) => p.alive && Math.hypot(p.x - (pu.x + 0.5), p.y - (pu.y + 0.5)) < 0.58
      );
      if (!picker) continue;

      this.applyPowerUp(picker, pu.type);
      this.powerups.splice(i, 1);
    }
  }

  private applyPowerUp(p: PlayerEntity, type: PowerUpType): void {
    switch (type) {
      case 'bomb':
        p.bombsMax = Math.min(MAX_BOMBS, p.bombsMax + 1);
        this.emit({ kind: 'pickup', x: p.x, y: p.y, text: '+1 BOMB', color: '#38BDF8' });
        break;
      case 'fire':
        p.fireRange = Math.min(MAX_FIRE, p.fireRange + 1);
        this.emit({ kind: 'pickup', x: p.x, y: p.y, text: '+1 FIRE', color: '#FB923C' });
        break;
      case 'speed':
        p.speedLevel = Math.min(MAX_SPEED_LEVEL, p.speedLevel + 1);
        this.emit({ kind: 'pickup', x: p.x, y: p.y, text: 'TURBO!', color: '#FACC15' });
        break;
      case 'kick':
        p.hasKick = true;
        this.emit({ kind: 'pickup', x: p.x, y: p.y, text: 'BOMB KICK!', color: '#22D3EE' });
        break;
      case 'remote':
        p.hasRemote = true;
        this.emit({ kind: 'pickup', x: p.x, y: p.y, text: 'REMOTE [E]', color: '#C084FC' });
        break;
      case 'shield':
        p.hasShield = true;
        p.curse = 'none';
        p.curseTimer = 0;
        this.emit({ kind: 'pickup', x: p.x, y: p.y, text: 'SHIELD!', color: '#34D399' });
        break;
      case 'skull': {
        if (p.hasShield) {
          p.hasShield = false;
          p.invulnTimer = SHIELD_INVULN_SEC;
          this.emit({ kind: 'shieldBreak', x: p.x, y: p.y, text: 'HEX BLOCKED!', color: '#34D399' });
          return;
        }
        const pick = CURSE_TYPES[Math.floor(Math.random() * CURSE_TYPES.length)];
        p.curse = pick;
        p.curseTimer = CURSE_DURATION_SEC;
        p.cursePassCooldown = CURSE_PASS_COOLDOWN_SEC;
        this.emit({ kind: 'curse', x: p.x, y: p.y, text: 'CURSED!', color: '#F43F5E' });
        break;
      }
    }
  }

  private updateBombs(dt: number): void {
    const exploding: BombEntity[] = [];

    for (const b of this.bombs) {
      // Update pass-through release once players walk cleanly off the bomb tile
      if (b.passThroughIds.length > 0 && !b.flying) {
        b.passThroughIds = b.passThroughIds.filter((pid) => {
          const pl = this.players.find((x) => x.id === pid);
          if (!pl || !pl.alive) return false;
          return Math.abs(pl.x - b.x) < 0.78 && Math.abs(pl.y - b.y) < 0.78;
        });
      }

      // Parabolic flight (punch-throw or ghost mortar lob)
      if (b.flying) {
        b.flyTimer += dt;
        const progress = Math.min(1, b.flyTimer / b.flyDuration);
        b.x = b.flyStartX + (b.flyTargetX - b.flyStartX) * progress;
        b.y = b.flyStartY + (b.flyTargetY - b.flyStartY) * progress;
        if (progress >= 1) {
          b.flying = false;
          b.tx = Math.max(1, Math.min(this.width - 2, Math.floor(b.flyTargetX)));
          b.ty = Math.max(1, Math.min(this.height - 2, Math.floor(b.flyTargetY)));
          b.x = b.tx + 0.5;
          b.y = b.ty + 0.5;
          // Bounce once if a sudden-death block crushed landing spot
          if (isSolidTile(getTile(this.tiles, b.tx, b.ty, this.width, this.height))) {
            b.fuse = 0;
          } else {
            b.passThroughIds = this.players
              .filter((pl) => pl.alive && Math.abs(pl.x - b.x) < 0.72 && Math.abs(pl.y - b.y) < 0.72)
              .map((pl) => pl.id);
          }
        }
        continue;
      }

      // Sliding kicked bomb physics
      if (Math.abs(b.vx) > 0.05 || Math.abs(b.vy) > 0.05) {
        const nx = b.x + b.vx * dt;
        const ny = b.y + b.vy * dt;
        const leadTx = Math.floor(nx + Math.sign(b.vx) * 0.42);
        const leadTy = Math.floor(ny + Math.sign(b.vy) * 0.42);

        const hitWall = isSolidTile(getTile(this.tiles, leadTx, leadTy, this.width, this.height));
        const hitOtherBomb = this.bombs.some(
          (other) => other.id !== b.id && !other.flying && Math.hypot(other.x - nx, other.y - ny) < 0.78
        );
        const hitPlayer = this.players.find(
          (pl) => pl.alive && Math.hypot(pl.x - nx, pl.y - ny) < 0.62
        );

        if (hitWall || hitOtherBomb || hitPlayer) {
          b.vx = 0;
          b.vy = 0;
          b.x = b.tx + 0.5;
          b.y = b.ty + 0.5;
          if (hitPlayer) {
            hitPlayer.stunTimer = Math.max(hitPlayer.stunTimer, 0.36);
            this.emit({ kind: 'kick', x: hitPlayer.x, y: hitPlayer.y, text: 'BONK!', color: '#FACC15' });
          }
        } else {
          b.x = nx;
          b.y = ny;
          b.tx = Math.floor(b.x);
          b.ty = Math.floor(b.y);
          // Snap cross-axis straight to corridor center
          if (Math.abs(b.vx) > 0.05) b.y = b.ty + 0.5;
          else b.x = b.tx + 0.5;
        }
      }

      // Tick fuse
      b.fuse -= dt;
      if (b.fuse <= 0) {
        exploding.push(b);
      }
    }

    if (exploding.length > 0) {
      const deadIds = new Set(exploding.map((b) => b.id));
      this.bombs = this.bombs.filter((b) => !deadIds.has(b.id));
      for (const b of exploding) {
        this.detonateBomb(b);
      }
    }
  }

  private detonateBomb(bomb: BombEntity): void {
    this.chainCounter++;
    this.lastChainResetTimer = 0.7;
    const isChain = this.chainCounter >= 2;
    const owner = this.players.find((p) => p.id === bomb.ownerId);

    this.emit({
      kind: 'explode',
      x: bomb.tx + 0.5,
      y: bomb.ty + 0.5,
      power: Math.min(6, this.chainCounter),
      text: isChain ? `CHAIN x${this.chainCounter}!` : undefined,
      color: bomb.isGhost ? '#A78BFA' : '#FB923C'
    });

    const addFlame = (
      x: number,
      y: number,
      axis: 'center' | 'h' | 'v',
      tip: '' | 'u' | 'r' | 'd' | 'l'
    ) => {
      // Refresh if flame already present on tile (prioritize center/non-tip visually)
      const existing = this.flames.find((f) => f.x === x && f.y === y);
      if (existing) {
        existing.timer = FLAME_DURATION_SEC;
        existing.maxTimer = FLAME_DURATION_SEC;
        existing.ownerId = bomb.ownerId;
        existing.isGhost = existing.isGhost && bomb.isGhost;
        if (axis === 'center') existing.axis = 'center';
        if (tip === '') existing.tip = '';
      } else {
        this.flames.push({
          x,
          y,
          timer: FLAME_DURATION_SEC,
          maxTimer: FLAME_DURATION_SEC,
          ownerId: bomb.ownerId,
          isGhost: bomb.isGhost,
          axis,
          tip
        });
      }

      // Trigger chain reaction on any bomb caught in this flame tile!
      for (const other of this.bombs) {
        if (!other.flying && other.tx === x && other.ty === y && other.fuse > CHAIN_DELAY_SEC) {
          other.fuse = CHAIN_DELAY_SEC;
        }
      }

      // Vaporize exposed ground power-ups that have finished their spawn immunity
      for (let i = this.powerups.length - 1; i >= 0; i--) {
        const pu = this.powerups[i];
        if (pu.x === x && pu.y === y && pu.immuneTimer <= 0) {
          this.powerups.splice(i, 1);
          this.emit({ kind: 'powerupBurn', x: x + 0.5, y: y + 0.5 });
        }
      }
    };

    addFlame(bomb.tx, bomb.ty, 'center', '');

    const arms: { dx: number; dy: number; axis: 'h' | 'v'; tip: 'u' | 'r' | 'd' | 'l' }[] = [
      { dx: 0, dy: -1, axis: 'v', tip: 'u' },
      { dx: 1, dy: 0, axis: 'h', tip: 'r' },
      { dx: 0, dy: 1, axis: 'v', tip: 'd' },
      { dx: -1, dy: 0, axis: 'h', tip: 'l' }
    ];

    for (const arm of arms) {
      for (let r = 1; r <= bomb.range; r++) {
        const nx = bomb.tx + arm.dx * r;
        const ny = bomb.ty + arm.dy * r;
        if (!inBounds(nx, ny, this.width, this.height)) break;
        const tile = getTile(this.tiles, nx, ny, this.width, this.height);
        if (tile === TILE_WALL || tile === TILE_IRON) break;

        if (tile === TILE_CRATE) {
          this.setTile(nx, ny, TILE_EMPTY);
          if (owner) owner.cratesBroken++;
          this.emit({ kind: 'crateBreak', x: nx + 0.5, y: ny + 0.5 });
          const idx = tileIndex(nx, ny, this.width);
          const hidden = this.hiddenPowerups.get(idx);
          if (hidden) {
            this.hiddenPowerups.delete(idx);
            this.powerups.push({
              id: this.nextPowerUpId++,
              x: nx,
              y: ny,
              type: hidden,
              immuneTimer: POWERUP_IMMUNITY_SEC,
              age: 0
            });
          }
          addFlame(nx, ny, arm.axis, arm.tip);
          break; // Crates absorb the rest of that flame arm!
        }

        const isTip = r === bomb.range;
        addFlame(nx, ny, arm.axis, isTip ? arm.tip : '');
      }
    }
  }

  private updateFlames(dt: number): void {
    for (let i = this.flames.length - 1; i >= 0; i--) {
      const f = this.flames[i];
      f.timer -= dt;
      if (f.timer <= 0) {
        this.flames.splice(i, 1);
        continue;
      }

      if (this.phase !== 'playing') continue;

      // Check player hits
      for (const p of this.players) {
        if (!p.alive || p.invulnTimer > 0) continue;
        if (Math.abs(p.x - (f.x + 0.5)) < 0.44 && Math.abs(p.y - (f.y + 0.5)) < 0.44) {
          const killer = this.players.find((pl) => pl.id === f.ownerId);
          // Friendly fire OFF in Team Blast (own bombs can still eliminate yourself!)
          if (killer && killer.team !== 'FFA' && killer.team === p.team && killer.id !== p.id) {
            continue;
          }
          this.hitPlayer(p, killer ?? null, f.isGhost ? 'ghost' : this.chainCounter >= 2 ? 'chain' : 'blast');
        }
      }
    }
  }

  private hitPlayer(
    victim: PlayerEntity,
    killer: PlayerEntity | null,
    cause: 'blast' | 'chain' | 'ghost' | 'iron'
  ): void {
    if (!victim.alive) return;

    // Falling iron crushes through shields; blasts & ghost bombs pop shields!
    if (cause !== 'iron' && victim.hasShield) {
      victim.hasShield = false;
      victim.invulnTimer = SHIELD_INVULN_SEC;
      this.emit({
        kind: 'shieldBreak',
        x: victim.x,
        y: victim.y,
        text: 'SHIELD SAVED!',
        color: '#34D399'
      });
      return;
    }

    victim.alive = false;
    victim.deadAt = this.elapsed;
    victim.vx = 0;
    victim.vy = 0;
    victim.curse = 'none';

    const isSelf = killer && killer.id === victim.id;
    const feedCause: KillFeedEntry['cause'] =
      cause === 'iron' ? 'iron' : isSelf ? 'self' : cause;

    if (killer && !isSelf) {
      killer.kills++;
      if (cause === 'ghost') killer.ghostKills++;
    }

    const entry: KillFeedEntry = {
      id: this.nextKillId++,
      killerName: cause === 'iron' ? 'IRON WALL' : killer ? killer.name : 'ARENA',
      killerColor: cause === 'iron' ? '#FACC15' : killer ? killer.color : '#94A3B8',
      victimName: victim.name,
      victimColor: victim.color,
      cause: feedCause,
      at: this.elapsed
    };
    this.killFeed.unshift(entry);
    if (this.killFeed.length > 6) this.killFeed.pop();

    const deathX = victim.x;
    const deathY = victim.y;

    // Activate Ghost Revenge Rail Cart if enabled!
    if (this.settings.revengeCarts) {
      victim.ghost = true;
      victim.ghostCooldown = 1.4;
      const world = railDistToWorld(victim.ghostDist, this.width, this.height);
      victim.x = world.x;
      victim.y = world.y;
    }

    this.emit({
      kind: 'death',
      x: deathX,
      y: deathY,
      text: cause === 'ghost' ? 'REVENGE KO!' : cause === 'iron' ? 'CRUSHED!' : 'ELIMINATED!',
      color: victim.color,
      killFeed: entry
    });
  }

  private updateSuddenDeath(dt: number): void {
    if (this.elapsed < this.suddenDeathAt) return;

    if (!this.suddenDeathStarted) {
      this.suddenDeathStarted = true;
      this.emit({
        kind: 'suddenDeath',
        text: 'WALLS COLLAPSING!',
        color: '#F43F5E'
      });
    }

    const isChaos = this.settings.mode === 'Sudden Death Chaos';
    const interval = isChaos ? 0.52 : 0.78;
    this.ironDropAccum += dt;
    while (this.ironDropAccum >= interval && this.spiralCursor < this.spiralOrder.length) {
      this.ironDropAccum -= interval;
      const pos = this.spiralOrder[this.spiralCursor++];
      if (getTile(this.tiles, pos.x, pos.y, this.width, this.height) === TILE_IRON) continue;
      this.falling.push({ x: pos.x, y: pos.y, timer: IRON_WARNING_SEC, duration: IRON_WARNING_SEC });
    }

    for (let i = this.falling.length - 1; i >= 0; i--) {
      const fb = this.falling[i];
      fb.timer -= dt;
      if (fb.timer <= 0) {
        this.falling.splice(i, 1);
        this.setTile(fb.x, fb.y, TILE_IRON);
        // Remove power-ups under block
        this.powerups = this.powerups.filter((pu) => !(pu.x === fb.x && pu.y === fb.y));
        // Crush/detonate any bombs on this tile
        const crushedBombs = this.bombs.filter((b) => !b.flying && b.tx === fb.x && b.ty === fb.y);
        if (crushedBombs.length > 0) {
          const ids = new Set(crushedBombs.map((b) => b.id));
          this.bombs = this.bombs.filter((b) => !ids.has(b.id));
          for (const cb of crushedBombs) this.detonateBomb(cb);
        }
        // Crush any player standing on the tile!
        for (const p of this.players) {
          if (p.alive && Math.floor(p.x) === fb.x && Math.floor(p.y) === fb.y) {
            this.hitPlayer(p, null, 'iron');
          }
        }
        this.emit({ kind: 'ironSlam', x: fb.x + 0.5, y: fb.y + 0.5 });
      }
    }
  }

  private checkRoundEnd(dt: number): void {
    const alive = this.players.filter((p) => p.alive);
    const humans = this.players.filter((p) => !p.isBot);
    const aliveHumans = alive.filter((p) => !p.isBot);
    const allHumansEliminated = humans.length > 0 && aliveHumans.length === 0;
    const isTeamMode = this.settings.mode === 'Team Blast';

    if (isTeamMode) {
      const aliveA = alive.filter((p) => p.team === 'A');
      const aliveB = alive.filter((p) => p.team === 'B');
      let winnerTeam: 'A' | 'B' | null = null;
      let isDraw = false;

      if (aliveA.length > 0 && aliveB.length > 0) {
        if (!allHumansEliminated) {
          this.humanElimTimer = 0;
          return;
        }
        this.humanElimTimer += dt;
        if (this.humanElimTimer < 0.9) return;
        this.humanElimTimer = 0;

        const killsA = this.players.filter((p) => p.team === 'A').reduce((sum, p) => sum + p.kills, 0);
        const killsB = this.players.filter((p) => p.team === 'B').reduce((sum, p) => sum + p.kills, 0);
        winnerTeam =
          aliveA.length !== aliveB.length
            ? aliveA.length > aliveB.length
              ? 'A'
              : 'B'
            : this.teamWins.A !== this.teamWins.B
              ? this.teamWins.A > this.teamWins.B
                ? 'A'
                : 'B'
              : killsA >= killsB
                ? 'A'
                : 'B';
      } else {
        this.humanElimTimer = 0;
        if (aliveA.length > 0) {
          winnerTeam = 'A';
        } else if (aliveB.length > 0) {
          winnerTeam = 'B';
        } else {
          isDraw = true;
        }
      }

      if (winnerTeam === 'A') {
        this.teamWins.A++;
        this.players.filter((p) => p.team === 'A').forEach((p) => p.wins++);
      } else if (winnerTeam === 'B') {
        this.teamWins.B++;
        this.players.filter((p) => p.team === 'B').forEach((p) => p.wins++);
      }

      const isMatchOver =
        this.teamWins.A >= this.settings.roundsToWin || this.teamWins.B >= this.settings.roundsToWin;

      this.roundResult = {
        winnerId: null,
        winnerName: isDraw ? 'DRAW!' : `TEAM ${winnerTeam}`,
        winnerColor: isDraw ? '#FACC15' : winnerTeam === 'A' ? '#38BDF8' : '#FB7185',
        winnerTeam,
        isDraw,
        isMatchOver,
        roundNumber: this.round
      };
      this.phase = isMatchOver ? 'match_over' : 'round_over';
      this.phaseTimer = ROUND_OVER_SEC;
      this.emit({
        kind: isMatchOver ? 'matchEnd' : 'roundEnd',
        roundResult: this.roundResult
      });
      return;
    }

    // Free-for-All / Solo / Sudden Death Chaos
    let winner: PlayerEntity | null = null;
    if (this.players.length > 1 && alive.length > 1) {
      if (!allHumansEliminated) {
        this.humanElimTimer = 0;
        return;
      }
      this.humanElimTimer += dt;
      if (this.humanElimTimer < 0.9) return;
      this.humanElimTimer = 0;
      winner =
        [...alive].sort(
          (a, b) => b.wins - a.wins || b.kills - a.kills || b.cratesBroken - a.cratesBroken
        )[0] ?? null;
    } else if (this.players.length === 1 && alive.length === 1) {
      this.humanElimTimer = 0;
      return; // keep alive if somehow 1 bomber total
    } else {
      this.humanElimTimer = 0;
      winner = alive.length === 1 ? alive[0] : null;
    }

    if (winner) {
      winner.wins++;
      winner.survivedRounds++;
    }
    const isMatchOver = Boolean(winner && winner.wins >= this.settings.roundsToWin);

    this.roundResult = {
      winnerId: winner?.id ?? null,
      winnerName: winner ? winner.name : 'DRAW!',
      winnerColor: winner ? winner.color : '#FACC15',
      winnerTeam: null,
      isDraw: !winner,
      isMatchOver,
      roundNumber: this.round
    };
    this.phase = isMatchOver ? 'match_over' : 'round_over';
    this.phaseTimer = ROUND_OVER_SEC;
    this.emit({
      kind: isMatchOver ? 'matchEnd' : 'roundEnd',
      roundResult: this.roundResult
    });
  }

  private packPlayers(): NetPlayerTuple[] {
    return this.players.map((p) => {
      let flags = 0;
      if (p.alive) flags |= 1;
      if (p.ghost) flags |= 2;
      if (p.hasKick) flags |= 4;
      if (p.hasRemote) flags |= 8;
      if (p.hasShield) flags |= 16;
      if (p.stunTimer > 0) flags |= 32;
      if (p.invulnTimer > 0) flags |= 64;
      return [
        p.idx,
        Math.round(p.x * 1000) / 1000,
        Math.round(p.y * 1000) / 1000,
        Math.round(p.vx * 100) / 100,
        Math.round(p.vy * 100) / 100,
        p.dir,
        flags,
        Math.round(p.ghostDist * 100) / 100,
        Math.round(p.ghostCooldown * 100) / 100,
        p.bombsMax,
        p.fireRange,
        p.speedLevel,
        p.curse,
        Math.round(p.curseTimer * 10) / 10,
        p.kills,
        p.wins,
        p.ghostKills,
        p.cratesBroken
      ];
    });
  }

  private packBombs(): NetBombTuple[] {
    return this.bombs.map((b) => {
      const ownerIdx = this.players.findIndex((pl) => pl.id === b.ownerId);
      let flags = 0;
      if (b.remote) flags |= 1;
      if (b.isGhost) flags |= 2;
      if (b.flying) flags |= 4;
      if (Math.abs(b.vx) > 0.05 || Math.abs(b.vy) > 0.05) flags |= 8;
      return [
        b.id,
        ownerIdx,
        Math.round(b.x * 1000) / 1000,
        Math.round(b.y * 1000) / 1000,
        b.tx,
        b.ty,
        Math.round(b.fuse * 100) / 100,
        Math.round(b.maxFuse * 100) / 100,
        b.range,
        flags,
        Math.round(b.flyTimer * 100) / 100,
        Math.round(b.flyDuration * 100) / 100,
        Math.round(b.flyStartX * 100) / 100,
        Math.round(b.flyStartY * 100) / 100,
        Math.round(b.flyTargetX * 100) / 100,
        Math.round(b.flyTargetY * 100) / 100,
        b.flyHeight
      ];
    });
  }

  private packFlames(): NetFlameTuple[] {
    return this.flames.map((f) => [
      f.x,
      f.y,
      Math.round(f.timer * 100) / 100,
      Math.round(f.maxTimer * 100) / 100,
      (f.axis === 'center' ? 0 : f.axis === 'h' ? 1 : 2) | (f.isGhost ? 4 : 0),
      f.tip === 'u' ? 1 : f.tip === 'r' ? 2 : f.tip === 'd' ? 3 : f.tip === 'l' ? 4 : 0
    ]);
  }

  private packPowerUps(): NetPowerUpTuple[] {
    return this.powerups.map((pu) => [pu.id, pu.x, pu.y, pu.type, Math.round(pu.age * 10) / 10]);
  }

  private packFalling(): NetFallingTuple[] {
    return this.falling.map((fb) => [fb.x, fb.y, Math.round(fb.timer * 100) / 100, fb.duration]);
  }

  buildFullPacket(): HostFullPacket {
    this.dirtyTiles.clear();
    return {
      t: 'bg:full',
      tick: this.tick,
      round: this.round,
      phase: this.phase,
      phaseTimer: Math.round(this.phaseTimer * 100) / 100,
      elapsed: Math.round(this.elapsed * 100) / 100,
      suddenDeathStarted: this.suddenDeathStarted,
      suddenDeathAt: this.suddenDeathAt,
      width: this.width,
      height: this.height,
      tiles: encodeTiles(this.tiles),
      settings: this.settings,
      meta: this.players.map((p) => ({
        id: p.id,
        idx: p.idx,
        name: p.name,
        color: p.color,
        badge: p.badge,
        team: p.team,
        isBot: p.isBot,
        isHost: p.isHost
      })),
      players: this.packPlayers(),
      bombs: this.packBombs(),
      flames: this.packFlames(),
      powerups: this.packPowerUps(),
      falling: this.packFalling(),
      killFeed: this.killFeed,
      roundResult: this.roundResult,
      teamWins: { ...this.teamWins }
    };
  }

  buildSnapPacket(): HostSnapPacket {
    const diffs: [number, number][] = [];
    for (const [k, v] of this.dirtyTiles.entries()) diffs.push([k, v]);
    this.dirtyTiles.clear();

    return {
      t: 'bg:snap',
      tick: this.tick,
      round: this.round,
      phase: this.phase,
      phaseTimer: Math.round(this.phaseTimer * 100) / 100,
      elapsed: Math.round(this.elapsed * 100) / 100,
      suddenDeathStarted: this.suddenDeathStarted,
      tileDiffs: diffs,
      players: this.packPlayers(),
      bombs: this.packBombs(),
      flames: this.packFlames(),
      powerups: this.packPowerUps(),
      falling: this.packFalling(),
      teamWins: { ...this.teamWins }
    };
  }

  getRenderState(): {
    tick: number;
    round: number;
    phase: MatchPhase;
    phaseTimer: number;
    elapsed: number;
    suddenDeathStarted: boolean;
    suddenDeathAt: number;
    width: number;
    height: number;
    tiles: Uint8Array;
    settings: BlastGridSettings;
    players: PlayerEntity[];
    bombs: BombEntity[];
    flames: FlameTile[];
    powerups: PowerUpEntity[];
    falling: FallingBlock[];
    killFeed: KillFeedEntry[];
    roundResult: RoundResult | null;
    teamWins: { A: number; B: number };
  } {
    return {
      tick: this.tick,
      round: this.round,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      elapsed: this.elapsed,
      suddenDeathStarted: this.suddenDeathStarted,
      suddenDeathAt: this.suddenDeathAt,
      width: this.width,
      height: this.height,
      tiles: this.tiles,
      settings: this.settings,
      players: this.players,
      bombs: this.bombs,
      flames: this.flames,
      powerups: this.powerups,
      falling: this.falling,
      killFeed: this.killFeed,
      roundResult: this.roundResult,
      teamWins: this.teamWins
    };
  }

  static getGhostWorld(dist: number, w: number, h: number) {
    return ghostTargetTile(dist, new Uint8Array(w * h), w, h);
  }
}
