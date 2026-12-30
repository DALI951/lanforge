import type { ActiveRoomState, LobbyPlayer } from '@shared/types';
import { decideAiAction } from './ai';
import { generateSymmetricMap } from './mapGen';
import {
  AI_ARCHETYPES,
  BASE_FLEET_SPEED,
  BASTION_ARMOR,
  BOT_NAMES,
  COMMANDER_PALETTE,
  type Commander,
  type CommanderSnapshot,
  CORE_WIN_SECONDS,
  createBezierControl,
  evalQuadratic,
  type FleetGroup,
  type FleetTuple,
  type GameModeId,
  type HostPacket,
  type MapDensity,
  type MatchOverResult,
  MAX_MATCH_SECONDS,
  OVERTIME_SECONDS,
  PLANET_META,
  type Planet,
  type PlanetTuple,
  RELAY_SPEED_MULT,
  type SimWorldState,
  type SwarmSettings,
  TEAM_COLORS,
  type TeamId
} from './types';

export interface SimEventCallbacks {
  onLaunch?: (fleet: FleetGroup, srcShips: number) => void;
  onClash?: (
    x: number,
    y: number,
    colorA: string,
    colorB: string,
    intensity: number,
    idA: number,
    shipsA: number,
    idB: number,
    shipsB: number
  ) => void;
  onCapture?: (planet: Planet, oldOwnerIdx: number, newOwnerIdx: number) => void;
  onArrive?: (fleetId: number, planet: Planet, ships: number, isFriendly: boolean, color: string) => void;
  onCoreAlert?: (secLeft: number) => void;
  onMatchOver?: (result: MatchOverResult) => void;
}

export function extractSettings(room: ActiveRoomState, clashesOverride?: boolean): SwarmSettings {
  const rawDensity = String(room.settings.planetCount ?? 'Balanced');
  const planetCount: MapDensity =
    rawDensity === 'Compact' || rawDensity === 'Massive' ? rawDensity : 'Balanced';
  const fogOfWar = Boolean(room.settings.fogOfWar ?? false);
  const rawRate = Number(room.settings.productionRate ?? 1);
  const productionRate = Math.max(1, Math.min(3, Math.round(rawRate || 1)));
  return {
    planetCount,
    fogOfWar,
    productionRate,
    clashesEnabled: clashesOverride ?? true
  };
}

export function resolveMode(rawMode: string): GameModeId {
  if (
    rawMode === 'Team Sector War' ||
    rawMode === 'King of the Core' ||
    rawMode === 'Blitz 2x Speed'
  ) {
    return rawMode;
  }
  return 'Galactic Free-for-All';
}

export function areCommandersAllied(
  mode: GameModeId,
  commanders: Commander[],
  idxA: number,
  idxB: number
): boolean {
  if (idxA === idxB) return true;
  if (idxA < 0 || idxB < 0) return false;
  if (mode !== 'Team Sector War') return false;
  const a = commanders[idxA];
  const b = commanders[idxB];
  return Boolean(a && b && a.team !== 'FFA' && a.team === b.team);
}

