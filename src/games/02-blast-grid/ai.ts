import {
  dirVector,
  getTile,
  ghostTargetTile,
  inBounds,
  isSolidTile,
  normalizeRailDist,
  railDistToWorld,
  railInputDelta,
  tileIndex
} from './grid';
import {
  CHAIN_DELAY_SEC,
  TILE_CRATE,
  TILE_IRON,
  TILE_WALL,
  type BombEntity,
  type Direction,
  type FallingBlock,
  type FlameTile,
  type PlayerEntity,
  type PlayerInputState,
  type PowerUpEntity
} from './types';

interface AiMemory {
  nextThinkAt: number;
  targetDx: -1 | 0 | 1;
  targetDy: -1 | 0 | 1;
  wantDrop: boolean;
  wantAction: boolean;
  goalTx: number;
  goalTy: number;
  skill: number; // 0.65..1.0
  ghostTargetBias: number;
}

const DIRS: { dx: -1 | 0 | 1; dy: -1 | 0 | 1; dir: Direction }[] = [
  { dx: 0, dy: -1, dir: 0 },
  { dx: 1, dy: 0, dir: 1 },
  { dx: 0, dy: 1, dir: 2 },
  { dx: -1, dy: 0, dir: 3 }
];

export class BlastAIController {
  private memories = new Map<string, AiMemory>();

  reset(): void {
    this.memories.clear();
  }

  private getMem(id: string): AiMemory {
    let m = this.memories.get(id);
    if (!m) {
      let hash = 0;
      for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
      const skill = 0.68 + ((Math.abs(hash) % 33) / 100);
      m = {
        nextThinkAt: 0,
        targetDx: 0,
        targetDy: 0,
        wantDrop: false,
        wantAction: false,
        goalTx: -1,
        goalTy: -1,
        skill,
        ghostTargetBias: Math.abs(hash) % 7
      };
      this.memories.set(id, m);
    }
    return m;
  }

  computeInput(
    bot: PlayerEntity,
    now: number,
    width: number,
    height: number,
    tiles: Uint8Array,
    players: PlayerEntity[],
    bombs: BombEntity[],
    flames: FlameTile[],
    powerups: PowerUpEntity[],
    falling: FallingBlock[],
    revengeEnabled: boolean
  ): PlayerInputState {
    const mem = this.getMem(bot.id);

    // Ghost revenge rail cart AI
    if (!bot.alive) {
      if (!bot.ghost || !revengeEnabled) {
        return { dx: 0, dy: 0, drop: false, action: false, lastSeq: 0, lastAxis: 'x' };
      }
      return this.computeGhostInput(bot, mem, now, width, height, tiles, players);
    }

    // Re-evaluate tactical plan ~12Hz for smooth yet human-like motion
    if (now >= mem.nextThinkAt) {
      mem.nextThinkAt = now + (0.07 + (1 - mem.skill) * 0.08);
      mem.wantDrop = false;
      mem.wantAction = false;
      this.think(bot, mem, width, height, tiles, players, bombs, flames, powerups, falling);
    }

    // Handle reverse curse gracefully (AI tries slightly imperfectly to compensate!)
    let dx = mem.targetDx;
    let dy = mem.targetDy;
    if (bot.curse === 'reverse' && mem.skill < 0.85) {
      // Half confused by reverse curse!
      if (Math.floor(now * 2) % 2 === 0) {
        dx = (-dx) as -1 | 0 | 1;
        dy = (-dy) as -1 | 0 | 1;
      }
    }

    const drop = mem.wantDrop;
    const action = mem.wantAction;
    mem.wantDrop = false;
    mem.wantAction = false;

    return {
      dx,
      dy,
      drop,
      action,
      lastSeq: 0,
      lastAxis: Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
    };
  }

