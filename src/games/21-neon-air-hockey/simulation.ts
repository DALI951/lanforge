import type { ActiveRoomState } from '@shared/types';
import { computeClassicAiInput, computePolygonAiInput } from './ai';
import {
  buildPolygonEdges,
  clamp,
  closestPointOnSegment,
  getPolygonPaddleHalfLength,
  lerp
} from './arena';
import {
  CLASSIC_CORNER_R,
  CLASSIC_GOAL_HALF_H,
  CLASSIC_HALF_H,
  CLASSIC_HALF_W,
  CLASSIC_MALLET_R,
  NEON_PALETTE,
  POLY_PADDLE_INSET,
  POLY_PADDLE_THICKNESS,
  PUCK_RADIUS_CHAOS,
  PUCK_RADIUS_GOLD,
  PUCK_RADIUS_STD,
  SIM_DT,
  SPEED_PROFILES,
  SUBSTEPS,
  SUB_DT,
  type ClientInputState,
  type GoalBanner,
  type HostSnapshotPacket,
  type MatchPhase,
  type PolygonEdge,
  type PuckKind,
  type SimConfig,
  type SnapEvent,
  type SnapPlayer,
  type SnapPuck
} from './types';

interface SimPlayer {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  slotIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  slide: number;
  slideVel: number;
  lungeTimer: number; // >0 while actively lunging
  lungeDuration: number;
  smashCooldown: number;
  smashCooldownMax: number;
  score: number; // classic: goals scored; royale: lives left
  goals: number;
  saves: number;
  eliminated: boolean;
  paddleHalfLen: number;
  aiSeed: number;
  lastSmashHeld: boolean;
}

interface SimPuck {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  spin: number;
  kind: PuckKind;
  lastTouchedBy: string;
  superTimer: number;
  stallTimer: number;
}

const BOT_NAMES = [
  'CYBER-1',
  'VORTEX-2',
  'NOVA-3',
  'PULSE-4',
  'KINETIC-5',
  'APEX-6',
  'STRIKER-7',
  'ION-8',
  'FLUX-9'
];

export class AirHockeySimulation {
  private config: SimConfig;
  private tickCount = 0;
  private phase: MatchPhase = 'countdown';
  private matchTime = 0;
  private countdown = 3.0;
  private lastCountdownInt = 4;
  private goalPauseTimer = 0;
  private hitStopTimer = 0;
  private humanElimTimer = 0;

  private sides = 4;
  private edges: PolygonEdge[] = [];
  private players: SimPlayer[] = [];
  private pucks: SimPuck[] = [];
  private nextPuckId = 1;

  private inputs = new Map<string, ClientInputState>();
  private eventSeq = 1;
  private recentEvents: SnapEvent[] = [];
  private goalBanner: GoalBanner | null = null;
  private winnerId: string | null = null;
  private topKmh = 0;

  private bonusPuckTimer = 10;
  private bonusWarn = 0;
  private pendingServeDir = 1;

  constructor(room: ActiveRoomState, config: SimConfig) {
    this.config = config;
    this.resetMatch(room, config);
  }

  public resetMatch(room: ActiveRoomState, config?: SimConfig): void {
    if (config) this.config = config;
    this.tickCount = 0;
    this.phase = 'countdown';
    this.matchTime = 0;
    this.countdown = 3.0;
    this.lastCountdownInt = 4;
    this.goalPauseTimer = 0;
    this.hitStopTimer = 0;
    this.humanElimTimer = 0;
    this.goalBanner = null;
    this.winnerId = null;
    this.topKmh = 0;
    this.recentEvents = [];
    this.pucks = [];
    this.nextPuckId = 1;
    this.bonusPuckTimer = this.config.mode === 'frenzy' ? 5.5 : 13.0;
    this.bonusWarn = 0;
    this.pendingServeDir = Math.random() < 0.5 ? 1 : -1;

    this.buildRoster(room);
    this.spawnMainPuck(true);
  }

