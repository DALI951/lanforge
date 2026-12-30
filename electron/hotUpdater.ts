import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import AdmZip from 'adm-zip';
import type { DeltaManifest, DeltaManifestFile } from '../shared/types';

export interface HotReadyMarker {
  schema: number;
  version: string;
  depsHash: string;
  appliedAt: string;
  source: 'github' | 'peer';
  disabled?: boolean;
  lastError?: string;
}

export interface ManifestDiff {
  changedFiles: string[];
  unchangedFiles: string[];
  removedFiles: string[];
  changedBytes: number;
  totalFiles: number;
}

export const PATCH_INCLUDE_DIRS = ['dist', 'dist-electron', 'assets'] as const;

export function computeDepsHash(pkg: { dependencies?: Record<string, string> }): string {
  const deps = pkg?.dependencies ?? {};
  const sortedKeys = Object.keys(deps).sort();
  const normalized: Record<string, string> = {};
  for (const key of sortedKeys) {
    normalized[key] = String(deps[key]);
  }
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(normalized))
    .digest('hex')
    .slice(0, 24);
}

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function sha256File(filePath: string): string {
  return sha256Buffer(fs.readFileSync(filePath));
}

export function normalizeRelPath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

export function assertSafeRelPath(relPath: string): string {
  const normalized = normalizeRelPath(relPath);
  if (
    !normalized ||
    normalized.includes('..') ||
    path.isAbsolute(normalized) ||
    /^[a-zA-Z]:/.test(normalized)
  ) {
    throw new Error(`Unsafe relative path in manifest: ${relPath}`);
  }
  return normalized;
}

export function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function writeFileAtomic(filePath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, content);
  fs.renameSync(tmpPath, filePath);
}

export function walkFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFilesRecursive(baseDir, full));
    } else if (entry.isFile()) {
      results.push(normalizeRelPath(path.relative(baseDir, full)));
    }
  }
  return results;
}

export function buildRuntimeCleanPackageJson(pkg: Record<string, unknown>): string {
  const clean: Record<string, unknown> = {
    name: pkg.name ?? 'lanforge',
    productName: pkg.productName ?? 'LANForge',
    version: pkg.version ?? '1.0.0',
    description: pkg.description ?? '',
    main: pkg.main ?? 'dist-electron/electron/boot.js',
    dependencies: pkg.dependencies ?? {}
  };
  return JSON.stringify(clean, null, 2) + '\n';
}

