import type {
  AIDifficulty,
  CueSkin,
  EnvironmentPresetId,
  RulesConfig,
  TableSkin,
} from './types';

export const PHYSICS_VERSION = '1.2.0';

/**
 * Standard 9-foot tournament pool table physical dimensions (meters).
 * Table lies in the XZ plane centered at (0, 0).
 * X runs along table length (-HALF_LENGTH to +HALF_LENGTH).
 * Z runs along table width (-HALF_WIDTH to +HALF_WIDTH).
 */
export const TABLE_LENGTH = 2.54; // 100 inches playing surface
export const TABLE_WIDTH = 1.27; // 50 inches playing surface
export const HALF_LENGTH = TABLE_LENGTH / 2; // 1.27m
export const HALF_WIDTH = TABLE_WIDTH / 2; // 0.635m

export const BALL_RADIUS = 0.028575; // 2.25 inches diameter (57.15mm)
export const BALL_MASS = 0.17; // 170g phenolic resin ball

export const TABLE_SURFACE_Y = 0.78; // Top of slate/baize from floor y = 0
export const RAIL_HEIGHT = 0.036; // Cushion nose height (~0.63 * diameter * 2)
export const RAIL_WIDTH = 0.14; // Hardwood rail frame thickness

/** Head string (kitchen line) X coordinate: 1/4 table length from negative X end */
export const HEAD_STRING_X = -HALF_LENGTH * 0.5;
/** Foot spot X coordinate: 1/4 table length from positive X end */
export const FOOT_SPOT_X = HALF_LENGTH * 0.5;

export const FIXED_DT = 1 / 240; // Ultra-stable 240Hz deterministic physics step (zero break tunneling)
export const MAX_SIMULATION_TIME = 10.0; // Safety cap per shot (seconds)
export const MAX_SHOT_SPEED = 7.4; // m/s peak break velocity
export const MIN_SHOT_SPEED = 0.48; // m/s soft touch

// Calibrated physical friction & restitution values for crisp tournament pacing
export const SLIDING_FRICTION = 0.22; // Cloth sliding coefficient
export const ROLLING_FRICTION = 0.056; // Worsted baize rolling resistance
export const GRAVITY = 9.81;
export const SPIN_DECAY_Y = 1.8; // Sidespin (English) decay rate on baize (rad/s^2 factor)
export const BALL_RESTITUTION = 0.94; // Phenolic ball-to-ball elasticity
export const CUSHION_RESTITUTION = 0.78; // K-66 rubber cushion rebound
export const CUSHION_SPIN_EFFECT = 0.28; // English lateral kick on rail bounce
export const STOP_SPEED_THRESHOLD = 0.022;
export const STOP_SPIN_THRESHOLD = 0.14;

// 6 tournament pockets (center coordinates just outside the playing edge for natural funnel drop)
export interface PocketDef {
  id: number;
  name: string;
  x: number;
  z: number;
  captureRadius: number;
  isCorner: boolean;
}

export const CORNER_POCKET_RADIUS = 0.068;
export const SIDE_POCKET_RADIUS = 0.064;
export const CORNER_POCKET_OFFSET = 0.014;
export const SIDE_POCKET_OFFSET = 0.026;