export function buildCommandersFromRoom(
  room: ActiveRoomState,
  mode: GameModeId,
  soloBotCount?: number
): Commander[] {
  const basePlayers: LobbyPlayer[] = room.players.slice(0, 10);
  const isTeamMode = mode === 'Team Sector War';

  // If playing solo with 0 bots in lobby, automatically populate smart AI rival commanders!
  const extras: Array<{ id: string; name: string; color: string; isBot: boolean; team: TeamId }> = [];
  if (basePlayers.length === 1) {
    const density = String(room.settings.planetCount ?? 'Balanced');
    const defaultBots = density === 'Compact' ? 3 : density === 'Massive' ? 5 : 4;
    const count = Math.max(1, Math.min(9, soloBotCount ?? defaultBots));
    for (let i = 0; i < count; i++) {
      extras.push({
        id: `ai-auto-${i + 1}`,
        name: BOT_NAMES[i % BOT_NAMES.length],
        color: COMMANDER_PALETTE[(i + 1) % COMMANDER_PALETTE.length].hex,
        isBot: true,
        team: isTeamMode ? (i % 2 === 0 ? 'B' : 'A') : 'FFA'
      });
    }
  }

  const allSlots = [
    ...basePlayers.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.avatarColor,
      isBot: p.isBot,
      isHost: p.isHost,
      team: p.team as TeamId
    })),
    ...extras.map((e) => ({
      id: e.id,
      name: e.name,
      color: e.color,
      isBot: true,
      isHost: false,
      team: e.team
    }))
  ];

  // Ensure balanced teams when in Team Sector War if players haven't picked sides yet
  const anyTeamPicked = allSlots.some((s) => s.team === 'A' || s.team === 'B');
  const assignedTeams: TeamId[] = allSlots.map((s, idx) => {
    if (!isTeamMode) return 'FFA';
    if (anyTeamPicked && (s.team === 'A' || s.team === 'B')) return s.team;
    return idx % 2 === 0 ? 'A' : 'B';
  });

  // Ensure both teams exist in Team Sector War when >= 2 commanders
  if (isTeamMode && allSlots.length >= 2) {
    if (!assignedTeams.includes('B')) assignedTeams[assignedTeams.length - 1] = 'B';
    if (!assignedTeams.includes('A')) assignedTeams[0] = 'A';
  }

  return allSlots.map((slot, idx) => {
    const pal = COMMANDER_PALETTE[idx % COMMANDER_PALETTE.length];
    const team = assignedTeams[idx];
    // Use distinctive palette colors (preserve team tint border in Team mode via TEAM_COLORS)
    const color =
      isTeamMode && (team === 'A' || team === 'B')
        ? idx % 2 === 0 && team === 'A'
          ? pal.hex
          : team === 'A'
          ? ['#38BDF8', '#818CF8', '#2DD4BF', '#60A5FA', '#34D399'][idx % 5]
          : ['#F43F5E', '#FB923C', '#FBBF24', '#F472B6', '#FB7185'][idx % 5]
        : pal.hex;

    const colorDim = isTeamMode && (team === 'A' || team === 'B') ? TEAM_COLORS[team].dim : pal.dim;

    return {
      idx,
      id: slot.id,
      name: slot.name,
      color,
      colorDim,
      team,
      isBot: slot.isBot,
      isHost: slot.isHost,
      aiArchetype: AI_ARCHETYPES[idx % AI_ARCHETYPES.length],
      alive: true,
      coreHoldSec: 0,
      eliminatedAt: null,
      planetsCaptured: 0,
      shipsLaunched: 0,
      shipsLostInClash: 0,
      peakDominance: 0,
      aiCooldown: 0.45 + idx * 0.22
    };
  });
}

export function createInitialState(
  room: ActiveRoomState,
  matchId: number,
  seed: number,
  clashesEnabled = true,
  soloBotCount?: number
): SimWorldState {
  const mode = resolveMode(room.mode);
  const settings = extractSettings(room, clashesEnabled);
  const commanders = buildCommandersFromRoom(room, mode, soloBotCount);
  const { planets, corePlanetId } = generateSymmetricMap(
    seed,
    commanders.length,
    settings.planetCount,
    mode
  );

  return {
    matchId,
    seed,
    mode,
    settings,
    commanders,
    planets,
    fleets: [],
    elapsed: 0,
    overtime: false,
    gameOver: null,
    nextFleetId: 1,
    corePlanetId,
    coreHolderIdx: -1,
    tickCount: 0,
    teamCoreHold: { A: 0, B: 0 },
    lastCoreAlertSec: 61
  };
}

export function fleetToTuple(f: FleetGroup): FleetTuple {
  return [
    f.id,
    f.ownerIdx,
    f.sourceId,
    f.targetId,
    f.ships,
    Math.round(Math.max(0, Math.min(1, f.progress)) * 1000),
    Math.round(f.speed * 10) / 10,
    f.curveSign
  ];
}

export function tupleToFleet(state: SimWorldState, tup: FleetTuple): FleetGroup | null {
  const [id, ownerIdx, sourceId, targetId, ships, progressMilli, speed, curveSign] = tup;
  const src = state.planets[sourceId];
  const tgt = state.planets[targetId];
  const cmd = state.commanders[ownerIdx];
  if (!src || !tgt || !cmd) return null;
  const { ctrlX, ctrlY, dist } = createBezierControl(src.x, src.y, tgt.x, tgt.y, curveSign);
  return {
    id,
    ownerIdx,
    team: cmd.team,
    sourceId,
    targetId,
    ships,
    initialShips: ships,
    originX: src.x,
    originY: src.y,
    targetX: tgt.x,
    targetY: tgt.y,
    ctrlX,
    ctrlY,
    dist,
    speed,
    progress: progressMilli / 1000,
    curveSign,
    clashedWith: new Set()
  };
}

