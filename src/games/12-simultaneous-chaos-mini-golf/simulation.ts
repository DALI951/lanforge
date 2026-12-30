import { AiBrain } from './ai';
import { buildPlaylist, getHoleById } from './courses';
import { applyPuttImpulse, stepPhysics, triggerJumpHop } from './physics';
import { saveCourseBest, saveHoleBest } from './storage';
import {
  HOLE_COUNTDOWN_SECONDS,
  INTRO_DURATION_SECONDS,
  MAX_STROKES_CAP,
  PHYSICS_HZ,
  PHYSICS_SUBSTEPS,
  SCORECARD_AUTO_SECONDS,
  SNAPSHOT_HZ,
  type ActiveGluePatch,
  type ActivePowerUpOrb,
  type BallState,
  type CourseThemeId,
  type GameModeId,
  type GhostSample,
  type HoleDefinition,
  type HoleScoreEntry,
  type HostSnapshotPacket,
  type MatchPhase,
  type MatchSettings,
  type PlayerMeta,
  type PowerUpType,
  type SimEvent,
  type SnapshotBall
} from './types';

const POWERUP_POOL: PowerUpType[] = ['glue', 'shockwave', 'magnet', 'cube', 'jump'];
const PRACTICE_BOT_COLORS = ['#F472B6', '#FACC15', '#38BDF8', '#A78BFA', '#FB923C', '#34D399'];
const PRACTICE_BOT_NAMES = ['Bunker-AI', 'Slice-Bot', 'Putt-Pro', 'Warp-AI', 'Ace-Bot', 'Chaos-AI'];

export function deriveSettings(
  modeRaw: string,
  roomSettings: Record<string, string | number | boolean>
): MatchSettings {
  const validCourses: CourseThemeId[] = ['Neon Dunes', 'Skyline Rooftop', 'Volcano Foundry'];
  const course = validCourses.includes(roomSettings.course as CourseThemeId)
    ? (roomSettings.course as CourseThemeId)
    : 'Neon Dunes';

  const validModes: GameModeId[] = [
    '9-Hole Chaos Cup',
    '18-Hole Championship',
    'Speed Golf Race',
    'Pure No-Collision'
  ];
  const mode = validModes.includes(modeRaw as GameModeId)
    ? (modeRaw as GameModeId)
    : '9-Hole Chaos Cup';

  const isPure = mode === 'Pure No-Collision';
  const collisions = isPure ? false : roomSettings.collisions !== false;
  const powerups = isPure ? false : roomSettings.powerups !== false;
  const totalHoles = mode === '18-Hole Championship' ? 18 : 9;

  return { course, mode, collisions, powerups, totalHoles };
}

export function createInitialBall(meta: PlayerMeta, hole: HoleDefinition, idx: number, total: number): BallState {
  // Clean visual scatter inside tee pad (tee-zone collisions are disabled while strokes === 0!)
  const ring = idx === 0 ? 0 : idx <= 6 ? 1 : 2;
  const ang = ring === 1 ? ((idx - 1) / Math.min(6, Math.max(1, total - 1))) * Math.PI * 2 : ((idx - 7) / 4) * Math.PI * 2 + 0.4;
  const rad = total <= 1 || idx === 0 ? 0 : ring === 1 ? 15 : 24;
  const sx = hole.tee.x + Math.cos(ang) * rad;
  const sy = hole.tee.y + Math.sin(ang) * rad;

  return {
    id: meta.id,
    x: sx,
    y: sy,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    lastSafeX: sx,
    lastSafeY: sy,
    strokes: 0,
    penalties: 0,
    finished: false,
    finishTimeMs: 0,
    heldPowerUp: null,
    glueTimer: 0,
    cubeTimer: 0,
    cubeAngle: 0,
    magnetTimer: 0,
    portalCooldown: 0,
    jumpCooldown: 0,
    trail: [],
    atRest: true,
    restElapsed: 1,
    puttCooldown: 0,
    collisionsDealt: 0,
    hazardsHit: 0,
    powerUpsUsed: 0,
    holeInOnes: 0,
    birdiesOrBetter: 0,
    totalTimeMs: 0
  };
}

