import React, { useEffect, useRef, useState } from 'react';
import { CloudDownload, HardDriveDownload, RefreshCw, Save, Upload, Wifi, X } from 'lucide-react';
import type { RuntimeDiagnostics, UpdateCheckResult, UserProfile } from '@shared/types';

interface ProfileModalProps {
  open: boolean;
  profile: UserProfile;
  diagnostics: RuntimeDiagnostics | null;
  githubUpdate: UpdateCheckResult | null;
  checkingGitHub: boolean;
  isBusyUpdating: boolean;
  onClose: () => void;
  onSave: (next: UserProfile) => Promise<void>;
  onCheckGitHub: () => Promise<void>;
  onApplyGitHubUpdate: (target: UpdateCheckResult) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: () => Promise<void>;
}

const AVATAR_SWATCHES = ['#FF6B2B', '#2EE6A6', '#5CE1E6', '#FFB020', '#FF455E', '#A78BFA', '#38BDF8', '#F472B6'];

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  profile,
  diagnostics,
  githubUpdate,
  checkingGitHub,
  isBusyUpdating,
  onClose,
  onSave,
  onCheckGitHub,
  onApplyGitHubUpdate,
  onExportBackup,
  onImportBackup
}) => {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const [draft, setDraft] = useState<UserProfile>(profile);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(profile);
  }, [profile, open]);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return;
    let downOutside = false;
    const isOut = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => { downOutside = isOut(e); };
    const onUp = (e: PointerEvent) => { if (downOutside && isOut(e)) onClose(); };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, [onClose]);

  const badgePreview = (draft.displayName.trim().slice(0, 2) || 'LF').toUpperCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      ...draft,
      avatarBadge: badgePreview,
      hasSetName: true
    });
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 500);
  };

  return (
    <dialog
      ref={dlgRef}
      className="lf-dialog"
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="profile-modal-title"
      onClose={() => {
        if (dlgRef.current) dlgRef.current.returnValue = '';
        onClose();
      }}
    >
      <div className="dialog-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span
            className="avatar-circle"
            style={{
              width: 40,
              height: 40,
              background: draft.avatarColor,
              boxShadow: `0 6px 18px ${draft.avatarColor}44`
            }}
          >
            {badgePreview}
          </span>
          <div>
            <h1 id="profile-modal-title" className="h2">Player &amp; Wi-Fi Sync</h1>
            <div className="muted tabular" style={{ fontSize: '0.76rem', fontFamily: 'var(--font-mono)' }}>
              v{diagnostics?.appVersion || '2.5.0'}
              {diagnostics?.isOwnerEdition ? ' • OWNER EDITION' : ' • LAN EDITION'}
            </div>
          </div>
        </div>
        <button type="button" className="win-btn" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="dialog-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label className="field">
              <span className="field-label">Player Name</span>
              <input
                className="input"
                value={draft.displayName}
                maxLength={20}
                onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Default Room Name</span>
              <input
                className="input"
                value={draft.preferredRoomName}
                maxLength={32}
                onChange={(e) => setDraft({ ...draft, preferredRoomName: e.target.value })}
              />
            </label>
          </div>

          <div className="field">
            <span className="field-label">Badge Color</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {AVATAR_SWATCHES.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setDraft({ ...draft, avatarColor: col })}
                  aria-label={`Choose color ${col}`}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 8,
                    border: draft.avatarColor === col ? '2px solid #FFFFFF' : '1px solid rgba(255,255,255,0.18)',
                    boxShadow: draft.avatarColor === col ? `0 0 0 2px ${col}66` : 'none',
                    background: col,
                    cursor: 'pointer'
                  }}
                />
              ))}
            </div>
          </div>

          <div
            style={{
              background: 'rgba(46, 230, 166, 0.055)',
              border: '1px solid rgba(46, 230, 166, 0.22)',
              borderRadius: 'var(--r-lg)',
              padding: '13px 15px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12
            }}
          >
            <label className="lf-switch-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <Wifi size={15} color="var(--accent-ok)" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>Auto-Update Over Wi-Fi</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--ink-2)' }}>
                    Automatically sync when anyone on Wi-Fi has a newer build
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                className="lf-switch"
                {...({ switch: '' } as Record<string, string>)}
                checked={draft.autoUpdateFromLan}
                onChange={(e) => setDraft({ ...draft, autoUpdateFromLan: e.target.checked })}
              />
            </label>

            <label className="lf-switch-row">
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>Share My Version on Wi-Fi</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--ink-2)' }}>
                  Lets friends on the same Wi-Fi update automatically from your PC
                </div>
              </div>
              <input
                type="checkbox"
                className="lf-switch"
                {...({ switch: '' } as Record<string, string>)}
                checked={draft.shareUpdatesOnLan}
                onChange={(e) => setDraft({ ...draft, shareUpdatesOnLan: e.target.checked })}
              />
            </label>

            {diagnostics?.isOwnerEdition && (
              <div
                style={{
                  marginTop: 2,
                  paddingTop: 11,
                  borderTop: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <CloudDownload size={15} color="var(--accent-info)" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>Owner Auto-Sync (GitHub)</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--ink-2)' }}>
                      {githubUpdate?.updateAvailable
                        ? `v${githubUpdate.latestVersion} ready — install here & friends sync automatically`
                        : `Up to date • Served ${diagnostics.peerUpdatesServedCount} Wi-Fi patches`}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: 32, padding: '5px 10px', fontSize: '0.74rem' }}
                    disabled={checkingGitHub || isBusyUpdating}
                    onClick={onCheckGitHub}
                  >
                    <RefreshCw size={12} />
                    {checkingGitHub ? 'Checking...' : 'Check'}
                  </button>
                  {githubUpdate?.updateAvailable && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ minHeight: 32, padding: '5px 11px', fontSize: '0.74rem' }}
                      disabled={isBusyUpdating}
                      onClick={() => onApplyGitHubUpdate(githubUpdate)}
                    >
                      Install v{githubUpdate.latestVersion}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              paddingTop: 2
            }}
          >
            <label className="lf-switch-row" style={{ gap: 10 }}>
              <input
                type="checkbox"
                className="lf-switch"
                {...({ switch: '' } as Record<string, string>)}
                checked={draft.reducedMotion}
                onChange={(e) => setDraft({ ...draft, reducedMotion: e.target.checked })}
              />
              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink-2)' }}>
                Reduced Motion
              </span>
            </label>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" style={{ minHeight: 34, fontSize: '0.77rem' }} onClick={onExportBackup}>
                <HardDriveDownload size={13} />
                Backup
              </button>
              <button type="button" className="btn btn-ghost" style={{ minHeight: 34, fontSize: '0.77rem' }} onClick={onImportBackup}>
                <Upload size={13} />
                Restore
              </button>
            </div>
          </div>
        </div>

        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          <button type="submit" className="btn btn-primary">
            <Save size={14} />
            {saved ? 'Saved!' : 'Save Profile'}
          </button>
        </div>
      </form>
    </dialog>
  );
};
