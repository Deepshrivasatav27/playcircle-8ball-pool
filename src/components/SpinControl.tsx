import React, { useRef } from 'react';
import type { SpinInput } from '../game/types';

interface SpinControlProps {
  spin: SpinInput;
  disabled?: boolean;
  onChange: (spin: SpinInput) => void;
  size?: number;
}

export const SpinControl: React.FC<SpinControlProps> = ({
  spin,
  disabled = false,
  onChange,
  size = 56,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = ref.current;
    if (!el || disabled) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.42;
    let dx = (clientX - cx) / maxR;
    let dy = -(clientY - cy) / maxR; // up = +topspin
    const dist = Math.hypot(dx, dy);
    if (dist > 0.92) {
      dx = (dx / dist) * 0.92;
      dy = (dy / dist) * 0.92;
    }
    onChange({ x: Number(dx.toFixed(2)), y: Number(dy.toFixed(2)) });
  };

  const dotX = 50 + spin.x * 36;
  const dotY = 50 - spin.y * 36;

  return (
    <div
      ref={ref}
      role="slider"
      aria-label="Cue ball spin contact point"
      aria-valuetext={`Left/Right ${Math.round(spin.x * 100)}%, Top/Back ${Math.round(spin.y * 100)}%`}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (disabled) return;
        draggingRef.current = true;
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore capture failures on synthetic or restricted WebView pointers
        }
        updateFromPointer(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (!draggingRef.current || disabled) return;
        updateFromPointer(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        draggingRef.current = false;
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release failures
        }
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        draggingRef.current = false;
      }}
      onLostPointerCapture={() => {
        draggingRef.current = false;
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange({ x: 0, y: 0 });
      }}
      className="relative shrink-0 rounded-full cursor-crosshair focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ecd095]"
      style={{
        width: size,
        height: size,
        opacity: disabled ? 0.5 : 1,
        touchAction: 'none',
      }}
    >
      <svg width={size} height={size} viewBox="0 0 100 100" className="block">
        <defs>
          <radialGradient id="cuePadGrad" cx="35%" cy="32%" r="70%">
            <stop offset="0%" stopColor="#fdfbf5" />
            <stop offset="72%" stopColor="#ddd5c4" />
            <stop offset="100%" stopColor="#9c9382" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="47" fill="url(#cuePadGrad)" stroke="#b58d46" strokeWidth="3" />
        <line x1="16" y1="50" x2="84" y2="50" stroke="rgba(20,24,26,0.18)" strokeWidth="1.5" />
        <line x1="50" y1="16" x2="50" y2="84" stroke="rgba(20,24,26,0.18)" strokeWidth="1.5" />
        <circle cx="50" cy="50" r="34" fill="none" stroke="rgba(180,45,42,0.22)" strokeWidth="1.5" strokeDasharray="4 4" />
        {/* Contact tip marker */}
        <circle cx={dotX} cy={dotY} r="10.5" fill="#c72c2a" stroke="#fdfbf5" strokeWidth="2.2" />
      </svg>
    </div>
  );
};