export class MiniGolfHostSim {
  public playlist: HoleDefinition[] = [];
  public settings: MatchSettings;
  public players: PlayerMeta[] = [];
  public basePlayers: PlayerMeta[] = [];
  public balls: BallState[] = [];
  public orbs: ActivePowerUpOrb[] = [];
  public glues: ActiveGluePatch[] = [];
  public scorecard: Record<string, HoleScoreEntry[]> = {};
  public phase: MatchPhase = 'intro';
  public phaseTimer = INTRO_DURATION_SECONDS;
  public holeIdx = 0;
  public holeTimeMs = 0;
  public worldTime = 0;
  public tick = 0;
  public snapSeq = 0;
  public countdownActive = false;
  public countdownRemaining = HOLE_COUNTDOWN_SECONDS;

  private lastCountdownInt = HOLE_COUNTDOWN_SECONDS;
  private eventSeq = 1;
  private pendingEvents: SimEvent[] = [];
  private snapshotAccum = 0;
  private ai = new AiBrain();
  private seenClientSeqs = new Map<string, number>();
  private soloGhostRecord: GhostSample[] = [];
  private lastGhostSampleMs = 0;
  private practiceBotCount = 0;
  private selfPlayerId: string;

  constructor(players: PlayerMeta[], settings: MatchSettings, selfPlayerId: string) {
    this.settings = settings;
    this.selfPlayerId = selfPlayerId;
    this.basePlayers = [...players];
    this.players = [...players];
    this.playlist = buildPlaylist(settings.course, settings.mode);
    this.resetMatch(players, settings);
  }

  get currentHole(): HoleDefinition {
    return this.playlist[this.holeIdx] ?? this.playlist[0] ?? getHoleById('nd-1');
  }

  setPracticeBots(count: number): void {
    // Only allowed when there is 1 real human player in host room
    const humans = this.basePlayers.filter((p) => !p.isBot && !p.isPracticeBot);
    if (humans.length !== 1) return;
    this.practiceBotCount = Math.max(0, Math.min(5, count));
    const extras: PlayerMeta[] = [];
    for (let i = 0; i < this.practiceBotCount; i++) {
      extras.push({
        id: `practice-bot-${i + 1}`,
        name: PRACTICE_BOT_NAMES[i % PRACTICE_BOT_NAMES.length],
        color: PRACTICE_BOT_COLORS[i % PRACTICE_BOT_COLORS.length],
        badge: 'AI',
        isBot: true,
        isHost: false,
        isPracticeBot: true
      });
    }
    this.players = [...this.basePlayers, ...extras];
    this.resetMatch(this.basePlayers, this.settings, true);
  }

  getPracticeBotCount(): number {
    return this.practiceBotCount;
  }

