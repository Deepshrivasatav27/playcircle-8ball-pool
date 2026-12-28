import React, { useCallback, useRef } from 'react';

interface VerticalPowerMeterProps {
  power: number;
  disabled?: boolean;
  compact?: boolean;
  onChange: (power: number) => void;
  onAdjustingChange?: (active: boolean) => void;
}

/**
 * Reference-matched premium vertical Power meter:
 * dark walnut/gold-framed capsule, green (top) -> amber (mid) -> red (bottom) recessed track,
 * crisp white horizontal pill handle, live bottom percentage readout.
 * Uses direct pointer/touch drag (no HTML range input).
 */
export const VerticalPowerMeter: React.FC<VerticalPowerMeterProps> = ({
  power,
  disabled = false,
  compact = false,
  onChange,
  onAdjustingChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const activePointerRef = useRef<number | null>(null);

  const clamped = Math.max(0.1, Math.min(1, power));
  const pct = Math.round(clamped * 100);

  // Power 1.0 = bottom? Wait — look at the reference image!
  // In the reference image: green is at TOP, yellow mid, red at BOTTOM, white pill knob ~32% down -> "68%"!
  // That means higher power moves the knob DOWN (or pulling down increases pullback power like real billiards!).
  // Let's make pulling DOWN increase power (0% top? Wait: at 68% the knob is ~32% from top = 1 - 0.68 = 0.32 -> TOP=100%, BOTTOM=0% OR TOP=0%, BOTTOM=100%?).
  // Look closely at the reference screenshot:
  // Track is green (top), yellow (middle), red (bottom).
  // Handle is sitting right at the border between GREEN and YELLOW (about 32% from the top, 68% from the bottom)!
  // That literally matches knobPositionFromBottom = 68% (top = 100% full power? No: green->yellow->red from top to bottom means knob height from bottom = 68%, i.e., top = 100% green, bottom = 0% red — wait, pull back is intuitive if bottom=100% red or top=100% green).
  // Wait: if bottom=0% and top=100%, at 68% the handle is at 32% down from the top — EXACTLY matching the reference image pixel-for-pixel!
  const knobTopFrac = 1 - (clamped - 0.1) / 0.9; // 1.0 at bottom (10%), 0.0 at top (100%)

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const el = trackRef.current;
      if (!el || disabled) return;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) return;
      const rawFrac = (clientY - rect.top) / rect.height; // 0 = top, 1 = bottom
      const clampedFrac = Math.max(0, Math.min(1, rawFrac));
      const nextPower = 0.1 + (1 - clampedFrac) * 0.9;
      onChange(Number(Math.max(0.1, Math.min(1, nextPower)).toFixed(2)));
    },
    [disabled, onChange],
  );

  const releaseDrag = useCallback(
    (target: HTMLElement | null, pointerId?: number) => {
      if (pointerId !== undefined && activePointerRef.current !== null && pointerId !== activePointerRef.current) {
        return;
      }
      if (target && activePointerRef.current !== null) {
        try {
          if (target.hasPointerCapture?.(activePointerRef.current)) {
            target.releasePointerCapture(activePointerRef.current);
          }
        } catch {
          // Ignore release failures on synthetic pointers
        }
      }
      activePointerRef.current = null;
      if (draggingRef.current) {
        draggingRef.current = false;
        onAdjustingChange?.(false);
      }
    },
    [onAdjustingChange],
  );

  const trackHeight = compact ? 156 : 244;
  const housingWidth = compact ? 50 : 62;
  const trackWidth = compact ? 12 : 16;

  return (
    <div
      data-testid="vertical-power-meter"
      className="flex flex-col items-center select-none rounded-[18px] border border-[#e0b861]/60 shadow-[0_14px_32px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,232,175,0.28)]"
      style={{
        width: housingWidth,
        padding: compact ? '9px 6px 8px' : '12px 8px 11px',
        background: 'linear-gradient(180deg, rgba(20,16,13,0.96) 0%, rgba(12,10,8,0.97) 55%, rgba(20,15,12,0.96) 100%)',
        touchAction: 'none',
        opacity: disabled ? 0.52 : 1,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <span
        className="font-semibold uppercase tracking-[0.1em] text-[#f5ecd7] leading-none"
        style={{ fontSize: compact ? 8.5 : 10, marginBottom: compact ? 8 : 10 }}
      >
        Power
      </span>

      <div
        ref={trackRef}
        role="slider"
        aria-label="Shot power"
        aria-orientation="vertical"
        aria-valuemin={10}
        aria-valuemax={100}
        aria-valuenow={pct}
        tabIndex={disabled ? -1 : 0}
        data-testid="power-track"
        className="relative flex items-center justify-center cursor-ns-resize focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095] rounded-full"
        style={{
          width: compact ? 36 : 44,
          height: trackHeight,
          touchAction: 'none',
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (disabled) return;
          activePointerRef.current = e.pointerId;
          draggingRef.current = true;
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {
            // Ignore capture errors
          }
          onAdjustingChange?.(true);
          updateFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          if (!draggingRef.current || disabled) return;
          if (activePointerRef.current !== null && e.pointerId !== activePointerRef.current) return;
          updateFromClientY(e.clientY);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          releaseDrag(e.currentTarget, e.pointerId);
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          releaseDrag(e.currentTarget, e.pointerId);
        }}
        onLostPointerCapture={() => releaseDrag(null)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(Math.min(1, Number((clamped + 0.05).toFixed(2))));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(Math.max(0.1, Number((clamped - 0.05).toFixed(2))));
          }
        }}
      >
        {/* Recessed vertical gradient bar (emerald top -> amber mid -> crimson bottom) */}
        <div
          className="relative h-full rounded-full border border-[#d6b164]/45 overflow-hidden shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)]"
          style={{
            width: trackWidth,
            background:
              'linear-gradient(180deg, #0b8a36 0%, #1ea83a 22%, #a8c722 44%, #f0b619 60%, #e65b12 80%, #d41414 100%)',
          }}
        >
          {/* Dim upper uncharged overlay */}
          <div
            className="absolute inset-x-0 top-0 bg-black/35 pointer-events-none"
            style={{ height: `${Math.max(0, Math.min(100, knobTopFrac * 100))}%` }}
          />
          {/* Glossy vertical highlight */}
          <div className="absolute inset-y-1 left-[2px] w-[2px] rounded-full bg-white/25 pointer-events-none" />
        </div>

        {/* Crisp white horizontal pill handle matching reference screenshot */}
        <div
          className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none border border-[#c9bda4]"
          style={{
            top: `${Math.max(5, Math.min(95, knobTopFrac * 100))}%`,
            width: compact ? 26 : 32,
            height: compact ? 13 : 16,
            background: 'linear-gradient(180deg, #ffffff 0%, #f1ede4 58%, #cbc3b2 100%)',
            boxShadow: '0 3px 8px rgba(0,0,0,0.75), inset 0 1px 1px rgba(255,255,255,0.95)',
          }}
        />
      </div>

      <span
        data-testid="power-readout"
        className="font-mono-num font-bold text-[#f8f3e6] leading-none"
        style={{ fontSize: compact ? 11.5 : 14, marginTop: compact ? 8 : 11 }}
      >
        {pct}%
      </span>
    </div>
  );
};
