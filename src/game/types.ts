export type BallGroup = 'solids' | 'stripes';

export type AIDifficulty = 'beginner' | 'easy' | 'medium' | 'hard' | 'expert';

export type GameMode =
  | 'ai'
  | 'local'
  | 'quick_match'
  | 'private_room';

export type CameraMode = 'standard' | 'precision' | 'topdown' | 'follow';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type Language = 'en' | 'hi';

export type ScreenOrientationPreference = 'landscape' | 'portrait';

export type AppScreen = 'title' | 'playing' | 'paused' | 'gameover';

export type GameplayPhase =
  | 'BREAK_SETUP'
  | 'CUE_BALL_PLACEMENT'
  | 'AIMING'
  | 'SHOT_POWER'
  | 'SHOT_EXECUTION'
  | 'BALLS_MOVING'
  | 'TURN_TRANSITION'
  | 'MATCH_COMPLETE';

export type MatchPhase =
  | 'aiming'
  | 'shooting'
  | 'simulating'
  | 'ai_thinking'
  | 'ball_in_hand'
  | 'finished';

export interface BallState {
  id: number; // 0 = cue ball, 1-7 = solids, 8 = eight ball, 9-15 = stripes
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Angular velocity (wx, wy, wz) where wy = sidespin (English), wx/wz = rolling spin */
  wx: number;
  wy: number;
  wz: number;
  pocketed: boolean;
  pocketIndex: number | null;
  /** Orientation quaternion [x, y, z, w] for crisp 3D rolling visuals */
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface SpinInput {
  /** -1 (left English) to +1 (right English) */
  x: number;
  /** -1 (backspin / draw) to +1 (topspin / follow) */
  y: number;
}

export interface ShotCommand {
  commandId: string;
  sequence: number;
  playerIndex: 0 | 1;
  angle: number; // radians in XZ plane: vx = cos(angle), vz = sin(angle)
  power: number; // 0.05 to 1.0
  spin: SpinInput;
  timestamp: number;
}

export interface PhysicsEvent {
  type: 'ball_ball' | 'cushion' | 'pocket' | 'cue_strike';
  time: number;
  ballA: number;
  ballB?: number;
  pocketIndex?: number;
  x: number;
  z: number;
  intensity: number; // 0..1 normalized impact energy
}

export interface ShotResult {
  balls: BallState[];
  events: PhysicsEvent[];
  firstContactBallId: number | null;
  pocketedIds: number[];
  cueScratched: boolean;
  cushionContactsAfterFirstHit: number;
  breakRailHitBallIds: number[];
  settled: boolean;
  duration: number;
}

export interface AimPrediction {
  cueStartX: number;
  cueStartZ: number;
  hitX: number;
  hitZ: number;
  targetBallId: number | null;
  targetStartX: number;
  targetStartZ: number;
  targetEndX: number;
  targetEndZ: number;
  targetDirX: number;
  targetDirZ: number;
  targetPocketIndex: number | null;
  deflectDirX: number;
  deflectDirZ: number;
  deflectEndX: number;
  deflectEndZ: number;
  hitCushion: boolean;
  hitPocketIndex: number | null;
  reboundPocketIndex: number | null;
  distance: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  isAI: boolean;
  aiDifficulty?: AIDifficulty;
  group: BallGroup | null;
  rating: number;
  shotsTaken: number;
  ballsPocketed: number;
  fouls: number;
  currentRun: number;
  bestRun: number;
}

export interface RulesConfig {
  requireBreakRailCount: number;
  requireCushionAfterContact: boolean;
  ballInHandBehindHeadStringOnBreakFoul: boolean;
  eightBallCallPocket: boolean;
}

export interface MatchState {
  matchId: string;
  mode: GameMode;
  physicsVersion: string;
  sequence: number;
  processedCommandIds: string[];
  phase: MatchPhase;
  gameplayPhase: GameplayPhase;
  balls: BallState[];
  players: [PlayerInfo, PlayerInfo];
  currentPlayer: 0 | 1;
  isBreakShot: boolean;
  openTable: boolean;
  turnNumber: number;
  ballInHand: boolean;
  ballInHandKitchenOnly: boolean;
  winner: 0 | 1 | null;
  winReason:
    | 'eight_ball_legal'
    | 'eight_ball_early_opponent'
    | 'eight_ball_scratch_opponent'
    | 'eight_ball_foul_opponent'
    | 'forfeit'
    | null;
  lastFoul: string | null;
  lastEventMessage: string;
  pocketedHistory: number[];
  startedAt: number;
  endedAt: number | null;
  turnDurationMs: number;
  turnStartedAt: number | null;
  turnExpiresAt: number | null;
  turnRemainingMs: number;
  lastTimeoutTurnKey: string | null;
  rules: RulesConfig;
  isSimulatedOnline: boolean;
  roomCode?: string;
}

export interface ShotEvaluationResult {
  nextState: MatchState;
  foul: boolean;
  foulReason: string | null;
  switchedTurn: boolean;
  assignedGroup: BallGroup | null;
  matchEnded: boolean;
  legalPocketedIds: number[];
}

export interface AIShotPlan {
  angle: number;
  power: number;
  spin: SpinInput;
  targetBallId: number | null;
  targetPocketIndex: number | null;
  isSafety: boolean;
  confidence: number;
  cuePlacement?: { x: number; z: number };
}

export interface CueSkin {
  id: string;
  name: string;
  nameHi: string;
  cost: number;
  shaftColor: string;
  buttColor: string;
  wrapColor: string;
  accentColor: string;
  tipColor: string;
  powerBonusLabel: string; // cosmetic only — physics stay fair!
}

export interface TableSkin {
  id: string;
  name: string;
  nameHi: string;
  cost: number;
  feltColor: string;
  feltDarkColor: string;
  woodColor: string;
  railColor: string;
  trimColor: string;
  environmentPreset: EnvironmentPresetId;
}

export type EnvironmentPresetId =
  | 'classic_club'
  | 'championship_arena'
  | 'midnight_lounge'
  | 'practice_room';

export interface GameSettings {
  language: Language;
  graphics: GraphicsQuality;
  guidelineLength: number; // 0.35 to 1.0
  guidelineEnabled: boolean; // primary cue-ball aiming line toggle
  trajectoryAssist: boolean; // optional target/deflection prediction lines & contact pip
  bankShotEnabled: boolean; // optional cushion rebound bank-shot prediction line
  aimSensitivity: number; // 0.4 to 1.8
  cameraDistance: number; // 0.72 to 1.45 (immersive player view distance multiplier)
  cameraSensitivity: number; // 0.4 to 1.8 (camera orbit/follow sensitivity)
  soundEnabled: boolean;
  musicEnabled: boolean;
  volume: number; // 0 to 1
  hapticsEnabled: boolean;
  reducedMotion: boolean;
  cueSkinId: string;
  tableSkinId: string;
  environmentPreset: EnvironmentPresetId;
  cameraMode: CameraMode;
  screenOrientation: ScreenOrientationPreference;
}

export interface PlayerStatsStore {
  realMatchesPlayed: number;
  realWins: number;
  realLosses: number;
  realStreak: number;
  realBestStreak: number;
  rating: number;
  aiMatchesPlayed: number;
  aiWins: number;
  aiLosses: number;
  aiByDifficulty: Record<AIDifficulty, { played: number; wins: number }>;
  friendsMatchesPlayed: number;
  friendsWins: number;
  unlockedCueIds: string[];
  unlockedTableIds: string[];
  coins: number;
  recentMatches: Array<{
    id: string;
    date: string;
    mode: GameMode;
    opponentName: string;
    aiDifficulty?: AIDifficulty;
    won: boolean;
    reason: string;
    pocketed: number;
    shots: number;
    isSimulatedOnline: boolean;
  }>;
}

export interface AdminAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: 'SUPER_ADMIN' | 'SYSTEM';
  action: string;
  detail: string;
  severity: 'info' | 'warn';
}

export interface AdminConfigState {
  poolEnabled: boolean;
  maintenanceMode: boolean;
  appVersion: string;
  aiDifficultyScale: number;
  antiCheatFlagCount: number;
  revenueSplit: {
    creatorPercent: number;
    eligibleUserPercent: number;
    platformPercent: number;
  };
  auditLogs: AdminAuditEntry[];
}

export interface MockFriend {
  id: string;
  playerId: string;
  name: string;
  rating: number;
  status: 'online' | 'in_match' | 'idle';
}

export interface PrivateRoomState {
  roomCode: string;
  hostName: string;
  guestName: string | null;
  hostReady: boolean;
  guestReady: boolean;
  expiresAt: number;
  invitedFriendIds: string[];
}
