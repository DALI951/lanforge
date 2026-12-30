import type { RelicDef, RelicId } from './types';

export const RELIC_DEFS: Record<RelicId, RelicDef> = {
  chain_lightning: {
    id: 'chain_lightning',
    name: 'Storm Conduit',
    rarity: 'mythic',
    color: '#38BDF8',
    shortTag: 'CRIT CHAIN',
    desc: 'Critical hits arc chain lightning to enemies for +42% DMG per stack.'
  },
  vampiric_blades: {
    id: 'vampiric_blades',
    name: 'Vampiric Edge',
    rarity: 'rare',
    color: '#F43F5E',
    shortTag: 'LIFESTEAL',
    desc: 'Restore +2.5 HP on every hit (scales higher on Knight & slow hits).'
  },
  double_dash: {
    id: 'double_dash',
    name: 'Twin Step',
    rarity: 'mythic',
    color: '#22D3EE',
    shortTag: '+1 DASH',
    desc: '+1 Dash/Blink charge & 12% faster dash recharge per stack.'
  },
  frost_blades: {
    id: 'frost_blades',
    name: 'Frost Orbiters',
    rarity: 'rare',
    color: '#67E8F9',
    shortTag: 'ORBIT BLADES',
    desc: 'Summons 2 orbiting frost blades that damage & slow nearby foes.'
  },
  giant_projectiles: {
    id: 'giant_projectiles',
    name: 'Titan Lens',
    rarity: 'rare',
    color: '#FBBF24',
    shortTag: '+SIZE +DMG',
    desc: '+34% attack/projectile size & +20% damage per stack.'
  },
  revive_shield: {
    id: 'revive_shield',
    name: 'Aegis Oath',
    rarity: 'common',
    color: '#FDE047',
    shortTag: 'REVIVE WARD',
    desc: 'Revives grant +55 barrier HP, 2.5s i-frames & +25% revive speed.'
  },
  chrono_sigil: {
    id: 'chrono_sigil',
    name: 'Chrono Sigil',
    rarity: 'rare',
    color: '#A78BFA',
    shortTag: 'HASTE CD',
    desc: '-15% skill cooldowns & +22% Ultimate charge gain per stack.'
  },
  eagle_precision: {
    id: 'eagle_precision',
    name: 'Hawkeye Rune',
    rarity: 'common',
    color: '#34D399',
    shortTag: '+CRIT',
    desc: '+14% Crit Chance and +32% Crit Damage per stack.'
  },
  titan_heart: {
    id: 'titan_heart',
    name: 'Titan Heart',
    rarity: 'common',
    color: '#FB7185',
    shortTag: '+MAX HP',
    desc: '+42 Max HP and immediately restores 45% of Max HP.'
  },
  ember_boots: {
    id: 'ember_boots',
    name: 'Cinder Stride',
    rarity: 'common',
    color: '#FB923C',
    shortTag: '+SPD TRAIL',
    desc: '+14% Move Speed & dashes leave a scorching ember trail.'
  },
  echo_cast: {
    id: 'echo_cast',
    name: 'Echo Glyph',
    rarity: 'mythic',
    color: '#E879F9',
    shortTag: 'MULTICAST',
    desc: 'Every 3rd primary attack triggers bonus echoing strikes.'
  },
  phoenix_feather: {
    id: 'phoenix_feather',
    name: 'Phoenix Plume',
    rarity: 'mythic',
    color: '#F59E0B',
    shortTag: 'CHEAT DEATH',
    desc: 'Once per boss per stack, lethal hit restores 35% HP & blasts foes.'
  }
};

export const ALL_RELIC_IDS = Object.keys(RELIC_DEFS) as RelicId[];

export function rollRelicDraft(currentRelics: Partial<Record<RelicId, number>>, rng: () => number): RelicId[] {
  const pool = [...ALL_RELIC_IDS];
  const picked: RelicId[] = [];
  while (picked.length < 3 && pool.length > 0) {
    // Slightly higher weight for mythic synergies once players already own some relics
    const weights = pool.map((id) => {
      const def = RELIC_DEFS[id];
      const stacks = currentRelics[id] ?? 0;
      let w = def.rarity === 'common' ? 1.25 : def.rarity === 'rare' ? 1.1 : 0.85;
      if (stacks > 0) w *= 0.85; // Keep variety juicy while allowing wild stacks
      if (id === 'phoenix_feather' && stacks >= 2) w *= 0.45;
      return w;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = rng() * total;
    let idx = 0;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}
