import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Flag,
  LogOut,
  RotateCcw,
  Shield,
  Trophy,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { ARENA } from './arena';
import { PaintballAudio } from './audio';
import { CyberPaintballRenderer, type RenderFrameState } from './renderer';
import { CyberPaintballSim } from './simulation';
import {
  DODGE_COOLDOWN,
  FIXED_DT,
  LOADOUTS,
  LOADOUT_ORDER,
  MODE_LIST,
  SNAPSHOT_HZ,
  TEAM_A_COLOR,
  TEAM_B_COLOR,
  type DomZoneState,
  type FlagState,
  type HudState,
  type LoadoutId,
  type PaintballMode,
  type PaintballWirePacket,
  type PlayerInput,
  type PlayerState,
  type ProjectileState,
  type WireInputPacket,
  type WireSnapshotPacket
} from './types';

interface BufferedSnap {
  recvAt: number;
  pkt: WireSnapshotPacket;
}

const HUD_INTERVAL_MS = 85; // ~11.7 Hz (<= 12Hz)
const SNAPSHOT_INTERVAL_MS = 1000 / SNAPSHOT_HZ; // 40ms (25Hz)
const CLIENT_INPUT_INTERVAL_MS = 25; // 40Hz compact input packets
const INTERP_DELAY_MS = 48;

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function hydrateFlags(pkt: WireSnapshotPacket): FlagState[] {
  return pkt.flags.map((f) => ({
    team: f.t,
    homeX: f.t === 'A' ? ARENA.flagA.x : ARENA.flagB.x,
    homeY: f.t === 'A' ? ARENA.flagA.y : ARENA.flagB.y,
    x: f.x,
    y: f.y,
    status: f.s,
    carrierId: f.cid,
    dropTimer: f.dt
  }));
}

function hydrateZones(pkt: WireSnapshotPacket): DomZoneState[] {
  return ARENA.zones.map((az) => {
    const wz = pkt.zones.find((z) => z.id === az.id);
    return {
      id: az.id,
      label: az.label,
      x: az.x,
      y: az.y,
      radius: az.radius,
      owner: wz?.o ?? null,
      progress: wz?.p ?? 0,
      contested: wz ? wz.ct === 1 : false
    };
  });
}

function hydratePlayers(pkt: WireSnapshotPacket): PlayerState[] {
  return pkt.players.map((wp) => ({
    id: wp.id,
    name: wp.n,
    team: wp.t,
    color: wp.c,
    isBot: wp.b === 1,
    x: wp.x,
    y: wp.y,
    vx: 0,
    vy: 0,
    aimAngle: wp.a,
    hp: wp.hp,
    maxHp: 100,
    alive: wp.al === 1,
    respawnTimer: wp.rt,
    loadout: wp.l,
    fireCooldown: 0,
    burstRemaining: 0,
    burstTimer: 0,
    rollTimer: wp.rl,
    rollCooldown: wp.rc,
    rollDirX: 1,
    rollDirY: 0,
    invulnTimer: wp.iv,
    hitFlash: wp.hf,
    kills: wp.k,
    deaths: wp.d,
    captures: wp.cp,
    score: wp.sc,
    streak: 0
  }));
}

