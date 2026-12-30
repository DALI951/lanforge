import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crown,
  HelpCircle,
  Layers,
  LogOut,
  RotateCcw,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { skyFallAudio } from './audio';
import { TILES_PER_LAYER } from './hexGrid';
import {
  createVfxState,
  ingestFxEvents,
  renderSkyFallFrame,
  stepVfx
} from './renderer';
import { SkyFallSimulation } from './simulation';
import {
  DIVE_COOLDOWN,
  IN_DIVE,
  IN_DOWN,
  IN_JUMP,
  IN_LEFT,
  IN_RIGHT,
  IN_UP,
  LAYER_COUNT,
  LAYER_PALETTES,
  type HudState,
  type SkyFallPacket,
  type SkyFallSnapshot
} from './types';
import './skyFall.css';

const SNAP_INTERVAL_MS = 40; // 25Hz compact snapshots
const HUD_INTERVAL_MS = 90; // <= 12Hz React HUD updates
const TOTAL_TILES = LAYER_COUNT * TILES_PER_LAYER;

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function interpolateSnapshot(
  prev: SkyFallSnapshot,
  curr: SkyFallSnapshot,
  alpha: number
): SkyFallSnapshot {
  const t = Math.max(0, Math.min(1, alpha));
  const prevMap = new Map(prev.players.map((p) => [p.id, p]));

  return {
    ...curr,
    players: curr.players.map((p) => {
      const pp = prevMap.get(p.id);
      if (!pp || pp.layer !== p.layer || Math.hypot(p.x - pp.x, p.y - pp.y) > 160) {
        return p;
      }
      return {
        ...p,
        x: pp.x + (p.x - pp.x) * t,
        y: pp.y + (p.y - pp.y) * t,
        z: pp.z + (p.z - pp.z) * t,
        facing: lerpAngle(pp.facing, p.facing, t)
      };
    }),
    lasers: curr.lasers.map((l, idx) => {
      const pl = prev.lasers[idx];
      if (!pl || !pl.active || !l.active) return l;
      return {
        ...l,
        angle: lerpAngle(pl.angle, l.angle, t)
      };
    })
  };
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const SkyFallStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  const simRef = useRef<SkyFallSimulation | null>(null);
  const vfxRef = useRef(createVfxState());
  const tileCharsRef = useRef<string[]>(new Array(TOTAL_TILES).fill('0'));
  const tileStringRef = useRef<string>('0'.repeat(TOTAL_TILES));
  const snapBufRef = useRef<{
    prev: SkyFallSnapshot | null;
    curr: SkyFallSnapshot | null;
    currAt: number;
  }>({ prev: null, curr: null, currAt: 0 });

  const epochRef = useRef(1);
  const lastSeqRef = useRef(-1);
  const keysRef = useRef<Set<string>>(new Set());
  const rmbDiveRef = useRef(false);
  const lastSentMaskRef = useRef(-1);
  const spectateIdRef = useRef<string | null>(null);

  const [muted, setMuted] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [hud, setHud] = useState<HudState>({
    phase: 'countdown',
    round: 1,
    roundsToWin: Number(room.settings?.roundsToWin ?? 3),
    timer: 3,
    mode:
      room.mode === 'Laser Sweeper' || room.mode === 'Crown Gauntlet'
        ? room.mode
        : 'Hex-A-Gone 3-Layer',
    aliveCount: room.players.length,
    totalCount: room.players.length,
    selfAlive: true,
    selfLayer: 2,
    selfDiveReadyPct: 100,
    selfCrowns: 0,
    spectatingName: null,
    roundWinnerName: null,
    matchWinnerName: null,
    players: []
  });

  const applyTileSync = useCallback((snap: SkyFallSnapshot) => {
    if (snap.tileFull && snap.tileFull.length === TOTAL_TILES) {
      const arr = tileCharsRef.current;
      for (let i = 0; i < TOTAL_TILES; i++) {
        arr[i] = snap.tileFull[i];
      }
      tileStringRef.current = snap.tileFull;
    } else if (snap.tileDiff && snap.tileDiff.length > 0) {
      const arr = tileCharsRef.current;
      for (let i = 0; i < snap.tileDiff.length; i++) {
        const [idx, ch] = snap.tileDiff[i];
        if (idx >= 0 && idx < TOTAL_TILES) {
          arr[idx] = ch;
        }
      }
      tileStringRef.current = arr.join('');
    }
  }, []);

  const ingestSnapshot = useCallback(
    (snap: SkyFallSnapshot, nowMs: number) => {
      if (snap.epoch < epochRef.current) return;
      if (snap.epoch > epochRef.current) {
        epochRef.current = snap.epoch;
        lastSeqRef.current = -1;
        snapBufRef.current = { prev: null, curr: null, currAt: nowMs };
        vfxRef.current = createVfxState();
      }
      if (snap.seq <= lastSeqRef.current) return;
      lastSeqRef.current = snap.seq;

      applyTileSync(snap);
      if (snap.fx.length > 0) {
        ingestFxEvents(vfxRef.current, snap.fx);
      }
      for (let i = 0; i < snap.sfx.length; i++) {
        skyFallAudio.play(snap.sfx[i]);
      }

      snapBufRef.current = {
        prev: snapBufRef.current.curr,
        curr: snap,
        currAt: nowMs
      };
    },
    [applyTileSync]
  );

  const computeLocalMask = useCallback((): number => {
    const keys = keysRef.current;
    let mask = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) mask |= IN_UP;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mask |= IN_DOWN;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mask |= IN_LEFT;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mask |= IN_RIGHT;
    if (keys.has('Space')) mask |= IN_JUMP;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight') || rmbDiveRef.current) {
      mask |= IN_DIVE;
    }
    return mask;
  }, []);

  const cycleSpectate = useCallback((dir: 1 | -1) => {
    const snap = snapBufRef.current.curr;
    if (!snap) return;
    const alive = snap.players.filter((p) => p.alive);
    if (alive.length === 0) return;
    const curIdx = alive.findIndex((p) => p.id === spectateIdRef.current);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + dir + alive.length) % alive.length;
    spectateIdRef.current = alive[nextIdx].id;
  }, []);

  const handleRematch = useCallback(() => {
    const currentRoom = roomRef.current;
    if (!currentRoom.isHost || !simRef.current) return;
    simRef.current.rematch();
    epochRef.current = simRef.current.epoch;
    lastSeqRef.current = -1;
    vfxRef.current = createVfxState();
    const initialSnap = simRef.current.buildSnapshot();
    ingestSnapshot(initialSnap, performance.now());
    window.lanforge?.lan
      ?.sendGamePacket({
        type: 'sf:rematch',
        epoch: simRef.current.epoch
      })
      .catch(() => {});
    window.lanforge?.lan?.sendGamePacket(initialSnap).catch(() => {});
  }, [ingestSnapshot]);

  const handleToggleMute = useCallback(() => {
    const next = skyFallAudio.toggleMute();
    setMuted(next);
  }, []);

  // Keyboard + window.blur safety listeners
  useEffect(() => {
    const clearInputs = () => {
      keysRef.current.clear();
      rmbDiveRef.current = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      skyFallAudio.unlock();
      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
      keysRef.current.add(e.code);

      if (e.code === 'KeyQ') cycleSpectate(-1);
      if (e.code === 'KeyE') cycleSpectate(1);
      if (e.code === 'KeyM') {
        setMuted(skyFallAudio.toggleMute());
      }
      if (e.code === 'Escape') {
        setShowHelp(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onVisibility = () => {
      if (document.hidden) clearInputs();
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cycleSpectate]);

  // Network packet listener
  useEffect(() => {
    if (!window.lanforge?.lan?.onGamePacket) return;
    const unsub = window.lanforge.lan.onGamePacket(({ fromId, payload }) => {
      const pkt = payload as SkyFallPacket | null;
      if (!pkt || typeof pkt !== 'object' || typeof pkt.type !== 'string') return;

      const currentRoom = roomRef.current;
      if (pkt.type === 'sf:input') {
        if (currentRoom.isHost && simRef.current && pkt.epoch === simRef.current.epoch) {
          simRef.current.setInput(fromId, pkt.mask);
        }
      } else if (pkt.type === 'sf:snap') {
        if (!currentRoom.isHost) {
          ingestSnapshot(pkt, performance.now());
        }
      } else if (pkt.type === 'sf:rematch') {
        if (!currentRoom.isHost && pkt.epoch > epochRef.current) {
          epochRef.current = pkt.epoch;
          lastSeqRef.current = -1;
          vfxRef.current = createVfxState();
        }
      }
    });
    return unsub;
  }, [ingestSnapshot]);

  // Main 60Hz simulation + render loop
  useEffect(() => {
    const initialRoom = roomRef.current;
    if (initialRoom.isHost) {
      const sim = new SkyFallSimulation(initialRoom);
      simRef.current = sim;
      epochRef.current = sim.epoch;
      lastSeqRef.current = -1;
      const firstSnap = sim.buildSnapshot();
      ingestSnapshot(firstSnap, performance.now());
      window.lanforge?.lan?.sendGamePacket(firstSnap).catch(() => {});
    } else {
      simRef.current = null;
    }

    let rafId = 0;
    let lastFrameMs = performance.now();
    let accum = 0;
    let lastSnapSentMs = performance.now();
    let lastInputSentMs = performance.now();
    let lastHudMs = 0;
    const FIXED_DT = 1 / 60;

    const frame = (nowMs: number) => {
      rafId = requestAnimationFrame(frame);
      const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      const currentRoom = roomRef.current;
      const mask = computeLocalMask();

      if (currentRoom.isHost && simRef.current) {
        const sim = simRef.current;
        sim.setInput(currentRoom.selfPlayerId, mask);

        accum += rawDt;
        let steps = 0;
        while (accum >= FIXED_DT && steps < 4) {
          sim.step(FIXED_DT);
          accum -= FIXED_DT;
          steps++;
        }

        if (nowMs - lastSnapSentMs >= SNAP_INTERVAL_MS) {
          lastSnapSentMs = nowMs;
          const snap = sim.buildSnapshot();
          ingestSnapshot(snap, nowMs);
          if (currentRoom.players.some((p) => !p.isBot && p.id !== currentRoom.selfPlayerId)) {
            window.lanforge?.lan?.sendGamePacket(snap).catch(() => {});
          }
        }
      } else {
        // Client: send input on change or 25Hz heartbeat
        if (mask !== lastSentMaskRef.current || nowMs - lastInputSentMs >= SNAP_INTERVAL_MS) {
          lastSentMaskRef.current = mask;
          lastInputSentMs = nowMs;
          window.lanforge?.lan
            ?.sendGamePacket({
              type: 'sf:input',
              epoch: epochRef.current,
              mask
            })
            .catch(() => {});
        }
      }

      // Step local VFX
      stepVfx(vfxRef.current, rawDt);

      // Render Canvas (capped DPR 1.5, zero shadowBlur)
      const canvas = canvasRef.current;
      const snapBuf = snapBufRef.current;
      if (canvas && snapBuf.curr) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(1.5, window.devicePixelRatio || 1);
        const targetW = Math.max(1, Math.floor(rect.width * dpr));
        const targetH = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          let renderSnap = snapBuf.curr;
          if (snapBuf.prev && snapBuf.curr.epoch === snapBuf.prev.epoch) {
            const alpha = Math.min(1, (nowMs - snapBuf.currAt) / SNAP_INTERVAL_MS);
            renderSnap = interpolateSnapshot(snapBuf.prev, snapBuf.curr, alpha);
          }
          renderSkyFallFrame(
            ctx,
            rect.width,
            rect.height,
            renderSnap,
            tileStringRef.current,
            currentRoom.selfPlayerId,
            spectateIdRef.current,
            vfxRef.current
          );
        }
      }

      // Throttled React HUD update (<= 12Hz)
      if (snapBuf.curr && nowMs - lastHudMs >= HUD_INTERVAL_MS) {
        lastHudMs = nowMs;
        const snap = snapBuf.curr;
        const selfP = snap.players.find((p) => p.id === currentRoom.selfPlayerId) ?? null;
        const alivePlayers = snap.players.filter((p) => p.alive);

        let specName: string | null = null;
        if (selfP && !selfP.alive && alivePlayers.length > 0) {
          const spec =
            alivePlayers.find((p) => p.id === spectateIdRef.current) ?? alivePlayers[0];
          spectateIdRef.current = spec.id;
          specName = spec.name;
        }

        const sortedPlayers = [...snap.players]
          .sort((a, b) => {
            if (b.crowns !== a.crowns) return b.crowns - a.crowns;
            if (a.alive !== b.alive) return a.alive ? -1 : 1;
            return b.layer - a.layer;
          })
          .map((p) => ({
            id: p.id,
            name: p.name,
            color: p.color,
            badge: p.badge,
            isBot: p.isBot,
            alive: p.alive,
            layer: p.layer,
            crowns: p.crowns,
            tilesBroken: p.tilesBroken,
            bumpsLanded: p.bumpsLanded
          }));

        setHud({
          phase: snap.phase,
          round: snap.round,
          roundsToWin: snap.roundsToWin,
          timer: snap.timer,
          mode: snap.mode,
          aliveCount: alivePlayers.length,
          totalCount: snap.players.length,
          selfAlive: selfP ? selfP.alive : false,
          selfLayer: selfP ? selfP.layer : 2,
          selfDiveReadyPct: selfP
            ? Math.round(Math.max(0, Math.min(1, 1 - selfP.diveCd / DIVE_COOLDOWN)) * 100)
            : 100,
          selfCrowns: selfP ? selfP.crowns : 0,
          spectatingName: specName,
          roundWinnerName: snap.roundWinnerName,
          matchWinnerName: snap.matchWinnerName,
          players: sortedPlayers
        });
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [computeLocalMask, ingestSnapshot]);

  // Keep host roster disconnect/rejoin state synced without deleting players
  useEffect(() => {
    if (room.isHost) {
      simRef.current?.syncRoster(room.players);
    }
  }, [room.isHost, room.players]);

  const activePalette = LAYER_PALETTES[hud.selfLayer] ?? LAYER_PALETTES[2];

  return (
    <div className="sf-stage">
      <canvas
        ref={canvasRef}
        className="sf-canvas"
        onContextMenu={(e) => e.preventDefault()}
        onMouseDown={(e) => {
          skyFallAudio.unlock();
          if (e.button === 2) {
            rmbDiveRef.current = true;
          }
        }}
        onMouseUp={(e) => {
          if (e.button === 2) {
            rmbDiveRef.current = false;
          }
        }}
        onMouseLeave={() => {
          rmbDiveRef.current = false;
        }}
      />

      {/* Top HUD Bar */}
      <div className="sf-hud-top">
        <div className="sf-hud-left">
          <div className="sf-pill sf-pill-mode">
            <Sparkles size={14} />
            <span>{hud.mode}</span>
          </div>

          <div className="sf-pill">
            <span className="sf-label">ROUND</span>
            <strong>{hud.round}</strong>
            <span className="sf-sep">•</span>
            <span className="sf-mono">{formatTimer(hud.timer)}</span>
          </div>

          <div className="sf-pill">
            <Users size={14} />
            <strong>
              {hud.aliveCount}/{hud.totalCount}
            </strong>
            <span className="sf-label">ALIVE</span>
          </div>

          <div
            className="sf-pill sf-layer-pill"
            style={{ borderColor: activePalette.fill }}
          >
            <Layers size={14} style={{ color: activePalette.fill }} />
            <div className="sf-layer-dots">
              {[2, 1, 0].map((idx) => (
                <span
                  key={idx}
                  className={`sf-layer-dot ${hud.selfLayer === idx ? 'active' : ''}`}
                  style={{
                    backgroundColor:
                      hud.selfLayer === idx
                        ? LAYER_PALETTES[idx].fill
                        : 'rgba(148, 163, 184, 0.28)'
                  }}
                />
              ))}
            </div>
            <strong style={{ color: activePalette.rim }}>{activePalette.name}</strong>
          </div>
        </div>

        <div className="sf-hud-right">
          {/* Compact Crown Standings */}
          <div className="sf-crown-strip">
            {hud.players.slice(0, 4).map((p) => (
              <div
                key={p.id}
                className={`sf-crown-chip ${p.id === room.selfPlayerId ? 'self' : ''} ${
                  !p.alive ? 'elim' : ''
                }`}
              >
                <span className="sf-chip-dot" style={{ backgroundColor: p.color }} />
                <span className="sf-chip-name">{p.name}</span>
                <span className="sf-chip-crowns">
                  <Crown size={11} />
                  {p.crowns}
                </span>
              </div>
            ))}
          </div>

          <button
            className="sf-icon-btn"
            onClick={handleToggleMute}
            title={muted ? 'Unmute Audio (M)' : 'Mute Audio (M)'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>

          <button
            className="sf-icon-btn"
            onClick={() => setShowHelp((v) => !v)}
            title="Controls & Rules"
          >
            <HelpCircle size={16} />
          </button>

          <button className="sf-exit-btn" onClick={onExitToLobby} title="Exit to Lobby">
            <LogOut size={15} />
            <span>Lobby</span>
          </button>
        </div>
      </div>

      {/* Countdown Overlay */}
      {hud.phase === 'countdown' && (
        <div className="sf-center-banner">
          <div className="sf-countdown-tag">
            ROUND {hud.round} • FIRST TO {hud.roundsToWin}{' '}
            {hud.roundsToWin === 1 ? 'CROWN' : 'CROWNS'}
          </div>
          <div className="sf-countdown-num">
            {Math.max(1, Math.ceil(hud.timer))}
          </div>
          <div className="sf-countdown-sub">
            Tiles crack beneath your feet — jump gaps &amp; dive-dash to survive!
          </div>
        </div>
      )}

      {/* Round Winner Banner */}
      {hud.phase === 'round_over' && (
        <div className="sf-center-banner sf-round-win">
          <div className="sf-win-icon">
            <Crown size={34} />
          </div>
          <div className="sf-countdown-tag">ROUND {hud.round} COMPLETE</div>
          <div className="sf-win-title">
            {hud.roundWinnerName ? `${hud.roundWinnerName} Claims the Crown!` : 'Draw Round!'}
          </div>
          <div className="sf-countdown-sub">
            {hud.matchWinnerName
              ? 'Loading Crown Podium...'
              : 'Resetting 3-Layer Hex Arena...'}
          </div>
        </div>
      )}

      {/* Match Over Podium Modal */}
      {hud.phase === 'match_over' && (
        <div className="sf-modal-backdrop">
          <div className="sf-podium-modal">
            <div className="sf-podium-head">
              <div className="sf-trophy-badge">
                <Trophy size={28} />
              </div>
              <div>
                <div className="sf-podium-eyebrow">SKY FALL CHAMPION</div>
                <h2 className="sf-podium-title">
                  {hud.matchWinnerName ?? 'Champion'} Wins!
                </h2>
              </div>
            </div>

            <div className="sf-standings-list">
              {hud.players.map((p, idx) => (
                <div
                  key={p.id}
                  className={`sf-standing-row ${
                    p.id === room.selfPlayerId ? 'is-self' : ''
                  }`}
                >
                  <span className="sf-rank">#{idx + 1}</span>
                  <span className="sf-chip-dot" style={{ backgroundColor: p.color }} />
                  <span className="sf-standing-name">
                    {p.name}
                    {p.isBot && <span className="sf-bot-tag">BOT</span>}
                  </span>
                  <span className="sf-standing-stat">{p.tilesBroken} hexes</span>
                  <span className="sf-standing-stat">{p.bumpsLanded} bumps</span>
                  <span className="sf-standing-crowns">
                    <Crown size={14} />
                    {p.crowns}
                  </span>
                </div>
              ))}
            </div>

            <div className="sf-podium-actions">
              {room.isHost ? (
                <button className="sf-btn-primary" onClick={handleRematch}>
                  <RotateCcw size={16} />
                  <span>Instant Rematch</span>
                </button>
              ) : (
                <div className="sf-waiting-host">Waiting for host to start rematch...</div>
              )}
              <button className="sf-btn-secondary" onClick={onExitToLobby}>
                <LogOut size={16} />
                <span>Exit to Lobby</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Controls Help Popover */}
      {showHelp && (
        <div className="sf-modal-backdrop" onClick={() => setShowHelp(false)}>
          <div className="sf-help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="sf-help-header">
              <h3>Sky Fall — Controls &amp; Tips</h3>
              <button className="sf-icon-btn" onClick={() => setShowHelp(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="sf-help-grid">
              <div className="sf-help-item">
                <kbd>WASD</kbd> / <kbd>Arrows</kbd>
                <span>Run &amp; steer mid-air when dropping between layers</span>
              </div>
              <div className="sf-help-item">
                <kbd>Space</kbd>
                <span>Jump over hex gaps &amp; sweeping laser beams</span>
              </div>
              <div className="sf-help-item">
                <kbd>Shift</kbd> / <kbd>Right-Click</kbd>
                <span>Dive-Dash across 2-hex gaps &amp; bump rivals off ledges</span>
              </div>
              <div className="sf-help-item">
                <kbd>Q</kbd> / <kbd>E</kbd>
                <span>Cycle spectate camera if eliminated</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Controls / Dive Meter / Spectating Bar */}
      <div className="sf-hud-bottom">
        {hud.selfAlive ? (
          <div className="sf-control-bar">
            <div className="sf-key-hint">
              <kbd>WASD</kbd> Move
            </div>
            <div className="sf-key-hint">
              <kbd>SPACE</kbd> Jump
            </div>
            <div className="sf-key-hint sf-dive-meter">
              <kbd>SHIFT / RMB</kbd> Dive
              <div className="sf-meter-track">
                <div
                  className={`sf-meter-fill ${hud.selfDiveReadyPct >= 100 ? 'ready' : ''}`}
                  style={{ width: `${hud.selfDiveReadyPct}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="sf-control-bar sf-spectate-bar">
            <span className="sf-elim-badge">ELIMINATED</span>
            <span>
              Spectating <strong>{hud.spectatingName ?? 'Arena'}</strong>
            </span>
            <span className="sf-sep">•</span>
            <span className="sf-key-hint">
              <kbd>Q</kbd>/<kbd>E</kbd> Switch Camera
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
