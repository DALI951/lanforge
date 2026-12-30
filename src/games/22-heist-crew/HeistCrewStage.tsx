import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Clock,
  DollarSign,
  EyeOff,
  HelpCircle,
  LogOut,
  RotateCcw,
  ShieldAlert,
  Volume2,
  VolumeX,
  X,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { heistAudio } from './audio';
import { TERMINALS, VAULT_CONSOLE } from './map';
import {
  createBankStaticCanvas,
  createVfxState,
  ingestFxEvents,
  renderHeistFrame,
  stepVfx
} from './renderer';
import { HeistCrewSimulation } from './simulation';
import {
  IN_DOWN,
  IN_DROP,
  IN_EMP,
  IN_INTERACT,
  IN_LEFT,
  IN_RIGHT,
  IN_STEALTH,
  IN_UP,
  WORLD_H,
  WORLD_W,
  type GamePacket,
  type HostSnapshotPacket,
  type ModeId,
  type PlayerInput,
  type SecurityLevel,
  type SfxKey
} from './types';
import './heist-crew.css';

const SNAP_INTERVAL_MS = 50; // 20Hz compact snapshots
const HUD_INTERVAL_MS = 85; // <= 12Hz React HUD updates

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatCash(amount: number): string {
  if (amount >= 1_000_000) {
    return `$${(amount / 1_000_000).toFixed(2)}M`;
  }
  return `$${Math.round(amount / 1000)}K`;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function interpolateSnapshot(
  prev: HostSnapshotPacket,
  curr: HostSnapshotPacket,
  alpha: number
): HostSnapshotPacket {
  const t = Math.max(0, Math.min(1, alpha));
  const prevPlayers = new Map(prev.players.map((p) => [p.id, p]));
  const prevGuards = new Map(prev.guards.map((g) => [g.id, g]));
  const prevCams = new Map(prev.cameras.map((c) => [c.id, c]));
  const prevBags = new Map(prev.bags.map((b) => [b.id, b]));

  return {
    ...curr,
    players: curr.players.map((p) => {
      const pp = prevPlayers.get(p.id);
      if (!pp || Math.hypot(p.x - pp.x, p.y - pp.y) > 180) return p;
      return {
        ...p,
        x: pp.x + (p.x - pp.x) * t,
        y: pp.y + (p.y - pp.y) * t,
        ang: lerpAngle(pp.ang, p.ang, t)
      };
    }),
    guards: curr.guards.map((g) => {
      const pg = prevGuards.get(g.id);
      if (!pg || Math.hypot(g.x - pg.x, g.y - pg.y) > 160) return g;
      return {
        ...g,
        x: pg.x + (g.x - pg.x) * t,
        y: pg.y + (g.y - pg.y) * t,
        ang: lerpAngle(pg.ang, g.ang, t)
      };
    }),
    cameras: curr.cameras.map((c) => {
      const pc = prevCams.get(c.id);
      if (!pc) return c;
      return {
        ...c,
        ang: lerpAngle(pc.ang, c.ang, t)
      };
    }),
    bags: curr.bags.map((b) => {
      const pb = prevBags.get(b.id);
      if (!pb || Math.hypot(b.x - pb.x, b.y - pb.y) > 180) return b;
      return {
        ...b,
        x: pb.x + (b.x - pb.x) * t,
        y: pb.y + (b.y - pb.y) * t
      };
    })
  };
}

function getContextPrompt(snap: HostSnapshotPacket, selfId: string): string {
  const me = snap.players.find((p) => p.id === selfId);
  if (!me) return '';
  if (me.downed) return 'YOU ARE DOWN — CRAWL TOWARD TEAMMATES FOR REVIVE!';

  // Near downed mate?
  for (const mate of snap.players) {
    if (mate.id !== me.id && mate.downed && Math.hypot(mate.x - me.x, mate.y - me.y) <= 56) {
      return `HOLD [E] — REVIVE ${mate.name.toUpperCase()}`;
    }
  }

  // Carrying gold bag?
  if (me.carrying >= 0) {
    return 'CARRYING GOLD BAG • HAUL TO GETAWAY VAN • [G] THROW BAG';
  }

  // Near terminal?
  for (const term of TERMINALS) {
    if (Math.hypot(term.x - me.x, term.y - me.y) <= term.radius + 10) {
      const st = snap.terminals.find((t) => t.id === term.id);
      if (st && st.disableSec <= 16) {
        return `HOLD [E] — HACK ${term.label} (OFFLINE 20s)`;
      }
    }
  }

  // Near vault drill console?
  if (
    !snap.vault.doorOpen &&
    Math.hypot(VAULT_CONSOLE.x - me.x, VAULT_CONSOLE.y - me.y) <= VAULT_CONSOLE.radius + 12
  ) {
    return snap.vault.drillPlanted
      ? 'HOLD [E] — BOOST THERMAL DRILL (+45% SPEED)'
      : 'HOLD [E] — PLANT THERMAL DRILL';
  }

  // Near loose gold bag?
  for (const bag of snap.bags) {
    if (!bag.secured && bag.carrierId === null && Math.hypot(bag.x - me.x, bag.y - me.y) <= 54) {
      return 'PRESS [E] — GRAB GOLD LOOT BAG';
    }
  }

  if (snap.lootSecured >= snap.lootGoal) {
    return 'LOOT QUOTA MET — ALL CREW TO THE GETAWAY VAN!';
  }
  return '';
}

function getHeistGrade(snap: HostSnapshotPacket): string {
  if (snap.phase !== 'victory') return 'F';
  if (snap.ghostIntact && snap.lootSecured > snap.lootGoal) return 'S+ GHOST';
  if (snap.ghostIntact) return 'S GHOST';
  if (snap.timeSec < 150) return 'A';
  if (snap.timeSec < 240) return 'B';
  return 'C';
}

export const HeistCrewStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  const simRef = useRef<HeistCrewSimulation | null>(null);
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
    mouseWorldX: WORLD_W * 0.5,
    mouseWorldY: WORLD_H * 0.5,
    lastSentAt: 0
  });

  const [hudSnap, setHudSnap] = useState<HostSnapshotPacket | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [muted, setMuted] = useState(() => heistAudio.isMuted());

  const sendPacket = useCallback((pkt: GamePacket) => {
    try {
      window.lanforge?.lan?.sendGamePacket?.(pkt);
    } catch {
      // Safe fallback outside LAN host
    }
  }, []);

  const parseSimConfig = useCallback(() => {
    const r = roomRef.current;
    const rawMode = String(r.mode ?? 'Silent Ghost');
    const mode: ModeId =
      rawMode === 'Loud Assault' || rawMode === 'Speedrun Heist' ? rawMode : 'Silent Ghost';
    const rawSec = String(r.settings?.security ?? 'Standard');
    const security: SecurityLevel =
      rawSec === 'High' || rawSec === 'Fort Knox' ? rawSec : 'Standard';
    const lootGoal = Number(r.settings?.lootGoal ?? 6);
    const empEnabled = r.settings?.friendlyStun !== false;

    return {
      mode,
      security,
      lootGoal: Number.isFinite(lootGoal) ? lootGoal : 6,
      empEnabled,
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
          heistAudio.play(ev.k as SfxKey);
        }
      }
    }
  }, []);

  const handleRestart = useCallback(() => {
    heistAudio.unlock();
    if (roomRef.current.isHost && simRef.current) {
      simRef.current.restart(roomRef.current.players);
      const first = simRef.current.buildSnapshot(true);
      pushLocalSnapshot(first);
      setHudSnap(first);
      sendPacket(first);
    }
  }, [pushLocalSnapshot, sendPacket]);

  const buildCurrentInput = useCallback((): PlayerInput => {
    const st = inputRef.current;
    const ks = st.keys;
    let bits = 0;
    if (ks.has('KeyW') || ks.has('ArrowUp')) bits |= IN_UP;
    if (ks.has('KeyS') || ks.has('ArrowDown')) bits |= IN_DOWN;
    if (ks.has('KeyA') || ks.has('ArrowLeft')) bits |= IN_LEFT;
    if (ks.has('KeyD') || ks.has('ArrowRight')) bits |= IN_RIGHT;
    if (ks.has('ShiftLeft') || ks.has('ShiftRight')) bits |= IN_STEALTH;
    if (ks.has('KeyE')) bits |= IN_INTERACT;
    if (ks.has('KeyQ') || ks.has('Space')) bits |= IN_EMP;
    if (ks.has('KeyG')) bits |= IN_DROP;

    const selfP = snapBufRef.current.curr?.players.find(
      (p) => p.id === roomRef.current.selfPlayerId
    );
    const sx = selfP?.x ?? WORLD_W * 0.5;
    const sy = selfP?.y ?? WORLD_H * 0.85;
    const aimAngle = Math.round(Math.atan2(st.mouseWorldY - sy, st.mouseWorldX - sx) * 100) / 100;

    return { bits, aimAngle };
  }, []);

  // Keep host roster synced when players join/leave
  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.syncPlayersRoster(room.players);
    }
  }, [room.isHost, room.players]);

  // Initialize Host Sim & LAN Packet Subscription
  useEffect(() => {
    if (roomRef.current.isHost) {
      const sim = new HeistCrewSimulation(parseSimConfig());
      simRef.current = sim;
      const firstSnap = sim.buildSnapshot(true);
      pushLocalSnapshot(firstSnap);
      setHudSnap(firstSnap);
      sendPacket(firstSnap);
    }

    const unsub = window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
      const pkt = payload as GamePacket | null;
      if (!pkt || typeof pkt !== 'object' || pkt.tag !== 'lf22') return;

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
          aimAngle: pkt.aimAngle
        });
      }
    });

    return () => {
      unsub?.();
      simRef.current = null;
    };
  }, [parseSimConfig, pushLocalSnapshot, sendPacket]);

  // Keyboard & window.blur cleanup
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
      heistAudio.unlock();
      inputRef.current.keys.add(e.code);
      if (e.code === 'Escape') {
        setShowHelp(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      inputRef.current.keys.delete(e.code);
    };

    const onBlur = () => {
      inputRef.current.keys.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Main 60 FPS Render & Host Simulation Loop
  useEffect(() => {
    if (!staticCanvasRef.current) {
      staticCanvasRef.current = createBankStaticCanvas();
    }

    let rafId = 0;
    let lastFrameMs = performance.now();
    let lastSnapMs = lastFrameMs;
    let lastHudMs = lastFrameMs;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      // Apply local input
      const localInput = buildCurrentInput();
      if (roomRef.current.isHost && simRef.current) {
        simRef.current.setPlayerInput(roomRef.current.selfPlayerId, localInput);
        simRef.current.step(dt);

        if (nowMs - lastSnapMs >= SNAP_INTERVAL_MS) {
          lastSnapMs = nowMs;
          const snap = simRef.current.buildSnapshot(true);
          pushLocalSnapshot(snap);
          sendPacket(snap);
        }
      } else if (nowMs - inputRef.current.lastSentAt >= SNAP_INTERVAL_MS) {
        inputRef.current.lastSentAt = nowMs;
        sendPacket({
          tag: 'lf22',
          type: 'in',
          epoch: epochRef.current,
          bits: localInput.bits,
          aimAngle: localInput.aimAngle
        });
      }

      stepVfx(vfxRef.current, dt);

      // Render canvas with DPR capped to 1.5
      const canvas = canvasRef.current;
      const staticCanvas = staticCanvasRef.current;
      const buf = snapBufRef.current;
      if (canvas && staticCanvas && buf.curr) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const targetW = Math.max(1, Math.floor(canvas.clientWidth * dpr));
        const targetH = Math.max(1, Math.floor(canvas.clientHeight * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const alpha = (nowMs - buf.currAt) / SNAP_INTERVAL_MS;
          const renderSnap =
            !roomRef.current.isHost && buf.prev
              ? interpolateSnapshot(buf.prev, buf.curr, alpha)
              : buf.curr;

          const tr = renderHeistFrame(
            ctx,
            staticCanvas,
            renderSnap,
            vfxRef.current,
            roomRef.current.selfPlayerId,
            canvas.width,
            canvas.height,
            nowMs
          );
          transformRef.current = tr;
        }
      }

      // Throttled React HUD update (<= 12Hz)
      if (nowMs - lastHudMs >= HUD_INTERVAL_MS && snapBufRef.current.curr) {
        lastHudMs = nowMs;
        setHudSnap(snapBufRef.current.curr);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [buildCurrentInput, pushLocalSnapshot, sendPacket]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const cx = (e.clientX - rect.left) * dpr;
    const cy = (e.clientY - rect.top) * dpr;
    const tr = transformRef.current;
    inputRef.current.mouseWorldX = (cx - tr.offsetX) / Math.max(0.01, tr.scale);
    inputRef.current.mouseWorldY = (cy - tr.offsetY) / Math.max(0.01, tr.scale);
  }, []);

  const selfPlayer = hudSnap?.players.find((p) => p.id === room.selfPlayerId) ?? null;
  const promptText = hudSnap ? getContextPrompt(hudSnap, room.selfPlayerId) : '';
  const displayClock =
    hudSnap && hudSnap.timeLimitSec > 0
      ? formatClock(Math.max(0, hudSnap.timeLimitSec - hudSnap.timeSec))
      : formatClock(hudSnap?.timeSec ?? 0);

  return (
    <div className="hc-root">
      <canvas
        ref={canvasRef}
        className="hc-canvas"
        onMouseMove={handleMouseMove}
        onMouseDown={() => heistAudio.unlock()}
      />

      {/* TOP HUD */}
      {hudSnap && (
        <div className="hc-hud-top">
          <div className="hc-hud-group">
            <div
              className={`hc-pill ${
                hudSnap.alarm === 'loud'
                  ? 'hc-pill--crimson'
                  : hudSnap.alarm === 'suspicious'
                    ? 'hc-pill--amber'
                    : 'hc-pill--emerald'
              }`}
            >
              {hudSnap.alarm === 'loud' ? (
                <ShieldAlert size={14} />
              ) : hudSnap.alarm === 'suspicious' ? (
                <AlertTriangle size={14} />
              ) : (
                <EyeOff size={14} />
              )}
              <span>
                {hudSnap.alarm === 'loud'
                  ? 'LOUD ALARM'
                  : hudSnap.alarm === 'suspicious'
                    ? `SUSPICION ${hudSnap.alarmLevel}%`
                    : 'SILENT GHOST'}
              </span>
            </div>

            <div className="hc-pill hc-pill--amber">
              <DollarSign size={14} />
              <span>
                LOOT {hudSnap.lootSecured} / {hudSnap.lootGoal}
              </span>
            </div>

            <div className="hc-pill hc-pill--emerald">
              <span>{formatCash(hudSnap.cashTotal)}</span>
            </div>

            <div className="hc-pill">
              <Clock size={14} />
              <span>{displayClock}</span>
            </div>
          </div>

          <div className="hc-hud-group">
            <button
              className="hc-btn"
              onClick={() => setMuted(heistAudio.toggleMute())}
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button className="hc-btn" onClick={() => setShowHelp((v) => !v)} title="Controls">
              <HelpCircle size={14} />
              <span>Controls</span>
            </button>
            <button className="hc-btn" onClick={onExitToLobby}>
              <span>Lobby</span>
            </button>
            <button className="hc-btn" onClick={onLeaveRoom} title="Leave Room">
              <LogOut size={14} />
            </button>
          </div>
        </div>
      )}

      {/* OBJECTIVE / EVENT BANNER */}
      {hudSnap?.banner && <div className="hc-banner">{hudSnap.banner}</div>}

      {/* BOTTOM HUD */}
      {hudSnap && selfPlayer && (
        <div className="hc-hud-bottom">
          <div className="hc-self-panel">
            <div className="hc-hp-wrap">
              <div className="hc-hp-label">
                <span>{selfPlayer.downed ? 'DOWNED' : 'ARMOR / HP'}</span>
                <span>{selfPlayer.hp}%</span>
              </div>
              <div className="hc-hp-bar">
                <div
                  className={`hc-hp-fill ${selfPlayer.hp <= 35 ? 'hc-hp-fill--low' : ''}`}
                  style={{ width: `${Math.max(0, Math.min(100, selfPlayer.hp))}%` }}
                />
              </div>
            </div>

            {hudSnap.empEnabled && (
              <div
                className={`hc-pill ${
                  selfPlayer.empCharges > 0 ? 'hc-pill--cyan' : ''
                }`}
              >
                <Zap size={14} />
                <span>
                  {selfPlayer.empCharges > 0
                    ? `EMP [Q/SPACE] ×${selfPlayer.empCharges}`
                    : `EMP ${selfPlayer.empCd.toFixed(1)}s`}
                </span>
              </div>
            )}

            <div className={`hc-pill ${selfPlayer.sneaking ? 'hc-pill--cyan' : ''}`}>
              <span>{selfPlayer.sneaking ? 'SNEAKING' : 'SHIFT: SNEAK'}</span>
            </div>
          </div>

          {promptText && <div className="hc-prompt">{promptText}</div>}

          <div className="hc-crew-strip">
            {hudSnap.players.map((p) => (
              <div
                key={p.id}
                className={`hc-crew-chip ${p.downed ? 'hc-crew-chip--down' : ''}`}
              >
                <span className="hc-dot" style={{ background: p.downed ? '#FB7185' : p.color }} />
                {p.isBot && <Bot size={12} />}
                <span>{p.name}</span>
                {p.carrying >= 0 && <span style={{ color: '#FBBF24' }}>$</span>}
                <span style={{ color: '#94A3B8' }}>{p.downed ? 'DOWN' : `${p.hp}%`}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* HELP MODAL */}
      {showHelp && (
        <div className="hc-modal-backdrop" onClick={() => setShowHelp(false)}>
          <div className="hc-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Heist Crew — Tactical Briefing</h2>
            <p>
              Sneak past security cameras and patrolling guards, hack the west (CAM-SYS) and east
              (LSR-GRID) terminals to disable defenses for 20s, plant the Thermal Drill on the
              central vault, and haul gold bags back to the Getaway Van.
            </p>
            <div className="hc-keys-list">
              <div className="hc-key-item">
                <span className="hc-kbd">WASD</span>
                <span>Move crewmate</span>
              </div>
              <div className="hc-key-item">
                <span className="hc-kbd">SHIFT</span>
                <span>Quiet Sneak (slower detection)</span>
              </div>
              <div className="hc-key-item">
                <span className="hc-kbd">HOLD E</span>
                <span>Hack Terminal / Drill / Revive</span>
              </div>
              <div className="hc-key-item">
                <span className="hc-kbd">PRESS E</span>
                <span>Grab Gold Loot Bag</span>
              </div>
              <div className="hc-key-item">
                <span className="hc-kbd">G</span>
                <span>Throw / Pass Gold Bag</span>
              </div>
              <div className="hc-key-item">
                <span className="hc-kbd">Q / SPACE</span>
                <span>EMP Pulse (stuns guards & cams)</span>
              </div>
            </div>
            <div className="hc-modal-actions">
              <button className="hc-btn hc-btn--primary" onClick={() => setShowHelp(false)}>
                <X size={14} />
                <span>Got It</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / FAILED DEBRIEF OVERLAY */}
      {hudSnap && (hudSnap.phase === 'victory' || hudSnap.phase === 'failed') && (
        <div className="hc-modal-backdrop">
          <div className="hc-modal">
            <h2 style={{ color: hudSnap.phase === 'victory' ? '#34D399' : '#FB7185' }}>
              {hudSnap.phase === 'victory' ? 'HEIST COMPLETE — CLEAN GETAWAY!' : 'HEIST FAILED'}
            </h2>
            <p>
              {hudSnap.phase === 'victory'
                ? hudSnap.ghostIntact
                  ? 'Undetected Silent Ghost bonus (+$500K) awarded!'
                  : 'Crew fought through the alarm and made it to the getaway van!'
                : hudSnap.banner || 'Security locked down the bank before the crew could escape.'}
            </p>

            <div className="hc-stats-grid">
              <div className="hc-stat-box">
                <div className="hc-stat-val">{getHeistGrade(hudSnap)}</div>
                <div className="hc-stat-lbl">Rating</div>
              </div>
              <div className="hc-stat-box">
                <div className="hc-stat-val">{formatCash(hudSnap.cashTotal)}</div>
                <div className="hc-stat-lbl">Total Haul</div>
              </div>
              <div className="hc-stat-box">
                <div className="hc-stat-val">{formatClock(hudSnap.timeSec)}</div>
                <div className="hc-stat-lbl">Time</div>
              </div>
            </div>

            <table className="hc-table">
              <thead>
                <tr>
                  <th>Crewmate</th>
                  <th>Bags</th>
                  <th>Hacks</th>
                  <th>EMP Stuns</th>
                </tr>
              </thead>
              <tbody>
                {hudSnap.players.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span
                        className="hc-dot"
                        style={{
                          background: p.color,
                          display: 'inline-block',
                          marginRight: 7
                        }}
                      />
                      {p.name}
                    </td>
                    <td>{p.bagsDelivered}</td>
                    <td>{p.hacksDone}</td>
                    <td>{p.stunsDone}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="hc-modal-actions">
              {room.isHost && (
                <button className="hc-btn hc-btn--primary" onClick={handleRestart}>
                  <RotateCcw size={14} />
                  <span>Run Heist Again</span>
                </button>
              )}
              <button className="hc-btn" onClick={onExitToLobby}>
                <span>Return to Lobby</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
