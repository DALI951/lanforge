import type {
  CourseThemeId,
  GameModeId,
  HoleDefinition,
  WallSegment
} from './types';

function seg(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  opts?: { low?: boolean; restitution?: number; thickness?: number; color?: string }
): WallSegment {
  return {
    x1,
    y1,
    x2,
    y2,
    thickness: opts?.thickness ?? 12,
    restitution: opts?.restitution ?? 0.84,
    low: opts?.low ?? false,
    color: opts?.color
  };
}

/** Builds outer walls around a rectangle, optionally omitting named sides. */
function rectWalls(
  x: number,
  y: number,
  w: number,
  h: number,
  skip: ('t' | 'b' | 'l' | 'r')[] = [],
  opts?: { low?: boolean; restitution?: number; thickness?: number }
): WallSegment[] {
  const out: WallSegment[] = [];
  if (!skip.includes('t')) out.push(seg(x, y, x + w, y, opts));
  if (!skip.includes('r')) out.push(seg(x + w, y, x + w, y + h, opts));
  if (!skip.includes('b')) out.push(seg(x + w, y + h, x, y + h, opts));
  if (!skip.includes('l')) out.push(seg(x, y + h, x, y, opts));
  return out;
}

/** Builds a smooth curved banked wall corner using chained segments. */
function arcWalls(
  cx: number,
  cy: number,
  r: number,
  startRad: number,
  endRad: number,
  steps = 6,
  opts?: { restitution?: number; thickness?: number }
): WallSegment[] {
  const out: WallSegment[] = [];
  for (let i = 0; i < steps; i++) {
    const a0 = startRad + ((endRad - startRad) * i) / steps;
    const a1 = startRad + ((endRad - startRad) * (i + 1)) / steps;
    out.push(
      seg(
        Math.round(cx + Math.cos(a0) * r),
        Math.round(cy + Math.sin(a0) * r),
        Math.round(cx + Math.cos(a1) * r),
        Math.round(cy + Math.sin(a1) * r),
        opts
      )
    );
  }
  return out;
}

/* =========================================================================
   COURSE 1: NEON DUNES — Portals, curved banked walls, moving doors, ramps
   ========================================================================= */
