import { TerrainOp, TerrainType, WORLD_H, WORLD_W } from './types';

// Deterministic Mulberry32 PRNG so host & all LAN clients carve the exact same terrain from a single seed!
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Palette {
  rimTop: string;
  rimHighlight: string;
  rimSub: string;
  strata: string[];
  vein: string;
  scorchOuter: string;
  scorchInner: string;
  girderBase: string;
  girderLight: string;
  girderDark: string;
}

const PALETTES: Record<TerrainType, Palette> = {
  'Canyon Ridge': {
    rimTop: '#A3E635',
    rimHighlight: '#FCD34D',
    rimSub: '#65402B',
    strata: ['#4A2E23', '#3D231C', '#311B19', '#241417', '#190E13'],
    vein: 'rgba(251, 146, 60, 0.16)',
    scorchOuter: 'rgba(18, 9, 8, 0.85)',
    scorchInner: 'rgba(251, 146, 60, 0.36)',
    girderBase: '#64748B',
    girderLight: '#CBD5E1',
    girderDark: '#1E293B'
  },
  'Twin Islands': {
    rimTop: '#34D399',
    rimHighlight: '#A7F3D0',
    rimSub: '#334155',
    strata: ['#334155', '#273447', '#1E293B', '#162032', '#0F172A'],
    vein: 'rgba(56, 189, 248, 0.16)',
    scorchOuter: 'rgba(8, 12, 20, 0.88)',
    scorchInner: 'rgba(244, 114, 182, 0.25)',
    girderBase: '#64748B',
    girderLight: '#E2E8F0',
    girderDark: '#1E293B'
  },
  'Cavern Arches': {
    rimTop: '#22D3EE',
    rimHighlight: '#CFFAFE',
    rimSub: '#3B2F4A',
    strata: ['#2D2A42', '#242038', '#1C192E', '#151324', '#0E0C1A'],
    vein: 'rgba(34, 211, 238, 0.22)',
    scorchOuter: 'rgba(10, 8, 22, 0.9)',
    scorchInner: 'rgba(167, 139, 250, 0.34)',
    girderBase: '#475569',
    girderLight: '#94A3B8',
    girderDark: '#0F172A'
  }
};

export interface TerrainTheme {
  skyTop: string;
  skyMid: string;
  skyBot: string;
  sunColor: string;
  sunGlow: string;
  mountainFar: string;
  mountainNear: string;
  waterTop: string;
  waterMid: string;
  waterBot: string;
  waterFoam: string;
  cloudTint: string;
  emberColor: string;
}

export const TERRAIN_THEMES: Record<TerrainType, TerrainTheme> = {
  'Canyon Ridge': {
    skyTop: '#0B1026',
    skyMid: '#3B1D47',
    skyBot: '#D9643A',
    sunColor: '#FDE68A',
    sunGlow: 'rgba(251, 146, 60, 0.45)',
    mountainFar: '#261430',
    mountainNear: '#1B1022',
    waterTop: 'rgba(14, 116, 144, 0.78)',
    waterMid: 'rgba(12, 74, 110, 0.9)',
    waterBot: 'rgba(6, 28, 46, 0.98)',
    waterFoam: 'rgba(253, 186, 116, 0.65)',
    cloudTint: 'rgba(254, 202, 160, 0.14)',
    emberColor: '#FDBA74'
  },
  'Twin Islands': {
    skyTop: '#081426',
    skyMid: '#1C355E',
    skyBot: '#F4726A',
    sunColor: '#FEF3C7',
    sunGlow: 'rgba(244, 114, 106, 0.4)',
    mountainFar: '#142B47',
    mountainNear: '#0D1E34',
    waterTop: 'rgba(14, 165, 233, 0.72)',
    waterMid: 'rgba(3, 105, 161, 0.9)',
    waterBot: 'rgba(7, 35, 64, 0.98)',
    waterFoam: 'rgba(224, 242, 254, 0.75)',
    cloudTint: 'rgba(255, 237, 213, 0.18)',
    emberColor: '#E0F2FE'
  },
  'Cavern Arches': {
    skyTop: '#060612',
    skyMid: '#141736',
    skyBot: '#29486E',
    sunColor: '#A5F3FC',
    sunGlow: 'rgba(34, 211, 238, 0.3)',
    mountainFar: '#0C0F24',
    mountainNear: '#0A0B1A',
    waterTop: 'rgba(34, 211, 238, 0.6)',
    waterMid: 'rgba(22, 78, 99, 0.88)',
    waterBot: 'rgba(6, 24, 38, 0.98)',
    waterFoam: 'rgba(165, 243, 252, 0.7)',
    cloudTint: 'rgba(165, 243, 252, 0.08)',
    emberColor: '#67E8F9'
  }
};

