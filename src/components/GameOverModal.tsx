import React from 'react';
import { t } from '../game/services';
import type { Language, MatchState } from '../game/types';

interface GameOverModalProps {
  match: MatchState;
  language: Language;
  onPlayAgain: () => void;
  onOpenLobby: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  match,
  language,
  onPlayAgain,
  onOpenLobby,
}) => {
  const winnerIdx = match.winner ?? 0;
  const winner = match.players[winnerIdx];
  const playerOne = match.players[0];
  const isP1Win = winnerIdx === 0;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(6, 8, 10, 0.78)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gameover-title"
        className="w-full max-w-md rounded-lg border p-7 pc-fade-in"
        style={{
          background: '#111518',
          borderColor: 'rgba(212, 175, 106, 0.42)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.72)',
        }}
      >
        <div className="text-center mb-6">
          <h2 id="gameover-title" className="font-display text-3xl text-[#ecd095] mb-1.5">
            {isP1Win ? t(language, 'victory') : t(language, 'defeat')}
          </h2>
          <p className="text-sm text-[#c7cbc9]">
            {winner.name} · {match.lastEventMessage}
          </p>
        </div>

        {/* Clean tabular-nums match snapshot */}
        <div className="grid grid-cols-3 gap-3 mb-7 border-y border-white/10 py-4">
          <div className="text-center">
            <div className="font-mono-num text-2xl font-semibold text-[#f3efe6]">
              {playerOne.ballsPocketed}
            </div>
            <div className="text-[11px] text-[#9fa5a2]">{t(language, 'pocketed')}</div>
          </div>
          <div className="text-center">
            <div className="font-mono-num text-2xl font-semibold text-[#f3efe6]">
              {playerOne.shotsTaken}
            </div>
            <div className="text-[11px] text-[#9fa5a2]">{t(language, 'shots')}</div>
          </div>
          <div className="text-center">
            <div className="font-mono-num text-2xl font-semibold text-[#f3efe6]">
              {playerOne.bestRun}
            </div>
            <div className="text-[11px] text-[#9fa5a2]">{t(language, 'bestRun')}</div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="flex-1 py-3 rounded-md text-sm font-semibold text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] cursor-pointer"
          >
            {t(language, 'playAgain')}
          </button>
          <button
            type="button"
            onClick={onOpenLobby}
            className="flex-1 py-3 rounded-md text-sm font-medium text-[#f3efe6] bg-[#1a2024] hover:bg-[#232b30] border border-white/10 cursor-pointer"
          >
            {t(language, 'lobby')}
          </button>
        </div>
      </div>
    </div>
  );
};
