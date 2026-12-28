import React, { useState } from 'react';
import {
  Bell,
  Bot,
  Coins,
  Gift,
  History,
  KeyRound,
  Settings,
  Shield,
  ShoppingBag,
  Star,
  Target,
  Trophy,
  Users,
  Wrench,
} from 'lucide-react';
import playerAvatarSrc from '../assets/images/avatar_player_1798479812045.jpg';
import { computePlayerProgression } from '../game/navigation';
import type { LobbyDrawerTab } from '../game/navigation';
import type { AdminConfigState, Language, PlayerStatsStore } from '../game/types';
import { LobbyBackdrop } from './LobbyBackdrop';

interface MainLobbyScreenProps {
  language: Language;
  stats: PlayerStatsStore;
  admin: AdminConfigState;
  isPortrait: boolean;
  playerName?: string;
  onPlay1v1: () => void;
  onPlayWithFriends: () => void;
  onPlayVsAI: () => void;
  onPrivateRoom: () => void;
  onPracticeMode: () => void;
  onOpenDrawer: (tab: LobbyDrawerTab) => void;
}

export const MainLobbyScreen: React.FC<MainLobbyScreenProps> = ({
  language,
  stats,
  admin,
  isPortrait,
  playerName = 'You',
  onPlay1v1,
  onPlayWithFriends,
  onPlayVsAI,
  onPrivateRoom,
  onPracticeMode,
  onOpenDrawer,
}) => {
  const isHi = language === 'hi';
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const prog = computePlayerProgression(stats);
  const matchesDisabled = !admin.poolEnabled || admin.maintenanceMode;

  const dailyRewardAvailable = true;
  const completedMissions = Math.min(3, (prog.totalMatches >= 1 ? 1 : 0) + (prog.totalWins >= 1 ? 1 : 0));

  return (
    <LobbyBackdrop isPortrait={isPortrait}>
      {/* Top glossy dark-blue navigation bar */}
      <header
        className="relative z-20 flex items-center justify-between gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2 border-b border-[#2a62a8]/45 shrink-0"
        style={{
          background: 'linear-gradient(180deg, #0c2f5e 0%, #071d3c 100%)',
          boxShadow: '0 4px 16px rgba(0,0,0,0.45)',
        }}
      >
        {/* Left zone: Clubs + Player Avatar + Level/XP */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenDrawer('clubs')}
            className="hidden sm:flex flex-col items-center justify-center px-2 py-1 rounded hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label="Clubs"
          >
            <Shield size={18} className="text-[#ffd24c]" />
            <span className="text-[10px] font-semibold text-[#e6eefb] leading-tight whitespace-nowrap">
              {isHi ? 'क्लब' : 'Clubs'}
            </span>
          </button>

          {/* Avatar + Level + Name + XP */}
          <button
            type="button"
            onClick={() => onOpenDrawer('stats')}
            className="flex items-center gap-2 rounded-md pr-2 hover:bg-white/8 transition-colors cursor-pointer min-w-0"
            aria-label="Player profile and stats"
          >
            <div className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-md overflow-hidden border-2 border-[#e8bc4a] bg-[#0b2342] shrink-0">
              {!avatarFailed ? (
                <img
                  src={playerAvatarSrc}
                  alt="Player avatar"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xs font-bold text-[#ffe08a]">
                  Y
                </div>
              )}
            </div>
            <div className="flex flex-col items-start min-w-0">
              <div className="flex items-center gap-1 max-w-[110px] sm:max-w-[150px]">
                <span className="inline-flex items-center gap-0.5 text-[10px] font-mono-num font-bold text-[#ffd761] shrink-0">
                  <Star size={11} className="fill-[#ffd761] text-[#ffd761]" />
                  {prog.level}
                </span>
                <span className="truncate text-xs sm:text-sm font-bold text-white leading-tight">
                  {playerName}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 w-20 sm:w-28">
                <div className="h-1.5 flex-1 rounded-full bg-[#041022] overflow-hidden border border-white/15">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(6, prog.progressPct)}%`,
                      background: 'linear-gradient(90deg, #ffb703 0%, #ffe169 100%)',
                    }}
                  />
                </div>
                <span className="hidden sm:inline text-[9px] font-mono-num text-[#b8d1f2] shrink-0">
                  {prog.currentXp}/{prog.nextLevelXp}
                </span>
              </div>
            </div>
          </button>
        </div>

        {/* Center zone: Cues, Free Rewards, Leaderboards, Shop */}
        <nav
          aria-label="Lobby navigation"
          className="hidden md:flex items-center gap-1.5 lg:gap-2"
        >
          {[
            { id: 'arsenal' as const, label: isHi ? 'क्यू कलेक्शन' : 'Cues', icon: Trophy },
            { id: 'rewards' as const, label: isHi ? 'इनाम' : 'Rewards', icon: Gift },
            { id: 'leaderboards' as const, label: isHi ? 'लीडरबोर्ड' : 'Ranks', icon: Star },
            { id: 'shop' as const, label: isHi ? 'शॉप' : 'Shop', icon: ShoppingBag },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onOpenDrawer(id)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold text-[#e6eefc] hover:bg-white/10 hover:text-[#ffe082] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Icon size={15} className="text-[#ffd24c]" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* Right zone: Coins, Notifications, Settings */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenDrawer('shop')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#e0b23c]/50 bg-[#051428] hover:bg-[#09203f] transition-colors cursor-pointer shrink-0"
            aria-label="Coin balance"
          >
            <Coins size={14} className="text-[#ffd447]" />
            <span className="font-mono-num text-xs sm:text-sm font-bold text-[#ffdf75] whitespace-nowrap">
              {stats.coins.toLocaleString()}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            className="relative flex h-9 w-9 items-center justify-center rounded-md bg-[#0b274d] hover:bg-[#12386b] border border-white/15 text-[#e6eefb] cursor-pointer shrink-0"
            aria-label="Notifications"
          >
            <Bell size={16} />
          </button>

          <button
            type="button"
            data-testid="lobby-settings-btn"
            onClick={() => onOpenDrawer('settings')}
            className="flex h-9 w-9 items-center justify-center rounded-md bg-[#0b274d] hover:bg-[#12386b] border border-white/15 text-[#e6eefb] cursor-pointer shrink-0"
            aria-label="Settings"
          >
            <Settings size={16} />
          </button>
        </div>

        {/* Lightweight real notifications popover */}
        {notifOpen && (
          <div
            role="dialog"
            aria-label="Notifications"
            className="absolute right-3 top-full mt-2 w-64 sm:w-72 rounded-lg border border-[#3a74ba]/50 bg-[#091e3a] p-3.5 shadow-[0_18px_40px_rgba(0,0,0,0.7)] z-30 pc-fade-in"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-white">Notifications</span>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="text-[11px] text-[#94b8e6] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="space-y-2 text-[11px] text-[#cfe0f6]">
              <div className="pb-2 border-b border-white/10">
                <div className="font-semibold text-[#ffe082]">Live Online Matchmaking</div>
                <div className="text-[#a6c2e6] mt-0.5">
                  No multiplayer server is connected in this local build. Play vs AI or Local 2-Player anytime.
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#90f0b5]">60s Shot Clock Ready</div>
                <div className="text-[#a6c2e6] mt-0.5">
                  Standard 8-Ball rules with vertical power and aim controls are enabled.
                </div>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main centered PlayCircle branding + mode tiles */}
      <main className="flex-1 flex flex-col items-center justify-between px-3 sm:px-6 lg:px-10 py-3 sm:py-5 overflow-y-auto pc-scroll">
        {/* Maintenance banner if disabled by Super Admin */}
        {matchesDisabled && (
          <div className="w-full max-w-2xl mb-2 rounded-md border border-[#f06e6e]/50 bg-[#5c1616]/90 px-4 py-2 text-center text-xs font-medium text-[#ffd6d6]">
            {isHi
              ? 'सुपर एडमिन रखरखाव के कारण मैच अस्थायी रूप से रोके गए हैं।'
              : 'Matches are currently paused by Super Admin maintenance configuration.'}
          </div>
        )}

        {/* Original PlayCircle 8-Ball Pool Hero Emblem */}
        <div className="flex flex-col items-center text-center mt-1 sm:mt-3 mb-2 sm:mb-4 pc-fade-in">
          <div className="flex items-center justify-center gap-3 sm:gap-4">
            <svg
              viewBox="0 0 72 72"
              className="h-12 w-12 sm:h-16 sm:w-16 shrink-0 drop-shadow-[0_6px_16px_rgba(0,0,0,0.65)]"
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="pcLobbyBall" cx="35%" cy="28%" r="70%">
                  <stop offset="0%" stopColor="#464b54" />
                  <stop offset="45%" stopColor="#14181f" />
                  <stop offset="100%" stopColor="#05070a" />
                </radialGradient>
              </defs>
              <circle cx="36" cy="36" r="33" fill="url(#pcLobbyBall)" stroke="#ffd34e" strokeWidth="2.8" />
              <circle cx="36" cy="36" r="15.5" fill="#f7f4ec" />
              <text
                x="36"
                y="43"
                textAnchor="middle"
                fontSize="22"
                fontWeight="700"
                fill="#11151b"
                fontFamily="Cinzel, Georgia, serif"
              >
                8
              </text>
              <ellipse cx="26" cy="18" rx="9" ry="4.2" fill="#ffffff" opacity="0.28" transform="rotate(-24 26 18)" />
            </svg>
            <div className="text-left">
              <div className="text-[11px] sm:text-xs font-bold tracking-[0.28em] text-[#ffd44d] uppercase leading-none mb-1">
                PlayCircle
              </div>
              <h1
                className="text-2xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-none drop-shadow-[0_4px_14px_rgba(0,0,0,0.7)]"
                style={{ fontFamily: 'Cinzel, Georgia, serif' }}
              >
                8-Ball Pool
              </h1>
            </div>
          </div>
          <p className="mt-2 text-xs sm:text-sm text-[#c8dcf7] max-w-md">
            {isHi
              ? 'अपना मोड चुनें और तुरंत मुकाबला शुरू करें'
              : 'Choose a mode to start your next rack.'}
          </p>
        </div>

        {/* Mode selection tile grid / horizontal showcase */}
        <div
          className={`w-full max-w-6xl ${
            isPortrait
              ? 'grid grid-cols-2 gap-3 my-2'
              : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 my-auto py-2'
          }`}
        >
          {/* Primary prominent green Play 1 on 1 tile */}
          <button
            type="button"
            data-testid="lobby-play-1v1"
            onClick={onPlay1v1}
            disabled={matchesDisabled}
            className={`group relative flex flex-col items-center justify-center rounded-2xl p-4 sm:p-5 text-center border-2 transition-transform duration-150 hover:-translate-y-1 active:scale-[0.98] disabled:opacity-50 cursor-pointer ${
              isPortrait ? 'col-span-2 min-h-[116px]' : 'min-h-[146px] sm:min-h-[172px]'
            }`}
            style={{
              background: 'linear-gradient(180deg, #43d118 0%, #1d8f0c 58%, #105c05 100%)',
              borderColor: '#9bff6e',
              boxShadow: '0 10px 28px rgba(24,148,12,0.45), inset 0 2px 0 rgba(255,255,255,0.4)',
            }}
          >
            <div className="text-xl sm:text-2xl font-extrabold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)] leading-tight whitespace-nowrap">
              {isHi ? 'खेलें' : 'Play'}
            </div>
            <div className="text-base sm:text-xl font-bold text-[#e9ffdf] leading-tight whitespace-nowrap">
              {isHi ? '1 बनाम 1' : '1 on 1'}
            </div>
            <div className="mt-2 text-[11px] font-medium text-[#e4ffd8]/95">
              {isHi ? 'मोड चुनें' : 'Modes & Match'}
            </div>
          </button>

          {/* Play vs AI */}
          <button
            type="button"
            data-testid="lobby-play-ai"
            onClick={onPlayVsAI}
            disabled={matchesDisabled}
            className="group relative flex flex-col items-center justify-center rounded-2xl p-4 sm:p-5 text-center border-2 min-h-[126px] sm:min-h-[172px] transition-transform duration-150 hover:-translate-y-1 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            style={{
              background: 'linear-gradient(180deg, #ffbf26 0%, #cf7b08 62%, #8b4700 100%)',
              borderColor: '#ffe794',
              boxShadow: '0 10px 26px rgba(176,98,0,0.4), inset 0 2px 0 rgba(255,255,255,0.38)',
            }}
          >
            <Bot size={28} className="text-white mb-2 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]" />
            <div className="text-base sm:text-lg font-extrabold text-white leading-tight whitespace-nowrap">
              {isHi ? 'बनाम AI' : 'Play vs AI'}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-[#fff5d6]">
              {isHi ? '5 स्तर उपलब्ध' : '5 AI Levels'}
            </div>
          </button>

          {/* Play with Friends */}
          <button
            type="button"
            data-testid="lobby-play-friends"
            onClick={onPlayWithFriends}
            disabled={matchesDisabled}
            className="group relative flex flex-col items-center justify-center rounded-2xl p-4 sm:p-5 text-center border-2 min-h-[126px] sm:min-h-[172px] transition-transform duration-150 hover:-translate-y-1 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            style={{
              background: 'linear-gradient(180deg, #9848f2 0%, #5c1db5 62%, #390e78 100%)',
              borderColor: '#d3a6ff',
              boxShadow: '0 10px 26px rgba(84,26,166,0.42), inset 0 2px 0 rgba(255,255,255,0.32)',
            }}
          >
            <Users size={28} className="text-white mb-2 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]" />
            <div className="text-base sm:text-lg font-extrabold text-white leading-tight">
              {isHi ? 'दोस्तों के साथ' : 'Friends'}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-[#f0e0ff]">
              {isHi ? 'लोकल 2-प्लेयर' : 'Roster & Local 2P'}
            </div>
          </button>

          {/* Private Room */}
          <button
            type="button"
            data-testid="lobby-private-room"
            onClick={onPrivateRoom}
            disabled={matchesDisabled}
            className="group relative flex flex-col items-center justify-center rounded-2xl p-4 sm:p-5 text-center border-2 min-h-[126px] sm:min-h-[172px] transition-transform duration-150 hover:-translate-y-1 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            style={{
              background: 'linear-gradient(180deg, #2b83e8 0%, #12499e 62%, #0a2a61 100%)',
              borderColor: '#8ec7ff',
              boxShadow: '0 10px 26px rgba(14,72,162,0.42), inset 0 2px 0 rgba(255,255,255,0.32)',
            }}
          >
            <KeyRound size={28} className="text-white mb-2 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]" />
            <div className="text-base sm:text-lg font-extrabold text-white leading-tight">
              {isHi ? 'प्राइवेट रूम' : 'Private Room'}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-[#d8ecff]">
              {isHi ? 'रूम कोड मैच' : 'Create / Join Code'}
            </div>
          </button>

          {/* Practice Mode */}
          <button
            type="button"
            data-testid="lobby-practice-mode"
            onClick={onPracticeMode}
            disabled={matchesDisabled}
            className="group relative flex flex-col items-center justify-center rounded-2xl p-4 sm:p-5 text-center border-2 min-h-[126px] sm:min-h-[172px] transition-transform duration-150 hover:-translate-y-1 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            style={{
              background: 'linear-gradient(180deg, #169aa8 0%, #0d5e6d 62%, #073842 100%)',
              borderColor: '#7be3ed',
              boxShadow: '0 10px 26px rgba(8,88,104,0.4), inset 0 2px 0 rgba(255,255,255,0.3)',
            }}
          >
            <Target size={26} className="text-white mb-2 shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]" />
            <div className="text-base sm:text-lg font-extrabold text-white leading-tight">
              {isHi ? 'प्रैक्टिस मोड' : 'Practice'}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-[#d5f7fb]">
              {isHi ? 'बिना दबाव के अभ्यास' : 'Unranked Warmup'}
            </div>
          </button>
        </div>

        {/* Bottom quick-access utility dock */}
        <div className="w-full max-w-6xl flex flex-wrap items-center justify-between gap-2.5 pt-2">
          {/* Quick action icon buttons matching lobby reference rhythm */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenDrawer('rewards')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#ffe28a]/70 text-xs font-bold text-[#091c34] cursor-pointer hover:brightness-105 transition"
              style={{
                background: 'linear-gradient(180deg, #ffe270 0%, #f0aa12 100%)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
              }}
            >
              <Gift size={15} />
              <span className="whitespace-nowrap">
                {dailyRewardAvailable ? (isHi ? 'दैनिक इनाम' : 'Daily Rewards') : 'Rewards'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer('friends')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/25 bg-[#0a2548]/95 hover:bg-[#113666] text-xs font-semibold text-white cursor-pointer transition"
            >
              <Users size={15} className="text-[#8ac8ff]" />
              <span className="hidden sm:inline whitespace-nowrap">
                {isHi ? 'मित्र' : 'Friends'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer('arsenal')}
              className="flex md:hidden items-center gap-1.5 px-3 py-2 rounded-xl border border-white/25 bg-[#0a2548]/95 hover:bg-[#113666] text-xs font-semibold text-white cursor-pointer transition"
            >
              <Trophy size={15} className="text-[#ffd24c]" />
              <span className="whitespace-nowrap">{isHi ? 'क्यू' : 'Cues'}</span>
            </button>
          </div>

          {/* Real compact progress summary strip (no fake timers/telemetry) */}
          <div className="flex items-center gap-3 sm:gap-4 rounded-xl border border-[#2f6eb5]/45 bg-[#061830]/90 px-3.5 py-2 text-[11px] sm:text-xs text-[#d6e5f9]">
            <button
              type="button"
              onClick={() => onOpenDrawer('rewards')}
              className="flex items-center gap-1.5 hover:text-[#ffe082] cursor-pointer whitespace-nowrap"
            >
              <span>Missions</span>
              <span className="font-mono-num font-bold text-[#ffe082]">{completedMissions}/3</span>
            </button>
            <span aria-hidden="true" className="text-white/20">|</span>
            <button
              type="button"
              onClick={() => onOpenDrawer('stats')}
              className="flex items-center gap-1.5 hover:text-[#ffe082] cursor-pointer whitespace-nowrap"
            >
              <History size={13} className="text-[#8bc4ff]" />
              <span>Matches</span>
              <span className="font-mono-num font-bold text-white">{prog.totalMatches}</span>
            </button>
            <span aria-hidden="true" className="text-white/20 hidden sm:inline">|</span>
            <button
              type="button"
              onClick={() => onOpenDrawer('stats')}
              className="hidden sm:flex items-center gap-1.5 hover:text-[#ffe082] cursor-pointer whitespace-nowrap"
            >
              <span>Win Rate</span>
              <span className="font-mono-num font-bold text-[#7df0a8]">{prog.winRatePct}%</span>
            </button>
            <span aria-hidden="true" className="text-white/20">|</span>
            <button
              type="button"
              onClick={() => onOpenDrawer('admin')}
              className="flex items-center gap-1 hover:text-[#ffe082] cursor-pointer whitespace-nowrap"
              aria-label="Super Admin preview"
            >
              <Wrench size={13} className="text-[#c5d7ef]" />
              <span className="hidden sm:inline">Admin</span>
            </button>
          </div>
        </div>
      </main>
    </LobbyBackdrop>
  );
};
