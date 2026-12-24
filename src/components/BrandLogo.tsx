import { useId } from "react";

export interface BrandLogoProps {
  size?: number;
  className?: string;
  title?: string;
}

export function BrandLogo({ size = 28, className, title }: BrandLogoProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const bgId = `${safeId}-bg`;
  const accentId = `${safeId}-accent`;
  const titleId = title ? `${safeId}-title` : undefined;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      data-brand-logo="true"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-labelledby={titleId}
    >
      {title && <title id={titleId}>{title}</title>}
      <defs>
        <linearGradient
          id={bgId}
          x1="8"
          y1="4"
          x2="56"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#131C31" />
          <stop offset="100%" stopColor="#090D16" />
        </linearGradient>
        <linearGradient
          id={accentId}
          x1="12"
          y1="16"
          x2="54"
          y2="48"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#818CF8" />
        </linearGradient>
      </defs>

      {/* Background squircle */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill={`url(#${bgId})`}
        stroke="#334155"
        strokeOpacity="0.65"
        strokeWidth="1.5"
      />

      {/* Caption frame */}
      <rect
        x="12"
        y="16"
        width="40"
        height="32"
        rx="7"
        fill="#0F172A"
        fillOpacity="0.7"
        stroke={`url(#${accentId})`}
        strokeWidth="3.2"
      />

      {/* Source cue row */}
      <rect x="18.5" y="28.5" width="18" height="4.2" rx="2.1" fill="#F8FAFC" />
      <rect
        x="39"
        y="28.5"
        width="6.5"
        height="4.2"
        rx="2.1"
        fill="#F8FAFC"
        fillOpacity="0.85"
      />

      {/* Translated cue row */}
      <rect
        x="18.5"
        y="36.3"
        width="10.5"
        height="4.2"
        rx="2.1"
        fill={`url(#${accentId})`}
      />
      <rect
        x="31.5"
        y="36.3"
        width="14"
        height="4.2"
        rx="2.1"
        fill={`url(#${accentId})`}
      />

      {/* Knockout + AI sparkle */}
      <circle cx="49" cy="16" r="7" fill="#0E1525" />
      <path
        d="M49 9.5C49.5 13.4 51.6 15.5 55.5 16C51.6 16.5 49.5 18.6 49 22.5C48.5 18.6 46.4 16.5 42.5 16C46.4 15.5 48.5 13.4 49 9.5Z"
        fill="#38BDF8"
      />
    </svg>
  );
}