export function computeCommanderSnapshots(state: SimWorldState): CommanderSnapshot[] {
  const planetsCount = new Array(state.commanders.length).fill(0);
  const garrisons = new Array(state.commanders.length).fill(0);
  const fleets = new Array(state.commanders.length).fill(0);

  for (const p of state.planets) {
    if (p.ownerIdx >= 0 && p.ownerIdx < state.commanders.length) {
      planetsCount[p.ownerIdx]++;
      garrisons[p.ownerIdx] += p.ships;
    }
  }
  for (const f of state.fleets) {
    if (f.ownerIdx >= 0 && f.ownerIdx < state.commanders.length) {
      fleets[f.ownerIdx] += f.ships;
    }
  }

  let totalPowerAll = 0;
  const powers = state.commanders.map((_, i) => {
    const pw = garrisons[i] + fleets[i] + planetsCount[i] * 8;
    totalPowerAll += pw;
    return pw;
  });

  return state.commanders.map((c, i) => ({
    idx: c.idx,
    planets: planetsCount[i],
    garrisonShips: garrisons[i],
    fleetShips: fleets[i],
    totalPower: powers[i],
    sharePct: totalPowerAll > 0 ? (powers[i] / totalPowerAll) * 100 : 0,
    coreHoldSec: state.mode === 'Team Sector War' && c.team !== 'FFA'
      ? state.teamCoreHold[c.team]
      : c.coreHoldSec,
    alive: c.alive
  }));
}

export function isPlanetInVision(state: SimWorldState, planet: Planet, viewerIdx: number): boolean {
  if (!state.settings.fogOfWar || state.gameOver || viewerIdx < 0) return true;
  if (areCommandersAllied(state.mode, state.commanders, planet.ownerIdx, viewerIdx)) return true;

  for (const p of state.planets) {
    if (!areCommandersAllied(state.mode, state.commanders, p.ownerIdx, viewerIdx)) continue;
    const sensor = PLANET_META[p.type].sensorRadius;
    if (Math.hypot(p.x - planet.x, p.y - planet.y) <= sensor) return true;
  }

  for (const f of state.fleets) {
    if (!areCommandersAllied(state.mode, state.commanders, f.ownerIdx, viewerIdx)) continue;
    const pos = evalQuadratic(f.originX, f.originY, f.ctrlX, f.ctrlY, f.targetX, f.targetY, f.progress);
    if (Math.hypot(pos.x - planet.x, pos.y - planet.y) <= 105) return true;
  }

  return false;
}

export function isFleetInVision(state: SimWorldState, fleet: FleetGroup, viewerIdx: number): boolean {
  if (!state.settings.fogOfWar || state.gameOver || viewerIdx < 0) return true;
  if (areCommandersAllied(state.mode, state.commanders, fleet.ownerIdx, viewerIdx)) return true;

  const pos = evalQuadratic(
    fleet.originX,
    fleet.originY,
    fleet.ctrlX,
    fleet.ctrlY,
    fleet.targetX,
    fleet.targetY,
    fleet.progress
  );

  for (const p of state.planets) {
    if (!areCommandersAllied(state.mode, state.commanders, p.ownerIdx, viewerIdx)) continue;
    const sensor = PLANET_META[p.type].sensorRadius;
    if (Math.hypot(p.x - pos.x, p.y - pos.y) <= sensor) return true;
  }

  for (const f of state.fleets) {
    if (!areCommandersAllied(state.mode, state.commanders, f.ownerIdx, viewerIdx)) continue;
    const fp = evalQuadratic(f.originX, f.originY, f.ctrlX, f.ctrlY, f.targetX, f.targetY, f.progress);
    if (Math.hypot(fp.x - pos.x, fp.y - pos.y) <= 110) return true;
  }

  return false;
}

export function updateFogMemory(state: SimWorldState, viewerIdx: number): void {
  for (const p of state.planets) {
    if (isPlanetInVision(state, p, viewerIdx)) {
      p.hasBeenScouted = true;
      p.lastKnownOwner = p.ownerIdx;
      p.lastKnownShips = p.ships;
    }
  }
}

/* ----------------------------------------------------------
   Host-Authoritative Simulation Controller
   ---------------------------------------------------------- */
export class SwarmSimulation {
  state: SimWorldState;
  private cbs: SimEventCallbacks;
  private humanElimTimer = 0;

  constructor(initialState: SimWorldState, callbacks: SimEventCallbacks = {}) {
    this.state = initialState;
    this.cbs = callbacks;
  }

  reset(newState: SimWorldState): void {
    this.state = newState;
    this.humanElimTimer = 0;
  }

  setClashesEnabled(enabled: boolean): void {
    this.state.settings.clashesEnabled = enabled;
  }

