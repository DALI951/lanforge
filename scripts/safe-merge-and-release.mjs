import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';

const gameId = process.argv[2];
const gameTitle = process.argv[3] || gameId;

if (!gameId) {
  console.error('Usage: node scripts/safe-merge-and-release.mjs <game-id> "<Game Title>"');
  process.exit(1);
}

const mainRoot = path.resolve(import.meta.dirname, '..');
const worktreeDir = path.resolve(mainRoot, '..', 'lanforge-worktrees', gameId);
const lockDir = path.join(mainRoot, '.git-release-lock');
const branchName = `game/${gameId}`;

function run(cmd, cwd) {
  console.log(`[${cwd}] $ ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function acquireLock() {
  const maxWaitMs = 6 * 60 * 1000;
  const staleMs = 4 * 60 * 1000;
  const start = Date.now();

  while (true) {
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, 'owner.txt'), `${gameId}\n${process.pid}\n${Date.now()}\n`);
      return;
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        try {
          const stat = fs.statSync(lockDir);
          if (Date.now() - stat.mtimeMs > staleMs) {
            fs.rmSync(lockDir, { recursive: true, force: true });
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() - start > maxWaitMs) {
          throw new Error('Timed out waiting for .git-release-lock');
        }
        sleep(1500);
        continue;
      }
      throw err;
    }
  }
}

function releaseLock() {
  try {
    fs.rmSync(lockDir, { recursive: true, force: true });
  } catch {
    // Ignore
  }
}

// 1. Validate game folder exists inside worktree
const targetCwd = fs.existsSync(worktreeDir) ? worktreeDir : mainRoot;
const gameEntry = path.join(targetCwd, 'src', 'games', gameId, 'index.tsx');
if (!fs.existsSync(gameEntry)) {
  console.error(`Missing required game entry: ${gameEntry}`);
  process.exit(1);
}

// 2. Verify TypeScript & Vite build inside isolated worktree BEFORE acquiring lock
run('npx tsc --noEmit', targetCwd);
run('npm run build', targetCwd);

// 3. Commit ONLY src/games/<gameId> inside the worktree branch
if (fs.existsSync(worktreeDir)) {
  execFileSync('git', ['add', `src/games/${gameId}`], { cwd: worktreeDir, stdio: 'inherit' });
  const status = execFileSync('git', ['status', '--porcelain', `src/games/${gameId}`], {
    cwd: worktreeDir,
    encoding: 'utf8'
  }).trim();
  if (status) {
    execFileSync(
      'git',
      ['commit', '-m', `feat(game): implement ${gameTitle} (${gameId})`],
      { cwd: worktreeDir, stdio: 'inherit' }
    );
  }
}

// 4. Acquire atomic lock on main repo, merge, bump minor version, verify hot-delta, tag & push
acquireLock();
try {
  // Ensure main is synced
  run('git pull --rebase origin main', mainRoot);

  if (fs.existsSync(worktreeDir)) {
    execFileSync(
      'git',
      ['merge', '--no-ff', branchName, '-m', `feat(game): integrate ${gameTitle} into LANForge`],
      { cwd: mainRoot, stdio: 'inherit' }
    );
  } else {
    execFileSync('git', ['add', `src/games/${gameId}`], { cwd: mainRoot, stdio: 'inherit' });
  }

  // Bump minor version cleanly (1.0.1 -> 1.1.0 -> 1.2.0 ...)
  const pkgPath = path.join(mainRoot, 'package.json');
  const lockPath = path.join(mainRoot, 'package-lock.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const parts = String(pkg.version || '1.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const nextVersion = `${parts[0]}.${parts[1] + 1}.0`;
  pkg.version = nextVersion;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.version = nextVersion;
    if (lock.packages && lock.packages['']) {
      lock.packages[''].version = nextVersion;
    }
    fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  }

  // Full verification on main
  run('npx tsc --noEmit', mainRoot);
  run('npm run build', mainRoot);
  run('npm run build:hot-patch', mainRoot);
  run('npm run test:hot-updater', mainRoot);
  run('npm run test:lan', mainRoot);

  execFileSync('git', ['add', 'package.json', 'package-lock.json'], { cwd: mainRoot, stdio: 'inherit' });
  execFileSync(
    'git',
    ['commit', '-m', `release: v${nextVersion} — add ${gameTitle}`],
    { cwd: mainRoot, stdio: 'inherit' }
  );
  execFileSync('git', ['tag', `v${nextVersion}`], { cwd: mainRoot, stdio: 'inherit' });
  execFileSync('git', ['push', 'origin', 'main'], { cwd: mainRoot, stdio: 'inherit' });
  execFileSync('git', ['push', 'origin', `v${nextVersion}`], { cwd: mainRoot, stdio: 'inherit' });

  console.log(`\nRELEASED_GAME_OK: ${gameTitle} -> v${nextVersion}`);
} finally {
  releaseLock();
}
