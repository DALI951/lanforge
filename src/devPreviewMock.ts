import { BUILT_IN_GAME_SLOTS } from '@shared/catalog';
import type { ActiveRoomState, LanPeerInfo, UserProfile } from '@shared/types';
import type { LanForgeApi } from '../electron/preload';

export function installDevPreviewMock(): void {
  if (window.lanforge) return;

  let profile: UserProfile = {
    playerId: 'dev-self',
    displayName: 'Dali',
    hasSetName: true,
    avatarColor: '#FF6B2B',
    avatarBadge: 'DA',
    shareUpdatesOnLan: true,
    autoUpdateFromLan: true,
    preferredRoomName: "Dali's Forge Arena",
    reducedMotion: false
  };

  let activeRoom: ActiveRoomState | null = null;
  const roomListeners = new Set<(room: ActiveRoomState | null) => void>();

  const peers: LanPeerInfo[] = [
    {
      peerId: 'dev-self',
      peerName: profile.displayName,
      ip: '192.168.1.15',
      appVersion: '2.5.0',
      depsHash: '08c5bd36ec0eae2e2fe798bc',
      updatePort: 45900,
      shareUpdates: true,
      hasStandaloneExe: false,
      installedGameIds: BUILT_IN_GAME_SLOTS.map((g) => g.id),
      hostedRoom: null,
      lastSeen: Date.now(),
      isSelf: true,
      isNewerThanLocal: false,
      depsCompatible: true
    },
    {
      peerId: 'peer-alex',
      peerName: 'Alex',
      ip: '192.168.1.42',
      appVersion: '2.5.0',
      depsHash: '08c5bd36ec0eae2e2fe798bc',
      updatePort: 45901,
      shareUpdates: true,
      hasStandaloneExe: true,
      installedGameIds: BUILT_IN_GAME_SLOTS.map((g) => g.id),
      hostedRoom: {
        roomId: 'room-strike',
        roomName: 'Dust Yard 5v5',
        hostPeerId: 'peer-alex',
        hostName: 'Alex',
        hostIp: '192.168.1.42',
        wsPort: 45912,
        gameId: '16-strike-1-6',
        gameTitle: 'Strike 1.6 — Tactical LAN FPS',
        mode: 'Bomb Defusal 5v5',
        playerCount: 4,
        botCount: 2,
        maxPlayers: 10,
        status: 'lobby',
        appVersion: '2.5.0',
        depsHash: '08c5bd36ec0eae2e2fe798bc',
        updatePort: 45901,
        canServeUpdate: true
      },
      lastSeen: Date.now(),
      isSelf: false,
      isNewerThanLocal: false,
      depsCompatible: true
    },
    {
      peerId: 'peer-sara',
      peerName: 'Sara',
      ip: '192.168.1.58',
      appVersion: '2.5.0',
      depsHash: '08c5bd36ec0eae2e2fe798bc',
      updatePort: 45902,
      shareUpdates: true,
      hasStandaloneExe: true,
      installedGameIds: BUILT_IN_GAME_SLOTS.map((g) => g.id),
      hostedRoom: {
        roomId: 'room-soccer',
        roomName: 'Neon Cup 3v3',
        hostPeerId: 'peer-sara',
        hostName: 'Sara',
        hostIp: '192.168.1.58',
        wsPort: 45919,
        gameId: '05-neon-bumper-soccer',
        gameTitle: 'Neon Bumper Soccer',
        mode: 'Team Match',
        playerCount: 5,
        botCount: 1,
        maxPlayers: 6,
        status: 'playing',
        appVersion: '2.5.0',
        depsHash: '08c5bd36ec0eae2e2fe798bc',
        updatePort: 45902,
        canServeUpdate: true
      },
      lastSeen: Date.now(),
      isSelf: false,
      isNewerThanLocal: false,
      depsCompatible: true
    }
  ];

  const notifyRoom = () => {
    for (const cb of roomListeners) cb(activeRoom ? { ...activeRoom, players: [...activeRoom.players], chat: [...activeRoom.chat] } : null);
  };

  const api: LanForgeApi = {
    windowControls: {
      minimize: async () => {},
      toggleMaximize: async () => false,
      close: async () => {}
    },
    profile: {
      get: async () => profile,
      save: async (next) => {
        profile = next;
        return profile;
      },
      exportBackup: async () => ({ ok: true }),
      importBackup: async () => ({ ok: false })
    },
    games: {
      list: async () => BUILT_IN_GAME_SLOTS,
      importPack: async () => ({ ok: false }),
      removeExternal: async () => BUILT_IN_GAME_SLOTS,
      openGamesFolder: async () => {},
      getCartridgeUrl: async () => null
    },
    lan: {
      getPeers: async () => peers,
      refreshDiscovery: async () => peers,
      getActiveRoom: async () => activeRoom,
      hostRoom: async (params) => {
        const g = BUILT_IN_GAME_SLOTS.find((item) => item.id === params.gameId) || BUILT_IN_GAME_SLOTS[0];
        activeRoom = {
          roomId: 'room-dev-1',
          roomName: params.roomName || profile.preferredRoomName,
          hostIp: '192.168.1.15',
          wsPort: 45930,
          isHost: true,
          selfPlayerId: profile.playerId,
          gameId: g.id,
          mode: params.mode || g.defaultMode,
          maxPlayers: params.maxPlayers || 10,
          status: 'lobby',
          settings: Object.fromEntries(g.settingsSchema.map((s) => [s.key, s.defaultValue])),
          players: [
            {
              id: profile.playerId,
              name: profile.displayName,
              avatarColor: profile.avatarColor,
              avatarBadge: profile.avatarBadge,
              isHost: true,
              isBot: false,
              ready: true,
              team: 'A',
              pingMs: 0,
              appVersion: '2.5.0',
              connectedAt: Date.now()
            },
            {
              id: 'p-alex',
              name: 'Alex',
              avatarColor: '#2EE6A6',
              avatarBadge: 'AL',
              isHost: false,
              isBot: false,
              ready: true,
              team: 'B',
              pingMs: 3,
              appVersion: '2.5.0',
              connectedAt: Date.now()
            },
            {
              id: 'bot-1',
              name: 'Volt-AI',
              avatarColor: '#5CE1E6',
              avatarBadge: 'AI',
              isHost: false,
              isBot: true,
              ready: true,
              team: 'A',
              pingMs: 0,
              appVersion: '2.5.0',
              connectedAt: Date.now()
            },
            {
              id: 'bot-2',
              name: 'Nova-Bot',
              avatarColor: '#A78BFA',
              avatarBadge: 'AI',
              isHost: false,
              isBot: true,
              ready: true,
              team: 'B',
              pingMs: 0,
              appVersion: '2.5.0',
              connectedAt: Date.now()
            }
          ],
          chat: [
            {
              id: 'sys-1',
              senderId: 'system',
              senderName: 'SYSTEM',
              senderColor: '#FF6B2B',
              text: `${profile.displayName} opened a Wi-Fi room on port 45930 for ${g.title}.`,
              timestamp: Date.now() - 12000,
              system: true
            },
            {
              id: 'm-1',
              senderId: 'p-alex',
              senderName: 'Alex',
              senderColor: '#2EE6A6',
              text: 'Ready when you are! Let us run Dust Yard.',
              timestamp: Date.now() - 4000
            }
          ],
          startedAt: null
        };
        notifyRoom();
        return activeRoom;
      },
      joinRoom: async () => api.lan.hostRoom({ gameId: '16-strike-1-6', roomName: 'Dust Yard 5v5' }),
      leaveRoom: async () => {
        activeRoom = null;
        notifyRoom();
      },
      hostUpdateConfig: async (patch) => {
        if (!activeRoom) return null;
        activeRoom = { ...activeRoom, ...patch, settings: { ...activeRoom.settings, ...(patch.settings || {}) } };
        notifyRoom();
        return activeRoom;
      },
      hostAddBot: async () => activeRoom,
      hostRemovePlayer: async () => activeRoom,
      hostSetPlayerTeam: async (id, team) => {
        if (!activeRoom) return null;
        const p = activeRoom.players.find((pl) => pl.id === id);
        if (p) p.team = team;
        notifyRoom();
        return activeRoom;
      },
      hostSetStatus: async (status) => {
        if (!activeRoom) return null;
        activeRoom = { ...activeRoom, status };
        notifyRoom();
        return activeRoom;
      },
      toggleReady: async () => {},
      setTeam: async () => {},
      sendChat: async (text) => {
        if (!activeRoom) return;
        activeRoom.chat.push({
          id: String(Date.now()),
          senderId: profile.playerId,
          senderName: profile.displayName,
          senderColor: profile.avatarColor,
          text,
          timestamp: Date.now()
        });
        notifyRoom();
      },
      sendGamePacket: async () => {},
      onPeersUpdated: () => () => {},
      onRoomUpdated: (cb) => {
        roomListeners.add(cb);
        return () => roomListeners.delete(cb);
      },
      onGamePacket: () => () => {}
    },
    updates: {
      getDiagnostics: async () => ({
        appVersion: '2.5.0',
        bundledVersion: '2.5.0',
        isPackaged: true,
        isOwnerEdition: true,
        usingHotOverlay: true,
        localIps: ['192.168.1.15'],
        updateServerPort: 45900,
        peerUpdatesServedCount: 3,
        shareUpdatesOnLan: true,
        autoUpdateFromLan: true
      }),
      checkGitHub: async () => ({
        source: 'github',
        sourceLabel: 'GitHub Releases',
        currentVersion: '2.5.0',
        latestVersion: '2.5.0',
        updateAvailable: false,
        updateMode: 'none',
        localDepsHash: '08c5bd36ec0eae2e2fe798bc',
        changedFilesCount: 0,
        changedBytes: 0
      }),
      checkPeer: async () => ({
        source: 'peer',
        sourceLabel: 'Peer',
        currentVersion: '2.5.0',
        latestVersion: '2.5.0',
        updateAvailable: false,
        updateMode: 'none',
        localDepsHash: '08c5bd36ec0eae2e2fe798bc',
        changedFilesCount: 0,
        changedBytes: 0
      }),
      applyUpdate: async () => ({ ok: true }),
      cancelUpdate: async () => true,
      onProgress: () => () => {}
    }
  };

  window.lanforge = api;
}
