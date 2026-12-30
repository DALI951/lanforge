import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Flame,
  HelpCircle,
  LogOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Shield,
  Skull,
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
  CURSE_LABELS,
  GHOST_COOLDOWN_SEC,
  POWERUP_INFO,
  ROUND_OVER_SEC,
  SIM_DT,
  SNAPSHOT_INTERVAL,
  type BlastGridPacket,
  type BlastGridSettings,
  type BombEntity,
  type CurseType,
  type FlameTile,
  type GameMode,
  type HostEventPacket,
  type HostFullPacket,
  type KillFeedEntry,
  type MatchPhase,
  type NetBombTuple,
  type NetPlayerTuple,
  type PlayerConfig,
  type PlayerEntity,
  type PowerUpRate,
  type PowerUpType,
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
    curse: CurseType;
    curseTimer: number;
  }[];
  killFeed: KillFeedEntry[];
  roundResult: RoundResult | null;
}

const POWERUP_GUIDE: { type: PowerUpType; desc: string }[] = [
  { type: 'bomb', desc: '+1 simultaneous bomb' },
  { type: 'fire', desc: '+1 flame blast range' },
  { type: 'speed', desc: 'Faster movement speed' },
  { type: 'kick', desc: 'Walk into bombs to kick' },
  { type: 'remote', desc: 'Press E / Shift to detonate' },
  { type: 'shield', desc: 'Blocks 1 fatal blast' },
  { type: 'skull', desc: 'Curse! Touch rival to pass' }
];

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
      curse: p.curse,
      curseTimer: p.curseTimer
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
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [blastFlashKey, setBlastFlashKey] = useState(0);
  const [showSdAlert, setShowSdAlert] = useState(false);
  const [soloBotCount, setSoloBotCount] = useState(3);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [connectedWait, setConnectedWait] = useState(!room.isHost);

  const isSoloRoom = useMemo(
    () =>
      room.isHost &&
      room.players.filter((p) => !p.isBot).length === 1 &&
      room.players.filter((p) => p.isBot).length === 0,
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
      case 'roundStart':
        audio.countdownPip(true);
        setBlastFlashKey((k) => k + 1);
        break;
      case 'suddenDeath':
        setShowSdAlert(true);
        window.setTimeout(() => setShowSdAlert(false), 2600);
        break;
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

  const sendPacket = useCallback((payload: BlastGridPacket) => {
    try {
      window.lanforge?.lan?.sendGamePacket(payload);
    } catch {
      // Safe fallback when previewed outside Electron
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const triggerRematch = useCallback(
    (overrideBots?: number) => {
      const latestRoom = roomRef.current;
      if (!latestRoom.isHost || !simRef.current) return;
      const bots = overrideBots ?? soloBotCount;
      const settings = parseSettings(latestRoom.mode, latestRoom.settings);
      settings.botCountOverride = isSoloRoom ? bots : 0;
      const configs = buildPlayerConfigs(latestRoom.players, isSoloRoom ? bots : 0);
      simRef.current.resetMatch(configs, settings);
      rendererRef.current?.resetArenaEffects();
      sendPacket(simRef.current.buildFullPacket());
      simRef.current.markFullBroadcastSent();
      setHud(stateToHud(simRef.current.getRenderState()));
    },
    [soloBotCount, isSoloRoom, sendPacket]
  );

  const handleSetSoloBots = useCallback(
    (count: number) => {
      setSoloBotCount(count);
      if (roomRef.current.isHost && isSoloRoom) {
        triggerRematch(count);
      }
    },
    [isSoloRoom, triggerRematch]
  );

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
      } else if (e.code === 'KeyF' && !wasDown) {
        toggleFullscreen();
      } else if (e.code === 'Escape' && showGuide) {
        setShowGuide(false);
      } else if (e.code === 'KeyR' && !wasDown && roomRef.current.isHost && simRef.current?.phase === 'match_over') {
        triggerRematch();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
      latchDropRef.current = false;
      latchActionRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [triggerRematch, toggleFullscreen, showGuide]);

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
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let canvasW = 900;
    let canvasH = 560;
    const updateSize = () => {
      const rect = viewport.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvasW = Math.max(320, Math.floor(rect.width));
      canvasH = Math.max(240, Math.floor(rect.height));
      canvas.width = Math.floor(canvasW * dpr);
      canvas.height = Math.floor(canvasH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(viewport);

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

        snapAccum += dt;
        fullAccum += dt;
        if (sim.needsFullBroadcast() || fullAccum >= 5.0) {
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

          const interpBombs: BombEntity[] = s1.state.bombs.map((b1) => {
            const b0 = s0.state.bombs.find((x) => x.id === b1.id);
            if (!b0 || Math.hypot(b1.x - b0.x, b1.y - b0.y) > 2.5) return b1;
            return {
              ...b1,
              x: b0.x + (b1.x - b0.x) * alpha,
              y: b0.y + (b1.y - b0.y) * alpha,
              flyTimer: b0.flying && b1.flying ? b0.flyTimer + (b1.flyTimer - b0.flyTimer) * alpha : b1.flyTimer
            };
          });

          const renderState: RenderState = {
            ...s1.state,
            players: interpPlayers,
            bombs: interpBombs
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
  const recentFeed = hud
    ? hud.killFeed.filter((kf) => hud.elapsed - kf.at <= 6.5).slice(0, 3)
    : [];

  return (
    <div ref={rootRef} className={`bg-shell ${isFullscreen ? 'is-fullscreen' : ''}`}>
      {/* Slim Broadcast Topbar */}
      <header className="bg-topbar">
        <div className="bg-brand-group">
          <div className="bg-logo-mark">
            <Flame size={17} strokeWidth={2.5} />
          </div>
          <div className="bg-title-wrap">
            <h1 className="bg-title">BLAST GRID</h1>
            <div className="bg-subtitle">{hud?.mode ?? room.mode}</div>
          </div>
        </div>

        {/* Center Live Horizontal Scoreboard Strip OR Team Scorebug */}
        <div className="bg-scorestrip">
          {hud?.mode === 'Team Blast' ? (
            <div className="bg-team-bug">
              <div className="bg-team-side is-a">
                <span>TEAM A</span>
                <span className="bg-team-score">{hud.teamWins.A}</span>
              </div>
              <span className="bg-team-sep">FT{hud.roundsToWin}</span>
              <div className="bg-team-side is-b">
                <span className="bg-team-score">{hud.teamWins.B}</span>
                <span>TEAM B</span>
              </div>
            </div>
          ) : (
            (hud?.players ?? []).map((p) => {
              const isSelf = p.id === room.selfPlayerId;
              return (
                <div
                  key={p.id}
                  className={`bg-score-chip ${isSelf ? 'is-self' : ''} ${
                    !p.alive ? (p.ghost ? 'is-ghost' : 'is-dead') : ''
                  }`}
                  title={`${p.name} — ${p.wins} wins, ${p.kills} KOs`}
                >
                  <span
                    className="bg-dot"
                    style={{
                      background: p.color,
                      boxShadow: p.alive ? `0 0 8px ${p.color}` : 'none'
                    }}
                  />
                  <span>{isSelf ? 'YOU' : p.name.slice(0, 8)}</span>
                  {!p.alive && p.ghost && <Skull size={11} color="#E879F9" />}
                  <span className="bg-pips">
                    {(hud?.roundsToWin ?? 3) <= 5 ? (
                      Array.from({ length: hud?.roundsToWin ?? 3 }).map((_, idx) => (
                        <span
                          key={idx}
                          className={`bg-pip ${idx < p.wins ? 'is-filled' : ''}`}
                        />
                      ))
                    ) : (
                      <span style={{ color: '#FDE047', fontFamily: 'var(--font-mono)' }}>
                        {p.wins}★
                      </span>
                    )}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Utility Controls */}
        <div className="bg-actions">
          <span className={`bg-timer-pill ${hud?.suddenDeathStarted ? 'is-danger' : ''}`}>
            <Timer size={13} />
            {hud?.suddenDeathStarted ? 'CLOSING' : formatClock(sdCountdown)}
          </span>

          {isSoloRoom && (
            <select
              className="bg-select"
              value={soloBotCount}
              aria-label="Solo AI Bot Count"
              onChange={(e) => {
                e.currentTarget.blur();
                handleSetSoloBots(Number(e.target.value));
              }}
            >
              <option value={3}>3 AI (4P)</option>
              <option value={5}>5 AI (6P)</option>
              <option value={9}>9 AI (10P)</option>
            </select>
          )}

          <button
            type="button"
            className={`bg-icon-btn ${showGuide ? 'is-active' : ''}`}
            title="Power-Ups & Controls Guide"
            onClick={(e) => {
              e.currentTarget.blur();
              setShowGuide((v) => !v);
            }}
          >
            <HelpCircle size={14} />
          </button>

          <button
            type="button"
            className="bg-icon-btn"
            title={muted ? 'Unmute SFX (M)' : 'Mute SFX (M)'}
            onClick={(e) => {
              e.currentTarget.blur();
              setMuted((m) => !m);
            }}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>

          <button
            type="button"
            className="bg-icon-btn"
            title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
            onClick={(e) => {
              e.currentTarget.blur();
              toggleFullscreen();
            }}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>

          {room.isHost && (
            <button
              type="button"
              className="bg-icon-btn is-warm"
              title="Restart match (R)"
              onClick={(e) => {
                e.currentTarget.blur();
                triggerRematch();
              }}
            >
              <RotateCcw size={13} />
              <span className="bg-btn-label">Rematch</span>
            </button>
          )}

          {room.isHost && (
            <button
              type="button"
              className="bg-icon-btn"
              title="Back to Lobby"
              onClick={handleSafeExit(onExitToLobby)}
            >
              <ArrowLeft size={13} />
              <span className="bg-btn-label">Lobby</span>
            </button>
          )}

          <button
            type="button"
            className="bg-icon-btn is-danger"
            title="Leave Room"
            onClick={handleSafeExit(onLeaveRoom)}
          >
            <LogOut size={13} />
            <span className="bg-btn-label">Leave</span>
          </button>
        </div>
      </header>

      {/* 100% Full-Width Arena Canvas */}
      <div className="bg-viewport" ref={viewportRef}>
        <canvas ref={canvasRef} className="bg-canvas" />

        {/* Whisper-Quiet Top-Left Arena Telemetry Chip */}
        {hud && (
          <div className="bg-arena-tag">
            <span className="bg-arena-chip">
              R{hud.round} · FT{hud.roundsToWin}
            </span>
            <span className="bg-arena-chip">
              {aliveCount}/{hud.players.length} ALIVE
            </span>
            <span className="bg-arena-chip" style={{ color: '#94A3B8' }}>
              {hud.width}×{hud.height}
            </span>
          </div>
        )}

        {/* Auto-Fading Floating Kill Feed (Top-Right inside canvas) */}
        {!showGuide && recentFeed.length > 0 && (
          <div className="bg-killfeed" aria-live="polite">
            {recentFeed.map((kf) => (
              <div key={kf.id} className="bg-feed-pill">
                <strong style={{ color: kf.killerColor }}>{kf.killerName}</strong>
                <span style={{ color: '#64748b' }}>
                  {kf.cause === 'ghost'
                    ? 'HAUNTED'
                    : kf.cause === 'iron'
                      ? 'CRUSHED'
                      : kf.cause === 'self'
                        ? 'SELF-KO'
                        : kf.cause === 'chain'
                          ? 'CHAINED'
                          : 'BLASTED'}
                </span>
                <strong style={{ color: kf.victimColor }}>{kf.victimName}</strong>
              </div>
            ))}
          </div>
        )}

        {/* Optional Power-Up & Controls Quick-Guide Popover */}
        {showGuide && (
          <div className="bg-guide-popover">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', fontWeight: 800, color: '#FDBA74', letterSpacing: '0.1em' }}>
                POWER-UP GUIDE
              </span>
              <button
                type="button"
                className="bg-icon-btn"
                style={{ height: 24, padding: '0 7px', fontSize: '0.68rem' }}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setShowGuide(false);
                }}
              >
                Close
              </button>
            </div>
            {POWERUP_GUIDE.map((item) => {
              const info = POWERUP_INFO[item.type];
              return (
                <div key={item.type} className="bg-guide-row">
                  <span
                    className="bg-guide-badge"
                    style={{ background: info.bg, color: info.color, border: `1px solid ${info.color}66` }}
                  >
                    {info.label}
                  </span>
                  <span style={{ flex: 1, textAlign: 'right' }}>{item.desc}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Waiting for Host Sync (Clients on frame 1) */}
        {connectedWait && (
          <div className="bg-overlay-card">
            <div className="bg-podium" style={{ alignItems: 'center', textAlign: 'center', maxWidth: 380 }}>
              <div className="bg-countdown-sub">SYNCING WITH HOST ARENA...</div>
              <p style={{ margin: 0, color: '#cbd5e1', fontSize: '0.84rem' }}>
                Connecting to {room.hostIp}:{room.wsPort}
              </p>
            </div>
          </div>
        )}

        {/* 3-2-1 Countdown Overlay */}
        {hud?.phase === 'countdown' && !connectedWait && (
          <div className="bg-center-banner">
            <div className="bg-countdown-sub">
              ROUND {hud.round} · {hud.mode.toUpperCase()}
            </div>
            <div key={Math.ceil(hud.phaseTimer)} className="bg-countdown-num">
              {Math.max(1, Math.ceil(hud.phaseTimer))}
            </div>
          </div>
        )}

        {/* Kinetic BLAST! Launch Flash */}
        {blastFlashKey > 0 && hud?.phase === 'playing' && hud.elapsed < 0.7 && (
          <div key={blastFlashKey} className="bg-blast-flash">
            <div className="bg-blast-text">BLAST!</div>
          </div>
        )}

        {/* Sudden Death Collapse Warning Banner */}
        {showSdAlert && hud?.phase === 'playing' && (
          <div className="bg-sd-alert">⚠ SUDDEN DEATH — IRON WALLS COLLAPSING</div>
        )}

        {/* Ghost Revenge Cart Live Bar */}
        {hud?.phase === 'playing' && me && !me.alive && me.ghost && (
          <div className="bg-ghost-chip">
            <Skull size={14} color="#E879F9" />
            <span>GHOST CART — WASD Patrol · SPACE Lob</span>
            <div className="bg-ghost-bar">
              <div
                className="bg-ghost-fill"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, 1 - me.ghostCooldown / GHOST_COOLDOWN_SEC))})`
                }}
              />
            </div>
            <span style={{ color: me.ghostCooldown <= 0 ? '#6EE7B7' : '#E9D5FF' }}>
              {me.ghostCooldown <= 0 ? 'READY' : `${me.ghostCooldown.toFixed(1)}s`}
            </span>
          </div>
        )}

        {/* Compact Non-Blocking Round Complete Banner */}
        {hud?.phase === 'round_over' && hud.roundResult && (
          <div className="bg-round-banner">
            <div className="bg-round-card">
              <div className="bg-countdown-sub">ROUND {hud.roundResult.roundNumber} COMPLETE</div>
              <h2
                style={{
                  margin: '2px 0 0',
                  fontFamily: 'var(--font-display, Outfit, system-ui)',
                  fontSize: '1.9rem',
                  fontWeight: 900,
                  color: hud.roundResult.winnerColor
                }}
              >
                {hud.roundResult.isDraw ? 'MUTUAL ANNIHILATION!' : `${hud.roundResult.winnerName} WINS!`}
              </h2>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: '#94a3b8' }}>
                NEXT ROUND IN {Math.max(0, hud.phaseTimer).toFixed(1)}S
              </div>
              <div className="bg-reset-track">
                <div
                  className="bg-reset-fill"
                  style={{
                    transform: `scaleX(${Math.max(0, Math.min(1, hud.phaseTimer / ROUND_OVER_SEC))})`,
                    background: hud.roundResult.winnerColor
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Championship Trophy Podium Modal */}
        {hud?.phase === 'match_over' && hud.roundResult && (
          <div className="bg-overlay-card">
            <div className="bg-podium">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Trophy size={28} color="#FACC15" />
                <div>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.16em', color: '#FACC15' }}>
                    CHAMPIONSHIP PODIUM · {hud.round} ROUNDS
                  </div>
                  <h2
                    style={{
                      margin: '2px 0 0',
                      fontFamily: 'var(--font-display, Outfit, system-ui)',
                      fontSize: '1.75rem',
                      fontWeight: 900,
                      color: hud.roundResult.winnerColor
                    }}
                  >
                    {hud.roundResult.isDraw ? 'DRAW!' : `${hud.roundResult.winnerName} TAKES THE CROWN`}
                  </h2>
                </div>
              </div>

              <div className="bg-podium-list">
                <div className="bg-podium-row is-head">
                  <span>#</span>
                  <span>BOMBER</span>
                  <span style={{ textAlign: 'right' }}>KOs</span>
                  <span style={{ textAlign: 'right' }}>CRATES</span>
                  <span style={{ textAlign: 'right' }}>WINS</span>
                </div>
                {rankedPlayers.map((p, idx) => (
                  <div
                    key={p.id}
                    className={`bg-podium-row ${idx === 0 && !hud.roundResult?.isDraw ? 'is-winner' : ''}`}
                  >
                    <span className="bg-stat-num" style={{ textAlign: 'left', color: idx === 0 ? '#FACC15' : '#94a3b8' }}>
                      {idx + 1}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className="bg-dot" style={{ background: p.color }} />
                      <strong style={{ color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.name}
                        {p.id === room.selfPlayerId ? ' (YOU)' : ''}
                      </strong>
                      {p.isBot && <Bot size={12} color="#94a3b8" />}
                    </div>
                    <span className="bg-stat-num" style={{ color: '#fdba74' }}>{p.kills}</span>
                    <span className="bg-stat-num" style={{ color: '#94a3b8' }}>{p.cratesBroken}</span>
                    <span className="bg-stat-num" style={{ color: '#fde047' }}>
                      {p.wins}/{hud.roundsToWin} ★
                    </span>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                {room.isHost ? (
                  <>
                    <button
                      type="button"
                      className="bg-icon-btn"
                      style={{ height: 36, padding: '0 14px' }}
                      onClick={handleSafeExit(onExitToLobby)}
                    >
                      <ArrowLeft size={14} />
                      Back to Lobby
                    </button>
                    <button
                      type="button"
                      className="bg-icon-btn is-warm"
                      style={{ height: 36, padding: '0 16px' }}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        triggerRematch();
                      }}
                    >
                      <RotateCcw size={14} />
                      Play Again (R)
                    </button>
                  </>
                ) : (
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: '#94a3b8', alignSelf: 'center', marginRight: 'auto' }}>
                    WAITING FOR HOST TO REMATCH...
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Slim Bottom Pilot Loadout & Controls Deck */}
      <footer className="bg-bottombar">
        <div className="bg-loadout-deck">
          <div className="bg-gauge">
            <span>BOMBS</span>
            <strong style={{ color: '#38BDF8' }}>{me?.bombsMax ?? 1}</strong>
            <span className="bg-mini-pips">
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  className="bg-mini-pip"
                  style={{
                    background: i < (me?.bombsMax ?? 1) ? '#38BDF8' : undefined
                  }}
                />
              ))}
            </span>
          </div>

          <div className="bg-gauge">
            <span>FIRE</span>
            <strong style={{ color: '#FB923C' }}>{me?.fireRange ?? 2}</strong>
            <span className="bg-mini-pips">
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  className="bg-mini-pip"
                  style={{
                    background: i < Math.min(5, (me?.fireRange ?? 2) - 1) ? '#FB923C' : undefined
                  }}
                />
              ))}
            </span>
          </div>

          <div className="bg-gauge">
            <span>SPD</span>
            <strong style={{ color: '#FACC15' }}>{(me?.speedLevel ?? 0) + 1}</strong>
            <span className="bg-mini-pips">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className="bg-mini-pip"
                  style={{
                    background: i < (me?.speedLevel ?? 0) ? '#FACC15' : undefined
                  }}
                />
              ))}
            </span>
          </div>

          <div className="bg-perk-strip">
            <span className={`bg-perk-pill ${me?.hasKick ? 'is-kick' : ''}`}>
              <Zap size={10} />
              KICK
            </span>
            <span className={`bg-perk-pill ${me?.hasRemote ? 'is-remote' : ''}`}>
              REMOTE [E]
            </span>
            <span className={`bg-perk-pill ${me?.hasShield ? 'is-shield' : ''}`}>
              <Shield size={10} />
              SHIELD
            </span>
            {me && me.curse !== 'none' && (
              <span className="bg-perk-pill is-curse">
                <Skull size={10} />
                {CURSE_LABELS[me.curse]} {Math.ceil(me.curseTimer)}s
              </span>
            )}
          </div>
        </div>

        <div className="bg-hints">
          <span>
            <kbd className="bg-kbd">WASD / ↑↓←→</kbd>Move
          </span>
          <span>
            <kbd className="bg-kbd">SPACE</kbd>Bomb
          </span>
          <span>
            <kbd className="bg-kbd">E / SHIFT</kbd>Detonate / Throw
          </span>
          <span>
            <kbd className="bg-kbd">F</kbd>Fullscreen
          </span>
        </div>
      </footer>
    </div>
  );
};
