import { HEX_TILES, TILES_PER_LAYER, getTileIndexAtWorld } from './hexGrid';
import {
  HEX_SIZE,
  IN_DIVE,
  IN_DOWN,
  IN_JUMP,
  IN_LEFT,
  IN_RIGHT,
  IN_UP,
  type LaserBeamState,
  type SimPlayer
} from './types';

function normalizeAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Evaluates a tile's safety score on a given layer:
 * intact = +10, cracking = +3, plus intact neighbor cluster density.
 */
function scoreTileCluster(
  layerStates: Uint8Array,
  layerOffset: number,
  tileIdx: number
): number {
  const st = layerStates[layerOffset + tileIdx];
  if (st === 2) return -999;
  const tile = HEX_TILES[tileIdx];
  let score = st === 0 ? 14 : 3;
  // Slightly prefer inner tiles over outer edge
  score -= tile.distFromCenter * 0.45;

  let intactNeighbors = 0;
  for (let i = 0; i < tile.neighbors.length; i++) {
    const nIdx = tile.neighbors[i];
    const nSt = layerStates[layerOffset + nIdx];
    if (nSt === 0) {
      intactNeighbors++;
      score += 4.2;
      // 2-hop cluster peek for island awareness
      const nTile = HEX_TILES[nIdx];
      for (let j = 0; j < nTile.neighbors.length; j++) {
        if (layerStates[layerOffset + nTile.neighbors[j]] === 0) {
          score += 0.55;
        }
      }
    } else if (nSt === 1) {
      score += 1.0;
    }
  }
  if (intactNeighbors === 0) score -= 6;
  return score;
}

/**
 * Computes smart agile AI input bitmask for a bot player.
 */