  private computeGhostInput(
    bot: PlayerEntity,
    mem: AiMemory,
    now: number,
    width: number,
    height: number,
    tiles: Uint8Array,
    players: PlayerEntity[]
  ): PlayerInputState {
    const living = players.filter(
      (p) => p.alive && p.id !== bot.id && (bot.team === 'FFA' || p.team !== bot.team)
    );
    if (living.length === 0) {
      return { dx: 0, dy: 0, drop: false, action: false, lastSeq: 0, lastAxis: 'x' };
    }

    // Pick a living target
    const target = living[mem.ghostTargetBias % living.length];
    const cart = railDistToWorld(bot.ghostDist, width, height);
    const land = ghostTargetTile(bot.ghostDist, tiles, width, height);
    const distToTarget = Math.hypot(land.tx + 0.5 - target.x, land.ty + 0.5 - target.y);

    let wantDrop = false;
    if (bot.ghostCooldown <= 0 && distToTarget <= 2.3) {
      wantDrop = true;
    }

    // Move along whichever screen axis brings cart closer to target's row/col
    let dx: -1 | 0 | 1 = 0;
    let dy: -1 | 0 | 1 = 0;
    if (cart.side === 'top' || cart.side === 'bottom') {
      if (target.x > cart.x + 0.6) dx = 1;
      else if (target.x < cart.x - 0.6) dx = -1;
      else if (Math.floor(now * 0.5) % 2 === 0) {
        // Patrol toward side rail if enemy is far from top/bottom
        dx = target.x > width / 2 ? 1 : -1;
      }
    } else {
      if (target.y > cart.y + 0.6) dy = 1;
      else if (target.y < cart.y - 0.6) dy = -1;
      else if (Math.floor(now * 0.5) % 2 === 0) {
        dy = target.y > height / 2 ? 1 : -1;
      }
    }

    // If aligned perpendicularly better than current rail side, bias toward nearest corner
    const delta = railInputDelta(cart.side, dx, dy);
    if (Math.abs(delta) < 0.01) {
      const next = normalizeRailDist(bot.ghostDist + 0.5, width, height);
      const nextW = railDistToWorld(next, width, height);
      dx = nextW.x > cart.x + 0.05 ? 1 : nextW.x < cart.x - 0.05 ? -1 : 0;
      dy = nextW.y > cart.y + 0.05 ? 1 : nextW.y < cart.y - 0.05 ? -1 : 0;
    }

    return {
      dx,
      dy,
      drop: wantDrop,
      action: false,
      lastSeq: 0,
      lastAxis: Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
    };
  }

