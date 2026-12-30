import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Crown,
  Flame,
  Layers,
  LogOut,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Shuffle,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { chaosAudio } from './audio';
import { CardBack, CardView } from './CardView';
import { ChaosDeckEngine, isCardPlayable } from './engine';
import {
  SUIT_LIST,
  SUIT_META,
  type Card,
  type ChaosGameState,
  type ChaosPacket,
  type SeatedPlayer,
  type SuitColor
} from './types';
import './chaosDeck.css';

const SUIT_ORDER: Record<Card['color'], number> = {
  crimson: 0,
  cyan: 1,
  amber: 2,
  emerald: 3,
  wild: 4
};

const VALUE_ORDER: Record<Card['value'], number> = {
  '0': 0,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  skip: 10,
  reverse: 11,
  draw2: 12,
  wild: 13,
  wild4: 14
};

function sortHand(cards: Card[]): Card[] {
  return [...cards].sort(
    (a, b) => SUIT_ORDER[a.color] - SUIT_ORDER[b.color] || VALUE_ORDER[a.value] - VALUE_ORDER[b.value]
  );
}

function bannerHex(tone: 'crimson' | 'cyan' | 'amber' | 'emerald' | 'wild' | 'danger'): string {
  if (tone === 'wild') return '#A78BFA';
  if (tone === 'danger') return '#F43F5E';
  return SUIT_META[tone].hex;
}

function feedAccentHex(accent?: 'crimson' | 'cyan' | 'amber' | 'emerald' | 'wild' | 'danger' | 'neutral'): string {
  if (!accent || accent === 'neutral') return '#475569';
  if (accent === 'wild') return '#A78BFA';
  if (accent === 'danger') return '#F43F5E';
  return SUIT_META[accent].hex;
}

function computeArcPosition(index: number, total: number): { left: string; top: string } {
  if (total <= 1) {
    return { left: '50%', top: '16%' };
  }
  // Spread smoothly along upper semicircle from 195deg (left) to 345deg (right)
  const startDeg = total <= 3 ? 210 : total <= 5 ? 196 : 186;
  const endDeg = total <= 3 ? 330 : total <= 5 ? 344 : 354;
  const t = index / (total - 1);
  const deg = startDeg + t * (endDeg - startDeg);
  const rad = (deg * Math.PI) / 180;
  const rx = total >= 7 ? 42 : 38;
  const ry = total >= 7 ? 38 : 36;
  const cx = 50;
  const cy = 54;
  const x = cx + Math.cos(rad) * rx;
  const y = cy + Math.sin(rad) * ry;
  return { left: `${x.toFixed(1)}%`, top: `${Math.max(12, y).toFixed(1)}%` };
}

