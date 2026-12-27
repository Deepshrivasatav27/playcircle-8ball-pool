import {
  AI_PROFILES,
  BALL_RADIUS,
  HALF_LENGTH,
  HALF_WIDTH,
  HEAD_STRING_X,
  POCKETS,
} from './constants';
import { executeShotDeterministic, predictShotGuide } from './physics';
import {
  findSafeCueRespawnSpot,
  getBallGroup,
  isPlayerOnEightBall,
} from './rules';
import type {
  AIDifficulty,
  AIShotPlan,
  BallState,
  MatchState,
} from './types';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function getLegalTargetIds(state: MatchState): number[] {
  const player = state.players[state.currentPlayer];
  const active = state.balls.filter((b) => !b.pocketed && b.id !== 0);

  if (state.isBreakShot || state.openTable) {
    return active.filter((b) => b.id !== 8).map((b) => b.id);
  }
  if (isPlayerOnEightBall(state.balls, player.group)) {
    return active.filter((b) => b.id === 8).map((b) => b.id);
  }
  return active.filter((b) => getBallGroup(b.id) === player.group).map((b) => b.id);
}

/** Check if line segment AB is blocked by any other active ball */
function isPathClear(
  balls: BallState[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ignoreIds: number[],
  clearance = BALL_RADIUS * 2.08,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return true;
  const clearanceSq = clearance * clearance;

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed || ignoreIds.includes(b.id)) continue;

    const t = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.z - az) * dz) / lenSq));
    const px = ax + dx * t;
    const pz = az + dz * t;
    const distSq = (b.x - px) ** 2 + (b.z - pz) ** 2;
    if (distSq < clearanceSq) return false;
  }
  return true;
}

/**
 * Pure, fair AI shot planner for all 5 difficulty levels.
 * Never cheats: only selects legal aiming angle, power, spin, and (if ball-in-hand) cue placement,
 * verified against the same deterministic physics engine humans play on.
 */
