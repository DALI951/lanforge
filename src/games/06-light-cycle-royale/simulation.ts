import type { LobbyPlayer } from '@shared/types';
import { computeBotDecision } from './ai';
import {
  checkRibbonCollision,
  findSlipstreamWall,
  pointOverlapsRibbon,
  trimRibbonToLength
} from './geometry';
import {
  AI_NAMES,
  DIR_DX,
  DIR_DY,
  assignColorsAndTeams,
  buildPerimeterSpawns,
  clamp,
  getArenaSize,
  oppositeDir,
  r2,
  resolveSettings,
  type CompactCycleTuple,
  type CycleState,
  type DeltaVertexTuple,
  type Dir,
  type EnergyOrb,
  type HostDeltaPacket,
  type HostSnapshotPacket,
  type PlayerInputState,
  type ResolvedSettings,
  type SerializedCycleMeta,
  type SimulationState,
  type WorldEventPacket
} from './types';

export const FIXED_DT = 1 / 60;
const COUNTDOWN_SEC = 1.35;
const ENDLESS_START_TAIL = 18;
const ENDLESS_ORB_GROW = 10;

function expandRosterWithAutoBots(
  players: LobbyPlayer[],
  requestedAutoBots: number | null
): { roster: LobbyPlayer[]; autoBotCount: number } {
  // Respect lobby roster when 2+ entries exist, unless host explicitly chose auto-bots in solo
  const humanOrLobbyBots = players.slice(0, 10);
  if (humanOrLobbyBots.length >= 2) {
    return { roster: humanOrLobbyBots, autoBotCount: 0 };
  }

  const count = clamp(requestedAutoBots === null ? 3 : requestedAutoBots, 0, 9);
  if (count === 0) {
    return { roster: humanOrLobbyBots, autoBotCount: 0 };
  }

  const roster = [...humanOrLobbyBots];
  for (let i = 0; i < count; i++) {
    roster.push({
      id: `lcr-ai-${i}`,
      name: AI_NAMES[i % AI_NAMES.length],
      avatarColor: '#22D3EE',
      avatarBadge: 'AI',
      isHost: false,
      isBot: true,
      ready: true,
      team: i % 2 === 0 ? 'B' : 'A',
      pingMs: 0,
      appVersion: '1.0.0',
      connectedAt: 0
    });
  }
  return { roster, autoBotCount: count };
}

function createCycleEntity(
  idx: number,
  player: LobbyPlayer,
  color: string,
  colorDim: string,
  team: 'A' | 'B' | 'FFA',
  spawn: { x: number; y: number; dir: Dir },
  settings: ResolvedSettings,
  prev?: CycleState
): CycleState {
  return {
    idx,
    id: player.id,
    name: player.name,
    color,
    colorDim,
    avatarBadge: player.avatarBadge || player.name.slice(0, 2).toUpperCase(),
    isBot: player.isBot,
    team,
    x: spawn.x,
    y: spawn.y,
    dir: spawn.dir,
    turnQueue: [],
    nextCommitX: spawn.x + DIR_DX[spawn.dir],
    nextCommitY: spawn.y + DIR_DY[spawn.dir],
    alive: true,
    boosting: false,
    energy: 100,
    slipActive: false,
    slipWallX: spawn.x,
    slipWallY: spawn.y,
    slipTime: prev?.slipTime ?? 0,
    jumpTimer: 0,
    jumpCooldown: 0,
    jumpsLeft: settings.initialJumpCharges,
    jumpExtended: false,
    jumpStartX: spawn.x,
    jumpStartY: spawn.y,
    jumpUsedCount: prev?.jumpUsedCount ?? 0,
    maxTail: settings.mode === 'Endless Tail' ? ENDLESS_START_TAIL : Infinity,
    orbsCollected: prev?.orbsCollected ?? 0,
    orbProgressToJump: 0,
    vertices: [{ vIdx: 0, x: spawn.x, y: spawn.y }],
    nextVIdx: 1,
    deadFadeTimer: 0,
    roundsWon: prev?.roundsWon ?? 0,
    kills: prev?.kills ?? 0,
    deaths: prev?.deaths ?? 0,
    matchScore: prev?.matchScore ?? 0,
    lastKillerIdx: -1,
    deathReason: null,
    spawnX: spawn.x,
    spawnY: spawn.y,
    spawnDir: spawn.dir,
    lastTurnAt: 0,
    killFlashTimer: 0,
    landingPulse: 0
  };
}

export class LightCycleSimulation {
  state: SimulationState;
  private inputs = new Map<string, PlayerInputState>();
  private lastAppliedDirSeq = new Map<string, number>();
  private lastAppliedJumpSeq = new Map<string, number>();
  private disconnectedIds = new Set<string>();
  private botThinkTimers: number[] = [];
  private sentVertexCursor: number[] = [];
  private snapSeq = 0;
  private orbsDirty = true;
  private pendingDeltaEvents: WorldEventPacket[] = [];
  private humanElimTimer = 0;
  private basePlayers: LobbyPlayer[];
  private modeRaw: string;
  private rawSettings: Record<string, string | number | boolean>;
  private requestedAutoBots: number | null;

  constructor(
    players: LobbyPlayer[],
    modeRaw: string,
    rawSettings: Record<string, string | number | boolean>,
    requestedAutoBots: number | null = null
  ) {
    this.basePlayers = [...players];
    this.disconnectedIds = new Set(players.filter((p) => p.disconnected).map((p) => p.id));
    this.modeRaw = modeRaw;
    this.rawSettings = { ...rawSettings };
    this.requestedAutoBots = requestedAutoBots;
    this.state = this.buildFreshMatch();
  }

