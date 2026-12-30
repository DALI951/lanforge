import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  Flame,
  LogOut,
  Package,
  RotateCcw,
  Shield,
  Square,
  Trophy,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { soundEngine } from './audio';
import { ArtillerySimulation } from './simulation';
import { DestructibleTerrain, TERRAIN_THEMES } from './terrain';
import {
  AnyGamePacket,
  BASE_WATER_Y,
  ClientToHostPacket,
  CompactCrateSnap,
  CompactJetSnap,
  CompactProjSnap,
  FxEvent,
  GAME_TAG,
  GRAVITY,
  HostToClientPacket,
  MatchPhase,
  MAX_FIRE_SPEED,
  MIN_FIRE_SPEED,
  StandingEntry,
  TANK_RADIUS,
  TeamId,
  TerrainOp,
  TerrainType,
  WeaponId,
  WIND_ACCEL,
  WORLD_H,
  WORLD_W
} from './types';
import { WEAPON_LIST, WEAPONS_BY_ID } from './weapons';
import './artillery.css';

interface RenderTank {
  id: string;
  name: string;
  avatarColor: string;
  team: TeamId;
  isBot: boolean;
  x: number;
  y: number;
  tx: number; // target interpolated x
  ty: number; // target interpolated y
  vx: number;
  vy: number;
  angleDeg: number;
  tAngle: number;
  power: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  fuel: number;
  slopeAngle: number;
  facing: 1 | -1;
  grounded: boolean;
  weaponId: WeaponId;
  ammo: Record<WeaponId, number>;
  lastShotAngle: number | null;
  lastShotPower: number | null;
  kills: number;
  damageDealt: number;
  recoil: number;
  hitFlash: number;
  targetX: number;
  targetY: number;
  frozenTurns: number;
  lockedShot: boolean;
  jetpackFuel: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  smoke?: boolean;
  ring?: boolean;
  maxR?: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface LaserFlash {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
}

interface TeleportFlash {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
}

interface Cloud {
  x: number;
  y: number;
  w: number;
  h: number;
  speedScale: number;
  alpha: number;
}

interface Ember {
  x: number;
  y: number;
  len: number;
  speedScale: number;
  alpha: number;
}

interface HudSnapshot {
  phase: MatchPhase;
  round: number;
  turnTimer: number;
  wind: number;
  terrainType: TerrainType;
  mode: string;
  suddenDeath: boolean;
  banner: string;
  activePlayerId: string;
  myTank: RenderTank | null;
  tanks: RenderTank[];
  winnerLabel: string;
  winnerTeam: TeamId | null;
  standings: StandingEntry[];
}

const QUICK_WEAPONS: WeaponId[] = ['bazooka', 'mortar', 'cluster', 'digger', 'grenade', 'airstrike'];
const MAX_PARTICLES = 320;

export const ArtilleryStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<ArtillerySimulation | null>(null);
  const terrainRef = useRef<DestructibleTerrain | null>(null);
  const appliedOpCountRef = useRef<number>(0);

  // Live mutable render world (60-144Hz zero React re-render pressure!)
  const worldRef = useRef({
    tanks: [] as RenderTank[],
    projs: [] as CompactProjSnap[],
    projTrails: new Map<number, Array<{ x: number; y: number }>>(),
    crates: [] as CompactCrateSnap[],
    jets: [] as CompactJetSnap[],
    phase: 'turn_intro' as MatchPhase,
    round: 1,
    turnTimer: 20,
    wind: 0,
    waterLevel: BASE_WATER_Y,
    activePlayerId: '',
    banner: '',
    suddenDeath: false,
    terrainType: 'Canyon Ridge' as TerrainType,
    mode: room.mode,
    camX: WORLD_W * 0.5,
    camY: WORLD_H * 0.5,
    camZoom: 1.0,
    targetCamX: WORLD_W * 0.5,
    targetCamY: WORLD_H * 0.5,
    targetCamZoom: 1.0,
    shake: 0,
    flashAlpha: 0,
    flashColor: '#FFF7ED',
    particles: [] as Particle[],
    texts: [] as FloatingText[],
    lasers: [] as LaserFlash[],
    teleports: [] as TeleportFlash[],
    clouds: [] as Cloud[],
    embers: [] as Ember[],
    stars: [] as Array<{ x: number; y: number; r: number; tw: number }>,
    time: 0,
    overviewMode: false,
    pointerWorldX: WORLD_W * 0.5,
    pointerWorldY: WORLD_H * 0.5,
    pointerInCanvas: false,
    mouseDragging: false,
    charging: false,
    chargePower: 55,
    chargeDir: 1,
    localMoveDir: 0 as -1 | 0 | 1,
    lastAimSend: 0,
    lastMoveSend: 0,
    lastSyncReq: 0,
    viewScale: 1,
    viewOffsetX: 0,
    viewOffsetY: 0,
    renderCamX: WORLD_W * 0.5,
    renderCamY: WORLD_H * 0.5,
    renderCamZoom: 1.0
  });

