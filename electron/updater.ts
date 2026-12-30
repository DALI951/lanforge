import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { app } from 'electron';
import { isNewerVersion } from '../shared/semver';
import type { DeltaManifest, UpdateCheckResult, UpdateProgressEvent } from '../shared/types';
import { applyHotDeltaPatch, computeManifestDiff, readJsonSafe } from './hotUpdater';
import { getUpdateCacheDir } from './storage';

export const GITHUB_OWNER = 'DALI951';
export const GITHUB_REPO = 'lanforge';

interface GitHubAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubRelease {
  tag_name: string;
  name?: string;
  body?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

export interface UpdaterContext {
  activeRoot: string;
  liveDir: string;
  bundledNodeModules: string;
  appVersion: string;
  depsHash: string;
  emitProgress: (ev: UpdateProgressEvent) => void;
}

function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(
      url,
      {
        headers: {
          'User-Agent': 'LANForge-Updater/1.0',
          Accept: 'application/vnd.github+json, application/json'
        },
        signal
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          res.resume();
          fetchJson<T>(res.headers.location, signal).then(resolve, reject);
          return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () => {
            reject(
              new Error(`HTTP ${res.statusCode ?? 0}: ${Buffer.concat(chunks).toString('utf8').slice(0, 200)}`)
            );
          });
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
  });
}

function downloadFileAtomic(options: {
  url: string;
  destFinalPath: string;
  signal: AbortSignal;
  onProgress: (transferred: number, total: number, speedBps: number, etaSec: number) => void;
}): Promise<string> {
  const { url, destFinalPath, signal, onProgress } = options;
  const partPath = `${destFinalPath}.part`;
  fs.mkdirSync(path.dirname(destFinalPath), { recursive: true });
  try {
    fs.rmSync(partPath, { force: true });
  } catch {
    // Ignore
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let fileStream: fs.WriteStream | null = null;
    const cleanupPart = () => {
      try {
        fileStream?.destroy();
      } catch {
        // Ignore
      }
      try {
        fs.rmSync(partPath, { force: true });
      } catch {
        // Ignore
      }
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanupPart();
      reject(err);
    };

    const runRequest = (targetUrl: string) => {
      const client = targetUrl.startsWith('https:') ? https : http;
      const req = client.get(
        targetUrl,
        {
          headers: { 'User-Agent': 'LANForge-Updater/1.0' },
          signal
        },
        (res) => {
          if (
            res.statusCode &&
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            res.headers.location
          ) {
            res.resume();
            runRequest(res.headers.location);
            return;
          }
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();
            fail(new Error(`Download failed with HTTP ${res.statusCode ?? 0}`));
            return;
          }

          const total = Number.parseInt(String(res.headers['content-length'] ?? '0'), 10) || 0;
          let transferred = 0;
          const startedAt = Date.now();
          let lastEmit = 0;

          fileStream = fs.createWriteStream(partPath);
          fileStream.on('error', fail);

          res.on('data', (chunk: Buffer) => {
            transferred += chunk.length;
            const now = Date.now();
            if (now - lastEmit >= 120 || (total > 0 && transferred >= total)) {
              lastEmit = now;
              const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
              const speed = transferred / elapsedSec;
              const eta = total > 0 && speed > 0 ? Math.max(0, (total - transferred) / speed) : 0;
              onProgress(transferred, total, speed, eta);
            }
          });

          res.on('error', fail);
          res.pipe(fileStream);

          fileStream.on('finish', () => {
            fileStream?.close(() => {
              if (settled) return;
              try {
                fs.rmSync(destFinalPath, { force: true });
                fs.renameSync(partPath, destFinalPath);
                settled = true;
                resolve(destFinalPath);
              } catch (err) {
                fail(err);
              }
            });
          });
        }
      );

      req.on('error', fail);
    };

    if (signal.aborted) {
      fail(new Error('CANCELLED'));
      return;
    }
    signal.addEventListener('abort', () => fail(new Error('CANCELLED')), { once: true });
    runRequest(url);
  });
}

export class DualSourceUpdater {
  private activeLock = false;
  private activeAbort: AbortController | null = null;

  constructor(private readonly ctx: UpdaterContext) {}

  isBusy(): boolean {
    return this.activeLock;
  }

  cancelActiveUpdate(): boolean {
    if (!this.activeAbort) return false;
    this.activeAbort.abort();
    return true;
  }

