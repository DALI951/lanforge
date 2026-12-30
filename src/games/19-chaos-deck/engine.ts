import type { ActiveRoomState } from '@shared/types';
import {
  SUIT_LIST,
  SUIT_META,
  type BannerAlert,
  type Card,
  type CardValue,
  type ChaosGameState,
  type ChaosMode,
  type ChaosPacket,
  type ChaosSettings,
  type FeedEvent,
  type PendingChoice,
  type RoundResult,
  type SeatedPlayer,
  type SfxName,
  type SuitColor
} from './types';

const BOT_PROFILES = [
  { name: 'NOVA-BOT', color: '#A78BFA', badge: 'NV' },
  { name: 'PULSE-BOT', color: '#06B6D4', badge: 'PL' },
  { name: 'VEX-BOT', color: '#F43F5E', badge: 'VX' },
  { name: 'KAI-BOT', color: '#F59E0B', badge: 'KA' },
  { name: 'ECHO-BOT', color: '#10B981', badge: 'EC' }
];

const NUMBER_VALUES: readonly CardValue[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ACTION_VALUES: readonly CardValue[] = ['skip', 'reverse', 'draw2'];

let uidCounter = 1;
function nextId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}-${uidCounter}-${Math.floor(Math.random() * 10000)}`;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createDeck(copies = 1): Card[] {
  const cards: Card[] = [];
  for (let c = 0; c < copies; c++) {
    for (const suit of SUIT_LIST) {
      cards.push({ id: nextId('c'), color: suit, value: '0' });
      for (const val of NUMBER_VALUES.slice(1)) {
        cards.push({ id: nextId('c'), color: suit, value: val });
        cards.push({ id: nextId('c'), color: suit, value: val });
      }
      for (const act of ACTION_VALUES) {
        cards.push({ id: nextId('c'), color: suit, value: act });
        cards.push({ id: nextId('c'), color: suit, value: act });
      }
    }
    for (let w = 0; w < 4; w++) {
      cards.push({ id: nextId('c'), color: 'wild', value: 'wild' });
      cards.push({ id: nextId('c'), color: 'wild', value: 'wild4' });
    }
  }
  return shuffle(cards);
}

export function cardPointValue(card: Card): number {
  if (card.value === 'wild' || card.value === 'wild4') return 50;
  if (card.value === 'skip' || card.value === 'reverse' || card.value === 'draw2') return 20;
  return Number(card.value) || 0;
}

export function cardShortLabel(card: Card): string {
  switch (card.value) {
    case 'skip':
      return 'SKIP';
    case 'reverse':
      return 'REV';
    case 'draw2':
      return '+2';
    case 'wild':
      return 'WILD';
    case 'wild4':
      return 'WILD +4';
    default:
      return card.value;
  }
}

export function isCardPlayable(
  card: Card,
  topDiscard: Card | undefined,
  activeColor: SuitColor,
  pendingDraw: number,
  pendingDrawType: 'draw2' | 'wild4' | null,
  settings: ChaosSettings,
  drawnPlayableCardId: string | null
): boolean {
  if (drawnPlayableCardId && card.id !== drawnPlayableCardId) {
    return false;
  }

  if (pendingDraw > 0) {
    if (!settings.stackDraw) return false;
    if (pendingDrawType === 'draw2') {
      if (card.value === 'draw2') return true;
      // In Stacking Chaos mode, allow escalating a +2 chain with a Wild +4!
      if (settings.mode === 'Stacking Chaos' && card.value === 'wild4') return true;
      return false;
    }
    if (pendingDrawType === 'wild4') {
      return card.value === 'wild4';
    }
    return false;
  }

  if (card.color === 'wild') return true;
  if (card.color === activeColor) return true;
  if (topDiscard && card.value === topDiscard.value) return true;
  return false;
}

function parseSettings(room: ActiveRoomState): ChaosSettings {
  const rawMode = room.mode;
  const mode: ChaosMode =
    rawMode === 'Classic Turbo' || rawMode === '7-0 Swap' || rawMode === 'Stacking Chaos'
      ? rawMode
      : 'Stacking Chaos';

  const startCardsRaw = Number(room.settings?.startCards ?? 7);
  const startCards = Number.isFinite(startCardsRaw) ? Math.min(10, Math.max(5, Math.round(startCardsRaw))) : 7;

  const turnTimerRaw = Number(room.settings?.turnTimer ?? 15);
  const turnTimerSec = Number.isFinite(turnTimerRaw) ? Math.min(30, Math.max(8, Math.round(turnTimerRaw))) : 15;

  const stackSetting = room.settings?.stackDraw;
  const stackDraw = typeof stackSetting === 'boolean' ? stackSetting : mode !== 'Classic Turbo';
  const sevenZeroSwap = mode === '7-0 Swap';

  return {
    mode,
    startCards,
    stackDraw,
    turnTimerSec,
    sevenZeroSwap
  };
}

interface InternalPlayer extends SeatedPlayer {
  botChaosAt: number | null;
  originalName: string;
  originallyHuman: boolean;
  disconnected: boolean;
}

export class ChaosDeckEngine {
  private settings: ChaosSettings;
  private players: InternalPlayer[] = [];
  private hands: Record<string, Card[]> = {};
  private drawPile: Card[] = [];
  private fullDiscardPile: Card[] = [];
  private activeColor: SuitColor = 'crimson';
  private currentTurnIndex = 0;
  private direction: 1 | -1 = 1;
  private pendingDraw = 0;
  private pendingDrawType: 'draw2' | 'wild4' | null = null;
  private phase: 'playing' | 'finished' = 'playing';
  private roundNumber = 1;
  private turnDeadlineMs = 0;
  private lastBroadcastSec = -1;
  private drawnPlayableCardId: string | null = null;
  private pendingChoice: PendingChoice | null = null;
  private choiceDeadlineMs = 0;
  private banner: BannerAlert | null = null;
  private feed: FeedEvent[] = [];
  private result: RoundResult | null = null;
  private seq = 0;

  private botActionAtMs: number | null = null;
  private botCatchCooldownMs = 0;
  private onBroadcast: (pkt: ChaosPacket) => void;

  constructor(room: ActiveRoomState, onBroadcast: (pkt: ChaosPacket) => void) {
    this.onBroadcast = onBroadcast;
    this.settings = parseSettings(room);
    this.buildInitialPlayers(room);
    this.startRound(false);
  }

  private isAiControlled(p: InternalPlayer | undefined): boolean {
    return Boolean(p && (p.isBot || p.disconnected));
  }

  private displayName(p: InternalPlayer): string {
    return p.disconnected ? `${p.originalName} (AFK)` : p.originalName;
  }

  private buildInitialPlayers(room: ActiveRoomState): void {
    const seated: InternalPlayer[] = room.players.slice(0, 10).map((p) => {
      const disconnected = !p.isBot && Boolean(p.disconnected);
      return {
        id: p.id,
        name: disconnected ? `${p.name} (AFK)` : p.name,
        originalName: p.name,
        originallyHuman: !p.isBot,
        disconnected,
        avatarColor: p.avatarColor || '#A78BFA',
        avatarBadge: p.avatarBadge || p.name.slice(0, 2).toUpperCase(),
        isBot: p.isBot,
        isHost: p.isHost,
        cardCount: 0,
        calledChaos: false,
        chaosVulnerable: false,
        wins: 0,
        totalPoints: 0,
        lastRoundPoints: 0,
        botChaosAt: null
      };
    });

    // Auto-fill to 4 players with snappy AI bots if fewer than 4
    let botIdx = 0;
    while (seated.length < 4) {
      const prof = BOT_PROFILES[botIdx % BOT_PROFILES.length];
      botIdx += 1;
      seated.push({
        id: `cd-bot-${botIdx}`,
        name: prof.name,
        originalName: prof.name,
        originallyHuman: false,
        disconnected: false,
        avatarColor: prof.color,
        avatarBadge: prof.badge,
        isBot: true,
        isHost: false,
        cardCount: 0,
        calledChaos: false,
        chaosVulnerable: false,
        wins: 0,
        totalPoints: 0,
        lastRoundPoints: 0,
        botChaosAt: null
      });
    }

    this.players = seated;
  }

  public syncRoom(room: ActiveRoomState): void {
    this.settings = parseSettings(room);
    // Temporarily let AI cover disconnected humans without permanently hijacking their seat;
    // restore full human control & original name the instant they rejoin!
    const byId = new Map(room.players.map((rp) => [rp.id, rp]));
    let changed = false;
    for (const p of this.players) {
      if (!p.originallyHuman) continue;
      const rp = byId.get(p.id);
      const nowDisconnected = !rp || Boolean(rp.disconnected);
      if (rp && rp.name && rp.name !== p.originalName) {
        p.originalName = rp.name;
        p.name = this.displayName(p);
        changed = true;
      }
      if (p.disconnected !== nowDisconnected) {
        p.disconnected = nowDisconnected;
        p.name = this.displayName(p);
        if (!nowDisconnected) {
          p.botChaosAt = null;
        }
        changed = true;
      }
    }
    if (changed) {
      this.scheduleBotIfNeeded();
      this.broadcastState();
    }
  }

  public startRound(incrementRound = true): void {
    if (incrementRound) {
      this.roundNumber += 1;
    }

    const deckCopies = this.players.length > 6 ? 2 : 1;
    this.drawPile = createDeck(deckCopies);
    this.fullDiscardPile = [];
    this.hands = {};
    this.direction = 1;
    this.pendingDraw = 0;
    this.pendingDrawType = null;
    this.drawnPlayableCardId = null;
    this.pendingChoice = null;
    this.result = null;
    this.phase = 'playing';

    for (const p of this.players) {
      const hand = this.drawCardsRaw(this.settings.startCards);
      this.hands[p.id] = hand;
      p.cardCount = hand.length;
      p.calledChaos = false;
      p.chaosVulnerable = false;
      p.botChaosAt = null;
    }

    // Flip first card — ensure it is a clean numbered card
    let firstCard = this.drawPile.pop()!;
    let guard = 0;
    while ((firstCard.color === 'wild' || ACTION_VALUES.includes(firstCard.value)) && guard < 40) {
      this.drawPile.unshift(firstCard);
      firstCard = this.drawPile.pop()!;
      guard += 1;
    }
    this.fullDiscardPile.push(firstCard);
    this.activeColor = firstCard.color === 'wild' ? 'crimson' : firstCard.color;

    this.currentTurnIndex = (this.roundNumber - 1) % this.players.length;
    this.resetTurnTimer();
    this.pushFeed(
      `Round ${this.roundNumber} started — ${this.players[this.currentTurnIndex].name} leads!`,
      this.activeColor
    );
    this.setBanner(`ROUND ${this.roundNumber}`, `${this.settings.mode.toUpperCase()}`, this.activeColor);
    this.scheduleBotIfNeeded();
    this.broadcastState('card-play');
  }

  private drawCardsRaw(count: number): Card[] {
    const out: Card[] = [];
    for (let i = 0; i < count; i++) {
      if (this.drawPile.length === 0) {
        this.reshuffleDiscardIntoDraw();
      }
      if (this.drawPile.length === 0) {
        // Emergency extra deck if massive table hoards cards
        this.drawPile = createDeck(1);
      }
      const c = this.drawPile.pop();
      if (c) out.push(c);
    }
    return out;
  }

  private reshuffleDiscardIntoDraw(): void {
    if (this.fullDiscardPile.length <= 1) return;
    const top = this.fullDiscardPile[this.fullDiscardPile.length - 1];
    const rest = this.fullDiscardPile.slice(0, -1);
    this.fullDiscardPile = [top];
    this.drawPile = shuffle(rest);
    this.pushFeed('Discard pile reshuffled into deck!', 'neutral');
  }

  private setBanner(title: string, subtitle: string | undefined, tone: BannerAlert['tone']): void {
    this.banner = { id: nextId('bn'), title, subtitle, tone };
  }

  private pushFeed(text: string, accent: FeedEvent['accent'] = 'neutral'): void {
    this.feed = [{ id: nextId('ev'), text, accent, timestamp: Date.now() }, ...this.feed].slice(0, 14);
  }

  private resetTurnTimer(): void {
    this.turnDeadlineMs = Date.now() + this.settings.turnTimerSec * 1000;
    this.lastBroadcastSec = this.settings.turnTimerSec;
  }

  private getCurrentPlayer(): InternalPlayer {
    return this.players[this.currentTurnIndex];
  }

  private nextIndex(steps = 1): number {
    const n = this.players.length;
    return (((this.currentTurnIndex + this.direction * steps) % n) + n) % n;
  }

  private advanceTurn(steps = 1): void {
    this.drawnPlayableCardId = null;
    this.pendingChoice = null;
    this.currentTurnIndex = this.nextIndex(steps);
    this.resetTurnTimer();
    this.scheduleBotIfNeeded();
  }

  private scheduleBotIfNeeded(): void {
    if (this.phase !== 'playing') {
      this.botActionAtMs = null;
      return;
    }
    const actorId = this.pendingChoice ? this.pendingChoice.playerId : this.getCurrentPlayer()?.id;
    const actor = this.players.find((p) => p.id === actorId);
    if (this.isAiControlled(actor)) {
      // Natural 0.7s - 1.1s bot thinking cadence
      const delay = this.pendingChoice ? 550 + Math.random() * 250 : 700 + Math.random() * 400;
      this.botActionAtMs = Date.now() + delay;
    } else {
      this.botActionAtMs = null;
    }
  }

  private syncPlayerCardCounts(): void {
    for (const p of this.players) {
      const hand = this.hands[p.id] ?? [];
      p.cardCount = hand.length;
      if (hand.length !== 1) {
        p.calledChaos = false;
        p.chaosVulnerable = false;
        p.botChaosAt = null;
      }
    }
  }

  public getSnapshot(): ChaosGameState {
    const now = Date.now();
    const turnRemainingSec =
      this.phase === 'playing'
        ? Math.max(0, Math.ceil((this.turnDeadlineMs - now) / 1000))
        : 0;

    let pendingChoice: PendingChoice | null = null;
    if (this.pendingChoice) {
      const rem = Math.max(0, Math.ceil((this.choiceDeadlineMs - now) / 1000));
      if (this.pendingChoice.type === 'choose-color') {
        pendingChoice = { ...this.pendingChoice, remainingSec: rem };
      } else {
        pendingChoice = { ...this.pendingChoice, remainingSec: rem };
      }
    }

    const publicPlayers: SeatedPlayer[] = this.players.map((p) => ({
      id: p.id,
      name: this.displayName(p),
      avatarColor: p.avatarColor,
      avatarBadge: p.avatarBadge,
      isBot: p.isBot,
      isHost: p.isHost,
      cardCount: p.cardCount,
      calledChaos: p.calledChaos,
      chaosVulnerable: p.chaosVulnerable,
      wins: p.wins,
      totalPoints: p.totalPoints,
      lastRoundPoints: p.lastRoundPoints
    }));

    return {
      phase: this.phase,
      roundNumber: this.roundNumber,
      settings: { ...this.settings },
      players: publicPlayers,
      hands: this.hands,
      discardPile: this.fullDiscardPile.slice(-4),
      drawPileCount: this.drawPile.length,
      activeColor: this.activeColor,
      currentTurnIndex: this.currentTurnIndex,
      direction: this.direction,
      pendingDraw: this.pendingDraw,
      pendingDrawType: this.pendingDrawType,
      turnRemainingSec,
      turnDurationSec: this.settings.turnTimerSec,
      drawnPlayableCardId: this.drawnPlayableCardId,
      pendingChoice,
      banner: this.banner,
      feed: this.feed,
      result: this.result,
      seq: this.seq
    };
  }

  private broadcastState(sfx?: SfxName, sfxMeta?: number): void {
    this.seq += 1;
    const state = this.getSnapshot();
    this.lastBroadcastSec = state.turnRemainingSec;
    this.onBroadcast({
      v: 1,
      g: '19-chaos-deck',
      t: 'h:state',
      state,
      sfx,
      sfxMeta
    });
  }

  public handlePacket(senderId: string, pkt: ChaosPacket): void {
    // Always reply to c:sync-req in ANY phase (including 'finished' podium) so rejoining clients sync immediately
    if (pkt.t === 'c:sync-req') {
      this.broadcastState();
      return;
    }

    switch (pkt.t) {
      case 'c:play':
        this.playCard(senderId, pkt.cardId);
        break;
      case 'c:draw':
        this.drawAction(senderId);
        break;
      case 'c:pass':
        this.passAfterDraw(senderId);
        break;
      case 'c:choose-color':
        this.resolveColorChoice(senderId, pkt.color);
        break;
      case 'c:choose-swap':
        this.resolveSwapChoice(senderId, pkt.targetId);
        break;
      case 'c:chaos':
        this.callChaos(senderId);
        break;
      case 'c:catch':
        this.catchChaos(senderId, pkt.targetId);
        break;
      case 'c:rematch': {
        const sender = this.players.find((p) => p.id === senderId);
        if (this.phase === 'finished' && (sender?.isHost || this.players[0]?.id === senderId)) {
          this.startRound(true);
        }
        break;
      }
      default:
        break;
    }
  }

  public tick(): void {
    if (this.phase !== 'playing') return;
    const now = Date.now();

    // 1. Check bot / AFK-auto CHAOS callouts
    for (const p of this.players) {
      if (this.isAiControlled(p) && p.chaosVulnerable && p.botChaosAt && now >= p.botChaosAt) {
        p.botChaosAt = null;
        this.callChaos(p.id);
        return;
      }
    }

    // 2. Bots occasionally catch vulnerable humans after a fair delay
    if (now >= this.botCatchCooldownMs) {
      const vulnerableHuman = this.players.find((p) => !this.isAiControlled(p) && p.chaosVulnerable);
      if (vulnerableHuman) {
        const catcher = this.players.find((p) => p.isBot && p.id !== vulnerableHuman.id);
        if (catcher) {
          this.botCatchCooldownMs = now + 3500;
          if (Math.random() < 0.35) {
            this.catchChaos(catcher.id, vulnerableHuman.id);
            return;
          }
        }
      }
    }

    // 3. Pending choice timeout (Wild color or 7-Swap)
    if (this.pendingChoice && now >= this.choiceDeadlineMs) {
      const pc = this.pendingChoice;
      if (pc.type === 'choose-color') {
        this.resolveColorChoice(pc.playerId, this.pickBestSuitFor(pc.playerId));
      } else {
        this.resolveSwapChoice(pc.playerId, this.pickBestSwapTarget(pc.playerId));
      }
      return;
    }

    // 4. Bot turn action
    if (this.botActionAtMs !== null && now >= this.botActionAtMs) {
      this.botActionAtMs = null;
      this.executeBotMove();
      return;
    }

    // 5. Turn timeout (auto-draw / pass so AFK players never stall table)
    if (!this.pendingChoice && now >= this.turnDeadlineMs) {
      const current = this.getCurrentPlayer();
      if (this.drawnPlayableCardId) {
        this.pushFeed(`${current.name} timed out — turn passed.`, 'neutral');
        this.advanceTurn(1);
        this.broadcastState('card-draw');
      } else {
        this.drawAction(current.id, true);
      }
      return;
    }

    // 6. Pure 1Hz integer second tick broadcast (zero spam!)
    const curSec = Math.max(0, Math.ceil((this.turnDeadlineMs - now) / 1000));
    if (curSec !== this.lastBroadcastSec) {
      this.broadcastState();
    }
  }

  private playCard(playerId: string, cardId: string): void {
    if (this.phase !== 'playing' || this.pendingChoice) return;
    const current = this.getCurrentPlayer();
    if (!current || current.id !== playerId) return;

    const hand = this.hands[playerId];
    if (!hand) return;
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return;

    const card = hand[idx];
    const top = this.fullDiscardPile[this.fullDiscardPile.length - 1];
    if (
      !isCardPlayable(
        card,
        top,
        this.activeColor,
        this.pendingDraw,
        this.pendingDrawType,
        this.settings,
        this.drawnPlayableCardId
      )
    ) {
      return;
    }

    // Remove card from hand & place on discard pile
    hand.splice(idx, 1);
    this.fullDiscardPile.push(card);
    this.drawnPlayableCardId = null;

    // Clear any previously vulnerable players once a new play happens
    for (const p of this.players) {
      if (p.id !== playerId && p.chaosVulnerable) {
        p.chaosVulnerable = false;
      }
    }

    // Check CHAOS vulnerability when dropping to 1 card
    if (hand.length === 1) {
      if (!current.calledChaos) {
        current.chaosVulnerable = true;
        if (this.isAiControlled(current)) {
          // 80% chance bot calls CHAOS within 0.6s-1.4s; 20% forgets so players can CATCH!
          current.botChaosAt = Math.random() < 0.8 ? Date.now() + 650 + Math.random() * 750 : null;
        } else {
          this.botCatchCooldownMs = Date.now() + 2400;
        }
      }
    } else {
      current.calledChaos = false;
      current.chaosVulnerable = false;
      current.botChaosAt = null;
    }

    this.syncPlayerCardCounts();

    // Check instant win!
    if (hand.length === 0) {
      if (card.color !== 'wild') {
        this.activeColor = card.color;
      }
      this.finishRound(current);
      return;
    }

    // Update active color for non-wild cards
    if (card.color !== 'wild') {
      this.activeColor = card.color;
    }

    // Resolve card effects
    if (card.value === 'wild' || card.value === 'wild4') {
      if (card.value === 'wild4') {
        this.pendingDraw += 4;
        this.pendingDrawType = 'wild4';
      }
      this.pendingChoice = {
        type: 'choose-color',
        playerId,
        cardId: card.id,
        isWild4: card.value === 'wild4',
        remainingSec: 8
      };
      this.choiceDeadlineMs = Date.now() + 8000;
      this.pushFeed(
        `${current.name} played ${card.value === 'wild4' ? `WILD +4 (Stack: +${this.pendingDraw}!)` : 'WILD'}!`,
        'wild'
      );
      this.setBanner(
        card.value === 'wild4' ? `WILD +${this.pendingDraw}!` : 'WILD CARD!',
        `${current.name} is picking a suit...`,
        'wild'
      );
      this.scheduleBotIfNeeded();
      this.broadcastState(card.value === 'wild4' ? 'stack' : 'wild', this.pendingDraw);
      return;
    }

    if (card.value === 'draw2') {
      this.pendingDraw += 2;
      this.pendingDrawType = 'draw2';
      this.pushFeed(`${current.name} stacked +2 → Threat: +${this.pendingDraw}!`, card.color);
      this.setBanner(`+${this.pendingDraw} STACK!`, `Next player must stack or draw ${this.pendingDraw}`, 'danger');
      this.advanceTurn(1);
      this.broadcastState('stack', this.pendingDraw);
      return;
    }

    if (card.value === 'skip') {
      const skipped = this.players[this.nextIndex(1)];
      this.pushFeed(`${current.name} skipped ${skipped.name}!`, card.color);
      this.setBanner('SKIPPED!', `${skipped.name} loses their turn`, card.color);
      this.advanceTurn(2);
      this.broadcastState('skip');
      return;
    }

    if (card.value === 'reverse') {
      this.direction = this.direction === 1 ? -1 : 1;
      if (this.players.length === 2) {
        this.pushFeed(`${current.name} reversed — acts as SKIP in 2P!`, card.color);
        this.setBanner('REVERSE SKIP!', `${current.name} goes again!`, card.color);
        this.advanceTurn(2);
      } else {
        const dirLabel = this.direction === 1 ? 'CLOCKWISE ↻' : 'COUNTER-CLOCKWISE ↺';
        this.pushFeed(`${current.name} reversed direction (${dirLabel})!`, card.color);
        this.setBanner('REVERSE!', dirLabel, card.color);
        this.advanceTurn(1);
      }
      this.broadcastState('reverse');
      return;
    }

    // 7-0 Swap House Rule
    if (this.settings.sevenZeroSwap && card.value === '7') {
      this.pendingChoice = {
        type: 'choose-swap',
        playerId,
        remainingSec: 8
      };
      this.choiceDeadlineMs = Date.now() + 8000;
      this.pushFeed(`${current.name} played 7 — picking a hand to SWAP!`, card.color);
      this.setBanner('7 — HAND SWAP!', `${current.name} is choosing a target...`, card.color);
      this.scheduleBotIfNeeded();
      this.broadcastState('swap');
      return;
    }

    if (this.settings.sevenZeroSwap && card.value === '0') {
      this.rotateAllHands();
      this.pushFeed(`${current.name} played 0 — ALL HANDS ROTATED!`, card.color);
      this.setBanner('0 — TABLE ROTATION!', 'Every hand shifted in play direction!', card.color);
      this.advanceTurn(1);
      this.broadcastState('swap');
      return;
    }

    // Standard number card
    const playedSuit: SuitColor = card.color === 'wild' ? this.activeColor : card.color;
    this.pushFeed(`${current.name} played ${SUIT_META[playedSuit].label} ${card.value}`, playedSuit);
    this.banner = null;
    this.advanceTurn(1);
    this.broadcastState('card-play');
  }

  private resolveColorChoice(playerId: string, color: SuitColor): void {
    if (!this.pendingChoice || this.pendingChoice.type !== 'choose-color') return;
    if (this.pendingChoice.playerId !== playerId) return;
    if (!SUIT_LIST.includes(color)) return;

    const actor = this.players.find((p) => p.id === playerId);
    const wasWild4 = this.pendingChoice.isWild4;
    this.activeColor = color;
    this.pendingChoice = null;

    this.pushFeed(
      `${actor?.name ?? 'Player'} set suit to ${SUIT_META[color].label.toUpperCase()}!`,
      color
    );
    this.setBanner(
      wasWild4 ? `+${this.pendingDraw} • ${SUIT_META[color].label.toUpperCase()}` : `${SUIT_META[color].label.toUpperCase()}!`,
      wasWild4 ? `Stack a +4 or draw ${this.pendingDraw}!` : `Suit changed by ${actor?.name ?? 'Player'}`,
      color
    );
    this.advanceTurn(1);
    this.broadcastState('wild');
  }

  private resolveSwapChoice(playerId: string, targetId: string): void {
    if (!this.pendingChoice || this.pendingChoice.type !== 'choose-swap') return;
    if (this.pendingChoice.playerId !== playerId) return;
    if (targetId === playerId || !this.hands[targetId]) return;

    const actor = this.players.find((p) => p.id === playerId);
    const target = this.players.find((p) => p.id === targetId);
    if (!actor || !target) return;

    const tmp = this.hands[playerId];
    this.hands[playerId] = this.hands[targetId];
    this.hands[targetId] = tmp;

    actor.calledChaos = this.hands[playerId].length === 1;
    actor.chaosVulnerable = false;
    target.calledChaos = this.hands[targetId].length === 1;
    target.chaosVulnerable = false;
    this.syncPlayerCardCounts();

    this.pendingChoice = null;
    this.pushFeed(`${actor.name} SWAPPED hands with ${target.name}!`, this.activeColor);
    this.setBanner('HANDS SWAPPED!', `${actor.name} ⇄ ${target.name}`, this.activeColor);
    this.advanceTurn(1);
    this.broadcastState('swap');
  }

  private rotateAllHands(): void {
    const n = this.players.length;
    if (n < 2) return;
    const oldHands = this.players.map((p) => this.hands[p.id]);
    for (let i = 0; i < n; i++) {
      const fromIdx = (((i - this.direction) % n) + n) % n;
      this.hands[this.players[i].id] = oldHands[fromIdx];
      this.players[i].calledChaos = this.hands[this.players[i].id].length === 1;
      this.players[i].chaosVulnerable = false;
    }
    this.syncPlayerCardCounts();
  }

  private drawAction(playerId: string, isTimeout = false): void {
    if (this.phase !== 'playing' || this.pendingChoice) return;
    const current = this.getCurrentPlayer();
    if (!current || current.id !== playerId) return;

    // If they already drew a playable card and click draw again, treat as pass
    if (this.drawnPlayableCardId) {
      this.passAfterDraw(playerId);
      return;
    }

    if (this.pendingDraw > 0) {
      const count = this.pendingDraw;
      const drawn = this.drawCardsRaw(count);
      this.hands[playerId].push(...drawn);
      this.pendingDraw = 0;
      this.pendingDrawType = null;
      this.syncPlayerCardCounts();
      this.pushFeed(
        `${current.name} ${isTimeout ? 'timed out & ' : ''}drew +${count} cards!`,
        'danger'
      );
      this.setBanner(`+${count} DRAWN!`, `${current.name} absorbed the stack`, 'danger');
      this.advanceTurn(1);
      this.broadcastState('card-draw');
      return;
    }

    // Normal 1-card draw
    const [drawnCard] = this.drawCardsRaw(1);
    if (drawnCard) {
      this.hands[playerId].push(drawnCard);
    }
    this.syncPlayerCardCounts();

    const top = this.fullDiscardPile[this.fullDiscardPile.length - 1];
    const canPlayDrawn =
      !isTimeout &&
      !!drawnCard &&
      isCardPlayable(drawnCard, top, this.activeColor, 0, null, this.settings, null);

    if (canPlayDrawn && !this.isAiControlled(current)) {
      // Let human immediately play the drawn card or pass!
      this.drawnPlayableCardId = drawnCard.id;
      this.turnDeadlineMs = Date.now() + Math.min(10, this.settings.turnTimerSec) * 1000;
      this.pushFeed(`${current.name} drew a playable card!`, this.activeColor);
      this.broadcastState('card-draw');
      return;
    }

    if (canPlayDrawn && this.isAiControlled(current)) {
      // Bot or AFK-auto plays the drawn card right away!
      this.playCard(playerId, drawnCard.id);
      return;
    }

    this.pushFeed(
      `${current.name} ${isTimeout ? 'timed out & ' : ''}drew 1 card.`,
      'neutral'
    );
    this.banner = null;
    this.advanceTurn(1);
    this.broadcastState('card-draw');
  }

  private passAfterDraw(playerId: string): void {
    if (this.phase !== 'playing' || this.pendingChoice) return;
    const current = this.getCurrentPlayer();
    if (!current || current.id !== playerId || !this.drawnPlayableCardId) return;

    this.pushFeed(`${current.name} kept the drawn card and passed.`, 'neutral');
    this.advanceTurn(1);
    this.broadcastState('card-draw');
  }

  private callChaos(playerId: string): void {
    if (this.phase !== 'playing') return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;
    const count = this.hands[playerId]?.length ?? 0;
    const isMyTurnWithTwo = this.getCurrentPlayer().id === playerId && count === 2;

    if ((count === 1 || isMyTurnWithTwo) && !player.calledChaos) {
      player.calledChaos = true;
      player.chaosVulnerable = false;
      player.botChaosAt = null;
      this.pushFeed(`${player.name} shouted CHAOS!`, 'wild');
      this.setBanner('CHAOS!', `${player.name} is down to the wire!`, 'wild');
      this.broadcastState('chaos');
    }
  }

  private catchChaos(catcherId: string, targetId: string): void {
    if (this.phase !== 'playing') return;
    if (catcherId === targetId) return;
    const catcher = this.players.find((p) => p.id === catcherId);
    const target = this.players.find((p) => p.id === targetId);
    if (!catcher || !target || !target.chaosVulnerable) return;

    target.chaosVulnerable = false;
    target.calledChaos = false;
    target.botChaosAt = null;
    const penalty = this.drawCardsRaw(2);
    this.hands[targetId].push(...penalty);
    this.syncPlayerCardCounts();

    this.pushFeed(`${catcher.name} CAUGHT ${target.name}! +2 penalty cards!`, 'danger');
    this.setBanner('CAUGHT! +2', `${catcher.name} busted ${target.name}!`, 'danger');
    this.broadcastState('catch');
  }

  private finishRound(winner: InternalPlayer): void {
    this.phase = 'finished';
    this.pendingChoice = null;
    this.drawnPlayableCardId = null;
    this.botActionAtMs = null;

    let pointsAwarded = 0;
    const standings = this.players.map((p) => {
      const hand = this.hands[p.id] ?? [];
      const handPenalty = hand.reduce((sum, c) => sum + cardPointValue(c), 0);
      if (p.id !== winner.id) {
        pointsAwarded += handPenalty;
      }
      return {
        playerId: p.id,
        name: this.displayName(p),
        avatarColor: p.avatarColor,
        avatarBadge: p.avatarBadge,
        isBot: p.isBot,
        cardsLeft: hand.length,
        handPenalty,
        wins: p.id === winner.id ? p.wins + 1 : p.wins,
        totalPoints: p.id === winner.id ? p.totalPoints + pointsAwarded : p.totalPoints
      };
    });

    winner.wins += 1;
    winner.totalPoints += pointsAwarded;
    winner.lastRoundPoints = pointsAwarded;

    // Update winner totalPoints accurately in standings
    for (const s of standings) {
      if (s.playerId === winner.id) {
        s.totalPoints = winner.totalPoints;
        s.wins = winner.wins;
      }
    }

    standings.sort((a, b) => a.cardsLeft - b.cardsLeft || a.handPenalty - b.handPenalty);

    this.result = {
      winnerId: winner.id,
      winnerName: winner.name,
      winnerColor: winner.avatarColor,
      roundNumber: this.roundNumber,
      pointsAwarded,
      standings
    };

    this.pushFeed(`${winner.name} WON Round ${this.roundNumber} (+${pointsAwarded} pts)!`, 'wild');
    this.setBanner(`${winner.name} WINS!`, `+${pointsAwarded} points`, 'wild');
    this.broadcastState('win');
  }

  private pickBestSuitFor(playerId: string): SuitColor {
    const hand = this.hands[playerId] ?? [];
    const counts: Record<SuitColor, number> = { crimson: 0, cyan: 0, amber: 0, emerald: 0 };
    for (const c of hand) {
      if (c.color !== 'wild') counts[c.color] += 1;
    }
    let best: SuitColor = SUIT_LIST[Math.floor(Math.random() * SUIT_LIST.length)];
    let max = -1;
    for (const suit of SUIT_LIST) {
      if (counts[suit] > max) {
        max = counts[suit];
        best = suit;
      }
    }
    return best;
  }

  private pickBestSwapTarget(playerId: string): string {
    let bestId = this.players.find((p) => p.id !== playerId)?.id ?? playerId;
    let minCards = 999;
    for (const p of this.players) {
      if (p.id === playerId) continue;
      if (p.cardCount < minCards) {
        minCards = p.cardCount;
        bestId = p.id;
      }
    }
    return bestId;
  }

  private executeBotMove(): void {
    if (this.phase !== 'playing') return;

    if (this.pendingChoice) {
      const pc = this.pendingChoice;
      const actor = this.players.find((p) => p.id === pc.playerId);
      if (!this.isAiControlled(actor)) return;
      if (pc.type === 'choose-color') {
        this.resolveColorChoice(pc.playerId, this.pickBestSuitFor(pc.playerId));
      } else {
        this.resolveSwapChoice(pc.playerId, this.pickBestSwapTarget(pc.playerId));
      }
      return;
    }

    const bot = this.getCurrentPlayer();
    if (!bot || !this.isAiControlled(bot)) return;

    const hand = this.hands[bot.id] ?? [];
    const top = this.fullDiscardPile[this.fullDiscardPile.length - 1];
    const playable = hand.filter((c) =>
      isCardPlayable(
        c,
        top,
        this.activeColor,
        this.pendingDraw,
        this.pendingDrawType,
        this.settings,
        this.drawnPlayableCardId
      )
    );

    if (playable.length === 0) {
      this.drawAction(bot.id);
      return;
    }

    const nextPlayer = this.players[this.nextIndex(1)];
    const nextIsDanger = nextPlayer && nextPlayer.cardCount <= 2;

    // Score each playable card for snappy, smart bot play
    playable.sort((a, b) => {
      const score = (c: Card): number => {
        if (this.pendingDraw > 0) {
          return c.value === 'draw2' ? 100 : 80;
        }
        if (nextIsDanger) {
          if (c.value === 'draw2') return 95;
          if (c.value === 'skip' || c.value === 'reverse') return 90;
          if (c.value === 'wild4') return 85;
        }
        // Save wilds for when needed unless down to last 2 cards
        if (c.color === 'wild') return hand.length <= 2 ? 75 : 15;
        if (c.value === 'draw2') return 65;
        if (c.value === 'skip' || c.value === 'reverse') return 60;
        if (this.settings.sevenZeroSwap && c.value === '7') {
          const minOther = Math.min(...this.players.filter((p) => p.id !== bot.id).map((p) => p.cardCount));
          return minOther < hand.length - 1 ? 88 : 20;
        }
        return 40 + (Number(c.value) || 0);
      };
      return score(b) - score(a);
    });

    this.playCard(bot.id, playable[0].id);
  }
}
