import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Crosshair,
  Crown,
  Heart,
  HelpCircle,
  LogOut,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
  Swords,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { dungeonAudio } from './audio';
import { BOSS_LIST } from './bosses';
import { HERO_CLASSES, HERO_CLASS_ORDER } from './classes';
import { RELIC_DEFS } from './relics';
import {
  createVfxState,
  ingestFxEvents,
  renderDungeonFrame,
  stepVfx
} from './renderer';
import { DungeonSimulation } from './simulation';
import {
  ARENA_H,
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
  type DifficultyId,
  type GamePacket,
  type HeroClassId,
  type HeroInput,
  type HostSnapshotPacket,
  type ModeId,
  type RelicId,
  type SfxKey
} from './types';
import './dungeon.css';

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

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
  const prevHeroMap = new Map(prev.heroes.map((h) => [h.id, h]));
  const prevBossMap = new Map(prev.bosses.map((b) => [b.id, b]));
  const prevMinionMap = new Map(prev.minions.map((m) => [m.id, m]));
  const prevProjMap = new Map(prev.projs.map((p) => [p.id, p]));

  return {
    ...curr,
    heroes: curr.heroes.map((h) => {
      const ph = prevHeroMap.get(h.id);
      if (!ph || Math.hypot(h.x - ph.x, h.y - ph.y) > 220) return h;
      return {
        ...h,
        x: ph.x + (h.x - ph.x) * t,
        y: ph.y + (h.y - ph.y) * t
      };
    }),
    bosses: curr.bosses.map((b) => {
      const pb = prevBossMap.get(b.id);
      if (!pb || Math.hypot(b.x - pb.x, b.y - pb.y) > 260) return b;
      return {
        ...b,
        x: pb.x + (b.x - pb.x) * t,
        y: pb.y + (b.y - pb.y) * t
      };
    }),
    minions: curr.minions.map((m) => {
      const pm = prevMinionMap.get(m.id);
      if (!pm || Math.hypot(m.x - pm.x, m.y - pm.y) > 150) return m;
      return {
        ...m,
        x: pm.x + (m.x - pm.x) * t,
        y: pm.y + (m.y - pm.y) * t
      };
    }),
    projs: curr.projs.map((p) => {
      const pp = prevProjMap.get(p.id);
      if (!pp) return p;
      return {
        ...p,
        x: pp.x + (p.x - pp.x) * t,
        y: pp.y + (p.y - pp.y) * t
      };
    })
  };
}

function getClassIcon(cl: HeroClassId, size = 16) {
  if (cl === 'knight') return <Shield size={size} />;
  if (cl === 'mage') return <Sparkles size={size} />;
  if (cl === 'ranger') return <Crosshair size={size} />;
  return <Heart size={size} />;
}

