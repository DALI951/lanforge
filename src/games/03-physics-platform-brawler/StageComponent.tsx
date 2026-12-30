import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crown,
  LogOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  SkipForward,
  Square,
  Trophy,
  Volume2,
  VolumeX
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { brawlerAudio } from './audio';
import { getArenaByIndex } from './maps';
import { clientToArenaCoords, renderBrawlerWorld } from './renderer';
import {
  FIXED_DT,
  applyEventLocally,
  buildInterpolatedWorld,
  createInitialWorld,
  rematchWorld,
  serializeSnapshot,
  startNextRound,
  stepLocalVisuals,
  stepWorld
} from './simulation';
import type {
  BrawlerWirePacket,
  EventPacket,
  InputPacket,
  MatchPhase,
  MatchSummaryRow,
  PlayerInput,
  SnapshotPacket,
  WeaponId,
  WorldState
} from './types';
import { WEAPON_DEFS } from './weapons';

interface HudFighterChip {
  id: string;
  name: string;
  color: string;
  alive: boolean;
  isBot: boolean;
  isBoss: boolean;
  wins: number;
  kills: number;
  crownScore: number;
  lives: number;
  hp: number;
  maxHp: number;
}

interface HudState {
  phase: MatchPhase;
  phaseTimer: number;
  roundNumber: number;
  maxRounds: number;
  waveNumber: number;
  bestWave: number;
  arenaName: string;
  arenaTagline: string;
  mode: string;
  gravity: string;
  timeRemaining: number;
  suddenDeath: boolean;
  rouletteTimer: number;
  rouletteWeaponName: string;
  winnerName: string | null;
  winnerColor: string | null;
  selfWeapon: WeaponId;
  selfAmmo: number;
  selfHp: number;
  selfMaxHp: number;
  selfLives: number;
  selfFuel: number;
  chips: HudFighterChip[];
  standings: MatchSummaryRow[];
  nextArenaName: string;
  muted: boolean;
}

function emptyInput(): PlayerInput {
  return {
    left: false,
    right: false,
    up: false,
    jumpPressed: false,
    down: false,
    attack: false,
    attackPressed: false,
    altPressed: false,
    pickupPressed: false,
    rollPressed: false,
    aimAngle: 0,
    seq: 0
  };
}

function snapshotHud(world: WorldState, selfId: string, muted: boolean): HudState {
  const me = world.fighters.find((f) => f.id === selfId);
  const nextArena = getArenaByIndex(world.arenaIndex + 1);
  return {
    phase: world.phase,
    phaseTimer: world.phaseTimer,
    roundNumber: world.roundNumber,
    maxRounds: world.maxRounds,
    waveNumber: world.waveNumber,
    bestWave: world.bestWave,
    arenaName: world.arena.name,
    arenaTagline: world.arena.tagline,
    mode: world.mode,
    gravity: world.gravityPreset,
    timeRemaining: Math.max(0, Math.ceil(world.roundLimit - world.roundTime)),
    suddenDeath: world.suddenDeath,
    rouletteTimer: Math.max(0, Math.ceil(world.rouletteTimer)),
    rouletteWeaponName: WEAPON_DEFS[world.rouletteWeapon]?.shortName ?? 'RANDOM',
    winnerName: world.winnerName,
    winnerColor: world.winnerColor,
    selfWeapon: me?.weapon ?? 'unarmed',
    selfAmmo: me?.ammo ?? -1,
    selfHp: Math.max(0, Math.round(me?.hp ?? 0)),
    selfMaxHp: me?.maxHp ?? 100,
    selfLives: me?.lives ?? 0,
    selfFuel: me?.jetpackFuel ?? 1,
    chips: world.fighters
      .filter((f) => !(world.mode === 'Solo Tower' && f.isBot))
      .map((f) => ({
        id: f.id,
        name: f.name,
        color: f.color,
        alive: f.alive,
        isBot: f.isBot,
        isBoss: f.isBoss,
        wins: f.wins,
        kills: f.kills,
        crownScore: Math.round(f.crownScore),
        lives: f.lives,
        hp: Math.max(0, Math.round(f.hp)),
        maxHp: f.maxHp
      })),
    standings: world.standings,
    nextArenaName: nextArena.name,
    muted
  };
}