  private buildFreshMatch(): SimulationState {
    const settings = resolveSettings(this.modeRaw, this.rawSettings);
    const { roster, autoBotCount } = expandRosterWithAutoBots(
      this.basePlayers,
      this.requestedAutoBots
    );
    const { arenaW, arenaH } = getArenaSize(roster.length);
    const spawns = buildPerimeterSpawns(roster.length, arenaW, arenaH);
    const assigned = assignColorsAndTeams(roster, settings.mode);

    const cycles: CycleState[] = assigned.map((entry, idx) =>
      createCycleEntity(idx, entry.player, entry.color, entry.colorDim, entry.team, spawns[idx], settings)
    );

    this.botThinkTimers = cycles.map((_, i) => (i % 3) * 0.015);
    this.sentVertexCursor = cycles.map(() => 0);
    this.lastAppliedDirSeq.clear();
    this.lastAppliedJumpSeq.clear();
    this.orbsDirty = true;
    this.pendingDeltaEvents = [];
    this.humanElimTimer = 0;
    this.snapSeq++;

    const state: SimulationState = {
      arenaW,
      arenaH,
      tick: 0,
      roundNumber: 1,
      roundElapsed: 0,
      matchElapsed: 0,
      phase: 'countdown',
      phaseTimer: COUNTDOWN_SEC,
      phaseDuration: COUNTDOWN_SEC,
      settings,
      cycles,
      orbs: [],
      nextOrbId: 1,
      teamScores: { A: 0, B: 0 },
      lastRoundWinnerIdx: null,
      lastRoundWinnerTeam: null,
      lastRoundDraw: false,
      matchWinnerIdx: null,
      matchWinnerTeam: null,
      autoBotCount,
      pendingEvents: []
    };

    if (settings.mode === 'Endless Tail') {
      this.populateOrbs(state);
    }
    return state;
  }

  resetMatch(
    players?: LobbyPlayer[],
    modeRaw?: string,
    rawSettings?: Record<string, string | number | boolean>,
    requestedAutoBots?: number | null
  ): void {
    if (players) {
      this.basePlayers = [...players];
      this.disconnectedIds = new Set(players.filter((p) => p.disconnected).map((p) => p.id));
    }
    if (modeRaw !== undefined) this.modeRaw = modeRaw;
    if (rawSettings !== undefined) this.rawSettings = { ...rawSettings };
    if (requestedAutoBots !== undefined) this.requestedAutoBots = requestedAutoBots;
    this.state = this.buildFreshMatch();
  }

  updateRosterPlayers(players: LobbyPlayer[]): void {
    // Merge incoming players while NEVER removing existing match participants so startNextRound preserves all scores/wins/stats
    const incomingById = new Map(players.map((p) => [p.id, p]));
    const merged: LobbyPlayer[] = [];
    const seen = new Set<string>();

    for (const existing of this.basePlayers) {
      seen.add(existing.id);
      const inc = incomingById.get(existing.id);
      const wasDisc = this.disconnectedIds.has(existing.id) || Boolean(existing.disconnected);
      if (inc) {
        const nowDisc = Boolean(inc.disconnected);
        if (nowDisc) {
          this.disconnectedIds.add(existing.id);
          this.inputs.delete(existing.id);
          this.lastAppliedDirSeq.set(existing.id, 0);
          this.lastAppliedJumpSeq.set(existing.id, 0);
        } else {
          this.disconnectedIds.delete(existing.id);
          if (wasDisc) {
            // Rejoined! Reset sequence trackers so client's restarted dirSeq/jumpSeq (0 -> 1) work cleanly
            this.inputs.delete(existing.id);
            this.lastAppliedDirSeq.set(existing.id, 0);
            this.lastAppliedJumpSeq.set(existing.id, 0);
          }
        }
        merged.push({ ...existing, ...inc, disconnected: nowDisc });
      } else {
        this.disconnectedIds.add(existing.id);
        this.inputs.delete(existing.id);
        this.lastAppliedDirSeq.set(existing.id, 0);
        this.lastAppliedJumpSeq.set(existing.id, 0);
        merged.push({ ...existing, disconnected: true });
      }
    }

    for (const inc of players) {
      if (!seen.has(inc.id)) {
        seen.add(inc.id);
        if (inc.disconnected) this.disconnectedIds.add(inc.id);
        else this.disconnectedIds.delete(inc.id);
        merged.push({ ...inc, disconnected: Boolean(inc.disconnected) });
      }
    }

    this.basePlayers = merged;
  }

  startNextRound(): void {
    const s = this.state;
    const { roster, autoBotCount } = expandRosterWithAutoBots(
      this.basePlayers,
      this.requestedAutoBots
    );
    const { arenaW, arenaH } = getArenaSize(roster.length);
    const spawns = buildPerimeterSpawns(roster.length, arenaW, arenaH);
    const assigned = assignColorsAndTeams(roster, s.settings.mode);
    const prevById = new Map(s.cycles.map((c) => [c.id, c]));

    s.arenaW = arenaW;
    s.arenaH = arenaH;
    s.autoBotCount = autoBotCount;
    s.roundNumber += 1;
    s.roundElapsed = 0;
    s.phase = 'countdown';
    s.phaseTimer = COUNTDOWN_SEC;
    s.phaseDuration = COUNTDOWN_SEC;
    s.lastRoundWinnerIdx = null;
    s.lastRoundWinnerTeam = null;
    s.lastRoundDraw = false;
    s.orbs = [];
    s.pendingEvents = [];

    s.cycles = assigned.map((entry, idx) =>
      createCycleEntity(
        idx,
        entry.player,
        entry.color,
        entry.colorDim,
        entry.team,
        spawns[idx],
        s.settings,
        prevById.get(entry.player.id)
      )
    );

    this.botThinkTimers = s.cycles.map((_, i) => (i % 3) * 0.015);
    this.sentVertexCursor = s.cycles.map(() => 0);
    // Seed seq baselines from latest known inputs so stale turns/jumps from the prior round never fire on round start
    this.lastAppliedDirSeq.clear();
    this.lastAppliedJumpSeq.clear();
    for (const c of s.cycles) {
      const existing = this.inputs.get(c.id);
      if (existing) {
        this.lastAppliedDirSeq.set(c.id, existing.dirSeq);
        this.lastAppliedJumpSeq.set(c.id, existing.jumpSeq);
      }
    }
    this.orbsDirty = true;
    this.pendingDeltaEvents = [];
    this.humanElimTimer = 0;
    this.snapSeq++;

    if (s.settings.mode === 'Endless Tail') {
      this.populateOrbs(s);
    }
  }

  setPlayerInput(playerId: string, input: PlayerInputState): void {
    this.inputs.set(playerId, { ...input });
  }

  /**
   * Queues a crisp 90-degree turn with 2-slot buffering so rapid U-turns
   * (e.g., RIGHT -> UP -> LEFT within 40ms) execute cleanly with zero self-collision.
   */
  private queueTurn(cycle: CycleState, reqDir: Dir): void {
    const refDir =
      cycle.turnQueue.length > 0 ? cycle.turnQueue[cycle.turnQueue.length - 1] : cycle.dir;
    if (reqDir === refDir || reqDir === oppositeDir(refDir)) return;
    if (cycle.turnQueue.length >= 2) {
      cycle.turnQueue[1] = reqDir;
    } else {
      cycle.turnQueue.push(reqDir);
    }
  }

