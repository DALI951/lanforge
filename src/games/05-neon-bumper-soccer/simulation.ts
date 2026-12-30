import type { LobbyPlayer } from '@shared/types';
import { computeBotInput } from './ai';
import {
  ballSpeedKmh,
  clamp,
  constrainCarToArena,
  lerpAngle,
  normalizeAngle,
  resolveCarBallCollision,
  resolveCarCarCollision,
  stepBallSubstep,
  type CollisionCallback
} from './physics';
import {
  BALL_ACCENTS,
  BALL_MAX_SPEED,
  BOOST_CAR_SPEED,
  BOOST_DRAIN_PER_SEC,
  BOOST_PASSIVE_REGEN,
  DASH_COOLDOWN,
  DASH_DURATION,
  DASH_IMPULSE,
  GOAL_CELEBRATION_SEC,
  KICKOFF_COUNTDOWN_SEC,
  MAX_CAR_SPEED,
  OVERTIME_BANNER_SEC,
  PHYSICS_SUBSTEPS,
  SIM_DT,
  SLOW_MO_SCALE,
  SUPERSONIC_BALL_SPEED,
  TEAM_CYAN,
  TEAM_VIOLET,
  computeArenaDims,
  createBoostPads,
  emptyStats,
  type ArenaDims,
  type BallScaleSetting,
  type BallState,
  type BoostPadDef,
  type BoostPadState,
  type CarState,
  type ClientInputState,
  type GoalBannerState,
  type HostSnapshotPacket,
  type MatchEvent,
  type MatchMode,
  type MatchPhase,
  type TeamSide
} from './types';

export interface SimConfig {
  mode: MatchMode;
  matchMinutes: number;
  ballSize: BallScaleSetting;
  infiniteBoost: boolean;
}

const VIRTUAL_BOT_NAMES = ['Nova-AI', 'Vex-AI', 'Echo-AI', 'Apex-AI'];

export function parseMatchMode(raw: string): MatchMode {
  if (raw === 'Multi-Ball Mayhem' || raw === 'Giant Ball' || raw === 'Golden Goal Overtime') {
    return raw;
  }
  return 'Standard Match';
}

export function parseSimConfig(
  modeRaw: string,
  settings: Record<string, string | number | boolean>
): SimConfig {
  const mode = parseMatchMode(modeRaw);
  const rawMin = Number(settings.matchMinutes ?? 4);
  const matchMinutes = clamp(Number.isFinite(rawMin) ? Math.round(rawMin) : 4, 2, 10);
  const rawSize = String(settings.ballSize ?? 'Standard');
  const ballSize: BallScaleSetting =
    rawSize === 'Small' || rawSize === 'Giant' ? rawSize : 'Standard';
  const infiniteBoost = Boolean(settings.infiniteBoost);
  return { mode, matchMinutes, ballSize, infiniteBoost };
}

function assignTeams(players: LobbyPlayer[]): { player: LobbyPlayer; team: TeamSide; virtual?: boolean }[] {
  const assigned: { player: LobbyPlayer; team: TeamSide; virtual?: boolean }[] = [];
  let countA = 0;
  let countB = 0;

  // First pass: respect explicit team picks
  for (const p of players) {
    if (p.team === 'A') {
      assigned.push({ player: p, team: 'A' });
      countA++;
    } else if (p.team === 'B') {
      assigned.push({ player: p, team: 'B' });
      countB++;
    }
  }

  // Second pass: auto-balance FFA picks (keep humans interleaved cleanly too)
  const ffa = players.filter((p) => p.team !== 'A' && p.team !== 'B');
  for (const p of ffa) {
    if (countA <= countB) {
      assigned.push({ player: p, team: 'A' });
      countA++;
    } else {
      assigned.push({ player: p, team: 'B' });
      countB++;
    }
  }

  // Guarantee at least 1 rival on each team for immediate 1-player solo fun!
  let vbIdx = 0;
  while (countB === 0 || (countA > 1 && countB < Math.min(2, countA) && players.every((p) => p.team !== 'B'))) {
    const name = VIRTUAL_BOT_NAMES[vbIdx % VIRTUAL_BOT_NAMES.length];
    assigned.push({
      player: {
        id: `stage-bot-b-${vbIdx}`,
        name,
        avatarColor: TEAM_VIOLET,
        avatarBadge: 'AI',
        isHost: false,
        isBot: true,
        ready: true,
        team: 'B',
        pingMs: 0,
        appVersion: '1.0.0',
        connectedAt: 0
      },
      team: 'B',
      virtual: true
    });
    countB++;
    vbIdx++;
  }
  if (countA === 0) {
    const name = VIRTUAL_BOT_NAMES[vbIdx % VIRTUAL_BOT_NAMES.length];
    assigned.push({
      player: {
        id: `stage-bot-a-${vbIdx}`,
        name,
        avatarColor: TEAM_CYAN,
        avatarBadge: 'AI',
        isHost: false,
        isBot: true,
        ready: true,
        team: 'A',
        pingMs: 0,
        appVersion: '1.0.0',
        connectedAt: 0
      },
      team: 'A',
      virtual: true
    });
  }

  return assigned;
}

