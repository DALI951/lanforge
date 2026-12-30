import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  LogOut,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { LightCycleAudio } from './audio';
import { LightCycleRenderer } from './renderer';
import {
  ClientStateInterpolator,
  FIXED_DT,
  LightCycleSimulation
} from './simulation';
import {
  turnLeft,
  turnRight,
  type ClientInputPacket,
  type Dir,
  type FeedEvent,
  type HostPacket,
  type MatchPhase,
  type SimulationState,
  type SteeringMode,
  type WorldEventPacket
} from './types';
import './styles.css';

interface HudSnapshot {
  arenaW: number;
  arenaH: number;
  mode: string;
  speedTier: string;
  phaseJumps: boolean;
  roundNumber: number;
  matchElapsed: number;
  phase: MatchPhase;
  phaseTimer: number;
  phaseDuration: number;
  roundsToWin: number;
  teamScores: { A: number; B: number };
  lastRoundWinnerIdx: number | null;
  lastRoundWinnerTeam: 'A' | 'B' | null;
  lastRoundDraw: boolean;
  matchWinnerIdx: number | null;
  matchWinnerTeam: 'A' | 'B' | null;
  autoBotCount: number;
  cycles: Array<{
    idx: number;
    id: string;
    name: string;
    color: string;
    team: 'A' | 'B' | 'FFA';
    alive: boolean;
    roundsWon: number;
    kills: number;
    deaths: number;
    slipTime: number;
    jumpUsedCount: number;
    matchScore: number;
    orbsCollected: number;
    isBot: boolean;
  }>;
  local: {
    alive: boolean;
    energy: number;
    boosting: boolean;
    slipActive: boolean;
    jumpsLeft: number;
    jumpCooldown: number;
    speedEstimate: number;
    orbsCollected: number;
  } | null;
  feed: FeedEvent[];
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function buildHudSnapshot(
  state: SimulationState,
  selfId: string,
  feed: FeedEvent[]
): HudSnapshot {
  const lc = state.cycles.find((c) => c.id === selfId);
  const localSpeed = lc
    ? Math.round(
        Math.min(
          58,
          state.settings.baseSpeed *
            (lc.slipActive ? 1 + state.settings.slipBonus : 1) *
            (lc.boosting ? state.settings.boostMultiplier : 1)
        )
      )
    : 0;

  return {
    arenaW: state.arenaW,
    arenaH: state.arenaH,
    mode: state.settings.mode,
    speedTier: state.settings.speedTier,
    phaseJumps: state.settings.phaseJumps,
    roundNumber: state.roundNumber,
    matchElapsed: state.matchElapsed,
    phase: state.phase,
    phaseTimer: state.phaseTimer,
    phaseDuration: state.phaseDuration,
    roundsToWin: state.settings.roundsToWin,
    teamScores: { ...state.teamScores },
    lastRoundWinnerIdx: state.lastRoundWinnerIdx,
    lastRoundWinnerTeam: state.lastRoundWinnerTeam,
    lastRoundDraw: state.lastRoundDraw,
    matchWinnerIdx: state.matchWinnerIdx,
    matchWinnerTeam: state.matchWinnerTeam,
    autoBotCount: state.autoBotCount,
    cycles: state.cycles.map((c) => ({
      idx: c.idx,
      id: c.id,
      name: c.name,
      color: c.color,
      team: c.team,
      alive: c.alive,
      roundsWon: c.roundsWon,
      kills: c.kills,
      deaths: c.deaths,
      slipTime: c.slipTime,
      jumpUsedCount: c.jumpUsedCount,
      matchScore: c.matchScore,
      orbsCollected: c.orbsCollected,
      isBot: c.isBot
    })),
    local: lc
      ? {
          alive: lc.alive,
          energy: lc.energy,
          boosting: lc.boosting,
          slipActive: lc.slipActive,
          jumpsLeft: lc.jumpsLeft,
          jumpCooldown: lc.jumpCooldown,
          speedEstimate: localSpeed,
          orbsCollected: lc.orbsCollected
        }
      : null,
    feed: feed.slice(0, 3)
  };
}

export const StageComponent: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  const [muted, setMuted] = useState(false);
  const [steeringMode, setSteeringMode] = useState<SteeringMode>('absolute');
  const steeringModeRef = useRef<SteeringMode>('absolute');
  steeringModeRef.current = steeringMode;

  const [autoBotChoice, setAutoBotChoice] = useState<number>(3);
  const autoBotChoiceRef = useRef<number>(3);
  autoBotChoiceRef.current = autoBotChoice;

  const [hud, setHud] = useState<HudSnapshot | null>(null);

