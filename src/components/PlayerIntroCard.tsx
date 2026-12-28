import React, { useState } from 'react';
import { Bot, Shield, Star } from 'lucide-react';
import playerAvatarSrc from '../assets/images/avatar_player_1798479812045.jpg';
import aiAvatarSrc from '../assets/images/avatar_ai_1798479813244.jpg';
import friendAvatarSrc from '../assets/images/avatar_friend_two_1798481485822.jpg';

export type AvatarVariant = 'player' | 'ai' | 'friend';

export function getAvatarSource(variant: AvatarVariant): string {
  if (variant === 'ai') return aiAvatarSrc;
  if (variant === 'friend') return friendAvatarSrc;
  return playerAvatarSrc;
}

interface PlayerIntroCardProps {
  name: string;
  level: number;
  avatarVariant: AvatarVariant;
  side: 'left' | 'right';
  isAI?: boolean;
  clubName?: string;
  subLabel?: string;
  isWinner?: boolean;
  isLoser?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const PlayerIntroCard: React.FC<PlayerIntroCardProps> = ({
  name,
  level,
  avatarVariant,
  side,
  isAI = false,
  clubName,
  subLabel,
  isWinner = false,
  isLoser = false,
  size = 'md',
}) => {
  const [imgError, setImgError] = useState(false);

  const boxClass =
    size === 'sm'
      ? 'h-24 w-24 sm:h-28 sm:w-28'
      : size === 'lg'
        ? 'h-28 w-28 sm:h-36 sm:w-36 md:h-40 md:w-40'
        : 'h-26 w-26 sm:h-32 sm:w-32 md:h-36 md:w-36';

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || 'P';

  return (
    <div
      className={`relative flex flex-col items-center ${
        side === 'left' ? 'pc-slide-left' : 'pc-slide-right'
      } ${isLoser ? 'opacity-80' : ''}`}
    >
      {/* Winner radiant gold burst behind frame */}
      {isWinner && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 sm:-top-14 left-1/2 -translate-x-1/2 flex flex-col items-center"
        >
          <span
            className="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-wide text-[#ffe066] drop-shadow-[0_3px_12px_rgba(255,196,0,0.85)] whitespace-nowrap"
            style={{ fontFamily: 'Cinzel, Georgia, serif' }}
          >
            Winner
          </span>
        </div>
      )}

      {isWinner && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-52 w-52 sm:h-64 sm:w-64 rounded-full opacity-55 pc-spin-slow"
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0deg, rgba(255,214,72,0.5) 14deg, transparent 28deg, transparent 45deg, rgba(255,214,72,0.45) 59deg, transparent 73deg, transparent 90deg, rgba(255,214,72,0.5) 104deg, transparent 118deg, transparent 135deg, rgba(255,214,72,0.45) 149deg, transparent 163deg, transparent 180deg, rgba(255,214,72,0.5) 194deg, transparent 208deg, transparent 225deg, rgba(255,214,72,0.45) 239deg, transparent 253deg, transparent 270deg, rgba(255,214,72,0.5) 284deg, transparent 298deg, transparent 315deg, rgba(255,214,72,0.45) 329deg, transparent 343deg, transparent 360deg)',
            maskImage: 'radial-gradient(circle, rgba(0,0,0,0.95) 22%, transparent 72%)',
            WebkitMaskImage: 'radial-gradient(circle, rgba(0,0,0,0.95) 22%, transparent 72%)',
          }}
        />
      )}

      {/* Gold-framed square avatar container */}
      <div className={`relative z-10 ${boxClass}`}>
        <div
          className="h-full w-full rounded-xl p-[4px]"
          style={{
            background: isWinner
              ? 'linear-gradient(180deg, #fff1a8 0%, #f5b921 48%, #9b5d05 100%)'
              : 'linear-gradient(180deg, #ffe08a 0%, #d4962a 52%, #7d4a08 100%)',
            boxShadow: isWinner
              ? '0 0 36px rgba(255,204,48,0.65), 0 12px 28px rgba(0,0,0,0.68)'
              : '0 10px 26px rgba(0,0,0,0.68)',
          }}
        >
          <div className="relative h-full w-full overflow-hidden rounded-[8px] bg-[#0b1f3a]">
            {!imgError ? (
              <img
                src={getAvatarSource(avatarVariant)}
                alt={isAI ? `${name} avatar` : `${name} profile avatar`}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover object-top"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#123d73] to-[#081a33] text-2xl font-bold text-[#ffe08a]">
                {initials}
              </div>
            )}

            {/* Club badge inside bottom edge when available */}
            {(clubName || isAI) && (
              <div
                className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 px-1.5 py-1 text-[10px] font-semibold text-[#f3f7ff]"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(5,16,32,0) 0%, rgba(5,16,32,0.88) 45%, rgba(5,16,32,0.96) 100%)',
                }}
              >
                {isAI ? (
                  <>
                    <Bot size={11} className="text-[#78c8ff] shrink-0" />
                    <span className="truncate text-[#bfe6ff]">AI Opponent</span>
                  </>
                ) : (
                  <>
                    <Shield size={11} className="text-[#ffd25a] shrink-0" />
                    <span className="truncate">{clubName}</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Top-center ruby diamond crest */}
        <div
          aria-hidden="true"
          className="absolute -top-2 left-1/2 -translate-x-1/2 h-4 w-4 rotate-45 rounded-[2px] border border-[#ffe8a3]"
          style={{
            background: 'linear-gradient(135deg, #ff5d5d 0%, #c81d25 60%, #7d0c13 100%)',
            boxShadow: '0 2px 6px rgba(0,0,0,0.65)',
          }}
        />

        {/* Outer top-corner level star badge */}
        <div
          className={`absolute -top-3 ${
            side === 'left' ? '-left-3' : '-right-3'
          } flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center`}
          aria-label={`Level ${level}`}
        >
          <Star
            size={40}
            className="text-[#d6e0ec] fill-[#d6e0ec] drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
            strokeWidth={1.5}
          />
          <span className="absolute font-mono-num text-[11px] sm:text-xs font-extrabold text-[#0b1f3a]">
            {level}
          </span>
        </div>
      </div>

      {/* Name plate */}
      <div
        className="relative z-10 mt-3 w-full min-w-[130px] max-w-[190px] rounded-md px-3 py-1 text-center"
        style={{
          background:
            'linear-gradient(90deg, rgba(4,16,34,0) 0%, rgba(4,16,34,0.88) 18%, rgba(4,16,34,0.88) 82%, rgba(4,16,34,0) 100%)',
        }}
      >
        <div className="truncate text-sm sm:text-base font-bold text-[#ffffff] tracking-wide">
          {name}
        </div>
      </div>

      {subLabel && (
        <div className="relative z-10 mt-0.5 text-[11px] sm:text-xs font-medium text-[#d8e6f8] font-mono-num whitespace-nowrap">
          {subLabel}
        </div>
      )}
    </div>
  );
};
