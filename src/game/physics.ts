import {
  BALL_RADIUS,
  BALL_RESTITUTION,
  CORNER_MOUTH_GAP,
  CUSHION_RESTITUTION,
  CUSHION_SPIN_EFFECT,
  FIXED_DT,
  GRAVITY,
  HALF_LENGTH,
  HALF_WIDTH,
  MAX_SHOT_SPEED,
  MAX_SIMULATION_TIME,
  MIN_SHOT_SPEED,
  POCKETS,
  ROLLING_FRICTION,
  SIDE_MOUTH_GAP,
  SLIDING_FRICTION,
  SPIN_DECAY_Y,
  STOP_SPEED_THRESHOLD,
  STOP_SPIN_THRESHOLD,
} from './constants';
import type {
  AimPrediction,
  BallState,
  PhysicsEvent,
  ShotCommand,
  ShotResult,
} from './types';

export function cloneBalls(balls: BallState[]): BallState[] {
  return balls.map((b) => ({ ...b }));
}

function normalizeQuat(b: BallState): void {
  const len = Math.hypot(b.qx, b.qy, b.qz, b.qw);
  if (len > 1e-8) {
    b.qx /= len;
    b.qy /= len;
    b.qz /= len;
    b.qw /= len;
  } else {
    b.qx = 0;
    b.qy = 0;
    b.qz = 0;
    b.qw = 1;
  }
}

/** Integrate quaternion orientation by angular velocity (wx, wy, wz) over dt */
function integrateOrientation(b: BallState, dt: number): void {
  const wx = b.wx;
  const wy = b.wy;
  const wz = b.wz;
  if (Math.abs(wx) + Math.abs(wy) + Math.abs(wz) < 1e-5) return;

  // dq/dt = 0.5 * omega * q
  const halfDt = 0.5 * dt;
  const qx = b.qx;
  const qy = b.qy;
  const qz = b.qz;
  const qw = b.qw;

  b.qx += halfDt * (wx * qw + wy * qz - wz * qy);
  b.qy += halfDt * (wy * qw + wz * qx - wx * qz);
  b.qz += halfDt * (wz * qw + wx * qy - wy * qx);
  b.qw += halfDt * (-wx * qx - wy * qy - wz * qz);
  normalizeQuat(b);
}

/** Check if a coordinate along the rail lies inside a pocket mouth opening */
function isNearCornerMouthZ(z: number): boolean {
  return Math.abs(Math.abs(z) - HALF_WIDTH) < CORNER_MOUTH_GAP;
}

function isNearCornerMouthX(x: number): boolean {
  return Math.abs(Math.abs(x) - HALF_LENGTH) < CORNER_MOUTH_GAP;
}

function isNearSideMouthX(x: number): boolean {
  return Math.abs(x) < SIDE_MOUTH_GAP;
}

/** Single source of truth converting normalized UI power [0.05..1.0] to initial cue ball speed (m/s) */
export function powerToInitialSpeed(power: number): number {
  const clampedPower = Math.max(0.05, Math.min(1.0, power));
  return MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * Math.pow(clampedPower, 1.38);
}

/** Apply initial cue strike impulse including topspin/backspin (spin.y) and left/right English (spin.x) */
export function applyCueStrike(
  balls: BallState[],
  cmd: Pick<ShotCommand, 'angle' | 'power' | 'spin'>,
  time = 0,
  events?: PhysicsEvent[],
): boolean {
  const cue = balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) return false;

  const clampedPower = Math.max(0.05, Math.min(1.0, cmd.power));
  const speed = powerToInitialSpeed(clampedPower);

  const dirX = Math.cos(cmd.angle);
  const dirZ = Math.sin(cmd.angle);

  cue.vx = dirX * speed;
  cue.vz = dirZ * speed;

  // Spin scaling: natural rolling omega = v / R around axis perpendicular to travel
  // For travel (+dirX, 0, +dirZ), forward roll angular velocity is (wx = dirZ * v/R, wz = -dirX * v/R)
  const spinX = Math.max(-1, Math.min(1, cmd.spin.x)); // left(-) / right(+) English
  const spinY = Math.max(-1, Math.min(1, cmd.spin.y)); // draw(-) / follow(+)

  const naturalOmega = speed / BALL_RADIUS;
  // Positive spinY adds extra forward roll (follow), negative imparts backspin (draw)
  const verticalFactor = spinY * 1.45;
  cue.wx = dirZ * naturalOmega * verticalFactor;
  cue.wz = -dirX * naturalOmega * verticalFactor;
  // Horizontal English (sidespin about Y axis)
  cue.wy = -spinX * naturalOmega * 0.42;

  if (events) {
    events.push({
      type: 'cue_strike',
      time,
      ballA: 0,
      x: cue.x,
      z: cue.z,
      intensity: clampedPower,
    });
  }
  return true;
}