  launchFromPlanets(ownerIdx: number, sources: number[], targetId: number, ratio: number): number {
    if (this.state.gameOver) return 0;
    const cmd = this.state.commanders[ownerIdx];
    const target = this.state.planets[targetId];
    if (!cmd || !target || !cmd.alive) return 0;

    const clampedRatio = Math.max(0.25, Math.min(1.0, ratio));
    const speedScale = this.state.mode === 'Blitz 2x Speed' ? 2.0 : 1.0;
    let totalSent = 0;

    const uniqueSources = Array.from(new Set(sources));
    for (const sid of uniqueSources) {
      if (sid === targetId) continue;
      const src = this.state.planets[sid];
      if (!src || src.ownerIdx !== ownerIdx) continue;
      if (src.ships < (clampedRatio >= 0.99 ? 1 : 2)) continue;

      const sendCount =
        clampedRatio >= 0.99 ? src.ships : Math.max(1, Math.min(src.ships - 1, Math.floor(src.ships * clampedRatio)));
      if (sendCount <= 0) continue;

      src.ships -= sendCount;
      src.pulse = Math.max(src.pulse, 0.55);
      cmd.shipsLaunched += sendCount;

      const id = this.state.nextFleetId++;
      // Curve opposing streams slightly opposite ways so battles arc beautifully side-by-side!
      const curveSign = sid < targetId ? 1 : -1;
      const jitterSign = (id % 3 === 0 ? 1.18 : 0.92) * curveSign;
      const { ctrlX, ctrlY, dist } = createBezierControl(src.x, src.y, target.x, target.y, jitterSign);

      const speed =
        BASE_FLEET_SPEED *
        speedScale *
        (src.type === 'relay' ? RELAY_SPEED_MULT : 1.0) *
        (this.state.overtime ? 1.2 : 1.0);

      const fleet: FleetGroup = {
        id,
        ownerIdx,
        team: cmd.team,
        sourceId: sid,
        targetId,
        ships: sendCount,
        initialShips: sendCount,
        originX: src.x,
        originY: src.y,
        targetX: target.x,
        targetY: target.y,
        ctrlX,
        ctrlY,
        dist,
        speed,
        progress: Math.min(0.18, src.radius / Math.max(dist, 1)),
        curveSign: jitterSign,
        clashedWith: new Set()
      };

      this.state.fleets.push(fleet);
      totalSent += sendCount;
      this.cbs.onLaunch?.(fleet, src.ships);
    }

    return totalSent;
  }

  setRallyLines(ownerIdx: number, sources: number[], targetId: number): number {
    const target = this.state.planets[targetId];
    if (!target || this.state.gameOver) return 0;
    let changed = 0;

    for (const sid of new Set(sources)) {
      const src = this.state.planets[sid];
      if (!src || src.ownerIdx !== ownerIdx) continue;
      if (sid === targetId) {
        if (src.rallyTargetId !== -1) {
          src.rallyTargetId = -1;
          changed++;
        }
      } else {
        src.rallyTargetId = targetId;
        src.rallyCooldown = Math.min(src.rallyCooldown, 0.85);
        changed++;
      }
    }
    return changed;
  }

  clearRallyLines(ownerIdx: number, sources: number[]): number {
    let changed = 0;
    for (const sid of new Set(sources)) {
      const src = this.state.planets[sid];
      if (src && src.ownerIdx === ownerIdx && src.rallyTargetId !== -1) {
        src.rallyTargetId = -1;
        changed++;
      }
    }
    return changed;
  }