export class SoccerSimulation {
  readonly config: SimConfig;
  readonly arena: ArenaDims;
  readonly pads: BoostPadDef[];
  padStates: BoostPadState[] = [];
  cars: CarState[] = [];
  balls: BallState[] = [];
  scores: [number, number] = [0, 0]; // [Cyan, Violet]
  phase: MatchPhase = 'countdown';
  matchTimer: number; // counts down in regulation, up in overtime
  isOvertime = false;
  countdownTimer = KICKOFF_COUNTDOWN_SEC;
  overtimeBannerTimer = 0;
  goalBanner: GoalBannerState | null = null;
  winner: TeamSide | 'draw' | null = null;
  tick = 0;
  simTime = 0;

  private eventSeq = 1;
  private pendingEvents: MatchEvent[] = [];
  private inputs = new Map<string, ClientInputState>();
  private queuedDashes = new Map<string, { aimActive: boolean; aimAngle: number }>();
  private lastCountdownInt = 4;
  private kickoffRushTimer = 0;
  private lastSaveTimeByPlayer = new Map<string, number>();
  private lastPostEventTime = 0;
  private lastWallEventTime = 0;

  private readonly cb: CollisionCallback;

  constructor(players: LobbyPlayer[], config: SimConfig) {
    this.config = config;
    const roster = assignTeams(players);
    this.arena = computeArenaDims(roster.length, config.mode, config.ballSize);
    this.pads = createBoostPads(this.arena);
    this.padStates = this.pads.map((p) => ({ id: p.id, cooldown: 0 }));

    this.isOvertime = config.mode === 'Golden Goal Overtime';
    this.matchTimer = this.isOvertime ? 0 : config.matchMinutes * 60;

    this.initCars(roster);
    this.resetKickoff(true);

    this.cb = {
      onWallHit: (x, y, speed, isBall) => {
        if (this.simTime - this.lastWallEventTime < 0.05) return;
        this.lastWallEventTime = this.simTime;
        this.emit('wall', x, y, clamp(speed / 650, 0.15, 1), undefined, undefined, isBall ? 1 : 0);
      },
      onPostHit: (x, y, speed) => {
        for (const b of this.balls) {
          if (Math.hypot(b.x - x, b.y - y) < b.radius + 36) {
            b.lastPostTime = this.simTime;
          }
        }
        if (this.simTime - this.lastPostEventTime < 0.08) return;
        this.lastPostEventTime = this.simTime;
        this.emit('post', x, y, clamp(speed / 580, 0.3, 1));
      },
      onKick: (car, ball, speed, isDashHit) => {
        this.handleBallTouch(car, ball, speed, isDashHit);
      },
      onBump: (carA, carB, speed) => {
        const mx = (carA.x + carB.x) * 0.5;
        const my = (carA.y + carB.y) * 0.5;
        this.emit('bump', mx, my, clamp(speed / 520, 0.2, 1));
      },
      onGoal: (ball, scoringTeam) => {
        this.handleGoal(ball, scoringTeam);
      }
    };
  }

  private initCars(roster: { player: LobbyPlayer; team: TeamSide }[]): void {
    this.cars = roster.map(({ player, team }) => ({
      id: player.id,
      name: player.name,
      badge: player.avatarBadge || player.name.slice(0, 2).toUpperCase(),
      color: player.avatarColor || (team === 'A' ? TEAM_CYAN : TEAM_VIOLET),
      team,
      isBot: player.isBot,
      isHost: player.isHost,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: team === 'A' ? 0 : Math.PI,
      omega: 0,
      boost: this.config.infiniteBoost ? 100 : 45,
      boosting: false,
      dashTimer: 0,
      dashCooldown: 0,
      dashSpinSign: 0,
      stunTimer: 0,
      steerX: 0,
      steerY: 0,
      role: 'striker',
      stats: emptyStats()
    }));

    // Assign 1 smart AI Goalie per team when team has >= 2 players
    (['A', 'B'] as TeamSide[]).forEach((side) => {
      const teamCars = this.cars.filter((c) => c.team === side);
      if (teamCars.length >= 2) {
        const bots = teamCars.filter((c) => c.isBot);
        if (bots.length > 0) {
          bots[bots.length - 1].role = 'goalie';
        }
      }
    });
  }

  private spawnBalls(): void {
    const cx = this.arena.width * 0.5;
    const cy = this.arena.height * 0.5;
    const count = this.arena.ballCount;
    this.balls = [];

    if (count === 1) {
      this.balls.push(this.createBall(0, cx, cy, BALL_ACCENTS[0]));
    } else if (count === 2) {
      const offset = 118;
      this.balls.push(this.createBall(0, cx, cy - offset, BALL_ACCENTS[0]));
      this.balls.push(this.createBall(1, cx, cy + offset, BALL_ACCENTS[2]));
    } else {
      const offset = 165;
      this.balls.push(this.createBall(0, cx, cy, BALL_ACCENTS[0]));
      this.balls.push(this.createBall(1, cx, cy - offset, BALL_ACCENTS[1]));
      this.balls.push(this.createBall(2, cx, cy + offset, BALL_ACCENTS[2]));
    }
  }

