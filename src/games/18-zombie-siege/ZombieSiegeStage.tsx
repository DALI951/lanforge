import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Crosshair,
  Expand,
  Flame,
  Heart,
  HelpCircle,
  LogOut,
  Map as MapIcon,
  Palette,
  RotateCcw,
  Shield,
  ShoppingBag,
  Skull,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZoomIn
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { zombieAudio } from './audio';
import {
  createVfxState,
  ingestFxEvents,
  renderZombieSiegeFrame,
  stepVfx
} from './renderer';
import { ZombieSiegeSimulation } from './simulation';
import {
  AIRSTRIKE_COST,
  AMMO_COST,
  ARENA_H,
  ARENA_W,
  AURA_OPTIONS,
  FRAG_COST,
  GATE_DEFS,
  HAT_OPTIONS,
  IN_DASH,
  IN_DOWN,
  IN_FIRE,
  IN_GRENADE,
  IN_INTERACT,
  IN_LEFT,
  IN_MINE,
  IN_RELOAD,
  IN_RIGHT,
  IN_UP,
  MAX_FRAGS,
  MAX_MINES,
  MAX_UPGRADE_TIER,
  MED_COST,
  MINE_COST,
  MYSTERY_BOX_COST,
  SHARE_CASH_AMOUNT,
  SKIN_OPTIONS,
  TRACER_OPTIONS,
  computeArenaLayout,
  formatCash,
  getAreaExpandCost,
  getGateTierName,
  getGateUpgradeCost,
  getPerkUpgradeCost,
  getTierBadgeColor,
  loadSavedCosmetics,
  saveCosmetics,
  type ArenaSizeId,
  type ClientActionPacket,
  type DifficultyId,
  type GamePacket,
  type HostSnapshotPacket,
  type ModeId,
  type PlayerCosmetics,
  type PlayerInput,
  type SfxKey,
  type WeaponId
} from './types';
import { WEAPON_DEFS, WEAPON_ORDER, getWeaponDamage, getWeaponUpgradeCost } from './weapons';
import './zombie-siege.css';

const SNAP_INTERVAL_MS = 50; // 20Hz compact snapshots
const HUD_INTERVAL_MS = 85; // <= 12Hz React HUD updates

type ShopTab = 'weapons' | 'base' | 'cosmetics';

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function interpolateSnapshot(
  prev: HostSnapshotPacket,
  curr: HostSnapshotPacket,
  alpha: number
): HostSnapshotPacket {
  const t = Math.max(0, Math.min(1, alpha));
  const prevPlayers = new Map(prev.players.map((p) => [p.id, p]));
  const prevZombies = new Map(prev.zombies.map((z) => [z.id, z]));
  const prevProjs = new Map(prev.projs.map((pr) => [pr.id, pr]));

  return {
    ...curr,
    players: curr.players.map((p) => {
      const pp = prevPlayers.get(p.id);
      if (!pp || Math.hypot(p.x - pp.x, p.y - pp.y) > 260) return p;
      return {
        ...p,
        x: pp.x + (p.x - pp.x) * t,
        y: pp.y + (p.y - pp.y) * t
      };
    }),
    zombies: curr.zombies.map((z) => {
      const pz = prevZombies.get(z.id);
      if (!pz || Math.hypot(z.x - pz.x, z.y - pz.y) > 180) return z;
      return {
        ...z,
        x: pz.x + (z.x - pz.x) * t,
        y: pz.y + (z.y - pz.y) * t
      };
    }),
    projs: curr.projs.map((pr) => {
      const ppr = prevProjs.get(pr.id);
      if (!ppr) return pr;
      return {
        ...pr,
        x: ppr.x + (pr.x - ppr.x) * t,
        y: ppr.y + (pr.y - ppr.y) * t
      };
    })
  };
}

