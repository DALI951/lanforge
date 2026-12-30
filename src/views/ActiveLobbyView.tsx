import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Crown,
  LogOut,
  Play,
  Send,
  Settings2,
  Square,
  UserMinus,
  Wifi
} from 'lucide-react';
import type { ActiveRoomState, GameDefinition } from '@shared/types';
import { GameArtCanvas } from '@/components/GameArtCanvas';
import { getBuiltInGameModule } from '@/games/registry';

interface ActiveLobbyViewProps {
  room: ActiveRoomState;
  games: GameDefinition[];
  reducedMotion: boolean;
  onLeaveRoom: () => Promise<void>;
  onHostUpdateConfig: (patch: {
    gameId?: string;
    mode?: string;
    maxPlayers?: number;
    roomName?: string;
    settings?: Record<string, string | number | boolean>;
  }) => Promise<void>;
  onHostAddBot: () => Promise<void>;
  onHostRemovePlayer: (playerId: string) => Promise<void>;
  onHostSetPlayerTeam: (playerId: string, team: 'A' | 'B' | 'FFA') => Promise<void>;
  onHostSetStatus: (status: 'lobby' | 'playing') => Promise<void>;
  onToggleReady: () => Promise<void>;
  onSetTeam: (team: 'A' | 'B' | 'FFA') => Promise<void>;
  onSendChat: (text: string) => Promise<void>;
}

