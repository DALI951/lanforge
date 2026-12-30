import React, { useEffect, useRef, useState } from 'react';
import { Flame, Pencil, Send, Sparkles } from 'lucide-react';
import {
  REACTION_LIST,
  type FloatingReaction,
  type GuessFeedItem,
  type ReactionEmoji,
  type SketchCategory,
  type SketchWordEntry
} from './types';

/* ----------------------------------------------------------
   FLOATING LIVE REACTIONS OVERLAY
   ---------------------------------------------------------- */
export const FloatingReactionsLayer: React.FC<{ reactions: FloatingReaction[] }> = ({
  reactions
}) => {
  return (
    <div className="pq-floating-layer" aria-hidden="true">
      {reactions.map((rx) => (
        <div
          key={rx.id}
          className="pq-float-item"
          style={
            {
              left: `${rx.xPct}%`,
              '--drift-x': `${rx.driftX}px`
            } as React.CSSProperties
          }
        >
          <span className="pq-float-emoji">{rx.emoji}</span>
          <span className="pq-float-name" style={{ borderColor: rx.senderColor }}>
            {rx.senderName}
          </span>
        </div>
      ))}
    </div>
  );
};

/* ----------------------------------------------------------
   REACTION DOCK
   ---------------------------------------------------------- */
export const ReactionDock: React.FC<{
  onReact: (emoji: ReactionEmoji) => void;
  disabled?: boolean;
}> = ({ onReact, disabled }) => {
  return (
    <div className="pq-reaction-dock" role="toolbar" aria-label="Crowd reactions">
      <span className="pq-reaction-label">REACT</span>
      {REACTION_LIST.map((emoji, idx) => (
        <button
          key={emoji}
          type="button"
          className="pq-rx-btn"
          title={`Send ${emoji} (Shift+${idx + 1})`}
          disabled={disabled}
          onClick={() => onReact(emoji)}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
};

/* ----------------------------------------------------------
   WORD PICK MODAL OVERLAY (Artist / Host chooses 1 of 3 or Custom)
   ---------------------------------------------------------- */
interface WordPickOverlayProps {
  artistName: string;
  canPick: boolean;
  customAllowed: boolean;
  choices: SketchWordEntry[];
  remainingSec: number;
  onPickWord: (word: string, isCustom: boolean, category?: SketchCategory) => void;
}

export const WordPickOverlay: React.FC<WordPickOverlayProps> = ({
  artistName,
  canPick,
  customAllowed,
  choices,
  remainingSec,
  onPickWord
}) => {
  const [customText, setCustomText] = useState('');
  const [picked, setPicked] = useState(false);

  const choose = (w: string, isCustom: boolean, cat?: SketchCategory) => {
    if (picked || !w.trim()) return;
    setPicked(true);
    onPickWord(w.trim(), isCustom, cat);
  };

  if (!canPick) {
    return (
      <div className="pq-pick-wait">
        <div className="pq-pick-icon">
          <Pencil size={34} />
        </div>
        <h2 className="pq-pick-title">{artistName} is choosing a secret word...</h2>
        <p className="pq-pick-sub">Get your fingers ready to guess fast! Time left: {remainingSec}s</p>
        <div className="pq-wait-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  }

  return (
    <div className="pq-pick-panel">
      <div className="pq-kicker">
        <Sparkles size={12} /> YOU ARE THE LIVE ARTIST • {remainingSec}s
      </div>
      <h2 className="pq-pick-title">Pick Your Secret Word to Sketch</h2>

      <div className="pq-pick-grid">
        {choices.map((entry) => (
          <button
            key={entry.word}
            type="button"
            disabled={picked}
            className="pq-word-card"
            onClick={() => choose(entry.word, false, entry.category)}
          >
            <span className="pq-word-cat">{entry.category.toUpperCase()}</span>
            <span className="pq-word-text">{entry.word.toUpperCase()}</span>
            <span className="pq-word-diff">
              {entry.difficulty === 1 ? 'EASY' : entry.difficulty === 2 ? 'MEDIUM' : 'TRICKY'}
            </span>
          </button>
        ))}
      </div>

      {customAllowed && (
        <form
          className="pq-custom-word-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (customText.trim().length >= 2) {
              choose(customText.trim(), true, 'Objects');
            }
          }}
        >
          <input
            type="text"
            className="pq-input"
            maxLength={26}
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Or enter a custom secret word (Host rule enabled)..."
          />
          <button
            type="submit"
            disabled={picked || customText.trim().length < 2}
            className="pq-btn pq-btn-gold"
          >
            Draw Custom
          </button>
        </form>
      )}
    </div>
  );
};

/* ----------------------------------------------------------
   LIVE GUESS FEED & INPUT
   ---------------------------------------------------------- */
interface GuessFeedPanelProps {
  feed: GuessFeedItem[];
  isArtist: boolean;
  alreadyGuessed: boolean;
  secretWord: string | null;
  phaseActive: boolean;
  onSubmitGuess: (text: string) => void;
}

export const GuessFeedPanel: React.FC<GuessFeedPanelProps> = ({
  feed,
  isArtist,
  alreadyGuessed,
  secretWord,
  phaseActive,
  onSubmitGuess
}) => {
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feed.length]);

  useEffect(() => {
    if (phaseActive && !isArtist && !alreadyGuessed) {
      inputRef.current?.focus();
    }
  }, [phaseActive, isArtist, alreadyGuessed]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || isArtist || alreadyGuessed || !phaseActive) return;
    onSubmitGuess(text.trim());
    setText('');
  };

  return (
    <aside className="pq-guess-panel">
      <div className="pq-guess-head">
        <span>LIVE GUESS FEED</span>
        {isArtist && secretWord && (
          <span className="pq-secret-pill">DRAW: {secretWord.toUpperCase()}</span>
        )}
      </div>

      <div className="pq-guess-list">
        {feed.map((item) => (
          <div key={item.id} className={`pq-feed-row is-${item.kind}`}>
            {item.kind !== 'system' && (
              <strong style={{ color: item.playerColor }}>{item.playerName}</strong>
            )}
            <span>{item.text}</span>
            {item.points && (
              <span className="pq-feed-pts tabular">
                <Flame size={11} />+{item.points}
              </span>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="pq-guess-form">
        <input
          ref={inputRef}
          type="text"
          className="pq-input"
          disabled={!phaseActive || isArtist || alreadyGuessed}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={48}
          placeholder={
            isArtist
              ? 'You are drawing — watch guesses!'
              : alreadyGuessed
                ? 'Solved! Cheer on the squad.'
                : 'Type your guess & press Enter...'
          }
        />
        <button
          type="submit"
          className="pq-btn pq-btn-pink pq-icon-only"
          disabled={!phaseActive || isArtist || alreadyGuessed || !text.trim()}
          aria-label="Submit guess"
        >
          <Send size={15} />
        </button>
      </form>
    </aside>
  );
};