  syncLobbyPlayers(lobbyPlayers: PlayerMeta[]): void {
    const prevById = new Map(this.basePlayers.map((p) => [p.id, p]));
    const incomingById = new Map(lobbyPlayers.map((p) => [p.id, p]));
    const merged: PlayerMeta[] = [];
    const seen = new Set<string>();

    // NEVER delete a disconnected player's ball or scorecard — merge while preserving match data!
    for (const prev of this.basePlayers) {
      seen.add(prev.id);
      const inc = incomingById.get(prev.id);
      if (inc) {
        const wasDisc = Boolean(prev.disconnected);
        const nowDisc = Boolean(inc.disconnected);
        if (nowDisc || (wasDisc && !nowDisc)) {
          // Clear sequence dedupers on disconnect & rejoin so restarted client putts/power-ups work immediately
          this.seenClientSeqs.delete(`${prev.id}:putt`);
          this.seenClientSeqs.delete(`${prev.id}:pu`);
        }
        merged.push({ ...prev, ...inc, disconnected: nowDisc });
      } else {
        this.seenClientSeqs.delete(`${prev.id}:putt`);
        this.seenClientSeqs.delete(`${prev.id}:pu`);
        merged.push({ ...prev, disconnected: true });
      }
    }

    for (const inc of lobbyPlayers) {
      if (!seen.has(inc.id)) {
        seen.add(inc.id);
        merged.push({ ...inc, disconnected: Boolean(inc.disconnected) });
      }
    }

    this.basePlayers = merged;
    const humans = this.basePlayers.filter((p) => !p.isBot);
    const keepPractice = humans.length === 1 && this.practiceBotCount > 0;
    const extras: PlayerMeta[] = [];
    if (keepPractice) {
      for (let i = 0; i < this.practiceBotCount; i++) {
        extras.push({
          id: `practice-bot-${i + 1}`,
          name: PRACTICE_BOT_NAMES[i % PRACTICE_BOT_NAMES.length],
          color: PRACTICE_BOT_COLORS[i % PRACTICE_BOT_COLORS.length],
          badge: 'AI',
          isBot: true,
          isHost: false,
          isPracticeBot: true
        });
      }
    } else {
      this.practiceBotCount = 0;
    }

    this.players = [...this.basePlayers, ...extras];
    const validIds = new Set(this.players.map((p) => p.id));
    // Only prune disabled practice bots; NEVER drop human balls or scorecard entries!
    this.balls = this.balls.filter((b) => validIds.has(b.id) || !b.id.startsWith('practice-bot-'));
    for (const key of Object.keys(this.scorecard)) {
      if (!validIds.has(key) && key.startsWith('practice-bot-')) {
        delete this.scorecard[key];
      }
    }
    // Add newly joined players cleanly onto current hole tee
    const hole = this.currentHole;
    for (const p of this.players) {
      if (!this.scorecard[p.id]) this.scorecard[p.id] = [];
      if (!this.balls.some((b) => b.id === p.id)) {
        this.balls.push(createInitialBall(p, hole, this.balls.length, this.players.length));
      }
      if (!prevById.has(p.id) && p.isBot) {
        this.ai.resetForHole(this.players.filter((x) => x.isBot).map((x) => x.id));
      }
    }

    // If a disconnect leaves all remaining connected golfers finished on the current hole, complete it cleanly
    if (this.phase === 'playing') {
      const connectedBalls = this.balls.filter((b) => !this.players.find((p) => p.id === b.id)?.disconnected);
      if (connectedBalls.length > 0 && connectedBalls.every((b) => b.finished)) {
        this.finishHole();
      }
    }
  }

  resetMatch(basePlayers: PlayerMeta[], settings: MatchSettings, keepPractice = false): void {
    this.settings = settings;
    this.basePlayers = [...basePlayers];
    if (!keepPractice) {
      const humans = basePlayers.filter((p) => !p.isBot);
      if (humans.length !== 1) this.practiceBotCount = 0;
    }
    const extras: PlayerMeta[] = [];
    for (let i = 0; i < this.practiceBotCount; i++) {
      extras.push({
        id: `practice-bot-${i + 1}`,
        name: PRACTICE_BOT_NAMES[i % PRACTICE_BOT_NAMES.length],
        color: PRACTICE_BOT_COLORS[i % PRACTICE_BOT_COLORS.length],
        badge: 'AI',
        isBot: true,
        isHost: false,
        isPracticeBot: true
      });
    }
    this.players = [...basePlayers, ...extras];
    this.playlist = buildPlaylist(settings.course, settings.mode);
    this.holeIdx = 0;
    this.scorecard = {};
    for (const p of this.players) {
      this.scorecard[p.id] = [];
    }
    this.seenClientSeqs.clear();
    this.startHole(0);
  }

