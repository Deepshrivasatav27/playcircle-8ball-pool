import React, { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { PendingMatchConfig } from '../game/navigation';
import { LobbyBackdrop } from './LobbyBackdrop';

interface MatchLoadingOverlayProps {
  isPortrait: boolean;
  pendingMatch: PendingMatchConfig;
  onReady: () => void;
  onCancel: () => void;
}

const INIT_STEPS = [
  'Verifying match session',
  'Loading table arena & balls',
  'Initializing physics engine',
  'Setting turns & 60s shot clock',
  'Calibrating camera & aiming',
];

export const MatchLoadingOverlay: React.FC<MatchLoadingOverlayProps> = ({
  isPortrait,
  pendingMatch,
  onReady,
  onCancel,
}) => {
  const [completedCount, setCompletedCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timers: number[] = [];

    INIT_STEPS.forEach((_, idx) => {
      const id = window.setTimeout(() => {
        if (!cancelled) setCompletedCount(idx + 1);
      }, 95 * (idx + 1));
      timers.push(id);
    });

    const finishId = window.setTimeout(() => {
      if (!cancelled) onReady();
    }, 95 * (INIT_STEPS.length + 1) + 80);
    timers.push(finishId);

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [onReady]);

  const progressPct = Math.round((completedCount / INIT_STEPS.length) * 100);

  return (
    <LobbyBackdrop isPortrait={isPortrait} dim="deep">
      <div className="flex flex-1 flex-col items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl border border-[#3a75b8]/55 bg-[#061830]/95 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.75)] pc-fade-in">
          <div className="text-center mb-5">
            <div className="text-[11px] font-bold tracking-[0.22em] text-[#ffd44d] uppercase">
              {pendingMatch.arenaName}
            </div>
            <h2
              className="mt-1 text-xl font-bold text-white"
              style={{ fontFamily: 'Cinzel, Georgia, serif' }}
            >
              Preparing Table
            </h2>
            <p className="mt-1 text-xs text-[#b7d1f2]">
              You vs {pendingMatch.opponentName}
            </p>
          </div>

          {/* Progress bar */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#030e1c] border border-white/10 mb-5">
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, #1fa610 0%, #7df556 100%)',
              }}
            />
          </div>

          {/* Sequential init steps */}
          <ul className="space-y-2.5 text-xs">
            {INIT_STEPS.map((label, idx) => {
              const done = idx < completedCount;
              const current = idx === completedCount;
              return (
                <li
                  key={label}
                  className={`flex items-center gap-2.5 ${
                    done ? 'text-[#c9ffba]' : current ? 'text-white' : 'text-[#6c8bb5]'
                  }`}
                >
                  {done ? (
                    <Check size={14} className="text-[#5ee846] shrink-0" />
                  ) : current ? (
                    <Loader2 size={14} className="text-[#ffd44d] animate-spin shrink-0" />
                  ) : (
                    <span className="h-3.5 w-3.5 rounded-full border border-white/20 shrink-0" />
                  )}
                  <span>{label}</span>
                </li>
              );
            })}
          </ul>

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={onCancel}
              className="text-xs font-medium text-[#9ec0ea] hover:text-white cursor-pointer"
            >
              Cancel &amp; Return to Lobby
            </button>
          </div>
        </div>
      </div>
    </LobbyBackdrop>
  );
};
