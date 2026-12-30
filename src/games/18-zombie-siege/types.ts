export const ARENA_W = 1600;
export const ARENA_H = 1000;

export const MAX_UPGRADE_TIER = 20;

// Default compound perimeter constants (1.0x Standard layout reference)
export const COMPOUND_LEFT = 400;
export const COMPOUND_RIGHT = 1200;
export const COMPOUND_TOP = 220;
export const COMPOUND_BOTTOM = 780;
export const WALL_THICK = 26;
export const GATE_HALF_SPAN = 92;

export type ModeId = 'Endless Waves' | '10-Wave Extraction' | 'Hardcore Night';
export type DifficultyId = 'Standard' | 'Frenzy' | 'Nightmare';
export type ArenaSizeId = 'Standard' | 'Large' | 'Massive';
export type TurretTargetMode = 'nearest' | 'strongest' | 'weakest';

export type WeaponId = 'pistol' | 'shotgun' | 'rifle' | 'railgun' | 'plasma' | 'minigun';
export type ZombieKind = 'walker' | 'runner' | 'spitter' | 'exploder' | 'charger' | 'juggernaut';
export type GateId = 'north' | 'south' | 'west' | 'east';
export type PickupKind = 'max_ammo' | 'double_cash' | 'insta_kill' | 'nuke' | 'medkit';

export type MatchPhase = 'wave_prep' | 'combat' | 'extraction' | 'victory' | 'defeat';

// Cosmetics types
export type SkinId = 'default' | 'specops' | 'ronin' | 'hazmat' | 'cryo' | 'molten' | 'phantom' | 'prestige';
export type HatId = 'visor' | 'nvg' | 'crown' | 'horns' | 'halo' | 'beret' | 'skull' | 'mohawk';
export type TracerId = 'standard' | 'neon' | 'molten' | 'gold' | 'toxic' | 'void' | 'crimson';
export type AuraId = 'none' | 'embers' | 'frost' | 'cyber' | 'void' | 'royal';

export interface PlayerCosmetics {
  skin: SkinId;
  hat: HatId;
  tracer: TracerId;
  aura: AuraId;
}

export const DEFAULT_COSMETICS: PlayerCosmetics = {
  skin: 'default',
  hat: 'visor',
  tracer: 'standard',
  aura: 'none'
};

export interface CosmeticOption<T extends string> {
  id: T;
  name: string;
  swatch: string;
  accent: string;
}

export const SKIN_OPTIONS: CosmeticOption<SkinId>[] = [
  { id: 'default', name: 'Squad Classic', swatch: '#34D399', accent: '#0F172A' },
  { id: 'specops', name: 'Carbon Spec-Ops', swatch: '#1E293B', accent: '#FF6B2B' },
  { id: 'ronin', name: 'Cyber Ronin', swatch: '#DC2626', accent: '#22D3EE' },
  { id: 'hazmat', name: 'Bio-Hazmat', swatch: '#EAB308', accent: '#1F2937' },
  { id: 'cryo', name: 'Cryo Commando', swatch: '#BAE6FD', accent: '#0284C7' },
  { id: 'molten', name: 'Molten Forge', swatch: '#292524', accent: '#F97316' },
  { id: 'phantom', name: 'Void Phantom', swatch: '#4C1D95', accent: '#E879F9' },
  { id: 'prestige', name: 'Omega Gold', swatch: '#F59E0B', accent: '#FEF08A' }
];

export const HAT_OPTIONS: CosmeticOption<HatId>[] = [
  { id: 'visor', name: 'Tactical Visor', swatch: '#0F172A', accent: '#38BDF8' },
  { id: 'nvg', name: 'Tri-Lens NVG', swatch: '#14532D', accent: '#4ADE80' },
  { id: 'crown', name: 'Gold Crown', swatch: '#F59E0B', accent: '#FEF08A' },
  { id: 'horns', name: 'Cyber Oni Horns', swatch: '#EF4444', accent: '#FCA5A5' },
  { id: 'halo', name: 'Plasma Halo', swatch: '#38BDF8', accent: '#E0F2FE' },
  { id: 'beret', name: 'Commander Beret', swatch: '#991B1B', accent: '#FACC15' },
  { id: 'skull', name: 'Reaper Mask', swatch: '#F8FAFC', accent: '#1E293B' },
  { id: 'mohawk', name: 'Neon Mohawk', swatch: '#EC4899', accent: '#22D3EE' }
];

