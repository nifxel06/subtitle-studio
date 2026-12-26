import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { isTauriRuntime } from "../tauriRuntime";
import {
  pickNativeVideoDocument,
  resolveNativeDisplayName,
  type PickVideoDocumentResult,
} from "./displayControl";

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

export interface SaveBinaryResult {
  saved: boolean;
  path?: string;
  fileName?: string;
  cancelled?: boolean;
  isAndroidContentUriError?: boolean;
  error?: string;
}

export interface NativeFsDeps {
  isTauri?: () => boolean;
  openDialog?: typeof openDialog;
  saveDialog?: typeof saveDialog;
  readFile?: typeof readFile;
  writeFile?: typeof writeFile;
  writeTextFile?: typeof writeTextFile;
  resolveDisplayName?: (uri: string) => Promise<string | null>;
  pickVideoDocument?: () => Promise<PickVideoDocumentResult>;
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

export interface OpenedSubtitleFileItem {
  bytes: Uint8Array;
  fileName: string;
  filePath?: string;
}

export type OpenSubtitleFilesResult =
  | { cancelled: true }
  | { cancelled: false; files: OpenedSubtitleFileItem[] };

function openSubtitlesInBrowserMultiple(): Promise<OpenSubtitleFilesResult> {
  if (typeof document === "undefined") {
    return Promise.resolve({ cancelled: true });
  }

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = SUBTITLE_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(",");
    let settled = false;

    const finish = (result: OpenSubtitleFilesResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    input.addEventListener("change", () => {
      const selected = input.files ? Array.from(input.files) : [];
      if (selected.length === 0) {
        finish({ cancelled: true });
        return;
      }
      Promise.all(
        selected.map(async (file) => ({
          bytes: new Uint8Array(await file.arrayBuffer()),
          fileName: file.name,
        }))
      )
        .then((files) => finish({ cancelled: false, files }))
        .catch(() => finish({ cancelled: true }));
    });

    input.addEventListener("cancel", () => finish({ cancelled: true }));
    input.click();
  });
}

/**
 * Open one or more subtitle files via native multi-select OS dialog + binary readFile
 * (preserving raw bytes for encoding detection), falling back cleanly to `<input multiple>` in browser preview.
 */
export async function openSubtitleFiles(
  deps: NativeFsDeps = {}
): Promise<OpenSubtitleFilesResult> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    return openSubtitlesInBrowserMultiple();
  }

  const runOpen = deps.openDialog ?? openDialog;
  const runRead = deps.readFile ?? readFile;
  const runResolveName = deps.resolveDisplayName ?? resolveNativeDisplayName;

  const selected = await runOpen({
    multiple: true,
    directory: false,
    title: "Add Subtitle Files",
    filters: [
      {
        name: "Subtitle Files",
        extensions: [...SUBTITLE_FILE_EXTENSIONS],
      },
    ],
  });

  if (!selected) {
    return { cancelled: true };
  }

  const paths = Array.isArray(selected) ? selected : [selected];
  if (paths.length === 0) {
    return { cancelled: true };
  }

  const files: OpenedSubtitleFileItem[] = [];
  for (const filePath of paths) {
    const bytes = await runRead(filePath);
    const resolvedName = filePath.startsWith("content://")
      ? await runResolveName(filePath)
      : null;
    files.push({
      bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
      fileName: resolvedName || extractBaseFileName(filePath),
      filePath,
    });
  }

  return { cancelled: false, files };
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

