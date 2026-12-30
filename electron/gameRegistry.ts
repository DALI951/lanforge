import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { BUILT_IN_GAME_SLOTS } from '../shared/catalog';
import type { ExternalGameManifest, GameCategory, GameDefinition } from '../shared/types';
import { assertSafeRelPath, readJsonSafe, writeFileAtomic } from './hotUpdater';
import { getGamesDir } from './storage';

const ALLOWED_CATEGORIES: Set<GameCategory> = new Set([
  'action',
  'racing',
  'coop',
  'party',
  'strategy',
  'custom'
]);

const CATEGORY_LABELS: Record<GameCategory, string> = {
  action: 'Action & Arena',
  racing: 'Racing & Arcade',
  coop: 'Co-op Adventure',
  party: 'Stealth & Party',
  strategy: 'Strategy & Competitive',
  custom: 'Custom Cartridge'
};

function sanitizeGameId(raw: string): string {
  const clean = raw.toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!clean || clean.length < 2) {
    throw new Error('Game manifest requires a valid id (letters, numbers, dashes).');
  }
  return clean.slice(0, 48);
}

export function scanExternalGames(): GameDefinition[] {
  const gamesDir = getGamesDir();
  if (!fs.existsSync(gamesDir)) return [];

  const externals: GameDefinition[] = [];
  for (const entry of fs.readdirSync(gamesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(gamesDir, entry.name);
    const manifestPath = path.join(folder, 'lanforge-game.json');
    const manifest = readJsonSafe<ExternalGameManifest>(manifestPath);
    if (!manifest || !manifest.id || !manifest.title || !manifest.entryHtml) continue;

    try {
      const safeEntry = assertSafeRelPath(manifest.entryHtml);
      const entryAbs = path.join(folder, safeEntry);
      if (!fs.existsSync(entryAbs)) continue;

      const cat: GameCategory =
        manifest.category && ALLOWED_CATEGORIES.has(manifest.category)
          ? manifest.category
          : 'custom';
      const modes =
        Array.isArray(manifest.modes) && manifest.modes.length > 0
          ? manifest.modes.slice(0, 8)
          : ['Standard LAN'];

      externals.push({
        id: sanitizeGameId(manifest.id),
        code: 'EXT',
        title: String(manifest.title).slice(0, 48),
        category: cat,
        categoryLabel: CATEGORY_LABELS[cat],
        slogan: String(manifest.slogan || 'EXTERNAL LANFORGE CARTRIDGE').toUpperCase().slice(0, 64),
        edition: 'INSTALLED GAME PACK',
        pace: String(manifest.pace || 'CUSTOM PACE'),
        accent: manifest.accent || '#38BDF8',
        accent2: manifest.accent2 || '#34D399',
        minPlayers: Math.max(1, Math.min(10, Number(manifest.minPlayers ?? 1))),
        maxPlayers: Math.max(1, Math.min(10, Number(manifest.maxPlayers ?? 10))),
        pitch: String(manifest.pitch || 'Installed external LANForge game module ready to launch with 1–10 players.'),
        soloSummary: String(manifest.soloSummary || 'Supports solo / bot play.'),
        multiSummary: String(manifest.multiSummary || 'Supports 2–10 players over same Wi-Fi LAN.'),
        highlights:
          Array.isArray(manifest.highlights) && manifest.highlights.length > 0
            ? manifest.highlights.slice(0, 4)
            : ['Drop-In Game Cartridge', '1–10P LAN Bridge Ready'],
        modes,
        defaultMode: modes[0],
        settingsSchema: [],
        moduleStatus: 'external',
        version: String(manifest.version || '1.0.0'),
        author: String(manifest.author || 'Community'),
        entryPath: entryAbs,
        rendererKey: 'custom'
      });
    } catch {
      // Skip malformed cartridge safely
    }
  }
  return externals;
}

export function getAllGames(): GameDefinition[] {
  const externals = scanExternalGames();
  const byId = new Map<string, GameDefinition>();

  // Start with the 12 core slots
  for (const slot of BUILT_IN_GAME_SLOTS) {
    byId.set(slot.id, { ...slot });
  }

  // External cartridge can either upgrade one of the 12 slots OR register a brand new game!
  for (const ext of externals) {
    const existing = byId.get(ext.id);
    if (existing) {
      byId.set(ext.id, {
        ...existing,
        moduleStatus: 'external',
        version: ext.version,
        author: ext.author || existing.author,
        entryPath: ext.entryPath,
        edition: 'INSTALLED MODULE'
      });
    } else {
      byId.set(ext.id, ext);
    }
  }

  return Array.from(byId.values());
}

export function importGamePackFromZip(zipFilePath: string): { game: GameDefinition; games: GameDefinition[] } {
  const zip = new AdmZip(zipFilePath);
  const entries = zip.getEntries();

  // Locate lanforge-game.json (either at root or inside one top-level folder)
  const manifestEntry = entries.find(
    (e) => !e.isDirectory && path.posix.basename(e.entryName.replace(/\\/g, '/')) === 'lanforge-game.json'
  );
  if (!manifestEntry) {
    throw new Error('Zip archive does not contain a lanforge-game.json manifest.');
  }

  const manifestRelDir = path.posix.dirname(manifestEntry.entryName.replace(/\\/g, '/'));
  const stripPrefix = manifestRelDir === '.' ? '' : `${manifestRelDir}/`;

  const manifest = JSON.parse(manifestEntry.getData().toString('utf8')) as ExternalGameManifest;
  if (!manifest.id || !manifest.title || !manifest.entryHtml) {
    throw new Error('lanforge-game.json must include id, title, and entryHtml.');
  }

  const safeId = sanitizeGameId(manifest.id);
  const destDir = path.join(getGamesDir(), safeId);
  const stagingDir = path.join(getGamesDir(), `.staging-${safeId}-${Date.now()}`);
  fs.mkdirSync(stagingDir, { recursive: true });

  try {
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const norm = entry.entryName.replace(/\\/g, '/');
      if (stripPrefix && !norm.startsWith(stripPrefix)) continue;
      const rel = stripPrefix ? norm.slice(stripPrefix.length) : norm;
      const safeRel = assertSafeRelPath(rel);
      const outAbs = path.join(stagingDir, safeRel);
      fs.mkdirSync(path.dirname(outAbs), { recursive: true });
      fs.writeFileSync(outAbs, entry.getData());
    }

    const entryFileAbs = path.join(stagingDir, assertSafeRelPath(manifest.entryHtml));
    if (!fs.existsSync(entryFileAbs)) {
      throw new Error(`Entry HTML "${manifest.entryHtml}" was not found inside the game pack.`);
    }

    fs.rmSync(destDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, destDir);

    const games = getAllGames();
    const installed = games.find((g) => g.id === safeId);
    if (!installed) {
      throw new Error('Game pack installed but failed validation.');
    }
    return { game: installed, games };
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

export function removeExternalGame(gameId: string): GameDefinition[] {
  const safeId = sanitizeGameId(gameId);
  const folder = path.join(getGamesDir(), safeId);
  if (fs.existsSync(folder)) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  return getAllGames();
}

export function installStarterSdkTemplateGame(): { game: GameDefinition; games: GameDefinition[] } {
  const id = '99-lanforge-sdk-sandbox';
  const dir = path.join(getGamesDir(), id);
  fs.mkdirSync(dir, { recursive: true });

  const manifest: ExternalGameManifest = {
    id,
    title: 'LANForge SDK Echo Sandbox',
    version: '1.0.0',
    author: 'LANForge SDK',
    category: 'custom',
    slogan: 'PROOF-OF-CONCEPT DROP-IN CARTRIDGE.',
    pitch: 'A lightweight drop-in external game cartridge demonstrating how new games plug directly into LANForge lobbies and sync live WebSocket signals across all connected Wi-Fi PCs.',
    pace: 'LIVE SDK TEST',
    accent: '#34D399',
    accent2: '#38BDF8',
    minPlayers: 1,
    maxPlayers: 10,
    modes: ['Echo Sync Test'],
    highlights: ['External Cartridge Loader', 'Real-Time LAN Broadcast', 'Zero Reinstall Required'],
    entryHtml: 'index.html'
  };

  const sampleHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { margin:0; background:#070C17; color:#F4F7FE; font-family:system-ui,sans-serif; display:grid; place-items:center; min-height:100vh; }
    .card { width:min(560px,92vw); background:#111829; border:1px solid rgba(56,189,248,0.35); border-radius:18px; padding:24px; text-align:center; }
    h1 { margin:0 0 8px; font-size:1.5rem; }
    p { color:#A5B4CC; font-size:0.92rem; margin:0 0 18px; }
    button { background:#34D399; color:#041A10; border:0; border-radius:10px; padding:11px 18px; font-weight:800; cursor:pointer; }
    #log { margin-top:16px; text-align:left; font-family:monospace; font-size:0.8rem; background:#080D18; border-radius:10px; padding:12px; max-height:170px; overflow:auto; color:#7DD3FC; }
  </style>
</head>
<body>
  <div class="card">
    <h1>LANForge External Cartridge Ready</h1>
    <p>This module was dynamically loaded from <code>%LOCALAPPDATA%\\LANForge\\games</code>. Click below to broadcast a real LAN game packet to every player in this room.</p>
    <button id="pingBtn">Send LAN Pulse Packet</button>
    <div id="log">Waiting for LANForge Bridge handshake...</div>
  </div>
  <script>
    const logEl = document.getElementById('log');
    const log = (msg) => { logEl.textContent = new Date().toLocaleTimeString() + '  ' + msg + '\\n' + logEl.textContent; };
    window.addEventListener('message', (ev) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'lanforge:init') {
        log('Connected as ' + msg.selfName + ' (' + (msg.isHost ? 'HOST' : 'CLIENT') + ') • Players: ' + msg.players.length);
      } else if (msg.type === 'lanforge:game-packet') {
        log('Received LAN packet from ' + msg.fromName + ': ' + JSON.stringify(msg.payload));
      }
    });
    document.getElementById('pingBtn').addEventListener('click', () => {
      window.parent.postMessage({ type: 'lanforge:send-game-packet', payload: { action: 'pulse', power: Math.floor(Math.random() * 100) } }, '*');
      log('Sent pulse packet over LAN WebSocket.');
    });
    window.parent.postMessage({ type: 'lanforge:ready' }, '*');
  </script>
</body>
</html>`;

  writeFileAtomic(path.join(dir, 'lanforge-game.json'), JSON.stringify(manifest, null, 2) + '\n');
  writeFileAtomic(path.join(dir, 'index.html'), sampleHtml);

  const games = getAllGames();
  const game = games.find((g) => g.id === id)!;
  return { game, games };
}

export function loadGamePromptContent(activeRoot: string, promptFile: string): string {
  const safe = assertSafeRelPath(promptFile);
  const candidates = [
    path.join(activeRoot, 'assets', 'game-prompts', safe),
    path.join(activeRoot, 'game-prompts', safe)
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, 'utf8');
    }
  }
  return `# Prompt not found\nExpected file: ${safe}`;
}
