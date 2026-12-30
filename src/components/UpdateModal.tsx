import React, { useEffect, useRef } from 'react';
import { CheckCircle2, Download, ShieldAlert, X, Zap } from 'lucide-react';
import type { UpdateProgressEvent } from '@shared/types';

interface UpdateModalProps {
  progress: UpdateProgressEvent | null;
  onCancel: () => void;
  onDismiss: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({ progress, onCancel, onDismiss }) => {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const open = Boolean(progress && progress.phase !== 'idle');

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  const inFlight =
    progress &&
    ['checking', 'downloading', 'verifying', 'applying'].includes(progress.phase);
  const terminal =
    progress && ['error', 'cancelled', 'restarting', 'launching-installer'].includes(progress.phase);

  return (
    <dialog
      ref={dlgRef}
      className="lf-dialog"
      aria-labelledby="update-modal-title"
      onCancel={(e) => {
        if (inFlight) e.preventDefault();
        else onDismiss();
      }}
    >
      {progress && (
        <>
          <div className="dialog-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {progress.phase === 'error' ? (
                <ShieldAlert size={20} color="#FDA4AF" />
              ) : progress.phase === 'restarting' ? (
                <CheckCircle2 size={20} color="#86EFAC" />
              ) : progress.source === 'peer' ? (
                <Zap size={20} color="#F59E0B" />
              ) : (
                <Download size={20} color="#38BDF8" />
              )}
              <div>
                <h1 id="update-modal-title" className="h2" style={{ fontSize: '1.08rem' }}>
                  {progress.source === 'peer'
                    ? 'Wi-Fi Peer Hot-Delta Update'
                    : 'Zero-UAC Hot-Delta Update'}
                </h1>
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                  {progress.sourceLabel}
                </div>
              </div>
            </div>
            {terminal && (
              <button type="button" className="win-btn" onClick={onDismiss} aria-label="Close">
                <X size={16} />
              </button>
            )}
          </div>

          <div className="dialog-body">
            <div style={{ fontSize: '0.9rem', color: 'var(--ink-1)' }}>{progress.message}</div>

            <div className="progress-track" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
              <div className="progress-fill" style={{ width: `${Math.max(4, progress.percent)}%` }} />
            </div>

            <div
              className="tabular"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.76rem',
                color: 'var(--ink-2)'
              }}
            >
              <span>{progress.percent}%</span>
              <span>
                {formatBytes(progress.transferredBytes)}
                {progress.totalBytes > 0 ? ` / ${formatBytes(progress.totalBytes)}` : ''}
              </span>
              <span>
                {progress.speedBytesPerSec > 0 ? `${formatBytes(progress.speedBytesPerSec)}/s` : '—'}
                {progress.etaSeconds > 0 ? ` • ${Math.ceil(progress.etaSeconds)}s` : ''}
              </span>
            </div>
          </div>

          <div className="dialog-foot">
            {inFlight ? (
              <button type="button" className="btn btn-danger" onClick={onCancel}>
                Stop / Cancel Update
              </button>
            ) : (
              <button type="button" className="btn btn-ghost" onClick={onDismiss}>
                Close
              </button>
            )}
          </div>
        </>
      )}
    </dialog>
  );
};
