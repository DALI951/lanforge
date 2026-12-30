import type {
  BoostPadDef,
  JumpRampDef,
  PickupPadDef,
  TrackDefinition,
  TrackId,
  TrackPackOption,
  TrackProp,
  TrackSample,
  TrackTheme,
  Vec2
} from './types';

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
  };
}

function buildClosedSplineSamples(controlPoints: Vec2[], targetStep = 44): { samples: TrackSample[]; totalLength: number } {
  const n = controlPoints.length;
  const dense: Vec2[] = [];
  const subs = 32;
  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    for (let j = 0; j < subs; j++) {
      dense.push(catmullRom(p0, p1, p2, p3, j / subs));
    }
  }

  // Arc-length table
  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cumLen.push(total);
  }

  const count = Math.max(120, Math.round(total / targetStep));
  const spacing = total / count;
  const rawPts: Vec2[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const d = i * spacing;
    while (cursor < dense.length - 1 && cumLen[cursor + 1] < d) cursor++;
    const segLen = Math.max(0.0001, cumLen[cursor + 1] - cumLen[cursor]);
    const frac = (d - cumLen[cursor]) / segLen;
    const a = dense[cursor];
    const b = dense[(cursor + 1) % dense.length];
    rawPts.push({
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac
    });
  }

  const samples: TrackSample[] = [];
  for (let i = 0; i < count; i++) {
    const prev = rawPts[(i - 1 + count) % count];
    const cur = rawPts[i];
    const next = rawPts[(i + 1) % count];
    const prev2 = rawPts[(i - 3 + count) % count];
    const next2 = rawPts[(i + 3) % count];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const a1 = Math.atan2(cur.y - prev2.y, cur.x - prev2.x);
    const a2 = Math.atan2(next2.y - cur.y, next2.x - cur.x);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const curvature = diff / (spacing * 6);

    samples.push({
      x: cur.x,
      y: cur.y,
      tx,
      ty,
      nx,
      ny,
      s: i * spacing,
      curvature
    });
  }

  return { samples, totalLength: total };
}

function sampleAtFrac(samples: TrackSample[], frac: number): TrackSample {
  const n = samples.length;
  const idx = ((Math.round(frac * n) % n) + n) % n;
  return samples[idx];
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function distanceToCenterline(x: number, y: number, samples: TrackSample[]): number {
  let bestSq = Infinity;
  for (let i = 0; i < samples.length; i += 2) {
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestSq) bestSq = d2;
  }
  return Math.sqrt(bestSq);
}

interface RawTrackSpec {
  id: TrackId;
  name: string;
  subtitle: string;
  theme: TrackTheme;
  accent: string;
  accent2: string;
  worldWidth: number;
  worldHeight: number;
  trackWidth: number;
  controlPoints: Vec2[];
  boostFracs: Array<{ f: number; lane: number }>;
  rampFracs: Array<{ f: number; lane: number; angleOffset?: number; label?: string; air?: number }>;
  pickupFracs: number[];
  parLapMs: number;
  seed: number;
  customProps?: (samples: TrackSample[], halfW: number) => TrackProp[];
}