/** Advance a single fixed simulation step (dt = FIXED_DT) in-place */
export function stepPhysics(
  balls: BallState[],
  dt: number,
  currentTime: number,
  events: PhysicsEvent[],
  stateTracker?: {
    firstContactBallId: number | null;
    cushionContactsAfterFirstHit: number;
    breakRailHitSet: Set<number>;
    pocketedIds: number[];
    cueScratched: boolean;
  },
): boolean {
  const n = balls.length;
  const ballDiam = BALL_RADIUS * 2;
  const ballDiamSq = ballDiam * ballDiam;

  // 1. Update positions & apply sliding/rolling cloth friction + spin transfer
  for (let i = 0; i < n; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    // Velocity of contact point at bottom of sphere (0, -R, 0) relative to table cloth:
    // v_contact = v_linear + omega x (0, -R, 0)
    // (wx, wy, wz) x (0, -R, 0) = (wz*R, 0, -wx*R)
    const relVx = b.vx + b.wz * BALL_RADIUS;
    const relVz = b.vz - b.wx * BALL_RADIUS;
    const slipSpeed = Math.hypot(relVx, relVz);

    if (slipSpeed > 0.03) {
      // Sliding friction opposes slip velocity & generates rolling torque
      const muSlide = SLIDING_FRICTION * GRAVITY;
      const dvMax = muSlide * dt;
      const invSlip = 1 / slipSpeed;
      const nx = relVx * invSlip;
      const nz = relVz * invSlip;

      const linearChange = Math.min(dvMax, slipSpeed * 0.2857); // 2/7 factor for solid sphere
      b.vx -= nx * linearChange;
      b.vz -= nz * linearChange;

      // Torque changes angular velocity to bring slip to zero (deltaOmega = 5/2 * deltaV / R)
      const omegaChange = (2.5 * linearChange) / BALL_RADIUS;
      b.wx += nz * omegaChange;
      b.wz -= nx * omegaChange;
    } else {
      // Pure rolling friction deceleration
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0) {
        const decel = ROLLING_FRICTION * GRAVITY * dt;
        if (speed <= decel) {
          b.vx = 0;
          b.vz = 0;
          b.wx = 0;
          b.wz = 0;
        } else {
          const scale = (speed - decel) / speed;
          b.vx *= scale;
          b.vz *= scale;
          b.wx = b.vz / BALL_RADIUS;
          b.wz = -b.vx / BALL_RADIUS;
        }
      }
    }

    // Sidespin (English) decay from cloth twist friction
    if (Math.abs(b.wy) > 0) {
      const decay = SPIN_DECAY_Y * GRAVITY * dt * 0.45;
      if (Math.abs(b.wy) <= decay) b.wy = 0;
      else b.wy -= Math.sign(b.wy) * decay;
    }

    // Integrate linear position
    b.x += b.vx * dt;
    b.z += b.vz * dt;

    // Integrate visual quaternion orientation
    integrateOrientation(b, dt);
  }

  // 2. Ball-to-ball collisions (4 solver iterations propagate break shockwaves cleanly across tight racks)
  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (a.pocketed) continue;

      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;

        if (distSq < ballDiamSq && distSq > 1e-10) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;

          // Positional separation
          const overlap = (ballDiam - dist) * 0.502;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;

          // Relative velocity along contact normal
          const rvx = a.vx - b.vx;
          const rvz = a.vz - b.vz;
          const velAlongNormal = rvx * nx + rvz * nz;

          if (velAlongNormal > 0) {
            const jImpulse = ((1 + BALL_RESTITUTION) * 0.5) * velAlongNormal;
            a.vx -= jImpulse * nx;
            a.vz -= jImpulse * nz;
            b.vx += jImpulse * nx;
            b.vz += jImpulse * nz;

            // Subtle throw / spin transfer along tangent
            const tx = -nz;
            const tz = nx;
            const spinThrow = (a.wy - b.wy) * BALL_RADIUS * 0.045;
            a.vx -= tx * spinThrow;
            a.vz -= tz * spinThrow;
            b.vx += tx * spinThrow;
            b.vz += tz * spinThrow;

            if (iter === 0) {
              const intensity = Math.min(1, velAlongNormal / MAX_SHOT_SPEED);
              if (intensity > 0.015) {
                events.push({
                  type: 'ball_ball',
                  time: currentTime,
                  ballA: a.id,
                  ballB: b.id,
                  x: (a.x + b.x) * 0.5,
                  z: (a.z + b.z) * 0.5,
                  intensity,
                });
              }

              if (stateTracker && stateTracker.firstContactBallId === null) {
                if (a.id === 0) stateTracker.firstContactBallId = b.id;
                else if (b.id === 0) stateTracker.firstContactBallId = a.id;
              }
            }
          }
        }
      }
    }
  }

  // 3. Pocket detection + cushion rebound
  for (let i = 0; i < n; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    // Check pocket capture first
    let pocketedNow = false;
    for (let p = 0; p < POCKETS.length; p++) {
      const pocket = POCKETS[p];
      const dx = b.x - pocket.x;
      const dz = b.z - pocket.z;
      const dist = Math.hypot(dx, dz);

      // Gentle funnel pull when ball rolls onto the pocket shelf lip
      if (dist < pocket.captureRadius * 1.28 && dist > pocket.captureRadius) {
        const pull = 1.65 * dt;
        const inv = 1 / dist;
        b.vx -= dx * inv * pull;
        b.vz -= dz * inv * pull;
      }

      if (dist < pocket.captureRadius) {
        b.pocketed = true;
        b.pocketIndex = p;
        const impact = Math.min(1, Math.hypot(b.vx, b.vz) / 4.0 + 0.25);
        b.vx = 0;
        b.vz = 0;
        b.wx = 0;
        b.wy = 0;
        b.wz = 0;
        events.push({
          type: 'pocket',
          time: currentTime,
          ballA: b.id,
          pocketIndex: p,
          x: pocket.x,
          z: pocket.z,
          intensity: impact,
        });
        if (stateTracker) {
          if (b.id === 0) stateTracker.cueScratched = true;
          else stateTracker.pocketedIds.push(b.id);
        }
        pocketedNow = true;
        break;
      }
    }
    if (pocketedNow) continue;

    // Cushion wall checks (skip pocket mouth openings so balls drop naturally)
    const minX = -HALF_LENGTH + BALL_RADIUS;
    const maxX = HALF_LENGTH - BALL_RADIUS;
    const minZ = -HALF_WIDTH + BALL_RADIUS;
    const maxZ = HALF_WIDTH - BALL_RADIUS;

    let hitRail = false;
    let railImpact = 0;

    // Left / Right end rails (along Z)
    if (b.x < minX && !isNearCornerMouthZ(b.z)) {
      b.x = minX;
      if (b.vx < 0) {
        railImpact = Math.max(railImpact, Math.abs(b.vx));
        b.vx = -b.vx * CUSHION_RESTITUTION;
        // English kick along +Z/-Z on left rail
        b.vz += b.wy * BALL_RADIUS * CUSHION_SPIN_EFFECT;
        b.wy *= 0.68;
        hitRail = true;
      }
    } else if (b.x > maxX && !isNearCornerMouthZ(b.z)) {
      b.x = maxX;
      if (b.vx > 0) {
        railImpact = Math.max(railImpact, Math.abs(b.vx));
        b.vx = -b.vx * CUSHION_RESTITUTION;
        b.vz -= b.wy * BALL_RADIUS * CUSHION_SPIN_EFFECT;
        b.wy *= 0.68;
        hitRail = true;
      }
    }

    // Top / Bottom long rails (along X)
    if (b.z < minZ && !isNearCornerMouthX(b.x) && !isNearSideMouthX(b.x)) {
      b.z = minZ;
      if (b.vz < 0) {
        railImpact = Math.max(railImpact, Math.abs(b.vz));
        b.vz = -b.vz * CUSHION_RESTITUTION;
        b.vx -= b.wy * BALL_RADIUS * CUSHION_SPIN_EFFECT;
        b.wy *= 0.68;
        hitRail = true;
      }
    } else if (b.z > maxZ && !isNearCornerMouthX(b.x) && !isNearSideMouthX(b.x)) {
      b.z = maxZ;
      if (b.vz > 0) {
        railImpact = Math.max(railImpact, Math.abs(b.vz));
        b.vz = -b.vz * CUSHION_RESTITUTION;
        b.vx += b.wy * BALL_RADIUS * CUSHION_SPIN_EFFECT;
        b.wy *= 0.68;
        hitRail = true;
      }
    }

    // Clamp extreme out-of-bounds fallback if a ball ever enters deep corner pocket neck
    if (b.x < -HALF_LENGTH - 0.04) b.x = -HALF_LENGTH - 0.04;
    if (b.x > HALF_LENGTH + 0.04) b.x = HALF_LENGTH + 0.04;
    if (b.z < -HALF_WIDTH - 0.04) b.z = -HALF_WIDTH - 0.04;
    if (b.z > HALF_WIDTH + 0.04) b.z = HALF_WIDTH + 0.04;

    if (hitRail) {
      const intensity = Math.min(1, railImpact / MAX_SHOT_SPEED);
      if (intensity > 0.015) {
        events.push({
          type: 'cushion',
          time: currentTime,
          ballA: b.id,
          x: b.x,
          z: b.z,
          intensity,
        });
      }
      if (stateTracker) {
        if (stateTracker.firstContactBallId !== null) {
          stateTracker.cushionContactsAfterFirstHit += 1;
        }
        if (b.id !== 0) stateTracker.breakRailHitSet.add(b.id);
      }
    }
  }

  // 4. Settling check
  let anyMoving = false;
  for (let i = 0; i < n; i++) {
    const b = balls[i];
    if (b.pocketed) continue;
    const speed = Math.hypot(b.vx, b.vz);
    const spin = Math.abs(b.wy);
    if (speed < STOP_SPEED_THRESHOLD && spin < STOP_SPIN_THRESHOLD) {
      b.vx = 0;
      b.vz = 0;
      b.wx = 0;
      b.wy = 0;
      b.wz = 0;
    } else {
      anyMoving = true;
    }
  }

  return !anyMoving;
}