export const CyberPaintballStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const simRef = useRef<CyberPaintballSim | null>(null);
  const rendererRef = useRef<CyberPaintballRenderer | null>(null);
  const audioRef = useRef<PaintballAudio | null>(null);

  const [muted, setMuted] = useState(false);
  const [tabOpen, setTabOpen] = useState(false);
  const [selectedLoadout, setSelectedLoadout] = useState<LoadoutId>('smg');
  const loadoutRef = useRef<LoadoutId>('smg');

  const initialMode: PaintballMode = MODE_LIST.includes(room.mode as PaintballMode)
    ? (room.mode as PaintballMode)
    : 'Capture the Flag';

  const [hud, setHud] = useState<HudState>({
    phase: 'countdown',
    phaseTimer: 1.8,
    matchTime: 0,
    mode: initialMode,
    scoreLimit: Number(room.settings.scoreLimit) || 5,
    splattersEnabled: room.settings.splatters !== false,
    teamAScore: 0,
    teamBScore: 0,
    winnerText: null,
    winnerColor: null,
    banner: null,
    self: null,
    players: [],
    flags: [],
    zones: [],
    killFeed: [],
    connected: room.isHost
  });

  const selectLoadout = (id: LoadoutId) => {
    loadoutRef.current = id;
    setSelectedLoadout(id);
  };

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
  }, [muted]);

  const handleRematch = () => {
    if (!room.isHost || !simRef.current) return;
    simRef.current.resetMatchState();
    rendererRef.current?.clearSplatters();
    window.lanforge?.lan?.sendGamePacket?.({ kind: 'pb_rematch' } satisfies PaintballWirePacket);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const audio = new PaintballAudio();
    audio.muted = muted;
    audioRef.current = audio;

    const renderer = new CyberPaintballRenderer();
    rendererRef.current = renderer;

    const sim = room.isHost ? new CyberPaintballSim(roomRef.current) : null;
    simRef.current = sim;

    // Input state
    const keys = new Set<string>();
    const mouse = {
      arenaX: ARENA.width / 2,
      arenaY: ARENA.height / 2,
      inside: false,
      firing: false,
      dodgeQueued: false
    };

    const clearInputs = () => {
      keys.clear();
      mouse.firing = false;
      mouse.dodgeQueued = false;
      setTabOpen(false);
    };

    // Client interpolation buffer
    const snapBuffer: BufferedSnap[] = [];
    let latestSnap: WireSnapshotPacket | null = null;
    let lastClientPhase: string | null = null;

    // Resize observer with DPR <= 1.5
    const syncSize = () => {
      const rect = wrap.getBoundingClientRect();
      renderer.resize(canvas, rect.width, rect.height);
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(wrap);

    // Subscribe to LAN packets
    const unsubPacket = window.lanforge?.lan?.onGamePacket?.((pkt) => {
      if (pkt.fromId === room.selfPlayerId) return;
      const data = pkt.payload as PaintballWirePacket | undefined;
      if (!data || typeof data !== 'object' || !('kind' in data)) return;

      if (room.isHost) {
        if (data.kind === 'pb_input' && sim) {
          sim.setPlayerInput(pkt.fromId, {
            mx: data.mx,
            my: data.my,
            aimAngle: data.a,
            fire: data.f === 1,
            dodge: data.dg === 1,
            loadout: data.l
          });
        }
      } else {
        if (data.kind === 'pb_rematch') {
          renderer.clearSplatters();
          snapBuffer.length = 0;
          latestSnap = null;
          return;
        }
        if (data.kind === 'pb_snap') {
          // Clear splatters on rematch transition
          if (lastClientPhase === 'match-end' && data.phase === 'countdown') {
            renderer.clearSplatters();
          }
          lastClientPhase = data.phase;

          // Stamp incoming splatters onto client offscreen canvas
          if (data.splattersEnabled && data.splatters.length > 0) {
            for (const sp of data.splatters) {
              renderer.stampSplatter(sp);
            }
          }

          // Play incoming sound events
          if (data.sounds.length > 0) {
            const selfWire = data.players.find((p) => p.id === room.selfPlayerId);
            for (const ev of data.sounds) {
              audio.playEvent(ev, selfWire?.x, selfWire?.y);
            }
          }

          latestSnap = data;
          snapBuffer.push({ recvAt: performance.now(), pkt: data });
          if (snapBuffer.length > 6) {
            snapBuffer.shift();
          }
        }
      }
    });

    // Mouse & Keyboard Listeners
    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const pos = renderer.screenToArena(e.clientX, e.clientY, rect);
      mouse.arenaX = pos.x;
      mouse.arenaY = pos.y;
      mouse.inside = true;
    };

    const onMouseLeave = () => {
      mouse.inside = false;
    };

    const onMouseDown = (e: MouseEvent) => {
      audio.unlock();
      if (e.button === 0) {
        mouse.firing = true;
      } else if (e.button === 2) {
        mouse.dodgeQueued = true;
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        mouse.firing = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      if (
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Tab'
      ) {
        e.preventDefault();
      }
      audio.unlock();

      if (code === 'Tab') {
        setTabOpen(true);
        return;
      }
      if (code === 'KeyM' && !e.repeat) {
        setMuted((prev) => !prev);
        return;
      }
      if (code === 'Digit1') {
        selectLoadout('smg');
        return;
      }
      if (code === 'Digit2') {
        selectLoadout('shotgun');
        return;
      }
      if (code === 'Digit3') {
        selectLoadout('sniper');
        return;
      }
      if (code === 'Digit4') {
        selectLoadout('burst');
        return;
      }
      if (code === 'Space' && !e.repeat) {
        mouse.dodgeQueued = true;
      }

      keys.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Tab') {
        setTabOpen(false);
        return;
      }
      keys.delete(e.code);
    };

    const onVisibilityChange = () => {
      if (document.hidden) clearInputs();
    };

    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Helper to build local PlayerInput
    const buildLocalInput = (selfX: number, selfY: number): PlayerInput => {
      let mx = 0;
      let my = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
      const aimAngle = Math.atan2(mouse.arenaY - selfY, mouse.arenaX - selfX);
      const dodge = mouse.dodgeQueued;
      mouse.dodgeQueued = false;
      return {
        mx,
        my,
        aimAngle,
        fire: mouse.firing,
        dodge,
        loadout: loadoutRef.current
      };
    };

    // Main 60Hz Fixed-Timestep Loop
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let lastSnapSent = 0;
    let lastInputSent = 0;
    let lastHudUpdate = 0;

    const tick = (now: number) => {
      const frameDt = Math.min(0.08, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      let renderState: RenderFrameState | null = null;

      if (room.isHost && sim) {
        const self = sim.players.find((p) => p.id === room.selfPlayerId);
        const input = buildLocalInput(
          self?.x ?? ARENA.width / 2,
          self?.y ?? ARENA.height / 2
        );
        sim.setPlayerInput(room.selfPlayerId, input);

        accumulator += frameDt;
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < 4) {
          sim.step(FIXED_DT);
          accumulator -= FIXED_DT;
          steps++;
        }

        // Drain local splatters & audio
        const { splatters, sounds } = sim.drainLocalEvents();
        for (const sp of splatters) {
          renderer.stampSplatter(sp);
        }
        const listener = sim.players.find((p) => p.id === room.selfPlayerId);
        for (const ev of sounds) {
          audio.playEvent(ev, listener?.x, listener?.y);
        }

        // Broadcast 25Hz compact snapshot to LAN peers
        if (now - lastSnapSent >= SNAPSHOT_INTERVAL_MS) {
          lastSnapSent = now;
          const hasRemoteHumans = roomRef.current.players.some(
            (p) => !p.isBot && p.id !== room.selfPlayerId
          );
          if (hasRemoteHumans) {
            window.lanforge?.lan?.sendGamePacket?.(sim.buildSnapshot());
          } else {
            // Drain pending queues cleanly in solo mode
            sim.buildSnapshot();
          }
        }

        renderState = {
          mode: sim.mode,
          matchTime: sim.matchTime,
          selfId: room.selfPlayerId,
          players: sim.players,
          projectiles: sim.projectiles,
          flags: sim.flags,
          zones: sim.zones,
          mouseArenaX: mouse.arenaX,
          mouseArenaY: mouse.arenaY,
          mouseInside: mouse.inside
        };

        // Throttled React HUD <= 12Hz
        if (now - lastHudUpdate >= HUD_INTERVAL_MS) {
          lastHudUpdate = now;
          setHud(sim.getHudState(room.selfPlayerId, true));
        }
      } else {
        // Client: send compact input packets
        const selfPos = latestSnap?.players.find((p) => p.id === room.selfPlayerId);
        if (now - lastInputSent >= CLIENT_INPUT_INTERVAL_MS) {
          lastInputSent = now;
          const inp = buildLocalInput(
            selfPos?.x ?? ARENA.width / 2,
            selfPos?.y ?? ARENA.height / 2
          );
          const wireInp: WireInputPacket = {
            kind: 'pb_input',
            mx: Math.round(inp.mx * 100) / 100,
            my: Math.round(inp.my * 100) / 100,
            a: Math.round(inp.aimAngle * 1000) / 1000,
            f: inp.fire ? 1 : 0,
            dg: inp.dodge ? 1 : 0,
            l: inp.loadout
          };
          window.lanforge?.lan?.sendGamePacket?.(wireInp);
        }

        // Client-side interpolation between snapshots
        if (latestSnap) {
          const renderTime = now - INTERP_DELAY_MS;
          let prev = snapBuffer[0];
          let next = snapBuffer[snapBuffer.length - 1];

          for (let i = 0; i < snapBuffer.length - 1; i++) {
            if (snapBuffer[i].recvAt <= renderTime && snapBuffer[i + 1].recvAt >= renderTime) {
              prev = snapBuffer[i];
              next = snapBuffer[i + 1];
              break;
            }
          }

          const span = Math.max(1, next.recvAt - prev.recvAt);
          const alpha = Math.max(0, Math.min(1, (renderTime - prev.recvAt) / span));

          const prevMap = new Map(prev.pkt.players.map((p) => [p.id, p]));
          const interpPlayers: PlayerState[] = hydratePlayers(next.pkt).map((p) => {
            const pp = prevMap.get(p.id);
            if (!pp || pp.al === 0 || !p.alive) return p;
            // Avoid interpolating across teleports/respawns
            if (Math.hypot(p.x - pp.x, p.y - pp.y) > 220) return p;
            return {
              ...p,
              x: lerp(pp.x, p.x, alpha),
              y: lerp(pp.y, p.y, alpha),
              aimAngle: lerpAngle(pp.a, p.aimAngle, alpha)
            };
          });

          const extrapSec = Math.min(0.06, Math.max(0, (now - next.recvAt) / 1000));
          const projectiles: ProjectileState[] = next.pkt.projectiles.map((pr) => ({
            id: pr.id,
            ownerId: '',
            team: 'FFA',
            color: pr.c,
            x: pr.x + pr.vx * extrapSec,
            y: pr.y + pr.vy * extrapSec,
            vx: pr.vx,
            vy: pr.vy,
            radius: pr.r,
            damage: 0,
            distLeft: 100,
            loadout: pr.l,
            splatScale: 1
          }));

          const flags = hydrateFlags(next.pkt);
          const zones = hydrateZones(next.pkt);

          renderState = {
            mode: next.pkt.mode,
            matchTime: next.pkt.matchTime,
            selfId: room.selfPlayerId,
            players: interpPlayers,
            projectiles,
            flags,
            zones,
            mouseArenaX: mouse.arenaX,
            mouseArenaY: mouse.arenaY,
            mouseInside: mouse.inside
          };

          if (now - lastHudUpdate >= HUD_INTERVAL_MS) {
            lastHudUpdate = now;
            const self = interpPlayers.find((p) => p.id === room.selfPlayerId) ?? null;
            setHud({
              phase: latestSnap.phase,
              phaseTimer: latestSnap.phaseTimer,
              matchTime: latestSnap.matchTime,
              mode: latestSnap.mode,
              scoreLimit: latestSnap.scoreLimit,
              splattersEnabled: latestSnap.splattersEnabled,
              teamAScore: latestSnap.teamAScore,
              teamBScore: latestSnap.teamBScore,
              winnerText: latestSnap.winnerText,
              winnerColor: latestSnap.winnerColor,
              banner: latestSnap.banner,
              self,
              players: interpPlayers,
              flags,
              zones,
              killFeed: latestSnap.killFeed,
              connected: true
            });
          }
        }
      }

      if (renderState) {
        renderer.render(canvas, renderState, frameDt);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      unsubPacket?.();
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    room.roomId,
    room.mode,
    room.isHost,
    room.selfPlayerId,
    room.settings?.scoreLimit,
    room.settings?.respawnTime,
    room.settings?.splatters
  ]);

  const sortedPlayers = useMemo(() => {
    return [...hud.players].sort((a, b) => {
      if (hud.mode === 'Insta-Gib FFA') {
        return b.kills - a.kills || a.deaths - b.deaths;
      }
      return b.score - a.score || b.kills - a.kills;
    });
  }, [hud.players, hud.mode]);

  const self = hud.self;
  const dodgeReadyPct = self
    ? Math.max(0, Math.min(1, 1 - self.rollCooldown / DODGE_COOLDOWN))
    : 1;

  return (
    <div
      ref={wrapRef}
      className="relative h-full w-full overflow-hidden select-none bg-[#03060c] font-sans text-slate-100"
    >
      {/* Locked 60FPS Dual-Offscreen Canvas */}
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-none"
      />

      {/* TOP-CENTER SCOREBOARD PILL */}
      <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-1.5 backdrop-blur-md shadow-lg">
          {hud.mode !== 'Insta-Gib FFA' ? (
            <>
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: TEAM_A_COLOR }}
                />
                <span className="text-xs font-bold tracking-wider text-cyan-300">
                  CYAN
                </span>
                <span className="font-mono text-xl font-black tabular-nums text-white">
                  {Math.floor(hud.teamAScore)}
                </span>
              </div>

              <div className="flex flex-col items-center border-x border-white/10 px-3">
                <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                  {hud.mode}
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-300">
                  {formatClock(hud.matchTime)} • FIRST TO {hud.scoreLimit}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-mono text-xl font-black tabular-nums text-white">
                  {Math.floor(hud.teamBScore)}
                </span>
                <span className="text-xs font-bold tracking-wider text-rose-300">
                  MAGENTA
                </span>
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: TEAM_B_COLOR }}
                />
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                INSTA-GIB FFA
              </span>
              <span className="font-mono text-xs text-slate-300">
                {formatClock(hud.matchTime)} • GOAL {hud.scoreLimit}
              </span>
              <div className="flex items-center gap-2 border-l border-white/10 pl-3">
                {sortedPlayers.slice(0, 3).map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-xs"
                  >
                    <span className="text-[10px] text-slate-400">#{idx + 1}</span>
                    <span
                      className="font-bold max-w-[70px] truncate"
                      style={{ color: p.color }}
                    >
                      {p.name}
                    </span>
                    <span className="font-mono font-black text-white">{p.kills}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Mode Objective Status Strip */}
        {hud.mode === 'Capture the Flag' && hud.flags.length === 2 && (
          <div className="flex items-center gap-3 rounded-full border border-white/10 bg-slate-950/75 px-3 py-0.5 text-[11px] font-semibold">
            {hud.flags.map((f) => {
              const color = f.team === 'A' ? TEAM_A_COLOR : TEAM_B_COLOR;
              const statusLabel =
                f.status === 'home'
                  ? 'SAFE'
                  : f.status === 'carried'
                    ? 'TAKEN!'
                    : `DROPPED (${Math.ceil(f.dropTimer)}s)`;
              return (
                <div key={f.team} className="flex items-center gap-1.5">
                  <Flag className="h-3 w-3" style={{ color }} />
                  <span style={{ color }}>{f.team === 'A' ? 'CYAN' : 'MAGENTA'}:</span>
                  <span
                    className={
                      f.status === 'home'
                        ? 'text-slate-300'
                        : f.status === 'carried'
                          ? 'text-amber-300 font-bold'
                          : 'text-yellow-300'
                    }
                  >
                    {statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {hud.mode === 'Domination' && hud.zones.length > 0 && (
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-slate-950/75 px-3 py-0.5 text-xs font-bold">
            {hud.zones.map((z) => (
              <div
                key={z.id}
                className="flex items-center gap-1 rounded-full px-2 py-0.5"
                style={{
                  backgroundColor:
                    z.owner === 'A'
                      ? 'rgba(34,211,238,0.2)'
                      : z.owner === 'B'
                        ? 'rgba(251,113,133,0.2)'
                        : 'rgba(148,163,184,0.14)',
                  color:
                    z.contested
                      ? '#fbbf24'
                      : z.owner === 'A'
                        ? TEAM_A_COLOR
                        : z.owner === 'B'
                          ? TEAM_B_COLOR
                          : '#cbd5e1'
                }}
              >
                <span>{z.id}</span>
                {z.contested && <span className="text-[10px]">⚔</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TOP-LEFT CONTROLS & SOUND */}
      <div className="absolute top-3 left-3 flex items-center gap-1.5">
        <button
          onClick={() => setMuted((m) => !m)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-slate-950/75 text-slate-300 hover:bg-slate-800 hover:text-white transition"
          title="Mute / Unmute (M)"
        >
          {muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4" />}
        </button>
        <button
          onClick={onExitToLobby}
          className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-slate-950/75 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition"
        >
          <LogOut className="h-3.5 w-3.5" />
          Lobby
        </button>
        <div className="hidden md:flex items-center gap-2 rounded-lg border border-white/5 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-400">
          <span>WASD Move</span>
          <span>•</span>
          <span>LMB Shoot</span>
          <span>•</span>
          <span>Space / RMB Dodge</span>
          <span>•</span>
          <span>1–4 Marker</span>
          <span>•</span>
          <span>Tab Scores</span>
        </div>
      </div>

      {/* TOP-RIGHT KILL FEED */}
      <div className="pointer-events-none absolute top-3 right-3 flex w-64 flex-col items-end gap-1">
        {hud.killFeed.map((kf) => (
          <div
            key={kf.id}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-slate-950/75 px-2.5 py-1 text-[11px] backdrop-blur-sm"
          >
            <span className="font-bold truncate max-w-[82px]" style={{ color: kf.killerColor }}>
              {kf.killerName}
            </span>
            <span className="text-[10px] font-semibold text-slate-400">{kf.verb}</span>
            <span className="font-bold truncate max-w-[82px]" style={{ color: kf.victimColor }}>
              {kf.victimName}
            </span>
          </div>
        ))}
      </div>

      {/* CENTER EVENT BANNER */}
      {hud.banner && hud.phase !== 'match-end' && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 flex flex-col items-center">
          <div
            className="rounded-xl border px-5 py-1.5 text-center backdrop-blur-md shadow-xl"
            style={{
              borderColor: `${hud.banner.color}66`,
              backgroundColor: 'rgba(2, 6, 23, 0.82)'
            }}
          >
            <div
              className="text-lg font-black tracking-wider uppercase"
              style={{ color: hud.banner.color }}
            >
              {hud.banner.text}
            </div>
            {hud.banner.subtext && (
              <div className="text-xs font-medium text-slate-300">{hud.banner.subtext}</div>
            )}
          </div>
        </div>
      )}

      {/* COUNTDOWN OVERLAY */}
      {hud.phase === 'countdown' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-2xl border border-cyan-400/30 bg-slate-950/80 px-8 py-4 text-center backdrop-blur-md">
            <div className="text-xs font-bold uppercase tracking-widest text-cyan-300">
              GET READY
            </div>
            <div className="font-mono text-5xl font-black text-white">
              {Math.max(1, Math.ceil(hud.phaseTimer))}
            </div>
          </div>
        </div>
      )}

      {/* RESPAWN OVERLAY */}
      {hud.phase === 'playing' && self && !self.alive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="pointer-events-auto rounded-2xl border border-rose-400/30 bg-slate-950/85 px-7 py-4 text-center backdrop-blur-md shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-widest text-rose-400">
              SPLATTED!
            </div>
            <div className="mt-1 font-mono text-3xl font-black text-white">
              RESPAWN IN {Math.max(0.1, self.respawnTimer).toFixed(1)}s
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Press <span className="font-bold text-white">1–4</span> or click below to swap paintball marker
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM-CENTER TACTICAL HUD & 4-LOADOUT BAR */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
        {self && (
          <div className="pointer-events-none flex items-center gap-3 rounded-xl border border-white/10 bg-slate-950/80 px-4 py-1.5 backdrop-blur-md">
            {/* HP */}
            <div className="flex items-center gap-2">
              <Shield className="h-3.5 w-3.5 text-emerald-400" />
              <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full transition-all duration-75"
                  style={{
                    width: `${Math.max(0, Math.min(100, (self.hp / self.maxHp) * 100))}%`,
                    backgroundColor: self.hp > 40 ? self.color : '#f59e0b'
                  }}
                />
              </div>
              <span className="font-mono text-xs font-bold tabular-nums text-white w-7">
                {Math.max(0, Math.round(self.hp))}
              </span>
            </div>

            <div className="h-4 w-px bg-white/10" />

            {/* Dodge-Roll Cooldown */}
            <div className="flex items-center gap-2">
              <Zap
                className={`h-3.5 w-3.5 ${
                  dodgeReadyPct >= 1 ? 'text-cyan-300' : 'text-slate-500'
                }`}
              />
              <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${dodgeReadyPct * 100}%`,
                    backgroundColor: dodgeReadyPct >= 1 ? '#22d3ee' : '#64748b'
                  }}
                />
              </div>
              <span className="text-[11px] font-bold text-slate-300">
                {dodgeReadyPct >= 1 ? 'ROLL READY' : `${self.rollCooldown.toFixed(1)}s`}
              </span>
            </div>

            <div className="h-4 w-px bg-white/10" />

            {/* Personal K/D */}
            <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-slate-300">
              <Crosshair className="h-3.5 w-3.5 text-rose-400" />
              <span className="text-white">{self.kills}</span>
              <span className="text-slate-500">/</span>
              <span>{self.deaths}</span>
            </div>
          </div>
        )}

        {/* 4 Loadout Quick Bar */}
        <div className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-slate-950/85 p-1.5 backdrop-blur-md">
          {LOADOUT_ORDER.map((id) => {
            const spec = LOADOUTS[id];
            const active = selectedLoadout === id;
            return (
              <button
                key={id}
                onClick={() => selectLoadout(id)}
                className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-left transition ${
                  active
                    ? 'border border-cyan-400/70 bg-cyan-500/20 text-white shadow-sm'
                    : 'border border-transparent bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-md font-mono text-xs font-black ${
                    active ? 'bg-cyan-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {spec.key}
                </span>
                <div className="leading-tight">
                  <div className="text-xs font-bold">{spec.name}</div>
                  <div className="text-[10px] text-slate-400">{spec.tagline}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB SCOREBOARD OVERLAY */}
      {tabOpen && hud.phase !== 'match-end' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-2xl border border-white/15 bg-slate-950/90 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
              <div className="text-sm font-black uppercase tracking-wider text-cyan-300">
                CYBER PAINTBALL — {hud.mode}
              </div>
              <div className="font-mono text-xs text-slate-400">
                {formatClock(hud.matchTime)}
              </div>
            </div>
            <div className="space-y-1">
              <div className="grid grid-cols-12 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span className="col-span-5">Player</span>
                <span className="col-span-2 text-center">Marker</span>
                <span className="col-span-1 text-right">K</span>
                <span className="col-span-1 text-right">D</span>
                <span className="col-span-1 text-right">Cap</span>
                <span className="col-span-2 text-right">Score</span>
              </div>
              {sortedPlayers.map((p) => (
                <div
                  key={p.id}
                  className={`grid grid-cols-12 items-center rounded-lg px-2 py-1 text-xs ${
                    p.id === room.selfPlayerId ? 'bg-white/10 font-bold' : 'bg-white/5'
                  }`}
                >
                  <div className="col-span-5 flex items-center gap-2 truncate">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="truncate text-white">{p.name}</span>
                    {p.isBot && (
                      <span className="rounded bg-slate-800 px-1 text-[9px] text-slate-400">
                        BOT
                      </span>
                    )}
                  </div>
                  <span className="col-span-2 text-center text-[11px] text-slate-300">
                    {LOADOUTS[p.loadout].shortName}
                  </span>
                  <span className="col-span-1 text-right font-mono text-white">{p.kills}</span>
                  <span className="col-span-1 text-right font-mono text-slate-400">
                    {p.deaths}
                  </span>
                  <span className="col-span-1 text-right font-mono text-emerald-300">
                    {p.captures}
                  </span>
                  <span className="col-span-2 text-right font-mono font-bold text-cyan-300">
                    {p.score}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MATCH-END PODIUM OVERLAY */}
      {hud.phase === 'match-end' && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-3xl border border-white/15 bg-slate-950/95 p-6 shadow-2xl">
            <div className="flex flex-col items-center text-center">
              <Trophy
                className="h-10 w-10 mb-2"
                style={{ color: hud.winnerColor ?? '#34d399' }}
              />
              <h2
                className="text-3xl font-black uppercase tracking-wider"
                style={{ color: hud.winnerColor ?? '#ffffff' }}
              >
                {hud.winnerText ?? 'MATCH COMPLETE'}
              </h2>
              <p className="mt-1 text-xs font-semibold text-slate-400">
                {hud.mode} • Duration {formatClock(hud.matchTime)}
                {hud.mode !== 'Insta-Gib FFA' &&
                  ` • CYAN ${Math.floor(hud.teamAScore)} – ${Math.floor(hud.teamBScore)} MAGENTA`}
              </p>
            </div>

            <div className="mt-4 max-h-60 overflow-y-auto space-y-1 pr-1">
              {sortedPlayers.map((p, idx) => (
                <div
                  key={p.id}
                  className={`grid grid-cols-12 items-center rounded-lg px-3 py-1.5 text-xs ${
                    p.id === room.selfPlayerId ? 'bg-cyan-500/15 border border-cyan-400/30' : 'bg-white/5'
                  }`}
                >
                  <span className="col-span-1 font-mono text-slate-400">#{idx + 1}</span>
                  <div className="col-span-5 flex items-center gap-2 truncate">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="font-bold text-white truncate">{p.name}</span>
                  </div>
                  <span className="col-span-2 text-right font-mono text-slate-200">
                    {p.kills}K / {p.deaths}D
                  </span>
                  <span className="col-span-2 text-right font-mono text-emerald-300">
                    {p.captures > 0 ? `${p.captures} CAP` : ''}
                  </span>
                  <span className="col-span-2 text-right font-mono font-black text-cyan-300">
                    {p.score} PTS
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-center gap-3">
              {room.isHost ? (
                <button
                  onClick={handleRematch}
                  className="flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 transition"
                >
                  <RotateCcw className="h-4 w-4" />
                  Rematch (Fresh Arena)
                </button>
              ) : (
                <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs text-slate-300">
                  Waiting for host to start rematch…
                </div>
              )}
              <button
                onClick={onExitToLobby}
                className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-bold text-slate-200 hover:bg-white/10 transition"
              >
                Back to Lobby
              </button>
              <button
                onClick={onLeaveRoom}
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-300 hover:bg-rose-500/20 transition"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
