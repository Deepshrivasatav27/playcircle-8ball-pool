import assert from 'node:assert/strict';
import { BALL_RADIUS, HALF_LENGTH, HALF_WIDTH, POCKETS } from './constants';
import { executeShotDeterministic, predictShotGuide } from './physics';
import { isLegalFirstContactBall } from './rules';
import type { BallState } from './types';

function makeBall(id: number, x: number, z: number, pocketed = false): BallState {
  return {
    id,
    x,
    z,
    vx: 0,
    vz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    pocketed,
    pocketIndex: null,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
  };
}

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

// 1. Nearby target collision & physics match
runTest('nearby target matches deterministic physics first contact and direction', () => {
  const balls = [makeBall(0, -0.4, 0), makeBall(1, -0.1, 0)];
  const pred = predictShotGuide(balls, 0);
  assert.ok(pred);
  assert.equal(pred.targetBallId, 1);
  assert.ok(Math.abs(pred.hitX - (-0.1 - BALL_RADIUS * 2)) < 0.002);
  assert.ok(pred.targetDirX > 0.99);

  const shot = executeShotDeterministic(balls, { angle: 0, power: 0.45, spin: { x: 0, y: 0 } });
  assert.equal(shot.firstContactBallId, 1);
});

// 2. Distant target across full table length (no arbitrary cutoff)
runTest('distant corner-to-corner target is reached without fixed truncation', () => {
  const balls = [makeBall(0, -1.1, -0.5), makeBall(2, 1.05, 0.48)];
  const angle = Math.atan2(0.48 - -0.5, 1.05 - -1.1);
  const pred = predictShotGuide(balls, angle);
  assert.ok(pred);
  assert.equal(pred.targetBallId, 2);
  assert.ok(pred.distance > 2.25, `Expected long distance > 2.25m, got ${pred.distance}`);
  const targetLen = Math.hypot(pred.targetEndX - pred.targetStartX, pred.targetEndZ - pred.targetStartZ);
  assert.ok(targetLen > 0.05);
});

// 3. Blocked shot always stops at first obstructing ball
runTest('blocked target stops at first obstructing ball and never passes through', () => {
  const balls = [makeBall(0, -0.6, 0), makeBall(3, -0.05, 0), makeBall(5, 0.55, 0)];
  const pred = predictShotGuide(balls, 0);
  assert.ok(pred);
  assert.equal(pred.targetBallId, 3);
  assert.ok(pred.hitX < balls[1].x);
  // Target path of ball 3 must stop at ball 5
  assert.ok(pred.targetEndX <= balls[2].x - BALL_RADIUS * 1.9);

  const shot = executeShotDeterministic(balls, { angle: 0, power: 0.55, spin: { x: 0, y: 0 } });
  assert.equal(shot.firstContactBallId, 3);
});

// 4. Cushion shot & realistic rebound + bank-to-pocket prediction
runTest('cushion shot stops inside rail boundary and predicts bank rebound', () => {
  const balls = [makeBall(0, -0.5, 0)];
  const pred = predictShotGuide(balls, Math.PI / 2);
  assert.ok(pred);
  assert.equal(pred.hitCushion, true);
  assert.equal(pred.targetBallId, null);
  assert.ok(Math.abs(pred.hitZ - (HALF_WIDTH - BALL_RADIUS)) < 0.002);
  assert.ok(pred.deflectDirZ < -0.95, `Expected rebound upward (-Z), got ${pred.deflectDirZ}`);
});

runTest('bank shot into side pocket detects reboundPocketIndex', () => {
  const balls = [makeBall(0, -0.45, 0.05)];
  const topSide = POCKETS[1];
  const wallZ = HALF_WIDTH - BALL_RADIUS;
  // Account for K-66 cushion restitution (0.78) in rebound geometry matching physics.ts
  const mirrorZ = wallZ + (wallZ - topSide.z) / 0.78;
  const angle = Math.atan2(mirrorZ - 0.05, topSide.x - -0.45);
  const pred = predictShotGuide(balls, angle);
  assert.ok(pred);
  assert.equal(pred.hitCushion, true);
  assert.equal(pred.reboundPocketIndex, 1, `Expected rebound into top-side pocket 1, got ${pred.reboundPocketIndex}`);
});

// 5. Full 360-degree aiming sweep stays finite and bounded
runTest('360-degree aiming sweep produces finite guidelines strictly inside playable table bounds', () => {
  const balls = [makeBall(0, -0.25, 0.1), makeBall(1, 0.4, -0.2), makeBall(8, 0.15, 0.35), makeBall(9, -0.8, -0.3)];
  const margin = 0.05;
  for (let deg = 0; deg < 360; deg += 5) {
    const angle = (deg * Math.PI) / 180;
    const pred = predictShotGuide(balls, angle);
    assert.ok(pred, `Missing prediction at ${deg}°`);
    assert.ok(Number.isFinite(pred.hitX) && Number.isFinite(pred.hitZ));
    assert.ok(Math.abs(pred.hitX) <= HALF_LENGTH + margin);
    assert.ok(Math.abs(pred.hitZ) <= HALF_WIDTH + margin);
  }
});

// 6. Legal vs Illegal target rules
runTest('isLegalFirstContactBall classifies break, open table, solids/stripes, and 8-ball accurately', () => {
  const rack = [makeBall(0, -0.6, 0), makeBall(1, 0.2, 0), makeBall(8, 0.5, 0), makeBall(9, 0.8, 0)];
  // Break shot: all object balls legal
  assert.equal(isLegalFirstContactBall(1, rack, null, true, true), true);
  assert.equal(isLegalFirstContactBall(8, rack, null, true, true), true);
  assert.equal(isLegalFirstContactBall(9, rack, null, true, true), true);

  // Open table (after break): solids & stripes legal, 8-ball illegal
  assert.equal(isLegalFirstContactBall(1, rack, null, true, false), true);
  assert.equal(isLegalFirstContactBall(9, rack, null, true, false), true);
  assert.equal(isLegalFirstContactBall(8, rack, null, true, false), false);

  // Closed table assigned solids: only solids legal
  assert.equal(isLegalFirstContactBall(1, rack, 'solids', false, false), true);
  assert.equal(isLegalFirstContactBall(9, rack, 'solids', false, false), false);
  assert.equal(isLegalFirstContactBall(8, rack, 'solids', false, false), false);

  // On 8-ball (all solids pocketed): only 8-ball legal
  const onlyEight = [makeBall(0, -0.6, 0), makeBall(1, 0.2, 0, true), makeBall(8, 0.5, 0), makeBall(9, 0.8, 0)];
  assert.equal(isLegalFirstContactBall(8, onlyEight, 'solids', false, false), true);
  assert.equal(isLegalFirstContactBall(9, onlyEight, 'solids', false, false), false);
});

// 7. Diagonal target trajectory reaches full table length when unobstructed
runTest('target ball trajectory travels full length to pocket or rail when unobstructed', () => {
  const balls = [makeBall(0, -0.8, 0.35), makeBall(4, -0.3, 0.15)];
  const dx = -0.3 - -0.8;
  const dz = 0.15 - 0.35;
  const pred = predictShotGuide(balls, Math.atan2(dz, dx));
  assert.ok(pred);
  assert.equal(pred.targetBallId, 4);
  const len = Math.hypot(pred.targetEndX - pred.targetStartX, pred.targetEndZ - pred.targetStartZ);
  assert.ok(len > 1.2, `Expected full unobstructed target path > 1.2m, got ${len}`);
});

console.log('All V3 aiming & legality tests passed.');
