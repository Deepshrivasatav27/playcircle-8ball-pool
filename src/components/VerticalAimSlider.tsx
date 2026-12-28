import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface VerticalAimSliderProps {
  aimAngleRad: number;
  sensitivity?: number;
  fineAim?: boolean;
  disabled?: boolean;
  compact?: boolean;
  onAimDelta: (deltaRad: number) => void;
}

/**
 * Reference-matched Right-Side Vertical Aiming Slider:
 * - Slim vertical dark/gold metallic housing with gold circular Up & Down chevron buttons (tap & hold)
 * - Large circular golden metallic draggable knob in center with recessed dark face & gold precision crosshair
 * - Illuminated electric-blue segmented curved arc wrapping the left side of the knob representing current cue angle (0-360°)
 * - Relative unbounded drag delta for continuous 360° aiming with spring-back visual knob offset (cue angle stays locked!)
 */
export const VerticalAimSlider: React.FC<VerticalAimSliderProps> = ({
  aimAngleRad,
  sensitivity = 1.0,
  fineAim = false,
  disabled = false,
  compact = false,
  onAimDelta,
}) => {
  const [knobOffsetY, setKnobOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef<{
    pointerId: number;
    lastY: number;
    accumOffset: number;
  } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);

  const maxVisualShift = compact ? 38 : 54;
  const housingH = compact ? 228 : 308;
  const housingW = compact ? 52 : 66;
  const knobSize = compact ? 64 : 84;
  const btnSize = compact ? 34 : 42;

  // Normalize angle to [0, 360) for blue segmented arc indicator
  const normDeg = (((aimAngleRad * 180) / Math.PI) % 360 + 360) % 360;

  const stopHoldRepeat = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  useEffect(() => stopHoldRepeat, [stopHoldRepeat]);

  const startHoldNudge = useCallback(
    (dir: -1 | 1, e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (disabled) return;
      stopHoldRepeat();
      const baseStep = fineAim ? 0.0085 : 0.022;
      const step = dir * baseStep * Math.max(0.4, Math.min(1.8, sensitivity));
      onAimDelta(step);
      holdTimerRef.current = window.setTimeout(() => {
        holdIntervalRef.current = window.setInterval(() => {
          onAimDelta(step * 0.85);
        }, 48);
      }, 220);
    },
    [disabled, fineAim, onAimDelta, sensitivity, stopHoldRepeat],
  );

  const endDrag = useCallback((el: HTMLElement | null, pointerId?: number) => {
    if (!dragRef.current) return;
    if (pointerId !== undefined && dragRef.current.pointerId !== pointerId) return;
    if (el) {
      try {
        if (el.hasPointerCapture?.(dragRef.current.pointerId)) {
          el.releasePointerCapture(dragRef.current.pointerId);
        }
      } catch {
        // Ignore release errors on synthetic pointers
      }
    }
    dragRef.current = null;
    setIsDragging(false);
    setKnobOffsetY(0);
  }, []);

  // Build 28 crisp segmented tick dashes along a curved left-side arc around the knob
  const arcRadius = compact ? 52 : 66;
  const svgW = arcRadius + 24;
  const svgH = (arcRadius + 18) * 2;
  const arcCx = svgW - 8;
  const arcCy = svgH / 2;
  const tickCount = 28;
  // Angle indicator slides cleanly along the curved arc according to normDeg (0..360)
  const activeTickIdx = Math.round((normDeg / 360) * (tickCount - 1));

  const ticks = [];
  for (let i = 0; i < tickCount; i++) {
    const t = i / (tickCount - 1); // 0 top .. 1 bottom
    const deg = 122 + t * 116; // Sweeps cleanly across the left semicircle facing the table
    const rad = (deg * Math.PI) / 180;
    const x1 = arcCx + Math.cos(rad) * (arcRadius - 5);
    const y1 = arcCy + Math.sin(rad) * (arcRadius - 5);
    const x2 = arcCx + Math.cos(rad) * (arcRadius + 5);
    const y2 = arcCy + Math.sin(rad) * (arcRadius + 5);
    const distFromActive = Math.abs(i - activeTickIdx);
    const wrappedDist = Math.min(distFromActive, tickCount - distFromActive);
    const isHot = wrappedDist <= 1;
    const isNear = wrappedDist <= 6;
    ticks.push(
      <line
        key={i}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={isHot ? '#99e2ff' : isNear ? '#3da5ff' : '#1b72e8'}
        strokeWidth={isHot ? 3.2 : 2.3}
        strokeLinecap="round"
        opacity={isHot ? 1 : isNear ? 0.92 : 0.72}
      />,
    );
  }

  return (
    <div
      data-testid="vertical-aim-slider"
      className="relative flex flex-col items-center justify-between select-none"
      style={{
        width: housingW,
        height: housingH,
        touchAction: 'none',
        opacity: disabled ? 0.5 : 1,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Slim dark & gold metallic vertical pill rail */}
      <div
        className="absolute inset-0 rounded-full border-2 border-[#e0b861]/78 shadow-[0_14px_34px_rgba(0,0,0,0.72),inset_0_1px_1px_rgba(255,236,184,0.38)]"
        style={{
          background:
            'linear-gradient(90deg, rgba(16,13,10,0.97) 0%, rgba(28,22,16,0.95) 50%, rgba(14,11,8,0.97) 100%)',
        }}
      >
        {/* Inner recessed vertical groove */}
        <div
          className="absolute left-1/2 -translate-x-1/2 rounded-full bg-[#090807] border border-[#b58d46]/35 shadow-[inset_0_0_8px_rgba(0,0,0,0.95)]"
          style={{
            top: btnSize + 14,
            bottom: btnSize + 14,
            width: compact ? 8 : 10,
          }}
        />
      </div>

      {/* Illuminated electric-blue curved segmented arc wrapping left side of center knob */}
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="pointer-events-none absolute top-1/2 -translate-y-1/2"
        style={{ right: housingW * 0.5 - 6 }}
        aria-hidden="true"
      >
        <defs>
          <filter id="aimArcGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {/* Subtle solid outer track glow */}
        <path
          d={`M ${arcCx + Math.cos((122 * Math.PI) / 180) * (arcRadius + 8)} ${
            arcCy + Math.sin((122 * Math.PI) / 180) * (arcRadius + 8)
          } A ${arcRadius + 8} ${arcRadius + 8} 0 0 1 ${
            arcCx + Math.cos((238 * Math.PI) / 180) * (arcRadius + 8)
          } ${arcCy + Math.sin((238 * Math.PI) / 180) * (arcRadius + 8)}`}
          fill="none"
          stroke="#268eff"
          strokeWidth="1.6"
          opacity="0.48"
        />
        <g filter="url(#aimArcGlow)">{ticks}</g>
      </svg>

      {/* Top Gold Up-Arrow Button */}
      <button
        type="button"
        data-testid="aim-up-btn"
        aria-label="Rotate cue up"
        disabled={disabled}
        onPointerDown={(e) => startHoldNudge(-1, e)}
        onPointerUp={stopHoldRepeat}
        onPointerLeave={stopHoldRepeat}
        onPointerCancel={stopHoldRepeat}
        onContextMenu={(e) => e.preventDefault()}
        className="relative z-10 mt-2.5 flex items-center justify-center rounded-full border-2 border-[#f2d07e] text-[#f5cf72] cursor-pointer active:scale-95 transition-transform shadow-[0_3px_10px_rgba(0,0,0,0.65),inset_0_1px_1px_rgba(255,244,210,0.45)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095]"
        style={{
          width: btnSize,
          height: btnSize,
          background: 'radial-gradient(circle at 35% 30%, #3d2f1a 0%, #17120c 72%)',
          touchAction: 'none',
        }}
      >
        <ChevronUp className={compact ? 'w-5 h-5 stroke-[2.8]' : 'w-6 h-6 stroke-[2.8]'} />
      </button>

      {/* Central Large Gold Draggable Crosshair Knob */}
      <div
        role="slider"
        aria-label="Fine vertical cue aim slider"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(normDeg)}
        tabIndex={disabled ? -1 : 0}
        data-testid="aim-knob"
        className="relative z-20 flex items-center justify-center rounded-full cursor-ns-resize focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095]"
        style={{
          width: knobSize,
          height: knobSize,
          transform: `translateY(${knobOffsetY}px)`,
          transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
          touchAction: 'none',
          background:
            'conic-gradient(from 35deg, #f9e09b 0deg, #b8842a 75deg, #f7dd94 145deg, #8a5e18 220deg, #f4d685 295deg, #f9e09b 360deg)',
          padding: compact ? 5 : 6,
          boxShadow: isDragging
            ? '0 0 22px rgba(240,198,98,0.55), 0 8px 22px rgba(0,0,0,0.85)'
            : '0 8px 22px rgba(0,0,0,0.82), 0 0 12px rgba(224,180,82,0.26)',
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (disabled) return;
          dragRef.current = {
            pointerId: e.pointerId,
            lastY: e.clientY,
            accumOffset: 0,
          };
          setIsDragging(true);
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {
            // Ignore capture errors on synthetic pointers
          }
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          const drag = dragRef.current;
          if (!drag || disabled || e.pointerId !== drag.pointerId) return;
          const dy = e.clientY - drag.lastY;
          drag.lastY = e.clientY;
          if (Math.abs(dy) < 0.01) return;

          // Unbounded relative vertical aim delta: drag up/down rotates continuously 360°
          const modeSens = fineAim ? 0.32 : 1.0;
          const sens = modeSens * Math.max(0.4, Math.min(1.8, sensitivity));
          onAimDelta(dy * 0.0085 * sens);

          // Visual knob moves smoothly within track bounds and springs back on release
          const nextOffset = Math.max(-maxVisualShift, Math.min(maxVisualShift, drag.accumOffset + dy * 0.58));
          drag.accumOffset = nextOffset;
          setKnobOffsetY(nextOffset);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          endDrag(e.currentTarget, e.pointerId);
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          endDrag(e.currentTarget, e.pointerId);
        }}
        onLostPointerCapture={() => endDrag(null)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onAimDelta(-0.025 * sensitivity);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
            e.preventDefault();
            onAimDelta(0.025 * sensitivity);
          }
        }}
      >
        {/* Recessed dark metallic inner face with crisp golden crosshair */}
        <div
          className="w-full h-full rounded-full flex items-center justify-center border border-[#7c581e]/90 shadow-[inset_0_3px_10px_rgba(0,0,0,0.92)]"
          style={{
            background: 'radial-gradient(circle at 40% 35%, #2a2216 0%, #0f0d0a 72%, #070605 100%)',
          }}
        >
          <svg
            width={compact ? 28 : 36}
            height={compact ? 28 : 36}
            viewBox="0 0 36 36"
            aria-hidden="true"
          >
            <circle cx="18" cy="18" r="10.5" fill="none" stroke="#f2cc6c" strokeWidth="2.2" />
            <circle cx="18" cy="18" r="2.2" fill="#f7de94" />
            <line x1="18" y1="2.5" x2="18" y2="11.5" stroke="#f2cc6c" strokeWidth="2.3" strokeLinecap="round" />
            <line x1="18" y1="24.5" x2="18" y2="33.5" stroke="#f2cc6c" strokeWidth="2.3" strokeLinecap="round" />
            <line x1="2.5" y1="18" x2="11.5" y2="18" stroke="#f2cc6c" strokeWidth="2.3" strokeLinecap="round" />
            <line x1="24.5" y1="18" x2="33.5" y2="18" stroke="#f2cc6c" strokeWidth="2.3" strokeLinecap="round" />
          </svg>
        </div>
      </div>

      {/* Bottom Gold Down-Arrow Button */}
      <button
        type="button"
        data-testid="aim-down-btn"
        aria-label="Rotate cue down"
        disabled={disabled}
        onPointerDown={(e) => startHoldNudge(1, e)}
        onPointerUp={stopHoldRepeat}
        onPointerLeave={stopHoldRepeat}
        onPointerCancel={stopHoldRepeat}
        onContextMenu={(e) => e.preventDefault()}
        className="relative z-10 mb-2.5 flex items-center justify-center rounded-full border-2 border-[#f2d07e] text-[#f5cf72] cursor-pointer active:scale-95 transition-transform shadow-[0_3px_10px_rgba(0,0,0,0.65),inset_0_1px_1px_rgba(255,244,210,0.45)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095]"
        style={{
          width: btnSize,
          height: btnSize,
          background: 'radial-gradient(circle at 35% 30%, #3d2f1a 0%, #17120c 72%)',
          touchAction: 'none',
        }}
      >
        <ChevronDown className={compact ? 'w-5 h-5 stroke-[2.8]' : 'w-6 h-6 stroke-[2.8]'} />
      </button>
    </div>
  );
};
