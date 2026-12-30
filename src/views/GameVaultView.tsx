import React, { useMemo, useState } from 'react';
import { FolderOpen, PackagePlus, Play, Search, Trash2 } from 'lucide-react';
import type { GameCategory, GameDefinition } from '@shared/types';
import { GameArtCanvas } from '@/components/GameArtCanvas';

interface GameVaultViewProps {
  games: GameDefinition[];
  reducedMotion: boolean;
  onHostGame: (gameId: string) => void;
  onImportGamePack: () => Promise<void>;
  onRemoveExternal: (gameId: string) => Promise<void>;
  onOpenGamesFolder: () => void;
}

const FILTERS: { id: 'all' | GameCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'action', label: 'Action' },
  { id: 'racing', label: 'Racing & Arcade' },
  { id: 'coop', label: 'Co-op' },
  { id: 'party', label: 'Stealth & Party' },
  { id: 'strategy', label: 'Strategy' },
  { id: 'custom', label: 'Added' }
];

export const GameVaultView: React.FC<GameVaultViewProps> = ({
  games,
  reducedMotion,
  onHostGame,
  onImportGamePack,
  onRemoveExternal,
  onOpenGamesFolder
}) => {
  const [filter, setFilter] = useState<'all' | GameCategory>('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: games.length };
    for (const g of games) {
      map[g.category] = (map[g.category] || 0) + 1;
    }
    return map;
  }, [games]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) => {
      if (filter !== 'all' && g.category !== filter) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.code.toLowerCase().includes(q) ||
        g.slogan.toLowerCase().includes(q) ||
        g.categoryLabel.toLowerCase().includes(q) ||
        g.pitch.toLowerCase().includes(q) ||
        g.modes.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [games, filter, query]);

  return (
    <div className="stage-inner">
      <div className="section-header">
        <div>
          <div className="kicker">LANFORGE ARCADE VAULT</div>
          <h1 className="h1">Game Library ({games.length})</h1>
          <p className="muted" style={{ margin: '5px 0 0' }}>
            {games.length} ready-to-play LAN multiplayer games built for 1–10 players with smart AI bots and instant Wi-Fi hosting.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={onImportGamePack}>
            <PackagePlus size={15} />
            Add Game (.zip)
          </button>
          <button type="button" className="btn btn-ghost" onClick={onOpenGamesFolder} title="Open added games folder">
            <FolderOpen size={15} />
            Folder
          </button>
        </div>
      </div>

      {/* Category Filter Deck & Instant Search */}
      <div className="vault-toolbar">
        <div className="chip-row" role="tablist" aria-label="Filter games by category">
          {FILTERS.map((f) => {
            const c = counts[f.id] || 0;
            if (f.id === 'custom' && c === 0 && filter !== 'custom') return null;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                className={`chip-btn ${filter === f.id ? 'is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                <span>{f.label}</span>
                <span className="chip-count tabular">{c}</span>
              </button>
            );
          })}
        </div>

        <div style={{ position: 'relative', width: 256 }}>
          <Search
            size={14}
            color="#7A8396"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          />
          <input
            className="input"
            style={{ paddingLeft: 33, minHeight: 35, fontSize: '0.82rem' }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, mode, or code..."
            aria-label="Search games"
          />
        </div>
      </div>

      {/* Cinema Poster Cards Grid */}
      {filtered.length === 0 ? (
        <div className="panel" style={{ textAlign: 'center', padding: '44px 24px' }}>
          <h3 className="h2" style={{ marginBottom: 6 }}>No games match "{query || filter}"</h3>
          <p className="muted" style={{ margin: '0 auto 18px', maxWidth: '46ch' }}>
            Try another keyword, add a custom <code style={{ color: 'var(--accent-glow)' }}>.zip</code> game pack, or view all {games.length} titles.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
            <button type="button" className="btn btn-primary" onClick={onImportGamePack}>
              <PackagePlus size={14} />
              Add Game (.zip)
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setFilter('all');
                setQuery('');
              }}
            >
              Reset Filter
            </button>
          </div>
        </div>
      ) : (
        <div className="games-grid">
          {filtered.map((game) => (
            <article
              key={game.id}
              className="game-card"
              style={{ '--card-accent': game.accent } as React.CSSProperties}
            >
              <div className="game-card-stage">
                <GameArtCanvas
                  rendererKey={game.rendererKey}
                  accent={game.accent}
                  accent2={game.accent2}
                  paused={reducedMotion}
                />
                <div className="host-card-art-badges">
                  <span className="status-tag slot" style={{ color: game.accent, borderColor: `${game.accent}55` }}>
                    {game.categoryLabel}
                  </span>
                  <span className="status-tag slot tabular">
                    {game.minPlayers}–{game.maxPlayers}P
                  </span>
                </div>

                <div className="game-card-stage-title">
                  <h3
                    className="h2"
                    style={{
                      fontSize: '1.14rem',
                      lineHeight: 1.15,
                      textShadow: '0 2px 12px rgba(0,0,0,0.85)'
                    }}
                  >
                    {game.title}
                  </h3>
                </div>
                <span className="game-card-code-watermark tabular">{game.code}</span>
              </div>

              <div className="game-card-body">
                <p className="game-card-pitch">{game.pitch}</p>

                <div className="game-card-tags">
                  <span className="game-card-tag tabular" style={{ color: 'var(--ink-1)' }}>
                    {game.modes.length} Modes
                  </span>
                  {game.highlights.slice(0, 2).map((h) => (
                    <span key={h} className="game-card-tag">
                      {h}
                    </span>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
                  <button
                    type="button"
                    className="btn game-card-cta"
                    onClick={() => onHostGame(game.id)}
                  >
                    <Play size={14} />
                    Host &amp; Play
                  </button>

                  {game.moduleStatus === 'external' && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ paddingInline: 10 }}
                      onClick={() => onRemoveExternal(game.id)}
                      title="Remove added game"
                      aria-label={`Remove ${game.title}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