export const POCKETS: PocketDef[] = [
  { id: 0, name: 'Top-Left', x: -HALF_LENGTH - CORNER_POCKET_OFFSET, z: -HALF_WIDTH - CORNER_POCKET_OFFSET, captureRadius: CORNER_POCKET_RADIUS, isCorner: true },
  { id: 1, name: 'Top-Side', x: 0, z: -HALF_WIDTH - SIDE_POCKET_OFFSET, captureRadius: SIDE_POCKET_RADIUS, isCorner: false },
  { id: 2, name: 'Top-Right', x: HALF_LENGTH + CORNER_POCKET_OFFSET, z: -HALF_WIDTH - CORNER_POCKET_OFFSET, captureRadius: CORNER_POCKET_RADIUS, isCorner: true },
  { id: 3, name: 'Bottom-Left', x: -HALF_LENGTH - CORNER_POCKET_OFFSET, z: HALF_WIDTH + CORNER_POCKET_OFFSET, captureRadius: CORNER_POCKET_RADIUS, isCorner: true },
  { id: 4, name: 'Bottom-Side', x: 0, z: HALF_WIDTH + SIDE_POCKET_OFFSET, captureRadius: SIDE_POCKET_RADIUS, isCorner: false },
  { id: 5, name: 'Bottom-Right', x: HALF_LENGTH + CORNER_POCKET_OFFSET, z: HALF_WIDTH + CORNER_POCKET_OFFSET, captureRadius: CORNER_POCKET_RADIUS, isCorner: true },
];

/** Opening half-widths along rails where balls pass freely into pockets instead of bouncing */
export const CORNER_MOUTH_GAP = 0.095;
export const SIDE_MOUTH_GAP = 0.072;

export const DEFAULT_RULES: RulesConfig = {
  requireBreakRailCount: 4,
  requireCushionAfterContact: true,
  ballInHandBehindHeadStringOnBreakFoul: true,
  eightBallCallPocket: false,
};

export interface BallPalette {
  id: number;
  hex: string;
  label: string;
  isStripe: boolean;
}

export const BALL_PALETTE: BallPalette[] = [
  { id: 0, hex: '#f6f2e9', label: 'Cue', isStripe: false },
  { id: 1, hex: '#e6b822', label: '1', isStripe: false }, // Yellow
  { id: 2, hex: '#1c4da1', label: '2', isStripe: false }, // Blue
  { id: 3, hex: '#c72c2a', label: '3', isStripe: false }, // Red
  { id: 4, hex: '#522c7a', label: '4', isStripe: false }, // Purple
  { id: 5, hex: '#db631c', label: '5', isStripe: false }, // Orange
  { id: 6, hex: '#15693d', label: '6', isStripe: false }, // Green
  { id: 7, hex: '#7a2021', label: '7', isStripe: false }, // Maroon
  { id: 8, hex: '#141517', label: '8', isStripe: false }, // Eight-ball Black
  { id: 9, hex: '#e6b822', label: '9', isStripe: true },
  { id: 10, hex: '#1c4da1', label: '10', isStripe: true },
  { id: 11, hex: '#c72c2a', label: '11', isStripe: true },
  { id: 12, hex: '#522c7a', label: '12', isStripe: true },
  { id: 13, hex: '#db631c', label: '13', isStripe: true },
  { id: 14, hex: '#15693d', label: '14', isStripe: true },
  { id: 15, hex: '#7a2021', label: '15', isStripe: true },
];

export interface AIProfile {
  id: AIDifficulty;
  name: string;
  nameHi: string;
  rating: number;
  aimErrorRad: number; // Max angular noise (radians)
  powerError: number; // Relative power jitter
  useSpin: boolean;
  considerBanks: boolean;
  considerSafety: boolean;
  positionWeight: number;
  thinkMs: number;
  desc: string;
  descHi: string;
}

