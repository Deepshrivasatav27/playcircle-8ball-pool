import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Move3d,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { t } from '../game/services';
import type { CameraMode, Language, MatchState, SpinInput } from '../game/types';
import { BallPip } from './BallPip';
import { SpinControl } from './SpinControl';

interface PlayingHUDProps {
  match: MatchState;
  language: Language;
  cameraMode: CameraMode;
  isPortraitLayout: boolean;
  touchMode: 'aim' | 'orbit';
  fineAim: boolean;
  placementValid: boolean;
  soundEnabled: boolean;
  power: number;
  spin: SpinInput;
  onPowerChange: (v: number) => void;
  onPowerAdjustingChange: (active: boolean) => void;
  onSpinChange: (s: SpinInput) => void;
  onShoot: () => void;
  onConfirmPlacement: () => void;
  onResetPlacement: () => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onToggleTouchMode: () => void;
  onToggleFineAim: () => void;
  onToggleSound: () => void;
  onPause: () => void;
  onSafeAreaChange?: (topPx: number, bottomPx: number) => void;
}

export const PlayingHUD: React.FC<PlayingHUDProps> = ({
  match,
  language,
  cameraMode,
  isPortraitLayout,
  touchMode,
  fineAim,
  placementValid,
  soundEnabled,
  power,
  spin,
  onPowerChange,
  onPowerAdjustingChange,
  onSpinChange,
  onShoot,
  onConfirmPlacement,
  onResetPlacement,
  onSetCameraMode,
  onToggleTouchMode,
  onToggleFineAim,
  onToggleSound,
  onPause,
  onSafeAreaChange,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const topBarRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);

  const p0 = match.players[0];
  const p1 = match.players[1];
  const activePlayer = match.players[match.currentPlayer];
  const isAITurn = activePlayer.isAI;

  // Explicit state-machine guards: during CUE_BALL_PLACEMENT, HIDE ALL shooting & cue controls!
  const isPlacementMode =
    !isAITurn &&
    (match.gameplayPhase === 'CUE_BALL_PLACEMENT' ||
      (match.phase === 'ball_in_hand' && match.ballInHand));

  const canShoot =
    !isAITurn &&
    !isPlacementMode &&
    match.phase === 'aiming' &&
    (match.gameplayPhase === 'BREAK_SETUP' ||
      match.gameplayPhase === 'AIMING' ||
      match.gameplayPhase === 'SHOT_POWER');

  // Measure actual rendered top HUD & bottom dock height so camera fits all 6 pockets strictly between them
  useEffect(() => {
    const measure = () => {
      const topH = topBarRef.current?.getBoundingClientRect().height ?? 68;
      const bottomH = bottomBarRef.current?.getBoundingClientRect().height ?? 108;
      onSafeAreaChange?.(Math.ceil(topH + 10), Math.ceil(bottomH + 10));
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = new ResizeObserver(measure);
    if (topBarRef.current) ro.observe(topBarRef.current);
    if (bottomBarRef.current) ro.observe(bottomBarRef.current);
    return () => {
      window.removeEventListener('resize', measure);
      ro.disconnect();
    };
  }, [isPlacementMode, dockCollapsed, isPortraitLayout, onSafeAreaChange]);

  const getGroupBalls = (group: 'solids' | 'stripes' | null) => {
    if (!group) return [];
    const ids = group === 'solids' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
    return ids.map((id) => {
      const b = match.balls.find((x) => x.id === id);
      return { id, pocketed: Boolean(b?.pocketed) };
    });
  };

  const renderPlayerCard = (player: typeof p0, idx: 0 | 1) => {
    const isActive = match.currentPlayer === idx;
    const isRight = idx === 1;
    const groupBalls = getGroupBalls(player.group);
    const remainingCount = groupBalls.filter((b) => !b.pocketed).length;
    const onEight = Boolean(player.group && remainingCount === 0);
    const eightPocketed = Boolean(match.balls.find((x) => x.id === 8)?.pocketed);
    const initials = player.isAI
      ? 'AI'
      : player.name
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();

    return (
      <div
        data-testid={idx === 0 ? 'hud-player-you' : 'hud-player-opponent'}
        className={`flex items-center pointer-events-auto min-w-0 rounded-md border ${
          isPortraitLayout
            ? 'gap-1.5 px-2 py-1.5 max-w-[46%]'
            : 'gap-2 sm:gap-2.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 max-w-[42%]'
        } ${isRight ? 'flex-row-reverse text-right' : 'flex-row text-left'}`}
        style={{
          background: isActive ? 'rgba(20, 26, 28, 0.94)' : 'rgba(12, 15, 17, 0.88)',
          borderColor: isActive ? 'rgba(212, 175, 106, 0.65)' : 'rgba(212, 175, 106, 0.20)',
          boxShadow: isActive ? '0 0 0 1px rgba(212, 175, 106, 0.18)' : 'none',
        }}
      >
        {/* Compact Avatar Badge */}
        <div
          aria-hidden="true"
          className={`flex items-center justify-center rounded-full font-bold tracking-tight shrink-0 border ${
            isPortraitLayout ? 'w-6 h-6 text-[9px]' : 'w-7 h-7 sm:w-8 sm:h-8 text-[10px] sm:text-xs'
          }`}
          style={{
            background: isActive
              ? 'linear-gradient(135deg, #d4af6a 0%, #9f7c3c 100%)'
              : 'rgba(255,255,255,0.06)',
            color: isActive ? '#101412' : '#b2b8b5',
            borderColor: isActive ? '#f0d8a1' : 'rgba(255,255,255,0.14)',
          }}
        >
          {initials}
        </div>

        {/* Name + Authoritative Group + Remaining Pips */}
        <div className={`flex flex-col min-w-0 ${isRight ? 'items-end' : 'items-start'}`}>
          <div
            className={`flex min-w-0 leading-tight ${
              isPortraitLayout
                ? `flex-col ${isRight ? 'items-end' : 'items-start'}`
                : `flex-col sm:flex-row sm:items-center sm:gap-1.5 ${
                    isRight ? 'sm:flex-row-reverse items-end' : 'items-start'
                  }`
            }`}
          >
            <span
              className={`text-[11px] sm:text-sm font-semibold truncate max-w-[100px] sm:max-w-[140px] ${
                isActive ? 'text-[#f3efe6]' : 'text-[#9aa09d]'
              }`}
            >
              {player.name}
            </span>
            {player.group ? (
              <span
                className={`text-[8.5px] sm:text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 ${
                  onEight ? 'text-[#7be0a7]' : isActive ? 'text-[#d4af6a]' : 'text-[#8e9592]'
                }`}
              >
                {onEight
                  ? '8-BALL'
                  : `${
                      player.group === 'solids'
                        ? t(language, 'solids')
                        : t(language, 'stripes')
                    } · ${remainingCount} ${t(language, 'leftLabel')}`}
              </span>
            ) : (
              <span className="text-[8.5px] sm:text-[10px] uppercase tracking-wide text-[#858b88] whitespace-nowrap shrink-0">
                {t(language, 'openTable')}
              </span>
            )}
          </div>

          <div
            className={`flex flex-wrap items-center gap-0.5 mt-0.5 ${
              isRight ? 'justify-end' : 'justify-start'
            }`}
          >
            {player.group ? (
              onEight ? (
                <div className="flex items-center gap-1">
                  <BallPip id={8} size={isPortraitLayout ? 13 : 15} pocketed={eightPocketed} active={isActive} />
                  <span className="text-[9px] sm:text-[10px] font-semibold text-[#7be0a7] whitespace-nowrap">
                    {isPortraitLayout ? '8-BALL' : t(language, 'onEight')}
                  </span>
                </div>
              ) : (
                groupBalls.map((b) => (
                  <BallPip
                    key={b.id}
                    id={b.id}
                    size={isPortraitLayout ? 11 : 13}
                    pocketed={b.pocketed}
                    active={isActive}
                  />
                ))
              )
            ) : (
              !isPortraitLayout && (
                <span className="hidden sm:inline text-[10px] text-[#6d7471]">
                  {match.openTable ? '1–7 / 9–15' : '—'}
                </span>
              )
            )}
          </div>
        </div>
      </div>
    );
  };

  // Authoritative Center Status Banner Text & Tone
  const activeGroup = activePlayer.group;
  const activeRemaining = activeGroup
    ? getGroupBalls(activeGroup).filter((b) => !b.pocketed).length
    : null;
  const activeOnEight = Boolean(activeGroup && activeRemaining === 0);

  let statusText = '';
  let statusTone: 'neutral' | 'gold' | 'green' | 'red' = 'neutral';

  if (match.phase === 'ai_thinking') {
    statusText = t(language, 'aiThinking');
    statusTone = 'gold';
  } else if (isPlacementMode) {
    statusText = match.ballInHandKitchenOnly
      ? t(language, 'ballInHandKitchen')
      : t(language, 'ballInHand');
    statusTone = placementValid ? 'green' : 'red';
  } else if (match.lastFoul && match.phase !== 'simulating') {
    statusText = match.lastFoul;
    statusTone = 'red';
  } else if (activeOnEight) {
    statusText = `${activePlayer.name} · ${t(language, 'onEight')}`;
    statusTone = 'green';
  } else if (match.openTable) {
    statusText = `${
      match.currentPlayer === 0 && !activePlayer.isAI
        ? t(language, 'yourTurn')
        : activePlayer.name
    } · ${t(language, 'openTable').toUpperCase()}`;
    statusTone = 'gold';
  } else {
    statusText = `${
      match.currentPlayer === 0 && !activePlayer.isAI
        ? t(language, 'yourTurn')
        : activePlayer.name
    } · ${
      activeGroup === 'solids'
        ? t(language, 'solids').toUpperCase()
        : t(language, 'stripes').toUpperCase()
    }`;
    statusTone = 'neutral';
  }

  const statusColor =
    statusTone === 'green'
      ? '#7be0a7'
      : statusTone === 'red'
        ? '#f0a69e'
        : statusTone === 'gold'
          ? '#ecd095'
          : '#e7e3da';

  return (
    <div
      data-testid="playing-hud"
      data-orientation={isPortraitLayout ? 'portrait' : 'landscape'}
      className="absolute inset-0 z-10 flex flex-col justify-between pointer-events-none"
    >
      {/* Top Safe-Area Split HUD: Tailored cleanly for Landscape (inline) vs Portrait (stacked) */}
      <div
        ref={topBarRef}
        className="flex flex-col gap-1.5"
        style={{
          paddingTop: 'max(0.55rem, env(safe-area-inset-top))',
          paddingLeft: 'max(0.65rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.65rem, env(safe-area-inset-right))',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          {/* TOP LEFT: Player 1 */}
          {renderPlayerCard(p0, 0)}

          {/* TOP CENTER (Landscape inline): Authoritative Status + Compact Sound/Pause */}
          {!isPortraitLayout && (
            <div className="hidden md:flex items-center gap-1.5 pointer-events-auto shrink-0 pt-0.5">
              <div
                data-testid="status-banner"
                className="px-3.5 py-1.5 rounded-md border text-xs font-semibold tracking-wide whitespace-nowrap"
                style={{
                  background: 'rgba(12, 16, 18, 0.92)',
                  color: statusColor,
                  borderColor:
                    statusTone === 'green'
                      ? 'rgba(123, 224, 167, 0.45)'
                      : statusTone === 'red'
                        ? 'rgba(224, 100, 88, 0.50)'
                        : 'rgba(212, 175, 106, 0.28)',
                }}
              >
                {statusText}
              </div>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleSound();
                }}
                aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
                className="flex items-center justify-center w-8 h-8 rounded-md border text-[#f3efe6] hover:text-[#ecd095] hover:border-[#d4af6a] cursor-pointer"
                style={{
                  background: 'rgba(12, 16, 18, 0.92)',
                  borderColor: 'rgba(212, 175, 106, 0.24)',
                }}
              >
                {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onPause();
                }}
                aria-label="Pause match"
                className="flex items-center justify-center w-8 h-8 rounded-md border text-[#f3efe6] hover:text-[#ecd095] hover:border-[#d4af6a] cursor-pointer"
                style={{
                  background: 'rgba(12, 16, 18, 0.92)',
                  borderColor: 'rgba(212, 175, 106, 0.24)',
                }}
              >
                <Pause size={14} />
              </button>
            </div>
          )}

          {/* TOP RIGHT: Opponent */}
          {renderPlayerCard(p1, 1)}
        </div>

        {/* Portrait or Compact Landscape Center Status + Sound/Pause Row */}
        <div
          className={`${
            isPortraitLayout ? 'flex' : 'flex md:hidden'
          } items-center justify-center gap-1.5 pointer-events-auto`}
        >
          <div
            data-testid={isPortraitLayout ? 'status-banner' : 'status-banner-mobile'}
            className="px-2.5 py-1 rounded border text-[10px] font-semibold tracking-wide truncate max-w-[70%]"
            style={{
              background: 'rgba(12, 16, 18, 0.92)',
              color: statusColor,
              borderColor:
                statusTone === 'green'
                  ? 'rgba(123, 224, 167, 0.45)'
                  : statusTone === 'red'
                    ? 'rgba(224, 100, 88, 0.50)'
                    : 'rgba(212, 175, 106, 0.28)',
            }}
          >
            {statusText}
          </div>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleSound();
            }}
            aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
            className="flex items-center justify-center w-7 h-7 rounded border text-[#f3efe6] cursor-pointer shrink-0"
            style={{
              background: 'rgba(12, 16, 18, 0.92)',
              borderColor: 'rgba(212, 175, 106, 0.24)',
            }}
          >
            {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause match"
            className="flex items-center justify-center w-7 h-7 rounded border text-[#f3efe6] cursor-pointer shrink-0"
            style={{
              background: 'rgba(12, 16, 18, 0.92)',
              borderColor: 'rgba(212, 175, 106, 0.24)',
            }}
          >
            <Pause size={13} />
          </button>
        </div>
      </div>

      {/* Spacer keeping the center of the table completely open */}
      <div className="flex-1 pointer-events-none" />

      {/* Bottom Safe-Area Controls: Shared compact Camera Toolbar + MUTUALLY EXCLUSIVE Placement / Shooting Dock */}
      <div
        ref={bottomBarRef}
        className="flex flex-col items-center gap-1"
        style={{
          paddingBottom: 'max(0.6rem, env(safe-area-inset-bottom))',
          paddingLeft: 'max(0.65rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.65rem, env(safe-area-inset-right))',
        }}
      >
        {/* Bottom Camera Controls Bar + Hide/Controls toggle */}
        <div
          className="flex flex-wrap items-center justify-center gap-1.5 pointer-events-auto max-w-[96vw]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* 3-Preset Segmented Camera Switcher */}
          <div
            role="group"
            aria-label="Camera presets"
            className="flex items-center p-0.5 rounded-md border"
            style={{
              background: 'rgba(12, 16, 18, 0.92)',
              borderColor: 'rgba(212, 175, 106, 0.24)',
            }}
          >
            <Camera size={12} className="text-[#d4af6a] ml-1.5 mr-1 shrink-0 hidden sm:block" />
            {(
              [
                { id: 'standard' as CameraMode, label: t(language, 'camera3d') },
                { id: 'precision' as CameraMode, label: t(language, 'cameraPrecision') },
                { id: 'topdown' as CameraMode, label: t(language, 'cameraTop') },
              ] as const
            ).map((preset) => {
              const active = cameraMode === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  tabIndex={-1}
                  data-testid={`camera-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.currentTarget.blur();
                    onSetCameraMode(preset.id);
                  }}
                  className={`px-2 sm:px-2.5 py-1 rounded text-[10px] sm:text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#d4af6a] text-[#0f1311] font-semibold'
                      : 'text-[#b8beb9] hover:text-[#f3efe6]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Aim / Orbit Toggle (available in 3D Standard & Precision cameras) */}
          {cameraMode !== 'topdown' && !isPlacementMode && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="touch-mode-toggle"
              aria-pressed={touchMode === 'orbit'}
              onClick={(e) => {
                e.stopPropagation();
                e.currentTarget.blur();
                onToggleTouchMode();
              }}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-md border text-[10px] sm:text-[11px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                background:
                  touchMode === 'orbit'
                    ? 'rgba(212, 175, 106, 0.22)'
                    : 'rgba(12, 16, 18, 0.92)',
                borderColor:
                  touchMode === 'orbit'
                    ? 'rgba(212, 175, 106, 0.7)'
                    : 'rgba(212, 175, 106, 0.24)',
                color: touchMode === 'orbit' ? '#ecd095' : '#b8beb9',
              }}
            >
              {touchMode === 'orbit' ? <Move3d size={12} /> : <Crosshair size={12} />}
              <span>{touchMode === 'orbit' ? t(language, 'orbitMode') : t(language, 'aimMode')}</span>
            </button>
          )}

          {/* Collapse / Expand Shooting Dock */}
          {!isPlacementMode && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                e.currentTarget.blur();
                setDockCollapsed((v) => !v);
              }}
              aria-expanded={!dockCollapsed}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-medium text-[#b8beb9] hover:text-[#ecd095] rounded-md border cursor-pointer whitespace-nowrap"
              style={{
                background: 'rgba(12, 16, 18, 0.92)',
                borderColor: 'rgba(212, 175, 106, 0.24)',
              }}
            >
              {dockCollapsed ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {dockCollapsed ? t(language, 'showDock') : t(language, 'hideDock')}
            </button>
          )}
        </div>

        {isPlacementMode ? (
          /* ===== CUE_BALL_PLACEMENT ONLY — NO Shoot button, NO Power slider, NO Spin pad ===== */
          <div
            data-testid="placement-controls"
            onPointerDown={(e) => e.stopPropagation()}
            className="flex flex-wrap sm:flex-nowrap items-center justify-center gap-2.5 sm:gap-4 px-3.5 sm:px-5 py-2.5 rounded-lg border pointer-events-auto max-w-[96vw]"
            style={{
              background: 'rgba(14, 18, 20, 0.95)',
              borderColor: placementValid ? 'rgba(123, 224, 167, 0.45)' : 'rgba(224, 100, 88, 0.55)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
            }}
          >
            <div className="flex flex-col min-w-0 text-center sm:text-left">
              <span className="text-xs sm:text-sm font-semibold text-[#7be0a7]">
                {match.ballInHandKitchenOnly
                  ? t(language, 'ballInHandKitchen')
                  : t(language, 'ballInHand')}
              </span>
              {!placementValid && (
                <span className="text-[11px] text-[#f0a69e]">
                  {t(language, 'invalidPlacement')}
                </span>
              )}
              {placementValid && match.lastFoul && (
                <span className="text-[10px] sm:text-[11px] text-[#a6ada9] truncate max-w-[260px]">
                  {match.lastFoul}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onResetPlacement();
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-md border text-xs font-medium text-[#f3efe6] hover:border-[#d4af6a] cursor-pointer whitespace-nowrap"
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  borderColor: 'rgba(255,255,255,0.16)',
                }}
              >
                <RotateCcw size={13} />
                {t(language, 'resetCue')}
              </button>

              <button
                type="button"
                tabIndex={-1}
                data-testid="confirm-placement-btn"
                disabled={!placementValid}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onConfirmPlacement();
                }}
                className="flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-md text-xs sm:text-sm font-semibold text-[#0d1611] bg-[#7be0a7] hover:bg-[#99ebbc] active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <Check size={15} />
                {t(language, 'confirmPlacement')}
              </button>
            </div>
          </div>
        ) : (
          /* ===== AIMING / SHOT_POWER Dock (completely hidden during CUE_BALL_PLACEMENT) ===== */
          <div
            className="flex flex-col items-center pointer-events-auto"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {!dockCollapsed && (
              isPortraitLayout ? (
                /* ===== PORTRAIT ERGONOMIC TWO-ROW SHOOTING DOCK (thumbs have full Fine, Spin, Reset, Power & Shoot) ===== */
                <div
                  data-testid="shooting-dock"
                  className="flex flex-col gap-2 px-3 py-2.5 rounded-lg border w-[min(94vw,368px)]"
                  style={{
                    background: 'rgba(14, 18, 20, 0.95)',
                    borderColor: 'rgba(212, 175, 106, 0.28)',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    {/* Spin Pad + Center Reset */}
                    <div className="flex items-center gap-2 shrink-0">
                      <SpinControl
                        spin={spin}
                        disabled={!canShoot}
                        onChange={onSpinChange}
                        size={44}
                      />
                      <div className="flex flex-col">
                        <span className="text-[10px] text-[#9fa5a2]">{t(language, 'spin')}</span>
                        <button
                          type="button"
                          tabIndex={-1}
                          disabled={!canShoot}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSpinChange({ x: 0, y: 0 });
                          }}
                          className="flex items-center gap-1 text-[10px] text-[#ecd095] hover:underline disabled:opacity-40 cursor-pointer"
                        >
                          <RotateCcw size={9} />
                          {t(language, 'resetSpin')}
                        </button>
                      </div>
                    </div>

                    {/* Fine Aim Toggle */}
                    <button
                      type="button"
                      tabIndex={-1}
                      disabled={!canShoot}
                      aria-pressed={fineAim}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.currentTarget.blur();
                        onToggleFineAim();
                      }}
                      className="flex flex-col items-center justify-center px-2.5 py-1.5 rounded border text-[10px] font-medium cursor-pointer disabled:opacity-40 shrink-0"
                      style={{
                        background: fineAim ? 'rgba(212, 175, 106, 0.22)' : 'rgba(255,255,255,0.04)',
                        borderColor: fineAim ? '#d4af6a' : 'rgba(255,255,255,0.12)',
                        color: fineAim ? '#ecd095' : '#b8beb9',
                      }}
                    >
                      <Crosshair size={13} />
                      <span>{t(language, 'fineAim')}</span>
                    </button>

                    {/* Primary Shoot Button */}
                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="shoot-btn"
                      disabled={!canShoot}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.currentTarget.blur();
                        onShoot();
                      }}
                      className="flex-1 py-2.5 px-3 rounded-md text-xs font-semibold tracking-wide text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap"
                    >
                      {t(language, 'shoot')}
                    </button>
                  </div>

                  {/* Full-width Thumb-Friendly Power Slider */}
                  <div className="flex items-center gap-2.5 pt-1 border-t border-white/10">
                    <span className="text-[11px] text-[#9fa5a2] shrink-0">{t(language, 'power')}</span>
                    <input
                      type="range"
                      data-testid="power-slider"
                      aria-label="Shot power"
                      min={10}
                      max={100}
                      step={1}
                      value={Math.round(power * 100)}
                      disabled={!canShoot}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onPowerAdjustingChange(true);
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        onPowerAdjustingChange(false);
                      }}
                      onPointerCancel={() => onPowerAdjustingChange(false)}
                      onChange={(e) => onPowerChange(Number(e.target.value) / 100)}
                      className="pc-slider flex-1 disabled:opacity-45"
                    />
                    <span className="font-mono-num text-[11px] text-[#ecd095] font-semibold w-9 text-right shrink-0">
                      {Math.round(power * 100)}%
                    </span>
                  </div>
                </div>
              ) : (
                /* ===== LANDSCAPE SINGLE-ROW SHOOTING DOCK ===== */
                <div
                  data-testid="shooting-dock"
                  className="flex items-center gap-2.5 sm:gap-4 px-3 sm:px-5 py-2 sm:py-2.5 rounded-lg border max-w-[96%]"
                  style={{
                    background: 'rgba(14, 18, 20, 0.95)',
                    borderColor: 'rgba(212, 175, 106, 0.28)',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                  }}
                >
                  {/* Spin Pad */}
                  <div className="flex items-center gap-2 shrink-0">
                    <SpinControl
                      spin={spin}
                      disabled={!canShoot}
                      onChange={onSpinChange}
                      size={46}
                    />
                    <div className="hidden sm:flex flex-col">
                      <span className="text-[11px] text-[#9fa5a2]">{t(language, 'spin')}</span>
                      <button
                        type="button"
                        tabIndex={-1}
                        disabled={!canShoot}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSpinChange({ x: 0, y: 0 });
                        }}
                        className="flex items-center gap-1 text-[11px] text-[#ecd095] hover:underline disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw size={10} />
                        {t(language, 'resetSpin')}
                      </button>
                    </div>
                  </div>

                  {/* Fine Aim Toggle */}
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={!canShoot}
                    aria-pressed={fineAim}
                    onClick={(e) => {
                      e.stopPropagation();
                      e.currentTarget.blur();
                      onToggleFineAim();
                    }}
                    className="hidden sm:flex flex-col items-center justify-center px-2 py-1.5 rounded border text-[10px] font-medium cursor-pointer disabled:opacity-40 shrink-0"
                    style={{
                      background: fineAim ? 'rgba(212, 175, 106, 0.22)' : 'rgba(255,255,255,0.04)',
                      borderColor: fineAim ? '#d4af6a' : 'rgba(255,255,255,0.12)',
                      color: fineAim ? '#ecd095' : '#b8beb9',
                    }}
                  >
                    <Crosshair size={14} />
                    <span>{t(language, 'fineAim')}</span>
                  </button>

                  {/* Divider */}
                  <div className="w-px h-9 bg-white/10 hidden sm:block" />

                  {/* Power Slider (matches exact applied velocity %) */}
                  <div className="flex flex-col gap-1 min-w-[116px] sm:min-w-[180px]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9fa5a2]">{t(language, 'power')}</span>
                      <span className="font-mono-num text-[#ecd095] font-semibold">
                        {Math.round(power * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="power-slider"
                      aria-label="Shot power"
                      min={10}
                      max={100}
                      step={1}
                      value={Math.round(power * 100)}
                      disabled={!canShoot}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onPowerAdjustingChange(true);
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        onPowerAdjustingChange(false);
                      }}
                      onPointerCancel={() => onPowerAdjustingChange(false)}
                      onChange={(e) => onPowerChange(Number(e.target.value) / 100)}
                      className="pc-slider w-full disabled:opacity-45"
                    />
                  </div>

                  {/* Primary Shoot Button */}
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="shoot-btn"
                    disabled={!canShoot}
                    onClick={(e) => {
                      e.stopPropagation();
                      e.currentTarget.blur();
                      onShoot();
                    }}
                    className="px-4 sm:px-6 py-2 sm:py-2.5 rounded-md text-xs sm:text-sm font-semibold tracking-wide text-[#0f1311] bg-[#d4af6a] hover:bg-[#ecd095] active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {t(language, 'shoot')}
                  </button>
                </div>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
};