export function computeBotInput(
  bot: SimPlayer,
  allPlayers: SimPlayer[],
  tileStates: Uint8Array,
  tileTimers: Float32Array,
  lasers: LaserBeamState[],
  dt: number
): number {
  if (!bot.alive) return 0;

  let mask = 0;
  const layer = bot.layer;
  const layerOffset = layer * TILES_PER_LAYER;

  // 1. If falling between layers (z < -12), steer toward the best cluster on the layer below!
  const targetLayer = bot.z < -10 && layer > 0 ? layer - 1 : layer;
  const targetOffset = targetLayer * TILES_PER_LAYER;

  bot.aiRetargetTimer -= dt;
  const curTileIdx = getTileIndexAtWorld(bot.x, bot.y);
  const curTileState = curTileIdx >= 0 ? tileStates[layerOffset + curTileIdx] : 2;
  const curTileTimer = curTileIdx >= 0 ? tileTimers[layerOffset + curTileIdx] : 0;

  const needNewTarget =
    bot.aiRetargetTimer <= 0 ||
    bot.aiTargetTile < 0 ||
    tileStates[targetOffset + bot.aiTargetTile] === 2 ||
    (targetLayer === layer &&
      bot.aiTargetTile === curTileIdx &&
      curTileState === 1 &&
      curTileTimer < 0.34);

  if (needNewTarget) {
    bot.aiRetargetTimer = 0.14 + (1 - bot.aiSkill) * 0.12;
    let bestTile = -1;
    let bestScore = -1e9;

    // Max reachable distance: ~3.5 hexes normally, wider if falling
    const maxReach = targetLayer !== layer ? HEX_SIZE * 7 : HEX_SIZE * 5.2;

    for (let i = 0; i < TILES_PER_LAYER; i++) {
      const st = tileStates[targetOffset + i];
      if (st === 2) continue;
      const t = HEX_TILES[i];
      const dx = t.x - bot.x;
      const dy = t.y - bot.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxReach) continue;
      if (targetLayer === layer && i === curTileIdx && st === 1) continue;

      let s = scoreTileCluster(tileStates, targetOffset, i);
      // Distance penalty — prefer nearby solid tiles over distant ones
      s -= dist * 0.11;

      // Avoid crowding too closely onto the exact same tile as another runner
      for (let p = 0; p < allPlayers.length; p++) {
        const other = allPlayers[p];
        if (!other.alive || other.id === bot.id || other.layer !== targetLayer) continue;
        const od = Math.hypot(t.x - other.x, t.y - other.y);
        if (od < HEX_SIZE * 1.1) {
          s -= 5.5 - bot.aiAggression * 2.5;
        }
      }

      if (s > bestScore) {
        bestScore = s;
        bestTile = i;
      }
    }

    // Fallback: scan entire layer if nothing within local reach
    if (bestTile === -1) {
      for (let i = 0; i < TILES_PER_LAYER; i++) {
        if (tileStates[targetOffset + i] === 2) continue;
        const t = HEX_TILES[i];
        const dist = Math.hypot(t.x - bot.x, t.y - bot.y);
        const s = scoreTileCluster(tileStates, targetOffset, i) - dist * 0.08;
        if (s > bestScore) {
          bestScore = s;
          bestTile = i;
        }
      }
    }

    bot.aiTargetTile = bestTile;
  }

  // 2. Steer toward target tile
  let tx = 0;
  let ty = 0;
  if (bot.aiTargetTile >= 0) {
    tx = HEX_TILES[bot.aiTargetTile].x;
    ty = HEX_TILES[bot.aiTargetTile].y;
  }

  const dx = tx - bot.x;
  const dy = ty - bot.y;
  const distToTarget = Math.hypot(dx, dy);

  // Deadzone so bots don't jitter on a safe tile (still keep hopping/moving when cracking)
  if (distToTarget > 8) {
    if (dx < -7) mask |= IN_LEFT;
    else if (dx > 7) mask |= IN_RIGHT;
    if (dy < -7) mask |= IN_UP;
    else if (dy > 7) mask |= IN_DOWN;
  }

  // 3. Gap detection & Jump / Dive-Dash logic
  if (targetLayer === layer && distToTarget > 12) {
    const dirX = dx / distToTarget;
    const dirY = dy / distToTarget;
    const probe1Idx = getTileIndexAtWorld(bot.x + dirX * HEX_SIZE * 0.95, bot.y + dirY * HEX_SIZE * 0.95);
    const probe2Idx = getTileIndexAtWorld(bot.x + dirX * HEX_SIZE * 1.85, bot.y + dirY * HEX_SIZE * 1.85);
    const gapAhead1 = probe1Idx < 0 || tileStates[layerOffset + probe1Idx] === 2;
    const gapAhead2 = probe2Idx < 0 || tileStates[layerOffset + probe2Idx] === 2;

    // Jump when approaching a gap or when current tile is about to drop
    if (bot.grounded) {
      const urgentDrop = curTileIdx < 0 || curTileState === 2 || (curTileState === 1 && curTileTimer < 0.22);
      if (gapAhead1 || urgentDrop || (distToTarget > HEX_SIZE * 1.65 && bot.aiSkill > 0.45)) {
        mask |= IN_JUMP;
      }
    } else if (bot.diveCooldown <= 0 && bot.diveTimer <= 0 && bot.z > 8 && bot.z < 62) {
      // Mid-air dive-dash across wide 2-hex gaps to reach target!
      if ((gapAhead1 && gapAhead2 && distToTarget > HEX_SIZE * 1.7) || (curTileState === 2 && distToTarget > HEX_SIZE * 1.35)) {
        mask |= IN_DIVE;
      }
    }
  }

  // 4. Sweeping Laser Jump Avoidance
  const laser = lasers[layer];
  if (laser && laser.active && bot.grounded) {
    const r = Math.hypot(bot.x, bot.y);
    if (r > 22 && r < laser.length + 12) {
      const botAngle = Math.atan2(bot.y, bot.x);
      const armStep = (Math.PI * 2) / laser.arms;
      for (let a = 0; a < laser.arms; a++) {
        const beamAngle = laser.angle + a * armStep;
        const diff = normalizeAngleDiff(botAngle, beamAngle);
        // Check if beam is sweeping toward the bot and within ~0.26s of impact
        const timeToHit = laser.speed !== 0 ? diff / laser.speed : 999;
        if (timeToHit > -0.04 && timeToHit < 0.28) {
          mask |= IN_JUMP;
          break;
        }
      }
    }
  }

  // 5. Opportunistic Rival Bump (when close and facing a rival near a gap)
  if (bot.aiAggression > 0.65 && bot.diveCooldown <= 0 && bot.grounded && curTileState !== 2) {
    for (let i = 0; i < allPlayers.length; i++) {
      const rival = allPlayers[i];
      if (!rival.alive || rival.id === bot.id || rival.layer !== layer) continue;
      const rdx = rival.x - bot.x;
      const rdy = rival.y - bot.y;
      const rDist = Math.hypot(rdx, rdy);
      if (rDist > 26 && rDist < 76 && Math.abs(rival.z - bot.z) < 20) {
        // Only dive-bump if landing area behind rival isn't guaranteed instant void
        const aheadIdx = getTileIndexAtWorld(rival.x + (rdx / rDist) * 28, rival.y + (rdy / rDist) * 28);
        if (aheadIdx >= 0 && tileStates[layerOffset + aheadIdx] !== 2) {
          mask &= ~(IN_LEFT | IN_RIGHT | IN_UP | IN_DOWN);
          if (rdx < -5) mask |= IN_LEFT;
          else if (rdx > 5) mask |= IN_RIGHT;
          if (rdy < -5) mask |= IN_UP;
          else if (rdy > 5) mask |= IN_DOWN;
          mask |= IN_DIVE;
          break;
        }
      }
    }
  }

  return mask;
}