/** Execute a shot deterministically to completion without modifying input balls */
export function executeShotDeterministic(
  initialBalls: BallState[],
  cmd: Pick<ShotCommand, 'angle' | 'power' | 'spin'>,
): ShotResult {
  const balls = cloneBalls(initialBalls);
  const events: PhysicsEvent[] = [];
  const tracker = {
    firstContactBallId: null as number | null,
    cushionContactsAfterFirstHit: 0,
    breakRailHitSet: new Set<number>(),
    pocketedIds: [] as number[],
    cueScratched: false,
  };

  applyCueStrike(balls, cmd, 0, events);

  let elapsed = 0;
  let settled = false;
  while (elapsed < MAX_SIMULATION_TIME && !settled) {
    elapsed += FIXED_DT;
    settled = stepPhysics(balls, FIXED_DT, elapsed, events, tracker);
  }

  return {
    balls,
    events,
    firstContactBallId: tracker.firstContactBallId,
    pocketedIds: tracker.pocketedIds,
    cueScratched: tracker.cueScratched,
    cushionContactsAfterFirstHit: tracker.cushionContactsAfterFirstHit,
    breakRailHitBallIds: Array.from(tracker.breakRailHitSet),
    settled,
    duration: elapsed,
  };
}

interface RayHit {
  t: number;
  x: number;
  z: number;
  ballId: number | null;
  hitCushion: boolean;
  cushionNormalX: number;
  cushionNormalZ: number;
  pocketIndex: number | null;
}

