import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HelpCircle,
  LogOut,
  RotateCcw,
  Shield,
  Trophy,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { AirHockeyAudio } from './audio';
import { AirHockeyRenderer } from './renderer';
import { AirHockeySimulation, interpolateSnapshots } from './simulation';
import {
  HUD_THROTTLE_MS,
  SIM_DT,
  SNAPSHOT_INTERVAL_SEC,
  isAirHockeyPacket,
  parseSimConfig,
  type ClientInputPacket,
  type ClientInputState,
  type GoalBanner,
  type HostSnapshotPacket,
  type MatchPhase,
  type SnapEvent,
  type SnapPlayer
} from './types';
import './airhockey.css';

interface HudView {
  phase: MatchPhase;
  mode: HostSnapshotPacket['md'];
  scoreLimit: number;
  puckSpeed: HostSnapshotPacket['sp'];
  multiPuck: boolean;
  timer: number;
  countdown: number;
  sides: number;
  players: SnapPlayer[];
  puckCount: number;
  goalBanner: GoalBanner | null;
  winnerId: string | null;
  topKmh: number;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const NeonAirHockeyStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  const scoreLimitSetting = room.settings?.scoreLimit;
  const puckSpeedSetting = room.settings?.puckSpeed;
  const multiPuckSetting = room.settings?.multiPuck;

  const config = useMemo(() => {
    const settings: Record<string, string | number | boolean> = {};
    if (scoreLimitSetting !== undefined) settings.scoreLimit = scoreLimitSetting;
    if (puckSpeedSetting !== undefined) settings.puckSpeed = puckSpeedSetting;
    if (multiPuckSetting !== undefined) settings.multiPuck = multiPuckSetting;
    return parseSimConfig({
      ...roomRef.current,
      mode: room.mode,
      settings
    });
  }, [room.mode, scoreLimitSetting, puckSpeedSetting, multiPuckSetting]);

  const audioRef = useRef<AirHockeyAudio | null>(null);
  if (!audioRef.current) {
    audioRef.current = new AirHockeyAudio();
  }
  const rendererRef = useRef<AirHockeyRenderer | null>(null);
  if (!rendererRef.current) {
    rendererRef.current = new AirHockeyRenderer();
  }

  const simRef = useRef<AirHockeySimulation | null>(null);
  const prevSnapRef = useRef<HostSnapshotPacket | null>(null);
  const currSnapRef = useRef<HostSnapshotPacket | null>(null);
  const currSnapRecvAtRef = useRef<number>(performance.now());
  const lastEventSeqRef = useRef<number>(0);

  const keysRef = useRef<Set<string>>(new Set());
  const pointerWorldRef = useRef<{ x: number; y: number; active: boolean; lastClientX: number; lastClientY: number }>({
    x: 0,
    y: 0,
    active: false,
    lastClientX: 0,
    lastClientY: 0
  });
  const mouseDownRef = useRef<boolean>(false);
  const inputSeqRef = useRef<number>(1);

  const [muted, setMuted] = useState(false);
  const [showHelp, setShowHelp] = useState(true);
  const [hud, setHud] = useState<HudView | null>(null);

  const processEvents = useCallback((events: SnapEvent[]) => {
    if (!events || events.length === 0) return;
    const fresh: SnapEvent[] = [];
    for (const ev of events) {
      if (ev.seq > lastEventSeqRef.current) {
        lastEventSeqRef.current = ev.seq;
        fresh.push(ev);
      }
    }
    if (fresh.length === 0) return;

    rendererRef.current?.ingestEvents(fresh);
    const audio = audioRef.current;
    if (!audio) return;

    for (const ev of fresh) {
      switch (ev.ty) {
        case 'pad':
          audio.playPaddleHit(ev.v ?? 0.6, false);
          break;
        case 'smash':
          audio.playPaddleHit(ev.v ?? 1.1, true);
          break;
        case 'wall':
          audio.playWallPing(ev.v ?? 0.5, false);
          break;
        case 'sealed':
          audio.playWallPing(ev.v ?? 0.6, true);
          break;
        case 'goal':
          audio.playGoalHorn(false);
          break;
        case 'elim':
          audio.playGoalHorn(true);
          break;
        case 'spawn':
          audio.playPuckSpawn(ev.v === 1);
          break;
        case 'count':
          audio.playCountdownBeep(false);
          break;
        case 'go':
          audio.playCountdownBeep(true);
          break;
        case 'win':
          audio.playVictoryFanfare();
          break;
      }
    }
  }, []);