const NEON_DUNES: HoleDefinition[] = [
  {
    id: 'nd-1',
    course: 'Neon Dunes',
    number: 1,
    name: 'Oasis Warmup',
    par: 2,
    tagline: 'Bank off the glowing corner cushions to drop a clean ace.',
    tee: { x: 180, y: 360 },
    cup: { x: 1080, y: 360 },
    cupRadius: 19,
    floors: [{ x: 100, y: 200, w: 1080, h: 320, radius: 36 }],
    walls: [
      ...rectWalls(100, 200, 1080, 320, [], { thickness: 14 }),
      // Angled corner bumpers for satisfying bank shots
      seg(100, 260, 160, 200),
      seg(100, 460, 160, 520),
      seg(1120, 200, 1180, 260),
      seg(1120, 520, 1180, 460),
      // Mid twin chevrons
      seg(580, 290, 680, 360),
      seg(580, 430, 680, 360)
    ],
    surfaces: [
      { x: 320, y: 240, w: 170, h: 70, type: 'fast', radius: 14 },
      { x: 320, y: 410, w: 170, h: 70, type: 'fast', radius: 14 },
      { x: 800, y: 265, w: 110, h: 190, type: 'sand', radius: 28 }
    ],
    winds: [],
    hazards: [],
    bumpers: [
      { x: 470, y: 360, r: 22, boost: 460 },
      { x: 960, y: 265, r: 18, boost: 420 },
      { x: 960, y: 455, r: 18, boost: 420 }
    ],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 540, y: 245 },
      { id: 'p2', x: 540, y: 475 }
    ],
    aiWaypoints: [
      { x: 390, y: 260 },
      { x: 740, y: 245 },
      { x: 1080, y: 360 }
    ]
  },
  {
    id: 'nd-2',
    course: 'Neon Dunes',
    number: 2,
    name: 'Curved Mirage',
    par: 3,
    tagline: 'Ride the banked oasis curve around the turquoise lagoon.',
    tee: { x: 200, y: 510 },
    cup: { x: 1080, y: 205 },
    cupRadius: 19,
    floors: [
      { x: 110, y: 410, w: 680, h: 190, radius: 20 },
      { x: 560, y: 120, w: 610, h: 190, radius: 20 },
      { x: 560, y: 270, w: 230, h: 180, radius: 0 },
      { x: 930, y: 270, w: 240, h: 330, radius: 20 }
    ],
    walls: [
      // Outer boundary wrapping L+return loop cleanly
      seg(110, 410, 560, 410),
      seg(560, 410, 560, 120),
      seg(560, 120, 1170, 120),
      seg(1170, 120, 1170, 600),
      seg(1170, 600, 930, 600),
      seg(930, 600, 930, 310),
      seg(930, 310, 790, 310),
      seg(790, 310, 790, 600),
      seg(790, 600, 110, 600),
      seg(110, 600, 110, 410),
      // Smooth banked corners
      ...arcWalls(660, 220, 100, Math.PI, Math.PI * 1.5, 6),
      ...arcWalls(1070, 220, 100, Math.PI * 1.5, Math.PI * 2, 6),
      ...arcWalls(690, 500, 100, 0, Math.PI * 0.5, 6)
    ],
    surfaces: [
      { x: 280, y: 450, w: 180, h: 100, type: 'conveyor', angle: 0, force: 340, radius: 12 },
      { x: 970, y: 380, w: 160, h: 150, type: 'sand', radius: 22 }
    ],
    winds: [],
    hazards: [{ x: 635, y: 345, w: 80, h: 110, type: 'water', radius: 20 }],
    bumpers: [{ x: 860, y: 215, r: 22, boost: 440 }],
    windmills: [],
    movingWalls: [
      {
        id: 'mw1',
        x1: 790,
        y1: 215,
        x2: 910,
        y2: 215,
        dx: 0,
        dy: 70,
        speed: 1.5,
        phase: 0,
        thickness: 14,
        kind: 'door'
      }
    ],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 510, y: 505 },
      { id: 'p2', x: 1050, y: 340 }
    ],
    aiWaypoints: [
      { x: 675, y: 505 },
      { x: 695, y: 215 },
      { x: 1080, y: 205 }
    ],
    decor: [{ x: 280, y: 450, w: 180, h: 100, kind: 'chevron', label: 'BOOST' }]
  },
  {
    id: 'nd-3',
    course: 'Neon Dunes',
    number: 3,
    name: 'Twin Warp Gates',
    par: 3,
    tagline: 'Warp portals preserve your full exit velocity — aim hot!',
    tee: { x: 175, y: 360 },
    cup: { x: 1110, y: 360 },
    cupRadius: 19,
    floors: [
      { x: 100, y: 150, w: 410, h: 420, radius: 24 },
      { x: 590, y: 150, w: 595, h: 420, radius: 24 }
    ],
    walls: [
      ...rectWalls(100, 150, 410, 420),
      ...rectWalls(590, 150, 595, 420),
      // Blocker ridge on far side
      seg(900, 260, 900, 460)
    ],
    surfaces: [
      { x: 240, y: 175, w: 130, h: 120, type: 'fast', radius: 14 },
      { x: 660, y: 295, w: 180, h: 130, type: 'sand', radius: 24 }
    ],
    winds: [],
    hazards: [],
    bumpers: [
      { x: 350, y: 360, r: 22, boost: 480 },
      { x: 1010, y: 255, r: 20, boost: 430 },
      { x: 1010, y: 465, r: 20, boost: 430 }
    ],
    windmills: [],
    movingWalls: [],
    portals: [
      {
        id: 'warp1',
        ax: 445,
        ay: 235,
        aAngle: Math.PI,
        bx: 675,
        by: 225,
        bAngle: 0,
        r: 22,
        colorA: '#22D3EE',
        colorB: '#A78BFA'
      },
      {
        id: 'warp2',
        ax: 445,
        ay: 485,
        aAngle: Math.PI,
        bx: 675,
        by: 495,
        bAngle: 0,
        r: 22,
        colorA: '#F472B6',
        colorB: '#FACC15'
      }
    ],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 310, y: 485 },
      { id: 'p2', x: 820, y: 225 }
    ],
    aiWaypoints: [
      { x: 445, y: 235 },
      { x: 760, y: 225 },
      { x: 960, y: 225 },
      { x: 1110, y: 360 }
    ]
  },
  {
    id: 'nd-4',
    course: 'Neon Dunes',
    number: 4,
    name: 'Windmill Bazaar',
    par: 3,
    tagline: 'Thread the spinning neon blades or wait for the golden gap.',
    tee: { x: 165, y: 360 },
    cup: { x: 1105, y: 360 },
    cupRadius: 19,
    floors: [{ x: 95, y: 150, w: 1090, h: 420, radius: 28 }],
    walls: [
      ...rectWalls(95, 150, 1090, 420),
      seg(515, 150, 515, 295),
      seg(515, 425, 515, 570),
      seg(765, 150, 765, 295),
      seg(765, 425, 765, 570)
    ],
    surfaces: [
      { x: 255, y: 295, w: 160, h: 130, type: 'ice', radius: 18 },
      { x: 880, y: 180, w: 120, h: 120, type: 'sand', radius: 22 },
      { x: 880, y: 420, w: 120, h: 120, type: 'sand', radius: 22 }
    ],
    winds: [],
    hazards: [
      { x: 560, y: 165, w: 160, h: 80, type: 'water', radius: 14 },
      { x: 560, y: 475, w: 160, h: 80, type: 'water', radius: 14 }
    ],
    bumpers: [],
    windmills: [
      {
        id: 'wm1',
        x: 640,
        y: 360,
        bladeLength: 92,
        bladeWidth: 16,
        bladeCount: 4,
        speed: 1.55,
        phase: 0.4,
        color: '#FACC15'
      }
    ],
    movingWalls: [],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 430, y: 225 },
      { id: 'p2', x: 430, y: 495 },
      { id: 'p3', x: 860, y: 360 }
    ],
    aiWaypoints: [
      { x: 440, y: 360 },
      { x: 640, y: 360 },
      { x: 1105, y: 360 }
    ]
  },
  {
    id: 'nd-5',
    course: 'Neon Dunes',
    number: 5,
    name: 'Double-Deck Ramp',
    par: 4,
    tagline: 'Blast up the upper deck ramp or bounce cleanly along the canyon floor.',
    tee: { x: 170, y: 500 },
    cup: { x: 1100, y: 220 },
    cupRadius: 19,
    floors: [{ x: 100, y: 130, w: 1080, h: 460, radius: 28 }],
    walls: [
      ...rectWalls(100, 130, 1080, 460),
      // Divider between upper express deck & lower sand canyon (low hoppable middle!)
      seg(340, 320, 620, 320, { low: true }),
      seg(620, 320, 880, 320),
      seg(340, 130, 340, 235),
      seg(880, 320, 880, 455)
    ],
    surfaces: [
      { x: 410, y: 165, w: 380, h: 110, type: 'conveyor', angle: 0, force: 360, radius: 14 },
      { x: 420, y: 410, w: 280, h: 120, type: 'sand', radius: 26 },
      { x: 930, y: 360, w: 190, h: 120, type: 'fast', radius: 14 }
    ],
    winds: [],
    hazards: [{ x: 750, y: 360, w: 95, h: 190, type: 'water', radius: 16 }],
    bumpers: [
      { x: 255, y: 225, r: 22, boost: 520 },
      { x: 990, y: 220, r: 19, boost: 430 }
    ],
    windmills: [],
    movingWalls: [
      {
        id: 'mw1',
        x1: 880,
        y1: 150,
        x2: 880,
        y2: 240,
        dx: 0,
        dy: 85,
        speed: 1.8,
        phase: 0.7,
        thickness: 14,
        kind: 'door'
      }
    ],
    portals: [],
    jumpPads: [{ x: 300, y: 440, r: 24, vz: 300, boostX: 160, boostY: -220 }],
    powerUpSpawns: [
      { id: 'p1', x: 560, y: 220 },
      { id: 'p2', x: 650, y: 505 }
    ],
    aiWaypoints: [
      { x: 245, y: 270 },
      { x: 540, y: 220 },
      { x: 890, y: 220 },
      { x: 1100, y: 220 }
    ],
    decor: [
      { x: 410, y: 165, w: 380, h: 110, kind: 'deck', label: 'UPPER DECK' },
      { x: 340, y: 312, w: 280, h: 16, kind: 'chevron', label: 'HOP' }
    ]
  },
  {
    id: 'nd-6',
    course: 'Neon Dunes',
    number: 6,
    name: 'Pinball Oasis',
    par: 3,
    tagline: 'Bumper chaos meets twin sliding sandstone gates.',
    tee: { x: 165, y: 360 },
    cup: { x: 1110, y: 360 },
    cupRadius: 19,
    floors: [{ x: 95, y: 120, w: 1090, h: 480, radius: 34 }],
    walls: [
      ...rectWalls(95, 120, 1090, 480),
      ...arcWalls(185, 210, 90, Math.PI, Math.PI * 1.5, 5),
      ...arcWalls(185, 510, 90, Math.PI * 0.5, Math.PI, 5),
      ...arcWalls(1095, 210, 90, Math.PI * 1.5, Math.PI * 2, 5),
      ...arcWalls(1095, 510, 90, 0, Math.PI * 0.5, 5)
    ],
    surfaces: [
      { x: 420, y: 170, w: 440, h: 380, type: 'ice', radius: 40 }
    ],
    winds: [],
    hazards: [
      { x: 580, y: 135, w: 120, h: 70, type: 'water', radius: 14 },
      { x: 580, y: 515, w: 120, h: 70, type: 'water', radius: 14 }
    ],
    bumpers: [
      { x: 460, y: 260, r: 24, boost: 540, color: '#F472B6' },
      { x: 460, y: 460, r: 24, boost: 540, color: '#F472B6' },
      { x: 640, y: 360, r: 30, boost: 600, color: '#FACC15' },
      { x: 820, y: 260, r: 24, boost: 540, color: '#22D3EE' },
      { x: 820, y: 460, r: 24, boost: 540, color: '#22D3EE' }
    ],
    windmills: [],
    movingWalls: [
      {
        id: 'mw1',
        x1: 965,
        y1: 225,
        x2: 965,
        y2: 335,
        dx: 0,
        dy: 95,
        speed: 1.75,
        phase: 0,
        thickness: 14,
        kind: 'door'
      },
      {
        id: 'mw2',
        x1: 315,
        y1: 385,
        x2: 315,
        y2: 495,
        dx: 0,
        dy: -95,
        speed: 1.75,
        phase: Math.PI,
        thickness: 14,
        kind: 'door'
      }
    ],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 640, y: 250 },
      { id: 'p2', x: 640, y: 470 },
      { id: 'p3', x: 350, y: 240 }
    ],
    aiWaypoints: [
      { x: 380, y: 225 },
      { x: 740, y: 225 },
      { x: 1020, y: 360 },
      { x: 1110, y: 360 }
    ]
  },
  {
    id: 'nd-7',
    course: 'Neon Dunes',
    number: 7,
    name: 'Portal Triplets',
    par: 4,
    tagline: 'Pick the right dune chamber — two paths save two strokes.',
    tee: { x: 170, y: 215 },
    cup: { x: 1105, y: 515 },
    cupRadius: 19,
    floors: [
      { x: 100, y: 125, w: 300, h: 470, radius: 22 },
      { x: 465, y: 125, w: 310, h: 470, radius: 22 },
      { x: 840, y: 125, w: 345, h: 470, radius: 22 }
    ],
    walls: [
      ...rectWalls(100, 125, 300, 470),
      ...rectWalls(465, 125, 310, 470),
      ...rectWalls(840, 125, 345, 470),
      seg(530, 355, 710, 355)
    ],
    surfaces: [
      { x: 160, y: 320, w: 180, h: 120, type: 'sand', radius: 22 },
      { x: 520, y: 165, w: 200, h: 140, type: 'fast', radius: 14 },
      { x: 900, y: 240, w: 220, h: 130, type: 'conveyor', angle: Math.PI / 2, force: 310, radius: 14 }
    ],
    winds: [],
    hazards: [{ x: 950, y: 400, w: 80, h: 150, type: 'water', radius: 16 }],
    bumpers: [
      { x: 620, y: 240, r: 20, boost: 460 },
      { x: 620, y: 475, r: 20, boost: 460 }
    ],
    windmills: [
      {
        id: 'wm1',
        x: 1060,
        y: 355,
        bladeLength: 64,
        bladeWidth: 14,
        bladeCount: 3,
        speed: 1.9,
        phase: 0.2
      }
    ],
    movingWalls: [],
    portals: [
      {
        id: 'p-ab',
        ax: 325,
        ay: 515,
        aAngle: 0,
        bx: 525,
        by: 225,
        bAngle: 0,
        r: 22,
        colorA: '#22D3EE',
        colorB: '#A78BFA'
      },
      {
        id: 'p-bc',
        ax: 715,
        ay: 500,
        aAngle: Math.PI,
        bx: 915,
        by: 195,
        bAngle: 0,
        r: 22,
        colorA: '#F472B6',
        colorB: '#34D399'
      }
    ],
    jumpPads: [{ x: 705, y: 220, r: 22, vz: 250, boostX: -120, boostY: 180 }],
    powerUpSpawns: [
      { id: 'p1', x: 250, y: 360 },
      { id: 'p2', x: 620, y: 410 }
    ],
    aiWaypoints: [
      { x: 325, y: 515 },
      { x: 705, y: 220 },
      { x: 715, y: 500 },
      { x: 1095, y: 195 },
      { x: 1105, y: 515 }
    ]
  },
  {
    id: 'nd-8',
    course: 'Neon Dunes',
    number: 8,
    name: 'Mirage Gauntlet',
    par: 4,
    tagline: 'Split S-curve with opposing doors and a sneaky middle island.',
    tee: { x: 160, y: 195 },
    cup: { x: 1110, y: 525 },
    cupRadius: 19,
    floors: [
      { x: 100, y: 120, w: 1080, h: 480, radius: 26 }
    ],
    walls: [
      ...rectWalls(100, 120, 1080, 480),
      seg(360, 120, 360, 420),
      seg(640, 290, 640, 600),
      seg(920, 120, 920, 420),
      seg(100, 290, 230, 290, { low: true })
    ],
    surfaces: [
      { x: 400, y: 160, w: 200, h: 120, type: 'sand', radius: 22 },
      { x: 680, y: 440, w: 200, h: 120, type: 'fast', radius: 14 },
      { x: 145, y: 410, w: 170, h: 140, type: 'conveyor', angle: 0, force: 340, radius: 12 }
    ],
    winds: [],
    hazards: [
      { x: 430, y: 470, w: 140, h: 90, type: 'water', radius: 16 },
      { x: 710, y: 150, w: 140, h: 95, type: 'water', radius: 16 }
    ],
    bumpers: [
      { x: 332, y: 535, r: 20, boost: 460 },
      { x: 780, y: 315, r: 22, boost: 490 },
      { x: 1045, y: 260, r: 22, boost: 470 }
    ],
    windmills: [],
    movingWalls: [
      {
        id: 'mw1',
        x1: 360,
        y1: 435,
        x2: 360,
        y2: 525,
        dx: 0,
        dy: 65,
        speed: 1.9,
        phase: 0,
        thickness: 14,
        kind: 'door'
      },
      {
        id: 'mw2',
        x1: 640,
        y1: 145,
        x2: 640,
        y2: 235,
        dx: 0,
        dy: 45,
        speed: 2.1,
        phase: 1.4,
        thickness: 14,
        kind: 'door'
      },
      {
        id: 'mw3',
        x1: 920,
        y1: 435,
        x2: 920,
        y2: 525,
        dx: 0,
        dy: 65,
        speed: 1.7,
        phase: 2.5,
        thickness: 14,
        kind: 'door'
      }
    ],
    portals: [],
    jumpPads: [{ x: 230, y: 200, r: 20, vz: 230, boostX: 0, boostY: 220 }],
    powerUpSpawns: [
      { id: 'p1', x: 500, y: 350 },
      { id: 'p2', x: 780, y: 400 },
      { id: 'p3', x: 1045, y: 390 }
    ],
    aiWaypoints: [
      { x: 230, y: 505 },
      { x: 500, y: 360 },
      { x: 540, y: 205 },
      { x: 780, y: 280 },
      { x: 780, y: 505 },
      { x: 1110, y: 525 }
    ]
  },
  {
    id: 'nd-9',
    course: 'Neon Dunes',
    number: 9,
    name: 'Emerald Citadel',
    par: 5,
    tagline: 'Grand finale: warp portal ring, twin windmills, and chaos bumpers!',
    tee: { x: 155, y: 360 },
    cup: { x: 1115, y: 360 },
    cupRadius: 20,
    floors: [{ x: 90, y: 115, w: 1100, h: 490, radius: 38 }],
    walls: [
      ...rectWalls(90, 115, 1100, 490),
      ...arcWalls(180, 205, 90, Math.PI, Math.PI * 1.5, 5),
      ...arcWalls(180, 515, 90, Math.PI * 0.5, Math.PI, 5),
      ...arcWalls(1100, 205, 90, Math.PI * 1.5, Math.PI * 2, 5),
      ...arcWalls(1100, 515, 90, 0, Math.PI * 0.5, 5),
      // Citadel inner guards
      seg(960, 285, 960, 435, { low: true }),
      seg(450, 290, 520, 290),
      seg(450, 430, 520, 430)
    ],
    surfaces: [
      { x: 250, y: 285, w: 150, h: 150, type: 'fast', radius: 22 },
      { x: 580, y: 300, w: 160, h: 120, type: 'ice', radius: 22 },
      { x: 800, y: 150, w: 130, h: 115, type: 'sand', radius: 22 },
      { x: 800, y: 455, w: 130, h: 115, type: 'sand', radius: 22 }
    ],
    winds: [],
    hazards: [
      { x: 525, y: 125, w: 230, h: 65, type: 'water', radius: 14 },
      { x: 525, y: 530, w: 230, h: 65, type: 'water', radius: 14 }
    ],
    bumpers: [
      { x: 350, y: 205, r: 22, boost: 520 },
      { x: 350, y: 515, r: 22, boost: 520 },
      { x: 1030, y: 215, r: 20, boost: 460 },
      { x: 1030, y: 505, r: 20, boost: 460 }
    ],
    windmills: [
      { id: 'wm1', x: 640, y: 270, bladeLength: 74, bladeWidth: 15, bladeCount: 3, speed: 1.65, phase: 0 },
      { id: 'wm2', x: 640, y: 450, bladeLength: 74, bladeWidth: 15, bladeCount: 3, speed: -1.65, phase: 1.0 }
    ],
    movingWalls: [
      {
        id: 'mw1',
        x1: 865,
        y1: 295,
        x2: 865,
        y2: 390,
        dx: 0,
        dy: -110,
        speed: 1.8,
        phase: 0.4,
        thickness: 14,
        kind: 'door'
      }
    ],
    portals: [
      {
        id: 'citadel-warp',
        ax: 265,
        ay: 175,
        aAngle: Math.PI / 2,
        bx: 785,
        by: 360,
        bAngle: 0,
        r: 22,
        colorA: '#22D3EE',
        colorB: '#F472B6'
      }
    ],
    jumpPads: [{ x: 430, y: 360, r: 23, vz: 260, boostX: 250, boostY: 0 }],
    powerUpSpawns: [
      { id: 'p1', x: 320, y: 360 },
      { id: 'p2', x: 640, y: 360 },
      { id: 'p3', x: 920, y: 235 },
      { id: 'p4', x: 920, y: 485 }
    ],
    aiWaypoints: [
      { x: 430, y: 360 },
      { x: 750, y: 360 },
      { x: 960, y: 245 },
      { x: 1115, y: 360 }
    ]
  }
];

