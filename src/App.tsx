import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Gamepad2,
  Minus,
  Plus,
  Radio,
  Search,
  Settings,
  Square,
  Users,
  X,
  Zap
} from 'lucide-react';
import type {
  ActiveRoomState,
  GameDefinition,
  LanPeerInfo,
  RuntimeDiagnostics,
  UpdateCheckResult,
  UpdateProgressEvent,
  UserProfile
} from '@shared/types';
import { CommandPalette, type CommandAction } from '@/components/CommandPalette';
import { HostRoomModal } from '@/components/HostRoomModal';
import { ProfileModal } from '@/components/ProfileModal';
import { UpdateModal } from '@/components/UpdateModal';
import { WelcomeNameModal } from '@/components/WelcomeNameModal';
import { ActiveLobbyView } from '@/views/ActiveLobbyView';
import { GameVaultView } from '@/views/GameVaultView';
import { LanBrowserView } from '@/views/LanBrowserView';
import { getBuiltInGameModule } from '@/games/registry';

type TabId = 'play' | 'vault' | 'lobby';

function enrichGamesWithBuiltIns(list: GameDefinition[]): GameDefinition[] {
  return list.map((g) => {
    const mod = getBuiltInGameModule(g.id);
    if (mod && g.moduleStatus !== 'external') {
      return {
        ...g,
        moduleStatus: 'builtin',
        version: mod.version,
        edition: 'PLAYABLE • 1–10P'
      };
    }
    return g;
  });
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('play');
  const stageRef = useRef<HTMLElement | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [games, setGames] = useState<GameDefinition[]>([]);
  const [peers, setPeers] = useState<LanPeerInfo[]>([]);
  const [activeRoom, setActiveRoom] = useState<ActiveRoomState | null>(null);
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null);

  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [hostModalGameId, setHostModalGameId] = useState<string | undefined>(undefined);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [githubUpdate, setGithubUpdate] = useState<UpdateCheckResult | null>(null);
  const [checkingGitHub, setCheckingGitHub] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const isBusyUpdating = Boolean(
    updateProgress && ['checking', 'downloading', 'verifying', 'applying'].includes(updateProgress.phase)
  );

  // Initial bootstrap & IPC subscriptions
  useEffect(() => {
    const api = window.lanforge;
    if (!api) return;

    Promise.all([
      api.profile.get(),
      api.games.list(),
      api.lan.getPeers(),
      api.lan.getActiveRoom(),
      api.updates.getDiagnostics()
    ]).then(([prof, gameList, peerList, room, diag]) => {
      setProfile(prof);
      setGames(enrichGamesWithBuiltIns(gameList));
      setPeers(peerList);
      setActiveRoom(room);
      setDiagnostics(diag);
      if (diag.isOwnerEdition) {
        api.updates.checkGitHub().then(setGithubUpdate).catch(() => {});
      }
    });

    const unsubPeers = api.lan.onPeersUpdated(setPeers);
    const unsubRoom = api.lan.onRoomUpdated((room) => {
      setActiveRoom(room);
      if (!room) {
        setTab((prev) => (prev === 'lobby' ? 'play' : prev));
      }
    });
    const unsubProgress = api.updates.onProgress((ev) => {
      setUpdateProgress(ev);
    });

    return () => {
      unsubPeers();
      unsubRoom();
      unsubProgress();
    };
  }, []);

  // Reset stage scroll position whenever switching primary views
  useEffect(() => {
    stageRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  // Global Ctrl+K quick launcher
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const newerPeer = useMemo(
    () =>
      peers.find(
        (p) => p.isNewerThanLocal && p.shareUpdates && p.updatePort > 0 && (p.depsCompatible || p.hasStandaloneExe)
      ) ?? null,
    [peers]
  );

  const activeHostsCount = useMemo(
    () => peers.filter((p) => p.hostedRoom !== null).length,
    [peers]
  );

  const openHostModal = useCallback((gameId?: string) => {
    setHostModalGameId(gameId);
    setHostModalOpen(true);
  }, []);

  const handleHostConfirm = useCallback(
    async (params: { roomName: string; gameId: string; mode: string; maxPlayers: number }) => {
      const room = await window.lanforge.lan.hostRoom(params);
      setActiveRoom(room);
      setTab('lobby');
      showToast(`Hosting "${room.roomName}" on Wi-Fi`);
    },
    [showToast]
  );

  const handleJoinRoom = useCallback(
    async (ip: string, port: number) => {
      const room = await window.lanforge.lan.joinRoom(ip, port);
      setActiveRoom(room);
      setTab('lobby');
      showToast(
        room.status === 'playing'
          ? `Rejoined "${room.roomName}" in progress!`
          : `Joined "${room.roomName}"`
      );
    },
    [showToast]
  );

  const handleUpdateFromPeer = useCallback(
    async (peer: LanPeerInfo) => {
      if (isBusyUpdating) return;
      const check = await window.lanforge.updates.checkPeer(peer.ip, peer.updatePort, peer.peerName);
      if (check.error) {
        showToast(check.error);
        return;
      }
      if (!check.updateAvailable) {
        showToast(`Already up to date with ${peer.peerName}.`);
        return;
      }
      await window.lanforge.updates.applyUpdate(check);
    },
    [isBusyUpdating, showToast]
  );

  const handleCheckGitHub = useCallback(async () => {
    if (!diagnostics?.isOwnerEdition || checkingGitHub || isBusyUpdating) return;
    setCheckingGitHub(true);
    try {
      const res = await window.lanforge.updates.checkGitHub();
      setGithubUpdate(res);
      if (res.updateAvailable) {
        showToast(`New version v${res.latestVersion} detected!`);
      } else if (res.error) {
        showToast(`Update check failed: ${res.error}`);
      } else {
        showToast(`Up to date (v${res.currentVersion}).`);
      }
    } finally {
      setCheckingGitHub(false);
    }
  }, [diagnostics?.isOwnerEdition, checkingGitHub, isBusyUpdating, showToast]);

  const handleApplyGitHubUpdate = useCallback(
    async (target: UpdateCheckResult) => {
      if (isBusyUpdating) return;
      await window.lanforge.updates.applyUpdate(target);
    },
    [isBusyUpdating]
  );

  const handleImportGamePack = useCallback(async () => {
    const res = await window.lanforge.games.importPack();
    if (res.ok && res.games && res.game) {
      setGames(enrichGamesWithBuiltIns(res.games));
      showToast(`Added "${res.game.title}" to your games!`);
    } else if (res.error) {
      showToast(`Could not add game: ${res.error}`);
    }
  }, [showToast]);

  const handleRemoveExternal = useCallback(
    async (gameId: string) => {
      const updated = await window.lanforge.games.removeExternal(gameId);
      setGames(enrichGamesWithBuiltIns(updated));
      showToast('Removed added game.');
    },
    [showToast]
  );

  const commandActions: CommandAction[] = useMemo(() => {
    const base: CommandAction[] = [
      { id: 'host', label: 'Host a New Wi-Fi Room', section: 'LAN', hint: '1–10P', run: () => openHostModal() },
      { id: 'nav-play', label: 'Go to Live LAN Radar', section: 'Navigation', run: () => setTab('play') },
      { id: 'nav-vault', label: `Browse All ${games.length} Games`, section: 'Navigation', run: () => setTab('vault') },
      { id: 'import-pack', label: 'Add New Game Pack (.zip)', section: 'Games', run: () => handleImportGamePack() },
      { id: 'profile', label: 'Player Profile & Wi-Fi Sync', section: 'Settings', run: () => setProfileModalOpen(true) }
    ];
    if (diagnostics?.isOwnerEdition) {
      base.push({
        id: 'owner-check-updates',
        label: 'Check for New Release (Owner)',
        section: 'Owner',
        hint: 'GitHub',
        run: () => void handleCheckGitHub()
      });
    }
    for (const g of games) {
      base.push({
        id: `host-${g.id}`,
        label: `Host: ${g.code}. ${g.title}`,
        section: 'Play Now',
        hint: g.categoryLabel,
        run: () => openHostModal(g.id)
      });
    }
    return base;
  }, [games, diagnostics?.isOwnerEdition, openHostModal, handleImportGamePack, handleCheckGitHub]);

  const reducedMotion = Boolean(profile?.reducedMotion);
  const inLiveMatch = Boolean(activeRoom && activeRoom.status === 'playing' && tab === 'lobby');

  return (
    <div className={`app-shell ${reducedMotion ? 'reduced-motion' : ''}`}>
      {/* Top Frameless Command Titlebar */}
      <header className="titlebar">
        <div className="titlebar-left">
          <div className="app-brand">
            <span className="app-brand-mark">
              <img src="./icon.png" alt="" />
            </span>
            <span className="app-brand-name">
              LAN<span>FORGE</span>
            </span>
          </div>

          <span className={`ver-pill tabular ${diagnostics?.usingHotOverlay ? 'is-overlay' : ''}`}>
            v{diagnostics?.appVersion || '2.5.0'}
          </span>

          {diagnostics?.isOwnerEdition && (
            <span className="ver-pill is-owner">OWNER</span>
          )}
        </div>

        {/* Center Segmented Navigation Deck */}
        <nav className="titlebar-center no-drag" aria-label="Primary navigation">
          <div className="top-nav-deck" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'play'}
              className={`top-nav-tab ${tab === 'play' ? 'is-active' : ''}`}
              onClick={() => setTab('play')}
            >
              <Radio size={14} className="top-nav-icon" />
              <span>Live LAN</span>
              <span className={`top-nav-count tabular ${activeHostsCount > 0 ? 'is-live' : ''}`}>
                {activeHostsCount}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'vault'}
              className={`top-nav-tab ${tab === 'vault' ? 'is-active' : ''}`}
              onClick={() => setTab('vault')}
            >
              <Gamepad2 size={14} className="top-nav-icon" />
              <span>Games</span>
              <span className="top-nav-count tabular">{games.length}</span>
            </button>

            {activeRoom && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'lobby'}
                className={`top-nav-tab ${tab === 'lobby' ? 'is-active' : ''}`}
                onClick={() => setTab('lobby')}
              >
                <Users size={14} className="top-nav-icon" />
                <span>{activeRoom.status === 'playing' ? 'In Match' : 'Lobby'}</span>
                <span className="top-nav-count is-live tabular">
                  {activeRoom.players.length}/{activeRoom.maxPlayers}
                </span>
              </button>
            )}
          </div>

          <button
            type="button"
            className="cmd-trigger"
            onClick={() => setCmdOpen(true)}
            title="Quick search games & actions (Ctrl+K)"
          >
            <Search size={13} />
            <span className="kbd">Ctrl K</span>
          </button>
        </nav>

        <div className="titlebar-right no-drag">
          {diagnostics?.isOwnerEdition && githubUpdate?.updateAvailable && (
            <button
              type="button"
              className="update-alert-pill is-owner-update"
              disabled={isBusyUpdating}
              onClick={() => handleApplyGitHubUpdate(githubUpdate)}
            >
              <Zap size={12} />
              Update v{githubUpdate.latestVersion}
            </button>
          )}

          {newerPeer && (
            <button
              type="button"
              className="update-alert-pill"
              disabled={isBusyUpdating}
              onClick={() => handleUpdateFromPeer(newerPeer)}
            >
              <Zap size={12} />
              Sync v{newerPeer.appVersion}
            </button>
          )}

          <span className="wifi-status-pill tabular" title="Local Wi-Fi address">
            <span className="pulse-dot" aria-hidden="true" />
            {diagnostics?.localIps[0] || 'Wi-Fi'}
          </span>

          <div className="win-controls">
            <button
              type="button"
              className="win-btn"
              onClick={() => window.lanforge?.windowControls.minimize()}
              aria-label="Minimize"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className="win-btn"
              onClick={() => window.lanforge?.windowControls.toggleMaximize()}
              aria-label="Maximize"
            >
              <Square size={11} />
            </button>
            <button
              type="button"
              className="win-btn is-close"
              onClick={() => window.lanforge?.windowControls.close()}
              aria-label="Close"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace: Slim 68px Tactical Dock + Full-Bleed Stage */}
      <div className="workspace">
        <aside className="dock" aria-label="Quick navigation dock">
          <div className="dock-group">
            <button
              type="button"
              className={`dock-btn ${tab === 'play' ? 'is-active' : ''}`}
              onClick={() => setTab('play')}
              title="Live LAN Radar & Hosts"
              aria-label="Live LAN Radar"
            >
              <Radio size={20} />
              {activeHostsCount > 0 && (
                <span className="dock-pip tabular">{activeHostsCount}</span>
              )}
            </button>

            <button
              type="button"
              className={`dock-btn ${tab === 'vault' ? 'is-active' : ''}`}
              onClick={() => setTab('vault')}
              title={`Game Vault (${games.length} Games)`}
              aria-label="Game Vault"
            >
              <Gamepad2 size={20} />
            </button>

            {activeRoom && (
              <button
                type="button"
                className={`dock-btn ${tab === 'lobby' ? 'is-active' : ''}`}
                onClick={() => setTab('lobby')}
                title={`Active Room: ${activeRoom.roomName}`}
                aria-label="Active Lobby"
              >
                <Users size={20} />
                <span className="dock-pip tabular">{activeRoom.players.length}</span>
              </button>
            )}

            <div className="dock-divider" />

            <button
              type="button"
              className="dock-btn is-forge-cta"
              onClick={() => openHostModal()}
              title="Host a New Wi-Fi Room"
              aria-label="Host a New Wi-Fi Room"
            >
              <Plus size={22} strokeWidth={2.6} />
            </button>
          </div>

          <div className="dock-group">
            <button
              type="button"
              className="dock-btn"
              onClick={() => setProfileModalOpen(true)}
              title="Player Profile & Wi-Fi Sync Settings"
              aria-label="Settings"
            >
              <Settings size={19} />
            </button>

            {profile && (
              <button
                type="button"
                className="dock-avatar-btn"
                onClick={() => setProfileModalOpen(true)}
                title={`${profile.displayName} — Click to edit profile`}
                aria-label={`Player profile: ${profile.displayName}`}
              >
                <span className="avatar-circle" style={{ background: profile.avatarColor }}>
                  {profile.avatarBadge}
                </span>
              </button>
            )}
          </div>
        </aside>

        <main ref={stageRef} className="stage" style={inLiveMatch ? { padding: '14px 18px' } : undefined}>
          {tab === 'play' && (
            <LanBrowserView
              peers={peers}
              games={games}
              selfPlayerId={profile?.playerId}
              diagnostics={diagnostics}
              githubUpdate={githubUpdate}
              reducedMotion={reducedMotion}
              isBusyUpdating={isBusyUpdating}
              onRefresh={async () => {
                const updated = await window.lanforge.lan.refreshDiscovery();
                setPeers(updated);
                if (diagnostics?.isOwnerEdition) void handleCheckGitHub();
                showToast('Scanned local Wi-Fi for hosts.');
              }}
              onOpenHostModal={openHostModal}
              onOpenActiveLobby={() => setTab('lobby')}
              onJoinRoom={handleJoinRoom}
              onUpdateFromPeer={handleUpdateFromPeer}
              onApplyGitHubUpdate={handleApplyGitHubUpdate}
              onNavigateVault={() => setTab('vault')}
              onCopyNotice={showToast}
            />
          )}

          {tab === 'vault' && (
            <GameVaultView
              games={games}
              reducedMotion={reducedMotion}
              onHostGame={(gameId) => openHostModal(gameId)}
              onImportGamePack={handleImportGamePack}
              onRemoveExternal={handleRemoveExternal}
              onOpenGamesFolder={() => window.lanforge.games.openGamesFolder()}
            />
          )}

          {tab === 'lobby' && activeRoom && (
            <ActiveLobbyView
              room={activeRoom}
              games={games}
              reducedMotion={reducedMotion}
              onLeaveRoom={async () => {
                await window.lanforge.lan.leaveRoom();
                setActiveRoom(null);
                setTab('play');
              }}
              onHostUpdateConfig={async (patch) => {
                const next = await window.lanforge.lan.hostUpdateConfig(patch);
                if (next) setActiveRoom(next);
              }}
              onHostAddBot={async () => {
                const next = await window.lanforge.lan.hostAddBot();
                if (next) setActiveRoom(next);
              }}
              onHostRemovePlayer={async (id) => {
                const next = await window.lanforge.lan.hostRemovePlayer(id);
                if (next) setActiveRoom(next);
              }}
              onHostSetPlayerTeam={async (id, team) => {
                const next = await window.lanforge.lan.hostSetPlayerTeam(id, team);
                if (next) setActiveRoom(next);
              }}
              onHostSetStatus={async (st) => {
                const next = await window.lanforge.lan.hostSetStatus(st);
                if (next) setActiveRoom(next);
              }}
              onToggleReady={() => window.lanforge.lan.toggleReady()}
              onSetTeam={(tm) => window.lanforge.lan.setTeam(tm)}
              onSendChat={(txt) => window.lanforge.lan.sendChat(txt)}
              onCopyAddress={(addr) => {
                navigator.clipboard?.writeText(addr).catch(() => {});
                showToast(`Copied ${addr}`);
              }}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <HostRoomModal
        open={hostModalOpen}
        games={games}
        initialGameId={hostModalGameId}
        defaultRoomName={profile?.preferredRoomName || 'LAN Party Room'}
        onClose={() => setHostModalOpen(false)}
        onConfirm={handleHostConfirm}
      />

      {profile && (
        <WelcomeNameModal
          open={!profile.hasSetName}
          profile={profile}
          onComplete={async (next) => {
            const saved = await window.lanforge.profile.save(next);
            setProfile(saved);
            showToast(`Welcome, ${saved.displayName}!`);
          }}
        />
      )}

      {profile && (
        <ProfileModal
          open={profileModalOpen}
          profile={profile}
          diagnostics={diagnostics}
          githubUpdate={githubUpdate}
          checkingGitHub={checkingGitHub}
          isBusyUpdating={isBusyUpdating}
          onClose={() => setProfileModalOpen(false)}
          onSave={async (next) => {
            const saved = await window.lanforge.profile.save(next);
            setProfile(saved);
            showToast('Profile saved.');
          }}
          onCheckGitHub={handleCheckGitHub}
          onApplyGitHubUpdate={handleApplyGitHubUpdate}
          onExportBackup={async () => {
            const res = await window.lanforge.profile.exportBackup();
            if (res.ok) showToast('Profile backup saved.');
          }}
          onImportBackup={async () => {
            const res = await window.lanforge.profile.importBackup();
            if (res.ok && res.profile) {
              setProfile(res.profile);
              showToast('Profile restored!');
            } else if (res.error) {
              showToast(res.error);
            }
          }}
        />
      )}

      <CommandPalette
        open={cmdOpen}
        actions={commandActions}
        onClose={() => setCmdOpen(false)}
      />

      <UpdateModal
        progress={updateProgress}
        onCancel={() => window.lanforge.updates.cancelUpdate()}
        onDismiss={() => setUpdateProgress(null)}
      />

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
};
