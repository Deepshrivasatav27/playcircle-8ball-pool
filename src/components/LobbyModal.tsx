import React, { useState } from 'react';
import { X, Copy, Check } from 'lucide-react';
import {
  AI_PROFILES,
  CUE_SKINS,
  ENVIRONMENT_PRESETS,
  TABLE_SKINS,
} from '../game/constants';
import { READINESS_MATRIX, SUPABASE_MIGRATION_BLUEPRINT } from '../game/dbSchemaReference';
import {
  MOCK_FRIENDS,
  createSimulatedPrivateRoom,
} from '../game/services';
import type {
  AIDifficulty,
  AdminConfigState,
  EnvironmentPresetId,
  GameMode,
  GameSettings,
  GraphicsQuality,
  PlayerStatsStore,
  PrivateRoomState,
} from '../game/types';

type LobbyTab = 'play' | 'arsenal' | 'stats' | 'settings' | 'admin';

interface LobbyModalProps {
  initialTab?: LobbyTab;
  settings: GameSettings;
  stats: PlayerStatsStore;
  admin: AdminConfigState;
  onClose: () => void;
  onStartMatch: (options: {
    mode: GameMode;
    aiDifficulty?: AIDifficulty;
    opponentName?: string;
    isSimulatedOnline?: boolean;
    roomCode?: string;
  }) => void;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onUnlockOrEquipCue: (cueId: string) => void;
  onUnlockOrEquipTable: (tableId: string) => void;
  onUpdateAdmin: (action: string, patch: Partial<AdminConfigState>) => void;
}

const DIFF_ORDER: AIDifficulty[] = ['beginner', 'easy', 'medium', 'hard', 'expert'];

