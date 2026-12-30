import type { ActiveRoomState, LobbyPlayer } from '@shared/types';
import { computeAiInput } from './ai';
import { resolveCarCollisions, stepCarPhysics } from './physics';
import { buildCupTrackList, getTrackById } from './tracks';
import type {
  CarState,
  CompactCarSnapshot,
  CupStandingEntry,
  GadgetKind,
  GameEventPacket,
  GhostReplay,
  GhostSample,
  HostSnapshotPacket,
  InputState,
  PickupState,
  RaceConfig,
  RaceMode,
  SimulationState,
  TrackDefinition,
  TrackId,
  TrackPackOption
} from './types';

export const EMPTY_INPUT: InputState = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  drift: false,
  nitro: false,
  gadget: false
};

const CAR_PALETTE: Array<{ body: string; accent: string }> = [
  { body: '#F43F5E', accent: '#FFE4E6' },
  { body: '#38BDF8', accent: '#E0F2FE' },
  { body: '#FACC15', accent: '#1E293B' },
  { body: '#22C55E', accent: '#DCFCE7' },
  { body: '#A78BFA', accent: '#EDE9FE' },
  { body: '#FB923C', accent: '#FFEDD5' },
  { body: '#2DD4BF', accent: '#CCFBF1' },
  { body: '#EC4899', accent: '#FCE7F3' },
  { body: '#E2E8F0', accent: '#F43F5E' },
  { body: '#818CF8', accent: '#FACC15' }
];

const AI_NAMES = [
  'APEX-7',
  'DRIFTBOT',
  'TURBO-X',
  'SLIPSTRM',
  'NITRO-9',
  'KANSAI',
  'HAIRPIN',
  'VECTRA',
  'REDLINE'
];

const CUP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1, 0, 0];
const GHOST_STORAGE_PREFIX = 'lanforge_drift_pb_ghost_v1_';
const KNOCKOUT_INTERVAL_SEC = 20;

