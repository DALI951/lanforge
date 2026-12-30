import type { ActiveRoomState, LobbyPlayer } from '@shared/types';
import { computeBotInput } from './ai';
import { ARENA_OUTER_RADIUS, HEX_TILES, TILES_PER_LAYER, getTileIndexAtWorld } from './hexGrid';
import {
  AIR_ACCEL,
  COYOTE_TIME,
  DIVE_COOLDOWN,
  DIVE_DURATION,
  DIVE_RECOVER,
  DIVE_SPEED,
  DIVE_UP_BOOST,
  ELIM_DROP_Z,
  GRAVITY,
  GROUND_ACCEL,
  IN_DIVE,
  IN_DOWN,
  IN_JUMP,
  IN_LEFT,
  IN_RIGHT,
  IN_UP,
  JUMP_BUFFER_TIME,
  JUMP_VELOCITY,
  LASER_CLEAR_Z,
  LAYER_COUNT,
  LAYER_DROP_Z,
  LAYER_ENTRY_Z,
  MOVE_SPEED,
  PLAYER_RADIUS,
  type FxEvent,
  type LaserBeamState,
  type MatchPhase,
  type NetLaserState,
  type NetPlayerState,
  type SfxKey,
  type SimPlayer,
  type SkyFallMode,
  type SkyFallSettings,
  type SkyFallSnapshot,
  type TileDecaySpeed
} from './types';

const TOTAL_TILES = LAYER_COUNT * TILES_PER_LAYER; // 381

const BOT_PROFILES = [
  { name: 'Nimbus', color: '#38BDF8', badge: 'NB' },
  { name: 'Vortex', color: '#F472B6', badge: 'VX' },
  { name: 'Spark', color: '#FBBF24', badge: 'SP' },
  { name: 'Prism', color: '#34D399', badge: 'PR' },
  { name: 'Nova', color: '#A78BFA', badge: 'NV' },
  { name: 'Blaze', color: '#FB7185', badge: 'BZ' },
  { name: 'Zephyr', color: '#2DD4BF', badge: 'ZP' },
  { name: 'Comet', color: '#FB923C', badge: 'CM' },
  { name: 'Pulse', color: '#818CF8', badge: 'PL' },
  { name: 'Echo', color: '#4ADE80', badge: 'EC' }
];

function parseSettings(room: ActiveRoomState): SkyFallSettings {
  const rawMode = room.mode;
  const mode: SkyFallMode =
    rawMode === 'Laser Sweeper' || rawMode === 'Crown Gauntlet'
      ? rawMode
      : 'Hex-A-Gone 3-Layer';

  const rawRounds = Number(room.settings?.roundsToWin ?? 3);
  const roundsToWin = Number.isFinite(rawRounds)
    ? Math.max(1, Math.min(5, Math.round(rawRounds)))
    : 3;

  const rawDecay = String(room.settings?.tileDecay ?? 'Standard');
  const tileDecay: TileDecaySpeed =
    rawDecay === 'Relaxed' || rawDecay === 'Hyper' ? rawDecay : 'Standard';

  const lasers =
    room.settings?.lasers !== undefined ? Boolean(room.settings.lasers) : true;

  return { mode, roundsToWin, tileDecay, lasers };
}

function getBaseDecayDuration(decay: TileDecaySpeed, mode: SkyFallMode): number {
  let base = decay === 'Relaxed' ? 0.85 : decay === 'Hyper' ? 0.45 : 0.62;
  if (mode === 'Laser Sweeper') {
    base *= 1.25;
  }
  return base;
}

export class SkyFallSimulation {
  public readonly settings: SkyFallSettings;
  public epoch = 1;
  public seq = 0;
  public phase: MatchPhase = 'countdown';
  public round = 1;
  public timer = 3.0;
  public roundElapsed = 0;
  public roundWinnerId: string | null = null;
  public roundWinnerName: string | null = null;
  public matchWinnerId: string | null = null;
  public matchWinnerName: string | null = null;

