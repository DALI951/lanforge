import { clearBotMemories, computeBotInput } from './ai';
import { ARENAS, getArenaByIndex } from './maps';
import {
  ARENA_H,
  ARENA_W,
  BLAST_BOTTOM,
  BLAST_LEFT,
  BLAST_RIGHT,
  BLAST_TOP,
  PLAYER_PALETTE,
  type BrawlerMode,
  type CompactCrate,
  type CompactFighter,
  type CompactLaser,
  type CompactPlatform,
  type CompactProjectile,
  type CrateState,
  type FighterState,
  type GravityPreset,
  type LaserRuntime,
  type MatchSummaryRow,
  type PlatformRuntime,
  type PlayerInput,
  type ProjectileState,
  type SimEvent,
  type SnapshotPacket,
  type WeaponId,
  type WorldState
} from './types';
import { WEAPON_DEFS, pickRandomWeapon, pickRouletteWeapon } from './weapons';

import type { LobbyPlayer } from '@shared/types';

export const FIXED_DT = 1 / 60;
const BASE_GRAVITY = 1520;
const FIGHTER_W = 24;
const FIGHTER_H = 44;
const MAX_FALL_SPEED = 1180;
const BEST_WAVE_KEY = 'lanforge_brawler_best_wave_v1';
const humanElimTimers = new WeakMap<WorldState, number>();

const BOT_NAMES = [
  'Volt', 'Scrap', 'Mochi', 'Kestrel', 'Zesty', 'Bumper', 'Fizz', 'Rivet', 'Nova'
];

function getGravityValue(preset: GravityPreset): number {
  if (preset === 'Moon') return BASE_GRAVITY * 0.54;
  if (preset === 'Heavy') return BASE_GRAVITY * 1.46;
  return BASE_GRAVITY;
}

function loadBestWave(): number {
  try {
    const raw = localStorage.getItem(BEST_WAVE_KEY);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
  } catch {
    return 1;
  }
}

function saveBestWave(wave: number): void {
  try {
    const cur = loadBestWave();
    if (wave > cur) localStorage.setItem(BEST_WAVE_KEY, String(wave));
  } catch {
    // Ignore storage quota errors
  }
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function distPointToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function rayVsPlatforms(
  x1: number,
  y1: number,
  dx: number,
  dy: number,
  maxDist: number,
  platforms: PlatformRuntime[]
): { x: number; y: number; dist: number; platform: PlatformRuntime | null } {
  const step = 12;
  const steps = Math.ceil(maxDist / step);
  for (let i = 1; i <= steps; i++) {
    const d = Math.min(maxDist, i * step);
    const px = x1 + dx * d;
    const py = y1 + dy * d;
    for (const pl of platforms) {
      if (pl.destroyed) continue;
      if (px >= pl.x && px <= pl.x + pl.w && py >= pl.y && py <= pl.y + pl.h) {
        return { x: px, y: py, dist: d, platform: pl };
      }
    }
  }
  return { x: x1 + dx * maxDist, y: y1 + dy * maxDist, dist: maxDist, platform: null };
}

function makePlatformsForArena(arenaIndex: number): PlatformRuntime[] {
  const arena = getArenaByIndex(arenaIndex);
  return arena.platforms.map((def) => ({
    id: def.id,
    x: def.x,
    y: def.y,
    w: def.w,
    h: def.h,
    baseX: def.x,
    baseY: def.y,
    vx: 0,
    vy: 0,
    kind: def.kind,
    hp: def.maxHp,
    maxHp: def.maxHp,
    destroyed: false,
    crumbleTimer: 0,
    shake: 0,
    angle: 0,
    conveyorSpeed: def.conveyorSpeed ?? 0,
    bounceVy: def.bounceVy ?? -940,
    bounceVx: def.bounceVx ?? 0
  }));
}

function makeLasersForArena(arenaIndex: number): LaserRuntime[] {
  const arena = getArenaByIndex(arenaIndex);
  return arena.lasers.map((def) => ({
    id: def.id,
    orientation: def.orientation,
    pos: def.pos,
    min: def.min,
    max: def.max,
    state: 'idle',
    progress: 0
  }));
}

function createFighter(
  id: string,
  name: string,
  color: string,
  accent: string,
  team: 'A' | 'B' | 'FFA',
  isBot: boolean,
  spawn: [number, number],
  opts?: { isBoss?: boolean; lives?: number; weapon?: WeaponId }
): FighterState {
  const isBoss = Boolean(opts?.isBoss);
  const scale = isBoss ? 1.32 : 1;
  const w = Math.round(FIGHTER_W * scale);
  const h = Math.round(FIGHTER_H * scale);
  const weapon = opts?.weapon ?? 'unarmed';
  const def = WEAPON_DEFS[weapon];
  return {
    id,
    name: name.slice(0, 12),
    color,
    accent,
    team,
    isBot,
    isBoss,
    scale,
    x: spawn[0] - w * 0.5,
    y: spawn[1] - h,
    vx: 0,
    vy: 0,
    w,
    h,
    facing: spawn[0] > ARENA_W * 0.5 ? -1 : 1,
    aimAngle: spawn[0] > ARENA_W * 0.5 ? Math.PI : 0,
    hp: isBoss ? 190 : 100,
    maxHp: isBoss ? 190 : 100,
    alive: true,
    grounded: false,
    wallSlide: 0,
    jumpsLeft: 2,
    crouching: false,
    dropThroughTimer: 0,
    rollTimer: 0,
    rollCooldown: 0,
    rollDir: 1,
    weapon,
    ammo: def.ammo,
    attackCooldown: 0,
    attackAnim: 0,
    attackAnimDuration: 0.2,
    stunTimer: 0,
    frozenTimer: 0,
    invulnTimer: 1.0,
    hitFlashTimer: 0,
    jetpackFuel: 1,
    jetpackActive: false,
    grappleActive: false,
    grappleCooldown: 0,
    grappleX: 0,
    grappleY: 0,
    grappleTargetId: null,
    grappleLen: 120,
    runPhase: 0,
    ragdollSpin: 0,
    spinAngle: 0,
    lastHitBy: null,
    lastHitAt: 0,
    respawnTimer: 0,
    lives: opts?.lives ?? 1,
    wins: 0,
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    crownScore: 0,
    onCrown: false,
    trail: []
  };
}

export function createInitialWorld(
  lobbyPlayers: LobbyPlayer[],
  modeRaw: string,
  settings: Record<string, string | number | boolean>,
  startArenaIndex = 0
): WorldState {
  clearBotMemories();

  const validModes: BrawlerMode[] = [
    'Last Standing',
    'King of the Sky',
    'Weapon Roulette',
    'Solo Tower'
  ];
  const mode: BrawlerMode = validModes.includes(modeRaw as BrawlerMode)
    ? (modeRaw as BrawlerMode)
    : 'Last Standing';

  const gravRaw = String(settings.gravity ?? 'Standard');
  const gravityPreset: GravityPreset =
    gravRaw === 'Moon' || gravRaw === 'Heavy' ? gravRaw : 'Standard';
  const destructible = settings.destructible !== false;
  const maxRounds = Math.max(3, Math.min(15, Number(settings.rounds ?? 7) || 7));

  const arenaIndex = startArenaIndex % ARENAS.length;
  const arena = getArenaByIndex(arenaIndex);

  const fighters: FighterState[] = [];
  const basePlayers = lobbyPlayers.slice(0, 10);

  if (mode === 'Solo Tower') {
    const humans = basePlayers.filter((p) => !p.isBot);
    const activeHumans = humans.length > 0 ? humans : basePlayers.slice(0, 1);
    activeHumans.forEach((p, i) => {
      const [col, acc] = PLAYER_PALETTE[i % PLAYER_PALETTE.length];
      fighters.push(
        createFighter(
          p.id,
          p.name,
          p.avatarColor || col,
          acc,
          'A',
          false,
          arena.spawns[i % arena.spawns.length],
          { lives: 3, weapon: 'shotgun' }
        )
      );
    });
    spawnTowerWaveBots(fighters, arenaIndex, 1, 1);
  } else {
    // Copy lobby players, and auto-fill 4 agile AI bots if solo so match is immediately thrilling!
    const roster = [...basePlayers];
    if (roster.length === 1) {
      for (let b = 0; b < 4; b++) {
        roster.push({
          id: `auto-bot-${b + 1}`,
          name: BOT_NAMES[b % BOT_NAMES.length],
          avatarColor: PLAYER_PALETTE[(b + 1) % PLAYER_PALETTE.length][0],
          avatarBadge: 'AI',
          isHost: false,
          isBot: true,
          ready: true,
          team: 'FFA',
          pingMs: 0,
          appVersion: '1.0.0',
          connectedAt: Date.now()
        });
      }
    }

    const startWeapon: WeaponId = mode === 'Weapon Roulette' ? pickRouletteWeapon() : 'unarmed';
    roster.slice(0, 10).forEach((p, i) => {
      const [col, acc] = PLAYER_PALETTE[i % PLAYER_PALETTE.length];
      fighters.push(
        createFighter(
          p.id,
          p.name,
          p.avatarColor || col,
          acc,
          p.team || 'FFA',
          p.isBot,
          arena.spawns[i % arena.spawns.length],
          { lives: mode === 'King of the Sky' ? 99 : 1, weapon: startWeapon }
        )
      );
    });
  }

  const world: WorldState = {
    mode,
    gravityPreset,
    gravityValue: getGravityValue(gravityPreset),
    destructible,
    maxRounds,
    roundNumber: 1,
    waveNumber: 1,
    phase: 'countdown',
    phaseTimer: 1.9,
    roundTime: 0,
    roundLimit: mode === 'King of the Sky' ? 90 : mode === 'Solo Tower' ? 120 : 45,
    suddenDeath: false,
    suddenDeathTimer: 0,
    rouletteTimer: 12,
    rouletteWeapon: fighters[0]?.weapon ?? 'shotgun',
    arenaIndex,
    arena,
    platforms: makePlatformsForArena(arenaIndex),
    lasers: makeLasersForArena(arenaIndex),
    fighters,
    projectiles: [],
    crates: [],
    crown: {
      active: mode === 'King of the Sky',
      x: arena.crownSpots[0]?.[0] ?? ARENA_W * 0.5,
      y: arena.crownSpots[0]?.[1] ?? 260,
      r: 58,
      holderId: null,
      shiftTimer: 14
    },
    crateSpawnTimer: mode === 'Weapon Roulette' ? 999 : 2.2,
    hitStopTimer: 0,
    winnerId: null,
    winnerName: null,
    winnerColor: null,
    tick: 0,
    nextEntityId: 1,
    pendingEvents: [],
    standings: [],
    bestWave: loadBestWave(),
    debris: [],
    beams: [],
    rings: [],
    sparks: [],
    callouts: [],
    slashes: [],
    shakeMag: 0,
    flashAlpha: 0,
    flashColor: '#FFFFFF'
  };

  // Seed initial crates so round starts electric
  if (mode !== 'Weapon Roulette') {
    spawnCrate(world, 2);
  }
  humanElimTimers.set(world, 0);
  emit(world, { kind: 'sfx', sfx: 'roundStart', gain: 0.9 });
  return world;
}

function spawnTowerWaveBots(
  fighters: FighterState[],
  arenaIndex: number,
  wave: number,
  startId: number
): void {
  const arena = getArenaByIndex(arenaIndex);
  const count = Math.min(8, 2 + Math.floor((wave - 1) * 0.8));
  const bossWave = wave >= 3 && wave % 2 === 1;
  for (let i = 0; i < count; i++) {
    const isBoss = bossWave && i === 0;
    const spawnIdx = (i + 3) % arena.spawns.length;
    const pal = isBoss
      ? ['#FACC15', '#FEF08A']
      : PLAYER_PALETTE[(i + wave) % PLAYER_PALETTE.length];
    const startWep: WeaponId = isBoss
      ? (['hammer', 'rocket', 'minigun'][wave % 3] as WeaponId)
      : wave >= 2 && i % 2 === 0
        ? pickRandomWeapon()
        : 'unarmed';
    fighters.push(
      createFighter(
        `tower-bot-${wave}-${startId + i}`,
        isBoss ? `BOSS W${wave}` : `${BOT_NAMES[(i + wave) % BOT_NAMES.length]}`,
        pal[0],
        pal[1],
        'B',
        true,
        arena.spawns[spawnIdx],
        { isBoss, lives: 1, weapon: startWep }
      )
    );
  }
}

export function emit(world: WorldState, ev: SimEvent): void {
  world.pendingEvents.push(ev);
  applyEventLocally(world, ev);
}

/** Applies visual FX events onto world's local FX arrays (used on BOTH Host and Clients!) */
export function applyEventLocally(world: WorldState, ev: SimEvent): void {
  switch (ev.kind) {
    case 'shake':
      world.shakeMag = Math.max(world.shakeMag, ev.amount ?? 6);
      break;
    case 'ring':
      if (world.rings.length >= 30) world.rings.shift();
      world.rings.push({
        x: ev.x ?? 0,
        y: ev.y ?? 0,
        r: Math.max(4, (ev.r ?? 40) * 0.2),
        maxR: ev.r ?? 40,
        color: ev.color ?? '#FACC15',
        lineWidth: ev.width ?? 4,
        life: 0.28,
        maxLife: 0.28
      });
      break;
    case 'beam':
      if (world.beams.length >= 16) world.beams.shift();
      world.beams.push({
        x1: ev.x ?? 0,
        y1: ev.y ?? 0,
        x2: ev.x2 ?? 0,
        y2: ev.y2 ?? 0,
        color: ev.color ?? '#38BDF8',
        width: ev.width ?? 8,
        life: 0.24,
        maxLife: 0.24
      });
      break;
    case 'slash':
      if (world.slashes.length >= 16) world.slashes.shift();
      world.slashes.push({
        x: ev.x ?? 0,
        y: ev.y ?? 0,
        angle: ev.angle ?? 0,
        arc: ev.arc ?? 1.8,
        radius: ev.r ?? 72,
        color: ev.color ?? '#F43F5E',
        life: 0.16,
        maxLife: 0.16
      });
      break;
    case 'callout':
      if (world.callouts.length >= 14) world.callouts.shift();
      world.callouts.push({
        x: ev.x ?? ARENA_W * 0.5,
        y: ev.y ?? 200,
        vy: -78,
        text: ev.text ?? 'SMASH!',
        color: ev.color ?? '#FACC15',
        life: 0.85,
        maxLife: 0.85,
        scale: ev.scale ?? 1
      });
      break;
    case 'hit': {
      const n = Math.min(ev.count ?? 10, Math.max(0, 220 - world.sparks.length));
      const hx = ev.x ?? 0;
      const hy = ev.y ?? 0;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 120 + Math.random() * 440;
        world.sparks.push({
          x: hx,
          y: hy,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 60,
          size: 2.5 + Math.random() * 4,
          color: i % 2 === 0 ? (ev.color ?? '#FEF08A') : '#FFFFFF',
          life: 0.22 + Math.random() * 0.22,
          maxLife: 0.44,
          gravity: 520
        });
      }
      if (world.rings.length >= 30) world.rings.shift();
      world.rings.push({
        x: hx,
        y: hy,
        r: 6,
        maxR: Math.max(26, ev.r ?? 44),
        color: ev.color ?? '#FFFFFF',
        lineWidth: 3.5,
        life: 0.2,
        maxLife: 0.2
      });
      break;
    }
    case 'explosion': {
      const ex = ev.x ?? 0;
      const ey = ev.y ?? 0;
      const er = ev.r ?? 120;
      world.shakeMag = Math.max(world.shakeMag, Math.min(22, er * 0.14));
      world.flashAlpha = Math.max(world.flashAlpha, 0.22);
      world.flashColor = ev.color ?? '#FB923C';
      if (world.rings.length >= 29) world.rings.splice(0, 2);
      world.rings.push({
        x: ex,
        y: ey,
        r: 12,
        maxR: er * 1.15,
        color: ev.color ?? '#FACC15',
        lineWidth: 8,
        life: 0.34,
        maxLife: 0.34
      });
      world.rings.push({
        x: ex,
        y: ey,
        r: 6,
        maxR: er * 0.72,
        color: '#FFFFFF',
        lineWidth: 4,
        life: 0.22,
        maxLife: 0.22
      });
      const count = Math.min(ev.count ?? 28, Math.max(0, 220 - world.sparks.length));
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * er * 4.5;
        world.sparks.push({
          x: ex,
          y: ey,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 90,
          size: 4 + Math.random() * 6,
          color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? (ev.color ?? '#FB923C') : '#FACC15',
          life: 0.3 + Math.random() * 0.45,
          maxLife: 0.75,
          gravity: 440
        });
      }
      break;
    }
    case 'shatter': {
      const sx = ev.x ?? 0;
      const sy = ev.y ?? 0;
      const sw = ev.width ?? 120;
      const count = Math.min(ev.count ?? 12, Math.max(0, 90 - world.debris.length));
      for (let i = 0; i < count; i++) {
        world.debris.push({
          x: sx + (Math.random() - 0.5) * sw,
          y: sy + (Math.random() - 0.5) * 14,
          vx: (Math.random() - 0.5) * 420,
          vy: -120 - Math.random() * 340,
          w: 10 + Math.random() * 18,
          h: 6 + Math.random() * 10,
          angle: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 14,
          color: ev.color ?? '#B45309',
          life: 0.8 + Math.random() * 0.7,
          maxLife: 1.5
        });
      }
      break;
    }
    case 'ko':
    case 'ringout': {
      const kx = Math.max(24, Math.min(ARENA_W - 24, ev.x ?? ARENA_W * 0.5));
      const ky = Math.max(24, Math.min(ARENA_H - 24, ev.y ?? ARENA_H * 0.5));
      const col = ev.color ?? '#F43F5E';
      world.shakeMag = Math.max(world.shakeMag, 16);
      world.flashAlpha = Math.max(world.flashAlpha, 0.25);
      world.flashColor = col;
      // Dramatic blast beam shooting inward from blast zone edge
      const side = ev.side ?? 'bottom';
      const bx2 = side === 'left' ? kx + 280 : side === 'right' ? kx - 280 : kx;
      const by2 = side === 'top' ? ky + 280 : side === 'bottom' ? ky - 280 : ky;
      world.beams.push({
        x1: kx,
        y1: ky,
        x2: bx2,
        y2: by2,
        color: col,
        width: 48,
        life: 0.36,
        maxLife: 0.36
      });
      world.rings.push({
        x: kx,
        y: ky,
        r: 10,
        maxR: 130,
        color: col,
        lineWidth: 8,
        life: 0.38,
        maxLife: 0.38
      });
      const koSparks = Math.min(24, Math.max(0, 220 - world.sparks.length));
      for (let i = 0; i < koSparks; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 140 + Math.random() * 520;
        world.sparks.push({
          x: kx,
          y: ky,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 110,
          size: 4 + Math.random() * 6,
          color: i % 2 === 0 ? col : '#FFFFFF',
          life: 0.38 + Math.random() * 0.4,
          maxLife: 0.78,
          gravity: 340
        });
      }
      world.callouts.push({
        x: kx,
        y: Math.max(70, Math.min(ARENA_H - 90, ky)),
        vy: -56,
        text: ev.text ?? (ev.kind === 'ringout' ? 'RING-OUT!' : 'K.O.!'),
        color: col,
        life: 1.0,
        maxLife: 1.0,
        scale: 1.25
      });
      break;
    }
    case 'swap': {
      const aX = ev.x ?? 0;
      const aY = ev.y ?? 0;
      const bX = ev.x2 ?? 0;
      const bY = ev.y2 ?? 0;
      world.rings.push({ x: aX, y: aY, r: 8, maxR: 72, color: '#E879F9', lineWidth: 5, life: 0.3, maxLife: 0.3 });
      world.rings.push({ x: bX, y: bY, r: 8, maxR: 72, color: '#38BDF8', lineWidth: 5, life: 0.3, maxLife: 0.3 });
      world.beams.push({ x1: aX, y1: aY, x2: bX, y2: bY, color: '#E879F9', width: 5, life: 0.25, maxLife: 0.25 });
      break;
    }
    case 'roulette': {
      world.flashAlpha = Math.max(world.flashAlpha, 0.2);
      world.flashColor = '#FACC15';
      world.callouts.push({
        x: ARENA_W * 0.5,
        y: 170,
        vy: -26,
        text: ev.text ?? 'ROULETTE SWAP!',
        color: '#FACC15',
        life: 1.25,
        maxLife: 1.25,
        scale: 1.35
      });
      break;
    }
  }
}

