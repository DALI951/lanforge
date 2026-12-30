import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { UserProfile } from '@shared/types';

interface WelcomeNameModalProps {
  open: boolean;
  profile: UserProfile;
  onComplete: (next: UserProfile) => Promise<void>;
}

const SWATCHES = ['#38BDF8', '#F59E0B', '#F43F5E', '#34D399', '#A78BFA', '#FB923C', '#22D3EE', '#F472B6'];

export const WelcomeNameModal: React.FC<WelcomeNameModalProps> = ({ open, profile, onComplete }) => {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(profile.avatarColor || '#38BDF8');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setColor(profile.avatarColor || '#38BDF8');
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
            padding: '30px 28px 24px',
            gap: 20,
            background:
              'radial-gradient(480px 200px at 50% 0%, rgba(56, 189, 248, 0.14), transparent 72%)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span
              className="avatar-circle"
              style={{
                width: 54,
                height: 54,
                borderRadius: 15,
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
                Choose Your Player Name
              </h1>
            </div>
          </div>

          <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
            This name is shown to friends when you host or join games on the same Wi-Fi. You can change it anytime.
          </p>

          <label className="field">
            <span className="field-label">Your Name</span>
            <input
              ref={inputRef}
              className="input"
              style={{ fontSize: '1.05rem', fontWeight: 700, padding: '12px 14px', minHeight: 46 }}
              value={name}
              maxLength={20}
              onChange={(e) => setName(e.target.value)}
              placeholder="Type your name..."
              autoFocus
              required
            />
          </label>

          <div className="field">
            <span className="field-label">Pick Your Color</span>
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
                    borderRadius: 10,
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

        <div className="dialog-foot" style={{ padding: '16px 28px 20px' }}>
          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', minHeight: 44, fontSize: '0.94rem' }}
            disabled={!clean || saving}
          >
            <span>{saving ? 'Joining Wi-Fi Hub...' : `Continue as ${clean || '...'}`}</span>
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </dialog>
  );
};
