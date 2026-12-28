import { useCallback, useEffect, useRef, useState } from 'react';
import { AIDifficultyScreen } from './components/AIDifficultyScreen';
import { GameOverModal } from './components/GameOverModal';
import { LobbyModal } from './components/LobbyModal';
import { MainLobbyScreen } from './components/MainLobbyScreen';
import { MatchLoadingOverlay } from './components/MatchLoadingOverlay';
import { MatchmakingScreen } from './components/MatchmakingScreen';
import { ModeSelectionScreen } from './components/ModeSelectionScreen';
import { PauseModal } from './components/PauseModal';
import { PlayingHUD } from './components/PlayingHUD';
import { VSIntroScreen } from './components/VSIntroScreen';
import { AI_PROFILES, CUE_SKINS, TABLE_SKINS } from './game/constants';
import { chooseAIShot } from './game/ai';
import { poolAudio } from './game/audio';
import {
  INITIAL_NAV_STATE,
  buildPendingMatchConfig,
  getArenaLabel,
  getBackTarget,
  isMatchSceneVisible,
  mapNavToAppScreen,
  transitionNav,
} from './game/navigation';
import type { LobbyDrawerTab, NavScreen, NavigationState, PendingMatchConfig } from './game/navigation';
import { PoolScene3D, isWebGLAvailable } from './game/PoolScene3D';
import { PlayCircleHostBridge } from './game/hostBridge';
import {
  confirmCueBallPlacement,
  createInitialMatch,
  evaluateShotRules,
  expireTurnTimeout,
  placeCueBall,
  resetCuePlacement,
  updateCueBallPreview,
  validateShotCommand,
} from './game/rules';
import {
  clearLocalTurnDeadline,
  getAuthoritativeNow,
  getRemainingTurnSeconds,
  pauseTurnTimer,
  persistLocalTurnDeadline,
  resumeTurnTimer,
  startFreshTurnTimer,
  stopTurnTimer,
} from './game/turnTimer';
import {
  appendAuditLog,
  loadAdminConfig,
  loadSettings,
  loadStats,
  recordMatchOutcome,
  resolveEffectiveOrientation,
  saveSettings,
  saveStats,
  triggerHaptic,
  tryApplyNativeOrientationLock,
} from './game/services';
import type {
  AIDifficulty,
  AdminConfigState,
  GameMode,
  GameSettings,
  MatchState,
  PlayerStatsStore,
  ShotCommand,
  ShotResult,
  SpinInput,
} from './game/types';

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<PoolScene3D | null>(null);
  const hostBridgeRef = useRef<PlayCircleHostBridge | null>(null);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [hostConnected, setHostConnected] = useState(false);
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [stats, setStats] = useState<PlayerStatsStore>(() => loadStats());
  const [admin, setAdmin] = useState<AdminConfigState>(() => loadAdminConfig());
  const [initialAutoMatch] = useState<MatchState | null>(() => {
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('autostart') === '1'
    ) {
      return startFreshTurnTimer(
        createInitialMatch({ mode: 'ai', aiDifficulty: 'medium' }),
        getAuthoritativeNow(),
      );
    }
    return null;
  });

  const [nav, setNav] = useState<NavigationState>(() =>
    initialAutoMatch
      ? {
          current: 'ACTIVE_MATCH',
          previous: 'MATCH_LOADING',
          pendingMatch: buildPendingMatchConfig({
            mode: 'ai',
            aiDifficulty: 'medium',
            tableSkinId: settings.tableSkinId,
            fromScreen: 'MAIN_LOBBY',
          }),
          activeSessionId: initialAutoMatch.matchId,
          lastTransitionAt: Date.now(),
          drawerTab: null,
        }
      : INITIAL_NAV_STATE,
  );
  const [windowSize, setWindowSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  const [match, setMatch] = useState<MatchState | null>(() => initialAutoMatch);
  const [power, setPower] = useState(0.68);
  const [spin, setSpin] = useState<SpinInput>({ x: 0, y: 0 });
  const [aimAngle, setAimAngle] = useState(0);
  const [selectedBallId, setSelectedBallId] = useState<number | null>(null);
  const [turnSeconds, setTurnSeconds] = useState(60);
  const [timeoutBannerActive, setTimeoutBannerActive] = useState(false);
  const [chatBubble, setChatBubble] = useState<{ playerIndex: 0 | 1; text: string } | null>(null);
  const [touchMode, setTouchMode] = useState<'aim' | 'orbit'>('aim');
  const [fineAim, setFineAim] = useState(false);
  const [placementValid, setPlacementValid] = useState(true);

  const appScreen = mapNavToAppScreen(nav.current);
  const showMatchCanvas = isMatchSceneVisible(nav.current);

  // Refs for fresh closures inside WebGL callbacks, timers & keyboard/history listeners
  const navRef = useRef(nav);
  navRef.current = nav;
  const matchRef = useRef(match);
  matchRef.current = match;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const powerRef = useRef(power);
  powerRef.current = power;
  const spinRef = useRef(spin);
  spinRef.current = spin;
  const aimAngleRef = useRef(aimAngle);
  aimAngleRef.current = aimAngle;
  const aiTimerRef = useRef<number | null>(null);
  const aiAlignTimerRef = useRef<number | null>(null);
  const timeoutBannerTimerRef = useRef<number | null>(null);
  const chatBubbleTimerRef = useRef<number | null>(null);
  const historySyncingRef = useRef(false);

  const { effective: effectiveOrientation, usePortraitStage } = resolveEffectiveOrientation(
    settings.screenOrientation ?? 'landscape',
    windowSize.w,
    windowSize.h,
  );
  const isPortrait = effectiveOrientation === 'portrait';

  // Track viewport resize & physical mobile rotation cleanly without resetting match state
  useEffect(() => {
    const onResize = () => {
      setWindowSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Safe progressive-enhancement lock for Android/mobile browsers (no-op on desktop)
  useEffect(() => {
    tryApplyNativeOrientationLock(settings.screenOrientation ?? 'landscape');
  }, [settings.screenOrientation]);

  // Sync body dataset attributes for accessibility & verification
  useEffect(() => {
    document.body.dataset.state = appScreen;
    document.body.dataset.nav = nav.current;
    document.body.dataset.phase = match?.gameplayPhase ?? 'IDLE';
    document.body.dataset.orientation = effectiveOrientation;
    document.body.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
  }, [appScreen, nav.current, match?.gameplayPhase, effectiveOrientation, settings.reducedMotion]);

  // Configure procedural Web Audio engine (SFX + optional lounge ambience)
  useEffect(() => {
    poolAudio.configure(settings.soundEnabled, settings.volume, settings.musicEnabled);
  }, [settings.soundEnabled, settings.volume, settings.musicEnabled]);

  // Persist authoritative turn deadline locally so refreshing cannot add extra shot clock time
  useEffect(() => {
    if (!match) {
      clearLocalTurnDeadline();
      return;
    }
    persistLocalTurnDeadline(match);
  }, [match]);

  const clearAllTimers = useCallback(() => {
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    if (aiAlignTimerRef.current !== null) {
      window.clearTimeout(aiAlignTimerRef.current);
      aiAlignTimerRef.current = null;
    }
    if (timeoutBannerTimerRef.current !== null) {
      window.clearTimeout(timeoutBannerTimerRef.current);
      timeoutBannerTimerRef.current = null;
    }
    if (chatBubbleTimerRef.current !== null) {
      window.clearTimeout(chatBubbleTimerRef.current);
      chatBubbleTimerRef.current = null;
    }
  }, []);

  const clearAITimer = useCallback(() => {
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    if (aiAlignTimerRef.current !== null) {
      window.clearTimeout(aiAlignTimerRef.current);
      aiAlignTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearAllTimers, [clearAllTimers]);

  const openDrawer = useCallback((tab: LobbyDrawerTab) => {
    poolAudio.playUiClick();
    setNav((prev) => ({ ...prev, drawerTab: tab }));
  }, []);

  const closeDrawer = useCallback(() => {
    setNav((prev) => ({ ...prev, drawerTab: null }));
  }, []);

  const resetControlState = useCallback(() => {
    setTurnSeconds(60);
    setTimeoutBannerActive(false);
    setChatBubble(null);
    setSelectedBallId(null);
    setSpin({ x: 0, y: 0 });
    setPower(0.68);
    setAimAngle(0);
    setTouchMode('aim');
    setFineAim(false);
    setPlacementValid(true);
    engineRef.current?.setSelectedBallId(null);
    engineRef.current?.setSpin({ x: 0, y: 0 });
    engineRef.current?.setPower(0.68);
    engineRef.current?.setTouchInteractionMode('aim');
    engineRef.current?.setFineAim(false);
  }, []);

  /**
   * Authoritative clean exit back to MAIN_LOBBY:
   * - Stops all pending AI/timer/chat timeouts
   * - Releases the completed or active match session cleanly
   * - Hides the 3D table behind the deep-blue lobby backdrop
   * - Never reopens AI difficulty selection automatically
   */
  const exitToMainLobby = useCallback(() => {
    clearAllTimers();
    clearLocalTurnDeadline();
    poolAudio.playUiClick();
    resetControlState();
    setMatch(null);
    engineRef.current?.setAppMode('title');
    setNav((prev) => transitionNav(prev, 'MAIN_LOBBY', { force: true }));
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [clearAllTimers, resetControlState]);

  const navigateTo = useCallback((target: NavScreen, opts?: { force?: boolean; debounceMs?: number }) => {
    poolAudio.playUiClick();
    if (target === 'MAIN_LOBBY') {
      exitToMainLobby();
      return;
    }
    setNav((prev) =>
      transitionNav(prev, target, {
        debounceMs: opts?.debounceMs ?? 120,
        force: opts?.force,
      }),
    );
  }, [exitToMainLobby]);

  /**
   * Begin a fresh match via VS_INTRO -> MATCH_LOADING -> ACTIVE_MATCH.
   * Ensures every match has a unique sessionId and never creates duplicate active sessions.
   */
  const beginMatchFlow = useCallback(
    (params: {
      mode: GameMode;
      aiDifficulty?: AIDifficulty;
      opponentName?: string;
      opponentRating?: number;
      roomCode?: string;
      isPractice?: boolean;
      isSimulatedOnline?: boolean;
      skipIntro?: boolean;
    }) => {
      if (!admin.poolEnabled || admin.maintenanceMode) return;
      clearAllTimers();
      poolAudio.unlock();
      poolAudio.playUiClick();

      const pending = buildPendingMatchConfig({
        mode: params.mode,
        tableSkinId: settingsRef.current.tableSkinId,
        aiDifficulty: params.aiDifficulty,
        opponentName: params.opponentName,
        opponentRating: params.opponentRating,
        roomCode: params.roomCode,
        isPractice: params.isPractice,
        isSimulatedOnline: params.isSimulatedOnline,
        fromScreen: navRef.current.current,
      });

      if (params.skipIntro) {
        setNav((prev) => ({
          ...transitionNav(prev, 'MATCH_LOADING', {
            pendingMatch: pending,
            activeSessionId: pending.sessionId,
            force: true,
          }),
          drawerTab: null,
        }));
      } else {
        setNav((prev) => ({
          ...transitionNav(prev, 'VS_INTRO', {
            pendingMatch: pending,
            force: true,
          }),
          drawerTab: null,
        }));
      }
    },
    [admin.poolEnabled, admin.maintenanceMode, clearAllTimers],
  );

  const handleLaunchFromLoading = useCallback(() => {
    const pending = navRef.current.pendingMatch;
    if (!pending) {
      exitToMainLobby();
      return;
    }

    clearAllTimers();
    const diff = pending.aiDifficulty ?? 'medium';
    const nextRaw = createInitialMatch({
      mode: pending.mode,
      aiDifficulty: diff,
      playerTwoName: pending.opponentName,
      playerRating: statsRef.current.rating,
      opponentRating: pending.opponentRating,
      isSimulatedOnline: pending.isSimulatedOnline,
      roomCode: pending.roomCode,
    });
    const next = startFreshTurnTimer(nextRaw, getAuthoritativeNow());

    resetControlState();
    setMatch(next);

    engineRef.current?.syncMatchState(next.balls, next.phase, {
      isAITurn: next.players[next.currentPlayer].isAI,
      ballInHand: false,
      kitchenOnly: false,
      gameplayPhase: next.gameplayPhase,
      activeGroup: next.players[next.currentPlayer].group,
      openTable: next.openTable,
      isBreakShot: next.isBreakShot,
    });
    engineRef.current?.setAppMode('playing');

    setNav((prev) =>
      transitionNav(prev, 'ACTIVE_MATCH', {
        activeSessionId: pending.sessionId,
      }),
    );

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [clearAllTimers, exitToMainLobby, resetControlState]);

  const handlePlayAgain = useCallback(() => {
    const prevMatch = matchRef.current;
    const prevPending = navRef.current.pendingMatch;
    const mode: GameMode = prevPending?.mode ?? prevMatch?.mode ?? 'ai';
    const diff: AIDifficulty | undefined =
      prevPending?.aiDifficulty ?? prevMatch?.players[1].aiDifficulty ?? 'medium';

    // Always route through fresh VS_INTRO -> MATCH_LOADING with a brand-new sessionId
    setMatch(null);
    beginMatchFlow({
      mode,
      aiDifficulty: diff,
      opponentName: prevPending?.opponentName ?? prevMatch?.players[1].name,
      opponentRating: prevPending?.opponentRating ?? prevMatch?.players[1].rating,
      roomCode: prevPending?.roomCode ?? prevMatch?.roomCode,
      isPractice: prevPending?.isPractice,
      isSimulatedOnline: prevPending?.isSimulatedOnline ?? prevMatch?.isSimulatedOnline,
    });
  }, [beginMatchFlow]);

  const executeValidatedShot = useCallback(
    (angle: number, shotPower: number, shotSpin: SpinInput, playerIdx: 0 | 1) => {
      const current = matchRef.current;
      const engine = engineRef.current;
      if (!current || !engine) return;
      const now = getAuthoritativeNow();

      const cmd: ShotCommand = {
        commandId: `cmd_${current.matchId}_${current.sequence + 1}_${now}`,
        sequence: current.sequence + 1,
        playerIndex: playerIdx,
        angle,
        power: shotPower,
        spin: shotSpin,
        timestamp: now,
      };
      const check = validateShotCommand(current, cmd);
      if (!check.valid) return;

      engine.setAimAngle(angle);
      engine.setPower(shotPower);
      engine.setSpin(shotSpin);
      setTimeoutBannerActive(false);
      setMatch((prev) =>
        prev
          ? {
              ...stopTurnTimer(prev),
              phase: 'shooting',
              gameplayPhase: 'SHOT_EXECUTION',
            }
          : prev,
      );
      engine.launchShot(cmd.commandId, angle, shotPower, shotSpin);
      triggerHaptic(Math.round(18 + shotPower * 28), settingsRef.current.hapticsEnabled);
    },
    [],
  );

  // Schedule AI shot whenever it becomes the AI's turn in ACTIVE_MATCH
  useEffect(() => {
    clearAITimer();
    if (nav.current !== 'ACTIVE_MATCH' || !match) return;
    const activePlayer = match.players[match.currentPlayer];
    if (
      activePlayer.isAI &&
      (match.phase === 'aiming' || match.phase === 'ball_in_hand') &&
      match.winner === null
    ) {
      const diff = activePlayer.aiDifficulty ?? 'medium';
      const profile = AI_PROFILES[diff];
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              phase: 'ai_thinking',
              gameplayPhase: 'TURN_TRANSITION',
            }
          : prev,
      );

      aiTimerRef.current = window.setTimeout(() => {
        const latest = matchRef.current;
        if (navRef.current.current !== 'ACTIVE_MATCH' || !latest || latest.winner !== null) return;
        const plan = chooseAIShot(latest, diff);

        let working = latest;
        if (latest.ballInHand && plan.cuePlacement) {
          const placed = placeCueBall(latest, plan.cuePlacement.x, plan.cuePlacement.z);
          if (placed.ok) {
            working = placed.state;
            setMatch(working);
            engineRef.current?.syncMatchState(working.balls, 'ai_thinking', {
              isAITurn: true,
              ballInHand: false,
              kitchenOnly: false,
              gameplayPhase: working.gameplayPhase,
              activeGroup: working.players[working.currentPlayer].group,
              openTable: working.openTable,
              isBreakShot: working.isBreakShot,
            });
          }
        }

        engineRef.current?.setAimAngle(plan.angle);
        engineRef.current?.setPower(plan.power);
        engineRef.current?.setSpin(plan.spin);

        aiAlignTimerRef.current = window.setTimeout(() => {
          if (navRef.current.current !== 'ACTIVE_MATCH' || !matchRef.current) return;
          executeValidatedShot(plan.angle, plan.power, plan.spin, working.currentPlayer);
        }, 420);
      }, profile.thinkMs);
    }
    return clearAITimer;
  }, [nav.current, match?.matchId, match?.turnNumber, match?.sequence, match?.currentPlayer, clearAITimer, executeValidatedShot]);

  // Authoritative 60-second turn timer tick
  useEffect(() => {
    if (nav.current !== 'ACTIVE_MATCH' || !match || match.winner !== null) return;
    const id = window.setInterval(() => {
      const cur = matchRef.current;
      if (navRef.current.current !== 'ACTIVE_MATCH' || !cur || cur.winner !== null) return;
      const now = getAuthoritativeNow();
      const nextSec = getRemainingTurnSeconds(cur, now);
      setTurnSeconds((prev) => (prev === nextSec ? prev : nextSec));

      if (
        cur.turnExpiresAt !== null &&
        now >= cur.turnExpiresAt &&
        cur.phase !== 'shooting' &&
        cur.phase !== 'simulating'
      ) {
        const exp = expireTurnTimeout(cur, now);
        if (exp.expired) {
          clearAITimer();
          setMatch(exp.state);
          setSelectedBallId(null);
          engineRef.current?.setSelectedBallId(null);
          setTurnSeconds(getRemainingTurnSeconds(exp.state, now));
          setTimeoutBannerActive(true);
          poolAudio.playFoul();
          if (timeoutBannerTimerRef.current !== null) {
            window.clearTimeout(timeoutBannerTimerRef.current);
          }
          timeoutBannerTimerRef.current = window.setTimeout(() => {
            setTimeoutBannerActive(false);
          }, 3400);
        }
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [nav.current, match?.matchId, match?.winner, clearAITimer]);

  const handleShotComplete = useCallback((result: ShotResult, commandId: string) => {
    const prev = matchRef.current;
    if (!prev || navRef.current.current !== 'ACTIVE_MATCH') return;
    const evalRes = evaluateShotRules(prev, result, commandId);
    setMatch(evalRes.nextState);
    setTurnSeconds(getRemainingTurnSeconds(evalRes.nextState, getAuthoritativeNow()));
    setSpin({ x: 0, y: 0 });
    setSelectedBallId(null);
    engineRef.current?.setSpin({ x: 0, y: 0 });
    engineRef.current?.setSelectedBallId(null);

    if (evalRes.foul && !evalRes.matchEnded) {
      poolAudio.playFoul();
      triggerHaptic([35, 30, 35], settingsRef.current.hapticsEnabled);
    }

    if (evalRes.matchEnded) {
      clearAITimer();
      clearLocalTurnDeadline();
      const winnerIdx = evalRes.nextState.winner ?? 0;
      const p1 = evalRes.nextState.players[0];
      const p2 = evalRes.nextState.players[1];
      if (winnerIdx === 0) {
        poolAudio.playVictory();
        triggerHaptic([40, 40, 80], settingsRef.current.hapticsEnabled);
      } else {
        poolAudio.playDefeat();
        triggerHaptic([70, 50, 70], settingsRef.current.hapticsEnabled);
      }

      const updatedStats = recordMatchOutcome(statsRef.current, {
        id: evalRes.nextState.matchId,
        mode: evalRes.nextState.mode,
        opponentName: p2.name,
        aiDifficulty: p2.aiDifficulty,
        won: winnerIdx === 0,
        reason: evalRes.nextState.winReason ?? 'eight_ball_legal',
        pocketed: p1.ballsPocketed,
        shots: p1.shotsTaken,
        isSimulatedOnline: evalRes.nextState.isSimulatedOnline,
      });
      setStats(updatedStats);
      hostBridgeRef.current?.reportMatchResult({
        matchId: evalRes.nextState.matchId,
        mode: evalRes.nextState.mode,
        winnerSide: evalRes.nextState.winner,
        reason: evalRes.nextState.winReason ?? 'eight_ball_legal',
        sequence: evalRes.nextState.sequence,
      });
      engineRef.current?.setAppMode('gameover');
      setNav((p) => transitionNav(p, 'MATCH_COMPLETE'));
    }
  }, [clearAITimer]);

  const handleHumanShoot = useCallback(() => {
    poolAudio.unlock();
    const m = matchRef.current;
    if (navRef.current.current !== 'ACTIVE_MATCH' || !m) return;
    const active = m.players[m.currentPlayer];
    if (active.isAI) return;
    if (m.ballInHand || m.phase !== 'aiming' || m.gameplayPhase === 'CUE_BALL_PLACEMENT') return;
    executeValidatedShot(aimAngleRef.current, powerRef.current, spinRef.current, m.currentPlayer);
  }, [executeValidatedShot]);

  const handleConfirmPlacement = useCallback(() => {
    if (!matchRef.current) return;
    poolAudio.playUiClick();
    const res = confirmCueBallPlacement(matchRef.current);
    if (!res.ok) return;
    setPlacementValid(true);
    setMatch(res.state);
    engineRef.current?.syncMatchState(res.state.balls, res.state.phase, {
      isAITurn: res.state.players[res.state.currentPlayer].isAI,
      ballInHand: false,
      kitchenOnly: false,
      gameplayPhase: res.state.gameplayPhase,
      activeGroup: res.state.players[res.state.currentPlayer].group,
      openTable: res.state.openTable,
      isBreakShot: res.state.isBreakShot,
    });
  }, []);

  const handleResetPlacement = useCallback(() => {
    if (!matchRef.current) return;
    poolAudio.playUiClick();
    const next = resetCuePlacement(matchRef.current);
    setPlacementValid(true);
    setMatch(next);
    engineRef.current?.syncMatchState(next.balls, next.phase, {
      isAITurn: next.players[next.currentPlayer].isAI,
      ballInHand: next.ballInHand,
      kitchenOnly: next.ballInHandKitchenOnly,
      gameplayPhase: next.gameplayPhase,
      activeGroup: next.players[next.currentPlayer].group,
      openTable: next.openTable,
      isBreakShot: next.isBreakShot,
    });
  }, []);

  const handleSafeAreaChange = useCallback((topPx: number, bottomPx: number, sidePx = 104) => {
    engineRef.current?.setSafeAreaInsets(topPx, bottomPx, sidePx);
  }, []);

  const handleAimDelta = useCallback((deltaRad: number) => {
    engineRef.current?.nudgeAimAngle(deltaRad);
  }, []);

  const handleSendQuickChat = useCallback((text: string) => {
    poolAudio.playUiClick();
    setChatBubble({ playerIndex: 0, text });
    if (chatBubbleTimerRef.current !== null) window.clearTimeout(chatBubbleTimerRef.current);
    chatBubbleTimerRef.current = window.setTimeout(() => setChatBubble(null), 3200);
  }, []);

  const handlePauseGame = useCallback(() => {
    if (navRef.current.current !== 'ACTIVE_MATCH') return;
    const now = getAuthoritativeNow();
    setMatch((prev) => (prev ? pauseTurnTimer(prev, now) : prev));
    engineRef.current?.setAppMode('paused');
    setNav((prev) => transitionNav(prev, 'MATCH_PAUSED'));
  }, []);

  const handleResumeGame = useCallback(() => {
    if (navRef.current.current !== 'MATCH_PAUSED') return;
    const now = getAuthoritativeNow();
    setMatch((prev) => {
      if (!prev) return prev;
      const next = resumeTurnTimer(prev, now);
      setTurnSeconds(getRemainingTurnSeconds(next, now));
      return next;
    });
    engineRef.current?.setAppMode('playing');
    setNav((prev) => transitionNav(prev, 'ACTIVE_MATCH'));
  }, []);

  const handlePowerAdjustingChange = useCallback((active: boolean) => {
    engineRef.current?.setPowerAdjusting(active);
    setMatch((prev) => {
      if (!prev || prev.ballInHand || prev.phase !== 'aiming') return prev;
      const nextGPhase = active ? 'SHOT_POWER' : prev.isBreakShot ? 'BREAK_SETUP' : 'AIMING';
      if (prev.gameplayPhase === nextGPhase) return prev;
      return { ...prev, gameplayPhase: nextGPhase };
    });
  }, []);

  // Browser / Android hardware Back button integration
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (historySyncingRef.current) {
      historySyncingRef.current = false;
      return;
    }
    try {
      const stateTag = nav.drawerTab ? `drawer:${nav.drawerTab}` : nav.current;
      if (window.history.state?.pcState !== stateTag) {
        window.history.pushState({ pcState: stateTag }, '');
      }
    } catch {
      // ignore in restricted sandbox frames
    }
  }, [nav.current, nav.drawerTab]);

  useEffect(() => {
    const onPopState = () => {
      historySyncingRef.current = true;
      const cur = navRef.current;
      if (cur.drawerTab !== null) {
        closeDrawer();
        return;
      }
      const backTarget = getBackTarget(cur);
      if (!backTarget) return;
      if (backTarget === 'MAIN_LOBBY') {
        exitToMainLobby();
      } else if (backTarget === 'MATCH_PAUSED') {
        handlePauseGame();
      } else if (backTarget === 'ACTIVE_MATCH' && cur.current === 'MATCH_PAUSED') {
        handleResumeGame();
      } else {
        setNav((prev) => transitionNav(prev, backTarget, { force: true }));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [closeDrawer, exitToMainLobby, handlePauseGame, handleResumeGame]);

  // Initialize PlayCircle Host Bridge (graceful no-op in standalone browser mode)
  useEffect(() => {
    const bridge = new PlayCircleHostBridge({
      callbacks: {
        onPause: () => handlePauseGame(),
        onResume: () => handleResumeGame(),
        onAuthChange: () => setHostConnected(bridge.getState().connected),
        onSessionRevoked: () => exitToMainLobby(),
        onHostError: (_code, message) => {
          console.warn('[PlayCircle Host]', message);
        },
      },
    });
    hostBridgeRef.current = bridge;
    bridge.start();
    setHostConnected(bridge.getState().connected);
    return () => {
      bridge.dispose();
      hostBridgeRef.current = null;
    };
  }, [exitToMainLobby, handlePauseGame, handleResumeGame]);

  // Mount isolated Three.js canvas once (with graceful WebGL fallback)
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    if (!isWebGLAvailable()) {
      setWebglError('WebGL 3D graphics are unavailable on this browser or device. Please enable hardware acceleration or use a modern Chrome, Edge, Firefox, or Android WebView browser.');
      hostBridgeRef.current?.reportError('WEBGL_UNAVAILABLE', 'WebGL context could not be initialized.');
      return;
    }

    let engine: PoolScene3D;
    try {
      engine = new PoolScene3D(
        host,
        {
          onAimChange: (angle) => {
            aimAngleRef.current = angle;
            setAimAngle(angle);
          },
          onShotComplete: handleShotComplete,
          onCueBallMoved: (x, z) => {
            setMatch((prev) => {
              if (!prev) return prev;
              const res = updateCueBallPreview(prev, x, z);
              return res.ok ? res.state : prev;
            });
          },
          onCuePlacementValidity: (valid) => {
            setPlacementValid(valid);
          },
          onSimulationStart: () => {
            setMatch((prev) =>
              prev
                ? {
                    ...prev,
                    phase: 'simulating',
                    gameplayPhase: 'BALLS_MOVING',
                  }
                : prev,
            );
          },
          onRequestShoot: handleHumanShoot,
          onCameraModeSync: (mode) => {
            setSettings((prev) => {
              const next = { ...prev, cameraMode: mode };
              saveSettings(next);
              return next;
            });
          },
          onTargetBallSelect: (ballId) => {
            setSelectedBallId(ballId);
          },
        },
        settingsRef.current,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to initialize 3D pool renderer.';
      setWebglError(msg);
      hostBridgeRef.current?.reportError('RENDERER_INIT_FAILED', msg);
      return;
    }
    engineRef.current = engine;

    // Sync initial match cleanly when launched via ?autostart=1
    const bootMatch = matchRef.current;
    if (bootMatch && navRef.current.current === 'ACTIVE_MATCH') {
      engine.syncMatchState(bootMatch.balls, bootMatch.phase, {
        isAITurn: bootMatch.players[bootMatch.currentPlayer].isAI,
        ballInHand: false,
        kitchenOnly: false,
        gameplayPhase: bootMatch.gameplayPhase,
        activeGroup: bootMatch.players[bootMatch.currentPlayer].group,
        openTable: bootMatch.openTable,
        isBreakShot: bootMatch.isBreakShot,
      });
      engine.setAppMode('playing');
    } else {
      engine.setAppMode('title');
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleShotComplete, handleHumanShoot]);

  // Sync match state into 3D scene whenever discrete match updates happen
  useEffect(() => {
    if (!match) return;
    const active = match.players[match.currentPlayer];
    engineRef.current?.syncMatchState(match.balls, match.phase, {
      isAITurn: active.isAI,
      ballInHand: match.ballInHand,
      kitchenOnly: match.ballInHandKitchenOnly,
      gameplayPhase: match.gameplayPhase,
      activeGroup: active.group,
      openTable: match.openTable,
      isBreakShot: match.isBreakShot,
    });
  }, [match]);

  // Keep imperative power/spin in sync with 3D cue pullback & tip offset
  useEffect(() => {
    engineRef.current?.setPower(power);
  }, [power]);
  useEffect(() => {
    engineRef.current?.setSpin(spin);
  }, [spin]);

  const toggleCamera = useCallback(() => {
    poolAudio.playUiClick();
    const cur = settingsRef.current.cameraMode;
    const nextMode: GameSettings['cameraMode'] =
      cur === 'standard'
        ? 'precision'
        : cur === 'precision'
          ? 'topdown'
          : cur === 'topdown'
            ? 'follow'
            : 'standard';
    engineRef.current?.setCameraMode(nextMode);
  }, []);

  const handleSetCameraMode = useCallback((mode: GameSettings['cameraMode']) => {
    poolAudio.playUiClick();
    engineRef.current?.setCameraMode(mode);
  }, []);

  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      if (patch.tableSkinId) engineRef.current?.applyTableSkin(patch.tableSkinId);
      if (patch.cueSkinId) engineRef.current?.applyCueSkin(patch.cueSkinId);
      if (patch.environmentPreset) engineRef.current?.applyEnvironment(patch.environmentPreset);
      if (patch.graphics) engineRef.current?.applyGraphicsQuality(patch.graphics);
      if (patch.guidelineLength !== undefined || patch.aimSensitivity !== undefined) {
        engineRef.current?.applyControlSettings(next.guidelineLength, next.aimSensitivity);
      }
      if (patch.guidelineEnabled !== undefined) {
        engineRef.current?.setGuidelineEnabled(patch.guidelineEnabled);
      }
      if (patch.trajectoryAssist !== undefined) {
        engineRef.current?.setTrajectoryAssist(patch.trajectoryAssist);
      }
      if (patch.bankShotEnabled !== undefined) {
        engineRef.current?.setBankShotEnabled(patch.bankShotEnabled);
      }
      if (patch.cameraDistance !== undefined || patch.cameraSensitivity !== undefined) {
        engineRef.current?.applyCameraSettings(
          next.cameraDistance ?? 1.0,
          next.cameraSensitivity ?? 1.0,
        );
      }
      if (patch.screenOrientation !== undefined) {
        engineRef.current?.setScreenOrientation(patch.screenOrientation);
      }
      if (patch.reducedMotion !== undefined) {
        engineRef.current?.setReducedMotion(patch.reducedMotion);
      }
      return next;
    });
  }, []);

  const handleUnlockOrEquipCue = useCallback(
    (cueId: string) => {
      const skin = CUE_SKINS.find((c) => c.id === cueId);
      if (!skin) return;
      if (!statsRef.current.unlockedCueIds.includes(cueId)) {
        if (statsRef.current.coins < skin.cost) return;
        const nextStats: PlayerStatsStore = {
          ...statsRef.current,
          coins: statsRef.current.coins - skin.cost,
          unlockedCueIds: [...statsRef.current.unlockedCueIds, cueId],
        };
        setStats(nextStats);
        saveStats(nextStats);
      }
      updateSettings({ cueSkinId: cueId });
      poolAudio.playUiClick();
    },
    [updateSettings],
  );

  const handleUnlockOrEquipTable = useCallback(
    (tableId: string) => {
      const skin = TABLE_SKINS.find((t) => t.id === tableId);
      if (!skin) return;
      if (!statsRef.current.unlockedTableIds.includes(tableId)) {
        if (statsRef.current.coins < skin.cost) return;
        const nextStats: PlayerStatsStore = {
          ...statsRef.current,
          coins: statsRef.current.coins - skin.cost,
          unlockedTableIds: [...statsRef.current.unlockedTableIds, tableId],
        };
        setStats(nextStats);
        saveStats(nextStats);
      }
      updateSettings({
        tableSkinId: tableId,
        environmentPreset: skin.environmentPreset,
      });
      poolAudio.playUiClick();
    },
    [updateSettings],
  );

  const handleUpdateAdmin = useCallback((action: string, patch: Partial<AdminConfigState>) => {
    setAdmin((prev) =>
      appendAuditLog(
        { ...prev, ...patch },
        action,
        `Updated configuration: ${JSON.stringify(patch)}`,
      ),
    );
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (navRef.current.drawerTab !== null && e.code === 'Escape') {
        closeDrawer();
        return;
      }

      if (navRef.current.current === 'ACTIVE_MATCH') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          handlePauseGame();
        } else if (e.code === 'KeyC') {
          toggleCamera();
        } else if (e.code === 'KeyM') {
          updateSettings({ soundEnabled: !settingsRef.current.soundEnabled });
        } else if (e.code === 'Space') {
          e.preventDefault();
          if (
            matchRef.current?.gameplayPhase === 'CUE_BALL_PLACEMENT' ||
            matchRef.current?.ballInHand
          ) {
            return;
          }
          handleHumanShoot();
        } else if (e.code === 'Enter') {
          if (
            matchRef.current?.gameplayPhase === 'CUE_BALL_PLACEMENT' ||
            matchRef.current?.ballInHand
          ) {
            e.preventDefault();
            handleConfirmPlacement();
          }
        } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          setPower((p) => Math.min(1, Number((p + 0.05).toFixed(2))));
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
          setPower((p) => Math.max(0.1, Number((p - 0.05).toFixed(2))));
        }
      } else if (navRef.current.current === 'MATCH_PAUSED') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          handleResumeGame();
        }
      } else if (e.code === 'Escape' && navRef.current.current !== 'MAIN_LOBBY') {
        const backTarget = getBackTarget(navRef.current);
        if (backTarget === 'MAIN_LOBBY') exitToMainLobby();
        else if (backTarget) navigateTo(backTarget, { force: true });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    closeDrawer,
    exitToMainLobby,
    navigateTo,
    toggleCamera,
    updateSettings,
    handleHumanShoot,
    handleConfirmPlacement,
    handlePauseGame,
    handleResumeGame,
  ]);

  const activePending: PendingMatchConfig =
    nav.pendingMatch ??
    buildPendingMatchConfig({
      mode: 'ai',
      aiDifficulty: 'medium',
      tableSkinId: settings.tableSkinId,
      fromScreen: 'MAIN_LOBBY',
    });

  return (
    <main
      className={`relative w-full h-full overflow-hidden flex items-center justify-center ${
        usePortraitStage ? 'bg-[#041124]' : 'bg-[#061830]'
      }`}
    >
      {/* Orientation stage: full-bleed Landscape (default) or centered 9:16 Portrait stage */}
      <div
        data-testid="game-stage"
        data-orientation={effectiveOrientation}
        className={`relative h-full w-full overflow-hidden bg-[#190e07] ${
          usePortraitStage
            ? 'max-w-[min(100vw,calc(100dvh*9/16))] border-x border-[rgba(255,212,77,0.28)] shadow-[0_0_80px_rgba(0,0,0,0.85)]'
            : ''
        }`}
      >
        {/* Isolated WebGL canvas host — hidden strictly when outside match screens */}
        <div
          ref={canvasHostRef}
          data-testid="pool-canvas-host"
          aria-hidden={!showMatchCanvas}
          className={`absolute inset-0 w-full h-full touch-none select-none ${
            showMatchCanvas ? 'visible opacity-100' : 'invisible opacity-0 pointer-events-none'
          }`}
        />

        {webglError && (
          <div
            role="alert"
            data-testid="webgl-fallback"
            className="absolute inset-0 z-50 flex flex-col items-center justify-center p-6 text-center bg-[#061830]"
          >
            <div className="max-w-md rounded-2xl border border-[#e0b861]/55 bg-[#081d38] p-6 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
              <h2 className="font-display text-xl text-[#ffd44d]">3D Graphics Unavailable</h2>
              <p className="text-sm text-[#d2e4fa] leading-relaxed">{webglError}</p>
              <button
                type="button"
                onClick={exitToMainLobby}
                className="mt-2 px-5 py-2.5 rounded-lg text-sm font-bold text-[#091c34] bg-[#ffd44d] hover:bg-[#ffe17d] cursor-pointer"
              >
                Return to Lobby
              </button>
            </div>
          </div>
        )}

        {nav.current === 'ACTIVE_MATCH' && match && (
          <PlayingHUD
            match={match}
            language={settings.language}
            cameraMode={settings.cameraMode}
            isPortraitLayout={isPortrait}
            touchMode={touchMode}
            fineAim={fineAim}
            placementValid={placementValid}
            soundEnabled={settings.soundEnabled}
            power={power}
            spin={spin}
            aimAngleRad={aimAngle}
            aimSensitivity={settings.aimSensitivity}
            guidelineEnabled={settings.guidelineEnabled ?? true}
            trajectoryAssist={settings.trajectoryAssist ?? true}
            bankShotEnabled={settings.bankShotEnabled ?? true}
            selectedBallId={selectedBallId}
            turnSeconds={turnSeconds}
            timeoutBannerActive={timeoutBannerActive}
            chatBubble={chatBubble}
            onPowerChange={setPower}
            onPowerAdjustingChange={handlePowerAdjustingChange}
            onSpinChange={setSpin}
            onAimDelta={handleAimDelta}
            onShoot={handleHumanShoot}
            onConfirmPlacement={handleConfirmPlacement}
            onResetPlacement={handleResetPlacement}
            onSetCameraMode={handleSetCameraMode}
            onToggleAimAssist={() => {
              poolAudio.playUiClick();
              updateSettings({ trajectoryAssist: !(settingsRef.current.trajectoryAssist ?? true) });
            }}
            onToggleGuideline={() => {
              poolAudio.playUiClick();
              updateSettings({ guidelineEnabled: !(settingsRef.current.guidelineEnabled ?? true) });
            }}
            onToggleBankShot={() => {
              poolAudio.playUiClick();
              updateSettings({ bankShotEnabled: !(settingsRef.current.bankShotEnabled ?? true) });
            }}
            onToggleTouchMode={() => {
              setTouchMode((prev) => {
                const next = prev === 'aim' ? 'orbit' : 'aim';
                engineRef.current?.setTouchInteractionMode(next);
                return next;
              });
            }}
            onToggleFineAim={() => {
              setFineAim((prev) => {
                const next = !prev;
                engineRef.current?.setFineAim(next);
                return next;
              });
            }}
            onToggleSound={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
            onSendQuickChat={handleSendQuickChat}
            onOpenSettings={() => openDrawer('settings')}
            onSafeAreaChange={handleSafeAreaChange}
            onPause={handlePauseGame}
          />
        )}
      </div>

      {/* MAIN LOBBY */}
      {nav.current === 'MAIN_LOBBY' && (
        <MainLobbyScreen
          language={settings.language}
          stats={stats}
          admin={admin}
          isPortrait={isPortrait}
          onPlay1v1={() => navigateTo('MODE_SELECTION')}
          onPlayWithFriends={() => openDrawer('friends')}
          onPlayVsAI={() => navigateTo('AI_DIFFICULTY_SELECTION')}
          onPrivateRoom={() => openDrawer('friends')}
          onPracticeMode={() =>
            beginMatchFlow({
              mode: 'ai',
              aiDifficulty: 'beginner',
              isPractice: true,
            })
          }
          onOpenDrawer={openDrawer}
        />
      )}

      {/* MODE SELECTION (Play 1 on 1) */}
      {nav.current === 'MODE_SELECTION' && (
        <ModeSelectionScreen
          language={settings.language}
          isPortrait={isPortrait}
          onBack={exitToMainLobby}
          onRandomMatchmaking={() => navigateTo('MATCHMAKING')}
          onCasualMatch={() => navigateTo('AI_DIFFICULTY_SELECTION')}
          onFriendsMatch={() =>
            beginMatchFlow({
              mode: 'local',
              opponentName: 'Player 2',
            })
          }
          onPrivateRoom={() => openDrawer('friends')}
        />
      )}

      {/* AI DIFFICULTY SELECTION */}
      {nav.current === 'AI_DIFFICULTY_SELECTION' && (
        <AIDifficultyScreen
          language={settings.language}
          isPortrait={isPortrait}
          selectedTableSkinId={settings.tableSkinId}
          unlockedTableIds={stats.unlockedTableIds}
          onSelectTableSkin={(tableId) => {
            const skin = TABLE_SKINS.find((t) => t.id === tableId);
            if (!skin) return;
            updateSettings({ tableSkinId: tableId, environmentPreset: skin.environmentPreset });
          }}
          onBack={exitToMainLobby}
          onStartAI={(difficulty) =>
            beginMatchFlow({
              mode: 'ai',
              aiDifficulty: difficulty,
            })
          }
        />
      )}

      {/* MATCHMAKING (Honest server availability check — zero fake humans) */}
      {nav.current === 'MATCHMAKING' && (
        <MatchmakingScreen
          language={settings.language}
          isPortrait={isPortrait}
          stats={stats}
          arenaName={getArenaLabel(settings.tableSkinId)}
          onCancel={() => navigateTo('MODE_SELECTION', { force: true })}
          onPlayVsAI={() => navigateTo('AI_DIFFICULTY_SELECTION', { force: true })}
          onOpenFriends={() => openDrawer('friends')}
        />
      )}

      {/* VS INTRODUCTION */}
      {nav.current === 'VS_INTRO' && (
        <VSIntroScreen
          language={settings.language}
          isPortrait={isPortrait}
          stats={stats}
          pendingMatch={activePending}
          onCancel={() => {
            const back = getBackTarget(nav);
            if (back === 'MAIN_LOBBY' || !back) exitToMainLobby();
            else navigateTo(back, { force: true });
          }}
          onProceedToLoad={() => navigateTo('MATCH_LOADING', { force: true })}
        />
      )}

      {/* MATCH LOADING (Verified sequential init) */}
      {nav.current === 'MATCH_LOADING' && (
        <MatchLoadingOverlay
          isPortrait={isPortrait}
          pendingMatch={activePending}
          onReady={handleLaunchFromLoading}
          onCancel={exitToMainLobby}
        />
      )}

      {/* MATCH PAUSED */}
      {nav.current === 'MATCH_PAUSED' && !nav.drawerTab && (
        <PauseModal
          language={settings.language}
          onResume={handleResumeGame}
          onOpenSettings={() => openDrawer('settings')}
          onRestart={handlePlayAgain}
          onReturnToLobby={exitToMainLobby}
          onExitToPlayCircle={
            hostConnected ? () => hostBridgeRef.current?.requestExitToPlayCircle() : undefined
          }
        />
      )}

      {/* MATCH COMPLETE */}
      {nav.current === 'MATCH_COMPLETE' && match && (
        <GameOverModal
          match={match}
          stats={stats}
          language={settings.language}
          isPortrait={isPortrait}
          tableSkinId={settings.tableSkinId}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={exitToMainLobby}
        />
      )}

      {/* UTILITY DRAWER (Clubs, Cues, Rewards, Leaderboards, Shop, Friends/Room, Stats, Settings, Admin) */}
      {nav.drawerTab && (
        <LobbyModal
          initialTab={nav.drawerTab}
          settings={settings}
          stats={stats}
          admin={admin}
          onClose={closeDrawer}
          onStartMatch={(opts) => {
            closeDrawer();
            beginMatchFlow({
              mode: opts.mode,
              aiDifficulty: opts.aiDifficulty,
              opponentName: opts.opponentName,
              isSimulatedOnline: opts.isSimulatedOnline,
              roomCode: opts.roomCode,
            });
          }}
          onUpdateSettings={updateSettings}
          onUnlockOrEquipCue={handleUnlockOrEquipCue}
          onUnlockOrEquipTable={handleUnlockOrEquipTable}
          onUpdateAdmin={handleUpdateAdmin}
        />
      )}
    </main>
  );
}
