import {
  BALL_RADIUS,
  DEFAULT_RULES,
  FOOT_SPOT_X,
  HEAD_STRING_X,
  PHYSICS_VERSION,
} from './constants';
import { cloneBalls, isValidCuePlacement } from './physics';
import { getTurnKey, TURN_DURATION_MS } from './turnTimer';
import type {
  AIDifficulty,
  BallGroup,
  BallState,
  GameMode,
  GameplayPhase,
  MatchState,
  PlayerInfo,
  RulesConfig,
  ShotCommand,
  ShotEvaluationResult,
  ShotResult,
} from './types';

export function getBallGroup(ballId: number): BallGroup | null {
  if (ballId >= 1 && ballId <= 7) return 'solids';
  if (ballId >= 9 && ballId <= 15) return 'stripes';
  return null;
}

export function getRemainingBallsForGroup(balls: BallState[], group: BallGroup): number[] {
  return balls
    .filter((b) => !b.pocketed && getBallGroup(b.id) === group)
    .map((b) => b.id);
}

export function isPlayerOnEightBall(balls: BallState[], group: BallGroup | null): boolean {
  if (!group) return false;
  return getRemainingBallsForGroup(balls, group).length === 0;
}

/** Single source of truth determining if striking `ballId` first is legal under current 8-Ball state */
export function isLegalFirstContactBall(
  ballId: number,
  balls: BallState[],
  activeGroup: BallGroup | null,
  openTable: boolean,
  isBreakShot: boolean,
): boolean {
  if (ballId <= 0) return false;
  if (isBreakShot) return true;
  if (openTable) return ballId !== 8;
  if (!activeGroup) return ballId !== 8;
  if (isPlayerOnEightBall(balls, activeGroup)) return ballId === 8;
  return getBallGroup(ballId) === activeGroup;
}

/**
 * Creates a regulation tight American 8-Ball rack:
 * - Cue ball on head string spot (-0.635, 0)
 * - Apex ball at foot spot (+0.635, 0)
 * - 8-ball in exact center of the 5-row triangle (row 2, col 1)
 * - Opposite back corners contain one solid and one stripe
 */
export function createStandardRack(): BallState[] {
  const balls: BallState[] = [];

  // Cue ball
  balls.push({
    id: 0,
    x: HEAD_STRING_X,
    z: 0,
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
  });

  // Deterministic balanced tournament triangle order (15 positions)
  const rackIds = [
    1,             // row 0 (apex)
    9, 2,          // row 1
    3, 8, 10,      // row 2 (8-ball centered!)
    11, 4, 12, 5,  // row 3
    6, 13, 14, 7, 15, // row 4 (corners: 6 solid & 15 stripe)
  ];

  const gap = BALL_RADIUS * 2.012; // tiny breathing room prevents instant overlap jitter
  const rowStepX = gap * Math.sqrt(3) * 0.5;
  let idx = 0;

  for (let row = 0; row < 5; row++) {
    const count = row + 1;
    const x = FOOT_SPOT_X + row * rowStepX;
    for (let col = 0; col < count; col++) {
      const id = rackIds[idx++];
      const z = (col - (count - 1) * 0.5) * gap;
      balls.push({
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
      });
    }
  }

  return balls;
}