export const TRACER_OPTIONS: CosmeticOption<TracerId>[] = [
  { id: 'standard', name: 'Factory Finish', swatch: '#94A3B8', accent: '#FDE68A' },
  { id: 'neon', name: 'Hyper Cyan', swatch: '#22D3EE', accent: '#CFFAFE' },
  { id: 'molten', name: 'Solar Ember', swatch: '#FF6B2B', accent: '#FDE047' },
  { id: 'gold', name: '24K Gold', swatch: '#FACC15', accent: '#FEF9C3' },
  { id: 'toxic', name: 'Venom Acid', swatch: '#84CC16', accent: '#ECFCCB' },
  { id: 'void', name: 'Astral Violet', swatch: '#C084FC', accent: '#F3E8FF' },
  { id: 'crimson', name: 'Blood Ruby', swatch: '#FB7185', accent: '#FFE4E6' }
];

export const AURA_OPTIONS: CosmeticOption<AuraId>[] = [
  { id: 'none', name: 'Stealth (Off)', swatch: '#334155', accent: '#64748B' },
  { id: 'embers', name: 'Forge Embers', swatch: '#FF6B2B', accent: '#FDE047' },
  { id: 'frost', name: 'Arctic Mist', swatch: '#38BDF8', accent: '#E0F2FE' },
  { id: 'cyber', name: 'Pulse Grid', swatch: '#2EE6A6', accent: '#22D3EE' },
  { id: 'void', name: 'Shadow Orbit', swatch: '#A855F7', accent: '#F0ABFC' },
  { id: 'royal', name: 'Prestige Halo', swatch: '#F59E0B', accent: '#FEF08A' }
];

export function getTracerColor(tracer: TracerId, fallback: string): string {
  switch (tracer) {
    case 'neon':
      return '#22D3EE';
    case 'molten':
      return '#FF6B2B';
    case 'gold':
      return '#FACC15';
    case 'toxic':
      return '#A3E635';
    case 'void':
      return '#C084FC';
    case 'crimson':
      return '#FB7185';
    default:
      return fallback;
  }
}

const COSMETICS_STORAGE_KEY = 'lanforge.zs.cosmetics.v1';

export function sanitizeCosmetics(raw: Partial<PlayerCosmetics> | null | undefined): PlayerCosmetics {
  const skinValid = SKIN_OPTIONS.some((o) => o.id === raw?.skin);
  const hatValid = HAT_OPTIONS.some((o) => o.id === raw?.hat);
  const tracerValid = TRACER_OPTIONS.some((o) => o.id === raw?.tracer);
  const auraValid = AURA_OPTIONS.some((o) => o.id === raw?.aura);
  return {
    skin: skinValid ? (raw!.skin as SkinId) : 'default',
    hat: hatValid ? (raw!.hat as HatId) : 'visor',
    tracer: tracerValid ? (raw!.tracer as TracerId) : 'standard',
    aura: auraValid ? (raw!.aura as AuraId) : 'none'
  };
}

export function loadSavedCosmetics(): PlayerCosmetics {
  try {
    const raw = localStorage.getItem(COSMETICS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COSMETICS };
    return sanitizeCosmetics(JSON.parse(raw) as Partial<PlayerCosmetics>);
  } catch {
    return { ...DEFAULT_COSMETICS };
  }
}

export function saveCosmetics(cos: PlayerCosmetics): void {
  try {
    localStorage.setItem(COSMETICS_STORAGE_KEY, JSON.stringify(sanitizeCosmetics(cos)));
  } catch {
    // ignore storage errors
  }
}