  private buildDangerMap(
    width: number,
    height: number,
    tiles: Uint8Array,
    bombs: BombEntity[],
    flames: FlameTile[],
    falling: FallingBlock[],
    extraBomb?: { tx: number; ty: number; range: number; fuse: number }
  ): Float32Array {
    const size = width * height;
    const danger = new Float32Array(size);
    danger.fill(Infinity);

    // Active flames are lethal NOW (0)
    for (const f of flames) {
      if (inBounds(f.x, f.y, width, height)) {
        danger[tileIndex(f.x, f.y, width)] = 0;
      }
    }

    // Incoming falling iron blocks
    for (const fb of falling) {
      if (inBounds(fb.x, fb.y, width, height)) {
        const idx = tileIndex(fb.x, fb.y, width);
        danger[idx] = Math.min(danger[idx], fb.timer);
      }
    }

    // Collect bombs for chained fuse propagation
    const sources: { x: number; y: number; range: number; fuse: number; isSliding: boolean; vx: number; vy: number }[] = [];
    for (const b of bombs) {
      if (b.flying) {
        const ttx = Math.floor(b.flyTargetX);
        const tty = Math.floor(b.flyTargetY);
        sources.push({
          x: ttx,
          y: tty,
          range: b.range,
          fuse: b.fuse + Math.max(0, b.flyDuration - b.flyTimer),
          isSliding: false,
          vx: 0,
          vy: 0
        });
      } else {
        sources.push({
          x: b.tx,
          y: b.ty,
          range: b.range,
          fuse: b.remote ? Math.min(b.fuse, 1.8) : b.fuse,
          isSliding: Math.abs(b.vx) > 0.1 || Math.abs(b.vy) > 0.1,
          vx: b.vx,
          vy: b.vy
        });
      }
    }
    if (extraBomb) {
      sources.push({
        x: extraBomb.tx,
        y: extraBomb.ty,
        range: extraBomb.range,
        fuse: extraBomb.fuse,
        isSliding: false,
        vx: 0,
        vy: 0
      });
    }

    // Propagate chains iteratively (3 passes handles deep chains cleanly)
    const effective = sources.map((s) => s.fuse);
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < sources.length; i++) {
        const src = sources[i];
        const t = effective[i];
        const centerIdx = tileIndex(src.x, src.y, width);
        if (inBounds(src.x, src.y, width, height)) {
          danger[centerIdx] = Math.min(danger[centerIdx], t);
        }

        // Sliding bomb sweeps its lane danger
        if (src.isSliding) {
          const sx = Math.sign(src.vx);
          const sy = Math.sign(src.vy);
          let cx = src.x + sx;
          let cy = src.y + sy;
          for (let step = 0; step < 5; step++) {
            if (!inBounds(cx, cy, width, height) || isSolidTile(getTile(tiles, cx, cy, width, height))) break;
            const idx = tileIndex(cx, cy, width);
            danger[idx] = Math.min(danger[idx], Math.max(0.25, t - 0.1));
            cx += sx;
            cy += sy;
          }
        }

        for (const d of DIRS) {
          for (let r = 1; r <= src.range; r++) {
            const nx = src.x + d.dx * r;
            const ny = src.y + d.dy * r;
            if (!inBounds(nx, ny, width, height)) break;
            const tile = getTile(tiles, nx, ny, width, height);
            if (tile === TILE_WALL || tile === TILE_IRON) break;
            const idx = tileIndex(nx, ny, width);
            danger[idx] = Math.min(danger[idx], t);
            // Chain any other bomb on this tile
            for (let j = 0; j < sources.length; j++) {
              if (j !== i && sources[j].x === nx && sources[j].y === ny) {
                effective[j] = Math.min(effective[j], t + CHAIN_DELAY_SEC);
              }
            }
            if (tile === TILE_CRATE) break;
          }
        }
      }
    }

    return danger;
  }

  private buildBombMask(width: number, height: number, bombs: BombEntity[]): Uint8Array {
    const mask = new Uint8Array(width * height);
    for (const b of bombs) {
      if (!b.flying && inBounds(b.tx, b.ty, width, height)) {
        mask[tileIndex(b.tx, b.ty, width)] = 1;
      }
    }
    return mask;
  }

  private moveTowardTile(
    bot: PlayerEntity,
    mem: AiMemory,
    nextTx: number,
    nextTy: number
  ): void {
    const targetX = nextTx + 0.5;
    const targetY = nextTy + 0.5;
    const dx = targetX - bot.x;
    const dy = targetY - bot.y;

    mem.targetDx = 0;
    mem.targetDy = 0;

    if (Math.abs(dx) > 0.08 && Math.abs(dx) >= Math.abs(dy)) {
      mem.targetDx = dx > 0 ? 1 : -1;
    } else if (Math.abs(dy) > 0.08) {
      mem.targetDy = dy > 0 ? 1 : -1;
    } else if (Math.abs(dx) > 0.08) {
      mem.targetDx = dx > 0 ? 1 : -1;
    }
  }

  private findSafeEscapeStep(
    startTx: number,
    startTy: number,
    width: number,
    height: number,
    tiles: Uint8Array,
    bombMask: Uint8Array,
    danger: Float32Array,
    speed: number,
    allowStartBomb: boolean
  ): { firstStep: { tx: number; ty: number } | null; safeDist: number } {
    const total = width * height;
    const visited = new Uint8Array(total);
    const parent = new Int16Array(total);
    parent.fill(-1);
    const dist = new Uint16Array(total);

    const startIdx = tileIndex(startTx, startTy, width);
    const queue: number[] = [startIdx];
    visited[startIdx] = 1;
    let head = 0;

    while (head < queue.length) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = Math.floor(cur / width);
      const dCur = dist[cur];

      if (danger[cur] === Infinity && (!allowStartBomb || cur !== startIdx)) {
        // Backtrack to first step from startIdx
        let trace = cur;
        while (parent[trace] !== -1 && parent[trace] !== startIdx) {
          trace = parent[trace];
        }
        if (trace === startIdx) {
          return { firstStep: { tx: startTx, ty: startTy }, safeDist: 0 };
        }
        return {
          firstStep: { tx: trace % width, ty: Math.floor(trace / width) },
          safeDist: dCur
        };
      }

      const arrivalTime = (dCur + 1) / Math.max(2.5, speed);
      for (const dir of DIRS) {
        const nx = cx + dir.dx;
        const ny = cy + dir.dy;
        if (!inBounds(nx, ny, width, height)) continue;
        const nIdx = tileIndex(nx, ny, width);
        if (visited[nIdx]) continue;
        if (isSolidTile(getTile(tiles, nx, ny, width, height))) continue;
        if (bombMask[nIdx]) continue;
        // Never step into active flame or a tile exploding before we pass through
        if (danger[nIdx] <= arrivalTime + 0.14) continue;
        visited[nIdx] = 1;
        parent[nIdx] = cur;
        dist[nIdx] = dCur + 1;
        queue.push(nIdx);
      }
    }

    return { firstStep: null, safeDist: Infinity };
  }

  private think(
    bot: PlayerEntity,
    mem: AiMemory,
    width: number,
    height: number,
    tiles: Uint8Array,
    players: PlayerEntity[],
    bombs: BombEntity[],
    flames: FlameTile[],
    powerups: PowerUpEntity[],
    falling: FallingBlock[]
  ): void {
    const tx = Math.max(1, Math.min(width - 2, Math.floor(bot.x)));
    const ty = Math.max(1, Math.min(height - 2, Math.floor(bot.y)));
    const speed = 4.1 + bot.speedLevel * 0.62;
    const danger = this.buildDangerMap(width, height, tiles, bombs, flames, falling);
    const bombMask = this.buildBombMask(width, height, bombs);
    const curIdx = tileIndex(tx, ty, width);

    // 0. Smart Remote Detonation: pop our remote bomb if an enemy is in its blast & we're safe!
    if (bot.hasRemote) {
      const myRemotes = bombs.filter((b) => b.ownerId === bot.id && b.remote && !b.flying);
      for (const rb of myRemotes) {
        const remoteDanger = this.buildDangerMap(width, height, tiles, [rb], [], []);
        if (remoteDanger[curIdx] === Infinity) {
          const hitsEnemy = players.some((p) => {
            if (!p.alive || p.id === bot.id) return false;
            if (bot.team !== 'FFA' && p.team === bot.team) return false;
            const ptx = Math.floor(p.x);
            const pty = Math.floor(p.y);
            return inBounds(ptx, pty, width, height) && remoteDanger[tileIndex(ptx, pty, width)] < Infinity;
          });
          if (hitsEnemy) {
            mem.wantAction = true;
            break;
          }
        }
      }
    }

    // 1. PRIORITY ONE: ESCAPE danger!
    if (danger[curIdx] < Infinity) {
      const esc = this.findSafeEscapeStep(tx, ty, width, height, tiles, bombMask, danger, speed, false);
      if (esc.firstStep) {
        this.moveTowardTile(bot, mem, esc.firstStep.tx, esc.firstStep.ty);
        return;
      }
      // Fallback: pick adjacent tile with highest remaining danger timer (buys time)
      let bestDir: { tx: number; ty: number; score: number } | null = null;
      for (const d of DIRS) {
        const nx = tx + d.dx;
        const ny = ty + d.dy;
        if (!inBounds(nx, ny, width, height)) continue;
        if (isSolidTile(getTile(tiles, nx, ny, width, height))) continue;
        if (bombMask[tileIndex(nx, ny, width)]) continue;
        const val = danger[tileIndex(nx, ny, width)];
        if (val > 0.05 && (!bestDir || val > bestDir.score)) {
          bestDir = { tx: nx, ty: ny, score: val };
        }
      }
      if (bestDir) {
        this.moveTowardTile(bot, mem, bestDir.tx, bestDir.ty);
        return;
      }
    }

    // 2. Opportunistic Bomb Kick toward enemies!
    if (bot.hasKick && bot.actionCooldown <= 0) {
      const v = dirVector(bot.dir);
      const ax = tx + v.dx;
      const ay = ty + v.dy;
      const adjBomb = bombs.find((b) => !b.flying && b.tx === ax && b.ty === ay);
      if (adjBomb && !isSolidTile(getTile(tiles, ax + v.dx, ay + v.dy, width, height))) {
        const enemyDownLane = players.some((p) => {
          if (!p.alive || p.id === bot.id) return false;
          if (bot.team !== 'FFA' && p.team === bot.team) return false;
          const dx = Math.floor(p.x) - ax;
          const dy = Math.floor(p.y) - ay;
          return (dx * v.dx + dy * v.dy > 0) && (dx * v.dy - dy * v.dx === 0);
        });
        if (enemyDownLane) {
          mem.targetDx = v.dx as -1 | 0 | 1;
          mem.targetDy = v.dy as -1 | 0 | 1;
          return;
        }
      }
    }

    // 3. BFS over SAFE tiles to find nearby power-ups, enemies, or destructible crates
    const total = width * height;
    const visited = new Uint8Array(total);
    const parent = new Int16Array(total);
    parent.fill(-1);
    const dist = new Uint16Array(total);
    const queue: number[] = [curIdx];
    visited[curIdx] = 1;

    const safePowerUps: { idx: number; d: number }[] = [];
    const crateSpots: { idx: number; d: number }[] = [];
    const enemySpots: { idx: number; d: number }[] = [];

    const enemies = players.filter(
      (p) => p.alive && p.id !== bot.id && (bot.team === 'FFA' || p.team !== bot.team)
    );
    const effectiveRange = bot.curse === 'microfire' ? 1 : bot.fireRange;

    let head = 0;
    while (head < queue.length && head < 140) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = Math.floor(cur / width);
      const cd = dist[cur];

      // Check power-up on tile (skip skull curses!)
      if (cd <= 6 && powerups.some((pu) => pu.x === cx && pu.y === cy && pu.type !== 'skull')) {
        safePowerUps.push({ idx: cur, d: cd });
      }

      // Check if dropping bomb here hits an enemy
      if (enemies.some((e) => {
        const ex = Math.floor(e.x);
        const ey = Math.floor(e.y);
        return (Math.abs(ex - cx) + Math.abs(ey - cy) <= 1) ||
          ((ex === cx && Math.abs(ey - cy) <= effectiveRange) || (ey === cy && Math.abs(ex - cx) <= effectiveRange));
      })) {
        enemySpots.push({ idx: cur, d: cd });
      }

      // Check if adjacent to a destructible crate
      let touchesCrate = false;
      for (const dir of DIRS) {
        if (getTile(tiles, cx + dir.dx, cy + dir.dy, width, height) === TILE_CRATE) {
          touchesCrate = true;
          break;
        }
      }
      if (touchesCrate) {
        crateSpots.push({ idx: cur, d: cd });
      }

      for (const dir of DIRS) {
        const nx = cx + dir.dx;
        const ny = cy + dir.dy;
        if (!inBounds(nx, ny, width, height)) continue;
        const nIdx = tileIndex(nx, ny, width);
        if (visited[nIdx]) continue;
        if (isSolidTile(getTile(tiles, nx, ny, width, height))) continue;
        if (bombMask[nIdx]) continue;
        // Avoid stepping onto skull curses unless trapped
        if (powerups.some((pu) => pu.x === nx && pu.y === ny && pu.type === 'skull')) continue;
        // Avoid dangerous tiles when hunting/roaming
        if (danger[nIdx] < 1.25) continue;
        visited[nIdx] = 1;
        parent[nIdx] = cur;
        dist[nIdx] = cd + 1;
        queue.push(nIdx);
      }
    }

    const stepTowardIdx = (goalIdx: number) => {
      let trace = goalIdx;
      while (parent[trace] !== -1 && parent[trace] !== curIdx) {
        trace = parent[trace];
      }
      if (trace === curIdx) {
        mem.targetDx = 0;
        mem.targetDy = 0;
      } else {
        this.moveTowardTile(bot, mem, trace % width, Math.floor(trace / width));
      }
    };

    const canSafelyBombHere = (): boolean => {
      if (bot.bombsActive >= bot.bombsMax || bombMask[curIdx]) return false;
      const virtualDanger = this.buildDangerMap(width, height, tiles, bombs, flames, falling, {
        tx,
        ty,
        range: effectiveRange,
        fuse: 2.55
      });
      const virtualBombs = bombMask.slice();
      virtualBombs[curIdx] = 1;
      const esc = this.findSafeEscapeStep(tx, ty, width, height, tiles, virtualBombs, virtualDanger, speed, true);
      return esc.firstStep !== null && esc.safeDist <= Math.floor(speed * 1.9);
    };

    // Grab safe nearby power-up first!
    if (safePowerUps.length > 0 && safePowerUps[0].d <= 5) {
      stepTowardIdx(safePowerUps[0].idx);
      return;
    }

    // If standing at an enemy bombing spot and escape exists -> DROP BOMB!
    const atEnemySpot = enemySpots.some((s) => s.idx === curIdx);
    const atCrateSpot = crateSpots.some((s) => s.idx === curIdx);
    if ((atEnemySpot || atCrateSpot) && canSafelyBombHere()) {
      mem.wantDrop = true;
      // Immediately step toward our safe escape tile!
      const virtualDanger = this.buildDangerMap(width, height, tiles, bombs, flames, falling, {
        tx,
        ty,
        range: effectiveRange,
        fuse: 2.55
      });
      const virtualBombs = bombMask.slice();
      virtualBombs[curIdx] = 1;
      const esc = this.findSafeEscapeStep(tx, ty, width, height, tiles, virtualBombs, virtualDanger, speed, true);
      if (esc.firstStep) {
        this.moveTowardTile(bot, mem, esc.firstStep.tx, esc.firstStep.ty);
      }
      return;
    }

    // Otherwise navigate to best crate or enemy spot
    if (crateSpots.length > 0 && (enemySpots.length === 0 || crateSpots[0].d <= enemySpots[0].d + 1)) {
      stepTowardIdx(crateSpots[0].idx);
      return;
    }
    if (enemySpots.length > 0) {
      stepTowardIdx(enemySpots[0].idx);
      return;
    }

    // If no safe crate/enemy reachable, creep safely toward center (avoids sudden-death spiral!)
    const centerTx = Math.floor(width / 2);
    const centerTy = Math.floor(height / 2);
    let bestCenterIdx = curIdx;
    let bestCenterDist = Math.abs(tx - centerTx) + Math.abs(ty - centerTy);
    for (let i = 0; i < total; i++) {
      if (!visited[i]) continue;
      const d = Math.abs((i % width) - centerTx) + Math.abs(Math.floor(i / width) - centerTy);
      if (d < bestCenterDist) {
        bestCenterDist = d;
        bestCenterIdx = i;
      }
    }
    if (bestCenterIdx !== curIdx) {
      stepTowardIdx(bestCenterIdx);
    } else {
      mem.targetDx = 0;
      mem.targetDy = 0;
    }
  }
}
