import type {
  ClientInputState,
  DoorState,
  MapDefinition,
  MatchPhase,
  Segment,
  SimPlayer,
  TauntRipple,
  Vec2
} from './types';
import { angleDiff, isPointInSeekerVision, normalizeAngle } from './visibility';
import { getPropDef } from './props';

interface BotMemory {
  goal: Vec2 | null;
  goalTimer: number;
  patrolIdx: number;
  lastPos: Vec2;
  stuckTimer: number;
  strafeSign: number;
  sweepPhase: number;
  wantMorph: boolean;
  hideTargetPropUid: number | null;
  tauntTimer: number;
  suspiciousShootTimer: number;
}

export class PropHuntAI {
  private mem = new Map<string, BotMemory>();
  private seqMap = new Map<string, number>();

  public reset(): void {
    this.mem.clear();
  }

  private getMem(id: string): BotMemory {
    let m = this.mem.get(id);
    if (!m) {
      m = {
        goal: null,
        goalTimer: 0,
        patrolIdx: Math.floor(Math.random() * 12),
        lastPos: { x: 0, y: 0 },
        stuckTimer: 0,
        strafeSign: Math.random() < 0.5 ? 1 : -1,
        sweepPhase: Math.random() * Math.PI * 2,
        wantMorph: true,
        hideTargetPropUid: null,
        tauntTimer: 10 + Math.random() * 18,
        suspiciousShootTimer: 4 + Math.random() * 7
      };
      this.mem.set(id, m);
    }
    return m;
  }

  private nextSeq(id: string): number {
    const n = (this.seqMap.get(id) ?? 0) + 1;
    this.seqMap.set(id, n);
    return n;
  }

  public computeInput(
    bot: SimPlayer,
    dt: number,
    phase: MatchPhase,
    map: MapDefinition,
    doors: DoorState[],
    players: SimPlayer[],
    ripples: TauntRipple[],
    segments: Segment[],
    tinyOnly: boolean
  ): ClientInputState {
    const m = this.getMem(bot.id);
    const out: ClientInputState = {
      moveX: 0,
      moveY: 0,
      angle: bot.angle,
      actionSeq: this.seqMap.get(bot.id) ?? 0
    };

    if (!bot.alive || phase === 'round_end' || bot.stunTimer > 0) return out;

    // Stuck detection
    const moved = Math.hypot(bot.x - m.lastPos.x, bot.y - m.lastPos.y);
    if (moved < 12 * dt && (!bot.locked || bot.role === 'seeker')) {
      m.stuckTimer += dt;
    } else {
      m.stuckTimer = Math.max(0, m.stuckTimer - dt * 2);
    }
    m.lastPos = { x: bot.x, y: bot.y };

    // Door opening helper if right next to a closed door blocking travel
    const nearestClosedDoor = doors.find((d) => {
      if (d.open) return false;
      const cx = d.orientation === 'h' ? d.x + d.w / 2 : d.x;
      const cy = d.orientation === 'v' ? d.y + d.w / 2 : d.y;
      return Math.hypot(cx - bot.x, cy - bot.y) < 62;
    });

    if (bot.role === 'seeker') {
      if (phase === 'hide') {
        // Blindfolded wait inside lobby
        out.angle = bot.angle + Math.sin(m.sweepPhase) * 0.4 * dt;
        m.sweepPhase += dt * 1.4;
        return out;
      }
      return this.computeSeeker(bot, m, dt, map, nearestClosedDoor, players, ripples, segments, out);
    }

    if (bot.role === 'hider') {
      return this.computeHider(bot, m, dt, phase, map, nearestClosedDoor, players, segments, tinyOnly, out);
    }

    return out;
  }