// Input bitmask
export const IN_UP = 1 << 0;
export const IN_DOWN = 1 << 1;
export const IN_LEFT = 1 << 2;
export const IN_RIGHT = 1 << 3;
export const IN_FIRE = 1 << 4;
export const IN_RELOAD = 1 << 5;
export const IN_INTERACT = 1 << 6;
export const IN_DASH = 1 << 7;
export const IN_GRENADE = 1 << 8;
export const IN_MINE = 1 << 9;

export interface PlayerInput {
  bits: number;
  aimAngle: number;
  aimX: number;
  aimY: number;
}

export interface GateDef {
  id: GateId;
  label: string;
  shortLabel: string;
  x: number;
  y: number;
  w: number;
  h: number;
  horizontal: boolean;
  approachX: number;
  approachY: number;
  entryX: number;
  entryY: number;
  repairX: number;
  repairY: number;
}

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StationPos {
  id: 'arsenal' | 'medammo';
  label: string;
  x: number;
  y: number;
  radius: number;
}

export interface TurretPadDef {
  id: number;
  label: string;
  x: number;
  y: number;
}

export interface OuterCorners {
  nw: { x: number; y: number };
  ne: { x: number; y: number };
  sw: { x: number; y: number };
  se: { x: number; y: number };
}

export interface ArenaLayout {
  baseScale: number;
  areaLevel: number;
  scale: number;
  arenaW: number;
  arenaH: number;
  compoundLeft: number;
  compoundRight: number;
  compoundTop: number;
  compoundBottom: number;
  wallThick: number;
  gateHalfSpan: number;
  gates: GateDef[];
  walls: WallRect[];
  outerCorners: OuterCorners;
  stations: StationPos[];
  turretPads: TurretPadDef[];
}

export function getBaseArenaScale(size: ArenaSizeId | string | undefined): number {
  if (size === 'Massive') return 1.5;
  if (size === 'Large') return 1.25;
  return 1.0;
}

export function getEffectiveArenaScale(baseScale: number, areaLevel: number): number {
  const lvl = Math.max(1, Math.min(MAX_UPGRADE_TIER, Math.round(areaLevel || 1)));
  // Smooth continuous expansion: Lv 1 = 1.00x, Lv 5 = 1.28x, Lv 10 = 1.63x, Lv 20 = 2.33x
  return Math.round(baseScale * (1 + (lvl - 1) * 0.07) * 100) / 100;
}