/** Shared ray-vs-balls / cushions / pocket-mouth intersection helper so aiming guidelines never pierce obstacles */
function traceBallRay(
  balls: BallState[],
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  excludeIds: number[],
  maxDistance: number,
): RayHit {
  const minHitRadius = BALL_RADIUS * 2;
  const rSq = minHitRadius * minHitRadius;
  let bestT = maxDistance;
  let ballId: number | null = null;
  let hitCushion = false;
  let cushionNormalX = 0;
  let cushionNormalZ = 0;
  let pocketIndex: number | null = null;

  // 1. Check active object balls (closest valid hit wins)
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed || excludeIds.includes(b.id)) continue;

    const ocX = b.x - originX;
    const ocZ = b.z - originZ;
    const proj = ocX * dirX + ocZ * dirZ;
    if (proj <= 0) continue;

    const perpSq = ocX * ocX + ocZ * ocZ - proj * proj;
    if (perpSq < rSq) {
      const thc = Math.sqrt(rSq - perpSq);
      const tRaw = proj - thc;
      // Handle frozen/touching balls cleanly while ignoring balls behind the cue ball
      const t = tRaw >= 0 ? tRaw : proj > 0 && ocX * ocX + ocZ * ocZ <= rSq + 1e-5 ? 0.0001 : -1;
      if (t > 1e-5 && t < bestT) {
        bestT = t;
        ballId = b.id;
        hitCushion = false;
        pocketIndex = null;
      }
    }
  }

  // 2. Check pocket capture openings (if path lines straight into a pocket)
  for (let p = 0; p < POCKETS.length; p++) {
    const pocket = POCKETS[p];
    const ocX = pocket.x - originX;
    const ocZ = pocket.z - originZ;
    const proj = ocX * dirX + ocZ * dirZ;
    if (proj <= 0 || proj > bestT + pocket.captureRadius) continue;
    const perpSq = ocX * ocX + ocZ * ocZ - proj * proj;
    const capR = pocket.captureRadius * 0.92;
    if (perpSq < capR * capR) {
      const t = Math.max(0.01, proj - Math.sqrt(capR * capR - perpSq) * 0.15);
      if (t < bestT) {
        bestT = t;
        ballId = null;
        hitCushion = false;
        pocketIndex = p;
      }
    }
  }

  // 3. Check cushion boundaries (skipping pocket mouth openings)
  const railMinX = -HALF_LENGTH + BALL_RADIUS;
  const railMaxX = HALF_LENGTH - BALL_RADIUS;
  const railMinZ = -HALF_WIDTH + BALL_RADIUS;
  const railMaxZ = HALF_WIDTH - BALL_RADIUS;

  if (Math.abs(dirX) > 1e-6) {
    const tx = dirX > 0 ? (railMaxX - originX) / dirX : (railMinX - originX) / dirX;
    if (tx > 0.001 && tx < bestT) {
      const zAt = originZ + dirZ * tx;
      if (!isNearCornerMouthZ(zAt)) {
        bestT = tx;
        ballId = null;
        hitCushion = true;
        pocketIndex = null;
        cushionNormalX = dirX > 0 ? -1 : 1;
        cushionNormalZ = 0;
      }
    }
  }
  if (Math.abs(dirZ) > 1e-6) {
    const tz = dirZ > 0 ? (railMaxZ - originZ) / dirZ : (railMinZ - originZ) / dirZ;
    if (tz > 0.001 && tz < bestT) {
      const xAt = originX + dirX * tz;
      if (!isNearCornerMouthX(xAt) && !isNearSideMouthX(xAt)) {
        bestT = tz;
        ballId = null;
        hitCushion = true;
        pocketIndex = null;
        cushionNormalX = 0;
        cushionNormalZ = dirZ > 0 ? -1 : 1;
      }
    }
  }

  // 4. Fallback clamp: never allow the aiming line to extend outside playable table boundaries
  //    (e.g., when a ray threads just past a pocket jaw opening without triggering capture).
  if (ballId === null && pocketIndex === null) {
    const endX = originX + dirX * bestT;
    const endZ = originZ + dirZ * bestT;
    if (endX < railMinX || endX > railMaxX || endZ < railMinZ || endZ > railMaxZ) {
      let clampT = bestT;
      if (Math.abs(dirX) > 1e-6) {
        const tx = dirX > 0 ? (railMaxX - originX) / dirX : (railMinX - originX) / dirX;
        if (tx > 1e-5 && tx < clampT) {
          clampT = tx;
          cushionNormalX = dirX > 0 ? -1 : 1;
          cushionNormalZ = 0;
        }
      }
      if (Math.abs(dirZ) > 1e-6) {
        const tz = dirZ > 0 ? (railMaxZ - originZ) / dirZ : (railMinZ - originZ) / dirZ;
        if (tz > 1e-5 && tz < clampT) {
          clampT = tz;
          cushionNormalX = 0;
          cushionNormalZ = dirZ > 0 ? -1 : 1;
        }
      }
      if (clampT < bestT) {
        bestT = clampT;
        hitCushion = true;
      }
    }
  }

  return {
    t: bestT,
    x: originX + dirX * bestT,
    z: originZ + dirZ * bestT,
    ballId,
    hitCushion,
    cushionNormalX,
    cushionNormalZ,
    pocketIndex,
  };
}

