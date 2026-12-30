import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Crown,
  Flame,
  LogOut,
  RotateCcw,
  Shield,
  Skull,
  Square,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { BlastAudio } from './audio';
import { decodeTiles, getRailPerimeter, normalizeRailDist } from './grid';
import { BlastGridRenderer } from './renderer';
import { BlastGridSimulation } from './simulation';
import {
  BOT_ROSTER,
  SIM_DT,
  SNAPSHOT_INTERVAL,
  type BlastGridPacket,
  type BlastGridSettings,
  type BombEntity,
  type FlameTile,
  type GameMode,
  type HostEventPacket,
  type HostFullPacket,
  type HostSnapPacket,
  type KillFeedEntry,
  type MatchPhase,
  type NetBombTuple,
  type NetPlayerTuple,
  type PlayerConfig,
  type PlayerEntity,
  type PowerUpRate,
  type RenderState,
  type RoundResult,
  type SimEvent
} from './types';
import './blast-grid.css';

interface SnapFrame {
  at: number;
  state: RenderState;
}

interface HudSnapshot {
  phase: MatchPhase;
  phaseTimer: number;
  round: number;
  elapsed: number;
  suddenDeathStarted: boolean;
  suddenDeathAt: number;
  width: number;
  height: number;
  roundsToWin: number;
  mode: GameMode;
  teamWins: { A: number; B: number };
  players: {
    id: string;
    name: string;
    color: string;
    team: 'A' | 'B' | 'FFA';
    isBot: boolean;
    alive: boolean;
    ghost: boolean;
    ghostCooldown: number;
    wins: number;
    kills: number;
    ghostKills: number;
    cratesBroken: number;
    bombsMax: number;
    fireRange: number;
    speedLevel: number;
    hasKick: boolean;
    hasRemote: boolean;
    hasShield: boolean;
    curse: string;
  }[];
  killFeed: KillFeedEntry[];
  roundResult: RoundResult | null;
}

function parseSettings(modeRaw: string, raw: Record<string, string | number | boolean>): BlastGridSettings {
  const validModes: GameMode[] = [
    'Last Bomber Standing',
    'Team Blast',
    'Sudden Death Chaos',
    'Solo vs AI'
  ];
  const mode: GameMode = validModes.includes(modeRaw as GameMode)
    ? (modeRaw as GameMode)
    : 'Last Bomber Standing';
  const roundsToWin = Math.max(1, Math.min(9, Number(raw.roundsToWin ?? 3) || 3));
  const rateRaw = String(raw.powerupRate ?? 'Standard');
  const powerupRate: PowerUpRate =
    rateRaw === 'Low' || rateRaw === 'Overdrive' ? rateRaw : 'Standard';
  const revengeCarts = raw.revengeCarts === undefined ? true : Boolean(raw.revengeCarts);

  return { roundsToWin, powerupRate, revengeCarts, mode, botCountOverride: 0 };
}

function buildPlayerConfigs(
  roomPlayers: BuiltInGameProps['room']['players'],
  botCountOverride: number
): PlayerConfig[] {
  const base: PlayerConfig[] = roomPlayers.slice(0, 10).map((p) => ({
    id: p.id,
    name: p.name,
    color: p.avatarColor || '#38BDF8',
    badge: p.avatarBadge || p.name.slice(0, 2).toUpperCase(),
    team: p.team,
    isBot: p.isBot,
    isHost: p.isHost
  }));

  // Auto-fill bots when launching solo (1 human, 0 bots) so gameplay is immediately exciting!
  const humanCount = base.filter((p) => !p.isBot).length;
  const existingBots = base.filter((p) => p.isBot).length;
  if (humanCount === 1 && (existingBots === 0 || botCountOverride > 0)) {
    const desiredBots = Math.max(1, Math.min(9, botCountOverride || 3));
    const trimmed = base.filter((p) => !p.isBot);
    for (let i = 0; i < desiredBots; i++) {
      const b = BOT_ROSTER[i % BOT_ROSTER.length];
      trimmed.push({
        id: `bg-bot-${i + 1}`,
        name: b.name,
        color: b.color,
        badge: b.badge,
        team: 'FFA',
        isBot: true,
        isHost: false
      });
    }
    return trimmed;
  }

  return base;
}

