import React, { useEffect } from 'react';
import { Check, Flame, Sparkles, X } from 'lucide-react';
import type { PartyPlayerState, ShowPhase, TriviaRoundState } from './types';

const TILE_LETTERS = ['A', 'B', 'C', 'D'] as const;
const TILE_THEMES = ['is-blue', 'is-amber', 'is-emerald', 'is-rose'] as const;

interface TriviaStageProps {
  trivia: TriviaRoundState;
  phase: ShowPhase;
  players: PartyPlayerState[];
  me: PartyPlayerState | undefined;
  displayRemainingMs: number;
  phaseDurationMs: number;
  onAnswer: (idx: number) => void;
}

export const TriviaStage: React.FC<TriviaStageProps> = ({
  trivia,
  phase,
  players,
  me,
  displayRemainingMs,
  phaseDurationMs,
  onAnswer
}) => {
  const isReveal = phase === 'reveal';
  const locked = Boolean(me?.lockedIn);
  const ratio = phaseDurationMs > 0 ? Math.max(0, Math.min(1, displayRemainingMs / phaseDurationMs)) : 0;
  const potentialPts = Math.round(300 + ratio * 700);
  const totalVotes = trivia.optionCounts.reduce((a, b) => a + b, 0);

  // Hotkeys 1-4 / A-D
  useEffect(() => {
    if (phase !== 'active' || locked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === '1' || k === 'a') onAnswer(0);
      else if (k === '2' || k === 'b') onAnswer(1);
      else if (k === '3' || k === 'c') onAnswer(2);
      else if (k === '4' || k === 'd') onAnswer(3);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, locked, onAnswer]);

  return (
    <div className="pq-trivia-wrap">
      {/* Live Multiplier Bar */}
      <div className="pq-mult-panel">
        <div className="pq-mult-top">
          <span className="pq-cat-pill">
            <Sparkles size={12} />
            {trivia.category.toUpperCase()}
          </span>
          <div className="pq-mult-readout tabular">
            {isReveal ? (
              <span className="pq-mult-done">REVEAL</span>
            ) : (
              <>
                <span className="pq-mult-label">NOW WORTH</span>
                <strong>{potentialPts} PTS</strong>
                {me && me.streak >= 1 && (
                  <span className="pq-streak-chip">
                    <Flame size={12} />
                    {me.streak}× STREAK
                  </span>
                )}
              </>
            )}
          </div>
        </div>
        <div className="pq-mult-track">
          <div
            className={`pq-mult-fill ${ratio < 0.28 ? 'is-urgent' : ''}`}
            style={{ transform: `scaleX(${isReveal ? 0 : ratio})` }}
          />
        </div>
      </div>

      {/* Question Stage Card */}
      <div className="pq-question-card">
        <div className="pq-question-text">{trivia.prompt}</div>
        {locked && !isReveal && (
          <div className="pq-locked-toast">
            <Check size={14} /> Answer Locked In — waiting for studio reveal...
          </div>
        )}
      </div>

      {/* 4 Vibrant Broadcast Tiles */}
      <div className="pq-trivia-grid">
        {trivia.options.map((opt, idx) => {
          const isMine = me?.lastAnswerIndex === idx;
          const isCorrect = isReveal && trivia.correctIndex === idx;
          const isWrongPicked = isReveal && isMine && trivia.correctIndex !== idx;
          const pct = totalVotes > 0 ? Math.round((trivia.optionCounts[idx] / totalVotes) * 100) : 0;

          return (
            <button
              key={idx}
              type="button"
              disabled={phase !== 'active' || locked}
              onClick={() => onAnswer(idx)}
              className={[
                'pq-quiz-tile',
                TILE_THEMES[idx],
                isMine ? 'is-picked' : '',
                isCorrect ? 'is-correct' : '',
                isWrongPicked ? 'is-wrong' : '',
                isReveal && !isCorrect && !isWrongPicked ? 'is-dim' : ''
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {isReveal && (
                <div
                  className="pq-quiz-dist-fill"
                  style={{ transform: `scaleX(${totalVotes > 0 ? trivia.optionCounts[idx] / totalVotes : 0})` }}
                />
              )}
              <span className="pq-quiz-keycap">{TILE_LETTERS[idx]}</span>
              <span className="pq-quiz-label">{opt}</span>
              <span className="pq-quiz-hotkey">{idx + 1}</span>
              {isReveal && (
                <span className="pq-quiz-result tabular">
                  {isCorrect ? <Check size={18} /> : isWrongPicked ? <X size={18} /> : null}
                  {trivia.optionCounts[idx]} ({pct}%)
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Player Lock-in Strip */}
      <div className="pq-status-strip">
        {players.map((p) => (
          <div
            key={p.id}
            className={`pq-status-pill ${p.lockedIn ? 'is-locked' : ''} ${
              isReveal ? (p.lastAnswerCorrect ? 'is-ok' : 'is-bad') : ''
            }`}
          >
            <span className="pq-mini-avatar" style={{ background: p.avatarColor }}>
              {p.avatarBadge}
            </span>
            <span className="pq-mini-name">{p.name}</span>
            {isReveal && p.lastGain > 0 && (
              <span className="pq-mini-gain tabular">+{p.lastGain}</span>
            )}
            {!isReveal && p.lockedIn && <Check size={13} className="pq-mini-check" />}
          </div>
        ))}
      </div>
    </div>
  );
};
