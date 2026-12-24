import { useEffect, useMemo, useState } from "react";
import {
  QC_PROFILES,
  analyzeSubtitles,
  formatSrtTimestamp,
  parseSubtitles,
  serializeSubtitle,
  stripSubtitleFormatting,
  type BilingualLineOrder,
  type QcProfileId,
  type SubtitleDocument,
} from "@subtitle-studio/core/subtitles";
import {
  findGlossaryViolations,
  findMatchingGlossaryTerms,
} from "@subtitle-studio/core/glossary";
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Cpu,
  FileCode2,
  Film,
  Layers,
  MonitorPlay,
  Moon,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { BrandLogo } from "./components/BrandLogo";
import {
  SAMPLE_GLOSSARY_TERMS,
  SAMPLE_SRT_SOURCE,
  SAMPLE_SUBTITLE_FILENAME,
  SAMPLE_TRANSLATIONS_COMPLIANT,
  SAMPLE_TRANSLATIONS_WITH_DRIFT,
} from "./lib/sampleSubtitle";
import {
  getAppRuntimeInfo,
  type AppRuntimeInfo,
} from "./lib/tauriRuntime";

type ShellMode = "watch" | "studio";
type ExportPreviewFormat = "srt" | "ass";

const THEME_STORAGE_KEY = "subtitle-studio-theme";