  private tryStartPhaseJump(cycle: CycleState): void {
    const s = this.state;
    if (!s.settings.phaseJumps) return;
    if (!cycle.alive || cycle.jumpTimer > 0 || cycle.jumpCooldown > 0 || cycle.jumpsLeft <= 0) {
      return;
    }
    cycle.jumpsLeft -= 1;
    cycle.jumpUsedCount += 1;
    cycle.jumpTimer = s.settings.jumpDurationSec;
    cycle.jumpCooldown = s.settings.jumpCooldownSec;
    cycle.jumpExtended = false;
    cycle.jumpStartX = cycle.x;
    cycle.jumpStartY = cycle.y;

    // Close out the solid segment right at takeoff!
    this.pushVertex(cycle, cycle.x, cycle.y, undefined);
    this.emitEvent({ k: 'jump', cIdx: cycle.idx, x: r2(cycle.x), y: r2(cycle.y) });
  }

  private pushVertex(cycle: CycleState, x: number, y: number, gap?: 1): void {
    const last = cycle.vertices[cycle.vertices.length - 1];
    if (last && Math.abs(last.x - x) < 0.01 && Math.abs(last.y - y) < 0.01 && last.gap === gap) {
      return;
    }
    cycle.vertices.push({ vIdx: cycle.nextVIdx++, x, y, gap });
  }

  private emitEvent(ev: WorldEventPacket): void {
    this.state.pendingEvents.push(ev);
    this.pendingDeltaEvents.push(ev);
  }

  private spawnOneOrb(state: SimulationState, nearX?: number, nearY?: number): void {
    const { arenaW, arenaH } = state;
    for (let attempt = 0; attempt < 36; attempt++) {
      let x: number;
      let y: number;
      if (nearX !== undefined && nearY !== undefined && attempt < 10) {
        x = clamp(Math.round(nearX + (Math.random() - 0.5) * 8), 3, arenaW - 3);
        y = clamp(Math.round(nearY + (Math.random() - 0.5) * 8), 3, arenaH - 3);
      } else {
        x = 4 + Math.floor(Math.random() * (arenaW - 8));
        y = 4 + Math.floor(Math.random() * (arenaH - 8));
      }
      if (state.orbs.some((o) => Math.hypot(o.x - x, o.y - y) < 3.5)) continue;
      const orb: EnergyOrb = {
        id: state.nextOrbId++,
        x,
        y,
        value: ENDLESS_ORB_GROW,
        hue: (state.nextOrbId * 53) % 360,
        pulsePhase: Math.random() * Math.PI * 2
      };
      state.orbs.push(orb);
      this.orbsDirty = true;
      return;
    }
  }

  private populateOrbs(state: SimulationState): void {
    const target = clamp(Math.round(state.cycles.length * 1.6), 5, 14);
    while (state.orbs.length < target) {
      this.spawnOneOrb(state);
    }
  }

