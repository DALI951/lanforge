import type { MapDefinition, MapName, MapRoom, PropTheme, Rect, StaticProp, Vec2 } from './types';
import { getPropsForTheme } from './props';
import { isPointInRect } from './visibility';

export const WORLD_W = 1440;
export const WORLD_H = 900;
const WT = 16; // wall thickness

function seededRandom(seed: number): () => number {
  let s = (seed >>> 0) || 1337;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function getThemeForMap(name: MapName): PropTheme {
  if (name === 'Retro Arcade') return 'arcade';
  if (name === 'Cargo Warehouse') return 'warehouse';
  return 'office';
}

function outerPerimeterWalls(): Rect[] {
  return [
    { x: 0, y: 0, w: WORLD_W, h: WT },
    { x: 0, y: WORLD_H - WT, w: WORLD_W, h: WT },
    { x: 0, y: 0, w: WT, h: WORLD_H },
    { x: WORLD_W - WT, y: 0, w: WT, h: WORLD_H }
  ];
}

function makeProp(
  uidRef: { n: number },
  defId: string,
  x: number,
  y: number,
  angle: number,
  roomId: string,
  isExtra = false
): StaticProp {
  return { uid: uidRef.n++, defId, x, y, angle, roomId, hitFlash: 0, isExtra };
}

function buildMidnightOffice(): MapDefinition {
  const rooms: MapRoom[] = [
    { id: 'lobby', name: 'RECEPTION LOBBY', code: 'SEC-00', x: 16, y: 590, w: 300, h: 294, floor: 'lobby', tint: '#102428' },
    { id: 'bullpen', name: 'OPEN BULLPEN', code: 'FLR-01', x: 316, y: 290, w: 614, h: 360, floor: 'carpet', tint: '#13212D' },
    { id: 'exec', name: 'EXEC SUITE', code: 'EX-02', x: 16, y: 16, w: 460, h: 274, floor: 'wood', tint: '#221814' },
    { id: 'conf', name: 'BOARDROOM', code: 'BR-03', x: 476, y: 16, w: 454, h: 274, floor: 'marble', tint: '#172128' },
    { id: 'copy', name: 'PRINT & SERVER', code: 'IT-04', x: 930, y: 16, w: 494, h: 420, floor: 'tile', tint: '#111E22' },
    { id: 'break', name: 'BREAK LOUNGE', code: 'LK-05', x: 930, y: 436, w: 494, h: 448, floor: 'wood', tint: '#1F1916' },
    { id: 'hall_s', name: 'SOUTH CORRIDOR', code: 'COR-S', x: 316, y: 650, w: 614, h: 234, floor: 'tile', tint: '#131D22' },
    { id: 'hall_w', name: 'WEST GALLERY', code: 'COR-W', x: 16, y: 290, w: 300, h: 300, floor: 'marble', tint: '#162026' }
  ];

  // Careful wall layout with wide 92px+ doorways for crisp flow
  const walls: Rect[] = [
    ...outerPerimeterWalls(),
    // Seeker Lobby north wall (door x: 120..212) + east wall (door y: 688..784)
    { x: 16, y: 582, w: 104, h: WT },
    { x: 212, y: 582, w: 104, h: WT },
    { x: 308, y: 582, w: WT, h: 106 },
    { x: 308, y: 784, w: WT, h: 100 },

    // Exec Suite south wall (y=282, door x: 132..228) + east wall (x=468, door y: 112..204)
    { x: 16, y: 282, w: 116, h: WT },
    { x: 228, y: 282, w: 248, h: WT },
    { x: 468, y: 16, w: WT, h: 96 },
    { x: 468, y: 204, w: WT, h: 86 },

    // Boardroom south wall (y=282, door x: 644..744)
    { x: 476, y: 282, w: 168, h: WT },
    { x: 744, y: 282, w: 186, h: WT },

    // West divider into Bullpen (x=308, door y: 396..492)
    { x: 308, y: 290, w: WT, h: 106 },
    { x: 308, y: 492, w: WT, h: 98 },

    // Bullpen south wall (y=642, doors x: 420..516 and 748..844)
    { x: 316, y: 642, w: 104, h: WT },
    { x: 516, y: 642, w: 232, h: WT },
    { x: 844, y: 642, w: 86, h: WT },

    // East wall splitting Bullpen/South from Copy & Break (x=922)
    { x: 922, y: 16, w: WT, h: 140 },     // door y: 156..252 (Boardroom -> Copy)
    { x: 922, y: 252, w: WT, h: 148 },    // door y: 400..496 (Bullpen -> Copy/Break)
    { x: 922, y: 496, w: WT, h: 212 },    // door y: 708..804 (South -> Break)
    { x: 922, y: 804, w: WT, h: 80 },

    // Copy vs Break divider (y=428, door x: 1128..1224)
    { x: 930, y: 428, w: 198, h: WT },
    { x: 1224, y: 428, w: 200, h: WT },

    // Subtle interior office desk dividers (partial cubicles for stealth!)
    { x: 500, y: 444, w: 110, h: 14 },
    { x: 678, y: 492, w: 14, h: 88 },
    { x: 1080, y: 120, w: 14, h: 140 }, // server rack spine
    { x: 1230, y: 120, w: 14, h: 140 }, // server rack spine
    { x: 560, y: 745, w: 140, h: 14 }   // south hall planter partition
  ];

  // Interactive doors across key choke points (Seeker lobby doors start closed during Hide!)
  const doors: MapDefinition['doors'] = [
    { id: 'd_lob_n', x: 120, y: 590, w: 92, orientation: 'h', openDir: -1, open: false },
    { id: 'd_lob_e', x: 316, y: 688, w: 96, orientation: 'v', openDir: 1, open: false },
    { id: 'd_exec_s', x: 132, y: 290, w: 96, orientation: 'h', openDir: 1, open: true },
    { id: 'd_conf_s', x: 644, y: 290, w: 100, orientation: 'h', openDir: 1, open: true },
    { id: 'd_conf_e', x: 930, y: 156, w: 96, orientation: 'v', openDir: 1, open: false },
    { id: 'd_bull_w', x: 316, y: 396, w: 96, orientation: 'v', openDir: 1, open: true },
    { id: 'd_bull_e', x: 930, y: 400, w: 96, orientation: 'v', openDir: 1, open: false },
    { id: 'd_copy_s', x: 1128, y: 436, w: 96, orientation: 'h', openDir: 1, open: true },
    { id: 'd_brk_w', x: 930, y: 708, w: 96, orientation: 'v', openDir: -1, open: true }
  ];

  const uidRef = { n: 1 };
  const p = (id: string, x: number, y: number, a: number, r: string) => makeProp(uidRef, id, x, y, a, r);

  const staticProps: StaticProp[] = [
    // Reception Lobby
    p('executive_sofa', 102, 822, Math.PI, 'lobby'),
    p('potted_plant', 46, 636, 0.3, 'lobby'),
    p('water_cooler', 270, 626, 0, 'lobby'),
    p('coffee_mug', 66, 764, 0.5, 'lobby'),
    p('waste_bin', 268, 840, 0, 'lobby'),

    // Exec Suite
    p('executive_sofa', 98, 76, 0, 'exec'),
    p('potted_plant', 426, 56, 0.4, 'exec'),
    p('filing_cabinet', 420, 240, -Math.PI / 2, 'exec'),
    p('swivel_chair', 240, 118, 0.2, 'exec'),
    p('monitor_stack', 240, 64, 0, 'exec'),
    p('desk_lamp', 312, 68, 0.3, 'exec'),
    p('coffee_mug', 202, 68, 0.8, 'exec'),
    p('stapler', 284, 72, -0.2, 'exec'),
    p('waste_bin', 56, 242, 0, 'exec'),
    p('potted_plant', 58, 178, 1.1, 'exec'),
    p('keyboard_tray', 242, 86, 0, 'exec'),

    // Boardroom
    p('swivel_chair', 575, 110, Math.PI / 2, 'conf'),
    p('swivel_chair', 575, 194, Math.PI / 2, 'conf'),
    p('swivel_chair', 710, 74, Math.PI, 'conf'),
    p('swivel_chair', 822, 110, -Math.PI / 2, 'conf'),
    p('swivel_chair', 822, 194, -Math.PI / 2, 'conf'),
    p('monitor_stack', 698, 152, 0, 'conf'),
    p('coffee_mug', 640, 146, 0.4, 'conf'),
    p('desk_lamp', 756, 152, 0, 'conf'),
    p('stapler', 666, 178, 0.6, 'conf'),
    p('potted_plant', 514, 52, 0.9, 'conf'),
    p('water_cooler', 882, 56, 0, 'conf'),
    p('office_printer', 524, 244, 0, 'conf'),

    // West Gallery
    p('potted_plant', 52, 330, 0.2, 'hall_w'),
    p('executive_sofa', 60, 444, -Math.PI / 2, 'hall_w'),
    p('filing_cabinet', 268, 332, Math.PI / 2, 'hall_w'),
    p('water_cooler', 266, 536, Math.PI, 'hall_w'),
    p('waste_bin', 52, 544, 0, 'hall_w'),
    p('desk_lamp', 166, 440, 1.2, 'hall_w'),

    // Open Bullpen
    p('monitor_stack', 428, 356, 0, 'bullpen'),
    p('swivel_chair', 428, 404, 0, 'bullpen'),
    p('coffee_mug', 468, 356, 0.2, 'bullpen'),
    p('keyboard_tray', 426, 378, 0, 'bullpen'),
    p('monitor_stack', 586, 356, 0, 'bullpen'),
    p('swivel_chair', 586, 404, 0.1, 'bullpen'),
    p('stapler', 628, 352, 0.5, 'bullpen'),
    p('monitor_stack', 796, 356, 0, 'bullpen'),
    p('swivel_chair', 796, 404, -0.3, 'bullpen'),
    p('desk_lamp', 852, 356, -0.5, 'bullpen'),
    p('swivel_chair', 518, 548, Math.PI, 'bullpen'),
    p('waste_bin', 368, 594, 0, 'bullpen'),
    p('office_printer', 608, 592, 0, 'bullpen'),
    p('filing_cabinet', 874, 594, -Math.PI / 2, 'bullpen'),
    p('potted_plant', 880, 326, 0.5, 'bullpen'),
    p('coffee_mug', 762, 546, 0.9, 'bullpen'),
    p('keyboard_tray', 590, 520, Math.PI, 'bullpen'),

    // Print & Server Room
    p('office_printer', 1002, 74, 0, 'copy'),
    p('office_printer', 1002, 168, 0, 'copy'),
    p('filing_cabinet', 1000, 300, Math.PI / 2, 'copy'),
    p('filing_cabinet', 1152, 70, 0, 'copy'),
    p('filing_cabinet', 1326, 70, 0, 'copy'),
    p('filing_cabinet', 1372, 178, -Math.PI / 2, 'copy'),
    p('monitor_stack', 1318, 310, Math.PI, 'copy'),
    p('swivel_chair', 1318, 256, Math.PI, 'copy'),
    p('waste_bin', 1044, 388, 0, 'copy'),
    p('stapler', 1272, 312, 0.3, 'copy'),
    p('potted_plant', 1384, 382, 0.6, 'copy'),
    p('desk_lamp', 1158, 302, 0.2, 'copy'),

    // Break Lounge
    p('executive_sofa', 1344, 540, Math.PI / 2, 'break'),
    p('executive_sofa', 1260, 816, Math.PI, 'break'),
    p('water_cooler', 986, 488, 0, 'break'),
    p('potted_plant', 1380, 480, 0.4, 'break'),
    p('potted_plant', 980, 840, 0.9, 'break'),
    p('coffee_mug', 1140, 560, 0.2, 'break'),
    p('coffee_mug', 1180, 620, 1.4, 'break'),
    p('swivel_chair', 1094, 620, Math.PI / 2, 'break'),
    p('swivel_chair', 1236, 620, -Math.PI / 2, 'break'),
    p('waste_bin', 1048, 842, 0, 'break'),
    p('desk_lamp', 1166, 742, 0, 'break'),
    p('filing_cabinet', 1380, 742, -Math.PI / 2, 'break'),

    // South Corridor
    p('potted_plant', 368, 836, 0.3, 'hall_s'),
    p('executive_sofa', 632, 832, Math.PI, 'hall_s'),
    p('water_cooler', 874, 834, Math.PI, 'hall_s'),
    p('waste_bin', 494, 690, 0, 'hall_s'),
    p('coffee_mug', 610, 720, 0.6, 'hall_s'),
    p('stapler', 666, 720, -0.3, 'hall_s')
  ];

  return {
    name: 'Midnight Office',
    subtitle: '8 Rooms • Corporate Blueprint',
    width: WORLD_W,
    height: WORLD_H,
    blueprintAccent: '#34D399',
    rooms,
    walls,
    doors,
    seekerLobby: { x: 16, y: 590, w: 292, h: 294 },
    seekerSpawns: [
      { x: 145, y: 690 },
      { x: 195, y: 740 },
      { x: 120, y: 760 }
    ],
    hiderSpawns: [
      { x: 170, y: 150 },
      { x: 380, y: 180 },
      { x: 700, y: 210 },
      { x: 560, y: 494 },
      { x: 780, y: 520 },
      { x: 1160, y: 200 },
      { x: 1320, y: 180 },
      { x: 1140, y: 660 },
      { x: 1280, y: 700 },
      { x: 150, y: 420 },
      { x: 700, y: 790 }
    ],
    patrolPoints: [
      { x: 165, y: 440 }, { x: 240, y: 160 }, { x: 700, y: 210 },
      { x: 1150, y: 200 }, { x: 1320, y: 360 }, { x: 1160, y: 640 },
      { x: 1280, y: 740 }, { x: 640, y: 790 }, { x: 636, y: 486 },
      { x: 420, y: 480 }, { x: 820, y: 480 }, { x: 450, y: 770 }
    ],
    staticProps
  };
}

function buildRetroArcade(): MapDefinition {
  const rooms: MapRoom[] = [
    { id: 'lobby', name: 'TICKET BOOTH', code: 'ARC-00', x: 16, y: 590, w: 292, h: 294, floor: 'lobby', tint: '#1C1330' },
    { id: 'main', name: 'CABINET HALL', code: 'ARC-01', x: 308, y: 16, w: 614, h: 520, floor: 'arcade_carpet', tint: '#171130' },
    { id: 'pinball', name: 'PINBALL ALLEY', code: 'PIN-02', x: 16, y: 16, w: 292, h: 574, floor: 'arcade_carpet', tint: '#1E1133' },
    { id: 'prize', name: 'PRIZE CORNER', code: 'PRZ-03', x: 922, y: 16, w: 502, h: 420, floor: 'metal', tint: '#131A29' },
    { id: 'snack', name: 'NEON SNACK BAR', code: 'SNK-04', x: 922, y: 436, w: 502, h: 448, floor: 'checker', tint: '#1D1229' },
    { id: 'vip', name: 'FIGHTER LOUNGE', code: 'VIP-05', x: 308, y: 536, w: 614, h: 348, floor: 'arcade_carpet', tint: '#13152E' }
  ];

  const walls: Rect[] = [
    ...outerPerimeterWalls(),
    // Seeker lobby (Ticket Booth)
    { x: 16, y: 582, w: 96, h: WT },     // door x: 112..208
    { x: 208, y: 582, w: 100, h: WT },
    { x: 300, y: 582, w: WT, h: 106 },   // door y: 688..784
    { x: 300, y: 784, w: WT, h: 100 },

    // Pinball Alley vs Cabinet Hall (x=300, door y: 192..292 and 424..520)
    { x: 300, y: 16, w: WT, h: 176 },
    { x: 300, y: 292, w: WT, h: 132 },
    { x: 300, y: 520, w: WT, h: 66 },

    // Cabinet Hall vs Fighter Lounge (y=528, doors x: 430..530 and 708..808)
    { x: 308, y: 528, w: 122, h: WT },
    { x: 530, y: 528, w: 178, h: WT },
    { x: 808, y: 528, w: 114, h: WT },

    // East wall x=914
    { x: 914, y: 16, w: WT, h: 164 },    // door y: 180..280 (Main -> Prize)
    { x: 914, y: 280, w: WT, h: 320 },   // door y: 600..700 (VIP -> Snack)
    { x: 914, y: 700, w: WT, h: 184 },

    // Prize vs Snack divider (y=428, door x: 1108..1208)
    { x: 922, y: 428, w: 186, h: WT },
    { x: 1208, y: 428, w: 216, h: WT },

    // Neon cabinet back-to-back island pillars
    { x: 540, y: 192, w: 160, h: 18 },
    { x: 576, y: 696, w: 18, h: 110 },
    { x: 1136, y: 164, w: 16, h: 124 }
  ];

  const doors: MapDefinition['doors'] = [
    { id: 'a_lob_n', x: 112, y: 590, w: 96, orientation: 'h', openDir: -1, open: false },
    { id: 'a_lob_e', x: 308, y: 688, w: 96, orientation: 'v', openDir: 1, open: false },
    { id: 'a_pin_e1', x: 308, y: 192, w: 100, orientation: 'v', openDir: 1, open: true },
    { id: 'a_pin_e2', x: 308, y: 424, w: 96, orientation: 'v', openDir: 1, open: false },
    { id: 'a_vip_n1', x: 430, y: 536, w: 100, orientation: 'h', openDir: 1, open: true },
    { id: 'a_main_e', x: 922, y: 180, w: 100, orientation: 'v', openDir: 1, open: true },
    { id: 'a_snk_w', x: 922, y: 600, w: 100, orientation: 'v', openDir: -1, open: false },
    { id: 'a_prz_s', x: 1108, y: 436, w: 100, orientation: 'h', openDir: 1, open: true }
  ];

  const uidRef = { n: 100 };
  const p = (id: string, x: number, y: number, a: number, r: string) => makeProp(uidRef, id, x, y, a, r);

  const staticProps: StaticProp[] = [
    // Ticket Booth Lobby
    p('soda_machine', 62, 830, 0, 'lobby'),
    p('soda_trash_bin', 260, 626, 0, 'lobby'),
    p('arcade_stool', 120, 826, 0, 'lobby'),
    p('neon_cactus', 54, 636, 0.3, 'lobby'),
    p('token_cup', 176, 826, 0.5, 'lobby'),

    // Pinball Alley
    p('pinball_table', 84, 96, 0, 'pinball'),
    p('pinball_table', 84, 198, 0, 'pinball'),
    p('pinball_table', 84, 300, 0, 'pinball'),
    p('pinball_table', 84, 402, 0, 'pinball'),
    p('arcade_stool', 162, 96, 0, 'pinball'),
    p('arcade_stool', 162, 300, 0, 'pinball'),
    p('soda_trash_bin', 252, 68, 0, 'pinball'),
    p('token_cup', 228, 128, 0.4, 'pinball'),
    p('neon_cactus', 254, 358, 0.2, 'pinball'),
    p('joystick_box', 68, 526, 0.1, 'pinball'),
    p('soda_machine', 228, 526, Math.PI, 'pinball'),

    // Main Cabinet Hall
    p('arcade_cabinet', 380, 62, 0, 'main'),
    p('arcade_cabinet', 460, 62, 0, 'main'),
    p('arcade_cabinet', 540, 62, 0, 'main'),
    p('arcade_cabinet', 740, 62, 0, 'main'),
    p('arcade_cabinet', 820, 62, 0, 'main'),
    p('arcade_cabinet', 580, 156, 0, 'main'),
    p('arcade_cabinet', 658, 156, 0, 'main'),
    p('arcade_cabinet', 580, 246, Math.PI, 'main'),
    p('arcade_cabinet', 658, 246, Math.PI, 'main'),
    p('arcade_stool', 580, 302, 0, 'main'),
    p('arcade_stool', 658, 302, 0, 'main'),
    p('arcade_stool', 460, 122, 0, 'main'),
    p('soda_trash_bin', 362, 474, 0, 'main'),
    p('popcorn_cart', 856, 468, 0, 'main'),
    p('neon_cactus', 360, 134, 0.7, 'main'),
    p('token_cup', 742, 134, 0.3, 'main'),
    p('joystick_box', 822, 344, 0.4, 'main'),
    p('pinball_table', 432, 372, 0, 'main'),
    p('pinball_table', 776, 372, 0, 'main'),

    // Prize Corner
    p('prize_crane', 990, 82, 0, 'prize'),
    p('prize_crane', 1356, 82, 0, 'prize'),
    p('prize_crane', 1356, 210, 0, 'prize'),
    p('soda_machine', 1002, 370, Math.PI / 2, 'prize'),
    p('neon_cactus', 1272, 64, 0.5, 'prize'),
    p('token_cup', 1084, 90, 0.9, 'prize'),
    p('arcade_stool', 1208, 218, 0, 'prize'),
    p('soda_trash_bin', 1368, 366, 0, 'prize'),
    p('joystick_box', 1076, 260, -0.3, 'prize'),
    p('popcorn_cart', 1218, 358, 0, 'prize'),

    // Snack Bar
    p('popcorn_cart', 1002, 502, 0, 'snack'),
    p('soda_machine', 1360, 506, -Math.PI / 2, 'snack'),
    p('soda_machine', 1360, 594, -Math.PI / 2, 'snack'),
    p('arcade_stool', 1126, 610, 0, 'snack'),
    p('arcade_stool', 1216, 610, 0, 'snack'),
    p('arcade_stool', 1126, 706, 0, 'snack'),
    p('arcade_stool', 1216, 706, 0, 'snack'),
    p('token_cup', 1170, 612, 0.2, 'snack'),
    p('token_cup', 1170, 706, 0.9, 'snack'),
    p('soda_trash_bin', 984, 832, 0, 'snack'),
    p('neon_cactus', 1372, 828, 0.4, 'snack'),
    p('prize_crane', 1244, 822, 0, 'snack'),
    p('joystick_box', 1020, 750, 0.5, 'snack'),

    // Fighter Lounge
    p('arcade_cabinet', 382, 828, Math.PI, 'vip'),
    p('arcade_cabinet', 460, 828, Math.PI, 'vip'),
    p('arcade_cabinet', 742, 828, Math.PI, 'vip'),
    p('arcade_cabinet', 822, 828, Math.PI, 'vip'),
    p('joystick_box', 450, 666, 0, 'vip'),
    p('joystick_box', 736, 666, 0.2, 'vip'),
    p('arcade_stool', 450, 712, 0, 'vip'),
    p('arcade_stool', 736, 712, 0, 'vip'),
    p('soda_trash_bin', 868, 590, 0, 'vip'),
    p('neon_cactus', 356, 590, 0.3, 'vip'),
    p('token_cup', 636, 622, 1.1, 'vip'),
    p('popcorn_cart', 644, 826, 0, 'vip')
  ];

  return {
    name: 'Retro Arcade',
    subtitle: '6 Zones • Neon Floorplan',
    width: WORLD_W,
    height: WORLD_H,
    blueprintAccent: '#22D3EE',
    rooms,
    walls,
    doors,
    seekerLobby: { x: 16, y: 590, w: 284, h: 294 },
    seekerSpawns: [
      { x: 146, y: 696 },
      { x: 196, y: 742 },
      { x: 118, y: 758 }
    ],
    hiderSpawns: [
      { x: 224, y: 200 }, { x: 230, y: 400 },
      { x: 460, y: 220 }, { x: 780, y: 220 },
      { x: 640, y: 430 }, { x: 1080, y: 180 },
      { x: 1260, y: 280 }, { x: 1060, y: 640 },
      { x: 1280, y: 680 }, { x: 440, y: 620 },
      { x: 780, y: 620 }
    ],
    patrolPoints: [
      { x: 215, y: 260 }, { x: 470, y: 220 }, { x: 780, y: 220 },
      { x: 1080, y: 200 }, { x: 1260, y: 340 }, { x: 1060, y: 620 },
      { x: 1280, y: 740 }, { x: 740, y: 600 }, { x: 460, y: 620 },
      { x: 630, y: 420 }, { x: 440, y: 740 }
    ],
    staticProps
  };
}

function buildCargoWarehouse(): MapDefinition {
  const rooms: MapRoom[] = [
    { id: 'lobby', name: 'SECURITY GATE', code: 'SEC-00', x: 16, y: 590, w: 292, h: 294, floor: 'lobby', tint: '#1C1B15' },
    { id: 'dock_a', name: 'LOADING BAY A', code: 'BAY-01', x: 16, y: 16, w: 460, h: 574, floor: 'loading', tint: '#1D1D1B' },
    { id: 'racks', name: 'TIMBER AISLES', code: 'AIS-02', x: 476, y: 16, w: 460, h: 500, floor: 'concrete', tint: '#191C20' },
    { id: 'bay_b', name: 'BARREL STORAGE', code: 'HAZ-03', x: 936, y: 16, w: 488, h: 420, floor: 'metal', tint: '#131D22' },
    { id: 'tools', name: 'TOOL & PAINT SHOP', code: 'WRK-04', x: 936, y: 436, w: 488, h: 448, floor: 'concrete', tint: '#1E1B18' },
    { id: 'lane', name: 'FORKLIFT LANE', code: 'LOG-05', x: 308, y: 516, w: 628, h: 368, floor: 'loading', tint: '#191A18' }
  ];

  const walls: Rect[] = [
    ...outerPerimeterWalls(),
    // Seeker lobby (Security Gate)
    { x: 16, y: 582, w: 96, h: WT },
    { x: 208, y: 582, w: 100, h: WT },
    { x: 300, y: 582, w: WT, h: 106 },
    { x: 300, y: 784, w: WT, h: 100 },

    // Bay A vs Timber Aisles (x=468, doors y: 132..232 and 390..490)
    { x: 468, y: 16, w: WT, h: 116 },
    { x: 468, y: 232, w: WT, h: 158 },
    { x: 468, y: 490, w: WT, h: 34 },

    // Timber Aisles south wall (y=516, doors x: 560..664 and 768..868)
    { x: 468, y: 516, w: 92, h: WT },
    { x: 664, y: 516, w: 104, h: WT },
    { x: 868, y: 516, w: 68, h: WT },

    // East wall x=928
    { x: 928, y: 16, w: WT, h: 184 },    // door y: 200..300 (Racks -> Barrel)
    { x: 928, y: 300, w: WT, h: 300 },   // door y: 600..700 (Lane -> Tool)
    { x: 928, y: 700, w: WT, h: 184 },

    // Barrel vs Tools divider (y=428, door x: 1132..1236)
    { x: 936, y: 428, w: 196, h: WT },
    { x: 1236, y: 428, w: 188, h: WT },

    // Heavy structural shelving bays / pillars
    { x: 196, y: 140, w: 18, h: 156 },
    { x: 690, y: 124, w: 18, h: 180 },
    { x: 576, y: 684, w: 150, h: 18 },
    { x: 1126, y: 136, w: 18, h: 120 },
    { x: 1168, y: 604, w: 18, h: 136 }
  ];

  const doors: MapDefinition['doors'] = [
    { id: 'w_lob_n', x: 112, y: 590, w: 96, orientation: 'h', openDir: -1, open: false },
    { id: 'w_lob_e', x: 308, y: 688, w: 96, orientation: 'v', openDir: 1, open: false },
    { id: 'w_baya_e1', x: 476, y: 132, w: 100, orientation: 'v', openDir: 1, open: true },
    { id: 'w_baya_e2', x: 476, y: 390, w: 100, orientation: 'v', openDir: 1, open: false },
    { id: 'w_rck_s1', x: 560, y: 524, w: 104, orientation: 'h', openDir: 1, open: true },
    { id: 'w_haz_w', x: 936, y: 200, w: 100, orientation: 'v', openDir: 1, open: false },
    { id: 'w_tls_w', x: 936, y: 600, w: 100, orientation: 'v', openDir: -1, open: true },
    { id: 'w_haz_s', x: 1132, y: 436, w: 104, orientation: 'h', openDir: 1, open: true }
  ];

  const uidRef = { n: 200 };
  const p = (id: string, x: number, y: number, a: number, r: string) => makeProp(uidRef, id, x, y, a, r);

  const staticProps: StaticProp[] = [
    // Security Gate Lobby
    p('traffic_cone', 64, 636, 0, 'lobby'),
    p('toolbox', 252, 842, 0, 'lobby'),
    p('hard_hat', 64, 838, 0.4, 'lobby'),
    p('work_lamp', 256, 626, 0.2, 'lobby'),
    p('cardboard_box', 102, 840, 0.1, 'lobby'),

    // Loading Bay A
    p('shipping_pallet', 84, 92, 0, 'dock_a'),
    p('shipping_pallet', 84, 178, 0, 'dock_a'),
    p('wooden_crate', 84, 300, 0, 'dock_a'),
    p('wooden_crate', 84, 376, 0.12, 'dock_a'),
    p('forklift_dock', 376, 84, Math.PI / 2, 'dock_a'),
    p('traffic_cone', 252, 84, 0, 'dock_a'),
    p('traffic_cone', 252, 344, 0, 'dock_a'),
    p('cardboard_box', 120, 492, 0.2, 'dock_a'),
    p('cardboard_box', 166, 512, -0.1, 'dock_a'),
    p('paint_can', 420, 520, 0, 'dock_a'),
    p('work_lamp', 420, 310, 0.6, 'dock_a'),
    p('oil_barrel', 372, 464, 0, 'dock_a'),
    p('hard_hat', 274, 240, 0.5, 'dock_a'),

    // Timber Aisles
    p('wooden_crate', 562, 84, 0, 'racks'),
    p('wooden_crate', 626, 84, 0, 'racks'),
    p('wooden_crate', 562, 224, 0, 'racks'),
    p('shipping_pallet', 580, 360, 0, 'racks'),
    p('wooden_crate', 814, 84, 0, 'racks'),
    p('wooden_crate', 814, 200, 0.08, 'racks'),
    p('shipping_pallet', 822, 368, 0, 'racks'),
    p('cardboard_box', 620, 290, 0.3, 'racks'),
    p('cardboard_box', 762, 168, -0.2, 'racks'),
    p('traffic_cone', 524, 464, 0, 'racks'),
    p('toolbox', 868, 464, 0, 'racks'),
    p('paint_can', 724, 444, 0, 'racks'),
    p('hard_hat', 864, 152, 0.8, 'racks'),

    // Barrel Storage
    p('oil_barrel', 1002, 74, 0, 'bay_b'),
    p('oil_barrel', 1054, 74, 0, 'bay_b'),
    p('oil_barrel', 1002, 128, 0, 'bay_b'),
    p('oil_barrel', 1358, 76, 0, 'bay_b'),
    p('oil_barrel', 1358, 134, 0, 'bay_b'),
    p('oil_barrel', 1358, 194, 0, 'bay_b'),
    p('shipping_pallet', 1244, 96, 0, 'bay_b'),
    p('work_lamp', 1076, 362, 0.5, 'bay_b'),
    p('paint_can', 1298, 286, 0, 'bay_b'),
    p('paint_can', 1342, 316, 0, 'bay_b'),
    p('traffic_cone', 1002, 364, 0, 'bay_b'),
    p('toolbox', 1358, 370, 0, 'bay_b'),
    p('hard_hat', 1228, 224, 0.2, 'bay_b'),

    // Tool & Paint Shop
    p('forklift_dock', 1336, 540, Math.PI, 'tools'),
    p('toolbox', 1018, 496, 0, 'tools'),
    p('toolbox', 1086, 496, 0, 'tools'),
    p('paint_can', 996, 560, 0, 'tools'),
    p('paint_can', 1038, 560, 0, 'tools'),
    p('wooden_crate', 1346, 804, 0, 'tools'),
    p('wooden_crate', 1272, 816, 0.05, 'tools'),
    p('cardboard_box', 1018, 816, 0.1, 'tools'),
    p('cardboard_box', 1076, 822, -0.2, 'tools'),
    p('work_lamp', 1242, 520, -0.4, 'tools'),
    p('oil_barrel', 1364, 680, 0, 'tools'),
    p('hard_hat', 1126, 680, 0.6, 'tools'),
    p('traffic_cone', 1274, 676, 0, 'tools'),

    // Forklift Lane
    p('forklift_dock', 440, 812, 0, 'lane'),
    p('shipping_pallet', 814, 816, 0, 'lane'),
    p('wooden_crate', 416, 622, 0, 'lane'),
    p('cardboard_box', 620, 742, 0.12, 'lane'),
    p('cardboard_box', 672, 744, -0.15, 'lane'),
    p('traffic_cone', 540, 622, 0, 'lane'),
    p('traffic_cone', 762, 622, 0, 'lane'),
    p('oil_barrel', 862, 622, 0, 'lane'),
    p('work_lamp', 368, 564, 0, 'lane'),
    p('paint_can', 666, 826, 0, 'lane')
  ];

  return {
    name: 'Cargo Warehouse',
    subtitle: '6 Bays • Industrial Grid',
    width: WORLD_W,
    height: WORLD_H,
    blueprintAccent: '#FBBF24',
    rooms,
    walls,
    doors,
    seekerLobby: { x: 16, y: 590, w: 284, h: 294 },
    seekerSpawns: [
      { x: 146, y: 696 },
      { x: 196, y: 742 },
      { x: 118, y: 758 }
    ],
    hiderSpawns: [
      { x: 340, y: 220 }, { x: 260, y: 440 },
      { x: 640, y: 220 }, { x: 760, y: 310 },
      { x: 1120, y: 320 }, { x: 1260, y: 180 },
      { x: 1080, y: 680 }, { x: 1280, y: 640 },
      { x: 460, y: 700 }, { x: 720, y: 720 },
      { x: 860, y: 460 }
    ],
    patrolPoints: [
      { x: 310, y: 220 }, { x: 310, y: 440 }, { x: 620, y: 200 },
      { x: 770, y: 320 }, { x: 1060, y: 240 }, { x: 1260, y: 320 },
      { x: 1080, y: 660 }, { x: 1260, y: 740 }, { x: 460, y: 690 },
      { x: 760, y: 700 }, { x: 640, y: 590 }
    ],
    staticProps
  };
}

/**
 * Build a complete deterministic map with extra mode-specific clutter (e.g., extra tiny props in Tiny Props Only).
 */
export function buildMap(name: MapName, modeTinyOnly = false, seed = 42): MapDefinition {
  const base =
    name === 'Retro Arcade'
      ? buildRetroArcade()
      : name === 'Cargo Warehouse'
      ? buildCargoWarehouse()
      : buildMidnightOffice();

  // In Tiny Props Only mode, scatter extra tiny/small props around rooms so Hiders have endless disguise spots!
  if (modeTinyOnly) {
    const rng = seededRandom(seed + 777);
    const theme = getThemeForMap(name);
    const tinyPool = getPropsForTheme(theme, true);
    let nextUid = 900;

    for (const room of base.rooms) {
      if (room.id === 'lobby') continue;
      for (let k = 0; k < 4; k++) {
        for (let attempt = 0; attempt < 12; attempt++) {
          const px = room.x + 36 + rng() * (room.w - 72);
          const py = room.y + 36 + rng() * (room.h - 72);
          if (base.walls.some((w) => isPointInRect(px, py, { x: w.x - 18, y: w.y - 18, w: w.w + 36, h: w.h + 36 }))) {
            continue;
          }
          if (base.staticProps.some((sp) => Math.hypot(sp.x - px, sp.y - py) < 38)) {
            continue;
          }
          const def = tinyPool[Math.floor(rng() * tinyPool.length)];
          base.staticProps.push({
            uid: nextUid++,
            defId: def.id,
            x: Math.round(px),
            y: Math.round(py),
            angle: Math.round(rng() * 4) * (Math.PI / 2),
            roomId: room.id,
            hitFlash: 0,
            isExtra: true
          });
          break;
        }
      }
    }
  }

  return base;
}

export function getDefaultTinyPropForMap(name: MapName): string {
  if (name === 'Retro Arcade') return 'token_cup';
  if (name === 'Cargo Warehouse') return 'traffic_cone';
  return 'coffee_mug';
}

export function getDefaultSmallPropForMap(name: MapName): string {
  if (name === 'Retro Arcade') return 'arcade_stool';
  if (name === 'Cargo Warehouse') return 'cardboard_box';
  return 'potted_plant';
}
