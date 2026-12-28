import type {
  AIDifficulty,
  AdminConfigState,
  GameMode,
  GameSettings,
  Language,
  MockFriend,
  PlayerStatsStore,
  PrivateRoomState,
  ScreenOrientationPreference,
} from './types';

const STATS_KEY = 'playcircle_pool_stats_v1';
const SETTINGS_KEY = 'playcircle_pool_settings_v1';
const ADMIN_KEY = 'playcircle_pool_admin_v1';

export function detectDefaultGraphicsQuality(): GameSettings['graphics'] {
  try {
    const cores = navigator.hardwareConcurrency || 4;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isMobile && cores <= 4) return 'medium';
    if (!isMobile && cores >= 8) return 'ultra';
    return 'high';
  } catch {
    return 'high';
  }
}

export const DEFAULT_SETTINGS: GameSettings = {
  language: 'en',
  graphics: detectDefaultGraphicsQuality(),
  guidelineLength: 0.92,
  guidelineEnabled: true,
  trajectoryAssist: true,
  bankShotEnabled: true,
  aimSensitivity: 1.0,
  cameraDistance: 1.0,
  cameraSensitivity: 1.0,
  soundEnabled: true,
  musicEnabled: false,
  volume: 0.72,
  hapticsEnabled: true,
  reducedMotion: false,
  cueSkinId: 'classic_maple',
  tableSkinId: 'tournament_emerald',
  environmentPreset: 'classic_club',
  cameraMode: 'standard',
  screenOrientation: 'landscape',
};

export const DEFAULT_STATS: PlayerStatsStore = {
  realMatchesPlayed: 0,
  realWins: 0,
  realLosses: 0,
  realStreak: 0,
  realBestStreak: 0,
  rating: 1250,
  aiMatchesPlayed: 0,
  aiWins: 0,
  aiLosses: 0,
  aiByDifficulty: {
    beginner: { played: 0, wins: 0 },
    easy: { played: 0, wins: 0 },
    medium: { played: 0, wins: 0 },
    hard: { played: 0, wins: 0 },
    expert: { played: 0, wins: 0 },
  },
  friendsMatchesPlayed: 0,
  friendsWins: 0,
  unlockedCueIds: ['classic_maple', 'royal_ebony'],
  unlockedTableIds: ['tournament_emerald', 'championship_blue'],
  coins: 1200,
  recentMatches: [],
};

export const DEFAULT_ADMIN: AdminConfigState = {
  poolEnabled: true,
  maintenanceMode: false,
  appVersion: '1.2.0-web',
  aiDifficultyScale: 1.0,
  antiCheatFlagCount: 0,
  revenueSplit: {
    creatorPercent: 20,
    eligibleUserPercent: 5,
    platformPercent: 75,
  },
  auditLogs: [
    {
      id: 'aud_init_1',
      timestamp: new Date().toISOString(),
      actor: 'System',
      role: 'SYSTEM',
      action: 'GAME_MODULE_BOOT',
      detail: 'PlayCircle 8-Ball Pool physics v1.2.0 initialized (local sandbox mode).',
      severity: 'info',
    },
  ],
};

/** Simulated friends directory representing existing PlayCircle friend list integration adapter */
export const MOCK_FRIENDS: MockFriend[] = [
  { id: 'fr_1', playerId: 'PC-4092', name: 'Aarav Sharma', rating: 1380, status: 'online' },
  { id: 'fr_2', playerId: 'PC-7714', name: 'Priya Nair', rating: 1295, status: 'online' },
  { id: 'fr_3', playerId: 'PC-2851', name: 'Rohan Mehta', rating: 1460, status: 'in_match' },
  { id: 'fr_4', playerId: 'PC-9130', name: 'Ananya Verma', rating: 1180, status: 'idle' },
];

export function normalizeScreenOrientation(value: unknown): ScreenOrientationPreference {
  return value === 'portrait' ? 'portrait' : 'landscape';
}

