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

const AVATAR_SWATCHES = ['#38BDF8', '#F59E0B', '#F43F5E', '#34D399', '#A78BFA', '#FB923C', '#22D3EE', '#F472B6'];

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({ ...draft, hasSetName: true });
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 550);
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
        <div>
          <h1 id="profile-modal-title" className="h2">Player &amp; Wi-Fi Sync</h1>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            Version v{diagnostics?.appVersion || '2.1.0'}
            {diagnostics?.isOwnerEdition ? ' • Owner Edition (GitHub + Wi-Fi Sync)' : ' • Local Wi-Fi Sync'}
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
              <span className="field-label">Display Name</span>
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
            <span className="field-label">Player Color</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {AVATAR_SWATCHES.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setDraft({ ...draft, avatarColor: col })}
                  aria-label={`Choose color ${col}`}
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

          <div
            style={{
              background: 'rgba(34, 197, 94, 0.08)',
              border: '1px solid rgba(34, 197, 94, 0.25)',
              borderRadius: 'var(--r-md)',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Wifi size={15} color="#22C55E" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>Auto-Update Over Wi-Fi</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--ink-2)' }}>
                    Automatically sync when anyone on Wi-Fi has a newer version
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={`btn ${draft.autoUpdateFromLan ? 'btn-ok' : 'btn-ghost'}`}
                style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.76rem' }}
                onClick={() => setDraft({ ...draft, autoUpdateFromLan: !draft.autoUpdateFromLan })}
              >
                {draft.autoUpdateFromLan ? 'ON' : 'OFF'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>Share My Version on Wi-Fi</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--ink-2)' }}>
                  Helps friends on your Wi-Fi update automatically from your PC
                </div>
              </div>
              <button
                type="button"
                className={`btn ${draft.shareUpdatesOnLan ? 'btn-ok' : 'btn-ghost'}`}
                style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.76rem' }}
                onClick={() => setDraft({ ...draft, shareUpdatesOnLan: !draft.shareUpdatesOnLan })}
              >
                {draft.shareUpdatesOnLan ? 'ON' : 'OFF'}
              </button>
            </div>

            {diagnostics?.isOwnerEdition && (
              <div
                style={{
                  marginTop: 4,
                  paddingTop: 10,
                  borderTop: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CloudDownload size={15} color="#38BDF8" />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>Owner Update Sync (GitHub)</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--ink-2)' }}>
                        {githubUpdate?.updateAvailable
                          ? `v${githubUpdate.latestVersion} ready — install here & friends auto-update over Wi-Fi`
                          : `Up to date • Served ${diagnostics.peerUpdatesServedCount} Wi-Fi updates this session`}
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
                        Update v{githubUpdate.latestVersion}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn ${draft.reducedMotion ? 'btn-warm' : 'btn-ghost'}`}
              style={{ fontSize: '0.78rem' }}
              onClick={() => setDraft({ ...draft, reducedMotion: !draft.reducedMotion })}
            >
              Reduced Motion: {draft.reducedMotion ? 'ON' : 'OFF'}
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" style={{ fontSize: '0.78rem' }} onClick={onExportBackup}>
                <HardDriveDownload size={13} />
                Backup
              </button>
              <button type="button" className="btn btn-ghost" style={{ fontSize: '0.78rem' }} onClick={onImportBackup}>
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
