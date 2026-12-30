import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import type { LanPeerInfo, RuntimeDiagnostics, UpdateCheckResult, UserProfile } from '../shared/types';
import { getAllGames, importGamePackFromZip, removeExternalGame } from './gameRegistry';
import { assertSafeRelPath, computeDepsHash, readJsonSafe } from './hotUpdater';
import { getLocalIPv4Addresses, LanEngine } from './lanEngine';
import { PeerUpdateServer } from './peerUpdateServer';
import { getAppDataRoot, getGamesDir, loadUserProfile, saveUserProfile } from './storage';
import { LanPeerUpdater } from './updater';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lanforge-game',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

const activeRoot = process.env.LANFORGE_ACTIVE_ROOT || path.resolve(__dirname, '..', '..');
const bundledRoot = process.env.LANFORGE_BUNDLED_ROOT || activeRoot;
const bundledNodeModules =
  process.env.LANFORGE_BUNDLED_NODE_MODULES || path.join(bundledRoot, 'node_modules');
const liveDir = process.env.LANFORGE_LIVE_DIR || path.join(getAppDataRoot(), 'app-live');
const usingOverlay = process.env.LANFORGE_USING_OVERLAY === '1';

const activePkg = readJsonSafe<{ version?: string; dependencies?: Record<string, string> }>(
  path.join(activeRoot, 'package.json')
) ?? { version: '2.0.0', dependencies: {} };
const bundledPkg = readJsonSafe<{ version?: string; dependencies?: Record<string, string> }>(
  path.join(bundledRoot, 'package.json')
) ?? activePkg;

const appVersion = process.env.LANFORGE_ACTIVE_VERSION || String(activePkg.version ?? '2.1.0');
const bundledVersion = process.env.LANFORGE_BUNDLED_VERSION || String(bundledPkg.version ?? appVersion);
const depsHash = computeDepsHash(bundledPkg);
const isOwnerEdition =
  fs.existsSync(path.join(bundledRoot, 'owner.json')) || process.env.LANFORGE_OWNER_MODE === '1';

let mainWindow: BrowserWindow | null = null;
let userProfile: UserProfile = loadUserProfile();
let peerUpdateServer: PeerUpdateServer | null = null;
let lanEngine: LanEngine | null = null;
let updater: LanPeerUpdater | null = null;

// Tracks already-attempted versions in this session so a cancelled/failed auto-update doesn't loop
const attemptedAutoVersions = new Set<string>();
let deferredAutoPeer: LanPeerInfo | null = null;
let deferredAutoGitHub: UpdateCheckResult | null = null;
let autoCheckInProgress = false;
let ownerPollTimer: NodeJS.Timeout | null = null;