  private computeHider(
    bot: SimPlayer,
    m: BotMemory,
    dt: number,
    phase: MatchPhase,
    map: MapDefinition,
    closedDoor: DoorState | undefined,
    players: SimPlayer[],
    segments: Segment[],
    tinyOnly: boolean,
    out: ClientInputState
  ): ClientInputState {
    // Check if any Seeker is close and actively looking at us
    let threat: SimPlayer | null = null;
    let threatDist = Infinity;
    for (const p of players) {
      if (p.role !== 'seeker' || !p.alive) continue;
      const d = Math.hypot(p.x - bot.x, p.y - bot.y);
      if (d < threatDist) {
        threatDist = d;
        threat = p;
      }
    }

    const seen =
      phase === 'hunt' &&
      threat !== null &&
      bot.spottedTimer > 0.08 &&
      threatDist < 320;

    // Flee if spotted and damaged or seeker very close
    if (seen && (bot.hitFlash > 0 || threatDist < 150 || bot.hp < bot.maxHp)) {
      if (bot.locked) {
        out.actionType = 'lock';
        out.actionSeq = this.nextSeq(bot.id);
        return out;
      }
      const awayX = bot.x - threat!.x;
      const awayY = bot.y - threat!.y;
      const len = Math.hypot(awayX, awayY) || 1;
      // Add slight perpendicular juke
      const nx = awayX / len + (-awayY / len) * 0.35 * m.strafeSign;
      const ny = awayY / len + (awayX / len) * 0.35 * m.strafeSign;
      const nl = Math.hypot(nx, ny) || 1;
      out.moveX = nx / nl;
      out.moveY = ny / nl;
      out.angle = Math.atan2(ny, nx);
      if (closedDoor) {
        out.actionType = 'door';
        out.actionSeq = this.nextSeq(bot.id);
      }
      if (m.stuckTimer > 0.8) {
        m.strafeSign *= -1;
        m.stuckTimer = 0;
      }
      m.wantMorph = true;
      return out;
    }

    // Choose a cozy hiding prop near a wall during hide phase or after fleeing
    if (m.hideTargetPropUid === null || m.stuckTimer > 1.4) {
      m.stuckTimer = 0;
      const candidates = map.staticProps.filter((sp) => {
        if (sp.roomId === 'lobby') return false;
        const def = getPropDef(sp.defId);
        if (tinyOnly && def.size !== 'tiny' && def.size !== 'small') return false;
        // Prefer props away from seeker
        if (threat && phase === 'hunt' && Math.hypot(sp.x - threat.x, sp.y - threat.y) < 260) return false;
        return true;
      });
      if (candidates.length > 0) {
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        m.hideTargetPropUid = pick.uid;
        const offsetAng = Math.random() * Math.PI * 2;
        m.goal = { x: pick.x + Math.cos(offsetAng) * 34, y: pick.y + Math.sin(offsetAng) * 34 };
        m.goalTimer = 6;
      }
    }

    if (m.goal && !bot.locked) {
      const dx = m.goal.x - bot.x;
      const dy = m.goal.y - bot.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 28) {
        out.moveX = dx / dist;
        out.moveY = dy / dist;
        out.angle = Math.atan2(dy, dx);
        if (closedDoor && phase === 'hide') {
          out.actionType = 'door';
          out.actionSeq = this.nextSeq(bot.id);
        }
        return out;
      }
      // Arrived near target prop — morph into it!
      if (m.wantMorph && m.hideTargetPropUid !== null && bot.morphCooldown <= 0) {
        out.actionType = 'morph';
        out.targetPropUid = m.hideTargetPropUid;
        out.actionSeq = this.nextSeq(bot.id);
        m.wantMorph = false;
        return out;
      }
      // Lock flush!
      if (!bot.locked && Math.random() < 0.08) {
        out.actionType = 'lock';
        out.actionSeq = this.nextSeq(bot.id);
        return out;
      }
    }

    // Cheeky occasional taunt when safe during Hunt Phase
    if (phase === 'hunt' && bot.locked && bot.tauntCooldown <= 0) {
      m.tauntTimer -= dt;
      if (m.tauntTimer <= 0 && threatDist > 190) {
        m.tauntTimer = 14 + Math.random() * 18;
        out.actionType = 'taunt';
        out.actionSeq = this.nextSeq(bot.id);
        return out;
      }
    }

