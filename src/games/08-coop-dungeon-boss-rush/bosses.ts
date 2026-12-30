import type { BossDef, DifficultyId } from './types';

export const BOSS_LIST: BossDef[] = [
  {
    id: 'golem',
    chamber: 1,
    name: 'Obsidian Golem',
    title: 'MAGMA-BOUND WARDEN',
    baseHp: 2450,
    color: '#F59E0B',
    accent: '#FB923C',
    floorTint: 'rgba(245, 158, 11, 0.08)',
    radius: 56,
    speed: 92,
    phaseThresholds: [0.6, 0.3]
  },
  {
    id: 'hydra',
    chamber: 2,
    name: 'Prism Hydra',
    title: 'TRI-HEADED REFRACTOR',
    baseHp: 3150,
    color: '#E879F9',
    accent: '#22D3EE',
    floorTint: 'rgba(232, 121, 249, 0.08)',
    radius: 58,
    speed: 62,
    phaseThresholds: [0.58, 0.28]
  },
  {
    id: 'lich',
    chamber: 3,
    name: 'Vortex Lich',
    title: 'KEEPER OF THE HOLLOW SPIRAL',
    baseHp: 3550,
    color: '#A78BFA',
    accent: '#34D399',
    floorTint: 'rgba(167, 139, 250, 0.09)',
    radius: 44,
    speed: 85,
    phaseThresholds: [0.6, 0.28]
  },
  {
    id: 'drakes',
    chamber: 4,
    name: 'Twin Ember Drakes',
    title: 'IGNIS & CINDER',
    baseHp: 2150, // Per drake! (4300 total)
    color: '#FB923C',
    accent: '#FACC15',
    floorTint: 'rgba(251, 146, 60, 0.09)',
    radius: 40,
    speed: 132,
    phaseThresholds: [0.5],
    isTwin: true
  },
  {
    id: 'sovereign',
    chamber: 5,
    name: 'Astral Sovereign',
    title: 'ARCHITECT OF THE FINAL ECLIPSE',
    baseHp: 5300,
    color: '#FB7185',
    accent: '#FDE68A',
    floorTint: 'rgba(251, 113, 133, 0.11)',
    radius: 54,
    speed: 105,
    phaseThresholds: [0.66, 0.33]
  }
];

export function getDifficultyHpMult(diff: DifficultyId): number {
  if (diff === 'Heroic') return 1.45;
  if (diff === 'Mythic') return 1.95;
  return 1.0;
}

export function getDifficultyDmgMult(diff: DifficultyId): number {
  if (diff === 'Heroic') return 1.28;
  if (diff === 'Mythic') return 1.62;
  return 1.0;
}

export function getPlayerScaleMult(playerCount: number): number {
  // Exact blueprint scaling formula: 1 + (playerCount - 1) * 0.65
  return 1 + Math.max(0, playerCount - 1) * 0.65;
}

export function computeScaledBossHp(
  boss: BossDef,
  playerCount: number,
  diff: DifficultyId,
  ascension: number
): number {
  const playerScale = getPlayerScaleMult(playerCount);
  const diffMult = getDifficultyHpMult(diff);
  const ascMult = Math.pow(1.38, Math.max(0, ascension));
  return Math.round(boss.baseHp * playerScale * diffMult * ascMult);
}

export function computeScaledAddCount(baseCount: number, playerCount: number): number {
  return Math.min(10, Math.max(1, Math.round(baseCount * (1 + Math.max(0, playerCount - 1) * 0.35))));
}
