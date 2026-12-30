import { contextBridge, ipcRenderer } from 'electron';
import type {
  ActiveRoomState,
  GameDefinition,
  LanPeerInfo,
  RuntimeDiagnostics,
  UpdateCheckResult,
  UpdateProgressEvent,
  UserProfile
} from '../shared/types';

export interface LanForgeApi {
  windowControls: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
  };
  profile: {
    get: () => Promise<UserProfile>;
    save: (profile: UserProfile) => Promise<UserProfile>;
    exportBackup: () => Promise<{ ok: boolean; filePath?: string }>;
    importBackup: () => Promise<{ ok: boolean; profile?: UserProfile; error?: string }>;
  };
  games: {
    list: () => Promise<GameDefinition[]>;
    importPack: () => Promise<{ ok: boolean; game?: GameDefinition; games?: GameDefinition[]; error?: string }>;
    installStarterTemplate: () => Promise<{ ok: boolean; game?: GameDefinition; games?: GameDefinition[]; error?: string }>;
    removeExternal: (gameId: string) => Promise<GameDefinition[]>;
    openGamesFolder: () => Promise<void>;
    getPrompt: (promptFile: string) => Promise<string>;
    getCartridgeUrl: (gameId: string) => Promise<string | null>;
  };
  lan: {
    getPeers: () => Promise<LanPeerInfo[]>;
    refreshDiscovery: () => Promise<LanPeerInfo[]>;
    getActiveRoom: () => Promise<ActiveRoomState | null>;
    hostRoom: (params: {
      roomName?: string;
      gameId: string;
      mode?: string;
      maxPlayers?: number;
    }) => Promise<ActiveRoomState>;
    joinRoom: (hostIp: string, wsPort: number) => Promise<ActiveRoomState>;
    leaveRoom: () => Promise<void>;
    hostUpdateConfig: (patch: {
      gameId?: string;
      mode?: string;
      maxPlayers?: number;
      roomName?: string;
      settings?: Record<string, string | number | boolean>;
    }) => Promise<ActiveRoomState | null>;
    hostAddBot: () => Promise<ActiveRoomState | null>;
    hostRemovePlayer: (playerId: string) => Promise<ActiveRoomState | null>;
    hostSetStatus: (status: 'lobby' | 'playing') => Promise<ActiveRoomState | null>;
    toggleReady: () => Promise<void>;
    setTeam: (team: 'A' | 'B' | 'FFA') => Promise<void>;
    sendChat: (text: string) => Promise<void>;
    sendGamePacket: (payload: unknown) => Promise<void>;
    onPeersUpdated: (cb: (peers: LanPeerInfo[]) => void) => () => void;
    onRoomUpdated: (cb: (room: ActiveRoomState | null) => void) => () => void;
    onGamePacket: (cb: (packet: { fromId: string; fromName: string; payload: unknown }) => void) => () => void;
  };
  updates: {
    getDiagnostics: () => Promise<RuntimeDiagnostics>;
    checkGitHub: () => Promise<UpdateCheckResult>;
    checkPeer: (peerIp: string, peerPort: number, peerName: string) => Promise<UpdateCheckResult>;
    applyUpdate: (target: UpdateCheckResult) => Promise<{ ok: boolean; error?: string; cancelled?: boolean }>;
    cancelUpdate: () => Promise<boolean>;
    onProgress: (cb: (ev: UpdateProgressEvent) => void) => () => void;
  };
}

const api: LanForgeApi = {
  windowControls: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('win:toggle-maximize'),
    close: () => ipcRenderer.invoke('win:close')
  },
  profile: {
    get: () => ipcRenderer.invoke('profile:get'),
    save: (profile) => ipcRenderer.invoke('profile:save', profile),
    exportBackup: () => ipcRenderer.invoke('profile:export-backup'),
    importBackup: () => ipcRenderer.invoke('profile:import-backup')
  },
  games: {
    list: () => ipcRenderer.invoke('games:list'),
    importPack: () => ipcRenderer.invoke('games:import-pack'),
    installStarterTemplate: () => ipcRenderer.invoke('games:install-starter'),
    removeExternal: (gameId) => ipcRenderer.invoke('games:remove-external', gameId),
    openGamesFolder: () => ipcRenderer.invoke('games:open-folder'),
    getPrompt: (promptFile) => ipcRenderer.invoke('games:get-prompt', promptFile),
    getCartridgeUrl: (gameId) => ipcRenderer.invoke('games:get-cartridge-url', gameId)
  },
  lan: {
    getPeers: () => ipcRenderer.invoke('lan:get-peers'),
    refreshDiscovery: () => ipcRenderer.invoke('lan:refresh-discovery'),
    getActiveRoom: () => ipcRenderer.invoke('lan:get-active-room'),
    hostRoom: (params) => ipcRenderer.invoke('lan:host-room', params),
    joinRoom: (hostIp, wsPort) => ipcRenderer.invoke('lan:join-room', hostIp, wsPort),
    leaveRoom: () => ipcRenderer.invoke('lan:leave-room'),
    hostUpdateConfig: (patch) => ipcRenderer.invoke('lan:host-update-config', patch),
    hostAddBot: () => ipcRenderer.invoke('lan:host-add-bot'),
    hostRemovePlayer: (playerId) => ipcRenderer.invoke('lan:host-remove-player', playerId),
    hostSetStatus: (status) => ipcRenderer.invoke('lan:host-set-status', status),
    toggleReady: () => ipcRenderer.invoke('lan:toggle-ready'),
    setTeam: (team) => ipcRenderer.invoke('lan:set-team', team),
    sendChat: (text) => ipcRenderer.invoke('lan:send-chat', text),
    sendGamePacket: (payload) => ipcRenderer.invoke('lan:send-game-packet', payload),
    onPeersUpdated: (cb) => {
      const listener = (_ev: Electron.IpcRendererEvent, peers: LanPeerInfo[]) => cb(peers);
      ipcRenderer.on('lan:peers-updated', listener);
      return () => ipcRenderer.removeListener('lan:peers-updated', listener);
    },
    onRoomUpdated: (cb) => {
      const listener = (_ev: Electron.IpcRendererEvent, room: ActiveRoomState | null) => cb(room);
      ipcRenderer.on('lan:room-updated', listener);
      return () => ipcRenderer.removeListener('lan:room-updated', listener);
    },
    onGamePacket: (cb) => {
      const listener = (_ev: Electron.IpcRendererEvent, packet: { fromId: string; fromName: string; payload: unknown }) =>
        cb(packet);
      ipcRenderer.on('lan:game-packet', listener);
      return () => ipcRenderer.removeListener('lan:game-packet', listener);
    }
  },
  updates: {
    getDiagnostics: () => ipcRenderer.invoke('updates:diagnostics'),
    checkGitHub: () => ipcRenderer.invoke('updates:check-github'),
    checkPeer: (peerIp, peerPort, peerName) =>
      ipcRenderer.invoke('updates:check-peer', peerIp, peerPort, peerName),
    applyUpdate: (target) => ipcRenderer.invoke('updates:apply', target),
    cancelUpdate: () => ipcRenderer.invoke('updates:cancel'),
    onProgress: (cb) => {
      const listener = (_ev: Electron.IpcRendererEvent, ev: UpdateProgressEvent) => cb(ev);
      ipcRenderer.on('updates:progress', listener);
      return () => ipcRenderer.removeListener('updates:progress', listener);
    }
  }
};

contextBridge.exposeInMainWorld('lanforge', api);
