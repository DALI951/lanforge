import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronRight,
  LogOut,
  Medal,
  RotateCcw,
  Square,
  Table2,
  Trophy,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { GolfAudio } from './audio';
import { buildPlaylist, getHoleById } from './courses';
import {
  GolfRenderer,
  computeViewport,
  createVisualState,
  ingestSimEvents,
  stepVisuals
} from './renderer';
import {
  FIXED_DT,
  MiniGolfHostSim,
  SnapshotInterpolator,
  deriveSettings
} from './simulation';
import { computeCourseMedal, getCourseBest, getHoleBest } from './storage';
import {
  MIN_PUTT_POWER,
  POWERUP_META,
  type AimState,
  type BallState,
  type GamePacketPayload,
  type GhostSample,
  type HoleDefinition,
  type HoleScoreEntry,
  type HostSnapshotPacket,
  type MedalTier,
  type PlayerMeta,
  type SimEvent
} from './types';
import './styles.css';

function formatTime(ms: number): string {
  const s = Math.max(0, ms / 1000);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return mins > 0 ? `${mins}:${rem.toFixed(1).padStart(4, '0')}` : `${rem.toFixed(1)}s`;
}

function mapRoomPlayers(room: BuiltInGameProps['room']): PlayerMeta[] {
  return room.players.map((p) => ({
    id: p.id,
    name: p.name,
    color: p.avatarColor || '#2DD4BF',
    badge: p.avatarBadge || p.name.slice(0, 2).toUpperCase(),
    isBot: p.isBot,
    isHost: p.isHost,
    disconnected: Boolean(p.disconnected)
  }));
}

function playSoundForEvents(audio: GolfAudio, events: SimEvent[]): void {
  for (const ev of events) {
    switch (ev.kind) {
      case 'putt':
        audio.play('putt', Math.max(0.4, ev.intensity ?? 0.7));
        break;
      case 'wall':
        audio.play('wall', ev.intensity ?? 0.5);
        break;
      case 'bumper':
        audio.play('bumper', ev.intensity ?? 0.8);
        break;
      case 'clack':
        audio.play('clack', ev.intensity ?? 0.7);
        break;
      case 'windmill':
        audio.play('windmill', ev.intensity ?? 0.7);
        break;
      case 'portal':
        audio.play('portal', 1);
        break;
      case 'jump':
        audio.play('jump', 1);
        break;
      case 'splash':
        audio.play('splash', 1);
        break;
      case 'lava':
        audio.play('lava', 1);
        break;
      case 'pickup':
        audio.play('pickup', 1);
        break;
      case 'glue':
        audio.play('glue', 1);
        break;
      case 'shockwave':
        audio.play('shockwave', 1);
        break;
      case 'cube':
        audio.play('cube', 1);
        break;
      case 'magnet':
        audio.play('magnet', 1);
        break;
      case 'sink':
        audio.play('sink', 1);
        break;
      case 'hole_in_one':
        audio.play('hole_in_one', 1);
        break;
      case 'countdown':
        audio.play('countdown', 1);
        break;
      case 'banner':
        if (ev.text?.includes('CHAMPIONSHIP')) audio.play('victory', 1);
        break;
    }
  }
}

function computeTotals(
  players: PlayerMeta[],
  scorecard: Record<string, HoleScoreEntry[]>,
  balls: BallState[],
  holeIdx: number,
  phase: string,
  isSpeed: boolean
) {
  return players
    .map((p) => {
      const rows = scorecard[p.id] ?? [];
      const doneStrokes = rows.reduce((acc, r) => acc + (r?.strokes ?? 0), 0);
      const doneTime = rows.reduce((acc, r) => acc + (r?.timeMs ?? 0), 0);
      const liveBall = balls.find((b) => b.id === p.id);
      const inCurrentHole =
        (phase === 'playing' || phase === 'intro') && !rows[holeIdx] && Boolean(liveBall);
      const liveDisplayStrokes = doneStrokes + (inCurrentHole && liveBall ? liveBall.strokes : 0);
      const liveDisplayTime =
        doneTime +
        (inCurrentHole && liveBall && liveBall.finished
          ? liveBall.finishTimeMs + (isSpeed ? liveBall.penalties * 2000 : 0)
          : 0);
      return {
        player: p,
        rows,
        strokes: doneStrokes,
        liveDisplayStrokes,
        timeMs: liveDisplayTime,
        finishedHole: Boolean(liveBall?.finished),
        holeStrokes: liveBall?.strokes ?? 0,
        collisionsDealt: liveBall?.collisionsDealt ?? 0,
        hazardsHit: liveBall?.hazardsHit ?? 0,
        powerUpsUsed: liveBall?.powerUpsUsed ?? 0,
        holeInOnes: liveBall?.holeInOnes ?? 0
      };
    })
    .sort((a, b) => {
      if (isSpeed) {
        if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
        return a.liveDisplayStrokes - b.liveDisplayStrokes;
      }
      if (a.liveDisplayStrokes !== b.liveDisplayStrokes) return a.liveDisplayStrokes - b.liveDisplayStrokes;
      return a.timeMs - b.timeMs;
    });
}