/* =========================================================================
   COURSE 2: SKYLINE ROOFTOP — Wind gusts, sky-bridges, bumper plazas, jumps
   ========================================================================= */
const SKYLINE_ROOFTOP: HoleDefinition[] = [
  {
    id: 'sr-1',
    course: 'Skyline Rooftop',
    number: 1,
    name: 'Penthouse Terrace',
    par: 2,
    tagline: 'Light skyline crosswind drifts straight putts south — compensate!',
    tee: { x: 170, y: 360 },
    cup: { x: 1100, y: 360 },
    cupRadius: 19,
    floors: [{ x: 100, y: 175, w: 1080, h: 370, radius: 26 }],
    walls: [
      ...rectWalls(100, 175, 1080, 370),
      seg(550, 290, 550, 430, { low: true }),
      seg(810, 175, 810, 265),
      seg(810, 455, 810, 545)
    ],
    surfaces: [{ x: 260, y: 225, w: 170, h: 270, type: 'fast', radius: 14 }],
    winds: [{ x: 460, y: 185, w: 280, h: 350, fx: 0, fy: 155, radius: 16 }],
    hazards: [],
    bumpers: [
      { x: 940, y: 275, r: 20, boost: 450, color: '#38BDF8' },
      { x: 940, y: 445, r: 20, boost: 450, color: '#38BDF8' }
    ],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [{ x: 490, y: 360, r: 22, vz: 250, boostX: 210, boostY: 0 }],
    powerUpSpawns: [
      { id: 'p1', x: 650, y: 235 },
      { id: 'p2', x: 650, y: 485 }
    ],
    aiWaypoints: [
      { x: 490, y: 360 },
      { x: 760, y: 360 },
      { x: 1100, y: 360 }
    ]
  },
  {
    id: 'sr-2',
    course: 'Skyline Rooftop',
    number: 2,
    name: 'Sky-Bridge Dash',
    par: 3,
    tagline: 'Thread narrow glass bridges suspended 80 stories above the city.',
    tee: { x: 170, y: 360 },
    cup: { x: 1100, y: 360 },
    cupRadius: 19,
    floors: [
      { x: 100, y: 210, w: 250, h: 300, radius: 22 },
      { x: 340, y: 295, w: 600, h: 130, radius: 0 },
      { x: 930, y: 210, w: 250, h: 300, radius: 22 }
    ],
    walls: [
      // Left pad
      ...rectWalls(100, 210, 250, 300, ['r']),
      seg(350, 210, 350, 295),
      seg(350, 425, 350, 510),
      // Right pad
      ...rectWalls(930, 210, 250, 300, ['l']),
      seg(930, 210, 930, 295),
      seg(930, 425, 930, 510)
      // Sky bridge edges are OPEN chasm drops — high-stakes collision chaos!
    ],
    surfaces: [
      { x: 430, y: 315, w: 420, h: 90, type: 'ice', radius: 10 }
    ],
    winds: [{ x: 520, y: 295, w: 240, h: 130, fx: 0, fy: -120, radius: 10 }],
    hazards: [],
    bumpers: [
      { x: 640, y: 360, r: 18, boost: 460, color: '#F472B6' }
    ],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 270, y: 265 },
      { id: 'p2', x: 270, y: 455 },
      { id: 'p3', x: 1010, y: 265 }
    ],
    aiWaypoints: [
      { x: 350, y: 360 },
      { x: 540, y: 340 },
      { x: 760, y: 380 },
      { x: 1100, y: 360 }
    ],
    decor: [{ x: 350, y: 295, w: 580, h: 130, kind: 'skylight', label: 'SKY BRIDGE' }]
  },
  {
    id: 'sr-3',
    course: 'Skyline Rooftop',
    number: 3,
    name: 'Jump Plaza',
    par: 3,
    tagline: 'Launch across rooftop skylights onto the glowing landing deck!',
    tee: { x: 175, y: 500 },
    cup: { x: 1095, y: 215 },
    cupRadius: 19,
    floors: [
      { x: 105, y: 390, w: 330, h: 205, radius: 22 },
      { x: 505, y: 245, w: 265, h: 220, radius: 22 },
      { x: 850, y: 125, w: 330, h: 220, radius: 22 }
    ],
    walls: [
      ...rectWalls(105, 390, 330, 205, ['r']),
      // Catching rails on middle island (open on bottom-left entry & top-right launch)
      seg(505, 245, 770, 245),
      seg(770, 245, 770, 465),
      seg(505, 465, 770, 465),
      ...rectWalls(850, 125, 330, 220, ['l', 'b'])
    ],
    surfaces: [{ x: 530, y: 270, w: 120, h: 100, type: 'sand', radius: 18 }],
    winds: [],
    hazards: [{ x: 660, y: 385, w: 85, h: 55, type: 'chasm', radius: 12 }],
    bumpers: [{ x: 960, y: 280, r: 20, boost: 440, color: '#22D3EE' }],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [
      { x: 375, y: 455, r: 26, vz: 300, boostX: 200, boostY: -135 },
      { x: 705, y: 315, r: 26, vz: 300, boostX: 235, boostY: -155 }
    ],
    powerUpSpawns: [
      { id: 'p1', x: 265, y: 450 },
      { id: 'p2', x: 635, y: 275 }
    ],
    aiWaypoints: [
      { x: 375, y: 455 },
      { x: 705, y: 315 },
      { x: 1095, y: 215 }
    ]
  },
  {
    id: 'sr-4',
    course: 'Skyline Rooftop',
    number: 4,
    name: 'Neon Bumper Plaza',
    par: 3,
    tagline: 'A sparkling pinball plaza floating in the midnight rain.',
    tee: { x: 165, y: 360 },
    cup: { x: 1110, y: 360 },
    cupRadius: 19,
    floors: [{ x: 100, y: 125, w: 1080, h: 470, radius: 32 }],
    walls: [
      ...rectWalls(100, 125, 1080, 470),
      ...arcWalls(185, 210, 85, Math.PI, Math.PI * 1.5, 5),
      ...arcWalls(185, 510, 85, Math.PI * 0.5, Math.PI, 5),
      ...arcWalls(1095, 210, 85, Math.PI * 1.5, Math.PI * 2, 5),
      ...arcWalls(1095, 510, 85, 0, Math.PI * 0.5, 5)
    ],
    surfaces: [
      { x: 380, y: 175, w: 520, h: 370, type: 'fast', radius: 30 }
    ],
    winds: [{ x: 400, y: 175, w: 480, h: 175, fx: 130, fy: 0, radius: 20 }],
    hazards: [],
    bumpers: [
      { x: 420, y: 245, r: 22, boost: 520, color: '#F472B6' },
      { x: 420, y: 475, r: 22, boost: 520, color: '#38BDF8' },
      { x: 560, y: 360, r: 26, boost: 580, color: '#FACC15' },
      { x: 720, y: 245, r: 22, boost: 520, color: '#34D399' },
      { x: 720, y: 475, r: 22, boost: 520, color: '#A78BFA' },
      { x: 860, y: 360, r: 24, boost: 550, color: '#F43F5E' }
    ],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 560, y: 215 },
      { id: 'p2', x: 560, y: 505 },
      { id: 'p3', x: 720, y: 360 }
    ],
    aiWaypoints: [
      { x: 350, y: 210 },
      { x: 840, y: 210 },
      { x: 1110, y: 360 }
    ]
  },
  {
    id: 'sr-5',
    course: 'Skyline Rooftop',
    number: 5,
    name: 'Helipad Crosswind',
    par: 4,
    tagline: 'Twin opposing jet streams wrap the circular helipad green.',
    tee: { x: 170, y: 190 },
    cup: { x: 1095, y: 525 },
    cupRadius: 19,
    floors: [{ x: 100, y: 120, w: 1080, h: 480, radius: 28 }],
    walls: [
      ...rectWalls(100, 120, 1080, 480),
      seg(440, 260, 840, 260),
      seg(440, 460, 840, 460)
    ],
    surfaces: [
      { x: 460, y: 280, w: 360, h: 160, type: 'ice', radius: 24 }
    ],
    winds: [
      { x: 300, y: 125, w: 680, h: 125, fx: 210, fy: 0, radius: 12 },
      { x: 300, y: 470, w: 680, h: 125, fx: -180, fy: 0, radius: 12 }
    ],
    hazards: [
      { x: 960, y: 145, w: 190, h: 130, type: 'chasm', radius: 18 },
      { x: 130, y: 445, w: 190, h: 130, type: 'chasm', radius: 18 }
    ],
    bumpers: [
      { x: 360, y: 360, r: 22, boost: 480, color: '#38BDF8' },
      { x: 920, y: 360, r: 22, boost: 480, color: '#38BDF8' }
    ],
    windmills: [
      { id: 'wm1', x: 640, y: 360, bladeLength: 68, bladeWidth: 14, bladeCount: 3, speed: 1.7, phase: 0.4, color: '#22D3EE' }
    ],
    movingWalls: [],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 640, y: 185 },
      { id: 'p2', x: 640, y: 535 }
    ],
    aiWaypoints: [
      { x: 250, y: 360 },
      { x: 640, y: 360 },
      { x: 1020, y: 360 },
      { x: 1095, y: 525 }
    ]
  },
  {
    id: 'sr-6',
    course: 'Skyline Rooftop',
    number: 6,
    name: 'Billboard Split',
    par: 3,
    tagline: 'Upper warp shortcut or lower high-speed conveyor bank!',
    tee: { x: 165, y: 360 },
    cup: { x: 1110, y: 360 },
    cupRadius: 19,
    floors: [
      { x: 100, y: 125, w: 1080, h: 190, radius: 20 },
      { x: 100, y: 405, w: 1080, h: 190, radius: 20 },
      { x: 100, y: 270, w: 220, h: 180, radius: 0 },
      { x: 960, y: 270, w: 220, h: 180, radius: 0 }
    ],
    walls: [
      seg(100, 125, 1180, 125),
      seg(1180, 125, 1180, 595),
      seg(1180, 595, 100, 595),
      seg(100, 595, 100, 125),
      // Inner chasm block
      seg(320, 315, 960, 315),
      seg(960, 315, 960, 405),
      seg(960, 405, 320, 405),
      seg(320, 405, 320, 315)
    ],
    surfaces: [
      { x: 420, y: 445, w: 440, h: 105, type: 'conveyor', angle: 0, force: 380, radius: 14 },
      { x: 690, y: 155, w: 180, h: 125, type: 'sand', radius: 20 }
    ],
    winds: [],
    hazards: [{ x: 330, y: 325, w: 620, h: 70, type: 'chasm', radius: 8 }],
    bumpers: [{ x: 1030, y: 225, r: 20, boost: 440, color: '#F472B6' }],
    windmills: [],
    movingWalls: [
      { id: 'mw1', x1: 580, y1: 140, x2: 580, y2: 230, dx: 0, dy: 70, speed: 2.0, phase: 0, thickness: 14, kind: 'door' }
    ],
    portals: [
      {
        id: 'bill-warp',
        ax: 380,
        ay: 215,
        aAngle: Math.PI,
        bx: 940,
        by: 215,
        bAngle: 0,
        r: 22,
        colorA: '#38BDF8',
        colorB: '#FACC15'
      }
    ],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 640, y: 495 },
      { id: 'p2', x: 640, y: 220 }
    ],
    aiWaypoints: [
      { x: 255, y: 215 },
      { x: 380, y: 215 },
      { x: 1045, y: 360 },
      { x: 1110, y: 360 }
    ],
    decor: [{ x: 420, y: 445, w: 440, h: 105, kind: 'chevron', label: 'TURBO' }]
  },
  {
    id: 'sr-7',
    course: 'Skyline Rooftop',
    number: 7,
    name: 'Antenna Spiral',
    par: 4,
    tagline: 'Zip through twin rotating antennae above the neon cloud deck.',
    tee: { x: 165, y: 520 },
    cup: { x: 640, y: 360 },
    cupRadius: 19,
    floors: [{ x: 100, y: 120, w: 1080, h: 480, radius: 36 }],
    walls: [
      ...rectWalls(100, 120, 1080, 480),
      seg(290, 260, 960, 260),
      seg(960, 260, 960, 470),
      seg(430, 470, 960, 470),
      seg(430, 310, 430, 470)
    ],
    surfaces: [
      { x: 490, y: 145, w: 300, h: 90, type: 'fast', radius: 14 },
      { x: 760, y: 315, w: 140, h: 105, type: 'sand', radius: 18 }
    ],
    winds: [{ x: 125, y: 200, w: 140, h: 280, fx: 0, fy: -150, radius: 16 }],
    hazards: [{ x: 130, y: 140, w: 120, h: 80, type: 'chasm', radius: 14 }],
    bumpers: [
      { x: 1065, y: 205, r: 24, boost: 520, color: '#22D3EE' },
      { x: 1065, y: 515, r: 24, boost: 520, color: '#F472B6' }
    ],
    windmills: [
      { id: 'wm1', x: 640, y: 360, bladeLength: 74, bladeWidth: 13, bladeCount: 2, speed: 1.5, phase: 0.5, color: '#FACC15' }
    ],
    movingWalls: [],
    portals: [],
    jumpPads: [{ x: 345, y: 525, r: 23, vz: 240, boostX: 0, boostY: -220 }],
    powerUpSpawns: [
      { id: 'p1', x: 1065, y: 360 },
      { id: 'p2', x: 640, y: 190 }
    ],
    aiWaypoints: [
      { x: 195, y: 215 },
      { x: 1065, y: 195 },
      { x: 1065, y: 525 },
      { x: 345, y: 525 },
      { x: 640, y: 360 }
    ]
  },
  {
    id: 'sr-8',
    course: 'Skyline Rooftop',
    number: 8,
    name: 'Cloudline Express',
    par: 4,
    tagline: 'Chain three jump pads across floating skyline platforms!',
    tee: { x: 165, y: 360 },
    cup: { x: 1115, y: 360 },
    cupRadius: 19,
    floors: [
      { x: 95, y: 245, w: 200, h: 230, radius: 22 },
      { x: 360, y: 140, w: 200, h: 210, radius: 22 },
      { x: 625, y: 360, w: 200, h: 220, radius: 22 },
      { x: 895, y: 225, w: 290, h: 270, radius: 22 }
    ],
    walls: [
      ...rectWalls(95, 245, 200, 230, ['r']),
      // Catching back rails on floating islands 2 and 3
      seg(360, 140, 560, 140),
      seg(560, 140, 560, 350),
      seg(625, 580, 825, 580),
      seg(825, 360, 825, 580),
      ...rectWalls(895, 225, 290, 270, ['l'])
    ],
    surfaces: [
      { x: 935, y: 265, w: 110, h: 190, type: 'ice', radius: 18 }
    ],
    winds: [{ x: 360, y: 140, w: 465, h: 440, fx: 0, fy: 45, radius: 20 }],
    hazards: [],
    bumpers: [
      { x: 1040, y: 290, r: 18, boost: 440 },
      { x: 1040, y: 430, r: 18, boost: 440 }
    ],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [
      { x: 245, y: 315, r: 25, vz: 310, boostX: 195, boostY: -105 },
      { x: 505, y: 275, r: 25, vz: 315, boostX: 195, boostY: 165 },
      { x: 775, y: 430, r: 25, vz: 310, boostX: 205, boostY: -95 }
    ],
    powerUpSpawns: [
      { id: 'p1', x: 460, y: 195 },
      { id: 'p2', x: 725, y: 525 }
    ],
    aiWaypoints: [
      { x: 245, y: 315 },
      { x: 505, y: 275 },
      { x: 775, y: 430 },
      { x: 1115, y: 360 }
    ]
  },
  {
    id: 'sr-9',
    course: 'Skyline Rooftop',
    number: 9,
    name: 'Apex Crown Deck',
    par: 5,
    tagline: 'Skyline championship finale: gust corridors, warps, and windmills!',
    tee: { x: 155, y: 360 },
    cup: { x: 1115, y: 360 },
    cupRadius: 20,
    floors: [{ x: 90, y: 115, w: 1100, h: 490, radius: 34 }],
    walls: [
      ...rectWalls(90, 115, 1100, 490),
      seg(360, 115, 360, 275),
      seg(360, 445, 360, 605),
      seg(905, 115, 905, 275),
      seg(905, 445, 905, 605),
      seg(610, 285, 670, 285, { low: true }),
      seg(610, 435, 670, 435, { low: true })
    ],
    surfaces: [
      { x: 185, y: 155, w: 140, h: 100, type: 'fast', radius: 14 },
      { x: 185, y: 465, w: 140, h: 100, type: 'fast', radius: 14 },
      { x: 540, y: 300, w: 200, h: 120, type: 'ice', radius: 18 }
    ],
    winds: [
      { x: 400, y: 135, w: 470, h: 120, fx: 200, fy: 0, radius: 14 },
      { x: 400, y: 465, w: 470, h: 120, fx: -150, fy: 0, radius: 14 }
    ],
    hazards: [
      { x: 970, y: 145, w: 170, h: 95, type: 'chasm', radius: 16 },
      { x: 970, y: 480, w: 170, h: 95, type: 'chasm', radius: 16 }
    ],
    bumpers: [
      { x: 475, y: 360, r: 22, boost: 520, color: '#F472B6' },
      { x: 805, y: 360, r: 22, boost: 520, color: '#38BDF8' }
    ],
    windmills: [
      { id: 'wm1', x: 640, y: 360, bladeLength: 82, bladeWidth: 15, bladeCount: 4, speed: 1.75, phase: 0.3, color: '#FACC15' }
    ],
    movingWalls: [
      { id: 'mw1', x1: 360, y1: 295, x2: 360, y2: 385, dx: 0, dy: 45, speed: 2.0, phase: 0, thickness: 14, kind: 'door' },
      { id: 'mw2', x1: 905, y1: 335, x2: 905, y2: 425, dx: 0, dy: -45, speed: 2.0, phase: 1.5, thickness: 14, kind: 'door' }
    ],
    portals: [
      {
        id: 'apex-warp',
        ax: 225,
        ay: 185,
        aAngle: Math.PI / 2,
        bx: 965,
        by: 295,
        bAngle: 0,
        r: 22,
        colorA: '#38BDF8',
        colorB: '#F472B6'
      }
    ],
    jumpPads: [{ x: 225, y: 515, r: 23, vz: 270, boostX: 220, boostY: -155 }],
    powerUpSpawns: [
      { id: 'p1', x: 280, y: 360 },
      { id: 'p2', x: 640, y: 205 },
      { id: 'p3', x: 640, y: 515 }
    ],
    aiWaypoints: [
      { x: 280, y: 360 },
      { x: 540, y: 360 },
      { x: 740, y: 360 },
      { x: 1115, y: 360 }
    ]
  }
];