export function createInitialMatch(options: {
  matchId?: string;
  mode: GameMode;
  playerOneName?: string;
  playerTwoName?: string;
  aiDifficulty?: AIDifficulty;
  playerRating?: number;
  opponentRating?: number;
  rules?: Partial<RulesConfig>;
  isSimulatedOnline?: boolean;
  roomCode?: string;
}): MatchState {
  const aiDiff: AIDifficulty = options.aiDifficulty ?? 'medium';
  const isAI = options.mode === 'ai';
  const p1: PlayerInfo = {
    id: 'player_local_1',
    name: options.playerOneName ?? 'You',
    isAI: false,
    group: null,
    rating: options.playerRating ?? 1250,
    shotsTaken: 0,
    ballsPocketed: 0,
    fouls: 0,
    currentRun: 0,
    bestRun: 0,
  };

  const p2: PlayerInfo = {
    id: isAI ? `ai_${aiDiff}` : 'player_2',
    name:
      options.playerTwoName ??
      (isAI ? `${aiDiff.charAt(0).toUpperCase() + aiDiff.slice(1)} AI` : 'Player 2'),
    isAI,
    aiDifficulty: isAI ? aiDiff : undefined,
    group: null,
    rating: options.opponentRating ?? 1220,
    shotsTaken: 0,
    ballsPocketed: 0,
    fouls: 0,
    currentRun: 0,
    bestRun: 0,
  };

  const now = Date.now();
  return {
    matchId: options.matchId ?? `match_${now}`,
    mode: options.mode,
    physicsVersion: PHYSICS_VERSION,
    sequence: 0,
    processedCommandIds: [],
    phase: 'aiming',
    gameplayPhase: 'BREAK_SETUP',
    balls: createStandardRack(),
    players: [p1, p2],
    currentPlayer: 0,
    isBreakShot: true,
    openTable: true,
    turnNumber: 1,
    ballInHand: false,
    ballInHandKitchenOnly: false,
    winner: null,
    winReason: null,
    lastFoul: null,
    lastEventMessage: 'Break shot — aim at the rack',
    pocketedHistory: [],
    startedAt: now,
    endedAt: null,
    turnDurationMs: TURN_DURATION_MS,
    turnStartedAt: now,
    turnExpiresAt: now + TURN_DURATION_MS,
    turnRemainingMs: TURN_DURATION_MS,
    lastTimeoutTurnKey: null,
    rules: { ...DEFAULT_RULES, ...options.rules },
    isSimulatedOnline: Boolean(options.isSimulatedOnline),
    roomCode: options.roomCode,
  };
}

/** Validate shot command for turn ownership, sequence, idempotency, state machine, and bounds (anti-cheat) */
export function validateShotCommand(
  state: MatchState,
  cmd: ShotCommand,
): { valid: boolean; reason?: string } {
  if (state.ballInHand || state.phase === 'ball_in_hand' || state.gameplayPhase === 'CUE_BALL_PLACEMENT') {
    return { valid: false, reason: 'Confirm cue ball placement before shooting' };
  }
  const allowedPhases: GameplayPhase[] = ['BREAK_SETUP', 'AIMING', 'SHOT_POWER'];
  if (!allowedPhases.includes(state.gameplayPhase) && state.phase !== 'ai_thinking') {
    return { valid: false, reason: `Cannot shoot during phase: ${state.gameplayPhase}` };
  }
  if (state.phase !== 'aiming' && state.phase !== 'ai_thinking') {
    return { valid: false, reason: `Cannot shoot during phase: ${state.phase}` };
  }
  if (cmd.playerIndex !== state.currentPlayer) {
    return { valid: false, reason: 'Not your turn' };
  }
  if (state.turnExpiresAt !== null && cmd.timestamp >= state.turnExpiresAt) {
    return { valid: false, reason: 'Turn expired — time out' };
  }
  if (state.processedCommandIds.includes(cmd.commandId)) {
    return { valid: false, reason: 'Duplicate command rejected (idempotent)' };
  }
  if (cmd.sequence !== state.sequence + 1) {
    return { valid: false, reason: `Sequence mismatch: expected ${state.sequence + 1}` };
  }
  if (!Number.isFinite(cmd.angle) || !Number.isFinite(cmd.power)) {
    return { valid: false, reason: 'Invalid shot parameters (NaN/Inf)' };
  }
  if (cmd.power < 0.05 || cmd.power > 1.0) {
    return { valid: false, reason: 'Shot power out of legal bounds [0.05, 1.0]' };
  }
  if (
    !Number.isFinite(cmd.spin.x) ||
    !Number.isFinite(cmd.spin.y) ||
    Math.hypot(cmd.spin.x, cmd.spin.y) > 1.05
  ) {
    return { valid: false, reason: 'Cue tip spin offset out of bounds' };
  }
  return { valid: true };
}

