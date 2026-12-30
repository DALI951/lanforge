import { mulberry32 } from './mapGen';
import { areCommandersAllied, isFleetInVision, isPlanetInVision } from './simulation';
import {
  CORE_WIN_SECONDS,
  createBezierControl,
  evalQuadratic,
  type FloatingTextFx,
  type NebulaSpec,
  PLANET_META,
  type Planet,
  type ShockwaveFx,
  type SimWorldState,
  type SparkFx,
  type StarSpec,
  TEAM_COLORS,
  WORLD_H,
  WORLD_W
} from './types';

export interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

export interface InteractionOverlayState {
  selectedIds: Set<number>;
  hoveredPlanetId: number;
  isDraggingLaunch: boolean;
  isBoxSelecting: boolean;
  isRallyDrag: boolean;
  dragStartWorld: { x: number; y: number };
  pointerWorld: { x: number; y: number };
  dispatchRatio: number;
  selfIdx: number;
}

export interface StarfieldAssets {
  stars: StarSpec[];
  nebulae: NebulaSpec[];
  seed: number;
}

export function createStarfield(seed: number): StarfieldAssets {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const tints = ['#E2E8F0', '#C7D2FE', '#BAE6FD', '#FEF3C7', '#A7F3D0', '#F5D0FE'];
  const stars: StarSpec[] = [];
  for (let i = 0; i < 210; i++) {
    stars.push({
      x: rng(),
      y: rng(),
      size: 0.6 + Math.pow(rng(), 2.2) * 2.1,
      alpha: 0.25 + rng() * 0.65,
      twinklePhase: rng() * Math.PI * 2,
      tint: tints[Math.floor(rng() * tints.length)]
    });
  }
  const nebulae: NebulaSpec[] = [
    { x: 0.18 + rng() * 0.15, y: 0.25 + rng() * 0.2, r: 0.42, color: 'rgba(99, 102, 241, 0.12)' },
    { x: 0.72 + rng() * 0.16, y: 0.65 + rng() * 0.18, r: 0.44, color: 'rgba(16, 185, 129, 0.09)' },
    { x: 0.48 + rng() * 0.14, y: 0.14 + rng() * 0.16, r: 0.34, color: 'rgba(56, 189, 248, 0.08)' }
  ];
  return { stars, nebulae, seed };
}

export function computeTransform(width: number, height: number): ViewTransform {
  const scale = Math.min(width / WORLD_W, height / WORLD_H);
  const offsetX = (width - WORLD_W * scale) * 0.5;
  const offsetY = (height - WORLD_H * scale) * 0.5;
  return { scale, offsetX, offsetY, width, height };
}

export function screenToWorld(sx: number, sy: number, tr: ViewTransform): { x: number; y: number } {
  return {
    x: (sx - tr.offsetX) / tr.scale,
    y: (sy - tr.offsetY) / tr.scale
  };
}

function drawHexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rot: number): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rot + (i * Math.PI) / 3;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function renderSwarmWorld(
  ctx: CanvasRenderingContext2D,
  state: SimWorldState,
  assets: StarfieldAssets,
  tr: ViewTransform,
  nowSec: number,
  ui: InteractionOverlayState,
  shockwaves: ShockwaveFx[],
  sparks: SparkFx[],
  floaters: FloatingTextFx[]
): void {
  const { width, height, scale, offsetX, offsetY } = tr;

  // 1) Deep orbital void & atmospheric nebulae (full-bleed edge to edge)
  const bg = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
  bg.addColorStop(0, '#0C142B');
  bg.addColorStop(0.55, '#070B18');
  bg.addColorStop(1, '#04060E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  for (const n of assets.nebulae) {
    const gx = n.x * width;
    const gy = n.y * height;
    const gr = n.r * Math.max(width, height);
    const ng = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    ng.addColorStop(0, n.color);
    ng.addColorStop(1, 'rgba(7, 11, 24, 0)');
    ctx.fillStyle = ng;
    ctx.fillRect(0, 0, width, height);
  }

  // Twinkling parallax starfield
  for (const s of assets.stars) {
    const twinkle = 0.65 + Math.sin(nowSec * 1.4 + s.twinklePhase) * 0.35;
    ctx.globalAlpha = s.alpha * twinkle;
    ctx.fillStyle = s.tint;
    ctx.beginPath();
    ctx.arc(s.x * width, s.y * height, s.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Enter logical world space (1600x900)
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  // Subtle tactical orbital grid rings anchored to galaxy center
  const gcx = WORLD_W * 0.5;
  const gcy = WORLD_H * 0.5 + 4;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
  ctx.lineWidth = 1;
  [185, 345, 530].forEach((rr) => {
    ctx.beginPath();
    ctx.ellipse(gcx, gcy, rr * 1.15, rr * 0.61, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  // 2) Fog of War Sensor Rings (when enabled)
  if (state.settings.fogOfWar && ui.selfIdx >= 0 && !state.gameOver) {
    ctx.save();
    for (const p of state.planets) {
      if (!areCommandersAllied(state.mode, state.commanders, p.ownerIdx, ui.selfIdx)) continue;
      const sensor = PLANET_META[p.type].sensorRadius;
      const sg = ctx.createRadialGradient(p.x, p.y, p.radius, p.x, p.y, sensor);
      sg.addColorStop(0, 'rgba(129, 140, 248, 0.08)');
      sg.addColorStop(0.88, 'rgba(129, 140, 248, 0.03)');
      sg.addColorStop(1, 'rgba(129, 140, 248, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(p.x, p.y, sensor, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(129, 140, 248, 0.2)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, sensor, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 3) Rally Lines (automatic reinforcement streams)
  for (const p of state.planets) {
    if (p.rallyTargetId < 0 || p.ownerIdx < 0) continue;
    // Only render self & allies' rally lines clearly (hide enemy rally lines under fog or completely for clarity!)
    if (!areCommandersAllied(state.mode, state.commanders, p.ownerIdx, ui.selfIdx) && !state.gameOver) {
      continue;
    }
    const tgt = state.planets[p.rallyTargetId];
    if (!tgt) continue;
    const owner = state.commanders[p.ownerIdx];
    if (!owner) continue;

    const curveSign = p.id < tgt.id ? 1 : -1;
    const { ctrlX, ctrlY } = createBezierControl(p.x, p.y, tgt.x, tgt.y, curveSign);

    ctx.save();
    ctx.strokeStyle = owner.color;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 7]);
    ctx.lineDashOffset = -nowSec * 36;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tgt.x, tgt.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Moving directional chevron marker along rally line
    const rp = (nowSec * 0.45) % 1;
    const pt = evalQuadratic(p.x, p.y, ctrlX, ctrlY, tgt.x, tgt.y, rp);
    const ang = Math.atan2(pt.ty, pt.tx);
    ctx.translate(pt.x, pt.y);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = owner.color;
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-5, -4.5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Track hostile fleets nearing each planet (for pulsing warning rim!)
  const planetIncomingThreat = new Set<number>();
  for (const f of state.fleets) {
    if (f.progress < 0.45) continue;
    const tgt = state.planets[f.targetId];
    if (!tgt) continue;
    if (tgt.ownerIdx === ui.selfIdx && !areCommandersAllied(state.mode, state.commanders, f.ownerIdx, ui.selfIdx)) {
      if (isFleetInVision(state, f, ui.selfIdx)) {
        planetIncomingThreat.add(tgt.id);
      }
    }
  }

  // 4) Boid-Style Swarm Ship Streams
  for (const f of state.fleets) {
    if (f.ships <= 0) continue;
    if (!isFleetInVision(state, f, ui.selfIdx)) continue;

    const owner = state.commanders[f.ownerIdx];
    if (!owner) continue;

    // Subtle glowing route ribbon underneath active stream
    const head = evalQuadratic(f.originX, f.originY, f.ctrlX, f.ctrlY, f.targetX, f.targetY, f.progress);
    const tailT = Math.max(0, f.progress - 0.14);
    const tail = evalQuadratic(f.originX, f.originY, f.ctrlX, f.ctrlY, f.targetX, f.targetY, tailT);

    const trailGrad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
    trailGrad.addColorStop(0, 'rgba(255,255,255,0)');
    trailGrad.addColorStop(1, owner.colorDim);
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = Math.min(20, 6 + Math.sqrt(f.ships) * 1.4);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(head.x, head.y);
    ctx.stroke();

    // Render crisp individual boid ship chevrons in ONE batched path per fleet (zero per-ship save/restore!)
    const maxPerFleet = state.fleets.length > 40 ? 18 : state.fleets.length > 20 ? 26 : 36;
    const drawCount = Math.min(maxPerFleet, f.ships);
    const spreadBase = Math.min(22, 6 + Math.sqrt(f.ships) * 1.85);
    const shipSize = f.ships > 40 ? 4.4 : 4.9;
    const tipX = shipSize * 1.55;
    const backX = -shipSize * 0.9;
    const notchX = -shipSize * 0.4;
    const wingY = shipSize * 0.78;
    const trailSpan = Math.min(0.11, 0.025 + drawCount * 0.0022);

    ctx.fillStyle = owner.color;
    ctx.beginPath();
    for (let k = 0; k < drawCount; k++) {
      // Deterministic hash per (fleet.id, shipIndex)
      const h1 = Math.sin((f.id * 91.7 + k * 13.37) * 12.9898) * 43758.5453;
      const frac1 = h1 - Math.floor(h1);
      const h2 = Math.sin((f.id * 37.1 + k * 78.23) * 4.1414) * 19532.1234;
      const frac2 = h2 - Math.floor(h2);

      // Slight trailing offset along bezier curve for organic comet swarm look
      const st = Math.max(0.01, Math.min(0.99, f.progress - frac1 * trailSpan));
      const pt = evalQuadratic(f.originX, f.originY, f.ctrlX, f.ctrlY, f.targetX, f.targetY, st);
      const len = Math.hypot(pt.tx, pt.ty) || 1;
      const cos = pt.tx / len;
      const sin = pt.ty / len;
      const nx = -sin;
      const ny = cos;

      // Gentle sinusoidal boid lateral drift
      const sway = Math.sin(nowSec * 5.2 + k * 1.9 + f.id) * 3.0;
      const lat = (frac2 - 0.5) * 2 * spreadBase + sway;
      const sx = pt.x + nx * lat;
      const sy = pt.y + ny * lat;

      ctx.moveTo(sx + cos * tipX, sy + sin * tipX);
      ctx.lineTo(sx + cos * backX - sin * -wingY, sy + sin * backX + cos * -wingY);
      ctx.lineTo(sx + cos * notchX, sy + sin * notchX);
      ctx.lineTo(sx + cos * backX - sin * wingY, sy + sin * backX + cos * wingY);
      ctx.closePath();
    }
    ctx.fill();

    // Bright leader core + crisp count pill for swarms >= 5 ships
    if (f.ships >= 5) {
      ctx.save();
      ctx.font = '800 11px "JetBrains Mono", monospace';
      const label = String(f.ships);
      const tw = ctx.measureText(label).width;
      const bx = head.x - tw * 0.5 - 5;
      const by = head.y - spreadBase * 0.8 - 17;
      ctx.fillStyle = 'rgba(6, 9, 20, 0.82)';
      ctx.strokeStyle = owner.color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 10, 15, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, head.x, by + 7.8);
      ctx.restore();
    }
  }

  // 5) Shockwave Rings (behind/over planet rim)
  for (const sw of shockwaves) {
    const p = 1 - sw.life / sw.maxLife;
    const rad = sw.radius + (sw.maxRadius - sw.radius) * (1 - Math.pow(1 - p, 3));
    ctx.save();
    ctx.strokeStyle = sw.color;
    ctx.globalAlpha = (1 - p) * 0.85;
    ctx.lineWidth = sw.lineWidth * (1 - p * 0.65);
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 6) Planets (with special glyphs, growth rings, selection glow & tabular garrison count)
  for (const p of state.planets) {
    const visible = isPlanetInVision(state, p, ui.selfIdx);
    const displayOwnerIdx = visible ? p.ownerIdx : p.hasBeenScouted ? p.lastKnownOwner : -1;
    const owner = displayOwnerIdx >= 0 ? state.commanders[displayOwnerIdx] : null;
    const baseColor = owner ? owner.color : '#64748B';
    const isSelected = ui.selectedIds.has(p.id);
    const isHovered = ui.hoveredPlanetId === p.id;
    const isThreatened = planetIncomingThreat.has(p.id);
    const r = p.radius * (1 + p.pulse * 0.11);

    ctx.save();
    ctx.translate(p.x, p.y);
    if (!visible && state.settings.fogOfWar) {
      ctx.globalAlpha = p.hasBeenScouted ? 0.56 : 0.34;
    }

    // Soft ambient atmosphere glow
    const glowR = r * (p.type === 'core' ? 2.25 : 1.9);
    const ag = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, glowR);
    ag.addColorStop(0, owner ? owner.colorDim : 'rgba(100, 116, 139, 0.14)');
    ag.addColorStop(1, 'rgba(7, 11, 24, 0)');
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Threat alert pulsing crimson ring
    if (isThreatened) {
      const tp = 0.5 + Math.sin(nowSec * 11) * 0.5;
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.45 + tp * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 9 + tp * 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Selection orbital ring
    if (isSelected) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -nowSec * 28;
      ctx.beginPath();
      ctx.arc(0, 0, r + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (isHovered) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Team Sector War outer faction ring (A = cyan, B = rose)
    if (state.mode === 'Team Sector War' && owner && (owner.team === 'A' || owner.team === 'B')) {
      ctx.strokeStyle = TEAM_COLORS[owner.team].hex;
      ctx.globalAlpha = visible ? 0.55 : 0.25;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = visible || !state.settings.fogOfWar ? 1 : p.hasBeenScouted ? 0.56 : 0.34;
    }

    // Special Planet Architecture Glyphs
    if (p.type === 'forge') {
      // Rotating amber forge gear brackets (2x production)
      ctx.save();
      ctx.rotate(p.ringPhase);
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 2.8;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 3.5, a - 0.36, a + 0.36);
        ctx.stroke();
      }
      ctx.restore();
    } else if (p.type === 'bastion') {
      // Hexagonal kinetic shield rim (1.4x armor)
      ctx.save();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.3;
      drawHexPath(ctx, 0, 0, r + 5.5, p.ringPhase * 0.22);
      ctx.stroke();
      ctx.restore();
    } else if (p.type === 'relay') {
      // Triple rotating phase-warp chevrons (1.6x speed)
      ctx.save();
      ctx.rotate(p.ringPhase);
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, a, a + 0.9);
        ctx.stroke();
      }
      ctx.restore();
    } else if (p.type === 'core') {
      // Solar corona flares for Mega-Star Core
      ctx.save();
      ctx.rotate(p.ringPhase * 0.35);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r + 3), Math.sin(a) * (r + 3));
        ctx.lineTo(Math.cos(a) * (r + 11 + Math.sin(nowSec * 4 + i) * 3), Math.sin(a) * (r + 11 + Math.sin(nowSec * 4 + i) * 3));
        ctx.stroke();
      }
      ctx.restore();

      // 60s King of the Core Hold Progress Arc!
      if (state.mode === 'King of the Core' && owner) {
        const holdFrac = Math.min(1, owner.coreHoldSec / CORE_WIN_SECONDS);
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, r + 15, -Math.PI * 0.5, -Math.PI * 0.5 + holdFrac * Math.PI * 2);
        ctx.stroke();
      }
    }

    // Planet body radial fill (layered dark core + specular rim)
    const bodyGrad = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.1, 0, 0, r);
    bodyGrad.addColorStop(0, owner ? '#1D2B4C' : '#1E293B');
    bodyGrad.addColorStop(0.75, '#0B1224');
    bodyGrad.addColorStop(1, '#070B18');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Inner capture flash pulse
    if (p.captureFlash > 0) {
      ctx.fillStyle = baseColor;
      ctx.globalAlpha = p.captureFlash * 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = visible || !state.settings.fogOfWar ? 1 : p.hasBeenScouted ? 0.56 : 0.34;
    }

    // Primary crisp ownership rim
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = owner ? 3.1 : 2.1;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle growth progress arc right inside rim
    if (owner && visible && p.ships < p.maxCap) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.globalAlpha = 0.52;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r - 4, -Math.PI * 0.5, -Math.PI * 0.5 + p.growthAccum * Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Bold Tabular Garrison Count right inside planet core!
    const textVal = visible ? String(p.ships) : '?';
    ctx.fillStyle = visible ? '#F8FAFC' : '#94A3B8';
    ctx.font = `${p.type === 'core' ? '900 21px' : '800 15px'} "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(textVal, 0, 1);

    // Compact tag badge beneath special planets (e.g. 2x, ARM, SPD, CORE)
    if (p.type !== 'standard') {
      const meta = PLANET_META[p.type];
      const tag = p.type === 'forge' ? '2×' : p.type === 'bastion' ? 'ARM' : p.type === 'relay' ? 'SPD' : 'CORE';
      ctx.font = '800 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = meta.badgeColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(tag, 0, r + 9);
    }

    ctx.restore();
  }

  // 7) Spark / Clash Particles
  for (const sp of sparks) {
    const a = Math.max(0, sp.life / sp.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = sp.color;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, sp.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 8) Floating micro-feedback callouts (+18 CAPTURED!, etc.)
  for (const fl of floaters) {
    const a = Math.max(0, fl.life / fl.maxLife);
    ctx.globalAlpha = a;
    ctx.font = '800 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fl.color;
    ctx.fillText(fl.text, fl.x, fl.y);
  }
  ctx.globalAlpha = 1;

  // 9) Active Drag-Launch / Chain-Select / Rally Tether Overlay
  if ((ui.isDraggingLaunch || ui.isRallyDrag) && ui.selectedIds.size > 0) {
    const targetPlanet = ui.hoveredPlanetId >= 0 ? state.planets[ui.hoveredPlanetId] : null;
    const endX = targetPlanet ? targetPlanet.x : ui.pointerWorld.x;
    const endY = targetPlanet ? targetPlanet.y : ui.pointerWorld.y;
    const isFriendlyTarget =
      targetPlanet && areCommandersAllied(state.mode, state.commanders, targetPlanet.ownerIdx, ui.selfIdx);

    let projectedSum = 0;
    for (const sid of ui.selectedIds) {
      if (targetPlanet && sid === targetPlanet.id) continue;
      const src = state.planets[sid];
      if (!src || src.ownerIdx !== ui.selfIdx) continue;
      const send =
        ui.dispatchRatio >= 0.99
          ? src.ships
          : src.ships >= 2
          ? Math.max(1, Math.min(src.ships - 1, Math.floor(src.ships * ui.dispatchRatio)))
          : 0;
      projectedSum += send;

      const lineColor = ui.isRallyDrag ? '#C084FC' : isFriendlyTarget ? '#34D399' : '#FFFFFF';
      const curveSign = targetPlanet ? (sid < targetPlanet.id ? 1 : -1) : 1;
      const { ctrlX, ctrlY } = createBezierControl(src.x, src.y, endX, endY, curveSign * 0.65);

      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = ui.isRallyDrag ? 2.4 : 2.8;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -nowSec * 48;
      ctx.beginPath();
      ctx.moveTo(src.x, src.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Arrowhead at destination
      const tip = evalQuadratic(src.x, src.y, ctrlX, ctrlY, endX, endY, 0.92);
      const ang = Math.atan2(endY - tip.y, endX - tip.x);
      ctx.translate(endX - Math.cos(ang) * (targetPlanet ? targetPlanet.radius + 9 : 4), endY - Math.sin(ang) * (targetPlanet ? targetPlanet.radius + 9 : 4));
      ctx.rotate(ang);
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-6, -5.5);
      ctx.lineTo(-6, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Floating launch preview pill beside cursor/target
    if (targetPlanet && projectedSum > 0) {
      const label = ui.isRallyDrag
        ? `RALLY -> ${targetPlanet.type.toUpperCase()}`
        : isFriendlyTarget
        ? `+${projectedSum} REINFORCE`
        : `LAUNCH ${projectedSum}`;
      const pillColor = ui.isRallyDrag ? '#C084FC' : isFriendlyTarget ? '#34D399' : '#818CF8';
      ctx.save();
      ctx.font = '800 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      const px = targetPlanet.x;
      const py = targetPlanet.y - targetPlanet.radius - 26;
      ctx.fillStyle = 'rgba(6, 9, 20, 0.9)';
      ctx.strokeStyle = pillColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(px - tw * 0.5 - 8, py - 10, tw + 16, 20, 999);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px, py + 0.5);
      ctx.restore();
    }
  }

  // 10) Box-Select Rectangle
  if (ui.isBoxSelecting) {
    const x = Math.min(ui.dragStartWorld.x, ui.pointerWorld.x);
    const y = Math.min(ui.dragStartWorld.y, ui.pointerWorld.y);
    const w = Math.abs(ui.pointerWorld.x - ui.dragStartWorld.x);
    const h = Math.abs(ui.pointerWorld.y - ui.dragStartWorld.y);
    ctx.save();
    ctx.fillStyle = 'rgba(129, 140, 248, 0.14)';
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  // 11) Compact Planet Tooltip Callout on Hover (when not dragging)
  if (!ui.isDraggingLaunch && !ui.isBoxSelecting && ui.hoveredPlanetId >= 0) {
    const hp: Planet = state.planets[ui.hoveredPlanetId];
    const meta = PLANET_META[hp.type];
    const owner = hp.ownerIdx >= 0 && isPlanetInVision(state, hp, ui.selfIdx) ? state.commanders[hp.ownerIdx] : null;
    const ownerTag = owner ? owner.name : isPlanetInVision(state, hp, ui.selfIdx) ? 'Neutral' : 'Unscanned';
    const title = `${meta.label} • ${meta.shortTag}`;
    const sub = `${ownerTag} • Cap ${hp.maxCap}`;

    ctx.save();
    ctx.font = '800 10.5px "JetBrains Mono", monospace';
    const w1 = ctx.measureText(title).width;
    ctx.font = '600 9.5px "Plus Jakarta Sans", system-ui, sans-serif';
    const w2 = ctx.measureText(sub).width;
    const bw = Math.max(w1, w2) + 18;
    const bh = 36;
    let bx = hp.x - bw * 0.5;
    let by = hp.y + hp.radius + 22;
    if (by + bh > WORLD_H - 76) by = hp.y - hp.radius - bh - 16;
    bx = Math.max(12, Math.min(WORLD_W - bw - 12, bx));

    ctx.fillStyle = 'rgba(8, 12, 24, 0.9)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.fillStyle = meta.badgeColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(title, bx + bw * 0.5, by + 6);

    ctx.font = '600 9.5px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(sub, bx + bw * 0.5, by + 20);
    ctx.restore();
  }

  ctx.restore();
}