  private createBall(id: number, x: number, y: number, accent: string): BallState {
    return {
      id,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: this.arena.ballRadius,
      mass: this.arena.ballMass,
      angle: 0,
      spin: 0,
      lastTouch: null,
      prevTouch: null,
      accent,
      trail: [],
      superTimer: 0,
      lastPostTime: -10,
      shotCreditTime: -10,
      shotCreditId: null
    };
  }

  private refreshGoalieRoles(): void {
    for (const c of this.cars) c.role = 'striker';
    (['A', 'B'] as TeamSide[]).forEach((side) => {
      const teamCars = this.cars.filter((c) => c.team === side);
      if (teamCars.length >= 2) {
        const bots = teamCars.filter((c) => c.isBot);
        if (bots.length > 0) {
          bots[bots.length - 1].role = 'goalie';
        }
      }
    });
  }

  setCarTeam(carId: string, nextTeam: TeamSide): boolean {
    const car = this.cars.find((c) => c.id === carId);
    if (!car || car.team === nextTeam) return false;
    car.team = nextTeam;
    this.refreshGoalieRoles();
    this.resetKickoff(true);
    return true;
  }

  private positionCarsForKickoff(): void {
    const W = this.arena.width;
    const H = this.arena.height;
    const cy = H * 0.5;

    (['A', 'B'] as TeamSide[]).forEach((side) => {
      const isCyan = side === 'A';
      const dir = isCyan ? 1 : -1;
      const teamCars = this.cars.filter((c) => c.team === side);
      const goalies = teamCars.filter((c) => c.role === 'goalie');
      const strikers = teamCars.filter((c) => c.role !== 'goalie');

      // Goalies anchor near own goal crease
      goalies.forEach((car, idx) => {
        car.x = isCyan ? 128 : W - 128;
        car.y = cy + (idx - (goalies.length - 1) * 0.5) * 68;
        car.vx = 0;
        car.vy = 0;
        car.angle = isCyan ? 0 : Math.PI;
        car.omega = 0;
        car.boost = this.config.infiniteBoost ? 100 : 50;
        car.boosting = false;
        car.dashTimer = 0;
        car.dashCooldown = 0;
        car.stunTimer = 0;
      });

      // Strikers fan out cleanly across attacking formation (1..5 cars)
      strikers.forEach((car, idx) => {
        const n = strikers.length;
        let xOff = 240;
        let yOff = 0;

        if (n === 1) {
          xOff = 250;
          yOff = 0;
        } else if (n === 2) {
          xOff = 245;
          yOff = idx === 0 ? -115 : 115;
        } else if (n === 3) {
          xOff = idx === 1 ? 305 : 230;
          yOff = (idx - 1) * 140;
        } else {
          const row = Math.floor(idx / 2);
          const col = idx % 2;
          xOff = 230 + row * 125;
          yOff = (col === 0 ? -1 : 1) * (105 + row * 48);
        }

        car.x = clamp(isCyan ? W * 0.5 - xOff : W * 0.5 + xOff, 72, W - 72);
        car.y = clamp(cy + yOff, 92, H - 92);
        car.vx = 0;
        car.vy = 0;
        car.angle = Math.atan2(cy - car.y, (W * 0.5) - car.x);
        if (Math.abs(yOff) < 4) car.angle = dir > 0 ? 0 : Math.PI;
        car.omega = 0;
        car.boost = this.config.infiniteBoost ? 100 : 50;
        car.boosting = false;
        car.dashTimer = 0;
        car.dashCooldown = 0;
        car.stunTimer = 0;
      });
    });
  }

  resetKickoff(preserveScore = true): void {
    if (!preserveScore) {
      this.scores = [0, 0];
      this.isOvertime = this.config.mode === 'Golden Goal Overtime';
      this.matchTimer = this.isOvertime ? 0 : this.config.matchMinutes * 60;
      this.winner = null;
      this.cars.forEach((c) => {
        c.stats = emptyStats();
      });
    }
    this.padStates = this.pads.map((p) => ({ id: p.id, cooldown: 0 }));
    this.goalBanner = null;
    this.spawnBalls();
    this.positionCarsForKickoff();
    this.phase = 'countdown';
    this.countdownTimer = KICKOFF_COUNTDOWN_SEC;
    this.lastCountdownInt = 4;
    this.kickoffRushTimer = 2.0;
    this.queuedDashes.clear();
  }

  rematch(): void {
    this.resetKickoff(false);
  }

  setInput(playerId: string, input: ClientInputState): void {
    this.inputs.set(playerId, input);
    if (input.dash) {
      this.queuedDashes.set(playerId, {
        aimActive: input.dashAimActive,
        aimAngle: input.dashAimAngle
      });
    }
  }