export const AI_PROFILES: Record<AIDifficulty, AIProfile> = {
  beginner: {
    id: 'beginner',
    name: 'Beginner',
    nameHi: 'नौसिखिया',
    rating: 850,
    aimErrorRad: 0.085,
    powerError: 0.24,
    useSpin: false,
    considerBanks: false,
    considerSafety: false,
    positionWeight: 0.0,
    thinkMs: 900,
    desc: 'Relaxed pacing with frequent aiming mistakes.',
    descHi: 'आसान खेल और कभी-कभार निशाना चूकता है।',
  },
  easy: {
    id: 'easy',
    name: 'Easy',
    nameHi: 'आसान',
    rating: 1020,
    aimErrorRad: 0.048,
    powerError: 0.16,
    useSpin: false,
    considerBanks: false,
    considerSafety: false,
    positionWeight: 0.15,
    thinkMs: 1000,
    desc: 'Solid straight shots with moderate accuracy.',
    descHi: 'सीधे शॉट्स पर अच्छा नियंत्रण और मध्यम सटीकता।',
  },
  medium: {
    id: 'medium',
    name: 'Medium',
    nameHi: 'मध्यम',
    rating: 1220,
    aimErrorRad: 0.025,
    powerError: 0.10,
    useSpin: true,
    considerBanks: false,
    considerSafety: true,
    positionWeight: 0.35,
    thinkMs: 1100,
    desc: 'Tactical pocket selection and basic cue positioning.',
    descHi: 'समझदार पॉकेट चयन और बेसिक क्यू-बॉल पोज़िशनिंग।',
  },
  hard: {
    id: 'hard',
    name: 'Hard',
    nameHi: 'कठिन',
    rating: 1450,
    aimErrorRad: 0.011,
    powerError: 0.06,
    useSpin: true,
    considerBanks: true,
    considerSafety: true,
    positionWeight: 0.65,
    thinkMs: 1200,
    desc: 'Bank shots, spin control, and smart safety defense.',
    descHi: 'बैंक शॉट्स, स्पिन नियंत्रण और स्मार्ट डिफेंस।',
  },
  expert: {
    id: 'expert',
    name: 'Expert',
    nameHi: 'विशेषज्ञ',
    rating: 1720,
    aimErrorRad: 0.0035,
    powerError: 0.025,
    useSpin: true,
    considerBanks: true,
    considerSafety: true,
    positionWeight: 0.9,
    thinkMs: 1300,
    desc: 'Precision multi-step shot evaluation and advanced spin.',
    descHi: 'सटीक शॉट मूल्यांकन, बैंक शॉट्स और उन्नत स्पिन।',
  },
};

export const CUE_SKINS: CueSkin[] = [
  {
    id: 'classic_maple',
    name: 'Classic Maple',
    nameHi: 'क्लासिक मेपल',
    cost: 0,
    shaftColor: '#c9a16d',
    buttColor: '#4c2615',
    wrapColor: '#1a1c1e',
    accentColor: '#c8a35a',
    tipColor: '#2b618c',
    powerBonusLabel: 'Balanced',
  },
  {
    id: 'royal_ebony',
    name: 'Royal Ebony',
    nameHi: 'रॉयल एबोनी',
    cost: 0,
    shaftColor: '#d0ac7b',
    buttColor: '#171618',
    wrapColor: '#2c221a',
    accentColor: '#cfa963',
    tipColor: '#2b6a9c',
    powerBonusLabel: 'Tournament',
  },
  {
    id: 'rosewood_master',
    name: 'Rosewood Master',
    nameHi: 'रोज़वुड मास्टर',
    cost: 450,
    shaftColor: '#c49b68',
    buttColor: '#631d1c',
    wrapColor: '#171717',
    accentColor: '#d2c1a0',
    tipColor: '#1c6352',
    powerBonusLabel: 'Pro Finish',
  },
  {
    id: 'champagne_carbon',
    name: 'Graphite Brass',
    nameHi: 'ग्रेफाइट ब्रास',
    cost: 750,
    shaftColor: '#2c3136',
    buttColor: '#1a1e22',
    wrapColor: '#3a342a',
    accentColor: '#c8a35a',
    tipColor: '#2b7099',
    powerBonusLabel: 'Low Deflection',
  },
  {
    id: 'ivory_heritage',
    name: 'Heritage Walnut',
    nameHi: 'हेरिटेज वॉलनट',
    cost: 900,
    shaftColor: '#d2b487',
    buttColor: '#54351e',
    wrapColor: '#cfc5b2',
    accentColor: '#be9244',
    tipColor: '#2b618c',
    powerBonusLabel: 'Signature',
  },
];

