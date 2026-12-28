import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL_RADIUS, HALF_LENGTH, HALF_WIDTH, POCKETS } from './constants';
import {
  applyCueStrike,
  executeShotDeterministic,
  getCuePlacementViolation,
  isValidCuePlacement,
  powerToInitialSpeed,
  predictShotGuide,
} from './physics';
import { createStandardRack } from './rules';
import type { BallState } from './types';

function makeBall(id: number, x: number, z: number): BallState {
  return {
    id,
    x,
    z,
    vx: 0,
    vz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    pocketed: false,
    pocketIndex: null,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
  };
}

test('head-on ball-to-ball collision transfers forward momentum cleanly', () => {
  const balls = [makeBall(0, -0.4, 0), makeBall(1, 0.0, 0)];
  const res = executeShotDeterministic(balls, { angle: 0, power: 0.28, spin: { x: 0, y: 0 } });
  assert.equal(res.firstContactBallId, 1);
  assert.equal(res.settled, true);
  const ball1 = res.balls.find((b) => b.id === 1)!;
  const cue = res.balls.find((b) => b.id === 0)!;
  assert.ok(ball1.x > 0.2, `Expected ball 1 to move forward, got x=${ball1.x}`);
  assert.ok(ball1.x > cue.x, 'Object ball must travel past cue ball after straight impact');
});

test('cushion rebound reverses normal velocity and honors English sidespin', () => {
  // Position at x = 0.45 away from center side pocket mouth (x = 0)
  const noSpinBalls = [makeBall(0, 0.45, 0)];
  const rightSpinBalls = [makeBall(0, 0.45, 0)];

  const resNeutral = executeShotDeterministic(noSpinBalls, {
    angle: -Math.PI / 2, // Straight into top cushion (-Z)
    power: 0.42,
    spin: { x: 0, y: 0 },
  });
  const resEnglish = executeShotDeterministic(rightSpinBalls, {
    angle: -Math.PI / 2,
    power: 0.42,
    spin: { x: 0.9, y: 0 },
  });

  const cNeutral = resNeutral.balls[0];
  const cEnglish = resEnglish.balls[0];
  assert.ok(resNeutral.events.some((e) => e.type === 'cushion'), 'Should register cushion contact');
  assert.ok(
    Math.abs(cEnglish.x - cNeutral.x) > 0.03,
    `Expected sidespin deflection > 0.03m, got ${Math.abs(cEnglish.x - cNeutral.x)}`,
  );
});

test('topspin follows further than backspin after head-on collision', () => {
  const base = [makeBall(0, -0.45, 0), makeBall(2, 0, 0)];
  const follow = executeShotDeterministic(base, { angle: 0, power: 0.32, spin: { x: 0, y: 0.9 } });
  const draw = executeShotDeterministic(base, { angle: 0, power: 0.32, spin: { x: 0, y: -0.9 } });

  const cueFollowX = follow.balls.find((b) => b.id === 0)!.x;
  const cueDrawX = draw.balls.find((b) => b.id === 0)!.x;
  assert.ok(
    cueFollowX > cueDrawX + 0.15,
    `Expected follow (${cueFollowX}) well ahead of draw (${cueDrawX})`,
  );
});

test('pocket detection captures object ball and cue scratch accurately', () => {
  const corner = POCKETS[2]; // Top-Right
  const balls = [
    makeBall(0, corner.x - 0.35, corner.z + 0.35),
    makeBall(3, corner.x - 0.14, corner.z + 0.14),
  ];
  const angle = Math.atan2(balls[1].z - balls[0].z, balls[1].x - balls[0].x);
  const res = executeShotDeterministic(balls, { angle, power: 0.72, spin: { x: 0, y: 0.4 } });

  assert.ok(res.pocketedIds.includes(3), 'Ball 3 should be pocketed in top-right corner');
  assert.equal(res.balls.find((b) => b.id === 3)!.pocketed, true);
});

