import { HEX_CORNERS, HEX_TILES, TILES_PER_LAYER, getTileIndexAtWorld } from './hexGrid';
import {
  DIVE_COOLDOWN,
  HEX_SIZE,
  ISO_Y_SCALE,
  LAYER_COUNT,
  LAYER_PALETTES,
  PLAYER_RADIUS,
  type FxEvent,
  type NetLaserState,
  type NetPlayerState,
  type SkyFallSnapshot
} from './types';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  layer: number;
}

interface FallingTile {
  x: number;
  y: number;
  layer: number;
  age: number;
  maxAge: number;
  spin: number;
}

interface AmbientStar {
  x: number; // normalized -1..1
  y: number; // normalized -1..1
  r: number;
  speed: number;
  alpha: number;
}

export interface SkyFallVfxState {
  particles: Particle[];
  fallingTiles: FallingTile[];
  stars: AmbientStar[];
  camX: number;
  camY: number;
  shake: number;
  layerFlash: number;
  lastViewLayer: number;
  time: number;
}

const HEX_EXTRUDE_H = 11;

export function createVfxState(): SkyFallVfxState {
  const stars: AmbientStar[] = [];
  for (let i = 0; i < 64; i++) {
    stars.push({
      x: ((i * 73.13) % 200) / 100 - 1,
      y: ((i * 41.79) % 200) / 100 - 1,
      r: 1 + (i % 3) * 0.7,
      speed: 0.015 + (i % 5) * 0.008,
      alpha: 0.14 + (i % 4) * 0.09
    });
  }
  return {
    particles: [],
    fallingTiles: [],
    stars,
    camX: 0,
    camY: 0,
    shake: 0,
    layerFlash: 0,
    lastViewLayer: LAYER_COUNT - 1,
    time: 0
  };
}

export function ingestFxEvents(vfx: SkyFallVfxState, events: FxEvent[]): void {
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.type === 'tileDrop') {
      if (vfx.fallingTiles.length < 90) {
        vfx.fallingTiles.push({
          x: ev.x,
          y: ev.y,
          layer: ev.layer,
          age: 0,
          maxAge: 0.46,
          spin: ((ev.tileIdx ?? 1) % 2 === 0 ? 1 : -1) * 0.45
        });
      }
      continue;
    }

    if (ev.type === 'bump' || ev.type === 'laserHit' || ev.type === 'elim') {
      vfx.shake = Math.min(11, vfx.shake + (ev.type === 'elim' ? 7 : 5));
    }

    const count =
      ev.type === 'elim'
        ? 22
        : ev.type === 'bump' || ev.type === 'laserHit'
          ? 14
          : ev.type === 'dive'
            ? 10
            : 7;

    const baseColor = ev.color || '#38BDF8';
    for (let k = 0; k < count; k++) {
      if (vfx.particles.length >= 220) break;
      const ang = (Math.PI * 2 * k) / count + Math.random() * 0.5;
      const spd =
        ev.type === 'elim'
          ? 90 + Math.random() * 190
          : ev.type === 'bump' || ev.type === 'laserHit'
            ? 80 + Math.random() * 150
            : 45 + Math.random() * 85;
      vfx.particles.push({
        x: ev.x,
        y: ev.y,
        z: ev.z,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 60 + Math.random() * 140,
        size: ev.type === 'elim' ? 3.5 + Math.random() * 3.5 : 2.5 + Math.random() * 2.5,
        color: k % 3 === 0 ? '#FFFFFF' : baseColor,
        alpha: 1,
        life: 0,
        maxLife: ev.type === 'elim' ? 0.65 : 0.36 + Math.random() * 0.16,
        layer: ev.layer
      });
    }
  }
}

