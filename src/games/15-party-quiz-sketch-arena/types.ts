export type GameMode =
  | 'Full Party Mix'
  | 'Sketch & Guess Only'
  | 'Speed Trivia Cup'
  | 'Reflex Showdown';

export type RoundType = 'sketch' | 'trivia' | 'reflex';

export type ReflexKind = 'red-green' | 'blind-5s' | 'rapid-math' | 'simon-neon';

export type ShowPhase =
  | 'intro'
  | 'pick-word'
  | 'active'
  | 'reveal'
  | 'scoreboard'
  | 'podium';

export type SketchCategory =
  | 'Movies'
  | 'Objects'
  | 'Animals'
  | 'Games'
  | 'Tech'
  | 'Food';

export type TriviaCategory =
  | 'Gaming'
  | 'Science'
  | 'Geography'
  | 'Pop Culture'
  | 'Logic';

export interface SketchWordEntry {
  word: string;
  category: SketchCategory;
  difficulty: 1 | 2 | 3;
}

export interface TriviaQuestion {
  id: string;
  category: TriviaCategory;
  prompt: string;
  options: [string, string, string, string];
  answerIndex: 0 | 1 | 2 | 3;
}

export type ReactionEmoji = '👏' | '🔥' | '😂' | '😮' | '🎨' | '⚡';

export const REACTION_LIST: ReactionEmoji[] = ['👏', '🔥', '😂', '😮', '🎨', '⚡'];

export const SKETCH_PALETTE = [
  '#111827', // 0 Midnight Ink
  '#64748B', // 1 Slate
  '#EF4444', // 2 Crimson
  '#F97316', // 3 Flame Orange
  '#EAB308', // 4 Studio Gold
  '#22C55E', // 5 Emerald
  '#06B6D4', // 6 Electric Teal
  '#3B82F6', // 7 Royal Blue
  '#8B5CF6', // 8 Vivid Violet
  '#EC4899', // 9 Hot Magenta
  '#92400E', // 10 Warm Brown
  '#FFFFFF'  // 11 Paper White (Eraser)
] as const;

export const BRUSH_SIZES = [4, 9, 17, 28] as const;

/** Compact stroke segment delta: [x0, y0, x1, y1, colorIdx, size] in 960x540 space */
export type StrokeSeg = [number, number, number, number, number, number];

export type SketchOp =
  | { k: 's'; sid: number; segs: StrokeSeg[] } // stroke batch belonging to stroke group sid
  | { k: 'f'; sid: number; x: number; y: number; c: number } // flood fill at (x,y) with color index c
  | { k: 'c' }; // clear canvas

export interface PlayerStats {
  correctGuesses: number;
  artistPointsEarned: number;
  triviaCorrect: number;
  triviaFastestMs: number | null;
  reflexWins: number;
  bestReflexMs: number | null;
  bestBlindDeltaMs: number | null;
  reactionsSent: number;
  bestStreak: number;
  roundWins: number;
  sketchRoundsDrawn: number;
}

export interface PartyPlayerState {
  id: string;
  name: string;
  avatarColor: string;
  avatarBadge: string;
  isHost: boolean;
  isBot: boolean;
  score: number;
  prevScore: number;
  lastGain: number;
  rank: number;
  prevRank: number;
  streak: number;
  connected: boolean;
  lockedIn: boolean;
  /** Round-specific status */
  guessedCorrectly: boolean;
  guessTimeMs: number | null;
  lastAnswerIndex: number | null;
  lastAnswerCorrect: boolean | null;
  /** Reflex details */
  reflexResultMs: number | null;
  reflexPenalty: boolean;
  reflexDisplay: string | null;
  stats: PlayerStats;
}

export interface GuessFeedItem {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  text: string;
  kind: 'guess' | 'close' | 'correct' | 'system';
  points?: number;
  ts: number;
}

export interface SketchRoundState {
  artistId: string;
  artistName: string;
  artistIsBot: boolean;
  category: SketchCategory;
  difficulty: 1 | 2 | 3;
  choices: SketchWordEntry[]; // only shown to artist during pick-word (or host)
  wordMask: string; // e.g. "_ _ P _ E"
  wordLength: number;
  revealLevel: number; // 0..3
  revealedWord: string | null; // populated on reveal/scoreboard or sent separately to artist
  solvedCount: number;
  strokeCount: number;
  customAllowed: boolean;
}