function generateThemeProps(
  spec: RawTrackSpec,
  samples: TrackSample[],
  halfW: number
): TrackProp[] {
  const rng = seededRand(spec.seed);
  const props: TrackProp[] = [];
  const minClear = halfW + 108;

  const isFree = (x: number, y: number, pad = 0): boolean => {
    if (x < 70 || x > spec.worldWidth - 70 || y < 70 || y > spec.worldHeight - 70) return false;
    if (distanceToCenterline(x, y, samples) < minClear + pad) return false;
    for (const p of props) {
      if (Math.hypot(p.x - x, p.y - y) < Math.max(p.w, p.h) * 0.55 + pad + 30) return false;
    }
    return true;
  };

  if (spec.customProps) {
    props.push(...spec.customProps(samples, halfW));
  }

  const attempts = 240;
  for (let i = 0; i < attempts; i++) {
    const x = 110 + rng() * (spec.worldWidth - 220);
    const y = 110 + rng() * (spec.worldHeight - 220);

    if (spec.theme === 'Cyber City') {
      const roll = rng();
      if (roll < 0.62) {
        const w = 110 + rng() * 130;
        const h = 95 + rng() * 125;
        if (!isFree(x, y, Math.max(w, h) * 0.45)) continue;
        const accents = ['#38BDF8', '#F43F5E', '#A78BFA', '#22D3EE', '#FACC15'];
        props.push({
          kind: 'tower',
          x,
          y,
          w,
          h,
          angle: Math.floor(rng() * 4) * (Math.PI / 2),
          color: rng() < 0.5 ? '#0C1426' : '#111A30',
          accent: accents[Math.floor(rng() * accents.length)]
        });
      } else if (roll < 0.8) {
        if (!isFree(x, y, 42)) continue;
        props.push({
          kind: 'solar',
          x,
          y,
          w: 84,
          h: 48,
          angle: rng() * Math.PI,
          color: '#0D213A',
          accent: rng() < 0.5 ? '#38BDF8' : '#22D3EE'
        });
      } else {
        if (!isFree(x, y, 30)) continue;
        props.push({
          kind: 'neon-tree',
          x,
          y,
          w: 44,
          h: 44,
          angle: rng() * Math.PI * 2,
          color: '#102437',
          accent: rng() < 0.5 ? '#2DD4BF' : '#F472B6'
        });
      }
    } else if (spec.theme === 'Tabletop Desk') {
      const roll = rng();
      if (roll < 0.24) {
        if (!isFree(x, y, 76)) continue;
        const colors = ['#FEF08A', '#BAE6FD', '#FBCFE8', '#BBF7D0'];
        props.push({
          kind: 'sticky',
          x,
          y,
          w: 118,
          h: 112,
          angle: (rng() - 0.5) * 0.45,
          color: colors[Math.floor(rng() * colors.length)],
          label: ['APEX!', 'DRIFT', 'NITRO', 'TURN 4'][Math.floor(rng() * 4)]
        });
      } else if (roll < 0.42) {
        if (!isFree(x, y, 65)) continue;
        props.push({
          kind: 'mug',
          x,
          y,
          w: 112,
          h: 112,
          angle: rng() * Math.PI * 2,
          color: rng() < 0.5 ? '#F8FAFC' : '#F59E0B',
          accent: '#3B2314'
        });
      } else if (roll < 0.62) {
        if (!isFree(x, y, 80)) continue;
        props.push({
          kind: 'pencil',
          x,
          y,
          w: 196,
          h: 22,
          angle: rng() * Math.PI,
          color: rng() < 0.5 ? '#F59E0B' : '#38BDF8',
          accent: '#F472B6'
        });
      } else if (roll < 0.78) {
        if (!isFree(x, y, 52)) continue;
        props.push({
          kind: 'keycap',
          x,
          y,
          w: 62,
          h: 62,
          angle: (rng() - 0.5) * 0.2,
          color: '#1E293B',
          accent: '#94A3B8',
          label: ['W', 'A', 'S', 'D', 'ESC', '⌘', 'E', '⇧'][Math.floor(rng() * 8)]
        });
      } else if (roll < 0.9) {
        if (!isFree(x, y, 55)) continue;
        props.push({
          kind: 'eraser',
          x,
          y,
          w: 84,
          h: 42,
          angle: rng() * Math.PI,
          color: '#F43F5E',
          accent: '#E2E8F0'
        });
      } else {
        if (!isFree(x, y, 36)) continue;
        props.push({
          kind: 'clip',
          x,
          y,
          w: 58,
          h: 26,
          angle: rng() * Math.PI,
          color: '#CBD5E1'
        });
      }
    } else {
      const roll = rng();
      if (roll < 0.38) {
        const w = 130 + rng() * 140;
        const h = 100 + rng() * 110;
        if (!isFree(x, y, Math.max(w, h) * 0.45)) continue;
        props.push({
          kind: 'mesa',
          x,
          y,
          w,
          h,
          angle: rng() * Math.PI,
          color: rng() < 0.5 ? '#8C3B24' : '#9F462A',
          accent: '#C4683E'
        });
      } else if (roll < 0.64) {
        if (!isFree(x, y, 34)) continue;
        props.push({
          kind: 'boulder',
          x,
          y,
          w: 58 + rng() * 38,
          h: 48 + rng() * 30,
          angle: rng() * Math.PI,
          color: '#6E3A26',
          accent: '#A96140'
        });
      } else if (roll < 0.86) {
        if (!isFree(x, y, 26)) continue;
        props.push({
          kind: 'cactus',
          x,
          y,
          w: 38,
          h: 38,
          angle: rng() * Math.PI * 2,
          color: '#1E6B45',
          accent: '#34D399'
        });
      } else {
        if (!isFree(x, y, 70)) continue;
        props.push({
          kind: 'oasis',
          x,
          y,
          w: 118,
          h: 92,
          angle: rng() * Math.PI,
          color: '#0EA5E9',
          accent: '#15803D'
        });
      }
    }
  }

  // Add subtle tire barrier stacks along high-curvature apex outsides
  for (let i = 0; i < samples.length; i += 9) {
    const s = samples[i];
    if (Math.abs(s.curvature) > 0.0028) {
      const outDir = s.curvature > 0 ? -1 : 1;
      const tx = s.x + s.nx * outDir * (halfW + 78);
      const ty = s.y + s.ny * outDir * (halfW + 78);
      if (tx > 60 && tx < spec.worldWidth - 60 && ty > 60 && ty < spec.worldHeight - 60) {
        props.push({
          kind: 'tires',
          x: tx,
          y: ty,
          w: 34,
          h: 18,
          angle: Math.atan2(s.ty, s.tx),
          color: i % 18 === 0 ? '#F43F5E' : '#F8FAFC',
          accent: '#1E293B'
        });
      }
    }
  }

  return props;
}

