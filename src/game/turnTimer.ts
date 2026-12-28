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
