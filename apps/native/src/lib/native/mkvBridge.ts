import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../tauriRuntime";
import type { MediaTrackItem } from "./playerAdapter";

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

const ISO_639_2_TO_1: Record<string, string> = {
  ara: "ar",
  bul: "bg",
  ces: "cs",
  cze: "cs",
  dan: "da",
  deu: "de",
  ger: "de",
  ell: "el",
  gre: "el",
  eng: "en",
  spa: "es",
  fin: "fi",
  fra: "fr",
  fre: "fr",
  heb: "he",
  hin: "hi",
  hun: "hu",
  ind: "id",
  ita: "it",
  jpn: "ja",
  kor: "ko",
  msa: "ms",
  may: "ms",
  nld: "nl",
  dut: "nl",
  nor: "no",
  pol: "pl",
  por: "pt",
  ron: "ro",
  rum: "ro",
  rus: "ru",
  swe: "sv",
  tam: "ta",
  tha: "th",
  tur: "tr",
  ukr: "uk",
  vie: "vi",
  zho: "zh",
  chi: "zh",
};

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

export function isAndroidContentSource(
  source: string | MkvSourceDescriptor | null | undefined
): boolean {
  const resolved = resolveMkvInvokeSource(source);
  return Boolean(resolved && resolved.toLowerCase().startsWith("content://"));
}

/**
 * Returns true when running inside the Tauri native runtime and the source
 * points to a local MKV/WebM/MKA file OR any Android SAF `content://` URI
 * (Android SAF URIs often omit `.mkv` in the document ID/display name; Rust
 * checks the 4-byte EBML magic header and returns `[]` cleanly for non-MKV files).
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
    return true;
  }

  const displayName = typeof source === "string" ? null : source.name;
  return hasMkvExtension(resolved) || hasMkvExtension(displayName);
}

function normalizeLanguageCode(lang?: string | null): string | null {
  if (!lang) return null;
  const cleaned = lang.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned || cleaned === "und" || cleaned === "unknown") return null;
  const primary = cleaned.split("-")[0];
  return ISO_639_2_TO_1[primary] ?? primary;
}

function normalizeTrackTitle(label?: string | null): string | null {
  if (!label) return null;
  const stripped = label
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/\([^)]+\)/g, " ")
    .replace(/\bforced\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!stripped || /^subtitle\s*#?\d+$/i.test(stripped)) {
    return null;
  }
  return stripped;
}

function matchesTrackNumber(trackId: string, trackNumber: number): boolean {
  const trimmed = trackId.trim();
  const numStr = String(trackNumber);
  if (trimmed === numStr) return true;
  const pattern = new RegExp(`(?:^|[:#/\\-_])${numStr}$`);
  return pattern.test(trimmed);
}

/**
 * Choose the best extractable embedded MKV subtitle track to auto-load into Studio Mode:
 * 1. Match the player's currently active embedded subtitle track (by track number/ID,
 *    language+title, title, matching subtitle track index, or normalized language).
 * 2. Otherwise prefer the first extractable default non-forced track, then any default extractable track.
 * 3. Otherwise pick the first non-forced extractable track, then the first extractable track.
 * 4. Return null if no extractable text tracks exist (e.g., bitmap-only PGS/VobSub).
 */
export function selectPreferredMkvTrack(
  mkvTracks: readonly MkvSubtitleTrack[],
  activePlayerSubtitleTrack: MediaTrackItem | null | undefined = null,
  playerSubtitleTracks: readonly MediaTrackItem[] = []
): MkvSubtitleTrack | null {
  const extractable = mkvTracks.filter((track) => track.extractable);
  if (extractable.length === 0) return null;

  if (activePlayerSubtitleTrack) {
    const activeLang = normalizeLanguageCode(activePlayerSubtitleTrack.language);
    const activeTitle = normalizeTrackTitle(activePlayerSubtitleTrack.label);

    // 1a. Direct track number / ID match
    const byId = extractable.find((track) =>
      matchesTrackNumber(activePlayerSubtitleTrack.id, track.trackNumber)
    );
    if (byId) return byId;

    // 1b. Exact language + title match
    if (activeLang && activeTitle) {
      const byLangAndTitle = extractable.find(
        (track) =>
          normalizeLanguageCode(track.language) === activeLang &&
          normalizeTrackTitle(track.name) === activeTitle
      );
      if (byLangAndTitle) return byLangAndTitle;
    }

    // 1c. Normalized title match
    if (activeTitle) {
      const byTitle = extractable.find(
        (track) => normalizeTrackTitle(track.name) === activeTitle
      );
      if (byTitle) return byTitle;
    }

    // 1d. Positional index match among player subtitle tracks (when languages don't conflict)
    const activeIdx = playerSubtitleTracks.findIndex(
      (item) => item.id === activePlayerSubtitleTrack.id
    );
    if (activeIdx >= 0 && activeIdx < mkvTracks.length) {
      const positional = mkvTracks[activeIdx];
      if (positional.extractable) {
        const posLang = normalizeLanguageCode(positional.language);
        if (!activeLang || !posLang || posLang === activeLang) {
          return positional;
        }
      }
    }

    // 1e. Language-only match (preferring default non-forced, then non-forced, then any)
    if (activeLang) {
      const langMatches = extractable.filter(
        (track) => normalizeLanguageCode(track.language) === activeLang
      );
      if (langMatches.length > 0) {
        return (
          langMatches.find((t) => t.isDefault && !t.isForced) ??
          langMatches.find((t) => !t.isForced) ??
          langMatches[0]
        );
      }
    }
  }

  // 2. Default extractable track (preferring non-forced dialogue over forced-only)
  const defaultNonForced = extractable.find(
    (track) => track.isDefault && !track.isForced
  );
  if (defaultNonForced) return defaultNonForced;

  const defaultAny = extractable.find((track) => track.isDefault);
  if (defaultAny) return defaultAny;

  // 3. First non-forced extractable track, else first extractable track
  return extractable.find((track) => !track.isForced) ?? extractable[0];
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
