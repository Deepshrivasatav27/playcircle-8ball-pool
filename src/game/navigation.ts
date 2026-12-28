import { AI_PROFILES, TABLE_SKINS } from './constants';
import type {
  AIDifficulty,
  AppScreen,
  GameMode,
  MatchState,
  PlayerStatsStore,
} from './types';

export type NavScreen =
  | 'MAIN_LOBBY'
  | 'MODE_SELECTION'
  | 'AI_DIFFICULTY_SELECTION'
  | 'MATCHMAKING'
  | 'VS_INTRO'
  | 'MATCH_LOADING'
  | 'ACTIVE_MATCH'
  | 'MATCH_PAUSED'
  | 'MATCH_COMPLETE';

export type LobbyDrawerTab =
  | 'clubs'
  | 'arsenal'
  | 'rewards'
  | 'leaderboards'
  | 'shop'
  | 'friends'
  | 'stats'
  | 'settings'
  | 'admin';

export type MatchmakingFailureStatus =
  | 'idle'
  | 'searching'
  | 'offline'
  | 'server_unavailable'
  | 'timeout'
  | 'cancelled';

export interface PendingMatchConfig {
  sessionId: string;
  mode: GameMode;
  aiDifficulty?: AIDifficulty;
  opponentName: string;
  opponentIsAI: boolean;
  opponentRating: number;
  opponentClub?: string;
  arenaName: string;
  tableSkinId: string;
  matchTypeLabel: string;
  rulesLabel: string;
  entryLabel: string;
  roomCode?: string;
  isPractice: boolean;
  isSimulatedOnline: boolean;
  fromScreen: NavScreen;
}

export interface NavigationState {
  current: NavScreen;
  previous: NavScreen | null;
  pendingMatch: PendingMatchConfig | null;
  activeSessionId: string | null;
  lastTransitionAt: number;
  drawerTab: LobbyDrawerTab | null;
}

export const ALLOWED_TRANSITIONS: Record<NavScreen, readonly NavScreen[]> = {
  MAIN_LOBBY: [
    'MODE_SELECTION',
    'AI_DIFFICULTY_SELECTION',
    'MATCHMAKING',
    'VS_INTRO',
    'MATCH_LOADING',
  ],
  MODE_SELECTION: [
    'MAIN_LOBBY',
    'AI_DIFFICULTY_SELECTION',
    'MATCHMAKING',
    'VS_INTRO',
  ],
  AI_DIFFICULTY_SELECTION: [
    'MAIN_LOBBY',
    'MODE_SELECTION',
    'VS_INTRO',
  ],
  MATCHMAKING: [
    'MAIN_LOBBY',
    'MODE_SELECTION',
    'AI_DIFFICULTY_SELECTION',
    'VS_INTRO',
  ],
  VS_INTRO: [
    'MAIN_LOBBY',
    'MODE_SELECTION',
    'AI_DIFFICULTY_SELECTION',
    'MATCH_LOADING',
  ],
  MATCH_LOADING: [
    'ACTIVE_MATCH',
    'MAIN_LOBBY',
  ],
  ACTIVE_MATCH: [
    'MATCH_PAUSED',
    'MATCH_COMPLETE',
    'MAIN_LOBBY',
  ],
  MATCH_PAUSED: [
    'ACTIVE_MATCH',
    'VS_INTRO',
    'MAIN_LOBBY',
  ],
  MATCH_COMPLETE: [
    'VS_INTRO',
    'MAIN_LOBBY',
  ],
};

export const INITIAL_NAV_STATE: NavigationState = {
  current: 'MAIN_LOBBY',
  previous: null,
  pendingMatch: null,
  activeSessionId: null,
  lastTransitionAt: 0,
  drawerTab: null,
};

let sessionCounter = 0;

export function createMatchSessionId(prefix = 'sess'): string {
  sessionCounter += 1;
  return `${prefix}_${Date.now()}_${sessionCounter}`;
}

