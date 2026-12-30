import {
  STATIC_WALLS,
  VAN_ZONE,
  VAULT_CONSOLE,
  VAULT_DOOR_RECT
} from './map';
import {
  GUARD_RADIUS,
  PLAYER_RADIUS,
  WORLD_H,
  WORLD_W,
  type FxEvent,
  type HostSnapshotPacket
} from './types';

const MAX_PARTICLES = 160;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface ShockRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  txt: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface VfxState {
  particles: Particle[];
  rings: ShockRing[];
  texts: FloatingText[];
  shake: number;
  alarmFlash: number;
}

export function createVfxState(): VfxState {
  return {
    particles: [],
    rings: [],
    texts: [],
    shake: 0,
    alarmFlash: 0
  };
}

function pushParticle(vfx: VfxState, p: Particle): void {
  if (vfx.particles.length >= MAX_PARTICLES) {
    vfx.particles.shift();
  }
  vfx.particles.push(p);
}

export function ingestFxEvents(vfx: VfxState, events: FxEvent[]): void {
  for (const ev of events) {
    const x = ev.x ?? WORLD_W * 0.5;
    const y = ev.y ?? WORLD_H * 0.5;
    switch (ev.t) {
      case 'emp': {
        vfx.rings.push({
          x,
          y,
          r: 16,
          maxR: ev.r ?? 205,
          life: 0.48,
          maxLife: 0.48,
          color: '#38BDF8'
        });
        vfx.shake = Math.max(vfx.shake, 7);
        for (let i = 0; i < 20; i++) {
          const a = (Math.PI * 2 * i) / 20 + Math.random() * 0.2;
          const spd = 90 + Math.random() * 170;
          pushParticle(vfx, {
            x,
            y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            life: 0.42,
            maxLife: 0.42,
            size: 3,
            color: i % 2 === 0 ? '#38BDF8' : '#E0F2FE'
          });
        }
        break;
      }
      case 'zap': {
        vfx.shake = Math.max(vfx.shake, 8);
        for (let i = 0; i < 14; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 60 + Math.random() * 140;
          pushParticle(vfx, {
            x,
            y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            life: 0.32,
            maxLife: 0.32,
            size: 2.8,
            color: i % 2 === 0 ? '#FB7185' : '#FEF08A'
          });
        }
        break;
      }
      case 'spark': {
        for (let i = 0; i < 6; i++) {
          const a = Math.PI * 0.25 + Math.random() * Math.PI * 0.5;
          const spd = 65 + Math.random() * 115;
          pushParticle(vfx, {
            x: x + (Math.random() - 0.5) * 14,
            y,
            vx: Math.cos(a) * spd * (Math.random() > 0.5 ? 1 : -1),
            vy: Math.sin(a) * spd,
            life: 0.34,
            maxLife: 0.34,
            size: 2.4,
            color: i % 2 === 0 ? '#F59E0B' : '#FEF08A'
          });
        }
        break;
      }
      case 'cash': {
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 50 + Math.random() * 120;
          pushParticle(vfx, {
            x,
            y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            life: 0.55,
            maxLife: 0.55,
            size: 3.5,
            color: i % 2 === 0 ? '#34D399' : '#FBBF24'
          });
        }
        if (ev.txt) {
          vfx.texts.push({ x, y: y - 16, txt: ev.txt, color: ev.c ?? '#34D399', life: 1.35, maxLife: 1.35 });
        }
        break;
      }
      case 'hit': {
        vfx.shake = Math.max(vfx.shake, 5);
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 45 + Math.random() * 90;
          pushParticle(vfx, {
            x,
            y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            life: 0.28,
            maxLife: 0.28,
            size: 3,
            color: '#FB7185'
          });
        }
        break;
      }
      case 'vault_open': {
        vfx.shake = Math.max(vfx.shake, 11);
        vfx.rings.push({
          x,
          y,
          r: 20,
          maxR: 165,
          life: 0.55,
          maxLife: 0.55,
          color: '#F59E0B'
        });
        for (let i = 0; i < 24; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 70 + Math.random() * 150;
          pushParticle(vfx, {
            x,
            y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            life: 0.52,
            maxLife: 0.52,
            size: 3.2,
            color: i % 2 === 0 ? '#F59E0B' : '#FDE68A'
          });
        }
        break;
      }
      case 'revive': {
        vfx.rings.push({
          x,
          y,
          r: 10,
          maxR: 58,
          life: 0.4,
          maxLife: 0.4,
          color: '#34D399'
        });
        if (ev.txt) {
          vfx.texts.push({ x, y: y - 16, txt: ev.txt, color: ev.c ?? '#34D399', life: 1.2, maxLife: 1.2 });
        }
        break;
      }
      case 'alarm': {
        vfx.alarmFlash = 1;
        vfx.shake = Math.max(vfx.shake, 9);
        break;
      }
      case 'toast': {
        if (ev.txt) {
          vfx.texts.push({ x, y, txt: ev.txt, color: ev.c ?? '#F8FAFC', life: 1.4, maxLife: 1.4 });
        }
        break;
      }
      default:
        break;
    }
  }
}

