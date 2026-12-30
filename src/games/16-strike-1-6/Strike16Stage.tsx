import React, { useEffect, useRef, useState } from 'react';
import type { BuiltInGameProps } from '../sdk';
import { strikeAudio } from './audio';
import { StrikeEngine } from './engine';
import { StrikeRenderer } from './renderer';
import type { HudState, WeaponId, WeaponSlot } from './types';
import { BUY_MENU_ITEMS, WEAPONS } from './weapons';

const CROSSHAIR_COLORS = [
  { label: 'CS Green', value: '#4ade80' },
  { label: 'Cyan', value: '#38bdf8' },
  { label: 'Amber', value: '#fbbf24' },
  { label: 'White', value: '#f8fafc' }
];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

export const Strike16Stage: React.FC<BuiltInGameProps> = ({ room, onExitToLobby }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<StrikeEngine | null>(null);
  const rendererRef = useRef<StrikeRenderer | null>(null);

  const [hud, setHud] = useState<HudState | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [buyOpen, setBuyOpen] = useState(false);
  const [tabOpen, setTabOpen] = useState(false);
  const [sensitivity, setSensitivity] = useState(1.0);
  const [crosshairColor, setCrosshairColor] = useState('#4ade80');
  const [muted, setMuted] = useState(false);

  const sensRef = useRef(sensitivity);
  sensRef.current = sensitivity;
  const chColorRef = useRef(crosshairColor);
  chColorRef.current = crosshairColor;
  const buyOpenRef = useRef(buyOpen);
  buyOpenRef.current = buyOpen;
  const lockedRef = useRef(pointerLocked);
  lockedRef.current = pointerLocked;

  const requestLock = () => {
    strikeAudio.unlock();
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const res = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch {
      // Fallback keyboard look remains active if pointer lock unavailable
    }
  };

  const exitLock = () => {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    strikeAudio.muted = muted;
  }, [muted]);

  useEffect(() => {
    const engine = new StrikeEngine(room);
    const renderer = new StrikeRenderer();
    engineRef.current = engine;
    rendererRef.current = renderer;
    setHud(engine.getHudState());

    // Subscribe to LAN game packets
    const unsubPacket = window.lanforge?.lan?.onGamePacket?.((pkt) => {
      if (pkt.fromId === room.selfPlayerId) return;
      engine.handlePacket(pkt.fromId, pkt.payload);
    });

    // Resize observer for crisp full-stage canvas
    const canvas = canvasRef.current;
    const syncSize = () => {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(640, Math.floor(rect.width));
      const h = Math.max(360, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    if (canvas) ro.observe(canvas);

    // Pointer lock state listener
    const onLockChange = () => {
      const locked = document.pointerLockElement === canvas;
      lockedRef.current = locked;
      setPointerLocked(locked);
      if (!locked) {
        engine.clearInputs();
      }
    };
    document.addEventListener('pointerlockchange', onLockChange);

    // Mouse look & shoot
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      if (buyOpenRef.current) return;
      engine.addLookDelta(e.movementX, e.movementY, sensRef.current);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (buyOpenRef.current) return;
      if (document.pointerLockElement !== canvas) return;
      strikeAudio.unlock();
      const self = engine.getSelf();
      if (self && !self.alive) {
        engine.cycleSpectator(e.button === 2 ? -1 : 1);
        return;
      }
      if (e.button === 0) {
        engine.input.fire = true;
      } else if (e.button === 2) {
        engine.toggleScope();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        engine.input.fire = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    // Keyboard controls
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;

      if (code === 'Tab') {
        e.preventDefault();
        setTabOpen(true);
        return;
      }

      if (code === 'KeyB') {
        e.preventDefault();
        const self = engine.getSelf();
        if (buyOpenRef.current) {
          setBuyOpen(false);
          requestLock();
        } else if (self && engine.canPlayerBuy(self)) {
          engine.clearInputs();
          exitLock();
          setBuyOpen(true);
        }
        return;
      }

      if (code === 'Escape') {
        if (buyOpenRef.current) {
          e.preventDefault();
          setBuyOpen(false);
          requestLock();
        }
        return;
      }

      // Buy menu number hotkeys (1-8)
      if (buyOpenRef.current) {
        const entry = BUY_MENU_ITEMS.find((it) => `Digit${it.hotkey}` === code);
        if (entry) {
          e.preventDefault();
          engine.buyItem(entry.id);
          setHud(engine.getHudState());
        }
        return;
      }

      if (code === 'KeyW' || code === 'ArrowUp') engine.input.forward = true;
      if (code === 'KeyS' || code === 'ArrowDown') engine.input.backward = true;
      if (code === 'KeyA') engine.input.left = true;
      if (code === 'KeyD') engine.input.right = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight') engine.input.walk = true;
      if (code === 'ControlLeft' || code === 'ControlRight' || code === 'KeyC') engine.input.crouch = true;
      if (code === 'Space') {
        e.preventDefault();
        engine.input.jump = true;
      }
      if (code === 'KeyE') {
        engine.input.use = true;
        // Fallback look right if not pointer-locked & not planting/defusing
        const hState = engine.getHudState();
        if (!lockedRef.current && !hState.canPlant && !hState.canDefuse) {
          engine.input.turnRight = true;
        }
      }
      if (code === 'KeyQ' && !lockedRef.current) {
        engine.input.turnLeft = true;
      }
      if (code === 'ArrowLeft') engine.input.turnLeft = true;
      if (code === 'ArrowRight') engine.input.turnRight = true;

      if (code === 'KeyR') engine.triggerReload();
      if (code === 'Digit1') engine.switchSlot(1);
      if (code === 'Digit2') engine.switchSlot(2);
      if (code === 'Digit3') engine.switchSlot(3);
      if (code === 'Digit4') engine.switchSlot(4);
      if (code === 'Digit5') engine.switchSlot(5);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'Tab') {
        setTabOpen(false);
        return;
      }
      if (code === 'KeyW' || code === 'ArrowUp') engine.input.forward = false;
      if (code === 'KeyS' || code === 'ArrowDown') engine.input.backward = false;
      if (code === 'KeyA') engine.input.left = false;
      if (code === 'KeyD') engine.input.right = false;
      if (code === 'ShiftLeft' || code === 'ShiftRight') engine.input.walk = false;
      if (code === 'ControlLeft' || code === 'ControlRight' || code === 'KeyC') engine.input.crouch = false;
      if (code === 'Space') engine.input.jump = false;
      if (code === 'KeyE') {
        engine.input.use = false;
        engine.input.turnRight = false;
      }
      if (code === 'KeyQ') engine.input.turnLeft = false;
      if (code === 'ArrowLeft') engine.input.turnLeft = false;
      if (code === 'ArrowRight') engine.input.turnRight = false;
    };

    const onBlur = () => {
      engine.clearInputs();
      setTabOpen(false);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    canvas?.addEventListener('contextmenu', onContextMenu);

    // Main 60+ FPS RAF loop
    let rafId = 0;
    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsLast = lastTime;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      fpsFrames++;
      if (now - fpsLast >= 500) {
        engine.fps = Math.round((fpsFrames * 1000) / (now - fpsLast));
        fpsFrames = 0;
        fpsLast = now;
      }

      engine.step(dt);

      const c = canvasRef.current;
      const ctx = c?.getContext('2d');
      if (c && ctx) {
        renderer.render(ctx, c.width, c.height, {
          map: engine.map,
          viewer: engine.getViewer(),
          players: engine.players,
          bomb: engine.bomb,
          smokes: engine.smokes,
          grenades: engine.grenades,
          tracers: engine.tracers,
          particles: engine.particles,
          nowSec: engine.nowSec,
          crosshairColor: chColorRef.current
        });
      }

      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    // Throttled React HUD sync (~11.7 Hz, <= 12Hz)
    const hudTimer = window.setInterval(() => {
      setHud(engine.getHudState());
    }, 85);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearInterval(hudTimer);
      ro.disconnect();
      unsubPacket?.();
      document.removeEventListener('pointerlockchange', onLockChange);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas?.removeEventListener('contextmenu', onContextMenu);
      exitLock();
    };
  }, [room.roomId, room.mode, room.settings?.map, room.settings?.roundsToWin, room.settings?.startMoney]);

  // Keep host roster disconnect/rejoin state synced without deleting players
  useEffect(() => {
    if (room.isHost) {
      engineRef.current?.syncRoster(room.players);
    }
  }, [room.isHost, room.players]);

  const handleBuy = (item: WeaponId | 'kevlar') => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.buyItem(item);
    setHud(engine.getHudState());
  };

  const handleRematch = () => {
    engineRef.current?.resetMatch();
    setBuyOpen(false);
    requestLock();
  };

  const handleExit = () => {
    exitLock();
    onExitToLobby();
  };

  const slots: Array<{ slot: WeaponSlot; weapon: WeaponId | null; label: string }> = hud
    ? [
        { slot: 1, weapon: hud.primary, label: hud.primary ? WEAPONS[hud.primary].shortName : '---' },
        { slot: 2, weapon: hud.secondary, label: WEAPONS[hud.secondary].shortName },
        { slot: 3, weapon: 'knife', label: 'KNIFE' },
        { slot: 4, weapon: hud.hasFlash ? 'flash' : null, label: hud.hasFlash ? 'FLASH' : '---' },
        {
          slot: 5,
          weapon: hud.hasSmoke ? 'smoke' : hud.hasBomb ? 'c4' : null,
          label: hud.hasSmoke ? 'SMOKE' : hud.hasBomb ? 'C4' : '---'
        }
      ]
    : [];

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: '#05080f',
        overflow: 'hidden',
        userSelect: 'none',
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif'
      }}
    >
      {/* 3D Viewport Canvas */}
      <canvas
        ref={canvasRef}
        onClick={() => {
          if (!buyOpen && hud?.phase !== 'matchOver' && !pointerLocked) {
            requestLock();
          }
        }}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          cursor: pointerLocked ? 'none' : 'crosshair'
        }}
      />

      {/* TOP SCORE & TIMER HUD */}
      {hud && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: 'rgba(9, 14, 24, 0.82)',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            borderRadius: 10,
            padding: '6px 14px',
            pointerEvents: 'none',
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          {hud.mode === 'Aim FFA' ? (
            <>
              <div style={{ fontSize: 12, color: '#94a3b8', fontWeight: 700, letterSpacing: 1 }}>
                AIM FFA • {hud.mapId.toUpperCase()}
              </div>
              <div style={{ width: 1, height: 18, background: 'rgba(148,163,184,0.25)' }} />
              <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>
                TARGET: {hud.scoreTarget} KILLS
              </div>
            </>
          ) : (
            <>
              <div style={{ textAlign: 'right', minWidth: 68 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: '#38bdf8', letterSpacing: 1 }}>
                  CT ({hud.ctAlive} ALIVE)
                </div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#e0f2fe', lineHeight: 1 }}>
                  {hud.ctScore}
                </div>
              </div>

              <div
                style={{
                  minWidth: 96,
                  textAlign: 'center',
                  padding: '4px 10px',
                  borderRadius: 7,
                  background:
                    hud.bombStatus === 'planted'
                      ? 'rgba(220, 38, 38, 0.35)'
                      : 'rgba(30, 41, 59, 0.75)',
                  border:
                    hud.bombStatus === 'planted'
                      ? '1px solid rgba(248, 113, 113, 0.8)'
                      : '1px solid rgba(148, 163, 184, 0.2)'
                }}
              >
                <div style={{ fontSize: 10, fontWeight: 700, color: hud.bombStatus === 'planted' ? '#fca5a5' : '#94a3b8' }}>
                  {hud.bombStatus === 'planted'
                    ? `C4 SITE ${hud.bombSite}`
                    : hud.mode === 'Bomb Defusal 5v5'
                      ? `RND ${hud.roundNumber} / FT${hud.roundsToWin}`
                      : `TDM FT${hud.scoreTarget}`}
                </div>
                <div
                  style={{
                    fontSize: 19,
                    fontWeight: 900,
                    color: hud.bombStatus === 'planted' ? '#f87171' : '#f8fafc',
                    lineHeight: 1.1
                  }}
                >
                  {hud.bombStatus === 'planted'
                    ? `${hud.bombFuse.toFixed(1)}s`
                    : formatClock(hud.phaseTimer)}
                </div>
              </div>

              <div style={{ textAlign: 'left', minWidth: 68 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: '#fbbf24', letterSpacing: 1 }}>
                  T ({hud.tAlive} ALIVE)
                </div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#fef3c7', lineHeight: 1 }}>
                  {hud.tScore}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TOP-RIGHT KILLFEED & FPS */}
      {hud && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 14,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 5,
            pointerEvents: 'none'
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: '#94a3b8',
              background: 'rgba(9, 14, 24, 0.72)',
              padding: '3px 8px',
              borderRadius: 6,
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {hud.mapId} • {hud.fps} FPS
          </div>
          {hud.killFeed.map((kf) => (
            <div
              key={kf.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: 'rgba(9, 14, 24, 0.82)',
                border: kf.headshot
                  ? '1px solid rgba(250, 204, 21, 0.55)'
                  : '1px solid rgba(148, 163, 184, 0.2)',
                borderRadius: 6,
                padding: '4px 9px',
                fontSize: 12,
                fontWeight: 700
              }}
            >
              <span style={{ color: kf.killerTeam === 'CT' ? '#38bdf8' : kf.killerTeam === 'T' ? '#fbbf24' : '#e2e8f0' }}>
                {kf.killerName}
              </span>
              <span style={{ color: '#94a3b8', fontSize: 10, padding: '1px 5px', background: 'rgba(51,65,85,0.7)', borderRadius: 4 }}>
                {kf.weapon}
              </span>
              {kf.headshot && (
                <span style={{ color: '#facc15', fontSize: 11, fontWeight: 900 }}>[HS]</span>
              )}
              <span style={{ color: kf.victimTeam === 'CT' ? '#38bdf8' : kf.victimTeam === 'T' ? '#fbbf24' : '#cbd5e1' }}>
                {kf.victimName}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* CENTER ROUND BANNER */}
      {hud && hud.bannerText && hud.phase !== 'matchOver' && (
        <div
          style={{
            position: 'absolute',
            top: 84,
            left: '50%',
            transform: 'translateX(-50%)',
            textAlign: 'center',
            background: 'rgba(9, 14, 24, 0.84)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            borderRadius: 10,
            padding: '10px 24px',
            pointerEvents: 'none'
          }}
        >
          <div style={{ fontSize: 20, fontWeight: 900, color: '#f8fafc', letterSpacing: 1.4 }}>
            {hud.bannerText}
          </div>
          {hud.bannerSub && (
            <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 3 }}>{hud.bannerSub}</div>
          )}
        </div>
      )}

      {/* BOTTOM-CENTER PROMPTS (PLANT / DEFUSE / SPECTATE / RESPAWN) */}
      {hud && hud.phase !== 'matchOver' && (
        <div
          style={{
            position: 'absolute',
            bottom: 84,
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            pointerEvents: 'none'
          }}
        >
          {(hud.plantProgress > 0 || hud.defuseProgress > 0) && (
            <div
              style={{
                width: 240,
                background: 'rgba(9, 14, 24, 0.88)',
                border: '1px solid rgba(248, 113, 113, 0.5)',
                borderRadius: 8,
                padding: '7px 10px'
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 800, color: '#f8fafc', marginBottom: 4, textAlign: 'center' }}>
                {hud.plantProgress > 0 ? 'PLANTING C4...' : 'DEFUSING C4...'}
              </div>
              <div style={{ height: 7, background: '#1e293b', borderRadius: 4, overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${Math.round(Math.max(hud.plantProgress, hud.defuseProgress) * 100)}%`,
                    background: hud.plantProgress > 0 ? '#f59e0b' : '#38bdf8'
                  }}
                />
              </div>
            </div>
          )}

          {hud.canPlant && hud.plantProgress === 0 && (
            <div
              style={{
                background: 'rgba(217, 119, 6, 0.9)',
                color: '#fff',
                fontSize: 13,
                fontWeight: 800,
                padding: '6px 14px',
                borderRadius: 8
              }}
            >
              Hold [E] to Plant C4 at Site {hud.onSite}
            </div>
          )}

          {hud.canDefuse && hud.defuseProgress === 0 && (
            <div
              style={{
                background: 'rgba(2, 132, 199, 0.92)',
                color: '#fff',
                fontSize: 13,
                fontWeight: 800,
                padding: '6px 14px',
                borderRadius: 8
              }}
            >
              Hold [E] to Defuse C4
            </div>
          )}

          {!hud.alive && hud.mode !== 'Bomb Defusal 5v5' && (
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.88)',
                border: '1px solid rgba(148,163,184,0.35)',
                color: '#f8fafc',
                fontSize: 14,
                fontWeight: 800,
                padding: '8px 18px',
                borderRadius: 8
              }}
            >
              ELIMINATED — Respawning in {hud.respawnTimer.toFixed(1)}s
            </div>
          )}

          {hud.isSpectating && hud.mode === 'Bomb Defusal 5v5' && (
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.88)',
                border: '1px solid rgba(56, 189, 248, 0.45)',
                color: '#e2e8f0',
                fontSize: 13,
                fontWeight: 700,
                padding: '7px 16px',
                borderRadius: 8
              }}
            >
              SPECTATING: <span style={{ color: '#38bdf8' }}>{hud.viewPlayerName}</span> (Click to switch)
            </div>
          )}
        </div>
      )}

      {/* BOTTOM-LEFT VITALS & CASH */}
      {hud && (
        <div
          style={{
            position: 'absolute',
            bottom: 14,
            left: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            background: 'rgba(9, 14, 24, 0.84)',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            borderRadius: 10,
            padding: '10px 16px',
            pointerEvents: 'none',
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8' }}>HEALTH</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: hud.hp <= 25 ? '#f87171' : '#f8fafc', lineHeight: 1 }}>
              {hud.hp}
            </div>
          </div>
          <div style={{ width: 1, height: 28, background: 'rgba(148,163,184,0.22)' }} />
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8' }}>KEVLAR</div>
            <div style={{ fontSize: 24, fontWeight: 900, color: '#38bdf8', lineHeight: 1 }}>{hud.armor}</div>
          </div>
          <div style={{ width: 1, height: 28, background: 'rgba(148,163,184,0.22)' }} />
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8' }}>
              CASH {hud.canBuy ? '• [B] BUY' : ''}
            </div>
            <div style={{ fontSize: 24, fontWeight: 900, color: '#4ade80', lineHeight: 1 }}>
              ${hud.money}
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM-RIGHT AMMO & WEAPON SLOTS */}
      {hud && (
        <div
          style={{
            position: 'absolute',
            bottom: 14,
            right: 14,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 6,
            pointerEvents: 'none',
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          <div style={{ display: 'flex', gap: 5 }}>
            {slots.map((s) => {
              const active = s.weapon === hud.activeWeapon;
              return (
                <div
                  key={s.slot}
                  style={{
                    padding: '4px 8px',
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: 800,
                    background: active ? 'rgba(245, 158, 11, 0.9)' : 'rgba(9, 14, 24, 0.78)',
                    color: active ? '#0f172a' : s.weapon ? '#cbd5e1' : '#475569',
                    border: active
                      ? '1px solid #fcd34d'
                      : '1px solid rgba(148, 163, 184, 0.2)'
                  }}
                >
                  {s.slot} {s.label}
                </div>
              );
            })}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 12,
              background: 'rgba(9, 14, 24, 0.84)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              borderRadius: 10,
              padding: '8px 16px'
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 800, color: '#fbbf24', letterSpacing: 0.8 }}>
              {hud.reloading ? 'RELOADING...' : WEAPONS[hud.activeWeapon].name.toUpperCase()}
            </div>
            {WEAPONS[hud.activeWeapon].magSize > 0 && (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                <span style={{ fontSize: 28, fontWeight: 900, color: hud.mag <= 4 ? '#f87171' : '#f8fafc', lineHeight: 1 }}>
                  {hud.mag}
                </span>
                <span style={{ fontSize: 15, fontWeight: 700, color: '#94a3b8' }}>/ {hud.reserve}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BUY MENU OVERLAY (B) */}
      {buyOpen && hud && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(5, 9, 18, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 30
          }}
        >
          <div
            style={{
              width: 680,
              maxWidth: '94vw',
              background: '#0d1424',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              borderRadius: 14,
              padding: 20,
              color: '#f8fafc'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: 1 }}>TACTICAL BUY MENU</div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>
                  Press number keys 1–8 or click to purchase • Press B / ESC to close
                </div>
              </div>
              <div style={{ fontSize: 24, fontWeight: 900, color: '#4ade80', fontVariantNumeric: 'tabular-nums' }}>
                ${hud.money}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              {BUY_MENU_ITEMS.map((item) => {
                const owned =
                  (item.id === 'kevlar' && hud.armor >= 100) ||
                  (item.id === 'flash' && hud.hasFlash) ||
                  (item.id === 'smoke' && hud.hasSmoke) ||
                  hud.primary === item.id ||
                  hud.secondary === item.id;
                const affordable = hud.money >= item.price && !owned;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!affordable}
                    onClick={() => handleBuy(item.id)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      textAlign: 'left',
                      padding: '11px 14px',
                      borderRadius: 9,
                      background: owned
                        ? 'rgba(56, 189, 248, 0.16)'
                        : affordable
                          ? 'rgba(30, 41, 59, 0.85)'
                          : 'rgba(15, 23, 42, 0.55)',
                      border: owned
                        ? '1px solid rgba(56, 189, 248, 0.5)'
                        : affordable
                          ? '1px solid rgba(148, 163, 184, 0.3)'
                          : '1px solid rgba(51, 65, 85, 0.35)',
                      color: affordable || owned ? '#f8fafc' : '#64748b',
                      cursor: affordable ? 'pointer' : 'not-allowed'
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800 }}>
                        <span style={{ color: '#fbbf24', marginRight: 6 }}>[{item.hotkey}]</span>
                        {item.label}
                      </div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{item.desc}</div>
                    </div>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 900,
                        color: owned ? '#38bdf8' : affordable ? '#4ade80' : '#ef4444'
                      }}
                    >
                      {owned ? 'OWNED' : `$${item.price}`}
                    </div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <button
                type="button"
                onClick={() => {
                  setBuyOpen(false);
                  requestLock();
                }}
                style={{
                  padding: '8px 20px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#f59e0b',
                  color: '#0f172a',
                  fontWeight: 900,
                  cursor: 'pointer'
                }}
              >
                DONE &amp; RESUME
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB SCOREBOARD OVERLAY */}
      {tabOpen && hud && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(5, 9, 18, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 25
          }}
        >
          <div
            style={{
              width: 640,
              maxWidth: '92vw',
              background: 'rgba(13, 20, 36, 0.94)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              borderRadius: 12,
              padding: 16,
              color: '#f8fafc'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, fontSize: 13, fontWeight: 800 }}>
              <span>STRIKE 1.6 — {hud.mode.toUpperCase()}</span>
              <span style={{ color: '#94a3b8' }}>MAP: {hud.mapId}</span>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
              <thead>
                <tr style={{ color: '#94a3b8', borderBottom: '1px solid rgba(148,163,184,0.2)', textAlign: 'left' }}>
                  <th style={{ padding: '6px 8px' }}>PLAYER</th>
                  <th style={{ padding: '6px 8px' }}>TEAM</th>
                  <th style={{ padding: '6px 8px' }}>STATUS</th>
                  <th style={{ padding: '6px 8px' }}>CASH</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>K</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>D</th>
                </tr>
              </thead>
              <tbody>
                {hud.scoreboard.map((row) => (
                  <tr
                    key={row.id}
                    style={{
                      background: row.id === hud.selfId ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                      borderBottom: '1px solid rgba(30, 41, 59, 0.6)'
                    }}
                  >
                    <td style={{ padding: '5px 8px', fontWeight: 700 }}>
                      {row.name}
                      {row.hasBomb && <span style={{ color: '#ef4444', marginLeft: 6, fontSize: 11 }}>[C4]</span>}
                    </td>
                    <td
                      style={{
                        padding: '5px 8px',
                        fontWeight: 800,
                        color: row.team === 'CT' ? '#38bdf8' : row.team === 'T' ? '#fbbf24' : '#e2e8f0'
                      }}
                    >
                      {row.team}
                    </td>
                    <td style={{ padding: '5px 8px', color: row.alive ? '#4ade80' : '#64748b', fontSize: 12 }}>
                      {row.alive ? 'ALIVE' : 'DEAD'}
                    </td>
                    <td style={{ padding: '5px 8px', color: '#86efac' }}>${row.money}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 800 }}>{row.kills}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', color: '#94a3b8' }}>{row.deaths}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PAUSE / POINTER-LOCK OVERLAY */}
      {!pointerLocked && !buyOpen && hud && hud.phase !== 'matchOver' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(5, 9, 18, 0.68)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 20
          }}
        >
          <div
            style={{
              width: 440,
              maxWidth: '92vw',
              background: '#0d1424',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              borderRadius: 14,
              padding: 22,
              color: '#f8fafc'
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: 1, color: '#f8fafc' }}>
              STRIKE 1.6 — {hud.mapId.toUpperCase()}
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3, marginBottom: 16 }}>
              {hud.mode} • Click Resume to lock mouse for FPS aiming (ESC to unlock)
            </div>

            <button
              type="button"
              onClick={requestLock}
              style={{
                width: '100%',
                padding: '12px 16px',
                borderRadius: 9,
                border: 'none',
                background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                color: '#0f172a',
                fontSize: 15,
                fontWeight: 900,
                cursor: 'pointer',
                marginBottom: 14
              }}
            >
              CLICK TO PLAY / LOCK MOUSE
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 700 }}>
                  Mouse Sensitivity ({sensitivity.toFixed(1)}x)
                </span>
                <input
                  type="range"
                  min={0.3}
                  max={2.4}
                  step={0.1}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number(e.target.value))}
                  style={{ width: 160 }}
                />
              </label>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 700 }}>Crosshair Color</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {CROSSHAIR_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setCrosshairColor(c.value)}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 5,
                        background: c.value,
                        border: crosshairColor === c.value ? '2px solid #fff' : '1px solid #334155',
                        cursor: 'pointer'
                      }}
                      title={c.label}
                    />
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 700 }}>Audio SFX</span>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  style={{
                    padding: '4px 12px',
                    borderRadius: 6,
                    border: '1px solid rgba(148,163,184,0.35)',
                    background: muted ? 'rgba(239,68,68,0.2)' : 'rgba(34,197,94,0.2)',
                    color: '#f8fafc',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {muted ? 'MUTED' : 'ON'}
                </button>
              </div>
            </div>

            <div
              style={{
                fontSize: 11,
                color: '#94a3b8',
                background: 'rgba(15, 23, 42, 0.8)',
                borderRadius: 8,
                padding: '9px 11px',
                lineHeight: 1.55,
                marginBottom: 14
              }}
            >
              <div><strong style={{ color: '#e2e8f0' }}>WASD</strong> Move • <strong style={{ color: '#e2e8f0' }}>Shift</strong> Walk • <strong style={{ color: '#e2e8f0' }}>Ctrl</strong> Crouch • <strong style={{ color: '#e2e8f0' }}>Space</strong> Jump</div>
              <div><strong style={{ color: '#e2e8f0' }}>LMB</strong> Shoot • <strong style={{ color: '#e2e8f0' }}>RMB</strong> AWP Scope • <strong style={{ color: '#e2e8f0' }}>R</strong> Reload • <strong style={{ color: '#e2e8f0' }}>1–5</strong> Slots</div>
              <div><strong style={{ color: '#e2e8f0' }}>B</strong> Buy Menu • <strong style={{ color: '#e2e8f0' }}>E</strong> Plant/Defuse C4 • <strong style={{ color: '#e2e8f0' }}>Tab</strong> Scoreboard • <strong style={{ color: '#e2e8f0' }}>←/→</strong> Turn fallback</div>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => {
                  if (hud.canBuy) setBuyOpen(true);
                }}
                disabled={!hud.canBuy}
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  background: 'rgba(245, 158, 11, 0.14)',
                  color: hud.canBuy ? '#fcd34d' : '#64748b',
                  fontWeight: 800,
                  cursor: hud.canBuy ? 'pointer' : 'not-allowed'
                }}
              >
                BUY MENU [B]
              </button>
              <button
                type="button"
                onClick={handleExit}
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(248, 113, 113, 0.4)',
                  background: 'rgba(239, 68, 68, 0.15)',
                  color: '#fca5a5',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                EXIT TO LOBBY
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MATCH OVER OVERLAY */}
      {hud && hud.phase === 'matchOver' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(5, 9, 18, 0.84)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 40
          }}
        >
          <div
            style={{
              width: 560,
              maxWidth: '94vw',
              background: '#0d1424',
              border: '1px solid rgba(250, 204, 21, 0.55)',
              borderRadius: 14,
              padding: 24,
              color: '#f8fafc',
              textAlign: 'center'
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 800, color: '#fbbf24', letterSpacing: 1.5 }}>
              MATCH COMPLETE
            </div>
            <div style={{ fontSize: 26, fontWeight: 900, marginTop: 4, marginBottom: 12 }}>
              {hud.winnerText || 'VICTORY'}
            </div>
            {hud.mode !== 'Aim FFA' && (
              <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 16 }}>
                <span style={{ color: '#38bdf8' }}>CT {hud.ctScore}</span>
                <span style={{ color: '#64748b', margin: '0 12px' }}>—</span>
                <span style={{ color: '#fbbf24' }}>{hud.tScore} T</span>
              </div>
            )}

            <div
              style={{
                maxHeight: 220,
                overflowY: 'auto',
                textAlign: 'left',
                background: 'rgba(15, 23, 42, 0.75)',
                borderRadius: 8,
                padding: 10,
                marginBottom: 18
              }}
            >
              {hud.scoreboard.slice(0, 8).map((row, idx) => (
                <div
                  key={row.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '4px 6px',
                    fontSize: 13,
                    fontWeight: idx === 0 ? 800 : 600,
                    color: idx === 0 ? '#facc15' : '#e2e8f0'
                  }}
                >
                  <span>
                    #{idx + 1} {row.name} ({row.team})
                  </span>
                  <span>
                    {row.kills}K / {row.deaths}D
                  </span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 12 }}>
              <button
                type="button"
                onClick={handleRematch}
                style={{
                  flex: 1,
                  padding: '11px 16px',
                  borderRadius: 9,
                  border: 'none',
                  background: '#f59e0b',
                  color: '#0f172a',
                  fontWeight: 900,
                  fontSize: 14,
                  cursor: 'pointer'
                }}
              >
                REMATCH
              </button>
              <button
                type="button"
                onClick={handleExit}
                style={{
                  flex: 1,
                  padding: '11px 16px',
                  borderRadius: 9,
                  border: '1px solid rgba(148,163,184,0.35)',
                  background: 'rgba(30,41,59,0.8)',
                  color: '#f8fafc',
                  fontWeight: 800,
                  fontSize: 14,
                  cursor: 'pointer'
                }}
              >
                EXIT TO LOBBY
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
