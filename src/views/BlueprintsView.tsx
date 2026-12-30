import React, { useEffect, useState } from 'react';
import { Check, Copy, Cpu, Play } from 'lucide-react';
import type { GameDefinition } from '@shared/types';

interface BlueprintsViewProps {
  games: GameDefinition[];
  initialGameId?: string | null;
  onHostGame: (gameId: string) => void;
}

interface PromptEntry {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  file: string;
  accent: string;
  gameId?: string;
}

export const BlueprintsView: React.FC<BlueprintsViewProps> = ({
  games,
  initialGameId,
  onHostGame
}) => {
  const entries: PromptEntry[] = [
    {
      id: 'sdk-spec',
      code: 'SDK',
      title: 'LANForge Game SDK & Sync Protocol',
      subtitle: 'Shared architecture for all 12+ plug-in games',
      file: '00-GAME-SDK-ARCHITECTURE.md',
      accent: '#38BDF8'
    },
    ...games
      .filter((g) => Boolean(g.promptFile))
      .map((g) => ({
        id: g.id,
        code: g.code,
        title: g.title,
        subtitle: `${g.categoryLabel} • 1–10P`,
        file: g.promptFile!,
        accent: g.accent,
        gameId: g.id
      }))
  ];

  const [selectedId, setSelectedId] = useState<string>(initialGameId || entries[0].id);
  const [content, setContent] = useState<string>('Loading blueprint prompt...');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (initialGameId && entries.some((e) => e.id === initialGameId)) {
      setSelectedId(initialGameId);
    }
  }, [initialGameId]);

  const active = entries.find((e) => e.id === selectedId) || entries[0];

  useEffect(() => {
    let alive = true;
    setContent('Loading blueprint prompt...');
    window.lanforge.games.getPrompt(active.file).then((text) => {
      if (alive) setContent(text);
    });
    return () => {
      alive = false;
    };
  }, [active.file]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback
    }
  };

  return (
    <div className="stage-inner">
      <div className="section-header">
        <div>
          <div className="kicker">GAME IMPLEMENTATION BLUEPRINTS</div>
          <h1 className="h1">12 Game Build Plans &amp; Ready-to-Use Prompts</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Every chosen game has its own complete engineering plan &amp; copy-paste AI prompt wired to LANForge&apos;s multiplayer SDK. Build them in any order—each drops straight into the Hub!
          </p>
        </div>
      </div>

      <div className="blueprints-layout">
        <nav className="prompt-list" aria-label="Game prompts list">
          {entries.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`prompt-item ${entry.id === active.id ? 'is-active' : ''}`}
              onClick={() => setSelectedId(entry.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', fontWeight: 700, color: entry.accent }}>
                  {entry.code === 'SDK' ? 'ARCHITECTURE' : `GAME #${entry.code}`}
                </span>
                <Cpu size={12} color={entry.accent} />
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{entry.title}</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ink-3)' }}>{entry.subtitle}</div>
            </button>
          ))}
        </nav>

        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: active.accent, fontWeight: 700 }}>
                game-prompts/{active.file}
              </div>
              <h2 className="h2" style={{ fontSize: '1.3rem', marginTop: 2 }}>{active.title}</h2>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-primary" onClick={handleCopy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Prompt Copied!' : 'Copy Full Prompt'}
              </button>
              {active.gameId && (
                <button type="button" className="btn btn-ghost" onClick={() => onHostGame(active.gameId!)}>
                  <Play size={14} />
                  Host Slot
                </button>
              )}
            </div>
          </div>

          <pre className="prompt-viewer">{content}</pre>
        </section>
      </div>
    </div>
  );
};