  public players: SimPlayer[] = [];
  public lasers: LaserBeamState[] = [];

  // Tile arrays across all 3 layers (flat length 381)
  // state: 0 = intact, 1 = cracking, 2 = gone
  public tileStates = new Uint8Array(TOTAL_TILES);
  public tileTimers = new Float32Array(TOTAL_TILES);

  private readonly decayDuration: number;
  private remoteInputs = new Map<string, number>();
  private pendingFx: FxEvent[] = [];
  private pendingSfx: SfxKey[] = [];
  private lastSentTileChars: string[] = new Array(TOTAL_TILES).fill('0');
  private forceFullTileSync = true;
  private lastCountdownBeep = 4;
  private humanElimTimer = 0;

  constructor(room: ActiveRoomState) {
    this.settings = parseSettings(room);
    this.decayDuration = getBaseDecayDuration(this.settings.tileDecay, this.settings.mode);
    this.initRoster(room);
    this.startRound(1);
  }

  private initRoster(room: ActiveRoomState): void {
    const roster: SimPlayer[] = [];
    const usedNames = new Set<string>();

    const addPlayer = (p: LobbyPlayer, index: number) => {
      usedNames.add(p.name);
      roster.push({
        id: p.id,
        name: p.name,
        color: p.avatarColor || BOT_PROFILES[index % BOT_PROFILES.length].color,
        badge: p.avatarBadge || p.name.slice(0, 2).toUpperCase(),
        isBot: p.isBot,
        disconnected: !p.isBot && Boolean(p.disconnected),
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        layer: LAYER_COUNT - 1,
        facing: 0,
        grounded: true,
        diveTimer: 0,
        recoverTimer: 0,
        diveCooldown: 0,
        stunTimer: 0,
        coyoteTimer: 0,
        jumpBufferTimer: 0,
        prevJumpHeld: false,
        prevDiveHeld: false,
        alive: true,
        eliminatedAt: 0,
        crowns: 0,
        tilesBroken: 0,
        bumpsLanded: 0,
        aiTargetTile: -1,
        aiRetargetTimer: 0,
        aiSkill: 0.52 + ((index * 17) % 40) / 100,
        aiAggression: 0.25 + ((index * 29) % 60) / 100
      });
    };

    const roomPlayers = room.players.slice(0, 10);
    for (let i = 0; i < roomPlayers.length; i++) {
      addPlayer(roomPlayers[i], i);
    }

    // Auto-fill up to 7 players (within 6-8 range, respecting room.maxPlayers up to 10)
    const targetCount = Math.min(10, Math.max(Math.min(7, Math.max(6, room.maxPlayers)), roster.length));
    let botIdx = 0;
    while (roster.length < targetCount) {
      const profile = BOT_PROFILES[botIdx % BOT_PROFILES.length];
      botIdx++;
      let name = profile.name;
      if (usedNames.has(name)) {
        name = `${profile.name} ${botIdx}`;
      }
      usedNames.add(name);
      const idx = roster.length;
      roster.push({
        id: `sf-bot-${idx}`,
        name,
        color: profile.color,
        badge: profile.badge,
        isBot: true,
        disconnected: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        layer: LAYER_COUNT - 1,
        facing: 0,
        grounded: true,
        diveTimer: 0,
        recoverTimer: 0,
        diveCooldown: 0,
        stunTimer: 0,
        coyoteTimer: 0,
        jumpBufferTimer: 0,
        prevJumpHeld: false,
        prevDiveHeld: false,
        alive: true,
        eliminatedAt: 0,
        crowns: 0,
        tilesBroken: 0,
        bumpsLanded: 0,
        aiTargetTile: -1,
        aiRetargetTimer: 0,
        aiSkill: 0.55 + ((idx * 19) % 38) / 100,
        aiAggression: 0.25 + ((idx * 23) % 62) / 100
      });
    }

    this.players = roster;
  }

