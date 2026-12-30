import type { LobbyPlayer } from '@shared/types';
import { computeBotInput, pickBalancedBotClass } from './ai';
import {
  BOSS_LIST,
  computeScaledAddCount,
  computeScaledBossHp,
  getDifficultyDmgMult
} from './bosses';
import { HERO_CLASSES } from './classes';
import { RELIC_DEFS, rollRelicDraft } from './relics';
import {
  ARENA_H,
  ARENA_PAD,
  ARENA_W,
  IN_DASH,
  IN_DOWN,
  IN_LEFT,
  IN_PRIMARY,
  IN_REVIVE,
  IN_RIGHT,
  IN_SECONDARY,
  IN_ULT,
  IN_UP,
  type BossId,
  type DifficultyId,
  type FloatingTextKind,
  type GamePhase,
  type HeroClassId,
  type HeroInput,
  type HeroSnap,
  type HostSnapshotPacket,
  type ModeId,
  type RelicId,
  type SfxKey,
  type SimBoss,
  type SimHero,
  type SimMinion,
  type SimProjectile,
  type SimTelegraph,
  type SimZone,
  type VisualFxEvent
} from './types';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

const AI_NAMES = [
  'Vanguard-AI',
  'Mender-AI',
  'Arcane-AI',
  'Hawkeye-AI',
  'Bastion-AI',
  'Oracle-AI',
  'Pyre-AI',
  'Zephyr-AI',
  'Aegis-AI'
];

const AI_COLORS = ['#FBBF24', '#FB7185', '#22D3EE', '#34D399', '#F59E0B', '#F472B6', '#38BDF8', '#10B981', '#FDE047'];

export interface SimConfig {
  mode: ModeId;
  difficulty: DifficultyId;
  revives: number;
  friendlyFire: boolean;
  players: LobbyPlayer[];
}

export class DungeonSimulation {
  epoch = 1;
  seq = 0;
  phase: GamePhase = 'class_select';
  mode: ModeId = '5-Boss Campaign';
  difficulty: DifficultyId = 'Normal';
  friendlyFire = false;
  maxRevives = 3;
  revivesLeft = 3;

  bossIdx = 0;
  ascension = 0;
  raidTimer = 0;
  phaseTimer = 20;
  simTime = 0;

  heroes: SimHero[] = [];
  bosses: SimBoss[] = [];
  minions: SimMinion[] = [];
  projs: SimProjectile[] = [];
  teles: SimTelegraph[] = [];
  zones: SimZone[] = [];

  private nextId = 1;
  private fxQueue: VisualFxEvent[] = [];
  private inputs = new Map<string, HeroInput>();
  private extraAiCount = 0;
  private frostHitCooldowns = new Map<string, number>();
  private humanWipeTimer = 0;

  constructor(cfg: SimConfig) {
    this.init(cfg, false);
  }

  init(cfg: SimConfig, incrementEpoch = true): void {
    if (incrementEpoch) this.epoch++;
    this.seq = 0;
    this.phase = 'class_select';
    this.mode = cfg.mode;
    this.difficulty = cfg.difficulty;
    this.friendlyFire = cfg.friendlyFire;
    this.maxRevives = cfg.mode === 'Hardcore One-Life' ? 0 : clamp(Math.round(cfg.revives), 0, 10);
    this.revivesLeft = this.maxRevives;

    this.bossIdx = 0;
    this.ascension = 0;
    this.raidTimer = 0;
    this.phaseTimer = 20;
    this.simTime = 0;
    this.bosses = [];
    this.minions = [];
    this.projs = [];
    this.teles = [];
    this.zones = [];
    this.fxQueue = [];
    this.frostHitCooldowns.clear();
    this.humanWipeTimer = 0;

    // Preserve previous class choice on rematch if same player id
    const prevClasses = new Map<string, HeroClassId>();
    for (const h of this.heroes) prevClasses.set(h.id, h.classId);

    this.heroes = [];
    const defaultCycle: HeroClassId[] = ['knight', 'mage', 'ranger', 'healer'];
    let humanIdx = 0;

    for (const p of cfg.players.slice(0, 10)) {
      const cls = prevClasses.get(p.id) ?? (p.isBot ? pickBalancedBotClass(this.heroes) : defaultCycle[humanIdx++ % 4]);
      const hero = this.createHero(p.id, p.name, p.avatarColor, p.isBot, p.isHost, cls);
      hero.disconnected = Boolean(p.disconnected);
      this.heroes.push(hero);
    }

    // If launched solo in non-Solo Trial mode with no lobby bots, default to 3 balanced AI companions
    const hasLobbyBots = cfg.players.some((p) => p.isBot);
    if (cfg.players.length === 1 && !hasLobbyBots && cfg.mode !== 'Solo Trial') {
      this.extraAiCount = 3;
      this.syncExtraAiBots();
    } else {
      this.extraAiCount = 0;
    }

    this.positionHeroesArc();
  }

  getExtraAiCount(): number {
    return this.extraAiCount;
  }

  setExtraAiCount(count: number): void {
    if (this.phase !== 'class_select') return;
    const baseCount = this.heroes.filter((h) => !h.id.startsWith('simbot-')).length;
    const maxExtra = Math.max(0, 10 - baseCount);
    this.extraAiCount = clamp(Math.round(count), 0, maxExtra);
    this.syncExtraAiBots();
    this.positionHeroesArc();
  }

  private syncExtraAiBots(): void {
    this.heroes = this.heroes.filter((h) => !h.id.startsWith('simbot-'));
    for (let i = 0; i < this.extraAiCount; i++) {
      const cls = pickBalancedBotClass(this.heroes);
      this.heroes.push(
        this.createHero(
          `simbot-${i + 1}`,
          AI_NAMES[i % AI_NAMES.length],
          AI_COLORS[i % AI_COLORS.length],
          true,
          false,
          cls
        )
      );
    }
  }

  syncPlayersRoster(players: LobbyPlayer[]): void {
    const incomingById = new Map(players.map((p) => [p.id, p]));
    // NEVER delete existing heroes — preserve their class, relics, HP, ult, damage, and revives!
    for (const h of this.heroes) {
      if (h.id.startsWith('simbot-')) continue;
      const lp = incomingById.get(h.id);
      const wasDisc = h.disconnected;
      const nowDisc = lp ? Boolean(lp.disconnected) : true;
      h.disconnected = nowDisc;
      if (lp) {
        h.name = lp.name;
        h.avatarColor = lp.avatarColor;
        h.isHost = lp.isHost;
      }
      if (nowDisc) {
        this.inputs.delete(h.id);
        h.vx = 0;
        h.vy = 0;
        h.blocking = false;
        h.dashTimer = 0;
      } else if (wasDisc && !nowDisc) {
        // Rejoined! Restore full control with brief grace iFrames and intact class/relics/stats
        this.inputs.delete(h.id);
        h.iFrames = Math.max(h.iFrames, 2.0);
        if (this.phase === 'relic_draft' && h.draftOptions.length === 0 && !h.draftPicked) {
          h.draftOptions = rollRelicDraft(h.relics, () => Math.random());
        }
      }
    }

    // Add newly joined players
    for (const p of players) {
      if (this.heroes.length >= 10) break;
      if (!this.heroes.some((h) => h.id === p.id)) {
        const cls = pickBalancedBotClass(this.heroes);
        const hero = this.createHero(p.id, p.name, p.avatarColor, p.isBot, p.isHost, cls);
        hero.disconnected = Boolean(p.disconnected);
        if (this.phase === 'fighting') {
          hero.x = ARENA_W * 0.5 + (Math.random() - 0.5) * 140;
          hero.y = ARENA_H - 180;
          hero.iFrames = 1.5;
        } else if (this.phase === 'relic_draft') {
          hero.draftOptions = rollRelicDraft(hero.relics, () => Math.random());
          hero.draftPicked = hero.isBot;
          if (hero.isBot && hero.draftOptions[0]) {
            this.applyRelicToHero(hero, hero.draftOptions[0]);
          }
        }
        this.heroes.push(hero);
      }
    }

    // Re-evaluate all-ready gates immediately if a disconnect unblocked connected teammates
    if (this.phase === 'class_select') {
      const activeHumans = this.heroes.filter((x) => !x.isBot && !x.disconnected);
      if (activeHumans.length > 0 && activeHumans.every((x) => x.lockedClass)) {
        this.startBossFight();
      }
    } else if (this.phase === 'relic_draft') {
      const activeHumans = this.heroes.filter(
        (x) => !x.isBot && !x.disconnected && !(this.mode === 'Hardcore One-Life' && x.status === 'dead')
      );
      if (activeHumans.length > 0 && activeHumans.every((x) => x.draftPicked)) {
        this.advanceToNextBoss();
      }
    }
  }

  private createHero(
    id: string,
    name: string,
    avatarColor: string,
    isBot: boolean,
    isHost: boolean,
    classId: HeroClassId
  ): SimHero {
    const def = HERO_CLASSES[classId];
    return {
      id,
      name,
      avatarColor,
      isBot,
      isHost,
      disconnected: false,
      classId,
      lockedClass: isBot,
      x: ARENA_W * 0.5,
      y: ARENA_H * 0.76,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2,
      radius: def.radius,
      hp: def.maxHp,
      maxHp: def.maxHp,
      shield: 0,
      energy: 100,
      ultCharge: 35, // Start slightly charged so players taste Ult early!
      status: 'alive',
      reviveProgress: 0,
      downedTimer: 0,
      iFrames: 0,
      dashTimer: 0,
      dashDirX: 0,
      dashDirY: -1,
      dashCharges: 1,
      dashMaxCharges: 1,
      dashRechargeTimer: 0,
      primaryCd: 0,
      secondaryCd: 0,
      blocking: false,
      hitFlash: 0,
      swingAnim: 0,
      swingAngle: 0,
      slowTimer: 0,
      speedBuffTimer: 0,
      echoCounter: 0,
      phoenixUsed: 0,
      relics: {},
      draftOptions: [],
      draftPicked: false,
      damageDealt: 0,
      healingDone: 0,
      revivesDone: 0,
      deaths: 0,
      damageTaken: 0,
      aiStrafeDir: Math.random() < 0.5 ? -1 : 1,
      aiStrafeTimer: 1 + Math.random() * 1.5,
      aiDodgeCd: 0
    };
  }

  private positionHeroesArc(): void {
    const n = this.heroes.length;
    for (let i = 0; i < n; i++) {
      const h = this.heroes[i];
      if (h.status === 'dead' && this.mode === 'Hardcore One-Life') continue;
      const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * Math.min(1.4, n * 0.22);
      h.x = ARENA_W * 0.5 + Math.sin(t) * 290;
      h.y = ARENA_H * 0.68 + Math.cos(t) * 95;
      h.vx = 0;
      h.vy = 0;
      h.angle = -Math.PI / 2;
      h.blocking = false;
      h.dashTimer = 0;
    }
  }

  setHeroInput(playerId: string, input: HeroInput): void {
    this.inputs.set(playerId, input);
  }

  pickClass(playerId: string, classId: HeroClassId, lock = false): void {
    if (this.phase !== 'class_select') return;
    const h = this.heroes.find((x) => x.id === playerId);
    if (!h) return;
    const def = HERO_CLASSES[classId];
    h.classId = classId;
    h.radius = def.radius;
    h.maxHp = def.maxHp;
    h.hp = def.maxHp;
    h.lockedClass = lock;
    this.emitSfx('shield');

    // If all connected human players locked class, launch right away!
    const humans = this.heroes.filter((x) => !x.isBot && !x.disconnected);
    if (humans.length > 0 && humans.every((x) => x.lockedClass)) {
      this.startBossFight();
    }
  }

  startNow(): void {
    if (this.phase === 'class_select') {
      this.startBossFight();
    }
  }

  pickRelic(playerId: string, relicId: RelicId): void {
    if (this.phase !== 'relic_draft') return;
    const h = this.heroes.find((x) => x.id === playerId);
    if (!h || h.draftPicked) return;
    if (!h.draftOptions.includes(relicId)) return;

    this.applyRelicToHero(h, relicId);
    h.draftPicked = true;
    this.emitSfx('relic_pick');

    const humans = this.heroes.filter(
      (x) => !x.isBot && !x.disconnected && !(this.mode === 'Hardcore One-Life' && x.status === 'dead')
    );
    if (humans.length === 0 || humans.every((x) => x.draftPicked)) {
      this.advanceToNextBoss();
    }
  }

  private applyRelicToHero(h: SimHero, relicId: RelicId): void {
    h.relics[relicId] = (h.relics[relicId] ?? 0) + 1;
    if (relicId === 'titan_heart') {
      h.maxHp += 42;
      h.hp = Math.min(h.maxHp, h.hp + Math.round(h.maxHp * 0.45));
    } else if (relicId === 'double_dash') {
      h.dashMaxCharges = 1 + (h.relics.double_dash ?? 0);
      h.dashCharges = h.dashMaxCharges;
    }
  }

