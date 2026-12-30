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
  pierce: number; // 0 = single target, >0 penetrates
  knockback: number;
  burnDps: number;
  aoeRadius: number;
  isBeam: boolean;
  color: string;
  sfx: SfxKey;
  desc: string;
}

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'shotgun', 'rifle', 'railgun', 'plasma'];

export const WEAPON_DEFS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: 'pistol',
    slot: 1,
    name: 'M9 Tactical',
    shortName: 'Pistol',
    cost: 0,
    upgradeCost: 250,
    ammoCost: 0,
    damage: 28,
    fireRate: 4.5,
    magSize: 12,
    maxReserve: -1, // infinite reserve
    reloadSec: 1.05,
    pellets: 1,
    spreadRad: 0.04,
    projSpeed: 980,
    pierce: 0,
    knockback: 45,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: false,
    color: '#FDE68A',
    sfx: 'pistol',
    desc: 'Reliable sidearm with infinite reserve ammo.'
  },
  shotgun: {
    id: 'shotgun',
    slot: 2,
    name: 'Pump Shotgun',
    shortName: 'Shotgun',
    cost: 350,
    upgradeCost: 420,
    ammoCost: 70,
    damage: 22,
    fireRate: 1.35,
    magSize: 8,
    maxReserve: 56,
    reloadSec: 1.65,
    pellets: 7,
    spreadRad: 0.28,
    projSpeed: 860,
    pierce: 0,
    knockback: 145,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: false,
    color: '#FDBA74',
    sfx: 'shotgun',
    desc: '7-pellet spread blast with heavy knockback.'
  },
  rifle: {
    id: 'rifle',
    slot: 3,
    name: 'Assault Rifle',
    shortName: 'AR-18',
    cost: 600,
    upgradeCost: 550,
    ammoCost: 90,
    damage: 29,
    fireRate: 9.2,
    magSize: 32,
    maxReserve: 224,
    reloadSec: 1.5,
    pellets: 1,
    spreadRad: 0.075,
    projSpeed: 1120,
    pierce: 0,
    knockback: 38,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: false,
    color: '#6EE7B7',
    sfx: 'rifle',
    desc: 'High-RPM automatic rifle for sustained horde DPS.'
  },
  railgun: {
    id: 'railgun',
    slot: 4,
    name: 'Rail Piercer',
    shortName: 'Railgun',
    cost: 950,
    upgradeCost: 750,
    ammoCost: 120,
    damage: 145,
    fireRate: 1.15,
    magSize: 6,
    maxReserve: 36,
    reloadSec: 1.9,
    pellets: 1,
    spreadRad: 0.005,
    projSpeed: 1800,
    pierce: 10,
    knockback: 110,
    burnDps: 0,
    aoeRadius: 0,
    isBeam: true,
    color: '#38BDF8',
    sfx: 'railgun',
    desc: 'Hyper-velocity beam that pierces entire lines of zombies.'
  },
  plasma: {
    id: 'plasma',
    slot: 5,
    name: 'Plasma Incinerator',
    shortName: 'Plasma',
    cost: 1200,
    upgradeCost: 900,
    ammoCost: 140,
    damage: 26,
    fireRate: 11.5,
    magSize: 60,
    maxReserve: 300,
    reloadSec: 2.0,
    pellets: 1,
    spreadRad: 0.16,
    projSpeed: 540,
    pierce: 2,
    knockback: 22,
    burnDps: 24,
    aoeRadius: 56,
    isBeam: false,
    color: '#FB7185',
    sfx: 'plasma',
    desc: 'Incendiary plasma stream with AoE splash and burn DoT.'
  }
};

export function getWeaponDamage(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].damage;
  return Math.round(base * (1 + (Math.max(1, level) - 1) * 0.35));
}

export function getWeaponMagSize(id: WeaponId, level: number): number {
  const base = WEAPON_DEFS[id].magSize;
  return Math.round(base * (1 + (Math.max(1, level) - 1) * 0.2));
}

export function getWeaponUpgradeCost(id: WeaponId, currentLevel: number): number {
  const base = WEAPON_DEFS[id].upgradeCost;
  return currentLevel <= 1 ? base : Math.round(base * 1.6);
}
