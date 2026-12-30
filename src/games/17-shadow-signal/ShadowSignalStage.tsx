import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Flame,
  LightbulbOff,
  LogOut,
  Map as MapIcon,
  MessageSquare,
  Radio,
  RotateCcw,
  Send,
  Shield,
  Skull,
  Sparkles,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import type { BuiltInGameProps } from '../sdk';
import { ShadowSignalAudio } from './audio';
import { MiniTaskModal, type MiniTaskMode } from './MiniTasks';
import { ShadowSignalSimulation } from './simulation';
import { getRoomNameAt, getStationMap, renderStaticStationCanvas } from './stationMap';
import type {
  ClientActionPacket,
  ClientInputPacket,
  DeadBody,
  EventPacket,
  GameConfig,
  ShadowMode,
  ShadowSignalPacket,
  SnapshotPacket,
  SnapshotPlayer,
  StationMapData
} from './types';
import { computeVisibilityPolygon, hasLineOfSight } from './visibility';
import './styles.css';

const VALID_MODES: ShadowMode[] = ['Classic Deduction', '2-Impostor Chaos', 'Speed Tasks'];

function parseConfigFromRoom(room: BuiltInGameProps['room']): GameConfig {
  const rawMode = String(room.mode ?? 'Classic Deduction');
  const mode: ShadowMode = VALID_MODES.includes(rawMode as ShadowMode)
    ? (rawMode as ShadowMode)
    : 'Classic Deduction';
  const imp = Number(room.settings.impostors);
  const kc = Number(room.settings.killCooldown);
  const dt = Number(room.settings.discussionTime);
  return {
    mode,
    impostors: Number.isFinite(imp) ? Math.max(1, Math.min(3, Math.round(imp))) : 1,
    killCooldown: Number.isFinite(kc) ? Math.max(8, Math.min(35, Math.round(kc))) : 16,
    discussionTime: Number.isFinite(dt) ? Math.max(15, Math.min(60, Math.round(dt))) : 30
  };
}

interface InterpPos {
  x: number;
  y: number;
  walkPhase: number;
  facing: number;
}

interface ActiveMiniTask {
  mode: MiniTaskMode;
  title: string;
  taskId?: string;
}

interface ToastItem {
  id: number;
  text: string;
  tone: 'info' | 'alert' | 'good';
}

function drawSpaceman(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  facing: number,
  walkPhase: number,
  alive: boolean,
  name: string,
  nameColor: string,
  isSelf: boolean
): void {
  ctx.save();
  ctx.translate(x, y);

  if (!alive) {
    ctx.globalAlpha = 0.52;
  }

  const bob = alive ? Math.abs(Math.sin(walkPhase)) * 3.5 : Math.sin(performance.now() * 0.004) * 4;

  // Ground shadow ellipse (no shadowBlur!)
  if (alive) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 16, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.translate(0, -bob);

  // Backpack
  const packX = facing >= 0 ? -15 : 8;
  ctx.fillStyle = color;
  ctx.fillRect(packX, -7, 7, 15);
  ctx.strokeStyle = '#0b1120';
  ctx.lineWidth = 2;
  ctx.strokeRect(packX, -7, 7, 15);

  // Body capsule
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(-11, -15, 22, 26, [11, 11, 6, 6]);
  ctx.fill();
  ctx.strokeStyle = '#0b1120';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Legs (alive) or ghost tail
  if (alive) {
    const legSwing = Math.sin(walkPhase) * 3;
    ctx.fillStyle = color;
    ctx.fillRect(-9, 9, 7, 7 + legSwing * 0.4);
    ctx.fillRect(2, 9, 7, 7 - legSwing * 0.4);
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 2;
    ctx.strokeRect(-9, 9, 7, 7 + legSwing * 0.4);
    ctx.strokeRect(2, 9, 7, 7 - legSwing * 0.4);
  } else {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-11, 10);
    ctx.lineTo(-6, 17);
    ctx.lineTo(0, 12);
    ctx.lineTo(6, 17);
    ctx.lineTo(11, 10);
    ctx.closePath();
    ctx.fill();
  }

  // Visor
  const visorX = facing >= 0 ? -1 : -10;
  ctx.fillStyle = '#bae6fd';
  ctx.beginPath();
  ctx.roundRect(visorX, -11, 12, 8, 4);
  ctx.fill();
  ctx.strokeStyle = '#0b1120';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Visor highlight
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(visorX + 2, -9.5, 4, 2);

  // Self ring indicator
  if (isSelf) {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();

  // Nameplate
  ctx.save();
  ctx.globalAlpha = alive ? 0.95 : 0.6;
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const tw = ctx.measureText(name).width;
  ctx.fillStyle = 'rgba(6, 10, 20, 0.72)';
  ctx.beginPath();
  ctx.roundRect(x - tw / 2 - 6, y - 38, tw + 12, 16, 5);
  ctx.fill();
  ctx.fillStyle = nameColor;
  ctx.fillText(name, x, y - 24);
  ctx.restore();
}

