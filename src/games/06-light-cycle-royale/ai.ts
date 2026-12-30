import { buildOccupancyGrid } from './geometry';
import {
  DIR_DX,
  DIR_DY,
  turnLeft,
  turnRight,
  type CycleState,
  type Dir,
  type SimulationState
} from './types';

export interface BotDecision {
  dir: Dir;
  boost: boolean;
  jump: boolean;
}

const MAX_FLOOD_NODES = 340;
const DIRS: readonly Dir[] = [0, 1, 2, 3];

// Reusable BFS scratch arrays to keep 9-bot AI allocation-free at 60Hz
let cachedSize = 0;
let visitedStamp: Int32Array = new Int32Array(0);
let stampCounter = 1;
const bfsQueue = new Int32Array(4096);

function ensureScratch(size: number): void {
  if (size > cachedSize) {
    cachedSize = size;
    visitedStamp = new Int32Array(size);
    stampCounter = 1;
  }
}

function nextStamp(): number {
  stampCounter++;
  if (stampCounter > 2_000_000_000) {
    visitedStamp.fill(0);
    stampCounter = 1;
  }
  return stampCounter;
}

function rayClearDistance(
  grid: Uint8Array,
  w: number,
  arenaW: number,
  arenaH: number,
  sx: number,
  sy: number,
  dir: Dir,
  maxSteps = 40
): number {
  const dx = DIR_DX[dir];
  const dy = DIR_DY[dir];
  let cx = sx;
  let cy = sy;
  for (let step = 1; step <= maxSteps; step++) {
    cx += dx;
    cy += dy;
    if (cx <= 0 || cx >= arenaW || cy <= 0 || cy >= arenaH) return step - 1;
    if (grid[cy * w + cx] !== 0) return step - 1;
  }
  return maxSteps;
}

/**
 * Flood-fill open-space count with Voronoi awareness:
 * counts free cells reachable from (sx, sy) while slightly discounting cells
 * closer to any living enemy head than to this bot.
 */
function scoreFloodVoronoi(
  grid: Uint8Array,
  w: number,
  arenaW: number,
  arenaH: number,
  sx: number,
  sy: number,
  enemies: CycleState[]
): { area: number; owned: number; exits: number } {
  if (sx <= 0 || sx >= arenaW || sy <= 0 || sy >= arenaH) {
    return { area: 0, owned: 0, exits: 0 };
  }
  const startIdx = sy * w + sx;
  if (grid[startIdx] !== 0) {
    return { area: 0, owned: 0, exits: 0 };
  }

  const stamp = nextStamp();
  let head = 0;
  let tail = 0;
  visitedStamp[startIdx] = stamp;
  bfsQueue[tail++] = startIdx;

  let area = 0;
  let owned = 0;
  let exits = 0;

  while (head < tail && area < MAX_FLOOD_NODES) {
    const idx = bfsQueue[head++];
    const cx = idx % w;
    const cy = (idx - cx) / w;
    area++;

    // Fast Voronoi ownership test against living rivals
    const myDist = Math.abs(cx - sx) + Math.abs(cy - sy);
    let iOwn = true;
    for (let e = 0; e < enemies.length; e++) {
      const en = enemies[e];
      const ed = Math.abs(cx - en.x) + Math.abs(cy - en.y);
      if (ed < myDist) {
        iOwn = false;
        break;
      }
    }
    if (iOwn) owned++;

    let localFree = 0;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DIR_DX[d];
      const ny = cy + DIR_DY[d];
      if (nx <= 0 || nx >= arenaW || ny <= 0 || ny >= arenaH) continue;
      const nIdx = ny * w + nx;
      if (grid[nIdx] === 0) {
        localFree++;
        if (visitedStamp[nIdx] !== stamp && tail < bfsQueue.length) {
          visitedStamp[nIdx] = stamp;
          bfsQueue[tail++] = nIdx;
        }
      }
    }
    if (localFree >= 2) exits++;
  }

  return { area, owned, exits };
}

/**
 * Counts adjacent enemy walls along a cell (used to encourage smart slipstream grazing
 * when safe and low on energy!).
 */
