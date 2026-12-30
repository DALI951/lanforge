import { CELL_SIZE, type MazeData, type Vec2, type WallSegment } from './types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Auto-scale grid dimensions cleanly from 9x7 (1-3P) up to 15x11 (9-10P). */
export function chooseMazeDimensions(playerCount: number): { cols: number; rows: number } {
  if (playerCount <= 3) return { cols: 9, rows: 7 };
  if (playerCount <= 6) return { cols: 11, rows: 9 };
  if (playerCount <= 8) return { cols: 13, rows: 9 };
  return { cols: 15, rows: 11 };
}

/** Build merged horizontal and vertical wall segments from cell-edge arrays. */
export function buildSegmentsFromWalls(
  cols: number,
  rows: number,
  cellSize: number,
  hWalls: number[],
  vWalls: number[]
): WallSegment[] {
  const segments: WallSegment[] = [];

  // Merge collinear horizontal runs for fast raycasting and clean glowing corners
  for (let r = 0; r <= rows; r++) {
    const isBorder = r === 0 || r === rows;
    let runStart = -1;
    for (let c = 0; c <= cols; c++) {
      const solid = c < cols && hWalls[r * cols + c] === 1;
      if (solid && runStart === -1) {
        runStart = c;
      } else if (!solid && runStart !== -1) {
        segments.push({
          x1: runStart * cellSize,
          y1: r * cellSize,
          x2: c * cellSize,
          y2: r * cellSize,
          isBorder
        });
        runStart = -1;
      }
    }
  }

  // Merge collinear vertical runs
  for (let c = 0; c <= cols; c++) {
    const isBorder = c === 0 || c === cols;
    let runStart = -1;
    for (let r = 0; r <= rows; r++) {
      const solid = r < rows && vWalls[r * (cols + 1) + c] === 1;
      if (solid && runStart === -1) {
        runStart = r;
      } else if (!solid && runStart !== -1) {
        segments.push({
          x1: c * cellSize,
          y1: runStart * cellSize,
          x2: c * cellSize,
          y2: r * cellSize,
          isBorder
        });
        runStart = -1;
      }
    }
  }

  return segments;
}

/** Verify full cell connectivity via BFS from cell (0,0). */
function isFullyConnected(cols: number, rows: number, hWalls: number[], vWalls: number[]): boolean {
  const visited = new Uint8Array(cols * rows);
  const q: number[] = [0];
  visited[0] = 1;
  let count = 0;

  while (q.length > 0) {
    const idx = q.shift()!;
    count++;
    const c = idx % cols;
    const r = (idx - c) / cols;

    // Up
    if (r > 0 && hWalls[r * cols + c] === 0 && !visited[(r - 1) * cols + c]) {
      visited[(r - 1) * cols + c] = 1;
      q.push((r - 1) * cols + c);
    }
    // Down
    if (r < rows - 1 && hWalls[(r + 1) * cols + c] === 0 && !visited[(r + 1) * cols + c]) {
      visited[(r + 1) * cols + c] = 1;
      q.push((r + 1) * cols + c);
    }
    // Left
    if (c > 0 && vWalls[r * (cols + 1) + c] === 0 && !visited[r * cols + (c - 1)]) {
      visited[r * cols + (c - 1)] = 1;
      q.push(r * cols + (c - 1));
    }
    // Right
    if (c < cols - 1 && vWalls[r * (cols + 1) + (c + 1)] === 0 && !visited[r * cols + (c + 1)]) {
      visited[r * cols + (c + 1)] = 1;
      q.push(r * cols + (c + 1));
    }
  }

  return count === cols * rows;
}