  private emit(
    kind: MatchEvent['kind'],
    x: number,
    y: number,
    intensity: number,
    team?: TeamSide,
    actorId?: string,
    value?: number,
    text?: string
  ): void {
    this.pendingEvents.push({
      seq: this.eventSeq++,
      kind,
      x: Math.round(x),
      y: Math.round(y),
      intensity: Number(intensity.toFixed(2)),
      team,
      actorId,
      value,
      text
    });
    if (this.pendingEvents.length > 24) {
      const dropIdx = this.pendingEvents.findIndex(
        (e) => e.kind === 'wall' || e.kind === 'bump' || e.kind === 'dash'
      );
      if (dropIdx !== -1) this.pendingEvents.splice(dropIdx, 1);
      else this.pendingEvents.shift();
    }
  }

  private handleBallTouch(car: CarState, ball: BallState, speed: number, isDashHit: boolean): void {
    // Check if this touch is an Epic Save before updating lastTouch!
    const isCyan = car.team === 'A';
    const ownGoalX = isCyan ? 0 : this.arena.width;
    const distOwnGoal = Math.abs(ball.x - ownGoalX);
    if (
      this.phase === 'playing' &&
      distOwnGoal < this.arena.width * 0.24 &&
      ball.lastTouch &&
      ball.lastTouch.team !== car.team &&
      this.simTime - ball.shotCreditTime < 2.2
    ) {
      const lastSave = this.lastSaveTimeByPlayer.get(car.id) ?? -10;
      if (this.simTime - lastSave > 1.8) {
        car.stats.saves++;
        this.lastSaveTimeByPlayer.set(car.id, this.simTime);
        this.emit('save', ball.x, ball.y, 1, car.team, car.id, undefined, `${car.name} SAVE!`);
      }
    }

    // Update touch history (keeps distinct previous toucher for crisp assist credits)
    if (!ball.lastTouch || ball.lastTouch.playerId !== car.id) {
      ball.prevTouch = ball.lastTouch;
    }
    ball.lastTouch = {
      playerId: car.id,
      playerName: car.name,
      team: car.team,
      time: this.simTime
    };

    // Shot-on-target detection & top shot speed telemetry
    const kmh = ballSpeedKmh(ball);
    if (kmh > car.stats.topShotKmh) {
      car.stats.topShotKmh = kmh;
    }
    const dir = isCyan ? 1 : -1;
    const oppGoalX = isCyan ? this.arena.width : 0;
    const movingTowardOpp = ball.vx * dir > 320;
    if (movingTowardOpp && this.phase === 'playing') {
      const timeToGoal = Math.abs(oppGoalX - ball.x) / Math.max(1, Math.abs(ball.vx));
      if (timeToGoal < 2.1) {
        const predictedY = ball.y + ball.vy * timeToGoal;
        if (Math.abs(predictedY - this.arena.height * 0.5) < this.arena.goalHalfHeight * 1.15) {
          if (this.simTime - ball.shotCreditTime > 1.2 || ball.shotCreditId !== car.id) {
            car.stats.shots++;
            ball.shotCreditId = car.id;
            ball.shotCreditTime = this.simTime;
          }
        }
      }
    }

    this.emit(
      'kick',
      ball.x,
      ball.y,
      clamp(speed / 650, 0.25, 1.1),
      car.team,
      car.id,
      isDashHit ? 1 : 0
    );

    if (isDashHit && kmh >= 96 && this.phase === 'playing') {
      const label = Math.abs(ball.spin) >= 4.2 ? `${kmh} KM/H CURVE!` : `${kmh} KM/H ROCKET!`;
      this.emit('supersonic', ball.x, ball.y, clamp(kmh / 130, 0.7, 1.2), car.team, car.id, kmh, label);
    }
  }

