import type {
  Rect,
  RoomId,
  SabotagePanel,
  Segment,
  StationMapData,
  StationRoom,
  TaskStation,
  VentNode,
  Waypoint
} from './types';

export const WORLD_W = 2200;
export const WORLD_H = 1480;
const CELL = 40;
const COLS = WORLD_W / CELL; // 55
const ROWS = WORLD_H / CELL; // 37

const ROOMS: StationRoom[] = [
  {
    id: 'bridge',
    name: 'BRIDGE',
    rect: { x: 840, y: 120, w: 520, h: 400 },
    floorColor: '#172033',
    accentColor: '#38BDF8',
    labelX: 1100,
    labelY: 168
  },
  {
    id: 'medbay',
    name: 'MEDBAY',
    rect: { x: 360, y: 160, w: 360, h: 320 },
    floorColor: '#152530',
    accentColor: '#34D399',
    labelX: 540,
    labelY: 204
  },
  {
    id: 'reactor',
    name: 'REACTOR',
    rect: { x: 80, y: 440, w: 240, h: 520 },
    floorColor: '#241826',
    accentColor: '#FB7185',
    labelX: 200,
    labelY: 486
  },
  {
    id: 'security',
    name: 'SECURITY',
    rect: { x: 480, y: 600, w: 280, h: 240 },
    floorColor: '#1b1f33',
    accentColor: '#A78BFA',
    labelX: 620,
    labelY: 642
  },
  {
    id: 'engines',
    name: 'ENGINES',
    rect: { x: 160, y: 1040, w: 320, h: 320 },
    floorColor: '#231e24',
    accentColor: '#F59E0B',
    labelX: 320,
    labelY: 1084
  },
  {
    id: 'electrical',
    name: 'ELECTRICAL',
    rect: { x: 640, y: 960, w: 320, h: 360 },
    floorColor: '#212229',
    accentColor: '#FACC15',
    labelX: 800,
    labelY: 1004
  },
  {
    id: 'storage',
    name: 'STORAGE',
    rect: { x: 1080, y: 920, w: 440, h: 440 },
    floorColor: '#1d222e',
    accentColor: '#60A5FA',
    labelX: 1300,
    labelY: 964
  },
  {
    id: 'navigation',
    name: 'NAVIGATION',
    rect: { x: 1680, y: 440, w: 400, h: 560 },
    floorColor: '#142235',
    accentColor: '#22D3EE',
    labelX: 1880,
    labelY: 486
  }
];

const CORRIDORS: Rect[] = [
  // Bridge <-> Medbay
  { x: 720, y: 240, w: 120, h: 120 },
  // Medbay <-> Reactor (upper-left elbow)
  { x: 160, y: 280, w: 200, h: 120 },
  { x: 160, y: 400, w: 120, h: 40 },
  // Reactor <-> Security
  { x: 320, y: 640, w: 160, h: 120 },
  // Medbay <-> Security
  { x: 520, y: 480, w: 120, h: 120 },
  // Reactor <-> Engines
  { x: 160, y: 960, w: 120, h: 80 },
  // Engines <-> Electrical
  { x: 480, y: 1120, w: 160, h: 120 },
  // Security <-> Electrical
  { x: 640, y: 840, w: 120, h: 120 },
  // Electrical <-> Storage
  { x: 960, y: 1080, w: 120, h: 120 },
  // Central Spine: Bridge <-> Storage
  { x: 1080, y: 520, w: 120, h: 400 },
  // Security <-> Central Spine
  { x: 760, y: 680, w: 320, h: 120 },
  // Central Spine <-> Navigation
  { x: 1200, y: 680, w: 480, h: 120 },
  // Bridge <-> Navigation (upper-right L)
  { x: 1360, y: 280, w: 480, h: 120 },
  { x: 1720, y: 400, w: 120, h: 40 },
  // Storage <-> Navigation (lower-right L)
  { x: 1520, y: 1080, w: 360, h: 120 },
  { x: 1760, y: 1000, w: 120, h: 80 }
];