export function loadGhostReplay(trackId: TrackId): GhostReplay | null {
  try {
    const raw = localStorage.getItem(GHOST_STORAGE_PREFIX + trackId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GhostReplay;
    if (parsed && Array.isArray(parsed.samples) && parsed.samples.length > 4) {
      return parsed;
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

export function saveGhostReplay(replay: GhostReplay): void {
  try {
    localStorage.setItem(GHOST_STORAGE_PREFIX + replay.trackId, JSON.stringify(replay));
  } catch {
    // Ignore storage quota issues
  }
}

export function generatePaceGhost(track: TrackDefinition, laps: number): GhostReplay {
  // Smooth baseline Gold Pace ghost circling the centerline at par speed
  const totalMs = track.parLapMs * laps;
  const samples: GhostSample[] = [];
  const stepMs = 80;
  const n = track.samples.length;
  for (let t = 0; t <= totalMs; t += stepMs) {
    const frac = (t / track.parLapMs) % 1;
    const fIdx = frac * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const u = fIdx - Math.floor(fIdx);
    const a = track.samples[i0];
    const b = track.samples[i1];
    const x = a.x + (b.x - a.x) * u;
    const y = a.y + (b.y - a.y) * u;
    const ang = Math.atan2(a.ty + (b.ty - a.ty) * u, a.tx + (b.tx - a.tx) * u);
    samples.push({ t, x, y, a: ang, h: 0 });
  }
  return {
    trackId: track.id,
    totalMs,
    bestLapMs: track.parLapMs,
    samples,
    isPaceGhost: true
  };
}

export function resolveRaceConfig(room: ActiveRoomState, cupIndex = 0, existingCupTracks?: TrackId[]): RaceConfig {
  const modeRaw = String(room.mode || 'Grand Prix Cup');
  const mode: RaceMode =
    modeRaw === 'Knockout Elimination' ||
    modeRaw === 'Pure Drift Time Trial' ||
    modeRaw === 'Hazard Chaos'
      ? modeRaw
      : 'Grand Prix Cup';

  const trackPackRaw = String(room.settings.trackPack || 'Cyber City');
  const trackPack: TrackPackOption =
    trackPackRaw === 'Tabletop Desk' ||
    trackPackRaw === 'Desert Canyon' ||
    trackPackRaw === 'Random Mix'
      ? trackPackRaw
      : 'Cyber City';

  const lapsSetting = Number(room.settings.laps ?? 4);
  const laps = Math.max(1, Math.min(10, Number.isFinite(lapsSetting) ? Math.round(lapsSetting) : 4));

  const weaponsEnabled =
    mode === 'Pure Drift Time Trial'
      ? false
      : mode === 'Hazard Chaos'
      ? true
      : room.settings.weapons !== false;

  const cupTracks = existingCupTracks && existingCupTracks.length === 4 ? existingCupTracks : buildCupTrackList(trackPack);

  return {
    mode,
    laps: mode === 'Knockout Elimination' ? Math.max(laps, 8) : laps,
    trackPack,
    weaponsEnabled,
    cupTracks,
    cupIndex: Math.max(0, Math.min(cupTracks.length - 1, cupIndex))
  };
}

function buildInitialPickups(track: TrackDefinition): PickupState[] {
  return track.pickupPads.map((p) => ({
    id: p.id,
    padId: p.id,
    x: p.x,
    y: p.y,
    active: true,
    respawnTimer: 0
  }));
}

function placeCarsOnGrid(
  track: TrackDefinition,
  entries: Array<{ id: string; name: string; color: string; accent: string; badge: string; isBot: boolean; cupPoints: number; disconnected?: boolean }>
): CarState[] {
  const n = track.samples.length;
  return entries.map((e, slot) => {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    // Start cleanly behind the start/finish line
    const backIdx = (n - 2 - row * 2 + n) % n;
    const s = track.samples[backIdx];
    const laneOffset = col * Math.min(46, track.halfWidth * 0.44);
    const x = s.x + s.nx * laneOffset;
    const y = s.y + s.ny * laneOffset;
    const angle = Math.atan2(s.ty, s.tx);

    return {
      id: e.id,
      name: e.name,
      color: e.color,
      accentColor: e.accent,
      badge: e.badge,
      isBot: e.isBot,
      disconnected: Boolean(e.disconnected),
      gridSlot: slot,
      x,
      y,
      vx: 0,
      vy: 0,
      angle,
      angularVel: 0,
      slipAngle: 0,
      steerVisual: 0,
      speed: 0,
      totalSpeed: 0,
      drifting: false,
      driftDir: 0,
      driftCharge: 0,
      driftTier: 0,
      nitro: 50, // Half tank ready on launch!
      nitroActive: false,
      miniTurboTimer: 0,
      miniTurboPower: 0,
      padBoostTimer: 0,
      airTimer: 0,
      airDuration: 0.65,
      airHeight: 0,
      gadget: null,
      shieldTimer: 0,
      magnetTimer: 0,
      magnetTargetId: null,
      empSlowTimer: 0,
      spinTimer: 0,
      spinDir: 1,
      offTrack: false,
      onCurb: false,
      wrongWay: false,
      braking: false,
      lastPadId: '',
      lastRampId: '',
      nearestSegIdx: backIdx,
      lap: 1,
      maxCheckpoint: 0,
      checkpointsVisited: 1,
      progress: -200 - row * 80 - slot * 0.1,
      position: slot + 1,
      lapStartMs: 0,
      currentLapMs: 0,
      bestLapMs: null,
      lastLapMs: null,
      finishTimeMs: null,
      finished: false,
      eliminated: false,
      eliminatedAtMs: null,
      cupPoints: e.cupPoints,
      aiLaneOffset: col * 32,
      aiLaneTimer: 1.2 + slot * 0.3,
      aiSkill: 0.55 + ((slot * 37) % 10) * 0.045,
      aiGadgetDelay: 1.4
    };
  });
}

function buildRosterEntries(room: ActiveRoomState, config: RaceConfig, prevStandings?: CupStandingEntry[]) {
  const ptsMap = new Map((prevStandings ?? []).map((s) => [s.id, s.points]));
  const roster = room.players.slice(0, 10).map((p, i) => ({
    id: p.id,
    name: p.name,
    color: p.avatarColor || CAR_PALETTE[i % CAR_PALETTE.length].body,
    accent: CAR_PALETTE[i % CAR_PALETTE.length].accent,
    badge: p.avatarBadge || p.name.slice(0, 2).toUpperCase(),
    isBot: p.isBot,
    cupPoints: ptsMap.get(p.id) ?? 0,
    disconnected: Boolean(p.disconnected)
  }));

  // Preserve any disconnected Grand Prix participants from previous tracks so their Cup points are never lost!
  if (prevStandings && prevStandings.length > 0) {
    const presentIds = new Set(roster.map((r) => r.id));
    for (const prev of prevStandings) {
      if (roster.length >= 10) break;
      if (!prev.isBot && !presentIds.has(prev.id)) {
        const pal = CAR_PALETTE[roster.length % CAR_PALETTE.length];
        roster.push({
          id: prev.id,
          name: prev.name,
          color: prev.color || pal.body,
          accent: pal.accent,
          badge: prev.name.slice(0, 2).toUpperCase(),
          isBot: false,
          cupPoints: prev.points,
          disconnected: true
        });
        presentIds.add(prev.id);
      }
    }
  }

  // Guarantee immediately exciting solo grid unless pure Time Trial
  if (config.mode !== 'Pure Drift Time Trial' && roster.length === 1) {
    const autoBots = 5;
    for (let i = 0; i < autoBots; i++) {
      const pal = CAR_PALETTE[(i + 1) % CAR_PALETTE.length];
      const botId = `grid-ai-${i + 1}`;
      roster.push({
        id: botId,
        name: AI_NAMES[i % AI_NAMES.length],
        color: pal.body,
        accent: pal.accent,
        badge: 'AI',
        isBot: true,
        cupPoints: ptsMap.get(botId) ?? 0,
        disconnected: false
      });
    }
  }
  return roster;
}

export class DriftSimulation {
  state: SimulationState;
  private onEvent: (ev: GameEventPacket) => void;
  private lastCountdownInt = 4;
  private gadgetEdgeMap = new Map<string, boolean>();
  private entityIdCounter = 1;
  private raceIdCounter = 1;
  private disconnectedIds = new Set<string>();

  constructor(room: ActiveRoomState, onEvent: (ev: GameEventPacket) => void) {
    this.onEvent = onEvent;
    const config = resolveRaceConfig(room, 0);
    const track = getTrackById(config.cupTracks[0]);
    const roster = buildRosterEntries(room, config);
    const cars = placeCarsOnGrid(track, roster);
    const cupStandings: CupStandingEntry[] = roster.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      isBot: r.isBot,
      points: 0,
      wins: 0,
      bestLapMs: null
    }));

    const ghostReplay =
      config.mode === 'Pure Drift Time Trial'
        ? loadGhostReplay(track.id) ?? generatePaceGhost(track, config.laps)
        : null;

    this.state = {
      track,
      config,
      phase: 'countdown',
      raceTimeMs: 0,
      countdownRemaining: 3.2,
      knockoutTimer: KNOCKOUT_INTERVAL_SEC,
      knockoutRound: 1,
      postLeaderTimer: null,
      cars,
      oils: [],
      emps: [],
      pickups: buildInitialPickups(track),
      cupStandings,
      ghostReplay,
      recordingGhost: [],
      lastGhostSampleMs: -100,
      seq: 0,
      raceId: this.raceIdCounter++,
      overallBestLapMs: null,
      overallBestCarId: null,
      splitFlash: null
    };
  }

  restartRace(room: ActiveRoomState, options?: { trackId?: TrackId; nextCupTrack?: boolean; freshCup?: boolean }): void {
    const prevConfig = this.state.config;
    let cupIndex = prevConfig.cupIndex;
    let cupTracks = prevConfig.cupTracks;
    let cupStandings = this.state.cupStandings;

    if (options?.freshCup) {
      cupIndex = 0;
      cupTracks = resolveRaceConfig(room, 0).cupTracks;
      cupStandings = [];
    } else if (options?.nextCupTrack && prevConfig.mode === 'Grand Prix Cup') {
      cupIndex = Math.min(cupTracks.length - 1, prevConfig.cupIndex + 1);
    }

    const config = resolveRaceConfig(room, cupIndex, cupTracks);
    const targetTrackId = options?.trackId ?? config.cupTracks[config.cupIndex];
    const track = getTrackById(targetTrackId);

    const roster = buildRosterEntries(room, config, options?.freshCup ? [] : cupStandings);
    const nextStandings: CupStandingEntry[] = roster.map((r) => {
      const prev = options?.freshCup ? undefined : cupStandings.find((s) => s.id === r.id);
      return {
        id: r.id,
        name: r.name,
        color: r.color,
        isBot: r.isBot,
        points: prev?.points ?? 0,
        wins: prev?.wins ?? 0,
        bestLapMs: prev?.bestLapMs ?? null
      };
    });

    const ghostReplay =
      config.mode === 'Pure Drift Time Trial'
        ? loadGhostReplay(track.id) ?? generatePaceGhost(track, config.laps)
        : null;

    this.state = {
      track,
      config,
      phase: 'countdown',
      raceTimeMs: 0,
      countdownRemaining: 3.2,
      knockoutTimer: KNOCKOUT_INTERVAL_SEC,
      knockoutRound: 1,
      postLeaderTimer: null,
      cars: placeCarsOnGrid(track, roster),
      oils: [],
      emps: [],
      pickups: buildInitialPickups(track),
      cupStandings: nextStandings,
      ghostReplay,
      recordingGhost: [],
      lastGhostSampleMs: -100,
      seq: this.state.seq + 1,
      raceId: this.raceIdCounter++,
      overallBestLapMs: null,
      overallBestCarId: null,
      splitFlash: null
    };
    this.lastCountdownInt = 4;
    this.gadgetEdgeMap.clear();
    this.onEvent({ t: 'ev', k: 'reset', txt: track.id });
  }

  syncLobbyPlayers(players: LobbyPlayer[]): void {
    const byId = new Map(players.map((p) => [p.id, p]));
    this.disconnectedIds.clear();
    for (const car of this.state.cars) {
      if (car.isBot) continue;
      const lp = byId.get(car.id);
      const isDisc = lp ? Boolean(lp.disconnected) : true;
      car.disconnected = isDisc;
      if (lp) {
        car.name = lp.name;
      }
      if (isDisc) {
        this.disconnectedIds.add(car.id);
        this.gadgetEdgeMap.delete(car.id);
      }
    }
  }

  step(dt: number, playerInputs: Map<string, InputState>, selfId: string): void {
    const s = this.state;

    // Update pickup respawns & active EMP rings & oil slicks
    for (const pk of s.pickups) {
      if (!pk.active) {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) {
          pk.active = true;
          pk.respawnTimer = 0;
        }
      }
    }
    for (let i = s.oils.length - 1; i >= 0; i--) {
      s.oils[i].life -= dt;
      if (s.oils[i].life <= 0) s.oils.splice(i, 1);
    }
    for (let i = s.emps.length - 1; i >= 0; i--) {
      const emp = s.emps[i];
      emp.age += dt;
      emp.radius = (emp.age / emp.duration) * emp.maxRadius;
      if (emp.age >= emp.duration) s.emps.splice(i, 1);
    }

    if (s.phase === 'countdown') {
      s.countdownRemaining = Math.max(0, s.countdownRemaining - dt);
      const ceilVal = Math.ceil(s.countdownRemaining);
      if (ceilVal < this.lastCountdownInt && ceilVal >= 1) {
        this.lastCountdownInt = ceilVal;
        this.onEvent({ t: 'ev', k: 'countdown', val: ceilVal });
      }
      if (s.countdownRemaining <= 0) {
        s.phase = 'racing';
        this.onEvent({ t: 'ev', k: 'go' });
      }
    } else if (s.phase === 'racing') {
      s.raceTimeMs += dt * 1000;
    }

    const canDrive = s.phase === 'racing';
    const leaderProgress = s.cars.reduce((m, c) => (c.eliminated ? m : Math.max(m, c.progress)), -9999);

    const physCtx = {
      track: s.track,
      cars: s.cars,
      oils: s.oils,
      emps: s.emps,
      pickups: s.pickups,
      weaponsEnabled: s.config.weaponsEnabled,
      hazardChaos: s.config.mode === 'Hazard Chaos',
      raceTimeMs: s.raceTimeMs,
      emit: this.onEvent,
      onGadgetUsed: (car: CarState, kind: GadgetKind) => this.activateGadget(car, kind)
    };

    const prevLaps = new Map<string, number>();
    for (const c of s.cars) prevLaps.set(c.id, c.lap);

    for (const car of s.cars) {
      let input: InputState;
      if (car.isBot) {
        input = canDrive ? computeAiInput(car, s.track, s.cars, s.oils, dt, leaderProgress) : EMPTY_INPUT;
      } else if (car.disconnected || this.disconnectedIds.has(car.id)) {
        input = EMPTY_INPUT;
      } else {
        const raw = playerInputs.get(car.id) ?? EMPTY_INPUT;
        // Edge-trigger gadget press so holding E doesn't immediately burn newly picked-up items
        const prevPressed = this.gadgetEdgeMap.get(car.id) ?? false;
        this.gadgetEdgeMap.set(car.id, raw.gadget);
        input = raw.gadget && prevPressed ? { ...raw, gadget: false } : raw;
      }
      stepCarPhysics(car, input, dt, physCtx, canDrive);

      // Lap completion events & finish check
      const prevLap = prevLaps.get(car.id) ?? 1;
      if (car.lap > prevLap && !car.finished && !car.eliminated) {
        if (car.bestLapMs !== null && (s.overallBestLapMs === null || car.bestLapMs < s.overallBestLapMs)) {
          s.overallBestLapMs = car.bestLapMs;
          s.overallBestCarId = car.id;
        }
        // Time trial split delta flash vs PB ghost
        if (car.id === selfId && car.lastLapMs !== null && s.ghostReplay) {
          const targetLapMs = s.ghostReplay.bestLapMs;
          const delta = car.lastLapMs - targetLapMs;
          s.splitFlash = {
            carId: car.id,
            deltaMs: delta,
            label: delta <= 0 ? `SPLIT ${(delta / 1000).toFixed(2)}s` : `SPLIT +${(delta / 1000).toFixed(2)}s`,
            timestamp: performance.now()
          };
        }

        if (car.lap > s.config.laps) {
          car.lap = s.config.laps;
          car.finished = true;
          car.finishTimeMs = s.raceTimeMs;
          this.updateStandings();
          this.onEvent({ t: 'ev', k: 'finish', cid: car.id, txt: car.name, val: car.position, x: car.x, y: car.y });

          // Save personal-best ghost in Time Trial mode!
          if (s.config.mode === 'Pure Drift Time Trial' && car.id === selfId && car.bestLapMs !== null) {
            const existing = loadGhostReplay(s.track.id);
            if (!existing || s.raceTimeMs < existing.totalMs) {
              saveGhostReplay({
                trackId: s.track.id,
                totalMs: s.raceTimeMs,
                bestLapMs: car.bestLapMs,
                samples: s.recordingGhost.slice(0, 1800)
              });
            }
          }

          if (s.postLeaderTimer === null) {
            s.postLeaderTimer = s.config.mode === 'Pure Drift Time Trial' ? 0.5 : 10;
          }
        } else if (car.lap === s.config.laps) {
          this.onEvent({ t: 'ev', k: 'final-lap', cid: car.id, txt: car.name });
        } else {
          this.onEvent({ t: 'ev', k: 'lap', cid: car.id, val: car.lap });
        }
      }
    }

    // Record ghost sample for local player during Time Trial
    if (s.phase === 'racing' && s.config.mode === 'Pure Drift Time Trial') {
      const me = s.cars.find((c) => c.id === selfId);
      if (me && !me.finished && s.raceTimeMs - s.lastGhostSampleMs >= 80 && s.recordingGhost.length < 1800) {
        s.lastGhostSampleMs = s.raceTimeMs;
        s.recordingGhost.push({
          t: Math.round(s.raceTimeMs),
          x: Math.round(me.x * 10) / 10,
          y: Math.round(me.y * 10) / 10,
          a: Math.round(me.angle * 1000) / 1000,
          h: Math.round(me.airHeight * 100) / 100
        });
      }
    }

    // Bumper collisions
    if (canDrive) {
      resolveCarCollisions(s.cars, this.onEvent);
    }

    // Sort standings live (finished first by finishTime, active by progress, eliminated last)
    this.updateStandings();

    // Hazard Chaos periodic surprise oil drops on track
    if (s.phase === 'racing' && s.config.mode === 'Hazard Chaos' && s.oils.length < 10 && Math.random() < dt * 0.22) {
      const idx = Math.floor(Math.random() * s.track.samples.length);
      const sp = s.track.samples[idx];
      const off = (Math.random() - 0.5) * s.track.halfWidth * 1.1;
      s.oils.push({
        id: `oil-${this.entityIdCounter++}`,
        ownerId: 'hazard',
        x: sp.x + sp.nx * off,
        y: sp.y + sp.ny * off,
        radius: 26,
        life: 16,
        maxLife: 16
      });
    }

    // Knockout Elimination countdown!
    if (s.phase === 'racing' && s.config.mode === 'Knockout Elimination') {
      const activeCars = s.cars.filter((c) => !c.eliminated && !c.finished);
      if (activeCars.length <= 1) {
        if (activeCars.length === 1) {
          activeCars[0].finished = true;
          activeCars[0].finishTimeMs = s.raceTimeMs;
        }
        this.finalizeRace();
        return;
      }
      s.knockoutTimer -= dt;
      if (s.knockoutTimer <= 0) {
        s.knockoutTimer = KNOCKOUT_INTERVAL_SEC;
        s.knockoutRound += 1;
        const last = activeCars.sort((a, b) => a.progress - b.progress)[0];
        if (last) {
          last.eliminated = true;
          last.eliminatedAtMs = s.raceTimeMs;
          this.onEvent({ t: 'ev', k: 'eliminated', cid: last.id, txt: last.name, x: last.x, y: last.y });
          const remaining = s.cars.filter((c) => !c.eliminated);
          if (remaining.length <= 1) {
            if (remaining[0] && !remaining[0].finished) {
              remaining[0].finished = true;
              remaining[0].finishTimeMs = s.raceTimeMs;
            }
            this.finalizeRace();
            return;
          }
        }
      }
    }

    // Check if race should finalize (ignore disconnected humans so they never stall the 10s finish wait!)
    if (s.phase === 'racing') {
      const connectedHumans = s.cars.filter(
        (c) => !c.isBot && !c.eliminated && !c.disconnected && !this.disconnectedIds.has(c.id)
      );
      const allHumansFinished =
        connectedHumans.length > 0
          ? connectedHumans.every((c) => c.finished)
          : s.cars.filter((c) => !c.isBot && !c.eliminated).every((c) => c.finished);
      const allCarsDone = s.cars.every(
        (c) => c.finished || c.eliminated || c.disconnected || this.disconnectedIds.has(c.id)
      );
      if (allCarsDone || (allHumansFinished && s.postLeaderTimer !== null && s.postLeaderTimer <= 8.5)) {
        this.finalizeRace();
        return;
      }
      if (s.postLeaderTimer !== null) {
        s.postLeaderTimer -= dt;
        if (s.postLeaderTimer <= 0) {
          this.finalizeRace();
        }
      }
    }
  }

  private activateGadget(car: CarState, kind: GadgetKind): void {
    const s = this.state;
    if (kind === 'oil') {
      const backX = car.x - Math.cos(car.angle) * 34;
      const backY = car.y - Math.sin(car.angle) * 34;
      s.oils.push({
        id: `oil-${this.entityIdCounter++}`,
        ownerId: car.id,
        x: backX,
        y: backY,
        radius: 28,
        life: 22,
        maxLife: 22
      });
      this.onEvent({ t: 'ev', k: 'oil-drop', cid: car.id, x: backX, y: backY });
    } else if (kind === 'emp') {
      const maxRadius = 235;
      s.emps.push({
        id: `emp-${this.entityIdCounter++}`,
        ownerId: car.id,
        x: car.x,
        y: car.y,
        radius: 16,
        maxRadius,
        age: 0,
        duration: 0.55
      });
      // Shatter nearby oil slicks & slow rival cars inside EMP radius
      for (let i = s.oils.length - 1; i >= 0; i--) {
        if (Math.hypot(s.oils[i].x - car.x, s.oils[i].y - car.y) <= maxRadius) {
          s.oils.splice(i, 1);
        }
      }
      for (const other of s.cars) {
        if (other.id === car.id || other.eliminated || other.airTimer > 0.25) continue;
        const d = Math.hypot(other.x - car.x, other.y - car.y);
        if (d <= maxRadius) {
          if (other.shieldTimer > 0) {
            other.shieldTimer = 0;
          } else {
            other.empSlowTimer = 2.4;
            other.vx *= 0.6;
            other.vy *= 0.6;
            other.nitro = Math.max(0, other.nitro - 15);
          }
        }
      }
      this.onEvent({ t: 'ev', k: 'emp', cid: car.id, x: car.x, y: car.y });
    } else if (kind === 'shield') {
      car.shieldTimer = 6.2;
      this.onEvent({ t: 'ev', k: 'shield', cid: car.id, x: car.x, y: car.y });
    } else if (kind === 'magnet') {
      car.magnetTimer = 5.0;
      car.nitro = Math.min(100, car.nitro + 16);
      this.onEvent({ t: 'ev', k: 'magnet', cid: car.id, x: car.x, y: car.y });
    }
  }

  private updateStandings(): void {
    const sorted = [...this.state.cars].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (a.eliminated && b.eliminated) return (b.eliminatedAtMs ?? 0) - (a.eliminatedAtMs ?? 0);
      if (a.eliminated) return 1;
      if (b.eliminated) return -1;
      return b.progress - a.progress;
    });
    sorted.forEach((c, idx) => {
      c.position = idx + 1;
    });
  }

  private finalizeRace(): void {
    const s = this.state;
    this.updateStandings();
    // Estimate finish times for unfinished cars cleanly
    for (const car of s.cars) {
      if (!car.finished && !car.eliminated) {
        car.finished = true;
        car.finishTimeMs = s.raceTimeMs + car.position * 450;
      }
    }
    this.updateStandings();

    // Award Grand Prix Cup points
    if (s.config.mode === 'Grand Prix Cup') {
      for (const car of s.cars) {
        const pts = CUP_POINTS[car.position - 1] ?? 0;
        car.cupPoints += pts;
        const entry = s.cupStandings.find((e) => e.id === car.id);
        if (entry) {
          entry.points += pts;
          if (car.position === 1) entry.wins += 1;
          if (car.bestLapMs !== null && (entry.bestLapMs === null || car.bestLapMs < entry.bestLapMs)) {
            entry.bestLapMs = car.bestLapMs;
          }
        }
      }
      s.cupStandings.sort((a, b) => b.points - a.points || b.wins - a.wins);
      if (s.config.cupIndex < s.config.cupTracks.length - 1) {
        s.phase = 'cup_intermission';
      } else {
        s.phase = 'finished';
      }
    } else {
      s.phase = 'finished';
    }
    this.onEvent({ t: 'ev', k: 'finish', txt: 'RACE_OVER' });
  }

  buildSnapshot(): HostSnapshotPacket {
    const s = this.state;
    s.seq += 1;
    const cars: CompactCarSnapshot[] = s.cars.map((c) => ({
      id: c.id,
      nm: c.name,
      c: c.color,
      ac: c.accentColor,
      b: c.badge,
      bt: c.isBot ? 1 : 0,
      x: Math.round(c.x * 10) / 10,
      y: Math.round(c.y * 10) / 10,
      vx: Math.round(c.vx * 10) / 10,
      vy: Math.round(c.vy * 10) / 10,
      a: Math.round(c.angle * 1000) / 1000,
      sl: Math.round(c.slipAngle * 1000) / 1000,
      sv: Math.round(c.steerVisual * 100) / 100,
      sp: Math.round(c.speed),
      dr: c.drifting ? 1 : 0,
      dc: Math.round(c.driftCharge * 100) / 100,
      dt: c.driftTier,
      n: Math.round(c.nitro * 10) / 10,
      na: c.nitroActive ? 1 : 0,
      mt: Math.round(c.miniTurboTimer * 100) / 100,
      ah: Math.round(c.airHeight * 100) / 100,
      g: c.gadget,
      sh: Math.round(c.shieldTimer * 100) / 100,
      mg: Math.round(c.magnetTimer * 100) / 100,
      mgt: c.magnetTargetId,
      es: Math.round(c.empSlowTimer * 100) / 100,
      sn: Math.round(c.spinTimer * 100) / 100,
      ot: c.offTrack ? 1 : 0,
      ww: c.wrongWay ? 1 : 0,
      br: c.braking ? 1 : 0,
      lp: c.lap,
      po: c.position,
      pr: Math.round(c.progress),
      bl: c.bestLapMs !== null ? Math.round(c.bestLapMs) : null,
      ll: c.lastLapMs !== null ? Math.round(c.lastLapMs) : null,
      cl: Math.round(c.currentLapMs),
      ft: c.finishTimeMs !== null ? Math.round(c.finishTimeMs) : null,
      fi: c.finished ? 1 : 0,
      el: c.eliminated ? 1 : 0,
      cp: c.cupPoints
    }));

    return {
      t: 'snap',
      seq: s.seq,
      rid: s.raceId,
      tid: s.track.id,
      cfg: s.config,
      ph: s.phase,
      rt: Math.round(s.raceTimeMs),
      cd: Math.round(s.countdownRemaining * 100) / 100,
      kt: Math.round(s.knockoutTimer * 10) / 10,
      plt: s.postLeaderTimer !== null ? Math.round(s.postLeaderTimer * 10) / 10 : null,
      obl: s.overallBestLapMs !== null ? Math.round(s.overallBestLapMs) : null,
      obc: s.overallBestCarId,
      cars,
      oils: s.oils.map((o) => ({
        id: o.id,
        x: Math.round(o.x),
        y: Math.round(o.y),
        r: o.radius,
        l: Math.round(o.life * 10) / 10,
        ml: o.maxLife
      })),
      emps: s.emps.map((e) => ({
        id: e.id,
        x: Math.round(e.x),
        y: Math.round(e.y),
        r: Math.round(e.radius),
        mr: e.maxRadius,
        ag: Math.round(e.age * 100) / 100,
        du: e.duration
      })),
      pks: s.pickups.map((p) => ({
        id: p.id,
        x: Math.round(p.x),
        y: Math.round(p.y),
        act: p.active ? 1 : 0
      })),
      cup: s.cupStandings
    };
  }
}

