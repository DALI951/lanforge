import type { PlayerState, WeaponDef, WeaponId, WeaponSlot } from './types';

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  knife: {
    id: 'knife',
    name: 'Tactical Knife',
    shortName: 'KNIFE',
    slot: 3,
    price: 0,
    damage: 55,
    headMult: 2.0,
    armorPen: 0.85,
    fireRate: 2.1,
    automatic: true,
    magSize: 0,
    maxReserve: 0,
    reloadTime: 0,
    baseSpread: 0,
    moveSpread: 0,
    recoilKick: 0.01,
    recoilSpread: 0,
    moveSpeedMult: 1.09,
    range: 1.45,
    isMelee: true,
    killReward: 600,
    desc: 'Fastest sprint speed & silent melee strike.'
  },
  usp: {
    id: 'usp',
    name: 'USP .45 Tactical',
    shortName: 'USP',
    slot: 2,
    price: 0,
    damage: 32,
    headMult: 3.2,
    armorPen: 0.55,
    fireRate: 5.5,
    automatic: false,
    magSize: 12,
    maxReserve: 48,
    reloadTime: 1.6,
    baseSpread: 0.008,
    moveSpread: 0.018,
    recoilKick: 0.025,
    recoilSpread: 0.012,
    moveSpeedMult: 1.0,
    range: 34,
    killReward: 300,
    teamOnly: 'CT',
    desc: 'Accurate suppressed CT sidearm.'
  },
  glock: {
    id: 'glock',
    name: 'Glock-18',
    shortName: 'GLOCK',
    slot: 2,
    price: 0,
    damage: 26,
    headMult: 3.2,
    armorPen: 0.5,
    fireRate: 6.5,
    automatic: false,
    magSize: 20,
    maxReserve: 80,
    reloadTime: 1.55,
    baseSpread: 0.01,
    moveSpread: 0.015,
    recoilKick: 0.02,
    recoilSpread: 0.01,
    moveSpeedMult: 1.0,
    range: 32,
    killReward: 300,
    teamOnly: 'T',
    desc: 'High-capacity T sidearm with tight run-and-gun.'
  },
  deagle: {
    id: 'deagle',
    name: 'Desert Eagle .50',
    shortName: 'DEAGLE',
    slot: 2,
    price: 700,
    damage: 54,
    headMult: 2.6,
    armorPen: 0.9,
    fireRate: 2.7,
    automatic: false,
    magSize: 7,
    maxReserve: 35,
    reloadTime: 1.85,
    baseSpread: 0.007,
    moveSpread: 0.036,
    recoilKick: 0.062,
    recoilSpread: 0.026,
    moveSpeedMult: 0.98,
    range: 42,
    killReward: 300,
    desc: 'Hand cannon. Devastating 1-tap headshots.'
  },
  mp5: {
    id: 'mp5',
    name: 'MP5 Navy',
    shortName: 'MP5',
    slot: 1,
    price: 1500,
    damage: 24,
    headMult: 3.0,
    armorPen: 0.55,
    fireRate: 11.2,
    automatic: true,
    magSize: 30,
    maxReserve: 120,
    reloadTime: 2.0,
    baseSpread: 0.012,
    moveSpread: 0.016,
    recoilKick: 0.017,
    recoilSpread: 0.008,
    moveSpeedMult: 0.99,
    range: 32,
    killReward: 600,
    desc: 'Classic SMG. High mobility & $600 kill bonus.'
  },
  ak47: {
    id: 'ak47',
    name: 'AK-47',
    shortName: 'AK-47',
    slot: 1,
    price: 2700,
    damage: 36,
    headMult: 3.5,
    armorPen: 0.85,
    fireRate: 9.6,
    automatic: true,
    magSize: 30,
    maxReserve: 90,
    reloadTime: 2.15,
    baseSpread: 0.006,
    moveSpread: 0.044,
    recoilKick: 0.034,
    recoilSpread: 0.015,
    moveSpeedMult: 0.93,
    range: 48,
    killReward: 300,
    desc: 'Iconic rifle. 1-tap headshot through Kevlar.'
  },
  m4a1: {
    id: 'm4a1',
    name: 'M4A1 Carbine',
    shortName: 'M4A1',
    slot: 1,
    price: 3100,
    damage: 32,
    headMult: 3.0,
    armorPen: 0.78,
    fireRate: 10.6,
    automatic: true,
    magSize: 30,
    maxReserve: 90,
    reloadTime: 2.1,
    baseSpread: 0.005,
    moveSpread: 0.034,
    recoilKick: 0.025,
    recoilSpread: 0.011,
    moveSpeedMult: 0.95,
    range: 48,
    killReward: 300,
    desc: 'Precision rifle with tight controllable spray.'
  },
  awp: {
    id: 'awp',
    name: 'AWP Magnum',
    shortName: 'AWP',
    slot: 1,
    price: 4750,
    damage: 115,
    headMult: 3.0,
    armorPen: 0.97,
    fireRate: 0.68,
    automatic: false,
    magSize: 10,
    maxReserve: 30,
    reloadTime: 2.75,
    baseSpread: 0.001,
    moveSpread: 0.095,
    recoilKick: 0.09,
    recoilSpread: 0.04,
    moveSpeedMult: 0.87,
    range: 64,
    canScope: true,
    killReward: 150,
    desc: '1-shot chest/head sniper. Right-click to zoom.'
  },
  flash: {
    id: 'flash',
    name: 'Flashbang',
    shortName: 'FLASH',
    slot: 4,
    price: 200,
    damage: 0,
    headMult: 1,
    armorPen: 0,
    fireRate: 1.0,
    automatic: false,
    magSize: 1,
    maxReserve: 0,
    reloadTime: 0,
    baseSpread: 0,
    moveSpread: 0,
    recoilKick: 0,
    recoilSpread: 0,
    moveSpeedMult: 1.02,
    range: 12,
    isGrenade: true,
    killReward: 0,
    desc: 'Blinds enemies looking at the detonation.'
  },
  smoke: {
    id: 'smoke',
    name: 'Smoke Grenade',
    shortName: 'SMOKE',
    slot: 5,
    price: 300,
    damage: 0,
    headMult: 1,
    armorPen: 0,
    fireRate: 1.0,
    automatic: false,
    magSize: 1,
    maxReserve: 0,
    reloadTime: 0,
    baseSpread: 0,
    moveSpread: 0,
    recoilKick: 0,
    recoilSpread: 0,
    moveSpeedMult: 1.02,
    range: 12,
    isGrenade: true,
    killReward: 0,
    desc: 'Deploys thick vision-blocking smoke cloud.'
  },
  c4: {
    id: 'c4',
    name: 'C4 Explosive',
    shortName: 'C4',
    slot: 5,
    price: 0,
    damage: 0,
    headMult: 1,
    armorPen: 0,
    fireRate: 1,
    automatic: false,
    magSize: 0,
    maxReserve: 0,
    reloadTime: 0,
    baseSpread: 0,
    moveSpread: 0,
    recoilKick: 0,
    recoilSpread: 0,
    moveSpeedMult: 1.04,
    range: 0,
    isBomb: true,
    killReward: 0,
    desc: 'Hold E at Bombsite A or B to plant.'
  }
};

