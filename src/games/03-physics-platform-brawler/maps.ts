import type { ArenaDef, PlatformDef } from './types';

function makeSpawnRow(y: number, left: number, right: number, count = 10): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    pts.push([Math.round(left + (right - left) * t), y]);
  }
  return pts;
}

const p = (
  id: number,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: PlatformDef['kind'] = 'solid',
  maxHp = 0,
  extra: Partial<PlatformDef> = {}
): PlatformDef => ({ id, x, y, w, h, kind, maxHp, ...extra });

export const ARENAS: ArenaDef[] = [
  /* 1. Sky Foundry */
  {
    id: 'sky-foundry',
    index: 0,
    name: 'Sky Foundry',
    theme: 'foundry',
    skyTop: '#140D26',
    skyMid: '#241438',
    skyBottom: '#431932',
    platformFill: '#241E3A',
    platformCap: '#FACC15',
    accent: '#FB923C',
    ambient: 'embers',
    tagline: 'Molten anvil decks & destructible girder bridges',
    platforms: [
      p(1, 140, 565, 360, 28, 'solid', 0),
      p(2, 780, 565, 360, 28, 'solid', 0),
      p(3, 500, 565, 280, 18, 'wood', 65),
      p(4, 340, 425, 220, 16, 'wood', 55),
      p(5, 720, 425, 220, 16, 'wood', 55),
      p(6, 560, 315, 160, 18, 'thin', 0),
      p(7, 130, 330, 160, 16, 'solid', 0),
      p(8, 990, 330, 160, 16, 'solid', 0),
      p(9, 410, 200, 120, 14, 'wood', 45),
      p(10, 750, 200, 120, 14, 'wood', 45),
      p(11, 220, 593, 28, 80, 'solid', 0),
      p(12, 1032, 593, 28, 80, 'solid', 0)
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [{ x: 520, y: 580, w: 240, h: 170, vx: 0, vy: -980 }],
    spawns: [
      [190, 515], [300, 515], [420, 515], [640, 265], [860, 515],
      [980, 515], [1090, 515], [205, 280], [1070, 280], [640, 510]
    ],
    crownSpots: [[640, 270], [450, 375], [830, 375], [640, 515]]
  },

  /* 2. Twin Towers */
  {
    id: 'twin-towers',
    index: 1,
    name: 'Twin Towers',
    theme: 'towers',
    skyTop: '#0F1029',
    skyMid: '#1C163B',
    skyBottom: '#2F1948',
    platformFill: '#1E2540',
    platformCap: '#38BDF8',
    accent: '#EC4899',
    ambient: 'dust',
    tagline: 'Wall-kick spires bridged by fragile sky planks',
    platforms: [
      p(1, 140, 310, 260, 24, 'solid', 0),
      p(2, 140, 334, 48, 300, 'solid', 0),
      p(3, 352, 334, 48, 300, 'solid', 0),
      p(4, 188, 520, 164, 16, 'thin', 0),
      p(5, 880, 310, 260, 24, 'solid', 0),
      p(6, 880, 334, 48, 300, 'solid', 0),
      p(7, 1092, 334, 48, 300, 'solid', 0),
      p(8, 928, 520, 164, 16, 'thin', 0),
      p(9, 400, 310, 480, 16, 'wood', 50),
      p(10, 400, 465, 480, 16, 'wood', 50),
      p(11, 520, 610, 240, 20, 'solid', 0),
      p(12, 540, 185, 200, 16, 'thin', 0)
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: [
      [180, 260], [280, 260], [360, 260], [920, 260], [1020, 260],
      [1100, 260], [580, 135], [700, 135], [640, 415], [640, 560]
    ],
    crownSpots: [[640, 140], [640, 260], [640, 560], [270, 260], [1010, 260]]
  },

  /* 3. Swinging Bridge */
  {
    id: 'swinging-bridge',
    index: 2,
    name: 'Swinging Bridge',
    theme: 'bridge',
    skyTop: '#160C28',
    skyMid: '#2D143B',
    skyBottom: '#591C47',
    platformFill: '#2E1E38',
    platformCap: '#F472B6',
    accent: '#FACC15',
    ambient: 'embers',
    tagline: 'Oscillating rope bridge over the neon canyon',
    platforms: [
      p(1, 70, 410, 220, 32, 'solid', 0),
      p(2, 990, 410, 220, 32, 'solid', 0),
      p(3, 305, 430, 128, 16, 'bridge', 65, { moveY: 34, moveSpeed: 1.5, movePhase: 0 }),
      p(4, 442, 448, 128, 16, 'bridge', 65, { moveY: 46, moveSpeed: 1.5, movePhase: 0.7 }),
      p(5, 578, 456, 128, 16, 'bridge', 65, { moveY: 54, moveSpeed: 1.5, movePhase: 1.4 }),
      p(6, 714, 448, 128, 16, 'bridge', 65, { moveY: 46, moveSpeed: 1.5, movePhase: 2.1 }),
      p(7, 850, 430, 128, 16, 'bridge', 65, { moveY: 34, moveSpeed: 1.5, movePhase: 2.8 }),
      p(8, 250, 255, 190, 16, 'thin', 0),
      p(9, 840, 255, 190, 16, 'thin', 0),
      p(10, 540, 190, 200, 16, 'wood', 60),
      p(11, 560, 610, 160, 18, 'bounce', 0, { bounceVy: -980 })
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: [
      [110, 360], [200, 360], [310, 205], [400, 205], [590, 140],
      [690, 140], [880, 205], [970, 205], [1040, 360], [1140, 360]
    ],
    crownSpots: [[640, 145], [640, 390], [345, 210], [935, 210]]
  },

  /* 4. Conveyor Pit */
  {
    id: 'conveyor-pit',
    index: 3,
    name: 'Conveyor Pit',
    theme: 'conveyor',
    skyTop: '#0E1226',
    skyMid: '#1C1634',
    skyBottom: '#2B1F2E',
    platformFill: '#1D2233',
    platformCap: '#F59E0B',
    accent: '#22D3EE',
    ambient: 'sparks',
    tagline: 'Powered factory belts push brawlers to the edge!',
    platforms: [
      p(1, 140, 580, 380, 26, 'conveyor', 0, { conveyorSpeed: -210 }),
      p(2, 760, 580, 380, 26, 'conveyor', 0, { conveyorSpeed: 210 }),
      p(3, 520, 580, 240, 26, 'solid', 0),
      p(4, 240, 420, 320, 20, 'conveyor', 0, { conveyorSpeed: 185 }),
      p(5, 720, 420, 320, 20, 'conveyor', 0, { conveyorSpeed: -185 }),
      p(6, 460, 265, 360, 20, 'conveyor', 0, { conveyorSpeed: 165 }),
      p(7, 130, 250, 180, 16, 'wood', 55),
      p(8, 970, 250, 180, 16, 'wood', 55)
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: makeSpawnRow(525, 190, 1090, 10),
    crownSpots: [[640, 215], [640, 525], [390, 370], [890, 370]]
  },

  /* 5. Laser Elevator */
  {
    id: 'laser-elevator',
    index: 4,
    name: 'Laser Elevator',
    theme: 'elevator',
    skyTop: '#0F0A21',
    skyMid: '#230F32',
    skyBottom: '#3B0E2C',
    platformFill: '#1B1934',
    platformCap: '#F43F5E',
    accent: '#38BDF8',
    ambient: 'sparks',
    tagline: 'Rising lift decks & warning-telegraphed laser sweeps',
    platforms: [
      p(1, 470, 570, 340, 24, 'elevator', 0, { moveY: 95, moveSpeed: 1.0, movePhase: 0 }),
      p(2, 130, 470, 220, 22, 'elevator', 0, { moveY: 130, moveSpeed: 0.9, movePhase: 1.8 }),
      p(3, 930, 470, 220, 22, 'elevator', 0, { moveY: 130, moveSpeed: 0.9, movePhase: 3.14 }),
      p(4, 480, 250, 320, 18, 'thin', 0),
      p(5, 160, 210, 180, 16, 'wood', 55),
      p(6, 940, 210, 180, 16, 'wood', 55),
      p(7, 560, 415, 160, 16, 'wood', 50)
    ],
    lasers: [
      { id: 1, orientation: 'h', pos: 340, min: 0, max: 1280, period: 6.5, warnDuration: 1.3, activeDuration: 0.75, phase: 0 },
      { id: 2, orientation: 'v', pos: 410, min: 0, max: 720, period: 8.2, warnDuration: 1.35, activeDuration: 0.7, phase: 3.1 },
      { id: 3, orientation: 'v', pos: 870, min: 0, max: 720, period: 8.2, warnDuration: 1.35, activeDuration: 0.7, phase: 6.2 }
    ],
    zeroGZones: [],
    windVents: [],
    spawns: [
      [180, 160], [280, 160], [520, 200], [640, 200], [760, 200],
      [980, 160], [1080, 160], [540, 500], [640, 500], [740, 500]
    ],
    crownSpots: [[640, 200], [640, 365], [240, 400], [1040, 400]]
  },

  /* 6. Crumble Temple */
  {
    id: 'crumble-temple',
    index: 5,
    name: 'Crumble Temple',
    theme: 'temple',
    skyTop: '#160F24',
    skyMid: '#311B33',
    skyBottom: '#5E2C27',
    platformFill: '#3B2828',
    platformCap: '#F59E0B',
    accent: '#FBBF24',
    ambient: 'dust',
    tagline: 'Ancient sandstone ruins shatter beneath your boots',
    platforms: [
      p(1, 560, 585, 160, 28, 'solid', 0),
      p(2, 160, 575, 190, 20, 'crumble', 35),
      p(3, 365, 575, 180, 20, 'crumble', 35),
      p(4, 735, 575, 180, 20, 'crumble', 35),
      p(5, 930, 575, 190, 20, 'crumble', 35),
      p(6, 220, 445, 220, 18, 'crumble', 35),
      p(7, 530, 445, 220, 18, 'crumble', 35),
      p(8, 840, 445, 220, 18, 'crumble', 35),
      p(9, 130, 315, 200, 18, 'solid', 0),
      p(10, 360, 315, 200, 18, 'crumble', 35),
      p(11, 720, 315, 200, 18, 'crumble', 35),
      p(12, 950, 315, 200, 18, 'solid', 0),
      p(13, 535, 195, 210, 18, 'wood', 55)
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: [
      [180, 265], [270, 265], [450, 265], [590, 145], [690, 145],
      [810, 265], [1000, 265], [1090, 265], [330, 395], [950, 395]
    ],
    crownSpots: [[640, 145], [640, 535], [220, 265], [1060, 265]]
  },

  /* 7. Zero-G Ring */
  {
    id: 'zero-g-ring',
    index: 6,
    name: 'Zero-G Ring',
    theme: 'zerog',
    skyTop: '#080B21',
    skyMid: '#121238',
    skyBottom: '#1F1042',
    platformFill: '#1B2046',
    platformCap: '#A78BFA',
    accent: '#22D3EE',
    ambient: 'stars',
    tagline: 'Float inside the orbital bubble & bounce off bumper pads',
    platforms: [
      p(1, 470, 595, 340, 22, 'solid', 0),
      p(2, 130, 480, 210, 18, 'solid', 0),
      p(3, 940, 480, 210, 18, 'solid', 0),
      p(4, 150, 255, 200, 18, 'thin', 0),
      p(5, 930, 255, 200, 18, 'thin', 0),
      p(6, 520, 155, 240, 18, 'thin', 0),
      p(7, 560, 375, 160, 18, 'wood', 50),
      p(8, 360, 560, 90, 18, 'bounce', 0, { bounceVy: -820, bounceVx: 240 }),
      p(9, 830, 560, 90, 18, 'bounce', 0, { bounceVy: -820, bounceVx: -240 })
    ],
    lasers: [],
    zeroGZones: [{ cx: 640, cy: 360, r: 230, gravityScale: 0.22 }],
    windVents: [],
    spawns: [
      [180, 430], [280, 430], [200, 205], [560, 105], [720, 105],
      [1000, 205], [990, 430], [1090, 430], [560, 545], [720, 545]
    ],
    crownSpots: [[640, 325], [640, 105], [640, 545]]
  },

  /* 8. Crumbling Ice */
  {
    id: 'crumbling-ice',
    index: 7,
    name: 'Crumbling Ice',
    theme: 'ice',
    skyTop: '#0B162D',
    skyMid: '#152A4A',
    skyBottom: '#213D66',
    platformFill: '#244A6E',
    platformCap: '#BAE6FD',
    accent: '#67E8F9',
    ambient: 'snow',
    friction: 0.38,
    tagline: 'Slick glaciers with snappy turn-braking & cracking ice shelves',
    platforms: [
      p(1, 140, 555, 300, 24, 'ice', 0),
      p(2, 470, 565, 340, 22, 'ice', 70),
      p(3, 840, 555, 300, 24, 'ice', 0),
      p(4, 240, 405, 250, 18, 'ice', 50),
      p(5, 790, 405, 250, 18, 'ice', 50),
      p(6, 515, 285, 250, 18, 'ice', 60),
      p(7, 130, 245, 170, 16, 'crumble', 35),
      p(8, 980, 245, 170, 16, 'crumble', 35),
      p(9, 560, 145, 160, 14, 'thin', 0)
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: makeSpawnRow(500, 180, 1100, 10),
    crownSpots: [[640, 235], [640, 515], [360, 355], [920, 355]]
  },

  /* 9. Pinball Spire */
  {
    id: 'pinball-spire',
    index: 8,
    name: 'Pinball Spire',
    theme: 'pinball',
    skyTop: '#160B29',
    skyMid: '#2D124B',
    skyBottom: '#42135E',
    platformFill: '#241842',
    platformCap: '#22D3EE',
    accent: '#FACC15',
    ambient: 'stars',
    tagline: 'Neon spring pads launch fighters through the stratosphere',
    platforms: [
      p(1, 150, 590, 220, 22, 'solid', 0),
      p(2, 530, 590, 220, 22, 'solid', 0),
      p(3, 910, 590, 220, 22, 'solid', 0),
      p(4, 390, 600, 120, 18, 'bounce', 0, { bounceVy: -1020 }),
      p(5, 770, 600, 120, 18, 'bounce', 0, { bounceVy: -1020 }),
      p(6, 200, 405, 190, 18, 'wood', 60),
      p(7, 890, 405, 190, 18, 'wood', 60),
      p(8, 520, 415, 240, 18, 'bounce', 0, { bounceVy: -900 }),
      p(9, 120, 240, 170, 16, 'bounce', 0, { bounceVy: -680, bounceVx: 520 }),
      p(10, 990, 240, 170, 16, 'bounce', 0, { bounceVy: -680, bounceVx: -520 }),
      p(11, 460, 200, 360, 18, 'thin', 0)
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: [
      [190, 540], [310, 540], [580, 540], [700, 540], [970, 540],
      [1080, 540], [290, 355], [980, 355], [540, 150], [740, 150]
    ],
    crownSpots: [[640, 150], [295, 355], [985, 355]]
  },

  /* 10. Cargo Airship */
  {
    id: 'cargo-airship',
    index: 9,
    name: 'Cargo Airship',
    theme: 'airship',
    skyTop: '#13112B',
    skyMid: '#241B40',
    skyBottom: '#3E223B',
    platformFill: '#2A233A',
    platformCap: '#34D399',
    accent: '#FB923C',
    ambient: 'rain',
    tagline: 'Sky-barge decks flanked by roaring jet updrafts',
    platforms: [
      p(1, 200, 520, 880, 32, 'solid', 0),
      p(2, 160, 490, 60, 40, 'solid', 0),
      p(3, 1060, 490, 60, 40, 'solid', 0),
      p(4, 300, 375, 190, 18, 'wood', 55),
      p(5, 545, 345, 190, 18, 'wood', 55),
      p(6, 790, 375, 190, 18, 'wood', 55),
      p(7, 410, 210, 150, 16, 'thin', 0),
      p(8, 720, 210, 150, 16, 'thin', 0),
      p(9, 250, 448, 74, 72, 'wood', 45),
      p(10, 956, 448, 74, 72, 'wood', 45)
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [
      { x: 40, y: 200, w: 120, h: 480, vx: 60, vy: -960 },
      { x: 1120, y: 200, w: 120, h: 480, vx: -60, vy: -960 }
    ],
    spawns: makeSpawnRow(470, 260, 1020, 10),
    crownSpots: [[640, 295], [640, 470], [485, 160], [795, 160]]
  },

  /* 11. Clockwork Gears */
  {
    id: 'clockwork-gears',
    index: 10,
    name: 'Clockwork Gears',
    theme: 'clockwork',
    skyTop: '#14101F',
    skyMid: '#281C2E',
    skyBottom: '#422926',
    platformFill: '#33252C',
    platformCap: '#FBBF24',
    accent: '#F59E0B',
    ambient: 'sparks',
    tagline: 'Precision drifting platforms sweeping in harmonic cycles',
    platforms: [
      p(1, 520, 360, 240, 20, 'solid', 0),
      p(2, 220, 480, 190, 18, 'elevator', 0, { moveX: 70, moveY: 90, moveSpeed: 1.1, movePhase: 0 }),
      p(3, 870, 480, 190, 18, 'elevator', 0, { moveX: -70, moveY: 90, moveSpeed: 1.1, movePhase: 3.14 }),
      p(4, 220, 240, 190, 18, 'elevator', 0, { moveX: 90, moveY: -70, moveSpeed: 1.0, movePhase: 1.57 }),
      p(5, 870, 240, 190, 18, 'elevator', 0, { moveX: -90, moveY: -70, moveSpeed: 1.0, movePhase: 4.71 }),
      p(6, 515, 585, 250, 18, 'wood', 60),
      p(7, 515, 160, 250, 18, 'thin', 0),
      p(8, 95, 360, 120, 18, 'bounce', 0, { bounceVy: -820, bounceVx: 320 }),
      p(9, 1065, 360, 120, 18, 'bounce', 0, { bounceVy: -820, bounceVx: -320 })
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: [
      [560, 310], [720, 310], [560, 110], [720, 110], [560, 535],
      [720, 535], [290, 420], [990, 420], [290, 180], [990, 180]
    ],
    crownSpots: [[640, 310], [640, 110], [640, 535]]
  },

  /* 12. Overdrive Scaffold */
  {
    id: 'overdrive-scaffold',
    index: 11,
    name: 'Overdrive Scaffold',
    theme: 'scaffold',
    skyTop: '#0F0B24',
    skyMid: '#21123C',
    skyBottom: '#39154A',
    platformFill: '#241D3D',
    platformCap: '#84CC16',
    accent: '#EC4899',
    ambient: 'sparks',
    tagline: 'Built for 10-player chaos: fragile beams & vertical shafts',
    platforms: [
      p(1, 100, 595, 260, 18, 'wood', 55),
      p(2, 390, 595, 230, 18, 'wood', 55),
      p(3, 660, 595, 230, 18, 'wood', 55),
      p(4, 920, 595, 260, 18, 'wood', 55),
      p(5, 190, 455, 240, 16, 'thin', 0),
      p(6, 520, 455, 240, 16, 'thin', 0),
      p(7, 850, 455, 240, 16, 'thin', 0),
      p(8, 120, 315, 210, 16, 'wood', 45),
      p(9, 390, 315, 210, 16, 'crumble', 35),
      p(10, 680, 315, 210, 16, 'crumble', 35),
      p(11, 950, 315, 210, 16, 'wood', 45),
      p(12, 320, 185, 200, 16, 'thin', 0),
      p(13, 760, 185, 200, 16, 'thin', 0),
      p(14, 590, 520, 100, 14, 'bounce', 0, { bounceVy: -900 })
    ],
    lasers: [],
    zeroGZones: [],
    windVents: [],
    spawns: [
      [170, 545], [290, 545], [470, 545], [800, 545], [990, 545],
      [1100, 545], [310, 405], [640, 405], [970, 405], [420, 135]
    ],
    crownSpots: [[640, 405], [420, 135], [860, 135], [640, 265]]
  }
];

export function getArenaByIndex(idx: number): ArenaDef {
  return ARENAS[((idx % ARENAS.length) + ARENAS.length) % ARENAS.length];
}