export class DestructibleTerrain {
  public readonly width = WORLD_W;
  public readonly height = WORLD_H;
  public readonly mask: Uint8Array;
  public readonly seed: number;
  public readonly type: TerrainType;
  public canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private palette: Palette;
  private hasVisual: boolean;

  constructor(seed: number, type: TerrainType, withVisual = true) {
    this.seed = seed >>> 0;
    this.type = type;
    this.palette = PALETTES[type];
    this.mask = new Uint8Array(this.width * this.height);
    this.hasVisual = withVisual && typeof document !== 'undefined';

    if (this.hasVisual) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.width;
      this.canvas.height = this.height;
      this.ctx = this.canvas.getContext('2d');
    }

    this.generate();
  }

  private generate(): void {
    const rng = mulberry32(this.seed);
    const w = this.width;
    const h = this.height;
    this.mask.fill(0);

    // Build harmonic height profiles
    const ph1 = rng() * Math.PI * 2;
    const ph2 = rng() * Math.PI * 2;
    const ph3 = rng() * Math.PI * 2;
    const ph4 = rng() * Math.PI * 2;

    if (this.type === 'Canyon Ridge') {
      for (let x = 0; x < w; x++) {
        const u = x / w;
        // Dramatic twin plateaus with a central canyon ridge & flanking mesas
        const mesa =
          Math.exp(-Math.pow((u - 0.5) / 0.14, 2)) * 210 +
          Math.exp(-Math.pow((u - 0.16) / 0.16, 2)) * 125 +
          Math.exp(-Math.pow((u - 0.84) / 0.16, 2)) * 130;
        const valleyDip =
          Math.exp(-Math.pow((u - 0.34) / 0.085, 2)) * 110 +
          Math.exp(-Math.pow((u - 0.66) / 0.085, 2)) * 110;
        const waves =
          Math.sin(u * Math.PI * 4 + ph1) * 32 +
          Math.sin(u * Math.PI * 9 + ph2) * 18 +
          Math.sin(u * Math.PI * 19 + ph3) * 8 +
          Math.sin(u * Math.PI * 37 + ph4) * 3;
        // Slight drop at outer ocean edges
        const edgeFade = Math.max(0, Math.min(1, Math.min(u / 0.06, (1 - u) / 0.06)));
        const surfaceY = Math.round(
          Math.max(240, Math.min(820, 690 - mesa + valleyDip + waves + (1 - edgeFade) * 190))
        );
        for (let y = surfaceY; y < h; y++) {
          this.mask[y * w + x] = 1;
        }
      }
      // Subtle natural canyon cutout cave window in the central ridge
      this.carveMaskCircle(w * 0.5, 650 + (rng() - 0.5) * 40, 58 + rng() * 18);
    } else if (this.type === 'Twin Islands') {
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const leftIsland = Math.exp(-Math.pow((u - 0.27) / 0.19, 2.8)) * 410;
        const rightIsland = Math.exp(-Math.pow((u - 0.73) / 0.19, 2.8)) * 420;
        const midAtoll = Math.exp(-Math.pow((u - 0.5) / 0.065, 2.2)) * 270;
        const islandH = Math.max(leftIsland, rightIsland, midAtoll);
        const waves =
          Math.sin(u * Math.PI * 6 + ph1) * 28 +
          Math.sin(u * Math.PI * 13 + ph2) * 16 +
          Math.sin(u * Math.PI * 26 + ph3) * 7;
        const baseY = 935 - islandH + waves * (islandH > 120 ? 1 : 0.2);
        const surfaceY = Math.round(Math.max(260, Math.min(h + 20, baseY)));
        for (let y = surfaceY; y < h; y++) {
          this.mask[y * w + x] = 1;
        }
      }
      // Add floating sky islet arch bridge above center atoll for vertical trickshots
      const bridgeY = 470 + (rng() - 0.5) * 40;
      for (let x = Math.floor(w * 0.41); x < Math.floor(w * 0.59); x++) {
        const t = (x - w * 0.5) / (w * 0.09);
        const archTop = Math.round(bridgeY + t * t * 38 + Math.sin(x * 0.04 + ph1) * 5);
        const archBot = Math.round(archTop + 34 - Math.abs(t) * 14);
        for (let y = archTop; y < archBot; y++) {
          if (y > 80 && y < h) this.mask[y * w + x] = 1;
        }
      }
    } else {
      // Cavern Arches: dramatic towering stone arches + multi-tier rock shelves
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const base =
          640 -
          Math.sin(u * Math.PI * 3 + ph1) * 95 -
          Math.sin(u * Math.PI * 7 + ph2) * 42 -
          Math.sin(u * Math.PI * 15 + ph3) * 16;
        const edgeBoost = Math.pow(Math.abs(u - 0.5) * 2, 2.5) * 160;
        const surfaceY = Math.round(Math.max(280, Math.min(815, base - edgeBoost * 0.6)));
        for (let y = surfaceY; y < h; y++) {
          this.mask[y * w + x] = 1;
        }
      }
      // Carve sweeping subterranean arches through the landmass
      const archCount = 3;
      for (let i = 0; i < archCount; i++) {
        const ax = w * (0.24 + i * 0.26 + (rng() - 0.5) * 0.05);
        const ay = 665 + (rng() - 0.5) * 70;
        const ar = 76 + rng() * 26;
        this.carveMaskCircle(ax, ay, ar);
        this.carveMaskCircle(ax + (rng() - 0.5) * 44, ay + 45, ar * 0.72);
      }
      // Add two high stone arch bridges overhead for tactical sniper roosts
      const spans = [
        { cx: w * 0.31, cy: 365, hw: 210 },
        { cx: w * 0.69, cy: 385, hw: 210 }
      ];
      for (const sp of spans) {
        for (let x = Math.floor(sp.cx - sp.hw); x < Math.floor(sp.cx + sp.hw); x++) {
          if (x < 0 || x >= w) continue;
          const t = (x - sp.cx) / sp.hw;
          const top = Math.round(sp.cy + t * t * 52 + Math.sin(x * 0.03 + ph2) * 6);
          const bot = Math.round(top + 48 * (1 - t * t * 0.45));
          for (let y = top; y < bot; y++) {
            if (y > 90 && y < h) this.mask[y * w + x] = 1;
          }
        }
      }
    }

    if (this.hasVisual && this.ctx) {
      this.renderFullBitmap(rng);
    }
  }

  private carveMaskCircle(cx: number, cy: number, r: number): void {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * this.width;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) {
          this.mask[row + x] = 0;
        }
      }
    }
  }

  private renderFullBitmap(rng: () => number): void {
    const ctx = this.ctx!;
    const w = this.width;
    const h = this.height;
    const img = ctx.createImageData(w, h);
    const data = img.data;
    const pal = this.palette;

    const strataRgb = pal.strata.map(hexToRgb);
    const rimTopRgb = hexToRgb(pal.rimTop);
    const rimHiRgb = hexToRgb(pal.rimHighlight);
    const rimSubRgb = hexToRgb(pal.rimSub);

    const pPhase = rng() * 100;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      const waveOff = Math.sin(y * 0.045 + pPhase) * 14;
      for (let x = 0; x < w; x++) {
        if (!this.mask[row + x]) continue;
        const idx = (row + x) * 4;

        // Check distance to nearest open pixel above (for luminous grass/mineral crust rim!)
        let airAbove = 0;
        for (let k = 1; k <= 12; k++) {
          if (y - k < 0 || !this.mask[(y - k) * w + x]) {
            airAbove = k;
            break;
          }
        }

        // Check overhang bottom pixel (subtle dark rim underneath arches)
        const airBelow = y + 3 >= h || !this.mask[(y + 3) * w + x];

        if (airAbove > 0 && airAbove <= 4) {
          const blend = (airAbove - 1) / 3;
          const col = blend < 0.35 ? rimHiRgb : rimTopRgb;
          data[idx] = col[0];
          data[idx + 1] = col[1];
          data[idx + 2] = col[2];
          data[idx + 3] = 255;
        } else if (airAbove > 4 && airAbove <= 10) {
          data[idx] = rimSubRgb[0];
          data[idx + 1] = rimSubRgb[1];
          data[idx + 2] = rimSubRgb[2];
          data[idx + 3] = 255;
        } else {
          // Layered geological strata + micro rock grain noise
          const bandVal =
            Math.floor(
              (y + waveOff + Math.sin(x * 0.011 + pPhase) * 28 + Math.sin(x * 0.041) * 9) / 48
            ) % strataRgb.length;
          const safeIdx = ((bandVal % strataRgb.length) + strataRgb.length) % strataRgb.length;
          const base = strataRgb[safeIdx];
          const grain = (((x * 374761393 + y * 668265263) ^ (x * y)) & 15) - 7;
          const shadow = airBelow ? -14 : 0;
          const depthDark = Math.max(0, (y - 520) / 440) * 14;
          data[idx] = clampByte(base[0] + grain * 1.1 + shadow - depthDark);
          data[idx + 1] = clampByte(base[1] + grain * 1.0 + shadow - depthDark);
          data[idx + 2] = clampByte(base[2] + grain * 1.2 + shadow - depthDark * 0.7);
          data[idx + 3] = 255;
        }
      }
    }

    ctx.putImageData(img, 0, 0);

    // Overlay delicate diagonal mineral veins & glowing strata highlights masked to solid terrain
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.strokeStyle = pal.vein;
    ctx.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      const sx = rng() * w;
      const sy = 260 + rng() * (h - 280);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(
        sx + (rng() - 0.5) * 260,
        sy + (rng() - 0.5) * 120,
        sx + (rng() - 0.5) * 420,
        sy + (rng() - 0.5) * 180
      );
      ctx.stroke();
    }

    // Subtle cavern crystalline specks
    for (let i = 0; i < 190; i++) {
      const px = rng() * w;
      const py = 280 + rng() * (h - 300);
      ctx.fillStyle = this.type === 'Cavern Arches'
        ? `rgba(103, 232, 249, ${(0.08 + rng() * 0.22).toFixed(2)})`
        : `rgba(255, 255, 255, ${(0.03 + rng() * 0.08).toFixed(2)})`;
      ctx.fillRect(px, py, 2 + rng() * 3, 2 + rng() * 2);
    }

    // Subtle dark depth vignette near sea floor
    const deepGrad = ctx.createLinearGradient(0, h - 180, 0, h);
    deepGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    deepGrad.addColorStop(1, 'rgba(3, 6, 13, 0.55)');
    ctx.fillStyle = deepGrad;
    ctx.fillRect(0, h - 180, w, 180);
    ctx.restore();
  }

  public isSolid(x: number, y: number): boolean {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || ix >= this.width || iy < 0) return false;
    if (iy >= this.height) return false;
    return this.mask[iy * this.width + ix] === 1;
  }

  public getSurfaceY(x: number, startY = 0): number {
    const ix = Math.max(0, Math.min(this.width - 1, x | 0));
    const sy = Math.max(0, startY | 0);
    for (let y = sy; y < this.height; y++) {
      if (this.mask[y * this.width + ix] === 1) return y;
    }
    return this.height;
  }

  // Computes ground slope angle in radians for realistic tank tread tilt
  public getSlopeAngle(x: number, y: number): number {
    const leftX = Math.max(0, Math.min(this.width - 1, Math.round(x - 10)));
    const rightX = Math.max(0, Math.min(this.width - 1, Math.round(x + 10)));
    const ly = this.findLocalSurface(leftX, y);
    const ry = this.findLocalSurface(rightX, y);
    const raw = Math.atan2(ry - ly, Math.max(1, rightX - leftX));
    return Math.max(-0.72, Math.min(0.72, raw));
  }

  private findLocalSurface(ix: number, nearY: number): number {
    const start = Math.max(0, Math.round(nearY - 26));
    const end = Math.min(this.height - 1, Math.round(nearY + 26));
    for (let y = start; y <= end; y++) {
      if (this.mask[y * this.width + ix] === 1) return y;
    }
    return nearY;
  }

  // Estimates surface normal pointing into open air using a circular neighborhood kernel
  public getNormal(x: number, y: number): { nx: number; ny: number } {
    let nx = 0;
    let ny = 0;
    const sampleR = 6;
    for (let dy = -sampleR; dy <= sampleR; dy += 2) {
      for (let dx = -sampleR; dx <= sampleR; dx += 2) {
        if (dx === 0 && dy === 0) continue;
        if (this.isSolid(x + dx, y + dy)) {
          nx -= dx;
          ny -= dy;
        }
      }
    }
    const len = Math.hypot(nx, ny);
    if (len < 0.001) return { nx: 0, ny: -1 };
    return { nx: nx / len, ny: ny / len };
  }

  public applyOp(op: TerrainOp): void {
    switch (op.kind) {
      case 'crater':
        this.carveCrater(op.x, op.y, op.r, op.scorch !== false);
        break;
      case 'laser':
        this.carveLaser(op.x1, op.y1, op.x2, op.y2, op.r);
        break;
      case 'girder':
        this.stampGirder(op.x, op.y, op.angle, op.len, op.thick);
        break;
      case 'quake':
        this.applyQuake(op.seed, op.intensity);
        break;
    }
  }

  public carveCrater(cx: number, cy: number, radius: number, scorch = true): void {
    const r = Math.max(4, radius);
    this.carveMaskCircle(cx, cy, r);

    if (this.ctx) {
      const ctx = this.ctx;
      ctx.save();
      // Charred scorch ring painted ONLY onto remaining solid terrain pixels
      if (scorch) {
        ctx.globalCompositeOperation = 'source-atop';
        const g = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r + 14);
        g.addColorStop(0, this.palette.scorchInner);
        g.addColorStop(0.38, this.palette.scorchOuter);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 14, 0, Math.PI * 2);
        ctx.fill();
      }
      // Clean pixel carve out of the visual bitmap
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  public carveLaser(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.ceil(dist / Math.max(4, radius * 0.55)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      this.carveMaskCircle(px, py, radius);
    }

    if (this.ctx) {
      const ctx = this.ctx;
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.lineWidth = radius * 2 + 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(10, 14, 26, 0.9)';
      ctx.lineWidth = radius * 2 + 5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = radius * 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  public stampGirder(cx: number, cy: number, angle: number, len: number, thick: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const halfL = len * 0.5;
    const halfT = thick * 0.5;
    const maxD = Math.ceil(Math.hypot(halfL, halfT)) + 2;
    const x0 = Math.max(0, Math.floor(cx - maxD));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + maxD));
    const y0 = Math.max(0, Math.floor(cy - maxD));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + maxD));

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * this.width;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const lx = dx * cos + dy * sin;
        const ly = -dx * sin + dy * cos;
        if (Math.abs(lx) <= halfL && Math.abs(ly) <= halfT) {
          this.mask[row + x] = 1;
        }
      }
    }

    if (this.ctx) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = this.palette.girderBase;
      ctx.fillRect(-halfL, -halfT, len, thick);

      // Steel truss diagonal rivets & metallic top highlight
      ctx.fillStyle = this.palette.girderLight;
      ctx.fillRect(-halfL, -halfT, len, 3);
      ctx.fillStyle = this.palette.girderDark;
      ctx.fillRect(-halfL, halfT - 3, len, 3);

      ctx.strokeStyle = this.palette.girderDark;
      ctx.lineWidth = 2;
      const segs = 6;
      const segW = len / segs;
      ctx.beginPath();
      for (let i = 0; i < segs; i++) {
        const sx = -halfL + i * segW;
        ctx.moveTo(sx, -halfT + 3);
        ctx.lineTo(sx + segW, halfT - 3);
        ctx.moveTo(sx + segW, -halfT + 3);
        ctx.lineTo(sx, halfT - 3);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-halfL + 1, -halfT + 1, len - 2, thick - 2);
      ctx.restore();
    }
  }

  public applyQuake(seed: number, intensity: number): void {
    const rng = mulberry32(seed);
    const fractures = Math.round(10 + intensity * 6);
    for (let i = 0; i < fractures; i++) {
      const x = 140 + rng() * (this.width - 280);
      const sy = this.getSurfaceY(x, 120);
      if (sy >= this.height - 20) continue;
      const r = 18 + rng() * 24;
      this.carveCrater(x, sy + rng() * 14, r, true);
      if (rng() < 0.6) {
        this.carveLaser(x, sy - 6, x + (rng() - 0.5) * 40, sy + 95 + rng() * 80, 7 + rng() * 4);
      }
    }
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}