export function stepVfx(vfx: VfxState, dt: number): void {
  vfx.shake = Math.max(0, vfx.shake - dt * 24);
  vfx.alarmFlash = Math.max(0, vfx.alarmFlash - dt * 1.4);

  for (let i = vfx.particles.length - 1; i >= 0; i--) {
    const p = vfx.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-5 * dt);
    p.vy *= Math.exp(-5 * dt);
    p.life -= dt;
    if (p.life <= 0) vfx.particles.splice(i, 1);
  }

  for (let i = vfx.rings.length - 1; i >= 0; i--) {
    const r = vfx.rings[i];
    r.life -= dt;
    const progress = 1 - Math.max(0, r.life / r.maxLife);
    r.r = r.maxR * (0.12 + 0.88 * progress);
    if (r.life <= 0) vfx.rings.splice(i, 1);
  }

  for (let i = vfx.texts.length - 1; i >= 0; i--) {
    const t = vfx.texts[i];
    t.y -= 26 * dt;
    t.life -= dt;
    if (t.life <= 0) vfx.texts.splice(i, 1);
  }
}

/**
 * Pre-renders the entire static architectural bank floorplan, street, getaway van,
 * marble tiles, vault plating, room labels, and walls ONCE onto an offscreen canvas.
 */
export function createBankStaticCanvas(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = WORLD_W;
  off.height = WORLD_H;
  const ctx = off.getContext('2d')!;

  // 1. Exterior Blueprint Backdrop
  ctx.fillStyle = '#090E18';
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Subtle blueprint coordinate grid outside
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= WORLD_W; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, WORLD_H);
    ctx.stroke();
  }
  for (let y = 0; y <= WORLD_H; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WORLD_W, y);
    ctx.stroke();
  }

  // 2. South Street & Sidewalk (y: 830..1000)
  ctx.fillStyle = '#141B29';
  ctx.fillRect(0, 830, WORLD_W, 170);
  // Sidewalk strip
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(56, 826, 1488, 26);
  // Dashed street lane markings
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
  ctx.lineWidth = 3;
  ctx.setLineDash([28, 24]);
  ctx.beginPath();
  ctx.moveTo(20, 965);
  ctx.lineTo(WORLD_W - 20, 965);
  ctx.stroke();
  ctx.setLineDash([]);

  // 3. Bank Interior Base Floor (x: 66..1534, y: 54..820)
  ctx.fillStyle = '#111827';
  ctx.fillRect(66, 54, 1468, 766);

  // Main Lobby Marble Checker Floor (x: 348..1252, y: 560..810)
  const tileSize = 46;
  for (let gx = 348; gx < 1252; gx += tileSize) {
    for (let gy = 560; gy < 810; gy += tileSize) {
      const even = ((Math.floor((gx - 348) / tileSize) + Math.floor((gy - 560) / tileSize)) & 1) === 0;
      ctx.fillStyle = even ? '#182234' : '#141D2D';
      ctx.fillRect(gx, gy, Math.min(tileSize, 1252 - gx), Math.min(tileSize, 810 - gy));
    }
  }

  // Lobby red carpet runner from entrance to vault gate
  ctx.fillStyle = 'rgba(180, 83, 9, 0.22)';
  ctx.fillRect(740, 560, 120, 250);
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(744, 560, 112, 250);

  // West Security Room Tech Floor (x: 76..332, y: 259..462)
  ctx.fillStyle = '#0F1B2D';
  ctx.fillRect(76, 259, 256, 203);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
  ctx.lineWidth = 1;
  for (let x = 76; x <= 332; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 259);
    ctx.lineTo(x, 462);
    ctx.stroke();
  }
  for (let y = 259; y <= 462; y += 24) {
    ctx.beginPath();
    ctx.moveTo(76, y);
    ctx.lineTo(332, y);
    ctx.stroke();
  }

  // East Laser Control Room Tech Floor (x: 1268..1524, y: 259..462)
  ctx.fillStyle = '#191326';
  ctx.fillRect(1268, 259, 256, 203);
  ctx.strokeStyle = 'rgba(251, 113, 133, 0.12)';
  ctx.lineWidth = 1;
  for (let x = 1268; x <= 1524; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 259);
    ctx.lineTo(x, 462);
    ctx.stroke();
  }
  for (let y = 259; y <= 462; y += 24) {
    ctx.beginPath();
    ctx.moveTo(1268, y);
    ctx.lineTo(1524, y);
    ctx.stroke();
  }

  // Vault Vestibule Steel Floor (x: 348..1252, y: 372..545)
  ctx.fillStyle = '#131C2B';
  ctx.fillRect(348, 372, 904, 173);

  // Armored Central Vault Interior (x: 587..1013, y: 114..350)
  ctx.fillStyle = '#1B2434';
  ctx.fillRect(587, 114, 426, 236);
  // Vault brushed steel plate seams
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(598, 125, 404, 214);
  for (let x = 660; x < 1000; x += 70) {
    ctx.beginPath();
    ctx.moveTo(x, 125);
    ctx.lineTo(x, 339);
    ctx.stroke();
  }

  // 4. Getaway Van & Extraction Zone
  ctx.fillStyle = 'rgba(52, 211, 153, 0.11)';
  ctx.fillRect(VAN_ZONE.x, VAN_ZONE.y, VAN_ZONE.w, VAN_ZONE.h);
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 7]);
  ctx.strokeRect(VAN_ZONE.x, VAN_ZONE.y, VAN_ZONE.w, VAN_ZONE.h);
  ctx.setLineDash([]);

  // Parked Armored Getaway Van Graphic (bottom half of van zone)
  const vx = 720;
  const vy = 900;
  const vw = 160;
  const vh = 52;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(vx - 3, vy - 3, vw + 6, vh + 6);
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(vx, vy, vw, vh);
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 2;
  ctx.strokeRect(vx, vy, vw, vh);
  // Van windshield & roof stripes
  ctx.fillStyle = '#0EA5E9';
  ctx.fillRect(vx + vw - 26, vy + 7, 16, vh - 14);
  ctx.fillStyle = '#334155';
  ctx.fillRect(vx + 16, vy + 9, vw - 52, vh - 18);
  // Open rear doors
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(vx, vy + 4);
  ctx.lineTo(vx - 16, vy - 10);
  ctx.moveTo(vx, vy + vh - 4);
  ctx.lineTo(vx - 16, vy + vh + 10);
  ctx.stroke();

  // 5. Architectural Room Blueprint Labels
  ctx.save();
  ctx.font = '700 13px "Inter", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.fillText('MAIN LOBBY', 800, 792);
  ctx.fillText('SECURITY ROOM', 204, 286);
  ctx.fillText('LASER CONTROL', 1396, 286);
  ctx.fillText('VAULT VESTIBULE', 800, 528);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.45)';
  ctx.fillText('CENTRAL GOLD VAULT', 800, 140);
  ctx.fillStyle = 'rgba(52, 211, 153, 0.85)';
  ctx.fillText('GETAWAY VAN • DROP LOOT', 800, 870);
  ctx.restore();

  // 6. Solid Architectural Walls
  for (const w of STATIC_WALLS) {
    if (w.kind === 'vault') {
      ctx.fillStyle = '#334155';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    } else if (w.kind === 'pillar') {
      ctx.fillStyle = '#273549';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 2;
      ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
      ctx.fillStyle = '#334155';
      ctx.fillRect(w.x + 6, w.y + 6, w.w - 12, w.h - 12);
    } else if (w.kind === 'desk') {
      ctx.fillStyle = '#451A03';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 2;
      ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    } else if (w.kind === 'exterior') {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);
    } else {
      ctx.fillStyle = '#243044';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);
    }
  }

  // Vault Drill Console Floor Pad
  ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
  ctx.beginPath();
  ctx.arc(VAULT_CONSOLE.x, VAULT_CONSOLE.y, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  return off;
}