test('deterministic break shot yields identical final positions on replay', () => {
  const rack = createStandardRack();
  const cmd = { angle: -0.028, power: 0.95, spin: { x: 0, y: -0.15 } };
  const runA = executeShotDeterministic(rack, cmd);
  const runB = executeShotDeterministic(rack, cmd);

  assert.equal(runA.firstContactBallId, runB.firstContactBallId);
  assert.deepEqual(runA.pocketedIds, runB.pocketedIds);
  for (let i = 0; i < runA.balls.length; i++) {
    assert.equal(runA.balls[i].x, runB.balls[i].x);
    assert.equal(runA.balls[i].z, runB.balls[i].z);
  }
  assert.ok(runA.breakRailHitBallIds.length >= 4, `Expected >= 4 rail hits on strong break, got ${runA.breakRailHitBallIds.length}`);
});

test('predictShotGuide finds target ball and cue placement enforces bounds and pockets', () => {
  const rack = createStandardRack();
  const guide = predictShotGuide(rack, 0);
  assert.ok(guide !== null);
  assert.equal(guide!.targetBallId, 1);

  assert.equal(isValidCuePlacement(rack, -HALF_LENGTH + BALL_RADIUS * 2, 0, true, -0.635), true);
  assert.equal(isValidCuePlacement(rack, 0.2, 0, true, -0.635), false); // outside kitchen
  assert.equal(getCuePlacementViolation(rack, 0.2, 0, true, -0.635), 'kitchen');
  assert.equal(isValidCuePlacement(rack, 0.635, 0, false, -0.635), false); // overlaps rack
  assert.equal(getCuePlacementViolation(rack, 0.635, 0, false, -0.635), 'ball');
  assert.equal(isValidCuePlacement(rack, 0, HALF_WIDTH + 0.1, false, -0.635), false); // out of bounds
  assert.equal(getCuePlacementViolation(rack, 0, HALF_WIDTH + 0.1, false, -0.635), 'bounds');

  // Pocket capture zone rejection (near top-left corner pocket)
  const corner = POCKETS[0];
  const nearCornerX = corner.x + 0.055;
  const nearCornerZ = corner.z + 0.055;
  assert.equal(getCuePlacementViolation([makeBall(0, 0, 0)], nearCornerX, nearCornerZ, false, -0.635), 'pocket');
});

test('predictShotGuide clips strictly at obstructing balls and matches physics first contact', () => {
  const balls = [
    makeBall(0, -0.6, 0),
    makeBall(1, -0.1, 0), // obstructing ball
    makeBall(2, 0.35, 0), // ball behind obstructing ball
  ];
  const guide = predictShotGuide(balls, 0, 3.0);
  assert.ok(guide);
  assert.equal(guide!.targetBallId, 1, 'Guideline must hit closest obstructing ball, never pierce through');
  assert.ok(guide!.hitX <= -0.1 - BALL_RADIUS * 1.9, 'Ghost ball center must stop before obstructing ball surface');
  assert.ok(guide!.targetEndX <= 0.35 - BALL_RADIUS * 1.9, 'Target path must clip at ball behind it');

  const sim = executeShotDeterministic(balls, { angle: 0, power: 0.45, spin: { x: 0, y: 0 } });
  assert.equal(sim.firstContactBallId, guide!.targetBallId, 'Preview & real physics must agree on first contact');
});

test('predictShotGuide rebound matches cushion normal and spin direction', () => {
  const balls = [makeBall(0, 0.45, 0)];
  const neutral = predictShotGuide(balls, -Math.PI / 2, 3.0, { x: 0, y: 0 });
  const rightSpin = predictShotGuide(balls, -Math.PI / 2, 3.0, { x: 0.9, y: 0 });
  assert.ok(neutral && neutral.hitCushion);
  assert.ok(rightSpin && rightSpin.hitCushion);
  assert.ok(neutral.deflectDirZ > 0.9, 'Straight rail hit must rebound straight back into table (+Z)');
  assert.ok(Math.abs(rightSpin.deflectDirX) > 0.05, 'English sidespin must angle cushion rebound preview');
});

test('powerToInitialSpeed matches applyCueStrike applied velocity exactly', () => {
  const balls = [makeBall(0, -0.5, 0)];
  const power = 0.63;
  const angle = 0.31;
  applyCueStrike(balls, { angle, power, spin: { x: 0, y: 0 } });
  const actualSpeed = Math.hypot(balls[0].vx, balls[0].vz);
  assert.ok(Math.abs(actualSpeed - powerToInitialSpeed(power)) < 1e-9);
});