  private buildRoster(room: ActiveRoomState): void {
    const lobbyPlayers = [...room.players];
    // Sort so host or self is deterministic, keeping lobby order
    const participants: { id: string; name: string; color: string; isBot: boolean }[] = [];

    const maxSlots = this.config.mode === 'classic' ? 2 : 10;
    for (let i = 0; i < Math.min(lobbyPlayers.length, maxSlots); i++) {
      const lp = lobbyPlayers[i];
      participants.push({
        id: lp.id,
        name: lp.name || `Player ${i + 1}`,
        color: lp.avatarColor || NEON_PALETTE[i % NEON_PALETTE.length],
        isBot: lp.isBot
      });
    }

    const minSides = this.config.mode === 'classic' ? 2 : 4;
    let botIdx = 0;
    while (participants.length < minSides) {
      const idx = participants.length;
      participants.push({
        id: `ai-bot-${idx + 1}`,
        name: BOT_NAMES[botIdx % BOT_NAMES.length],
        color: NEON_PALETTE[idx % NEON_PALETTE.length],
        isBot: true
      });
      botIdx++;
    }

    // Ensure distinct neon colors if two players picked identical defaults
    const usedColors = new Set<string>();
    for (let i = 0; i < participants.length; i++) {
      let c = participants[i].color.toUpperCase();
      if (!c || usedColors.has(c)) {
        c = NEON_PALETTE.find((nc) => !usedColors.has(nc.toUpperCase())) ?? NEON_PALETTE[i % NEON_PALETTE.length];
      }
      usedColors.add(c.toUpperCase());
      participants[i].color = c;
    }

    this.sides = participants.length;
    this.edges = this.config.mode === 'classic' ? [] : buildPolygonEdges(this.sides);

    this.players = participants.map((p, i) => {
      if (this.config.mode === 'classic') {
        const isLeft = i === 0;
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          isBot: p.isBot,
          slotIndex: i,
          x: isLeft ? -CLASSIC_HALF_W + 130 : CLASSIC_HALF_W - 130,
          y: 0,
          vx: 0,
          vy: 0,
          slide: 0,
          slideVel: 0,
          lungeTimer: 0,
          lungeDuration: 0.17,
          smashCooldown: 0,
          smashCooldownMax: 0.72,
          score: 0,
          goals: 0,
          saves: 0,
          eliminated: false,
          paddleHalfLen: CLASSIC_MALLET_R,
          aiSeed: (i + 1) * 1.73,
          lastSmashHeld: false
        };
      } else {
        const edge = this.edges[i];
        const halfLen = getPolygonPaddleHalfLength(edge.length, this.sides);
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          isBot: p.isBot,
          slotIndex: i,
          x: edge.mx + edge.nx * POLY_PADDLE_INSET,
          y: edge.my + edge.ny * POLY_PADDLE_INSET,
          vx: 0,
          vy: 0,
          slide: 0,
          slideVel: 0,
          lungeTimer: 0,
          lungeDuration: 0.16,
          smashCooldown: 0,
          smashCooldownMax: 0.72,
          score: this.config.scoreLimit, // lives in Polygon Royale
          goals: 0,
          saves: 0,
          eliminated: false,
          paddleHalfLen: halfLen,
          aiSeed: (i + 1) * 2.19,
          lastSmashHeld: false
        };
      }
    });
  }

  public setPlayerInput(playerId: string, input: ClientInputState): void {
    this.inputs.set(playerId, input);
  }

  private pushEvent(ev: Omit<SnapEvent, 'seq'>): void {
    this.recentEvents.push({ ...ev, seq: this.eventSeq++ });
    if (this.recentEvents.length > 24) {
      this.recentEvents.shift();
    }
  }

  private spawnMainPuck(stationary = false): void {
    const profile = SPEED_PROFILES[this.config.puckSpeed];
    let vx = 0;
    let vy = 0;
    if (!stationary) {
      if (this.config.mode === 'classic') {
        const angle = (Math.random() - 0.5) * 0.65;
        vx = Math.cos(angle) * profile.serveSpeed * this.pendingServeDir;
        vy = Math.sin(angle) * profile.serveSpeed;
      } else {
        const angle = Math.random() * Math.PI * 2;
        vx = Math.cos(angle) * profile.serveSpeed;
        vy = Math.sin(angle) * profile.serveSpeed;
      }
    }
    this.pucks.push({
      id: this.nextPuckId++,
      x: 0,
      y: 0,
      vx,
      vy,
      r: PUCK_RADIUS_STD,
      spin: 0,
      kind: 0,
      lastTouchedBy: '',
      superTimer: 0,
      stallTimer: 0
    });
  }

  private spawnBonusPuck(): void {
    const profile = SPEED_PROFILES[this.config.puckSpeed];
    const isGolden = Math.random() < 0.45;
    const kind: PuckKind = isGolden ? 1 : 2;
    const angle = Math.random() * Math.PI * 2;
    const spd = profile.serveSpeed * (isGolden ? 1.12 : 1.24);
    this.pucks.push({
      id: this.nextPuckId++,
      x: (Math.random() - 0.5) * 24,
      y: (Math.random() - 0.5) * 24,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      r: isGolden ? PUCK_RADIUS_GOLD : PUCK_RADIUS_CHAOS,
      spin: (Math.random() - 0.5) * 4,
      kind,
      lastTouchedBy: '',
      superTimer: isGolden ? 0.6 : 0.3,
      stallTimer: 0
    });
    this.pushEvent({
      ty: 'spawn',
      x: 0,
      y: 0,
      cl: isGolden ? '#FACC15' : '#F472B6',
      v: kind,
      tx: isGolden ? 'GOLDEN PUCK (2X)!' : 'CHAOS PUCK!'
    });
  }

  public step(): void {
    this.tickCount++;

    // Decay goal banner timer
    if (this.goalBanner) {
      this.goalBanner.timer -= SIM_DT;
      if (this.goalBanner.timer <= 0) {
        this.goalBanner = null;
      }
    }

    if (this.phase === 'gameover') {
      return;
    }

    if (this.phase === 'countdown') {
      this.countdown -= SIM_DT;
      const ceilVal = Math.ceil(this.countdown);
      if (ceilVal < this.lastCountdownInt && ceilVal >= 1) {
        this.lastCountdownInt = ceilVal;
        this.pushEvent({ ty: 'count', x: 0, y: 0, cl: '#22D3EE', v: ceilVal });
      }
      // Allow players to warm up paddles during countdown
      this.stepPaddlesOnly(SIM_DT);
      if (this.countdown <= 0) {
        this.phase = 'playing';
        this.countdown = 0;
        this.pushEvent({ ty: 'go', x: 0, y: 0, cl: '#34D399', tx: 'PLAY!' });
        // Launch stationary puck
        const profile = SPEED_PROFILES[this.config.puckSpeed];
        for (const puck of this.pucks) {
          if (Math.hypot(puck.vx, puck.vy) < 10) {
            if (this.config.mode === 'classic') {
              const angle = (Math.random() - 0.5) * 0.5;
              puck.vx = Math.cos(angle) * profile.serveSpeed * this.pendingServeDir;
              puck.vy = Math.sin(angle) * profile.serveSpeed;
            } else {
              const angle = Math.random() * Math.PI * 2;
              puck.vx = Math.cos(angle) * profile.serveSpeed;
              puck.vy = Math.sin(angle) * profile.serveSpeed;
            }
          }
        }
      }
      return;
    }

    if (this.checkAllHumansEliminated()) {
      return;
    }

    if (this.phase === 'goal') {
      this.goalPauseTimer -= SIM_DT;
      this.stepPaddlesOnly(SIM_DT);
      if (this.goalPauseTimer <= 0) {
        this.phase = 'playing';
        if (this.pucks.length === 0) {
          this.spawnMainPuck(false);
        }
      }
      return;
    }

    // Playing phase
    this.matchTime += SIM_DT;

    // Brief hit-stop on power-smash or goal impact for tactile crunch
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= SIM_DT;
      return;
    }

    // Bonus Multi-Puck spawner
    if (this.config.multiPuck) {
      const maxPucks = this.config.mode === 'frenzy' ? 4 : 3;
      if (this.pucks.length < maxPucks) {
        this.bonusPuckTimer -= SIM_DT;
        if (this.bonusPuckTimer <= 1.8 && this.bonusPuckTimer > 0) {
          this.bonusWarn = clamp(1 - this.bonusPuckTimer / 1.8, 0, 1);
        } else {
          this.bonusWarn = 0;
        }
        if (this.bonusPuckTimer <= 0) {
          this.spawnBonusPuck();
          this.bonusWarn = 0;
          this.bonusPuckTimer = this.config.mode === 'frenzy' ? 7.5 : 14.5;
        }
      } else {
        this.bonusWarn = 0;
      }
    }

    // Ensure at least 1 puck is always in play
    if (this.pucks.length === 0) {
      this.spawnMainPuck(false);
    }

    // 4x physics sub-stepping per 60Hz tick so supersonic pucks NEVER tunnel
    for (let s = 0; s < SUBSTEPS; s++) {
      this.substep(SUB_DT);
      if (this.phase !== 'playing') break;
    }
  }

  private getEffectiveInput(p: SimPlayer): ClientInputState {
    if (p.isBot) {
      if (this.config.mode === 'classic') {
        return computeClassicAiInput(p, this.pucks, this.matchTime);
      }
      return computePolygonAiInput(p, this.edges[p.slotIndex], this.pucks, this.matchTime);
    }
    return (
      this.inputs.get(p.id) ?? {
        mx: p.x,
        my: p.y,
        pm: false,
        ax: 0,
        ay: 0,
        sm: false,
        seq: 0
      }
    );
  }

  private stepPaddlesOnly(dt: number): void {
    for (const p of this.players) {
      if (p.eliminated) continue;
      this.updatePlayer(p, dt);
    }
  }

  private updatePlayer(p: SimPlayer, dt: number): void {
    const profile = SPEED_PROFILES[this.config.puckSpeed];
    const inp = this.getEffectiveInput(p);

    if (p.smashCooldown > 0) {
      p.smashCooldown = Math.max(0, p.smashCooldown - dt);
    }
    if (p.lungeTimer > 0) {
      p.lungeTimer = Math.max(0, p.lungeTimer - dt);
    }

    // Trigger Power-Smash on rising edge
    const smashTrigger = inp.sm && !p.lastSmashHeld;
    p.lastSmashHeld = inp.sm;

    if (smashTrigger && p.smashCooldown <= 0 && this.phase === 'playing') {
      p.lungeTimer = p.lungeDuration;
      p.smashCooldown = p.smashCooldownMax;
      this.pushEvent({
        ty: 'smash',
        x: p.x,
        y: p.y,
        cl: p.color,
        v: 0.45
      });
    }

    if (this.config.mode === 'classic') {
      const isLeft = p.slotIndex === 0;
      const minX = isLeft ? -CLASSIC_HALF_W + CLASSIC_MALLET_R + 6 : CLASSIC_MALLET_R + 6;
      const maxX = isLeft ? -CLASSIC_MALLET_R - 6 : CLASSIC_HALF_W - CLASSIC_MALLET_R - 6;
      const minY = -CLASSIC_HALF_H + CLASSIC_MALLET_R + 6;
      const maxY = CLASSIC_HALF_H - CLASSIC_MALLET_R - 6;

      let targetX = p.x;
      let targetY = p.y;

      const hasKey = Math.abs(inp.ax) > 0.05 || Math.abs(inp.ay) > 0.05;
      if (hasKey) {
        const keySpeed = profile.paddleSpeed * (p.lungeTimer > 0 ? 1.45 : 1.0);
        targetX = p.x + inp.ax * keySpeed * dt;
        targetY = p.y + inp.ay * keySpeed * dt;
      } else if (inp.pm) {
        const dx = clamp(inp.mx, minX, maxX) - p.x;
        const dy = clamp(inp.my, minY, maxY) - p.y;
        const dist = Math.hypot(dx, dy);
        const maxStep = profile.paddleSpeed * (p.lungeTimer > 0 ? 1.6 : 1.25) * dt;
        if (dist > maxStep && dist > 0.001) {
          targetX = p.x + (dx / dist) * maxStep;
          targetY = p.y + (dy / dist) * maxStep;
        } else {
          targetX = p.x + dx;
          targetY = p.y + dy;
        }
      }

      // Forward lunge impulse in 1v1 Classic during smash
      if (p.lungeTimer > p.lungeDuration * 0.45) {
        targetX += (isLeft ? 1 : -1) * 520 * dt;
      }

      targetX = clamp(targetX, minX, maxX);
      targetY = clamp(targetY, minY, maxY);

      p.vx = (targetX - p.x) / dt;
      p.vy = (targetY - p.y) / dt;
      p.x = targetX;
      p.y = targetY;
    } else {
      const edge = this.edges[p.slotIndex];
      const maxSlide = Math.max(8, edge.length * 0.5 - p.paddleHalfLen - 10);
      let nextSlide = p.slide;

      const hasKey = Math.abs(inp.ax) > 0.05 || Math.abs(inp.ay) > 0.05;
      if (hasKey) {
        let dir = 0;
        if (Math.abs(edge.tx) >= 0.35) {
          dir = inp.ax * Math.sign(edge.tx) + inp.ay * edge.ty * 0.5;
        } else {
          // Nearly vertical edge: allow both W/S and A/D
          dir = inp.ay * Math.sign(edge.ty || 1) + inp.ax * (edge.ty >= 0 ? 1 : -1) * 0.85;
        }
        dir = clamp(dir, -1, 1);
        nextSlide = p.slide + dir * profile.paddleSpeed * 0.92 * dt;
      } else if (inp.pm) {
        const proj = (inp.mx - edge.mx) * edge.tx + (inp.my - edge.my) * edge.ty;
        const clampedTarget = clamp(proj, -maxSlide, maxSlide);
        const diff = clampedTarget - p.slide;
        const maxStep = profile.paddleSpeed * 1.35 * dt;
        if (Math.abs(diff) > maxStep) {
          nextSlide = p.slide + Math.sign(diff) * maxStep;
        } else {
          nextSlide = clampedTarget;
        }
      }

      nextSlide = clamp(nextSlide, -maxSlide, maxSlide);
      p.slideVel = (nextSlide - p.slide) / dt;
      p.slide = nextSlide;

      const lungePhase = p.lungeTimer > 0 ? 1 - p.lungeTimer / p.lungeDuration : 0;
      const lungeOffset = p.lungeTimer > 0 ? Math.sin(lungePhase * Math.PI) * 40 : 0;

      const prevX = p.x;
      const prevY = p.y;
      p.x = edge.mx + edge.tx * p.slide + edge.nx * (POLY_PADDLE_INSET + lungeOffset);
      p.y = edge.my + edge.ty * p.slide + edge.ny * (POLY_PADDLE_INSET + lungeOffset);
      p.vx = (p.x - prevX) / dt;
      p.vy = (p.y - prevY) / dt;
    }
  }

  private substep(dt: number): void {
    const profile = SPEED_PROFILES[this.config.puckSpeed];

    // 1. Update all active paddles
    for (const p of this.players) {
      if (p.eliminated) continue;
      this.updatePlayer(p, dt);
    }

    // 2. Integrate pucks (Magnus spin curve + ultra-low air-table friction)
    for (const puck of this.pucks) {
      if (puck.superTimer > 0) {
        puck.superTimer = Math.max(0, puck.superTimer - dt);
      }

      const spdBefore = Math.hypot(puck.vx, puck.vy);
      if (spdBefore > 1 && Math.abs(puck.spin) > 0.05) {
        // Magnus lateral curve
        const curve = puck.spin * 0.24 * dt;
        const nvx = puck.vx - puck.vy * curve;
        const nvy = puck.vy + puck.vx * curve;
        const nSpd = Math.hypot(nvx, nvy);
        if (nSpd > 0.001) {
          puck.vx = (nvx / nSpd) * spdBefore;
          puck.vy = (nvy / nSpd) * spdBefore;
        }
        puck.spin *= Math.pow(0.42, dt);
      }

      // Friction
      const dragPow = Math.pow(profile.drag, dt * 60);
      puck.vx *= dragPow;
      puck.vy *= dragPow;

      // Clamp speed floor and ceiling
      let spd = Math.hypot(puck.vx, puck.vy);
      if (spd > profile.maxSpeed) {
        const s = profile.maxSpeed / spd;
        puck.vx *= s;
        puck.vy *= s;
        spd = profile.maxSpeed;
      } else if (spd < profile.minSpeed) {
        puck.stallTimer += dt;
        if (spd > 1) {
          const boost = lerp(spd, profile.minSpeed, dt * 1.4) / spd;
          puck.vx *= boost;
          puck.vy *= boost;
        } else if (puck.stallTimer > 0.6) {
          const a = Math.random() * Math.PI * 2;
          puck.vx = Math.cos(a) * profile.minSpeed;
          puck.vy = Math.sin(a) * profile.minSpeed;
          puck.stallTimer = 0;
        }
      } else {
        puck.stallTimer = 0;
      }

      puck.x += puck.vx * dt;
      puck.y += puck.vy * dt;
    }

    // 3. Puck-vs-Paddle collisions
    for (const puck of this.pucks) {
      for (const p of this.players) {
        if (p.eliminated) continue;
        if (this.config.mode === 'classic') {
          this.collidePuckClassicMallet(puck, p);
        } else {
          this.collidePuckPolygonPaddle(puck, p, this.edges[p.slotIndex]);
        }
      }
    }

    // 4. Puck-vs-Puck elastic collisions (Multi-Puck)
    for (let i = 0; i < this.pucks.length; i++) {
      for (let j = i + 1; j < this.pucks.length; j++) {
        this.collidePuckVsPuck(this.pucks[i], this.pucks[j]);
      }
    }

    // 5. Arena walls & Goal detection
    for (let i = this.pucks.length - 1; i >= 0; i--) {
      const puck = this.pucks[i];
      if (this.config.mode === 'classic') {
        const scoredSide = this.collideClassicArena(puck);
        if (scoredSide !== 0) {
          this.handleClassicGoal(puck, i, scoredSide);
          if (this.phase !== 'playing') return;
        }
      } else {
        const concededSlot = this.collidePolygonArena(puck);
        if (concededSlot !== -1) {
          this.handlePolygonGoal(puck, i, concededSlot);
          if (this.phase !== 'playing') return;
        }
      }
    }
  }

  private collidePuckClassicMallet(puck: SimPuck, p: SimPlayer): void {
    const profile = SPEED_PROFILES[this.config.puckSpeed];
    const dx = puck.x - p.x;
    const dy = puck.y - p.y;
    const minDist = puck.r + CLASSIC_MALLET_R;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist || distSq < 1e-8) return;

    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;

    // Separate puck cleanly
    const overlap = minDist - dist;
    puck.x += nx * (overlap + 0.5);
    puck.y += ny * (overlap + 0.5);

    const rvx = puck.vx - p.vx;
    const rvy = puck.vy - p.vy;
    const velAlongN = rvx * nx + rvy * ny;

    const isSmashing = p.lungeTimer > 0;
    if (velAlongN < 0 || isSmashing) {
      const restitution = isSmashing ? 1.18 : 0.98;
      const j = -(1 + restitution) * Math.min(0, velAlongN);
      puck.vx += nx * j + p.vx * 0.38;
      puck.vy += ny * j + p.vy * 0.38;

      if (isSmashing) {
        puck.vx += nx * profile.smashBonus;
        puck.vy += ny * profile.smashBonus;
        puck.superTimer = 0.7;
        this.hitStopTimer = 0.042;
      }

      // Tangential spin from angled strike + mallet sweep
      const tx = -ny;
      const ty = nx;
      const tangVel = (p.vx - puck.vx) * tx + (p.vy - puck.vy) * ty;
      puck.spin = clamp(puck.spin + tangVel * 0.011, -11, 11);

      const spd = Math.hypot(puck.vx, puck.vy);
      if (spd < profile.serveSpeed * 0.85) {
        const s = (profile.serveSpeed * 0.85) / Math.max(1, spd);
        puck.vx *= s;
        puck.vy *= s;
      } else if (spd > profile.maxSpeed) {
        const s = profile.maxSpeed / spd;
        puck.vx *= s;
        puck.vy *= s;
      }

      const kmh = Math.round(Math.hypot(puck.vx, puck.vy) * 0.145);
      if (kmh > this.topKmh) this.topKmh = kmh;

      if (puck.lastTouchedBy !== p.id) {
        p.saves++;
        puck.lastTouchedBy = p.id;
      }

      this.pushEvent({
        ty: isSmashing ? 'smash' : 'pad',
        x: p.x + nx * CLASSIC_MALLET_R,
        y: p.y + ny * CLASSIC_MALLET_R,
        cl: p.color,
        v: clamp(spd / profile.maxSpeed, 0.25, 1.3),
        tx: isSmashing ? `SMASH ${kmh} KM/H!` : undefined
      });
    }
  }

  private collidePuckPolygonPaddle(puck: SimPuck, p: SimPlayer, edge: PolygonEdge): void {
    const profile = SPEED_PROFILES[this.config.puckSpeed];
    const ax = p.x - edge.tx * p.paddleHalfLen;
    const ay = p.y - edge.ty * p.paddleHalfLen;
    const bx = p.x + edge.tx * p.paddleHalfLen;
    const by = p.y + edge.ty * p.paddleHalfLen;

    const cp = closestPointOnSegment(puck.x, puck.y, ax, ay, bx, by);
    const minDist = puck.r + POLY_PADDLE_THICKNESS * 0.5;
    if (cp.distSq >= minDist * minDist) return;

    const dist = Math.sqrt(cp.distSq);
    let nx = dist > 1e-5 ? (puck.x - cp.x) / dist : edge.nx;
    let ny = dist > 1e-5 ? (puck.y - cp.y) / dist : edge.ny;

    // Bias front-face hits slightly inward so shots launch cleanly into the polygon
    const dotIn = nx * edge.nx + ny * edge.ny;
    if (dotIn > 0.25) {
      const hitOffset = (cp.t - 0.5) * 2; // -1..1 along paddle face
      const steerX = edge.nx + edge.tx * hitOffset * 0.52;
      const steerY = edge.ny + edge.ty * hitOffset * 0.52;
      const sl = Math.hypot(steerX, steerY);
      nx = steerX / sl;
      ny = steerY / sl;
    }

    const overlap = minDist - dist;
    puck.x += nx * (overlap + 0.6);
    puck.y += ny * (overlap + 0.6);

    const rvx = puck.vx - p.vx;
    const rvy = puck.vy - p.vy;
    const velAlongN = rvx * nx + rvy * ny;
    const isSmashing = p.lungeTimer > 0;

    if (velAlongN < 0 || isSmashing) {
      const restitution = isSmashing ? 1.15 : 0.98;
      const j = -(1 + restitution) * Math.min(0, velAlongN);
      puck.vx += nx * j + edge.tx * p.slideVel * 0.34;
      puck.vy += ny * j + edge.ty * p.slideVel * 0.34;

      if (isSmashing) {
        puck.vx += nx * profile.smashBonus;
        puck.vy += ny * profile.smashBonus;
        puck.superTimer = 0.72;
        this.hitStopTimer = 0.04;
      }

      // Spin from paddle slide velocity + off-center strike
      const hitOffset = (cp.t - 0.5) * 2;
      puck.spin = clamp(puck.spin + p.slideVel * 0.0085 + hitOffset * (isSmashing ? 4.2 : 2.0), -11, 11);

      const spd = Math.hypot(puck.vx, puck.vy);
      const minLaunch = profile.serveSpeed * (isSmashing ? 1.2 : 0.9);
      if (spd < minLaunch) {
        const s = minLaunch / Math.max(1, spd);
        puck.vx *= s;
        puck.vy *= s;
      } else if (spd > profile.maxSpeed) {
        const s = profile.maxSpeed / spd;
        puck.vx *= s;
        puck.vy *= s;
      }

      const kmh = Math.round(Math.hypot(puck.vx, puck.vy) * 0.145);
      if (kmh > this.topKmh) this.topKmh = kmh;

      if (puck.lastTouchedBy !== p.id) {
        p.saves++;
        puck.lastTouchedBy = p.id;
      }

      this.pushEvent({
        ty: isSmashing ? 'smash' : 'pad',
        x: cp.x,
        y: cp.y,
        cl: p.color,
        v: clamp(spd / profile.maxSpeed, 0.25, 1.3),
        tx: isSmashing ? `SMASH ${kmh} KM/H!` : undefined
      });
    }
  }

  private collidePuckVsPuck(a: SimPuck, b: SimPuck): void {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const minDist = a.r + b.r;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist || distSq < 1e-8) return;

    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = (minDist - dist) * 0.5;
    a.x -= nx * overlap;
    a.y -= ny * overlap;
    b.x += nx * overlap;
    b.y += ny * overlap;

    const dvx = b.vx - a.vx;
    const dvy = b.vy - a.vy;
    const vn = dvx * nx + dvy * ny;
    if (vn < 0) {
      const imp = -vn * 0.96;
      a.vx -= nx * imp;
      a.vy -= ny * imp;
      b.vx += nx * imp;
      b.vy += ny * imp;
      this.pushEvent({
        ty: 'wall',
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
        cl: '#E2E8F0',
        v: 0.55
      });
    }
  }

  // Returns -1 if left player conceded, +1 if right player conceded, 0 otherwise
  private collideClassicArena(puck: SimPuck): -1 | 0 | 1 {
    const profile = SPEED_PROFILES[this.config.puckSpeed];
    const hw = CLASSIC_HALF_W;
    const hh = CLASSIC_HALF_H;
    const cr = CLASSIC_CORNER_R;

    // Top & bottom straight rails
    if (puck.y - puck.r < -hh) {
      puck.y = -hh + puck.r;
      puck.vy = Math.abs(puck.vy) * 0.96;
      this.pushEvent({ ty: 'wall', x: puck.x, y: -hh, cl: '#38BDF8', v: clamp(Math.abs(puck.vy) / profile.maxSpeed, 0.2, 1) });
    } else if (puck.y + puck.r > hh) {
      puck.y = hh - puck.r;
      puck.vy = -Math.abs(puck.vy) * 0.96;
      this.pushEvent({ ty: 'wall', x: puck.x, y: hh, cl: '#38BDF8', v: clamp(Math.abs(puck.vy) / profile.maxSpeed, 0.2, 1) });
    }

    // Rounded corners (4 corner centers)
    const inCornerX = Math.abs(puck.x) > hw - cr;
    const inCornerY = Math.abs(puck.y) > hh - cr;
    if (inCornerX && inCornerY) {
      const cx = Math.sign(puck.x) * (hw - cr);
      const cy = Math.sign(puck.y) * (hh - cr);
      const dx = puck.x - cx;
      const dy = puck.y - cy;
      const dist = Math.hypot(dx, dy);
      const maxR = cr - puck.r;
      if (dist > maxR && dist > 1e-5) {
        const nx = -dx / dist; // inward
        const ny = -dy / dist;
        puck.x = cx + (dx / dist) * maxR;
        puck.y = cy + (dy / dist) * maxR;
        const vn = puck.vx * nx + puck.vy * ny;
        if (vn < 0) {
          puck.vx -= 1.94 * vn * nx;
          puck.vy -= 1.94 * vn * ny;
          this.pushEvent({ ty: 'wall', x: puck.x, y: puck.y, cl: '#38BDF8', v: 0.65 });
        }
      }
    }

    // Goal post bumpers
    const postR = 9;
    const posts: [number, number][] = [
      [-hw, -CLASSIC_GOAL_HALF_H],
      [-hw, CLASSIC_GOAL_HALF_H],
      [hw, -CLASSIC_GOAL_HALF_H],
      [hw, CLASSIC_GOAL_HALF_H]
    ];
    for (const [px, py] of posts) {
      const dx = puck.x - px;
      const dy = puck.y - py;
      const minD = puck.r + postR;
      const dSq = dx * dx + dy * dy;
      if (dSq < minD * minD && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const ny = dy / d;
        puck.x = px + nx * minD;
        puck.y = py + ny * minD;
        const vn = puck.vx * nx + puck.vy * ny;
        if (vn < 0) {
          puck.vx -= 1.92 * vn * nx;
          puck.vy -= 1.92 * vn * ny;
          this.pushEvent({ ty: 'wall', x: px, y: py, cl: '#FACC15', v: 0.75 });
        }
      }
    }

    // Left / Right walls vs Goal openings
    const inGoalY = Math.abs(puck.y) < CLASSIC_GOAL_HALF_H - puck.r * 0.2;
    if (!inGoalY) {
      if (puck.x - puck.r < -hw) {
        puck.x = -hw + puck.r;
        puck.vx = Math.abs(puck.vx) * 0.96;
        this.pushEvent({ ty: 'wall', x: -hw, y: puck.y, cl: this.players[0]?.color ?? '#22D3EE', v: 0.6 });
      } else if (puck.x + puck.r > hw) {
        puck.x = hw - puck.r;
        puck.vx = -Math.abs(puck.vx) * 0.96;
        this.pushEvent({ ty: 'wall', x: hw, y: puck.y, cl: this.players[1]?.color ?? '#EC4899', v: 0.6 });
      }
    } else {
      if (puck.x < -hw - puck.r * 0.5) return -1;
      if (puck.x > hw + puck.r * 0.5) return 1;
    }

    return 0;
  }

  // Returns slotIndex of player who conceded a goal, or -1 if none
  private collidePolygonArena(puck: SimPuck): number {
    const profile = SPEED_PROFILES[this.config.puckSpeed];

    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const owner = this.players[i];
      const rx = puck.x - e.mx;
      const ry = puck.y - e.my;
      const distIn = rx * e.nx + ry * e.ny;
      const tang = rx * e.tx + ry * e.ty;

      if (owner.eliminated) {
        // Sealed solid neon bumper wall!
        if (distIn < puck.r) {
          const push = puck.r - distIn;
          puck.x += e.nx * push;
          puck.y += e.ny * push;
          const vn = puck.vx * e.nx + puck.vy * e.ny;
          if (vn < 0) {
            puck.vx -= 1.96 * vn * e.nx;
            puck.vy -= 1.96 * vn * e.ny;
            this.pushEvent({
              ty: 'sealed',
              x: puck.x - e.nx * puck.r,
              y: puck.y - e.ny * puck.r,
              cl: '#94A3B8',
              v: clamp(Math.abs(vn) / profile.maxSpeed, 0.25, 1)
            });
          }
        }
      } else {
        // Corner bumper posts on either side of the goal opening
        const postSegments: [number, number, number, number][] = [
          [e.x1, e.y1, e.gx1, e.gy1],
          [e.gx2, e.gy2, e.x2, e.y2]
        ];
        const postRadius = 7;
        for (const [ax, ay, bx, by] of postSegments) {
          const cp = closestPointOnSegment(puck.x, puck.y, ax, ay, bx, by);
          const minD = puck.r + postRadius;
          if (cp.distSq < minD * minD && cp.distSq > 1e-6) {
            const d = Math.sqrt(cp.distSq);
            const nx = (puck.x - cp.x) / d;
            const ny = (puck.y - cp.y) / d;
            puck.x = cp.x + nx * minD;
            puck.y = cp.y + ny * minD;
            const vn = puck.vx * nx + puck.vy * ny;
            if (vn < 0) {
              puck.vx -= 1.95 * vn * nx;
              puck.vy -= 1.95 * vn * ny;
              this.pushEvent({
                ty: 'wall',
                x: cp.x,
                y: cp.y,
                cl: owner.color,
                v: clamp(Math.abs(vn) / profile.maxSpeed, 0.25, 1)
              });
            }
          }
        }

        // Goal crossing check inside goal opening
        if (Math.abs(tang) < e.goalHalfLen + puck.r * 0.2 && distIn < -puck.r * 0.55) {
          return i;
        }
      }
    }

    return -1;
  }

  private handleClassicGoal(puck: SimPuck, puckIndex: number, concededSide: -1 | 1): void {
    const scorer = concededSide === -1 ? this.players[1] : this.players[0];
    const pts = puck.kind === 1 ? 2 : 1;
    scorer.score += pts;
    scorer.goals += pts;

    this.pushEvent({
      ty: 'goal',
      x: puck.x,
      y: puck.y,
      cl: scorer.color,
      v: pts,
      tx: pts === 2 ? `GOLDEN GOAL +2!` : `GOAL!`
    });

    this.pucks.splice(puckIndex, 1);
    this.pendingServeDir = concededSide; // Serve toward the player who conceded

    if (scorer.score >= this.config.scoreLimit) {
      this.phase = 'gameover';
      this.winnerId = scorer.id;
      this.goalBanner = {
        title: `${scorer.name} WINS!`,
        subtitle: `Final Score ${this.players[0].score} – ${this.players[1].score}`,
        color: scorer.color,
        timer: 99
      };
      this.pushEvent({ ty: 'win', x: 0, y: 0, cl: scorer.color, tx: `${scorer.name} WINS!` });
      return;
    }

    this.goalBanner = {
      title: pts === 2 ? `GOLDEN GOAL! +2` : `GOAL — ${scorer.name}!`,
      subtitle: `${this.players[0].name} ${this.players[0].score} – ${this.players[1].score} ${this.players[1].name}`,
      color: scorer.color,
      timer: 1.5
    };

    // Only pause for goal celebration if no bonus pucks remain in play
    if (this.pucks.length === 0) {
      this.phase = 'goal';
      this.goalPauseTimer = 1.25;
    } else {
      this.hitStopTimer = 0.08;
    }
  }

  private handlePolygonGoal(puck: SimPuck, puckIndex: number, concededSlot: number): void {
    const defender = this.players[concededSlot];
    const damage = puck.kind === 1 ? 2 : 1;
    defender.score = Math.max(0, defender.score - damage);

    const scorer =
      puck.lastTouchedBy && puck.lastTouchedBy !== defender.id
        ? this.players.find((pl) => pl.id === puck.lastTouchedBy)
        : undefined;
    if (scorer) {
      scorer.goals += damage;
    }

    const edge = this.edges[concededSlot];
    const eliminatedNow = defender.score <= 0 && !defender.eliminated;
    if (eliminatedNow) {
      defender.eliminated = true;
      this.pushEvent({
        ty: 'elim',
        x: edge.mx,
        y: edge.my,
        cl: defender.color,
        tx: `${defender.name} WALL SEALED!`
      });
    } else {
      this.pushEvent({
        ty: 'goal',
        x: edge.mx,
        y: edge.my,
        cl: scorer?.color ?? defender.color,
        v: damage,
        tx: damage === 2 ? `-${damage} LIVES!` : `GOAL!`
      });
    }

    this.pucks.splice(puckIndex, 1);

    // Check remaining alive players
    const alive = this.players.filter((pl) => !pl.eliminated);
    if (alive.length <= 1) {
      const champ = alive[0] ?? scorer ?? this.players[0];
      this.phase = 'gameover';
      this.winnerId = champ.id;
      this.goalBanner = {
        title: `${champ.name} IS CHAMPION!`,
        subtitle: `Last Wall Standing • ${champ.goals} Goals`,
        color: champ.color,
        timer: 99
      };
      this.pushEvent({ ty: 'win', x: 0, y: 0, cl: champ.color, tx: `${champ.name} WINS!` });
      return;
    }

    this.goalBanner = {
      title: eliminatedNow
        ? `${defender.name} ELIMINATED!`
        : scorer
          ? `${scorer.name} SCORES ON ${defender.name}!`
          : `${defender.name} CONCEDES!`,
      subtitle: eliminatedNow
        ? `Wall sealed into neon bumper • ${alive.length} remaining`
        : `${defender.score} ${defender.score === 1 ? 'life' : 'lives'} left`,
      color: eliminatedNow ? defender.color : scorer?.color ?? defender.color,
      timer: 1.45
    };

    if (this.pucks.length === 0) {
      this.phase = 'goal';
      this.goalPauseTimer = eliminatedNow ? 1.35 : 0.95;
    } else {
      this.hitStopTimer = 0.07;
    }
  }

  private checkAllHumansEliminated(): boolean {
    if (this.config.mode === 'classic') return false;
    if (this.phase !== 'playing' && this.phase !== 'goal') return false;

    const humans = this.players.filter((pl) => !pl.isBot);
    const aliveHumans = humans.filter((pl) => !pl.eliminated);
    const alive = this.players.filter((pl) => !pl.eliminated);

    if (humans.length > 0 && aliveHumans.length === 0 && alive.length > 1) {
      this.humanElimTimer += SIM_DT;
      if (this.humanElimTimer >= 0.95) {
        this.humanElimTimer = 0;
        const champ = [...alive].sort(
          (a, b) => b.score - a.score || b.goals - a.goals || b.saves - a.saves
        )[0];
        this.phase = 'gameover';
        this.winnerId = champ.id;
        this.pucks = [];
        this.goalBanner = {
          title: `${champ.name} IS CHAMPION!`,
          subtitle: `All players eliminated · ${champ.score} ${champ.score === 1 ? 'life' : 'lives'} · ${champ.goals} Goals`,
          color: champ.color,
          timer: 99
        };
        this.pushEvent({ ty: 'win', x: 0, y: 0, cl: champ.color, tx: `${champ.name} WINS!` });
        return true;
      }
    } else {
      this.humanElimTimer = 0;
    }
    return false;
  }

  public getSnapshot(): HostSnapshotPacket {
    const ps: SnapPlayer[] = this.players.map((p) => ({
      id: p.id,
      nm: p.name,
      cl: p.color,
      bt: p.isBot ? 1 : 0,
      si: p.slotIndex,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      sl: Math.round(p.slide * 10) / 10,
      ln: p.lungeTimer > 0 ? Math.round((p.lungeTimer / p.lungeDuration) * 100) / 100 : 0,
      cd: p.smashCooldown > 0 ? Math.round((p.smashCooldown / p.smashCooldownMax) * 100) / 100 : 0,
      sc: p.score,
      gl: p.goals,
      sv: p.saves,
      el: p.eliminated ? 1 : 0,
      hl: Math.round(p.paddleHalfLen)
    }));

    const pk: SnapPuck[] = this.pucks.map((puck) => ({
      id: puck.id,
      x: Math.round(puck.x * 10) / 10,
      y: Math.round(puck.y * 10) / 10,
      vx: Math.round(puck.vx),
      vy: Math.round(puck.vy),
      r: puck.r,
      sp: Math.round(puck.spin * 100) / 100,
      kd: puck.kind,
      lc: puck.lastTouchedBy,
      sm: Math.round(puck.superTimer * 100) / 100
    }));

    const ev = this.recentEvents.length > 0 ? [...this.recentEvents] : [];
    this.recentEvents.length = 0;

    return {
      t: 'ah:snap',
      tk: this.tickCount,
      ph: this.phase,
      md: this.config.mode,
      sl: this.config.scoreLimit,
      sp: this.config.puckSpeed,
      mp: this.config.multiPuck ? 1 : 0,
      tm: Math.round(this.matchTime * 10) / 10,
      cd: Math.round(this.countdown * 10) / 10,
      ns: this.sides,
      ps,
      pk,
      ev,
      gb: this.goalBanner ? { ...this.goalBanner } : null,
      wn: this.winnerId,
      topKmh: this.topKmh,
      warn: Math.round(this.bonusWarn * 100) / 100
    };
  }
}

