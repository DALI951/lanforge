import type { LobbyPlayer } from '@shared/types';
import { PropHuntAI } from './ai';
import {
  buildMap,
  getDefaultSmallPropForMap,
  getDefaultTinyPropForMap,
  WORLD_H,
  WORLD_W
} from './maps';
import { getPropDef } from './props';
import type {
  AwardCard,
  BlasterBeam,
  ClientInputState,
  DoorState,
  EventPacket,
  FloatingCallout,
  GameConfig,
  MapDefinition,
  MatchPhase,
  PlayerRoundStats,
  RadarPing,
  RoundSummary,
  Segment,
  SimPlayer,
  SnapshotPacket,
  TauntRipple
} from './types';
import {
  buildOcclusionSegments,
  castRay,
  getDoorRect,
  isPointInRect,
  isPointInSeekerVision,
  normalizeAngle,
  rayCircleDist,
  resolveCircleRect,
  snapAngleTo90
} from './visibility';

const BOT_NAMES = [
  { name: 'LampChad', color: '#34D399', badge: 'LC' },
  { name: 'MugNinja', color: '#FBBF24', badge: 'MN' },
  { name: 'ChairLord', color: '#38BDF8', badge: 'CL' },
  { name: 'StapleSpy', color: '#F472B6', badge: 'SS' },
  { name: 'CrateGhost', color: '#A78BFA', badge: 'CG' },
  { name: 'PixelSneak', color: '#FB923C', badge: 'PS' },
  { name: 'BinGoblin', color: '#2DD4BF', badge: 'BG' },
  { name: 'DeskMime', color: '#FACC15', badge: 'DM' },
  { name: 'ToneDeaf', color: '#FB7185', badge: 'TD' }
];

const BASE_HIDER_SPEED = 200;
const SEEKER_SPEED = 208;
const SEEKER_MAX_HP = 100;
const BLASTER_RANGE = 290;
const BLASTER_DAMAGE = 42;
const WRONG_SHOT_PENALTY = 12;
const BLASTER_COOLDOWN = 0.42;
const TAUNT_COOLDOWN = 5.0;
const TAUNT_BONUS_SCORE = 50;
const AUTO_TAUNT_INTERVAL = 26.0;
const RADAR_COOLDOWN = 15.0;
const MORPH_RANGE = 88;
const DOOR_RANGE = 88;

function emptyStats(): PlayerRoundStats {
  return {
    taunts: 0,
    morphs: 0,
    wrongShots: 0,
    hits: 0,
    catches: 0,
    distanceMoved: 0,
    timeAlive: 0,
    timeNearSeeker: 0,
    damageTaken: 0,
    survivalBonus: 0,
    scoreGained: 0
  };
}

export function computeSeekerCount(totalPlayers: number): number {
  if (totalPlayers <= 4) return 1;
  if (totalPlayers <= 7) return 2;
  return 3;
}

export class PropHuntSimulation {
  public config: GameConfig;
  public map: MapDefinition;
  public doors: DoorState[] = [];
  public players: SimPlayer[] = [];
  public ripples: TauntRipple[] = [];
  public beams: BlasterBeam[] = [];
  public radars: RadarPing[] = [];
  public callouts: FloatingCallout[] = [];
  public phase: MatchPhase = 'hide';
  public phaseLeft = 20;
  public roundNumber = 0;
  public roundSeed = 1;
  public summary: RoundSummary | null = null;

  private ai = new PropHuntAI();
  private inputs = new Map<string, ClientInputState>();
  private lastActionSeq = new Map<string, number>();
  private segments: Segment[] = [];
  private seq = 0;
  private effectId = 1;
  private lastTickSecond = -1;
  private onEvent?: (ev: EventPacket) => void;
  private preferHostRole: 'auto' | 'seeker' | 'hider' = 'auto';
  private humanElimTimer = 0;

  constructor(config: GameConfig, lobbyPlayers: LobbyPlayer[], onEvent?: (ev: EventPacket) => void) {
    this.config = { ...config };
    this.onEvent = onEvent;
    this.roundSeed = Math.floor(Math.random() * 99999) + 1;
    this.map = buildMap(config.mapName, config.mode === 'Tiny Props Only', this.roundSeed);
    this.syncRoster(lobbyPlayers);
    this.startRound();
  }

  public setHostRolePreference(role: 'auto' | 'seeker' | 'hider'): void {
    this.preferHostRole = role;
  }

  public getHostRolePreference(): 'auto' | 'seeker' | 'hider' {
    return this.preferHostRole;
  }

  public updateConfig(patch: Partial<GameConfig>): void {
    this.config = { ...this.config, ...patch };
  }

