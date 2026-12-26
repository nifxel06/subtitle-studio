export type TranslationLogLevel = "info" | "warn" | "error" | "success";

export type TranslationLogFilter = "all" | "issues";

export interface LiveTranslationLogEntry {
  id: string;
  timestamp: number;
  level: TranslationLogLevel;
  message: string;
  detail?: string;
  lines?: string[];
  batchLabel?: string;
  latencyMs?: number;
  tabName?: string;
}

export const MAX_TRANSLATION_LOG_ENTRIES = 500;

let logSeq = 0;

export function createTranslationLogEntry(params: {
  level: TranslationLogLevel;
  message: string;
  detail?: string;
  lines?: string[];
  batchLabel?: string;
  latencyMs?: number;
  tabName?: string;
  timestamp?: number;
}): LiveTranslationLogEntry {
  logSeq += 1;
  const timestamp = params.timestamp ?? Date.now();
  return {
    id: `tlog_${timestamp}_${logSeq}`,
    timestamp,
    level: params.level,
    message: params.message,
    ...(params.detail ? { detail: params.detail } : {}),
    ...(params.lines && params.lines.length > 0 ? { lines: params.lines } : {}),
    ...(params.batchLabel ? { batchLabel: params.batchLabel } : {}),
    ...(typeof params.latencyMs === "number" && Number.isFinite(params.latencyMs)
      ? { latencyMs: Math.max(0, Math.round(params.latencyMs)) }
      : {}),
    ...(params.tabName ? { tabName: params.tabName } : {}),
  };
}

/**
 * Append a log entry while capping the log buffer cleanly so long multi-episode
 * translation runs never bloat memory.
 */
export function appendTranslationLogEntry(
  entries: readonly LiveTranslationLogEntry[],
  entry: LiveTranslationLogEntry,
  maxEntries = MAX_TRANSLATION_LOG_ENTRIES
): LiveTranslationLogEntry[] {
  const limit = Math.max(1, Math.floor(maxEntries));
  const next = [...entries, entry];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

export function filterTranslationLogEntries(
  entries: readonly LiveTranslationLogEntry[],
  filter: TranslationLogFilter
): LiveTranslationLogEntry[] {
  if (filter === "all") return [...entries];
  return entries.filter((e) => e.level === "warn" || e.level === "error");
}

export function formatLogTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function truncateLogSnippet(text: string, maxLen = 72): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/**
 * Format structured translation log entries into clean plain text for clipboard copying.
 */
export function formatTranslationLogForCopy(
  entries: readonly LiveTranslationLogEntry[]
): string {
  return entries
    .map((entry) => {
      const ts = formatLogTimestamp(entry.timestamp);
      const lvl = entry.level.toUpperCase().padEnd(7, " ");
      const tab = entry.tabName ? `[${entry.tabName}] ` : "";
      const batch = entry.batchLabel ? `(${entry.batchLabel}) ` : "";
      const latency =
        typeof entry.latencyMs === "number" ? ` [${entry.latencyMs}ms]` : "";
      const detail = entry.detail ? ` — ${entry.detail}` : "";
      const header = `[${ts}] ${lvl} ${tab}${batch}${entry.message}${latency}${detail}`;
      if (entry.lines && entry.lines.length > 0) {
        return `${header}\n${entry.lines.map((line) => `    ${line}`).join("\n")}`;
      }
      return header;
    })
    .join("\n");
}