export function resolveEffectiveOrientation(
  preference: ScreenOrientationPreference,
  viewportW: number,
  viewportH: number,
): { effective: ScreenOrientationPreference; usePortraitStage: boolean } {
  const safeW = Math.max(1, viewportW);
  const safeH = Math.max(1, viewportH);
  const viewportIsWide = safeW > safeH * 1.15;
  const viewportIsPortrait = safeW < safeH * 1.05;

  if (preference === 'portrait') {
    // On wide desktop/web browsers, present a centered 9:16 portrait stage so portrait is truly playable.
    return {
      effective: 'portrait',
      usePortraitStage: viewportIsWide,
    };
  }
  // Landscape preference (DEFAULT): fill full viewport; keep portrait framing fallback if a narrow device cannot rotate.
  return {
    effective: viewportIsPortrait ? 'portrait' : 'landscape',
    usePortraitStage: false,
  };
}

/**
 * Progressive-enhancement orientation lock for Android / mobile WebViews that support it.
 * Silently no-ops on Windows/desktop browsers where orientation locking is unsupported.
 */
export function tryApplyNativeOrientationLock(pref: ScreenOrientationPreference): void {
  try {
    if (typeof window === 'undefined' || typeof screen === 'undefined') return;
    const isTouchMobile =
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    if (!isTouchMobile) return;

    const orientationApi = screen.orientation as ScreenOrientation & {
      lock?: (orientation: 'landscape' | 'portrait') => Promise<void>;
    };
    if (typeof orientationApi?.lock === 'function') {
      const p = orientationApi.lock(pref);
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Expected when not in fullscreen or disallowed by host browser
        });
      }
    }
  } catch {
    // Never throw on unsupported desktop or embedded browsers
  }
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const merged: GameSettings = { ...DEFAULT_SETTINGS, ...parsed };
    // Migrate legacy 'cinematic' preset name cleanly to V2 'standard'
    if ((merged.cameraMode as string) === 'cinematic') {
      merged.cameraMode = 'standard';
    }
    if (
      merged.cameraMode !== 'standard' &&
      merged.cameraMode !== 'precision' &&
      merged.cameraMode !== 'topdown' &&
      merged.cameraMode !== 'follow'
    ) {
      merged.cameraMode = 'standard';
    }
    merged.volume = Number.isFinite(merged.volume)
      ? Math.max(0, Math.min(1, merged.volume))
      : DEFAULT_SETTINGS.volume;
    merged.musicEnabled = Boolean(merged.musicEnabled);
    merged.reducedMotion = Boolean(merged.reducedMotion);
    merged.screenOrientation = normalizeScreenOrientation(merged.screenOrientation);
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function triggerHaptic(pattern: number | number[], enabled = true): boolean {
  if (!enabled || typeof navigator === 'undefined') return false;
  try {
    if (typeof navigator.vibrate === 'function') {
      return Boolean(navigator.vibrate(pattern));
    }
  } catch {
    // Unsupported or blocked by browser permissions
  }
  return false;
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function loadStats(): PlayerStatsStore {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { ...DEFAULT_STATS, aiByDifficulty: { ...DEFAULT_STATS.aiByDifficulty } };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATS,
      ...parsed,
      aiByDifficulty: { ...DEFAULT_STATS.aiByDifficulty, ...(parsed.aiByDifficulty || {}) },
    };
  } catch {
    return { ...DEFAULT_STATS, aiByDifficulty: { ...DEFAULT_STATS.aiByDifficulty } };
  }
}

export function saveStats(stats: PlayerStatsStore): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

/**
 * Record match completion strictly separating AI practice from real-player rankings & coins.
 * AI matches NEVER inflate human rankings, creator metrics, or monetized rewards.
 */