  step(dtRaw: number): void {
    const state = this.state;
    if (state.gameOver) {
      // Gently decay pulses even on victory screen
      for (const p of state.planets) {
        p.pulse = Math.max(0, p.pulse - dtRaw * 1.8);
        p.captureFlash = Math.max(0, p.captureFlash - dtRaw * 1.6);
      }
      return;
    }

    const dt = Math.min(0.08, Math.max(0, dtRaw));
    state.tickCount++;
    state.elapsed += dt;

    const isBlitz = state.mode === 'Blitz 2x Speed';
    const speedScale = isBlitz ? 2.0 : 1.0;

    if (!state.overtime && state.elapsed >= (isBlitz ? 140 : OVERTIME_SECONDS)) {
      state.overtime = true;
    }
    const overtimeMult = state.overtime ? 1.55 : 1.0;

    // 1) Planet production & Rally Line auto-dispatches
    for (const p of state.planets) {
      p.pulse = Math.max(0, p.pulse - dt * 2.4);
      p.captureFlash = Math.max(0, p.captureFlash - dt * 1.9);
      p.ringPhase += dt * (p.type === 'relay' ? 2.2 : p.type === 'forge' ? 1.4 : 0.65);

      if (p.ownerIdx >= 0) {
        if (p.ships < p.maxCap) {
          const rate = p.baseProduction * state.settings.productionRate * speedScale * overtimeMult;
          p.growthAccum += rate * dt;
          while (p.growthAccum >= 1 && p.ships < p.maxCap) {
            p.growthAccum -= 1;
            p.ships += 1;
          }
          if (p.ships >= p.maxCap) p.growthAccum = 0;
        } else {
          p.growthAccum = 0;
        }

        // Automatic continuous rally reinforcement stream
        if (p.rallyTargetId >= 0) {
          const target = state.planets[p.rallyTargetId];
          if (!target || target.id === p.id) {
            p.rallyTargetId = -1;
          } else {
            p.rallyCooldown -= dt;
            const threshold = p.type === 'forge' || p.type === 'core' ? 16 : 12;
            if (p.rallyCooldown <= 0 && p.ships >= threshold) {
              p.rallyCooldown = isBlitz ? 1.15 : 2.15;
              this.launchFromPlanets(p.ownerIdx, [p.id], target.id, 0.5);
            }
          }
        }
      }
    }

    // 2) Move fleets along quadratic bezier lanes
    const arriving: FleetGroup[] = [];
    const remaining: FleetGroup[] = [];
    for (const f of state.fleets) {
      if (f.ships <= 0) continue;
      f.progress += (f.speed * dt) / Math.max(f.dist, 1);
      const tgt = state.planets[f.targetId];
      const arriveThreshold = tgt ? 1 - Math.min(0.18, tgt.radius / Math.max(f.dist, 1)) : 0.96;
      if (f.progress >= arriveThreshold) {
        arriving.push(f);
      } else {
        remaining.push(f);
      }
    }
    state.fleets = remaining;

    // 3) Optional Mid-Space Fleet Clashes (sweep-and-prune on X for O(N log N) even with 200+ fleets!)
    if (state.settings.clashesEnabled && state.fleets.length >= 2) {
      const active: Array<{ fleet: FleetGroup; x: number; y: number }> = [];
      for (let i = 0; i < state.fleets.length; i++) {
        const f = state.fleets[i];
        if (f.ships <= 0 || f.progress < 0.08 || f.progress > 0.92) continue;
        const pos = evalQuadratic(f.originX, f.originY, f.ctrlX, f.ctrlY, f.targetX, f.targetY, f.progress);
        active.push({ fleet: f, x: pos.x, y: pos.y });
      }

      if (active.length >= 2) {
        active.sort((a, b) => a.x - b.x);
        const n = active.length;
        for (let i = 0; i < n; i++) {
          const itemA = active[i];
          const a = itemA.fleet;
          if (a.ships <= 0) continue;
          for (let j = i + 1; j < n; j++) {
            const itemB = active[j];
            const dx = itemB.x - itemA.x;
            if (dx > 32) break; // Sweep-and-prune early exit!
            const b = itemB.fleet;
            if (b.ships <= 0) continue;
            if (areCommandersAllied(state.mode, state.commanders, a.ownerIdx, b.ownerIdx)) continue;
            if (a.clashedWith.has(b.id)) continue;

            const dy = itemB.y - itemA.y;
            if (dx * dx + dy * dy <= 32 * 32) {
              a.clashedWith.add(b.id);
              b.clashedWith.add(a.id);

              const loss = Math.min(a.ships, b.ships);
              a.ships -= loss;
              b.ships -= loss;
              state.commanders[a.ownerIdx].shipsLostInClash += loss;
              state.commanders[b.ownerIdx].shipsLostInClash += loss;

              this.cbs.onClash?.(
                (itemA.x + itemB.x) * 0.5,
                (itemA.y + itemB.y) * 0.5,
                state.commanders[a.ownerIdx].color,
                state.commanders[b.ownerIdx].color,
                Math.min(1, loss / 18),
                a.id,
                a.ships,
                b.id,
                b.ships
              );
            }
          }
        }
        state.fleets = state.fleets.filter((f) => f.ships > 0);
      }
    }

    // 4) Resolve fleet arrivals & planetary captures
    for (const f of arriving) {
      const target = state.planets[f.targetId];
      const attacker = state.commanders[f.ownerIdx];
      if (!target || !attacker || f.ships <= 0) continue;

      const isFriendly = areCommandersAllied(state.mode, state.commanders, f.ownerIdx, target.ownerIdx);
      if (isFriendly) {
        target.ships += f.ships;
        target.pulse = Math.max(target.pulse, 0.35);
        this.cbs.onArrive?.(f.id, target, f.ships, true, attacker.color);
      } else {
        const armor = target.type === 'bastion' ? BASTION_ARMOR : 1.0;
        const effectiveAttack = f.ships / armor;
        if (effectiveAttack > target.ships) {
          const oldOwner = target.ownerIdx;
          const surviving = Math.max(1, Math.round((effectiveAttack - target.ships) * armor));
          target.ownerIdx = f.ownerIdx;
          target.ships = surviving;
          target.rallyTargetId = -1; // wipe old owner's rally line
          target.rallyCooldown = 0;
          target.growthAccum = 0;
          target.pulse = 1.0;
          target.captureFlash = 1.0;
          attacker.planetsCaptured += 1;
          this.cbs.onCapture?.(target, oldOwner, f.ownerIdx);
        } else {
          target.ships = Math.max(0, Math.round(target.ships - effectiveAttack));
          target.pulse = Math.max(target.pulse, 0.6);
          this.cbs.onArrive?.(f.id, target, f.ships, false, attacker.color);
        }
      }
    }

    // 5) Peak dominance tracking (every ~0.5s)
    if (state.tickCount % 15 === 0) {
      const snaps = computeCommanderSnapshots(state);
      for (const s of snaps) {
        if (s.sharePct > state.commanders[s.idx].peakDominance) {
          state.commanders[s.idx].peakDominance = s.sharePct;
        }
      }
    }

    // 6) Update alive / eliminated flags
    const alivePlanets = new Array(state.commanders.length).fill(0);
    const aliveFleets = new Array(state.commanders.length).fill(0);
    for (const p of state.planets) {
      if (p.ownerIdx >= 0) alivePlanets[p.ownerIdx]++;
    }
    for (const f of state.fleets) {
      if (f.ownerIdx >= 0 && f.ships > 0) aliveFleets[f.ownerIdx]++;
    }
    for (const c of state.commanders) {
      if (c.alive && alivePlanets[c.idx] === 0 && aliveFleets[c.idx] === 0) {
        c.alive = false;
        c.eliminatedAt = state.elapsed;
      }
    }

    // 7) King of the Core 60s win counter
    if (state.mode === 'King of the Core' && state.corePlanetId >= 0) {
      const core = state.planets[state.corePlanetId];
      if (core && core.ownerIdx >= 0) {
        state.coreHolderIdx = core.ownerIdx;
        const holder = state.commanders[core.ownerIdx];
        holder.coreHoldSec += dt;
        const secLeft = Math.ceil(CORE_WIN_SECONDS - holder.coreHoldSec);
        if (secLeft <= 10 && secLeft >= 1 && secLeft < state.lastCoreAlertSec) {
          state.lastCoreAlertSec = secLeft;
          this.cbs.onCoreAlert?.(secLeft);
        }
        if (holder.coreHoldSec >= CORE_WIN_SECONDS) {
          this.finishMatch(holder.idx, holder.team === 'FFA' ? null : holder.team, 'core');
          return;
        }
      } else {
        state.coreHolderIdx = -1;
      }
    }

    // 8) Conquest victory check
    const activeCommanders = state.commanders.filter((c) => c.alive);
    if (state.mode === 'Team Sector War') {
      const teamAAlive = activeCommanders.some((c) => c.team === 'A');
      const teamBAlive = activeCommanders.some((c) => c.team === 'B');
      if (teamAAlive && !teamBAlive) {
        this.finishMatch(-1, 'A', 'conquest');
        return;
      }
      if (teamBAlive && !teamAAlive) {
        this.finishMatch(-1, 'B', 'conquest');
        return;
      }
      if (!teamAAlive && !teamBAlive && state.commanders.length >= 2) {
        const scoreA = state.commanders.filter((c) => c.team === 'A').reduce((s, c) => s + c.planetsCaptured, 0);
        const scoreB = state.commanders.filter((c) => c.team === 'B').reduce((s, c) => s + c.planetsCaptured, 0);
        this.finishMatch(-1, scoreA >= scoreB ? 'A' : 'B', 'conquest');
        return;
      }
    } else if (state.commanders.length >= 2 && activeCommanders.length <= 1) {
      if (activeCommanders.length === 1) {
        this.finishMatch(activeCommanders[0].idx, null, 'conquest');
      } else {
        const best = [...state.commanders].sort(
          (a, b) => (b.eliminatedAt ?? 0) - (a.eliminatedAt ?? 0) || b.planetsCaptured - a.planetsCaptured
        )[0];
        this.finishMatch(best ? best.idx : 0, null, 'conquest');
      }
      return;
    }

    // 8b) If all human commanders are eliminated while >= 2 AI bots remain, end cleanly for the leading bot/team
    const humans = state.commanders.filter((c) => !c.isBot);
    const aliveHumans = humans.filter((c) => c.alive);
    if (humans.length > 0 && aliveHumans.length === 0 && activeCommanders.length >= 2) {
      this.humanElimTimer += dt;
      if (this.humanElimTimer >= 0.9) {
        this.humanElimTimer = 0;
        const snaps = computeCommanderSnapshots(state);
        if (state.mode === 'Team Sector War') {
          const powerA = snaps
            .filter((s) => s.alive && state.commanders[s.idx].team === 'A')
            .reduce((sum, s) => sum + s.totalPower, 0);
          const powerB = snaps
            .filter((s) => s.alive && state.commanders[s.idx].team === 'B')
            .reduce((sum, s) => sum + s.totalPower, 0);
          this.finishMatch(-1, powerA >= powerB ? 'A' : 'B', 'conquest');
          return;
        }
        const aliveSnaps = snaps
          .filter((s) => s.alive)
          .sort((a, b) =>
            state.mode === 'King of the Core' && b.coreHoldSec !== a.coreHoldSec
              ? b.coreHoldSec - a.coreHoldSec
              : b.totalPower - a.totalPower || b.planets - a.planets
          );
        const topIdx = aliveSnaps[0]?.idx ?? activeCommanders[0].idx;
        this.finishMatch(topIdx, null, 'conquest');
        return;
      }
    } else {
      this.humanElimTimer = 0;
    }

    // 9) Hard decision timeout (8:00)
    if (state.elapsed >= MAX_MATCH_SECONDS) {
      const snaps = computeCommanderSnapshots(state).sort((a, b) => b.totalPower - a.totalPower);
      const top = state.commanders[snaps[0].idx];
      this.finishMatch(top.idx, state.mode === 'Team Sector War' ? top.team : null, 'timeout');
      return;
    }

    // 10) Adaptive AI ticks (staggered per bot)
    for (const c of state.commanders) {
      if (!c.isBot || !c.alive) continue;
      c.aiCooldown -= dt;
      if (c.aiCooldown <= 0) {
        const baseInterval = isBlitz ? 0.58 : 0.92;
        c.aiCooldown = baseInterval + ((c.idx * 0.13 + Math.random() * 0.42));
        const action = decideAiAction(state, c);
        if (action) {
          if (action.kind === 'launch') {
            this.launchFromPlanets(c.idx, action.sources, action.targetId, action.ratio);
          } else {
            this.setRallyLines(c.idx, action.sources, action.targetId);
          }
        }
      }
    }
  }