  // Initialize host simulation (depends ONLY on stable primitives + memoized config, never room/room.players)
  useEffect(() => {
    lastEventSeqRef.current = 0;
    rendererRef.current?.resetEffects();

    if (room.isHost) {
      const sim = new AirHockeySimulation(roomRef.current, config);
      simRef.current = sim;
      const initialSnap = sim.getSnapshot();
      prevSnapRef.current = initialSnap;
      currSnapRef.current = initialSnap;
      currSnapRecvAtRef.current = performance.now();
      window.lanforge?.lan?.sendGamePacket?.(initialSnap);
    } else {
      simRef.current = null;
      prevSnapRef.current = null;
      currSnapRef.current = null;
    }
  }, [room.isHost, room.roomId, room.startedAt, config]);

  // Subscribe to LAN packets
  useEffect(() => {
    const api = window.lanforge?.lan;
    if (!api?.onGamePacket) return;

    const unsub = api.onGamePacket(({ fromId, payload }) => {
      if (!isAirHockeyPacket(payload)) return;

      if (payload.t === 'ah:in' && roomRef.current.isHost && simRef.current) {
        simRef.current.setPlayerInput(fromId, {
          mx: payload.mx,
          my: payload.my,
          pm: payload.pm,
          ax: payload.ax,
          ay: payload.ay,
          sm: payload.sm,
          seq: payload.seq
        });
      } else if (payload.t === 'ah:snap' && !roomRef.current.isHost) {
        prevSnapRef.current = currSnapRef.current ?? payload;
        currSnapRef.current = payload;
        currSnapRecvAtRef.current = performance.now();
        processEvents(payload.ev);
      } else if (payload.t === 'ah:rematch' && !roomRef.current.isHost) {
        lastEventSeqRef.current = 0;
        rendererRef.current?.resetEffects();
      }
    });

    return () => {
      unsub();
    };
  }, [processEvents]);

  // Input listeners + window.blur cleanup
  useEffect(() => {
    const clearInputs = () => {
      keysRef.current.clear();
      mouseDownRef.current = false;
      pointerWorldRef.current.active = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      audioRef.current?.unlock();
      const code = e.code;
      if (
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
      keysRef.current.add(code);
      if (
        code === 'KeyA' ||
        code === 'KeyD' ||
        code === 'KeyW' ||
        code === 'KeyS' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown'
      ) {
        pointerWorldRef.current.active = false;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onVisibility = () => {
      if (document.hidden) clearInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInputs();
    };
  }, []);

  // Audio dispose on unmount
  useEffect(() => {
    return () => {
      audioRef.current?.dispose();
    };
  }, []);

  // Pointer handlers on canvas
  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer) return;
    const rect = canvas.getBoundingClientRect();
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;

    const prev = pointerWorldRef.current;
    if (!prev.active && Math.hypot(e.clientX - prev.lastClientX, e.clientY - prev.lastClientY) < 5) {
      return;
    }
    const world = renderer.screenToWorld(cssX, cssY);
    pointerWorldRef.current = {
      x: world.x,
      y: world.y,
      active: true,
      lastClientX: e.clientX,
      lastClientY: e.clientY
    };
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    audioRef.current?.unlock();
    if (e.button === 0) {
      mouseDownRef.current = true;
      handlePointerMove(e);
    }
  }, [handlePointerMove]);

