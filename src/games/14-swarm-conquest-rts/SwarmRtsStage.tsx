import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  EyeOff,
  Flame,
  HelpCircle,
  LogOut,
  RotateCcw,
  Route,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { swarmAudio } from './audio';
import {
  computeTransform,
  createStarfield,
  renderSwarmWorld,
  screenToWorld,
  type StarfieldAssets,
  type ViewTransform
} from './renderer';
import {
  advanceClientVisuals,
  applySnapToClient,
  areCommandersAllied,
  computeCommanderSnapshots,
  createInitialState,
  fleetToTuple,
  hydrateFromInit,
  resolveMode,
  SwarmSimulation,
  tupleToFleet,
  updateFogMemory
} from './simulation';
import {
  type ClientCommandPacket,
  type CommanderSnapshot,
  CORE_WIN_SECONDS,
  DISPATCH_RATIOS,
  type FleetGroup,
  type FloatingTextFx,
  type HostPacket,
  type MatchOverResult,
  type Planet,
  type ShockwaveFx,
  type SimWorldState,
  type SparkFx,
  TEAM_COLORS
} from './types';
import './swarm.css';

interface HudSnapshot {
  elapsed: number;
  overtime: boolean;
  mode: string;
  fogOfWar: boolean;
  clashesEnabled: boolean;
  productionRate: number;
  commanders: Array<{
    idx: number;
    id: string;
    name: string;
    color: string;
    team: 'FFA' | 'A' | 'B';
    isBot: boolean;
    snap: CommanderSnapshot;
  }>;
  selfAlive: boolean;
  selfIdx: number;
  waitingForHost: boolean;
  gameOver: MatchOverResult | null;
  coreHolderIdx: number;
  coreHoldTopSec: number;
  coreHoldTopColor: string;
  coreHoldTopName: string;
  totalShips: number;
  totalPlanets: number;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const SwarmRtsStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<SwarmSimulation | null>(null);
  const clientStateRef = useRef<SimWorldState | null>(null);
  const starfieldRef = useRef<StarfieldAssets | null>(null);
  const transformRef = useRef<ViewTransform>({ scale: 1, offsetX: 0, offsetY: 0, width: 1280, height: 720 });
  const matchSeqRef = useRef(1);
  const hostIdRef = useRef<string | null>(room.players.find((p) => p.isHost)?.id ?? null);
  const selfIdxRef = useRef(0);
  const roomRef = useRef(room);
  roomRef.current = room;

  // VFX arrays (mutated directly in rAF loop — zero React churn)
  const shockwavesRef = useRef<ShockwaveFx[]>([]);
  const sparksRef = useRef<SparkFx[]>([]);
  const floatersRef = useRef<FloatingTextFx[]>([]);

  // Interaction mutable refs
  const selectedIdsRef = useRef<Set<number>>(new Set());
  const hoveredPlanetRef = useRef<number>(-1);
  const isDraggingLaunchRef = useRef(false);
  const isBoxSelectingRef = useRef(false);
  const isRallyDragRef = useRef(false);
  const pointerDownWorldRef = useRef({ x: 0, y: 0 });
  const pointerWorldRef = useRef({ x: 0, y: 0 });
  const dragOriginPlanetRef = useRef<number>(-1);
  const pointerMovedRef = useRef(false);
  const lastClickRef = useRef<{ id: number; time: number }>({ id: -1, time: 0 });

