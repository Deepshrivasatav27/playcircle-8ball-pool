import React from 'react';
import { BALL_PALETTE } from '../game/constants';

interface BallPipProps {
  id: number;
  size?: number;
  pocketed?: boolean;
  active?: boolean;
}

export const BallPip: React.FC<BallPipProps> = ({
  id,
  size = 20,
  pocketed = false,
  active = false,
}) => {
  const uid = React.useId();
  const clipId = `stripe-clip-${id}-${uid}`;
  const palette = BALL_PALETTE[id];
  if (!palette) return null;

  const isActiveTarget = active && !pocketed;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-label={`Ball ${id}${pocketed ? ' pocketed' : ''}`}
      className="shrink-0"
      style={{ opacity: pocketed ? 0.30 : 1 }}
    >
      {isActiveTarget && (
        <circle
          cx="12"
          cy="12"
          r="11.3"
          fill="none"
          stroke="#f2cc6c"
          strokeWidth="1.25"
          opacity="0.88"
        />
      )}
      <circle
        cx="12"
        cy="12"
        r="10.2"
        fill={palette.isStripe ? '#f5f1e6' : palette.hex}
        stroke="#0a0c0d"
        strokeWidth="1.1"
      />
      {palette.isStripe && (
        <clipPath id={clipId}>
          <circle cx="12" cy="12" r="9.7" />
        </clipPath>
      )}
      {palette.isStripe && (
        <rect
          x="1"
          y="6.2"
          width="22"
          height="11.6"
          fill={palette.hex}
          clipPath={`url(#${clipId})`}
        />
      )}
      {id !== 0 && (
        <>
          <circle cx="12" cy="12" r="4.8" fill="#fbf8f0" />
          <text
            x="12"
            y="14.7"
            textAnchor="middle"
            fontSize="7.6"
            fontWeight="700"
            fill="#111214"
            fontFamily="DM Sans, sans-serif"
          >
            {id}
          </text>
        </>
      )}
      {/* Subtle glossy specular highlight */}
      <ellipse
        cx="8.4"
        cy="7.4"
        rx="3.2"
        ry="1.8"
        fill="#ffffff"
        opacity="0.34"
        transform="rotate(-24 8.4 7.4)"
      />
      {pocketed && (
        <line
          x1="4.5"
          y1="19.5"
          x2="19.5"
          y2="4.5"
          stroke="#e5e1d8"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
};