const VENTS: VentNode[] = [
  // West Loop
  { id: 'v-reactor', roomId: 'reactor', x: 145, y: 890, links: ['v-medbay', 'v-security'] },
  { id: 'v-medbay', roomId: 'medbay', x: 425, y: 225, links: ['v-reactor', 'v-security'] },
  { id: 'v-security', roomId: 'security', x: 535, y: 785, links: ['v-reactor', 'v-medbay'] },
  // South Loop
  { id: 'v-engines', roomId: 'engines', x: 225, y: 1295, links: ['v-electrical', 'v-storage'] },
  { id: 'v-electrical', roomId: 'electrical', x: 900, y: 1020, links: ['v-engines', 'v-storage'] },
  { id: 'v-storage', roomId: 'storage', x: 1455, y: 1295, links: ['v-engines', 'v-electrical'] },
  // East Loop
  { id: 'v-bridge', roomId: 'bridge', x: 1295, y: 455, links: ['v-nav-top', 'v-nav-bot'] },
  { id: 'v-nav-top', roomId: 'navigation', x: 2015, y: 505, links: ['v-bridge', 'v-nav-bot'] },
  { id: 'v-nav-bot', roomId: 'navigation', x: 2015, y: 935, links: ['v-bridge', 'v-nav-top'] }
];

const TASKS: TaskStation[] = [
  { id: 't-bridge-wires', roomId: 'bridge', label: 'Bridge Wiring', kind: 'wire-match', x: 910, y: 185 },
  { id: 't-bridge-shields', roomId: 'bridge', label: 'Comms Dish Align', kind: 'shield-align', x: 1290, y: 185 },
  { id: 't-medbay-keypad', roomId: 'medbay', label: 'Medbay Bio-Code', kind: 'reactor-keypad', x: 645, y: 225 },
  { id: 't-medbay-shields', roomId: 'medbay', label: 'Vitals Calibrate', kind: 'shield-align', x: 430, y: 415 },
  { id: 't-reactor-keypad', roomId: 'reactor', label: 'Core Unlock', kind: 'reactor-keypad', x: 255, y: 530 },
  { id: 't-security-wires', roomId: 'security', label: 'Camera Junction', kind: 'wire-match', x: 695, y: 655 },
  { id: 't-engines-fuel', roomId: 'engines', label: 'Thruster Fuel', kind: 'fuel-hold', x: 395, y: 1295 },
  { id: 't-electrical-wires', roomId: 'electrical', label: 'Grid Rewire', kind: 'wire-match', x: 705, y: 1255 },
  { id: 't-storage-fuel', roomId: 'storage', label: 'Fuel Canister', kind: 'fuel-hold', x: 1175, y: 1285 },
  { id: 't-storage-keypad', roomId: 'storage', label: 'Cargo Manifest', kind: 'reactor-keypad', x: 1455, y: 990 },
  { id: 't-nav-shields', roomId: 'navigation', label: 'Deflector Shields', kind: 'shield-align', x: 2010, y: 720 },
  { id: 't-nav-fuel', roomId: 'navigation', label: 'Warp Cell Charge', kind: 'fuel-hold', x: 1750, y: 890 }
];

const SABOTAGE_PANELS: SabotagePanel[] = [
  { id: 'sab-lights', type: 'lights', roomId: 'electrical', label: 'Fix Lights Breaker', x: 800, y: 1030 },
  { id: 'sab-reactor-top', type: 'reactor', roomId: 'reactor', label: 'Reactor Upper Clamp', x: 135, y: 555 },
  { id: 'sab-reactor-bot', type: 'reactor', roomId: 'reactor', label: 'Reactor Lower Clamp', x: 135, y: 815 }
];

const EMERGENCY_BUTTON = { x: 1100, y: 320, radius: 52 };

