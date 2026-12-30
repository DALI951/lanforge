import crypto from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import { WebSocket, WebSocketServer } from 'ws';
import { isNewerVersion } from '../shared/semver';
import type {
  ActiveRoomState,
  DiscoveredRoomInfo,
  GameDefinition,
  LanPeerInfo,
  LobbyChatMessage,
  LobbyPlayer,
  UserProfile
} from '../shared/types';

const DISCOVERY_PORT = 45888;
const BEACON_INTERVAL_MS = 1400;
const PEER_TTL_MS = 5800;

const BOT_NAMES = [
  'Volt-AI',
  'Nova-Bot',
  'Kilo-AI',
  'Pixel-Bot',
  'Apex-AI',
  'Echo-Bot',
  'Vex-AI',
  'Flux-Bot',
  'Orbit-AI'
];
const BOT_COLORS = ['#38BDF8', '#F59E0B', '#F43F5E', '#34D399', '#A78BFA', '#FB923C', '#22D3EE', '#F472B6'];

interface DiscoveryPacket {
  magic: 'LANFORGE_V1';
  peerId: string;
  peerName: string;
  appVersion: string;
  depsHash: string;
  updatePort: number;
  shareUpdates: boolean;
  hasStandaloneExe: boolean;
  installedGameIds: string[];
  hostedRoom: {
    roomId: string;
    roomName: string;
    gameId: string;
    gameTitle: string;
    mode: string;
    playerCount: number;
    botCount: number;
    maxPlayers: number;
    wsPort: number;
    status: 'lobby' | 'playing';
    disconnectedPlayerIds?: string[];
  } | null;
}

export function getLocalIPv4Addresses(): { address: string; broadcast: string }[] {
  const ifaces = os.networkInterfaces();
  const list: { address: string; broadcast: string }[] = [];

  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      // Compute subnet broadcast address
      const ipParts = info.address.split('.').map(Number);
      const maskParts = (info.netmask || '255.255.255.0').split('.').map(Number);
      const bcastParts = ipParts.map((octet, idx) => (octet | (~maskParts[idx] & 255)) & 255);
      list.push({
        address: info.address,
        broadcast: bcastParts.join('.')
      });
    }
  }
  return list;
}

export interface LanEngineOptions {
  appVersion: string;
  depsHash: string;
  getProfile: () => UserProfile;
  getGames: () => GameDefinition[];
  getUpdatePort: () => number;
  hasStandaloneExe?: () => boolean;
  onPeersUpdated: (peers: LanPeerInfo[]) => void;
  onRoomUpdated: (room: ActiveRoomState | null) => void;
  onGamePacket: (packet: { fromId: string; fromName: string; payload: unknown }) => void;
}

export class LanEngine {
  private readonly peerId = crypto.randomUUID();
  private udpSocket: dgram.Socket | null = null;
  private beaconTimer: NodeJS.Timeout | null = null;
  private pruneTimer: NodeJS.Timeout | null = null;
  private peers = new Map<string, LanPeerInfo>();

  // Host state
  private wsServer: WebSocketServer | null = null;
  private hostWsPort = 0;
  private hostRoom: ActiveRoomState | null = null;
  private clientSockets = new Map<string, WebSocket>();
  private pingTimer: NodeJS.Timeout | null = null;

  // Client state
  private clientWs: WebSocket | null = null;
  private joinedRoom: ActiveRoomState | null = null;

  constructor(private readonly opts: LanEngineOptions) {}

  getPeerId(): string {
    return this.peerId;
  }

  getPeersSnapshot(): LanPeerInfo[] {
    return Array.from(this.peers.values()).sort((a, b) => {
      if (a.isNewerThanLocal !== b.isNewerThanLocal) return a.isNewerThanLocal ? -1 : 1;
      if (Boolean(a.hostedRoom) !== Boolean(b.hostedRoom)) return a.hostedRoom ? -1 : 1;
      return a.peerName.localeCompare(b.peerName);
    });
  }

  getActiveRoom(): ActiveRoomState | null {
    return this.hostRoom ?? this.joinedRoom;
  }

