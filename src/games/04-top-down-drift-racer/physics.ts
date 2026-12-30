import { findClosestOnTrack } from './tracks';
import type {
  CarState,
  EmpWave,
  GadgetKind,
  GameEventPacket,
  InputState,
  OilHazard,
  PickupState,
  TrackDefinition
} from './types';

export const CAR_RADIUS = 16;
export const CAR_LENGTH = 44;
export const CAR_WIDTH = 24;

export const MAX_BASE_SPEED = 505;
export const MAX_REVERSE_SPEED = 195;
export const MAX_BOOST_SPEED = 735;

export const DRIFT_TIER_1 = 0.48;
export const DRIFT_TIER_2 = 1.18;
export const DRIFT_TIER_3 = 2.02;

const GADGET_POOL: GadgetKind[] = ['oil', 'emp', 'shield', 'magnet'];

export interface PhysicsContext {
  track: TrackDefinition;
  cars: CarState[];
  oils: OilHazard[];
  emps: EmpWave[];
  pickups: PickupState[];
  weaponsEnabled: boolean;
  hazardChaos: boolean;
  raceTimeMs: number;
  emit: (ev: GameEventPacket) => void;
  onGadgetUsed: (car: CarState, kind: GadgetKind) => void;
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function pointInOrientedRect(
  px: number,
  py: number,
  rx: number,
  ry: number,
  angle: number,
  length: number,
  width: number
): boolean {
  const dx = px - rx;
  const dy = py - ry;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= length * 0.56 && Math.abs(ly) <= width * 0.62;
}

export function stepCarPhysics(
  car: CarState,
  input: InputState,
  dt: number,
  ctx: PhysicsContext,
  canDrive: boolean
): void {
  if (car.eliminated || car.finished) {
    // Coast smoothly after finishing or elimination
    car.vx *= Math.exp(-3.5 * dt);
    car.vy *= Math.exp(-3.5 * dt);
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    car.speed = Math.hypot(car.vx, car.vy);
    car.totalSpeed = car.speed;
    car.drifting = false;
    car.nitroActive = false;
    car.braking = false;
    if (car.airTimer > 0) {
      car.airTimer = Math.max(0, car.airTimer - dt);
      const p = 1 - car.airTimer / Math.max(0.01, car.airDuration);
      car.airHeight = Math.sin(Math.max(0, Math.min(1, p)) * Math.PI);
    } else {
      car.airHeight = 0;
    }
    return;
  }

  // Timers tick down
  if (car.miniTurboTimer > 0) car.miniTurboTimer = Math.max(0, car.miniTurboTimer - dt);
  if (car.padBoostTimer > 0) car.padBoostTimer = Math.max(0, car.padBoostTimer - dt);
  if (car.shieldTimer > 0) car.shieldTimer = Math.max(0, car.shieldTimer - dt);
  if (car.magnetTimer > 0) car.magnetTimer = Math.max(0, car.magnetTimer - dt);
  if (car.empSlowTimer > 0) car.empSlowTimer = Math.max(0, car.empSlowTimer - dt);

  const wasAirborne = car.airTimer > 0;
  if (car.airTimer > 0) {
    car.airTimer = Math.max(0, car.airTimer - dt);
    const prog = 1 - car.airTimer / Math.max(0.01, car.airDuration);
    car.airHeight = Math.sin(Math.max(0, Math.min(1, prog)) * Math.PI);
    if (wasAirborne && car.airTimer === 0) {
      car.airHeight = 0;
      ctx.emit({ t: 'ev', k: 'land', cid: car.id, x: car.x, y: car.y });
    }
  } else {
    car.airHeight = 0;
  }
  const airborne = car.airTimer > 0;

  if (!canDrive) {
    // Allow subtle revving / wheel turn during countdown
    const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    car.steerVisual += (steerInput - car.steerVisual) * Math.min(1, dt * 14);
    car.nitroActive = false;
    car.drifting = false;
    car.braking = input.brake;
    return;
  }

  // Gadget deployment (single trigger handled outside via flag or edge)
  if (input.gadget && car.gadget && ctx.weaponsEnabled) {
    const used = car.gadget;
    car.gadget = null;
    ctx.onGadgetUsed(car, used);
  }

  const fwdX = Math.cos(car.angle);
  const fwdY = Math.sin(car.angle);
  const rightX = -fwdY;
  const rightY = fwdX;

  let forwardSpeed = car.vx * fwdX + car.vy * fwdY;
  let lateralSpeed = car.vx * rightX + car.vy * rightY;

  const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  car.steerVisual += (steerInput - car.steerVisual) * Math.min(1, dt * 14);

  // Oil slick spin-out handling
  if (car.spinTimer > 0) {
    car.spinTimer = Math.max(0, car.spinTimer - dt);
    car.angle = normalizeAngle(car.angle + car.spinDir * 8.4 * dt);
    forwardSpeed *= Math.exp(-2.8 * dt);
    lateralSpeed *= Math.exp(-2.2 * dt);
    car.vx = Math.cos(car.angle) * forwardSpeed + -Math.sin(car.angle) * lateralSpeed;
    car.vy = Math.sin(car.angle) * forwardSpeed + Math.cos(car.angle) * lateralSpeed;
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    car.speed = forwardSpeed;
    car.totalSpeed = Math.hypot(car.vx, car.vy);
    car.drifting = false;
    car.driftCharge = 0;
    car.driftTier = 0;
    car.nitroActive = false;
    updateTrackSurfaceAndProgress(car, dt, ctx, true);
    return;
  }

  // Nitro consumption
  const wantsNitro = input.nitro && car.nitro >= 4;
  if (wantsNitro) {
    if (!car.nitroActive) {
      ctx.emit({ t: 'ev', k: 'nitro', cid: car.id, x: car.x, y: car.y });
    }
    car.nitroActive = true;
    car.nitro = Math.max(0, car.nitro - 36 * dt);
  } else {
    car.nitroActive = false;
  }

  // Turbo Magnet pull toward closest rival ahead
  let magnetBoost = 0;
  car.magnetTargetId = null;
  if (car.magnetTimer > 0) {
    let bestCar: CarState | null = null;
    let bestDist = 660;
    for (const other of ctx.cars) {
      if (other.id === car.id || other.eliminated || other.finished) continue;
      if (other.progress <= car.progress - 120) continue;
      const d = Math.hypot(other.x - car.x, other.y - car.y);
      if (d < bestDist && d > 50) {
        bestDist = d;
        bestCar = other;
      }
    }
    if (bestCar) {
      car.magnetTargetId = bestCar.id;
      const dx = bestCar.x - car.x;
      const dy = bestCar.y - car.y;
      const len = Math.hypot(dx, dy) || 1;
      car.vx += (dx / len) * 290 * dt;
      car.vy += (dy / len) * 290 * dt;
      magnetBoost = 135;
      car.nitro = Math.min(100, car.nitro + 12 * dt);
    } else {
      magnetBoost = 95;
    }
  }

  // Re-evaluate local speeds if magnet nudged
  forwardSpeed = car.vx * fwdX + car.vy * fwdY;
  lateralSpeed = car.vx * rightX + car.vy * rightY;

  // Drift engagement logic (crisp slip-angle drift!)
  const speedAbs = Math.hypot(car.vx, car.vy);
  const canDrift = !airborne && input.drift && forwardSpeed > 130;
  if (canDrift) {
    if (!car.drifting) {
      car.drifting = true;
      car.driftDir = steerInput !== 0 ? steerInput : Math.sign(lateralSpeed) || 0;
    } else if (car.driftDir === 0 && steerInput !== 0) {
      car.driftDir = steerInput;
    }
  } else if (car.drifting) {
    // Release drift -> unleash Mini-Turbo if charged!
    if (car.driftTier > 0) {
      const durations = [0, 0.72, 1.15, 1.68];
      const powers = [0, 140, 195, 250];
      const nitroBank = [0, 18, 34, 55];
      car.miniTurboTimer = Math.max(car.miniTurboTimer, durations[car.driftTier]);
      car.miniTurboPower = Math.max(car.miniTurboPower, powers[car.driftTier]);
      car.nitro = Math.min(100, car.nitro + nitroBank[car.driftTier]);
      ctx.emit({
        t: 'ev',
        k: 'drift-release',
        cid: car.id,
        x: car.x,
        y: car.y,
        val: car.driftTier
      });
    }
    car.drifting = false;
    car.driftDir = 0;
    car.driftCharge = 0;
    car.driftTier = 0;
  }

  // Active boost bonus calculation
  let boostBonus = 0;
  if (car.nitroActive) boostBonus = Math.max(boostBonus, 215);
  if (car.miniTurboTimer > 0) boostBonus = Math.max(boostBonus, car.miniTurboPower);
  if (car.padBoostTimer > 0) boostBonus = Math.max(boostBonus, 240);
  if (magnetBoost > 0) boostBonus = Math.max(boostBonus, magnetBoost);

  const empMult = car.empSlowTimer > 0 ? 0.56 : 1.0;
  const surfaceMult = !airborne && car.offTrack && boostBonus <= 0 ? 0.72 : 1.0;
  const driftSpeedCapMult = car.drifting && boostBonus <= 0 ? 0.94 : 1.0;

  const targetMaxSpeed = Math.min(MAX_BOOST_SPEED, (MAX_BASE_SPEED + boostBonus) * empMult * surfaceMult * driftSpeedCapMult);

  // Longitudinal acceleration & braking
  const accelBase = 560 + (boostBonus > 0 ? 410 : 0);
  const reverseAccel = 360;
  const brakeForce = 780;
  car.braking = false;

  if (input.throttle || boostBonus > 0) {
    forwardSpeed += accelBase * (boostBonus > 0 ? 1.15 : 1.0) * empMult * dt;
  } else if (input.brake) {
    if (forwardSpeed > 45) {
      forwardSpeed -= brakeForce * dt;
      car.braking = true;
    } else {
      forwardSpeed -= reverseAccel * dt;
      car.braking = true;
    }
  } else {
    // Natural rolling drag
    const drag = airborne ? 0.45 : car.offTrack ? 2.8 : 1.55;
    forwardSpeed *= Math.exp(-drag * dt);
  }

  // Soft speed cap (allows slight excess while decaying smoothly)
  if (forwardSpeed > targetMaxSpeed) {
    forwardSpeed += (targetMaxSpeed - forwardSpeed) * Math.min(1, dt * 6.5);
  }
  if (forwardSpeed < -MAX_REVERSE_SPEED) {
    forwardSpeed = -MAX_REVERSE_SPEED;
  }

  // Steering angular rate
  const steerDirFactor = forwardSpeed >= -10 ? 1 : -1;
  const speedTurnCurve = Math.min(1, Math.abs(forwardSpeed) / 145) * (1 - 0.18 * Math.min(1, Math.abs(forwardSpeed) / MAX_BOOST_SPEED));

  if (car.drifting) {
    // Bias turn smoothly into drift direction while allowing countersteer modulation
    const baseLock = car.driftDir !== 0 ? car.driftDir : steerInput;
    const blendedSteer = baseLock * 0.62 + steerInput * 0.72;
    const targetAngVel = blendedSteer * 3.15 * speedTurnCurve * steerDirFactor;
    car.angularVel += (targetAngVel - car.angularVel) * Math.min(1, dt * 11);
  } else {
    const targetAngVel = steerInput * 2.88 * speedTurnCurve * steerDirFactor;
    car.angularVel += (targetAngVel - car.angularVel) * Math.min(1, dt * 15);
  }

  if (airborne) {
    car.angularVel *= Math.exp(-3.5 * dt);
  }
  car.angle = normalizeAngle(car.angle + car.angularVel * dt);

  // Separate lateral grip damping (magic behind addictive drift!)
  let lateralGrip = 8.4;
  if (airborne) lateralGrip = 1.6;
  else if (car.drifting) lateralGrip = 2.05;
  else if (car.offTrack) lateralGrip = 4.6;
  else if (Math.abs(steerInput) > 0 && speedAbs > 420) lateralGrip = 5.4;

  // Kick tail slightly out when drifting with steering
  if (car.drifting && Math.abs(car.angularVel) > 0.3) {
    lateralSpeed -= car.angularVel * 92 * dt;
  }
  lateralSpeed *= Math.exp(-lateralGrip * dt);

  // Clamp excessive sideways slide so car stays agile & readable
  const maxLat = car.drifting ? 340 : 210;
  lateralSpeed = Math.max(-maxLat, Math.min(maxLat, lateralSpeed));

  // Recompose world velocity along updated heading
  const newFwdX = Math.cos(car.angle);
  const newFwdY = Math.sin(car.angle);
  const newRightX = -newFwdY;
  const newRightY = newFwdX;

  car.vx = newFwdX * forwardSpeed + newRightX * lateralSpeed;
  car.vy = newFwdY * forwardSpeed + newRightY * lateralSpeed;

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Clamp world edge safety bounds
  car.x = Math.max(40, Math.min(ctx.track.worldWidth - 40, car.x));
  car.y = Math.max(40, Math.min(ctx.track.worldHeight - 40, car.y));

  car.speed = forwardSpeed;
  car.totalSpeed = Math.hypot(car.vx, car.vy);

  // Compute slip angle
  if (car.totalSpeed > 55) {
    const velAngle = Math.atan2(car.vy, car.vx);
    car.slipAngle = normalizeAngle(velAngle - car.angle);
  } else {
    car.slipAngle = 0;
  }

  // Drift charge accumulation (Cyan -> Amber -> Crimson!)
  const slipAbs = Math.abs(car.slipAngle);
  if (car.drifting && !airborne && car.totalSpeed > 140 && slipAbs > 0.11) {
    const chargeRate = 0.92 + Math.min(0.75, slipAbs * 1.1);
    car.driftCharge += chargeRate * dt;
    car.nitro = Math.min(100, car.nitro + 7.5 * dt);

    if (car.driftCharge >= DRIFT_TIER_3) car.driftTier = 3;
    else if (car.driftCharge >= DRIFT_TIER_2) car.driftTier = 2;
    else if (car.driftCharge >= DRIFT_TIER_1) car.driftTier = 1;
    else car.driftTier = 0;
  } else if (!car.drifting) {
    car.driftCharge = 0;
    car.driftTier = 0;
  }

  // Track surface, walls, checkpoints, pads, ramps, hazards
  updateTrackSurfaceAndProgress(car, dt, ctx, false);
}

function updateTrackSurfaceAndProgress(
  car: CarState,
  _dt: number,
  ctx: PhysicsContext,
  skipInteractions: boolean
): void {
  const track = ctx.track;
  const airborne = car.airTimer > 0;
  const closest = findClosestOnTrack(track, car.x, car.y, car.nearestSegIdx);
  const prevSegIdx = car.nearestSegIdx;
  car.nearestSegIdx = closest.segIdx;

  // Curbs & Off-track detection
  car.onCurb = !airborne && closest.dist > track.halfWidth - 8 && closest.dist <= track.halfWidth + track.shoulderWidth;
  car.offTrack = !airborne && closest.dist > track.halfWidth + track.shoulderWidth;

  // Soft sliding barrier collision (skip while jumping over shortcuts!)
  const hardLimit = airborne ? track.halfWidth + track.barrierWidth + 140 : track.halfWidth + track.barrierWidth;
  if (closest.dist > hardLimit) {
    const sign = closest.signedOffset >= 0 ? 1 : -1;
    const pen = closest.dist - hardLimit;
    car.x -= closest.nx * sign * pen;
    car.y -= closest.ny * sign * pen;

    const vDotN = car.vx * (closest.nx * sign) + car.vy * (closest.ny * sign);
    if (vDotN > 0) {
      // Reflect normal component softly, retain 86% tangential speed!
      car.vx -= (1 + 0.36) * vDotN * (closest.nx * sign);
      car.vy -= (1 + 0.36) * vDotN * (closest.ny * sign);
      car.vx *= 0.88;
      car.vy *= 0.88;
      if (vDotN > 75) {
        ctx.emit({
          t: 'ev',
          k: 'wall',
          cid: car.id,
          x: car.x + closest.nx * sign * CAR_RADIUS,
          y: car.y + closest.ny * sign * CAR_RADIUS,
          val: Math.min(1, vDotN / 400)
        });
      }
    }
  }

  // Wrong-way check
  const dotTrack = Math.cos(car.angle) * closest.tx + Math.sin(car.angle) * closest.ty;
  car.wrongWay = dotTrack < -0.45 && car.totalSpeed > 90;

  // Checkpoint progression (anti-cheat sequential lap validation)
  const n = track.samples.length;
  const numCp = track.checkpointIndices.length;
  const cpIdx = Math.floor((closest.segIdx / n) * numCp);
  if (cpIdx === 0) {
    // Crossing start/finish zone?
    const prevFrac = prevSegIdx / n;
    const curFrac = closest.segIdx / n;
    const visitedCount = countBits(car.checkpointsVisited);
    if (prevFrac > 0.72 && curFrac < 0.28 && visitedCount >= 5 && car.maxCheckpoint >= numCp - 2) {
      // Legitimate completed lap!
      const lapTime = Math.max(100, ctx.raceTimeMs - car.lapStartMs);
      car.lastLapMs = lapTime;
      if (car.bestLapMs === null || lapTime < car.bestLapMs) {
        car.bestLapMs = lapTime;
      }
      car.lapStartMs = ctx.raceTimeMs;
      car.lap += 1;
      car.checkpointsVisited = 1; // cp 0 visited
      car.maxCheckpoint = 0;
    }
  } else {
    // Strictly forward sequential progression (allow skipping <= 2 for shortcut jump ramps)
    if (cpIdx > car.maxCheckpoint && cpIdx <= car.maxCheckpoint + 2) {
      car.checkpointsVisited |= 1 << cpIdx;
      car.maxCheckpoint = cpIdx;
    }
  }
  car.currentLapMs = Math.max(0, ctx.raceTimeMs - car.lapStartMs);

  // Monotonic race sorting score (handles wrap-around safely before completing first lap)
  const validFrac =
    countBits(car.checkpointsVisited) < 3 && closest.segFraction > 0.75
      ? closest.segFraction - 1.0
      : closest.segFraction;
  car.progress = (car.lap - 1) * 10000 + validFrac * 10000;

  if (skipInteractions) return;

  // Boost pads
  if (!airborne) {
    let touchedPad = '';
    for (const pad of track.boostPads) {
      if (pointInOrientedRect(car.x, car.y, pad.x, pad.y, pad.angle, pad.length, pad.width)) {
        touchedPad = pad.id;
        if (car.lastPadId !== pad.id) {
          car.padBoostTimer = 0.85;
          car.nitro = Math.min(100, car.nitro + 14);
          car.vx += Math.cos(pad.angle) * 180;
          car.vy += Math.sin(pad.angle) * 180;
          ctx.emit({ t: 'ev', k: 'pad-boost', cid: car.id, x: pad.x, y: pad.y });
        }
        break;
      }
    }
    car.lastPadId = touchedPad;
  }

  // Shortcut Jump Ramps
  if (!airborne && car.totalSpeed > 185) {
    let touchedRamp = '';
    for (const ramp of track.ramps) {
      if (pointInOrientedRect(car.x, car.y, ramp.x, ramp.y, ramp.angle, ramp.length, ramp.width)) {
        touchedRamp = ramp.id;
        const align = Math.cos(car.angle) * Math.cos(ramp.angle) + Math.sin(car.angle) * Math.sin(ramp.angle);
        if (align > 0.35 && car.lastRampId !== ramp.id) {
          car.airDuration = ramp.airDuration;
          car.airTimer = ramp.airDuration;
          car.airHeight = 0.1;
          car.vx += Math.cos(ramp.angle) * ramp.launchBoost;
          car.vy += Math.sin(ramp.angle) * ramp.launchBoost;
          car.drifting = false;
          ctx.emit({ t: 'ev', k: 'jump', cid: car.id, x: ramp.x, y: ramp.y });
        }
        break;
      }
    }
    car.lastRampId = touchedRamp;
  }

  // Gadget pickups
  if (ctx.weaponsEnabled) {
    for (const pk of ctx.pickups) {
      if (!pk.active) continue;
      const d = Math.hypot(car.x - pk.x, car.y - pk.y);
      if (d < CAR_RADIUS + 20) {
        pk.active = false;
        pk.respawnTimer = ctx.hazardChaos ? 4.0 : 7.5;
        if (!car.gadget) {
          // Slightly bias trailing racers toward Magnet/Shield, leaders toward Oil
          let chosen: GadgetKind;
          if (car.position >= Math.max(2, Math.floor(ctx.cars.length * 0.65))) {
            const roll = Math.random();
            chosen = roll < 0.42 ? 'magnet' : roll < 0.7 ? 'shield' : roll < 0.9 ? 'emp' : 'oil';
          } else if (car.position === 1) {
            const roll = Math.random();
            chosen = roll < 0.5 ? 'oil' : roll < 0.78 ? 'shield' : 'emp';
          } else {
            chosen = GADGET_POOL[Math.floor(Math.random() * GADGET_POOL.length)];
          }
          car.gadget = chosen;
          ctx.emit({ t: 'ev', k: 'pickup', cid: car.id, x: pk.x, y: pk.y, txt: chosen });
        } else {
          // Bonus nitro if already holding a gadget!
          car.nitro = Math.min(100, car.nitro + 22);
          ctx.emit({ t: 'ev', k: 'pickup', cid: car.id, x: pk.x, y: pk.y, txt: 'nitro' });
        }
      }
    }
  }

  // Oil slick hazards (jump right over them while airborne!)
  if (!airborne) {
    for (let i = ctx.oils.length - 1; i >= 0; i--) {
      const oil = ctx.oils[i];
      if (oil.ownerId === car.id && oil.maxLife - oil.life < 1.1) continue;
      const d = Math.hypot(car.x - oil.x, car.y - oil.y);
      if (d < oil.radius + CAR_RADIUS - 3) {
        if (car.shieldTimer > 0) {
          // Shield shreds oil harmlessly!
          ctx.oils.splice(i, 1);
          car.shieldTimer = Math.max(0, car.shieldTimer - 1.5);
        } else {
          ctx.oils.splice(i, 1);
          car.spinTimer = 0.88;
          car.spinDir = Math.random() < 0.5 ? -1 : 1;
          car.drifting = false;
          car.driftCharge = 0;
          car.driftTier = 0;
          ctx.emit({ t: 'ev', k: 'oil-spin', cid: car.id, x: car.x, y: car.y });
        }
        break;
      }
    }
  }
}

export function resolveCarCollisions(cars: CarState[], emit: (ev: GameEventPacket) => void): void {
  const minDist = CAR_RADIUS * 2;
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    if (a.eliminated || a.airTimer > 0.25) continue;
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (b.eliminated || b.airTimer > 0.25) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      if (distSq >= minDist * minDist || distSq < 0.0001) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) * 0.52;

      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const velAlongNormal = rvx * nx + rvy * ny;
      if (velAlongNormal > 0) continue;

      const shieldA = a.shieldTimer > 0;
      const shieldB = b.shieldTimer > 0;

      const restitution = shieldA || shieldB ? 0.92 : 0.52;
      const jImpulse = (-(1 + restitution) * velAlongNormal) * 0.5;

      const massMultA = shieldB && !shieldA ? 1.75 : shieldA && !shieldB ? 0.35 : 1.0;
      const massMultB = shieldA && !shieldB ? 1.75 : shieldB && !shieldA ? 0.35 : 1.0;

      a.vx -= nx * jImpulse * massMultA;
      a.vy -= ny * jImpulse * massMultA;
      b.vx += nx * jImpulse * massMultB;
      b.vy += ny * jImpulse * massMultB;

      // Subtle yaw nudge so side rubs feel weighty
      const impact = Math.min(1, Math.abs(velAlongNormal) / 420);
      if (impact > 0.14) {
        emit({
          t: 'ev',
          k: 'bump',
          x: (a.x + b.x) * 0.5,
          y: (a.y + b.y) * 0.5,
          val: impact
        });
      }
    }
  }
}

function countBits(n: number): number {
  let c = 0;
  let v = n;
  while (v !== 0) {
    v &= v - 1;
    c++;
  }
  return c;
}
