import React from 'react';
import { ArrowLeft, Coins, Play, Home } from 'lucide-react';
import {
  computeMatchDurationSeconds,
  computePlayerProgression,
  formatDuration,
  getArenaLabel,
} from '../game/navigation';
import { t } from '../game/services';
import type { Language, MatchState, PlayerStatsStore } from '../game/types';
import { LobbyBackdrop } from './LobbyBackdrop';
import { PlayerIntroCard } from './PlayerIntroCard';

interface GameOverModalProps {
  match: MatchState;
  stats: PlayerStatsStore;
  language: Language;
  isPortrait: boolean;
  tableSkinId: string;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  match,
  stats,
  language,
  isPortrait,
  tableSkinId,
  onPlayAgain,
  onReturnToLobby,
}) => {
  const isHi = language === 'hi';
  const winnerIdx = match.winner ?? 0;
  const playerOne = match.players[0];
  const playerTwo = match.players[1];
  const isP1Win = winnerIdx === 0;
  const arenaName = getArenaLabel(tableSkinId);
  const prog = computePlayerProgression(stats);
  const durationSec = computeMatchDurationSeconds(match);

  const oppLevel = playerTwo.isAI
    ? Math.max(1, Math.round((playerTwo.rating - 650) / 110))
    : Math.max(1, Math.round((playerTwo.rating - 700) / 120));

  // Honest rewards policy: AI practice & local matches never fabricate monetized coin rewards
  const isUnrankedPractice = match.mode === 'ai' || match.mode === 'local' || match.isSimulatedOnline;
  const rewardLabel = isUnrankedPractice
    ? isHi
      ? '0 कॉइन · प्रैक्टिस मैच'
      : '0 Coins · Unranked Practice'
    : isP1Win
      ? 'Authoritative Reward Pending'
      : '0 Coins';

  return (
    <LobbyBackdrop isPortrait={isPortrait} dim="deep">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gameover-title"
        data-testid="match-complete-screen"
        className="flex flex-1 flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-y-auto pc-scroll"
      >
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4">
          <div className="w-24 hidden sm:block" aria-hidden="true" />
          <div className="flex-1 text-center">
            <div className="text-[11px] font-bold tracking-[0.26em] text-[#ffd44d] uppercase">
              {arenaName}
            </div>
            <h2
              id="gameover-title"
              className="mt-1 text-2xl sm:text-4xl font-bold text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.75)]"
              style={{ fontFamily: 'Cinzel, Georgia, serif' }}
            >
              {isP1Win ? t(language, 'victory') : t(language, 'defeat')}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#c7dcf7]">
              {match.players[winnerIdx].name} · {match.lastEventMessage}
            </p>
          </div>
          <div className="hidden sm:flex items-center gap-1.5 rounded-md border border-[#e0b23c]/50 bg-[#051428] px-3 py-1.5 shrink-0">
            <Coins size={14} className="text-[#ffd447]" />
            <span className="font-mono-num text-xs font-bold text-[#ffdf75]">
              {stats.coins.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Center Winner Showcase */}
        <div className="my-6 sm:my-auto flex flex-col items-center">
          <div className="flex w-full max-w-3xl flex-row items-center justify-center gap-4 sm:gap-10 md:gap-16 pt-8 sm:pt-10">
            <PlayerIntroCard
              name={playerOne.name}
              level={prog.level}
              avatarVariant="player"
              side="left"
              isWinner={winnerIdx === 0}
              isLoser={winnerIdx !== 0}
              subLabel={`${playerOne.ballsPocketed} pocketed`}
              size={isPortrait ? 'sm' : 'lg'}
            />

            {/* Center VS + Authoritative Reward Note */}
            <div className="flex flex-col items-center shrink-0">
              <div
                className="text-3xl sm:text-5xl font-black italic text-[#ffd83b] drop-shadow-[0_5px_20px_rgba(255,196,0,0.7)] pc-vs-pop"
                style={{ fontFamily: 'Cinzel, Georgia, serif' }}
              >
                VS
              </div>
              <div className="mt-2.5 flex items-center gap-1 rounded-md border border-[#e0b23c]/40 bg-[#061830]/92 px-2.5 py-1 text-[10px] sm:text-[11px] font-semibold text-[#ffe08a] whitespace-nowrap">
                <Coins size={12} className="text-[#ffd447]" />
                <span>{rewardLabel}</span>
              </div>
            </div>

            <PlayerIntroCard
              name={playerTwo.name}
              level={oppLevel}
              avatarVariant={playerTwo.isAI ? 'ai' : 'friend'}
              side="right"
              isAI={playerTwo.isAI}
              isWinner={winnerIdx === 1}
              isLoser={winnerIdx !== 1}
              subLabel={`${playerTwo.ballsPocketed} pocketed`}
              size={isPortrait ? 'sm' : 'lg'}
            />
          </div>

          {/* Authoritative Match Statistics Row */}
          <div className="mt-7 grid w-full max-w-xl grid-cols-4 gap-2 sm:gap-3 rounded-xl border border-[#2f6eb5]/45 bg-[#061830]/92 px-3 sm:px-5 py-3.5 text-center">
            <div>
              <div className="font-mono-num text-lg sm:text-2xl font-bold text-white">
                {playerOne.ballsPocketed}
              </div>
              <div className="text-[10px] sm:text-[11px] text-[#9ebde6]">
                {t(language, 'pocketed')}
              </div>
            </div>
            <div>
              <div className="font-mono-num text-lg sm:text-2xl font-bold text-white">
                {playerOne.shotsTaken}
              </div>
              <div className="text-[10px] sm:text-[11px] text-[#9ebde6]">
                {t(language, 'shots')}
              </div>
            </div>
            <div>
              <div className="font-mono-num text-lg sm:text-2xl font-bold text-[#ffe066]">
                {playerOne.bestRun}
              </div>
              <div className="text-[10px] sm:text-[11px] text-[#9ebde6]">
                {t(language, 'bestRun')}
              </div>
            </div>
            <div>
              <div className="font-mono-num text-lg sm:text-2xl font-bold text-white">
                {formatDuration(durationSec)}
              </div>
              <div className="text-[10px] sm:text-[11px] text-[#9ebde6]">
                {isHi ? 'अवधि' : 'Duration'}
              </div>
            </div>
          </div>

          {/* Primary Actions: Play Again & Lobby */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3 w-full max-w-md">
            <button
              type="button"
              data-start="true"
              data-testid="match-complete-play-again"
              onClick={onPlayAgain}
              className="flex flex-1 min-w-[140px] items-center justify-center gap-2 rounded-xl border-2 border-[#9eff70] px-5 py-3 text-sm font-extrabold text-white cursor-pointer hover:brightness-105 active:scale-[0.98] transition whitespace-nowrap"
              style={{
                background: 'linear-gradient(180deg, #43d118 0%, #1d8f0c 60%, #105c05 100%)',
                boxShadow: '0 8px 22px rgba(24,148,12,0.45)',
              }}
            >
              <Play size={16} className="fill-white" />
              <span>{t(language, 'playAgain')}</span>
            </button>

            <button
              type="button"
              data-testid="match-complete-lobby-btn"
              onClick={onReturnToLobby}
              className="flex flex-1 min-w-[140px] items-center justify-center gap-2 rounded-xl border-2 border-[#6eaef5] bg-[#113d75] hover:bg-[#195199] px-5 py-3 text-sm font-extrabold text-white cursor-pointer active:scale-[0.98] transition whitespace-nowrap"
              style={{
                boxShadow: '0 8px 22px rgba(10,48,108,0.48)',
              }}
            >
              <Home size={16} />
              <span>{t(language, 'lobby')}</span>
            </button>
          </div>
        </div>

        {/* Bottom-left red Back button -> clean return to Main Lobby */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            data-testid="match-complete-back-btn"
            onClick={onReturnToLobby}
            className="flex h-11 w-14 items-center justify-center rounded-xl border-2 border-[#ff8e8e] text-white cursor-pointer hover:brightness-110 active:scale-95 transition"
            style={{
              background: 'linear-gradient(180deg, #ff4040 0%, #b31212 100%)',
              boxShadow: '0 6px 16px rgba(0,0,0,0.5)',
            }}
            aria-label="Return to Main Lobby"
          >
            <ArrowLeft size={22} />
          </button>
          <span className="text-[11px] text-[#9ec0ea]">
            Match ID · {match.matchId.slice(-8)}
          </span>
        </div>
      </div>
    </LobbyBackdrop>
  );
};
