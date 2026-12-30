import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  HelpCircle,
  LogOut,
  RotateCcw,
  Square,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { SoccerAudioEngine } from './audio';
import {
  SoccerSimulation,
  interpolateSnapshots,
  parseSimConfig,
  type InterpolatedView
} from './simulation';
import {
  SIM_DT,
  SNAPSHOT_EVERY_TICKS,
  SUPERSONIC_BALL_SPEED,
  TEAM_CYAN,
  TEAM_VIOLET,
  createBoostPads,
  type ArenaDims,
  type BoostPadDef,
  type ClientInputPacket,
  type ClientInputState,
  type HostSnapshotPacket,
  type MatchEvent,
  type SoccerWirePacket
} from './types';
import './soccer.css';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  drag: number;
}

interface ShockwaveRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
  lineWidth: number;
}

interface FloatingCallout {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface CarGhost {
  x: number;
  y: number;
  angle: number;
  color: string;
  life: number;
  maxLife: number;
}

interface CrowdLight {
  x: number;
  y: number;
  phase: number;
  baseCol: string;
  tier: number;
}

interface HudSnapshot {
  phase: HostSnapshotPacket['ph'];
  mode: HostSnapshotPacket['md'];
  scoreA: number;
  scoreB: number;
  timer: number;
  isOvertime: boolean;
  countdown: number;
  infiniteBoost: boolean;
  myBoost: number;
  myDashCooldown: number;
  goalBanner: HostSnapshotPacket['gb'];
  winner: 0 | 1 | 2;
  players: {
    id: string;
    name: string;
    team: 'A' | 'B';
    isBot: boolean;
    goals: number;
    ownGoals: number;
    assists: number;
    saves: number;
    shots: number;
    topShotKmh: number;
    mvpScore: number;
  }[];
  botCount: number;
}

function formatClock(sec: number, isOvertime: boolean): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  const formatted = `${m}:${rem.toString().padStart(2, '0')}`;
  return isOvertime ? `+${formatted}` : formatted;
}

function traceRoundedArenaPath(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  R: number
): void {
  ctx.beginPath();
  ctx.moveTo(R, 0);
  ctx.lineTo(W - R, 0);
  ctx.arcTo(W, 0, W, R, R);
  ctx.lineTo(W, H - R);
  ctx.arcTo(W, H, W - R, H, R);
  ctx.lineTo(R, H);
  ctx.arcTo(0, H, 0, H - R, R);
  ctx.lineTo(0, R);
  ctx.arcTo(0, 0, R, 0, R);
  ctx.closePath();
}

function buildArenaFromSnap(snap: HostSnapshotPacket): ArenaDims {
  const [width, height, cornerRadius, goalHalfHeight, goalDepth, postRadius] = snap.ar;
  return {
    width,
    height,
    cornerRadius,
    goalHalfHeight,
    goalDepth,
    postRadius,
    carRadius: 21,
    carHalfLength: 13,
    ballRadius: snap.bs[0]?.r ?? 25,
    ballMass: 1,
    ballCount: snap.bs.length,
    isLarge: width >= 1400
  };
}

