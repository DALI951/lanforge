import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Droplet,
  Flame,
  Flag,
  HelpCircle,
  LogOut,
  Magnet,
  Map as MapIcon,
  RotateCcw,
  Shield,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
  FastForward
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { DriftAudioEngine } from './audio';
import { DriftRenderer } from './renderer';
import {
  DriftSimulation,
  EMPTY_INPUT,
  generatePaceGhost,
  hydrateCarFromSnapshot,
  loadGhostReplay
} from './simulation';
import { getTrackById, listTrackMeta } from './tracks';
import {
  DRIFT_TIER_1,
  DRIFT_TIER_2,
  DRIFT_TIER_3
} from './physics';
import {
  decodeInputMask,
  encodeInputMask,
  type CarState,
  type CupStandingEntry,
  type EmpWave,
  type GadgetKind,
  type GameEventPacket,
  type GhostReplay,
  type HostSnapshotPacket,
  type InputState,
  type OilHazard,
  type PickupState,
  type RaceConfig,
  type RacePhase,
  type RacerPacket,
  type TrackId
} from './types';

function formatTimerMs(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const mins = Math.floor(clamped / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const centis = Math.floor((clamped % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function ordinal(pos: number): string {
  if (pos === 1) return '1st';
  if (pos === 2) return '2nd';
  if (pos === 3) return '3rd';
  return `${pos}th`;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

interface SnapshotFrame {
  receivedAt: number;
  snap: HostSnapshotPacket;
}

interface HudState {
  phase: RacePhase;
  trackId: TrackId;
  trackName: string;
  trackTheme: string;
  mode: string;
  cupIndex: number;
  cupTotal: number;
  position: number;
  totalCars: number;
  lap: number;
  totalLaps: number;
  speedKmh: number;
  raceTimeMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  driftCharge: number;
  driftTier: 0 | 1 | 2 | 3;
  nitro: number;
  nitroActive: boolean;
  gadget: GadgetKind | null;
  shieldTimer: number;
  magnetTimer: number;
  empSlowTimer: number;
  wrongWay: boolean;
  eliminated: boolean;
  countdownRemaining: number;
  knockoutTimer: number;
  postLeaderTimer: number | null;
  banner: { text: string; color: string } | null;
  overallBestCarId: string | null;
  overallBestLapMs: number | null;
  standings: CarState[];
  cupStandings: CupStandingEntry[];
}

const GADGET_META: Record<GadgetKind, { label: string; color: string; hint: string }> = {
  oil: { label: 'OIL SLICK', color: '#A78BFA', hint: 'Spins pursuers' },
  emp: { label: 'EMP PULSE', color: '#38BDF8', hint: 'Shockwave slow' },
  shield: { label: 'SHIELD', color: '#34D399', hint: 'Deflect & ram' },
  magnet: { label: 'MAGNET', color: '#FACC15', hint: 'Draft boost' }
};

export const StageComponent: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<DriftAudioEngine | null>(null);
  const rendererRef = useRef<DriftRenderer | null>(null);
  const simRef = useRef<DriftSimulation | null>(null);

  const localInputRef = useRef<InputState>({ ...EMPTY_INPUT });
  const remoteInputsRef = useRef<Map<string, InputState>>(new Map());
  const snapshotsRef = useRef<SnapshotFrame[]>([]);
  const lastClientRaceIdRef = useRef<number>(-1);
  const lastSentMaskRef = useRef<number>(0);
  const lastSentAtRef = useRef<number>(0);
  const inputSeqRef = useRef<number>(0);

  const showMinimapRef = useRef(true);
  const wideCameraRef = useRef(false);
  const roomRef = useRef(room);
  roomRef.current = room;

  const [muted, setMuted] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [wideCamera, setWideCamera] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [nextTrackId, setNextTrackId] = useState<TrackId>('neon-bay');
  const [bannerState, setBannerState] = useState<{ text: string; color: string; until: number } | null>(null);
  const bannerRef = useRef<{ text: string; color: string; until: number } | null>(null);

  const [hud, setHud] = useState<HudState>(() => {
    const tr = getTrackById('neon-bay');
    return {
      phase: 'countdown',
      trackId: tr.id,
      trackName: tr.name,
      trackTheme: tr.theme,
      mode: room.mode,
      cupIndex: 0,
      cupTotal: 4,
      position: 1,
      totalCars: Math.max(1, room.players.length),
      lap: 1,
      totalLaps: Number(room.settings.laps ?? 4),
      speedKmh: 0,
      raceTimeMs: 0,
      currentLapMs: 0,
      bestLapMs: null,
      driftCharge: 0,
      driftTier: 0,
      nitro: 50,
      nitroActive: false,
      gadget: null,
      shieldTimer: 0,
      magnetTimer: 0,
      empSlowTimer: 0,
      wrongWay: false,
      eliminated: false,
      countdownRemaining: 3.2,
      knockoutTimer: 20,
      postLeaderTimer: null,
      banner: null,
      overallBestCarId: null,
      overallBestLapMs: null,
      standings: [],
      cupStandings: []
    };
  });

  const allTracks = listTrackMeta();

  const triggerBanner = (text: string, color: string, durationMs = 1700) => {
    const b = { text, color, until: performance.now() + durationMs };
    bannerRef.current = b;
    setBannerState(b);
  };

  useEffect(() => {
    showMinimapRef.current = showMinimap;
  }, [showMinimap]);

  useEffect(() => {
    wideCameraRef.current = wideCamera;
  }, [wideCamera]);

  // Keep host simulation synced with player disconnect/rejoin state without losing Cup points
  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.syncLobbyPlayers(room.players);
      for (const p of room.players) {
        if (p.disconnected) {
          remoteInputsRef.current.delete(p.id);
        }
      }
    }
  }, [room.isHost, room.players]);

  useEffect(() => {
    const audio = new DriftAudioEngine();
    const renderer = new DriftRenderer();
    audioRef.current = audio;
    rendererRef.current = renderer;
    setMuted(audio.isMuted());

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const handleGameEvent = (ev: GameEventPacket) => {
      const selfId = roomRef.current.selfPlayerId;
      const isMine = !ev.cid || ev.cid === selfId;

      if (ev.k === 'reset') {
        renderer.clearSkidsAndFx();
        if (ev.txt) setNextTrackId(ev.txt as TrackId);
        return;
      }

      if (ev.k === 'countdown') {
        audio.playEvent('countdown');
        return;
      }
      if (ev.k === 'go') {
        audio.playEvent('go');
        triggerBanner('GO!', '#22C55E', 1100);
        return;
      }
      if (ev.k === 'final-lap' && isMine) {
        audio.playEvent('final-lap');
        triggerBanner('FINAL LAP!', '#F43F5E', 2000);
        return;
      }
      if (ev.k === 'lap' && isMine) {
        audio.playEvent('lap');
        triggerBanner(`LAP ${ev.val ?? ''}`, '#38BDF8', 1300);
        return;
      }
      if (ev.k === 'eliminated') {
        audio.playEvent('eliminated');
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('eliminated', ev.x, ev.y);
          renderer.addShake(10);
        }
        triggerBanner(
          ev.cid === selfId ? 'ELIMINATED!' : `${ev.txt ?? 'RACER'} KNOCKED OUT`,
          '#F43F5E',
          2200
        );
        return;
      }
      if (ev.k === 'finish') {
        if (ev.txt === 'RACE_OVER') {
          audio.playEvent('finish');
        } else if (ev.cid === selfId) {
          audio.playEvent('finish');
          triggerBanner(`FINISHED ${ordinal(ev.val ?? 1)}!`, '#FACC15', 2400);
          if (ev.x !== undefined && ev.y !== undefined) {
            renderer.spawnEventParticles('confetti', ev.x, ev.y);
          }
        }
        return;
      }

      // World particles & SFX
      if (ev.k === 'bump') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('bump', ev.x, ev.y, ev.val ?? 0.6);
        }
        if (isMine || (ev.val ?? 0) > 0.45) {
          audio.playEvent('bump', ev.val ?? 0.6);
          if (isMine) renderer.addShake(3.5 * (ev.val ?? 0.5));
        }
      } else if (ev.k === 'wall') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('wall', ev.x, ev.y, ev.val ?? 0.5);
        }
        if (isMine) {
          audio.playEvent('wall', ev.val ?? 0.5);
          renderer.addShake(2.5 * (ev.val ?? 0.5));
        }
      } else if (ev.k === 'drift-release') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('drift-release', ev.x, ev.y, ev.val ?? 1);
        }
        if (isMine) {
          audio.playEvent('drift-release', ev.val ?? 1);
          renderer.addShake(2 + (ev.val ?? 1) * 1.8);
        }
      } else if (ev.k === 'nitro' && isMine) {
        audio.playEvent('nitro');
        renderer.addShake(3.5);
      } else if (ev.k === 'pad-boost' && isMine) {
        audio.playEvent('pad-boost');
        renderer.addShake(4);
      } else if (ev.k === 'jump') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('jump', ev.x, ev.y);
        }
        if (isMine) audio.playEvent('jump');
      } else if (ev.k === 'land') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('land', ev.x, ev.y);
        }
        if (isMine) {
          audio.playEvent('land');
          renderer.addShake(3.5);
        }
      } else if (ev.k === 'emp') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('emp', ev.x, ev.y);
        }
        audio.playEvent('emp');
        renderer.addShake(7);
      } else if (ev.k === 'oil-spin') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('oil-spin', ev.x, ev.y);
        }
        if (isMine) {
          audio.playEvent('oil-spin');
          renderer.addShake(5);
        }
      } else if (ev.k === 'oil-drop' && isMine) {
        audio.playEvent('oil-drop');
      } else if (ev.k === 'shield' && isMine) {
        audio.playEvent('shield');
      } else if (ev.k === 'magnet' && isMine) {
        audio.playEvent('magnet');
      } else if (ev.k === 'pickup') {
        if (ev.x !== undefined && ev.y !== undefined) {
          renderer.spawnEventParticles('pickup', ev.x, ev.y, 1, '#FACC15');
        }
        if (isMine) audio.playEvent('pickup');
      }
    };

    const sendPacket = (payload: RacerPacket) => {
      try {
        window.lanforge?.lan?.sendGamePacket?.(payload);
      } catch {
        // Standalone / preview fallback
      }
    };

    // Host creates the authoritative simulation
    if (room.isHost) {
      const sim = new DriftSimulation(room, (ev) => {
        handleGameEvent(ev);
        sendPacket(ev);
      });
      simRef.current = sim;
      setNextTrackId(sim.state.track.id);
    }

    // Subscribe to incoming LAN game packets
    const unsubPacket =
      window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
        const pkt = payload as RacerPacket | undefined;
        if (!pkt || typeof pkt !== 'object' || !('t' in pkt)) return;

        if (pkt.t === 'inp' && roomRef.current.isHost) {
          if (fromId === roomRef.current.selfPlayerId) return;
          remoteInputsRef.current.set(fromId, decodeInputMask(pkt.m));
        } else if (pkt.t === 'snap' && !roomRef.current.isHost) {
          if (pkt.rid !== lastClientRaceIdRef.current) {
            lastClientRaceIdRef.current = pkt.rid;
            snapshotsRef.current = [];
            renderer.clearSkidsAndFx();
            setNextTrackId(pkt.tid);
          }
          snapshotsRef.current.push({ receivedAt: performance.now(), snap: pkt });
          if (snapshotsRef.current.length > 8) snapshotsRef.current.shift();
        } else if (pkt.t === 'ev' && !roomRef.current.isHost) {
          handleGameEvent(pkt);
        }
      }) ?? (() => {});

    // Keyboard controls
    const setKey = (code: string, down: boolean) => {
      const inp = localInputRef.current;
      switch (code) {
        case 'KeyW':
        case 'ArrowUp':
          inp.throttle = down;
          return true;
        case 'KeyS':
        case 'ArrowDown':
          inp.brake = down;
          return true;
        case 'KeyA':
        case 'ArrowLeft':
          inp.left = down;
          return true;
        case 'KeyD':
        case 'ArrowRight':
          inp.right = down;
          return true;
        case 'Space':
          inp.drift = down;
          return true;
        case 'ShiftLeft':
        case 'ShiftRight':
          inp.nitro = down;
          return true;
        case 'KeyE':
        case 'Enter':
          inp.gadget = down;
          return true;
        default:
          return false;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      audio.unlock();
      if (e.code === 'KeyM') {
        setMuted(audio.toggleMute());
        return;
      }
      if (e.code === 'KeyC') {
        setWideCamera((prev) => !prev);
        return;
      }
      if (e.code === 'KeyR' && roomRef.current.isHost && simRef.current) {
        const ph = simRef.current.state.phase;
        if (ph === 'finished' || ph === 'cup_intermission' || simRef.current.state.config.mode === 'Pure Drift Time Trial') {
          renderer.clearSkidsAndFx();
          simRef.current.restartRace(roomRef.current);
          sendPacket(simRef.current.buildSnapshot());
        }
        return;
      }
      if (setKey(e.code, true)) {
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      setKey(e.code, false);
    };

    const onBlur = () => {
      localInputRef.current = { ...EMPTY_INPUT };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // Main 60-144Hz loop (Host steps 60Hz fixed physics + broadcasts 30Hz snapshots)
    let rafId = 0;
    let lastFrameTime = performance.now();
    let simAccumulator = 0;
    let lastSnapSent = 0;
    let lastHudSync = 0;
    const FIXED_DT = 1 / 60;

    const frame = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      const curRoom = roomRef.current;
      const selfId = curRoom.selfPlayerId;

      // Client sends input packets when changed or every 50ms heartbeat
      if (!curRoom.isHost) {
        const mask = encodeInputMask(localInputRef.current);
        if (mask !== lastSentMaskRef.current || now - lastSentAtRef.current >= 50) {
          lastSentMaskRef.current = mask;
          lastSentAtRef.current = now;
          sendPacket({ t: 'inp', seq: ++inputSeqRef.current, m: mask });
        }
      }

      let renderTrack = getTrackById('neon-bay');
      let renderCars: CarState[] = [];
      let renderOils: OilHazard[] = [];
      let renderEmps: EmpWave[] = [];
      let renderPickups: PickupState[] = [];
      let renderPhase: RacePhase = 'countdown';
      let renderRaceTimeMs = 0;
      let renderConfig: RaceConfig = {
        mode: 'Grand Prix Cup',
        laps: 4,
        trackPack: 'Cyber City',
        weaponsEnabled: true,
        cupTracks: ['neon-bay', 'kyoto-switch', 'studio-desk', 'mirage-dune'],
        cupIndex: 0
      };
      let renderCountdown = 3.2;
      let renderKnockout = 20;
      let renderPostLeader: number | null = null;
      let renderCup: CupStandingEntry[] = [];
      let renderOverallBestCarId: string | null = null;
      let renderOverallBestLapMs: number | null = null;
      let renderGhost: GhostReplay | null = null;

      if (curRoom.isHost && simRef.current) {
        const sim = simRef.current;
        simAccumulator += rawDt;
        const inputs = new Map(remoteInputsRef.current);
        inputs.set(selfId, localInputRef.current);

        while (simAccumulator >= FIXED_DT) {
          sim.step(FIXED_DT, inputs, selfId);
          simAccumulator -= FIXED_DT;
        }

        if (now - lastSnapSent >= 33) {
          lastSnapSent = now;
          sendPacket(sim.buildSnapshot());
        }

        const st = sim.state;
        renderTrack = st.track;
        renderCars = st.cars;
        renderOils = st.oils;
        renderEmps = st.emps;
        renderPickups = st.pickups;
        renderPhase = st.phase;
        renderRaceTimeMs = st.raceTimeMs;
        renderConfig = st.config;
        renderCountdown = st.countdownRemaining;
        renderKnockout = st.knockoutTimer;
        renderPostLeader = st.postLeaderTimer;
        renderCup = st.cupStandings;
        renderOverallBestCarId = st.overallBestCarId;
        renderOverallBestLapMs = st.overallBestLapMs;
        renderGhost = st.ghostReplay;
      } else {
        // Client buffered snapshot interpolation (~48ms buffer)
        const buf = snapshotsRef.current;
        if (buf.length > 0) {
          const targetTime = now - 48;
          let f0 = buf[0];
          let f1 = buf[buf.length - 1];
          for (let i = 0; i < buf.length - 1; i++) {
            if (buf[i].receivedAt <= targetTime && buf[i + 1].receivedAt >= targetTime) {
              f0 = buf[i];
              f1 = buf[i + 1];
              break;
            }
          }
          const span = Math.max(1, f1.receivedAt - f0.receivedAt);
          const u = f0 === f1 ? 1 : Math.max(0, Math.min(1.2, (targetTime - f0.receivedAt) / span));
          const latest = f1.snap;
          renderTrack = getTrackById(latest.tid);
          renderPhase = latest.ph;
          renderRaceTimeMs = latest.rt;
          renderConfig = latest.cfg;
          renderCountdown = latest.cd;
          renderKnockout = latest.kt;
          renderPostLeader = latest.plt;
          renderCup = latest.cup;
          renderOverallBestCarId = latest.obc;
          renderOverallBestLapMs = latest.obl;
          if (renderConfig.mode === 'Pure Drift Time Trial') {
            renderGhost = loadGhostReplay(renderTrack.id) ?? generatePaceGhost(renderTrack, renderConfig.laps);
          }

          const map0 = new Map(f0.snap.cars.map((c) => [c.id, c]));
          renderCars = latest.cars.map((c1, idx) => {
            const hydrated = hydrateCarFromSnapshot(c1, idx);
            const c0 = map0.get(c1.id);
            if (c0 && Math.hypot(c1.x - c0.x, c1.y - c0.y) < 350) {
              const alpha = Math.min(1, u);
              hydrated.x = c0.x + (c1.x - c0.x) * alpha;
              hydrated.y = c0.y + (c1.y - c0.y) * alpha;
              hydrated.vx = c0.vx + (c1.vx - c0.vx) * alpha;
              hydrated.vy = c0.vy + (c1.vy - c0.vy) * alpha;
              hydrated.totalSpeed = Math.hypot(hydrated.vx, hydrated.vy);
              hydrated.angle = lerpAngle(c0.a, c1.a, alpha);
              hydrated.slipAngle = lerpAngle(c0.sl, c1.sl, alpha);
              hydrated.steerVisual = c0.sv + (c1.sv - c0.sv) * alpha;
              hydrated.airHeight = c0.ah + (c1.ah - c0.ah) * alpha;
            }
            return hydrated;
          });
          renderOils = latest.oils.map((o) => ({
            id: o.id,
            ownerId: '',
            x: o.x,
            y: o.y,
            radius: o.r,
            life: o.l,
            maxLife: o.ml
          }));
          renderEmps = latest.emps.map((e) => ({
            id: e.id,
            ownerId: '',
            x: e.x,
            y: e.y,
            radius: e.r,
            maxRadius: e.mr,
            age: e.ag,
            duration: e.du
          }));
          renderPickups = latest.pks.map((p) => ({
            id: p.id,
            padId: p.id,
            x: p.x,
            y: p.y,
            active: p.act === 1,
            respawnTimer: 0
          }));
        }
      }

      // Draw Canvas
      const cv = canvasRef.current;
      if (cv && renderCars.length > 0) {
        const rect = cv.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) {
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const tw = Math.round(rect.width * dpr);
          const th = Math.round(rect.height * dpr);
          if (cv.width !== tw || cv.height !== th) {
            cv.width = tw;
            cv.height = th;
          }
          const ctx = cv.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.scale(dpr, dpr);
            renderer.render(ctx, rect.width, rect.height, {
              track: renderTrack,
              cars: renderCars,
              oils: renderOils,
              emps: renderEmps,
              pickups: renderPickups,
              ghostReplay: renderGhost,
              raceTimeMs: renderRaceTimeMs,
              selfCarId: selfId,
              showMinimap: showMinimapRef.current,
              wideCamera: wideCameraRef.current,
              reducedMotion,
              nowSec: now / 1000,
              dt: rawDt
            });
            ctx.restore();
          }
        }
      }

      // Update continuous engine + tire screech audio
      const me = renderCars.find((c) => c.id === selfId);
      audio.updateContinuous({
        active: Boolean(me && renderPhase === 'racing' && !me.eliminated && !me.finished),
        speedRatio: me ? Math.abs(me.speed) / 510 : 0,
        driftIntensity:
          me && me.airHeight < 0.05 && (me.drifting || Math.abs(me.slipAngle) > 0.24)
            ? Math.min(1, Math.abs(me.slipAngle) * 1.45)
            : 0,
        boosting: Boolean(me && (me.nitroActive || me.miniTurboTimer > 0)),
        airborne: Boolean(me && me.airHeight > 0.06)
      });

      // Throttled HUD React sync (~12.5Hz)
      if (now - lastHudSync >= 80) {
        lastHudSync = now;
        const activeBanner =
          bannerRef.current && bannerRef.current.until > now ? bannerRef.current : null;
        if (!activeBanner && bannerRef.current) {
          bannerRef.current = null;
          setBannerState(null);
        }
        const sortedStandings = [...renderCars].sort((a, b) => a.position - b.position);
        const splitFlash = simRef.current?.state.splitFlash;
        const splitActive =
          splitFlash && performance.now() - splitFlash.timestamp < 2600
            ? { text: splitFlash.label, color: splitFlash.deltaMs <= 0 ? '#34D399' : '#FB7185' }
            : null;

        setHud({
          phase: renderPhase,
          trackId: renderTrack.id,
          trackName: renderTrack.name,
          trackTheme: renderTrack.theme,
          mode: renderConfig.mode,
          cupIndex: renderConfig.cupIndex,
          cupTotal: renderConfig.cupTracks.length,
          position: me?.position ?? 1,
          totalCars: renderCars.length,
          lap: Math.min(renderConfig.laps, me?.lap ?? 1),
          totalLaps: renderConfig.laps,
          speedKmh: Math.round((me ? Math.abs(me.speed) : 0) * 0.34),
          raceTimeMs: renderRaceTimeMs,
          currentLapMs: me?.currentLapMs ?? 0,
          bestLapMs: me?.bestLapMs ?? null,
          driftCharge: me?.driftCharge ?? 0,
          driftTier: me?.driftTier ?? 0,
          nitro: me?.nitro ?? 0,
          nitroActive: Boolean(me?.nitroActive || (me?.miniTurboTimer ?? 0) > 0),
          gadget: me?.gadget ?? null,
          shieldTimer: me?.shieldTimer ?? 0,
          magnetTimer: me?.magnetTimer ?? 0,
          empSlowTimer: me?.empSlowTimer ?? 0,
          wrongWay: Boolean(me?.wrongWay),
          eliminated: Boolean(me?.eliminated),
          countdownRemaining: renderCountdown,
          knockoutTimer: renderKnockout,
          postLeaderTimer: renderPostLeader,
          banner: activeBanner ? { text: activeBanner.text, color: activeBanner.color } : splitActive,
          overallBestCarId: renderOverallBestCarId,
          overallBestLapMs: renderOverallBestLapMs,
          standings: sortedStandings,
          cupStandings: renderCup
        });
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      unsubPacket();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      audio.dispose();
    };
  }, [room.roomId, room.isHost, room.selfPlayerId]);

  const handleToggleMute = () => {
    const a = audioRef.current;
    if (!a) return;
    a.unlock();
    setMuted(a.toggleMute());
  };

  const handleHostRematch = (opts?: { trackId?: TrackId; nextCupTrack?: boolean; freshCup?: boolean }) => {
    if (!room.isHost || !simRef.current) return;
    audioRef.current?.unlock();
    rendererRef.current?.clearSkidsAndFx();
    simRef.current.restartRace(roomRef.current, opts);
    window.lanforge?.lan?.sendGamePacket?.(simRef.current.buildSnapshot());
  };

  const driftFillPct = Math.min(100, (hud.driftCharge / DRIFT_TIER_3) * 100);
  const driftBarColor =
    hud.driftTier >= 3 ? '#F43F5E' : hud.driftTier === 2 ? '#F59E0B' : hud.driftTier === 1 ? '#38BDF8' : '#64748B';
  const showOverlay = hud.phase === 'finished' || hud.phase === 'cup_intermission';
  const countdownDigit = Math.ceil(hud.countdownRemaining);

  return (
    <div
      className="dr-root"
      onPointerDown={() => audioRef.current?.unlock()}
    >
      <style>{`
        .dr-root {
          position: relative;
          width: 100%;
          height: calc(100dvh - 94px);
          min-height: 540px;
          border-radius: 18px;
          overflow: hidden;
          background: #060911;
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 24px 60px rgba(0, 0, 0, 0.5);
          font-family: var(--font-body);
          color: #F4F7FE;
          user-select: none;
        }
        .dr-canvas {
          width: 100%;
          height: 100%;
          display: block;
        }
        .dr-hud-layer {
          position: absolute;
          inset: 0;
          pointer-events: none;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 14px 16px;
        }
        .dr-row {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }
        .dr-glass {
          background: rgba(6, 10, 20, 0.78);
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 10px 28px rgba(0, 0, 0, 0.36);
          backdrop-filter: blur(10px);
          border-radius: 14px;
          pointer-events: auto;
        }
        .dr-pos-card {
          padding: 10px 16px;
          display: flex;
          align-items: center;
          gap: 16px;
        }
        .dr-pos-num {
          font-family: var(--font-display);
          font-size: 2.05rem;
          font-weight: 900;
          line-height: 0.95;
          letter-spacing: -0.02em;
          color: #F4F7FE;
        }
        .dr-pos-sub {
          font-family: var(--font-mono);
          font-size: 0.72rem;
          color: #94A3B8;
          margin-top: 2px;
        }
        .dr-divider {
          width: 1px;
          height: 36px;
          background: rgba(255, 255, 255, 0.12);
        }
        .dr-lap-label {
          font-family: var(--font-mono);
          font-size: 0.65rem;
          letter-spacing: 0.12em;
          color: #94A3B8;
        }
        .dr-lap-val {
          font-family: var(--font-display);
          font-size: 1.35rem;
          font-weight: 800;
          line-height: 1.05;
        }
        .dr-track-chip {
          margin-top: 6px;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 4px 10px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.72);
          border: 1px solid rgba(255, 255, 255, 0.12);
          font-family: var(--font-mono);
          font-size: 0.68rem;
          color: #CBD5E1;
          pointer-events: none;
        }
        .dr-center-stack {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          pointer-events: none;
        }
        .dr-status-pill {
          padding: 6px 14px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.84);
          border: 1px solid rgba(255, 255, 255, 0.18);
          font-family: var(--font-mono);
          font-size: 0.74rem;
          font-weight: 700;
          letter-spacing: 0.08em;
          display: inline-flex;
          align-items: center;
          gap: 8px;
        }
        .dr-toolbar {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: nowrap;
        }
        .dr-timer-box {
          padding: 8px 14px;
          text-align: right;
          margin-right: 4px;
        }
        .dr-timer-main {
          font-family: var(--font-mono);
          font-size: 1.24rem;
          font-weight: 700;
          line-height: 1.05;
          color: #F8FAFC;
        }
        .dr-timer-best {
          font-family: var(--font-mono);
          font-size: 0.66rem;
          color: #38BDF8;
        }
        .dr-icon-btn {
          appearance: none;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(12, 18, 34, 0.82);
          color: #E2E8F0;
          width: 36px;
          height: 36px;
          border-radius: 10px;
          display: grid;
          place-items: center;
          cursor: pointer;
          transition: transform 110ms ease-out, background-color 140ms, border-color 140ms;
          pointer-events: auto;
        }
        .dr-icon-btn:hover {
          background: rgba(255, 255, 255, 0.14);
          border-color: rgba(255, 255, 255, 0.28);
        }
        .dr-icon-btn:active {
          transform: scale(0.94);
        }
        .dr-icon-btn.is-danger {
          color: #FDA4AF;
          border-color: rgba(244, 63, 94, 0.36);
          background: rgba(244, 63, 94, 0.16);
        }
        .dr-icon-btn.is-active {
          color: #38BDF8;
          border-color: rgba(56, 189, 248, 0.48);
          background: rgba(56, 189, 248, 0.16);
        }
        .dr-countdown {
          position: absolute;
          top: 40%;
          left: 50%;
          transform: translate(-50%, -50%);
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          pointer-events: none;
        }
        .dr-lights {
          display: flex;
          gap: 12px;
          padding: 10px 18px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.86);
          border: 1px solid rgba(255, 255, 255, 0.16);
        }
        .dr-light-dot {
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: #1E293B;
          border: 2px solid rgba(255,255,255,0.16);
          transition: background-color 140ms, box-shadow 140ms;
        }
        .dr-light-dot.is-red {
          background: #F43F5E;
          box-shadow: 0 0 18px #F43F5E;
        }
        .dr-cd-num {
          font-family: var(--font-display);
          font-size: 4.8rem;
          font-weight: 900;
          line-height: 1;
          color: #FFFFFF;
          text-shadow: 0 8px 34px rgba(0, 0, 0, 0.72), 0 0 28px rgba(244, 63, 94, 0.65);
        }
        .dr-bottom-left {
          display: flex;
          align-items: flex-end;
          gap: 12px;
        }
        .dr-gadget-box {
          width: 82px;
          height: 82px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          padding: 6px;
        }
        .dr-telemetry {
          padding: 10px 14px;
          min-width: 248px;
          display: flex;
          flex-direction: column;
          gap: 7px;
        }
        .dr-speed-row {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
        }
        .dr-speed-num {
          font-family: var(--font-display);
          font-size: 1.75rem;
          font-weight: 900;
          line-height: 1;
        }
        .dr-bar-track {
          height: 8px;
          width: 100%;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
          overflow: hidden;
          position: relative;
        }
        .dr-bar-fill {
          height: 100%;
          border-radius: 999px;
          transition: width 70ms linear, background-color 110ms ease;
        }
        .dr-tier-ticks {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .dr-tier-tick {
          position: absolute;
          top: 0;
          bottom: 0;
          width: 1.5px;
          background: rgba(6, 9, 17, 0.72);
        }
        .dr-keys-strip {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 6px 10px;
          font-family: var(--font-mono);
          font-size: 0.65rem;
          color: #CBD5E1;
          border-radius: 10px;
          background: rgba(6, 10, 20, 0.76);
          border: 1px solid rgba(255, 255, 255, 0.11);
          pointer-events: auto;
        }
        .dr-kbd {
          background: rgba(255, 255, 255, 0.12);
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 4px;
          padding: 1px 5px;
          color: #FFFFFF;
          font-weight: 700;
        }
        .dr-banner {
          position: absolute;
          top: 22%;
          left: 50%;
          transform: translateX(-50%);
          font-family: var(--font-display);
          font-size: 2.35rem;
          font-weight: 900;
          letter-spacing: 0.04em;
          text-shadow: 0 6px 26px rgba(0, 0, 0, 0.75);
          pointer-events: none;
          white-space: nowrap;
        }
        .dr-tower {
          margin-top: 8px;
          width: 176px;
          padding: 6px 8px;
          display: flex;
          flex-direction: column;
          gap: 3px;
          pointer-events: none;
        }
        .dr-tower-row {
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 2px 6px;
          border-radius: 6px;
          font-family: var(--font-mono);
          font-size: 0.67rem;
          color: #CBD5E1;
        }
        .dr-tower-row.is-self {
          background: rgba(56, 189, 248, 0.18);
          color: #F8FAFC;
          font-weight: 700;
        }
        .dr-tower-row.is-out {
          opacity: 0.4;
          text-decoration: line-through;
        }
        .dr-modal-backdrop {
          position: absolute;
          inset: 0;
          background: rgba(6, 9, 17, 0.8);
          backdrop-filter: blur(8px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          pointer-events: auto;
          z-index: 10;
        }
        .dr-modal {
          width: min(760px, 100%);
          max-height: 92%;
          overflow-y: auto;
          background: linear-gradient(170deg, #121B30 0%, #0A101E 100%);
          border: 1px solid rgba(255, 255, 255, 0.16);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 30px 70px rgba(0, 0, 0, 0.65);
          border-radius: 20px;
          padding: 22px 24px;
        }
        .dr-podium {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          margin: 14px 0 16px;
        }
        .dr-pod-card {
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 14px;
          padding: 12px;
          text-align: center;
        }
        .dr-pod-card.is-first {
          background: linear-gradient(180deg, rgba(250, 204, 21, 0.16) 0%, rgba(255, 255, 255, 0.04) 100%);
          border-color: rgba(250, 204, 21, 0.45);
        }
        .dr-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.82rem;
        }
        .dr-table th {
          text-align: left;
          font-family: var(--font-mono);
          font-size: 0.66rem;
          letter-spacing: 0.1em;
          color: #94A3B8;
          padding: 6px 8px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.1);
        }
        .dr-table td {
          padding: 7px 8px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        }
        .dr-help-popover {
          position: absolute;
          top: 64px;
          right: 16px;
          width: 280px;
          padding: 14px 16px;
          z-index: 8;
        }
      `}</style>

      <canvas ref={canvasRef} className="dr-canvas" />

      <div className="dr-hud-layer">
        {/* Top Row: Position/Lap • Status • Timer/Actions */}
        <div className="dr-row">
          <div>
            <div className="dr-glass dr-pos-card">
              <div>
                <div className="dr-pos-num tabular">{ordinal(hud.position)}</div>
                <div className="dr-pos-sub tabular">OF {hud.totalCars}</div>
              </div>
              <div className="dr-divider" />
              <div>
                <div className="dr-lap-label">
                  {hud.mode === 'Knockout Elimination' ? 'SURVIVAL' : 'LAP'}
                </div>
                <div className="dr-lap-val tabular">
                  {hud.mode === 'Knockout Elimination'
                    ? `${hud.standings.filter((c) => !c.eliminated).length} LEFT`
                    : `${hud.lap} / ${hud.totalLaps}`}
                </div>
              </div>
            </div>

            <div className="dr-track-chip">
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: hud.trackTheme === 'Cyber City' ? '#38BDF8' : hud.trackTheme === 'Tabletop Desk' ? '#F59E0B' : '#F97316'
                }}
              />
              <span>{hud.trackName.toUpperCase()}</span>
              <span style={{ color: '#64748B' }}>•</span>
              <span>{hud.trackTheme.toUpperCase()}</span>
            </div>

            {hud.standings.length > 1 && (
              <div className="dr-glass dr-tower">
                {(() => {
                  const top = hud.standings.slice(0, 4);
                  const meEntry = hud.standings.find((c) => c.id === room.selfPlayerId);
                  const rows =
                    meEntry && meEntry.position > 4 ? [...top, meEntry] : top;
                  return rows.map((c) => (
                    <div
                      key={c.id}
                      className={`dr-tower-row ${c.id === room.selfPlayerId ? 'is-self' : ''} ${c.eliminated ? 'is-out' : ''}`}
                    >
                      <span className="tabular" style={{ width: 16, color: c.position === 1 ? '#FACC15' : '#94A3B8', fontWeight: 700 }}>
                        P{c.position}
                      </span>
                      <span style={{ width: 7, height: 7, borderRadius: 2, background: c.color, flexShrink: 0 }} />
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.name}
                      </span>
                      <span className="tabular" style={{ color: '#64748B', fontSize: '0.62rem' }}>
                        {c.eliminated ? 'OUT' : `L${Math.min(hud.totalLaps, c.lap)}`}
                      </span>
                    </div>
                  ));
                })()}
              </div>
            )}
          </div>

          <div className="dr-center-stack">
            {hud.mode === 'Grand Prix Cup' && (
              <div className="dr-status-pill">
                <Trophy size={13} color="#FACC15" />
                <span>CUP RACE {hud.cupIndex + 1} / {hud.cupTotal}</span>
              </div>
            )}
            {hud.mode === 'Knockout Elimination' && hud.phase === 'racing' && (
              <div
                className="dr-status-pill tabular"
                style={{
                  borderColor: hud.knockoutTimer <= 5 ? 'rgba(244,63,94,0.8)' : 'rgba(255,255,255,0.18)',
                  color: hud.knockoutTimer <= 5 ? '#FDA4AF' : '#F8FAFC'
                }}
              >
                <Flag size={13} color="#F43F5E" />
                ELIMINATION IN {hud.knockoutTimer.toFixed(1)}s
              </div>
            )}
            {hud.mode === 'Pure Drift Time Trial' && (
              <div className="dr-status-pill" style={{ color: '#67E8F9', borderColor: 'rgba(56,189,248,0.4)' }}>
                TIME TRIAL • GHOST ACTIVE
              </div>
            )}
            {hud.wrongWay && hud.phase === 'racing' && (
              <div className="dr-status-pill" style={{ background: 'rgba(244,63,94,0.9)', color: '#FFFFFF' }}>
                WRONG WAY — TURN AROUND
              </div>
            )}
            {hud.eliminated && hud.phase === 'racing' && (
              <div className="dr-status-pill" style={{ background: 'rgba(15,23,42,0.88)', color: '#FDA4AF' }}>
                ELIMINATED — SPECTATING LEADER
              </div>
            )}
          </div>

          <div className="dr-toolbar">
            <div className="dr-glass dr-timer-box">
              <div className="dr-timer-main tabular">{formatTimerMs(hud.currentLapMs)}</div>
              <div className="dr-timer-best tabular">
                {hud.bestLapMs ? `BEST ${formatTimerMs(hud.bestLapMs)}` : `RACE ${formatTimerMs(hud.raceTimeMs)}`}
              </div>
            </div>

            <button
              type="button"
              className="dr-icon-btn"
              title="Mute / Unmute SFX (M)"
              aria-label="Toggle mute"
              onClick={handleToggleMute}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button
              type="button"
              className={`dr-icon-btn ${showMinimap ? 'is-active' : ''}`}
              title="Toggle Minimap"
              aria-label="Toggle minimap"
              onClick={() => setShowMinimap((p) => !p)}
            >
              <MapIcon size={16} />
            </button>
            <button
              type="button"
              className={`dr-icon-btn ${wideCamera ? 'is-active' : ''}`}
              title="Toggle Camera Zoom (C)"
              aria-label="Toggle camera zoom"
              onClick={() => setWideCamera((p) => !p)}
            >
              <Camera size={16} />
            </button>
            <button
              type="button"
              className={`dr-icon-btn ${showControls ? 'is-active' : ''}`}
              title="Controls & Drift Guide"
              aria-label="Controls guide"
              onClick={() => setShowControls((p) => !p)}
            >
              <HelpCircle size={16} />
            </button>
            {room.isHost && (
              <>
                <button
                  type="button"
                  className="dr-icon-btn"
                  title="Quick Restart Race"
                  aria-label="Restart race"
                  onClick={() => handleHostRematch({ trackId: hud.trackId })}
                >
                  <RotateCcw size={16} />
                </button>
                <button
                  type="button"
                  className="dr-icon-btn"
                  title="Back to Lobby"
                  aria-label="Back to lobby"
                  onClick={onExitToLobby}
                >
                  <ArrowLeft size={16} />
                </button>
              </>
            )}
            <button
              type="button"
              className="dr-icon-btn is-danger"
              title="Leave Room"
              aria-label="Leave room"
              onClick={onLeaveRoom}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>

        {/* Bottom Row: Gadget + Telemetry • Compact Controls Strip */}
        <div className="dr-row" style={{ alignItems: 'flex-end' }}>
          <div className="dr-bottom-left">
            {/* Held Track Gadget */}
            <div className="dr-glass dr-gadget-box">
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.62rem', color: '#94A3B8', letterSpacing: '0.08em' }}>
                [E] GADGET
              </div>
              {hud.gadget ? (
                <>
                  {hud.gadget === 'oil' && <Droplet size={24} color={GADGET_META.oil.color} />}
                  {hud.gadget === 'emp' && <Zap size={24} color={GADGET_META.emp.color} />}
                  {hud.gadget === 'shield' && <Shield size={24} color={GADGET_META.shield.color} />}
                  {hud.gadget === 'magnet' && <Magnet size={24} color={GADGET_META.magnet.color} />}
                  <div style={{ fontSize: '0.62rem', fontWeight: 800, color: GADGET_META[hud.gadget].color }}>
                    {GADGET_META[hud.gadget].label}
                  </div>
                </>
              ) : (
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: '#475569' }}>
                  EMPTY
                </div>
              )}
            </div>

            {/* Speed, Nitro & 3-Tier Drift Charge */}
            <div className="dr-glass dr-telemetry">
              <div className="dr-speed-row">
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                  <span className="dr-speed-num tabular">{hud.speedKmh}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: '#94A3B8' }}>
                    KM/H
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {hud.shieldTimer > 0 && (
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: '#34D399' }} className="tabular">
                      SHIELD {hud.shieldTimer.toFixed(1)}s
                    </span>
                  )}
                  {hud.magnetTimer > 0 && (
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: '#FACC15' }} className="tabular">
                      MAG {hud.magnetTimer.toFixed(1)}s
                    </span>
                  )}
                  {hud.empSlowTimer > 0 && (
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: '#38BDF8' }}>
                      EMP SLOW
                    </span>
                  )}
                </div>
              </div>

              {/* Nitro Tank */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono)', fontSize: '0.62rem', color: '#94A3B8', marginBottom: 3 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Flame size={11} color={hud.nitroActive ? '#38BDF8' : '#F59E0B'} />
                    NITRO [SHIFT]
                  </span>
                  <span className="tabular">{Math.round(hud.nitro)}%</span>
                </div>
                <div className="dr-bar-track">
                  <div
                    className="dr-bar-fill"
                    style={{
                      width: `${Math.max(0, Math.min(100, hud.nitro))}%`,
                      background: hud.nitroActive
                        ? 'linear-gradient(90deg, #38BDF8 0%, #FFFFFF 100%)'
                        : 'linear-gradient(90deg, #0EA5E9 0%, #38BDF8 100%)'
                    }}
                  />
                </div>
              </div>

              {/* 3-Tier Drift Charge */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono)', fontSize: '0.62rem', color: '#94A3B8', marginBottom: 3 }}>
                  <span>DRIFT CHARGE [SPACE]</span>
                  <span style={{ color: hud.driftTier > 0 ? driftBarColor : '#64748B', fontWeight: 700 }}>
                    {hud.driftTier === 3 ? 'CRIMSON T3' : hud.driftTier === 2 ? 'AMBER T2' : hud.driftTier === 1 ? 'CYAN T1' : 'READY'}
                  </span>
                </div>
                <div className="dr-bar-track">
                  <div
                    className="dr-bar-fill"
                    style={{ width: `${driftFillPct}%`, background: driftBarColor }}
                  />
                  <div className="dr-tier-ticks">
                    <span className="dr-tier-tick" style={{ left: `${(DRIFT_TIER_1 / DRIFT_TIER_3) * 100}%` }} />
                    <span className="dr-tier-tick" style={{ left: `${(DRIFT_TIER_2 / DRIFT_TIER_3) * 100}%` }} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="dr-keys-strip">
            <span><span className="dr-kbd">WASD</span> Drive</span>
            <span><span className="dr-kbd">SPACE</span> Drift</span>
            <span><span className="dr-kbd">SHIFT</span> Nitro</span>
            <span><span className="dr-kbd">E</span> Gadget</span>
            <span><span className="dr-kbd">C</span> Cam</span>
            <span><span className="dr-kbd">M</span> Mute</span>
          </div>
        </div>
      </div>

      {/* Countdown Traffic Lights */}
      {hud.phase === 'countdown' && countdownDigit >= 1 && countdownDigit <= 3 && (
        <div className="dr-countdown">
          <div className="dr-lights">
            <span className={`dr-light-dot ${countdownDigit <= 3 ? 'is-red' : ''}`} />
            <span className={`dr-light-dot ${countdownDigit <= 2 ? 'is-red' : ''}`} />
            <span className={`dr-light-dot ${countdownDigit <= 1 ? 'is-red' : ''}`} />
          </div>
          <div className="dr-cd-num tabular">{countdownDigit}</div>
        </div>
      )}

      {/* Center Flash Banner */}
      {(hud.banner || bannerState) && (
        <div
          className="dr-banner"
          style={{ color: (hud.banner ?? bannerState)?.color ?? '#FFFFFF' }}
        >
          {(hud.banner ?? bannerState)?.text}
        </div>
      )}

      {/* Controls Quick Guide Popover */}
      {showControls && (
        <div className="dr-glass dr-help-popover">
          <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.98rem', marginBottom: 8 }}>
            Drift Racing Controls
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.78rem', color: '#CBD5E1' }}>
            <div><strong style={{ color: '#FFF' }}>W / A / S / D</strong> or Arrows — Drive &amp; Steer</div>
            <div><strong style={{ color: '#38BDF8' }}>Space</strong> — Hold in corners to Drift &amp; charge Cyan → Amber → Crimson Mini-Turbo</div>
            <div><strong style={{ color: '#F59E0B' }}>Shift</strong> — Burn banked Drift Nitro on straights</div>
            <div><strong style={{ color: '#34D399' }}>E</strong> — Deploy Oil Slick, EMP, Shield, or Magnet</div>
            <div><strong style={{ color: '#FFF' }}>C</strong> — Toggle Chase / Wide Camera</div>
            <div><strong style={{ color: '#FFF' }}>M</strong> — Mute / Unmute Audio</div>
          </div>
        </div>
      )}

      {/* Post-Race Podium / Cup Intermission Overlay */}
      {showOverlay && (
        <div className="dr-modal-backdrop">
          <div className="dr-modal">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', letterSpacing: '0.12em', color: '#FACC15' }}>
                  {hud.phase === 'cup_intermission'
                    ? `GRAND PRIX CUP • RACE ${hud.cupIndex + 1} OF ${hud.cupTotal} COMPLETE`
                    : `${hud.mode.toUpperCase()} • CHECKERED FLAG`}
                </div>
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.7rem', margin: '4px 0 0', fontWeight: 900 }}>
                  {hud.phase === 'cup_intermission'
                    ? `${hud.trackName} Results`
                    : hud.standings[0]?.id === room.selfPlayerId
                    ? 'VICTORY! P1 FINISH'
                    : `${hud.standings[0]?.name ?? 'Winner'} Takes the Crown`}
                </h2>
              </div>
              <Trophy size={32} color="#FACC15" />
            </div>

            {/* Top 3 Podium */}
            <div className="dr-podium">
              {[0, 1, 2].map((idx) => {
                const car = hud.standings[idx];
                if (!car) return null;
                return (
                  <div key={car.id} className={`dr-pod-card ${idx === 0 ? 'is-first' : ''}`}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: idx === 0 ? '#FACC15' : '#94A3B8', fontWeight: 700 }}>
                      {ordinal(idx + 1)}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 4 }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: car.color }} />
                      <span style={{ fontWeight: 800, fontSize: '0.94rem' }}>{car.name}</span>
                    </div>
                    <div className="tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: '#CBD5E1', marginTop: 4 }}>
                      {car.eliminated ? 'OUT' : car.finishTimeMs ? formatTimerMs(car.finishTimeMs) : '--:--.--'}
                    </div>
                    {hud.mode === 'Grand Prix Cup' && (
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: '#38BDF8', marginTop: 3 }}>
                        {hud.cupStandings.find((e) => e.id === car.id)?.points ?? car.cupPoints} PTS
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Full Standings Table */}
            <table className="dr-table">
              <thead>
                <tr>
                  <th>POS</th>
                  <th>RACER</th>
                  <th>BEST LAP</th>
                  <th>{hud.mode === 'Grand Prix Cup' ? 'CUP PTS' : 'TIME'}</th>
                </tr>
              </thead>
              <tbody>
                {hud.standings.map((car) => {
                  const isBestLap = hud.overallBestCarId === car.id && car.bestLapMs !== null;
                  const cupPts = hud.cupStandings.find((e) => e.id === car.id)?.points ?? car.cupPoints;
                  return (
                    <tr key={car.id} style={{ background: car.id === room.selfPlayerId ? 'rgba(56,189,248,0.1)' : undefined }}>
                      <td className="tabular" style={{ fontWeight: 800 }}>{ordinal(car.position)}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ width: 10, height: 10, borderRadius: 3, background: car.color }} />
                          <span style={{ fontWeight: car.id === room.selfPlayerId ? 800 : 600 }}>{car.name}</span>
                          {car.isBot && (
                            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.62rem', color: '#64748B' }}>AI</span>
                          )}
                          {isBestLap && (
                            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.62rem', color: '#34D399', border: '1px solid rgba(52,211,153,0.4)', borderRadius: 999, padding: '1px 6px' }}>
                              BEST LAP
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', color: isBestLap ? '#34D399' : '#CBD5E1' }}>
                        {car.bestLapMs ? formatTimerMs(car.bestLapMs) : '--:--.--'}
                      </td>
                      <td className="tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                        {hud.mode === 'Grand Prix Cup'
                          ? `${cupPts} PTS`
                          : car.eliminated
                          ? 'KNOCKED OUT'
                          : car.finishTimeMs
                          ? formatTimerMs(car.finishTimeMs)
                          : '--:--.--'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Host Rematch / Next Cup Race Controls */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 18 }}>
              {room.isHost ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {hud.phase === 'cup_intermission' ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleHostRematch({ nextCupTrack: true })}
                    >
                      <FastForward size={15} />
                      Next Cup Race ({hud.cupIndex + 2}/{hud.cupTotal})
                    </button>
                  ) : (
                    <>
                      <select
                        className="select"
                        style={{ minWidth: 190 }}
                        value={nextTrackId}
                        onChange={(e) => setNextTrackId(e.target.value as TrackId)}
                      >
                        {allTracks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.theme})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() =>
                          handleHostRematch(
                            hud.mode === 'Grand Prix Cup'
                              ? { freshCup: true, trackId: nextTrackId }
                              : { trackId: nextTrackId }
                          )
                        }
                      >
                        <RotateCcw size={15} />
                        {hud.mode === 'Grand Prix Cup' ? 'New Cup' : 'Rematch'}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: '#94A3B8' }}>
                  Waiting for Host to launch the next race...
                </span>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                {room.isHost && (
                  <button type="button" className="btn btn-ghost" onClick={onExitToLobby}>
                    <ArrowLeft size={14} />
                    Back to Lobby
                  </button>
                )}
                <button type="button" className="btn btn-danger" onClick={onLeaveRoom}>
                  <LogOut size={14} />
                  Leave Room
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