export function stepVfx(vfx: SkyFallVfxState, dt: number): void {
  const cdt = Math.min(0.05, dt);
  vfx.time += cdt;
  vfx.shake = Math.max(0, vfx.shake - cdt * 26);
  vfx.layerFlash = Math.max(0, vfx.layerFlash - cdt * 2.4);

  for (let i = vfx.particles.length - 1; i >= 0; i--) {
    const p = vfx.particles[i];
    p.life += cdt;
    if (p.life >= p.maxLife) {
      vfx.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * cdt;
    p.y += p.vy * cdt;
    p.vz -= 420 * cdt;
    p.z += p.vz * cdt;
    p.alpha = 1 - p.life / p.maxLife;
  }

  for (let i = vfx.fallingTiles.length - 1; i >= 0; i--) {
    const ft = vfx.fallingTiles[i];
    ft.age += cdt;
    if (ft.age >= ft.maxAge) {
      vfx.fallingTiles.splice(i, 1);
    }
  }

  for (let i = 0; i < vfx.stars.length; i++) {
    const s = vfx.stars[i];
    s.y -= s.speed * cdt;
    if (s.y < -1.05) s.y = 1.05;
  }
}

function drawHexPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scaleX: number,
  scaleY: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const px = cx + HEX_CORNERS[i][0] * scaleX;
    const py = cy + HEX_CORNERS[i][1] * scaleY;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawHexExtruded(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  extrudeH: number,
  fillTop: string,
  fillSide: string,
  rimColor: string,
  crackStage: number // 0 = solid, 1..8 = cracking
): void {
  const sx = scale;
  const sy = scale * ISO_Y_SCALE;
  const eh = extrudeH * scale;

  // 3D front-lower sidewall extrusion (corners 0 -> 1 -> 2 -> 3)
  ctx.fillStyle = fillSide;
  ctx.beginPath();
  ctx.moveTo(cx + HEX_CORNERS[0][0] * sx, cy + HEX_CORNERS[0][1] * sy);
  ctx.lineTo(cx + HEX_CORNERS[1][0] * sx, cy + HEX_CORNERS[1][1] * sy);
  ctx.lineTo(cx + HEX_CORNERS[2][0] * sx, cy + HEX_CORNERS[2][1] * sy);
  ctx.lineTo(cx + HEX_CORNERS[3][0] * sx, cy + HEX_CORNERS[3][1] * sy);
  ctx.lineTo(cx + HEX_CORNERS[3][0] * sx, cy + HEX_CORNERS[3][1] * sy + eh);
  ctx.lineTo(cx + HEX_CORNERS[2][0] * sx, cy + HEX_CORNERS[2][1] * sy + eh);
  ctx.lineTo(cx + HEX_CORNERS[1][0] * sx, cy + HEX_CORNERS[1][1] * sy + eh);
  ctx.lineTo(cx + HEX_CORNERS[0][0] * sx, cy + HEX_CORNERS[0][1] * sy + eh);
  ctx.closePath();
  ctx.fill();

  // Top hex face
  drawHexPath(ctx, cx, cy, sx, sy);
  ctx.fillStyle = fillTop;
  ctx.fill();

  // Crisp inner rim stroke (no shadowBlur!)
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = Math.max(1, 1.45 * scale);
  ctx.stroke();

  // Cracking overlay + procedural fracture lines
  if (crackStage > 0) {
    const frac = crackStage / 8;
    // Pulsing warning overlay
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.18 + frac * 0.48).toFixed(2)})`;
    drawHexPath(ctx, cx, cy, sx * 0.92, sy * 0.92);
    ctx.fill();

    // Fracture lines radiating from center
    ctx.strokeStyle = frac > 0.6 ? '#FFF1F2' : '#FFFFFF';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    const lines = frac > 0.5 ? 4 : 2;
    for (let i = 0; i < lines; i++) {
      const cIdx = (i * 2) % 6;
      const midX = cx + HEX_CORNERS[cIdx][0] * sx * 0.35;
      const midY = cy + HEX_CORNERS[cIdx][1] * sy * 0.35;
      const endX = cx + HEX_CORNERS[cIdx][0] * sx * (0.55 + frac * 0.38);
      const endY = cy + HEX_CORNERS[cIdx][1] * sy * (0.55 + frac * 0.38);
      ctx.moveTo(cx, cy);
      ctx.lineTo(midX + (i % 2 === 0 ? 3 : -3) * scale, midY);
      ctx.lineTo(endX, endY);
    }
    ctx.stroke();
  }
}

function drawLowerLayerSilhouette(
  ctx: CanvasRenderingContext2D,
  tiles: string,
  layer: number,
  originX: number,
  originY: number,
  scale: number,
  alpha: number,
  players: NetPlayerState[]
): void {
  const palette = LAYER_PALETTES[layer];
  const offset = layer * TILES_PER_LAYER;
  const sx = scale;
  const sy = scale * ISO_Y_SCALE;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = palette.fill;
  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = 1;

  for (let i = 0; i < TILES_PER_LAYER; i++) {
    const ch = tiles[offset + i];
    if (ch === '9') continue;
    const t = HEX_TILES[i];
    const cx = originX + t.x * sx;
    const cy = originY + t.y * sy;
    drawHexPath(ctx, cx, cy, sx * 0.96, sy * 0.96);
    ctx.fill();
    if (ch !== '0') {
      ctx.stroke();
    }
  }

  // Faint markers for rivals currently running on that lower layer
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p.alive || p.layer !== layer) continue;
    const px = originX + p.x * sx;
    const py = originY + p.y * sy;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(px, py, 6.5 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawLaserBeam(
  ctx: CanvasRenderingContext2D,
  laser: NetLaserState,
  originX: number,
  originY: number,
  scale: number,
  time: number
): void {
  if (!laser.active) return;

  const armStep = (Math.PI * 2) / laser.arms;
  const beamHeightPx = 15 * scale;

  for (let a = 0; a < laser.arms; a++) {
    const ang = laser.angle + a * armStep;
    const ex = Math.cos(ang) * laser.length;
    const ey = Math.sin(ang) * laser.length;

    const x0 = originX;
    const y0 = originY;
    const x1 = originX + ex * scale;
    const y1 = originY + ey * scale * ISO_Y_SCALE;

    // Ground warning shadow strip directly on hex surface (z = 0)
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.28)';
    ctx.lineWidth = 7 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Elevated laser outer energy sheath (z = beamHeight)
    const pulse = 0.85 + Math.sin(time * 18) * 0.15;
    ctx.strokeStyle = `rgba(244, 63, 94, ${(0.42 * pulse).toFixed(2)})`;
    ctx.lineWidth = 11 * scale;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - beamHeightPx);
    ctx.lineTo(x1, y1 - beamHeightPx);
    ctx.stroke();

    // Laser mid crimson core
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 5 * scale;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - beamHeightPx);
    ctx.lineTo(x1, y1 - beamHeightPx);
    ctx.stroke();

    // Laser white-hot inner filament
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - beamHeightPx);
    ctx.lineTo(x1, y1 - beamHeightPx);
    ctx.stroke();
  }

  // Central laser emitter pylon
  ctx.fillStyle = '#1E1B4B';
  ctx.strokeStyle = '#FB7185';
  ctx.lineWidth = 2.2 * scale;
  ctx.beginPath();
  ctx.ellipse(originX, originY, 15 * scale, 15 * scale * ISO_Y_SCALE, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F43F5E';
  ctx.beginPath();
  ctx.arc(originX, originY - beamHeightPx, 8 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(originX, originY - beamHeightPx, 3.5 * scale, 0, Math.PI * 2);
  ctx.fill();
}

function drawCrownIcon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#FBBF24';
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = Math.max(1, 1.2 * s);
  ctx.beginPath();
  ctx.moveTo(-7 * s, 4 * s);
  ctx.lineTo(-8 * s, -4 * s);
  ctx.lineTo(-3 * s, 0);
  ctx.lineTo(0, -6 * s);
  ctx.lineTo(3 * s, 0);
  ctx.lineTo(8 * s, -4 * s);
  ctx.lineTo(7 * s, 4 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawRunner(
  ctx: CanvasRenderingContext2D,
  p: NetPlayerState,
  originX: number,
  originY: number,
  scale: number,
  isSelf: boolean,
  isLeader: boolean,
  overSolidFloor: boolean,
  time: number
): void {
  const sx = originX + p.x * scale;
  const sy = originY + p.y * scale * ISO_Y_SCALE;
  const liftY = p.z * 0.72 * scale;
  const bodyY = sy - liftY;

  // 1. Ground contact shadow (crucial 2.5D jump depth cue!)
  const heightNorm = Math.max(0, Math.min(1, p.z / 110));
  const shadowScale = Math.max(0.35, 1 - heightNorm * 0.55);
  if (p.z >= -12) {
    if (overSolidFloor) {
      ctx.fillStyle = `rgba(2, 6, 23, ${(0.48 * shadowScale).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(
        sx,
        sy + 2 * scale,
        PLAYER_RADIUS * 1.05 * scale * shadowScale,
        PLAYER_RADIUS * 0.72 * scale * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    } else {
      // Subtle warning ring when hovering over an open hole!
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.ellipse(
        sx,
        sy + 2 * scale,
        PLAYER_RADIUS * 0.9 * scale * shadowScale,
        PLAYER_RADIUS * 0.62 * scale * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }
  }

  // Local player ring + dive cooldown arc at feet
  if (isSelf && p.z >= -15) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.ellipse(
      sx,
      sy + 2 * scale,
      (PLAYER_RADIUS + 5) * scale,
      (PLAYER_RADIUS + 5) * scale * ISO_Y_SCALE,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();

    if (p.diveCd > 0) {
      const pct = Math.max(0, Math.min(1, 1 - p.diveCd / DIVE_COOLDOWN));
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.6 * scale;
      ctx.beginPath();
      ctx.arc(sx, sy + 2 * scale, (PLAYER_RADIUS + 9) * scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
      ctx.stroke();
    }
  }

  // 2. Bean / Runner Body with squish, stretch, and dive tilt
  const speed = Math.hypot(p.vx, p.vy);
  const runBob = p.grounded && speed > 25 ? Math.abs(Math.sin(time * 16)) * 3.5 * scale : 0;
  const r = PLAYER_RADIUS * scale;

  ctx.save();
  ctx.translate(sx, bodyY - r * 0.85 - runBob);

  if (p.diving) {
    // Aerodynamic horizontal dive torpedo!
    const tilt = Math.cos(p.facing) >= 0 ? 0.55 : -0.55;
    ctx.rotate(tilt);
    // Speed aura ring behind diver
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.35, 0, Math.PI * 2);
    ctx.stroke();
  } else if (p.recovering) {
    ctx.scale(1.18, 0.78);
  } else if (p.stunned) {
    ctx.rotate(Math.sin(time * 32) * 0.25);
  }

  // Capsule body
  const bodyW = r * 1.05;
  const bodyH = r * 1.32;
  ctx.fillStyle = p.color;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2 * scale;
  ctx.beginPath();
  ctx.roundRect(-bodyW, -bodyH, bodyW * 2, bodyH * 2, bodyW);
  ctx.fill();
  ctx.stroke();

  // Glossy specular top highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.beginPath();
  ctx.ellipse(-bodyW * 0.28, -bodyH * 0.45, bodyW * 0.42, bodyH * 0.24, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Expressive directional visor / eyes
  const vxOff = Math.cos(p.facing) * r * 0.36;
  const vyOff = Math.sin(p.facing) * r * 0.22 - r * 0.25;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(vxOff - r * 0.44, vyOff - r * 0.24, r * 0.88, r * 0.48, r * 0.24);
  ctx.fill();

  // Bright cyan/white eyes inside visor
  ctx.fillStyle = p.stunned ? '#F43F5E' : '#F8FAFC';
  ctx.beginPath();
  ctx.arc(vxOff - r * 0.16, vyOff, r * 0.12, 0, Math.PI * 2);
  ctx.arc(vxOff + r * 0.16, vyOff, r * 0.12, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Crown icon above current leader
  if (isLeader && p.crowns > 0) {
    drawCrownIcon(ctx, sx, bodyY - r * 2.85 - runBob, scale * 0.9);
  }

  // Compact name label
  const labelY = bodyY - r * (isLeader && p.crowns > 0 ? 3.5 : 2.55) - runBob;
  ctx.font = `700 ${Math.max(10, Math.round(11 * scale))}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textW = ctx.measureText(p.name).width;
  const pillW = textW + 10 * scale;
  const pillH = 15 * scale;
  ctx.fillStyle = isSelf ? 'rgba(14, 165, 233, 0.88)' : 'rgba(15, 23, 42, 0.72)';
  ctx.beginPath();
  ctx.roundRect(sx - pillW * 0.5, labelY - pillH * 0.5, pillW, pillH, 6 * scale);
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(p.name, sx, labelY + 0.5);
}

export function renderSkyFallFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snap: SkyFallSnapshot,
  tiles: string,
  selfId: string,
  spectateId: string | null,
  vfx: SkyFallVfxState
): void {
  // Determine focused player (local if alive, otherwise spectated alive player)
  let focusPlayer = snap.players.find((p) => p.id === selfId) ?? null;
  if (!focusPlayer || !focusPlayer.alive) {
    focusPlayer =
      snap.players.find((p) => p.id === spectateId && p.alive) ??
      snap.players.find((p) => p.alive) ??
      focusPlayer;
  }

  const viewLayer = focusPlayer ? focusPlayer.layer : 2;
  if (viewLayer !== vfx.lastViewLayer) {
    vfx.lastViewLayer = viewLayer;
    vfx.layerFlash = 1.0;
  }

  // Smooth camera tracking with gentle clamp so arena stays nicely centered
  const targetCamX = focusPlayer ? focusPlayer.x * 0.24 : 0;
  const targetCamY = focusPlayer ? focusPlayer.y * 0.24 : 0;
  vfx.camX += (targetCamX - vfx.camX) * 0.12;
  vfx.camY += (targetCamY - vfx.camY) * 0.12;

  const shakeX = vfx.shake > 0 ? (Math.random() - 0.5) * vfx.shake * 1.4 : 0;
  const shakeY = vfx.shake > 0 ? (Math.random() - 0.5) * vfx.shake * 1.4 : 0;

  // Responsive arena scale so all 127 hex tiles fit comfortably with breathing room
  const baseScale = Math.min(width / 860, height / 640);
  const scale = Math.max(0.55, Math.min(1.45, baseScale));

  const originX = width * 0.5 - vfx.camX * scale + shakeX;
  const originY = height * 0.52 - vfx.camY * scale * ISO_Y_SCALE + shakeY;

  // 1. Atmospheric Sky-Void Backdrop (layer-tinted nebula gradient)
  const bgGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    40,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  if (viewLayer === 2) {
    bgGrad.addColorStop(0, '#0F2544');
    bgGrad.addColorStop(0.55, '#09142B');
    bgGrad.addColorStop(1, '#040814');
  } else if (viewLayer === 1) {
    bgGrad.addColorStop(0, '#2B123A');
    bgGrad.addColorStop(0.55, '#150B24');
    bgGrad.addColorStop(1, '#070512');
  } else {
    bgGrad.addColorStop(0, '#2D1A0B');
    bgGrad.addColorStop(0.55, '#170D07');
    bgGrad.addColorStop(1, '#090504');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Drifting wind/star particles in the void
  for (let i = 0; i < vfx.stars.length; i++) {
    const s = vfx.stars[i];
    const sx = width * 0.5 + s.x * width * 0.52;
    const sy = height * 0.5 + s.y * height * 0.52;
    ctx.fillStyle = `rgba(226, 232, 240, ${s.alpha.toFixed(2)})`;
    ctx.fillRect(sx, sy, s.r, s.r * 2.2);
  }

  // 2. Parallax Lower Layers (so players can read safe landing clusters below gaps!)
  if (viewLayer >= 2) {
    drawLowerLayerSilhouette(
      ctx,
      tiles,
      0,
      originX,
      originY + 62 * scale,
      scale * 0.72,
      0.13,
      snap.players
    );
  }
  if (viewLayer >= 1) {
    drawLowerLayerSilhouette(
      ctx,
      tiles,
      viewLayer - 1,
      originX,
      originY + 34 * scale,
      scale * 0.85,
      0.34,
      snap.players
    );
  }

  // 3. Falling Tiles VFX (behind current layer)
  for (let i = 0; i < vfx.fallingTiles.length; i++) {
    const ft = vfx.fallingTiles[i];
    if (ft.layer !== viewLayer) continue;
    const t = ft.age / ft.maxAge;
    const dropPx = t * t * 140 * scale;
    const ftScale = scale * (1 - t * 0.35);
    const pal = LAYER_PALETTES[ft.layer];
    const fx = originX + ft.x * scale;
    const fy = originY + ft.y * scale * ISO_Y_SCALE + dropPx;

    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.translate(fx, fy);
    ctx.rotate(ft.spin * t);
    drawHexPath(ctx, 0, 0, ftScale, ftScale * ISO_Y_SCALE);
    ctx.fillStyle = pal.fillDark;
    ctx.fill();
    ctx.strokeStyle = pal.rim;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  // 4. Active Hex Layer (back-to-front row order already built into HEX_TILES!)
  const pal = LAYER_PALETTES[viewLayer];
  const layerOffset = viewLayer * TILES_PER_LAYER;

  for (let i = 0; i < TILES_PER_LAYER; i++) {
    const ch = tiles[layerOffset + i];
    if (ch === '9') continue;
    const crackStage = ch === '0' ? 0 : ch.charCodeAt(0) - 48;
    const meta = HEX_TILES[i];

    // Subtle vibration on nearly-broken tiles
    let jx = 0;
    let jy = 0;
    if (crackStage >= 5) {
      const amp = (crackStage - 4) * 0.65 * scale;
      jx = Math.sin(vfx.time * 55 + i * 3.1) * amp;
      jy = Math.cos(vfx.time * 62 + i * 1.7) * amp * 0.6;
    }

    const cx = originX + meta.x * scale + jx;
    const cy = originY + meta.y * scale * ISO_Y_SCALE + jy;

    drawHexExtruded(
      ctx,
      cx,
      cy,
      scale,
      HEX_EXTRUDE_H,
      crackStage > 0 ? pal.crack : pal.fill,
      pal.fillDark,
      pal.rim,
      crackStage
    );
  }

  // 5. Sweeping Laser Beam on Active Layer
  const activeLaser = snap.lasers[viewLayer];
  if (activeLaser && activeLaser.active) {
    drawLaserBeam(ctx, activeLaser, originX, originY, scale, vfx.time);
  }

  // 6. Players on Active Layer (sorted by Y for clean 2.5D overlap)
  let maxCrowns = 0;
  for (let i = 0; i < snap.players.length; i++) {
    if (snap.players[i].crowns > maxCrowns) maxCrowns = snap.players[i].crowns;
  }

  const visiblePlayers = snap.players
    .filter((p) => p.alive && p.layer === viewLayer)
    .sort((a, b) => a.y - b.y);

  for (let i = 0; i < visiblePlayers.length; i++) {
    const p = visiblePlayers[i];
    const tileIdx = getTileIndexAtWorld(p.x, p.y);
    const overSolid = tileIdx >= 0 && tiles[layerOffset + tileIdx] !== '9';
    drawRunner(
      ctx,
      p,
      originX,
      originY,
      scale,
      p.id === selfId,
      maxCrowns > 0 && p.crowns === maxCrowns,
      overSolid,
      vfx.time
    );
  }

  // 7. Particles on Active Layer
  for (let i = 0; i < vfx.particles.length; i++) {
    const pt = vfx.particles[i];
    if (pt.layer !== viewLayer) continue;
    const px = originX + pt.x * scale;
    const py = originY + pt.y * scale * ISO_Y_SCALE - pt.z * 0.72 * scale;
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.alpha));
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(px, py, pt.size * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 8. Brief Layer-Transition Flash Vignette
  if (vfx.layerFlash > 0.01) {
    ctx.strokeStyle = pal.glow;
    ctx.lineWidth = 18 * vfx.layerFlash;
    ctx.strokeRect(0, 0, width, height);
  }

  // Subtle floor watermark in bottom-left of canvas
  ctx.save();
  ctx.font = `800 ${Math.round(13 * scale)}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.textAlign = 'left';
  ctx.fillText(`${pal.name} • ${HEX_SIZE * 0 + TILES_PER_LAYER} HEXES`, 18, height - 18);
  ctx.restore();
}
