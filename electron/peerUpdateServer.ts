import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { DeltaManifest } from '../shared/types';
import {
  assertSafeRelPath,
  buildHotPatchArchiveFromRoot,
  readJsonSafe,
  walkFilesRecursive
} from './hotUpdater';
import { getGamesDir, getUpdateCacheDir } from './storage';

export interface PeerUpdateServerConfig {
  activeRoot: string;
  appVersion: string;
  depsHash: string;
  getPeerName: () => string;
  isSharingEnabled: () => boolean;
}

export class PeerUpdateServer {
  private server: http.Server | null = null;
  private port = 0;
  private servedCount = 0;
  private cachedManifest: DeltaManifest | null = null;
  private cachedZipPath: string | null = null;
  private buildingPromise: Promise<{ manifest: DeltaManifest; zipPath: string }> | null = null;

  constructor(private readonly cfg: PeerUpdateServerConfig) {}

  getPort(): number {
    return this.port;
  }

  getServedCount(): number {
    return this.servedCount;
  }

  private async ensureCachedPatch(): Promise<{ manifest: DeltaManifest; zipPath: string }> {
    const cacheDir = getUpdateCacheDir();
    const safeVer = this.cfg.appVersion.replace(/[^a-zA-Z0-9._-]/g, '_');
    const zipPath = path.join(cacheDir, `lanforge-hot-patch-${safeVer}.zip`);
    const manifestPath = path.join(cacheDir, `delta-manifest-${safeVer}.json`);

    if (this.cachedManifest && this.cachedZipPath && fs.existsSync(this.cachedZipPath)) {
      return { manifest: this.cachedManifest, zipPath: this.cachedZipPath };
    }

    // Reuse cached disk artifacts if they match current version & depsHash
    const existingManifest = readJsonSafe<DeltaManifest>(manifestPath);
    if (
      existingManifest &&
      existingManifest.version === this.cfg.appVersion &&
      existingManifest.depsHash === this.cfg.depsHash &&
      fs.existsSync(zipPath)
    ) {
      this.cachedManifest = existingManifest;
      this.cachedZipPath = zipPath;
      return { manifest: existingManifest, zipPath };
    }

    // Single-flight pack so concurrent LAN peers wait on one archive build
    if (!this.buildingPromise) {
      this.buildingPromise = Promise.resolve().then(() => {
        const manifest = buildHotPatchArchiveFromRoot({
          sourceRoot: this.cfg.activeRoot,
          outZipPath: zipPath,
          outManifestPath: manifestPath
        });
        this.cachedManifest = manifest;
        this.cachedZipPath = zipPath;
        return { manifest, zipPath };
      }).finally(() => {
        this.buildingPromise = null;
      });
    }

    return this.buildingPromise;
  }

  async start(): Promise<number> {
    if (this.server) return this.port;

    this.server = http.createServer(async (req, res) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        if (!this.cfg.isSharingEnabled()) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Peer update sharing is disabled on this PC.' }));
          return;
        }

        const url = new URL(req.url || '/', 'http://127.0.0.1');
        if (url.pathname === '/lan-update/info') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              version: this.cfg.appVersion,
              depsHash: this.cfg.depsHash,
              peerName: this.cfg.getPeerName(),
              shareUpdates: true
            })
          );
          return;
        }

        if (url.pathname === '/lan-update/manifest') {
          const { manifest } = await this.ensureCachedPatch();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(manifest));
          return;
        }

        if (url.pathname === '/lan-update/patch.zip') {
          const { zipPath } = await this.ensureCachedPatch();
          const stat = fs.statSync(zipPath);
          this.servedCount++;
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Length': String(stat.size),
            'X-LANForge-Version': this.cfg.appVersion
          });
          fs.createReadStream(zipPath).pipe(res);
          return;
        }

        // Serve installed external game cartridge packs over LAN to peers
        const gameMatch = url.pathname.match(/^\/lan-update\/games\/([a-z0-9_-]+)\.zip$/i);
        if (gameMatch) {
          const gameId = gameMatch[1].toLowerCase();
          const gameFolder = path.join(getGamesDir(), gameId);
          if (!fs.existsSync(path.join(gameFolder, 'lanforge-game.json'))) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Game cartridge not installed on this peer.' }));
            return;
          }
          const zip = new AdmZip();
          for (const rel of walkFilesRecursive(gameFolder)) {
            const safeRel = assertSafeRelPath(rel);
            zip.addFile(safeRel, fs.readFileSync(path.join(gameFolder, safeRel)));
          }
          const buf = zip.toBuffer();
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Length': String(buf.length)
          });
          res.end(buf);
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(0, '0.0.0.0', () => {
        const addr = this.server!.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
        }
        resolve();
      });
    });

    return this.port;
  }

  stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
      this.port = 0;
    }
  }
}
