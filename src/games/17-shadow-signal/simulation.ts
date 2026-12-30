import type { LobbyPlayer } from '@shared/types';
import { getRoomNameAt, getStationMap } from './stationMap';
import type {
  ClientActionPacket,
  ClientInputPacket,
  DeadBody,
  EjectionState,
  EventPacket,
  GameConfig,
  GamePhase,
  MeetingState,
  PlayerState,
  SabotageState,
  SnapshotPacket,
  StationMapData,
  Waypoint
} from './types';
import { hasLineOfSight, resolveCircleWallCollisions } from './visibility';

const PLAYER_RADIUS = 17;
const BASE_SPEED = 215;
const GHOST_SPEED = 250;
const KILL_RANGE = 82;
const REPORT_RANGE = 115;
const EMERGENCY_RANGE = 96;
const VENT_RANGE = 68;
const REACTOR_HOLD_RANGE = 76;
const REACTOR_SOLO_SECONDS = 3.2;

const SUIT_PALETTE = [
  '#EF4444', // Crimson
  '#38BDF8', // Cyan
  '#34D399', // Emerald
  '#F59E0B', // Amber
  '#A78BFA', // Violet
  '#FB7185', // Rose
  '#22D3EE', // Teal
  '#FACC15', // Gold
  '#60A5FA', // Cobalt
  '#F97316'  // Orange
];

const BOT_NAMES = [
  'NOVA',
  'ORION',
  'VEGA',
  'LYRA',
  'CYGNUS',
  'DRACO',
  'KAIROS',
  'SOLIS',
  'ALTAIR',
  'MIRA'
];

interface BotBrain {
  path: string[];
  targetX: number;
  targetY: number;
  targetKind: 'task' | 'wander' | 'hunt' | 'fix-sabotage' | 'idle';
  targetTaskId: string | null;
  targetPanelId: string | null;
  pauseTimer: number;
  repathTimer: number;
  suspicion: Record<string, number>;
  lastRoom: string;
  hasSpokenInMeeting: boolean;
  meetingSpeakAt: number;
  meetingVoteAt: number;
  ventExitTimer: number;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function findNearestWaypoint(map: StationMapData, x: number, y: number): Waypoint {
  let best = map.waypoints[0];
  let bestD = Infinity;
  for (const wp of map.waypoints) {
    const d = (wp.x - x) ** 2 + (wp.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = wp;
    }
  }
  return best;
}

function bfsWaypoints(map: StationMapData, startId: string, goalId: string): string[] {
  if (startId === goalId) return [startId];
  const queue: string[] = [startId];
  const parent = new Map<string, string | null>();
  parent.set(startId, null);
  const byId = new Map<string, Waypoint>();
  for (const wp of map.waypoints) byId.set(wp.id, wp);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === goalId) break;
    const node = byId.get(cur);
    if (!node) continue;
    for (const next of node.neighbors) {
      if (!parent.has(next)) {
        parent.set(next, cur);
        queue.push(next);
      }
    }
  }

  if (!parent.has(goalId)) return [goalId];
  const path: string[] = [];
  let cur: string | null = goalId;
  while (cur) {
    path.push(cur);
    cur = parent.get(cur) ?? null;
  }
  path.reverse();
  return path;
}

export class ShadowSignalSimulation {
  readonly map: StationMapData;
  readonly config: GameConfig;
  private lobbyPlayers: LobbyPlayer[];
  private onEvent: (ev: EventPacket) => void;

  private tick = 0;
  private phase: GamePhase = 'role-reveal';
  private phaseTimer = 3.2;
  private winner: 'crewmates' | 'impostors' | null = null;
  private winReason = '';

  private players: PlayerState[] = [];
  private bodies: DeadBody[] = [];
  private inputs = new Map<string, ClientInputPacket>();
  private brains = new Map<string, BotBrain>();

  private sabotage: SabotageState = {
    type: 'none',
    timer: 0,
    cooldown: 16,
    reactorHoldProgress: 0
  };
  private emergencyCooldown = 14;
  private meeting: MeetingState | null = null;
  private ejection: EjectionState | null = null;
  private nextBodySeq = 1;
  private nextChatSeq = 1;

  constructor(
    lobbyPlayers: LobbyPlayer[],
    config: GameConfig,
    onEvent: (ev: EventPacket) => void
  ) {
    this.map = getStationMap();
    this.config = config;
    this.lobbyPlayers = lobbyPlayers;
    this.onEvent = onEvent;
    this.resetMatch();
  }

  updateLobbyPlayers(lobbyPlayers: LobbyPlayer[]): void {
    this.lobbyPlayers = lobbyPlayers;
    const byId = new Map(lobbyPlayers.map((lp) => [lp.id, lp]));
    let changed = false;
    for (const p of this.players) {
      if (p.isBot) continue;
      const lp = byId.get(p.id);
      const nowDisconnected = !lp || Boolean(lp.disconnected);
      if (Boolean(p.disconnected) !== nowDisconnected) {
        p.disconnected = nowDisconnected;
        changed = true;
        if (nowDisconnected) {
          // Freeze movement & reactor hold while offline; preserve role, tasks, alive/ghost, position
          this.inputs.delete(p.id);
          p.vx = 0;
          p.vy = 0;
          p.holdingReactorPanelId = null;
        }
      }
      if (lp && !nowDisconnected) {
        p.name = lp.name.slice(0, 14);
      }
    }
    if (changed && this.phase === 'playing') {
      this.checkWinConditions();
    }
  }

