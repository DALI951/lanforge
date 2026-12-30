import type { LobbyPlayer } from '@shared/types';

export type Dir = 0 | 1 | 2 | 3; // 0: UP, 1: RIGHT, 2: DOWN, 3: LEFT

export const DIR_DX: readonly [number, number, number, number] = [0, 1, 0, -1];
export const DIR_DY: readonly [number, number, number, number] = [-1, 0, 1, 0];

export type GameModeId = 'Classic Grid' | 'Team Ribbons' | 'Endless Tail' | 'Hyper Speed';
export type SpeedTier = 'Normal' | 'Turbo' | 'Ludicrous';
export type MatchPhase = 'countdown' | 'playing' | 'round-over' | 'match-over';
export type SteeringMode = 'absolute' | 'relative';
export type DeathReason = 'wall' | 'trail' | 'self' | 'head-on';

export interface ResolvedSettings {
  mode: GameModeId;
  roundsToWin: number;
  speedTier: SpeedTier;
  phaseJumps: boolean;
  baseSpeed: number;
  boostMultiplier: number;
  slipBonus: number;
  slipRange: number;
  roundResetSec: number;
  deadRibbonSec: number;
  maxJumpCharges: number;
  initialJumpCharges: number;
  jumpDurationSec: number;
  jumpCooldownSec: number;
  energyRegenBase: number;
  energyRegenSlip: number;
  energyDrainBoost: number;
}

export interface RibbonVertex {
  vIdx: number;
  x: number;
  y: number;
  gap?: 1; // 1 means segment ending at this vertex is non-solid (phase jump arc)
}

export interface EnergyOrb {
  id: number;
  x: number;
  y: number;
  value: number;
  hue: number;
  pulsePhase: number;
}

export interface CycleState {
  idx: number;
  id: string;
  name: string;
  color: string;
  colorDim: string;
  avatarBadge: string;
  isBot: boolean;
  team: 'A' | 'B' | 'FFA';

  // Live kinematics
  x: number;
  y: number;
  dir: Dir;
  turnQueue: Dir[];
  nextCommitX: number;
  nextCommitY: number;
  alive: boolean;
  boosting: boolean;
  energy: number; // 0..100
  slipActive: boolean;
  slipWallX: number;
  slipWallY: number;
  slipTime: number;

  // Phase jump
  jumpTimer: number; // > 0 while airborne
  jumpCooldown: number;
  jumpsLeft: number;
  jumpExtended: boolean;
  jumpStartX: number;
  jumpStartY: number;
  jumpUsedCount: number;

  // Endless tail
  maxTail: number; // Infinity outside Endless Tail
  orbsCollected: number;
  orbProgressToJump: number;

  // Ribbon trail & death fade
  vertices: RibbonVertex[];
  nextVIdx: number;
  deadFadeTimer: number; // counts 1.2 -> 0 when eliminated

  // Scores & stats
  roundsWon: number;
  kills: number;
  deaths: number;
  matchScore: number; // rounds + orb tiebreaker / MVP
  lastKillerIdx: number;
  deathReason: DeathReason | null;

  // Visual / client interp extras
  spawnX: number;
  spawnY: number;
  spawnDir: Dir;
  lastTurnAt: number;
  killFlashTimer: number;
  landingPulse: number;
}

export interface FeedEvent {
  id: number;
  killerName?: string;
  killerColor?: string;
  victimName: string;
  victimColor: string;
  reason: DeathReason;
  createdAt: number;
}

export interface WorldEventPacket {
  k: 'die' | 'jump' | 'land' | 'orb' | 'turn' | 'round' | 'match' | 'slip';
  cIdx: number;
  x: number;
  y: number;
  otherIdx?: number;
  reason?: DeathReason;
  orbId?: number;
  winnerId?: string;
  winnerTeam?: 'A' | 'B' | null;
  winnerName?: string;
  winnerColor?: string;
  draw?: boolean;
}