export function computeArenaLayout(baseScale: number, areaLevel: number): ArenaLayout {
  const scale = getEffectiveArenaScale(baseScale, areaLevel);
  const arenaW = Math.round(ARENA_W * scale);
  const arenaH = Math.round(ARENA_H * scale);
  const compoundLeft = Math.round(arenaW * 0.25);
  const compoundRight = Math.round(arenaW * 0.75);
  const compoundTop = Math.round(arenaH * 0.22);
  const compoundBottom = Math.round(arenaH * 0.78);
  const wallThick = WALL_THICK;
  const gateHalfSpan = Math.round(GATE_HALF_SPAN * Math.min(1.55, Math.max(0.95, scale)));
  const cw = compoundRight - compoundLeft;
  const ch = compoundBottom - compoundTop;

  const gates: GateDef[] = [
    {
      id: 'north',
      label: 'North Gate',
      shortLabel: 'N',
      x: Math.round(arenaW * 0.5 - gateHalfSpan),
      y: Math.round(compoundTop - wallThick * 0.5),
      w: gateHalfSpan * 2,
      h: wallThick,
      horizontal: true,
      approachX: Math.round(arenaW * 0.5),
      approachY: compoundTop - 78,
      entryX: Math.round(arenaW * 0.5),
      entryY: compoundTop + 82,
      repairX: Math.round(arenaW * 0.5),
      repairY: compoundTop + 48
    },
    {
      id: 'south',
      label: 'South Gate',
      shortLabel: 'S',
      x: Math.round(arenaW * 0.5 - gateHalfSpan),
      y: Math.round(compoundBottom - wallThick * 0.5),
      w: gateHalfSpan * 2,
      h: wallThick,
      horizontal: true,
      approachX: Math.round(arenaW * 0.5),
      approachY: compoundBottom + 78,
      entryX: Math.round(arenaW * 0.5),
      entryY: compoundBottom - 82,
      repairX: Math.round(arenaW * 0.5),
      repairY: compoundBottom - 48
    },
    {
      id: 'west',
      label: 'West Gate',
      shortLabel: 'W',
      x: Math.round(compoundLeft - wallThick * 0.5),
      y: Math.round(arenaH * 0.5 - gateHalfSpan),
      w: wallThick,
      h: gateHalfSpan * 2,
      horizontal: false,
      approachX: compoundLeft - 78,
      approachY: Math.round(arenaH * 0.5),
      entryX: compoundLeft + 82,
      entryY: Math.round(arenaH * 0.5),
      repairX: compoundLeft + 48,
      repairY: Math.round(arenaH * 0.5)
    },
    {
      id: 'east',
      label: 'East Gate',
      shortLabel: 'E',
      x: Math.round(compoundRight - wallThick * 0.5),
      y: Math.round(arenaH * 0.5 - gateHalfSpan),
      w: wallThick,
      h: gateHalfSpan * 2,
      horizontal: false,
      approachX: compoundRight + 78,
      approachY: Math.round(arenaH * 0.5),
      entryX: compoundRight - 82,
      entryY: Math.round(arenaH * 0.5),
      repairX: compoundRight - 48,
      repairY: Math.round(arenaH * 0.5)
    }
  ];

  const outerCorners: OuterCorners = {
    nw: { x: compoundLeft - 108, y: compoundTop - 102 },
    ne: { x: compoundRight + 108, y: compoundTop - 102 },
    sw: { x: compoundLeft - 108, y: compoundBottom + 102 },
    se: { x: compoundRight + 108, y: compoundBottom + 102 }
  };

  const walls: WallRect[] = [
    // Top-left & Top-right
    {
      x: compoundLeft - wallThick * 0.5,
      y: compoundTop - wallThick * 0.5,
      w: arenaW * 0.5 - gateHalfSpan - (compoundLeft - wallThick * 0.5),
      h: wallThick
    },
    {
      x: arenaW * 0.5 + gateHalfSpan,
      y: compoundTop - wallThick * 0.5,
      w: compoundRight + wallThick * 0.5 - (arenaW * 0.5 + gateHalfSpan),
      h: wallThick
    },
    // Bottom-left & Bottom-right
    {
      x: compoundLeft - wallThick * 0.5,
      y: compoundBottom - wallThick * 0.5,
      w: arenaW * 0.5 - gateHalfSpan - (compoundLeft - wallThick * 0.5),
      h: wallThick
    },
    {
      x: arenaW * 0.5 + gateHalfSpan,
      y: compoundBottom - wallThick * 0.5,
      w: compoundRight + wallThick * 0.5 - (arenaW * 0.5 + gateHalfSpan),
      h: wallThick
    },
    // Left-top & Left-bottom
    {
      x: compoundLeft - wallThick * 0.5,
      y: compoundTop + wallThick * 0.5,
      w: wallThick,
      h: arenaH * 0.5 - gateHalfSpan - (compoundTop + wallThick * 0.5)
    },
    {
      x: compoundLeft - wallThick * 0.5,
      y: arenaH * 0.5 + gateHalfSpan,
      w: wallThick,
      h: compoundBottom - wallThick * 0.5 - (arenaH * 0.5 + gateHalfSpan)
    },
    // Right-top & Right-bottom
    {
      x: compoundRight - wallThick * 0.5,
      y: compoundTop + wallThick * 0.5,
      w: wallThick,
      h: arenaH * 0.5 - gateHalfSpan - (compoundTop + wallThick * 0.5)
    },
    {
      x: compoundRight - wallThick * 0.5,
      y: arenaH * 0.5 + gateHalfSpan,
      w: wallThick,
      h: compoundBottom - wallThick * 0.5 - (arenaH * 0.5 + gateHalfSpan)
    }
  ];

  const stations: StationPos[] = [
    {
      id: 'arsenal',
      label: 'Arsenal Crate',
      x: Math.round(arenaW * 0.5 - cw * 0.194),
      y: Math.round(arenaH * 0.5 - ch * 0.17),
      radius: 56
    },
    {
      id: 'medammo',
      label: 'Med / Ammo Station',
      x: Math.round(arenaW * 0.5 + cw * 0.194),
      y: Math.round(arenaH * 0.5 + ch * 0.17),
      radius: 56
    }
  ];

  const turretPads: TurretPadDef[] = [
    { id: 0, label: 'NW Watchtower', x: compoundLeft + 72, y: compoundTop + 72 },
    { id: 1, label: 'NE Watchtower', x: compoundRight - 72, y: compoundTop + 72 },
    { id: 2, label: 'SW Watchtower', x: compoundLeft + 72, y: compoundBottom - 72 },
    { id: 3, label: 'SE Watchtower', x: compoundRight - 72, y: compoundBottom - 72 }
  ];

  // Expanded sectors unlock additional elevated Watchtower pads (up to 8!)
  if (areaLevel >= 3 || scale >= 1.2) {
    turretPads.push(
      {
        id: 4,
        label: 'NE Citadel Tower',
        x: Math.round(arenaW * 0.5 + cw * 0.21),
        y: Math.round(arenaH * 0.5 - ch * 0.19)
      },
      {
        id: 5,
        label: 'SW Citadel Tower',
        x: Math.round(arenaW * 0.5 - cw * 0.21),
        y: Math.round(arenaH * 0.5 + ch * 0.19)
      }
    );
  }
  if (areaLevel >= 6 || scale >= 1.45) {
    turretPads.push(
      {
        id: 6,
        label: 'North Overwatch',
        x: Math.round(arenaW * 0.5 - cw * 0.22),
        y: compoundTop + 72
      },
      {
        id: 7,
        label: 'South Overwatch',
        x: Math.round(arenaW * 0.5 + cw * 0.22),
        y: compoundBottom - 72
      }
    );
  }

  return {
    baseScale,
    areaLevel,
    scale,
    arenaW,
    arenaH,
    compoundLeft,
    compoundRight,
    compoundTop,
    compoundBottom,
    wallThick,
    gateHalfSpan,
    gates,
    walls,
    outerCorners,
    stations,
    turretPads
  };
}