function sendToWindow(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

async function runAutoUpdateFromGitHub(): Promise<void> {
  if (!isOwnerEdition || !updater || updater.isBusy() || autoCheckInProgress) return;
  if (!userProfile.autoUpdateFromLan) return;

  autoCheckInProgress = true;
  try {
    const check = await updater.checkGitHubUpdate();
    if (!check.updateAvailable) return;

    const attemptKey = `github@${check.latestVersion}`;
    if (attemptedAutoVersions.has(attemptKey)) return;

    if (lanEngine?.getActiveRoom()?.status === 'playing') {
      deferredAutoGitHub = check;
      return;
    }

    attemptedAutoVersions.add(attemptKey);
    deferredAutoGitHub = null;
    await updater.downloadAndApply(check);
  } catch {
    // Fail silently; user can still click Update manually
  } finally {
    autoCheckInProgress = false;
  }
}

function flushDeferredAutoUpdates(): void {
  if (lanEngine?.getActiveRoom()?.status === 'playing') return;
  if (deferredAutoGitHub && isOwnerEdition && updater && !updater.isBusy() && !autoCheckInProgress) {
    const target = deferredAutoGitHub;
    deferredAutoGitHub = null;
    const attemptKey = `github@${target.latestVersion}`;
    if (!attemptedAutoVersions.has(attemptKey)) {
      attemptedAutoVersions.add(attemptKey);
      void updater.downloadAndApply(target);
      return;
    }
  }
  if (deferredAutoPeer) {
    const target = deferredAutoPeer;
    deferredAutoPeer = null;
    void runAutoUpdateFromPeer(target);
  }
}

async function runAutoUpdateFromPeer(peer: LanPeerInfo): Promise<void> {
  if (!updater || updater.isBusy() || autoCheckInProgress) return;
  if (!userProfile.autoUpdateFromLan) return;
  if (!peer.isNewerThanLocal || !peer.shareUpdates || peer.updatePort <= 0) return;
  if (!peer.depsCompatible && !peer.hasStandaloneExe) return;

  const attemptKey = `${peer.appVersion}@${peer.ip}`;
  if (attemptedAutoVersions.has(attemptKey)) return;

  // Defer cleanly if player is mid-match so gameplay is never interrupted!
  if (lanEngine?.getActiveRoom()?.status === 'playing') {
    deferredAutoPeer = peer;
    return;
  }

  attemptedAutoVersions.add(attemptKey);
  deferredAutoPeer = null;
  autoCheckInProgress = true;

  try {
    const check = await updater.checkPeerUpdate(peer.ip, peer.updatePort, peer.peerName);
    if (check.updateAvailable) {
      await updater.downloadAndApply(check);
    }
  } catch {
    // Fail silently; user can still click manual update if peer reconnects
  } finally {
    autoCheckInProgress = false;
  }
}

function maybeTriggerAutoPeerUpdate(peers: LanPeerInfo[]): void {
  if (!userProfile.autoUpdateFromLan || !updater || updater.isBusy() || autoCheckInProgress) return;
  const candidate = peers.find(
    (p) =>
      p.isNewerThanLocal &&
      p.shareUpdates &&
      p.updatePort > 0 &&
      (p.depsCompatible || p.hasStandaloneExe) &&
      !attemptedAutoVersions.has(`${p.appVersion}@${p.ip}`)
  );
  if (candidate) {
    void runAutoUpdateFromPeer(candidate);
  }
}

function registerCartridgeProtocol(): void {
  protocol.handle('lanforge-game', async (request) => {
    try {
      const url = new URL(request.url);
      const gameId = decodeURIComponent(url.hostname).toLowerCase();
      const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
      const safeRel = assertSafeRelPath(relPath);
      const gamesDir = getGamesDir();
      const abs = path.resolve(gamesDir, gameId, safeRel);
      const allowedRoot = path.resolve(gamesDir, gameId) + path.sep;
      if (!abs.startsWith(allowedRoot) || !fs.existsSync(abs)) {
        return new Response('Not found', { status: 404 });
      }
      const ext = path.extname(abs).toLowerCase();
      const mime: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.svg': 'image/svg+xml',
        '.webp': 'image/webp',
        '.wav': 'audio/wav',
        '.mp3': 'audio/mpeg',
        '.ogg': 'audio/ogg'
      };
      return new Response(fs.readFileSync(abs), {
        status: 200,
        headers: { 'Content-Type': mime[ext] || 'application/octet-stream' }
      });
    } catch {
      return new Response('Invalid game request', { status: 400 });
    }
  });
}

