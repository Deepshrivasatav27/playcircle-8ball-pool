import React from 'react';
import { t } from '../game/services';
import type { Language } from '../game/types';

interface PauseModalProps {
  language: Language;
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onReturnToLobby: () => void;
  onExitToPlayCircle?: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  language,
  onResume,
  onRestart,
  onOpenSettings,
  onReturnToLobby,
  onExitToPlayCircle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(4, 12, 26, 0.78)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-title"
        className="w-full max-w-sm rounded-xl border p-6 pc-fade-in"
        style={{
          background: '#081d38',
          borderColor: 'rgba(255, 212, 77, 0.42)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.72)',
        }}
      >
        <h2 id="pause-title" className="font-display text-2xl text-white mb-5 text-center">
          {t(language, 'pause')}
        </h2>
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 rounded-lg text-sm font-extrabold text-white cursor-pointer hover:brightness-105"
            style={{ background: 'linear-gradient(180deg, #43d118 0%, #1d8f0c 100%)' }}
          >
            {t(language, 'resume')}
          </button>
          <button
            type="button"
            data-testid="pause-settings-btn"
            onClick={onOpenSettings}
            className="w-full py-3 rounded-lg text-sm font-semibold text-[#ffe082] bg-[#0f2f59] hover:bg-[#164078] border border-[#ffd44d]/35 cursor-pointer"
          >
            {t(language, 'settings')}
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-3 rounded-lg text-sm font-semibold text-white bg-[#0f2a4d] hover:bg-[#163a69] border border-white/15 cursor-pointer"
          >
            {t(language, 'restart')}
          </button>
          <button
            type="button"
            data-testid="pause-lobby-btn"
            onClick={onReturnToLobby}
            className="w-full py-3 rounded-lg text-sm font-semibold text-[#ffd1cc] bg-[#521616] hover:bg-[#6b1e1e] border border-[#ff7b7b]/40 cursor-pointer"
          >
            {t(language, 'lobby')}
          </button>
          {onExitToPlayCircle && (
            <button
              type="button"
              data-testid="pause-exit-playcircle-btn"
              onClick={onExitToPlayCircle}
              className="w-full py-2.5 rounded-lg text-xs font-semibold text-[#c7dcf7] bg-[#0a2342] hover:bg-[#113663] border border-white/15 cursor-pointer"
            >
              {t(language, 'returnToPlayCircle')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
