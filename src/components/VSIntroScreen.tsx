import React, { useEffect, useState } from 'react';
import { ArrowLeft, Play } from 'lucide-react';
import { computePlayerProgression } from '../game/navigation';
import type { PendingMatchConfig } from '../game/navigation';
import type { Language, PlayerStatsStore } from '../game/types';
import { LobbyBackdrop } from './LobbyBackdrop';
import { PlayerIntroCard } from './PlayerIntroCard';

interface VSIntroScreenProps {
  language: Language;
  isPortrait: boolean;
  stats: PlayerStatsStore;
  pendingMatch: PendingMatchConfig;
  onCancel: () => void;
  onProceedToLoad: () => void;
}

export const VSIntroScreen: React.FC<VSIntroScreenProps> = ({
  language,
  isPortrait,
  stats,
  pendingMatch,
  onCancel,
  onProceedToLoad,
}) => {
  const isHi = language === 'hi';
  const prog = computePlayerProgression(stats);
  const [countdown, setCountdown] = useState(3);
  const opponentLevel = pendingMatch.opponentIsAI
    ? Math.max(1, Math.round((pendingMatch.opponentRating - 650) / 110))
    : Math.max(1, Math.round((pendingMatch.opponentRating - 700) / 120));

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 850);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (countdown === 0) {
      onProceedToLoad();
    }
  }, [countdown, onProceedToLoad]);

  return (
    <LobbyBackdrop isPortrait={isPortrait} dim="deep">
      <div className="flex flex-1 flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-y-auto pc-scroll">
        {/* Arena Title */}
        <div className="text-center pc-fade-in">
          <div className="text-[11px] font-bold tracking-[0.26em] text-[#ffd44d] uppercase">
            {pendingMatch.matchTypeLabel}
          </div>
          <h2
            className="mt-1 text-2xl sm:text-4xl font-bold text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.75)]"
            style={{ fontFamily: 'Cinzel, Georgia, serif' }}
          >
            {pendingMatch.arenaName}
          </h2>
        </div>

        {/* Center VS Cards */}
        <div className="my-4 sm:my-auto flex flex-col items-center">
          <div className="flex w-full max-w-3xl flex-row items-center justify-center gap-4 sm:gap-10 md:gap-16">
            <PlayerIntroCard
              name="You"
              level={prog.level}
              avatarVariant="player"
              side="left"
              subLabel={pendingMatch.entryLabel}
              size={isPortrait ? 'sm' : 'lg'}
            />

            {/* Center VS & Readiness Tile */}
            <div className="flex flex-col items-center shrink-0">
              <div
                className="text-4xl sm:text-6xl font-black italic text-[#ffd83b] drop-shadow-[0_5px_20px_rgba(255,196,0,0.7)] pc-vs-pop"
                style={{ fontFamily: 'Cinzel, Georgia, serif' }}
              >
                VS
              </div>
              <div className="mt-3 flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-xl border-2 border-[#3f75b5] bg-[#071f3d] font-mono-num text-xl sm:text-2xl font-extrabold text-[#ffe066] shadow-[0_6px_18px_rgba(0,0,0,0.65)]">
                {countdown > 0 ? countdown : 'GO'}
              </div>
              <span className="mt-1.5 text-[10px] sm:text-[11px] font-semibold text-[#c5dcf8] whitespace-nowrap">
                {countdown > 0 ? 'Match starting' : 'Ready'}
              </span>
            </div>

            <PlayerIntroCard
              name={pendingMatch.opponentName}
              level={opponentLevel}
              avatarVariant={pendingMatch.opponentIsAI ? 'ai' : 'friend'}
              side="right"
              isAI={pendingMatch.opponentIsAI}
              clubName={pendingMatch.opponentIsAI ? undefined : pendingMatch.opponentClub}
              subLabel={pendingMatch.entryLabel}
              size={isPortrait ? 'sm' : 'lg'}
            />
          </div>

          {/* Match Rules Strip */}
          <div className="mt-6 rounded-xl border border-[#2f6eb5]/45 bg-[#061830]/90 px-4 py-2 text-center text-[11px] sm:text-xs font-medium text-[#d2e5fc]">
            {pendingMatch.rulesLabel}
          </div>
        </div>

        {/* Bottom Cancel & Instant Launch */}
        <div className="flex items-center justify-between gap-3 pt-2">
          <button
            type="button"
            data-testid="vs-cancel-btn"
            onClick={onCancel}
            className="flex items-center gap-2 rounded-xl border-2 border-[#ff8e8e] px-4 h-11 text-xs sm:text-sm font-bold text-white cursor-pointer hover:brightness-110 active:scale-95 transition"
            style={{
              background: 'linear-gradient(180deg, #ff4040 0%, #b31212 100%)',
              boxShadow: '0 6px 16px rgba(0,0,0,0.5)',
            }}
          >
            <ArrowLeft size={18} />
            <span>{isHi ? 'रद्द करें' : 'Back'}</span>
          </button>

          <button
            type="button"
            data-testid="vs-start-now-btn"
            onClick={onProceedToLoad}
            className="flex items-center gap-2 rounded-xl border-2 border-[#9eff70] px-5 sm:px-7 h-11 text-xs sm:text-sm font-extrabold text-white cursor-pointer hover:brightness-105 active:scale-95 transition whitespace-nowrap"
            style={{
              background: 'linear-gradient(180deg, #43d118 0%, #1d8f0c 60%, #105c05 100%)',
              boxShadow: '0 6px 20px rgba(24,148,12,0.45)',
            }}
          >
            <Play size={16} className="fill-white" />
            <span>{isHi ? 'अभी शुरू करें' : 'Play Now'}</span>
          </button>
        </div>
      </div>
    </LobbyBackdrop>
  );
};