  private handleGoal(ball: BallState, scoringTeam: TeamSide): void {
    if (this.phase !== 'playing') return;

    const kmh = ballSpeedKmh(ball);
    if (scoringTeam === 'A') this.scores[0]++;
    else this.scores[1]++;

    // Credit Scorer / Assister / Own Goal accurately
    let scorerName = scoringTeam === 'A' ? 'CYAN SQUAD' : 'VIOLET SQUAD';
    let scorerId = '';
    let assisterName: string | null = null;
    let ownGoal = false;

    const lt = ball.lastTouch;
    const pt = ball.prevTouch;
    if (lt) {
      if (lt.team === scoringTeam) {
        scorerName = lt.playerName;
        scorerId = lt.playerId;
        const sc = this.cars.find((c) => c.id === lt.playerId);
        if (sc) sc.stats.goals++;
        if (
          pt &&
          pt.team === scoringTeam &&
          pt.playerId !== lt.playerId &&
          this.simTime - pt.time < 7.5
        ) {
          assisterName = pt.playerName;
          const ac = this.cars.find((c) => c.id === pt.playerId);
          if (ac) ac.stats.assists++;
        }
      } else if (pt && pt.team === scoringTeam && this.simTime - pt.time < 5.5) {
        // Defender grazed opponent's shot -> credit attacker
        scorerName = pt.playerName;
        scorerId = pt.playerId;
        const sc = this.cars.find((c) => c.id === pt.playerId);
        if (sc) sc.stats.goals++;
      } else {
        ownGoal = true;
        scorerName = lt.playerName;
        scorerId = lt.playerId;
        const og = this.cars.find((c) => c.id === lt.playerId);
        if (og) og.stats.ownGoals++;
      }
    }

    // Shockwave explosion blasting nearby cars backward radially!
    for (const car of this.cars) {
      const dx = car.x - ball.x;
      const dy = car.y - ball.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      const falloff = clamp(1.25 - dist / 680, 0.32, 1.0);
      const blastSpeed = 880 * falloff;
      car.vx += nx * blastSpeed;
      car.vy += ny * blastSpeed;
      car.omega = (Math.random() - 0.5) * 14 * falloff;
      car.stunTimer = GOAL_CELEBRATION_SEC;
    }

    const scorerObj = scorerId ? this.cars.find((c) => c.id === scorerId) : null;
    const isBarDown = this.simTime - ball.lastPostTime < 0.95;
    let tag = 'SHOCKWAVE STRIKE';
    if (this.isOvertime) tag = 'GOLDEN GOAL WINNER';
    else if (ownGoal) tag = 'OWN GOAL DEFLECTION';
    else if (scorerObj && scorerObj.stats.goals === 3) tag = 'HAT-TRICK HERO';
    else if (isBarDown) tag = 'BAR-DOWN SCREAMER';
    else if (kmh >= 105) tag = 'SUPERSONIC ROCKET';
    else if (Math.abs(ball.spin) >= 4.0) tag = 'CURVED BENDER';

    // Slow-mo celebratory explosion banner (2.2s)
    this.phase = 'goal';
    this.goalBanner = {
      team: scoringTeam,
      scorerName,
      scorerId,
      assisterName,
      ownGoal,
      speedKmh: kmh,
      tag,
      x: ball.x,
      y: ball.y,
      timer: GOAL_CELEBRATION_SEC,
      maxTimer: GOAL_CELEBRATION_SEC
    };

    this.emit('goal', ball.x, ball.y, 1, scoringTeam, scorerId, kmh, scorerName);
  }