export function stepLocalVisuals(world: WorldState, dt: number): void {
  world.shakeMag = Math.max(0, world.shakeMag - dt * 44);
  world.flashAlpha = Math.max(0, world.flashAlpha - dt * 1.1);

  for (let i = world.debris.length - 1; i >= 0; i--) {
    const d = world.debris[i];
    d.life -= dt;
    if (d.life <= 0) { world.debris.splice(i, 1); continue; }
    d.vy += 1200 * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.angle += d.spin * dt;
  }
  for (let i = world.beams.length - 1; i >= 0; i--) {
    world.beams[i].life -= dt;
    if (world.beams[i].life <= 0) world.beams.splice(i, 1);
  }
  for (let i = world.rings.length - 1; i >= 0; i--) {
    const r = world.rings[i];
    r.life -= dt;
    if (r.life <= 0) { world.rings.splice(i, 1); continue; }
    const p = 1 - r.life / r.maxLife;
    r.r = r.maxR * (0.2 + 0.8 * (1 - Math.pow(1 - p, 3)));
  }
  for (let i = world.sparks.length - 1; i >= 0; i--) {
    const s = world.sparks[i];
    s.life -= dt;
    if (s.life <= 0) { world.sparks.splice(i, 1); continue; }
    s.vy += s.gravity * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vx *= 0.97;
  }
  for (let i = world.callouts.length - 1; i >= 0; i--) {
    const c = world.callouts[i];
    c.life -= dt;
    if (c.life <= 0) { world.callouts.splice(i, 1); continue; }
    c.y += c.vy * dt;
    c.vy *= 0.94;
  }
  for (let i = world.slashes.length - 1; i >= 0; i--) {
    world.slashes[i].life -= dt;
    if (world.slashes[i].life <= 0) world.slashes.splice(i, 1);
  }
}

function spawnCrate(world: WorldState, count = 1): void {
  const maxCrates = world.mode === 'King of the Sky' ? 4 : 5;
  for (let i = 0; i < count; i++) {
    if (world.crates.length >= maxCrates) return;
    const x = 180 + Math.random() * (ARENA_W - 360);
    world.crates.push({
      id: world.nextEntityId++,
      x,
      y: -30 - i * 40,
      vx: (Math.random() - 0.5) * 40,
      vy: 60,
      w: 30,
      h: 30,
      weaponId: pickRandomWeapon(),
      parachuting: true,
      grounded: false,
      life: 24,
      bobPhase: Math.random() * Math.PI * 2
    });
  }
}

function updateStandings(world: WorldState): void {
  const rows: MatchSummaryRow[] = world.fighters
    .filter((f) => !(world.mode === 'Solo Tower' && f.isBot))
    .map((f) => ({
      id: f.id,
      name: f.name,
      color: f.color,
      isBot: f.isBot,
      wins: f.wins,
      kills: f.kills,
      deaths: f.deaths,
      damageDealt: Math.round(f.damageDealt),
      crownScore: Math.round(f.crownScore)
    }));
  rows.sort((a, b) => {
    if (world.mode === 'King of the Sky' && b.crownScore !== a.crownScore) return b.crownScore - a.crownScore;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.kills !== a.kills) return b.kills - a.kills;
    return b.damageDealt - a.damageDealt;
  });
  world.standings = rows;
}

export function startNextRound(world: WorldState, forceArenaIndex?: number): void {
  clearBotMemories();
  const nextIdx =
    forceArenaIndex !== undefined ? forceArenaIndex % ARENAS.length : (world.arenaIndex + 1) % ARENAS.length;
  world.arenaIndex = nextIdx;
  world.arena = getArenaByIndex(nextIdx);
  world.platforms = makePlatformsForArena(nextIdx);
  world.lasers = makeLasersForArena(nextIdx);
  world.projectiles = [];
  world.crates = [];
  world.debris = [];
  world.beams = [];
  world.rings = [];
  world.sparks = [];
  world.callouts = [];
  world.slashes = [];
  world.roundTime = 0;
  world.suddenDeath = false;
  world.suddenDeathTimer = 0;
  world.hitStopTimer = 0;
  world.winnerId = null;
  world.winnerName = null;
  world.winnerColor = null;
  world.phase = 'countdown';
  world.phaseTimer = 1.85;
  world.crateSpawnTimer = world.mode === 'Weapon Roulette' ? 999 : 2.0;

  if (world.mode === 'Solo Tower') {
    // Keep human fighters and rebuild wave bots
    world.fighters = world.fighters.filter((f) => !f.isBot);
    world.fighters.forEach((f, i) => {
      const sp = world.arena.spawns[i % world.arena.spawns.length];
      resetFighterForRound(f, sp, f.weapon === 'unarmed' ? 'shotgun' : f.weapon, false);
    });
    spawnTowerWaveBots(world.fighters, nextIdx, world.waveNumber, world.nextEntityId);
    world.nextEntityId += 16;
  } else {
    const rouletteWep = world.mode === 'Weapon Roulette' ? pickRouletteWeapon(world.rouletteWeapon) : 'unarmed';
    world.rouletteWeapon = rouletteWep;
    world.rouletteTimer = 12;
    world.fighters.forEach((f, i) => {
      const sp = world.arena.spawns[i % world.arena.spawns.length];
      resetFighterForRound(f, sp, rouletteWep, true);
      if (world.mode === 'King of the Sky') {
        f.lives = 99;
        f.crownScore = 0;
      }
    });
  }

  world.crown = {
    active: world.mode === 'King of the Sky',
    x: world.arena.crownSpots[0]?.[0] ?? ARENA_W * 0.5,
    y: world.arena.crownSpots[0]?.[1] ?? 260,
    r: 58,
    holderId: null,
    shiftTimer: 14
  };

  if (world.mode !== 'Weapon Roulette') {
    spawnCrate(world, 2);
  }
  humanElimTimers.set(world, 0);
  emit(world, { kind: 'sfx', sfx: 'roundStart', gain: 0.9 });
}

function resetFighterForRound(
  f: FighterState,
  spawn: [number, number],
  weapon: WeaponId,
  resetHp: boolean
): void {
  const def = WEAPON_DEFS[weapon];
  f.x = spawn[0] - f.w * 0.5;
  f.y = spawn[1] - f.h;
  f.vx = 0;
  f.vy = 0;
  f.facing = spawn[0] > ARENA_W * 0.5 ? -1 : 1;
  f.aimAngle = f.facing === 1 ? 0 : Math.PI;
  if (resetHp || !f.alive) {
    f.hp = f.maxHp;
  } else {
    f.hp = Math.min(f.maxHp, f.hp + 35);
  }
  f.alive = true;
  f.grounded = false;
  f.wallSlide = 0;
  f.jumpsLeft = 2;
  f.crouching = false;
  f.dropThroughTimer = 0;
  f.rollTimer = 0;
  f.rollCooldown = 0;
  f.weapon = weapon;
  f.ammo = def.ammo;
  f.attackCooldown = 0.25;
  f.attackAnim = 0;
  f.stunTimer = 0;
  f.frozenTimer = 0;
  f.invulnTimer = 1.1;
  f.hitFlashTimer = 0;
  f.jetpackFuel = 1;
  f.jetpackActive = false;
  f.grappleActive = false;
  f.grappleCooldown = 0;
  f.grappleTargetId = null;
  f.spinAngle = 0;
  f.ragdollSpin = 0;
  f.respawnTimer = 0;
  f.onCrown = false;
  f.trail = [];
  if (resetHp) f.lives = 1;
}