export const BumperSoccerStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<SoccerAudioEngine | null>(null);

  // Authoritative simulation ref (host only)
  const simRef = useRef<SoccerSimulation | null>(null);
  // Client snapshot interpolation refs
  const prevSnapRef = useRef<HostSnapshotPacket | null>(null);
  const currSnapRef = useRef<HostSnapshotPacket | null>(null);
  const currSnapRecvAtRef = useRef<number>(0);
  const lastProcessedEventSeqRef = useRef<number>(0);
  const lastTickRef = useRef<number>(-1);

  // Visual effects state (60-144fps local only)
  const particlesRef = useRef<Particle[]>([]);
  const ringsRef = useRef<ShockwaveRing[]>([]);
  const calloutsRef = useRef<FloatingCallout[]>([]);
  const ghostsRef = useRef<CarGhost[]>([]);
  const ballTrailsRef = useRef<Map<number, { x: number; y: number; speed: number }[]>>(new Map());
  const shakeRef = useRef<{ mag: number; x: number; y: number }>({ mag: 0, x: 0, y: 0 });
  const flashAlphaRef = useRef<{ alpha: number; color: string }>({ alpha: 0, color: '#FFFFFF' });
  const chromaRef = useRef<number>(0);
  const speedLinesRef = useRef<number>(0);
  const hitStopRef = useRef<number>(0);
  const netImpulseRef = useRef<{ left: number; right: number }>({ left: 0, right: 0 });
  const camSmoothRef = useRef<{ x: number; y: number; zoom: number; init: boolean }>({
    x: 630,
    y: 380,
    zoom: 1,
    init: false
  });
  const fireworkCooldownRef = useRef<number>(0);
  const lastTensionSecRef = useRef<number>(99);
  const goBannerUntilRef = useRef<number>(0);
  const cameraTransformRef = useRef<{ scale: number; ox: number; oy: number; W: number; H: number }>({
    scale: 1,
    ox: 0,
    oy: 0,
    W: 1260,
    H: 760
  });
  const boostSoundActiveRef = useRef<boolean>(false);

  // Input state
  const keysRef = useRef<Set<string>>(new Set());
  const mouseBoostRef = useRef<boolean>(false);
  const pendingDashRef = useRef<{ aimActive: boolean; aimAngle: number } | null>(null);
  const inputSeqRef = useRef<number>(0);
  const lastSentInputAtRef = useRef<number>(0);
  const lastSentInputSigRef = useRef<string>('');
  const localPlayerPosRef = useRef<{ x: number; y: number }>({ x: 630, y: 380 });

  // UI state (throttled ~12Hz so React never causes frame drops!)
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lanforge:soccer:muted') === '1';
    } catch {
      return false;
    }
  });
  const [showHelp, setShowHelp] = useState(false);
  const [showTeams, setShowTeams] = useState(false);
  const [showGoBanner, setShowGoBanner] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'countdown',
    mode: 'Standard Match',
    scoreA: 0,
    scoreB: 0,
    timer: 240,
    isOvertime: false,
    countdown: 3,
    infiniteBoost: false,
    myBoost: 50,
    myDashCooldown: 0,
    goalBanner: null,
    winner: 2,
    players: [],
    botCount: 0
  });

  const settingMatchMinutes = room.settings?.matchMinutes;
  const settingBallSize = room.settings?.ballSize;
  const settingInfiniteBoost = room.settings?.infiniteBoost;
  const config = useMemo(
    () =>
      parseSimConfig(room.mode, {
        matchMinutes: settingMatchMinutes ?? 4,
        ballSize: settingBallSize ?? 'Standard',
        infiniteBoost: settingInfiniteBoost ?? false
      }),
    [room.mode, settingMatchMinutes, settingBallSize, settingInfiniteBoost]
  );

  // Keep latest selfPlayerId/isHost accessible in callbacks without re-subscribing
  const roomMetaRef = useRef({ isHost: room.isHost, selfId: room.selfPlayerId, players: room.players });
  roomMetaRef.current = { isHost: room.isHost, selfId: room.selfPlayerId, players: room.players };

  const selfPing = useMemo(() => {
    const me = room.players.find((p) => p.id === room.selfPlayerId);
    return me?.pingMs ?? 0;
  }, [room.players, room.selfPlayerId]);

  const spawnBurst = useCallback(
    (x: number, y: number, count: number, color: string, speedMin: number, speedMax: number, sizeMax = 4.5, lifeMax = 0.55) => {
      const arr = particlesRef.current;
      for (let i = 0; i < count; i++) {
        if (arr.length > 260) arr.shift();
        const ang = Math.random() * Math.PI * 2;
        const spd = speedMin + Math.random() * (speedMax - speedMin);
        arr.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: lifeMax * (0.55 + Math.random() * 0.45),
          maxLife: lifeMax,
          size: 1.8 + Math.random() * (sizeMax - 1.8),
          color,
          drag: 3.1 + Math.random() * 1.4
        });
      }
    },
    []
  );

  const handleVisualEvent = useCallback(
    (ev: MatchEvent) => {
      const audio = audioRef.current;
      const teamCol = ev.team === 'A' ? TEAM_CYAN : ev.team === 'B' ? TEAM_VIOLET : '#F4F7FE';

      switch (ev.kind) {
        case 'kick': {
          const isDash = ev.value === 1;
          audio?.playKick(ev.intensity, isDash);
          spawnBurst(ev.x, ev.y, isDash ? 16 : 8, isDash ? '#FDE047' : teamCol, 120, isDash ? 420 : 240, isDash ? 5 : 3.5, 0.36);
          if (isDash) {
            ringsRef.current.push({
              x: ev.x,
              y: ev.y,
              r: 14,
              maxR: 92,
              life: 0.28,
              maxLife: 0.28,
              color: '#FDE047',
              lineWidth: 3.5
            });
            shakeRef.current.mag = Math.min(18, shakeRef.current.mag + 6.5);
          } else {
            shakeRef.current.mag = Math.min(12, shakeRef.current.mag + ev.intensity * 2.5);
          }
          break;
        }
        case 'dash': {
          if (ev.actorId === roomMetaRef.current.selfId || ev.intensity > 0.7) {
            audio?.playDash();
          }
          if (ev.actorId === roomMetaRef.current.selfId) {
            speedLinesRef.current = Math.max(speedLinesRef.current, 0.72);
          }
          spawnBurst(ev.x, ev.y, 11, teamCol, 80, 220, 4.0, 0.3);
          break;
        }
        case 'supersonic': {
          audio?.playSupersonicCrack();
          hitStopRef.current = Math.max(hitStopRef.current, 0.045);
          chromaRef.current = Math.max(chromaRef.current, 0.65);
          speedLinesRef.current = Math.max(speedLinesRef.current, 0.9);
          shakeRef.current.mag = Math.min(22, shakeRef.current.mag + 9);
          calloutsRef.current.push({
            x: ev.x,
            y: ev.y - 36,
            text: ev.text || `${ev.value ?? 100} KM/H!`,
            color: '#FDE047',
            life: 0.95,
            maxLife: 0.95
          });
          break;
        }
        case 'post': {
          audio?.playPostClang(ev.intensity);
          spawnBurst(ev.x, ev.y, 14, '#E2E8F0', 140, 340, 3.8, 0.35);
          ringsRef.current.push({
            x: ev.x,
            y: ev.y,
            r: 8,
            maxR: 60,
            life: 0.24,
            maxLife: 0.24,
            color: '#F8FAFC',
            lineWidth: 2.5
          });
          shakeRef.current.mag = Math.min(14, shakeRef.current.mag + 5.2 * ev.intensity);
          break;
        }
        case 'wall': {
          audio?.playWallHit(ev.intensity);
          if (ev.value === 1) {
            spawnBurst(ev.x, ev.y, 6, '#7DD3FC', 60, 190, 3, 0.26);
          }
          break;
        }
        case 'bump': {
          audio?.playBump(ev.intensity);
          spawnBurst(ev.x, ev.y, 8, '#FBBF24', 90, 230, 3.2, 0.25);
          shakeRef.current.mag = Math.min(10, shakeRef.current.mag + 2.2 * ev.intensity);
          break;
        }
        case 'pad': {
          if (ev.actorId === roomMetaRef.current.selfId) {
            audio?.playPadPickup();
          }
          ringsRef.current.push({
            x: ev.x,
            y: ev.y,
            r: 12,
            maxR: 54,
            life: 0.34,
            maxLife: 0.34,
            color: '#FBBF24',
            lineWidth: 2.5
          });
          spawnBurst(ev.x, ev.y, 10, '#FDE047', 60, 180, 3.2, 0.35);
          break;
        }
        case 'save': {
          audio?.playSave();
          ringsRef.current.push({
            x: ev.x,
            y: ev.y,
            r: 18,
            maxR: 110,
            life: 0.45,
            maxLife: 0.45,
            color: teamCol,
            lineWidth: 4
          });
          calloutsRef.current.push({
            x: ev.x,
            y: ev.y - 34,
            text: 'EPIC SAVE!',
            color: '#FDE047',
            life: 1.05,
            maxLife: 1.05
          });
          break;
        }
        case 'countdown': {
          audio?.playCountdown(ev.value ?? 1);
          break;
        }
        case 'go': {
          audio?.playCountdown(0);
          flashAlphaRef.current = { alpha: 0.16, color: '#22D3EE' };
          goBannerUntilRef.current = performance.now() + 680;
          setShowGoBanner(true);
          break;
        }
        case 'overtime': {
          audio?.playOvertimeHorn();
          flashAlphaRef.current = { alpha: 0.22, color: '#F59E0B' };
          break;
        }
        case 'matchEnd': {
          audio?.playMatchEnd();
          break;
        }
        case 'goal': {
          audio?.playGoalExplosion();
          const goalColor = ev.team === 'A' ? TEAM_CYAN : TEAM_VIOLET;
          const secondary = ev.team === 'A' ? '#FDE047' : '#F472B6';
          hitStopRef.current = 0.09; // Dramatic 90ms cinema impact freeze!
          chromaRef.current = 1.0;
          speedLinesRef.current = 1.0;
          flashAlphaRef.current = { alpha: 0.44, color: goalColor };
          shakeRef.current.mag = 34;
          if (ev.team === 'A') netImpulseRef.current.right = 1.25;
          else netImpulseRef.current.left = 1.25;

          // Multi-layered shockwave rings
          ringsRef.current.push(
            { x: ev.x, y: ev.y, r: 16, maxR: 560, life: 0.88, maxLife: 0.88, color: '#FFFFFF', lineWidth: 8 },
            { x: ev.x, y: ev.y, r: 12, maxR: 820, life: 1.35, maxLife: 1.35, color: goalColor, lineWidth: 6 },
            { x: ev.x, y: ev.y, r: 10, maxR: 460, life: 0.7, maxLife: 0.7, color: secondary, lineWidth: 4 }
          );
          // Confetti & electric laser-shatter shards!
          spawnBurst(ev.x, ev.y, 90, goalColor, 180, 840, 8, 1.55);
          spawnBurst(ev.x, ev.y, 48, secondary, 140, 680, 6, 1.35);
          spawnBurst(ev.x, ev.y, 34, '#FFFFFF', 240, 920, 5.2, 0.95);
          break;
        }
      }
    },
    [spawnBurst]
  );

  // Initialize audio engine & dispose on unmount
  useEffect(() => {
    const audio = new SoccerAudioEngine();
    audioRef.current = audio;
    return () => {
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  // Initialize Host Simulation (primitive deps prevent resets on 3s LAN ping/room-state broadcasts!)
  useEffect(() => {
    if (!room.isHost) {
      simRef.current = null;
      return;
    }
    const sim = new SoccerSimulation(roomMetaRef.current.players, config);
    simRef.current = sim;
    ballTrailsRef.current.clear();
    particlesRef.current = [];
    ringsRef.current = [];
    calloutsRef.current = [];
    lastProcessedEventSeqRef.current = 0;

    // Immediately broadcast initial snapshot to clients
    const initialSnap = sim.buildSnapshot(false);
    currSnapRef.current = initialSnap;
    prevSnapRef.current = initialSnap;
    currSnapRecvAtRef.current = performance.now();
    window.lanforge?.lan?.sendGamePacket?.(initialSnap);
  }, [room.isHost, room.roomId, room.startedAt, config]);

  // Subscribe to LAN packets (host receives client inputs; clients receive host snapshots)
  useEffect(() => {
    const api = window.lanforge?.lan;
    if (!api?.onGamePacket) return;

    const unsub = api.onGamePacket(({ fromId, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as SoccerWirePacket;

      if (roomMetaRef.current.isHost) {
        if (pkt.t === 'soccer:in') {
          if (fromId === roomMetaRef.current.selfId) return;
          const inpPkt = pkt as ClientInputPacket;
          simRef.current?.setInput(inpPkt.id || fromId, {
            mx: Math.max(-1, Math.min(1, Number(inpPkt.mx) || 0)),
            my: Math.max(-1, Math.min(1, Number(inpPkt.my) || 0)),
            boost: inpPkt.b === 1,
            dash: inpPkt.d === 1,
            dashAimActive: typeof inpPkt.da === 'number' && Number.isFinite(inpPkt.da),
            dashAimAngle: typeof inpPkt.da === 'number' ? inpPkt.da : 0,
            seq: Number(inpPkt.s) || 0
          });
        }
      } else {
        if (pkt.t === 'soccer:snap') {
          const snap = pkt as HostSnapshotPacket;
          // Detect rematch / fresh restart
          if (snap.tk < lastTickRef.current - 5) {
            ballTrailsRef.current.clear();
            particlesRef.current = [];
            ringsRef.current = [];
            lastProcessedEventSeqRef.current = 0;
          }
          lastTickRef.current = snap.tk;
          prevSnapRef.current = currSnapRef.current ?? snap;
          currSnapRef.current = snap;
          currSnapRecvAtRef.current = performance.now();

          if (Array.isArray(snap.ev)) {
            for (const ev of snap.ev) {
              if (ev.seq > lastProcessedEventSeqRef.current) {
                lastProcessedEventSeqRef.current = ev.seq;
                handleVisualEvent(ev);
              }
            }
          }
        } else if (pkt.t === 'soccer:rematch') {
          ballTrailsRef.current.clear();
          particlesRef.current = [];
          ringsRef.current = [];
          lastProcessedEventSeqRef.current = 0;
        }
      }
    });

    return () => unsub();
  }, [handleVisualEvent]);

  // Keyboard & mouse controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      audioRef.current?.unlock();

      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (code === 'KeyM' && !e.repeat) {
        const next = audioRef.current?.toggleMute() ?? false;
        setMuted(next);
        return;
      }
      if ((code === 'Slash' || code === 'KeyH') && !e.repeat) {
        setShowHelp((v) => !v);
        return;
      }
      if (code === 'Space' && !e.repeat) {
        pendingDashRef.current = { aimActive: false, aimAngle: 0 };
      }
      keysRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
      mouseBoostRef.current = false;
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      if (e.button === 2) {
        mouseBoostRef.current = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerup', onWindowPointerUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerup', onWindowPointerUp);
    };
  }, []);

  // Mouse clicks on canvas: LMB = cursor-aimed Power-Dash Strike, RMB = Turbo Boost
  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    audioRef.current?.unlock();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.button === 2) {
      mouseBoostRef.current = true;
      return;
    }
    if (e.button === 0) {
      const cam = cameraTransformRef.current;
      const wx = (sx - cam.ox) / cam.scale;
      const wy = (sy - cam.oy) / cam.scale;
      const me = localPlayerPosRef.current;
      const angle = Math.atan2(wy - me.y, wx - me.x);
      pendingDashRef.current = { aimActive: true, aimAngle: angle };
    }
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      mouseBoostRef.current = false;
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    audioRef.current?.unlock();
    const next = audioRef.current?.toggleMute() ?? !muted;
    setMuted(next);
  }, [muted]);

  const handleSwapPlayerTeam = useCallback(
    (carId: string, currentTeam: 'A' | 'B') => {
      if (!room.isHost || !simRef.current) return;
      const nextTeam: 'A' | 'B' = currentTeam === 'A' ? 'B' : 'A';
      const changed = simRef.current.setCarTeam(carId, nextTeam);
      if (!changed) return;
      audioRef.current?.unlock();
      ballTrailsRef.current.clear();
      ghostsRef.current = [];
      const snap = simRef.current.buildSnapshot(true);
      currSnapRef.current = snap;
      prevSnapRef.current = snap;
      currSnapRecvAtRef.current = performance.now();
      window.lanforge?.lan?.sendGamePacket?.(snap);
      // Persist to lobby roster as well if this is a lobby player/bot
      if (roomMetaRef.current.players.some((p) => p.id === carId)) {
        void window.lanforge?.lan?.hostSetPlayerTeam?.(carId, nextTeam);
      }
    },
    [room.isHost]
  );

  const handleRematch = useCallback(() => {
    if (!room.isHost || !simRef.current) return;
    audioRef.current?.unlock();
    simRef.current.rematch();
    ballTrailsRef.current.clear();
    particlesRef.current = [];
    ringsRef.current = [];
    calloutsRef.current = [];
    lastProcessedEventSeqRef.current = 0;
    const snap = simRef.current.buildSnapshot(true);
    currSnapRef.current = snap;
    prevSnapRef.current = snap;
    currSnapRecvAtRef.current = performance.now();
    window.lanforge?.lan?.sendGamePacket?.({ t: 'soccer:rematch' });
    window.lanforge?.lan?.sendGamePacket?.(snap);
  }, [room.isHost]);

  // Main High-FPS Simulation + Interpolation + Canvas Renderer loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 800;
    let height = 500;
    let dpr = 1;
    let lastTime = performance.now();
    let accumulator = 0;
    let lastHudUpdate = 0;
    let padsCache: BoostPadDef[] = [];
    let padsArenaKey = '';
    let crowdCache: CrowdLight[] = [];

    const buildCrowdLights = (arena: ArenaDims): CrowdLight[] => {
      const lights: CrowdLight[] = [];
      const W = arena.width;
      const H = arena.height;
      const tiers = [62, 108];
      tiers.forEach((off, tier) => {
        const countX = 24 + tier * 6;
        for (let i = 0; i <= countX; i++) {
          const x = -40 + ((W + 80) * i) / countX;
          const baseCol = x < W * 0.48 ? TEAM_CYAN : x > W * 0.52 ? TEAM_VIOLET : '#F8FAFC';
          lights.push({ x, y: -off, phase: i * 0.7 + tier, baseCol, tier });
          lights.push({ x, y: H + off, phase: i * 0.9 + tier + 2, baseCol, tier });
        }
      });
      return lights;
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(320, Math.floor(rect.width));
      height = Math.max(240, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const sampleLocalInput = (): ClientInputState => {
      const keys = keysRef.current;
      let mx = 0;
      let my = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || mouseBoostRef.current;
      const pd = pendingDashRef.current;
      pendingDashRef.current = null;
      return {
        mx,
        my,
        boost,
        dash: Boolean(pd),
        dashAimActive: Boolean(pd?.aimActive),
        dashAimAngle: pd?.aimAngle ?? 0,
        seq: ++inputSeqRef.current
      };
    };

    const drawArena = (
      arena: ArenaDims,
      pads: BoostPadDef[],
      padCooldowns: number[],
      infBoost: boolean,
      nowSec: number
    ) => {
      const W = arena.width;
      const H = arena.height;
      const R = arena.cornerRadius;
      const cy = H * 0.5;
      const gTop = cy - arena.goalHalfHeight;
      const gBot = cy + arena.goalHalfHeight;
      const gDepth = arena.goalDepth;

      // Stadium outer ambient glow around pitch
      ctx.save();
      traceRoundedArenaPath(ctx, W, H, R);
      ctx.fillStyle = '#07121E';
      ctx.fill();

      // Clip interior pitch turf markings
      ctx.clip();

      // Alternating cyber-turf stripes
      const stripeCount = 14;
      const sw = W / stripeCount;
      for (let i = 0; i < stripeCount; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#071321' : '#0A1A2B';
        ctx.fillRect(i * sw, 0, sw + 1, H);
      }

      // Team side ambient light wash
      const cyanWash = ctx.createRadialGradient(0, cy, 40, 0, cy, W * 0.44);
      cyanWash.addColorStop(0, 'rgba(34, 211, 238, 0.16)');
      cyanWash.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = cyanWash;
      ctx.fillRect(0, 0, W * 0.52, H);

      const violetWash = ctx.createRadialGradient(W, cy, 40, W, cy, W * 0.44);
      violetWash.addColorStop(0, 'rgba(168, 85, 247, 0.16)');
      violetWash.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = violetWash;
      ctx.fillRect(W * 0.48, 0, W * 0.52, H);

      // Subtle tactical dot grid near pitch center
      ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
      const gridStep = 64;
      for (let x = gridStep; x < W; x += gridStep) {
        for (let y = gridStep; y < H; y += gridStep) {
          ctx.fillRect(x - 1, y - 1, 2, 2);
        }
      }

      // Pitch markings (half line, center circle + animated pulse ring, goal boxes)
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.18)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(W * 0.5, 0);
      ctx.lineTo(W * 0.5, H);
      ctx.stroke();

      // Half-field tinted center glow
      ctx.beginPath();
      ctx.arc(W * 0.5, cy, 118, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(244, 247, 254, 0.2)';
      ctx.lineWidth = 3;
      ctx.stroke();

      const pulseR = 28 + Math.sin(nowSec * 3.1) * 4;
      ctx.beginPath();
      ctx.arc(W * 0.5, cy, pulseR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.26)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(W * 0.5, cy, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(244, 247, 254, 0.35)';
      ctx.fill();

      // Left penalty box (Cyan)
      const boxW = 195;
      const boxH = arena.goalHalfHeight * 2.1;
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-4, cy - boxH * 0.5, boxW, boxH);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.beginPath();
      ctx.moveTo(3, gTop);
      ctx.lineTo(3, gBot);
      ctx.stroke();

      // Right penalty box (Violet)
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.28)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(W - boxW + 4, cy - boxH * 0.5, boxW, boxH);
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.55)';
      ctx.beginPath();
      ctx.moveTo(W - 3, gTop);
      ctx.lineTo(W - 3, gBot);
      ctx.stroke();

      // Corner chevrons to cue rounded banking shots
      const corners = [
        [R, R, Math.PI, Math.PI * 1.5],
        [W - R, R, Math.PI * 1.5, Math.PI * 2],
        [W - R, H - R, 0, Math.PI * 0.5],
        [R, H - R, Math.PI * 0.5, Math.PI]
      ];
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
      ctx.lineWidth = 2;
      for (const [cx0, cy0, a0, a1] of corners) {
        ctx.beginPath();
        ctx.arc(cx0, cy0, R - 18, a0, a1);
        ctx.stroke();
      }

      ctx.restore();

      // Draw shimmering goal-line laser curtains!
      const laserPulse = 0.45 + Math.sin(nowSec * 7.5) * 0.25;
      ctx.save();
      ctx.strokeStyle = `rgba(34, 211, 238, ${laserPulse})`;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(0, gTop + 6);
      ctx.lineTo(0, gBot - 6);
      ctx.stroke();

      ctx.strokeStyle = `rgba(168, 85, 247, ${laserPulse})`;
      ctx.beginPath();
      ctx.moveTo(W, gTop + 6);
      ctx.lineTo(W, gBot - 6);
      ctx.stroke();
      ctx.restore();

      // Draw recessed Goal Pockets + deformable energy net mesh!
      const drawGoalPocket = (isLeft: boolean) => {
        const netCol = isLeft ? TEAM_CYAN : TEAM_VIOLET;
        const bow = isLeft ? -netImpulseRef.current.left * 18 : netImpulseRef.current.right * 18;
        const x0 = isLeft ? 0 : W;
        const x1 = isLeft ? -gDepth : W + gDepth;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x0, gTop);
        ctx.lineTo(x1, gTop);
        ctx.quadraticCurveTo(x1 + bow, cy, x1, gBot);
        ctx.lineTo(x0, gBot);
        ctx.closePath();

        ctx.fillStyle = isLeft ? 'rgba(8, 145, 178, 0.22)' : 'rgba(126, 34, 206, 0.22)';
        ctx.fill();
        ctx.clip();

        // Net diamond grid lines
        ctx.strokeStyle = isLeft ? 'rgba(34, 211, 238, 0.34)' : 'rgba(168, 85, 247, 0.34)';
        ctx.lineWidth = 1.4;
        const step = 18;
        const minX = Math.min(x0, x1) - 24;
        const maxX = Math.max(x0, x1) + 24;
        for (let nx = minX; nx <= maxX + (gBot - gTop); nx += step) {
          ctx.beginPath();
          ctx.moveTo(nx, gTop - 6);
          ctx.lineTo(nx - (gBot - gTop) * 0.65, gBot + 6);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(nx, gTop - 6);
          ctx.lineTo(nx + (gBot - gTop) * 0.65, gBot + 6);
          ctx.stroke();
        }
        ctx.restore();

        // Outer goal frame rail (layered alpha glow, zero shadowBlur)
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x0, gTop);
        ctx.lineTo(x1, gTop);
        ctx.quadraticCurveTo(x1 + bow, cy, x1, gBot);
        ctx.lineTo(x0, gBot);
        ctx.strokeStyle = netCol;
        ctx.globalAlpha = 0.24;
        ctx.lineWidth = 13;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.restore();
      };

      drawGoalPocket(true);
      drawGoalPocket(false);

      // Luminous rounded outer energy rails (split color Cyan left -> Violet right)
      ctx.save();
      const borderGrad = ctx.createLinearGradient(0, 0, W, 0);
      borderGrad.addColorStop(0, TEAM_CYAN);
      borderGrad.addColorStop(0.45, '#38BDF8');
      borderGrad.addColorStop(0.5, '#E2E8F0');
      borderGrad.addColorStop(0.55, '#C084FC');
      borderGrad.addColorStop(1, TEAM_VIOLET);

      // Draw top/bottom + rounded sides leaving goal mouths open cleanly!
      ctx.strokeStyle = borderGrad;
      ctx.lineCap = 'round';

      const traceOuterRails = () => {
        ctx.beginPath();
        ctx.moveTo(0, gTop);
        ctx.lineTo(0, R);
        ctx.arcTo(0, 0, R, 0, R);
        ctx.lineTo(W - R, 0);
        ctx.arcTo(W, 0, W, R, R);
        ctx.lineTo(W, gTop);
        ctx.moveTo(0, gBot);
        ctx.lineTo(0, H - R);
        ctx.arcTo(0, H, R, H, R);
        ctx.lineTo(W - R, H);
        ctx.arcTo(W, H, W, H - R, R);
        ctx.lineTo(W, gBot);
      };

      // Outer soft glow pass + crisp inner rail pass (no shadowBlur!)
      traceOuterRails();
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 14;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.restore();

      // Metallic luminous Goalposts (4 corner circles matching exact physics radius)
      const posts: [number, number, string][] = [
        [0, gTop, TEAM_CYAN],
        [0, gBot, TEAM_CYAN],
        [W, gTop, TEAM_VIOLET],
        [W, gBot, TEAM_VIOLET]
      ];
      for (const [px, py, col] of posts) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, arena.postRadius + 6, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.26;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(px, py, arena.postRadius + 1.5, 0, Math.PI * 2);
        ctx.fillStyle = '#E2E8F0';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, py, arena.postRadius * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.restore();
      }

      // 6 Glowing Boost Pads
      for (const pad of pads) {
        const cd = infBoost ? 0 : padCooldowns[pad.id] ?? 0;
        const ready = cd <= 0;
        const padCol = pad.isCorner ? '#FBBF24' : '#38BDF8';
        const pulse = 0.72 + Math.sin(nowSec * 4.5 + pad.id) * 0.28;

        ctx.save();
        // Socket ring
        ctx.beginPath();
        ctx.arc(pad.x, pad.y, pad.radius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(4, 9, 18, 0.86)';
        ctx.fill();
        ctx.strokeStyle = ready ? `${padCol}BB` : 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        if (!ready) {
          // Radial recharge arc
          const pct = 1 - Math.min(1, cd / pad.respawnTime);
          ctx.beginPath();
          ctx.arc(pad.x, pad.y, pad.radius - 3, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
          ctx.strokeStyle = `${padCol}99`;
          ctx.lineWidth = 3.5;
          ctx.stroke();
        } else {
          // Outer halo ring
          ctx.beginPath();
          ctx.arc(pad.x, pad.y, pad.radius * (1.1 + pulse * 0.16), 0, Math.PI * 2);
          ctx.strokeStyle = pad.isCorner
            ? `rgba(251, 191, 36, ${0.22 * pulse})`
            : `rgba(56, 189, 248, ${0.22 * pulse})`;
          ctx.lineWidth = 2;
          ctx.stroke();

          // Glowing energy diamond core (layered alpha halo, zero shadowBlur)
          const coreR = pad.radius * (0.48 + pulse * 0.08);
          ctx.translate(pad.x, pad.y);
          ctx.rotate(Math.PI / 4 + nowSec * (pad.isCorner ? 0.9 : -0.7));
          ctx.fillStyle = padCol;
          ctx.globalAlpha = infBoost ? 0.34 : 0.24;
          ctx.fillRect(-coreR * 1.12, -coreR * 1.12, coreR * 2.24, coreR * 2.24);
          ctx.globalAlpha = 1;
          ctx.fillStyle = pad.isCorner ? '#FDE047' : '#7DD3FC';
          ctx.fillRect(-coreR * 0.72, -coreR * 0.72, coreR * 1.44, coreR * 1.44);
        }
        ctx.restore();
      }
    };

    const drawCar = (
      car: InterpolatedView['cars'][number],
      isSelf: boolean,
      infBoost: boolean,
      nowSec: number
    ) => {
      const teamCol = car.team === 'A' ? TEAM_CYAN : TEAM_VIOLET;
      const teamDark = car.team === 'A' ? '#0C4A6E' : '#4C1D95';
      const isDashing = car.dashTimer > 0;

      // Spawn neon afterimage ghost during Power-Dash or high-speed Turbo Boost
      if ((isDashing || car.boosting) && Math.random() < (isDashing ? 0.65 : 0.28)) {
        if (ghostsRef.current.length > 60) ghostsRef.current.shift();
        ghostsRef.current.push({
          x: car.x,
          y: car.y,
          angle: car.angle,
          color: isDashing ? '#FDE047' : teamCol,
          life: isDashing ? 0.24 : 0.16,
          maxLife: isDashing ? 0.24 : 0.16
        });
      }

      ctx.save();
      ctx.translate(car.x, car.y);

      // Real-time pitch floor light reflection pool under boosting/dashing car!
      if (car.boosting || isDashing) {
        const floorGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, isDashing ? 74 : 58);
        floorGlow.addColorStop(0, isDashing ? 'rgba(253, 224, 71, 0.26)' : car.team === 'A' ? 'rgba(34, 211, 238, 0.22)' : 'rgba(168, 85, 247, 0.22)');
        floorGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = floorGlow;
        ctx.beginPath();
        ctx.arc(0, 0, isDashing ? 74 : 58, 0, Math.PI * 2);
        ctx.fill();
      }

      // Diegetic local player boost + dash ring around car so eyes stay on pitch!
      if (isSelf) {
        const ringR = 31;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.lineWidth = 3;
        ctx.stroke();

        const boostRatio = infBoost ? 1 : Math.max(0, Math.min(1, car.boost / 100));
        ctx.beginPath();
        ctx.arc(0, 0, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + boostRatio * Math.PI * 2);
        ctx.strokeStyle = infBoost ? '#FDE047' : boostRatio > 0.25 ? '#22D3EE' : '#F43F5E';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // Soft contact shadow
      ctx.save();
      ctx.translate(0, 5);
      ctx.rotate(car.angle);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.roundRect(-24, -18, 48, 36, 13);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.rotate(car.angle);

      // Turbo boost twin exhaust flames!
      if (car.boosting || isDashing) {
        const flameLen = isDashing
          ? 28 + Math.random() * 14
          : 18 + Math.random() * 12;
        [-8, 8].forEach((ty) => {
          const grad = ctx.createLinearGradient(-22, ty, -22 - flameLen, ty);
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.3, isDashing || infBoost ? '#FDE047' : '#FB923C');
          grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(-21, ty - 5);
          ctx.lineTo(-22 - flameLen, ty);
          ctx.lineTo(-21, ty + 5);
          ctx.closePath();
          ctx.fill();
        });
      }

      // Wheels
      ctx.fillStyle = '#0F172A';
      const wheels = [
        [-15, -19, 12, 5.5],
        [-15, 13.5, 12, 5.5],
        [5, -19, 11, 5.5],
        [5, 13.5, 11, 5.5]
      ];
      for (const [wx, wy, ww, wh] of wheels) {
        ctx.beginPath();
        ctx.roundRect(wx, wy, ww, wh, 2.5);
        ctx.fill();
      }

      // Main armored cyber bumper chassis (layered alpha glow, zero shadowBlur)
      const rimCol = isDashing ? '#FDE047' : teamCol;
      ctx.strokeStyle = rimCol;
      ctx.globalAlpha = isDashing ? 0.34 : car.boosting ? 0.24 : 0.16;
      ctx.lineWidth = isDashing ? 10 : 7;
      ctx.beginPath();
      ctx.roundRect(-22, -16.5, 45, 33, 12);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = teamDark;
      ctx.strokeStyle = rimCol;
      ctx.lineWidth = isDashing ? 3.2 : 2.3;
      ctx.beginPath();
      ctx.roundRect(-22, -16.5, 45, 33, 12);
      ctx.fill();
      ctx.stroke();

      // Center racing stripe (tinted with player personal color for teammate identity!)
      ctx.fillStyle = car.isBot ? teamCol : car.color;
      ctx.beginPath();
      ctx.roundRect(-18, -5, 35, 10, 4);
      ctx.fill();

      // Cockpit glass canopy
      const canopy = ctx.createLinearGradient(-4, -9, 10, 9);
      canopy.addColorStop(0, '#0F172A');
      canopy.addColorStop(0.5, '#1E293B');
      canopy.addColorStop(1, '#334155');
      ctx.fillStyle = canopy;
      ctx.beginPath();
      ctx.roundRect(-9, -10.5, 22, 21, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Curved Front Kinetic Bumper Plate
      ctx.strokeStyle = isDashing ? '#FFFFFF' : '#F4F7FE';
      ctx.lineWidth = isDashing ? 4.5 : 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(13, 0, 14, -Math.PI * 0.36, Math.PI * 0.36);
      ctx.stroke();

      // Goalie chevron emblem on back of chassis
      if (car.role === 'goalie') {
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-17, -6);
        ctx.lineTo(-12, 0);
        ctx.lineTo(-17, 6);
        ctx.stroke();
      }

      ctx.restore();

      // Compact floating nameplate pill above car
      const labelY = -36;
      const tag = isSelf ? 'YOU' : car.name.slice(0, 9);
      ctx.font = '700 10.5px "JetBrains Mono", ui-monospace, monospace';
      const tw = ctx.measureText(tag).width;
      const pw = tw + 12;
      ctx.fillStyle = isSelf ? 'rgba(6, 12, 23, 0.92)' : 'rgba(6, 12, 23, 0.68)';
      ctx.beginPath();
      ctx.roundRect(-pw * 0.5, labelY - 9, pw, 16, 8);
      ctx.fill();
      ctx.strokeStyle = isSelf ? '#FDE047' : `${teamCol}66`;
      ctx.lineWidth = isSelf ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = isSelf ? '#FDE68A' : '#E2E8F0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, 0, labelY - 0.5);

      // Tiny dash-ready sparkle dot on local car nose
      if (isSelf && car.dashCooldown <= 0) {
        const p = 0.6 + Math.sin(nowSec * 9) * 0.4;
        ctx.fillStyle = `rgba(253, 224, 71, ${p})`;
        ctx.beginPath();
        ctx.arc(0, labelY - 13, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    const drawBall = (ball: InterpolatedView['balls'][number], dt: number, nowSec: number) => {
      const spd = Math.hypot(ball.vx, ball.vy);
      const isSuper = spd >= SUPERSONIC_BALL_SPEED;
      const teamCol =
        ball.lastTeam === 'A' ? TEAM_CYAN : ball.lastTeam === 'B' ? TEAM_VIOLET : ball.accent;

      // Update comet trail buffer
      let trail = ballTrailsRef.current.get(ball.id);
      if (!trail) {
        trail = [];
        ballTrailsRef.current.set(ball.id, trail);
      }
      trail.push({ x: ball.x, y: ball.y, speed: spd });
      if (trail.length > (isSuper ? 24 : 13)) {
        trail.splice(0, trail.length - (isSuper ? 24 : 13));
      }

      // Draw comet ribbon behind moving ball
      if (trail.length > 2 && spd > 180) {
        for (let i = 1; i < trail.length; i++) {
          const p0 = trail[i - 1];
          const p1 = trail[i];
          if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 220) continue; // teleport guard
          const t = i / trail.length;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = isSuper
            ? i > trail.length - 5
              ? `rgba(254, 249, 195, ${t * 0.85})`
              : `${teamCol}${Math.round(t * 175).toString(16).padStart(2, '0')}`
            : `${teamCol}${Math.round(t * 95).toString(16).padStart(2, '0')}`;
          ctx.lineWidth = ball.radius * (isSuper ? 1.55 : 0.95) * t;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
      }

      // Spawn supersonic ember sparks (strictly capped)
      if (isSuper && particlesRef.current.length < 260 && Math.random() < 36 * dt) {
        particlesRef.current.push({
          x: ball.x + (Math.random() - 0.5) * ball.radius,
          y: ball.y + (Math.random() - 0.5) * ball.radius,
          vx: -ball.vx * 0.14 + (Math.random() - 0.5) * 90,
          vy: -ball.vy * 0.14 + (Math.random() - 0.5) * 90,
          life: 0.25,
          maxLife: 0.25,
          size: 3.2,
          color: Math.random() < 0.4 ? '#FDE047' : teamCol,
          drag: 3
        });
      }

      ctx.save();
      ctx.translate(ball.x, ball.y);

      // Real-time pitch floor light pool under ball (intense when supersonic!)
      const ballLightR = ball.radius * (isSuper ? 3.8 : 2.4);
      const ballFloor = ctx.createRadialGradient(0, 0, ball.radius * 0.2, 0, 0, ballLightR);
      ballFloor.addColorStop(
        0,
        isSuper
          ? 'rgba(253, 224, 71, 0.34)'
          : ball.lastTeam === 'A'
            ? 'rgba(34, 211, 238, 0.2)'
            : ball.lastTeam === 'B'
              ? 'rgba(168, 85, 247, 0.2)'
              : 'rgba(244, 247, 254, 0.14)'
      );
      ballFloor.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ballFloor;
      ctx.beginPath();
      ctx.arc(0, 0, ballLightR, 0, Math.PI * 2);
      ctx.fill();

      // Soft contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, ball.radius * 0.28, ball.radius * 0.95, ball.radius * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();

      // Magnus spin aura arcs when spinning fast!
      if (Math.abs(ball.spin) > 2.2) {
        const spinAlpha = Math.min(0.65, (Math.abs(ball.spin) - 1.5) / 10);
        const dir = ball.spin > 0 ? 1 : -1;
        ctx.save();
        ctx.rotate(nowSec * 6 * dir);
        ctx.strokeStyle = `rgba(253, 224, 71, ${spinAlpha})`;
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        for (let k = 0; k < 2; k++) {
          ctx.beginPath();
          ctx.arc(0, 0, ball.radius + 7, k * Math.PI, k * Math.PI + 1.15);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Outer supersonic glow (layered alpha halo, zero shadowBlur)
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius + (isSuper ? 10 : 5), 0, Math.PI * 2);
      ctx.fillStyle = isSuper ? '#FDE047' : teamCol;
      ctx.globalAlpha = isSuper ? 0.28 : 0.18;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Sphere metallic base gradient
      const bg = ctx.createRadialGradient(-ball.radius * 0.3, -ball.radius * 0.3, 2, 0, 0, ball.radius);
      bg.addColorStop(0, '#FFFFFF');
      bg.addColorStop(0.45, '#CBD5E1');
      bg.addColorStop(1, '#1E293B');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius, 0, Math.PI * 2);
      ctx.fill();

      // Rotating geometric cyber-pentagon seams showing real spin!
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius - 1, 0, Math.PI * 2);
      ctx.clip();
      ctx.rotate(ball.angle);

      ctx.fillStyle = isSuper ? '#F59E0B' : teamCol;
      const hexR = ball.radius * 0.44;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const hx = Math.cos(a) * hexR;
        const hy = Math.sin(a) * hexR;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * hexR, Math.sin(a) * hexR);
        ctx.lineTo(Math.cos(a) * ball.radius * 1.15, Math.sin(a) * ball.radius * 1.15);
        ctx.stroke();
      }
      ctx.restore();

      // Luminous rim ring
      ctx.strokeStyle = isSuper ? '#FEF08A' : teamCol;
      ctx.lineWidth = isSuper ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius - 0.5, 0, Math.PI * 2);
      ctx.stroke();

      // Specular glass highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.beginPath();
      ctx.ellipse(-ball.radius * 0.32, -ball.radius * 0.32, ball.radius * 0.28, ball.radius * 0.16, -0.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const frame = (nowMs: number) => {
      rafId = requestAnimationFrame(frame);
      const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastTime) / 1000));
      lastTime = nowMs;
      const nowSec = nowMs / 1000;

      const { isHost, selfId } = roomMetaRef.current;
      const localInput = sampleLocalInput();

      // Host runs authoritative 60Hz fixed simulation (+ 30Hz snapshot broadcast)
      let view: InterpolatedView | null = null;

      if (isHost && simRef.current) {
        const sim = simRef.current;
        sim.setInput(selfId, localInput);

        if (hitStopRef.current > 0) {
          hitStopRef.current = Math.max(0, hitStopRef.current - rawDt);
        } else {
          accumulator += rawDt;
          let stepped = 0;
          while (accumulator >= SIM_DT && stepped < 4) {
            sim.step();
            accumulator -= SIM_DT;
            stepped++;
            if (sim.tick % SNAPSHOT_EVERY_TICKS === 0) {
              const snap = sim.buildSnapshot(true);
              prevSnapRef.current = currSnapRef.current ?? snap;
              currSnapRef.current = snap;
              currSnapRecvAtRef.current = nowMs;
              if (snap.ev.length > 0) {
                for (const ev of snap.ev) {
                  if (ev.seq > lastProcessedEventSeqRef.current) {
                    lastProcessedEventSeqRef.current = ev.seq;
                    handleVisualEvent(ev);
                  }
                }
              }
              window.lanforge?.lan?.sendGamePacket?.(snap);
            }
          }
        }

        const curr = currSnapRef.current ?? sim.buildSnapshot(false);
        const alpha = sim.tick % SNAPSHOT_EVERY_TICKS === 0 ? 1 : 0.5;
        view = interpolateSnapshots(prevSnapRef.current, curr, alpha);
      } else {
        // Client sends compact input packet on change / dash / 45ms heartbeat
        const sig = `${localInput.mx.toFixed(1)}:${localInput.my.toFixed(1)}:${localInput.boost ? 1 : 0}`;
        if (
          localInput.dash ||
          sig !== lastSentInputSigRef.current ||
          nowMs - lastSentInputAtRef.current > 45
        ) {
          lastSentInputSigRef.current = sig;
          lastSentInputAtRef.current = nowMs;
          const pkt: ClientInputPacket = {
            t: 'soccer:in',
            id: selfId,
            mx: Number(localInput.mx.toFixed(2)),
            my: Number(localInput.my.toFixed(2)),
            b: localInput.boost ? 1 : 0,
            d: localInput.dash ? 1 : 0,
            da: localInput.dashAimActive ? Number(localInput.dashAimAngle.toFixed(3)) : undefined,
            s: localInput.seq
          };
          window.lanforge?.lan?.sendGamePacket?.(pkt);
        }

        const curr = currSnapRef.current;
        if (curr) {
          // Smooth 30Hz snapshot interpolation (~33ms step window)
          const elapsed = nowMs - currSnapRecvAtRef.current;
          const alpha = elapsed / 34;
          view = interpolateSnapshots(prevSnapRef.current, curr, alpha);
        }
      }

      // Update continuous turbo boost audio voice for local car
      const myCar = view?.cars.find((c) => c.id === selfId);
      if (myCar) {
        localPlayerPosRef.current = { x: myCar.x, y: myCar.y };
      }
      const boostNow = Boolean(view?.snap.ph === 'playing' && myCar?.boosting);
      if (boostNow !== boostSoundActiveRef.current || boostNow) {
        boostSoundActiveRef.current = boostNow;
        audioRef.current?.setBoosting(boostNow, (myCar?.boost ?? 0) / 100);
      }

      // Clear full canvas with deep arena bowl background
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bowlBg = ctx.createRadialGradient(width * 0.5, height * 0.5, Math.min(width, height) * 0.15, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
      bowlBg.addColorStop(0, '#091526');
      bowlBg.addColorStop(1, '#030710');
      ctx.fillStyle = bowlBg;
      ctx.fillRect(0, 0, width, height);

      // Subtle stadium floodlight cones from four corners
      const drawFlood = (fx: number, fy: number, tx: number, ty: number, col: string) => {
        const g = ctx.createLinearGradient(fx, fy, tx, ty);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      };
      drawFlood(0, 0, width * 0.35, height * 0.45, 'rgba(34,211,238,0.06)');
      drawFlood(width, 0, width * 0.65, height * 0.45, 'rgba(168,85,247,0.06)');

      if (!view) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = '700 14px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('SYNCHRONIZING STADIUM WITH HOST...', width * 0.5, height * 0.5);
        return;
      }

      const arena = buildArenaFromSnap(view.snap);
      const key = `${arena.width}x${arena.height}`;
      if (key !== padsArenaKey) {
        padsArenaKey = key;
        padsCache = createBoostPads(arena);
        crowdCache = buildCrowdLights(arena);
      }

      // Final-10s clutch tension heartbeat tick!
      if (view.snap.ph === 'playing' && view.snap.ot === 0 && view.snap.tm <= 10 && view.snap.tm > 0) {
        const secInt = Math.ceil(view.snap.tm);
        if (secInt < lastTensionSecRef.current) {
          lastTensionSecRef.current = secInt;
          audioRef.current?.playTensionTick();
        }
      } else if (view.snap.tm > 11) {
        lastTensionSecRef.current = 99;
      }

      // Victory stadium fireworks!
      if (view.snap.ph === 'finished') {
        fireworkCooldownRef.current -= rawDt;
        if (fireworkCooldownRef.current <= 0) {
          fireworkCooldownRef.current = 0.42 + Math.random() * 0.38;
          const fx = arena.width * (0.15 + Math.random() * 0.7);
          const fy = arena.height * (0.15 + Math.random() * 0.7);
          const winCol = view.snap.wn === 0 ? TEAM_CYAN : view.snap.wn === 1 ? TEAM_VIOLET : '#FBBF24';
          spawnBurst(fx, fy, 28, winCol, 90, 380, 5.5, 1.1);
          spawnBurst(fx, fy, 16, '#FDE047', 70, 300, 4.2, 0.9);
          ringsRef.current.push({
            x: fx,
            y: fy,
            r: 8,
            maxR: 135,
            life: 0.65,
            maxLife: 0.65,
            color: winCol,
            lineWidth: 2.5
          });
        }
      }

      // Compute responsive letterbox transform + Dynamic Cinema Ball-Cam & Penalty-Box Tension Zoom!
      const padX = arena.goalDepth + 34;
      const padY = 40;
      const baseScale = Math.min(width / (arena.width + padX * 2), height / (arena.height + padY * 2));
      let targetFocusX = arena.width * 0.5;
      let targetFocusY = arena.height * 0.5;
      let targetZoom = 1.0;

      if (view.snap.ph === 'goal' && view.snap.gb) {
        const progress = 1 - view.snap.gb.tr / Math.max(0.01, view.snap.gb.mt);
        const arc = Math.sin(Math.min(1, progress) * Math.PI);
        targetZoom = 1 + arc * 0.14;
        targetFocusX = arena.width * 0.5 + (view.snap.gb.x - arena.width * 0.5) * (0.34 * arc);
        targetFocusY = arena.height * 0.5 + (view.snap.gb.y - arena.height * 0.5) * (0.3 * arc);
      } else if (view.snap.ph === 'playing' && view.balls.length > 0) {
        // Subtle live broadcast ball tracking + goalmouth tension zoom!
        const b = view.balls[0];
        targetFocusX = arena.width * 0.5 + (b.x - arena.width * 0.5) * 0.065;
        targetFocusY = arena.height * 0.5 + (b.y - arena.height * 0.5) * 0.055;
        const nearGoal = b.x < arena.width * 0.2 || b.x > arena.width * 0.8;
        const ballSpd = Math.hypot(b.vx, b.vy);
        targetZoom = nearGoal ? 1.038 : ballSpd > SUPERSONIC_BALL_SPEED ? 1.022 : 1.0;
      }

      const cs = camSmoothRef.current;
      if (!cs.init) {
        cs.x = targetFocusX;
        cs.y = targetFocusY;
        cs.zoom = targetZoom;
        cs.init = true;
      } else {
        const smooth = 1 - Math.exp(-5.5 * rawDt);
        cs.x += (targetFocusX - cs.x) * smooth;
        cs.y += (targetFocusY - cs.y) * smooth;
        cs.zoom += (targetZoom - cs.zoom) * smooth;
      }
      const scale = baseScale * cs.zoom;
      const focusX = cs.x;
      const focusY = cs.y;

      // Damped camera shake spring
      const sh = shakeRef.current;
      if (sh.mag > 0.2) {
        sh.x = (Math.random() - 0.5) * sh.mag * 1.8;
        sh.y = (Math.random() - 0.5) * sh.mag * 1.8;
        sh.mag *= Math.exp(-9.5 * rawDt);
      } else {
        sh.mag = 0;
        sh.x = 0;
        sh.y = 0;
      }

      // Decay goal net ripple
      netImpulseRef.current.left *= Math.exp(-2.8 * rawDt);
      netImpulseRef.current.right *= Math.exp(-2.8 * rawDt);

      const ox = width * 0.5 - focusX * scale + sh.x;
      const oy = height * 0.5 - focusY * scale + sh.y;
      cameraTransformRef.current = { scale, ox, oy, W: arena.width, H: arena.height };

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      // Animated Stadium Crowd Perimeter Lights (fast rect batch, zero arc overhead)
      const isGoalCeleb = view.snap.ph === 'goal' && view.snap.gb;
      const celebColor = isGoalCeleb ? (view.snap.gb!.tm === 0 ? TEAM_CYAN : TEAM_VIOLET) : null;
      for (const cl of crowdCache) {
        const wave = isGoalCeleb
          ? 0.45 + 0.55 * Math.sin(nowSec * 16 - cl.x * 0.015 + cl.phase)
          : view.snap.ot === 1
            ? 0.35 + 0.45 * Math.sin(nowSec * 5 + cl.phase)
            : 0.16 + 0.22 * Math.sin(nowSec * 2.2 + cl.phase);
        ctx.fillStyle = celebColor ?? (view.snap.ot === 1 ? '#FBBF24' : cl.baseCol);
        ctx.globalAlpha = Math.max(0.06, Math.min(0.92, wave));
        const r = cl.tier === 0 ? 3.2 : 2.3;
        ctx.fillRect(cl.x - r, cl.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;

      drawArena(arena, padsCache, view.snap.pd, view.snap.ib === 1, nowSec);

      // Sweeping Volumetric Corner Floodlight Beams (converge onto goal during celebrations!)
      const drawSpotlight = (sx: number, sy: number, tx: number, ty: number, col: string, alpha: number) => {
        ctx.save();
        const ang = Math.atan2(ty - sy, tx - sx);
        const dist = Math.hypot(tx - sx, ty - sy);
        const spread = isGoalCeleb ? 0.16 : 0.22;
        const grad = ctx.createLinearGradient(sx, sy, tx, ty);
        grad.addColorStop(0, col);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = alpha;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(ang - spread) * dist, sy + Math.sin(ang - spread) * dist);
        ctx.lineTo(sx + Math.cos(ang + spread) * dist, sy + Math.sin(ang + spread) * dist);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      const spotTargetX = isGoalCeleb ? view.snap.gb!.x : arena.width * 0.5 + Math.sin(nowSec * 0.6) * 260;
      const spotTargetY = isGoalCeleb ? view.snap.gb!.y : arena.height * 0.5 + Math.cos(nowSec * 0.5) * 140;
      const spotAlpha = isGoalCeleb ? 0.18 : 0.055;
      drawSpotlight(-60, -60, spotTargetX, spotTargetY, celebColor ?? TEAM_CYAN, spotAlpha);
      drawSpotlight(arena.width + 60, -60, spotTargetX, spotTargetY, celebColor ?? TEAM_VIOLET, spotAlpha);
      drawSpotlight(-60, arena.height + 60, spotTargetX, spotTargetY, celebColor ?? TEAM_CYAN, spotAlpha * 0.8);
      drawSpotlight(arena.width + 60, arena.height + 60, spotTargetX, spotTargetY, celebColor ?? TEAM_VIOLET, spotAlpha * 0.8);

      // Update & draw car neon ghost afterimages
      for (let i = ghostsRef.current.length - 1; i >= 0; i--) {
        const g = ghostsRef.current[i];
        g.life -= rawDt;
        if (g.life <= 0) {
          ghostsRef.current.splice(i, 1);
          continue;
        }
        const a = (g.life / g.maxLife) * 0.36;
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(g.angle);
        ctx.globalAlpha = a;
        ctx.strokeStyle = g.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-22, -16.5, 45, 33, 12);
        ctx.stroke();
        ctx.restore();
      }

      // Update & draw shockwave rings
      for (let i = ringsRef.current.length - 1; i >= 0; i--) {
        const r = ringsRef.current[i];
        r.life -= rawDt;
        if (r.life <= 0) {
          ringsRef.current.splice(i, 1);
          continue;
        }
        const t = 1 - r.life / r.maxLife;
        const eased = 1 - Math.pow(1 - t, 3);
        const rad = r.r + (r.maxR - r.r) * eased;
        ctx.save();
        ctx.beginPath();
        ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
        ctx.strokeStyle = r.color;
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.lineWidth = r.lineWidth * (1 - t * 0.55);
        ctx.stroke();
        ctx.restore();
      }

      // Draw balls (trail underneath cars, sphere layered nicely)
      for (const ball of view.balls) {
        drawBall(ball, rawDt, nowSec);
      }

      // Draw cars
      for (const car of view.cars) {
        drawCar(car, car.id === selfId, view.snap.ib === 1, nowSec);
      }

      // Update & draw particles
      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const p = particlesRef.current[i];
        p.life -= rawDt;
        if (p.life <= 0) {
          particlesRef.current.splice(i, 1);
          continue;
        }
        p.x += p.vx * rawDt;
        p.y += p.vy * rawDt;
        const d = Math.exp(-p.drag * rawDt);
        p.vx *= d;
        p.vy *= d;
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.45 + alpha * 0.55), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating callouts ("EPIC SAVE!")
      for (let i = calloutsRef.current.length - 1; i >= 0; i--) {
        const c = calloutsRef.current[i];
        c.life -= rawDt;
        if (c.life <= 0) {
          calloutsRef.current.splice(i, 1);
          continue;
        }
        c.y -= 28 * rawDt;
        const alpha = Math.min(1, (c.life / c.maxLife) * 1.6);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '900 18px "Outfit", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(2, 6, 14, 0.88)';
        ctx.strokeText(c.text, c.x, c.y);
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, c.x, c.y);
        ctx.restore();
      }

      ctx.restore();

      // Screen impact flash vignette + Chromatic Edge Split + Anime Radial Speed Lines!
      if (flashAlphaRef.current.alpha > 0.005) {
        ctx.save();
        ctx.globalAlpha = flashAlphaRef.current.alpha;
        ctx.fillStyle = flashAlphaRef.current.color;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
        flashAlphaRef.current.alpha *= Math.exp(-4.5 * rawDt);
      }

      if (chromaRef.current > 0.02) {
        ctx.save();
        const c = chromaRef.current;
        const edgeW = 14 + c * 22;
        const leftG = ctx.createLinearGradient(0, 0, edgeW, 0);
        leftG.addColorStop(0, `rgba(34, 211, 238, ${c * 0.42})`);
        leftG.addColorStop(1, 'rgba(34, 211, 238, 0)');
        ctx.fillStyle = leftG;
        ctx.fillRect(0, 0, edgeW, height);

        const rightG = ctx.createLinearGradient(width, 0, width - edgeW, 0);
        rightG.addColorStop(0, `rgba(168, 85, 247, ${c * 0.42})`);
        rightG.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = rightG;
        ctx.fillRect(width - edgeW, 0, edgeW, height);
        ctx.restore();
        chromaRef.current *= Math.exp(-5.2 * rawDt);
      }

      if (speedLinesRef.current > 0.03) {
        ctx.save();
        const sl = speedLinesRef.current;
        const cx0 = width * 0.5;
        const cy0 = height * 0.5;
        const maxR = Math.hypot(cx0, cy0);
        ctx.strokeStyle = `rgba(224, 242, 254, ${sl * 0.24})`;
        ctx.lineWidth = 2;
        const rays = 28;
        for (let i = 0; i < rays; i++) {
          const a = (i / rays) * Math.PI * 2 + Math.sin(nowSec * 30 + i) * 0.03;
          const inner = maxR * (0.64 + (i % 3) * 0.07);
          ctx.beginPath();
          ctx.moveTo(cx0 + Math.cos(a) * inner, cy0 + Math.sin(a) * inner);
          ctx.lineTo(cx0 + Math.cos(a) * maxR, cy0 + Math.sin(a) * maxR);
          ctx.stroke();
        }
        ctx.restore();
        speedLinesRef.current *= Math.exp(-5.8 * rawDt);
      }

      // Clear ball comet trails when resetting on kickoff countdown
      if (view.snap.ph === 'countdown' && view.snap.cd > 2.6) {
        ballTrailsRef.current.clear();
      }

      // Throttled React HUD sync (~12Hz)
      if (nowMs - lastHudUpdate > 80) {
        lastHudUpdate = nowMs;
        if (goBannerUntilRef.current > 0 && nowMs >= goBannerUntilRef.current) {
          goBannerUntilRef.current = 0;
          setShowGoBanner(false);
        }
        const s = view.snap;
        setHud({
          phase: s.ph,
          mode: s.md,
          scoreA: s.sc[0],
          scoreB: s.sc[1],
          timer: s.tm,
          isOvertime: s.ot === 1,
          countdown: s.cd,
          infiniteBoost: s.ib === 1,
          myBoost: myCar?.boost ?? 0,
          myDashCooldown: myCar?.dashCooldown ?? 0,
          goalBanner: s.gb,
          winner: s.wn,
          botCount: s.cs.filter((c) => c.bt === 1).length,
          players: s.cs
            .map((c) => {
              const [goals, ownGoals, assists, saves, shots, , topShotKmh] = c.st;
              return {
                id: c.i,
                name: c.n,
                team: (c.tm === 0 ? 'A' : 'B') as 'A' | 'B',
                isBot: c.bt === 1,
                goals,
                ownGoals,
                assists,
                saves,
                shots,
                topShotKmh,
                mvpScore: goals * 100 + assists * 50 + saves * 70 + shots * 15 - ownGoals * 35
              };
            })
            .sort((a, b) => b.mvpScore - a.mvpScore || b.goals - a.goals)
        });
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      audioRef.current?.setBoosting(false);
    };
  }, [handleVisualEvent]);

  const clockUrgent = !hud.isOvertime && hud.phase === 'playing' && hud.timer <= 30 && hud.timer > 0;
  const dashReady = hud.myDashCooldown <= 0.02;
  const countdownDigit = Math.ceil(hud.countdown);
  const mvpId = hud.players[0]?.id ?? '';

  return (
    <div className="nbs-root">
      {/* Top Broadcast Scoreboard Bar */}
      <header className="nbs-hud-top">
        <div className="nbs-hud-left">
          <span className={`nbs-mode-pill ${hud.isOvertime ? 'is-ot' : ''}`}>
            {hud.isOvertime ? 'Golden Goal OT' : hud.mode}
          </span>
          <span className="nbs-net-pill tabular">
            <span className="nbs-net-dot" />
            {room.isHost ? 'HOST · 60HZ' : `LAN · ${selfPing}MS`}
            {hud.botCount > 0 ? ` · ${hud.botCount} AI` : ''}
          </span>
        </div>

        <div className="nbs-scorebug" aria-label="Match scoreboard">
          <div className="nbs-team-box is-cyan">
            <span className="nbs-team-label">CYAN</span>
            <span className="nbs-team-score">{hud.scoreA}</span>
          </div>

          <div className="nbs-clock-box">
            <span
              className={`nbs-clock-value ${
                hud.isOvertime ? 'is-ot' : clockUrgent ? 'is-urgent' : ''
              }`}
            >
              {formatClock(hud.timer, hud.isOvertime)}
            </span>
            <span className="nbs-clock-sub">
              {hud.phase === 'countdown'
                ? 'KICKOFF'
                : hud.phase === 'finished'
                  ? 'FINAL'
                  : hud.isOvertime
                    ? 'NEXT GOAL'
                    : 'LIVE'}
            </span>
          </div>

          <div className="nbs-team-box is-violet">
            <span className="nbs-team-score">{hud.scoreB}</span>
            <span className="nbs-team-label">VIOLET</span>
          </div>
        </div>

        <div className="nbs-hud-right">
          <button
            type="button"
            className={`nbs-icon-btn ${muted ? '' : 'is-active'}`}
            onClick={handleToggleMute}
            title={muted ? 'Unmute SFX (M)' : 'Mute SFX (M)'}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>

          <button
            type="button"
            className={`nbs-icon-btn ${showTeams ? 'is-active' : ''}`}
            onClick={() => {
              setShowTeams((v) => !v);
              setShowHelp(false);
            }}
            title="View or switch player teams"
            aria-label="Toggle teams roster"
          >
            <Users size={14} />
            Teams
          </button>

          <button
            type="button"
            className={`nbs-icon-btn ${showHelp ? 'is-active' : ''}`}
            onClick={() => {
              setShowHelp((v) => !v);
              setShowTeams(false);
            }}
            title="Controls guide (H)"
            aria-label="Toggle controls guide"
          >
            <HelpCircle size={14} />
          </button>

          {room.isHost && (
            <>
              <button
                type="button"
                className="nbs-icon-btn is-warn"
                onClick={handleRematch}
                title="Restart match immediately"
              >
                <RotateCcw size={13} />
                Rematch
              </button>
              <button
                type="button"
                className="nbs-icon-btn"
                onClick={onExitToLobby}
                title="Return all players to lobby"
              >
                <Square size={12} />
                Lobby
              </button>
            </>
          )}

          <button
            type="button"
            className="nbs-icon-btn is-danger"
            onClick={onLeaveRoom}
            title="Leave room"
          >
            <LogOut size={13} />
            Leave
          </button>
        </div>
      </header>

      {/* Main High-FPS Stadium Canvas Stage */}
      <div
        className={`nbs-stage-wrap ${
          hud.phase === 'goal' || hud.phase === 'overtime' || hud.phase === 'finished' ? 'is-cinema' : ''
        }`}
        ref={wrapRef}
      >
        <div className="nbs-letterbox-top" aria-hidden="true" />
        <div className="nbs-letterbox-bot" aria-hidden="true" />

        <canvas
          ref={canvasRef}
          className="nbs-canvas"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
        />

        {/* Live In-Match Teams Drawer */}
        {showTeams && (
          <div className="nbs-teams-popover">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontWeight: 800, color: '#F4F7FE', fontSize: '0.84rem' }}>
                Match Lineup
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: '#8898B6' }}>
                {room.isHost ? 'CLICK PLAYER TO SWAP' : 'HOST CONTROLS TEAMS'}
              </span>
            </div>

            <div className="nbs-teams-cols">
              {(['A', 'B'] as const).map((side) => {
                const members = hud.players.filter((p) => p.team === side);
                const isCyan = side === 'A';
                return (
                  <div key={side} className={`nbs-teams-col ${isCyan ? 'is-cyan' : 'is-violet'}`}>
                    <div className="nbs-teams-col-head" style={{ color: isCyan ? TEAM_CYAN : TEAM_VIOLET }}>
                      <span>{isCyan ? 'CYAN' : 'VIOLET'}</span>
                      <span className="tabular">{members.length}</span>
                    </div>
                    {members.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!room.isHost}
                        className="nbs-team-member-btn"
                        onClick={() => handleSwapPlayerTeam(p.id, p.team)}
                        title={room.isHost ? `Move ${p.name} to ${isCyan ? 'Violet' : 'Cyan'}` : p.name}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.name}
                          {p.isBot ? ' (AI)' : ''}
                        </span>
                        {room.isHost && <ArrowLeftRight size={11} color="#94A3B8" />}
                      </button>
                    ))}
                    {members.length === 0 && (
                      <div style={{ fontSize: '0.7rem', color: '#64748B', padding: '4px 2px' }}>Empty</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Controls Guide Popover */}
        {showHelp && (
          <div className="nbs-help-popover">
            <div style={{ fontWeight: 800, color: '#F4F7FE', fontSize: '0.82rem', marginBottom: 2 }}>
              Neon Bumper Controls
            </div>
            <div className="nbs-help-row">
              <span>Drive / Strafe-Steer</span>
              <span>
                <kbd>WASD</kbd> / <kbd>Arrows</kbd>
              </span>
            </div>
            <div className="nbs-help-row">
              <span>Turbo Boost</span>
              <span>
                <kbd>Shift</kbd> / <kbd>RMB</kbd>
              </span>
            </div>
            <div className="nbs-help-row">
              <span>Power-Dash &amp; Spin</span>
              <span>
                <kbd>Space</kbd> / <kbd>LMB</kbd>
              </span>
            </div>
            <div className="nbs-help-row">
              <span>Mute SFX</span>
              <kbd>M</kbd>
            </div>
            <div style={{ color: '#8898B6', fontSize: '0.7rem', marginTop: 4, lineHeight: 1.35 }}>
              Steer diagonally while dashing to whip a curved Magnus shot around the goalie.
              Left-click aims dashes directly toward your cursor.
            </div>
          </div>
        )}

        {/* Center Ephemeral Overlays */}
        <div className="nbs-center-overlay">
          {hud.phase === 'countdown' && countdownDigit >= 1 && countdownDigit <= 3 && (
            <div key={countdownDigit} className="nbs-countdown-num">
              {countdownDigit}
            </div>
          )}

          {showGoBanner && hud.phase === 'playing' && (
            <div className="nbs-countdown-num is-go">
              GO!
            </div>
          )}

          {hud.phase === 'overtime' && (
            <div className="nbs-goal-banner is-ot">
              <div className="nbs-goal-kicker">TIED AT FULL TIME</div>
              <div className="nbs-goal-title">GOLDEN GOAL OVERTIME</div>
              <div className="nbs-goal-meta">NEXT GOAL WINS THE MATCH</div>
            </div>
          )}

          {hud.phase === 'goal' && hud.goalBanner && (
            <div
              className={`nbs-goal-banner ${
                hud.goalBanner.tm === 0 ? 'is-cyan' : 'is-violet'
              }`}
            >
              <div className="nbs-goal-kicker">
                {hud.goalBanner.tg || (hud.goalBanner.og === 1 ? 'OWN GOAL DEFLECTION' : 'SHOCKWAVE STRIKE')}
              </div>
              <div className="nbs-goal-title">
                {hud.goalBanner.tm === 0 ? 'CYAN GOAL!' : 'VIOLET GOAL!'}
              </div>
              <div className="nbs-goal-meta">
                <span>
                  {hud.goalBanner.sn}
                  {hud.goalBanner.an ? ` · AST: ${hud.goalBanner.an}` : ''}
                </span>
                <span className="nbs-speed-chip">{hud.goalBanner.km} KM/H</span>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Floating Gauge + Controls Hint */}
        <div className="nbs-bottom-overlay">
          <div className="nbs-gauge-card">
            <div className="nbs-boost-block">
              <div className="nbs-gauge-label-row">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Zap size={11} color={hud.infiniteBoost ? '#FDE047' : '#22D3EE'} />
                  TURBO
                </span>
                <span className="nbs-gauge-num">
                  {hud.infiniteBoost ? '∞' : `${Math.round(hud.myBoost)}%`}
                </span>
              </div>
              <div className="nbs-boost-track">
                <div
                  className={`nbs-boost-fill ${hud.infiniteBoost ? 'is-infinite' : ''}`}
                  style={{ width: `${hud.infiniteBoost ? 100 : Math.round(hud.myBoost)}%` }}
                />
              </div>
            </div>

            <div className={`nbs-dash-badge ${dashReady ? 'is-ready' : ''}`}>
              <span>DASH</span>
              <span>{dashReady ? 'RDY' : `${hud.myDashCooldown.toFixed(1)}s`}</span>
            </div>
          </div>

          <div className="nbs-controls-strip">
            <span>
              <kbd>WASD</kbd> Drive
            </span>
            <span>
              <kbd>Shift</kbd>/<kbd>RMB</kbd> Boost
            </span>
            <span>
              <kbd>Space</kbd>/<kbd>LMB</kbd> Power-Dash
            </span>
          </div>
        </div>

        {/* Full-Time Post-Match Summary */}
        {hud.phase === 'finished' && (
          <div className="nbs-summary-backdrop">
            <div className="nbs-summary-card">
              <div className="nbs-summary-head">
                <div>
                  <div
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      letterSpacing: '0.16em',
                      color: hud.winner === 0 ? TEAM_CYAN : hud.winner === 1 ? TEAM_VIOLET : '#FBBF24'
                    }}
                  >
                    MATCH COMPLETE{hud.isOvertime ? ' · GOLDEN GOAL' : ''}
                  </div>
                  <h2
                    style={{
                      margin: '4px 0 0',
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.85rem',
                      fontWeight: 900,
                      color: '#F4F7FE'
                    }}
                  >
                    {hud.winner === 0
                      ? 'CYAN SQUAD VICTORY'
                      : hud.winner === 1
                        ? 'VIOLET SQUAD VICTORY'
                        : 'DEAD HEAT DRAW'}
                  </h2>
                </div>

                <div className="nbs-summary-score">
                  <span style={{ color: TEAM_CYAN }}>{hud.scoreA}</span>
                  <span style={{ color: '#64748B', fontSize: '1.2rem' }}>—</span>
                  <span style={{ color: TEAM_VIOLET }}>{hud.scoreB}</span>
                </div>
              </div>

              <table className="nbs-stats-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Team</th>
                    <th>Goals</th>
                    <th>Assists</th>
                    <th>Saves</th>
                    <th>Shots</th>
                    <th>Top Speed</th>
                  </tr>
                </thead>
                <tbody>
                  {hud.players.map((p) => (
                    <tr key={p.id} className={p.id === room.selfPlayerId ? 'is-self' : ''}>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {p.id === mvpId && <Trophy size={13} color="#FBBF24" />}
                          <span>{p.name}</span>
                          {p.isBot && (
                            <span
                              style={{
                                fontFamily: 'var(--font-mono)',
                                fontSize: '0.6rem',
                                color: '#8898B6',
                                padding: '1px 5px',
                                borderRadius: 4,
                                background: 'rgba(255,255,255,0.06)'
                              }}
                            >
                              AI
                            </span>
                          )}
                        </span>
                      </td>
                      <td style={{ color: p.team === 'A' ? TEAM_CYAN : TEAM_VIOLET, fontWeight: 700 }}>
                        {p.team === 'A' ? 'CYAN' : 'VIOLET'}
                      </td>
                      <td>{p.goals}</td>
                      <td>{p.assists}</td>
                      <td>{p.saves}</td>
                      <td>{p.shots}</td>
                      <td>{p.topShotKmh > 0 ? `${p.topShotKmh} km/h` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="nbs-summary-actions">
                {room.isHost ? (
                  <>
                    <button type="button" className="btn btn-primary" onClick={handleRematch}>
                      <RotateCcw size={15} />
                      Play Rematch
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={onExitToLobby}>
                      Back to Lobby
                    </button>
                  </>
                ) : (
                  <span className="muted" style={{ fontSize: '0.8rem', marginRight: 'auto' }}>
                    Waiting for host to start rematch or return to lobby...
                  </span>
                )}
                <button type="button" className="btn btn-danger" onClick={onLeaveRoom}>
                  Leave Room
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