  const handlePointerUp = useCallback(() => {
    mouseDownRef.current = false;
  }, []);

  // Host rematch handler
  const handleRematch = useCallback(() => {
    if (!roomRef.current.isHost || !simRef.current) return;
    lastEventSeqRef.current = 0;
    rendererRef.current?.resetEffects();
    simRef.current.resetMatch(roomRef.current, config);
    const snap = simRef.current.getSnapshot();
    prevSnapRef.current = snap;
    currSnapRef.current = snap;
    currSnapRecvAtRef.current = performance.now();
    window.lanforge?.lan?.sendGamePacket?.({ t: 'ah:rematch' });
    window.lanforge?.lan?.sendGamePacket?.(snap);
  }, [config]);

  const toggleMute = useCallback(() => {
    const next = audioRef.current?.toggleMute() ?? false;
    setMuted(next);
  }, []);

  // Main 60Hz simulation + 25Hz network + DPR<=1.5 canvas render loop
  useEffect(() => {
    let rafId = 0;
    let lastFrameMs = performance.now();
    let simAccum = 0;
    let snapAccum = 0;
    let clientInputAccum = 0;
    let lastHudMs = 0;
    let lastHudPhase: MatchPhase | null = null;
    let lastSentSmash = false;

    const sampleLocalInput = (): ClientInputState => {
      const keys = keysRef.current;
      let ax = 0;
      let ay = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) ax -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) ax += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) ay -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) ay += 1;
      const sm = keys.has('Space') || mouseDownRef.current;
      const ptr = pointerWorldRef.current;

      return {
        mx: Math.round(ptr.x * 10) / 10,
        my: Math.round(ptr.y * 10) / 10,
        pm: ptr.active,
        ax,
        ay,
        sm,
        seq: inputSeqRef.current++
      };
    };

    const frame = (nowMs: number) => {
      rafId = requestAnimationFrame(frame);

      const frameDt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      const localInput = sampleLocalInput();

      if (roomRef.current.isHost && simRef.current) {
        simRef.current.setPlayerInput(roomRef.current.selfPlayerId, localInput);

        simAccum += frameDt;
        let stepped = false;
        while (simAccum >= SIM_DT) {
          simRef.current.step();
          simAccum -= SIM_DT;
          stepped = true;
        }

        if (stepped) {
          const snap = simRef.current.getSnapshot();
          processEvents(snap.ev);
          prevSnapRef.current = currSnapRef.current ?? snap;
          currSnapRef.current = snap;
          currSnapRecvAtRef.current = nowMs;

          snapAccum += frameDt;
          if (snapAccum >= SNAPSHOT_INTERVAL_SEC || snap.ev.length > 0) {
            snapAccum = 0;
            window.lanforge?.lan?.sendGamePacket?.(snap);
          }
        }
      } else {
        // Client: send input at ~30Hz or immediately on smash rising edge
        clientInputAccum += frameDt;
        const smashEdge = localInput.sm && !lastSentSmash;
        if (clientInputAccum >= 1 / 30 || smashEdge) {
          clientInputAccum = 0;
          lastSentSmash = localInput.sm;
          const pkt: ClientInputPacket = {
            t: 'ah:in',
            mx: localInput.mx,
            my: localInput.my,
            pm: localInput.pm,
            ax: localInput.ax,
            ay: localInput.ay,
            sm: localInput.sm,
            seq: localInput.seq
          };
          window.lanforge?.lan?.sendGamePacket?.(pkt);
        } else if (!localInput.sm) {
          lastSentSmash = false;
        }
      }

      const curr = currSnapRef.current;
      const canvas = canvasRef.current;
      const renderer = rendererRef.current;

      if (curr && canvas && renderer) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const cssW = canvas.clientWidth || window.innerWidth;
        const cssH = canvas.clientHeight || window.innerHeight;
        const targetW = Math.max(1, Math.floor(cssW * dpr));
        const targetH = Math.max(1, Math.floor(cssH * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          let viewSnap = curr;
          if (!roomRef.current.isHost && prevSnapRef.current) {
            const elapsedMs = nowMs - currSnapRecvAtRef.current;
            const alpha = elapsedMs / (SNAPSHOT_INTERVAL_SEC * 1000);
            viewSnap = interpolateSnapshots(prevSnapRef.current, curr, alpha);
          }

          renderer.updateEffects(frameDt, viewSnap);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderer.render(ctx, cssW, cssH, viewSnap, roomRef.current.selfPlayerId, nowMs / 1000);
        }

        // Throttled React HUD sync (<= 12Hz)
        if (nowMs - lastHudMs >= HUD_THROTTLE_MS || curr.ph !== lastHudPhase) {
          lastHudMs = nowMs;
          lastHudPhase = curr.ph;
          setHud({
            phase: curr.ph,
            mode: curr.md,
            scoreLimit: curr.sl,
            puckSpeed: curr.sp,
            multiPuck: curr.mp === 1,
            timer: curr.tm,
            countdown: curr.cd,
            sides: curr.ns,
            players: curr.ps,
            puckCount: curr.pk.length,
            goalBanner: curr.gb,
            winnerId: curr.wn,
            topKmh: curr.topKmh
          });
        }
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [processEvents]);

  const sortedPlayers = useMemo(() => {
    if (!hud) return [];
    return [...hud.players].sort((a, b) => {
      if (hud.mode === 'classic') {
        return b.sc - a.sc || b.gl - a.gl;
      }
      if (a.el !== b.el) return a.el - b.el;
      return b.sc - a.sc || b.gl - a.gl;
    });
  }, [hud]);

  const aliveCount = useMemo(() => {
    if (!hud) return 0;
    return hud.players.filter((p) => !p.el).length;
  }, [hud]);

  const winnerPlayer = useMemo(() => {
    if (!hud?.winnerId) return null;
    return hud.players.find((p) => p.id === hud.winnerId) ?? null;
  }, [hud]);

  return (
    <div className="ah-stage">
      <canvas
        ref={canvasRef}
        className="ah-canvas"
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      />

      {/* Top HUD Bar */}
      <div className="ah-hud-top">
        <div className="ah-hud-group">
          <span className="ah-pill ah-pill-accent">
            <Shield size={13} />
            {config.modeLabel}
          </span>
          {hud && (
            <>
              <span className="ah-pill">
                {hud.mode === 'classic'
                  ? `FIRST TO ${hud.scoreLimit}`
                  : `${aliveCount}/${hud.sides} WALLS ALIVE`}
              </span>
              <span className="ah-pill ah-pill-purple">
                <Zap size={13} />
                {hud.puckSpeed}
                {hud.puckCount > 1 ? ` • ${hud.puckCount} PUCKS` : ''}
              </span>
              {hud.topKmh > 0 && <span className="ah-pill">TOP {hud.topKmh} KM/H</span>}
              <span className="ah-pill">{formatClock(hud.timer)}</span>
            </>
          )}
        </div>

        <div className="ah-hud-group">
          <button type="button" className="ah-btn" onClick={toggleMute} title="Toggle Audio">
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            className="ah-btn"
            onClick={() => setShowHelp((v) => !v)}
            title="Toggle Controls Hint"
          >
            <HelpCircle size={14} />
          </button>
          {room.isHost && (
            <button type="button" className="ah-btn" onClick={handleRematch}>
              <RotateCcw size={14} />
              Rematch
            </button>
          )}
          <button type="button" className="ah-btn" onClick={onExitToLobby}>
            Lobby
          </button>
          <button type="button" className="ah-btn ah-btn-danger" onClick={onLeaveRoom}>
            <LogOut size={14} />
            Leave
          </button>
        </div>
      </div>

      {/* Live Scoreboard */}
      {hud && (
        <div className="ah-scoreboard">
          <div className="ah-scoreboard-title">
            <span>{hud.mode === 'classic' ? 'SCOREBOARD' : 'WALL STANDINGS'}</span>
            <span>{hud.mode === 'classic' ? 'GOALS' : 'LIVES'}</span>
          </div>
          {sortedPlayers.map((p) => (
            <div
              key={p.id}
              className={`ah-score-row ${p.id === room.selfPlayerId ? 'is-self' : ''} ${p.el ? 'is-elim' : ''}`}
            >
              <div className="ah-score-left">
                <span className="ah-dot" style={{ backgroundColor: p.cl }} />
                <span className="ah-name">
                  {p.nm}
                  {p.bt ? ' (AI)' : ''}
                </span>
              </div>
              <span className="ah-val">{p.el ? 'SEALED' : p.sc}</span>
            </div>
          ))}
        </div>
      )}

      {/* Countdown Overlay */}
      {hud && hud.phase === 'countdown' && (
        <div className="ah-center-banner">
          <div className="ah-countdown-num">{Math.max(1, Math.ceil(hud.countdown))}</div>
        </div>
      )}

      {/* Goal / Elimination Flash Banner */}
      {hud && hud.goalBanner && hud.phase !== 'gameover' && (
        <div className="ah-center-banner">
          <div
            className="ah-goal-banner"
            style={{ '--banner-color': hud.goalBanner.color } as React.CSSProperties}
          >
            <div className="ah-goal-title">{hud.goalBanner.title}</div>
            <div className="ah-goal-sub">{hud.goalBanner.subtitle}</div>
          </div>
        </div>
      )}

      {/* Controls Hint */}
      {showHelp && hud && hud.phase !== 'gameover' && (
        <div className="ah-controls-hint">
          {hud.mode === 'classic' ? (
            <>
              Move Mallet: <strong>Mouse</strong> or <strong>WASD / Arrows</strong> • Power-Smash:{' '}
              <strong>Space / Left-Click</strong>
            </>
          ) : (
            <>
              Slide Wall Paddle: <strong>Mouse</strong> or <strong>A/D / Arrows</strong> • Power-Smash Lunge:{' '}
              <strong>Space / Left-Click</strong>
            </>
          )}
        </div>
      )}

      {/* Match Over Modal */}
      {hud && hud.phase === 'gameover' && (
        <div className="ah-modal-backdrop">
          <div className="ah-modal">
            <div className="ah-modal-header">
              <Trophy size={26} color={winnerPlayer?.cl ?? '#FACC15'} />
              <div>
                <div className="ah-modal-title" style={{ color: winnerPlayer?.cl ?? '#FACC15' }}>
                  {winnerPlayer ? `${winnerPlayer.nm} WINS!` : 'MATCH COMPLETE'}
                </div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>
                  {formatClock(hud.timer)} • Peak Shot {hud.topKmh} km/h
                </div>
              </div>
            </div>

            <div className="ah-modal-stats">
              {sortedPlayers.map((p, idx) => (
                <div key={p.id} className="ah-modal-row">
                  <div className="ah-score-left">
                    <span style={{ color: '#64748B', fontWeight: 800, width: 18 }}>#{idx + 1}</span>
                    <span className="ah-dot" style={{ backgroundColor: p.cl }} />
                    <span className="ah-name">
                      {p.nm}
                      {p.id === room.selfPlayerId ? ' (You)' : p.bt ? ' (AI)' : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 12, fontSize: 12, color: '#CBD5E1' }}>
                    <span>
                      {hud.mode === 'classic' ? `${p.sc} Goals` : p.el ? 'Eliminated' : `${p.sc} Lives`}
                    </span>
                    <span style={{ color: '#94A3B8' }}>{p.gl} G • {p.sv} Hits</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="ah-modal-actions">
              <button type="button" className="ah-btn" onClick={onExitToLobby}>
                Back to Lobby
              </button>
              {room.isHost && (
                <button type="button" className="ah-btn ah-btn-primary" onClick={handleRematch}>
                  <RotateCcw size={14} />
                  Play Again
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