export function hydrateCarFromSnapshot(c: CompactCarSnapshot, idx: number): CarState {
  return {
    id: c.id,
    name: c.nm,
    color: c.c,
    accentColor: c.ac,
    badge: c.b,
    isBot: c.bt === 1,
    gridSlot: idx,
    x: c.x,
    y: c.y,
    vx: c.vx,
    vy: c.vy,
    angle: c.a,
    angularVel: 0,
    slipAngle: c.sl,
    steerVisual: c.sv,
    speed: c.sp,
    totalSpeed: Math.hypot(c.vx, c.vy),
    drifting: c.dr === 1,
    driftDir: 0,
    driftCharge: c.dc,
    driftTier: c.dt,
    nitro: c.n,
    nitroActive: c.na === 1,
    miniTurboTimer: c.mt,
    miniTurboPower: 0,
    padBoostTimer: 0,
    airTimer: 0,
    airDuration: 0.65,
    airHeight: c.ah,
    gadget: c.g,
    shieldTimer: c.sh,
    magnetTimer: c.mg,
    magnetTargetId: c.mgt,
    empSlowTimer: c.es,
    spinTimer: c.sn,
    spinDir: 1,
    offTrack: c.ot === 1,
    onCurb: false,
    wrongWay: c.ww === 1,
    braking: c.br === 1,
    lastPadId: '',
    lastRampId: '',
    nearestSegIdx: 0,
    lap: c.lp,
    maxCheckpoint: 0,
    checkpointsVisited: 1,
    progress: c.pr,
    position: c.po,
    lapStartMs: 0,
    currentLapMs: c.cl,
    bestLapMs: c.bl,
    lastLapMs: c.ll,
    finishTimeMs: c.ft,
    finished: c.fi === 1,
    eliminated: c.el === 1,
    eliminatedAtMs: null,
    cupPoints: c.cp,
    aiLaneOffset: 0,
    aiLaneTimer: 1,
    aiSkill: 0.8,
    aiGadgetDelay: 1
  };
}
