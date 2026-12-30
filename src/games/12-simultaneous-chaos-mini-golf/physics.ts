import {
  BALL_RADIUS,
  MAX_PUTT_SPEED,
  MIN_PUTT_POWER,
  WORLD_H,
  WORLD_W,
  type ActiveGluePatch,
  type ActivePowerUpOrb,
  type BallState,
  type HoleDefinition,
  type MovingWallDef,
  type SimEvent,
  type WallSegment,
  type WindmillDef
} from './types';

export const GRAVITY_Z = 620;
const JUMP_HOP_VZ = 230;
const BASE_DRAG = 1.38; // exponential-ish friction factor on standard turf
const FAST_DRAG = 0.58;
const SAND_DRAG = 4.6;
const ICE_DRAG = 0.28;
const GLUE_DRAG = 5.8;
const BASE_LINEAR_DECEL = 42;
const FAST_LINEAR_DECEL = 24;
const SAND_LINEAR_DECEL = 150;
const ICE_LINEAR_DECEL = 18;
const GLUE_LINEAR_DECEL = 165;
const REST_SPEED_THRESHOLD = 14.0;
const REST_TIME_NEEDED = 0.14;
const SINK_MAX_SPEED = 430;
const LOW_WALL_CLEAR_Z = 9;
const HIGH_WALL_CLEAR_Z = 24;

export interface ComputedMovingWall {
  def: MovingWallDef;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  vx: number;
  vy: number;
}

export interface ComputedWindmillBlade {
  wm: WindmillDef;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  angle: number;
  angularVel: number;
}

export function getMovingWalls(hole: HoleDefinition, worldTime: number): ComputedMovingWall[] {
  return hole.movingWalls.map((def) => {
    const s = Math.sin(worldTime * def.speed + def.phase);
    const c = Math.cos(worldTime * def.speed + def.phase);
    const off = (s + 1) * 0.5; // 0..1 smooth oscillation
    const vScale = c * def.speed * 0.5;
    return {
      def,
      x1: def.x1 + def.dx * off,
      y1: def.y1 + def.dy * off,
      x2: def.x2 + def.dx * off,
      y2: def.y2 + def.dy * off,
      vx: def.dx * vScale,
      vy: def.dy * vScale
    };
  });
}

export function getWindmillBlades(hole: HoleDefinition, worldTime: number): ComputedWindmillBlade[] {
  const out: ComputedWindmillBlade[] = [];
  for (const wm of hole.windmills) {
    const baseAngle = wm.phase + worldTime * wm.speed;
    for (let i = 0; i < wm.bladeCount; i++) {
      const angle = baseAngle + (i * Math.PI * 2) / wm.bladeCount;
      out.push({
        wm,
        x1: wm.x,
        y1: wm.y,
        x2: wm.x + Math.cos(angle) * wm.bladeLength,
        y2: wm.y + Math.sin(angle) * wm.bladeLength,
        angle,
        angularVel: wm.speed
      });
    }
  }
  return out;
}

export function pointInRoundedRect(
  px: number,
  py: number,
  x: number,
  y: number,
  w: number,
  h: number,
  pad = 0
): boolean {
  return px >= x - pad && px <= x + w + pad && py >= y - pad && py <= y + h + pad;
}

export function isOnAnyFloor(hole: HoleDefinition, px: number, py: number, pad = 2): boolean {
  for (const f of hole.floors) {
    if (pointInRoundedRect(px, py, f.x, f.y, f.w, f.h, pad)) return true;
  }
  return false;
}

export function getHazardAt(hole: HoleDefinition, px: number, py: number): 'water' | 'lava' | 'chasm' | null {
  for (const hz of hole.hazards) {
    if (pointInRoundedRect(px, py, hz.x, hz.y, hz.w, hz.h, -3)) {
      return hz.type;
    }
  }
  if (!isOnAnyFloor(hole, px, py, 4)) {
    return hole.course === 'Volcano Foundry' ? 'lava' : hole.course === 'Skyline Rooftop' ? 'chasm' : 'water';
  }
  return null;
}

function closestPointOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { cx: number; cy: number; t: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { cx: x1, cy: y1, t: 0 };
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return { cx: x1 + dx * t, cy: y1 + dy * t, t };
}

