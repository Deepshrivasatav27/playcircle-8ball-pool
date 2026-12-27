import test from 'node:test';
import assert from 'node:assert/strict';
import {
  confirmCueBallPlacement,
  createInitialMatch,
  createStandardRack,
  evaluateShotRules,
  placeCueBall,
  resetCuePlacement,
  updateCueBallPreview,
  validateShotCommand,
} from './rules';
import type { ShotResult } from './types';

function makeMockShotResult(
  matchBalls: ReturnType<typeof createStandardRack>,
  overrides: Partial<ShotResult>,
): ShotResult {
  return {
    balls: matchBalls.map((b) => ({ ...b })),
    events: [],
    firstContactBallId: 1,
    pocketedIds: [],
    cueScratched: false,
    cushionContactsAfterFirstHit: 1,
    breakRailHitBallIds: [1, 2, 3, 4],
    settled: true,
    duration: 2.0,
    ...overrides,
  };
}

test('standard rack contains all 16 balls with 8-ball in center', () => {
  const rack = createStandardRack();
  assert.equal(rack.length, 16);
  const ids = new Set(rack.map((b) => b.id));
  assert.equal(ids.size, 16);
  for (let id = 0; id <= 15; id++) assert.ok(ids.has(id));
  const ball8 = rack.find((b) => b.id === 8)!;
  assert.equal(ball8.z, 0, '8-ball must sit on exact center Z line');
});

test('illegal break triggers foul and ball-in-hand behind head string', () => {
  const match = createInitialMatch({ mode: 'ai', aiDifficulty: 'easy' });
  const shot = makeMockShotResult(match.balls, {
    breakRailHitBallIds: [1, 2], // < 4 rails
    pocketedIds: [],
  });
  const evalRes = evaluateShotRules(match, shot, 'cmd_1');
  assert.equal(evalRes.foul, true);
  assert.equal(evalRes.switchedTurn, true);
  assert.equal(evalRes.nextState.ballInHand, true);
  assert.equal(evalRes.nextState.ballInHandKitchenOnly, true);
  assert.equal(evalRes.nextState.currentPlayer, 1);

  // Confirm legal placement behind head string works and illegal placement fails
  const illegal = placeCueBall(evalRes.nextState, 0.3, 0);
  assert.equal(illegal.ok, false);
  const legal = placeCueBall(evalRes.nextState, -0.9, 0.1);
  assert.equal(legal.ok, true);
  assert.equal(legal.state.phase, 'aiming');
});

test('open table assigns solids/stripes on first legal non-break pocket', () => {
  let match = createInitialMatch({ mode: 'local' });
  match = { ...match, isBreakShot: false, openTable: true };

  const balls = match.balls.map((b) => (b.id === 10 ? { ...b, pocketed: true } : b));
  const shot = makeMockShotResult(balls, { firstContactBallId: 10, pocketedIds: [10] });
  const evalRes = evaluateShotRules(match, shot, 'cmd_2');

  assert.equal(evalRes.foul, false);
  assert.equal(evalRes.assignedGroup, 'stripes');
  assert.equal(evalRes.switchedTurn, false);
  assert.equal(evalRes.nextState.players[0].group, 'stripes');
  assert.equal(evalRes.nextState.players[1].group, 'solids');
  assert.equal(evalRes.nextState.openTable, false);
});

test('hitting opponent ball first or no cushion contact triggers foul', () => {
  let match = createInitialMatch({ mode: 'local' });
  match = {
    ...match,
    isBreakShot: false,
    openTable: false,
    players: [
      { ...match.players[0], group: 'solids' },
      { ...match.players[1], group: 'stripes' },
    ],
  };

  // Wrong ball first
  const wrongFirst = evaluateShotRules(
    match,
    makeMockShotResult(match.balls, { firstContactBallId: 11, cushionContactsAfterFirstHit: 2 }),
  );
  assert.equal(wrongFirst.foul, true);
  assert.equal(wrongFirst.nextState.ballInHand, true);

  // No rail after legal contact
  const noRail = evaluateShotRules(
    match,
    makeMockShotResult(match.balls, { firstContactBallId: 2, cushionContactsAfterFirstHit: 0 }),
  );
  assert.equal(noRail.foul, true);
});

