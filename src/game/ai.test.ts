import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_PROFILES, POCKETS } from './constants';
import { chooseAIShot } from './ai';
import { executeShotDeterministic } from './physics';
import { createInitialMatch } from './rules';
import type { AIDifficulty } from './types';

const DIFFICULTIES: AIDifficulty[] = ['beginner', 'easy', 'medium', 'hard', 'expert'];

test('all five AI difficulties produce legal, bounded break shots', () => {
  const match = createInitialMatch({ mode: 'ai', aiDifficulty: 'medium' });
  for (const diff of DIFFICULTIES) {
    const plan = chooseAIShot(match, diff, 12345);
    assert.ok(Number.isFinite(plan.angle), `${diff} produced NaN angle`);
    assert.ok(plan.power >= 0.05 && plan.power <= 1.0, `${diff} power out of range`);
    assert.ok(Math.hypot(plan.spin.x, plan.spin.y) <= 1.05, `${diff} spin out of range`);
  }
});

test('expert AI executes cleaner straight pot than beginner AI', () => {
  // Clean straight-in shot on ball 3 into top-right pocket
  const pocket = POCKETS[2];
  let match = createInitialMatch({ mode: 'ai', aiDifficulty: 'expert' });
  match = {
    ...match,
    isBreakShot: false,
    openTable: false,
    players: [
      { ...match.players[0], group: 'solids' },
      { ...match.players[1], group: 'stripes' },
    ],
    balls: match.balls.map((b) => {
      if (b.id === 0) return { ...b, x: pocket.x - 0.52, z: pocket.z + 0.52 };
      if (b.id === 3) return { ...b, x: pocket.x - 0.22, z: pocket.z + 0.22 };
      if (b.id === 8) return { ...b, x: -0.6, z: -0.2 };
      if (b.id === 12) return { ...b, x: -0.4, z: 0.3 };
      return { ...b, pocketed: true };
    }),
  };

  const expertPlan = chooseAIShot(match, 'expert', 777);
  const expertResult = executeShotDeterministic(match.balls, {
    angle: expertPlan.angle,
    power: expertPlan.power,
    spin: expertPlan.spin,
  });

  assert.equal(expertResult.firstContactBallId, 3);
  assert.ok(expertResult.pocketedIds.includes(3), 'Expert AI should reliably sink straight-in corner pot');
  assert.ok(AI_PROFILES.expert.aimErrorRad < AI_PROFILES.beginner.aimErrorRad);
});

test('AI respects ball-in-hand placement legally without cheating', () => {
  let match = createInitialMatch({ mode: 'ai', aiDifficulty: 'hard' });
  match = {
    ...match,
    isBreakShot: false,
    ballInHand: true,
    ballInHandKitchenOnly: true,
  };
  const plan = chooseAIShot(match, 'hard', 999);
  assert.ok(plan.cuePlacement, 'AI must provide valid cue ball placement during ball-in-hand');
  assert.ok(plan.cuePlacement!.x <= -0.635, 'Kitchen ball-in-hand must stay behind head string');
});