export const TABLE_SKINS: TableSkin[] = [
  {
    id: 'tournament_emerald',
    name: 'Tournament Emerald',
    nameHi: 'टूर्नामेंट एमराल्ड',
    cost: 0,
    feltColor: '#0e583a',
    feltDarkColor: '#072f1e',
    woodColor: '#442010',
    railColor: '#562914',
    trimColor: '#c9a458',
    environmentPreset: 'classic_club',
  },
  {
    id: 'championship_blue',
    name: 'Championship Blue',
    nameHi: 'चैंपियनशिप ब्लू',
    cost: 0,
    feltColor: '#1c537e',
    feltDarkColor: '#123652',
    woodColor: '#1f2328',
    railColor: '#2a3036',
    trimColor: '#b7bcc2',
    environmentPreset: 'championship_arena',
  },
  {
    id: 'burgundy_parlor',
    name: 'Burgundy Parlor',
    nameHi: 'बरगंडी पार्लर',
    cost: 600,
    feltColor: '#692229',
    feltDarkColor: '#47151a',
    woodColor: '#2f1a11',
    railColor: '#422618',
    trimColor: '#d4af6a',
    environmentPreset: 'midnight_lounge',
  },
  {
    id: 'obsidian_slate',
    name: 'Obsidian Slate',
    nameHi: 'ओब्सीडियन स्लेट',
    cost: 800,
    feltColor: '#2a3539',
    feltDarkColor: '#1b2326',
    woodColor: '#2a221d',
    railColor: '#3a3028',
    trimColor: '#cfa75e',
    environmentPreset: 'practice_room',
  },
];

export const ENVIRONMENT_PRESETS: Record<
  EnvironmentPresetId,
  {
    label: string;
    labelHi: string;
    bgHex: string;
    fogHex: string;
    wallHex: string;
    floorHex: string;
    keyColor: string;
    keyIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    lampGlow: string;
    exposure: number;
  }
> = {
  classic_club: {
    label: 'Classic Club',
    labelHi: 'क्लासिक क्लब',
    bgHex: '#120e0a',
    fogHex: '#120e0a',
    wallHex: '#281e17',
    floorHex: '#352317',
    keyColor: '#f7dec0',
    keyIntensity: 1.45,
    hemiSky: '#7d90a6',
    hemiGround: '#2f1e13',
    hemiIntensity: 0.46,
    lampGlow: '#f5d9a8',
    exposure: 0.90,
  },
  championship_arena: {
    label: 'Tournament Arena',
    labelHi: 'टूर्नामेंट एरिना',
    bgHex: '#0e141c',
    fogHex: '#0e141c',
    wallHex: '#1b2633',
    floorHex: '#242b33',
    keyColor: '#eef3fc',
    keyIntensity: 1.55,
    hemiSky: '#8fafd4',
    hemiGround: '#222933',
    hemiIntensity: 0.56,
    lampGlow: '#e8effa',
    exposure: 0.93,
  },
  midnight_lounge: {
    label: 'Midnight Lounge',
    labelHi: 'मिडनाइट लाउंज',
    bgHex: '#110d12',
    fogHex: '#110d12',
    wallHex: '#251c22',
    floorHex: '#2e201b',
    keyColor: '#f4d2a6',
    keyIntensity: 1.38,
    hemiSky: '#7882a2',
    hemiGround: '#2d1c16',
    hemiIntensity: 0.44,
    lampGlow: '#f2ca94',
    exposure: 0.89,
  },
  practice_room: {
    label: 'Practice Room',
    labelHi: 'प्रैक्टिस रूम',
    bgHex: '#171c20',
    fogHex: '#171c20',
    wallHex: '#30383e',
    floorHex: '#3e332a',
    keyColor: '#f8efe2',
    keyIntensity: 1.52,
    hemiSky: '#a2b2c2',
    hemiGround: '#382f28',
    hemiIntensity: 0.60,
    lampGlow: '#f5e7ce',
    exposure: 0.95,
  },
};
