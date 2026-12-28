import type { MatchState } from './types';

export const TURN_DURATION_MS = 60_000;

/**
 * Authoritative clock source helper.
 * In local / AI / simulated-online modes serverOffsetMs is 0.
 * In live multiplayer mode the backend provides serverTimeMs so clients set
 * `serverOffsetMs = serverTimeMs - Date.now()` and render the exact same countdown.
 */
export function getAuthoritativeNow(serverOffsetMs = 0): number {
  return Date.now() + serverOffsetMs;
}

export function getTurnKey(state: Pick<MatchState, 'matchId' | 'turnNumber' | 'currentPlayer'>): string {
  return `${state.matchId}:${state.turnNumber}:${state.currentPlayer}`;
}

export function getRemainingTurnMs(state: MatchState, nowMs = Date.now()): number {
  const duration = state.turnDurationMs || TURN_DURATION_MS;
  if (state.winner !== null || state.phase === 'finished') return 0;
  if (state.phase === 'shooting' || state.phase === 'simulating') {
    return 0;
  }
  if (state.turnExpiresAt === null) {
    return Math.max(0, Math.min(duration, state.turnRemainingMs ?? duration));
  }
  return Math.max(0, Math.min(duration, state.turnExpiresAt - nowMs));
}

export function getRemainingTurnSeconds(state: MatchState, nowMs = Date.now()): number {
  const ms = getRemainingTurnMs(state, nowMs);
  return Math.max(0, Math.min(Math.ceil((state.turnDurationMs || TURN_DURATION_MS) / 1000), Math.ceil(ms / 1000)));
}

export function startFreshTurnTimer(
  state: MatchState,
  nowMs = Date.now(),
  durationMs = state.turnDurationMs || TURN_DURATION_MS,
): MatchState {
  return {
    ...state,
    turnDurationMs: durationMs,
    turnStartedAt: nowMs,
    turnExpiresAt: nowMs + durationMs,
    turnRemainingMs: durationMs,
  };
}

export function stopTurnTimer(state: MatchState): MatchState {
  return {
    ...state,
    turnStartedAt: null,
    turnExpiresAt: null,
    turnRemainingMs: 0,
  };
}

export function pauseTurnTimer(state: MatchState, nowMs = Date.now()): MatchState {
  if (state.turnExpiresAt === null) return state;
  const remaining = Math.max(0, state.turnExpiresAt - nowMs);
  return {
    ...state,
    turnExpiresAt: null,
    turnRemainingMs: remaining,
  };
}

export function resumeTurnTimer(state: MatchState, nowMs = Date.now()): MatchState {
  if (state.winner !== null || state.phase === 'finished') return state;
  if (state.phase === 'shooting' || state.phase === 'simulating') return state;
  if (state.turnExpiresAt !== null) return state;
  const remaining = Math.max(1000, state.turnRemainingMs || state.turnDurationMs || TURN_DURATION_MS);
  return {
    ...state,
    turnStartedAt: nowMs - ((state.turnDurationMs || TURN_DURATION_MS) - remaining),
    turnExpiresAt: nowMs + remaining,
    turnRemainingMs: remaining,
  };
}

export function computePlayerLevel(rating: number): number {
  return Math.max(1, Math.min(99, Math.floor((rating - 890) / 30)));
}

const TURN_DEADLINE_STORAGE_KEY = 'playcircle_pool_turn_deadline_v1';

export interface StoredTurnDeadline {
  matchId: string;
  turnNumber: number;
  currentPlayer: 0 | 1;
  turnExpiresAt: number;
}

/**
 * Persist the active turn's authoritative expiry timestamp so a browser refresh
 * cannot reset the 60-second shot clock back to full time.
 */
export function persistLocalTurnDeadline(state: MatchState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (state.winner !== null || state.phase === 'finished' || state.turnExpiresAt === null) {
      localStorage.removeItem(TURN_DEADLINE_STORAGE_KEY);
      return;
    }
    const payload: StoredTurnDeadline = {
      matchId: state.matchId,
      turnNumber: state.turnNumber,
      currentPlayer: state.currentPlayer,
      turnExpiresAt: state.turnExpiresAt,
    };
    localStorage.setItem(TURN_DEADLINE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota or sandbox restriction errors
  }
}

export function restoreLocalTurnDeadline(
  state: MatchState,
  nowMs = Date.now(),
): MatchState {
  if (typeof localStorage === 'undefined') return state;
  try {
    const raw = localStorage.getItem(TURN_DEADLINE_STORAGE_KEY);
    if (!raw) return state;
    const parsed = JSON.parse(raw) as Partial<StoredTurnDeadline>;
    if (
      parsed.matchId !== state.matchId ||
      parsed.turnNumber !== state.turnNumber ||
      parsed.currentPlayer !== state.currentPlayer ||
      typeof parsed.turnExpiresAt !== 'number' ||
      !Number.isFinite(parsed.turnExpiresAt)
    ) {
      return state;
    }
    const clampedExpiry = Math.min(
      nowMs + (state.turnDurationMs || TURN_DURATION_MS),
      parsed.turnExpiresAt,
    );
    const remaining = Math.max(0, clampedExpiry - nowMs);
    return {
      ...state,
      turnExpiresAt: clampedExpiry,
      turnRemainingMs: remaining,
    };
  } catch {
    return state;
  }
}

export function clearLocalTurnDeadline(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(TURN_DEADLINE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

