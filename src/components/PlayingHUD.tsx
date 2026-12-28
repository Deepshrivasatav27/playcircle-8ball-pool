import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  Menu,
  MessageSquare,
  Move3d,
  Play,
  RotateCcw,
  Settings,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import playerAvatarSrc from '../assets/images/avatar_player_1798479812045.jpg';
import aiAvatarSrc from '../assets/images/avatar_ai_1798479813244.jpg';
import { t } from '../game/services';
import { computePlayerLevel, TURN_DURATION_MS } from '../game/turnTimer';
import type { BallState, CameraMode, Language, MatchState, PlayerInfo, SpinInput } from '../game/types';
import { BallPip } from './BallPip';
import { SpinControl } from './SpinControl';
import { VerticalAimSlider } from './VerticalAimSlider';
import { VerticalPowerMeter } from './VerticalPowerMeter';

const QUICK_CHAT_OPTIONS = [
  'Good luck!',
  'Nice shot!',
  'Oops!',
  'Well played!',
  'Hurry up!',
  'Rematch?',
];

interface PlayingHUDProps {
  match: MatchState;
  language: Language;
  cameraMode: CameraMode;
  isPortraitLayout?: boolean;
  touchMode: 'aim' | 'orbit';
  fineAim: boolean;
  placementValid?: boolean;
  soundEnabled: boolean;
  power: number;
  spin: SpinInput;
  aimAngleRad: number;
  aimSensitivity: number;
  guidelineEnabled: boolean;
  trajectoryAssist: boolean;
  bankShotEnabled: boolean;
  selectedBallId: number | null;
  turnSeconds: number;
  timeoutBannerActive?: boolean;
  chatBubble?: { playerIndex: 0 | 1; text: string } | null;
  onPowerChange: (power: number) => void;
  onPowerAdjustingChange?: (active: boolean) => void;
  onSpinChange: (spin: SpinInput) => void;
  onAimDelta: (deltaRad: number) => void;
  onShoot: () => void;
  onConfirmPlacement: () => void;
  onResetPlacement: () => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onToggleAimAssist: () => void;
  onToggleGuideline: () => void;
  onToggleBankShot: () => void;
  onToggleTouchMode: () => void;
  onToggleFineAim: () => void;
  onToggleSound: () => void;
  onSendQuickChat: (msg: string) => void;
  onOpenSettings: () => void;
  onSafeAreaChange?: (topPx: number, bottomPx: number, sidePx: number) => void;
  onPause: () => void;
}

function getBallsForGroup(group: PlayerInfo['group'], balls: BallState[]) {
  if (group === 'solids') return balls.filter((b) => b.id >= 1 && b.id <= 7);
  if (group === 'stripes') return balls.filter((b) => b.id >= 9 && b.id <= 15);
  return [];
}

function getRemainingInGroup(group: PlayerInfo['group'], balls: BallState[]): number {
  return getBallsForGroup(group, balls).filter((b) => !b.pocketed).length;
}

function getGroupTitle(player: PlayerInfo, openTable: boolean, balls: BallState[]): string {
  if (openTable || !player.group) return 'OPEN TABLE';
  const left = getRemainingInGroup(player.group, balls);
  if (left === 0) return '8-BALL';
  return `${player.group === 'solids' ? 'SOLIDS' : 'STRIPES'} · ${left} LEFT`;
}

function AvatarFrame({
  src,
  fallbackLabel,
  alt,
  active,
  turnSeconds,
  isTimeoutWarning,
  size,
}: {
  src: string;
  fallbackLabel: string;
  alt: string;
  active: boolean;
  turnSeconds: number;
  isTimeoutWarning: 'none' | 'amber' | 'red';
  size: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const progress = Math.max(0, Math.min(1, turnSeconds / (TURN_DURATION_MS / 1000)));
  const strokeW = 3.2;
  const r = size / 2 - strokeW / 2;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - progress);
  const ringColor =
    isTimeoutWarning === 'red'
      ? '#ef4444'
      : isTimeoutWarning === 'amber'
        ? '#f59e0b'
        : active
          ? '#6ee7a8'
          : '#c89b44';

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div
        className="w-full h-full rounded-full overflow-hidden flex items-center justify-center border-2 border-[#f0ca72]/85 bg-[#1b140f]"
        style={{
          boxShadow: active
            ? '0 0 14px rgba(242,202,108,0.52), 0 4px 12px rgba(0,0,0,0.72)'
            : '0 4px 10px rgba(0,0,0,0.65)',
        }}
      >
        {!imgFailed ? (
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <span className="font-display font-bold text-[#f3d489]" style={{ fontSize: size * 0.34 }}>
            {fallbackLabel}
          </span>
        )}
      </div>

      {/* Authoritative turn countdown progress ring wrapping avatar */}
      <svg
        width={size + 6}
        height={size + 6}
        viewBox={`0 0 ${size + 6} ${size + 6}`}
        className="pointer-events-none absolute -inset-[3px] -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={(size + 6) / 2}
          cy={(size + 6) / 2}
          r={r + 1.8}
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={active ? 3.2 : 1.5}
        />
        {active && (
          <circle
            cx={(size + 6) / 2}
            cy={(size + 6) / 2}
            r={r + 1.8}
            fill="none"
            stroke={ringColor}
            strokeWidth={3.4}
            strokeLinecap="round"
            strokeDasharray={circ + 12}
            strokeDashoffset={dashOffset}
          />
        )}
      </svg>
    </div>
  );
}