export interface TriviaRoundState {
  questionId: string;
  category: TriviaCategory;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number | null; // hidden until reveal
  optionCounts: [number, number, number, number]; // revealed during reveal
  maxPoints: number;
}

export interface ReflexRoundState {
  kind: ReflexKind;
  title: string;
  instruction: string;
  /** Red-green state */
  lightState: 'wait' | 'ready' | 'go';
  /** Rapid math state */
  mathPrompt: string | null;
  mathOptions: [number, number, number, number] | null;
  mathCorrectIndex: number | null;
  /** Simon state */
  simonSequence: number[]; // indices 0..3
  simonShowMs: number;
  simonActiveIndex: number; // -1 when player input phase starts
  /** Blind 5s target in ms */
  blindTargetMs: number;
  blindHideAtMs: number;
}

export interface ShowAward {
  id: string;
  title: string;
  subtitle: string;
  icon: 'palette' | 'brain' | 'zap' | 'flame' | 'eye' | 'party' | 'crown' | 'rocket';
  playerId: string;
  playerName: string;
  playerColor: string;
  metric: string;
}

export interface ShowStateSnapshot {
  seq: number;
  matchId: string;
  mode: GameMode;
  totalRounds: number;
  roundNumber: number;
  roundType: RoundType;
  phase: ShowPhase;
  phaseDurationMs: number;
  phaseRemainingMs: number;
  sketchSeconds: number;
  customWords: boolean;
  bannerText: string;
  players: PartyPlayerState[];
  sketch: SketchRoundState | null;
  trivia: TriviaRoundState | null;
  reflex: ReflexRoundState | null;
  feed: GuessFeedItem[];
  awards: ShowAward[];
  canvasVersion: number;
  opsCount: number;
  hostSkipLocked: boolean;
}

export interface FloatingReaction {
  id: string;
  emoji: ReactionEmoji;
  senderName: string;
  senderColor: string;
  xPct: number;
  driftX: number;
  createdAt: number;
}

/** Client -> Host & Host -> All Packet Protocol */
export type PartyGamePacket =
  // Host-authoritative broadcasts
  | { v: 1; t: 'h:snap'; state: ShowStateSnapshot }
  | { v: 1; t: 'h:secret-word'; matchId: string; roundNumber: number; word: string; artistId: string }
  | { v: 1; t: 'h:sketch-op'; op: SketchOp; canvasVersion: number; artistId: string }
  | { v: 1; t: 'h:sketch-undo'; sid: number; canvasVersion: number }
  | { v: 1; t: 'h:sketch-clear'; canvasVersion: number }
  | { v: 1; t: 'h:sketch-sync'; ops: SketchOp[]; canvasVersion: number; targetId?: string }
  | { v: 1; t: 'h:reaction'; emoji: ReactionEmoji; senderId: string; senderName: string; senderColor: string; id: string }
  | { v: 1; t: 'h:sfx'; cue: SfxCue }
  // Client intents
  | { v: 1; t: 'c:hello' }
  | { v: 1; t: 'c:pick-word'; word: string; isCustom?: boolean; category?: SketchCategory }
  | { v: 1; t: 'c:guess'; text: string }
  | { v: 1; t: 'c:trivia-answer'; optionIndex: number; clientElapsedMs: number }
  | { v: 1; t: 'c:reflex-action'; kind: ReflexKind; action: string; value?: number; clientElapsedMs: number }
  | { v: 1; t: 'c:sketch-op'; op: SketchOp }
  | { v: 1; t: 'c:sketch-undo'; sid: number }
  | { v: 1; t: 'c:sketch-clear' }
  | { v: 1; t: 'c:sketch-req-sync' }
  | { v: 1; t: 'c:reaction'; emoji: ReactionEmoji }
  | { v: 1; t: 'c:host-skip' }
  | { v: 1; t: 'c:rematch' };

export type SfxCue =
  | 'intro'
  | 'tick'
  | 'pop'
  | 'close'
  | 'correct'
  | 'wrong'
  | 'buzz'
  | 'green'
  | 'reveal'
  | 'scoreboard'
  | 'podium'
  | 'reaction-clap'
  | 'reaction-fire'
  | 'reaction-laugh'
  | 'reaction-wow'
  | 'reaction-art'
  | 'reaction-zap'
  | 'simon-0'
  | 'simon-1'
  | 'simon-2'
  | 'simon-3';
