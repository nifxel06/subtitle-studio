import type { CSSProperties } from "react";

export type SubtitleFontFamily = "system" | "rounded" | "serif" | "mono" | "cjk";
export type SubtitleEdgeStyle =
  | "none"
  | "shadow"
  | "thin-outline"
  | "thick-outline"
  | "raised";
export type SubtitlePaddingSize = "compact" | "comfortable" | "spacious";
export type SubtitleAlign = "left" | "center" | "right";
export type SubtitleBilingualOrder = "target-top" | "source-top";
export type SubtitleStylePresetId =
  | "cinema"
  | "clean-outline"
  | "high-contrast"
  | "bilingual-study"
  | "custom";
export type SubtitleFontWeight = 400 | 500 | 600 | 700;
export type SubtitleOverlaySurface = "studio" | "watch" | "fullscreen";

export interface SubtitleStyleSettings {
  presetId: SubtitleStylePresetId;
  fontFamily: SubtitleFontFamily;
  fontSizePercent: number;
  fontWeight: SubtitleFontWeight;
  lineHeight: number;
  maxWidthPercent: number;
  textColor: string;
  edgeStyle: SubtitleEdgeStyle;
  edgeColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  borderRadiusPx: number;
  paddingSize: SubtitlePaddingSize;
  bottomOffsetPercent: number;
  textAlign: SubtitleAlign;
  bilingualSecondaryColor: string;
  bilingualSecondaryScalePercent: number;
  bilingualOrder: SubtitleBilingualOrder;
}

export interface SubtitleStylePreset {
  id: Exclude<SubtitleStylePresetId, "custom">;
  name: string;
  description: string;
  style: SubtitleStyleSettings;
}

export const SUBTITLE_FONT_STACKS: Record<SubtitleFontFamily, string> = {
  system:
    'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  rounded:
    'ui-rounded, "SF Pro Rounded", "Nunito", "Quicksand", "Segoe UI", system-ui, sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
  cjk: '"Noto Sans CJK SC", "Noto Sans JP", "PingFang SC", "Microsoft YaHei", "Hiragino Sans", system-ui, sans-serif',
};

export const SUBTITLE_FONT_LABELS: Record<SubtitleFontFamily, string> = {
  system: "System Sans",
  rounded: "Rounded",
  serif: "Serif",
  mono: "Monospace",
  cjk: "CJK / Asian",
};

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleSettings = {
  presetId: "cinema",
  fontFamily: "system",
  fontSizePercent: 100,
  fontWeight: 600,
  lineHeight: 1.38,
  maxWidthPercent: 86,
  textColor: "#FFFFFF",
  edgeStyle: "thin-outline",
  edgeColor: "#000000",
  backgroundColor: "#000000",
  backgroundOpacity: 62,
  borderRadiusPx: 8,
  paddingSize: "comfortable",
  bottomOffsetPercent: 8,
  textAlign: "center",
  bilingualSecondaryColor: "#FDE047",
  bilingualSecondaryScalePercent: 86,
  bilingualOrder: "target-top",
};

export const SUBTITLE_STYLE_PRESETS: ReadonlyArray<SubtitleStylePreset> = [
  {
    id: "cinema",
    name: "Cinema",
    description: "Balanced dark glass box with crisp thin outline",
    style: { ...DEFAULT_SUBTITLE_STYLE, presetId: "cinema" },
  },
  {
    id: "clean-outline",
    name: "Clean Outline",
    description: "Transparent background with bold readable edges",
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      presetId: "clean-outline",
      fontWeight: 700,
      textColor: "#FFFFFF",
      edgeStyle: "thick-outline",
      edgeColor: "#000000",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      borderRadiusPx: 0,
      paddingSize: "compact",
      bilingualSecondaryColor: "#FDE047",
    },
  },
  {
    id: "high-contrast",
    name: "High Contrast",
    description: "Warm yellow text on solid black for bright scenes",
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      presetId: "high-contrast",
      fontSizePercent: 112,
      fontWeight: 700,
      lineHeight: 1.42,
      textColor: "#FDE047",
      edgeStyle: "shadow",
      edgeColor: "#000000",
      backgroundColor: "#000000",
      backgroundOpacity: 88,
      borderRadiusPx: 10,
      paddingSize: "spacious",
      bilingualSecondaryColor: "#FFFFFF",
      bilingualSecondaryScalePercent: 90,
    },
  },
  {
    id: "bilingual-study",
    name: "Bilingual Study",
    description: "Spacious two-line layout with soft tinted secondary text",
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      presetId: "bilingual-study",
      fontFamily: "cjk",
      fontSizePercent: 106,
      fontWeight: 600,
      lineHeight: 1.46,
      maxWidthPercent: 90,
      textColor: "#FFFFFF",
      edgeStyle: "thin-outline",
      edgeColor: "#0F172A",
      backgroundColor: "#0F172A",
      backgroundOpacity: 74,
      borderRadiusPx: 12,
      paddingSize: "comfortable",
      bottomOffsetPercent: 10,
      bilingualSecondaryColor: "#7DD3FC",
      bilingualSecondaryScalePercent: 88,
      bilingualOrder: "target-top",
    },
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const VALID_PRESETS = new Set<SubtitleStylePresetId>([
  "cinema",
  "clean-outline",
  "high-contrast",
  "bilingual-study",
  "custom",
]);
const VALID_FONTS = new Set<SubtitleFontFamily>([
  "system",
  "rounded",
  "serif",
  "mono",
  "cjk",
]);
const VALID_EDGES = new Set<SubtitleEdgeStyle>([
  "none",
  "shadow",
  "thin-outline",
  "thick-outline",
  "raised",
]);
const VALID_PADDINGS = new Set<SubtitlePaddingSize>([
  "compact",
  "comfortable",
  "spacious",
]);
const VALID_ALIGNS = new Set<SubtitleAlign>(["left", "center", "right"]);
const VALID_BILINGUAL_ORDERS = new Set<SubtitleBilingualOrder>([
  "target-top",
  "source-top",
]);
const VALID_WEIGHTS = new Set<SubtitleFontWeight>([400, 500, 600, 700]);

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
  precision = 0
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.max(min, Math.min(max, value));
  if (precision <= 0) {
    return Math.round(clamped);
  }
  const factor = 10 ** precision;
  return Math.round(clamped * factor) / factor;
}

