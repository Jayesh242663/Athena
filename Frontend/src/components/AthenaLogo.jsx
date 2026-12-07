import React from 'react';

/**
 * Athena Logo Mark (SVG Icon with transparent background)
 */
export function AthenaLogoMark({ size = 32, className = '', style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ display: 'block', flexShrink: 0, ...style }}
    >
      {/* ATHENA A */}
      <path
        d="
          M 128 382
          L 256 110
          L 384 382
          L 342 382
          L 256 205
          L 170 382
          Z
        "
        fill="#FFFFFF"
      />

      {/* Knowledge node */}
      <circle
        cx="256"
        cy="318"
        r="22"
        fill="#FFFFFF"
      />

      {/* Connections */}
      <path
        d="M 242 335 L 205 374"
        stroke="#FFFFFF"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 270 335 L 307 374"
        stroke="#FFFFFF"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Athena Logo Squircle (Icon with dark rounded rectangle background matching exact SVG)
 */
export function AthenaLogoSquircle({ size = 64, className = '', style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ display: 'block', flexShrink: 0, ...style }}
    >
      <rect
        width="512"
        height="512"
        rx="112"
        fill="#000000"
      />

      {/* ATHENA A */}
      <path
        d="
          M 128 382
          L 256 110
          L 384 382
          L 342 382
          L 256 205
          L 170 382
          Z
        "
        fill="#FFFFFF"
      />

      {/* Knowledge node */}
      <circle
        cx="256"
        cy="318"
        r="22"
        fill="#FFFFFF"
      />

      {/* Connections */}
      <path
        d="M 242 335 L 205 374"
        stroke="#FFFFFF"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 270 335 L 307 374"
        stroke="#FFFFFF"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Full Athena Logo Component
 */
export default function AthenaLogo({ variant = 'mark', size = 32, className = '', style = {} }) {
  if (variant === 'squircle') {
    return <AthenaLogoSquircle size={size} className={className} style={style} />;
  }

  if (variant === 'full') {
    return (
      <div
        className={className}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          userSelect: 'none',
          ...style,
        }}
      >
        {/* Top Emblem */}
        <AthenaLogoMark size={size} />

        {/* Stylized Brand Wordmark: Λ T H Ξ N Λ */}
        <div
          style={{
            fontFamily: "'Inter', 'JetBrains Mono', sans-serif",
            fontSize: `${Math.round(size * 0.42)}px`,
            fontWeight: 700,
            letterSpacing: '0.45em',
            color: '#FFFFFF',
            marginTop: `${Math.round(size * 0.25)}px`,
            lineHeight: 1,
            paddingLeft: '0.45em',
          }}
        >
          Λ T H Ξ N Λ
        </div>

        {/* Subtitle: AI KNOWLEDGE INTELLIGENCE ENGINE */}
        <div
          style={{
            fontFamily: "'Inter', sans-serif",
            fontSize: `${Math.max(9, Math.round(size * 0.13))}px`,
            fontWeight: 500,
            letterSpacing: '0.35em',
            color: '#999999',
            marginTop: `${Math.round(size * 0.16)}px`,
            textTransform: 'uppercase',
            paddingLeft: '0.35em',
          }}
        >
          AI KNOWLEDGE INTELLIGENCE ENGINE
        </div>
      </div>
    );
  }

  return <AthenaLogoMark size={size} className={className} style={style} />;
}