/**
 * Ray-circle sweep matching the physics engine's exact shot vector, ball radii,
 * cushion restitution, English spin kick, and pocket mouth openings.
 */
export function predictShotGuide(
  balls: BallState[],
  angle: number,
  maxDistance = Math.hypot(HALF_LENGTH * 2, HALF_WIDTH * 2) + 0.5,
  spin?: { x: number; y: number },
): AimPrediction | null {
  const cue = balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) return null;

  const fullDiag = Math.hypot(HALF_LENGTH * 2, HALF_WIDTH * 2) + 0.5;
  const dirX = Math.cos(angle);
  const dirZ = Math.sin(angle);
  const firstHit = traceBallRay(balls, cue.x, cue.z, dirX, dirZ, [0], maxDistance);

  let targetStartX = firstHit.x;
  let targetStartZ = firstHit.z;
  let targetEndX = firstHit.x;
  let targetEndZ = firstHit.z;
  let targetDirX = 0;
  let targetDirZ = 0;
  let targetPocketIndex: number | null = null;

  let deflectDirX = 0;
  let deflectDirZ = 0;
  let deflectEndX = firstHit.x;
  let deflectEndZ = firstHit.z;
  let reboundPocketIndex: number | null = null;

  if (firstHit.ballId !== null) {
    const target = balls.find((b) => b.id === firstHit.ballId)!;
    targetStartX = target.x;
    targetStartZ = target.z;
    const nx = target.x - firstHit.x;
    const nz = target.z - firstHit.z;
    const len = Math.hypot(nx, nz) || 1;
    targetDirX = nx / len;
    targetDirZ = nz / len;

    // Trace full-length target ball path clipped cleanly at next obstructing ball, rail, or pocket
    const targetTrace = traceBallRay(
      balls,
      target.x,
      target.z,
      targetDirX,
      targetDirZ,
      [0, target.id],
      fullDiag,
    );
    targetEndX = targetTrace.x;
    targetEndZ = targetTrace.z;
    targetPocketIndex = targetTrace.pocketIndex;

    // Tangent direction for cue ball stun deflection, clipped cleanly against obstacles
    const dot = dirX * targetDirX + dirZ * targetDirZ;
    const dx = dirX - targetDirX * dot;
    const dz = dirZ - targetDirZ * dot;
    const dLen = Math.hypot(dx, dz);
    if (dLen > 0.04) {
      deflectDirX = dx / dLen;
      deflectDirZ = dz / dLen;
      const defTrace = traceBallRay(
        balls,
        firstHit.x,
        firstHit.z,
        deflectDirX,
        deflectDirZ,
        [0, target.id],
        0.54,
      );
      deflectEndX = defTrace.x;
      deflectEndZ = defTrace.z;
    }
  } else if (firstHit.hitCushion) {
    // Rebound direction matching stepPhysics restitution + English spin kick
    const spinX = Math.max(-1, Math.min(1, spin?.x ?? 0));
    let vx = dirX;
    let vz = dirZ;
    const wy = -spinX * 0.42; // normalized omega * R matching applyCueStrike

    if (Math.abs(firstHit.cushionNormalX) > 0.5) {
      vx = -vx * CUSHION_RESTITUTION;
      vz += (firstHit.cushionNormalX > 0 ? wy : -wy) * CUSHION_SPIN_EFFECT;
    } else {
      vz = -vz * CUSHION_RESTITUTION;
      vx += (firstHit.cushionNormalZ > 0 ? -wy : wy) * CUSHION_SPIN_EFFECT;
    }
    const rLen = Math.hypot(vx, vz) || 1;
    deflectDirX = vx / rLen;
    deflectDirZ = vz / rLen;

    const reboundTrace = traceBallRay(
      balls,
      firstHit.x + firstHit.cushionNormalX * 0.002,
      firstHit.z + firstHit.cushionNormalZ * 0.002,
      deflectDirX,
      deflectDirZ,
      [0],
      fullDiag,
    );
    deflectEndX = reboundTrace.x;
    deflectEndZ = reboundTrace.z;
    reboundPocketIndex = reboundTrace.pocketIndex;
  }

  return {
    cueStartX: cue.x,
    cueStartZ: cue.z,
    hitX: firstHit.x,
    hitZ: firstHit.z,
    targetBallId: firstHit.ballId,
    targetStartX,
    targetStartZ,
    targetEndX,
    targetEndZ,
    targetDirX,
    targetDirZ,
    targetPocketIndex,
    deflectDirX,
    deflectDirZ,
    deflectEndX,
    deflectEndZ,
    hitCushion: firstHit.hitCushion,
    hitPocketIndex: firstHit.pocketIndex,
    reboundPocketIndex,
    distance: firstHit.t,
  };
}

