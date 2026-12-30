import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
import { app } from 'electron';
import { isNewerVersion } from '../shared/semver';
import {
  computeDepsHash,
  ensureNodeModulesJunction,
  readJsonSafe,
  writeFileAtomic,
  type HotReadyMarker
} from './hotUpdater';

function resolveBundledNodeModules(bundledRoot: string): string {
  const candidates = [
    path.join(process.resourcesPath ?? '', 'app.asar.unpacked', 'node_modules'),
    path.join(bundledRoot, '..', 'app.asar.unpacked', 'node_modules'),
    path.join(bundledRoot, 'node_modules')
  ];
  for (const dir of candidates) {
    if (dir && fs.existsSync(dir)) return dir;
  }
  return path.join(bundledRoot, 'node_modules');
}

function getLiveDir(): string {
  const localAppData =
    process.env.LOCALAPPDATA ||
    (process.platform === 'win32'
      ? path.join(app.getPath('home'), 'AppData', 'Local')
      : app.getPath('userData'));
  return path.join(localAppData, 'LANForge', 'app-live');
}

function bootstrap(): void {
  // dist-electron/electron/boot.js -> bundledRoot is 2 levels up
  const bundledRoot = path.resolve(__dirname, '..', '..');
  const bundledPkg = readJsonSafe<{ version?: string; dependencies?: Record<string, string> }>(
    path.join(bundledRoot, 'package.json')
  ) ?? { version: '1.0.0', dependencies: {} };
  const bundledVersion = String(bundledPkg.version ?? '1.0.0');
  const bundledDepsHash = computeDepsHash(bundledPkg);
  const bundledNodeModules = resolveBundledNodeModules(bundledRoot);
  const liveDir = getLiveDir();

  // Ensure bundled node_modules paths are always resolvable by live overlay
  const globalPaths = (Module as unknown as { globalPaths: string[] }).globalPaths;
  for (const nmPath of [
    bundledNodeModules,
    path.join(bundledRoot, 'node_modules'),
    path.join(process.resourcesPath ?? '', 'app.asar', 'node_modules')
  ]) {
    if (nmPath && fs.existsSync(nmPath) && !globalPaths.includes(nmPath)) {
      globalPaths.push(nmPath);
    }
  }

  process.env.LANFORGE_BUNDLED_ROOT = bundledRoot;
  process.env.LANFORGE_BUNDLED_NODE_MODULES = bundledNodeModules;
  process.env.LANFORGE_BUNDLED_VERSION = bundledVersion;
  process.env.LANFORGE_LIVE_DIR = liveDir;

  // Never override a local .git dev checkout
  const isLocalGitDev = !app.isPackaged && fs.existsSync(path.join(bundledRoot, '.git'));
  const markerPath = path.join(liveDir, '.hot-ready.json');
  const marker = readJsonSafe<HotReadyMarker>(markerPath);

  const liveMainPath = path.join(liveDir, 'dist-electron', 'electron', 'main.js');
  const liveIndexHtml = path.join(liveDir, 'dist', 'index.html');

  const canUseOverlay =
    !isLocalGitDev &&
    marker !== null &&
    !marker.disabled &&
    isNewerVersion(marker.version, bundledVersion) &&
    marker.depsHash === bundledDepsHash &&
    fs.existsSync(liveMainPath) &&
    fs.existsSync(liveIndexHtml);

  if (canUseOverlay && marker) {
    try {
      ensureNodeModulesJunction(liveDir, bundledNodeModules);
      process.env.LANFORGE_ACTIVE_ROOT = liveDir;
      process.env.LANFORGE_ACTIVE_VERSION = marker.version;
      process.env.LANFORGE_USING_OVERLAY = '1';
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require(liveMainPath);
      return;
    } catch (err) {
      // Automatic crash rollback to bundled app.asar
      try {
        const rolledBack: HotReadyMarker = {
          ...marker,
          disabled: true,
          lastError: err instanceof Error ? err.message : String(err)
        };
        writeFileAtomic(markerPath, JSON.stringify(rolledBack, null, 2) + '\n');
      } catch {
        // Ignore rollback write failure
      }
    }
  }

  // Boot bundled main.js
  process.env.LANFORGE_ACTIVE_ROOT = bundledRoot;
  process.env.LANFORGE_ACTIVE_VERSION = bundledVersion;
  process.env.LANFORGE_USING_OVERLAY = '0';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(path.join(__dirname, 'main.js'));
}

bootstrap();
