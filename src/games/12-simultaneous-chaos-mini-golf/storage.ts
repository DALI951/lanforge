import type { CourseBestRecord, GhostSample, HoleBestRecord, MedalTier } from './types';

const STORAGE_KEY = 'lanforge:12-mini-golf:records:v1';

interface RecordsStore {
  holes: Record<string, HoleBestRecord>;
  courses: Record<string, CourseBestRecord>;
}

function loadStore(): RecordsStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { holes: {}, courses: {} };
    const parsed = JSON.parse(raw) as Partial<RecordsStore>;
    return {
      holes: parsed.holes && typeof parsed.holes === 'object' ? parsed.holes : {},
      courses: parsed.courses && typeof parsed.courses === 'object' ? parsed.courses : {}
    };
  } catch {
    return { holes: {}, courses: {} };
  }
}

function saveStore(store: RecordsStore): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota/storage errors safely
  }
}

export function computeHoleMedal(strokes: number, par: number): MedalTier {
  if (strokes <= par - 1) return 'gold';
  if (strokes === par) return 'silver';
  if (strokes <= par + 1) return 'bronze';
  return 'none';
}

export function computeCourseMedal(totalStrokes: number, totalPar: number): MedalTier {
  if (totalStrokes <= totalPar - 2) return 'gold';
  if (totalStrokes <= totalPar + 1) return 'silver';
  if (totalStrokes <= totalPar + 6) return 'bronze';
  return 'none';
}

const MEDAL_RANK: Record<MedalTier, number> = { none: 0, bronze: 1, silver: 2, gold: 3 };

export function getHoleBest(holeId: string): HoleBestRecord | null {
  const store = loadStore();
  return store.holes[holeId] ?? null;
}

export function saveHoleBest(
  holeId: string,
  strokes: number,
  par: number,
  timeMs: number,
  ghost: GhostSample[]
): { record: HoleBestRecord; isNewBest: boolean } {
  const store = loadStore();
  const prev = store.holes[holeId];
  const medal = computeHoleMedal(strokes, par);

  // Downsample ghost to max 220 samples to keep localStorage tiny
  const trimmedGhost: GhostSample[] = [];
  if (ghost.length > 0) {
    const step = Math.max(1, Math.ceil(ghost.length / 220));
    for (let i = 0; i < ghost.length; i += step) {
      const s = ghost[i];
      trimmedGhost.push({ t: Math.round(s.t), x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10, z: Math.round(s.z * 10) / 10 });
    }
    const last = ghost[ghost.length - 1];
    trimmedGhost.push({ t: Math.round(last.t), x: Math.round(last.x * 10) / 10, y: Math.round(last.y * 10) / 10, z: Math.round(last.z * 10) / 10 });
  }

  const isNewBest =
    !prev ||
    strokes < prev.bestStrokes ||
    (strokes === prev.bestStrokes && timeMs < prev.bestTimeMs);

  const next: HoleBestRecord = prev
    ? {
        bestStrokes: Math.min(prev.bestStrokes, strokes),
        bestTimeMs: isNewBest ? timeMs : prev.bestTimeMs,
        medal: MEDAL_RANK[medal] >= MEDAL_RANK[prev.medal] ? medal : prev.medal,
        ghost: isNewBest ? trimmedGhost : prev.ghost
      }
    : {
        bestStrokes: strokes,
        bestTimeMs: timeMs,
        medal,
        ghost: trimmedGhost
      };

  store.holes[holeId] = next;
  saveStore(store);
  return { record: next, isNewBest };
}

export function getCourseBest(key: string): CourseBestRecord | null {
  const store = loadStore();
  return store.courses[key] ?? null;
}

export function saveCourseBest(
  key: string,
  totalStrokes: number,
  totalPar: number,
  totalTimeMs: number
): { record: CourseBestRecord; isNewBest: boolean } {
  const store = loadStore();
  const prev = store.courses[key];
  const medal = computeCourseMedal(totalStrokes, totalPar);

  const isNewBest =
    !prev ||
    totalStrokes < prev.totalBestStrokes ||
    (totalStrokes === prev.totalBestStrokes && totalTimeMs < prev.totalBestTimeMs);

  const next: CourseBestRecord = prev
    ? {
        totalBestStrokes: Math.min(prev.totalBestStrokes, totalStrokes),
        totalBestTimeMs: Math.min(prev.totalBestTimeMs, totalTimeMs),
        medal: MEDAL_RANK[medal] >= MEDAL_RANK[prev.medal] ? medal : prev.medal
      }
    : {
        totalBestStrokes: totalStrokes,
        totalBestTimeMs: totalTimeMs,
        medal
      };

  store.courses[key] = next;
  saveStore(store);
  return { record: next, isNewBest };
}