export function chooseAIShot(
  state: MatchState,
  difficulty: AIDifficulty,
  seed?: number,
): AIShotPlan {
  const profile = AI_PROFILES[difficulty];
  const rand = seededRand(seed ?? (state.turnNumber * 997 + state.sequence * 131 + 42));

  const balls = state.balls;
  const cue = balls.find((b) => b.id === 0)!;

  // Handle AI ball-in-hand placement cleanly if active
  let cuePlacement: { x: number; z: number } | undefined;
  let workingCueX = cue.x;
  let workingCueZ = cue.z;

  if (state.ballInHand) {
    const legalIds = getLegalTargetIds(state);
    // Pick best placement straight behind a target ball toward a corner pocket on higher difficulties
    if (difficulty === 'hard' || difficulty === 'expert' || difficulty === 'medium') {
      const target = balls.find((b) => legalIds.includes(b.id) && !b.pocketed);
      if (target) {
        const bestPocket = POCKETS[target.x >= 0 ? 2 : 0];
        const px = bestPocket.x - target.x;
        const pz = bestPocket.z - target.z;
        const pLen = Math.hypot(px, pz) || 1;
        const idealX = target.x - (px / pLen) * 0.36;
        const idealZ = target.z - (pz / pLen) * 0.36;
        const maxX = state.ballInHandKitchenOnly ? HEAD_STRING_X : HALF_LENGTH - 0.08;
        if (
          idealX > -HALF_LENGTH + 0.08 &&
          idealX < maxX &&
          Math.abs(idealZ) < HALF_WIDTH - 0.08 &&
          isPathClear(balls, idealX, idealZ, target.x, target.z, [0, target.id])
        ) {
          cuePlacement = { x: idealX, z: idealZ };
          workingCueX = idealX;
          workingCueZ = idealZ;
        }
      }
    }
    if (!cuePlacement) {
      const safe = findSafeCueRespawnSpot(balls, state.ballInHandKitchenOnly);
      cuePlacement = safe;
      workingCueX = safe.x;
      workingCueZ = safe.z;
    }
  }

  // Opening break shot (slightly off-center produces realistic legal rack scatter)
  if (state.isBreakShot) {
    const baseBreakAngle = (rand() > 0.5 ? 1 : -1) * 0.026;
    const jitter = (rand() - 0.5) * profile.aimErrorRad * 0.45;
    return {
      angle: baseBreakAngle + jitter,
      power: 0.96 - rand() * 0.05,
      spin: { x: 0, y: profile.useSpin ? -0.18 : 0 },
      targetBallId: 1,
      targetPocketIndex: null,
      isSafety: false,
      confidence: 0.88,
      cuePlacement,
    };
  }

  const legalIds = getLegalTargetIds(state);
  const candidateBalls = balls.filter((b) => legalIds.includes(b.id) && !b.pocketed);

  interface Candidate {
    score: number;
    angle: number;
    power: number;
    spin: { x: number; y: number };
    targetBallId: number;
    pocketIndex: number | null;
    isSafety: boolean;
  }

  const candidates: Candidate[] = [];

  for (const target of candidateBalls) {
    for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
      const pocket = POCKETS[pIdx];
      const tpx = pocket.x - target.x;
      const tpz = pocket.z - target.z;
      const distTargetToPocket = Math.hypot(tpx, tpz);
      if (distTargetToPocket < 0.02) continue;
      const dirTPx = tpx / distTargetToPocket;
      const dirTPz = tpz / distTargetToPocket;

      // Ghost ball center position required to drive target into pocket
      const ghostX = target.x - dirTPx * (BALL_RADIUS * 2);
      const ghostZ = target.z - dirTPz * (BALL_RADIUS * 2);

      // Ignore ghost balls stuck behind cushions
      if (Math.abs(ghostX) > HALF_LENGTH - BALL_RADIUS || Math.abs(ghostZ) > HALF_WIDTH - BALL_RADIUS) {
        continue;
      }

      const cgx = ghostX - workingCueX;
      const cgz = ghostZ - workingCueZ;
      const distCueToGhost = Math.hypot(cgx, cgz);
      if (distCueToGhost < BALL_RADIUS * 1.9) continue;
      const dirCGx = cgx / distCueToGhost;
      const dirCGz = cgz / distCueToGhost;

      // Cut alignment dot product (1.0 = straight in, <= 0.1 = impossibly thin)
      const cutCos = dirCGx * dirTPx + dirCGz * dirTPz;
      if (cutCos < 0.16) continue;

      // Verify line-of-sight clearance
      if (!isPathClear(balls, workingCueX, workingCueZ, ghostX, ghostZ, [0, target.id])) continue;
      if (!isPathClear(balls, target.x, target.z, pocket.x, pocket.z, [0, target.id], BALL_RADIUS * 1.92)) {
        continue;
      }

      const angle = Math.atan2(cgz, cgx);
      const power = Math.max(
        0.28,
        Math.min(0.88, 0.34 + (distCueToGhost + distTargetToPocket) * 0.21 + (1 - cutCos) * 0.16),
      );

      // Base heuristic score favors straight, short, clear shots
      let score =
        cutCos * 65 -
        distTargetToPocket * 14 -
        distCueToGhost * 8 +
        (pocket.isCorner ? 4 : 0);

      // Spin selection for higher difficulty levels
      let spin = { x: 0, y: 0 };
      if (profile.useSpin && cutCos > 0.65) {
        spin = {
          x: 0,
          y: distTargetToPocket < 0.65 ? -0.35 : 0.25,
        };
      }

      // Bonus for staying away from scratch on Hard / Expert
      if (profile.positionWeight > 0.4) {
        const preview = predictShotGuide(
          balls.map((b) => (b.id === 0 ? { ...b, x: workingCueX, z: workingCueZ } : b)),
          angle,
        );
        if (preview && preview.targetBallId === target.id) {
          score += 10 * profile.positionWeight;
        }
      }

      candidates.push({
        score,
        angle,
        power,
        spin,
        targetBallId: target.id,
        pocketIndex: pIdx,
        isSafety: false,
      });
    }

    // Hard & Expert bank-shot evaluation (single rail reflection across top/bottom rails)
    if (profile.considerBanks && target.id !== 8) {
      for (const railZ of [-HALF_WIDTH + BALL_RADIUS, HALF_WIDTH - BALL_RADIUS]) {
        for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
          const pocket = POCKETS[pIdx];
          const mirroredPocketZ = 2 * railZ - pocket.z;
          const btx = pocket.x - target.x;
          const btz = mirroredPocketZ - target.z;
          const bDist = Math.hypot(btx, btz);
          if (bDist < 0.1) continue;
          const ghostX = target.x - (btx / bDist) * (BALL_RADIUS * 2);
          const ghostZ = target.z - (btz / bDist) * (BALL_RADIUS * 2);
          const cgx = ghostX - workingCueX;
          const cgz = ghostZ - workingCueZ;
          const cutCos =
            (cgx * btx + cgz * btz) / ((Math.hypot(cgx, cgz) || 1) * bDist);
          if (cutCos > 0.45 && isPathClear(balls, workingCueX, workingCueZ, ghostX, ghostZ, [0, target.id])) {
            candidates.push({
              score: cutCos * 28 - bDist * 10,
              angle: Math.atan2(cgz, cgx),
              power: Math.min(0.86, 0.52 + bDist * 0.16),
              spin: { x: 0, y: 0 },
              targetBallId: target.id,
              pocketIndex: pIdx,
              isSafety: false,
            });
          }
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  // Expert verifies top 3 shots using deterministic physics simulation to avoid scratches!
  let chosen: Candidate | null = null;
  if ((difficulty === 'expert' || difficulty === 'hard') && candidates.length > 0) {
    const testLimit = Math.min(difficulty === 'expert' ? 4 : 2, candidates.length);
    const simBalls = balls.map((b) =>
      b.id === 0 ? { ...b, x: workingCueX, z: workingCueZ } : b,
    );
    let bestSimScore = -Infinity;

    for (let i = 0; i < testLimit; i++) {
      const cand = candidates[i];
      const res = executeShotDeterministic(simBalls, {
        angle: cand.angle,
        power: cand.power,
        spin: cand.spin,
      });

      let simScore = cand.score;
      if (res.cueScratched) simScore -= 180;
      if (res.pocketedIds.includes(cand.targetBallId)) simScore += 80;
      if (res.pocketedIds.includes(8) && cand.targetBallId !== 8) simScore -= 300;
      if (res.firstContactBallId !== cand.targetBallId) simScore -= 120;

      if (simScore > bestSimScore) {
        bestSimScore = simScore;
        chosen = cand;
      }
    }
  } else if (candidates.length > 0) {
    // Beginner & Easy occasionally choose a suboptimal candidate
    const pool =
      difficulty === 'beginner'
        ? Math.min(candidates.length, 4)
        : difficulty === 'easy'
          ? Math.min(candidates.length, 2)
          : 1;
    chosen = candidates[Math.floor(rand() * pool)];
  }

  // Fallback: direct legal contact safety shot if no clear pocket shot exists
  const selected: Candidate = chosen ?? (() => {
    const fallbackTarget = candidateBalls[0] ?? balls.find((b) => !b.pocketed && b.id !== 0)!;
    const angleToTarget = Math.atan2(
      fallbackTarget.z - workingCueZ,
      fallbackTarget.x - workingCueX,
    );
    return {
      score: 0,
      angle: angleToTarget,
      power: profile.considerSafety ? 0.42 : 0.62,
      spin: { x: 0, y: 0 },
      targetBallId: fallbackTarget.id,
      pocketIndex: null,
      isSafety: true,
    };
  })();

  // Apply difficulty-calibrated human-like aiming & power error
  const angleNoise = (rand() - 0.5) * 2 * profile.aimErrorRad;
  const powerNoise = 1 + (rand() - 0.5) * 2 * profile.powerError;
  const finalPower = Math.max(0.18, Math.min(0.98, selected.power * powerNoise));

  return {
    angle: selected.angle + angleNoise,
    power: finalPower,
    spin: selected.spin,
    targetBallId: selected.targetBallId,
    targetPocketIndex: selected.pocketIndex,
    isSafety: selected.isSafety,
    confidence: Math.max(0.15, Math.min(0.98, (selected.score + 20) / 80)),
    cuePlacement,
  };
}