export type CuePlacementViolation = 'bounds' | 'kitchen' | 'pocket' | 'ball' | null;

/** Diagnose exact legality violation for placing the cue ball at (x, z) */
export function getCuePlacementViolation(
  balls: BallState[],
  x: number,
  z: number,
  kitchenOnly: boolean,
  kitchenMaxX: number,
): CuePlacementViolation {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'bounds';

  const minX = -HALF_LENGTH + BALL_RADIUS + 0.006;
  const maxAllX = HALF_LENGTH - BALL_RADIUS - 0.006;
  const minZ = -HALF_WIDTH + BALL_RADIUS + 0.006;
  const maxZ = HALF_WIDTH - BALL_RADIUS - 0.006;

  if (x < minX || x > maxAllX || z < minZ || z > maxZ) return 'bounds';
  if (kitchenOnly && x > kitchenMaxX) return 'kitchen';

  // Reject pocket capture zones so player can never drop cue ball inside a pocket
  for (let p = 0; p < POCKETS.length; p++) {
    const pocket = POCKETS[p];
    const minPocketClear = pocket.captureRadius + BALL_RADIUS * 0.65;
    const dx = x - pocket.x;
    const dz = z - pocket.z;
    if (dx * dx + dz * dz < minPocketClear * minPocketClear) return 'pocket';
  }

  const minDistSq = Math.pow(BALL_RADIUS * 2 + 0.004, 2);
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.id === 0 || b.pocketed) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    if (dx * dx + dz * dz < minDistSq) return 'ball';
  }
  return null;
}

/** Check if placing cue ball at (x, z) is legal without overlapping walls, pockets, kitchen line, or active balls */
export function isValidCuePlacement(
  balls: BallState[],
  x: number,
  z: number,
  kitchenOnly: boolean,
  kitchenMaxX: number,
): boolean {
  return getCuePlacementViolation(balls, x, z, kitchenOnly, kitchenMaxX) === null;
}