  resetMatch(): void {
    this.tick = 0;
    this.phase = 'role-reveal';
    this.phaseTimer = 3.2;
    this.winner = null;
    this.winReason = '';
    this.bodies = [];
    this.meeting = null;
    this.ejection = null;
    this.inputs.clear();
    this.brains.clear();
    this.sabotage = {
      type: 'none',
      timer: 0,
      cooldown: 16,
      reactorHoldProgress: 0
    };
    this.emergencyCooldown = 14;

    const humans = this.lobbyPlayers.filter((p) => !p.isBot);
    const desiredTotal =
      this.config.mode === '2-Impostor Chaos'
        ? Math.max(humans.length, 8)
        : Math.max(humans.length, 7);
    const totalCount = Math.min(10, Math.max(6, desiredTotal));

    const usedColors = new Set<string>();
    const pickColor = (preferred?: string): string => {
      if (preferred && !usedColors.has(preferred)) {
        usedColors.add(preferred);
        return preferred;
      }
      for (const c of SUIT_PALETTE) {
        if (!usedColors.has(c)) {
          usedColors.add(c);
          return c;
        }
      }
      return SUIT_PALETTE[usedColors.size % SUIT_PALETTE.length];
    };

    const roster: Array<{ id: string; name: string; color: string; isBot: boolean; disconnected: boolean }> = [];
    for (const h of humans) {
      roster.push({
        id: h.id,
        name: h.name.slice(0, 14),
        color: pickColor(h.avatarColor),
        isBot: false,
        disconnected: Boolean(h.disconnected)
      });
    }

    const usedNames = new Set(roster.map((r) => r.name.toUpperCase()));
    let botIdx = 0;
    while (roster.length < totalCount) {
      const candidate = BOT_NAMES[botIdx % BOT_NAMES.length];
      botIdx++;
      const name = usedNames.has(candidate) ? `${candidate}-${botIdx}` : candidate;
      usedNames.add(name);
      roster.push({
        id: `bot-${roster.length + 1}`,
        name,
        color: pickColor(),
        isBot: true,
        disconnected: false
      });
    }

    // Determine impostor count
    let requestedImp = this.config.impostors;
    if (this.config.mode === '2-Impostor Chaos') {
      requestedImp = Math.max(2, requestedImp);
    }
    const maxSafeImp = Math.max(1, Math.floor((roster.length - 1) / 2));
    const impostorCount = Math.max(1, Math.min(requestedImp, maxSafeImp));

    const indices = shuffle(roster.map((_, i) => i));
    const impostorSet = new Set(indices.slice(0, impostorCount));

    const tasksPerCrew = this.config.mode === 'Speed Tasks' ? 3 : 4;
    const allTaskIds = this.map.tasks.map((t) => t.id);

    const eb = this.map.emergencyButton;
    const spawnR = 108;

    this.players = roster.map((r, i) => {
      const angle = (i / roster.length) * Math.PI * 2 - Math.PI / 2;
      const sx = eb.x + Math.cos(angle) * spawnR;
      const sy = eb.y + Math.sin(angle) * spawnR;
      const role = impostorSet.has(i) ? 'impostor' : 'crewmate';
      const assignedTaskIds =
        role === 'crewmate' ? shuffle(allTaskIds).slice(0, tasksPerCrew) : [];

      if (r.isBot) {
        this.brains.set(r.id, {
          path: [],
          targetX: sx,
          targetY: sy,
          targetKind: 'idle',
          targetTaskId: null,
          targetPanelId: null,
          pauseTimer: 0.6 + Math.random() * 1.1,
          repathTimer: 0,
          suspicion: {},
          lastRoom: 'BRIDGE',
          hasSpokenInMeeting: false,
          meetingSpeakAt: 0,
          meetingVoteAt: 0,
          ventExitTimer: 0
        });
      }

      return {
        id: r.id,
        name: r.name,
        color: r.color,
        isBot: r.isBot,
        disconnected: r.disconnected,
        role,
        alive: true,
        x: sx,
        y: sy,
        vx: 0,
        vy: 0,
        facing: Math.cos(angle) >= 0 ? 1 : -1,
        walkPhase: 0,
        inVentId: null,
        killCooldown: Math.max(8, this.config.killCooldown * 0.65),
        emergencyUsesLeft: 1,
        assignedTaskIds,
        completedTaskIds: [],
        holdingReactorPanelId: null
      };
    });
  }

  applyClientInput(playerId: string, input: ClientInputPacket): void {
    this.inputs.set(playerId, input);
  }

  applyClientAction(playerId: string, action: ClientActionPacket): void {
    if (action.action === 'restart') {
      this.resetMatch();
      return;
    }

    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;

    if (this.phase === 'meeting') {
      if (action.action === 'vote') {
        this.castVote(player, action.targetId);
      } else if (action.action === 'chat') {
        this.addMeetingChat(player, action.text);
      }
      return;
    }

    if (this.phase !== 'playing') return;

    switch (action.action) {
      case 'complete-task':
        this.completeTask(player, action.taskId);
        break;
      case 'fix-lights':
        this.fixLights(player);
        break;
      case 'kill':
        this.tryKill(player, action.targetId);
        break;
      case 'report':
        this.tryReportBody(player);
        break;
      case 'emergency':
        this.tryEmergencyMeeting(player);
        break;
      case 'sabotage':
        this.tryStartSabotage(player, action.sabotageType);
        break;
      case 'vent-toggle':
        this.tryVentToggle(player);
        break;
      case 'vent-move':
        this.tryVentMove(player, action.ventId);
        break;
    }
  }

  step(dt: number): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.tick++;

