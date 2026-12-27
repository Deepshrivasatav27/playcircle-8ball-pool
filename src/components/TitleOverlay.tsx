import React from 'react';
import { t } from '../game/services';
import type { Language } from '../game/types';

interface TitleOverlayProps {
  language: Language;
  onPlayNow: () => void;
  onOpenLobby: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  language,
  onPlayNow,
  onOpenLobby,
}) => {
  return (
    <div
      className="absolute inset-0 z-20 flex flex-col justify-between pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(10,12,13,0.88) 0%, rgba(10,12,13,0.52) 42%, rgba(10,12,13,0.08) 76%, rgba(10,12,13,0.28) 100%)',
      }}
    >
      {/* Left/Center Title Lockup positioned cleanly over negative space beside live 3D table */}
      <div className="flex flex-1 items-center px-7 sm:px-14 md:px-20">
        <div className="max-w-md pointer-events-auto">
          {/* Bespoke inline SVG crest & lockup */}
          <svg
            viewBox="0 0 380 112"
            className="w-64 sm:w-80 h-auto mb-5"
            aria-label="PlayCircle 8-Ball Pool"
          >
            <g transform="translate(8, 12)">
              {/* Stylized 8-ball crest emblem */}
              <circle cx="44" cy="44" r="40" fill="#131618" stroke="#d4af6a" strokeWidth="2.5" />
              <circle cx="44" cy="44" r="33" fill="none" stroke="rgba(212,175,106,0.35)" strokeWidth="1" />
              <circle cx="44" cy="44" r="19" fill="#f5f1e6" />
              <text
                x="44"
                y="53.5"
                textAnchor="middle"
                fontSize="28"
                fontWeight="700"
                fill="#131618"
                fontFamily="Cinzel, Georgia, serif"
              >
                8
              </text>
              <ellipse cx="32" cy="24" rx="11" ry="5.5" fill="#ffffff" opacity="0.24" transform="rotate(-28 32 24)" />
            </g>
            {/* Brand wordmark */}
            <text
              x="110"
              y="43"
              fontSize="14"
              fontWeight="600"
              letterSpacing="4.5"
              fill="#d4af6a"
              fontFamily="DM Sans, sans-serif"
            >
              PLAYCIRCLE
            </text>
            <text
              x="109"
              y="84"
              fontSize="40"
              fontWeight="700"
              letterSpacing="1"
              fill="#f3efe6"
              fontFamily="Cinzel, Georgia, serif"
            >
              8-Ball Pool
            </text>
          </svg>

          <p className="text-sm sm:text-base text-[#c7cbc9] leading-relaxed mb-7 max-w-sm">
            {language === 'hi'
              ? 'सटीक भौतिकी, स्पिन नियंत्रण, पाँच AI स्तर और वास्तविक 3D टेबल के साथ प्रीमियम बिलियर्ड्स।'
              : 'Realistic 3D tournament billiards with spin physics, dual cameras, five AI levels, and local multiplayer.'}
          </p>

          <div className="flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              data-start="true"
              onClick={onPlayNow}
              className="px-7 py-3.5 text-sm font-semibold tracking-wide text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] active:scale-[0.98] rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ecd095]"
              style={{ boxShadow: '0 8px 24px rgba(0,0,0,0.48)' }}
            >
              {t(language, 'playNow')}
            </button>
            <button
              type="button"
              onClick={onOpenLobby}
              className="px-6 py-3.5 text-sm font-medium text-[#f3efe6] hover:text-[#ecd095] border border-[rgba(212,175,106,0.38)] hover:border-[#d4af6a] bg-[rgba(16,20,22,0.82)] rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              {t(language, 'lobby')}
            </button>
          </div>
        </div>
      </div>

      {/* Single flat, borderless control-hint line */}
      <div className="px-7 sm:px-14 md:px-20 pb-6 flex items-center justify-between text-xs text-[#9fa5a2]">
        <span className="tracking-wide">{t(language, 'controlHint')}</span>
      </div>
    </div>
  );
};