function buildTrack(spec: RawTrackSpec): TrackDefinition {
  const { samples, totalLength } = buildClosedSplineSamples(spec.controlPoints, 44);
  const halfWidth = spec.trackWidth / 2;
  const shoulderWidth = 34;
  const barrierWidth = 60;

  const checkpointCount = 8;
  const checkpointIndices: number[] = [];
  for (let i = 0; i < checkpointCount; i++) {
    checkpointIndices.push(Math.floor((i * samples.length) / checkpointCount));
  }

  const boostPads: BoostPadDef[] = spec.boostFracs.map((bp, i) => {
    const s = sampleAtFrac(samples, bp.f);
    return {
      id: `${spec.id}-b-${i}`,
      x: s.x + s.nx * bp.lane * (halfWidth * 0.52),
      y: s.y + s.ny * bp.lane * (halfWidth * 0.52),
      angle: Math.atan2(s.ty, s.tx),
      length: 112,
      width: 58
    };
  });

  const ramps: JumpRampDef[] = spec.rampFracs.map((rp, i) => {
    const s = sampleAtFrac(samples, rp.f);
    return {
      id: `${spec.id}-r-${i}`,
      x: s.x + s.nx * rp.lane * (halfWidth * 0.45),
      y: s.y + s.ny * rp.lane * (halfWidth * 0.45),
      angle: Math.atan2(s.ty, s.tx) + (rp.angleOffset ?? 0),
      length: 84,
      width: 72,
      airDuration: rp.air ?? 0.66,
      launchBoost: 155,
      label: rp.label
    };
  });

  const pickupPads: PickupPadDef[] = [];
  spec.pickupFracs.forEach((pf, gi) => {
    const s = sampleAtFrac(samples, pf);
    [-0.52, 0, 0.52].forEach((lane, li) => {
      pickupPads.push({
        id: `${spec.id}-p-${gi}-${li}`,
        x: s.x + s.nx * lane * halfWidth,
        y: s.y + s.ny * lane * halfWidth,
        radius: 20
      });
    });
  });

  const props = generateThemeProps(spec, samples, halfWidth);

  return {
    id: spec.id,
    name: spec.name,
    subtitle: spec.subtitle,
    theme: spec.theme,
    accent: spec.accent,
    accent2: spec.accent2,
    worldWidth: spec.worldWidth,
    worldHeight: spec.worldHeight,
    trackWidth: spec.trackWidth,
    halfWidth,
    shoulderWidth,
    barrierWidth,
    totalLength,
    samples,
    checkpointIndices,
    boostPads,
    ramps,
    pickupPads,
    props,
    parLapMs: spec.parLapMs
  };
}