/** Pick well-spaced spawn cell centers maximizing pairwise distance. */
export function selectSpawnPoints(
  cols: number,
  rows: number,
  cellSize: number,
  count: number,
  rng: () => number,
  teamMode: boolean
): Vec2[] {
  const allCells: Vec2[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      allCells.push({
        x: (c + 0.5) * cellSize,
        y: (r + 0.5) * cellSize
      });
    }
  }

  if (teamMode) {
    // Left half pool for Team A, right half pool for Team B (shuffled indices)
    const left = allCells.filter((p) => p.x < (cols * cellSize) * 0.36);
    const right = allCells.filter((p) => p.x > (cols * cellSize) * 0.64);
    const pickSpread = (pool: Vec2[], needed: number): Vec2[] => {
      const chosen: Vec2[] = [];
      const avail = [...pool];
      for (let i = 0; i < needed && avail.length > 0; i++) {
        if (chosen.length === 0) {
          const idx = Math.floor(rng() * avail.length);
          chosen.push(avail.splice(idx, 1)[0]);
        } else {
          let bestIdx = 0;
          let bestDist = -1;
          for (let j = 0; j < avail.length; j++) {
            let minD = Infinity;
            for (const ch of chosen) {
              const d = Math.hypot(avail[j].x - ch.x, avail[j].y - ch.y);
              if (d < minD) minD = d;
            }
            if (minD > bestDist) {
              bestDist = minD;
              bestIdx = j;
            }
          }
          chosen.push(avail.splice(bestIdx, 1)[0]);
        }
      }
      return chosen;
    };
    const half = Math.ceil(count / 2);
    const aSpawns = pickSpread(left.length ? left : allCells, half);
    const bSpawns = pickSpread(right.length ? right : allCells, half);
    const interleaved: Vec2[] = [];
    for (let i = 0; i < half; i++) {
      if (aSpawns[i]) interleaved.push(aSpawns[i]);
      if (bSpawns[i]) interleaved.push(bSpawns[i]);
    }
    return interleaved.slice(0, count);
  }

  // Farthest-point sampling from a random perimeter-biased starting cell
  const chosen: Vec2[] = [];
  const edgeCells = allCells.filter((p) => {
    const c = Math.floor(p.x / cellSize);
    const r = Math.floor(p.y / cellSize);
    return c === 0 || c === cols - 1 || r === 0 || r === rows - 1;
  });
  const first = edgeCells[Math.floor(rng() * edgeCells.length)] ?? allCells[0];
  chosen.push(first);

  while (chosen.length < count && chosen.length < allCells.length) {
    let bestScore = -1;
    let bestCell = allCells[0];
    for (const cand of allCells) {
      let minDist = Infinity;
      for (const ch of chosen) {
        const d = Math.hypot(cand.x - ch.x, cand.y - ch.y);
        if (d < minDist) minDist = d;
      }
      // Small deterministic jitter so equal distances vary per round
      const jitter = rng() * 12;
      if (minDist + jitter > bestScore) {
        bestScore = minDist + jitter;
        bestCell = cand;
      }
    }
    chosen.push(bestCell);
  }

  return chosen;
}

/** Generate a clean, fully-connected tactical steel maze with ricochet lanes. */
export function generateMaze(
  mazeId: number,
  playerCount: number,
  teamMode = false,
  seedOffset = 0
): MazeData {
  const { cols, rows } = chooseMazeDimensions(playerCount);
  const rng = mulberry32((mazeId * 2654435761 + seedOffset * 1597334677 + playerCount * 97) >>> 0);

  const hWalls = new Array<number>((rows + 1) * cols).fill(1);
  const vWalls = new Array<number>(rows * (cols + 1)).fill(1);

  // 1) Recursive backtracker spanning tree guarantees 100% connectivity
  const visited = new Uint8Array(cols * rows);
  const stack: number[] = [];
  const startCell = Math.floor(rng() * (cols * rows));
  visited[startCell] = 1;
  stack.push(startCell);

  while (stack.length > 0) {
    const curr = stack[stack.length - 1];
    const c = curr % cols;
    const r = (curr - c) / cols;

    const neighbors: { idx: number; dir: 'N' | 'S' | 'W' | 'E' }[] = [];
    if (r > 0 && !visited[(r - 1) * cols + c]) neighbors.push({ idx: (r - 1) * cols + c, dir: 'N' });
    if (r < rows - 1 && !visited[(r + 1) * cols + c]) neighbors.push({ idx: (r + 1) * cols + c, dir: 'S' });
    if (c > 0 && !visited[r * cols + (c - 1)]) neighbors.push({ idx: r * cols + (c - 1), dir: 'W' });
    if (c < cols - 1 && !visited[r * cols + (c + 1)]) neighbors.push({ idx: r * cols + (c + 1), dir: 'E' });

    if (neighbors.length === 0) {
      stack.pop();
      continue;
    }

    const pick = neighbors[Math.floor(rng() * neighbors.length)];
    if (pick.dir === 'N') hWalls[r * cols + c] = 0;
    else if (pick.dir === 'S') hWalls[(r + 1) * cols + c] = 0;
    else if (pick.dir === 'W') vWalls[r * (cols + 1) + c] = 0;
    else vWalls[r * (cols + 1) + (c + 1)] = 0;

    visited[pick.idx] = 1;
    stack.push(pick.idx);
  }

  // 2) Braid the maze: open ~42% of remaining interior walls to create crisp ricochet loops & sightlines
  const internalCandidates: { kind: 'h' | 'v'; idx: number }[] = [];
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (hWalls[r * cols + c] === 1) internalCandidates.push({ kind: 'h', idx: r * cols + c });
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      if (vWalls[r * (cols + 1) + c] === 1) internalCandidates.push({ kind: 'v', idx: r * (cols + 1) + c });
    }
  }

  // Fisher-Yates shuffle
  for (let i = internalCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [internalCandidates[i], internalCandidates[j]] = [internalCandidates[j], internalCandidates[i]];
  }

  const removeCount = Math.floor(internalCandidates.length * 0.44);
  for (let i = 0; i < removeCount; i++) {
    const cand = internalCandidates[i];
    if (cand.kind === 'h') hWalls[cand.idx] = 0;
    else vWalls[cand.idx] = 0;
  }

  // 3) Avoid orphan single-wall pillars by ensuring the center area always has breathing room
  const midC = Math.floor(cols / 2);
  const midR = Math.floor(rows / 2);
  if (hWalls[midR * cols + midC] === 1 && vWalls[midR * (cols + 1) + midC] === 1) {
    hWalls[midR * cols + midC] = 0;
  }

  // Double-check connectivity guarantee (always true after spanning tree + removals)
  if (!isFullyConnected(cols, rows, hWalls, vWalls)) {
    for (let r = 1; r < rows; r++) hWalls[r * cols + midC] = 0;
    for (let c = 1; c < cols; c++) vWalls[midR * (cols + 1) + c] = 0;
  }

  const segments = buildSegmentsFromWalls(cols, rows, CELL_SIZE, hWalls, vWalls);
  const spawns = selectSpawnPoints(cols, rows, CELL_SIZE, Math.max(10, playerCount), rng, teamMode);

  return {
    mazeId,
    cols,
    rows,
    cellSize: CELL_SIZE,
    width: cols * CELL_SIZE,
    height: rows * CELL_SIZE,
    hWalls,
    vWalls,
    segments,
    spawns
  };
}

