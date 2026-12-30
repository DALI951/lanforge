import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  LogOut,
  MapPin,
  Radar,
  RefreshCw,
  RotateCcw,
  Shield,
  SkipForward,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  ArrowLeft
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { PropHuntAudio } from './audio';
import { buildMap, WORLD_H, WORLD_W } from './maps';
import { drawProp, getPropDef } from './props';
import { PropHuntSimulation } from './simulation';
import type {
  BlasterBeam,
  ClientInputState,
  DoorState,
  EventPacket,
  FloatingCallout,
  GameConfig,
  MapDefinition,
  MapName,
  PropHuntMode,
  PropHuntPacket,
  RadarPing,
  SnapshotPacket,
  SnapshotPlayer,
  TauntRipple
} from './types';
import {
  buildOcclusionSegments,
  computeAmbientPolygon,
  computeVisibilityCone,
  isPointInSeekerVision
} from './visibility';
import './styles.css';

interface FeedItem {
  id: number;
  text: string;
  tone: 'default' | 'alert' | 'gold';
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  age: number;
  maxAge: number;
}

const VALID_MAPS: MapName[] = ['Midnight Office', 'Retro Arcade', 'Cargo Warehouse'];
const VALID_MODES: PropHuntMode[] = [
  'Classic Prop Hunt',
  'Infection Seekers',
  'Tiny Props Only',
  'Solo AI Practice'
];

function parseConfigFromRoom(room: BuiltInGameProps['room']): GameConfig {
  const rawMap = String(room.settings.mapName ?? 'Midnight Office');
  const mapName: MapName = VALID_MAPS.includes(rawMap as MapName)
    ? (rawMap as MapName)
    : 'Midnight Office';
  const rawMode = String(room.mode ?? 'Classic Prop Hunt');
  const mode: PropHuntMode = VALID_MODES.includes(rawMode as PropHuntMode)
    ? (rawMode as PropHuntMode)
    : 'Classic Prop Hunt';
  const rs = Number(room.settings.roundSeconds);
  const roundSeconds = Number.isFinite(rs) ? Math.max(60, Math.min(300, rs)) : 180;
  const autoTaunt = room.settings.autoTaunt === undefined ? true : Boolean(room.settings.autoTaunt);
  return {
    mapName,
    mode,
    roundSeconds,
    autoTaunt,
    hideSeconds: 20
  };
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function compassLabel(rad: number): string {
  const deg = ((rad * 180) / Math.PI + 360) % 360;
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  return dirs[Math.round(deg / 45) % 8];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Draw offscreen cached floor & wall blueprint layer for blazing 144fps frame times */
function renderMapStaticLayer(map: MapDefinition): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = WORLD_W;
  cv.height = WORLD_H;
  const ctx = cv.getContext('2d')!;

  // Blueprint base void
  ctx.fillStyle = '#0A1416';
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Drafting ticks
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= WORLD_W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_H); ctx.stroke();
  }
  for (let y = 0; y <= WORLD_H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD_W, y); ctx.stroke();
  }

  // Room floors with distinct textures
  for (const r of map.rooms) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    ctx.fillStyle = r.tint;
    ctx.fillRect(r.x, r.y, r.w, r.h);

    if (r.floor === 'carpet') {
      ctx.strokeStyle = 'rgba(148, 197, 216, 0.055)';
      ctx.lineWidth = 1;
      for (let x = r.x; x < r.x + r.w; x += 28) {
        ctx.beginPath(); ctx.moveTo(x, r.y); ctx.lineTo(x, r.y + r.h); ctx.stroke();
      }
      for (let y = r.y; y < r.y + r.h; y += 28) {
        ctx.beginPath(); ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y); ctx.stroke();
      }
    } else if (r.floor === 'wood') {
      for (let y = r.y; y < r.y + r.h; y += 18) {
        ctx.fillStyle = (Math.floor((y - r.y) / 18) % 2 === 0) ? 'rgba(217, 119, 6, 0.05)' : 'rgba(120, 53, 15, 0.08)';
        ctx.fillRect(r.x, y, r.w, 16);
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath(); ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y); ctx.stroke();
      }
    } else if (r.floor === 'tile' || r.floor === 'marble') {
      const sz = r.floor === 'marble' ? 44 : 32;
      for (let y = r.y; y < r.y + r.h; y += sz) {
        for (let x = r.x; x < r.x + r.w; x += sz) {
          if (((Math.floor((x - r.x) / sz) + Math.floor((y - r.y) / sz)) & 1) === 0) {
            ctx.fillStyle = r.floor === 'marble' ? 'rgba(255,255,255,0.035)' : 'rgba(52,211,153,0.035)';
            ctx.fillRect(x, y, sz, sz);
          }
          ctx.strokeStyle = 'rgba(255,255,255,0.04)';
          ctx.strokeRect(x, y, sz, sz);
        }
      }
    } else if (r.floor === 'arcade_carpet') {
      // Iconic retro confetti specks on deep indigo
      const cols = ['#22D3EE', '#F472B6', '#FACC15', '#A78BFA'];
      for (let y = r.y + 12; y < r.y + r.h; y += 34) {
        for (let x = r.x + 12; x < r.x + r.w; x += 38) {
          const idx = (x * 7 + y * 13) % cols.length;
          ctx.fillStyle = cols[idx];
          ctx.globalAlpha = 0.14;
          ctx.fillRect(x, y, 6, 3);
          ctx.beginPath(); ctx.arc(x + 16, y + 14, 1.8, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    } else if (r.floor === 'checker') {
      const sz = 28;
      for (let y = r.y; y < r.y + r.h; y += sz) {
        for (let x = r.x; x < r.x + r.w; x += sz) {
          const alt = ((Math.floor((x - r.x) / sz) + Math.floor((y - r.y) / sz)) & 1) === 0;
          ctx.fillStyle = alt ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.18)';
          ctx.fillRect(x, y, sz, sz);
        }
      }
    } else if (r.floor === 'metal') {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1.5;
      for (let x = r.x - r.h; x < r.x + r.w + r.h; x += 26) {
        ctx.beginPath(); ctx.moveTo(x, r.y); ctx.lineTo(x + r.h, r.y + r.h); ctx.stroke();
      }
    } else if (r.floor === 'loading') {
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      for (let x = r.x; x < r.x + r.w; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, r.y); ctx.lineTo(x, r.y + r.h); ctx.stroke();
      }
      // Subtle yellow hazard lane border
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.22)';
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 12]);
      ctx.strokeRect(r.x + 12, r.y + 12, r.w - 24, r.h - 24);
      ctx.setLineDash([]);
    } else if (r.floor === 'lobby') {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.09)';
      ctx.lineWidth = 1;
      for (let x = r.x - r.h; x < r.x + r.w; x += 24) {
        ctx.beginPath(); ctx.moveTo(x, r.y); ctx.lineTo(x + r.h, r.y + r.h); ctx.stroke();
      }
    }

    // Subtle interior wall-edge ambient vignette
    const grad = ctx.createRadialGradient(
      r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.15,
      r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 0.72
    );
    grad.addColorStop(0, 'rgba(255,255,255,0.02)');
    grad.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(r.x, r.y, r.w, r.h);

    // Diegetic blueprint room stamp
    ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(`${r.code} // ${r.name}`, r.x + 14, r.y + 22);

    ctx.restore();
  }

  // Wall contact shadows
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  for (const w of map.walls) {
    ctx.fillRect(w.x + 4, w.y + 5, w.w, w.h);
  }

  // Crisp extruded blueprint walls
  for (const w of map.walls) {
    ctx.fillStyle = '#182C32';
    ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.strokeStyle = map.blueprintAccent;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);
    ctx.globalAlpha = 1;
    // Top specular lip
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(w.x + 1, w.y + 1, w.w - 2, Math.min(3, w.h - 2));
  }

  return cv;
}

