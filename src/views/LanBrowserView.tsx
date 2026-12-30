import React, { useState } from 'react';
import {
  ArrowRight,
  Crown,
  Download,
  Gamepad2,
  Globe,
  Plus,
  Radio,
  RefreshCw,
  Users,
  Wifi,
  Zap
} from 'lucide-react';
import type { GameDefinition, LanPeerInfo, RuntimeDiagnostics, UpdateCheckResult } from '@shared/types';
import { GameArtCanvas } from '@/components/GameArtCanvas';

interface LanBrowserViewProps {
  peers: LanPeerInfo[];
  games: GameDefinition[];
  diagnostics: RuntimeDiagnostics | null;
  githubUpdate: UpdateCheckResult | null;
  reducedMotion: boolean;
  isBusyUpdating: boolean;
  onRefresh: () => void;
  onOpenHostModal: (gameId?: string) => void;
  onOpenActiveLobby: () => void;
  onJoinRoom: (ip: string, port: number) => Promise<void>;
  onUpdateFromPeer: (peer: LanPeerInfo) => void;
  onApplyGitHubUpdate: (target: UpdateCheckResult) => void;
  onNavigateVault: () => void;
}

export const LanBrowserView: React.FC<LanBrowserViewProps> = ({
  peers,
  games,
  diagnostics,
  githubUpdate,
  reducedMotion,
  isBusyUpdating,
  onRefresh,
  onOpenHostModal,
  onOpenActiveLobby,
  onJoinRoom,
  onUpdateFromPeer,
  onApplyGitHubUpdate,
  onNavigateVault
}) => {
  const [manualHost, setManualHost] = useState('');
  const [joiningKey, setJoiningKey] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const activeHostPeers = peers.filter((p) => p.hostedRoom !== null);
  const newerPeer =
    peers.find(
      (p) => p.isNewerThanLocal && p.shareUpdates && p.updatePort > 0 && (p.depsCompatible || p.hasStandaloneExe)
    ) ?? null;

  const handleJoin = async (ip: string, port: number, key: string) => {
    setJoinError(null);
    setJoiningKey(key);
    try {
      await onJoinRoom(ip, port);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : String(err));
    } finally {
      setJoiningKey(null);
    }
  };

  const handleManualJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualHost.trim();
    const [ip, portStr] = cleaned.split(':');
    const port = Number.parseInt(portStr || '', 10);
    if (!ip || !Number.isFinite(port) || port <= 0) {
      setJoinError('Enter Host IP and Port like 192.168.1.15:45912');
      return;
    }
    await handleJoin(ip, port, 'manual');
  };

  return (
    <div className="stage-inner">
      {/* Hero Telemetry & Quick Actions */}
      <section className="lan-hero">
        <div>
          <div className="kicker">SAME WI-FI MULTI-HOST HUB</div>
          <h1 className="h1">Pick a Host. Pick a Game. Play 1–10P.</h1>
          <p className="muted" style={{ margin: '8px 0 0', maxWidth: '58ch' }}>
            Anyone on your Wi-Fi can host a room at the same time. Pick a host to join, launch solo with AI bots, and stay automatically synced to the newest version over Wi-Fi.
          </p>

          <div className="lan-telemetry-strip">
            <span className="telemetry-pill tabular">
              <Wifi size={14} color="#22C55E" />
              <span>Wi-Fi IP:</span>
              <strong>{diagnostics?.localIps[0] || '127.0.0.1'}</strong>
            </span>
            <span className="telemetry-pill tabular">
              <Radio size={14} color="#38BDF8" />
              <span>Active Hosts:</span>
              <strong>{activeHostPeers.length}</strong>
            </span>
            <span className="telemetry-pill tabular">
              <Users size={14} color="#A78BFA" />
              <span>Online on Wi-Fi:</span>
              <strong>{peers.length}</strong>
            </span>
          </div>
        </div>

        <div className="lan-hero-actions">
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-primary" onClick={() => onOpenHostModal()}>
              <Plus size={16} />
              Host New Room
            </button>
            <button type="button" className="btn btn-ghost" onClick={onRefresh} title="Refresh Wi-Fi rooms">
              <RefreshCw size={15} />
              Rescan
            </button>
          </div>

          <form onSubmit={handleManualJoin} style={{ display: 'flex', gap: 8, width: '100%' }}>
            <input
              className="input tabular"
              style={{ width: 215, fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}
              value={manualHost}
              onChange={(e) => setManualHost(e.target.value)}
              placeholder="Direct IP:Port (optional)"
              aria-label="Direct Host IP and Port"
            />
            <button type="submit" className="btn btn-ghost" disabled={joiningKey === 'manual'}>
              <Globe size={14} />
              Join
            </button>
          </form>
        </div>
      </section>

      {joinError && (
        <div
          style={{
            background: 'rgba(244, 63, 94, 0.14)',
            border: '1px solid rgba(244, 63, 94, 0.42)',
            borderRadius: 'var(--r-md)',
            padding: '10px 14px',
            color: '#FDA4AF',
            fontSize: '0.84rem'
          }}
        >
          {joinError}
        </div>
      )}

      {/* Owner Edition ONLY: New GitHub Release Detected Banner */}
      {diagnostics?.isOwnerEdition && githubUpdate?.updateAvailable && (
        <section
          className="peer-update-banner"
          style={{
            background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.16), rgba(34, 211, 238, 0.08))',
            borderColor: 'rgba(56, 189, 248, 0.48)'
          }}
          aria-label="New LANForge release ready for Owner"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                background: 'rgba(56, 189, 248, 0.2)',
                display: 'grid',
                placeItems: 'center'
              }}
            >
              <Zap size={19} color="#38BDF8" />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.94rem', color: '#E0F2FE' }}>
                New Version v{githubUpdate.latestVersion} Available (Owner Edition)
              </div>
              <div style={{ fontSize: '0.8rem', color: '#BAE6FD' }}>
                Update your PC now in seconds — everyone else on your Wi-Fi will update automatically from you.
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusyUpdating}
            onClick={() => onApplyGitHubUpdate(githubUpdate)}
          >
            <Download size={15} />
            Update to v{githubUpdate.latestVersion}
          </button>
        </section>
      )}

      {/* Shown if a newer version is on Wi-Fi and waiting for manual retry or paused auto-sync */}
      {newerPeer && (
        <section className="peer-update-banner" aria-label="Newer version available on Wi-Fi">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                background: 'rgba(245, 158, 11, 0.2)',
                display: 'grid',
                placeItems: 'center'
              }}
            >
              <Zap size={19} color="#F59E0B" />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.94rem', color: '#FEF3C7' }}>
                v{newerPeer.appVersion} Ready from {newerPeer.peerName} on Wi-Fi
              </div>
              <div style={{ fontSize: '0.8rem', color: '#FDE68A' }}>
                Syncs directly over local Wi-Fi in seconds.
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-warm"
            disabled={isBusyUpdating}
            onClick={() => onUpdateFromPeer(newerPeer)}
          >
            <Download size={15} />
            Update Now
          </button>
        </section>
      )}

      {/* Live Active Hosts Section */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="section-header">
          <div>
            <div className="kicker">LIVE WI-FI ROOMS</div>
            <h2 className="h2">Active Hosts ({activeHostPeers.length})</h2>
          </div>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            Multiple hosts can run different games on the same Wi-Fi simultaneously
          </span>
        </div>

        {activeHostPeers.length === 0 ? (
          <div className="panel" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: 24, alignItems: 'center' }}>
            <div>
              <div className="kicker">READY TO PLAY</div>
              <h3 className="h2" style={{ fontSize: '1.35rem', marginBottom: 8 }}>
                Host the First Room on This Wi-Fi
              </h3>
              <p className="muted" style={{ margin: '0 0 16px' }}>
                Click <strong>Host New Room</strong> to choose any of the 12 built-in games (or your own added game pack). Everyone else on the same Wi-Fi sees your room instantly—or jump in solo with AI bots right now.
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={() => onOpenHostModal()}>
                  <Plus size={15} />
                  Host a Room
                </button>
                <button type="button" className="btn btn-ghost" onClick={onNavigateVault}>
                  <Gamepad2 size={15} />
                  Browse All {games.length} Games
                </button>
              </div>
            </div>

            <div
              style={{
                background: 'rgba(6, 9, 17, 0.55)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--r-lg)',
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 8
              }}
            >
              <div className="kicker" style={{ marginBottom: 2 }}>QUICK-HOST FAVORITES</div>
              {games.slice(0, 4).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onOpenHostModal(g.id)}
                  style={{
                    appearance: 'none',
                    border: '1px solid var(--border-subtle)',
                    background: 'rgba(255,255,255,0.03)',
                    color: 'var(--ink-1)',
                    borderRadius: 10,
                    padding: '9px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer'
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ width: 8, height: 22, borderRadius: 99, background: g.accent }} />
                    <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                      {g.code}. {g.title}
                    </span>
                  </span>
                  <ArrowRight size={14} color="#8898B6" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="hosts-grid">
            {activeHostPeers.map((peer) => {
              const room = peer.hostedRoom!;
              const game = games.find((g) => g.id === room.gameId);
              const totalOccupants = room.playerCount + room.botCount;
              const isFull = totalOccupants >= room.maxPlayers && room.botCount === 0;
              const joinKey = `${room.hostIp}:${room.wsPort}`;

              return (
                <article key={peer.peerId} className="host-card">
                  <div className="host-card-art">
                    <GameArtCanvas
                      rendererKey={game?.rendererKey || 'custom'}
                      accent={game?.accent}
                      accent2={game?.accent2}
                      paused={reducedMotion}
                    />
                    <div className="host-card-art-badges">
                      <span className={`status-tag ${room.status === 'lobby' ? 'installed' : 'slot'}`}>
                        {room.status === 'lobby' ? '● IN LOBBY' : '▶ IN MATCH'}
                      </span>
                      <span className="status-tag slot tabular">v{room.appVersion}</span>
                    </div>
                  </div>

                  <div className="host-card-body">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.72rem',
                            color: game?.accent || '#38BDF8',
                            fontWeight: 700
                          }}
                        >
                          {room.gameTitle} • {room.mode}
                        </span>
                        <span className="ver-pill tabular">
                          {room.playerCount}/{room.maxPlayers}P{room.botCount > 0 ? ` +${room.botCount} AI` : ''}
                        </span>
                      </div>

                      <h3 className="h2" style={{ fontSize: '1.1rem', marginTop: 4 }}>
                        {room.roomName}
                      </h3>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          marginTop: 4,
                          fontSize: '0.78rem',
                          color: 'var(--ink-3)',
                          fontFamily: 'var(--font-mono)'
                        }}
                      >
                        <Crown size={13} color="#F59E0B" />
                        <span>{room.hostName}</span>
                        <span>•</span>
                        <span>{room.hostIp}:{room.wsPort}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                      {peer.isNewerThanLocal && room.canServeUpdate && (
                        <button
                          type="button"
                          className="btn btn-warm"
                          style={{ flex: 1 }}
                          disabled={isBusyUpdating}
                          onClick={() => onUpdateFromPeer(peer)}
                        >
                          <Download size={14} />
                          Sync v{room.appVersion}
                        </button>
                      )}
                      <button
                        type="button"
                        className={peer.isSelf ? 'btn btn-ok' : 'btn btn-primary'}
                        style={{ flex: 1 }}
                        disabled={!peer.isSelf && (isFull || joiningKey === joinKey)}
                        onClick={() =>
                          peer.isSelf
                            ? onOpenActiveLobby()
                            : handleJoin(room.hostIp, room.wsPort, joinKey)
                        }
                      >
                        {peer.isSelf
                          ? 'Open Your Lobby'
                          : joiningKey === joinKey
                            ? 'Joining...'
                            : isFull
                              ? 'Room Full'
                              : 'Join Host'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact Wi-Fi Players Strip */}
      <section className="panel" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
            Players on Same Wi-Fi ({peers.length})
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: '#86EFAC' }}>
            ● Wi-Fi Auto-Sync Active
          </span>
        </div>

        <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
          {peers.map((p) => (
            <div
              key={p.peerId}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 11px',
                borderRadius: 'var(--r-md)',
                background: 'rgba(255,255,255,0.04)',
                border: p.isNewerThanLocal
                  ? '1px solid rgba(245, 158, 11, 0.5)'
                  : '1px solid var(--border-subtle)',
                fontSize: '0.8rem'
              }}
            >
              <span
                className="pulse-dot"
                style={{
                  background: p.isSelf ? '#38BDF8' : p.isNewerThanLocal ? '#F59E0B' : '#22C55E',
                  boxShadow: 'none'
                }}
              />
              <strong>{p.peerName}{p.isSelf ? ' (You)' : ''}</strong>
              <span className="ver-pill tabular">v{p.appVersion}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