  step(dt: number): void {
    const s = this.state;
    s.tick += 1;

    // Update dead ribbon dissolve & visual flash timers in every phase
    for (let i = 0; i < s.cycles.length; i++) {
      const c = s.cycles[i];
      if (!c.alive && c.deadFadeTimer > 0) {
        c.deadFadeTimer = Math.max(0, c.deadFadeTimer - dt);
      }
      if (c.killFlashTimer > 0) c.killFlashTimer = Math.max(0, c.killFlashTimer - dt);
      if (c.landingPulse > 0) c.landingPulse = Math.max(0, c.landingPulse - dt);
    }

    if (s.phase === 'countdown') {
      s.phaseTimer -= dt;
      // Allow players to pre-buffer their very first turn during countdown!
      for (const c of s.cycles) {
        if (!c.isBot) {
          this.applyHumanInput(c, true);
        }
      }
      if (s.phaseTimer <= 0) {
        s.phase = 'playing';
        s.phaseTimer = 0;
        s.phaseDuration = 0;
      }
      return;
    }

    if (s.phase === 'round-over') {
      s.phaseTimer -= dt;
      if (s.phaseTimer <= 0) {
        this.startNextRound();
      }
      return;
    }

    if (s.phase === 'match-over') {
      return;
    }

    // Active 'playing' tick
    s.roundElapsed += dt;
    s.matchElapsed += dt;

    const toDie: Array<{ cycle: CycleState; killerIdx: number; reason: 'wall' | 'trail' | 'self' | 'head-on' }> = [];

    // 1. Gather inputs & AI decisions
    for (let i = 0; i < s.cycles.length; i++) {
      const c = s.cycles[i];
      if (!c.alive) continue;

      if (c.isBot) {
        this.botThinkTimers[i] = (this.botThinkTimers[i] ?? 0) - dt;
        const distToCommit = Math.hypot(c.nextCommitX - c.x, c.nextCommitY - c.y);
        if (this.botThinkTimers[i] <= 0 || distToCommit < 0.85) {
          this.botThinkTimers[i] = 0.045;
          const decision = computeBotDecision(s, c);
          if (decision.dir !== c.dir) {
            this.queueTurn(c, decision.dir);
          }
          c.boosting = decision.boost && c.energy > 8;
          if (decision.jump) {
            this.tryStartPhaseJump(c);
          }
        }
      } else {
        this.applyHumanInput(c, false);
      }
    }

    // 2. Advance kinematics, slipstream, energy, and swept collisions
    const prevCyclePos = s.cycles.map((c) => ({ x: c.x, y: c.y }));
    for (let i = 0; i < s.cycles.length; i++) {
      const c = s.cycles[i];
      if (!c.alive) continue;

      if (c.jumpCooldown > 0) c.jumpCooldown = Math.max(0, c.jumpCooldown - dt);

      // Slipstream surfing detection (only while grounded)
      if (c.jumpTimer <= 0) {
        const slip = findSlipstreamWall(c, s.cycles, s.settings.mode, s.settings.slipRange);
        c.slipActive = slip.active;
        if (slip.active) {
          c.slipWallX = slip.wallX;
          c.slipWallY = slip.wallY;
          c.slipTime += dt;
        }
      } else {
        c.slipActive = false;
      }

      // Energy regen / drain
      if (c.boosting && c.energy > 0.2) {
        c.energy = Math.max(0, c.energy - s.settings.energyDrainBoost * dt);
        if (c.energy <= 0) c.boosting = false;
      } else {
        c.boosting = false;
        const regen = c.slipActive ? s.settings.energyRegenSlip : s.settings.energyRegenBase;
        c.energy = Math.min(100, c.energy + regen * dt);
      }

      // Effective velocity (capped safely to <= 58 u/s for buttery control & crisp visuals)
      let speed = s.settings.baseSpeed;
      if (c.slipActive) speed *= 1 + s.settings.slipBonus;
      if (c.boosting) speed *= s.settings.boostMultiplier;
      speed = Math.min(speed, 58);

      // Advance phase-jump timer
      const wasAirborne = c.jumpTimer > 0;
      if (wasAirborne) {
        c.jumpTimer -= dt;
      }

      let rem = speed * dt;
      let killed = false;
      let guard = 0;

      while (rem > 0.0001 && guard++ < 6) {
        const prevX = c.x;
        const prevY = c.y;
        const dx = DIR_DX[c.dir];
        const dy = DIR_DY[c.dir];
        const distToCommit =
          dx !== 0 ? (c.nextCommitX - c.x) * dx : (c.nextCommitY - c.y) * dy;

        const stepDist = distToCommit > 0 && distToCommit <= rem ? distToCommit : rem;
        const nextX = c.x + dx * stepDist;
        const nextY = c.y + dy * stepDist;

        // Outer boundary collision (fatal even during Phase-Jump — can't jump outside the grid!)
        if (nextX <= 0.35 || nextX >= s.arenaW - 0.35 || nextY <= 0.35 || nextY >= s.arenaH - 0.35) {
          c.x = clamp(nextX, 0.35, s.arenaW - 0.35);
          c.y = clamp(nextY, 0.35, s.arenaH - 0.35);
          toDie.push({ cycle: c, killerIdx: -1, reason: 'wall' });
          killed = true;
          break;
        }

        // Ribbon collision (only when grounded!)
        if (c.jumpTimer <= 0) {
          const hit = checkRibbonCollision(c, prevX, prevY, nextX, nextY, s.cycles, s.settings.mode, 0.24);
          if (hit.hit) {
            c.x = nextX;
            c.y = nextY;
            toDie.push({
              cycle: c,
              killerIdx: hit.isSelf ? -1 : hit.ownerIdx,
              reason: hit.isSelf ? 'self' : 'trail'
            });
            killed = true;
            break;
          }
        }

        c.x = nextX;
        c.y = nextY;
        rem -= stepDist;

        // Check if we crossed the next integer grid commit coordinate
        if (distToCommit > 0 && distToCommit <= stepDist + 0.0001) {
          c.x = c.nextCommitX;
          c.y = c.nextCommitY;

          // Only execute queued turns when grounded so jump arcs stay clean & readable
          if (c.jumpTimer <= 0 && c.turnQueue.length > 0) {
            const newDir = c.turnQueue.shift()!;
            if (newDir !== c.dir && newDir !== oppositeDir(c.dir)) {
              this.pushVertex(c, c.x, c.y, undefined);
              c.dir = newDir;
              c.lastTurnAt = s.roundElapsed;
              this.emitEvent({ k: 'turn', cIdx: c.idx, x: r2(c.x), y: r2(c.y) });
            }
          }

          c.nextCommitX = c.x + DIR_DX[c.dir];
          c.nextCommitY = c.y + DIR_DY[c.dir];
        } else if (distToCommit <= 0) {
          c.nextCommitX = Math.round(c.x) + DIR_DX[c.dir];
          c.nextCommitY = Math.round(c.y) + DIR_DY[c.dir];
        }
      }

      if (killed) continue;

      // Finalize Phase-Jump touchdown (with generous single-ribbon clearance extension!)
      if (wasAirborne && c.jumpTimer <= 0) {
        if (
          !c.jumpExtended &&
          pointOverlapsRibbon(c, c.x, c.y, s.cycles, s.settings.mode, 0.46)
        ) {
          c.jumpTimer = 0.065;
          c.jumpExtended = true;
        } else {
          c.jumpTimer = 0;
          c.landingPulse = 0.3;
          // Push gap vertex marking non-solid segment across the air!
          this.pushVertex(c, c.x, c.y, 1);
          this.emitEvent({ k: 'land', cIdx: c.idx, x: r2(c.x), y: r2(c.y) });
          // Ensure touchdown commit point aligns ahead along heading
          if (DIR_DX[c.dir] !== 0) {
            c.nextCommitX =
              DIR_DX[c.dir] > 0 ? Math.ceil(c.x + 0.01) : Math.floor(c.x - 0.01);
            c.nextCommitY = c.y;
          } else {
            c.nextCommitX = c.x;
            c.nextCommitY =
              DIR_DY[c.dir] > 0 ? Math.ceil(c.y + 0.01) : Math.floor(c.y - 0.01);
          }
        }
      }

      // Trim tail for Endless Tail mode
      if (s.settings.mode === 'Endless Tail') {
        trimRibbonToLength(c, c.maxTail);
        // Check Energy Orb pickups
        for (let o = s.orbs.length - 1; o >= 0; o--) {
          const orb = s.orbs[o];
          if (Math.hypot(c.x - orb.x, c.y - orb.y) <= 1.25) {
            s.orbs.splice(o, 1);
            this.orbsDirty = true;
            c.maxTail += orb.value;
            c.orbsCollected += 1;
            c.matchScore += 10;
            c.energy = Math.min(100, c.energy + 25);
            c.orbProgressToJump += 1;
            if (s.settings.phaseJumps && c.orbProgressToJump >= 3) {
              c.orbProgressToJump = 0;
              c.jumpsLeft = Math.min(s.settings.maxJumpCharges, c.jumpsLeft + 1);
            }
            this.emitEvent({ k: 'orb', cIdx: c.idx, x: orb.x, y: orb.y, orbId: orb.id });
          }
        }
      }
    }

    // 3. Head-on bike-to-bike collisions (swept midpoint + endpoint check to prevent high-speed tunneling)
    const alreadyDying = new Set(toDie.map((d) => d.cycle.idx));
    for (let i = 0; i < s.cycles.length; i++) {
      const a = s.cycles[i];
      if (!a.alive || a.jumpTimer > 0 || alreadyDying.has(a.idx)) continue;
      const pa = prevCyclePos[i];
      const midAx = (pa.x + a.x) * 0.5;
      const midAy = (pa.y + a.y) * 0.5;
      for (let j = i + 1; j < s.cycles.length; j++) {
        const b = s.cycles[j];
        if (!b.alive || b.jumpTimer > 0 || alreadyDying.has(b.idx)) continue;
        if (s.settings.mode === 'Team Ribbons' && a.team === b.team) continue;
        const pb = prevCyclePos[j];
        const midBx = (pb.x + b.x) * 0.5;
        const midBy = (pb.y + b.y) * 0.5;
        const endDist = Math.hypot(a.x - b.x, a.y - b.y);
        const midDist = Math.hypot(midAx - midBx, midAy - midBy);
        if (endDist < 0.72 || midDist < 0.65) {
          alreadyDying.add(a.idx);
          alreadyDying.add(b.idx);
          toDie.push({ cycle: a, killerIdx: b.idx, reason: 'head-on' });
          toDie.push({ cycle: b, killerIdx: a.idx, reason: 'head-on' });
        }
      }
    }

    // 4. Execute shatter eliminations
    if (toDie.length > 0) {
      for (const entry of toDie) {
        const victim = entry.cycle;
        if (!victim.alive) continue;
        // Close final vertex cleanly so dead ribbon renders accurately while fading
        this.pushVertex(victim, victim.x, victim.y, victim.jumpTimer > 0 ? 1 : undefined);
        victim.alive = false;
        victim.boosting = false;
        victim.slipActive = false;
        victim.jumpTimer = 0;
        victim.deadFadeTimer = s.settings.deadRibbonSec;
        victim.deaths += 1;
        victim.deathReason = entry.reason;
        victim.lastKillerIdx = entry.killerIdx;

        if (entry.killerIdx >= 0 && entry.killerIdx !== victim.idx) {
          const killer = s.cycles[entry.killerIdx];
          if (killer) {
            killer.kills += 1;
            killer.matchScore += 35;
            killer.killFlashTimer = 0.45;
            if (s.settings.phaseJumps && killer.alive) {
              killer.jumpsLeft = Math.min(s.settings.maxJumpCharges, killer.jumpsLeft + 1);
            }
          }
        }

        this.emitEvent({
          k: 'die',
          cIdx: victim.idx,
          x: r2(victim.x),
          y: r2(victim.y),
          otherIdx: entry.killerIdx,
          reason: entry.reason
        });

        // Endless Tail drops glowing loot orbs where a rival shattered!
        if (s.settings.mode === 'Endless Tail') {
          this.spawnOneOrb(s, victim.x, victim.y);
          if (victim.orbsCollected >= 2) this.spawnOneOrb(s, victim.x, victim.y);
        }
      }
    }

    if (s.settings.mode === 'Endless Tail') {
      this.populateOrbs(s);
    }

    // 5. Evaluate round completion
    this.checkRoundOutcome(dt);
  }

