import React, { useMemo, useState } from 'react';
import {
  FileCode2,
  FolderOpen,
  PackagePlus,
  Play,
  Search,
  Sparkles,
  Trash2
} from 'lucide-react';
import type { GameCategory, GameDefinition } from '@shared/types';
import { GameArtCanvas } from '@/components/GameArtCanvas';

interface GameVaultViewProps {
  games: GameDefinition[];
  reducedMotion: boolean;
  onHostGame: (gameId: string) => void;
  onOpenPrompt: (gameId: string) => void;
  onImportGamePack: () => Promise<void>;
  onInstallStarterTemplate: () => Promise<void>;
  onRemoveExternal: (gameId: string) => Promise<void>;
  onOpenGamesFolder: () => void;
}

const FILTERS: { id: 'all' | 'installed' | GameCategory; label: string }[] = [
  { id: 'all', label: 'All Games' },
  { id: 'installed', label: 'Installed Modules' },
  { id: 'action', label: 'Action' },
  { id: 'racing', label: 'Racing & Arcade' },
  { id: 'coop', label: 'Co-op' },
  { id: 'party', label: 'Stealth & Party' },
  { id: 'strategy', label: 'Strategy' },
  { id: 'custom', label: 'Custom Packs' }
];

export const GameVaultView: React.FC<GameVaultViewProps> = ({
  games,
  reducedMotion,
  onHostGame,
  onOpenPrompt,
  onImportGamePack,
  onInstallStarterTemplate,
  onRemoveExternal,
  onOpenGamesFolder
}) => {
  const [filter, setFilter] = useState<'all' | 'installed' | GameCategory>('all');
  const [query, setQuery] = useState('');

  const installedCount = games.filter((g) => g.moduleStatus !== 'slot').length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) => {
      const catMatch =
        filter === 'all' ||
        (filter === 'installed' ? g.moduleStatus !== 'slot' : g.category === filter);
      if (!catMatch) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.slogan.toLowerCase().includes(q) ||
        g.categoryLabel.toLowerCase().includes(q) ||
        g.pitch.toLowerCase().includes(q)
      );
    });
  }, [games, filter, query]);

  return (
    <div className="stage-inner">
      <div className="section-header">
        <div>
          <div className="kicker">MODULAR CARTRIDGE CATALOG</div>
          <h1 className="h1">Game Vault ({games.length})</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            12 core LAN Party Hub slots ready for implementation, plus drop-in support for brand-new external game packs (<code style={{ color: '#7DD3FC' }}>.zip</code>).
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={onImportGamePack}>
            <PackagePlus size={15} />
            Import Game Pack (.zip)
          </button>
          <button type="button" className="btn btn-ghost" onClick={onInstallStarterTemplate}>
            <Sparkles size={15} />
            Add SDK Test Cartridge
          </button>
          <button type="button" className="btn btn-ghost" onClick={onOpenGamesFolder} title="Open external games directory">
            <FolderOpen size={15} />
            Games Folder
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div
        className="panel"
        style={{
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap'
        }}
      >
        <div className="chip-row">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`chip-btn ${filter === f.id ? 'is-active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              <span>{f.label}</span>
              {f.id === 'installed' && <span className="tabular" style={{ opacity: 0.75 }}>{installedCount}</span>}
            </button>
          ))}
        </div>

        <div style={{ position: 'relative', width: 250 }}>
          <Search
            size={14}
            color="#8898B6"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }}
          />
          <input
            className="input"
            style={{ paddingLeft: 32, minHeight: 34, fontSize: '0.82rem' }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search games..."
          />
        </div>
      </div>

      {/* Cards Grid */}
      {filtered.length === 0 ? (
        <div className="panel" style={{ textAlign: 'center', padding: '40px 24px' }}>
          <h3 className="h2" style={{ marginBottom: 6 }}>No matching game modules yet</h3>
          <p className="muted" style={{ margin: '0 auto 16px', maxWidth: '48ch' }}>
            Import a custom <code style={{ color: '#7DD3FC' }}>.zip</code> cartridge or install our built-in SDK Echo Sandbox cartridge to test drop-in multiplayer games immediately.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={onInstallStarterTemplate}>
              <Sparkles size={14} />
              Install SDK Test Cartridge
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setFilter('all');
                setQuery('');
              }}
            >
              Show All Games
            </button>
          </div>
        </div>
      ) : (
        <div className="games-grid">
        {filtered.map((game) => {
          const isInstalled = game.moduleStatus !== 'slot';
          return (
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
                  <span className={`status-tag ${isInstalled ? 'installed' : 'slot'}`}>
                    {isInstalled ? '● INSTALLED MODULE' : '◇ MODULE SLOT READY'}
                  </span>
                  <span className="status-tag slot tabular">
                    {game.minPlayers}–{game.maxPlayers}P
                  </span>
                </div>
              </div>

              <div className="game-card-body">
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        color: game.accent,
                        letterSpacing: '0.09em'
                      }}
                    >
                      #{game.code} • {game.categoryLabel.toUpperCase()}
                    </span>
                    <span className="ver-pill tabular">{game.pace}</span>
                  </div>
                  <h3 className="h2" style={{ fontSize: '1.15rem', marginTop: 5 }}>
                    {game.title}
                  </h3>
                  <p className="muted" style={{ margin: '5px 0 0', fontSize: '0.83rem', lineHeight: 1.45 }}>
                    {game.pitch}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {game.highlights.map((h) => (
                    <span
                      key={h}
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        padding: '3px 8px',
                        borderRadius: 'var(--r-pill)',
                        background: 'rgba(255,255,255,0.055)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--ink-2)'
                      }}
                    >
                      {h}
                    </span>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1, background: game.accent }}
                    onClick={() => onHostGame(game.id)}
                  >
                    <Play size={14} />
                    Host Room
                  </button>

                  {game.promptFile && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => onOpenPrompt(game.id)}
                      title="View & Copy AI Build Prompt for this game"
                    >
                      <FileCode2 size={14} />
                      Prompt
                    </button>
                  )}

                  {game.moduleStatus === 'external' && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ paddingInline: 10 }}
                      onClick={() => onRemoveExternal(game.id)}
                      title="Remove external game cartridge"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
        </div>
      )}
    </div>
  );
};
