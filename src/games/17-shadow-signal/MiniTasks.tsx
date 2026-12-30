import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { TaskKind } from './types';

export type MiniTaskMode = TaskKind | 'fix-lights';

interface MiniTaskModalProps {
  mode: MiniTaskMode;
  title: string;
  onComplete: () => void;
  onClose: () => void;
  onClickSound: () => void;
}

const WIRE_COLORS = [
  { id: 'red', label: 'RED', hex: '#FB7185' },
  { id: 'cyan', label: 'CYAN', hex: '#38BDF8' },
  { id: 'amber', label: 'GOLD', hex: '#FACC15' },
  { id: 'mint', label: 'MINT', hex: '#34D399' }
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const MiniTaskModal: React.FC<MiniTaskModalProps> = ({
  mode,
  title,
  onComplete,
  onClose,
  onClickSound
}) => {
  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="ss-modal-backdrop" onMouseDown={onClose}>
      <div className="ss-task-card" onMouseDown={(e) => e.stopPropagation()}>
        <div className="ss-task-header">
          <div>
            <div className="ss-task-eyebrow">STATION CONSOLE</div>
            <h3 className="ss-task-title">{title}</h3>
          </div>
          <button type="button" className="ss-icon-btn" onClick={onClose} title="Close (Esc)">
            <X size={18} />
          </button>
        </div>

        <div className="ss-task-body">
          {mode === 'wire-match' && (
            <WireMatchTask onComplete={onComplete} onClickSound={onClickSound} />
          )}
          {mode === 'reactor-keypad' && (
            <ReactorKeypadTask onComplete={onComplete} onClickSound={onClickSound} />
          )}
          {mode === 'fuel-hold' && (
            <FuelHoldTask onComplete={onComplete} onClickSound={onClickSound} />
          )}
          {mode === 'shield-align' && (
            <ShieldAlignTask onComplete={onComplete} onClickSound={onClickSound} />
          )}
          {mode === 'fix-lights' && (
            <FixLightsTask onComplete={onComplete} onClickSound={onClickSound} />
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------------- 1. WIRE MATCH ---------------- */
const WireMatchTask: React.FC<{ onComplete: () => void; onClickSound: () => void }> = ({
  onComplete,
  onClickSound
}) => {
  const leftOrder = useMemo(() => shuffleArray(WIRE_COLORS), []);
  const rightOrder = useMemo(() => shuffleArray(WIRE_COLORS), []);
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [connected, setConnected] = useState<string[]>([]);

  const handleLeft = (id: string) => {
    if (connected.includes(id)) return;
    onClickSound();
    setSelectedLeft(id);
  };

  const handleRight = (id: string) => {
    if (!selectedLeft || connected.includes(id)) return;
    onClickSound();
    if (selectedLeft === id) {
      const next = [...connected, id];
      setConnected(next);
      setSelectedLeft(null);
      if (next.length === WIRE_COLORS.length) {
        setTimeout(onComplete, 180);
      }
    } else {
      setSelectedLeft(null);
    }
  };

  return (
    <div className="ss-wires-wrap">
      <p className="ss-task-hint">Click a left wire terminal, then click its matching color on the right.</p>
      <div className="ss-wires-grid">
        <div className="ss-wire-col">
          {leftOrder.map((w) => {
            const done = connected.includes(w.id);
            const active = selectedLeft === w.id;
            return (
              <button
                key={w.id}
                type="button"
                className={`ss-wire-node ${active ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                style={{ borderColor: w.hex, color: done ? '#94a3b8' : w.hex }}
                onClick={() => handleLeft(w.id)}
              >
                <span className="ss-wire-dot" style={{ backgroundColor: w.hex }} />
                <span>{w.label}</span>
              </button>
            );
          })}
        </div>
        <div className="ss-wire-status">
          {connected.length}/{WIRE_COLORS.length}
          <span>LINKED</span>
        </div>
        <div className="ss-wire-col">
          {rightOrder.map((w) => {
            const done = connected.includes(w.id);
            return (
              <button
                key={w.id}
                type="button"
                className={`ss-wire-node ${done ? 'is-done' : ''}`}
                style={{ borderColor: w.hex, color: done ? '#94a3b8' : w.hex }}
                onClick={() => handleRight(w.id)}
              >
                <span>{w.label}</span>
                <span className="ss-wire-dot" style={{ backgroundColor: w.hex }} />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ---------------- 2. REACTOR KEYPAD ---------------- */
const ReactorKeypadTask: React.FC<{ onComplete: () => void; onClickSound: () => void }> = ({
  onComplete,
  onClickSound
}) => {
  const targetCode = useMemo(() => {
    let s = '';
    for (let i = 0; i < 4; i++) s += String(1 + Math.floor(Math.random() * 9));
    return s;
  }, []);
  const [entered, setEntered] = useState('');
  const [error, setError] = useState(false);

  const pressDigit = (d: string) => {
    onClickSound();
    setError(false);
    const next = (entered + d).slice(0, 4);
    setEntered(next);
    if (next.length === 4) {
      if (next === targetCode) {
        setTimeout(onComplete, 160);
      } else {
        setError(true);
        setTimeout(() => {
          setEntered('');
          setError(false);
        }, 380);
      }
    }
  };

  return (
    <div className="ss-keypad-wrap">
      <div className="ss-keypad-code-row">
        <div className="ss-keypad-note">
          <span>AUTH CODE</span>
          <strong>{targetCode}</strong>
        </div>
        <div className={`ss-keypad-screen ${error ? 'is-err' : ''}`}>
          {entered.padEnd(4, '•')}
        </div>
      </div>
      <div className="ss-keypad-grid">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" className="ss-key-btn" onClick={() => pressDigit(d)}>
            {d}
          </button>
        ))}
      </div>
    </div>
  );
};

/* ---------------- 3. FUEL HOLD ---------------- */
const FuelHoldTask: React.FC<{ onComplete: () => void; onClickSound: () => void }> = ({
  onComplete,
  onClickSound
}) => {
  const [progress, setProgress] = useState(0);
  const holdingRef = useRef(false);
  const doneRef = useRef(false);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (holdingRef.current && !doneRef.current) {
        setProgress((prev) => {
          const next = Math.min(100, prev + dt * 46);
          if (next >= 100 && !doneRef.current) {
            doneRef.current = true;
            setTimeout(onComplete, 140);
          }
          return next;
        });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyE') {
        holdingRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyE') {
        holdingRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [onComplete]);

  return (
    <div className="ss-fuel-wrap">
      <p className="ss-task-hint">Hold the button (or Space) to pressurize the plasma cell.</p>
      <div className="ss-fuel-tank">
        <div className="ss-fuel-fill" style={{ height: `${progress}%` }} />
        <span className="ss-fuel-pct">{Math.round(progress)}%</span>
      </div>
      <button
        type="button"
        className="ss-hold-btn"
        onMouseDown={() => {
          onClickSound();
          holdingRef.current = true;
        }}
        onMouseUp={() => {
          holdingRef.current = false;
        }}
        onMouseLeave={() => {
          holdingRef.current = false;
        }}
      >
        HOLD TO PUMP FUEL
      </button>
    </div>
  );
};

/* ---------------- 4. SHIELD ALIGN ---------------- */
const ShieldAlignTask: React.FC<{ onComplete: () => void; onClickSound: () => void }> = ({
  onComplete,
  onClickSound
}) => {
  const [nodes, setNodes] = useState<boolean[]>(() => {
    const arr = [false, false, false, false, false, false, false];
    // Pick 4-5 offline nodes
    const idxs = shuffleArray([0, 1, 2, 3, 4, 5, 6]).slice(0, 5);
    for (const i of idxs) arr[i] = true; // true = offline (red), click to make online (false)
    return arr;
  });

  const toggleNode = (i: number) => {
    if (!nodes[i]) return;
    onClickSound();
    const next = [...nodes];
    next[i] = false;
    setNodes(next);
    if (next.every((offline) => !offline)) {
      setTimeout(onComplete, 160);
    }
  };

  return (
    <div className="ss-shield-wrap">
      <p className="ss-task-hint">Click all red offline shield cells to calibrate them online.</p>
      <div className="ss-shield-grid">
        {nodes.map((offline, i) => (
          <button
            key={i}
            type="button"
            className={`ss-shield-cell ${offline ? 'is-offline' : 'is-online'}`}
            onClick={() => toggleNode(i)}
          >
            {offline ? 'OFFLINE' : 'ONLINE'}
          </button>
        ))}
      </div>
    </div>
  );
};

/* ---------------- 5. FIX LIGHTS BREAKER ---------------- */
const FixLightsTask: React.FC<{ onComplete: () => void; onClickSound: () => void }> = ({
  onComplete,
  onClickSound
}) => {
  const [switches, setSwitches] = useState<boolean[]>(() => {
    const arr = Array.from({ length: 5 }, () => Math.random() < 0.3);
    if (arr.every(Boolean)) arr[2] = false;
    return arr;
  });

  const toggle = (idx: number) => {
    onClickSound();
    const next = [...switches];
    next[idx] = !next[idx];
    setSwitches(next);
    if (next.every(Boolean)) {
      setTimeout(onComplete, 160);
    }
  };

  return (
    <div className="ss-lights-wrap">
      <p className="ss-task-hint">Flip all 5 electrical breakers to ON (green) to restore lights!</p>
      <div className="ss-breaker-row">
        {switches.map((on, i) => (
          <button
            key={i}
            type="button"
            className={`ss-breaker-btn ${on ? 'is-on' : 'is-off'}`}
            onClick={() => toggle(i)}
          >
            <span className="ss-breaker-led" />
            <span className="ss-breaker-label">{on ? 'ON' : 'OFF'}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