function unpackPlayers(tuples: NetPlayerTuple[], meta: HostFullPacket['meta']): PlayerEntity[] {
  return tuples.map((t) => {
    const m = meta[t[0]] ?? meta.find((x) => x.idx === t[0]);
    const flags = t[6];
    return {
      id: m?.id ?? `p-${t[0]}`,
      idx: t[0],
      name: m?.name ?? 'Player',
      color: m?.color ?? '#38BDF8',
      badge: m?.badge ?? 'PL',
      team: m?.team ?? 'FFA',
      isBot: m?.isBot ?? false,
      isHost: m?.isHost ?? false,
      x: t[1],
      y: t[2],
      vx: t[3],
      vy: t[4],
      dir: t[5],
      alive: (flags & 1) !== 0,
      ghost: (flags & 2) !== 0,
      hasKick: (flags & 4) !== 0,
      hasRemote: (flags & 8) !== 0,
      hasShield: (flags & 16) !== 0,
      stunTimer: (flags & 32) !== 0 ? 0.2 : 0,
      invulnTimer: (flags & 64) !== 0 ? 0.2 : 0,
      ghostDist: t[7],
      ghostCooldown: t[8],
      bombsMax: t[9],
      bombsActive: 0,
      fireRange: t[10],
      speedLevel: t[11],
      curse: t[12],
      curseTimer: t[13],
      cursePassCooldown: 0,
      dropCooldown: 0,
      actionCooldown: 0,
      kills: t[14],
      wins: t[15],
      ghostKills: t[16],
      cratesBroken: t[17],
      survivedRounds: 0,
      walkPhase: 0,
      deadAt: null
    };
  });
}

function unpackBombs(tuples: NetBombTuple[], meta: HostFullPacket['meta']): BombEntity[] {
  return tuples.map((t) => {
    const flags = t[9];
    return {
      id: t[0],
      ownerId: meta[t[1]]?.id ?? '',
      x: t[2],
      y: t[3],
      tx: t[4],
      ty: t[5],
      vx: (flags & 8) !== 0 ? 1 : 0,
      vy: 0,
      fuse: t[6],
      maxFuse: t[7],
      range: t[8],
      remote: (flags & 1) !== 0,
      isGhost: (flags & 2) !== 0,
      flying: (flags & 4) !== 0,
      flyTimer: t[10],
      flyDuration: t[11],
      flyStartX: t[12],
      flyStartY: t[13],
      flyTargetX: t[14],
      flyTargetY: t[15],
      flyHeight: t[16],
      passThroughIds: []
    };
  });
}

function unpackFlames(tuples: HostFullPacket['flames']): FlameTile[] {
  return tuples.map((t) => {
    const axisCode = t[4] & 3;
    const isGhost = (t[4] & 4) !== 0;
    return {
      x: t[0],
      y: t[1],
      timer: t[2],
      maxTimer: t[3],
      ownerId: '',
      isGhost,
      axis: axisCode === 0 ? 'center' : axisCode === 1 ? 'h' : 'v',
      tip: t[5] === 1 ? 'u' : t[5] === 2 ? 'r' : t[5] === 3 ? 'd' : t[5] === 4 ? 'l' : ''
    };
  });
}

