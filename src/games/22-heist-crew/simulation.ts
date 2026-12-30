import type { LobbyPlayer } from '@shared/types';
import { computeBotInput } from './ai';
import {
  CAMERA_DEFS,
  distToSegmentSq,
  getNextWaypoint,
  GUARD_ROUTES,
  isPointInVanZone,
  LASER_DEFS,
  pointInVisionCone,
  resolveCircleWalls,
  TERMINALS,
  VAN_ZONE,
  VAULT_CONSOLE,
  VAULT_LOOT_SLOTS
} from './map';
import {
  DRILL_DURATION_SEC,
  EMP_CAM_DISABLE_SEC,
  EMP_CAM_RADIUS,
  EMP_COOLDOWN_SEC,
  EMP_LOUD_COOLDOWN_SEC,
  EMP_RADIUS,
  EMP_STUN_SEC,
  GUARD_RADIUS,
  IN_DOWN,
  IN_DROP,
  IN_EMP,
  IN_INTERACT,
  IN_LEFT,
  IN_RIGHT,
  IN_STEALTH,
  IN_UP,
  PLAYER_BASE_SPEED,
  PLAYER_CARRY_MULT,
  PLAYER_DOWNED_SPEED,
  PLAYER_RADIUS,
  PLAYER_SNEAK_SPEED,
  REVIVE_SEC,
  TERMINAL_DISABLE_SEC,
  TERMINAL_HACK_SEC,
  type AlarmState,
  type FxEvent,
  type GuardState,
  type HeistPhase,
  type HostSnapshotPacket,
  type InteractKind,
  type ModeId,
  type PlayerInput,
  type SecurityLevel
} from './types';

export interface SimConfig {
  mode: ModeId;
  security: SecurityLevel;
  lootGoal: number;
  empEnabled: boolean;
  players: LobbyPlayer[];
}

interface SimPlayer {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  disconnected: boolean;
  rejoinInvulnSec: number;
  x: number;
  y: number;
  ang: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  reviveProg: number;
  carrying: number;
  sneaking: boolean;
  empCd: number;
  empCharges: number;
  empMaxCharges: number;
  interactProg: number;
  interactKind: InteractKind;
  spotted: number;
  inVan: boolean;
  laserImmunity: number;
  prevEmpPressed: boolean;
  prevDropPressed: boolean;
  prevInteractPressed: boolean;
  bagsDelivered: number;
  hacksDone: number;
  stunsDone: number;
  input: PlayerInput;
}

interface SimGuard {
  id: number;
  x: number;
  y: number;
  ang: number;
  swat: boolean;
  state: GuardState;
  alert: number;
  stunSec: number;
  routeIndex: number;
  wpIndex: number;
  speed: number;
  targetPlayerId: string | null;
  investigateX: number;
  investigateY: number;
  attackCd: number;
  loseSightTimer: number;
}

interface SimCamera {
  id: number;
  x: number;
  y: number;
  baseAngle: number;
  sweepAmp: number;
  sweepSpeed: number;
  phase: number;
  ang: number;
  fov: number;
  range: number;
  disabledSec: number;
  alert: number;
}

interface SimLaser {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  disabledSec: number;
}

interface SimTerminal {
  id: 'cameras' | 'lasers';
  label: string;
  x: number;
  y: number;
  radius: number;
  hackProg: number;
  disableSec: number;
}

interface SimBag {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  carrierId: string | null;
  secured: boolean;
}

const BAG_CASH_VALUE = 250000;
const AI_ACCOMPLICE_COLORS = ['#38BDF8', '#A78BFA'];
const AI_ACCOMPLICE_NAMES = ['Ghost-AI', 'Tech-AI'];

export class HeistCrewSimulation {
  public epoch = 1;
  private seq = 0;
  private mode: ModeId;
  private security: SecurityLevel;
  private lootGoal: number;
  private empEnabled: boolean;

  private phase: HeistPhase = 'infiltrate';
  private alarm: AlarmState = 'stealth';
  private alarmLevel = 0;
  private ghostIntact = true;
  private timeSec = 0;
  private timeLimitSec = 0;
  private lootSecured = 0;
  private cashTotal = 0;
  private escapeTimer = 0;

  private vaultDoorOpen = false;
  private vaultDoorSlide = 0;
  private drillPlanted = false;
  private drillProg = 0;
  private drillNoisePulse = 0;
  private drillSfxTimer = 0;
  private alarmSfxTimer = 0;
  private swatSpawnTimer = 14;
  private nextGuardId = 100;

  private banner = 'INFILTRATE BANK • HACK TERMINALS & DRILL THE VAULT';
  private bannerTimer = 4.5;
  private humanDownedUnrescuedTimer = 0;

  private players = new Map<string, SimPlayer>();
  private guards: SimGuard[] = [];
  private cameras: SimCamera[] = [];
  private lasers: SimLaser[] = [];
  private terminals: SimTerminal[] = [];
  private bags: SimBag[] = [];
  private fxQueue: FxEvent[] = [];

  constructor(cfg: SimConfig) {
    this.mode = cfg.mode;
    this.security = cfg.security;
    this.lootGoal = Math.max(3, Math.min(12, Math.round(cfg.lootGoal || 6)));
    this.empEnabled = cfg.empEnabled;
    this.initMatch(cfg.players);
  }

  public restart(lobbyPlayers: LobbyPlayer[]): void {
    this.epoch += 1;
    this.seq = 0;
    this.initMatch(lobbyPlayers);
  }

