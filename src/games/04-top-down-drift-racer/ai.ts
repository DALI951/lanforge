import type { CarState, InputState, OilHazard, TrackDefinition } from './types';

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function computeAiInput(
  car: CarState,
  track: TrackDefinition,
  cars: CarState[],
  oils: OilHazard[],
  dt: number,
  leaderProgress: number
): InputState {
  const n = track.samples.length;
  const speed = Math.max(0, car.speed);

  // Smooth periodic lane changes for lively overtakes
  car.aiLaneTimer -= dt;
  if (car.aiLaneTimer <= 0) {
    car.aiLaneTimer = 1.6 + Math.random() * 2.4;
    car.aiLaneOffset = (Math.random() - 0.5) * track.halfWidth * 1.1;
  }

  // Dodge nearby oil slicks ahead
  let dodgeOffset = 0;
  for (const oil of oils) {
    const dx = oil.x - car.x;
    const dy = oil.y - car.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 220) {
      const fwdDot = dx * Math.cos(car.angle) + dy * Math.sin(car.angle);
      if (fwdDot > 20) {
        const rightDot = dx * -Math.sin(car.angle) + dy * Math.cos(car.angle);
        if (Math.abs(rightDot) < 62) {
          dodgeOffset += rightDot >= 0 ? -85 : 85;
        }
      }
    }
  }

  // Overtake slower car directly ahead
  for (const other of cars) {
    if (other.id === car.id || other.eliminated) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 130 && dist > 10) {
      const fwdDot = dx * Math.cos(car.angle) + dy * Math.sin(car.angle);
      if (fwdDot > 25) {
        const rightDot = dx * -Math.sin(car.angle) + dy * Math.cos(car.angle);
        if (Math.abs(rightDot) < 42) {
          dodgeOffset += rightDot >= 0 ? -70 : 70;
        }
      }
    }
  }

  const targetLane = Math.max(
    -track.halfWidth * 0.72,
    Math.min(track.halfWidth * 0.72, car.aiLaneOffset + dodgeOffset)
  );

  // Adaptive lookahead based on current speed
  const lookSteps = Math.max(4, Math.min(11, Math.round(4 + speed / 120)));
  const targetSample = track.samples[(car.nearestSegIdx + lookSteps) % n];
  const farSample = track.samples[(car.nearestSegIdx + lookSteps + 6) % n];

  // Aim at apex racing line on corners
  const cornerBias = Math.max(-1, Math.min(1, farSample.curvature * 240));
  const finalLane = targetLane + cornerBias * (track.halfWidth * 0.34);

  const tx = targetSample.x + targetSample.nx * finalLane;
  const ty = targetSample.y + targetSample.ny * finalLane;

  const desiredAngle = Math.atan2(ty - car.y, tx - car.x);
  const angleError = normalizeAngle(desiredAngle - car.angle);

  // Upcoming corner severity
  const upcomingCurv = Math.max(
    Math.abs(track.samples[(car.nearestSegIdx + 4) % n].curvature),
    Math.abs(track.samples[(car.nearestSegIdx + 8) % n].curvature),
    Math.abs(track.samples[(car.nearestSegIdx + 12) % n].curvature)
  );

  // Gentle rubber-banding keeps pack exciting without feeling cheap
  const gapBehind = leaderProgress - car.progress;
  const rubberThrottleChance =
    gapBehind > 2600 ? 1.0 : gapBehind < -1800 ? 0.9 : 0.93 + car.aiSkill * 0.07;

  const sharpTurn = Math.abs(angleError) > 0.28 || upcomingCurv > 0.0032;
  const wantsDrift =
    !car.offTrack &&
    speed > 260 &&
    ((Math.abs(angleError) > 0.22 && upcomingCurv > 0.0021) || (car.drifting && Math.abs(angleError) > 0.14 && car.driftTier < 3));

  const wantsBrake = upcomingCurv > 0.0056 && speed > 440 && Math.abs(angleError) > 0.58;

  // Stuck / wall-pin recovery: if nearly stopped and facing sharply away from target, briefly reverse-turn
  const stuckAgainstWall = car.totalSpeed < 38 && Math.abs(angleError) > 1.75;
  if (stuckAgainstWall) {
    return {
      throttle: false,
      brake: true,
      left: angleError > 0,
      right: angleError <= 0,
      drift: false,
      nitro: false,
      gadget: false
    };
  }

  // Use Nitro on straightaways
  const straightAhead = Math.abs(angleError) < 0.14 && upcomingCurv < 0.0022;
  const wantsNitro =
    straightAhead && car.nitro >= 42 && !car.offTrack && (gapBehind > 600 || car.nitro >= 72);

  // Smart gadget usage
  let wantsGadget = false;
  if (car.gadget) {
    car.aiGadgetDelay -= dt;
    if (car.aiGadgetDelay <= 0) {
      if (car.gadget === 'oil') {
        // Drop when someone is close behind
        const pursuer = cars.some((o) => {
          if (o.id === car.id || o.eliminated) return false;
          const dx = o.x - car.x;
          const dy = o.y - car.y;
          const d = Math.hypot(dx, dy);
          const behind = dx * Math.cos(car.angle) + dy * Math.sin(car.angle) < -20;
          return behind && d < 240;
        });
        wantsGadget = pursuer;
      } else if (car.gadget === 'emp') {
        const nearby = cars.some(
          (o) => o.id !== car.id && !o.eliminated && Math.hypot(o.x - car.x, o.y - car.y) < 200
        );
        wantsGadget = nearby;
      } else if (car.gadget === 'shield') {
        wantsGadget = true;
      } else if (car.gadget === 'magnet') {
        wantsGadget = car.position > 1;
      }
      if (!wantsGadget) car.aiGadgetDelay = 0.4;
      else car.aiGadgetDelay = 1.2 + Math.random() * 1.4;
    }
  }

  return {
    throttle: !wantsBrake && Math.random() <= (sharpTurn ? 0.96 : rubberThrottleChance),
    brake: wantsBrake,
    left: angleError < -0.055,
    right: angleError > 0.055,
    drift: wantsDrift,
    nitro: wantsNitro,
    gadget: wantsGadget
  };
}