export function renderHeistFrame(
  ctx: CanvasRenderingContext2D,
  staticCanvas: HTMLCanvasElement,
  snap: HostSnapshotPacket,
  vfx: VfxState,
  selfPlayerId: string,
  canvasW: number,
  canvasH: number,
  nowMs: number
): { scale: number; offsetX: number; offsetY: number } {
  const scale = Math.min(canvasW / WORLD_W, canvasH / WORLD_H);
  const offsetX = Math.floor((canvasW - WORLD_W * scale) * 0.5);
  const offsetY = Math.floor((canvasH - WORLD_H * scale) * 0.5);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#070B13';
  ctx.fillRect(0, 0, canvasW, canvasH);

  const sx = vfx.shake > 0.2 ? (Math.random() - 0.5) * vfx.shake * 1.4 : 0;
  const sy = vfx.shake > 0.2 ? (Math.random() - 0.5) * vfx.shake * 1.4 : 0;

  ctx.save();
  ctx.translate(offsetX + sx * scale, offsetY + sy * scale);
  ctx.scale(scale, scale);

  // 1. Blit pre-rendered static bank blueprint (1 draw call!)
  ctx.drawImage(staticCanvas, 0, 0);

  // 2. Escape Zone Progress Ring when quota is met
  if (snap.lootSecured >= snap.lootGoal && snap.phase !== 'victory') {
    const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.008);
    ctx.strokeStyle = `rgba(52, 211, 153, ${0.45 + pulse * 0.5})`;
    ctx.lineWidth = 4;
    ctx.strokeRect(VAN_ZONE.x - 3, VAN_ZONE.y - 3, VAN_ZONE.w + 6, VAN_ZONE.h + 6);
    if (snap.escapeTimer > 0) {
      ctx.fillStyle = 'rgba(52, 211, 153, 0.25)';
      ctx.fillRect(VAN_ZONE.x, VAN_ZONE.y, VAN_ZONE.w * snap.escapeTimer, VAN_ZONE.h);
    }
  }

  // 3. Security Terminals (CAM-SYS & LSR-GRID)
  for (const term of snap.terminals) {
    const isOffline = term.disableSec > 0;
    const baseCol = isOffline ? '#34D399' : term.id === 'cameras' ? '#38BDF8' : '#FB7185';
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(term.x - 22, term.y - 16, 44, 32);
    ctx.strokeStyle = baseCol;
    ctx.lineWidth = 2;
    ctx.strokeRect(term.x - 22, term.y - 16, 44, 32);

    // Screen glow bar
    ctx.fillStyle = baseCol;
    ctx.fillRect(term.x - 16, term.y - 10, 32, 8);

    // Label & timer
    ctx.font = '700 10px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(term.label, term.x, term.y + 11);

    if (isOffline) {
      ctx.fillStyle = '#34D399';
      ctx.font = '700 11px "Inter", system-ui, sans-serif';
      ctx.fillText(`OFF ${Math.ceil(term.disableSec)}s`, term.x, term.y - 23);
    } else if (term.hackProg > 0) {
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(term.x, term.y, 32, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * term.hackProg);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.font = '600 10px "Inter", system-ui, sans-serif';
      ctx.fillText('[E] HACK', term.x, term.y - 23);
    }
  }

  // 4. Pulsing Red Laser Grids
  const laserPulse = 0.72 + 0.28 * Math.sin(nowMs * 0.012);
  for (const las of snap.lasers) {
    // Emitters
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(las.x1, las.y1, 5, 0, Math.PI * 2);
    ctx.arc(las.x2, las.y2, 5, 0, Math.PI * 2);
    ctx.fill();

    if (las.active) {
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.26 * laserPulse})`;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(las.x1, las.y1);
      ctx.lineTo(las.x2, las.y2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(254, 205, 211, ${0.9 * laserPulse})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(las.x1, las.y1);
      ctx.lineTo(las.x2, las.y2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(las.x1, las.y1);
      ctx.lineTo(las.x2, las.y2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // 5. Vault Door (sliding armored door) & Thermal Drill
  const slidePx = snap.vault.doorSlide * 108;
  ctx.fillStyle = '#475569';
  ctx.fillRect(
    VAULT_DOOR_RECT.x + slidePx,
    VAULT_DOOR_RECT.y,
    VAULT_DOOR_RECT.w,
    VAULT_DOOR_RECT.h
  );
  ctx.strokeStyle = snap.vault.doorOpen ? '#34D399' : '#F59E0B';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(
    VAULT_DOOR_RECT.x + slidePx + 1,
    VAULT_DOOR_RECT.y + 1,
    VAULT_DOOR_RECT.w - 2,
    VAULT_DOOR_RECT.h - 2
  );

  // Thermal Drill visual & progress ring
  if (!snap.vault.doorOpen) {
    if (snap.vault.drillPlanted) {
      // Noise pulse ring
      const nr = 30 + snap.vault.noisePulse * 220;
      ctx.strokeStyle = `rgba(245, 158, 11, ${(1 - snap.vault.noisePulse) * 0.25})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(snap.vault.x, snap.vault.y - 26, nr, 0, Math.PI * 2);
      ctx.stroke();

      // Drill body
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(snap.vault.x - 10, snap.vault.y - 36, 20, 18);
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(snap.vault.x - 3, snap.vault.y - 44, 6, 10);

      // Drill progress ring
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(snap.vault.x, snap.vault.y, 29, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(
        snap.vault.x,
        snap.vault.y,
        29,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + Math.PI * 2 * snap.vault.drillProg
      );
      ctx.stroke();

      ctx.font = '800 11px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FEF3C7';
      ctx.fillText(`DRILL ${Math.round(snap.vault.drillProg * 100)}%`, snap.vault.x, snap.vault.y + 4);
    } else {
      ctx.font = '700 11px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FBBF24';
      ctx.fillText('[E] PLANT DRILL', snap.vault.x, snap.vault.y + 4);
    }
  }

  // 6. Security Camera Cones & Bodies
  for (const cam of snap.cameras) {
    if (cam.disabledSec <= 0) {
      const alertRatio = cam.alert;
      ctx.fillStyle =
        alertRatio > 0.45
          ? `rgba(251, 113, 133, ${0.18 + alertRatio * 0.16})`
          : 'rgba(245, 158, 11, 0.14)';
      ctx.beginPath();
      ctx.moveTo(cam.x, cam.y);
      ctx.arc(cam.x, cam.y, cam.range, cam.ang - cam.fov * 0.5, cam.ang + cam.fov * 0.5);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle =
        alertRatio > 0.45 ? 'rgba(251, 113, 133, 0.6)' : 'rgba(245, 158, 11, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Camera housing
    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.rotate(cam.ang);
    ctx.fillStyle = cam.disabledSec > 0 ? '#334155' : '#E2E8F0';
    ctx.fillRect(-7, -5, 16, 10);
    ctx.fillStyle = cam.disabledSec > 0 ? '#64748B' : cam.alert > 0.3 ? '#FB7185' : '#38BDF8';
    ctx.fillRect(6, -3, 4, 6);
    ctx.restore();
  }

  // 7. Gold Loot Bags (unsecured, on floor)
  for (const bag of snap.bags) {
    if (bag.secured || bag.carrierId !== null) continue;
    ctx.save();
    ctx.translate(bag.x, bag.y);
    ctx.fillStyle = '#B45309';
    ctx.fillRect(-13, -9, 26, 18);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(-11, -7, 22, 14);
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-11, -7, 22, 14);
    ctx.fillStyle = '#451A03';
    ctx.font = '900 11px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('$', 0, 4);
    ctx.restore();
  }

  // 8. Guards & SWAT Vision Cones + Bodies
  for (const g of snap.guards) {
    if (g.state !== 'stunned') {
      const gRange = snap.alarm === 'loud' ? 275 : 225;
      const gFov = 1.02;
      ctx.fillStyle =
        g.state === 'chase'
          ? 'rgba(251, 113, 133, 0.2)'
          : g.state === 'alert'
            ? 'rgba(251, 191, 36, 0.18)'
            : 'rgba(148, 163, 184, 0.12)';
      ctx.beginPath();
      ctx.moveTo(g.x, g.y);
      ctx.arc(g.x, g.y, gRange, g.ang - gFov * 0.5, g.ang + gFov * 0.5);
      ctx.closePath();
      ctx.fill();
    }

    // Guard body
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.ang);
    ctx.fillStyle = g.swat ? '#1E1B4B' : '#1E3A8A';
    ctx.beginPath();
    ctx.arc(0, 0, GUARD_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = g.state === 'stunned' ? '#38BDF8' : g.swat ? '#FB7185' : '#60A5FA';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Tactical visor / flashlight direction
    ctx.fillStyle = g.swat ? '#FB7185' : '#93C5FD';
    ctx.fillRect(6, -5, 7, 10);
    ctx.restore();

    // Guard state indicator above head
    if (g.state === 'stunned') {
      const arc = Math.sin(nowMs * 0.025) * 3;
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(g.x, g.y, GUARD_RADIUS + 5 + arc * 0.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '800 10px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#38BDF8';
      ctx.fillText(`STUN ${g.stunSec.toFixed(1)}s`, g.x, g.y - 22);
    } else if (g.state === 'chase') {
      ctx.font = '900 14px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FB7185';
      ctx.fillText('!', g.x, g.y - 21);
    } else if (g.state === 'alert') {
      ctx.font = '900 13px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FBBF24';
      ctx.fillText('?', g.x, g.y - 21);
    }
  }

  // 9. Crew Players
  for (const p of snap.players) {
    const isSelf = p.id === selfPlayerId;

    // Stealth crouch ring
    if (p.sneaking && !p.downed) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, PLAYER_RADIUS + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Carried gold duffel on back
    if (p.carrying >= 0 && !p.downed) {
      const bx = p.x - Math.cos(p.ang) * 14;
      const by = p.y - Math.sin(p.ang) * 14;
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(bx - 8, by - 6, 16, 12);
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx - 8, by - 6, 16, 12);
    }

    // Player body
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.ang);
    ctx.fillStyle = p.downed ? '#7F1D1D' : p.color;
    ctx.beginPath();
    ctx.arc(0, 0, p.downed ? PLAYER_RADIUS - 2 : PLAYER_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isSelf ? '#FFFFFF' : '#0F172A';
    ctx.lineWidth = isSelf ? 3 : 2;
    ctx.stroke();

    // Heist mask visor
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(5, -6, 7, 12);
    ctx.restore();

    // Downed pulse & revive ring
    if (p.downed) {
      const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.01);
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.4 + pulse * 0.6})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, PLAYER_RADIUS + 8, 0, Math.PI * 2);
      ctx.stroke();

      if (p.reviveProg > 0) {
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(
          p.x,
          p.y,
          PLAYER_RADIUS + 12,
          -Math.PI * 0.5,
          -Math.PI * 0.5 + Math.PI * 2 * p.reviveProg
        );
        ctx.stroke();
      }
      ctx.font = '800 10px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FDA4AF';
      ctx.fillText('DOWN • [E] REVIVE', p.x, p.y - 24);
    } else {
      // Spotted suspicion arc
      if (p.spotted > 0.08) {
        ctx.strokeStyle = p.spotted > 0.65 ? '#FB7185' : '#FBBF24';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(
          p.x,
          p.y,
          PLAYER_RADIUS + 6,
          -Math.PI * 0.5,
          -Math.PI * 0.5 + Math.PI * 2 * p.spotted
        );
        ctx.stroke();
      }

      // Nameplate
      ctx.font = isSelf ? '700 11px "Inter", system-ui, sans-serif' : '600 10px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = isSelf ? '#FEF3C7' : '#CBD5E1';
      ctx.fillText(p.name, p.x, p.y - 22);
    }
  }

  // 10. Shockwave Rings
  for (const r of vfx.rings) {
    const a = Math.max(0, r.life / r.maxLife);
    ctx.strokeStyle = r.color;
    ctx.globalAlpha = a * 0.85;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 11. Capped Particles
  for (const pt of vfx.particles) {
    const a = Math.max(0, pt.life / pt.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;

  // 12. Floating Popups
  ctx.font = '800 13px "Inter", system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const t of vfx.texts) {
    ctx.globalAlpha = Math.min(1, (t.life / t.maxLife) * 1.4);
    ctx.fillStyle = '#090E18';
    ctx.fillText(t.txt, t.x + 1, t.y + 1);
    ctx.fillStyle = t.color;
    ctx.fillText(t.txt, t.x, t.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // 13. Loud Mode Siren Edge Tint (lightweight 4-edge strips, zero shadowBlur)
  if (snap.alarm === 'loud' || vfx.alarmFlash > 0) {
    const siren = 0.08 + 0.08 * Math.abs(Math.sin(nowMs * 0.007)) + vfx.alarmFlash * 0.16;
    ctx.fillStyle = `rgba(225, 29, 72, ${Math.min(0.32, siren)})`;
    const edge = 10;
    ctx.fillRect(0, 0, canvasW, edge);
    ctx.fillRect(0, canvasH - edge, canvasW, edge);
    ctx.fillRect(0, edge, edge, canvasH - edge * 2);
    ctx.fillRect(canvasW - edge, edge, edge, canvasH - edge * 2);
  }

  return { scale, offsetX, offsetY };
}
