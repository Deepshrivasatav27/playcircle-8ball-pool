import React, { useState } from 'react';
import { ArrowLeft, Bot, Play } from 'lucide-react';
import { AI_PROFILES, TABLE_SKINS } from '../game/constants';
import type { AIDifficulty, Language } from '../game/types';
import { LobbyBackdrop } from './LobbyBackdrop';

interface AIDifficultyScreenProps {
  language: Language;
  isPortrait: boolean;
  defaultDifficulty?: AIDifficulty;
  selectedTableSkinId: string;
  unlockedTableIds: string[];
  onSelectTableSkin: (tableId: string) => void;
  onBack: () => void;
  onStartAI: (difficulty: AIDifficulty) => void;
}

const DIFF_ORDER: AIDifficulty[] = ['beginner', 'easy', 'medium', 'hard', 'expert'];

export const AIDifficultyScreen: React.FC<AIDifficultyScreenProps> = ({
  language,
  isPortrait,
  defaultDifficulty = 'medium',
  selectedTableSkinId,
  unlockedTableIds,
  onSelectTableSkin,
  onBack,
  onStartAI,
}) => {
  const isHi = language === 'hi';
  const [selected, setSelected] = useState<AIDifficulty>(defaultDifficulty);
  const profile = AI_PROFILES[selected];

  return (
    <LobbyBackdrop isPortrait={isPortrait}>
      <div className="flex flex-1 flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-y-auto pc-scroll">
        {/* Header */}
        <div className="text-center">
          <div className="text-[11px] font-bold tracking-[0.24em] text-[#ffd44d] uppercase">
            {isHi ? 'ऑफ़लाइन अभ्यास' : 'Offline Practice · Unranked'}
          </div>
          <h2
            className="mt-1 text-xl sm:text-3xl font-bold text-white"
            style={{ fontFamily: 'Cinzel, Georgia, serif' }}
          >
            {isHi ? 'AI कठिनाई चुनें' : 'Choose AI Difficulty'}
          </h2>
        </div>

        {/* Difficulty Cards */}
        <div className="mx-auto my-4 sm:my-auto w-full max-w-5xl space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
            {DIFF_ORDER.map((d) => {
              const p = AI_PROFILES[d];
              const active = selected === d;
              return (
                <button
                  key={d}
                  type="button"
                  data-testid={`ai-diff-${d}`}
                  onClick={() => setSelected(d)}
                  className={`flex flex-col justify-between rounded-xl border-2 p-3.5 text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-[#123d73] border-[#ffd44d] -translate-y-0.5 shadow-[0_10px_24px_rgba(255,212,77,0.28)]'
                      : 'bg-[#071f3d]/92 border-[#2a5c99]/55 hover:border-[#6aa8f2] hover:bg-[#0c2b54]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm sm:text-base font-extrabold text-white">
                        {isHi ? p.nameHi : p.name}
                      </span>
                      <Bot size={16} className={active ? 'text-[#ffd44d]' : 'text-[#7ab3f0]'} />
                    </div>
                    <div className="mt-1 font-mono-num text-xs font-bold text-[#ffd44d]">
                      Rating {p.rating}
                    </div>
                    <p className="mt-2 text-[11px] leading-snug text-[#c8dcf5]">
                      {isHi ? p.descHi : p.desc}
                    </p>
                  </div>
                  <div className="mt-3 pt-2 border-t border-white/10 text-[10px] text-[#9fc2ed] font-mono-num">
                    {p.useSpin ? 'Spin · ' : ''}
                    {p.considerBanks ? 'Banks · ' : ''}
                    {(p.thinkMs / 1000).toFixed(1)}s pace
                  </div>
                </button>
              );
            })}
          </div>

          {/* Arena / Table Skin Selector */}
          <div className="rounded-xl border border-[#2d62a3]/45 bg-[#061830]/88 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <span className="text-xs font-bold text-[#e6effc]">
                {isHi ? 'टेबल एरिना चुनें' : 'Select Table Arena'}
              </span>
              <span className="text-[11px] text-[#9ec0ea]">
                60s Shot Clock · Standard 8-Ball
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TABLE_SKINS.map((tbl) => {
                const unlocked = unlockedTableIds.includes(tbl.id);
                const active = selectedTableSkinId === tbl.id;
                return (
                  <button
                    key={tbl.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onSelectTableSkin(tbl.id)}
                    className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      active
                        ? 'border-[#ffd44d] bg-[#123969]'
                        : 'border-white/15 bg-[#0a2342] hover:border-white/35'
                    }`}
                  >
                    <div
                      className="h-6 w-9 rounded border-2 shrink-0"
                      style={{ background: tbl.feltColor, borderColor: tbl.railColor }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-white">
                        {isHi ? tbl.nameHi : tbl.name}
                      </div>
                      <div className="text-[10px] text-[#9cbce6]">
                        {unlocked ? (active ? 'Selected' : 'Unlocked') : `${tbl.cost} coins`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom action bar */}
        <div className="flex items-center justify-between gap-3 pt-2">
          <button
            type="button"
            data-testid="ai-back-btn"
            onClick={onBack}
            className="flex h-11 w-14 items-center justify-center rounded-xl border-2 border-[#ff8e8e] text-white cursor-pointer hover:brightness-110 active:scale-95 transition shrink-0"
            style={{
              background: 'linear-gradient(180deg, #ff4040 0%, #b31212 100%)',
              boxShadow: '0 6px 16px rgba(0,0,0,0.5)',
            }}
            aria-label="Back"
          >
            <ArrowLeft size={22} />
          </button>

          <button
            type="button"
            data-testid="ai-start-match-btn"
            onClick={() => onStartAI(selected)}
            className="flex items-center gap-2 rounded-xl border-2 border-[#9eff70] px-6 sm:px-8 py-3 text-sm sm:text-base font-extrabold text-white cursor-pointer hover:brightness-105 active:scale-[0.98] transition whitespace-nowrap"
            style={{
              background: 'linear-gradient(180deg, #43d118 0%, #1d8f0c 60%, #105c05 100%)',
              boxShadow: '0 8px 24px rgba(24,148,12,0.48)',
            }}
          >
            <Play size={18} className="fill-white" />
            <span>
              {isHi
                ? `${profile.nameHi} के खिलाफ खेलें`
                : `Start vs ${profile.name} AI`}
            </span>
          </button>
        </div>
      </div>
    </LobbyBackdrop>
  );
};