function medalLabel(m: MedalTier): string {
  if (m === 'gold') return 'GOLD';
  if (m === 'silver') return 'SILVER';
  if (m === 'bronze') return 'BRONZE';
  return '—';
}

export const StageComponent: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<GolfAudio>(new GolfAudio());
  const rendererRef = useRef<GolfRenderer>(new GolfRenderer());
  const visualsRef = useRef(createVisualState());
  const hostSimRef = useRef<MiniGolfHostSim | null>(null);
  const interpRef = useRef<SnapshotInterpolator>(new SnapshotInterpolator());
  const lastEventIdRef = useRef(0);
  const clientSeqRef = useRef(1);
  const pointerDownWorldRef = useRef<{ x: number; y: number } | null>(null);
  const aimRef = useRef<AimState>({
    active: false,
    startX: 0,
    startY: 0,
    currX: 0,
    currY: 0,
    dirX: 1,
    dirY: 0,
    power: 0
  });
  const roomRef = useRef(room);
  roomRef.current = room;
  const hudSnapRef = useRef<HostSnapshotPacket | null>(null);
  const ghostCacheRef = useRef<{ holeId: string; samples: GhostSample[] | null }>({ holeId: '', samples: null });

  const settings = useMemo(() => deriveSettings(room.mode, room.settings), [room.mode, room.settings]);
  const [muted, setMuted] = useState(false);
  const [showBoardOverlay, setShowBoardOverlay] = useState(false);
  const [hudSnap, setHudSnap] = useState<HostSnapshotPacket | null>(null);
  const [practiceBots, setPracticeBots] = useState(0);
  const [selfAtRest, setSelfAtRest] = useState(true);
  const [uiBalls, setUiBalls] = useState<BallState[]>([]);

  const soloHumanOnly = useMemo(
    () => room.players.filter((p) => !p.isBot).length === 1,
    [room.players]
  );

  // Initialize Host Simulation once on host mount
  useEffect(() => {
    if (!room.isHost) {
      hostSimRef.current = null;
      return;
    }
    const sim = new MiniGolfHostSim(mapRoomPlayers(room), settings, room.selfPlayerId);
    hostSimRef.current = sim;
    const initSnap = sim.buildSnapshot();
    hudSnapRef.current = initSnap;
    setHudSnap(initSnap);
    setUiBalls(sim.balls.map((b) => ({ ...b })));
    window.lanforge?.lan.sendGamePacket(initSnap);

    return () => {
      hostSimRef.current = null;
    };
    // Re-init only when host status, room launch, or primitive game settings change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, room.roomId, room.startedAt, settings.course, settings.mode, settings.collisions, settings.powerups]);

  // Keep host simulation synced with joining/leaving lobby players
  useEffect(() => {
    if (room.isHost && hostSimRef.current) {
      hostSimRef.current.syncLobbyPlayers(mapRoomPlayers(room));
    }
  }, [room.isHost, room.players]);

  // LAN Packet subscription (Host processes client inputs; Clients ingest host snapshots)
  useEffect(() => {
    const api = window.lanforge?.lan;
    if (!api) return;

    const unsub = api.onGamePacket(({ fromId, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const msg = payload as GamePacketPayload;

      if (roomRef.current.isHost) {
        const sim = hostSimRef.current;
        if (!sim) return;
        // Ignore our own echoed snapshots
        if (msg.k === 'mg:snap') return;
        if (fromId === roomRef.current.selfPlayerId && (msg.k === 'mg:putt' || msg.k === 'mg:powerup')) {
          return;
        }
        if (msg.k === 'mg:putt') {
          sim.handlePuttInput(fromId, msg.dx, msg.dy, msg.power, msg.seq);
        } else if (msg.k === 'mg:powerup') {
          sim.handlePowerUpInput(fromId, msg.seq);
        } else if (msg.k === 'mg:sync-req') {
          api.sendGamePacket(sim.buildSnapshot());
        }
      } else {
        // Client receives snapshots from Host
        if (msg.k === 'mg:snap') {
          interpRef.current.push(msg);
          // Process new transient events once
          const freshEvents = msg.events.filter((ev) => ev.id > lastEventIdRef.current);
          if (freshEvents.length > 0) {
            lastEventIdRef.current = freshEvents[freshEvents.length - 1].id;
            const hole = getHoleById(msg.holeId);
            ingestSimEvents(visualsRef.current, freshEvents, hole);
            playSoundForEvents(audioRef.current, freshEvents);
          }
          const phaseOrHoleChanged =
            !hudSnapRef.current ||
            hudSnapRef.current.phase !== msg.phase ||
            hudSnapRef.current.holeIdx !== msg.holeIdx;
          hudSnapRef.current = msg;
          if (phaseOrHoleChanged) {
            setHudSnap(msg);
          }
        }
      }
    });

    if (!room.isHost) {
      api.sendGamePacket({ k: 'mg:sync-req', playerId: room.selfPlayerId });
    }

    return unsub;
  }, [room.isHost, room.selfPlayerId]);

  // Toggle mute
  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current.setMuted(next);
      return next;
    });
  }, []);

  // Trigger held power-up
  const triggerPowerUp = useCallback(() => {
    audioRef.current.unlock();
    if (roomRef.current.isHost && hostSimRef.current) {
      hostSimRef.current.handlePowerUpInput(roomRef.current.selfPlayerId);
    } else {
      window.lanforge?.lan.sendGamePacket({
        k: 'mg:powerup',
        seq: clientSeqRef.current++,
        playerId: roomRef.current.selfPlayerId
      });
    }
  }, []);

  // Host actions
  const handleRematch = useCallback(() => {
    audioRef.current.unlock();
    if (!roomRef.current.isHost || !hostSimRef.current) return;
    visualsRef.current = createVisualState();
    ghostCacheRef.current = { holeId: '', samples: null };
    hostSimRef.current.resetMatch(mapRoomPlayers(roomRef.current), settings, true);
    const snap = hostSimRef.current.buildSnapshot();
    setHudSnap(snap);
    setShowBoardOverlay(false);
    window.lanforge?.lan.sendGamePacket(snap);
  }, [settings]);

  const handleNextHole = useCallback(() => {
    if (!roomRef.current.isHost || !hostSimRef.current) return;
    hostSimRef.current.advanceFromScorecard();
    const snap = hostSimRef.current.buildSnapshot();
    setHudSnap(snap);
    window.lanforge?.lan.sendGamePacket(snap);
  }, []);

  const handleTogglePracticeBots = useCallback(() => {
    if (!roomRef.current.isHost || !hostSimRef.current || !soloHumanOnly) return;
    const nextCount = practiceBots === 0 ? 3 : practiceBots === 3 ? 5 : 0;
    setPracticeBots(nextCount);
    hostSimRef.current.setPracticeBots(nextCount);
    const snap = hostSimRef.current.buildSnapshot();
    setHudSnap(snap);
    window.lanforge?.lan.sendGamePacket(snap);
  }, [practiceBots, soloHumanOnly]);

  // Keyboard shortcuts + window blur aim cleanup
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Space' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        triggerPowerUp();
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        setShowBoardOverlay((v) => !v);
      } else if (e.key === 'Escape') {
        if (aimRef.current.active) {
          aimRef.current.active = false;
          pointerDownWorldRef.current = null;
          canvasRef.current?.classList.remove('is-dragging');
        } else {
          setShowBoardOverlay(false);
        }
      }
    };
    const onBlur = () => {
      if (aimRef.current.active) {
        aimRef.current.active = false;
        pointerDownWorldRef.current = null;
        canvasRef.current?.classList.remove('is-dragging');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [triggerPowerUp, toggleMute]);

  // Pointer slingshot coordinate helper
  const toWorldPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const vp = computeViewport(rect.width, rect.height);
    return {
      x: (clientX - rect.left - vp.offsetX) / vp.scale,
      y: (clientY - rect.top - vp.offsetY) / vp.scale
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      audioRef.current.unlock();
      if (e.button === 2) {
        // Right-click cancels aim cleanly!
        aimRef.current.active = false;
        pointerDownWorldRef.current = null;
        e.currentTarget.classList.remove('is-dragging');
        return;
      }
      if (e.button !== 0) return;

      const phase = roomRef.current.isHost ? hostSimRef.current?.phase : hudSnapRef.current?.phase;
      if (phase === 'intro' && roomRef.current.isHost && hostSimRef.current) {
        hostSimRef.current.skipIntro();
      } else if (phase !== 'playing' && phase !== 'intro') {
        return;
      }

      const balls = roomRef.current.isHost
        ? hostSimRef.current?.balls ?? []
        : interpRef.current.sample()?.balls ?? [];
      const selfBall = balls.find((b) => b.id === roomRef.current.selfPlayerId);
      if (!selfBall || selfBall.finished || !selfBall.atRest) return;

      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.classList.add('is-dragging');
      const wp = toWorldPoint(e.clientX, e.clientY);
      pointerDownWorldRef.current = wp;
      aimRef.current = {
        active: true,
        startX: selfBall.x,
        startY: selfBall.y,
        currX: wp.x,
        currY: wp.y,
        dirX: 1,
        dirY: 0,
        power: 0
      };
    },
    [toWorldPoint]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!aimRef.current.active || !pointerDownWorldRef.current) return;
      const wp = toWorldPoint(e.clientX, e.clientY);
      const pullX = pointerDownWorldRef.current.x - wp.x;
      const pullY = pointerDownWorldRef.current.y - wp.y;
      const dist = Math.hypot(pullX, pullY);
      const power = Math.min(1, dist / 165);
      aimRef.current.currX = wp.x;
      aimRef.current.currY = wp.y;
      aimRef.current.power = power;
      if (dist > 2) {
        aimRef.current.dirX = pullX / dist;
        aimRef.current.dirY = pullY / dist;
      }
    },
    [toWorldPoint]
  );

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.classList.remove('is-dragging');
    if (e.button === 2) {
      aimRef.current.active = false;
      pointerDownWorldRef.current = null;
      return;
    }
    if (!aimRef.current.active) return;
    const { dirX, dirY, power } = aimRef.current;
    aimRef.current.active = false;
    pointerDownWorldRef.current = null;

    if (power < MIN_PUTT_POWER) return;

    if (roomRef.current.isHost && hostSimRef.current) {
      hostSimRef.current.handlePuttInput(roomRef.current.selfPlayerId, dirX, dirY, power);
    } else {
      window.lanforge?.lan.sendGamePacket({
        k: 'mg:putt',
        seq: clientSeqRef.current++,
        playerId: roomRef.current.selfPlayerId,
        dx: dirX,
        dy: dirY,
        power
      });
    }
  }, []);

  // Main 60-144 FPS loop (physics on Host + rendering on everyone!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();
    let physAccum = 0;
    let hudUiTimer = 0;
    let lastWorldTime = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(320, parent.clientWidth);
      const h = Math.max(200, parent.clientHeight);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const frame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      lastWorldTime += dt;

      let hole: HoleDefinition | null = null;
      let players: PlayerMeta[] = [];
      let balls: BallState[] = [];
      let orbs: { id: string; x: number; y: number; type: BallState['heldPowerUp'] & string; respawnTimer: number }[] = [];
      let glues: { id: string; ownerId: string; x: number; y: number; r: number; ttl: number }[] = [];
      let holeTimeMs = 0;
      let worldTimeRender = lastWorldTime;

      if (roomRef.current.isHost && hostSimRef.current) {
        const sim = hostSimRef.current;
        physAccum += dt;
        let lastSnap: HostSnapshotPacket | null = null;
        while (physAccum >= FIXED_DT) {
          physAccum -= FIXED_DT;
          const snap = sim.step(FIXED_DT);
          if (snap) lastSnap = snap;
        }
        if (lastSnap) {
          if (lastSnap.events.length > 0) {
            ingestSimEvents(visualsRef.current, lastSnap.events, sim.currentHole);
            playSoundForEvents(audioRef.current, lastSnap.events);
          }
          window.lanforge?.lan.sendGamePacket(lastSnap);
          const phaseOrHoleChanged =
            !hudSnapRef.current ||
            hudSnapRef.current.phase !== lastSnap.phase ||
            hudSnapRef.current.holeIdx !== lastSnap.holeIdx;
          hudSnapRef.current = lastSnap;
          if (phaseOrHoleChanged) {
            setHudSnap(lastSnap);
          }
        }
        hole = sim.currentHole;
        players = sim.players;
        balls = sim.balls;
        orbs = sim.orbs.map((o) => ({ ...o, type: o.type }));
        glues = sim.glues;
        holeTimeMs = sim.holeTimeMs;
        worldTimeRender = sim.worldTime;
      } else {
        const sampled = interpRef.current.sample();
        if (sampled) {
          hole = getHoleById(sampled.snap.holeId);
          players = sampled.snap.players;
          balls = sampled.balls;
          orbs = sampled.snap.orbs.map((o) => ({
            id: o.i,
            x: o.x,
            y: o.y,
            type: o.t,
            respawnTimer: o.a === 1 ? 0 : 1
          }));
          glues = sampled.snap.glues.map((g) => ({
            id: g.i,
            ownerId: g.o,
            x: g.x,
            y: g.y,
            r: g.r,
            ttl: g.l
          }));
          holeTimeMs = sampled.snap.holeTimeMs;
          worldTimeRender = sampled.snap.tick / 60;
        }
      }

      stepVisuals(visualsRef.current, dt);

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cw = canvas.width / dpr;
      const ch = canvas.height / dpr;

      if (hole) {
        // Keep aim start anchored cleanly to self ball if still resting
        const selfBall = balls.find((b) => b.id === roomRef.current.selfPlayerId);
        if (aimRef.current.active && (!selfBall || selfBall.finished || !selfBall.atRest)) {
          aimRef.current.active = false;
        }
        let ghost: { t: number; x: number; y: number; z: number }[] | null = null;
        if (soloHumanOnly && practiceBots === 0) {
          if (ghostCacheRef.current.holeId !== hole.id) {
            ghostCacheRef.current = { holeId: hole.id, samples: getHoleBest(hole.id)?.ghost ?? null };
          }
          ghost = ghostCacheRef.current.samples;
        }

        rendererRef.current.render({
          ctx,
          canvasW: cw,
          canvasH: ch,
          hole,
          players,
          balls,
          orbs: orbs as Parameters<GolfRenderer['render']>[0]['orbs'],
          glues,
          selfPlayerId: roomRef.current.selfPlayerId,
          aim: aimRef.current,
          worldTime: worldTimeRender,
          holeTimeMs,
          ghostSamples: ghost,
          vs: visualsRef.current,
          reducedMotion: false
        });
      }

      // Throttled React HUD state updates (~10Hz) so React never fights 120Hz Canvas
      hudUiTimer += dt;
      if (hudUiTimer >= 0.1) {
        hudUiTimer = 0;
        const sb = balls.find((b) => b.id === roomRef.current.selfPlayerId);
        setSelfAtRest(Boolean(sb && !sb.finished && sb.atRest));
        setUiBalls(balls.map((b) => ({ ...b })));
        if (hudSnapRef.current) {
          setHudSnap(hudSnapRef.current);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [soloHumanOnly, practiceBots]);

  // Derived HUD view state
  const currentHole = hudSnap ? getHoleById(hudSnap.holeId) : buildPlaylist(settings.course, settings.mode)[0];
  const activeSettings = hudSnap?.settings ?? settings;
  const playlistIds = hudSnap?.playlistIds ?? buildPlaylist(settings.course, settings.mode).map((h) => h.id);
  const playlistHoles = useMemo(() => playlistIds.map((id) => getHoleById(id)), [playlistIds]);
  const isSpeed = activeSettings.mode === 'Speed Golf Race';
  const selfBall = uiBalls.find((b) => b.id === room.selfPlayerId);
  const heldPower = selfBall?.heldPowerUp ?? null;
  const players = hudSnap?.players ?? mapRoomPlayers(room);
  const scorecard = hudSnap?.scorecard ?? {};
  const leaderboard = useMemo(
    () => computeTotals(players, scorecard, uiBalls, hudSnap?.holeIdx ?? 0, hudSnap?.phase ?? 'intro', isSpeed),
    [players, scorecard, uiBalls, hudSnap?.holeIdx, hudSnap?.phase, isSpeed]
  );

  const soloHoleRecord = soloHumanOnly ? getHoleBest(currentHole.id) : null;
  const soloCourseRecord = soloHumanOnly ? getCourseBest(`${activeSettings.course}::${activeSettings.mode}`) : null;
  const totalPar = useMemo(() => playlistHoles.reduce((acc, h) => acc + h.par, 0), [playlistHoles]);
  const selfFinalEntry = leaderboard.find((x) => x.player.id === room.selfPlayerId);
  const selfCourseMedal = selfFinalEntry
    ? computeCourseMedal(selfFinalEntry.strokes, totalPar)
    : 'none';

  // Chaos awards for Victory podium
  const awards = useMemo(() => {
    if (leaderboard.length === 0) return [];
    const byCollisions = [...leaderboard].sort((a, b) => b.collisionsDealt - a.collisionsDealt)[0];
    const byAces = [...leaderboard].sort((a, b) => b.holeInOnes - a.holeInOnes)[0];
    const byPower = [...leaderboard].sort((a, b) => b.powerUpsUsed - a.powerUpsUsed)[0];
    const bySplash = [...leaderboard].sort((a, b) => b.hazardsHit - a.hazardsHit)[0];
    const list: { label: string; winner: string; detail: string; color: string }[] = [];
    if (byCollisions.collisionsDealt > 0) {
      list.push({ label: 'Chaos Agent', winner: byCollisions.player.name, detail: `${byCollisions.collisionsDealt} bumps dealt`, color: '#F472B6' });
    }
    if (byAces.holeInOnes > 0) {
      list.push({ label: 'Ace Sniper', winner: byAces.player.name, detail: `${byAces.holeInOnes} hole-in-one(s)`, color: '#FACC15' });
    }
    if (byPower.powerUpsUsed > 0) {
      list.push({ label: 'Sabotage Pro', winner: byPower.player.name, detail: `${byPower.powerUpsUsed} power-ups fired`, color: '#A78BFA' });
    }
    if (bySplash.hazardsHit > 0) {
      list.push({ label: 'Hazard Magnet', winner: bySplash.player.name, detail: `${bySplash.hazardsHit} splashes/burns`, color: '#38BDF8' });
    }
    return list;
  }, [leaderboard]);

  const showScorecardModal = hudSnap?.phase === 'scorecard' || showBoardOverlay;

  return (
    <div
      className="mg-root"
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className={`mg-canvas ${selfAtRest && hudSnap?.phase === 'playing' ? 'is-aimable' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />

      {/* TOP HUD */}
      <div className="mg-hud-top">
        <div className="mg-hud-cluster">
          <div className="mg-pill">
            <span className="mg-hole-badge">
              HOLE {(hudSnap?.holeIdx ?? 0) + 1}/{playlistHoles.length}
            </span>
            <span className="mg-hole-name">{currentHole.name}</span>
            <span className="mg-par-chip">PAR {currentHole.par}</span>
          </div>

          <div className="mg-pill">
            <div className="mg-stat-block">
              <span className="mg-stat-label">STROKES</span>
              <span className="mg-stat-val">{selfBall?.strokes ?? 0}</span>
            </div>
            <div style={{ width: 1, height: 22, background: 'rgba(255,255,255,0.12)' }} />
            <div className="mg-stat-block">
              <span className="mg-stat-label">{activeSettings.course}</span>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#cbd5e1' }}>
                {isSpeed ? 'SPEED RACE' : activeSettings.collisions ? 'COLLISIONS ON' : 'NO-COLLISION'}
              </span>
            </div>
            {soloHoleRecord && (
              <>
                <div style={{ width: 1, height: 22, background: 'rgba(255,255,255,0.12)' }} />
                <div className="mg-stat-block">
                  <span className="mg-stat-label">BEST</span>
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#fde047' }}>
                    {soloHoleRecord.bestStrokes} {soloHoleRecord.medal !== 'none' ? `· ${medalLabel(soloHoleRecord.medal)}` : ''}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Center Timer / 15s Finish Countdown */}
        <div className="mg-hud-cluster">
          <div className={`mg-pill ${hudSnap?.countdownActive ? 'mg-timer-urgent' : ''}`}>
            <div className="mg-stat-block" style={{ alignItems: 'center' }}>
              <span className="mg-stat-label">
                {hudSnap?.countdownActive ? 'HURRY! HOLE CLOSING' : isSpeed ? 'RACE TIMER' : 'HOLE TIME'}
              </span>
              <span className="mg-stat-val" style={{ fontSize: hudSnap?.countdownActive ? '1.15rem' : '1rem' }}>
                {hudSnap?.countdownActive
                  ? `${Math.ceil(hudSnap.countdownRemaining)}s`
                  : formatTime(hudSnap?.holeTimeMs ?? 0)}
              </span>
            </div>
          </div>
        </div>

        {/* Right Controls */}
        <div className="mg-hud-cluster">
          {room.isHost && soloHumanOnly && (
            <button
              type="button"
              className="mg-icon-btn"
              onClick={handleTogglePracticeBots}
              title="Add or remove AI practice golfers for solo collision chaos"
            >
              <Bot size={14} />
              {practiceBots === 0 ? 'Solo' : `${practiceBots} Bots`}
            </button>
          )}
          <button
            type="button"
            className="mg-icon-btn"
            onClick={() => setShowBoardOverlay((v) => !v)}
            title="Live Scorecard (Tab)"
          >
            <Table2 size={14} />
            Scores
          </button>
          <button
            type="button"
            className="mg-icon-btn"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          {room.isHost && (
            <button type="button" className="mg-icon-btn" onClick={handleRematch} title="Restart Cup from Hole 1">
              <RotateCcw size={14} />
              Rematch
            </button>
          )}
          {room.isHost && (
            <button type="button" className="mg-icon-btn" onClick={onExitToLobby}>
              <Square size={13} />
              Lobby
            </button>
          )}
          <button type="button" className="mg-icon-btn is-danger" onClick={onLeaveRoom}>
            <LogOut size={14} />
            Leave
          </button>
        </div>
      </div>

      {/* BOTTOM HUD */}
      <div className="mg-hud-bottom">
        {/* Power-Up Slot */}
        <button
          type="button"
          className={`mg-powerup-slot ${heldPower ? 'is-ready' : ''}`}
          style={{
            borderColor: heldPower ? POWERUP_META[heldPower].color : 'rgba(255,255,255,0.14)',
            boxShadow: heldPower ? `0 0 22px ${POWERUP_META[heldPower].color}44` : undefined
          }}
          disabled={!heldPower}
          onClick={triggerPowerUp}
        >
          <div
            className="mg-powerup-badge"
            style={{ background: heldPower ? POWERUP_META[heldPower].color : 'rgba(255,255,255,0.12)', color: heldPower ? '#071717' : '#94a3b8' }}
          >
            {heldPower ? POWERUP_META[heldPower].short.slice(0, 1) : '—'}
          </div>
          <div style={{ textAlign: 'left', flex: 1 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: heldPower ? '#FFFFFF' : '#94a3b8' }}>
              {heldPower ? POWERUP_META[heldPower].label : activeSettings.powerups ? 'No Power-Up' : 'Power-Ups Off'}
            </div>
            <div style={{ fontSize: '0.67rem', color: heldPower ? '#cbd5e1' : '#64748b' }}>
              {heldPower ? POWERUP_META[heldPower].hint : 'Roll over glowing orbs'}
            </div>
          </div>
          <span className="mg-kbd">SPACE</span>
        </button>

        {/* Controls Hint */}
        <div className="mg-controls-hint">
          <span><span className="mg-kbd">Drag Back</span> Putt</span>
          <span><span className="mg-kbd">RMB</span> Cancel</span>
          <span><span className="mg-kbd">Space</span> Power-Up</span>
          <span><span className="mg-kbd">Tab</span> Scores</span>
        </div>

        {/* Mini Live Leaderboard */}
        <div className="mg-mini-board">
          {leaderboard.slice(0, 10).map((entry, idx) => (
            <div key={entry.player.id} className="mg-mini-row">
              <span style={{ color: '#64748b', width: 14, fontFamily: 'var(--font-mono)', fontSize: '0.65rem' }}>
                {idx + 1}.
              </span>
              <span className="mg-mini-dot" style={{ background: entry.player.color }} />
              <span className={`mg-mini-name ${entry.player.id === room.selfPlayerId ? 'is-self' : ''}`}>
                {entry.player.name}
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: entry.finishedHole ? '#34D399' : '#f4f7fe' }}>
                {isSpeed ? formatTime(entry.timeMs) : entry.liveDisplayStrokes}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* HOLE INTRO BANNER */}
      {hudSnap?.phase === 'intro' && (
        <div className="mg-intro-overlay">
          <div className="mg-intro-card">
            <div className="mg-intro-kicker">
              {currentHole.course.toUpperCase()} · HOLE {hudSnap.holeIdx + 1} · PAR {currentHole.par}
            </div>
            <h2 className="mg-intro-title">{currentHole.name}</h2>
            <p className="mg-intro-sub">{currentHole.tagline}</p>
          </div>
        </div>
      )}

      {/* BETWEEN-HOLE OR TAB SCORECARD MODAL */}
      {showScorecardModal && hudSnap?.phase !== 'victory' && (
        <div className="mg-modal-backdrop" onClick={() => hudSnap?.phase !== 'scorecard' && setShowBoardOverlay(false)}>
          <div className="mg-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="mg-intro-kicker">
                  {activeSettings.course.toUpperCase()} · {activeSettings.mode.toUpperCase()}
                </div>
                <h2 style={{ margin: '4px 0 0', fontFamily: 'var(--font-display)', fontSize: '1.5rem', fontWeight: 900 }}>
                  {hudSnap?.phase === 'scorecard'
                    ? `Hole ${(hudSnap?.holeIdx ?? 0) + 1} Complete — Scorecard`
                    : 'Live Tournament Scorecard'}
                </h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {hudSnap?.phase === 'scorecard' && (
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', color: '#99f6e4' }}>
                    Next hole in {Math.max(0, Math.ceil(hudSnap.phaseTimer))}s
                  </span>
                )}
                {hudSnap?.phase === 'scorecard' && room.isHost && (
                  <button type="button" className="mg-icon-btn is-accent" onClick={handleNextHole}>
                    Next Hole
                    <ChevronRight size={15} />
                  </button>
                )}
                {hudSnap?.phase !== 'scorecard' && (
                  <button type="button" className="mg-icon-btn" onClick={() => setShowBoardOverlay(false)}>
                    <X size={15} />
                    Close
                  </button>
                )}
              </div>
            </div>

            <div className="mg-table-wrap">
              <table className="mg-score-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', paddingLeft: 12 }}>Player</th>
                    {playlistHoles.map((h, i) => (
                      <th key={`${h.id}-${i}`}>
                        H{i + 1}
                        <div style={{ fontSize: '0.58rem', color: '#64748b' }}>P{h.par}</div>
                      </th>
                    ))}
                    <th>{isSpeed ? 'TIME' : 'TOTAL'}</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((entry, rIdx) => (
                    <tr key={entry.player.id}>
                      <td className="is-player">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ color: '#64748b', width: 14, fontFamily: 'var(--font-mono)' }}>{rIdx + 1}</span>
                          <span className="mg-mini-dot" style={{ background: entry.player.color }} />
                          <span style={{ color: entry.player.id === room.selfPlayerId ? '#5eead4' : '#f4f7fe' }}>
                            {entry.player.name}
                          </span>
                        </span>
                      </td>
                      {playlistHoles.map((h, i) => {
                        const cell = entry.rows[i];
                        if (!cell) return <td key={i} style={{ color: '#475569' }}>—</td>;
                        const diff = cell.strokes - h.par;
                        const cls = diff < 0 ? 'mg-score-birdie' : diff === 0 ? 'mg-score-par' : 'mg-score-bogey';
                        return (
                          <td key={i} className={cls}>
                            {isSpeed ? formatTime(cell.timeMs) : cell.strokes}
                          </td>
                        );
                      })}
                      <td style={{ fontWeight: 900, color: '#5eead4' }}>
                        {isSpeed ? formatTime(entry.timeMs) : entry.strokes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* FINAL VICTORY PODIUM */}
      {hudSnap?.phase === 'victory' && (
        <div className="mg-modal-backdrop">
          <div className="mg-modal-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div className="mg-intro-kicker">
                  <Trophy size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                  {activeSettings.course.toUpperCase()} · {activeSettings.mode.toUpperCase()}
                </div>
                <h2 style={{ margin: '4px 0 0', fontFamily: 'var(--font-display)', fontSize: '1.85rem', fontWeight: 900 }}>
                  {leaderboard[0]?.player.name ?? 'Champion'} Wins the Cup!
                </h2>
              </div>
              {soloHumanOnly && selfCourseMedal !== 'none' && (
                <span className={`mg-medal-chip mg-medal-${selfCourseMedal}`}>
                  <Medal size={13} />
                  {medalLabel(selfCourseMedal)} MEDAL
                  {soloCourseRecord ? ` · PB ${soloCourseRecord.totalBestStrokes}` : ''}
                </span>
              )}
            </div>

            <div className="mg-podium-grid">
              {leaderboard.slice(0, 3).map((entry, idx) => (
                <div key={entry.player.id} className={`mg-podium-card rank-${idx + 1}`}>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 800, color: idx === 0 ? '#fde047' : '#94a3b8' }}>
                    {idx === 0 ? '1ST · CHAMPION' : idx === 1 ? '2ND PLACE' : '3RD PLACE'}
                  </div>
                  <div style={{ margin: '8px 0 4px', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ width: 12, height: 12, borderRadius: '50%', background: entry.player.color }} />
                    <strong style={{ fontSize: '1.08rem' }}>{entry.player.name}</strong>
                  </div>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.45rem', fontWeight: 900, color: '#5eead4' }}>
                    {isSpeed ? formatTime(entry.timeMs) : `${entry.strokes} strokes`}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                    Par {totalPar} · {formatTime(entry.timeMs)}
                  </div>
                </div>
              ))}
            </div>

            {awards.length > 0 && (
              <div className="mg-awards-row">
                {awards.map((aw) => (
                  <div key={aw.label} className="mg-award-pill">
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', fontWeight: 800, color: aw.color }}>
                      {aw.label.toUpperCase()}
                    </div>
                    <div style={{ fontWeight: 800, color: '#f8fafc', marginTop: 2 }}>{aw.winner}</div>
                    <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{aw.detail}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="mg-table-wrap" style={{ maxHeight: 220 }}>
              <table className="mg-score-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', paddingLeft: 12 }}>Rank &amp; Player</th>
                    {playlistHoles.map((h, i) => (
                      <th key={`${h.id}-${i}`}>H{i + 1}</th>
                    ))}
                    <th>{isSpeed ? 'TIME' : 'TOTAL'}</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((entry, idx) => (
                    <tr key={entry.player.id}>
                      <td className="is-player">
                        {idx + 1}. <span style={{ color: entry.player.color }}>●</span> {entry.player.name}
                      </td>
                      {playlistHoles.map((h, i) => {
                        const c = entry.rows[i];
                        if (!c) return <td key={i}>—</td>;
                        return (
                          <td key={i} className={c.strokes < h.par ? 'mg-score-birdie' : c.strokes === h.par ? 'mg-score-par' : 'mg-score-bogey'}>
                            {isSpeed ? formatTime(c.timeMs) : c.strokes}
                          </td>
                        );
                      })}
                      <td style={{ fontWeight: 900, color: '#5eead4' }}>
                        {isSpeed ? formatTime(entry.timeMs) : entry.strokes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              {room.isHost && (
                <button type="button" className="mg-icon-btn is-accent" onClick={handleRematch}>
                  <RotateCcw size={15} />
                  Play Again
                </button>
              )}
              {room.isHost && (
                <button type="button" className="mg-icon-btn" onClick={onExitToLobby}>
                  <Square size={14} />
                  Back to Lobby
                </button>
              )}
              <button type="button" className="mg-icon-btn is-danger" onClick={onLeaveRoom}>
                <LogOut size={14} />
                Leave Room
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