  public syncRoster(lobbyPlayers: LobbyPlayer[]): void {
    const existing = new Map(this.players.map((p) => [p.id, p]));
    const incomingById = new Map(lobbyPlayers.map((lp) => [lp.id, lp]));
    const next: SimPlayer[] = [];
    const seen = new Set<string>();

    // 1. Retain & update ALL existing match participants (NEVER drop disconnected players — preserve role, prop, locked, HP, score, stats!)
    for (const prev of this.players) {
      if (prev.id.startsWith('ph-bot-')) continue;
      seen.add(prev.id);
      const lp = incomingById.get(prev.id);
      const wasDisc = Boolean(prev.disconnected);
      if (lp) {
        const nowDisc = Boolean(lp.disconnected);
        prev.name = lp.name;
        prev.color = lp.avatarColor;
        prev.badge = lp.avatarBadge;
        prev.isBot = lp.isBot;
        prev.isHost = lp.isHost;
        prev.disconnected = nowDisc;
        if (nowDisc) {
          this.inputs.delete(prev.id);
          this.lastActionSeq.set(prev.id, 0);
          prev.vx = 0;
          prev.vy = 0;
        } else if (wasDisc && !nowDisc) {
          // Rejoined! Reset lastActionSeq so restarted client actionSeq (1, 2, ...) works immediately
          this.lastActionSeq.set(prev.id, 0);
          this.inputs.delete(prev.id);
        }
      } else {
        prev.disconnected = true;
        this.inputs.delete(prev.id);
        this.lastActionSeq.set(prev.id, 0);
        prev.vx = 0;
        prev.vy = 0;
      }
      next.push(prev);
    }

    // 2. Add any brand-new lobby players
    for (const lp of lobbyPlayers) {
      if (seen.has(lp.id)) continue;
      seen.add(lp.id);
      const spawn = this.map.hiderSpawns[next.length % Math.max(1, this.map.hiderSpawns.length)] ?? { x: 200, y: 200 };
      const joiningMidHunt = this.phase === 'hunt' || this.phase === 'round_end';
      const defaultPropId =
        this.config.mode === 'Tiny Props Only'
          ? getDefaultTinyPropForMap(this.config.mapName)
          : getDefaultSmallPropForMap(this.config.mapName);
      const defaultProp = getPropDef(defaultPropId);
      next.push({
        id: lp.id,
        name: lp.name,
        color: lp.avatarColor,
        badge: lp.avatarBadge,
        isBot: lp.isBot,
        isHost: lp.isHost,
        disconnected: Boolean(lp.disconnected),
        role: joiningMidHunt ? 'spectator' : 'hider',
        originalRole: joiningMidHunt ? 'spectator' : 'hider',
        x: spawn.x,
        y: spawn.y,
        vx: 0,
        vy: 0,
        angle: 0,
        propDefId: defaultPropId,
        propAngle: 0,
        locked: false,
        hp: defaultProp.hp,
        maxHp: defaultProp.hp,
        score: 0,
        alive: !joiningMidHunt,
        spottedTimer: 0,
        tauntCooldown: 0,
        autoTauntTimer: AUTO_TAUNT_INTERVAL,
        fireCooldown: 0,
        radarCooldown: 0,
        morphCooldown: 0,
        stunTimer: 0,
        hitFlash: 0,
        morphFlash: 0,
        respawnTimer: 0,
        timesSeeker: 0,
        roundStats: emptyStats()
      });
    }

    // 3. Keep existing ph-bot-* bots or auto-fill AI bots in Solo AI Practice / 1-player rooms
    const existingBots = this.players.filter((p) => p.id.startsWith('ph-bot-'));
    if (existingBots.length > 0 && this.roundNumber > 0) {
      for (const bot of existingBots) {
        if (next.length < 10) next.push(bot);
      }
    } else {
      const needBots = this.config.mode === 'Solo AI Practice' ? Math.max(0, 6 - next.length) : next.length < 2 ? 5 : 0;
      for (let i = 0; i < needBots; i++) {
        const botId = `ph-bot-${i + 1}`;
        const prev = existing.get(botId);
        if (prev) {
          next.push(prev);
        } else {
          const meta = BOT_NAMES[i % BOT_NAMES.length];
          next.push({
            id: botId,
            name: `${meta.name} (AI)`,
            color: meta.color,
            badge: meta.badge,
            isBot: true,
            isHost: false,
            disconnected: false,
            role: 'hider',
            originalRole: 'hider',
            x: 200,
            y: 200,
            vx: 0,
            vy: 0,
            angle: 0,
            propDefId: getDefaultSmallPropForMap(this.config.mapName),
            propAngle: 0,
            locked: false,
            hp: 70,
            maxHp: 70,
            score: 0,
            alive: true,
            spottedTimer: 0,
            tauntCooldown: 0,
            autoTauntTimer: AUTO_TAUNT_INTERVAL,
            fireCooldown: 0,
            radarCooldown: 0,
            morphCooldown: 0,
            stunTimer: 0,
            hitFlash: 0,
            morphFlash: 0,
            respawnTimer: 0,
            timesSeeker: 0,
            roundStats: emptyStats()
          });
        }
      }
    }

    this.players = next.slice(0, 10);
  }