function resolveSegmentCollision(
  b: { x: number; y: number; vx: number; vy: number; cubeTimer?: number; cubeAngle?: number },
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  restitution: number,
  segVx = 0,
  segVy = 0
): { hit: boolean; nx: number; ny: number; impactSpeed: number } {
  const { cx, cy } = closestPointOnSegment(b.x, b.y, x1, y1, x2, y2);
  let dx = b.x - cx;
  let dy = b.y - cy;
  const distSq = dx * dx + dy * dy;
  const minDist = BALL_RADIUS + thickness * 0.5;
  if (distSq >= minDist * minDist) return { hit: false, nx: 0, ny: 0, impactSpeed: 0 };

  let dist = Math.sqrt(distSq);
  if (dist < 1e-4) {
    // Fallback to perpendicular normal
    const sdx = x2 - x1;
    const sdy = y2 - y1;
    const slen = Math.hypot(sdx, sdy) || 1;
    dx = -sdy / slen;
    dy = sdx / slen;
    dist = 1;
  }
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;
  b.x += nx * (overlap + 0.08);
  b.y += ny * (overlap + 0.08);

  const relVx = b.vx - segVx;
  const relVy = b.vy - segVy;
  const vn = relVx * nx + relVy * ny;
  if (vn < 0) {
    const isCube = (b.cubeTimer ?? 0) > 0;
    const effRest = isCube ? Math.min(1.02, restitution * 1.12) : restitution;
    b.vx -= (1 + effRest) * vn * nx;
    b.vy -= (1 + effRest) * vn * ny;
    // Cube ball erratic tumble kick!
    if (isCube) {
      const tangKick = (Math.sin((b.cubeAngle ?? 0) * 3.1) * 0.28) * Math.abs(vn);
      b.vx += -ny * tangKick;
      b.vy += nx * tangKick;
    }
    return { hit: true, nx, ny, impactSpeed: Math.abs(vn) };
  }
  return { hit: false, nx, ny, impactSpeed: 0 };
}

export function applyPuttImpulse(b: BallState, dirX: number, dirY: number, power: number): boolean {
  if (b.finished || !b.atRest || b.puttCooldown > 0) return false;
  const clamped = Math.max(0, Math.min(1, power));
  if (clamped < MIN_PUTT_POWER) return false;
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-4) return false;

  // Store safe reset point right before stroking!
  b.lastSafeX = b.x;
  b.lastSafeY = b.y;

  // Slightly non-linear feel curve: soft taps feel super precise, full power rips!
  const curvedPower = Math.pow(clamped, 1.18);
  const speed = MAX_PUTT_SPEED * curvedPower * (b.glueTimer > 0 ? 0.56 : 1);
  b.vx = (dirX / len) * speed;
  b.vy = (dirY / len) * speed;
  b.atRest = false;
  b.restElapsed = 0;
  b.strokes += 1;
  b.puttCooldown = 0.16;
  return true;
}

export function triggerJumpHop(b: BallState): boolean {
  if (b.z > 2 || b.jumpCooldown > 0) return false;
  b.vz = JUMP_HOP_VZ;
  b.z = 1;
  b.jumpCooldown = 0.45;
  b.atRest = false;
  b.restElapsed = 0;
  return true;
}

export interface PhysicsStepParams {
  hole: HoleDefinition;
  balls: BallState[];
  orbs: ActivePowerUpOrb[];
  glues: ActiveGluePatch[];
  collisionsEnabled: boolean;
  powerupsEnabled: boolean;
  dt: number; // outer fixed dt (1/60)
  worldTime: number;
  holeTimeMs: number;
  substeps: number;
  emit: (ev: Omit<SimEvent, 'id'>) => void;
  onBallSink: (ball: BallState) => void;
}

