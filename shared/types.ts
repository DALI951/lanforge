export type GameCategory = 'action' | 'racing' | 'coop' | 'party' | 'strategy' | 'custom';

export type GameModuleStatus = 'slot' | 'builtin' | 'external';

export interface GameSettingSpec {
  key: string;
  label: string;
  type: 'select' | 'number' | 'toggle';
  options?: string[];
  min?: number;
  max?: number;
  defaultValue: string | number | boolean;
}

export interface GameDefinition {
  id: string;
  code: string;
  title: string;
  category: GameCategory;
  categoryLabel: string;
  slogan: string;
  edition: string;
  pace: string;
  accent: string;
  accent2: string;
  minPlayers: number;
  maxPlayers: number;
  pitch: string;
  soloSummary: string;
  multiSummary: string;
  highlights: string[];
  modes: string[];
  defaultMode: string;
  settingsSchema: GameSettingSpec[];
  moduleStatus: GameModuleStatus;
  version: string;
  author?: string;
  entryPath?: string; // For external drop-in game cartridges
  rendererKey: string;
}

export interface UserProfile {
  playerId: string;
  displayName: string;
  hasSetName: boolean;
  avatarColor: string;
  avatarBadge: string;
  shareUpdatesOnLan: boolean;
  autoUpdateFromLan: boolean;
  autoUpdateFromGitHub?: boolean;
  preferredRoomName: string;
  reducedMotion: boolean;
}

export interface DiscoveredRoomInfo {
  roomId: string;
  roomName: string;
  hostPeerId: string;
  hostName: string;
  hostIp: string;
  wsPort: number;
  gameId: string;
  gameTitle: string;
  mode: string;
  playerCount: number;
  botCount: number;
  maxPlayers: number;
  status: 'lobby' | 'playing';
  disconnectedPlayerIds?: string[];
  appVersion: string;
  depsHash: string;
  updatePort: number;
  canServeUpdate: boolean;
}

export interface LanPeerInfo {
  peerId: string;
  peerName: string;
  ip: string;
  appVersion: string;
  depsHash: string;
  updatePort: number;
  shareUpdates: boolean;
  hasStandaloneExe: boolean;
  installedGameIds: string[];
  hostedRoom: DiscoveredRoomInfo | null;
  lastSeen: number;
  isSelf: boolean;
  isNewerThanLocal: boolean;
  depsCompatible: boolean;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  avatarColor: string;
  avatarBadge: string;
  isHost: boolean;
  isBot: boolean;
  ready: boolean;
  team: 'A' | 'B' | 'FFA';
  pingMs: number;
  appVersion: string;
  connectedAt: number;
  disconnected?: boolean;
}

export interface LobbyChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface ActiveRoomState {
  roomId: string;
  roomName: string;
  hostIp: string;
  wsPort: number;
  isHost: boolean;
  selfPlayerId: string;
  gameId: string;
  mode: string;
  maxPlayers: number;
  status: 'lobby' | 'playing';
  settings: Record<string, string | number | boolean>;
  players: LobbyPlayer[];
  chat: LobbyChatMessage[];
  startedAt: number | null;
}

export interface DeltaManifestFile {
  sha256: string;
  size: number;
}

export interface DeltaManifest {
  schema: number;
  version: string;
  depsHash: string;
  generatedAt: string;
  fileCount: number;
  totalRawBytes: number;
  files: Record<string, DeltaManifestFile>;
}

export interface UpdateCheckResult {
  source: 'peer' | 'github';
  sourceLabel: string;
  peerIp?: string;
  peerPort?: number;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  updateMode: 'hot-delta' | 'full-standalone' | 'none';
  localDepsHash: string;
  remoteDepsHash?: string;
  changedFilesCount: number;
  changedBytes: number;
  patchDownloadUrl?: string;
  manifestUrl?: string;
  standaloneExeUrl?: string;
  releaseNotes?: string;
  error?: string;
}

export interface UpdateProgressEvent {
  phase:
    | 'idle'
    | 'checking'
    | 'downloading'
    | 'verifying'
    | 'applying'
    | 'launching-standalone'
    | 'restarting'
    | 'error'
    | 'cancelled';
  source: 'peer' | 'github';
  sourceLabel: string;
  percent: number;
  transferredBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  changedFilesCount?: number;
  message: string;
}

export interface RuntimeDiagnostics {
  appVersion: string;
  bundledVersion: string;
  isPackaged: boolean;
  isOwnerEdition: boolean;
  usingHotOverlay: boolean;
  localIps: string[];
  updateServerPort: number;
  peerUpdatesServedCount: number;
  shareUpdatesOnLan: boolean;
  autoUpdateFromLan: boolean;
}

export interface ExternalGameManifest {
  id: string;
  title: string;
  version: string;
  author?: string;
  category?: GameCategory;
  slogan?: string;
  pitch?: string;
  pace?: string;
  accent?: string;
  accent2?: string;
  minPlayers?: number;
  maxPlayers?: number;
  modes?: string[];
  highlights?: string[];
  soloSummary?: string;
  multiSummary?: string;
  entryHtml: string;
}
