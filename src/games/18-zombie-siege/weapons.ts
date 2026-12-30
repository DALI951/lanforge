import { computeExponentialCost, MAX_UPGRADE_TIER, type SfxKey, type WeaponId } from './types';

export interface WeaponDef {
  id: WeaponId;
  slot: number;
  name: string;
  shortName: string;
  cost: number;
  upgradeCost: number; // Base cost for Mk 1 -> Mk 2; scales exponentially up to Mk 20!
  ammoCost: number;
  damage: number;
  fireRate: number; // shots per second
  magSize: number;
  maxReserve: number; // -1 for infinite
  reloadSec: number;
  pellets: number;
  spreadRad: number;
  projSpeed: number;
  pierce: number;
  knockback: number;
  burnDps: number;
  aoeRadius: number;
  isBeam: boolean;
  color: string;
  sfx: SfxKey;
  desc: string;
}

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'shotgun', 'rifle', 'railgun', 'plasma', 'minigun'];

export const WEAPON_DEFS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: 'pistol',
    slot: 1,
    name: 'M9 Tactical',
    shortName: 'Pistol',
    cost: 0,
    upgradeCost: 220,
    ammoCost: 0,
    damage: 30,
    fireRate: 4.8,
    magSize: 12,
    maxReserve: -1,
    reloadSec: 1.0,
    pellets: 1,
    spreadRad: 0.035,
    projSpeed: 1020,
    pierce: 0,
    knockback: 48,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: false,
    color: '#FDE68A',
    sfx: 'pistol',
    desc: 'Crisp sidearm with infinite reserve ammo.'
  },
  shotgun: {
    id: 'shotgun',
    slot: 2,
    name: 'Pump Shotgun',
    shortName: 'Shotgun',
    cost: 350,
    upgradeCost: 340,
    ammoCost: 70,
    damage: 24,
    fireRate: 1.4,
    magSize: 8,
    maxReserve: 64,
    reloadSec: 1.6,
    pellets: 7,
    spreadRad: 0.27,
    projSpeed: 880,
    pierce: 0,
    knockback: 155,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: false,
    color: '#FDBA74',
    sfx: 'shotgun',
    desc: '7-pellet spread blast with massive knockback.'
  },
  rifle: {
    id: 'rifle',
    slot: 3,
    name: 'Assault Rifle',
    shortName: 'AR-18',
    cost: 600,
    upgradeCost: 420,
    ammoCost: 90,
    damage: 31,
    fireRate: 9.5,
    magSize: 32,
    maxReserve: 256,
    reloadSec: 1.45,
    pellets: 1,
    spreadRad: 0.068,
    projSpeed: 1160,
    pierce: 0,
    knockback: 42,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: false,
    color: '#6EE7B7',
    sfx: 'rifle',
    desc: 'High-RPM automatic rifle for sustained perimeter defense.'
  },
  railgun: {
    id: 'railgun',
    slot: 4,
    name: 'Rail Piercer',
    shortName: 'Railgun',
    cost: 950,
    upgradeCost: 540,
    ammoCost: 120,
    damage: 160,
    fireRate: 1.2,
    magSize: 6,
    maxReserve: 42,
    reloadSec: 1.85,
    pellets: 1,
    spreadRad: 0.004,
    projSpeed: 1900,
    pierce: 12,
    knockback: 120,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: true,
    color: '#38BDF8',
    sfx: 'railgun',
    desc: 'Anti-material beam that slices straight through hordes & walls.'
  },
  plasma: {
    id: 'plasma',
    slot: 5,
    name: 'Plasma Incinerator',
    shortName: 'Plasma',
    cost: 1200,
    upgradeCost: 620,
    ammoCost: 140,
    damage: 28,
    fireRate: 11.5,
    magSize: 60,
    maxReserve: 360,
    reloadSec: 1.95,
    pellets: 1,
    spreadRad: 0.15,
    projSpeed: 570,
    pierce: 2,
    knockback: 24,
    burnDps: 28,
    aoeRadius: 60,
    isBeam: false,
    color: '#FB7185',
    sfx: 'plasma',
    desc: 'Incendiary plasma stream with AoE splash & burn DoT.'
  },
  minigun: {
    id: 'minigun',
    slot: 6,
    name: 'Vulcan Minigun',
    shortName: 'Vulcan',
    cost: 1550,
    upgradeCost: 720,
    ammoCost: 160,
    damage: 25,
    fireRate: 16.5,
    magSize: 120,
    maxReserve: 600,
    reloadSec: 2.35,
    pellets: 1,
    spreadRad: 0.13,
    projSpeed: 1220,
    pierce: 1,
    knockback: 54,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: false,
    color: '#F59E0B',
    sfx: 'minigun',
    desc: '16.5 RPS rotary shredder with piercing rounds & 120-drum mag.'
  }
};

export function getWeaponDamage(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].damage;
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, level));
  // Strong exponential power curve so high Mk tiers shred endless-wave Juggernauts
  return Math.round(base * Math.pow(1.26, lvl - 1));
}

export function getWeaponMagSize(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].magSize;
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, level));
  return Math.round(base * (1 + (lvl - 1) * 0.16));
}

export function getWeaponMaxReserve(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].maxReserve;
  if (base < 0) return -1;
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, level));
  return Math.round(base * (1 + (lvl - 1) * 0.15));
}

export function getWeaponFireRate(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].fireRate;
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, level));
  return base * (1 + Math.min(0.95, (lvl - 1) * 0.055));
}

export function getWeaponPierce(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].pierce;
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, level));
  return base + Math.floor((lvl - 1) / 3);
}

export function getWeaponPellets(id: WeaponId, level: number): number {
  const def = WEAPON_DEFS[id];
  if (def.pellets <= 1) return def.pellets;
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, level));
  return Math.min(13, def.pellets + Math.floor((lvl - 1) / 4));
}

export function getWeaponAoeRadius(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].aoeRadius;
  if (base <= 0) return 0;
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, level));
  return Math.round(base * (1 + Math.min(0.85, (lvl - 1) * 0.05)));
}

export function getWeaponUpgradeCost(id: WeaponId, currentLevel: number): number {
  const base = WEAPON_DEFS[id].upgradeCost;
  return computeExponentialCost(base, Math.max(0, currentLevel - 1));
}
