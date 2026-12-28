import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, Coins, RefreshCw, Users, WifiOff, AlertTriangle } from 'lucide-react';
import { computePlayerProgression } from '../game/navigation';
import type { MatchmakingFailureStatus } from '../game/navigation';
import type { Language, PlayerStatsStore } from '../game/types';
import { LobbyBackdrop } from './LobbyBackdrop';
import { PlayerIntroCard } from './PlayerIntroCard';

interface MatchmakingScreenProps {
  language: Language;
  isPortrait: boolean;
  stats: PlayerStatsStore;
  arenaName: string;
  onCancel: () => void;
  onPlayVsAI: () => void;
  onOpenFriends: () => void;
}

const SEARCH_TIMEOUT_SEC = 10;

export const MatchmakingScreen: React.FC<MatchmakingScreenProps> = ({
  language,
  isPortrait,
  stats,
  arenaName,
  onCancel,
  onPlayVsAI,
  onOpenFriends,
}) => {
  const isHi = language === 'hi';
  const prog = computePlayerProgression(stats);
  const [status, setStatus] = useState<MatchmakingFailureStatus>('searching');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [attempt, setAttempt] = useState(1);
  const activeAttemptRef = useRef(0);

  useEffect(() => {
    const myAttempt = ++activeAttemptRef.current;
    setElapsedSec(0);

    // Check browser offline state immediately
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return;
    }

    setStatus('searching');

    const tickId = window.setInterval(() => {
      if (activeAttemptRef.current !== myAttempt) return;
      setElapsedSec((s) => s + 1);
    }, 1000);

    // Honest handshake check: this local client has no live multiplayer WebSocket backend.
    // Never fabricate a fake human opponent or pretend matchmaking succeeded!
    const checkId = window.setTimeout(() => {
      if (activeAttemptRef.current !== myAttempt) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline');
      } else {
        setStatus('server_unavailable');
      }
    }, 2400);

    // Hard timeout safety guard
    const timeoutId = window.setTimeout(() => {
      if (activeAttemptRef.current !== myAttempt) return;
      setStatus((prev) => (prev === 'searching' ? 'timeout' : prev));
    }, SEARCH_TIMEOUT_SEC * 1000);

    const handleOffline = () => {
      if (activeAttemptRef.current === myAttempt) setStatus('offline');
    };
    window.addEventListener('offline', handleOffline);

    return () => {
      activeAttemptRef.current += 1;
      window.clearInterval(tickId);
      window.clearTimeout(checkId);
      window.clearTimeout(timeoutId);
      window.removeEventListener('offline', handleOffline);
    };
  }, [attempt]);

  const handleRetry = () => {
    setAttempt((n) => n + 1);
  };

  const handleCancelClick = () => {
    activeAttemptRef.current += 1;
    setStatus('cancelled');
    onCancel();
  };

  return (
    <LobbyBackdrop isPortrait={isPortrait} dim="deep">
      <div className="flex flex-1 flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-y-auto pc-scroll">
        {/* Top bar with coins & arena title */}
        <div className="flex items-start justify-between gap-4">
          <div className="w-24 hidden sm:block" aria-hidden="true" />
          <div className="flex-1 text-center">
            <div className="text-[11px] font-bold tracking-[0.26em] text-[#ffd44d] uppercase">
              {isHi ? 'ऑनलाइन 1v1 कतार' : 'Online 1v1 Queue'}
            </div>
            <h2
              className="mt-1 text-xl sm:text-3xl font-bold text-white"
              style={{ fontFamily: 'Cinzel, Georgia, serif' }}
            >
              {arenaName}
            </h2>
          </div>
          <div className="hidden sm:flex items-center gap-1.5 rounded-md border border-[#e0b23c]/50 bg-[#051428] px-3 py-1.5 shrink-0">
            <Coins size={14} className="text-[#ffd447]" />
            <span className="font-mono-num text-xs font-bold text-[#ffdf75]">
              {stats.coins.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Center VS showcase: Player left, VS center, honest searching / unavailable slot right */}
        <div className="my-4 sm:my-auto flex flex-col items-center">
          <div className="flex w-full max-w-2xl flex-row items-center justify-center gap-4 sm:gap-10 md:gap-14">
            <PlayerIntroCard
              name="You"
              level={prog.level}
              avatarVariant="player"
              side="left"
              subLabel={`Rating ${stats.rating}`}
              size={isPortrait ? 'sm' : 'lg'}
            />

            {/* Animated VS emblem */}
            <div className="flex flex-col items-center shrink-0">
              <div
                className="text-3xl sm:text-5xl font-black italic text-[#ffd83b] drop-shadow-[0_4px_18px_rgba(255,196,0,0.65)] pc-vs-pop"
                style={{ fontFamily: 'Cinzel, Georgia, serif' }}
              >
                VS
              </div>
              {status === 'searching' && (
                <span className="mt-2 font-mono-num text-[11px] font-semibold text-[#c5dcf8]">
                  {elapsedSec}s
                </span>
              )}
            </div>

            {/* Right Opponent Slot — Honest scanning slot (NO fake human names/avatars) */}
            <div className="flex flex-col items-center pc-slide-right">
              <div
                className={`relative flex items-center justify-center overflow-hidden rounded-xl border-4 ${
                  isPortrait ? 'h-24 w-24' : 'h-26 w-26 sm:h-36 sm:w-36 md:h-40 md:w-40'
                }`}
                style={{
                  borderColor: status === 'searching' ? '#ffd354' : '#f07167',
                  background: 'linear-gradient(180deg, #061830 0%, #030d1c 100%)',
                  boxShadow: 'inset 0 8px 24px rgba(0,0,0,0.75), 0 10px 26px rgba(0,0,0,0.6)',
                }}
              >
                {status === 'searching' ? (
                  <div className="flex flex-col items-center justify-center gap-2 p-2 text-center">
                    <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-full border-4 border-[#275ea3] border-t-[#ffd44d] pc-spin-fast" />
                    <span className="text-[10px] sm:text-xs font-semibold text-[#cfe4ff]">
                      Connecting…
                    </span>
                  </div>
                ) : status === 'offline' ? (
                  <div className="flex flex-col items-center gap-1.5 p-2 text-center">
                    <WifiOff size={30} className="text-[#ff9c94]" />
                    <span className="text-[11px] font-bold text-[#ffd2ce]">Offline</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 p-2 text-center">
                    <AlertTriangle size={30} className="text-[#ffd166]" />
                    <span className="text-[10px] sm:text-xs font-bold text-[#ffe6a3]">
                      No Live Server
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-3 text-sm sm:text-base font-bold text-white text-center">
                {status === 'searching'
                  ? isHi
                    ? 'विपक्षी खोज रहा है...'
                    : 'Searching...'
                  : status === 'offline'
                    ? isHi
                      ? 'कनेक्शन नहीं है'
                      : 'Network Disconnected'
                    : isHi
                      ? 'लाइव सर्वर अनुपलब्ध'
                      : 'Queue Unavailable'}
              </div>
              <div className="mt-0.5 text-[11px] text-[#9ebce2]">
                {status === 'searching' ? 'Checking live server' : 'No fake players shown'}
              </div>
            </div>
          </div>

          {/* Honest Explanation & Instant Alternatives */}
          <div className="mt-6 w-full max-w-xl rounded-xl border border-[#2d62a3]/55 bg-[#061830]/94 p-4 text-center">
            {status === 'searching' ? (
              <p className="text-xs sm:text-sm text-[#d2e4fa]">
                {isHi
                  ? 'PlayCircle लाइव मल्टीप्लेयर सर्वर की जांच हो रही है...'
                  : 'Checking for an active PlayCircle live matchmaking server…'}
              </p>
            ) : status === 'offline' ? (
              <>
                <p className="text-xs sm:text-sm font-semibold text-[#ffd1cc]">
                  Your device appears to be offline. Online matchmaking requires an internet connection.
                </p>
                <p className="mt-1 text-[11px] text-[#adc9ed]">
                  You can retry when back online, or start an offline AI match right away.
                </p>
              </>
            ) : (
              <>
                <p className="text-xs sm:text-sm font-semibold text-[#ffe399] text-balance">
                  {status === 'timeout'
                    ? 'Matchmaking timed out with no live server response.'
                    : 'Online 1v1 matchmaking requires a live backend server (not connected in this build).'}
                </p>
                <p className="mt-1 text-[11px] text-[#adc9ed]">
                  No simulated human players will be matched here. Choose an instant local option below or retry later.
                </p>
              </>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              {status !== 'searching' && (
                <button
                  type="button"
                  data-testid="mm-retry-btn"
                  onClick={handleRetry}
                  className="flex items-center gap-1.5 rounded-lg border border-[#6caef5] bg-[#123d73] hover:bg-[#1a5299] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <RefreshCw size={14} />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                data-testid="mm-play-ai-btn"
                onClick={onPlayVsAI}
                className="flex items-center gap-1.5 rounded-lg border border-[#9eff70] bg-[#1d8f0c] hover:bg-[#24ab10] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Bot size={14} />
                <span>Play vs AI</span>
              </button>
              <button
                type="button"
                data-testid="mm-friends-btn"
                onClick={onOpenFriends}
                className="flex items-center gap-1.5 rounded-lg border border-[#d0a3ff] bg-[#5c1db5] hover:bg-[#7026d6] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Users size={14} />
                <span>Local 2P / Room</span>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Cancel / Back Button */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            data-testid="mm-cancel-btn"
            onClick={handleCancelClick}
            className="flex items-center gap-2 rounded-xl border-2 border-[#ff8e8e] px-4 h-11 text-xs sm:text-sm font-bold text-white cursor-pointer hover:brightness-110 active:scale-95 transition"
            style={{
              background: 'linear-gradient(180deg, #ff4040 0%, #b31212 100%)',
              boxShadow: '0 6px 16px rgba(0,0,0,0.5)',
            }}
          >
            <ArrowLeft size={18} />
            <span>Cancel</span>
          </button>
          <span className="text-[11px] text-[#9ebee8]">
            Attempt #{attempt}
          </span>
        </div>
      </div>
    </LobbyBackdrop>
  );
};