const WAYPOINTS: Waypoint[] = [
  { id: 'wp-bridge', x: 1100, y: 420, roomId: 'bridge', neighbors: ['wp-bridge-w', 'wp-bridge-e', 'wp-spine-top'] },
  { id: 'wp-bridge-w', x: 860, y: 300, roomId: 'bridge', neighbors: ['wp-bridge', 'wp-medbay'] },
  { id: 'wp-bridge-e', x: 1340, y: 340, roomId: 'bridge', neighbors: ['wp-bridge', 'wp-ne-corner'] },
  { id: 'wp-medbay', x: 580, y: 320, roomId: 'medbay', neighbors: ['wp-bridge-w', 'wp-nw-corner', 'wp-sec'] },
  { id: 'wp-nw-corner', x: 220, y: 340, neighbors: ['wp-medbay', 'wp-reactor-n'] },
  { id: 'wp-reactor-n', x: 200, y: 560, roomId: 'reactor', neighbors: ['wp-nw-corner', 'wp-reactor-mid'] },
  { id: 'wp-reactor-mid', x: 200, y: 700, roomId: 'reactor', neighbors: ['wp-reactor-n', 'wp-reactor-s', 'wp-sec'] },
  { id: 'wp-reactor-s', x: 220, y: 900, roomId: 'reactor', neighbors: ['wp-reactor-mid', 'wp-engines'] },
  { id: 'wp-sec', x: 620, y: 720, roomId: 'security', neighbors: ['wp-medbay', 'wp-reactor-mid', 'wp-elec', 'wp-spine-mid'] },
  { id: 'wp-engines', x: 320, y: 1180, roomId: 'engines', neighbors: ['wp-reactor-s', 'wp-elec'] },
  { id: 'wp-elec', x: 780, y: 1140, roomId: 'electrical', neighbors: ['wp-engines', 'wp-sec', 'wp-storage'] },
  { id: 'wp-spine-top', x: 1140, y: 560, neighbors: ['wp-bridge', 'wp-spine-mid'] },
  { id: 'wp-spine-mid', x: 1140, y: 740, neighbors: ['wp-spine-top', 'wp-sec', 'wp-storage-n', 'wp-nav-mid'] },
  { id: 'wp-storage-n', x: 1160, y: 980, roomId: 'storage', neighbors: ['wp-spine-mid', 'wp-storage'] },
  { id: 'wp-storage', x: 1300, y: 1140, roomId: 'storage', neighbors: ['wp-storage-n', 'wp-elec', 'wp-se-corner'] },
  { id: 'wp-ne-corner', x: 1780, y: 340, neighbors: ['wp-bridge-e', 'wp-nav-n'] },
  { id: 'wp-nav-n', x: 1840, y: 540, roomId: 'navigation', neighbors: ['wp-ne-corner', 'wp-nav-mid'] },
  { id: 'wp-nav-mid', x: 1840, y: 740, roomId: 'navigation', neighbors: ['wp-nav-n', 'wp-spine-mid', 'wp-nav-s'] },
  { id: 'wp-nav-s', x: 1840, y: 940, roomId: 'navigation', neighbors: ['wp-nav-mid', 'wp-se-corner'] },
  { id: 'wp-se-corner', x: 1820, y: 1140, neighbors: ['wp-nav-s', 'wp-storage'] }
];