  private initMatch(lobbyPlayers: LobbyPlayer[]): void {
    this.phase = 'infiltrate';
    this.alarm = this.mode === 'Loud Assault' ? 'loud' : 'stealth';
    this.alarmLevel = this.mode === 'Loud Assault' ? 100 : 0;
    this.ghostIntact = this.mode !== 'Loud Assault';
    this.timeSec = 0;
    this.timeLimitSec = this.mode === 'Speedrun Heist' ? 180 : 0;
    this.lootSecured = 0;
    this.cashTotal = 0;
    this.escapeTimer = 0;

    this.vaultDoorOpen = false;
    this.vaultDoorSlide = 0;
    this.drillPlanted = false;
    this.drillProg = 0;
    this.drillNoisePulse = 0;
    this.drillSfxTimer = 0;
    this.alarmSfxTimer = 0;
    this.swatSpawnTimer = this.mode === 'Loud Assault' ? 8 : 14;
    this.nextGuardId = 100;
    this.fxQueue = [];
    this.humanDownedUnrescuedTimer = 0;

    this.banner =
      this.mode === 'Loud Assault'
        ? 'LOUD ASSAULT • EXTRA EMP CHARGES READY — BREACH THE VAULT!'
        : this.mode === 'Speedrun Heist'
          ? 'SPEEDRUN HEIST • 3:00 ON THE CLOCK — GO! GO! GO!'
          : 'SILENT GHOST • AVOID CAMERAS, HACK LASERS & DRILL THE VAULT';
    this.bannerTimer = 4.5;

    // Build crew roster: if solo (only 1 player total), add 2 helpful AI accomplices
    this.players.clear();
    const activeRoster = [...lobbyPlayers];
    if (activeRoster.length === 1) {
      for (let i = 0; i < 2; i++) {
        activeRoster.push({
          id: `ai-crew-${i + 1}`,
          name: AI_ACCOMPLICE_NAMES[i],
          avatarColor: AI_ACCOMPLICE_COLORS[i],
          avatarBadge: 'AI',
          isHost: false,
          isBot: true,
          ready: true,
          team: 'A',
          pingMs: 0,
          appVersion: '1.0.0',
          connectedAt: 0
        });
      }
    }

    const empMax = this.mode === 'Loud Assault' ? 2 : 1;
    activeRoster.forEach((lp, idx) => {
      const spread = (idx - (activeRoster.length - 1) * 0.5) * 38;
      this.players.set(lp.id, {
        id: lp.id,
        name: lp.name || `Crew ${idx + 1}`,
        color: lp.avatarColor || '#F59E0B',
        isBot: lp.isBot,
        disconnected: !lp.isBot && Boolean(lp.disconnected),
        rejoinInvulnSec: 0,
        x: VAN_ZONE.cx + Math.max(-160, Math.min(160, spread)),
        y: VAN_ZONE.y - 8 + (idx % 2) * 18,
        ang: -Math.PI * 0.5,
        hp: 100,
        maxHp: 100,
        downed: false,
        reviveProg: 0,
        carrying: -1,
        sneaking: false,
        empCd: 0,
        empCharges: empMax,
        empMaxCharges: empMax,
        interactProg: 0,
        interactKind: 'none',
        spotted: 0,
        inVan: true,
        laserImmunity: 0,
        prevEmpPressed: false,
        prevDropPressed: false,
        prevInteractPressed: false,
        bagsDelivered: 0,
        hacksDone: 0,
        stunsDone: 0,
        input: { bits: 0, aimAngle: -Math.PI * 0.5 }
      });
    });

    // Security cameras
    const camSpeedMult =
      this.security === 'Fort Knox' ? 1.28 : this.security === 'High' ? 1.12 : 1;
    const camRangeBonus =
      this.security === 'Fort Knox' ? 32 : this.security === 'High' ? 16 : 0;
    this.cameras = CAMERA_DEFS.map((c) => ({
      ...c,
      sweepSpeed: c.sweepSpeed * camSpeedMult,
      range: c.range + camRangeBonus,
      ang: c.baseAngle,
      disabledSec: 0,
      alert: 0
    }));

    // Laser grids
    this.lasers = LASER_DEFS.map((l) => ({
      ...l,
      disabledSec: 0
    }));

    // Security terminals
    this.terminals = TERMINALS.map((t) => ({
      ...t,
      hackProg: 0,
      disableSec: 0
    }));

    // Patrol guards
    const guardCount =
      this.security === 'Fort Knox' ? 5 : this.security === 'High' ? 5 : 4;
    const guardSpeedMult =
      this.security === 'Fort Knox' ? 1.18 : this.security === 'High' ? 1.08 : 1;
    this.guards = [];
    for (let i = 0; i < guardCount; i++) {
      const route = GUARD_ROUTES[i];
      const startPt = route.points[0];
      this.guards.push({
        id: route.id,
        x: startPt.x,
        y: startPt.y,
        ang: 0,
        swat: this.mode === 'Loud Assault' && i >= 3,
        state: 'patrol',
        alert: 0,
        stunSec: 0,
        routeIndex: i,
        wpIndex: 1 % route.points.length,
        speed: route.speed * guardSpeedMult,
        targetPlayerId: null,
        investigateX: startPt.x,
        investigateY: startPt.y,
        attackCd: 0,
        loseSightTimer: 0
      });
    }

    // Gold loot bags inside the vault
    const totalBags = Math.min(VAULT_LOOT_SLOTS.length, Math.max(this.lootGoal + 2, 8));
    this.bags = [];
    for (let i = 0; i < totalBags; i++) {
      const slot = VAULT_LOOT_SLOTS[i];
      this.bags.push({
        id: i + 1,
        x: slot.x,
        y: slot.y,
        vx: 0,
        vy: 0,
        carrierId: null,
        secured: false
      });
    }

    if (this.mode === 'Loud Assault') {
      this.fxQueue.push({ t: 'sfx', k: 'alarm' });
    }
  }

