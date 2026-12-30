import {
  BASTION_ARMOR,
  type Commander,
  CORE_WIN_SECONDS,
  type Planet,
  RELAY_SPEED_MULT,
  BASE_FLEET_SPEED,
  type SimWorldState
} from './types';

function areAllied(state: SimWorldState, idxA: number, idxB: number): boolean {
  if (idxA === idxB) return true;
  if (idxA < 0 || idxB < 0) return false;
  if (state.mode !== 'Team Sector War') return false;
  const a = state.commanders[idxA];
  const b = state.commanders[idxB];
  return Boolean(a && b && a.team !== 'FFA' && a.team === b.team);
}

export interface AiAction {
  kind: 'launch' | 'rally';
  sources: number[];
  targetId: number;
  ratio: number;
}

/**
 * Adaptive AI commander planner supporting 1..9 bots with varied archetypes,
 * Forge/Bastion/Relay/Core prioritization, defense interception, and multi-planet pincers.
 */
export function decideAiAction(state: SimWorldState, bot: Commander): AiAction | null {
  if (!bot.alive || state.gameOver) return null;

  const owned = state.planets.filter((p) => p.ownerIdx === bot.idx);
  if (owned.length === 0) return null;

  const isCoreMode = state.mode === 'King of the Core';
  const isBlitz = state.mode === 'Blitz 2x Speed';
  const speedScale = isBlitz ? 2.0 : 1.0;

  // Map incoming hostile & friendly fleets per planet
  const incomingHostile = new Map<number, number>();
  const incomingFriendly = new Map<number, number>();
  for (const f of state.fleets) {
    if (areAllied(state, f.ownerIdx, bot.idx)) {
      incomingFriendly.set(f.targetId, (incomingFriendly.get(f.targetId) ?? 0) + f.ships);
    } else {
      const target = state.planets[f.targetId];
      if (target && areAllied(state, target.ownerIdx, bot.idx)) {
        incomingHostile.set(f.targetId, (incomingHostile.get(f.targetId) ?? 0) + f.ships);
      }
    }
  }

  // Compute safe surplus ships per owned planet
  const surplusMap = new Map<number, number>();
  const threatened: Array<{ planet: Planet; deficit: number }> = [];

  for (const p of owned) {
    const host = incomingHostile.get(p.id) ?? 0;
    const friend = incomingFriendly.get(p.id) ?? 0;
    const armor = p.type === 'bastion' ? BASTION_ARMOR : 1.0;
    const effectiveDefense = (p.ships + friend) * armor;
    const reserve = Math.max(4, Math.ceil(host / armor) + (p.type === 'core' ? 10 : 3));
    const surplus = Math.max(0, p.ships - reserve);
    surplusMap.set(p.id, surplus);

    if (host > 0 && effectiveDefense < host * 1.12) {
      threatened.push({ planet: p, deficit: Math.ceil((host * 1.12 - effectiveDefense) / armor) });
    }
  }

  // 1) Emergency defense / allied Mega-Star reinforcement
  if (threatened.length > 0) {
    threatened.sort((a, b) => {
      const pa = a.planet.type === 'core' ? 3 : a.planet.type === 'forge' ? 2 : 1;
      const pb = b.planet.type === 'core' ? 3 : b.planet.type === 'forge' ? 2 : 1;
      if (pa !== pb) return pb - pa;
      return b.deficit - a.deficit;
    });
    const urgent = threatened[0];
    const helpers = owned
      .filter((p) => p.id !== urgent.planet.id && (surplusMap.get(p.id) ?? 0) >= 6)
      .sort((a, b) => Math.hypot(a.x - urgent.planet.x, a.y - urgent.planet.y) - Math.hypot(b.x - urgent.planet.x, b.y - urgent.planet.y));

    if (helpers.length > 0) {
      const sources: number[] = [];
      let pooled = 0;
      for (const h of helpers) {
        const s = surplusMap.get(h.id) ?? 0;
        sources.push(h.id);
        pooled += Math.floor(h.ships * 0.5);
        if (pooled >= urgent.deficit + 4 || sources.length >= 3) break;
      }
      return { kind: 'launch', sources, targetId: urgent.planet.id, ratio: 0.5 };
    }
  }

  // 2) Team Sector War: occasionally rescue an endangered teammate planet
  if (state.mode === 'Team Sector War') {
    const allyUrgent = state.planets.find(
      (p) =>
        p.ownerIdx !== bot.idx &&
        areAllied(state, p.ownerIdx, bot.idx) &&
        (incomingHostile.get(p.id) ?? 0) > p.ships * 0.85
    );
    if (allyUrgent) {
      const helper = owned
        .filter((p) => (surplusMap.get(p.id) ?? 0) >= 12)
        .sort((a, b) => Math.hypot(a.x - allyUrgent.x, a.y - allyUrgent.y) - Math.hypot(b.x - allyUrgent.x, b.y - allyUrgent.y))[0];
      if (helper) {
        return { kind: 'launch', sources: [helper.id], targetId: allyUrgent.id, ratio: 0.5 };
      }
    }
  }

  // 3) Evaluate all candidate targets across the galaxy
  const launchable = owned.filter((p) => (surplusMap.get(p.id) ?? 0) >= 6);
  if (launchable.length === 0) return null;

  const avgX = launchable.reduce((s, p) => s + p.x, 0) / launchable.length;
  const avgY = launchable.reduce((s, p) => s + p.y, 0) / launchable.length;

  const targets = state.planets.filter((p) => !areAllied(state, p.ownerIdx, bot.idx));
  if (targets.length === 0) return null;

  let bestScore = -Infinity;
  let bestTarget: Planet | null = null;
  let bestNeed = 0;

  for (const t of targets) {
    const dist = Math.hypot(t.x - avgX, t.y - avgY);
    const travelSec = dist / (BASE_FLEET_SPEED * speedScale * 1.15);
    const armor = t.type === 'bastion' ? BASTION_ARMOR : 1.0;

    // Estimate enemy ships on arrival
    const projectedGrowth =
      t.ownerIdx === -1 ? 0 : t.baseProduction * state.settings.productionRate * speedScale * travelSec;
    const rawDefense = (t.ships + projectedGrowth) * armor;
    const effectiveCost = Math.max(4, rawDefense + 3);

    // Base value weights shaped by archetype
    let value = t.baseProduction * 28 + 10;
    if (t.type === 'forge') value *= bot.aiArchetype === 'expansionist' ? 2.1 : 1.75;
    if (t.type === 'bastion') value *= bot.aiArchetype === 'fortress' ? 1.85 : 1.3;
    if (t.type === 'relay') value *= bot.aiArchetype === 'raider' ? 1.7 : 1.25;
    if (t.type === 'core') {
      value *= isCoreMode ? 3.8 : 2.3;
      if (isCoreMode && t.ownerIdx !== -1) {
        const holder = state.commanders[t.ownerIdx];
        if (holder && holder.coreHoldSec > CORE_WIN_SECONDS * 0.45) {
          value *= 2.2; // desperate contest!
        }
      }
    }

    // Encourage opportunistic snipes on weak enemy planets
    if (t.ownerIdx !== -1) {
      if (t.ships <= 8) value *= 1.65;
      if (bot.aiArchetype === 'raider') value *= 1.28;
    } else {
      // Early game expansion preference
      if (owned.length <= 3) value *= 1.35;
    }

    // Slightly favor targets closer to our planets
    const closest = owned.reduce(
      (min, op) => Math.min(min, Math.hypot(t.x - op.x, t.y - op.y)),
      Infinity
    );
    const distPenalty = Math.pow(Math.max(closest, 90) / 240, 1.08);
    const score = value / (effectiveCost * 0.68 + distPenalty * 14);

    if (score > bestScore) {
      bestScore = score;
      bestTarget = t;
      bestNeed = Math.ceil(effectiveCost);
    }
  }

  if (!bestTarget) return null;

  // Check single-planet strike first, or multi-planet pincer if high value
  const sortedSources = [...launchable].sort((a, b) => {
    const sa = Math.hypot(a.x - bestTarget!.x, a.y - bestTarget!.y) / (a.type === 'relay' ? RELAY_SPEED_MULT : 1);
    const sb = Math.hypot(b.x - bestTarget!.x, b.y - bestTarget!.y) / (b.type === 'relay' ? RELAY_SPEED_MULT : 1);
    return sa - sb;
  });

  const single = sortedSources[0];
  const singleHalf = Math.floor(single.ships * 0.5);
  const single75 = Math.floor(single.ships * 0.75);

  if (singleHalf >= bestNeed) {
    // Also set occasional rally line from safe backline planet if empire is large
    if (owned.length >= 5 && single.rallyTargetId === -1 && Math.random() < 0.22) {
      const nearestEnemy = targets.reduce((best, t) =>
        Math.hypot(t.x - single.x, t.y - single.y) < Math.hypot(best.x - single.x, best.y - single.y) ? t : best
      );
      if (Math.hypot(nearestEnemy.x - single.x, nearestEnemy.y - single.y) > 480) {
        return { kind: 'rally', sources: [single.id], targetId: nearestEnemy.id, ratio: 0.5 };
      }
    }
    return { kind: 'launch', sources: [single.id], targetId: bestTarget.id, ratio: 0.5 };
  }

  if (single75 >= bestNeed && (surplusMap.get(single.id) ?? 0) >= single75 * 0.8) {
    return { kind: 'launch', sources: [single.id], targetId: bestTarget.id, ratio: 0.75 };
  }

  // Multi-planet pincer coordination!
  const chosen: number[] = [];
  let pooled = 0;
  for (const s of sortedSources) {
    const send = Math.floor(s.ships * 0.5);
    if (send < 4) continue;
    chosen.push(s.id);
    pooled += send;
    if (pooled >= bestNeed || chosen.length >= 4) break;
  }

  if (chosen.length >= 2 && pooled >= bestNeed * 0.92) {
    return { kind: 'launch', sources: chosen, targetId: bestTarget.id, ratio: 0.5 };
  }

  // If no capture is immediately affordable, feed a high-capacity frontline planet via rally/reinforce
  const frontline = owned
    .filter((p) => {
      const d = Math.hypot(p.x - bestTarget!.x, p.y - bestTarget!.y);
      return d < 460;
    })
    .sort((a, b) => Math.hypot(a.x - bestTarget!.x, a.y - bestTarget!.y) - Math.hypot(b.x - bestTarget!.x, b.y - bestTarget!.y))[0];

  const backline = sortedSources.find(
    (s) =>
      frontline &&
      s.id !== frontline.id &&
      s.ships >= 22 &&
      Math.hypot(s.x - bestTarget!.x, s.y - bestTarget!.y) > Math.hypot(frontline.x - bestTarget!.x, frontline.y - bestTarget!.y) + 120
  );

  if (backline && frontline) {
    if (backline.rallyTargetId !== frontline.id && Math.random() < 0.35) {
      return { kind: 'rally', sources: [backline.id], targetId: frontline.id, ratio: 0.5 };
    }
    return { kind: 'launch', sources: [backline.id], targetId: frontline.id, ratio: 0.5 };
  }

  // Fallback: if sitting near cap, push ships outward
  const fullPlanet = owned.find((p) => p.ships >= p.maxCap * 0.82);
  if (fullPlanet) {
    return { kind: 'launch', sources: [fullPlanet.id], targetId: bestTarget.id, ratio: 0.5 };
  }

  return null;
}