export const ZombieSiegeStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  const simRef = useRef<ZombieSiegeSimulation | null>(null);
  const vfxRef = useRef(createVfxState());
  const snapBufRef = useRef<{
    prev: HostSnapshotPacket | null;
    curr: HostSnapshotPacket | null;
    currAt: number;
  }>({ prev: null, curr: null, currAt: 0 });
  const epochRef = useRef(1);
  const lastSeqRef = useRef(-1);
  const transformRef = useRef({ scale: 1, offsetX: 0, offsetY: 0 });

  const inputRef = useRef({
    keys: new Set<string>(),
    lmb: false,
    rmb: false,
    mouseWorldX: ARENA_W * 0.5,
    mouseWorldY: ARENA_H * 0.5,
    lastSentAt: 0
  });

  const [hudSnap, setHudSnap] = useState<HostSnapshotPacket | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopTab, setShopTab] = useState<ShopTab>('weapons');
  const [showHelp, setShowHelp] = useState(false);
  const [muted, setMuted] = useState(() => zombieAudio.isMuted());
  const [cosmetics, setCosmetics] = useState<PlayerCosmetics>(() => loadSavedCosmetics());
  const [cameraZoom, setCameraZoom] = useState(1.0);
  const [showMinimap, setShowMinimap] = useState(false);

  const cameraZoomRef = useRef(cameraZoom);
  cameraZoomRef.current = cameraZoom;
  const showMinimapRef = useRef(showMinimap);
  showMinimapRef.current = showMinimap;
  const cosmeticsRef = useRef(cosmetics);
  cosmeticsRef.current = cosmetics;

  const sendPacket = useCallback((pkt: GamePacket) => {
    try {
      window.lanforge?.lan?.sendGamePacket?.(pkt);
    } catch {
      // Safe fallback
    }
  }, []);

  const parseSimConfig = useCallback(() => {
    const r = roomRef.current;
    const rawMode = String(r.mode ?? 'Endless Waves');
    const mode: ModeId =
      rawMode === '10-Wave Extraction' || rawMode === 'Hardcore Night'
        ? rawMode
        : 'Endless Waves';
    const rawDiff = String(r.settings?.difficulty ?? 'Standard');
    const difficulty: DifficultyId =
      rawDiff === 'Frenzy' || rawDiff === 'Nightmare' ? rawDiff : 'Standard';
    const rawArena = String(r.settings?.arenaScale ?? 'Standard');
    const arenaScale: ArenaSizeId =
      rawArena === 'Large' || rawArena === 'Massive' ? rawArena : 'Standard';
    const startWave = Number(r.settings?.startWave ?? 1);
    const turretsEnabled = r.settings?.turrets !== false;

    return {
      mode,
      difficulty,
      arenaScale,
      startWave: Number.isFinite(startWave) ? startWave : 1,
      turretsEnabled,
      players: r.players
    };
  }, []);

  const pushLocalSnapshot = useCallback((snap: HostSnapshotPacket) => {
    if (snap.epoch < epochRef.current) return;
    if (snap.epoch > epochRef.current) {
      epochRef.current = snap.epoch;
      lastSeqRef.current = -1;
      snapBufRef.current.prev = null;
      snapBufRef.current.curr = null;
      vfxRef.current = createVfxState();
    }
    if (snap.seq <= lastSeqRef.current) return;
    lastSeqRef.current = snap.seq;

    snapBufRef.current.prev = snapBufRef.current.curr;
    snapBufRef.current.curr = snap;
    snapBufRef.current.currAt = performance.now();

    if (snap.fx && snap.fx.length > 0) {
      ingestFxEvents(vfxRef.current, snap.fx);
      for (const ev of snap.fx) {
        if (ev.t === 'sfx' && ev.k) {
          zombieAudio.play(ev.k as SfxKey);
        }
      }
    }
  }, []);

  const dispatchAction = useCallback(
    (
      action: ClientActionPacket['action'],
      weaponId?: WeaponId,
      padId?: number,
      cos?: PlayerCosmetics
    ) => {
      zombieAudio.unlock();
      if (roomRef.current.isHost && simRef.current) {
        if (action === 'restart') {
          simRef.current.restart(roomRef.current.players);
          simRef.current.handleAction(
            roomRef.current.selfPlayerId,
            'set_cosmetics',
            undefined,
            undefined,
            cosmeticsRef.current
          );
          const first = simRef.current.buildSnapshot(true);
          pushLocalSnapshot(first);
          setHudSnap(first);
          sendPacket(first);
          return;
        }
        simRef.current.handleAction(roomRef.current.selfPlayerId, action, weaponId, padId, cos);
      } else {
        sendPacket({
          tag: 'lf18',
          type: 'action',
          epoch: epochRef.current,
          action,
          weaponId,
          padId,
          cosmetics: cos
        });
      }
    },
    [pushLocalSnapshot, sendPacket]
  );

  const updateCosmeticField = useCallback(
    <K extends keyof PlayerCosmetics>(field: K, value: PlayerCosmetics[K]) => {
      setCosmetics((prev) => {
        const next = { ...prev, [field]: value };
        saveCosmetics(next);
        dispatchAction('set_cosmetics', undefined, undefined, next);
        return next;
      });
    },
    [dispatchAction]
  );

  const buildCurrentInput = useCallback((): PlayerInput => {
    const st = inputRef.current;
    const ks = st.keys;
    let bits = 0;
    if (ks.has('KeyW') || ks.has('ArrowUp')) bits |= IN_UP;
    if (ks.has('KeyS') || ks.has('ArrowDown')) bits |= IN_DOWN;
    if (ks.has('KeyA') || ks.has('ArrowLeft')) bits |= IN_LEFT;
    if (ks.has('KeyD') || ks.has('ArrowRight')) bits |= IN_RIGHT;
    if (st.lmb) bits |= IN_FIRE;
    if (ks.has('KeyR')) bits |= IN_RELOAD;
    if (ks.has('KeyE')) bits |= IN_INTERACT;
    if (ks.has('Space') || ks.has('ShiftLeft')) bits |= IN_DASH;
    if (ks.has('KeyG') || st.rmb) bits |= IN_GRENADE;
    if (ks.has('KeyF')) bits |= IN_MINE;

    const curr = snapBufRef.current.curr;
    const selfP = curr?.players.find((p) => p.id === roomRef.current.selfPlayerId);
    const sx = selfP?.x ?? (curr?.arenaW ?? ARENA_W) * 0.5;
    const sy = selfP?.y ?? (curr?.arenaH ?? ARENA_H) * 0.5;
    const aimAngle = Math.round(Math.atan2(st.mouseWorldY - sy, st.mouseWorldX - sx) * 100) / 100;

    return {
      bits,
      aimAngle,
      aimX: Math.round(st.mouseWorldX),
      aimY: Math.round(st.mouseWorldY)
    };
  }, []);

  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.syncPlayersRoster(room.players);
    }
  }, [room.isHost, room.players]);

  useEffect(() => {
    const isHost = roomRef.current.isHost;
    if (isHost) {
      const sim = new ZombieSiegeSimulation(parseSimConfig());
      sim.handleAction(
        roomRef.current.selfPlayerId,
        'set_cosmetics',
        undefined,
        undefined,
        cosmeticsRef.current
      );
      simRef.current = sim;
      const firstSnap = sim.buildSnapshot(true);
      pushLocalSnapshot(firstSnap);
      setHudSnap(firstSnap);
      sendPacket(firstSnap);
    } else {
      // Sync saved cosmetics to host on join
      sendPacket({
        tag: 'lf18',
        type: 'action',
        epoch: epochRef.current,
        action: 'set_cosmetics',
        cosmetics: cosmeticsRef.current
      });
    }

    const unsub = window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
      const pkt = payload as GamePacket | null;
      if (!pkt || typeof pkt !== 'object' || pkt.tag !== 'lf18') return;

      if (pkt.type === 'snap') {
        if (roomRef.current.isHost) return;
        const prevEpoch = epochRef.current;
        pushLocalSnapshot(pkt);
        if (pkt.epoch > prevEpoch) {
          sendPacket({
            tag: 'lf18',
            type: 'action',
            epoch: pkt.epoch,
            action: 'set_cosmetics',
            cosmetics: cosmeticsRef.current
          });
        }
        return;
      }

      if (!roomRef.current.isHost || !simRef.current) return;
      if (pkt.epoch !== simRef.current.epoch) return;

      if (pkt.type === 'in') {
        simRef.current.setPlayerInput(fromId, {
          bits: pkt.bits,
          aimAngle: pkt.aimAngle,
          aimX: pkt.aimX,
          aimY: pkt.aimY
        });
      } else if (pkt.type === 'action' && pkt.action !== 'restart') {
        simRef.current.handleAction(fromId, pkt.action, pkt.weaponId, pkt.padId, pkt.cosmetics);
      }
    });

    return () => {
      unsub?.();
      simRef.current = null;
    };
  }, [parseSimConfig, pushLocalSnapshot, sendPacket]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      zombieAudio.unlock();
      inputRef.current.keys.add(e.code);

      if (e.code === 'KeyB') {
        setShopOpen((v) => !v);
      } else if (e.code === 'KeyC') {
        setShopOpen(true);
        setShopTab('cosmetics');
      } else if (e.code === 'KeyM') {
        setShowMinimap((v) => !v);
      } else if (e.code === 'KeyZ') {
        setCameraZoom((z) => (z < 1.1 ? 1.4 : z < 1.65 ? 1.85 : 1.0));
      } else if (e.code === 'Escape') {
        setShopOpen(false);
        setShowHelp(false);
      } else if (e.code === 'KeyE') {
        const curr = snapBufRef.current.curr;
        if (curr) {
          const layout = computeArenaLayout(curr.baseScale ?? 1, curr.areaLevel ?? 1);
          const selfP = curr.players.find((p) => p.id === roomRef.current.selfPlayerId);
          const arsenal = layout.stations.find((s) => s.id === 'arsenal');
          if (selfP && !selfP.downed && arsenal && Math.hypot(selfP.x - arsenal.x, selfP.y - arsenal.y) <= arsenal.radius + 20) {
            setShopOpen(true);
            setShopTab('weapons');
          }
        }
      } else if (e.code >= 'Digit1' && e.code <= 'Digit6') {
        const idx = Number(e.code.charAt(5)) - 1;
        const wid = WEAPON_ORDER[idx];
        if (wid) {
          const selfP = snapBufRef.current.curr?.players.find((p) => p.id === roomRef.current.selfPlayerId);
          if (selfP?.owned.includes(wid)) {
            dispatchAction('switch_weapon', wid);
          } else {
            setShopOpen(true);
            setShopTab('weapons');
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      inputRef.current.keys.delete(e.code);
    };

    const onBlur = () => {
      inputRef.current.keys.clear();
      inputRef.current.lmb = false;
      inputRef.current.rmb = false;
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) inputRef.current.lmb = false;
      if (e.button === 2) inputRef.current.rmb = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [dispatchAction]);

  // Main 60 FPS Simulation + Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastFrameAt = performance.now();
    let lastSnapAt = lastFrameAt;
    let lastHudAt = lastFrameAt;
    let simAccum = 0;
    const FIXED_DT = 1 / 60;

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAt) / 1000));
      lastFrameAt = now;

      const curInput = buildCurrentInput();
      if (roomRef.current.isHost && simRef.current) {
        simRef.current.setPlayerInput(roomRef.current.selfPlayerId, curInput);
        simAccum += dt;
        let steps = 0;
        while (simAccum >= FIXED_DT && steps < 4) {
          simRef.current.step(FIXED_DT);
          simAccum -= FIXED_DT;
          steps++;
        }

        if (now - lastSnapAt >= SNAP_INTERVAL_MS) {
          lastSnapAt = now;
          const snap = simRef.current.buildSnapshot(true);
          pushLocalSnapshot(snap);
          sendPacket(snap);
        }
      } else {
        if (now - inputRef.current.lastSentAt >= 33) {
          inputRef.current.lastSentAt = now;
          sendPacket({
            tag: 'lf18',
            type: 'in',
            epoch: epochRef.current,
            bits: curInput.bits,
            aimAngle: curInput.aimAngle,
            aimX: curInput.aimX,
            aimY: curInput.aimY
          });
        }
      }

      stepVfx(vfxRef.current, dt);

      const canvas = canvasRef.current;
      const buf = snapBufRef.current;
      if (canvas && buf.curr) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const cssW = canvas.clientWidth || window.innerWidth;
        const cssH = canvas.clientHeight || window.innerHeight;
        const targetW = Math.max(1, Math.floor(cssW * dpr));
        const targetH = Math.max(1, Math.floor(cssH * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          let renderSnap = buf.curr;
          if (buf.prev) {
            const alpha = Math.min(1, (now - buf.currAt) / SNAP_INTERVAL_MS);
            renderSnap = interpolateSnapshot(buf.prev, buf.curr, alpha);
          }
          const autoRadar =
            showMinimapRef.current || cameraZoomRef.current > 1.05 || (renderSnap.areaLevel ?? 1) >= 3;
          transformRef.current = renderZombieSiegeFrame(
            ctx,
            cssW,
            cssH,
            renderSnap,
            vfxRef.current,
            roomRef.current.selfPlayerId,
            now / 1000,
            cameraZoomRef.current,
            autoRadar
          );
        }
      }

      if (now - lastHudAt >= HUD_INTERVAL_MS && buf.curr) {
        lastHudAt = now;
        setHudSnap(buf.curr);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [buildCurrentInput, pushLocalSnapshot, sendPacket]);

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const tr = transformRef.current;
    inputRef.current.mouseWorldX = (sx - tr.offsetX) / (tr.scale || 1);
    inputRef.current.mouseWorldY = (sy - tr.offsetY) / (tr.scale || 1);
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    zombieAudio.unlock();
    if (e.button === 0) inputRef.current.lmb = true;
    if (e.button === 2) inputRef.current.rmb = true;
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const delta = e.deltaY < 0 ? 0.16 : -0.16;
    setCameraZoom((z) => Math.round(Math.max(1.0, Math.min(2.4, z + delta)) * 100) / 100);
  };

  const selfP = hudSnap?.players.find((p) => p.id === room.selfPlayerId);
  const boss = hudSnap?.zombies.find((z) => z.k === 'juggernaut');
  const gateTier = hudSnap?.gateTier ?? 1;
  const areaLevel = hudSnap?.areaLevel ?? 1;
  const nextGateCost = gateTier < MAX_UPGRADE_TIER ? getGateUpgradeCost(gateTier) : 0;
  const nextAreaCost = areaLevel < MAX_UPGRADE_TIER ? getAreaExpandCost(areaLevel) : 0;
  const juggCost = selfP && selfP.perkJugg < MAX_UPGRADE_TIER ? getPerkUpgradeCost('jugg', selfP.perkJugg) : 0;
  const speedCost = selfP && selfP.perkSpeed < MAX_UPGRADE_TIER ? getPerkUpgradeCost('speed', selfP.perkSpeed) : 0;
  const critCost = selfP && selfP.perkCrit < MAX_UPGRADE_TIER ? getPerkUpgradeCost('crit', selfP.perkCrit) : 0;
  const greedCost = selfP && selfP.perkGreed < MAX_UPGRADE_TIER ? getPerkUpgradeCost('greed', selfP.perkGreed) : 0;

  return (
    <div className="zs-root">
      <canvas
        ref={canvasRef}
        className="zs-canvas"
        onMouseMove={handleCanvasMouseMove}
        onMouseDown={handleCanvasMouseDown}
        onWheel={handleCanvasWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Top HUD Bar */}
      <div className="zs-topbar">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <div className="zs-pill">
            <Shield size={15} color="#34D399" />
            <span className="zs-wave-badge tabular">
              WAVE {hudSnap?.wave ?? 1}
              {hudSnap && hudSnap.maxWaves > 0 ? ` / ${hudSnap.maxWaves}` : ''}
            </span>
            <span style={{ color: '#64748B' }}>•</span>
            <span style={{ color: '#94A3B8', fontSize: 12 }}>
              SECTOR {areaLevel}/{MAX_UPGRADE_TIER}
            </span>
          </div>

          <div className="zs-pill tabular">
            <Skull size={15} color="#FBBF24" />
            <span className="zs-hostile-badge">
              {hudSnap?.phase === 'wave_prep'
                ? `PREP ${Math.ceil(hudSnap.prepTimer)}s`
                : hudSnap?.phase === 'extraction'
                  ? `EXTRACT ${Math.ceil(hudSnap.extractTimer)}s`
                  : `${hudSnap?.zombiesRemaining ?? 0} HOSTILES`}
            </span>
          </div>

          {selfP && (
            <div className="zs-pill tabular">
              <span className="zs-cash-badge">{formatCash(selfP.cash)}</span>
              <span style={{ color: '#64748B' }}>•</span>
              <span style={{ fontSize: 12, color: '#CBD5E1' }}>{selfP.kills} KILLS</span>
              {selfP.combo >= 3 && <span className="zs-combo-tag">×{selfP.combo}</span>}
            </div>
          )}

          {/* Perimeter Gate Integrity Mini-HUD */}
          {hudSnap && (
            <div className="zs-pill zs-gate-hud" title={`Gate Tier ${gateTier} — ${getGateTierName(gateTier)}`}>
              {GATE_DEFS.map((def, i) => {
                const g = hudSnap.gates[i];
                const pct = g && g.maxHp > 0 ? Math.round((g.hp / g.maxHp) * 100) : 0;
                const col = pct <= 0 ? '#EF4444' : pct < 40 ? '#F59E0B' : '#34D399';
                return (
                  <span key={def.id} className="zs-gate-pip" style={{ borderColor: pct <= 0 ? '#EF4444' : undefined }}>
                    <span style={{ color: col }}>{def.shortLabel}</span>
                    <span className="tabular" style={{ fontSize: 10, color: pct <= 0 ? '#FCA5A5' : '#94A3B8' }}>
                      {pct <= 0 ? 'OPEN' : `${pct}%`}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          {hudSnap && hudSnap.doubleCashTimer > 0 && (
            <div className="zs-pill zs-buff-gold tabular">
              <Zap size={13} />
              <span>2X CASH {Math.ceil(hudSnap.doubleCashTimer)}s</span>
            </div>
          )}
          {hudSnap && hudSnap.instaKillTimer > 0 && (
            <div className="zs-pill zs-buff-red tabular">
              <Flame size={13} />
              <span>INSTA-KILL {Math.ceil(hudSnap.instaKillTimer)}s</span>
            </div>
          )}
        </div>

        <div className="zs-controls-row">
          {hudSnap?.phase === 'wave_prep' && room.isHost && (
            <button
              className="zs-icon-btn"
              style={{ borderColor: '#34D399', color: '#A7F3D0' }}
              onClick={() => dispatchAction('skip_prep')}
              title="Start wave immediately"
            >
              <span>Start Wave</span>
            </button>
          )}
          <button
            className="zs-icon-btn"
            onClick={() => setCameraZoom((z) => (z < 1.1 ? 1.4 : z < 1.65 ? 1.85 : 1.0))}
            title="Toggle Zoom / Follow Camera (Z or Mouse Wheel)"
          >
            <ZoomIn size={14} />
            <span className="tabular">{cameraZoom <= 1.01 ? 'FIT' : `${cameraZoom.toFixed(1)}x`}</span>
          </button>
          <button
            className="zs-icon-btn"
            style={showMinimap ? { borderColor: '#38BDF8', color: '#BAE6FD' } : undefined}
            onClick={() => setShowMinimap((v) => !v)}
            title="Toggle Tactical Radar Minimap (M)"
          >
            <MapIcon size={14} />
          </button>
          <button
            className="zs-icon-btn"
            onClick={() => {
              setShopOpen(true);
              setShopTab('cosmetics');
            }}
            title="Operator Cosmetics & Skins (C)"
          >
            <Palette size={14} />
            <span>Style</span>
          </button>
          <button
            className="zs-icon-btn accent"
            onClick={() => setShopOpen((v) => !v)}
            title="Arsenal, Base & Cosmetics (B)"
          >
            <ShoppingBag size={14} />
            <span>Arsenal [B]</span>
          </button>
          <button
            className="zs-icon-btn"
            onClick={() => setMuted(zombieAudio.toggleMute())}
            title="Toggle Audio"
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button className="zs-icon-btn" onClick={() => setShowHelp((v) => !v)} title="Field Guide">
            <HelpCircle size={15} />
          </button>
          <button className="zs-icon-btn" onClick={onExitToLobby} title="Back to Lobby">
            <span>Lobby</span>
          </button>
          <button className="zs-icon-btn" onClick={onLeaveRoom} title="Leave Room">
            <LogOut size={15} />
          </button>
        </div>
      </div>

      {/* Juggernaut Boss Health Bar */}
      {boss && (
        <div className="zs-boss-bar-wrap">
          <div className="zs-boss-head tabular">
            <span>ARMORED JUGGERNAUT BOSS</span>
            <span>
              {boss.hp.toLocaleString('en-US')} / {boss.mhp.toLocaleString('en-US')} HP
            </span>
          </div>
          <div className="zs-boss-track">
            <div
              className="zs-boss-fill"
              style={{ width: `${Math.max(0, Math.min(100, (boss.hp / boss.mhp) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {/* Event / Wave Banner */}
      {hudSnap?.banner && <div className="zs-banner">{hudSnap.banner}</div>}

      {/* Left Squad Status Cards */}
      {hudSnap && (
        <div className="zs-squad-list">
          {hudSnap.players.map((p) => {
            const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
            return (
              <div key={p.id} className={`zs-squad-card ${p.downed ? 'downed' : ''}`}>
                <div className="zs-squad-top">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: p.color }}>
                    {p.isBot && <Bot size={12} />}
                    {p.name}
                  </span>
                  <span className="tabular" style={{ color: p.downed ? '#FCA5A5' : '#4ADE80' }}>
                    {p.dead ? 'DEAD' : p.downed ? `BLEED ${Math.ceil(p.bleed)}s` : formatCash(p.cash)}
                  </span>
                </div>
                <div className="zs-hp-track">
                  <div
                    className="zs-hp-fill"
                    style={{
                      width: p.downed ? `${(p.bleed / 25) * 100}%` : `${hpPct}%`,
                      background: p.downed ? '#EF4444' : hpPct > 50 ? '#34D399' : hpPct > 25 ? '#F59E0B' : '#EF4444'
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3-Tab Arsenal, Base & Cosmetics Drawer */}
      {shopOpen && selfP && (
        <div className="zs-shop-drawer">
          <div className="zs-shop-title tabular">
            <span>FORGE ARMORY ({formatCash(selfP.cash)})</span>
            <button className="zs-icon-btn" style={{ padding: '4px 6px' }} onClick={() => setShopOpen(false)}>
              <X size={14} />
            </button>
          </div>

          <div className="zs-tab-bar">
            <button
              className={`zs-tab-btn ${shopTab === 'weapons' ? 'active' : ''}`}
              onClick={() => setShopTab('weapons')}
            >
              Weapons (Mk 20)
            </button>
            <button
              className={`zs-tab-btn ${shopTab === 'base' ? 'active' : ''}`}
              onClick={() => setShopTab('base')}
            >
              Base &amp; Perks
            </button>
            <button
              className={`zs-tab-btn ${shopTab === 'cosmetics' ? 'active' : ''}`}
              onClick={() => setShopTab('cosmetics')}
            >
              Cosmetics
            </button>
          </div>

          {shopTab === 'weapons' && (
            <>
              <div className="zs-shop-item">
                <div className="zs-shop-row">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800 }}>Field Supplies &amp; Squad Support</div>
                    <div style={{ fontSize: 11, color: '#94A3B8' }}>
                      Frags {selfP.frags}/{MAX_FRAGS} • Mines {selfP.mines}/{MAX_MINES}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className="zs-shop-btn"
                    disabled={selfP.cash < MED_COST || selfP.hp >= selfP.maxHp || selfP.downed}
                    onClick={() => dispatchAction('buy_med')}
                  >
                    Heal ${MED_COST}
                  </button>
                  <button
                    className="zs-shop-btn amber"
                    disabled={selfP.cash < AMMO_COST || selfP.downed}
                    onClick={() => dispatchAction('buy_ammo')}
                  >
                    Ammo ${AMMO_COST}
                  </button>
                  <button
                    className="zs-shop-btn amber"
                    disabled={selfP.cash < FRAG_COST || selfP.frags >= MAX_FRAGS || selfP.downed}
                    onClick={() => dispatchAction('buy_frags')}
                  >
                    Frags ${FRAG_COST}
                  </button>
                  <button
                    className="zs-shop-btn"
                    disabled={selfP.cash < MINE_COST || selfP.mines >= MAX_MINES || selfP.downed}
                    onClick={() => dispatchAction('buy_mines')}
                  >
                    Mines ${MINE_COST}
                  </button>
                  {hudSnap && hudSnap.players.length > 1 && (
                    <button
                      className="zs-shop-btn"
                      disabled={selfP.cash < SHARE_CASH_AMOUNT || selfP.downed}
                      onClick={() => dispatchAction('share_cash')}
                      title="Split $250 among your living squadmates"
                    >
                      Share ${SHARE_CASH_AMOUNT}
                    </button>
                  )}
                </div>
              </div>

              <div className="zs-shop-item">
                <div style={{ fontSize: 12, fontWeight: 800, color: '#FACC15' }}>Mystery Box &amp; Airstrike</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="zs-shop-row">
                    <span style={{ fontSize: 11, color: '#CBD5E1' }}>Mystery Box (Random Gun / Mk Up)</span>
                    <button
                      className="zs-shop-btn amber"
                      disabled={selfP.cash < MYSTERY_BOX_COST || selfP.downed}
                      onClick={() => dispatchAction('mystery_box')}
                    >
                      Roll ${MYSTERY_BOX_COST}
                    </button>
                  </div>
                  <div className="zs-shop-row">
                    <span style={{ fontSize: 11, color: '#CBD5E1' }}>Perimeter Airstrike (6 Bombs)</span>
                    <button
                      className="zs-shop-btn amber"
                      disabled={selfP.cash < AIRSTRIKE_COST || selfP.downed}
                      onClick={() => dispatchAction('call_airstrike')}
                    >
                      Strike ${AIRSTRIKE_COST}
                    </button>
                  </div>
                </div>
              </div>

              {WEAPON_ORDER.map((wid) => {
                const def = WEAPON_DEFS[wid];
                const owned = selfP.owned.includes(wid);
                const lvl = selfP.lvls[wid] || 1;
                const upgCost = getWeaponUpgradeCost(wid, lvl);
                const equipped = selfP.weap === wid;
                const dmgNow = getWeaponDamage(wid, lvl);
                const badgeCol = getTierBadgeColor(lvl);

                return (
                  <div key={wid} className="zs-shop-item">
                    <div className="zs-shop-row">
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 800, color: def.color, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>[{def.slot}] {def.name}</span>
                          {owned && (
                            <span className="zs-tier-pill tabular" style={{ borderColor: badgeCol, color: badgeCol }}>
                              MK {lvl}/{MAX_UPGRADE_TIER}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>
                          {owned ? `DMG ${dmgNow.toLocaleString('en-US')} • ` : ''}
                          {def.desc}
                        </div>
                      </div>
                    </div>
                    <div className="zs-shop-row" style={{ marginTop: 2 }}>
                      {!owned ? (
                        <button
                          className="zs-shop-btn amber"
                          disabled={selfP.cash < def.cost || selfP.downed}
                          onClick={() => dispatchAction('buy_weapon', wid)}
                        >
                          Buy {formatCash(def.cost)}
                        </button>
                      ) : (
                        <>
                          <button
                            className="zs-shop-btn"
                            disabled={equipped}
                            onClick={() => dispatchAction('switch_weapon', wid)}
                          >
                            {equipped ? 'Equipped' : 'Equip'}
                          </button>
                          {lvl < MAX_UPGRADE_TIER ? (
                            <button
                              className="zs-shop-btn amber tabular"
                              disabled={selfP.cash < upgCost || selfP.downed}
                              onClick={() => dispatchAction('upgrade_weapon', wid)}
                            >
                              Upgrade Mk {lvl + 1} ({formatCash(upgCost)})
                            </button>
                          ) : (
                            <span style={{ fontSize: 11, fontWeight: 800, color: '#FACC15' }}>OMEGA MK 20</span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {shopTab === 'base' && (
            <>
              {/* Expandable Arena & Compound Perimeter */}
              <div className="zs-shop-item">
                <div className="zs-shop-row">
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#2EE6A6', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Expand size={13} />
                    <span>Expand Arena Perimeter</span>
                  </div>
                  <span
                    className="zs-tier-pill tabular"
                    style={{ borderColor: getTierBadgeColor(areaLevel), color: getTierBadgeColor(areaLevel) }}
                  >
                    LV {areaLevel}/{MAX_UPGRADE_TIER}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: '#94A3B8' }}>
                  Current Arena: <strong>{hudSnap?.arenaW ?? ARENA_W}×{hudSnap?.arenaH ?? ARENA_H}</strong> •{' '}
                  {hudSnap?.turrets.length ?? 4} Watchtower Pads (Lv 3 → 6 Pads, Lv 6 → 8 Pads!)
                </div>
                {areaLevel < MAX_UPGRADE_TIER ? (
                  <button
                    className="zs-shop-btn amber tabular"
                    style={{ alignSelf: 'flex-start' }}
                    disabled={selfP.cash < nextAreaCost || selfP.downed}
                    onClick={() => dispatchAction('expand_area')}
                  >
                    Expand Sector Lv {areaLevel + 1} ({formatCash(nextAreaCost)})
                  </button>
                ) : (
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#FACC15' }}>MAX FORTRESS SCALE</span>
                )}
              </div>

              {/* Gate Fortifications (Lv 1..20) & Turret Targeting */}
              <div className="zs-shop-item">
                <div className="zs-shop-row">
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#38BDF8' }}>Base Gates &amp; Watchtowers</div>
                  <span
                    className="zs-tier-pill tabular"
                    style={{ borderColor: getTierBadgeColor(gateTier), color: getTierBadgeColor(gateTier) }}
                  >
                    TIER {gateTier}/{MAX_UPGRADE_TIER}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: '#94A3B8' }}>
                  {getGateTierName(gateTier)} {gateTier >= 3 ? '• Auto-Regen + Shock Thorns Active!' : '• Tier 3+ unlocks Regen & Thorns'}
                </div>
                <div className="zs-shop-row">
                  {gateTier < MAX_UPGRADE_TIER ? (
                    <button
                      className="zs-shop-btn amber tabular"
                      disabled={selfP.cash < nextGateCost || selfP.downed}
                      onClick={() => dispatchAction('upgrade_gates')}
                    >
                      Fortify Tier {gateTier + 1} ({formatCash(nextGateCost)})
                    </button>
                  ) : (
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#FACC15' }}>OMEGA BARRIER</span>
                  )}
                  <button
                    className="zs-shop-btn"
                    onClick={() => dispatchAction('cycle_turret_target')}
                    title="Switch targeting priority for all Elevated Watchtowers"
                  >
                    Towers: {(hudSnap?.turretTargetMode ?? 'nearest').toUpperCase()}
                  </button>
                </div>
              </div>

              {/* 4 Repeatable 20-Tier Operator Perks */}
              <div className="zs-shop-item">
                <div style={{ fontSize: 12, fontWeight: 800, color: '#FACC15', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Sparkles size={13} />
                  <span>Operator Perks (Lv 0 → 20)</span>
                </div>

                <div className="zs-perk-list">
                  <div className="zs-shop-row">
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: '#FB7185' }}>
                        Juggernog Armor <span className="tabular">Lv {selfP.perkJugg}/20</span>
                      </div>
                      <div style={{ fontSize: 10.5, color: '#94A3B8' }}>+35 Max HP &amp; Full Heal ({selfP.maxHp} HP)</div>
                    </div>
                    {selfP.perkJugg >= MAX_UPGRADE_TIER ? (
                      <span style={{ fontSize: 10, fontWeight: 800, color: '#FACC15' }}>MAX</span>
                    ) : (
                      <button
                        className="zs-shop-btn tabular"
                        disabled={selfP.cash < juggCost || selfP.downed}
                        onClick={() => dispatchAction('buy_perk_jugg')}
                      >
                        {formatCash(juggCost)}
                      </button>
                    )}
                  </div>

                  <div className="zs-shop-row">
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: '#38BDF8' }}>
                        Speed Cola <span className="tabular">Lv {selfP.perkSpeed}/20</span>
                      </div>
                      <div style={{ fontSize: 10.5, color: '#94A3B8' }}>Faster Move, Reload &amp; Dodge Roll</div>
                    </div>
                    {selfP.perkSpeed >= MAX_UPGRADE_TIER ? (
                      <span style={{ fontSize: 10, fontWeight: 800, color: '#FACC15' }}>MAX</span>
                    ) : (
                      <button
                        className="zs-shop-btn tabular"
                        disabled={selfP.cash < speedCost || selfP.downed}
                        onClick={() => dispatchAction('buy_perk_speed')}
                      >
                        {formatCash(speedCost)}
                      </button>
                    )}
                  </div>

                  <div className="zs-shop-row">
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: '#FACC15' }}>
                        Precision Optics <span className="tabular">Lv {selfP.perkCrit}/20</span>
                      </div>
                      <div style={{ fontSize: 10.5, color: '#94A3B8' }}>
                        {Math.min(88, 8 + selfP.perkCrit * 4)}% Chance for 2.2x CRIT Hits
                      </div>
                    </div>
                    {selfP.perkCrit >= MAX_UPGRADE_TIER ? (
                      <span style={{ fontSize: 10, fontWeight: 800, color: '#FACC15' }}>MAX</span>
                    ) : (
                      <button
                        className="zs-shop-btn tabular"
                        disabled={selfP.cash < critCost || selfP.downed}
                        onClick={() => dispatchAction('buy_perk_crit')}
                      >
                        {formatCash(critCost)}
                      </button>
                    )}
                  </div>

                  <div className="zs-shop-row">
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: '#4ADE80' }}>
                        Cash Greed &amp; Magnet <span className="tabular">Lv {selfP.perkGreed}/20</span>
                      </div>
                      <div style={{ fontSize: 10.5, color: '#94A3B8' }}>
                        +{selfP.perkGreed * 15}% Cash Earned &amp; Wider Loot Pull
                      </div>
                    </div>
                    {selfP.perkGreed >= MAX_UPGRADE_TIER ? (
                      <span style={{ fontSize: 10, fontWeight: 800, color: '#FACC15' }}>MAX</span>
                    ) : (
                      <button
                        className="zs-shop-btn tabular"
                        disabled={selfP.cash < greedCost || selfP.downed}
                        onClick={() => dispatchAction('buy_perk_greed')}
                      >
                        {formatCash(greedCost)}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {shopTab === 'cosmetics' && (
            <>
              <div className="zs-shop-item">
                <div style={{ fontSize: 12, fontWeight: 800, color: '#F8FAFC' }}>Operator Armor Skin</div>
                <div className="zs-cos-grid">
                  {SKIN_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      className={`zs-cos-chip ${cosmetics.skin === opt.id ? 'active' : ''}`}
                      onClick={() => updateCosmeticField('skin', opt.id)}
                    >
                      <span className="zs-swatch" style={{ background: opt.swatch, borderColor: opt.accent }} />
                      <span>{opt.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="zs-shop-item">
                <div style={{ fontSize: 12, fontWeight: 800, color: '#F8FAFC' }}>Headgear &amp; Visor</div>
                <div className="zs-cos-grid">
                  {HAT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      className={`zs-cos-chip ${cosmetics.hat === opt.id ? 'active' : ''}`}
                      onClick={() => updateCosmeticField('hat', opt.id)}
                    >
                      <span className="zs-swatch" style={{ background: opt.swatch, borderColor: opt.accent }} />
                      <span>{opt.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="zs-shop-item">
                <div style={{ fontSize: 12, fontWeight: 800, color: '#F8FAFC' }}>Weapon &amp; Tracer Finish</div>
                <div className="zs-cos-grid">
                  {TRACER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      className={`zs-cos-chip ${cosmetics.tracer === opt.id ? 'active' : ''}`}
                      onClick={() => updateCosmeticField('tracer', opt.id)}
                    >
                      <span className="zs-swatch" style={{ background: opt.swatch, borderColor: opt.accent }} />
                      <span>{opt.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="zs-shop-item">
                <div style={{ fontSize: 12, fontWeight: 800, color: '#F8FAFC' }}>Movement Trail &amp; Aura</div>
                <div className="zs-cos-grid">
                  {AURA_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      className={`zs-cos-chip ${cosmetics.aura === opt.id ? 'active' : ''}`}
                      onClick={() => updateCosmeticField('aura', opt.id)}
                    >
                      <span className="zs-swatch" style={{ background: opt.swatch, borderColor: opt.accent }} />
                      <span>{opt.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ fontSize: 11, color: '#94A3B8', textAlign: 'center' }}>
                Cosmetics save automatically &amp; sync live to all friends on Wi-Fi!
              </div>
            </>
          )}
        </div>
      )}

      {/* Bottom Weapon Hotbar & Ammo */}
      {selfP && (
        <div className="zs-bottombar">
          <div className="zs-weapons">
            {WEAPON_ORDER.map((wid) => {
              const def = WEAPON_DEFS[wid];
              const owned = selfP.owned.includes(wid);
              const active = selfP.weap === wid;
              const lvl = selfP.lvls[wid] || 1;
              return (
                <button
                  key={wid}
                  className={`zs-weap-slot ${active ? 'active' : ''} ${!owned ? 'locked' : ''}`}
                  onClick={() => {
                    if (owned) {
                      dispatchAction('switch_weapon', wid);
                    } else {
                      setShopOpen(true);
                      setShopTab('weapons');
                    }
                  }}
                >
                  <div className="zs-weap-key">[{def.slot}]</div>
                  <div className="zs-weap-name">{def.shortName}</div>
                  <div className="zs-weap-meta" style={owned ? { color: getTierBadgeColor(lvl) } : undefined}>
                    {owned ? `Mk ${lvl}` : formatCash(def.cost)}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="zs-ammo-panel">
            <div>
              <div className="zs-ammo-sub tabular" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Heart size={12} color="#34D399" />
                <span>HP {selfP.hp}/{selfP.maxHp}</span>
              </div>
              <div className="zs-ammo-sub tabular" style={{ marginTop: 4, color: '#FB923C' }}>
                FRAGS [G/RMB]: {selfP.frags}/{MAX_FRAGS} • MINES [F]: {selfP.mines}/{MAX_MINES}
              </div>
              <div className="zs-ammo-sub tabular" style={{ marginTop: 3 }}>
                {selfP.dashCd > 0 ? `ROLL ${selfP.dashCd.toFixed(1)}s` : 'ROLL [SPACE] READY'}
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div className="zs-ammo-big tabular" style={{ color: selfP.reload > 0 ? '#38BDF8' : '#F8FAFC' }}>
                {selfP.reload > 0 ? 'RELOAD' : `${selfP.ammo} / ${selfP.reserve < 0 ? '∞' : selfP.reserve}`}
              </div>
              <div className="zs-ammo-sub" style={{ marginTop: 3 }}>
                <Crosshair size={11} style={{ display: 'inline', marginRight: 4 }} />
                {WEAPON_DEFS[selfP.weap].name} • [R] Reload • [E] Action
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Controls Help Modal */}
      {showHelp && (
        <div className="zs-modal-backdrop" onClick={() => setShowHelp(false)}>
          <div className="zs-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 18, color: '#34D399' }}>Zombie Siege — Tactical Field Guide</h3>
              <button className="zs-icon-btn" onClick={() => setShowHelp(false)}>
                <X size={15} />
              </button>
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.65, color: '#CBD5E1' }}>
              <div><strong>WASD / Arrows:</strong> Move &nbsp;|&nbsp; <strong>LMB:</strong> Shoot &nbsp;|&nbsp; <strong>G / Right-Click:</strong> Frag OVER Walls &nbsp;|&nbsp; <strong>F:</strong> Shock Mine</div>
              <div><strong>1 – 6:</strong> Switch Weapons &nbsp;|&nbsp; <strong>R:</strong> Reload &nbsp;|&nbsp; <strong>Space / Shift:</strong> Dodge Roll &nbsp;|&nbsp; <strong>Mouse Wheel / Z:</strong> Zoom &amp; Follow</div>
              <div><strong>B:</strong> Arsenal &amp; 20-Tier Upgrades &nbsp;|&nbsp; <strong>C:</strong> Operator Cosmetics (Skins, Hats, Tracers, Auras) &nbsp;|&nbsp; <strong>M:</strong> Minimap Radar</div>
              <div><strong>Hold E:</strong> Revive allies (+$100), Repair gates, Build/Upgrade <strong>Elevated Watchtowers (Mk 1 → Mk 20)</strong>, or Med/Ammo.</div>
              <div style={{ marginTop: 8, color: '#FDE68A' }}>
                <strong>Prestige Scaling:</strong> Weapons, Towers, Gates, Perks, and <strong>Arena Sector Area</strong> all scale up to <strong>Tier 20</strong> — expanding to Lv 3 &amp; Lv 6 unlocks up to <strong>8 Watchtowers</strong>, while Tiers 12–20 are ultra-high-cost prestige milestones!
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Victory / Defeat Scoreboard Modal */}
      {hudSnap && (hudSnap.phase === 'victory' || hudSnap.phase === 'defeat') && (
        <div className="zs-modal-backdrop">
          <div className="zs-modal">
            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  fontSize: 26,
                  fontWeight: 900,
                  color: hudSnap.phase === 'victory' ? '#34D399' : '#F87171',
                  letterSpacing: '0.06em'
                }}
              >
                {hudSnap.phase === 'victory' ? 'EXTRACTION COMPLETE' : 'COMPOUND OVERRUN'}
              </div>
              <div style={{ fontSize: 13, color: '#94A3B8', marginTop: 4 }}>
                Reached Wave {hudSnap.wave} • Sector Lv {areaLevel} • Survived {formatTime(hudSnap.elapsed)} • {hudSnap.mode}
              </div>
            </div>

            <table className="zs-score-table">
              <thead>
                <tr>
                  <th>Defender</th>
                  <th>Kills</th>
                  <th>Revives</th>
                  <th>Cash</th>
                </tr>
              </thead>
              <tbody>
                {[...hudSnap.players]
                  .sort((a, b) => b.kills - a.kills)
                  .map((p) => (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 700, color: p.color }}>
                        {p.name} {p.isBot ? '(AI)' : ''}
                      </td>
                      <td className="tabular">{p.kills}</td>
                      <td className="tabular">{p.revives}</td>
                      <td className="tabular" style={{ color: '#4ADE80' }}>{formatCash(p.cash)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 6 }}>
              {room.isHost && (
                <button className="zs-icon-btn accent" onClick={() => dispatchAction('restart')}>
                  <RotateCcw size={15} />
                  <span>Play Again</span>
                </button>
              )}
              <button className="zs-icon-btn" onClick={onExitToLobby}>
                <span>Return to Lobby</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
