import { useMemo, useState, type DragEvent } from "react";
import {
  DEFAULT_ENCODING_CANDIDATES,
  OUTPUT_FORMATS,
  POPULAR_CONVERT_PAIRS,
  parseSubtitleBytes,
  type ExportOptions,
  type SubtitleDocument,
  type SubtitleFormat,
} from "@subtitle-studio/core/subtitles";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  FolderOpen,
  Import,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  buildZipArchiveBytes,
  convertDocumentsBatch,
  openSubtitleFiles,
  saveBinaryFile,
  saveSubtitleFile,
  type NativeStudioTab,
} from "../../lib/native";

export interface NativeConvertViewProps {
  studioTabs: readonly NativeStudioTab[];
  onOpenDocsInStudio: (docs: SubtitleDocument[]) => void;
  onSwitchToStudio: () => void;
  onShowToast: (message: string) => void;
}

interface ConvertBatchEntry {
  id: string;
  doc: SubtitleDocument;
  rawBytes?: Uint8Array;
}

const FPS_CHOICES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;

export function NativeConvertView({
  studioTabs,
  onOpenDocsInStudio,
  onSwitchToStudio,
  onShowToast,
}: NativeConvertViewProps) {
  const nonEmptyStudioTabs = useMemo(
    () =>
      studioTabs.filter(
        (t) => !t.isEmptyPlaceholder && t.doc.cues.length > 0
      ),
    [studioTabs]
  );

  // Preload non-empty open Studio tabs on initial mount
  const [entries, setEntries] = useState<ConvertBatchEntry[]>(() =>
    studioTabs
      .filter((t) => !t.isEmptyPlaceholder && t.doc.cues.length > 0)
      .map((t) => ({ id: t.doc.id, doc: t.doc }))
  );
  const [targetFormat, setTargetFormat] = useState<SubtitleFormat>("srt");
  const [fps, setFps] = useState<number>(23.976);
  const [stripFormatting, setStripFormatting] = useState<boolean>(false);
  const [lineEnding, setLineEnding] = useState<"\n" | "\r\n">("\n");
  const [includeBom, setIncludeBom] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [statusBanner, setStatusBanner] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const exportOptions: ExportOptions = useMemo(
    () => ({
      format: targetFormat,
      fps,
      stripFormatting,
      lineEnding,
      includeBom,
    }),
    [targetFormat, fps, stripFormatting, lineEnding, includeBom]
  );

  const convertedItems = useMemo(
    () =>
      convertDocumentsBatch(
        entries.map((entry) => entry.doc),
        exportOptions,
        18
      ).map((item, idx) => ({
        ...item,
        entryId: entries[idx].id,
        rawBytes: entries[idx].rawBytes,
      })),
    [entries, exportOptions]
  );

  const involvesSub =
    targetFormat === "sub" ||
    entries.some((entry) => entry.doc.sourceFormat === "sub");

  const flashBanner = (tone: "ok" | "error", text: string) => {
    setStatusBanner({ tone, text });
    onShowToast(text);
  };

  const handleAddNativeFiles = async () => {
    const res = await openSubtitleFiles();
    if (res.cancelled || res.files.length === 0) return;

    const added: ConvertBatchEntry[] = [];
    for (const file of res.files) {
      const parsed = parseSubtitleBytes(file.bytes, file.fileName, {
        fps,
      });
      added.push({
        id: parsed.id,
        doc: parsed,
        rawBytes: file.bytes,
      });
    }

    setEntries((prev) => [...prev, ...added]);
    flashBanner(
      "ok",
      `Added ${added.length} subtitle ${added.length === 1 ? "file" : "files"} to converter batch.`
    );
  };

  const handleImportStudioTabs = () => {
    if (nonEmptyStudioTabs.length === 0) {
      flashBanner("error", "No non-empty subtitle files are open in Studio.");
      return;
    }

    let addedCount = 0;
    let updatedCount = 0;
    setEntries((prev) => {
      const byId = new Map(prev.map((item) => [item.id, item]));
      const next = [...prev];
      for (const tab of nonEmptyStudioTabs) {
        const existing = byId.get(tab.doc.id);
        if (existing) {
          const idx = next.findIndex((i) => i.id === tab.doc.id);
          if (idx >= 0) {
            next[idx] = { ...next[idx], doc: tab.doc };
            updatedCount += 1;
          }
        } else {
          next.push({ id: tab.doc.id, doc: tab.doc });
          addedCount += 1;
        }
      }
      return next;
    });

    if (addedCount > 0) {
      flashBanner(
        "ok",
        `Imported ${addedCount} Studio ${addedCount === 1 ? "tab" : "tabs"} into converter batch.`
      );
    } else if (updatedCount > 0) {
      flashBanner(
        "ok",
        `Refreshed ${updatedCount} Studio ${updatedCount === 1 ? "tab" : "tabs"} in batch.`
      );
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length === 0) return;

    const added: ConvertBatchEntry[] = [];
    for (const file of dropped) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parsed = parseSubtitleBytes(bytes, file.name, {
          fps,
        });
        added.push({
          id: parsed.id,
          doc: parsed,
          rawBytes: bytes,
        });
      } catch {
        // Ignore unreadable dropped items cleanly
      }
    }

    if (added.length > 0) {
      setEntries((prev) => [...prev, ...added]);
      flashBanner(
        "ok",
        `Loaded ${added.length} dropped ${added.length === 1 ? "file" : "files"} into converter.`
      );
    }
  };

  const handleRedecodeEntry = (entryId: string, encoding: string) => {
    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.id !== entryId || !entry.rawBytes) return entry;
        const reparsed = parseSubtitleBytes(entry.rawBytes, entry.doc.fileName, {
          encoding,
          fps,
        });
        return {
          ...entry,
          doc: { ...reparsed, id: entry.doc.id },
        };
      })
    );
  };

  const handleRemoveEntry = (entryId: string) => {
    setEntries((prev) => prev.filter((item) => item.id !== entryId));
  };

  const handleSaveSingle = async (
    content: string,
    outputName: string
  ) => {
    const res = await saveSubtitleFile({
      defaultName: outputName,
      content,
      forceSaveAs: true,
    });
    if (res.saved) {
      flashBanner("ok", `Saved ${res.fileName ?? outputName}`);
    } else if (!res.cancelled && res.error) {
      flashBanner("error", res.error);
    }
  };

  const handleSaveAllZip = async () => {
    if (convertedItems.length === 0 || isZipping) return;
    setIsZipping(true);
    try {
      const zipBytes = await buildZipArchiveBytes(
        convertedItems.map((item) => ({
          fileName: item.outputName,
          content: item.serialized.content,
        }))
      );
      const suggested = `subtitles-${targetFormat}.zip`;
      const res = await saveBinaryFile(
        zipBytes,
        suggested,
        "ZIP Archive",
        ["zip"]
      );
      if (res.saved) {
        flashBanner(
          "ok",
          `Saved ${res.fileName ?? suggested} (${convertedItems.length} ${convertedItems.length === 1 ? "file" : "files"}).`
        );
      } else if (!res.cancelled && res.error) {
        flashBanner("error", res.error);
      }
    } catch (err) {
      flashBanner(
        "error",
        err instanceof Error ? err.message : "Failed to create ZIP archive."
      );
    } finally {
      setIsZipping(false);
    }
  };

  const handleOpenItemInStudio = (doc: SubtitleDocument, outputName: string, content: string) => {
    // Re-parse the converted output when target is a parseable subtitle format; otherwise open the AST doc directly
    const nonParseableDataFormats = new Set<SubtitleFormat>(["txt", "csv", "json"]);
    if (nonParseableDataFormats.has(targetFormat)) {
      onOpenDocsInStudio([doc]);
      return;
    }
    const bytes = new TextEncoder().encode(content);
    const convertedDoc = parseSubtitleBytes(bytes, outputName, {
      fps,
    });
    onOpenDocsInStudio([convertedDoc]);
  };

  const handleOpenBatchInStudio = () => {
    if (convertedItems.length === 0) {
      onSwitchToStudio();
      return;
    }
    const nonParseableDataFormats = new Set<SubtitleFormat>(["txt", "csv", "json"]);
    const docsToOpen = convertedItems.map((item) => {
      if (nonParseableDataFormats.has(targetFormat)) {
        return item.doc;
      }
      const bytes = new TextEncoder().encode(item.serialized.content);
      return parseSubtitleBytes(bytes, item.outputName, { fps });
    });
    onOpenDocsInStudio(docsToOpen);
  };

  const togglePreviewCollapsed = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="safe-area-scroll-end mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-5 px-3 py-4 sm:px-5 sm:py-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl dark:text-white">
            Universal Batch Subtitle Converter
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
            Convert single or multiple subtitle files across 12 formats locally
            with preview and ZIP export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleAddNativeFiles()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 shadow-2xs transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
          >
            <Plus className="h-3.5 w-3.5 text-sky-500" />
            <span>Add Files</span>
          </button>

          <button
            type="button"
            onClick={handleImportStudioTabs}
            disabled={nonEmptyStudioTabs.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 shadow-2xs transition hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-45 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-indigo-500/50 dark:hover:text-indigo-300"
          >
            <Import className="h-3.5 w-3.5 text-indigo-500" />
            <span>
              Import Open Studio Tabs
              {nonEmptyStudioTabs.length > 0
                ? ` (${nonEmptyStudioTabs.length})`
                : ""}
            </span>
          </button>

          {convertedItems.length > 0 && (
            <button
              type="button"
              onClick={handleOpenBatchInStudio}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 text-xs font-semibold text-sky-700 transition hover:bg-sky-500/20 dark:border-sky-400/30 dark:text-sky-300"
            >
              <span>Send Batch to Studio</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Status Banner */}
      {statusBanner && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            statusBanner.tone === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
          }`}
        >
          {statusBanner.tone === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
          )}
          <span className="min-w-0 flex-1">{statusBanner.text}</span>
        </div>
      )}

      {/* Dropzone / Native Picker Card */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => void handleAddNativeFiles()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void handleAddNativeFiles();
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={(e) => void handleDrop(e)}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed text-center transition ${
          entries.length > 0 ? "px-4 py-4" : "px-4 py-8"
        } ${
          isDragging
            ? "border-sky-500 bg-sky-500/10"
            : "border-slate-300 bg-white hover:border-sky-400 hover:bg-slate-50/70 dark:border-white/12 dark:bg-[#111827]/70 dark:hover:border-sky-500/50 dark:hover:bg-[#111827]"
        }`}
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Upload className="h-4 w-4 text-sky-500" />
          <span>
            {entries.length > 0
              ? "Tap or drop more subtitle files to add to this batch"
              : "Tap to pick or drop subtitle files here to convert"}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Supports .srt, .vtt, .ass, .ssa, .sbv, .sub, .ttml, .smi, .lrc — processed
          100% locally on this device
        </p>
      </div>

      {/* Conversion Controls Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-white/8 dark:bg-[#111827]">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          {/* Target Format */}
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Target Format
            </span>
            <select
              aria-label="Target subtitle format"
              value={targetFormat}
              onChange={(e) =>
                setTargetFormat(e.target.value as SubtitleFormat)
              }
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
            >
              {OUTPUT_FORMATS.map((fmt) => (
                <option key={fmt.value} value={fmt.value}>
                  {fmt.label} — {fmt.desc}
                </option>
              ))}
            </select>
          </label>

          {/* Line Endings */}
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Line Endings
            </span>
            <select
              aria-label="Line endings"
              value={lineEnding === "\r\n" ? "crlf" : "lf"}
              onChange={(e) =>
                setLineEnding(e.target.value === "crlf" ? "\r\n" : "\n")
              }
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
            >
              <option value="lf">LF (\n · Unix / Web)</option>
              <option value="crlf">CRLF (\r\n · Windows)</option>
            </select>
          </label>

          {/* FPS (for .sub / MicroDVD) */}
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              FPS {involvesSub ? "(MicroDVD active)" : "(for .sub)"}
            </span>
            <select
              aria-label="MicroDVD FPS"
              value={String(fps)}
              onChange={(e) => setFps(Number(e.target.value))}
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
            >
              {FPS_CHOICES.map((v) => (
                <option key={v} value={String(v)}>
                  {v} fps
                </option>
              ))}
            </select>
          </label>

          {/* Checkboxes */}
          <div className="flex flex-col justify-center gap-2 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={stripFormatting}
                onChange={(e) => setStripFormatting(e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600"
              />
              <span>Strip HTML / ASS formatting</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeBom}
                onChange={(e) => setIncludeBom(e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600"
              />
              <span>Include UTF-8 BOM</span>
            </label>
          </div>

          {/* Primary Batch ZIP Save CTA */}
          <div className="flex items-end">
            <button
              type="button"
              disabled={convertedItems.length === 0 || isZipping}
              onClick={() => void handleSaveAllZip()}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isZipping ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Archive className="h-4 w-4" />
              )}
              <span>
                {isZipping
                  ? "Packing ZIP…"
                  : `Save All (.zip)${convertedItems.length > 0 ? ` (${convertedItems.length})` : ""}`}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Per-File Batch Cards */}
      {convertedItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white/70 p-8 text-center dark:border-white/8 dark:bg-[#111827]/40">
          <FolderOpen className="mx-auto h-7 w-7 text-slate-400 dark:text-slate-500" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            No subtitle files in the converter batch yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Use Add Files above, drop subtitle files here, or import your open
            Studio tabs to preview and convert.
          </p>
          {nonEmptyStudioTabs.length > 0 && (
            <button
              type="button"
              onClick={handleImportStudioTabs}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
            >
              <Import className="h-3.5 w-3.5" />
              <span>Load from Studio ({nonEmptyStudioTabs.length})</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {convertedItems.map((item) => {
            const isCollapsed = Boolean(collapsedIds[item.entryId]);
            return (
              <article
                key={item.entryId}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-4 dark:border-white/8 dark:bg-[#111827]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <FileCode2 className="h-4 w-4 shrink-0 text-sky-500" />
                    <span className="max-w-[200px] truncate text-xs font-semibold text-slate-900 sm:max-w-[280px] sm:text-sm dark:text-white">
                      {item.doc.fileName}
                    </span>
                    <span className="font-mono text-xs text-slate-400">→</span>
                    <span className="max-w-[200px] truncate font-mono text-xs font-medium text-sky-700 sm:max-w-[280px] dark:text-sky-300">
                      {item.outputName}
                    </span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-600 dark:bg-white/8 dark:text-slate-300">
                      {item.doc.cues.length} cues
                    </span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-500 dark:bg-white/6 dark:text-slate-400">
                      {item.doc.detectedEncoding}
                    </span>
                    {item.doc.encodingNeedsReview && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-3 w-3" />
                        Review encoding
                      </span>
                    )}
                    {item.doc.warnings.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-3 w-3" />
                        {item.doc.warnings.length}{" "}
                        {item.doc.warnings.length === 1 ? "warning" : "warnings"}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.rawBytes && (
                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="hidden sm:inline">Encoding:</span>
                        <select
                          aria-label={`Encoding override for ${item.doc.fileName}`}
                          value={item.doc.detectedEncoding}
                          onChange={(e) =>
                            handleRedecodeEntry(item.entryId, e.target.value)
                          }
                          className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200"
                        >
                          {Array.from(
                            new Set([
                              item.doc.detectedEncoding,
                              ...DEFAULT_ENCODING_CANDIDATES,
                            ])
                          ).map((enc) => (
                            <option key={enc} value={enc}>
                              {enc}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        void handleSaveSingle(
                          item.serialized.content,
                          item.outputName
                        )
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 text-xs font-medium text-white transition hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Save .{item.serialized.extension}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleOpenItemInStudio(
                          item.doc,
                          item.outputName,
                          item.serialized.content
                        )
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                    >
                      <span>Open in Studio</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => togglePreviewCollapsed(item.entryId)}
                      aria-label={
                        isCollapsed
                          ? `Show preview for ${item.doc.fileName}`
                          : `Hide preview for ${item.doc.fileName}`
                      }
                      title={isCollapsed ? "Show preview" : "Hide preview"}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-white"
                    >
                      {isCollapsed ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronUp className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemoveEntry(item.entryId)}
                      aria-label={`Remove ${item.doc.fileName}`}
                      title="Remove from batch"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {!isCollapsed && (
                  <pre className="mt-3 max-h-40 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-300">
                    {item.previewLines || "(empty output)"}
                  </pre>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Quick Format Presets */}
      <section className="border-t border-slate-200 pt-4 dark:border-white/8">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Popular Target Shortcuts
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {POPULAR_CONVERT_PAIRS.map((pair) => {
            const active = targetFormat === pair.to;
            return (
              <button
                key={pair.slug}
                type="button"
                onClick={() => setTargetFormat(pair.to)}
                className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium transition ${
                  active
                    ? "border-sky-500/40 bg-sky-500/12 text-sky-700 dark:border-sky-400/40 dark:text-sky-300"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300 dark:hover:border-white/20 dark:hover:text-white"
                }`}
              >
                {pair.label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
