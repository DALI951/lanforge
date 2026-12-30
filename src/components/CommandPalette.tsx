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
          <Search size={16} color="var(--accent)" />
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
            placeholder="Search games, host a room, or open settings..."
            style={{
              width: '100%',
              background: 'transparent',
              border: 0,
              outline: 'none',
              color: 'var(--ink-1)',
              fontSize: '0.9rem'
            }}
          />
        </div>
        <button type="button" className="win-btn" onClick={onClose} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <div className="cmd-list">
        {filtered.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)', fontSize: '0.84rem' }}>
            No matching command.
          </div>
        ) : (
          filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`cmd-item ${idx === selectedIdx ? 'is-selected' : ''}`}
              onClick={() => execute(item)}
              onMouseEnter={() => setSelectedIdx(idx)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                <Command size={14} color={idx === selectedIdx ? 'var(--accent)' : 'var(--ink-3)'} />
                <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>{item.label}</span>
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: 'var(--ink-3)' }}>
                {item.hint || item.section}
              </span>
            </button>
          ))
        )}
      </div>

      <div
        style={{
          padding: '8px 14px',
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.66rem',
          color: 'var(--ink-3)',
          background: 'rgba(9, 10, 14, 0.5)'
        }}
      >
        <span>↑↓ Navigate • Enter Run</span>
        <span>Esc Close</span>
      </div>
    </dialog>
  );
};
