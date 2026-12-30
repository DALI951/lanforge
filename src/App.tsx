import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CloudDownload,
  FileCode2,
  Gamepad2,
  Minus,
  Plus,
  Radio,
  Search,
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
import { UpdateModal } from '@/components/UpdateModal';
import { ActiveLobbyView } from '@/views/ActiveLobbyView';
import { BlueprintsView } from '@/views/BlueprintsView';
import { GameVaultView } from '@/views/GameVaultView';
import { LanBrowserView } from '@/views/LanBrowserView';
import { UpdatesNetworkView } from '@/views/UpdatesNetworkView';
import { getBuiltInGameModule } from '@/games/registry';

function enrichGamesWithBuiltIns(list: GameDefinition[]): GameDefinition[] {
  return list.map((g) => {
    const mod = getBuiltInGameModule(g.id);
    if (mod && g.moduleStatus === 'slot') {
      return {
        ...g,
        moduleStatus: 'builtin',
        version: mod.version,
        edition: 'PLAYABLE BUILT-IN'
      };
    }
    return g;
  });
}

type TabId = 'play' | 'vault' | 'lobby' | 'blueprints' | 'updates';

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('play');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [games, setGames] = useState<GameDefinition[]>([]);
  const [peers, setPeers] = useState<LanPeerInfo[]>([]);
  const [activeRoom, setActiveRoom] = useState<ActiveRoomState | null>(null);
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null);

  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [hostModalGameId, setHostModalGameId] = useState<string | undefined>(undefined);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [promptFocusGameId, setPromptFocusGameId] = useState<string | null>(null);

  const [githubCheck, setGithubCheck] = useState<UpdateCheckResult | null>(null);
  const [checkingGitHub, setCheckingGitHub] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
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
      if (prof.autoCheckUpdates) {
        api.updates.checkGitHub().then(setGithubCheck).catch(() => {});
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

  // Global Ctrl+K Command Palette shortcut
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
    () => peers.find((p) => p.isNewerThanLocal && p.shareUpdates && p.updatePort > 0) ?? null,
    [peers]
  );

  const activeHostsCount = useMemo(
    () => peers.filter((p) => p.hostedRoom !== null).length,
    [peers]
  );

  const hasAnyUpdate = Boolean(newerPeer || githubCheck?.updateAvailable);

  const openHostModal = useCallback((gameId?: string) => {
    setHostModalGameId(gameId);
    setHostModalOpen(true);
  }, []);

  const handleHostConfirm = useCallback(
    async (params: { roomName: string; gameId: string; mode: string; maxPlayers: number }) => {
      const room = await window.lanforge.lan.hostRoom(params);
      setActiveRoom(room);
      setTab('lobby');
      showToast(`Hosting "${room.roomName}" on Wi-Fi port ${room.wsPort}`);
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

  const handleCheckGitHub = useCallback(async () => {
    if (checkingGitHub) return;
    setCheckingGitHub(true);
    try {
      const res = await window.lanforge.updates.checkGitHub();
      setGithubCheck(res);
      if (res.updateAvailable) {
        showToast(`v${res.latestVersion} available on GitHub (${res.updateMode})`);
      } else if (!res.error) {
        showToast(`Up to date on v${res.currentVersion}`);
      }
    } finally {
      setCheckingGitHub(false);
    }
  }, [checkingGitHub, showToast]);

  const handleApplyUpdate = useCallback(async (target: UpdateCheckResult) => {
    if (isBusyUpdating) return;
    await window.lanforge.updates.applyUpdate(target);
  }, [isBusyUpdating]);

  const handleUpdateFromPeer = useCallback(
    async (peer: LanPeerInfo) => {
      if (isBusyUpdating) return;
      const check = await window.lanforge.updates.checkPeer(peer.ip, peer.updatePort, peer.peerName);
      if (check.error) {
        showToast(`Peer check failed: ${check.error}`);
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

  const handleImportGamePack = useCallback(async () => {
    const res = await window.lanforge.games.importPack();
    if (res.ok && res.games && res.game) {
      setGames(enrichGamesWithBuiltIns(res.games));
      showToast(`Installed game cartridge "${res.game.title}"!`);
    } else if (res.error) {
      showToast(`Import failed: ${res.error}`);
    }
  }, [showToast]);

  const handleInstallStarter = useCallback(async () => {
    const res = await window.lanforge.games.installStarterTemplate();
    if (res.ok && res.games && res.game) {
      setGames(enrichGamesWithBuiltIns(res.games));
      showToast(`Added "${res.game.title}" to Game Vault!`);
    } else if (res.error) {
      showToast(`Failed: ${res.error}`);
    }
  }, [showToast]);

  const handleRemoveExternal = useCallback(
    async (gameId: string) => {
      const updated = await window.lanforge.games.removeExternal(gameId);
      setGames(enrichGamesWithBuiltIns(updated));
      showToast('Removed external game cartridge.');
    },
    [showToast]
  );

  const handleOpenPrompt = useCallback((gameId: string) => {
    setPromptFocusGameId(gameId);
    setTab('blueprints');
  }, []);

  const commandActions: CommandAction[] = useMemo(() => {
    const base: CommandAction[] = [
      { id: 'host', label: 'Host a New Wi-Fi Room', section: 'LAN', hint: '1–10P', run: () => openHostModal() },
      { id: 'nav-play', label: 'Go to Wi-Fi Lobby Browser', section: 'Navigation', run: () => setTab('play') },
      { id: 'nav-vault', label: 'Go to Game Vault (12+ Games)', section: 'Navigation', run: () => setTab('vault') },
      { id: 'nav-prompts', label: 'Go to 12 Game Build Prompts', section: 'Navigation', run: () => setTab('blueprints') },
      { id: 'nav-updates', label: 'Go to Updates & Wi-Fi P2P Sync', section: 'Navigation', run: () => setTab('updates') },
      { id: 'check-gh', label: 'Check GitHub for Hot-Delta Updates', section: 'Updates', run: () => { setTab('updates'); handleCheckGitHub(); } },
      { id: 'import-pack', label: 'Import New Game Cartridge (.zip)', section: 'Games', run: () => handleImportGamePack() }
    ];
    for (const g of games) {
      base.push({
        id: `host-${g.id}`,
        label: `Host: ${g.code}. ${g.title}`,
        section: 'Quick Host',
        hint: g.categoryLabel,
        run: () => openHostModal(g.id)
      });
    }
    return base;
  }, [games, openHostModal, handleCheckGitHub, handleImportGamePack]);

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
            v{diagnostics?.appVersion || '1.0.0'}
            {diagnostics?.usingHotOverlay ? ' • HOT' : ''}
          </span>
        </div>

        <div className="titlebar-center no-drag">
          <button type="button" className="cmd-trigger" onClick={() => setCmdOpen(true)}>
            <Search size={13} />
            <span>Search games, hosts, prompts...</span>
            <span className="kbd">Ctrl K</span>
          </button>
        </div>

        <div className="titlebar-right no-drag">
          {hasAnyUpdate && (
            <button
              type="button"
              className="update-alert-pill"
              onClick={() => setTab('updates')}
            >
              <Zap size={12} />
              {newerPeer
                ? `Peer v${newerPeer.appVersion} Ready`
                : `GitHub v${githubCheck?.latestVersion} Ready`}
            </button>
          )}

          <span className="wifi-status-pill tabular" title="Active local Wi-Fi network">
            <span className="pulse-dot" aria-hidden="true" />
            {diagnostics?.localIps[0] || 'LAN'}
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
            <div className="rail-section-label">LAN PARTY HUB</div>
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
                  <span>Game Vault</span>
                </span>
                <span className="rail-badge tabular">{games.length}</span>
              </button>

              <button
                type="button"
                className={`rail-item ${tab === 'blueprints' ? 'is-active' : ''}`}
                onClick={() => setTab('blueprints')}
              >
                <span className="rail-item-left">
                  <FileCode2 size={17} />
                  <span>12 Game Prompts</span>
                </span>
                <span className="rail-badge tabular">12</span>
              </button>

              <button
                type="button"
                className={`rail-item ${tab === 'updates' ? 'is-active' : ''}`}
                onClick={() => setTab('updates')}
              >
                <span className="rail-item-left">
                  <CloudDownload size={17} />
                  <span>Updates &amp; P2P</span>
                </span>
                {hasAnyUpdate && <span className="rail-badge is-warn">NEW</span>}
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
              onClick={() => setTab('updates')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setTab('updates'); }}
              title="Edit player profile & peer update sharing"
            >
              <span className="avatar-circle" style={{ background: profile.avatarColor }}>
                {profile.avatarBadge}
              </span>
              <div className="profile-meta">
                <div className="profile-name">{profile.displayName}</div>
                <div className="profile-sub">
                  {profile.shareUpdatesOnLan ? 'LAN P2P Sharing ON' : 'LAN Sharing OFF'}
                </div>
              </div>
            </div>
          )}
        </aside>

        <main className="stage">
          {tab === 'play' && (
            <LanBrowserView
              peers={peers}
              games={games}
              diagnostics={diagnostics}
              reducedMotion={reducedMotion}
              isBusyUpdating={isBusyUpdating}
              onRefresh={async () => {
                const updated = await window.lanforge.lan.refreshDiscovery();
                setPeers(updated);
                showToast('Broadcasted Wi-Fi discovery ping.');
              }}
              onOpenHostModal={openHostModal}
              onOpenActiveLobby={() => setTab('lobby')}
              onJoinRoom={handleJoinRoom}
              onUpdateFromPeer={handleUpdateFromPeer}
              onNavigateVault={() => setTab('vault')}
            />
          )}

          {tab === 'vault' && (
            <GameVaultView
              games={games}
              reducedMotion={reducedMotion}
              onHostGame={(gameId) => openHostModal(gameId)}
              onOpenPrompt={handleOpenPrompt}
              onImportGamePack={handleImportGamePack}
              onInstallStarterTemplate={handleInstallStarter}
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
              onHostSetStatus={async (st) => {
                const next = await window.lanforge.lan.hostSetStatus(st);
                if (next) setActiveRoom(next);
              }}
              onToggleReady={() => window.lanforge.lan.toggleReady()}
              onSetTeam={(tm) => window.lanforge.lan.setTeam(tm)}
              onSendChat={(txt) => window.lanforge.lan.sendChat(txt)}
              onOpenPrompt={handleOpenPrompt}
            />
          )}

          {tab === 'blueprints' && (
            <BlueprintsView
              games={games}
              initialGameId={promptFocusGameId}
              onHostGame={(id) => openHostModal(id)}
            />
          )}

          {tab === 'updates' && profile && (
            <UpdatesNetworkView
              profile={profile}
              peers={peers}
              diagnostics={diagnostics}
              githubResult={githubCheck}
              checkingGitHub={checkingGitHub}
              isBusyUpdating={isBusyUpdating}
              onSaveProfile={async (next) => {
                const saved = await window.lanforge.profile.save(next);
                setProfile(saved);
                showToast('Profile saved & mirrored to backup.');
              }}
              onCheckGitHub={handleCheckGitHub}
              onApplyUpdate={handleApplyUpdate}
              onUpdateFromPeer={handleUpdateFromPeer}
              onExportBackup={async () => {
                const res = await window.lanforge.profile.exportBackup();
                if (res.ok) showToast('Exported profile backup JSON.');
              }}
              onImportBackup={async () => {
                const res = await window.lanforge.profile.importBackup();
                if (res.ok && res.profile) {
                  setProfile(res.profile);
                  showToast('Restored profile from backup!');
                } else if (res.error) {
                  showToast(res.error);
                }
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
