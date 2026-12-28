import React from 'react';
import { ArrowLeft, Bot, Globe, KeyRound, Users } from 'lucide-react';
import type { Language } from '../game/types';
import { LobbyBackdrop } from './LobbyBackdrop';

interface ModeSelectionScreenProps {
  language: Language;
  isPortrait: boolean;
  onBack: () => void;
  onRandomMatchmaking: () => void;
  onCasualMatch: () => void;
  onFriendsMatch: () => void;
  onPrivateRoom: () => void;
}

export const ModeSelectionScreen: React.FC<ModeSelectionScreenProps> = ({
  language,
  isPortrait,
  onBack,
  onRandomMatchmaking,
  onCasualMatch,
  onFriendsMatch,
  onPrivateRoom,
}) => {
  const isHi = language === 'hi';

  const modes = [
    {
      id: 'random',
      title: isHi ? 'रैंडम मैचमेकिंग' : 'Random Matchmaking',
      subtitle: isHi ? 'ऑनलाइन 1v1' : 'Online 1v1 Queue',
      rules: 'Standard 8-Ball · Requires live multiplayer server',
      availability: 'Server offline in local build',
      icon: Globe,
      gradient: 'linear-gradient(180deg, #1d5799 0%, #0c2b56 100%)',
      border: '#5fa4f0',
      action: onRandomMatchmaking,
      cta: isHi ? 'कनेक्शन जांचें' : 'Check Queue',
      testId: 'mode-random-matchmaking',
    },
    {
      id: 'casual',
      title: isHi ? 'कैज़ुअल मैच (AI)' : 'Casual Match',
      subtitle: isHi ? 'ऑफ़लाइन अभ्यास' : '1v1 vs AI Opponent',
      rules: 'Standard 8-Ball · 60s Shot Clock · 5 AI Difficulties',
      availability: 'Ready now · Unranked',
      icon: Bot,
      gradient: 'linear-gradient(180deg, #2ca314 0%, #125606 100%)',
      border: '#8ef569',
      action: onCasualMatch,
      cta: isHi ? 'AI चुनें' : 'Choose AI',
      testId: 'mode-casual-ai',
    },
    {
      id: 'friends',
      title: isHi ? 'फ्रेंड्स मैच' : 'Friends Match',
      subtitle: isHi ? 'एक ही डिवाइस पर' : 'Pass & Play Local 2P',
      rules: 'Standard 8-Ball · Same Device · Shared Controls',
      availability: 'Ready now · Local',
      icon: Users,
      gradient: 'linear-gradient(180deg, #7733c9 0%, #3d1273 100%)',
      border: '#c796ff',
      action: onFriendsMatch,
      cta: isHi ? 'शुरू करें' : 'Play Local 2P',
      testId: 'mode-friends-local',
    },
    {
      id: 'private',
      title: isHi ? 'प्राइवेट रूम' : 'Private Room',
      subtitle: isHi ? 'कस्टम रूम कोड' : 'Create or Join by Code',
      rules: '6-char room code · Roster preview · Local match launch',
      availability: 'Local preview mode',
      icon: KeyRound,
      gradient: 'linear-gradient(180deg, #c97f0a 0%, #6e3d00 100%)',
      border: '#ffd670',
      action: onPrivateRoom,
      cta: isHi ? 'रूम खोलें' : 'Open Room',
      testId: 'mode-private-room',
    },
  ];

  return (
    <LobbyBackdrop isPortrait={isPortrait}>
      <div className="flex flex-1 flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-y-auto pc-scroll">
        {/* Top title bar */}
        <div className="flex items-center justify-between gap-4">
          <div className="w-12" aria-hidden="true" />
          <div className="text-center">
            <div className="text-[11px] font-bold tracking-[0.24em] text-[#ffd44d] uppercase">
              PlayCircle
            </div>
            <h2
              className="text-xl sm:text-3xl font-bold text-white"
              style={{ fontFamily: 'Cinzel, Georgia, serif' }}
            >
              {isHi ? '1 बनाम 1 मोड चुनें' : 'Play 1 on 1'}
            </h2>
          </div>
          <div className="w-12" aria-hidden="true" />
        </div>

        {/* Mode cards */}
        <div className="mx-auto my-4 sm:my-auto grid w-full max-w-4xl grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-5">
          {modes.map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={m.testId}
                onClick={m.action}
                className="flex flex-col justify-between rounded-2xl border-2 p-4 sm:p-5 text-left transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer"
                style={{
                  background: m.gradient,
                  borderColor: m.border,
                  boxShadow: '0 12px 28px rgba(0,0,0,0.45)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-lg sm:text-xl font-extrabold text-white leading-tight">
                      {m.title}
                    </div>
                    <div className="text-xs font-medium text-white/85 mt-0.5">{m.subtitle}</div>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-black/25 shrink-0">
                    <Icon size={22} className="text-white" />
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-white/15 flex items-end justify-between gap-2">
                  <div className="text-[11px] leading-snug text-white/90">
                    <div>{m.rules}</div>
                    <div className="mt-0.5 font-semibold text-[#ffe89e]">{m.availability}</div>
                  </div>
                  <span className="rounded-lg bg-black/30 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap shrink-0">
                    {m.cta}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Bottom-left red Back button */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            data-testid="mode-back-btn"
            onClick={onBack}
            className="flex h-11 w-14 items-center justify-center rounded-xl border-2 border-[#ff8e8e] text-white cursor-pointer hover:brightness-110 active:scale-95 transition"
            style={{
              background: 'linear-gradient(180deg, #ff4040 0%, #b31212 100%)',
              boxShadow: '0 6px 16px rgba(0,0,0,0.5)',
            }}
            aria-label="Back to Main Lobby"
          >
            <ArrowLeft size={22} />
          </button>
          <span className="text-[11px] text-[#b4cef0]">
            No fabricated online players · Honest local availability
          </span>
        </div>
      </div>
    </LobbyBackdrop>
  );
};