// Default 1.0x reference layout (backward compatible helpers)
export const DEFAULT_LAYOUT = computeArenaLayout(1.0, 1);
export const GATE_DEFS = DEFAULT_LAYOUT.gates;
export const OUTER_CORNERS = DEFAULT_LAYOUT.outerCorners;
export const WALL_RECTS = DEFAULT_LAYOUT.walls;
export const STATIONS = DEFAULT_LAYOUT.stations;
export const TURRET_PADS = DEFAULT_LAYOUT.turretPads;

// =========================================================================
// 20-Tier Exponential / Prestige Pricing System
// Levels 1-6: fast & fun early/mid curve
// Levels 7-10: intense deep-wave scaling
// Levels 11-13+: steep prestige wall ($200K -> $1M+ -> $100M+ at Mk 20!)
// =========================================================================
export function computeExponentialCost(baseCost: number, currentLevel: number): number {
  const lvl = Math.max(0, currentLevel);
  const growth = Math.pow(1.76, lvl);
  const prestigeWall = lvl >= 9 ? Math.pow(1.24, lvl - 8) : 1;
  const raw = baseCost * growth * prestigeWall;
  if (raw < 1000) return Math.round(raw / 10) * 10;
  if (raw < 10000) return Math.round(raw / 50) * 50;
  if (raw < 100000) return Math.round(raw / 250) * 250;
  if (raw < 1000000) return Math.round(raw / 1000) * 1000;
  return Math.round(raw / 10000) * 10000;
}

export function getTurretUpgradeCost(currentLevel: number): number {
  // level 0 = Build Mk 1 ($300), level 1 -> Mk 2 ($480), ... up to Mk 20
  if (currentLevel <= 0) return 300;
  return computeExponentialCost(440, currentLevel - 1);
}