function stateToHud(s: RenderState): HudSnapshot {
  return {
    phase: s.phase,
    phaseTimer: s.phaseTimer,
    round: s.round,
    elapsed: s.elapsed,
    suddenDeathStarted: s.suddenDeathStarted,
    suddenDeathAt: s.suddenDeathAt,
    width: s.width,
    height: s.height,
    roundsToWin: s.settings.roundsToWin,
    mode: s.settings.mode,
    teamWins: { ...s.teamWins },
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      team: p.team,
      isBot: p.isBot,
      alive: p.alive,
      ghost: p.ghost,
      ghostCooldown: p.ghostCooldown,
      wins: p.wins,
      kills: p.kills,
      ghostKills: p.ghostKills,
      cratesBroken: p.cratesBroken,
      bombsMax: p.bombsMax,
      fireRange: p.fireRange,
      speedLevel: p.speedLevel,
      hasKick: p.hasKick,
      hasRemote: p.hasRemote,
      hasShield: p.hasShield,
      curse: p.curse
    })),
    killFeed: [...s.killFeed],
    roundResult: s.roundResult
  };
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const StageComponent: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<BlastAudio | null>(null);
  const rendererRef = useRef<BlastGridRenderer | null>(null);
  const simRef = useRef<BlastGridSimulation | null>(null);
  const clientMetaRef = useRef<HostFullPacket['meta']>([]);
  const clientStateRef = useRef<RenderState | null>(null);
  const snapBufferRef = useRef<SnapFrame[]>([]);
  const walkPhasesRef = useRef<Map<string, number>>(new Map());
  const keysRef = useRef<Set<string>>(new Set());
  const lastAxisRef = useRef<'x' | 'y'>('x');
  const latchDropRef = useRef(false);
  const latchActionRef = useRef(false);
  const inputSeqRef = useRef(0);
  const lastSentInputAtRef = useRef(0);
  const lastInputHashRef = useRef('');
  const actionLockRef = useRef(false);

  const [muted, setMuted] = useState(false);
  const [soloBotCount, setSoloBotCount] = useState(3);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [connectedWait, setConnectedWait] = useState(!room.isHost);

  const isSoloRoom = useMemo(
    () => room.isHost && room.players.filter((p) => !p.isBot).length === 1 && room.players.filter((p) => p.isBot).length === 0,
    [room.isHost, room.players]
  );

  const reducedMotionRef = useRef(
    typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );

  const playEventAudio = useCallback((ev: SimEvent) => {
    const audio = audioRef.current;
    if (!audio) return;
    switch (ev.kind) {
      case 'drop': audio.bombDrop(); break;
      case 'explode': audio.explosion(ev.power ?? 1); break;
      case 'kick': audio.kick(); break;
      case 'throw': audio.throwBomb(); break;
      case 'ghostLob': audio.ghostLob(); break;
      case 'remote': audio.remoteBeep(); break;
      case 'pickup': audio.pickup(); break;
      case 'curse':
      case 'cursePass': audio.curse(); break;
      case 'shieldBreak': audio.shieldBreak(); break;
      case 'death': audio.death(); break;
      case 'ironSlam': audio.ironSlam(); break;
      case 'countdown': audio.countdownPip(false); break;
      case 'roundStart': audio.countdownPip(true); break;
      case 'roundEnd': audio.roundWin(false); break;
      case 'matchEnd': audio.roundWin(true); break;
    }
  }, []);

  const readKeyboardDir = useCallback((): { dx: -1 | 0 | 1; dy: -1 | 0 | 1 } => {
    const k = keysRef.current;
    const left = k.has('KeyA') || k.has('ArrowLeft');
    const right = k.has('KeyD') || k.has('ArrowRight');
    const up = k.has('KeyW') || k.has('ArrowUp');
    const down = k.has('KeyS') || k.has('ArrowDown');
    const dx = ((right ? 1 : 0) - (left ? 1 : 0)) as -1 | 0 | 1;
    const dy = ((down ? 1 : 0) - (up ? 1 : 0)) as -1 | 0 | 1;
    return { dx, dy };
  }, []);

  // Safe LAN packet sender
  const sendPacket = useCallback((payload: BlastGridPacket) => {
    try {
      window.lanforge?.lan?.sendGamePacket(payload);
    } catch {
      // Safe fallback when previewed outside Electron
    }
  }, []);

  // Host rematch / bot count change
  const triggerRematch = useCallback(
    (overrideBots?: number) => {
      if (!room.isHost || !simRef.current) return;
      const bots = overrideBots ?? soloBotCount;
      const settings = parseSettings(room.mode, room.settings);
      settings.botCountOverride = isSoloRoom ? bots : 0;
      const configs = buildPlayerConfigs(room.players, isSoloRoom ? bots : 0);
      simRef.current.resetMatch(configs, settings);
      rendererRef.current?.resetArenaEffects();
      sendPacket(simRef.current.buildFullPacket());
      simRef.current.markFullBroadcastSent();
      setHud(stateToHud(simRef.current.getRenderState()));
    },
    [room.isHost, room.mode, room.settings, room.players, soloBotCount, isSoloRoom, sendPacket]
  );

  const handleSetSoloBots = useCallback(
    (count: number) => {
      setSoloBotCount(count);
      if (room.isHost && isSoloRoom) {
        triggerRematch(count);
      }
    },
    [room.isHost, isSoloRoom, triggerRematch]
  );

  // Sync mute state
  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      audioRef.current?.unlock();
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      const wasDown = keysRef.current.has(e.code);
      keysRef.current.add(e.code);

      if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyD' || e.code === 'ArrowRight') {
        lastAxisRef.current = 'x';
      } else if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'KeyS' || e.code === 'ArrowDown') {
        lastAxisRef.current = 'y';
      } else if (e.code === 'Space' && !wasDown) {
        latchDropRef.current = true;
      } else if ((e.code === 'KeyE' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !wasDown) {
        latchActionRef.current = true;
      } else if (e.code === 'KeyM' && !wasDown) {
        setMuted((prev) => !prev);
      } else if (e.code === 'KeyR' && !wasDown && room.isHost && simRef.current?.phase === 'match_over') {
        triggerRematch();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [room.isHost, triggerRematch]);

  // Main Engine Lifecycle (Host Sim OR Client Interpolator + Canvas Render Loop)
  useEffect(() => {
    const audio = new BlastAudio();
    audio.setMuted(muted);
    audioRef.current = audio;
    const renderer = new BlastGridRenderer();
    rendererRef.current = renderer;

    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let canvasW = 800;
    let canvasH = 540;
    const updateSize = () => {
      const rect = viewport.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvasW = Math.max(320, Math.floor(rect.width));
      canvasH = Math.max(240, Math.floor(rect.height));
      canvas.width = Math.floor(canvasW * dpr);
      canvas.height = Math.floor(canvasH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(viewport);

    // Initialize Host Simulation
    if (room.isHost) {
      const settings = parseSettings(room.mode, room.settings);
      const configs = buildPlayerConfigs(room.players, isSoloRoom ? soloBotCount : 0);
      const sim = new BlastGridSimulation(configs, settings);
      simRef.current = sim;
      sendPacket(sim.buildFullPacket());
      sim.markFullBroadcastSent();
      setHud(stateToHud(sim.getRenderState()));
      setConnectedWait(false);
    } else {
      simRef.current = null;
      clientStateRef.current = null;
      snapBufferRef.current = [];
      setConnectedWait(true);
      sendPacket({ t: 'bg:cmd', cmd: 'syncReq', id: room.selfPlayerId });
    }

    // Subscribe to LAN packets
    const unsub = window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as BlastGridPacket;
      if (typeof pkt.t !== 'string' || !pkt.t.startsWith('bg:')) return;

      if (room.isHost) {
        const sim = simRef.current;
        if (!sim) return;
        if (pkt.t === 'bg:input') {
          if (pkt.id === room.selfPlayerId || fromId === room.selfPlayerId) return;
          sim.setInput(pkt.id || fromId, {
            dx: pkt.dx,
            dy: pkt.dy,
            drop: Boolean(pkt.drop),
            action: Boolean(pkt.action),
            lastSeq: pkt.seq || 0,
            lastAxis: pkt.lastAxis === 'y' ? 'y' : 'x'
          });
        } else if (pkt.t === 'bg:cmd' && pkt.cmd === 'syncReq') {
          sendPacket(sim.buildFullPacket());
          sim.markFullBroadcastSent();
        }
        return;
      }

      // Client packet handling
      if (pkt.t === 'bg:full') {
        clientMetaRef.current = pkt.meta;
        const next: RenderState = {
          tick: pkt.tick,
          round: pkt.round,
          phase: pkt.phase,
          phaseTimer: pkt.phaseTimer,
          elapsed: pkt.elapsed,
          suddenDeathStarted: pkt.suddenDeathStarted,
          suddenDeathAt: pkt.suddenDeathAt,
          width: pkt.width,
          height: pkt.height,
          tiles: decodeTiles(pkt.tiles),
          settings: pkt.settings,
          players: unpackPlayers(pkt.players, pkt.meta),
          bombs: unpackBombs(pkt.bombs, pkt.meta),
          flames: unpackFlames(pkt.flames),
          powerups: pkt.powerups.map((pu) => ({ id: pu[0], x: pu[1], y: pu[2], type: pu[3], immuneTimer: 0, age: pu[4] })),
          falling: pkt.falling.map((fb) => ({ x: fb[0], y: fb[1], timer: fb[2], duration: fb[3] })),
          killFeed: pkt.killFeed,
          roundResult: pkt.roundResult,
          teamWins: pkt.teamWins
        };
        clientStateRef.current = next;
        snapBufferRef.current = [{ at: performance.now(), state: next }];
        setConnectedWait(false);
        setHud(stateToHud(next));
      } else if (pkt.t === 'bg:snap' && clientStateRef.current) {
        const cur = clientStateRef.current;
        const tilesCopy = cur.tiles.slice();
        for (const [idx, val] of pkt.tileDiffs) {
          if (idx >= 0 && idx < tilesCopy.length) tilesCopy[idx] = val;
        }
        const meta = clientMetaRef.current;
        const next: RenderState = {
          ...cur,
          tick: pkt.tick,
          round: pkt.round,
          phase: pkt.phase,
          phaseTimer: pkt.phaseTimer,
          elapsed: pkt.elapsed,
          suddenDeathStarted: pkt.suddenDeathStarted,
          tiles: tilesCopy,
          players: unpackPlayers(pkt.players, meta),
          bombs: unpackBombs(pkt.bombs, meta),
          flames: unpackFlames(pkt.flames),
          powerups: pkt.powerups.map((pu) => ({ id: pu[0], x: pu[1], y: pu[2], type: pu[3], immuneTimer: 0, age: pu[4] })),
          falling: pkt.falling.map((fb) => ({ x: fb[0], y: fb[1], timer: fb[2], duration: fb[3] })),
          teamWins: pkt.teamWins
        };
        clientStateRef.current = next;
        const buf = snapBufferRef.current;
        buf.push({ at: performance.now(), state: next });
        if (buf.length > 4) buf.shift();
      } else if (pkt.t === 'bg:evt') {
        const ev: SimEvent = {
          kind: pkt.kind,
          x: pkt.x,
          y: pkt.y,
          power: pkt.power,
          text: pkt.text,
          color: pkt.color,
          killFeed: pkt.killFeed,
          roundResult: pkt.roundResult
        };
        playEventAudio(ev);
        renderer.handleEvent(ev, reducedMotionRef.current);
        if (clientStateRef.current) {
          if (pkt.killFeed) {
            clientStateRef.current.killFeed = [pkt.killFeed, ...clientStateRef.current.killFeed].slice(0, 6);
          }
          if (pkt.roundResult) {
            clientStateRef.current.roundResult = pkt.roundResult;
          }
          if (pkt.kind === 'roundEnd') clientStateRef.current.phase = 'round_over';
          if (pkt.kind === 'matchEnd') clientStateRef.current.phase = 'match_over';
          if (pkt.kind === 'roundEnd' || pkt.kind === 'matchEnd' || pkt.kind === 'death' || pkt.kind === 'suddenDeath') {
            setHud(stateToHud(clientStateRef.current));
          }
        }
      }
    });

    // Retry sync request if client joins slightly before host stage finishes mounting
    const syncRetryTimer = !room.isHost
      ? window.setInterval(() => {
          if (!clientStateRef.current) {
            sendPacket({ t: 'bg:cmd', cmd: 'syncReq', id: room.selfPlayerId });
          }
        }, 700)
      : undefined;

    let rafId = 0;
    let lastFrame = performance.now();
    let simAccum = 0;
    let snapAccum = 0;
    let fullAccum = 0;
    let hudAccum = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      if (room.isHost && simRef.current) {
        const sim = simRef.current;

        // Direct local host input (zero IPC latency!)
        const dir = readKeyboardDir();
        const drop = latchDropRef.current;
        const action = latchActionRef.current;
        latchDropRef.current = false;
        latchActionRef.current = false;

        sim.setInput(room.selfPlayerId, {
          dx: dir.dx,
          dy: dir.dy,
          drop,
          action,
          lastSeq: ++inputSeqRef.current,
          lastAxis: lastAxisRef.current
        });

        simAccum += dt;
        while (simAccum >= SIM_DT) {
          sim.step(SIM_DT);
          simAccum -= SIM_DT;

          const events = sim.drainEvents();
          for (const ev of events) {
            playEventAudio(ev);
            renderer.handleEvent(ev, reducedMotionRef.current);
            const pkt: HostEventPacket = { t: 'bg:evt', ...ev };
            sendPacket(pkt);
          }
        }

        // Broadcast full state on round change or 1.6s heartbeat; 25Hz snap deltas in between
        snapAccum += dt;
        fullAccum += dt;
        if (sim.needsFullBroadcast() || fullAccum >= 1.6) {
          sendPacket(sim.buildFullPacket());
          sim.markFullBroadcastSent();
          fullAccum = 0;
          snapAccum = 0;
        } else if (snapAccum >= SNAPSHOT_INTERVAL) {
          sendPacket(sim.buildSnapPacket());
          snapAccum = 0;
        }

        const rState = sim.getRenderState();
        renderer.render(ctx, canvasW, canvasH, rState, room.selfPlayerId, dt, reducedMotionRef.current);

        hudAccum += dt;
        if (hudAccum >= 0.1) {
          hudAccum = 0;
          setHud(stateToHud(rState));
        }
      } else {
        // Client input sending (~30Hz or immediate on discrete press / direction change)
        const dir = readKeyboardDir();
        const drop = latchDropRef.current;
        const action = latchActionRef.current;
        const hash = `${dir.dx},${dir.dy},${lastAxisRef.current}`;
        const shouldSend =
          drop || action || hash !== lastInputHashRef.current || now - lastSentInputAtRef.current >= 48;

        if (shouldSend) {
          latchDropRef.current = false;
          latchActionRef.current = false;
          lastInputHashRef.current = hash;
          lastSentInputAtRef.current = now;
          sendPacket({
            t: 'bg:input',
            id: room.selfPlayerId,
            seq: ++inputSeqRef.current,
            dx: dir.dx,
            dy: dir.dy,
            drop,
            action,
            lastAxis: lastAxisRef.current
          });
        }

        // Client snapshot interpolation (~45ms buffer delay for silk-smooth Wi-Fi rendering!)
        const buf = snapBufferRef.current;
        const latest = clientStateRef.current;
        if (latest && buf.length > 0) {
          const targetTime = now - 45;
          let s0 = buf[0];
          let s1 = buf[buf.length - 1];
          for (let i = 0; i < buf.length - 1; i++) {
            if (buf[i].at <= targetTime && buf[i + 1].at >= targetTime) {
              s0 = buf[i];
              s1 = buf[i + 1];
              break;
            }
          }
          const span = Math.max(1, s1.at - s0.at);
          const alpha = s0 === s1 ? 1 : Math.max(0, Math.min(1, (targetTime - s0.at) / span));
          const perimeter = getRailPerimeter(latest.width, latest.height);

          const interpPlayers: PlayerEntity[] = s1.state.players.map((p1) => {
            const p0 = s0.state.players.find((x) => x.id === p1.id);
            let x = p1.x;
            let y = p1.y;
            let ghostDist = p1.ghostDist;
            if (p0 && p0.alive === p1.alive && Math.hypot(p1.x - p0.x, p1.y - p0.y) < 2.2) {
              x = p0.x + (p1.x - p0.x) * alpha;
              y = p0.y + (p1.y - p0.y) * alpha;
            }
            if (p0 && p0.ghost && p1.ghost) {
              let diff = p1.ghostDist - p0.ghostDist;
              if (diff > perimeter / 2) diff -= perimeter;
              if (diff < -perimeter / 2) diff += perimeter;
              ghostDist = normalizeRailDist(p0.ghostDist + diff * alpha, latest.width, latest.height);
            }
            const spd = Math.hypot(p1.vx, p1.vy);
            const prevPhase = walkPhasesRef.current.get(p1.id) ?? 0;
            const nextPhase = spd > 0.2 ? prevPhase + spd * dt * 6.5 : prevPhase;
            walkPhasesRef.current.set(p1.id, nextPhase);
            return { ...p1, x, y, ghostDist, walkPhase: nextPhase };
          });

          const renderState: RenderState = {
            ...s1.state,
            players: interpPlayers
          };
          renderer.render(ctx, canvasW, canvasH, renderState, room.selfPlayerId, dt, reducedMotionRef.current);

          hudAccum += dt;
          if (hudAccum >= 0.1) {
            hudAccum = 0;
            setHud(stateToHud(renderState));
          }
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      unsub?.();
      if (syncRetryTimer !== undefined) clearInterval(syncRetryTimer);
      audio.dispose();
      audioRef.current = null;
    };
    // Intentionally initialize once per stage mount/mode/host role
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, room.selfPlayerId, room.mode]);

  const handleSafeExit = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    fn();
    window.setTimeout(() => {
      actionLockRef.current = false;
    }, 350);
  };

  const me = hud?.players.find((p) => p.id === room.selfPlayerId);
  const aliveCount = hud?.players.filter((p) => p.alive).length ?? 0;
  const sdCountdown = hud ? Math.max(0, Math.ceil(hud.suddenDeathAt - hud.elapsed)) : 75;
  const rankedPlayers = hud
    ? [...hud.players].sort((a, b) => b.wins - a.wins || b.kills - a.kills || (a.alive ? -1 : 1))
    : [];

  return (
    <div className="bg-shell">
      {/* Top Studio HUD Bar */}
      <header className="bg-topbar">
        <div className="bg-brand-group">
          <div className="bg-logo-mark">
            <Flame size={19} strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="bg-title">Blast Grid</h1>
            <div className="bg-subtitle">
              {hud?.mode ?? room.mode} • {hud ? `${hud.width}×${hud.height}` : '13×11'}
            </div>
          </div>
        </div>

        <div className="bg-center-hud">
          <span className="bg-metric-pill">
            <Trophy size={13} color="#FDE047" />
            R{hud?.round ?? 1} • FT{hud?.roundsToWin ?? 3}
          </span>
          {hud?.mode === 'Team Blast' && (
            <span className="bg-metric-pill">
              <span style={{ color: '#38BDF8' }}>A {hud.teamWins.A}</span>
              <span style={{ opacity: 0.45 }}>:</span>
              <span style={{ color: '#FB7185' }}>{hud.teamWins.B} B</span>
            </span>
          )}
          <span className={`bg-metric-pill ${hud?.suddenDeathStarted ? 'is-danger' : ''}`}>
            <Timer size={13} />
            {hud?.suddenDeathStarted
              ? 'WALLS CLOSING'
              : `SD ${formatClock(sdCountdown)}`}
          </span>
          <span className="bg-metric-pill">
            <Skull size={13} color="#FB923C" />
            {aliveCount}/{hud?.players.length ?? room.players.length} ALIVE
          </span>
        </div>

        <div className="bg-actions">
          <button
            type="button"
            className="bg-icon-btn"
            title={muted ? 'Unmute SFX (M)' : 'Mute SFX (M)'}
            onClick={(e) => {
              e.currentTarget.blur();
              setMuted((m) => !m);
            }}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          {room.isHost && (
            <button
              type="button"
              className="bg-icon-btn is-warm"
              onClick={(e) => {
                e.currentTarget.blur();
                triggerRematch();
              }}
            >
              <RotateCcw size={14} />
              Rematch
            </button>
          )}

          {room.isHost && (
            <button
              type="button"
              className="bg-icon-btn"
              onClick={handleSafeExit(onExitToLobby)}
            >
              <Square size={13} />
              Lobby
            </button>
          )}

          <button
            type="button"
            className="bg-icon-btn is-danger"
            onClick={handleSafeExit(onLeaveRoom)}
          >
            <LogOut size={14} />
            Leave
          </button>
        </div>
      </header>

      {/* Main Arena + Live Squad Sidebar */}
      <div className="bg-main-grid">
        <div className="bg-viewport" ref={viewportRef}>
          <canvas ref={canvasRef} className="bg-canvas" />

          {connectedWait && (
            <div className="bg-overlay-card">
              <div className="bg-podium">
                <div className="bg-countdown-sub">SYNCING WITH HOST ARENA...</div>
                <p style={{ margin: 0, color: '#cbd5e1', fontSize: '0.86rem' }}>
                  Waiting for the first snapshot from {room.hostIp}:{room.wsPort}.
                </p>
              </div>
            </div>
          )}

          {/* 3-2-1 Countdown Overlay */}
          {hud?.phase === 'countdown' && !connectedWait && (
            <div className="bg-center-banner">
              <div className="bg-countdown-sub">ROUND {hud.round}</div>
              <div key={Math.ceil(hud.phaseTimer)} className="bg-countdown-num">
                {Math.max(1, Math.ceil(hud.phaseTimer))}
              </div>
            </div>
          )}

          {/* Ghost Revenge Helper Pill */}
          {hud?.phase === 'playing' && me && !me.alive && me.ghost && (
            <div className="bg-ghost-chip">
              <Skull size={14} color="#E879F9" />
              GHOST CART ACTIVE — WASD patrol • SPACE lob bomb
              {me.ghostCooldown > 0 ? ` (${me.ghostCooldown.toFixed(1)}s)` : ' [READY!]'}
            </div>
          )}

          {/* Round Over / Match Podium Overlay */}
          {(hud?.phase === 'round_over' || hud?.phase === 'match_over') && hud.roundResult && (
            <div className="bg-overlay-card">
              <div className="bg-podium">
                <div className="bg-countdown-sub">
                  {hud.phase === 'match_over' ? 'CHAMPIONSHIP PODIUM' : `ROUND ${hud.roundResult.roundNumber} COMPLETE`}
                </div>
                <h2
                  style={{
                    margin: 0,
                    fontFamily: 'var(--font-display, Outfit, system-ui)',
                    fontSize: '2rem',
                    fontWeight: 900,
                    color: hud.roundResult.winnerColor
                  }}
                >
                  {hud.roundResult.isDraw ? 'MUTUAL ANNIHILATION!' : `${hud.roundResult.winnerName} WINS!`}
                </h2>

                <div className="bg-podium-list">
                  {rankedPlayers.map((p, idx) => (
                    <div
                      key={p.id}
                      className={`bg-podium-row ${idx === 0 && !hud.roundResult?.isDraw ? 'is-winner' : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: '#94a3b8', width: 20 }}>
                          #{idx + 1}
                        </span>
                        <span className="bg-swatch" style={{ background: p.color }} />
                        <strong style={{ color: '#f8fafc' }}>{p.name}</strong>
                        {p.isBot && <Bot size={12} color="#94a3b8" />}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'var(--font-mono)', fontSize: '0.74rem' }}>
                        <span style={{ color: '#fdba74' }}>{p.kills} KO</span>
                        <span className="bg-crown-count">
                          {p.wins}/{hud.roundsToWin} ★
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {hud.phase === 'match_over' ? (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {room.isHost && (
                      <button
                        type="button"
                        className="bg-icon-btn is-warm"
                        style={{ height: 40, padding: '0 18px' }}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          triggerRematch();
                        }}
                      >
                        <RotateCcw size={15} />
                        Host Rematch (R)
                      </button>
                    )}
                    {room.isHost && (
                      <button
                        type="button"
                        className="bg-icon-btn"
                        style={{ height: 40, padding: '0 16px' }}
                        onClick={handleSafeExit(onExitToLobby)}
                      >
                        Back to Lobby
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', color: '#cbd5e1' }}>
                    Next round in {Math.max(1, Math.ceil(hud.phaseTimer))}s...
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Telemetry Rail */}
        <aside className="bg-side">
          {/* Your Loadout Card */}
          <section className="bg-panel">
            <div className="bg-panel-head">
              <span>Your Loadout</span>
              <span style={{ color: me?.alive ? '#6ee7b7' : me?.ghost ? '#e879f9' : '#fda4af' }}>
                {me?.alive ? 'ALIVE' : me?.ghost ? 'GHOST' : 'OUT'}
              </span>
            </div>
            <div className="bg-stat-strip">
              <div className="bg-stat-cell">
                <span className="bg-stat-val" style={{ color: '#38bdf8' }}>
                  {me?.bombsMax ?? 1}
                </span>
                <span className="bg-stat-lbl">BOMBS</span>
              </div>
              <div className="bg-stat-cell">
                <span className="bg-stat-val" style={{ color: '#fb923c' }}>
                  {me?.fireRange ?? 2}
                </span>
                <span className="bg-stat-lbl">FIRE</span>
              </div>
              <div className="bg-stat-cell">
                <span className="bg-stat-val" style={{ color: '#facc15' }}>
                  {(me?.speedLevel ?? 0) + 1}
                </span>
                <span className="bg-stat-lbl">SPD</span>
              </div>
            </div>
            <div className="bg-perk-row">
              <span className={`bg-perk-pill ${me?.hasKick ? 'is-on' : ''}`}>
                <Zap size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
                KICK
              </span>
              <span className={`bg-perk-pill ${me?.hasRemote ? 'is-on' : ''}`}>REMOTE [E]</span>
              <span className={`bg-perk-pill ${me?.hasShield ? 'is-on' : ''}`}>
                <Shield size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
                SHIELD
              </span>
            </div>
          </section>

          {/* Live Squad Scoreboard */}
          <section className="bg-panel" style={{ flex: 1, minHeight: 0 }}>
            <div className="bg-panel-head">
              <span>Squad Standings</span>
              <span>FIRST TO {hud?.roundsToWin ?? 3}</span>
            </div>
            <div className="bg-roster">
              {rankedPlayers.map((p) => (
                <div
                  key={p.id}
                  className={`bg-player-row ${!p.alive ? 'is-dead' : ''} ${p.id === room.selfPlayerId ? 'is-self' : ''}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <span className="bg-swatch" style={{ background: p.color }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700 }}>
                      {p.name}
                    </span>
                    {p.isBot && <Bot size={11} color="#94a3b8" />}
                    {!p.alive && <Skull size={11} color={p.ghost ? '#e879f9' : '#f43f5e'} />}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.67rem', color: '#94a3b8' }}>
                      {p.kills}K
                    </span>
                    <span className="bg-crown-count">
                      <Crown size={10} style={{ verticalAlign: -1, marginRight: 2 }} />
                      {p.wins}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Kill Feed */}
          <section className="bg-panel">
            <div className="bg-panel-head">
              <span>Blast Feed</span>
              <span>LIVE</span>
            </div>
            <div className="bg-feed">
              {hud && hud.killFeed.length > 0 ? (
                hud.killFeed.slice(0, 4).map((kf) => (
                  <div key={kf.id} className="bg-feed-line">
                    <strong style={{ color: kf.killerColor }}>{kf.killerName}</strong>{' '}
                    <span style={{ color: '#64748b' }}>
                      {kf.cause === 'ghost'
                        ? 'haunted'
                        : kf.cause === 'iron'
                          ? 'crushed'
                          : kf.cause === 'self'
                            ? 'self-KO'
                            : kf.cause === 'chain'
                              ? 'chained'
                              : 'blasted'}
                    </span>{' '}
                    <strong style={{ color: kf.victimColor }}>{kf.victimName}</strong>
                  </div>
                ))
              ) : (
                <div className="bg-feed-line" style={{ color: '#64748b' }}>
                  Crack crates. Trap rivals.
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Controls Hint Footer Bar */}
      <footer className="bg-controls-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <span className="bg-kbd-chip">
            <kbd className="bg-kbd">WASD</kbd> / <kbd className="bg-kbd">Arrows</kbd> Move (Corner-Assist)
          </span>
          <span className="bg-kbd-chip">
            <kbd className="bg-kbd">Space</kbd> Drop Bomb / Ghost Lob
          </span>
          <span className="bg-kbd-chip">
            <kbd className="bg-kbd">E</kbd> / <kbd className="bg-kbd">Shift</kbd> Remote Detonate / Throw Bomb
          </span>
          <span className="bg-kbd-chip">
            <kbd className="bg-kbd">M</kbd> Mute
          </span>
        </div>

        {isSoloRoom && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.67rem', color: '#94a3b8' }}>
              SOLO AI BOTS:
            </span>
            <div className="bg-bot-pills">
              {[3, 5, 9].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  className={`bg-bot-btn ${soloBotCount === cnt ? 'is-active' : ''}`}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handleSetSoloBots(cnt);
                  }}
                >
                  {cnt} ({cnt + 1}P)
                </button>
              ))}
            </div>
          </div>
        )}
      </footer>
    </div>
  );
};
