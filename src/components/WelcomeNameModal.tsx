import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { UserProfile } from '@shared/types';

interface WelcomeNameModalProps {
  open: boolean;
  profile: UserProfile;
  onComplete: (next: UserProfile) => Promise<void>;
}

const SWATCHES = ['#FF6B2B', '#2EE6A6', '#5CE1E6', '#FFB020', '#FF455E', '#A78BFA', '#38BDF8', '#F472B6'];

export const WelcomeNameModal: React.FC<WelcomeNameModalProps> = ({ open, profile, onComplete }) => {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(profile.avatarColor || '#FF6B2B');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setColor(profile.avatarColor || '#FF6B2B');
  }, [profile.avatarColor]);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      setTimeout(() => inputRef.current?.focus(), 20);
    }
    if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const clean = name.trim();
  const badge = (clean.slice(0, 2) || 'LF').toUpperCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clean || saving) return;
    setSaving(true);
    try {
      await onComplete({
        ...profile,
        displayName: clean.slice(0, 20),
        hasSetName: true,
        avatarColor: color,
        avatarBadge: badge,
        preferredRoomName: `${clean.slice(0, 18)}'s Room`
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dlgRef}
      className="lf-dialog"
      aria-labelledby="welcome-name-title"
      onCancel={(e) => {
        // Require a player name on first launch
        e.preventDefault();
      }}
    >
      <form onSubmit={handleSubmit}>
        <div
          className="dialog-body"
          style={{
            padding: '28px 26px 24px',
            gap: 20,
            background:
              'radial-gradient(480px 200px at 50% 0%, rgba(255, 107, 43, 0.14), transparent 72%)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span
              className="avatar-circle"
              style={{
                width: 54,
                height: 54,
                borderRadius: 13,
                fontSize: '1.15rem',
                background: color,
                boxShadow: `0 10px 28px ${color}44`
              }}
            >
              {badge}
            </span>
            <div>
              <div className="kicker" style={{ marginBottom: 2 }}>WELCOME TO LANFORGE</div>
              <h1 id="welcome-name-title" className="h1" style={{ fontSize: '1.55rem' }}>
                Set Your Callsign
              </h1>
            </div>
          </div>

          <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
            Shown to friends whenever you host or join matches on the same Wi-Fi. You can edit it anytime.
          </p>

          <label className="field">
            <span className="field-label">Player Name</span>
            <input
              ref={inputRef}
              className="input"
              style={{ fontSize: '1.04rem', fontWeight: 700, padding: '12px 14px', minHeight: 46 }}
              value={name}
              maxLength={20}
              onChange={(e) => setName(e.target.value)}
              placeholder="Type your player name..."
              autoFocus
              required
            />
          </label>

          <div className="field">
            <span className="field-label">Badge Color</span>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  aria-label={`Choose color ${swatch}`}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 9,
                    background: swatch,
                    border: color === swatch ? '2.5px solid #FFFFFF' : '1px solid rgba(255,255,255,0.2)',
                    transform: color === swatch ? 'scale(1.08)' : 'scale(1)',
                    cursor: 'pointer',
                    transition: 'transform 120ms'
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="dialog-foot" style={{ padding: '16px 26px 20px' }}>
          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', minHeight: 44, fontSize: '0.94rem' }}
            disabled={!clean || saving}
          >
            <span>{saving ? 'Entering LANForge...' : `Continue as ${clean || '...'}`}</span>
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </dialog>
  );
};