  private finishMatch(winnerIdx: number, winnerTeam: TeamId | null, reason: MatchOverResult['reason']): void {
    const snaps = computeCommanderSnapshots(this.state);
    const result: MatchOverResult = {
      winnerIdx,
      winnerTeam,
      reason,
      durationSec: this.state.elapsed,
      commanders: this.state.commanders.map((c) => ({ ...c })),
      finalPower: snaps.map((s) => s.totalPower)
    };
    this.state.gameOver = result;
    this.cbs.onMatchOver?.(result);
  }

  buildInitPacket(): HostPacket {
    const s = this.state;
    return {
      t: 'init',
      matchId: s.matchId,
      seed: s.seed,
      mode: s.mode,
      settings: { ...s.settings },
      commanders: s.commanders.map((c) => ({
        idx: c.idx,
        id: c.id,
        name: c.name,
        color: c.color,
        colorDim: c.colorDim,
        team: c.team,
        isBot: c.isBot,
        isHost: c.isHost,
        aiArchetype: c.aiArchetype,
        alive: c.alive,
        coreHoldSec: Math.round(c.coreHoldSec * 10) / 10,
        planetsCaptured: c.planetsCaptured,
        shipsLaunched: c.shipsLaunched,
        shipsLostInClash: c.shipsLostInClash,
        peakDominance: Math.round(c.peakDominance * 10) / 10
      })),
      planets: s.planets.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        radius: p.radius,
        type: p.type,
        ownerIdx: p.ownerIdx,
        ships: p.ships,
        baseProduction: p.baseProduction,
        maxCap: p.maxCap,
        rallyTargetId: p.rallyTargetId,
        ringPhase: Math.round(p.ringPhase * 100) / 100
      })),
      fleets: s.fleets.map(fleetToTuple),
      elapsed: Math.round(s.elapsed * 10) / 10,
      overtime: s.overtime,
      corePlanetId: s.corePlanetId,
      gameOver: s.gameOver,
      teamCoreHold: { ...s.teamCoreHold }
    };
  }

  buildSnapPacket(includeFleets: boolean, includeStats: boolean): HostPacket {
    const s = this.state;
    const planets: PlanetTuple[] = s.planets.map((p) => [
      p.ownerIdx,
      p.ships,
      Math.round(p.growthAccum * 1000),
      p.rallyTargetId
    ]);
    return {
      t: 'snap',
      matchId: s.matchId,
      elapsed: Math.round(s.elapsed * 10) / 10,
      overtime: s.overtime,
      planets,
      coreHold: s.commanders.map((c) => Math.round(c.coreHoldSec * 10) / 10),
      teamCoreHold: { ...s.teamCoreHold },
      alive: s.commanders.map((c) => (c.alive ? 1 : 0)),
      fleets: includeFleets ? s.fleets.map(fleetToTuple) : undefined,
      stats: includeStats
        ? s.commanders.map((c) => [
            c.planetsCaptured,
            c.shipsLaunched,
            c.shipsLostInClash,
            Math.round(c.peakDominance * 10)
          ])
        : undefined
    };
  }
}