export interface SimulationState {
  arenaW: number;
  arenaH: number;
  tick: number;
  roundNumber: number;
  roundElapsed: number;
  matchElapsed: number;
  phase: MatchPhase;
  phaseTimer: number;
  phaseDuration: number;
  settings: ResolvedSettings;
  cycles: CycleState[];
  orbs: EnergyOrb[];
  nextOrbId: number;
  teamScores: { A: number; B: number };
  lastRoundWinnerIdx: number | null;
  lastRoundWinnerTeam: 'A' | 'B' | null;
  lastRoundDraw: boolean;
  matchWinnerIdx: number | null;
  matchWinnerTeam: 'A' | 'B' | null;
  autoBotCount: number;
  pendingEvents: WorldEventPacket[];
}

export interface PlayerInputState {
  dir: Dir | null;
  dirSeq: number;
  boost: boolean;
  jumpSeq: number;
}

// Compact Client -> Host packet
export interface ClientInputPacket {
  dir: 'c2h';
  t: 'in';
  seq: number;
  d: Dir | null; // requested absolute direction
  dSeq: number;
  b: 0 | 1;
  jSeq: number;
}

export interface ClientSyncRequestPacket {
  dir: 'c2h';
  t: 'sync';
}

export type ClientPacket = ClientInputPacket | ClientSyncRequestPacket;

// Compact serialized cycle for delta packets:
// [idx, x, y, dir, alive, boosting, energy, jumpT, jumpCd, jumpsLeft, slip, slipWX, slipWY, kills, roundsWon, deadFadeT, tailHeadVIdx, tailStartX, tailStartY, maxTail, orbs, killFlash]
export type CompactCycleTuple = [
  number,
  number,
  number,
  Dir,
  0 | 1,
  0 | 1,
  number,
  number,
  number,
  number,
  0 | 1,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number
];

// Newly appended ribbon vertex: [cIdx, vIdx, x, y, gap]
export type DeltaVertexTuple = [number, number, number, number, 0 | 1];

export interface SerializedCycleMeta {
  idx: number;
  id: string;
  name: string;
  color: string;
  colorDim: string;
  avatarBadge: string;
  isBot: boolean;
  team: 'A' | 'B' | 'FFA';
  spawnX: number;
  spawnY: number;
  spawnDir: Dir;
  deaths: number;
  slipTime: number;
  jumpUsedCount: number;
  matchScore: number;
  verts: Array<[number, number, number, 0 | 1]>; // [vIdx, x, y, gap]
}

export interface HostSnapshotPacket {
  dir: 'h2c';
  t: 'snap';
  snapSeq: number;
  tick: number;
  arenaW: number;
  arenaH: number;
  roundNumber: number;
  roundElapsed: number;
  matchElapsed: number;
  phase: MatchPhase;
  phaseTimer: number;
  phaseDuration: number;
  settings: ResolvedSettings;
  teamScores: { A: number; B: number };
  lastRoundWinnerIdx: number | null;
  lastRoundWinnerTeam: 'A' | 'B' | null;
  lastRoundDraw: boolean;
  matchWinnerIdx: number | null;
  matchWinnerTeam: 'A' | 'B' | null;
  autoBotCount: number;
  cycles: CompactCycleTuple[];
  meta: SerializedCycleMeta[];
  orbs: Array<[number, number, number, number, number]>; // [id, x, y, val, hue]
}

export interface HostDeltaPacket {
  dir: 'h2c';
  t: 'delta';
  snapSeq: number;
  tick: number;
  roundNumber: number;
  roundElapsed: number;
  matchElapsed: number;
  phase: MatchPhase;
  phaseTimer: number;
  phaseDuration: number;
  teamScores: { A: number; B: number };
  lastRoundWinnerIdx: number | null;
  lastRoundWinnerTeam: 'A' | 'B' | null;
  lastRoundDraw: boolean;
  matchWinnerIdx: number | null;
  matchWinnerTeam: 'A' | 'B' | null;
  cycles: CompactCycleTuple[];
  nv: DeltaVertexTuple[];
  ev: WorldEventPacket[];
  orbs?: Array<[number, number, number, number, number]>;
}

export type HostPacket = HostSnapshotPacket | HostDeltaPacket;