  public startRound(overrideConfig?: Partial<GameConfig>): void {
    if (overrideConfig) this.updateConfig(overrideConfig);
    this.roundNumber++;
    this.roundSeed = (this.roundSeed * 1664525 + 1013904223) >>> 0;
    this.map = buildMap(
      this.config.mapName,
      this.config.mode === 'Tiny Props Only',
      this.roundSeed
    );
    this.doors = this.map.doors.map((d) => ({
      ...d,
      openAmt: d.open ? 1 : 0,
      openCooldown: 0
    }));
    this.ripples = [];
    this.beams = [];
    this.radars = [];
    this.callouts = [];
    this.summary = null;
    this.ai.reset();
    this.inputs.clear();
    this.lastActionSeq.clear();
    this.lastTickSecond = -1;
    this.humanElimTimer = 0;
    this.phase = 'hide';
    this.phaseLeft = this.config.hideSeconds;

    // Assign Seeker count automatically & rotate fairly (prefer connected players over disconnected ones)
    const connectedCount = this.players.filter((p) => !p.disconnected).length;
    const seekerCount = Math.min(
      Math.max(1, computeSeekerCount(Math.max(2, connectedCount))),
      Math.max(1, this.players.length - 1)
    );
    const sorted = [...this.players].sort((a, b) => {
      if (Boolean(a.disconnected) !== Boolean(b.disconnected)) {
        return a.disconnected ? 1 : -1;
      }
      if (this.preferHostRole === 'seeker') {
        if (a.isHost) return -1;
        if (b.isHost) return 1;
      } else if (this.preferHostRole === 'hider') {
        if (a.isHost) return 1;
        if (b.isHost) return -1;
      }
      if (a.timesSeeker !== b.timesSeeker) return a.timesSeeker - b.timesSeeker;
      return Math.random() - 0.5;
    });

    const seekerIds = new Set(sorted.slice(0, seekerCount).map((p) => p.id));
    const defaultPropId =
      this.config.mode === 'Tiny Props Only'
        ? getDefaultTinyPropForMap(this.config.mapName)
        : getDefaultSmallPropForMap(this.config.mapName);
    const defaultProp = getPropDef(defaultPropId);

    let sIdx = 0;
    let hIdx = 0;
    for (const p of this.players) {
      const isSeeker = seekerIds.has(p.id);
      p.role = isSeeker ? 'seeker' : 'hider';
      p.originalRole = p.role;
      if (isSeeker) p.timesSeeker++;
      p.vx = 0;
      p.vy = 0;
      p.locked = false;
      p.alive = true;
      p.spottedTimer = 0;
      p.tauntCooldown = 0;
      p.autoTauntTimer = AUTO_TAUNT_INTERVAL + Math.random() * 6;
      p.fireCooldown = 0;
      p.radarCooldown = isSeeker ? 4 : 0; // small warmup so seekers don't ping at t=0
      p.morphCooldown = 0;
      p.stunTimer = 0;
      p.hitFlash = 0;
      p.morphFlash = 0;
      p.respawnTimer = 0;
      p.roundStats = emptyStats();

      if (isSeeker) {
        const sp = this.map.seekerSpawns[sIdx % this.map.seekerSpawns.length];
        sIdx++;
        p.x = sp.x + (sIdx > 3 ? (sIdx - 3) * 14 : 0);
        p.y = sp.y;
        p.angle = -Math.PI / 2;
        p.hp = SEEKER_MAX_HP;
        p.maxHp = SEEKER_MAX_HP;
        p.propDefId = defaultPropId;
      } else {
        const hpSpawn = this.map.hiderSpawns[hIdx % this.map.hiderSpawns.length];
        hIdx++;
        p.x = hpSpawn.x;
        p.y = hpSpawn.y;
        p.angle = Math.random() * Math.PI * 2;
        p.propDefId = defaultPropId;
        p.propAngle = 0;
        p.hp = defaultProp.hp;
        p.maxHp = defaultProp.hp;
      }
    }

    this.segments = buildOcclusionSegments(this.map.walls, this.doors);
  }

  public skipHidePhase(): void {
    if (this.phase === 'hide') {
      this.beginHuntPhase();
    }
  }

  private beginHuntPhase(): void {
    this.phase = 'hunt';
    this.phaseLeft = this.config.roundSeconds;
    this.lastTickSecond = -1;
    // Automatically unlock and swing open Seeker lobby doors!
    for (const d of this.doors) {
      if (d.id.includes('_lob_')) {
        d.open = true;
      }
    }
    this.emit({ t: 'ph:ev', kind: 'hunt_start', x: WORLD_W / 2, y: WORLD_H / 2 });
    this.addCallout(this.map.seekerLobby.x + 150, this.map.seekerLobby.y + 80, 'HUNT BEGINS!', '#FB7185');
  }

  public setPlayerInput(playerId: string, input: ClientInputState): void {
    this.inputs.set(playerId, input);
  }

  private emit(ev: EventPacket): void {
    this.onEvent?.(ev);
  }

  private addCallout(x: number, y: number, text: string, color: string): void {
    if (this.callouts.length >= 32) this.callouts.shift();
    this.callouts.push({ id: this.effectId++, x, y, text, color, age: 0, maxAge: 1.15 });
  }

  public step(rawDt: number): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // Animate doors & decay static prop hit flashes
    for (const d of this.doors) {
      const target = d.open ? 1 : 0;
      const rate = 6.5;
      if (d.openAmt < target) d.openAmt = Math.min(target, d.openAmt + dt * rate);
      else if (d.openAmt > target) d.openAmt = Math.max(target, d.openAmt - dt * rate);
      if (d.openCooldown > 0) d.openCooldown = Math.max(0, d.openCooldown - dt);
    }
    for (const sp of this.map.staticProps) {
      if (sp.hitFlash > 0) sp.hitFlash = Math.max(0, sp.hitFlash - dt * 3.8);
    }

    this.segments = buildOcclusionSegments(this.map.walls, this.doors);