function hasSafeSlipWall(
  grid: Uint8Array,
  w: number,
  arenaW: number,
  arenaH: number,
  x: number,
  y: number,
  dir: Dir
): boolean {
  const perpL = turnLeft(dir);
  const perpR = turnRight(dir);
  for (let dist = 1; dist <= 2; dist++) {
    const lx = x + DIR_DX[perpL] * dist;
    const ly = y + DIR_DY[perpL] * dist;
    if (lx > 0 && lx < arenaW && ly > 0 && ly < arenaH && grid[ly * w + lx] === 1) {
      return true;
    }
    const rx = x + DIR_DX[perpR] * dist;
    const ry = y + DIR_DY[perpR] * dist;
    if (rx > 0 && rx < arenaW && ry > 0 && ry < arenaH && grid[ry * w + rx] === 1) {
      return true;
    }
  }
  return false;
}

/**
 * Tactical AI controller with:
 * - Flood-fill & Voronoi territory heuristic (avoids self-trapping)
 * - Aggressive cut-off detection across enemy fronts
 * - Endless Tail energy orb pursuit
 * - Smart Slipstream & Turbo Boost usage
 * - Emergency Phase-Jump escape over deadly single-line traps
 */
export function computeBotDecision(sim: SimulationState, bot: CycleState): BotDecision {
  const { arenaW, arenaH, settings, cycles } = sim;
  const w = arenaW + 1;
  ensureScratch(w * (arenaH + 1));

  // Don't switch while airborne; keep steady straight trajectory
  if (bot.jumpTimer > 0) {
    return { dir: bot.dir, boost: bot.boosting, jump: false };
  }

  const grid = buildOccupancyGrid(arenaW, arenaH, cycles, bot, settings.mode);
  const bx = Math.max(1, Math.min(arenaW - 1, Math.round(bot.nextCommitX)));
  const by = Math.max(1, Math.min(arenaH - 1, Math.round(bot.nextCommitY)));

  const enemies: CycleState[] = [];
  for (let i = 0; i < cycles.length; i++) {
    const c = cycles[i];
    if (!c.alive || c.idx === bot.idx) continue;
    if (settings.mode === 'Team Ribbons' && c.team === bot.team) continue;
    enemies.push(c);
  }

  const candidates: Dir[] = [bot.dir, turnLeft(bot.dir), turnRight(bot.dir)];
  let bestDir: Dir = bot.dir;
  let bestScore = -1e9;
  let bestRay = 0;
  let bestArea = 0;
  let shouldBoost = false;

  // Slightly vary personality per bot idx so fights look dynamic and alive
  const aggression = 0.65 + ((bot.idx * 37) % 10) * 0.08;
  const straightBias = 14 + ((bot.idx * 17) % 8);

  for (let i = 0; i < candidates.length; i++) {
    const d = candidates[i];
    const nx = bx + DIR_DX[d];
    const ny = by + DIR_DY[d];
    const ray = rayClearDistance(grid, w, arenaW, arenaH, bx, by, d, 36);

    if (ray === 0) {
      // Immediate death candidate
      const score = -50000 - (d === bot.dir ? 0 : 1);
      if (score > bestScore) {
        bestScore = score;
        bestDir = d;
        bestRay = 0;
        bestArea = 0;
      }
      continue;
    }

    const flood = scoreFloodVoronoi(grid, w, arenaW, arenaH, nx, ny, enemies);
    let score = flood.area * 2.8 + flood.owned * 4.1 + flood.exits * 0.7 + Math.min(ray, 20) * 5.2;

    // Slight smoothness bias so bots carve dramatic straight Tron walls instead of jittering
    if (d === bot.dir) score += straightBias;

    // Strongly penalize tight enclosed pockets
    if (flood.area < 28) score -= (28 - flood.area) * 40;
    else if (flood.area < 65) score -= (65 - flood.area) * 10;

    // Aggressive cut-off: reward moving across the path in front of a nearby rival!
    let cutBonus = 0;
    for (let e = 0; e < enemies.length; e++) {
      const en = enemies[e];
      const distToEnemy = Math.hypot(nx - en.x, ny - en.y);
      if (distToEnemy < 2.2) {
        // Avoid accidental head-on suicides unless clearly dominating
        score -= 220;
      } else if (distToEnemy < 16) {
        const predX = en.x + DIR_DX[en.dir] * Math.min(10, distToEnemy * 0.8);
        const predY = en.y + DIR_DY[en.dir] * Math.min(10, distToEnemy * 0.8);
        const dPredNow = Math.hypot(bx - predX, by - predY);
        const dPredNext = Math.hypot(nx - predX, ny - predY);
        if (dPredNext < dPredNow && ray >= 5 && flood.area > 70) {
          cutBonus = Math.max(cutBonus, (18 - distToEnemy) * 6.5 * aggression);
        }
      }
    }
    score += cutBonus;

    // Wall proximity awareness: avoid hugging outer rim with no escape,
    // but slightly favor safe slipstream drafting if energy is low.
    if (nx <= 2 || nx >= arenaW - 2 || ny <= 2 || ny >= arenaH - 2) {
      score -= 18;
    } else if (bot.energy < 55 && ray >= 7 && hasSafeSlipWall(grid, w, arenaW, arenaH, nx, ny, d)) {
      score += 22;
    }

    // Endless Tail mode: steer cleanly toward reachable Energy Orbs!
    if (settings.mode === 'Endless Tail' && sim.orbs.length > 0 && flood.area > 55) {
      let bestOrbGain = 0;
      for (let o = 0; o < sim.orbs.length; o++) {
        const orb = sim.orbs[o];
        const dNow = Math.hypot(bx - orb.x, by - orb.y);
        const dNext = Math.hypot(nx - orb.x, ny - orb.y);
        if (dNext < dNow && dNow < 30) {
          bestOrbGain = Math.max(bestOrbGain, (32 - dNow) * 5.2);
        }
      }
      score += bestOrbGain;
    }

    // Tiny deterministic noise to break ties naturally
    score += (((sim.tick * 13 + bot.idx * 29 + d * 7) % 11) - 5) * 0.6;

    if (score > bestScore) {
      bestScore = score;
      bestDir = d;
      bestRay = ray;
      bestArea = flood.area;
      shouldBoost =
        bot.energy > 35 &&
        ray >= 9 &&
        flood.area > 90 &&
        (cutBonus > 42 || (settings.mode === 'Hyper Speed' && bot.energy > 65));
    }
  }

  // Emergency Phase-Jump escape!
  // If all 3 moves are doomed OR our best reachable area is critically trapped, check if jumping straight ahead lands in huge open space.
  let shouldJump = false;
  if (
    settings.phaseJumps &&
    bot.jumpsLeft > 0 &&
    bot.jumpCooldown <= 0 &&
    (bestRay <= 2 || bestArea < 24)
  ) {
    const jumpDist = Math.round(settings.baseSpeed * settings.jumpDurationSec);
    // Test straight ahead and perpendicular directions for a clean jump landing
    for (const testDir of [bestDir, bot.dir, turnLeft(bot.dir), turnRight(bot.dir)]) {
      for (let dOff = 0; dOff <= 2; dOff++) {
        const dist = Math.max(4, jumpDist + dOff);
        const lx = bx + DIR_DX[testDir] * dist;
        const ly = by + DIR_DY[testDir] * dist;
        if (lx <= 1 || lx >= arenaW - 1 || ly <= 1 || ly >= arenaH - 1) continue;
        if (grid[ly * w + lx] !== 0) continue;
        const landFlood = scoreFloodVoronoi(grid, w, arenaW, arenaH, lx, ly, enemies);
        if (landFlood.area > Math.max(bestArea + 40, 55)) {
          bestDir = testDir;
          shouldJump = true;
          shouldBoost = false;
          break;
        }
      }
      if (shouldJump) break;
    }
  }

  // Prevent accidentally returning opposite dir
  if (bestDir === ((bot.dir + 2) & 3)) {
    bestDir = DIRS[bot.dir];
  }

  return { dir: bestDir, boost: shouldBoost, jump: shouldJump };
}