export const StageComponent: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<WorldState | null>(null);
  const remoteInputsRef = useRef<Map<string, PlayerInput>>(new Map());
  const localInputRef = useRef<PlayerInput>(emptyInput());
  const pendingEdgeRef = useRef({
    jump: false,
    attack: false,
    alt: false,
    pickup: false,
    roll: false
  });
  const aimScreenRef = useRef<{ x: number | null; y: number | null }>({ x: null, y: null });
  const snapBufferRef = useRef<{ snap: SnapshotPacket; receivedAt: number }[]>([]);
  const lastPacketSentRef = useRef(0);
  const lastHudSyncRef = useRef(0);
  const lastSnapBroadcastRef = useRef(0);
  const lastKeySigRef = useRef('');
  const seqRef = useRef(0);
  const isFullscreenRef = useRef(false);
  const actionLockRef = useRef(false);

  const [muted, setMuted] = useState(() => brawlerAudio.isMuted());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hud, setHud] = useState<HudState | null>(null);

  const roomRef = useRef(room);
  roomRef.current = room;

  const isHost = room.isHost;
  const selfId = room.selfPlayerId;

  const toggleMute = useCallback(() => {
    const next = brawlerAudio.toggleMute();
    setMuted(next);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  }, []);

  const handleHostRematch = useCallback(() => {
    if (!roomRef.current.isHost || !worldRef.current || actionLockRef.current) return;
    actionLockRef.current = true;
    rematchWorld(worldRef.current);
    const snap = serializeSnapshot(worldRef.current);
    void window.lanforge?.lan?.sendGamePacket(snap);
    setHud(snapshotHud(worldRef.current, selfId, brawlerAudio.isMuted()));
    setTimeout(() => { actionLockRef.current = false; }, 350);
  }, [selfId]);

  const handleHostNextMap = useCallback(() => {
    if (!roomRef.current.isHost || !worldRef.current || actionLockRef.current) return;
    actionLockRef.current = true;
    startNextRound(worldRef.current);
    const snap = serializeSnapshot(worldRef.current);
    void window.lanforge?.lan?.sendGamePacket(snap);
    setHud(snapshotHud(worldRef.current, selfId, brawlerAudio.isMuted()));
    setTimeout(() => { actionLockRef.current = false; }, 350);
  }, [selfId]);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      isFullscreenRef.current = active;
      setIsFullscreen(active);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Initialize simulation world (on both Host and Client placeholder so renderer is immediate)
  useEffect(() => {
    const initial = createInitialWorld(
      roomRef.current.players,
      roomRef.current.mode,
      roomRef.current.settings,
      Math.floor(Math.random() * 12)
    );
    worldRef.current = initial;
    snapBufferRef.current = [];
    remoteInputsRef.current.clear();
    setHud(snapshotHud(initial, roomRef.current.selfPlayerId, brawlerAudio.isMuted()));
  }, [room.roomId, room.mode, room.isHost]);

  // Input listeners (keyboard + mouse)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      brawlerAudio.unlock();
      const inp = localInputRef.current;
      const code = e.code;

      if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
        e.preventDefault();
      }
      if (code === 'KeyA' || code === 'ArrowLeft') inp.left = true;
      if (code === 'KeyD' || code === 'ArrowRight') inp.right = true;
      if (code === 'KeyW' || code === 'ArrowUp' || code === 'Space') {
        if (!e.repeat) pendingEdgeRef.current.jump = true;
        inp.up = true;
      }
      if (code === 'KeyS' || code === 'ArrowDown') inp.down = true;
      if (code === 'KeyE' && !e.repeat) pendingEdgeRef.current.pickup = true;
      if ((code === 'ShiftLeft' || code === 'ShiftRight') && !e.repeat) pendingEdgeRef.current.roll = true;
      if (code === 'KeyM' && !e.repeat) {
        setMuted(brawlerAudio.toggleMute());
      }
      if (code === 'KeyR' && !e.repeat && roomRef.current.isHost && worldRef.current?.phase === 'matchEnd') {
        handleHostRematch();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const inp = localInputRef.current;
      const code = e.code;
      if (code === 'KeyA' || code === 'ArrowLeft') inp.left = false;
      if (code === 'KeyD' || code === 'ArrowRight') inp.right = false;
      if (code === 'KeyW' || code === 'ArrowUp' || code === 'Space') inp.up = false;
      if (code === 'KeyS' || code === 'ArrowDown') inp.down = false;
    };

    const onBlur = () => {
      const inp = localInputRef.current;
      inp.left = false;
      inp.right = false;
      inp.up = false;
      inp.down = false;
      inp.attack = false;
      pendingEdgeRef.current.jump = false;
      pendingEdgeRef.current.attack = false;
      pendingEdgeRef.current.alt = false;
      pendingEdgeRef.current.pickup = false;
      pendingEdgeRef.current.roll = false;
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      if (e.button === 0) localInputRef.current.attack = false;
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerup', onWindowPointerUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerup', onWindowPointerUp);
    };
  }, [handleHostRematch]);

  // Network packet listener
  useEffect(() => {
    const unsub = window.lanforge?.lan?.onGamePacket(({ fromId, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as BrawlerWirePacket;
      if (pkt.__g !== '03-ppb') return;

      const world = worldRef.current;
      if (!world) return;

      if (roomRef.current.isHost) {
        // Host only accepts remote client input packets
        if (pkt.kind === 'in' && fromId !== roomRef.current.selfPlayerId) {
          const prev = remoteInputsRef.current.get(pkt.id) ?? emptyInput();
          remoteInputsRef.current.set(pkt.id, {
            left: Boolean(pkt.l),
            right: Boolean(pkt.r),
            up: Boolean(pkt.u),
            jumpPressed: prev.jumpPressed || Boolean(pkt.jp),
            down: Boolean(pkt.d),
            attack: Boolean(pkt.atk),
            attackPressed: prev.attackPressed || Boolean(pkt.ap),
            altPressed: prev.altPressed || Boolean(pkt.alt),
            pickupPressed: prev.pickupPressed || Boolean(pkt.pk),
            rollPressed: prev.rollPressed || Boolean(pkt.rl),
            aimAngle: pkt.aa,
            seq: pkt.sq
          });
        }
        return;
      }

      // Client ignores its own input echo
      if (pkt.kind === 'in') return;

      if (pkt.kind === 'snap') {
        const buf = snapBufferRef.current;
        buf.push({ snap: pkt, receivedAt: performance.now() });
        if (buf.length > 4) buf.shift();
      } else if (pkt.kind === 'evt') {
        for (const ev of (pkt as EventPacket).ev) {
          if (ev.kind === 'sfx' && ev.sfx) {
            brawlerAudio.play(ev.sfx, ev.gain ?? 0.9);
          } else {
            applyEventLocally(world, ev);
          }
        }
      }
    });

    return () => {
      unsub?.();
    };
  }, []);

  // Main fixed-timestep simulation + interpolation + canvas render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let dpr = Math.min(1.5, window.devicePixelRatio || 1);
    let viewW = 1280;
    let viewH = 720;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      viewW = rect.width;
      viewH = rect.height;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    let rafId = 0;
    let lastTime = performance.now();
    let accum = 0;

    const computeLocalAimAngle = (world: WorldState): number => {
      const me = world.fighters.find((f) => f.id === roomRef.current.selfPlayerId);
      const ax = aimScreenRef.current.x;
      const ay = aimScreenRef.current.y;
      if (me && ax !== null && ay !== null) {
        // Compute directly from cached viewW/viewH to avoid per-frame DOM layout reflow!
        const pt = clientToArenaCoords(ax, ay, { left: 0, top: 0, width: viewW, height: viewH } as DOMRect);
        const cx = me.x + me.w * 0.5;
        const cy = me.y + me.h * 0.5 - 4;
        return Math.atan2(pt.y - cy, pt.x - cx);
      }
      // Keyboard-only fallback aim direction
      const inp = localInputRef.current;
      if (inp.right && !inp.left) return inp.up ? -0.55 : inp.down ? 0.55 : 0;
      if (inp.left && !inp.right) return inp.up ? -Math.PI + 0.55 : inp.down ? Math.PI - 0.55 : Math.PI;
      if (inp.up) return -Math.PI * 0.5;
      return me?.facing === -1 ? Math.PI : 0;
    };

    const frame = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const world = worldRef.current;
      if (world) {
        const aimAngle = computeLocalAimAngle(world);
        localInputRef.current.aimAngle = aimAngle;

        if (roomRef.current.isHost) {
          // Consume host's local edge-triggers on first sim tick of this frame
          accum += rawDt;
          let steps = 0;
          while (accum >= FIXED_DT && steps < 4) {
            accum -= FIXED_DT;
            steps += 1;

            const hostInp: PlayerInput = {
              ...localInputRef.current,
              jumpPressed: pendingEdgeRef.current.jump,
              attackPressed: pendingEdgeRef.current.attack,
              altPressed: pendingEdgeRef.current.alt,
              pickupPressed: pendingEdgeRef.current.pickup,
              rollPressed: pendingEdgeRef.current.roll,
              aimAngle
            };
            pendingEdgeRef.current.jump = false;
            pendingEdgeRef.current.attack = false;
            pendingEdgeRef.current.alt = false;
            pendingEdgeRef.current.pickup = false;
            pendingEdgeRef.current.roll = false;

            const inputsMap = new Map<string, PlayerInput>();
            inputsMap.set(roomRef.current.selfPlayerId, hostInp);
            for (const [cid, cinp] of remoteInputsRef.current.entries()) {
              inputsMap.set(cid, { ...cinp });
              // Clear one-shot edge triggers once consumed!
              cinp.jumpPressed = false;
              cinp.attackPressed = false;
              cinp.altPressed = false;
              cinp.pickupPressed = false;
              cinp.rollPressed = false;
            }

            stepWorld(world, inputsMap, FIXED_DT);
          }

          // Flush SFX locally & broadcast instant FX event packet to clients
          if (world.pendingEvents.length > 0) {
            const evs = world.pendingEvents.splice(0, world.pendingEvents.length);
            for (const ev of evs) {
              if (ev.kind === 'sfx' && ev.sfx) {
                brawlerAudio.play(ev.sfx, ev.gain ?? 0.9);
              }
            }
            if (roomRef.current.players.some((p) => !p.isBot && p.id !== roomRef.current.selfPlayerId)) {
              const pkt: EventPacket = { __g: '03-ppb', kind: 'evt', ev: evs };
              void window.lanforge?.lan?.sendGamePacket(pkt);
            }
          }

          // Broadcast compact host snapshot at ~30Hz when remote humans are connected
          if (
            now - lastSnapBroadcastRef.current >= 33 &&
            roomRef.current.players.some((p) => !p.isBot && p.id !== roomRef.current.selfPlayerId)
          ) {
            lastSnapBroadcastRef.current = now;
            const snap = serializeSnapshot(world);
            void window.lanforge?.lan?.sendGamePacket(snap);
          }
        } else {
          // Client: send compact input packet on change OR every 40ms heartbeat
          const li = localInputRef.current;
          const e = pendingEdgeRef.current;
          const hasEdge = e.jump || e.attack || e.alt || e.pickup || e.roll;
          const sig = `${+li.left}${+li.right}${+li.up}${+li.down}${+li.attack}${aimAngle.toFixed(1)}`;
          if (hasEdge || sig !== lastKeySigRef.current || now - lastPacketSentRef.current >= 40) {
            lastKeySigRef.current = sig;
            lastPacketSentRef.current = now;
            seqRef.current += 1;
            const pkt: InputPacket = {
              __g: '03-ppb',
              kind: 'in',
              id: roomRef.current.selfPlayerId,
              l: li.left ? 1 : 0,
              r: li.right ? 1 : 0,
              u: li.up ? 1 : 0,
              jp: e.jump ? 1 : 0,
              d: li.down ? 1 : 0,
              atk: li.attack ? 1 : 0,
              ap: e.attack ? 1 : 0,
              alt: e.alt ? 1 : 0,
              pk: e.pickup ? 1 : 0,
              rl: e.roll ? 1 : 0,
              aa: Math.round(aimAngle * 100) / 100,
              sq: seqRef.current
            };
            e.jump = false;
            e.attack = false;
            e.alt = false;
            e.pickup = false;
            e.roll = false;
            void window.lanforge?.lan?.sendGamePacket(pkt);
          }

          // Smooth clock-skew-proof 2-snapshot client interpolation using local arrival times
          const buf = snapBufferRef.current;
          if (buf.length >= 2) {
            const entryA = buf[buf.length - 2];
            const entryB = buf[buf.length - 1];
            const span = Math.max(16, Math.min(120, entryB.receivedAt - entryA.receivedAt));
            const alpha = Math.max(0, Math.min(1, (now - entryB.receivedAt) / span));
            buildInterpolatedWorld(world, entryA.snap, entryB.snap, alpha);
          } else if (buf.length === 1) {
            buildInterpolatedWorld(world, buf[0].snap, buf[0].snap, 1);
          }
          stepLocalVisuals(world, rawDt);
        }

        // Render frame
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderBrawlerWorld(ctx, viewW, viewH, world, {
          selfId: roomRef.current.selfPlayerId,
          aimScreenX: aimScreenRef.current.x,
          aimScreenY: aimScreenRef.current.y,
          time: now / 1000
        });
        ctx.restore();

        // Update React HUD overlay at crisp 10Hz to avoid unnecessary re-renders
        if (now - lastHudSyncRef.current >= 95) {
          lastHudSyncRef.current = now;
          setHud(snapshotHud(world, roomRef.current.selfPlayerId, brawlerAudio.isMuted()));
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    aimScreenRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  const handlePointerLeave = useCallback(() => {
    aimScreenRef.current = { x: null, y: null };
    localInputRef.current.attack = false;
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    brawlerAudio.unlock();
    const rect = e.currentTarget.getBoundingClientRect();
    aimScreenRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (e.button === 2) {
      e.preventDefault();
      pendingEdgeRef.current.alt = true;
    } else if (e.button === 0) {
      localInputRef.current.attack = true;
      pendingEdgeRef.current.attack = true;
    }
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 0) localInputRef.current.attack = false;
  }, []);

  const selfWeaponDef = WEAPON_DEFS[hud?.selfWeapon ?? 'unarmed'];
  const stageHeight = isFullscreen ? '100dvh' : 'calc(100dvh - 110px)';

  return (
    <div
      ref={rootRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        height: stageHeight,
        minHeight: 500,
        maxWidth: isFullscreen ? 'none' : 1380,
        width: '100%',
        margin: '0 auto',
        padding: isFullscreen ? 10 : 0,
        background: isFullscreen ? '#060911' : 'transparent',
        boxSizing: 'border-box'
      }}
    >
      {/* Top Studio HUD Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '8px 14px',
          borderRadius: 14,
          background: 'linear-gradient(135deg, rgba(20, 13, 38, 0.94), rgba(11, 15, 29, 0.94))',
          border: '1px solid rgba(250, 204, 21, 0.22)',
          flexShrink: 0,
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.68rem',
              fontWeight: 800,
              letterSpacing: '0.1em',
              padding: '3px 8px',
              borderRadius: 999,
              background: 'rgba(250, 204, 21, 0.16)',
              color: '#FDE047',
              border: '1px solid rgba(250, 204, 21, 0.35)'
            }}
          >
            {hud?.mode === 'Solo Tower' ? `WAVE ${hud.waveNumber}` : `RD ${hud?.roundNumber ?? 1}/${hud?.maxRounds ?? 7}`}
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '0.98rem', color: '#F8FAFC' }}>
              <span>{hud?.arenaName ?? 'Sky Foundry'}</span>
              <span style={{ fontSize: '0.7rem', color: '#EC4899', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                {hud?.mode ?? room.mode}
              </span>
              {hud && hud.gravity !== 'Standard' && (
                <span style={{ fontSize: '0.65rem', color: '#38BDF8', fontFamily: 'var(--font-mono)', background: 'rgba(56,189,248,0.14)', padding: '1px 6px', borderRadius: 999 }}>
                  {hud.gravity.toUpperCase()} G
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center Match Timer & Roulette Alert */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {hud?.mode === 'Weapon Roulette' && (
            <div
              className="tabular"
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '0.72rem',
                fontWeight: 800,
                color: '#060911',
                background: '#FACC15',
                padding: '3px 10px',
                borderRadius: 999
              }}
            >
              SWAP {hud.rouletteTimer}s · {hud.rouletteWeaponName}
            </div>
          )}
          <div
            className="tabular"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.92rem',
              fontWeight: 900,
              color: hud?.suddenDeath ? '#FDA4AF' : '#F8FAFC',
              background: hud?.suddenDeath ? 'rgba(244,63,94,0.28)' : 'rgba(255,255,255,0.07)',
              border: `1px solid ${hud?.suddenDeath ? '#F43F5E' : 'rgba(255,255,255,0.14)'}`,
              padding: '3px 12px',
              borderRadius: 999
            }}
          >
            {hud?.suddenDeath ? 'SUDDEN DEATH' : `${hud?.timeRemaining ?? 45}s`}
          </div>
        </div>

        {/* Right Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
            onClick={toggleMute}
            title="Toggle SFX (M)"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            {muted ? 'Muted' : 'SFX'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ minHeight: 32, padding: '4px 9px' }}
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          {isHost && (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
                onClick={handleHostNextMap}
                title="Rotate to next sky-arena"
              >
                <SkipForward size={14} />
                Next Map
              </button>
              <button
                type="button"
                className="btn btn-warm"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
                onClick={handleHostRematch}
                title="Restart match"
              >
                <RotateCcw size={14} />
                Rematch
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
                onClick={onExitToLobby}
              >
                <Square size={13} />
                Lobby
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-danger"
            style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
            onClick={onLeaveRoom}
          >
            <LogOut size={13} />
            Leave
          </button>
        </div>
      </div>

      {/* Main Arena Canvas Viewport */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 360,
          borderRadius: 16,
          overflow: 'hidden',
          border: '1px solid rgba(255,255,255,0.14)',
          background: '#060911',
          boxShadow: '0 22px 54px rgba(0,0,0,0.52)'
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            cursor: 'crosshair',
            touchAction: 'none'
          }}
        />

        {/* Compact Top Fighter Scoreboard Strip (scales cleanly up to 10 players!) */}
        {hud && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: 10,
              right: 10,
              display: 'flex',
              justifyContent: 'center',
              gap: 6,
              flexWrap: 'wrap',
              pointerEvents: 'none'
            }}
          >
            {hud.chips.map((c) => {
              const scoreLabel =
                hud.mode === 'King of the Sky'
                  ? `${c.crownScore}/25`
                  : hud.mode === 'Solo Tower'
                    ? `♥${c.lives}`
                    : `${c.wins}★`;
              return (
                <div
                  key={c.id}
                  className="tabular"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '3px 9px',
                    borderRadius: 999,
                    background: c.id === selfId ? 'rgba(20,13,38,0.9)' : 'rgba(8,6,18,0.72)',
                    border: `1.5px solid ${c.id === selfId ? '#FFFFFF' : c.color}`,
                    opacity: c.alive ? 1 : 0.42,
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    color: '#F8FAFC'
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: c.color, flexShrink: 0 }} />
                  <span>{c.name}</span>
                  <span style={{ color: '#FACC15', fontFamily: 'var(--font-mono)' }}>{scoreLabel}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Bottom-Left Active Weapon & HP Card */}
        {hud && (
          <div
            style={{
              position: 'absolute',
              left: 12,
              bottom: 12,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 13px',
              borderRadius: 12,
              background: 'rgba(10, 8, 22, 0.84)',
              border: `1px solid ${selfWeaponDef.color}66`,
              backdropFilter: 'blur(6px)'
            }}
          >
            <div style={{ minWidth: 92 }}>
              <div style={{ fontSize: '0.62rem', fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', letterSpacing: '0.08em' }}>
                HP · <strong style={{ color: hud.selfHp > 45 ? '#34D399' : hud.selfHp > 20 ? '#FACC15' : '#F43F5E' }}>{hud.selfHp}%</strong>
                {hud.mode === 'Solo Tower' && <span style={{ marginLeft: 6, color: '#F43F5E' }}>♥{hud.selfLives}</span>}
              </div>
              <div style={{ width: 96, height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.12)', marginTop: 4, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.max(0, Math.min(100, (hud.selfHp / hud.selfMaxHp) * 100))}%`,
                    height: '100%',
                    background: hud.selfHp > 45 ? '#34D399' : hud.selfHp > 20 ? '#FACC15' : '#F43F5E',
                    transition: 'width 80ms linear'
                  }}
                />
              </div>
            </div>
            <div style={{ width: 1, height: 28, background: 'rgba(255,255,255,0.14)' }} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '0.86rem', color: selfWeaponDef.color }}>
                  {selfWeaponDef.name}
                </span>
                <span className="tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 800, color: '#F8FAFC', background: 'rgba(255,255,255,0.1)', padding: '1px 6px', borderRadius: 6 }}>
                  {hud.selfAmmo < 0 ? '∞' : hud.selfAmmo}
                </span>
              </div>
              <div style={{ fontSize: '0.67rem', color: 'var(--ink-2)', marginTop: 1 }}>
                {selfWeaponDef.hint}
              </div>
            </div>
            {hud.selfWeapon === 'jetpack' && (
              <div style={{ width: 6, height: 28, borderRadius: 4, background: 'rgba(255,255,255,0.12)', position: 'relative', overflow: 'hidden' }}>
                <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${Math.round(hud.selfFuel * 100)}%`, background: '#FDE047' }} />
              </div>
            )}
          </div>
        )}

        {/* Countdown Overlay */}
        {hud?.phase === 'countdown' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              background: 'radial-gradient(circle, rgba(20,13,38,0.45) 0%, transparent 60%)'
            }}
          >
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', fontWeight: 800, letterSpacing: '0.18em', color: '#FACC15', textTransform: 'uppercase' }}>
              {hud.mode === 'Solo Tower' ? `WAVE ${hud.waveNumber}` : `ROUND ${hud.roundNumber}`} · {hud.arenaName}
            </div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '4.6rem', lineHeight: 1, color: '#FFFFFF', textShadow: '0 8px 34px rgba(236,72,153,0.65)', margin: '4px 0' }}>
              {Math.max(1, Math.ceil(hud.phaseTimer))}
            </div>
            <div style={{ fontSize: '0.86rem', color: 'rgba(248,250,252,0.85)', fontWeight: 600 }}>
              {hud.arenaTagline}
            </div>
          </div>
        )}

        {/* Round Winner Intermission Banner */}
        {hud?.phase === 'roundEnd' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              background: 'rgba(6,9,17,0.38)'
            }}
          >
            <div
              style={{
                padding: '18px 30px',
                borderRadius: 18,
                background: 'linear-gradient(155deg, rgba(22,14,42,0.95), rgba(10,12,24,0.95))',
                border: `2px solid ${hud.winnerColor ?? '#FACC15'}`,
                boxShadow: `0 18px 46px rgba(0,0,0,0.6)`,
                textAlign: 'center'
              }}
            >
              <Crown size={28} color={hud.winnerColor ?? '#FACC15'} style={{ marginBottom: 4 }} />
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '1.9rem', color: hud.winnerColor ?? '#FACC15' }}>
                {hud.winnerName ? `${hud.winnerName}` : 'ROUND OVER'}
              </div>
              <div style={{ fontSize: '0.78rem', fontFamily: 'var(--font-mono)', color: 'var(--ink-2)', marginTop: 4 }}>
                NEXT ARENA: {hud.nextArenaName.toUpperCase()}
              </div>
            </div>
          </div>
        )}

        {/* Match End Trophy Podium */}
        {hud?.phase === 'matchEnd' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(6,9,17,0.72)',
              backdropFilter: 'blur(6px)',
              padding: 18
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: 520,
                borderRadius: 20,
                background: 'linear-gradient(165deg, #1B1233 0%, #0D1121 100%)',
                border: '1px solid rgba(250, 204, 21, 0.45)',
                boxShadow: '0 24px 64px rgba(0,0,0,0.65)',
                padding: '22px 24px',
                display: 'flex',
                flexDirection: 'column',
                gap: 14
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <Trophy size={36} color="#FACC15" style={{ marginBottom: 4 }} />
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', letterSpacing: '0.16em', color: '#FACC15', fontWeight: 800 }}>
                  {hud.mode === 'Solo Tower' ? `TOWER RUN OVER · BEST WAVE ${hud.bestWave}` : 'MATCH CHAMPION'}
                </div>
                <h2 style={{ margin: '2px 0 0', fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '1.85rem', color: hud.standings[0]?.color ?? '#FACC15' }}>
                  {hud.mode === 'Solo Tower' ? `Reached Wave ${hud.waveNumber}` : hud.standings[0]?.name ?? 'CHAMPION'}
                </h2>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                {hud.standings.map((row, idx) => (
                  <div
                    key={row.id}
                    className="tabular"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '28px 1fr auto auto auto',
                      gap: 10,
                      alignItems: 'center',
                      padding: '7px 11px',
                      borderRadius: 10,
                      background: idx === 0 ? 'rgba(250,204,21,0.14)' : 'rgba(255,255,255,0.045)',
                      border: `1px solid ${idx === 0 ? 'rgba(250,204,21,0.45)' : 'rgba(255,255,255,0.08)'}`,
                      fontSize: '0.82rem'
                    }}
                  >
                    <strong style={{ fontFamily: 'var(--font-mono)', color: idx === 0 ? '#FACC15' : 'var(--ink-3)' }}>#{idx + 1}</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#F8FAFC' }}>
                      <span style={{ width: 9, height: 9, borderRadius: '50%', background: row.color }} />
                      <span>{row.name}</span>
                      {row.isBot && <span style={{ fontSize: '0.62rem', color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>BOT</span>}
                    </div>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: '#FACC15', fontWeight: 800 }}>
                      {hud.mode === 'King of the Sky' ? `${row.crownScore}pt` : `${row.wins}★`}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: '#34D399' }}>
                      {row.kills} KO
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--ink-3)' }}>
                      {row.damageDealt} dmg
                    </span>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                {isHost ? (
                  <>
                    <button type="button" className="btn btn-primary" onClick={handleHostRematch}>
                      <RotateCcw size={15} />
                      Play Again (R)
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={onExitToLobby}>
                      <Square size={14} />
                      Back to Lobby
                    </button>
                  </>
                ) : (
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--ink-2)', alignSelf: 'center' }}>
                    Waiting for host to start rematch or return to lobby...
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Compact Controls Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          fontFamily: 'var(--font-mono)',
          fontSize: '0.69rem',
          color: 'var(--ink-2)',
          flexShrink: 0,
          flexWrap: 'wrap'
        }}
      >
        <span><span className="kbd">A/D</span> Move</span>
        <span><span className="kbd">W/Space</span> Jump · 2x · Wall-Kick</span>
        <span><span className="kbd">S</span> Drop Through</span>
        <span><span className="kbd">LMB</span> Attack / Fire</span>
        <span><span className="kbd">RMB</span> Throw / Grapple</span>
        <span><span className="kbd">E</span> Pickup / Swap</span>
        <span><span className="kbd">Shift</span> Dodge Roll</span>
        <span><span className="kbd">M</span> Mute</span>
      </div>
    </div>
  );
};