export function buildHotPatchArchiveFromRoot(options: {
  sourceRoot: string;
  outZipPath: string;
  outManifestPath: string;
}): DeltaManifest {
  const { sourceRoot, outZipPath, outManifestPath } = options;
  const rawPkg = readJsonSafe<Record<string, unknown>>(path.join(sourceRoot, 'package.json'));
  if (!rawPkg) {
    throw new Error(`Missing package.json in ${sourceRoot}`);
  }

  const version = String(rawPkg.version ?? '1.0.0');
  const depsHash = computeDepsHash(rawPkg as { dependencies?: Record<string, string> });
  const cleanPkgStr = buildRuntimeCleanPackageJson(rawPkg);
  const cleanPkgBuf = Buffer.from(cleanPkgStr, 'utf8');

  const zip = new AdmZip();
  const files: Record<string, DeltaManifestFile> = {};
  let totalRawBytes = 0;

  // Add runtime-clean package.json
  zip.addFile('package.json', cleanPkgBuf);
  files['package.json'] = {
    sha256: sha256Buffer(cleanPkgBuf),
    size: cleanPkgBuf.length
  };
  totalRawBytes += cleanPkgBuf.length;

  for (const dirName of PATCH_INCLUDE_DIRS) {
    const dirAbs = path.join(sourceRoot, dirName);
    if (!fs.existsSync(dirAbs)) continue;
    const relFiles = walkFilesRecursive(sourceRoot, dirAbs).sort();
    for (const rel of relFiles) {
      const safeRel = assertSafeRelPath(rel);
      const abs = path.join(sourceRoot, safeRel);
      const buf = fs.readFileSync(abs);
      zip.addFile(safeRel, buf);
      files[safeRel] = {
        sha256: sha256Buffer(buf),
        size: buf.length
      };
      totalRawBytes += buf.length;
    }
  }

  const manifest: DeltaManifest = {
    schema: 1,
    version,
    depsHash,
    generatedAt: new Date().toISOString(),
    fileCount: Object.keys(files).length,
    totalRawBytes,
    files
  };

  fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
  const tmpZip = `${outZipPath}.part-${Date.now()}`;
  zip.writeZip(tmpZip);
  fs.renameSync(tmpZip, outZipPath);
  writeFileAtomic(outManifestPath, JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

export function computeManifestDiff(
  remoteManifest: DeltaManifest,
  currentRootDir: string,
  previousManifest?: DeltaManifest | null
): ManifestDiff {
  const changedFiles: string[] = [];
  const unchangedFiles: string[] = [];
  let changedBytes = 0;

  const remoteEntries = Object.entries(remoteManifest.files);
  for (const [rawRel, meta] of remoteEntries) {
    const rel = assertSafeRelPath(rawRel);
    const localAbs = path.join(currentRootDir, rel);
    let matches = false;

    if (previousManifest?.files?.[rel] && fs.existsSync(localAbs)) {
      if (
        previousManifest.files[rel].sha256 === meta.sha256 &&
        previousManifest.files[rel].size === meta.size
      ) {
        matches = true;
      }
    }

    if (!matches && fs.existsSync(localAbs)) {
      try {
        const stat = fs.statSync(localAbs);
        if (stat.isFile() && stat.size === meta.size && sha256File(localAbs) === meta.sha256) {
          matches = true;
        }
      } catch {
        matches = false;
      }
    }

    if (matches) {
      unchangedFiles.push(rel);
    } else {
      changedFiles.push(rel);
      changedBytes += meta.size;
    }
  }

  const removedFiles: string[] = [];
  if (previousManifest?.files) {
    for (const prevRel of Object.keys(previousManifest.files)) {
      if (!remoteManifest.files[prevRel]) {
        removedFiles.push(assertSafeRelPath(prevRel));
      }
    }
  }

  return {
    changedFiles,
    unchangedFiles,
    removedFiles,
    changedBytes,
    totalFiles: remoteEntries.length
  };
}

export function extractZipArchive(zipPath: string, destDir: string): void {
  fs.mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    try {
      execFileSync('tar.exe', ['-xf', zipPath, '-C', destDir], {
        stdio: 'ignore',
        windowsHide: true
      });
      return;
    } catch {
      // Fallback to AdmZip (pure JS, no PowerShell startup cost)
    }
  }
  try {
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(destDir, true);
    return;
  } catch (err) {
    if (process.platform === 'win32') {
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`
        ],
        { stdio: 'ignore', windowsHide: true }
      );
      return;
    }
    throw err;
  }
}

export function ensureNodeModulesJunction(liveDir: string, bundledNodeModulesDir: string): void {
  if (!bundledNodeModulesDir || !fs.existsSync(bundledNodeModulesDir)) return;
  const targetLink = path.join(liveDir, 'node_modules');
  try {
    const stat = fs.lstatSync(targetLink);
    if (stat.isSymbolicLink()) {
      const existing = fs.readlinkSync(targetLink);
      if (path.resolve(existing) === path.resolve(bundledNodeModulesDir)) {
        return;
      }
      fs.unlinkSync(targetLink);
    } else {
      fs.rmSync(targetLink, { recursive: true, force: true });
    }
  } catch {
    // Does not exist yet
  }
  fs.mkdirSync(liveDir, { recursive: true });
  fs.symlinkSync(
    bundledNodeModulesDir,
    targetLink,
    process.platform === 'win32' ? 'junction' : 'dir'
  );
}

export function applyHotDeltaPatch(options: {
  zipPath: string;
  remoteManifest: DeltaManifest;
  liveDir: string;
  currentRootDir: string;
  expectedDepsHash: string;
  bundledNodeModulesDir: string;
  source: 'github' | 'peer';
}): { appliedFiles: number; prunedFiles: number } {
  const {
    zipPath,
    remoteManifest,
    liveDir,
    currentRootDir,
    expectedDepsHash,
    bundledNodeModulesDir,
    source
  } = options;

  if (!remoteManifest || remoteManifest.schema !== 1 || !remoteManifest.files) {
    throw new Error('Invalid delta-manifest.json schema');
  }
  if (remoteManifest.depsHash !== expectedDepsHash) {
    throw new Error(
      `DEPS_HASH_MISMATCH: local=${expectedDepsHash} remote=${remoteManifest.depsHash}`
    );
  }
  if (!zipPath.toLowerCase().endsWith('.zip')) {
    throw new Error('Patch archive must end with .zip before extraction');
  }

  const parentDir = path.dirname(liveDir);
  fs.mkdirSync(parentDir, { recursive: true });
  const stagingDir = path.join(parentDir, `app-staging-${Date.now()}-${process.pid}`);

  try {
    extractZipArchive(zipPath, stagingDir);

    // 1. Verify EVERY single file in staging BEFORE mutating app-live
    const entries = Object.entries(remoteManifest.files);
    for (const [rawRel, meta] of entries) {
      const rel = assertSafeRelPath(rawRel);
      const stagedAbs = path.join(stagingDir, rel);
      if (!fs.existsSync(stagedAbs)) {
        throw new Error(`PATCH_MISSING_FILE: ${rel}`);
      }
      const stat = fs.statSync(stagedAbs);
      if (!stat.isFile() || stat.size !== meta.size) {
        throw new Error(`PATCH_SIZE_MISMATCH: ${rel}`);
      }
      const actualHash = sha256File(stagedAbs);
      if (actualHash !== meta.sha256) {
        throw new Error(`SHA256_MISMATCH: ${rel}`);
      }
    }

    // 2. Ensure app-live exists and copy only changed or missing files
    fs.mkdirSync(liveDir, { recursive: true });
    const prevManifest = readJsonSafe<DeltaManifest>(path.join(liveDir, 'delta-manifest.json'));
    let appliedFiles = 0;

    for (const [rawRel, meta] of entries) {
      const rel = assertSafeRelPath(rawRel);
      const destAbs = path.join(liveDir, rel);
      let alreadyCurrent = false;

      if (fs.existsSync(destAbs)) {
        try {
          const st = fs.statSync(destAbs);
          if (st.isFile() && st.size === meta.size && sha256File(destAbs) === meta.sha256) {
            alreadyCurrent = true;
          }
        } catch {
          alreadyCurrent = false;
        }
      }

      if (!alreadyCurrent) {
        fs.mkdirSync(path.dirname(destAbs), { recursive: true });
        fs.copyFileSync(path.join(stagingDir, rel), destAbs);
        appliedFiles++;
      }
    }

    // 3. Prune deleted files & stale Vite hashed assets in dist/assets
    let prunedFiles = 0;
    const expectedSet = new Set(entries.map(([r]) => assertSafeRelPath(r)));

    if (prevManifest?.files) {
      for (const oldRel of Object.keys(prevManifest.files)) {
        const safeOld = assertSafeRelPath(oldRel);
        if (!expectedSet.has(safeOld)) {
          const abs = path.join(liveDir, safeOld);
          if (fs.existsSync(abs)) {
            fs.rmSync(abs, { force: true });
            prunedFiles++;
          }
        }
      }
    }

    for (const managedDir of PATCH_INCLUDE_DIRS) {
      const managedAbs = path.join(liveDir, managedDir);
      if (!fs.existsSync(managedAbs)) continue;
      for (const existingRel of walkFilesRecursive(liveDir, managedAbs)) {
        if (!expectedSet.has(existingRel)) {
          fs.rmSync(path.join(liveDir, existingRel), { force: true });
          prunedFiles++;
        }
      }
    }

    // 4. Maintain Zero-UAC NTFS junction for node_modules
    ensureNodeModulesJunction(liveDir, bundledNodeModulesDir);

    // 5. Write delta-manifest.json and atomically write .hot-ready.json
    writeFileAtomic(
      path.join(liveDir, 'delta-manifest.json'),
      JSON.stringify(remoteManifest, null, 2) + '\n'
    );

    const readyMarker: HotReadyMarker = {
      schema: 1,
      version: remoteManifest.version,
      depsHash: remoteManifest.depsHash,
      appliedAt: new Date().toISOString(),
      source,
      disabled: false
    };
    writeFileAtomic(
      path.join(liveDir, '.hot-ready.json'),
      JSON.stringify(readyMarker, null, 2) + '\n'
    );

    return { appliedFiles, prunedFiles };
  } finally {
    // Always clean up staging directory
    try {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}