export const DungeonBossStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  const simRef = useRef<DungeonSimulation | null>(null);
  const vfxRef = useRef(createVfxState());
  const snapBufRef = useRef<{ prev: HostSnapshotPacket | null; curr: HostSnapshotPacket | null; currAt: number }>({
    prev: null,
    curr: null,
    currAt: 0
  });
  const epochRef = useRef(1);
  const lastSeqRef = useRef(-1);
  const transformRef = useRef({ scale: 1, offsetX: 0, offsetY: 0 });
  const inputStateRef = useRef({
    keys: new Set<string>(),
    lmb: false,
    rmb: false,
    mouseWorldX: ARENA_W * 0.5,
    mouseWorldY: ARENA_H * 0.35,
    lastSentBits: -1,
    lastSentAt: 0
  });

  const [hudSnap, setHudSnap] = useState<HostSnapshotPacket | null>(null);
  const [muted, setMuted] = useState(() => dungeonAudio.isMuted());
  const [showHelp, setShowHelp] = useState(false);
  const [aiCount, setAiCount] = useState(0);

  const sendPacket = useCallback((pkt: GamePacket) => {
    try {
      window.lanforge?.lan?.sendGamePacket?.(pkt);
    } catch {
      // Safe fallback in isolated dev preview
    }
  }, []);

  const parseSimConfig = useCallback(() => {
    const r = roomRef.current;
    const rawDiff = String(r.settings?.difficulty ?? 'Normal');
    const diff: DifficultyId = rawDiff === 'Heroic' || rawDiff === 'Mythic' ? rawDiff : 'Normal';
    const rawMode = String(r.mode ?? '5-Boss Campaign');
    const mode: ModeId =
      rawMode === 'Endless Ascension' ||
      rawMode === 'Hardcore One-Life' ||
      rawMode === 'Solo Trial'
        ? rawMode
        : '5-Boss Campaign';
    const revives = Number(r.settings?.revives ?? 3);
    const friendlyFire = Boolean(r.settings?.friendlyFire ?? false);
    return {
      mode,
      difficulty: diff,
      revives: Number.isFinite(revives) ? revives : 3,
      friendlyFire,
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
          dungeonAudio.play(ev.k as SfxKey);
        }
      }
    }
  }, []);

  const buildCurrentInput = useCallback((): HeroInput => {
    const st = inputStateRef.current;
    const ks = st.keys;
    let bits = 0;
    if (ks.has('KeyW') || ks.has('ArrowUp')) bits |= IN_UP;
    if (ks.has('KeyS') || ks.has('ArrowDown')) bits |= IN_DOWN;
    if (ks.has('KeyA') || ks.has('ArrowLeft')) bits |= IN_LEFT;
    if (ks.has('KeyD') || ks.has('ArrowRight')) bits |= IN_RIGHT;
    if (st.lmb) bits |= IN_PRIMARY;
    if (st.rmb) bits |= IN_SECONDARY;
    if (ks.has('Space') || ks.has('ShiftLeft')) bits |= IN_DASH;
    if (ks.has('KeyQ')) bits |= IN_ULT;
    if (ks.has('KeyE')) bits |= IN_REVIVE;

    const selfHero = snapBufRef.current.curr?.heroes.find((h) => h.id === roomRef.current.selfPlayerId);
    const sx = selfHero?.x ?? ARENA_W * 0.5;
    const sy = selfHero?.y ?? ARENA_H * 0.7;
    const aimAngle = Math.round(Math.atan2(st.mouseWorldY - sy, st.mouseWorldX - sx) * 100) / 100;

    return {
      bits,
      aimAngle,
      aimX: Math.round(st.mouseWorldX),
      aimY: Math.round(st.mouseWorldY)
    };
  }, []);

  // Keep host roster synced when players join/leave mid-match
  useEffect(() => {
    if (room.isHost && simRef.current) {
      simRef.current.syncPlayersRoster(room.players);
      setAiCount(simRef.current.getExtraAiCount());
    }
  }, [room.isHost, room.players]);

  // Main LAN Packet subscription + Host Sim initialization
  useEffect(() => {
    const isHost = roomRef.current.isHost;
    if (isHost) {
      const sim = new DungeonSimulation(parseSimConfig());
      simRef.current = sim;
      setAiCount(sim.getExtraAiCount());
      const firstSnap = sim.buildSnapshot(true);
      pushLocalSnapshot(firstSnap);
      setHudSnap(firstSnap);
      sendPacket(firstSnap);
    }

    const unsub = window.lanforge?.lan?.onGamePacket?.(({ fromId, payload }) => {
      const pkt = payload as GamePacket | null;
      if (!pkt || typeof pkt !== 'object' || pkt.tag !== 'lf08') return;

      if (pkt.type === 'snap') {
        if (roomRef.current.isHost) return; // Host uses direct local snapshot
        pushLocalSnapshot(pkt);
        return;
      }

      if (!roomRef.current.isHost || !simRef.current) return;
      if (pkt.epoch !== simRef.current.epoch) return;

      if (pkt.type === 'in') {
        simRef.current.setHeroInput(fromId, {
          bits: pkt.bits,
          aimAngle: pkt.aimAngle,
          aimX: pkt.aimX,
          aimY: pkt.aimY
        });
      } else if (pkt.type === 'pick_class') {
        simRef.current.pickClass(fromId, pkt.classId, Boolean(pkt.lock));
      } else if (pkt.type === 'pick_relic') {
        simRef.current.pickRelic(fromId, pkt.relicId);
      }
    });

    return () => {
      unsub?.();
      simRef.current = null;
    };
  }, [parseSimConfig, pushLocalSnapshot, sendPacket]);

  // Keyboard & Mouse Input Listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      dungeonAudio.unlock();
      inputStateRef.current.keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      inputStateRef.current.keys.delete(e.code);
    };
    const onBlur = () => {
      inputStateRef.current.keys.clear();
      inputStateRef.current.lmb = false;
      inputStateRef.current.rmb = false;
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) inputStateRef.current.lmb = false;
      if (e.button === 2) inputStateRef.current.rmb = false;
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
  }, []);

  // Main 60Hz Sim + 25Hz Snapshot Broadcast + 60-144Hz Interpolated Canvas Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let simAccum = 0;
    let snapTimer = 0;
    let hudTimer = 0;
    const FIXED_DT = 1 / 60;

    const tick = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const curInput = buildCurrentInput();

      // Host authoritative simulation
      if (roomRef.current.isHost && simRef.current) {
        const sim = simRef.current;
        sim.setHeroInput(roomRef.current.selfPlayerId, curInput);
        simAccum += rawDt;
        while (simAccum >= FIXED_DT) {
          sim.step(FIXED_DT);
          simAccum -= FIXED_DT;
        }
        snapTimer += rawDt;
        if (snapTimer >= 0.04) {
          snapTimer = 0;
          const snap = sim.buildSnapshot(true);
          pushLocalSnapshot(snap);
          sendPacket(snap);
        }
      } else {
        // Client input push on change OR 45ms heartbeat
        const st = inputStateRef.current;
        if (curInput.bits !== st.lastSentBits || now - st.lastSentAt >= 45) {
          st.lastSentBits = curInput.bits;
          st.lastSentAt = now;
          sendPacket({
            tag: 'lf08',
            type: 'in',
            epoch: epochRef.current,
            bits: curInput.bits,
            aimAngle: curInput.aimAngle,
            aimX: curInput.aimX,
            aimY: curInput.aimY
          });
        }
      }

      // Render Canvas
      const cv = canvasRef.current;
      const buf = snapBufRef.current;
      if (cv && buf.curr) {
        const rect = cv.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) {
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const tw = Math.round(rect.width * dpr);
          const th = Math.round(rect.height * dpr);
          if (cv.width !== tw || cv.height !== th) {
            cv.width = tw;
            cv.height = th;
          }
          const ctx = cv.getContext('2d');
          if (ctx) {
            const vfx = vfxRef.current;
            if (vfx.hitstop <= 0) stepVfx(vfx, rawDt);
            else vfx.hitstop = Math.max(0, vfx.hitstop - rawDt);

            const interpAlpha = buf.prev ? Math.min(1, (now - buf.currAt) / 42) : 1;
            const renderSnap =
              !roomRef.current.isHost && buf.prev
                ? interpolateSnapshot(buf.prev, buf.curr, interpAlpha)
                : buf.curr;

            ctx.save();
            ctx.scale(dpr, dpr);
            transformRef.current = renderDungeonFrame({
              ctx,
              canvasW: rect.width,
              canvasH: rect.height,
              snap: renderSnap,
              selfId: roomRef.current.selfPlayerId,
              vfx,
              timeSec: now / 1000,
              mouseWorldX: inputStateRef.current.mouseWorldX,
              mouseWorldY: inputStateRef.current.mouseWorldY,
              showReticle: true
            });
            ctx.restore();
          }
        }
      }

      // Throttled React HUD sync (~14Hz or instant on phase change)
      hudTimer += rawDt;
      if (buf.curr && (hudTimer >= 0.07 || buf.curr.phase !== hudSnapPhaseRef.current)) {
        hudTimer = 0;
        hudSnapPhaseRef.current = buf.curr.phase;
        setHudSnap(buf.curr);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [buildCurrentInput, pushLocalSnapshot, sendPacket]);

  const hudSnapPhaseRef = useRef<string>('');

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cv = canvasRef.current;
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    const { scale, offsetX, offsetY } = transformRef.current;
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    inputStateRef.current.mouseWorldX = Math.max(0, Math.min(ARENA_W, (lx - offsetX) / (scale || 1)));
    inputStateRef.current.mouseWorldY = Math.max(0, Math.min(ARENA_H, (ly - offsetY) / (scale || 1)));
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dungeonAudio.unlock();
    handleMouseMove(e);
    if (e.button === 0) inputStateRef.current.lmb = true;
    if (e.button === 2) inputStateRef.current.rmb = true;
  };

  const handlePickClass = (classId: HeroClassId, lock = false) => {
    dungeonAudio.unlock();
    if (room.isHost && simRef.current) {
      simRef.current.pickClass(room.selfPlayerId, classId, lock);
      const s = simRef.current.buildSnapshot(true);
      pushLocalSnapshot(s);
      sendPacket(s);
      setHudSnap(s);
    } else {
      sendPacket({ tag: 'lf08', type: 'pick_class', epoch: epochRef.current, classId, lock });
    }
  };

  const handlePickRelic = (relicId: RelicId) => {
    dungeonAudio.unlock();
    if (room.isHost && simRef.current) {
      simRef.current.pickRelic(room.selfPlayerId, relicId);
      const s = simRef.current.buildSnapshot(true);
      pushLocalSnapshot(s);
      sendPacket(s);
      setHudSnap(s);
    } else {
      sendPacket({ tag: 'lf08', type: 'pick_relic', epoch: epochRef.current, relicId });
    }
  };

  const handleStartNow = () => {
    if (!room.isHost || !simRef.current) return;
    dungeonAudio.unlock();
    simRef.current.startNow();
    const s = simRef.current.buildSnapshot(true);
    pushLocalSnapshot(s);
    sendPacket(s);
    setHudSnap(s);
  };

  const handleSetAiCount = (next: number) => {
    if (!room.isHost || !simRef.current) return;
    simRef.current.setExtraAiCount(next);
    setAiCount(simRef.current.getExtraAiCount());
    const s = simRef.current.buildSnapshot(true);
    pushLocalSnapshot(s);
    sendPacket(s);
    setHudSnap(s);
  };

  const handleRematch = () => {
    if (!room.isHost || !simRef.current) return;
    dungeonAudio.unlock();
    simRef.current.init(parseSimConfig(), true);
    setAiCount(simRef.current.getExtraAiCount());
    const s = simRef.current.buildSnapshot(true);
    pushLocalSnapshot(s);
    sendPacket(s);
    setHudSnap(s);
  };

  const toggleMute = () => {
    const next = !muted;
    dungeonAudio.setMuted(next);
    setMuted(next);
  };

  const snap = hudSnap;
  const selfHero = snap?.heroes.find((h) => h.id === room.selfPlayerId);
  const selfClass = selfHero ? HERO_CLASSES[selfHero.cl] : HERO_CLASSES.knight;
  const bossDef = snap ? BOSS_LIST[snap.bossIdx] ?? BOSS_LIST[0] : BOSS_LIST[0];

  const totalBossHp = snap ? snap.bosses.reduce((s, b) => s + b.hp, 0) : 0;
  const totalBossMaxHp = snap ? Math.max(1, snap.bosses.reduce((s, b) => s + b.mhp, 0)) : 1;

  const mvpData = useMemo(() => {
    if (!snap) return null;
    const byDmg = [...snap.heroes].sort((a, b) => b.dmg - a.dmg)[0];
    const byHeal = [...snap.heroes].sort((a, b) => b.hel - a.hel)[0];
    const byRev = [...snap.heroes].sort((a, b) => b.rvs - a.rvs)[0];
    return { byDmg, byHeal, byRev };
  }, [snap]);

  const maxExtraAi = useMemo(() => {
    if (!snap) return 9;
    const nonSimBots = snap.heroes.filter((h) => !h.id.startsWith('simbot-')).length;
    return Math.max(0, 10 - nonSimBots);
  }, [snap]);

  return (
    <div className="lf08-root">
      <canvas
        ref={canvasRef}
        className="lf08-canvas"
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* TOP HUD */}
      {snap && (
        <div className="lf08-hud-top">
          {/* Left Raid Telemetry */}
          <div className="lf08-chip-cluster">
            <span className="lf08-pill lf08-tabular">
              <Swords size={12} color="#FB7185" />
              {formatTime(snap.timer)}
            </span>
            <span className={`lf08-pill lf08-tabular ${snap.revivesLeft > 0 ? 'is-warm' : 'is-danger'}`}>
              <Heart size={12} />
              {snap.mode === 'Hardcore One-Life' ? '1-LIFE' : `${snap.revivesLeft}/${snap.maxRevives}`}
            </span>
            <span className="lf08-pill">{snap.diff.toUpperCase()}</span>
            {snap.ascension > 0 && (
              <span className="lf08-pill is-warm lf08-tabular">ASC +{snap.ascension}</span>
            )}
          </div>

          {/* Center Colossal Boss Bar */}
          {snap.phase === 'fighting' ? (
            <div className="lf08-boss-bar">
              <div className="lf08-boss-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span className="lf08-boss-name">{snap.bossName}</span>
                  <span className="lf08-boss-meta">
                    CH. {ROMAN[snap.bossIdx] ?? snap.bossIdx + 1}/V
                  </span>
                </div>
                <span className="lf08-boss-meta lf08-tabular">
                  {totalBossHp.toLocaleString()} / {totalBossMaxHp.toLocaleString()}
                </span>
              </div>

              {snap.bosses.length === 2 ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {snap.bosses.map((b) => (
                    <div key={b.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.62rem', fontFamily: 'var(--font-mono)', color: b.ac, marginBottom: 2 }}>
                        <span>{b.nm.toUpperCase()}{b.en ? ' • ENRAGED' : ''}</span>
                        <span className="lf08-tabular">{Math.ceil((b.hp / Math.max(1, b.mhp)) * 100)}%</span>
                      </div>
                      <div className="lf08-hp-track" style={{ height: 9 }}>
                        <div
                          className="lf08-hp-fill"
                          style={{
                            width: `${Math.max(0, (b.hp / Math.max(1, b.mhp)) * 100)}%`,
                            background: `linear-gradient(90deg, ${b.cl}, ${b.ac})`
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="lf08-hp-track">
                  <div
                    className="lf08-hp-fill"
                    style={{
                      width: `${Math.max(0, (totalBossHp / totalBossMaxHp) * 100)}%`,
                      background: snap.bosses[0]?.en
                        ? 'linear-gradient(90deg, #E11D48, #FDE047)'
                        : `linear-gradient(90deg, ${bossDef.color}, ${bossDef.accent})`
                    }}
                  />
                  {bossDef.phaseThresholds.map((pt) => (
                    <span
                      key={pt}
                      className="lf08-phase-pip"
                      style={{ left: `${pt * 100}%` }}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div />
          )}

          {/* Right Controls */}
          <div className="lf08-chip-cluster" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="lf08-icon-btn" onClick={toggleMute} title={muted ? 'Unmute SFX' : 'Mute SFX'}>
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button type="button" className="lf08-icon-btn" onClick={() => setShowHelp((v) => !v)} title="Controls">
              <HelpCircle size={14} />
            </button>
            {room.isHost && (
              <button type="button" className="lf08-icon-btn" onClick={handleRematch} title="Restart Raid">
                <RotateCcw size={13} />
                Rematch
              </button>
            )}
            {room.isHost && (
              <button type="button" className="lf08-icon-btn" onClick={onExitToLobby} title="Back to Lobby">
                <Square size={12} />
                Lobby
              </button>
            )}
            <button type="button" className="lf08-icon-btn is-danger" onClick={onLeaveRoom} title="Leave Room">
              <LogOut size={13} />
              Leave
            </button>
          </div>
        </div>
      )}

      {/* Compact Party Raid Frames (1-10 players!) */}
      {snap && snap.phase === 'fighting' && (
        <div className="lf08-party">
          {snap.heroes.map((h) => {
            const cls = HERO_CLASSES[h.cl];
            return (
              <div
                key={h.id}
                className={`lf08-member ${h.id === room.selfPlayerId ? 'is-self' : ''} ${h.st === 1 ? 'is-down' : h.st === 2 ? 'is-dead' : ''}`}
              >
                <div className="lf08-member-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: cls.color, flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.nm}
                    </span>
                  </span>
                  <span className="lf08-tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: h.st === 1 ? '#FDA4AF' : '#CBD5E1' }}>
                    {h.st === 1 ? 'DOWN' : h.st === 2 ? 'DEAD' : h.bt === 1 ? 'AI' : `${Math.ceil((h.hp / Math.max(1, h.mhp)) * 100)}%`}
                  </span>
                </div>
                <div className="lf08-member-bar">
                  <div
                    className="lf08-member-fill"
                    style={{
                      width: `${h.st === 0 ? Math.max(0, (h.hp / Math.max(1, h.mhp)) * 100) : h.st === 1 ? h.rv * 100 : 0}%`,
                      background: h.st === 1 ? '#4ADE80' : h.sh > 0 ? '#FDE047' : cls.color
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom Self Action Dock */}
      {snap && selfHero && snap.phase === 'fighting' && (
        <div className="lf08-dock">
          {selfHero.rl.length > 0 && (
            <div className="lf08-relic-strip">
              {selfHero.rl.map(([id, cnt]) => {
                const def = RELIC_DEFS[id];
                return (
                  <span key={id} className="lf08-relic-chip" style={{ color: def.color }} title={def.desc}>
                    {def.shortTag} ×{cnt}
                  </span>
                );
              })}
            </div>
          )}

          <div className="lf08-bar-shell">
            <div className="lf08-self-hp">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.74rem', fontWeight: 800, color: selfClass.color }}>
                  {getClassIcon(selfHero.cl, 13)}
                  {selfClass.name}
                </span>
                <span className="lf08-tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 700, color: '#F8FAFC' }}>
                  {selfHero.hp}/{selfHero.mhp}{selfHero.sh > 0 ? ` +${selfHero.sh}` : ''}
                </span>
              </div>
              <div className="lf08-hp-track" style={{ height: 9 }}>
                <div
                  className="lf08-hp-fill"
                  style={{
                    width: `${Math.max(0, (selfHero.hp / Math.max(1, selfHero.mhp)) * 100)}%`,
                    background: selfHero.st === 1 ? '#FB7185' : `linear-gradient(90deg, ${selfClass.color}, #4ADE80)`
                  }}
                />
              </div>
              {selfHero.cl === 'knight' && (
                <div style={{ height: 4, borderRadius: 999, background: 'rgba(255,255,255,0.12)', marginTop: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${selfHero.en}%`, height: '100%', background: '#FDE047' }} />
                </div>
              )}
            </div>

            <div className={`lf08-skill ${selfHero.pcd <= 0 ? 'is-ready' : ''}`} style={{ ['--skill-col' as string]: selfClass.color }}>
              <span className="lf08-skill-key">LMB</span>
              <span className="lf08-skill-val">{selfHero.pcd > 0.05 ? selfHero.pcd.toFixed(1) : 'ATK'}</span>
            </div>

            <div className={`lf08-skill ${selfHero.cl === 'knight' ? (selfHero.en > 10 ? 'is-ready' : '') : selfHero.scd <= 0 ? 'is-ready' : ''}`} style={{ ['--skill-col' as string]: selfClass.accent }}>
              <span className="lf08-skill-key">RMB</span>
              <span className="lf08-skill-val">
                {selfHero.cl === 'knight' ? (selfHero.bl ? 'HOLD' : `${selfHero.en}%`) : selfHero.scd > 0.05 ? selfHero.scd.toFixed(1) : 'OK'}
              </span>
              {selfHero.cl !== 'knight' && selfHero.scd > 0 && (
                <div className="lf08-skill-cd" style={{ height: `${Math.min(100, (selfHero.scd / Math.max(0.1, selfHero.smcd)) * 100)}%` }} />
              )}
            </div>

            <div className={`lf08-skill ${selfHero.dc > 0 ? 'is-ready' : ''}`} style={{ ['--skill-col' as string]: '#38BDF8' }}>
              <span className="lf08-skill-key">SPACE</span>
              <span className="lf08-skill-val lf08-tabular">
                {selfHero.dc}/{selfHero.dmc}
              </span>
              {selfHero.dc < selfHero.dmc && (
                <div className="lf08-skill-cd" style={{ height: `${Math.min(100, (selfHero.dcd / Math.max(0.1, selfHero.dmcd)) * 100)}%` }} />
              )}
            </div>

            <div className={`lf08-skill ${selfHero.ul >= 100 ? 'is-ready' : ''}`} style={{ ['--skill-col' as string]: '#FDE047', width: 62 }}>
              <span className="lf08-skill-key" style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                <Zap size={10} /> Q
              </span>
              <span className="lf08-skill-val lf08-tabular" style={{ color: selfHero.ul >= 100 ? '#FDE047' : '#CBD5E1' }}>
                {selfHero.ul >= 100 ? 'READY' : `${selfHero.ul}%`}
              </span>
              {selfHero.ul < 100 && (
                <div className="lf08-skill-cd" style={{ height: `${100 - selfHero.ul}%` }} />
              )}
            </div>

            <div className="lf08-skill" style={{ width: 46 }}>
              <span className="lf08-skill-key">E</span>
              <span className="lf08-skill-val" style={{ fontSize: '0.6rem', color: '#86EFAC' }}>REV</span>
            </div>
          </div>
        </div>
      )}

      {/* Controls Quick Popover */}
      {showHelp && (
        <div
          style={{
            position: 'absolute',
            top: 56,
            right: 14,
            width: 265,
            background: 'rgba(16, 7, 16, 0.96)',
            border: '1px solid rgba(251, 113, 133, 0.4)',
            borderRadius: 12,
            padding: 14,
            zIndex: 35,
            fontSize: '0.78rem',
            lineHeight: 1.55,
            color: '#E2E8F0',
            boxShadow: '0 16px 40px rgba(0,0,0,0.65)'
          }}
        >
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', fontWeight: 800, color: '#FB7185', marginBottom: 6, letterSpacing: '0.1em' }}>
            RAID CONTROLS
          </div>
          <div><strong>WASD / Arrows:</strong> Move Hero</div>
          <div><strong>Mouse + LMB:</strong> Aim &amp; Primary Attack</div>
          <div><strong>Right Click:</strong> Secondary Skill / Shield</div>
          <div><strong>Space:</strong> Dash / Blink / Roll (i-frames)</div>
          <div><strong>Q:</strong> Ultimate Ability (at 100%)</div>
          <div><strong>Hold E:</strong> Revive Downed Teammate</div>
          <div style={{ marginTop: 6, fontSize: '0.72rem', color: '#94A3B8' }}>
            Stay clear of red/amber ground telegraphs. Stand inside emerald Safe Runes &amp; Eclipse Rings!
          </div>
        </div>
      )}

      {/* PHASE OVERLAY 1: CLASS SELECT */}
      {snap && snap.phase === 'class_select' && (
        <div className="lf08-overlay">
          <div className="lf08-modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <div className="lf08-kicker">
                  {snap.mode.toUpperCase()} • {snap.diff.toUpperCase()} • {snap.heroes.length}/10 HEROES
                </div>
                <h2 className="lf08-title">Choose Your Raid Class</h2>
              </div>
              <div className="lf08-pill is-warm lf08-tabular" style={{ fontSize: '0.9rem', padding: '7px 14px' }}>
                LAUNCH IN {Math.ceil(snap.phaseTimer)}s
              </div>
            </div>

            <div className="lf08-class-grid">
              {HERO_CLASS_ORDER.map((cid) => {
                const def = HERO_CLASSES[cid];
                const pickedBySelf = selfHero?.cl === cid;
                const playersOnClass = snap.heroes.filter((h) => h.cl === cid);
                return (
                  <button
                    key={cid}
                    type="button"
                    className={`lf08-class-card ${pickedBySelf ? 'is-picked' : ''}`}
                    style={{ ['--cls-col' as string]: def.color }}
                    onClick={() => handlePickClass(cid, false)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 900, fontSize: '1.05rem', color: def.color }}>
                        {getClassIcon(cid, 18)}
                        {def.name}
                      </span>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: '#CBD5E1' }}>
                        {def.role.toUpperCase()}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#CBD5E1', lineHeight: 1.4 }}>{def.summary}</div>
                    <div style={{ fontSize: '0.7rem', color: '#94A3B8', display: 'flex', flexDirection: 'column', gap: 3, borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 7 }}>
                      <div><strong style={{ color: '#F1F5F9' }}>LMB:</strong> {def.primaryName}</div>
                      <div><strong style={{ color: '#F1F5F9' }}>RMB:</strong> {def.secondaryName}</div>
                      <div><strong style={{ color: '#F1F5F9' }}>SPC:</strong> {def.dashName}</div>
                      <div><strong style={{ color: def.color }}>Q ULT:</strong> {def.ultName}</div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: 6 }}>
                      <span className="lf08-tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', color: '#94A3B8' }}>
                        HP {def.maxHp}
                      </span>
                      {playersOnClass.length > 0 && (
                        <span className="lf08-tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: def.accent }}>
                          {playersOnClass.length} picked
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', paddingTop: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {room.isHost && maxExtraAi > 0 && (
                  <div className="lf08-pill" style={{ gap: 8 }}>
                    <Bot size={13} color="#38BDF8" />
                    <span>AI Allies:</span>
                    <button
                      type="button"
                      className="lf08-icon-btn"
                      style={{ height: 22, padding: '0 7px' }}
                      onClick={() => handleSetAiCount(Math.max(0, aiCount - 1))}
                    >
                      −
                    </button>
                    <strong className="lf08-tabular">{aiCount}</strong>
                    <button
                      type="button"
                      className="lf08-icon-btn"
                      style={{ height: 22, padding: '0 7px' }}
                      onClick={() => handleSetAiCount(Math.min(maxExtraAi, aiCount + 1))}
                    >
                      +
                    </button>
                  </div>
                )}
                <span style={{ fontSize: '0.74rem', color: '#94A3B8' }}>
                  Next: <strong style={{ color: '#FDE68A' }}>Chamber I — Obsidian Golem</strong>
                  {snap.ff === 1 ? ' • Friendly Fire ON' : ''}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                {selfHero && (
                  <button
                    type="button"
                    className="lf08-btn lf08-btn-ghost"
                    onClick={() => handlePickClass(selfHero.cl, true)}
                  >
                    {selfHero.lc ? 'Locked Ready ✓' : 'Lock In Class'}
                  </button>
                )}
                {room.isHost && (
                  <button type="button" className="lf08-btn lf08-btn-primary" onClick={handleStartNow}>
                    <Swords size={15} />
                    Start Raid Now
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PHASE OVERLAY 2: INTERMISSION RELIC DRAFT */}
      {snap && snap.phase === 'relic_draft' && selfHero && (
        <div className="lf08-overlay">
          <div className="lf08-modal" style={{ width: 'min(790px, 100%)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div className="lf08-kicker">CHAMBER CLEARED • SYNERGY DRAFT</div>
                <h2 className="lf08-title">
                  {selfHero.dp ? 'Waiting for Squad...' : 'Pick 1 Stackable Relic'}
                </h2>
              </div>
              <div className="lf08-pill is-warm lf08-tabular" style={{ fontSize: '0.9rem', padding: '7px 14px' }}>
                NEXT BOSS IN {Math.ceil(snap.phaseTimer)}s
              </div>
            </div>

            <div className="lf08-relic-grid">
              {selfHero.do.map((rid) => {
                const def = RELIC_DEFS[rid];
                const stacks = selfHero.rl.find(([id]) => id === rid)?.[1] ?? 0;
                return (
                  <button
                    key={rid}
                    type="button"
                    disabled={selfHero.dp === 1}
                    className="lf08-relic-card"
                    style={{ ['--rel-col' as string]: def.color }}
                    onClick={() => handlePickRelic(rid)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', fontWeight: 800, color: def.color, letterSpacing: '0.1em' }}>
                        {def.rarity.toUpperCase()}
                      </span>
                      {stacks > 0 && (
                        <span className="lf08-pill lf08-tabular" style={{ fontSize: '0.62rem', padding: '2px 7px' }}>
                          OWN ×{stacks}
                        </span>
                      )}
                    </div>
                    <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.18rem', fontWeight: 900, color: '#FFFFFF' }}>
                      {def.name}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#CBD5E1', lineHeight: 1.48 }}>{def.desc}</div>
                  </button>
                );
              })}
            </div>

            <div style={{ fontSize: '0.78rem', color: '#94A3B8', textAlign: 'center' }}>
              Next Chamber:{' '}
              <strong style={{ color: '#FDE68A' }}>
                {BOSS_LIST[(snap.bossIdx + 1) % BOSS_LIST.length].name}
              </strong>{' '}
              — {BOSS_LIST[(snap.bossIdx + 1) % BOSS_LIST.length].title}
            </div>
          </div>
        </div>
      )}

      {/* PHASE OVERLAY 3: VICTORY / DEFEAT MVP SUMMARY */}
      {snap && (snap.phase === 'victory' || snap.phase === 'defeat') && mvpData && (
        <div className="lf08-overlay">
          <div className="lf08-modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div className="lf08-kicker" style={{ color: snap.phase === 'victory' ? '#4ADE80' : '#FB7185' }}>
                  {snap.phase === 'victory' ? 'SANCTUARY CONQUERED' : 'RAID WIPED'} • {snap.mode.toUpperCase()}
                </div>
                <h2 className="lf08-title">
                  {snap.phase === 'victory' ? 'Victory Over the Eclipse' : `Fell at ${snap.bossName}`}
                </h2>
              </div>
              <div className="lf08-chip-cluster">
                <span className="lf08-pill lf08-tabular">{formatTime(snap.timer)}</span>
                <span className="lf08-pill">{snap.diff.toUpperCase()}</span>
                <span className="lf08-pill is-warm">CH. {ROMAN[snap.bossIdx] ?? snap.bossIdx + 1}/V</span>
              </div>
            </div>

            <div className="lf08-mvp-grid">
              <div className="lf08-mvp-card">
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: '#FBBF24', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Crown size={12} /> TOP DAMAGE
                </div>
                <div style={{ fontWeight: 900, fontSize: '1rem', marginTop: 4 }}>{mvpData.byDmg?.nm ?? '-'}</div>
                <div className="lf08-tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: '#FDE68A' }}>
                  {(mvpData.byDmg?.dmg ?? 0).toLocaleString()} DMG
                </div>
              </div>
              <div className="lf08-mvp-card">
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: '#4ADE80', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Heart size={12} /> TOP HEALING
                </div>
                <div style={{ fontWeight: 900, fontSize: '1rem', marginTop: 4 }}>{mvpData.byHeal?.nm ?? '-'}</div>
                <div className="lf08-tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: '#86EFAC' }}>
                  {(mvpData.byHeal?.hel ?? 0).toLocaleString()} HEAL
                </div>
              </div>
              <div className="lf08-mvp-card">
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: '#38BDF8', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Sparkles size={12} /> TOP REVIVES
                </div>
                <div style={{ fontWeight: 900, fontSize: '1rem', marginTop: 4 }}>{mvpData.byRev?.nm ?? '-'}</div>
                <div className="lf08-tabular" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: '#7DD3FC' }}>
                  {mvpData.byRev?.rvs ?? 0} REVIVES
                </div>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="lf08-score-table">
                <thead>
                  <tr>
                    <th>Hero</th>
                    <th>Class</th>
                    <th>Damage</th>
                    <th>Healing</th>
                    <th>Revives</th>
                    <th>Falls</th>
                    <th>Relics</th>
                  </tr>
                </thead>
                <tbody>
                  {[...snap.heroes].sort((a, b) => b.dmg - a.dmg).map((h) => (
                    <tr key={h.id}>
                      <td style={{ fontWeight: 700 }}>
                        {h.nm} {h.bt === 1 ? <span style={{ fontSize: '0.64rem', color: '#94A3B8' }}>AI</span> : ''}
                      </td>
                      <td style={{ color: HERO_CLASSES[h.cl].color, fontWeight: 700 }}>{HERO_CLASSES[h.cl].name}</td>
                      <td className="lf08-tabular">{h.dmg.toLocaleString()}</td>
                      <td className="lf08-tabular">{h.hel.toLocaleString()}</td>
                      <td className="lf08-tabular">{h.rvs}</td>
                      <td className="lf08-tabular">{h.dth}</td>
                      <td className="lf08-tabular">{h.rl.reduce((s, [, n]) => s + n, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              {room.isHost && (
                <button type="button" className="lf08-btn lf08-btn-ghost" onClick={onExitToLobby}>
                  Back to Lobby
                </button>
              )}
              {room.isHost && (
                <button type="button" className="lf08-btn lf08-btn-primary" onClick={handleRematch}>
                  <RotateCcw size={15} />
                  Rematch Raid
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
