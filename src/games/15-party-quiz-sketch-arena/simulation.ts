import type { ActiveRoomState } from '@shared/types';
import { BOT_FLAVOR_GUESSES, CURATED_SKETCH_WORDS, getAiSketchStrokes } from './aiSketches';
import { pickRandomTrivia } from './triviaBank';
import type {
  GameMode,
  GuessFeedItem,
  PartyGamePacket,
  PartyPlayerState,
  PlayerStats,
  ReactionEmoji,
  ReflexKind,
  ReflexRoundState,
  RoundType,
  SfxCue,
  ShowAward,
  ShowPhase,
  ShowStateSnapshot,
  SketchCategory,
  SketchOp,
  SketchRoundState,
  SketchWordEntry,
  StrokeSeg,
  TriviaQuestion,
  TriviaRoundState
} from './types';
import { pickRandomChoices } from './wordBank';

const STUDIO_BOT_ROSTER = [
  { id: 'studio-bot-1', name: 'Nova-AI', avatarColor: '#38BDF8', avatarBadge: 'NV' },
  { id: 'studio-bot-2', name: 'Pixel-Bot', avatarColor: '#F472B6', avatarBadge: 'PX' },
  { id: 'studio-bot-3', name: 'Echo-AI', avatarColor: '#34D399', avatarBadge: 'EC' }
];

const REACTION_SFX: Record<ReactionEmoji, SfxCue> = {
  '👏': 'reaction-clap',
  '🔥': 'reaction-fire',
  '😂': 'reaction-laugh',
  '😮': 'reaction-wow',
  '🎨': 'reaction-art',
  '⚡': 'reaction-zap'
};

const REFLEX_ORDER: ReflexKind[] = ['red-green', 'blind-5s', 'rapid-math', 'simon-neon'];

function createEmptyStats(): PlayerStats {
  return {
    correctGuesses: 0,
    artistPointsEarned: 0,
    triviaCorrect: 0,
    triviaFastestMs: null,
    reflexWins: 0,
    bestReflexMs: null,
    bestBlindDeltaMs: null,
    reactionsSent: 0,
    bestStreak: 0,
    roundWins: 0,
    sketchRoundsDrawn: 0
  };
}