export function stepPhysics(params: PhysicsStepParams): void {
  const {
    hole,
    balls,
    orbs,
    glues,
    collisionsEnabled,
    powerupsEnabled,
    dt,
    worldTime,
    substeps,
    emit,
    onBallSink
  } = params;

  const subDt = dt / substeps;

  // Update glue TTLs
  for (let i = glues.length - 1; i >= 0; i--) {
    glues[i].ttl -= dt;
    if (glues[i].ttl <= 0) glues.splice(i, 1);
  }

  // Update power-up orb respawn timers
  for (const orb of orbs) {
    if (orb.respawnTimer > 0) {
      orb.respawnTimer = Math.max(0, orb.respawnTimer - dt);
    }
  }

  // Decrement per-ball timers
  for (const b of balls) {
    if (b.glueTimer > 0) b.glueTimer = Math.max(0, b.glueTimer - dt);
    if (b.cubeTimer > 0) b.cubeTimer = Math.max(0, b.cubeTimer - dt);
    if (b.magnetTimer > 0) b.magnetTimer = Math.max(0, b.magnetTimer - dt);
    if (b.portalCooldown > 0) b.portalCooldown = Math.max(0, b.portalCooldown - dt);
    if (b.jumpCooldown > 0) b.jumpCooldown = Math.max(0, b.jumpCooldown - dt);
    if (b.puttCooldown > 0) b.puttCooldown = Math.max(0, b.puttCooldown - dt);
  }

  for (let s = 0; s < substeps; s++) {
    const tNow = worldTime + subDt * s;
    const movingWalls = getMovingWalls(hole, tNow);
    const blades = getWindmillBlades(hole, tNow);

    // 1. Integrate forces & motion per ball
    for (const b of balls) {
      if (b.finished) continue;

      // Vertical jump integration
      const airborne = b.z > 0.05 || b.vz > 0;
      if (airborne) {
        b.vz -= GRAVITY_Z * subDt;
        b.z += b.vz * subDt;
        if (b.z <= 0) {
          b.z = 0;
          if (Math.abs(b.vz) > 105) {
            b.vz = -b.vz * 0.28; // Subtle crisp turf bounce on landing
          } else {
            b.vz = 0;
          }
        }
      }

      // Apply ground surface effects only when grounded
      let drag = BASE_DRAG;
      let linearDecel = BASE_LINEAR_DECEL;
      if (b.z <= 1.5) {
        if (b.glueTimer > 0) {
          drag = GLUE_DRAG;
          linearDecel = GLUE_LINEAR_DECEL;
        }

        // Check active player glue patches
        for (const gp of glues) {
          if (gp.ownerId === b.id) continue;
          if (Math.hypot(b.x - gp.x, b.y - gp.y) <= gp.r) {
            drag = Math.max(drag, GLUE_DRAG);
            linearDecel = Math.max(linearDecel, GLUE_LINEAR_DECEL);
            b.glueTimer = Math.max(b.glueTimer, 0.35);
          }
        }

        for (const surf of hole.surfaces) {
          if (!pointInRoundedRect(b.x, b.y, surf.x, surf.y, surf.w, surf.h, 0)) continue;
          if (surf.type === 'fast') {
            drag = Math.min(drag, FAST_DRAG);
            linearDecel = Math.min(linearDecel, FAST_LINEAR_DECEL);
          } else if (surf.type === 'sand') {
            drag = Math.max(drag, SAND_DRAG);
            linearDecel = Math.max(linearDecel, SAND_LINEAR_DECEL);
          } else if (surf.type === 'ice') {
            drag = Math.min(drag, ICE_DRAG);
            linearDecel = Math.min(linearDecel, ICE_LINEAR_DECEL);
          } else if (surf.type === 'conveyor') {
            const ang = surf.angle ?? 0;
            const force = surf.force ?? 340;
            b.vx += Math.cos(ang) * force * subDt;
            b.vy += Math.sin(ang) * force * subDt;
            drag = Math.min(drag, 1.05);
            linearDecel = 14;
            if (!b.atRest || Math.hypot(b.vx, b.vy) > 22) {
              b.atRest = false;
              b.restElapsed = 0;
            }
          }
        }
      } else {
        drag = 0.22; // Minimal air drag during hops!
        linearDecel = 4;
      }

      // Crosswind zones deflect rolling or airborne balls (never soft-lock a stopped ball against a wall!)
      const preWindSpd = Math.hypot(b.vx, b.vy);
      if (preWindSpd > 18 || b.z > 1) {
        for (const wz of hole.winds) {
          if (pointInRoundedRect(b.x, b.y, wz.x, wz.y, wz.w, wz.h, 0)) {
            const mult = b.z > 2 ? 1.25 : 1.0;
            b.vx += wz.fx * mult * subDt;
            b.vy += wz.fy * mult * subDt;
          }
        }
      }

      // Magnet Cup gentle steering toward hole!
      if (b.magnetTimer > 0 && b.z <= 8) {
        const toX = hole.cup.x - b.x;
        const toY = hole.cup.y - b.y;
        const d = Math.hypot(toX, toY);
        if (d > 4 && d < 320) {
          const pull = 310 + (1 - d / 320) * 380;
          b.vx += (toX / d) * pull * subDt;
          b.vy += (toY / d) * pull * subDt;
        }
      }

      // Integrate velocity (exponential + linear Coulomb rolling resistance for crisp stops)
      const damp = Math.exp(-drag * subDt);
      b.vx *= damp;
      b.vy *= damp;
      let spd = Math.hypot(b.vx, b.vy);
      if (spd > 0.01 && linearDecel > 0) {
        const nextSpd = Math.max(0, spd - linearDecel * subDt);
        const ratio = nextSpd / spd;
        b.vx *= ratio;
        b.vy *= ratio;
        spd = nextSpd;
      }

      // Clamp maximum chaotic speed to keep gameplay crisp & readable
      if (spd > 960) {
        b.vx = (b.vx / spd) * 960;
        b.vy = (b.vy / spd) * 960;
      }

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;

      // Cube tumble spin
      if (b.cubeTimer > 0) {
        b.cubeAngle += (spd * 0.032 + 1.2) * subDt;
      }

      // Static walls
      for (const w of hole.walls) {
        const clearH = w.low ? LOW_WALL_CLEAR_Z : HIGH_WALL_CLEAR_Z;
        if (b.z >= clearH) continue;
        const res = resolveSegmentCollision(
          b,
          w.x1,
          w.y1,
          w.x2,
          w.y2,
          w.thickness ?? 12,
          w.restitution ?? 0.84
        );
        if (res.hit && res.impactSpeed > 65 && s === 0) {
          emit({ kind: 'wall', x: b.x - res.nx * BALL_RADIUS, y: b.y - res.ny * BALL_RADIUS, intensity: Math.min(1, res.impactSpeed / 550) });
        }
      }

      // Moving doors / pistons
      for (const mw of movingWalls) {
        const clearH = mw.def.low ? LOW_WALL_CLEAR_Z : HIGH_WALL_CLEAR_Z;
        if (b.z >= clearH) continue;
        const res = resolveSegmentCollision(
          b,
          mw.x1,
          mw.y1,
          mw.x2,
          mw.y2,
          mw.def.thickness,
          mw.def.restitution ?? 0.92,
          mw.vx,
          mw.vy
        );
        if (res.hit) {
          b.atRest = false;
          b.restElapsed = 0;
          if (res.impactSpeed > 55) {
            emit({ kind: 'windmill', x: b.x, y: b.y, intensity: Math.min(1, res.impactSpeed / 480) });
          }
        }
      }

      // Windmill rotating blades
      for (const bl of blades) {
        if (b.z >= 26) continue;
        const cp = closestPointOnSegment(b.x, b.y, bl.x1, bl.y1, bl.x2, bl.y2);
        const rx = cp.cx - bl.wm.x;
        const ry = cp.cy - bl.wm.y;
        const bvx = -bl.angularVel * ry;
        const bvy = bl.angularVel * rx;
        const res = resolveSegmentCollision(b, bl.x1, bl.y1, bl.x2, bl.y2, bl.wm.bladeWidth, 0.96, bvx, bvy);
        if (res.hit) {
          b.atRest = false;
          b.restElapsed = 0;
          if (res.impactSpeed > 45) {
            emit({ kind: 'windmill', x: cp.cx, y: cp.cy, intensity: Math.min(1, res.impactSpeed / 460) });
          }
        }
      }

      // Pinball bumpers
      for (const bp of hole.bumpers) {
        if (b.z >= 26) continue;
        const dx = b.x - bp.x;
        const dy = b.y - bp.y;
        const dSq = dx * dx + dy * dy;
        const minD = BALL_RADIUS + bp.r;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq) || 0.001;
          const nx = dx / d;
          const ny = dy / d;
          b.x = bp.x + nx * (minD + 0.5);
          b.y = bp.y + ny * (minD + 0.5);
          const curSpd = Math.hypot(b.vx, b.vy);
          const kick = Math.max(curSpd * 1.08, bp.boost ?? 460);
          b.vx = nx * kick;
          b.vy = ny * kick;
          b.atRest = false;
          b.restElapsed = 0;
          emit({
            kind: 'bumper',
            x: bp.x + nx * bp.r,
            y: bp.y + ny * bp.r,
            color: bp.color ?? '#FACC15',
            intensity: Math.min(1, kick / 560)
          });
        }
      }

      // World outer safety clamp
      if (b.x < 16) { b.x = 16; b.vx = Math.abs(b.vx) * 0.7; }
      if (b.x > WORLD_W - 16) { b.x = WORLD_W - 16; b.vx = -Math.abs(b.vx) * 0.7; }
      if (b.y < 16) { b.y = 16; b.vy = Math.abs(b.vy) * 0.7; }
      if (b.y > WORLD_H - 16) { b.y = WORLD_H - 16; b.vy = -Math.abs(b.vy) * 0.7; }

      // Warp portals (preserve exit speed!)
      if (b.portalCooldown <= 0 && b.z < 18) {
        for (const pt of hole.portals) {
          const dA = Math.hypot(b.x - pt.ax, b.y - pt.ay);
          const dB = Math.hypot(b.x - pt.bx, b.y - pt.by);
          if (dA < pt.r + BALL_RADIUS * 0.35) {
            const speed = Math.max(180, Math.hypot(b.vx, b.vy));
            b.x = pt.bx + Math.cos(pt.bAngle) * (pt.r + BALL_RADIUS + 4);
            b.y = pt.by + Math.sin(pt.bAngle) * (pt.r + BALL_RADIUS + 4);
            b.vx = Math.cos(pt.bAngle) * speed;
            b.vy = Math.sin(pt.bAngle) * speed;
            b.portalCooldown = 0.52;
            emit({ kind: 'portal', x: pt.ax, y: pt.ay, color: pt.colorA, text: 'WARP!' });
            emit({ kind: 'portal', x: b.x, y: b.y, color: pt.colorB });
            break;
          } else if (dB < pt.r + BALL_RADIUS * 0.35) {
            const speed = Math.max(180, Math.hypot(b.vx, b.vy));
            b.x = pt.ax + Math.cos(pt.aAngle) * (pt.r + BALL_RADIUS + 4);
            b.y = pt.ay + Math.sin(pt.aAngle) * (pt.r + BALL_RADIUS + 4);
            b.vx = Math.cos(pt.aAngle) * speed;
            b.vy = Math.sin(pt.aAngle) * speed;
            b.portalCooldown = 0.52;
            emit({ kind: 'portal', x: pt.bx, y: pt.by, color: pt.colorB, text: 'WARP!' });
            emit({ kind: 'portal', x: b.x, y: b.y, color: pt.colorA });
            break;
          }
        }
      }

      // Jump pads
      if (b.jumpCooldown <= 0 && b.z <= 3) {
        for (const jp of hole.jumpPads) {
          if (Math.hypot(b.x - jp.x, b.y - jp.y) < jp.r) {
            b.vz = jp.vz;
            b.z = 2;
            b.vx = b.vx * 0.45 + (jp.boostX ?? 0);
            b.vy = b.vy * 0.45 + (jp.boostY ?? 0);
            b.jumpCooldown = 0.55;
            b.atRest = false;
            b.restElapsed = 0;
            emit({ kind: 'jump', x: jp.x, y: jp.y, text: 'BOOST!' });
            break;
          }
        }
      }

      // Power-up pickups
      if (powerupsEnabled && b.z < 20) {
        for (const orb of orbs) {
          if (orb.respawnTimer > 0) continue;
          if (Math.hypot(b.x - orb.x, b.y - orb.y) < BALL_RADIUS + 14) {
            if (!b.heldPowerUp) {
              b.heldPowerUp = orb.type;
              orb.respawnTimer = 6.5;
              emit({ kind: 'pickup', x: orb.x, y: orb.y, playerId: b.id, text: orb.type.toUpperCase() });
            }
          }
        }
      }

      // Cup capture check!
      const dxCup = hole.cup.x - b.x;
      const dyCup = hole.cup.y - b.y;
      const dCup = Math.hypot(dxCup, dyCup);
      const curSpd = Math.hypot(b.vx, b.vy);
      const effCupR = b.magnetTimer > 0 ? hole.cupRadius + 10 : hole.cupRadius;
      if (b.z <= 8) {
        if (dCup < effCupR + 9 && curSpd < SINK_MAX_SPEED) {
          // Gentle rim lip suction inside outer funnel
          const pull = (1 - dCup / (effCupR + 9)) * (b.magnetTimer > 0 ? 780 : 420);
          if (dCup > 1) {
            b.vx += (dxCup / dCup) * pull * subDt;
            b.vy += (dyCup / dCup) * pull * subDt;
          }
        }
        if (dCup < effCupR - 1 && (curSpd < SINK_MAX_SPEED || b.magnetTimer > 0)) {
          b.x = hole.cup.x;
          b.y = hole.cup.y;
          b.vx = 0;
          b.vy = 0;
          b.z = 0;
          b.vz = 0;
          b.finished = true;
          b.atRest = true;
          onBallSink(b);
          continue;
        }
      }

      // Water / Lava / Chasm hazard check (grounded only!)
      if (b.z <= 2) {
        const hz = getHazardAt(hole, b.x, b.y);
        if (hz) {
          emit({
            kind: hz === 'lava' ? 'lava' : 'splash',
            x: b.x,
            y: b.y,
            text: '+1',
            playerId: b.id
          });
          b.penalties += 1;
          b.strokes += 1;
          b.hazardsHit += 1;
          b.x = b.lastSafeX;
          b.y = b.lastSafeY;
          b.vx = 0;
          b.vy = 0;
          b.z = 0;
          b.vz = 0;
          b.atRest = true;
          b.restElapsed = REST_TIME_NEEDED;
          b.puttCooldown = 0.25;
        }
      }
    }

    // 2. Live Ball-on-Ball elastic collisions!
    if (collisionsEnabled) {
      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (a.finished || a.strokes === 0) continue; // Tee-box spawn protection!
        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          if (b.finished || b.strokes === 0) continue;
          // Ignore vertical pass-overs when one ball hopped cleanly overhead!
          if (Math.abs(a.z - b.z) > 16) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dSq = dx * dx + dy * dy;
          const minD = BALL_RADIUS * 2;
          if (dSq >= minD * minD || dSq < 1e-6) continue;

          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const ny = dy / d;
          // Add epsilon separation so touching balls never stay locked at 399.99999 < 400!
          const overlap = (minD - d) * 0.5 + 0.18;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const relNormal = rvx * nx + rvy * ny;
          if (relNormal >= -0.01) continue;

          const e = 0.94; // Punchy arcade elasticity
          const jImp = (-(1 + e) * relNormal) * 0.5;
          a.vx -= jImp * nx;
          a.vy -= jImp * ny;
          b.vx += jImp * nx;
          b.vy += jImp * ny;

          const impact = Math.abs(relNormal);
          if (impact > 8) {
            a.atRest = false;
            b.atRest = false;
            a.restElapsed = 0;
            b.restElapsed = 0;
          }

          if (impact > 45) {
            if (Math.hypot(a.vx, a.vy) >= Math.hypot(b.vx, b.vy)) {
              a.collisionsDealt += 1;
            } else {
              b.collisionsDealt += 1;
            }
            emit({
              kind: 'clack',
              x: (a.x + b.x) * 0.5,
              y: (a.y + b.y) * 0.5,
              intensity: Math.min(1, impact / 450),
              text: impact > 310 ? 'BONK!' : undefined
            });
          }
        }
      }
    }
  }

  // Update rest state + trails once per outer tick
  for (const b of balls) {
    if (b.finished) continue;
    const spd = Math.hypot(b.vx, b.vy);
    const onActiveConveyor = hole.surfaces.some(
      (s) => s.type === 'conveyor' && b.z <= 1.5 && pointInRoundedRect(b.x, b.y, s.x, s.y, s.w, s.h, 0)
    );
    const settleThreshold = onActiveConveyor ? 0.65 : REST_TIME_NEEDED;
    if (spd < REST_SPEED_THRESHOLD && b.z <= 0.6) {
      b.restElapsed += dt;
      if (b.restElapsed >= settleThreshold) {
        b.vx = 0;
        b.vy = 0;
        b.z = 0;
        b.vz = 0;
        b.atRest = true;
      }
    } else {
      b.restElapsed = 0;
      if (spd >= REST_SPEED_THRESHOLD + 4 || b.z > 1) {
        b.atRest = false;
      }
    }

    // Store subtle fading trail points
    const last = b.trail[b.trail.length - 1];
    if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 4.5 || Math.abs(b.z - last.z) > 3) {
      b.trail.push({ x: b.x, y: b.y, z: b.z });
      if (b.trail.length > 22) b.trail.shift();
    } else if (b.atRest && b.trail.length > 0) {
      b.trail.shift();
    }
  }
}

