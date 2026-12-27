import { useCallback, useEffect, useRef, useState } from 'react';
import { GameOverModal } from './components/GameOverModal';
import { LobbyModal } from './components/LobbyModal';
import { PauseModal } from './components/PauseModal';
import { PlayingHUD } from './components/PlayingHUD';
import { TitleOverlay } from './components/TitleOverlay';
import { AI_PROFILES, CUE_SKINS, TABLE_SKINS } from './game/constants';
import { chooseAIShot } from './game/ai';
import { poolAudio } from './game/audio';
import { PoolScene3D } from './game/PoolScene3D';
import {
  confirmCueBallPlacement,
  createInitialMatch,
  evaluateShotRules,
  placeCueBall,
  resetCuePlacement,
  updateCueBallPreview,
  validateShotCommand,
} from './game/rules';
import {
  appendAuditLog,
  loadAdminConfig,
  loadSettings,
  loadStats,
  recordMatchOutcome,
  resolveEffectiveOrientation,
  saveSettings,
  saveStats,
  tryApplyNativeOrientationLock,
} from './game/services';
import type {
  AIDifficulty,
  AdminConfigState,
  AppScreen,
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

  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [stats, setStats] = useState<PlayerStatsStore>(() => loadStats());
  const [admin, setAdmin] = useState<AdminConfigState>(() => loadAdminConfig());
  const [screen, setScreen] = useState<AppScreen>('title');
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyInitialTab, setLobbyInitialTab] = useState<'play' | 'settings'>('play');
  const [windowSize, setWindowSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  const [match, setMatch] = useState<MatchState>(() =>
    createInitialMatch({ mode: 'ai', aiDifficulty: 'medium' }),
  );
  const [power, setPower] = useState(0.62);
  const [spin, setSpin] = useState<SpinInput>({ x: 0, y: 0 });
  const [aimAngle, setAimAngle] = useState(0);
  const [touchMode, setTouchMode] = useState<'aim' | 'orbit'>('aim');
  const [fineAim, setFineAim] = useState(false);
  const [placementValid, setPlacementValid] = useState(true);

  // Refs for fresh closures inside WebGL callbacks & keyboard listeners
  const matchRef = useRef(match);
  matchRef.current = match;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const lobbyOpenRef = useRef(lobbyOpen);
  lobbyOpenRef.current = lobbyOpen;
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

  const { effective: effectiveOrientation, usePortraitStage } = resolveEffectiveOrientation(
    settings.screenOrientation ?? 'landscape',
    windowSize.w,
    windowSize.h,
  );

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

  // Sync body[data-state], body[data-phase], and body[data-orientation] for accessibility & testing
  useEffect(() => {
    document.body.dataset.state = screen;
    document.body.dataset.phase = match.gameplayPhase;
    document.body.dataset.orientation = effectiveOrientation;
  }, [screen, match.gameplayPhase, effectiveOrientation]);

  // Configure procedural Web Audio engine
  useEffect(() => {
    poolAudio.configure(settings.soundEnabled, settings.volume);
  }, [settings.soundEnabled, settings.volume]);

  const clearAITimer = useCallback(() => {
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
  }, []);

  const executeValidatedShot = useCallback(
    (angle: number, shotPower: number, shotSpin: SpinInput, playerIdx: 0 | 1) => {
      const current = matchRef.current;
      const engine = engineRef.current;
      if (!engine) return;

      const cmd: ShotCommand = {
        commandId: `cmd_${current.matchId}_${current.sequence + 1}_${Date.now()}`,
        sequence: current.sequence + 1,
        playerIndex: playerIdx,
        angle,
        power: shotPower,
        spin: shotSpin,
        timestamp: Date.now(),
      };
      const check = validateShotCommand(current, cmd);
      if (!check.valid) return;

      engine.setAimAngle(angle);
      engine.setPower(shotPower);
      engine.setSpin(shotSpin);
      setMatch((prev) => ({
        ...prev,
        phase: 'shooting',
        gameplayPhase: 'SHOT_EXECUTION',
      }));
      engine.launchShot(cmd.commandId, angle, shotPower, shotSpin);
    },
    [],
  );

  // Schedule AI shot whenever it becomes the AI's turn in playing mode
  useEffect(() => {
    clearAITimer();
    if (screen !== 'playing') return;
    const activePlayer = match.players[match.currentPlayer];
    if (
      activePlayer.isAI &&
      (match.phase === 'aiming' || match.phase === 'ball_in_hand') &&
      match.winner === null
    ) {
      const diff = activePlayer.aiDifficulty ?? 'medium';
      const profile = AI_PROFILES[diff];
      setMatch((prev) => ({
        ...prev,
        phase: 'ai_thinking',
        gameplayPhase: 'TURN_TRANSITION',
      }));

      aiTimerRef.current = window.setTimeout(() => {
        const latest = matchRef.current;
        if (screenRef.current !== 'playing' || latest.winner !== null) return;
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
            });
          }
        }

        // Brief visual aim line alignment then shoot
        engineRef.current?.setAimAngle(plan.angle);
        engineRef.current?.setPower(plan.power);
        engineRef.current?.setSpin(plan.spin);

        window.setTimeout(() => {
          if (screenRef.current !== 'playing') return;
          executeValidatedShot(plan.angle, plan.power, plan.spin, working.currentPlayer);
        }, 420);
      }, profile.thinkMs);
    }
    return clearAITimer;
  }, [screen, match.turnNumber, match.sequence, match.currentPlayer, clearAITimer, executeValidatedShot]);

  const handleShotComplete = useCallback((result: ShotResult, commandId: string) => {
    const prev = matchRef.current;
    const evalRes = evaluateShotRules(prev, result, commandId);
    setMatch(evalRes.nextState);
    setSpin({ x: 0, y: 0 });
    engineRef.current?.setSpin({ x: 0, y: 0 });

    if (evalRes.foul && !evalRes.matchEnded) {
      poolAudio.playFoul();
    }

    if (evalRes.matchEnded) {
      const winnerIdx = evalRes.nextState.winner ?? 0;
      const p1 = evalRes.nextState.players[0];
      const p2 = evalRes.nextState.players[1];
      if (winnerIdx === 0) poolAudio.playVictory();
      else poolAudio.playDefeat();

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
      setScreen('gameover');
      engineRef.current?.setAppMode('gameover');
    }
  }, []);

  const handleHumanShoot = useCallback(() => {
    poolAudio.unlock();
    const m = matchRef.current;
    if (screenRef.current !== 'playing') return;
    const active = m.players[m.currentPlayer];
    if (active.isAI) return;
    if (m.ballInHand || m.phase !== 'aiming' || m.gameplayPhase === 'CUE_BALL_PLACEMENT') return;
    executeValidatedShot(aimAngleRef.current, powerRef.current, spinRef.current, m.currentPlayer);
  }, [executeValidatedShot]);

  const handleConfirmPlacement = useCallback(() => {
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
    });
  }, []);

  const handleResetPlacement = useCallback(() => {
    poolAudio.playUiClick();
    const next = resetCuePlacement(matchRef.current);
    setPlacementValid(true);
    setMatch(next);
    engineRef.current?.syncMatchState(next.balls, next.phase, {
      isAITurn: next.players[next.currentPlayer].isAI,
      ballInHand: next.ballInHand,
      kitchenOnly: next.ballInHandKitchenOnly,
      gameplayPhase: next.gameplayPhase,
    });
  }, []);

  const handleSafeAreaChange = useCallback((topPx: number, bottomPx: number) => {
    engineRef.current?.setSafeAreaInsets(topPx, bottomPx, 18);
  }, []);

  const handlePowerAdjustingChange = useCallback((active: boolean) => {
    engineRef.current?.setPowerAdjusting(active);
    setMatch((prev) => {
      if (prev.ballInHand || prev.phase !== 'aiming') return prev;
      const nextGPhase = active ? 'SHOT_POWER' : prev.isBreakShot ? 'BREAK_SETUP' : 'AIMING';
      if (prev.gameplayPhase === nextGPhase) return prev;
      return { ...prev, gameplayPhase: nextGPhase };
    });
  }, []);

  // Mount isolated Three.js canvas once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new PoolScene3D(
      host,
      {
        onAimChange: (angle) => {
          aimAngleRef.current = angle;
          setAimAngle(angle);
        },
        onShotComplete: handleShotComplete,
        onCueBallMoved: (x, z) => {
          setMatch((prev) => {
            const res = updateCueBallPreview(prev, x, z);
            return res.ok ? res.state : prev;
          });
        },
        onCuePlacementValidity: (valid) => {
          setPlacementValid(valid);
        },
        onSimulationStart: () => {
          setMatch((prev) => ({
            ...prev,
            phase: 'simulating',
            gameplayPhase: 'BALLS_MOVING',
          }));
        },
        onRequestShoot: handleHumanShoot,
        onCameraModeSync: (mode) => {
          setSettings((prev) => {
            const next = { ...prev, cameraMode: mode };
            saveSettings(next);
            return next;
          });
        },
      },
      settingsRef.current,
    );
    engineRef.current = engine;

    const initial = matchRef.current;
    engine.syncMatchState(initial.balls, initial.phase, {
      isAITurn: initial.players[initial.currentPlayer].isAI,
      ballInHand: initial.ballInHand,
      kitchenOnly: initial.ballInHandKitchenOnly,
      gameplayPhase: initial.gameplayPhase,
    });

    // Honor ?autostart=1 for instant play / verification
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1') {
      engine.setAppMode('playing');
      setScreen('playing');
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleShotComplete, handleHumanShoot]);

  // Sync match state into 3D scene whenever discrete match updates happen
  useEffect(() => {
    const active = match.players[match.currentPlayer];
    engineRef.current?.syncMatchState(match.balls, match.phase, {
      isAITurn: active.isAI,
      ballInHand: match.ballInHand,
      kitchenOnly: match.ballInHandKitchenOnly,
      gameplayPhase: match.gameplayPhase,
    });
  }, [match]);

  // Keep imperative power/spin in sync with 3D cue pullback & tip offset
  useEffect(() => {
    engineRef.current?.setPower(power);
  }, [power]);
  useEffect(() => {
    engineRef.current?.setSpin(spin);
  }, [spin]);

  const startNewMatch = useCallback(
    (opts?: {
      mode?: GameMode;
      aiDifficulty?: AIDifficulty;
      opponentName?: string;
      isSimulatedOnline?: boolean;
      roomCode?: string;
    }) => {
      clearAITimer();
      poolAudio.unlock();
      poolAudio.playUiClick();
      const mode = opts?.mode ?? matchRef.current.mode ?? 'ai';
      const diff = opts?.aiDifficulty ?? matchRef.current.players[1].aiDifficulty ?? 'medium';
      const next = createInitialMatch({
        mode,
        aiDifficulty: diff,
        playerTwoName: opts?.opponentName,
        playerRating: statsRef.current.rating,
        opponentRating: AI_PROFILES[diff].rating,
        isSimulatedOnline: opts?.isSimulatedOnline,
        roomCode: opts?.roomCode,
      });
      setMatch(next);
      setSpin({ x: 0, y: 0 });
      setPower(0.68);
      setAimAngle(0);
      setTouchMode('aim');
      setFineAim(false);
      setPlacementValid(true);
      setLobbyOpen(false);
      setScreen('playing');
      engineRef.current?.setTouchInteractionMode('aim');
      engineRef.current?.setFineAim(false);

      engineRef.current?.syncMatchState(next.balls, next.phase, {
        isAITurn: next.players[next.currentPlayer].isAI,
        ballInHand: false,
        kitchenOnly: false,
        gameplayPhase: next.gameplayPhase,
      });
      engineRef.current?.setAppMode('playing');
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [clearAITimer],
  );

  const toggleCamera = useCallback(() => {
    poolAudio.playUiClick();
    const cur = settingsRef.current.cameraMode;
    const nextMode = cur === 'standard' ? 'precision' : cur === 'precision' ? 'topdown' : 'standard';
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
      if (patch.trajectoryAssist !== undefined) {
        engineRef.current?.setTrajectoryAssist(patch.trajectoryAssist);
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

  // Global keyboard shortcuts (Enter/Space Start, Space Shoot, C Camera, M Mute, Esc/P Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (screenRef.current === 'title' && !lobbyOpenRef.current) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          startNewMatch({ mode: 'ai', aiDifficulty: 'medium' });
        }
        return;
      }

      if (lobbyOpenRef.current && e.code === 'Escape') {
        setLobbyOpen(false);
        return;
      }

      if (screenRef.current === 'playing') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          setScreen('paused');
          engineRef.current?.setAppMode('paused');
        } else if (e.code === 'KeyC') {
          toggleCamera();
        } else if (e.code === 'KeyM') {
          updateSettings({ soundEnabled: !settingsRef.current.soundEnabled });
        } else if (e.code === 'Space') {
          e.preventDefault();
          if (matchRef.current.gameplayPhase === 'CUE_BALL_PLACEMENT' || matchRef.current.ballInHand) {
            return;
          }
          handleHumanShoot();
        } else if (e.code === 'Enter') {
          if (matchRef.current.gameplayPhase === 'CUE_BALL_PLACEMENT' || matchRef.current.ballInHand) {
            e.preventDefault();
            handleConfirmPlacement();
          }
        } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          setPower((p) => Math.min(1, Number((p + 0.05).toFixed(2))));
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
          setPower((p) => Math.max(0.1, Number((p - 0.05).toFixed(2))));
        }
      } else if (screenRef.current === 'paused') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          setScreen('playing');
          engineRef.current?.setAppMode('playing');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startNewMatch, toggleCamera, updateSettings, handleHumanShoot, handleConfirmPlacement]);

  return (
    <main
      className={`relative w-full h-full overflow-hidden flex items-center justify-center ${
        usePortraitStage ? 'bg-[#06090b]' : 'bg-[#0b0e10]'
      }`}
    >
      {/* Orientation stage: full-bleed Landscape (default) or centered 9:16 Portrait stage on wide desktop/web */}
      <div
        data-testid="game-stage"
        data-orientation={effectiveOrientation}
        className={`relative h-full w-full overflow-hidden bg-[#0b0e10] ${
          usePortraitStage
            ? 'max-w-[min(100vw,calc(100dvh*9/16))] border-x border-[rgba(212,175,106,0.22)] shadow-[0_0_80px_rgba(0,0,0,0.85)]'
            : ''
        }`}
      >
        {/* Isolated WebGL canvas host — React HUD updates & orientation switches never tear down the 3D scene */}
        <div ref={canvasHostRef} className="absolute inset-0 w-full h-full touch-none select-none" />

        {screen === 'title' && !lobbyOpen && (
          <TitleOverlay
            language={settings.language}
            onPlayNow={() => startNewMatch({ mode: 'ai', aiDifficulty: 'medium' })}
            onOpenLobby={() => {
              setLobbyInitialTab('play');
              setLobbyOpen(true);
            }}
          />
        )}

        {screen === 'playing' && (
          <PlayingHUD
            match={match}
            language={settings.language}
            cameraMode={settings.cameraMode}
            isPortraitLayout={effectiveOrientation === 'portrait'}
            touchMode={touchMode}
            fineAim={fineAim}
            placementValid={placementValid}
            soundEnabled={settings.soundEnabled}
            power={power}
            spin={spin}
            onPowerChange={setPower}
            onPowerAdjustingChange={handlePowerAdjustingChange}
            onSpinChange={setSpin}
            onShoot={handleHumanShoot}
            onConfirmPlacement={handleConfirmPlacement}
            onResetPlacement={handleResetPlacement}
            onSetCameraMode={handleSetCameraMode}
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
            onSafeAreaChange={handleSafeAreaChange}
            onPause={() => {
              setScreen('paused');
              engineRef.current?.setAppMode('paused');
            }}
          />
        )}
      </div>

      {screen === 'paused' && !lobbyOpen && (
        <PauseModal
          language={settings.language}
          onResume={() => {
            setScreen('playing');
            engineRef.current?.setAppMode('playing');
          }}
          onOpenSettings={() => {
            setLobbyInitialTab('settings');
            setLobbyOpen(true);
          }}
          onRestart={() => startNewMatch()}
          onOpenLobby={() => {
            setLobbyInitialTab('play');
            setLobbyOpen(true);
          }}
          onTitle={() => {
            clearAITimer();
            setScreen('title');
            engineRef.current?.setAppMode('title');
          }}
        />
      )}

      {screen === 'gameover' && !lobbyOpen && (
        <GameOverModal
          match={match}
          language={settings.language}
          onPlayAgain={() => startNewMatch()}
          onOpenLobby={() => {
            setLobbyInitialTab('play');
            setLobbyOpen(true);
          }}
        />
      )}

      {lobbyOpen && (
        <LobbyModal
          initialTab={lobbyInitialTab}
          settings={settings}
          stats={stats}
          admin={admin}
          onClose={() => setLobbyOpen(false)}
          onStartMatch={(opts) => startNewMatch(opts)}
          onUpdateSettings={updateSettings}
          onUnlockOrEquipCue={handleUnlockOrEquipCue}
          onUnlockOrEquipTable={handleUnlockOrEquipTable}
          onUpdateAdmin={handleUpdateAdmin}
        />
      )}
    </main>
  );
}