  public syncRoster(lobbyPlayers: LobbyPlayer[]): void {
    const byId = new Map(lobbyPlayers.map((lp) => [lp.id, lp]));
    const existingIds = new Set(this.players.map((p) => p.id));

    for (const p of this.players) {
      if (p.isBot) continue;
      const lp = byId.get(p.id);
      const wasDisconnected = Boolean(p.disconnected);
      const nowDisconnected = !lp || Boolean(lp.disconnected);
      p.disconnected = nowDisconnected;
      if (nowDisconnected) {
        // Zero stale input while offline; preserve crowns, scores, stats, and position
        this.remoteInputs.set(p.id, 0);
      } else if (lp) {
        p.name = lp.name;
        if (wasDisconnected) {
          // Force immediate full 381-tile keyframe on next snapshot for the rejoining client
          this.forceFullTileSync = true;
        }
      }
    }

    // If any newly-joined human appears in lobbyPlayers, force immediate full tile sync too
    for (const lp of lobbyPlayers) {
      if (!lp.isBot && !lp.disconnected && !existingIds.has(lp.id)) {
        this.forceFullTileSync = true;
      }
    }
  }

  public setInput(playerId: string, mask: number): void {
    this.remoteInputs.set(playerId, mask);
  }

  public rematch(): void {
    this.epoch++;
    this.matchWinnerId = null;
    this.matchWinnerName = null;
    for (let i = 0; i < this.players.length; i++) {
      this.players[i].crowns = 0;
      this.players[i].tilesBroken = 0;
      this.players[i].bumpsLanded = 0;
    }
    this.startRound(1);
  }

  private startRound(roundNum: number): void {
    this.round = roundNum;
    this.phase = 'countdown';
    this.timer = 2.8;
    this.roundElapsed = 0;
    this.roundWinnerId = null;
    this.roundWinnerName = null;
    this.lastCountdownBeep = 4;
    this.humanElimTimer = 0;

    // Reset all hex tiles to intact
    this.tileStates.fill(0);
    this.tileTimers.fill(0);
    this.forceFullTileSync = true;

    // Place players in a clean ring on the top layer (layer 2)
    const count = this.players.length;
    const spawnRadius = count <= 4 ? 125 : 168;
    for (let i = 0; i < count; i++) {
      const p = this.players[i];
      const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
      p.x = Math.cos(angle) * spawnRadius;
      p.y = Math.sin(angle) * spawnRadius;
      p.z = 0;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.layer = LAYER_COUNT - 1;
      p.facing = angle + Math.PI;
      p.grounded = true;
      p.diveTimer = 0;
      p.recoverTimer = 0;
      p.diveCooldown = 0;
      p.stunTimer = 0;
      p.coyoteTimer = 0;
      p.jumpBufferTimer = 0;
      p.prevJumpHeld = false;
      p.prevDiveHeld = false;
      p.alive = true;
      p.eliminatedAt = 0;
      p.aiTargetTile = -1;
      p.aiRetargetTimer = 0;
    }

    // Configure lasers per mode & settings
    const isSweeper = this.settings.mode === 'Laser Sweeper';
    const isGauntlet = this.settings.mode === 'Crown Gauntlet';
    const lasersEnabled = isSweeper || isGauntlet || this.settings.lasers;

    this.lasers = [0, 1, 2].map((layer) => ({
      layer,
      angle: layer * 2.1,
      speed:
        (layer % 2 === 0 ? 1 : -1) *
        (isSweeper ? 1.25 : isGauntlet ? 1.05 : 0.72),
      arms: isSweeper || isGauntlet ? 2 : 1,
      active: lasersEnabled && (isSweeper || isGauntlet),
      length: ARENA_OUTER_RADIUS * 0.96
    }));
  }