  startHole(index: number): void {
    this.holeIdx = index;
    const hole = this.currentHole;
    this.phase = 'intro';
    this.phaseTimer = INTRO_DURATION_SECONDS;
    this.holeTimeMs = 0;
    this.countdownActive = false;
    this.countdownRemaining = HOLE_COUNTDOWN_SECONDS;
    this.lastCountdownInt = HOLE_COUNTDOWN_SECONDS;
    this.glues = [];
    this.soloGhostRecord = [];
    this.lastGhostSampleMs = 0;

    // Preserve cumulative stats across holes while resetting per-hole state
    const prevStats = new Map(this.balls.map((b) => [b.id, b]));
    this.balls = this.players.map((p, idx) => {
      const b = createInitialBall(p, hole, idx, this.players.length);
      const prev = prevStats.get(p.id);
      if (prev && index > 0) {
        b.collisionsDealt = prev.collisionsDealt;
        b.hazardsHit = prev.hazardsHit;
        b.powerUpsUsed = prev.powerUpsUsed;
        b.holeInOnes = prev.holeInOnes;
        b.birdiesOrBetter = prev.birdiesOrBetter;
        b.totalTimeMs = prev.totalTimeMs;
      }
      return b;
    });

    // Populate power-up orbs
    this.orbs = hole.powerUpSpawns.map((sp, i) => ({
      id: `${hole.id}-${sp.id}`,
      x: sp.x,
      y: sp.y,
      type: sp.fixedType ?? POWERUP_POOL[(index + i * 2) % POWERUP_POOL.length],
      respawnTimer: 0
    }));

    this.ai.resetForHole(this.players.filter((p) => p.isBot).map((p) => p.id));

    this.emit({
      kind: 'banner',
      x: 640,
      y: 220,
      text: `HOLE ${index + 1} · ${hole.name.toUpperCase()}`,
      intensity: hole.par
    });
  }

  emit = (ev: Omit<SimEvent, 'id'>): void => {
    if (this.pendingEvents.length >= 64) {
      this.pendingEvents.shift();
    }
    this.pendingEvents.push({ ...ev, id: this.eventSeq++ });
  };

  skipIntro(): void {
    if (this.phase === 'intro') {
      this.phase = 'playing';
      this.phaseTimer = 0;
    }
  }

  handlePuttInput(playerId: string, dx: number, dy: number, power: number, seq?: number): boolean {
    if (this.phase === 'intro') {
      this.phase = 'playing';
      this.phaseTimer = 0;
    }
    if (this.phase !== 'playing') return false;
    if (typeof seq === 'number') {
      const puttKey = `${playerId}:putt`;
      if (seq === 1) {
        // Client restarted/rejoined (shared clientSeqRef resets to 1): clear both putt & power-up seqs
        this.seenClientSeqs.delete(puttKey);
        this.seenClientSeqs.delete(`${playerId}:pu`);
      }
      const prev = this.seenClientSeqs.get(puttKey) ?? -1;
      if (seq > 1 && seq <= prev) return false;
      this.seenClientSeqs.set(puttKey, seq);
    }
    const ball = this.balls.find((b) => b.id === playerId);
    if (!ball) return false;
    const ok = applyPuttImpulse(ball, dx, dy, power);
    if (ok) {
      this.emit({ kind: 'putt', x: ball.x, y: ball.y, intensity: power, playerId: ball.id });
    }
    return ok;
  }