export function rematchWorld(world: WorldState): void {
  world.roundNumber = 1;
  world.waveNumber = 1;
  world.fighters = world.fighters.filter((f) => !(world.mode === 'Solo Tower' && f.isBot));
  for (const f of world.fighters) {
    f.wins = 0;
    f.kills = 0;
    f.deaths = 0;
    f.damageDealt = 0;
    f.crownScore = 0;
    f.lives = world.mode === 'Solo Tower' ? 3 : world.mode === 'King of the Sky' ? 99 : 1;
    f.weapon = 'unarmed';
    f.hp = f.maxHp;
    f.alive = true;
  }
  startNextRound(world, (world.arenaIndex + 1) % ARENAS.length);
}

function getFighterCenter(f: FighterState): [number, number] {
  return [f.x + f.w * 0.5, f.y + f.h * 0.5];
}

function damagePlatform(world: WorldState, pl: PlatformRuntime, amount: number): void {
  if (!world.destructible || pl.maxHp <= 0 || pl.destroyed) return;
  pl.hp -= amount;
  pl.shake = Math.max(pl.shake, 0.28);
  if (pl.hp <= 0) {
    pl.destroyed = true;
    emit(world, {
      kind: 'shatter',
      x: pl.x + pl.w * 0.5,
      y: pl.y + pl.h * 0.5,
      width: pl.w,
      color: pl.kind === 'ice' ? '#67E8F9' : pl.kind === 'crumble' ? '#D97706' : '#B45309',
      count: 14
    });
    emit(world, { kind: 'sfx', sfx: 'shatter', gain: 0.75 });
  }
}

function applyDamage(
  world: WorldState,
  target: FighterState,
  attackerId: string | null,
  dmg: number,
  kbX: number,
  kbY: number,
  opts?: { hitStop?: number; callout?: string; color?: string; stun?: number; bypassInvuln?: boolean }
): void {
  if (!target.alive) return;
  if (target.invulnTimer > 0 && !opts?.bypassInvuln) return;

  // Shattering a frozen fighter gives bonus crisp knockback!
  let mult = 1;
  if (target.frozenTimer > 0 && dmg >= 14) {
    mult = 1.45;
    target.frozenTimer = 0;
    emit(world, {
      kind: 'shatter',
      x: target.x + target.w * 0.5,
      y: target.y + target.h * 0.5,
      width: 36,
      color: '#67E8F9',
      count: 10
    });
    emit(world, { kind: 'sfx', sfx: 'shatter', gain: 0.85 });
  }

  target.hp -= dmg;
  target.hitFlashTimer = 0.14;
  target.lastHitBy = attackerId && attackerId !== target.id ? attackerId : target.lastHitBy;
  target.lastHitAt = world.roundTime;

  const attacker = attackerId ? world.fighters.find((f) => f.id === attackerId) : null;
  if (attacker && attacker.id !== target.id) {
    attacker.damageDealt += dmg;
  }

  // Scale knockback upward as HP drops (Smash-like escalating hilarity)
  const missingRatio = Math.max(0, Math.min(1, 1 - target.hp / target.maxHp));
  const kbScale = (0.78 + missingRatio * 0.85) * mult / (target.isBoss ? 1.42 : 1);
  target.vx += kbX * kbScale;
  target.vy += kbY * kbScale;
  target.grounded = false;

  const kbSpeed = Math.hypot(kbX * kbScale, kbY * kbScale);
  if (kbSpeed > 340) {
    target.stunTimer = Math.max(target.stunTimer, opts?.stun ?? Math.min(0.65, kbSpeed / 1150));
    target.ragdollSpin = Math.sign(kbX || 1) * Math.min(20, kbSpeed / 58);
  }

  const [tx, ty] = getFighterCenter(target);
  emit(world, {
    kind: 'hit',
    x: tx,
    y: ty,
    r: Math.min(82, 26 + kbSpeed * 0.05),
    color: opts?.color ?? attacker?.color ?? '#FEF08A',
    count: kbSpeed > 650 ? 16 : 9
  });

  if (opts?.hitStop && opts.hitStop > 0) {
    world.hitStopTimer = Math.max(world.hitStopTimer, opts.hitStop);
  }
  if (opts?.callout || kbSpeed > 780) {
    emit(world, {
      kind: 'callout',
      x: tx,
      y: ty - 26,
      text: opts?.callout ?? (kbSpeed > 980 ? 'OBLITERATED!' : 'SMASH!'),
      color: opts?.color ?? '#FACC15',
      scale: kbSpeed > 980 ? 1.15 : 0.92
    });
    emit(world, { kind: 'shake', amount: Math.min(16, kbSpeed * 0.015) });
  }

  if (target.hp <= 0) {
    eliminateFighter(world, target, 'ko', 'bottom');
  }
}

function triggerExplosion(
  world: WorldState,
  x: number,
  y: number,
  radius: number,
  maxDmg: number,
  maxKb: number,
  ownerId: string | null,
  color = '#FB923C',
  platformDmg = 55
): void {
  emit(world, { kind: 'explosion', x, y, r: radius, color, count: 30 });
  emit(world, { kind: 'sfx', sfx: 'explosion', gain: 0.95 });

  // Damage & knockback fighters
  for (const f of world.fighters) {
    if (!f.alive) continue;
    const [cx, cy] = getFighterCenter(f);
    const dx = cx - x;
    const dy = cy - y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) continue;
    const falloff = Math.max(0.28, 1 - dist / radius);
    const nx = dist > 2 ? dx / dist : Math.random() - 0.5;
    const ny = dist > 2 ? dy / dist : -1;
    // Slight self-damage reduction so rocket-jumps feel AWESOME
    const selfMult = f.id === ownerId ? 0.35 : 1;
    applyDamage(
      world,
      f,
      ownerId,
      maxDmg * falloff * selfMult,
      nx * maxKb * falloff,
      (ny - 0.35) * maxKb * falloff,
      {
        hitStop: f.id !== ownerId && falloff > 0.65 ? 0.036 : 0,
        callout: falloff > 0.78 && f.id !== ownerId ? 'KABOOM!' : undefined,
        color,
        bypassInvuln: false
      }
    );
  }

  // Crack & shatter nearby destructible platforms
  if (world.destructible) {
    for (const pl of world.platforms) {
      if (pl.destroyed || pl.maxHp <= 0) continue;
      const nx = Math.max(pl.x, Math.min(x, pl.x + pl.w));
      const ny = Math.max(pl.y, Math.min(y, pl.y + pl.h));
      if (Math.hypot(nx - x, ny - y) <= radius) {
        damagePlatform(world, pl, platformDmg);
      }
    }
  }

  // Chain-detonate nearby mines & bounce crates
  for (const c of world.crates) {
    const dx = c.x - x;
    const dy = c.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist < radius && dist > 1) {
      c.vx += (dx / dist) * 520;
      c.vy += (dy / dist) * 420 - 260;
      c.grounded = false;
      c.parachuting = false;
    }
  }
}

function eliminateFighter(
  world: WorldState,
  target: FighterState,
  kind: 'ko' | 'ringout',
  side: 'left' | 'right' | 'bottom' | 'top'
): void {
  if (!target.alive) return;
  target.alive = false;
  target.deaths += 1;
  target.grappleActive = false;
  target.jetpackActive = false;
  target.lives = Math.max(0, target.lives - 1);

  if (world.crown.holderId === target.id) {
    world.crown.holderId = null;
  }

  // Credit kill to recent attacker (within 6.5s)
  if (target.lastHitBy && world.roundTime - target.lastHitAt <= 6.5) {
    const killer = world.fighters.find((f) => f.id === target.lastHitBy);
    if (killer && killer.id !== target.id) {
      killer.kills += 1;
    }
  }

  const [cx, cy] = getFighterCenter(target);
  const label = kind === 'ringout' ? 'RING-OUT!' : target.isBoss ? 'BOSS DOWN!' : 'K.O.!';
  emit(world, { kind, x: cx, y: cy, color: target.color, text: label, side });
  emit(world, { kind: 'sfx', sfx: kind === 'ringout' ? 'ringout' : 'ko', gain: 0.95 });

  // Respawn timer in King of the Sky or Solo Tower (when lives remain)
  if (world.mode === 'King of the Sky' || (world.mode === 'Solo Tower' && !target.isBot && target.lives > 0)) {
    target.respawnTimer = 2.0;
  }
}

function consumeAmmo(f: FighterState): void {
  if (f.ammo < 0) return;
  f.ammo -= 1;
  if (f.ammo <= 0) {
    f.weapon = 'unarmed';
    f.ammo = -1;
  }
}

