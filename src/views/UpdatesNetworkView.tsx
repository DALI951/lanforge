import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  Download,
  HardDriveDownload,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
  Wifi,
  Zap
} from 'lucide-react';
import type {
  LanPeerInfo,
  RuntimeDiagnostics,
  UpdateCheckResult,
  UserProfile
} from '@shared/types';

interface UpdatesNetworkViewProps {
  profile: UserProfile;
  peers: LanPeerInfo[];
  diagnostics: RuntimeDiagnostics | null;
  githubResult: UpdateCheckResult | null;
  checkingGitHub: boolean;
  isBusyUpdating: boolean;
  onSaveProfile: (next: UserProfile) => Promise<void>;
  onCheckGitHub: () => Promise<void>;
  onApplyUpdate: (target: UpdateCheckResult) => Promise<void>;
  onUpdateFromPeer: (peer: LanPeerInfo) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: () => Promise<void>;
}

const AVATAR_SWATCHES = ['#38BDF8', '#F59E0B', '#F43F5E', '#34D399', '#A78BFA', '#FB923C', '#22D3EE', '#F472B6'];

function fmtKb(bytes: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UpdatesNetworkView: React.FC<UpdatesNetworkViewProps> = ({
  profile,
  peers,
  diagnostics,
  githubResult,
  checkingGitHub,
  isBusyUpdating,
  onSaveProfile,
  onCheckGitHub,
  onApplyUpdate,
  onUpdateFromPeer,
  onExportBackup,
  onImportBackup
}) => {
  const [draft, setDraft] = useState<UserProfile>(profile);
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setDraft(profile);
  }, [profile]);

  const remotePeers = peers.filter((p) => !p.isSelf);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveProfile(draft);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1600);
  };

  return (
    <div className="stage-inner">
      <div className="section-header">
        <div>
          <div className="kicker">ZERO-UAC HOT-DELTA &amp; WI-FI PEER SYNC</div>
          <h1 className="h1">Updates, LAN Sync &amp; Identity</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            One person updates from GitHub—everyone else on the same Wi-Fi pulls the verified Zero-UAC Hot-Delta update directly from them in under 2 seconds.
          </p>
        </div>
      </div>

      {/* Dual-Source Update Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 0.85fr)', gap: 18, alignItems: 'start' }}>
        {/* Left: Peer-to-Peer Wi-Fi Update Matrix */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Zap size={18} color="#F59E0B" />
              <div>
                <h2 className="h2">Peer-to-Peer Wi-Fi Updates</h2>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  Pull newer versions directly from friends on the same Wi-Fi (0 internet needed)
                </div>
              </div>
            </div>
            <span className="status-tag installed tabular">
              PORT {diagnostics?.updateServerPort || '—'}
            </span>
          </div>

          <div
            style={{
              background: 'rgba(34, 197, 94, 0.08)',
              border: '1px solid rgba(34, 197, 94, 0.25)',
              borderRadius: 'var(--r-md)',
              padding: '11px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                Share My Version ({diagnostics?.appVersion ? `v${diagnostics.appVersion}` : 'v1.0.0'}) on Wi-Fi
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--ink-2)' }}>
                Lets peers with older versions update from your PC • Served{' '}
                <strong className="tabular">{diagnostics?.peerUpdatesServedCount ?? 0}</strong> LAN updates this session
              </div>
            </div>
            <button
              type="button"
              className={`btn ${draft.shareUpdatesOnLan ? 'btn-ok' : 'btn-ghost'}`}
              onClick={async () => {
                const next = { ...draft, shareUpdatesOnLan: !draft.shareUpdatesOnLan };
                setDraft(next);
                await onSaveProfile(next);
              }}
            >
              {draft.shareUpdatesOnLan ? 'Sharing ON' : 'Sharing OFF'}
            </button>
          </div>

          {remotePeers.length === 0 ? (
            <div
              style={{
                padding: 20,
                borderRadius: 'var(--r-md)',
                border: '1px dashed var(--border-subtle)',
                textAlign: 'center',
                color: 'var(--ink-3)',
                fontSize: '0.84rem'
              }}
            >
              No other LANForge PCs detected on Wi-Fi right now. Open LANForge on another PC connected to the same Wi-Fi to see live peer versions here.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {remotePeers.map((peer) => (
                <div
                  key={peer.peerId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '11px 14px',
                    borderRadius: 'var(--r-md)',
                    background: 'rgba(255,255,255,0.035)',
                    border: peer.isNewerThanLocal
                      ? '1px solid rgba(245, 158, 11, 0.45)'
                      : '1px solid var(--border-subtle)'
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Wifi size={14} color={peer.isNewerThanLocal ? '#F59E0B' : '#22C55E'} />
                      <strong>{peer.peerName}</strong>
                      <span className="ver-pill tabular">v{peer.appVersion}</span>
                      {peer.isNewerThanLocal && (
                        <span className="rail-badge is-warn">NEWER</span>
                      )}
                    </div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--ink-3)', marginTop: 3 }}>
                      {peer.ip}:{peer.updatePort} • {peer.depsCompatible ? 'Hot-Delta Compatible (Zero-UAC)' : 'Deps Changed (New Standalone .exe Needed)'}
                    </div>
                  </div>

                  {peer.isNewerThanLocal && peer.shareUpdates ? (
                    <button
                      type="button"
                      className="btn btn-warm"
                      disabled={isBusyUpdating}
                      onClick={() => onUpdateFromPeer(peer)}
                    >
                      <Download size={14} />
                      Update from Peer
                    </button>
                  ) : (
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--ink-3)' }}>
                      {peer.isNewerThanLocal ? 'Sharing Disabled' : 'Up to date'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: GitHub Releases Upstream */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <CloudDownload size={18} color="#38BDF8" />
              <div>
                <h2 className="h2">GitHub Releases</h2>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--ink-3)' }}>
                  {diagnostics?.githubRepo || 'DALI951/lanforge'}
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-ghost"
              disabled={checkingGitHub || isBusyUpdating}
              onClick={onCheckGitHub}
            >
              <RefreshCw size={14} />
              {checkingGitHub ? 'Checking...' : 'Check Now'}
            </button>
          </div>

          {githubResult ? (
            githubResult.error ? (
              <div style={{ fontSize: '0.82rem', color: '#FDA4AF', background: 'rgba(244,63,94,0.12)', padding: 12, borderRadius: 10 }}>
                {githubResult.error}
              </div>
            ) : githubResult.updateAvailable ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="status-tag installed">v{githubResult.latestVersion} AVAILABLE</span>
                  <span className="ver-pill">
                    {githubResult.updateMode === 'hot-delta'
                      ? `Hot-Delta • ${githubResult.changedFilesCount} files • ${fmtKb(githubResult.changedBytes)}`
                      : 'Full Standalone App (.exe)'}
                  </span>
                </div>
                {githubResult.releaseNotes && (
                  <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
                    {githubResult.releaseNotes.slice(0, 260)}
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isBusyUpdating}
                  onClick={() => onApplyUpdate(githubResult)}
                >
                  <Download size={15} />
                  {githubResult.updateMode === 'hot-delta'
                    ? 'Install Hot-Delta (<2s, Zero-UAC)'
                    : 'Download & Launch Standalone .exe'}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#86EFAC', fontSize: '0.86rem' }}>
                <CheckCircle2 size={17} />
                <span>You are running the latest GitHub release (v{githubResult.currentVersion}).</span>
              </div>
            )
          ) : (
            <div className="muted" style={{ fontSize: '0.83rem' }}>
              Click <strong>Check Now</strong> to inspect the latest GitHub Release for Zero-UAC hot-delta patches.
            </div>
          )}

          {/* Overlay Diagnostics */}
          {diagnostics && (
            <div
              style={{
                marginTop: 6,
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
                display: 'grid',
                gap: 6,
                fontFamily: 'var(--font-mono)',
                fontSize: '0.71rem',
                color: 'var(--ink-3)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Active / Bundled</span>
                <strong style={{ color: 'var(--ink-1)' }}>
                  v{diagnostics.appVersion} / v{diagnostics.bundledVersion}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Boot Mode</span>
                <strong style={{ color: diagnostics.usingHotOverlay ? '#86EFAC' : '#7DD3FC' }}>
                  {diagnostics.usingHotOverlay ? 'Hot-Delta Overlay (app-live)' : 'Bundled Core'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Runtime depsHash</span>
                <strong style={{ color: 'var(--ink-1)' }}>{diagnostics.depsHash.slice(0, 12)}</strong>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Player Identity & Backup Preservation */}
      <form className="panel" onSubmit={handleSave} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 0.8fr)', gap: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={17} color="#38BDF8" />
            <h2 className="h2">Player Profile &amp; Preferences</h2>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label className="field">
              <span className="field-label">Display Name on Wi-Fi</span>
              <input
                className="input"
                value={draft.displayName}
                maxLength={20}
                onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">Default Hosted Room Name</span>
              <input
                className="input"
                value={draft.preferredRoomName}
                maxLength={32}
                onChange={(e) => setDraft({ ...draft, preferredRoomName: e.target.value })}
              />
            </label>
          </div>

          <div className="field">
            <span className="field-label">Avatar Accent Color</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {AVATAR_SWATCHES.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setDraft({ ...draft, avatarColor: col })}
                  aria-label={`Select color ${col}`}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 8,
                    border: draft.avatarColor === col ? '2px solid #FFFFFF' : '1px solid rgba(255,255,255,0.2)',
                    background: col,
                    cursor: 'pointer'
                  }}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="submit" className="btn btn-primary">
              <Save size={14} />
              {savedFlag ? 'Saved!' : 'Save Profile'}
            </button>
            <button
              type="button"
              className={`btn ${draft.reducedMotion ? 'btn-warm' : 'btn-ghost'}`}
              onClick={async () => {
                const next = { ...draft, reducedMotion: !draft.reducedMotion };
                setDraft(next);
                await onSaveProfile(next);
              }}
            >
              Reduced Motion: {draft.reducedMotion ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <div
          style={{
            background: 'rgba(6, 9, 17, 0.5)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--r-lg)',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 12
          }}
        >
          <div>
            <div className="kicker">DATA PRESERVATION</div>
            <h3 className="h2" style={{ fontSize: '1.02rem', marginBottom: 6 }}>
              Profile &amp; Settings Backup
            </h3>
            <p className="muted" style={{ margin: 0, fontSize: '0.8rem' }}>
              Your profile, settings, and external game cartridges live outside the install folder and are automatically mirrored across every update and reinstall.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={onExportBackup}>
              <HardDriveDownload size={14} />
              Export JSON
            </button>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={onImportBackup}>
              <Upload size={14} />
              Restore JSON
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