  handlePowerUpInput(playerId: string, seq?: number): boolean {
    if (this.phase !== 'playing') return false;
    if (typeof seq === 'number') {
      const puKey = `${playerId}:pu`;
      if (seq === 1) {
        // Client restarted/rejoined (shared clientSeqRef resets to 1): clear both putt & power-up seqs
        this.seenClientSeqs.delete(`${playerId}:putt`);
        this.seenClientSeqs.delete(puKey);
      }
      const prev = this.seenClientSeqs.get(puKey) ?? -1;
      if (seq > 1 && seq <= prev) return false;
      this.seenClientSeqs.set(puKey, seq);
    }
    const ball = this.balls.find((b) => b.id === playerId);
    if (!ball || ball.finished || !ball.heldPowerUp) return false;

    const kind = ball.heldPowerUp;
    if (kind === 'jump') {
      const jumped = triggerJumpHop(ball);
      if (!jumped) return false;
      ball.heldPowerUp = null;
      ball.powerUpsUsed += 1;
      this.emit({ kind: 'jump', x: ball.x, y: ball.y, text: 'HOP!', playerId: ball.id });
      return true;
    }

    ball.heldPowerUp = null;
    ball.powerUpsUsed += 1;

    if (kind === 'glue') {
      this.glues.push({
        id: `gl-${this.eventSeq}`,
        ownerId: ball.id,
        x: ball.x,
        y: ball.y,
        r: 58,
        ttl: 9.0
      });
      this.emit({ kind: 'glue', x: ball.x, y: ball.y, text: 'GLUE TRAP!', playerId: ball.id });
    } else if (kind === 'shockwave') {
      const blastR = 165;
      for (const other of this.balls) {
        if (other.id === ball.id || other.finished) continue;
        const dx = other.x - ball.x;
        const dy = other.y - ball.y;
        const d = Math.hypot(dx, dy);
        if (d < blastR && d > 0.1) {
          const strength = (1 - d / blastR) * 560 + 260;
          other.vx += (dx / d) * strength;
          other.vy += (dy / d) * strength;
          other.atRest = false;
          other.restElapsed = 0;
          ball.collisionsDealt += 1;
        }
      }
      this.emit({ kind: 'shockwave', x: ball.x, y: ball.y, text: 'SHOCKWAVE!', playerId: ball.id });
    } else if (kind === 'magnet') {
      ball.magnetTimer = 6.5;
      this.emit({ kind: 'magnet', x: ball.x, y: ball.y, text: 'MAGNET ON!', playerId: ball.id });
    } else if (kind === 'cube') {
      let hitCount = 0;
      for (const other of this.balls) {
        if (other.id === ball.id || other.finished) continue;
        if (Math.hypot(other.x - ball.x, other.y - ball.y) < 320) {
          other.cubeTimer = 7.5;
          hitCount += 1;
        }
      }
      if (hitCount === 0) {
        // Fallback in solo mode: turns self into bouncy turbo cube for fun!
        ball.cubeTimer = 5.5;
      }
      this.emit({ kind: 'cube', x: ball.x, y: ball.y, text: hitCount > 0 ? 'CUBED!' : 'CUBE MODE!', playerId: ball.id });
    }
    return true;
  }

  advanceFromScorecard(): void {
    if (this.phase !== 'scorecard') return;
    if (this.holeIdx + 1 >= this.playlist.length) {
      this.finalizeVictory();
    } else {
      this.startHole(this.holeIdx + 1);
    }
  }

  private onBallSink = (ball: BallState): void => {
    const hole = this.currentHole;
    const player = this.players.find((p) => p.id === ball.id);
    ball.finishTimeMs = Math.round(this.holeTimeMs);
    ball.totalTimeMs += ball.finishTimeMs;
    if (ball.strokes === 1) ball.holeInOnes += 1;
    if (ball.strokes <= hole.par - 1) ball.birdiesOrBetter += 1;

    this.emit({
      kind: ball.strokes === 1 ? 'hole_in_one' : 'sink',
      x: hole.cup.x,
      y: hole.cup.y,
      color: player?.color ?? '#34D399',
      playerId: ball.id,
      playerName: player?.name ?? 'Player',
      text:
        ball.strokes === 1
          ? 'HOLE IN ONE!'
          : ball.strokes <= hole.par - 2
            ? 'EAGLE!'
            : ball.strokes === hole.par - 1
              ? 'BIRDIE!'
              : ball.strokes === hole.par
                ? 'PAR'
                : `+${ball.strokes - hole.par}`
    });

    // Save solo hole best + ghost when local player sinks!
    if (ball.id === this.selfPlayerId && this.basePlayers.filter((p) => !p.isBot).length === 1) {
      saveHoleBest(hole.id, ball.strokes, hole.par, ball.finishTimeMs, this.soloGhostRecord);
    }

    // Start 15s countdown once FIRST ball sinks (excluding disconnected golfers so they never stall connected players!)
    const activeRemaining = this.balls.filter(
      (b) => !b.finished && !this.players.find((p) => p.id === b.id)?.disconnected
    ).length;
    if (activeRemaining > 0 && !this.countdownActive) {
      this.countdownActive = true;
      this.countdownRemaining = HOLE_COUNTDOWN_SECONDS;
      this.lastCountdownInt = HOLE_COUNTDOWN_SECONDS;
    }
    if (activeRemaining === 0) {
      this.finishHole();
    }
  };