/* =========================================================================
   COURSE 3: VOLCANO FOUNDRY — Lava pits, moving pistons, conveyors, shortcuts
   ========================================================================= */
const VOLCANO_FOUNDRY: HoleDefinition[] = [
  {
    id: 'vf-1',
    course: 'Volcano Foundry',
    number: 1,
    name: 'Smelter Conveyor',
    par: 2,
    tagline: 'Ride the molten conveyor belt past the twin slag vats.',
    tee: { x: 170, y: 360 },
    cup: { x: 1105, y: 360 },
    cupRadius: 19,
    floors: [{ x: 100, y: 165, w: 1080, h: 390, radius: 24 }],
    walls: [
      ...rectWalls(100, 165, 1080, 390),
      seg(450, 290, 620, 290),
      seg(450, 430, 620, 430)
    ],
    surfaces: [
      { x: 320, y: 310, w: 460, h: 100, type: 'conveyor', angle: 0, force: 390, radius: 12 }
    ],
    winds: [],
    hazards: [
      { x: 460, y: 180, w: 280, h: 90, type: 'lava', radius: 16 },
      { x: 460, y: 450, w: 280, h: 90, type: 'lava', radius: 16 }
    ],
    bumpers: [{ x: 930, y: 270, r: 22, boost: 490, color: '#FB923C' }, { x: 930, y: 450, r: 22, boost: 490, color: '#FB923C' }],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 830, y: 260 },
      { id: 'p2', x: 830, y: 460 }
    ],
    aiWaypoints: [
      { x: 450, y: 360 },
      { x: 820, y: 360 },
      { x: 1105, y: 360 }
    ],
    decor: [{ x: 320, y: 310, w: 460, h: 100, kind: 'chevron', label: 'SMELTER' }]
  },
  {
    id: 'vf-2',
    course: 'Volcano Foundry',
    number: 2,
    name: 'Piston Press',
    par: 3,
    tagline: 'Timed forge pistons slam across the lane — slip between strokes!',
    tee: { x: 165, y: 360 },
    cup: { x: 1105, y: 360 },
    cupRadius: 19,
    floors: [{ x: 95, y: 165, w: 1090, h: 390, radius: 22 }],
    walls: [...rectWalls(95, 165, 1090, 390)],
    surfaces: [
      { x: 250, y: 205, w: 160, h: 310, type: 'fast', radius: 14 },
      { x: 860, y: 295, w: 140, h: 130, type: 'sand', radius: 22 }
    ],
    winds: [],
    hazards: [
      { x: 640, y: 175, w: 90, h: 75, type: 'lava', radius: 12 },
      { x: 640, y: 470, w: 90, h: 75, type: 'lava', radius: 12 }
    ],
    bumpers: [],
    windmills: [],
    movingWalls: [
      { id: 'p1', x1: 470, y1: 185, x2: 530, y2: 185, dx: 0, dy: 245, speed: 2.2, phase: 0, thickness: 28, restitution: 1.05, kind: 'piston', color: '#F97316' },
      { id: 'p2', x1: 650, y1: 530, x2: 710, y2: 530, dx: 0, dy: -245, speed: 2.2, phase: Math.PI, thickness: 28, restitution: 1.05, kind: 'piston', color: '#EF4444' },
      { id: 'p3', x1: 810, y1: 185, x2: 860, y2: 185, dx: 0, dy: 245, speed: 2.0, phase: 1.2, thickness: 26, restitution: 1.05, kind: 'piston', color: '#F97316' }
    ],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'pu1', x: 590, y: 360 },
      { id: 'pu2', x: 760, y: 360 }
    ],
    aiWaypoints: [
      { x: 420, y: 360 },
      { x: 760, y: 360 },
      { x: 1105, y: 360 }
    ]
  },
  {
    id: 'vf-3',
    course: 'Volcano Foundry',
    number: 3,
    name: 'Split Forge Shortcut',
    par: 3,
    tagline: 'Safe curved detour south, or thread the blazing lava needle north!',
    tee: { x: 165, y: 360 },
    cup: { x: 1110, y: 360 },
    cupRadius: 19,
    floors: [{ x: 95, y: 125, w: 1090, h: 470, radius: 28 }],
    walls: [
      ...rectWalls(95, 125, 1090, 470),
      seg(390, 275, 890, 275),
      seg(390, 395, 890, 395),
      seg(390, 275, 390, 395),
      seg(890, 275, 890, 395)
    ],
    surfaces: [
      { x: 440, y: 155, w: 400, h: 90, type: 'conveyor', angle: 0, force: 440, radius: 12 },
      { x: 460, y: 455, w: 360, h: 95, type: 'sand', radius: 24 }
    ],
    winds: [],
    hazards: [
      { x: 400, y: 285, w: 480, h: 100, type: 'lava', radius: 12 }
    ],
    bumpers: [
      { x: 300, y: 205, r: 22, boost: 520, color: '#FACC15' },
      { x: 980, y: 205, r: 22, boost: 520, color: '#FACC15' }
    ],
    windmills: [
      { id: 'wm1', x: 640, y: 195, bladeLength: 50, bladeWidth: 13, bladeCount: 2, speed: 2.2, phase: 0, color: '#FB923C' }
    ],
    movingWalls: [],
    portals: [],
    jumpPads: [{ x: 300, y: 495, r: 23, vz: 250, boostX: 280, boostY: -10 }],
    powerUpSpawns: [
      { id: 'pu1', x: 640, y: 505 },
      { id: 'pu2', x: 970, y: 480 }
    ],
    aiWaypoints: [
      { x: 260, y: 205 },
      { x: 640, y: 205 },
      { x: 1020, y: 260 },
      { x: 1110, y: 360 }
    ]
  },
  {
    id: 'vf-4',
    course: 'Volcano Foundry',
    number: 4,
    name: 'Magma Hop',
    par: 3,
    tagline: 'Hop across molten channels — or grab Jump Hop to invent your own line.',
    tee: { x: 170, y: 360 },
    cup: { x: 1105, y: 360 },
    cupRadius: 19,
    floors: [{ x: 100, y: 150, w: 1080, h: 420, radius: 24 }],
    walls: [
      ...rectWalls(100, 150, 1080, 420),
      seg(470, 150, 470, 310, { low: true }),
      seg(470, 410, 470, 570, { low: true }),
      seg(810, 150, 810, 310, { low: true }),
      seg(810, 410, 810, 570, { low: true })
    ],
    surfaces: [
      { x: 540, y: 220, w: 200, h: 280, type: 'ice', radius: 20 }
    ],
    winds: [],
    hazards: [
      { x: 380, y: 165, w: 70, h: 145, type: 'lava', radius: 10 },
      { x: 380, y: 410, w: 70, h: 145, type: 'lava', radius: 10 },
      { x: 830, y: 165, w: 70, h: 145, type: 'lava', radius: 10 },
      { x: 830, y: 410, w: 70, h: 145, type: 'lava', radius: 10 }
    ],
    bumpers: [{ x: 640, y: 360, r: 26, boost: 560, color: '#F97316' }],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [
      { x: 300, y: 235, r: 24, vz: 270, boostX: 220, boostY: 0 },
      { x: 300, y: 485, r: 24, vz: 270, boostX: 220, boostY: 0 }
    ],
    powerUpSpawns: [
      { id: 'p1', x: 640, y: 230, fixedType: 'jump' },
      { id: 'p2', x: 640, y: 490, fixedType: 'jump' }
    ],
    aiWaypoints: [
      { x: 470, y: 360 },
      { x: 640, y: 240 },
      { x: 810, y: 360 },
      { x: 1105, y: 360 }
    ]
  },
  {
    id: 'vf-5',
    course: 'Volcano Foundry',
    number: 5,
    name: 'Caldera Pinball',
    par: 4,
    tagline: 'An erupting ring of fire bumpers surrounded by fast magma-cooled turf.',
    tee: { x: 165, y: 505 },
    cup: { x: 1105, y: 215 },
    cupRadius: 19,
    floors: [{ x: 95, y: 120, w: 1090, h: 480, radius: 36 }],
    walls: [
      ...rectWalls(95, 120, 1090, 480),
      ...arcWalls(185, 210, 90, Math.PI, Math.PI * 1.5, 5),
      ...arcWalls(185, 510, 90, Math.PI * 0.5, Math.PI, 5),
      ...arcWalls(1095, 210, 90, Math.PI * 1.5, Math.PI * 2, 5),
      ...arcWalls(1095, 510, 90, 0, Math.PI * 0.5, 5)
    ],
    surfaces: [
      { x: 320, y: 175, w: 640, h: 370, type: 'fast', radius: 34 }
    ],
    winds: [],
    hazards: [
      { x: 560, y: 300, w: 160, h: 120, type: 'lava', radius: 44 }
    ],
    bumpers: [
      { x: 465, y: 245, r: 26, boost: 560, color: '#F97316' },
      { x: 815, y: 245, r: 26, boost: 560, color: '#F97316' },
      { x: 465, y: 475, r: 26, boost: 560, color: '#EF4444' },
      { x: 815, y: 475, r: 26, boost: 560, color: '#EF4444' },
      { x: 640, y: 200, r: 20, boost: 520, color: '#FACC15' },
      { x: 640, y: 520, r: 20, boost: 520, color: '#FACC15' }
    ],
    windmills: [],
    movingWalls: [],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 360, y: 360 },
      { id: 'p2', x: 920, y: 360 }
    ],
    aiWaypoints: [
      { x: 330, y: 360 },
      { x: 640, y: 155 },
      { x: 1000, y: 190 },
      { x: 1105, y: 215 }
    ]
  },
  {
    id: 'vf-6',
    course: 'Volcano Foundry',
    number: 6,
    name: 'Conveyor Crossroad',
    par: 3,
    tagline: 'Four opposing smelter belts feed the chaotic center warp hub.',
    tee: { x: 165, y: 360 },
    cup: { x: 1110, y: 360 },
    cupRadius: 19,
    floors: [{ x: 100, y: 125, w: 1080, h: 470, radius: 26 }],
    walls: [
      ...rectWalls(100, 125, 1080, 470),
      seg(430, 125, 430, 260),
      seg(430, 460, 430, 595),
      seg(850, 125, 850, 260),
      seg(850, 460, 850, 595)
    ],
    surfaces: [
      { x: 460, y: 150, w: 360, h: 100, type: 'conveyor', angle: 0, force: 380, radius: 12 },
      { x: 460, y: 470, w: 360, h: 100, type: 'conveyor', angle: Math.PI, force: 380, radius: 12 },
      { x: 460, y: 270, w: 110, h: 180, type: 'conveyor', angle: -Math.PI / 2, force: 340, radius: 12 },
      { x: 710, y: 270, w: 110, h: 180, type: 'conveyor', angle: Math.PI / 2, force: 340, radius: 12 }
    ],
    winds: [],
    hazards: [{ x: 590, y: 285, w: 100, h: 150, type: 'lava', radius: 18 }],
    bumpers: [],
    windmills: [],
    movingWalls: [],
    portals: [
      {
        id: 'forge-warp',
        ax: 350,
        ay: 205,
        aAngle: Math.PI / 2,
        bx: 930,
        by: 515,
        bAngle: -Math.PI / 2,
        r: 22,
        colorA: '#FB923C',
        colorB: '#22D3EE'
      }
    ],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 640, y: 200 },
      { id: 'p2', x: 640, y: 520 }
    ],
    aiWaypoints: [
      { x: 515, y: 200 },
      { x: 890, y: 200 },
      { x: 1110, y: 360 }
    ]
  },
  {
    id: 'vf-7',
    course: 'Volcano Foundry',
    number: 7,
    name: 'Anvil Corridor',
    par: 4,
    tagline: 'Dodge crushing anvil pistons along a twin-bridge obsidian canyon.',
    tee: { x: 165, y: 195 },
    cup: { x: 1105, y: 520 },
    cupRadius: 19,
    floors: [{ x: 95, y: 120, w: 1090, h: 480, radius: 22 }],
    walls: [
      ...rectWalls(95, 120, 1090, 480),
      seg(100, 305, 860, 305),
      seg(420, 415, 1185, 415)
    ],
    surfaces: [
      { x: 320, y: 145, w: 480, h: 130, type: 'fast', radius: 14 },
      { x: 340, y: 440, w: 480, h: 130, type: 'conveyor', angle: 0, force: 360, radius: 14 }
    ],
    winds: [],
    hazards: [{ x: 125, y: 440, w: 160, h: 130, type: 'lava', radius: 16 }],
    bumpers: [{ x: 1035, y: 215, r: 24, boost: 510, color: '#FACC15' }],
    windmills: [],
    movingWalls: [
      { id: 'an1', x1: 420, y1: 145, x2: 470, y2: 145, dx: 0, dy: 115, speed: 2.3, phase: 0, thickness: 26, kind: 'piston', color: '#F97316' },
      { id: 'an2', x1: 680, y1: 280, x2: 730, y2: 280, dx: 0, dy: -115, speed: 2.3, phase: Math.PI, thickness: 26, kind: 'piston', color: '#EF4444' },
      { id: 'an3', x1: 620, y1: 435, x2: 670, y2: 435, dx: 0, dy: 125, speed: 2.1, phase: 0.7, thickness: 26, kind: 'piston', color: '#F97316' }
    ],
    portals: [],
    jumpPads: [],
    powerUpSpawns: [
      { id: 'p1', x: 560, y: 215 },
      { id: 'p2', x: 500, y: 505 },
      { id: 'p3', x: 960, y: 360 }
    ],
    aiWaypoints: [
      { x: 980, y: 215 },
      { x: 980, y: 360 },
      { x: 355, y: 360 },
      { x: 355, y: 515 },
      { x: 1105, y: 520 }
    ]
  },
  {
    id: 'vf-8',
    course: 'Volcano Foundry',
    number: 8,
    name: 'Furnace Core',
    par: 4,
    tagline: 'Circular forge heart guarded by counter-spinning ember blades.',
    tee: { x: 170, y: 360 },
    cup: { x: 1110, y: 360 },
    cupRadius: 19,
    floors: [{ x: 95, y: 120, w: 1090, h: 480, radius: 34 }],
    walls: [
      ...rectWalls(95, 120, 1090, 480),
      seg(370, 260, 470, 260),
      seg(370, 460, 470, 460),
      seg(810, 260, 910, 260),
      seg(810, 460, 910, 460)
    ],
    surfaces: [
      { x: 205, y: 160, w: 130, h: 400, type: 'ice', radius: 18 },
      { x: 940, y: 160, w: 130, h: 400, type: 'sand', radius: 22 }
    ],
    winds: [],
    hazards: [
      { x: 520, y: 140, w: 240, h: 80, type: 'lava', radius: 16 },
      { x: 520, y: 500, w: 240, h: 80, type: 'lava', radius: 16 }
    ],
    bumpers: [
      { x: 640, y: 360, r: 22, boost: 560, color: '#FACC15' }
    ],
    windmills: [
      { id: 'wm1', x: 530, y: 360, bladeLength: 82, bladeWidth: 15, bladeCount: 3, speed: 1.8, phase: 0, color: '#FB923C' },
      { id: 'wm2', x: 750, y: 360, bladeLength: 82, bladeWidth: 15, bladeCount: 3, speed: -1.8, phase: 1.1, color: '#F43F5E' }
    ],
    movingWalls: [],
    portals: [],
    jumpPads: [{ x: 300, y: 360, r: 22, vz: 255, boostX: 250, boostY: 0 }],
    powerUpSpawns: [
      { id: 'p1', x: 420, y: 190 },
      { id: 'p2', x: 420, y: 530 },
      { id: 'p3', x: 860, y: 360 }
    ],
    aiWaypoints: [
      { x: 300, y: 360 },
      { x: 640, y: 270 },
      { x: 900, y: 360 },
      { x: 1110, y: 360 }
    ]
  },
  {
    id: 'vf-9',
    course: 'Volcano Foundry',
    number: 9,
    name: 'Crown of Magma',
    par: 5,
    tagline: 'Ultimate volcano gauntlet: pistons, warp gates, lava moats, and glory!',
    tee: { x: 155, y: 360 },
    cup: { x: 1115, y: 360 },
    cupRadius: 20,
    floors: [{ x: 90, y: 115, w: 1100, h: 490, radius: 36 }],
    walls: [
      ...rectWalls(90, 115, 1100, 490),
      ...arcWalls(180, 205, 90, Math.PI, Math.PI * 1.5, 5),
      ...arcWalls(180, 515, 90, Math.PI * 0.5, Math.PI, 5),
      ...arcWalls(1100, 205, 90, Math.PI * 1.5, Math.PI * 2, 5),
      ...arcWalls(1100, 515, 90, 0, Math.PI * 0.5, 5),
      seg(955, 290, 955, 430, { low: true })
    ],
    surfaces: [
      { x: 260, y: 165, w: 280, h: 100, type: 'conveyor', angle: 0, force: 420, radius: 12 },
      { x: 260, y: 455, w: 280, h: 100, type: 'conveyor', angle: 0, force: 420, radius: 12 },
      { x: 650, y: 270, w: 210, h: 180, type: 'fast', radius: 22 }
    ],
    winds: [],
    hazards: [
      { x: 540, y: 130, w: 240, h: 80, type: 'lava', radius: 16 },
      { x: 540, y: 510, w: 240, h: 80, type: 'lava', radius: 16 },
      { x: 350, y: 310, w: 120, h: 100, type: 'lava', radius: 24 }
    ],
    bumpers: [
      { x: 755, y: 360, r: 24, boost: 580, color: '#FACC15' },
      { x: 1020, y: 230, r: 20, boost: 490, color: '#FB923C' },
      { x: 1020, y: 490, r: 20, boost: 490, color: '#FB923C' }
    ],
    windmills: [
      { id: 'wm1', x: 600, y: 360, bladeLength: 78, bladeWidth: 15, bladeCount: 4, speed: 1.85, phase: 0.2, color: '#FB923C' }
    ],
    movingWalls: [
      { id: 'p1', x1: 870, y1: 165, x2: 920, y2: 165, dx: 0, dy: 145, speed: 2.0, phase: 0, thickness: 24, kind: 'piston', color: '#EF4444' },
      { id: 'p2', x1: 870, y1: 555, x2: 920, y2: 555, dx: 0, dy: -145, speed: 2.0, phase: Math.PI, thickness: 24, kind: 'piston', color: '#F97316' }
    ],
    portals: [
      {
        id: 'crown-warp',
        ax: 265,
        ay: 215,
        aAngle: Math.PI / 2,
        bx: 910,
        by: 360,
        bAngle: 0,
        r: 22,
        colorA: '#FACC15',
        colorB: '#F43F5E'
      }
    ],
    jumpPads: [{ x: 265, y: 505, r: 24, vz: 280, boostX: 285, boostY: -12 }],
    powerUpSpawns: [
      { id: 'pu1', x: 460, y: 215 },
      { id: 'pu2', x: 460, y: 505 },
      { id: 'pu3', x: 755, y: 240 },
      { id: 'pu4', x: 755, y: 480 }
    ],
    aiWaypoints: [
      { x: 460, y: 215 },
      { x: 640, y: 245 },
      { x: 960, y: 245 },
      { x: 1115, y: 360 }
    ]
  }
];

