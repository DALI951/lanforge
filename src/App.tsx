import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
    }, 3200);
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
      showToast(`Joined "${room.roomName}"`);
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
      { id: 'nav-play', label: 'Go to Wi-Fi Hosts', section: 'Navigation', run: () => setTab('play') },
      { id: 'nav-vault', label: 'Go to Games Library', section: 'Navigation', run: () => setTab('vault') },
      { id: 'import-pack', label: 'Add New Game Pack (.zip)', section: 'Games', run: () => handleImportGamePack() },
      { id: 'profile', label: 'Edit Player Name & Wi-Fi Sync', section: 'Settings', run: () => setProfileModalOpen(true) }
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

  return (
    <div className={`app-shell ${reducedMotion ? 'reduced-motion' : ''}`}>
      {/* Custom Frameless Titlebar */}
      <header className="titlebar">
        <div className="titlebar-left">
          <div className="app-brand">
            <img src="./icon.png" alt="" />
            <span className="app-brand-name">LANFORGE</span>
          </div>
          <span className={`ver-pill tabular ${diagnostics?.usingHotOverlay ? 'is-overlay' : ''}`}>
            v{diagnostics?.appVersion || '2.1.0'}
            {diagnostics?.isOwnerEdition ? ' • OWNER' : ''}
          </span>
        </div>

        <div className="titlebar-center no-drag">
          <button type="button" className="cmd-trigger" onClick={() => setCmdOpen(true)}>
            <Search size={13} />
            <span>Search games or hosts...</span>
            <span className="kbd">Ctrl K</span>
          </button>
        </div>

        <div className="titlebar-right no-drag">
          {diagnostics?.isOwnerEdition && githubUpdate?.updateAvailable && (
            <button
              type="button"
              className="update-alert-pill"
              style={{
                borderColor: 'rgba(56, 189, 248, 0.6)',
                background: 'rgba(56, 189, 248, 0.18)',
                color: '#BAE6FD'
              }}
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

          {profile && (
            <button
              type="button"
              className="cmd-trigger"
              style={{ padding: '4px 10px 4px 5px', gap: 7, color: 'var(--ink-1)' }}
              onClick={() => setProfileModalOpen(true)}
              title="Click to change your player name"
            >
              <span
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 6,
                  background: profile.avatarColor,
                  color: '#060911',
                  display: 'grid',
                  placeItems: 'center',
                  fontFamily: 'var(--font-display)',
                  fontWeight: 900,
                  fontSize: '0.62rem'
                }}
              >
                {profile.avatarBadge}
              </span>
              <span style={{ fontWeight: 700, fontSize: '0.76rem' }}>{profile.displayName}</span>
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
              <Square size={12} />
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

      {/* Main Split Workspace */}
      <div className="workspace">
        <aside className="rail">
          <div>
            <div className="rail-section-label">LAN PARTY</div>
            <nav className="rail-nav" aria-label="Main navigation">
              <button
                type="button"
                className={`rail-item ${tab === 'play' ? 'is-active' : ''}`}
                onClick={() => setTab('play')}
              >
                <span className="rail-item-left">
                  <Radio size={17} />
                  <span>Wi-Fi Hosts</span>
                </span>
                <span className={`rail-badge tabular ${activeHostsCount > 0 ? 'is-live' : ''}`}>
                  {activeHostsCount}
                </span>
              </button>

              {activeRoom && (
                <button
                  type="button"
                  className={`rail-item ${tab === 'lobby' ? 'is-active' : ''}`}
                  onClick={() => setTab('lobby')}
                >
                  <span className="rail-item-left">
                    <Users size={17} />
                    <span>Active Lobby</span>
                  </span>
                  <span className="rail-badge is-live tabular">
                    {activeRoom.players.length}/{activeRoom.maxPlayers}
                  </span>
                </button>
              )}

              <button
                type="button"
                className={`rail-item ${tab === 'vault' ? 'is-active' : ''}`}
                onClick={() => setTab('vault')}
              >
                <span className="rail-item-left">
                  <Gamepad2 size={17} />
                  <span>Games</span>
                </span>
                <span className="rail-badge tabular">{games.length}</span>
              </button>
            </nav>

            <button
              type="button"
              className="btn btn-primary rail-host-cta"
              onClick={() => openHostModal()}
            >
              <Plus size={16} />
              Host Wi-Fi Room
            </button>
          </div>

          {profile && (
            <div
              className="rail-profile"
              role="button"
              tabIndex={0}
              onClick={() => setProfileModalOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setProfileModalOpen(true);
              }}
              title="Edit player name and Wi-Fi auto-update settings"
            >
              <span className="avatar-circle" style={{ background: profile.avatarColor }}>
                {profile.avatarBadge}
              </span>
              <div className="profile-meta">
                <div className="profile-name">{profile.displayName}</div>
                <div className="profile-sub">
                  {profile.autoUpdateFromLan ? 'Auto Wi-Fi Sync ON' : 'Wi-Fi Sync Manual'}
                </div>
              </div>
              <Settings size={15} color="#8898B6" />
            </div>
          )}
        </aside>

        <main className="stage">
          {tab === 'play' && (
            <LanBrowserView
              peers={peers}
              games={games}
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
