import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_NAV_STATE,
  buildPendingMatchConfig,
  canTransition,
  computePlayerProgression,
  formatDuration,
  getBackTarget,
  isMatchSceneVisible,
  transitionNav,
} from './navigation';
import { DEFAULT_STATS } from './services';

test('MATCH_COMPLETE exits cleanly to MAIN_LOBBY with zero stale session or AI modal', () => {
  const pending = buildPendingMatchConfig({
    mode: 'ai',
    aiDifficulty: 'hard',
    tableSkinId: 'tournament_emerald',
    fromScreen: 'AI_DIFFICULTY_SELECTION',
  });
  let state = INITIAL_NAV_STATE;
  state = transitionNav(state, 'AI_DIFFICULTY_SELECTION');
  state = transitionNav(state, 'VS_INTRO', { pendingMatch: pending });
  state = transitionNav(state, 'MATCH_LOADING');
  state = transitionNav(state, 'ACTIVE_MATCH');
  state = transitionNav(state, 'MATCH_COMPLETE');

  assert.equal(state.current, 'MATCH_COMPLETE');
  assert.equal(isMatchSceneVisible(state.current), false);
  // Must NOT jump directly from MATCH_COMPLETE to AI_DIFFICULTY_SELECTION or ACTIVE_MATCH
  assert.equal(canTransition('MATCH_COMPLETE', 'AI_DIFFICULTY_SELECTION'), false);
  assert.equal(canTransition('MATCH_COMPLETE', 'ACTIVE_MATCH'), false);

  const exited = transitionNav(state, 'MAIN_LOBBY');
  assert.equal(exited.current, 'MAIN_LOBBY');
  assert.equal(exited.pendingMatch, null);
  assert.equal(exited.activeSessionId, null);
  assert.equal(exited.drawerTab, null);
  assert.equal(isMatchSceneVisible(exited.current), false);
});

test('Play Again creates a fresh session through VS_INTRO and MATCH_LOADING', () => {
  const first = buildPendingMatchConfig({
    mode: 'ai',
    aiDifficulty: 'medium',
    tableSkinId: 'tournament_emerald',
    fromScreen: 'AI_DIFFICULTY_SELECTION',
  });
  const second = buildPendingMatchConfig({
    mode: 'ai',
    aiDifficulty: 'medium',
    tableSkinId: 'tournament_emerald',
    fromScreen: 'MAIN_LOBBY',
  });
  assert.notEqual(first.sessionId, second.sessionId);

  let state = transitionNav(INITIAL_NAV_STATE, 'VS_INTRO', { pendingMatch: first });
  state = transitionNav(state, 'MATCH_LOADING');
  state = transitionNav(state, 'ACTIVE_MATCH');
  state = transitionNav(state, 'MATCH_COMPLETE');
  assert.equal(state.activeSessionId, first.sessionId);

  state = transitionNav(state, 'VS_INTRO', { pendingMatch: second });
  state = transitionNav(state, 'MATCH_LOADING');
  assert.equal(state.activeSessionId, second.sessionId);
  assert.notEqual(state.activeSessionId, first.sessionId);
});

test('Duplicate tap debounce ignores rapid back-to-back forward transitions', () => {
  let state = transitionNav(INITIAL_NAV_STATE, 'MODE_SELECTION', { now: 1000, debounceMs: 250 });
  assert.equal(state.current, 'MODE_SELECTION');

  const blocked = transitionNav(state, 'AI_DIFFICULTY_SELECTION', { now: 1100, debounceMs: 250 });
  assert.equal(blocked.current, 'MODE_SELECTION');

  // Exiting to MAIN_LOBBY is always permitted immediately
  const lobby = transitionNav(state, 'MAIN_LOBBY', { now: 1100, debounceMs: 250 });
  assert.equal(lobby.current, 'MAIN_LOBBY');
});

test('Back button mapping never revives completed dead match', () => {
  assert.equal(getBackTarget({ ...INITIAL_NAV_STATE, current: 'MATCH_COMPLETE' }), 'MAIN_LOBBY');
  assert.equal(getBackTarget({ ...INITIAL_NAV_STATE, current: 'MODE_SELECTION' }), 'MAIN_LOBBY');
  assert.equal(getBackTarget({ ...INITIAL_NAV_STATE, current: 'AI_DIFFICULTY_SELECTION' }), 'MAIN_LOBBY');
  assert.equal(getBackTarget({ ...INITIAL_NAV_STATE, current: 'ACTIVE_MATCH' }), 'MATCH_PAUSED');
  assert.equal(getBackTarget({ ...INITIAL_NAV_STATE, current: 'MAIN_LOBBY' }), null);
  assert.equal(
    getBackTarget({ ...INITIAL_NAV_STATE, current: 'MATCHMAKING', previous: 'MODE_SELECTION' }),
    'MODE_SELECTION',
  );
});

test('Player progression derives honestly from persisted stats', () => {
  const fresh = computePlayerProgression(DEFAULT_STATS);
  assert.equal(fresh.level, 1);
  assert.equal(fresh.totalMatches, 0);
  assert.equal(fresh.winRatePct, 0);

  const afterMatches = computePlayerProgression({
    ...DEFAULT_STATS,
    aiMatchesPlayed: 4,
    aiWins: 3,
    aiLosses: 1,
    realMatchesPlayed: 2,
    realWins: 2,
  });
  assert.equal(afterMatches.totalMatches, 6);
  assert.equal(afterMatches.totalWins, 5);
  assert.equal(afterMatches.level, 2);
  assert.equal(afterMatches.winRatePct, 83);
  assert.equal(formatDuration(125), '2:05');
});