  // Throttled UI HUD state (~15Hz)
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'turn_intro',
    round: 1,
    turnTimer: 20,
    wind: 0,
    terrainType: (room.settings.terrain as TerrainType) || 'Canyon Ridge',
    mode: room.mode,
    suddenDeath: false,
    banner: 'DEPLOYING ARTILLERY...',
    activePlayerId: '',
    myTank: null,
    tanks: [],
    winnerLabel: '',
    winnerTeam: null,
    standings: []
  });

  const [muted, setMuted] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [overview, setOverview] = useState(false);
  const [chargingUi, setChargingUi] = useState(false);
  const [localAngle, setLocalAngle] = useState(48);
  const [localPower, setLocalPower] = useState(62);
  const [localWeapon, setLocalWeapon] = useState<WeaponId>('bazooka');

  const selfId = room.selfPlayerId;
  const isHost = room.isHost;

  // Keep latest room ref for callbacks
  const roomRef = useRef(room);
  roomRef.current = room;

  // Seed atmospheric clouds, wind embers, and twilight stars once
  useEffect(() => {
    const w = worldRef.current;
    w.clouds = Array.from({ length: 14 }, (_, i) => ({
      x: (i / 14) * WORLD_W + Math.random() * 140,
      y: 70 + Math.random() * 240,
      w: 150 + Math.random() * 220,
      h: 26 + Math.random() * 34,
      speedScale: 0.4 + Math.random() * 0.9,
      alpha: 0.45 + Math.random() * 0.55
    }));
    w.embers = Array.from({ length: 42 }, () => ({
      x: Math.random() * WORLD_W,
      y: Math.random() * (WORLD_H - 90),
      len: 8 + Math.random() * 22,
      speedScale: 0.65 + Math.random() * 1.1,
      alpha: 0.25 + Math.random() * 0.55
    }));
    w.stars = Array.from({ length: 70 }, () => ({
      x: Math.random() * WORLD_W,
      y: Math.random() * 380,
      r: 0.8 + Math.random() * 1.6,
      tw: Math.random() * Math.PI * 2
    }));
  }, []);

  const canActNow = useCallback((): boolean => {
    const w = worldRef.current;
    const me = w.tanks.find((t) => t.id === selfId);
    if (!me || !me.alive) return false;
    if (w.mode === 'Simultaneous Aim') {
      return w.phase === 'simultaneous_aim' && !me.lockedShot;
    }
    return w.phase === 'aiming' && w.activePlayerId === selfId;
  }, [selfId]);

  const sendToHost = useCallback(
    (pkt: Omit<ClientToHostPacket, 'g' | 'playerId'>) => {
      if (isHost) {
        const sim = simRef.current;
        if (!sim) return;
        if (pkt.t === 'aim') {
          sim.handleAim(selfId, pkt.angle, pkt.power, pkt.weaponId, pkt.targetX, pkt.targetY);
        } else if (pkt.t === 'move') {
          sim.handleMove(selfId, pkt.dir ?? 0);
        } else if (pkt.t === 'fire') {
          sim.handleFire(selfId, pkt.angle, pkt.power, pkt.weaponId, pkt.targetX, pkt.targetY);
        }
        return;
      }
      const full: ClientToHostPacket = { g: GAME_TAG, playerId: selfId, ...pkt };
      void window.lanforge.lan.sendGamePacket(full);
    },
    [isHost, selfId]
  );

  const spawnFx = useCallback((fx: FxEvent) => {
    const w = worldRef.current;
    const pushParticle = (p: Particle) => {
      if (w.particles.length >= MAX_PARTICLES) {
        w.particles.shift();
      }
      w.particles.push(p);
    };
    switch (fx.kind) {
      case 'explode': {
        const count = fx.nuke ? 80 : fx.heavy ? 44 : 26;
        const speedBase = fx.nuke ? 460 : fx.heavy ? 310 : 220;
        w.shake = Math.min(28, w.shake + (fx.nuke ? 26 : fx.heavy ? 14 : 8));
        if (fx.nuke) {
          w.flashAlpha = 0.85;
          w.flashColor = '#ECFCCB';
        } else if (fx.heavy) {
          w.flashAlpha = Math.max(w.flashAlpha, 0.35);
          w.flashColor = fx.frost ? '#DBEAFE' : '#FFEDD5';
        }
        // Shockwave ring
        pushParticle({
          x: fx.x,
          y: fx.y,
          vx: 0,
          vy: 0,
          r: Math.max(8, fx.r * 0.2),
          maxR: fx.r * (fx.nuke ? 2.4 : 1.85),
          color: fx.frost ? '#BAE6FD' : fx.nuke ? '#ECFCCB' : '#FEF3C7',
          alpha: 0.9,
          life: 0,
          maxLife: fx.nuke ? 0.65 : 0.38,
          gravity: 0,
          ring: true
        });
        // Fiery core & debris chunks
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (0.2 + Math.random() * 0.95) * speedBase;
          const isSmoke = i % 3 === 0;
          const isDebris = i % 5 === 0 && !fx.nuke;
          pushParticle({
            x: fx.x + (Math.random() - 0.5) * fx.r * 0.3,
            y: fx.y + (Math.random() - 0.5) * fx.r * 0.3,
            vx: Math.cos(ang) * spd * (isSmoke ? 0.55 : 1),
            vy: Math.sin(ang) * spd * (isSmoke ? 0.5 : 1) - (isSmoke ? 60 : isDebris ? 140 : 40),
            r: isSmoke ? 10 + Math.random() * (fx.nuke ? 28 : 16) : isDebris ? 3 + Math.random() * 4 : 3 + Math.random() * 8,
            color: isSmoke
              ? fx.frost
                ? 'rgba(186, 230, 253, 0.7)'
                : 'rgba(38, 32, 36, 0.85)'
              : isDebris
                ? '#78350F'
                : i % 2 === 0
                  ? '#FEF08A'
                  : fx.color,
            alpha: 1,
            life: 0,
            maxLife: isSmoke ? 0.9 + Math.random() * 0.9 : 0.35 + Math.random() * 0.55,
            gravity: isSmoke ? -42 : isDebris ? 420 : 160,
            smoke: isSmoke
          });
        }
        // Nuke mushroom stem!
        if (fx.nuke) {
          for (let i = 0; i < 30; i++) {
            pushParticle({
              x: fx.x + (Math.random() - 0.5) * 44,
              y: fx.y - i * 4,
              vx: (Math.random() - 0.5) * 35,
              vy: -95 - Math.random() * 140,
              r: 20 + Math.random() * 26,
              color: i < 15 ? '#FACC15' : '#84CC16',
              alpha: 0.9,
              life: 0,
              maxLife: 1.4 + Math.random() * 0.8,
              gravity: -30,
              smoke: true
            });
          }
        }
        break;
      }
      case 'laser':
        w.lasers.push({ x1: fx.x1, y1: fx.y1, x2: fx.x2, y2: fx.y2, color: fx.color, life: 0, maxLife: 0.48 });
        w.shake = Math.min(20, w.shake + 9);
        break;
      case 'teleport':
        w.teleports.push({ x1: fx.x1, y1: fx.y1, x2: fx.x2, y2: fx.y2, color: fx.color, life: 0, maxLife: 0.62 });
        break;
      case 'damage':
      case 'crate':
        w.texts.push({
          x: fx.x,
          y: fx.y,
          vy: -48,
          text: fx.text,
          color: fx.color,
          life: 0,
          maxLife: 1.45
        });
        break;
      case 'splash':
        for (let i = 0; i < 24; i++) {
          const ang = -Math.PI * (0.15 + Math.random() * 0.7);
          const spd = 120 + Math.random() * 240;
          w.particles.push({
            x: fx.x + (Math.random() - 0.5) * 20,
            y: fx.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            r: 3 + Math.random() * 6,
            color: i % 4 === 0 && fx.color ? fx.color : '#BAE6FD',
            alpha: 0.95,
            life: 0,
            maxLife: 0.65 + Math.random() * 0.45,
            gravity: 480
          });
        }
        break;
      case 'bounce':
        for (let i = 0; i < 6; i++) {
          const ang = Math.random() * Math.PI * 2;
          w.particles.push({
            x: fx.x,
            y: fx.y,
            vx: Math.cos(ang) * (40 + Math.random() * 90),
            vy: Math.sin(ang) * (40 + Math.random() * 90) - 40,
            r: 2.5,
            color: '#FDE68A',
            alpha: 1,
            life: 0,
            maxLife: 0.28,
            gravity: 300
          });
        }
        break;
      case 'split':
        w.particles.push({
          x: fx.x,
          y: fx.y,
          vx: 0,
          vy: 0,
          r: 6,
          maxR: 48,
          color: fx.color,
          alpha: 0.95,
          life: 0,
          maxLife: 0.3,
          gravity: 0,
          ring: true
        });
        break;
      case 'quake':
        w.shake = Math.min(32, w.shake + 22 * fx.intensity);
        for (let i = 0; i < 40; i++) {
          w.particles.push({
            x: Math.random() * WORLD_W,
            y: 350 + Math.random() * 480,
            vx: (Math.random() - 0.5) * 140,
            vy: -120 - Math.random() * 200,
            r: 3 + Math.random() * 6,
            color: '#92400E',
            alpha: 0.9,
            life: 0,
            maxLife: 0.8 + Math.random() * 0.5,
            gravity: 460
          });
        }
        break;
      case 'girder':
        w.particles.push({
          x: fx.x,
          y: fx.y,
          vx: 0,
          vy: 0,
          r: 12,
          maxR: 62,
          color: '#CBD5E1',
          alpha: 0.8,
          life: 0,
          maxLife: 0.32,
          gravity: 0,
          ring: true
        });
        break;
      case 'fire_shot': {
        const rad = (fx.angleDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = -Math.sin(rad);
        w.shake = Math.min(18, w.shake + 4.5);
        for (let i = 0; i < 12; i++) {
          const sp = 50 + Math.random() * 140;
          const jitter = (Math.random() - 0.5) * 0.7;
          w.particles.push({
            x: fx.x,
            y: fx.y,
            vx: Math.cos(Math.atan2(sin, cos) + jitter) * sp,
            vy: Math.sin(Math.atan2(sin, cos) + jitter) * sp,
            r: 3 + Math.random() * 5,
            color: i % 2 === 0 ? '#FEF08A' : 'rgba(203,213,225,0.65)',
            alpha: 0.95,
            life: 0,
            maxLife: 0.25 + Math.random() * 0.3,
            gravity: -25,
            smoke: i % 2 === 1
          });
        }
        break;
      }
      case 'sfx':
        soundEngine.play(fx.sound, fx.gain ?? 1);
        break;
    }
  }, []);

  const applyInitState = useCallback(
    (pkt: Extract<HostToClientPacket, { t: 'init' }>) => {
      const w = worldRef.current;
      // Incremental catch-up if this is a sync_req replay for the SAME match seed!
      const sameTerrain =
        terrainRef.current &&
        terrainRef.current.seed === (pkt.config.seed >>> 0) &&
        terrainRef.current.type === pkt.config.terrainType &&
        pkt.opLog.length >= appliedOpCountRef.current;

      if (sameTerrain && terrainRef.current) {
        for (let i = appliedOpCountRef.current; i < pkt.opLog.length; i++) {
          terrainRef.current.applyOp(pkt.opLog[i]);
        }
        appliedOpCountRef.current = pkt.opLog.length;
        if (pkt.phase === 'game_over' && (pkt.standings?.length ?? 0) > 0) {
          w.phase = 'game_over';
          setHud((prev) => ({
            ...prev,
            phase: 'game_over',
            winnerLabel: pkt.winnerLabel ?? prev.winnerLabel,
            winnerTeam: pkt.winnerTeam ?? prev.winnerTeam,
            standings: pkt.standings ?? prev.standings
          }));
        }
        return;
      }

      terrainRef.current = new DestructibleTerrain(pkt.config.seed, pkt.config.terrainType, true);
      appliedOpCountRef.current = 0;
      for (const op of pkt.opLog) {
        terrainRef.current.applyOp(op);
        appliedOpCountRef.current++;
      }

      w.terrainType = pkt.config.terrainType;
      w.mode = pkt.config.mode;
      w.wind = pkt.wind;
      w.waterLevel = pkt.waterLevel;
      w.round = pkt.round;
      w.activePlayerId = pkt.activePlayerId;
      w.phase = pkt.phase;
      w.turnTimer = pkt.turnTimer;
      w.projs = [];
      w.projTrails.clear();
      w.crates = [];
      w.jets = [];
      w.particles = [];
      w.texts = [];
      w.lasers = [];
      w.teleports = [];
      w.shake = 0;
      w.flashAlpha = 0;
      w.tanks = pkt.tanks.map((t) => ({
        id: t.id,
        name: t.name,
        avatarColor: t.avatarColor,
        team: t.team,
        isBot: t.isBot,
        x: t.x,
        y: t.y,
        tx: t.x,
        ty: t.y,
        vx: t.vx,
        vy: t.vy,
        angleDeg: t.angleDeg,
        tAngle: t.angleDeg,
        power: t.power,
        hp: t.hp,
        maxHp: t.maxHp,
        alive: t.alive,
        fuel: t.fuel,
        slopeAngle: t.slopeAngle,
        facing: t.facing,
        grounded: t.grounded,
        weaponId: t.weaponId,
        ammo: { ...t.ammo },
        lastShotAngle: t.lastShotAngle,
        lastShotPower: t.lastShotPower,
        kills: t.kills,
        damageDealt: t.damageDealt,
        recoil: t.recoil,
        hitFlash: t.hitFlash,
        targetX: t.targetX,
        targetY: t.targetY,
        frozenTurns: t.frozenTurns,
        lockedShot: t.lockedShot,
        jetpackFuel: t.jetpackFuel
      }));

      const me = w.tanks.find((t) => t.id === selfId);
      if (me) {
        setLocalAngle(Math.round(me.angleDeg));
        setLocalPower(Math.round(me.power));
        setLocalWeapon(me.weaponId);
      }

      setHud((prev) => ({
        ...prev,
        phase: pkt.phase,
        round: pkt.round,
        turnTimer: pkt.turnTimer,
        wind: pkt.wind,
        terrainType: pkt.config.terrainType,
        mode: pkt.config.mode,
        suddenDeath: false,
        banner: pkt.winnerLabel ?? '',
        activePlayerId: pkt.activePlayerId,
        tanks: w.tanks.map((t) => ({ ...t })),
        myTank: me ? { ...me } : null,
        winnerLabel: pkt.winnerLabel ?? '',
        winnerTeam: pkt.winnerTeam ?? null,
        standings: pkt.standings ?? []
      }));
    },
    [selfId]
  );

  const applySnapshot = useCallback(
    (snap: Extract<HostToClientPacket, { t: 'snap' }>) => {
      const w = worldRef.current;
      w.phase = snap.phase;
      w.round = snap.round;
      w.turnTimer = snap.turnTimer;
      w.wind = snap.wind;
      w.waterLevel = snap.waterLevel;
      w.activePlayerId = snap.activePlayerId;
      w.banner = snap.banner;
      w.suddenDeath = snap.suddenDeath;
      w.targetCamX = snap.camX;
      w.targetCamY = snap.camY;
      w.targetCamZoom = snap.camZoom;
      w.crates = snap.crates;
      w.jets = snap.jets;
      w.projs = snap.projs;

      // Keep smooth local projectile ribbon trails
      const aliveProjIds = new Set<number>();
      for (const p of snap.projs) {
        aliveProjIds.add(p.id);
        let tr = w.projTrails.get(p.id);
        if (!tr) {
          tr = [];
          w.projTrails.set(p.id, tr);
        }
        const last = tr[tr.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 3) {
          tr.push({ x: p.x, y: p.y });
          if (tr.length > 22) tr.shift();
        }
      }
      for (const id of Array.from(w.projTrails.keys())) {
        if (!aliveProjIds.has(id)) w.projTrails.delete(id);
      }

      // Sync tanks (preserve zero-latency aim for local shooter while aiming!)
      const localAiming =
        (w.mode === 'Simultaneous Aim' && snap.phase === 'simultaneous_aim') ||
        (snap.phase === 'aiming' && snap.activePlayerId === selfId);

      for (const ct of snap.tanks) {
        const existing = w.tanks.find((x) => x.id === ct.id);
        if (!existing) continue;
        existing.tx = ct.x;
        existing.ty = ct.y;
        existing.vx = ct.vx;
        existing.vy = ct.vy;
        existing.hp = ct.hp;
        existing.alive = ct.al;
        existing.fuel = ct.f;
        existing.slopeAngle = ct.sl;
        existing.grounded = ct.g;
        existing.ammo = ct.am;
        existing.lastShotAngle = ct.la;
        existing.lastShotPower = ct.lp;
        existing.kills = ct.k;
        existing.damageDealt = ct.dd;
        existing.recoil = Math.max(existing.recoil, ct.rc);
        existing.hitFlash = Math.max(existing.hitFlash, ct.hf);
        existing.frozenTurns = ct.fr;
        existing.lockedShot = ct.lk;
        existing.jetpackFuel = ct.jp;

        if (!(ct.id === selfId && localAiming && !ct.lk)) {
          existing.tAngle = ct.a;
          existing.power = ct.p;
          existing.facing = ct.fc;
          existing.weaponId = ct.w;
          existing.targetX = ct.tx;
          existing.targetY = ct.ty;
        }
      }

      // Request full catchup replay if client ever missed a terrain op!
      if (!isHost && snap.opCount > appliedOpCountRef.current && performance.now() - w.lastSyncReq > 900) {
        w.lastSyncReq = performance.now();
        void window.lanforge.lan.sendGamePacket({ g: GAME_TAG, t: 'sync_req', playerId: selfId });
      }
    },
    [isHost, selfId]
  );

  // Start / Rematch helper (Host only)
  const startNewMatch = useCallback(() => {
    if (!isHost) return;
    soundEngine.unlock();
    worldRef.current.charging = false;
    worldRef.current.localMoveDir = 0;
    setChargingUi(false);
    setDrawerOpen(false);
    const sim = new ArtillerySimulation(roomRef.current, {
      onPacket: (pkt) => {
        if (pkt.t === 'snap') {
          applySnapshot(pkt);
        } else if (pkt.t === 'over') {
          setHud((prev) => ({
            ...prev,
            phase: 'game_over',
            winnerLabel: pkt.winnerLabel,
            winnerTeam: pkt.winnerTeam,
            standings: pkt.standings
          }));
        }
        void window.lanforge.lan.sendGamePacket(pkt);
      },
      onLocalTerrainOp: (op: TerrainOp) => {
        terrainRef.current?.applyOp(op);
        appliedOpCountRef.current++;
      },
      onLocalFx: (fx: FxEvent) => {
        spawnFx(fx);
      }
    });
    simRef.current = sim;
    const initPkt = sim.getInitPacket();
    if (initPkt.t === 'init') {
      applyInitState(initPkt);
      void window.lanforge.lan.sendGamePacket(initPkt);
    }
  }, [applyInitState, applySnapshot, isHost, spawnFx]);

  // Wire LAN packet listener + Host initialization
  useEffect(() => {
    const unsub = window.lanforge.lan.onGamePacket(({ fromId, payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as AnyGamePacket;
      if (pkt.g !== GAME_TAG) return;

      if (isHost) {
        if (fromId === selfId) return; // Ignore host's own echoed packets
        const sim = simRef.current;
        if (!sim) return;
        const c = pkt as ClientToHostPacket;
        if (c.t === 'aim') sim.handleAim(c.playerId, c.angle, c.power, c.weaponId, c.targetX, c.targetY);
        else if (c.t === 'move') sim.handleMove(c.playerId, c.dir ?? 0);
        else if (c.t === 'fire') sim.handleFire(c.playerId, c.angle, c.power, c.weaponId, c.targetX, c.targetY);
        else if (c.t === 'sync_req') {
          void window.lanforge.lan.sendGamePacket(sim.getInitPacket());
        }
        return;
      }

      // Client side: process Host packets
      const h = pkt as HostToClientPacket;
      if (h.t === 'init') {
        applyInitState(h);
      } else if (h.t === 'snap') {
        applySnapshot(h);
      } else if (h.t === 'op') {
        if (!terrainRef.current) return;
        if (h.idx === appliedOpCountRef.current) {
          terrainRef.current.applyOp(h.op);
          appliedOpCountRef.current = h.idx + 1;
        } else if (h.idx > appliedOpCountRef.current) {
          // Missed an earlier op — request incremental replay from host
          const w = worldRef.current;
          if (performance.now() - w.lastSyncReq > 500) {
            w.lastSyncReq = performance.now();
            void window.lanforge.lan.sendGamePacket({ g: GAME_TAG, t: 'sync_req', playerId: selfId });
          }
        }
      } else if (h.t === 'fx') {
        spawnFx(h.fx);
      } else if (h.t === 'over') {
        setHud((prev) => ({
          ...prev,
          phase: 'game_over',
          winnerLabel: h.winnerLabel,
          winnerTeam: h.winnerTeam,
          standings: h.standings
        }));
      }
    });

    if (isHost) {
      startNewMatch();
    } else {
      // Request initial state immediately upon mounting on client
      void window.lanforge.lan.sendGamePacket({ g: GAME_TAG, t: 'sync_req', playerId: selfId });
      const retry = window.setInterval(() => {
        if (!terrainRef.current) {
          void window.lanforge.lan.sendGamePacket({ g: GAME_TAG, t: 'sync_req', playerId: selfId });
        } else {
          window.clearInterval(retry);
        }
      }, 600);
      return () => {
        window.clearInterval(retry);
        unsub();
      };
    }

    return () => {
      unsub();
    };
  }, [applyInitState, applySnapshot, isHost, selfId, spawnFx, startNewMatch]);

  // Sync mid-match player disconnect/rejoin status on Host (non-deleting!)
  useEffect(() => {
    if (isHost && simRef.current) {
      simRef.current.syncRoster(room.players);
    }
  }, [isHost, room.players]);

  // Action helpers for HUD controls
  const lastUiSyncRef = useRef(0);
  const updateLocalAim = useCallback(
    (patch: { angle?: number; power?: number; weaponId?: WeaponId; targetX?: number; targetY?: number }, immediateUi = false) => {
      const w = worldRef.current;
      const me = w.tanks.find((t) => t.id === selfId);
      if (!me) return;
      const now = performance.now();
      const shouldSyncUi = immediateUi || now - lastUiSyncRef.current >= 66;
      if (patch.angle !== undefined) {
        const clamped = Math.max(0, Math.min(180, patch.angle));
        me.angleDeg = clamped;
        me.tAngle = clamped;
        me.facing = clamped <= 90 ? 1 : -1;
        if (shouldSyncUi) setLocalAngle(Math.round(clamped));
      }
      if (patch.power !== undefined) {
        const clamped = Math.max(5, Math.min(100, patch.power));
        me.power = clamped;
        if (shouldSyncUi) setLocalPower(Math.round(clamped));
      }
      if (shouldSyncUi) lastUiSyncRef.current = now;
      if (patch.weaponId !== undefined) {
        const rem = me.ammo[patch.weaponId];
        if (rem === -1 || rem > 0) {
          me.weaponId = patch.weaponId;
          setLocalWeapon(patch.weaponId);
          soundEngine.play('ui', 0.8);
        }
      }
      if (patch.targetX !== undefined) me.targetX = Math.max(40, Math.min(WORLD_W - 40, patch.targetX));
      if (patch.targetY !== undefined) me.targetY = Math.max(40, Math.min(WORLD_H - 40, patch.targetY));

      if (now - w.lastAimSend > 32 || patch.weaponId !== undefined) {
        w.lastAimSend = now;
        sendToHost({
          t: 'aim',
          angle: me.angleDeg,
          power: me.power,
          weaponId: me.weaponId,
          targetX: me.targetX,
          targetY: me.targetY
        });
      }
    },
    [selfId, sendToHost]
  );

  const triggerFire = useCallback(
    (powerOverride?: number, targetOverride?: { wx: number; wy: number }) => {
      soundEngine.unlock();
      if (!canActNow()) return;
      const w = worldRef.current;
      const me = w.tanks.find((t) => t.id === selfId);
      if (!me) return;
      const pwr = powerOverride ?? me.power;
      const tx = targetOverride ? Math.max(40, Math.min(WORLD_W - 40, targetOverride.wx)) : me.targetX;
      const ty = targetOverride ? Math.max(40, Math.min(WORLD_H - 40, targetOverride.wy)) : me.targetY;
      me.power = pwr;
      me.targetX = tx;
      me.targetY = ty;
      setLocalPower(Math.round(pwr));
      setDrawerOpen(false);
      const firedWeapon = me.weaponId;
      sendToHost({
        t: 'fire',
        angle: me.angleDeg,
        power: pwr,
        weaponId: firedWeapon,
        targetX: tx,
        targetY: ty
      });
      if (w.mode === 'Simultaneous Aim' && firedWeapon !== 'jetpack' && firedWeapon !== 'girder') {
        me.lockedShot = true;
      }
      // Keep UI weapon synced immediately if last round of limited weapon was spent
      const rem = me.ammo[firedWeapon];
      if (rem !== -1 && rem <= 1) {
        me.weaponId = 'bazooka';
        setLocalWeapon('bazooka');
      }
    },
    [canActNow, selfId, sendToHost]
  );

  // Keyboard bindings (A/D move, W/S aim, Space hold-charge fire, 1-9 weapons, Tab overview, E armory)
  useEffect(() => {
    const keys = new Set<string>();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      soundEngine.unlock();
      const code = e.code;

      if (code === 'Tab') {
        e.preventDefault();
        setOverview((prev) => {
          const next = !prev;
          worldRef.current.overviewMode = next;
          return next;
        });
        return;
      }

      if (code === 'KeyE') {
        setDrawerOpen((prev) => !prev);
        return;
      }

      if (code === 'Escape') {
        setDrawerOpen(false);
        return;
      }

      // 1-9 Weapon Hotkeys
      if (e.key >= '1' && e.key <= '9') {
        const wDef = WEAPON_LIST.find((x) => x.hotkey === e.key);
        if (wDef) updateLocalAim({ weaponId: wDef.id });
        return;
      }

      if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
        e.preventDefault();
      }

      if (code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (!canActNow()) return;
        const w = worldRef.current;
        const me = w.tanks.find((t) => t.id === selfId);
        if (!me) return;
        const def = WEAPONS_BY_ID[me.weaponId];
        if (def.instant) {
          triggerFire(me.power);
          return;
        }
        w.charging = true;
        w.chargePower = 12;
        w.chargeDir = 1;
        setChargingUi(true);
      }

      keys.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      keys.delete(code);
      if (code === 'Space' && worldRef.current.charging) {
        worldRef.current.charging = false;
        setChargingUi(false);
        triggerFire(worldRef.current.chargePower);
      }
    };

    // Continuous keyboard poll for super smooth angle/power/movement feel
    const timer = window.setInterval(() => {
      const w = worldRef.current;
      if (!canActNow()) {
        if (w.localMoveDir !== 0) {
          w.localMoveDir = 0;
          sendToHost({ t: 'move', dir: 0 });
        }
        return;
      }
      const me = w.tanks.find((t) => t.id === selfId);
      if (!me) return;

      const left = keys.has('KeyA') || keys.has('ArrowLeft');
      const right = keys.has('KeyD') || keys.has('ArrowRight');
      const moveDir: -1 | 0 | 1 = left && !right ? -1 : right && !left ? 1 : 0;
      if (moveDir !== w.localMoveDir) {
        w.localMoveDir = moveDir;
        sendToHost({ t: 'move', dir: moveDir });
      }

      const up = keys.has('KeyW') || keys.has('ArrowUp');
      const down = keys.has('KeyS') || keys.has('ArrowDown');
      if (up && !down) {
        updateLocalAim({ angle: me.angleDeg + 1.4 });
      } else if (down && !up) {
        updateLocalAim({ angle: me.angleDeg - 1.4 });
      }

      if (keys.has('KeyQ')) updateLocalAim({ power: me.power - 1.4 });
      if (keys.has('KeyR')) updateLocalAim({ power: me.power + 1.4 });

      if (w.charging) {
        w.chargePower += w.chargeDir * 1.9;
        if (w.chargePower >= 100) {
          w.chargePower = 100;
          w.chargeDir = -1;
        } else if (w.chargePower <= 10) {
          w.chargePower = 10;
          w.chargeDir = 1;
        }
        me.power = w.chargePower;
        const now = performance.now();
        if (now - lastUiSyncRef.current >= 66) {
          lastUiSyncRef.current = now;
          setLocalPower(Math.round(w.chargePower));
        }
      }
    }, 16);

    const onBlur = () => {
      keys.clear();
      const w = worldRef.current;
      if (w.charging) {
        w.charging = false;
        setChargingUi(false);
      }
      if (w.localMoveDir !== 0) {
        w.localMoveDir = 0;
        sendToHost({ t: 'move', dir: 0 });
      }
      w.mouseDragging = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [canActNow, selfId, sendToHost, triggerFire, updateLocalAim]);

  // Convert pointer client coords -> logical world coords
  const clientToWorld = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { wx: WORLD_W * 0.5, wy: WORLD_H * 0.5 };
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const w = worldRef.current;
    const wx = (sx - rect.width * 0.5) / (w.viewScale * w.renderCamZoom) + w.renderCamX;
    const wy = (sy - rect.height * 0.5) / (w.viewScale * w.renderCamZoom) + w.renderCamY;
    return { wx, wy };
  }, []);

  const aimFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const { wx, wy } = clientToWorld(clientX, clientY);
      const w = worldRef.current;
      w.pointerWorldX = wx;
      w.pointerWorldY = wy;
      if (!canActNow()) return;
      const me = w.tanks.find((t) => t.id === selfId);
      if (!me) return;
      const def = WEAPONS_BY_ID[me.weaponId];
      if (def.targeted) {
        updateLocalAim({ targetX: wx, targetY: wy });
        return;
      }
      const dx = wx - me.x;
      const dy = -(wy - (me.y - 5));
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg = dx >= 0 ? 0 : 180;
      const dist = Math.hypot(dx, dy);
      const pwr = Math.max(8, Math.min(100, dist / 2.9));
      updateLocalAim({ angle: deg, power: pwr });
    },
    [canActNow, clientToWorld, selfId, updateLocalAim]
  );

  // Main 60-144Hz Render + Host Fixed-Timestep Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = canvas.clientWidth || 1280;
    let height = canvas.clientHeight || 720;
    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      width = canvas.clientWidth || 1280;
      height = canvas.clientHeight || 720;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let raf = 0;
    let lastTs = performance.now();
    let simAccum = 0;
    let hudAccum = 0;

    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      const w = worldRef.current;
      w.time += dt;

      // Host authoritative simulation tick (60 Hz fixed)
      if (isHost && simRef.current) {
        simAccum += dt;
        const step = 1 / 60;
        let ticks = 0;
        while (simAccum >= step && ticks < 4) {
          simRef.current.step(step);
          simAccum -= step;
          ticks++;
        }
      }

      // Smooth tank position & angle interpolation
      const lerpAmt = 1 - Math.exp(-16 * dt);
      for (const t of w.tanks) {
        t.x += (t.tx - t.x) * lerpAmt;
        t.y += (t.ty - t.y) * lerpAmt;
        t.angleDeg += (t.tAngle - t.angleDeg) * lerpAmt;
        if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 4.5);
        if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dt * 3.5);
      }

      // Smooth camera tracking
      const goalX = w.overviewMode ? WORLD_W * 0.5 : w.targetCamX;
      const goalY = w.overviewMode ? WORLD_H * 0.5 : w.targetCamY;
      const goalZ = w.overviewMode ? 1.0 : w.targetCamZoom;
      const camLerp = 1 - Math.exp(-6 * dt);
      w.renderCamX += (goalX - w.renderCamX) * camLerp;
      w.renderCamY += (goalY - w.renderCamY) * camLerp;
      w.renderCamZoom += (goalZ - w.renderCamZoom) * camLerp;
      w.shake = Math.max(0, w.shake - dt * 32);
      w.flashAlpha = Math.max(0, w.flashAlpha - dt * 1.9);

      // Move atmospheric clouds & wind embers matching live crosswind!
      const windPush = w.wind * 4.2 + (w.wind === 0 ? 5 : Math.sign(w.wind) * 8);
      for (const c of w.clouds) {
        c.x += windPush * c.speedScale * dt;
        if (c.x - c.w > WORLD_W + 100) c.x = -c.w;
        if (c.x + c.w < -100) c.x = WORLD_W + c.w;
      }
      for (const em of w.embers) {
        em.x += w.wind * 9.5 * em.speedScale * dt;
        em.y += (14 + Math.abs(w.wind) * 0.4) * dt;
        if (em.x > WORLD_W + 40) em.x = -40;
        if (em.x < -40) em.x = WORLD_W + 40;
        if (em.y > w.waterLevel - 10) {
          em.y = -10;
          em.x = Math.random() * WORLD_W;
        }
      }

      // Advance particles, floating damage numbers, beams
      for (let i = w.particles.length - 1; i >= 0; i--) {
        const p = w.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          w.particles.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.ring && p.maxR) {
          p.r += (p.maxR - p.r) * (1 - Math.exp(-12 * dt));
        }
      }
      for (let i = w.texts.length - 1; i >= 0; i--) {
        const t = w.texts[i];
        t.life += dt;
        t.y += t.vy * dt;
        t.vy *= 0.94;
        if (t.life >= t.maxLife) w.texts.splice(i, 1);
      }
      for (let i = w.lasers.length - 1; i >= 0; i--) {
        w.lasers[i].life += dt;
        if (w.lasers[i].life >= w.lasers[i].maxLife) w.lasers.splice(i, 1);
      }
      for (let i = w.teleports.length - 1; i >= 0; i--) {
        w.teleports[i].life += dt;
        if (w.teleports[i].life >= w.teleports[i].maxLife) w.teleports.splice(i, 1);
      }

      // ------------ RENDER WORLD ------------
      const theme = TERRAIN_THEMES[w.terrainType] || TERRAIN_THEMES['Canyon Ridge'];

      // 1. Edge-to-edge twilight sky gradient (no black letterbox bars!)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, theme.skyTop);
      skyGrad.addColorStop(0.55, theme.skyMid);
      skyGrad.addColorStop(1, theme.skyBot);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // Compute fitted scale & shake
      const baseScale = Math.min(width / WORLD_W, height / WORLD_H);
      w.viewScale = baseScale;
      const sx = w.shake > 0.2 ? (Math.random() - 0.5) * w.shake : 0;
      const sy = w.shake > 0.2 ? (Math.random() - 0.5) * w.shake : 0;

      ctx.save();
      ctx.translate(width * 0.5 + sx, height * 0.5 + sy);
      ctx.scale(baseScale * w.renderCamZoom, baseScale * w.renderCamZoom);
      ctx.translate(-w.renderCamX, -w.renderCamY);

      // 2. Stars + glowing dusk sun/moon
      for (const st of w.stars) {
        const alpha = 0.25 + 0.45 * Math.sin(w.time * 1.4 + st.tw);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      const sunX = WORLD_W * 0.52;
      const sunY = w.terrainType === 'Cavern Arches' ? 210 : 340;
      const halo = ctx.createRadialGradient(sunX, sunY, 32, sunX, sunY, 310);
      halo.addColorStop(0, theme.sunGlow);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 310, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = theme.sunColor;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 68, 0, Math.PI * 2);
      ctx.fill();

      // 3. Distant parallax mountain ridge silhouettes
      ctx.fillStyle = theme.mountainFar;
      ctx.beginPath();
      ctx.moveTo(-400, WORLD_H);
      for (let x = -400; x <= WORLD_W + 400; x += 60) {
        const mh =
          530 -
          Math.sin(x * 0.0024 + 0.7) * 90 -
          Math.sin(x * 0.006 + 1.9) * 44 -
          Math.abs(Math.sin(x * 0.0014)) * 75;
        ctx.lineTo(x, mh);
      }
      ctx.lineTo(WORLD_W + 400, WORLD_H + 300);
      ctx.lineTo(-400, WORLD_H + 300);
      ctx.closePath();
      ctx.fill();

      // 4. Drifting clouds reflecting wind direction
      for (const c of w.clouds) {
        ctx.fillStyle = theme.cloudTint;
        ctx.globalAlpha = c.alpha;
        ctx.beginPath();
        ctx.roundRect(c.x - c.w * 0.5, c.y, c.w, c.h, c.h * 0.5);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(c.x - c.w * 0.28, c.y - c.h * 0.45, c.w * 0.52, c.h * 0.85, c.h * 0.5);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 5. Pixel-destructible terrain bitmap
      const terrain = terrainRef.current;
      if (terrain?.canvas) {
        ctx.drawImage(terrain.canvas, 0, 0);
      }

      // 6. Drifting wind embers / air streaks
      if (Math.abs(w.wind) > 1.2) {
        ctx.strokeStyle = theme.emberColor;
        ctx.lineWidth = 1.6;
        for (const em of w.embers) {
          const streak = (w.wind / 18) * em.len;
          ctx.globalAlpha = em.alpha * Math.min(1, Math.abs(w.wind) / 14);
          ctx.beginPath();
          ctx.moveTo(em.x, em.y);
          ctx.lineTo(em.x + streak, em.y + 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // 7. Parachute Supply Crates
      for (const c of w.crates) {
        const sway = c.g ? 0 : Math.sin(w.time * 2.8 + c.id) * 0.14;
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(sway);
        if (!c.g) {
          // Chute cords + canopy
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.7)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(-11, -10);
          ctx.lineTo(-22, -32);
          ctx.moveTo(11, -10);
          ctx.lineTo(22, -32);
          ctx.moveTo(0, -10);
          ctx.lineTo(0, -34);
          ctx.stroke();
          ctx.fillStyle = c.k === 'medkit' ? '#F8FAFC' : '#FDE68A';
          ctx.beginPath();
          ctx.arc(0, -30, 24, Math.PI, 0, false);
          ctx.closePath();
          ctx.fill();
        }
        // Glowing crate box
        ctx.fillStyle = c.k === 'medkit' ? '#F8FAFC' : '#1E293B';
        ctx.strokeStyle = c.k === 'medkit' ? '#EF4444' : '#FACC15';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect(-12, -12, 24, 24, 5);
        ctx.fill();
        ctx.stroke();
        if (c.k === 'medkit') {
          ctx.fillStyle = '#EF4444';
          ctx.fillRect(-3, -7, 6, 14);
          ctx.fillRect(-7, -3, 14, 6);
        } else {
          ctx.fillStyle = '#FACC15';
          ctx.fillRect(-12, -2, 24, 4);
          ctx.fillRect(-2, -12, 4, 24);
        }
        ctx.restore();
      }

      // 8. Aim Reticle, Ghost Previous-Shot Marker & Ballistic Preview Arc for Local Shooter
      const me = w.tanks.find((t) => t.id === selfId);
      const localCanAim =
        me &&
        me.alive &&
        ((w.mode === 'Simultaneous Aim' && w.phase === 'simultaneous_aim' && !me.lockedShot) ||
          (w.phase === 'aiming' && w.activePlayerId === selfId));

      if (localCanAim && me) {
        const wDef = WEAPONS_BY_ID[me.weaponId];
        if (wDef.targeted) {
          // Draw crisp AirStrike drop zone or Girder blueprint preview!
          ctx.save();
          if (me.weaponId === 'airstrike') {
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
            ctx.setLineDash([7, 5]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(me.targetX, 60);
            ctx.lineTo(me.targetX, w.waterLevel);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
            ctx.fillRect(me.targetX - 110, 60, 220, w.waterLevel - 60);
            ctx.beginPath();
            ctx.arc(me.targetX, me.targetY, 18, 0, Math.PI * 2);
            ctx.stroke();
          } else if (me.weaponId === 'girder') {
            const gAng = Math.abs(Math.cos((me.angleDeg * Math.PI) / 180)) < 0.35 ? Math.PI * 0.5 : 0;
            ctx.translate(me.targetX, me.targetY);
            ctx.rotate(gAng);
            ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
            ctx.strokeStyle = '#E2E8F0';
            ctx.setLineDash([6, 4]);
            ctx.lineWidth = 2;
            ctx.fillRect(-56, -8, 112, 16);
            ctx.strokeRect(-56, -8, 112, 16);
          }
          ctx.restore();
        } else {
          // Previous shot ghost tick!
          if (me.lastShotAngle !== null && me.lastShotPower !== null) {
            const gr = (me.lastShotAngle * Math.PI) / 180;
            const gDist = 38 + me.lastShotPower * 1.1;
            const gx = me.x + Math.cos(gr) * gDist;
            const gy = me.y - 5 - Math.sin(gr) * gDist;
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
            ctx.setLineDash([3, 4]);
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(me.x + Math.cos(gr) * 28, me.y - 5 - Math.sin(gr) * 28);
            ctx.lineTo(gx, gy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(gx, gy, 5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Live aiming ray + short trajectory dots
          const rad = (me.angleDeg * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          if (me.weaponId === 'laser') {
            ctx.save();
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
            ctx.setLineDash([10, 6]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(me.x + cos * 26, me.y - 5 - sin * 26);
            ctx.lineTo(me.x + cos * 900, me.y - 5 - sin * 900);
            ctx.stroke();
            ctx.restore();
          } else if (me.weaponId !== 'earthquake' && me.weaponId !== 'jetpack') {
            const spd = MIN_FIRE_SPEED + (MAX_FIRE_SPEED - MIN_FIRE_SPEED) * (me.power / 100);
            let px = me.x + cos * (TANK_RADIUS + 11);
            let py = me.y - 5 - sin * (TANK_RADIUS + 11);
            let vx = cos * spd;
            let vy = -sin * spd;
            for (let k = 0; k < 11; k++) {
              const stepDt = 0.055;
              vx += w.wind * WIND_ACCEL * wDef.windFactor * stepDt;
              vy += GRAVITY * wDef.gravityFactor * stepDt;
              px += vx * stepDt;
              py += vy * stepDt;
              ctx.fillStyle = wDef.color;
              ctx.globalAlpha = Math.max(0.15, 0.9 - k * 0.075);
              ctx.beginPath();
              ctx.arc(px, py, Math.max(2, 4.2 - k * 0.2), 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.globalAlpha = 1;
          }
        }
      }

      // 9. Armored Artillery Tanks
      for (const t of w.tanks) {
        if (!t.alive) continue;
        const isActive =
          w.mode === 'Simultaneous Aim'
            ? w.phase === 'simultaneous_aim' && !t.lockedShot
            : t.id === w.activePlayerId && (w.phase === 'aiming' || w.phase === 'turn_intro');

        ctx.save();
        ctx.translate(t.x, t.y);

        // Team / Turn beacon chevron overhead
        if (isActive) {
          const bob = Math.sin(w.time * 6) * 5;
          ctx.fillStyle = '#FACC15';
          ctx.beginPath();
          ctx.moveTo(0, -40 + bob);
          ctx.lineTo(-8, -52 + bob);
          ctx.lineTo(8, -52 + bob);
          ctx.closePath();
          ctx.fill();
        } else if (w.mode === 'Simultaneous Aim' && t.lockedShot) {
          ctx.fillStyle = '#22C55E';
          ctx.font = '800 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('LOCKED', 0, -42);
        }

        // Jetpack exhaust flame when hopping!
        if (t.jetpackFuel > 0) {
          ctx.fillStyle = '#FACC15';
          ctx.beginPath();
          ctx.moveTo(-8, 12);
          ctx.lineTo(0, 32 + Math.random() * 14);
          ctx.lineTo(8, 12);
          ctx.closePath();
          ctx.fill();
        }

        // Articulated turret barrel (drawn behind dome)
        const rad = (t.angleDeg * Math.PI) / 180;
        const recoilShift = t.recoil * 7;
        ctx.save();
        ctx.translate(0, -5);
        ctx.rotate(-rad);
        ctx.fillStyle = '#CBD5E1';
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(4 - recoilShift, -3.5, 25, 7, 2.5);
        ctx.fill();
        ctx.stroke();
        // Glowing muzzle tip accent
        ctx.fillStyle = WEAPONS_BY_ID[t.weaponId].color;
        ctx.fillRect(24 - recoilShift, -3.5, 5, 7);
        ctx.restore();

        // Chassis rotated gently to terrain slope
        ctx.save();
        ctx.rotate(t.slopeAngle);

        // Caterpillar treads
        ctx.fillStyle = '#0F172A';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-18, 4, 36, 12, 6);
        ctx.fill();
        ctx.stroke();
        // Road wheels
        ctx.fillStyle = '#94A3B8';
        for (let wx = -12; wx <= 12; wx += 8) {
          ctx.beginPath();
          ctx.arc(wx, 10, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }

        // Armored body hull
        ctx.fillStyle = t.hitFlash > 0.2 ? '#FFFFFF' : t.avatarColor;
        ctx.strokeStyle = '#090D16';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-16, -6, 32, 12, 4);
        ctx.fill();
        ctx.stroke();

        // Beveled turret dome
        ctx.beginPath();
        ctx.arc(0, -5, 10, Math.PI, 0, false);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Specular dome glint
        ctx.fillStyle = 'rgba(255,255,255,0.42)';
        ctx.beginPath();
        ctx.ellipse(-3, -10, 4, 2, -0.4, 0, Math.PI * 2);
        ctx.fill();

        // Frost overlay if EMP-frozen
        if (t.frozenTurns > 0) {
          ctx.strokeStyle = '#93C5FD';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, 22, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        // Diegetic nameplate + HP bar
        ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(4, 7, 15, 0.72)';
        ctx.fillRect(-26, -34, 52, 7);
        const hpRatio = Math.max(0, t.hp / t.maxHp);
        ctx.fillStyle = hpRatio > 0.55 ? '#22C55E' : hpRatio > 0.28 ? '#F59E0B' : '#F43F5E';
        ctx.fillRect(-25, -33, 50 * hpRatio, 5);

        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillText(t.name.slice(0, 10), 1, -37);
        ctx.fillStyle = t.id === selfId ? '#FEF08A' : '#F1F5F9';
        ctx.fillText(t.name.slice(0, 10), 0, -38);

        ctx.restore();
      }

      // 10. Fighter Jets (Air Strike!)
      for (const j of w.jets) {
        ctx.save();
        ctx.translate(j.x, j.y);
        ctx.scale(j.d, 1);
        // Afterburner flame
        ctx.fillStyle = '#FDBA74';
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.lineTo(-48 - Math.random() * 14, -4);
        ctx.lineTo(-48 - Math.random() * 14, 4);
        ctx.closePath();
        ctx.fill();
        // Sleek swept fuselage
        ctx.fillStyle = '#1E293B';
        ctx.strokeStyle = j.c;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(36, 0);
        ctx.lineTo(10, -7);
        ctx.lineTo(-28, -9);
        ctx.lineTo(-26, 7);
        ctx.lineTo(14, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Tailfin + cockpit glass
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.ellipse(12, -3, 8, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 11. Active Projectiles + glowing ribbon trails
      for (const p of w.projs) {
        const trail = w.projTrails.get(p.id);
        if (trail && trail.length > 1) {
          ctx.save();
          for (let i = 1; i < trail.length; i++) {
            const u = i / trail.length;
            ctx.strokeStyle = p.c;
            ctx.globalAlpha = u * 0.72;
            ctx.lineWidth = Math.max(1.5, p.r * 1.15 * u);
            ctx.beginPath();
            ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
            ctx.lineTo(trail[i].x, trail[i].y);
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        const ang = Math.atan2(p.vy, p.vx);
        ctx.rotate(ang);
        // Glowing halo
        ctx.fillStyle = p.c;
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.arc(0, 0, p.r * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.fillStyle = p.c;
        ctx.strokeStyle = p.ac;
        ctx.lineWidth = 1.6;
        if (p.k === 'grenade' || p.k === 'roller' || p.k === 'teleport') {
          ctx.beginPath();
          ctx.arc(0, 0, p.r + 1, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.ellipse(0, 0, p.r + 4, p.r - 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        // Live countdown fuse tag above grenade/roller
        if (p.fu > 0) {
          ctx.fillStyle = '#FEF08A';
          ctx.font = '800 11px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(p.fu.toFixed(1), p.x, p.y - 14);
        }
      }

      // 12. Piercing Laser Beams & Teleport Columns
      for (const l of w.lasers) {
        const u = 1 - l.life / l.maxLife;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = l.color;
        ctx.globalAlpha = u * 0.5;
        ctx.lineWidth = 34 * u;
        ctx.beginPath();
        ctx.moveTo(l.x1, l.y1);
        ctx.lineTo(l.x2, l.y2);
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.globalAlpha = u;
        ctx.lineWidth = 10 * u;
        ctx.beginPath();
        ctx.moveTo(l.x1, l.y1);
        ctx.lineTo(l.x2, l.y2);
        ctx.stroke();
        ctx.restore();
      }
      for (const tp of w.teleports) {
        const u = 1 - tp.life / tp.maxLife;
        ctx.save();
        ctx.fillStyle = tp.color;
        ctx.globalAlpha = u * 0.45;
        ctx.fillRect(tp.x1 - 16 * u, 0, 32 * u, tp.y1 + 20);
        ctx.fillRect(tp.x2 - 22 * u, 0, 44 * u, tp.y2 + 20);
        ctx.restore();
      }

      // 13. Explosions, Shockwaves & Smoke Particles (no per-particle save/restore!)
      for (const p of w.particles) {
        const u = 1 - p.life / p.maxLife;
        ctx.globalAlpha = Math.max(0, u * p.alpha);
        if (p.ring) {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.5, 6 * u);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.smoke ? p.r * (1 + (1 - u) * 0.7) : p.r * Math.max(0.25, u), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // 14. Animated Abyss Water + Foam Crest (rises in Sudden Death!)
      const waterGrad = ctx.createLinearGradient(0, w.waterLevel, 0, WORLD_H + 220);
      waterGrad.addColorStop(0, theme.waterTop);
      waterGrad.addColorStop(0.28, theme.waterMid);
      waterGrad.addColorStop(1, theme.waterBot);
      ctx.fillStyle = waterGrad;
      ctx.beginPath();
      ctx.moveTo(-400, WORLD_H + 300);
      for (let x = -400; x <= WORLD_W + 400; x += 40) {
        const wy = w.waterLevel + Math.sin(x * 0.015 + w.time * 2.8) * 5 + Math.cos(x * 0.032 - w.time * 1.9) * 2.5;
        ctx.lineTo(x, wy);
      }
      ctx.lineTo(WORLD_W + 400, WORLD_H + 300);
      ctx.closePath();
      ctx.fill();
      // Shimmering crest highlight
      ctx.strokeStyle = theme.waterFoam;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = -400; x <= WORLD_W + 400; x += 40) {
        const wy = w.waterLevel + Math.sin(x * 0.015 + w.time * 2.8) * 5 + Math.cos(x * 0.032 - w.time * 1.9) * 2.5;
        if (x === -400) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();

      // 15. Floating Damage & Crate Text Popups
      for (const ft of w.texts) {
        const u = 1 - ft.life / ft.maxLife;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, u * 1.4));
        ctx.font = '900 18px "Outfit", sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 4;
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }

      ctx.restore();

      // 16. Blinding Blast Flash Overlay
      if (w.flashAlpha > 0.01) {
        ctx.fillStyle = w.flashColor;
        ctx.globalAlpha = w.flashAlpha;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }

      // Throttled HUD React sync (~12Hz)
      hudAccum += dt;
      if (hudAccum >= 0.085) {
        hudAccum = 0;
        const meNow = w.tanks.find((t) => t.id === selfId) || null;
        if (meNow) {
          const curAmmo = meNow.ammo[meNow.weaponId];
          if (curAmmo === 0) {
            meNow.weaponId = 'bazooka';
            setLocalWeapon('bazooka');
          }
        }
        setHud((prev) => {
          if (prev.phase === 'game_over' && w.phase === 'game_over') return prev;
          return {
            ...prev,
            phase: w.phase,
            round: w.round,
            turnTimer: w.turnTimer,
            wind: w.wind,
            terrainType: w.terrainType,
            mode: w.mode,
            suddenDeath: w.suddenDeath,
            banner: w.banner,
            activePlayerId: w.activePlayerId,
            myTank: meNow ? { ...meNow, ammo: { ...meNow.ammo } } : null,
            tanks: w.tanks.map((t) => ({ ...t }))
          };
        });
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [isHost, selfId]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.muted = next;
  };

  const toggleOverview = () => {
    const next = !overview;
    setOverview(next);
    worldRef.current.overviewMode = next;
  };

  const myTank = hud.myTank;
  const activeCanAct =
    !!myTank &&
    myTank.alive &&
    ((hud.mode === 'Simultaneous Aim' && hud.phase === 'simultaneous_aim' && !myTank.lockedShot) ||
      (hud.phase === 'aiming' && hud.activePlayerId === selfId));

  const selectedDef = WEAPONS_BY_ID[localWeapon] ?? WEAPONS_BY_ID.bazooka;
  const myAmmo = myTank?.ammo ?? ({} as Record<WeaponId, number>);
  const windMax = hud.mode === 'High-Wind Chaos' ? 38 : 22;
  const windPct = Math.min(50, (Math.abs(hud.wind) / windMax) * 50);

  const fireBtnLabel = useMemo(() => {
    if (hud.mode === 'Simultaneous Aim') {
      if (myTank?.lockedShot) return 'LOCKED IN';
      if (localWeapon === 'jetpack') return 'BOOST';
      if (localWeapon === 'girder') return 'PLACE';
      return 'LOCK SHOT';
    }
    if (localWeapon === 'airstrike') return 'CALL STRIKE';
    if (localWeapon === 'girder') return 'PLACE STEEL';
    if (localWeapon === 'jetpack') return 'BOOST HOP';
    if (localWeapon === 'earthquake') return 'TRIGGER';
    if (localWeapon === 'laser') return 'FIRE LASER';
    return chargingUi ? `${Math.round(localPower)}%` : 'FIRE';
  }, [chargingUi, hud.mode, localPower, localWeapon, myTank?.lockedShot]);

  return (
    <div className="aw-root">
      <canvas
        ref={canvasRef}
        className={`aw-canvas ${activeCanAct ? '' : 'is-idle'}`}
        onPointerDown={(e) => {
          soundEngine.unlock();
          if (!activeCanAct) return;
          worldRef.current.mouseDragging = true;
          const pt = clientToWorld(e.clientX, e.clientY);
          aimFromPointer(e.clientX, e.clientY);
          const def = WEAPONS_BY_ID[localWeapon];
          if (def.targeted) {
            triggerFire(localPower, pt);
          }
        }}
        onPointerMove={(e) => {
          if (worldRef.current.mouseDragging && activeCanAct) {
            aimFromPointer(e.clientX, e.clientY);
          } else if (activeCanAct && WEAPONS_BY_ID[localWeapon].targeted) {
            aimFromPointer(e.clientX, e.clientY);
          }
        }}
        onPointerUp={() => {
          worldRef.current.mouseDragging = false;
        }}
        onPointerLeave={() => {
          worldRef.current.mouseDragging = false;
        }}
      />

      {/* TOP HUD BAR */}
      <div className="aw-topbar">
        <div className="aw-hud-group">
          <div className="aw-glass aw-chip aw-badge-mode">{hud.mode}</div>
          <div className="aw-glass aw-chip tabular">
            <span>RD {hud.round}</span>
            <span style={{ color: '#64748B' }}>•</span>
            <span style={{ color: '#CBD5E1', fontWeight: 600 }}>{hud.terrainType}</span>
          </div>
          {hud.suddenDeath && (
            <div className="aw-glass aw-chip aw-badge-sd">SUDDEN DEATH</div>
          )}
        </div>

        {/* CENTER HARDWARE INSTRUMENT: TIMER + WIND */}
        <div className="aw-glass aw-center-instrument">
          <div className="aw-timer-box">
            <span className={`aw-timer-val ${hud.turnTimer <= 5 && (hud.phase === 'aiming' || hud.phase === 'simultaneous_aim') ? 'is-urgent' : ''}`}>
              {Math.ceil(hud.turnTimer)}
            </span>
            <span className="aw-timer-lbl">
              {hud.phase === 'simultaneous_aim' ? 'LOCK' : 'TIME'}
            </span>
          </div>

          <div className="aw-divider" />

          <div className="aw-wind-gauge">
            <div className="aw-wind-label">
              <span style={{ color: hud.wind < -0.5 ? '#7DD3FC' : '#475569' }}>◄</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Wind size={12} color={Math.abs(hud.wind) > 16 ? '#FB923C' : '#94A3B8'} />
                WIND {hud.wind >= 0 ? `+${hud.wind.toFixed(1)}` : hud.wind.toFixed(1)}
              </span>
              <span style={{ color: hud.wind > 0.5 ? '#FDBA74' : '#475569' }}>►</span>
            </div>
            <div className="aw-wind-track">
              <div className="aw-wind-center-tick" />
              <div
                className="aw-wind-fill"
                style={{
                  left: hud.wind < 0 ? `${50 - windPct}%` : '50%',
                  width: `${windPct}%`,
                  background: hud.wind < 0
                    ? 'linear-gradient(90deg, #38BDF8, #0EA5E9)'
                    : 'linear-gradient(90deg, #F59E0B, #F43F5E)'
                }}
              />
            </div>
          </div>
        </div>

        {/* TOP RIGHT CONTROLS */}
        <div className="aw-hud-group">
          <button type="button" className={`aw-icon-btn ${overview ? 'is-active' : ''}`} onClick={toggleOverview} title="Toggle Overview Camera (Tab)">
            <Eye size={14} />
            {overview ? 'Full Map' : 'Auto Cam'}
          </button>
          <button type="button" className="aw-icon-btn" onClick={toggleMute} title={muted ? 'Unmute SFX' : 'Mute SFX'}>
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          {isHost && (
            <button type="button" className="aw-icon-btn" onClick={startNewMatch} title="Start fresh match">
              <RotateCcw size={14} />
              Rematch
            </button>
          )}
          {isHost && (
            <button type="button" className="aw-icon-btn" onClick={onExitToLobby}>
              <Square size={13} />
              Lobby
            </button>
          )}
          <button type="button" className="aw-icon-btn is-danger" onClick={onLeaveRoom}>
            <LogOut size={13} />
            Leave
          </button>
        </div>
      </div>

      {/* SQUAD ROSTER HEALTH STRIP */}
      <div className="aw-roster-strip">
        {hud.tanks.map((t) => {
          const isTurn =
            hud.mode !== 'Simultaneous Aim' &&
            t.id === hud.activePlayerId &&
            (hud.phase === 'aiming' || hud.phase === 'turn_intro');
          const pct = Math.max(0, (t.hp / t.maxHp) * 100);
          return (
            <div
              key={t.id}
              className={`aw-unit-pill ${isTurn ? 'is-turn' : ''} ${!t.alive ? 'is-dead' : ''}`}
            >
              <span className="aw-unit-dot" style={{ background: t.avatarColor }} />
              <div className="aw-unit-info">
                <div className="aw-unit-name-row">
                  <span className="aw-unit-name">
                    {t.team !== 'FFA' ? `[${t.team}] ` : ''}
                    {t.name}
                    {t.id === selfId ? ' •' : ''}
                  </span>
                  <span className="aw-unit-hp-num">{t.alive ? t.hp : 'KO'}</span>
                </div>
                <div className="aw-unit-bar">
                  <div
                    className="aw-unit-bar-fill"
                    style={{
                      width: `${pct}%`,
                      background: pct > 55 ? '#22C55E' : pct > 28 ? '#F59E0B' : '#F43F5E'
                    }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* CINEMATIC BANNER */}
      {hud.banner && hud.phase !== 'game_over' && (
        <div className="aw-banner">{hud.banner}</div>
      )}

      {/* COMPACT CONTROLS HINT */}
      <div className="aw-controls-hint">
        A/D Move • W/S or Drag Aim • Hold SPACE / Fire • 1–9 Weapons • E Arsenal • Tab Cam
      </div>

      {/* BOTTOM FIRING & WEAPON DECK */}
      <div className="aw-bottom-deck">
        <div className="aw-glass aw-control-bar">
          <div className="aw-stat-dial">
            <div className="aw-dial-head">
              <span>ANGLE</span>
              <strong>{Math.round(localAngle)}°</strong>
            </div>
            <input
              type="range"
              className="aw-slider"
              min={0}
              max={180}
              step={1}
              disabled={!activeCanAct}
              value={localAngle}
              onChange={(e) => updateLocalAim({ angle: Number(e.target.value) }, true)}
            />
          </div>

          <div className="aw-stat-dial is-wide">
            <div className="aw-dial-head">
              <span>POWER</span>
              <strong>{Math.round(localPower)}%</strong>
            </div>
            <input
              type="range"
              className="aw-slider"
              min={5}
              max={100}
              step={1}
              disabled={!activeCanAct}
              value={localPower}
              onChange={(e) => updateLocalAim({ power: Number(e.target.value) }, true)}
            />
          </div>

          <div className="aw-stat-dial" style={{ minWidth: 74 }}>
            <div className="aw-dial-head">
              <span>FUEL</span>
              <strong>{Math.round(myTank?.fuel ?? 0)}</strong>
            </div>
            <div className="aw-fuel-bar">
              <div className="aw-fuel-fill" style={{ width: `${Math.max(0, myTank?.fuel ?? 0)}%` }} />
            </div>
          </div>

          <button
            type="button"
            disabled={!activeCanAct}
            className={`aw-fire-btn ${chargingUi ? 'is-charging' : ''} ${myTank?.lockedShot && hud.mode === 'Simultaneous Aim' ? 'is-locked' : ''}`}
            onClick={() => triggerFire(localPower)}
          >
            {localWeapon === 'girder' ? <Shield size={16} /> : localWeapon === 'airstrike' ? <Crosshair size={16} /> : <Flame size={16} />}
            {fireBtnLabel}
          </button>
        </div>

        {/* WEAPON SELECTOR CLUSTER */}
        <div className="aw-weapon-cluster">
          {drawerOpen && (
            <div className="aw-glass aw-weapon-drawer">
              {WEAPON_LIST.map((wep) => {
                const count = myAmmo[wep.id] ?? 0;
                const available = count === -1 || count > 0;
                return (
                  <button
                    key={wep.id}
                    type="button"
                    disabled={!available}
                    className={`aw-wep-card ${localWeapon === wep.id ? 'is-selected' : ''}`}
                    style={{ '--wep-color': wep.color } as React.CSSProperties}
                    onClick={() => {
                      updateLocalAim({ weaponId: wep.id });
                      setDrawerOpen(false);
                    }}
                  >
                    <div className="aw-wep-top">
                      <span className="aw-wep-name">
                        <span className="aw-wep-dot" style={{ background: wep.color }} />
                        {wep.hotkey ? `${wep.hotkey}. ` : ''}
                        {wep.shortName}
                      </span>
                      <span className="aw-wep-ammo">{count === -1 ? '∞' : `×${count}`}</span>
                    </div>
                    <span className="aw-wep-desc">{wep.desc}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="aw-glass aw-quick-row">
            {QUICK_WEAPONS.map((wId) => {
              const wep = WEAPONS_BY_ID[wId];
              const count = myAmmo[wId] ?? 0;
              const available = count === -1 || count > 0;
              return (
                <button
                  key={wId}
                  type="button"
                  disabled={!available}
                  className={`aw-quick-btn ${localWeapon === wId ? 'is-selected' : ''}`}
                  style={{ '--wep-color': wep.color } as React.CSSProperties}
                  onClick={() => updateLocalAim({ weaponId: wId })}
                  title={wep.desc}
                >
                  <span className="aw-wep-dot" style={{ background: wep.color }} />
                  {wep.hotkey}
                  <span style={{ opacity: 0.72 }}>{count === -1 ? '∞' : count}</span>
                </button>
              );
            })}

            <button
              type="button"
              className={`aw-quick-btn ${drawerOpen ? 'is-selected' : ''}`}
              style={{ '--wep-color': selectedDef.color } as React.CSSProperties}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              <Package size={13} color={selectedDef.color} />
              <span>{selectedDef.shortName}</span>
              <span style={{ opacity: 0.65 }}>({WEAPON_LIST.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* VICTORY PODIUM OVERLAY */}
      {hud.phase === 'game_over' && (
        <div className="aw-overlay">
          <div className="aw-podium">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'rgba(250, 204, 21, 0.16)',
                  border: '1px solid rgba(250, 204, 21, 0.45)',
                  display: 'grid',
                  placeItems: 'center'
                }}
              >
                <Trophy size={24} color="#FACC15" />
              </div>
              <div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', letterSpacing: '0.12em', color: '#FDBA74' }}>
                  BATTLE COMPLETE • ROUND {hud.round}
                </div>
                <h2 className="aw-podium-title">{hud.winnerLabel || 'MATCH OVER'}</h2>
              </div>
            </div>

            <div className="aw-standings">
              <div
                className="aw-standing-row"
                style={{
                  background: 'transparent',
                  borderColor: 'transparent',
                  padding: '2px 12px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.64rem',
                  color: '#94A3B8',
                  textTransform: 'uppercase'
                }}
              >
                <span>#</span>
                <span>Gunner</span>
                <span style={{ textAlign: 'right' }}>HP</span>
                <span style={{ textAlign: 'right' }}>Kills</span>
                <span style={{ textAlign: 'right' }}>DMG</span>
              </div>
              {hud.standings.map((s, idx) => (
                <div key={s.id} className={`aw-standing-row ${idx === 0 ? 'is-winner' : ''}`}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: idx === 0 ? '#FACC15' : '#94A3B8' }}>
                    {idx + 1}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span className="aw-unit-dot" style={{ background: s.color }} />
                    <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.team !== 'FFA' ? `[${s.team}] ` : ''}
                      {s.name}
                    </span>
                  </div>
                  <span className="aw-standing-num">{s.alive ? s.hp : 'KO'}</span>
                  <span className="aw-standing-num">{s.kills}</span>
                  <span className="aw-standing-num">{s.damageDealt}</span>
                </div>
              ))}
            </div>

            <div className="aw-podium-actions">
              {isHost && (
                <>
                  <button type="button" className="aw-fire-btn" onClick={startNewMatch}>
                    <RotateCcw size={16} />
                    Rematch
                  </button>
                  <button type="button" className="aw-icon-btn" style={{ height: 44 }} onClick={onExitToLobby}>
                    <Square size={14} />
                    Back to Lobby
                  </button>
                </>
              )}
              <button type="button" className="aw-icon-btn is-danger" style={{ height: 44 }} onClick={onLeaveRoom}>
                <LogOut size={14} />
                Leave Room
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
