import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { readFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { isTauriRuntime } from "../tauriRuntime";
import { resolveNativeDisplayName } from "./displayControl";

export const SUBTITLE_FILE_EXTENSIONS = [
  "srt",
  "vtt",
  "ass",
  "ssa",
  "sbv",
  "sub",
  "ttml",
  "smi",
  "lrc",
] as const;

export const VIDEO_FILE_EXTENSIONS = [
  "mkv",
  "mp4",
  "m4v",
  "webm",
  "mov",
  "avi",
  "ts",
  "flv",
] as const;

export interface OpenedVideoFile {
  cancelled: false;
  name: string;
  uri: string;
  rawPath?: string;
  isObjectUrl?: boolean;
}

export interface OpenVideoCancelled {
  cancelled: true;
}

export type OpenVideoResult = OpenedVideoFile | OpenVideoCancelled;

export interface OpenedSubtitleFile {
  cancelled: false;
  bytes: Uint8Array;
  fileName: string;
  filePath?: string;
}

export interface OpenSubtitleCancelled {
  cancelled: true;
}

export type OpenSubtitleResult = OpenedSubtitleFile | OpenSubtitleCancelled;

export interface SaveSubtitleFileParams {
  defaultName: string;
  content: string;
  currentPath?: string;
  forceSaveAs?: boolean;
}

export interface SaveSubtitleResult {
  saved: boolean;
  cancelled?: boolean;
  filePath?: string;
  fileName?: string;
  isAndroidContentUriError?: boolean;
  error?: string;
}

export interface NativeFsDeps {
  isTauri?: () => boolean;
  openDialog?: typeof openDialog;
  saveDialog?: typeof saveDialog;
  readFile?: typeof readFile;
  writeTextFile?: typeof writeTextFile;
  resolveDisplayName?: (uri: string) => Promise<string | null>;
}

export function extractBaseFileName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  const candidate = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  try {
    const decoded = decodeURIComponent(candidate);
    const colonIdx = decoded.lastIndexOf(":");
    const stripped = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : decoded;
    const slashAfter = stripped.lastIndexOf("/");
    return (slashAfter >= 0 ? stripped.slice(slashAfter + 1) : stripped) || "subtitles.srt";
  } catch {
    return candidate || "subtitles.srt";
  }
}

export function sanitizeExportFileName(rawName: string): string {
  const base = extractBaseFileName(rawName).trim();
  const cleaned = base
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/^\.+$/, "");
  return cleaned || "subtitles.srt";
}

function openSubtitleInBrowser(): Promise<OpenSubtitleResult> {
  if (typeof document === "undefined") {
    return Promise.resolve({ cancelled: true });
  }

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = SUBTITLE_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(",");
    let settled = false;

    const finish = (result: OpenSubtitleResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        finish({ cancelled: true });
        return;
      }
      file
        .arrayBuffer()
        .then((buf) => {
          finish({
            cancelled: false,
            bytes: new Uint8Array(buf),
            fileName: file.name,
          });
        })
        .catch(() => finish({ cancelled: true }));
    });

    input.addEventListener("cancel", () => finish({ cancelled: true }));
    input.click();
  });
}

function saveSubtitleInBrowser(
  defaultName: string,
  content: string
): SaveSubtitleResult {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return {
      saved: false,
      error: "Browser download API is unavailable in this environment.",
    };
  }

  const safeName = sanitizeExportFileName(defaultName);
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = safeName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return { saved: true, fileName: safeName };
  } catch (err) {
    return {
      saved: false,
      error: err instanceof Error ? err.message : "Failed to trigger download.",
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Open a subtitle file via native OS dialog + binary readFile (preserving raw bytes
 * for non-UTF8 encoding detection in @subtitle-studio/core), falling back cleanly
 * to a file picker in browser preview mode.
 */
export async function openSubtitleFile(
  deps: NativeFsDeps = {}
): Promise<OpenSubtitleResult> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    return openSubtitleInBrowser();
  }

  const runOpen = deps.openDialog ?? openDialog;
  const runRead = deps.readFile ?? readFile;

  const selected = await runOpen({
    multiple: false,
    directory: false,
    title: "Open Subtitle File",
    filters: [
      {
        name: "Subtitle Files",
        extensions: [...SUBTITLE_FILE_EXTENSIONS],
      },
    ],
  });

  if (!selected || Array.isArray(selected)) {
    return { cancelled: true };
  }

  const bytes = await runRead(selected);
  const runResolveName = deps.resolveDisplayName ?? resolveNativeDisplayName;
  const resolvedName = selected.startsWith("content://")
    ? await runResolveName(selected)
    : null;
  return {
    cancelled: false,
    bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
    fileName: resolvedName || extractBaseFileName(selected),
    filePath: selected,
  };
}

/**
 * Save or export subtitle text via native OS Save dialog + writeTextFile.
 * - Quick-saves to `currentPath` when available on desktop (non-content:// path)
 *   and `forceSaveAs` is false.
 * - Handles cancelled dialogs cleanly and surfaces Android SAF `content://`
 *   write failures with an actionable fallback notice.
 */
