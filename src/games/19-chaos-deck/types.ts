export type SuitColor = 'crimson' | 'cyan' | 'amber' | 'emerald';
export type CardColor = SuitColor | 'wild';

export type CardValue =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'skip'
  | 'reverse'
  | 'draw2'
  | 'wild'
  | 'wild4';

export interface Card {
  id: string;
  color: CardColor;
  value: CardValue;
}

export type ChaosMode = 'Stacking Chaos' | 'Classic Turbo' | '7-0 Swap';

export interface ChaosSettings {
  mode: ChaosMode;
  startCards: number;
  stackDraw: boolean;
  turnTimerSec: number;
  sevenZeroSwap: boolean;
}

export interface SeatedPlayer {
  id: string;
  name: string;
  avatarColor: string;
  avatarBadge: string;
  isBot: boolean;
  isHost: boolean;
  cardCount: number;
  calledChaos: boolean;
  chaosVulnerable: boolean;
  wins: number;
  totalPoints: number;
  lastRoundPoints: number;
}

export interface FeedEvent {
  id: string;
  text: string;
  accent?: SuitColor | 'wild' | 'danger' | 'neutral';
  timestamp: number;
}

export type PendingChoice =
  | {
      type: 'choose-color';
      playerId: string;
      cardId: string;
      isWild4: boolean;
      remainingSec: number;
    }
  | {
      type: 'choose-swap';
      playerId: string;
      remainingSec: number;
    };

export interface RoundResult {
  winnerId: string;
  winnerName: string;
  winnerColor: string;
  roundNumber: number;
  pointsAwarded: number;
  standings: Array<{
    playerId: string;
    name: string;
    avatarColor: string;
    avatarBadge: string;
    isBot: boolean;
    cardsLeft: number;
    handPenalty: number;
    wins: number;
    totalPoints: number;
  }>;
}

export interface BannerAlert {
  id: string;
  title: string;
  subtitle?: string;
  tone: SuitColor | 'wild' | 'danger';
}

export interface ChaosGameState {
  phase: 'playing' | 'finished';
  roundNumber: number;
  settings: ChaosSettings;
  players: SeatedPlayer[];
  hands: Record<string, Card[]>;
  discardPile: Card[]; // last 4 cards kept for visual stack (last element = top)
  drawPileCount: number;
  activeColor: SuitColor;
  currentTurnIndex: number;
  direction: 1 | -1;
  pendingDraw: number;
  pendingDrawType: 'draw2' | 'wild4' | null;
  turnRemainingSec: number;
  turnDurationSec: number;
  drawnPlayableCardId: string | null; // if active player just drew a playable card
  pendingChoice: PendingChoice | null;
  banner: BannerAlert | null;
  feed: FeedEvent[];
  result: RoundResult | null;
  seq: number;
}

export type SfxName =
  | 'card-play'
  | 'card-draw'
  | 'reverse'
  | 'skip'
  | 'stack'
  | 'wild'
  | 'swap'
  | 'chaos'
  | 'catch'
  | 'turn'
  | 'win';

export type ChaosPacket =
  | { v: 1; g: '19-chaos-deck'; t: 'c:play'; cardId: string }
  | { v: 1; g: '19-chaos-deck'; t: 'c:draw' }
  | { v: 1; g: '19-chaos-deck'; t: 'c:pass' }
  | { v: 1; g: '19-chaos-deck'; t: 'c:choose-color'; color: SuitColor }
  | { v: 1; g: '19-chaos-deck'; t: 'c:choose-swap'; targetId: string }
  | { v: 1; g: '19-chaos-deck'; t: 'c:chaos' }
  | { v: 1; g: '19-chaos-deck'; t: 'c:catch'; targetId: string }
  | { v: 1; g: '19-chaos-deck'; t: 'c:rematch' }
  | { v: 1; g: '19-chaos-deck'; t: 'c:sync-req' }
  | { v: 1; g: '19-chaos-deck'; t: 'h:state'; state: ChaosGameState; sfx?: SfxName; sfxMeta?: number };

export const SUIT_META: Record<
  SuitColor,
  { label: string; hex: string; glow: string; dark: string; short: string }
> = {
  crimson: {
    label: 'Crimson',
    hex: '#F43F5E',
    glow: 'rgba(244, 63, 94, 0.45)',
    dark: '#4C0519',
    short: 'CRIM'
  },
  cyan: {
    label: 'Cyan',
    hex: '#06B6D4',
    glow: 'rgba(6, 182, 212, 0.45)',
    dark: '#083344',
    short: 'CYAN'
  },
  amber: {
    label: 'Amber',
    hex: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.45)',
    dark: '#451A03',
    short: 'AMBR'
  },
  emerald: {
    label: 'Emerald',
    hex: '#10B981',
    glow: 'rgba(16, 185, 129, 0.45)',
    dark: '#022C22',
    short: 'EMRL'
  }
};

export const SUIT_LIST: readonly SuitColor[] = ['crimson', 'cyan', 'amber', 'emerald'];