  private finishHole(): void {
    const hole = this.currentHole;
    const capMs = Math.round(this.holeTimeMs);
    for (const b of this.balls) {
      if (!b.finished) {
        b.strokes = Math.min(MAX_STROKES_CAP, Math.max(b.strokes + 2, hole.par + 4));
        b.finished = true;
        b.finishTimeMs = capMs + 2000;
        b.totalTimeMs += b.finishTimeMs;
      }
      if (!this.scorecard[b.id]) this.scorecard[b.id] = [];
      // In Speed Golf Race, hazard penalties add +2000ms to finishTimeMs
      const speedAdjustedMs =
        this.settings.mode === 'Speed Golf Race'
          ? b.finishTimeMs + b.penalties * 2000
          : b.finishTimeMs;
      this.scorecard[b.id][this.holeIdx] = {
        strokes: b.strokes,
        penalties: b.penalties,
        timeMs: speedAdjustedMs,
        finished: true
      };
    }

    if (this.holeIdx + 1 >= this.playlist.length) {
      this.finalizeVictory();
    } else {
      this.phase = 'scorecard';
      this.phaseTimer = SCORECARD_AUTO_SECONDS;
    }
  }

  private finalizeVictory(): void {
    this.phase = 'victory';
    this.phaseTimer = 0;
    const selfBall = this.balls.find((b) => b.id === this.selfPlayerId);
    if (selfBall && this.basePlayers.filter((p) => !p.isBot).length === 1) {
      const entries = this.scorecard[this.selfPlayerId] ?? [];
      const totalStrokes = entries.reduce((acc, e) => acc + (e?.strokes ?? 0), 0);
      const totalTimeMs = entries.reduce((acc, e) => acc + (e?.timeMs ?? 0), 0);
      const totalPar = this.playlist.reduce((acc, h) => acc + h.par, 0);
      saveCourseBest(`${this.settings.course}::${this.settings.mode}`, totalStrokes, totalPar, totalTimeMs);
    }
    this.emit({ kind: 'banner', x: 640, y: 300, text: 'CHAMPIONSHIP COMPLETE!' });
  }

