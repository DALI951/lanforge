import React, { useEffect, useRef, useState } from 'react';
import { Check, Timer, Zap } from 'lucide-react';
import type { PartyPlayerState, ReflexKind, ReflexRoundState, ShowPhase } from './types';

interface ReflexStageProps {
  reflex: ReflexRoundState;
  phase: ShowPhase;
  players: PartyPlayerState[];
  me: PartyPlayerState | undefined;
  displayRemainingMs: number;
  phaseDurationMs: number;
  onAction: (kind: ReflexKind, action: string, value?: number) => void;
  onLocalPadSound?: (padIdx: number) => void;
}

const SIMON_PADS = [
  { idx: 0, label: 'CYAN', key: 'Q / 1', color: '#06B6D4' },
  { idx: 1, label: 'MAGENTA', key: 'W / 2', color: '#EC4899' },
  { idx: 2, label: 'GOLD', key: 'A / 3', color: '#EAB308' },
  { idx: 3, label: 'EMERALD', key: 'S / 4', color: '#22C55E' }
] as const;

export const ReflexStage: React.FC<ReflexStageProps> = ({
  reflex,
  phase,
  players,
  me,
  displayRemainingMs,
  phaseDurationMs,
  onAction,
  onLocalPadSound
}) => {
  const isReveal = phase === 'reveal';
  const locked = Boolean(me?.lockedIn);
  const elapsedMs = Math.max(0, phaseDurationMs - displayRemainingMs);

  // Local Simon replay progress
  const [simonInput, setSimonInput] = useState<number[]>([]);
  const [flashPad, setFlashPad] = useState<number>(-1);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSimonInput([]);
  }, [reflex.kind, reflex.simonSequence.length]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const pressSimonPad = (idx: number) => {
    if (phase !== 'active' || locked || reflex.kind !== 'simon-neon' || reflex.lightState !== 'go') return;
    setFlashPad(idx);
    onLocalPadSound?.(idx);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashPad(-1), 170);

    const next = [...simonInput, idx];
    const expected = reflex.simonSequence[simonInput.length];
    if (idx !== expected) {
      setSimonInput([]);
      onAction('simon-neon', 'fail', idx);
      return;
    }
    setSimonInput(next);
    if (next.length >= reflex.simonSequence.length) {
      onAction('simon-neon', 'complete', next.length);
    }
  };

  const pressSimonPadRef = useRef(pressSimonPad);
  pressSimonPadRef.current = pressSimonPad;

  // Keyboard bindings for Reflex micro-games
  useEffect(() => {
    if (phase !== 'active' || locked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.repeat) return;

      if (reflex.kind === 'red-green' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        onAction('red-green', 'click');
      } else if (reflex.kind === 'blind-5s' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        onAction('blind-5s', 'stop');
      } else if (reflex.kind === 'rapid-math') {
        const k = e.key;
        if (k >= '1' && k <= '4') onAction('rapid-math', 'answer', Number(k) - 1);
      } else if (reflex.kind === 'simon-neon' && reflex.lightState === 'go') {
        const k = e.key.toLowerCase();
        if (k === 'q' || k === '1') pressSimonPadRef.current(0);
        else if (k === 'w' || k === '2') pressSimonPadRef.current(1);
        else if (k === 'a' || k === '3') pressSimonPadRef.current(2);
        else if (k === 's' || k === '4') pressSimonPadRef.current(3);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, locked, reflex.kind, reflex.lightState, onAction]);

  const sortedReveal = [...players].sort((a, b) => {
    if (a.reflexPenalty !== b.reflexPenalty) return a.reflexPenalty ? 1 : -1;
    if (a.reflexResultMs === null) return 1;
    if (b.reflexResultMs === null) return -1;
    return a.reflexResultMs - b.reflexResultMs;
  });

  return (
    <div className="pq-reflex-wrap">
      <div className="pq-reflex-head">
        <span className="pq-cat-pill is-gold">
          <Zap size={12} />
          REFLEX MICRO-ROUND
        </span>
        <h2 className="pq-reflex-title">{reflex.title}</h2>
        <p className="pq-reflex-sub">{reflex.instruction}</p>
      </div>

      {/* ARENA BODY */}
      <div className="pq-reflex-arena">
        {reflex.kind === 'red-green' && (
          <button
            type="button"
            disabled={phase !== 'active' || locked}
            onPointerDown={() => onAction('red-green', 'click')}
            className={`pq-reactor-pad is-${reflex.lightState} ${locked ? 'is-done' : ''}`}
          >
            <div className="pq-reactor-ring" />
            <div className="pq-reactor-label">
              {locked
                ? me?.reflexDisplay || 'LOCKED'
                : reflex.lightState === 'go'
                  ? 'CLICK NOW!'
                  : reflex.lightState === 'ready'
                    ? 'GET READY...'
                    : 'WAIT FOR GREEN'}
            </div>
            <div className="pq-reactor-hint">
              {locked ? 'Waiting for other contestants...' : 'Tap anywhere on the reactor or press SPACE'}
            </div>
          </button>
        )}

        {reflex.kind === 'blind-5s' && (
          <div className="pq-blind-wrap">
            <div className={`pq-chronometer tabular ${elapsedMs >= reflex.blindHideAtMs && !isReveal && !locked ? 'is-blind' : ''}`}>
              <Timer size={28} />
              {locked || isReveal
                ? me?.reflexDisplay || 'DONE'
                : elapsedMs < reflex.blindHideAtMs
                  ? `${(elapsedMs / 1000).toFixed(2)}s`
                  : '??.??s'}
            </div>
            <div className="pq-blind-target">
              Target: <strong>5.00s</strong> • Display hides at 1.50s
            </div>
            <button
              type="button"
              disabled={phase !== 'active' || locked}
              onPointerDown={() => onAction('blind-5s', 'stop')}
              className={`pq-stop-btn ${locked ? 'is-done' : ''}`}
            >
              {locked ? 'STOPPED!' : 'STOP AT 5.00s (SPACE)'}
            </button>
          </div>
        )}

        {reflex.kind === 'rapid-math' && reflex.mathOptions && (
          <div className="pq-math-wrap">
            <div className="pq-math-prompt tabular">{reflex.mathPrompt}</div>
            <div className="pq-math-grid">
              {reflex.mathOptions.map((val, idx) => {
                const isCorrect = isReveal && reflex.mathCorrectIndex === idx;
                const isPicked = me?.lastAnswerIndex === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={phase !== 'active' || locked}
                    onClick={() => onAction('rapid-math', 'answer', idx)}
                    className={[
                      'pq-math-tile tabular',
                      isCorrect ? 'is-correct' : '',
                      isReveal && isPicked && !isCorrect ? 'is-wrong' : '',
                      isPicked && !isReveal ? 'is-picked' : ''
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <span className="pq-quiz-hotkey">{idx + 1}</span>
                    {val}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {reflex.kind === 'simon-neon' && (
          <div className="pq-simon-wrap">
            <div className="pq-simon-status">
              {reflex.lightState === 'wait'
                ? 'WATCH THE FLASH PATTERN...'
                : locked
                  ? me?.reflexDisplay || 'LOCKED IN'
                  : `YOUR TURN — ${simonInput.length} / ${reflex.simonSequence.length}`}
            </div>
            <div className="pq-simon-progress">
              {reflex.simonSequence.map((_, i) => (
                <span
                  key={i}
                  className={`pq-simon-dot ${i < simonInput.length ? 'is-hit' : ''}`}
                />
              ))}
            </div>
            <div className="pq-simon-grid">
              {SIMON_PADS.map((pad) => {
                const lit =
                  (reflex.lightState === 'wait' && reflex.simonActiveIndex === pad.idx) ||
                  flashPad === pad.idx;
                return (
                  <button
                    key={pad.idx}
                    type="button"
                    disabled={phase !== 'active' || locked || reflex.lightState !== 'go'}
                    onPointerDown={() => pressSimonPad(pad.idx)}
                    className={`pq-simon-pad ${lit ? 'is-lit' : ''}`}
                    style={{ '--pad-color': pad.color } as React.CSSProperties}
                  >
                    <span className="pq-simon-label">{pad.label}</span>
                    <span className="pq-simon-key">{pad.key}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Results / Lock-in Bar */}
      <div className="pq-status-strip">
        {(isReveal ? sortedReveal : players).map((p, idx) => (
          <div
            key={p.id}
            className={`pq-status-pill ${p.lockedIn ? 'is-locked' : ''} ${
              isReveal ? (p.reflexPenalty || p.reflexResultMs === null ? 'is-bad' : 'is-ok') : ''
            }`}
          >
            {isReveal && <span className="pq-mini-rank tabular">#{idx + 1}</span>}
            <span className="pq-mini-avatar" style={{ background: p.avatarColor }}>
              {p.avatarBadge}
            </span>
            <span className="pq-mini-name">{p.name}</span>
            {p.reflexDisplay && (
              <span className="pq-mini-metric tabular">{p.reflexDisplay}</span>
            )}
            {isReveal && p.lastGain !== 0 && (
              <span className={`pq-mini-gain tabular ${p.lastGain < 0 ? 'is-neg' : ''}`}>
                {p.lastGain > 0 ? `+${p.lastGain}` : p.lastGain}
              </span>
            )}
            {!isReveal && p.lockedIn && <Check size={13} className="pq-mini-check" />}
          </div>
        ))}
      </div>
    </div>
  );
};