test('predictShotGuide reaches nearby and opposite-end distant target balls accurately', () => {
  const near = [makeBall(0, -0.5, 0), makeBall(1, -0.35, 0)];
  const gNear = predictShotGuide(near, 0);
  assert.ok(gNear && gNear.targetBallId === 1);
  assert.ok(Math.abs(gNear.distance - (0.15 - BALL_RADIUS * 2)) < 0.002);

  const far = [makeBall(0, -HALF_LENGTH + 0.12, 0), makeBall(2, HALF_LENGTH - 0.12, 0)];
  const gFar = predictShotGuide(far, 0);
  assert.ok(gFar && gFar.targetBallId === 2, 'Primary line must reach ball at opposite end of table');
  assert.ok(gFar.distance > 2.1, `Expected distance > 2.1m across table, got ${gFar.distance}`);
  assert.ok(Math.abs(gFar.hitX - (HALF_LENGTH - 0.12 - BALL_RADIUS * 2)) < 0.002);
});

test('predictShotGuide handles balls near all four cushions without extending outside table', () => {
  const railInset = BALL_RADIUS + 0.005;
  const cases = [
    { name: 'right', ball: makeBall(1, HALF_LENGTH - railInset, 0.2), angle: 0 },
    { name: 'left', ball: makeBall(2, -HALF_LENGTH + railInset, -0.2), angle: Math.PI },
    { name: 'bottom', ball: makeBall(3, 0.4, HALF_WIDTH - railInset), angle: Math.PI / 2 },
    { name: 'top', ball: makeBall(4, -0.4, -HALF_WIDTH + railInset), angle: -Math.PI / 2 },
  ];

  for (const c of cases) {
    const cue = c.name === 'right' || c.name === 'left' ? makeBall(0, 0, c.ball.z) : makeBall(0, c.ball.x, 0);
    const guide = predictShotGuide([cue, c.ball], c.angle);
    assert.ok(guide, `Expected guide for ${c.name} cushion ball`);
    assert.equal(guide!.targetBallId, c.ball.id, `Expected to hit ${c.name} cushion ball`);
    assert.ok(Math.abs(guide!.hitX) <= HALF_LENGTH - BALL_RADIUS + 0.001);
    assert.ok(Math.abs(guide!.hitZ) <= HALF_WIDTH - BALL_RADIUS + 0.001);
  }
});

test('predictShotGuide never extends past playable table bounds when aiming near pocket jaws', () => {
  const cue = makeBall(0, 0, 0);
  // Sweep across 360 angles including all 6 pocket jaws and corner approaches
  for (let i = 0; i < 360; i++) {
    const angle = (i * Math.PI) / 180;
    const guide = predictShotGuide([cue], angle);
    assert.ok(guide);
    if (guide!.hitPocketIndex === null) {
      assert.ok(
        Math.abs(guide!.hitX) <= HALF_LENGTH - BALL_RADIUS + 0.002 &&
          Math.abs(guide!.hitZ) <= HALF_WIDTH - BALL_RADIUS + 0.002,
        `Aim line escaped table at angle=${i}°: (${guide!.hitX}, ${guide!.hitZ})`,
      );
    }
  }
});

test('predictShotGuide target trajectory matches actual cut-shot collision direction', () => {
  const balls = [
    makeBall(0, -0.5, 0),
    makeBall(5, 0.05, BALL_RADIUS * 0.9), // angled cut shot
    makeBall(6, 0.65, 0.02),
  ];
  const guide = predictShotGuide(balls, 0);
  assert.ok(guide && guide.targetBallId === 5);

  const sim = executeShotDeterministic(balls, { angle: 0, power: 0.42, spin: { x: 0, y: 0 } });
  assert.equal(sim.firstContactBallId, 5);
  const moved5 = sim.balls.find((b) => b.id === 5)!;
  const moveDx = moved5.x - 0.05;
  const moveDz = moved5.z - BALL_RADIUS * 0.9;
  const moveLen = Math.hypot(moveDx, moveDz);
  assert.ok(moveLen > 0.05, 'Target ball should move appreciably after cut shot');
  const dot = (moveDx / moveLen) * guide!.targetDirX + (moveDz / moveLen) * guide!.targetDirZ;
  assert.ok(dot > 0.96, `Predicted target dir must align with real impact dir (dot=${dot})`);
});
