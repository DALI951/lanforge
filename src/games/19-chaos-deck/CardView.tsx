import React from 'react';
import { Ban, RefreshCw, Repeat, Shuffle } from 'lucide-react';
import { SUIT_META, type Card, type SuitColor } from './types';

interface CardViewProps {
  card: Card;
  size?: 'sm' | 'md' | 'lg';
  playable?: boolean;
  dimmed?: boolean;
  highlighted?: boolean;
  activeWildColor?: SuitColor;
  sevenZeroActive?: boolean;
  onClick?: () => void;
  style?: React.CSSProperties;
  className?: string;
}

function cornerLabel(value: Card['value']): string {
  switch (value) {
    case 'skip':
      return '⊘';
    case 'reverse':
      return '⇄';
    case 'draw2':
      return '+2';
    case 'wild':
      return 'W';
    case 'wild4':
      return '+4';
    default:
      return value;
  }
}

export const CardView: React.FC<CardViewProps> = ({
  card,
  size = 'md',
  playable = false,
  dimmed = false,
  highlighted = false,
  activeWildColor,
  sevenZeroActive = false,
  onClick,
  style,
  className = ''
}) => {
  const isWild = card.color === 'wild';
  const suitColor: SuitColor | undefined = card.color === 'wild' ? activeWildColor : card.color;
  const suitHex = suitColor ? SUIT_META[suitColor].hex : '#A78BFA';
  const suitGlow = suitColor ? SUIT_META[suitColor].glow : 'rgba(167, 139, 250, 0.45)';
  const suitDark = suitColor ? SUIT_META[suitColor].dark : '#1E1B4B';

  const corner = cornerLabel(card.value);
  const iconSize = size === 'sm' ? 18 : size === 'lg' ? 38 : 30;

  const renderCenter = () => {
    switch (card.value) {
      case 'skip':
        return <Ban size={iconSize} strokeWidth={2.6} />;
      case 'reverse':
        return <Repeat size={iconSize} strokeWidth={2.6} />;
      case 'draw2':
        return (
          <div className="cd-card-stack-glyph">
            <span className="cd-card-plus">+2</span>
          </div>
        );
      case 'wild':
        return (
          <div className="cd-wild-diamond" aria-hidden="true">
            <span className="cd-wq cd-wq-1" />
            <span className="cd-wq cd-wq-2" />
            <span className="cd-wq cd-wq-3" />
            <span className="cd-wq cd-wq-4" />
          </div>
        );
      case 'wild4':
        return (
          <div className="cd-wild4-center">
            <div className="cd-wild-mini-fan" aria-hidden="true">
              <span style={{ background: '#F43F5E', transform: 'rotate(-16deg) translate(-7px, 2px)' }} />
              <span style={{ background: '#06B6D4', transform: 'rotate(-6deg) translate(-2px, -1px)' }} />
              <span style={{ background: '#F59E0B', transform: 'rotate(6deg) translate(3px, -1px)' }} />
              <span style={{ background: '#10B981', transform: 'rotate(16deg) translate(8px, 2px)' }} />
            </div>
            <span className="cd-wild4-txt">+4</span>
          </div>
        );
      default:
        return (
          <div className="cd-num-wrap">
            <span className="cd-card-num">{card.value}</span>
            {sevenZeroActive && card.value === '7' && (
              <span className="cd-rule-chip" title="Swap hands with any player">
                <Shuffle size={10} /> SWAP
              </span>
            )}
            {sevenZeroActive && card.value === '0' && (
              <span className="cd-rule-chip" title="Rotate all hands">
                <RefreshCw size={10} /> ROTATE
              </span>
            )}
          </div>
        );
    }
  };

  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={onClick ? !playable : undefined}
      className={[
        'cd-card',
        `cd-card-${size}`,
        isWild ? 'cd-card-wild' : '',
        playable ? 'cd-card-playable' : '',
        dimmed ? 'cd-card-dimmed' : '',
        highlighted ? 'cd-card-highlighted' : '',
        className
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--suit-hex': suitHex,
          '--suit-glow': suitGlow,
          '--suit-dark': suitDark,
          ...style
        } as React.CSSProperties
      }
    >
      <div className="cd-card-inner">
        <span className="cd-corner cd-corner-tl">{corner}</span>
        <div className="cd-card-oval">
          <div className="cd-card-center">{renderCenter()}</div>
        </div>
        <span className="cd-corner cd-corner-br">{corner}</span>
        {isWild && activeWildColor && (
          <span className="cd-wild-active-dot" style={{ background: SUIT_META[activeWildColor].hex }} />
        )}
      </div>
    </Tag>
  );
};

export const CardBack: React.FC<{
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  style?: React.CSSProperties;
}> = ({ size = 'md', className = '', style }) => (
  <div className={`cd-card-back cd-card-${size} ${className}`} style={style}>
    <div className="cd-card-back-inner">
      <div className="cd-card-back-emblem">CD</div>
    </div>
  </div>
);
