import { clamp } from './arena';
import {
  CLASSIC_HALF_H,
  CLASSIC_HALF_W,
  CLASSIC_MALLET_R,
  POLY_PADDLE_INSET,
  type ClientInputState,
  type PolygonEdge
} from './types';

export interface AiPuckView {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

export interface AiPlayerView {
  id: string;
  slotIndex: number;
  x: number;
  y: number;
  slide: number;
  paddleHalfLen: number;
  smashCooldown: number;
  aiSeed: number;
}

export function computeClassicAiInput(
  player: AiPlayerView,
  pucks: AiPuckView[],
  timeSec: number
): ClientInputState {
  const isLeft = player.slotIndex === 0;
  const homeX = isLeft ? -CLASSIC_HALF_W + 108 : CLASSIC_HALF_W - 108;
  const minX = isLeft ? -CLASSIC_HALF_W + CLASSIC_MALLET_R + 10 : CLASSIC_MALLET_R + 12;
  const maxX = isLeft ? -CLASSIC_MALLET_R - 12 : CLASSIC_HALF_W - CLASSIC_MALLET_R - 10;

  // Choose the most threatening puck
  let bestPuck: AiPuckView | null = null;
  let bestScore = -Infinity;

  for (const p of pucks) {
    const headingTowardMe = isLeft ? p.vx < -25 : p.vx > 25;
    const distToGoal = isLeft ? p.x - -CLASSIC_HALF_W : CLASSIC_HALF_W - p.x;
    const inMyHalf = isLeft ? p.x < 40 : p.x > -40;
    const score = (headingTowardMe ? 650 : 0) + (inMyHalf ? 420 : 0) - distToGoal * 0.8;
    if (score > bestScore) {
      bestScore = score;
      bestPuck = p;
    }
  }

  let targetX = homeX;
  let targetY = Math.sin(timeSec * 1.9 + player.aiSeed) * 44;
  let smash = false;

  if (bestPuck) {
    const inMyHalf = isLeft ? bestPuck.x < 18 : bestPuck.x > -18;
    const headingTowardMe = isLeft ? bestPuck.vx < -20 : bestPuck.vx > 20;

    if (inMyHalf) {
      // Predict slightly ahead and strike toward opponent goal
      const lead = 0.085;
      const predX = bestPuck.x + bestPuck.vx * lead;
      const predY = clamp(bestPuck.y + bestPuck.vy * lead, -CLASSIC_HALF_H + 46, CLASSIC_HALF_H - 46);

      // Don't accidentally own-goal if puck is behind us
      const puckBehind = isLeft ? bestPuck.x < player.x - 12 : bestPuck.x > player.x + 12;
      if (puckBehind) {
        targetX = homeX;
        targetY = predY + (predY >= 0 ? -58 : 58);
      } else {
        targetX = clamp(predX + (isLeft ? 16 : -16), minX, maxX);
        targetY = predY;
        const dist = Math.hypot(bestPuck.x - player.x, bestPuck.y - player.y);
        if (dist < 115 && player.smashCooldown <= 0 && Math.sin(timeSec * 3.1 + player.aiSeed) > -0.25) {
          smash = true;
        }
      }
    } else if (headingTowardMe) {
      // Predict Y intercept at homeX with 1 bounce reflection off top/bottom rails
      const vxAbs = Math.max(80, Math.abs(bestPuck.vx));
      const tHit = clamp(Math.abs(homeX - bestPuck.x) / vxAbs, 0, 1.1);
      let py = bestPuck.y + bestPuck.vy * tHit;
      const wallLim = CLASSIC_HALF_H - bestPuck.r;
      if (py > wallLim) py = wallLim - (py - wallLim);
      if (py < -wallLim) py = -wallLim + (-wallLim - py);
      targetX = homeX;
      targetY = clamp(py + Math.sin(timeSec * 4.2 + player.aiSeed) * 14, -CLASSIC_HALF_H + 62, CLASSIC_HALF_H - 62);
    } else {
      // Guard center-ish crease
      targetX = homeX + (isLeft ? 28 : -28);
      targetY = clamp(bestPuck.y * 0.45, -140, 140);
    }
  }

  return {
    mx: clamp(targetX, minX, maxX),
    my: clamp(targetY, -CLASSIC_HALF_H + CLASSIC_MALLET_R + 8, CLASSIC_HALF_H - CLASSIC_MALLET_R - 8),
    pm: true,
    ax: 0,
    ay: 0,
    sm: smash,
    seq: 0
  };
}

export function computePolygonAiInput(
  player: AiPlayerView,
  edge: PolygonEdge,
  pucks: AiPuckView[],
  timeSec: number
): ClientInputState {
  let bestThreat: { puck: AiPuckView; t: number; tang: number; distIn: number } | null = null;
  let bestScore = -Infinity;

  for (const p of pucks) {
    const rx = p.x - edge.mx;
    const ry = p.y - edge.my;
    const distIn = rx * edge.nx + ry * edge.ny;
    const tang = rx * edge.tx + ry * edge.ty;
    const vOut = -(p.vx * edge.nx + p.vy * edge.ny); // positive if moving toward our wall

    let t = 999;
    let predictedTang = tang;
    if (vOut > 25 && distIn > 0) {
      t = Math.max(0, (distIn - POLY_PADDLE_INSET) / vOut);
      if (t < 2.2) {
        predictedTang = tang + (p.vx * edge.tx + p.vy * edge.ty) * t;
      }
    }

    const threatScore =
      (vOut > 25 ? 700 / (0.25 + t) : 0) +
      Math.max(0, 320 - distIn) * 1.15 -
      Math.abs(predictedTang) * 0.35;

    if (threatScore > bestScore) {
      bestScore = threatScore;
      bestThreat = { puck: p, t, tang: predictedTang, distIn };
    }
  }

  const maxSlide = Math.max(10, edge.length * 0.5 - player.paddleHalfLen - 12);
  let targetSlide = Math.sin(timeSec * 1.7 + player.aiSeed) * (maxSlide * 0.28);
  let smash = false;

  if (bestThreat) {
    // Slight human-like wobble so AI is reactive and fun without being impossible
    const wobble = Math.sin(timeSec * 5.3 + player.aiSeed * 2.1) * 12;
    targetSlide = clamp(bestThreat.tang + wobble, -maxSlide, maxSlide);

    const alignErr = Math.abs(bestThreat.tang - player.slide);
    if (
      player.smashCooldown <= 0 &&
      bestThreat.distIn < POLY_PADDLE_INSET + 72 &&
      bestThreat.distIn > 8 &&
      alignErr < player.paddleHalfLen + 14 &&
      bestThreat.t < 0.24
    ) {
      smash = true;
    }
  }

  // Convert targetSlide back to world pointer coords along the edge
  const wx = edge.mx + edge.tx * targetSlide;
  const wy = edge.my + edge.ty * targetSlide;

  return {
    mx: wx,
    my: wy,
    pm: true,
    ax: 0,
    ay: 0,
    sm: smash,
    seq: 0
  };
}