  private startBossFight(): void {
    this.phase = 'fighting';
    this.minions = [];
    this.projs = [];
    this.teles = [];
    this.zones = [];
    this.frostHitCooldowns.clear();
    this.humanWipeTimer = 0;

    const def = BOSS_LIST[this.bossIdx];
    const pCount = Math.max(1, this.heroes.length);
    const scaledHp = computeScaledBossHp(def, pCount, this.difficulty, this.ascension);

    if (def.isTwin) {
      this.bosses = [
        this.createBossEntity(def.id, 'Ignis', ARENA_W * 0.34, ARENA_H * 0.28, def.radius, scaledHp, '#FB923C', '#FDE047', 0),
        this.createBossEntity(def.id, 'Cinder', ARENA_W * 0.66, ARENA_H * 0.28, def.radius, scaledHp, '#F43F5E', '#FACC15', 1)
      ];
    } else {
      this.bosses = [
        this.createBossEntity(
          def.id,
          def.name,
          ARENA_W * 0.5,
          def.id === 'hydra' ? ARENA_H * 0.24 : ARENA_H * 0.3,
          def.radius,
          scaledHp,
          def.color,
          def.accent,
          0
        )
      ];
    }

    // Prepare heroes for chamber
    for (const h of this.heroes) {
      h.phoenixUsed = 0;
      h.iFrames = 1.25;
      h.dashMaxCharges = 1 + (h.relics.double_dash ?? 0);
      h.dashCharges = h.dashMaxCharges;
      h.shield = 0;
      h.reviveProgress = 0;
      if (this.mode !== 'Hardcore One-Life' && h.status !== 'alive') {
        h.status = 'alive';
        h.hp = Math.round(h.maxHp * 0.65);
      } else if (h.status === 'alive') {
        // Restore 35% HP between bosses for clean pacing
        h.hp = Math.min(h.maxHp, h.hp + Math.round(h.maxHp * 0.35));
      }
    }

    this.positionHeroesArc();
    this.emitSfx('boss_phase');
    this.emitShake(10);
    this.fxQueue.push({
      t: 'ring',
      x: ARENA_W * 0.5,
      y: ARENA_H * 0.3,
      r: 220,
      c: def.color
    });
  }

  private createBossEntity(
    bossType: BossId,
    name: string,
    x: number,
    y: number,
    radius: number,
    maxHp: number,
    color: string,
    accent: string,
    subIndex: number
  ): SimBoss {
    return {
      id: `boss-${bossType}-${subIndex}-${this.nextId++}`,
      bossType,
      name,
      x,
      y,
      vx: 0,
      vy: 0,
      angle: Math.PI / 2,
      radius,
      hp: maxHp,
      maxHp,
      phase: 1,
      enraged: false,
      color,
      accent,
      hitFlash: 0,
      attackTimer: 1.5 + subIndex * 0.9,
      patternIdx: subIndex,
      tauntTargetId: null,
      tauntTimer: 0,
      subIndex,
      alive: true,
      dashActive: false,
      dashTargetX: x,
      dashTargetY: y,
      dashSpeed: 760,
      dashTrailTimer: 0,
      spiralTimer: 0,
      spiralTicksLeft: 0,
      spiralAngle: 0,
      headAngles: [Math.PI / 2 - 0.5, Math.PI / 2, Math.PI / 2 + 0.5],
      phaseFlash: 0,
      teleportCd: 6.5
    };
  }

  private enterRelicDraft(): void {
    this.phase = 'relic_draft';
    this.phaseTimer = 15;
    this.minions = [];
    this.projs = [];
    this.teles = [];
    this.zones = [];

    for (const h of this.heroes) {
      h.draftOptions = rollRelicDraft(h.relics, () => Math.random());
      h.draftPicked = false;
      h.blocking = false;
      // Bots immediately pick a smart synergy relic after a moment (actually right now or mid-draft)
      if (h.isBot) {
        const chosen = h.draftOptions[Math.floor(Math.random() * h.draftOptions.length)];
        if (chosen) this.applyRelicToHero(h, chosen);
        h.draftPicked = true;
      }
    }
    this.emitSfx('boss_kill');
  }

  private advanceToNextBoss(): void {
    // Auto-pick for any human who timed out
    for (const h of this.heroes) {
      if (!h.draftPicked && h.draftOptions.length > 0) {
        this.applyRelicToHero(h, h.draftOptions[0]);
        h.draftPicked = true;
      }
    }
    this.bossIdx++;
    if (this.bossIdx >= BOSS_LIST.length) {
      this.bossIdx = 0;
      this.ascension++;
    }
    this.startBossFight();
  }

