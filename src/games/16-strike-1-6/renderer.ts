import { castWallRay, type TacticalMap } from './maps';
import type {
  BombState,
  BulletTracer,
  ImpactParticle,
  PlayerState,
  SmokeCloud,
  ThrownGrenade,
  WeaponId
} from './types';
import { computeWeaponSpread, WEAPONS } from './weapons';

const RW = 640;
const RH = 360;
const TEX_SIZE = 64;

function packABGR(r: number, g: number, b: number): number {
  return (255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

// Deterministic fast hash for procedural texture grain
function hash2(x: number, y: number, seed: number): number {
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function generateTextures(): Uint32Array[] {
  const textures: Uint32Array[] = [];
  // Index 0 unused
  textures.push(new Uint32Array(TEX_SIZE * TEX_SIZE));

  for (let t = 1; t <= 7; t++) {
    const buf = new Uint32Array(TEX_SIZE * TEX_SIZE);
    for (let y = 0; y < TEX_SIZE; y++) {
      for (let x = 0; x < TEX_SIZE; x++) {
        const n = (hash2(x, y, t * 17) - 0.5) * 18;
        let r = 160;
        let g = 140;
        let b = 110;

        if (t === 1 || t === 5 || t === 6) {
          // Sandstone / Dust brick wall
          const brickH = 16;
          const row = Math.floor(y / brickH);
          const bx = (x + (row % 2) * 16) % 32;
          const by = y % brickH;
          const isMortar = bx === 0 || by === 0 || by === 1;
          const grime = Math.max(0, (y - 44) * 1.1);
          r = (isMortar ? 132 : 196) + n - grime;
          g = (isMortar ? 116 : 168) + n - grime;
          b = (isMortar ? 92 : 126) + n - grime;

          // Trim stripe near top
          if (y >= 4 && y <= 7) {
            r -= 24;
            g -= 22;
            b -= 18;
          }

          // Site A or B stenciled sign
          if (t === 5 || t === 6) {
            if (x >= 12 && x <= 51 && y >= 12 && y <= 51) {
              const border = x <= 14 || x >= 49 || y <= 14 || y >= 49;
              if (border) {
                r = t === 5 ? 235 : 56;
                g = t === 5 ? 82 : 189;
                b = t === 5 ? 58 : 248;
              } else {
                r = 36;
                g = 38;
                b = 44;
                const lx = x - 16;
                const ly = y - 16;
                let paintLetter = false;
                if (t === 5) {
                  // Bold 'A'
                  const leftLeg = Math.abs(lx - (16 - ly * 0.45)) < 2.6;
                  const rightLeg = Math.abs(lx - (16 + ly * 0.45)) < 2.6;
                  const bar = ly >= 18 && ly <= 22 && lx >= 8 && lx <= 24;
                  paintLetter = (ly >= 3 && ly <= 28 && (leftLeg || rightLeg)) || bar;
                } else {
                  // Bold 'B'
                  const stem = lx >= 6 && lx <= 10 && ly >= 3 && ly <= 28;
                  const topBar = (ly >= 3 && ly <= 7 && lx >= 6 && lx <= 22);
                  const midBar = (ly >= 14 && ly <= 17 && lx >= 6 && lx <= 22);
                  const botBar = (ly >= 24 && ly <= 28 && lx >= 6 && lx <= 22);
                  const rightLoop = lx >= 20 && lx <= 24 && ((ly >= 5 && ly <= 15) || (ly >= 16 && ly <= 26));
                  paintLetter = stem || topBar || midBar || botBar || rightLoop;
                }
                if (paintLetter) {
                  r = t === 5 ? 248 : 56;
                  g = t === 5 ? 113 : 210;
                  b = t === 5 ? 74 : 252;
                }
              }
            }
          }
        } else if (t === 2) {
          // Industrial Concrete Panel
          const seam = x === 0 || x === 32 || y === 0 || y === 32;
          const rivet = (x % 32 === 4 || x % 32 === 28) && (y % 32 === 4 || y % 32 === 28);
          r = (seam ? 68 : rivet ? 148 : 112) + n * 0.7;
          g = (seam ? 74 : rivet ? 154 : 118) + n * 0.7;
          b = (seam ? 84 : rivet ? 162 : 128) + n * 0.7;
          // Hazard bottom stripe
          if (y >= 54 && y <= 60) {
            const diag = ((x + y) >> 3) & 1;
            r = diag ? 220 : 34;
            g = diag ? 168 : 36;
            b = diag ? 38 : 42;
          }
        } else if (t === 3) {
          // Wooden Tactical Crate
          const frame = x < 5 || x >= 59 || y < 5 || y >= 59;
          const diag = Math.abs(x - y) < 4 || Math.abs(x + y - 63) < 4;
          const plank = y % 12 === 0;
          const grain = Math.sin(x * 0.35 + y * 0.08) * 8;
          if (frame || diag) {
            r = 136 + grain + n * 0.6;
            g = 94 + grain * 0.7 + n * 0.6;
            b = 54 + grain * 0.4 + n * 0.6;
          } else {
            r = (plank ? 96 : 158) + grain + n * 0.7;
            g = (plank ? 66 : 114) + grain * 0.7 + n * 0.7;
            b = (plank ? 38 : 66) + grain * 0.4 + n * 0.7;
          }
        } else if (t === 4) {
          // Steel Double Door / Shutter
          const corr = Math.sin(x * 0.78) * 14;
          const bar = y === 30 || y === 31 || y === 32 || x === 31 || x === 32;
          r = (bar ? 52 : 94) + corr + n * 0.4;
          g = (bar ? 62 : 106) + corr + n * 0.4;
          b = (bar ? 74 : 118) + corr + n * 0.4;
        } else if (t === 7) {
          // Dark Reinforced Tactical Pillar
          const bevel = x < 4 || x >= 60 || y < 4 || y >= 60;
          const band = y >= 28 && y <= 35;
          r = (bevel ? 44 : band ? 86 : 64) + n * 0.5;
          g = (bevel ? 50 : band ? 96 : 72) + n * 0.5;
          b = (bevel ? 60 : band ? 112 : 84) + n * 0.5;
        }

        buf[y * TEX_SIZE + x] = packABGR(
          Math.max(0, Math.min(255, r | 0)),
          Math.max(0, Math.min(255, g | 0)),
          Math.max(0, Math.min(255, b | 0))
        );
      }
    }
    textures.push(buf);
  }
  return textures;
}

export interface RenderSceneInput {
  map: TacticalMap;
  viewer: PlayerState;
  players: PlayerState[];
  bomb: BombState;
  smokes: SmokeCloud[];
  grenades: ThrownGrenade[];
  tracers: BulletTracer[];
  particles: ImpactParticle[];
  nowSec: number;
  crosshairColor: string;
}

export class StrikeRenderer {
  private offCanvas: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private imgData: ImageData;
  private pixels: Uint32Array;
  private zBuffer: Float32Array;
  private textures: Uint32Array[];

  constructor() {
    this.offCanvas = document.createElement('canvas');
    this.offCanvas.width = RW;
    this.offCanvas.height = RH;
    const ctx = this.offCanvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D context unavailable');
    this.offCtx = ctx;
    this.imgData = ctx.createImageData(RW, RH);
    this.pixels = new Uint32Array(this.imgData.data.buffer);
    this.zBuffer = new Float32Array(RW);
    this.textures = generateTextures();
  }

  public render(
    ctx: CanvasRenderingContext2D,
    canvasW: number,
    canvasH: number,
    scene: RenderSceneInput
  ): void {
    const { map, viewer, players, bomb, smokes, grenades, tracers, particles, nowSec, crosshairColor } = scene;

    // FOV depends on AWP scope zoom
    const fovDeg = viewer.scopeLevel === 2 ? 17 : viewer.scopeLevel === 1 ? 34 : 74;
    const halfFovRad = (fovDeg * Math.PI) / 360;
    const projPlane = (RW * 0.5) / Math.tan(halfFovRad);

    // Camera eye height (crouch lowers, jump raises) + pitch horizon shift
    const crouchOffset = viewer.crouch ? -0.17 : 0;
    const walkBob = viewer.alive ? Math.sin(viewer.walkPhase) * (viewer.walking ? 0.008 : 0.022) : 0;
    const eyeZ = 0.5 + crouchOffset + viewer.z * 0.55 + walkBob;
    const pitchPx = (viewer.pitch + viewer.recoilPitch) * RH * 0.72;
    const horizon = Math.floor(RH * 0.5 + pitchPx);

    const cosY = Math.cos(viewer.yaw);
    const sinY = Math.sin(viewer.yaw);
    const planeScale = Math.tan(halfFovRad);
    const planeX = -sinY * planeScale;
    const planeY = cosY * planeScale;

    // 1. Fill Sky & Floor gradient directly into Uint32Array
    const { skyTop, skyHorizon, floorNear, floorFar, fogColor } = map.theme;
    const clampHorizon = Math.max(0, Math.min(RH, horizon));

    for (let y = 0; y < clampHorizon; y++) {
      const t = clampHorizon > 0 ? y / clampHorizon : 0;
      const r = (skyTop[0] + (skyHorizon[0] - skyTop[0]) * t) | 0;
      const g = (skyTop[1] + (skyHorizon[1] - skyTop[1]) * t) | 0;
      const b = (skyTop[2] + (skyHorizon[2] - skyTop[2]) * t) | 0;
      const col = packABGR(r, g, b);
      this.pixels.fill(col, y * RW, (y + 1) * RW);
    }

    for (let y = clampHorizon; y < RH; y++) {
      const dy = Math.max(1, y - horizon);
      const t = Math.min(1, dy / (RH * 0.55));
      const r = (floorFar[0] + (floorNear[0] - floorFar[0]) * t) | 0;
      const g = (floorFar[1] + (floorNear[1] - floorFar[1]) * t) | 0;
      const b = (floorFar[2] + (floorNear[2] - floorFar[2]) * t) | 0;
      // Subtle distance banding for speed-feeling ground depth
      const stripe = (dy & 7) === 0 ? -4 : 0;
      const col = packABGR(Math.max(0, r + stripe), Math.max(0, g + stripe), Math.max(0, b + stripe));
      this.pixels.fill(col, y * RW, (y + 1) * RW);
    }

    // 2. Raycast every column into offscreen pixel buffer
    for (let x = 0; x < RW; x++) {
      const camX = (2 * x) / RW - 1;
      const rayDirX = cosY + planeX * camX;
      const rayDirY = sinY + planeY * camX;

      const hit = castWallRay(map, viewer.x, viewer.y, rayDirX, rayDirY, 44);
      // Perpendicular distance avoids fisheye distortion
      const perpDist = Math.max(0.06, hit.dist);
      this.zBuffer[x] = perpDist;

      if (hit.tile === 0) continue;

      const lineH = projPlane / perpDist;
      // Wall spans world Z from 0 to 1.0 (crates are 0.72 tall for tactical peek feel!)
      const wallTopZ = hit.tile === 3 ? 0.78 : 1.08;
      const drawStart = Math.floor(horizon - (wallTopZ - eyeZ) * lineH);
      const drawEnd = Math.floor(horizon + eyeZ * lineH);

      const y0 = Math.max(0, drawStart);
      const y1 = Math.min(RH - 1, drawEnd);
      if (y1 < y0) continue;

      const tex = this.textures[hit.tile] || this.textures[1];
      const texX = Math.max(0, Math.min(TEX_SIZE - 1, (hit.texU * TEX_SIZE) | 0));
      const shade = hit.side === 1 ? 0.78 : 1.0;
      const fogT = Math.min(0.72, perpDist / 26);
      const invFog = (1 - fogT) * shade;

      const totalH = Math.max(1, drawEnd - drawStart);
      const step = TEX_SIZE / totalH;
      let texPos = (y0 - drawStart) * step;

      for (let y = y0; y <= y1; y++) {
        const texY = Math.max(0, Math.min(TEX_SIZE - 1, texPos | 0));
        texPos += step;
        const c = tex[texY * TEX_SIZE + texX];
        const r = (((c & 255) * invFog) + fogColor[0] * fogT) | 0;
        const g = ((((c >> 8) & 255) * invFog) + fogColor[1] * fogT) | 0;
        const b = ((((c >> 16) & 255) * invFog) + fogColor[2] * fogT) | 0;
        this.pixels[y * RW + x] = packABGR(r, g, b);
      }
    }

    this.offCtx.putImageData(this.imgData, 0, 0);

    // 3. Draw 3D sprites, players, C4, grenades, tracers, particles, and smokes onto offCtx
    // Helper to project world (wx, wy, wz) -> offscreen (sx, sy, depth)
    const invDet = 1.0 / (planeX * sinY - cosY * planeY);
    const project = (wx: number, wy: number, wz: number) => {
      const dx = wx - viewer.x;
      const dy = wy - viewer.y;
      const tx = invDet * (sinY * dx - cosY * dy);
      const ty = invDet * (-planeY * dx + planeX * dy); // depth in front of camera
      if (ty <= 0.12) return null;
      const sx = (RW * 0.5) * (1 + tx / ty);
      const sy = horizon - ((wz - eyeZ) * projPlane) / ty;
      return { sx, sy, depth: ty };
    };

    // Collect depth-sorted drawables
    type DrawItem = { depth: number; draw: () => void };
    const drawList: DrawItem[] = [];

    // 3a. Other players
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.alive || p.id === viewer.id) continue;
      const pr = project(p.x, p.y, p.z);
      if (!pr || pr.sx < -120 || pr.sx > RW + 120) continue;
      drawList.push({
        depth: pr.depth,
        draw: () => this.drawPlayerSprite(this.offCtx, p, viewer, pr.sx, pr.depth, projPlane, horizon, eyeZ)
      });
    }

    // 3b. Planted or Dropped C4
    if (bomb.status === 'planted' || bomb.status === 'dropped') {
      const pr = project(bomb.x, bomb.y, 0.08);
      if (pr && pr.sx > -40 && pr.sx < RW + 40) {
        drawList.push({
          depth: pr.depth,
          draw: () => {
            const col = Math.max(0, Math.min(RW - 1, pr.sx | 0));
            if (pr.depth >= this.zBuffer[col]) return;
            const size = Math.max(5, Math.min(44, (0.28 * projPlane) / pr.depth));
            this.offCtx.fillStyle = '#3f3f46';
            this.offCtx.fillRect(pr.sx - size * 0.7, pr.sy - size * 0.45, size * 1.4, size * 0.7);
            this.offCtx.fillStyle = '#18181b';
            this.offCtx.fillRect(pr.sx - size * 0.35, pr.sy - size * 0.3, size * 0.7, size * 0.38);
            const blink = bomb.status === 'planted' && Math.sin(nowSec * (bomb.fuseTimer < 8 ? 22 : 10)) > 0;
            this.offCtx.fillStyle = blink ? '#ff2a2a' : '#7f1d1d';
            this.offCtx.fillRect(pr.sx - size * 0.12, pr.sy - size * 0.22, size * 0.24, size * 0.2);
          }
        });
      }
    }

    // 3c. Thrown Grenades
    for (let i = 0; i < grenades.length; i++) {
      const g = grenades[i];
      const pr = project(g.x, g.y, g.z);
      if (!pr || pr.sx < -20 || pr.sx > RW + 20) continue;
      drawList.push({
        depth: pr.depth,
        draw: () => {
          const col = Math.max(0, Math.min(RW - 1, pr.sx | 0));
          if (pr.depth >= this.zBuffer[col]) return;
          const r = Math.max(2.5, Math.min(14, (0.09 * projPlane) / pr.depth));
          this.offCtx.fillStyle = g.kind === 'flash' ? '#e2e8f0' : '#4ade80';
          this.offCtx.beginPath();
          this.offCtx.arc(pr.sx, pr.sy, r, 0, Math.PI * 2);
          this.offCtx.fill();
        }
      });
    }

    // 3d. Volumetric Smoke Clouds (blocks vision!)
    for (let i = 0; i < smokes.length; i++) {
      const s = smokes[i];
      if (s.life <= 0) continue;
      const pr = project(s.x, s.y, 0.52);
      if (!pr) continue;
      drawList.push({
        depth: pr.depth,
        draw: () => {
          const fade = Math.min(1, s.life / 2.2) * Math.min(1, (s.maxLife - s.life) / 0.45 + 0.2);
          const radPx = (s.radius * 0.95 * projPlane) / pr.depth;
          const left = Math.max(0, Math.floor(pr.sx - radPx));
          const right = Math.min(RW - 1, Math.ceil(pr.sx + radPx));
          if (right < left) return;

          // Clip vertical slices against zBuffer so smoke never bleeds through walls
          const sliceW = 4;
          for (let sx = left; sx <= right; sx += sliceW) {
            if (pr.depth > this.zBuffer[sx] + 0.35) continue;
            const normX = (sx - pr.sx) / Math.max(1, radPx);
            const hFactor = Math.sqrt(Math.max(0, 1 - normX * normX));
            const colH = radPx * 1.45 * hFactor;
            const alpha = Math.min(0.95, fade * (0.72 + 0.25 * hFactor));
            this.offCtx.fillStyle = `rgba(206, 214, 224, ${alpha.toFixed(2)})`;
            this.offCtx.fillRect(sx, pr.sy - colH * 0.65, sliceW + 1, colH * 1.35);
          }
        }
      });
    }

    // Sort far-to-near and draw
    drawList.sort((a, b) => b.depth - a.depth);
    for (let i = 0; i < drawList.length; i++) {
      drawList[i].draw();
    }

    // 3e. Bullet Tracers
    for (let i = 0; i < tracers.length; i++) {
      const tr = tracers[i];
      const p1 = project(tr.x1, tr.y1, tr.z1);
      const p2 = project(tr.x2, tr.y2, tr.z2);
      if (!p1 || !p2) continue;
      const midCol = Math.max(0, Math.min(RW - 1, ((p1.sx + p2.sx) * 0.5) | 0));
      if (Math.min(p1.depth, p2.depth) > this.zBuffer[midCol] + 0.3) continue;
      const alpha = Math.max(0, tr.life / tr.maxLife);
      this.offCtx.strokeStyle = tr.color;
      this.offCtx.globalAlpha = alpha * 0.85;
      this.offCtx.lineWidth = tr.thick ? 2.5 : 1.3;
      this.offCtx.beginPath();
      this.offCtx.moveTo(p1.sx, p1.sy);
      this.offCtx.lineTo(p2.sx, p2.sy);
      this.offCtx.stroke();
      this.offCtx.globalAlpha = 1;
    }

    // 3f. Impact Particles
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      const pr = project(pt.x, pt.y, pt.z);
      if (!pr || pr.sx < 0 || pr.sx >= RW) continue;
      if (pr.depth >= this.zBuffer[pr.sx | 0]) continue;
      const sz = Math.max(1.5, Math.min(8, (pt.size * projPlane) / pr.depth));
      this.offCtx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      this.offCtx.fillStyle = pt.color;
      this.offCtx.fillRect(pr.sx - sz * 0.5, pr.sy - sz * 0.5, sz, sz);
      this.offCtx.globalAlpha = 1;
    }

    // 4. Blit offscreen 3D frame to main display canvas (crisp nearest scaling)
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.offCanvas, 0, 0, canvasW, canvasH);
    ctx.imageSmoothingEnabled = true;

    // 5. First-Person Weapon Viewmodel OR AWP Scope Overlay
    if (viewer.alive) {
      if (viewer.scopeLevel > 0 && viewer.activeWeapon === 'awp') {
        this.drawAwpScope(ctx, canvasW, canvasH);
      } else {
        this.drawViewmodel(ctx, canvasW, canvasH, viewer, nowSec);
        this.drawCrosshair(ctx, canvasW, canvasH, viewer, crosshairColor);
      }
    }

    // 6. Directional Damage Vignette
    if (viewer.hurtFlash > 0.01) {
      const a = Math.min(0.45, viewer.hurtFlash * 0.5);
      ctx.fillStyle = `rgba(220, 38, 38, ${a.toFixed(2)})`;
      ctx.fillRect(0, 0, canvasW, 18);
      ctx.fillRect(0, canvasH - 18, canvasW, 18);
      ctx.fillRect(0, 0, 18, canvasH);
      ctx.fillRect(canvasW - 18, 0, 18, canvasH);

      // Directional arc near center
      const relAngle = viewer.hurtAngle - viewer.yaw;
      ctx.save();
      ctx.translate(canvasW * 0.5, canvasH * 0.5);
      ctx.rotate(relAngle - Math.PI / 2);
      ctx.strokeStyle = `rgba(239, 68, 68, ${Math.min(0.95, viewer.hurtFlash).toFixed(2)})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(canvasW, canvasH) * 0.16, -0.45, 0.45);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Flashbang Whiteout Overlay
    if (viewer.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(248, 250, 252, ${Math.min(0.98, viewer.flashAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, canvasW, canvasH);
    }

    // 8. Tactical Minimap Radar (Top-Left)
    this.drawRadar(ctx, map, viewer, players, bomb, smokes);
  }

  private drawPlayerSprite(
    ctx: CanvasRenderingContext2D,
    p: PlayerState,
    viewer: PlayerState,
    sx: number,
    depth: number,
    projPlane: number,
    horizon: number,
    eyeZ: number
  ): void {
    const bodyHeightWorld = p.crouch ? 0.62 : 0.86;
    const baseZ = p.z;
    const topY = horizon - ((baseZ + bodyHeightWorld - eyeZ) * projPlane) / depth;
    const botY = horizon - ((baseZ - eyeZ) * projPlane) / depth;
    const h = Math.max(8, botY - topY);
    const w = h * (p.crouch ? 0.54 : 0.42);

    const leftX = Math.floor(sx - w * 0.5);
    const rightX = Math.ceil(sx + w * 0.5);
    // Check visibility against zBuffer across sprite width (clip partially occluded players)
    let visLeft = -1;
    let visRight = -1;
    for (let x = Math.max(0, leftX); x <= Math.min(RW - 1, rightX); x++) {
      if (depth < this.zBuffer[x]) {
        if (visLeft === -1) visLeft = x;
        visRight = x;
      }
    }
    if (visLeft === -1) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(visLeft, 0, visRight - visLeft + 1, RH);
    ctx.clip();

    const isCT = p.team === 'CT';
    const isFFA = p.team === 'FFA';
    const primaryCol = isFFA ? p.avatarColor : isCT ? '#2563eb' : '#d97706';
    const darkCol = isFFA ? '#1e293b' : isCT ? '#1e3a5f' : '#78350f';
    const helmetCol = isFFA ? '#e2e8f0' : isCT ? '#1d4ed8' : '#b45309';

    // Distance fog dimming
    const dim = Math.max(0.35, 1 - depth / 28);
    ctx.globalAlpha = 1;

    // Legs with walk bob
    const legH = h * 0.36;
    const legW = w * 0.28;
    const step = Math.sin(p.walkPhase) * h * 0.04;
    ctx.fillStyle = darkCol;
    ctx.fillRect(sx - w * 0.32, botY - legH + step, legW, legH - Math.max(0, step));
    ctx.fillRect(sx + w * 0.04, botY - legH - step, legW, legH - Math.max(0, -step));

    // Torso / Tactical Vest
    const torsoTop = topY + h * 0.22;
    const torsoH = h * 0.44;
    ctx.fillStyle = primaryCol;
    ctx.fillRect(sx - w * 0.42, torsoTop, w * 0.84, torsoH);
    // Vest plate accent
    ctx.fillStyle = darkCol;
    ctx.fillRect(sx - w * 0.28, torsoTop + torsoH * 0.12, w * 0.56, torsoH * 0.65);

    // Arms & Rifle silhouette
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(sx - w * 0.1, torsoTop + torsoH * 0.34, w * 0.64, Math.max(2, h * 0.075));

    // Head + Helmet / Balaclava (clear visual target for headshots!)
    const headR = Math.max(2.5, h * 0.125);
    const headY = topY + headR * 1.05;
    ctx.fillStyle = '#f1c27d';
    ctx.beginPath();
    ctx.arc(sx, headY, headR * 0.85, 0, Math.PI * 2);
    ctx.fill();
    // Helmet / Hat cap
    ctx.fillStyle = helmetCol;
    ctx.beginPath();
    ctx.arc(sx, headY - headR * 0.12, headR, Math.PI, Math.PI * 2);
    ctx.fill();
    // Visor / Goggles
    ctx.fillStyle = isCT ? '#38bdf8' : '#18181b';
    ctx.fillRect(sx - headR * 0.58, headY - headR * 0.15, headR * 1.16, Math.max(1.5, headR * 0.35));

    // Muzzle flash star when enemy is shooting
    if (p.muzzleFlash > 0) {
      ctx.fillStyle = '#fef08a';
      const mr = Math.max(4, h * 0.14);
      ctx.beginPath();
      ctx.arc(sx + w * 0.42, torsoTop + torsoH * 0.38, mr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distance shading veil
    if (dim < 0.92) {
      ctx.fillStyle = `rgba(15, 23, 42, ${((1 - dim) * 0.48).toFixed(2)})`;
      ctx.fillRect(sx - w * 0.48, topY, w * 0.96, h);
    }

    // Teammate name & HP bar (or spotted close enemy indicator)
    const isTeammate = viewer.team !== 'FFA' && p.team === viewer.team;
    if (isTeammate && depth < 24) {
      const barW = Math.max(22, Math.min(52, w * 1.1));
      const barY = topY - 10;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(sx - barW * 0.5, barY, barW, 4);
      ctx.fillStyle = isCT ? '#38bdf8' : '#fbbf24';
      ctx.fillRect(sx - barW * 0.5, barY, barW * (Math.max(0, p.hp) / 100), 4);
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = isCT ? '#7dd3fc' : '#fde68a';
      ctx.fillText(p.name.slice(0, 10), sx, barY - 2);
    }

    ctx.restore();
  }

  private drawViewmodel(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    viewer: PlayerState,
    nowSec: number
  ): void {
    const weapon: WeaponId = viewer.activeWeapon;
    const scale = Math.min(w / 1280, h / 720);
    const speed = Math.hypot(viewer.vx, viewer.vy);
    const bobX = Math.cos(viewer.walkPhase * 0.5) * Math.min(1, speed / 3.5) * 14 * scale;
    const bobY = Math.abs(Math.sin(viewer.walkPhase * 0.5)) * Math.min(1, speed / 3.5) * 12 * scale;
    const recoilPush = viewer.recoilPitch * 280 * scale;
    const reloadDip = viewer.reloadTimer > 0 ? Math.sin(nowSec * 9) * 18 * scale + 55 * scale : 0;

    ctx.save();
    ctx.translate(w * 0.68 + bobX, h * 0.78 + bobY + recoilPush + reloadDip);
    ctx.scale(scale, scale);

    // Muzzle flash star behind barrel tip
    if (viewer.muzzleFlash > 0 && weapon !== 'knife' && weapon !== 'flash' && weapon !== 'smoke' && weapon !== 'c4') {
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4 + nowSec * 12;
        const rad = i % 2 === 0 ? 52 : 18;
        const px = -148 + Math.cos(ang) * rad;
        const py = -92 + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Glove / Forearm
    const gloveCol = viewer.team === 'CT' ? '#1e3a8a' : '#7c2d12';
    ctx.fillStyle = gloveCol;
    ctx.beginPath();
    ctx.moveTo(40, 175);
    ctx.lineTo(135, 175);
    ctx.lineTo(95, 25);
    ctx.lineTo(10, 35);
    ctx.closePath();
    ctx.fill();

    if (weapon === 'knife') {
      // Tactical Knife blade
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(-10, 10);
      ctx.lineTo(-120, -110);
      ctx.lineTo(-78, -115);
      ctx.lineTo(18, -15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.fillRect(-10, 5, 36, 54);
    } else if (weapon === 'flash' || weapon === 'smoke') {
      ctx.fillStyle = weapon === 'flash' ? '#e2e8f0' : '#4ade80';
      ctx.fillRect(-26, -68, 54, 96);
      ctx.fillStyle = weapon === 'flash' ? '#38bdf8' : '#166534';
      ctx.fillRect(-26, -24, 54, 18);
      ctx.fillStyle = '#334155';
      ctx.fillRect(-14, -84, 28, 18);
    } else if (weapon === 'c4') {
      ctx.fillStyle = '#71717a';
      ctx.fillRect(-75, -55, 130, 88);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(-48, -38, 76, 36);
      ctx.fillStyle = '#ef4444';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('7355608', -42, -14);
    } else if (weapon === 'usp' || weapon === 'glock' || weapon === 'deagle') {
      const isDeagle = weapon === 'deagle';
      const slideCol = isDeagle ? '#cbd5e1' : weapon === 'usp' ? '#334155' : '#1e293b';
      // Pistol slide
      ctx.fillStyle = slideCol;
      ctx.fillRect(-115, -66, isDeagle ? 168 : 148, isDeagle ? 38 : 30);
      // Barrel / Suppressor
      if (weapon === 'usp') {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-175, -60, 62, 18);
      }
      // Grip
      ctx.fillStyle = '#18181b';
      ctx.fillRect(4, -36, 42, 82);
    } else if (weapon === 'ak47') {
      // Iconic AK-47 wood + receiver + curved mag
      ctx.fillStyle = '#9a4f22'; // wood handguard
      ctx.fillRect(-130, -68, 76, 26);
      ctx.fillStyle = '#1e293b'; // barrel + gas tube
      ctx.fillRect(-215, -64, 90, 12);
      ctx.fillStyle = '#27272a'; // receiver
      ctx.fillRect(-56, -72, 138, 36);
      ctx.fillStyle = '#78350f'; // wood stock
      ctx.fillRect(78, -58, 95, 42);
      // Curved magazine
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.moveTo(-48, -36);
      ctx.lineTo(-16, -36);
      ctx.lineTo(-32, 34);
      ctx.lineTo(-64, 24);
      ctx.closePath();
      ctx.fill();
    } else if (weapon === 'm4a1') {
      // M4A1 Carbine black tactical rifle + carry handle + suppressor
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-220, -62, 92, 12); // barrel/suppressor
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-132, -68, 86, 26); // handguard
      ctx.fillStyle = '#27272a';
      ctx.fillRect(-48, -74, 134, 38); // receiver
      ctx.fillRect(-34, -92, 88, 18); // top rail/sight
      ctx.fillStyle = '#334155';
      ctx.fillRect(-32, -36, 30, 56); // mag
    } else if (weapon === 'mp5') {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-165, -60, 210, 32);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-62, -28, 22, 62); // slim SMG mag
      ctx.fillRect(-185, -56, 24, 14); // muzzle
    } else if (weapon === 'awp') {
      // Olive-green AWP chassis + long heavy barrel + scope
      ctx.fillStyle = '#18181b';
      ctx.fillRect(-255, -64, 140, 11); // heavy barrel
      ctx.fillStyle = '#3f6212'; // classic AWP green body
      ctx.fillRect(-122, -66, 230, 38);
      // Sniper Scope
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-72, -104, 128, 24);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(50, -100, 6, 16);
    }

    ctx.restore();
  }

  private drawAwpScope(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.42;

    // Black mask outside circular lens using even-odd fill
    ctx.save();
    ctx.fillStyle = '#020408';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    // Crisp mil-dot reticle
    ctx.strokeStyle = 'rgba(10, 10, 14, 0.92)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    // Thick outer post bars
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx - r * 0.35, cy);
    ctx.moveTo(cx + r * 0.35, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy + r * 0.35);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    // Center red dot
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawCrosshair(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    viewer: PlayerState,
    color: string
  ): void {
    const cx = Math.round(w * 0.5);
    const cy = Math.round(h * 0.5);
    const speed = Math.hypot(viewer.vx, viewer.vy);
    const spread = computeWeaponSpread(viewer, speed);
    const gap = Math.round(4 + spread * 340);
    const len = 9;

    ctx.save();
    // Dark outline for contrast against bright sandstone
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - gap - len, cy);
    ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy);
    ctx.lineTo(cx + gap + len, cy);
    ctx.moveTo(cx, cy - gap - len);
    ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap);
    ctx.lineTo(cx, cy + gap + len);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - gap - len, cy);
    ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy);
    ctx.lineTo(cx + gap + len, cy);
    ctx.moveTo(cx, cy - gap - len);
    ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap);
    ctx.lineTo(cx, cy + gap + len);
    ctx.stroke();

    // Hitmarker X (gold double-X for headshot!)
    if (viewer.hitMarker > 0) {
      const hs = viewer.hitMarkerHead;
      ctx.strokeStyle = hs ? '#facc15' : '#f87171';
      ctx.lineWidth = hs ? 2.6 : 2;
      const d1 = 6;
      const d2 = hs ? 16 : 12;
      ctx.beginPath();
      ctx.moveTo(cx - d2, cy - d2);
      ctx.lineTo(cx - d1, cy - d1);
      ctx.moveTo(cx + d2, cy - d2);
      ctx.lineTo(cx + d1, cy - d1);
      ctx.moveTo(cx - d2, cy + d2);
      ctx.lineTo(cx - d1, cy + d1);
      ctx.moveTo(cx + d2, cy + d2);
      ctx.lineTo(cx + d1, cy + d1);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRadar(
    ctx: CanvasRenderingContext2D,
    map: TacticalMap,
    viewer: PlayerState,
    players: PlayerState[],
    bomb: BombState,
    smokes: SmokeCloud[]
  ): void {
    const size = 148;
    const pad = 14;
    const cx = pad + size * 0.5;
    const cy = pad + size * 0.5;
    const radius = size * 0.5;
    const zoom = 6.2; // pixels per world tile

    ctx.save();
    // Circular radar frame
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 16, 26, 0.78)';
    ctx.fill();
    ctx.clip();

    // Rotate map so viewer always faces UP on radar
    ctx.translate(cx, cy);
    ctx.rotate(-viewer.yaw - Math.PI * 0.5);
    ctx.translate(-viewer.x * zoom, -viewer.y * zoom);

    // Draw walls
    ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const t = map.grid[y * map.w + x];
        if (t !== 0) {
          ctx.fillStyle = t === 3 ? 'rgba(217, 119, 6, 0.52)' : 'rgba(148, 163, 184, 0.42)';
          ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
        }
      }
    }

    // Bombsite A & B zones
    ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
    ctx.beginPath();
    ctx.arc(map.siteA.x * zoom, map.siteA.y * zoom, map.siteA.radius * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.beginPath();
    ctx.arc(map.siteB.x * zoom, map.siteB.y * zoom, map.siteB.radius * zoom, 0, Math.PI * 2);
    ctx.fill();

    // Smokes on radar
    for (let i = 0; i < smokes.length; i++) {
      const s = smokes[i];
      if (s.life <= 0) continue;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.beginPath();
      ctx.arc(s.x * zoom, s.y * zoom, s.radius * zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bomb blip
    if (bomb.status === 'planted' || bomb.status === 'dropped') {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(bomb.x * zoom - 3.5, bomb.y * zoom - 3.5, 7, 7);
    }

    // Players on radar (teammates always visible; enemies when firing/spotted)
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.alive || p.id === viewer.id) continue;
      const isMate = viewer.team !== 'FFA' && p.team === viewer.team;
      if (!isMate && p.spottedTimer <= 0) continue;
      ctx.fillStyle = isMate ? (p.team === 'CT' ? '#38bdf8' : '#fbbf24') : '#ef4444';
      ctx.beginPath();
      ctx.arc(p.x * zoom, p.y * zoom, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Viewer arrow + FOV cone in center of radar
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius * 0.48, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx - 4.5, cy + 4);
    ctx.lineTo(cx + 4.5, cy + 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export function getWeaponDisplayInfo(w: WeaponId): { name: string; shortName: string } {
  const def = WEAPONS[w];
  return { name: def.name, shortName: def.shortName };
}