  /**
   * Advance the authoritative simulation by one fixed 60Hz tick (with 2 physics substeps).
   */
  step(): void {
    this.tick++;
    const rawDt = SIM_DT;
    this.simTime += rawDt;

    if (this.phase === 'finished') {
      return;
    }

    if (this.phase === 'countdown') {
      this.countdownTimer -= rawDt;
      const digit = Math.ceil(this.countdownTimer);
      if (digit < this.lastCountdownInt && digit >= 1 && digit <= 3) {
        this.lastCountdownInt = digit;
        this.emit('countdown', this.arena.width * 0.5, this.arena.height * 0.5, 0.8, undefined, undefined, digit);
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'playing';
        this.countdownTimer = 0;
        this.emit('go', this.arena.width * 0.5, this.arena.height * 0.5, 1, undefined, undefined, 0);
      }
      return;
    }

    if (this.phase === 'overtime') {
      this.overtimeBannerTimer -= rawDt;
      if (this.overtimeBannerTimer <= 0) {
        this.resetKickoff(true);
      }
      return;
    }

    const isSlowMo = this.phase === 'goal';
    const dt = isSlowMo ? rawDt * SLOW_MO_SCALE : rawDt;

    if (this.phase === 'goal' && this.goalBanner) {
      this.goalBanner.timer -= rawDt;
      if (this.goalBanner.timer <= 0) {
        if (this.isOvertime) {
          this.phase = 'finished';
          this.winner = this.scores[0] > this.scores[1] ? 'A' : this.scores[1] > this.scores[0] ? 'B' : 'draw';
          this.goalBanner = null;
          this.emit('matchEnd', this.arena.width * 0.5, this.arena.height * 0.5, 1, this.winner === 'draw' ? undefined : this.winner);
          return;
        }
        this.resetKickoff(true);
        return;
      }
    }

    if (this.phase === 'playing') {
      if (this.kickoffRushTimer > 0) this.kickoffRushTimer = Math.max(0, this.kickoffRushTimer - rawDt);
      if (this.isOvertime) {
        this.matchTimer += rawDt;
      } else {
        this.matchTimer = Math.max(0, this.matchTimer - rawDt);
        if (this.matchTimer <= 0) {
          if (this.scores[0] === this.scores[1]) {
            this.isOvertime = true;
            this.matchTimer = 0;
            this.phase = 'overtime';
            this.overtimeBannerTimer = OVERTIME_BANNER_SEC;
            this.emit('overtime', this.arena.width * 0.5, this.arena.height * 0.5, 1);
            return;
          }
          this.phase = 'finished';
          this.winner = this.scores[0] > this.scores[1] ? 'A' : 'B';
          this.emit('matchEnd', this.arena.width * 0.5, this.arena.height * 0.5, 1, this.winner);
          return;
        }
      }
    }

    // Update boost pad cooldowns
    if (!isSlowMo) {
      for (const ps of this.padStates) {
        if (ps.cooldown > 0) ps.cooldown = Math.max(0, ps.cooldown - dt);
      }
    }

    // Drive car steering/boost/dash controls (skipped while stunned in goal shockwave)
    const isKickoffRush = this.kickoffRushTimer > 0;
    for (const car of this.cars) {
      if (car.dashTimer > 0) car.dashTimer = Math.max(0, car.dashTimer - dt);
      if (car.dashCooldown > 0) car.dashCooldown = Math.max(0, car.dashCooldown - dt);
      if (car.stunTimer > 0) {
        car.stunTimer = Math.max(0, car.stunTimer - rawDt);
        car.boosting = false;
        car.angle += car.omega * dt;
        car.omega *= Math.exp(-3.2 * dt);
        continue;
      }

      const inp = car.isBot
        ? computeBotInput(car, this.cars, this.balls, this.pads, this.padStates, this.arena, this.config.infiniteBoost, isKickoffRush)
        : this.inputs.get(car.id) ?? {
            mx: 0,
            my: 0,
            boost: false,
            dash: false,
            dashAimActive: false,
            dashAimAngle: car.angle,
            seq: 0
          };

      const queuedDash = !car.isBot ? this.queuedDashes.get(car.id) : null;
      if (queuedDash) this.queuedDashes.delete(car.id);

      const mag = Math.hypot(inp.mx, inp.my);
      const mx = mag > 1 ? inp.mx / mag : inp.mx;
      const my = mag > 1 ? inp.my / mag : inp.my;
      car.steerX = mx;
      car.steerY = my;

      // Trigger Power-Dash Strike!
      const triggerDash = Boolean(queuedDash || inp.dash);
      if (triggerDash && car.dashCooldown <= 0) {
        let dashAngle = car.angle;
        if (queuedDash?.aimActive) {
          dashAngle = queuedDash.aimAngle;
        } else if (inp.dashAimActive) {
          dashAngle = inp.dashAimAngle;
        } else if (mag > 0.2) {
          dashAngle = Math.atan2(my, mx);
        }

        // Determine curve spin sign from steering deflection relative to dashAngle
        const turnDelta = mag > 0.2 ? normalizeAngle(Math.atan2(my, mx) - car.angle) : 0;
        car.dashSpinSign = Math.abs(turnDelta) > 0.16 ? (turnDelta > 0 ? 1 : -1) : 0;
        car.angle = lerpAngle(car.angle, dashAngle, 0.85);
        car.vx += Math.cos(dashAngle) * DASH_IMPULSE;
        car.vy += Math.sin(dashAngle) * DASH_IMPULSE;
        car.dashTimer = DASH_DURATION;
        car.dashCooldown = DASH_COOLDOWN;
        car.stats.dashes++;
        this.emit('dash', car.x, car.y, 0.85, car.team, car.id);
      }

      // Snappy directional arcade heading
      if (mag > 0.12) {
        const targetAngle = Math.atan2(my, mx);
        const turnRate = car.dashTimer > 0 ? 10 : 14.5;
        car.angle = lerpAngle(car.angle, targetAngle, 1 - Math.exp(-turnRate * dt));
      }

      // Turbo Boost handling
      const wantsBoost = inp.boost && (this.config.infiniteBoost || car.boost > 1);
      car.boosting = wantsBoost;
      if (wantsBoost) {
        if (!this.config.infiniteBoost) {
          car.boost = Math.max(0, car.boost - BOOST_DRAIN_PER_SEC * dt);
        } else {
          car.boost = 100;
        }
        const bx = mag > 0.15 ? mx : Math.cos(car.angle);
        const by = mag > 0.15 ? my : Math.sin(car.angle);
        car.vx += bx * 1650 * dt;
        car.vy += by * 1650 * dt;
      } else {
        // Gentle passive trickle refill + normal thrust acceleration
        car.boost = this.config.infiniteBoost
          ? 100
          : Math.min(100, car.boost + BOOST_PASSIVE_REGEN * dt);
        car.vx += mx * 1160 * dt;
        car.vy += my * 1160 * dt;
      }

      // Smooth arcade grip damping (slight drift feel, zero sluggishness)
      const damping = mag > 0.12 || wantsBoost ? Math.exp(-2.45 * dt) : Math.exp(-4.2 * dt);
      car.vx *= damping;
      car.vy *= damping;

      const cap = car.dashTimer > 0 ? BOOST_CAR_SPEED + 220 : wantsBoost ? BOOST_CAR_SPEED : MAX_CAR_SPEED;
      const spd = Math.hypot(car.vx, car.vy);
      if (spd > cap) {
        const k = cap / spd;
        car.vx *= k;
        car.vy *= k;
      }
    }

    // 2 Physics substeps per 60Hz tick (=120Hz effective collision resolution!)
    const subDt = dt / PHYSICS_SUBSTEPS;
    const detectGoals = this.phase === 'playing';
    let goalTriggered = false;

    for (let s = 0; s < PHYSICS_SUBSTEPS; s++) {
      // Move cars
      for (const car of this.cars) {
        car.x += car.vx * subDt;
        car.y += car.vy * subDt;
        if (this.phase === 'goal') {
          car.vx *= Math.exp(-1.5 * subDt);
          car.vy *= Math.exp(-1.5 * subDt);
        }
        constrainCarToArena(car, this.arena, this.cb);
      }

      // Car vs Car elastic bumper collisions
      for (let i = 0; i < this.cars.length; i++) {
        for (let j = i + 1; j < this.cars.length; j++) {
          resolveCarCarCollision(this.cars[i], this.cars[j], this.arena, this.cb);
        }
      }

      // Car vs Ball elastic capsule-circle kicks (alternating order per substep for 100% fair 50/50 kickoff pinches!)
      const carCount = this.cars.length;
      for (let k = 0; k < carCount; k++) {
        const car = this.cars[s % 2 === 0 ? k : carCount - 1 - k];
        for (const ball of this.balls) {
          resolveCarBallCollision(car, ball, this.arena, this.cb);
        }
      }

      // Ball vs Ball collisions (for Multi-Ball Mayhem!)
      for (let i = 0; i < this.balls.length; i++) {
        for (let j = i + 1; j < this.balls.length; j++) {
          const a = this.balls[i];
          const b = this.balls[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minD = a.radius + b.radius;
          const dSq = dx * dx + dy * dy;
          if (dSq < minD * minD && dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const nx = dx / d;
            const ny = dy / d;
            const pen = (minD - d) * 0.5;
            a.x -= nx * pen;
            a.y -= ny * pen;
            b.x += nx * pen;
            b.y += ny * pen;
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const vn = rvx * nx + rvy * ny;
            if (vn < 0) {
              const imp = -0.94 * vn;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
              const spdA = Math.hypot(a.vx, a.vy);
              if (spdA > BALL_MAX_SPEED) {
                a.vx = (a.vx / spdA) * BALL_MAX_SPEED;
                a.vy = (a.vy / spdA) * BALL_MAX_SPEED;
              }
              const spdB = Math.hypot(b.vx, b.vy);
              if (spdB > BALL_MAX_SPEED) {
                b.vx = (b.vx / spdB) * BALL_MAX_SPEED;
                b.vy = (b.vy / spdB) * BALL_MAX_SPEED;
              }
            }
          }
        }
      }

      // Move balls + goal line checks
      for (const ball of this.balls) {
        if (stepBallSubstep(ball, subDt, this.arena, detectGoals && !goalTriggered, this.cb)) {
          goalTriggered = true;
        }
      }

      if (goalTriggered) break;
    }

    // Boost pad pickups (only while playing and not infinite boost)
    if (this.phase === 'playing' && !this.config.infiniteBoost) {
      for (const pad of this.pads) {
        const ps = this.padStates[pad.id];
        if (ps.cooldown > 0) continue;
        for (const car of this.cars) {
          if (car.boost >= 99) continue;
          const d = Math.hypot(car.x - pad.x, car.y - pad.y);
          if (d < pad.radius + this.arena.carRadius * 0.9) {
            car.boost = Math.min(100, car.boost + pad.amount);
            ps.cooldown = pad.respawnTime;
            this.emit('pad', pad.x, pad.y, 0.7, car.team, car.id, pad.id);
            break;
          }
        }
      }
    }

    // Supersonic timer tracking for visual comet feedback
    for (const ball of this.balls) {
      const spd = Math.hypot(ball.vx, ball.vy);
      if (spd >= SUPERSONIC_BALL_SPEED) {
        ball.superTimer = 0.25;
      } else if (ball.superTimer > 0) {
        ball.superTimer = Math.max(0, ball.superTimer - dt);
      }
    }
  }

  buildSnapshot(flushEvents = true): HostSnapshotPacket {
    const events = this.pendingEvents;
    if (flushEvents) {
      this.pendingEvents = [];
    }
    return {
      t: 'soccer:snap',
      tk: this.tick,
      ts: Date.now(),
      ph: this.phase,
      md: this.config.mode,
      ar: [
        this.arena.width,
        this.arena.height,
        this.arena.cornerRadius,
        this.arena.goalHalfHeight,
        this.arena.goalDepth,
        this.arena.postRadius
      ],
      sc: [this.scores[0], this.scores[1]],
      tm: Number(this.matchTimer.toFixed(1)),
      ot: this.isOvertime ? 1 : 0,
      cd: Number(this.countdownTimer.toFixed(2)),
      ib: this.config.infiniteBoost ? 1 : 0,
      pd: this.padStates.map((p) => Number(p.cooldown.toFixed(1))),
      cs: this.cars.map((c) => ({
        i: c.id,
        n: c.name,
        bg: c.badge,
        cl: c.color,
        tm: c.team === 'A' ? 0 : 1,
        bt: c.isBot ? 1 : 0,
        hs: c.isHost ? 1 : 0,
        x: Math.round(c.x * 10) / 10,
        y: Math.round(c.y * 10) / 10,
        vx: Math.round(c.vx),
        vy: Math.round(c.vy),
        a: Number(c.angle.toFixed(3)),
        bo: Math.round(c.boost),
        bu: c.boosting ? 1 : 0,
        dt: Number(c.dashTimer.toFixed(2)),
        dc: Number(c.dashCooldown.toFixed(2)),
        rl: c.role === 'goalie' ? 1 : 0,
        st: [
          c.stats.goals,
          c.stats.ownGoals,
          c.stats.assists,
          c.stats.saves,
          c.stats.shots,
          c.stats.dashes,
          c.stats.topShotKmh
        ]
      })),
      bs: this.balls.map((b) => ({
        i: b.id,
        x: Math.round(b.x * 10) / 10,
        y: Math.round(b.y * 10) / 10,
        vx: Math.round(b.vx),
        vy: Math.round(b.vy),
        r: b.radius,
        a: Number(b.angle.toFixed(3)),
        sp: Number(b.spin.toFixed(2)),
        ac: b.accent,
        lc: b.lastTouch ? (b.lastTouch.team === 'A' ? 0 : 1) : 2
      })),
      gb: this.goalBanner
        ? {
            tm: this.goalBanner.team === 'A' ? 0 : 1,
            sn: this.goalBanner.scorerName,
            si: this.goalBanner.scorerId,
            an: this.goalBanner.assisterName,
            og: this.goalBanner.ownGoal ? 1 : 0,
            km: this.goalBanner.speedKmh,
            tg: this.goalBanner.tag,
            x: Math.round(this.goalBanner.x),
            y: Math.round(this.goalBanner.y),
            tr: Number(this.goalBanner.timer.toFixed(2)),
            mt: this.goalBanner.maxTimer
          }
        : null,
      ev: events,
      wn: this.winner === 'A' ? 0 : this.winner === 'B' ? 1 : 2
    };
  }
}

/**
 * Smooth client-side snapshot interpolator (buffer last 2 host snapshots, ~45ms interp delay).
 */
export interface InterpolatedView {
  snap: HostSnapshotPacket;
  cars: {
    id: string;
    name: string;
    badge: string;
    color: string;
    team: TeamSide;
    isBot: boolean;
    isHost: boolean;
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    boost: number;
    boosting: boolean;
    dashTimer: number;
    dashCooldown: number;
    role: 'goalie' | 'striker';
    stats: [number, number, number, number, number, number, number];
  }[];
  balls: {
    id: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    angle: number;
    spin: number;
    accent: string;
    lastTeam: TeamSide | null;
  }[];
}

export function interpolateSnapshots(
  prev: HostSnapshotPacket | null,
  curr: HostSnapshotPacket,
  alpha: number
): InterpolatedView {
  const k = clamp(alpha, 0, 1.15);
  const prevCars = new Map(prev ? prev.cs.map((c) => [c.i, c]) : []);
  const prevBalls = new Map(prev ? prev.bs.map((b) => [b.i, b]) : []);

  const cars = curr.cs.map((c) => {
    const p = prevCars.get(c.i);
    if (!p || Math.hypot(c.x - p.x, c.y - p.y) > 260) {
      return {
        id: c.i,
        name: c.n,
        badge: c.bg,
        color: c.cl,
        team: (c.tm === 0 ? 'A' : 'B') as TeamSide,
        isBot: c.bt === 1,
        isHost: c.hs === 1,
        x: c.x,
        y: c.y,
        vx: c.vx,
        vy: c.vy,
        angle: c.a,
        boost: c.bo,
        boosting: c.bu === 1,
        dashTimer: c.dt,
        dashCooldown: c.dc,
        role: (c.rl === 1 ? 'goalie' : 'striker') as 'goalie' | 'striker',
        stats: c.st
      };
    }
    return {
      id: c.i,
      name: c.n,
      badge: c.bg,
      color: c.cl,
      team: (c.tm === 0 ? 'A' : 'B') as TeamSide,
      isBot: c.bt === 1,
      isHost: c.hs === 1,
      x: p.x + (c.x - p.x) * k,
      y: p.y + (c.y - p.y) * k,
      vx: c.vx,
      vy: c.vy,
      angle: lerpAngle(p.a, c.a, k),
      boost: c.bo,
      boosting: c.bu === 1,
      dashTimer: c.dt,
      dashCooldown: c.dc,
      role: (c.rl === 1 ? 'goalie' : 'striker') as 'goalie' | 'striker',
      stats: c.st
    };
  });

  const balls = curr.bs.map((b) => {
    const p = prevBalls.get(b.i);
    if (!p || Math.hypot(b.x - p.x, b.y - p.y) > 320) {
      return {
        id: b.i,
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        radius: b.r,
        angle: b.a,
        spin: b.sp,
        accent: b.ac,
        lastTeam: (b.lc === 0 ? 'A' : b.lc === 1 ? 'B' : null) as TeamSide | null
      };
    }
    return {
      id: b.i,
      x: p.x + (b.x - p.x) * k,
      y: p.y + (b.y - p.y) * k,
      vx: b.vx,
      vy: b.vy,
      radius: b.r,
      angle: p.a + (b.a - p.a) * k,
      spin: b.sp,
      accent: b.ac,
      lastTeam: (b.lc === 0 ? 'A' : b.lc === 1 ? 'B' : null) as TeamSide | null
    };
  });

  return { snap: curr, cars, balls };
}