export function recordMatchOutcome(
  current: PlayerStatsStore,
  entry: {
    id: string;
    mode: GameMode;
    opponentName: string;
    aiDifficulty?: AIDifficulty;
    won: boolean;
    reason: string;
    pocketed: number;
    shots: number;
    isSimulatedOnline: boolean;
  },
): PlayerStatsStore {
  const next: PlayerStatsStore = {
    ...current,
    aiByDifficulty: { ...current.aiByDifficulty },
    recentMatches: [
      { ...entry, date: new Date().toLocaleDateString() },
      ...current.recentMatches.slice(0, 14),
    ],
  };

  if (entry.mode === 'ai') {
    next.aiMatchesPlayed += 1;
    if (entry.won) next.aiWins += 1;
    else next.aiLosses += 1;
    const diff = entry.aiDifficulty ?? 'medium';
    const prevDiff = next.aiByDifficulty[diff] ?? { played: 0, wins: 0 };
    next.aiByDifficulty[diff] = {
      played: prevDiff.played + 1,
      wins: prevDiff.wins + (entry.won ? 1 : 0),
    };
  } else if (entry.mode === 'local') {
    // Local 2-player tracked separately from online rated earnings
    next.friendsMatchesPlayed += 1;
    if (entry.won) next.friendsWins += 1;
  } else if (!entry.isSimulatedOnline) {
    // Real live online matches only (never triggered by simulated queue!)
    next.realMatchesPlayed += 1;
    if (entry.won) {
      next.realWins += 1;
      next.realStreak += 1;
      next.realBestStreak = Math.max(next.realBestStreak, next.realStreak);
      next.rating += 18;
    } else {
      next.realLosses += 1;
      next.realStreak = 0;
      next.rating = Math.max(800, next.rating - 14);
    }
  }

  saveStats(next);
  return next;
}

export function loadAdminConfig(): AdminConfigState {
  try {
    const raw = localStorage.getItem(ADMIN_KEY);
    if (!raw) return { ...DEFAULT_ADMIN, auditLogs: [...DEFAULT_ADMIN.auditLogs] };
    return { ...DEFAULT_ADMIN, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_ADMIN, auditLogs: [...DEFAULT_ADMIN.auditLogs] };
  }
}