function readInitialDark(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark") return true;
    if (stored === "light") return false;
  } catch {
    // Ignore storage access errors
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyThemeChoice(nextDark: boolean): void {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const meta = document.querySelector('meta[name="color-scheme"]');
  document.documentElement.classList.toggle("dark", nextDark);

  try {
    if (nextDark === systemDark) {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
      if (meta) meta.setAttribute("content", "light dark");
    } else {
      const value = nextDark ? "dark" : "light";
      window.localStorage.setItem(THEME_STORAGE_KEY, value);
      if (meta) meta.setAttribute("content", value);
    }
  } catch {
    if (meta) meta.setAttribute("content", nextDark ? "dark" : "light");
  }
}

export function App() {
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);
  const [shellMode, setShellMode] = useState<ShellMode>("studio");
  const [qcProfile, setQcProfile] = useState<QcProfileId>("netflix-adult");
  const [simulateDrift, setSimulateDrift] = useState<boolean>(true);
  const [exportFormat, setExportFormat] = useState<ExportPreviewFormat>("ass");
  const [bilingualOrder, setBilingualOrder] =
    useState<BilingualLineOrder>("target-top");
  const [activeCueIndex, setActiveCueIndex] = useState<number>(0);

  const [runtimeState, setRuntimeState] = useState<{
    info: AppRuntimeInfo;
    isTauri: boolean;
    ipcError?: string;
    loading: boolean;
  }>({
    info: {
      appVersion: "0.1.0",
      platform: "detecting",
      arch: "…",
      mode: "initializing",
    },
    isTauri: false,
    loading: true,
  });

  useEffect(() => {
    let active = true;
    void getAppRuntimeInfo().then((result) => {
      if (!active) return;
      setRuntimeState({ ...result, loading: false });
    });
    return () => {
      active = false;
    };
  }, []);

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    applyThemeChoice(nextDark);
  };

  // Parse built-in sample bytes directly through @subtitle-studio/core
  const parsedDoc = useMemo<SubtitleDocument>(() => {
    const bytes = new TextEncoder().encode(SAMPLE_SRT_SOURCE);
    const base = parseSubtitles(bytes, SAMPLE_SUBTITLE_FILENAME);
    const translations = simulateDrift
      ? SAMPLE_TRANSLATIONS_WITH_DRIFT
      : SAMPLE_TRANSLATIONS_COMPLIANT;

    return {
      ...base,
      cues: base.cues.map((cue, idx) => ({
        ...cue,
        translatedText: translations[idx] ?? "",
      })),
    };
  }, [simulateDrift]);

  // Run full QC + Glossary Term Lock analysis via @subtitle-studio/core
  const qcSummary = useMemo(
    () =>
      analyzeSubtitles(parsedDoc, {
        profile: qcProfile,
        termLockTerms: SAMPLE_GLOSSARY_TERMS,
        termLockEnabled: true,
      }),
    [parsedDoc, qcProfile]
  );

  // Per-cue direct Term Lock inspection via @subtitle-studio/core/glossary
  const cueTermDiagnostics = useMemo(() => {
    return parsedDoc.cues.map((cue) => {
      const matched = findMatchingGlossaryTerms(
        cue.rawText,
        SAMPLE_GLOSSARY_TERMS
      );
      const violations = findGlossaryViolations(
        cue.rawText,
        cue.translatedText ?? "",
        SAMPLE_GLOSSARY_TERMS
      );
      return { cueId: cue.id, matched, violations };
    });
  }, [parsedDoc]);

  const totalGlossaryMatches = useMemo(
    () =>
      cueTermDiagnostics.reduce((sum, entry) => sum + entry.matched.length, 0),
    [cueTermDiagnostics]
  );

  const totalGlossaryViolations = useMemo(
    () =>
      cueTermDiagnostics.reduce(
        (sum, entry) => sum + entry.violations.length,
        0
      ),
    [cueTermDiagnostics]
  );

  // Live bilingual SRT / styled ASS export directly from @subtitle-studio/core
  const exportPreview = useMemo(() => {
    return serializeSubtitle(parsedDoc, {
      format: exportFormat,
      useTranslated: true,
      bilingual: {
        enabled: true,
        lineOrder: bilingualOrder,
        ass: {
          secondaryColorHex: "#E2E8F0",
          secondarySizeScale: 0.78,
        },
      },
      assStylePreset: "clean-netflix",
      includeBom: false,
      lineEnding: "\n",
    });
  }, [parsedDoc, exportFormat, bilingualOrder]);

  const qcFlaggedCount = useMemo(
    () =>
      Object.values(qcSummary.byCueId).filter((res) => res.issues.length > 0)
        .length,
    [qcSummary]
  );

  const activeCue = parsedDoc.cues[activeCueIndex] ?? parsedDoc.cues[0];
  const activeCueQc = activeCue ? qcSummary.byCueId[activeCue.id] : undefined;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 transition-colors dark:bg-[#090D16] dark:text-slate-100">
      {/* Brand Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/90 backdrop-blur dark:border-slate-800/80 dark:bg-[#131C31]/90">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <BrandLogo size={34} title="Subtitle Studio" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  Subtitle Studio
                </h1>
                <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                  Native M0
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tauri v2 Shell • @subtitle-studio/core
              </p>
            </div>
          </div>

          {/* Watch Mode / Studio Mode segmented switcher */}
          <div
            role="group"
            aria-label="Workspace mode"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700/80 dark:bg-[#090D16]"
          >
            <button
              type="button"
              onClick={() => setShellMode("watch")}
              aria-pressed={shellMode === "watch"}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                shellMode === "watch"
                  ? "bg-white text-sky-700 shadow-xs dark:bg-[#131C31] dark:text-sky-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
              Watch Mode
            </button>
            <button
              type="button"
              onClick={() => setShellMode("studio")}
              aria-pressed={shellMode === "studio"}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                shellMode === "studio"
                  ? "bg-white text-sky-700 shadow-xs dark:bg-[#131C31] dark:text-sky-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Studio Mode
            </button>
          </div>

          {/* Runtime IPC Status + Theme Toggle */}
          <div className="flex items-center gap-2">
            <div
              className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 sm:inline-flex dark:border-slate-700/80 dark:bg-[#090D16] dark:text-slate-300"
              title={
                runtimeState.ipcError
                  ? `IPC error: ${runtimeState.ipcError}`
                  : `Runtime: ${runtimeState.info.mode} (${runtimeState.info.platform}/${runtimeState.info.arch})`
              }
            >
              <Cpu className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>
                {runtimeState.loading
                  ? "Probing IPC…"
                  : runtimeState.isTauri
                    ? `Tauri ${runtimeState.info.platform}/${runtimeState.info.arch}`
                    : "Browser Preview"}
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                isDark ? "Switch to light theme" : "Switch to dark theme"
              }
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5">
        {/* Runtime Health Strip (visible on small viewports too) */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#131C31]">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Runtime Bridge
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
              {runtimeState.isTauri
                ? `Rust IPC Active (${runtimeState.info.mode})`
                : "Web Preview Mode (IPC Fallback)"}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              v{runtimeState.info.appVersion} • {runtimeState.info.platform} /{" "}
              {runtimeState.info.arch}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#131C31]">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Shared Engine
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
              @subtitle-studio/core
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Parsed {parsedDoc.cues.length} cues ({parsedDoc.sourceFormat.toUpperCase()},{" "}
              {parsedDoc.detectedEncoding})
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#131C31]">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Native Roadmap Slot
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
              M1 FS/SQLite/HTTP • M2 Video
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Viewport &amp; workbench shell ready for tauri-plugin-video
            </p>
          </div>
        </section>

        {/* Layout container switches between Watch-first and Studio-docked workbench */}
        <div
          className={
            shellMode === "watch"
              ? "flex flex-col gap-5"
              : "grid grid-cols-1 gap-5 lg:grid-cols-12"
          }
        >
          {/* Media Viewport Placeholder (ready for M2 tauri-plugin-video) */}
          <section
            className={
              shellMode === "watch"
                ? "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131C31]"
                : "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-5 dark:border-slate-800 dark:bg-[#131C31]"
            }
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {shellMode === "watch"
                    ? "Watch Viewport (M2 tauri-plugin-video Slot)"
                    : "Docked Video Preview"}
                </h2>
              </div>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-[#090D16] dark:text-slate-300">
                {activeCue
                  ? `${formatSrtTimestamp(activeCue.startMs)} → ${formatSrtTimestamp(activeCue.endMs)}`
                  : "00:00:00,000"}
              </span>
            </div>

            {/* 16:9 Stage with Safe Escaped Bilingual Subtitle Overlay */}
            <div className="relative flex aspect-video flex-col justify-between bg-gradient-to-br from-slate-900 via-[#0E172A] to-[#090D16] p-4 text-white">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="rounded-full border border-slate-700/80 bg-slate-900/80 px-2.5 py-0.5">
                  MKV / MP4 Hardware Surface • Reserved for M2
                </span>
                <span className="font-mono text-sky-300">
                  Cue #{activeCueIndex + 1} / {parsedDoc.cues.length}
                </span>
              </div>

              <div className="mx-auto max-w-2xl text-center">
                {activeCue && (
                  <div className="inline-flex flex-col gap-1 rounded-xl bg-black/75 px-4 py-2.5 backdrop-blur-xs">
                    <p className="text-sm font-semibold text-white sm:text-base">
                      {bilingualOrder === "target-top"
                        ? stripSubtitleFormatting(activeCue.translatedText ?? "")
                        : stripSubtitleFormatting(activeCue.rawText)}
                    </p>
                    <p className="text-xs text-sky-200/90 sm:text-sm">
                      {bilingualOrder === "target-top"
                        ? stripSubtitleFormatting(activeCue.rawText)
                        : stripSubtitleFormatting(activeCue.translatedText ?? "")}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Cue Scrubber Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                {parsedDoc.cues.map((cue, idx) => (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={() => setActiveCueIndex(idx)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      idx === activeCueIndex
                        ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    Cue {idx + 1}
                  </button>
                ))}
              </div>

              {activeCueQc && (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {activeCueQc.cps.toFixed(1)} CPS • {activeCueQc.maxLineLength} chars
                </span>
              )}
            </div>
          </section>

          {/* Live @subtitle-studio/core Verification Workbench */}
          <section
            className={
              shellMode === "watch"
                ? "rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#131C31]"
                : "rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-7 dark:border-slate-800 dark:bg-[#131C31]"
            }
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    @subtitle-studio/core Verification Workbench
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Live parseSubtitles + analyzeSubtitles QC + Glossary Term Lock + Bilingual Export
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <span>QC:</span>
                  <select
                    value={qcProfile}
                    onChange={(e) => setQcProfile(e.target.value as QcProfileId)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-100"
                  >
                    {(["youtube", "netflix-adult", "netflix-kids"] as const).map(
                      (profileId) => (
                        <option key={profileId} value={profileId}>
                          {QC_PROFILES[profileId].label}
                        </option>
                      )
                    )}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => setSimulateDrift((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    simulateDrift
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  <BookMarked className="h-3.5 w-3.5" aria-hidden="true" />
                  {simulateDrift ? "Term Drift: Simulated" : "Term Lock: Compliant"}
                </button>
              </div>
            </div>

            {/* Summary KPI Badges */}
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-[#090D16]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Cues Parsed
                </p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 dark:text-white">
                  {parsedDoc.cues.length}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-[#090D16]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  QC Flagged Cues
                </p>
                <p className="mt-0.5 text-base font-semibold text-amber-600 dark:text-amber-400">
                  {qcFlaggedCount}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-[#090D16]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Glossary Matches
                </p>
                <p className="mt-0.5 text-base font-semibold text-sky-600 dark:text-sky-400">
                  {totalGlossaryMatches}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-[#090D16]">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Term Violations
                </p>
                <p
                  className={`mt-0.5 text-base font-semibold ${
                    totalGlossaryViolations > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {totalGlossaryViolations}
                </p>
              </div>
            </div>

            {/* Cue Table */}
            <div className="mt-4 space-y-2">
              {parsedDoc.cues.map((cue, idx) => {
                const qc = qcSummary.byCueId[cue.id];
                const diag = cueTermDiagnostics[idx];
                const isSelected = idx === activeCueIndex;
                return (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={() => setActiveCueIndex(idx)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-sky-500/60 bg-sky-500/5 dark:border-sky-400/60 dark:bg-sky-400/10"
                        : "border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-slate-800 dark:bg-[#090D16]/70 dark:hover:border-slate-700"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        #{idx + 1} • {formatSrtTimestamp(cue.startMs)} →{" "}
                        {formatSrtTimestamp(cue.endMs)}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {qc ? `${qc.cps.toFixed(1)} CPS` : "—"}
                        </span>
                        {qc && qc.issues.length === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Pass
                          </span>
                        ) : (
                          qc?.issues.map((issue) => (
                            <span
                              key={issue}
                              className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                            >
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              {issue}
                            </span>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        <span className="mr-1.5 font-semibold text-slate-400">
                          SRC
                        </span>
                        {cue.rawText}
                      </p>
                      <p className="text-xs text-slate-900 dark:text-white">
                        <span className="mr-1.5 font-semibold text-sky-600 dark:text-sky-400">
                          TRG
                        </span>
                        {cue.translatedText}
                      </p>
                    </div>

                    {diag && diag.violations.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {diag.violations.map((term) => (
                          <span
                            key={term.id}
                            className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-700 dark:text-rose-300"
                          >
                            Expected “{term.target}” for “{term.source}”
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Live Bilingual Export Preview Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#131C31]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Live Bilingual Export Preview
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Generated by serializeSubtitle() • {exportPreview.mimeType}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Export format"
                className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-[#090D16]"
              >
                {(["srt", "ass"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setExportFormat(fmt)}
                    aria-pressed={exportFormat === fmt}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium uppercase transition ${
                      exportFormat === fmt
                        ? "bg-white text-sky-700 shadow-xs dark:bg-[#131C31] dark:text-sky-300"
                        : "text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    Bilingual {fmt}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setBilingualOrder((prev) =>
                    prev === "target-top" ? "source-top" : "target-top"
                  )
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Order:{" "}
                {bilingualOrder === "target-top"
                  ? "Translation Top"
                  : "Source Top"}
              </button>
            </div>
          </div>

          <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100 dark:border-slate-800 dark:bg-[#090D16]">
            <code>{exportPreview.content}</code>
          </pre>
        </section>
      </main>
    </div>
  );
}
