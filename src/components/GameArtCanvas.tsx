import React, { useEffect, useRef } from 'react';

interface GameArtCanvasProps {
  rendererKey: string;
  accent?: string;
  accent2?: string;
  paused?: boolean;
  className?: string;
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  key: string,
  accent: string,
  accent2: string
): void {
  if (key === 'tanks') {
    ctx.fillStyle = '#070E1A';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(56,189,248,0.09)';
    for (let x = 0; x < w; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

    ctx.fillStyle = '#1E3A5F';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.5;
    ctx.fillRect(w * 0.25, h * 0.16, w * 0.03, h * 0.48);
    ctx.strokeRect(w * 0.25, h * 0.16, w * 0.03, h * 0.48);
    ctx.fillRect(w * 0.62, h * 0.34, w * 0.03, h * 0.50);
    ctx.strokeRect(w * 0.62, h * 0.34, w * 0.03, h * 0.50);

    const pts = [[w * 0.13, h * 0.4], [w * 0.25, h * 0.28], [w * 0.52, h * 0.78], [w * 0.62, h * 0.62], [w * 0.86, h * 0.35]];
    ctx.save();
    ctx.strokeStyle = 'rgba(245,158,11,0.45)';
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.restore();

    const p = ((t * 0.6) % 1) * (pts.length - 1);
    const si = Math.min(pts.length - 2, Math.floor(p));
    const f = p - si;
    const bx = pts[si][0] + (pts[si + 1][0] - pts[si][0]) * f;
    const by = pts[si][1] + (pts[si + 1][1] - pts[si][1]) * f;
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath(); ctx.arc(bx, by, 4.5, 0, Math.PI * 2); ctx.fill();

    [[w * 0.13, h * 0.42, '#38BDF8'], [w * 0.85, h * 0.36, '#F43F5E']].forEach(([tx, ty, col]) => {
      ctx.fillStyle = col as string;
      ctx.fillRect((tx as number) - 12, (ty as number) - 8, 24, 16);
    });
    return;
  }

  if (key === 'bomberman') {
    ctx.fillStyle = '#140B10';
    ctx.fillRect(0, 0, w, h);
    const cols = 10, rows = 6, cw = w / cols, ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r % 2 === 1 && c % 2 === 1) {
          ctx.fillStyle = '#332433';
          ctx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);
        } else if ((r + c * 3) % 5 === 0) {
          ctx.fillStyle = '#532B1D';
          ctx.fillRect(c * cw + 5, r * ch + 5, cw - 10, ch - 10);
        }
      }
    }
    const pulse = (t * 0.9) % 1.8;
    const cx = 4.5 * cw, cy = 2.5 * ch;
    if (pulse < 1.1) {
      ctx.fillStyle = '#FB923C';
      ctx.beginPath(); ctx.arc(cx, cy, 9 + Math.sin(t * 16) * 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.85)';
      ctx.fillRect(cx - cw * 2.2, cy - 7, cw * 4.4, 14);
      ctx.fillRect(cx - 7, cy - ch * 2, 14, ch * 4);
    }
    return;
  }

  if (key === 'brawler') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1B102E'); g.addColorStop(1, '#080A16');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    [[0.18, 0.72, 0.64], [0.1, 0.42, 0.24], [0.66, 0.42, 0.24]].forEach(([x, y, pw]) => {
      ctx.fillStyle = '#2A2044'; ctx.fillRect(x * w, y * h, pw * w, 8);
      ctx.fillStyle = '#FACC15'; ctx.fillRect(x * w, y * h, pw * w, 2.5);
    });
    const x1 = w * 0.34 + Math.sin(t * 2.3) * 24;
    const y1 = h * 0.56 - Math.abs(Math.sin(t * 3.1)) * 22;
    const x2 = w * 0.66 + Math.cos(t * 2.0) * 24;
    const y2 = h * 0.56 - Math.abs(Math.cos(t * 2.7)) * 18;
    ctx.fillStyle = '#FACC15'; ctx.beginPath(); ctx.arc(x1, y1, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#EC4899'; ctx.beginPath(); ctx.arc(x2, y2, 8, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (key === 'racer') {
    ctx.fillStyle = '#090B16'; ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.52, rx = w * 0.36, ry = h * 0.3;
    ctx.strokeStyle = '#1B253A'; ctx.lineWidth = Math.min(w, h) * 0.23;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(244,63,94,0.6)'; ctx.lineWidth = 1.5; ctx.setLineDash([8, 7]);
    ctx.stroke(); ctx.setLineDash([]);
    [[0, '#F43F5E', -6], [1.6, '#38BDF8', 7], [3.4, '#FACC15', 0]].forEach(([off, col, lane]) => {
      const a = t * 1.3 + (off as number);
      const x = cx + Math.cos(a) * (rx + (lane as number));
      const y = cy + Math.sin(a) * (ry + (lane as number));
      ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2 + 0.2);
      ctx.fillStyle = col as string; ctx.fillRect(-10, -5, 20, 10);
      ctx.restore();
    });
    return;
  }

  if (key === 'soccer') {
    ctx.fillStyle = '#07121E'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(34,211,238,0.35)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.beginPath(); ctx.moveTo(w / 2, 14); ctx.lineTo(w / 2, h - 14); ctx.stroke();
    ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.2, 0, Math.PI * 2); ctx.stroke();
    const bx = w * 0.5 + Math.sin(t * 2.2) * (w * 0.3);
    const by = h * 0.5 + Math.cos(t * 2.9) * (h * 0.25);
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#22D3EE'; ctx.fillRect(w * 0.26 + Math.sin(t * 2) * 20, h * 0.45, 20, 12);
    ctx.fillStyle = '#A855F7'; ctx.fillRect(w * 0.68 + Math.cos(t * 2) * 20, h * 0.48, 20, 12);
    return;
  }

  if (key === 'tron') {
    ctx.fillStyle = '#070714'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(167,139,250,0.12)';
    for (let x = 0; x < w; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    const drawRibbon = (pts: [number, number][], col: string, off: number) => {
      const f = ((t * 0.35 + off) % 1) * (pts.length - 1);
      ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.beginPath();
      ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 0; i < pts.length - 1; i++) {
        if (f >= i + 1) ctx.lineTo(pts[i + 1][0] * w, pts[i + 1][1] * h);
        else if (f > i) {
          const k = f - i;
          ctx.lineTo((pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k) * w, (pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k) * h);
        }
      }
      ctx.stroke();
    };
    drawRibbon([[0.08, 0.28], [0.44, 0.28], [0.44, 0.7], [0.85, 0.7]], '#22D3EE', 0.2);
    drawRibbon([[0.9, 0.78], [0.58, 0.78], [0.58, 0.22], [0.18, 0.22]], '#A78BFA', 0.65);
    return;
  }

  if (key === 'dungeon') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 8, w * 0.5, h * 0.5, w * 0.6);
    bg.addColorStop(0, '#2B1020'); bg.addColorStop(1, '#090710');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const p = (t * 0.6) % 1;
    const r = 18 + p * Math.min(w, h) * 0.42;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + t * 0.6;
      ctx.fillStyle = `rgba(251,113,133,${1 - p * 0.8})`;
      ctx.beginPath(); ctx.arc(w * 0.5 + Math.cos(a) * r, h * 0.5 + Math.sin(a) * r, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#E11D48'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 18, 0, Math.PI * 2); ctx.fill();
    ['#FBBF24', '#38BDF8', '#34D399', '#F472B6'].forEach((col, i) => {
      const a = t * 0.9 + (i * Math.PI) / 2;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(w * 0.5 + Math.cos(a) * w * 0.28, h * 0.5 + Math.sin(a) * h * 0.28, 6, 0, Math.PI * 2); ctx.fill();
    });
    return;
  }

  if (key === 'prophunt') {
    ctx.fillStyle = '#0A1416'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(52,211,153,0.28)'; ctx.strokeRect(14, 14, w - 28, h - 28);
    const px = w * 0.7 + Math.sin(t * 1.2) * 14, py = h * 0.42 - Math.max(0, Math.sin(t * 4)) * 7;
    ctx.fillStyle = '#F59E0B'; ctx.fillRect(px - 10, py - 10, 20, 20);
    const ring = (t * 1.1) % 1;
    ctx.strokeStyle = `rgba(52,211,153,${1 - ring})`;
    ctx.beginPath(); ctx.arc(px, py, 14 + ring * 34, 0, Math.PI * 2); ctx.stroke();
    const sx = w * 0.26, sy = h * 0.62;
    const scanA = -0.3 + Math.sin(t * 1.6) * 0.8;
    ctx.fillStyle = 'rgba(244,63,94,0.25)';
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, w * 0.36, scanA - 0.35, scanA + 0.35); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#F43F5E'; ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (key === 'golf') {
    ctx.fillStyle = '#071717'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0E3330'; ctx.strokeStyle = '#2DD4BF'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(w * 0.08, h * 0.16, w * 0.84, h * 0.68, 20); ctx.fill(); ctx.stroke();
    ctx.save(); ctx.translate(w * 0.5, h * 0.5); ctx.rotate(t * 1.4);
    ctx.fillStyle = '#FACC15'; ctx.fillRect(-24, -3, 48, 6); ctx.fillRect(-3, -24, 6, 48); ctx.restore();
    ['#FFFFFF', '#FACC15', '#F472B6', '#38BDF8'].forEach((col, i) => {
      const p = (t * 0.4 + i * 0.25) % 1;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(w * 0.16 + p * w * 0.66, h * 0.5 + Math.sin(p * 9 + i) * h * 0.2, 5, 0, Math.PI * 2); ctx.fill();
    });
    return;
  }

  if (key === 'artillery') {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#1B1128'); sky.addColorStop(0.6, '#4A1D2E'); sky.addColorStop(1, '#9A3412');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#140E1A';
    ctx.beginPath(); ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h * (0.68 - Math.sin((x / w) * 6.2) * 0.12));
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
    const p = (t * 0.55) % 1;
    const sx = w * (0.18 + p * 0.62);
    const sy = h * 0.6 - Math.sin(p * Math.PI) * h * 0.42;
    ctx.fillStyle = '#FEF08A'; ctx.beginPath(); ctx.arc(sx, sy, 4.5, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (key === 'rts') {
    ctx.fillStyle = '#070B18'; ctx.fillRect(0, 0, w, h);
    const nodes = [
      [w * 0.18, h * 0.5, '#818CF8', 16],
      [w * 0.5, h * 0.28, '#34D399', 13],
      [w * 0.52, h * 0.72, '#94A3B8', 13],
      [w * 0.82, h * 0.48, '#F43F5E', 16]
    ] as const;
    [[0, 1, '#818CF8'], [3, 2, '#F43F5E'], [1, 3, '#34D399']].forEach(([a, b, col]) => {
      const n1 = nodes[a as number], n2 = nodes[b as number];
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath(); ctx.moveTo(n1[0], n1[1]); ctx.lineTo(n2[0], n2[1]); ctx.stroke();
      ctx.fillStyle = col as string;
      for (let k = 0; k < 6; k++) {
        const p = (t * 0.45 + k / 6) % 1;
        ctx.beginPath(); ctx.arc(n1[0] + (n2[0] - n1[0]) * p, n1[1] + (n2[1] - n1[1]) * p, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    });
    for (const [x, y, col, r] of nodes) {
      ctx.fillStyle = '#0F172A'; ctx.strokeStyle = col; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    return;
  }

  if (key === 'partyquiz') {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#1D0F2E'); bg.addColorStop(1, '#0C1226');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#131A2E'; ctx.strokeStyle = '#F472B6'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(w * 0.08, h * 0.16, w * 0.44, h * 0.64, 10); ctx.fill(); ctx.stroke();
    const cols = ['#38BDF8', '#34D399', '#F472B6', '#FACC15'];
    const win = Math.floor(t * 0.7) % 4;
    cols.forEach((c, i) => {
      ctx.fillStyle = i === win ? c : 'rgba(255,255,255,0.09)';
      ctx.beginPath(); ctx.roundRect(w * 0.58, h * (0.18 + i * 0.165), w * 0.34, h * 0.12, 6); ctx.fill();
    });
    ctx.strokeStyle = '#FACC15'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(w * 0.3, h * 0.48, 18 + Math.sin(t * 2.5) * 4, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  if (key === 'strike16') {
    ctx.fillStyle = '#0B0F1A'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(245,158,11,0.55)'; ctx.lineWidth = 1.6;
    const rx = w * 0.32, ry = h * 0.24, rw = w * 0.36, rh = h * 0.48;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(rx, ry);
    ctx.moveTo(w, 0); ctx.lineTo(rx + rw, ry);
    ctx.moveTo(0, h); ctx.lineTo(rx, ry + rh);
    ctx.moveTo(w, h); ctx.lineTo(rx + rw, ry + rh);
    ctx.stroke();
    ctx.fillStyle = 'rgba(245,158,11,0.22)';
    ctx.fillRect(rx + rw * 0.12, ry + rh * 0.45, rw * 0.28, rh * 0.55);
    const cx = w * 0.5 + Math.sin(t * 1.4) * 14;
    const cy = h * 0.5 + Math.cos(t * 1.1) * 8;
    ctx.strokeStyle = '#34D399'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy); ctx.lineTo(cx - 4, cy);
    ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 12, cy);
    ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy - 4);
    ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 12);
    ctx.stroke();
    return;
  }

  if (key === 'shadowsignal') {
    ctx.fillStyle = '#080B14'; ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5;
    const sweep = (t * 1.1) % (Math.PI * 2);
    ctx.strokeStyle = 'rgba(56,189,248,0.22)';
    for (const r of [24, 48, 72]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = 'rgba(251,113,133,0.18)';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, 74, sweep, sweep + 0.7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#FB7185';
    ctx.beginPath(); ctx.arc(cx + Math.cos(sweep + 0.35) * 44, cy + Math.sin(sweep + 0.35) * 44, 5, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (key === 'zombiesiege') {
    ctx.fillStyle = '#09120F'; ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5;
    ctx.strokeStyle = 'rgba(52,211,153,0.45)'; ctx.lineWidth = 2;
    ctx.strokeRect(cx - 26, cy - 22, 52, 44);
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 0.4;
      const d = 78 - ((t * 22 + i * 11) % 42);
      ctx.fillStyle = '#34D399';
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    return;
  }

  if (key === 'chaosdeck') {
    ctx.fillStyle = '#100B1C'; ctx.fillRect(0, 0, w, h);
    const cols = ['#F43F5E', '#38BDF8', '#FACC15', '#34D399'];
    const cx = w * 0.5, cy = h * 0.56;
    cols.forEach((c, i) => {
      ctx.save();
      ctx.translate(cx + (i - 1.5) * 22, cy);
      ctx.rotate((i - 1.5) * 0.18 + Math.sin(t * 2 + i) * 0.04);
      ctx.fillStyle = c;
      ctx.fillRect(-16, -26, 32, 48);
      ctx.strokeStyle = '#F8FAFC'; ctx.lineWidth = 1.5;
      ctx.strokeRect(-16, -26, 32, 48);
      ctx.restore();
    });
    return;
  }

  if (key === 'skyfall') {
    ctx.fillStyle = '#080D1B'; ctx.fillRect(0, 0, w, h);
    const r = 16;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 7; col++) {
        const x = w * 0.16 + col * 34 + (row % 2 ? 17 : 0);
        const y = h * 0.22 + row * 28;
        const drop = Math.sin(t * 2 + row * 1.3 + col * 0.9) > 0.72;
        if (drop) continue;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i - Math.PI / 6;
          const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = (row + col) % 2 === 0 ? 'rgba(56,189,248,0.22)' : 'rgba(244,114,182,0.18)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(56,189,248,0.55)'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    return;
  }

  if (key === 'airhockey') {
    ctx.fillStyle = '#070E1A'; ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5, rad = Math.min(w, h) * 0.38;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8 + Math.PI / 8;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath(); ctx.arc(cx + Math.cos(t * 3.1) * 28, cy + Math.sin(t * 2.4) * 22, 6, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (key === 'heistcrew') {
    ctx.fillStyle = '#0A0D16'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(244,63,94,0.7)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const y = h * (0.24 + i * 0.17);
      ctx.beginPath(); ctx.moveTo(w * 0.18, y); ctx.lineTo(w * 0.82, y + Math.sin(t * 1.8 + i) * 14); ctx.stroke();
    }
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0A0D16'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 9, t, t + 4.2); ctx.stroke();
    return;
  }

  if (key === 'paintball') {
    ctx.fillStyle = '#0B0F1A'; ctx.fillRect(0, 0, w, h);
    const splats = [
      [0.24, 0.35, 18, '#FB7185'],
      [0.72, 0.62, 22, '#34D399'],
      [0.48, 0.45, 15, '#38BDF8'],
      [0.64, 0.28, 14, '#FB7185']
    ];
    for (const [rx, ry, rad, col] of splats) {
      ctx.fillStyle = col as string;
      ctx.globalAlpha = 0.42;
      ctx.beginPath(); ctx.arc((rx as number) * w, (ry as number) * h, (rad as number) + Math.sin(t * 2) * 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    return;
  }

  // Fallback custom external cartridge geometric banner
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#0B1325');
  g.addColorStop(1, '#111D35');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 22 + Math.sin(t * 2.2) * 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = accent2;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 38 + Math.cos(t * 1.8) * 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

export const GameArtCanvas: React.FC<GameArtCanvasProps> = ({
  rendererKey,
  accent = '#38BDF8',
  accent2 = '#34D399',
  paused = false,
  className = ''
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;

    let visible = true;
    let rafId = 0;

    const renderFrame = (timeSec: number) => {
      const rect = cv.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const tw = Math.round(rect.width * dpr);
      const th = Math.round(rect.height * dpr);
      if (cv.width !== tw || cv.height !== th) {
        cv.width = tw;
        cv.height = th;
      }
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      drawScene(ctx, rect.width, rect.height, timeSec, rendererKey, accent, accent2);
      ctx.restore();
    };

    renderFrame(2.2);
    if (paused) return;

    const io = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    });
    io.observe(cv);

    let lastDraw = 0;
    const loop = (now: number) => {
      if (visible && now - lastDraw >= 40) {
        lastDraw = now;
        renderFrame(now / 1000);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
    };
  }, [rendererKey, accent, accent2, paused]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ width: '100%', height: '100%', display: 'block' }}
      aria-hidden="true"
    />
  );
};