/** Reconstruct MazeData identically on LAN clients from a compact WireMazePacket. */
export function hydrateMaze(
  mazeId: number,
  cols: number,
  rows: number,
  cellSize: number,
  hWalls: number[],
  vWalls: number[]
): MazeData {
  return {
    mazeId,
    cols,
    rows,
    cellSize,
    width: cols * cellSize,
    height: rows * cellSize,
    hWalls,
    vWalls,
    segments: buildSegmentsFromWalls(cols, rows, cellSize, hWalls, vWalls),
    spawns: []
  };
}

/** Check if two adjacent cells can be walked between without crossing a wall. */
export function canStepCell(
  maze: MazeData,
  c1: number,
  r1: number,
  c2: number,
  r2: number
): boolean {
  if (c2 < 0 || r2 < 0 || c2 >= maze.cols || r2 >= maze.rows) return false;
  if (c2 === c1 && r2 === r1 - 1) return maze.hWalls[r1 * maze.cols + c1] === 0;
  if (c2 === c1 && r2 === r1 + 1) return maze.hWalls[(r1 + 1) * maze.cols + c1] === 0;
  if (r2 === r1 && c2 === c1 - 1) return maze.vWalls[r1 * (maze.cols + 1) + c1] === 0;
  if (r2 === r1 && c2 === c1 + 1) return maze.vWalls[r1 * (maze.cols + 1) + (c1 + 1)] === 0;
  return false;
}

/** BFS shortest path next-waypoint center from start world pos to goal world pos. */
export function bfsNextWaypoint(
  maze: MazeData,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): Vec2 | null {
  const sc = Math.max(0, Math.min(maze.cols - 1, Math.floor(fromX / maze.cellSize)));
  const sr = Math.max(0, Math.min(maze.rows - 1, Math.floor(fromY / maze.cellSize)));
  const tc = Math.max(0, Math.min(maze.cols - 1, Math.floor(toX / maze.cellSize)));
  const tr = Math.max(0, Math.min(maze.rows - 1, Math.floor(toY / maze.cellSize)));

  if (sc === tc && sr === tr) {
    return { x: toX, y: toY };
  }

  const total = maze.cols * maze.rows;
  const parent = new Int32Array(total).fill(-1);
  const visited = new Uint8Array(total);
  const startIdx = sr * maze.cols + sc;
  const goalIdx = tr * maze.cols + tc;
  const queue: number[] = [startIdx];
  visited[startIdx] = 1;

  let found = false;
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    if (curr === goalIdx) {
      found = true;
      break;
    }
    const c = curr % maze.cols;
    const r = (curr - c) / maze.cols;

    const dirs: [number, number][] = [
      [c, r - 1],
      [c, r + 1],
      [c - 1, r],
      [c + 1, r]
    ];
    for (const [nc, nr] of dirs) {
      if (!canStepCell(maze, c, r, nc, nr)) continue;
      const nIdx = nr * maze.cols + nc;
      if (!visited[nIdx]) {
        visited[nIdx] = 1;
        parent[nIdx] = curr;
        queue.push(nIdx);
      }
    }
  }

  if (!found) return null;

  let step = goalIdx;
  while (parent[step] !== -1 && parent[step] !== startIdx) {
    step = parent[step];
  }

  const nc = step % maze.cols;
  const nr = (step - nc) / maze.cols;
  return {
    x: (nc + 0.5) * maze.cellSize,
    y: (nr + 0.5) * maze.cellSize
  };
}
