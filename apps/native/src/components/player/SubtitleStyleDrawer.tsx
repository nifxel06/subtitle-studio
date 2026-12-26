import { useState } from "react";
import { createPortal } from "react-dom";
import {
  stripSubtitleFormatting,
  type SubtitleCue,
} from "@subtitle-studio/core/subtitles";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronUp,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Type,
  X,
} from "lucide-react";
import {
  SUBTITLE_FONT_LABELS,
  SUBTITLE_STYLE_PRESETS,
  applySubtitlePreset,
  buildSubtitleOverlayStyles,
  getSubtitlePresetLabel,
  sanitizeSubtitleStyle,
  type SubtitleAlign,
  type SubtitleBilingualOrder,
  type SubtitleEdgeStyle,
  type SubtitleFontFamily,
  type SubtitleFontWeight,
  type SubtitlePaddingSize,
  type SubtitleStyleSettings,
} from "../../lib/native/subtitleStyle";
import type { SubtitleOverlayMode } from "./LiveCueOverlay";

export interface SubtitleStyleDrawerProps {
  open: boolean;
  styleSettings: SubtitleStyleSettings;
  overlayMode: SubtitleOverlayMode;
  activeCue?: SubtitleCue | null;
  onChangeStyle: (next: SubtitleStyleSettings) => void;
  onResetStyle: () => void;
  onChangeOverlayMode: (mode: SubtitleOverlayMode) => void;
  onClose: () => void;
}

const OVERLAY_QUICK_MODES: ReadonlyArray<{
  id: SubtitleOverlayMode;
  label: string;
  title: string;
}> = [
  { id: "off", label: "Off", title: "Hide subtitle overlay" },
  { id: "source", label: "Original", title: "Show original subtitle line" },
  { id: "target", label: "Translated", title: "Show translated subtitle line" },
  { id: "bilingual", label: "Bilingual", title: "Show both lines stacked" },
];

const FONT_FAMILIES: ReadonlyArray<SubtitleFontFamily> = [
  "system",
  "rounded",
  "serif",
  "mono",
  "cjk",
];

const FONT_WEIGHTS: ReadonlyArray<{ value: SubtitleFontWeight; label: string }> = [
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semi" },
  { value: 700, label: "Bold" },
];

const TEXT_SWATCHES: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#FFFFFF", label: "White" },
  { hex: "#FDE047", label: "Yellow" },
  { hex: "#67E8F9", label: "Cyan" },
  { hex: "#6EE7B7", label: "Mint" },
  { hex: "#FEF3C7", label: "Cream" },
];

const EDGE_STYLES: ReadonlyArray<{ id: SubtitleEdgeStyle; label: string }> = [
  { id: "none", label: "None" },
  { id: "shadow", label: "Shadow" },
  { id: "thin-outline", label: "Thin" },
  { id: "thick-outline", label: "Thick" },
  { id: "raised", label: "Raised" },
];

const EDGE_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#000000", label: "Black" },
  { hex: "#1E293B", label: "Dark Slate" },
];

const BG_SWATCHES: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#000000", label: "Black" },
  { hex: "#1E293B", label: "Slate" },
  { hex: "#0F172A", label: "Navy" },
];

const PADDING_SIZES: ReadonlyArray<{ id: SubtitlePaddingSize; label: string }> = [
  { id: "compact", label: "Compact" },
  { id: "comfortable", label: "Comfort" },
  { id: "spacious", label: "Spacious" },
];

const ALIGN_OPTIONS: ReadonlyArray<{
  id: SubtitleAlign;
  label: string;
  Icon: typeof AlignLeft;
}> = [
  { id: "left", label: "Left", Icon: AlignLeft },
  { id: "center", label: "Center", Icon: AlignCenter },
  { id: "right", label: "Right", Icon: AlignRight },
];

const SECONDARY_SWATCHES: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#FDE047", label: "Yellow" },
  { hex: "#7DD3FC", label: "Sky" },
  { hex: "#FFFFFF", label: "White" },
  { hex: "#6EE7B7", label: "Mint" },
  { hex: "#FDA4AF", label: "Rose" },
];

const SAMPLE_SOURCE = "We need to leave before sunrise.";
const SAMPLE_TARGET = "Let's move out before the sun rises.";