export function canTransition(from: NavScreen, to: NavScreen): boolean {
  if (from === to) return false;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Validated navigation transition with duplicate-tap / stale-session guards.
 * Exiting to MAIN_LOBBY ALWAYS clears pendingMatch, activeSessionId, and drawerTab.
 */
export function transitionNav(
  state: NavigationState,
  target: NavScreen,
  options?: {
    now?: number;
    debounceMs?: number;
    pendingMatch?: PendingMatchConfig | null;
    activeSessionId?: string | null;
    force?: boolean;
  },
): NavigationState {
  const now = options?.now ?? Date.now();
  const debounceMs = options?.debounceMs ?? 0;

  if (!options?.force && !canTransition(state.current, target)) {
    return state;
  }

  // Prevent accidental rapid double-tap re-triggering identical forward transition
  if (
    !options?.force &&
    debounceMs > 0 &&
    now - state.lastTransitionAt < debounceMs &&
    target !== 'MAIN_LOBBY'
  ) {
    return state;
  }

  // Clean exit invariant: MAIN_LOBBY never keeps stale match/session/drawer state
  if (target === 'MAIN_LOBBY') {
    return {
      current: 'MAIN_LOBBY',
      previous: state.current,
      pendingMatch: null,
      activeSessionId: null,
      lastTransitionAt: now,
      drawerTab: null,
    };
  }

  const nextPending =
    options?.pendingMatch !== undefined ? options.pendingMatch : state.pendingMatch;

  // Prevent duplicate active sessions: MATCH_LOADING locks the new sessionId
  const nextActiveSessionId =
    target === 'MATCH_LOADING'
      ? options?.activeSessionId ?? nextPending?.sessionId ?? state.activeSessionId
      : target === 'MATCH_COMPLETE'
        ? state.activeSessionId
        : options?.activeSessionId !== undefined
          ? options.activeSessionId
          : state.activeSessionId;

  return {
    current: target,
    previous: state.current,
    pendingMatch: nextPending,
    activeSessionId: nextActiveSessionId,
    lastTransitionAt: now,
    drawerTab: target === 'ACTIVE_MATCH' ? null : state.drawerTab,
  };
}

/**
 * Browser / Android Back button target.
 * Never returns back into a completed dead match or reopens AI difficulty automatically.
 */
export function getBackTarget(state: NavigationState): NavScreen | null {
  if (state.drawerTab !== null) {
    return null; // Caller closes drawer first
  }
  switch (state.current) {
    case 'ACTIVE_MATCH':
      return 'MATCH_PAUSED';
    case 'MATCH_PAUSED':
      return 'ACTIVE_MATCH';
    case 'MODE_SELECTION':
    case 'AI_DIFFICULTY_SELECTION':
    case 'MATCH_COMPLETE':
    case 'MATCH_LOADING':
      return 'MAIN_LOBBY';
    case 'MATCHMAKING':
      return state.previous === 'MODE_SELECTION' ? 'MODE_SELECTION' : 'MAIN_LOBBY';
    case 'VS_INTRO':
      return state.pendingMatch?.fromScreen === 'AI_DIFFICULTY_SELECTION'
        ? 'AI_DIFFICULTY_SELECTION'
        : state.pendingMatch?.fromScreen === 'MODE_SELECTION'
          ? 'MODE_SELECTION'
          : 'MAIN_LOBBY';
    case 'MAIN_LOBBY':
    default:
      return null;
  }
}

export function mapNavToAppScreen(nav: NavScreen): AppScreen {
  switch (nav) {
    case 'ACTIVE_MATCH':
      return 'playing';
    case 'MATCH_PAUSED':
      return 'paused';
    case 'MATCH_COMPLETE':
      return 'gameover';
    default:
      return 'title';
  }
}

export function isMatchSceneVisible(nav: NavScreen): boolean {
  return (
    nav === 'ACTIVE_MATCH' ||
    nav === 'MATCH_PAUSED' ||
    nav === 'MATCH_LOADING'
  );
}

export function getArenaLabel(tableSkinId: string): string {
  const skin = TABLE_SKINS.find((t) => t.id === tableSkinId);
  return skin ? skin.name : 'PlayCircle Classic Club';
}

export function buildPendingMatchConfig(params: {
  mode: GameMode;
  tableSkinId: string;
  aiDifficulty?: AIDifficulty;
  opponentName?: string;
  opponentRating?: number;
  opponentClub?: string;
  roomCode?: string;
  isPractice?: boolean;
  isSimulatedOnline?: boolean;
  fromScreen: NavScreen;
}): PendingMatchConfig {
  const arenaName = getArenaLabel(params.tableSkinId);

  if (params.isPractice) {
    return {
      sessionId: createMatchSessionId('practice'),
      mode: 'ai',
      aiDifficulty: params.aiDifficulty ?? 'beginner',
      opponentName: 'Practice Rack',
      opponentIsAI: true,
      opponentRating: AI_PROFILES[params.aiDifficulty ?? 'beginner'].rating,
      arenaName,
      tableSkinId: params.tableSkinId,
      matchTypeLabel: 'Practice Mode',
      rulesLabel: 'Standard 8-Ball · No stakes · Unranked',
      entryLabel: 'Free Practice',
      isPractice: true,
      isSimulatedOnline: false,
      fromScreen: params.fromScreen,
    };
  }

  if (params.mode === 'ai') {
    const diff = params.aiDifficulty ?? 'medium';
    const profile = AI_PROFILES[diff];
    return {
      sessionId: createMatchSessionId('ai'),
      mode: 'ai',
      aiDifficulty: diff,
      opponentName: params.opponentName ?? `${profile.name} AI`,
      opponentIsAI: true,
      opponentRating: profile.rating,
      opponentClub: 'AI Bot',
      arenaName,
      tableSkinId: params.tableSkinId,
      matchTypeLabel: `1v1 vs ${profile.name} AI`,
      rulesLabel: 'Standard 8-Ball · 60s Shot Clock · Unranked',
      entryLabel: 'Free Practice',
      isPractice: false,
      isSimulatedOnline: false,
      fromScreen: params.fromScreen,
    };
  }

  if (params.mode === 'private_room') {
    return {
      sessionId: createMatchSessionId('room'),
      mode: 'private_room',
      opponentName: params.opponentName ?? 'Friend (Local)',
      opponentIsAI: false,
      opponentRating: params.opponentRating ?? 1250,
      opponentClub: params.opponentClub ?? (params.roomCode ? `Room ${params.roomCode}` : 'Private Room'),
      arenaName,
      tableSkinId: params.tableSkinId,
      matchTypeLabel: params.roomCode ? `Private Room · ${params.roomCode}` : 'Private Room',
      rulesLabel: 'Standard 8-Ball · Local Preview · Unranked',
      entryLabel: 'Friendly Match',
      roomCode: params.roomCode,
      isPractice: false,
      isSimulatedOnline: Boolean(params.isSimulatedOnline),
      fromScreen: params.fromScreen,
    };
  }

  if (params.mode === 'local') {
    return {
      sessionId: createMatchSessionId('local'),
      mode: 'local',
      opponentName: params.opponentName ?? 'Player 2',
      opponentIsAI: false,
      opponentRating: params.opponentRating ?? 1250,
      opponentClub: 'Local Guest',
      arenaName,
      tableSkinId: params.tableSkinId,
      matchTypeLabel: 'Pass & Play 1v1',
      rulesLabel: 'Standard 8-Ball · Same Device · 60s Shot Clock',
      entryLabel: 'Local Friendly',
      isPractice: false,
      isSimulatedOnline: false,
      fromScreen: params.fromScreen,
    };
  }

  // Fallback for quick_match (should not be reached without real backend)
  return {
    sessionId: createMatchSessionId('quick'),
    mode: 'quick_match',
    opponentName: params.opponentName ?? 'Opponent',
    opponentIsAI: false,
    opponentRating: params.opponentRating ?? 1250,
    arenaName,
    tableSkinId: params.tableSkinId,
    matchTypeLabel: '1v1 Match',
    rulesLabel: 'Standard 8-Ball · 60s Shot Clock',
    entryLabel: 'Standard Match',
    isPractice: false,
    isSimulatedOnline: Boolean(params.isSimulatedOnline),
    fromScreen: params.fromScreen,
  };
}

export function computePlayerProgression(stats: PlayerStatsStore): {
  level: number;
  currentXp: number;
  nextLevelXp: number;
  progressPct: number;
  totalMatches: number;
  totalWins: number;
  winRatePct: number;
} {
  const totalMatches =
    stats.realMatchesPlayed + stats.aiMatchesPlayed + stats.friendsMatchesPlayed;
  const totalWins = stats.realWins + stats.aiWins + stats.friendsWins;
  const totalXp =
    stats.realWins * 120 +
    (stats.realMatchesPlayed - stats.realWins) * 40 +
    stats.aiWins * 45 +
    (stats.aiMatchesPlayed - stats.aiWins) * 20 +
    stats.friendsWins * 55 +
    (stats.friendsMatchesPlayed - stats.friendsWins) * 25;

  const xpPerLevel = 300;
  const level = Math.max(1, 1 + Math.floor(totalXp / xpPerLevel));
  const currentXp = totalXp % xpPerLevel;
  const progressPct = Math.round((currentXp / xpPerLevel) * 100);
  const winRatePct = totalMatches > 0 ? Math.round((totalWins / totalMatches) * 100) : 0;

  return {
    level,
    currentXp,
    nextLevelXp: xpPerLevel,
    progressPct,
    totalMatches,
    totalWins,
    winRatePct,
  };
}

export function computeMatchDurationSeconds(match: MatchState): number {
  const end = match.endedAt ?? Date.now();
  return Math.max(1, Math.round((end - match.startedAt) / 1000));
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}
