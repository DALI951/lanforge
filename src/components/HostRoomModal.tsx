import React, { useEffect, useRef, useState } from 'react';
import { Play, X } from 'lucide-react';
import type { GameDefinition } from '@shared/types';

interface HostRoomModalProps {
  open: boolean;
  games: GameDefinition[];
  initialGameId?: string;
  defaultRoomName: string;
  onClose: () => void;
  onConfirm: (params: { roomName: string; gameId: string; mode: string; maxPlayers: number }) => Promise<void>;
}

export const HostRoomModal: React.FC<HostRoomModalProps> = ({
  open,
  games,
  initialGameId,
  defaultRoomName,
  onClose,
  onConfirm
}) => {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const [roomName, setRoomName] = useState(defaultRoomName);
  const [gameId, setGameId] = useState(initialGameId || games[0]?.id || '');
  const [mode, setMode] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(10);
  const [busy, setBusy] = useState(false);

  const selectedGame = games.find((g) => g.id === gameId) || games[0];

  useEffect(() => {
    if (open) {
      setRoomName(defaultRoomName);
      const targetId = initialGameId || games[0]?.id || '';
      setGameId(targetId);
      const g = games.find((item) => item.id === targetId) || games[0];
      if (g) {
        setMode(g.defaultMode);
        setMaxPlayers(g.maxPlayers);
      }
    }
  }, [open, initialGameId, defaultRoomName, games]);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  // Modern Web Guidance light-dismiss fallback when closedby is unsupported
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
    if (!selectedGame || busy) return;
    setBusy(true);
    try {
      await onConfirm({
        roomName: roomName.trim() || defaultRoomName,
        gameId: selectedGame.id,
        mode: mode || selectedGame.defaultMode,
        maxPlayers
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dlgRef}
      className="lf-dialog"
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="host-room-title"
      onClose={() => {
        if (dlgRef.current) dlgRef.current.returnValue = '';
        onClose();
      }}
    >
      <div className="dialog-head">
        <div>
          <h1 id="host-room-title" className="h2">Host a Wi-Fi LAN Room</h1>
          <div className="muted" style={{ fontSize: '0.8rem' }}>
            Broadcasts automatically on your local Wi-Fi (1–10 players, unlimited hosts)
          </div>
        </div>
        <button type="button" className="win-btn" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="dialog-body">
          <label className="field">
            <span className="field-label">Room Name</span>
            <input
              className="input"
              value={roomName}
              maxLength={32}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="e.g. Living Room LAN Party"
              required
            />
          </label>

          <label className="field">
            <span className="field-label">Choose Game (12 Core + Installed Packs)</span>
            <select
              className="select"
              value={gameId}
              onChange={(e) => {
                const nextId = e.target.value;
                setGameId(nextId);
                const g = games.find((item) => item.id === nextId);
                if (g) setMode(g.defaultMode);
              }}
            >
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  [{g.code}] {g.title} {g.moduleStatus === 'external' ? '★ INSTALLED' : '(Module Slot)'}
                </option>
              ))}
            </select>
          </label>

          {selectedGame && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 130px', gap: 12 }}>
              <label className="field">
                <span className="field-label">Game Mode</span>
                <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
                  {selectedGame.modes.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="field-label">Max Players</span>
                <input
                  className="input tabular"
                  type="number"
                  min={1}
                  max={10}
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(Math.max(1, Math.min(10, Number(e.target.value) || 10)))}
                />
              </label>
            </div>
          )}

          {selectedGame && (
            <div
              style={{
                background: 'rgba(56, 189, 248, 0.08)',
                border: '1px solid rgba(56, 189, 248, 0.24)',
                borderRadius: 'var(--r-md)',
                padding: '10px 12px',
                fontSize: '0.82rem',
                color: 'var(--ink-2)'
              }}
            >
              <strong style={{ color: 'var(--ink-1)' }}>{selectedGame.title}:</strong> {selectedGame.pitch}
            </div>
          )}
        </div>

        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Play size={15} />
            {busy ? 'Opening Room...' : 'Open Wi-Fi Room'}
          </button>
        </div>
      </form>
    </dialog>
  );
};