    if (this.phase === 'role-reveal') {
      this.phaseTimer -= clampedDt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.phaseTimer = 0;
      }
      return;
    }

    if (this.phase === 'meeting') {
      this.stepMeeting(clampedDt);
      return;
    }

    if (this.phase === 'ejection') {
      if (this.ejection) {
        this.ejection.timeLeft -= clampedDt;
        if (this.ejection.timeLeft <= 0) {
          this.ejection = null;
          if (!this.checkWinConditions()) {
            this.phase = 'playing';
            this.emergencyCooldown = 16;
            for (const p of this.players) {
              if (p.role === 'impostor' && p.alive) {
                p.killCooldown = Math.max(p.killCooldown, this.config.killCooldown * 0.75);
              }
            }
          }
        }
      }
      return;
    }

    if (this.phase === 'gameover') return;

    // --- PLAYING PHASE ---
    if (this.emergencyCooldown > 0) {
      this.emergencyCooldown = Math.max(0, this.emergencyCooldown - clampedDt);
    }
    if (this.sabotage.cooldown > 0 && this.sabotage.type === 'none') {
      this.sabotage.cooldown = Math.max(0, this.sabotage.cooldown - clampedDt);
    }

    const speedMult = this.config.mode === 'Speed Tasks' ? 1.15 : 1.0;

    // Update all players
    for (const p of this.players) {
      if (p.killCooldown > 0 && p.alive && p.role === 'impostor') {
        p.killCooldown = Math.max(0, p.killCooldown - clampedDt);
      }

      if (p.isBot) {
        this.stepBot(p, clampedDt, speedMult);
      } else {
        this.stepHuman(p, clampedDt, speedMult);
      }
    }

    // Update Reactor Meltdown sabotage
    if (this.sabotage.type === 'reactor') {
      this.sabotage.timer -= clampedDt;
      const topHolders = this.players.filter(
        (p) => p.alive && p.holdingReactorPanelId === 'sab-reactor-top'
      );
      const botHolders = this.players.filter(
        (p) => p.alive && p.holdingReactorPanelId === 'sab-reactor-bot'
      );
      const anyHolders = topHolders.length + botHolders.length;

      if (topHolders.length > 0 && botHolders.length > 0) {
        // Dual clamp instant stabilization!
        this.resolveSabotage('Reactor stabilized by dual clamps!');
      } else if (anyHolders > 0) {
        // Solo override hold (3.2s)
        this.sabotage.reactorHoldProgress = Math.min(
          1,
          this.sabotage.reactorHoldProgress + clampedDt / REACTOR_SOLO_SECONDS
        );
        if (this.sabotage.reactorHoldProgress >= 1) {
          this.resolveSabotage('Reactor stabilized via manual override!');
        }
      } else {
        this.sabotage.reactorHoldProgress = Math.max(
          0,
          this.sabotage.reactorHoldProgress - clampedDt * 0.4
        );
      }

      if (this.sabotage.type === 'reactor' && this.sabotage.timer <= 0) {
        this.finishGame('impostors', 'Reactor Meltdown destroyed the station!');
        return;
      }
    }

    this.checkWinConditions();
  }

  private stepHuman(p: PlayerState, dt: number, speedMult: number): void {
    if (p.disconnected) {
      p.vx = 0;
      p.vy = 0;
      p.holdingReactorPanelId = null;
      return;
    }
    const inp = this.inputs.get(p.id);
    if (p.inVentId) {
      p.vx = 0;
      p.vy = 0;
      p.holdingReactorPanelId = null;
      return;
    }

    let dx = inp?.dx ?? 0;
    let dy = inp?.dy ?? 0;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }

    const speed = (p.alive ? BASE_SPEED : GHOST_SPEED) * speedMult;
    p.vx = dx * speed;
    p.vy = dy * speed;

    if (Math.abs(dx) > 0.05) {
      p.facing = dx >= 0 ? 1 : -1;
    }
    if (len > 0.1) {
      p.walkPhase += dt * 11;
    }

    const nx = Math.max(40, Math.min(this.map.width - 40, p.x + p.vx * dt));
    const ny = Math.max(40, Math.min(this.map.height - 40, p.y + p.vy * dt));

    if (p.alive) {
      const resolved = resolveCircleWallCollisions(nx, ny, PLAYER_RADIUS, this.map.walls);
      p.x = resolved.x;
      p.y = resolved.y;
    } else {
      // Ghosts float through walls!
      p.x = nx;
      p.y = ny;
    }

    // Validate reactor clamp hold proximity
    p.holdingReactorPanelId = null;
    if (p.alive && this.sabotage.type === 'reactor' && inp?.holdingReactorPanelId) {
      const panel = this.map.sabotagePanels.find((sp) => sp.id === inp.holdingReactorPanelId);
      if (panel && Math.hypot(panel.x - p.x, panel.y - p.y) <= REACTOR_HOLD_RANGE) {
        p.holdingReactorPanelId = panel.id;
      }
    }
  }

  private stepBot(p: PlayerState, dt: number, speedMult: number): void {
    const brain = this.brains.get(p.id);
    if (!brain) return;

    brain.lastRoom = getRoomNameAt(this.map, p.x, p.y);
    p.holdingReactorPanelId = null;

    // Handle vented impostor bot
    if (p.inVentId) {
      brain.ventExitTimer -= dt;
      if (brain.ventExitTimer <= 0) {
        const curVent = this.map.vents.find((v) => v.id === p.inVentId);
        if (curVent && curVent.links.length > 0) {
          const destId = curVent.links[Math.floor(Math.random() * curVent.links.length)];
          const dest = this.map.vents.find((v) => v.id === destId);
          if (dest) {
            p.x = dest.x;
            p.y = dest.y;
          }
        }
        p.inVentId = null;
      }
      return;
    }

    // AI Perception: living bots look for bodies and witnesses
    if (p.alive) {
      const vision = p.role === 'impostor' ? 380 : this.sabotage.type === 'lights' ? 140 : 300;
      for (const body of this.bodies) {
        const d = Math.hypot(body.x - p.x, body.y - p.y);
        if (d < vision && hasLineOfSight(p.x, p.y, body.x, body.y, this.map.occlusionSegments)) {
          // Record anyone seen near the body as suspicious!
          for (const other of this.players) {
            if (!other.alive || other.id === p.id || other.inVentId) continue;
            const dBody = Math.hypot(other.x - body.x, other.y - body.y);
            if (dBody < 240 && hasLineOfSight(p.x, p.y, other.x, other.y, this.map.occlusionSegments)) {
              brain.suspicion[other.id] = (brain.suspicion[other.id] ?? 0) + 2.5;
            }
          }
          // Crewmates (and occasionally self-reporting impostors rarely) report bodies
          if (p.role === 'crewmate' && d < REPORT_RANGE + 75) {
            this.tryReportBody(p, body);
            return;
          } else if (p.role === 'crewmate' && d >= REPORT_RANGE + 75) {
            // Walk directly toward body to report it
            this.steerBotToward(p, body.x, body.y, dt, speedMult);
            return;
          }
        }
      }
    }

    // AI Impostor combat & sabotage logic
    if (p.alive && p.role === 'impostor') {
      // Occasionally trigger sabotage
      if (
        this.sabotage.type === 'none' &&
        this.sabotage.cooldown <= 0 &&
        Math.random() < dt * 0.08
      ) {
        const sabType = Math.random() < 0.58 ? 'lights' : 'reactor';
        this.tryStartSabotage(p, sabType);
      }

      // Check for isolated victim in kill range
      if (p.killCooldown <= 0) {
        const victims = this.players.filter(
          (o) => o.alive && o.role === 'crewmate' && Math.hypot(o.x - p.x, o.y - p.y) <= KILL_RANGE
        );
        if (victims.length > 0) {
          const target = victims[0];
          const witnesses = this.players.filter(
            (w) =>
              w.alive &&
              w.id !== p.id &&
              w.id !== target.id &&
              !w.inVentId &&
              w.role === 'crewmate' &&
              Math.hypot(w.x - p.x, w.y - p.y) < (this.sabotage.type === 'lights' ? 145 : 310) &&
              hasLineOfSight(w.x, w.y, p.x, p.y, this.map.occlusionSegments)
          );
          if (witnesses.length === 0) {
            this.tryKill(p, target.id);
            // Try to hop into nearby vent to escape!
            const nearVent = this.map.vents.find((v) => Math.hypot(v.x - p.x, v.y - p.y) < 120);
            if (nearVent && Math.random() < 0.65) {
              p.x = nearVent.x;
              p.y = nearVent.y;
              p.inVentId = nearVent.id;
              brain.ventExitTimer = 1.2 + Math.random() * 1.2;
            } else {
              brain.path = [];
              brain.targetKind = 'idle';
              brain.pauseTimer = 0.2;
            }
            return;
          }
        }
      }
    }

    // Pause timer (doing a task or waiting)
    if (brain.pauseTimer > 0) {
      brain.pauseTimer -= dt;
      p.vx = 0;
      p.vy = 0;
      if (brain.pauseTimer <= 0) {
        if (brain.targetKind === 'task' && brain.targetTaskId && p.role === 'crewmate') {
          this.completeTask(p, brain.targetTaskId);
        } else if (
          brain.targetKind === 'fix-sabotage' &&
          brain.targetPanelId === 'sab-lights' &&
          this.sabotage.type === 'lights' &&
          p.alive
        ) {
          this.fixLights(p);
        }
        brain.targetKind = 'idle';
        brain.targetTaskId = null;
        brain.targetPanelId = null;
      }
      return;
    }

    // Check if holding reactor panel
    if (
      p.alive &&
      this.sabotage.type === 'reactor' &&
      brain.targetKind === 'fix-sabotage' &&
      brain.targetPanelId
    ) {
      const panel = this.map.sabotagePanels.find((sp) => sp.id === brain.targetPanelId);
      if (panel && Math.hypot(panel.x - p.x, panel.y - p.y) <= REACTOR_HOLD_RANGE - 10) {
        p.vx = 0;
        p.vy = 0;
        p.holdingReactorPanelId = panel.id;
        return;
      }
    }

    // Pick a goal if idle or repath needed
    brain.repathTimer -= dt;
    const needsSabotageFix =
      p.alive &&
      p.role === 'crewmate' &&
      this.sabotage.type !== 'none' &&
      brain.targetKind !== 'fix-sabotage';

    if (brain.targetKind === 'idle' || needsSabotageFix || brain.repathTimer <= 0) {
      this.assignBotGoal(p, brain);
      brain.repathTimer = 4.5 + Math.random() * 2.5;
    }

    // Follow path
    if (brain.path.length > 0) {
      const nextWp = this.map.waypoints.find((w) => w.id === brain.path[0]);
      if (nextWp) {
        const d = Math.hypot(nextWp.x - p.x, nextWp.y - p.y);
        if (d < 28) {
          brain.path.shift();
        } else {
          this.steerBotToward(p, nextWp.x, nextWp.y, dt, speedMult);
          return;
        }
      } else {
        brain.path.shift();
      }
    }

    // Final approach to exact targetX, targetY
    const dGoal = Math.hypot(brain.targetX - p.x, brain.targetY - p.y);
    if (dGoal > 24) {
      this.steerBotToward(p, brain.targetX, brain.targetY, dt, speedMult);
    } else {
      p.vx = 0;
      p.vy = 0;
      if (brain.targetKind === 'task') {
        brain.pauseTimer = 2.0 + Math.random() * 1.4;
      } else if (brain.targetKind === 'fix-sabotage') {
        if (this.sabotage.type === 'lights') {
          brain.pauseTimer = 1.4;
        } else if (this.sabotage.type === 'reactor' && brain.targetPanelId) {
          p.holdingReactorPanelId = brain.targetPanelId;
        } else {
          brain.targetKind = 'idle';
        }
      } else {
        brain.pauseTimer = 0.6 + Math.random() * 1.2;
        brain.targetKind = 'idle';
      }
    }
  }

  private assignBotGoal(p: PlayerState, brain: BotBrain): void {
    // 1. Crewmates prioritize active sabotages
    if (p.alive && p.role === 'crewmate' && this.sabotage.type !== 'none') {
      if (this.sabotage.type === 'reactor') {
        const panels = this.map.sabotagePanels.filter((sp) => sp.type === 'reactor');
        const chosen = panels[Math.floor(Math.random() * panels.length)];
        this.setBotDestination(p, brain, chosen.x, chosen.y, 'fix-sabotage', null, chosen.id);
        return;
      }
      if (this.sabotage.type === 'lights' && Math.random() < 0.72) {
        const panel = this.map.sabotagePanels.find((sp) => sp.type === 'lights');
        if (panel) {
          this.setBotDestination(p, brain, panel.x, panel.y, 'fix-sabotage', null, panel.id);
          return;
        }
      }
    }

    // 2. Crewmates (including ghosts!) do assigned tasks
    if (p.role === 'crewmate') {
      const remaining = p.assignedTaskIds.filter((tid) => !p.completedTaskIds.includes(tid));
      if (remaining.length > 0) {
        const tid = remaining[Math.floor(Math.random() * remaining.length)];
        const station = this.map.tasks.find((t) => t.id === tid);
        if (station) {
          this.setBotDestination(p, brain, station.x, station.y, 'task', tid, null);
          return;
        }
      }
    }

    // 3. Impostors hunt isolated crewmates or fake tasks
    if (p.alive && p.role === 'impostor' && p.killCooldown <= 4 && Math.random() < 0.65) {
      const crew = this.players.filter((o) => o.alive && o.role === 'crewmate');
      if (crew.length > 0) {
        const victim = crew[Math.floor(Math.random() * crew.length)];
        this.setBotDestination(p, brain, victim.x, victim.y, 'hunt', null, null);
        return;
      }
    }

    // 4. Otherwise roam to a random task station or waypoint
    const station = this.map.tasks[Math.floor(Math.random() * this.map.tasks.length)];
    this.setBotDestination(
      p,
      brain,
      station.x,
      station.y,
      p.role === 'impostor' ? 'task' : 'wander',
      null,
      null
    );
  }

  private setBotDestination(
    p: PlayerState,
    brain: BotBrain,
    tx: number,
    ty: number,
    kind: BotBrain['targetKind'],
    taskId: string | null,
    panelId: string | null
  ): void {
    brain.targetX = tx;
    brain.targetY = ty;
    brain.targetKind = kind;
    brain.targetTaskId = taskId;
    brain.targetPanelId = panelId;

    if (!p.alive) {
      // Ghosts fly directly through walls
      brain.path = [];
      return;
    }

    const startWp = findNearestWaypoint(this.map, p.x, p.y);
    const goalWp = findNearestWaypoint(this.map, tx, ty);
    brain.path = bfsWaypoints(this.map, startWp.id, goalWp.id);
  }

  private steerBotToward(
    p: PlayerState,
    tx: number,
    ty: number,
    dt: number,
    speedMult: number
  ): void {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) {
      p.vx = 0;
      p.vy = 0;
      return;
    }
    const speed = (p.alive ? BASE_SPEED * 0.92 : GHOST_SPEED * 0.9) * speedMult;
    p.vx = (dx / dist) * speed;
    p.vy = (dy / dist) * speed;
    if (Math.abs(p.vx) > 8) {
      p.facing = p.vx >= 0 ? 1 : -1;
    }
    p.walkPhase += dt * 10;

    const nx = Math.max(40, Math.min(this.map.width - 40, p.x + p.vx * dt));
    const ny = Math.max(40, Math.min(this.map.height - 40, p.y + p.vy * dt));
    if (p.alive) {
      const resolved = resolveCircleWallCollisions(nx, ny, PLAYER_RADIUS, this.map.walls);
      p.x = resolved.x;
      p.y = resolved.y;
    } else {
      p.x = nx;
      p.y = ny;
    }
  }

  private completeTask(player: PlayerState, taskId: string): void {
    if (player.role !== 'crewmate') return;
    if (!player.assignedTaskIds.includes(taskId)) return;
    if (player.completedTaskIds.includes(taskId)) return;

    const station = this.map.tasks.find((t) => t.id === taskId);
    if (!station) return;
    if (Math.hypot(station.x - player.x, station.y - player.y) > 120) return;

    player.completedTaskIds.push(taskId);
    this.onEvent({
      type: 'ss-event',
      kind: 'task-done',
      actorId: player.id,
      message: `${station.label} completed`
    });
    this.checkWinConditions();
  }

  private fixLights(player: PlayerState): void {
    if (!player.alive || this.sabotage.type !== 'lights') return;
    const panel = this.map.sabotagePanels.find((sp) => sp.type === 'lights');
    if (!panel || Math.hypot(panel.x - player.x, panel.y - player.y) > 120) return;
    this.resolveSabotage('Station lights restored!');
  }

  private resolveSabotage(message: string): void {
    this.sabotage.type = 'none';
    this.sabotage.timer = 0;
    this.sabotage.reactorHoldProgress = 0;
    this.sabotage.cooldown = 24;
    for (const p of this.players) p.holdingReactorPanelId = null;
    this.onEvent({
      type: 'ss-event',
      kind: 'sabotage-fixed',
      message
    });
  }

  private tryStartSabotage(player: PlayerState, sabType: 'lights' | 'reactor'): void {
    if (!player.alive || player.role !== 'impostor') return;
    if (this.sabotage.type !== 'none' || this.sabotage.cooldown > 0) return;
    this.sabotage.type = sabType;
    this.sabotage.timer = sabType === 'reactor' ? 30 : 0;
    this.sabotage.reactorHoldProgress = 0;
    this.onEvent({
      type: 'ss-event',
      kind: 'sabotage-start',
      actorId: player.id,
      message:
        sabType === 'lights'
          ? 'LIGHTS SABOTAGED! Fix breakers in Electrical!'
          : 'REACTOR MELTDOWN! 30s to stabilize in Reactor!'
    });
  }

  private tryKill(killer: PlayerState, targetId?: string): void {
    if (!killer.alive || killer.role !== 'impostor' || killer.inVentId) return;
    if (killer.killCooldown > 0) return;

    let target: PlayerState | undefined;
    if (targetId) {
      target = this.players.find(
        (p) =>
          p.id === targetId &&
          p.alive &&
          p.role === 'crewmate' &&
          Math.hypot(p.x - killer.x, p.y - killer.y) <= KILL_RANGE + 14
      );
    } else {
      let bestD = KILL_RANGE + 14;
      for (const p of this.players) {
        if (!p.alive || p.role !== 'crewmate') continue;
        const d = Math.hypot(p.x - killer.x, p.y - killer.y);
        if (d < bestD) {
          bestD = d;
          target = p;
        }
      }
    }

    if (!target) return;

    target.alive = false;
    target.holdingReactorPanelId = null;
    killer.killCooldown = this.config.killCooldown;

    // Lunge killer slightly toward target
    const resolved = resolveCircleWallCollisions(target.x, target.y, PLAYER_RADIUS, this.map.walls);
    killer.x = resolved.x;
    killer.y = resolved.y;

    const roomName = getRoomNameAt(this.map, target.x, target.y);
    this.bodies.push({
      id: `body-${this.nextBodySeq++}`,
      victimId: target.id,
      victimName: target.name,
      color: target.color,
      x: target.x,
      y: target.y,
      roomName,
      killedAt: this.tick
    });

    // Any living bot with LOS sees the killer red-handed!
    for (const witness of this.players) {
      if (!witness.isBot || !witness.alive || witness.id === killer.id) continue;
      const vision = this.sabotage.type === 'lights' ? 145 : 320;
      if (
        Math.hypot(witness.x - killer.x, witness.y - killer.y) < vision &&
        hasLineOfSight(witness.x, witness.y, killer.x, killer.y, this.map.occlusionSegments)
      ) {
        const b = this.brains.get(witness.id);
        if (b) b.suspicion[killer.id] = (b.suspicion[killer.id] ?? 0) + 10;
      }
    }

    this.onEvent({
      type: 'ss-event',
      kind: 'kill',
      actorId: killer.id
    });

    this.checkWinConditions();
  }

  private tryVentToggle(player: PlayerState): void {
    if (!player.alive || player.role !== 'impostor') return;
    if (player.inVentId) {
      player.inVentId = null;
      this.onEvent({ type: 'ss-event', kind: 'vent', actorId: player.id });
      return;
    }
    const nearVent = this.map.vents.find(
      (v) => Math.hypot(v.x - player.x, v.y - player.y) <= VENT_RANGE
    );
    if (!nearVent) return;
    player.inVentId = nearVent.id;
    player.x = nearVent.x;
    player.y = nearVent.y;
    player.vx = 0;
    player.vy = 0;

    // Witness bots notice venting!
    for (const w of this.players) {
      if (!w.isBot || !w.alive || w.id === player.id) continue;
      const vision = this.sabotage.type === 'lights' ? 140 : 300;
      if (
        Math.hypot(w.x - player.x, w.y - player.y) < vision &&
        hasLineOfSight(w.x, w.y, player.x, player.y, this.map.occlusionSegments)
      ) {
        const b = this.brains.get(w.id);
        if (b) b.suspicion[player.id] = (b.suspicion[player.id] ?? 0) + 8;
      }
    }

    this.onEvent({ type: 'ss-event', kind: 'vent', actorId: player.id });
  }

  private tryVentMove(player: PlayerState, ventId: string): void {
    if (!player.alive || player.role !== 'impostor' || !player.inVentId) return;
    const cur = this.map.vents.find((v) => v.id === player.inVentId);
    if (!cur || !cur.links.includes(ventId)) return;
    const dest = this.map.vents.find((v) => v.id === ventId);
    if (!dest) return;
    player.inVentId = dest.id;
    player.x = dest.x;
    player.y = dest.y;
    this.onEvent({ type: 'ss-event', kind: 'vent', actorId: player.id });
  }

  private tryReportBody(player: PlayerState, explicitBody?: DeadBody): void {
    if (!player.alive || player.inVentId) return;
    const body =
      explicitBody ??
      this.bodies.find((b) => Math.hypot(b.x - player.x, b.y - player.y) <= REPORT_RANGE);
    if (!body) return;
    this.startMeeting(player, 'body', body);
  }

  private tryEmergencyMeeting(player: PlayerState): void {
    if (!player.alive || player.inVentId) return;
    if (this.sabotage.type !== 'none') return;
    if (this.emergencyCooldown > 0 || player.emergencyUsesLeft <= 0) return;
    const eb = this.map.emergencyButton;
    if (Math.hypot(eb.x - player.x, eb.y - player.y) > EMERGENCY_RANGE) return;
    player.emergencyUsesLeft--;
    this.startMeeting(player, 'emergency');
  }

  private startMeeting(
    caller: PlayerState,
    reason: 'emergency' | 'body',
    body?: DeadBody
  ): void {
    this.phase = 'meeting';
    this.sabotage.type = 'none';
    this.sabotage.timer = 0;
    this.sabotage.reactorHoldProgress = 0;
    this.bodies = [];

    // Teleport all players back around Bridge table
    const eb = this.map.emergencyButton;
    const spawnR = 108;
    this.players.forEach((p, i) => {
      const angle = (i / this.players.length) * Math.PI * 2 - Math.PI / 2;
      p.x = eb.x + Math.cos(angle) * spawnR;
      p.y = eb.y + Math.sin(angle) * spawnR;
      p.vx = 0;
      p.vy = 0;
      p.inVentId = null;
      p.holdingReactorPanelId = null;
    });

    const headline =
      reason === 'body' && body
        ? `${caller.name} reported ${body.victimName}'s body in ${body.roomName}!`
        : `${caller.name} called an Emergency Meeting at the Bridge!`;

    this.meeting = {
      callerId: caller.id,
      callerName: caller.name,
      reason,
      victimName: body?.victimName,
      victimColor: body?.color,
      roomName: body?.roomName,
      timeLeft: this.config.discussionTime,
      votes: {},
      votingLocked: false,
      chat: [
        {
          id: `chat-${this.nextChatSeq++}`,
          senderId: 'system',
          senderName: 'STATION AI',
          senderColor: '#38BDF8',
          text: headline,
          system: true,
          timestamp: Date.now()
        }
      ]
    };

    // Schedule bot meeting chat & votes
    for (const p of this.players) {
      if (!p.isBot || !p.alive) continue;
      const brain = this.brains.get(p.id);
      if (!brain) continue;
      brain.hasSpokenInMeeting = false;
      brain.meetingSpeakAt = this.config.discussionTime - (1.8 + Math.random() * 6.5);
      brain.meetingVoteAt = this.config.discussionTime - (3.5 + Math.random() * 8.5);
    }

    this.onEvent({
      type: 'ss-event',
      kind: reason === 'body' ? 'body-report' : 'meeting',
      actorId: caller.id,
      message: headline
    });
  }

  private stepMeeting(dt: number): void {
    const m = this.meeting;
    if (!m) return;

    m.timeLeft = Math.max(0, m.timeLeft - dt);

    // Bot chat & voting
    const alivePlayers = this.players.filter((p) => p.alive);
    for (const p of alivePlayers) {
      if (!p.isBot) continue;
      const brain = this.brains.get(p.id);
      if (!brain) continue;

      if (!brain.hasSpokenInMeeting && m.timeLeft <= brain.meetingSpeakAt) {
        brain.hasSpokenInMeeting = true;
        this.botSpeakInMeeting(p, brain, m);
      }

      if (!m.votes[p.id] && m.timeLeft <= brain.meetingVoteAt) {
        this.botVoteInMeeting(p, brain, m);
      }
    }

    const connectedAlivePlayers = alivePlayers.filter((p) => !p.disconnected);
    const allVoted =
      connectedAlivePlayers.length > 0 &&
      connectedAlivePlayers.every((p) => Boolean(m.votes[p.id]));
    if (allVoted && !m.votingLocked) {
      m.votingLocked = true;
      m.timeLeft = Math.min(m.timeLeft, 2.4);
    }

    if (m.timeLeft <= 0) {
      this.resolveMeetingVotes();
    }
  }

  private botSpeakInMeeting(p: PlayerState, brain: BotBrain, m: MeetingState): void {
    const aliveOthers = this.players.filter((o) => o.alive && o.id !== p.id);
    // Find top suspect
    let topSuspect: PlayerState | null = null;
    let topScore = 0;
    for (const o of aliveOthers) {
      const s = brain.suspicion[o.id] ?? 0;
      if (s > topScore) {
        topScore = s;
        topSuspect = o;
      }
    }

    let line = '';
    if (p.role === 'crewmate') {
      if (topSuspect && topScore >= 7) {
        line = `I literally saw ${topSuspect.name} do it! Vote ${topSuspect.name}!`;
      } else if (topSuspect && topScore >= 2.4) {
        line = `${topSuspect.name} was super close to the body in ${m.roomName ?? 'the hallway'}...`;
      } else {
        const alibis = [
          `I was finishing tasks in ${brain.lastRoom}.`,
          `Anyone near ${m.roomName ?? 'Electrical'}? I was in ${brain.lastRoom}.`,
          `Not sure yet, might skip unless someone has info.`
        ];
        line = alibis[Math.floor(Math.random() * alibis.length)];
      }
    } else {
      // Impostor bluff
      const crewTarget = aliveOthers.find((o) => o.role === 'crewmate');
      const bluffs = [
        `I was doing wiring in ${brain.lastRoom}, nowhere near there.`,
        crewTarget
          ? `Didn't ${crewTarget.name} run away from ${m.roomName ?? 'Storage'}?`
          : `No proof yet, let's skip.`,
        `Skipping for now, stay grouped up.`
      ];
      line = bluffs[Math.floor(Math.random() * bluffs.length)];
    }

    this.addMeetingChat(p, line);
  }

  private botVoteInMeeting(p: PlayerState, brain: BotBrain, m: MeetingState): void {
    const aliveOthers = this.players.filter((o) => o.alive && o.id !== p.id);
    if (p.role === 'crewmate') {
      let topSuspect: PlayerState | null = null;
      let topScore = 0;
      for (const o of aliveOthers) {
        const s = brain.suspicion[o.id] ?? 0;
        if (s > topScore) {
          topScore = s;
          topSuspect = o;
        }
      }
      if (topSuspect && topScore >= 2.4) {
        this.castVote(p, topSuspect.id);
        return;
      }
      // Follow crowd if someone already has 2+ votes
      const tally: Record<string, number> = {};
      for (const v of Object.values(m.votes)) {
        if (v !== 'skip') tally[v] = (tally[v] ?? 0) + 1;
      }
      const leading = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
      if (leading && leading[1] >= 2 && leading[0] !== p.id && Math.random() < 0.65) {
        this.castVote(p, leading[0]);
        return;
      }
      this.castVote(p, 'skip');
    } else {
      // Impostor bot votes with crowd against a crewmate or skips
      const crew = aliveOthers.filter((o) => o.role === 'crewmate');
      if (crew.length > 0 && Math.random() < 0.45) {
        this.castVote(p, crew[Math.floor(Math.random() * crew.length)].id);
      } else {
        this.castVote(p, 'skip');
      }
    }
  }

  private castVote(player: PlayerState, targetId: string): void {
    const m = this.meeting;
    if (!m || !player.alive || m.votes[player.id]) return;
    if (targetId !== 'skip') {
      const target = this.players.find((p) => p.id === targetId && p.alive);
      if (!target) return;
    }
    m.votes[player.id] = targetId;
    this.onEvent({ type: 'ss-event', kind: 'vote', actorId: player.id });
  }

  private addMeetingChat(player: PlayerState, rawText: string): void {
    const m = this.meeting;
    if (!m || !player.alive) return;
    const text = rawText.trim().slice(0, 140);
    if (!text) return;
    m.chat.push({
      id: `chat-${this.nextChatSeq++}`,
      senderId: player.id,
      senderName: player.name,
      senderColor: player.color,
      text,
      timestamp: Date.now()
    });
    if (m.chat.length > 40) {
      m.chat.splice(0, m.chat.length - 40);
    }
  }

  private resolveMeetingVotes(): void {
    const m = this.meeting;
    if (!m) return;

    const counts: Record<string, number> = {};
    for (const target of Object.values(m.votes)) {
      counts[target] = (counts[target] ?? 0) + 1;
    }

    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    let ejected: PlayerState | null = null;
    let reasonText = 'No one was ejected (Skipped).';

    if (sorted.length > 0) {
      const [topId, topCount] = sorted[0];
      const tied = sorted.length > 1 && sorted[1][1] === topCount;
      if (tied) {
        reasonText = 'No one was ejected (Tie vote).';
      } else if (topId === 'skip') {
        reasonText = 'No one was ejected (Skipped).';
      } else {
        ejected = this.players.find((p) => p.id === topId && p.alive) ?? null;
        if (ejected) {
          ejected.alive = false;
          reasonText =
            ejected.role === 'impostor'
              ? `${ejected.name} was an Impostor.`
              : `${ejected.name} was not an Impostor.`;
        }
      }
    }

    // Decay bot suspicion slightly after meeting
    for (const brain of this.brains.values()) {
      for (const key of Object.keys(brain.suspicion)) {
        brain.suspicion[key] *= 0.45;
      }
    }

    const impostorsRemaining = this.players.filter((p) => p.alive && p.role === 'impostor').length;
    this.meeting = null;
    this.phase = 'ejection';
    this.ejection = {
      ejectedId: ejected?.id ?? null,
      ejectedName: ejected?.name ?? null,
      ejectedColor: ejected?.color ?? null,
      wasImpostor: ejected?.role === 'impostor',
      reasonText,
      impostorsRemaining,
      timeLeft: 4.2
    };

    this.onEvent({
      type: 'ss-event',
      kind: 'eject',
      message: reasonText
    });
  }

  private getTaskProgress(): { completed: number; total: number } {
    let completed = 0;
    let total = 0;
    for (const p of this.players) {
      if (p.role === 'crewmate' && !p.disconnected) {
        total += p.assignedTaskIds.length;
        completed += p.completedTaskIds.length;
      }
    }
    return { completed, total };
  }

  private checkWinConditions(): boolean {
    if (this.phase === 'gameover') return true;
    const { completed, total } = this.getTaskProgress();
    if (total > 0 && completed >= total) {
      this.finishGame('crewmates', 'All station tasks completed!');
      return true;
    }

    const aliveImpostors = this.players.filter((p) => p.alive && p.role === 'impostor').length;
    const aliveCrew = this.players.filter((p) => p.alive && p.role === 'crewmate').length;

    if (aliveImpostors === 0) {
      this.finishGame('crewmates', 'All Impostors were ejected!');
      return true;
    }
    if (aliveImpostors >= aliveCrew) {
      this.finishGame('impostors', 'Impostors outnumber the Crew!');
      return true;
    }
    return false;
  }

  private finishGame(winner: 'crewmates' | 'impostors', reason: string): void {
    this.phase = 'gameover';
    this.winner = winner;
    this.winReason = reason;
    this.meeting = null;
    this.ejection = null;
    this.onEvent({
      type: 'ss-event',
      kind: 'gameover',
      message: reason
    });
  }

  getSnapshot(): SnapshotPacket {
    const { completed, total } = this.getTaskProgress();
    return {
      type: 'ss-snapshot',
      tick: this.tick,
      phase: this.phase,
      phaseTimer: Number(this.phaseTimer.toFixed(2)),
      winner: this.winner,
      winReason: this.winReason,
      taskCompleted: completed,
      taskTotal: total,
      sabotage: {
        type: this.sabotage.type,
        timer: Number(this.sabotage.timer.toFixed(2)),
        cooldown: Number(this.sabotage.cooldown.toFixed(1)),
        reactorHoldProgress: Number(this.sabotage.reactorHoldProgress.toFixed(2))
      },
      emergencyCooldown: Number(this.emergencyCooldown.toFixed(1)),
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        isBot: p.isBot,
        disconnected: Boolean(p.disconnected),
        role: p.role,
        alive: p.alive,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        facing: p.facing,
        walkPhase: Math.round(p.walkPhase * 10) / 10,
        inVentId: p.inVentId,
        killCooldown: Number(p.killCooldown.toFixed(1)),
        emergencyUsesLeft: p.emergencyUsesLeft,
        assignedTaskIds: p.assignedTaskIds,
        completedTaskIds: p.completedTaskIds,
        holdingReactorPanelId: p.holdingReactorPanelId
      })),
      bodies: this.bodies,
      meeting: this.meeting,
      ejection: this.ejection
    };
  }
}