export const ALL_COURSES: Record<CourseThemeId, HoleDefinition[]> = {
  'Neon Dunes': NEON_DUNES,
  'Skyline Rooftop': SKYLINE_ROOFTOP,
  'Volcano Foundry': VOLCANO_FOUNDRY
};

const COURSE_ORDER: CourseThemeId[] = ['Neon Dunes', 'Skyline Rooftop', 'Volcano Foundry'];

export function buildPlaylist(course: CourseThemeId, mode: GameModeId): HoleDefinition[] {
  const first = ALL_COURSES[course] ?? ALL_COURSES['Neon Dunes'];
  if (mode === '18-Hole Championship') {
    const idx = COURSE_ORDER.indexOf(course);
    const secondTheme = COURSE_ORDER[(idx + 1) % COURSE_ORDER.length];
    return [...first, ...ALL_COURSES[secondTheme]];
  }
  return [...first];
}

export function getHoleById(id: string): HoleDefinition {
  for (const list of Object.values(ALL_COURSES)) {
    const found = list.find((h) => h.id === id);
    if (found) return found;
  }
  return NEON_DUNES[0];
}

export interface CoursePalette {
  bgDeep: string;
  bgGlowA: string;
  bgGlowB: string;
  turfA: string;
  turfB: string;
  turfBorder: string;
  wallTop: string;
  wallSide: string;
  wallRim: string;
  wallLowRim: string;
  sandFill: string;
  sandEdge: string;
  hazardFill: string;
  hazardAccent: string;
  fastFill: string;
  fastAccent: string;
  iceFill: string;
  accent: string;
  accent2: string;
}

