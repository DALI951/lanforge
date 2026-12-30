import type { WeaponDef, WeaponId } from './types';

export const WEAPON_LIST: WeaponDef[] = [
  {
    id: 'bazooka',
    name: 'Bazooka',
    shortName: 'Bazooka',
    hotkey: '1',
    category: 'ballistic',
    color: '#F59E0B',
    accent: '#FEF08A',
    startAmmo: -1,
    crateWeight: 0,
    crateGrant: 0,
    damage: 34,
    blastRadius: 46,
    knockback: 260,
    windFactor: 1.0,
    gravityFactor: 1.0,
    desc: 'Reliable wind-affected HE shell with unlimited ammo.'
  },
  {
    id: 'mortar',
    name: 'Heavy Mortar',
    shortName: 'Mortar',
    hotkey: '2',
    category: 'ballistic',
    color: '#FB923C',
    accent: '#FFEDD5',
    startAmmo: 6,
    crateWeight: 14,
    crateGrant: 3,
    damage: 48,
    blastRadius: 68,
    knockback: 340,
    windFactor: 0.65,
    gravityFactor: 1.24,
    desc: 'Massive crater-carving lobbed shell with heavy weight.'
  },
  {
    id: 'cluster',
    name: 'Cluster Bomb',
    shortName: 'Cluster',
    hotkey: '3',
    category: 'ballistic',
    color: '#F43F5E',
    accent: '#FECDD3',
    startAmmo: 4,
    crateWeight: 14,
    crateGrant: 2,
    damage: 22,
    blastRadius: 34,
    knockback: 210,
    windFactor: 0.85,
    gravityFactor: 1.02,
    desc: 'Splits at apex into 5 screaming bomblets blanketing slopes.'
  },
  {
    id: 'digger',
    name: 'Tunnel Digger',
    shortName: 'Digger',
    hotkey: '4',
    category: 'special',
    color: '#A78BFA',
    accent: '#EDE9FE',
    startAmmo: 4,
    crateWeight: 12,
    crateGrant: 2,
    damage: 38,
    blastRadius: 52,
    knockback: 270,
    windFactor: 0.25,
    gravityFactor: 0.88,
    desc: 'Burrows right through solid rock walls before detonating.'
  },
  {
    id: 'grenade',
    name: 'Bouncy Grenade',
    shortName: 'Grenade',
    hotkey: '5',
    category: 'ballistic',
    color: '#22C55E',
    accent: '#BBF7D0',
    startAmmo: 5,
    crateWeight: 12,
    crateGrant: 3,
    damage: 40,
    blastRadius: 54,
    knockback: 380,
    windFactor: 0.15,
    gravityFactor: 1.08,
    fuseSec: 3.0,
    bounces: 6,
    desc: '3-second timed fuse that bounces around cover with huge knockback.'
  },
  {
    id: 'airstrike',
    name: 'Air Strike',
    shortName: 'AirStrike',
    hotkey: '6',
    category: 'super',
    color: '#EF4444',
    accent: '#FCA5A5',
    startAmmo: 2,
    crateWeight: 10,
    crateGrant: 1,
    damage: 26,
    blastRadius: 42,
    knockback: 240,
    windFactor: 0.35,
    gravityFactor: 1.15,
    targeted: true,
    instant: true,
    desc: 'Click target X: jet screams across dropping 5 carpet bombs!'
  },
  {
    id: 'napalm',
    name: 'Napalm Rain',
    shortName: 'Napalm',
    hotkey: '7',
    category: 'special',
    color: '#F97316',
    accent: '#FDE047',
    startAmmo: 2,
    crateWeight: 10,
    crateGrant: 1,
    damage: 16,
    blastRadius: 26,
    knockback: 130,
    windFactor: 0.9,
    gravityFactor: 0.96,
    desc: 'Bursts into 8 sizzling flaming globules that roll down ridges.'
  },
  {
    id: 'homing',
    name: 'Homing Drone',
    shortName: 'Homing',
    hotkey: '8',
    category: 'super',
    color: '#38BDF8',
    accent: '#BAE6FD',
    startAmmo: 2,
    crateWeight: 11,
    crateGrant: 1,
    damage: 36,
    blastRadius: 48,
    knockback: 250,
    windFactor: 0.08,
    gravityFactor: 0.45,
    desc: 'Cruises skyward then steers aggressively into the nearest foe.'
  },
  {
    id: 'laser',
    name: 'Laser Beam',
    shortName: 'Laser',
    hotkey: '9',
    category: 'super',
    color: '#22D3EE',
    accent: '#CFFAFE',
    startAmmo: 2,
    crateWeight: 10,
    crateGrant: 1,
    damage: 42,
    blastRadius: 22,
    knockback: 310,
    windFactor: 0,
    gravityFactor: 0,
    instant: true,
    desc: 'Zero-wind piercing rail laser carving straight through mountains!'
  },
  {
    id: 'bunker_buster',
    name: 'Bunker Buster',
    shortName: 'Buster',
    category: 'special',
    color: '#EC4899',
    accent: '#FBCFE8',
    startAmmo: 2,
    crateWeight: 10,
    crateGrant: 1,
    damage: 50,
    blastRadius: 64,
    knockback: 320,
    windFactor: 0.1,
    gravityFactor: 1.45,
    desc: 'Dives straight down through bedrock to detonate beneath foes.'
  },
  {
    id: 'mirv',
    name: 'MIRV Mega',
    shortName: 'MIRV',
    category: 'super',
    color: '#E879F9',
    accent: '#FAE8FF',
    startAmmo: 1,
    crateWeight: 6,
    crateGrant: 1,
    damage: 28,
    blastRadius: 40,
    knockback: 250,
    windFactor: 0.7,
    gravityFactor: 1.0,
    desc: 'Splits at apex into 7 wide-spread screaming micro-warheads.'
  },
  {
    id: 'roller',
    name: 'Seismic Roller',
    shortName: 'Roller',
    category: 'ballistic',
    color: '#94A3B8',
    accent: '#E2E8F0',
    startAmmo: 3,
    crateWeight: 11,
    crateGrant: 2,
    damage: 44,
    blastRadius: 56,
    knockback: 360,
    windFactor: 0.12,
    gravityFactor: 1.18,
    fuseSec: 4.0,
    desc: 'Iron sphere that rolls downhill along craters right into tanks.'
  },
  {
    id: 'emp_frost',
    name: 'Cryo EMP',
    shortName: 'CryoEMP',
    category: 'special',
    color: '#60A5FA',
    accent: '#DBEAFE',
    startAmmo: 2,
    crateWeight: 10,
    crateGrant: 2,
    damage: 26,
    blastRadius: 66,
    knockback: 460,
    windFactor: 0.55,
    gravityFactor: 0.95,
    desc: 'Huge knockback wave that freezes enemy movement fuel!'
  },
  {
    id: 'earthquake',
    name: 'Earthquake',
    shortName: 'Quake',
    category: 'super',
    color: '#D97706',
    accent: '#FDE68A',
    startAmmo: 1,
    crateWeight: 7,
    crateGrant: 1,
    damage: 18,
    blastRadius: 48,
    knockback: 220,
    windFactor: 0,
    gravityFactor: 0,
    instant: true,
    desc: 'Violent seismic shock fractures terrain beneath every tank!'
  },
  {
    id: 'teleport',
    name: 'Teleport Beacon',
    shortName: 'Teleport',
    category: 'utility',
    color: '#2DD4BF',
    accent: '#CCFBF1',
    startAmmo: 2,
    crateWeight: 9,
    crateGrant: 1,
    damage: 0,
    blastRadius: 0,
    knockback: 0,
    windFactor: 0.35,
    gravityFactor: 1.0,
    desc: 'Launch a phase orb to blink instantly to its landing spot.'
  },
  {
    id: 'jetpack',
    name: 'Jetpack Hop',
    shortName: 'Jetpack',
    category: 'utility',
    color: '#FACC15',
    accent: '#FEF9C3',
    startAmmo: 3,
    crateWeight: 10,
    crateGrant: 2,
    damage: 0,
    blastRadius: 0,
    knockback: 0,
    windFactor: 0,
    gravityFactor: 0,
    instant: true,
    desc: 'Boost up and out of craters without ending your turn!'
  },
  {
    id: 'girder',
    name: 'Steel Girder',
    shortName: 'Girder',
    category: 'utility',
    color: '#64748B',
    accent: '#CBD5E1',
    startAmmo: 3,
    crateWeight: 9,
    crateGrant: 2,
    damage: 0,
    blastRadius: 0,
    knockback: 0,
    windFactor: 0,
    gravityFactor: 0,
    targeted: true,
    instant: true,
    desc: 'Build a real destructible steel bridge or roof shield at cursor!'
  },
  {
    id: 'nuke',
    name: 'Doomsday Nuke',
    shortName: 'NUKE',
    category: 'super',
    color: '#84CC16',
    accent: '#ECFCCB',
    startAmmo: 0, // Supply crate exclusive (or 1 in High-Wind Chaos!)
    crateWeight: 4,
    crateGrant: 1,
    damage: 78,
    blastRadius: 118,
    knockback: 540,
    windFactor: 0.5,
    gravityFactor: 1.12,
    desc: 'Crate-rare mega warhead carving a colossal smoking crater!'
  }
];

export const WEAPONS_BY_ID: Record<WeaponId, WeaponDef> = Object.fromEntries(
  WEAPON_LIST.map((w) => [w.id, w])
) as Record<WeaponId, WeaponDef>;

export function createStartingAmmo(chaosMode: boolean): Record<WeaponId, number> {
  const ammo = {} as Record<WeaponId, number>;
  for (const w of WEAPON_LIST) {
    if (w.startAmmo === -1) {
      ammo[w.id] = -1;
    } else if (chaosMode && w.id === 'nuke') {
      ammo[w.id] = 1;
    } else if (chaosMode && w.startAmmo > 0) {
      ammo[w.id] = w.startAmmo + 1;
    } else {
      ammo[w.id] = w.startAmmo;
    }
  }
  return ammo;
}

export function pickCrateWeapon(rng: () => number): WeaponId {
  const pool = WEAPON_LIST.filter((w) => w.crateWeight > 0);
  const total = pool.reduce((s, w) => s + w.crateWeight, 0);
  let roll = rng() * total;
  for (const w of pool) {
    roll -= w.crateWeight;
    if (roll <= 0) return w.id;
  }
  return 'cluster';
}