export const ActiveLobbyView: React.FC<ActiveLobbyViewProps> = ({
  room,
  games,
  reducedMotion,
  onLeaveRoom,
  onHostUpdateConfig,
  onHostAddBot,
  onHostRemovePlayer,
  onHostSetPlayerTeam,
  onHostSetStatus,
  onToggleReady,
  onSetTeam,
  onSendChat
}) => {
  const [chatText, setChatText] = useState('');
  const [cartridgeUrl, setCartridgeUrl] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const game = games.find((g) => g.id === room.gameId) || games[0];
  const me = room.players.find((p) => p.id === room.selfPlayerId);
  const emptySlots = Math.max(0, room.maxPlayers - room.players.length);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room.chat.length]);

  useEffect(() => {
    if (room.status === 'playing' && game.moduleStatus === 'external') {
      window.lanforge.games.getCartridgeUrl(game.id).then(setCartridgeUrl);
    } else {
      setCartridgeUrl(null);
    }
  }, [room.status, game.id, game.moduleStatus]);

  // Wire bidirectional postMessage LAN bridge when an external game cartridge is mounted
  useEffect(() => {
    if (room.status !== 'playing' || !cartridgeUrl) return;

    const sendInit = () => {
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'lanforge:init',
          roomId: room.roomId,
          gameId: room.gameId,
          mode: room.mode,
          isHost: room.isHost,
          selfId: room.selfPlayerId,
          selfName: me?.name || 'Player',
          players: room.players,
          settings: room.settings
        },
        '*'
      );
    };

    const onWindowMsg = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'lanforge:ready') {
        sendInit();
      } else if (data.type === 'lanforge:send-game-packet') {
        window.lanforge.lan.sendGamePacket(data.payload);
      }
    };

    const unsubPacket = window.lanforge.lan.onGamePacket((packet) => {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'lanforge:game-packet', ...packet },
        '*'
      );
    });

    window.addEventListener('message', onWindowMsg);
    return () => {
      window.removeEventListener('message', onWindowMsg);
      unsubPacket();
    };
  }, [room.status, cartridgeUrl, room.roomId, room.gameId, room.mode, room.isHost, room.selfPlayerId, me?.name, room.players, room.settings]);

  const submitChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    await onSendChat(chatText);
    setChatText('');
  };

  /* ----------------------------------------------------------
     IN-MATCH STAGE VIEW (Built-In Module, External Cartridge, OR Slot)
     ---------------------------------------------------------- */
  if (room.status === 'playing') {
    const builtInMod = getBuiltInGameModule(game.id);
    const BuiltInStage = builtInMod?.Stage;

    if (BuiltInStage) {
      return (
        <BuiltInStage
          room={room}
          game={game}
          onExitToLobby={() => onHostSetStatus('lobby')}
          onLeaveRoom={onLeaveRoom}
        />
      );
    }

    return (
      <div className="stage-inner">
        <div className="section-header">
          <div>
            <div className="kicker">ACTIVE LAN MATCH STAGE</div>
            <h1 className="h1">{game.title} — {room.mode}</h1>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            {room.isHost && (
              <button type="button" className="btn btn-warm" onClick={() => onHostSetStatus('lobby')}>
                <Square size={14} />
                Return to Lobby
              </button>
            )}
            <button type="button" className="btn btn-danger" onClick={onLeaveRoom}>
              <LogOut size={14} />
              Leave Room
            </button>
          </div>
        </div>

        {cartridgeUrl ? (
          <iframe
            ref={iframeRef}
            src={cartridgeUrl}
            title={game.title}
            className="cartridge-frame"
            sandbox="allow-scripts"
          />
        ) : (
          <div className="panel" style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 24, alignItems: 'center' }}>
            <div>
              <div className="kicker" style={{ color: game.accent }}>GAME STAGE</div>
              <h2 className="h1" style={{ fontSize: '1.7rem', marginBottom: 10 }}>
                {game.title}
              </h2>
              <p className="muted" style={{ margin: '0 0 16px' }}>
                Could not load this game module. Return to lobby to choose another game or re-import the pack.
              </p>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
                {room.isHost && (
                  <button type="button" className="btn btn-ghost" onClick={() => onHostSetStatus('lobby')}>
                    Back to Lobby
                  </button>
                )}
              </div>

              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--ink-3)' }}>
                Connected Squad ({room.players.length}/{room.maxPlayers}):{' '}
                {room.players.map((p) => p.name).join(', ')}
              </div>
            </div>

            <div style={{ borderRadius: 'var(--r-lg)', overflow: 'hidden', border: '1px solid var(--border-bright)', aspectRatio: '16 / 9' }}>
              <GameArtCanvas
                rendererKey={game.rendererKey}
                accent={game.accent}
                accent2={game.accent2}
                paused={reducedMotion}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ----------------------------------------------------------
     PRE-GAME MULTI-PLAYER LAN LOBBY
     ---------------------------------------------------------- */
  return (
    <div className="stage-inner">
      {/* Room Header Banner */}
      <section className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ position: 'relative', height: 152 }}>
          <GameArtCanvas
            rendererKey={game.rendererKey}
            accent={game.accent}
            accent2={game.accent2}
            paused={reducedMotion}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(90deg, rgba(6,9,17,0.92) 0%, rgba(6,9,17,0.62) 55%, rgba(6,9,17,0.85) 100%)',
              padding: '20px 24px',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: 16
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span className="status-tag installed">
                  <Wifi size={11} style={{ marginRight: 4 }} />
                  {room.hostIp}:{room.wsPort}
                </span>
                <span className="status-tag slot">
                  {room.isHost ? 'YOU ARE HOSTING' : 'CONNECTED TO HOST'}
                </span>
              </div>
              <h1 className="h1" style={{ fontSize: '1.75rem' }}>{room.roomName}</h1>
              <div style={{ fontSize: '0.86rem', color: 'var(--ink-2)', marginTop: 4 }}>
                Playing <strong style={{ color: game.accent }}>{game.title}</strong> • {room.mode} •{' '}
                <span className="tabular">{room.players.length}/{room.maxPlayers} Slots Filled</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              {room.isHost && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onHostSetStatus('playing')}
                >
                  <Play size={15} />
                  Launch Match Stage
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={onLeaveRoom}>
                <LogOut size={15} />
                {room.isHost ? 'Close Room' : 'Leave Room'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="lobby-layout">
        {/* Left Column: Roster + Host Game Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Player Roster (1–10 Slots) */}
          <section className="panel">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <div>
                <h2 className="h2">Squad Roster ({room.players.length} / {room.maxPlayers})</h2>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  Supports 1 player solo with AI bots up to 10 real players over Wi-Fi
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {room.isHost && room.players.length >= 2 && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    title="Split all players and bots evenly between Team A and Team B"
                    onClick={async () => {
                      for (let i = 0; i < room.players.length; i++) {
                        await onHostSetPlayerTeam(room.players[i].id, i % 2 === 0 ? 'A' : 'B');
                      }
                    }}
                  >
                    Balance Teams
                  </button>
                )}
                {room.isHost && room.players.length < room.maxPlayers && (
                  <button type="button" className="btn btn-ghost" onClick={onHostAddBot}>
                    <Bot size={15} />
                    + Add AI Bot
                  </button>
                )}
                {me && (
                  <button
                    type="button"
                    className={`btn ${me.ready ? 'btn-ok' : 'btn-ghost'}`}
                    onClick={onToggleReady}
                  >
                    <Check size={15} />
                    {me.ready ? 'Ready' : 'Mark Ready'}
                  </button>
                )}
              </div>
            </div>

            <div className="roster-grid">
              {room.players.map((p) => {
                const isSoccer = game.id === '05-neon-bumper-soccer';
                const canEditTeam = room.isHost || p.id === room.selfPlayerId;
                const labelFor = (tm: 'A' | 'B' | 'FFA') => {
                  if (tm === 'FFA') return isSoccer ? 'Auto' : 'FFA';
                  if (tm === 'A') return isSoccer ? 'Cyan' : 'Team A';
                  return isSoccer ? 'Violet' : 'Team B';
                };
                const accentFor = (tm: 'A' | 'B' | 'FFA') =>
                  tm === 'A' ? '#22D3EE' : tm === 'B' ? '#A855F7' : '#94A3B8';

                return (
                  <div
                    key={p.id}
                    className="player-slot"
                    style={{
                      borderColor:
                        p.team === 'A'
                          ? 'rgba(34, 211, 238, 0.34)'
                          : p.team === 'B'
                            ? 'rgba(168, 85, 247, 0.34)'
                            : undefined
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span className="avatar-circle" style={{ background: p.avatarColor }}>
                        {p.isBot ? <Bot size={15} /> : p.avatarBadge}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.88rem' }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {p.name}
                          </span>
                          {p.isHost && <Crown size={13} color="#F59E0B" />}
                          {p.id === room.selfPlayerId && (
                            <span style={{ fontSize: '0.68rem', color: '#38BDF8', fontFamily: 'var(--font-mono)' }}>
                              YOU
                            </span>
                          )}
                        </div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.69rem', color: 'var(--ink-3)' }} className="tabular">
                          {p.isBot ? 'AI BOT' : `${p.pingMs} ms • v${p.appVersion}`}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 2,
                          padding: 2,
                          borderRadius: 8,
                          background: 'rgba(6, 9, 17, 0.72)',
                          border: '1px solid var(--border-subtle)'
                        }}
                        role="group"
                        aria-label={`Team selection for ${p.name}`}
                      >
                        {(['A', 'B', 'FFA'] as const).map((tm) => {
                          const active = p.team === tm;
                          const col = accentFor(tm);
                          return (
                            <button
                              key={tm}
                              type="button"
                              disabled={!canEditTeam}
                              onClick={() => {
                                if (room.isHost) {
                                  void onHostSetPlayerTeam(p.id, tm);
                                } else if (p.id === room.selfPlayerId) {
                                  void onSetTeam(tm);
                                }
                              }}
                              style={{
                                appearance: 'none',
                                border: active ? `1px solid ${col}88` : '1px solid transparent',
                                background: active ? `${col}26` : 'transparent',
                                color: active ? col : 'var(--ink-3)',
                                fontFamily: 'var(--font-mono)',
                                fontSize: '0.64rem',
                                fontWeight: 700,
                                padding: '3px 6px',
                                borderRadius: 6,
                                cursor: canEditTeam ? 'pointer' : 'default',
                                opacity: !canEditTeam && !active ? 0.35 : 1,
                                transition: 'background-color 120ms, color 120ms'
                              }}
                              title={
                                canEditTeam
                                  ? `Assign ${p.name} to ${labelFor(tm)}`
                                  : `${p.name} is on ${labelFor(p.team)}`
                              }
                            >
                              {labelFor(tm)}
                            </button>
                          );
                        })}
                      </div>

                      <span className={`rail-badge ${p.ready ? 'is-live' : ''}`}>
                        {p.ready ? 'READY' : 'WAIT'}
                      </span>
                      {room.isHost && !p.isHost && (
                        <button
                          type="button"
                          className="win-btn"
                          title={p.isBot ? 'Remove bot' : 'Remove player'}
                          onClick={() => onHostRemovePlayer(p.id)}
                        >
                          <UserMinus size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {Array.from({ length: emptySlots }).map((_, idx) => (
                <div key={`empty-${idx}`} className="player-slot is-empty">
                  OPEN SLOT #{room.players.length + idx + 1}
                </div>
              ))}
            </div>

            {/* Live Team Split Summary */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }} className="tabular">
                <span style={{ color: '#22D3EE', fontWeight: 700 }}>
                  {game.id === '05-neon-bumper-soccer' ? 'CYAN' : 'TEAM A'}: {room.players.filter((p) => p.team === 'A').length}
                </span>
                <span style={{ color: 'var(--ink-3)' }}>•</span>
                <span style={{ color: '#A855F7', fontWeight: 700 }}>
                  {game.id === '05-neon-bumper-soccer' ? 'VIOLET' : 'TEAM B'}: {room.players.filter((p) => p.team === 'B').length}
                </span>
                <span style={{ color: 'var(--ink-3)' }}>•</span>
                <span style={{ color: 'var(--ink-2)' }}>
                  {game.id === '05-neon-bumper-soccer' ? 'AUTO' : 'FFA'}: {room.players.filter((p) => p.team === 'FFA').length}
                </span>
              </div>
              <span className="muted" style={{ fontSize: '0.74rem' }}>
                {room.isHost ? 'Click any player or bot team badge above to assign teams' : 'Click your team badge above to switch sides'}
              </span>
            </div>
          </section>

          {/* Host Configuration & Live Game Switcher */}
          <section className="panel">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <Settings2 size={16} color="#38BDF8" />
              <h2 className="h2">Match &amp; Game Configuration</h2>
              {!room.isHost && (
                <span className="ver-pill" style={{ marginLeft: 'auto' }}>Controlled by Host</span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr) 110px', gap: 12 }}>
              <label className="field">
                <span className="field-label">Selected Game</span>
                <select
                  className="select"
                  disabled={!room.isHost}
                  value={room.gameId}
                  onChange={(e) => onHostUpdateConfig({ gameId: e.target.value })}
                >
                  {games.map((g) => (
                    <option key={g.id} value={g.id}>
                      [{g.code}] {g.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="field-label">Game Mode</span>
                <select
                  className="select"
                  disabled={!room.isHost}
                  value={room.mode}
                  onChange={(e) => onHostUpdateConfig({ mode: e.target.value })}
                >
                  {game.modes.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="field-label">Max Slots</span>
                <input
                  className="input tabular"
                  type="number"
                  min={1}
                  max={10}
                  disabled={!room.isHost}
                  value={room.maxPlayers}
                  onChange={(e) =>
                    onHostUpdateConfig({
                      maxPlayers: Math.max(1, Math.min(10, Number(e.target.value) || 10))
                    })
                  }
                />
              </label>
            </div>

            {game.settingsSchema.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginTop: 14 }}>
                {game.settingsSchema.map((spec) => {
                  const val = room.settings[spec.key] ?? spec.defaultValue;
                  return (
                    <label key={spec.key} className="field">
                      <span className="field-label">{spec.label}</span>
                      {spec.type === 'select' ? (
                        <select
                          className="select"
                          disabled={!room.isHost}
                          value={String(val)}
                          onChange={(e) =>
                            onHostUpdateConfig({ settings: { [spec.key]: e.target.value } })
                          }
                        >
                          {(spec.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : spec.type === 'number' ? (
                        <input
                          className="input tabular"
                          type="number"
                          min={spec.min}
                          max={spec.max}
                          disabled={!room.isHost}
                          value={Number(val)}
                          onChange={(e) =>
                            onHostUpdateConfig({ settings: { [spec.key]: Number(e.target.value) } })
                          }
                        />
                      ) : (
                        <button
                          type="button"
                          disabled={!room.isHost}
                          className={`btn ${val ? 'btn-ok' : 'btn-ghost'}`}
                          onClick={() => onHostUpdateConfig({ settings: { [spec.key]: !val } })}
                        >
                          {val ? 'Enabled' : 'Disabled'}
                        </button>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Live Room Chat */}
        <aside className="panel chat-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottom: '1px solid var(--border-subtle)' }}>
            <h2 className="h2" style={{ fontSize: '1.05rem' }}>LAN Room Chat</h2>
            <span className="ver-pill tabular">{room.chat.length} msgs</span>
          </div>

          <div className="chat-messages">
            {room.chat.map((m) => (
              <div key={m.id} className={`chat-msg ${m.system ? 'is-system' : ''}`}>
                {!m.system && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                    <strong style={{ color: m.senderColor, fontSize: '0.78rem' }}>{m.senderName}</strong>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: 'var(--ink-3)' }}>
                      {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                )}
                <div>{m.text}</div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={submitChat} style={{ display: 'flex', gap: 8, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
            <input
              className="input"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Message everyone in this room..."
              maxLength={240}
            />
            <button type="submit" className="btn btn-primary" aria-label="Send message">
              <Send size={14} />
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
};