test('early 8-ball pocket loses match; legal 8-ball pocket after clearing group wins', () => {
  let match = createInitialMatch({ mode: 'local' });
  match = {
    ...match,
    isBreakShot: false,
    openTable: false,
    players: [
      { ...match.players[0], group: 'solids' },
      { ...match.players[1], group: 'stripes' },
    ],
  };

  // Early 8-ball pocket while solids remain
  const earlyBalls = match.balls.map((b) => (b.id === 8 ? { ...b, pocketed: true } : b));
  const earlyRes = evaluateShotRules(
    match,
    makeMockShotResult(earlyBalls, { firstContactBallId: 8, pocketedIds: [8] }),
  );
  assert.equal(earlyRes.matchEnded, true);
  assert.equal(earlyRes.nextState.winner, 1);
  assert.equal(earlyRes.nextState.winReason, 'eight_ball_early_opponent');

  // Legal 8-ball pocket after all solids are pocketed
  const clearedBalls = match.balls.map((b) =>
    b.id >= 1 && b.id <= 7 ? { ...b, pocketed: true } : b,
  );
  const readyMatch = { ...match, balls: clearedBalls };
  const winBalls = clearedBalls.map((b) => (b.id === 8 ? { ...b, pocketed: true } : b));
  const winRes = evaluateShotRules(
    readyMatch,
    makeMockShotResult(winBalls, { firstContactBallId: 8, pocketedIds: [8] }),
  );
  assert.equal(winRes.matchEnded, true);
  assert.equal(winRes.nextState.winner, 0);
  assert.equal(winRes.nextState.winReason, 'eight_ball_legal');
});

test('scratch on 8-ball loses the match', () => {
  let match = createInitialMatch({ mode: 'local' });
  const clearedBalls = match.balls.map((b) =>
    b.id >= 1 && b.id <= 7 ? { ...b, pocketed: true } : b,
  );
  match = {
    ...match,
    isBreakShot: false,
    openTable: false,
    balls: clearedBalls,
    players: [
      { ...match.players[0], group: 'solids' },
      { ...match.players[1], group: 'stripes' },
    ],
  };
  const finalBalls = clearedBalls.map((b) =>
    b.id === 8 || b.id === 0 ? { ...b, pocketed: true } : b,
  );
  const res = evaluateShotRules(
    match,
    makeMockShotResult(finalBalls, { firstContactBallId: 8, pocketedIds: [8], cueScratched: true }),
  );
  assert.equal(res.matchEnded, true);
  assert.equal(res.nextState.winner, 1);
  assert.equal(res.nextState.winReason, 'eight_ball_scratch_opponent');
});

test('validateShotCommand rejects duplicate idempotent commands, wrong turn, and NaN power', () => {
  const match = createInitialMatch({ mode: 'local' });
  const validCmd = {
    commandId: 'c1',
    sequence: 1,
    playerIndex: 0 as const,
    angle: 0,
    power: 0.7,
    spin: { x: 0, y: 0 },
    timestamp: Date.now(),
  };
  assert.equal(validateShotCommand(match, validCmd).valid, true);
  assert.equal(validateShotCommand(match, { ...validCmd, playerIndex: 1 }).valid, false);
  assert.equal(validateShotCommand(match, { ...validCmd, power: 1.5 }).valid, false);
  assert.equal(validateShotCommand(match, { ...validCmd, power: Number.NaN }).valid, false);

  const after = { ...match, sequence: 1, processedCommandIds: ['c1'] };
  assert.equal(validateShotCommand(after, { ...validCmd, sequence: 2 }).valid, false);
});