export function SubtitleStyleDrawer({
  open,
  styleSettings,
  overlayMode,
  activeCue,
  onChangeStyle,
  onResetStyle,
  onChangeOverlayMode,
  onClose,
}: SubtitleStyleDrawerProps) {
  const [bilingualExpanded, setBilingualExpanded] = useState(true);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const updateField = <K extends keyof SubtitleStyleSettings>(
    key: K,
    value: SubtitleStyleSettings[K]
  ) => {
    onChangeStyle(
      sanitizeSubtitleStyle({
        ...styleSettings,
        [key]: value,
        presetId: "custom",
      })
    );
  };

  const activeSrc = activeCue
    ? stripSubtitleFormatting(activeCue.rawText).trim()
    : "";
  const activeTrg = activeCue
    ? stripSubtitleFormatting(activeCue.translatedText ?? "").trim()
    : "";

  const sampleSrc = activeSrc || SAMPLE_SOURCE;
  const sampleTrg = activeTrg || SAMPLE_TARGET;

  let previewPrimary = sampleTrg;
  let previewSecondary = "";
  if (overlayMode === "source") {
    previewPrimary = sampleSrc;
  } else if (overlayMode === "target") {
    previewPrimary = sampleTrg;
  } else if (overlayMode === "bilingual") {
    if (styleSettings.bilingualOrder === "source-top") {
      previewPrimary = sampleSrc;
      previewSecondary = sampleTrg;
    } else {
      previewPrimary = sampleTrg;
      previewSecondary = sampleSrc;
    }
  }

  const previewComputed = buildSubtitleOverlayStyles(styleSettings, {
    surface: "studio",
    hudVisible: false,
  });

  const activePresetLabel = getSubtitlePresetLabel(styleSettings.presetId);

  return createPortal(
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      role="dialog"
      aria-modal="true"
      aria-label="Subtitle Appearance"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/20 md:items-stretch md:justify-end"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[62dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white text-slate-900 shadow-2xl md:h-full md:max-h-none md:max-w-[380px] md:rounded-none md:rounded-l-2xl md:border-t-0 md:border-l dark:border-white/10 dark:bg-[#111827] dark:text-slate-100"
      >
        {/* Sticky Drawer Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-white/8">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
              <Type className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  Subtitle Appearance
                </h2>
                <span className="shrink-0 rounded-full bg-sky-500/12 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                  {activePresetLabel}
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Updates live over your video
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close subtitle appearance"
            className="native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/8 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Pinned Split Light/Dark Live Preview Strip */}
        <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-4 py-2.5 dark:border-white/8 dark:bg-[#0B101B]/95">
          <div className="relative flex min-h-[86px] w-full flex-col justify-center overflow-hidden rounded-xl border border-slate-200/80 shadow-inner dark:border-white/10">
            {/* Split bright daylight scene (left) vs dark night scene (right) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid grid-cols-2"
            >
              <div className="bg-gradient-to-br from-sky-100 via-amber-50 to-slate-200" />
              <div className="bg-gradient-to-br from-slate-800 via-slate-950 to-black" />
            </div>

            <div className="pointer-events-none absolute left-2 top-1.5 rounded bg-white/75 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-700">
              Bright scene
            </div>
            <div className="pointer-events-none absolute right-2 top-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-200">
              Dark scene
            </div>

            {overlayMode === "off" && (
              <div className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-amber-500/90 px-1.5 py-0.5 text-[9px] font-semibold text-slate-950">
                Overlay Off
              </div>
            )}

            <div
              className="relative z-10 flex w-full flex-col px-3 pb-4 pt-7"
              style={{ alignItems: previewComputed.containerStyle.alignItems }}
            >
              <div
                className="inline-flex flex-col gap-0.5"
                style={previewComputed.boxStyle}
              >
                <p
                  dir="auto"
                  className="whitespace-pre-line break-words"
                  style={previewComputed.primaryTextStyle}
                >
                  {previewPrimary}
                </p>
                {previewSecondary && (
                  <p
                    dir="auto"
                    className="whitespace-pre-line break-words"
                    style={previewComputed.secondaryTextStyle}
                  >
                    {previewSecondary}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Controls Body */}
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-xs">
          {/* 1. Overlay Mode Quick Bar */}
          <section className="space-y-1.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Overlay Mode
            </span>
            <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/8 dark:bg-[#0B101B]">
              {OVERLAY_QUICK_MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  aria-pressed={overlayMode === item.id}
                  onClick={() => onChangeOverlayMode(item.id)}
                  className={`native-touch-target rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                    overlayMode === item.id
                      ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          {/* 2. 1-Tap Presets */}
          <section className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Presets
            </span>
            <div className="grid grid-cols-2 gap-2">
              {SUBTITLE_STYLE_PRESETS.map((preset) => {
                const active = styleSettings.presetId === preset.id;
                const miniStyles = buildSubtitleOverlayStyles(preset.style, {
                  surface: "studio",
                  hudVisible: false,
                });
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeStyle(applySubtitlePreset(preset.id))
                    }
                    className={`flex flex-col items-start gap-1.5 rounded-xl border p-2.5 text-left transition ${
                      active
                        ? "border-sky-500 bg-sky-50/70 ring-1 ring-sky-500/40 dark:border-sky-400 dark:bg-sky-500/12"
                        : "border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-white/8 dark:bg-[#0B101B]/70 dark:hover:border-white/20"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className="inline-flex items-center justify-center rounded px-2 py-0.5 text-xs"
                        style={{
                          fontFamily: miniStyles.boxStyle.fontFamily,
                          backgroundColor:
                            preset.style.backgroundOpacity > 0
                              ? miniStyles.boxStyle.backgroundColor
                              : "#334155",
                          color: preset.style.textColor,
                          fontWeight: preset.style.fontWeight,
                          textShadow: miniStyles.primaryTextStyle.textShadow,
                        }}
                      >
                        Aa
                      </span>
                      <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                        {preset.name}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Font & Size */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/8 dark:bg-[#0B101B]/70">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Font &amp; Size
            </span>

            {/* Font Family */}
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Font Family
              </span>
              <select
                aria-label="Subtitle font family"
                value={styleSettings.fontFamily}
                onChange={(e) =>
                  updateField(
                    "fontFamily",
                    e.target.value as SubtitleFontFamily
                  )
                }
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-slate-100"
              >
                {FONT_FAMILIES.map((fam) => (
                  <option key={fam} value={fam}>
                    {SUBTITLE_FONT_LABELS[fam]}
                  </option>
                ))}
              </select>
            </label>

            {/* Font Size Slider + Step Buttons */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Font Size
                </span>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                  {styleSettings.fontSizePercent}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Decrease subtitle font size"
                  onClick={() =>
                    updateField(
                      "fontSizePercent",
                      Math.max(60, styleSettings.fontSizePercent - 5)
                    )
                  }
                  className="native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-white/10"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  aria-label="Subtitle font size percent"
                  min={60}
                  max={200}
                  step={2}
                  value={styleSettings.fontSizePercent}
                  onChange={(e) =>
                    updateField("fontSizePercent", Number(e.target.value))
                  }
                  className="h-1.5 flex-1 cursor-pointer accent-sky-500"
                />
                <button
                  type="button"
                  aria-label="Increase subtitle font size"
                  onClick={() =>
                    updateField(
                      "fontSizePercent",
                      Math.min(200, styleSettings.fontSizePercent + 5)
                    )
                  }
                  className="native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-white/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Weight Segmented Control */}
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Weight
              </span>
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-200/60 p-1 dark:border-white/8 dark:bg-[#111827]">
                {FONT_WEIGHTS.map((w) => (
                  <button
                    key={w.value}
                    type="button"
                    aria-pressed={styleSettings.fontWeight === w.value}
                    onClick={() => updateField("fontWeight", w.value)}
                    className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition ${
                      styleSettings.fontWeight === w.value
                        ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Line Height & Max Width */}
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Line Height
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {styleSettings.lineHeight.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Subtitle line height"
                  min={1.15}
                  max={1.8}
                  step={0.02}
                  value={styleSettings.lineHeight}
                  onChange={(e) =>
                    updateField("lineHeight", Number(e.target.value))
                  }
                  className="h-1.5 w-full cursor-pointer accent-sky-500"
                />
              </label>

              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Max Width
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {styleSettings.maxWidthPercent}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Subtitle max width percent"
                  min={55}
                  max={96}
                  step={1}
                  value={styleSettings.maxWidthPercent}
                  onChange={(e) =>
                    updateField("maxWidthPercent", Number(e.target.value))
                  }
                  className="h-1.5 w-full cursor-pointer accent-sky-500"
                />
              </label>
            </div>
          </section>

          {/* 4. Text & Outline */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/8 dark:bg-[#0B101B]/70">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Text &amp; Outline
            </span>

            {/* Text Color Swatches */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Text Color
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {styleSettings.textColor}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {TEXT_SWATCHES.map((sw) => {
                  const selected =
                    styleSettings.textColor.toUpperCase() === sw.hex;
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.label}
                      aria-label={`Text color ${sw.label}`}
                      aria-pressed={selected}
                      onClick={() => updateField("textColor", sw.hex)}
                      className={`h-7 w-7 rounded-full border transition ${
                        selected
                          ? "scale-110 border-sky-500 ring-2 ring-sky-500/40"
                          : "border-slate-300 dark:border-white/20"
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  );
                })}
                <label
                  title="Custom text color"
                  className="relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-slate-300 bg-white px-2 text-[10px] font-medium text-slate-700 hover:border-sky-400 dark:border-white/15 dark:bg-[#111827] dark:text-slate-200"
                >
                  <Palette className="h-3 w-3 text-sky-500" />
                  <span>Custom</span>
                  <input
                    type="color"
                    aria-label="Custom subtitle text color"
                    value={styleSettings.textColor}
                    onChange={(e) => updateField("textColor", e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>

            {/* Edge Style Pills */}
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Edge Style
              </span>
              <div className="grid grid-cols-5 gap-1 rounded-xl border border-slate-200 bg-slate-200/60 p-1 dark:border-white/8 dark:bg-[#111827]">
                {EDGE_STYLES.map((edge) => (
                  <button
                    key={edge.id}
                    type="button"
                    aria-pressed={styleSettings.edgeStyle === edge.id}
                    onClick={() => updateField("edgeStyle", edge.id)}
                    className={`rounded-lg px-1 py-1.5 text-[10px] font-medium transition ${
                      styleSettings.edgeStyle === edge.id
                        ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                    }`}
                  >
                    {edge.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Edge Color Toggle */}
            {styleSettings.edgeStyle !== "none" && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Edge Color
                </span>
                <div className="flex items-center gap-1.5">
                  {EDGE_COLORS.map((ec) => {
                    const selected =
                      styleSettings.edgeColor.toUpperCase() === ec.hex;
                    return (
                      <button
                        key={ec.hex}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => updateField("edgeColor", ec.hex)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                          selected
                            ? "border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200"
                            : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300"
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-white/25"
                          style={{ backgroundColor: ec.hex }}
                        />
                        {ec.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 5. Background Box */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/8 dark:bg-[#0B101B]/70">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Background Box
            </span>

            {/* Background Color */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Box Color
              </span>
              <div className="flex items-center gap-1.5">
                {BG_SWATCHES.map((bg) => {
                  const selected =
                    styleSettings.backgroundColor.toUpperCase() === bg.hex;
                  return (
                    <button
                      key={bg.hex}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateField("backgroundColor", bg.hex)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                        selected
                          ? "border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200"
                          : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300"
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full border border-white/25"
                        style={{ backgroundColor: bg.hex }}
                      />
                      {bg.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Opacity */}
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Opacity
                </span>
                <span className="font-mono tabular-nums text-sky-700 dark:text-sky-300">
                  {styleSettings.backgroundOpacity === 0
                    ? "Transparent"
                    : `${styleSettings.backgroundOpacity}%`}
                </span>
              </div>
              <input
                type="range"
                aria-label="Subtitle background opacity"
                min={0}
                max={100}
                step={2}
                value={styleSettings.backgroundOpacity}
                onChange={(e) =>
                  updateField("backgroundOpacity", Number(e.target.value))
                }
                className="h-1.5 w-full cursor-pointer accent-sky-500"
              />
            </label>

            {/* Corner Radius & Padding */}
            <div className="space-y-2.5">
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Corner Radius
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {styleSettings.borderRadiusPx}px
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Subtitle box corner radius"
                  min={0}
                  max={24}
                  step={1}
                  disabled={styleSettings.backgroundOpacity === 0}
                  value={styleSettings.borderRadiusPx}
                  onChange={(e) =>
                    updateField("borderRadiusPx", Number(e.target.value))
                  }
                  className="h-1.5 w-full cursor-pointer accent-sky-500 disabled:opacity-40"
                />
              </label>

              <div className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Box Padding
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-200/60 p-1 dark:border-white/8 dark:bg-[#111827]">
                  {PADDING_SIZES.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={styleSettings.backgroundOpacity === 0}
                      aria-pressed={styleSettings.paddingSize === p.id}
                      onClick={() => updateField("paddingSize", p.id)}
                      className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition disabled:opacity-40 ${
                        styleSettings.paddingSize === p.id
                          ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* 6. Position & Alignment */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/8 dark:bg-[#0B101B]/70">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Position &amp; Alignment
            </span>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Bottom Offset
                </span>
                <span className="font-mono tabular-nums text-sky-700 dark:text-sky-300">
                  {styleSettings.bottomOffsetPercent}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Subtitle bottom offset percent"
                min={2}
                max={35}
                step={1}
                value={styleSettings.bottomOffsetPercent}
                onChange={(e) =>
                  updateField("bottomOffsetPercent", Number(e.target.value))
                }
                className="h-1.5 w-full cursor-pointer accent-sky-500"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Alignment
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-200/60 p-1 dark:border-white/8 dark:bg-[#111827]">
                {ALIGN_OPTIONS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={styleSettings.textAlign === id}
                    onClick={() => updateField("textAlign", id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                      styleSettings.textAlign === id
                        ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 7. Bilingual Secondary Line */}
          <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/8 dark:bg-[#0B101B]/70">
            <button
              type="button"
              onClick={() => setBilingualExpanded((prev) => !prev)}
              aria-expanded={bilingualExpanded}
              className="flex w-full items-center justify-between text-left"
            >
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Bilingual Secondary Line
              </span>
              {bilingualExpanded ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {bilingualExpanded && (
              <div className="mt-3 space-y-3">
                {/* Secondary Color Swatches */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Secondary Color
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {styleSettings.bilingualSecondaryColor}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {SECONDARY_SWATCHES.map((sw) => {
                      const selected =
                        styleSettings.bilingualSecondaryColor.toUpperCase() ===
                        sw.hex;
                      return (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.label}
                          aria-label={`Secondary line color ${sw.label}`}
                          aria-pressed={selected}
                          onClick={() =>
                            updateField("bilingualSecondaryColor", sw.hex)
                          }
                          className={`h-7 w-7 rounded-full border transition ${
                            selected
                              ? "scale-110 border-sky-500 ring-2 ring-sky-500/40"
                              : "border-slate-300 dark:border-white/20"
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      );
                    })}
                    <label
                      title="Custom secondary line color"
                      className="relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-slate-300 bg-white px-2 text-[10px] font-medium text-slate-700 hover:border-sky-400 dark:border-white/15 dark:bg-[#111827] dark:text-slate-200"
                    >
                      <Palette className="h-3 w-3 text-sky-500" />
                      <span>Custom</span>
                      <input
                        type="color"
                        aria-label="Custom secondary line color"
                        value={styleSettings.bilingualSecondaryColor}
                        onChange={(e) =>
                          updateField("bilingualSecondaryColor", e.target.value)
                        }
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      />
                    </label>
                  </div>
                </div>

                {/* Relative Size */}
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-600 dark:text-slate-300">
                      Secondary Size
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {styleSettings.bilingualSecondaryScalePercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Bilingual secondary line relative size"
                    min={70}
                    max={100}
                    step={2}
                    value={styleSettings.bilingualSecondaryScalePercent}
                    onChange={(e) =>
                      updateField(
                        "bilingualSecondaryScalePercent",
                        Number(e.target.value)
                      )
                    }
                    className="h-1.5 w-full cursor-pointer accent-sky-500"
                  />
                </label>

                {/* Stacking Order */}
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Line Order
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-200/60 p-1 dark:border-white/8 dark:bg-[#111827]">
                    {(
                      [
                        { id: "target-top", label: "Translated Top" },
                        { id: "source-top", label: "Original Top" },
                      ] as ReadonlyArray<{
                        id: SubtitleBilingualOrder;
                        label: string;
                      }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={styleSettings.bilingualOrder === opt.id}
                        onClick={() => updateField("bilingualOrder", opt.id)}
                        className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                          styleSettings.bilingualOrder === opt.id
                            ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                            : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Sticky Footer */}
        <div className="safe-area-modal-footer flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-4 pt-3 dark:border-white/8 dark:bg-[#0B101B]/90">
          <button
            type="button"
            onClick={onResetStyle}
            className="native-touch-target inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Defaults
          </button>

          <button
            type="button"
            onClick={onClose}
            className="native-touch-target inline-flex items-center justify-center rounded-xl bg-sky-600 px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