function LevelStarBadge({ level, compact }: { level: number; compact?: boolean }) {
  const s = compact ? 22 : 26;
  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: s, height: s }}
      title={`Level ${level}`}
    >
      <Star
        className="w-full h-full text-[#f4c64f] fill-[#f4c64f] drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
        strokeWidth={1.4}
      />
      <span
        className="absolute inset-0 flex items-center justify-center font-mono-num font-extrabold text-[#1e1406] leading-none pt-[1px]"
        style={{ fontSize: compact ? 8.5 : 9.5 }}
      >
        {level}
      </span>
    </div>
  );
}

function PlayerCard({
  player,
  otherPlayer,
  balls,
  openTable,
  active,
  side,
  avatarSrc,
  turnSeconds,
  compact,
  selectedBallId,
  chatText,
}: {
  player: PlayerInfo;
  otherPlayer: PlayerInfo;
  balls: BallState[];
  openTable: boolean;
  active: boolean;
  side: 'left' | 'right';
  avatarSrc: string;
  turnSeconds: number;
  compact: boolean;
  selectedBallId: number | null;
  chatText: string | null;
}) {
  const groupBalls = player.group ? getBallsForGroup(player.group, balls) : [];
  const otherLeft = otherPlayer.group ? getRemainingInGroup(otherPlayer.group, balls) : 7;
  const displayBalls =
    groupBalls.length > 0
      ? groupBalls
      : side === 'left'
        ? balls.filter((b) => b.id >= 1 && b.id <= 7)
        : balls.filter((b) => b.id >= 9 && b.id <= 15);
  const eightBall = balls.find((b) => b.id === 8);
  const onEight = Boolean(!openTable && player.group && getRemainingInGroup(player.group, balls) === 0);
  const level = computePlayerLevel(player.rating);
  const isLeft = side === 'left';
  const warn: 'none' | 'amber' | 'red' = !active
    ? 'none'
    : turnSeconds <= 10
      ? 'red'
      : turnSeconds <= 20
        ? 'amber'
        : 'none';
  const avatarSize = compact ? 40 : 52;
  const pipSize = compact ? 15 : 20;

  return (
    <div
      data-testid={isLeft ? 'player-card-0' : 'player-card-1'}
      className={`relative flex items-center gap-2 min-w-0 ${
        isLeft ? 'flex-row text-left' : 'flex-row-reverse text-right'
      }`}
    >
      <AvatarFrame
        src={avatarSrc}
        fallbackLabel={player.name.slice(0, 2).toUpperCase()}
        alt={player.name}
        active={active}
        turnSeconds={active ? turnSeconds : 60}
        isTimeoutWarning={warn}
        size={avatarSize}
      />

      {/* Live local quick-chat speech bubble */}
      {chatText && (
        <div
          className={`absolute top-full mt-2 z-50 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#1b1408] bg-[#f7e5b4] border border-[#b58d46] shadow-[0_6px_16px_rgba(0,0,0,0.65)] whitespace-nowrap pc-fade-in ${
            isLeft ? 'left-0' : 'right-0'
          }`}
        >
          {chatText}
        </div>
      )}

      <div className={`flex flex-col min-w-0 ${isLeft ? 'items-start' : 'items-end'}`}>
        {/* Name + Star Level Badge + Active Turn Timer */}
        <div
          className={`flex items-center gap-1.5 min-w-0 ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          <span
            className="font-semibold text-[#fbf6ea] truncate leading-tight"
            style={{
              fontSize: compact ? 12 : 15,
              maxWidth: compact ? 82 : 138,
              textShadow: '0 1px 4px rgba(0,0,0,0.9)',
            }}
          >
            {player.name}
          </span>
          <LevelStarBadge level={level} compact={compact} />
          {active && (
            <span
              data-testid="turn-timer"
              className={`font-mono-num font-bold rounded px-1.5 py-[2px] border leading-none shadow-[0_2px_6px_rgba(0,0,0,0.6)] ${
                warn === 'red'
                  ? 'bg-[#5c1414]/95 border-[#ef4444] text-[#fecaca]'
                  : warn === 'amber'
                    ? 'bg-[#4f320d]/95 border-[#f59e0b] text-[#fde68a]'
                    : 'bg-[#0f3828]/95 border-[#5bd99a]/75 text-[#c8ffe1]'
              }`}
              style={{ fontSize: compact ? 9.5 : 11 }}
            >
              {turnSeconds}s
            </span>
          )}
        </div>

        {/* Group status line */}
        <span
          className="font-semibold uppercase tracking-[0.06em] leading-tight mt-[1px]"
          style={{
            fontSize: compact ? 8.5 : 10.5,
            color: onEight ? '#6fe0a4' : '#e6d8bd',
            textShadow: '0 1px 3px rgba(0,0,0,0.9)',
          }}
        >
          {openTable
            ? 'OPEN TABLE'
            : onEight
              ? '8-BALL TARGET'
              : getGroupTitle(player, openTable, balls)}
          {!openTable && !compact && otherLeft === 0 ? '' : ''}
        </span>

        {/* Numbered 7-ball rack row */}
        <div
          className={`flex items-center gap-[3px] mt-1 ${
            isLeft ? 'justify-start' : 'justify-end'
          }`}
        >
          {onEight && eightBall ? (
            <BallPip id={8} size={pipSize + 2} pocketed={eightBall.pocketed} active />
          ) : (
            displayBalls.map((b) => (
              <BallPip
                key={b.id}
                id={b.id}
                size={pipSize}
                pocketed={b.pocketed}
                active={
                  (!openTable && player.group !== null && active) ||
                  (selectedBallId !== null && selectedBallId === b.id)
                }
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/** Tactile bottom-left dark beveled square icon button with golden active glow */
function DockToggleButton({
  active,
  label,
  onClick,
  icon,
  compact,
  testId,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  icon: React.ReactNode;
  compact: boolean;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      onClick={onClick}
      className={`flex flex-col items-center justify-center rounded-[12px] border cursor-pointer transition-all active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095] ${
        active
          ? 'text-[#fff7df] border-[#f4cc6a]'
          : 'text-[#e3dac7] border-[#ffffff]/14 hover:border-[#d4af6a]/55'
      }`}
      style={{
        minWidth: compact ? 62 : 76,
        height: compact ? 50 : 58,
        padding: compact ? '4px 6px' : '6px 9px',
        background: active
          ? 'linear-gradient(180deg, rgba(164,120,38,0.94) 0%, rgba(98,69,19,0.96) 100%)'
          : 'linear-gradient(180deg, rgba(30,27,25,0.95) 0%, rgba(16,14,12,0.97) 100%)',
        boxShadow: active
          ? '0 0 18px rgba(242,194,76,0.42), inset 0 1px 0 rgba(255,244,200,0.45), 0 5px 14px rgba(0,0,0,0.65)'
          : 'inset 0 1px 0 rgba(255,255,255,0.08), 0 5px 14px rgba(0,0,0,0.6)',
      }}
    >
      <div className="mb-0.5">{icon}</div>
      <span
        className="font-medium leading-none tracking-[0.01em] whitespace-nowrap"
        style={{ fontSize: compact ? 9.5 : 11 }}
      >
        {label}
      </span>
    </button>
  );
}

export const PlayingHUD: React.FC<PlayingHUDProps> = ({
  match,
  language,
  cameraMode,
  isPortraitLayout = false,
  touchMode,
  fineAim,
  placementValid = true,
  soundEnabled,
  power,
  spin,
  aimAngleRad,
  aimSensitivity,
  guidelineEnabled,
  trajectoryAssist,
  bankShotEnabled,
  selectedBallId,
  turnSeconds,
  timeoutBannerActive = false,
  chatBubble = null,
  onPowerChange,
  onPowerAdjustingChange,
  onSpinChange,
  onAimDelta,
  onShoot,
  onConfirmPlacement,
  onResetPlacement,
  onSetCameraMode,
  onToggleAimAssist,
  onToggleGuideline,
  onToggleBankShot,
  onToggleTouchMode,
  onToggleFineAim,
  onToggleSound,
  onSendQuickChat,
  onOpenSettings,
  onSafeAreaChange,
  onPause,
}) => {
  const [chatOpen, setChatOpen] = useState(false);

  const topBarRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const leftMeterRef = useRef<HTMLDivElement>(null);
  const rightSliderRef = useRef<HTMLDivElement>(null);

  const activePlayer = match.players[match.currentPlayer];
  const isAITurn = activePlayer.isAI;
  const isPlacement =
    match.gameplayPhase === 'CUE_BALL_PLACEMENT' || (match.ballInHand && !isAITurn);
  const canShoot =
    !isAITurn && !isPlacement && match.phase === 'aiming' && match.winner === null;
  const canAdjust =
    !isAITurn && !isPlacement && match.phase === 'aiming' && match.winner === null;
  const isSpinZero = Math.abs(spin.x) < 0.02 && Math.abs(spin.y) < 0.02;

  const p0OnEight =
    !match.openTable &&
    match.players[0].group !== null &&
    getRemainingInGroup(match.players[0].group, match.balls) === 0;
  const p1OnEight =
    !match.openTable &&
    match.players[1].group !== null &&
    getRemainingInGroup(match.players[1].group, match.balls) === 0;
  const activeOnEight = match.currentPlayer === 0 ? p0OnEight : p1OnEight;

  // Measure actual rendered HUD bar sizes and flanking control widths for exact 3D table framing
  useLayoutEffect(() => {
    const notify = () => {
      if (!onSafeAreaChange) return;
      const topH = topBarRef.current?.getBoundingClientRect().height ?? (isPortraitLayout ? 96 : 74);
      const botH = bottomBarRef.current?.getBoundingClientRect().height ?? (isPortraitLayout ? 128 : 88);
      const leftW = leftMeterRef.current?.getBoundingClientRect().width ?? 0;
      const rightW = rightSliderRef.current?.getBoundingClientRect().width ?? 0;
      const maxSide = Math.max(leftW, rightW, isPortraitLayout ? 56 : 94);
      onSafeAreaChange(Math.ceil(topH + 10), Math.ceil(botH + 10), Math.ceil(maxSide + 14));
    };
    notify();
    const ro = new ResizeObserver(notify);
    if (topBarRef.current) ro.observe(topBarRef.current);
    if (bottomBarRef.current) ro.observe(bottomBarRef.current);
    if (leftMeterRef.current) ro.observe(leftMeterRef.current);
    if (rightSliderRef.current) ro.observe(rightSliderRef.current);
    return () => ro.disconnect();
  }, [isPortraitLayout, isPlacement, onSafeAreaChange]);

  // Close chat popover on Escape
  useEffect(() => {
    if (!chatOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChatOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chatOpen]);

  // Contextual slim status banner ONLY when meaningful
  let bannerText = '';
  let bannerTone: 'emerald' | 'gold' | 'red' = 'gold';
  if (timeoutBannerActive) {
    bannerText = t(language, 'timeOutBanner');
    bannerTone = 'red';
  } else if (isPlacement && !isAITurn) {
    bannerText = !placementValid
      ? t(language, 'invalidPlacement')
      : match.ballInHandKitchenOnly
        ? t(language, 'ballInHandKitchen')
        : t(language, 'ballInHand');
    bannerTone = !placementValid ? 'red' : 'emerald';
  } else if (isAITurn && (match.phase === 'ai_thinking' || match.phase === 'shooting')) {
    bannerText = t(language, 'aiThinking');
    bannerTone = 'gold';
  } else if (match.lastFoul && match.phase === 'aiming') {
    bannerText = match.lastFoul;
    bannerTone = 'red';
  } else if (activeOnEight && !isAITurn && match.phase === 'aiming') {
    bannerText = t(language, 'onEight');
    bannerTone = 'emerald';
  }

  const cameraModes: { id: CameraMode; label: string }[] = [
    { id: 'standard', label: t(language, 'camera3d') },
    { id: 'precision', label: t(language, 'cameraPrecision') },
    { id: 'topdown', label: t(language, 'cameraTop') },
    { id: 'follow', label: t(language, 'cameraFollow') },
  ];

  const isOrbitAvailable = cameraMode !== 'topdown' && !isPlacement;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between overflow-hidden">
      {/* ==================== TOP BAR (Menu | Player Card | VS | Opponent Card | Chat & Settings) ==================== */}
      <div
        ref={topBarRef}
        className="w-full shrink-0"
        style={{
          padding: isPortraitLayout
            ? 'max(8px, env(safe-area-inset-top)) 10px 6px'
            : 'max(8px, env(safe-area-inset-top)) 16px 6px',
          background:
            'linear-gradient(180deg, rgba(16,9,5,0.90) 0%, rgba(16,9,5,0.56) 76%, rgba(16,9,5,0) 100%)',
        }}
      >
        {isPortraitLayout ? (
          <div className="pointer-events-auto flex flex-col gap-2">
            {/* Portrait Row 1: Menu | VS | Chat & Settings */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                data-testid="menu-btn"
                aria-label={t(language, 'menu')}
                onClick={onPause}
                className="shrink-0 flex items-center justify-center rounded-[10px] border-2 border-[#e6be67]/85 text-[#f6d47d] cursor-pointer active:scale-95"
                style={{
                  width: 36,
                  height: 36,
                  background: 'linear-gradient(180deg, rgba(44,32,18,0.96) 0%, rgba(18,13,9,0.98) 100%)',
                }}
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2">
                <div className="relative flex items-center justify-center w-9 h-9 select-none" aria-label="Versus">
                  <svg viewBox="0 0 64 66" className="w-full h-full drop-shadow-[0_3px_8px_rgba(0,0,0,0.85)]">
                    <polygon points="32,3 59,17 59,46 32,63 5,46 5,17" fill="#181b28" stroke="#e6c478" strokeWidth="3.2" />
                    <text x="32" y="42" textAnchor="middle" fill="#f7cf63" fontFamily="Cinzel, Georgia, serif" fontWeight="800" fontSize="24">
                      {t(language, 'vs')}
                    </text>
                  </svg>
                </div>
              </div>

              <div className="relative shrink-0 flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="chat-btn"
                  aria-label={t(language, 'chat')}
                  aria-expanded={chatOpen}
                  onClick={() => setChatOpen((v) => !v)}
                  className="flex items-center justify-center rounded-full border-2 border-[#e6be67]/85 text-[#f6d47d] cursor-pointer active:scale-95"
                  style={{ width: 34, height: 34, background: 'radial-gradient(circle at 35% 30%, #3a2b19 0%, #140f0b 80%)' }}
                >
                  <MessageSquare className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="settings-btn"
                  aria-label={t(language, 'settings')}
                  onClick={onOpenSettings}
                  className="flex items-center justify-center rounded-full border-2 border-[#e6be67]/85 text-[#f6d47d] cursor-pointer active:scale-95"
                  style={{ width: 34, height: 34, background: 'radial-gradient(circle at 35% 30%, #3a2b19 0%, #140f0b 80%)' }}
                >
                  <Settings className="w-4 h-4" />
                </button>
                {chatOpen && (
                  <div
                    data-testid="chat-popover"
                    className="absolute right-0 top-full mt-2 w-44 rounded-xl border border-[#e0b861]/55 p-2 shadow-[0_14px_34px_rgba(0,0,0,0.82)] z-50 pc-fade-in"
                    style={{ background: 'rgba(18,14,11,0.97)' }}
                  >
                    <div className="flex items-center justify-between mb-1.5 px-1">
                      <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#e8c673]">Quick Chat</span>
                      <button type="button" aria-label="Toggle Sound" onClick={onToggleSound} className="p-1 rounded text-[#d4c8b0]">
                        {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="flex flex-col gap-1">
                      {QUICK_CHAT_OPTIONS.map((msg) => (
                        <button
                          key={msg}
                          type="button"
                          onClick={() => {
                            onSendQuickChat(msg);
                            setChatOpen(false);
                          }}
                          className="text-left px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#f3efe6] bg-[#2a2118] border border-white/8"
                        >
                          {msg}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Portrait Row 2: Two clean non-overlapping player cards */}
            <div className="grid grid-cols-2 gap-2 items-center">
              <PlayerCard
                player={match.players[0]}
                otherPlayer={match.players[1]}
                balls={match.balls}
                openTable={match.openTable}
                active={match.currentPlayer === 0 && match.winner === null}
                side="left"
                avatarSrc={playerAvatarSrc}
                turnSeconds={turnSeconds}
                compact
                selectedBallId={selectedBallId}
                chatText={chatBubble?.playerIndex === 0 ? chatBubble.text : null}
              />
              <PlayerCard
                player={match.players[1]}
                otherPlayer={match.players[0]}
                balls={match.balls}
                openTable={match.openTable}
                active={match.currentPlayer === 1 && match.winner === null}
                side="right"
                avatarSrc={match.players[1].isAI ? aiAvatarSrc : playerAvatarSrc}
                turnSeconds={turnSeconds}
                compact
                selectedBallId={selectedBallId}
                chatText={chatBubble?.playerIndex === 1 ? chatBubble.text : null}
              />
            </div>
          </div>
        ) : (
        <div className="pointer-events-auto relative mx-auto flex items-center justify-between gap-2 max-w-[1440px]">
          {/* Far-Left Gold Menu Button */}
          <button
            type="button"
            data-testid="menu-btn"
            aria-label={t(language, 'menu')}
            onClick={onPause}
            className="shrink-0 flex items-center justify-center rounded-[12px] border-2 border-[#e6be67]/85 text-[#f6d47d] cursor-pointer active:scale-95 transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095]"
            style={{
              width: 46,
              height: 46,
              background: 'linear-gradient(180deg, rgba(44,32,18,0.96) 0%, rgba(18,13,9,0.98) 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,232,175,0.35)',
            }}
          >
            <Menu className="w-6 h-6" />
          </button>

          {/* Player & Opponent Scoreboard Flanking Central VS Emblem */}
          <div className="flex-1 min-w-0 flex items-center justify-between gap-4 px-3">
            <PlayerCard
              player={match.players[0]}
              otherPlayer={match.players[1]}
              balls={match.balls}
              openTable={match.openTable}
              active={match.currentPlayer === 0 && match.winner === null}
              side="left"
              avatarSrc={playerAvatarSrc}
              turnSeconds={turnSeconds}
              compact={false}
              selectedBallId={selectedBallId}
              chatText={chatBubble?.playerIndex === 0 ? chatBubble.text : null}
            />

            {/* Central Metallic Beveled VS Emblem */}
            <div
              className="shrink-0 relative flex items-center justify-center select-none"
              style={{ width: 58, height: 60 }}
              aria-label="Versus"
            >
              <svg viewBox="0 0 64 66" className="w-full h-full drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]">
                <defs>
                  <linearGradient id="vsRim" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#9ec5ff" />
                    <stop offset="50%" stopColor="#e6c478" />
                    <stop offset="100%" stopColor="#a78bfa" />
                  </linearGradient>
                  <linearGradient id="vsBg" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#262a3d" />
                    <stop offset="100%" stopColor="#0f111a" />
                  </linearGradient>
                  <linearGradient id="vsText" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#fff2b5" />
                    <stop offset="55%" stopColor="#f0bd46" />
                    <stop offset="100%" stopColor="#b07a14" />
                  </linearGradient>
                </defs>
                <polygon
                  points="32,3 59,17 59,46 32,63 5,46 5,17"
                  fill="url(#vsBg)"
                  stroke="url(#vsRim)"
                  strokeWidth="2.8"
                />
                <text
                  x="32"
                  y="41"
                  textAnchor="middle"
                  fill="url(#vsText)"
                  fontFamily="Cinzel, Georgia, serif"
                  fontWeight="800"
                  fontSize="24"
                  letterSpacing="1"
                >
                  {t(language, 'vs')}
                </text>
              </svg>
            </div>

            <PlayerCard
              player={match.players[1]}
              otherPlayer={match.players[0]}
              balls={match.balls}
              openTable={match.openTable}
              active={match.currentPlayer === 1 && match.winner === null}
              side="right"
              avatarSrc={match.players[1].isAI ? aiAvatarSrc : playerAvatarSrc}
              turnSeconds={turnSeconds}
              compact={false}
              selectedBallId={selectedBallId}
              chatText={chatBubble?.playerIndex === 1 ? chatBubble.text : null}
            />
          </div>

          {/* Far-Right Circular Gold Chat & Settings Buttons */}
          <div className="relative shrink-0 flex items-center gap-2">
            <button
              type="button"
              data-testid="chat-btn"
              aria-label={t(language, 'chat')}
              aria-expanded={chatOpen}
              onClick={() => setChatOpen((v) => !v)}
              className="flex items-center justify-center rounded-full border-2 border-[#e6be67]/85 text-[#f6d47d] cursor-pointer active:scale-95 transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095]"
              style={{
                width: 44,
                height: 44,
                background: chatOpen
                  ? 'linear-gradient(180deg, rgba(132,96,32,0.96) 0%, rgba(72,50,14,0.98) 100%)'
                  : 'radial-gradient(circle at 35% 30%, #3a2b19 0%, #140f0b 80%)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,232,175,0.32)',
              }}
            >
              <MessageSquare className="w-5 h-5" />
            </button>

            <button
              type="button"
              data-testid="settings-btn"
              aria-label={t(language, 'settings')}
              onClick={onOpenSettings}
              className="flex items-center justify-center rounded-full border-2 border-[#e6be67]/85 text-[#f6d47d] cursor-pointer active:scale-95 transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095]"
              style={{
                width: 44,
                height: 44,
                background: 'radial-gradient(circle at 35% 30%, #3a2b19 0%, #140f0b 80%)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,232,175,0.32)',
              }}
            >
              <Settings className="w-5 h-5" />
            </button>

            {/* Quick-Chat Popover */}
            {chatOpen && (
              <div
                data-testid="chat-popover"
                className="absolute right-0 top-full mt-2 w-44 rounded-xl border border-[#e0b861]/55 p-2 shadow-[0_14px_34px_rgba(0,0,0,0.82)] z-50 pc-fade-in"
                style={{ background: 'rgba(18,14,11,0.97)' }}
              >
                <div className="flex items-center justify-between mb-1.5 px-1">
                  <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#e8c673]">
                    Quick Chat
                  </span>
                  <button
                    type="button"
                    aria-label="Toggle Sound"
                    onClick={onToggleSound}
                    className="p-1 rounded text-[#d4c8b0] hover:text-[#f6d47d] cursor-pointer"
                  >
                    {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  {QUICK_CHAT_OPTIONS.map((msg) => (
                    <button
                      key={msg}
                      type="button"
                      onClick={() => {
                        onSendQuickChat(msg);
                        setChatOpen(false);
                      }}
                      className="text-left px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#f3efe6] bg-[#2a2118] hover:bg-[#3f2f1c] border border-white/8 hover:border-[#e0b861]/45 cursor-pointer transition-colors"
                    >
                      {msg}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Slim Contextual Alert Banner (ONLY displayed for timeout, ball-in-hand, foul, AI turn, or 8-ball target) */}
        {bannerText && (
          <div className="mt-1 flex justify-center pointer-events-none">
            <div
              data-testid="status-banner"
              className={`px-3.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-[0.06em] border shadow-[0_6px_18px_rgba(0,0,0,0.72)] ${
                bannerTone === 'red'
                  ? 'bg-[#3d0f0f]/95 border-[#ef4444]/75 text-[#fecaca]'
                  : bannerTone === 'emerald'
                    ? 'bg-[#0e3626]/95 border-[#6fe0a4]/70 text-[#d1fae5]'
                    : 'bg-[#2a1f0f]/95 border-[#e6be67]/70 text-[#fae7b5]'
              }`}
            >
              {bannerText}
            </div>
          </div>
        )}
      </div>

      {/* ==================== LEFT & RIGHT FLANKING CONTROLLERS ==================== */}
      {!isPlacement && (
        <div className="relative flex-1 min-h-0 flex items-center justify-between px-2 sm:px-4 pointer-events-none">
          {/* LEFT FLANK: Vertical Power Meter */}
          <div ref={leftMeterRef} className="pointer-events-auto shrink-0">
            <VerticalPowerMeter
              power={power}
              disabled={!canAdjust}
              compact={isPortraitLayout}
              onChange={onPowerChange}
              onAdjustingChange={onPowerAdjustingChange}
            />
          </div>

          {/* RIGHT FLANK: Premium Golden Vertical Aim Slider with Blue Arc */}
          <div ref={rightSliderRef} className="pointer-events-auto shrink-0">
            <VerticalAimSlider
              aimAngleRad={aimAngleRad}
              sensitivity={aimSensitivity}
              fineAim={fineAim}
              disabled={!canAdjust}
              compact={isPortraitLayout}
              onAimDelta={onAimDelta}
            />
          </div>
        </div>
      )}

      {/* ==================== BOTTOM CONTROLS DOCK ==================== */}
      <div
        ref={bottomBarRef}
        className="w-full shrink-0"
        style={{
          padding: isPortraitLayout
            ? '6px 8px max(10px, env(safe-area-inset-bottom))'
            : '6px 18px max(12px, env(safe-area-inset-bottom))',
          background:
            'linear-gradient(0deg, rgba(16,9,5,0.90) 0%, rgba(16,9,5,0.52) 72%, rgba(16,9,5,0) 100%)',
        }}
      >
        {isPlacement ? (
          /* Mutually exclusive Ball-in-Hand placement bar (no Shoot/Power/Aim controls) */
          <div className="pointer-events-auto mx-auto flex items-center justify-center gap-3 py-1">
            <button
              type="button"
              data-testid="reset-cue-btn"
              onClick={onResetPlacement}
              className="flex items-center gap-1.5 h-11 px-4 rounded-xl text-xs font-semibold text-[#f3efe6] border border-[#e0b861]/45 cursor-pointer active:scale-95"
              style={{
                background: 'linear-gradient(180deg, rgba(38,30,22,0.96) 0%, rgba(18,14,10,0.98) 100%)',
              }}
            >
              <RotateCcw className="w-4 h-4 text-[#ecd095]" />
              {t(language, 'resetCue')}
            </button>

            <button
              type="button"
              data-testid="confirm-placement-btn"
              onClick={onConfirmPlacement}
              disabled={!placementValid}
              className="flex items-center gap-2 h-11 px-6 rounded-xl text-sm font-bold uppercase tracking-[0.04em] cursor-pointer active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
              style={{
                background: placementValid
                  ? 'linear-gradient(180deg, #52b788 0%, #1b6b4d 100%)'
                  : 'rgba(80,32,32,0.85)',
                color: '#07140d',
                border: '1px solid rgba(111,224,164,0.72)',
                boxShadow: placementValid ? '0 4px 16px rgba(27,107,77,0.45)' : 'none',
              }}
            >
              <Check className="w-4 h-4 stroke-[2.8]" />
              {t(language, 'confirmPlacement')}
            </button>
          </div>
        ) : isPortraitLayout ? (
          /* Portrait Ergonomic 2-Row Bottom Control Deck */
          <div className="pointer-events-auto flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <DockToggleButton
                  testId="toggle-aim-assist"
                  active={trajectoryAssist}
                  label={t(language, 'aimAssist')}
                  onClick={onToggleAimAssist}
                  compact
                  icon={<Compass className="w-4 h-4" />}
                />
                <DockToggleButton
                  testId="toggle-guideline"
                  active={guidelineEnabled}
                  label={t(language, 'guideline')}
                  onClick={onToggleGuideline}
                  compact
                  icon={<Crosshair className="w-4 h-4" />}
                />
                <DockToggleButton
                  testId="toggle-bank-shot"
                  active={bankShotEnabled}
                  label={t(language, 'bankShot')}
                  onClick={onToggleBankShot}
                  compact
                  icon={
                    <span className="flex items-center text-[12px] leading-none">
                      <ChevronLeft className="w-3.5 h-3.5 -mr-1" />
                      <ChevronRight className="w-3.5 h-3.5 -ml-1" />
                    </span>
                  }
                />
              </div>

              {/* Camera Segmented Pill (Compact) */}
              <div
                className="flex items-center rounded-full p-[3px] border border-[#e0b861]/45"
                style={{ background: 'rgba(18,14,11,0.95)' }}
                role="tablist"
                aria-label="Camera modes"
              >
                {cameraModes.map((cm) => {
                  const selected = cameraMode === cm.id;
                  return (
                    <button
                      key={cm.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      data-testid={`cam-mode-${cm.id}`}
                      onClick={() => onSetCameraMode(cm.id)}
                      className={`px-2 py-1.5 rounded-full text-[9.5px] font-semibold cursor-pointer transition-all ${
                        selected ? 'text-[#1c1306]' : 'text-[#ddd4c1]'
                      }`}
                      style={
                        selected
                          ? {
                              background: 'linear-gradient(180deg, #f8db89 0%, #c8912c 100%)',
                              boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                            }
                          : undefined
                      }
                    >
                      {cm.label.slice(0, 4)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SpinControl spin={spin} disabled={!canAdjust} onChange={onSpinChange} size={46} />
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] font-semibold text-[#f3efe6] leading-none">
                    {t(language, 'spin')}
                  </span>
                  <button
                    type="button"
                    data-testid="reset-spin-btn"
                    onClick={() => onSpinChange({ x: 0, y: 0 })}
                    disabled={isSpinZero || !canAdjust}
                    className="flex items-center gap-1 text-[10px] text-[#e0b861] hover:text-[#fae19c] disabled:opacity-40 cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    {t(language, 'resetSpin')}
                  </button>
                </div>
              </div>

              <button
                type="button"
                data-testid="shoot-btn"
                onClick={onShoot}
                disabled={!canShoot}
                className="flex items-center justify-center gap-2 h-12 px-7 rounded-full font-bold text-[#1d1305] cursor-pointer active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  fontSize: 16,
                  background: 'linear-gradient(180deg, #fae092 0%, #eab643 52%, #be841b 100%)',
                  border: '2px solid #fff0b8',
                  boxShadow:
                    '0 6px 20px rgba(0,0,0,0.7), 0 0 18px rgba(242,190,68,0.42), inset 0 2px 2px rgba(255,250,224,0.8)',
                }}
              >
                <Play className="w-4 h-4 fill-[#1d1305] stroke-[#1d1305]" />
                Shoot
              </button>
            </div>
          </div>
        ) : (
          /* Landscape Reference-Matched Single Row Bottom Control Deck */
          <div className="pointer-events-auto mx-auto max-w-[1440px] flex items-center justify-between gap-4">
            {/* LEFT: Aim Assist | Guideline | Bank Shot */}
            <div className="flex items-center gap-2.5 shrink-0">
              <DockToggleButton
                testId="toggle-aim-assist"
                active={trajectoryAssist}
                label={t(language, 'aimAssist')}
                onClick={onToggleAimAssist}
                compact={false}
                icon={<Compass className="w-5 h-5" />}
              />
              <DockToggleButton
                testId="toggle-guideline"
                active={guidelineEnabled}
                label={t(language, 'guideline')}
                onClick={onToggleGuideline}
                compact={false}
                icon={<Crosshair className="w-5 h-5" />}
              />
              <DockToggleButton
                testId="toggle-bank-shot"
                active={bankShotEnabled}
                label={t(language, 'bankShot')}
                onClick={onToggleBankShot}
                compact={false}
                icon={
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 17l6-10 4 6 6-4" />
                    <path d="M16 9h4v4" />
                  </svg>
                }
              />
            </div>

            {/* CENTER: Rounded Segmented Camera Bar (Standard | Precision | Overhead) + compact Orbit/Fine toggles */}
            <div className="flex items-center gap-2 shrink-0">
              <div
                className="flex items-center rounded-full p-1 border border-[#e0b861]/48 shadow-[0_8px_22px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.08)]"
                style={{
                  background: 'linear-gradient(180deg, rgba(24,20,17,0.96) 0%, rgba(12,10,8,0.97) 100%)',
                }}
                role="tablist"
                aria-label="Camera modes"
              >
                {cameraModes.map((cm) => {
                  const selected = cameraMode === cm.id;
                  return (
                    <button
                      key={cm.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      data-testid={`cam-mode-${cm.id}`}
                      onClick={() => onSetCameraMode(cm.id)}
                      className={`h-10 px-5 rounded-full text-[13px] font-semibold cursor-pointer transition-all whitespace-nowrap ${
                        selected
                          ? 'text-[#1c1306]'
                          : 'text-[#e9e1d2] hover:text-[#fff6dc]'
                      }`}
                      style={
                        selected
                          ? {
                              background: 'linear-gradient(180deg, #fae091 0%, #e4ae3a 58%, #b9821a 100%)',
                              boxShadow: '0 2px 10px rgba(0,0,0,0.45), inset 0 1px 1px rgba(255,248,214,0.8)',
                            }
                          : undefined
                      }
                    >
                      {cm.label}
                    </button>
                  );
                })}
              </div>

              {isOrbitAvailable && (
                <button
                  type="button"
                  data-testid="toggle-orbit-btn"
                  aria-label="Toggle orbit camera"
                  aria-pressed={touchMode === 'orbit'}
                  title={touchMode === 'orbit' ? 'Switch to Aim drag' : 'Switch to 3D Orbit drag'}
                  onClick={onToggleTouchMode}
                  className={`flex items-center justify-center w-9 h-9 rounded-full border cursor-pointer transition-colors ${
                    touchMode === 'orbit'
                      ? 'bg-[#8f6823]/90 border-[#f4cc6a] text-[#fff6dc]'
                      : 'bg-[#1a1612]/90 border-white/15 text-[#c7bda8] hover:text-[#f6d47d]'
                  }`}
                >
                  <Move3d className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                data-testid="toggle-fine-aim-btn"
                aria-label="Fine aim speed"
                aria-pressed={fineAim}
                title="Fine aiming sensitivity"
                onClick={onToggleFineAim}
                className={`flex items-center justify-center h-9 px-2.5 rounded-full border text-[10px] font-bold uppercase tracking-[0.06em] cursor-pointer transition-colors ${
                  fineAim
                    ? 'bg-[#0f4c36]/95 border-[#6fe0a4] text-[#d1fae5]'
                    : 'bg-[#1a1612]/90 border-white/15 text-[#c7bda8] hover:text-[#f6d47d]'
                }`}
              >
                {t(language, 'fineAim')}
              </button>
            </div>

            {/* RIGHT: Spin Control Pod + Glossy Golden Shoot Button */}
            <div className="flex items-center gap-3 shrink-0">
              <div
                className="flex items-center gap-2.5 rounded-full pl-1.5 pr-4 py-1 border border-[#e0b861]/40 shadow-[0_8px_22px_rgba(0,0,0,0.68)]"
                style={{
                  background: 'linear-gradient(180deg, rgba(24,20,17,0.96) 0%, rgba(12,10,8,0.97) 100%)',
                }}
              >
                <SpinControl spin={spin} disabled={!canAdjust} onChange={onSpinChange} size={48} />
                <div className="flex flex-col gap-0.5">
                  <span className="text-[12.5px] font-semibold text-[#f7f2e7] leading-tight">
                    {t(language, 'spin')}
                  </span>
                  <button
                    type="button"
                    data-testid="reset-spin-btn"
                    onClick={() => onSpinChange({ x: 0, y: 0 })}
                    disabled={isSpinZero || !canAdjust}
                    className="flex items-center gap-1 text-[11px] font-medium text-[#e0c178] hover:text-[#ffebb0] disabled:opacity-45 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {t(language, 'resetSpin')}
                  </button>
                </div>
              </div>

              <button
                type="button"
                data-testid="shoot-btn"
                onClick={onShoot}
                disabled={!canShoot}
                className="flex items-center justify-center gap-2.5 h-[56px] px-8 rounded-full font-bold text-[#1d1305] cursor-pointer active:scale-95 hover:brightness-105 transition-all disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#fff1c2]"
                style={{
                  fontSize: 20,
                  background: 'linear-gradient(180deg, #fce296 0%, #eab542 54%, #be8419 100%)',
                  border: '2px solid #fff2c4',
                  boxShadow:
                    '0 8px 24px rgba(0,0,0,0.72), 0 0 22px rgba(242,190,68,0.45), inset 0 2px 3px rgba(255,252,226,0.85)',
                }}
              >
                <Play className="w-5 h-5 fill-[#1d1305] stroke-[#1d1305]" />
                Shoot
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