test('CUE_BALL_PLACEMENT strictly forbids shooting until confirmed and clears foul text afterward', () => {
  const match = createInitialMatch({ mode: 'local' });
  assert.equal(match.gameplayPhase, 'BREAK_SETUP');

  // Trigger illegal break foul -> CUE_BALL_PLACEMENT
  const evalRes = evaluateShotRules(
    match,
    makeMockShotResult(match.balls, { breakRailHitBallIds: [1], pocketedIds: [] }),
    'cmd_break',
  );
  const placementState = evalRes.nextState;
  assert.equal(placementState.gameplayPhase, 'CUE_BALL_PLACEMENT');
  assert.equal(placementState.phase, 'ball_in_hand');
  assert.equal(placementState.ballInHand, true);
  assert.ok(placementState.lastFoul);

  // Attempt to shoot BEFORE confirming placement -> MUST BE REJECTED
  const illegalShoot = validateShotCommand(placementState, {
    commandId: 'c_early_shoot',
    sequence: placementState.sequence + 1,
    playerIndex: placementState.currentPlayer,
    angle: 0,
    power: 0.5,
    spin: { x: 0, y: 0 },
    timestamp: Date.now(),
  });
  assert.equal(illegalShoot.valid, false, 'Shooting must be forbidden during CUE_BALL_PLACEMENT');

  // Preview move stays in CUE_BALL_PLACEMENT
  const preview = updateCueBallPreview(placementState, -0.92, 0.12);
  assert.equal(preview.ok, true);
  assert.equal(preview.state.gameplayPhase, 'CUE_BALL_PLACEMENT');
  assert.equal(preview.state.ballInHand, true);

  // Reset helper moves to valid spot without exiting placement
  const reset = resetCuePlacement(preview.state);
  assert.equal(reset.gameplayPhase, 'CUE_BALL_PLACEMENT');

  // Confirm cleanly transitions to AIMING and clears ballInHand & lastFoul
  const confirmed = confirmCueBallPlacement(preview.state);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.state.gameplayPhase, 'AIMING');
  assert.equal(confirmed.state.phase, 'aiming');
  assert.equal(confirmed.state.ballInHand, false);
  assert.equal(confirmed.state.ballInHandKitchenOnly, false);
  assert.equal(confirmed.state.lastFoul, null);

  // Shooting is now allowed!
  const legalShoot = validateShotCommand(confirmed.state, {
    commandId: 'c_after_confirm',
    sequence: confirmed.state.sequence + 1,
    playerIndex: confirmed.state.currentPlayer,
    angle: 0,
    power: 0.5,
    spin: { x: 0, y: 0 },
    timestamp: Date.now(),
  });
  assert.equal(legalShoot.valid, true);
});

test('non-scratch illegal break auto-repositions cue ball into legal kitchen zone', () => {
  const match = createInitialMatch({ mode: 'local' });
  const ballsPastKitchen = match.balls.map((b) => (b.id === 0 ? { ...b, x: 0.15, z: 0.1 } : b));
  const evalRes = evaluateShotRules(
    match,
    makeMockShotResult(ballsPastKitchen, { breakRailHitBallIds: [1], pocketedIds: [] }),
    'cmd_break_past',
  );
  const cue = evalRes.nextState.balls.find((b) => b.id === 0)!;
  assert.ok(cue.x <= -0.635, `Expected cue ball repositioned inside kitchen (<= -0.635), got ${cue.x}`);
  assert.equal(confirmCueBallPlacement(evalRes.nextState).ok, true);
});

test('break shot pocketing a ball keeps table open and never assigns groups', () => {
  const match = createInitialMatch({ mode: 'local' });
  const balls = match.balls.map((b) => (b.id === 3 ? { ...b, pocketed: true } : b));
  const evalRes = evaluateShotRules(
    match,
    makeMockShotResult(balls, { firstContactBallId: 1, pocketedIds: [3], breakRailHitBallIds: [1, 2, 3, 4] }),
    'cmd_break_pot',
  );
  assert.equal(evalRes.foul, false);
  assert.equal(evalRes.assignedGroup, null);
  assert.equal(evalRes.nextState.openTable, true);
  assert.equal(evalRes.nextState.players[0].group, null);
  assert.equal(evalRes.nextState.players[1].group, null);
  assert.equal(evalRes.switchedTurn, false, 'Shooter continues after legal break pocket');
});

