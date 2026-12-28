import React, { useState } from 'react';
import { X, Copy, Check, Shield, Trophy, Gift, Users, Coins } from 'lucide-react';
import {
  AI_PROFILES,
  CUE_SKINS,
  ENVIRONMENT_PRESETS,
  TABLE_SKINS,
} from '../game/constants';
import { READINESS_MATRIX, SUPABASE_MIGRATION_BLUEPRINT } from '../game/dbSchemaReference';
import { computePlayerProgression } from '../game/navigation';
import type { LobbyDrawerTab } from '../game/navigation';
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

interface LobbyModalProps {
  initialTab?: LobbyDrawerTab;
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
  initialTab = 'settings',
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
  const [tab, setTab] = useState<LobbyDrawerTab>(initialTab);
  const [room, setRoom] = useState<PrivateRoomState | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [roomError, setRoomError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [showSql, setShowSql] = useState(false);

  const isHi = settings.language === 'hi';
  const prog = computePlayerProgression(stats);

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
      hostName: 'Friend (Local Preview)',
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

  const tabs: Array<{ id: LobbyDrawerTab; label: string }> = [
    { id: 'friends', label: isHi ? 'मित्र व रूम' : 'Friends & Room' },
    { id: 'arsenal', label: isHi ? 'क्यू व टेबल' : 'Cues & Tables' },
    { id: 'rewards', label: isHi ? 'इनाम व मिशन' : 'Rewards' },
    { id: 'leaderboards', label: isHi ? 'लीडरबोर्ड' : 'Leaderboards' },
    { id: 'clubs', label: isHi ? 'क्लब' : 'Clubs' },
    { id: 'shop', label: isHi ? 'शॉप' : 'Shop' },
    { id: 'stats', label: isHi ? 'आंकड़े' : 'Stats' },
    { id: 'settings', label: isHi ? 'सेटिंग्स' : 'Settings' },
    { id: 'admin', label: isHi ? 'एडमिन' : 'Admin' },
  ];

  const missions = [
    {
      id: 'first_match',
      title: 'Play a match',
      progress: Math.min(1, prog.totalMatches),
      goal: 1,
      done: prog.totalMatches >= 1,
    },
    {
      id: 'first_win',
      title: 'Win any 8-Ball match',
      progress: Math.min(1, prog.totalWins),
      goal: 1,
      done: prog.totalWins >= 1,
    },
    {
      id: 'five_matches',
      title: 'Complete 5 matches',
      progress: Math.min(5, prog.totalMatches),
      goal: 5,
      done: prog.totalMatches >= 5,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      style={{ background: 'rgba(2, 10, 24, 0.82)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="PlayCircle 8-Ball Pool Panel"
        data-testid="lobby-drawer-dialog"
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border overflow-hidden pc-fade-in"
        style={{
          background: '#081d38',
          borderColor: 'rgba(110, 174, 245, 0.42)',
          boxShadow: '0 28px 72px rgba(0,0,0,0.8)',
        }}
      >
        {/* Header Bar */}
        <div
          className="flex items-center justify-between gap-4 px-5 sm:px-6 py-3.5 border-b border-white/10"
          style={{ background: 'linear-gradient(180deg, #0d3263 0%, #081e3b 100%)' }}
        >
          <div className="flex items-baseline gap-3 min-w-0">
            <h2 className="font-display text-base sm:text-xl text-white whitespace-nowrap">
              PlayCircle 8-Ball Pool
            </h2>
            <span className="text-xs text-[#ffd761] hidden sm:inline font-mono-num">
              {stats.coins.toLocaleString()} {isHi ? 'कॉइन' : 'coins'} · Rating {stats.rating}
            </span>
          </div>

          <button
            type="button"
            data-testid="drawer-close-btn"
            onClick={onClose}
            aria-label="Close panel"
            className="flex items-center justify-center w-9 h-9 rounded-md text-[#b8d2f2] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Clean Segmented Tabs */}
        <div className="flex items-center gap-1 px-4 sm:px-6 py-2 border-b border-white/10 overflow-x-auto bg-[#061830]">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-[#ffd44d] text-[#091c34]'
                  : 'text-[#b5d0f2] hover:text-white hover:bg-white/8'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 pc-scroll">
          {tab === 'friends' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Pass & Play Local 2-Player */}
              <div className="rounded-xl border border-[#3a75b8]/45 bg-[#061830] p-4 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-base font-bold text-white">
                    <Users size={18} className="text-[#9ecaff]" />
                    <span>{isHi ? 'लोकल 2-प्लेयर' : 'Pass & Play (Local 2-Player)'}</span>
                  </div>
                  <p className="mt-2 text-xs text-[#b7d1f2] leading-relaxed">
                    {isHi
                      ? 'एक ही डिवाइस पर अपने दोस्त के साथ असली 8-Ball पूल खेलें।'
                      : 'Play a full 8-Ball match against a friend on the same device with shared controls and 60s shot clock.'}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="drawer-start-local-2p"
                  disabled={!admin.poolEnabled || admin.maintenanceMode}
                  onClick={() => onStartMatch({ mode: 'local', opponentName: 'Player 2' })}
                  className="w-full py-2.5 rounded-lg text-sm font-extrabold text-white cursor-pointer disabled:opacity-40 hover:brightness-105"
                  style={{ background: 'linear-gradient(180deg, #43d118 0%, #1d8f0c 100%)' }}
                >
                  {isHi ? 'लोकल मैच शुरू करें' : 'Start Local 2-Player'}
                </button>
              </div>

              {/* Private Room (Local Preview) */}
              <div className="rounded-xl border border-[#3a75b8]/45 bg-[#061830] p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-base font-bold text-white">
                    {isHi ? 'प्राइवेट रूम' : 'Friends Private Room'}
                  </h3>
                  <span className="text-[10px] font-mono-num text-[#ffd44d]">LOCAL PREVIEW</span>
                </div>
                <p className="text-[11px] text-[#a7c4e8]">
                  Live remote invites require a multiplayer server. Use this local preview to generate or test room codes.
                </p>

                {!room ? (
                  <div className="space-y-3 pt-1">
                    <button
                      type="button"
                      data-testid="drawer-create-room-btn"
                      onClick={handleCreateRoom}
                      className="px-4 py-2 rounded-lg text-xs font-bold text-[#091c34] bg-[#ffd44d] hover:bg-[#ffe17d] cursor-pointer"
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
                        className="w-36 px-3 py-2 rounded-md text-xs font-mono-num bg-[#0b2342] border border-white/20 text-white placeholder:text-[#7da0cc] focus:outline-none focus:border-[#ffd44d]"
                      />
                      <button
                        type="submit"
                        className="px-3.5 py-2 rounded-md text-xs font-semibold bg-[#123969] border border-white/20 text-white hover:border-[#ffd44d] cursor-pointer"
                      >
                        {isHi ? 'जॉइन' : 'Join'}
                      </button>
                    </form>
                    {roomError && <p className="text-xs text-[#ffb3ab]">{roomError}</p>}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-lg border border-[#ffd44d]/40 bg-[#0b2240] space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-[11px] text-[#9ebce2]">Room Code</div>
                        <div className="font-mono-num text-lg font-bold text-[#ffe082] tracking-widest">
                          {room.roomCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-[#163d70] text-white hover:text-[#ffe082] cursor-pointer"
                      >
                        {copiedCode ? <Check size={13} /> : <Copy size={13} />}
                        {copiedCode ? 'Copied' : 'Copy'}
                      </button>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-white/10">
                      <div className="text-[11px] text-[#9ebce2]">
                        Sample Roster Preview (Offline)
                      </div>
                      {MOCK_FRIENDS.map((f) => {
                        const invited = room.invitedFriendIds.includes(f.id);
                        return (
                          <div key={f.id} className="flex items-center justify-between text-xs py-0.5">
                            <span className="text-[#e6f0fc]">
                              {f.name}{' '}
                              <span className="text-[#86aad4] font-mono-num">· {f.playerId}</span>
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
                              className="text-[#ffd44d] hover:underline disabled:text-[#84a6d1] cursor-pointer"
                            >
                              {invited ? 'Selected' : 'Select'}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        data-testid="drawer-start-room-btn"
                        onClick={() =>
                          onStartMatch({
                            mode: 'private_room',
                            opponentName: room.guestName ?? 'Friend (Local)',
                            isSimulatedOnline: true,
                            roomCode: room.roomCode,
                          })
                        }
                        className="flex-1 py-2 rounded-lg text-xs font-bold text-[#091c34] bg-[#ffd44d] hover:bg-[#ffe17d] cursor-pointer"
                      >
                        {isHi ? 'रूम मैच शुरू करें' : 'Start Room Match'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoom(null)}
                        className="px-3 py-2 rounded text-xs text-[#b5d0f2] hover:text-white cursor-pointer"
                      >
                        Leave
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {(tab === 'arsenal' || tab === 'shop') && (
            <div className="space-y-7">
              {tab === 'shop' && (
                <div className="rounded-xl border border-[#ffd44d]/35 bg-[#061830] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-2">
                      <Coins size={16} className="text-[#ffd44d]" />
                      <span>Balance: {stats.coins.toLocaleString()} coins</span>
                    </div>
                    <p className="mt-1 text-xs text-[#aac6ea]">
                      All cues and table cloths are cosmetic only — physics stay 100% fair. Real-money checkout is not active in this build.
                    </p>
                  </div>
                </div>
              )}

              <section>
                <h3 className="text-base font-bold text-white mb-3">
                  {isHi ? 'क्यू कलेक्शन' : 'Cue Collection'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {CUE_SKINS.map((cue) => {
                    const unlocked = stats.unlockedCueIds.includes(cue.id);
                    const equipped = settings.cueSkinId === cue.id;
                    return (
                      <div
                        key={cue.id}
                        className={`p-3.5 rounded-xl border ${
                          equipped
                            ? 'border-[#ffd44d] bg-[#123969]'
                            : 'border-white/15 bg-[#061830]'
                        }`}
                      >
                        <div className="flex items-center h-3 rounded-full overflow-hidden mb-3 bg-black/50">
                          <div className="h-full w-2" style={{ background: cue.tipColor }} />
                          <div className="h-full flex-1" style={{ background: cue.shaftColor }} />
                          <div className="h-full w-2" style={{ background: cue.accentColor }} />
                          <div className="h-full w-10" style={{ background: cue.buttColor }} />
                          <div className="h-full w-8" style={{ background: cue.wrapColor }} />
                          <div className="h-full w-3" style={{ background: cue.accentColor }} />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {isHi ? cue.nameHi : cue.name}
                            </div>
                            <div className="text-[11px] text-[#9ec0ea]">{cue.powerBonusLabel} · Cosmetic</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onUnlockOrEquipCue(cue.id)}
                            className={`px-3 py-1 rounded text-xs font-bold cursor-pointer ${
                              equipped
                                ? 'bg-[#ffd44d] text-[#091c34]'
                                : 'bg-[#123969] text-white hover:bg-[#194c8a]'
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
                <h3 className="text-base font-bold text-white mb-3">
                  {isHi ? 'टेबल स्किन्स' : 'Table Skins & Arenas'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {TABLE_SKINS.map((tbl) => {
                    const unlocked = stats.unlockedTableIds.includes(tbl.id);
                    const equipped = settings.tableSkinId === tbl.id;
                    return (
                      <div
                        key={tbl.id}
                        className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border ${
                          equipped
                            ? 'border-[#ffd44d] bg-[#123969]'
                            : 'border-white/15 bg-[#061830]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className="w-14 h-9 rounded border-4 shrink-0"
                            style={{ background: tbl.feltColor, borderColor: tbl.railColor }}
                          />
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {isHi ? tbl.nameHi : tbl.name}
                            </div>
                            <div className="text-[11px] text-[#9ec0ea]">
                              {ENVIRONMENT_PRESETS[tbl.environmentPreset].label}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onUnlockOrEquipTable(tbl.id)}
                          className={`px-3 py-1.5 rounded text-xs font-bold cursor-pointer shrink-0 ${
                            equipped
                              ? 'bg-[#ffd44d] text-[#091c34]'
                              : 'bg-[#123969] text-white hover:bg-[#194c8a]'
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
                <h3 className="text-base font-bold text-white mb-3">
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
                        className={`px-4 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                          active
                            ? 'bg-[#ffd44d] text-[#091c34] border-[#ffd44d]'
                            : 'bg-[#061830] text-[#d6e7fa] border-white/15 hover:border-white/35'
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

          {tab === 'rewards' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#ffd44d]/40 bg-[#061830] p-4 flex items-center gap-3">
                <Gift size={26} className="text-[#ffd44d] shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-white">Daily Rewards &amp; Missions</h3>
                  <p className="text-xs text-[#aac6ea] mt-0.5">
                    Server-verified coin payouts require a connected backend. Progress below reflects your real local matches.
                  </p>
                </div>
              </div>
              <div className="space-y-3">
                {missions.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-4 rounded-xl border border-white/15 bg-[#061830] p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white">{m.title}</div>
                      <div className="mt-2 h-2 w-full rounded-full bg-[#030d1c] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.round((m.progress / m.goal) * 100)}%`,
                            background: m.done
                              ? 'linear-gradient(90deg, #2ecc71, #84f570)'
                              : 'linear-gradient(90deg, #f59e0b, #ffd44d)',
                          }}
                        />
                      </div>
                    </div>
                    <div className="font-mono-num text-xs font-bold text-[#ffd44d] shrink-0">
                      {m.progress}/{m.goal}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'leaderboards' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#3a75b8]/45 bg-[#061830] p-4 flex items-center gap-3">
                <Trophy size={26} className="text-[#ffd44d] shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-white">Leaderboards</h3>
                  <p className="text-xs text-[#aac6ea] mt-0.5">
                    Global rankings require a live PlayCircle backend. Showing your verified local record below.
                  </p>
                </div>
              </div>
              <div className="rounded-xl border border-white/15 bg-[#061830] divide-y divide-white/10">
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num font-bold text-[#ffd44d]">#1</span>
                    <span className="font-semibold text-white">You (Local)</span>
                  </div>
                  <span className="font-mono-num text-xs text-[#c7dcf7]">
                    Rating {stats.rating} · {prog.totalWins} wins
                  </span>
                </div>
              </div>
            </div>
          )}

          {tab === 'clubs' && (
            <div className="rounded-xl border border-[#3a75b8]/45 bg-[#061830] p-6 text-center space-y-3">
              <Shield size={36} className="mx-auto text-[#ffd44d]" />
              <h3 className="text-lg font-bold text-white">PlayCircle Clubs</h3>
              <p className="mx-auto max-w-md text-xs text-[#b5d0f2] leading-relaxed">
                Online clubs, club chat, and weekly club tournaments require a connected PlayCircle multiplayer server. Your personal level ({prog.level}) and match history are saved locally on this device.
              </p>
            </div>
          )}

          {tab === 'stats' && (
            <div className="space-y-7">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-white/10 pb-6">
                <div>
                  <div className="text-[11px] text-[#9ec0ea]">Real-Player Rating</div>
                  <div className="font-mono-num text-2xl font-bold text-[#ffd44d]">
                    {stats.rating}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9ec0ea]">Real Matches (W/L)</div>
                  <div className="font-mono-num text-2xl font-bold text-white">
                    {stats.realWins}/{stats.realLosses}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9ec0ea]">AI Practice (W/L)</div>
                  <div className="font-mono-num text-2xl font-bold text-white">
                    {stats.aiWins}/{stats.aiLosses}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9ec0ea]">Local / Friends</div>
                  <div className="font-mono-num text-2xl font-bold text-white">
                    {stats.friendsWins}/{stats.friendsMatchesPlayed}
                  </div>
                </div>
              </div>

              <section>
                <h3 className="text-sm font-bold text-white mb-3">
                  AI Practice Breakdown (Isolated from Human Rankings)
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {DIFF_ORDER.map((d) => {
                    const row = stats.aiByDifficulty[d];
                    return (
                      <div key={d} className="p-3 rounded-lg border border-white/10 bg-[#061830]">
                        <div className="text-xs font-semibold text-white">{AI_PROFILES[d].name}</div>
                        <div className="font-mono-num text-sm text-[#ffd44d] mt-1">
                          {row.wins}W · {row.played}P
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section>
                <h3 className="text-sm font-bold text-white mb-3">Game History</h3>
                {stats.recentMatches.length === 0 ? (
                  <p className="text-xs text-[#9ec0ea]">
                    No matches recorded yet. Finish a game to populate history.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10">
                    {stats.recentMatches.map((m) => (
                      <div key={m.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0">
                          <span className={m.won ? 'text-[#7be0a7] font-bold' : 'text-[#ff9c94] font-bold'}>
                            {m.won ? 'WIN' : 'LOSS'}
                          </span>
                          <span className="text-[#dce9fb] ml-2">vs {m.opponentName}</span>
                        </div>
                        <div className="text-[#9ec0ea] font-mono-num shrink-0">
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
                  <div className="text-sm font-semibold text-white">Language / भाषा</div>
                  <div className="text-xs text-[#9ec0ea]">Switch UI between English and Hindi</div>
                </div>
                <div className="flex gap-1 p-1 bg-[#061830] rounded-md">
                  {(['en', 'hi'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => onUpdateSettings({ language: lang })}
                      className={`px-3 py-1 rounded text-xs font-bold cursor-pointer ${
                        settings.language === lang ? 'bg-[#ffd44d] text-[#091c34]' : 'text-[#b5d0f2]'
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
                    <div className="text-sm font-semibold text-white">
                      {isHi ? 'गेम स्क्रीन ओरिएंटेशन' : 'Game Screen Orientation'}
                    </div>
                    <div className="text-xs text-[#9ec0ea]">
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
                              ? 'bg-[#123969] border-[#ffd44d] text-white'
                              : 'bg-[#061830] border-white/15 text-[#b5d0f2] hover:border-white/35 hover:text-white'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold leading-tight whitespace-nowrap">
                              {opt.label}
                            </div>
                            <div className="text-[10px] text-[#9ec0ea] leading-tight whitespace-nowrap">
                              {opt.sub}
                            </div>
                          </div>
                          {active && <Check size={14} className="text-[#ffd44d] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-white/10">
                <div>
                  <div className="text-sm font-semibold text-white">Graphics Quality</div>
                  <div className="text-xs text-[#9ec0ea]">High &amp; Ultra add crisp shadows &amp; reflections</div>
                </div>
                <div className="flex gap-1">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onUpdateSettings({ graphics: q })}
                      className={`px-2.5 py-1.5 rounded text-xs capitalize cursor-pointer ${
                        settings.graphics === q
                          ? 'bg-[#ffd44d] text-[#091c34] font-bold'
                          : 'bg-[#061830] text-[#b5d0f2] hover:text-white'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-white/10">
                <div>
                  <div className="text-sm font-semibold text-white">Trajectory Assistance</div>
                  <div className="text-xs text-[#9ec0ea]">Show object-ball path, contact dot &amp; rebound line</div>
                </div>
                <button
                  type="button"
                  aria-pressed={settings.trajectoryAssist ?? true}
                  onClick={() => onUpdateSettings({ trajectoryAssist: !(settings.trajectoryAssist ?? true) })}
                  className={`px-3.5 py-1.5 rounded text-xs font-bold cursor-pointer ${
                    (settings.trajectoryAssist ?? true)
                      ? 'bg-[#1d8f0c] text-white'
                      : 'bg-[#1b2e47] text-[#9ec0ea]'
                  }`}
                >
                  {(settings.trajectoryAssist ?? true) ? 'On' : 'Off'}
                </button>
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-white">Trajectory Preview Length</span>
                  <span className="font-mono-num text-[#ffd44d]">
                    {Math.round(settings.guidelineLength * 100)}%
                  </span>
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
                  <span className="text-white">Aim Sensitivity</span>
                  <span className="font-mono-num text-[#ffd44d]">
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
                  <span className="text-white">Camera Distance</span>
                  <span className="font-mono-num text-[#ffd44d]">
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

              <div className="space-y-4 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-white">Audio &amp; Procedural SFX</div>
                    <div className="text-xs text-[#9ec0ea]">Cue strikes, phenolic clicks, rail thumps</div>
                  </div>
                  <button
                    type="button"
                    data-testid="toggle-sound-btn"
                    onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
                    className={`px-3.5 py-1.5 rounded text-xs font-bold cursor-pointer ${
                      settings.soundEnabled ? 'bg-[#1d8f0c] text-white' : 'bg-[#1b2e47] text-[#9ec0ea]'
                    }`}
                  >
                    {settings.soundEnabled ? 'Enabled' : 'Muted'}
                  </button>
                </div>

                <div>
                  <div className="flex justify-between text-sm mb-1.5">
                    <span className="text-white">Master Volume</span>
                    <span className="font-mono-num text-[#ffd44d]">
                      {Math.round((settings.volume ?? 0.72) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Master volume"
                    min={0}
                    max={100}
                    value={Math.round((settings.volume ?? 0.72) * 100)}
                    onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) / 100 })}
                    className="pc-slider w-full"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-white">Lounge Music Ambience</div>
                    <div className="text-xs text-[#9ec0ea]">Soft synthesized club chords (starts after tap)</div>
                  </div>
                  <button
                    type="button"
                    data-testid="toggle-music-btn"
                    aria-pressed={Boolean(settings.musicEnabled)}
                    onClick={() => onUpdateSettings({ musicEnabled: !settings.musicEnabled })}
                    className={`px-3.5 py-1.5 rounded text-xs font-bold cursor-pointer ${
                      settings.musicEnabled ? 'bg-[#1d8f0c] text-white' : 'bg-[#1b2e47] text-[#9ec0ea]'
                    }`}
                  >
                    {settings.musicEnabled ? 'On' : 'Off'}
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-white">Haptic Feedback</div>
                    <div className="text-xs text-[#9ec0ea]">Vibration on supported mobile devices</div>
                  </div>
                  <button
                    type="button"
                    data-testid="toggle-haptics-btn"
                    aria-pressed={settings.hapticsEnabled}
                    onClick={() => onUpdateSettings({ hapticsEnabled: !settings.hapticsEnabled })}
                    className={`px-3.5 py-1.5 rounded text-xs font-bold cursor-pointer ${
                      settings.hapticsEnabled ? 'bg-[#1d8f0c] text-white' : 'bg-[#1b2e47] text-[#9ec0ea]'
                    }`}
                  >
                    {settings.hapticsEnabled ? 'On' : 'Off'}
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-white">Reduced Motion</div>
                    <div className="text-xs text-[#9ec0ea]">Disable camera shake and UI transition animations</div>
                  </div>
                  <button
                    type="button"
                    data-testid="toggle-reduced-motion-btn"
                    aria-pressed={Boolean(settings.reducedMotion)}
                    onClick={() => onUpdateSettings({ reducedMotion: !settings.reducedMotion })}
                    className={`px-3.5 py-1.5 rounded text-xs font-bold cursor-pointer ${
                      settings.reducedMotion ? 'bg-[#1d8f0c] text-white' : 'bg-[#1b2e47] text-[#9ec0ea]'
                    }`}
                  >
                    {settings.reducedMotion ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'admin' && (
            <div className="space-y-7">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div>
                  <h3 className="text-base font-bold text-white">
                    Super Admin Control Center (Local Preview)
                  </h3>
                  <p className="text-xs text-[#9ec0ea]">
                    Preserves 20% Creator / 5% Eligible User / 75% PlayCircle revenue split.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAdmin('TOGGLE_GAME_ENABLED', { poolEnabled: !admin.poolEnabled })
                    }
                    className={`px-3 py-1.5 rounded text-xs font-bold cursor-pointer ${
                      admin.poolEnabled ? 'bg-[#1d8f0c] text-white' : 'bg-[#9b2c2c] text-white'
                    }`}
                  >
                    Pool: {admin.poolEnabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAdmin('TOGGLE_MAINTENANCE', { maintenanceMode: !admin.maintenanceMode })
                    }
                    className={`px-3 py-1.5 rounded text-xs font-bold cursor-pointer ${
                      admin.maintenanceMode ? 'bg-[#b56d09] text-white' : 'bg-[#123969] text-[#dce9fb]'
                    }`}
                  >
                    Maintenance: {admin.maintenanceMode ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg border border-white/10 bg-[#061830]">
                  <div className="text-[11px] text-[#9ec0ea]">Creator Share</div>
                  <div className="font-mono-num text-xl text-[#ffd44d]">{admin.revenueSplit.creatorPercent}%</div>
                </div>
                <div className="p-3 rounded-lg border border-white/10 bg-[#061830]">
                  <div className="text-[11px] text-[#9ec0ea]">Eligible User</div>
                  <div className="font-mono-num text-xl text-white">{admin.revenueSplit.eligibleUserPercent}%</div>
                </div>
                <div className="p-3 rounded-lg border border-white/10 bg-[#061830]">
                  <div className="text-[11px] text-[#9ec0ea]">PlayCircle</div>
                  <div className="font-mono-num text-xl text-white">{admin.revenueSplit.platformPercent}%</div>
                </div>
                <div className="p-3 rounded-lg border border-white/10 bg-[#061830]">
                  <div className="text-[11px] text-[#9ec0ea]">Build Version</div>
                  <div className="font-mono-num text-sm text-[#ffd44d] mt-1">{admin.appVersion}</div>
                </div>
              </div>

              <section>
                <h4 className="text-sm font-bold text-white mb-2.5">
                  Integration &amp; Production Readiness Report
                </h4>
                <div className="overflow-x-auto border border-white/10 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0b2342] text-[#9ec0ea]">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Module</th>
                        <th className="py-2 px-3 font-semibold">Status</th>
                        <th className="py-2 px-3 font-semibold">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10 bg-[#061830]">
                      {READINESS_MATRIX.map((r) => (
                        <tr key={r.module}>
                          <td className="py-2 px-3 text-white font-medium whitespace-nowrap">{r.module}</td>
                          <td
                            className={`py-2 px-3 font-mono-num text-[11px] whitespace-nowrap ${
                              r.status === 'COMPLETE AND VERIFIED'
                                ? 'text-[#7be0a7]'
                                : r.status === 'SIMULATED'
                                  ? 'text-[#ffd44d]'
                                  : 'text-[#ff9c94]'
                            }`}
                          >
                            {r.status}
                          </td>
                          <td className="py-2 px-3 text-[#b5d0f2]">{r.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section>
                <button
                  type="button"
                  onClick={() => setShowSql((s) => !s)}
                  className="text-xs text-[#ffd44d] hover:underline cursor-pointer"
                >
                  {showSql ? 'Hide Supabase SQL Migration Blueprint' : 'View Supabase SQL Migration Blueprint'}
                </button>
                {showSql && (
                  <pre className="mt-2 p-3 rounded border border-white/10 bg-[#030d1c] text-[11px] text-[#cfe3fc] font-mono-num overflow-x-auto max-h-60 pc-scroll">
                    {SUPABASE_MIGRATION_BLUEPRINT}
                  </pre>
                )}
              </section>

              <section>
                <h4 className="text-sm font-bold text-white mb-2">Admin Audit Log</h4>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pc-scroll">
                  {admin.auditLogs.map((entry) => (
                    <div key={entry.id} className="text-[11px] py-1 border-b border-white/5 flex justify-between gap-2">
                      <span className="text-[#dce9fb]">
                        <strong className="text-[#ffd44d] font-mono-num">{entry.action}</strong> — {entry.detail}
                      </span>
                      <span className="text-[#8cb0db] font-mono-num shrink-0">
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