  private applyHumanInput(cycle: CycleState, allowCountdownTurn: boolean): void {
    if (this.disconnectedIds.has(cycle.id)) {
      cycle.boosting = false;
      return;
    }
    const inp = this.inputs.get(cycle.id);
    if (!inp) return;

    const prevDirSeq = this.lastAppliedDirSeq.get(cycle.id) ?? -1;
    if (inp.dirSeq === 0) {
      if (prevDirSeq > 0) this.lastAppliedDirSeq.set(cycle.id, 0);
    } else if (
      inp.dir !== null &&
      inp.dirSeq > 0 &&
      (inp.dirSeq > prevDirSeq || (inp.dirSeq === 1 && prevDirSeq > 1))
    ) {
      this.lastAppliedDirSeq.set(cycle.id, inp.dirSeq);
      this.queueTurn(cycle, inp.dir);
    }

    if (allowCountdownTurn) return;

    cycle.boosting = inp.boost && cycle.energy > 8;

    const prevJumpSeq = this.lastAppliedJumpSeq.get(cycle.id) ?? -1;
    if (inp.jumpSeq === 0) {
      // Never trigger an accidental Phase-Jump when jumpSeq === 0 (initial or rejoined client baseline)
      this.lastAppliedJumpSeq.set(cycle.id, 0);
    } else if (prevJumpSeq === -1) {
      // Seed baseline sequence on first read to avoid firing stale jump on spawn
      this.lastAppliedJumpSeq.set(cycle.id, inp.jumpSeq);
    } else if (
      inp.jumpSeq > 0 &&
      (inp.jumpSeq > prevJumpSeq || (inp.jumpSeq === 1 && prevJumpSeq > 1))
    ) {
      this.lastAppliedJumpSeq.set(cycle.id, inp.jumpSeq);
      this.tryStartPhaseJump(cycle);
    }
  }

