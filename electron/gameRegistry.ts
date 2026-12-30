import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { BUILT_IN_GAME_SLOTS } from '../shared/catalog';
import type { ExternalGameManifest, GameCategory, GameDefinition } from '../shared/types';
import { assertSafeRelPath, readJsonSafe } from './hotUpdater';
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
  custom: 'Added Game'
};

function sanitizeGameId(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!clean || clean.length < 2) {
    throw new Error('Game pack requires a valid id.');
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
        code: 'NEW',
        title: String(manifest.title).slice(0, 48),
        category: cat,
        categoryLabel: CATEGORY_LABELS[cat],
        slogan: String(manifest.slogan || 'CUSTOM LAN GAME').toUpperCase().slice(0, 64),
        edition: 'PLAYABLE • ADDED',
        pace: String(manifest.pace || 'CUSTOM PACE'),
        accent: manifest.accent || '#38BDF8',
        accent2: manifest.accent2 || '#34D399',
        minPlayers: Math.max(1, Math.min(10, Number(manifest.minPlayers ?? 1))),
        maxPlayers: Math.max(1, Math.min(10, Number(manifest.maxPlayers ?? 10))),
        pitch: String(manifest.pitch || 'Custom LAN game ready to play with 1–10 players over Wi-Fi.'),
        soloSummary: String(manifest.soloSummary || 'Supports solo play.'),
        multiSummary: String(manifest.multiSummary || 'Supports 2–10 players over same Wi-Fi.'),
        highlights:
          Array.isArray(manifest.highlights) && manifest.highlights.length > 0
            ? manifest.highlights.slice(0, 4)
            : ['1–10P Wi-Fi Ready'],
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
      // Skip invalid pack
    }
  }
  return externals;
}

export function getAllGames(): GameDefinition[] {
  const externals = scanExternalGames();
  const byId = new Map<string, GameDefinition>();

  for (const slot of BUILT_IN_GAME_SLOTS) {
    byId.set(slot.id, { ...slot });
  }

  for (const ext of externals) {
    const existing = byId.get(ext.id);
    if (existing) {
      byId.set(ext.id, {
        ...existing,
        moduleStatus: 'external',
        version: ext.version,
        author: ext.author || existing.author,
        entryPath: ext.entryPath,
        edition: 'PLAYABLE • CUSTOM'
      });
    } else {
      byId.set(ext.id, ext);
    }
  }

  return Array.from(byId.values());
}

export function importGamePackFromZip(
  zipFilePath: string
): { game: GameDefinition; games: GameDefinition[] } {
  const zip = new AdmZip(zipFilePath);
  const entries = zip.getEntries();

  const manifestEntry = entries.find(
    (e) =>
      !e.isDirectory &&
      path.posix.basename(e.entryName.replace(/\\/g, '/')) === 'lanforge-game.json'
  );
  if (!manifestEntry) {
    throw new Error('Zip file does not contain a lanforge-game.json file.');
  }

  const manifestRelDir = path.posix.dirname(manifestEntry.entryName.replace(/\\/g, '/'));
  const stripPrefix = manifestRelDir === '.' ? '' : `${manifestRelDir}/`;

  const manifest = JSON.parse(manifestEntry.getData().toString('utf8')) as ExternalGameManifest;
  if (!manifest.id || !manifest.title || !manifest.entryHtml) {
    throw new Error('Game pack manifest must include id, title, and entryHtml.');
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
      throw new Error(`Entry file "${manifest.entryHtml}" not found in game pack.`);
    }

    fs.rmSync(destDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, destDir);

    const games = getAllGames();
    const installed = games.find((g) => g.id === safeId);
    if (!installed) {
      throw new Error('Game pack installed but could not be loaded.');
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
