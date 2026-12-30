import type { SfxKey, WeaponId } from './types';

export interface WeaponDef {
  id: WeaponId;
  slot: number;
  name: string;
  shortName: string;
  cost: number;
  upgradeCost: number; // Mk II = upgradeCost, Mk III = upgradeCost * 1.6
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
    upgradeCost: 240,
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
    upgradeCost: 420,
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
    upgradeCost: 550,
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
    upgradeCost: 750,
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
    upgradeCost: 900,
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
    upgradeCost: 1100,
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
  return Math.round(base * (1 + (Math.max(1, level) - 1) * 0.36));
}

export function getWeaponMagSize(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].magSize;
  return Math.round(base * (1 + (Math.max(1, level) - 1) * 0.22));
}

export function getWeaponUpgradeCost(id: WeaponId, currentLevel: number): number {
  const base = WEAPON_DEFS[id].upgradeCost;
  return currentLevel <= 1 ? base : Math.round(base * 1.6);
}