function buildGridAndGeometry(): { walls: Rect[]; occlusionSegments: Segment[] } {
  const walkable: boolean[][] = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => false)
  );

  const markRect = (r: Rect) => {
    const c0 = Math.max(0, Math.floor(r.x / CELL));
    const c1 = Math.min(COLS, Math.ceil((r.x + r.w) / CELL));
    const r0 = Math.max(0, Math.floor(r.y / CELL));
    const r1 = Math.min(ROWS, Math.ceil((r.y + r.h) / CELL));
    for (let gy = r0; gy < r1; gy++) {
      for (let gx = c0; gx < c1; gx++) {
        walkable[gy][gx] = true;
      }
    }
  };

  for (const room of ROOMS) markRect(room.rect);
  for (const corr of CORRIDORS) markRect(corr);

  // Wall cells are non-walkable cells adjacent (8-way) to any walkable cell
  const wallGrid: boolean[][] = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => false)
  );
  for (let gy = 0; gy < ROWS; gy++) {
    for (let gx = 0; gx < COLS; gx++) {
      if (walkable[gy][gx]) continue;
      let touchesWalkable = false;
      for (let dy = -1; dy <= 1 && !touchesWalkable; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ny = gy + dy;
          const nx = gx + dx;
          if (ny >= 0 && ny < ROWS && nx >= 0 && nx < COLS && walkable[ny][nx]) {
            touchesWalkable = true;
            break;
          }
        }
      }
      wallGrid[gy][gx] = touchesWalkable;
    }
  }

  // Greedy rectangle merge of wallGrid
  const visited: boolean[][] = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => false)
  );
  const walls: Rect[] = [];

  for (let gy = 0; gy < ROWS; gy++) {
    for (let gx = 0; gx < COLS; gx++) {
      if (!wallGrid[gy][gx] || visited[gy][gx]) continue;
      let w = 1;
      while (gx + w < COLS && wallGrid[gy][gx + w] && !visited[gy][gx + w]) {
        w++;
      }
      let h = 1;
      outer: while (gy + h < ROWS) {
        for (let k = 0; k < w; k++) {
          if (!wallGrid[gy + h][gx + k] || visited[gy + h][gx + k]) {
            break outer;
          }
        }
        h++;
      }
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          visited[gy + dy][gx + dx] = true;
        }
      }
      walls.push({
        x: gx * CELL,
        y: gy * CELL,
        w: w * CELL,
        h: h * CELL
      });
    }
  }

  // Build merged occlusion segments along boundaries between walkable and non-walkable cells
  const occlusionSegments: Segment[] = [];

  // Horizontal edges (between row gy-1 and gy)
  for (let gy = 0; gy <= ROWS; gy++) {
    let runStart = -1;
    let runSide = 0; // 1 = walkable below, -1 = walkable above
    for (let gx = 0; gx <= COLS; gx++) {
      const above = gy > 0 && gx < COLS ? walkable[gy - 1][gx] : false;
      const below = gy < ROWS && gx < COLS ? walkable[gy][gx] : false;
      const side = above !== below ? (below ? 1 : -1) : 0;
      if (side !== runSide) {
        if (runSide !== 0 && runStart >= 0) {
          occlusionSegments.push({
            ax: runStart * CELL,
            ay: gy * CELL,
            bx: gx * CELL,
            by: gy * CELL
          });
        }
        runSide = side;
        runStart = side !== 0 ? gx : -1;
      }
    }
  }

  // Vertical edges (between col gx-1 and gx)
  for (let gx = 0; gx <= COLS; gx++) {
    let runStart = -1;
    let runSide = 0;
    for (let gy = 0; gy <= ROWS; gy++) {
      const left = gx > 0 && gy < ROWS ? walkable[gy][gx - 1] : false;
      const right = gx < COLS && gy < ROWS ? walkable[gy][gx] : false;
      const side = left !== right ? (right ? 1 : -1) : 0;
      if (side !== runSide) {
        if (runSide !== 0 && runStart >= 0) {
          occlusionSegments.push({
            ax: gx * CELL,
            ay: runStart * CELL,
            bx: gx * CELL,
            by: gy * CELL
          });
        }
        runSide = side;
        runStart = side !== 0 ? gy : -1;
      }
    }
  }

  return { walls, occlusionSegments };
}

let cachedMap: StationMapData | null = null;

export function getStationMap(): StationMapData {
  if (cachedMap) return cachedMap;
  const { walls, occlusionSegments } = buildGridAndGeometry();
  cachedMap = {
    width: WORLD_W,
    height: WORLD_H,
    rooms: ROOMS,
    corridors: CORRIDORS,
    walls,
    occlusionSegments,
    vents: VENTS,
    tasks: TASKS,
    sabotagePanels: SABOTAGE_PANELS,
    emergencyButton: EMERGENCY_BUTTON,
    waypoints: WAYPOINTS
  };
  return cachedMap;
}

export function getRoomNameAt(map: StationMapData, x: number, y: number): string {
  for (const room of map.rooms) {
    if (
      x >= room.rect.x &&
      x <= room.rect.x + room.rect.w &&
      y >= room.rect.y &&
      y <= room.rect.y + room.rect.h
    ) {
      return room.name;
    }
  }
  return 'CORRIDOR';
}

/**
 * Pre-renders the entire static orbital station (starfield, hull, floors, grids,
 * room accents, props, walls, emergency table, vent grates) ONCE onto an offscreen canvas.
 */
