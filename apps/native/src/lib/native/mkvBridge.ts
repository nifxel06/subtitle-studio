import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../tauriRuntime";

export type MkvTrackFormat =
  | "srt"
  | "ass"
  | "ssa"
  | "vtt"
  | "bitmap"
  | "unsupported";

export type MkvExtractedFormat = "srt" | "ass" | "vtt";

export interface MkvSubtitleTrack {
  trackNumber: number;
  codecId: string;
  format: MkvTrackFormat;
  extractable: boolean;
  unsupportedReason?: string | null;
  language?: string | null;
  name?: string | null;
  isDefault: boolean;
  isForced: boolean;
}

export interface MkvExtractedSubtitle {
  trackNumber: number;
  codecId: string;
  format: MkvExtractedFormat;
  suggestedFilename: string;
  cueCount: number;
  content: string;
}

export interface MkvSourceDescriptor {
  uri?: string | null;
  rawPath?: string | null;
  name?: string | null;
  isObjectUrl?: boolean;
}

export interface MkvBridgeDeps {
  isTauri?: () => boolean;
  invokeFn?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

const MKV_EXTENSION_PATTERN = /\.(?:mkv|webm|mka)(?:[?#].*)?$/i;
const REMOTE_OR_BLOB_SCHEME_PATTERN =
  /^(?:https?|rtsp|rtmp|hls|mms|ftp|blob):/i;

export function resolveMkvInvokeSource(
  source: string | MkvSourceDescriptor | null | undefined
): string | null {
  if (!source) return null;
  if (typeof source === "string") {
    const trimmed = source.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  const raw = source.rawPath?.trim();
  if (raw) return raw;
  const uri = source.uri?.trim();
  return uri && uri.length > 0 ? uri : null;
}

function hasMkvExtension(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (MKV_EXTENSION_PATTERN.test(trimmed)) return true;
  try {
    const decoded = decodeURIComponent(trimmed);
    return MKV_EXTENSION_PATTERN.test(decoded);
  } catch {
    return false;
  }
}

/**
 * Returns true only when running inside the Tauri native runtime and the source
 * points to a local MKV/WebM/MKA file (including Android SAF `content://` URIs
 * whose display name ends in `.mkv`/`.webm`/`.mka`).
 */
export function canInspectMkvSource(
  source: string | MkvSourceDescriptor | null | undefined,
  deps: Pick<MkvBridgeDeps, "isTauri"> = {}
): boolean {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri || !source) return false;

  if (typeof source !== "string" && source.isObjectUrl) {
    return false;
  }

  const resolved = resolveMkvInvokeSource(source);
  if (!resolved || REMOTE_OR_BLOB_SCHEME_PATTERN.test(resolved)) {
    return false;
  }

  if (resolved.toLowerCase().startsWith("content://")) {
    const displayName = typeof source === "string" ? null : source.name;
    return hasMkvExtension(displayName) || hasMkvExtension(resolved);
  }

  const displayName = typeof source === "string" ? null : source.name;
  return hasMkvExtension(resolved) || hasMkvExtension(displayName);
}

export async function inspectMkvTracks(
  source: string | MkvSourceDescriptor,
  deps: MkvBridgeDeps = {}
): Promise<MkvSubtitleTrack[]> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    throw new Error(
      "Embedded MKV track inspection is only available in the native desktop or Android app."
    );
  }

  const resolved = resolveMkvInvokeSource(source);
  if (!resolved) {
    throw new Error("No local video source is currently loaded.");
  }

  const runInvoke = deps.invokeFn ?? invoke;
  return runInvoke<MkvSubtitleTrack[]>("mkv_inspect_tracks", {
    source: resolved,
  });
}

export async function extractMkvTrack(
  source: string | MkvSourceDescriptor,
  trackNumber: number,
  deps: MkvBridgeDeps = {}
): Promise<MkvExtractedSubtitle> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    throw new Error(
      "Embedded MKV track extraction is only available in the native desktop or Android app."
    );
  }

  const resolved = resolveMkvInvokeSource(source);
  if (!resolved) {
    throw new Error("No local video source is currently loaded.");
  }

  const runInvoke = deps.invokeFn ?? invoke;
  return runInvoke<MkvExtractedSubtitle>("mkv_extract_track", {
    source: resolved,
    trackNumber,
  });
}