  step(dt: number): void {
    this.simTime += dt;

    if (this.phase === 'class_select') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.startBossFight();
      }
      return;
    }

    if (this.phase === 'relic_draft') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.advanceToNextBoss();
      }
      return;
    }

    if (this.phase !== 'fighting') return;

    this.raidTimer += dt;

    // 1. Update Heroes (exclude disconnected heroes from AI targeting & input)
    const aiCtx = {
      heroes: this.heroes.filter((h) => !h.disconnected),
      bosses: this.bosses,
      minions: this.minions,
      projs: this.projs,
      teles: this.teles,
      zones: this.zones,
      revivesLeft: this.revivesLeft,
      dt
    };

    for (const h of this.heroes) {
      if (h.disconnected) {
        h.vx = 0;
        h.vy = 0;
        h.blocking = false;
        h.dashTimer = 0;
        continue;
      }
      const input = h.isBot
        ? computeBotInput(h, aiCtx)
        : this.inputs.get(h.id) ?? { bits: 0, aimAngle: h.angle, aimX: h.x, aimY: h.y - 100 };
      this.updateHero(h, input, dt);
    }

    // 2. Update Bosses
    for (const b of this.bosses) {
      if (b.alive) this.updateBoss(b, dt);
    }

    // 3. Update Minions
    this.updateMinions(dt);

    // 4. Update Telegraphs
    this.updateTelegraphs(dt);

    // 5. Update Zones
    this.updateZones(dt);

    // 6. Update Projectiles
    this.updateProjectiles(dt);

    // 7. Update Frost Orbiters relic collision
    this.updateFrostOrbiters(dt);

    // 8. Check Boss Kill / Raid Clear
    if (this.bosses.length > 0 && this.bosses.every((b) => !b.alive)) {
      const isLastBoss = this.bossIdx === BOSS_LIST.length - 1;
      const humans = this.heroes.filter((h) => !h.isBot && !h.disconnected);
      const allHumansPermaDead =
        this.mode === 'Hardcore One-Life' &&
        humans.length > 0 &&
        humans.every((h) => h.status === 'dead');

      if (isLastBoss && this.mode !== 'Endless Ascension') {
        this.phase = 'victory';
        this.emitSfx('victory');
        this.emitShake(14);
        this.fxQueue.push({ t: 'burst', x: ARENA_W * 0.5, y: ARENA_H * 0.4, c: '#FDE68A', n: 45 });
      } else if (allHumansPermaDead) {
        this.phase = 'defeat';
        this.emitSfx('defeat');
        this.emitShake(12);
      } else {
        this.enterRelicDraft();
      }
      return;
    }

    // 9. Check Party Wipe (exclude disconnected heroes so connected teammates never stall!)
    const anyAlive = this.heroes.some((h) => h.status === 'alive' && !h.disconnected);
    if (!anyAlive) {
      this.humanWipeTimer = 0;
      this.phase = 'defeat';
      this.emitSfx('defeat');
      this.emitShake(12);
      return;
    }

    const humans = this.heroes.filter((h) => !h.isBot && !h.disconnected);
    const anyHumanAlive = humans.some((h) => h.status === 'alive');
    if (humans.length > 0 && !anyHumanAlive) {
      const anyHumanDowned = humans.some((h) => h.status === 'downed');
      const aliveBots = this.heroes.filter((h) => h.isBot && h.status === 'alive');
      const canBotReviveHuman =
        anyHumanDowned &&
        aliveBots.length > 0 &&
        (this.revivesLeft > 0 || aliveBots.some((b) => b.classId === 'healer'));

      if (!canBotReviveHuman) {
        this.humanWipeTimer += dt;
        if (this.humanWipeTimer >= 0.9) {
          this.humanWipeTimer = 0;
          this.phase = 'defeat';
          this.emitSfx('defeat');
          this.emitShake(12);
        }
      } else {
        this.humanWipeTimer = 0;
      }
    } else {
      this.humanWipeTimer = 0;
    }
  }

  private updateHero(h: SimHero, input: HeroInput, dt: number): void {
    const def = HERO_CLASSES[h.classId];
    h.hitFlash = Math.max(0, h.hitFlash - dt * 5);
    h.swingAnim = Math.max(0, h.swingAnim - dt * 5.2);
    h.iFrames = Math.max(0, h.iFrames - dt);
    h.slowTimer = Math.max(0, h.slowTimer - dt);
    h.speedBuffTimer = Math.max(0, h.speedBuffTimer - dt);

    if (h.status === 'downed') {
      h.downedTimer += dt;
      h.blocking = false;
      h.dashTimer = 0;
      // Bleed out slowly only if no revives possible (keep players hopeful for Healer Ult!)
      return;
    }
    if (h.status === 'dead') {
      h.blocking = false;
      return;
    }

    const chronoStacks = h.relics.chrono_sigil ?? 0;
    const cdMult = Math.pow(0.85, chronoStacks);
    const ultRateMult = 1 + chronoStacks * 0.22;

    // Passive gentle ult charge + cooldown ticks
    h.ultCharge = Math.min(100, h.ultCharge + 2.4 * ultRateMult * dt);
    h.primaryCd = Math.max(0, h.primaryCd - dt);
    h.secondaryCd = Math.max(0, h.secondaryCd - dt);

    // Dash recharge
    const dashRelicMult = Math.pow(0.88, h.relics.double_dash ?? 0);
    const dashMaxCd = def.dashCd * cdMult * dashRelicMult;
    if (h.dashCharges < h.dashMaxCharges) {
      h.dashRechargeTimer += dt;
      if (h.dashRechargeTimer >= dashMaxCd) {
        h.dashRechargeTimer = 0;
        h.dashCharges++;
      }
    } else {
      h.dashRechargeTimer = 0;
    }

    h.angle = input.aimAngle;

    // Knight Shield Hold (RMB)
    if (h.classId === 'knight') {
      const wantsBlock = (input.bits & IN_SECONDARY) !== 0 && h.energy > 4;
      h.blocking = wantsBlock;
      if (wantsBlock) {
        h.energy = Math.max(0, h.energy - 22 * dt);
      } else {
        h.energy = Math.min(100, h.energy + 30 * dt);
      }
    } else {
      h.blocking = false;
      h.energy = Math.min(100, h.energy + 20 * dt);
    }

    // Revive downed ally (Hold E)
    if ((input.bits & IN_REVIVE) !== 0 && this.revivesLeft > 0) {
      const downed = this.heroes.find(
        (t) => t.id !== h.id && !t.disconnected && t.status === 'downed' && Math.hypot(t.x - h.x, t.y - h.y) <= 88
      );
      if (downed) {
        const revSpeed = 1 + (h.relics.revive_shield ?? 0) * 0.25;
        downed.reviveProgress = Math.min(1, downed.reviveProgress + (dt / 1.55) * revSpeed);
        if (downed.reviveProgress >= 1) {
          this.completeRevive(downed, h, true);
        }
      }
    }

    // Movement vector
    let mx = 0;
    let my = 0;
    if ((input.bits & IN_LEFT) !== 0) mx -= 1;
    if ((input.bits & IN_RIGHT) !== 0) mx += 1;
    if ((input.bits & IN_UP) !== 0) my -= 1;
    if ((input.bits & IN_DOWN) !== 0) my += 1;
    const mLen = Math.hypot(mx, my);
    if (mLen > 0) {
      mx /= mLen;
      my /= mLen;
    }

    // Dash / Blink / Roll (Space)
    if ((input.bits & IN_DASH) !== 0 && h.dashCharges > 0 && h.dashTimer <= 0) {
      const dirX = mLen > 0 ? mx : Math.cos(h.angle);
      const dirY = mLen > 0 ? my : Math.sin(h.angle);
      h.dashCharges--;
      h.iFrames = Math.max(h.iFrames, def.dashIFrames);
      this.emitSfx('dash');

      const emberStacks = h.relics.ember_boots ?? 0;
      if (emberStacks > 0) {
        this.zones.push({
          id: this.nextId++,
          ownerId: h.id,
          kind: 'fire_trail',
          x: h.x,
          y: h.y,
          radius: 38,
          life: 2.5,
          maxLife: 2.5,
          power: 28 * emberStacks,
          tickAccum: 0,
          color: '#FB923C'
        });
      }

      if (h.classId === 'mage') {
        // Instant Blink Teleport!
        this.fxQueue.push({ t: 'ring', x: h.x, y: h.y, r: 34, c: '#22D3EE' });
        h.x = clamp(h.x + dirX * def.dashDist, ARENA_PAD + h.radius, ARENA_W - ARENA_PAD - h.radius);
        h.y = clamp(h.y + dirY * def.dashDist, ARENA_PAD + h.radius, ARENA_H - ARENA_PAD - h.radius);
        this.fxQueue.push({ t: 'ring', x: h.x, y: h.y, r: 42, c: '#BAE6FD' });
      } else {
        h.dashDirX = dirX;
        h.dashDirY = dirY;
        h.dashTimer = 0.17;
      }
    }

    const emberSpeedMult = 1 + (h.relics.ember_boots ?? 0) * 0.14;
    const speedMult =
      emberSpeedMult *
      (h.slowTimer > 0 ? 0.62 : 1) *
      (h.speedBuffTimer > 0 ? 1.18 : 1) *
      (h.blocking ? 0.56 : 1);

    if (h.dashTimer > 0) {
      h.dashTimer = Math.max(0, h.dashTimer - dt);
      const dashSpeed = def.dashDist / 0.17;
      h.vx = h.dashDirX * dashSpeed;
      h.vy = h.dashDirY * dashSpeed;
      if (h.classId === 'knight') {
        // Shield dash bashes wisps!
        for (const m of this.minions) {
          if (Math.hypot(m.x - h.x, m.y - h.y) < m.radius + h.radius + 14) {
            this.dealDamageToMinion(m, 34, h, false);
          }
        }
      }
    } else {
      h.vx = mx * def.speed * speedMult;
      h.vy = my * def.speed * speedMult;
    }

    h.x = clamp(h.x + h.vx * dt, ARENA_PAD + h.radius, ARENA_W - ARENA_PAD - h.radius);
    h.y = clamp(h.y + h.vy * dt, ARENA_PAD + h.radius, ARENA_H - ARENA_PAD - h.radius);

    // Primary Attack (LMB)
    if ((input.bits & IN_PRIMARY) !== 0 && h.primaryCd <= 0 && !h.blocking) {
      h.primaryCd = def.primaryCd * cdMult;
      this.fireHeroPrimary(h, input);
    }

    // Secondary Skill (RMB for non-Knight)
    if ((input.bits & IN_SECONDARY) !== 0 && h.classId !== 'knight' && h.secondaryCd <= 0) {
      h.secondaryCd = def.secondaryCd * cdMult;
      this.fireHeroSecondary(h, input);
    }

    // Ultimate (Q)
    if ((input.bits & IN_ULT) !== 0 && h.ultCharge >= 100) {
      h.ultCharge = 0;
      this.fireHeroUlt(h, input);
    }
  }

  private rollCrit(h: SimHero, baseDmg: number): { dmg: number; crit: boolean } {
    const critStacks = h.relics.eagle_precision ?? 0;
    const critChance = Math.min(0.85, 0.1 + critStacks * 0.14);
    const critMult = 1.65 + critStacks * 0.32;
    const isCrit = Math.random() < critChance;
    return { dmg: Math.round(baseDmg * (isCrit ? critMult : 1)), crit: isCrit };
  }

  private fireHeroPrimary(h: SimHero, input: HeroInput): void {
    const sizeStacks = h.relics.giant_projectiles ?? 0;
    const sizeMult = 1 + sizeStacks * 0.34;
    const dmgMult = 1 + sizeStacks * 0.2;
    const echoStacks = h.relics.echo_cast ?? 0;
    h.echoCounter++;
    const shouldEcho = echoStacks > 0 && h.echoCounter % 3 === 0;
    const echoBonus = shouldEcho ? 1 + Math.floor((echoStacks - 1) / 2) : 0;

    if (h.classId === 'knight') {
      const range = 114 * sizeMult;
      const arc = 2.25; // ~130°
      h.swingAnim = 1;
      h.swingAngle = input.aimAngle;
      this.emitSfx('cleave');
      this.fxQueue.push({ t: 'slash', x: h.x, y: h.y, r: range, a: input.aimAngle, arc, c: '#FBBF24' });

      const strikes = 1 + echoBonus;
      for (let s = 0; s < strikes; s++) {
        const mult = s === 0 ? 1 : 0.65;
        const base = 38 * dmgMult * mult;
        for (const b of this.bosses) {
          if (!b.alive) continue;
          const d = Math.hypot(b.x - h.x, b.y - h.y);
          if (d <= range + b.radius) {
            const angDiff = Math.abs(normalizeAngle(Math.atan2(b.y - h.y, b.x - h.x) - input.aimAngle));
            if (angDiff <= arc * 0.56 || d < b.radius + h.radius + 14) {
              const { dmg, crit } = this.rollCrit(h, base);
              this.dealDamageToBoss(b, dmg, h, crit);
            }
          }
        }
        for (const m of this.minions) {
          const d = Math.hypot(m.x - h.x, m.y - h.y);
          if (d <= range + m.radius) {
            const angDiff = Math.abs(normalizeAngle(Math.atan2(m.y - h.y, m.x - h.x) - input.aimAngle));
            if (angDiff <= arc * 0.6) {
              const { dmg, crit } = this.rollCrit(h, base);
              this.dealDamageToMinion(m, dmg, h, crit);
              // Knockback
              const nx = (m.x - h.x) / (d || 1);
              const ny = (m.y - h.y) / (d || 1);
              m.x = clamp(m.x + nx * 28, ARENA_PAD, ARENA_W - ARENA_PAD);
              m.y = clamp(m.y + ny * 28, ARENA_PAD, ARENA_H - ARENA_PAD);
            }
          }
        }
        if (this.friendlyFire && s === 0) {
          for (const ally of this.heroes) {
            if (ally.id === h.id || ally.status !== 'alive') continue;
            const d = Math.hypot(ally.x - h.x, ally.y - h.y);
            if (d <= range + ally.radius) {
              const angDiff = Math.abs(normalizeAngle(Math.atan2(ally.y - h.y, ally.x - h.x) - input.aimAngle));
              if (angDiff <= arc * 0.5) {
                this.damageHero(ally, Math.round(base * 0.22), h.x, h.y, h.id);
              }
            }
          }
        }
      }
      return;
    }

    if (h.classId === 'mage') {
      this.emitSfx('bolt');
      const count = 1 + echoBonus;
      for (let i = 0; i < count; i++) {
        const spread = count === 1 ? 0 : (i - (count - 1) / 2) * 0.12;
        const a = input.aimAngle + spread;
        const { dmg, crit } = this.rollCrit(h, 24 * dmgMult * (i === 0 ? 1 : 0.72));
        this.projs.push({
          id: this.nextId++,
          ownerId: h.id,
          isEnemy: false,
          kind: 'bolt',
          x: h.x + Math.cos(a) * 20,
          y: h.y + Math.sin(a) * 20,
          vx: Math.cos(a) * 700,
          vy: Math.sin(a) * 700,
          radius: 7.5 * sizeMult,
          damage: dmg,
          life: 1.4,
          maxLife: 1.4,
          color: crit ? '#FDE047' : '#22D3EE',
          pierce: 0,
          hitIds: new Set(),
          homing: false,
          isCrit: crit
        });
      }
      return;
    }

    if (h.classId === 'ranger') {
      this.emitSfx('arrow');
      const count = 1 + echoBonus;
      for (let i = 0; i < count; i++) {
        const spread = count === 1 ? 0 : (i - (count - 1) / 2) * 0.1;
        const a = input.aimAngle + spread;
        const { dmg, crit } = this.rollCrit(h, 28 * dmgMult * (i === 0 ? 1 : 0.72));
        this.projs.push({
          id: this.nextId++,
          ownerId: h.id,
          isEnemy: false,
          kind: 'arrow',
          x: h.x + Math.cos(a) * 22,
          y: h.y + Math.sin(a) * 22,
          vx: Math.cos(a) * 860,
          vy: Math.sin(a) * 860,
          radius: 6.5 * sizeMult,
          damage: dmg,
          life: 1.35,
          maxLife: 1.35,
          color: crit ? '#FDE047' : '#34D399',
          pierce: 3, // Pierces wisps AND hits both Twin Drakes!
          hitIds: new Set(),
          homing: false,
          isCrit: crit
        });
      }
      return;
    }

    // Healer: Homing Light Orb
    this.emitSfx('orb');
    const count = 1 + echoBonus;
    for (let i = 0; i < count; i++) {
      const spread = count === 1 ? 0 : (i - (count - 1) / 2) * 0.22;
      const a = input.aimAngle + spread;
      const { dmg, crit } = this.rollCrit(h, 21 * dmgMult * (i === 0 ? 1 : 0.7));
      this.projs.push({
        id: this.nextId++,
        ownerId: h.id,
        isEnemy: false,
        kind: 'light_orb',
        x: h.x + Math.cos(a) * 18,
        y: h.y + Math.sin(a) * 18,
        vx: Math.cos(a) * 460,
        vy: Math.sin(a) * 460,
        radius: 8.5 * sizeMult,
        damage: dmg,
        life: 2.1,
        maxLife: 2.1,
        color: '#FB7185',
        pierce: 0,
        hitIds: new Set(),
        homing: true,
        isCrit: crit
      });
    }
  }

  private fireHeroSecondary(h: SimHero, input: HeroInput): void {
    const sizeStacks = h.relics.giant_projectiles ?? 0;
    const sizeMult = 1 + sizeStacks * 0.34;
    const dmgMult = 1 + sizeStacks * 0.2;

    if (h.classId === 'mage') {
      this.emitSfx('bolt');
      for (let i = -2; i <= 2; i++) {
        const a = input.aimAngle + i * 0.14;
        const { dmg, crit } = this.rollCrit(h, 26 * dmgMult);
        this.projs.push({
          id: this.nextId++,
          ownerId: h.id,
          isEnemy: false,
          kind: 'prism_shard',
          x: h.x + Math.cos(a) * 20,
          y: h.y + Math.sin(a) * 20,
          vx: Math.cos(a) * 610,
          vy: Math.sin(a) * 610,
          radius: 8 * sizeMult,
          damage: dmg,
          life: 1.0,
          maxLife: 1.0,
          color: '#67E8F9',
          pierce: 2,
          hitIds: new Set(),
          homing: false,
          isCrit: crit
        });
      }
      return;
    }

    if (h.classId === 'ranger') {
      this.emitSfx('arrow');
      // Slight kite backstep!
      h.x = clamp(h.x - Math.cos(input.aimAngle) * 32, ARENA_PAD + h.radius, ARENA_W - ARENA_PAD - h.radius);
      h.y = clamp(h.y - Math.sin(input.aimAngle) * 32, ARENA_PAD + h.radius, ARENA_H - ARENA_PAD - h.radius);
      for (let i = -1; i <= 1; i++) {
        const a = input.aimAngle + i * 0.12;
        const { dmg, crit } = this.rollCrit(h, 34 * dmgMult);
        this.projs.push({
          id: this.nextId++,
          ownerId: h.id,
          isEnemy: false,
          kind: 'arrow',
          x: h.x + Math.cos(a) * 22,
          y: h.y + Math.sin(a) * 22,
          vx: Math.cos(a) * 900,
          vy: Math.sin(a) * 900,
          radius: 7.5 * sizeMult,
          damage: dmg,
          life: 1.35,
          maxLife: 1.35,
          color: '#A7F3D0',
          pierce: 4,
          hitIds: new Set(),
          homing: false,
          isCrit: crit
        });
      }
      return;
    }

    if (h.classId === 'healer') {
      this.emitSfx('sanctuary');
      const tx = clamp(input.aimX, ARENA_PAD + 50, ARENA_W - ARENA_PAD - 50);
      const ty = clamp(input.aimY, ARENA_PAD + 50, ARENA_H - ARENA_PAD - 50);
      this.zones.push({
        id: this.nextId++,
        ownerId: h.id,
        kind: 'sanctuary',
        x: tx,
        y: ty,
        radius: 126 * Math.min(1.45, 1 + sizeStacks * 0.18),
        life: 5.2,
        maxLife: 5.2,
        power: 22,
        tickAccum: 0,
        color: '#FB7185'
      });
    }
  }

  private fireHeroUlt(h: SimHero, input: HeroInput): void {
    const sizeStacks = h.relics.giant_projectiles ?? 0;
    const dmgMult = 1 + sizeStacks * 0.22;

    if (h.classId === 'knight') {
      // Taunt Slam!
      this.emitSfx('ult_knight');
      this.emitShake(12);
      const rad = 220 * (1 + sizeStacks * 0.15);
      this.fxQueue.push({ t: 'ring', x: h.x, y: h.y, r: rad, c: '#FBBF24' });
      this.fxQueue.push({ t: 'burst', x: h.x, y: h.y, c: '#FEF08A', n: 22 });
      h.iFrames = Math.max(h.iFrames, 0.8);

      for (const b of this.bosses) {
        if (!b.alive) continue;
        b.tauntTargetId = h.id;
        b.tauntTimer = 5.5;
        if (Math.hypot(b.x - h.x, b.y - h.y) <= rad + b.radius) {
          this.dealDamageToBoss(b, Math.round(150 * dmgMult), h, true);
        }
      }
      for (const m of this.minions) {
        if (Math.hypot(m.x - h.x, m.y - h.y) <= rad + m.radius) {
          this.dealDamageToMinion(m, Math.round(120 * dmgMult), h, true);
        }
      }
      // Clear enemy projectiles inside slam!
      this.projs = this.projs.filter((p) => !p.isEnemy || Math.hypot(p.x - h.x, p.y - h.y) > rad * 0.85);
      // Shield nearby allies!
      for (const ally of this.heroes) {
        if (ally.status !== 'alive') continue;
        if (Math.hypot(ally.x - h.x, ally.y - h.y) <= rad + 80) {
          ally.shield = Math.max(ally.shield, 48);
          this.emitTxt(ally.x, ally.y - 26, '+48 WARD', 'status', '#FDE047');
        }
      }
      return;
    }

    if (h.classId === 'mage') {
      // Meteor Nova!
      this.emitSfx('ult_mage');
      this.emitShake(14);
      const tx = clamp(input.aimX, ARENA_PAD + 40, ARENA_W - ARENA_PAD - 40);
      const ty = clamp(input.aimY, ARENA_PAD + 40, ARENA_H - ARENA_PAD - 40);
      const rad = 180 * (1 + sizeStacks * 0.16);
      this.fxQueue.push({ t: 'ring', x: tx, y: ty, r: rad, c: '#22D3EE' });
      this.fxQueue.push({ t: 'burst', x: tx, y: ty, c: '#38BDF8', n: 30 });
      for (const b of this.bosses) {
        if (b.alive && Math.hypot(b.x - tx, b.y - ty) <= rad + b.radius) {
          this.dealDamageToBoss(b, Math.round(285 * dmgMult), h, true);
        }
      }
      for (const m of this.minions) {
        if (Math.hypot(m.x - tx, m.y - ty) <= rad + m.radius) {
          this.dealDamageToMinion(m, Math.round(220 * dmgMult), h, true);
        }
      }
      this.zones.push({
        id: this.nextId++,
        ownerId: h.id,
        kind: 'meteor_burn',
        x: tx,
        y: ty,
        radius: rad * 0.85,
        life: 3.4,
        maxLife: 3.4,
        power: Math.round(52 * dmgMult),
        tickAccum: 0,
        color: '#22D3EE'
      });
      return;
    }

    if (h.classId === 'ranger') {
      // Multi-Arrow Rain!
      this.emitSfx('ult_ranger');
      const tx = clamp(input.aimX, ARENA_PAD + 40, ARENA_W - ARENA_PAD - 40);
      const ty = clamp(input.aimY, ARENA_PAD + 40, ARENA_H - ARENA_PAD - 40);
      this.zones.push({
        id: this.nextId++,
        ownerId: h.id,
        kind: 'arrow_rain',
        x: tx,
        y: ty,
        radius: 192 * (1 + sizeStacks * 0.15),
        life: 2.8,
        maxLife: 2.8,
        power: Math.round(135 * dmgMult),
        tickAccum: 0,
        color: '#34D399'
      });
      return;
    }

    // Healer: Team Revival Pulse!
    this.emitSfx('ult_healer');
    this.emitShake(8);
    this.fxQueue.push({ t: 'ring', x: h.x, y: h.y, r: 900, c: '#FB7185' });
    this.fxQueue.push({ t: 'burst', x: h.x, y: h.y, c: '#FECDD3', n: 26 });

    for (const ally of this.heroes) {
      if (ally.disconnected) continue;
      if (ally.status === 'downed') {
        this.completeRevive(ally, h, false); // FREE revive without spending shared pool!
      } else if (ally.status === 'alive') {
        this.healHero(ally, 72, h);
        ally.shield = Math.max(ally.shield, 24);
      }
    }
    for (const b of this.bosses) {
      if (b.alive) {
        this.dealDamageToBoss(b, Math.round(95 * dmgMult), h, false);
      }
    }
    for (const m of this.minions) {
      this.dealDamageToMinion(m, Math.round(90 * dmgMult), h, false);
    }
  }

  private completeRevive(downed: SimHero, reviver: SimHero, consumePool: boolean): void {
    if (consumePool) {
      this.revivesLeft = Math.max(0, this.revivesLeft - 1);
    }
    const wardStacks = Math.max(reviver.relics.revive_shield ?? 0, downed.relics.revive_shield ?? 0);
    downed.status = 'alive';
    downed.hp = Math.round(downed.maxHp * 0.7);
    downed.reviveProgress = 0;
    downed.downedTimer = 0;
    downed.iFrames = Math.max(downed.iFrames, 2.2 + wardStacks * 0.5);
    if (wardStacks > 0) {
      downed.shield = Math.max(downed.shield, 55 * wardStacks);
    }
    reviver.revivesDone++;
    this.emitSfx('revive');
    this.emitTxt(downed.x, downed.y - 34, 'REVIVED!', 'revive', '#4ADE80');
    this.fxQueue.push({ t: 'ring', x: downed.x, y: downed.y, r: 85, c: '#4ADE80' });
  }

  private healHero(target: SimHero, amount: number, healer?: SimHero): void {
    if (target.status !== 'alive' || amount <= 0) return;
    const before = target.hp;
    target.hp = Math.min(target.maxHp, target.hp + Math.round(amount));
    const gained = target.hp - before;
    if (gained > 0) {
      if (healer) {
        healer.healingDone += gained;
        const rate = 1 + (healer.relics.chrono_sigil ?? 0) * 0.22;
        healer.ultCharge = Math.min(100, healer.ultCharge + gained * 0.14 * rate);
      }
      this.emitTxt(target.x + (Math.random() - 0.5) * 20, target.y - 22, `+${gained}`, 'heal', '#4ADE80');
    }
  }

  private damageHero(target: SimHero, rawDmg: number, srcX?: number, srcY?: number, _srcId?: string): void {
    if (target.status !== 'alive' || target.iFrames > 0 || target.disconnected) return;
    let dmg = Math.round(rawDmg);
    if (dmg <= 0) return;

    // Knight Directional Aegis Shield block!
    if (target.blocking && target.classId === 'knight') {
      let inFront = true;
      if (srcX !== undefined && srcY !== undefined) {
        const angToSrc = Math.atan2(srcY - target.y, srcX - target.x);
        inFront = Math.abs(normalizeAngle(angToSrc - target.angle)) <= 1.25;
      }
      if (inFront) {
        dmg = Math.max(1, Math.round(dmg * 0.2));
        target.ultCharge = Math.min(100, target.ultCharge + 7);
        target.energy = Math.max(0, target.energy - 8);
        this.emitSfx('shield');
        this.emitTxt(target.x, target.y - 26, `BLOCK ${dmg}`, 'block', '#FDE047');
        this.fxQueue.push({ t: 'ring', x: target.x, y: target.y, r: 34, c: '#FBBF24' });
      }
    }

    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, dmg);
      target.shield -= absorbed;
      dmg -= absorbed;
    }

    target.hp -= dmg;
    target.damageTaken += dmg;
    target.hitFlash = 1;
    if (dmg > 0) {
      this.emitTxt(target.x + (Math.random() - 0.5) * 18, target.y - 18, `-${dmg}`, 'boss_hit', '#FB7185');
    }

    if (target.hp <= 0) {
      const phoenixStacks = target.relics.phoenix_feather ?? 0;
      if (phoenixStacks > target.phoenixUsed) {
        target.phoenixUsed++;
        target.hp = Math.round(target.maxHp * 0.35);
        target.iFrames = 1.9;
        this.emitSfx('ult_healer');
        this.emitTxt(target.x, target.y - 36, 'PHOENIX!', 'revive', '#F59E0B');
        this.fxQueue.push({ t: 'ring', x: target.x, y: target.y, r: 150, c: '#F59E0B' });
        for (const m of this.minions) {
          if (Math.hypot(m.x - target.x, m.y - target.y) < 160) this.dealDamageToMinion(m, 95, target, true);
        }
        return;
      }

      target.hp = 0;
      target.deaths++;
      target.blocking = false;
      target.reviveProgress = 0;
      this.emitSfx('hero_down');
      if (this.mode === 'Hardcore One-Life') {
        target.status = 'dead';
        this.emitTxt(target.x, target.y - 30, 'FALLEN', 'boss_hit', '#F43F5E');
      } else {
        target.status = 'downed';
        this.emitTxt(target.x, target.y - 30, 'DOWNED!', 'boss_hit', '#FB7185');
      }
    }
  }

  private handleBossDeath(b: SimBoss): void {
    if (!b.alive) return;
    b.alive = false;
    this.emitSfx('boss_kill');
    this.emitShake(16);
    this.fxQueue.push({ t: 'burst', x: b.x, y: b.y, c: b.color, n: 40 });
    this.fxQueue.push({ t: 'ring', x: b.x, y: b.y, r: 260, c: b.accent });
    // Twin Drake surviving partner enrages!
    for (const other of this.bosses) {
      if (other.alive && other.id !== b.id && other.bossType === 'drakes') {
        other.enraged = true;
        other.phase = 2;
        other.phaseFlash = 1;
        this.emitTxt(other.x, other.y - other.radius - 22, 'ENRAGED!', 'status', '#F43F5E');
      }
    }
  }

  private dealDamageToBoss(b: SimBoss, dmg: number, attacker: SimHero, isCrit: boolean): void {
    if (!b.alive) return;
    const finalDmg = Math.max(1, Math.round(dmg));
    b.hp = Math.max(0, b.hp - finalDmg);
    b.hitFlash = 1;
    attacker.damageDealt += finalDmg;

    const rate = 1 + (attacker.relics.chrono_sigil ?? 0) * 0.22;
    attacker.ultCharge = Math.min(100, attacker.ultCharge + Math.min(5, finalDmg * 0.048) * rate);

    // Lifesteal relic
    const vamp = attacker.relics.vampiric_blades ?? 0;
    if (vamp > 0 && attacker.status === 'alive') {
      const amt = attacker.classId === 'knight' ? 4.0 * vamp : 2.2 * vamp;
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + amt);
      attacker.healingDone += Math.round(amt * 0.6);
    }

    if (isCrit) {
      this.emitSfx('crit');
      this.emitTxt(
        b.x + (Math.random() - 0.5) * b.radius * 1.1,
        b.y - b.radius * 0.65 - Math.random() * 14,
        `${finalDmg}!`,
        'crit',
        '#FDE047'
      );
      this.triggerChainLightning(attacker, b.id, b.x, b.y, finalDmg);
    } else {
      this.emitTxt(
        b.x + (Math.random() - 0.5) * b.radius * 1.1,
        b.y - b.radius * 0.55 - Math.random() * 12,
        `${finalDmg}`,
        'dmg',
        '#F8FAFC'
      );
    }

    this.checkBossPhase(b);
  }

  private checkBossPhase(b: SimBoss): void {
    const def = BOSS_LIST[this.bossIdx];
    const ratio = b.hp / Math.max(1, b.maxHp);
    const targetPhase =
      def.phaseThresholds.length >= 2
        ? ratio <= def.phaseThresholds[1]
          ? 3
          : ratio <= def.phaseThresholds[0]
            ? 2
            : 1
        : ratio <= def.phaseThresholds[0]
          ? 2
          : 1;

    if (targetPhase > b.phase && b.hp > 0) {
      b.phase = targetPhase;
      b.enraged = targetPhase >= (def.phaseThresholds.length >= 2 ? 3 : 2);
      b.phaseFlash = 1.0;
      b.attackTimer = 0.8;
      this.emitSfx('boss_phase');
      this.emitShake(11);
      this.fxQueue.push({ t: 'hitstop', n: 0.06 });
      this.fxQueue.push({ t: 'ring', x: b.x, y: b.y, r: 210, c: b.accent });
      this.emitTxt(b.x, b.y - b.radius - 26, `PHASE ${b.phase}`, 'status', b.accent);
    }

    if (b.hp <= 0) {
      this.handleBossDeath(b);
    }
  }

  private dealDamageToMinion(m: SimMinion, dmg: number, attacker: SimHero, isCrit: boolean): void {
    const finalDmg = Math.max(1, Math.round(dmg));
    m.hp -= finalDmg;
    m.hitFlash = 1;
    attacker.damageDealt += finalDmg;
    attacker.ultCharge = Math.min(100, attacker.ultCharge + 1.2 * (1 + (attacker.relics.chrono_sigil ?? 0) * 0.22));
    const vamp = attacker.relics.vampiric_blades ?? 0;
    if (vamp > 0 && attacker.status === 'alive') {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + 2.4 * vamp);
    }
    this.emitTxt(m.x, m.y - 14, isCrit ? `${finalDmg}!` : `${finalDmg}`, isCrit ? 'crit' : 'dmg', isCrit ? '#FDE047' : '#E2E8F0');
    if (isCrit) this.triggerChainLightning(attacker, `m-${m.id}`, m.x, m.y, finalDmg);
    if (m.hp <= 0) {
      this.fxQueue.push({ t: 'burst', x: m.x, y: m.y, c: m.color, n: 8 });
      this.minions = this.minions.filter((x) => x.id !== m.id);
    }
  }

  private triggerChainLightning(attacker: SimHero, excludeId: string, x: number, y: number, baseDmg: number): void {
    const stacks = attacker.relics.chain_lightning ?? 0;
    if (stacks <= 0) return;
    const arcDmg = Math.max(6, Math.round(baseDmg * 0.42 * stacks));
    let jumped = 0;

    for (const b of this.bosses) {
      if (!b.alive || b.id === excludeId || jumped >= 2) continue;
      if (Math.hypot(b.x - x, b.y - y) < 340) {
        this.emitSfx('lightning');
        this.fxQueue.push({ t: 'lightning', x, y, x2: b.x, y2: b.y, c: '#38BDF8' });
        b.hp = Math.max(0, b.hp - arcDmg);
        attacker.damageDealt += arcDmg;
        this.emitTxt(b.x, b.y - b.radius * 0.4, `${arcDmg}`, 'crit', '#38BDF8');
        this.checkBossPhase(b);
        jumped++;
      }
    }
    for (const m of [...this.minions]) {
      if (`m-${m.id}` === excludeId || jumped >= 3) continue;
      if (Math.hypot(m.x - x, m.y - y) < 280) {
        this.emitSfx('lightning');
        this.fxQueue.push({ t: 'lightning', x, y, x2: m.x, y2: m.y, c: '#38BDF8' });
        m.hp -= arcDmg;
        attacker.damageDealt += arcDmg;
        if (m.hp <= 0) {
          this.fxQueue.push({ t: 'burst', x: m.x, y: m.y, c: m.color, n: 8 });
          this.minions = this.minions.filter((k) => k.id !== m.id);
        }
        jumped++;
      }
    }
  }

  private pickBossTarget(b: SimBoss): SimHero | null {
    if (b.tauntTimer > 0 && b.tauntTargetId) {
      const taunter = this.heroes.find((h) => h.id === b.tauntTargetId && h.status === 'alive' && !h.disconnected);
      if (taunter) return taunter;
    }
    const living = this.heroes.filter((h) => h.status === 'alive' && !h.disconnected);
    if (living.length === 0) return null;
    return living.reduce((best, h) =>
      Math.hypot(h.x - b.x, h.y - b.y) < Math.hypot(best.x - b.x, best.y - b.y) ? h : best
    );
  }

  private getRandomLivingHero(): SimHero | null {
    const living = this.heroes.filter((h) => h.status === 'alive' && !h.disconnected);
    if (living.length === 0) return null;
    return living[Math.floor(Math.random() * living.length)];
  }

  private updateBoss(b: SimBoss, dt: number): void {
    b.hitFlash = Math.max(0, b.hitFlash - dt * 5);
    b.phaseFlash = Math.max(0, b.phaseFlash - dt * 1.4);
    b.tauntTimer = Math.max(0, b.tauntTimer - dt);
    b.attackTimer -= dt;
    b.teleportCd -= dt;

    const dmgScale = getDifficultyDmgMult(this.difficulty) * Math.pow(1.14, this.ascension);
    const pCount = Math.max(1, this.heroes.length);
    const target = this.pickBossTarget(b);
    const def = BOSS_LIST[this.bossIdx];

    // Boss dash execution (Twin Ember Drakes)
    if (b.dashActive) {
      const dx = b.dashTargetX - b.x;
      const dy = b.dashTargetY - b.y;
      const d = Math.hypot(dx, dy);
      if (d <= b.dashSpeed * dt + 14) {
        b.x = b.dashTargetX;
        b.y = b.dashTargetY;
        b.dashActive = false;
        this.emitShake(6);
      } else {
        b.x += (dx / d) * b.dashSpeed * dt;
        b.y += (dy / d) * b.dashSpeed * dt;
        b.angle = Math.atan2(dy, dx);
        b.dashTrailTimer -= dt;
        if (b.dashTrailTimer <= 0) {
          b.dashTrailTimer = 0.085;
          this.zones.push({
            id: this.nextId++,
            ownerId: b.id,
            kind: 'fire_trail',
            x: b.x,
            y: b.y,
            radius: 40,
            life: 4.5,
            maxLife: 4.5,
            power: Math.round(24 * dmgScale),
            tickAccum: 0,
            color: b.color
          });
        }
        // Contact damage during dash
        for (const h of this.heroes) {
          if (h.status === 'alive' && Math.hypot(h.x - b.x, h.y - b.y) < b.radius + h.radius) {
            this.damageHero(h, Math.round(32 * dmgScale), b.x, b.y, b.id);
          }
        }
      }
      return;
    }

    // Active spiral emitter (Vortex Lich / Astral Sovereign)
    if (b.spiralTicksLeft > 0) {
      b.spiralTimer -= dt;
      if (b.spiralTimer <= 0) {
        b.spiralTimer = b.bossType === 'sovereign' ? 0.13 : b.phase >= 3 ? 0.14 : 0.18;
        b.spiralTicksLeft--;
        const arms = b.bossType === 'sovereign' ? (b.phase >= 3 ? 5 : 4) : b.phase >= 3 ? 4 : b.phase >= 2 ? 3 : 2;
        const speed = b.bossType === 'sovereign' ? 285 : 240 + b.phase * 22;
        const col = b.bossType === 'sovereign' ? '#FB7185' : b.phase >= 2 ? '#34D399' : '#A78BFA';
        for (let i = 0; i < arms; i++) {
          const a = b.spiralAngle + (i * Math.PI * 2) / arms;
          this.projs.push({
            id: this.nextId++,
            ownerId: b.id,
            isEnemy: true,
            kind: b.bossType === 'sovereign' ? 'astral_orb' : 'lich_orb',
            x: b.x + Math.cos(a) * (b.radius * 0.6),
            y: b.y + Math.sin(a) * (b.radius * 0.6),
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            radius: 10,
            damage: Math.round(18 * dmgScale),
            life: 4.5,
            maxLife: 4.5,
            color: col,
            pierce: 0,
            hitIds: new Set(),
            homing: false
          });
        }
        b.spiralAngle += b.phase >= 3 ? 0.31 : 0.24;
      }
    }

    // Gentle movement toward target
    if (target) {
      const dx = target.x - b.x;
      const dy = target.y - b.y;
      const d = Math.hypot(dx, dy) || 1;
      b.angle = Math.atan2(dy, dx);

      const moveSpeed = def.speed * (b.enraged ? 1.24 : 1);
      if (b.bossType === 'hydra') {
        // Hydra gently glides horizontally along upper sanctuary
        const desiredX = ARENA_W * 0.5 + Math.sin(this.simTime * 0.55) * 190;
        const desiredY = ARENA_H * 0.24 + Math.cos(this.simTime * 0.8) * 35;
        b.x += (desiredX - b.x) * dt * 1.4;
        b.y += (desiredY - b.y) * dt * 1.4;
        b.headAngles[0] = Math.PI / 2 - 0.55 + Math.sin(this.simTime * 1.6) * 0.22;
        b.headAngles[1] = b.angle;
        b.headAngles[2] = Math.PI / 2 + 0.55 + Math.cos(this.simTime * 1.4) * 0.22;
      } else if (b.bossType === 'lich') {
        if (d > 260) {
          b.x += (dx / d) * moveSpeed * 0.65 * dt;
          b.y += (dy / d) * moveSpeed * 0.65 * dt;
        } else if (d < 160) {
          b.x -= (dx / d) * moveSpeed * 0.5 * dt;
          b.y -= (dy / d) * moveSpeed * 0.5 * dt;
        }
      } else if (b.bossType === 'sovereign' && b.phase >= 2) {
        const cx = ARENA_W * 0.5 + Math.sin(this.simTime * 0.45) * 140;
        const cy = ARENA_H * 0.36 + Math.cos(this.simTime * 0.6) * 90;
        b.x += (cx - b.x) * dt * 1.2;
        b.y += (cy - b.y) * dt * 1.2;
      } else if (d > b.radius + 78) {
        b.x += (dx / d) * moveSpeed * dt;
        b.y += (dy / d) * moveSpeed * dt;
      }

      b.x = clamp(b.x, ARENA_PAD + b.radius + 20, ARENA_W - ARENA_PAD - b.radius - 20);
      b.y = clamp(b.y, ARENA_PAD + b.radius + 20, ARENA_H - ARENA_PAD - b.radius - 20);
    }

    if (b.attackTimer > 0) return;

    // Dispatch Boss Pattern Choreography
    if (b.bossType === 'golem') {
      this.execGolemPattern(b, dmgScale, pCount);
    } else if (b.bossType === 'hydra') {
      this.execHydraPattern(b, dmgScale, pCount);
    } else if (b.bossType === 'lich') {
      this.execLichPattern(b, dmgScale, pCount);
    } else if (b.bossType === 'drakes') {
      this.execDrakesPattern(b, dmgScale);
    } else {
      this.execSovereignPattern(b, dmgScale, pCount);
    }
    b.patternIdx++;
  }

  private execGolemPattern(b: SimBoss, dmgScale: number, pCount: number): void {
    const p = b.patternIdx % 3;
    if (p === 0) {
      // Shockwave Rings (double ring in Phase 2+)
      this.teles.push({
        id: this.nextId++,
        shape: 'ring',
        x: b.x,
        y: b.y,
        innerRadius: b.radius + 10,
        radius: 235,
        delay: b.phase >= 3 ? 0.92 : 1.12,
        duration: 0.25,
        elapsed: 0,
        damage: Math.round(28 * dmgScale),
        color: '#F59E0B',
        triggered: false,
        sourceId: b.id,
        tag: 'shockwave',
        tickAccum: 0
      });
      if (b.phase >= 2) {
        this.teles.push({
          id: this.nextId++,
          shape: 'ring',
          x: b.x,
          y: b.y,
          innerRadius: 230,
          radius: 410,
          delay: b.phase >= 3 ? 1.55 : 1.85,
          duration: 0.25,
          elapsed: 0,
          damage: Math.round(26 * dmgScale),
          color: '#FB923C',
          triggered: false,
          sourceId: b.id,
          tag: 'shockwave',
          tickAccum: 0
        });
      }
      b.attackTimer = b.phase >= 3 ? 2.3 : 2.9;
    } else if (p === 1) {
      // Falling Boulder Zones (scales with players!)
      const boulders = Math.min(8, 3 + Math.floor(pCount * 0.6) + (b.phase >= 2 ? 1 : 0));
      for (let i = 0; i < boulders; i++) {
        const tgt = i < 2 ? this.getRandomLivingHero() : null;
        const bx = tgt ? clamp(tgt.x + (Math.random() - 0.5) * 90, 120, ARENA_W - 120) : 140 + Math.random() * (ARENA_W - 280);
        const by = tgt ? clamp(tgt.y + (Math.random() - 0.5) * 90, 120, ARENA_H - 120) : 140 + Math.random() * (ARENA_H - 280);
        this.teles.push({
          id: this.nextId++,
          shape: 'circle',
          x: bx,
          y: by,
          radius: 78 + (b.phase >= 3 ? 14 : 0),
          delay: 1.05 + i * 0.08,
          duration: 0.22,
          elapsed: 0,
          damage: Math.round(30 * dmgScale),
          color: '#FB923C',
          triggered: false,
          sourceId: b.id,
          tag: 'boulder',
          tickAccum: 0
        });
      }
      b.attackTimer = b.phase >= 3 ? 2.2 : 2.75;
    } else {
      // Magma Fissure Cross Lines (+ radial shards in Phase 3)
      const arms = b.phase >= 2 ? 4 : 2;
      const baseAngle = b.angle;
      for (let i = 0; i < arms; i++) {
        const a = baseAngle + (i * Math.PI * 2) / arms;
        this.teles.push({
          id: this.nextId++,
          shape: 'line',
          x: b.x,
          y: b.y,
          x2: b.x + Math.cos(a) * 900,
          y2: b.y + Math.sin(a) * 900,
          radius: 0,
          width: 46,
          angle: a,
          delay: 1.0,
          duration: 0.35,
          elapsed: 0,
          damage: Math.round(28 * dmgScale),
          color: '#F43F5E',
          triggered: false,
          sourceId: b.id,
          tag: 'fissure',
          tickAccum: 0
        });
      }
      if (b.phase >= 3) {
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI * 2) / 12 + this.simTime;
          this.projs.push({
            id: this.nextId++,
            ownerId: b.id,
            isEnemy: true,
            kind: 'plasma_shard',
            x: b.x,
            y: b.y,
            vx: Math.cos(a) * 260,
            vy: Math.sin(a) * 260,
            radius: 9,
            damage: Math.round(18 * dmgScale),
            life: 4.0,
            maxLife: 4.0,
            color: '#F59E0B',
            pierce: 0,
            hitIds: new Set(),
            homing: false
          });
        }
      }
      b.attackTimer = b.phase >= 3 ? 2.1 : 2.8;
    }
  }

  private execHydraPattern(b: SimBoss, dmgScale: number, pCount: number): void {
    const p = b.patternIdx % 3;
    if (p === 0) {
      // 3 Sweeping Laser Beams!
      this.emitSfx('boss_laser');
      const dir = b.patternIdx % 2 === 0 ? 1 : -1;
      const baseAngles = [Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75];
      for (let i = 0; i < 3; i++) {
        const a = baseAngles[i] + (Math.random() - 0.5) * 0.2;
        this.teles.push({
          id: this.nextId++,
          shape: 'line',
          x: b.x + Math.cos(b.headAngles[i] ?? a) * 28,
          y: b.y + 18,
          x2: b.x + Math.cos(a) * 1100,
          y2: b.y + Math.sin(a) * 1100,
          radius: 0,
          width: 30,
          angle: a,
          sweepRate: dir * (b.phase >= 3 ? 0.52 : b.phase >= 2 ? 0.4 : 0.31) * (i === 1 && b.phase >= 2 ? -1 : 1),
          delay: 1.08,
          duration: 1.85,
          elapsed: 0,
          damage: Math.round(22 * dmgScale),
          color: i === 1 ? '#22D3EE' : '#E879F9',
          triggered: false,
          sourceId: b.id,
          tag: 'laser',
          tickAccum: 0
        });
      }
      b.attackTimer = b.phase >= 3 ? 3.2 : 3.9;
    } else if (p === 1) {
      // Splitting Plasma Orbs!
      const count = b.phase >= 2 ? 4 : 3;
      const targetAngle = b.angle;
      for (let i = 0; i < count; i++) {
        const a = targetAngle + (i - (count - 1) / 2) * 0.42;
        this.projs.push({
          id: this.nextId++,
          ownerId: b.id,
          isEnemy: true,
          kind: 'plasma_split',
          x: b.x,
          y: b.y + 20,
          vx: Math.cos(a) * 265,
          vy: Math.sin(a) * 265,
          radius: 17,
          damage: Math.round(22 * dmgScale),
          life: 3.2,
          maxLife: 3.2,
          color: '#E879F9',
          pierce: 0,
          hitIds: new Set(),
          homing: false,
          splitTime: 1.15,
          splitDone: false
        });
      }
      b.attackTimer = b.phase >= 3 ? 2.1 : 2.6;
    } else {
      // Refraction target bursts + splitting center orb
      const bursts = Math.min(7, 2 + Math.floor(pCount * 0.55));
      for (let i = 0; i < bursts; i++) {
        const tgt = this.getRandomLivingHero();
        if (!tgt) break;
        this.teles.push({
          id: this.nextId++,
          shape: 'circle',
          x: clamp(tgt.x, 120, ARENA_W - 120),
          y: clamp(tgt.y, 120, ARENA_H - 120),
          radius: 74,
          delay: 0.98,
          duration: 0.25,
          elapsed: 0,
          damage: Math.round(26 * dmgScale),
          color: '#22D3EE',
          triggered: false,
          sourceId: b.id,
          tag: 'refract',
          tickAccum: 0
        });
      }
      b.attackTimer = b.phase >= 3 ? 2.2 : 2.75;
    }
  }

  private execLichPattern(b: SimBoss, dmgScale: number, pCount: number): void {
    const p = b.patternIdx % 3;
    if (p === 0) {
      // Bullet-hell rotating spiral!
      b.spiralTicksLeft = b.phase >= 3 ? 18 : 13;
      b.spiralTimer = 0.05;
      b.spiralAngle = Math.random() * Math.PI * 2;
      b.attackTimer = b.phase >= 3 ? 3.2 : 3.6;
    } else if (p === 1) {
      // Summon Skeletal Wisps (scaled!)
      if (this.minions.length < 10) {
        const count = computeScaledAddCount(2, pCount);
        const cap = Math.min(count, 10 - this.minions.length);
        for (let i = 0; i < cap; i++) {
          const a = (i * Math.PI * 2) / cap + this.simTime;
          this.minions.push({
            id: this.nextId++,
            kind: 'wisp',
            x: clamp(b.x + Math.cos(a) * 145, 100, ARENA_W - 100),
            y: clamp(b.y + Math.sin(a) * 145, 100, ARENA_H - 100),
            vx: 0,
            vy: 0,
            hp: Math.round(95 * (1 + (this.difficulty === 'Mythic' ? 0.5 : this.difficulty === 'Heroic' ? 0.25 : 0))),
            maxHp: Math.round(95 * (1 + (this.difficulty === 'Mythic' ? 0.5 : this.difficulty === 'Heroic' ? 0.25 : 0))),
            radius: 16,
            speed: 148,
            attackCd: 1.0,
            hitFlash: 0,
            slowTimer: 0,
            color: '#34D399'
          });
        }
        this.emitTxt(b.x, b.y - b.radius - 18, `SUMMONED ${cap}`, 'status', '#34D399');
      }
      // Also teleport away gracefully
      if (b.teleportCd <= 0) {
        b.teleportCd = 7;
        this.fxQueue.push({ t: 'ring', x: b.x, y: b.y, r: 90, c: '#A78BFA' });
        b.x = 240 + Math.random() * (ARENA_W - 480);
        b.y = 180 + Math.random() * (ARENA_H - 420);
        this.fxQueue.push({ t: 'ring', x: b.x, y: b.y, r: 90, c: '#34D399' });
      }
      b.attackTimer = 2.4;
    } else {
      // Safe Runes Doom Event (Phase 2+) or targeted soul circles in Phase 1
      if (b.phase >= 2) {
        const runeCount = Math.min(3, Math.max(2, Math.ceil(pCount / 4)));
        for (let i = 0; i < runeCount; i++) {
          const rx = 250 + ((ARENA_W - 500) * (i + 0.5)) / runeCount + (Math.random() - 0.5) * 90;
          const ry = 240 + Math.random() * (ARENA_H - 480);
          this.teles.push({
            id: this.nextId++,
            shape: 'safe_circle',
            x: rx,
            y: ry,
            radius: 112,
            delay: b.phase >= 3 ? 2.6 : 3.0,
            duration: 0.35,
            elapsed: 0,
            damage: Math.round(48 * dmgScale),
            color: '#34D399',
            triggered: false,
            sourceId: b.id,
            tag: 'safe_rune',
            tickAccum: 0
          });
        }
        this.emitTxt(ARENA_W * 0.5, 130, 'STAND IN EMERALD RUNES!', 'status', '#34D399');
        b.attackTimer = 4.0;
      } else {
        for (let i = 0; i < 4; i++) {
          const tgt = this.getRandomLivingHero();
          if (!tgt) break;
          this.teles.push({
            id: this.nextId++,
            shape: 'circle',
            x: tgt.x + (Math.random() - 0.5) * 55,
            y: tgt.y + (Math.random() - 0.5) * 55,
            radius: 82,
            delay: 1.05,
            duration: 0.25,
            elapsed: 0,
            damage: Math.round(26 * dmgScale),
            color: '#A78BFA',
            triggered: false,
            sourceId: b.id,
            tag: 'hex',
            tickAccum: 0
          });
        }
        b.attackTimer = 2.6;
      }
    }
  }

  private execDrakesPattern(b: SimBoss, dmgScale: number): void {
    const p = b.patternIdx % 2;
    const target = this.getRandomLivingHero();
    if (p === 0 && target) {
      // Dash charge across arena leaving crisscrossing fire trails!
      const ang = Math.atan2(target.y - b.y, target.x - b.x);
      const tx = clamp(b.x + Math.cos(ang) * 760, 110, ARENA_W - 110);
      const ty = clamp(b.y + Math.sin(ang) * 760, 110, ARENA_H - 110);
      b.dashTargetX = tx;
      b.dashTargetY = ty;
      b.dashSpeed = b.enraged ? 940 : 780;
      this.teles.push({
        id: this.nextId++,
        shape: 'line',
        x: b.x,
        y: b.y,
        x2: tx,
        y2: ty,
        radius: 0,
        width: b.radius * 1.9,
        angle: ang,
        delay: b.enraged ? 0.82 : 0.98,
        duration: 0.15,
        elapsed: 0,
        damage: 0, // Dash itself triggers trail + contact
        color: b.color,
        triggered: false,
        sourceId: b.id,
        tag: 'drake_dash_prep',
        tickAccum: 0
      });
      b.attackTimer = b.enraged ? 2.45 : 3.2;
    } else if (target) {
      // Fire Breath Cone!
      const ang = Math.atan2(target.y - b.y, target.x - b.x);
      this.teles.push({
        id: this.nextId++,
        shape: 'cone',
        x: b.x,
        y: b.y,
        radius: 390,
        angle: ang,
        arc: 0.82,
        delay: b.enraged ? 0.88 : 1.05,
        duration: 0.35,
        elapsed: 0,
        damage: Math.round(30 * dmgScale),
        color: b.accent,
        triggered: false,
        sourceId: b.id,
        tag: 'cone_breath',
        tickAccum: 0
      });
      b.attackTimer = b.enraged ? 2.1 : 2.8;
    }
  }

  private execSovereignPattern(b: SimBoss, dmgScale: number, pCount: number): void {
    const p = b.patternIdx % 3;

    // Phase 2 & 3 maintain a shifting Safe-Zone Collapse ring!
    if (b.phase >= 2 && !this.teles.some((t) => t.shape === 'collapse')) {
      const cx = ARENA_W * 0.5 + (Math.random() - 0.5) * 320;
      const cy = ARENA_H * 0.5 + (Math.random() - 0.5) * 200;
      this.teles.push({
        id: this.nextId++,
        shape: 'collapse',
        x: cx,
        y: cy,
        radius: b.phase >= 3 ? 280 : 340,
        delay: 1.5,
        duration: 7.5,
        elapsed: 0,
        damage: Math.round(20 * dmgScale),
        color: '#38BDF8',
        triggered: false,
        sourceId: b.id,
        tag: 'eclipse_collapse',
        tickAccum: 0
      });
      this.emitTxt(ARENA_W * 0.5, 130, 'STAY INSIDE THE ECLIPSE RING!', 'status', '#FDE68A');
    }

    if (p === 0) {
      // Gravity Wells!
      const wells = b.phase >= 3 ? 2 : 1;
      for (let i = 0; i < wells; i++) {
        const tgt = this.getRandomLivingHero();
        const wx = tgt ? clamp(tgt.x + (Math.random() - 0.5) * 140, 180, ARENA_W - 180) : ARENA_W * 0.5;
        const wy = tgt ? clamp(tgt.y + (Math.random() - 0.5) * 120, 180, ARENA_H - 180) : ARENA_H * 0.5;
        this.zones.push({
          id: this.nextId++,
          ownerId: b.id,
          kind: 'gravity_well',
          x: wx,
          y: wy,
          radius: 175,
          life: 4.2,
          maxLife: 4.2,
          power: Math.round(14 * dmgScale),
          tickAccum: 0,
          color: '#818CF8'
        });
        this.teles.push({
          id: this.nextId++,
          shape: 'circle',
          x: wx,
          y: wy,
          radius: 105,
          delay: 1.7,
          duration: 0.25,
          elapsed: 0,
          damage: Math.round(32 * dmgScale),
          color: '#FB7185',
          triggered: false,
          sourceId: b.id,
          tag: 'supernova_well',
          tickAccum: 0
        });
      }
      b.attackTimer = b.phase >= 3 ? 2.1 : 2.75;
    } else if (p === 1) {
      // Frenzy Spiral + Starfall circles!
      b.spiralTicksLeft = b.phase >= 3 ? 20 : 12;
      b.spiralTimer = 0.05;
      b.spiralAngle = this.simTime;
      const stars = Math.min(7, 3 + Math.floor(pCount * 0.45));
      for (let i = 0; i < stars; i++) {
        const tgt = this.getRandomLivingHero();
        const sx = tgt ? clamp(tgt.x + (Math.random() - 0.5) * 120, 120, ARENA_W - 120) : 160 + Math.random() * (ARENA_W - 320);
        const sy = tgt ? clamp(tgt.y + (Math.random() - 0.5) * 120, 120, ARENA_H - 120) : 160 + Math.random() * (ARENA_H - 320);
        this.teles.push({
          id: this.nextId++,
          shape: 'circle',
          x: sx,
          y: sy,
          radius: 76,
          delay: 1.05 + i * 0.1,
          duration: 0.22,
          elapsed: 0,
          damage: Math.round(28 * dmgScale),
          color: '#FDE68A',
          triggered: false,
          sourceId: b.id,
          tag: 'starfall',
          tickAccum: 0
        });
      }
      b.attackTimer = b.phase >= 3 ? 2.5 : 3.2;
    } else {
      // Sweeping Twin Astral Beams!
      this.emitSfx('boss_laser');
      const count = b.phase >= 3 ? 4 : 2;
      for (let i = 0; i < count; i++) {
        const a = b.angle + (i * Math.PI * 2) / count;
        this.teles.push({
          id: this.nextId++,
          shape: 'line',
          x: b.x,
          y: b.y,
          x2: b.x + Math.cos(a) * 1050,
          y2: b.y + Math.sin(a) * 1050,
          radius: 0,
          width: 32,
          angle: a,
          sweepRate: (i % 2 === 0 ? 1 : -1) * (b.phase >= 3 ? 0.5 : 0.36),
          delay: 1.0,
          duration: 1.65,
          elapsed: 0,
          damage: Math.round(24 * dmgScale),
          color: '#FB7185',
          triggered: false,
          sourceId: b.id,
          tag: 'astral_beam',
          tickAccum: 0
        });
      }
      b.attackTimer = b.phase >= 3 ? 2.5 : 3.3;
    }
  }

  private updateMinions(dt: number): void {
    const dmgScale = getDifficultyDmgMult(this.difficulty);
    for (const m of this.minions) {
      m.hitFlash = Math.max(0, m.hitFlash - dt * 5);
      m.slowTimer = Math.max(0, m.slowTimer - dt);
      m.attackCd = Math.max(0, m.attackCd - dt);

      const living = this.heroes.filter((h) => h.status === 'alive' && !h.disconnected);
      if (living.length === 0) continue;
      const target = living.reduce((best, h) =>
        Math.hypot(h.x - m.x, h.y - m.y) < Math.hypot(best.x - m.x, best.y - m.y) ? h : best
      );
      const dx = target.x - m.x;
      const dy = target.y - m.y;
      const d = Math.hypot(dx, dy) || 1;
      const spd = m.speed * (m.slowTimer > 0 ? 0.55 : 1);
      m.x = clamp(m.x + (dx / d) * spd * dt, ARENA_PAD, ARENA_W - ARENA_PAD);
      m.y = clamp(m.y + (dy / d) * spd * dt, ARENA_PAD, ARENA_H - ARENA_PAD);

      if (d < m.radius + target.radius + 6 && m.attackCd <= 0) {
        m.attackCd = 1.1;
        this.damageHero(target, Math.round(14 * dmgScale), m.x, m.y, `m-${m.id}`);
      }
    }
  }

  private updateTelegraphs(dt: number): void {
    const remaining: SimTelegraph[] = [];
    for (const t of this.teles) {
      t.elapsed += dt;

      if (!t.triggered && t.elapsed >= t.delay) {
        t.triggered = true;

        if (t.tag === 'drake_dash_prep') {
          const boss = this.bosses.find((b) => b.id === t.sourceId && b.alive);
          if (boss) {
            boss.dashActive = true;
            this.emitSfx('boss_dash');
          }
          continue;
        }

        if (t.shape === 'circle') {
          this.emitSfx('boss_slam');
          this.emitShake(5);
          this.fxQueue.push({ t: 'ring', x: t.x, y: t.y, r: t.radius, c: t.color });
          for (const h of this.heroes) {
            if (h.status === 'alive' && Math.hypot(h.x - t.x, h.y - t.y) <= t.radius + h.radius * 0.65) {
              this.damageHero(h, t.damage, t.x, t.y, t.sourceId);
            }
          }
        } else if (t.shape === 'ring') {
          this.emitSfx('boss_slam');
          this.emitShake(8);
          const ir = t.innerRadius ?? t.radius * 0.6;
          this.fxQueue.push({ t: 'ring', x: t.x, y: t.y, r: t.radius, c: t.color });
          for (const h of this.heroes) {
            if (h.status !== 'alive') continue;
            const d = Math.hypot(h.x - t.x, h.y - t.y);
            if (d >= ir - h.radius * 0.4 && d <= t.radius + h.radius * 0.5) {
              this.damageHero(h, t.damage, t.x, t.y, t.sourceId);
            }
          }
        } else if (t.shape === 'cone' && t.angle !== undefined && t.arc !== undefined) {
          this.emitSfx('boss_slam');
          this.emitShake(6);
          for (const h of this.heroes) {
            if (h.status !== 'alive') continue;
            const d = Math.hypot(h.x - t.x, h.y - t.y);
            if (d <= t.radius + h.radius * 0.6) {
              const angDiff = Math.abs(normalizeAngle(Math.atan2(h.y - t.y, h.x - t.x) - t.angle));
              if (angDiff <= t.arc * 0.52) {
                this.damageHero(h, t.damage, t.x, t.y, t.sourceId);
              }
            }
          }
        } else if (t.shape === 'safe_circle') {
          // Only trigger doom check once per safe_rune wave (first rune to finish)
          const sameSourceRunes = this.teles.filter((x) => x.shape === 'safe_circle' && x.sourceId === t.sourceId);
          if (sameSourceRunes[0]?.id === t.id) {
            this.emitSfx('boss_slam');
            this.emitShake(9);
            for (const h of this.heroes) {
              if (h.status !== 'alive') continue;
              const isSafe = sameSourceRunes.some((r) => Math.hypot(h.x - r.x, h.y - r.y) <= r.radius + 10);
              if (!isSafe) {
                this.damageHero(h, t.damage, t.x, t.y, t.sourceId);
              }
            }
          }
        } else if (t.shape === 'line' && !t.sweepRate) {
          this.emitSfx('boss_slam');
          this.emitShake(5);
          if (t.x2 !== undefined && t.y2 !== undefined) {
            const halfW = (t.width ?? 36) * 0.5;
            for (const h of this.heroes) {
              if (h.status === 'alive' && distToSegment(h.x, h.y, t.x, t.y, t.x2, t.y2) <= halfW + h.radius * 0.5) {
                this.damageHero(h, t.damage, t.x, t.y, t.sourceId);
              }
            }
          }
        }
      }

      // Active sweeping beams & collapse zone ticks
      if (t.triggered && t.elapsed < t.delay + t.duration) {
        if (t.shape === 'line' && t.sweepRate && t.angle !== undefined) {
          const boss = this.bosses.find((b) => b.id === t.sourceId && b.alive);
          if (!boss) continue; // Expire sweeping beam if source boss died
          t.angle += t.sweepRate * dt;
          t.x = boss.x;
          t.y = boss.y;
          t.x2 = t.x + Math.cos(t.angle) * 1100;
          t.y2 = t.y + Math.sin(t.angle) * 1100;
          t.tickAccum += dt;
          if (t.tickAccum >= 0.22) {
            t.tickAccum = 0;
            const halfW = (t.width ?? 28) * 0.48;
            for (const h of this.heroes) {
              if (h.status === 'alive' && distToSegment(h.x, h.y, t.x, t.y, t.x2, t.y2) <= halfW + h.radius * 0.5) {
                this.damageHero(h, t.damage, t.x, t.y, t.sourceId);
              }
            }
          }
        } else if (t.shape === 'collapse') {
          t.tickAccum += dt;
          if (t.tickAccum >= 0.45) {
            t.tickAccum = 0;
            for (const h of this.heroes) {
              if (h.status === 'alive' && Math.hypot(h.x - t.x, h.y - t.y) > t.radius) {
                this.damageHero(h, t.damage, t.x, t.y, t.sourceId);
              }
            }
          }
        }
      }

      if (t.elapsed < t.delay + t.duration) {
        remaining.push(t);
      }
    }
    this.teles = remaining;
  }

  private updateZones(dt: number): void {
    const alive: SimZone[] = [];
    for (const z of this.zones) {
      z.life -= dt;
      z.tickAccum += dt;

      if (z.kind === 'gravity_well') {
        for (const h of this.heroes) {
          if (h.status !== 'alive' || h.disconnected || h.dashTimer > 0) continue;
          const dx = z.x - h.x;
          const dy = z.y - h.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < z.radius * 1.4 && d > 18) {
            const pull = 105 * (1 - d / (z.radius * 1.55));
            h.x = clamp(h.x + (dx / d) * pull * dt, ARENA_PAD + h.radius, ARENA_W - ARENA_PAD - h.radius);
            h.y = clamp(h.y + (dy / d) * pull * dt, ARENA_PAD + h.radius, ARENA_H - ARENA_PAD - h.radius);
          }
        }
        if (z.tickAccum >= 0.5) {
          z.tickAccum = 0;
          for (const h of this.heroes) {
            if (h.status === 'alive' && Math.hypot(h.x - z.x, h.y - z.y) < z.radius * 0.48) {
              this.damageHero(h, z.power, z.x, z.y, z.ownerId);
            }
          }
        }
      } else if (z.kind === 'sanctuary') {
        const healer = this.heroes.find((h) => h.id === z.ownerId);
        for (const h of this.heroes) {
          if (h.status === 'alive' && Math.hypot(h.x - z.x, h.y - z.y) <= z.radius) {
            h.speedBuffTimer = 0.25;
          }
        }
        if (z.tickAccum >= 0.5) {
          z.tickAccum = 0;
          for (const h of this.heroes) {
            if (h.status === 'alive' && Math.hypot(h.x - z.x, h.y - z.y) <= z.radius) {
              this.healHero(h, z.power * 0.5, healer);
            }
          }
          for (const m of [...this.minions]) {
            if (Math.hypot(m.x - z.x, m.y - z.y) <= z.radius) {
              m.slowTimer = 0.6;
              if (healer) this.dealDamageToMinion(m, 10, healer, false);
            }
          }
        }
      } else if (z.kind === 'fire_trail') {
        const ownerHero = this.heroes.find((h) => h.id === z.ownerId);
        if (z.tickAccum >= 0.42) {
          z.tickAccum = 0;
          if (ownerHero) {
            // Ember Boots friendly fire trail hits enemies!
            for (const b of this.bosses) {
              if (b.alive && Math.hypot(b.x - z.x, b.y - z.y) <= z.radius + b.radius) {
                this.dealDamageToBoss(b, Math.round(z.power * 0.45), ownerHero, false);
              }
            }
            for (const m of [...this.minions]) {
              if (Math.hypot(m.x - z.x, m.y - z.y) <= z.radius + m.radius) {
                this.dealDamageToMinion(m, Math.round(z.power * 0.5), ownerHero, false);
              }
            }
          } else {
            // Boss fire trail hurts heroes!
            for (const h of this.heroes) {
              if (h.status === 'alive' && Math.hypot(h.x - z.x, h.y - z.y) <= z.radius + h.radius * 0.4) {
                this.damageHero(h, Math.round(z.power * 0.5), z.x, z.y, z.ownerId);
              }
            }
          }
        }
      } else if (z.kind === 'meteor_burn' || z.kind === 'arrow_rain') {
        const owner = this.heroes.find((h) => h.id === z.ownerId);
        const interval = z.kind === 'arrow_rain' ? 0.19 : 0.45;
        if (owner && z.tickAccum >= interval) {
          z.tickAccum = 0;
          const perTick = Math.round(z.power * interval);
          for (const b of this.bosses) {
            if (b.alive && Math.hypot(b.x - z.x, b.y - z.y) <= z.radius + b.radius) {
              const { dmg, crit } = this.rollCrit(owner, perTick);
              this.dealDamageToBoss(b, dmg, owner, crit);
            }
          }
          for (const m of [...this.minions]) {
            if (Math.hypot(m.x - z.x, m.y - z.y) <= z.radius + m.radius) {
              const { dmg, crit } = this.rollCrit(owner, perTick);
              this.dealDamageToMinion(m, dmg, owner, crit);
            }
          }
          if (z.kind === 'arrow_rain') {
            this.fxQueue.push({
              t: 'burst',
              x: z.x + (Math.random() - 0.5) * z.radius * 1.4,
              y: z.y + (Math.random() - 0.5) * z.radius * 1.4,
              c: '#34D399',
              n: 3
            });
          }
        }
      }

      if (z.life > 0) alive.push(z);
    }
    this.zones = alive.length > 48 ? alive.slice(alive.length - 48) : alive;
  }

  private updateProjectiles(dt: number): void {
    const alive: SimProjectile[] = [];
    const spawned: SimProjectile[] = [];
    for (const p of this.projs) {
      p.life -= dt;
      if (p.life <= 0) continue;

      // Homing (Healer Light Orbs)
      if (p.homing && !p.isEnemy) {
        let tx = 0;
        let ty = 0;
        let bestD = 520;
        for (const b of this.bosses) {
          if (!b.alive) continue;
          const d = Math.hypot(b.x - p.x, b.y - p.y);
          if (d < bestD) {
            bestD = d;
            tx = b.x;
            ty = b.y;
          }
        }
        for (const m of this.minions) {
          const d = Math.hypot(m.x - p.x, m.y - p.y);
          if (d < bestD) {
            bestD = d;
            tx = m.x;
            ty = m.y;
          }
        }
        if (bestD < 520) {
          const desiredA = Math.atan2(ty - p.y, tx - p.x);
          const curA = Math.atan2(p.vy, p.vx);
          const spd = Math.hypot(p.vx, p.vy);
          const nextA = curA + clamp(normalizeAngle(desiredA - curA), -5.5 * dt, 5.5 * dt);
          p.vx = Math.cos(nextA) * spd;
          p.vy = Math.sin(nextA) * spd;
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Splitting Plasma Orb (Prism Hydra)
      if (p.kind === 'plasma_split' && !p.splitDone && p.splitTime !== undefined) {
        p.splitTime -= dt;
        if (p.splitTime <= 0) {
          p.splitDone = true;
          this.fxQueue.push({ t: 'burst', x: p.x, y: p.y, c: '#E879F9', n: 10 });
          for (let i = 0; i < 5; i++) {
            const a = (i * Math.PI * 2) / 5 + Math.atan2(p.vy, p.vx);
            spawned.push({
              id: this.nextId++,
              ownerId: p.ownerId,
              isEnemy: true,
              kind: 'plasma_shard',
              x: p.x,
              y: p.y,
              vx: Math.cos(a) * 320,
              vy: Math.sin(a) * 320,
              radius: 8,
              damage: Math.round(p.damage * 0.72),
              life: 2.6,
              maxLife: 2.6,
              color: '#22D3EE',
              pierce: 0,
              hitIds: new Set(),
              homing: false
            });
          }
          continue;
        }
      }

      if (p.x < ARENA_PAD - 20 || p.x > ARENA_W - ARENA_PAD + 20 || p.y < ARENA_PAD - 20 || p.y > ARENA_H - ARENA_PAD + 20) {
        continue;
      }

      let consumed = false;
      if (p.isEnemy) {
        for (const h of this.heroes) {
          if (h.status !== 'alive' || h.disconnected) continue;
          if (Math.hypot(h.x - p.x, h.y - p.y) <= h.radius + p.radius * 0.85) {
            this.damageHero(h, p.damage, p.x, p.y, p.ownerId);
            consumed = true;
            break;
          }
        }
      } else {
        const owner = this.heroes.find((h) => h.id === p.ownerId);
        if (owner) {
          for (const b of this.bosses) {
            if (!b.alive || p.hitIds.has(b.id)) continue;
            if (Math.hypot(b.x - p.x, b.y - p.y) <= b.radius + p.radius) {
              p.hitIds.add(b.id);
              this.dealDamageToBoss(b, p.damage, owner, Boolean(p.isCrit));
              if (p.kind === 'light_orb') {
                // Splash heal nearest wounded ally!
                const wounded = this.heroes
                  .filter((a) => a.status === 'alive' && !a.disconnected && a.hp < a.maxHp)
                  .sort((a, b2) => a.hp / a.maxHp - b2.hp / b2.maxHp)[0];
                if (wounded) this.healHero(wounded, 7, owner);
              }
              if (p.pierce > 0) p.pierce--;
              else {
                consumed = true;
                break;
              }
            }
          }
          if (!consumed) {
            for (const m of [...this.minions]) {
              const key = `m-${m.id}`;
              if (p.hitIds.has(key)) continue;
              if (Math.hypot(m.x - p.x, m.y - p.y) <= m.radius + p.radius) {
                p.hitIds.add(key);
                if (p.kind === 'prism_shard') m.slowTimer = 1.6;
                this.dealDamageToMinion(m, p.damage, owner, Boolean(p.isCrit));
                if (p.pierce > 0) p.pierce--;
                else {
                  consumed = true;
                  break;
                }
              }
            }
          }
          if (!consumed && this.friendlyFire && p.kind !== 'light_orb') {
            for (const ally of this.heroes) {
              if (ally.id === owner.id || ally.status !== 'alive' || ally.disconnected || p.hitIds.has(ally.id)) continue;
              if (Math.hypot(ally.x - p.x, ally.y - p.y) <= ally.radius + p.radius) {
                p.hitIds.add(ally.id);
                this.damageHero(ally, Math.round(p.damage * 0.25), p.x, p.y, owner.id);
                consumed = true;
                break;
              }
            }
          }
        }
      }

      if (!consumed) alive.push(p);
    }
    const merged = spawned.length > 0 ? [...alive, ...spawned] : alive;
    this.projs = merged.length > 220 ? merged.slice(merged.length - 220) : merged;
  }

  private updateFrostOrbiters(dt: number): void {
    for (const [k, v] of this.frostHitCooldowns) {
      if (v - dt <= 0) this.frostHitCooldowns.delete(k);
      else this.frostHitCooldowns.set(k, v - dt);
    }

    for (const h of this.heroes) {
      const stacks = h.relics.frost_blades ?? 0;
      if (stacks <= 0 || h.status !== 'alive' || h.disconnected) continue;
      const bladeCount = stacks * 2;
      const orbitR = 58 + Math.min(24, stacks * 6);
      const speed = 3.2;

      for (let i = 0; i < bladeCount; i++) {
        const a = this.simTime * speed + (i * Math.PI * 2) / bladeCount;
        const bx = h.x + Math.cos(a) * orbitR;
        const by = h.y + Math.sin(a) * orbitR;

        for (const b of this.bosses) {
          if (!b.alive) continue;
          const ck = `${h.id}-${b.id}`;
          if (this.frostHitCooldowns.has(ck)) continue;
          if (Math.hypot(b.x - bx, b.y - by) < b.radius + 14) {
            this.frostHitCooldowns.set(ck, 0.38);
            this.dealDamageToBoss(b, 18 * stacks, h, false);
          }
        }
        for (const m of [...this.minions]) {
          const ck = `${h.id}-m${m.id}`;
          if (this.frostHitCooldowns.has(ck)) continue;
          if (Math.hypot(m.x - bx, m.y - by) < m.radius + 14) {
            this.frostHitCooldowns.set(ck, 0.32);
            m.slowTimer = 1.8;
            this.dealDamageToMinion(m, 22 * stacks, h, false);
          }
        }
      }
    }
  }

  private emitTxt(x: number, y: number, v: string, k: FloatingTextKind, c: string): void {
    if (this.fxQueue.length < 48) {
      this.fxQueue.push({ t: 'txt', x: r1(x), y: r1(y), v, k, c });
    }
  }

  private emitSfx(k: SfxKey): void {
    if (this.fxQueue.length < 56) {
      this.fxQueue.push({ t: 'sfx', k });
    }
  }

  private emitShake(n: number): void {
    this.fxQueue.push({ t: 'shake', n });
  }

  buildSnapshot(drainFx = true): HostSnapshotPacket {
    this.seq++;
    const def = BOSS_LIST[this.bossIdx];
    const fx = drainFx ? this.fxQueue.splice(0, 60) : [];

    return {
      tag: 'lf08',
      type: 'snap',
      epoch: this.epoch,
      seq: this.seq,
      phase: this.phase,
      bossIdx: this.bossIdx,
      ascension: this.ascension,
      mode: this.mode,
      diff: this.difficulty,
      revivesLeft: this.revivesLeft,
      maxRevives: this.maxRevives,
      ff: this.friendlyFire ? 1 : 0,
      timer: r1(this.raidTimer),
      phaseTimer: r1(Math.max(0, this.phaseTimer)),
      arenaTint: def.floorTint,
      bossName: def.name,
      bossTitle: def.title,
      heroes: this.heroes.map<HeroSnap>((h) => {
        const hDef = HERO_CLASSES[h.classId];
        const chrono = Math.pow(0.85, h.relics.chrono_sigil ?? 0);
        const dashMaxCd = hDef.dashCd * chrono * Math.pow(0.88, h.relics.double_dash ?? 0);
        return {
          id: h.id,
          nm: h.name,
          ac: h.avatarColor,
          bt: h.isBot ? 1 : 0,
          hs: h.isHost ? 1 : 0,
          cl: h.classId,
          lc: h.lockedClass ? 1 : 0,
          x: r1(h.x),
          y: r1(h.y),
          a: r2(h.angle),
          hp: Math.round(h.hp),
          mhp: h.maxHp,
          sh: Math.round(h.shield),
          en: Math.round(h.energy),
          ul: Math.round(h.ultCharge),
          st: h.status === 'alive' ? 0 : h.status === 'downed' ? 1 : 2,
          rv: r2(h.reviveProgress),
          if: h.iFrames > 0 ? 1 : 0,
          bl: h.blocking ? 1 : 0,
          sw: r2(h.swingAnim),
          sa: r2(h.swingAngle),
          hf: r2(h.hitFlash),
          sl: h.slowTimer > 0 ? 1 : 0,
          pcd: r2(h.primaryCd),
          pmcd: r2(hDef.primaryCd * chrono),
          scd: r2(h.secondaryCd),
          smcd: r2(hDef.secondaryCd * chrono),
          dcd: r2(h.dashCharges < h.dashMaxCharges ? Math.max(0, dashMaxCd - h.dashRechargeTimer) : 0),
          dmcd: r2(dashMaxCd),
          dc: h.dashCharges,
          dmc: h.dashMaxCharges,
          rl: (Object.entries(h.relics) as [RelicId, number][]).filter(([, v]) => v > 0),
          do: h.draftOptions,
          dp: h.draftPicked ? 1 : 0,
          dmg: h.damageDealt,
          hel: h.healingDone,
          rvs: h.revivesDone,
          dth: h.deaths
        };
      }),
      bosses: this.bosses.map((b) => ({
        id: b.id,
        bt: b.bossType,
        nm: b.name,
        x: r1(b.x),
        y: r1(b.y),
        a: r2(b.angle),
        r: b.radius,
        hp: Math.round(b.hp),
        mhp: b.maxHp,
        ph: b.phase,
        en: b.enraged ? 1 : 0,
        cl: b.color,
        ac: b.accent,
        hf: r2(b.hitFlash),
        si: b.subIndex,
        al: b.alive ? 1 : 0,
        da: b.dashActive ? 1 : 0,
        pf: r2(b.phaseFlash),
        ha: b.headAngles.map(r2)
      })),
      minions: this.minions.map((m) => ({
        id: m.id,
        kd: m.kind,
        x: r1(m.x),
        y: r1(m.y),
        hp: Math.round(m.hp),
        mhp: m.maxHp,
        r: m.radius,
        hf: r2(m.hitFlash),
        cl: m.color
      })),
      projs: this.projs.map((p) => ({
        id: p.id,
        k: p.kind,
        e: p.isEnemy ? 1 : 0,
        x: r1(p.x),
        y: r1(p.y),
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        r: r1(p.radius),
        cl: p.color
      })),
      teles: this.teles.map((t) => ({
        id: t.id,
        sh: t.shape,
        x: r1(t.x),
        y: r1(t.y),
        x2: t.x2 !== undefined ? r1(t.x2) : undefined,
        y2: t.y2 !== undefined ? r1(t.y2) : undefined,
        r: r1(t.radius),
        ir: t.innerRadius !== undefined ? r1(t.innerRadius) : undefined,
        w: t.width !== undefined ? r1(t.width) : undefined,
        a: t.angle !== undefined ? r2(t.angle) : undefined,
        arc: t.arc !== undefined ? r2(t.arc) : undefined,
        dl: r2(t.delay),
        du: r2(t.duration),
        el: r2(t.elapsed),
        cl: t.color,
        tr: t.triggered ? 1 : 0
      })),
      zones: this.zones.map((z) => ({
        id: z.id,
        k: z.kind,
        x: r1(z.x),
        y: r1(z.y),
        r: r1(z.radius),
        lf: r2(z.life),
        ml: r2(z.maxLife),
        cl: z.color
      })),
      fx
    };
  }
}

export { RELIC_DEFS };