export function renderStaticStationCanvas(map: StationMapData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // 1. Deep space backdrop
  ctx.fillStyle = '#060913';
  ctx.fillRect(0, 0, map.width, map.height);

  // Subtle deterministic starfield
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 240; i++) {
    const sx = rand() * map.width;
    const sy = rand() * map.height;
    const r = rand() < 0.8 ? 1.2 : 2.1;
    const alpha = 0.25 + rand() * 0.55;
    ctx.fillStyle = rand() < 0.2 ? `rgba(125,211,252,${alpha})` : `rgba(226,232,240,${alpha})`;
    ctx.fillRect(sx, sy, r, r);
  }

  // 2. Corridors floor
  for (const c of map.corridors) {
    ctx.fillStyle = '#121826';
    ctx.fillRect(c.x, c.y, c.w, c.h);

    // Subtle metallic floor grating
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = c.x; gx <= c.x + c.w; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, c.y);
      ctx.lineTo(gx, c.y + c.h);
      ctx.stroke();
    }
    for (let gy = c.y; gy <= c.y + c.h; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(c.x, gy);
      ctx.lineTo(c.x + c.w, gy);
      ctx.stroke();
    }
  }

  // 3. Room floors + grids + accent strips
  for (const room of map.rooms) {
    const { x, y, w, h } = room.rect;
    ctx.fillStyle = room.floorColor;
    ctx.fillRect(x, y, w, h);

    // Tile grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.075)';
    ctx.lineWidth = 1;
    for (let gx = x; gx <= x + w; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy <= y + h; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }

    // Room perimeter accent trim
    ctx.strokeStyle = `${room.accentColor}33`;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);

    // Room floor watermark label
    ctx.fillStyle = `${room.accentColor}44`;
    ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(room.name, room.labelX, room.labelY);
  }

  // 4. Decorative room props (purely visual, non-blocking)
  // Bridge Emergency Table
  const eb = map.emergencyButton;
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(eb.x, eb.y, eb.radius + 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(eb.x, eb.y, eb.radius - 6, 0, Math.PI * 2);
  ctx.fill();

  // Red emergency button cap
  ctx.fillStyle = '#e11d48';
  ctx.beginPath();
  ctx.arc(eb.x, eb.y, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fda4af';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Medbay scanner pad
  ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
  ctx.beginPath();
  ctx.arc(540, 320, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Reactor core rings
  ctx.fillStyle = 'rgba(251, 113, 133, 0.16)';
  ctx.beginPath();
  ctx.arc(200, 700, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 113, 133, 0.6)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Navigation helm arc
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(1930, 720, 95, -Math.PI * 0.4, Math.PI * 0.4);
  ctx.stroke();

  // 5. Vent grates
  for (const v of map.vents) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(v.x - 18, v.y - 13, 36, 26);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(v.x - 18, v.y - 13, 36, 26);
    ctx.fillStyle = '#334155';
    for (let sx = -12; sx <= 12; sx += 6) {
      ctx.fillRect(v.x + sx - 1, v.y - 9, 2, 18);
    }
  }

  // 6. Task consoles base plates
  for (const t of map.tasks) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(t.x - 16, t.y - 14, 32, 28);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2;
    ctx.strokeRect(t.x - 16, t.y - 14, 32, 28);
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(t.x - 11, t.y - 9, 22, 12);
  }

  // 7. Sabotage panels base plates
  for (const sp of map.sabotagePanels) {
    ctx.fillStyle = '#1f1218';
    ctx.fillRect(sp.x - 16, sp.y - 16, 32, 32);
    ctx.strokeStyle = sp.type === 'lights' ? '#FACC15' : '#FB7185';
    ctx.lineWidth = 2;
    ctx.strokeRect(sp.x - 16, sp.y - 16, 32, 32);
  }

  // 8. Solid station walls with crisp metallic bevel
  for (const w of map.walls) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.fillStyle = '#334155';
    ctx.fillRect(w.x, w.y, w.w, 6);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(w.x + 0.75, w.y + 0.75, w.w - 1.5, w.h - 1.5);
  }

  return canvas;
}