function drawDeadBody(ctx: CanvasRenderingContext2D, b: DeadBody): void {
  ctx.save();
  ctx.translate(b.x, b.y);

  // Dark stain
  ctx.fillStyle = 'rgba(190, 18, 60, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, 8, 19, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Lower suit half
  ctx.fillStyle = b.color;
  ctx.beginPath();
  ctx.roundRect(-12, -2, 24, 14, 5);
  ctx.fill();
  ctx.strokeStyle = '#0b1120';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cartoon bone sticking out
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(-3, -12, 6, 11);
  ctx.beginPath();
  ctx.arc(-3, -12, 3.5, 0, Math.PI * 2);
  ctx.arc(3, -12, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export const ShadowSignalStage: React.FC<BuiltInGameProps> = ({
  room,
  onExitToLobby,
  onLeaveRoom
}) => {
  const map: StationMapData = useMemo(() => getStationMap(), []);
  const roomRef = useRef(room);
  roomRef.current = room;

  const impostorsSetting = room.settings?.impostors;
  const killCooldownSetting = room.settings?.killCooldown;
  const discussionTimeSetting = room.settings?.discussionTime;

  const config = useMemo<GameConfig>(() => {
    const settings: Record<string, string | number | boolean> = {};
    if (impostorsSetting !== undefined) settings.impostors = impostorsSetting;
    if (killCooldownSetting !== undefined) settings.killCooldown = killCooldownSetting;
    if (discussionTimeSetting !== undefined) settings.discussionTime = discussionTimeSetting;
    return parseConfigFromRoom({
      ...roomRef.current,
      mode: room.mode,
      settings
    });
  }, [room.mode, impostorsSetting, killCooldownSetting, discussionTimeSetting]);
  const audioRef = useRef<ShadowSignalAudio | null>(null);
  if (!audioRef.current) audioRef.current = new ShadowSignalAudio();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticMapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const simRef = useRef<ShadowSignalSimulation | null>(null);
  const snapshotRef = useRef<SnapshotPacket | null>(null);
  const interpRef = useRef<Map<string, InterpPos>>(new Map());
  const keysRef = useRef<Set<string>>(new Set());
  const holdingReactorRef = useRef<string | null>(null);

  const [hudSnap, setHudSnap] = useState<SnapshotPacket | null>(null);
  const [muted, setMuted] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const [showSabotageMenu, setShowSabotageMenu] = useState(false);
  const [activeMiniTask, setActiveMiniTask] = useState<ActiveMiniTask | null>(null);
  const [chatText, setChatText] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const activeMiniTaskRef = useRef<ActiveMiniTask | null>(null);
  activeMiniTaskRef.current = activeMiniTask;

  const pushToast = useCallback((text: string, tone: ToastItem['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const handleEvent = useCallback(
    (ev: EventPacket) => {
      const audio = audioRef.current;
      if (!audio) return;
      switch (ev.kind) {
        case 'kill':
          if (ev.actorId === room.selfPlayerId) audio.playKillSting();
          break;
        case 'meeting':
        case 'body-report':
          audio.playMeetingAlarm();
          setActiveMiniTask(null);
          setShowSabotageMenu(false);
          if (ev.message) pushToast(ev.message, 'alert');
          break;
        case 'task-done':
          if (ev.actorId === room.selfPlayerId) {
            audio.playTaskChime();
            if (ev.message) pushToast(ev.message, 'good');
          }
          break;
        case 'sabotage-start':
          audio.playSabotageSiren();
          if (ev.message) pushToast(ev.message, 'alert');
          break;
        case 'sabotage-fixed':
          audio.playTaskChime();
          if (ev.message) pushToast(ev.message, 'good');
          break;
        case 'vent':
          if (ev.actorId === room.selfPlayerId) audio.playVentWhoosh();
          break;
        case 'vote':
          audio.playVoteClick();
          break;
        case 'eject':
          audio.playEjectWhoosh();
          break;
        case 'gameover': {
          const snap = snapshotRef.current;
          audio.playVictory(snap?.winner === 'crewmates');
          break;
        }
      }
    },
    [pushToast, room.selfPlayerId]
  );

  const handleEventRef = useRef(handleEvent);
  handleEventRef.current = handleEvent;

  const sendAction = useCallback(
    (action: ClientActionPacket) => {
      if (room.isHost && simRef.current) {
        simRef.current.applyClientAction(room.selfPlayerId, action);
      } else {
        window.lanforge?.lan?.sendGamePacket(action).catch(() => {});
      }
    },
    [room.isHost, room.selfPlayerId]
  );

  // Pre-render static station canvas ONCE
  useEffect(() => {
    staticMapCanvasRef.current = renderStaticStationCanvas(map);
    fogCanvasRef.current = document.createElement('canvas');
  }, [map]);

  // Host simulation setup & LAN packet listener (depends ONLY on stable primitives)
  useEffect(() => {
    if (room.isHost) {
      const sim = new ShadowSignalSimulation(roomRef.current.players, config, (ev) => {
        handleEventRef.current(ev);
        window.lanforge?.lan?.sendGamePacket(ev).catch(() => {});
      });
      simRef.current = sim;
      const initial = sim.getSnapshot();
      snapshotRef.current = initial;
      setHudSnap(initial);
    }

    const unsub = window.lanforge?.lan?.onGamePacket?.((pkt) => {
      const payload = pkt.payload as ShadowSignalPacket | null;
      if (!payload || typeof payload !== 'object' || !('type' in payload)) return;

      if (room.isHost && simRef.current) {
        if (payload.type === 'ss-input') {
          simRef.current.applyClientInput(pkt.fromId, payload);
        } else if (payload.type === 'ss-action') {
          simRef.current.applyClientAction(pkt.fromId, payload);
        }
      } else {
        if (payload.type === 'ss-snapshot') {
          snapshotRef.current = payload;
        } else if (payload.type === 'ss-event') {
          handleEventRef.current(payload);
        }
      }
    });

    return () => {
      unsub?.();
      simRef.current = null;
    };
  }, [
    room.roomId,
    room.mode,
    room.isHost,
    room.selfPlayerId,
    impostorsSetting,
    killCooldownSetting,
    discussionTimeSetting,
    config
  ]);

  // Keep host lobby roster synced when players disconnect/rejoin without resetting simulation
  useEffect(() => {
    if (room.isHost) {
      simRef.current?.updateLobbyPlayers(room.players);
    }
  }, [room.isHost, room.players]);

  // Compute contextual actions for local player
  const getSelfContext = useCallback(
    (snap: SnapshotPacket | null) => {
      if (!snap) {
        return {
          self: null as SnapshotPlayer | null,
          nearTask: null as StationMapData['tasks'][number] | null,
          nearLightsPanel: false,
          nearReactorPanel: null as StationMapData['sabotagePanels'][number] | null,
          nearEmergency: false,
          nearBody: null as DeadBody | null,
          nearKillTarget: null as SnapshotPlayer | null,
          nearVent: null as StationMapData['vents'][number] | null,
          currentVent: null as StationMapData['vents'][number] | null
        };
      }
      const self = snap.players.find((p) => p.id === room.selfPlayerId) ?? null;
      if (!self) {
        return {
          self: null,
          nearTask: null,
          nearLightsPanel: false,
          nearReactorPanel: null,
          nearEmergency: false,
          nearBody: null,
          nearKillTarget: null,
          nearVent: null,
          currentVent: null
        };
      }

      const nearTask =
        self.role === 'crewmate'
          ? map.tasks.find(
              (t) =>
                self.assignedTaskIds.includes(t.id) &&
                !self.completedTaskIds.includes(t.id) &&
                Math.hypot(t.x - self.x, t.y - self.y) <= 78
            ) ?? null
          : null;

      const lightsPanel = map.sabotagePanels.find((sp) => sp.type === 'lights');
      const nearLightsPanel =
        self.alive &&
        snap.sabotage.type === 'lights' &&
        Boolean(lightsPanel && Math.hypot(lightsPanel.x - self.x, lightsPanel.y - self.y) <= 82);

      const nearReactorPanel =
        self.alive && snap.sabotage.type === 'reactor'
          ? map.sabotagePanels.find(
              (sp) => sp.type === 'reactor' && Math.hypot(sp.x - self.x, sp.y - self.y) <= 74
            ) ?? null
          : null;

      const eb = map.emergencyButton;
      const nearEmergency =
        self.alive &&
        !self.inVentId &&
        snap.sabotage.type === 'none' &&
        snap.emergencyCooldown <= 0 &&
        self.emergencyUsesLeft > 0 &&
        Math.hypot(eb.x - self.x, eb.y - self.y) <= 94;

      const nearBody =
        self.alive && !self.inVentId
          ? snap.bodies.find((b) => Math.hypot(b.x - self.x, b.y - self.y) <= 112) ?? null
          : null;

      let nearKillTarget: SnapshotPlayer | null = null;
      if (self.alive && self.role === 'impostor' && !self.inVentId && self.killCooldown <= 0) {
        let bestD = 88;
        for (const p of snap.players) {
          if (!p.alive || p.role !== 'crewmate') continue;
          const d = Math.hypot(p.x - self.x, p.y - self.y);
          if (d < bestD) {
            bestD = d;
            nearKillTarget = p;
          }
        }
      }

      const currentVent = self.inVentId
        ? map.vents.find((v) => v.id === self.inVentId) ?? null
        : null;
      const nearVent =
        self.alive && self.role === 'impostor'
          ? map.vents.find((v) => Math.hypot(v.x - self.x, v.y - self.y) <= 68) ?? null
          : null;

      return {
        self,
        nearTask,
        nearLightsPanel,
        nearReactorPanel,
        nearEmergency,
        nearBody,
        nearKillTarget,
        nearVent,
        currentVent
      };
    },
    [map, room.selfPlayerId]
  );

  const handleUseAction = useCallback(() => {
    const snap = snapshotRef.current;
    if (!snap || snap.phase !== 'playing') return;
    const ctx = getSelfContext(snap);
    if (!ctx.self) return;

    if (ctx.nearLightsPanel) {
      setActiveMiniTask({ mode: 'fix-lights', title: 'Electrical — Restore Lights' });
      return;
    }
    if (ctx.nearTask) {
      setActiveMiniTask({
        mode: ctx.nearTask.kind,
        title: ctx.nearTask.label,
        taskId: ctx.nearTask.id
      });
      return;
    }
    if (ctx.nearEmergency) {
      sendAction({ type: 'ss-action', action: 'emergency' });
      return;
    }
  }, [getSelfContext, sendAction]);

  // Keyboard & window.blur handling
  useEffect(() => {
    const clearKeys = () => {
      keysRef.current.clear();
      holdingReactorRef.current = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const snap = snapshotRef.current;
      if (e.code === 'KeyM') {
        e.preventDefault();
        setShowMinimap((v) => !v);
        return;
      }

      if (activeMiniTaskRef.current || !snap || snap.phase !== 'playing') return;

      keysRef.current.add(e.code);

      if (e.repeat) return;

      const ctx = getSelfContext(snap);
      if (e.code === 'KeyE') {
        e.preventDefault();
        if (ctx.nearReactorPanel) {
          holdingReactorRef.current = ctx.nearReactorPanel.id;
        } else {
          handleUseAction();
        }
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        if (ctx.nearBody) sendAction({ type: 'ss-action', action: 'report' });
      } else if (e.code === 'KeyQ' || e.code === 'Space') {
        e.preventDefault();
        if (ctx.nearKillTarget) {
          sendAction({ type: 'ss-action', action: 'kill', targetId: ctx.nearKillTarget.id });
        }
      } else if (e.code === 'KeyV') {
        e.preventDefault();
        if (ctx.currentVent || ctx.nearVent) {
          sendAction({ type: 'ss-action', action: 'vent-toggle' });
        }
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        if (ctx.self?.alive && ctx.self.role === 'impostor') {
          setShowSabotageMenu((v) => !v);
        }
      } else if (e.code === 'Digit1' || e.code === 'Digit2') {
        if (ctx.currentVent) {
          const idx = e.code === 'Digit1' ? 0 : 1;
          const destId = ctx.currentVent.links[idx];
          if (destId) sendAction({ type: 'ss-action', action: 'vent-move', ventId: destId });
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      if (e.code === 'KeyE') {
        holdingReactorRef.current = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden) clearKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [getSelfContext, handleUseAction, sendAction]);

  // Main 60 FPS loop: host simulation + 20Hz snapshot broadcast + 12Hz HUD sync + Canvas render
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastSnapshotSend = 0;
    let lastHudSync = 0;
    let lastInputSend = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // 1. Gather local input
      const keys = keysRef.current;
      let dx = 0;
      let dy = 0;
      if (!activeMiniTaskRef.current && snapshotRef.current?.phase === 'playing') {
        if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
        if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
      }

      const inputPacket: ClientInputPacket = {
        type: 'ss-input',
        dx,
        dy,
        holdingReactorPanelId: holdingReactorRef.current
      };

      // 2. Step host simulation OR send client input at 20Hz
      if (room.isHost && simRef.current) {
        simRef.current.applyClientInput(room.selfPlayerId, inputPacket);
        simRef.current.step(dt);
        const snap = simRef.current.getSnapshot();
        snapshotRef.current = snap;

        if (now - lastSnapshotSend >= 50) {
          lastSnapshotSend = now;
          window.lanforge?.lan?.sendGamePacket(snap).catch(() => {});
        }
      } else if (now - lastInputSend >= 50) {
        lastInputSend = now;
        window.lanforge?.lan?.sendGamePacket(inputPacket).catch(() => {});
      }

      // 3. Throttled React HUD update (<= 12Hz -> every 85ms)
      if (now - lastHudSync >= 85 && snapshotRef.current) {
        lastHudSync = now;
        setHudSnap(snapshotRef.current);
        if (snapshotRef.current.sabotage.type === 'reactor') {
          audioRef.current?.playSabotageSiren();
        }
      }

      // 4. Interpolate positions & Render 60 FPS Canvas
      const snap = snapshotRef.current;
      const canvas = canvasRef.current;
      const staticCanvas = staticMapCanvasRef.current;
      const fogCanvas = fogCanvasRef.current;
      if (snap && canvas && staticCanvas && fogCanvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.floor(rect.width * dpr));
        const targetH = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
          fogCanvas.width = targetW;
          fogCanvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        const fogCtx = fogCanvas.getContext('2d');
        if (ctx && fogCtx) {
          const vw = rect.width;
          const vh = rect.height;

          // Update interpolation map
          const interp = interpRef.current;
          const blend = Math.min(1, dt * 16);
          for (const p of snap.players) {
            const cur = interp.get(p.id);
            if (!cur || Math.hypot(p.x - cur.x, p.y - cur.y) > 220) {
              interp.set(p.id, { x: p.x, y: p.y, walkPhase: p.walkPhase, facing: p.facing });
            } else {
              cur.x += (p.x - cur.x) * blend;
              cur.y += (p.y - cur.y) * blend;
              cur.walkPhase = p.walkPhase;
              cur.facing = p.facing;
            }
          }

          const self = snap.players.find((p) => p.id === room.selfPlayerId) ?? snap.players[0];
          const selfPos = self ? interp.get(self.id) ?? { x: self.x, y: self.y } : { x: 1100, y: 320 };

          const camX = selfPos.x - vw / 2;
          const camY = selfPos.y - vh / 2;

          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.fillStyle = '#050811';
          ctx.fillRect(0, 0, vw, vh);

          ctx.translate(-camX, -camY);

          // Blit pre-rendered static orbital station (zero per-frame wall redraw!)
          ctx.drawImage(staticCanvas, 0, 0);

          const pulse = 0.55 + 0.45 * Math.sin(now * 0.006);

          // Highlight assigned tasks for local crewmate/ghost
          if (self && self.role === 'crewmate') {
            for (const tid of self.assignedTaskIds) {
              if (self.completedTaskIds.includes(tid)) continue;
              const t = map.tasks.find((ts) => ts.id === tid);
              if (!t) continue;
              ctx.strokeStyle = `rgba(250, 204, 21, ${0.45 + pulse * 0.5})`;
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.arc(t.x, t.y, 24 + pulse * 4, 0, Math.PI * 2);
              ctx.stroke();

              ctx.fillStyle = '#FACC15';
              ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText('TASK', t.x, t.y - 24);
            }
          }

          // Highlight active sabotage panels
          if (snap.sabotage.type !== 'none') {
            for (const sp of map.sabotagePanels) {
              if (sp.type !== snap.sabotage.type) continue;
              const color = sp.type === 'lights' ? '#FACC15' : '#FB7185';
              ctx.strokeStyle = color;
              ctx.lineWidth = 3.5;
              ctx.beginPath();
              ctx.arc(sp.x, sp.y, 26 + pulse * 8, 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          // Highlight vents for local impostor
          if (self && self.alive && self.role === 'impostor') {
            for (const v of map.vents) {
              ctx.strokeStyle =
                self.inVentId === v.id
                  ? '#FB7185'
                  : `rgba(251, 113, 133, ${0.35 + pulse * 0.35})`;
              ctx.lineWidth = 2.5;
              ctx.strokeRect(v.x - 21, v.y - 16, 42, 32);
            }
          }

          // Vision radius calculation
          const isGhost = self ? !self.alive : false;
          const isImpostor = self?.role === 'impostor';
          const lightsOut = snap.sabotage.type === 'lights';
          const visionRadius = isGhost
            ? 640
            : isImpostor
              ? 460
              : lightsOut
                ? 138
                : 350;

          // Draw dead bodies (only if visible in LOS or ghost)
          for (const b of snap.bodies) {
            const dist = Math.hypot(b.x - selfPos.x, b.y - selfPos.y);
            if (
              isGhost ||
              (dist <= visionRadius + 18 &&
                hasLineOfSight(selfPos.x, selfPos.y, b.x, b.y, map.occlusionSegments))
            ) {
              drawDeadBody(ctx, b);
            }
          }

          // Draw players (sorted by Y for clean overlap)
          const sortedPlayers = [...snap.players].sort((a, b) => a.y - b.y);
          for (const p of sortedPlayers) {
            if (p.inVentId && p.id !== self?.id) continue;
            if (!p.alive && !isGhost) continue; // Living players cannot see ghosts

            const pos = interp.get(p.id) ?? { x: p.x, y: p.y, walkPhase: p.walkPhase, facing: p.facing };
            if (p.id !== self?.id && !isGhost) {
              const dist = Math.hypot(pos.x - selfPos.x, pos.y - selfPos.y);
              if (
                dist > visionRadius + 16 ||
                !hasLineOfSight(selfPos.x, selfPos.y, pos.x, pos.y, map.occlusionSegments)
              ) {
                continue;
              }
            }

            const nameColor =
              isImpostor && p.role === 'impostor'
                ? '#FB7185'
                : p.id === self?.id
                  ? '#38BDF8'
                  : '#f1f5f9';

            if (!p.inVentId) {
              drawSpaceman(
                ctx,
                pos.x,
                pos.y,
                p.color,
                pos.facing,
                pos.walkPhase,
                p.alive,
                p.name,
                nameColor,
                p.id === self?.id
              );
            }
          }

          ctx.restore();

          // 5. Line-of-Sight Fog-of-War overlay (living players only)
          if (!isGhost && self) {
            const poly = computeVisibilityPolygon(
              selfPos.x,
              selfPos.y,
              visionRadius,
              map.occlusionSegments
            );

            fogCtx.save();
            fogCtx.setTransform(1, 0, 0, 1, 0, 0);
            fogCtx.clearRect(0, 0, fogCanvas.width, fogCanvas.height);
            fogCtx.scale(dpr, dpr);

            fogCtx.fillStyle = lightsOut ? 'rgba(2, 4, 10, 0.96)' : 'rgba(4, 7, 15, 0.84)';
            fogCtx.fillRect(0, 0, vw, vh);

            if (poly.length >= 3) {
              fogCtx.globalCompositeOperation = 'destination-out';
              const sx = selfPos.x - camX;
              const sy = selfPos.y - camY;
              const grad = fogCtx.createRadialGradient(sx, sy, visionRadius * 0.45, sx, sy, visionRadius);
              grad.addColorStop(0, 'rgba(0,0,0,1)');
              grad.addColorStop(0.82, 'rgba(0,0,0,0.92)');
              grad.addColorStop(1, 'rgba(0,0,0,0)');

              fogCtx.fillStyle = grad;
              fogCtx.beginPath();
              fogCtx.moveTo(poly[0].x - camX, poly[0].y - camY);
              for (let i = 1; i < poly.length; i++) {
                fogCtx.lineTo(poly[i].x - camX, poly[i].y - camY);
              }
              fogCtx.closePath();
              fogCtx.fill();
            }
            fogCtx.restore();

            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(fogCanvas, 0, 0);
            ctx.restore();
          }

          // 6. Directional Objective Pointer (nearest sabotage or assigned task)
          if (self && snap.phase === 'playing') {
            let targetPt: { x: number; y: number; color: string; label: string } | null = null;
            if (snap.sabotage.type !== 'none') {
              const panels = map.sabotagePanels.filter((sp) => sp.type === snap.sabotage.type);
              if (panels.length > 0) {
                const nearest = panels.sort(
                  (a, b) =>
                    Math.hypot(a.x - selfPos.x, a.y - selfPos.y) -
                    Math.hypot(b.x - selfPos.x, b.y - selfPos.y)
                )[0];
                targetPt = {
                  x: nearest.x,
                  y: nearest.y,
                  color: snap.sabotage.type === 'lights' ? '#FACC15' : '#FB7185',
                  label: snap.sabotage.type === 'lights' ? 'LIGHTS' : 'REACTOR'
                };
              }
            } else if (self.role === 'crewmate') {
              const rem = self.assignedTaskIds
                .filter((id) => !self.completedTaskIds.includes(id))
                .map((id) => map.tasks.find((t) => t.id === id))
                .filter((t): t is NonNullable<typeof t> => Boolean(t));
              if (rem.length > 0) {
                const nearest = rem.sort(
                  (a, b) =>
                    Math.hypot(a.x - selfPos.x, a.y - selfPos.y) -
                    Math.hypot(b.x - selfPos.x, b.y - selfPos.y)
                )[0];
                targetPt = { x: nearest.x, y: nearest.y, color: '#38BDF8', label: 'TASK' };
              }
            }

            if (targetPt) {
              const d = Math.hypot(targetPt.x - selfPos.x, targetPt.y - selfPos.y);
              if (d > 140) {
                const ang = Math.atan2(targetPt.y - selfPos.y, targetPt.x - selfPos.x);
                const px = vw / 2 + Math.cos(ang) * 76;
                const py = vh / 2 + Math.sin(ang) * 76;
                ctx.save();
                ctx.scale(dpr, dpr);
                ctx.translate(px, py);
                ctx.rotate(ang);
                ctx.fillStyle = targetPt.color;
                ctx.beginPath();
                ctx.moveTo(10, 0);
                ctx.lineTo(-6, -6);
                ctx.lineTo(-3, 0);
                ctx.lineTo(-6, 6);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
              }
            }
          }

          // 7. Reactor Meltdown red screen edge pulse
          if (snap.sabotage.type === 'reactor' && snap.phase === 'playing') {
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.strokeStyle = `rgba(251, 113, 133, ${0.22 + pulse * 0.35})`;
            ctx.lineWidth = 14;
            ctx.strokeRect(0, 0, vw, vh);
            ctx.restore();
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [map, room.isHost, room.selfPlayerId]);

  const selfCtx = useMemo(() => getSelfContext(hudSnap), [getSelfContext, hudSnap]);
  const self = selfCtx.self;
  const currentRoomName = self ? getRoomNameAt(map, self.x, self.y) : 'BRIDGE';
  const taskPct =
    hudSnap && hudSnap.taskTotal > 0
      ? Math.round((hudSnap.taskCompleted / hudSnap.taskTotal) * 100)
      : 0;

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioRef.current?.setMuted(next);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    sendAction({ type: 'ss-action', action: 'chat', text: trimmed });
    setChatText('');
  };

  return (
    <div className="ss-root">
      <canvas ref={canvasRef} className="ss-canvas" />

      {/* TOP HUD BAR */}
      <header className="ss-topbar">
        <div className="ss-topbar-left">
          <button type="button" className="ss-chip-btn" onClick={onExitToLobby} title="Back to Lobby">
            <ArrowLeft size={15} />
            <span>Lobby</span>
          </button>
          <div className="ss-taskbar-wrap">
            <div className="ss-taskbar-label">
              <span>STATION TASKS</span>
              <strong>
                {hudSnap?.taskCompleted ?? 0}/{hudSnap?.taskTotal ?? 0} ({taskPct}%)
              </strong>
            </div>
            <div className="ss-taskbar-track">
              <div className="ss-taskbar-fill" style={{ width: `${taskPct}%` }} />
            </div>
          </div>
        </div>

        <div className="ss-topbar-center">
          <div className="ss-room-pill">{currentRoomName}</div>
          {self && (
            <div
              className={`ss-role-pill ${
                !self.alive
                  ? 'is-ghost'
                  : self.role === 'impostor'
                    ? 'is-impostor'
                    : 'is-crewmate'
              }`}
            >
              {!self.alive ? (
                <>
                  <Skull size={14} /> GHOST ({self.role.toUpperCase()})
                </>
              ) : self.role === 'impostor' ? (
                <>
                  <Flame size={14} /> IMPOSTOR
                </>
              ) : (
                <>
                  <Shield size={14} /> CREWMATE
                </>
              )}
            </div>
          )}
        </div>

        <div className="ss-topbar-right">
          <button
            type="button"
            className={`ss-chip-btn ${showMinimap ? 'is-active' : ''}`}
            onClick={() => setShowMinimap((v) => !v)}
            title="Toggle Minimap (M)"
          >
            <MapIcon size={15} />
            <span>Map [M]</span>
          </button>
          <button type="button" className="ss-chip-btn" onClick={handleToggleMute} title="Mute Audio">
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button type="button" className="ss-chip-btn is-danger" onClick={onLeaveRoom} title="Leave Room">
            <LogOut size={15} />
          </button>
        </div>
      </header>

      {/* ACTIVE SABOTAGE ALERT BANNER */}
      {hudSnap && hudSnap.phase === 'playing' && hudSnap.sabotage.type !== 'none' && (
        <div className="ss-sabotage-banner">
          <AlertTriangle size={18} />
          {hudSnap.sabotage.type === 'lights' ? (
            <span>LIGHTS SABOTAGED — Crewmate vision reduced! Fix breaker panel in ELECTRICAL.</span>
          ) : (
            <span>
              REACTOR MELTDOWN IN <strong>{Math.ceil(hudSnap.sabotage.timer)}s</strong> — Hold
              Reactor clamps in REACTOR!{' '}
              {hudSnap.sabotage.reactorHoldProgress > 0 &&
                `(${Math.round(hudSnap.sabotage.reactorHoldProgress * 100)}% stabilized)`}
            </span>
          )}
        </div>
      )}

      {/* LEFT SIDEBAR: TASK LIST / IMPOSTOR INTEL */}
      {hudSnap && hudSnap.phase === 'playing' && self && (
        <aside className="ss-side-panel">
          {self.role === 'crewmate' ? (
            <>
              <div className="ss-side-title">
                <CheckCircle2 size={14} /> YOUR TASKS {!self.alive && '(GHOST)'}
              </div>
              <ul className="ss-task-list">
                {self.assignedTaskIds.map((tid) => {
                  const st = map.tasks.find((t) => t.id === tid);
                  if (!st) return null;
                  const done = self.completedTaskIds.includes(tid);
                  const roomObj = map.rooms.find((r) => r.id === st.roomId);
                  return (
                    <li key={tid} className={done ? 'is-done' : ''}>
                      <span className="ss-task-check">{done ? '✓' : '○'}</span>
                      <div>
                        <div className="ss-task-name">{st.label}</div>
                        <div className="ss-task-room">{roomObj?.name ?? st.roomId}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <>
              <div className="ss-side-title is-imp">
                <Flame size={14} /> IMPOSTOR DIRECTIVE
              </div>
              <p className="ss-side-note">
                Sabotage Lights or Reactor <strong>[F]</strong>, slip through vents{' '}
                <strong>[V]</strong>, and eliminate isolated crewmates <strong>[Q]</strong>.
              </p>
              <div className="ss-ally-list">
                <span>ALLIES:</span>
                {hudSnap.players
                  .filter((p) => p.role === 'impostor')
                  .map((p) => (
                    <span key={p.id} className="ss-ally-tag" style={{ borderColor: p.color }}>
                      {p.name}
                    </span>
                  ))}
              </div>
            </>
          )}
        </aside>
      )}

      {/* TOAST FEED */}
      <div className="ss-toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`ss-toast is-${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>

      {/* VENT TRAVEL BAR (WHEN INSIDE VENT) */}
      {hudSnap?.phase === 'playing' && selfCtx.currentVent && (
        <div className="ss-vent-bar">
          <span className="ss-vent-title">
            <Wind size={15} /> VENT NETWORK — JUMP TO:
          </span>
          {selfCtx.currentVent.links.map((vid, idx) => {
            const dest = map.vents.find((v) => v.id === vid);
            const roomObj = map.rooms.find((r) => r.id === dest?.roomId);
            return (
              <button
                key={vid}
                type="button"
                className="ss-vent-dest-btn"
                onClick={() => sendAction({ type: 'ss-action', action: 'vent-move', ventId: vid })}
              >
                [{idx + 1}] {roomObj?.name ?? vid}
              </button>
            );
          })}
          <button
            type="button"
            className="ss-vent-exit-btn"
            onClick={() => sendAction({ type: 'ss-action', action: 'vent-toggle' })}
          >
            [V] EXIT VENT
          </button>
        </div>
      )}

      {/* SABOTAGE POPUP MENU (IMPOSTOR) */}
      {showSabotageMenu && hudSnap?.phase === 'playing' && self?.alive && self.role === 'impostor' && (
        <div className="ss-sabotage-menu">
          <div className="ss-sab-menu-title">TRIGGER SABOTAGE</div>
          <button
            type="button"
            className="ss-sab-opt"
            disabled={hudSnap.sabotage.type !== 'none' || hudSnap.sabotage.cooldown > 0}
            onClick={() => {
              sendAction({ type: 'ss-action', action: 'sabotage', sabotageType: 'lights' });
              setShowSabotageMenu(false);
            }}
          >
            <LightbulbOff size={16} />
            <div>
              <strong>Lights Out</strong>
              <span>Shrinks crewmate vision</span>
            </div>
          </button>
          <button
            type="button"
            className="ss-sab-opt is-reactor"
            disabled={hudSnap.sabotage.type !== 'none' || hudSnap.sabotage.cooldown > 0}
            onClick={() => {
              sendAction({ type: 'ss-action', action: 'sabotage', sabotageType: 'reactor' });
              setShowSabotageMenu(false);
            }}
          >
            <AlertTriangle size={16} />
            <div>
              <strong>Reactor Meltdown</strong>
              <span>30s critical countdown</span>
            </div>
          </button>
        </div>
      )}

      {/* BOTTOM-RIGHT ACTION DOCK */}
      {hudSnap && hudSnap.phase === 'playing' && self && (
        <div className="ss-action-dock">
          {selfCtx.nearReactorPanel ? (
            <button
              type="button"
              className="ss-act-btn is-alert"
              onMouseDown={() => {
                holdingReactorRef.current = selfCtx.nearReactorPanel!.id;
              }}
              onMouseUp={() => {
                holdingReactorRef.current = null;
              }}
              onMouseLeave={() => {
                holdingReactorRef.current = null;
              }}
            >
              <AlertTriangle size={18} />
              <span>HOLD [E] STABILIZE</span>
            </button>
          ) : (
            <button
              type="button"
              className={`ss-act-btn ${
                selfCtx.nearTask || selfCtx.nearLightsPanel || selfCtx.nearEmergency ? 'is-ready' : ''
              }`}
              disabled={!selfCtx.nearTask && !selfCtx.nearLightsPanel && !selfCtx.nearEmergency}
              onClick={handleUseAction}
            >
              <Sparkles size={18} />
              <span>
                {selfCtx.nearLightsPanel
                  ? 'FIX LIGHTS [E]'
                  : selfCtx.nearTask
                    ? 'TASK [E]'
                    : selfCtx.nearEmergency
                      ? 'MEETING [E]'
                      : 'USE [E]'}
              </span>
            </button>
          )}

          {self.alive && (
            <button
              type="button"
              className={`ss-act-btn ${selfCtx.nearBody ? 'is-alert' : ''}`}
              disabled={!selfCtx.nearBody}
              onClick={() => sendAction({ type: 'ss-action', action: 'report' })}
            >
              <Radio size={18} />
              <span>REPORT [R]</span>
            </button>
          )}

          {self.alive && self.role === 'impostor' && (
            <>
              <button
                type="button"
                className={`ss-act-btn ${selfCtx.nearKillTarget ? 'is-kill' : ''}`}
                disabled={!selfCtx.nearKillTarget}
                onClick={() =>
                  selfCtx.nearKillTarget &&
                  sendAction({
                    type: 'ss-action',
                    action: 'kill',
                    targetId: selfCtx.nearKillTarget.id
                  })
                }
              >
                <Skull size={18} />
                <span>
                  {self.killCooldown > 0
                    ? `KILL (${Math.ceil(self.killCooldown)}s)`
                    : 'ELIMINATE [Q]'}
                </span>
              </button>

              <button
                type="button"
                className={`ss-act-btn ${selfCtx.nearVent || selfCtx.currentVent ? 'is-ready' : ''}`}
                disabled={!selfCtx.nearVent && !selfCtx.currentVent}
                onClick={() => sendAction({ type: 'ss-action', action: 'vent-toggle' })}
              >
                <Wind size={18} />
                <span>{selfCtx.currentVent ? 'EXIT VENT [V]' : 'VENT [V]'}</span>
              </button>

              <button
                type="button"
                className={`ss-act-btn ${
                  hudSnap.sabotage.type === 'none' && hudSnap.sabotage.cooldown <= 0
                    ? 'is-sabotage'
                    : ''
                }`}
                onClick={() => setShowSabotageMenu((v) => !v)}
              >
                <Flame size={18} />
                <span>
                  {hudSnap.sabotage.cooldown > 0 && hudSnap.sabotage.type === 'none'
                    ? `SAB (${Math.ceil(hudSnap.sabotage.cooldown)}s)`
                    : 'SABOTAGE [F]'}
                </span>
              </button>
            </>
          )}
        </div>
      )}

      {/* MINIMAP OVERLAY */}
      {showMinimap && hudSnap && (
        <div className="ss-minimap">
          <div className="ss-minimap-title">ORBITAL STATION MAP</div>
          <svg viewBox={`0 0 ${map.width} ${map.height}`} className="ss-minimap-svg">
            {map.corridors.map((c, i) => (
              <rect key={`c-${i}`} x={c.x} y={c.y} width={c.w} height={c.h} fill="#1e293b" />
            ))}
            {map.rooms.map((r) => (
              <g key={r.id}>
                <rect
                  x={r.rect.x}
                  y={r.rect.y}
                  width={r.rect.w}
                  height={r.rect.h}
                  fill="#0f172a"
                  stroke={r.accentColor}
                  strokeWidth={10}
                />
                <text
                  x={r.labelX}
                  y={r.rect.y + r.rect.h / 2 + 16}
                  textAnchor="middle"
                  fill="#cbd5e1"
                  fontSize="58"
                  fontWeight="700"
                >
                  {r.name}
                </text>
              </g>
            ))}
            {/* Assigned Tasks */}
            {self?.role === 'crewmate' &&
              self.assignedTaskIds
                .filter((id) => !self.completedTaskIds.includes(id))
                .map((id) => {
                  const t = map.tasks.find((ts) => ts.id === id);
                  if (!t) return null;
                  return <circle key={id} cx={t.x} cy={t.y} r={34} fill="#FACC15" />;
                })}
            {/* Active Sabotage */}
            {hudSnap.sabotage.type !== 'none' &&
              map.sabotagePanels
                .filter((sp) => sp.type === hudSnap.sabotage.type)
                .map((sp) => (
                  <circle key={sp.id} cx={sp.x} cy={sp.y} r={42} fill="#FB7185" />
                ))}
            {/* Self position */}
            {self && (
              <circle
                cx={self.x}
                cy={self.y}
                r={36}
                fill={self.color}
                stroke="#ffffff"
                strokeWidth={12}
              />
            )}
          </svg>
        </div>
      )}

      {/* INTERACTIVE MINI-TASK MODAL */}
      {activeMiniTask && (
        <MiniTaskModal
          mode={activeMiniTask.mode}
          title={activeMiniTask.title}
          onClickSound={() => audioRef.current?.playTaskClick()}
          onClose={() => setActiveMiniTask(null)}
          onComplete={() => {
            if (activeMiniTask.mode === 'fix-lights') {
              sendAction({ type: 'ss-action', action: 'fix-lights' });
            } else if (activeMiniTask.taskId) {
              sendAction({
                type: 'ss-action',
                action: 'complete-task',
                taskId: activeMiniTask.taskId
              });
            }
            setActiveMiniTask(null);
          }}
        />
      )}

      {/* ROLE REVEAL OVERLAY */}
      {hudSnap?.phase === 'role-reveal' && self && (
        <div className="ss-fullscreen-overlay">
          <div className={`ss-reveal-card ${self.role === 'impostor' ? 'is-imp' : 'is-crew'}`}>
            <div className="ss-reveal-eyebrow">SHADOW SIGNAL • {config.mode.toUpperCase()}</div>
            <h1 className="ss-reveal-role">
              {self.role === 'impostor' ? 'IMPOSTOR' : 'CREWMATE'}
            </h1>
            <p className="ss-reveal-desc">
              {self.role === 'impostor'
                ? 'Sabotage systems, use vents, and eliminate the crew without getting caught.'
                : 'Complete your station tasks and vote out the hidden Impostor(s) before it is too late.'}
            </p>
            <div className="ss-reveal-sub">
              {hudSnap.players.filter((p) => p.role === 'impostor').length} Impostor(s) aboard •{' '}
              {hudSnap.players.length} Crew Total
            </div>
          </div>
        </div>
      )}

      {/* EMERGENCY MEETING & VOTING OVERLAY */}
      {hudSnap?.phase === 'meeting' && hudSnap.meeting && (
        <div className="ss-fullscreen-overlay">
          <div className="ss-meeting-panel">
            <div className="ss-meeting-header">
              <div>
                <div className="ss-meeting-eyebrow">
                  {hudSnap.meeting.reason === 'body' ? 'DEAD BODY REPORTED' : 'EMERGENCY MEETING'}
                </div>
                <h2>
                  {hudSnap.meeting.reason === 'body'
                    ? `${hudSnap.meeting.victimName} found in ${hudSnap.meeting.roomName}`
                    : `Called by ${hudSnap.meeting.callerName}`}
                </h2>
              </div>
              <div className="ss-meeting-timer">
                {hudSnap.meeting.votingLocked ? 'TALLYING...' : `${Math.ceil(hudSnap.meeting.timeLeft)}s`}
              </div>
            </div>

            <div className="ss-meeting-grid">
              {/* Vote Cards */}
              <div className="ss-vote-col">
                <div className="ss-vote-cards">
                  {hudSnap.players.map((p) => {
                    const hasVoted = Boolean(hudSnap.meeting!.votes[p.id]);
                    const myVote = self ? hudSnap.meeting!.votes[self.id] : undefined;
                    const votersForThis = hudSnap.meeting!.votingLocked
                      ? Object.entries(hudSnap.meeting!.votes)
                          .filter(([, target]) => target === p.id)
                          .map(([vid]) => hudSnap.players.find((pl) => pl.id === vid))
                          .filter((x): x is SnapshotPlayer => Boolean(x))
                      : [];
                    const canVoteThis =
                      Boolean(self?.alive) &&
                      p.alive &&
                      !myVote &&
                      !hudSnap.meeting!.votingLocked;

                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!canVoteThis}
                        onClick={() => sendAction({ type: 'ss-action', action: 'vote', targetId: p.id })}
                        className={`ss-vote-card ${!p.alive ? 'is-dead' : ''} ${
                          myVote === p.id ? 'is-picked' : ''
                        }`}
                      >
                        <span className="ss-avatar-dot" style={{ backgroundColor: p.color }} />
                        <div className="ss-vote-meta">
                          <div className="ss-vote-name">
                            {p.name} {p.id === self?.id && '(YOU)'}
                          </div>
                          <div className="ss-vote-sub">
                            {!p.alive ? 'ELIMINATED' : hasVoted ? 'VOTED ✓' : 'THINKING...'}
                          </div>
                        </div>
                        {votersForThis.length > 0 && (
                          <div className="ss-vote-pips">
                            {votersForThis.map((v) => (
                              <span
                                key={v.id}
                                className="ss-vote-pip"
                                style={{ backgroundColor: v.color }}
                                title={v.name}
                              />
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="ss-skip-row">
                  <button
                    type="button"
                    className={`ss-skip-btn ${
                      self && hudSnap.meeting.votes[self.id] === 'skip' ? 'is-picked' : ''
                    }`}
                    disabled={
                      !self?.alive ||
                      Boolean(self && hudSnap.meeting.votes[self.id]) ||
                      hudSnap.meeting.votingLocked
                    }
                    onClick={() => sendAction({ type: 'ss-action', action: 'vote', targetId: 'skip' })}
                  >
                    SKIP VOTE
                  </button>
                  {!self?.alive && <span className="ss-ghost-note">Ghosts cannot vote or chat.</span>}
                </div>
              </div>

              {/* Live Meeting Chat */}
              <div className="ss-chat-col">
                <div className="ss-chat-title">
                  <MessageSquare size={15} /> LIVE DISCUSSION
                </div>
                <div className="ss-chat-log">
                  {hudSnap.meeting.chat.map((c) => (
                    <div key={c.id} className={`ss-chat-msg ${c.system ? 'is-sys' : ''}`}>
                      <strong style={{ color: c.senderColor }}>{c.senderName}: </strong>
                      <span>{c.text}</span>
                    </div>
                  ))}
                </div>
                <form className="ss-chat-form" onSubmit={handleSendChat}>
                  <input
                    type="text"
                    value={chatText}
                    disabled={!self?.alive}
                    placeholder={self?.alive ? 'Share alibi or accuse...' : 'Ghosts cannot chat'}
                    onChange={(e) => setChatText(e.target.value)}
                    maxLength={140}
                  />
                  <button type="submit" disabled={!self?.alive || !chatText.trim()}>
                    <Send size={15} />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EJECTION OVERLAY */}
      {hudSnap?.phase === 'ejection' && hudSnap.ejection && (
        <div className="ss-fullscreen-overlay">
          <div className="ss-eject-card">
            {hudSnap.ejection.ejectedColor && (
              <div
                className="ss-eject-suit"
                style={{ backgroundColor: hudSnap.ejection.ejectedColor }}
              />
            )}
            <h2>{hudSnap.ejection.reasonText}</h2>
            <p>
              {hudSnap.ejection.impostorsRemaining} Impostor
              {hudSnap.ejection.impostorsRemaining === 1 ? '' : 's'} remaining.
            </p>
          </div>
        </div>
      )}

      {/* GAME OVER OVERLAY */}
      {hudSnap?.phase === 'gameover' && (
        <div className="ss-fullscreen-overlay">
          <div
            className={`ss-gameover-card ${
              hudSnap.winner === 'crewmates' ? 'is-crew' : 'is-imp'
            }`}
          >
            <div className="ss-reveal-eyebrow">MISSION COMPLETE</div>
            <h1>{hudSnap.winner === 'crewmates' ? 'CREWMATES WIN' : 'IMPOSTORS WIN'}</h1>
            <p className="ss-gameover-reason">{hudSnap.winReason}</p>

            <div className="ss-roster-reveal">
              {hudSnap.players.map((p) => (
                <div
                  key={p.id}
                  className={`ss-roster-pill ${p.role === 'impostor' ? 'is-imp' : ''}`}
                >
                  <span className="ss-avatar-dot" style={{ backgroundColor: p.color }} />
                  <span>{p.name}</span>
                  <em>{p.role === 'impostor' ? 'IMPOSTOR' : p.alive ? 'ALIVE' : 'GHOST'}</em>
                </div>
              ))}
            </div>

            <div className="ss-gameover-actions">
              {room.isHost && (
                <button
                  type="button"
                  className="ss-primary-btn"
                  onClick={() => sendAction({ type: 'ss-action', action: 'restart' })}
                >
                  <RotateCcw size={16} /> Play Again
                </button>
              )}
              <button type="button" className="ss-secondary-btn" onClick={onExitToLobby}>
                <ArrowLeft size={16} /> Back to Lobby
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