    // Ignore unused parameter lint
    void segments;
    return out;
  }

  private computeSeeker(
    bot: SimPlayer,
    m: BotMemory,
    dt: number,
    map: MapDefinition,
    closedDoor: DoorState | undefined,
    players: SimPlayer[],
    ripples: TauntRipple[],
    segments: Segment[],
    out: ClientInputState
  ): ClientInputState {
    // 1. Check if any alive Hider is inside our real raycast cone and moving/spotted
    let visibleTarget: SimPlayer | null = null;
    let bestDist = Infinity;

    for (const p of players) {
      if (p.role !== 'hider' || !p.alive) continue;
      if (!isPointInSeekerVision(bot.x, bot.y, bot.angle, p.x, p.y, segments, 330, 0.72, 86)) {
        continue;
      }
      const d = Math.hypot(p.x - bot.x, p.y - bot.y);
      const speed = Math.hypot(p.vx, p.vy);
      // AI spots moving props instantly, locked props only with a smart chance when close
      const suspicious = speed > 15 || d < 120 || p.hitFlash > 0 || p.spottedTimer > 1.2 || Math.random() < dt * 0.45;
      if (suspicious && d < bestDist) {
        bestDist = d;
        visibleTarget = p;
      }
    }

    if (visibleTarget) {
      const targetAngle = Math.atan2(visibleTarget.y - bot.y, visibleTarget.x - bot.x);
      const diff = angleDiff(targetAngle, bot.angle);
      out.angle = normalizeAngle(bot.angle + Math.sign(diff) * Math.min(Math.abs(diff), dt * 6.2));

      // Move closer if far, hold spacing if close
      if (bestDist > 92) {
        out.moveX = Math.cos(targetAngle);
        out.moveY = Math.sin(targetAngle);
      }

      if (Math.abs(diff) < 0.24 && bestDist < 268 && bot.fireCooldown <= 0) {
        out.actionType = 'fire';
        out.actionSeq = this.nextSeq(bot.id);
      }
      return out;
    }

    // 2. Radar pulse opportunistically
    if (bot.radarCooldown <= 0 && Math.random() < dt * 0.25) {
      out.actionType = 'radar';
      out.actionSeq = this.nextSeq(bot.id);
      return out;
    }

    // 3. Investigate newest taunt ripple origin!
    if (ripples.length > 0 && (!m.goal || m.goalTimer < 2.2)) {
      const latest = ripples[ripples.length - 1];
      m.goal = { x: latest.x, y: latest.y };
      m.goalTimer = 6.5;
    }

    // 4. Advance patrol waypoints
    m.goalTimer -= dt;
    if (!m.goal || m.goalTimer <= 0 || m.stuckTimer > 1.2 || Math.hypot(m.goal.x - bot.x, m.goal.y - bot.y) < 38) {
      m.stuckTimer = 0;
      m.patrolIdx = (m.patrolIdx + 1 + Math.floor(Math.random() * 2)) % map.patrolPoints.length;
      m.goal = { ...map.patrolPoints[m.patrolIdx] };
      m.goalTimer = 7;
    }

    const dx = m.goal.x - bot.x;
    const dy = m.goal.y - bot.y;
    const dist = Math.hypot(dx, dy) || 1;
    out.moveX = dx / dist;
    out.moveY = dy / dist;

    // Sweeping flashlight scan as bot walks
    m.sweepPhase += dt * 2.1;
    const baseHeading = Math.atan2(dy, dx);
    const desiredAngle = baseHeading + Math.sin(m.sweepPhase) * 0.55;
    const diff = angleDiff(desiredAngle, bot.angle);
    out.angle = normalizeAngle(bot.angle + Math.sign(diff) * Math.min(Math.abs(diff), dt * 4.5));

    if (closedDoor) {
      out.actionType = 'door';
      out.actionSeq = this.nextSeq(bot.id);
      return out;
    }

    // Funny occasional cautious test-shot on a nearby real prop (never self-destructive)
    m.suspiciousShootTimer -= dt;
    if (m.suspiciousShootTimer <= 0 && bot.hp > 58 && bot.fireCooldown <= 0) {
      m.suspiciousShootTimer = 7 + Math.random() * 10;
      const nearbyProp = map.staticProps.find((sp) => Math.hypot(sp.x - bot.x, sp.y - bot.y) < 160 && sp.roomId !== 'lobby');
      if (nearbyProp) {
        out.angle = Math.atan2(nearbyProp.y - bot.y, nearbyProp.x - bot.x);
        out.actionType = 'fire';
        out.actionSeq = this.nextSeq(bot.id);
      }
    }

    return out;
  }
}
