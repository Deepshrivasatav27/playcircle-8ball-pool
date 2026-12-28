import React from 'react';
import lobbyLandscapeBg from '../assets/images/lobby_club_backdrop_1798481485487.jpg';
import lobbyPortraitBg from '../assets/images/lobby_club_portrait_1798481485518.jpg';

interface LobbyBackdropProps {
  isPortrait?: boolean;
  dim?: 'normal' | 'deep';
  children: React.ReactNode;
}

/**
 * Full-screen deep-blue PlayCircle pool club environment.
 * Completely occludes the WebGL table canvas behind lobby, matchmaking,
 * VS introduction, and match-complete views.
 */
export const LobbyBackdrop: React.FC<LobbyBackdropProps> = ({
  isPortrait = false,
  dim = 'normal',
  children,
}) => {
  const bgSrc = isPortrait ? lobbyPortraitBg : lobbyLandscapeBg;

  return (
    <div
      className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-[#061830]"
      data-testid="lobby-backdrop"
    >
      {/* Background club artwork with responsive orientation swap */}
      <img
        src={bgSrc}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
      />

      {/* Measured radial spotlight + contrast scrim (zero backdrop-filter) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            dim === 'deep'
              ? 'radial-gradient(ellipse 75% 60% at 50% 42%, rgba(8,46,98,0.42) 0%, rgba(4,17,36,0.78) 68%, rgba(2,10,22,0.92) 100%)'
              : 'radial-gradient(ellipse 80% 58% at 50% 38%, rgba(16,84,162,0.22) 0%, rgba(4,20,44,0.62) 72%, rgba(2,10,24,0.84) 100%)',
        }}
      />

      {/* Foreground interactive content */}
      <div className="relative z-10 flex h-full w-full flex-col overflow-hidden">
        {children}
      </div>
    </div>
  );
};
