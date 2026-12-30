import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Flame,
  LogOut,
  Pencil,
  RotateCcw,
  SkipForward,
  Sparkles,
  Square,
  Tv,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { partyAudio } from './audio';
import {
  FloatingReactionsLayer,
  GuessFeedPanel,
  ReactionDock,
  WordPickOverlay
} from './PartyOverlays';
import { ReflexStage } from './ReflexStage';
import { PodiumView, ScoreboardView } from './ScoreboardAndPodium';
import { PartyShowSimulation } from './simulation';
import { SketchCanvas, type SketchCanvasHandle } from './SketchCanvas';
import { TriviaStage } from './TriviaStage';
import {
  REACTION_LIST,
  type FloatingReaction,
  type PartyGamePacket,
  type ReactionEmoji,
  type ReflexKind,
  type SfxCue,
  type ShowStateSnapshot,
  type SketchCategory,
  type SketchOp
} from './types';
import './partyShow.css';

const SIMON_SFX_CUES: readonly SfxCue[] = ['simon-0', 'simon-1', 'simon-2', 'simon-3'];

export const StageComponent: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const selfId = room.selfPlayerId;
  const selfName = useMemo(
    () => room.players.find((p) => p.id === selfId)?.name ?? 'Player',
    [room.players, selfId]
  );

  const [snapshot, setSnapshot] = useState<ShowStateSnapshot | null>(null);
  const [displayRemainingMs, setDisplayRemainingMs] = useState<number>(0);
  const [secretWord, setSecretWord] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(() => partyAudio.isMuted());
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [reactionCooldown, setReactionCooldown] = useState(false);

  const simRef = useRef<PartyShowSimulation | null>(null);
  const canvasRef = useRef<SketchCanvasHandle | null>(null);
  const pendingSyncOpsRef = useRef<SketchOp[] | null>(null);
  const snapRecvTimeRef = useRef<number>(performance.now());
  const snapRemRef = useRef<number>(0);
  const prevRoundNumRef = useRef<number>(-1);
  const snapshotRef = useRef<ShowStateSnapshot | null>(null);

  snapshotRef.current = snapshot;

  const sendRawPacket = useCallback((pkt: PartyGamePacket) => {
    window.lanforge?.lan?.sendGamePacket(pkt);
  }, []);

  const pushFloatingReaction = useCallback(
    (id: string, emoji: ReactionEmoji, senderName: string, senderColor: string) => {
      const rx: FloatingReaction = {
        id,
        emoji,
        senderName,
        senderColor,
        xPct: 14 + Math.random() * 72,
        driftX: (Math.random() - 0.5) * 90,
        createdAt: performance.now()
      };
      setReactions((prev) => [...prev.slice(-18), rx]);
      window.setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== id));
      }, 2500);
    },
    []
  );

  // Dispatch client intent (locally executes if Host, else sends over LAN WS to Host)
  const dispatchIntent = useCallback(
    (pkt: PartyGamePacket) => {
      partyAudio.unlock();
      if (room.isHost && simRef.current) {
        simRef.current.handlePacket(selfId, selfName, pkt);
      } else {
        sendRawPacket(pkt);
      }
    },
    [room.isHost, selfId, selfName, sendRawPacket]
  );

  // Unlock WebAudio on first gesture
  useEffect(() => {
    const unlock = () => partyAudio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Host-Authoritative Simulation Boot & 30Hz Fixed-Timestep Loop
  useEffect(() => {
    if (!room.isHost) return;
    if (!simRef.current) {
      simRef.current = new PartyShowSimulation(room, {
        broadcast: (pkt) => {
          sendRawPacket(pkt);
        }
      });
      // Immediately seed Host UI
      const first = simRef.current.getSnapshot();
      setSnapshot(first);
      snapRemRef.current = first.phaseRemainingMs;
      snapRecvTimeRef.current = performance.now();
    }

    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(120, now - last);
      last = now;
      simRef.current?.tick(dt);
    }, 33);

    return () => {
      window.clearInterval(timer);
    };
  }, [room.isHost, sendRawPacket]);

  // Keep simulation player list synced when players join/leave mid-match on Host
  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.syncRoomPlayers(room);
    }
  }, [room.isHost, room.players, room.mode, room.settings]);

  // Client & Host LAN Packet Subscription
  useEffect(() => {
    if (!window.lanforge?.lan?.onGamePacket) return;

    let gotFirstSnap = false;
    let gotSketchSync = false;
    let gotSecretWord = false;

    const unsub = window.lanforge.lan.onGamePacket(({ fromId, fromName, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as PartyGamePacket;
      if (pkt.v !== 1 || !pkt.t) return;

      // Host receives client intents from OTHER peers
      if (room.isHost && pkt.t.startsWith('c:')) {
        if (fromId !== selfId && simRef.current) {
          simRef.current.handlePacket(fromId, fromName, pkt);
        }
        return;
      }

      // Host-authoritative downstream broadcasts handled by EVERYONE (including Host UI)
      switch (pkt.t) {
        case 'h:snap': {
          gotFirstSnap = true;
          const next = pkt.state;
          if (next.roundNumber !== prevRoundNumRef.current) {
            prevRoundNumRef.current = next.roundNumber;
            if (next.phase === 'pick-word' || next.roundType !== 'sketch') {
              setSecretWord(null);
            }
          }
          if (next.phase === 'reveal' && next.sketch?.revealedWord) {
            setSecretWord(next.sketch.revealedWord);
          }
          setSnapshot(next);
          snapRemRef.current = next.phaseRemainingMs;
          snapRecvTimeRef.current = performance.now();
          setDisplayRemainingMs(next.phaseRemainingMs);
          break;
        }
        case 'h:secret-word': {
          if (pkt.artistId === selfId) {
            gotSecretWord = true;
            setSecretWord(pkt.word);
          }
          break;
        }
        case 'h:sketch-op': {
          // Artist already painted locally — skip echo to prevent double-rendering!
          if (pkt.artistId !== selfId) {
            canvasRef.current?.applyRemoteOp(pkt.op);
          }
          break;
        }
        case 'h:sketch-undo': {
          const curArtistId = snapshotRef.current?.sketch?.artistId;
          if (curArtistId !== selfId) {
            canvasRef.current?.applyRemoteUndo(pkt.sid);
          }
          break;
        }
        case 'h:sketch-clear': {
          const curArtistId = snapshotRef.current?.sketch?.artistId;
          if (curArtistId !== selfId) {
            canvasRef.current?.applyRemoteClear();
          }
          break;
        }
        case 'h:sketch-sync': {
          if (!pkt.targetId || pkt.targetId === selfId) {
            gotSketchSync = true;
            if (canvasRef.current) {
              canvasRef.current.replaceOps(pkt.ops);
            } else {
              pendingSyncOpsRef.current = pkt.ops;
            }
          }
          break;
        }
        case 'h:reaction': {
          pushFloatingReaction(pkt.id, pkt.emoji, pkt.senderName, pkt.senderColor);
          break;
        }
        case 'h:sfx': {
          const meNow = snapshotRef.current?.players.find((p) => p.id === selfId);
          partyAudio.play(pkt.cue, meNow?.streak ?? 0);
          break;
        }
      }
    });

    // Request initial state & canvas sync AFTER onGamePacket is subscribed, retrying every 700ms
    // until first h:snap arrives (plus h:sketch-sync / h:secret-word if joining mid-Sketch round!)
    let retryTimer: number | null = null;
    if (!room.isHost) {
      sendRawPacket({ v: 1, t: 'c:hello' });
      retryTimer = window.setInterval(() => {
        const snap = snapshotRef.current;
        const needsSketchSync = Boolean(
          snap &&
            snap.roundType === 'sketch' &&
            (snap.phase === 'active' || snap.phase === 'reveal') &&
            snap.opsCount > 0 &&
            !gotSketchSync
        );
        const needsSecretWord = Boolean(
          snap &&
            snap.roundType === 'sketch' &&
            snap.phase === 'active' &&
            snap.sketch?.artistId === selfId &&
            !gotSecretWord
        );
        if (gotFirstSnap && !needsSketchSync && !needsSecretWord) {
          if (retryTimer !== null) {
            window.clearInterval(retryTimer);
            retryTimer = null;
          }
          return;
        }
        sendRawPacket({ v: 1, t: 'c:hello' });
      }, 700);
    }

    return () => {
      if (retryTimer !== null) window.clearInterval(retryTimer);
      unsub();
    };
  }, [room.isHost, selfId, sendRawPacket, pushFloatingReaction]);

  // Throttled countdown interpolation (~12-15Hz, zero 60Hz React re-render churn!)
  useEffect(() => {
    let raf = 0;
    let lastEmit = 0;
    let lastVal = -1;
    const step = (now: number) => {
      const snap = snapshotRef.current;
      const interval = snap?.phase === 'active' ? 75 : 220;
      if (now - lastEmit >= interval) {
        lastEmit = now;
        const elapsed = now - snapRecvTimeRef.current;
        const nextRem = Math.max(0, Math.round(snapRemRef.current - elapsed));
        if (nextRem !== lastVal) {
          lastVal = nextRem;
          setDisplayRemainingMs(nextRem);
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  const sendReaction = useCallback(
    (emoji: ReactionEmoji) => {
      if (reactionCooldown) return;
      setReactionCooldown(true);
      dispatchIntent({ v: 1, t: 'c:reaction', emoji });
      window.setTimeout(() => setReactionCooldown(false), 380);
    },
    [reactionCooldown, dispatchIntent]
  );

  // Shift+1..6 global quick reaction hotkeys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const match = e.code.match(/^Digit([1-6])$/);
      if (match) {
        const idx = Number(match[1]) - 1;
        const emoji = REACTION_LIST[idx];
        if (emoji && !reactionCooldown) {
          e.preventDefault();
          sendReaction(emoji);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reactionCooldown, sendReaction]);

  const toggleMute = () => {
    const next = partyAudio.toggleMute();
    setMuted(next);
  };

  // Clear canvas visual whenever entering a fresh pick-word or sketch round, or flush queued late-join sync
  useEffect(() => {
    if (snapshot?.phase === 'pick-word' || snapshot?.phase === 'intro') {
      pendingSyncOpsRef.current = null;
      canvasRef.current?.applyRemoteClear();
      return;
    }
    if (
      snapshot?.roundType === 'sketch' &&
      (snapshot.phase === 'active' || snapshot.phase === 'reveal') &&
      canvasRef.current &&
      pendingSyncOpsRef.current
    ) {
      const ops = pendingSyncOpsRef.current;
      pendingSyncOpsRef.current = null;
      canvasRef.current.replaceOps(ops);
    }
  }, [snapshot?.phase, snapshot?.roundNumber, snapshot?.roundType]);

  const handleEmitSketchOp = useCallback(
    (op: SketchOp) => dispatchIntent({ v: 1, t: 'c:sketch-op', op }),
    [dispatchIntent]
  );
  const handleEmitSketchUndo = useCallback(
    (sid: number) => dispatchIntent({ v: 1, t: 'c:sketch-undo', sid }),
    [dispatchIntent]
  );
  const handleEmitSketchClear = useCallback(
    () => dispatchIntent({ v: 1, t: 'c:sketch-clear' }),
    [dispatchIntent]
  );
  const handlePickWord = useCallback(
    (word: string, isCustom: boolean, category?: SketchCategory) =>
      dispatchIntent({ v: 1, t: 'c:pick-word', word, isCustom, category }),
    [dispatchIntent]
  );
  const handleGuess = useCallback(
    (text: string) => dispatchIntent({ v: 1, t: 'c:guess', text }),
    [dispatchIntent]
  );
  const handleTriviaAnswer = useCallback(
    (optionIndex: number) => {
      const elapsed = snapshot
        ? Math.max(0, Math.round(snapshot.phaseDurationMs - displayRemainingMs))
        : 0;
      dispatchIntent({ v: 1, t: 'c:trivia-answer', optionIndex, clientElapsedMs: elapsed });
    },
    [snapshot, displayRemainingMs, dispatchIntent]
  );
  const handleReflexAction = useCallback(
    (kind: ReflexKind, action: string, value?: number) => {
      const elapsed = snapshot
        ? Math.max(0, Math.round(snapshot.phaseDurationMs - displayRemainingMs))
        : 0;
      dispatchIntent({
        v: 1,
        t: 'c:reflex-action',
        kind,
        action,
        value,
        clientElapsedMs: elapsed
      });
    },
    [snapshot, displayRemainingMs, dispatchIntent]
  );

  // Loading state while non-host waits for first host snapshot
  if (!snapshot) {
    return (
      <div className="pq-root">
        <div className="pq-connecting">
          <Tv size={36} color="#F472B6" />
          <h2>Tuning into Live Broadcast...</h2>
          <p>Syncing studio scoreboard with the LAN Host.</p>
          <button type="button" className="pq-btn pq-btn-danger" onClick={onLeaveRoom}>
            <LogOut size={14} /> Leave Room
          </button>
        </div>
      </div>
    );
  }

  const me = snapshot.players.find((p) => p.id === selfId);
  const remainingSec = Math.ceil(displayRemainingMs / 1000);
  const isArtist = Boolean(snapshot.sketch && snapshot.sketch.artistId === selfId);
  const canPickWord = isArtist;
  const sortedPlayers = [...snapshot.players].sort((a, b) => a.rank - b.rank);

  const roundIcon =
    snapshot.roundType === 'sketch' ? (
      <Pencil size={13} />
    ) : snapshot.roundType === 'trivia' ? (
      <Sparkles size={13} />
    ) : (
      <Zap size={13} />
    );

  return (
    <div className="pq-root">
      {/* Rotating Ambient Studio Spotlights */}
      <div className="pq-spotlight is-left" aria-hidden="true" />
      <div className="pq-spotlight is-right" aria-hidden="true" />
      <FloatingReactionsLayer reactions={reactions} />

      {/* Top Studio Broadcast HUD */}
      <header className="pq-hud">
        <div className="pq-hud-left">
          <span className="pq-on-air">
            <span className="pq-live-dot" />
            ON AIR
          </span>
          <div className="pq-hud-title-block">
            <span className="pq-hud-mode">{snapshot.mode}</span>
            <span className="pq-hud-round tabular">
              {roundIcon}
              {snapshot.phase === 'intro'
                ? 'SHOW STARTING'
                : snapshot.phase === 'podium'
                  ? 'GRAND FINALE'
                  : `ROUND ${snapshot.roundNumber} / ${snapshot.totalRounds}`}
            </span>
          </div>
        </div>

        {/* Center Live Clock & Banner */}
        <div className="pq-hud-center">
          {snapshot.phase === 'active' || snapshot.phase === 'pick-word' ? (
            <div className={`pq-clock-pill tabular ${remainingSec <= 5 ? 'is-urgent' : ''}`}>
              <Clock size={15} />
              <span>{remainingSec}s</span>
            </div>
          ) : null}
          <span className="pq-banner-text">{snapshot.bannerText}</span>
        </div>

        {/* Right Controls */}
        <div className="pq-hud-right">
          {me && (
            <div className="pq-my-score tabular">
              <span>{me.score.toLocaleString()}</span>
              <small>PTS</small>
              {me.streak >= 2 && (
                <span className="pq-streak-mini">
                  <Flame size={11} />
                  {me.streak}
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            className="pq-hud-btn"
            title={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
            onClick={toggleMute}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          {room.isHost && snapshot.phase !== 'podium' && snapshot.phase !== 'intro' && (
            <button
              type="button"
              className="pq-hud-btn"
              title="Advance / Skip Current Phase (Host)"
              disabled={snapshot.hostSkipLocked}
              onClick={() => dispatchIntent({ v: 1, t: 'c:host-skip' })}
            >
              <SkipForward size={15} />
            </button>
          )}

          {room.isHost && (
            <button
              type="button"
              className="pq-hud-btn"
              title="Restart Show / Rematch"
              onClick={() => dispatchIntent({ v: 1, t: 'c:rematch' })}
            >
              <RotateCcw size={15} />
            </button>
          )}

          {room.isHost && (
            <button
              type="button"
              className="pq-hud-btn is-warm"
              title="Back to Pre-Game Lobby"
              onClick={onExitToLobby}
            >
              <Square size={14} />
              <span>Lobby</span>
            </button>
          )}

          <button
            type="button"
            className="pq-hud-btn is-danger"
            title="Leave Room"
            onClick={onLeaveRoom}
          >
            <LogOut size={14} />
          </button>
        </div>
      </header>

      {/* Main Broadcast Stage Body */}
      <main className="pq-stage-body">
        {/* INTRO */}
        {snapshot.phase === 'intro' && (
          <div className="pq-intro-card">
            <div className="pq-kicker">LANFORGE LIVE NETWORK PRESENTS</div>
            <h1 className="pq-intro-title">PARTY QUIZ &amp; SKETCH ARENA</h1>
            <p className="pq-intro-sub">
              {snapshot.players.length} Contestants • {snapshot.totalRounds} Rounds •{' '}
              <strong>{snapshot.mode}</strong>
            </p>
            <div className="pq-intro-roster">
              {sortedPlayers.map((p) => (
                <div key={p.id} className="pq-intro-chip">
                  <span className="pq-mini-avatar" style={{ background: p.avatarColor }}>
                    {p.avatarBadge}
                  </span>
                  <span>{p.name}</span>
                  {p.isBot && <span className="pq-bot-tag">BOT</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SKETCH & GUESS (pick-word, active, reveal) */}
        {snapshot.roundType === 'sketch' &&
          snapshot.sketch &&
          (snapshot.phase === 'pick-word' ||
            snapshot.phase === 'active' ||
            snapshot.phase === 'reveal') && (
            <div className="pq-sketch-layout">
              {/* Left compact contestant scoreboard strip */}
              <aside className="pq-side-ranks">
                <div className="pq-side-head">CONTESTANTS</div>
                {sortedPlayers.map((p) => {
                  const isDrawing = p.id === snapshot.sketch!.artistId;
                  return (
                    <div
                      key={p.id}
                      className={`pq-side-player ${isDrawing ? 'is-artist' : ''} ${
                        p.guessedCorrectly ? 'is-solved' : ''
                      }`}
                    >
                      <span className="pq-side-pos tabular">#{p.rank}</span>
                      <span className="pq-mini-avatar" style={{ background: p.avatarColor }}>
                        {isDrawing ? <Pencil size={12} /> : p.avatarBadge}
                      </span>
                      <div className="pq-side-info">
                        <span className="pq-side-name">{p.name}</span>
                        <span className="pq-side-pts tabular">
                          {p.score.toLocaleString()}
                          {p.lastGain > 0 && <em className="pq-side-gain"> +{p.lastGain}</em>}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </aside>

              {/* Center Studio Easel */}
              <div className="pq-easel-column">
                {/* Word Mask Header Bar */}
                <div className="pq-word-bar">
                  <span className="pq-cat-pill">{snapshot.sketch.category.toUpperCase()}</span>
                  <div className="pq-word-mask tabular">
                    {snapshot.phase === 'reveal'
                      ? (snapshot.sketch.revealedWord ?? '').toUpperCase()
                      : isArtist && secretWord
                        ? secretWord.toUpperCase()
                        : snapshot.phase === 'pick-word'
                          ? 'PICKING WORD...'
                          : snapshot.sketch.wordMask}
                  </div>
                  <span className="pq-artist-tag">
                    <Pencil size={12} />
                    {snapshot.sketch.artistName}
                  </span>
                </div>

                {snapshot.phase === 'pick-word' ? (
                  <WordPickOverlay
                    artistName={snapshot.sketch.artistName}
                    canPick={canPickWord}
                    customAllowed={snapshot.sketch.customAllowed}
                    choices={snapshot.sketch.choices}
                    remainingSec={remainingSec}
                    onPickWord={handlePickWord}
                  />
                ) : (
                  <div className="pq-easel-mount">
                    <SketchCanvas
                      ref={canvasRef}
                      isArtist={isArtist}
                      interactive={snapshot.phase === 'active'}
                      onEmitOp={handleEmitSketchOp}
                      onEmitUndo={handleEmitSketchUndo}
                      onEmitClear={handleEmitSketchClear}
                      onBrushStrokeTick={() => partyAudio.play('pop')}
                    />
                    {snapshot.phase === 'reveal' && (
                      <div className="pq-reveal-ribbon">
                        <span>THE WORD WAS</span>
                        <strong>{(snapshot.sketch.revealedWord ?? '').toUpperCase()}</strong>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right Live Guess Feed */}
              <GuessFeedPanel
                feed={snapshot.feed}
                isArtist={isArtist}
                alreadyGuessed={Boolean(me?.guessedCorrectly)}
                secretWord={secretWord}
                phaseActive={snapshot.phase === 'active'}
                onSubmitGuess={handleGuess}
              />
            </div>
          )}

        {/* SPEED TRIVIA */}
        {snapshot.roundType === 'trivia' &&
          snapshot.trivia &&
          (snapshot.phase === 'active' || snapshot.phase === 'reveal') && (
            <TriviaStage
              trivia={snapshot.trivia}
              phase={snapshot.phase}
              players={snapshot.players}
              me={me}
              displayRemainingMs={displayRemainingMs}
              phaseDurationMs={snapshot.phaseDurationMs}
              onAnswer={handleTriviaAnswer}
            />
          )}

        {/* REFLEX SHOWDOWN */}
        {snapshot.roundType === 'reflex' &&
          snapshot.reflex &&
          (snapshot.phase === 'active' || snapshot.phase === 'reveal') && (
            <ReflexStage
              reflex={snapshot.reflex}
              phase={snapshot.phase}
              players={snapshot.players}
              me={me}
              displayRemainingMs={displayRemainingMs}
              phaseDurationMs={snapshot.phaseDurationMs}
              onAction={handleReflexAction}
              onLocalPadSound={(padIdx) => partyAudio.play(SIMON_SFX_CUES[padIdx] ?? 'simon-0')}
            />
          )}

        {/* SCOREBOARD */}
        {snapshot.phase === 'scoreboard' && (
          <ScoreboardView
            players={snapshot.players}
            roundNumber={snapshot.roundNumber}
            totalRounds={snapshot.totalRounds}
            isHost={room.isHost}
            skipDisabled={snapshot.hostSkipLocked}
            onSkip={() => dispatchIntent({ v: 1, t: 'c:host-skip' })}
          />
        )}

        {/* GRAND CHAMPIONSHIP PODIUM */}
        {snapshot.phase === 'podium' && (
          <PodiumView
            players={snapshot.players}
            awards={snapshot.awards}
            isHost={room.isHost}
            onRematch={() => dispatchIntent({ v: 1, t: 'c:rematch' })}
            onExitToLobby={onExitToLobby}
            onLeaveRoom={onLeaveRoom}
          />
        )}
      </main>

      {/* Bottom Studio Control & Live Reaction Strip */}
      <footer className="pq-footer">
        <div className="pq-controls-hint">
          {snapshot.roundType === 'sketch'
            ? isArtist
              ? 'B Brush • F Fill • E Eraser • 1–4 Size • Ctrl+Z Undo'
              : 'Type guess & Enter • Shift+1–6 React'
            : snapshot.roundType === 'trivia'
              ? 'Keys 1–4 or A–D to Buzz • Shift+1–6 React'
              : 'SPACE / 1–4 / Q-W-A-S • Shift+1–6 React'}
        </div>
        <ReactionDock onReact={sendReaction} disabled={reactionCooldown} />
      </footer>
    </div>
  );
};