/* ----------------------------------------------------------
   Client-side State Hydration & Smooth Interpolation
   ---------------------------------------------------------- */
export function hydrateFromInit(pkt: Extract<HostPacket, { t: 'init' }>): SimWorldState {
  const state: SimWorldState = {
    matchId: pkt.matchId,
    seed: pkt.seed,
    mode: pkt.mode,
    settings: { ...pkt.settings },
    commanders: pkt.commanders.map((c) => ({
      ...c,
      eliminatedAt: c.alive ? null : pkt.elapsed,
      aiCooldown: 1
    })),
    planets: pkt.planets.map((p) => ({
      ...p,
      growthAccum: 0,
      rallyCooldown: 0,
      pulse: 0,
      captureFlash: 0,
      lastKnownOwner: p.ownerIdx,
      lastKnownShips: p.ownerIdx === -1 ? null : p.ships,
      hasBeenScouted: false
    })),
    fleets: [],
    elapsed: pkt.elapsed,
    overtime: pkt.overtime,
    gameOver: pkt.gameOver,
    nextFleetId: 1,
    corePlanetId: pkt.corePlanetId,
    coreHolderIdx: -1,
    tickCount: 0,
    teamCoreHold: { ...pkt.teamCoreHold },
    lastCoreAlertSec: 61
  };
  for (const tup of pkt.fleets) {
    const f = tupleToFleet(state, tup);
    if (f) state.fleets.push(f);
  }
  return state;
}