export const NEON_PALETTE: ReadonlyArray<{ color: string; dim: string }> = [
  { color: '#22D3EE', dim: 'rgba(34, 211, 238, 0.34)' }, // Cyan
  { color: '#A78BFA', dim: 'rgba(167, 139, 250, 0.34)' }, // Violet
  { color: '#F43F5E', dim: 'rgba(244, 63, 94, 0.34)' }, // Rose
  { color: '#FACC15', dim: 'rgba(250, 204, 21, 0.34)' }, // Solar Gold
  { color: '#34D399', dim: 'rgba(52, 211, 153, 0.34)' }, // Emerald
  { color: '#FB923C', dim: 'rgba(251, 146, 60, 0.34)' }, // Amber Flare
  { color: '#F472B6', dim: 'rgba(244, 114, 182, 0.34)' }, // Synth Pink
  { color: '#38BDF8', dim: 'rgba(56, 189, 248, 0.34)' }, // Sky Plasma
  { color: '#C084FC', dim: 'rgba(192, 132, 252, 0.34)' }, // Orchid
  { color: '#4ADE80', dim: 'rgba(74, 222, 128, 0.34)' } // Acid Mint
];

export const TEAM_COLORS = {
  A: { color: '#22D3EE', dim: 'rgba(34, 211, 238, 0.28)', label: 'TEAM CYAN' },
  B: { color: '#FB7185', dim: 'rgba(251, 113, 133, 0.28)', label: 'TEAM CORAL' }
} as const;

export const AI_NAMES = [
  'TRON-AI',
  'SARK-BOT',
  'CLU-V2',
  'RINZLER',
  'BIT-09',
  'VECTOR',
  'GRID-X',
  'QUORRA',
  'FLUX-AI'
];

export function oppositeDir(d: Dir): Dir {
  return ((d + 2) & 3) as Dir;
}

export function turnLeft(d: Dir): Dir {
  return ((d + 3) & 3) as Dir;
}

export function turnRight(d: Dir): Dir {
  return ((d + 1) & 3) as Dir;
}

export function getArenaSize(playerCount: number): { arenaW: number; arenaH: number } {
  if (playerCount <= 4) return { arenaW: 80, arenaH: 50 };
  if (playerCount <= 6) return { arenaW: 104, arenaH: 65 };
  return { arenaW: 130, arenaH: 82 };
}

export function resolveSettings(
  modeRaw: string,
  rawSettings: Record<string, string | number | boolean>
): ResolvedSettings {
  const mode: GameModeId =
    modeRaw === 'Team Ribbons' || modeRaw === 'Endless Tail' || modeRaw === 'Hyper Speed'
      ? modeRaw
      : 'Classic Grid';

  const roundsToWin = Math.max(1, Math.min(15, Number(rawSettings.roundsToWin) || 5));
  const tierRaw = String(rawSettings.speedTier || 'Normal');
  const speedTier: SpeedTier =
    tierRaw === 'Turbo' || tierRaw === 'Ludicrous' ? tierRaw : 'Normal';
  const phaseJumps = rawSettings.phaseJumps !== false;

  const tierSpeed = speedTier === 'Ludicrous' ? 32 : speedTier === 'Turbo' ? 25.5 : 19.5;
  const isHyper = mode === 'Hyper Speed';
  const baseSpeed = isHyper ? tierSpeed * 1.32 : tierSpeed;

  return {
    mode,
    roundsToWin,
    speedTier,
    phaseJumps,
    baseSpeed,
    boostMultiplier: isHyper ? 1.56 : 1.62,
    slipBonus: isHyper ? 0.28 : 0.22,
    slipRange: isHyper ? 3.2 : 2.6,
    roundResetSec: isHyper ? 1.2 : 1.5,
    deadRibbonSec: 1.2,
    maxJumpCharges: 3,
    initialJumpCharges: phaseJumps ? 2 : 0,
    jumpDurationSec: 0.27,
    jumpCooldownSec: 0.55,
    energyRegenBase: isHyper ? 18 : 7.5,
    energyRegenSlip: isHyper ? 42 : 34,
    energyDrainBoost: isHyper ? 36 : 42
  };
}