  private checkRoundOutcome(dt: number): void {
    const s = this.state;
    const total = s.cycles.length;
    const alive = s.cycles.filter((c) => c.alive);
    const humans = s.cycles.filter((c) => !c.isBot && !this.disconnectedIds.has(c.id));
    const aliveHumans = alive.filter((c) => !c.isBot && !this.disconnectedIds.has(c.id));
    const allHumansEliminated = humans.length > 0 && aliveHumans.length === 0;

    // Pure solo free-ride mode (0 bots): restart cleanly only when player shatters
    if (total === 1) {
      if (alive.length === 0) {
        s.lastRoundDraw = false;
        s.lastRoundWinnerIdx = null;
        s.lastRoundWinnerTeam = null;
        s.phase = 'round-over';
        s.phaseTimer = s.settings.roundResetSec;
        s.phaseDuration = s.settings.roundResetSec;
        this.emitEvent({ k: 'round', cIdx: -1, x: 0, y: 0, draw: true });
      }
      return;
    }

    if (s.settings.mode === 'Team Ribbons') {
      const aliveA = alive.filter((c) => c.team === 'A').length;
      const aliveB = alive.filter((c) => c.team === 'B').length;
      let winTeam: 'A' | 'B';

      if (aliveA > 0 && aliveB > 0) {
        if (!allHumansEliminated) {
          this.humanElimTimer = 0;
          return;
        }
        this.humanElimTimer += dt;
        if (this.humanElimTimer < 0.85) return;
        this.humanElimTimer = 0;

        const killsA = s.cycles.filter((c) => c.team === 'A').reduce((sum, c) => sum + c.kills, 0);
        const killsB = s.cycles.filter((c) => c.team === 'B').reduce((sum, c) => sum + c.kills, 0);
        winTeam =
          aliveA !== aliveB
            ? aliveA > aliveB
              ? 'A'
              : 'B'
            : s.teamScores.A !== s.teamScores.B
              ? s.teamScores.A > s.teamScores.B
                ? 'A'
                : 'B'
              : killsA >= killsB
                ? 'A'
                : 'B';
      } else {
        this.humanElimTimer = 0;
        if (aliveA === 0 && aliveB === 0) {
          s.lastRoundDraw = true;
          s.lastRoundWinnerIdx = null;
          s.lastRoundWinnerTeam = null;
          s.phase = 'round-over';
          s.phaseTimer = s.settings.roundResetSec;
          s.phaseDuration = s.settings.roundResetSec;
          this.emitEvent({ k: 'round', cIdx: -1, x: 0, y: 0, draw: true });
          return;
        }
        winTeam = aliveA > 0 ? 'A' : 'B';
      }

      s.teamScores[winTeam] += 1;
      for (const c of s.cycles) {
        if (c.team === winTeam) {
          c.roundsWon = s.teamScores[winTeam];
          c.matchScore += 100;
        }
      }
      s.lastRoundDraw = false;
      s.lastRoundWinnerTeam = winTeam;
      s.lastRoundWinnerIdx = alive.find((c) => c.team === winTeam)?.idx ?? null;

      if (s.teamScores[winTeam] >= s.settings.roundsToWin) {
        s.phase = 'match-over';
        s.matchWinnerTeam = winTeam;
        s.matchWinnerIdx = s.lastRoundWinnerIdx;
        this.emitEvent({
          k: 'match',
          cIdx: s.matchWinnerIdx ?? -1,
          x: 0,
          y: 0,
          winnerTeam: winTeam,
          winnerName: winTeam === 'A' ? 'TEAM CYAN' : 'TEAM CORAL',
          winnerColor: winTeam === 'A' ? '#22D3EE' : '#FB7185'
        });
      } else {
        s.phase = 'round-over';
        s.phaseTimer = s.settings.roundResetSec;
        s.phaseDuration = s.settings.roundResetSec;
        this.emitEvent({
          k: 'round',
          cIdx: s.lastRoundWinnerIdx ?? -1,
          x: 0,
          y: 0,
          winnerTeam: winTeam,
          winnerName: winTeam === 'A' ? 'TEAM CYAN' : 'TEAM CORAL',
          winnerColor: winTeam === 'A' ? '#22D3EE' : '#FB7185'
        });
      }
      return;
    }

    // FFA modes: Classic Grid / Endless Tail / Hyper Speed
    let winner: CycleState | null = null;
    if (alive.length > 1) {
      if (!allHumansEliminated) {
        this.humanElimTimer = 0;
        return;
      }
      this.humanElimTimer += dt;
      if (this.humanElimTimer < 0.85) return;
      this.humanElimTimer = 0;
      winner =
        [...alive].sort(
          (a, b) => b.roundsWon - a.roundsWon || b.kills - a.kills || b.matchScore - a.matchScore
        )[0] ?? null;
    } else {
      this.humanElimTimer = 0;
      winner = alive.length === 1 ? alive[0] : null;
    }

    if (winner) {
      winner.roundsWon += 1;
      winner.matchScore += 100;
      s.lastRoundDraw = false;
      s.lastRoundWinnerIdx = winner.idx;
      s.lastRoundWinnerTeam = null;

      if (winner.roundsWon >= s.settings.roundsToWin) {
        s.phase = 'match-over';
        s.matchWinnerIdx = winner.idx;
        s.matchWinnerTeam = null;
        this.emitEvent({
          k: 'match',
          cIdx: winner.idx,
          x: r2(winner.x),
          y: r2(winner.y),
          winnerId: winner.id,
          winnerName: winner.name,
          winnerColor: winner.color
        });
      } else {
        s.phase = 'round-over';
        s.phaseTimer = s.settings.roundResetSec;
        s.phaseDuration = s.settings.roundResetSec;
        this.emitEvent({
          k: 'round',
          cIdx: winner.idx,
          x: r2(winner.x),
          y: r2(winner.y),
          winnerId: winner.id,
          winnerName: winner.name,
          winnerColor: winner.color
        });
      }
    } else {
      // Simultaneous Double-KO!
      s.lastRoundDraw = true;
      s.lastRoundWinnerIdx = null;
      s.lastRoundWinnerTeam = null;
      s.phase = 'round-over';
      s.phaseTimer = s.settings.roundResetSec;
      s.phaseDuration = s.settings.roundResetSec;
      this.emitEvent({ k: 'round', cIdx: -1, x: 0, y: 0, draw: true });
    }
  }

  consumeLocalEvents(): WorldEventPacket[] {
    const out = this.state.pendingEvents;
    this.state.pendingEvents = [];
    return out;
  }

  private packCycle(c: CycleState): CompactCycleTuple {
    const tail = c.vertices[0];
    return [
      c.idx,
      r2(c.x),
      r2(c.y),
      c.dir,
      c.alive ? 1 : 0,
      c.boosting ? 1 : 0,
      Math.round(c.energy),
      r2(c.jumpTimer),
      r2(c.jumpCooldown),
      c.jumpsLeft,
      c.slipActive ? 1 : 0,
      r2(c.slipWallX),
      r2(c.slipWallY),
      c.kills,
      c.roundsWon,
      r2(c.deadFadeTimer),
      tail ? tail.vIdx : 0,
      tail ? r2(tail.x) : r2(c.x),
      tail ? r2(tail.y) : r2(c.y),
      Number.isFinite(c.maxTail) ? Math.round(c.maxTail) : -1,
      c.orbsCollected,
      r2(c.killFlashTimer)
    ];
  }