  async startDiscovery(): Promise<void> {
    if (this.udpSocket) return;

    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.udpSocket = sock;

    sock.on('message', (msg, rinfo) => {
      try {
        const packet = JSON.parse(msg.toString('utf8')) as DiscoveryPacket;
        if (!packet || packet.magic !== 'LANFORGE_V1' || !packet.peerId) return;
        const isSelf = packet.peerId === this.peerId;
        const now = Date.now();
        const ip = rinfo.address === '127.0.0.1' ? (getLocalIPv4Addresses()[0]?.address || '127.0.0.1') : rinfo.address;

        let hostedRoom: DiscoveredRoomInfo | null = null;
        if (packet.hostedRoom) {
          hostedRoom = {
            ...packet.hostedRoom,
            hostPeerId: packet.peerId,
            hostName: packet.peerName,
            hostIp: ip,
            appVersion: packet.appVersion,
            depsHash: packet.depsHash,
            updatePort: packet.updatePort,
            canServeUpdate: Boolean(packet.shareUpdates && packet.updatePort > 0)
          };
        }

        const peer: LanPeerInfo = {
          peerId: packet.peerId,
          peerName: packet.peerName,
          ip,
          appVersion: packet.appVersion,
          depsHash: packet.depsHash,
          updatePort: packet.updatePort,
          shareUpdates: Boolean(packet.shareUpdates),
          hasStandaloneExe: Boolean(packet.hasStandaloneExe),
          installedGameIds: Array.isArray(packet.installedGameIds) ? packet.installedGameIds : [],
          hostedRoom,
          lastSeen: now,
          isSelf,
          isNewerThanLocal: !isSelf && isNewerVersion(packet.appVersion, this.opts.appVersion),
          depsCompatible: packet.depsHash === this.opts.depsHash
        };

        this.peers.set(packet.peerId, peer);
        this.opts.onPeersUpdated(this.getPeersSnapshot());
      } catch {
        // Ignore malformed UDP packets on local network
      }
    });

    sock.on('error', () => {
      // Keep running gracefully even if UDP bind encounters transient firewall/interface error
    });

    await new Promise<void>((resolve) => {
      sock.bind(DISCOVERY_PORT, () => {
        try {
          sock.setBroadcast(true);
        } catch {
          // Ignore
        }
        resolve();
      });
    });

    this.broadcastBeacon();
    this.beaconTimer = setInterval(() => this.broadcastBeacon(), BEACON_INTERVAL_MS);
    this.pruneTimer = setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [id, peer] of this.peers.entries()) {
        if (!peer.isSelf && now - peer.lastSeen > PEER_TTL_MS) {
          this.peers.delete(id);
          changed = true;
        }
      }
      if (changed) {
        this.opts.onPeersUpdated(this.getPeersSnapshot());
      }
    }, 2000);
  }

  broadcastBeacon(): void {
    if (!this.udpSocket) return;
    const profile = this.opts.getProfile();
    const games = this.opts.getGames();
    const installedGameIds = games.filter((g) => g.moduleStatus !== 'slot').map((g) => g.id);

    let hostedRoom: DiscoveryPacket['hostedRoom'] = null;
    if (this.hostRoom && this.hostWsPort > 0) {
      const game = games.find((g) => g.id === this.hostRoom!.gameId);
      const humans = this.hostRoom.players.filter((p) => !p.isBot && !p.disconnected).length;
      const bots = this.hostRoom.players.filter((p) => p.isBot).length;
      const disconnectedPlayerIds = this.hostRoom.players
        .filter((p) => !p.isBot && p.disconnected)
        .map((p) => p.id);
      hostedRoom = {
        roomId: this.hostRoom.roomId,
        roomName: this.hostRoom.roomName,
        gameId: this.hostRoom.gameId,
        gameTitle: game?.title ?? this.hostRoom.gameId,
        mode: this.hostRoom.mode,
        playerCount: humans,
        botCount: bots,
        maxPlayers: this.hostRoom.maxPlayers,
        wsPort: this.hostWsPort,
        status: this.hostRoom.status,
        disconnectedPlayerIds
      };
    }

    const packet: DiscoveryPacket = {
      magic: 'LANFORGE_V1',
      peerId: this.peerId,
      peerName: profile.displayName,
      appVersion: this.opts.appVersion,
      depsHash: this.opts.depsHash,
      updatePort: this.opts.getUpdatePort(),
      shareUpdates: profile.shareUpdatesOnLan,
      hasStandaloneExe: Boolean(this.opts.hasStandaloneExe?.()),
      installedGameIds,
      hostedRoom
    };

    const payload = Buffer.from(JSON.stringify(packet), 'utf8');
    const targets = new Set<string>(['255.255.255.255', '127.0.0.1']);
    for (const nic of getLocalIPv4Addresses()) {
      targets.add(nic.broadcast);
    }

    for (const target of targets) {
      try {
        this.udpSocket.send(payload, 0, payload.length, DISCOVERY_PORT, target);
      } catch {
        // Ignore single-interface broadcast failures
      }
    }
  }

  /* ----------------------------------------------------------
     HOST ROOM LIFECYCLE (Unlimited Simultaneous Hosts on Wi-Fi)
     ---------------------------------------------------------- */
  async hostNewRoom(params: {
    roomName?: string;
    gameId: string;
    mode?: string;
    maxPlayers?: number;
  }): Promise<ActiveRoomState> {
    this.leaveOrCloseRoom();

    const profile = this.opts.getProfile();
    const games = this.opts.getGames();
    const game = games.find((g) => g.id === params.gameId) ?? games[0];
    const maxPlayers = Math.max(1, Math.min(10, Number(params.maxPlayers ?? game.maxPlayers ?? 10)));

    const defaultSettings: Record<string, string | number | boolean> = {};
    for (const s of game.settingsSchema) {
      defaultSettings[s.key] = s.defaultValue;
    }

    const wss = new WebSocketServer({ host: '0.0.0.0', port: 0, perMessageDeflate: false });
    await new Promise<void>((resolve, reject) => {
      wss.once('listening', resolve);
      wss.once('error', reject);
    });
    const addr = wss.address();
    const wsPort = typeof addr === 'object' && addr ? addr.port : 0;
    this.wsServer = wss;
    this.hostWsPort = wsPort;

    const hostIp = getLocalIPv4Addresses()[0]?.address || '127.0.0.1';
    const hostPlayer: LobbyPlayer = {
      id: profile.playerId,
      name: profile.displayName,
      avatarColor: profile.avatarColor,
      avatarBadge: profile.avatarBadge,
      isHost: true,
      isBot: false,
      ready: true,
      team: 'FFA',
      pingMs: 0,
      appVersion: this.opts.appVersion,
      connectedAt: Date.now()
    };

    this.hostRoom = {
      roomId: crypto.randomUUID(),
      roomName: (params.roomName || profile.preferredRoomName || `${profile.displayName}'s Room`).trim().slice(0, 32),
      hostIp,
      wsPort,
      isHost: true,
      selfPlayerId: profile.playerId,
      gameId: game.id,
      mode: params.mode || game.defaultMode,
      maxPlayers,
      status: 'lobby',
      settings: defaultSettings,
      players: [hostPlayer],
      chat: [
        {
          id: crypto.randomUUID(),
          senderId: 'system',
          senderName: 'SYSTEM',
          senderColor: '#38BDF8',
          text: `${profile.displayName} opened a Wi-Fi room on port ${wsPort} for ${game.title}.`,
          timestamp: Date.now(),
          system: true
        }
      ],
      startedAt: null
    };

    wss.on('connection', (ws, req) => {
      req.socket?.setNoDelay(true);
      let boundPlayerId: string | null = null;

      ws.on('message', (raw) => {
        if (!this.hostRoom) return;
        try {
          const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
          const type = String(msg.type || '');

          if (type === 'join') {
            const pId = String(msg.playerId || crypto.randomUUID());
            const pName = String(msg.displayName || 'Guest').trim().slice(0, 20) || 'Guest';
            const existingIdx = this.hostRoom.players.findIndex((p) => p.id === pId);
            const activeSlots = this.hostRoom.players.filter((p) => !p.disconnected).length;

            if (existingIdx === -1 && activeSlots >= this.hostRoom.maxPlayers) {
              // Evict 1 bot if room is full of bots so real human can join!
              const botIdx = this.hostRoom.players.findIndex((p) => p.isBot);
              if (botIdx !== -1) {
                this.hostRoom.players.splice(botIdx, 1);
              } else {
                ws.send(JSON.stringify({ type: 'error', message: 'Room is full (max 10 players).' }));
                ws.close();
                return;
              }
            }

            // If this player already has an older open socket, replace it cleanly
            const prevSock = this.clientSockets.get(pId);
            if (prevSock && prevSock !== ws) {
              try {
                prevSock.close();
              } catch {
                // Ignore stale socket close error
              }
            }

            boundPlayerId = pId;
            this.clientSockets.set(pId, ws);

            if (existingIdx !== -1) {
              const prev = this.hostRoom.players[existingIdx];
              const wasDisconnected = Boolean(prev.disconnected);
              this.hostRoom.players[existingIdx] = {
                ...prev,
                name: pName,
                avatarColor: String(msg.avatarColor || prev.avatarColor || '#38BDF8'),
                avatarBadge: pName.slice(0, 2).toUpperCase(),
                pingMs: 2,
                appVersion: String(msg.appVersion || prev.appVersion || '1.0.0'),
                disconnected: false
              };
              if (wasDisconnected) {
                this.appendSystemChat(`${pName} rejoined the match with saved progress!`);
              }
            } else {
              const player: LobbyPlayer = {
                id: pId,
                name: pName,
                avatarColor: String(msg.avatarColor || '#38BDF8'),
                avatarBadge: pName.slice(0, 2).toUpperCase(),
                isHost: false,
                isBot: false,
                ready: this.hostRoom.status === 'playing',
                team: 'FFA',
                pingMs: 2,
                appVersion: String(msg.appVersion || '1.0.0'),
                connectedAt: Date.now(),
                disconnected: false
              };
              this.hostRoom.players.push(player);
              this.appendSystemChat(
                this.hostRoom.status === 'playing'
                  ? `${pName} joined the match in progress over Wi-Fi.`
                  : `${pName} joined the room over Wi-Fi.`
              );
            }
            this.broadcastRoomState();
            this.broadcastBeacon();
            return;
          }

          if (!boundPlayerId) return;

          if (type === 'toggle-ready') {
            const p = this.hostRoom.players.find((pl) => pl.id === boundPlayerId);
            if (p) {
              p.ready = !p.ready;
              this.broadcastRoomState();
            }
          } else if (type === 'set-team') {
            const p = this.hostRoom.players.find((pl) => pl.id === boundPlayerId);
            const team = msg.team === 'A' || msg.team === 'B' ? msg.team : 'FFA';
            if (p) {
              p.team = team;
              this.broadcastRoomState();
            }
          } else if (type === 'chat') {
            const p = this.hostRoom.players.find((pl) => pl.id === boundPlayerId);
            const text = String(msg.text || '').trim().slice(0, 240);
            if (p && text) {
              this.hostRoom.chat.push({
                id: crypto.randomUUID(),
                senderId: p.id,
                senderName: p.name,
                senderColor: p.avatarColor,
                text,
                timestamp: Date.now()
              });
              if (this.hostRoom.chat.length > 80) this.hostRoom.chat.shift();
              this.broadcastRoomState();
            }
          } else if (type === 'pong') {
            const sentAt = Number(msg.ts || 0);
            const p = this.hostRoom.players.find((pl) => pl.id === boundPlayerId);
            if (p && sentAt > 0) {
              p.pingMs = Math.max(1, Math.min(999, Math.round((Date.now() - sentAt) / 2)));
            }
          } else if (type === 'game:packet') {
            const sender = this.hostRoom.players.find((pl) => pl.id === boundPlayerId);
            const packet = {
              fromId: boundPlayerId,
              fromName: sender?.name ?? 'Player',
              payload: msg.payload
            };
            this.opts.onGamePacket(packet);
            this.relayGamePacket(packet);
          }
        } catch {
          // Ignore invalid client frame
        }
      });

      ws.on('close', () => {
        if (!boundPlayerId || !this.hostRoom) return;
        // Ignore close event from a superseded older socket after rapid reconnect
        if (this.clientSockets.get(boundPlayerId) !== ws) return;
        this.clientSockets.delete(boundPlayerId);
        const idx = this.hostRoom.players.findIndex((p) => p.id === boundPlayerId);
        if (idx !== -1) {
          const left = this.hostRoom.players[idx];
          if (this.hostRoom.status === 'playing') {
            // Preserve the player's seat, team & in-match data while the match stays live!
            this.hostRoom.players[idx] = { ...left, disconnected: true, pingMs: 0 };
            this.appendSystemChat(`${left.name} disconnected — progress saved until rejoin.`);
          } else {
            this.hostRoom.players.splice(idx, 1);
            this.appendSystemChat(`${left.name} left the room.`);
          }
          this.broadcastRoomState();
          this.broadcastBeacon();
        }
      });
    });

    this.pingTimer = setInterval(() => {
      if (!this.hostRoom) return;
      const pingMsg = JSON.stringify({ type: 'ping', ts: Date.now() });
      for (const sock of this.clientSockets.values()) {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(pingMsg);
        }
      }
      // Avoid unnecessary full-room React re-renders every 3s while players are actively in-game
      if (this.hostRoom.status === 'lobby') {
        this.broadcastRoomState();
      }
    }, 3000);

    this.broadcastRoomState();
    this.broadcastBeacon();
    return this.hostRoom;
  }

  /* Host controls */
  hostUpdateConfig(patch: {
    gameId?: string;
    mode?: string;
    maxPlayers?: number;
    roomName?: string;
    settings?: Record<string, string | number | boolean>;
  }): ActiveRoomState | null {
    if (!this.hostRoom) return null;
    const games = this.opts.getGames();

    if (patch.gameId && patch.gameId !== this.hostRoom.gameId) {
      const nextGame = games.find((g) => g.id === patch.gameId);
      if (nextGame) {
        this.hostRoom.gameId = nextGame.id;
        this.hostRoom.mode = patch.mode || nextGame.defaultMode;
        const freshSettings: Record<string, string | number | boolean> = {};
        for (const s of nextGame.settingsSchema) freshSettings[s.key] = s.defaultValue;
        this.hostRoom.settings = freshSettings;
        this.appendSystemChat(`Host switched game to ${nextGame.title} (${this.hostRoom.mode}).`);
      }
    }
    if (patch.mode) this.hostRoom.mode = patch.mode;
    if (patch.roomName) this.hostRoom.roomName = patch.roomName.trim().slice(0, 32) || this.hostRoom.roomName;
    if (typeof patch.maxPlayers === 'number') {
      this.hostRoom.maxPlayers = Math.max(1, Math.min(10, patch.maxPlayers));
    }
    if (patch.settings) {
      this.hostRoom.settings = { ...this.hostRoom.settings, ...patch.settings };
    }

    this.broadcastRoomState();
    this.broadcastBeacon();
    return this.hostRoom;
  }

  hostAddBot(): ActiveRoomState | null {
    if (!this.hostRoom || this.hostRoom.players.length >= this.hostRoom.maxPlayers) return this.hostRoom;
    const botIndex = this.hostRoom.players.filter((p) => p.isBot).length;
    const name = BOT_NAMES[botIndex % BOT_NAMES.length];
    this.hostRoom.players.push({
      id: `bot-${crypto.randomUUID()}`,
      name,
      avatarColor: BOT_COLORS[botIndex % BOT_COLORS.length],
      avatarBadge: 'AI',
      isHost: false,
      isBot: true,
      ready: true,
      team: 'FFA',
      pingMs: 0,
      appVersion: this.opts.appVersion,
      connectedAt: Date.now()
    });
    this.appendSystemChat(`Added AI bot ${name}.`);
    this.broadcastRoomState();
    this.broadcastBeacon();
    return this.hostRoom;
  }

  hostRemovePlayer(playerId: string): ActiveRoomState | null {
    if (!this.hostRoom) return null;
    const idx = this.hostRoom.players.findIndex((p) => p.id === playerId && !p.isHost);
    if (idx === -1) return this.hostRoom;
    const target = this.hostRoom.players[idx];
    this.hostRoom.players.splice(idx, 1);

    const sock = this.clientSockets.get(playerId);
    if (sock) {
      sock.send(JSON.stringify({ type: 'kicked', message: 'Removed by room host.' }));
      sock.close();
      this.clientSockets.delete(playerId);
    }

    this.appendSystemChat(target.isBot ? `Removed AI bot ${target.name}.` : `Host removed ${target.name}.`);
    this.broadcastRoomState();
    this.broadcastBeacon();
    return this.hostRoom;
  }

  hostSetPlayerTeam(playerId: string, team: 'A' | 'B' | 'FFA'): ActiveRoomState | null {
    if (!this.hostRoom) return null;
    const target = this.hostRoom.players.find((p) => p.id === playerId);
    if (!target) return this.hostRoom;
    target.team = team === 'A' || team === 'B' ? team : 'FFA';
    this.broadcastRoomState();
    return this.hostRoom;
  }

  hostSetStatus(status: 'lobby' | 'playing'): ActiveRoomState | null {
    if (!this.hostRoom) return null;
    this.hostRoom.status = status;
    this.hostRoom.startedAt = status === 'playing' ? Date.now() : null;
    if (status === 'lobby') {
      // Clear stale offline seats once the host exits the match back to lobby
      this.hostRoom.players = this.hostRoom.players.filter((p) => !p.disconnected);
    }
    this.appendSystemChat(status === 'playing' ? 'Host launched the match stage!' : 'Returned to pre-game lobby.');
    this.broadcastRoomState();
    this.broadcastBeacon();
    return this.hostRoom;
  }

  /* ----------------------------------------------------------
     JOIN HOST ROOM AS CLIENT
     ---------------------------------------------------------- */
  async joinRoom(hostIp: string, wsPort: number): Promise<ActiveRoomState> {
    this.leaveOrCloseRoom();

    const profile = this.opts.getProfile();
    const url = `ws://${hostIp}:${wsPort}`;

    return new Promise<ActiveRoomState>((resolve, reject) => {
      let resolved = false;
      const ws = new WebSocket(url, { handshakeTimeout: 5000, perMessageDeflate: false });
      this.clientWs = ws;

      ws.on('open', () => {
        const rawSock = (ws as unknown as { _socket?: { setNoDelay?: (v: boolean) => void } })._socket;
        rawSock?.setNoDelay?.(true);
        ws.send(
          JSON.stringify({
            type: 'join',
            playerId: profile.playerId,
            displayName: profile.displayName,
            avatarColor: profile.avatarColor,
            appVersion: this.opts.appVersion
          })
        );
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
          if (msg.type === 'room-state' && msg.state) {
            const incoming = msg.state as ActiveRoomState;
            this.joinedRoom = {
              ...incoming,
              hostIp,
              wsPort,
              isHost: false,
              selfPlayerId: profile.playerId
            };
            this.opts.onRoomUpdated(this.joinedRoom);
            if (!resolved) {
              resolved = true;
              resolve(this.joinedRoom);
            }
          } else if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', ts: msg.ts }));
          } else if (msg.type === 'game:packet') {
            this.opts.onGamePacket({
              fromId: String(msg.fromId || ''),
              fromName: String(msg.fromName || 'Player'),
              payload: msg.payload
            });
          } else if (msg.type === 'error' || msg.type === 'kicked') {
            const errMsg = String(msg.message || 'Disconnected from room.');
            if (!resolved) {
              resolved = true;
              reject(new Error(errMsg));
            }
          }
        } catch {
          // Ignore malformed packet
        }
      });

      ws.on('error', (err) => {
        if (!resolved) {
          resolved = true;
          reject(err);
        }
      });

      ws.on('close', () => {
        if (this.clientWs === ws) {
          this.clientWs = null;
          this.joinedRoom = null;
          this.opts.onRoomUpdated(null);
        }
        if (!resolved) {
          resolved = true;
          reject(new Error('Room closed before joining completed.'));
        }
      });
    });
  }

  /* Shared Actions (work for both Host and Client) */
  toggleSelfReady(): void {
    if (this.hostRoom) {
      const me = this.hostRoom.players.find((p) => p.id === this.hostRoom!.selfPlayerId);
      if (me) {
        me.ready = !me.ready;
        this.broadcastRoomState();
      }
      return;
    }
    if (this.clientWs && this.clientWs.readyState === WebSocket.OPEN) {
      this.clientWs.send(JSON.stringify({ type: 'toggle-ready' }));
    }
  }

  setSelfTeam(team: 'A' | 'B' | 'FFA'): void {
    if (this.hostRoom) {
      const me = this.hostRoom.players.find((p) => p.id === this.hostRoom!.selfPlayerId);
      if (me) {
        me.team = team;
        this.broadcastRoomState();
      }
      return;
    }
    if (this.clientWs && this.clientWs.readyState === WebSocket.OPEN) {
      this.clientWs.send(JSON.stringify({ type: 'set-team', team }));
    }
  }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    if (this.hostRoom) {
      const me = this.hostRoom.players.find((p) => p.id === this.hostRoom!.selfPlayerId);
      if (me) {
        this.hostRoom.chat.push({
          id: crypto.randomUUID(),
          senderId: me.id,
          senderName: me.name,
          senderColor: me.avatarColor,
          text: clean,
          timestamp: Date.now()
        });
        if (this.hostRoom.chat.length > 80) this.hostRoom.chat.shift();
        this.broadcastRoomState();
      }
      return;
    }
    if (this.clientWs && this.clientWs.readyState === WebSocket.OPEN) {
      this.clientWs.send(JSON.stringify({ type: 'chat', text: clean }));
    }
  }

  sendGamePacket(payload: unknown): void {
    if (this.hostRoom) {
      const profile = this.opts.getProfile();
      const packet = { fromId: profile.playerId, fromName: profile.displayName, payload };
      this.relayGamePacket(packet);
      this.opts.onGamePacket(packet);
      return;
    }
    if (this.clientWs && this.clientWs.readyState === WebSocket.OPEN) {
      this.clientWs.send(JSON.stringify({ type: 'game:packet', payload }));
    }
  }

  leaveOrCloseRoom(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.wsServer) {
      for (const sock of this.clientSockets.values()) {
        try {
          sock.close();
        } catch {
          // Ignore
        }
      }
      this.clientSockets.clear();
      this.wsServer.close();
      this.wsServer = null;
      this.hostWsPort = 0;
      this.hostRoom = null;
    }
    if (this.clientWs) {
      try {
        this.clientWs.close();
      } catch {
        // Ignore
      }
      this.clientWs = null;
      this.joinedRoom = null;
    }
    this.opts.onRoomUpdated(null);
    this.broadcastBeacon();
  }

  shutdown(): void {
    this.leaveOrCloseRoom();
    if (this.beaconTimer) clearInterval(this.beaconTimer);
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    if (this.udpSocket) {
      try {
        this.udpSocket.close();
      } catch {
        // Ignore
      }
      this.udpSocket = null;
    }
  }

  private appendSystemChat(text: string): void {
    if (!this.hostRoom) return;
    this.hostRoom.chat.push({
      id: crypto.randomUUID(),
      senderId: 'system',
      senderName: 'SYSTEM',
      senderColor: '#38BDF8',
      text,
      timestamp: Date.now(),
      system: true
    });
    if (this.hostRoom.chat.length > 80) this.hostRoom.chat.shift();
  }

  private broadcastRoomState(): void {
    if (!this.hostRoom) return;
    this.opts.onRoomUpdated({ ...this.hostRoom, players: [...this.hostRoom.players], chat: [...this.hostRoom.chat] });
    const msg = JSON.stringify({ type: 'room-state', state: this.hostRoom });
    for (const sock of this.clientSockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(msg);
      }
    }
  }

  private relayGamePacket(packet: { fromId: string; fromName: string; payload: unknown }): void {
    const msg = JSON.stringify({ type: 'game:packet', ...packet });
    for (const [clientId, sock] of this.clientSockets.entries()) {
      // Never echo a client's own packet back to itself (halves Wi-Fi traffic and prevents duplicate processing)
      if (clientId === packet.fromId) continue;
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(msg);
      }
    }
  }
}
