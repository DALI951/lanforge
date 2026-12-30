import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Crosshair,
  Heart,
  HelpCircle,
  LogOut,
  RotateCcw,
  Shield,
  ShoppingBag,
  Skull,
  Volume2,
  VolumeX,
  X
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
  AMMO_COST,
  ARENA_H,
  ARENA_W,
  IN_DASH,
  IN_DOWN,
  IN_FIRE,
  IN_INTERACT,
  IN_LEFT,
  IN_RELOAD,
  IN_RIGHT,
  IN_UP,
  MED_COST,
  STATIONS,
  type DifficultyId,
  type GamePacket,
  type HostSnapshotPacket,
  type ModeId,
  type PlayerInput,
  type SfxKey,
  type WeaponId
} from './types';
import { WEAPON_DEFS, WEAPON_ORDER, getWeaponUpgradeCost } from './weapons';
import './zombie-siege.css';

const SNAP_INTERVAL_MS = 50; // 20Hz compact snapshots
const HUD_INTERVAL_MS = 85; // <= 12Hz React HUD updates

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
      if (!pp || Math.hypot(p.x - pp.x, p.y - pp.y) > 200) return p;
      return {
        ...p,
        x: pp.x + (p.x - pp.x) * t,
        y: pp.y + (p.y - pp.y) * t
      };
    }),
    zombies: curr.zombies.map((z) => {
      const pz = prevZombies.get(z.id);
      if (!pz || Math.hypot(z.x - pz.x, z.y - pz.y) > 140) return z;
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
    mouseWorldX: ARENA_W * 0.5,
    mouseWorldY: ARENA_H * 0.5,
    lastSentAt: 0
  });

  const [hudSnap, setHudSnap] = useState<HostSnapshotPacket | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [muted, setMuted] = useState(() => zombieAudio.isMuted());

  const sendPacket = useCallback((pkt: GamePacket) => {
    try {
      window.lanforge?.lan?.sendGamePacket?.(pkt);
    } catch {
      // Safe fallback in isolated preview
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
    const startWave = Number(r.settings?.startWave ?? 1);
    const turretsEnabled = r.settings?.turrets !== false;

    return {
      mode,
      difficulty,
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
      action: 'switch_weapon' | 'buy_weapon' | 'upgrade_weapon' | 'buy_ammo' | 'buy_med' | 'deploy_turret' | 'restart',
      weaponId?: WeaponId,
      padId?: number
    ) => {
      zombieAudio.unlock();
      if (roomRef.current.isHost && simRef.current) {
        if (action === 'restart') {
          simRef.current.restart(roomRef.current.players);
          const first = simRef.current.buildSnapshot(true);
          pushLocalSnapshot(first);
          setHudSnap(first);
          sendPacket(first);
          return;
        }
        simRef.current.handleAction(roomRef.current.selfPlayerId, action, weaponId, padId);
      } else {
        sendPacket({
          tag: 'lf18',
          type: 'action',
          epoch: epochRef.current,
          action,
          weaponId,
          padId
        });
      }
    },
    [pushLocalSnapshot, sendPacket]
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

    const selfP = snapBufRef.current.curr?.players.find((p) => p.id === roomRef.current.selfPlayerId);
    const sx = selfP?.x ?? ARENA_W * 0.5;
    const sy = selfP?.y ?? ARENA_H * 0.5;
    const aimAngle = Math.round(Math.atan2(st.mouseWorldY - sy, st.mouseWorldX - sx) * 100) / 100;

    return {
      bits,
      aimAngle,
      aimX: Math.round(st.mouseWorldX),
      aimY: Math.round(st.mouseWorldY)
    };
  }, []);

  // Keep host roster synced when players join/leave
  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.syncPlayersRoster(room.players);
    }
  }, [room.isHost, room.players]);

  // Initialize Host Sim & Subscribe to LAN packets
  useEffect(() => {
    const isHost = roomRef.current.isHost;
    if (isHost) {
      const sim = new ZombieSiegeSimulation(parseSimConfig());
      simRef.current = sim;
      const firstSnap = sim.buildSnapshot(true);
      pushLocalSnapshot(firstSnap);
      setHudSnap(firstSnap);
      sendPacket(firstSnap);
    }

    const unsub = window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
      const pkt = payload as GamePacket | null;
      if (!pkt || typeof pkt !== 'object' || pkt.tag !== 'lf18') return;

      if (pkt.type === 'snap') {
        if (roomRef.current.isHost) return;
        pushLocalSnapshot(pkt);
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
        simRef.current.handleAction(fromId, pkt.action, pkt.weaponId, pkt.padId);
      }
    });

    return () => {
      unsub?.();
      simRef.current = null;
    };
  }, [parseSimConfig, pushLocalSnapshot, sendPacket]);

  // Keyboard & window.blur listeners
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
      } else if (e.code === 'Escape') {
        setShopOpen(false);
        setShowHelp(false);
      } else if (e.code === 'KeyE') {
        // Open Arsenal Shop if standing right next to Arsenal Crate
        const curr = snapBufRef.current.curr;
        const selfP = curr?.players.find((p) => p.id === roomRef.current.selfPlayerId);
        const arsenal = STATIONS.find((s) => s.id === 'arsenal');
        if (selfP && !selfP.downed && arsenal && Math.hypot(selfP.x - arsenal.x, selfP.y - arsenal.y) <= arsenal.radius + 20) {
          setShopOpen(true);
        }
      } else if (e.code >= 'Digit1' && e.code <= 'Digit5') {
        const idx = Number(e.code.charAt(5)) - 1;
        const wid = WEAPON_ORDER[idx];
        if (wid) {
          const selfP = snapBufRef.current.curr?.players.find((p) => p.id === roomRef.current.selfPlayerId);
          if (selfP?.owned.includes(wid)) {
            dispatchAction('switch_weapon', wid);
          } else {
            setShopOpen(true);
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
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) inputRef.current.lmb = false;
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
        // Client sends input at 30Hz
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
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          let renderSnap = buf.curr;
          if (buf.prev) {
            const alpha = Math.min(1, (now - buf.currAt) / SNAP_INTERVAL_MS);
            renderSnap = interpolateSnapshot(buf.prev, buf.curr, alpha);
          }
          transformRef.current = renderZombieSiegeFrame(
            ctx,
            cssW,
            cssH,
            renderSnap,
            vfxRef.current,
            roomRef.current.selfPlayerId,
            now / 1000
          );
        }
      }

      // Throttled React HUD update (<= 12Hz)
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
    if (e.button === 0) {
      zombieAudio.unlock();
      inputRef.current.lmb = true;
    }
  };

  const selfP = hudSnap?.players.find((p) => p.id === room.selfPlayerId);
  const boss = hudSnap?.zombies.find((z) => z.k === 'juggernaut');

  return (
    <div className="zs-root">
      <canvas
        ref={canvasRef}
        className="zs-canvas"
        onMouseMove={handleCanvasMouseMove}
        onMouseDown={handleCanvasMouseDown}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Top HUD Bar */}
      <div className="zs-topbar">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <div className="zs-pill">
            <Shield size={15} color="#34D399" />
            <span className="zs-wave-badge">
              WAVE {hudSnap?.wave ?? 1}
              {hudSnap && hudSnap.maxWaves > 0 ? ` / ${hudSnap.maxWaves}` : ''}
            </span>
            <span style={{ color: '#64748B' }}>•</span>
            <span style={{ color: '#94A3B8', fontSize: 12 }}>{hudSnap?.mode ?? room.mode}</span>
          </div>

          <div className="zs-pill">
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
            <div className="zs-pill">
              <span className="zs-cash-badge">${selfP.cash}</span>
              <span style={{ color: '#64748B' }}>•</span>
              <span style={{ fontSize: 12, color: '#CBD5E1' }}>{selfP.kills} KILLS</span>
            </div>
          )}
        </div>

        <div className="zs-controls-row">
          <button
            className="zs-icon-btn accent"
            onClick={() => setShopOpen((v) => !v)}
            title="Arsenal Shop (B)"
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
          <button className="zs-icon-btn" onClick={() => setShowHelp((v) => !v)} title="Controls">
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
          <div className="zs-boss-head">
            <span>ARMORED JUGGERNAUT BOSS</span>
            <span>
              {boss.hp} / {boss.mhp} HP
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
                  <span style={{ color: p.downed ? '#FCA5A5' : '#4ADE80' }}>
                    {p.dead ? 'DEAD' : p.downed ? `BLEED ${Math.ceil(p.bleed)}s` : `$${p.cash}`}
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

      {/* Arsenal Shop Drawer */}
      {shopOpen && selfP && (
        <div className="zs-shop-drawer">
          <div className="zs-shop-title">
            <span>ARSENAL CRATE (${selfP.cash})</span>
            <button className="zs-icon-btn" style={{ padding: '4px 6px' }} onClick={() => setShopOpen(false)}>
              <X size={14} />
            </button>
          </div>

          <div className="zs-shop-item">
            <div className="zs-shop-row">
              <div>
                <div style={{ fontSize: 12, fontWeight: 800 }}>Field Supplies</div>
                <div style={{ fontSize: 11, color: '#94A3B8' }}>Instant Medkit & Max Ammo</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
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
              </div>
            </div>
          </div>

          {WEAPON_ORDER.map((wid) => {
            const def = WEAPON_DEFS[wid];
            const owned = selfP.owned.includes(wid);
            const lvl = selfP.lvls[wid] || 1;
            const upgCost = getWeaponUpgradeCost(wid, lvl);
            const equipped = selfP.weap === wid;

            return (
              <div key={wid} className="zs-shop-item">
                <div className="zs-shop-row">
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: def.color }}>
                      [{def.slot}] {def.name} {owned ? `• Mk ${lvl}` : ''}
                    </div>
                    <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{def.desc}</div>
                  </div>
                </div>
                <div className="zs-shop-row" style={{ marginTop: 2 }}>
                  {!owned ? (
                    <button
                      className="zs-shop-btn amber"
                      disabled={selfP.cash < def.cost || selfP.downed}
                      onClick={() => dispatchAction('buy_weapon', wid)}
                    >
                      Buy ${def.cost}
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
                      {lvl < 3 ? (
                        <button
                          className="zs-shop-btn amber"
                          disabled={selfP.cash < upgCost || selfP.downed}
                          onClick={() => dispatchAction('upgrade_weapon', wid)}
                        >
                          Upgrade Mk {lvl + 1} (${upgCost})
                        </button>
                      ) : (
                        <span style={{ fontSize: 11, fontWeight: 800, color: '#34D399' }}>MAX TIER</span>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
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
              return (
                <button
                  key={wid}
                  className={`zs-weap-slot ${active ? 'active' : ''} ${!owned ? 'locked' : ''}`}
                  onClick={() => (owned ? dispatchAction('switch_weapon', wid) : setShopOpen(true))}
                >
                  <div className="zs-weap-key">[{def.slot}]</div>
                  <div className="zs-weap-name">{def.shortName}</div>
                  <div className="zs-weap-meta">{owned ? `Mk ${selfP.lvls[wid] || 1}` : `$${def.cost}`}</div>
                </button>
              );
            })}
          </div>

          <div className="zs-ammo-panel">
            <div>
              <div className="zs-ammo-sub" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Heart size={12} color="#34D399" />
                <span>HP {selfP.hp}/{selfP.maxHp}</span>
              </div>
              <div className="zs-ammo-sub" style={{ marginTop: 4 }}>
                {selfP.dashCd > 0 ? `ROLL ${selfP.dashCd.toFixed(1)}s` : 'ROLL [SPACE] READY'}
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div className="zs-ammo-big" style={{ color: selfP.reload > 0 ? '#38BDF8' : '#F8FAFC' }}>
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
            <div style={{ fontSize: 13, lineHeight: 1.6, color: '#CBD5E1' }}>
              <div><strong>WASD / Arrows:</strong> Move &nbsp;|&nbsp; <strong>Mouse + LMB:</strong> Aim & Shoot</div>
              <div><strong>1 – 5:</strong> Switch Weapons &nbsp;|&nbsp; <strong>R:</strong> Reload &nbsp;|&nbsp; <strong>Space / Shift:</strong> Dodge Roll</div>
              <div><strong>B:</strong> Open Arsenal Shop anywhere (buy/upgrade weapons, ammo, medkits)</div>
              <div><strong>Hold E:</strong> Revive downed teammates (+$75), Repair damaged barricades (+$10), Deploy/Upgrade Auto-Turrets on corner pads, or use Med/Ammo Station.</div>
              <div style={{ marginTop: 8, color: '#FDE68A' }}>
                <strong>Tip:</strong> Every 3rd wave spawns an armored Juggernaut Boss. Keep perimeter barricades repaired and deploy corner turrets to hold the compound!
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
                Reached Wave {hudSnap.wave} • Survived {formatTime(hudSnap.elapsed)} • {hudSnap.mode} ({hudSnap.difficulty})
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
                      <td>{p.kills}</td>
                      <td>{p.revives}</td>
                      <td style={{ color: '#4ADE80' }}>${p.cash}</td>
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