  /** Step simulation by fixed PHYSICS dt (1/60s). Returns snapshot when due (~30 Hz). */
  step(dt: number): HostSnapshotPacket | null {
    this.tick += 1;
    this.worldTime += dt;

    if (this.phase === 'intro') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'playing') {
      this.holeTimeMs += dt * 1000;

      // Record solo ghost trace for personal-best replay
      const selfBall = this.balls.find((b) => b.id === this.selfPlayerId);
      if (selfBall && !selfBall.finished && this.holeTimeMs - this.lastGhostSampleMs >= 45) {
        this.lastGhostSampleMs = this.holeTimeMs;
        this.soloGhostRecord.push({
          t: this.holeTimeMs,
          x: selfBall.x,
          y: selfBall.y,
          z: selfBall.z
        });
      }

      // Run AI golfer decisions
      const hole = this.currentHole;
      this.players.forEach((p, idx) => {
        if (!p.isBot) return;
        const botBall = this.balls.find((b) => b.id === p.id);
        if (!botBall || botBall.finished) return;
        const decision = this.ai.think(hole, botBall, this.balls, dt, idx);
        if (decision.usePowerUp) this.handlePowerUpInput(p.id);
        if (decision.putt) this.handlePuttInput(p.id, decision.putt.dx, decision.putt.dy, decision.putt.power);
      });

      // Step sub-stepped 2D physics
      stepPhysics({
        hole,
        balls: this.balls,
        orbs: this.orbs,
        glues: this.glues,
        collisionsEnabled: this.settings.collisions,
        powerupsEnabled: this.settings.powerups,
        dt,
        worldTime: this.worldTime,
        holeTimeMs: this.holeTimeMs,
        substeps: PHYSICS_SUBSTEPS,
        emit: this.emit,
        onBallSink: this.onBallSink
      });

      // Force stroke cap auto-finish so nobody stalls a lobby!
      for (const b of this.balls) {
        if (!b.finished && b.strokes >= MAX_STROKES_CAP && b.atRest) {
          b.finished = true;
          b.finishTimeMs = Math.round(this.holeTimeMs) + 1500;
          b.totalTimeMs += b.finishTimeMs;
          if (this.balls.every((x) => x.finished || Boolean(this.players.find((p) => p.id === x.id)?.disconnected))) {
            this.finishHole();
            break;
          } else if (!this.countdownActive) {
            this.countdownActive = true;
            this.countdownRemaining = HOLE_COUNTDOWN_SECONDS;
            this.lastCountdownInt = HOLE_COUNTDOWN_SECONDS;
          }
        }
      }

      // Hole countdown tick
      if (this.countdownActive && this.phase === 'playing') {
        this.countdownRemaining -= dt;
        const ceilSec = Math.max(0, Math.ceil(this.countdownRemaining));
        if (ceilSec <= 5 && ceilSec < this.lastCountdownInt && ceilSec > 0) {
          this.lastCountdownInt = ceilSec;
          this.emit({ kind: 'countdown', x: 640, y: 80, text: String(ceilSec) });
        }
        if (this.countdownRemaining <= 0) {
          this.countdownRemaining = 0;
          this.finishHole();
        }
      }
    } else if (this.phase === 'scorecard') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.advanceFromScorecard();
      }
    }

    this.snapshotAccum += dt;
    const snapInterval = 1 / SNAPSHOT_HZ;
    if (this.snapshotAccum >= snapInterval || this.pendingEvents.some((e) => e.kind === 'sink' || e.kind === 'hole_in_one')) {
      this.snapshotAccum = 0;
      return this.buildSnapshot();
    }
    return null;
  }

  buildSnapshot(): HostSnapshotPacket {
    const events = this.pendingEvents.splice(0, this.pendingEvents.length);
    const snapBalls: SnapshotBall[] = this.balls.map((b) => ({
      i: b.id,
      x: Math.round(b.x * 10) / 10,
      y: Math.round(b.y * 10) / 10,
      z: Math.round(b.z * 10) / 10,
      vx: Math.round(b.vx * 10) / 10,
      vy: Math.round(b.vy * 10) / 10,
      r: b.atRest ? 1 : 0,
      f: b.finished ? 1 : 0,
      s: b.strokes,
      p: b.penalties,
      ft: b.finishTimeMs,
      tt: b.totalTimeMs,
      hp: b.heldPowerUp,
      gt: Math.round(b.glueTimer * 10) / 10,
      ct: Math.round(b.cubeTimer * 10) / 10,
      ca: Math.round(b.cubeAngle * 100) / 100,
      mt: Math.round(b.magnetTimer * 10) / 10,
      cd: b.collisionsDealt,
      hh: b.hazardsHit,
      pu: b.powerUpsUsed,
      hi: b.holeInOnes,
      bb: b.birdiesOrBetter
    }));

    return {
      k: 'mg:snap',
      seq: ++this.snapSeq,
      tick: this.tick,
      phase: this.phase,
      phaseTimer: Math.round(this.phaseTimer * 10) / 10,
      holeIdx: this.holeIdx,
      holeId: this.currentHole.id,
      holeTimeMs: Math.round(this.holeTimeMs),
      countdownActive: this.countdownActive,
      countdownRemaining: Math.round(this.countdownRemaining * 10) / 10,
      settings: this.settings,
      players: this.players,
      balls: snapBalls,
      orbs: this.orbs.map((o) => ({ i: o.id, x: o.x, y: o.y, t: o.type, a: o.respawnTimer <= 0 ? 1 : 0 })),
      glues: this.glues.map((g) => ({ i: g.id, o: g.ownerId, x: g.x, y: g.y, r: g.r, l: Math.round(g.ttl * 10) / 10 })),
      scorecard: this.scorecard,
      playlistIds: this.playlist.map((h) => h.id),
      events
    };
  }
}

