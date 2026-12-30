import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  LogOut,
  RotateCcw,
  Shield,
  Square,
  Trophy,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { TankAudio } from './audio';
import { generateMaze, hydrateMaze } from './maze';
import { lerpAngle } from './physics';
import {
  TankArenaRenderer,
  type RenderCrate,
  type RenderMine,
  type RenderProjectile,
  type RenderTank
} from './renderer';
import { TankArenaSimulation } from './simulation';
import {
  CRATE_WEAPONS,
  FIXED_DT,
  MODE_ORDER,
  PROJECTILE_KINDS,
  SNAPSHOT_HZ,
  SUDDEN_DEATH_DELAY,
  TEAM_A_COLOR,
  TEAM_B_COLOR,
  WEAPON_META,
  WEAPON_ORDER,
  type DriveStyle,
  type GameWirePacket,
  type HudPlayerSummary,
  type HudSnapshot,
  type KillFeedItem,
  type MatchPhase,
  type MazeData,
  type PlayerInputState,
  type RoundZoneState,
  type SimEvent,
  type TankMode,
  type WireSnapshotPacket
} from './types';

const PHASE_NAMES: MatchPhase[] = ['countdown', 'playing', 'round-end', 'match-end'];

interface BufferedSnapshot {
  recvTime: number;
  pkt: WireSnapshotPacket;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export const StageComponent: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<TankAudio | null>(null);
  const rendererRef = useRef<TankArenaRenderer | null>(null);
  const simRef = useRef<TankArenaSimulation | null>(null);
  const driveStyleRef = useRef<DriveStyle>('direct');
  const viewTransformRef = useRef({ scale: 1, offsetX: 0, offsetY: 0 });
  const latestRoomRef = useRef(room);
  latestRoomRef.current = room;