export function saveAdminConfig(cfg: AdminConfigState): void {
  try {
    localStorage.setItem(ADMIN_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function appendAuditLog(
  cfg: AdminConfigState,
  action: string,
  detail: string,
  severity: 'info' | 'warn' = 'info',
): AdminConfigState {
  const next: AdminConfigState = {
    ...cfg,
    auditLogs: [
      {
        id: `aud_${Date.now()}_${Math.floor(Math.random() * 999)}`,
        timestamp: new Date().toISOString(),
        actor: 'Super Admin (Preview)',
        role: 'SUPER_ADMIN',
        action,
        detail,
        severity,
      },
      ...cfg.auditLogs.slice(0, 39),
    ],
  };
  saveAdminConfig(next);
  return next;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function createSimulatedPrivateRoom(hostName = 'You'): PrivateRoomState {
  return {
    roomCode: generateRoomCode(),
    hostName,
    guestName: null,
    hostReady: true,
    guestReady: false,
    expiresAt: Date.now() + 15 * 60 * 1000,
    invitedFriendIds: [],
  };
}

/** English & Hindi Localization dictionary */
const I18N = {
  en: {
    playNow: 'Play Now',
    lobby: 'Lobby',
    shoot: 'Shoot',
    power: 'Power',
    spin: 'Spin',
    resetSpin: 'Center',
    camera3d: 'Standard',
    cameraPrecision: 'Precision',
    cameraTop: 'Overhead',
    cameraFollow: 'Follow',
    pause: 'Pause',
    resume: 'Resume',
    restart: 'Restart Match',
    mainTitle: 'Title Screen',
    openTable: 'Open Table',
    solids: 'Solids',
    stripes: 'Stripes',
    eightBall: '8-Ball',
    ballInHand: 'Ball in Hand — Drag to Place',
    ballInHandKitchen: 'Ball in Hand — Behind Head String',
    victory: 'Victory',
    defeat: 'Match Complete',
    playAgain: 'Play Again',
    shots: 'Shots',
    pocketed: 'Pocketed',
    fouls: 'Fouls',
    bestRun: 'Best Run',
    controlHint: 'Drag to Aim · Pull / Space Shoot · C Camera · M Mute · Esc Pause',
    aiThinking: 'AI is lining up shot...',
    hideDock: 'Hide',
    showDock: 'Controls',
    confirmPlacement: 'Confirm Placement',
    resetCue: 'Center',
    invalidPlacement: 'Move cue ball to an open green spot',
    orbitMode: 'Orbit',
    aimMode: 'Aim',
    fineAim: 'Fine',
    sensitivity: 'Aim Speed',
    onEight: '8 BALL — FINAL TARGET',
    leftLabel: 'left',
    yourTurn: 'Your Turn',
    oppTurn: 'Turn',
    settings: 'Settings',
    orientation: 'Game Screen Orientation',
    landscape: 'Landscape (Horizontal)',
    portrait: 'Portrait (Vertical)',
    aimAssist: 'Aim Assist',
    guideline: 'Guideline',
    bankShot: 'Bank Shot',
    timeOutBanner: "TIME OUT — OPPONENT'S TURN",
    chat: 'Chat',
    menu: 'Menu',
    vs: 'VS',
    returnToPlayCircle: 'Return to PlayCircle',
  },
  hi: {
    playNow: 'खेलें',
    lobby: 'लॉबी',
    shoot: 'शॉट मारें',
    power: 'ताकत',
    spin: 'स्पिन',
    resetSpin: 'केंद्र',
    camera3d: 'स्टैंडर्ड',
    cameraPrecision: 'प्रिसीज़न',
    cameraTop: 'ओवरहेड',
    cameraFollow: 'फॉलो',
    pause: 'रोकें',
    resume: 'जारी रखें',
    restart: 'फिर से शुरू करें',
    mainTitle: 'मुख्य स्क्रीन',
    openTable: 'ओपन टेबल',
    solids: 'सॉलिड्स (1-7)',
    stripes: 'स्ट्राइप्स (9-15)',
    eightBall: '8-बॉल',
    ballInHand: 'बॉल-इन-हैंड — रखने के लिए खींचें',
    ballInHandKitchen: 'बॉल-इन-हैंड — हेड स्ट्रिंग के पीछे',
    victory: 'विजय!',
    defeat: 'मैच समाप्त',
    playAgain: 'फिर खेलें',
    shots: 'शॉट्स',
    pocketed: 'पॉकेट',
    fouls: 'फाउल',
    bestRun: 'सर्वश्रेष्ठ रन',
    controlHint: 'ड्रैग निशाना · स्पेस शॉट · C कैमरा · M म्यूट · Esc रोकें',
    aiThinking: 'AI शॉट लगा रहा है...',
    hideDock: 'छुपाएं',
    showDock: 'कंट्रोल',
    confirmPlacement: 'पोज़िशन पक्का करें',
    resetCue: 'केंद्र',
    invalidPlacement: 'क्यू बॉल को खुली हरी जगह पर रखें',
    orbitMode: 'ऑर्बिट',
    aimMode: 'निशाना',
    fineAim: 'सूक्ष्म',
    sensitivity: 'निशाना गति',
    onEight: '8 बॉल — अंतिम लक्ष्य',
    leftLabel: 'शेष',
    yourTurn: 'आपकी बारी',
    oppTurn: 'बारी',
    settings: 'सेटिंग्स',
    orientation: 'गेम स्क्रीन ओरिएंटेशन',
    landscape: 'लैंडस्केप (क्षैतिज)',
    portrait: 'पोर्ट्रेट (ऊर्ध्वाधर)',
    aimAssist: 'निशाना सहायता',
    guideline: 'गाइडलाइन',
    bankShot: 'बैंक शॉट',
    timeOutBanner: 'समय समाप्त — विपक्षी की बारी',
    chat: 'चैट',
    menu: 'मेनू',
    vs: 'VS',
    returnToPlayCircle: 'PlayCircle पर लौटें',
  },
} as const;

export type TranslationKey = keyof typeof I18N.en;

export function t(lang: Language, key: TranslationKey): string {
  return I18N[lang][key] ?? I18N.en[key];
}