  async checkGitHubUpdate(): Promise<UpdateCheckResult> {
    const base: UpdateCheckResult = {
      source: 'github',
      sourceLabel: `GitHub (${GITHUB_OWNER}/${GITHUB_REPO})`,
      currentVersion: this.ctx.appVersion,
      latestVersion: this.ctx.appVersion,
      updateAvailable: false,
      updateMode: 'none',
      localDepsHash: this.ctx.depsHash,
      changedFilesCount: 0,
      changedBytes: 0
    };

    try {
      const release = await fetchJson<GitHubRelease>(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`
      );
      const latestVersion = String(release.tag_name || '').replace(/^v/i, '') || this.ctx.appVersion;
      const assets = release.assets ?? [];
      const manifestAsset = assets.find((a) => a.name === 'delta-manifest.json');
      const patchAsset = assets.find((a) => a.name.endsWith('-hot-patch.zip'));
      const setupAsset = assets.find((a) => a.name.toLowerCase().endsWith('.exe'));

      const available = isNewerVersion(latestVersion, this.ctx.appVersion);
      if (!available) {
        return {
          ...base,
          latestVersion,
          releaseNotes: release.body ?? '',
          publishedAt: release.published_at
        };
      }

      let updateMode: 'hot-delta' | 'full-installer' = 'full-installer';
      let remoteDepsHash: string | undefined;
      let changedFilesCount = 0;
      let changedBytes = setupAsset?.size ?? 0;

      if (manifestAsset && patchAsset) {
        try {
          const remoteManifest = await fetchJson<DeltaManifest>(manifestAsset.browser_download_url);
          remoteDepsHash = remoteManifest.depsHash;
          if (remoteManifest.depsHash === this.ctx.depsHash) {
            const prevManifest = readJsonSafe<DeltaManifest>(
              path.join(this.ctx.liveDir, 'delta-manifest.json')
            );
            const diff = computeManifestDiff(remoteManifest, this.ctx.activeRoot, prevManifest);
            updateMode = 'hot-delta';
            changedFilesCount = diff.changedFiles.length;
            changedBytes = patchAsset.size || diff.changedBytes;
          }
        } catch {
          updateMode = 'full-installer';
        }
      }

      return {
        ...base,
        latestVersion,
        updateAvailable: true,
        updateMode,
        remoteDepsHash,
        changedFilesCount,
        changedBytes,
        manifestUrl: manifestAsset?.browser_download_url,
        patchDownloadUrl: patchAsset?.browser_download_url,
        installerUrl: setupAsset?.browser_download_url,
        releaseNotes: release.body ?? '',
        publishedAt: release.published_at
      };
    } catch (err) {
      return {
        ...base,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async checkPeerUpdate(peerIp: string, peerPort: number, peerName: string): Promise<UpdateCheckResult> {
    const manifestUrl = `http://${peerIp}:${peerPort}/lan-update/manifest`;
    const patchDownloadUrl = `http://${peerIp}:${peerPort}/lan-update/patch.zip`;
    const base: UpdateCheckResult = {
      source: 'peer',
      sourceLabel: `Wi-Fi Peer (${peerName} • ${peerIp})`,
      peerIp,
      peerPort,
      currentVersion: this.ctx.appVersion,
      latestVersion: this.ctx.appVersion,
      updateAvailable: false,
      updateMode: 'none',
      localDepsHash: this.ctx.depsHash,
      changedFilesCount: 0,
      changedBytes: 0,
      manifestUrl,
      patchDownloadUrl
    };

    try {
      const remoteManifest = await fetchJson<DeltaManifest>(manifestUrl);
      const available = isNewerVersion(remoteManifest.version, this.ctx.appVersion);
      if (!available) {
        return {
          ...base,
          latestVersion: remoteManifest.version,
          remoteDepsHash: remoteManifest.depsHash
        };
      }

      const prevManifest = readJsonSafe<DeltaManifest>(
        path.join(this.ctx.liveDir, 'delta-manifest.json')
      );
      const diff = computeManifestDiff(remoteManifest, this.ctx.activeRoot, prevManifest);
      const depsMatch = remoteManifest.depsHash === this.ctx.depsHash;

      return {
        ...base,
        latestVersion: remoteManifest.version,
        updateAvailable: true,
        updateMode: depsMatch ? 'hot-delta' : 'full-installer',
        remoteDepsHash: remoteManifest.depsHash,
        changedFilesCount: diff.changedFiles.length,
        changedBytes: diff.changedBytes,
        releaseNotes: depsMatch
          ? `Instant Zero-UAC Hot-Delta directly from ${peerName} over local Wi-Fi (${diff.changedFiles.length} changed files).`
          : `${peerName} has newer native runtime dependencies. Download the latest standalone LANForge.exe from GitHub for this major upgrade.`
      };
    } catch (err) {
      return {
        ...base,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async downloadAndApply(target: UpdateCheckResult): Promise<{ ok: boolean; error?: string; cancelled?: boolean }> {
    if (this.activeLock) {
      return { ok: false, error: 'An update is already in progress.' };
    }
    if (!target.updateAvailable) {
      return { ok: false, error: 'Already on the latest version.' };
    }

    this.activeLock = true;
    const abort = new AbortController();
    this.activeAbort = abort;

    const emit = (partial: Omit<UpdateProgressEvent, 'source' | 'sourceLabel'>) => {
      this.ctx.emitProgress({
        source: target.source,
        sourceLabel: target.sourceLabel,
        ...partial
      });
    };

    try {
      // PATH A: Zero-UAC Hot-Delta (works identically for BOTH GitHub and Wi-Fi Peer!)
      if (target.updateMode === 'hot-delta' && target.manifestUrl && target.patchDownloadUrl) {
        emit({
          phase: 'checking',
          percent: 5,
          transferredBytes: 0,
          totalBytes: target.changedBytes,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          changedFilesCount: target.changedFilesCount,
          message: `Fetching verified delta manifest from ${target.sourceLabel}...`
        });

        const remoteManifest = await fetchJson<DeltaManifest>(target.manifestUrl, abort.signal);
        const cacheDir = getUpdateCacheDir();
        const zipDest = path.join(cacheDir, `incoming-patch-${Date.now()}.zip`);

        try {
          await downloadFileAtomic({
            url: target.patchDownloadUrl,
            destFinalPath: zipDest,
            signal: abort.signal,
            onProgress: (transferred, total, speed, eta) => {
              const pct = total > 0 ? Math.min(82, Math.round((transferred / total) * 80) + 5) : 45;
              emit({
                phase: 'downloading',
                percent: pct,
                transferredBytes: transferred,
                totalBytes: total || target.changedBytes,
                speedBytesPerSec: speed,
                etaSeconds: eta,
                changedFilesCount: target.changedFilesCount,
                message: `Downloading hot-delta patch (${target.changedFilesCount} files) from ${target.sourceLabel}...`
              });
            }
          });

          emit({
            phase: 'verifying',
            percent: 88,
            transferredBytes: target.changedBytes,
            totalBytes: target.changedBytes,
            speedBytesPerSec: 0,
            etaSeconds: 0,
            changedFilesCount: target.changedFilesCount,
            message: 'Verifying SHA-256 checksums in staging directory...'
          });

          const applied = applyHotDeltaPatch({
            zipPath: zipDest,
            remoteManifest,
            liveDir: this.ctx.liveDir,
            currentRootDir: this.ctx.activeRoot,
            expectedDepsHash: this.ctx.depsHash,
            bundledNodeModulesDir: this.ctx.bundledNodeModules,
            source: target.source
          });

          emit({
            phase: 'restarting',
            percent: 100,
            transferredBytes: target.changedBytes,
            totalBytes: target.changedBytes,
            speedBytesPerSec: 0,
            etaSeconds: 0,
            changedFilesCount: applied.appliedFiles,
            message: `Applied ${applied.appliedFiles} changed files (pruned ${applied.prunedFiles} stale). Relaunching v${remoteManifest.version}...`
          });

          // Give UI 450ms to show 100% completion then relaunch into app-live
          // On electron-builder portable .exe, relaunch the real PORTABLE_EXECUTABLE_FILE
          setTimeout(() => {
            const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
            if (portableExe && fs.existsSync(portableExe)) {
              app.relaunch({ execPath: portableExe });
            } else {
              app.relaunch();
            }
            app.exit(0);
          }, 450);

          return { ok: true };
        } finally {
          try {
            fs.rmSync(zipDest, { force: true });
          } catch {
            // Ignore
          }
        }
      }

      // PATH B: Full Standalone Portable App Fallback (when depsHash changed or hot-delta unavailable)
      if (target.installerUrl) {
        const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
        const targetDir = portableDir && fs.existsSync(portableDir) ? portableDir : getUpdateCacheDir();
        const exePath = path.join(targetDir, `LANForge-${target.latestVersion}.exe`);
        await downloadFileAtomic({
          url: target.installerUrl,
          destFinalPath: exePath,
          signal: abort.signal,
          onProgress: (transferred, total, speed, eta) => {
            const pct = total > 0 ? Math.min(95, Math.round((transferred / total) * 95)) : 50;
            emit({
              phase: 'downloading',
              percent: pct,
              transferredBytes: transferred,
              totalBytes: total,
              speedBytesPerSec: speed,
              etaSeconds: eta,
              message: `Downloading standalone LANForge v${target.latestVersion}...`
            });
          }
        });

        emit({
          phase: 'launching-installer',
          percent: 100,
          transferredBytes: target.changedBytes,
          totalBytes: target.changedBytes,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          message: `Launching standalone LANForge-${target.latestVersion}.exe...`
        });

        const child = spawn(exePath, [], { detached: true, stdio: 'ignore' });
        child.unref();
        setTimeout(() => app.quit(), 400);
        return { ok: true };
      }

      throw new Error(
        target.source === 'peer'
          ? 'Peer has incompatible native dependencies (depsHash mismatch). Download the latest standalone LANForge.exe from GitHub.'
          : 'No compatible hot-delta or standalone .exe asset found on this release.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cancelled = abort.signal.aborted || msg === 'CANCELLED' || msg.includes('AbortError');
      emit({
        phase: cancelled ? 'cancelled' : 'error',
        percent: 0,
        transferredBytes: 0,
        totalBytes: 0,
        speedBytesPerSec: 0,
        etaSeconds: 0,
        message: cancelled ? 'Update cancelled and partial files cleaned up.' : msg
      });
      return { ok: false, cancelled, error: cancelled ? undefined : msg };
    } finally {
      this.activeLock = false;
      this.activeAbort = null;
    }
  }
}