/**
 * Authoritative, idempotent 60-second turn expiration.
 * Never registers a shot, never invents a foul/scratch, never moves/pockets balls,
 * and prevents duplicate timeout transitions for the same turn.
 */
export function expireTurnTimeout(
  state: MatchState,
  nowMs = Date.now(),
): { expired: boolean; state: MatchState; reason?: string } {
  if (state.winner !== null || state.phase === 'finished') {
    return { expired: false, state, reason: 'Match already completed' };
  }
  if (state.phase === 'shooting' || state.phase === 'simulating') {
    return { expired: false, state, reason: 'Cannot time out while shot is in progress' };
  }
  if (state.turnExpiresAt === null) {
    return { expired: false, state, reason: 'Timer is paused or inactive' };
  }
  if (nowMs < state.turnExpiresAt) {
    return { expired: false, state, reason: 'Turn has not expired yet' };
  }
  const turnKey = getTurnKey(state);
  if (state.lastTimeoutTurnKey === turnKey) {
    return { expired: false, state, reason: 'Duplicate timeout ignored (idempotent)' };
  }

  const oppIdx: 0 | 1 = state.currentPlayer === 0 ? 1 : 0;
  const duration = state.turnDurationMs || TURN_DURATION_MS;

  return {
    expired: true,
    state: {
      ...state,
      currentPlayer: oppIdx,
      turnNumber: state.turnNumber + 1,
      ballInHand: false,
      ballInHandKitchenOnly: false,
      phase: 'aiming',
      gameplayPhase: 'AIMING',
      lastFoul: null,
      lastEventMessage: "TIME OUT — OPPONENT'S TURN",
      turnStartedAt: nowMs,
      turnExpiresAt: nowMs + duration,
      turnRemainingMs: duration,
      lastTimeoutTurnKey: turnKey,
    },
  };
}

/** Update cue ball position live during CUE_BALL_PLACEMENT without exiting placement mode */
export function updateCueBallPreview(
  state: MatchState,
  x: number,
  z: number,
): { ok: boolean; state: MatchState; reason?: string } {
  if (!state.ballInHand) {
    return { ok: false, state, reason: 'Ball-in-hand is not active' };
  }
  const ok = isValidCuePlacement(
    state.balls,
    x,
    z,
    state.ballInHandKitchenOnly,
    HEAD_STRING_X,
  );
  if (!ok) {
    return { ok: false, state, reason: 'Illegal cue ball position' };
  }
  const nextBalls = cloneBalls(state.balls);
  const cue = nextBalls.find((b) => b.id === 0)!;
  cue.pocketed = false;
  cue.pocketIndex = null;
  cue.x = x;
  cue.z = z;
  cue.vx = 0;
  cue.vz = 0;
  cue.wx = 0;
  cue.wy = 0;
  cue.wz = 0;

  return {
    ok: true,
    state: {
      ...state,
      balls: nextBalls,
      phase: 'ball_in_hand',
      gameplayPhase: 'CUE_BALL_PLACEMENT',
    },
  };
}

/** Confirm legal cue ball placement and cleanly transition CUE_BALL_PLACEMENT -> AIMING */
export function confirmCueBallPlacement(
  state: MatchState,
): { ok: boolean; state: MatchState; reason?: string } {
  if (!state.ballInHand) {
    return { ok: false, state, reason: 'Ball-in-hand is not active' };
  }
  const cue = state.balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) {
    return { ok: false, state, reason: 'Cue ball missing' };
  }
  const ok = isValidCuePlacement(
    state.balls,
    cue.x,
    cue.z,
    state.ballInHandKitchenOnly,
    HEAD_STRING_X,
  );
  if (!ok) {
    return { ok: false, state, reason: 'Cue ball is in an illegal position' };
  }
  return {
    ok: true,
    state: {
      ...state,
      ballInHand: false,
      ballInHandKitchenOnly: false,
      lastFoul: null,
      lastEventMessage: `${state.players[state.currentPlayer].name}'s turn`,
      phase: 'aiming',
      gameplayPhase: 'AIMING',
    },
  };
}

