import { useId } from "react";
import { cn } from "@/lib/cn";

export interface BrandLogoProps {
  size?: number;
  className?: string;
  title?: string;
}

export function BrandLogo({ size = 28, className, title }: BrandLogoProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const lightBgId = `${safeId}-light-bg`;
  const lightAccentId = `${safeId}-light-accent`;
  const darkBgId = `${safeId}-dark-bg`;
  const darkAccentId = `${safeId}-dark-accent`;
  const lightTitleId = title ? `${safeId}-light-title` : undefined;
  const darkTitleId = title ? `${safeId}-dark-title` : undefined;

  return (
    <>
      {/* Light Mode Logo */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={cn("block dark:hidden", className)}
        data-brand-logo="true"
        data-brand-logo-variant="light"
        role={title ? "img" : undefined}
        aria-hidden={title ? undefined : true}
        aria-labelledby={lightTitleId}
      >
        {title && <title id={lightTitleId}>{title}</title>}
        <defs>
          <linearGradient
            id={lightBgId}
            x1="8"
            y1="4"
            x2="56"
            y2="60"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#E8EEF5" />
          </linearGradient>
          <linearGradient
            id={lightAccentId}
            x1="12"
            y1="16"
            x2="54"
            y2="48"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#0284C7" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
        </defs>

        {/* Background squircle */}
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="15"
          fill={`url(#${lightBgId})`}
          stroke="#CBD5E1"
          strokeOpacity="0.9"
          strokeWidth="1.5"
        />

        {/* Caption frame */}
        <rect
          x="12"
          y="16"
          width="40"
          height="32"
          rx="7"
          fill="#FFFFFF"
          fillOpacity="0.9"
          stroke={`url(#${lightAccentId})`}
          strokeWidth="3.2"
        />

        {/* Source cue row */}
        <rect x="18.5" y="28.5" width="18" height="4.2" rx="2.1" fill="#0F172A" />
        <rect
          x="39"
          y="28.5"
          width="6.5"
          height="4.2"
          rx="2.1"
          fill="#334155"
          fillOpacity="0.85"
        />

        {/* Translated cue row */}
        <rect
          x="18.5"
          y="36.3"
          width="10.5"
          height="4.2"
          rx="2.1"
          fill={`url(#${lightAccentId})`}
        />
        <rect
          x="31.5"
          y="36.3"
          width="14"
          height="4.2"
          rx="2.1"
          fill={`url(#${lightAccentId})`}
        />

        {/* Knockout + AI sparkle */}
        <circle cx="49" cy="16" r="7" fill="#F4F7FA" />
        <path
          d="M49 9.5C49.5 13.4 51.6 15.5 55.5 16C51.6 16.5 49.5 18.6 49 22.5C48.5 18.6 46.4 16.5 42.5 16C46.4 15.5 48.5 13.4 49 9.5Z"
          fill="#0284C7"
        />
      </svg>

      {/* Dark Mode Logo */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={cn("hidden dark:block", className)}
        data-brand-logo="true"
        data-brand-logo-variant="dark"
        role={title ? "img" : undefined}
        aria-hidden={title ? undefined : true}
        aria-labelledby={darkTitleId}
      >
        {title && <title id={darkTitleId}>{title}</title>}
        <defs>
          <linearGradient
            id={darkBgId}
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
            id={darkAccentId}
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
          fill={`url(#${darkBgId})`}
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
          stroke={`url(#${darkAccentId})`}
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
          fill={`url(#${darkAccentId})`}
        />
        <rect
          x="31.5"
          y="36.3"
          width="14"
          height="4.2"
          rx="2.1"
          fill={`url(#${darkAccentId})`}
        />

        {/* Knockout + AI sparkle */}
        <circle cx="49" cy="16" r="7" fill="#0E1525" />
        <path
          d="M49 9.5C49.5 13.4 51.6 15.5 55.5 16C51.6 16.5 49.5 18.6 49 22.5C48.5 18.6 46.4 16.5 42.5 16C46.4 15.5 48.5 13.4 49 9.5Z"
          fill="#38BDF8"
        />
      </svg>
    </>
  );
}