    // Update transient effects
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      r.radius = (r.age / r.maxAge) * r.maxRadius;
      if (r.age >= r.maxAge) this.ripples.splice(i, 1);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].age += dt;
      if (this.beams[i].age >= this.beams[i].maxAge) this.beams.splice(i, 1);
    }
    for (let i = this.radars.length - 1; i >= 0; i--) {
      this.radars[i].age += dt;
      if (this.radars[i].age >= this.radars[i].maxAge) this.radars.splice(i, 1);
    }
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.age += dt;
      c.y -= dt * 26;
      if (c.age >= c.maxAge) this.callouts.splice(i, 1);
    }

    if (this.phase === 'round_end') return;

    // Phase timer
    this.phaseLeft -= dt;
    const ceilSec = Math.ceil(this.phaseLeft);
    if (
      (this.phase === 'hide' && ceilSec <= 5 && ceilSec >= 1) ||
      (this.phase === 'hunt' && ceilSec <= 10 && ceilSec >= 1)
    ) {
      if (ceilSec !== this.lastTickSecond) {
        this.lastTickSecond = ceilSec;
        this.emit({ t: 'ph:ev', kind: 'countdown_tick', x: 0, y: 0, text: String(ceilSec) });
      }
    }

    if (this.phase === 'hide' && this.phaseLeft <= 0) {
      this.beginHuntPhase();
    } else if (this.phase === 'hunt' && this.phaseLeft <= 0) {
      this.finishRound('hiders', 'Time expired! Sneaky props outsmarted the scanners.');
      return;
    }

    const tinyOnly = this.config.mode === 'Tiny Props Only';

    // Run AI inputs & step each player
    for (const p of this.players) {
      if (p.tauntCooldown > 0) p.tauntCooldown = Math.max(0, p.tauntCooldown - dt);
      if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      if (p.radarCooldown > 0) p.radarCooldown = Math.max(0, p.radarCooldown - dt);
      if (p.morphCooldown > 0) p.morphCooldown = Math.max(0, p.morphCooldown - dt);
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt * 3.5);
      if (p.morphFlash > 0) p.morphFlash = Math.max(0, p.morphFlash - dt * 3.0);
      if (p.spottedTimer > 0) p.spottedTimer = Math.max(0, p.spottedTimer - dt);

      // Handle Infection respawn timer
      if (!p.alive && p.respawnTimer > 0) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0 && this.config.mode === 'Infection Seekers') {
          p.role = 'seeker';
          p.alive = true;
          p.locked = false;
          p.hp = SEEKER_MAX_HP;
          p.maxHp = SEEKER_MAX_HP;
          const sp = this.map.seekerSpawns[Math.floor(Math.random() * this.map.seekerSpawns.length)];
          p.x = sp.x;
          p.y = sp.y;
          p.radarCooldown = 5;
          this.addCallout(p.x, p.y - 24, 'INFECTED SEEKER!', '#FB7185');
        }
        continue;
      }

      if (!p.alive || p.role === 'spectator') continue;

      if (p.disconnected && !p.isBot) {
        p.vx = 0;
        p.vy = 0;
        continue;
      }

      if (p.stunTimer > 0) {
        p.stunTimer = Math.max(0, p.stunTimer - dt);
        p.vx = 0;
        p.vy = 0;
        if (p.stunTimer === 0 && p.role === 'seeker') {
          p.hp = 45;
          this.addCallout(p.x, p.y - 22, 'SCANNER ONLINE', '#38BDF8');
        }
        continue;
      }

      const input = p.isBot
        ? this.ai.computeInput(p, dt, this.phase, this.map, this.doors, this.players, this.ripples, this.segments, tinyOnly)
        : this.inputs.get(p.id);

      if (!input) continue;

      // Update facing/aim angle
      if (Number.isFinite(input.angle)) {
        p.angle = normalizeAngle(input.angle);
      }

      // Movement
      const isLockedHider = p.role === 'hider' && p.locked;
      let mx = isLockedHider ? 0 : Math.max(-1, Math.min(1, input.moveX || 0));
      let my = isLockedHider ? 0 : Math.max(-1, Math.min(1, input.moveY || 0));
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }

      const propDef = getPropDef(p.propDefId);
      const speed = p.role === 'seeker' ? SEEKER_SPEED : BASE_HIDER_SPEED * propDef.speedMult;
      const radius = p.role === 'seeker' ? 16 : propDef.radius;

      // During Hide Phase, keep Seekers inside their blindfolded lobby
      p.vx = mx * speed;
      p.vy = my * speed;
      const prevX = p.x;
      const prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Resolve world walls & closed doors
      const pos = { x: p.x, y: p.y };
      for (const w of this.map.walls) {
        resolveCircleRect(pos, radius, w);
      }
      for (const d of this.doors) {
        if (!d.open && d.openAmt < 0.45) {
          resolveCircleRect(pos, radius, getDoorRect(d));
        }
      }
      // Keep Seekers inside lobby during hide phase
      if (this.phase === 'hide' && p.role === 'seeker') {
        const l = this.map.seekerLobby;
        pos.x = Math.max(l.x + radius + 4, Math.min(l.x + l.w - radius - 4, pos.x));
        pos.y = Math.max(l.y + radius + 4, Math.min(l.y + l.h - radius - 4, pos.y));
      }
      pos.x = Math.max(20, Math.min(WORLD_W - 20, pos.x));
      pos.y = Math.max(20, Math.min(WORLD_H - 20, pos.y));
      p.x = pos.x;
      p.y = pos.y;

      // Stats
      const stepDist = Math.hypot(p.x - prevX, p.y - prevY);
      p.roundStats.distanceMoved += stepDist;
      if (p.role === 'hider' && this.phase === 'hunt') {
        p.roundStats.timeAlive += dt;
        // Passive survival trickle points (+1 every sec)
        if (this.config.autoTaunt) {
          p.autoTauntTimer -= dt;
          if (p.autoTauntTimer <= 0) {
            p.autoTauntTimer = AUTO_TAUNT_INTERVAL;
            this.triggerTaunt(p, true);
          }
        }
      }

      // Discrete edge-triggered action handling (supports session reset when rejoining client restarts actionSeq from 0)
      const prevSeq = this.lastActionSeq.get(p.id) ?? 0;
      if (input.actionSeq === 0 && prevSeq > 0) {
        this.lastActionSeq.set(p.id, 0);
      } else if (input.actionType && input.actionSeq > 0 && (input.actionSeq > prevSeq || input.actionSeq < prevSeq)) {
        this.lastActionSeq.set(p.id, input.actionSeq);
        this.handleAction(p, input.actionType, input.targetPropUid ?? null, tinyOnly);
      }
    }

    // Update live Seeker vision spotting flags (for AI awareness & "Close Call" stat)
    if (this.phase === 'hunt') {
      const seekers = this.players.filter((p) => p.role === 'seeker' && p.alive && p.stunTimer <= 0);
      for (const h of this.players) {
        if (h.role !== 'hider' || !h.alive) continue;
        let seen = false;
        for (const s of seekers) {
          if (isPointInSeekerVision(s.x, s.y, s.angle, h.x, h.y, this.segments, 355, 0.68, 76)) {
            seen = true;
            break;
          }
        }
        if (seen) {
          h.spottedTimer = Math.min(3, h.spottedTimer + dt * 2.2);
          h.roundStats.timeNearSeeker += dt;
        }
      }

      // Check victory conditions: all hiders caught OR all active seekers disconnected!
      const aliveHiders = this.players.filter((p) => p.role === 'hider' && p.alive).length;
      if (aliveHiders === 0) {
        this.humanElimTimer = 0;
        this.finishRound('seekers', 'All hidden props were scanned and tagged!');
      } else {
        const activeSeekers = this.players.filter(
          (p) => !p.disconnected && ((p.role === 'seeker' && p.alive) || p.respawnTimer > 0)
        ).length;
        if (activeSeekers === 0) {
          this.humanElimTimer = 0;
          this.finishRound('hiders', 'All Seekers disconnected — Hiders win by default!');
        } else {
          // If all participating connected human players are permanently caught (not active & not respawning in Infection), wrap up cleanly
          const roundHumans = this.players.filter(
            (p) => !p.isBot && !p.disconnected && p.originalRole !== 'spectator'
          );
          const activeHumans = roundHumans.filter(
            (p) => (p.alive && p.role !== 'spectator') || p.respawnTimer > 0
          );
          if (roundHumans.length > 0 && activeHumans.length === 0) {
            this.humanElimTimer += dt;
            if (this.humanElimTimer >= 0.9) {
              this.humanElimTimer = 0;
              this.finishRound('seekers', 'All players caught! Seekers claim the round.');
            }
          } else {
            this.humanElimTimer = 0;
          }
        }
      }
    }
  }

  private handleAction(
    p: SimPlayer,
    action: NonNullable<ClientInputState['actionType']>,
    targetPropUid: number | null,
    tinyOnly: boolean
  ): void {
    if (action === 'door') {
      this.toggleNearestDoor(p);
      return;
    }

    if (p.role === 'hider') {
      if (action === 'morph' && p.morphCooldown <= 0) {
        this.performMorph(p, targetPropUid, tinyOnly);
      } else if (action === 'lock') {
        p.locked = !p.locked;
        if (p.locked) {
          // Gently snap angle if near a cardinal wall alignment
          const snapped = snapAngleTo90(p.propAngle);
          if (Math.abs(normalizeAngle(p.propAngle - snapped)) < 0.35) {
            p.propAngle = snapped;
          }
        }
        this.emit({ t: 'ph:ev', kind: p.locked ? 'lock' : 'unlock', x: p.x, y: p.y, playerId: p.id });
      } else if (action === 'rotate') {
        p.propAngle = normalizeAngle(p.propAngle + Math.PI / 4);
      } else if (action === 'taunt' && p.tauntCooldown <= 0) {
        this.triggerTaunt(p, false);
      }
      return;
    }

    if (p.role === 'seeker' && this.phase === 'hunt') {
      if (action === 'fire' && p.fireCooldown <= 0) {
        this.fireBlaster(p);
      } else if (action === 'radar' && p.radarCooldown <= 0) {
        this.triggerRadar(p);
      }
    }
  }

  private toggleNearestDoor(p: SimPlayer): void {
    let best: DoorState | null = null;
    let bestDist = DOOR_RANGE;
    for (const d of this.doors) {
      // Lock Seeker lobby doors during Hide Phase!
      if (this.phase === 'hide' && d.id.includes('_lob_')) continue;
      if (d.openCooldown > 0) continue;
      const cx = d.orientation === 'h' ? d.x + d.w / 2 : d.x;
      const cy = d.orientation === 'v' ? d.y + d.w / 2 : d.y;
      const dist = Math.hypot(cx - p.x, cy - p.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    if (best) {
      best.open = !best.open;
      best.openCooldown = 0.25;
      this.emit({ t: 'ph:ev', kind: 'door', x: best.x, y: best.y, playerId: p.id });
    }
  }

  private performMorph(p: SimPlayer, targetUid: number | null, tinyOnly: boolean): void {
    let target = targetUid !== null ? this.map.staticProps.find((sp) => sp.uid === targetUid) : undefined;
    if (!target || Math.hypot(target.x - p.x, target.y - p.y) > MORPH_RANGE + 18) {
      // Find nearest copyable static prop
      let bestDist = MORPH_RANGE;
      for (const sp of this.map.staticProps) {
        const def = getPropDef(sp.defId);
        if (tinyOnly && def.size !== 'tiny' && def.size !== 'small') continue;
        const d = Math.hypot(sp.x - p.x, sp.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          target = sp;
        }
      }
    }

    if (!target) return;
    const def = getPropDef(target.defId);
    if (tinyOnly && def.size !== 'tiny' && def.size !== 'small') {
      this.addCallout(p.x, p.y - 22, 'TINY PROPS ONLY!', '#FBBF24');
      return;
    }

    const hpRatio = p.maxHp > 0 ? Math.max(0.25, p.hp / p.maxHp) : 1;
    p.propDefId = def.id;
    p.propAngle = target.angle;
    p.maxHp = def.hp;
    p.hp = Math.max(10, Math.round(def.hp * hpRatio));
    p.morphFlash = 1;
    p.morphCooldown = 0.35;
    p.roundStats.morphs++;
    p.score += 10;
    p.roundStats.scoreGained += 10;
    this.addCallout(p.x, p.y - 24, `→ ${def.label}`, '#34D399');
    this.emit({ t: 'ph:ev', kind: 'morph', x: p.x, y: p.y, playerId: p.id, text: def.label });
  }

  private triggerTaunt(p: SimPlayer, isAuto: boolean): void {
    const def = getPropDef(p.propDefId);
    p.tauntCooldown = isAuto ? Math.max(p.tauntCooldown, 2.0) : TAUNT_COOLDOWN;
    p.autoTauntTimer = AUTO_TAUNT_INTERVAL;
    p.roundStats.taunts++;

    if (!isAuto) {
      p.score += TAUNT_BONUS_SCORE;
      p.roundStats.scoreGained += TAUNT_BONUS_SCORE;
    }

    if (this.ripples.length >= 24) this.ripples.shift();
    this.ripples.push({
      id: this.effectId++,
      x: p.x,
      y: p.y,
      radius: 10,
      maxRadius: isAuto ? 240 : 320,
      age: 0,
      maxAge: 2.35,
      isAuto,
      label: isAuto ? '♪ AUTO-WHISTLE' : `♪ +${TAUNT_BONUS_SCORE}`,
      ownerId: p.id
    });

    this.addCallout(
      p.x,
      p.y - 26,
      isAuto ? '♪ AUTO-WHISTLE!' : `♪ WHISTLE +${TAUNT_BONUS_SCORE}`,
      isAuto ? '#FBBF24' : '#34D399'
    );
    this.emit({
      t: 'ph:ev',
      kind: isAuto ? 'auto_taunt' : 'taunt',
      x: p.x,
      y: p.y,
      playerId: p.id,
      pitch: def.tauntPitch
    });
  }

  private fireBlaster(seeker: SimPlayer): void {
    seeker.fireCooldown = BLASTER_COOLDOWN;
    const dx = Math.cos(seeker.angle);
    const dy = Math.sin(seeker.angle);
    const ox = seeker.x + dx * 16;
    const oy = seeker.y + dy * 16;

    // 1. Wall / closed door occlusion distance
    const wallDist = castRay(ox, oy, dx, dy, BLASTER_RANGE, this.segments);

    // 2. Check closest alive Hider hit before wall
    let hitHider: SimPlayer | null = null;
    let hiderDist = wallDist;
    for (const h of this.players) {
      if (h.role !== 'hider' || !h.alive) continue;
      const r = getPropDef(h.propDefId).radius + 5;
      const d = rayCircleDist(ox, oy, dx, dy, h.x, h.y, r, hiderDist);
      if (d !== null && d < hiderDist) {
        hiderDist = d;
        hitHider = h;
      }
    }

    // 3. Check closest innocent static prop hit before wall/hider
    let hitProp = null as (typeof this.map.staticProps)[number] | null;
    let propDist = hitHider ? hiderDist : wallDist;
    for (const sp of this.map.staticProps) {
      const r = getPropDef(sp.defId).radius + 3;
      const d = rayCircleDist(ox, oy, dx, dy, sp.x, sp.y, r, propDist);
      if (d !== null && d < propDist) {
        propDist = d;
        hitProp = sp;
      }
    }

    // Prioritize Hider if hit distance <= prop distance (fair generous hit registration)
    if (hitHider && (!hitProp || hiderDist <= propDist + 4)) {
      const ex = ox + dx * hiderDist;
      const ey = oy + dy * hiderDist;
      if (this.beams.length >= 24) this.beams.shift();
    this.beams.push({ id: this.effectId++, x1: ox, y1: oy, x2: ex, y2: ey, hitKind: 'hider', age: 0, maxAge: 0.24, ownerId: seeker.id });

      hitHider.hp = Math.max(0, hitHider.hp - BLASTER_DAMAGE);
      hitHider.hitFlash = 1;
      hitHider.locked = false;
      hitHider.spottedTimer = 2.4;
      hitHider.roundStats.damageTaken += BLASTER_DAMAGE;

      seeker.roundStats.hits++;
      seeker.hp = Math.min(SEEKER_MAX_HP, seeker.hp + 10);
      seeker.score += 35;
      seeker.roundStats.scoreGained += 35;

      this.addCallout(hitHider.x, hitHider.y - 24, `-${BLASTER_DAMAGE} HIT!`, '#34D399');
      this.emit({ t: 'ph:ev', kind: 'blaster_hit', x: ex, y: ey, playerId: seeker.id });

      if (hitHider.hp <= 0) {
        this.eliminateHider(seeker, hitHider);
      }
      return;
    }

    if (hitProp) {
      const ex = ox + dx * propDist;
      const ey = oy + dy * propDist;
      hitProp.hitFlash = 1;
      seeker.hp = Math.max(0, seeker.hp - WRONG_SHOT_PENALTY);
      seeker.hitFlash = 0.7;
      seeker.roundStats.wrongShots++;
      this.beams.push({ id: this.effectId++, x1: ox, y1: oy, x2: ex, y2: ey, hitKind: 'prop', age: 0, maxAge: 0.22, ownerId: seeker.id });
      this.addCallout(ex, ey - 18, `INNOCENT! -${WRONG_SHOT_PENALTY}`, '#FB7185');
      this.emit({ t: 'ph:ev', kind: 'blaster_miss', x: ex, y: ey, playerId: seeker.id });

      if (seeker.hp <= 0) {
        seeker.stunTimer = 4.0;
        this.addCallout(seeker.x, seeker.y - 28, 'OVERLOADED (4s)!', '#F59E0B');
        this.emit({ t: 'ph:ev', kind: 'stun', x: seeker.x, y: seeker.y, playerId: seeker.id });
      }
      return;
    }

    const ex = ox + dx * wallDist;
    const ey = oy + dy * wallDist;
    this.beams.push({
      id: this.effectId++,
      x1: ox,
      y1: oy,
      x2: ex,
      y2: ey,
      hitKind: wallDist < BLASTER_RANGE - 1 ? 'wall' : 'none',
      age: 0,
      maxAge: 0.16,
      ownerId: seeker.id
    });
    this.emit({ t: 'ph:ev', kind: 'blaster_wall', x: ex, y: ey, playerId: seeker.id });
  }

  private eliminateHider(seeker: SimPlayer, hider: SimPlayer): void {
    hider.alive = false;
    hider.locked = false;
    seeker.score += 120;
    seeker.roundStats.scoreGained += 120;
    seeker.roundStats.catches++;
    seeker.hp = Math.min(SEEKER_MAX_HP, seeker.hp + 20);

    const infected = this.config.mode === 'Infection Seekers';
    if (infected) {
      hider.respawnTimer = 2.1;
      this.addCallout(hider.x, hider.y - 32, 'INFECTED!', '#F43F5E');
      this.emit({
        t: 'ph:ev',
        kind: 'infected',
        x: hider.x,
        y: hider.y,
        playerId: hider.id,
        actorName: seeker.name,
        targetName: hider.name
      });
    } else {
      hider.role = 'spectator';
      this.addCallout(hider.x, hider.y - 32, 'CAUGHT!', '#FBBF24');
      this.emit({
        t: 'ph:ev',
        kind: 'caught',
        x: hider.x,
        y: hider.y,
        playerId: hider.id,
        actorName: seeker.name,
        targetName: hider.name
      });
    }
  }

  private triggerRadar(seeker: SimPlayer): void {
    seeker.radarCooldown = RADAR_COOLDOWN;
    let nearest: SimPlayer | null = null;
    let bestDist = Infinity;
    for (const h of this.players) {
      if (h.role !== 'hider' || !h.alive) continue;
      const d = Math.hypot(h.x - seeker.x, h.y - seeker.y);
      if (d < bestDist) {
        bestDist = d;
        nearest = h;
      }
    }
    if (!nearest) return;

    const targetAngle = Math.atan2(nearest.y - seeker.y, nearest.x - seeker.x);
    const meters = Math.max(1, Math.round(bestDist / 22));
    if (this.radars.length >= 12) this.radars.shift();
    this.radars.push({
      id: this.effectId++,
      ownerId: seeker.id,
      x: seeker.x,
      y: seeker.y,
      targetAngle,
      distanceMeters: meters,
      age: 0,
      maxAge: 2.8
    });
    this.addCallout(seeker.x, seeker.y - 26, `PING ~${meters}m`, '#38BDF8');
    this.emit({ t: 'ph:ev', kind: 'radar', x: seeker.x, y: seeker.y, playerId: seeker.id });
  }

  private finishRound(winner: 'hiders' | 'seekers', reason: string): void {
    if (this.phase === 'round_end') return;
    this.phase = 'round_end';

    // Survival bonus points for surviving hiders
    let hidersRemaining = 0;
    let totalHiders = 0;
    for (const p of this.players) {
      if (p.originalRole === 'hider') totalHiders++;
      if (p.role === 'hider' && p.alive) {
        hidersRemaining++;
        p.score += 180;
        p.roundStats.survivalBonus = 180;
        p.roundStats.scoreGained += 180;
      }
    }

    const awards = this.computeAwards();
    this.summary = {
      winner,
      reason,
      roundNumber: this.roundNumber,
      awards,
      hidersRemaining,
      totalHiders,
      durationUsed: Math.max(0, Math.round(this.config.roundSeconds - Math.max(0, this.phaseLeft)))
    };

    this.emit({
      t: 'ph:ev',
      kind: 'round_end',
      x: WORLD_W / 2,
      y: WORLD_H / 2,
      text: winner
    });
  }

  private computeAwards(): AwardCard[] {
    const cards: AwardCard[] = [];
    const pickMax = (fn: (p: SimPlayer) => number, filter?: (p: SimPlayer) => boolean): SimPlayer | null => {
      let best: SimPlayer | null = null;
      let val = 0;
      for (const p of this.players) {
        if (filter && !filter(p)) continue;
        const v = fn(p);
        if (v > val) {
          val = v;
          best = p;
        }
      }
      return best;
    };

    // 1. Sneakiest Lamp (longest survival / lowest damage)
    const sneaky = pickMax(
      (p) => (p.alive ? 1000 : 0) + p.roundStats.timeAlive * 2 + p.roundStats.timeNearSeeker * 15 - p.roundStats.damageTaken,
      (p) => p.originalRole === 'hider'
    );
    if (sneaky) {
      const def = getPropDef(sneaky.propDefId);
      cards.push({
        id: 'sneakiest',
        title: `Sneakiest ${def.label}`,
        winnerId: sneaky.id,
        winnerName: sneaky.name,
        winnerColor: sneaky.color,
        statText: `${Math.round(sneaky.roundStats.timeAlive)}s alive`,
        quip: sneaky.alive ? 'Blended right into the floorplan.' : 'Almost fooled the scanner!'
      });
    }

    // 2. Trigger-Happy Seeker
    const triggerHappy = pickMax((p) => p.roundStats.wrongShots, (p) => p.originalRole === 'seeker' || p.role === 'seeker');
    if (triggerHappy) {
      cards.push({
        id: 'trigger',
        title: 'Trigger-Happy Seeker',
        winnerId: triggerHappy.id,
        winnerName: triggerHappy.name,
        winnerColor: triggerHappy.color,
        statText: `${triggerHappy.roundStats.wrongShots} innocent props blasted`,
        quip: 'If it looks like furniture, shoot it twice.'
      });
    } else {
      const sharp = pickMax((p) => p.roundStats.catches * 100 + p.roundStats.hits * 10, (p) => p.originalRole === 'seeker' || p.role === 'seeker');
      if (sharp) {
        cards.push({
          id: 'sharp',
          title: 'Sharpest Scanner',
          winnerId: sharp.id,
          winnerName: sharp.name,
          winnerColor: sharp.color,
          statText: `${sharp.roundStats.catches} catches • ${sharp.roundStats.hits} hits`,
          quip: 'Nothing escapes that flashlight cone.'
        });
      }
    }

    // 3. Taunt King
    const tauntKing = pickMax((p) => p.roundStats.taunts);
    if (tauntKing) {
      cards.push({
        id: 'taunt',
        title: 'Taunt King',
        winnerId: tauntKing.id,
        winnerName: tauntKing.name,
        winnerColor: tauntKing.color,
        statText: `${tauntKing.roundStats.taunts} whistles`,
        quip: 'Pure chaos. Zero fear.'
      });
    }

    // 4. Master of Disguise (fill to 3-4 cards)
    if (cards.length < 4) {
      const morpher = pickMax((p) => p.roundStats.morphs);
      if (morpher) {
        cards.push({
          id: 'disguise',
          title: 'Master of Disguise',
          winnerId: morpher.id,
          winnerName: morpher.name,
          winnerColor: morpher.color,
          statText: `${morpher.roundStats.morphs} prop swaps`,
          quip: 'Identity crisis? Never heard of her.'
        });
      }
    }

    return cards.slice(0, 4);
  }

  public getSnapshot(): SnapshotPacket {
    return {
      t: 'ph:snap',
      seq: ++this.seq,
      round: this.roundNumber,
      seed: this.roundSeed,
      phase: this.phase,
      phaseLeft: Math.max(0, Number(this.phaseLeft.toFixed(2))),
      roundTotal: this.config.roundSeconds,
      map: this.config.mapName,
      mode: this.config.mode,
      autoTaunt: this.config.autoTaunt,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        badge: p.badge,
        bot: p.isBot ? 1 : 0,
        role: p.role,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        a: Number(p.angle.toFixed(3)),
        pd: p.propDefId,
        pa: Number(p.propAngle.toFixed(3)),
        lk: p.locked ? 1 : 0,
        hp: Math.round(p.hp),
        mhp: p.maxHp,
        sc: p.score,
        al: p.alive ? 1 : 0,
        sp: Number(p.spottedTimer.toFixed(2)),
        tc: Number(p.tauntCooldown.toFixed(2)),
        fc: Number(p.fireCooldown.toFixed(2)),
        rc: Number(p.radarCooldown.toFixed(2)),
        st: Number(p.stunTimer.toFixed(2)),
        hf: Number(p.hitFlash.toFixed(2)),
        mf: Number(p.morphFlash.toFixed(2)),
        rs: Number(p.respawnTimer.toFixed(2)),
        at: Number(p.autoTauntTimer.toFixed(1))
      })),
      doors: this.doors.map((d) => ({
        id: d.id,
        o: d.open ? 1 : 0,
        a: Number(d.openAmt.toFixed(2))
      })),
      ripples: this.ripples.map((r) => ({ ...r })),
      beams: this.beams.map((b) => ({ ...b })),
      radars: this.radars.map((r) => ({ ...r })),
      callouts: this.callouts.map((c) => ({ ...c })),
      propHits: this.map.staticProps
        .filter((sp) => sp.hitFlash > 0.02)
        .map((sp) => ({ uid: sp.uid, f: Number(sp.hitFlash.toFixed(2)) })),
      summary: this.summary
    };
  }
}

/** Utility check if point is inside lobby (for blindfold overlay) */
export function isInSeekerLobby(x: number, y: number, map: MapDefinition): boolean {
  return isPointInRect(x, y, map.seekerLobby);
}