  buildFullSnapshot(): HostSnapshotPacket {
    const s = this.state;
    const meta: SerializedCycleMeta[] = s.cycles.map((c, i) => {
      this.sentVertexCursor[i] = c.nextVIdx;
      return {
        idx: c.idx,
        id: c.id,
        name: c.name,
        color: c.color,
        colorDim: c.colorDim,
        avatarBadge: c.avatarBadge,
        isBot: c.isBot,
        team: c.team,
        spawnX: c.spawnX,
        spawnY: c.spawnY,
        spawnDir: c.spawnDir,
        deaths: c.deaths,
        slipTime: r2(c.slipTime),
        jumpUsedCount: c.jumpUsedCount,
        matchScore: c.matchScore,
        verts: c.vertices.map((v) => [v.vIdx, r2(v.x), r2(v.y), v.gap ? 1 : 0])
      };
    });

    this.orbsDirty = false;

    return {
      dir: 'h2c',
      t: 'snap',
      snapSeq: this.snapSeq,
      tick: s.tick,
      arenaW: s.arenaW,
      arenaH: s.arenaH,
      roundNumber: s.roundNumber,
      roundElapsed: r2(s.roundElapsed),
      matchElapsed: r2(s.matchElapsed),
      phase: s.phase,
      phaseTimer: r2(s.phaseTimer),
      phaseDuration: r2(s.phaseDuration),
      settings: s.settings,
      teamScores: { ...s.teamScores },
      lastRoundWinnerIdx: s.lastRoundWinnerIdx,
      lastRoundWinnerTeam: s.lastRoundWinnerTeam,
      lastRoundDraw: s.lastRoundDraw,
      matchWinnerIdx: s.matchWinnerIdx,
      matchWinnerTeam: s.matchWinnerTeam,
      autoBotCount: s.autoBotCount,
      cycles: s.cycles.map((c) => this.packCycle(c)),
      meta,
      orbs: s.orbs.map((o) => [o.id, o.x, o.y, o.value, o.hue])
    };
  }

  buildDeltaPacket(): HostDeltaPacket {
    const s = this.state;
    const nv: DeltaVertexTuple[] = [];

    for (let i = 0; i < s.cycles.length; i++) {
      const c = s.cycles[i];
      const cursor = this.sentVertexCursor[i] ?? 0;
      for (let k = 0; k < c.vertices.length; k++) {
        const v = c.vertices[k];
        if (v.vIdx >= cursor) {
          nv.push([c.idx, v.vIdx, r2(v.x), r2(v.y), v.gap ? 1 : 0]);
        }
      }
      this.sentVertexCursor[i] = c.nextVIdx;
    }

    const ev = this.pendingDeltaEvents;
    this.pendingDeltaEvents = [];

    const pkt: HostDeltaPacket = {
      dir: 'h2c',
      t: 'delta',
      snapSeq: this.snapSeq,
      tick: s.tick,
      roundNumber: s.roundNumber,
      roundElapsed: r2(s.roundElapsed),
      matchElapsed: r2(s.matchElapsed),
      phase: s.phase,
      phaseTimer: r2(s.phaseTimer),
      phaseDuration: r2(s.phaseDuration),
      teamScores: { ...s.teamScores },
      lastRoundWinnerIdx: s.lastRoundWinnerIdx,
      lastRoundWinnerTeam: s.lastRoundWinnerTeam,
      lastRoundDraw: s.lastRoundDraw,
      matchWinnerIdx: s.matchWinnerIdx,
      matchWinnerTeam: s.matchWinnerTeam,
      cycles: s.cycles.map((c) => this.packCycle(c)),
      nv,
      ev
    };

    if (this.orbsDirty) {
      pkt.orbs = s.orbs.map((o) => [o.id, o.x, o.y, o.value, o.hue]);
      this.orbsDirty = false;
    }

    return pkt;
  }
}

/**
 * Reconstructs & applies host snapshots/deltas on remote LAN clients with
 * smooth 2-snapshot head interpolation (~45ms buffer).
 */
export class ClientStateInterpolator {
  state: SimulationState | null = null;
  snapSeq = -1;
  private prevPositions = new Map<number, { x: number; y: number; jumpT: number; t: number }>();
  private currPositions = new Map<number, { x: number; y: number; jumpT: number; t: number }>();
  private lastDeltaAt = 0;

  applySnapshot(pkt: HostSnapshotPacket): void {
    this.snapSeq = pkt.snapSeq;
    const now = performance.now();
    this.lastDeltaAt = now;

    const metaMap = new Map(pkt.meta.map((m) => [m.idx, m]));
    const cycles: CycleState[] = pkt.cycles.map((tup) => {
      const m = metaMap.get(tup[0])!;
      this.prevPositions.set(tup[0], { x: tup[1], y: tup[2], jumpT: tup[7], t: now });
      this.currPositions.set(tup[0], { x: tup[1], y: tup[2], jumpT: tup[7], t: now });
      const verts = (m?.verts ?? []).map(([vIdx, x, y, gap]) => ({
        vIdx,
        x,
        y,
        gap: gap ? (1 as const) : undefined
      }));
      const nextVIdx = verts.length > 0 ? verts[verts.length - 1].vIdx + 1 : 0;

      return {
        idx: tup[0],
        id: m?.id ?? `c-${tup[0]}`,
        name: m?.name ?? 'Rider',
        color: m?.color ?? '#22D3EE',
        colorDim: m?.colorDim ?? 'rgba(34,211,238,0.34)',
        avatarBadge: m?.avatarBadge ?? 'R',
        isBot: m?.isBot ?? false,
        team: m?.team ?? 'FFA',
        x: tup[1],
        y: tup[2],
        dir: tup[3],
        turnQueue: [],
        nextCommitX: tup[1],
        nextCommitY: tup[2],
        alive: tup[4] === 1,
        boosting: tup[5] === 1,
        energy: tup[6],
        jumpTimer: tup[7],
        jumpCooldown: tup[8],
        jumpsLeft: tup[9],
        slipActive: tup[10] === 1,
        slipWallX: tup[11],
        slipWallY: tup[12],
        kills: tup[13],
        roundsWon: tup[14],
        deadFadeTimer: tup[15],
        maxTail: tup[19] < 0 ? Infinity : tup[19],
        orbsCollected: tup[20],
        killFlashTimer: tup[21],
        deaths: m?.deaths ?? 0,
        slipTime: m?.slipTime ?? 0,
        jumpUsedCount: m?.jumpUsedCount ?? 0,
        matchScore: m?.matchScore ?? 0,
        spawnX: m?.spawnX ?? tup[1],
        spawnY: m?.spawnY ?? tup[2],
        spawnDir: m?.spawnDir ?? tup[3],
        jumpExtended: false,
        jumpStartX: tup[1],
        jumpStartY: tup[2],
        orbProgressToJump: 0,
        vertices: verts,
        nextVIdx,
        lastKillerIdx: -1,
        deathReason: null,
        lastTurnAt: 0,
        landingPulse: 0
      };
    });

    this.state = {
      arenaW: pkt.arenaW,
      arenaH: pkt.arenaH,
      tick: pkt.tick,
      roundNumber: pkt.roundNumber,
      roundElapsed: pkt.roundElapsed,
      matchElapsed: pkt.matchElapsed,
      phase: pkt.phase,
      phaseTimer: pkt.phaseTimer,
      phaseDuration: pkt.phaseDuration,
      settings: pkt.settings,
      cycles,
      orbs: pkt.orbs.map(([id, x, y, value, hue]) => ({
        id,
        x,
        y,
        value,
        hue,
        pulsePhase: (id * 1.1) % (Math.PI * 2)
      })),
      nextOrbId: 1,
      teamScores: { ...pkt.teamScores },
      lastRoundWinnerIdx: pkt.lastRoundWinnerIdx,
      lastRoundWinnerTeam: pkt.lastRoundWinnerTeam,
      lastRoundDraw: pkt.lastRoundDraw,
      matchWinnerIdx: pkt.matchWinnerIdx,
      matchWinnerTeam: pkt.matchWinnerTeam,
      autoBotCount: pkt.autoBotCount,
      pendingEvents: []
    };
  }