  public syncPlayersRoster(lobbyPlayers: LobbyPlayer[]): void {
    const byId = new Map(lobbyPlayers.map((p) => [p.id, p]));
    // NEVER delete players mid-match — preserve HP, EMP charges, position & heist stats across disconnect/rejoin!
    for (const [id, p] of this.players.entries()) {
      if (p.isBot) continue;
      const lp = byId.get(id);
      const nowDisconnected = !lp || Boolean(lp.disconnected);

      if (nowDisconnected && !p.disconnected) {
        p.disconnected = true;
        // Safely drop any carried gold bag so teammates can finish the quota
        if (p.carrying >= 0) {
          const bag = this.bags.find((b) => b.id === p.carrying);
          if (bag && !bag.secured) {
            bag.carrierId = null;
            bag.x = p.x;
            bag.y = p.y;
            bag.vx = 0;
            bag.vy = 0;
          }
          p.carrying = -1;
        }
        // Zero inputs & active interaction flags while offline
        p.input = { bits: 0, aimAngle: p.ang };
        p.sneaking = false;
        p.interactKind = 'none';
        p.interactProg = 0;
        p.prevEmpPressed = false;
        p.prevDropPressed = false;
        p.prevInteractPressed = false;
      } else if (!nowDisconnected && p.disconnected) {
        // Player rejoined — restore control with brief invuln/safety and all stats preserved
        p.disconnected = false;
        if (lp?.name) p.name = lp.name;
        p.rejoinInvulnSec = 3.0;
        p.laserImmunity = Math.max(p.laserImmunity, 3.0);
        p.spotted = 0;
        p.input = { bits: 0, aimAngle: p.ang };
      } else if (!nowDisconnected && lp?.name) {
        p.name = lp.name;
      }
    }

    const empMax = this.mode === 'Loud Assault' ? 2 : 1;
    for (const lp of lobbyPlayers) {
      if (!this.players.has(lp.id)) {
        this.players.set(lp.id, {
          id: lp.id,
          name: lp.name || 'Crew',
          color: lp.avatarColor || '#F59E0B',
          isBot: lp.isBot,
          disconnected: !lp.isBot && Boolean(lp.disconnected),
          rejoinInvulnSec: 0,
          x: VAN_ZONE.cx,
          y: VAN_ZONE.y,
          ang: -Math.PI * 0.5,
          hp: 100,
          maxHp: 100,
          downed: false,
          reviveProg: 0,
          carrying: -1,
          sneaking: false,
          empCd: 0,
          empCharges: empMax,
          empMaxCharges: empMax,
          interactProg: 0,
          interactKind: 'none',
          spotted: 0,
          inVan: true,
          laserImmunity: 0,
          prevEmpPressed: false,
          prevDropPressed: false,
          prevInteractPressed: false,
          bagsDelivered: 0,
          hacksDone: 0,
          stunsDone: 0,
          input: { bits: 0, aimAngle: -Math.PI * 0.5 }
        });
      }
    }
  }

  public setPlayerInput(playerId: string, input: PlayerInput): void {
    const p = this.players.get(playerId);
    if (!p || p.isBot || p.disconnected) return;
    p.input = input;
  }

  public step(rawDt: number): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    if (this.phase === 'victory' || this.phase === 'failed') return;