export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return fallback;
  return trimmed.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const safe = sanitizeHexColor(hex, "#000000");
  return {
    r: Number.parseInt(safe.slice(1, 3), 16),
    g: Number.parseInt(safe.slice(3, 5), 16),
    b: Number.parseInt(safe.slice(5, 7), 16),
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const safeAlpha = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1));
  const roundedAlpha = Math.round(safeAlpha * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${roundedAlpha})`;
}

export function getSubtitlePresetLabel(
  presetId: SubtitleStylePresetId
): string {
  if (presetId === "custom") return "Custom";
  const match = SUBTITLE_STYLE_PRESETS.find((p) => p.id === presetId);
  return match ? match.name : "Cinema";
}

export function applySubtitlePreset(
  presetId: Exclude<SubtitleStylePresetId, "custom">
): SubtitleStyleSettings {
  const found = SUBTITLE_STYLE_PRESETS.find((p) => p.id === presetId);
  return found ? { ...found.style } : { ...DEFAULT_SUBTITLE_STYLE };
}

export function sanitizeSubtitleStyle(input: unknown): SubtitleStyleSettings {
  if (!input || typeof input !== "object") {
    return { ...DEFAULT_SUBTITLE_STYLE };
  }
  const raw = input as Partial<Record<keyof SubtitleStyleSettings, unknown>>;

  const presetId = VALID_PRESETS.has(raw.presetId as SubtitleStylePresetId)
    ? (raw.presetId as SubtitleStylePresetId)
    : DEFAULT_SUBTITLE_STYLE.presetId;

  const fontFamily = VALID_FONTS.has(raw.fontFamily as SubtitleFontFamily)
    ? (raw.fontFamily as SubtitleFontFamily)
    : DEFAULT_SUBTITLE_STYLE.fontFamily;

  const fontWeight = VALID_WEIGHTS.has(raw.fontWeight as SubtitleFontWeight)
    ? (raw.fontWeight as SubtitleFontWeight)
    : DEFAULT_SUBTITLE_STYLE.fontWeight;

  const edgeStyle = VALID_EDGES.has(raw.edgeStyle as SubtitleEdgeStyle)
    ? (raw.edgeStyle as SubtitleEdgeStyle)
    : DEFAULT_SUBTITLE_STYLE.edgeStyle;

  const paddingSize = VALID_PADDINGS.has(raw.paddingSize as SubtitlePaddingSize)
    ? (raw.paddingSize as SubtitlePaddingSize)
    : DEFAULT_SUBTITLE_STYLE.paddingSize;

  const textAlign = VALID_ALIGNS.has(raw.textAlign as SubtitleAlign)
    ? (raw.textAlign as SubtitleAlign)
    : DEFAULT_SUBTITLE_STYLE.textAlign;

  const bilingualOrder = VALID_BILINGUAL_ORDERS.has(
    raw.bilingualOrder as SubtitleBilingualOrder
  )
    ? (raw.bilingualOrder as SubtitleBilingualOrder)
    : DEFAULT_SUBTITLE_STYLE.bilingualOrder;

  return {
    presetId,
    fontFamily,
    fontSizePercent: clampNumber(
      raw.fontSizePercent,
      60,
      200,
      DEFAULT_SUBTITLE_STYLE.fontSizePercent
    ),
    fontWeight,
    lineHeight: clampNumber(
      raw.lineHeight,
      1.15,
      1.8,
      DEFAULT_SUBTITLE_STYLE.lineHeight,
      2
    ),
    maxWidthPercent: clampNumber(
      raw.maxWidthPercent,
      55,
      96,
      DEFAULT_SUBTITLE_STYLE.maxWidthPercent
    ),
    textColor: sanitizeHexColor(raw.textColor, DEFAULT_SUBTITLE_STYLE.textColor),
    edgeStyle,
    edgeColor: sanitizeHexColor(raw.edgeColor, DEFAULT_SUBTITLE_STYLE.edgeColor),
    backgroundColor: sanitizeHexColor(
      raw.backgroundColor,
      DEFAULT_SUBTITLE_STYLE.backgroundColor
    ),
    backgroundOpacity: clampNumber(
      raw.backgroundOpacity,
      0,
      100,
      DEFAULT_SUBTITLE_STYLE.backgroundOpacity
    ),
    borderRadiusPx: clampNumber(
      raw.borderRadiusPx,
      0,
      24,
      DEFAULT_SUBTITLE_STYLE.borderRadiusPx
    ),
    paddingSize,
    bottomOffsetPercent: clampNumber(
      raw.bottomOffsetPercent,
      2,
      35,
      DEFAULT_SUBTITLE_STYLE.bottomOffsetPercent
    ),
    textAlign,
    bilingualSecondaryColor: sanitizeHexColor(
      raw.bilingualSecondaryColor,
      DEFAULT_SUBTITLE_STYLE.bilingualSecondaryColor
    ),
    bilingualSecondaryScalePercent: clampNumber(
      raw.bilingualSecondaryScalePercent,
      70,
      100,
      DEFAULT_SUBTITLE_STYLE.bilingualSecondaryScalePercent
    ),
    bilingualOrder,
  };
}

/**
 * Builds crisp, cross-WebView text-shadow rules (Android WebView, WebView2, WebKitGTK)
 * using 8-point perimeter offsets + soft drop shadows without jagged -webkit-text-stroke.
 */
export function buildSubtitleEdgeTextShadow(
  edgeStyle: SubtitleEdgeStyle,
  edgeColor: string
): string {
  const safeHex = sanitizeHexColor(edgeColor, "#000000");

  switch (edgeStyle) {
    case "none":
      return "none";
    case "shadow":
      return `0 2px 6px ${hexToRgba(safeHex, 0.9)}, 0 1px 2px ${hexToRgba(safeHex, 0.95)}`;
    case "thin-outline": {
      const solid = hexToRgba(safeHex, 0.96);
      const soft = hexToRgba(safeHex, 0.65);
      return [
        `-1px -1px 0 ${solid}`,
        `0 -1px 0 ${solid}`,
        `1px -1px 0 ${solid}`,
        `-1px 0 0 ${solid}`,
        `1px 0 0 ${solid}`,
        `-1px 1px 0 ${solid}`,
        `0 1px 0 ${solid}`,
        `1px 1px 0 ${solid}`,
        `0 2px 5px ${soft}`,
      ].join(", ");
    }
    case "thick-outline": {
      const solid = hexToRgba(safeHex, 0.98);
      const soft = hexToRgba(safeHex, 0.78);
      return [
        `-2px -2px 0 ${solid}`,
        `0 -2px 0 ${solid}`,
        `2px -2px 0 ${solid}`,
        `-2px 0 0 ${solid}`,
        `2px 0 0 ${solid}`,
        `-2px 2px 0 ${solid}`,
        `0 2px 0 ${solid}`,
        `2px 2px 0 ${solid}`,
        `-1px -1px 0 ${solid}`,
        `1px -1px 0 ${solid}`,
        `-1px 1px 0 ${solid}`,
        `1px 1px 0 ${solid}`,
        `0 3px 8px ${soft}`,
      ].join(", ");
    }
    case "raised": {
      const solid = hexToRgba(safeHex, 0.95);
      const soft = hexToRgba(safeHex, 0.75);
      return `0 1px 0 ${solid}, 0 2px 0 ${solid}, 0 3px 6px ${soft}`;
    }
  }
}

export interface BuildSubtitleOverlayStylesOptions {
  surface: SubtitleOverlaySurface;
  hudVisible: boolean;
}

export interface ComputedSubtitleOverlayStyles {
  containerStyle: CSSProperties;
  boxStyle: CSSProperties;
  primaryTextStyle: CSSProperties;
  secondaryTextStyle: CSSProperties;
}

function roundCss(value: number): number {
  return Math.round(value * 100) / 100;
}

function buildResponsiveFontSize(
  surface: SubtitleOverlaySurface,
  scaleMultiplier: number
): string {
  const safeScale = Math.max(0.42, Math.min(2.2, scaleMultiplier));

  if (surface === "studio") {
    const minPx = Math.max(10, roundCss(12.5 * safeScale));
    const vw = roundCss(1.35 * safeScale);
    const maxPx = Math.max(minPx, roundCss(16 * safeScale));
    return `clamp(${minPx}px, ${vw}vw, ${maxPx}px)`;
  }

  if (surface === "watch") {
    const minPx = Math.max(11, roundCss(15 * safeScale));
    const vw = roundCss(2.1 * safeScale);
    const maxPx = Math.max(minPx, roundCss(22 * safeScale));
    return `clamp(${minPx}px, ${vw}vw, ${maxPx}px)`;
  }

  // Fullscreen cinema-sized typography
  const minPx = Math.max(12, roundCss(18 * safeScale));
  const vw = roundCss(2.7 * safeScale);
  const maxPx = Math.max(minPx, roundCss(28 * safeScale));
  return `clamp(${minPx}px, ${vw}vw, ${maxPx}px)`;
}

function buildBoxPadding(
  paddingSize: SubtitlePaddingSize,
  surface: SubtitleOverlaySurface,
  hasBackground: boolean
): string {
  if (!hasBackground) return "0px";

  if (surface === "studio") {
    switch (paddingSize) {
      case "compact":
        return "2px 8px";
      case "comfortable":
        return "5px 12px";
      case "spacious":
        return "8px 16px";
    }
  }

  switch (paddingSize) {
    case "compact":
      return "4px 10px";
    case "comfortable":
      return "7px 15px";
    case "spacious":
      return "11px 22px";
  }
}

export function buildSubtitleOverlayStyles(
  rawSettings: SubtitleStyleSettings,
  options: BuildSubtitleOverlayStylesOptions
): ComputedSubtitleOverlayStyles {
  const settings = sanitizeSubtitleStyle(rawSettings);
  const { surface, hudVisible } = options;

  const hasBackground = settings.backgroundOpacity > 0;
  const primaryScale = settings.fontSizePercent / 100;
  const secondaryScale =
    primaryScale * (settings.bilingualSecondaryScalePercent / 100);
  const textShadow = buildSubtitleEdgeTextShadow(
    settings.edgeStyle,
    settings.edgeColor
  );

  const alignItems: CSSProperties["alignItems"] =
    settings.textAlign === "left"
      ? "flex-start"
      : settings.textAlign === "right"
        ? "flex-end"
        : "center";

  const bottom: string =
    surface === "studio"
      ? `${settings.bottomOffsetPercent}%`
      : hudVisible
        ? `max(${settings.bottomOffsetPercent}%, calc(6.75rem + var(--safe-inset-bottom, 0px)))`
        : `calc(${settings.bottomOffsetPercent}% + var(--safe-inset-bottom, 0px))`;

  const horizontalSafe =
    surface === "fullscreen"
      ? "max(1rem, var(--safe-inset-left, 0px))"
      : "0.75rem";
  const horizontalSafeRight =
    surface === "fullscreen"
      ? "max(1rem, var(--safe-inset-right, 0px))"
      : "0.75rem";

  const containerStyle: CSSProperties = {
    bottom,
    paddingLeft: horizontalSafe,
    paddingRight: horizontalSafeRight,
    alignItems,
  };

  const boxStyle: CSSProperties = {
    maxWidth: `${settings.maxWidthPercent}%`,
    textAlign: settings.textAlign,
    fontFamily: SUBTITLE_FONT_STACKS[settings.fontFamily],
    backgroundColor: hasBackground
      ? hexToRgba(settings.backgroundColor, settings.backgroundOpacity / 100)
      : "transparent",
    borderRadius: hasBackground ? `${settings.borderRadiusPx}px` : "0px",
    padding: buildBoxPadding(settings.paddingSize, surface, hasBackground),
    boxShadow: hasBackground ? "0 6px 20px rgba(0, 0, 0, 0.28)" : "none",
  };

  const primaryTextStyle: CSSProperties = {
    color: settings.textColor,
    fontSize: buildResponsiveFontSize(surface, primaryScale),
    fontWeight: settings.fontWeight,
    lineHeight: settings.lineHeight,
    textShadow,
  };

  const secondaryWeight: SubtitleFontWeight =
    settings.fontWeight >= 600 ? 500 : 400;

  const secondaryTextStyle: CSSProperties = {
    color: settings.bilingualSecondaryColor,
    fontSize: buildResponsiveFontSize(surface, secondaryScale),
    fontWeight: secondaryWeight,
    lineHeight: settings.lineHeight,
    textShadow,
  };

  return {
    containerStyle,
    boxStyle,
    primaryTextStyle,
    secondaryTextStyle,
  };
}