export function getGateUpgradeCost(currentTier: number): number {
  // tier 1 -> 2 ($300), tier 2 -> 3 ($530), ... up to Tier 20
  return computeExponentialCost(300, Math.max(0, currentTier - 1));
}

export function getAreaExpandCost(currentAreaLevel: number): number {
  // area 1 -> 2 ($450), area 2 -> 3 ($790, unlocks +2 Towers!), ... up to Sector 20
  return computeExponentialCost(450, Math.max(0, currentAreaLevel - 1));
}

export function getPerkUpgradeCost(perk: 'jugg' | 'speed' | 'crit' | 'greed', currentLevel: number): number {
  const base =
    perk === 'jugg' ? 350 : perk === 'speed' ? 320 : perk === 'crit' ? 380 : 400;
  return computeExponentialCost(base, Math.max(0, currentLevel));
}

export function getGateTierName(tier: number): string {
  if (tier >= 17) return 'Omega Singularity';
  if (tier >= 13) return 'Mythic Quantum';
  if (tier >= 10) return 'Hyper Aegis';
  if (tier >= 7) return 'Aegis Shield';
  if (tier >= 4) return 'Titanium Alloy';
  if (tier === 3) return 'Plasma Laser';
  if (tier === 2) return 'Reinforced Steel';
  return 'Timber Barricade';
}

export function getTierBadgeColor(tier: number): string {
  if (tier >= 16) return '#FACC15'; // Omega Gold
  if (tier >= 12) return '#FB7185'; // Mythic Crimson
  if (tier >= 8) return '#C084FC'; // Prestige Violet
  if (tier >= 5) return '#38BDF8'; // Overclock Cyan
  if (tier >= 3) return '#34D399'; // Veteran Emerald
  return '#F59E0B'; // Standard Amber
}

