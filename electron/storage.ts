import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { UserProfile } from '../shared/types';
import { readJsonSafe, writeFileAtomic } from './hotUpdater';

const AVATAR_COLORS = [
  '#38BDF8',
  '#F59E0B',
  '#F43F5E',
  '#34D399',
  '#A78BFA',
  '#FB923C',
  '#22D3EE',
  '#F472B6'
];

export function getAppDataRoot(): string {
  const localAppData =
    process.env.LOCALAPPDATA ||
    (process.platform === 'win32'
      ? path.join(os.homedir(), 'AppData', 'Local')
      : path.join(os.homedir(), '.local', 'share'));
  const dir = path.join(localAppData, 'LANForge');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getGamesDir(): string {
  const dir = path.join(getAppDataRoot(), 'games');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getUpdateCacheDir(): string {
  const dir = path.join(getAppDataRoot(), 'update-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getBackupsDir(): string {
  const dir = path.join(getAppDataRoot(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function defaultProfile(): UserProfile {
  const hostShort = (os.hostname() || 'Player').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'Player';
  const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  return {
    playerId: crypto.randomUUID(),
    displayName: hostShort,
    hasSetName: false,
    avatarColor: color,
    avatarBadge: hostShort.slice(0, 2).toUpperCase(),
    shareUpdatesOnLan: true,
    autoUpdateFromLan: true,
    preferredRoomName: `${hostShort}'s LAN Party`,
    reducedMotion: false
  };
}

export function loadUserProfile(): UserProfile {
  const profilePath = path.join(getAppDataRoot(), 'profile.json');
  const backupPath = path.join(getBackupsDir(), 'profile.backup.json');

  const loaded = readJsonSafe<Partial<UserProfile>>(profilePath) ?? readJsonSafe<Partial<UserProfile>>(backupPath);
  const base = defaultProfile();
  const merged: UserProfile = {
    ...base,
    ...loaded,
    playerId: loaded?.playerId || base.playerId,
    displayName: (loaded?.displayName || base.displayName).trim().slice(0, 20),
    hasSetName: Boolean(loaded?.hasSetName),
    avatarBadge: ((loaded?.displayName || base.displayName).trim().slice(0, 2) || 'LF').toUpperCase()
  };

  if (!fs.existsSync(profilePath)) {
    saveUserProfile(merged);
  }
  return merged;
}

export function saveUserProfile(profile: UserProfile): UserProfile {
  const cleanName = (profile.displayName || 'Player').trim().slice(0, 20) || 'Player';
  const sanitized: UserProfile = {
    ...profile,
    displayName: cleanName,
    hasSetName: Boolean(profile.hasSetName),
    avatarBadge: (cleanName.slice(0, 2) || 'PL').toUpperCase(),
    preferredRoomName: (profile.preferredRoomName || `${cleanName}'s Room`).trim().slice(0, 32) || `${cleanName}'s Room`
  };
  const json = JSON.stringify(sanitized, null, 2) + '\n';
  writeFileAtomic(path.join(getAppDataRoot(), 'profile.json'), json);
  writeFileAtomic(path.join(getBackupsDir(), 'profile.backup.json'), json);
  return sanitized;
}
