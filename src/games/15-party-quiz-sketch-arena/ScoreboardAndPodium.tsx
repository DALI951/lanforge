import React, { useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Brain,
  Crown,
  Eye,
  Flame,
  LogOut,
  Minus,
  Palette,
  PartyPopper,
  Play,
  Rocket,
  RotateCcw,
  Square,
  Zap
} from 'lucide-react';
import type { PartyPlayerState, ShowAward } from './types';

function awardIcon(icon: ShowAward['icon']) {
  switch (icon) {
    case 'palette':
      return <Palette size={20} />;
    case 'brain':
      return <Brain size={20} />;
    case 'zap':
      return <Zap size={20} />;
    case 'flame':
      return <Flame size={20} />;
    case 'eye':
      return <Eye size={20} />;
    case 'rocket':
      return <Rocket size={20} />;
    case 'party':
      return <PartyPopper size={20} />;
    default:
      return <Crown size={20} />;
  }
}

interface ScoreboardViewProps {
  players: PartyPlayerState[];
  roundNumber: number;
  totalRounds: number;
  isHost: boolean;
  onSkip: () => void;
  skipDisabled: boolean;
}

export const ScoreboardView: React.FC<ScoreboardViewProps> = ({
  players,
  roundNumber,
  totalRounds,
  isHost,
  onSkip,
  skipDisabled
}) => {
  const sorted = [...players].sort((a, b) => a.rank - b.rank);
  const maxScore = Math.max(100, sorted[0]?.score ?? 100);

  return (
    <div className="pq-scoreboard-wrap">
      <div className="pq-sb-head">
        <div>
          <div className="pq-kicker">ROUND {roundNumber} OF {totalRounds} COMPLETE</div>
          <h2 className="pq-sb-title">LIVE BROADCAST STANDINGS</h2>
        </div>
        {isHost && (
          <button
            type="button"
            className="pq-btn pq-btn-gold"
            disabled={skipDisabled}
            onClick={onSkip}
          >
            <Play size={15} />
            Next Round Now
          </button>
        )}
      </div>

      <div className="pq-sb-list">
        {sorted.map((p, idx) => {
          const delta = p.prevRank - p.rank;
          const pct = Math.max(8, Math.round((p.score / maxScore) * 100));
          return (
            <div
              key={p.id}
              className={`pq-sb-row ${idx === 0 ? 'is-leader' : ''}`}
              style={{ animationDelay: `${idx * 45}ms` }}
            >
              <div className="pq-sb-rank tabular">
                <span>#{p.rank}</span>
                {delta > 0 ? (
                  <span className="pq-rank-up">
                    <ArrowUp size={12} />
                    {delta}
                  </span>
                ) : delta < 0 ? (
                  <span className="pq-rank-down">
                    <ArrowDown size={12} />
                    {Math.abs(delta)}
                  </span>
                ) : (
                  <span className="pq-rank-flat">
                    <Minus size={12} />
                  </span>
                )}
              </div>

              <span className="pq-sb-avatar" style={{ background: p.avatarColor }}>
                {p.avatarBadge}
              </span>

              <div className="pq-sb-main">
                <div className="pq-sb-name-line">
                  <span className="pq-sb-name">
                    {p.name}
                    {p.isBot && <span className="pq-bot-tag">BOT</span>}
                  </span>
                  {p.streak >= 2 && (
                    <span className="pq-streak-chip">
                      <Flame size={12} />
                      {p.streak}×
                    </span>
                  )}
                </div>
                <div className="pq-sb-bar-track">
                  <div
                    className="pq-sb-bar-fill"
                    style={{
                      width: `${pct}%`,
                      background: `linear-gradient(90deg, ${p.avatarColor}, #FACC15)`
                    }}
                  />
                </div>
              </div>

              <div className="pq-sb-score-col tabular">
                <span className="pq-sb-score">{p.score.toLocaleString()}</span>
                {p.lastGain !== 0 && (
                  <span className={`pq-sb-gain ${p.lastGain < 0 ? 'is-neg' : ''}`}>
                    {p.lastGain > 0 ? `+${p.lastGain}` : p.lastGain}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ----------------------------------------------------------
   GRAND CHAMPIONSHIP CONFETTI PODIUM
   ---------------------------------------------------------- */
interface PodiumViewProps {
  players: PartyPlayerState[];
  awards: ShowAward[];
  isHost: boolean;
  onRematch: () => void;
  onExitToLobby: () => void;
  onLeaveRoom: () => void;
}

export const PodiumView: React.FC<PodiumViewProps> = ({
  players,
  awards,
  isHost,
  onRematch,
  onExitToLobby,
  onLeaveRoom
}) => {
  const confettiRef = useRef<HTMLCanvasElement | null>(null);
  const sorted = [...players].sort((a, b) => a.rank - b.rank);
  const first = sorted[0];
  const second = sorted[1];
  const third = sorted[2];
  const rest = sorted.slice(3);

  // GPU-light 2D Canvas confetti fountain
  useEffect(() => {
    const canvas = confettiRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = canvas.clientWidth || 960;
      canvas.height = canvas.clientHeight || 520;
    };
    resize();

    const colors = ['#F472B6', '#FACC15', '#38BDF8', '#34D399', '#A78BFA', '#FB923C', '#FFFFFF'];
    const particles = Array.from({ length: 110 }, () => ({
      x: Math.random() * canvas.width,
      y: -Math.random() * canvas.height * 0.8,
      w: 6 + Math.random() * 6,
      h: 4 + Math.random() * 8,
      vx: (Math.random() - 0.5) * 1.8,
      vy: 1.6 + Math.random() * 2.8,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.16,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    let raf = 0;
    let lastTs = performance.now();
    const draw = (ts: number) => {
      const dtScale = Math.min(2.5, Math.max(0.25, (ts - lastTs) / 16.67));
      lastTs = ts;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx * dtScale;
        p.y += p.vy * dtScale;
        p.rot += p.vrot * dtScale;
        if (p.y > canvas.height + 20) {
          p.y = -20;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const renderPedestal = (p: PartyPlayerState | undefined, place: 1 | 2 | 3) => {
    if (!p) return <div className="pq-pedestal-empty" />;
    return (
      <div className={`pq-pedestal is-p${place}`}>
        <div className="pq-ped-crown">
          {place === 1 ? <Crown size={30} /> : <span className="pq-ped-medal">#{place}</span>}
        </div>
        <div className="pq-ped-avatar" style={{ background: p.avatarColor }}>
          {p.avatarBadge}
        </div>
        <div className="pq-ped-name">{p.name}</div>
        <div className="pq-ped-score tabular">{p.score.toLocaleString()} PTS</div>
        <div className="pq-ped-block">
          <span>{place}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="pq-podium-wrap">
      <canvas ref={confettiRef} className="pq-confetti-canvas" />

      <div className="pq-podium-head">
        <div className="pq-kicker">SHOW FINALE • CHAMPIONSHIP RESULTS</div>
        <h1 className="pq-podium-title">
          {first ? `${first.name} Steals the Crown!` : 'Grand Finale'}
        </h1>
      </div>

      {/* 2nd - 1st - 3rd Elevated Pedestals */}
      <div className="pq-pedestals-row">
        {renderPedestal(second, 2)}
        {renderPedestal(first, 1)}
        {renderPedestal(third, 3)}
      </div>

      {/* Awards Shelf */}
      {awards.length > 0 && (
        <div className="pq-awards-grid">
          {awards.map((a) => (
            <div key={a.id} className="pq-award-card">
              <div className="pq-award-icon" style={{ color: a.playerColor }}>
                {awardIcon(a.icon)}
              </div>
              <div className="pq-award-body">
                <div className="pq-award-title">{a.title}</div>
                <div className="pq-award-winner" style={{ color: a.playerColor }}>
                  {a.playerName}
                </div>
                <div className="pq-award-sub">{a.metric}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Remaining Finalists */}
      {rest.length > 0 && (
        <div className="pq-rest-strip">
          {rest.map((p) => (
            <span key={p.id} className="pq-status-pill">
              <span className="pq-mini-rank tabular">#{p.rank}</span>
              <span className="pq-mini-avatar" style={{ background: p.avatarColor }}>
                {p.avatarBadge}
              </span>
              <span>{p.name}</span>
              <strong className="tabular">{p.score.toLocaleString()}</strong>
            </span>
          ))}
        </div>
      )}

      {/* CTA Controls */}
      <div className="pq-podium-actions">
        {isHost && (
          <button type="button" className="pq-btn pq-btn-gold" onClick={onRematch}>
            <RotateCcw size={15} />
            Start New Show
          </button>
        )}
        {isHost && (
          <button type="button" className="pq-btn pq-btn-ghost" onClick={onExitToLobby}>
            <Square size={14} />
            Back to Lobby
          </button>
        )}
        <button type="button" className="pq-btn pq-btn-danger" onClick={onLeaveRoom}>
          <LogOut size={14} />
          Leave Room
        </button>
      </div>
    </div>
  );
};