/** Reset cue ball to a guaranteed safe legal spot during CUE_BALL_PLACEMENT */
export function resetCuePlacement(state: MatchState): MatchState {
  if (!state.ballInHand) return state;
  const spot = findSafeCueRespawnSpot(state.balls, state.ballInHandKitchenOnly);
  const res = updateCueBallPreview(state, spot.x, spot.z);
  return res.ok ? res.state : state;
}

/** Atomic place + confirm helper (used by AI and direct programmatic placement) */
export function placeCueBall(
  state: MatchState,
  x: number,
  z: number,
): { ok: boolean; state: MatchState; reason?: string } {
  const preview = updateCueBallPreview(state, x, z);
  if (!preview.ok) return preview;
  return confirmCueBallPlacement(preview.state);
}

/** Respawn scratched cue ball at a safe legal spot when entering Ball-in-Hand */
export function findSafeCueRespawnSpot(balls: BallState[], kitchenOnly: boolean): { x: number; z: number } {
  const candidates = [
    { x: HEAD_STRING_X, z: 0 },
    { x: HEAD_STRING_X - 0.14, z: 0 },
    { x: HEAD_STRING_X - 0.14, z: 0.18 },
    { x: HEAD_STRING_X - 0.14, z: -0.18 },
    { x: -0.95, z: 0 },
    { x: -0.95, z: 0.25 },
    { x: -0.95, z: -0.25 },
  ];
  for (const c of candidates) {
    if (isValidCuePlacement(balls, c.x, c.z, kitchenOnly, HEAD_STRING_X)) return c;
  }
  // Brute force scan behind head string
  for (let x = -1.1; x <= (kitchenOnly ? HEAD_STRING_X : 0.8); x += 0.08) {
    for (let z = -0.5; z <= 0.5; z += 0.08) {
      if (isValidCuePlacement(balls, x, z, kitchenOnly, HEAD_STRING_X)) {
        return { x, z };
      }
    }
  }
  return { x: HEAD_STRING_X, z: 0 };
}

/**
 * Evaluate a completed deterministic shot against official American 8-Ball rules.
 * Pure function: returns a new MatchState without mutating the input.
 */
