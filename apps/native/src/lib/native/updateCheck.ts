import { isTauriRuntime } from "../tauriRuntime";
import { createNativeFetch } from "./nativeHttp";

export const LATEST_RELEASE_API_URL =
  "https://api.github.com/repos/nifxel06/subtitle-studio/releases/latest";

export const TRUSTED_RELEASE_URL_PREFIX =
  "https://github.com/nifxel06/subtitle-studio/releases/";

export const DEFAULT_RELEASES_PAGE_URL =
  "https://github.com/nifxel06/subtitle-studio/releases/latest";

const UPDATE_CHECK_TIMEOUT_MS = 8_000;

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  normalized: string;
}

export type AppUpdateCheckResult =
  | {
      status: "up-to-date";
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
    }
  | {
      status: "update-available";
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
      publishedAt: string | null;
    }
  | {
      status: "error";
      message: string;
    };

const SEMVER_RE =
  /^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Parse a SemVer 2.0.0 version string (optionally `v`-prefixed, with optional pre-release/build metadata).
 * Returns `null` for malformed inputs.
 */
export function parseSemver(version: string): ParsedSemver | null {
  if (typeof version !== "string") return null;
  const trimmed = version.trim();
  if (!trimmed) return null;

  const match = SEMVER_RE.exec(trimmed);
  if (!match) return null;

  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }

  const prerelease = match[4] ? match[4].split(".") : [];
  const normalized =
    prerelease.length > 0
      ? `${major}.${minor}.${patch}-${prerelease.join(".")}`
      : `${major}.${minor}.${patch}`;

  return { major, minor, patch, prerelease, normalized };
}

function comparePrereleaseIdentifier(a: string, b: string): number {
  const aIsNum = /^\d+$/.test(a);
  const bIsNum = /^\d+$/.test(b);

  if (aIsNum && bIsNum) {
    const aNum = Number.parseInt(a, 10);
    const bNum = Number.parseInt(b, 10);
    if (aNum === bNum) return 0;
    return aNum > bNum ? 1 : -1;
  }

  // SemVer 2.0.0: numeric identifiers always have lower precedence than non-numeric
  if (aIsNum && !bIsNum) return -1;
  if (!aIsNum && bIsNum) return 1;

  if (a === b) return 0;
  return a > b ? 1 : -1;
}

/**
 * Compare two SemVer strings according to SemVer 2.0.0 precedence:
 * - Returns `1` if `a > b`
 * - Returns `-1` if `a < b`
 * - Returns `0` if `a == b`
 * - Returns `null` if either version string is malformed
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  const aHasPre = pa.prerelease.length > 0;
  const bHasPre = pb.prerelease.length > 0;

  if (!aHasPre && !bHasPre) return 0;
  if (!aHasPre && bHasPre) return 1;
  if (aHasPre && !bHasPre) return -1;

  const maxLen = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < maxLen; i += 1) {
    const idA = pa.prerelease[i];
    const idB = pb.prerelease[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    const diff = comparePrereleaseIdentifier(idA, idB);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }

  return 0;
}

/**
 * Validate that a release URL points strictly to Subtitle Studio's official GitHub Releases path.
 */
export function isTrustedReleaseUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith(TRUSTED_RELEASE_URL_PREFIX)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "github.com" &&
      parsed.pathname.startsWith("/nifxel06/subtitle-studio/releases/")
    );
  } catch {
    return false;
  }
}

interface GitHubLatestReleasePayload {
  tag_name?: unknown;
  html_url?: unknown;
  published_at?: unknown;
}

/**
 * Strictly opt-in manual update check against GitHub's latest release API.
 * Never invoked automatically on startup. Uses Tauri's Rust-TLS HTTP plugin in native
 * runtime (or browser `fetch` in preview) with an 8-second abort timeout.
 */
export async function checkForAppUpdate(
  currentVersion: string,
  fetchImpl?: typeof fetch
): Promise<AppUpdateCheckResult> {
  const parsedCurrent = parseSemver(currentVersion);
  if (!parsedCurrent) {
    return {
      status: "error",
      message: `Invalid current app version: "${currentVersion}".`,
    };
  }

  const doFetch = fetchImpl ?? createNativeFetch();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (!fetchImpl && isTauriRuntime()) {
    headers["User-Agent"] = `SubtitleStudio-Native/${parsedCurrent.normalized}`;
  }

  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), UPDATE_CHECK_TIMEOUT_MS)
    : null;

  try {
    const response = await doFetch(LATEST_RELEASE_API_URL, {
      method: "GET",
      headers,
      signal: controller?.signal,
    });

    if (response.status === 403 || response.status === 429) {
      return {
        status: "error",
        message:
          "GitHub API rate limit reached. Try again later or open Releases directly.",
      };
    }

    if (response.status === 404) {
      return {
        status: "error",
        message: "No published GitHub Release was found yet.",
      };
    }

    if (!response.ok) {
      return {
        status: "error",
        message: `Update check failed (HTTP ${response.status}).`,
      };
    }

    let payload: GitHubLatestReleasePayload;
    try {
      payload = (await response.json()) as GitHubLatestReleasePayload;
    } catch {
      return {
        status: "error",
        message: "Received an unreadable response from GitHub Releases.",
      };
    }

    const rawTag =
      typeof payload?.tag_name === "string" ? payload.tag_name.trim() : "";
    const parsedLatest = parseSemver(rawTag);
    if (!parsedLatest) {
      return {
        status: "error",
        message: "Latest GitHub Release tag could not be parsed as a version.",
      };
    }

    if (!isTrustedReleaseUrl(payload?.html_url)) {
      return {
        status: "error",
        message:
          "Blocked an untrusted release URL returned by the update endpoint.",
      };
    }

    const releaseUrl = payload.html_url.trim();
    const publishedAt =
      typeof payload.published_at === "string" &&
      payload.published_at.trim().length > 0
        ? payload.published_at.trim()
        : null;

    const cmp = compareSemver(parsedLatest.normalized, parsedCurrent.normalized);
    if (cmp !== null && cmp > 0) {
      return {
        status: "update-available",
        currentVersion: parsedCurrent.normalized,
        latestVersion: parsedLatest.normalized,
        releaseUrl,
        publishedAt,
      };
    }

    return {
      status: "up-to-date",
      currentVersion: parsedCurrent.normalized,
      latestVersion: parsedLatest.normalized,
      releaseUrl,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        status: "error",
        message: "Update check timed out after 8 seconds. Check your connection.",
      };
    }
    return {
      status: "error",
      message:
        err instanceof Error && err.message.trim()
          ? `Could not reach GitHub Releases (${err.message.trim()}).`
          : "Could not reach GitHub Releases. Check your internet connection.",
    };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}