    this.timeSec += dt;
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    }

    // Check Speedrun timer
    if (this.timeLimitSec > 0 && this.timeSec >= this.timeLimitSec) {
      this.phase = 'failed';
      this.banner = 'TIME EXPIRED • POLICE LOCKED DOWN THE BLOCK!';
      this.fxQueue.push({ t: 'sfx', k: 'fail' });
      return;
    }

    // Compute AI accomplice inputs
    const playerList = Array.from(this.players.values());
    const activePlayersForAi = playerList.filter((pl) => !pl.disconnected);
    let botIdx = 0;
    for (const p of playerList) {
      if (!p.isBot) continue;
      p.input = computeBotInput(p, {
        botIndex: botIdx++,
        alarm: this.alarm,
        empEnabled: this.empEnabled,
        vaultOpen: this.vaultDoorOpen,
        drillPlanted: this.drillPlanted,
        lootSecured: this.lootSecured,
        lootGoal: this.lootGoal,
        players: activePlayersForAi,
        guards: this.guards,
        terminals: this.terminals,
        bags: this.bags
      });
    }

    // 1. Update Terminals & Laser/Camera disable timers
    for (const term of this.terminals) {
      if (term.disableSec > 0) {
        term.disableSec = Math.max(0, term.disableSec - dt);
      }
    }
    for (const cam of this.cameras) {
      if (cam.disabledSec > 0) {
        cam.disabledSec = Math.max(0, cam.disabledSec - dt);
        cam.alert = Math.max(0, cam.alert - dt * 2);
      } else {
        cam.ang =
          cam.baseAngle +
          Math.sin(this.timeSec * cam.sweepSpeed + cam.phase) * cam.sweepAmp;
      }
    }
    for (const las of this.lasers) {
      if (las.disabledSec > 0) {
        las.disabledSec = Math.max(0, las.disabledSec - dt);
      }
    }

    // 2. Update Players (movement, EMP, interactions, bag pickup/drop, van deposit)
    const empRechargeSec =
      this.mode === 'Loud Assault' ? EMP_LOUD_COOLDOWN_SEC : EMP_COOLDOWN_SEC;

    for (const p of playerList) {
      p.spotted = Math.max(0, p.spotted - dt * 0.45);
      p.laserImmunity = Math.max(0, p.laserImmunity - dt);
      p.rejoinInvulnSec = Math.max(0, p.rejoinInvulnSec - dt);
      p.interactKind = 'none';
      p.interactProg = 0;

      if (p.disconnected) {
        p.sneaking = false;
        p.inVan = isPointInVanZone(p.x, p.y);
        continue;
      }

      // Recharge EMP
      if (p.empCharges < p.empMaxCharges) {
        p.empCd -= dt;
        if (p.empCd <= 0) {
          p.empCharges += 1;
          p.empCd = p.empCharges < p.empMaxCharges ? empRechargeSec : 0;
        }
      } else {
        p.empCd = 0;
      }

      const bits = p.input.bits;
      let mx = 0;
      let my = 0;
      if (bits & IN_LEFT) mx -= 1;
      if (bits & IN_RIGHT) mx += 1;
      if (bits & IN_UP) my -= 1;
      if (bits & IN_DOWN) my += 1;
      const mlen = Math.hypot(mx, my);
      if (mlen > 0) {
        mx /= mlen;
        my /= mlen;
      }

      p.sneaking = !p.downed && (bits & IN_STEALTH) !== 0;

      let speed = PLAYER_BASE_SPEED;
      if (p.downed) {
        speed = PLAYER_DOWNED_SPEED;
      } else if (p.sneaking) {
        speed = PLAYER_SNEAK_SPEED;
      }
      if (p.carrying >= 0 && !p.downed) {
        speed *= PLAYER_CARRY_MULT;
      }

      if (mlen > 0) {
        const res = resolveCircleWalls(
          p.x + mx * speed * dt,
          p.y + my * speed * dt,
          PLAYER_RADIUS,
          !this.vaultDoorOpen
        );
        p.x = res.x;
        p.y = res.y;
      }
      p.ang = p.input.aimAngle;
      p.inVan = isPointInVanZone(p.x, p.y);

      // Update carried bag position & auto-deposit at Getaway Van
      if (p.carrying >= 0) {
        const bag = this.bags.find((b) => b.id === p.carrying);
        if (bag && !bag.secured) {
          bag.x = p.x - Math.cos(p.ang) * 10;
          bag.y = p.y - Math.sin(p.ang) * 10;
          if (p.inVan && !p.downed) {
            bag.secured = true;
            bag.carrierId = null;
            p.carrying = -1;
            p.bagsDelivered += 1;
            this.lootSecured += 1;
            this.cashTotal += BAG_CASH_VALUE;
            this.fxQueue.push(
              { t: 'cash', x: VAN_ZONE.cx, y: VAN_ZONE.cy, txt: `+$250K`, c: '#34D399' },
              { t: 'sfx', k: 'cash' }
            );
            if (this.lootSecured === this.lootGoal) {
              this.phase = 'escape';
              this.setBanner('LOOT QUOTA MET! GET TO THE GETAWAY VAN!', 5);
            }
          }
        } else {
          p.carrying = -1;
        }
      }

      // Drop / Throw bag (G)
      const dropPressed = (bits & IN_DROP) !== 0;
      if (dropPressed && !p.prevDropPressed && !p.downed && p.carrying >= 0) {
        const bag = this.bags.find((b) => b.id === p.carrying);
        if (bag) {
          bag.carrierId = null;
          bag.x = p.x + Math.cos(p.ang) * 16;
          bag.y = p.y + Math.sin(p.ang) * 16;
          bag.vx = Math.cos(p.ang) * 320;
          bag.vy = Math.sin(p.ang) * 320;
          this.fxQueue.push({ t: 'sfx', k: 'drop' });
        }
        p.carrying = -1;
      }
      p.prevDropPressed = dropPressed;

      // EMP Gadget (Q or Space)
      const empPressed = (bits & IN_EMP) !== 0;
      if (
        empPressed &&
        !p.prevEmpPressed &&
        !p.downed &&
        this.empEnabled &&
        p.empCharges > 0
      ) {
        p.empCharges -= 1;
        if (p.empCd <= 0) p.empCd = empRechargeSec;
        this.triggerEmp(p);
      }
      p.prevEmpPressed = empPressed;

      // Interactions (Hold/Tap E)
      const interactPressed = (bits & IN_INTERACT) !== 0;
      if (interactPressed && !p.downed) {
        this.handlePlayerInteract(p, playerList, dt, !p.prevInteractPressed);
      }
      p.prevInteractPressed = interactPressed;
    }

    // 3. Update thrown gold bags physics
    for (const bag of this.bags) {
      if (bag.secured || bag.carrierId !== null) continue;
      if (Math.abs(bag.vx) > 2 || Math.abs(bag.vy) > 2) {
        const res = resolveCircleWalls(
          bag.x + bag.vx * dt,
          bag.y + bag.vy * dt,
          12,
          !this.vaultDoorOpen
        );
        bag.x = res.x;
        bag.y = res.y;
        const drag = Math.exp(-7 * dt);
        bag.vx *= drag;
        bag.vy *= drag;
        // Thrown right into the van? Auto-secure!
        if (isPointInVanZone(bag.x, bag.y)) {
          bag.secured = true;
          bag.vx = 0;
          bag.vy = 0;
          this.lootSecured += 1;
          this.cashTotal += BAG_CASH_VALUE;
          this.fxQueue.push(
            { t: 'cash', x: bag.x, y: bag.y, txt: `+$250K`, c: '#34D399' },
            { t: 'sfx', k: 'cash' }
          );
          if (this.lootSecured === this.lootGoal) {
            this.phase = 'escape';
            this.setBanner('LOOT QUOTA MET! GET TO THE GETAWAY VAN!', 5);
          }
        }
      }
    }

    // 4. Update Thermal Drill & Vault Door
    if (this.drillPlanted && !this.vaultDoorOpen) {
      this.drillProg = Math.min(1, this.drillProg + dt / DRILL_DURATION_SEC);
      this.drillNoisePulse = (this.drillNoisePulse + dt * 1.4) % 1;
      this.drillSfxTimer -= dt;
      if (this.drillSfxTimer <= 0) {
        this.drillSfxTimer = 0.24;
        this.fxQueue.push(
          { t: 'spark', x: VAULT_CONSOLE.x, y: VAULT_CONSOLE.y - 36 },
          { t: 'sfx', k: 'drill' }
        );
      }

      // Nearby guards hear the drill!
      for (const g of this.guards) {
        if (g.state === 'stunned' || g.state === 'chase') continue;
        const d = Math.hypot(g.x - VAULT_CONSOLE.x, g.y - VAULT_CONSOLE.y);
        if (d < 275) {
          g.state = 'alert';
          g.investigateX = VAULT_CONSOLE.x;
          g.investigateY = VAULT_CONSOLE.y;
          g.alert = Math.min(1, g.alert + dt * 0.45);
          if (g.alert >= 1) {
            this.addAlarm(28, 'GUARD HEARD THE THERMAL DRILL!');
          }
        }
      }

      if (this.drillProg >= 1) {
        this.vaultDoorOpen = true;
        this.phase = this.lootSecured >= this.lootGoal ? 'escape' : 'loot';
        this.setBanner('VAULT BREACHED! GRAB GOLD BAGS & HAUL TO THE VAN!', 4.5);
        this.fxQueue.push(
          { t: 'vault_open', x: 800, y: 360 },
          { t: 'sfx', k: 'vault_open' }
        );
      }
    }
    if (this.vaultDoorOpen && this.vaultDoorSlide < 1) {
      this.vaultDoorSlide = Math.min(1, this.vaultDoorSlide + dt * 1.8);
    }

    // 5. Laser Grid collision checks
    for (const las of this.lasers) {
      if (las.disabledSec > 0) continue;
      for (const p of playerList) {
        if (p.downed || p.disconnected || p.laserImmunity > 0 || p.rejoinInvulnSec > 0) continue;
        const d2 = distToSegmentSq(p.x, p.y, las.x1, las.y1, las.x2, las.y2);
        if (d2 <= (PLAYER_RADIUS + 4) * (PLAYER_RADIUS + 4)) {
          p.laserImmunity = 1.25;
          this.damagePlayer(p, 20);
          this.fxQueue.push(
            { t: 'zap', x: p.x, y: p.y },
            { t: 'sfx', k: 'laser_zap' }
          );
          const spike = this.security === 'Standard' ? 52 : 100;
          this.addAlarm(spike, 'LASER GRID TRIPPED!');
        }
      }
    }

    // 6. Camera Vision Cone checks
    const detectMult =
      this.security === 'Fort Knox' ? 1.45 : this.security === 'High' ? 1.22 : 1;
    for (const cam of this.cameras) {
      if (cam.disabledSec > 0) continue;
      let sawSomeone = false;
      for (const p of playerList) {
        if (p.downed || p.inVan || p.disconnected || p.rejoinInvulnSec > 0) continue;
        if (
          pointInVisionCone(
            cam.x,
            cam.y,
            cam.ang,
            cam.fov,
            cam.range,
            p.x,
            p.y,
            !this.vaultDoorOpen
          )
        ) {
          sawSomeone = true;
          const sneakFactor = p.sneaking ? 0.45 : 1;
          const rate = 0.95 * detectMult * sneakFactor;
          cam.alert = Math.min(1, cam.alert + dt * rate);
          p.spotted = Math.min(1, p.spotted + dt * rate * 1.15);
          if (cam.alert >= 0.98) {
            this.addAlarm(dt * 55 * detectMult, 'SECURITY CAMERA SPOTTED CREW!');
          }
        }
      }
      if (!sawSomeone) {
        cam.alert = Math.max(0, cam.alert - dt * 0.55);
      }
    }

    // 7. Guards AI & Vision Cones
    this.updateGuards(playerList, dt, detectMult);

    // 8. Alarm decay / Loud Mode SWAT reinforcements
    if (this.alarm !== 'loud') {
      if (this.alarmLevel > 0) {
        this.alarmLevel = Math.max(0, this.alarmLevel - dt * 3.5);
        this.alarm = this.alarmLevel > 15 ? 'suspicious' : 'stealth';
      }
    } else {
      this.alarmSfxTimer -= dt;
      if (this.alarmSfxTimer <= 0) {
        this.alarmSfxTimer = 2.6;
        this.fxQueue.push({ t: 'sfx', k: 'alarm' });
      }
      const maxGuards =
        this.security === 'Fort Knox' ? 9 : this.security === 'High' ? 8 : 7;
      this.swatSpawnTimer -= dt;
      if (this.swatSpawnTimer <= 0 && this.guards.length < maxGuards) {
        this.swatSpawnTimer = this.security === 'Fort Knox' ? 11 : 15;
        this.spawnSwatUnit();
      }
    }

    // 9. Check Lose Condition (all connected crew downed, or all connected humans downed with no AI rescue succeeding)
    const connectedPlayers = playerList.filter((p) => !p.disconnected);
    const standing = connectedPlayers.filter((p) => !p.downed);
    if (standing.length === 0 && connectedPlayers.length > 0) {
      this.humanDownedUnrescuedTimer = 0;
      this.phase = 'failed';
      this.banner = 'CREW BUSTED • EVERYONE DOWN!';
      this.fxQueue.push({ t: 'sfx', k: 'fail' });
      return;
    }

    const humans = connectedPlayers.filter((p) => !p.isBot);
    const standingHumans = humans.filter((p) => !p.downed);
    if (humans.length > 0 && standingHumans.length === 0) {
      const anyBeingRevived = humans.some((h) => h.reviveProg > 0);
      if (anyBeingRevived) {
        this.humanDownedUnrescuedTimer = 0;
      } else {
        this.humanDownedUnrescuedTimer += dt;
        if (this.humanDownedUnrescuedTimer >= 16) {
          this.humanDownedUnrescuedTimer = 0;
          this.phase = 'failed';
          this.banner = 'CREW BUSTED • NO RESCUE POSSIBLE!';
          this.fxQueue.push({ t: 'sfx', k: 'fail' });
          return;
        }
      }
    } else {
      this.humanDownedUnrescuedTimer = 0;
    }

    // 10. Check Escape / Victory Condition (only require connected standing players in the van)
    if (this.lootSecured >= this.lootGoal) {
      this.phase = 'escape';
      const allStandingInVan = standing.length > 0 && standing.every((p) => p.inVan);
      if (allStandingInVan) {
        this.escapeTimer = Math.min(1, this.escapeTimer + dt * 0.85);
        if (this.escapeTimer >= 1) {
          if (this.ghostIntact) {
            this.cashTotal += 500000; // Silent Ghost Bonus!
          }
          this.phase = 'victory';
          this.banner = this.ghostIntact
            ? 'SILENT GHOST ESCAPE! +$500K BONUS!'
            : 'HEIST COMPLETE! CREW ESCAPED!';
          this.fxQueue.push({ t: 'sfx', k: 'escape' });
        }
      } else {
        this.escapeTimer = Math.max(0, this.escapeTimer - dt * 0.5);
      }
    }
  }

  private handlePlayerInteract(
    p: SimPlayer,
    playerList: SimPlayer[],
    dt: number,
    justPressed: boolean
  ): void {
    // 1. Revive downed teammate
    for (const mate of playerList) {
      if (mate.id === p.id || !mate.downed) continue;
      if (Math.hypot(mate.x - p.x, mate.y - p.y) <= 48) {
        mate.reviveProg = Math.min(1, mate.reviveProg + dt / REVIVE_SEC);
        p.interactKind = 'revive';
        p.interactProg = mate.reviveProg;
        if (mate.reviveProg >= 1) {
          mate.downed = false;
          mate.hp = 65;
          mate.reviveProg = 0;
          this.fxQueue.push(
            { t: 'revive', x: mate.x, y: mate.y, txt: 'REVIVED!', c: '#34D399' },
            { t: 'sfx', k: 'revive' }
          );
        }
        return;
      }
    }

    // 2. Hack Security Terminals
    for (const term of this.terminals) {
      if (Math.hypot(term.x - p.x, term.y - p.y) <= term.radius) {
        if (term.disableSec > 16) return; // Already freshly disabled
        term.hackProg = Math.min(1, term.hackProg + dt / TERMINAL_HACK_SEC);
        p.interactKind = 'hack';
        p.interactProg = term.hackProg;
        if (term.hackProg >= 1) {
          term.hackProg = 0;
          term.disableSec = TERMINAL_DISABLE_SEC;
          p.hacksDone += 1;
          if (term.id === 'cameras') {
            for (const c of this.cameras) {
              c.disabledSec = Math.max(c.disabledSec, TERMINAL_DISABLE_SEC);
            }
            this.setBanner('CAMERAS BLINDED FOR 20 SECONDS!', 3.2);
          } else {
            for (const l of this.lasers) {
              l.disabledSec = Math.max(l.disabledSec, TERMINAL_DISABLE_SEC);
            }
            this.setBanner('LASER GRIDS OFFLINE FOR 20 SECONDS!', 3.2);
          }
          this.fxQueue.push(
            { t: 'toast', x: term.x, y: term.y - 24, txt: `${term.label} HACKED`, c: '#34D399' },
            { t: 'sfx', k: 'hack_done' }
          );
        }
        return;
      }
    }

    // 3. Plant or Boost Thermal Drill at Vault Console
    if (!this.vaultDoorOpen) {
      const distVault = Math.hypot(VAULT_CONSOLE.x - p.x, VAULT_CONSOLE.y - p.y);
      if (distVault <= VAULT_CONSOLE.radius) {
        if (!this.drillPlanted) {
          this.drillPlanted = true;
          this.phase = 'drilling';
          this.setBanner('THERMAL DRILL ACTIVE! HOLD POSITION (12s)', 3.8);
          this.fxQueue.push(
            { t: 'toast', x: VAULT_CONSOLE.x, y: VAULT_CONSOLE.y - 24, txt: 'DRILL PLANTED', c: '#F59E0B' },
            { t: 'sfx', k: 'drill' }
          );
        } else {
          // Holding E boosts drill speed by +45%!
          this.drillProg = Math.min(1, this.drillProg + (dt * 0.45) / DRILL_DURATION_SEC);
        }
        p.interactKind = 'drill';
        p.interactProg = this.drillProg;
        return;
      }
    }

    // 4. Pick up Gold Loot Bag (if not already carrying one)
    if (p.carrying < 0 && (justPressed || p.isBot)) {
      let closestBag: SimBag | null = null;
      let bestD = 46;
      for (const bag of this.bags) {
        if (bag.secured || bag.carrierId !== null) continue;
        const d = Math.hypot(bag.x - p.x, bag.y - p.y);
        if (d < bestD) {
          bestD = d;
          closestBag = bag;
        }
      }
      if (closestBag) {
        closestBag.carrierId = p.id;
        closestBag.vx = 0;
        closestBag.vy = 0;
        p.carrying = closestBag.id;
        this.fxQueue.push({ t: 'sfx', k: 'pickup' });
      }
    }
  }

  private triggerEmp(p: SimPlayer): void {
    this.fxQueue.push(
      { t: 'emp', x: p.x, y: p.y, r: EMP_RADIUS },
      { t: 'sfx', k: 'emp' }
    );
    let stunnedCount = 0;
    for (const g of this.guards) {
      if (Math.hypot(g.x - p.x, g.y - p.y) <= EMP_RADIUS) {
        g.state = 'stunned';
        g.stunSec = EMP_STUN_SEC;
        g.alert = 0;
        stunnedCount += 1;
      }
    }
    for (const cam of this.cameras) {
      if (Math.hypot(cam.x - p.x, cam.y - p.y) <= EMP_CAM_RADIUS) {
        cam.disabledSec = Math.max(cam.disabledSec, EMP_CAM_DISABLE_SEC);
        cam.alert = 0;
      }
    }
    if (stunnedCount > 0) {
      p.stunsDone += stunnedCount;
      this.fxQueue.push({
        t: 'toast',
        x: p.x,
        y: p.y - 28,
        txt: `EMP STUN x${stunnedCount}`,
        c: '#38BDF8'
      });
    }
  }

  private updateGuards(playerList: SimPlayer[], dt: number, detectMult: number): void {
    const fov = 1.02;
    const range = this.alarm === 'loud' ? 275 : 225;

    for (const g of this.guards) {
      g.attackCd = Math.max(0, g.attackCd - dt);

      if (g.state === 'stunned') {
        g.stunSec -= dt;
        if (g.stunSec <= 0) {
          g.state = this.alarm === 'loud' ? 'chase' : 'patrol';
          g.stunSec = 0;
        }
        continue;
      }

      // Check sight against connected standing players outside the van
      let spottedPlayer: SimPlayer | null = null;
      let spottedDist = Infinity;
      for (const p of playerList) {
        if (p.downed || p.inVan || p.disconnected || p.rejoinInvulnSec > 0) continue;
        const d = Math.hypot(p.x - g.x, p.y - g.y);
        const closeSense = !p.sneaking && d < 58;
        const inCone =
          closeSense ||
          pointInVisionCone(g.x, g.y, g.ang, fov, range, p.x, p.y, !this.vaultDoorOpen);
        if (inCone && d < spottedDist) {
          spottedDist = d;
          spottedPlayer = p;
        }
      }

      if (spottedPlayer) {
        const sneakFactor = spottedPlayer.sneaking ? 0.52 : 1;
        const alertGain = (spottedDist < 95 ? 2.2 : 1.05) * detectMult * sneakFactor;
        g.alert = Math.min(1, g.alert + dt * alertGain);
        spottedPlayer.spotted = Math.min(1, spottedPlayer.spotted + dt * alertGain);
        g.investigateX = spottedPlayer.x;
        g.investigateY = spottedPlayer.y;
        g.loseSightTimer = 3.4;

        if (g.alert >= 0.72 || this.alarm === 'loud') {
          g.state = 'chase';
          g.targetPlayerId = spottedPlayer.id;
          this.addAlarm(dt * 38 * detectMult, 'GUARD SPOTTED THE CREW!');
        } else {
          g.state = 'alert';
        }
      } else {
        g.loseSightTimer = Math.max(0, g.loseSightTimer - dt);
        if (g.loseSightTimer <= 0) {
          g.alert = Math.max(0, g.alert - dt * 0.45);
          if (this.alarm === 'loud') {
            // In loud mode, SWAT & guards hunt nearest connected standing crewmate
            let hunt: SimPlayer | null = null;
            let bestD = Infinity;
            for (const p of playerList) {
              if (p.downed || p.inVan || p.disconnected || p.rejoinInvulnSec > 0) continue;
              const d = Math.hypot(p.x - g.x, p.y - g.y);
              if (d < bestD) {
                bestD = d;
                hunt = p;
              }
            }
            if (hunt) {
              g.state = 'chase';
              g.targetPlayerId = hunt.id;
              g.investigateX = hunt.x;
              g.investigateY = hunt.y;
            } else {
              g.state = 'patrol';
            }
          } else if (g.alert <= 0.05) {
            g.state = 'patrol';
            g.targetPlayerId = null;
          }
        }
      }

      // Movement & Attack
      let moveTx = g.x;
      let moveTy = g.y;
      let moveSpeed = g.speed;

      if (g.state === 'chase') {
        const target = playerList.find(
          (p) => p.id === g.targetPlayerId && !p.downed && !p.inVan && !p.disconnected && p.rejoinInvulnSec <= 0
        );
        if (target) {
          g.investigateX = target.x;
          g.investigateY = target.y;
          const dist = Math.hypot(target.x - g.x, target.y - g.y);
          if (dist <= 34 && g.attackCd <= 0) {
            g.attackCd = g.swat ? 0.8 : 0.95;
            this.damagePlayer(target, g.swat ? 26 : 20);
            this.fxQueue.push(
              { t: 'hit', x: target.x, y: target.y },
              { t: 'sfx', k: 'hit' }
            );
          }
        }
        const wp = getNextWaypoint(g.x, g.y, g.investigateX, g.investigateY, this.vaultDoorOpen);
        moveTx = wp.x;
        moveTy = wp.y;
        moveSpeed = g.swat ? g.speed * 1.48 : g.speed * 1.32;
      } else if (g.state === 'alert') {
        const wp = getNextWaypoint(g.x, g.y, g.investigateX, g.investigateY, this.vaultDoorOpen);
        moveTx = wp.x;
        moveTy = wp.y;
        moveSpeed = g.speed * 1.05;
      } else {
        const route = GUARD_ROUTES[g.routeIndex % GUARD_ROUTES.length];
        const pt = route.points[g.wpIndex % route.points.length];
        if (Math.hypot(pt.x - g.x, pt.y - g.y) < 18) {
          g.wpIndex = (g.wpIndex + 1) % route.points.length;
        }
        const nextPt = route.points[g.wpIndex % route.points.length];
        moveTx = nextPt.x;
        moveTy = nextPt.y;
      }

      const dx = moveTx - g.x;
      const dy = moveTy - g.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        const step = Math.min(d, moveSpeed * dt);
        const res = resolveCircleWalls(
          g.x + (dx / d) * step,
          g.y + (dy / d) * step,
          GUARD_RADIUS,
          !this.vaultDoorOpen
        );
        g.x = res.x;
        g.y = res.y;
        const targetAng = Math.atan2(dy, dx);
        let diff = targetAng - g.ang;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        g.ang += diff * Math.min(1, dt * 8);
      }
    }
  }

  private damagePlayer(p: SimPlayer, amount: number): void {
    if (p.downed || p.disconnected || p.rejoinInvulnSec > 0) return;
    p.hp = Math.max(0, p.hp - amount);
    if (p.hp <= 0) {
      p.downed = true;
      p.reviveProg = 0;
      if (p.carrying >= 0) {
        const bag = this.bags.find((b) => b.id === p.carrying);
        if (bag) {
          bag.carrierId = null;
          bag.x = p.x;
          bag.y = p.y;
        }
        p.carrying = -1;
      }
      this.fxQueue.push({
        t: 'toast',
        x: p.x,
        y: p.y - 26,
        txt: `${p.name} DOWN!`,
        c: '#FB7185'
      });
    }
  }

  private addAlarm(amount: number, reason: string): void {
    if (this.alarm === 'loud') return;
    this.alarmLevel = Math.min(100, this.alarmLevel + amount);
    if (this.alarmLevel >= 100) {
      this.alarm = 'loud';
      this.ghostIntact = false;
      this.setBanner(`ALARM TRIGGERED! ${reason} — SWAT INBOUND!`, 5);
      this.fxQueue.push(
        { t: 'alarm' },
        { t: 'sfx', k: 'alarm' }
      );
      this.spawnSwatUnit();
    } else if (this.alarmLevel > 15) {
      this.alarm = 'suspicious';
    }
  }

  private spawnSwatUnit(): void {
    const spawns = [
      { x: 225, y: 120 },
      { x: 1375, y: 120 },
      { x: 430, y: 120 },
      { x: 1170, y: 120 }
    ];
    const sp = spawns[this.nextGuardId % spawns.length];
    const speedBase = this.security === 'Fort Knox' ? 112 : 104;
    this.guards.push({
      id: this.nextGuardId++,
      x: sp.x,
      y: sp.y,
      ang: Math.PI * 0.5,
      swat: true,
      state: 'chase',
      alert: 1,
      stunSec: 0,
      routeIndex: this.nextGuardId % GUARD_ROUTES.length,
      wpIndex: 0,
      speed: speedBase,
      targetPlayerId: null,
      investigateX: 800,
      investigateY: 500,
      attackCd: 0.4,
      loseSightTimer: 5
    });
  }

  private setBanner(text: string, duration: number): void {
    this.banner = text;
    this.bannerTimer = duration;
  }

  public buildSnapshot(flushFx: boolean): HostSnapshotPacket {
    this.seq += 1;
    const fx = flushFx && this.fxQueue.length > 0 ? this.fxQueue.splice(0, this.fxQueue.length) : undefined;

    return {
      tag: 'lf22',
      type: 'snap',
      epoch: this.epoch,
      seq: this.seq,
      phase: this.phase,
      mode: this.mode,
      security: this.security,
      empEnabled: this.empEnabled,
      alarm: this.alarm,
      alarmLevel: Math.round(this.alarmLevel),
      ghostIntact: this.ghostIntact,
      timeSec: Math.round(this.timeSec * 10) / 10,
      timeLimitSec: this.timeLimitSec,
      lootSecured: this.lootSecured,
      lootGoal: this.lootGoal,
      cashTotal: this.cashTotal,
      escapeTimer: Math.round(this.escapeTimer * 100) / 100,
      vault: {
        x: VAULT_CONSOLE.x,
        y: VAULT_CONSOLE.y,
        doorOpen: this.vaultDoorOpen,
        doorSlide: Math.round(this.vaultDoorSlide * 100) / 100,
        drillPlanted: this.drillPlanted,
        drillProg: Math.round(this.drillProg * 100) / 100,
        noisePulse: Math.round(this.drillNoisePulse * 100) / 100
      },
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        isBot: p.isBot,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        ang: Math.round(p.ang * 100) / 100,
        hp: Math.round(p.hp),
        maxHp: p.maxHp,
        downed: p.downed,
        reviveProg: Math.round(p.reviveProg * 100) / 100,
        carrying: p.carrying,
        sneaking: p.sneaking,
        empCd: Math.round(p.empCd * 10) / 10,
        empCharges: p.empCharges,
        empMaxCharges: p.empMaxCharges,
        interactProg: Math.round(p.interactProg * 100) / 100,
        interactKind: p.interactKind,
        spotted: Math.round(p.spotted * 100) / 100,
        inVan: p.inVan,
        bagsDelivered: p.bagsDelivered,
        hacksDone: p.hacksDone,
        stunsDone: p.stunsDone
      })),
      guards: this.guards.map((g) => ({
        id: g.id,
        x: Math.round(g.x * 10) / 10,
        y: Math.round(g.y * 10) / 10,
        ang: Math.round(g.ang * 100) / 100,
        swat: g.swat,
        state: g.state,
        alert: Math.round(g.alert * 100) / 100,
        stunSec: Math.round(g.stunSec * 10) / 10
      })),
      cameras: this.cameras.map((c) => ({
        id: c.id,
        x: c.x,
        y: c.y,
        ang: Math.round(c.ang * 100) / 100,
        fov: c.fov,
        range: c.range,
        disabledSec: Math.round(c.disabledSec * 10) / 10,
        alert: Math.round(c.alert * 100) / 100
      })),
      lasers: this.lasers.map((l) => ({
        id: l.id,
        x1: l.x1,
        y1: l.y1,
        x2: l.x2,
        y2: l.y2,
        active: l.disabledSec <= 0,
        disabledSec: Math.round(l.disabledSec * 10) / 10
      })),
      terminals: this.terminals.map((t) => ({
        id: t.id,
        label: t.label,
        x: t.x,
        y: t.y,
        hackProg: Math.round(t.hackProg * 100) / 100,
        disableSec: Math.round(t.disableSec * 10) / 10
      })),
      bags: this.bags.map((b) => ({
        id: b.id,
        x: Math.round(b.x),
        y: Math.round(b.y),
        carrierId: b.carrierId,
        secured: b.secured
      })),
      fx,
      banner: this.bannerTimer > 0 ? this.banner : ''
    };
  }
}