// 6 handcrafted non-self-intersecting circuits across 3 distinct themes
const RAW_TRACKS: RawTrackSpec[] = [
  {
    id: 'neon-bay',
    name: 'Neon Bay Ring',
    subtitle: 'Midnight Cyber Loop',
    theme: 'Cyber City',
    accent: '#F43F5E',
    accent2: '#38BDF8',
    worldWidth: 3400,
    worldHeight: 2400,
    trackWidth: 214,
    controlPoints: [
      { x: 1180, y: 1920 },
      { x: 2060, y: 1920 },
      { x: 2800, y: 1840 },
      { x: 3000, y: 1380 },
      { x: 2660, y: 980 },
      { x: 2940, y: 580 },
      { x: 2420, y: 360 },
      { x: 1620, y: 460 },
      { x: 1220, y: 880 },
      { x: 760, y: 420 },
      { x: 360, y: 760 },
      { x: 460, y: 1460 },
      { x: 640, y: 1860 }
    ],
    boostFracs: [
      { f: 0.08, lane: -0.35 },
      { f: 0.34, lane: 0.3 },
      { f: 0.54, lane: -0.2 },
      { f: 0.85, lane: 0.1 }
    ],
    rampFracs: [
      { f: 0.24, lane: -0.5, label: 'AIR CUT', air: 0.62 },
      { f: 0.68, lane: 0.45, label: 'JUMP', air: 0.68 }
    ],
    pickupFracs: [0.16, 0.45, 0.74],
    parLapMs: 13800,
    seed: 401
  },
  {
    id: 'kyoto-switch',
    name: 'Kyoto Switchback',
    subtitle: 'Hairpin Drift Canyon',
    theme: 'Cyber City',
    accent: '#22D3EE',
    accent2: '#A78BFA',
    worldWidth: 3400,
    worldHeight: 2400,
    trackWidth: 204,
    controlPoints: [
      { x: 1080, y: 2000 },
      { x: 2140, y: 2000 },
      { x: 2920, y: 1880 },
      { x: 2960, y: 1320 },
      { x: 2220, y: 1360 },
      { x: 2200, y: 920 },
      { x: 2960, y: 820 },
      { x: 2880, y: 360 },
      { x: 1760, y: 380 },
      { x: 1400, y: 900 },
      { x: 960, y: 420 },
      { x: 380, y: 580 },
      { x: 540, y: 1220 },
      { x: 380, y: 1800 }
    ],
    boostFracs: [
      { f: 0.06, lane: 0 },
      { f: 0.48, lane: -0.3 },
      { f: 0.78, lane: 0.35 }
    ],
    rampFracs: [
      { f: 0.28, lane: -0.5, label: 'APEX HOP', air: 0.58 },
      { f: 0.62, lane: 0.0, label: 'BOOST AIR', air: 0.68 }
    ],
    pickupFracs: [0.19, 0.52, 0.86],
    parLapMs: 17400,
    seed: 402
  },
  {
    id: 'studio-desk',
    name: 'Studio Desk GP',
    subtitle: 'Oak Tabletop Circuit',
    theme: 'Tabletop Desk',
    accent: '#F59E0B',
    accent2: '#38BDF8',
    worldWidth: 3400,
    worldHeight: 2400,
    trackWidth: 218,
    controlPoints: [
      { x: 1020, y: 1940 },
      { x: 2220, y: 1940 },
      { x: 2920, y: 1720 },
      { x: 2940, y: 1120 },
      { x: 2460, y: 780 },
      { x: 2860, y: 420 },
      { x: 1960, y: 360 },
      { x: 1360, y: 660 },
      { x: 800, y: 420 },
      { x: 380, y: 800 },
      { x: 640, y: 1340 },
      { x: 420, y: 1820 }
    ],
    boostFracs: [
      { f: 0.09, lane: 0.28 },
      { f: 0.39, lane: -0.25 },
      { f: 0.67, lane: 0 },
      { f: 0.91, lane: -0.2 }
    ],
    rampFracs: [
      { f: 0.22, lane: -0.5, label: 'RULER HOP', air: 0.64 },
      { f: 0.77, lane: 0.45, label: 'DESK JUMP', air: 0.65 }
    ],
    pickupFracs: [0.15, 0.48, 0.8],
    parLapMs: 14400,
    seed: 403,
    customProps: () => [
      {
        kind: 'ruler',
        x: 1680,
        y: 1220,
        w: 580,
        h: 74,
        angle: -0.14,
        color: '#EAB308',
        accent: '#713F12',
        label: 'CM 1  2  3  4  5  6  7  8  9  10'
      }
    ]
  },
  {
    id: 'blueprint-oval',
    name: 'Drafting Chicane',
    subtitle: 'High-Speed Tri-Loop',
    theme: 'Tabletop Desk',
    accent: '#FB923C',
    accent2: '#34D399',
    worldWidth: 3400,
    worldHeight: 2400,
    trackWidth: 222,
    controlPoints: [
      { x: 1120, y: 1920 },
      { x: 2280, y: 1920 },
      { x: 2940, y: 1580 },
      { x: 2880, y: 900 },
      { x: 2300, y: 420 },
      { x: 1700, y: 820 },
      { x: 1080, y: 420 },
      { x: 460, y: 780 },
      { x: 460, y: 1560 }
    ],
    boostFracs: [
      { f: 0.05, lane: 0 },
      { f: 0.25, lane: -0.35 },
      { f: 0.56, lane: 0.3 },
      { f: 0.84, lane: -0.1 }
    ],
    rampFracs: [
      { f: 0.44, lane: -0.45, label: 'PROTRACTOR', air: 0.66 },
      { f: 0.72, lane: 0.45, label: 'SKIP', air: 0.62 }
    ],
    pickupFracs: [0.18, 0.51, 0.79],
    parLapMs: 12400,
    seed: 404
  },
  {
    id: 'mesa-hairpins',
    name: 'Red Mesa Hairpins',
    subtitle: 'Terracotta Canyon Run',
    theme: 'Desert Canyon',
    accent: '#F97316',
    accent2: '#FACC15',
    worldWidth: 3400,
    worldHeight: 2400,
    trackWidth: 214,
    controlPoints: [
      { x: 1100, y: 1940 },
      { x: 2180, y: 1940 },
      { x: 2920, y: 1740 },
      { x: 2880, y: 1200 },
      { x: 2160, y: 1220 },
      { x: 2020, y: 800 },
      { x: 2820, y: 660 },
      { x: 2560, y: 360 },
      { x: 1540, y: 420 },
      { x: 1120, y: 880 },
      { x: 560, y: 560 },
      { x: 380, y: 1140 },
      { x: 520, y: 1780 }
    ],
    boostFracs: [
      { f: 0.08, lane: -0.25 },
      { f: 0.46, lane: 0.3 },
      { f: 0.68, lane: -0.3 },
      { f: 0.9, lane: 0.15 }
    ],
    rampFracs: [
      { f: 0.25, lane: -0.5, label: 'MESA GAP', air: 0.7 },
      { f: 0.79, lane: 0.45, label: 'KICKER', air: 0.65 }
    ],
    pickupFracs: [0.16, 0.41, 0.74],
    parLapMs: 15800,
    seed: 405
  },
  {
    id: 'mirage-dune',
    name: 'Mirage Salt Flats',
    subtitle: 'Full-Throttle Desert Sweep',
    theme: 'Desert Canyon',
    accent: '#FACC15',
    accent2: '#F43F5E',
    worldWidth: 3400,
    worldHeight: 2400,
    trackWidth: 226,
    controlPoints: [
      { x: 1180, y: 1960 },
      { x: 2340, y: 1960 },
      { x: 2980, y: 1660 },
      { x: 2960, y: 940 },
      { x: 2460, y: 420 },
      { x: 1580, y: 440 },
      { x: 1180, y: 980 },
      { x: 660, y: 580 },
      { x: 360, y: 1180 },
      { x: 540, y: 1840 }
    ],
    boostFracs: [
      { f: 0.06, lane: -0.35 },
      { f: 0.12, lane: 0.35 },
      { f: 0.38, lane: 0 },
      { f: 0.64, lane: -0.25 },
      { f: 0.87, lane: 0.25 }
    ],
    rampFracs: [
      { f: 0.29, lane: 0.48, label: 'DUNE FLY', air: 0.72 },
      { f: 0.76, lane: -0.45, label: 'BIG AIR', air: 0.74 }
    ],
    pickupFracs: [0.17, 0.47, 0.72],
    parLapMs: 13100,
    seed: 406
  }
];