  /**
   * Returns false if client is missing the current snapshot sequence and should send a sync request.
   */
  applyDelta(pkt: HostDeltaPacket): { ok: boolean; events: WorldEventPacket[] } {
    if (!this.state || pkt.snapSeq !== this.snapSeq) {
      return { ok: false, events: [] };
    }
    const s = this.state;
    const now = performance.now();
    this.lastDeltaAt = now;

    s.tick = pkt.tick;
    s.roundNumber = pkt.roundNumber;
    s.roundElapsed = pkt.roundElapsed;
    s.matchElapsed = pkt.matchElapsed;
    s.phase = pkt.phase;
    s.phaseTimer = pkt.phaseTimer;
    s.phaseDuration = pkt.phaseDuration;
    s.teamScores = { ...pkt.teamScores };
    s.lastRoundWinnerIdx = pkt.lastRoundWinnerIdx;
    s.lastRoundWinnerTeam = pkt.lastRoundWinnerTeam;
    s.lastRoundDraw = pkt.lastRoundDraw;
    s.matchWinnerIdx = pkt.matchWinnerIdx;
    s.matchWinnerTeam = pkt.matchWinnerTeam;

    if (pkt.orbs) {
      s.orbs = pkt.orbs.map(([id, x, y, value, hue]) => ({
        id,
        x,
        y,
        value,
        hue,
        pulsePhase: (id * 1.1) % (Math.PI * 2)
      }));
    }

    // Apply delta vertices monotonically
    let missingGap = false;
    for (const [cIdx, vIdx, x, y, gap] of pkt.nv) {
      const c = s.cycles[cIdx];
      if (!c) continue;
      const lastV = c.vertices[c.vertices.length - 1];
      if (lastV && vIdx > lastV.vIdx + 1) {
        missingGap = true;
      }
      if (!lastV || vIdx > lastV.vIdx) {
        c.vertices.push({ vIdx, x, y, gap: gap ? 1 : undefined });
        c.nextVIdx = vIdx + 1;
      }
    }

    // Update cycle state tuples & push interpolation target
    for (const tup of pkt.cycles) {
      const c = s.cycles[tup[0]];
      if (!c) continue;
      const prev = this.currPositions.get(c.idx) ?? { x: c.x, y: c.y, jumpT: c.jumpTimer, t: now };
      this.prevPositions.set(c.idx, prev);
      this.currPositions.set(c.idx, { x: tup[1], y: tup[2], jumpT: tup[7], t: now });

      c.dir = tup[3];
      c.alive = tup[4] === 1;
      c.boosting = tup[5] === 1;
      c.energy = tup[6];
      c.jumpTimer = tup[7];
      c.jumpCooldown = tup[8];
      c.jumpsLeft = tup[9];
      c.slipActive = tup[10] === 1;
      c.slipWallX = tup[11];
      c.slipWallY = tup[12];
      c.kills = tup[13];
      c.roundsWon = tup[14];
      c.deadFadeTimer = tup[15];
      c.maxTail = tup[19] < 0 ? Infinity : tup[19];
      c.orbsCollected = tup[20];
      c.killFlashTimer = tup[21];

      // Endless Tail head trimming
      const headVIdx = tup[16];
      const headX = tup[17];
      const headY = tup[18];
      while (c.vertices.length > 1 && c.vertices[0].vIdx < headVIdx) {
        c.vertices.shift();
      }
      if (c.vertices.length > 0 && c.vertices[0].vIdx === headVIdx) {
        c.vertices[0].x = headX;
        c.vertices[0].y = headY;
      }

      if (!c.alive) {
        c.x = tup[1];
        c.y = tup[2];
      }
    }

    return { ok: !missingGap, events: pkt.ev };
  }

  /**
   * Computes smoothly interpolated head positions at requestAnimationFrame rate (60–144Hz).
   */
  getInterpolatedCycles(): CycleState[] {
    if (!this.state) return [];
    const now = performance.now();
    // Smoothly interpolate across the ~33ms host delta interval with tiny extrapolation clamp
    const rawAlpha = clamp((now - this.lastDeltaAt) / 36, 0, 1.15);

    for (const c of this.state.cycles) {
      if (!c.alive) continue;
      const a = this.prevPositions.get(c.idx);
      const b = this.currPositions.get(c.idx);
      if (a && b) {
        // Avoid smearing across large teleports/respawns
        if (Math.hypot(b.x - a.x, b.y - a.y) < 6) {
          c.x = a.x + (b.x - a.x) * Math.min(1, rawAlpha);
          c.y = a.y + (b.y - a.y) * Math.min(1, rawAlpha);
        } else {
          c.x = b.x;
          c.y = b.y;
        }
        // Keep client ribbon heads razor-sharp orthogonal after 90-degree turns
        const lastV = c.vertices[c.vertices.length - 1];
        if (lastV) {
          if (c.dir === 1 || c.dir === 3) {
            c.y = lastV.y;
          } else {
            c.x = lastV.x;
          }
        }
      }
    }
    return this.state.cycles;
  }
}
