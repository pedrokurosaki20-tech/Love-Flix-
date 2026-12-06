import React, { useId } from 'react';

interface LoveflixWordmarkProps {
  className?: string;
}

/**
 * Stylized 3D metallic silver + glossy crimson "Loveflix" wordmark with heart-play icon & red swoosh.
 */
export const LoveflixWordmark: React.FC<LoveflixWordmarkProps> = ({
  className = 'w-[260px] h-auto',
}) => {
  const uid = useId().replace(/:/g, '');
  const silverId = `lf-silver-${uid}`;
  const crimsonId = `lf-crimson-${uid}`;
  const heartId = `lf-heart-${uid}`;
  const swooshId = `lf-swoosh-${uid}`;
  const glowId = `lf-glow-${uid}`;

  return (
    <svg
      viewBox="0 0 380 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Loveflix"
    >
      <defs>
        <linearGradient id={silverId} x1="0" y1="12" x2="0" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="32%" stopColor="#E4E7EC" />
          <stop offset="56%" stopColor="#9DA3AE" />
          <stop offset="82%" stopColor="#D7DBE2" />
          <stop offset="100%" stopColor="#7C818B" />
        </linearGradient>

        <linearGradient id={crimsonId} x1="0" y1="12" x2="0" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF4855" />
          <stop offset="28%" stopColor="#F21222" />
          <stop offset="68%" stopColor="#C80612" />
          <stop offset="100%" stopColor="#7F030B" />
        </linearGradient>

        <linearGradient id={heartId} x1="64" y1="22" x2="108" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF4C59" />
          <stop offset="35%" stopColor="#EE1121" />
          <stop offset="75%" stopColor="#C10510" />
          <stop offset="100%" stopColor="#780208" />
        </linearGradient>

        <linearGradient id={swooshId} x1="34" y1="80" x2="296" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E50914" stopOpacity="0" />
          <stop offset="24%" stopColor="#FF253A" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#FF5964" stopOpacity="1" />
          <stop offset="82%" stopColor="#E50914" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#E50914" stopOpacity="0" />
        </linearGradient>

        <filter id={glowId} x="-10%" y="-20%" width="120%" height="150%">
          <feDropShadow dx="0" dy="3" stdDeviation="3.5" floodColor="#000000" floodOpacity="0.75" />
        </filter>
      </defs>

      <g filter={`url(#${glowId})`}>
        {/* "L" metallic silver */}
        <text
          x="12"
          y="67"
          fill={`url(#${silverId})`}
          stroke="#19191C"
          strokeWidth="1.2"
          fontFamily="Plus Jakarta Sans, Nunito Sans, system-ui, sans-serif"
          fontSize="66"
          fontWeight="900"
          fontStyle="italic"
          letterSpacing="-3"
        >
          L
        </text>

        {/* Crimson 3D Heart replacing "o" */}
        <g transform="translate(49, 24) rotate(-5 30 25)">
          <path
            d="M30 47.5C28.8 47.5 27.6 47 26.7 46.2C14.1 35.6 5.5 27.9 5.5 17.5C5.5 9.8 11.5 4 19.1 4C23.5 4 27.7 6.1 30 9.4C32.3 6.1 36.5 4 40.9 4C48.5 4 54.5 9.8 54.5 17.5C54.5 27.9 45.9 35.6 33.3 46.2C32.4 47 31.2 47.5 30 47.5Z"
            fill={`url(#${heartId})`}
            stroke="#590207"
            strokeWidth="1.3"
          />
          {/* Glossy highlight on left upper lobe */}
          <path
            d="M12.5 16.5C12.5 11.8 15.8 8.4 20.1 8.4C21.5 8.4 22.8 8.8 23.9 9.5C21.1 10.6 17.7 13.7 16.3 18.2C14.2 18.2 12.5 17.5 12.5 16.5Z"
            fill="#FFFFFF"
            fillOpacity="0.34"
          />
          {/* White rounded play triangle inside heart */}
          <path
            d="M25.2 16.2C25.2 15.1 26.4 14.4 27.3 15L38.1 21.8C39 22.3 39 23.7 38.1 24.2L27.3 31C26.4 31.6 25.2 30.9 25.2 29.8V16.2Z"
            fill="#FFFFFF"
          />
        </g>

        {/* "ve" metallic silver */}
        <text
          x="105"
          y="67"
          fill={`url(#${silverId})`}
          stroke="#19191C"
          strokeWidth="1.2"
          fontFamily="Plus Jakarta Sans, Nunito Sans, system-ui, sans-serif"
          fontSize="64"
          fontWeight="900"
          fontStyle="italic"
          letterSpacing="-3.2"
        >
          ve
        </text>

        {/* "flix" glossy crimson */}
        <text
          x="176"
          y="67"
          fill={`url(#${crimsonId})`}
          stroke="#2A0205"
          strokeWidth="1.2"
          fontFamily="Plus Jakarta Sans, Nunito Sans, system-ui, sans-serif"
          fontSize="66"
          fontWeight="900"
          fontStyle="italic"
          letterSpacing="-3"
        >
          flix
        </text>
      </g>

      {/* Sleek crimson highlight swoosh beneath the wordmark */}
      <path
        d="M36 79C102 71 198 88 294 74C224 89 114 82 36 79Z"
        fill={`url(#${swooshId})`}
      />
    </svg>
  );
};