test('foul shot on open table never assigns solids or stripes', () => {
  let match = createInitialMatch({ mode: 'local' });
  match = { ...match, isBreakShot: false, openTable: true };
  const balls = match.balls.map((b) =>
    b.id === 4 || b.id === 0 ? { ...b, pocketed: true } : b,
  );
  const evalRes = evaluateShotRules(
    match,
    makeMockShotResult(balls, { firstContactBallId: 4, pocketedIds: [4], cueScratched: true }),
    'cmd_open_foul',
  );
  assert.equal(evalRes.foul, true);
  assert.equal(evalRes.assignedGroup, null);
  assert.equal(evalRes.nextState.openTable, true);
  assert.equal(evalRes.nextState.players[0].group, null);
  assert.equal(evalRes.nextState.players[1].group, null);
});

test('shooting 8-ball first while assigned group balls remain is a foul', () => {
  let match = createInitialMatch({ mode: 'local' });
  // Only 6 solids pocketed, ball #7 still on table
  const balls = match.balls.map((b) => (b.id >= 1 && b.id <= 6 ? { ...b, pocketed: true } : b));
  match = {
    ...match,
    isBreakShot: false,
    openTable: false,
    balls,
    players: [
      { ...match.players[0], group: 'solids' },
      { ...match.players[1], group: 'stripes' },
    ],
  };
  const evalRes = evaluateShotRules(
    match,
    makeMockShotResult(balls, { firstContactBallId: 8, pocketedIds: [], cushionContactsAfterFirstHit: 1 }),
    'cmd_early_eight_hit',
  );
  assert.equal(evalRes.foul, true);
  assert.equal(evalRes.nextState.ballInHand, true);
});

test('clearing the 7th assigned ball triggers 8 BALL — FINAL TARGET status', () => {
  let match = createInitialMatch({ mode: 'local' });
  // Leave only ball #7 remaining for solids
  const ballsBefore = match.balls.map((b) =>
    b.id >= 1 && b.id <= 6 ? { ...b, pocketed: true } : b,
  );
  match = {
    ...match,
    isBreakShot: false,
    openTable: false,
    balls: ballsBefore,
    players: [
      { ...match.players[0], group: 'solids' },
      { ...match.players[1], group: 'stripes' },
    ],
  };
  const ballsAfter = ballsBefore.map((b) => (b.id === 7 ? { ...b, pocketed: true } : b));
  const evalRes = evaluateShotRules(
    match,
    makeMockShotResult(ballsAfter, { firstContactBallId: 7, pocketedIds: [7] }),
    'cmd_clear_seventh',
  );
  assert.equal(evalRes.foul, false);
  assert.equal(evalRes.switchedTurn, false);
  assert.ok(
    evalRes.nextState.lastEventMessage.includes('8 BALL — FINAL TARGET'),
    `Expected 8 BALL — FINAL TARGET message, got: ${evalRes.nextState.lastEventMessage}`,
  );
});

test('pocketing a solid first assigns solids to shooter and stripes to opponent', () => {
  let match = createInitialMatch({ mode: 'local' });
  match = { ...match, isBreakShot: false, openTable: true };
  const balls = match.balls.map((b) => (b.id === 5 ? { ...b, pocketed: true } : b));
  const evalRes = evaluateShotRules(
    match,
    makeMockShotResult(balls, { firstContactBallId: 5, pocketedIds: [5] }),
    'cmd_solid_assign',
  );
  assert.equal(evalRes.assignedGroup, 'solids');
  assert.equal(evalRes.nextState.players[0].group, 'solids');
  assert.equal(evalRes.nextState.players[1].group, 'stripes');
  assert.equal(evalRes.nextState.openTable, false);
});