export function applySnapToClient(state: SimWorldState, pkt: Extract<HostPacket, { t: 'snap' }>): void {
  if (pkt.matchId !== state.matchId) return;
  state.elapsed = pkt.elapsed;
  state.overtime = pkt.overtime;
  state.teamCoreHold = { ...pkt.teamCoreHold };

  for (let i = 0; i < pkt.planets.length && i < state.planets.length; i++) {
    const [ownerIdx, ships, growthMilli, rallyTargetId] = pkt.planets[i];
    const p = state.planets[i];
    p.ownerIdx = ownerIdx;
    p.ships = ships;
    p.growthAccum = growthMilli / 1000;
    p.rallyTargetId = rallyTargetId;
  }

  for (let i = 0; i < pkt.coreHold.length && i < state.commanders.length; i++) {
    state.commanders[i].coreHoldSec = pkt.coreHold[i];
    state.commanders[i].alive = pkt.alive[i] === 1;
  }

  if (pkt.stats) {
    for (let i = 0; i < pkt.stats.length && i < state.commanders.length; i++) {
      const [cap, launch, lost, peak] = pkt.stats[i];
      state.commanders[i].planetsCaptured = cap;
      state.commanders[i].shipsLaunched = launch;
      state.commanders[i].shipsLostInClash = lost;
      state.commanders[i].peakDominance = peak / 10;
    }
  }

  if (pkt.fleets) {
    const nextMap = new Map<number, FleetGroup>();
    for (const f of state.fleets) nextMap.set(f.id, f);

    const reconciled: FleetGroup[] = [];
    for (const tup of pkt.fleets) {
      const [id, , , , ships, progressMilli, speed] = tup;
      const existing = nextMap.get(id);
      if (existing) {
        const targetProg = progressMilli / 1000;
        // Gently blend progress so motion stays silky at 144 Hz!
        existing.progress =
          Math.abs(targetProg - existing.progress) > 0.12
            ? targetProg
            : existing.progress + (targetProg - existing.progress) * 0.45;
        existing.ships = ships;
        existing.speed = speed;
        reconciled.push(existing);
      } else {
        const created = tupleToFleet(state, tup);
        if (created) reconciled.push(created);
      }
    }
    state.fleets = reconciled;
  }
}

export function advanceClientVisuals(state: SimWorldState, dtRaw: number): void {
  const dt = Math.min(0.06, Math.max(0, dtRaw));
  for (const p of state.planets) {
    p.pulse = Math.max(0, p.pulse - dt * 2.4);
    p.captureFlash = Math.max(0, p.captureFlash - dt * 1.9);
    p.ringPhase += dt * (p.type === 'relay' ? 2.2 : p.type === 'forge' ? 1.4 : 0.65);
  }
  const alive: FleetGroup[] = [];
  for (const f of state.fleets) {
    f.progress += (f.speed * dt) / Math.max(f.dist, 1);
    if (f.progress < 0.99 && f.ships > 0) alive.push(f);
  }
  state.fleets = alive;
}