export function evaluateShotRules(
  prevState: MatchState,
  shotResult: ShotResult,
  commandId?: string,
): ShotEvaluationResult {
  const pIdx = prevState.currentPlayer;
  const oppIdx: 0 | 1 = pIdx === 0 ? 1 : 0;

  const players: [PlayerInfo, PlayerInfo] = [
    { ...prevState.players[0] },
    { ...prevState.players[1] },
  ];
  const shooter = players[pIdx];
  shooter.shotsTaken += 1;

  const balls = cloneBalls(shotResult.balls);
  const pocketed = shotResult.pocketedIds;
  const pocketedEight = pocketed.includes(8);
  const pocketedNonEight = pocketed.filter((id) => id !== 8);
  const wasBreak = prevState.isBreakShot;
  const onEightBall = isPlayerOnEightBall(prevState.balls, shooter.group);

  let foul = false;
  let foulReason: string | null = null;
  let assignedGroup: BallGroup | null = null;

  // 1. Check scratch
  if (shotResult.cueScratched) {
    foul = true;
    foulReason = 'Scratch — cue ball pocketed';
  }

  // 2. Check break rules vs normal shot first-contact & cushion rules
  if (wasBreak) {
    if (!foul && pocketed.length === 0 && shotResult.breakRailHitBallIds.length < prevState.rules.requireBreakRailCount) {
      foul = true;
      foulReason = `Illegal break — fewer than ${prevState.rules.requireBreakRailCount} balls hit a rail`;
    }
  } else {
    if (shotResult.firstContactBallId === null) {
      if (!foul) {
        foul = true;
        foulReason = 'No object ball contacted';
      }
    } else if (!prevState.openTable) {
      const hitGroup = getBallGroup(shotResult.firstContactBallId);
      if (onEightBall) {
        if (shotResult.firstContactBallId !== 8 && !foul) {
          foul = true;
          foulReason = 'Must hit the 8-ball first';
        }
      } else if (hitGroup !== shooter.group && !foul) {
        foul = true;
        foulReason = `Must contact a ${shooter.group} ball first`;
      }
    } else {
      // Open table: cannot hit 8-ball first
      if (shotResult.firstContactBallId === 8 && !foul) {
        foul = true;
        foulReason = 'Cannot strike the 8-ball first on an open table';
      }
    }

    // Cushion contact after first contact rule
    if (
      !foul &&
      prevState.rules.requireCushionAfterContact &&
      pocketed.length === 0 &&
      shotResult.cushionContactsAfterFirstHit === 0
    ) {
      foul = true;
      foulReason = 'No ball hit a rail or pocket after contact';
    }
  }

  // 3. Evaluate 8-ball pocketed (Win / Loss)
  if (pocketedEight) {
    let winner: 0 | 1;
    let winReason: MatchState['winReason'];
    let msg: string;

    if (wasBreak && !foul) {
      // Standard friendly/club rule: legal 8-ball on the break wins
      winner = pIdx;
      winReason = 'eight_ball_legal';
      msg = `${shooter.name} wins on the break!`;
    } else if (!onEightBall) {
      winner = oppIdx;
      winReason = 'eight_ball_early_opponent';
      msg = `Illegal early 8-ball! ${players[oppIdx].name} wins.`;
    } else if (shotResult.cueScratched) {
      winner = oppIdx;
      winReason = 'eight_ball_scratch_opponent';
      msg = `Scratch on the 8-ball! ${players[oppIdx].name} wins.`;
    } else if (foul) {
      winner = oppIdx;
      winReason = 'eight_ball_foul_opponent';
      msg = `Foul on the 8-ball! ${players[oppIdx].name} wins.`;
    } else {
      winner = pIdx;
      winReason = 'eight_ball_legal';
      msg = `${shooter.name} pockets the 8-ball to win!`;
    }

    if (!foul) shooter.ballsPocketed += 1;
    else shooter.fouls += 1;

    return {
      nextState: {
        ...prevState,
        sequence: prevState.sequence + 1,
        processedCommandIds: commandId
          ? [...prevState.processedCommandIds, commandId]
          : prevState.processedCommandIds,
        balls,
        players,
        phase: 'finished',
        gameplayPhase: 'MATCH_COMPLETE',
        isBreakShot: false,
        winner,
        winReason,
        lastFoul: foulReason,
        lastEventMessage: msg,
        ballInHand: false,
        ballInHandKitchenOnly: false,
        pocketedHistory: [...prevState.pocketedHistory, ...pocketed],
        endedAt: Date.now(),
        turnStartedAt: null,
        turnExpiresAt: null,
        turnRemainingMs: 0,
      },
      foul,
      foulReason,
      switchedTurn: false,
      assignedGroup: null,
      matchEnded: true,
      legalPocketedIds: winner === pIdx ? [8] : [],
    };
  }

  // 4. Handle open-table group assignment (non-break shots only; table stays open after break)
  let openTable = prevState.openTable;
  if (!wasBreak && openTable && !foul && pocketedNonEight.length > 0) {
    const firstGroup = getBallGroup(pocketedNonEight[0]);
    if (firstGroup) {
      assignedGroup = firstGroup;
      shooter.group = firstGroup;
      players[oppIdx].group = firstGroup === 'solids' ? 'stripes' : 'solids';
      openTable = false;
    }
  }

  // 5. Determine legal pockets & turn switching
  let legalPocketedIds: number[] = [];
  if (!foul && pocketedNonEight.length > 0) {
    if (wasBreak || prevState.openTable) {
      legalPocketedIds = pocketedNonEight;
    } else {
      legalPocketedIds = pocketedNonEight.filter((id) => getBallGroup(id) === shooter.group);
    }
  }

  const keepsTurn = !foul && legalPocketedIds.length > 0;
  const switchedTurn = !keepsTurn;
  const nextPlayer: 0 | 1 = switchedTurn ? oppIdx : pIdx;

  if (foul) {
    shooter.fouls += 1;
    shooter.currentRun = 0;
  } else if (legalPocketedIds.length > 0) {
    shooter.ballsPocketed += legalPocketedIds.length;
    shooter.currentRun += legalPocketedIds.length;
    shooter.bestRun = Math.max(shooter.bestRun, shooter.currentRun);
  } else {
    shooter.currentRun = 0;
  }

  // Respawn cue ball at a safe legal spot if scratched OR if current position violates placement zone (e.g. past head string after illegal break)
  const ballInHandKitchenOnly =
    foul && wasBreak && prevState.rules.ballInHandBehindHeadStringOnBreakFoul;
  if (foul) {
    const cue = balls.find((b) => b.id === 0)!;
    const needsRespawn =
      shotResult.cueScratched ||
      cue.pocketed ||
      !isValidCuePlacement(balls, cue.x, cue.z, ballInHandKitchenOnly, HEAD_STRING_X);
    if (needsRespawn) {
      const safe = findSafeCueRespawnSpot(balls, ballInHandKitchenOnly);
      cue.pocketed = false;
      cue.pocketIndex = null;
      cue.x = safe.x;
      cue.z = safe.z;
      cue.vx = 0;
      cue.vz = 0;
      cue.wx = 0;
      cue.wy = 0;
      cue.wz = 0;
    }
  }

  const nextShooterOnEight = isPlayerOnEightBall(balls, players[nextPlayer].group);
  let message = '';
  if (foul && foulReason) {
    message = `Foul: ${foulReason} — Ball in hand for ${players[nextPlayer].name}`;
  } else if (assignedGroup) {
    message = `${shooter.name} takes ${assignedGroup.toUpperCase()} — Shoot again!`;
  } else if (keepsTurn && nextShooterOnEight) {
    message = `8 BALL — FINAL TARGET for ${shooter.name}`;
  } else if (keepsTurn) {
    message = `${shooter.name} pockets ${legalPocketedIds.length} — Shoot again!`;
  } else if (nextShooterOnEight) {
    message = `8 BALL — FINAL TARGET for ${players[nextPlayer].name}`;
  } else {
    message = `${players[nextPlayer].name}'s turn`;
  }

  return {
    nextState: {
      ...prevState,
      sequence: prevState.sequence + 1,
      processedCommandIds: commandId
        ? [...prevState.processedCommandIds, commandId]
        : prevState.processedCommandIds,
      balls,
      players,
      currentPlayer: nextPlayer,
      isBreakShot: false,
      openTable,
      turnNumber: switchedTurn ? prevState.turnNumber + 1 : prevState.turnNumber,
      ballInHand: foul,
      ballInHandKitchenOnly,
      phase: foul ? 'ball_in_hand' : 'aiming',
      gameplayPhase: foul ? 'CUE_BALL_PLACEMENT' : 'AIMING',
      lastFoul: foulReason,
      lastEventMessage: message,
      pocketedHistory: [...prevState.pocketedHistory, ...pocketed],
      turnStartedAt: Date.now(),
      turnExpiresAt: Date.now() + (prevState.turnDurationMs || TURN_DURATION_MS),
      turnRemainingMs: prevState.turnDurationMs || TURN_DURATION_MS,
    },
    foul,
    foulReason,
    switchedTurn,
    assignedGroup,
    matchEnded: false,
    legalPocketedIds,
  };
}