export function interpolateSnapshots(
  prev: HostSnapshotPacket | null,
  curr: HostSnapshotPacket,
  alpha: number
): HostSnapshotPacket {
  if (!prev || prev.tk >= curr.tk || prev.md !== curr.md || prev.ns !== curr.ns) {
    return curr;
  }
  const t = clamp(alpha, 0, 1);

  const prevPlayers = new Map<string, SnapPlayer>();
  for (const p of prev.ps) prevPlayers.set(p.id, p);

  const ps: SnapPlayer[] = curr.ps.map((cp) => {
    const pp = prevPlayers.get(cp.id);
    if (!pp) return cp;
    return {
      ...cp,
      x: lerp(pp.x, cp.x, t),
      y: lerp(pp.y, cp.y, t),
      sl: lerp(pp.sl, cp.sl, t),
      ln: lerp(pp.ln, cp.ln, t)
    };
  });

  const prevPucks = new Map<number, SnapPuck>();
  for (const p of prev.pk) prevPucks.set(p.id, p);

  const pk: SnapPuck[] = curr.pk.map((cp) => {
    const pp = prevPucks.get(cp.id);
    if (!pp) return cp;
    // Avoid interpolating across a reset teleport
    if (Math.hypot(cp.x - pp.x, cp.y - pp.y) > 260) return cp;
    return {
      ...cp,
      x: lerp(pp.x, cp.x, t),
      y: lerp(pp.y, cp.y, t)
    };
  });

  return {
    ...curr,
    ps,
    pk
  };
}