function createWindow(): void {
  const iconPath = path.join(activeRoot, 'assets', 'icon.png');
  const preloadPath = path.join(__dirname, 'preload.js');

  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#0A0B0E',
    frame: false,
    titleBarStyle: 'hidden',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://localhost:5173' : '');
  if (devServerUrl && !usingOverlay) {
    mainWindow.loadURL(devServerUrl).catch(() => {
      mainWindow?.loadURL(pathToFileURL(path.join(activeRoot, 'dist', 'index.html')).toString());
    });
  } else {
    mainWindow.loadURL(pathToFileURL(path.join(activeRoot, 'dist', 'index.html')).toString());
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc(): void {
  // Window controls
  ipcMain.handle('win:minimize', () => mainWindow?.minimize());
  ipcMain.handle('win:toggle-maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });
  ipcMain.handle('win:close', () => mainWindow?.close());

  // Profile & Backup
  ipcMain.handle('profile:get', () => userProfile);
  ipcMain.handle('profile:save', (_ev, next: UserProfile) => {
    userProfile = saveUserProfile(next);
    lanEngine?.broadcastBeacon();
    if (userProfile.autoUpdateFromLan && lanEngine) {
      maybeTriggerAutoPeerUpdate(lanEngine.getPeersSnapshot());
    }
    return userProfile;
  });
  ipcMain.handle('profile:export-backup', async () => {
    if (!mainWindow) return { ok: false };
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export LANForge Profile Backup',
      defaultPath: 'lanforge-profile-backup.json',
      filters: [{ name: 'JSON Backup', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false };
    fs.writeFileSync(
      result.filePath,
      JSON.stringify({ schema: 1, exportedAt: new Date().toISOString(), profile: userProfile }, null, 2) + '\n',
      'utf8'
    );
    return { ok: true, filePath: result.filePath };
  });
  ipcMain.handle('profile:import-backup', async () => {
    if (!mainWindow) return { ok: false, error: 'Window unavailable' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import LANForge Profile Backup',
      properties: ['openFile'],
      filters: [{ name: 'JSON Backup', extensions: ['json'] }]
    });
    if (result.canceled || result.filePaths.length === 0) return { ok: false };
    try {
      const parsed = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8')) as { profile?: UserProfile };
      if (!parsed?.profile?.displayName) {
        return { ok: false, error: 'Invalid backup file.' };
      }
      userProfile = saveUserProfile({ ...userProfile, ...parsed.profile });
      lanEngine?.broadcastBeacon();
      return { ok: true, profile: userProfile };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Games & External Packs
  ipcMain.handle('games:list', () => getAllGames());
  ipcMain.handle('games:import-pack', async () => {
    if (!mainWindow) return { ok: false, error: 'Window unavailable' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Add Game Pack (.zip)',
      properties: ['openFile'],
      filters: [{ name: 'LANForge Game Pack', extensions: ['zip'] }]
    });
    if (result.canceled || result.filePaths.length === 0) return { ok: false };
    try {
      const imported = importGamePackFromZip(result.filePaths[0]);
      lanEngine?.broadcastBeacon();
      return { ok: true, ...imported };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('games:remove-external', (_ev, gameId: string) => {
    const games = removeExternalGame(gameId);
    lanEngine?.broadcastBeacon();
    return games;
  });
  ipcMain.handle('games:open-folder', async () => {
    await shell.openPath(getGamesDir());
  });
  ipcMain.handle('games:get-cartridge-url', (_ev, gameId: string) => {
    const game = getAllGames().find((g) => g.id === gameId);
    if (!game || !game.entryPath) return null;
    const gameDir = path.join(getGamesDir(), game.id);
    const rel = path.relative(gameDir, game.entryPath).replace(/\\/g, '/');
    return `lanforge-game://${encodeURIComponent(game.id)}/${rel}`;
  });

  // LAN Engine
  ipcMain.handle('lan:get-peers', () => lanEngine?.getPeersSnapshot() ?? []);
  ipcMain.handle('lan:refresh-discovery', () => {
    lanEngine?.broadcastBeacon();
    const snapshot = lanEngine?.getPeersSnapshot() ?? [];
    maybeTriggerAutoPeerUpdate(snapshot);
    return snapshot;
  });
  ipcMain.handle('lan:get-active-room', () => lanEngine?.getActiveRoom() ?? null);
  ipcMain.handle(
    'lan:host-room',
    (_ev, params: { roomName?: string; gameId: string; mode?: string; maxPlayers?: number }) =>
      lanEngine!.hostNewRoom(params)
  );
  ipcMain.handle('lan:join-room', (_ev, hostIp: string, wsPort: number) =>
    lanEngine!.joinRoom(hostIp, wsPort)
  );
  ipcMain.handle('lan:leave-room', () => {
    lanEngine?.leaveOrCloseRoom();
    flushDeferredAutoUpdates();
  });
  ipcMain.handle(
    'lan:host-update-config',
    (
      _ev,
      patch: {
        gameId?: string;
        mode?: string;
        maxPlayers?: number;
        roomName?: string;
        settings?: Record<string, string | number | boolean>;
      }
    ) => lanEngine?.hostUpdateConfig(patch) ?? null
  );
  ipcMain.handle('lan:host-add-bot', () => lanEngine?.hostAddBot() ?? null);
  ipcMain.handle('lan:host-remove-player', (_ev, playerId: string) =>
    lanEngine?.hostRemovePlayer(playerId) ?? null
  );
  ipcMain.handle('lan:host-set-player-team', (_ev, playerId: string, team: 'A' | 'B' | 'FFA') =>
    lanEngine?.hostSetPlayerTeam(playerId, team) ?? null
  );
  ipcMain.handle('lan:host-set-status', (_ev, status: 'lobby' | 'playing') => {
    const next = lanEngine?.hostSetStatus(status) ?? null;
    if (status === 'lobby') {
      flushDeferredAutoUpdates();
    }
    return next;
  });
  ipcMain.handle('lan:toggle-ready', () => lanEngine?.toggleSelfReady());
  ipcMain.handle('lan:set-team', (_ev, team: 'A' | 'B' | 'FFA') => lanEngine?.setSelfTeam(team));
  ipcMain.handle('lan:send-chat', (_ev, text: string) => lanEngine?.sendChat(text));
  ipcMain.handle('lan:send-game-packet', (_ev, payload: unknown) => lanEngine?.sendGamePacket(payload));

  // Updater (Friends = Pure LAN P2P; Owner Edition = GitHub + LAN P2P)
  ipcMain.handle('updates:diagnostics', (): RuntimeDiagnostics => ({
    appVersion,
    bundledVersion,
    isPackaged: app.isPackaged,
    isOwnerEdition,
    usingHotOverlay: usingOverlay,
    localIps: getLocalIPv4Addresses().map((n) => n.address),
    updateServerPort: peerUpdateServer?.getPort() ?? 0,
    peerUpdatesServedCount: peerUpdateServer?.getServedCount() ?? 0,
    shareUpdatesOnLan: userProfile.shareUpdatesOnLan,
    autoUpdateFromLan: userProfile.autoUpdateFromLan
  }));
  ipcMain.handle('updates:check-github', () => updater!.checkGitHubUpdate());
  ipcMain.handle('updates:check-peer', (_ev, peerIp: string, peerPort: number, peerName: string) =>
    updater!.checkPeerUpdate(peerIp, peerPort, peerName)
  );
  ipcMain.handle('updates:apply', (_ev, target: UpdateCheckResult) => updater!.downloadAndApply(target));
  ipcMain.handle('updates:cancel', () => updater!.cancelActiveUpdate());
}

app.whenReady().then(async () => {
  registerCartridgeProtocol();

  peerUpdateServer = new PeerUpdateServer({
    activeRoot,
    appVersion,
    depsHash,
    isOwnerEdition,
    getPeerName: () => userProfile.displayName,
    isSharingEnabled: () => userProfile.shareUpdatesOnLan
  });
  await peerUpdateServer.start();

  updater = new LanPeerUpdater({
    activeRoot,
    liveDir,
    bundledNodeModules,
    appVersion,
    depsHash,
    isOwnerEdition,
    emitProgress: (ev) => sendToWindow('updates:progress', ev)
  });

  lanEngine = new LanEngine({
    appVersion,
    depsHash,
    getProfile: () => userProfile,
    getGames: () => getAllGames(),
    getUpdatePort: () => peerUpdateServer?.getPort() ?? 0,
    hasStandaloneExe: () => peerUpdateServer?.hasStandaloneExe() ?? false,
    onPeersUpdated: (peers) => {
      sendToWindow('lan:peers-updated', peers);
      maybeTriggerAutoPeerUpdate(peers);
    },
    onRoomUpdated: (room) => {
      sendToWindow('lan:room-updated', room);
      if (!room || room.status === 'lobby') {
        flushDeferredAutoUpdates();
      }
    },
    onGamePacket: (packet) => sendToWindow('lan:game-packet', packet)
  });
  await lanEngine.startDiscovery();

  registerIpc();
  createWindow();

  // Owner Edition: automatically check & apply new GitHub Releases on startup and every 5 minutes
  if (isOwnerEdition) {
    setTimeout(() => {
      void runAutoUpdateFromGitHub();
    }, 2600);
    ownerPollTimer = setInterval(() => {
      void runAutoUpdateFromGitHub();
    }, 5 * 60 * 1000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (ownerPollTimer) {
    clearInterval(ownerPollTimer);
    ownerPollTimer = null;
  }
  lanEngine?.shutdown();
  peerUpdateServer?.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