function fireWeapon(
  world: WorldState,
  f: FighterState,
  input: PlayerInput,
  justPressed: boolean
): void {
  if (f.frozenTimer > 0) return;
  const def = WEAPON_DEFS[f.weapon];
  if (f.attackCooldown > 0 && f.weapon !== 'jetpack') return;

  const [cx, cy] = getFighterCenter(f);
  const ax = Math.cos(f.aimAngle);
  const ay = Math.sin(f.aimAngle);
  const muzzleX = cx + ax * (22 * f.scale);
  const muzzleY = cy - 4 + ay * (22 * f.scale);

  // Grapple toggles release when already active
  if (f.weapon === 'grapple') {
    if (!justPressed) return;
    if (f.grappleActive) {
      f.grappleActive = false;
      f.grappleTargetId = null;
      f.attackCooldown = 0.14;
      // Launch boost on release!
      f.vy = Math.min(f.vy, -320);
      return;
    }
    shootGrapple(world, f, ax, ay, 480);
    return;
  }

  // Jetpack operates continuously while held (either Left Click or W/Space in mid-air!)
  const jetHold = f.weapon === 'jetpack' && input.attack;
  if (f.weapon === 'jetpack') {
    if (jetHold && f.jetpackFuel > 0.02) {
      applyJetpackThrust(world, f);
    }
    return;
  }

  // Semi-auto vs full-auto
  const autoWeapons: WeaponId[] = ['minigun'];
  if (!justPressed && !autoWeapons.includes(f.weapon)) return;

  f.attackCooldown = def.cooldown;
  f.attackAnim = 1;
  f.attackAnimDuration = Math.min(0.28, def.cooldown * 0.85);

  // Recoil impulse opposite to aim direction
  if (def.recoil > 0) {
    f.vx -= ax * def.recoil;
    f.vy -= ay * def.recoil;
    if (ay > 0.35) f.grounded = false;
  }

  switch (f.weapon) {
    case 'unarmed': {
      emit(world, { kind: 'sfx', sfx: 'punch', gain: 0.85 });
      emit(world, { kind: 'slash', x: cx + ax * 18, y: cy - 4 + ay * 18, angle: f.aimAngle, arc: 1.5, r: 44 * f.scale, color: f.accent });
      f.vx += ax * 150;
      hitMeleeArc(world, f, 62 * f.scale, 1.35, def.damage, def.knockback, 0.024, 'POW!', f.accent, false);
      break;
    }

    case 'hammer': {
      emit(world, { kind: 'sfx', sfx: 'hammer', gain: 1.0 });
      emit(world, { kind: 'slash', x: cx + ax * 16, y: cy, angle: f.aimAngle, arc: 2.3, r: 92 * f.scale, color: '#FACC15' });
      hitMeleeArc(world, f, 108 * f.scale, 2.0, def.damage, def.knockback, 0.048, 'BONK!', '#FACC15', true);
      // Crater any destructible platform beneath the hammer impact!
      if (world.destructible) {
        const hitX = cx + ax * 64;
        const hitY = cy + ay * 54;
        for (const pl of world.platforms) {
          if (pl.destroyed || pl.maxHp <= 0) continue;
          const nx = Math.max(pl.x, Math.min(hitX, pl.x + pl.w));
          const ny = Math.max(pl.y, Math.min(hitY, pl.y + pl.h));
          if (Math.hypot(nx - hitX, ny - hitY) < 62) {
            damagePlatform(world, pl, 55);
          }
        }
      }
      consumeAmmo(f);
      break;
    }

    case 'katana': {
      emit(world, { kind: 'sfx', sfx: 'katana', gain: 0.95 });
      f.vx += ax * 460;
      f.vy += ay * 280;
      f.invulnTimer = Math.max(f.invulnTimer, 0.14);
      emit(world, { kind: 'slash', x: cx + ax * 28, y: cy + ay * 16, angle: f.aimAngle, arc: 2.1, r: 98 * f.scale, color: '#F43F5E' });
      hitMeleeArc(world, f, 114 * f.scale, 1.75, def.damage, def.knockback, 0.036, 'SLASH!', '#F43F5E', true);
      // Deflect rival projectiles inside slash arc!
      for (const pr of world.projectiles) {
        if (pr.ownerId === f.id) continue;
        if (Math.hypot(pr.x - (cx + ax * 48), pr.y - (cy + ay * 48)) < 85) {
          pr.ownerId = f.id;
          const spd = Math.max(680, Math.hypot(pr.vx, pr.vy) * 1.25);
          pr.vx = ax * spd;
          pr.vy = ay * spd;
          emit(world, { kind: 'callout', x: pr.x, y: pr.y - 18, text: 'PARRY!', color: '#FFFFFF', scale: 0.95 });
        }
      }
      consumeAmmo(f);
      break;
    }

    case 'shotgun': {
      emit(world, { kind: 'sfx', sfx: 'shotgun', gain: 0.95 });
      emit(world, { kind: 'hit', x: muzzleX, y: muzzleY, r: 28, color: '#FACC15', count: 7 });
      for (let p = 0; p < 6; p++) {
        const spread = (p - 2.5) * 0.08 + (Math.random() - 0.5) * 0.05;
        const a = f.aimAngle + spread;
        const spd = 820 + Math.random() * 140;
        world.projectiles.push({
          id: world.nextEntityId++,
          ownerId: f.id,
          kind: 'pellet',
          x: muzzleX,
          y: muzzleY,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          r: 5,
          color: '#FDE047',
          life: 1.5,
          maxLife: 1.5,
          bounces: 3,
          damage: def.damage,
          knockback: def.knockback,
          angle: a,
          spin: 0,
          state: 0,
          originX: muzzleX,
          originY: muzzleY,
          stuckPlatformId: null
        });
      }
      consumeAmmo(f);
      break;
    }

    case 'minigun': {
      emit(world, { kind: 'sfx', sfx: 'minigun', gain: 0.68 });
      const spread = (Math.random() - 0.5) * 0.14;
      const a = f.aimAngle + spread;
      const spd = 1040;
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'minigun',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 4,
        color: '#FDE047',
        life: 1.1,
        maxLife: 1.1,
        bounces: 0,
        damage: def.damage,
        knockback: def.knockback,
        angle: a,
        spin: 0,
        state: 0,
        originX: muzzleX,
        originY: muzzleY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'rocket': {
      emit(world, { kind: 'sfx', sfx: 'rocket', gain: 0.95 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'rocket',
        x: muzzleX,
        y: muzzleY,
        vx: ax * 540,
        vy: ay * 540,
        r: 9,
        color: '#FB7185',
        life: 3.2,
        maxLife: 3.2,
        bounces: 0,
        damage: def.damage,
        knockback: def.knockback,
        angle: f.aimAngle,
        spin: 0,
        state: 0,
        originX: muzzleX,
        originY: muzzleY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'blackhole': {
      emit(world, { kind: 'sfx', sfx: 'throw', gain: 0.9 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'blackhole',
        x: muzzleX,
        y: muzzleY,
        vx: ax * 580,
        vy: ay * 580 - 150,
        r: 11,
        color: '#A855F7',
        life: 2.55,
        maxLife: 2.55,
        bounces: 3,
        damage: def.damage,
        knockback: def.knockback,
        angle: 0,
        spin: 8,
        state: 0,
        originX: muzzleX,
        originY: muzzleY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'freezeray': {
      emit(world, { kind: 'sfx', sfx: 'freeze', gain: 0.95 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'freeze',
        x: muzzleX,
        y: muzzleY,
        vx: ax * 920,
        vy: ay * 920,
        r: 8,
        color: '#67E8F9',
        life: 1.8,
        maxLife: 1.8,
        bounces: 1,
        damage: def.damage,
        knockback: def.knockback,
        angle: f.aimAngle,
        spin: 12,
        state: 0,
        originX: muzzleX,
        originY: muzzleY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'mine': {
      emit(world, { kind: 'sfx', sfx: 'throw', gain: 0.85 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'mine',
        x: muzzleX,
        y: muzzleY,
        vx: ax * 460,
        vy: ay * 460 - 140,
        r: 9,
        color: '#EF4444',
        life: 14,
        maxLife: 14,
        bounces: 4,
        damage: def.damage,
        knockback: def.knockback,
        angle: 0,
        spin: 10,
        state: 0,
        originX: muzzleX,
        originY: muzzleY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'boxing': {
      emit(world, { kind: 'sfx', sfx: 'boxing', gain: 0.95 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'boxing',
        x: muzzleX,
        y: muzzleY,
        vx: ax * 860,
        vy: ay * 860,
        r: 15,
        color: '#F43F5E',
        life: 0.42,
        maxLife: 0.42,
        bounces: 0,
        damage: def.damage,
        knockback: def.knockback,
        angle: f.aimAngle,
        spin: 0,
        state: 0,
        originX: cx,
        originY: cy - 4,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'swapper': {
      emit(world, { kind: 'sfx', sfx: 'swap', gain: 0.78 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'swapper',
        x: muzzleX,
        y: muzzleY,
        vx: ax * 900,
        vy: ay * 900,
        r: 9,
        color: '#E879F9',
        life: 2.0,
        maxLife: 2.0,
        bounces: 2,
        damage: def.damage,
        knockback: 0,
        angle: f.aimAngle,
        spin: 14,
        state: 0,
        originX: muzzleX,
        originY: muzzleY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'railgun': {
      emit(world, { kind: 'sfx', sfx: 'railgun', gain: 1.0 });
      const end = rayVsPlatforms(muzzleX, muzzleY, ax, ay, 1450, world.platforms);
      // Pierce straight through up to full line, cracking destructible cover along the path!
      const beamX2 = muzzleX + ax * 1450;
      const beamY2 = muzzleY + ay * 1450;
      emit(world, { kind: 'beam', x: muzzleX, y: muzzleY, x2: beamX2, y2: beamY2, color: '#38BDF8', width: 18 });
      emit(world, { kind: 'beam', x: muzzleX, y: muzzleY, x2: beamX2, y2: beamY2, color: '#FFFFFF', width: 6 });
      emit(world, { kind: 'shake', amount: 11 });
      if (end.platform) damagePlatform(world, end.platform, 45);
      world.hitStopTimer = Math.max(world.hitStopTimer, 0.036);

      for (const other of world.fighters) {
        if (other.id === f.id || !other.alive) continue;
        if (f.team !== 'FFA' && other.team === f.team) continue;
        const [ox, oy] = getFighterCenter(other);
        const d = distPointToSegment(ox, oy, muzzleX, muzzleY, beamX2, beamY2);
        if (d < 28 * other.scale) {
          applyDamage(world, other, f.id, def.damage, ax * def.knockback, ay * def.knockback - 220, {
            hitStop: 0.042,
            callout: 'ZAPPED!',
            color: '#38BDF8'
          });
        }
      }
      consumeAmmo(f);
      break;
    }

    case 'boomerang': {
      emit(world, { kind: 'sfx', sfx: 'boomerang', gain: 0.9 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'boomerang',
        x: muzzleX,
        y: muzzleY,
        vx: ax * 760,
        vy: ay * 760,
        r: 13,
        color: '#34D399',
        life: 2.3,
        maxLife: 2.3,
        bounces: 2,
        damage: def.damage,
        knockback: def.knockback,
        angle: f.aimAngle,
        spin: 28,
        state: 0,
        originX: muzzleX,
        originY: muzzleY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }

    case 'airhorn': {
      emit(world, { kind: 'sfx', sfx: 'airhorn', gain: 1.0 });
      emit(world, { kind: 'slash', x: muzzleX, y: muzzleY, angle: f.aimAngle, arc: 1.35, r: 220, color: '#FDE047' });
      emit(world, { kind: 'ring', x: muzzleX + ax * 60, y: muzzleY + ay * 60, r: 105, color: '#FDE047', width: 6 });
      emit(world, { kind: 'shake', amount: 8 });
      // Blast fighters inside wide sonic cone
      for (const other of world.fighters) {
        if (other.id === f.id || !other.alive) continue;
        if (f.team !== 'FFA' && other.team === f.team) continue;
        const [ox, oy] = getFighterCenter(other);
        const dx = ox - cx;
        const dy = oy - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > 270) continue;
        const angDiff = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - f.aimAngle), Math.cos(Math.atan2(dy, dx) - f.aimAngle)));
        if (angDiff < 0.72) {
          const factor = 1 - dist / 310;
          applyDamage(world, other, f.id, def.damage * factor, ax * def.knockback * factor, (ay - 0.25) * def.knockback * factor, {
            callout: 'YEET!',
            color: '#FDE047'
          });
        }
      }
      // Blast & reflect all nearby projectiles!
      for (const pr of world.projectiles) {
        if (Math.hypot(pr.x - cx, pr.y - cy) < 260) {
          pr.ownerId = f.id;
          const spd = Math.max(640, Math.hypot(pr.vx, pr.vy) * 1.25);
          pr.vx = ax * spd;
          pr.vy = ay * spd;
        }
      }
      consumeAmmo(f);
      break;
    }

    case 'meteor': {
      emit(world, { kind: 'sfx', sfx: 'meteor', gain: 0.95 });
      const targetX = Math.max(110, Math.min(ARENA_W - 110, cx + ax * 360));
      const targetY = Math.max(180, Math.min(ARENA_H - 120, cy + ay * 260));
      emit(world, { kind: 'beam', x: targetX, y: -120, x2: targetX, y2: targetY + 40, color: '#F97316', width: 28 });
      emit(world, { kind: 'callout', x: targetX, y: Math.max(90, targetY - 60), text: 'INCOMING!', color: '#F97316', scale: 1.0 });
      world.projectiles.push({
        id: world.nextEntityId++,
        ownerId: f.id,
        kind: 'meteor',
        x: targetX + (Math.random() - 0.5) * 80,
        y: -150,
        vx: 0,
        vy: 660,
        r: 22,
        color: '#F97316',
        life: 3.0,
        maxLife: 3.0,
        bounces: 0,
        damage: def.damage,
        knockback: def.knockback,
        angle: Math.PI * 0.5,
        spin: 8,
        state: 0,
        originX: targetX,
        originY: targetY,
        stuckPlatformId: null
      });
      consumeAmmo(f);
      break;
    }
  }
}

function applyJetpackThrust(world: WorldState, f: FighterState): void {
  const [cx] = getFighterCenter(f);
  f.jetpackActive = true;
  f.jetpackFuel = Math.max(0, f.jetpackFuel - FIXED_DT * 0.42);
  f.vy -= 2650 * FIXED_DT;
  f.vy = Math.max(f.vy, -620);
  emit(world, { kind: 'sfx', sfx: 'jetpack', gain: 0.45 });
  if (world.tick % 3 === 0 && world.sparks.length < 220) {
    world.sparks.push({
      x: cx + (Math.random() - 0.5) * 10,
      y: f.y + f.h + 2,
      vx: (Math.random() - 0.5) * 90,
      vy: 260 + Math.random() * 140,
      size: 5 + Math.random() * 4,
      color: Math.random() < 0.5 ? '#FDE047' : '#FB923C',
      life: 0.18,
      maxLife: 0.18,
      gravity: -60
    });
  }
  for (const other of world.fighters) {
    if (other.id === f.id || !other.alive) continue;
    if (f.team !== 'FFA' && other.team === f.team) continue;
    const [ox, oy] = getFighterCenter(other);
    if (Math.abs(ox - cx) < 34 && oy > f.y + f.h - 4 && oy < f.y + f.h + 100) {
      applyDamage(world, other, f.id, 14 * FIXED_DT * 3, (ox - cx) * 3, 180 * FIXED_DT * 3, {
        color: '#FB923C'
      });
    }
  }
}

function hitMeleeArc(
  world: WorldState,
  attacker: FighterState,
  reach: number,
  halfArc: number,
  dmg: number,
  kb: number,
  hitStop: number,
  callout: string,
  color: string,
  heavy: boolean
): void {
  const [cx, cy] = getFighterCenter(attacker);
  const ax = Math.cos(attacker.aimAngle);
  const ay = Math.sin(attacker.aimAngle);
  let landed = false;

  for (const other of world.fighters) {
    if (other.id === attacker.id || !other.alive) continue;
    if (attacker.team !== 'FFA' && other.team === attacker.team) continue;
    const [ox, oy] = getFighterCenter(other);
    const dx = ox - cx;
    const dy = oy - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > reach + other.w * 0.5) continue;
    const ang = Math.atan2(dy, dx);
    const diff = Math.abs(Math.atan2(Math.sin(ang - attacker.aimAngle), Math.cos(ang - attacker.aimAngle)));
    if (diff <= halfArc || dist < 44) {
      applyDamage(
        world,
        other,
        attacker.id,
        dmg,
        ax * kb + attacker.vx * 0.25,
        Math.min(-180, ay * kb - (heavy ? 240 : 120)),
        { hitStop, callout: heavy ? callout : undefined, color }
      );
      landed = true;
    }
  }

  if (landed && heavy) {
    emit(world, { kind: 'shake', amount: 10 });
  }
}

function shootGrapple(world: WorldState, f: FighterState, ax: number, ay: number, maxDist: number): void {
  const [cx, cy] = getFighterCenter(f);
  emit(world, { kind: 'sfx', sfx: 'grapple', gain: 0.85 });

  // First check enemy fighters (hilarious YOINK!)
  let bestEnemy: FighterState | null = null;
  let bestDist = maxDist;
  for (const other of world.fighters) {
    if (other.id === f.id || !other.alive) continue;
    if (f.team !== 'FFA' && other.team === f.team) continue;
    const [ox, oy] = getFighterCenter(other);
    const d = Math.hypot(ox - cx, oy - cy);
    if (d > bestDist) continue;
    const segD = distPointToSegment(ox, oy, cx, cy, cx + ax * maxDist, cy + ay * maxDist);
    if (segD < 32 * other.scale) {
      bestDist = d;
      bestEnemy = other;
    }
  }

  if (bestEnemy) {
    const [ox, oy] = getFighterCenter(bestEnemy);
    f.grappleActive = true;
    f.grappleTargetId = bestEnemy.id;
    f.grappleX = ox;
    f.grappleY = oy;
    f.grappleLen = bestDist;
    // Immediate tug!
    bestEnemy.vx += (cx - ox) * 2.8;
    bestEnemy.vy += (cy - oy) * 2.2 - 160;
    bestEnemy.stunTimer = Math.max(bestEnemy.stunTimer, 0.22);
    emit(world, { kind: 'callout', x: ox, y: oy - 24, text: 'YOINK!', color: '#22D3EE', scale: 0.95 });
    return;
  }

  const hit = rayVsPlatforms(cx, cy, ax, ay, maxDist, world.platforms);
  if (hit.platform) {
    f.grappleActive = true;
    f.grappleTargetId = null;
    f.grappleX = hit.x;
    f.grappleY = hit.y;
    f.grappleLen = Math.max(48, hit.dist * 0.88);
    emit(world, { kind: 'hit', x: hit.x, y: hit.y, r: 22, color: '#22D3EE', count: 5 });
  } else {
    emit(world, { kind: 'beam', x: cx, y: cy, x2: hit.x, y2: hit.y, color: 'rgba(34,211,238,0.55)', width: 3 });
  }
}

function throwHeldWeapon(world: WorldState, f: FighterState): void {
  if (f.weapon === 'unarmed') {
    // Emergency tether grapple when unarmed!
    if (f.grappleActive) {
      f.grappleActive = false;
      f.grappleTargetId = null;
      return;
    }
    if (f.grappleCooldown <= 0) {
      shootGrapple(world, f, Math.cos(f.aimAngle), Math.sin(f.aimAngle), 380);
      f.grappleCooldown = 2.0;
    }
    return;
  }
  const wId = f.weapon;
  const def = WEAPON_DEFS[wId];
  const [cx, cy] = getFighterCenter(f);
  const ax = Math.cos(f.aimAngle);
  const ay = Math.sin(f.aimAngle);

  emit(world, { kind: 'sfx', sfx: 'throw', gain: 0.9 });
  world.projectiles.push({
    id: world.nextEntityId++,
    ownerId: f.id,
    kind: 'thrownWeapon',
    weaponId: wId,
    x: cx + ax * 24,
    y: cy + ay * 24,
    vx: ax * 760 + f.vx * 0.35,
    vy: ay * 760 - 110 + f.vy * 0.25,
    r: 13,
    color: def.color,
    life: 2.2,
    maxLife: 2.2,
    bounces: 2,
    damage: 20,
    knockback: 720,
    angle: f.aimAngle,
    spin: 22 * (ax >= 0 ? 1 : -1),
    state: 0,
    originX: cx,
    originY: cy,
    stuckPlatformId: null
  });

  f.weapon = 'unarmed';
  f.ammo = -1;
  f.grappleActive = false;
  f.grappleTargetId = null;
}

function tryPickupCrate(world: WorldState, f: FighterState, allowSwap: boolean): void {
  const [cx, cy] = getFighterCenter(f);
  let bestIdx = -1;
  let bestD = 54 * f.scale;
  for (let i = 0; i < world.crates.length; i++) {
    const c = world.crates[i];
    const d = Math.hypot(c.x - cx, c.y - cy);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  if (bestIdx === -1) return;
  if (!allowSwap && f.weapon !== 'unarmed') return;

  const crate = world.crates.splice(bestIdx, 1)[0];
  const def = WEAPON_DEFS[crate.weaponId];
  f.weapon = crate.weaponId;
  f.ammo = def.ammo;
  f.grappleActive = false;
  f.grappleTargetId = null;
  if (crate.weaponId === 'jetpack') f.jetpackFuel = 1;
  emit(world, { kind: 'sfx', sfx: 'pickup', gain: 0.9 });
  emit(world, { kind: 'ring', x: crate.x, y: crate.y, r: 44, color: def.color, width: 3.5 });
  emit(world, { kind: 'callout', x: cx, y: f.y - 18, text: def.shortName, color: def.color, scale: 0.85 });
}

function updatePlatformsAndLasers(world: WorldState, dt: number): void {
  const t = world.roundTime;
  for (let i = 0; i < world.platforms.length; i++) {
    const def = world.arena.platforms[i];
    const pl = world.platforms[i];
    if (!def || pl.destroyed) continue;

    const prevX = pl.x;
    const prevY = pl.y;
    if (def.moveX || def.moveY) {
      const spd = def.moveSpeed ?? 1;
      const ph = def.movePhase ?? 0;
      pl.x = pl.baseX + (def.moveX ? Math.sin(t * spd + ph) * def.moveX : 0);
      pl.y = pl.baseY + (def.moveY ? Math.sin(t * spd + ph) * def.moveY : 0);
      if (pl.kind === 'bridge') {
        pl.angle = Math.cos(t * spd + ph) * 0.09;
      }
    }
    pl.vx = dt > 0 ? (pl.x - prevX) / dt : 0;
    pl.vy = dt > 0 ? (pl.y - prevY) / dt : 0;

    if (pl.shake > 0) pl.shake = Math.max(0, pl.shake - dt * 1.4);

    if (pl.crumbleTimer > 0) {
      pl.crumbleTimer -= dt;
      pl.shake = Math.max(pl.shake, 0.35);
      if (pl.crumbleTimer <= 0) {
        pl.destroyed = true;
        emit(world, {
          kind: 'shatter',
          x: pl.x + pl.w * 0.5,
          y: pl.y + pl.h * 0.5,
          width: pl.w,
          color: pl.kind === 'ice' ? '#67E8F9' : '#D97706',
          count: 14
        });
        emit(world, { kind: 'sfx', sfx: 'shatter', gain: 0.72 });
      }
    }
  }

  for (let i = 0; i < world.lasers.length; i++) {
    const def = world.arena.lasers[i];
    const ls = world.lasers[i];
    if (!def) continue;
    const cycleT = ((t + def.phase) % def.period + def.period) % def.period;
    const prevState = ls.state;
    if (cycleT < def.warnDuration) {
      ls.state = 'warn';
      ls.progress = cycleT / def.warnDuration;
      if (prevState !== 'warn') emit(world, { kind: 'sfx', sfx: 'laserWarn', gain: 0.55 });
    } else if (cycleT < def.warnDuration + def.activeDuration) {
      ls.state = 'active';
      ls.progress = (cycleT - def.warnDuration) / def.activeDuration;
      if (prevState !== 'active') {
        emit(world, { kind: 'sfx', sfx: 'laserZap', gain: 0.85 });
        emit(world, { kind: 'shake', amount: 7 });
      }
      // Zap fighters crossing active laser!
      for (const f of world.fighters) {
        if (!f.alive) continue;
        const [cx, cy] = getFighterCenter(f);
        const hit =
          ls.orientation === 'h'
            ? Math.abs(cy - ls.pos) < 16 + f.h * 0.36
            : Math.abs(cx - ls.pos) < 16 + f.w * 0.45;
        if (hit) {
          applyDamage(
            world,
            f,
            null,
            26,
            ls.orientation === 'v' ? Math.sign(cx - ls.pos || 1) * 760 : 0,
            ls.orientation === 'h' ? Math.sign(cy - ls.pos || -1) * 680 : -240,
            { callout: 'ZAP!', color: '#F43F5E', stun: 0.36 }
          );
        }
      }
    } else {
      ls.state = 'idle';
      ls.progress = 0;
    }
  }
}

function updateFighterPhysics(
  world: WorldState,
  f: FighterState,
  input: PlayerInput,
  dt: number
): void {
  if (!f.alive) {
    if (f.respawnTimer > 0) {
      f.respawnTimer -= dt;
      if (f.respawnTimer <= 0) {
        const sp = world.arena.spawns[Math.floor(Math.random() * world.arena.spawns.length)];
        resetFighterForRound(f, sp, world.mode === 'Solo Tower' ? 'shotgun' : 'unarmed', true);
        f.invulnTimer = 1.6;
        emit(world, { kind: 'ring', x: sp[0], y: sp[1] - 22, r: 52, color: f.color, width: 4 });
      }
    }
    return;
  }

  f.attackCooldown = Math.max(0, f.attackCooldown - dt);
  f.rollCooldown = Math.max(0, f.rollCooldown - dt);
  f.grappleCooldown = Math.max(0, f.grappleCooldown - dt);
  f.invulnTimer = Math.max(0, f.invulnTimer - dt);
  f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
  f.dropThroughTimer = Math.max(0, f.dropThroughTimer - dt);
  f.stunTimer = Math.max(0, f.stunTimer - dt);
  f.frozenTimer = Math.max(0, f.frozenTimer - dt);
  f.jetpackActive = false;

  if (f.attackAnim > 0) {
    f.attackAnim = Math.max(0, f.attackAnim - dt / Math.max(0.05, f.attackAnimDuration));
  }

  // Recharge jetpack fuel gradually on ground
  if (f.grounded) {
    f.jetpackFuel = Math.min(1, f.jetpackFuel + dt * 0.55);
  } else {
    f.jetpackFuel = Math.min(1, f.jetpackFuel + dt * 0.08);
  }

  f.aimAngle = input.aimAngle;
  if (Math.abs(Math.cos(f.aimAngle)) > 0.15) {
    f.facing = Math.cos(f.aimAngle) >= 0 ? 1 : -1;
  }

  // Controls blocked while frozen or heavily stunned
  const canControl = f.frozenTimer <= 0 && f.stunTimer <= 0.14;
  if (canControl) {
    if (input.pickupPressed) tryPickupCrate(world, f, true);
    if (input.altPressed) throwHeldWeapon(world, f);
    if (input.rollPressed && f.rollCooldown <= 0 && f.rollTimer <= 0) {
      f.rollTimer = 0.2;
      f.rollCooldown = 0.78;
      f.invulnTimer = Math.max(f.invulnTimer, 0.22);
      f.rollDir = input.right ? 1 : input.left ? -1 : f.facing;
      f.vx = f.rollDir * 680;
      f.vy = Math.min(f.vy, 0) * 0.4;
      emit(world, { kind: 'sfx', sfx: 'roll', gain: 0.7 });
      emit(world, { kind: 'ring', x: f.x + f.w * 0.5, y: f.y + f.h * 0.5, r: 30, color: f.accent, width: 3 });
    }

    if (input.attack || input.attackPressed) {
      fireWeapon(world, f, input, input.attackPressed);
    } else if (f.weapon === 'jetpack' && input.up && !f.grounded && f.jetpackFuel > 0.02 && f.jumpsLeft === 0) {
      applyJetpackThrust(world, f);
    }

    // Horizontal movement — snappy platform-fighter traction & turnaround braking
    const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const maxSpeed = f.isBoss ? 290 : 385;
    const arenaFriction = world.arena.friction ?? 1;
    const isIce = arenaFriction < 0.6;
    const reversing = moveDir !== 0 && f.vx !== 0 && Math.sign(f.vx) !== moveDir;

    if (f.rollTimer <= 0) {
      if (moveDir !== 0) {
        const targetVx = moveDir * maxSpeed;
        if (f.grounded) {
          const rate = isIce
            ? (reversing ? 3000 : 1700)
            : (reversing ? 9200 : 4800);
          if (Math.abs(f.vx) > maxSpeed && Math.sign(f.vx) === moveDir) {
            f.vx += (targetVx - f.vx) * Math.min(1, dt * (isIce ? 3.5 : 8.5));
          } else {
            const delta = rate * dt;
            if (Math.abs(targetVx - f.vx) <= delta) f.vx = targetVx;
            else f.vx += Math.sign(targetVx - f.vx) * delta;
          }
        } else {
          const airRate = reversing ? 3400 : 2500;
          if (Math.abs(f.vx) > maxSpeed && Math.sign(f.vx) === moveDir) {
            f.vx += (targetVx - f.vx) * Math.min(1, dt * 1.6);
          } else {
            const delta = airRate * dt;
            if (Math.abs(targetVx - f.vx) <= delta) f.vx = targetVx;
            else f.vx += Math.sign(targetVx - f.vx) * delta;
          }
        }
        f.runPhase += dt * (f.grounded ? 15 : 5);
      } else if (f.grounded) {
        if (Math.abs(f.vx) > maxSpeed + 40) {
          f.vx *= Math.pow(isIce ? 0.14 : 0.002, dt);
        } else {
          const decel = (isIce ? 1300 : 5600) * dt;
          if (Math.abs(f.vx) <= decel) f.vx = 0;
          else f.vx -= Math.sign(f.vx) * decel;
        }
      } else if (Math.abs(f.vx) <= maxSpeed + 20) {
        const airDecel = 1500 * dt;
        if (Math.abs(f.vx) <= airDecel) f.vx = 0;
        else f.vx -= Math.sign(f.vx) * airDecel;
      } else {
        f.vx *= Math.pow(0.55, dt);
      }
    }

    f.crouching = input.down && f.grounded;
    if (input.down && f.grounded) {
      f.dropThroughTimer = 0.24;
    }

    // Jump / double-jump / wall-kick
    if (input.jumpPressed) {
      if (f.grounded) {
        f.vy = -660;
        f.grounded = false;
        f.jumpsLeft = 1;
        f.grappleActive = false;
        emit(world, { kind: 'sfx', sfx: 'jump', gain: 0.7 });
      } else if (f.wallSlide !== 0) {
        f.vx = -f.wallSlide * 460;
        f.vy = -635;
        f.facing = (-f.wallSlide) as 1 | -1;
        f.jumpsLeft = 1;
        emit(world, { kind: 'sfx', sfx: 'wallKick', gain: 0.75 });
        emit(world, { kind: 'hit', x: f.x + (f.wallSlide === 1 ? f.w : 0), y: f.y + f.h * 0.5, r: 22, color: '#FFFFFF', count: 5 });
      } else if (f.jumpsLeft > 0) {
        f.vy = -610;
        f.jumpsLeft -= 1;
        f.grappleActive = false;
        emit(world, { kind: 'sfx', sfx: 'doubleJump', gain: 0.75 });
        emit(world, { kind: 'ring', x: f.x + f.w * 0.5, y: f.y + f.h, r: 26, color: f.accent, width: 2.5 });
      }
    }
  } else if (f.frozenTimer > 0) {
    // Frozen ice puck slides with almost zero friction!
    if (f.grounded) f.vx *= Math.pow(0.75, dt);
  }

  if (f.rollTimer > 0) {
    f.rollTimer = Math.max(0, f.rollTimer - dt);
    f.spinAngle += f.rollDir * 24 * dt;
    if (f.rollTimer === 0) {
      const cap = f.isBoss ? 290 : 385;
      f.vx = Math.max(-cap, Math.min(cap, f.vx));
    }
  }

  // Active grapple spring tether physics
  if (f.grappleActive) {
    const [cx, cy] = getFighterCenter(f);
    if (f.grappleTargetId) {
      const target = world.fighters.find((o) => o.id === f.grappleTargetId && o.alive);
      if (!target) {
        f.grappleActive = false;
        f.grappleTargetId = null;
      } else {
        const [ox, oy] = getFighterCenter(target);
        f.grappleX = ox;
        f.grappleY = oy;
        const dx = cx - ox;
        const dy = cy - oy;
        const dist = Math.hypot(dx, dy);
        if (dist < 46 || dist > 560) {
          f.grappleActive = false;
          f.grappleTargetId = null;
        } else {
          target.vx += (dx / dist) * 1450 * dt;
          target.vy += (dy / dist) * 1200 * dt;
        }
      }
    } else {
      const dx = f.grappleX - cx;
      const dy = f.grappleY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 36 && dist < 560) {
        f.vx += (dx / dist) * 2050 * dt;
        f.vy += (dy / dist) * 2050 * dt;
        // Swing damping if moving away beyond rope len
        if (dist > f.grappleLen) {
          const nx = dx / dist;
          const ny = dy / dist;
          const radial = f.vx * nx + f.vy * ny;
          if (radial < 0) {
            f.vx -= radial * nx * 0.85;
            f.vy -= radial * ny * 0.85;
          }
        }
      } else if (dist <= 36) {
        f.grappleActive = false;
      }
    }
  }

  // Gravity (with local Zero-G pockets!)
  let gravScale = 1;
  const [gcx, gcy] = getFighterCenter(f);
  for (const zg of world.arena.zeroGZones) {
    if (Math.hypot(gcx - zg.cx, gcy - zg.cy) < zg.r) {
      gravScale = Math.min(gravScale, zg.gravityScale);
    }
  }
  f.vy = Math.min(MAX_FALL_SPEED, f.vy + world.gravityValue * gravScale * dt);

  // Wind vents push fighters skyward
  for (const wv of world.arena.windVents) {
    if (gcx >= wv.x && gcx <= wv.x + wv.w && gcy >= wv.y - 40 && gcy <= wv.y + wv.h) {
      f.vx += wv.vx * dt;
      f.vy += wv.vy * dt;
      if (wv.vy < -500) f.grounded = false;
    }
  }

  // Integrate & collide with platforms
  const wasGrounded = f.grounded;
  const prevBottom = f.y + f.h;
  const prevLeft = f.x;
  const prevRight = f.x + f.w;
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  f.grounded = false;
  f.wallSlide = 0;

  for (const pl of world.platforms) {
    if (pl.destroyed) continue;
    const isOneWay = pl.kind === 'thin' || pl.kind === 'bridge';
    const overlapX = f.x + f.w > pl.x + 1 && f.x < pl.x + pl.w - 1;
    const snapPad =
      wasGrounded && f.vy >= 0 && !(isOneWay && f.dropThroughTimer > 0)
        ? Math.max(4, Math.abs(pl.vy) * dt + 4)
        : 0;
    const touchesTop = f.y + f.h >= pl.y - snapPad && f.y < pl.y + pl.h;
    const solidOverlapY = f.y + f.h > pl.y + 1 && f.y < pl.y + pl.h - 1;

    if (overlapX && touchesTop) {
      // Landing / staying grounded on top of platform
      if (
        f.vy >= -40 &&
        prevBottom <= pl.y + Math.max(18, f.vy * dt + 12) &&
        !(isOneWay && f.dropThroughTimer > 0)
      ) {
        f.y = pl.y - f.h;
        if (pl.kind === 'bounce') {
          f.vy = pl.bounceVy;
          if (pl.bounceVx !== 0) f.vx += pl.bounceVx;
          f.jumpsLeft = 2;
          f.grounded = false;
          emit(world, { kind: 'sfx', sfx: 'bounce', gain: 0.9 });
          emit(world, { kind: 'ring', x: f.x + f.w * 0.5, y: pl.y, r: 42, color: '#22D3EE', width: 4 });
        } else {
          f.vy = 0;
          f.grounded = true;
          f.jumpsLeft = 2;
          // Ride moving platform or conveyor belt!
          f.x += pl.vx * dt;
          if (pl.kind === 'conveyor' && pl.conveyorSpeed !== 0) {
            f.x += pl.conveyorSpeed * dt;
          }
          if (pl.kind === 'crumble' && world.destructible && pl.crumbleTimer <= 0) {
            pl.crumbleTimer = 0.72;
          }
        }
      } else if (!isOneWay && solidOverlapY) {
        // Side wall collisions for solid decks & wall-kick!
        if (prevRight <= pl.x + 10) {
          f.x = pl.x - f.w;
          if (f.vx > 0) f.vx = 0;
          if (!f.grounded && f.vy > 0) {
            f.wallSlide = 1;
            f.vy = Math.min(f.vy, 175);
          }
        } else if (prevLeft >= pl.x + pl.w - 10) {
          f.x = pl.x + pl.w;
          if (f.vx < 0) f.vx = 0;
          if (!f.grounded && f.vy > 0) {
            f.wallSlide = -1;
            f.vy = Math.min(f.vy, 175);
          }
        } else if (f.vy < 0 && f.y < pl.y + pl.h) {
          f.y = pl.y + pl.h;
          f.vy = 0;
        }
      }
    }
  }

  // Ragdoll spin recovery
  if (f.stunTimer > 0) {
    f.spinAngle += f.ragdollSpin * dt;
  } else if (f.rollTimer <= 0) {
    f.spinAngle *= Math.pow(0.0005, dt);
    if (Math.abs(f.spinAngle) < 0.04) f.spinAngle = 0;
  }

  // Auto-pickup crate when unarmed!
  if (f.weapon === 'unarmed') {
    tryPickupCrate(world, f, false);
  }

  // Record high-speed smear trail
  const spd = Math.hypot(f.vx, f.vy);
  if (spd > 490 || f.rollTimer > 0 || f.jetpackActive) {
    const [tx, ty] = getFighterCenter(f);
    f.trail.push([tx, ty]);
    if (f.trail.length > 9) f.trail.shift();
  } else if (f.trail.length > 0) {
    f.trail.shift();
  }

  // Ring-out blast zone checks!
  const [fx, fy] = getFighterCenter(f);
  if (fy > BLAST_BOTTOM) eliminateFighter(world, f, 'ringout', 'bottom');
  else if (fx < BLAST_LEFT) eliminateFighter(world, f, 'ringout', 'left');
  else if (fx > BLAST_RIGHT) eliminateFighter(world, f, 'ringout', 'right');
  else if (fy < BLAST_TOP && f.vy < -200) eliminateFighter(world, f, 'ringout', 'top');
}

function updateProjectiles(world: WorldState, dt: number): void {
  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const pr = world.projectiles[i];
    pr.life -= dt;
    if (pr.life <= 0) {
      if (pr.kind === 'blackhole') {
        triggerExplosion(world, pr.x, pr.y, 175, pr.damage, pr.knockback, pr.ownerId, '#A855F7', 75);
        emit(world, { kind: 'sfx', sfx: 'blackholePop', gain: 1.0 });
      } else if (pr.kind === 'mine') {
        triggerExplosion(world, pr.x, pr.y, 128, pr.damage, pr.knockback, pr.ownerId, '#EF4444', 55);
      }
      world.projectiles.splice(i, 1);
      continue;
    }

    // Special projectile behaviors
    if (pr.kind === 'blackhole') {
      if (pr.state === 0 && pr.life < pr.maxLife - 0.55) {
        pr.state = 1;
        pr.vx *= 0.1;
        pr.vy *= 0.1;
        emit(world, { kind: 'sfx', sfx: 'blackhole', gain: 0.95 });
        emit(world, { kind: 'ring', x: pr.x, y: pr.y, r: 190, color: '#A855F7', width: 5 });
      }
      if (pr.state === 1) {
        pr.vx *= 0.9;
        pr.vy *= 0.9;
        pr.spin += 18 * dt;
        // Pull ALL nearby fighters inward!
        for (const f of world.fighters) {
          if (!f.alive) continue;
          const [fx, fy] = getFighterCenter(f);
          const dx = pr.x - fx;
          const dy = pr.y - fy;
          const d = Math.hypot(dx, dy);
          if (d < 255 && d > 18) {
            const pull = (1 - d / 270) * 1450;
            f.vx += (dx / d) * pull * dt;
            f.vy += (dy / d) * pull * dt;
            f.grounded = false;
          }
        }
        // Pull crates inward too!
        for (const c of world.crates) {
          const dx = pr.x - c.x;
          const dy = pr.y - c.y;
          const d = Math.hypot(dx, dy);
          if (d < 240 && d > 12) {
            c.vx += (dx / d) * 900 * dt;
            c.vy += (dy / d) * 900 * dt;
            c.parachuting = false;
          }
        }
        continue;
      }
      pr.vy += 680 * dt;
    } else if (pr.kind === 'mine') {
      if (pr.state === 0) {
        pr.vy += 760 * dt;
      } else {
        // Carry armed mine with moving/conveyor platforms!
        if (pr.stuckPlatformId !== null) {
          const stPl = world.platforms.find((p) => p.id === pr.stuckPlatformId);
          if (stPl && !stPl.destroyed) {
            pr.x += stPl.vx * dt + (stPl.kind === 'conveyor' ? stPl.conveyorSpeed * dt : 0);
            pr.y += stPl.vy * dt;
          } else {
            pr.stuckPlatformId = null;
            pr.state = 0;
          }
        }
        // Proximity trigger (grace period for thrower right after tossing)
        let tripped = false;
        const canTriggerOwner = pr.life < pr.maxLife - 1.1;
        for (const f of world.fighters) {
          if (!f.alive) continue;
          if (f.id === pr.ownerId && !canTriggerOwner) continue;
          const [fx, fy] = getFighterCenter(f);
          if (Math.hypot(fx - pr.x, fy - pr.y) < 52) {
            tripped = true;
            break;
          }
        }
        if (tripped) {
          triggerExplosion(world, pr.x, pr.y, 132, pr.damage, pr.knockback, pr.ownerId, '#EF4444', 60);
          world.projectiles.splice(i, 1);
          continue;
        }
      }
    } else if (pr.kind === 'boomerang') {
      if (pr.state === 0 && pr.life < pr.maxLife - 0.55) pr.state = 1;
      if (pr.state === 1) {
        const owner = world.fighters.find((f) => f.id === pr.ownerId && f.alive);
        if (owner) {
          const [ox, oy] = getFighterCenter(owner);
          const dx = ox - pr.x;
          const dy = oy - pr.y;
          const d = Math.hypot(dx, dy);
          if (d < 34) {
            world.projectiles.splice(i, 1);
            continue;
          }
          pr.vx += (dx / d) * 2100 * dt;
          pr.vy += (dy / d) * 2100 * dt;
          const spd = Math.hypot(pr.vx, pr.vy);
          if (spd > 780) {
            pr.vx = (pr.vx / spd) * 780;
            pr.vy = (pr.vy / spd) * 780;
          }
        }
      }
    } else if (pr.kind === 'thrownWeapon') {
      pr.vy += 880 * dt;
    } else if (pr.kind === 'pellet') {
      pr.vy += 210 * dt;
    } else if (pr.kind === 'meteor') {
      pr.vy += 600 * dt;
      if (world.tick % 2 === 0 && world.sparks.length < 220) {
        world.sparks.push({
          x: pr.x + (Math.random() - 0.5) * 20,
          y: pr.y - 10,
          vx: (Math.random() - 0.5) * 60,
          vy: -120 - Math.random() * 80,
          size: 7 + Math.random() * 6,
          color: Math.random() < 0.5 ? '#FACC15' : '#F97316',
          life: 0.25,
          maxLife: 0.25,
          gravity: -40
        });
      }
    }

    // Smoke trail for rockets
    if (pr.kind === 'rocket' && world.tick % 2 === 0 && world.sparks.length < 220) {
      world.sparks.push({
        x: pr.x,
        y: pr.y,
        vx: -pr.vx * 0.08 + (Math.random() - 0.5) * 40,
        vy: -pr.vy * 0.08 + (Math.random() - 0.5) * 40,
        size: 5 + Math.random() * 3,
        color: 'rgba(226,232,240,0.6)',
        life: 0.28,
        maxLife: 0.28,
        gravity: -40
      });
    }

    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    if (pr.spin !== 0) pr.angle += pr.spin * dt;
    else if (pr.kind === 'rocket' || pr.kind === 'minigun' || pr.kind === 'pellet') {
      pr.angle = Math.atan2(pr.vy, pr.vx);
    }

    // Platform collisions
    let removed = false;
    for (const pl of world.platforms) {
      if (pl.destroyed) continue;
      if (
        pr.x + pr.r > pl.x &&
        pr.x - pr.r < pl.x + pl.w &&
        pr.y + pr.r > pl.y &&
        pr.y - pr.r < pl.y + pl.h
      ) {
        if (pr.kind === 'rocket' || pr.kind === 'meteor') {
          triggerExplosion(
            world,
            pr.x,
            pr.y,
            pr.kind === 'meteor' ? 168 : 124,
            pr.damage,
            pr.knockback,
            pr.ownerId,
            pr.kind === 'meteor' ? '#F97316' : '#FB7185',
            pr.kind === 'meteor' ? 90 : 50
          );
          removed = true;
          break;
        }
        if (pr.kind === 'boomerang') {
          damagePlatform(world, pl, 22);
        }
        if (pr.kind === 'mine') {
          if (pr.bounces > 0) {
            const topPen = Math.abs(pr.y + pr.r - pl.y);
            if (topPen < 16 && pr.vy > 0) {
              pr.vy = -pr.vy * 0.52;
              pr.y = pl.y - pr.r;
              if (Math.abs(pr.vy) < 95) {
                pr.vy = 0;
                pr.vx *= 0.4;
                pr.state = 1;
                pr.stuckPlatformId = pl.id;
                emit(world, { kind: 'sfx', sfx: 'mineArm', gain: 0.7 });
              }
            } else {
              pr.vx = -pr.vx * 0.6;
            }
            pr.bounces -= 1;
          } else {
            pr.vx = 0;
            pr.vy = 0;
            pr.state = 1;
            pr.stuckPlatformId = pl.id;
          }
          break;
        }
        if (pr.kind === 'blackhole') {
          pr.vy = -Math.abs(pr.vy) * 0.58;
          pr.vx *= 0.8;
          pr.y = Math.min(pr.y, pl.y - pr.r);
          pr.state = 1;
          pr.life = Math.min(pr.life, 1.85);
          emit(world, { kind: 'sfx', sfx: 'blackhole', gain: 0.95 });
          break;
        }
        if (pr.bounces > 0 && (pr.kind === 'pellet' || pr.kind === 'freeze' || pr.kind === 'swapper' || pr.kind === 'thrownWeapon')) {
          const hitTop = Math.abs(pr.y + pr.r - pl.y) < 16 || Math.abs(pr.y - pr.r - (pl.y + pl.h)) < 16;
          if (hitTop) pr.vy = -pr.vy * 0.86;
          else pr.vx = -pr.vx * 0.86;
          pr.bounces -= 1;
          emit(world, { kind: 'sfx', sfx: 'bounce', gain: 0.4 });
          break;
        } else if (pr.kind !== 'boxing' && pr.kind !== 'boomerang') {
          damagePlatform(world, pl, 12);
          emit(world, { kind: 'hit', x: pr.x, y: pr.y, r: 16, color: pr.color, count: 4 });
          removed = true;
          break;
        }
      }
    }
    if (removed) {
      world.projectiles.splice(i, 1);
      continue;
    }

    // Fighter hit checks
    const prOwner = pr.ownerId ? world.fighters.find((o) => o.id === pr.ownerId) : null;
    for (const f of world.fighters) {
      if (!f.alive) continue;
      if (f.id === pr.ownerId && (pr.kind !== 'boomerang' || pr.life > pr.maxLife - 0.5)) continue;
      if (prOwner && prOwner.id !== f.id && prOwner.team !== 'FFA' && f.team === prOwner.team) continue;
      if (pr.kind === 'blackhole') continue;
      const [fx, fy] = getFighterCenter(f);
      if (Math.hypot(fx - pr.x, fy - pr.y) < pr.r + 17 * f.scale) {
        if (pr.kind === 'rocket' || pr.kind === 'meteor') {
          triggerExplosion(
            world,
            pr.x,
            pr.y,
            pr.kind === 'meteor' ? 168 : 124,
            pr.damage,
            pr.knockback,
            pr.ownerId,
            pr.color,
            80
          );
          removed = true;
          break;
        }
        if (pr.kind === 'mine') {
          triggerExplosion(world, pr.x, pr.y, 132, pr.damage, pr.knockback, pr.ownerId, '#EF4444', 60);
          removed = true;
          break;
        }
        if (pr.kind === 'swapper') {
          const owner = world.fighters.find((o) => o.id === pr.ownerId && o.alive);
          if (owner) {
            const ox = owner.x;
            const oy = owner.y;
            const ovx = owner.vx;
            const ovy = owner.vy;
            owner.x = f.x;
            owner.y = f.y;
            owner.vx = f.vx;
            owner.vy = f.vy;
            f.x = ox;
            f.y = oy;
            f.vx = ovx;
            f.vy = ovy;
            emit(world, { kind: 'swap', x: ox + 12, y: oy + 22, x2: fx, y2: fy });
            emit(world, { kind: 'callout', x: fx, y: fy - 24, text: 'SWAPPED!', color: '#E879F9', scale: 1.05 });
            emit(world, { kind: 'sfx', sfx: 'swap', gain: 0.95 });
          }
          removed = true;
          break;
        }
        if (pr.kind === 'freeze') {
          f.frozenTimer = 2.2;
          applyDamage(world, f, pr.ownerId, pr.damage, pr.vx * 0.25, -120, {
            callout: 'FROZEN!',
            color: '#67E8F9'
          });
          emit(world, { kind: 'sfx', sfx: 'freeze', gain: 0.9 });
          removed = true;
          break;
        }
        const spd = Math.max(1, Math.hypot(pr.vx, pr.vy));
        const nx = pr.vx / spd;
        const ny = pr.vy / spd;
        applyDamage(
          world,
          f,
          pr.ownerId,
          pr.damage,
          nx * pr.knockback,
          ny * pr.knockback - (pr.kind === 'boxing' ? 240 : 120),
          {
            hitStop: pr.kind === 'boxing' || pr.kind === 'thrownWeapon' ? 0.036 : 0,
            callout: pr.kind === 'boxing' ? 'POW!' : pr.kind === 'thrownWeapon' ? 'BONK!' : undefined,
            color: pr.color
          }
        );
        if (pr.kind !== 'boomerang') {
          removed = true;
          break;
        }
      }
    }
    if (removed) {
      world.projectiles.splice(i, 1);
      continue;
    }

    // Cleanup way off-screen projectiles
    if (pr.x < -300 || pr.x > ARENA_W + 300 || pr.y > BLAST_BOTTOM + 220 || pr.y < -480) {
      world.projectiles.splice(i, 1);
    }
  }
}

function updateCrates(world: WorldState, dt: number): void {
  for (let i = world.crates.length - 1; i >= 0; i--) {
    const c = world.crates[i];
    c.life -= dt;
    c.bobPhase += dt * 4;
    if (c.life <= 0 || c.y > BLAST_BOTTOM + 120) {
      world.crates.splice(i, 1);
      continue;
    }

    if (c.parachuting) {
      c.vy = 115;
      c.vx = Math.sin(c.bobPhase) * 28;
    } else {
      c.vy = Math.min(720, c.vy + 980 * dt);
    }

    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.grounded = false;

    for (const pl of world.platforms) {
      if (pl.destroyed) continue;
      if (c.x + c.w * 0.5 > pl.x && c.x - c.w * 0.5 < pl.x + pl.w) {
        if (c.y + c.h * 0.5 >= pl.y && c.y + c.h * 0.5 <= pl.y + 24 && c.vy >= 0) {
          c.y = pl.y - c.h * 0.5;
          c.vy = c.parachuting ? 0 : -c.vy * 0.28;
          c.vx *= 0.65;
          c.parachuting = false;
          c.grounded = true;
          c.x += pl.vx * dt + (pl.kind === 'conveyor' ? pl.conveyorSpeed * dt : 0);
        }
      }
    }
  }
}

function updateCrownAndModes(world: WorldState, dt: number): void {
  // Weapon Roulette auto-swap every 12s
  if (world.mode === 'Weapon Roulette' && world.phase === 'playing') {
    world.rouletteTimer -= dt;
    if (world.rouletteTimer <= 0) {
      world.rouletteTimer = 12;
      const next = pickRouletteWeapon(world.rouletteWeapon);
      world.rouletteWeapon = next;
      const def = WEAPON_DEFS[next];
      for (const f of world.fighters) {
        if (!f.alive) continue;
        f.weapon = next;
        f.ammo = def.ammo;
        f.grappleActive = false;
        f.grappleTargetId = null;
        if (next === 'jetpack') f.jetpackFuel = 1;
      }
      emit(world, { kind: 'roulette', text: `SWAP: ${def.shortName}!` });
      emit(world, { kind: 'sfx', sfx: 'roulette', gain: 0.9 });
    }
  }

  // King of the Sky Crown Zone
  if (world.mode === 'King of the Sky' && world.crown.active && world.phase === 'playing') {
    world.crown.shiftTimer -= dt;
    if (world.crown.shiftTimer <= 0) {
      world.crown.shiftTimer = 14;
      const spots = world.arena.crownSpots;
      const nextSpot = spots[Math.floor(Math.random() * spots.length)] ?? [ARENA_W * 0.5, 260];
      world.crown.x = nextSpot[0];
      world.crown.y = nextSpot[1];
      emit(world, { kind: 'ring', x: world.crown.x, y: world.crown.y, r: 96, color: '#FACC15', width: 5 });
    }

    const contestants: FighterState[] = [];
    for (const f of world.fighters) {
      f.onCrown = false;
      if (!f.alive) continue;
      const [fx, fy] = getFighterCenter(f);
      if (Math.hypot(fx - world.crown.x, fy - world.crown.y) <= world.crown.r + 12) {
        contestants.push(f);
      }
    }
    if (contestants.length === 1) {
      const holder = contestants[0];
      holder.onCrown = true;
      world.crown.holderId = holder.id;
      const prevFloor = Math.floor(holder.crownScore);
      holder.crownScore += dt * 1.4;
      if (Math.floor(holder.crownScore) > prevFloor) {
        emit(world, { kind: 'sfx', sfx: 'crownTick', gain: 0.55 });
      }
      if (holder.crownScore >= 25) {
        concludeRound(world, holder);
      }
    } else {
      world.crown.holderId = null;
    }
  }

  // Sudden Death hazard after roundLimit seconds
  if (world.phase === 'playing' && world.roundTime >= world.roundLimit) {
    if (!world.suddenDeath) {
      world.suddenDeath = true;
      world.suddenDeathTimer = 0.6;
      emit(world, { kind: 'callout', x: ARENA_W * 0.5, y: 150, text: 'SUDDEN DEATH!', color: '#F43F5E', scale: 1.4 });
      emit(world, { kind: 'sfx', sfx: 'airhorn', gain: 0.85 });
    }
    world.suddenDeathTimer -= dt;
    if (world.suddenDeathTimer <= 0) {
      if (world.mode === 'King of the Sky') {
        // End match on time limit
        const sorted = [...world.fighters].sort((a, b) => b.crownScore - a.crownScore);
        concludeRound(world, sorted[0] ?? null);
      } else {
        world.suddenDeathTimer = 1.15;
        const mx = 140 + Math.random() * (ARENA_W - 280);
        emit(world, { kind: 'beam', x: mx, y: -120, x2: mx, y2: 640, color: 'rgba(244,63,94,0.6)', width: 22 });
        world.projectiles.push({
          id: world.nextEntityId++,
          ownerId: 'sudden-death',
          kind: 'meteor',
          x: mx,
          y: -150,
          vx: 0,
          vy: 740,
          r: 20,
          color: '#F43F5E',
          life: 2.5,
          maxLife: 2.5,
          bounces: 0,
          damage: 45,
          knockback: 1120,
          angle: Math.PI * 0.5,
          spin: 8,
          state: 0,
          originX: mx,
          originY: 540,
          stuckPlatformId: null
        });
      }
    }
  }
}

function concludeRound(world: WorldState, winner: FighterState | null): void {
  if (world.phase !== 'playing') return;
  if (winner) {
    winner.wins += 1;
    world.winnerId = winner.id;
    world.winnerName = winner.name;
    world.winnerColor = winner.color;
  } else {
    world.winnerId = null;
    world.winnerName = 'DRAW';
    world.winnerColor = '#FACC15';
  }
  updateStandings(world);

  const matchOver =
    world.mode === 'Solo Tower'
      ? world.fighters.filter((f) => !f.isBot && f.lives > 0).length === 0
      : world.roundNumber >= world.maxRounds || Boolean(winner && winner.wins >= Math.ceil(world.maxRounds * 0.6));

  if (matchOver) {
    world.phase = 'matchEnd';
    world.phaseTimer = 999;
    if (world.mode === 'Solo Tower') {
      saveBestWave(world.waveNumber);
      world.bestWave = Math.max(world.bestWave, world.waveNumber);
    }
    emit(world, { kind: 'sfx', sfx: 'matchWin', gain: 1.0 });
  } else {
    world.phase = 'roundEnd';
    world.phaseTimer = 2.6;
    emit(world, { kind: 'sfx', sfx: 'roundWin', gain: 0.95 });
    emit(world, { kind: 'roundEnd', text: winner ? `${winner.name} WINS!` : 'DRAW!', color: winner?.color ?? '#FACC15' });
  }
}

function checkWinConditions(world: WorldState, dt: number): void {
  if (world.phase !== 'playing') return;

  if (world.mode === 'Solo Tower') {
    const aliveHumans = world.fighters.filter((f) => !f.isBot && (f.alive || f.lives > 0));
    const aliveBots = world.fighters.filter((f) => f.isBot && f.alive);
    if (aliveHumans.length === 0) {
      concludeRound(world, null);
    } else if (aliveBots.length === 0) {
      world.waveNumber += 1;
      saveBestWave(world.waveNumber);
      world.bestWave = Math.max(world.bestWave, world.waveNumber);
      world.winnerId = aliveHumans[0].id;
      world.winnerName = `WAVE ${world.waveNumber - 1} CLEARED`;
      world.winnerColor = '#34D399';
      aliveHumans[0].wins += 1;
      world.phase = 'roundEnd';
      world.phaseTimer = 2.2;
      emit(world, { kind: 'sfx', sfx: 'roundWin', gain: 0.95 });
      updateStandings(world);
    }
    return;
  }

  if (world.mode === 'King of the Sky') return;

  const alive = world.fighters.filter((f) => f.alive);
  if (alive.length <= 1) {
    humanElimTimers.set(world, 0);
    concludeRound(world, alive[0] ?? null);
    return;
  }

  const humans = world.fighters.filter((f) => !f.isBot);
  const aliveHumans = alive.filter((f) => !f.isBot);
  if (humans.length > 0 && aliveHumans.length === 0) {
    const nextTimer = (humanElimTimers.get(world) ?? 0) + dt;
    humanElimTimers.set(world, nextTimer);
    if (nextTimer >= 0.9) {
      humanElimTimers.set(world, 0);
      const leader = [...alive].sort(
        (a, b) =>
          b.wins - a.wins ||
          b.kills - a.kills ||
          b.hp - a.hp ||
          b.damageDealt - a.damageDealt
      )[0];
      concludeRound(world, leader ?? alive[0] ?? null);
    }
  } else {
    humanElimTimers.set(world, 0);
  }
}

export function stepWorld(
  world: WorldState,
  humanInputs: Map<string, PlayerInput>,
  dt: number
): void {
  world.tick += 1;
  stepLocalVisuals(world, dt);

  if (world.phase === 'countdown') {
    world.phaseTimer -= dt;
    // Allow subtle aiming & platform movement during countdown
    updatePlatformsAndLasers(world, dt * 0.5);
    if (world.phaseTimer <= 0) {
      world.phase = 'playing';
      world.phaseTimer = 0;
      emit(world, { kind: 'callout', x: ARENA_W * 0.5, y: 200, text: 'BRAWL!', color: '#FACC15', scale: 1.55 });
    }
    return;
  }

  if (world.phase === 'roundEnd') {
    world.phaseTimer -= dt;
    if (world.phaseTimer <= 0) {
      world.roundNumber += 1;
      startNextRound(world);
    }
    return;
  }

  if (world.phase === 'matchEnd') {
    return;
  }

  // Hit-stop freeze frames for crisp meaty impact feel!
  if (world.hitStopTimer > 0) {
    world.hitStopTimer = Math.max(0, world.hitStopTimer - dt);
    return;
  }

  world.roundTime += dt;
  updatePlatformsAndLasers(world, dt);

  // Crate spawner
  if (world.mode !== 'Weapon Roulette') {
    world.crateSpawnTimer -= dt;
    if (world.crateSpawnTimer <= 0) {
      world.crateSpawnTimer = world.mode === 'King of the Sky' ? 5.0 : 4.2;
      spawnCrate(world, 1);
    }
  }

  // Update each fighter
  for (const f of world.fighters) {
    const inp = f.isBot
      ? computeBotInput(f, world, dt)
      : humanInputs.get(f.id) ?? {
          left: false, right: false, up: false, jumpPressed: false, down: false,
          attack: false, attackPressed: false, altPressed: false, pickupPressed: false,
          rollPressed: false, aimAngle: f.facing === 1 ? 0 : Math.PI, seq: 0
        };
    updateFighterPhysics(world, f, inp, dt);
  }

  updateProjectiles(world, dt);
  updateCrates(world, dt);
  updateCrownAndModes(world, dt);
  checkWinConditions(world, dt);
}

/* ---------------- Compact Wire Snapshot Serialization ---------------- */

export function serializeSnapshot(world: WorldState): SnapshotPacket {
  const pl: CompactPlatform[] = world.platforms.map((p) => ({
    i: p.id,
    x: round1(p.x),
    y: round1(p.y),
    hp: Math.round(p.hp),
    d: p.destroyed ? 1 : 0,
    c: round2(p.crumbleTimer),
    k: round2(p.shake),
    an: round2(p.angle)
  }));

  const ls: CompactLaser[] = world.lasers.map((l) => ({
    i: l.id,
    s: l.state,
    p: round2(l.progress)
  }));

  const ft: CompactFighter[] = world.fighters.map((f) => ({
    i: f.id,
    n: f.name,
    c: f.color,
    a: f.accent,
    t: f.team,
    b:
      (f.isBot ? 1 : 0) |
      (f.alive ? 2 : 0) |
      (f.grounded ? 4 : 0) |
      (f.crouching ? 8 : 0) |
      (f.grappleActive ? 16 : 0) |
      (f.jetpackActive ? 32 : 0) |
      (f.onCrown ? 64 : 0) |
      (f.isBoss ? 128 : 0),
    s: round2(f.scale),
    x: round1(f.x),
    y: round1(f.y),
    vx: round1(f.vx),
    vy: round1(f.vy),
    f: f.facing,
    aa: round2(f.aimAngle),
    hp: Math.round(f.hp),
    mh: Math.round(f.maxHp),
    ws: f.wallSlide,
    rt: round2(f.rollTimer),
    wp: f.weapon,
    am: f.ammo,
    an: round2(f.attackAnim),
    ad: round2(f.attackAnimDuration),
    st: round2(f.stunTimer),
    fz: round2(f.frozenTimer),
    iv: round2(f.invulnTimer),
    hf: round2(f.hitFlashTimer),
    jf: round2(f.jetpackFuel),
    gx: round1(f.grappleX),
    gy: round1(f.grappleY),
    sa: round2(f.spinAngle),
    rp: round2(f.runPhase),
    lv: f.lives,
    wn: f.wins,
    kl: f.kills,
    dt: f.deaths,
    dm: Math.round(f.damageDealt),
    cs: Math.round(f.crownScore),
    rs: round1(f.respawnTimer)
  }));

  const pr: CompactProjectile[] = world.projectiles.map((p) => ({
    i: p.id,
    k: p.kind,
    w: p.weaponId,
    x: round1(p.x),
    y: round1(p.y),
    vx: round1(p.vx),
    vy: round1(p.vy),
    r: round1(p.r),
    c: p.color,
    a: round2(p.angle),
    s: p.state,
    ox: round1(p.originX),
    oy: round1(p.originY)
  }));

  const ct: CompactCrate[] = world.crates.map((c) => ({
    i: c.id,
    w: c.weaponId,
    x: round1(c.x),
    y: round1(c.y),
    p: c.parachuting ? 1 : 0,
    b: round2(c.bobPhase)
  }));

  return {
    __g: '03-ppb',
    kind: 'snap',
    tk: world.tick,
    ts: Date.now(),
    md: world.mode,
    gp: world.gravityPreset,
    ds: world.destructible,
    mr: world.maxRounds,
    rn: world.roundNumber,
    wv: world.waveNumber,
    ph: world.phase,
    pt: round2(world.phaseTimer),
    rt: round1(world.roundTime),
    rl: world.roundLimit,
    sd: world.suddenDeath,
    rut: round1(world.rouletteTimer),
    ruw: world.rouletteWeapon,
    ai: world.arenaIndex,
    wi: world.winnerId,
    wn: world.winnerName,
    wc: world.winnerColor,
    bw: world.bestWave,
    cr: {
      a: world.crown.active,
      x: round1(world.crown.x),
      y: round1(world.crown.y),
      r: world.crown.r,
      h: world.crown.holderId
    },
    pl,
    ls,
    ft,
    pr,
    ct
  };
}

/** Smoothly builds a renderable client WorldState interpolated between two snapshots */
export function buildInterpolatedWorld(
  base: WorldState,
  snapA: SnapshotPacket,
  snapB: SnapshotPacket,
  tRaw: number
): WorldState {
  const t = Math.max(0, Math.min(1, tRaw));
  if (base.arenaIndex !== snapB.ai) {
    base.arenaIndex = snapB.ai;
    base.arena = getArenaByIndex(snapB.ai);
    base.platforms = makePlatformsForArena(snapB.ai);
    base.lasers = makeLasersForArena(snapB.ai);
    base.debris = [];
    base.beams = [];
    base.rings = [];
    base.sparks = [];
    base.callouts = [];
    base.slashes = [];
  }

  base.mode = snapB.md;
  base.gravityPreset = snapB.gp;
  base.destructible = snapB.ds;
  base.maxRounds = snapB.mr;
  base.roundNumber = snapB.rn;
  base.waveNumber = snapB.wv;
  base.phase = snapB.ph;
  base.phaseTimer = snapB.pt;
  base.roundTime = snapB.rt;
  base.roundLimit = snapB.rl;
  base.suddenDeath = snapB.sd;
  base.rouletteTimer = snapB.rut;
  base.rouletteWeapon = snapB.ruw;
  base.winnerId = snapB.wi;
  base.winnerName = snapB.wn;
  base.winnerColor = snapB.wc;
  base.bestWave = snapB.bw;
  base.crown = {
    active: snapB.cr.a,
    x: snapB.cr.x,
    y: snapB.cr.y,
    r: snapB.cr.r,
    holderId: snapB.cr.h,
    shiftTimer: 0
  };

  // Interpolate platforms
  const plAMap = new Map(snapA.pl.map((p) => [p.i, p]));
  for (const pB of snapB.pl) {
    const rt = base.platforms.find((p) => p.id === pB.i);
    if (!rt) continue;
    const pA = plAMap.get(pB.i);
    rt.x = pA ? pA.x + (pB.x - pA.x) * t : pB.x;
    rt.y = pA ? pA.y + (pB.y - pA.y) * t : pB.y;
    rt.hp = pB.hp;
    rt.destroyed = pB.d === 1;
    rt.crumbleTimer = pB.c;
    rt.shake = pB.k;
    rt.angle = pB.an;
  }

  for (const lB of snapB.ls) {
    const rt = base.lasers.find((l) => l.id === lB.i);
    if (!rt) continue;
    rt.state = lB.s;
    rt.progress = lB.p;
  }

  // Interpolate fighters (skip lerp on teleports > 180px)
  const ftAMap = new Map(snapA.ft.map((f) => [f.i, f]));
  const prevTrails = new Map(base.fighters.map((f) => [f.id, f.trail]));

  base.fighters = snapB.ft.map((fB) => {
    const fA = ftAMap.get(fB.i);
    const teleported = !fA || Math.hypot(fB.x - fA.x, fB.y - fA.y) > 180;
    const ix = teleported ? fB.x : fA.x + (fB.x - fA.x) * t;
    const iy = teleported ? fB.y : fA.y + (fB.y - fA.y) * t;
    const trail = prevTrails.get(fB.i) ?? [];
    const spd = Math.hypot(fB.vx, fB.vy);
    if (spd > 490 || fB.rt > 0 || (fB.b & 32) !== 0) {
      trail.push([ix + FIGHTER_W * fB.s * 0.5, iy + FIGHTER_H * fB.s * 0.5]);
      if (trail.length > 9) trail.shift();
    } else if (trail.length > 0) {
      trail.shift();
    }

    return {
      id: fB.i,
      name: fB.n,
      color: fB.c,
      accent: fB.a,
      team: fB.t,
      isBot: (fB.b & 1) !== 0,
      alive: (fB.b & 2) !== 0,
      grounded: (fB.b & 4) !== 0,
      crouching: (fB.b & 8) !== 0,
      grappleActive: (fB.b & 16) !== 0,
      jetpackActive: (fB.b & 32) !== 0,
      onCrown: (fB.b & 64) !== 0,
      isBoss: (fB.b & 128) !== 0,
      scale: fB.s,
      x: ix,
      y: iy,
      vx: fB.vx,
      vy: fB.vy,
      w: Math.round(FIGHTER_W * fB.s),
      h: Math.round(FIGHTER_H * fB.s),
      facing: fB.f,
      aimAngle: fB.aa,
      hp: fB.hp,
      maxHp: fB.mh,
      wallSlide: fB.ws,
      jumpsLeft: 2,
      dropThroughTimer: 0,
      rollTimer: fB.rt,
      rollCooldown: 0,
      rollDir: fB.f,
      weapon: fB.wp,
      ammo: fB.am,
      attackCooldown: 0,
      attackAnim: fB.an,
      attackAnimDuration: Math.max(0.05, fB.ad),
      stunTimer: fB.st,
      frozenTimer: fB.fz,
      invulnTimer: fB.iv,
      hitFlashTimer: fB.hf,
      jetpackFuel: fB.jf,
      grappleCooldown: 0,
      grappleX: fB.gx,
      grappleY: fB.gy,
      grappleTargetId: null,
      grappleLen: 120,
      runPhase: fB.rp,
      ragdollSpin: 0,
      spinAngle: fB.sa,
      lastHitBy: null,
      lastHitAt: 0,
      respawnTimer: fB.rs,
      lives: fB.lv,
      wins: fB.wn,
      kills: fB.kl,
      deaths: fB.dt,
      damageDealt: fB.dm,
      crownScore: fB.cs,
      trail
    };
  });

  const prAMap = new Map(snapA.pr.map((p) => [p.i, p]));
  base.projectiles = snapB.pr.map((pB) => {
    const pA = prAMap.get(pB.i);
    const jump = !pA || Math.hypot(pB.x - pA.x, pB.y - pA.y) > 220;
    return {
      id: pB.i,
      ownerId: '',
      kind: pB.k,
      weaponId: pB.w,
      x: jump ? pB.x : pA.x + (pB.x - pA.x) * t,
      y: jump ? pB.y : pA.y + (pB.y - pA.y) * t,
      vx: pB.vx,
      vy: pB.vy,
      r: pB.r,
      color: pB.c,
      life: 1,
      maxLife: 1,
      bounces: 0,
      damage: 0,
      knockback: 0,
      angle: pB.a,
      spin: 0,
      state: pB.s,
      originX: pB.ox,
      originY: pB.oy,
      stuckPlatformId: null
    };
  });

  const ctAMap = new Map(snapA.ct.map((c) => [c.i, c]));
  base.crates = snapB.ct.map((cB) => {
    const cA = ctAMap.get(cB.i);
    return {
      id: cB.i,
      weaponId: cB.w,
      x: cA ? cA.x + (cB.x - cA.x) * t : cB.x,
      y: cA ? cA.y + (cB.y - cA.y) * t : cB.y,
      vx: 0,
      vy: 0,
      w: 30,
      h: 30,
      parachuting: cB.p === 1,
      grounded: cB.p === 0,
      life: 10,
      bobPhase: cB.b
    };
  });

  updateStandings(base);
  return base;
}