  const [muted, setMuted] = useState(false);
  const [driveStyle, setDriveStyle] = useState<DriveStyle>('direct');
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'countdown',
    phaseTimer: 1.6,
    roundNumber: 1,
    roundTime: 0,
    mode: (MODE_ORDER.includes(room.mode as TankMode) ? room.mode : 'Free-for-All') as TankMode,
    scoreLimit: Number(room.settings.scoreLimit) || 10,
    bounces: Number(room.settings.bounces) || 3,
    teamAScore: 0,
    teamBScore: 0,
    zoneEnabled: room.settings.suddenDeath !== false,
    zoneActive: false,
    zoneCountdown: SUDDEN_DEATH_DELAY,
    banner: null,
    players: [],
    self: null,
    killFeed: [],
    mazeCols: 9,
    mazeRows: 7,
    connected: room.isHost
  });

  driveStyleRef.current = driveStyle;

  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  // Keep simulation lobby players synchronized without resetting match
  useEffect(() => {
    simRef.current?.updateLobbyPlayers(room.players);
  }, [room.players]);

  const handleRematch = () => {
    audioRef.current?.unlock();
    if (room.isHost && simRef.current) {
      simRef.current.resetMatch();
      rendererRef.current?.resetFx();
      const mazePkt = simRef.current.getMazePacket();
      window.lanforge?.lan?.sendGamePacket(mazePkt);
      const evs = simRef.current.drainEvents();
      for (const ev of evs) {
        rendererRef.current?.handleEvent(ev);
        if (ev.kind === 'round-start') audioRef.current?.playRoundStart();
        window.lanforge?.lan?.sendGamePacket({ t: 'ev', ev });
      }
    }
  };

  useEffect(() => {
    const audio = new TankAudio();
    const renderer = new TankArenaRenderer();
    audioRef.current = audio;
    rendererRef.current = renderer;

    const isHost = room.isHost;
    const selfId = room.selfPlayerId;
    const lan = typeof window !== 'undefined' ? window.lanforge?.lan : undefined;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const mode: TankMode = MODE_ORDER.includes(room.mode as TankMode)
      ? (room.mode as TankMode)
      : 'Free-for-All';

    const settings = {
      scoreLimit: Number(room.settings.scoreLimit) || 10,
      bounces: Number(room.settings.bounces) || 3,
      suddenDeath: room.settings.suddenDeath !== false,
      mode
    };

    // Host owns the authoritative simulation
    let sim: TankArenaSimulation | null = null;
    let lastSentMazeId = -1;
    if (isHost) {
      sim = new TankArenaSimulation({
        players: latestRoomRef.current.players,
        settings
      });
      simRef.current = sim;
      const mz = sim.getMazePacket();
      lastSentMazeId = mz.id;
      lan?.sendGamePacket(mz);
    }

    // Client-side interpolation state
    let clientMaze: MazeData = sim
      ? sim.maze
      : generateMaze(0, Math.max(2, room.players.length), mode === 'Team Deathmatch');
    const snapBuffer: BufferedSnapshot[] = [];
    let clientKillFeed: KillFeedItem[] = [];
    let clientHasMaze = isHost;
    let clientHasSnap = isHost;
    let syncRequestTimer = 0;
    let lastMazeReqAt = 0;

    // Input state
    const keys = new Set<string>();
    let mouseScreenX = 0;
    let mouseScreenY = 0;
    let mouseDown = false;
    let hasMouseMoved = false;
    let inputSeq = 0;
    let lastInputSendTime = 0;
    let lastInputSig = '';

    const handleEventLocally = (ev: SimEvent) => {
      renderer.handleEvent(ev);
      if (ev.kind === 'shot') audio.playShot(ev.weapon);
      else if (ev.kind === 'bounce') audio.playBounce(ev.bounces);
      else if (ev.kind === 'explode') audio.playExplode(ev.size);
      else if (ev.kind === 'pickup') audio.playPickup();
      else if (ev.kind === 'shield-hit') audio.playShieldHit();
      else if (ev.kind === 'dash') audio.playDash();
      else if (ev.kind === 'emp') audio.playEmp();
      else if (ev.kind === 'mine-arm') audio.playMineArm();
      else if (ev.kind === 'round-start') {
        if (ev.round === 1 && !isHost) {
          clientKillFeed = [];
          renderer.resetFx();
        }
        audio.playRoundStart();
      }
      else if (ev.kind === 'match-end') audio.playVictory();
      else if (ev.kind === 'kill' && !isHost) {
        clientKillFeed.unshift(ev.item);
        if (clientKillFeed.length > 5) clientKillFeed.pop();
      }
    };

    // Wire LAN packet handler
    const unsubPacket = lan?.onGamePacket(({ fromId, payload }) => {
      const pkt = payload as GameWirePacket | null;
      if (!pkt || typeof pkt !== 'object' || !('t' in pkt)) return;

      if (isHost && sim) {
        if (pkt.t === 'in' && fromId !== selfId) {
          sim.setInput(fromId, {
            seq: pkt.seq,
            mvx: pkt.mx,
            mvy: pkt.my,
            aimAngle: pkt.a,
            fire: (pkt.f & 1) !== 0,
            dash: (pkt.f & 2) !== 0,
            driveStyle: (pkt.f & 4) !== 0 ? 'hull' : 'direct'
          });
        } else if (pkt.t === 'rq') {
          lan?.sendGamePacket(sim.getMazePacket());
          lan?.sendGamePacket(sim.getSnapshotPacket());
        }
        return;
      }

      // Client ignores self-echoed inputs; consumes maze, snapshots, events from Host
      if (pkt.t === 'mz') {
        clientMaze = hydrateMaze(pkt.id, pkt.c, pkt.r, pkt.cs, pkt.h, pkt.v);
        clientHasMaze = true;
      } else if (pkt.t === 'sn') {
        snapBuffer.push({ recvTime: performance.now(), pkt });
        while (snapBuffer.length > 6) snapBuffer.shift();
        clientHasSnap = true;
        if (pkt.mz !== clientMaze.mazeId && performance.now() - lastMazeReqAt > 500) {
          lastMazeReqAt = performance.now();
          lan?.sendGamePacket({ t: 'rq' });
        }
      } else if (pkt.t === 'ev') {
        handleEventLocally(pkt.ev);
      }
    });

    if (!isHost) {
      lan?.sendGamePacket({ t: 'rq' });
    }

    // Input DOM listeners
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      audio.unlock();
      const k = e.key.toLowerCase();
      if (k === 'c' && !e.repeat) {
        setDriveStyle((prev) => (prev === 'direct' ? 'hull' : 'direct'));
        return;
      }
      if (k === 'm' && !e.repeat) {
        setMuted((prev) => !prev);
        return;
      }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        e.preventDefault();
      }
      keys.add(k);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    const onBlur = () => {
      keys.clear();
      mouseDown = false;
    };

    const canvas = canvasRef.current;
    const onMouseMove = (e: MouseEvent) => {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      mouseScreenX = e.clientX - rect.left;
      mouseScreenY = e.clientY - rect.top;
      hasMouseMoved = true;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      audio.unlock();
      mouseDown = true;
      onMouseMove(e);
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) mouseDown = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    canvas?.addEventListener('mousemove', onMouseMove);
    canvas?.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);

    // ResizeObserver for crisp DPR-aware canvas (capped at DPR 1.5 for smooth 60fps+)
    let viewW = 900;
    let viewH = 540;
    let dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const resize = () => {
      if (!wrapRef.current || !canvasRef.current) return;
      const r = wrapRef.current.getBoundingClientRect();
      viewW = Math.max(320, Math.floor(r.width));
      viewH = Math.max(240, Math.floor(r.height));
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvasRef.current.width = Math.floor(viewW * dpr);
      canvasRef.current.height = Math.floor(viewH * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (wrapRef.current) ro.observe(wrapRef.current);

    // Compute local input relative to self tank position
    const buildLocalInput = (selfTank: RenderTank | undefined, activeRc: RenderProjectile | undefined): PlayerInputState => {
      const style = driveStyleRef.current;
      let mvx = 0;
      let mvy = 0;
      const left = keys.has('a') || keys.has('arrowleft');
      const right = keys.has('d') || keys.has('arrowright');
      const up = keys.has('w') || keys.has('arrowup');
      const down = keys.has('s') || keys.has('arrowdown');

      if (style === 'hull') {
        mvx = (right ? 1 : 0) - (left ? 1 : 0);
        mvy = (up ? 1 : 0) - (down ? 1 : 0);
      } else {
        mvx = (right ? 1 : 0) - (left ? 1 : 0);
        mvy = (down ? 1 : 0) - (up ? 1 : 0);
        const len = Math.hypot(mvx, mvy);
        if (len > 1) { mvx /= len; mvy /= len; }
      }

      let aimAngle = selfTank?.turretAngle ?? 0;
      if (hasMouseMoved) {
        const { scale, offsetX, offsetY } = viewTransformRef.current;
        const worldMx = (mouseScreenX - offsetX) / Math.max(0.01, scale);
        const worldMy = (mouseScreenY - offsetY) / Math.max(0.01, scale);
        const originX = activeRc ? activeRc.x : (selfTank?.x ?? worldMx);
        const originY = activeRc ? activeRc.y : (selfTank?.y ?? worldMy);
        aimAngle = Math.atan2(worldMy - originY, worldMx - originX);
      } else if (style === 'hull' && selfTank) {
        aimAngle = selfTank.hullAngle;
      } else if (Math.hypot(mvx, mvy) > 0.2) {
        aimAngle = Math.atan2(mvy, mvx);
      }

      return {
        seq: ++inputSeq,
        mvx,
        mvy,
        aimAngle,
        fire: mouseDown || keys.has(' '),
        dash: keys.has('shift'),
        driveStyle: style
      };
    };

    const getInterpolatedClientFrame = (
      nowMs: number
    ): {
      snap: WireSnapshotPacket | null;
      tanks: RenderTank[];
      projectiles: RenderProjectile[];
      mines: RenderMine[];
      crates: RenderCrate[];
      zone: RoundZoneState;
    } => {
      if (snapBuffer.length === 0) {
        return {
          snap: null,
          tanks: [],
          projectiles: [],
          mines: [],
          crates: [],
          zone: {
            enabled: false,
            active: false,
            progress: 0,
            minX: 0,
            minY: 0,
            maxX: clientMaze.width,
            maxY: clientMaze.height,
            countdown: 0
          }
        };
      }

      const renderTime = nowMs - 45; // Smooth ~45ms LAN interpolation buffer
      let prev = snapBuffer[0];
      let next = snapBuffer[snapBuffer.length - 1];
      for (let i = 0; i < snapBuffer.length - 1; i++) {
        if (snapBuffer[i].recvTime <= renderTime && snapBuffer[i + 1].recvTime >= renderTime) {
          prev = snapBuffer[i];
          next = snapBuffer[i + 1];
          break;
        }
      }
      if (renderTime >= next.recvTime) {
        prev = next;
      }

      const span = Math.max(1, next.recvTime - prev.recvTime);
      const alpha = prev === next ? 1 : Math.max(0, Math.min(1, (renderTime - prev.recvTime) / span));

      const prevTankMap = new Map(prev.pkt.tk.map((t) => [t[0], t]));
      const tanks: RenderTank[] = next.pkt.tk.map((b) => {
        const a = prevTankMap.get(b[0]) ?? b;
        const sameRound = prev.pkt.mz === next.pkt.mz;
        const interpX = sameRound ? a[4] + (b[4] - a[4]) * alpha : b[4];
        const interpY = sameRound ? a[5] + (b[5] - a[5]) * alpha : b[5];
        const flags = b[3];
        return {
          id: b[0],
          name: b[1],
          color: b[2],
          isBot: (flags & 2) !== 0,
          team: b[16] === 1 ? 'A' : b[16] === 2 ? 'B' : 'FFA',
          x: interpX,
          y: interpY,
          hullAngle: sameRound ? lerpAngle(a[6], b[6], alpha) : b[6],
          turretAngle: sameRound ? lerpAngle(a[7], b[7], alpha) : b[7],
          alive: (flags & 1) !== 0,
          shield: (flags & 4) !== 0,
          stunned: (flags & 8) !== 0,
          dashing: (flags & 16) !== 0,
          hasRc: (flags & 32) !== 0,
          weapon: WEAPON_ORDER[b[8]] ?? 'standard',
          ammo: b[9],
          dashReadyPct: b[10],
          recoil: b[11] / 100,
          zoneExposure: b[17] / 100,
          streak: b[18]
        };
      });

      const prevProjMap = new Map(prev.pkt.pr.map((p) => [p[0], p]));
      const projectiles: RenderProjectile[] = next.pkt.pr.map((b) => {
        const a = prevProjMap.get(b[0]);
        const canLerp = a && Math.hypot(b[3] - a[3], b[4] - a[4]) < 90;
        return {
          id: b[0],
          kind: PROJECTILE_KINDS[b[1]] ?? 'shell',
          color: b[2],
          x: canLerp ? a[3] + (b[3] - a[3]) * alpha : b[3],
          y: canLerp ? a[4] + (b[4] - a[4]) * alpha : b[4],
          vx: b[5],
          vy: b[6],
          bounces: b[7],
          maxBounces: b[8],
          radius: b[9]
        };
      });

      const mines: RenderMine[] = next.pkt.mn.map((m) => ({
        id: m[0],
        color: m[1],
        x: m[2],
        y: m[3],
        armed: m[4] === 1
      }));

      const crates: RenderCrate[] = next.pkt.cr.map((c) => ({
        id: c[0],
        weapon: CRATE_WEAPONS[c[1]] ?? 'spread',
        x: c[2],
        y: c[3]
      }));

      const z = next.pkt.z;
      const zone: RoundZoneState = {
        enabled: z[0] === 1,
        active: z[1] === 1,
        progress: z[2],
        minX: z[3],
        minY: z[4],
        maxX: z[5],
        maxY: z[6],
        countdown: Math.max(0, SUDDEN_DEATH_DELAY - next.pkt.rt)
      };

      return { snap: next.pkt, tanks, projectiles, mines, crates, zone };
    };

    // Main animation loop (60-144Hz canvas + 60Hz fixed host sim + 30Hz LAN snapshot broadcast)
    let rafId = 0;
    let lastFrame = performance.now();
    let simAccum = 0;
    let snapAccum = 0;
    let hudAccum = 0;

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      let activeMaze: MazeData;
      let renderTanks: RenderTank[];
      let renderProjs: RenderProjectile[];
      let renderMines: RenderMine[];
      let renderCrates: RenderCrate[];
      let renderZone: RoundZoneState;

      if (isHost && sim) {
        const hostTank = sim.tanks.find((t) => t.id === selfId);
        const hostRc = hostTank?.activeRcId
          ? sim.projectiles.find((p) => p.id === hostTank.activeRcId)
          : undefined;

        const localInp = buildLocalInput(
          hostTank
            ? {
                ...hostTank,
                shield: hostTank.shieldHp > 0,
                stunned: hostTank.stunTimer > 0,
                dashing: hostTank.dashTimer > 0,
                hasRc: hostTank.activeRcId !== null,
                dashReadyPct: 100
              }
            : undefined,
          hostRc
        );
        sim.setInput(selfId, localInp);

        simAccum += rawDt;
        while (simAccum >= FIXED_DT) {
          sim.step(FIXED_DT);
          simAccum -= FIXED_DT;
        }

        // Drain simulation events -> play locally AND send to clients
        const events = sim.drainEvents();
        for (const ev of events) {
          handleEventLocally(ev);
          lan?.sendGamePacket({ t: 'ev', ev });
        }

        // Send maze update immediately when a new round generates a maze
        if (sim.maze.mazeId !== lastSentMazeId) {
          lastSentMazeId = sim.maze.mazeId;
          lan?.sendGamePacket(sim.getMazePacket());
        }

        // Broadcast compact 30Hz state snapshot
        snapAccum += rawDt;
        if (snapAccum >= 1 / SNAPSHOT_HZ) {
          snapAccum = 0;
          lan?.sendGamePacket(sim.getSnapshotPacket());
        }

        activeMaze = sim.maze;
        renderTanks = sim.tanks.map((t) => ({
          id: t.id,
          name: t.name,
          color: t.color,
          isBot: t.isBot,
          team: t.team,
          x: t.x,
          y: t.y,
          hullAngle: t.hullAngle,
          turretAngle: t.turretAngle,
          alive: t.alive,
          shield: t.shieldHp > 0,
          stunned: t.stunTimer > 0,
          dashing: t.dashTimer > 0,
          hasRc: t.activeRcId !== null,
          weapon: t.weapon,
          ammo: t.ammo,
          dashReadyPct: Math.round(Math.max(0, 1 - t.dashCooldown / 2.6) * 100),
          recoil: t.recoil,
          zoneExposure: t.zoneExposure,
          streak: t.streak
        }));
        renderProjs = sim.projectiles.map((p) => ({
          id: p.id,
          kind: p.kind,
          color: p.color,
          x: p.x,
          y: p.y,
          vx: p.vx,
          vy: p.vy,
          bounces: p.bounces,
          maxBounces: p.maxBounces,
          radius: p.radius
        }));
        renderMines = sim.mines.map((m) => ({
          id: m.id,
          color: m.color,
          x: m.x,
          y: m.y,
          armed: m.armed
        }));
        renderCrates = sim.crates.map((c) => ({
          id: c.id,
          weapon: c.weapon,
          x: c.x,
          y: c.y
        }));
        renderZone = sim.zone;
      } else {
        // Client requests maze/snapshot if not yet synced
        if (!clientHasMaze || !clientHasSnap) {
          syncRequestTimer += rawDt;
          if (syncRequestTimer > 0.7) {
            syncRequestTimer = 0;
            lan?.sendGamePacket({ t: 'rq' });
          }
        }

        const frameState = getInterpolatedClientFrame(now);
        activeMaze = clientMaze;
        renderTanks = frameState.tanks;
        renderProjs = frameState.projectiles;
        renderMines = frameState.mines;
        renderCrates = frameState.crates;
        renderZone = frameState.zone;

        // Send compact input packet when changed or every 50ms heartbeat
        const selfTank = renderTanks.find((t) => t.id === selfId);
        const selfRc = selfTank?.hasRc ? renderProjs.find((p) => p.kind === 'rc') : undefined;
        const localInp = buildLocalInput(selfTank, selfRc);
        const flags =
          (localInp.fire ? 1 : 0) |
          (localInp.dash ? 2 : 0) |
          (localInp.driveStyle === 'hull' ? 4 : 0);
        const sig = `${Math.round(localInp.mvx * 10)},${Math.round(localInp.mvy * 10)},${Math.round(localInp.aimAngle * 50)},${flags}`;
        if (sig !== lastInputSig || now - lastInputSendTime >= 50) {
          lastInputSig = sig;
          lastInputSendTime = now;
          lan?.sendGamePacket({
            t: 'in',
            seq: localInp.seq,
            mx: Math.round(localInp.mvx * 100) / 100,
            my: Math.round(localInp.mvy * 100) / 100,
            a: Math.round(localInp.aimAngle * 1000) / 1000,
            f: flags
          });
        }
      }

      // Render canvas
      renderer.update(rawDt, renderTanks);
      const ctx = canvasRef.current?.getContext('2d', { alpha: false });
      if (ctx) {
        viewTransformRef.current = renderer.render(
          ctx,
          viewW,
          viewH,
          dpr,
          activeMaze,
          renderTanks,
          renderProjs,
          renderMines,
          renderCrates,
          renderZone,
          selfId,
          isHost && sim ? sim.settings.bounces : (snapBuffer[snapBuffer.length - 1]?.pkt.bn ?? settings.bounces),
          prefersReduced
        );
      }

      // Throttled React HUD updates (~12Hz so React never stalls 120Hz canvas!)
      hudAccum += rawDt;
      if (hudAccum >= 0.08) {
        hudAccum = 0;
        if (isHost && sim) {
          const players: HudPlayerSummary[] = sim.tanks
            .map((t) => ({
              id: t.id,
              name: t.name,
              color: t.color,
              isBot: t.isBot,
              team: t.team,
              alive: t.alive,
              score: t.score,
              deaths: t.deaths,
              bankKills: t.bankKills,
              lives: t.lives,
              streak: t.streak,
              weapon: t.weapon,
              ammo: t.ammo,
              shield: t.shieldHp > 0,
              dashReadyPct: Math.round(Math.max(0, 1 - t.dashCooldown / 2.6) * 100),
              hasActiveRc: t.activeRcId !== null
            }))
            .sort((a, b) => b.score - a.score || b.bankKills - a.bankKills || a.deaths - b.deaths);

          setHud({
            phase: sim.phase,
            phaseTimer: sim.phaseTimer,
            roundNumber: sim.roundNumber,
            roundTime: sim.roundTime,
            mode: sim.settings.mode,
            scoreLimit: sim.settings.scoreLimit,
            bounces: sim.settings.bounces,
            teamAScore: sim.teamAScore,
            teamBScore: sim.teamBScore,
            zoneEnabled: sim.zone.enabled,
            zoneActive: sim.zone.active,
            zoneCountdown: sim.zone.countdown,
            banner: sim.banner,
            players,
            self: players.find((p) => p.id === selfId) ?? null,
            killFeed: [...sim.killFeed],
            mazeCols: sim.maze.cols,
            mazeRows: sim.maze.rows,
            connected: true
          });
        } else {
          const latest = snapBuffer[snapBuffer.length - 1]?.pkt;
          if (latest) {
            const players: HudPlayerSummary[] = latest.tk
              .map((t) => ({
                id: t[0],
                name: t[1],
                color: t[2],
                isBot: (t[3] & 2) !== 0,
                team: (t[16] === 1 ? 'A' : t[16] === 2 ? 'B' : 'FFA') as 'A' | 'B' | 'FFA',
                alive: (t[3] & 1) !== 0,
                score: t[12],
                deaths: t[13],
                bankKills: t[14],
                lives: t[15],
                streak: t[18],
                weapon: WEAPON_ORDER[t[8]] ?? 'standard',
                ammo: t[9],
                shield: (t[3] & 4) !== 0,
                dashReadyPct: t[10],
                hasActiveRc: (t[3] & 32) !== 0
              }))
              .sort((a, b) => b.score - a.score || b.bankKills - a.bankKills || a.deaths - b.deaths);

            setHud({
              phase: PHASE_NAMES[latest.ph] ?? 'playing',
              phaseTimer: latest.pt,
              roundNumber: latest.rn,
              roundTime: latest.rt,
              mode: MODE_ORDER[latest.md] ?? mode,
              scoreLimit: latest.sl,
              bounces: latest.bn,
              teamAScore: latest.ta,
              teamBScore: latest.tb,
              zoneEnabled: latest.z[0] === 1,
              zoneActive: latest.z[1] === 1,
              zoneCountdown: Math.max(0, SUDDEN_DEATH_DELAY - latest.rt),
              banner: latest.b ?? null,
              players,
              self: players.find((p) => p.id === selfId) ?? null,
              killFeed: [...clientKillFeed],
              mazeCols: clientMaze.cols,
              mazeRows: clientMaze.rows,
              connected: true
            });
          }
        }
      }
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      unsubPacket?.();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas?.removeEventListener('mousemove', onMouseMove);
      canvas?.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      audio.dispose();
      simRef.current = null;
    };
  }, [room.roomId, room.isHost, room.selfPlayerId, room.gameId, room.mode, room.settings.scoreLimit, room.settings.bounces, room.settings.suddenDeath]);

  const selfMeta = hud.self ? WEAPON_META[hud.self.weapon] : WEAPON_META.standard;
  const podium = useMemo(() => hud.players.slice(0, 3), [hud.players]);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        height: 'calc(100dvh - 46px - 52px)',
        minHeight: 540,
        maxWidth: 1380,
        margin: '0 auto'
      }}
    >
      {/* Top Tactical HUD Strip */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '8px 14px',
          borderRadius: 14,
          background: 'linear-gradient(170deg, rgba(16, 25, 44, 0.94), rgba(9, 14, 26, 0.96))',
          border: '1px solid rgba(56, 189, 248, 0.22)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 10px 28px rgba(0,0,0,0.35)',
          flexShrink: 0,
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: 'rgba(56, 189, 248, 0.16)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              display: 'grid',
              placeItems: 'center',
              color: '#38BDF8'
            }}
          >
            <Crosshair size={16} />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '0.95rem', letterSpacing: '0.02em', lineHeight: 1.05 }}>
              RICOCHET TANK ARENA
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.67rem', color: '#8898B6' }} className="tabular">
              {hud.mode.toUpperCase()} · {hud.bounces}B · {hud.mazeCols}×{hud.mazeRows} · FIRST TO {hud.scoreLimit}
            </div>
          </div>
        </div>

        {/* Live Match Telemetry & Scores */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            className="tabular"
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              background: 'rgba(6, 11, 20, 0.72)',
              border: '1px solid rgba(255,255,255,0.1)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.73rem',
              fontWeight: 700,
              color: '#E2E8F0'
            }}
          >
            {hud.mode === 'Solo Bot Gauntlet' ? `WAVE ${hud.roundNumber}` : `R${hud.roundNumber}`} · {formatTime(hud.roundTime)}
          </div>

          {hud.zoneEnabled && (
            <div
              className="tabular"
              style={{
                padding: '4px 10px',
                borderRadius: 999,
                background: hud.zoneActive ? 'rgba(244, 63, 94, 0.24)' : 'rgba(245, 158, 11, 0.14)',
                border: `1px solid ${hud.zoneActive ? 'rgba(244, 63, 94, 0.65)' : 'rgba(245, 158, 11, 0.35)'}`,
                fontFamily: 'var(--font-mono)',
                fontSize: '0.72rem',
                fontWeight: 700,
                color: hud.zoneActive ? '#FDA4AF' : '#FDE68A'
              }}
            >
              {hud.zoneActive ? 'ZONE SHRINKING' : `ZONE ${formatTime(hud.zoneCountdown)}`}
            </div>
          )}

          {hud.mode === 'Team Deathmatch' ? (
            <div
              className="tabular"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '4px 12px',
                borderRadius: 999,
                background: 'rgba(6, 11, 20, 0.78)',
                border: '1px solid rgba(255,255,255,0.12)',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.78rem',
                fontWeight: 800
              }}
            >
              <span style={{ color: TEAM_A_COLOR }}>A {hud.teamAScore}</span>
              <span style={{ color: '#64748B' }}>—</span>
              <span style={{ color: TEAM_B_COLOR }}>{hud.teamBScore} B</span>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {hud.players.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className="tabular"
                  title={`${p.name}: ${p.score} kills (${p.bankKills} bank)`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: p.alive ? 'rgba(15, 23, 42, 0.85)' : 'rgba(15, 23, 42, 0.4)',
                    border: `1px solid ${p.id === room.selfPlayerId ? p.color : 'rgba(255,255,255,0.1)'}`,
                    opacity: p.alive ? 1 : 0.48,
                    fontSize: '0.71rem',
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 700
                  }}
                >
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: p.color }} />
                  <span style={{ maxWidth: 68, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </span>
                  <span style={{ color: p.color }}>{p.score}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.74rem' }}
            title="Toggle Drive Style (Key: C)"
            onClick={() => setDriveStyle((d) => (d === 'direct' ? 'hull' : 'direct'))}
          >
            {driveStyle === 'direct' ? 'WASD: DIRECT' : 'WASD: HULL'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ minHeight: 32, padding: '4px 9px' }}
            title={muted ? 'Unmute SFX (M)' : 'Mute SFX (M)'}
            onClick={() => setMuted((m) => !m)}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          {room.isHost && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 32, padding: '4px 11px', fontSize: '0.74rem' }}
              onClick={handleRematch}
            >
              <RotateCcw size={13} />
              Rematch
            </button>
          )}
          {room.isHost && (
            <button
              type="button"
              className="btn btn-warm"
              style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.74rem' }}
              onClick={onExitToLobby}
            >
              <Square size={12} />
              Lobby
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger"
            style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.74rem' }}
            onClick={onLeaveRoom}
          >
            <LogOut size={13} />
            Leave
          </button>
        </div>
      </header>

      {/* Main Canvas Arena Viewport */}
      <div
        ref={wrapRef}
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          borderRadius: 16,
          overflow: 'hidden',
          border: '1px solid rgba(56, 189, 248, 0.25)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06), 0 18px 46px rgba(0,0,0,0.5)',
          background: '#050912',
          cursor: 'crosshair'
        }}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />

        {/* Waiting for Host Sync State (Client) */}
        {!hud.connected && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(5, 9, 18, 0.78)',
              backdropFilter: 'blur(6px)'
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div className="kicker">SYNCING WITH HOST</div>
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '1.35rem' }}>
                Receiving Maze &amp; Match State...
              </div>
            </div>
          </div>
        )}

        {/* Live Kill Feed (Top-Right) */}
        {hud.killFeed.length > 0 && (
          <div
            style={{
              position: 'absolute',
              top: 12,
              right: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
              pointerEvents: 'none',
              maxWidth: 320
            }}
          >
            {hud.killFeed.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 8,
                  background: 'rgba(7, 13, 25, 0.82)',
                  border: `1px solid ${item.bounces >= 1 ? 'rgba(250, 204, 21, 0.5)' : 'rgba(255,255,255,0.1)'}`,
                  fontSize: '0.72rem',
                  fontFamily: 'var(--font-mono)',
                  fontWeight: 700,
                  backdropFilter: 'blur(6px)'
                }}
              >
                <span style={{ color: item.killerColor }}>{item.killerName}</span>
                <span style={{ color: '#94A3B8', fontSize: '0.64rem' }}>
                  {item.zoneKill ? 'ZAPPED' : item.selfKill ? 'KO SELF' : `[${WEAPON_META[item.weapon].shortLabel}]`}
                </span>
                {item.bounces >= 1 && !item.zoneKill && (
                  <span style={{ color: '#FACC15', fontSize: '0.63rem' }}>
                    BANK×{item.bounces}
                  </span>
                )}
                {!item.selfKill && <span style={{ color: item.victimColor }}>{item.victimName}</span>}
              </div>
            ))}
          </div>
        )}

        {/* Gauntlet Lives Badge (Top-Left) */}
        {hud.mode === 'Solo Bot Gauntlet' && hud.self && (
          <div
            style={{
              position: 'absolute',
              top: 12,
              left: 14,
              padding: '5px 11px',
              borderRadius: 9,
              background: 'rgba(7, 13, 25, 0.84)',
              border: '1px solid rgba(52, 211, 153, 0.38)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.72rem',
              fontWeight: 700,
              color: '#86EFAC',
              pointerEvents: 'none'
            }}
          >
            LIVES: {'◆'.repeat(Math.max(0, hud.self.lives))}{'◇'.repeat(Math.max(0, 3 - hud.self.lives))}
          </div>
        )}

        {/* Round Countdown / Round-End Banner */}
        {hud.banner && (hud.phase === 'countdown' || hud.phase === 'round-end') && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              pointerEvents: 'none'
            }}
          >
            <div
              style={{
                padding: '18px 34px',
                borderRadius: 18,
                background: 'rgba(6, 12, 24, 0.84)',
                border: `1.5px solid ${hud.banner.accent}`,
                boxShadow: `0 0 42px ${hud.banner.accent}33, 0 18px 50px rgba(0,0,0,0.6)`,
                backdropFilter: 'blur(8px)',
                textAlign: 'center'
              }}
            >
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 900,
                  fontSize: 'clamp(1.4rem, 3vw, 2.3rem)',
                  letterSpacing: '0.03em',
                  color: hud.banner.accent,
                  lineHeight: 1.05
                }}
              >
                {hud.banner.title}
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: '#DCE7F8', marginTop: 6 }}>
                {hud.banner.subtitle}
              </div>
            </div>
          </div>
        )}

        {/* Match Podium Overlay */}
        {hud.phase === 'match-end' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(4, 8, 16, 0.78)',
              backdropFilter: 'blur(9px)',
              padding: 20
            }}
          >
            <div
              style={{
                width: 'min(640px, 100%)',
                borderRadius: 20,
                background: 'linear-gradient(170deg, #131E34, #0A1120)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.1), 0 32px 80px rgba(0,0,0,0.72)',
                padding: '22px 24px',
                display: 'flex',
                flexDirection: 'column',
                gap: 16
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#FACC15', fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.14em' }}>
                  <Trophy size={14} /> MATCH COMPLETE
                </div>
                <h2 style={{ margin: '4px 0 2px', fontFamily: 'var(--font-display)', fontWeight: 900, fontSize: '1.85rem', color: hud.banner?.accent || '#38BDF8' }}>
                  {hud.banner?.title || 'VICTORY'}
                </h2>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: '#B3C1DB' }}>
                  {hud.banner?.subtitle}
                </div>
              </div>

              {/* Top 3 Podium Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, podium.length)}, minmax(0, 1fr))`, gap: 10 }}>
                {podium.map((p, idx) => (
                  <div
                    key={p.id}
                    style={{
                      borderRadius: 12,
                      padding: '12px 10px',
                      background: idx === 0 ? 'rgba(250, 204, 21, 0.1)' : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${idx === 0 ? 'rgba(250, 204, 21, 0.45)' : 'rgba(255,255,255,0.1)'}`,
                      textAlign: 'center'
                    }}
                  >
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: idx === 0 ? '#FACC15' : '#94A3B8', fontWeight: 800 }}>
                      #{idx + 1}
                    </div>
                    <div style={{ fontWeight: 800, fontSize: '0.92rem', color: p.color, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.name}
                    </div>
                    <div className="tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '1.3rem', fontWeight: 900, marginTop: 4 }}>
                      {p.score}
                    </div>
                    <div className="tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', color: '#8898B6' }}>
                      {p.bankKills} BANK · {p.deaths} D
                    </div>
                  </div>
                ))}
              </div>

              {/* Compact full table if 4+ players */}
              {hud.players.length > 3 && (
                <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {hud.players.slice(3).map((p, i) => (
                    <div
                      key={p.id}
                      className="tabular"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '5px 10px',
                        borderRadius: 8,
                        background: 'rgba(255,255,255,0.03)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.73rem'
                      }}
                    >
                      <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span style={{ color: '#64748B' }}>#{i + 4}</span>
                        <span style={{ color: p.color, fontWeight: 700 }}>{p.name}</span>
                      </span>
                      <span style={{ color: '#CBD5E1' }}>
                        {p.score} K · {p.bankKills} BANK · {p.deaths} D
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'center', gap: 10, paddingTop: 4 }}>
                {room.isHost && (
                  <button type="button" className="btn btn-primary" onClick={handleRematch}>
                    <RotateCcw size={15} />
                    Rematch Now
                  </button>
                )}
                {room.isHost && (
                  <button type="button" className="btn btn-warm" onClick={onExitToLobby}>
                    <Square size={14} />
                    Back to Lobby
                  </button>
                )}
                <button type="button" className="btn btn-danger" onClick={onLeaveRoom}>
                  <LogOut size={14} />
                  Leave Room
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Weapon Slot & Controls Hint Bar */}
      <footer
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '7px 14px',
          borderRadius: 12,
          background: 'rgba(11, 17, 31, 0.92)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          flexShrink: 0,
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '4px 12px',
              borderRadius: 9,
              background: `${selfMeta.color}1C`,
              border: `1px solid ${selfMeta.color}66`
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: selfMeta.color, boxShadow: `0 0 8px ${selfMeta.color}` }} />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 800, color: '#F4F7FE' }}>
              {hud.self?.hasActiveRc ? 'GUIDING RC — CLICK TO DETONATE' : selfMeta.label.toUpperCase()}
            </span>
            {hud.self && hud.self.weapon !== 'standard' && hud.self.ammo < 100 && (
              <span className="tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 800, color: selfMeta.color }}>
                ×{hud.self.ammo}
              </span>
            )}
          </div>

          {hud.self?.shield && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#34D399', fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 800 }}>
              <Shield size={13} /> SHIELD ACTIVE
            </div>
          )}

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: '#94A3B8' }}>
            <Zap size={13} color={hud.self && hud.self.dashReadyPct >= 100 ? '#38BDF8' : '#64748B'} />
            <span>DASH</span>
            <div style={{ width: 58, height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${hud.self?.dashReadyPct ?? 100}%`,
                  height: '100%',
                  background: '#38BDF8',
                  transition: 'width 80ms linear'
                }}
              />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: '#8898B6' }}>
          <span><span className="kbd">WASD</span> Move</span>
          <span><span className="kbd">Mouse</span> Aim</span>
          <span><span className="kbd">LMB</span> / <span className="kbd">Space</span> Fire</span>
          <span><span className="kbd">Shift</span> Dash</span>
          <span><span className="kbd">C</span> Steer Mode</span>
          <span><span className="kbd">M</span> Mute</span>
        </div>
      </footer>
    </div>
  );
};
