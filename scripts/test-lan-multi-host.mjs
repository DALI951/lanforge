import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const { LanEngine } = require(path.join(root, 'dist-electron', 'electron', 'lanEngine.js'));
const { BUILT_IN_GAME_SLOTS } = require(path.join(root, 'dist-electron', 'shared', 'catalog.js'));

const makeProfile = (id, name, color) => ({
  playerId: id,
  displayName: name,
  hasSetName: true,
  avatarColor: color,
  avatarBadge: name.slice(0, 2).toUpperCase(),
  shareUpdatesOnLan: true,
  autoUpdateFromLan: false,
  preferredRoomName: `${name}'s Room`,
  reducedMotion: false
});

let hostARoomState = null;
let clientCRoomState = null;
let clientCPackets = [];
let clientCPeers = [];

const hostA = new LanEngine({
  appVersion: '1.1.0',
  depsHash: 'abc123',
  getProfile: () => makeProfile('p-a', 'HostAlpha', '#38BDF8'),
  getGames: () => BUILT_IN_GAME_SLOTS,
  getUpdatePort: () => 46001,
  onPeersUpdated: () => {},
  onRoomUpdated: (r) => { hostARoomState = r; },
  onGamePacket: () => {}
});

const hostB = new LanEngine({
  appVersion: '1.0.0',
  depsHash: 'abc123',
  getProfile: () => makeProfile('p-b', 'HostBeta', '#F59E0B'),
  getGames: () => BUILT_IN_GAME_SLOTS,
  getUpdatePort: () => 46002,
  onPeersUpdated: () => {},
  onRoomUpdated: () => {},
  onGamePacket: () => {}
});

const clientC = new LanEngine({
  appVersion: '1.0.0',
  depsHash: 'abc123',
  getProfile: () => makeProfile('p-c', 'PlayerCharlie', '#34D399'),
  getGames: () => BUILT_IN_GAME_SLOTS,
  getUpdatePort: () => 46003,
  onPeersUpdated: (peers) => { clientCPeers = peers; },
  onRoomUpdated: (r) => { clientCRoomState = r; },
  onGamePacket: (pkt) => { clientCPackets.push(pkt); }
});

try {
  await Promise.all([hostA.startDiscovery(), hostB.startDiscovery(), clientC.startDiscovery()]);

  // 1. Two hosts open two DIFFERENT games simultaneously!
  const roomA = await hostA.hostNewRoom({
    roomName: 'Alpha Tanks',
    gameId: '01-ricochet-tank-arena',
    mode: 'Team Deathmatch',
    maxPlayers: 10
  });
  const roomB = await hostB.hostNewRoom({
    roomName: 'Beta Soccer',
    gameId: '05-neon-bumper-soccer',
    mode: 'Standard Match',
    maxPlayers: 8
  });

  assert.notEqual(roomA.wsPort, roomB.wsPort, 'Two simultaneous hosts must use distinct ports');

  // Trigger immediate discovery beacon and wait briefly for UDP loopback
  hostA.broadcastBeacon();
  hostB.broadcastBeacon();
  await new Promise((r) => setTimeout(r, 450));

  const discoveredHosts = clientCPeers.filter((p) => p.hostedRoom !== null);
  assert.ok(discoveredHosts.length >= 2, `Expected >=2 simultaneous hosts, found ${discoveredHosts.length}`);

  const newerPeer = clientCPeers.find((p) => p.peerName === 'HostAlpha');
  assert.ok(newerPeer?.isNewerThanLocal, 'ClientC (v1.0.0) must flag HostAlpha (v1.1.0) as newer for P2P update');

  // 2. ClientC joins HostA over WebSocket
  await clientC.joinRoom('127.0.0.1', roomA.wsPort);
  await new Promise((r) => setTimeout(r, 150));

  assert.equal(hostARoomState.players.length, 2, 'HostA should have 2 players');
  assert.equal(clientCRoomState.players.length, 2, 'ClientC should see 2 players');

  // 3. Host adds AI bot, switches game live, sends chat & game packet
  hostA.hostAddBot();
  hostA.hostUpdateConfig({ gameId: '12-simultaneous-chaos-mini-golf' });
  clientC.sendChat('Hello over Wi-Fi!');
  hostA.sendGamePacket({ kind: 'shot', power: 88 });
  await new Promise((r) => setTimeout(r, 180));

  assert.equal(clientCRoomState.players.length, 3, 'Should include added AI bot');
  assert.equal(clientCRoomState.gameId, '12-simultaneous-chaos-mini-golf', 'Game switch must sync live');
  assert.ok(hostARoomState.chat.some((m) => m.text === 'Hello over Wi-Fi!'), 'Chat must sync to host');
  assert.ok(clientCPackets.some((p) => p.payload?.kind === 'shot'), 'Game packets must relay over LAN WebSocket');

  // 4. Mid-match disconnect & rejoin preserves seat, team & saved progress!
  clientC.setSelfTeam('B');
  await new Promise((r) => setTimeout(r, 120));
  hostA.hostSetStatus('playing');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(clientCRoomState.status, 'playing', 'ClientC should enter playing state');

  // Simulate ClientC closing the app mid-match
  clientC.leaveOrCloseRoom();
  await new Promise((r) => setTimeout(r, 220));
  const savedCharlie = hostARoomState.players.find((p) => p.id === 'p-c');
  assert.ok(savedCharlie, 'Host must preserve disconnected player seat during active match');
  assert.equal(savedCharlie.disconnected, true, 'Disconnected player must be marked disconnected=true');
  assert.equal(savedCharlie.team, 'B', 'Disconnected player team must be preserved');

  // Beacon should advertise p-c as eligible to rejoin saved seat
  hostA.broadcastBeacon();
  await new Promise((r) => setTimeout(r, 350));
  const hostAPeer = clientCPeers.find((p) => p.peerName === 'HostAlpha');
  assert.ok(
    hostAPeer?.hostedRoom?.disconnectedPlayerIds?.includes('p-c'),
    'UDP beacon must advertise saved disconnected playerId for Rejoin Match button'
  );

  // ClientC reopens and rejoins the in-progress match
  const rejoined = await clientC.joinRoom('127.0.0.1', roomA.wsPort);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(rejoined.status, 'playing', 'Rejoined client must enter live match directly');
  const restoredCharlie = hostARoomState.players.find((p) => p.id === 'p-c');
  assert.equal(restoredCharlie?.disconnected, false, 'Rejoined player must be marked connected again');
  assert.equal(restoredCharlie?.team, 'B', 'Rejoined player must keep original team');

  console.log('ALL_MULTI_HOST_LAN_AND_P2P_DISCOVERY_TESTS_PASSED');
} finally {
  clientC.shutdown();
  hostB.shutdown();
  hostA.shutdown();
}