/** Simulates a crisp 1-bounce dotted trajectory preview using the actual wall/bumper geometry. */
export function simulateAimPreview(
  hole: HoleDefinition,
  startX: number,
  startY: number,
  dirX: number,
  dirY: number,
  power: number,
  isGlued: boolean
): { points: { x: number; y: number }[]; bouncedAt: { x: number; y: number } | null } {
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-4 || power < MIN_PUTT_POWER) return { points: [], bouncedAt: null };

  const curvedPower = Math.pow(Math.max(0, Math.min(1, power)), 1.18);
  const speed = MAX_PUTT_SPEED * curvedPower * (isGlued ? 0.56 : 1);
  const sim = { x: startX, y: startY, vx: (dirX / len) * speed, vy: (dirY / len) * speed };

  const points: { x: number; y: number }[] = [];
  let bounces = 0;
  let bouncedAt: { x: number; y: number } | null = null;
  const dt = 0.014;
  const maxSteps = 58;

  for (let i = 0; i < maxSteps; i++) {
    let drag = BASE_DRAG;
    for (const s of hole.surfaces) {
      if (!pointInRoundedRect(sim.x, sim.y, s.x, s.y, s.w, s.h, 0)) continue;
      if (s.type === 'fast') drag = Math.min(drag, FAST_DRAG);
      if (s.type === 'sand') drag = Math.max(drag, SAND_DRAG);
      if (s.type === 'ice') drag = Math.min(drag, ICE_DRAG);
      if (s.type === 'conveyor') {
        const ang = s.angle ?? 0;
        sim.vx += Math.cos(ang) * (s.force ?? 340) * dt;
        sim.vy += Math.sin(ang) * (s.force ?? 340) * dt;
      }
    }
    for (const wz of hole.winds) {
      if (pointInRoundedRect(sim.x, sim.y, wz.x, wz.y, wz.w, wz.h, 0)) {
        sim.vx += wz.fx * dt;
        sim.vy += wz.fy * dt;
      }
    }
    const damp = Math.exp(-drag * dt);
    sim.vx *= damp;
    sim.vy *= damp;
    sim.x += sim.vx * dt;
    sim.y += sim.vy * dt;

    // Wall check (stop after 1 bounce cleanly)
    let hitThisStep = false;
    for (const w of hole.walls as WallSegment[]) {
      const res = resolveSegmentCollision(sim, w.x1, w.y1, w.x2, w.y2, w.thickness ?? 12, w.restitution ?? 0.84);
      if (res.hit) {
        hitThisStep = true;
        break;
      }
    }
    if (!hitThisStep) {
      for (const bp of hole.bumpers) {
        const dx = sim.x - bp.x;
        const dy = sim.y - bp.y;
        const d = Math.hypot(dx, dy);
        if (d < BALL_RADIUS + bp.r) {
          const nx = dx / (d || 1);
          const ny = dy / (d || 1);
          sim.x = bp.x + nx * (BALL_RADIUS + bp.r + 0.5);
          sim.y = bp.y + ny * (BALL_RADIUS + bp.r + 0.5);
          const kick = Math.max(Math.hypot(sim.vx, sim.vy), bp.boost ?? 460);
          sim.vx = nx * kick;
          sim.vy = ny * kick;
          hitThisStep = true;
          break;
        }
      }
    }

    if (hitThisStep) {
      bounces += 1;
      if (!bouncedAt) bouncedAt = { x: sim.x, y: sim.y };
      if (bounces >= 2) break;
    }

    if (i % 2 === 0) {
      points.push({ x: sim.x, y: sim.y });
    }
    if (bounces >= 1 && i > 42) break;
    if (Math.hypot(sim.vx, sim.vy) < 28) break;
  }

  return { points, bouncedAt };
}