const TRACK_CACHE = new Map<TrackId, TrackDefinition>();

export const ALL_TRACK_IDS: TrackId[] = RAW_TRACKS.map((t) => t.id);

export function getTrackById(id: TrackId): TrackDefinition {
  const existing = TRACK_CACHE.get(id);
  if (existing) return existing;
  const spec = RAW_TRACKS.find((t) => t.id === id) ?? RAW_TRACKS[0];
  const built = buildTrack(spec);
  TRACK_CACHE.set(spec.id, built);
  return built;
}

export function listTrackMeta(): Array<{ id: TrackId; name: string; theme: TrackTheme; accent: string; accent2: string }> {
  return RAW_TRACKS.map((t) => ({
    id: t.id,
    name: t.name,
    theme: t.theme,
    accent: t.accent,
    accent2: t.accent2
  }));
}

export function buildCupTrackList(pack: TrackPackOption): TrackId[] {
  if (pack === 'Cyber City') {
    return ['neon-bay', 'kyoto-switch', 'studio-desk', 'mirage-dune'];
  }
  if (pack === 'Tabletop Desk') {
    return ['studio-desk', 'blueprint-oval', 'neon-bay', 'mesa-hairpins'];
  }
  if (pack === 'Desert Canyon') {
    return ['mesa-hairpins', 'mirage-dune', 'kyoto-switch', 'blueprint-oval'];
  }
  return ['neon-bay', 'studio-desk', 'mesa-hairpins', 'kyoto-switch'];
}