export const FIXED_DT = 1 / PHYSICS_HZ;

/** Client-side 2-snapshot interpolation buffer for silky 60-144 FPS LAN rendering. */
export class SnapshotInterpolator {
  private prev: { time: number; snap: HostSnapshotPacket } | null = null;
  private curr: { time: number; snap: HostSnapshotPacket } | null = null;
  private trails = new Map<string, { x: number; y: number; z: number }[]>();
  private lastHoleId = '';

  push(snap: HostSnapshotPacket): void {
    const now = performance.now();
    if (snap.holeId !== this.lastHoleId) {
      this.lastHoleId = snap.holeId;
      this.trails.clear();
      this.prev = { time: now, snap };
      this.curr = { time: now, snap };
      return;
    }
    this.prev = this.curr ?? { time: now, snap };
    this.curr = { time: now, snap };

    // Maintain smooth ribbon trails on clients
    for (const b of snap.balls) {
      let tr = this.trails.get(b.i);
      if (!tr) {
        tr = [];
        this.trails.set(b.i, tr);
      }
      const last = tr[tr.length - 1];
      if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 4.5 || Math.abs(b.z - last.z) > 3) {
        tr.push({ x: b.x, y: b.y, z: b.z });
        if (tr.length > 22) tr.shift();
      } else if (b.r === 1 && tr.length > 0) {
        tr.shift();
      }
    }
  }

  sample(): { snap: HostSnapshotPacket; balls: BallState[] } | null {
    if (!this.curr) return null;
    const p = this.prev ?? this.curr;
    const c = this.curr;
    const span = Math.max(16, c.time - p.time);
    const delayMs = 36;
    const renderTime = performance.now() - delayMs;
    const alpha = Math.max(0, Math.min(1.25, (renderTime - p.time) / span));

    const prevMap = new Map(p.snap.balls.map((b) => [b.i, b]));
    const balls: BallState[] = c.snap.balls.map((cb) => {
      const pb = prevMap.get(cb.i) ?? cb;
      const dist = Math.hypot(cb.x - pb.x, cb.y - pb.y);
      // Snap instantaneously on portal warp / hazard reset (>110px jump in 1 packet)
      const useT = dist > 110 ? 1 : Math.min(1, alpha);
      const x = pb.x + (cb.x - pb.x) * useT;
      const y = pb.y + (cb.y - pb.y) * useT;
      const z = pb.z + (cb.z - pb.z) * useT;
      return {
        id: cb.i,
        x,
        y,
        z,
        vx: cb.vx,
        vy: cb.vy,
        vz: 0,
        lastSafeX: cb.x,
        lastSafeY: cb.y,
        strokes: cb.s,
        penalties: cb.p,
        finished: cb.f === 1,
        finishTimeMs: cb.ft,
        heldPowerUp: cb.hp,
        glueTimer: cb.gt,
        cubeTimer: cb.ct,
        cubeAngle: cb.ca,
        magnetTimer: cb.mt,
        portalCooldown: 0,
        jumpCooldown: 0,
        trail: this.trails.get(cb.i) ?? [],
        atRest: cb.r === 1,
        restElapsed: 0,
        puttCooldown: 0,
        collisionsDealt: cb.cd,
        hazardsHit: cb.hh,
        powerUpsUsed: cb.pu,
        holeInOnes: cb.hi,
        birdiesOrBetter: cb.bb,
        totalTimeMs: cb.tt
      };
    });

    return { snap: c.snap, balls };
  }
}