  // React UI state (updated sparingly!)
  const [dispatchRatio, setDispatchRatio] = useState<number>(0.5);
  const dispatchRatioRef = useRef(0.5);
  const [rallyMode, setRallyMode] = useState(false);
  const rallyModeRef = useRef(false);
  const [muted, setMuted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(true);
  const [selectedCount, setSelectedCount] = useState(0);
  const [hasRallyOnSel, setHasRallyOnSel] = useState(false);
  const [soloBotCount, setSoloBotCount] = useState<number>(() => {
    const d = String(room.settings.planetCount ?? 'Balanced');
    return d === 'Compact' ? 3 : d === 'Massive' ? 5 : 4;
  });
  const [hud, setHud] = useState<HudSnapshot>({
    elapsed: 0,
    overtime: false,
    mode: resolveMode(room.mode),
    fogOfWar: Boolean(room.settings.fogOfWar ?? false),
    clashesEnabled: true,
    productionRate: Number(room.settings.productionRate ?? 1) || 1,
    commanders: [],
    selfAlive: true,
    selfIdx: 0,
    waitingForHost: !room.isHost,
    gameOver: null,
    coreHolderIdx: -1,
    coreHoldTopSec: 0,
    coreHoldTopColor: '#FDE047',
    coreHoldTopName: '',
    totalShips: 0,
    totalPlanets: 0
  });

  useEffect(() => {
    dispatchRatioRef.current = dispatchRatio;
  }, [dispatchRatio]);

  useEffect(() => {
    rallyModeRef.current = rallyMode;
  }, [rallyMode]);

  useEffect(() => {
    hostIdRef.current = room.players.find((p) => p.isHost)?.id ?? null;
  }, [room.players]);

  const getActiveState = useCallback((): SimWorldState | null => {
    return roomRef.current.isHost ? simRef.current?.state ?? null : clientStateRef.current;
  }, []);

  const syncSelectionMeta = useCallback(() => {
    const st = getActiveState();
    const selfIdx = selfIdxRef.current;
    // Prune planets no longer owned by self
    if (st) {
      for (const sid of Array.from(selectedIdsRef.current)) {
        const p = st.planets[sid];
        if (!p || p.ownerIdx !== selfIdx) {
          selectedIdsRef.current.delete(sid);
        }
      }
    }
    setSelectedCount(selectedIdsRef.current.size);
    let anyRally = false;
    if (st) {
      for (const sid of selectedIdsRef.current) {
        if (st.planets[sid]?.rallyTargetId >= 0) {
          anyRally = true;
          break;
        }
      }
    }
    setHasRallyOnSel(anyRally);
  }, [getActiveState]);

  const spawnShockwave = useCallback((x: number, y: number, color: string, maxRadius = 92, lineWidth = 4) => {
    if (shockwavesRef.current.length >= 36) {
      shockwavesRef.current.shift();
    }
    shockwavesRef.current.push({
      x,
      y,
      radius: 18,
      maxRadius,
      color,
      life: 0.56,
      maxLife: 0.56,
      lineWidth
    });
  }, []);

  const spawnSparks = useCallback((x: number, y: number, color: string, count = 12, speed = 115) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.9) * speed;
      sparksRef.current.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color,
        size: 1.8 + Math.random() * 2.4,
        life: 0.34 + Math.random() * 0.28,
        maxLife: 0.62
      });
    }
    if (sparksRef.current.length > 260) {
      sparksRef.current.splice(0, sparksRef.current.length - 260);
    }
  }, []);

  const spawnFloater = useCallback((x: number, y: number, text: string, color: string) => {
    if (floatersRef.current.length >= 24) {
      floatersRef.current.shift();
    }
    floatersRef.current.push({
      x,
      y,
      vy: -34,
      text,
      color,
      life: 0.95,
      maxLife: 0.95
    });
  }, []);

  const sendLanPacket = useCallback((payload: HostPacket | ClientCommandPacket) => {
    try {
      window.lanforge?.lan?.sendGamePacket(payload);
    } catch {
      // Safe fallback in isolated renderer tests
    }
  }, []);

  const buildHudSnapshot = useCallback((state: SimWorldState | null): HudSnapshot => {
    if (!state) {
      return {
        elapsed: 0,
        overtime: false,
        mode: resolveMode(roomRef.current.mode),
        fogOfWar: Boolean(roomRef.current.settings.fogOfWar ?? false),
        clashesEnabled: true,
        productionRate: Number(roomRef.current.settings.productionRate ?? 1) || 1,
        commanders: [],
        selfAlive: true,
        selfIdx: 0,
        waitingForHost: !roomRef.current.isHost,
        gameOver: null,
        coreHolderIdx: -1,
        coreHoldTopSec: 0,
        coreHoldTopColor: '#FDE047',
        coreHoldTopName: '',
        totalShips: 0,
        totalPlanets: 0
      };
    }

    const snaps = computeCommanderSnapshots(state);
    const selfIdx = state.commanders.findIndex((c) => c.id === roomRef.current.selfPlayerId);
    selfIdxRef.current = selfIdx >= 0 ? selfIdx : 0;

    let topHold = 0;
    let topColor = '#FDE047';
    let topName = '';
    for (const c of state.commanders) {
      if (c.coreHoldSec > topHold) {
        topHold = c.coreHoldSec;
        topColor = c.color;
        topName = c.name;
      }
    }

    const totalShips =
      state.planets.reduce((acc, p) => acc + (p.ownerIdx >= 0 ? p.ships : 0), 0) +
      state.fleets.reduce((acc, f) => acc + f.ships, 0);

    return {
      elapsed: state.elapsed,
      overtime: state.overtime,
      mode: state.mode,
      fogOfWar: state.settings.fogOfWar,
      clashesEnabled: state.settings.clashesEnabled,
      productionRate: state.settings.productionRate,
      commanders: state.commanders.map((c, i) => ({
        idx: c.idx,
        id: c.id,
        name: c.name,
        color: c.color,
        team: c.team,
        isBot: c.isBot,
        snap: snaps[i]
      })),
      selfAlive: state.commanders[selfIdxRef.current]?.alive ?? true,
      selfIdx: selfIdxRef.current,
      waitingForHost: false,
      gameOver: state.gameOver,
      coreHolderIdx: state.coreHolderIdx,
      coreHoldTopSec: topHold,
      coreHoldTopColor: topColor,
      coreHoldTopName: topName,
      totalShips,
      totalPlanets: state.planets.length
    };
  }, []);

  // Build host callbacks shared across initial start & rematch
  const createHostCallbacks = useCallback(() => {
    return {
      onLaunch: (fleet: FleetGroup, srcShips: number) => {
        const st = simRef.current?.state;
        if (!st) return;
        const isMine = fleet.ownerIdx === selfIdxRef.current;
        if (isMine || fleet.ships >= 18) {
          swarmAudio.launch(fleet.ships, isMine);
        }
        sendLanPacket({
          t: 'evt',
          matchId: st.matchId,
          k: 'launch',
          fleet: fleetToTuple(fleet),
          srcShips
        });
      },
      onClash: (
        x: number,
        y: number,
        colorA: string,
        colorB: string,
        intensity: number,
        idA: number,
        shipsA: number,
        idB: number,
        shipsB: number
      ) => {
        const st = simRef.current?.state;
        if (!st) return;
        spawnSparks(x, y, colorA, 7, 105);
        spawnSparks(x, y, colorB, 7, 105);
        spawnShockwave(x, y, '#F8FAFC', 26 + intensity * 24, 2);
        swarmAudio.clash();
        sendLanPacket({
          t: 'evt',
          matchId: st.matchId,
          k: 'clash',
          x: Math.round(x),
          y: Math.round(y),
          colorA,
          colorB,
          intensity: Math.round(intensity * 100) / 100,
          idA,
          shipsA,
          idB,
          shipsB
        });
      },
      onCapture: (planet: Planet, oldOwnerIdx: number, newOwnerIdx: number) => {
        const st = simRef.current?.state;
        if (!st) return;
        const newOwner = st.commanders[newOwnerIdx];
        if (!newOwner) return;
        spawnShockwave(planet.x, planet.y, newOwner.color, planet.radius * 3.4, 4.5);
        spawnSparks(planet.x, planet.y, newOwner.color, 18, 150);
        if (newOwnerIdx === selfIdxRef.current) {
          spawnFloater(planet.x, planet.y - planet.radius - 14, 'CAPTURED!', newOwner.color);
          swarmAudio.capture('mine');
        } else if (oldOwnerIdx === selfIdxRef.current) {
          spawnFloater(planet.x, planet.y - planet.radius - 14, 'LOST', '#FB7185');
          swarmAudio.capture('lost');
          selectedIdsRef.current.delete(planet.id);
          syncSelectionMeta();
        } else {
          swarmAudio.capture('other');
        }
        sendLanPacket({
          t: 'evt',
          matchId: st.matchId,
          k: 'capture',
          planetId: planet.id,
          oldOwnerIdx,
          newOwnerIdx,
          x: planet.x,
          y: planet.y,
          ships: planet.ships
        });
      },
      onArrive: (fleetId: number, planet: Planet, ships: number, isFriendly: boolean, color: string) => {
        const st = simRef.current?.state;
        if (!st) return;
        spawnSparks(planet.x, planet.y, color, isFriendly ? 3 : 6, isFriendly ? 55 : 85);
        sendLanPacket({
          t: 'evt',
          matchId: st.matchId,
          k: 'arrive',
          fleetId,
          planetId: planet.id,
          ships,
          isFriendly,
          color,
          x: planet.x,
          y: planet.y
        });
      },
      onCoreAlert: (secLeft: number) => {
        swarmAudio.coreAlert(secLeft);
      },
      onMatchOver: (result: MatchOverResult) => {
        const st = simRef.current?.state;
        if (!st) return;
        const me = st.commanders[selfIdxRef.current];
        const won =
          result.winnerTeam !== null
            ? me?.team === result.winnerTeam
            : result.winnerIdx === selfIdxRef.current;
        swarmAudio.matchOver(Boolean(won));
        sendLanPacket({ t: 'evt', matchId: st.matchId, k: 'over', result });
        setHud(buildHudSnapshot(st));
      }
    };
  }, [buildHudSnapshot, sendLanPacket, spawnFloater, spawnShockwave, spawnSparks, syncSelectionMeta]);

  const startHostMatch = useCallback(
    (botCountOverride?: number) => {
      if (!roomRef.current.isHost) return;
      const matchId = ++matchSeqRef.current;
      const seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
      const currentClashes = simRef.current?.state.settings.clashesEnabled ?? true;
      const initState = createInitialState(
        roomRef.current,
        matchId,
        seed,
        currentClashes,
        botCountOverride ?? (roomRef.current.players.length === 1 ? soloBotCount : undefined)
      );
      starfieldRef.current = createStarfield(seed);
      shockwavesRef.current = [];
      sparksRef.current = [];
      floatersRef.current = [];
      selectedIdsRef.current.clear();

      // Pre-select host homeworld immediately for effortless first move!
      const meIdx = initState.commanders.findIndex((c) => c.id === roomRef.current.selfPlayerId);
      selfIdxRef.current = meIdx >= 0 ? meIdx : 0;
      const home = initState.planets.find((p) => p.ownerIdx === selfIdxRef.current);
      if (home) selectedIdsRef.current.add(home.id);

      const sim = new SwarmSimulation(initState, createHostCallbacks());
      simRef.current = sim;
      syncSelectionMeta();
      setHud(buildHudSnapshot(initState));
      sendLanPacket(sim.buildInitPacket());
    },
    [buildHudSnapshot, createHostCallbacks, sendLanPacket, soloBotCount, syncSelectionMeta]
  );

  // Issue launch / rally / clearRally either locally (Host) or via LAN packet (Client)
  const issueLaunch = useCallback(
    (sources: number[], targetId: number, ratio: number) => {
      if (sources.length === 0) return;
      const validSources = sources.filter((s) => s !== targetId);
      if (validSources.length === 0) return;

      if (roomRef.current.isHost) {
        simRef.current?.launchFromPlanets(selfIdxRef.current, validSources, targetId, ratio);
      } else {
        sendLanPacket({
          t: 'cmd',
          k: 'launch',
          sources: validSources,
          targetId,
          ratio
        });
        swarmAudio.launch(12, true);
      }
    },
    [sendLanPacket]
  );

  const issueRally = useCallback(
    (sources: number[], targetId: number, ratio: number) => {
      if (sources.length === 0) return;
      if (roomRef.current.isHost) {
        const changed = simRef.current?.setRallyLines(selfIdxRef.current, sources, targetId) ?? 0;
        if (changed > 0) swarmAudio.rallySet();
      } else {
        sendLanPacket({
          t: 'cmd',
          k: 'rally',
          sources,
          targetId,
          ratio
        });
        swarmAudio.rallySet();
      }
      syncSelectionMeta();
    },
    [sendLanPacket, syncSelectionMeta]
  );

  const issueClearRally = useCallback(() => {
    const sources = Array.from(selectedIdsRef.current);
    if (sources.length === 0) return;
    if (roomRef.current.isHost) {
      simRef.current?.clearRallyLines(selfIdxRef.current, sources);
    } else {
      sendLanPacket({ t: 'cmd', k: 'clearRally', sources });
    }
    syncSelectionMeta();
  }, [sendLanPacket, syncSelectionMeta]);

  const toggleClashes = useCallback(() => {
    if (!roomRef.current.isHost || !simRef.current) return;
    const next = !simRef.current.state.settings.clashesEnabled;
    simRef.current.setClashesEnabled(next);
    sendLanPacket({
      t: 'evt',
      matchId: simRef.current.state.matchId,
      k: 'clashes',
      enabled: next
    });
    setHud(buildHudSnapshot(simRef.current.state));
  }, [buildHudSnapshot, sendLanPacket]);

  // Initial mount: Host creates match, Client requests init + listens for packets
  useEffect(() => {
    if (room.isHost) {
      startHostMatch();
    } else {
      sendLanPacket({ t: 'cmd', k: 'hello' });
    }

    const helloRetry = !room.isHost
      ? window.setInterval(() => {
          if (!clientStateRef.current) {
            sendLanPacket({ t: 'cmd', k: 'hello' });
          }
        }, 700)
      : null;

    const unsub = window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as HostPacket | ClientCommandPacket;

      if (roomRef.current.isHost) {
        // Host ONLY processes client command packets (never self-echoed snapshots!)
        if (pkt.t !== 'cmd') return;
        const sim = simRef.current;
        if (!sim) return;

        if (pkt.k === 'hello') {
          sendLanPacket(sim.buildInitPacket());
          return;
        }
        const cmdIdx = sim.state.commanders.findIndex((c) => c.id === fromId);
        if (cmdIdx < 0) return;

        if (pkt.k === 'launch') {
          sim.launchFromPlanets(cmdIdx, pkt.sources, pkt.targetId, pkt.ratio);
        } else if (pkt.k === 'rally') {
          sim.setRallyLines(cmdIdx, pkt.sources, pkt.targetId);
        } else if (pkt.k === 'clearRally') {
          sim.clearRallyLines(cmdIdx, pkt.sources);
        }
        return;
      }

      // Client side: ignore non-host packets if hostId known
      if (hostIdRef.current && fromId !== hostIdRef.current) return;
      if (pkt.t === 'cmd') return;

      if (pkt.t === 'init') {
        const st = hydrateFromInit(pkt);
        clientStateRef.current = st;
        starfieldRef.current = createStarfield(pkt.seed);
        shockwavesRef.current = [];
        sparksRef.current = [];
        floatersRef.current = [];
        selectedIdsRef.current.clear();
        const meIdx = st.commanders.findIndex((c) => c.id === roomRef.current.selfPlayerId);
        selfIdxRef.current = meIdx >= 0 ? meIdx : 0;
        const home = st.planets.find((p) => p.ownerIdx === selfIdxRef.current);
        if (home) selectedIdsRef.current.add(home.id);
        syncSelectionMeta();
        setHud(buildHudSnapshot(st));
        return;
      }

      const st = clientStateRef.current;
      if (!st || pkt.matchId !== st.matchId) return;

      if (pkt.t === 'snap') {
        applySnapToClient(st, pkt);
        syncSelectionMeta();
      } else if (pkt.t === 'evt') {
        if (pkt.k === 'launch') {
          const fleet = tupleToFleet(st, pkt.fleet);
          if (fleet) {
            // Avoid duplicate if reconciliation snapshot already created it
            if (!st.fleets.some((f) => f.id === fleet.id)) {
              st.fleets.push(fleet);
            }
            const src = st.planets[fleet.sourceId];
            if (src) {
              src.ships = pkt.srcShips;
              src.pulse = Math.max(src.pulse, 0.55);
            }
            if (fleet.ownerIdx === selfIdxRef.current || fleet.ships >= 20) {
              swarmAudio.launch(fleet.ships, fleet.ownerIdx === selfIdxRef.current);
            }
          }
        } else if (pkt.k === 'clash') {
          spawnSparks(pkt.x, pkt.y, pkt.colorA, 7, 105);
          spawnSparks(pkt.x, pkt.y, pkt.colorB, 7, 105);
          spawnShockwave(pkt.x, pkt.y, '#F8FAFC', 26 + pkt.intensity * 24, 2);
          const fa = st.fleets.find((f) => f.id === pkt.idA);
          const fb = st.fleets.find((f) => f.id === pkt.idB);
          if (fa) fa.ships = pkt.shipsA;
          if (fb) fb.ships = pkt.shipsB;
          st.fleets = st.fleets.filter((f) => f.ships > 0);
          swarmAudio.clash();
        } else if (pkt.k === 'capture') {
          const p = st.planets[pkt.planetId];
          const newOwner = st.commanders[pkt.newOwnerIdx];
          if (p && newOwner) {
            p.ownerIdx = pkt.newOwnerIdx;
            p.ships = pkt.ships;
            p.rallyTargetId = -1;
            p.pulse = 1.0;
            p.captureFlash = 1.0;
            spawnShockwave(p.x, p.y, newOwner.color, p.radius * 3.4, 4.5);
            spawnSparks(p.x, p.y, newOwner.color, 18, 150);
            if (pkt.newOwnerIdx === selfIdxRef.current) {
              spawnFloater(p.x, p.y - p.radius - 14, 'CAPTURED!', newOwner.color);
              swarmAudio.capture('mine');
            } else if (pkt.oldOwnerIdx === selfIdxRef.current) {
              spawnFloater(p.x, p.y - p.radius - 14, 'LOST', '#FB7185');
              swarmAudio.capture('lost');
              selectedIdsRef.current.delete(p.id);
              syncSelectionMeta();
            } else {
              swarmAudio.capture('other');
            }
          }
        } else if (pkt.k === 'arrive') {
          st.fleets = st.fleets.filter((f) => f.id !== pkt.fleetId);
          spawnSparks(pkt.x, pkt.y, pkt.color, pkt.isFriendly ? 3 : 6, pkt.isFriendly ? 55 : 85);
        } else if (pkt.k === 'clashes') {
          st.settings.clashesEnabled = pkt.enabled;
          setHud(buildHudSnapshot(st));
        } else if (pkt.k === 'over') {
          st.gameOver = pkt.result;
          const me = st.commanders[selfIdxRef.current];
          const won =
            pkt.result.winnerTeam !== null
              ? me?.team === pkt.result.winnerTeam
              : pkt.result.winnerIdx === selfIdxRef.current;
          swarmAudio.matchOver(Boolean(won));
          setHud(buildHudSnapshot(st));
        }
      }
    });

    return () => {
      if (helloRetry) clearInterval(helloRetry);
      unsub?.();
    };
    // Run once on mount for the active room match session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main High-FPS rAF Simulation + Canvas Rendering Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let simAccum = 0;
    let snapAccum = 0;
    let snapCount = 0;
    let hudAccum = 0;
    const SIM_DT = 1 / 30;
    const SNAP_DT = 1 / 18;

    const frame = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Host authoritative sim step (30 Hz fixed timestep)
      if (roomRef.current.isHost && simRef.current) {
        simAccum += dt;
        while (simAccum >= SIM_DT) {
          simRef.current.step(SIM_DT);
          simAccum -= SIM_DT;
        }
        snapAccum += dt;
        if (snapAccum >= SNAP_DT) {
          snapAccum = 0;
          snapCount++;
          const includeFleets = snapCount % 3 === 0;
          const includeStats = snapCount % 9 === 0;
          sendLanPacket(simRef.current.buildSnapPacket(includeFleets, includeStats));
        }
      } else if (clientStateRef.current) {
        advanceClientVisuals(clientStateRef.current, dt);
      }

      const activeState = getActiveState();
      if (activeState) {
        updateFogMemory(activeState, selfIdxRef.current);

        // Update VFX
        for (const sw of shockwavesRef.current) sw.life -= dt;
        shockwavesRef.current = shockwavesRef.current.filter((sw) => sw.life > 0);

        for (const sp of sparksRef.current) {
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.vx *= 0.94;
          sp.vy *= 0.94;
          sp.life -= dt;
        }
        sparksRef.current = sparksRef.current.filter((sp) => sp.life > 0);

        for (const fl of floatersRef.current) {
          fl.y += fl.vy * dt;
          fl.life -= dt;
        }
        floatersRef.current = floatersRef.current.filter((fl) => fl.life > 0);

        // Update canvas dimensions cleanly on DPR resize
        const cv = canvasRef.current;
        if (cv) {
          const rect = cv.getBoundingClientRect();
          if (rect.width > 10 && rect.height > 10) {
            const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
            const tw = Math.round(rect.width * dpr);
            const th = Math.round(rect.height * dpr);
            if (cv.width !== tw || cv.height !== th) {
              cv.width = tw;
              cv.height = th;
            }
            const tr = computeTransform(rect.width, rect.height);
            transformRef.current = tr;

            const ctx = cv.getContext('2d');
            if (ctx) {
              if (!starfieldRef.current || starfieldRef.current.seed !== activeState.seed) {
                starfieldRef.current = createStarfield(activeState.seed);
              }
              ctx.save();
              ctx.scale(dpr, dpr);
              renderSwarmWorld(
                ctx,
                activeState,
                starfieldRef.current,
                tr,
                now / 1000,
                {
                  selectedIds: selectedIdsRef.current,
                  hoveredPlanetId: hoveredPlanetRef.current,
                  isDraggingLaunch: isDraggingLaunchRef.current,
                  isBoxSelecting: isBoxSelectingRef.current,
                  isRallyDrag: isRallyDragRef.current,
                  dragStartWorld: pointerDownWorldRef.current,
                  pointerWorld: pointerWorldRef.current,
                  dispatchRatio: dispatchRatioRef.current,
                  selfIdx: selfIdxRef.current
                },
                shockwavesRef.current,
                sparksRef.current,
                floatersRef.current
              );
              ctx.restore();
            }
          }
        }
      }

      // Throttled HUD updates (~8 Hz)
      hudAccum += dt;
      if (hudAccum >= 0.125) {
        hudAccum = 0;
        syncSelectionMeta();
        setHud(buildHudSnapshot(activeState));
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [buildHudSnapshot, getActiveState, sendLanPacket, syncSelectionMeta]);

  // Keyboard shortcuts (1/2/3/4 ratio, Space/A select all, X clear rally, Esc deselect, M mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      swarmAudio.unlock();

      if (e.key === '1') setDispatchRatio(0.25);
      else if (e.key === '2') setDispatchRatio(0.5);
      else if (e.key === '3') setDispatchRatio(0.75);
      else if (e.key === '4') setDispatchRatio(1.0);
      else if (e.code === 'ArrowUp' || e.code === 'ArrowRight') {
        e.preventDefault();
        const idx = DISPATCH_RATIOS.findIndex((r) => Math.abs(r - dispatchRatioRef.current) < 0.01);
        const cur = idx >= 0 ? idx : 1;
        setDispatchRatio(DISPATCH_RATIOS[Math.min(DISPATCH_RATIOS.length - 1, cur + 1)]);
      } else if (e.code === 'ArrowDown' || e.code === 'ArrowLeft') {
        e.preventDefault();
        const idx = DISPATCH_RATIOS.findIndex((r) => Math.abs(r - dispatchRatioRef.current) < 0.01);
        const cur = idx >= 0 ? idx : 1;
        setDispatchRatio(DISPATCH_RATIOS[Math.max(0, cur - 1)]);
      } else if (e.code === 'Space' || e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const st = getActiveState();
        if (!st) return;
        selectedIdsRef.current.clear();
        let count = 0;
        for (const p of st.planets) {
          if (p.ownerIdx === selfIdxRef.current) {
            selectedIdsRef.current.add(p.id);
            count++;
          }
        }
        if (count > 0) swarmAudio.selectTick(count);
        syncSelectionMeta();
      } else if (e.key.toLowerCase() === 'x') {
        issueClearRally();
      } else if (e.key.toLowerCase() === 'r') {
        setRallyMode((prev) => !prev);
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((prev) => {
          const next = !prev;
          swarmAudio.setMuted(next);
          return next;
        });
      } else if (e.key === 'Escape') {
        selectedIdsRef.current.clear();
        setRallyMode(false);
        isDraggingLaunchRef.current = false;
        isBoxSelectingRef.current = false;
        isRallyDragRef.current = false;
        syncSelectionMeta();
      }
    };

    const onBlur = () => {
      isDraggingLaunchRef.current = false;
      isBoxSelectingRef.current = false;
      isRallyDragRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [getActiveState, issueClearRally, syncSelectionMeta]);

  // Helper: find planet under world coordinates with generous magnetic hit padding
  const hitTestPlanet = useCallback(
    (wx: number, wy: number, extraPad = 12): number => {
      const st = getActiveState();
      if (!st) return -1;
      let bestId = -1;
      let bestDist = Infinity;
      for (const p of st.planets) {
        const d = Math.hypot(p.x - wx, p.y - wy);
        if (d <= p.radius + extraPad && d < bestDist) {
          bestDist = d;
          bestId = p.id;
        }
      }
      return bestId;
    },
    [getActiveState]
  );

  const getLocalWorldPos = useCallback((ev: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top, transformRef.current);
  }, []);

  const handlePointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    swarmAudio.unlock();
    const st = getActiveState();
    if (!st || st.gameOver) return;

    const wpos = getLocalWorldPos(ev);
    pointerDownWorldRef.current = wpos;
    pointerWorldRef.current = wpos;
    pointerMovedRef.current = false;
    const hitId = hitTestPlanet(wpos.x, wpos.y, 12);
    hoveredPlanetRef.current = hitId;

    // RIGHT CLICK -> Instant Launch or Shift+Right-Click Rally!
    if (ev.button === 2) {
      if (hitId >= 0 && selectedIdsRef.current.size > 0) {
        if (ev.shiftKey || rallyModeRef.current) {
          issueRally(Array.from(selectedIdsRef.current), hitId, dispatchRatioRef.current);
        } else {
          issueLaunch(Array.from(selectedIdsRef.current), hitId, dispatchRatioRef.current);
        }
      }
      return;
    }

    if (ev.button !== 0) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);

    if (hitId >= 0) {
      const planet = st.planets[hitId];
      if (planet.ownerIdx === selfIdxRef.current) {
        // Double click own planet -> Select ALL owned planets!
        const now = performance.now();
        if (lastClickRef.current.id === hitId && now - lastClickRef.current.time < 320) {
          selectedIdsRef.current.clear();
          for (const p of st.planets) {
            if (p.ownerIdx === selfIdxRef.current) selectedIdsRef.current.add(p.id);
          }
          swarmAudio.selectTick(selectedIdsRef.current.size);
          syncSelectionMeta();
          lastClickRef.current = { id: -1, time: 0 };
          return;
        }
        lastClickRef.current = { id: hitId, time: now };

        if (!selectedIdsRef.current.has(hitId)) {
          if (!ev.shiftKey) selectedIdsRef.current.clear();
          selectedIdsRef.current.add(hitId);
          swarmAudio.selectTick(selectedIdsRef.current.size);
        }
        dragOriginPlanetRef.current = hitId;
        isDraggingLaunchRef.current = !rallyModeRef.current;
        isRallyDragRef.current = rallyModeRef.current || ev.shiftKey;
        syncSelectionMeta();
        return;
      }

      // Clicking enemy/neutral planet while owning selected planets launches directly!
      if (selectedIdsRef.current.size > 0) {
        if (ev.shiftKey || rallyModeRef.current) {
          issueRally(Array.from(selectedIdsRef.current), hitId, dispatchRatioRef.current);
        } else {
          issueLaunch(Array.from(selectedIdsRef.current), hitId, dispatchRatioRef.current);
        }
        return;
      }
    }

    // Empty space -> start Box Select!
    dragOriginPlanetRef.current = -1;
    isBoxSelectingRef.current = true;
    isDraggingLaunchRef.current = false;
    isRallyDragRef.current = false;
    if (!ev.shiftKey) {
      selectedIdsRef.current.clear();
      syncSelectionMeta();
    }
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const st = getActiveState();
    if (!st) return;

    const wpos = getLocalWorldPos(ev);
    pointerWorldRef.current = wpos;
    if (Math.hypot(wpos.x - pointerDownWorldRef.current.x, wpos.y - pointerDownWorldRef.current.y) > 8) {
      pointerMovedRef.current = true;
    }

    const hitId = hitTestPlanet(wpos.x, wpos.y, 13);
    hoveredPlanetRef.current = hitId;

    // Galcon-style sweep chain-selection while dragging from an owned planet!
    if ((isDraggingLaunchRef.current || isRallyDragRef.current) && hitId >= 0) {
      const p = st.planets[hitId];
      if (p.ownerIdx === selfIdxRef.current && !selectedIdsRef.current.has(hitId) && !isRallyDragRef.current) {
        selectedIdsRef.current.add(hitId);
        swarmAudio.selectTick(selectedIdsRef.current.size);
        syncSelectionMeta();
      }
    }

    // Live box-select preview highlights owned planets inside rect
    if (isBoxSelectingRef.current) {
      const minX = Math.min(pointerDownWorldRef.current.x, wpos.x);
      const maxX = Math.max(pointerDownWorldRef.current.x, wpos.x);
      const minY = Math.min(pointerDownWorldRef.current.y, wpos.y);
      const maxY = Math.max(pointerDownWorldRef.current.y, wpos.y);
      const prevSize = selectedIdsRef.current.size;
      if (!ev.shiftKey) selectedIdsRef.current.clear();
      for (const p of st.planets) {
        if (p.ownerIdx === selfIdxRef.current && p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) {
          selectedIdsRef.current.add(p.id);
        }
      }
      if (selectedIdsRef.current.size > prevSize) {
        swarmAudio.selectTick(selectedIdsRef.current.size);
      }
      syncSelectionMeta();
    }
  };

  const handlePointerUp = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    }

    const st = getActiveState();
    const wpos = getLocalWorldPos(ev);
    const hitId = hitTestPlanet(wpos.x, wpos.y, 16);

    if (st && !st.gameOver && (isDraggingLaunchRef.current || isRallyDragRef.current)) {
      if (pointerMovedRef.current && hitId >= 0) {
        const sources = Array.from(selectedIdsRef.current);
        if (isRallyDragRef.current) {
          issueRally(sources, hitId, dispatchRatioRef.current);
        } else {
          issueLaunch(sources, hitId, dispatchRatioRef.current);
        }
      }
    }

    isDraggingLaunchRef.current = false;
    isBoxSelectingRef.current = false;
    isRallyDragRef.current = false;
    dragOriginPlanetRef.current = -1;
    syncSelectionMeta();
  };

  const handlePointerCancel = () => {
    isDraggingLaunchRef.current = false;
    isBoxSelectingRef.current = false;
    isRallyDragRef.current = false;
    dragOriginPlanetRef.current = -1;
  };

  // Non-passive wheel listener so adjusting dispatch ratio never triggers passive preventDefault warnings
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const idx = DISPATCH_RATIOS.findIndex((r) => Math.abs(r - dispatchRatioRef.current) < 0.01);
      const cur = idx >= 0 ? idx : 1;
      const nextIdx = ev.deltaY < 0
        ? Math.min(DISPATCH_RATIOS.length - 1, cur + 1)
        : Math.max(0, cur - 1);
      setDispatchRatio(DISPATCH_RATIOS[nextIdx]);
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, []);

  // Sorted live leaderboard
  const sortedRoster = useMemo(() => {
    return [...hud.commanders].sort((a, b) => {
      if (a.snap.alive !== b.snap.alive) return a.snap.alive ? -1 : 1;
      return b.snap.totalPower - a.snap.totalPower;
    });
  }, [hud.commanders]);

  // Final scoreboard sorted
  const finalBoard = useMemo(() => {
    if (!hud.gameOver) return [];
    const go = hud.gameOver;
    return go.commanders
      .map((c, i) => ({ ...c, power: go.finalPower[i] ?? 0 }))
      .sort((a, b) => {
        const aWin = go.winnerTeam ? a.team === go.winnerTeam : a.idx === go.winnerIdx;
        const bWin = go.winnerTeam ? b.team === go.winnerTeam : b.idx === go.winnerIdx;
        if (aWin !== bWin) return aWin ? -1 : 1;
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        return b.power - a.power;
      });
  }, [hud.gameOver]);

  const modeClass =
    hud.mode === 'Blitz 2x Speed'
      ? 'is-blitz'
      : hud.mode === 'King of the Core'
      ? 'is-core'
      : hud.mode === 'Team Sector War'
      ? 'is-team'
      : '';

  const modeShort =
    hud.mode === 'Galactic Free-for-All'
      ? 'FFA'
      : hud.mode === 'Team Sector War'
      ? 'TEAM WAR'
      : hud.mode === 'King of the Core'
      ? 'MEGA-CORE'
      : 'BLITZ 2×';

  const meInResult = hud.gameOver?.commanders[hud.selfIdx];
  const didIWin = Boolean(
    hud.gameOver &&
      (hud.gameOver.winnerTeam
        ? meInResult?.team === hud.gameOver.winnerTeam
        : hud.gameOver.winnerIdx === hud.selfIdx)
  );

  const selectAllOwned = () => {
    const st = getActiveState();
    if (!st) return;
    selectedIdsRef.current.clear();
    for (const p of st.planets) {
      if (p.ownerIdx === selfIdxRef.current) selectedIdsRef.current.add(p.id);
    }
    if (selectedIdsRef.current.size > 0) swarmAudio.selectTick(selectedIdsRef.current.size);
    syncSelectionMeta();
  };

  return (
    <div className="srts-root">
      {/* Live Full-Bleed Orbital Starfield Canvas */}
      <canvas
        ref={canvasRef}
        className="srts-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Top Floating Instrument Bar */}
      <header className="srts-topbar">
        <div className="srts-topbar-left">
          <span className={`srts-mode-badge ${modeClass}`}>{modeShort}</span>
          <span className={`srts-clock ${hud.overtime ? 'is-overtime' : ''}`}>
            {formatClock(hud.elapsed)}
          </span>
          {hud.overtime && <span className="srts-meta-pill" style={{ color: '#FDE047', borderColor: 'rgba(250,204,21,0.4)' }}>SURGE</span>}
          {hud.fogOfWar && (
            <span className="srts-meta-pill is-fog">
              <EyeOff size={10} style={{ verticalAlign: '-1px', marginRight: 3 }} />
              FOG
            </span>
          )}
          <span className="srts-meta-pill">{hud.totalShips} SHIPS</span>
          {hud.productionRate > 1 && (
            <span className="srts-meta-pill">{hud.productionRate}× PROD</span>
          )}
        </div>

        {/* Center Galactic Dominance Tug-of-War Meter */}
        <div className="srts-dom-wrap">
          <div className="srts-dom-header">
            <span>GALACTIC DOMINANCE</span>
            {hud.mode === 'King of the Core' && hud.coreHoldTopSec > 0 ? (
              <span className="srts-core-meter" style={{ color: hud.coreHoldTopColor }}>
                CORE {hud.coreHoldTopName.slice(0, 10).toUpperCase()} {Math.floor(hud.coreHoldTopSec)}/{CORE_WIN_SECONDS}s
              </span>
            ) : (
              <span>{hud.totalPlanets} WORLDS</span>
            )}
          </div>
          <div className="srts-dom-bar" aria-label="Galactic dominance meter">
            {hud.commanders
              .filter((c) => c.snap.sharePct > 0.2)
              .map((c) => (
                <div
                  key={c.id}
                  className="srts-dom-seg"
                  title={`${c.name}: ${c.snap.sharePct.toFixed(1)}%`}
                  style={{
                    width: `${c.snap.sharePct}%`,
                    background: c.color
                  }}
                />
              ))}
          </div>
        </div>

        <div className="srts-topbar-right">
          {room.isHost && (
            <button
              type="button"
              className={`srts-icon-btn ${hud.clashesEnabled ? 'is-active' : ''}`}
              title="Toggle mid-space fleet clashes"
              onClick={toggleClashes}
            >
              <Sparkles size={13} />
              <span>Clash</span>
            </button>
          )}
          <button
            type="button"
            className={`srts-icon-btn ${helpOpen ? 'is-active' : ''}`}
            title="Controls & Planet Types"
            onClick={() => setHelpOpen((v) => !v)}
          >
            <HelpCircle size={14} />
          </button>
          <button
            type="button"
            className="srts-icon-btn"
            title={muted ? 'Unmute SFX (M)' : 'Mute SFX (M)'}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              swarmAudio.setMuted(next);
            }}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          {room.isHost && (
            <button
              type="button"
              className="srts-icon-btn is-warn"
              title="Start new symmetric galaxy"
              onClick={() => startHostMatch()}
            >
              <RotateCcw size={13} />
              <span>Rematch</span>
            </button>
          )}
          <button
            type="button"
            className="srts-icon-btn"
            title="Return to Pre-Game Lobby"
            onClick={onExitToLobby}
          >
            <ArrowLeft size={13} />
            <span>Lobby</span>
          </button>
          <button
            type="button"
            className="srts-icon-btn is-danger"
            title="Leave Room"
            onClick={onLeaveRoom}
          >
            <LogOut size={13} />
          </button>
        </div>
      </header>

      {/* Spectating banner if eliminated */}
      {!hud.selfAlive && !hud.gameOver && !hud.waitingForHost && (
        <div className="srts-spec-pill">ELIMINATED • SPECTATING GALAXY</div>
      )}

      {hud.waitingForHost && (
        <div className="srts-spec-pill" style={{ background: 'rgba(129,140,248,0.2)', borderColor: 'rgba(129,140,248,0.45)', color: '#E0E7FF' }}>
          SYNCING STAR MAP FROM HOST…
        </div>
      )}

      {/* Collapsible Live Commander Roster */}
      {!helpOpen && sortedRoster.length > 0 && (
        <aside className="srts-roster">
          <button
            type="button"
            className="srts-roster-toggle"
            onClick={() => setRosterOpen((v) => !v)}
          >
            {rosterOpen ? 'HIDE FLEETS' : `FLEETS (${sortedRoster.length})`}
          </button>
          {rosterOpen &&
            sortedRoster.map((c) => {
              const isMe = c.idx === hud.selfIdx;
              const teamTag = hud.mode === 'Team Sector War' && c.team !== 'FFA' ? `[${c.team}] ` : '';
              return (
                <div
                  key={c.id}
                  className={`srts-roster-row ${isMe ? 'is-me' : ''} ${!c.snap.alive ? 'is-dead' : ''}`}
                >
                  <span
                    className="srts-roster-dot"
                    style={{
                      background: c.color,
                      boxShadow: hud.mode === 'Team Sector War' && c.team !== 'FFA'
                        ? `0 0 0 1.5px ${TEAM_COLORS[c.team].hex}`
                        : undefined
                    }}
                  />
                  <span className="srts-roster-name">
                    {teamTag}{c.name}{isMe ? ' (YOU)' : ''}
                  </span>
                  <span className="srts-roster-val">
                    {Math.round(c.snap.sharePct)}%
                  </span>
                </div>
              );
            })}
        </aside>
      )}

      {/* Quick Controls & Special Worlds Popover */}
      {helpOpen && (
        <div className="srts-help-card">
          <h3 className="srts-help-title">
            <span>Swarm Controls &amp; Worlds</span>
            <button
              type="button"
              className="srts-icon-btn"
              style={{ minWidth: 24, height: 24, padding: 0 }}
              onClick={() => setHelpOpen(false)}
            >
              <X size={13} />
            </button>
          </h3>
          <div className="srts-help-grid">
            <div className="srts-help-row"><span>Launch / Sweep-Select</span><span className="srts-kbd">L-Drag</span></div>
            <div className="srts-help-row"><span>Box-Select Worlds</span><span className="srts-kbd">Drag Space</span></div>
            <div className="srts-help-row"><span>Select All Owned</span><span className="srts-kbd">Space / 2×Click</span></div>
            <div className="srts-help-row"><span>Send Selected</span><span className="srts-kbd">R-Click</span></div>
            <div className="srts-help-row"><span>Auto Rally Stream</span><span className="srts-kbd">Shift + R-Click</span></div>
            <div className="srts-help-row"><span>Clear Selected Rally</span><span className="srts-kbd">X</span></div>
            <div className="srts-help-row"><span>Dispatch Ratio</span><span className="srts-kbd">Wheel / 1-4</span></div>
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', margin: '4px 0' }} />
            <div className="srts-help-row"><span style={{ color: '#FBBF24' }}>Forge Core (2×)</span><span>2× Ship Growth</span></div>
            <div className="srts-help-row"><span style={{ color: '#38BDF8' }}>Shield Bastion (ARM)</span><span>1.4× Defense</span></div>
            <div className="srts-help-row"><span style={{ color: '#C084FC' }}>Warp Relay (SPD)</span><span>1.6× Travel Speed</span></div>
            <div className="srts-help-row"><span style={{ color: '#FDE047' }}>Mega-Star Core</span><span>Hold 60s to Win</span></div>
          </div>
        </div>
      )}

      {/* Subtle Bottom-Left Hint */}
      <div className="srts-hint-line">
        Drag to launch • Sweep owned to chain • Shift+R-Click rally • Wheel %
      </div>

      {/* Bottom Floating Tactical Dock */}
      <div className="srts-dock">
        <div className="srts-ratio-group" role="group" aria-label="Fleet dispatch ratio">
          {DISPATCH_RATIOS.map((r, i) => (
            <button
              key={r}
              type="button"
              className={`srts-ratio-btn ${Math.abs(dispatchRatio - r) < 0.01 ? 'is-active' : ''}`}
              title={`Send ${Math.round(r * 100)}% (Key ${i + 1})`}
              onClick={() => setDispatchRatio(r)}
            >
              {Math.round(r * 100)}%
            </button>
          ))}
        </div>

        <span className="srts-dock-sep" />

        <button
          type="button"
          className="srts-dock-btn"
          title="Select all owned planets (Space)"
          onClick={selectAllOwned}
        >
          <Crosshair size={13} />
          <span>All ({selectedCount})</span>
        </button>

        <button
          type="button"
          className={`srts-dock-btn ${rallyMode ? 'is-active' : ''}`}
          title="Toggle continuous Rally Line mode (R)"
          onClick={() => setRallyMode((v) => !v)}
        >
          <Route size={13} />
          <span>Rally</span>
        </button>

        {hasRallyOnSel && (
          <button
            type="button"
            className="srts-dock-btn"
            title="Clear rally line on selected planets (X)"
            onClick={issueClearRally}
          >
            <X size={13} />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Victory / Match Over Modal */}
      {hud.gameOver && (
        <div className="srts-overlay">
          <div className="srts-modal">
            <div
              className="srts-modal-kicker"
              style={{ color: didIWin ? '#34D399' : '#FB7185' }}
            >
              {hud.gameOver.reason === 'core'
                ? 'MEGA-STAR DOMINANCE VICTORY'
                : hud.gameOver.reason === 'timeout'
                ? 'SECTOR COMMAND DECISION'
                : 'GALACTIC CONQUEST COMPLETE'}
            </div>
            <h2 className="srts-modal-title">
              {hud.gameOver.winnerTeam
                ? `Team ${hud.gameOver.winnerTeam} Controls the Sector`
                : didIWin
                ? 'Galaxy Conquered!'
                : `${hud.gameOver.commanders[hud.gameOver.winnerIdx]?.name ?? 'Rival'} Wins`}
            </h2>
            <p className="srts-modal-sub">
              {hud.mode} • Duration {formatClock(hud.gameOver.durationSec)} •{' '}
              {didIWin ? 'Your swarm eclipsed every rival fleet.' : 'Re-launch to test a fresh symmetric star map.'}
            </p>

            <div className="srts-score-list">
              <div className="srts-score-row srts-score-head">
                <span>#</span>
                <span />
                <span>Commander</span>
                <span style={{ textAlign: 'right' }}>Captured</span>
                <span style={{ textAlign: 'right' }}>Launched</span>
                <span style={{ textAlign: 'right' }}>Peak %</span>
              </div>
              {finalBoard.map((c, idx) => {
                const isWinner = hud.gameOver!.winnerTeam
                  ? c.team === hud.gameOver!.winnerTeam
                  : c.idx === hud.gameOver!.winnerIdx;
                return (
                  <div
                    key={c.id}
                    className={`srts-score-row ${isWinner ? 'is-winner' : ''}`}
                  >
                    <span className="tabular" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: isWinner ? '#FDE047' : '#8898B6' }}>
                      {idx === 0 ? <Trophy size={13} /> : idx + 1}
                    </span>
                    <span className="srts-roster-dot" style={{ background: c.color }} />
                    <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.name}{c.idx === hud.selfIdx ? ' (YOU)' : ''}
                      {c.isBot ? ' · AI' : ''}
                    </span>
                    <span className="tabular" style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>
                      {c.planetsCaptured}
                    </span>
                    <span className="tabular" style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>
                      {c.shipsLaunched}
                    </span>
                    <span className="tabular" style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', color: '#A5B4FC' }}>
                      {c.peakDominance.toFixed(0)}%
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="srts-modal-actions">
              {room.isHost && room.players.length === 1 ? (
                <div className="srts-solo-bots">
                  <Flame size={13} color="#FBBF24" />
                  <span>AI Rivals:</span>
                  {[1, 3, 5, 7, 9].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      className={`srts-bot-chip ${soloBotCount === cnt ? 'is-active' : ''}`}
                      onClick={() => setSoloBotCount(cnt)}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="srts-meta-pill">
                  {room.isHost ? 'Ready for next galaxy' : 'Waiting for Host rematch…'}
                </span>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                {room.isHost && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => startHostMatch(room.players.length === 1 ? soloBotCount : undefined)}
                  >
                    <RotateCcw size={14} />
                    Play Again
                  </button>
                )}
                <button type="button" className="btn btn-ghost" onClick={onExitToLobby}>
                  Lobby
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