export function buildPerimeterSpawns(
  count: number,
  arenaW: number,
  arenaH: number
): Array<{ x: number; y: number; dir: Dir }> {
  const insetX = Math.max(7, Math.round(arenaW * 0.11));
  const insetY = Math.max(7, Math.round(arenaH * 0.14));
  const innerW = arenaW - insetX * 2;
  const innerH = arenaH - insetY * 2;
  const cx = arenaW / 2;
  const cy = arenaH / 2;

  // Classic balanced 2-player facing duel
  if (count === 1) {
    return [{ x: insetX, y: Math.round(cy), dir: 1 }];
  }
  if (count === 2) {
    return [
      { x: insetX, y: Math.round(cy), dir: 1 },
      { x: arenaW - insetX, y: Math.round(cy), dir: 3 }
    ];
  }
  if (count === 4) {
    return [
      { x: insetX, y: insetY + 4, dir: 1 },
      { x: arenaW - insetX, y: arenaH - insetY - 4, dir: 3 },
      { x: arenaW - insetX, y: insetY + 4, dir: 2 },
      { x: insetX, y: arenaH - insetY - 4, dir: 0 }
    ];
  }

  // Distribute symmetrically along the perimeter rectangle facing inward
  const perim = 2 * (innerW + innerH);
  const spawns: Array<{ x: number; y: number; dir: Dir }> = [];
  for (let i = 0; i < count; i++) {
    const dist = ((i + 0.5) / count) * perim;
    let x = insetX;
    let y = insetY;
    let dir: Dir = 1;

    if (dist < innerW) {
      x = insetX + dist;
      y = insetY;
      dir = 2; // Top edge -> face down
    } else if (dist < innerW + innerH) {
      x = arenaW - insetX;
      y = insetY + (dist - innerW);
      dir = 3; // Right edge -> face left
    } else if (dist < 2 * innerW + innerH) {
      x = arenaW - insetX - (dist - innerW - innerH);
      y = arenaH - insetY;
      dir = 0; // Bottom edge -> face up
    } else {
      x = insetX;
      y = arenaH - insetY - (dist - 2 * innerW - innerH);
      dir = 1; // Left edge -> face right
    }

    // Snap strictly onto integer grid coords with small spacing safety
    const gx = Math.max(insetX, Math.min(arenaW - insetX, Math.round(x)));
    const gy = Math.max(insetY, Math.min(arenaH - insetY, Math.round(y)));
    // Slight inward bias sanity if corner
    if (gx === Math.round(cx) && gy === Math.round(cy)) {
      dir = 1;
    }
    spawns.push({ x: gx, y: gy, dir });
  }
  return spawns;
}

export function assignColorsAndTeams(
  players: LobbyPlayer[],
  mode: GameModeId
): Array<{ player: LobbyPlayer; color: string; colorDim: string; team: 'A' | 'B' | 'FFA' }> {
  if (mode === 'Team Ribbons') {
    const hasCustomA = players.some((p) => p.team === 'A');
    const hasCustomB = players.some((p) => p.team === 'B');
    const usePreset = hasCustomA && hasCustomB;
    return players.map((player, i) => {
      const team: 'A' | 'B' = usePreset
        ? player.team === 'B'
          ? 'B'
          : 'A'
        : i % 2 === 0
          ? 'A'
          : 'B';
      // Slight tint shift per teammate for readability while keeping team identity instant!
      const shadePaletteA = ['#22D3EE', '#38BDF8', '#06B6D4', '#67E8F9', '#0EA5E9'];
      const shadePaletteB = ['#FB7185', '#F43F5E', '#FB923C', '#F472B6', '#FBBF24'];
      const slot = Math.floor(i / 2) % 5;
      const color = team === 'A' ? shadePaletteA[slot] : shadePaletteB[slot];
      const colorDim = team === 'A' ? TEAM_COLORS.A.dim : TEAM_COLORS.B.dim;
      return { player, color, colorDim, team };
    });
  }

  return players.map((player, i) => {
    const p = NEON_PALETTE[i % NEON_PALETTE.length];
    return { player, color: p.color, colorDim: p.dim, team: 'FFA' };
  });
}

export function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clamp(n: number, min: number, max: number): number {
  return n < min ? min : n > max ? max : n;
}
