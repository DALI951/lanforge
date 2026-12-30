import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  Download,
  Gamepad2,
  Globe,
  Play,
  Plus,
  RefreshCw,
  Wifi,
  Zap
} from 'lucide-react';
import type { GameDefinition, LanPeerInfo, RuntimeDiagnostics, UpdateCheckResult } from '@shared/types';
import { GameArtCanvas } from '@/components/GameArtCanvas';

interface LanBrowserViewProps {
  peers: LanPeerInfo[];
  games: GameDefinition[];
  selfPlayerId?: string;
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
  onCopyNotice?: (msg: string) => void;
}

const FEATURED_PRIORITY = [
  '18-zombie-siege',
  '16-strike-1-6',
  '01-ricochet-tank-arena',
  '17-shadow-signal',
  '05-neon-bumper-soccer',
  '20-sky-fall-hexagon'
];

export const LanBrowserView: React.FC<LanBrowserViewProps> = ({
  peers,
  games,
  selfPlayerId,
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
  onNavigateVault,
  onCopyNotice
}) => {
  const [manualHost, setManualHost] = useState('');
  const [joiningKey, setJoiningKey] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [spotlightIdx, setSpotlightIdx] = useState(0);

  const featuredGames = useMemo(() => {
    const picked: GameDefinition[] = [];
    for (const id of FEATURED_PRIORITY) {
      const found = games.find((g) => g.id === id);
      if (found) picked.push(found);
    }
    return picked.length > 0 ? picked : games.slice(0, 6);
  }, [games]);

  const spotlight = featuredGames[spotlightIdx % Math.max(1, featuredGames.length)] ?? games[0];
  const activeHostPeers = peers.filter((p) => p.hostedRoom !== null);
  const newerPeer =
    peers.find(
      (p) => p.isNewerThanLocal && p.shareUpdates && p.updatePort > 0 && (p.depsCompatible || p.hasStandaloneExe)
    ) ?? null;

  const localIp = diagnostics?.localIps[0] || '127.0.0.1';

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
      {/* Asymmetric Command Deck: Left Featured Spotlight + Right Wi-Fi Radar Console */}
      <section className="lan-deck-grid">
        {spotlight && (
          <div className="spotlight-card">
            <div className="spotlight-canvas-wrap">
              <GameArtCanvas
                rendererKey={spotlight.rendererKey}
                accent={spotlight.accent}
                accent2={spotlight.accent2}
                paused={reducedMotion}
              />
            </div>
            <div className="spotlight-scrim" />

            <div className="spotlight-content">
              <div className="spotlight-topbar">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="status-tag installed">FEATURED #{spotlight.code}</span>
                  <span className="status-tag slot tabular">
                    {spotlight.minPlayers}–{spotlight.maxPlayers}P • {spotlight.pace}
                  </span>
                </div>

                {featuredGames.length > 1 && (
                  <div className="spotlight-pager">
                    <button
                      type="button"
                      className="win-btn"
                      style={{ width: 24, height: 22 }}
                      aria-label="Previous featured game"
                      onClick={() =>
                        setSpotlightIdx((i) => (i - 1 + featuredGames.length) % featuredGames.length)
                      }
                    >
                      <ChevronLeft size={14} />
                    </button>
                    {featuredGames.map((fg, idx) => (
                      <button
                        key={fg.id}
                        type="button"
                        className={`spotlight-dot ${idx === spotlightIdx % featuredGames.length ? 'is-active' : ''}`}
                        aria-label={`Spotlight ${fg.title}`}
                        onClick={() => setSpotlightIdx(idx)}
                      />
                    ))}
                    <button
                      type="button"
                      className="win-btn"
                      style={{ width: 24, height: 22 }}
                      aria-label="Next featured game"
                      onClick={() => setSpotlightIdx((i) => (i + 1) % featuredGames.length)}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>

              <div>
                <div className="kicker" style={{ color: spotlight.accent }}>
                  {spotlight.slogan}
                </div>
                <h1 className="spotlight-title">{spotlight.title}</h1>
                <p className="spotlight-pitch">{spotlight.pitch}</p>
              </div>

              <div className="spotlight-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onOpenHostModal(spotlight.id)}
                >
                  <Play size={15} />
                  Host {spotlight.title.split('—')[0].trim()}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => onOpenHostModal()}>
                  <Plus size={15} />
                  Host Any Game
                </button>
                <button type="button" className="btn btn-ghost" onClick={onNavigateVault}>
                  <Gamepad2 size={15} />
                  All {games.length} Games
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Wi-Fi Radar & Direct Connect Console */}
        <aside className="radar-deck" aria-label="Local Wi-Fi Radar">
          <div className="radar-head">
            <span className="radar-badge">
              <span className="pulse-dot" aria-hidden="true" />
              Wi-Fi Radar Live
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
              onClick={onRefresh}
              title="Rescan Wi-Fi for hosts"
            >
              <RefreshCw size={13} />
              Rescan
            </button>
          </div>

          <div className="radar-metrics">
            <div className="radar-metric">
              <span className="radar-metric-val tabular" style={{ color: activeHostPeers.length > 0 ? 'var(--accent-ok)' : 'var(--ink-1)' }}>
                {activeHostPeers.length}
              </span>
              <span className="radar-metric-label">Hosts</span>
            </div>
            <div className="radar-metric">
              <span className="radar-metric-val tabular">{peers.length}</span>
              <span className="radar-metric-label">On Wi-Fi</span>
            </div>
            <div className="radar-metric">
              <span className="radar-metric-val tabular" style={{ color: 'var(--accent)' }}>
                {games.length}
              </span>
              <span className="radar-metric-label">Games</span>
            </div>
          </div>

          <div className="radar-ip-row">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--ink-2)' }}>
              <Wifi size={14} color="var(--accent-ok)" />
              <span>Your IP</span>
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <strong className="tabular" style={{ color: 'var(--ink-1)' }}>{localIp}</strong>
              <button
                type="button"
                className="win-btn"
                style={{ width: 26, height: 24 }}
                aria-label="Copy local IP"
                title="Copy Wi-Fi IP"
                onClick={() => {
                  navigator.clipboard?.writeText(localIp).catch(() => {});
                  onCopyNotice?.(`Copied Wi-Fi IP: ${localIp}`);
                }}
              >
                <Copy size={13} />
              </button>
            </div>
          </div>

          <form onSubmit={handleManualJoin} className="direct-join-form">
            <input
              className="input tabular"
              style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', minHeight: 36 }}
              value={manualHost}
              onChange={(e) => setManualHost(e.target.value)}
              placeholder="Direct IP:Port (optional)"
              aria-label="Direct Host IP and Port"
            />
            <button
              type="submit"
              className="btn btn-ghost"
              style={{ minHeight: 36, paddingInline: 12 }}
              disabled={joiningKey === 'manual'}
            >
              <Globe size={14} />
              Join
            </button>
          </form>
        </aside>
      </section>

      {joinError && (
        <div
          style={{
            background: 'rgba(255, 69, 94, 0.14)',
            border: '1px solid rgba(255, 69, 94, 0.42)',
            borderRadius: 'var(--r-md)',
            padding: '10px 14px',
            color: '#FFA3B0',
            fontSize: '0.83rem'
          }}
        >
          {joinError}
        </div>
      )}

      {/* Owner Edition ONLY: New GitHub Release Banner */}
      {diagnostics?.isOwnerEdition && githubUpdate?.updateAvailable && (
        <section className="peer-update-banner is-owner-release" aria-label="New LANForge release ready for Owner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'rgba(92, 225, 230, 0.18)',
                display: 'grid',
                placeItems: 'center'
              }}
            >
              <Zap size={18} color="#5CE1E6" />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#ECFEFF' }}>
                Release v{githubUpdate.latestVersion} Ready (Owner Edition)
              </div>
              <div style={{ fontSize: '0.78rem', color: '#A5F3FC' }}>
                Updates your PC in seconds — friends on your Wi-Fi auto-sync directly from you.
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-ok"
            disabled={isBusyUpdating}
            onClick={() => onApplyGitHubUpdate(githubUpdate)}
          >
            <Download size={15} />
            Install v{githubUpdate.latestVersion}
          </button>
        </section>
      )}

      {/* Wi-Fi Peer Update Banner */}
      {newerPeer && (
        <section className="peer-update-banner" aria-label="Newer version available on Wi-Fi">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'rgba(255, 107, 43, 0.2)',
                display: 'grid',
                placeItems: 'center'
              }}
            >
              <Zap size={18} color="#FF944D" />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#FFF0E6' }}>
                v{newerPeer.appVersion} Available from {newerPeer.peerName} on Wi-Fi
              </div>
              <div style={{ fontSize: '0.78rem', color: '#FFD4B8' }}>
                Syncs directly over local Wi-Fi in under 2 seconds.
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
            Sync Now
          </button>
        </section>
      )}

      {/* Live Active Hosts OR 1-Click Quick-Launch Shelf */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="section-header">
          <div>
            <div className="kicker">MULTI-HOST WI-FI ARENA</div>
            <h2 className="h2">
              {activeHostPeers.length > 0
                ? `Live Rooms on Your Wi-Fi (${activeHostPeers.length})`
                : 'No Active Rooms Yet — 1-Click Quick Host'}
            </h2>
          </div>
          <span className="muted" style={{ fontSize: '0.79rem' }}>
            Anyone can host simultaneously • 1–10 players with AI bots
          </span>
        </div>

        {activeHostPeers.length === 0 ? (
          <div className="quick-launch-grid">
            {featuredGames.slice(0, 6).map((g) => (
              <button
                key={g.id}
                type="button"
                className="quick-tile"
                style={{ '--tile-accent': g.accent } as React.CSSProperties}
                onClick={() => onOpenHostModal(g.id)}
              >
                <div className="quick-tile-art">
                  <GameArtCanvas
                    rendererKey={g.rendererKey}
                    accent={g.accent}
                    accent2={g.accent2}
                    paused={reducedMotion}
                  />
                  <div className="host-card-art-badges">
                    <span className="status-tag slot tabular">#{g.code}</span>
                    <span className="status-tag installed">{g.minPlayers}–{g.maxPlayers}P</span>
                  </div>
                </div>
                <div className="quick-tile-body">
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 800,
                        fontSize: '0.9rem',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {g.title.split('—')[0].trim()}
                    </div>
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.67rem',
                        color: g.accent,
                        marginTop: 2
                      }}
                    >
                      {g.defaultMode}
                    </div>
                  </div>
                  <ArrowRight size={15} color="var(--ink-3)" style={{ flexShrink: 0 }} />
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="hosts-grid">
            {activeHostPeers.map((peer) => {
              const room = peer.hostedRoom!;
              const game = games.find((g) => g.id === room.gameId);
              const totalOccupants = room.playerCount + room.botCount;
              const canRejoinSaved = Boolean(
                selfPlayerId &&
                  room.status === 'playing' &&
                  room.disconnectedPlayerIds?.includes(selfPlayerId)
              );
              const isFull = !canRejoinSaved && totalOccupants >= room.maxPlayers && room.botCount === 0;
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
                      <span className={`status-tag ${room.status === 'lobby' || canRejoinSaved ? 'installed' : 'slot'}`}>
                        {canRejoinSaved
                          ? '↺ REJOIN SAVED'
                          : room.status === 'lobby'
                            ? '● IN LOBBY'
                            : '▶ IN MATCH'}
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
                            fontSize: '0.7rem',
                            color: game?.accent || 'var(--accent)',
                            fontWeight: 700
                          }}
                        >
                          {room.gameTitle} • {room.mode}
                        </span>
                        <span className="ver-pill tabular">
                          {room.playerCount}/{room.maxPlayers}P{room.botCount > 0 ? ` +${room.botCount} AI` : ''}
                        </span>
                      </div>

                      <h3 className="h2" style={{ fontSize: '1.12rem', marginTop: 4 }}>
                        {room.roomName}
                      </h3>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          marginTop: 4,
                          fontSize: '0.75rem',
                          color: 'var(--ink-3)',
                          fontFamily: 'var(--font-mono)'
                        }}
                      >
                        <Crown size={12} color="#FFB020" />
                        <span>{room.hostName}</span>
                        <span>•</span>
                        <span className="tabular">{room.hostIp}:{room.wsPort}</span>
                      </div>
                    </div>

                    {/* Visual Slot Occupancy Meter */}
                    <div className="slot-meter" aria-hidden="true">
                      {Array.from({ length: room.maxPlayers }).map((_, idx) => {
                        const cls =
                          idx < room.playerCount
                            ? 'is-human'
                            : idx < room.playerCount + room.botCount
                              ? 'is-bot'
                              : '';
                        return <span key={idx} className={`slot-meter-pip ${cls}`} />;
                      })}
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
                        className={peer.isSelf || canRejoinSaved ? 'btn btn-ok' : 'btn btn-primary'}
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
                            : canRejoinSaved
                              ? 'Rejoin Match (Saved)'
                              : isFull
                                ? 'Room Full'
                                : room.status === 'playing'
                                  ? 'Join Match'
                                  : 'Join Room'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom Wi-Fi Peers Dock */}
      <section className="peers-strip" aria-label="Detected PCs on same Wi-Fi">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: 'var(--ink-3)',
              textTransform: 'uppercase'
            }}
          >
            Wi-Fi Peers ({peers.length})
          </span>

          {peers.map((p) => (
            <div key={p.peerId} className={`peer-chip ${p.isNewerThanLocal ? 'is-newer' : ''}`}>
              <span
                className="pulse-dot"
                style={{
                  background: p.isSelf ? 'var(--accent)' : p.isNewerThanLocal ? 'var(--accent-warm)' : 'var(--accent-ok)',
                  boxShadow: 'none'
                }}
              />
              <strong style={{ fontSize: '0.79rem' }}>
                {p.peerName}
                {p.isSelf ? ' (You)' : ''}
              </strong>
              <span className="ver-pill tabular">v{p.appVersion}</span>
            </div>
          ))}
        </div>

        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.69rem', color: 'var(--accent-ok)' }}>
          ● Auto Wi-Fi Sync Ready
        </span>
      </section>
    </div>
  );
};