  public step(dt: number): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));

    if (this.phase === 'countdown') {
      this.timer -= clampedDt;
      const ceilSec = Math.ceil(this.timer);
      if (ceilSec < this.lastCountdownBeep && ceilSec > 0) {
        this.lastCountdownBeep = ceilSec;
        this.pushSfx('countdown');
      }
      if (this.timer <= 0) {
        this.phase = 'playing';
        this.timer = 0;
        this.pushSfx('go');
      }
      return;
    }

    if (this.phase === 'round_over') {
      this.timer -= clampedDt;
      this.stepTiles(clampedDt);
      if (this.timer <= 0) {
        if (this.matchWinnerId) {
          this.phase = 'match_over';
        } else {
          this.startRound(this.round + 1);
        }
      }
      return;
    }

    if (this.phase === 'match_over') {
      return;
    }

    // Active gameplay tick
    this.roundElapsed += clampedDt;
    this.timer = this.roundElapsed;

    this.stepLasers(clampedDt);
    this.stepTiles(clampedDt);
    this.stepPlayers(clampedDt);
    this.resolvePlayerCollisions();
    this.checkLaserHits();
    this.checkRoundEnd(clampedDt);
  }

  private stepLasers(dt: number): void {
    const isSweeper = this.settings.mode === 'Laser Sweeper';
    const isGauntlet = this.settings.mode === 'Crown Gauntlet';
    const lasersEnabled = isSweeper || isGauntlet || this.settings.lasers;
    if (!lasersEnabled) return;

    // Gentle escalation over round duration so matches stay electric
    const speedRamp = 1 + Math.min(0.85, this.roundElapsed / 55);

    for (let i = 0; i < this.lasers.length; i++) {
      const l = this.lasers[i];
      if (!isSweeper && !isGauntlet) {
        // In Hex-A-Gone 3-Layer with lasers toggle ON, activate lower floors after 7s and top after 16s
        if (l.layer < 2 && this.roundElapsed >= 7) l.active = true;
        if (l.layer === 2 && this.roundElapsed >= 16) l.active = true;
      } else {
        l.active = true;
      }
      if (l.active) {
        l.angle += l.speed * speedRamp * dt;
        if (l.angle > Math.PI * 2) l.angle -= Math.PI * 2;
        if (l.angle < -Math.PI * 2) l.angle += Math.PI * 2;
      }
    }
  }

  private stepTiles(dt: number): void {
    for (let i = 0; i < TOTAL_TILES; i++) {
      if (this.tileStates[i] === 1) {
        this.tileTimers[i] -= dt;
        if (this.tileTimers[i] <= 0) {
          this.tileStates[i] = 2;
          this.tileTimers[i] = 0;
          const layer = Math.floor(i / TILES_PER_LAYER);
          const localIdx = i - layer * TILES_PER_LAYER;
          const meta = HEX_TILES[localIdx];
          this.pendingFx.push({
            type: 'tileDrop',
            x: meta.x,
            y: meta.y,
            z: 0,
            layer,
            tileIdx: localIdx
          });
          this.pushSfx('drop');
        }
      }
    }
  }

  private hasSolidFloorUnder(x: number, y: number, layer: number): number {
    const offset = layer * TILES_PER_LAYER;
    const centerIdx = getTileIndexAtWorld(x, y);
    if (centerIdx >= 0 && this.tileStates[offset + centerIdx] !== 2) {
      return centerIdx;
    }
    // Forgiving foot radius probes so players don't clip through hex seams
    const footR = PLAYER_RADIUS * 0.62;
    const probes: ReadonlyArray<readonly [number, number]> = [
      [footR, 0],
      [-footR, 0],
      [0, footR],
      [0, -footR]
    ];
    for (let i = 0; i < probes.length; i++) {
      const idx = getTileIndexAtWorld(x + probes[i][0], y + probes[i][1]);
      if (idx >= 0 && this.tileStates[offset + idx] !== 2) {
        return idx;
      }
    }
    return -1;
  }

  private triggerTileCrack(layer: number, localIdx: number, player: SimPlayer): void {
    const globalIdx = layer * TILES_PER_LAYER + localIdx;
    if (this.tileStates[globalIdx] === 0) {
      this.tileStates[globalIdx] = 1;
      this.tileTimers[globalIdx] = this.decayDuration;
      player.tilesBroken++;
      this.pushSfx('crack');
    }
  }

  private stepPlayers(dt: number): void {
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (!p.alive) continue;

      // Obtain input bitmask (AI or human)
      const mask = p.isBot
        ? computeBotInput(p, this.players, this.tileStates, this.tileTimers, this.lasers, dt)
        : this.remoteInputs.get(p.id) ?? 0;

      const jumpHeld = (mask & IN_JUMP) !== 0;
      const diveHeld = (mask & IN_DIVE) !== 0;
      const jumpPressed = jumpHeld && !p.prevJumpHeld;
      const divePressed = diveHeld && !p.prevDiveHeld;
      p.prevJumpHeld = jumpHeld;
      p.prevDiveHeld = diveHeld;

      // Timers
      if (p.diveCooldown > 0) p.diveCooldown = Math.max(0, p.diveCooldown - dt);
      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
      if (p.coyoteTimer > 0) p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
      if (p.jumpBufferTimer > 0) p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);

      if (jumpPressed) {
        p.jumpBufferTimer = JUMP_BUFFER_TIME;
      }

      // Movement vector
      let ix = 0;
      let iy = 0;
      if (mask & IN_LEFT) ix -= 1;
      if (mask & IN_RIGHT) ix += 1;
      if (mask & IN_UP) iy -= 1;
      if (mask & IN_DOWN) iy += 1;
      const mag = Math.hypot(ix, iy);
      if (mag > 0) {
        ix /= mag;
        iy /= mag;
      }

      // Dive-Dash trigger
      if (divePressed && p.diveCooldown <= 0 && p.diveTimer <= 0 && p.recoverTimer <= 0 && p.stunTimer <= 0) {
        const dirAngle = mag > 0 ? Math.atan2(iy, ix) : p.facing;
        p.facing = dirAngle;
        p.vx = Math.cos(dirAngle) * DIVE_SPEED;
        p.vy = Math.sin(dirAngle) * DIVE_SPEED;
        p.vz = Math.max(p.vz, DIVE_UP_BOOST);
        p.grounded = false;
        p.diveTimer = DIVE_DURATION;
        p.diveCooldown = DIVE_COOLDOWN;
        this.pendingFx.push({
          type: 'dive',
          x: p.x,
          y: p.y,
          z: p.z,
          layer: p.layer,
          color: p.color
        });
        this.pushSfx('dive');
      }

      // Horizontal motion
      if (p.diveTimer > 0) {
        p.diveTimer -= dt;
        // Slight steering during dive
        if (mag > 0) {
          p.vx += ix * 140 * dt;
          p.vy += iy * 140 * dt;
        }
        p.vx *= Math.pow(0.88, dt * 60);
        p.vy *= Math.pow(0.88, dt * 60);
        if (p.diveTimer <= 0) {
          p.diveTimer = 0;
          p.recoverTimer = DIVE_RECOVER;
        }
      } else if (p.recoverTimer > 0) {
        p.recoverTimer -= dt;
        p.vx *= Math.pow(0.84, dt * 60);
        p.vy *= Math.pow(0.84, dt * 60);
        if (p.recoverTimer < 0) p.recoverTimer = 0;
      } else if (p.stunTimer > 0) {
        p.vx *= Math.pow(0.92, dt * 60);
        p.vy *= Math.pow(0.92, dt * 60);
      } else {
        const targetVx = ix * MOVE_SPEED;
        const targetVy = iy * MOVE_SPEED;
        const accel = p.grounded ? GROUND_ACCEL : AIR_ACCEL;
        const blend = Math.min(1, accel * dt);
        p.vx += (targetVx - p.vx) * blend;
        p.vy += (targetVy - p.vy) * blend;
        if (mag > 0) {
          p.facing = Math.atan2(iy, ix);
        }
      }

      // Jump execution (with coyote time + jump buffer)
      if (
        p.jumpBufferTimer > 0 &&
        (p.grounded || p.coyoteTimer > 0) &&
        p.diveTimer <= 0 &&
        p.recoverTimer <= 0 &&
        p.stunTimer <= 0
      ) {
        p.vz = JUMP_VELOCITY;
        p.grounded = false;
        p.coyoteTimer = 0;
        p.jumpBufferTimer = 0;
        this.pendingFx.push({
          type: 'jump',
          x: p.x,
          y: p.y,
          z: 0,
          layer: p.layer,
          color: p.color
        });
        this.pushSfx('jump');
      }

      // Integrate horizontal position & soft outer boundary clamp
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const maxR = ARENA_OUTER_RADIUS + 85;
      const rDist = Math.hypot(p.x, p.y);
      if (rDist > maxR) {
        const s = maxR / rDist;
        p.x *= s;
        p.y *= s;
      }

      // Vertical physics & hex floor landing
      const prevZ = p.z;
      if (!p.grounded) {
        p.vz -= GRAVITY * dt;
        p.z += p.vz * dt;
      }

      const floorTileIdx = this.hasSolidFloorUnder(p.x, p.y, p.layer);

      if (p.grounded) {
        if (floorTileIdx >= 0) {
          p.z = 0;
          p.vz = 0;
          this.triggerTileCrack(p.layer, floorTileIdx, p);
        } else {
          // Stepped off into a hole! Grant brief coyote time
          p.grounded = false;
          p.coyoteTimer = COYOTE_TIME;
        }
      } else {
        // Check landing when descending across z = 0
        if (prevZ >= -6 && p.z <= 0 && p.vz <= 0 && floorTileIdx >= 0) {
          p.z = 0;
          p.vz = 0;
          p.grounded = true;
          this.triggerTileCrack(p.layer, floorTileIdx, p);
        } else if (p.z < LAYER_DROP_Z && p.layer > 0) {
          // Transition cleanly to the layer below!
          p.layer -= 1;
          p.z = LAYER_ENTRY_Z;
          p.vz = Math.max(p.vz, -260);
          p.aiTargetTile = -1;
          this.pendingFx.push({
            type: 'layerFall',
            x: p.x,
            y: p.y,
            z: p.z,
            layer: p.layer,
            color: p.color
          });
          this.pushSfx('layerFall');
        } else if (p.layer === 0 && p.z < ELIM_DROP_Z) {
          // Eliminated into the neon void!
          p.alive = false;
          p.eliminatedAt = this.roundElapsed;
          this.pendingFx.push({
            type: 'elim',
            x: p.x,
            y: p.y,
            z: p.z,
            layer: 0,
            color: p.color
          });
          this.pushSfx('elim');
        }
      }
    }
  }

  private resolvePlayerCollisions(): void {
    const minDist = PLAYER_RADIUS * 2;
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive || a.layer !== b.layer) continue;
        if (Math.abs(a.z - b.z) > 26) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= 0.001 || dist >= minDist) continue;

        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.5;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        // Dive-Dash Rival Bump!
        const aDiving = a.diveTimer > 0;
        const bDiving = b.diveTimer > 0;
        if (aDiving && !bDiving) {
          b.vx = nx * 365;
          b.vy = ny * 365;
          b.vz = Math.max(b.vz, 130);
          b.grounded = false;
          b.stunTimer = 0.28;
          a.vx *= 0.35;
          a.vy *= 0.35;
          a.bumpsLanded++;
          this.pendingFx.push({
            type: 'bump',
            x: (a.x + b.x) * 0.5,
            y: (a.y + b.y) * 0.5,
            z: Math.max(a.z, b.z) + 12,
            layer: a.layer,
            color: a.color
          });
          this.pushSfx('bump');
        } else if (bDiving && !aDiving) {
          a.vx = -nx * 365;
          a.vy = -ny * 365;
          a.vz = Math.max(a.vz, 130);
          a.grounded = false;
          a.stunTimer = 0.28;
          b.vx *= 0.35;
          b.vy *= 0.35;
          b.bumpsLanded++;
          this.pendingFx.push({
            type: 'bump',
            x: (a.x + b.x) * 0.5,
            y: (a.y + b.y) * 0.5,
            z: Math.max(a.z, b.z) + 12,
            layer: a.layer,
            color: b.color
          });
          this.pushSfx('bump');
        } else {
          // Gentle elastic bounce between runners
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const relDot = rvx * nx + rvy * ny;
          if (relDot < 0) {
            const imp = -relDot * 0.45;
            a.vx -= nx * imp;
            a.vy -= ny * imp;
            b.vx += nx * imp;
            b.vy += ny * imp;
          }
        }
      }
    }
  }

  private checkLaserHits(): void {
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (!p.alive || p.stunTimer > 0) continue;
      // Players can cleanly jump over the sweeping laser beam!
      if (p.z > LASER_CLEAR_Z || p.z < -18) continue;

      const laser = this.lasers[p.layer];
      if (!laser || !laser.active) continue;

      const armStep = (Math.PI * 2) / laser.arms;
      for (let a = 0; a < laser.arms; a++) {
        const ang = laser.angle + a * armStep;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        // Project player onto beam segment [16, laser.length]
        const proj = p.x * cosA + p.y * sinA;
        if (proj < 14 || proj > laser.length) continue;

        const perpX = p.x - proj * cosA;
        const perpY = p.y - proj * sinA;
        const perpDist = Math.hypot(perpX, perpY);
        if (perpDist < PLAYER_RADIUS + 6) {
          // Tangential knockback in sweep direction + slight radial push
          const dir = laser.speed >= 0 ? 1 : -1;
          const tx = -sinA * dir;
          const ty = cosA * dir;
          p.vx = tx * 390 + cosA * 110;
          p.vy = ty * 390 + sinA * 110;
          p.vz = 170;
          p.grounded = false;
          p.stunTimer = 0.34;
          p.diveTimer = 0;
          this.pendingFx.push({
            type: 'laserHit',
            x: p.x,
            y: p.y,
            z: p.z + 10,
            layer: p.layer,
            color: '#F43F5E'
          });
          this.pushSfx('laserHit');
          break;
        }
      }
    }
  }

  private checkRoundEnd(dt: number): void {
    let aliveCount = 0;
    let lastAlive: SimPlayer | null = null;
    for (let i = 0; i < this.players.length; i++) {
      if (this.players[i].alive) {
        aliveCount++;
        lastAlive = this.players[i];
      }
    }

    const total = this.players.length;
    const normalEnd = (total > 1 && aliveCount <= 1) || (total === 1 && aliveCount === 0);

    let winner: SimPlayer | null = null;
    if (normalEnd) {
      this.humanElimTimer = 0;
      winner = lastAlive;
      if (!winner) {
        // Pick whoever survived longest
        let bestTime = -1;
        for (let i = 0; i < this.players.length; i++) {
          if (this.players[i].eliminatedAt > bestTime) {
            bestTime = this.players[i].eliminatedAt;
            winner = this.players[i];
          }
        }
      }
    } else if (total > 1 && aliveCount > 1) {
      const humans = this.players.filter((p) => !p.isBot);
      const aliveHumans = humans.filter((p) => p.alive);
      if (humans.length > 0 && aliveHumans.length === 0) {
        this.humanElimTimer += dt;
        if (this.humanElimTimer < 0.9) return;
        this.humanElimTimer = 0;
        const aliveBots = this.players
          .filter((p) => p.alive)
          .sort(
            (a, b) =>
              b.layer - a.layer ||
              b.crowns - a.crowns ||
              b.tilesBroken - a.tilesBroken
          );
        winner = aliveBots[0] ?? lastAlive;
      } else {
        this.humanElimTimer = 0;
        return;
      }
    } else {
      this.humanElimTimer = 0;
      return;
    }

    if (winner) {
      winner.crowns += 1;
      this.roundWinnerId = winner.id;
      this.roundWinnerName = winner.name;
      if (winner.crowns >= this.settings.roundsToWin) {
        this.matchWinnerId = winner.id;
        this.matchWinnerName = winner.name;
        this.pushSfx('victory');
      } else {
        this.pushSfx('crown');
      }
    }

    this.phase = 'round_over';
    this.timer = 3.1;
  }

  private pushSfx(key: SfxKey): void {
    if (this.pendingSfx.length < 8 && !this.pendingSfx.includes(key)) {
      this.pendingSfx.push(key);
    }
  }

  private encodeTileChar(globalIdx: number): string {
    const st = this.tileStates[globalIdx];
    if (st === 0) return '0';
    if (st === 2) return '9';
    // Cracking progress '1' (fresh crack) .. '8' (about to drop)
    const frac = 1 - Math.max(0, Math.min(1, this.tileTimers[globalIdx] / this.decayDuration));
    const bucket = 1 + Math.min(7, Math.floor(frac * 8));
    return String(bucket);
  }

  public buildSnapshot(): SkyFallSnapshot {
    this.seq++;
    const isKeyframe = this.forceFullTileSync || this.seq % 25 === 0;
    let tileFull: string | undefined;
    let tileDiff: Array<[number, string]> | undefined;

    if (isKeyframe) {
      let full = '';
      for (let i = 0; i < TOTAL_TILES; i++) {
        const ch = this.encodeTileChar(i);
        this.lastSentTileChars[i] = ch;
        full += ch;
      }
      tileFull = full;
      this.forceFullTileSync = false;
    } else {
      const diffs: Array<[number, string]> = [];
      for (let i = 0; i < TOTAL_TILES; i++) {
        const ch = this.encodeTileChar(i);
        if (ch !== this.lastSentTileChars[i]) {
          this.lastSentTileChars[i] = ch;
          diffs.push([i, ch]);
        }
      }
      if (diffs.length > 0) {
        tileDiff = diffs;
      }
    }

    const players: NetPlayerState[] = this.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      badge: p.badge,
      isBot: p.isBot,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      z: Math.round(p.z * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      layer: p.layer,
      facing: Math.round(p.facing * 100) / 100,
      grounded: p.grounded,
      diving: p.diveTimer > 0,
      recovering: p.recoverTimer > 0,
      stunned: p.stunTimer > 0,
      diveCd: Math.round(p.diveCooldown * 100) / 100,
      alive: p.alive,
      crowns: p.crowns,
      tilesBroken: p.tilesBroken,
      bumpsLanded: p.bumpsLanded
    }));

    const lasers: NetLaserState[] = this.lasers.map((l) => ({
      layer: l.layer,
      angle: Math.round(l.angle * 1000) / 1000,
      arms: l.arms,
      active: l.active,
      length: l.length
    }));

    const snap: SkyFallSnapshot = {
      type: 'sf:snap',
      epoch: this.epoch,
      seq: this.seq,
      phase: this.phase,
      round: this.round,
      roundsToWin: this.settings.roundsToWin,
      timer: Math.round(this.timer * 100) / 100,
      mode: this.settings.mode,
      roundWinnerId: this.roundWinnerId,
      roundWinnerName: this.roundWinnerName,
      matchWinnerId: this.matchWinnerId,
      matchWinnerName: this.matchWinnerName,
      players,
      lasers,
      tileFull,
      tileDiff,
      fx: this.pendingFx,
      sfx: this.pendingSfx
    };

    this.pendingFx = [];
    this.pendingSfx = [];
    return snap;
  }
}