export const LobbyModal: React.FC<LobbyModalProps> = ({
  initialTab = 'play',
  settings,
  stats,
  admin,
  onClose,
  onStartMatch,
  onUpdateSettings,
  onUnlockOrEquipCue,
  onUnlockOrEquipTable,
  onUpdateAdmin,
}) => {
  const [tab, setTab] = useState<LobbyTab>(initialTab);
  const [selectedDiff, setSelectedDiff] = useState<AIDifficulty>('medium');
  const [queueSearching, setQueueSearching] = useState(false);
  const [room, setRoom] = useState<PrivateRoomState | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [roomError, setRoomError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [showSql, setShowSql] = useState(false);

  const isHi = settings.language === 'hi';

  const handleSimulatedQuickMatch = () => {
    if (!admin.poolEnabled || admin.maintenanceMode) return;
    setQueueSearching(true);
    window.setTimeout(() => {
      setQueueSearching(false);
      onStartMatch({
        mode: 'quick_match',
        opponentName: 'Kabir S. (Simulated)',
        isSimulatedOnline: true,
      });
    }, 1100);
  };

  const handleCreateRoom = () => {
    setRoomError('');
    setRoom(createSimulatedPrivateRoom('You'));
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (cleaned.length < 4) {
      setRoomError(isHi ? 'कृपया वैध रूम कोड दर्ज करें' : 'Enter a valid 4-6 character room code.');
      return;
    }
    setRoomError('');
    setRoom({
      roomCode: cleaned,
      hostName: 'Aarav Sharma (Sim)',
      guestName: 'You',
      hostReady: true,
      guestReady: true,
      expiresAt: Date.now() + 15 * 60 * 1000,
      invitedFriendIds: [],
    });
  };

  const handleCopyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.roomCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const tabs: Array<{ id: LobbyTab; label: string }> = [
    { id: 'play', label: isHi ? 'खेलें' : 'Play' },
    { id: 'arsenal', label: isHi ? 'क्यू व टेबल' : 'Arsenal' },
    { id: 'stats', label: isHi ? 'आंकड़े' : 'Stats' },
    { id: 'settings', label: isHi ? 'सेटिंग्स' : 'Settings' },
    { id: 'admin', label: isHi ? 'एडमिन' : 'Admin' },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-6"
      style={{ background: 'rgba(6, 8, 10, 0.80)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="PlayCircle 8-Ball Pool Lobby"
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-lg border overflow-hidden pc-fade-in"
        style={{
          background: '#111518',
          borderColor: 'rgba(212, 175, 106, 0.32)',
          boxShadow: '0 28px 72px rgba(0,0,0,0.75)',
        }}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-white/10">
          <div className="flex items-baseline gap-3 min-w-0">
            <h2 className="font-display text-lg sm:text-xl text-[#f3efe6] whitespace-nowrap">
              PlayCircle 8-Ball Pool
            </h2>
            <span className="text-xs text-[#9fa5a2] hidden sm:inline font-mono-num">
              {stats.coins} {isHi ? 'कॉइन' : 'coins'} · {stats.rating} {isHi ? 'रेटिंग' : 'rating'}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close lobby"
            className="flex items-center justify-center w-9 h-9 rounded-md text-[#b6bcb9] hover:text-[#f3efe6] hover:bg-white/5 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Clean Segmented Tabs */}
        <div className="flex items-center gap-1 px-5 sm:px-6 py-2.5 border-b border-white/10 overflow-x-auto">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 rounded text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-[#d4af6a] text-[#0f1311]'
                  : 'text-[#b5bbb8] hover:text-[#f3efe6] hover:bg-white/5'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 pc-scroll">
          {tab === 'play' && (
            <div className="space-y-8">
              {(!admin.poolEnabled || admin.maintenanceMode) && (
                <div className="p-3.5 rounded border border-[#d9534f]/40 bg-[#d9534f]/10 text-xs text-[#f2b3ae]">
                  {isHi
                    ? 'एडमिन कंट्रोल द्वारा मैच अस्थायी रूप से रोके गए हैं।'
                    : 'Matches are currently paused by Super Admin maintenance configuration.'}
                </div>
              )}

              {/* Section 1: Single Player vs AI (5 Difficulties) */}
              <section>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold text-[#f3efe6]">
                    {isHi ? 'सिंगल प्लेयर (AI प्रैक्टिस)' : 'Single Player — AI Practice'}
                  </h3>
                  <span className="text-xs text-[#9fa5a2]">
                    {isHi ? 'ऑफ़लाइन उपलब्ध' : 'Offline ready · Excluded from human rankings'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 mb-4">
                  {DIFF_ORDER.map((d) => {
                    const p = AI_PROFILES[d];
                    const active = selectedDiff === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSelectedDiff(d)}
                        className={`text-left p-3 rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1c2420] border-[#d4af6a] text-[#f3efe6]'
                            : 'bg-[#151a1d] border-white/10 text-[#b8beb9] hover:border-white/25'
                        }`}
                      >
                        <div className="text-sm font-semibold">{isHi ? p.nameHi : p.name}</div>
                        <div className="text-[11px] font-mono-num text-[#d4af6a] mt-0.5">
                          {p.rating}
                        </div>
                        <p className="text-[11px] text-[#949a97] mt-1 leading-snug line-clamp-2">
                          {isHi ? p.descHi : p.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={!admin.poolEnabled || admin.maintenanceMode}
                    onClick={() => onStartMatch({ mode: 'ai', aiDifficulty: selectedDiff })}
                    className="px-6 py-2.5 rounded-md text-sm font-semibold text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] disabled:opacity-40 cursor-pointer"
                  >
                    {isHi
                      ? `${AI_PROFILES[selectedDiff].nameHi} के खिलाफ खेलें`
                      : `Play vs ${AI_PROFILES[selectedDiff].name}`}
                  </button>

                  <button
                    type="button"
                    disabled={!admin.poolEnabled || admin.maintenanceMode}
                    onClick={() => onStartMatch({ mode: 'local', opponentName: 'Player 2' })}
                    className="px-5 py-2.5 rounded-md text-sm font-medium text-[#f3efe6] bg-[#1a2024] hover:bg-[#232b30] border border-white/15 disabled:opacity-40 cursor-pointer"
                  >
                    {isHi ? 'लोकल 2-प्लेयर' : 'Local 2-Player'}
                  </button>
                </div>
              </section>

              {/* Section 2: Quick Match & Friends Private Room (Explicitly Marked SIMULATED) */}
              <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-white/10">
                <div>
                  <div className="flex items-baseline justify-between mb-2">
                    <h3 className="text-base font-semibold text-[#f3efe6]">
                      {isHi ? 'रैंडम मैचमेकिंग' : 'Quick Match'}
                    </h3>
                    <span className="text-[11px] font-mono-num text-[#d4af6a]">SIMULATED</span>
                  </div>
                  <p className="text-xs text-[#9fa5a2] mb-4 leading-relaxed">
                    {isHi
                      ? 'लोकल सिमुलेशन मोड। लाइव ऑनलाइन 1v1 के लिए PlayCircle वेबसॉकेट सर्वर आवश्यक है।'
                      : 'Local matchmaking preview with sequence validation and anti-cheat command checks. Live backend required for real opponents.'}
                  </p>
                  <button
                    type="button"
                    disabled={queueSearching || !admin.poolEnabled || admin.maintenanceMode}
                    onClick={handleSimulatedQuickMatch}
                    className="px-5 py-2.5 rounded-md text-sm font-medium text-[#f3efe6] bg-[#1b4e38] hover:bg-[#236348] border border-[#2d7a59] disabled:opacity-50 cursor-pointer"
                  >
                    {queueSearching
                      ? isHi ? 'खिलाड़ी खोज रहा है...' : 'Finding Opponent...'
                      : isHi ? 'क्विक मैच शुरू करें' : 'Enter Queue (Demo)'}
                  </button>
                </div>

                <div>
                  <div className="flex items-baseline justify-between mb-2">
                    <h3 className="text-base font-semibold text-[#f3efe6]">
                      {isHi ? 'फ्रेंड्स प्राइवेट रूम' : 'Friends Private Room'}
                    </h3>
                    <span className="text-[11px] font-mono-num text-[#d4af6a]">SIMULATED</span>
                  </div>

                  {!room ? (
                    <div className="space-y-3">
                      <button
                        type="button"
                        onClick={handleCreateRoom}
                        className="px-4 py-2 rounded-md text-xs font-semibold text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] cursor-pointer"
                      >
                        {isHi ? 'नया रूम बनाएं' : 'Create Private Room'}
                      </button>

                      <form onSubmit={handleJoinRoom} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                          placeholder={isHi ? 'रूम कोड' : 'Room code'}
                          aria-label="Join private room code"
                          maxLength={6}
                          className="w-36 px-3 py-2 rounded-md text-xs font-mono-num bg-[#171c20] border border-white/15 text-[#f3efe6] placeholder:text-[#707673] focus:outline-none focus:border-[#d4af6a]"
                        />
                        <button
                          type="submit"
                          className="px-3.5 py-2 rounded-md text-xs font-medium bg-[#1a2024] border border-white/15 text-[#f3efe6] hover:border-[#d4af6a] cursor-pointer"
                        >
                          {isHi ? 'जॉइन' : 'Join'}
                        </button>
                      </form>
                      {roomError && <p className="text-xs text-[#f0a69e]">{roomError}</p>}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-md border border-[#d4af6a]/35 bg-[#151b1e] space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-[11px] text-[#9fa5a2]">
                            {isHi ? 'रूम कोड' : 'Room Code'}
                          </div>
                          <div className="font-mono-num text-lg font-semibold text-[#ecd095] tracking-widest">
                            {room.roomCode}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-[#1e2529] text-[#f3efe6] hover:text-[#ecd095] cursor-pointer"
                        >
                          {copiedCode ? <Check size={13} /> : <Copy size={13} />}
                          {copiedCode ? 'Copied' : 'Copy'}
                        </button>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-white/10">
                        <div className="text-[11px] text-[#9fa5a2]">
                          {isHi ? 'मित्र को आमंत्रित करें' : 'Invite Friends (PlayCircle Roster Preview)'}
                        </div>
                        {MOCK_FRIENDS.map((f) => {
                          const invited = room.invitedFriendIds.includes(f.id);
                          return (
                            <div key={f.id} className="flex items-center justify-between text-xs py-0.5">
                              <span className="text-[#e1ddd4]">
                                {f.name} <span className="text-[#787f7c] font-mono-num">· {f.playerId}</span>
                              </span>
                              <button
                                type="button"
                                disabled={invited}
                                onClick={() =>
                                  setRoom({
                                    ...room,
                                    invitedFriendIds: [...room.invitedFriendIds, f.id],
                                    guestName: f.name,
                                    guestReady: true,
                                  })
                                }
                                className="text-[#d4af6a] hover:underline disabled:text-[#7a827d] cursor-pointer"
                              >
                                {invited ? 'Joined (Sim)' : 'Invite'}
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            onStartMatch({
                              mode: 'private_room',
                              opponentName: room.guestName ?? 'Friend (Sim)',
                              isSimulatedOnline: true,
                              roomCode: room.roomCode,
                            })
                          }
                          className="flex-1 py-2 rounded text-xs font-semibold text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] cursor-pointer"
                        >
                          {isHi ? 'रूम मैच शुरू करें' : 'Start Room Match'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRoom(null)}
                          className="px-3 py-2 rounded text-xs text-[#a5aba8] hover:text-[#f3efe6] cursor-pointer"
                        >
                          Leave
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {tab === 'arsenal' && (
            <div className="space-y-8">
              <section>
                <h3 className="text-base font-semibold text-[#f3efe6] mb-3">
                  {isHi ? 'क्यू कलेक्शन' : 'Cue Collection'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {CUE_SKINS.map((cue) => {
                    const unlocked = stats.unlockedCueIds.includes(cue.id);
                    const equipped = settings.cueSkinId === cue.id;
                    return (
                      <div
                        key={cue.id}
                        className={`p-3.5 rounded-md border ${
                          equipped ? 'border-[#d4af6a] bg-[#1b221e]' : 'border-white/10 bg-[#151a1d]'
                        }`}
                      >
                        {/* Cue preview bar */}
                        <div className="flex items-center h-3 rounded-full overflow-hidden mb-3 bg-black/40">
                          <div className="h-full w-2" style={{ background: cue.tipColor }} />
                          <div className="h-full flex-1" style={{ background: cue.shaftColor }} />
                          <div className="h-full w-2" style={{ background: cue.accentColor }} />
                          <div className="h-full w-10" style={{ background: cue.buttColor }} />
                          <div className="h-full w-8" style={{ background: cue.wrapColor }} />
                          <div className="h-full w-3" style={{ background: cue.accentColor }} />
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-sm font-medium text-[#f3efe6]">
                              {isHi ? cue.nameHi : cue.name}
                            </div>
                            <div className="text-[11px] text-[#949a97]">{cue.powerBonusLabel} · Cosmetic</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onUnlockOrEquipCue(cue.id)}
                            className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                              equipped
                                ? 'bg-[#d4af6a] text-[#0f1311]'
                                : 'bg-[#20262a] text-[#e7e3da] hover:bg-[#2a3338]'
                            }`}
                          >
                            {equipped ? 'Equipped' : unlocked ? 'Equip' : `${cue.cost} c`}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="pt-6 border-t border-white/10">
                <h3 className="text-base font-semibold text-[#f3efe6] mb-3">
                  {isHi ? 'टेबल स्किन्स' : 'Table Skins & Cloth'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {TABLE_SKINS.map((tbl) => {
                    const unlocked = stats.unlockedTableIds.includes(tbl.id);
                    const equipped = settings.tableSkinId === tbl.id;
                    return (
                      <div
                        key={tbl.id}
                        className={`flex items-center justify-between gap-3 p-3.5 rounded-md border ${
                          equipped ? 'border-[#d4af6a] bg-[#1b221e]' : 'border-white/10 bg-[#151a1d]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className="w-14 h-9 rounded border-4 shrink-0"
                            style={{ background: tbl.feltColor, borderColor: tbl.railColor }}
                          />
                          <div>
                            <div className="text-sm font-medium text-[#f3efe6]">
                              {isHi ? tbl.nameHi : tbl.name}
                            </div>
                            <div className="text-[11px] text-[#949a97]">
                              {ENVIRONMENT_PRESETS[tbl.environmentPreset].label}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onUnlockOrEquipTable(tbl.id)}
                          className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer shrink-0 ${
                            equipped
                              ? 'bg-[#d4af6a] text-[#0f1311]'
                              : 'bg-[#20262a] text-[#e7e3da] hover:bg-[#2a3338]'
                          }`}
                        >
                          {equipped ? 'Active' : unlocked ? 'Use' : `${tbl.cost} c`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="pt-6 border-t border-white/10">
                <h3 className="text-base font-semibold text-[#f3efe6] mb-3">
                  {isHi ? 'लाइटिंग वातावरण' : 'Lighting Environment'}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(ENVIRONMENT_PRESETS) as EnvironmentPresetId[]).map((presetKey) => {
                    const p = ENVIRONMENT_PRESETS[presetKey];
                    const active = settings.environmentPreset === presetKey;
                    return (
                      <button
                        key={presetKey}
                        type="button"
                        onClick={() => onUpdateSettings({ environmentPreset: presetKey })}
                        className={`px-4 py-2 rounded-md text-xs font-medium border cursor-pointer ${
                          active
                            ? 'bg-[#d4af6a] text-[#0f1311] border-[#d4af6a]'
                            : 'bg-[#151a1d] text-[#d6d2c8] border-white/10 hover:border-white/25'
                        }`}
                      >
                        {isHi ? p.labelHi : p.label}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {tab === 'stats' && (
            <div className="space-y-7">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-white/10 pb-6">
                <div>
                  <div className="text-[11px] text-[#9fa5a2]">Real-Player Rating</div>
                  <div className="font-mono-num text-2xl font-semibold text-[#ecd095]">
                    {stats.rating}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9fa5a2]">Real Matches (W/L)</div>
                  <div className="font-mono-num text-2xl font-semibold text-[#f3efe6]">
                    {stats.realWins}/{stats.realLosses}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9fa5a2]">AI Practice (W/L)</div>
                  <div className="font-mono-num text-2xl font-semibold text-[#f3efe6]">
                    {stats.aiWins}/{stats.aiLosses}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9fa5a2]">Local / Friends</div>
                  <div className="font-mono-num text-2xl font-semibold text-[#f3efe6]">
                    {stats.friendsWins}/{stats.friendsMatchesPlayed}
                  </div>
                </div>
              </div>

              <section>
                <h3 className="text-sm font-semibold text-[#f3efe6] mb-3">
                  AI Practice Breakdown (Isolated from Human Rankings)
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {DIFF_ORDER.map((d) => {
                    const row = stats.aiByDifficulty[d];
                    return (
                      <div key={d} className="p-3 rounded border border-white/10 bg-[#151a1d]">
                        <div className="text-xs font-medium text-[#d8d4c8]">{AI_PROFILES[d].name}</div>
                        <div className="font-mono-num text-sm text-[#d4af6a] mt-1">
                          {row.wins}W · {row.played}P
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section>
                <h3 className="text-sm font-semibold text-[#f3efe6] mb-3">Recent Matches</h3>
                {stats.recentMatches.length === 0 ? (
                  <p className="text-xs text-[#8f9592]">
                    No matches recorded yet. Finish a game to populate history.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10">
                    {stats.recentMatches.map((m) => (
                      <div key={m.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0">
                          <span className={m.won ? 'text-[#7be0a7] font-semibold' : 'text-[#e89f97] font-semibold'}>
                            {m.won ? 'WIN' : 'LOSS'}
                          </span>
                          <span className="text-[#c9c5bc] ml-2">vs {m.opponentName}</span>
                          {m.isSimulatedOnline && (
                            <span className="ml-2 text-[#d4af6a] font-mono-num">[SIM]</span>
                          )}
                        </div>
                        <div className="text-[#8e9592] font-mono-num shrink-0">
                          {m.pocketed} pocketed · {m.shots} shots · {m.date}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'settings' && (
            <div className="max-w-xl space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-[#f3efe6]">Language / भाषा</div>
                  <div className="text-xs text-[#949a97]">Switch UI between English and Hindi</div>
                </div>
                <div className="flex gap-1 p-1 bg-[#181d21] rounded-md">
                  {(['en', 'hi'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => onUpdateSettings({ language: lang })}
                      className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                        settings.language === lang ? 'bg-[#d4af6a] text-[#0f1311]' : 'text-[#b4bab7]'
                      }`}
                    >
                      {lang === 'en' ? 'English' : 'हिन्दी'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div>
                    <div className="text-sm font-medium text-[#f3efe6]">
                      {isHi ? 'गेम स्क्रीन ओरिएंटेशन' : 'Game Screen Orientation'}
                    </div>
                    <div className="text-xs text-[#949a97]">
                      {isHi
                        ? 'मैच, बॉल और निशाना सुरक्षित रखकर तुरंत बदलें'
                        : 'Switch live — preserves match, balls, turn, score & aim'}
                    </div>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={isHi ? 'गेम स्क्रीन ओरिएंटेशन' : 'Game Screen Orientation'}
                    className="grid grid-cols-2 gap-1.5 sm:w-auto w-full"
                  >
                    {(
                      [
                        {
                          id: 'landscape' as const,
                          label: isHi ? 'लैंडस्केप' : 'Landscape',
                          sub: isHi ? 'क्षैतिज · डिफ़ॉल्ट' : 'Horizontal · Default',
                        },
                        {
                          id: 'portrait' as const,
                          label: isHi ? 'पोर्ट्रेट' : 'Portrait',
                          sub: isHi ? 'ऊर्ध्वाधर' : 'Vertical',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = (settings.screenOrientation ?? 'landscape') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`orientation-${opt.id}`}
                          onClick={() => onUpdateSettings({ screenOrientation: opt.id })}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1c2420] border-[#d4af6a] text-[#f3efe6]'
                              : 'bg-[#151a1d] border-white/10 text-[#b4bab7] hover:border-white/25 hover:text-[#f3efe6]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold leading-tight whitespace-nowrap">
                              {opt.label}
                            </div>
                            <div className="text-[10px] text-[#949a97] leading-tight whitespace-nowrap">
                              {opt.sub}
                            </div>
                          </div>
                          {active && <Check size={14} className="text-[#d4af6a] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-white/10">
                <div>
                  <div className="text-sm font-medium text-[#f3efe6]">Graphics Quality</div>
                  <div className="text-xs text-[#949a97]">High &amp; Ultra add subtle bloom, crisp shadows &amp; reflections</div>
                </div>
                <div className="flex gap-1">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onUpdateSettings({ graphics: q })}
                      className={`px-2.5 py-1.5 rounded text-xs capitalize cursor-pointer ${
                        settings.graphics === q
                          ? 'bg-[#d4af6a] text-[#0f1311] font-semibold'
                          : 'bg-[#181d21] text-[#b4bab7] hover:text-[#f3efe6]'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-white/10">
                <div>
                  <div className="text-sm font-medium text-[#f3efe6]">Trajectory Assistance</div>
                  <div className="text-xs text-[#949a97]">Show object-ball path, subtle contact dot &amp; rebound line</div>
                </div>
                <button
                  type="button"
                  aria-pressed={settings.trajectoryAssist ?? true}
                  onClick={() => onUpdateSettings({ trajectoryAssist: !(settings.trajectoryAssist ?? true) })}
                  className={`px-3.5 py-1.5 rounded text-xs font-medium cursor-pointer ${
                    (settings.trajectoryAssist ?? true)
                      ? 'bg-[#1b4e38] text-[#e7f4ee]'
                      : 'bg-[#252a2e] text-[#9fa5a2]'
                  }`}
                >
                  {(settings.trajectoryAssist ?? true) ? 'On' : 'Off'}
                </button>
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-[#f3efe6]">Trajectory Preview Length</span>
                  <span className="font-mono-num text-[#d4af6a]">
                    {Math.round(settings.guidelineLength * 100)}%
                  </span>
                </div>
                <div className="text-[11px] text-[#949a97] mb-1.5">
                  Target &amp; bank rebound length — primary line always reaches the first hit
                </div>
                <input
                  type="range"
                  aria-label="Trajectory preview length"
                  min={35}
                  max={100}
                  value={Math.round(settings.guidelineLength * 100)}
                  onChange={(e) => onUpdateSettings({ guidelineLength: Number(e.target.value) / 100 })}
                  className="pc-slider w-full"
                />
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-[#f3efe6]">Aim Sensitivity</span>
                  <span className="font-mono-num text-[#d4af6a]">
                    {settings.aimSensitivity.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Aim sensitivity"
                  min={4}
                  max={18}
                  value={Math.round(settings.aimSensitivity * 10)}
                  onChange={(e) => onUpdateSettings({ aimSensitivity: Number(e.target.value) / 10 })}
                  className="pc-slider w-full"
                />
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-[#f3efe6]">Camera Distance</span>
                  <span className="font-mono-num text-[#d4af6a]">
                    {Math.round((settings.cameraDistance ?? 1.0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Camera distance"
                  min={72}
                  max={145}
                  value={Math.round((settings.cameraDistance ?? 1.0) * 100)}
                  onChange={(e) => onUpdateSettings({ cameraDistance: Number(e.target.value) / 100 })}
                  className="pc-slider w-full"
                />
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-[#f3efe6]">Camera Sensitivity</span>
                  <span className="font-mono-num text-[#d4af6a]">
                    {(settings.cameraSensitivity ?? 1.0).toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Camera sensitivity"
                  min={4}
                  max={18}
                  value={Math.round((settings.cameraSensitivity ?? 1.0) * 10)}
                  onChange={(e) => onUpdateSettings({ cameraSensitivity: Number(e.target.value) / 10 })}
                  className="pc-slider w-full"
                />
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-white/10">
                <div>
                  <div className="text-sm font-medium text-[#f3efe6]">Audio & Procedural SFX</div>
                  <div className="text-xs text-[#949a97]">Cue strikes, phenolic clicks, rail thumps</div>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
                  className={`px-3.5 py-1.5 rounded text-xs font-medium cursor-pointer ${
                    settings.soundEnabled ? 'bg-[#1b4e38] text-[#e7f4ee]' : 'bg-[#252a2e] text-[#9fa5a2]'
                  }`}
                >
                  {settings.soundEnabled ? 'Enabled' : 'Muted'}
                </button>
              </div>
            </div>
          )}

          {tab === 'admin' && (
            <div className="space-y-7">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div>
                  <h3 className="text-base font-semibold text-[#f3efe6]">
                    Super Admin Control Center (Local Preview)
                  </h3>
                  <p className="text-xs text-[#949a97]">
                    Preserves 20% Creator / 5% Eligible User / 75% PlayCircle revenue split. Read-only live backend bridge.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAdmin('TOGGLE_GAME_ENABLED', { poolEnabled: !admin.poolEnabled })
                    }
                    className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                      admin.poolEnabled ? 'bg-[#1b4e38] text-[#e7f4ee]' : 'bg-[#7d2e29] text-[#fbe7e5]'
                    }`}
                  >
                    Pool: {admin.poolEnabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAdmin('TOGGLE_MAINTENANCE', { maintenanceMode: !admin.maintenanceMode })
                    }
                    className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                      admin.maintenanceMode ? 'bg-[#8f5e1c] text-[#fff6e5]' : 'bg-[#1c2226] text-[#c3c9c5]'
                    }`}
                  >
                    Maintenance: {admin.maintenanceMode ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Revenue Split & Version Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded border border-white/10 bg-[#151a1d]">
                  <div className="text-[11px] text-[#949a97]">Creator Share</div>
                  <div className="font-mono-num text-xl text-[#ecd095]">{admin.revenueSplit.creatorPercent}%</div>
                </div>
                <div className="p-3 rounded border border-white/10 bg-[#151a1d]">
                  <div className="text-[11px] text-[#949a97]">Eligible User</div>
                  <div className="font-mono-num text-xl text-[#f3efe6]">{admin.revenueSplit.eligibleUserPercent}%</div>
                </div>
                <div className="p-3 rounded border border-white/10 bg-[#151a1d]">
                  <div className="text-[11px] text-[#949a97]">PlayCircle</div>
                  <div className="font-mono-num text-xl text-[#f3efe6]">{admin.revenueSplit.platformPercent}%</div>
                </div>
                <div className="p-3 rounded border border-white/10 bg-[#151a1d]">
                  <div className="text-[11px] text-[#949a97]">Build Version</div>
                  <div className="font-mono-num text-sm text-[#d4af6a] mt-1">{admin.appVersion}</div>
                </div>
              </div>

              {/* Honest Implementation Readiness Matrix */}
              <section>
                <h4 className="text-sm font-semibold text-[#f3efe6] mb-2.5">
                  Integration & Production Readiness Report
                </h4>
                <div className="overflow-x-auto border border-white/10 rounded-md">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#181d21] text-[#9fa5a2]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Module</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {READINESS_MATRIX.map((r) => (
                        <tr key={r.module}>
                          <td className="py-2 px-3 text-[#e8e4da] font-medium whitespace-nowrap">{r.module}</td>
                          <td
                            className={`py-2 px-3 font-mono-num text-[11px] whitespace-nowrap ${
                              r.status === 'COMPLETE AND VERIFIED'
                                ? 'text-[#7be0a7]'
                                : r.status === 'SIMULATED'
                                  ? 'text-[#ecd095]'
                                  : 'text-[#e89f97]'
                            }`}
                          >
                            {r.status}
                          </td>
                          <td className="py-2 px-3 text-[#9ea4a1]">{r.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Exportable SQL Migration Blueprint */}
              <section>
                <button
                  type="button"
                  onClick={() => setShowSql((s) => !s)}
                  className="text-xs text-[#d4af6a] hover:underline cursor-pointer"
                >
                  {showSql ? 'Hide Supabase SQL Migration Blueprint' : 'View Supabase SQL Migration Blueprint'}
                </button>
                {showSql && (
                  <pre className="mt-2 p-3 rounded border border-white/10 bg-[#0b0e10] text-[11px] text-[#bfc6c2] font-mono-num overflow-x-auto max-h-60 pc-scroll">
                    {SUPABASE_MIGRATION_BLUEPRINT}
                  </pre>
                )}
              </section>

              {/* Audit Log */}
              <section>
                <h4 className="text-sm font-semibold text-[#f3efe6] mb-2">Admin Audit Log</h4>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pc-scroll">
                  {admin.auditLogs.map((entry) => (
                    <div key={entry.id} className="text-[11px] py-1 border-b border-white/5 flex justify-between gap-2">
                      <span className="text-[#c9c5bc]">
                        <strong className="text-[#d4af6a] font-mono-num">{entry.action}</strong> — {entry.detail}
                      </span>
                      <span className="text-[#787f7c] font-mono-num shrink-0">
                        {entry.timestamp.slice(11, 19)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