export async function saveSubtitleFile(
  params: SaveSubtitleFileParams,
  deps: NativeFsDeps = {}
): Promise<SaveSubtitleResult> {
  const safeDefaultName = sanitizeExportFileName(params.defaultName);
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    return saveSubtitleInBrowser(safeDefaultName, params.content);
  }

  const runSave = deps.saveDialog ?? saveDialog;
  const runWrite = deps.writeTextFile ?? writeTextFile;

  const canQuickOverwrite =
    Boolean(params.currentPath) &&
    !params.forceSaveAs &&
    !params.currentPath!.startsWith("content://");

  let targetPath: string | null = canQuickOverwrite
    ? params.currentPath!
    : null;

  if (!targetPath) {
    const dotIdx = safeDefaultName.lastIndexOf(".");
    const ext =
      dotIdx > 0 ? safeDefaultName.slice(dotIdx + 1).toLowerCase() : "srt";

    targetPath = await runSave({
      title: "Save Subtitle File",
      defaultPath: safeDefaultName,
      filters: [
        {
          name: `${ext.toUpperCase()} Subtitle`,
          extensions: [ext, ...SUBTITLE_FILE_EXTENSIONS],
        },
      ],
    });
  }

  if (!targetPath) {
    return { saved: false, cancelled: true };
  }

  try {
    await runWrite(targetPath, params.content);
    return {
      saved: true,
      cancelled: false,
      filePath: targetPath,
      fileName: extractBaseFileName(targetPath),
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isContentUri =
      targetPath.startsWith("content://") ||
      /content:\/\/|saf|permission denied|read-only/i.test(rawMsg);

    return {
      saved: false,
      cancelled: false,
      filePath: targetPath,
      isAndroidContentUriError: isContentUri,
      error: isContentUri
        ? `Android storage URI write was blocked (${rawMsg}). Use "Save As" to pick a writable folder in Downloads/Documents or copy the preview output.`
        : `Failed to write subtitle file: ${rawMsg}`,
    };
  }
}

/**
 * Normalize a local video path or URI into a valid playback URI:
 * - Android `content://`, `file://`, `http(s)://`, and `blob:` URIs pass through untouched.
 * - Windows drive paths (`C:\Users\My Video.mkv`) become `file:///C:/Users/My%20Video.mkv`.
 * - Windows UNC paths (`\\server\share\file.mkv`) become `file://server/share/file.mkv`.
 * - POSIX paths (`/home/user/My Video #1.mkv`) become `file:///home/user/My%20Video%20%231.mkv`.
 */
export function normalizeVideoPathToUri(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";

  if (/^(?:content|file|https?|blob):/i.test(trimmed)) {
    return trimmed;
  }

  // Windows UNC path: \\server\share\path\to\video.mkv
  if (trimmed.startsWith("\\\\")) {
    const withoutPrefix = trimmed.slice(2).replace(/\\/g, "/");
    const [host, ...segments] = withoutPrefix.split("/");
    const encodedRest = segments
      .filter((seg) => seg.length > 0)
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    return `file://${host}/${encodedRest}`;
  }

  // Windows drive path: C:\path\to\video.mkv or C:/path/to/video.mkv
  if (/^[a-zA-Z]:[\\/]/.test(trimmed)) {
    const normalized = trimmed.replace(/\\/g, "/");
    const drive = normalized.slice(0, 2); // e.g. "C:"
    const rest = normalized.slice(2);
    const encoded = rest
      .split("/")
      .map((seg) => (seg.length > 0 ? encodeURIComponent(seg) : ""))
      .join("/");
    return `file:///${drive}${encoded.startsWith("/") ? encoded : `/${encoded}`}`;
  }

  // POSIX path
  const encoded = trimmed
    .split("/")
    .map((seg) => (seg.length > 0 ? encodeURIComponent(seg) : ""))
    .join("/");
  return `file://${encoded.startsWith("/") ? encoded : `/${encoded}`}`;
}

export function revokeVideoObjectUrl(uri?: string | null): void {
  if (!uri || !uri.startsWith("blob:")) return;
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    try {
      URL.revokeObjectURL(uri);
    } catch {
      // Ignore revoke errors
    }
  }
}

function openVideoInBrowser(): Promise<OpenVideoResult> {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return Promise.resolve({ cancelled: true });
  }

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = `video/*,${VIDEO_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(",")}`;
    let settled = false;

    const finish = (result: OpenVideoResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        finish({ cancelled: true });
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      finish({
        cancelled: false,
        name: file.name,
        uri: objectUrl,
        isObjectUrl: true,
      });
    });

    input.addEventListener("cancel", () => finish({ cancelled: true }));
    input.click();
  });
}

/**
 * Open a local video file via native OS dialog (returning normalized URI + rawPath for M3 MKV extraction),
 * or an HTML file picker Object URL in browser preview mode.
 */
export async function openVideoFile(
  deps: NativeFsDeps = {}
): Promise<OpenVideoResult> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    return openVideoInBrowser();
  }

  const runOpen = deps.openDialog ?? openDialog;
  const selected = await runOpen({
    multiple: false,
    directory: false,
    title: "Open Video File",
    filters: [
      {
        name: "Video Files",
        extensions: [...VIDEO_FILE_EXTENSIONS],
      },
    ],
  });

  if (!selected || Array.isArray(selected)) {
    return { cancelled: true };
  }

  const runResolveName = deps.resolveDisplayName ?? resolveNativeDisplayName;
  const resolvedName = selected.startsWith("content://")
    ? await runResolveName(selected)
    : null;

  return {
    cancelled: false,
    name: resolvedName || extractBaseFileName(selected),
    uri: normalizeVideoPathToUri(selected),
    rawPath: selected,
    isObjectUrl: false,
  };
}