export interface BuyMenuEntry {
  id: WeaponId | 'kevlar';
  hotkey: string;
  label: string;
  category: 'Pistols' | 'Rifles & SMG' | 'Tactical';
  price: number;
  desc: string;
}

export const BUY_MENU_ITEMS: BuyMenuEntry[] = [
  { id: 'deagle', hotkey: '1', label: 'Desert Eagle', category: 'Pistols', price: 700, desc: '54 dmg • 1-tap headshot' },
  { id: 'mp5', hotkey: '2', label: 'MP5 Navy', category: 'Rifles & SMG', price: 1500, desc: 'Fast SMG • $600/kill' },
  { id: 'ak47', hotkey: '3', label: 'AK-47', category: 'Rifles & SMG', price: 2700, desc: '36 dmg • 1-tap headshot' },
  { id: 'm4a1', hotkey: '4', label: 'M4A1 Carbine', category: 'Rifles & SMG', price: 3100, desc: 'Tight spray • Fast ROF' },
  { id: 'awp', hotkey: '5', label: 'AWP Magnum', category: 'Rifles & SMG', price: 4750, desc: '1-shot kill • RMB Scope' },
  { id: 'kevlar', hotkey: '6', label: 'Kevlar Armor', category: 'Tactical', price: 650, desc: '100 Armor • -35% body dmg' },
  { id: 'flash', hotkey: '7', label: 'Flashbang', category: 'Tactical', price: 200, desc: 'Slot 4 • Blinds enemies' },
  { id: 'smoke', hotkey: '8', label: 'Smoke Grenade', category: 'Tactical', price: 300, desc: 'Slot 5 • Blocks sightlines' }
];

export function initWeaponAmmo(w: WeaponId): { mag: number; reserve: number } {
  const def = WEAPONS[w];
  return { mag: def.magSize, reserve: def.maxReserve };
}

export function getWeaponForSlot(p: PlayerState, slot: WeaponSlot): WeaponId | null {
  if (slot === 1) return p.primary;
  if (slot === 2) return p.secondary;
  if (slot === 3) return 'knife';
  if (slot === 4) return p.hasFlash ? 'flash' : null;
  if (slot === 5) {
    if (p.hasSmoke) return 'smoke';
    if (p.hasBomb) return 'c4';
    return null;
  }
  return null;
}

export function computeWeaponSpread(p: PlayerState, speed: number): number {
  const def = WEAPONS[p.activeWeapon];
  if (def.isMelee || def.isGrenade || def.isBomb) return 0;
  let spread = def.baseSpread + p.recoilBloom;
  // Unscoped AWP penalty
  if (def.id === 'awp' && p.scopeLevel === 0) {
    spread += 0.055;
  }
  if (speed > 0.25) {
    const moveFactor = Math.min(1.4, speed / 3.2);
    spread += def.moveSpread * (p.walking ? 0.35 : moveFactor);
  }
  if (p.z > 0.04) {
    spread += 0.07; // airborne inaccuracy
  } else if (p.crouch) {
    spread *= 0.62; // crouch bonus
  }
  return Math.min(0.18, spread);
}