export interface ClosestTrackResult {
  segIdx: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  signedOffset: number; // +right, -left
  dist: number;
  s: number;
  segFraction: number;
  curvature: number;
}

export function findClosestOnTrack(
  track: TrackDefinition,
  x: number,
  y: number,
  hintIdx?: number
): ClosestTrackResult {
  const samples = track.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIdx !== undefined && hintIdx >= 0 && hintIdx < n) {
    const window = 18;
    for (let d = -window; d <= window; d++) {
      const idx = (hintIdx + d + n) % n;
      const sx = x - samples[idx].x;
      const sy = y - samples[idx].y;
      const d2 = sx * sx + sy * sy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
    // Fallback full scan if car jumped far away
    if (bestDistSq > 460 * 460) {
      bestDistSq = Infinity;
      for (let i = 0; i < n; i++) {
        const sx = x - samples[i].x;
        const sy = y - samples[i].y;
        const d2 = sx * sx + sy * sy;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const sx = x - samples[i].x;
      const sy = y - samples[i].y;
      const d2 = sx * sx + sy * sy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  // Refine projection onto best segment [bestIdx-1..bestIdx] or [bestIdx..bestIdx+1]
  const cur = samples[bestIdx];
  const next = samples[(bestIdx + 1) % n];
  const segX = next.x - cur.x;
  const segY = next.y - cur.y;
  const segLenSq = segX * segX + segY * segY || 1;
  let t = ((x - cur.x) * segX + (y - cur.y) * segY) / segLenSq;
  let refIdx = bestIdx;

  if (t < 0) {
    const prevIdx = (bestIdx - 1 + n) % n;
    const prev = samples[prevIdx];
    const px = cur.x - prev.x;
    const py = cur.y - prev.y;
    const pLenSq = px * px + py * py || 1;
    t = Math.max(0, Math.min(1, ((x - prev.x) * px + (y - prev.y) * py) / pLenSq));
    refIdx = prevIdx;
  } else {
    t = Math.min(1, t);
  }

  const a = samples[refIdx];
  const b = samples[(refIdx + 1) % n];
  const cx = a.x + (b.x - a.x) * t;
  const cy = a.y + (b.y - a.y) * t;
  const tx = a.tx + (b.tx - a.tx) * t;
  const ty = a.ty + (b.ty - a.ty) * t;
  const tLen = Math.hypot(tx, ty) || 1;
  const utx = tx / tLen;
  const uty = ty / tLen;
  const nx = -uty;
  const ny = utx;
  const dx = x - cx;
  const dy = y - cy;
  const signedOffset = dx * nx + dy * ny;

  return {
    segIdx: refIdx,
    x: cx,
    y: cy,
    tx: utx,
    ty: uty,
    nx,
    ny,
    signedOffset,
    dist: Math.abs(signedOffset),
    s: a.s + t * Math.hypot(b.x - a.x, b.y - a.y),
    segFraction: (refIdx + t) / n,
    curvature: a.curvature
  };
}