export function formatCash(amount: number): string {
  const n = Math.max(0, Math.round(amount));
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`;
  if (n >= 10_000) return `$${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  return `$${n.toLocaleString('en-US')}`;
}

export const MED_COST = 120;
export const AMMO_COST = 80;
export const FRAG_COST = 100;
export const MAX_FRAGS = 5;
export const MINE_COST = 120;
export const MAX_MINES = 6;
export const MYSTERY_BOX_COST = 450;
export const AIRSTRIKE_COST = 550;
export const SHARE_CASH_AMOUNT = 250;

export type SfxKey =
  | 'pistol'
  | 'shotgun'
  | 'rifle'
  | 'railgun'
  | 'plasma'
  | 'minigun'
  | 'turret'
  | 'reload'
  | 'hit'
  | 'kill'
  | 'explode'
  | 'spit'
  | 'slam'
  | 'repair'
  | 'buy'
  | 'wave'
  | 'down'
  | 'revive'
  | 'hurt'
  | 'pickup'
  | 'grenade'
  | 'nuke'
  | 'victory'
  | 'defeat';

export interface FxEvent {
  t: 'muzzle' | 'hit' | 'explode' | 'rail' | 'slam' | 'repair' | 'revive' | 'text' | 'sfx' | 'burn' | 'nuke';
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  r?: number;
  c?: string;
  txt?: string;
  k?: SfxKey;
}

export interface PlayerSnap {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  off?: number; // 1 when temporarily disconnected (progress saved)
  x: number;
  y: number;
  aim: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  dead: boolean;
  bleed: number;
  revProg: number;
  cash: number;
  kills: number;
  revives: number;
  combo: number;
  frags: number;
  mines: number;
  perkJugg: number; // 0..20
  perkSpeed: number; // 0..20
  perkCrit: number; // 0..20
  perkGreed: number; // 0..20
  cos: PlayerCosmetics;
  weap: WeaponId;
  owned: WeaponId[];
  lvls: Record<WeaponId, number>;
  ammo: number;
  mag: number;
  reserve: number;
  reload: number;
  dashCd: number;
  invuln: number;
}

export interface ZombieSnap {
  id: number;
  k: ZombieKind;
  x: number;
  y: number;
  a: number;
  hp: number;
  mhp: number;
  burn: number;
  tele: number;
  fl: number;
}

export interface GateSnap {
  id: GateId;
  hp: number;
  maxHp: number;
  tier: number; // 1..20
  repairing: boolean;
}

export interface TurretSnap {
  id: number;
  level: number; // 0 = empty tower, 1..20 = active elevated watchtower
  x: number;
  y: number;
  aim: number;
  ammo: number;
  maxAmmo: number;
  ownerName: string;
  tx?: number;
  ty?: number;
}

export interface ProjectileSnap {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: 'bullet' | 'pellet' | 'plasma' | 'acid' | 'turret' | 'turret_rocket';
  elev?: number;
  c: string;
}

export interface GrenadeSnap {
  id: number;
  x: number;
  y: number;
  z: number;
  fuse: number;
}

export interface PickupSnap {
  id: number;
  k: PickupKind;
  x: number;
  y: number;
  t: number;
}

export interface MineSnap {
  id: number;
  x: number;
  y: number;
  armed: number;
}

export interface AcidPoolSnap {
  id: number;
  x: number;
  y: number;
  r: number;
  t: number;
}

export interface HostSnapshotPacket {
  tag: 'lf18';
  type: 'snap';
  epoch: number;
  seq: number;
  mode: ModeId;
  difficulty: DifficultyId;
  turretsEnabled: boolean;
  baseScale: number;
  areaLevel: number; // 1..20
  arenaW: number;
  arenaH: number;
  turretTargetMode: TurretTargetMode;
  phase: MatchPhase;
  wave: number;
  maxWaves: number;
  prepTimer: number;
  extractTimer: number;
  elapsed: number;
  zombiesRemaining: number;
  gateTier: number; // 1..20
  doubleCashTimer: number;
  instaKillTimer: number;
  banner: string;
  players: PlayerSnap[];
  zombies: ZombieSnap[];
  gates: GateSnap[];
  turrets: TurretSnap[];
  projs: ProjectileSnap[];
  grenades: GrenadeSnap[];
  mines: MineSnap[];
  pickups: PickupSnap[];
  pools: AcidPoolSnap[];
  fx: FxEvent[];
}

export interface ClientInputPacket {
  tag: 'lf18';
  type: 'in';
  epoch: number;
  bits: number;
  aimAngle: number;
  aimX: number;
  aimY: number;
}

export interface ClientActionPacket {
  tag: 'lf18';
  type: 'action';
  epoch: number;
  action:
    | 'switch_weapon'
    | 'buy_weapon'
    | 'upgrade_weapon'
    | 'buy_ammo'
    | 'buy_med'
    | 'buy_frags'
    | 'buy_mines'
    | 'mystery_box'
    | 'call_airstrike'
    | 'skip_prep'
    | 'buy_perk_jugg'
    | 'buy_perk_speed'
    | 'buy_perk_crit'
    | 'buy_perk_greed'
    | 'upgrade_gates'
    | 'expand_area'
    | 'deploy_turret'
    | 'cycle_turret_target'
    | 'share_cash'
    | 'set_cosmetics'
    | 'restart';
  weaponId?: WeaponId;
  padId?: number;
  cosmetics?: PlayerCosmetics;
}

export type GamePacket = HostSnapshotPacket | ClientInputPacket | ClientActionPacket;

// Fast analytical segment-vs-AABB intersection against any dynamic compound wall set
export function segmentHitsWall(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  walls: WallRect[] = WALL_RECTS
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    let tmin = 0;
    let tmax = 1;

    if (Math.abs(dx) < 1e-6) {
      if (x1 < w.x || x1 > w.x + w.w) continue;
    } else {
      const invD = 1 / dx;
      let t1 = (w.x - x1) * invD;
      let t2 = (w.x + w.w - x1) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (Math.abs(dy) < 1e-6) {
      if (y1 < w.y || y1 > w.y + w.h) continue;
    } else {
      const invD = 1 / dy;
      let t1 = (w.y - y1) * invD;
      let t2 = (w.y + w.h - y1) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    return true;
  }
  return false;
}