function saveBinaryInBrowser(
  bytes: Uint8Array,
  suggestedFilename: string
): SaveBinaryResult {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return {
      saved: false,
      error: "Browser download API is unavailable in this environment.",
    };
  }

  const safeName = sanitizeExportFileName(suggestedFilename);
  const mimeType = safeName.toLowerCase().endsWith(".zip")
    ? "application/zip"
    : "application/octet-stream";
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = safeName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return { saved: true, cancelled: false, fileName: safeName };
  } catch (err) {
    return {
      saved: false,
      cancelled: false,
      error: err instanceof Error ? err.message : "Failed to trigger binary download.",
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Save raw binary bytes (such as batch ZIP archives) via native OS Save dialog +
 * `@tauri-apps/plugin-fs` `writeFile`, handling Android SAF `content://` save URIs
 * and falling back cleanly to a Blob download in browser preview mode.
 */
export async function saveBinaryFile(
  bytes: Uint8Array,
  suggestedFilename: string,
  filterLabel = "ZIP Archive",
  extensions: string[] = ["zip"],
  deps: NativeFsDeps = {}
): Promise<SaveBinaryResult> {
  const safeName = sanitizeExportFileName(suggestedFilename);
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    return saveBinaryInBrowser(bytes, safeName);
  }

  const runSave = deps.saveDialog ?? saveDialog;
  const runWriteFile = deps.writeFile ?? writeFile;

  const cleanExts =
    extensions.length > 0
      ? extensions.map((ext) => ext.replace(/^\./, "").toLowerCase()).filter(Boolean)
      : ["zip"];

  const targetPath = await runSave({
    title: `Save ${filterLabel}`,
    defaultPath: safeName,
    filters: [
      {
        name: filterLabel,
        extensions: cleanExts,
      },
    ],
  });

  if (!targetPath) {
    return { saved: false, cancelled: true };
  }

  try {
    await runWriteFile(targetPath, bytes);
    return {
      saved: true,
      cancelled: false,
      path: targetPath,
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
      path: targetPath,
      isAndroidContentUriError: isContentUri,
      error: isContentUri
        ? `Android storage URI write was blocked (${rawMsg}). Pick a writable folder in Downloads/Documents when saving the archive.`
        : `Failed to write binary file: ${rawMsg}`,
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

  const runResolveName = deps.resolveDisplayName ?? resolveNativeDisplayName;
  const runPickVideoDocument =
    deps.pickVideoDocument ?? pickNativeVideoDocument;

  const nativeDocPick = await runPickVideoDocument();
  if (nativeDocPick.supported) {
    if (nativeDocPick.cancelled || !nativeDocPick.uri) {
      return { cancelled: true };
    }
    const resolvedName =
      nativeDocPick.name ||
      (nativeDocPick.uri.startsWith("content://")
        ? await runResolveName(nativeDocPick.uri)
        : null);
    return {
      cancelled: false,
      name: resolvedName || extractBaseFileName(nativeDocPick.uri),
      uri: normalizeVideoPathToUri(nativeDocPick.uri),
      rawPath: nativeDocPick.uri,
      isObjectUrl: false,
    };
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

const SUBTITLE_EXT_SET = new Set<string>(SUBTITLE_FILE_EXTENSIONS);
const VIDEO_EXT_SET = new Set<string>(VIDEO_FILE_EXTENSIONS);

function extractLowerExtension(filePath: string): string {
  const base = extractBaseFileName(filePath).split(/[?#]/)[0] ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function isSupportedSubtitlePath(filePath: string): boolean {
  if (!filePath || !filePath.trim()) return false;
  return SUBTITLE_EXT_SET.has(extractLowerExtension(filePath));
}

export function isSupportedVideoPath(filePath: string): boolean {
  if (!filePath || !filePath.trim()) return false;
  return VIDEO_EXT_SET.has(extractLowerExtension(filePath));
}

export interface ClassifiedLaunchFiles {
  videoPaths: string[];
  subtitlePaths: string[];
}

export function classifyLaunchFiles(
  paths: readonly string[]
): ClassifiedLaunchFiles {
  const videoPaths: string[] = [];
  const subtitlePaths: string[] = [];
  const seen = new Set<string>();

  for (const raw of paths) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    if (isSupportedVideoPath(trimmed)) {
      videoPaths.push(trimmed);
    } else if (isSupportedSubtitlePath(trimmed)) {
      subtitlePaths.push(trimmed);
    }
  }

  return { videoPaths, subtitlePaths };
}

export interface TakeLaunchFilesDeps {
  isTauri?: () => boolean;
  invokeCommand?: <T>(command: string) => Promise<T>;
}

/**
 * Drains desktop file-association launch paths from Rust `LaunchFilesState`.
 * Returns `[]` cleanly in browser preview or on mobile/error.
 */
export async function takeLaunchFiles(
  deps: TakeLaunchFilesDeps = {}
): Promise<string[]> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) return [];

  try {
    const runInvoke =
      deps.invokeCommand ?? (<T>(cmd: string) => invoke<T>(cmd));
    const list = await runInvoke<unknown>("take_launch_files");
    if (!Array.isArray(list)) return [];
    return list.filter(
      (item): item is string =>
        typeof item === "string" && item.trim().length > 0
    );
  } catch {
    return [];
  }
}

/**
 * Reads a subtitle file directly from a known local path (used for desktop file-association launches).
 */
export async function readSubtitleFromPath(
  filePath: string,
  deps: Pick<NativeFsDeps, "isTauri" | "readFile" | "resolveDisplayName"> = {}
): Promise<OpenedSubtitleFileItem | null> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri || !filePath.trim()) return null;

  try {
    const runRead = deps.readFile ?? readFile;
    const runResolveName = deps.resolveDisplayName ?? resolveNativeDisplayName;
    const bytes = await runRead(filePath);
    const resolvedName = filePath.startsWith("content://")
      ? await runResolveName(filePath)
      : null;
    return {
      bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
      fileName: resolvedName || extractBaseFileName(filePath),
      filePath,
    };
  } catch {
    return null;
  }
}

