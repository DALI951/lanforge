import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search, X } from 'lucide-react';

export interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  section: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  actions: CommandAction[];
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, actions, onClose }) => {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.section.toLowerCase().includes(q) ||
        (a.hint || '').toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, open]);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQuery('');
      dlg.showModal();
      setTimeout(() => inputRef.current?.focus(), 10);
    }
    if (!open && dlg.open) dlg.close();
  }, [open]);

  const execute = (action: CommandAction | undefined) => {
    if (!action) return;
    onClose();
    action.run();
  };

  return (
    <dialog
      ref={dlgRef}
      className="lf-dialog"
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-label="Command palette"
      onClose={() => {
        if (dlgRef.current) dlgRef.current.returnValue = '';
        onClose();
      }}
    >
      <div className="dialog-head" style={{ padding: '12px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
          <Search size={16} color="#8898B6" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[selectedIdx]);
              }
            }}
            placeholder="Jump to game, host room, check updates, or open prompt..."
            style={{
              width: '100%',
              background: 'transparent',
              border: 0,
              outline: 'none',
              color: 'var(--ink-1)',
              fontSize: '0.92rem'
            }}
          />
        </div>
        <button type="button" className="win-btn" onClick={onClose} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <div style={{ maxHeight: 380, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)', fontSize: '0.86rem' }}>
            No matching command.
          </div>
        ) : (
          filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => execute(item)}
              onMouseEnter={() => setSelectedIdx(idx)}
              style={{
                appearance: 'none',
                border: '1px solid',
                borderColor: idx === selectedIdx ? 'rgba(56,189,248,0.45)' : 'transparent',
                background: idx === selectedIdx ? 'rgba(56,189,248,0.14)' : 'transparent',
                color: 'var(--ink-1)',
                borderRadius: 10,
                padding: '9px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                <Command size={14} color="#38BDF8" />
                <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>{item.label}</span>
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--ink-3)' }}>
                {item.hint || item.section}
              </span>
            </button>
          ))
        )}
      </div>
    </dialog>
  );
};
