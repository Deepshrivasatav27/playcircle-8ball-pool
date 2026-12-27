import React from 'react';
import { t } from '../game/services';
import type { Language } from '../game/types';

interface PauseModalProps {
  language: Language;
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onOpenLobby: () => void;
  onTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  language,
  onResume,
  onRestart,
  onOpenSettings,
  onOpenLobby,
  onTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(6, 8, 10, 0.72)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-title"
        className="w-full max-w-sm rounded-lg border p-6 pc-fade-in"
        style={{
          background: '#111518',
          borderColor: 'rgba(212, 175, 106, 0.34)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
        }}
      >
        <h2 id="pause-title" className="font-display text-2xl text-[#f3efe6] mb-5 text-center">
          {t(language, 'pause')}
        </h2>
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 rounded-md text-sm font-semibold text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] cursor-pointer"
          >
            {t(language, 'resume')}
          </button>
          <button
            type="button"
            data-testid="pause-settings-btn"
            onClick={onOpenSettings}
            className="w-full py-3 rounded-md text-sm font-medium text-[#ecd095] bg-[#1a2220] hover:bg-[#232f2c] border border-[#d4af6a]/35 cursor-pointer"
          >
            {t(language, 'settings')}
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-3 rounded-md text-sm font-medium text-[#f3efe6] bg-[#1a2024] hover:bg-[#232b30] border border-white/10 cursor-pointer"
          >
            {t(language, 'restart')}
          </button>
          <button
            type="button"
            onClick={onOpenLobby}
            className="w-full py-3 rounded-md text-sm font-medium text-[#f3efe6] bg-[#1a2024] hover:bg-[#232b30] border border-white/10 cursor-pointer"
          >
            {t(language, 'lobby')}
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="w-full py-2.5 text-sm font-medium text-[#9fa5a2] hover:text-[#f3efe6] cursor-pointer"
          >
            {t(language, 'mainTitle')}
          </button>
        </div>
      </div>
    </div>
  );
};
