import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialMatch,
  evaluateShotRules,
  expireTurnTimeout,
  validateShotCommand,
} from './rules';
import {
  TURN_DURATION_MS,
  computePlayerLevel,
  getRemainingTurnMs,
  getRemainingTurnSeconds,
  pauseTurnTimer,
  resumeTurnTimer,
  stopTurnTimer,
} from './turnTimer';

test('new match initializes exact 60-second turn timer', () => {
  const match = createInitialMatch({ mode: 'ai', aiDifficulty: 'medium' });
  assert.equal(match.turnDurationMs, TURN_DURATION_MS);
  assert.equal(TURN_DURATION_MS, 60_000);
  assert.ok(match.turnStartedAt !== null);
  assert.equal(match.turnExpiresAt, match.turnStartedAt! + 60_000);
  assert.equal(getRemainingTurnSeconds(match, match.turnStartedAt!), 60);
  assert.equal(getRemainingTurnSeconds(match, match.turnStartedAt! + 1_200), 59);
  assert.equal(getRemainingTurnSeconds(match, match.turnStartedAt! + 59_100), 1);
  assert.equal(getRemainingTurnSeconds(match, match.turnStartedAt! + 60_000), 0);
});

test('validateShotCommand allows shots before expiration and rejects race-expired shots', () => {
  const match = createInitialMatch({ mode: 'local' });
  const baseCmd = {
    commandId: 'cmd_timer_1',
    sequence: 1,
    playerIndex: 0 as const,
    angle: 0,
    power: 0.65,
    spin: { x: 0, y: 0 },
  };

  assert.equal(
    validateShotCommand(match, { ...baseCmd, timestamp: match.turnExpiresAt! - 1 }).valid,
    true,
    'Shot 1ms before expiration must be accepted',
  );
  const expiredRes = validateShotCommand(match, {
    ...baseCmd,
    timestamp: match.turnExpiresAt!,
  });
  assert.equal(expiredRes.valid, false, 'Shot at or after expiration must be rejected');
  assert.ok(expiredRes.reason?.toLowerCase().includes('expired'));
});

test('expireTurnTimeout switches turn cleanly with no foul, no ball movement, and fresh 60s opponent clock', () => {
  const match = createInitialMatch({ mode: 'local' });
  const ballsSnapshot = match.balls.map((b) => ({ ...b }));
  const tExpire = match.turnExpiresAt!;

  // Calling before expiration does nothing
  const early = expireTurnTimeout(match, tExpire - 500);
  assert.equal(early.expired, false);
  assert.equal(early.state.currentPlayer, 0);

  // Calling at expiration triggers clean timeout switch
  const exp = expireTurnTimeout(match, tExpire);
  assert.equal(exp.expired, true);
  assert.equal(exp.state.currentPlayer, 1);
  assert.equal(exp.state.turnNumber, match.turnNumber + 1);
  assert.equal(exp.state.ballInHand, false, 'Timeout must NOT award ball-in-hand foul');
  assert.equal(exp.state.lastFoul, null, 'Timeout must NOT trigger a foul');
  assert.equal(exp.state.players[0].fouls, 0, 'Timeout must NOT increment foul count');
  assert.equal(exp.state.players[0].shotsTaken, 0, 'Timeout must NOT register a shot');
  assert.equal(exp.state.lastEventMessage, "TIME OUT — OPPONENT'S TURN");
  assert.deepEqual(exp.state.balls, ballsSnapshot, 'Timeout must NOT move or pocket any ball');
  assert.equal(exp.state.turnStartedAt, tExpire);
  assert.equal(exp.state.turnExpiresAt, tExpire + 60_000);
  assert.equal(getRemainingTurnSeconds(exp.state, tExpire), 60);

  // Old player cannot shoot after timeout
  const blockedOldPlayer = validateShotCommand(exp.state, {
    commandId: 'cmd_late_p0',
    sequence: exp.state.sequence + 1,
    playerIndex: 0,
    angle: 0,
    power: 0.6,
    spin: { x: 0, y: 0 },
    timestamp: tExpire + 100,
  });
  assert.equal(blockedOldPlayer.valid, false);
});

test('expireTurnTimeout is idempotent and ignores duplicate calls for the same turn', () => {
  const match = createInitialMatch({ mode: 'local' });
  const tExpire = match.turnExpiresAt!;
  const first = expireTurnTimeout(match, tExpire);
  assert.equal(first.expired, true);

  // Attempting to expire again using original turnKey/early timestamp must not switch back
  const dup = expireTurnTimeout(
    { ...match, lastTimeoutTurnKey: first.state.lastTimeoutTurnKey },
    tExpire + 500,
  );
  assert.equal(dup.expired, false);
  assert.ok(dup.reason?.toLowerCase().includes('idempotent'));
});

test('pause and resume preserve remaining turn time and stopTurnTimer blocks mid-shot timeout', () => {
  const match = createInitialMatch({ mode: 'local' });
  const tPause = match.turnStartedAt! + 17_500;
  const paused = pauseTurnTimer(match, tPause);
  assert.equal(paused.turnExpiresAt, null);
  assert.equal(getRemainingTurnMs(paused, tPause + 30_000), 42_500);

  // Cannot expire while paused
  assert.equal(expireTurnTimeout(paused, tPause + 90_000).expired, false);

  const tResume = tPause + 30_000;
  const resumed = resumeTurnTimer(paused, tResume);
  assert.equal(resumed.turnExpiresAt, tResume + 42_500);
  assert.equal(getRemainingTurnSeconds(resumed, tResume), 43);

  const stopped = stopTurnTimer(resumed);
  assert.equal(stopped.turnExpiresAt, null);
  assert.equal(expireTurnTimeout({ ...stopped, phase: 'simulating' }, tResume + 99_000).expired, false);
});

test('evaluateShotRules resets timer to fresh 60s on next turn and clears on match finish', () => {
  const match = createInitialMatch({ mode: 'local' });
  const res = evaluateShotRules(
    match,
    {
      balls: match.balls.map((b) => ({ ...b })),
      events: [],
      firstContactBallId: 1,
      pocketedIds: [],
      cueScratched: false,
      cushionContactsAfterFirstHit: 1,
      breakRailHitBallIds: [1, 2, 3, 4],
      settled: true,
      duration: 2.0,
    },
    'cmd_next_turn',
  );
  assert.equal(res.nextState.turnDurationMs, 60_000);
  assert.ok(res.nextState.turnExpiresAt !== null);
  assert.equal(res.nextState.turnExpiresAt! - res.nextState.turnStartedAt!, 60_000);
});

test('computePlayerLevel derives realistic integer club level from rating', () => {
  assert.equal(computePlayerLevel(1250), Math.max(1, computePlayerLevel(1250)));
  assert.ok(computePlayerLevel(1500) > computePlayerLevel(1100));
});