export const COURSE_PALETTES: Record<CourseThemeId, CoursePalette> = {
  'Neon Dunes': {
    bgDeep: '#071717',
    bgGlowA: 'rgba(45, 212, 191, 0.14)',
    bgGlowB: 'rgba(244, 114, 182, 0.10)',
    turfA: '#0E3F38',
    turfB: '#124D44',
    turfBorder: '#2DD4BF',
    wallTop: '#164244',
    wallSide: '#0A2527',
    wallRim: '#2DD4BF',
    wallLowRim: '#FDE047',
    sandFill: '#C8A15E',
    sandEdge: '#E8C984',
    hazardFill: '#0B6380',
    hazardAccent: '#38BDF8',
    fastFill: '#0F695B',
    fastAccent: '#5EEAD4',
    iceFill: '#7DD3FC',
    accent: '#2DD4BF',
    accent2: '#F472B6'
  },
  'Skyline Rooftop': {
    bgDeep: '#070C19',
    bgGlowA: 'rgba(56, 189, 248, 0.16)',
    bgGlowB: 'rgba(167, 139, 250, 0.12)',
    turfA: '#103444',
    turfB: '#144154',
    turfBorder: '#38BDF8',
    wallTop: '#1B2D48',
    wallSide: '#0C1728',
    wallRim: '#38BDF8',
    wallLowRim: '#F472B6',
    sandFill: '#B69362',
    sandEdge: '#DFC295',
    hazardFill: '#080A14',
    hazardAccent: '#A78BFA',
    fastFill: '#12536A',
    fastAccent: '#7DD3FC',
    iceFill: '#A5F3FC',
    accent: '#38BDF8',
    accent2: '#A78BFA'
  },
  'Volcano Foundry': {
    bgDeep: '#160808',
    bgGlowA: 'rgba(251, 146, 60, 0.17)',
    bgGlowB: 'rgba(239, 68, 68, 0.13)',
    turfA: '#1F3329',
    turfB: '#263F33',
    turfBorder: '#FB923C',
    wallTop: '#3B2320',
    wallSide: '#1C0F0D',
    wallRim: '#FB923C',
    wallLowRim: '#FACC15',
    sandFill: '#8B6D52',
    sandEdge: '#B89573',
    hazardFill: '#DC2626',
    hazardAccent: '#FACC15',
    fastFill: '#24523C',
    fastAccent: '#FDBA74',
    iceFill: '#93C5FD',
    accent: '#FB923C',
    accent2: '#FACC15'
  }
};