/** Tiny inline canvas preview of the currently disguised prop */
const PropPreviewCanvas: React.FC<{ propDefId: string }> = ({ propDefId }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const def = getPropDef(propDefId);
    const fit = Math.min(28 / Math.max(def.w, def.h), 1.2);
    drawProp(ctx, propDefId, cv.width / 2, cv.height / 2, 0, { scale: fit, shadow: false });
  }, [propDefId]);
  return <canvas ref={ref} width={34} height={34} style={{ display: 'block' }} aria-hidden="true" />;
};

export const PropHuntStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const staticMapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticMapKeyRef = useRef<string>('');
  const shadowCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const audioRef = useRef<PropHuntAudio | null>(null);
  if (!audioRef.current) audioRef.current = new PropHuntAudio();

  const simRef = useRef<PropHuntSimulation | null>(null);
  const snapshotsRef = useRef<{ prev: SnapshotPacket | null; curr: SnapshotPacket | null; currTime: number }>({
    prev: null,
    curr: null,
    currTime: 0
  });
  const localMapRef = useRef<MapDefinition | null>(null);
  const localMapKeyRef = useRef<string>('');
  const particlesRef = useRef<Particle[]>([]);
  const shakeRef = useRef<number>(0);

  // Input refs
  const keysRef = useRef<Set<string>>(new Set());
  const mouseWorldRef = useRef<{ x: number; y: number }>({ x: WORLD_W / 2, y: WORLD_H / 2 });
  const actionSeqRef = useRef<number>(0);
  const pendingActionRef = useRef<{
    type: NonNullable<ClientInputState['actionType']>;
    seq: number;
    targetPropUid?: number | null;
  } | null>(null);
  const transformRef = useRef<{ ox: number; oy: number; scale: number }>({ ox: 0, oy: 0, scale: 1 });

  // React UI state (updated at ~10Hz from snapshot — zero 60Hz React churn!)
  const [muted, setMuted] = useState(false);
  const [hostRolePref, setHostRolePref] = useState<'auto' | 'seeker' | 'hider'>('auto');
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const feedIdRef = useRef(1);
  const bannerTimerRef = useRef<number | null>(null);

  const [hud, setHud] = useState<{
    phase: SnapshotPacket['phase'];
    phaseLeft: number;
    round: number;
    map: MapName;
    mode: PropHuntMode;
    autoTaunt: boolean;
    aliveHiders: number;
    totalHiders: number;
    seekers: number;
    me: SnapshotPlayer | null;
    players: SnapshotPlayer[];
    summary: SnapshotPacket['summary'];
    nearestRadar: { meters: number; dir: string } | null;
  }>(() => ({
    phase: 'hide',
    phaseLeft: 20,
    round: 1,
    map: parseConfigFromRoom(room).mapName,
    mode: parseConfigFromRoom(room).mode,
    autoTaunt: parseConfigFromRoom(room).autoTaunt,
    aliveHiders: 0,
    totalHiders: 0,
    seekers: 0,
    me: null,
    players: [],
    summary: null,
    nearestRadar: null
  }));

  const initialConfig = useMemo(() => parseConfigFromRoom(room), [room.roomId, room.mode, room.settings.mapName, room.settings.roundSeconds, room.settings.autoTaunt]);

  const showBanner = useCallback((text: string, durationMs = 1700) => {
    setBannerText(text);
    if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setBannerText(null);
      bannerTimerRef.current = null;
    }, durationMs);
  }, []);

  const pushFeed = useCallback((text: string, tone: FeedItem['tone'] = 'default') => {
    const id = feedIdRef.current++;
    setFeed((prev) => [{ id, text, tone }, ...prev].slice(0, 4));
  }, []);

  const spawnBurst = useCallback((x: number, y: number, color: string, count = 14) => {
    const arr = particlesRef.current;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 145;
      arr.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color,
        size: 2.5 + Math.random() * 3.5,
        age: 0,
        maxAge: 0.35 + Math.random() * 0.45
      });
    }
    if (arr.length > 180) arr.splice(0, arr.length - 180);
  }, []);

  const handleGameEvent = useCallback(
    (ev: EventPacket) => {
      const audio = audioRef.current;
      switch (ev.kind) {
        case 'morph':
          audio?.playMorph();
          spawnBurst(ev.x, ev.y, '#34D399', 12);
          break;
        case 'lock':
          audio?.playLock(true);
          break;
        case 'unlock':
          audio?.playLock(false);
          break;
        case 'taunt':
          audio?.playWhistle(ev.pitch ?? 1, false);
          break;
        case 'auto_taunt':
          audio?.playWhistle(ev.pitch ?? 1, true);
          break;
        case 'blaster_hit':
          audio?.playBlasterHit();
          spawnBurst(ev.x, ev.y, '#34D399', 10);
          shakeRef.current = Math.max(shakeRef.current, 4);
          break;
        case 'blaster_miss':
          audio?.playBlasterMiss();
          spawnBurst(ev.x, ev.y, '#FB7185', 10);
          shakeRef.current = Math.max(shakeRef.current, 5);
          break;
        case 'blaster_wall':
          audio?.playWallShot();
          spawnBurst(ev.x, ev.y, '#94A3B8', 5);
          break;
        case 'door':
          audio?.playDoor();
          break;
        case 'radar':
          audio?.playRadar();
          break;
        case 'hunt_start':
          audio?.playHuntStart();
          showBanner('SEEKERS RELEASED!', 1900);
          pushFeed('Hunt Phase started! Doors unlocked.', 'alert');
          break;
        case 'caught':
          audio?.playCaught();
          spawnBurst(ev.x, ev.y, '#FBBF24', 24);
          spawnBurst(ev.x, ev.y, '#34D399', 14);
          shakeRef.current = Math.max(shakeRef.current, 9);
          showBanner(`CAUGHT! ${ev.targetName ?? ''}`, 1700);
          pushFeed(`${ev.actorName ?? 'Seeker'} caught ${ev.targetName ?? 'a prop'}!`, 'gold');
          break;
        case 'infected':
          audio?.playCaught();
          spawnBurst(ev.x, ev.y, '#F43F5E', 24);
          shakeRef.current = Math.max(shakeRef.current, 9);
          showBanner(`INFECTED! ${ev.targetName ?? ''}`, 1700);
          pushFeed(`${ev.targetName ?? 'Hider'} joined the Seekers!`, 'alert');
          break;
        case 'stun':
          audio?.playBlasterMiss();
          pushFeed('Seeker scanner overloaded (4s)!', 'gold');
          break;
        case 'countdown_tick':
          audio?.playTick(Number(ev.text) <= 5);
          break;
        case 'round_end': {
          const snap = snapshotsRef.current.curr;
          const me = snap?.players.find((p) => p.id === room.selfPlayerId);
          const won =
            (ev.text === 'hiders' && me?.role !== 'seeker') ||
            (ev.text === 'seekers' && me?.role === 'seeker');
          audio?.playRoundEnd(won);
          pushFeed(ev.text === 'hiders' ? 'Hiders win the round!' : 'Seekers cleared the venue!', 'gold');
          break;
        }
      }
    },
    [room.selfPlayerId, pushFeed, showBanner, spawnBurst]
  );

  // Sync roster when players join/leave mid-match on host
  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.syncRoster(room.players);
    }
  }, [room.isHost, room.players]);

  // Queue discrete player action
  const triggerAction = useCallback((type: NonNullable<ClientInputState['actionType']>, targetPropUid?: number | null) => {
    audioRef.current?.unlock();
    const seq = ++actionSeqRef.current;
    pendingActionRef.current = { type, seq, targetPropUid };
  }, []);

  // Host actions
  const handleHostNextRound = useCallback(() => {
    audioRef.current?.unlock();
    if (!room.isHost || !simRef.current) return;
    simRef.current.startRound(parseConfigFromRoom(room));
    const snap = simRef.current.getSnapshot();
    snapshotsRef.current = { prev: snap, curr: snap, currTime: performance.now() };
    window.lanforge?.lan?.sendGamePacket(snap);
    pushFeed(`Round ${snap.round} started — roles rotated!`, 'default');
  }, [room, pushFeed]);

  const handleSkipHide = useCallback(() => {
    audioRef.current?.unlock();
    if (!room.isHost || !simRef.current) return;
    simRef.current.skipHidePhase();
  }, [room.isHost]);

  const handleCycleRolePref = useCallback(() => {
    const order: Array<'auto' | 'hider' | 'seeker'> = ['auto', 'hider', 'seeker'];
    const next = order[(order.indexOf(hostRolePref) + 1) % order.length];
    setHostRolePref(next);
    simRef.current?.setHostRolePreference(next);
    if (simRef.current) {
      simRef.current.startRound(parseConfigFromRoom(room));
      const snap = simRef.current.getSnapshot();
      snapshotsRef.current = { prev: snap, curr: snap, currTime: performance.now() };
      window.lanforge?.lan?.sendGamePacket(snap);
      pushFeed(`Switched host role preference: ${next.toUpperCase()}`, 'gold');
    }
  }, [hostRolePref, room, pushFeed]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      if (audioRef.current) audioRef.current.muted = next;
      return next;
    });
  }, []);

  // Main Host simulation + LAN packet subscription + 60-144Hz canvas renderer loop
  useEffect(() => {
    // Initialize Host Simulation
    if (room.isHost) {
      const sim = new PropHuntSimulation(initialConfig, room.players, (ev) => {
        handleGameEvent(ev);
        window.lanforge?.lan?.sendGamePacket(ev);
      });
      sim.setHostRolePreference(hostRolePref);
      simRef.current = sim;
      const snap = sim.getSnapshot();
      snapshotsRef.current = { prev: snap, curr: snap, currTime: performance.now() };
      window.lanforge?.lan?.sendGamePacket(snap);
    }

    // Listen to LAN packets
    const unsub = window.lanforge?.lan?.onGamePacket(({ fromId, payload }) => {
      if (fromId === room.selfPlayerId) return;
      const pkt = payload as PropHuntPacket | undefined;
      if (!pkt || typeof pkt !== 'object' || !('t' in pkt)) return;

      if (room.isHost && pkt.t === 'ph:in') {
        simRef.current?.setPlayerInput(fromId, pkt.input);
      } else if (!room.isHost && pkt.t === 'ph:snap') {
        const ref = snapshotsRef.current;
        const roundChanged = !ref.curr || ref.curr.round !== pkt.round;
        ref.prev = roundChanged ? pkt : ref.curr;
        ref.curr = pkt;
        ref.currTime = performance.now();
      } else if (!room.isHost && pkt.t === 'ph:ev') {
        handleGameEvent(pkt);
      }
    });

    // Keyboard listeners
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      keysRef.current.add(k);

      const snap = snapshotsRef.current.curr;
      const me = snap?.players.find((p) => p.id === room.selfPlayerId);
      if (!me || !me.al) return;

      if (k === 'f') {
        triggerAction('door');
      } else if (me.role === 'hider') {
        if (k === 'e') triggerAction('morph', null);
        else if (k === ' ') triggerAction('lock');
        else if (k === 'q') triggerAction('taunt');
        else if (k === 'r') triggerAction('rotate');
      } else if (me.role === 'seeker') {
        if (k === 'shift' || k === 'e') triggerAction('radar');
        else if (k === ' ') triggerAction('fire');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      keysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // Offscreen half-res shadow canvas for Seeker raycast fog-of-war (4x faster fill/composite)
    if (!shadowCanvasRef.current) {
      const sc = document.createElement('canvas');
      sc.width = Math.round(WORLD_W * 0.5);
      sc.height = Math.round(WORLD_H * 0.5);
      shadowCanvasRef.current = sc;
    }

    // Core loop
    let rafId = 0;
    let lastTime = performance.now();
    let snapSendAccum = 0;
    let inputSendAccum = 0;
    let hudAccum = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Build local player input
      const keys = keysRef.current;
      let moveX = 0;
      let moveY = 0;
      if (keys.has('w') || keys.has('arrowup')) moveY -= 1;
      if (keys.has('s') || keys.has('arrowdown')) moveY += 1;
      if (keys.has('a') || keys.has('arrowleft')) moveX -= 1;
      if (keys.has('d') || keys.has('arrowright')) moveX += 1;

      const currSnapForAim = snapshotsRef.current.curr;
      const myAimPlayer = currSnapForAim?.players.find((p) => p.id === room.selfPlayerId);
      const aimAngle = myAimPlayer
        ? Math.atan2(mouseWorldRef.current.y - myAimPlayer.y, mouseWorldRef.current.x - myAimPlayer.x)
        : 0;

      const pending = pendingActionRef.current;
      const myInput: ClientInputState = {
        moveX,
        moveY,
        angle: aimAngle,
        actionSeq: pending ? pending.seq : actionSeqRef.current,
        actionType: pending?.type,
        targetPropUid: pending?.targetPropUid ?? null
      };

      if (room.isHost && simRef.current) {
        simRef.current.setPlayerInput(room.selfPlayerId, myInput);
        pendingActionRef.current = null;
        simRef.current.step(dt);

        snapSendAccum += dt;
        if (snapSendAccum >= 1 / 28) {
          snapSendAccum = 0;
          const snap = simRef.current.getSnapshot();
          const ref = snapshotsRef.current;
          ref.prev = ref.curr ?? snap;
          ref.curr = snap;
          ref.currTime = now;
          window.lanforge?.lan?.sendGamePacket(snap);
        }
      } else if (snapshotsRef.current.curr) {
        inputSendAccum += dt;
        if (pending || inputSendAccum >= 1 / 30) {
          inputSendAccum = 0;
          window.lanforge?.lan?.sendGamePacket({ t: 'ph:in', input: myInput } satisfies PropHuntPacket);
          pendingActionRef.current = null;
        }
      }

      // Decay particles & camera shake
      if (shakeRef.current > 0) shakeRef.current = Math.max(0, shakeRef.current - dt * 28);
      const parts = particlesRef.current;
      for (let i = parts.length - 1; i >= 0; i--) {
        const pt = parts[i];
        pt.age += dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.92;
        pt.vy *= 0.92;
        if (pt.age >= pt.maxAge) parts.splice(i, 1);
      }

      // Render Canvas
      const cv = canvasRef.current;
      const wrap = wrapRef.current;
      const curr = snapshotsRef.current.curr;
      const prev = snapshotsRef.current.prev ?? curr;

      if (cv && wrap && curr) {
        const rect = wrap.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const tw = Math.max(1, Math.round(rect.width * dpr));
        const th = Math.max(1, Math.round(rect.height * dpr));
        if (cv.width !== tw || cv.height !== th) {
          cv.width = tw;
          cv.height = th;
        }

        // Rebuild cached static map canvas when map or mode seed changes
        const mapKey = `${curr.map}:${curr.mode === 'Tiny Props Only' ? 1 : 0}:${curr.seed}`;
        if (localMapKeyRef.current !== mapKey || !localMapRef.current) {
          localMapKeyRef.current = mapKey;
          localMapRef.current =
            room.isHost && simRef.current
              ? simRef.current.map
              : buildMap(curr.map, curr.mode === 'Tiny Props Only', curr.seed);
        }
        if (staticMapKeyRef.current !== mapKey || !staticMapCanvasRef.current) {
          staticMapKeyRef.current = mapKey;
          staticMapCanvasRef.current = renderMapStaticLayer(localMapRef.current);
        }

        const map = localMapRef.current;
        const staticCv = staticMapCanvasRef.current;
        const ctx = cv.getContext('2d')!;
        ctx.save();
        ctx.scale(dpr, dpr);

        // Background void
        ctx.fillStyle = '#0A1416';
        ctx.fillRect(0, 0, rect.width, rect.height);

        // Fit 1440x900 blueprint cleanly with slight padding & shake
        const pad = 10;
        const scale = Math.min((rect.width - pad * 2) / WORLD_W, (rect.height - pad * 2) / WORLD_H);
        const shakeX = shakeRef.current > 0 ? (Math.random() - 0.5) * shakeRef.current : 0;
        const shakeY = shakeRef.current > 0 ? (Math.random() - 0.5) * shakeRef.current : 0;
        const ox = (rect.width - WORLD_W * scale) / 2 + shakeX;
        const oy = (rect.height - WORLD_H * scale) / 2 + shakeY;
        transformRef.current = { ox, oy, scale };

        ctx.translate(ox, oy);
        ctx.scale(scale, scale);

        // 1. Static Blueprint Floor & Extruded Walls
        ctx.drawImage(staticCv, 0, 0);

        // Interpolation alpha between prev & curr snapshot (~40ms window)
        const alpha = room.isHost
          ? 1
          : Math.max(0, Math.min(1, (now - snapshotsRef.current.currTime) / 36));
        const prevPlayerMap = new Map((prev ?? curr).players.map((p) => [p.id, p]));
        const interpPlayers = curr.players.map((cp) => {
          const pp = prevPlayerMap.get(cp.id) ?? cp;
          return {
            ...cp,
            x: lerp(pp.x, cp.x, alpha),
            y: lerp(pp.y, cp.y, alpha),
            a: lerpAngle(pp.a, cp.a, alpha),
            pa: lerpAngle(pp.pa, cp.pa, alpha)
          };
        });

        const me = interpPlayers.find((p) => p.id === room.selfPlayerId) ?? null;
        const isSeekerView = me?.role === 'seeker';

        // Reconstruct live animated door states
        const doorSnapMap = new Map(curr.doors.map((d) => [d.id, d]));
        const doors: DoorState[] = map.doors.map((d) => {
          const ds = doorSnapMap.get(d.id);
          return {
            ...d,
            open: ds ? ds.o === 1 : d.open,
            openAmt: ds ? ds.a : d.open ? 1 : 0,
            openCooldown: 0
          };
        });

        // Build occlusion segments once per frame
        const segments = buildOcclusionSegments(map.walls, doors);

        // 2. Seeker raycasted light glow cones UNDER actors (visible to Hiders & Spectators!)
        const seekers = interpPlayers.filter((p) => p.role === 'seeker' && p.al && p.st <= 0);
        let mySeekerCone: { x: number; y: number }[] | null = null;
        if (curr.phase === 'hunt') {
          for (const s of seekers) {
            const isSelfSeeker = isSeekerView && s.id === me?.id;
            const cone = computeVisibilityCone(
              s.x,
              s.y,
              s.a,
              isSelfSeeker ? 0.72 : 0.68,
              isSelfSeeker ? 360 : 355,
              segments,
              isSelfSeeker ? 44 : 36
            );
            if (isSelfSeeker) mySeekerCone = cone;
            ctx.save();
            ctx.beginPath();
            cone.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
            ctx.closePath();
            const g = ctx.createRadialGradient(s.x, s.y, 12, s.x, s.y, 355);
            if (isSelfSeeker) {
              g.addColorStop(0, 'rgba(254, 249, 195, 0.24)');
              g.addColorStop(0.55, 'rgba(56, 189, 248, 0.11)');
              g.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
            } else {
              g.addColorStop(0, 'rgba(251, 113, 133, 0.25)');
              g.addColorStop(0.65, 'rgba(251, 191, 36, 0.08)');
              g.addColorStop(1, 'rgba(251, 113, 133, 0.0)');
            }
            ctx.fillStyle = g;
            ctx.fill();
            ctx.restore();
          }
        }

        // 3. Static real props (highlight nearest copyable prop for Hiders!)
        const propHitMap = new Map(curr.propHits.map((ph) => [ph.uid, ph.f]));
        const tinyOnly = curr.mode === 'Tiny Props Only';
        let copyCandidateUid: number | null = null;
        if (me && me.role === 'hider' && me.al) {
          let best = 88;
          for (const sp of map.staticProps) {
            const def = getPropDef(sp.defId);
            if (tinyOnly && def.size !== 'tiny' && def.size !== 'small') continue;
            const d = Math.hypot(sp.x - me.x, sp.y - me.y);
            if (d < best) {
              best = d;
              copyCandidateUid = sp.uid;
            }
          }
        }

        for (const sp of map.staticProps) {
          const hitFlash = room.isHost ? sp.hitFlash : (propHitMap.get(sp.uid) ?? 0);
          drawProp(ctx, sp.defId, sp.x, sp.y, sp.angle, { hitFlash });

          if (sp.uid === copyCandidateUid) {
            const def = getPropDef(sp.defId);
            ctx.save();
            ctx.translate(sp.x, sp.y);
            ctx.strokeStyle = '#34D399';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.arc(0, 0, Math.max(def.w, def.h) * 0.62 + 6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = '800 10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(6, 15, 18, 0.85)';
            ctx.fillRect(-38, -Math.max(def.w, def.h) * 0.62 - 22, 76, 15);
            ctx.fillStyle = '#34D399';
            ctx.fillText('[E] COPY', 0, -Math.max(def.w, def.h) * 0.62 - 11);
            ctx.restore();
          }
        }

        // 4. Doors (smooth swinging hinge animation + blueprint swing arc)
        let nearDoor: DoorState | null = null;
        for (const d of doors) {
          const cx = d.orientation === 'h' ? d.x + d.w / 2 : d.x;
          const cy = d.orientation === 'v' ? d.y + d.w / 2 : d.y;
          if (me && me.al && !(curr.phase === 'hide' && d.id.includes('_lob_'))) {
            if (Math.hypot(cx - me.x, cy - me.y) < 88) nearDoor = d;
          }

          ctx.save();
          // Door swing blueprint arc
          const baseAng = d.orientation === 'h' ? 0 : Math.PI / 2;
          const swingAng =
            d.orientation === 'h'
              ? d.openDir * (Math.PI / 2)
              : -d.openDir * (Math.PI / 2);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.w, Math.min(baseAng, baseAng + swingAng), Math.max(baseAng, baseAng + swingAng));
          ctx.stroke();
          ctx.setLineDash([]);

          // Door leaf
          ctx.translate(d.x, d.y);
          ctx.rotate(baseAng + swingAng * d.openAmt);
          const lockedLobby = curr.phase === 'hide' && d.id.includes('_lob_');
          ctx.fillStyle = lockedLobby ? '#9F1239' : '#B45309';
          ctx.strokeStyle = lockedLobby ? '#FB7185' : '#FBBF24';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(0, -5, d.w, 10, 3);
          ctx.fill();
          ctx.stroke();
          // Hinge pin
          ctx.fillStyle = '#FEF08A';
          ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }

        if (nearDoor && me) {
          const cx = nearDoor.orientation === 'h' ? nearDoor.x + nearDoor.w / 2 : nearDoor.x;
          const cy = nearDoor.orientation === 'v' ? nearDoor.y + nearDoor.w / 2 : nearDoor.y;
          ctx.save();
          ctx.font = '800 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(6, 15, 18, 0.88)';
          ctx.fillRect(cx - 38, cy - 28, 76, 16);
          ctx.fillStyle = '#FBBF24';
          ctx.fillText(nearDoor.open ? '[F] CLOSE' : '[F] OPEN', cx, cy - 16);
          ctx.restore();
        }

        // 5. Hiders (disguised props!)
        for (const p of interpPlayers) {
          if (p.role !== 'hider' || !p.al) continue;
          const isMe = p.id === me?.id;

          // Strictly respect raycast Line-of-Sight if viewer is a Seeker!
          if (isSeekerView && me) {
            const visible =
              curr.phase === 'hunt' &&
              (p.hf > 0.1 ||
                isPointInSeekerVision(me.x, me.y, me.a, p.x, p.y, segments, 360, 0.72, 82));
            if (!visible) continue;
          }

          drawProp(ctx, p.pd, p.x, p.y, p.pa, { hitFlash: p.hf, morphFlash: p.mf });

          // Friendly indicators (ONLY visible to Hiders / Spectators — NEVER Seekers!)
          if (!isSeekerView) {
            const def = getPropDef(p.pd);
            const padBox = Math.max(def.w, def.h) * 0.56 + 4;
            ctx.save();
            ctx.translate(p.x, p.y);
            if (p.lk) {
              // Crisp emerald lock brackets
              ctx.strokeStyle = isMe ? '#34D399' : 'rgba(52, 211, 153, 0.65)';
              ctx.lineWidth = isMe ? 2.4 : 1.6;
              const b = 7;
              [
                [-padBox, -padBox, 1, 1],
                [padBox, -padBox, -1, 1],
                [-padBox, padBox, 1, -1],
                [padBox, padBox, -1, -1]
              ].forEach(([cx, cy, dx, dy]) => {
                ctx.beginPath();
                ctx.moveTo(cx + dx * b, cy);
                ctx.lineTo(cx, cy);
                ctx.lineTo(cx, cy + dy * b);
                ctx.stroke();
              });
            } else if (isMe) {
              ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.arc(0, 0, padBox, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
            }

            // Friendly name tag
            ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(5, 14, 16, 0.78)';
            const label = isMe ? (p.lk ? 'LOCKED' : 'YOU') : p.name;
            const twLabel = ctx.measureText(label).width + 10;
            ctx.beginPath(); ctx.roundRect(-twLabel / 2, -padBox - 19, twLabel, 14, 4); ctx.fill();
            ctx.fillStyle = isMe ? (p.lk ? '#34D399' : '#FBBF24') : '#CCFBF1';
            ctx.fillText(label, 0, -padBox - 9);
            ctx.restore();
          } else if (p.hp < p.mhp && p.hf > 0) {
            // Damaged prop briefly shows hit bar to Seeker
            ctx.fillStyle = 'rgba(0,0,0,0.65)';
            ctx.fillRect(p.x - 18, p.y - 28, 36, 5);
            ctx.fillStyle = '#FB7185';
            ctx.fillRect(p.x - 18, p.y - 28, 36 * (p.hp / Math.max(1, p.mhp)), 5);
          }
        }

        // 6. Seekers (tactical top-down scanner unit!)
        for (const s of interpPlayers) {
          if (s.role !== 'seeker' || !s.al) continue;
          ctx.save();
          ctx.translate(s.x, s.y);
          // Ground shadow
          ctx.fillStyle = 'rgba(0,0,0,0.46)';
          ctx.beginPath(); ctx.arc(3, 4, 16, 0, Math.PI * 2); ctx.fill();
          ctx.rotate(s.a);

          // Scanner visor flashlight nozzle
          ctx.fillStyle = '#1E293B';
          ctx.beginPath(); ctx.roundRect(6, -5, 16, 10, 3); ctx.fill();
          ctx.fillStyle = s.st > 0 ? '#F59E0B' : '#38BDF8';
          ctx.fillRect(18, -3.5, 4, 7);

          // Shoulders / body
          ctx.fillStyle = s.hf > 0.1 ? '#FDA4AF' : s.color;
          ctx.strokeStyle = '#0F172A';
          ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

          // Tactical visor helmet stripe
          ctx.fillStyle = '#090D18';
          ctx.beginPath(); ctx.roundRect(2, -9, 10, 18, 4); ctx.fill();
          ctx.fillStyle = s.st > 0 ? '#F59E0B' : '#FB7185';
          ctx.fillRect(6, -7, 4, 14);
          ctx.restore();

          // Nameplate
          ctx.save();
          ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          const tag = s.st > 0 ? `OVERLOADED ${s.st.toFixed(1)}s` : s.name;
          ctx.fillStyle = 'rgba(10, 14, 20, 0.8)';
          const w = ctx.measureText(tag).width + 10;
          ctx.beginPath(); ctx.roundRect(s.x - w / 2, s.y - 34, w, 14, 4); ctx.fill();
          ctx.fillStyle = s.st > 0 ? '#FBBF24' : '#FECDD3';
          ctx.fillText(tag, s.x, s.y - 24);
          ctx.restore();
        }

        // 7. Seeker Fog-of-War Raycast Occlusion Overlay (half-res offscreen + reused cone)
        if (isSeekerView && me && curr.phase === 'hunt' && shadowCanvasRef.current) {
          const sc = shadowCanvasRef.current;
          const sctx = sc.getContext('2d')!;
          sctx.save();
          sctx.setTransform(1, 0, 0, 1, 0, 0);
          sctx.clearRect(0, 0, sc.width, sc.height);
          sctx.fillStyle = 'rgba(3, 9, 12, 0.68)';
          sctx.fillRect(0, 0, sc.width, sc.height);

          sctx.scale(0.5, 0.5);
          sctx.globalCompositeOperation = 'destination-out';
          // Ambient close awareness aura
          const amb = computeAmbientPolygon(me.x, me.y, 82, segments, 24);
          sctx.fillStyle = 'rgba(0,0,0,1)';
          sctx.beginPath();
          amb.forEach((pt, i) => (i === 0 ? sctx.moveTo(pt.x, pt.y) : sctx.lineTo(pt.x, pt.y)));
          sctx.closePath();
          sctx.fill();

          // Reuse already-computed directional scanner cone (or compute if stunned)
          const cone = mySeekerCone ?? computeVisibilityCone(me.x, me.y, me.a, 0.72, 360, segments, 40);
          sctx.beginPath();
          cone.forEach((pt, i) => (i === 0 ? sctx.moveTo(pt.x, pt.y) : sctx.lineTo(pt.x, pt.y)));
          sctx.closePath();
          sctx.fill();
          sctx.restore();

          ctx.drawImage(sc, 0, 0, WORLD_W, WORLD_H);
        }

        // 8. Over-fog acoustic Whistle Taunt ripples (always audible/visible through walls!)
        for (const r of curr.ripples as TauntRipple[]) {
          const alphaR = Math.max(0, 1 - r.age / r.maxAge);
          ctx.save();
          ctx.strokeStyle = r.isAuto
            ? `rgba(251, 191, 36, ${alphaR * 0.85})`
            : `rgba(52, 211, 153, ${alphaR * 0.92})`;
          ctx.lineWidth = r.isAuto ? 2.5 : 3.2;
          ctx.beginPath(); ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2); ctx.stroke();
          ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(2, r.radius * 0.68), 0, Math.PI * 2); ctx.stroke();
          ctx.font = '800 12px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = r.isAuto ? `rgba(253, 230, 138, ${alphaR})` : `rgba(167, 243, 208, ${alphaR})`;
          ctx.fillText(r.label, r.x, r.y - 8);
          ctx.restore();
        }

        // 9. Tag Blaster Beams
        for (const b of curr.beams as BlasterBeam[]) {
          const ab = Math.max(0, 1 - b.age / b.maxAge);
          ctx.save();
          ctx.strokeStyle =
            b.hitKind === 'hider'
              ? `rgba(52, 211, 153, ${ab})`
              : b.hitKind === 'prop'
              ? `rgba(251, 113, 133, ${ab})`
              : `rgba(125, 211, 252, ${ab * 0.85})`;
          ctx.lineWidth = b.hitKind === 'hider' ? 4.5 : 3;
          ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath(); ctx.arc(b.x2, b.y2, 4 * ab, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }

        // 10. Radar Directional Arc (visible to owning Seeker or spectators!)
        for (const rd of curr.radars as RadarPing[]) {
          if (me && rd.ownerId !== me.id && me.role !== 'spectator') continue;
          const ar = Math.max(0, 1 - rd.age / rd.maxAge);
          ctx.save();
          ctx.strokeStyle = `rgba(56, 189, 248, ${ar * 0.7})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.arc(rd.x, rd.y, 40 + (rd.age / rd.maxAge) * 290, 0, Math.PI * 2); ctx.stroke();

          // Bold directional compass wedge around seeker
          ctx.strokeStyle = `rgba(56, 189, 248, ${Math.min(1, ar * 1.4)})`;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(me ? me.x : rd.x, me ? me.y : rd.y, 48, rd.targetAngle - 0.34, rd.targetAngle + 0.34);
          ctx.stroke();
          ctx.restore();
        }

        // 11. Particles
        for (const pt of parts) {
          const ap = Math.max(0, 1 - pt.age / pt.maxAge);
          ctx.fillStyle = pt.color;
          ctx.globalAlpha = ap;
          ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * ap, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;

        // 12. Floating Callouts
        for (const c of curr.callouts as FloatingCallout[]) {
          const ac = Math.max(0, 1 - c.age / c.maxAge);
          ctx.save();
          ctx.globalAlpha = ac;
          ctx.font = '800 13px "JetBrains Mono", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(4, 10, 12, 0.85)';
          ctx.fillText(c.text, c.x + 1, c.y + 1);
          ctx.fillStyle = c.color;
          ctx.fillText(c.text, c.x, c.y);
          ctx.restore();
        }

        // Subtle Seeker lobby badge label during Hide phase
        if (curr.phase === 'hide') {
          const lob = map.seekerLobby;
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([8, 6]);
          ctx.strokeRect(lob.x + 4, lob.y + 4, lob.w - 8, lob.h - 8);
          ctx.setLineDash([]);
          ctx.font = '800 12px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#FDE68A';
          ctx.fillText('SEEKER HOLD BAY', lob.x + lob.w / 2, lob.y + 46);
          ctx.restore();
        }

        ctx.restore();
      }

      // Throttled React HUD sync (~12Hz)
      hudAccum += dt;
      if (hudAccum >= 0.08 && curr) {
        hudAccum = 0;
        const me = curr.players.find((p) => p.id === room.selfPlayerId) ?? null;
        const aliveHiders = curr.players.filter((p) => p.role === 'hider' && p.al).length;
        const seekers = curr.players.filter((p) => p.role === 'seeker' && p.al).length;
        const totalHiders = Math.max(aliveHiders, curr.players.filter((p) => p.role !== 'seeker').length);
        const myRadar = curr.radars.find((r) => me && r.ownerId === me.id) ?? null;
        setHud({
          phase: curr.phase,
          phaseLeft: curr.phaseLeft,
          round: curr.round,
          map: curr.map,
          mode: curr.mode,
          autoTaunt: curr.autoTaunt,
          aliveHiders,
          totalHiders,
          seekers,
          me,
          players: curr.players,
          summary: curr.summary,
          nearestRadar: myRadar
            ? { meters: myRadar.distanceMeters, dir: compassLabel(myRadar.targetAngle) }
            : null
        });
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      unsub?.();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
      simRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isHost, room.roomId, room.selfPlayerId]);

  const toWorldCoords = (ev: React.MouseEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const cv = canvasRef.current;
    if (!cv) return { x: WORLD_W / 2, y: WORLD_H / 2 };
    const rect = cv.getBoundingClientRect();
    const { ox, oy, scale } = transformRef.current;
    return {
      x: (ev.clientX - rect.left - ox) / scale,
      y: (ev.clientY - rect.top - oy) / scale
    };
  };

  const handleMouseMove = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    mouseWorldRef.current = toWorldCoords(ev);
  };

  const handleMouseDown = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    audioRef.current?.unlock();
    const wp = toWorldCoords(ev);
    mouseWorldRef.current = wp;
    const liveSnap = snapshotsRef.current.curr;
    const me = liveSnap?.players.find((p) => p.id === room.selfPlayerId) ?? hud.me;
    if (!me || !me.al) return;

    if (ev.button === 2) {
      if (me.role === 'seeker') triggerAction('radar');
      return;
    }

    if (ev.button === 0) {
      if (me.role === 'seeker') {
        triggerAction('fire');
      } else if (me.role === 'hider') {
        // Click directly on a nearby prop to copy it (or nearest prop)
        const map = localMapRef.current;
        const tinyOnly = hud.mode === 'Tiny Props Only';
        let clickedUid: number | null = null;
        if (map) {
          let bestD = 54;
          for (const sp of map.staticProps) {
            const def = getPropDef(sp.defId);
            if (tinyOnly && def.size !== 'tiny' && def.size !== 'small') continue;
            const clickD = Math.hypot(sp.x - wp.x, sp.y - wp.y);
            const playerD = Math.hypot(sp.x - me.x, sp.y - me.y);
            if (clickD < bestD && playerD <= 106) {
              bestD = clickD;
              clickedUid = sp.uid;
            }
          }
        }
        triggerAction('morph', clickedUid);
      }
    }
  };

  const me = hud.me;
  const myPropDef = me ? getPropDef(me.pd) : null;
  const hpPct = me ? Math.max(0, Math.min(100, (me.hp / Math.max(1, me.mhp)) * 100)) : 100;
  const sortedScores = useMemo(
    () => [...hud.players].sort((a, b) => b.sc - a.sc),
    [hud.players]
  );

  return (
    <div className="ph-root">
      {/* Top Studio Bar */}
      <header className="ph-topbar">
        <div className="ph-top-group">
          <span className={`ph-badge ${me?.role === 'seeker' ? 'is-seeker' : me?.role === 'hider' ? 'is-hider' : 'is-spec'}`}>
            {me?.role === 'seeker' ? (
              <><Crosshair size={12} /> Seeker</>
            ) : me?.role === 'hider' ? (
              <><Shield size={12} /> Hider</>
            ) : (
              <><Eye size={12} /> Spectating</>
            )}
          </span>
          <span className="ph-badge">
            <MapPin size={12} /> {hud.map}
          </span>
          <span className="ph-badge" style={{ color: '#FDE68A' }}>
            {hud.mode} • R{hud.round}
          </span>
        </div>

        {/* Center Phase + Timer */}
        <div className="ph-timer-cluster">
          <span className={`ph-phase-label ${hud.phase === 'hide' ? 'is-hide' : 'is-hunt'}`}>
            {hud.phase === 'hide' ? 'HIDE PHASE' : hud.phase === 'hunt' ? 'HUNT PHASE' : 'ROUND END'}
          </span>
          <span className={`ph-timer-val ${hud.phaseLeft <= 15 && hud.phase !== 'round_end' ? 'is-urgent' : ''}`}>
            {formatTime(hud.phaseLeft)}
          </span>
          <span className="ph-count-chip" title="Alive Hiders vs Seekers">
            <span style={{ color: '#34D399' }}>{hud.aliveHiders}H</span>
            <span style={{ opacity: 0.4 }}>/</span>
            <span style={{ color: '#FB7185' }}>{hud.seekers}S</span>
          </span>
        </div>

        {/* Right Controls */}
        <div className="ph-top-group">
          {room.isHost && hud.phase === 'hide' && (
            <button type="button" className="ph-btn is-amber" onClick={handleSkipHide}>
              <SkipForward size={13} /> Start Hunt
            </button>
          )}
          {room.isHost && (
            <button
              type="button"
              className="ph-btn"
              title="Pick preferred role for next round (restarts round)"
              onClick={handleCycleRolePref}
            >
              <RefreshCw size={12} /> Role: {hostRolePref.toUpperCase()}
            </button>
          )}
          {room.isHost && (
            <button type="button" className="ph-btn is-emerald" onClick={handleHostNextRound}>
              <RotateCcw size={13} /> Rematch
            </button>
          )}
          <button
            type="button"
            className="ph-btn"
            aria-label={muted ? 'Unmute SFX' : 'Mute SFX'}
            onClick={toggleMute}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          {room.isHost && (
            <button type="button" className="ph-btn" onClick={onExitToLobby}>
              <ArrowLeft size={13} /> Lobby
            </button>
          )}
          <button type="button" className="ph-btn is-danger" onClick={onLeaveRoom}>
            <LogOut size={13} /> Leave
          </button>
        </div>
      </header>

      {/* Main Blueprint Canvas Arena */}
      <div className="ph-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className={`ph-canvas ${me?.role === 'hider' ? 'is-hider' : ''}`}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onContextMenu={(e) => e.preventDefault()}
        />

        {/* Top-Left Compact Live Feed */}
        {feed.length > 0 && (
          <div className="ph-feed-float">
            {feed.map((item) => (
              <div
                key={item.id}
                className={`ph-feed-item ${item.tone === 'alert' ? 'is-alert' : item.tone === 'gold' ? 'is-gold' : ''}`}
              >
                {item.text}
              </div>
            ))}
          </div>
        )}

        {/* Top-Right Compact Live Scoreboard */}
        <aside className="ph-scores-float" aria-label="Live scoreboard">
          {sortedScores.slice(0, 8).map((p) => (
            <div
              key={p.id}
              className={`ph-score-row ${p.id === room.selfPlayerId ? 'is-me' : ''} ${!p.al ? 'is-out' : ''}`}
            >
              <span className="ph-score-name">
                <span className="ph-dot" style={{ background: p.role === 'seeker' ? '#FB7185' : p.color }} />
                {p.name}
              </span>
              <span className="ph-score-val">{p.sc}</span>
            </div>
          ))}
        </aside>

        {/* Active Seeker Radar Distance Callout */}
        {hud.nearestRadar && me?.role === 'seeker' && (
          <div className="ph-radar-chip">
            <Radar size={14} color="#38BDF8" />
            NEAREST HIDER ~{hud.nearestRadar.meters}m {hud.nearestRadar.dir}
          </div>
        )}

        {/* Dramatic Event Flash */}
        {bannerText && <div className="ph-banner-flash">{bannerText}</div>}

        {/* Seeker Blindfold Shutter during Hide Phase */}
        {hud.phase === 'hide' && me?.role === 'seeker' && (
          <div className="ph-blindfold">
            <div className="ph-phase-label is-hide" style={{ fontSize: '0.82rem' }}>
              BLINDFOLD ACTIVE — PROPS ARE HIDING
            </div>
            <div className="ph-blindfold-num">{Math.ceil(hud.phaseLeft)}</div>
            <p style={{ margin: 0, maxWidth: 420, fontSize: '0.88rem', color: '#B2CFC9' }}>
              Wait inside the bay while Hiders disguise themselves across <strong style={{ color: '#F2FAF8' }}>{hud.map}</strong>.
              Missing real props costs <strong style={{ color: '#FB7185' }}>-12 HP</strong>!
            </p>
            {room.isHost && (
              <button type="button" className="ph-btn is-amber" style={{ marginTop: 6 }} onClick={handleSkipHide}>
                <SkipForward size={14} /> Release Seekers Now
              </button>
            )}
          </div>
        )}

        {/* Round End Awards & Standings Modal */}
        {hud.phase === 'round_end' && hud.summary && (
          <div className="ph-summary-overlay">
            <div className="ph-summary-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
                <div>
                  <div className="ph-phase-label" style={{ color: hud.summary.winner === 'hiders' ? '#34D399' : '#FB7185' }}>
                    ROUND {hud.summary.roundNumber} COMPLETE • {hud.summary.winner === 'hiders' ? 'PROPS SURVIVED' : 'VENUE CLEARED'}
                  </div>
                  <h2 style={{ margin: '4px 0 0', fontFamily: 'var(--font-display)', fontSize: '1.8rem', fontWeight: 900 }}>
                    {hud.summary.winner === 'hiders' ? 'Hiders Win!' : 'Seekers Win!'}
                  </h2>
                  <div style={{ fontSize: '0.84rem', color: '#B2CFC9', marginTop: 2 }}>{hud.summary.reason}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {room.isHost && (
                    <button type="button" className="ph-btn is-emerald" style={{ padding: '9px 16px', fontSize: '0.85rem' }} onClick={handleHostNextRound}>
                      <RotateCcw size={15} /> Next Round
                    </button>
                  )}
                  {room.isHost && (
                    <button type="button" className="ph-btn" style={{ padding: '9px 14px' }} onClick={onExitToLobby}>
                      Back to Lobby
                    </button>
                  )}
                </div>
              </div>

              {/* Funny Round Awards */}
              {hud.summary.awards.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#7A9B95', marginBottom: 8, letterSpacing: '0.1em' }}>
                    <Trophy size={13} color="#FBBF24" /> ROUND AWARDS
                  </div>
                  <div className="ph-awards-grid">
                    {hud.summary.awards.map((a) => (
                      <div key={a.id} className="ph-award-box">
                        <div className="ph-award-title">{a.title}</div>
                        <div className="ph-award-name" style={{ color: a.winnerColor }}>{a.winnerName}</div>
                        <div className="ph-award-stat">{a.statText}</div>
                        <div className="ph-award-quip">{a.quip}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Standings */}
              <div className="ph-standings">
                {sortedScores.map((p, idx) => (
                  <div key={p.id} className="ph-standing-pill">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', color: '#7A9B95' }}>#{idx + 1}</span>
                      <span className="ph-dot" style={{ background: p.color }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                    </span>
                    <strong className="ph-score-val">{p.sc}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Diegetic Action Dock */}
      <footer className="ph-dock">
        <div className="ph-hp-wrap">
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', fontWeight: 800, color: '#B2CFC9' }}>
            HP
          </span>
          <div className="ph-hp-track">
            <div
              className={`ph-hp-fill ${hpPct < 35 ? 'is-low' : hpPct < 65 ? 'is-mid' : ''}`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', fontWeight: 800, minWidth: 46, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {me ? `${me.hp}/${me.mhp}` : '--'}
          </span>
        </div>

        {/* Role-Specific Controls & Live Cooldowns */}
        {me?.role === 'hider' ? (
          <div className="ph-key-row">
            <button type="button" className="ph-action-pill" onClick={() => triggerAction('morph', null)}>
              <span className="ph-keycap">E / LMB</span> Morph
            </button>
            <button
              type="button"
              className={`ph-action-pill ${me.lk ? 'is-active' : ''}`}
              onClick={() => triggerAction('lock')}
            >
              <span className="ph-keycap">SPACE</span> {me.lk ? 'Locked' : 'Lock'}
            </button>
            <button
              type="button"
              className={`ph-action-pill ${me.tc > 0 ? 'is-cd' : ''}`}
              disabled={me.tc > 0}
              onClick={() => triggerAction('taunt')}
            >
              <span className="ph-keycap">Q</span>
              <Sparkles size={12} color="#34D399" />
              {me.tc > 0 ? `${me.tc.toFixed(1)}s` : 'Whistle +50'}
            </button>
            <button type="button" className="ph-action-pill" onClick={() => triggerAction('rotate')}>
              <span className="ph-keycap">R</span> Rotate
            </button>
            <button type="button" className="ph-action-pill" onClick={() => triggerAction('door')}>
              <span className="ph-keycap">F</span> Door
            </button>
          </div>
        ) : me?.role === 'seeker' ? (
          <div className="ph-key-row">
            <div className="ph-action-pill">
              <span className="ph-keycap">WASD</span> Move
            </div>
            <button type="button" className={`ph-action-pill ${me.fc > 0 ? 'is-cd' : ''}`} onClick={() => triggerAction('fire')}>
              <span className="ph-keycap">LMB</span> Tag Blaster
            </button>
            <button
              type="button"
              className={`ph-action-pill ${me.rc > 0 ? 'is-cd' : ''}`}
              disabled={me.rc > 0}
              onClick={() => triggerAction('radar')}
            >
              <span className="ph-keycap">RMB</span>
              <Radar size={12} color="#38BDF8" />
              {me.rc > 0 ? `${me.rc.toFixed(1)}s` : 'Radar Pulse'}
            </button>
            <button type="button" className="ph-action-pill" onClick={() => triggerAction('door')}>
              <span className="ph-keycap">F</span> Door
            </button>
          </div>
        ) : (
          <div className="ph-key-row">
            <span className="ph-action-pill">Spectating remaining players • Next round starts automatically when Host clicks Rematch</span>
          </div>
        )}

        {/* Current Disguise Preview / Score Chip */}
        <div className="ph-top-group">
          {me?.role === 'hider' && myPropDef && (
            <div className="ph-prop-chip">
              <PropPreviewCanvas propDefId={me.pd} />
              <div>
                <div>{myPropDef.label}</div>
                <div style={{ fontSize: '0.62rem', fontFamily: 'var(--font-mono)', color: '#7A9B95', textTransform: 'uppercase' }}>
                  {myPropDef.size} • {Math.round(myPropDef.speedMult * 100)}% SPD
                  {hud.autoTaunt && hud.phase === 'hunt' ? ` • ♪${Math.max(0, Math.ceil(me.at))}s` : ''}
                </div>
              </div>
            </div>
          )}
          <div className="ph-count-chip" style={{ color: '#FDE68A' }}>
            SCORE {me?.sc ?? 0}
          </div>
        </div>
      </footer>
    </div>
  );
};
