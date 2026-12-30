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

const OWNER_UPSTREAM_OWNER = 'DALI951';
const OWNER_UPSTREAM_REPO = 'lanforge';

interface PeerInfoResponse {
  version: string;
  depsHash: string;
  peerName: string;
  shareUpdates: boolean;
  hasStandaloneExe?: boolean;
  standaloneExeSize?: number;
}

interface GitHubAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubRelease {
  tag_name: string;
  body?: string;
  assets?: GitHubAsset[];
}

export interface UpdaterContext {
  activeRoot: string;
  liveDir: string;
  bundledNodeModules: string;
  appVersion: string;
  depsHash: string;
  isOwnerEdition: boolean;
  emitProgress: (ev: UpdateProgressEvent) => void;
}

function fetchJsonUrl<T>(url: string, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(
      url,
      {
        headers: {
          'User-Agent': 'LANForge-Updater/2.1',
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
          fetchJsonUrl<T>(res.headers.location, signal).then(resolve, reject);
          return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`Server returned HTTP ${res.statusCode ?? 0}`));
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
    req.setTimeout(12000, () => {
      req.destroy(new Error('Update check timed out'));
    });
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

    if (signal.aborted) {
      fail(new Error('CANCELLED'));
      return;
    }
    signal.addEventListener('abort', () => fail(new Error('CANCELLED')), { once: true });

    const runRequest = (targetUrl: string) => {
      const client = targetUrl.startsWith('https:') ? https : http;
      const req = client.get(
        targetUrl,
        {
          headers: { 'User-Agent': 'LANForge-Updater/2.1' },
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
            fail(new Error(`Transfer failed (HTTP ${res.statusCode ?? 0})`));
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
            if (now - lastEmit >= 100 || (total > 0 && transferred >= total)) {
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

    runRequest(url);
  });
}

export class LanPeerUpdater {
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

  /**
   * Owner Edition ONLY: Checks GitHub Releases so the Owner PC can pull new versions
   * and immediately auto-share them to all friends on the same Wi-Fi.
   * On the standard Friends edition, this never makes any external network request.
   */
  async checkGitHubUpdate(): Promise<UpdateCheckResult> {
    const base: UpdateCheckResult = {
      source: 'github',
      sourceLabel: 'GitHub Releases',
      currentVersion: this.ctx.appVersion,
      latestVersion: this.ctx.appVersion,
      updateAvailable: false,
      updateMode: 'none',
      localDepsHash: this.ctx.depsHash,
      changedFilesCount: 0,
      changedBytes: 0
    };

    if (!this.ctx.isOwnerEdition) {
      return base;
    }

    try {
      const release = await fetchJsonUrl<GitHubRelease>(
        `https://api.github.com/repos/${OWNER_UPSTREAM_OWNER}/${OWNER_UPSTREAM_REPO}/releases/latest`
      );
      const latestVersion = String(release.tag_name || '').replace(/^v/i, '') || this.ctx.appVersion;
      const assets = release.assets ?? [];
      const manifestAsset = assets.find((a) => a.name === 'delta-manifest.json');
      const patchAsset = assets.find((a) => a.name.endsWith('-hot-patch.zip'));
      const ownerExeAsset =
        assets.find((a) => a.name.toLowerCase().includes('owner') && a.name.toLowerCase().endsWith('.exe')) ??
        assets.find((a) => a.name.toLowerCase().endsWith('.exe'));

      if (!isNewerVersion(latestVersion, this.ctx.appVersion)) {
        return {
          ...base,
          latestVersion,
          releaseNotes: release.body ?? ''
        };
      }

      let updateMode: 'hot-delta' | 'full-standalone' = 'full-standalone';
      let remoteDepsHash: string | undefined;
      let changedFilesCount = 1;
      let changedBytes = ownerExeAsset?.size ?? 0;

      if (manifestAsset && patchAsset) {
        try {
          const remoteManifest = await fetchJsonUrl<DeltaManifest>(manifestAsset.browser_download_url);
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
          updateMode = 'full-standalone';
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
        standaloneExeUrl: ownerExeAsset?.browser_download_url,
        releaseNotes: release.body ?? ''
      };
    } catch (err) {
      return {
        ...base,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async checkPeerUpdate(peerIp: string, peerPort: number, peerName: string): Promise<UpdateCheckResult> {
    const infoUrl = `http://${peerIp}:${peerPort}/lan-update/info`;
    const manifestUrl = `http://${peerIp}:${peerPort}/lan-update/manifest`;
    const patchDownloadUrl = `http://${peerIp}:${peerPort}/lan-update/patch.zip`;
    const standaloneExeUrl = `http://${peerIp}:${peerPort}/lan-update/app.exe`;

    const base: UpdateCheckResult = {
      source: 'peer',
      sourceLabel: `${peerName} on Wi-Fi`,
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
      const [info, remoteManifest] = await Promise.all([
        fetchJsonUrl<PeerInfoResponse>(infoUrl).catch(() => null),
        fetchJsonUrl<DeltaManifest>(manifestUrl)
      ]);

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

      if (depsMatch) {
        return {
          ...base,
          latestVersion: remoteManifest.version,
          updateAvailable: true,
          updateMode: 'hot-delta',
          remoteDepsHash: remoteManifest.depsHash,
          changedFilesCount: diff.changedFiles.length,
          changedBytes: diff.changedBytes
        };
      }

      if (info?.hasStandaloneExe) {
        return {
          ...base,
          latestVersion: remoteManifest.version,
          updateAvailable: true,
          updateMode: 'full-standalone',
          remoteDepsHash: remoteManifest.depsHash,
          changedFilesCount: 1,
          changedBytes: info.standaloneExeSize ?? 0,
          standaloneExeUrl
        };
      }

      return {
        ...base,
        latestVersion: remoteManifest.version,
        updateAvailable: false,
        updateMode: 'none',
        remoteDepsHash: remoteManifest.depsHash,
        error: `${peerName} is running a newer base engine. Copy LANForge-${remoteManifest.version}.exe from ${peerName}.`
      };
    } catch (err) {
      return {
        ...base,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async downloadAndApply(
    target: UpdateCheckResult
  ): Promise<{ ok: boolean; error?: string; cancelled?: boolean }> {
    if (this.activeLock) {
      return { ok: false, error: 'An update is already running.' };
    }
    if (!target.updateAvailable) {
      return { ok: false, error: 'Already up to date.' };
    }
    if (target.source === 'github' && !this.ctx.isOwnerEdition) {
      return { ok: false, error: 'Online updates are enabled on Owner Edition only.' };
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
      // PATH A: Fast Zero-UAC Hot-Delta Patch (<2s relaunch)
      if (target.updateMode === 'hot-delta' && target.manifestUrl && target.patchDownloadUrl) {
        emit({
          phase: 'checking',
          percent: 8,
          transferredBytes: 0,
          totalBytes: target.changedBytes,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          changedFilesCount: target.changedFilesCount,
          message: `Syncing v${target.latestVersion} from ${target.sourceLabel}...`
        });

        const remoteManifest = await fetchJsonUrl<DeltaManifest>(target.manifestUrl, abort.signal);
        const cacheDir = getUpdateCacheDir();
        const zipDest = path.join(cacheDir, `sync-${Date.now()}.zip`);

        try {
          await downloadFileAtomic({
            url: target.patchDownloadUrl,
            destFinalPath: zipDest,
            signal: abort.signal,
            onProgress: (transferred, total, speed, eta) => {
              const pct = total > 0 ? Math.min(82, Math.round((transferred / total) * 74) + 8) : 48;
              emit({
                phase: 'downloading',
                percent: pct,
                transferredBytes: transferred,
                totalBytes: total || target.changedBytes,
                speedBytesPerSec: speed,
                etaSeconds: eta,
                changedFilesCount: target.changedFilesCount,
                message: `Downloading v${target.latestVersion} from ${target.sourceLabel}...`
              });
            }
          });

          emit({
            phase: 'verifying',
            percent: 90,
            transferredBytes: target.changedBytes,
            totalBytes: target.changedBytes,
            speedBytesPerSec: 0,
            etaSeconds: 0,
            changedFilesCount: target.changedFilesCount,
            message: `Preparing v${target.latestVersion}...`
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
            message: `Updated to v${remoteManifest.version}! Restarting...`
          });

          setTimeout(() => {
            const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
            if (portableExe && fs.existsSync(portableExe)) {
              app.relaunch({ execPath: portableExe });
            } else {
              app.relaunch();
            }
            app.exit(0);
          }, 420);

          return { ok: true };
        } finally {
          try {
            fs.rmSync(zipDest, { force: true });
          } catch {
            // Ignore
          }
        }
      }

      // PATH B: Full Standalone .exe Fallback
      if (target.updateMode === 'full-standalone' && target.standaloneExeUrl) {
        const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
        const targetDir = portableDir && fs.existsSync(portableDir) ? portableDir : getUpdateCacheDir();
        const exeName =
          target.source === 'github' && this.ctx.isOwnerEdition
            ? `LANForge-Owner-${target.latestVersion}.exe`
            : `LANForge-${target.latestVersion}.exe`;
        const exePath = path.join(targetDir, exeName);

        await downloadFileAtomic({
          url: target.standaloneExeUrl,
          destFinalPath: exePath,
          signal: abort.signal,
          onProgress: (transferred, total, speed, eta) => {
            const pct = total > 0 ? Math.min(96, Math.round((transferred / total) * 96)) : 50;
            emit({
              phase: 'downloading',
              percent: pct,
              transferredBytes: transferred,
              totalBytes: total,
              speedBytesPerSec: speed,
              etaSeconds: eta,
              message: `Downloading ${exeName}...`
            });
          }
        });

        emit({
          phase: 'launching-standalone',
          percent: 100,
          transferredBytes: target.changedBytes,
          totalBytes: target.changedBytes,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          message: `Launching ${exeName}...`
        });

        const child = spawn(exePath, [], { detached: true, stdio: 'ignore' });
        child.unref();
        setTimeout(() => app.quit(), 400);
        return { ok: true };
      }

      throw new Error('Update package unavailable.');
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
        message: cancelled ? 'Update cancelled.' : msg
      });
      return { ok: false, cancelled, error: cancelled ? undefined : msg };
    } finally {
      this.activeLock = false;
      this.activeAbort = null;
    }
  }
}