export const ChaosDeckStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const selfId = room.selfPlayerId;
  const [state, setState] = useState<ChaosGameState | null>(null);
  const [muted, setMuted] = useState<boolean>(() => chaosAudio.isMuted());

  const engineRef = useRef<ChaosDeckEngine | null>(null);
  const prevTurnIdRef = useRef<string | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const hasStateRef = useRef(false);

  const sendRaw = useCallback((pkt: ChaosPacket) => {
    window.lanforge?.lan?.sendGamePacket(pkt);
  }, []);

  const dispatch = useCallback(
    (pkt: ChaosPacket) => {
      chaosAudio.unlock();
      if (room.isHost && engineRef.current) {
        engineRef.current.handlePacket(selfId, pkt);
      } else {
        sendRaw(pkt);
      }
    },
    [room.isHost, selfId, sendRaw]
  );

  // Unlock WebAudio on first gesture
  useEffect(() => {
    const unlock = () => chaosAudio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Subscribe to LAN packets BEFORE sending c:sync-req (and retry every 600ms until first h:state)
  useEffect(() => {
    if (!window.lanforge?.lan?.onGamePacket) return;
    const unsub = window.lanforge.lan.onGamePacket(({ fromId, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as ChaosPacket;
      if (pkt.v !== 1 || pkt.g !== '19-chaos-deck' || !pkt.t) return;

      if (room.isHost && pkt.t.startsWith('c:')) {
        if (fromId !== selfId && engineRef.current) {
          engineRef.current.handlePacket(fromId, pkt);
        }
        return;
      }

      if (!room.isHost && pkt.t === 'h:state') {
        hasStateRef.current = true;
        setState(pkt.state);
        if (pkt.sfx) {
          chaosAudio.play(pkt.sfx, pkt.sfxMeta);
        }
      }
    });

    let retryInterval: number | null = null;
    if (!room.isHost) {
      hasStateRef.current = false;
      const requestSync = () => {
        if (hasStateRef.current) {
          if (retryInterval !== null) {
            window.clearInterval(retryInterval);
            retryInterval = null;
          }
          return;
        }
        sendRaw({ v: 1, g: '19-chaos-deck', t: 'c:sync-req' });
      };
      requestSync();
      retryInterval = window.setInterval(requestSync, 600);
    }

    return () => {
      if (retryInterval !== null) {
        window.clearInterval(retryInterval);
      }
      unsub();
    };
  }, [room.isHost, selfId, sendRaw]);

  // Host-authoritative engine lifecycle (lightweight 250ms loop, broadcasts only on actions + 1Hz timer)
  useEffect(() => {
    if (!room.isHost) return;

    if (!engineRef.current) {
      engineRef.current = new ChaosDeckEngine(roomRef.current, (pkt) => {
        if (pkt.t === 'h:state') {
          setState(pkt.state);
          if (pkt.sfx) chaosAudio.play(pkt.sfx, pkt.sfxMeta);
        }
        sendRaw(pkt);
      });
      setState(engineRef.current.getSnapshot());
    }

    const interval = window.setInterval(() => {
      engineRef.current?.tick();
    }, 250);

    return () => {
      window.clearInterval(interval);
    };
  }, [room.isHost, sendRaw]);

  // Sync room player/settings updates on host
  useEffect(() => {
    if (room.isHost && engineRef.current) {
      engineRef.current.syncRoom(room);
    }
  }, [room]);

  // Play gentle chime when turn switches to local player
  useEffect(() => {
    if (!state || state.phase !== 'playing') return;
    const curId = state.players[state.currentTurnIndex]?.id ?? null;
    if (curId === selfId && prevTurnIdRef.current !== selfId) {
      chaosAudio.play('turn');
    }
    prevTurnIdRef.current = curId;
  }, [state, selfId]);

  const selfIndex = useMemo(() => {
    if (!state) return -1;
    return state.players.findIndex((p) => p.id === selfId);
  }, [state, selfId]);

  const selfPlayer: SeatedPlayer | null = useMemo(() => {
    if (!state || selfIndex === -1) return null;
    return state.players[selfIndex];
  }, [state, selfIndex]);

  // Order opponents clockwise starting after self so direction arrows match the arc!
  const opponents = useMemo(() => {
    if (!state) return [];
    const n = state.players.length;
    if (n <= 1) return [];
    const start = selfIndex === -1 ? 0 : selfIndex;
    const list: SeatedPlayer[] = [];
    for (let offset = 1; offset < n; offset++) {
      list.push(state.players[(start + offset) % n]);
    }
    return list;
  }, [state, selfIndex]);

  const myHand = useMemo(() => {
    if (!state) return [];
    return sortHand(state.hands[selfId] ?? []);
  }, [state, selfId]);

  const topDiscard = state?.discardPile[state.discardPile.length - 1];
  const currentTurnPlayer = state?.players[state.currentTurnIndex] ?? null;
  const isMyTurn = !!state && state.phase === 'playing' && currentTurnPlayer?.id === selfId && !state.pendingChoice;
  const myPendingChoice =
    state?.pendingChoice && state.pendingChoice.playerId === selfId ? state.pendingChoice : null;

  const canCallChaos =
    !!state &&
    state.phase === 'playing' &&
    !!selfPlayer &&
    !selfPlayer.calledChaos &&
    (myHand.length === 1 || (isMyTurn && myHand.length === 2));

  const vulnerableOpponent = useMemo(
    () => opponents.find((p) => p.chaosVulnerable) ?? null,
    [opponents]
  );

  // Keyboard shortcuts: D = draw, Space = CHAOS / CATCH, 1-4 = Wild color picker
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.repeat) return;
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (!state || state.phase !== 'playing') return;

      if (myPendingChoice?.type === 'choose-color') {
        const idx = Number(ev.key) - 1;
        if (idx >= 0 && idx < SUIT_LIST.length) {
          ev.preventDefault();
          dispatch({ v: 1, g: '19-chaos-deck', t: 'c:choose-color', color: SUIT_LIST[idx] });
        }
        return;
      }

      if (ev.code === 'Space') {
        if (canCallChaos) {
          ev.preventDefault();
          dispatch({ v: 1, g: '19-chaos-deck', t: 'c:chaos' });
        } else if (vulnerableOpponent) {
          ev.preventDefault();
          dispatch({ v: 1, g: '19-chaos-deck', t: 'c:catch', targetId: vulnerableOpponent.id });
        }
        return;
      }

      if ((ev.key === 'd' || ev.key === 'D') && isMyTurn) {
        ev.preventDefault();
        dispatch({ v: 1, g: '19-chaos-deck', t: 'c:draw' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, myPendingChoice, canCallChaos, vulnerableOpponent, isMyTurn, dispatch]);

  const toggleMute = () => {
    setMuted(chaosAudio.toggleMute());
  };

  if (!state) {
    return (
      <div className="cd-root" style={{ alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <Sparkles size={32} color="#A78BFA" />
        <div style={{ fontWeight: 800, fontSize: 16 }}>Dealing Chaos Deck...</div>
      </div>
    );
  }

  const activeSuitMeta = SUIT_META[state.activeColor];
  const timerPct =
    state.turnDurationSec > 0
      ? Math.max(0, Math.min(100, (state.turnRemainingSec / state.turnDurationSec) * 100))
      : 0;
  const timerDanger = state.turnRemainingSec <= 4;

  // Dynamic card overlap so large hands stay crisp and readable
  const cardOverlapPx =
    myHand.length > 14 ? -42 : myHand.length > 10 ? -32 : myHand.length > 7 ? -20 : -6;

  return (
    <div
      className="cd-root"
      style={
        {
          '--active-suit': activeSuitMeta.hex,
          '--active-glow': activeSuitMeta.glow
        } as React.CSSProperties
      }
    >
      <div className="cd-ambient" />

      {/* TOP HUD BAR */}
      <header className="cd-topbar">
        <div className="cd-topbar-left">
          <div className="cd-brand">
            <span className="cd-brand-pill">19</span>
            <span>CHAOS DECK</span>
          </div>
          <span className="cd-rule-pill cd-rule-pill-active">
            <Flame size={12} /> {state.settings.mode}
          </span>
          {state.settings.stackDraw && (
            <span className="cd-rule-pill">
              <Layers size={12} /> Stack +2/+4
            </span>
          )}
          {state.settings.sevenZeroSwap && (
            <span className="cd-rule-pill">
              <Shuffle size={12} /> 7-0 Swap
            </span>
          )}
          <span className="cd-rule-pill">
            <Clock size={12} /> {state.settings.turnTimerSec}s
          </span>
        </div>

        <div className="cd-topbar-right">
          <span className="cd-rule-pill">Round {state.roundNumber}</span>
          <button type="button" className="cd-icon-btn" onClick={toggleMute} title={muted ? 'Unmute SFX' : 'Mute SFX'}>
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button type="button" className="cd-icon-btn" onClick={onExitToLobby}>
            <ArrowLeft size={14} /> Lobby
          </button>
          <button type="button" className="cd-icon-btn cd-icon-btn-danger" onClick={onLeaveRoom}>
            <LogOut size={14} /> Leave
          </button>
        </div>
      </header>

      {/* MAIN TABLE ARENA */}
      <main className="cd-arena">
        <div className="cd-opponents-layer">
          {/* Semicircular Seated Opponents */}
          {opponents.map((opp, idx) => {
            const pos = computeArcPosition(idx, opponents.length);
            const isTurn = state.phase === 'playing' && currentTurnPlayer?.id === opp.id;
            const visibleMiniCards = Math.min(7, Math.max(0, opp.cardCount));
            return (
              <div
                key={opp.id}
                className={`cd-seat ${isTurn ? 'cd-seat-active' : ''}`}
                style={{ left: pos.left, top: pos.top }}
              >
                {opp.calledChaos && opp.cardCount === 1 && (
                  <span className="cd-chaos-safe-badge">CHAOS!</span>
                )}
                <div className="cd-seat-header">
                  <div className="cd-avatar" style={{ background: opp.avatarColor }}>
                    {opp.avatarBadge}
                  </div>
                  <div className="cd-seat-meta">
                    <div className="cd-seat-name">{opp.name}</div>
                    <div className="cd-seat-sub">
                      {opp.isBot && <span className="cd-bot-tag">AI</span>}
                      <span>{opp.wins}W</span>
                      {isTurn && <span style={{ color: activeSuitMeta.hex }}>{state.turnRemainingSec}s</span>}
                    </div>
                  </div>
                </div>

                <div className="cd-mini-fan-row">
                  <div className="cd-mini-fan">
                    {Array.from({ length: visibleMiniCards }).map((_, i) => (
                      <span
                        key={i}
                        className="cd-mini-card"
                        style={{
                          transform: `rotate(${(i - (visibleMiniCards - 1) / 2) * 5}deg)`
                        }}
                      />
                    ))}
                  </div>
                  <span className={`cd-count-pill ${opp.cardCount <= 2 ? 'cd-count-pill-low' : ''}`}>
                    {opp.cardCount}
                  </span>
                </div>

                {opp.chaosVulnerable && (
                  <button
                    type="button"
                    className="cd-catch-btn"
                    onClick={() => dispatch({ v: 1, g: '19-chaos-deck', t: 'c:catch', targetId: opp.id })}
                  >
                    CATCH! (+2)
                  </button>
                )}
              </div>
            );
          })}

          {/* CENTER ARENA: DIRECTION RING + DRAW / DISCARD PILES */}
          <div className="cd-center-table">
            <div className="cd-orbit-ring">
              <div className="cd-dir-badge">
                {state.direction === 1 ? (
                  <RotateCw size={13} className="cd-dir-spin-cw" color={activeSuitMeta.hex} />
                ) : (
                  <RotateCcw size={13} className="cd-dir-spin-ccw" color={activeSuitMeta.hex} />
                )}
                <span style={{ color: activeSuitMeta.hex }}>{activeSuitMeta.label.toUpperCase()}</span>
                <span style={{ color: '#64748b' }}>•</span>
                <span>{state.direction === 1 ? 'CW' : 'CCW'}</span>
              </div>

              {/* Draw Pile */}
              <div className="cd-pile-wrap">
                <button
                  type="button"
                  disabled={!isMyTurn}
                  onClick={() => dispatch({ v: 1, g: '19-chaos-deck', t: 'c:draw' })}
                  className={[
                    'cd-draw-btn',
                    isMyTurn && state.pendingDraw === 0 ? 'cd-draw-btn-glow' : '',
                    isMyTurn && state.pendingDraw > 0 ? 'cd-draw-btn-danger' : ''
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  title={isMyTurn ? 'Draw card (Shortcut: D)' : 'Draw Pile'}
                >
                  <CardBack size="md" />
                </button>
                <span className="cd-pile-caption">
                  {isMyTurn
                    ? state.pendingDraw > 0
                      ? `Take +${state.pendingDraw} (D)`
                      : 'Draw (D)'
                    : `Deck • ${state.drawPileCount}`}
                </span>
              </div>

              {/* Discard Pile */}
              <div className="cd-pile-wrap">
                <div className="cd-discard-stack">
                  {state.discardPile.map((card, i) => {
                    const isTop = i === state.discardPile.length - 1;
                    const angle = isTop ? 0 : (i - 1.5) * 9;
                    return (
                      <div
                        key={card.id}
                        className={`cd-discard-layer ${isTop ? 'cd-discard-top' : ''}`}
                        style={{
                          transform: `rotate(${angle}deg)`,
                          zIndex: i + 1
                        }}
                      >
                        <CardView
                          card={card}
                          size="md"
                          activeWildColor={card.color === 'wild' && isTop ? state.activeColor : undefined}
                          sevenZeroActive={state.settings.sevenZeroSwap}
                        />
                      </div>
                    );
                  })}
                </div>
                <span className="cd-pile-caption">Discard</span>
              </div>

              {/* Pending +N Stack Danger Badge */}
              {state.pendingDraw > 0 && (
                <div className="cd-stack-danger">
                  <AlertTriangle size={15} />
                  <span>DRAW +{state.pendingDraw}</span>
                </div>
              )}
            </div>
          </div>

          {/* Action Banner */}
          {state.banner && (
            <div
              key={state.banner.id}
              className="cd-banner"
              style={{ '--banner-hex': bannerHex(state.banner.tone) } as React.CSSProperties}
            >
              <span className="cd-banner-title">{state.banner.title}</span>
              {state.banner.subtitle && <span className="cd-banner-sub">{state.banner.subtitle}</span>}
            </div>
          )}

          {/* Compact Live Event Feed */}
          <aside className="cd-feed" aria-label="Match Feed">
            <div className="cd-feed-title">Live Table Feed</div>
            {state.feed.slice(0, 6).map((ev) => (
              <div
                key={ev.id}
                className="cd-feed-item"
                style={{ '--ev-hex': feedAccentHex(ev.accent) } as React.CSSProperties}
              >
                {ev.text}
              </div>
            ))}
          </aside>
        </div>

        {/* BOTTOM PLAYER DOCK (YOUR HAND & CONTROLS) */}
        <section className="cd-hand-dock">
          <div className="cd-dock-bar">
            <div className="cd-turn-status">
              <div className={`cd-turn-pill ${isMyTurn ? 'cd-turn-pill-mine' : ''}`}>
                <Zap size={13} />
                {isMyTurn ? (
                  state.pendingDraw > 0 ? (
                    <span>YOUR TURN — STACK OR DRAW +{state.pendingDraw}!</span>
                  ) : state.drawnPlayableCardId ? (
                    <span>PLAY DRAWN CARD OR PASS</span>
                  ) : (
                    <span>YOUR TURN</span>
                  )
                ) : state.pendingChoice ? (
                  <span>
                    {state.players.find((p) => p.id === state.pendingChoice?.playerId)?.name} is choosing...
                  </span>
                ) : (
                  <span>{currentTurnPlayer?.name ?? 'Player'}&apos;s turn</span>
                )}
              </div>

              <div className="cd-timer-bar-wrap" title={`${state.turnRemainingSec}s remaining`}>
                <div
                  className="cd-timer-bar-fill"
                  style={{
                    width: `${timerPct}%`,
                    backgroundColor: timerDanger ? '#F43F5E' : activeSuitMeta.hex
                  }}
                />
              </div>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  fontVariantNumeric: 'tabular-nums',
                  color: timerDanger ? '#FB7185' : '#94A3B8'
                }}
              >
                {state.turnRemainingSec}s
              </span>
            </div>

            <div className="cd-dock-actions">
              {isMyTurn && state.drawnPlayableCardId && (
                <button
                  type="button"
                  className="cd-pass-btn"
                  onClick={() => dispatch({ v: 1, g: '19-chaos-deck', t: 'c:pass' })}
                >
                  Pass Turn
                </button>
              )}

              {selfPlayer?.calledChaos && myHand.length <= 2 ? (
                <span className="cd-chaos-called">✓ CHAOS SAFE</span>
              ) : (
                <button
                  type="button"
                  className="cd-chaos-btn"
                  disabled={!canCallChaos}
                  onClick={() => dispatch({ v: 1, g: '19-chaos-deck', t: 'c:chaos' })}
                  title="Call CHAOS when down to 1 card (Shortcut: Space)"
                >
                  <Sparkles size={14} /> CHAOS! (Space)
                </button>
              )}
            </div>
          </div>

          <div className="cd-hand-scroll">
            <div className="cd-hand-cards">
              {myHand.map((card, i) => {
                const playable =
                  isMyTurn &&
                  isCardPlayable(
                    card,
                    topDiscard,
                    state.activeColor,
                    state.pendingDraw,
                    state.pendingDrawType,
                    state.settings,
                    state.drawnPlayableCardId
                  );
                const dimmed = isMyTurn && !playable;
                const isDrawnHighlight = state.drawnPlayableCardId === card.id;

                return (
                  <div
                    key={card.id}
                    className="cd-hand-card-slot"
                    style={{
                      marginLeft: i === 0 ? 0 : cardOverlapPx,
                      zIndex: i + 1
                    }}
                  >
                    <CardView
                      card={card}
                      size="lg"
                      playable={playable}
                      dimmed={dimmed}
                      highlighted={isDrawnHighlight}
                      sevenZeroActive={state.settings.sevenZeroSwap}
                      onClick={() => {
                        if (playable) {
                          dispatch({ v: 1, g: '19-chaos-deck', t: 'c:play', cardId: card.id });
                        }
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* WILD COLOR PICKER MODAL */}
      {myPendingChoice?.type === 'choose-color' && (
        <div className="cd-modal-backdrop">
          <div className="cd-modal">
            <div className="cd-modal-title">
              {myPendingChoice.isWild4 ? 'WILD +4 — CHOOSE NEXT SUIT' : 'WILD — CHOOSE NEXT SUIT'}
            </div>
            <div className="cd-modal-sub">
              Pick a neon suit or press 1–4 ({myPendingChoice.remainingSec}s)
            </div>
            <div className="cd-suit-grid">
              {SUIT_LIST.map((suit, idx) => {
                const meta = SUIT_META[suit];
                return (
                  <button
                    key={suit}
                    type="button"
                    className="cd-suit-choice"
                    style={
                      {
                        '--choice-hex': meta.hex,
                        '--choice-dark': meta.dark,
                        '--choice-glow': meta.glow
                      } as React.CSSProperties
                    }
                    onClick={() =>
                      dispatch({ v: 1, g: '19-chaos-deck', t: 'c:choose-color', color: suit })
                    }
                  >
                    <span>{meta.label.toUpperCase()}</span>
                    <span className="cd-suit-key">Key {idx + 1}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 7-SWAP PLAYER PICKER MODAL */}
      {myPendingChoice?.type === 'choose-swap' && (
        <div className="cd-modal-backdrop">
          <div className="cd-modal">
            <div className="cd-modal-title">7-SWAP — PICK A HAND TO STEAL</div>
            <div className="cd-modal-sub">
              Choose an opponent to trade your entire hand with ({myPendingChoice.remainingSec}s)
            </div>
            <div className="cd-swap-list">
              {opponents.map((opp) => (
                <button
                  key={opp.id}
                  type="button"
                  className="cd-swap-row"
                  onClick={() =>
                    dispatch({ v: 1, g: '19-chaos-deck', t: 'c:choose-swap', targetId: opp.id })
                  }
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="cd-avatar" style={{ background: opp.avatarColor }}>
                      {opp.avatarBadge}
                    </div>
                    <span style={{ fontWeight: 700 }}>{opp.name}</span>
                  </div>
                  <span className={`cd-count-pill ${opp.cardCount <= 2 ? 'cd-count-pill-low' : ''}`}>
                    {opp.cardCount} {opp.cardCount === 1 ? 'card' : 'cards'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ROUND PODIUM OVERLAY */}
      {state.phase === 'finished' && state.result && (
        <div className="cd-modal-backdrop">
          <div className="cd-modal cd-modal-wide">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <Trophy size={38} color="#F59E0B" />
              <div className="cd-modal-title">
                {state.result.winnerName} WINS ROUND {state.result.roundNumber}!
              </div>
              <div className="cd-modal-sub">
                +{state.result.pointsAwarded} points collected from remaining hands
              </div>
            </div>

            <div className="cd-podium-table">
              {state.result.standings.map((row, idx) => {
                const isWinner = row.playerId === state.result?.winnerId;
                return (
                  <div
                    key={row.playerId}
                    className={`cd-podium-row ${isWinner ? 'cd-podium-row-winner' : ''}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ width: 20, fontWeight: 900, color: isWinner ? '#F59E0B' : '#64748B' }}>
                        {isWinner ? <Crown size={15} /> : `#${idx + 1}`}
                      </span>
                      <div className="cd-avatar" style={{ background: row.avatarColor }}>
                        {row.avatarBadge}
                      </div>
                      <span style={{ fontWeight: 700 }}>{row.name}</span>
                      {row.isBot && <span className="cd-bot-tag">AI</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontVariantNumeric: 'tabular-nums' }}>
                      <span style={{ color: '#94A3B8', fontSize: 12 }}>
                        {row.cardsLeft} left ({row.handPenalty}pt)
                      </span>
                      <span style={{ fontWeight: 800, color: '#E2E8F0' }}>{row.wins}W</span>
                      <span style={{ fontWeight: 800, color: '#A78BFA', minWidth: 54, textAlign: 'right' }}>
                        {row.totalPoints} pts
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 4 }}>
              {room.isHost ? (
                <button
                  type="button"
                  className="cd-primary-btn"
                  onClick={() => dispatch({ v: 1, g: '19-chaos-deck', t: 'c:rematch' })}
                >
                  <RefreshCw size={16} /> Instant Rematch
                </button>
              ) : (
                <div className="cd-rule-pill cd-rule-pill-active" style={{ padding: '8px 14px' }}>
                  Waiting for Host to start next round...
                </div>
              )}
              <button type="button" className="cd-icon-btn" onClick={onExitToLobby}>
                <ArrowLeft size={14} /> Back to Lobby
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