  // Core imperative engines
  const audioRef = useRef<LightCycleAudio | null>(null);
  const rendererRef = useRef<LightCycleRenderer | null>(null);
  const simRef = useRef<LightCycleSimulation | null>(null);
  const interpRef = useRef<ClientStateInterpolator | null>(null);

  // Input refs
  const inputRef = useRef({
    dir: null as Dir | null,
    dirSeq: 0,
    boost: false,
    jumpSeq: 0,
    netSeq: 0,
    relPendingDir: null as Dir | null,
    relPendingAt: 0
  });

  const feedRef = useRef<FeedEvent[]>([]);
  const feedSeqRef = useRef(1);
  const prevPhaseRef = useRef<MatchPhase>('countdown');
  const prevCountdownDigitRef = useRef<number>(9);
  const lastInputSentAtRef = useRef(0);
  const lastInputSigRef = useRef('');

  const isSoloRoom = room.players.length === 1;

  // Toggle SFX mute
  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioRef.current?.unlock();
    audioRef.current?.setMuted(next);
  };

  // Host rematch / reset match
  const handleRematch = () => {
    if (!roomRef.current.isHost || !simRef.current) return;
    audioRef.current?.unlock();
    feedRef.current = [];
    rendererRef.current?.clearEffects();
    simRef.current.resetMatch(
      roomRef.current.players,
      roomRef.current.mode,
      roomRef.current.settings,
      roomRef.current.players.length === 1 ? autoBotChoiceRef.current : 0
    );
    const snap = simRef.current.buildFullSnapshot();
    const hasRemote = roomRef.current.players.some((p) => !p.isBot && p.id !== roomRef.current.selfPlayerId);
    if (hasRemote) {
      void window.lanforge?.lan?.sendGamePacket(snap);
    }
    prevPhaseRef.current = 'countdown';
    prevCountdownDigitRef.current = 9;
    setHud(buildHudSnapshot(simRef.current.state, roomRef.current.selfPlayerId, []));
  };

  const handleAutoBotsChange = (count: number) => {
    setAutoBotChoice(count);
    autoBotChoiceRef.current = count;
    if (!roomRef.current.isHost || !simRef.current) return;
    feedRef.current = [];
    rendererRef.current?.clearEffects();
    simRef.current.resetMatch(
      roomRef.current.players,
      roomRef.current.mode,
      roomRef.current.settings,
      count
    );
    prevPhaseRef.current = 'countdown';
    prevCountdownDigitRef.current = 9;
    setHud(buildHudSnapshot(simRef.current.state, roomRef.current.selfPlayerId, []));
  };

  // Keep host roster synced if someone joins/leaves mid-match
  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.updateRosterPlayers(room.players);
    }
  }, [room.isHost, room.players]);

  // Main game engine lifecycle
  useEffect(() => {
    const audio = new LightCycleAudio();
    const renderer = new LightCycleRenderer();
    audioRef.current = audio;
    rendererRef.current = renderer;
    feedRef.current = [];

    const reducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      document.querySelector('.reduced-motion') !== null;

    const sendPacket = (payload: unknown) => {
      try {
        void window.lanforge?.lan?.sendGamePacket(payload);
      } catch {
        // Safe standalone web fallback
      }
    };

    const hasRemoteHumans = () =>
      roomRef.current.players.some((p) => !p.isBot && p.id !== roomRef.current.selfPlayerId);

    const processEvents = (events: WorldEventPacket[], state: SimulationState) => {
      if (events.length === 0) return;
      renderer.triggerEvents(events, state, roomRef.current.selfPlayerId, reducedMotion);

      const now = performance.now();
      for (const ev of events) {
        const actor = state.cycles[ev.cIdx];
        const isLocal = actor?.id === roomRef.current.selfPlayerId;

        if (ev.k === 'turn') {
          audio.playTurn(isLocal);
        } else if (ev.k === 'jump') {
          audio.playJump();
        } else if (ev.k === 'land') {
          audio.playLand();
        } else if (ev.k === 'orb') {
          if (isLocal) audio.playOrbPickup();
        } else if (ev.k === 'die') {
          audio.playShatter(isLocal);
          const killer = ev.otherIdx !== undefined && ev.otherIdx >= 0 ? state.cycles[ev.otherIdx] : undefined;
          if (actor) {
            feedRef.current.unshift({
              id: feedSeqRef.current++,
              killerName: killer?.name,
              killerColor: killer?.color,
              victimName: actor.name,
              victimColor: actor.color,
              reason: ev.reason ?? 'trail',
              createdAt: now
            });
            if (feedRef.current.length > 5) feedRef.current.pop();
          }
        } else if (ev.k === 'round') {
          if (!ev.draw) audio.playRoundWin(false);
        } else if (ev.k === 'match') {
          audio.playRoundWin(true);
        }
      }
    };

    const updateAudioPhase = (state: SimulationState) => {
      if (state.phase === 'countdown') {
        const digit = Math.ceil(state.phaseTimer / 0.45);
        if (digit !== prevCountdownDigitRef.current && digit >= 1 && digit <= 3) {
          prevCountdownDigitRef.current = digit;
          audio.playCountdownBeep(false);
        }
      } else if (prevPhaseRef.current === 'countdown' && state.phase === 'playing') {
        audio.playCountdownBeep(true);
        prevCountdownDigitRef.current = 9;
      }
      prevPhaseRef.current = state.phase;

      const local = state.cycles.find((c) => c.id === roomRef.current.selfPlayerId);
      const speedNorm = Math.min(1, state.settings.baseSpeed / 40);
      audio.updateEngine(
        state.phase === 'playing' && Boolean(local?.alive),
        speedNorm,
        Boolean(local?.boosting),
        Boolean(local?.slipActive),
        Boolean(local && local.jumpTimer > 0)
      );
    };

    const pushLocalInputToNetworkOrSim = (force = false) => {
      const inp = inputRef.current;
      if (roomRef.current.isHost) {
        simRef.current?.setPlayerInput(roomRef.current.selfPlayerId, {
          dir: inp.dir,
          dirSeq: inp.dirSeq,
          boost: inp.boost,
          jumpSeq: inp.jumpSeq
        });
        return;
      }

      const now = performance.now();
      const sig = `${inp.dir ?? 'n'}:${inp.dirSeq}:${inp.boost ? 1 : 0}:${inp.jumpSeq}`;
      const changed = sig !== lastInputSigRef.current;
      if (!force && !changed && now - lastInputSentAtRef.current < 120) return;
      if (!force && !changed && !inp.boost) return;

      lastInputSigRef.current = sig;
      lastInputSentAtRef.current = now;
      inp.netSeq += 1;
      const pkt: ClientInputPacket = {
        dir: 'c2h',
        t: 'in',
        seq: inp.netSeq,
        d: inp.dir,
        dSeq: inp.dirSeq,
        b: inp.boost ? 1 : 0,
        jSeq: inp.jumpSeq
      };
      sendPacket(pkt);
    };

    // Initialize Host simulation OR Client interpolator
    let hostSim: LightCycleSimulation | null = null;
    let clientInterp: ClientStateInterpolator | null = null;

    if (roomRef.current.isHost) {
      hostSim = new LightCycleSimulation(
        roomRef.current.players,
        roomRef.current.mode,
        roomRef.current.settings,
        roomRef.current.players.length === 1 ? autoBotChoiceRef.current : 0
      );
      simRef.current = hostSim;
      if (hasRemoteHumans()) {
        sendPacket(hostSim.buildFullSnapshot());
      }
      setHud(buildHudSnapshot(hostSim.state, roomRef.current.selfPlayerId, []));
    } else {
      clientInterp = new ClientStateInterpolator();
      interpRef.current = clientInterp;
      sendPacket({ dir: 'c2h', t: 'sync' });
    }

    // Subscribe to LAN packets
    const unsubPacket =
      window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const pkt = payload as { dir?: string; t?: string };

        if (roomRef.current.isHost && hostSim) {
          if (pkt.dir !== 'c2h' || fromId === roomRef.current.selfPlayerId) return;
          if (pkt.t === 'sync') {
            sendPacket(hostSim.buildFullSnapshot());
          } else if (pkt.t === 'in') {
            const inp = payload as ClientInputPacket;
            hostSim.setPlayerInput(fromId, {
              dir: inp.d,
              dirSeq: inp.dSeq,
              boost: inp.b === 1,
              jumpSeq: inp.jSeq
            });
          }
          return;
        }

        // Client side
        if (!roomRef.current.isHost && clientInterp) {
          if (pkt.dir !== 'h2c') return;
          const hp = payload as HostPacket;
          if (hp.t === 'snap') {
            const prevRound = clientInterp.state?.roundNumber ?? -1;
            const prevSeq = clientInterp.snapSeq;
            clientInterp.applySnapshot(hp);
            if (prevRound !== hp.roundNumber || (prevSeq !== hp.snapSeq && hp.phase === 'countdown' && hp.tick < 20)) {
              renderer.clearEffects();
              if (hp.roundNumber === 1 && hp.tick < 20) feedRef.current = [];
            }
          } else if (hp.t === 'delta') {
            const res = clientInterp.applyDelta(hp);
            if (!res.ok) {
              sendPacket({ dir: 'c2h', t: 'sync' });
            } else if (clientInterp.state && res.events.length > 0) {
              processEvents(res.events, clientInterp.state);
            }
          }
        }
      }) ?? (() => {});

    // Keyboard controls (zero-latency capture!)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      audio.unlock();

      const key = e.key;
      const lower = key.toLowerCase();

      if (
        key === 'ArrowUp' ||
        key === 'ArrowDown' ||
        key === 'ArrowLeft' ||
        key === 'ArrowRight' ||
        key === ' '
      ) {
        e.preventDefault();
      }

      if (e.repeat) return;

      if (key === 'Enter' && roomRef.current.isHost && hostSim?.state.phase === 'match-over') {
        handleRematch();
        return;
      }

      const inp = inputRef.current;

      if (lower === 'shift' || key === 'Shift') {
        inp.boost = true;
        pushLocalInputToNetworkOrSim(true);
        return;
      }

      if (key === ' ') {
        inp.jumpSeq += 1;
        pushLocalInputToNetworkOrSim(true);
        return;
      }

      const activeState = hostSim?.state ?? clientInterp?.state;
      const localCycle = activeState?.cycles.find((c) => c.id === roomRef.current.selfPlayerId);

      if (steeringModeRef.current === 'relative') {
        if (!localCycle || !localCycle.alive) return;
        const now = performance.now();
        // Use queued dir for rapid double-tap U-turns!
        let refDir: Dir = localCycle.dir;
        if (localCycle.turnQueue && localCycle.turnQueue.length > 0) {
          refDir = localCycle.turnQueue[localCycle.turnQueue.length - 1];
        } else if (inp.relPendingDir !== null && now - inp.relPendingAt < 180) {
          refDir = inp.relPendingDir;
        }
        if (key === 'ArrowLeft' || lower === 'a') {
          const nextD = turnLeft(refDir);
          inp.dir = nextD;
          inp.dirSeq += 1;
          inp.relPendingDir = nextD;
          inp.relPendingAt = now;
          pushLocalInputToNetworkOrSim(true);
        } else if (key === 'ArrowRight' || lower === 'd') {
          const nextD = turnRight(refDir);
          inp.dir = nextD;
          inp.dirSeq += 1;
          inp.relPendingDir = nextD;
          inp.relPendingAt = now;
          pushLocalInputToNetworkOrSim(true);
        }
        return;
      }

      // Absolute WASD / Arrow Keys steering
      let reqDir: Dir | null = null;
      if (key === 'ArrowUp' || lower === 'w') reqDir = 0;
      else if (key === 'ArrowRight' || lower === 'd') reqDir = 1;
      else if (key === 'ArrowDown' || lower === 's') reqDir = 2;
      else if (key === 'ArrowLeft' || lower === 'a') reqDir = 3;

      if (reqDir !== null) {
        inp.dir = reqDir;
        inp.dirSeq += 1;
        pushLocalInputToNetworkOrSim(true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift' || e.key.toLowerCase() === 'shift') {
        inputRef.current.boost = false;
        pushLocalInputToNetworkOrSim(true);
      }
    };

    const handleBlur = () => {
      inputRef.current.boost = false;
      pushLocalInputToNetworkOrSim(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    // High-FPS animation + fixed-timestep sim loop
    let rafId = 0;
    let lastFrameMs = performance.now();
    let accumulator = 0;
    let lastHudUpdateMs = 0;
    let lastFullSnapMs = performance.now();
    let lastSyncRetryMs = performance.now();
    let lastBroadcastTick = -1;
    let prevRoundNumber = hostSim?.state.roundNumber ?? -1;

    const tickLoop = (nowMs: number) => {
      const rawDt = Math.min(0.1, (nowMs - lastFrameMs) / 1000);
      lastFrameMs = nowMs;

      if (roomRef.current.isHost && hostSim) {
        accumulator += rawDt;
        let stepped = false;
        while (accumulator >= FIXED_DT) {
          hostSim.step(FIXED_DT);
          accumulator -= FIXED_DT;
          stepped = true;

          const evs = hostSim.consumeLocalEvents();
          if (evs.length > 0) processEvents(evs, hostSim.state);

          // Broadcast delta at 30Hz (every 2nd host tick) when remote clients are present
          // Full snapshots are sent only on round transitions or explicit client sync requests (never full trail history every 1.8s)
          if (hasRemoteHumans() && hostSim.state.tick - lastBroadcastTick >= 2) {
            lastBroadcastTick = hostSim.state.tick;
            if (hostSim.state.roundNumber !== prevRoundNumber || nowMs - lastFullSnapMs >= 8000) {
              prevRoundNumber = hostSim.state.roundNumber;
              lastFullSnapMs = nowMs;
              sendPacket(hostSim.buildFullSnapshot());
            } else {
              sendPacket(hostSim.buildDeltaPacket());
            }
          }
        }

        if (stepped) {
          updateAudioPhase(hostSim.state);
        }

        if (canvasRef.current) {
          renderer.render(
            canvasRef.current,
            hostSim.state,
            roomRef.current.selfPlayerId,
            reducedMotion
          );
        }

        if (nowMs - lastHudUpdateMs >= 80) {
          lastHudUpdateMs = nowMs;
          // Prune expired kill-feed items
          feedRef.current = feedRef.current.filter((f) => nowMs - f.createdAt < 4800);
          setHud(buildHudSnapshot(hostSim.state, roomRef.current.selfPlayerId, feedRef.current));
        }
      } else if (clientInterp) {
        // Retry sync until initial snapshot arrives
        if (!clientInterp.state && nowMs - lastSyncRetryMs > 650) {
          lastSyncRetryMs = nowMs;
          sendPacket({ dir: 'c2h', t: 'sync' });
        }
        pushLocalInputToNetworkOrSim(false);

        if (clientInterp.state) {
          clientInterp.getInterpolatedCycles();
          updateAudioPhase(clientInterp.state);
          if (canvasRef.current) {
            renderer.render(
              canvasRef.current,
              clientInterp.state,
              roomRef.current.selfPlayerId,
              reducedMotion
            );
          }
          if (nowMs - lastHudUpdateMs >= 80) {
            lastHudUpdateMs = nowMs;
            feedRef.current = feedRef.current.filter((f) => nowMs - f.createdAt < 4800);
            setHud(
              buildHudSnapshot(clientInterp.state, roomRef.current.selfPlayerId, feedRef.current)
            );
          }
        }
      }

      rafId = requestAnimationFrame(tickLoop);
    };

    rafId = requestAnimationFrame(tickLoop);

    return () => {
      cancelAnimationFrame(rafId);
      unsubPacket();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      audio.dispose();
    };
  }, [room.roomId, room.isHost, room.mode]);

  const sortedPodium = hud
    ? [...hud.cycles].sort((a, b) => {
        if (hud.mode === 'Team Ribbons') {
          const teamWin = hud.matchWinnerTeam;
          if (teamWin) {
            if (a.team === teamWin && b.team !== teamWin) return -1;
            if (b.team === teamWin && a.team !== teamWin) return 1;
          }
        }
        if (b.roundsWon !== a.roundsWon) return b.roundsWon - a.roundsWon;
        if (b.kills !== a.kills) return b.kills - a.kills;
        return b.matchScore - a.matchScore;
      })
    : [];

  const roundWinner =
    hud && hud.lastRoundWinnerIdx !== null ? hud.cycles[hud.lastRoundWinnerIdx] : null;
  const matchWinner =
    hud && hud.matchWinnerIdx !== null ? hud.cycles[hud.matchWinnerIdx] : null;

  const countdownNum =
    hud && hud.phase === 'countdown' ? Math.max(1, Math.ceil(hud.phaseTimer / 0.45)) : 0;

  return (
    <div className="lcr-root">
      {/* Top Studio Telemetry Bar */}
      <header className="lcr-topbar">
        <div className="lcr-brand-cluster">
          <div className="lcr-title-badge">
            <span className="lcr-kicker">GRID 06 • R{hud?.roundNumber ?? 1}</span>
            <span className="lcr-title">LIGHT-CYCLE ROYALE</span>
          </div>
          <span className={`lcr-pill ${hud?.mode === 'Hyper Speed' ? 'is-hyper' : ''}`}>
            {hud?.mode ?? room.mode}
          </span>
          {hud && (
            <span className="lcr-pill is-grid">
              {hud.arenaW}×{hud.arenaH}
            </span>
          )}
        </div>

        {/* Scoreboard Pips (Team A vs Team B OR 1-10P FFA Chips) */}
        <div className="lcr-scorestrip" aria-label="Round scores">
          {hud?.mode === 'Team Ribbons' ? (
            <div className="lcr-team-board">
              <div className="lcr-team-side" style={{ color: '#22D3EE' }}>
                <span>CYAN</span>
                <span className="lcr-pips">
                  {hud.roundsToWin <= 8 ? (
                    Array.from({ length: hud.roundsToWin }).map((_, i) => (
                      <span
                        key={i}
                        className={`lcr-pip ${i < hud.teamScores.A ? 'is-filled' : ''}`}
                        style={{
                          background: i < hud.teamScores.A ? '#22D3EE' : undefined,
                          color: '#22D3EE'
                        }}
                      />
                    ))
                  ) : (
                    <span>{hud.teamScores.A}/{hud.roundsToWin}</span>
                  )}
                </span>
              </div>
              <span className="lcr-team-vs">VS</span>
              <div className="lcr-team-side" style={{ color: '#FB7185' }}>
                <span className="lcr-pips">
                  {hud.roundsToWin <= 8 ? (
                    Array.from({ length: hud.roundsToWin }).map((_, i) => (
                      <span
                        key={i}
                        className={`lcr-pip ${i < hud.teamScores.B ? 'is-filled' : ''}`}
                        style={{
                          background: i < hud.teamScores.B ? '#FB7185' : undefined,
                          color: '#FB7185'
                        }}
                      />
                    ))
                  ) : (
                    <span>{hud.teamScores.B}/{hud.roundsToWin}</span>
                  )}
                </span>
                <span>CORAL</span>
              </div>
            </div>
          ) : (
            hud?.cycles.map((c) => {
              const isSelf = c.id === room.selfPlayerId;
              return (
                <div
                  key={c.id}
                  className={`lcr-score-chip ${isSelf ? 'is-self' : ''} ${!c.alive ? 'is-dead' : ''}`}
                  title={`${c.name} — ${c.roundsWon} wins, ${c.kills} cuts`}
                >
                  <span
                    className="lcr-dot"
                    style={{ background: c.color, boxShadow: c.alive ? `0 0 8px ${c.color}` : 'none' }}
                  />
                  <span>{isSelf ? 'YOU' : c.name.slice(0, 7)}</span>
                  <span className="lcr-pips">
                    {hud.roundsToWin <= 7 ? (
                      Array.from({ length: hud.roundsToWin }).map((_, i) => (
                        <span
                          key={i}
                          className={`lcr-pip ${i < c.roundsWon ? 'is-filled' : ''}`}
                          style={{
                            background: i < c.roundsWon ? c.color : undefined,
                            color: c.color
                          }}
                        />
                      ))
                    ) : (
                      <span style={{ color: c.color, fontFamily: 'var(--font-mono)' }}>
                        {c.roundsWon}
                      </span>
                    )}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Utility Actions */}
        <div className="lcr-actions">
          <div className="lcr-timer" title="Elapsed match time">
            {formatClock(hud?.matchElapsed ?? 0)}
          </div>

          {room.isHost && isSoloRoom && (
            <select
              className="lcr-select"
              value={autoBotChoice}
              onChange={(e) => handleAutoBotsChange(Number(e.target.value))}
              aria-label="AI rival count"
              title="Choose AI rivals for solo play"
            >
              <option value={0}>Solo Trial</option>
              <option value={3}>3 AI Rivals</option>
              <option value={5}>5 AI Rivals</option>
              <option value={7}>7 AI Rivals</option>
              <option value={9}>9 AI Swarm</option>
            </select>
          )}

          <button
            type="button"
            className={`lcr-btn ${steeringMode === 'relative' ? 'is-active' : ''}`}
            onClick={() => setSteeringMode((m) => (m === 'absolute' ? 'relative' : 'absolute'))}
            title="Toggle Absolute (WASD/Arrows) vs Relative Left/Right steering"
          >
            <Compass size={13} />
            {steeringMode === 'absolute' ? 'ABS' : 'REL'}
          </button>

          <button
            type="button"
            className="lcr-btn"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            title={muted ? 'Unmute SFX' : 'Mute SFX'}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>

          {room.isHost && (
            <button
              type="button"
              className="lcr-btn"
              onClick={handleRematch}
              title="Restart match immediately"
            >
              <RotateCcw size={13} />
              Rematch
            </button>
          )}

          {room.isHost && (
            <button
              type="button"
              className="lcr-btn"
              onClick={onExitToLobby}
              title="Return squad to pre-game lobby"
            >
              <ArrowLeft size={13} />
              Lobby
            </button>
          )}

          <button
            type="button"
            className="lcr-btn is-danger"
            onClick={onLeaveRoom}
            title="Leave room"
          >
            <LogOut size={13} />
            Leave
          </button>
        </div>
      </header>

      {/* Main High-FPS Canvas Arena */}
      <div className="lcr-arena-wrap">
        <canvas ref={canvasRef} className="lcr-canvas" />

        {/* Arena Metadata Chips */}
        <div className="lcr-arena-tag">
          <span className="lcr-arena-chip">
            {hud ? `${hud.speedTier.toUpperCase()} SPEED` : 'SYNCING...'}
          </span>
          {hud?.mode === 'Endless Tail' && hud.local && (
            <span className="lcr-arena-chip" style={{ color: '#86EFAC', borderColor: 'rgba(52,211,153,0.4)' }}>
              ORBS {hud.local.orbsCollected}
            </span>
          )}
          {hud && !hud.phaseJumps && (
            <span className="lcr-arena-chip" style={{ color: '#FDE68A' }}>
              NO JUMPS
            </span>
          )}
        </div>

        {/* Kill Feed */}
        {hud && hud.feed.length > 0 && (
          <div className="lcr-feed" aria-live="polite">
            {hud.feed.map((f) => (
              <div key={f.id} className="lcr-feed-item">
                {f.killerName ? (
                  <>
                    <span style={{ color: f.killerColor }}>{f.killerName}</span>
                    <span style={{ color: '#94A3B8' }}>
                      {f.reason === 'head-on' ? '⇄' : 'CUT'}
                    </span>
                    <span style={{ color: f.victimColor }}>{f.victimName}</span>
                  </>
                ) : (
                  <>
                    <span style={{ color: f.victimColor }}>{f.victimName}</span>
                    <span style={{ color: '#94A3B8' }}>
                      {f.reason === 'wall' ? 'HIT WALL' : 'SELF-CUT'}
                    </span>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Waiting for Host Sync (Clients on frame 1) */}
        {!hud && (
          <div className="lcr-countdown">
            <div className="lcr-countdown-round">CONNECTING TO HOST GRID...</div>
          </div>
        )}

        {/* Countdown Overlay */}
        {hud?.phase === 'countdown' && (
          <div className="lcr-countdown">
            <div className="lcr-countdown-round">
              ROUND {hud.roundNumber} • {hud.mode.toUpperCase()}
            </div>
            <div key={countdownNum} className="lcr-countdown-num">
              {countdownNum}
            </div>
          </div>
        )}

        {/* Instant 1.5s Round Victory Banner */}
        {hud?.phase === 'round-over' && (
          <div className="lcr-round-banner">
            <div className="lcr-round-card">
              <div className="lcr-round-kicker">
                {hud.cycles.length === 1
                  ? 'CYCLE SHATTERED'
                  : hud.lastRoundDraw
                    ? 'SIMULTANEOUS SHATTER'
                    : `ROUND ${hud.roundNumber} WINNER`}
              </div>
              <div
                className="lcr-round-winner"
                style={{
                  color: hud.lastRoundDraw
                    ? '#CBD5E1'
                    : hud.lastRoundWinnerTeam === 'A'
                      ? '#22D3EE'
                      : hud.lastRoundWinnerTeam === 'B'
                        ? '#FB7185'
                        : roundWinner?.color ?? '#22D3EE'
                }}
              >
                {hud.cycles.length === 1
                  ? 'TRY AGAIN'
                  : hud.lastRoundDraw
                    ? 'DRAW!'
                    : hud.lastRoundWinnerTeam === 'A'
                      ? 'TEAM CYAN'
                      : hud.lastRoundWinnerTeam === 'B'
                        ? 'TEAM CORAL'
                        : roundWinner?.name ?? 'SURVIVOR'}
              </div>
              <div className="lcr-label">
                NEXT ROUND IN {Math.max(0, hud.phaseTimer).toFixed(1)}S
              </div>
              <div className="lcr-reset-track">
                <div
                  className="lcr-reset-fill"
                  style={{
                    transform: `scaleX(${Math.max(0, Math.min(1, hud.phaseTimer / Math.max(0.01, hud.phaseDuration)))})`,
                    background:
                      hud.lastRoundWinnerTeam === 'B'
                        ? '#FB7185'
                        : roundWinner?.color ?? '#22D3EE'
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Match Championship Podium */}
        {hud?.phase === 'match-over' && (
          <div className="lcr-match-overlay">
            <div className="lcr-match-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <Trophy size={22} color="#FACC15" />
                <div>
                  <div className="lcr-kicker" style={{ color: '#FACC15' }}>
                    MATCH COMPLETE • {hud.roundNumber} ROUNDS
                  </div>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.65rem',
                      fontWeight: 900,
                      color:
                        hud.matchWinnerTeam === 'A'
                          ? '#22D3EE'
                          : hud.matchWinnerTeam === 'B'
                            ? '#FB7185'
                            : matchWinner?.color ?? '#F8FAFC'
                    }}
                  >
                    {hud.matchWinnerTeam === 'A'
                      ? 'TEAM CYAN DOMINATES'
                      : hud.matchWinnerTeam === 'B'
                        ? 'TEAM CORAL DOMINATES'
                        : `${matchWinner?.name ?? 'CHAMPION'} WINS THE GRID`}
                  </div>
                </div>
              </div>

              <div className="lcr-podium-list">
                <div
                  className="lcr-podium-row"
                  style={{ background: 'transparent', borderColor: 'transparent', paddingBlock: 4 }}
                >
                  <span className="lcr-label">#</span>
                  <span className="lcr-label">RIDER</span>
                  <span className="lcr-label" style={{ textAlign: 'right' }}>WINS</span>
                  <span className="lcr-label" style={{ textAlign: 'right' }}>CUTS</span>
                  <span className="lcr-label" style={{ textAlign: 'right' }}>SLIP</span>
                </div>
                {sortedPodium.map((c, idx) => (
                  <div key={c.id} className={`lcr-podium-row ${idx === 0 ? 'is-champ' : ''}`}>
                    <span className="lcr-stat-num" style={{ textAlign: 'left', color: idx === 0 ? '#FACC15' : '#94A3B8' }}>
                      {idx + 1}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className="lcr-dot" style={{ background: c.color }} />
                      <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.name}
                        {c.id === room.selfPlayerId ? ' (YOU)' : ''}
                      </span>
                    </div>
                    <span className="lcr-stat-num" style={{ color: c.color }}>{c.roundsWon}</span>
                    <span className="lcr-stat-num">{c.kills}</span>
                    <span className="lcr-stat-num">{c.slipTime.toFixed(1)}s</span>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                {room.isHost ? (
                  <>
                    <button type="button" className="lcr-btn" onClick={onExitToLobby}>
                      <ArrowLeft size={14} />
                      Back to Lobby
                    </button>
                    <button type="button" className="lcr-btn is-primary" onClick={handleRematch}>
                      <RotateCcw size={14} />
                      Play Again
                    </button>
                  </>
                ) : (
                  <span className="lcr-label" style={{ alignSelf: 'center', marginRight: 'auto' }}>
                    WAITING FOR HOST TO REMATCH...
                  </span>
                )}
                <button type="button" className="lcr-btn is-danger" onClick={onLeaveRoom}>
                  <LogOut size={14} />
                  Leave
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Pilot Telemetry & Control Hints */}
      <footer className="lcr-bottombar">
        <div className="lcr-telemetry">
          <div className="lcr-energy-group">
            <span className="lcr-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Zap size={11} color="#22D3EE" />
              BOOST
            </span>
            <div className="lcr-energy-track">
              <div
                className={`lcr-energy-fill ${
                  hud?.local?.slipActive ? 'is-slip' : hud?.local?.boosting ? 'is-boost' : ''
                }`}
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, (hud?.local?.energy ?? 0) / 100))})`
                }}
              />
            </div>
            <span
              className="lcr-stat-num"
              style={{ width: 32, textAlign: 'left', color: '#E2E8F0' }}
            >
              {Math.round(hud?.local?.energy ?? 0)}
            </span>
          </div>

          {hud?.phaseJumps !== false && (
            <div className="lcr-energy-group">
              <span className="lcr-label">PHASE</span>
              <div className="lcr-jump-pips" aria-label="Phase jump charges">
                {[0, 1, 2].map((idx) => (
                  <span
                    key={idx}
                    className={`lcr-diamond ${
                      idx < (hud?.local?.jumpsLeft ?? 0) ? 'is-ready' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="lcr-energy-group">
            <span className="lcr-label">SPD</span>
            <span className="lcr-stat-num" style={{ color: '#A5F3FC' }}>
              {hud?.local?.alive ? `${hud.local.speedEstimate} u/s` : 'OFFLINE'}
            </span>
          </div>

          {hud?.local?.slipActive && (
            <span className="lcr-slip-tag">SLIPSTREAM +RECHARGE</span>
          )}
        </div>

        <div className="lcr-hints">
          <span>
            <kbd className="lcr-key">
              {steeringMode === 'relative' ? 'A / D' : 'WASD / ↑↓←→'}
            </kbd>
            {steeringMode === 'relative' ? 'Turn L/R' : 'Steer 90°'}
          </span>
          <span>
            <kbd className="lcr-key">SHIFT</kbd>Turbo
          </span>
          {hud?.phaseJumps !== false && (
            <span>
              <kbd className="lcr-key">SPACE</kbd>Phase-Jump
            </span>
          )}
        </div>
      </footer>
    </div>
  );
};