export function normalizeGuess(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^(a|an|the)\s+/i, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function buildMask(word: string, revealedIndices: Set<number>): string {
  return word
    .split('')
    .map((ch, idx) => {
      if (ch === ' ') return '  ';
      if (ch === '-') return '-';
      return revealedIndices.has(idx) ? ch.toUpperCase() : '_';
    })
    .join(' ');
}

function randomId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export interface SimulationEmitter {
  broadcast: (packet: PartyGamePacket) => void;
}

interface BotTimerPlan {
  botId: string;
  triggerAtMs: number;
  done: boolean;
  action?: number | string;
}

/**
 * Deterministic Host-Authoritative Game Show Engine.
 * Runs exclusively on the Host PC and emits compact packets over LANForge.
 */
export class PartyShowSimulation {
  private readonly emitter: SimulationEmitter;
  private matchId = randomId('show');
  private seq = 0;
  private mode: GameMode = 'Full Party Mix';
  private totalRounds = 6;
  private sketchSeconds = 60;
  private customWords = true;

  private players: PartyPlayerState[] = [];
  private roundNumber = 0;
  private roundType: RoundType = 'sketch';
  private phase: ShowPhase = 'intro';
  private phaseDurationMs = 2400;
  private phaseElapsedMs = 0;
  private bannerText = 'WELCOME TO THE SHOW';

  private usedWords = new Set<string>();
  private usedTriviaIds = new Set<string>();
  private sketchArtistPointer = 0;
  private reflexPointer = 0;

  // Round-specific private/authoritative data
  private secretWord = '';
  private revealedCharIndices = new Set<number>();
  private sketchState: SketchRoundState | null = null;
  private currentTrivia: TriviaQuestion | null = null;
  private triviaState: TriviaRoundState | null = null;
  private reflexState: ReflexRoundState | null = null;
  private reflexGoAtMs = 0;
  private reflexFakeoutDone = false;
  private simonStepTimer = 0;
  private simonCurrentIdx = -1;

  // Sketch canvas command log for undo & late-join replay
  private canvasOps: SketchOp[] = [];
  private canvasVersion = 0;
  private nextBotStrokeSid = 50000;
  private botSketchSegs: StrokeSeg[] = [];
  private botSketchCursor = 0;
  private botSketchAccumMs = 0;
  private botWordPickTimerMs = 0;
  private botGuessPlans: BotTimerPlan[] = [];
  private botFlavorTimerMs = 0;
  private botTriviaPlans: BotTimerPlan[] = [];
  private botReflexPlans: BotTimerPlan[] = [];

  private feed: GuessFeedItem[] = [];
  private awards: ShowAward[] = [];
  private snapAccumMs = 0;
  private lastTickSecond = -1;
  private earlyAdvanceTimer = -1;
  private hostSkipLocked = false;

  // Player-to-round tracking
  private roundRoundWinsAwarded = false;

  constructor(room: ActiveRoomState, emitter: SimulationEmitter) {
    this.emitter = emitter;
    this.configureFromRoom(room);
    this.initPlayers(room);
    this.startMatch();
  }

  private configureFromRoom(room: ActiveRoomState): void {
    const allowedModes: GameMode[] = [
      'Full Party Mix',
      'Sketch & Guess Only',
      'Speed Trivia Cup',
      'Reflex Showdown'
    ];
    this.mode = allowedModes.includes(room.mode as GameMode)
      ? (room.mode as GameMode)
      : 'Full Party Mix';

    const rawRounds = Number(room.settings.rounds ?? 6);
    this.totalRounds = Number.isFinite(rawRounds) ? Math.max(3, Math.min(12, Math.round(rawRounds))) : 6;

    const rawSketch = Number(room.settings.sketchSeconds ?? 60);
    this.sketchSeconds = Number.isFinite(rawSketch) ? Math.max(30, Math.min(90, Math.round(rawSketch))) : 60;

    this.customWords = room.settings.customWords !== false;
  }

  private initPlayers(room: ActiveRoomState): void {
    this.players = room.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      avatarColor: p.avatarColor,
      avatarBadge: p.avatarBadge || p.name.slice(0, 2).toUpperCase(),
      isHost: p.isHost,
      isBot: p.isBot,
      score: 0,
      prevScore: 0,
      lastGain: 0,
      rank: i + 1,
      prevRank: i + 1,
      streak: 0,
      connected: !p.disconnected,
      lockedIn: false,
      guessedCorrectly: false,
      guessTimeMs: null,
      lastAnswerIndex: null,
      lastAnswerCorrect: null,
      reflexResultMs: null,
      reflexPenalty: false,
      reflexDisplay: null,
      stats: createEmptyStats()
    }));

    // Auto-add studio AI contestants when solo (1 player, 0 bots) so the show pops immediately!
    if (this.players.length === 1) {
      for (const bot of STUDIO_BOT_ROSTER) {
        this.players.push({
          ...bot,
          isHost: false,
          isBot: true,
          score: 0,
          prevScore: 0,
          lastGain: 0,
          rank: this.players.length + 1,
          prevRank: this.players.length + 1,
          streak: 0,
          connected: true,
          lockedIn: false,
          guessedCorrectly: false,
          guessTimeMs: null,
          lastAnswerIndex: null,
          lastAnswerCorrect: null,
          reflexResultMs: null,
          reflexPenalty: false,
          reflexDisplay: null,
          stats: createEmptyStats()
        });
      }
    }
    this.recomputeRanks();
  }

  syncRoomPlayers(room: ActiveRoomState): void {
    this.configureFromRoom(room);
    const activeConnectedIds = new Set(room.players.filter((p) => !p.disconnected).map((p) => p.id));
    let changed = false;

    for (const rp of room.players) {
      const isConnected = !rp.disconnected;
      const existing = this.players.find((p) => p.id === rp.id);
      if (existing) {
        if (
          existing.name !== rp.name ||
          existing.avatarColor !== rp.avatarColor ||
          existing.connected !== isConnected
        ) {
          existing.name = rp.name;
          existing.avatarColor = rp.avatarColor;
          existing.connected = isConnected;
          changed = true;
        }
      } else {
        changed = true;
        this.players.push({
          id: rp.id,
          name: rp.name,
          avatarColor: rp.avatarColor,
          avatarBadge: rp.avatarBadge || rp.name.slice(0, 2).toUpperCase(),
          isHost: rp.isHost,
          isBot: rp.isBot,
          score: 0,
          prevScore: 0,
          lastGain: 0,
          rank: this.players.length + 1,
          prevRank: this.players.length + 1,
          streak: 0,
          connected: isConnected,
          lockedIn: false,
          guessedCorrectly: false,
          guessTimeMs: null,
          lastAnswerIndex: null,
          lastAnswerCorrect: null,
          reflexResultMs: null,
          reflexPenalty: false,
          reflexDisplay: null,
          stats: createEmptyStats()
        });
      }
    }

    for (const pl of this.players) {
      if (!pl.id.startsWith('studio-bot-') && !activeConnectedIds.has(pl.id) && pl.connected) {
        pl.connected = false;
        changed = true;
      }
    }
    if (changed) {
      // If a disconnect leaves all remaining connected contestants finished, trigger early advance cleanly!
      if (this.phase === 'active' && this.earlyAdvanceTimer < 0) {
        if (this.roundType === 'sketch' && this.sketchState) {
          const guessers = this.players.filter((p) => p.connected && p.id !== this.sketchState!.artistId);
          if (guessers.length > 0 && guessers.every((g) => g.guessedCorrectly)) {
            this.earlyAdvanceTimer = 650;
          }
        } else if (this.roundType === 'trivia' || this.roundType === 'reflex') {
          const active = this.players.filter((p) => p.connected);
          if (active.length > 0 && active.every((p) => p.lockedIn)) {
            this.earlyAdvanceTimer = 500;
          }
        }
      }
      this.recomputeRanks();
      this.emitSnapshot();
    }
  }

  startMatch(room?: ActiveRoomState): void {
    if (room) {
      this.configureFromRoom(room);
      this.initPlayers(room);
    } else {
      for (const p of this.players) {
        p.score = 0;
        p.prevScore = 0;
        p.lastGain = 0;
        p.streak = 0;
        p.stats = createEmptyStats();
      }
    }
    this.matchId = randomId('show');
    this.roundNumber = 0;
    this.usedWords.clear();
    this.usedTriviaIds.clear();
    this.sketchArtistPointer = 0;
    this.reflexPointer = 0;
    this.awards = [];
    this.feed = [];
    this.canvasOps = [];
    this.canvasVersion = 0;
    this.hostSkipLocked = false;

    this.enterPhase('intro', 2400, `${this.mode.toUpperCase()} • ${this.totalRounds} ROUNDS`);
    this.emitSfx('intro');
    this.emitSnapshot();
  }

  private nextRoundType(roundNum: number): RoundType {
    if (this.mode === 'Sketch & Guess Only') return 'sketch';
    if (this.mode === 'Speed Trivia Cup') return 'trivia';
    if (this.mode === 'Reflex Showdown') return 'reflex';
    const mod = (roundNum - 1) % 3;
    if (mod === 0) return 'sketch';
    if (mod === 1) return 'trivia';
    return 'reflex';
  }

  private beginNextRound(): void {
    if (this.roundNumber >= this.totalRounds) {
      this.computeAwards();
      this.enterPhase('podium', 60000, 'GRAND CHAMPIONSHIP PODIUM');
      this.emitSfx('podium');
      this.emitSnapshot();
      return;
    }

    this.roundNumber += 1;
    this.roundType = this.nextRoundType(this.roundNumber);
    this.earlyAdvanceTimer = -1;
    this.roundRoundWinsAwarded = false;
    this.lastTickSecond = -1;
    this.hostSkipLocked = false;

    // Reset per-round flags & snapshot previous scores/ranks for animated climb
    for (const p of this.players) {
      p.prevScore = p.score;
      p.prevRank = p.rank;
      p.lastGain = 0;
      p.lockedIn = false;
      p.guessedCorrectly = false;
      p.guessTimeMs = null;
      p.lastAnswerIndex = null;
      p.lastAnswerCorrect = null;
      p.reflexResultMs = null;
      p.reflexPenalty = false;
      p.reflexDisplay = null;
    }

    this.feed = [];
    this.sketchState = null;
    this.triviaState = null;
    this.reflexState = null;
    this.clearCanvasInternal(false);

    if (this.roundType === 'sketch') {
      this.setupSketchRound();
    } else if (this.roundType === 'trivia') {
      this.setupTriviaRound();
    } else {
      this.setupReflexRound();
    }
    this.emitSnapshot();
  }

  /* ----------------------------------------------------------
     SKETCH & GUESS
     ---------------------------------------------------------- */
  private setupSketchRound(): void {
    const activePlayers = this.players.filter((p) => p.connected);
    const pool = activePlayers.length > 0 ? activePlayers : this.players;
    // Rotate fairly among humans & bots (favoring human at least once early if solo)
    const artist = pool[this.sketchArtistPointer % pool.length];
    this.sketchArtistPointer += 1;
    artist.stats.sketchRoundsDrawn += 1;

    const choices = pickRandomChoices(
      this.usedWords,
      3,
      artist.isBot ? CURATED_SKETCH_WORDS : undefined
    );

    this.secretWord = '';
    this.revealedCharIndices.clear();
    this.botSketchSegs = [];
    this.botSketchCursor = 0;
    this.botSketchAccumMs = 0;
    this.botWordPickTimerMs = 1500;
    this.botGuessPlans = [];

    this.sketchState = {
      artistId: artist.id,
      artistName: artist.name,
      artistIsBot: artist.isBot,
      category: choices[0].category,
      difficulty: choices[0].difficulty,
      choices,
      wordMask: '',
      wordLength: 0,
      revealLevel: 0,
      revealedWord: null,
      solvedCount: 0,
      strokeCount: 0,
      customAllowed: this.customWords && !artist.isBot
    };

    this.pushFeed('system', 'HOST', '#FACC15', `Round ${this.roundNumber}: ${artist.name} is picking a secret word to sketch!`);
    this.enterPhase('pick-word', 12000, `${artist.name.toUpperCase()} IS PICKING A WORD`);
    this.emitSfx('pop');
  }

  private lockSketchWord(entry: SketchWordEntry, isCustom = false): void {
    if (!this.sketchState || this.phase !== 'pick-word') return;
    const cleaned = entry.word.trim().slice(0, 26);
    if (!cleaned) return;
    this.secretWord = cleaned;
    if (!isCustom) this.usedWords.add(cleaned.toLowerCase());
    this.revealedCharIndices.clear();

    const alphaCount = cleaned.replace(/[^a-zA-Z0-9]/g, '').length;
    this.sketchState.category = entry.category;
    this.sketchState.difficulty = entry.difficulty;
    this.sketchState.wordLength = alphaCount;
    this.sketchState.wordMask = buildMask(cleaned, this.revealedCharIndices);
    this.sketchState.revealLevel = 0;
    this.sketchState.revealedWord = null;
    this.sketchState.choices = [];

    // Prepare bot AI drawing if artist is a bot
    if (this.sketchState.artistIsBot) {
      this.botSketchSegs = getAiSketchStrokes(cleaned);
      this.botSketchCursor = 0;
      this.botSketchAccumMs = 180;
    }

    // Schedule smart bot guessers reacting to strokes & round progress
    const totalMs = this.sketchSeconds * 1000;
    this.botGuessPlans = this.players
      .filter((p) => p.isBot && p.id !== this.sketchState!.artistId)
      .map((bot, idx) => ({
        botId: bot.id,
        triggerAtMs: Math.round(totalMs * (0.34 + idx * 0.14 + Math.random() * 0.16)),
        done: false
      }));
    this.botFlavorTimerMs = 4500 + Math.random() * 3500;

    this.enterPhase('active', totalMs, `SKETCH & GUESS • ${entry.category.toUpperCase()}`);
    this.pushFeed(
      'system',
      'HOST',
      '#38BDF8',
      `${this.sketchState.artistName} is drawing! Type your guess fast for bonus points!`
    );

    // Privately share secret word tag (UI shows only if selfId === artistId)
    this.emitter.broadcast({
      v: 1,
      t: 'h:secret-word',
      matchId: this.matchId,
      roundNumber: this.roundNumber,
      word: cleaned,
      artistId: this.sketchState.artistId
    });
    this.emitSfx('green');
    this.emitSnapshot();
  }

  private handleGuess(playerId: string, rawText: string): void {
    if (this.roundType !== 'sketch' || this.phase !== 'active' || !this.sketchState) return;
    if (playerId === this.sketchState.artistId) return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.guessedCorrectly) return;

    const text = rawText.trim().slice(0, 48);
    if (!text) return;

    const guessNorm = normalizeGuess(text);
    const targetNorm = normalizeGuess(this.secretWord);
    if (!guessNorm) return;

    const dist = editDistance(guessNorm, targetNorm);
    const exactOrTypoForgiven =
      guessNorm === targetNorm || (targetNorm.length >= 5 && dist === 1);

    if (exactOrTypoForgiven) {
      const remainingRatio = Math.max(0, 1 - this.phaseElapsedMs / this.phaseDurationMs);
      const streakMult = this.streakMultiplier(player.streak);
      const orderBonus = this.sketchState.solvedCount === 0 ? 100 : 0;
      const basePts = Math.round(260 + remainingRatio * 460 + orderBonus);
      const pts = Math.round(basePts * streakMult);

      player.guessedCorrectly = true;
      player.lockedIn = true;
      player.guessTimeMs = Math.round(this.phaseElapsedMs);
      player.streak += 1;
      if (player.streak > player.stats.bestStreak) player.stats.bestStreak = player.streak;
      player.score += pts;
      player.lastGain += pts;
      player.stats.correctGuesses += 1;

      // Award Artist per correct guesser
      const artist = this.players.find((p) => p.id === this.sketchState!.artistId);
      if (artist) {
        const artistBonus = 115;
        artist.score += artistBonus;
        artist.lastGain += artistBonus;
        artist.stats.artistPointsEarned += artistBonus;
      }

      this.sketchState.solvedCount += 1;
      this.pushFeed(
        'correct',
        player.name,
        player.avatarColor,
        `nailed the secret word! (+${pts})`,
        pts
      );
      this.emitSfx('correct');
      this.recomputeRanks();
      this.emitSnapshot();

      // If all guessers solved, fast-forward cleanly!
      const guessers = this.players.filter((p) => p.connected && p.id !== this.sketchState!.artistId);
      if (guessers.length > 0 && guessers.every((g) => g.guessedCorrectly)) {
        this.earlyAdvanceTimer = 650;
      }
      return;
    }

    // Close fuzzy nudge
    if (targetNorm.length >= 3 && (dist === 1 || (targetNorm.length >= 6 && dist === 2))) {
      this.pushFeed('close', player.name, player.avatarColor, `${text} — SO CLOSE!`);
      this.emitSfx('close');
      this.emitSnapshot();
      return;
    }

    // Normal wrong guess
    this.pushFeed('guess', player.name, player.avatarColor, text);
    this.emitSfx('pop');
    this.emitSnapshot();
  }

  private updateSketchHints(): void {
    if (!this.sketchState || this.phase !== 'active' || !this.secretWord) return;
    const frac = this.phaseElapsedMs / this.phaseDurationMs;
    const eligible: number[] = [];
    for (let i = 0; i < this.secretWord.length; i++) {
      if (/[a-zA-Z0-9]/.test(this.secretWord[i])) eligible.push(i);
    }
    if (eligible.length <= 2) return;

    let targetLevel = 0;
    let targetRevealCount = 0;
    if (frac >= 0.82) {
      targetLevel = 3;
      targetRevealCount = Math.min(eligible.length - 1, Math.max(2, Math.floor(eligible.length * 0.5)));
    } else if (frac >= 0.64) {
      targetLevel = 2;
      targetRevealCount = Math.min(eligible.length - 1, Math.max(1, Math.floor(eligible.length * 0.32)));
    } else if (frac >= 0.42) {
      targetLevel = 1;
      targetRevealCount = 1;
    }

    if (targetLevel > this.sketchState.revealLevel) {
      this.sketchState.revealLevel = targetLevel;
      const hidden = eligible.filter((i) => !this.revealedCharIndices.has(i));
      while (this.revealedCharIndices.size < targetRevealCount && hidden.length > 0) {
        const pickIdx = Math.floor(Math.random() * hidden.length);
        const charIdx = hidden.splice(pickIdx, 1)[0];
        this.revealedCharIndices.add(charIdx);
      }
      this.sketchState.wordMask = buildMask(this.secretWord, this.revealedCharIndices);
      this.emitSfx('pop');
      this.emitSnapshot();
    }
  }

  /* ----------------------------------------------------------
     SPEED TRIVIA BLITZ
     ---------------------------------------------------------- */
  private setupTriviaRound(): void {
    const q = pickRandomTrivia(this.usedTriviaIds);
    this.currentTrivia = q;
    this.triviaState = {
      questionId: q.id,
      category: q.category,
      prompt: q.prompt,
      options: [...q.options] as [string, string, string, string],
      correctIndex: null,
      optionCounts: [0, 0, 0, 0],
      maxPoints: 1000
    };

    // Schedule AI bots with realistic accuracy & response delays
    this.botTriviaPlans = this.players
      .filter((p) => p.isBot)
      .map((bot) => {
        const accurate = Math.random() < 0.66;
        let pick: number = q.answerIndex;
        if (!accurate) {
          const wrongs = [0, 1, 2, 3].filter((i) => i !== q.answerIndex);
          pick = wrongs[Math.floor(Math.random() * wrongs.length)];
        }
        return {
          botId: bot.id,
          triggerAtMs: Math.round(1600 + Math.random() * 6800),
          done: false,
          action: pick
        };
      });

    this.enterPhase('active', 12000, `SPEED TRIVIA • ${q.category.toUpperCase()}`);
    this.emitSfx('intro');
  }

  private handleTriviaAnswer(playerId: string, optionIndex: number): void {
    if (this.roundType !== 'trivia' || this.phase !== 'active' || !this.currentTrivia || !this.triviaState) return;
    if (optionIndex < 0 || optionIndex > 3) return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.lockedIn) return;

    player.lockedIn = true;
    player.lastAnswerIndex = optionIndex;
    const elapsed = Math.round(this.phaseElapsedMs);
    const isCorrect = optionIndex === this.currentTrivia.answerIndex;
    player.lastAnswerCorrect = isCorrect;
    player.guessTimeMs = elapsed;

    this.triviaState.optionCounts[optionIndex] += 1;

    if (isCorrect) {
      const ratio = Math.max(0, 1 - Math.min(1, elapsed / this.phaseDurationMs));
      const basePts = Math.round(300 + ratio * 700);
      player.streak += 1;
      if (player.streak > player.stats.bestStreak) player.stats.bestStreak = player.streak;
      const pts = Math.round(basePts * this.streakMultiplier(player.streak));
      player.score += pts;
      player.lastGain += pts;
      player.stats.triviaCorrect += 1;
      if (player.stats.triviaFastestMs === null || elapsed < player.stats.triviaFastestMs) {
        player.stats.triviaFastestMs = elapsed;
      }
    } else {
      player.streak = 0;
    }

    this.emitSfx('pop');
    this.emitSnapshot();

    const active = this.players.filter((p) => p.connected);
    if (active.length > 0 && active.every((p) => p.lockedIn)) {
      this.earlyAdvanceTimer = 480;
    }
  }

  /* ----------------------------------------------------------
     SPLIT-SECOND REFLEX SHOWDOWN (4 Micro-Games)
     ---------------------------------------------------------- */
  private setupReflexRound(): void {
    const kind = REFLEX_ORDER[this.reflexPointer % REFLEX_ORDER.length];
    this.reflexPointer += 1;
    this.reflexFakeoutDone = false;
    this.reflexGoAtMs = 0;

    if (kind === 'red-green') {
      this.reflexGoAtMs = Math.round(2500 + Math.random() * 3400);
      this.reflexState = {
        kind,
        title: 'Wait for Green!',
        instruction: 'HOLD STILL ON RED — smash the pad or SPACE the instant it flashes GREEN!',
        lightState: 'wait',
        mathPrompt: null,
        mathOptions: null,
        mathCorrectIndex: null,
        simonSequence: [],
        simonShowMs: 0,
        simonActiveIndex: -1,
        blindTargetMs: 0,
        blindHideAtMs: 0
      };
      this.botReflexPlans = this.players
        .filter((p) => p.isBot)
        .map((bot) => {
          const falseStart = Math.random() < 0.14;
          return {
            botId: bot.id,
            triggerAtMs: falseStart
              ? this.reflexGoAtMs - 550
              : this.reflexGoAtMs + Math.round(215 + Math.random() * 340),
            done: false,
            action: 'click'
          };
        });
      this.enterPhase('active', 11000, 'REFLEX • WAIT FOR GREEN');
    } else if (kind === 'blind-5s') {
      this.reflexState = {
        kind,
        title: 'Blind 5.00s Stop-Watch',
        instruction: 'Timer hides at 1.50s — hit SPACE or STOP as close to EXACTLY 5.00s as possible!',
        lightState: 'go',
        mathPrompt: null,
        mathOptions: null,
        mathCorrectIndex: null,
        simonSequence: [],
        simonShowMs: 0,
        simonActiveIndex: -1,
        blindTargetMs: 5000,
        blindHideAtMs: 1500
      };
      this.botReflexPlans = this.players
        .filter((p) => p.isBot)
        .map((bot) => ({
          botId: bot.id,
          triggerAtMs: Math.round(5000 + (Math.random() - 0.5) * 950),
          done: false,
          action: 'stop'
        }));
      this.enterPhase('active', 9000, 'REFLEX • BLIND 5.00s');
    } else if (kind === 'rapid-math') {
      const a = 6 + Math.floor(Math.random() * 14);
      const b = 3 + Math.floor(Math.random() * 9);
      const c = 4 + Math.floor(Math.random() * 15);
      const modeOp = Math.floor(Math.random() * 3);
      let prompt = '';
      let answer = 0;
      if (modeOp === 0) {
        answer = a * b + c;
        prompt = `${a} × ${b} + ${c} = ?`;
      } else if (modeOp === 1) {
        const big = a * b;
        answer = big - c;
        prompt = `${a} × ${b} − ${c} = ?`;
      } else {
        const divisor = 3 + Math.floor(Math.random() * 9);
        const quotient = 5 + Math.floor(Math.random() * 13);
        const dividend = divisor * quotient;
        answer = quotient + c;
        prompt = `${dividend} ÷ ${divisor} + ${c} = ?`;
      }
      const distractors = new Set<number>([answer]);
      while (distractors.size < 4) {
        const delta = (Math.floor(Math.random() * 14) + 1) * (Math.random() < 0.5 ? -1 : 1);
        const cand = Math.max(1, answer + delta);
        distractors.add(cand);
      }
      const opts = Array.from(distractors).sort(() => Math.random() - 0.5) as [number, number, number, number];
      const correctIdx = opts.indexOf(answer);

      this.reflexState = {
        kind,
        title: 'Rapid Math Flash',
        instruction: 'Solve it first! Use keys 1–4 or tap the exact answer tile.',
        lightState: 'go',
        mathPrompt: prompt,
        mathOptions: opts,
        mathCorrectIndex: correctIdx,
        simonSequence: [],
        simonShowMs: 0,
        simonActiveIndex: -1,
        blindTargetMs: 0,
        blindHideAtMs: 0
      };
      this.botReflexPlans = this.players
        .filter((p) => p.isBot)
        .map((bot) => ({
          botId: bot.id,
          triggerAtMs: Math.round(1900 + Math.random() * 4800),
          done: false,
          action: Math.random() < 0.72 ? correctIdx : (correctIdx + 1) % 4
        }));
      this.enterPhase('active', 10000, 'REFLEX • RAPID MATH FLASH');
    } else {
      // Simon Neon Sequence
      const len = this.roundNumber >= 4 ? 6 : 5;
      const seq: number[] = [];
      for (let i = 0; i < len; i++) {
        seq.push(Math.floor(Math.random() * 4));
      }
      const showDuration = len * 560 + 500;
      this.simonStepTimer = 0;
      this.simonCurrentIdx = -1;

      this.reflexState = {
        kind,
        title: 'Simon Neon Sequence',
        instruction: `Memorize the ${len}-pad flash sequence, then replay it FAST (Q/W/A/S or 1–4)!`,
        lightState: 'wait',
        mathPrompt: null,
        mathOptions: null,
        mathCorrectIndex: null,
        simonSequence: seq,
        simonShowMs: showDuration,
        simonActiveIndex: -1,
        blindTargetMs: 0,
        blindHideAtMs: 0
      };
      this.botReflexPlans = this.players
        .filter((p) => p.isBot)
        .map((bot) => ({
          botId: bot.id,
          triggerAtMs: showDuration + Math.round(1600 + Math.random() * 3800),
          done: false,
          action: Math.random() < 0.78 ? 'complete' : 'fail'
        }));
      this.enterPhase('active', showDuration + 9000, 'REFLEX • SIMON NEON');
    }
    this.emitSfx('pop');
  }

  private handleReflexAction(
    playerId: string,
    kind: ReflexKind,
    action: string,
    value?: number
  ): void {
    if (this.roundType !== 'reflex' || this.phase !== 'active' || !this.reflexState) return;
    if (this.reflexState.kind !== kind) return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.lockedIn) return;

    const nowMs = Math.round(this.phaseElapsedMs);

    if (kind === 'red-green') {
      if (this.reflexState.lightState !== 'go') {
        // False start penalty!
        player.lockedIn = true;
        player.reflexPenalty = true;
        player.reflexResultMs = null;
        player.reflexDisplay = 'FALSE START!';
        player.streak = 0;
        this.emitSfx('buzz');
      } else {
        const reactionMs = Math.max(40, nowMs - this.reflexGoAtMs);
        player.lockedIn = true;
        player.reflexResultMs = reactionMs;
        player.reflexDisplay = `${reactionMs} ms`;
        if (player.stats.bestReflexMs === null || reactionMs < player.stats.bestReflexMs) {
          player.stats.bestReflexMs = reactionMs;
        }
        this.emitSfx('correct');
      }
    } else if (kind === 'blind-5s') {
      const deltaMs = Math.abs(nowMs - this.reflexState.blindTargetMs);
      player.lockedIn = true;
      player.reflexResultMs = deltaMs;
      player.reflexDisplay = `${(nowMs / 1000).toFixed(2)}s (Δ${(deltaMs / 1000).toFixed(2)}s)`;
      if (player.stats.bestBlindDeltaMs === null || deltaMs < player.stats.bestBlindDeltaMs) {
        player.stats.bestBlindDeltaMs = deltaMs;
      }
      this.emitSfx('pop');
    } else if (kind === 'rapid-math') {
      const chosen = typeof value === 'number' ? value : -1;
      if (chosen === this.reflexState.mathCorrectIndex) {
        player.lockedIn = true;
        player.lastAnswerIndex = chosen;
        player.lastAnswerCorrect = true;
        player.reflexResultMs = nowMs;
        player.reflexDisplay = `${(nowMs / 1000).toFixed(2)}s`;
        this.emitSfx('correct');
      } else {
        player.lockedIn = true;
        player.lastAnswerIndex = chosen;
        player.lastAnswerCorrect = false;
        player.reflexPenalty = true;
        player.reflexDisplay = 'WRONG';
        player.streak = 0;
        this.emitSfx('buzz');
      }
    } else if (kind === 'simon-neon') {
      if (action === 'complete') {
        const replayMs = Math.max(250, nowMs - this.reflexState.simonShowMs);
        player.lockedIn = true;
        player.reflexResultMs = replayMs;
        player.reflexDisplay = `${(replayMs / 1000).toFixed(2)}s`;
        this.emitSfx('correct');
      } else if (action === 'fail') {
        player.lockedIn = true;
        player.reflexPenalty = true;
        player.reflexDisplay = 'MISSED NOTE';
        player.streak = 0;
        this.emitSfx('buzz');
      }
    }

    this.emitSnapshot();
    const active = this.players.filter((p) => p.connected);
    if (active.length > 0 && active.every((p) => p.lockedIn)) {
      this.earlyAdvanceTimer = 500;
    }
  }

  private finalizeReflexScoring(): void {
    if (this.roundRoundWinsAwarded || !this.reflexState) return;
    this.roundRoundWinsAwarded = true;

    const valid = this.players
      .filter((p) => !p.reflexPenalty && p.reflexResultMs !== null)
      .sort((a, b) => (a.reflexResultMs ?? 999999) - (b.reflexResultMs ?? 999999));

    const rewardTable = [900, 680, 520, 410, 340, 290, 250, 220, 190, 170];
    valid.forEach((p, idx) => {
      p.streak += 1;
      if (p.streak > p.stats.bestStreak) p.stats.bestStreak = p.streak;
      const base = rewardTable[Math.min(idx, rewardTable.length - 1)];
      let bonus = 0;
      if (this.reflexState!.kind === 'blind-5s' && (p.reflexResultMs ?? 9999) <= 120) bonus = 150;
      if (this.reflexState!.kind === 'red-green' && (p.reflexResultMs ?? 9999) <= 250) bonus = 100;
      const pts = Math.round((base + bonus) * Math.min(1.5, this.streakMultiplier(p.streak)));
      p.score += pts;
      p.lastGain += pts;
      if (idx === 0) {
        p.stats.reflexWins += 1;
        p.stats.roundWins += 1;
      }
    });

    // Small penalty for false start on red-green only (never below 0)
    if (this.reflexState.kind === 'red-green') {
      for (const p of this.players) {
        if (p.reflexPenalty && p.score > 0) {
          const loss = Math.min(p.score, 75);
          p.score -= loss;
          p.lastGain -= loss;
        }
      }
    }

    // Break streak for players who timed out without answering
    for (const p of this.players) {
      if (!p.lockedIn) {
        p.streak = 0;
        p.reflexDisplay = 'TOO SLOW';
      }
    }
    this.recomputeRanks();
  }

  /* ----------------------------------------------------------
     FIXED TIMESTEP UPDATE (called at ~30Hz from Host Stage)
     ---------------------------------------------------------- */
  tick(dtMs: number): void {
    const safeDt = Math.max(0, Math.min(250, dtMs));
    this.phaseElapsedMs += safeDt;

    if (this.earlyAdvanceTimer >= 0) {
      this.earlyAdvanceTimer -= safeDt;
      if (this.earlyAdvanceTimer <= 0) {
        this.earlyAdvanceTimer = -1;
        this.advanceFromCurrentPhase();
        return;
      }
    }

    // Urgent countdown ticks (last 5 seconds of active rounds)
    if (this.phase === 'active') {
      const remSec = Math.ceil(Math.max(0, this.phaseDurationMs - this.phaseElapsedMs) / 1000);
      if (remSec <= 5 && remSec >= 1 && remSec !== this.lastTickSecond) {
        this.lastTickSecond = remSec;
        this.emitSfx('tick');
      }
    }

    // Phase-specific logic
    if (this.phase === 'pick-word' && this.roundType === 'sketch' && this.sketchState) {
      if (this.sketchState.artistIsBot) {
        this.botWordPickTimerMs -= safeDt;
        if (this.botWordPickTimerMs <= 0) {
          const choice =
            this.sketchState.choices[Math.floor(Math.random() * this.sketchState.choices.length)];
          if (choice) this.lockSketchWord(choice, false);
          return;
        }
      }
    }

    if (this.phase === 'active') {
      if (this.roundType === 'sketch') {
        this.tickSketchActive(safeDt);
      } else if (this.roundType === 'trivia') {
        this.tickTriviaActive();
      } else if (this.roundType === 'reflex') {
        this.tickReflexActive(safeDt);
      }
    }

    // Advance when phase clock expires
    if (this.phase !== 'podium' && this.phaseElapsedMs >= this.phaseDurationMs) {
      this.advanceFromCurrentPhase();
      return;
    }

    // Periodic host snapshot heartbeat (~10Hz active, lower on idle) so clients stay locked in sync
    this.snapAccumMs += safeDt;
    const interval = this.phase === 'active' || this.phase === 'pick-word' ? 120 : 260;
    if (this.snapAccumMs >= interval) {
      this.snapAccumMs = 0;
      this.emitSnapshot();
    }
  }

  private tickSketchActive(dtMs: number): void {
    if (!this.sketchState) return;
    this.updateSketchHints();

    // Stream AI bot procedural sketch strokes smoothly over the first 48% of round time
    if (this.sketchState.artistIsBot && this.botSketchCursor < this.botSketchSegs.length) {
      this.botSketchAccumMs += dtMs;
      const batchDelay = 75;
      if (this.botSketchAccumMs >= batchDelay) {
        this.botSketchAccumMs = 0;
        const targetTimeFraction = Math.min(1, this.phaseElapsedMs / (this.phaseDurationMs * 0.45));
        const targetCount = Math.ceil(targetTimeFraction * this.botSketchSegs.length);
        const take = Math.max(1, Math.min(4, targetCount - this.botSketchCursor));
        if (this.botSketchCursor < this.botSketchSegs.length) {
          const segs = this.botSketchSegs.slice(this.botSketchCursor, this.botSketchCursor + take);
          this.botSketchCursor += segs.length;
          this.applySketchOp({ k: 's', sid: this.nextBotStrokeSid++, segs }, this.sketchState.artistId);
        }
      }
    }

    // AI Bot guessers
    const hasDrawnEnough = this.sketchState.strokeCount >= 6 || this.phaseElapsedMs > 12000;
    for (const plan of this.botGuessPlans) {
      if (!plan.done && hasDrawnEnough && this.phaseElapsedMs >= plan.triggerAtMs) {
        plan.done = true;
        this.handleGuess(plan.botId, this.secretWord);
      }
    }

    // Fun wrong bot chatter before solving
    this.botFlavorTimerMs -= dtMs;
    if (this.botFlavorTimerMs <= 0 && this.sketchState.strokeCount >= 3) {
      this.botFlavorTimerMs = 5200 + Math.random() * 4500;
      const unsolvedBots = this.players.filter(
        (p) => p.isBot && p.id !== this.sketchState!.artistId && !p.guessedCorrectly
      );
      if (unsolvedBots.length > 0) {
        const speaker = unsolvedBots[Math.floor(Math.random() * unsolvedBots.length)];
        const phrase = BOT_FLAVOR_GUESSES[Math.floor(Math.random() * BOT_FLAVOR_GUESSES.length)];
        this.pushFeed('guess', speaker.name, speaker.avatarColor, phrase);
        this.emitSnapshot();
      }
    }
  }

  private tickTriviaActive(): void {
    for (const plan of this.botTriviaPlans) {
      if (!plan.done && this.phaseElapsedMs >= plan.triggerAtMs) {
        plan.done = true;
        this.handleTriviaAnswer(plan.botId, Number(plan.action ?? 0));
      }
    }
  }

  private tickReflexActive(dtMs: number): void {
    if (!this.reflexState) return;
    const kind = this.reflexState.kind;

    if (kind === 'red-green') {
      if (!this.reflexFakeoutDone && this.phaseElapsedMs >= this.reflexGoAtMs - 950 && this.reflexGoAtMs > 1800) {
        this.reflexFakeoutDone = true;
        this.reflexState.lightState = 'ready';
        this.emitSnapshot();
      }
      if (this.reflexState.lightState !== 'go' && this.phaseElapsedMs >= this.reflexGoAtMs) {
        this.reflexState.lightState = 'go';
        this.emitSfx('green');
        this.emitSnapshot();
      }
    } else if (kind === 'simon-neon') {
      const stepMs = 560;
      if (this.phaseElapsedMs < this.reflexState.simonShowMs) {
        const stepIdx = Math.floor(this.phaseElapsedMs / stepMs);
        const withinStep = this.phaseElapsedMs % stepMs;
        const activePad =
          stepIdx < this.reflexState.simonSequence.length && withinStep < 390
            ? this.reflexState.simonSequence[stepIdx]
            : -1;
        if (activePad !== this.simonCurrentIdx) {
          this.simonCurrentIdx = activePad;
          this.reflexState.simonActiveIndex = activePad;
          if (activePad >= 0) {
            this.emitSfx(`simon-${activePad}` as SfxCue);
          }
          this.emitSnapshot();
        }
      } else if (this.reflexState.lightState !== 'go') {
        this.reflexState.lightState = 'go';
        this.reflexState.simonActiveIndex = -1;
        this.emitSfx('green');
        this.emitSnapshot();
      }
      this.simonStepTimer += dtMs;
    }

    // Bots
    for (const plan of this.botReflexPlans) {
      if (!plan.done && this.phaseElapsedMs >= plan.triggerAtMs) {
        plan.done = true;
        if (kind === 'rapid-math') {
          this.handleReflexAction(plan.botId, kind, 'answer', Number(plan.action ?? 0));
        } else {
          this.handleReflexAction(plan.botId, kind, String(plan.action ?? 'click'));
        }
      }
    }
  }

  private advanceFromCurrentPhase(): void {
    this.hostSkipLocked = false;
    if (this.phase === 'intro') {
      this.beginNextRound();
      return;
    }
    if (this.phase === 'pick-word') {
      // Auto-pick first word if artist ran out of time
      const fallback = this.sketchState?.choices[0] ?? {
        word: 'house',
        category: 'Objects' as SketchCategory,
        difficulty: 1 as const
      };
      this.lockSketchWord(fallback, false);
      return;
    }
    if (this.phase === 'active') {
      if (this.roundType === 'sketch' && this.sketchState) {
        this.sketchState.revealedWord = this.secretWord;
        this.sketchState.wordMask = this.secretWord.toUpperCase().split('').join(' ');
        // Reset streak for players who failed to guess (except artist)
        for (const p of this.players) {
          if (p.id !== this.sketchState.artistId && !p.guessedCorrectly) {
            p.streak = 0;
          }
        }
        // Mark round winner (top gainer)
        const top = [...this.players].sort((a, b) => b.lastGain - a.lastGain)[0];
        if (top && top.lastGain > 0) top.stats.roundWins += 1;
        this.enterPhase('reveal', 4200, `IT WAS "${this.secretWord.toUpperCase()}"!`);
      } else if (this.roundType === 'trivia' && this.triviaState && this.currentTrivia) {
        this.triviaState.correctIndex = this.currentTrivia.answerIndex;
        for (const p of this.players) {
          if (!p.lockedIn) p.streak = 0;
        }
        const top = [...this.players].sort((a, b) => b.lastGain - a.lastGain)[0];
        if (top && top.lastGain > 0) top.stats.roundWins += 1;
        this.enterPhase('reveal', 4000, `CORRECT: ${this.currentTrivia.options[this.currentTrivia.answerIndex].toUpperCase()}`);
      } else if (this.roundType === 'reflex') {
        this.finalizeReflexScoring();
        this.enterPhase('reveal', 4000, 'REFLEX RESULTS');
      }
      this.recomputeRanks();
      this.emitSfx('reveal');
      this.emitSnapshot();
      return;
    }
    if (this.phase === 'reveal') {
      if (this.roundNumber >= this.totalRounds) {
        this.computeAwards();
        this.enterPhase('podium', 60000, 'GRAND CHAMPIONSHIP PODIUM');
        this.emitSfx('podium');
      } else {
        this.enterPhase('scoreboard', 5200, `STANDINGS AFTER ROUND ${this.roundNumber}`);
        this.emitSfx('scoreboard');
      }
      this.emitSnapshot();
      return;
    }
    if (this.phase === 'scoreboard') {
      this.beginNextRound();
    }
  }

  /* ----------------------------------------------------------
     PACKET HANDLER (Host receives all client packets)
     ---------------------------------------------------------- */
  handlePacket(fromId: string, fromName: string, raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const pkt = raw as PartyGamePacket;
    if (pkt.v !== 1 || !pkt.t) return;

    switch (pkt.t) {
      case 'c:hello': {
        this.emitSnapshot();
        if (this.canvasOps.length > 0) {
          this.emitter.broadcast({
            v: 1,
            t: 'h:sketch-sync',
            ops: this.canvasOps,
            canvasVersion: this.canvasVersion,
            targetId: fromId
          });
        }
        if (this.secretWord && this.sketchState && this.phase === 'active') {
          this.emitter.broadcast({
            v: 1,
            t: 'h:secret-word',
            matchId: this.matchId,
            roundNumber: this.roundNumber,
            word: this.secretWord,
            artistId: this.sketchState.artistId
          });
        }
        break;
      }
      case 'c:pick-word': {
        if (!this.sketchState || this.phase !== 'pick-word') return;
        const sender = this.players.find((p) => p.id === fromId);
        const canPick = fromId === this.sketchState.artistId || Boolean(sender?.isHost);
        if (!canPick) return;
        if (pkt.isCustom && !this.customWords) return;
        const matching = this.sketchState.choices.find(
          (c) => c.word.toLowerCase() === pkt.word.trim().toLowerCase()
        );
        const entry: SketchWordEntry = matching ?? {
          word: pkt.word.trim().slice(0, 26),
          category: pkt.category ?? 'Objects',
          difficulty: 2
        };
        this.lockSketchWord(entry, Boolean(pkt.isCustom && !matching));
        break;
      }
      case 'c:guess': {
        this.handleGuess(fromId, pkt.text);
        break;
      }
      case 'c:trivia-answer': {
        this.handleTriviaAnswer(fromId, pkt.optionIndex);
        break;
      }
      case 'c:reflex-action': {
        this.handleReflexAction(fromId, pkt.kind, pkt.action, pkt.value);
        break;
      }
      case 'c:sketch-op': {
        if (this.roundType !== 'sketch' || this.phase !== 'active' || !this.sketchState) return;
        if (fromId !== this.sketchState.artistId) return;
        this.applySketchOp(pkt.op, fromId);
        break;
      }
      case 'c:sketch-undo': {
        if (this.roundType !== 'sketch' || this.phase !== 'active' || !this.sketchState) return;
        if (fromId !== this.sketchState.artistId) return;
        this.undoSketchStroke(pkt.sid);
        break;
      }
      case 'c:sketch-clear': {
        if (this.roundType !== 'sketch' || this.phase !== 'active' || !this.sketchState) return;
        if (fromId !== this.sketchState.artistId) return;
        this.clearCanvasInternal(true);
        break;
      }
      case 'c:sketch-req-sync': {
        this.emitter.broadcast({
          v: 1,
          t: 'h:sketch-sync',
          ops: this.canvasOps,
          canvasVersion: this.canvasVersion,
          targetId: fromId
        });
        break;
      }
      case 'c:reaction': {
        const sender = this.players.find((p) => p.id === fromId);
        if (sender) sender.stats.reactionsSent += 1;
        this.emitter.broadcast({
          v: 1,
          t: 'h:reaction',
          id: randomId('rx'),
          emoji: pkt.emoji,
          senderId: fromId,
          senderName: sender?.name ?? fromName,
          senderColor: sender?.avatarColor ?? '#F472B6'
        });
        this.emitSfx(REACTION_SFX[pkt.emoji] ?? 'pop');
        break;
      }
      case 'c:host-skip': {
        const sender = this.players.find((p) => p.id === fromId);
        if (!sender?.isHost || this.hostSkipLocked || this.phase === 'podium') return;
        this.hostSkipLocked = true;
        this.advanceFromCurrentPhase();
        break;
      }
      case 'c:rematch': {
        const sender = this.players.find((p) => p.id === fromId);
        if (!sender?.isHost) return;
        this.startMatch();
        break;
      }
    }
  }

  private applySketchOp(op: SketchOp, artistId: string): void {
    this.canvasOps.push(op);
    if (this.canvasOps.length > 1600) {
      this.canvasOps = this.canvasOps.slice(-1200);
    }
    this.canvasVersion += 1;
    if (this.sketchState) {
      if (op.k === 's') this.sketchState.strokeCount += op.segs.length;
      else if (op.k === 'f') this.sketchState.strokeCount += 4;
    }
    this.emitter.broadcast({
      v: 1,
      t: 'h:sketch-op',
      op,
      canvasVersion: this.canvasVersion,
      artistId
    });
  }

  private undoSketchStroke(sid: number): void {
    const before = this.canvasOps.length;
    this.canvasOps = this.canvasOps.filter((op) => !(op.k !== 'c' && op.sid === sid));
    if (this.canvasOps.length !== before) {
      this.canvasVersion += 1;
      this.emitter.broadcast({
        v: 1,
        t: 'h:sketch-undo',
        sid,
        canvasVersion: this.canvasVersion
      });
    }
  }

  private clearCanvasInternal(broadcast: boolean): void {
    this.canvasOps = [];
    this.canvasVersion += 1;
    if (broadcast) {
      this.emitter.broadcast({
        v: 1,
        t: 'h:sketch-clear',
        canvasVersion: this.canvasVersion
      });
    }
  }

  private enterPhase(phase: ShowPhase, durationMs: number, bannerText: string): void {
    this.phase = phase;
    this.phaseDurationMs = durationMs;
    this.phaseElapsedMs = 0;
    this.bannerText = bannerText;
    this.snapAccumMs = 0;
  }

  private streakMultiplier(streak: number): number {
    if (streak >= 4) return 1.75;
    if (streak === 3) return 1.5;
    if (streak === 2) return 1.25;
    return 1.0;
  }

  private recomputeRanks(): void {
    const sorted = [...this.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    sorted.forEach((p, idx) => {
      p.rank = idx + 1;
    });
  }

  private pushFeed(
    kind: GuessFeedItem['kind'],
    playerName: string,
    playerColor: string,
    text: string,
    points?: number
  ): void {
    this.feed.push({
      id: randomId('fd'),
      playerId: playerName,
      playerName,
      playerColor,
      text,
      kind,
      points,
      ts: Date.now()
    });
    if (this.feed.length > 36) this.feed.shift();
  }

  private computeAwards(): void {
    const list: ShowAward[] = [];
    const sorted = [...this.players].sort((a, b) => b.score - a.score);
    const champ = sorted[0];
    if (champ) {
      list.push({
        id: 'champion',
        title: 'Show Champion',
        subtitle: 'Took home the studio crown',
        icon: 'crown',
        playerId: champ.id,
        playerName: champ.name,
        playerColor: champ.avatarColor,
        metric: `${champ.score.toLocaleString()} PTS`
      });
    }

    const picasso = [...this.players].sort(
      (a, b) => b.stats.artistPointsEarned - a.stats.artistPointsEarned
    )[0];
    if (picasso && picasso.stats.artistPointsEarned > 0) {
      list.push({
        id: 'picasso',
        title: 'Studio Picasso',
        subtitle: 'Most artist bonus points earned',
        icon: 'palette',
        playerId: picasso.id,
        playerName: picasso.name,
        playerColor: picasso.avatarColor,
        metric: `+${picasso.stats.artistPointsEarned} ART`
      });
    }

    const wiki = [...this.players].sort((a, b) => b.stats.triviaCorrect - a.stats.triviaCorrect)[0];
    if (wiki && wiki.stats.triviaCorrect > 0) {
      list.push({
        id: 'wiki',
        title: 'Human Wikipedia',
        subtitle: 'Trivia sniper across categories',
        icon: 'brain',
        playerId: wiki.id,
        playerName: wiki.name,
        playerColor: wiki.avatarColor,
        metric: `${wiki.stats.triviaCorrect} RIGHT`
      });
    }

    const lightning = [...this.players]
      .filter((p) => p.stats.bestReflexMs !== null)
      .sort((a, b) => (a.stats.bestReflexMs ?? 9999) - (b.stats.bestReflexMs ?? 9999))[0];
    if (lightning && lightning.stats.bestReflexMs !== null) {
      list.push({
        id: 'lightning',
        title: 'Lightning Reflexes',
        subtitle: 'Fastest green-light trigger',
        icon: 'zap',
        playerId: lightning.id,
        playerName: lightning.name,
        playerColor: lightning.avatarColor,
        metric: `${lightning.stats.bestReflexMs} ms`
      });
    }

    const hot = [...this.players].sort((a, b) => b.stats.bestStreak - a.stats.bestStreak)[0];
    if (hot && hot.stats.bestStreak >= 2) {
      list.push({
        id: 'streak',
        title: 'Unstoppable Streak',
        subtitle: 'Kept the flame burning longest',
        icon: 'flame',
        playerId: hot.id,
        playerName: hot.name,
        playerColor: hot.avatarColor,
        metric: `${hot.stats.bestStreak}× COMBO`
      });
    }

    const mindReader = [...this.players].sort(
      (a, b) => b.stats.correctGuesses - a.stats.correctGuesses
    )[0];
    if (mindReader && mindReader.stats.correctGuesses > 0) {
      list.push({
        id: 'mind-reader',
        title: 'Mind Reader',
        subtitle: 'Decoded sketches in record time',
        icon: 'eye',
        playerId: mindReader.id,
        playerName: mindReader.name,
        playerColor: mindReader.avatarColor,
        metric: `${mindReader.stats.correctGuesses} SOLVED`
      });
    }

    this.awards = list.slice(0, 6);
  }

  getSnapshot(): ShowStateSnapshot {
    this.seq += 1;
    const sortedPlayers = [...this.players].sort((a, b) => a.rank - b.rank);
    return {
      seq: this.seq,
      matchId: this.matchId,
      mode: this.mode,
      totalRounds: this.totalRounds,
      roundNumber: this.roundNumber,
      roundType: this.roundType,
      phase: this.phase,
      phaseDurationMs: this.phaseDurationMs,
      phaseRemainingMs: Math.max(0, this.phaseDurationMs - this.phaseElapsedMs),
      sketchSeconds: this.sketchSeconds,
      customWords: this.customWords,
      bannerText: this.bannerText,
      players: sortedPlayers.map((p) => ({ ...p, stats: { ...p.stats } })),
      sketch: this.sketchState ? { ...this.sketchState, choices: [...this.sketchState.choices] } : null,
      trivia: this.triviaState
        ? {
            ...this.triviaState,
            options: [...this.triviaState.options] as [string, string, string, string],
            optionCounts: [...this.triviaState.optionCounts] as [number, number, number, number]
          }
        : null,
      reflex: this.reflexState
        ? {
            ...this.reflexState,
            simonSequence: [...this.reflexState.simonSequence],
            mathOptions: this.reflexState.mathOptions
              ? ([...this.reflexState.mathOptions] as [number, number, number, number])
              : null
          }
        : null,
      feed: this.feed.slice(-24),
      awards: [...this.awards],
      canvasVersion: this.canvasVersion,
      opsCount: this.canvasOps.length,
      hostSkipLocked: this.hostSkipLocked
    };
  }

  private emitSnapshot(): void {
    this.emitter.broadcast({ v: 1, t: 'h:snap', state: this.getSnapshot() });
  }

  private emitSfx(cue: SfxCue): void {
    this.emitter.broadcast({ v: 1, t: 'h:sfx', cue });
  }
}
