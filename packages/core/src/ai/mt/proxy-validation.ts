export const ALLOWED_MT_PROXY_HOSTS = new Set<string>([
  "api-free.deepl.com",
  "api.deepl.com",
  "api.cognitive.microsofttranslator.com",
  "translation.googleapis.com",
]);

export const ALLOWED_MT_PROXY_HEADERS = new Set<string>([
  "content-type",
  "authorization",
  "x-goog-api-key",
  "ocp-apim-subscription-key",
  "ocp-apim-subscription-region",
  "accept",
]);

export const MAX_MT_PROXY_BYTES = 512 * 1024; // 512 KB
export const MT_PROXY_TIMEOUT_MS = 25_000; // 25s
export const DEFAULT_PROXY_RATE_LIMIT = 60;
export const DEFAULT_PROXY_RATE_WINDOW_MS = 60_000;

export interface ProxyUrlValidationResult {
  ok: boolean;
  url?: URL;
  error?: string;
  status?: number;
}

/**
 * Strictly validate outbound proxy target URLs against the official MT host allowlist
 * to prevent SSRF, protocol downgrade, credential smuggling, or non-standard port abuse.
 */
export function validateProxyTargetUrl(rawUrl: string): ProxyUrlValidationResult {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { ok: false, error: "Missing targetUrl.", status: 400 };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Malformed targetUrl.", status: 400 };
  }

  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "Only HTTPS target URLs are permitted.",
      status: 403,
    };
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      error: "URL credentials (userinfo) are not permitted.",
      status: 403,
    };
  }

  if (parsed.port !== "" && parsed.port !== "443") {
    return {
      ok: false,
      error: "Non-standard ports are not permitted.",
      status: 403,
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_MT_PROXY_HOSTS.has(host)) {
    return {
      ok: false,
      error: `Host "${host}" is not on the MT proxy allowlist.`,
      status: 403,
    };
  }

  return { ok: true, url: parsed };
}

/**
 * Filter incoming client headers down to the exact safe allowlist for official MT APIs.
 */
export function filterProxyHeaders(
  headers?: Record<string, string>
): Record<string, string> {
  const safe: Record<string, string> = {};
  if (!headers || typeof headers !== "object") {
    return safe;
  }

  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.trim().toLowerCase();
    if (!ALLOWED_MT_PROXY_HEADERS.has(key)) continue;
    if (typeof rawVal !== "string") continue;
    // Strip CR/LF header injection attempts
    const value = rawVal.replace(/[\r\n]/g, "").trim();
    if (value.length > 0) {
      safe[key] = value;
    }
  }

  return safe;
}

function normalizeHostForOriginCompare(
  rawHost: string | null | undefined,
  protoHint?: string | null
): string | null {
  if (!rawHost) return null;
  let host = rawHost.trim().toLowerCase();
  if (!host) return null;
  // Strip optional surrounding quotes from RFC 7239 Forwarded host="..."
  if (host.startsWith('"') && host.endsWith('"') && host.length >= 2) {
    host = host.slice(1, -1).trim();
  }
  if (!host) return null;

  const proto = protoHint?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https" && host.endsWith(":443")) {
    return host.slice(0, -4);
  }
  if (proto === "http" && host.endsWith(":80")) {
    return host.slice(0, -3);
  }
  // When proto is omitted, still strip :443 / :80 when matching standard-port origins
  if (!proto) {
    if (host.endsWith(":443")) return host.slice(0, -4);
    if (host.endsWith(":80")) return host.slice(0, -3);
  }
  return host;
}

function parseRfc7239Forwarded(
  forwardedHeader: string | null
): { host?: string; proto?: string } {
  if (!forwardedHeader) return {};
  const firstEntry = forwardedHeader.split(",")[0] ?? "";
  let host: string | undefined;
  let proto: string | undefined;

  for (const part of firstEntry.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim().toLowerCase();
    const val = part.slice(eqIdx + 1).trim();
    if (key === "host" && val) host = val;
    if (key === "proto" && val) proto = val.replace(/^"|"$/g, "");
  }
  return { host, proto };
}

/**
 * Enforce same-origin browser access on /api/mt-proxy so third-party websites
 * cannot abuse the public proxy endpoint, while cleanly handling reverse proxies
 * (Traefik, Pangolin, Caddy, Nginx, Cloud Run) that send X-Forwarded-Host or Forwarded.
 */
export function validateProxyOrigin(
  headers: Headers
): { ok: true } | { ok: false; reason: string } {
  const secFetchSite = headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return { ok: false, reason: "Cross-site proxy requests are forbidden." };
  }

  const rfcForwarded = parseRfc7239Forwarded(headers.get("forwarded"));
  const protoHint =
    headers.get("x-forwarded-proto") ?? rfcForwarded.proto ?? null;

  const candidateHosts = new Set<string>();
  const xForwardedHost = headers.get("x-forwarded-host")?.split(",")[0];
  const rawHost = headers.get("host");

  const normXfh = normalizeHostForOriginCompare(xForwardedHost, protoHint);
  const normRfcHost = normalizeHostForOriginCompare(rfcForwarded.host, protoHint);
  const normHost = normalizeHostForOriginCompare(rawHost, protoHint);

  if (normXfh) candidateHosts.add(normXfh);
  if (normRfcHost) candidateHosts.add(normRfcHost);
  // Only fall back to container Host when no proxy-forwarded host is present,
  // or include it when forwarded host matches standard multi-hop configs.
  if (candidateHosts.size === 0 && normHost) {
    candidateHosts.add(normHost);
  }

  const originHeader = headers.get("origin")?.trim();
  if (originHeader) {
    if (candidateHosts.size === 0) {
      return { ok: false, reason: "Missing host header for origin verification." };
    }
    try {
      const originUrl = new URL(originHeader);
      const originProto = originUrl.protocol.replace(/:$/, "");
      const originHost = normalizeHostForOriginCompare(
        originUrl.host,
        originProto
      );
      if (!originHost || !candidateHosts.has(originHost)) {
        return {
          ok: false,
          reason: "Foreign Origin header does not match server host.",
        };
      }
    } catch {
      return { ok: false, reason: "Malformed Origin header." };
    }
    return { ok: true };
  }

  const refererHeader = headers.get("referer")?.trim();
  if (refererHeader) {
    if (candidateHosts.size === 0) {
      return { ok: false, reason: "Missing host header for referer verification." };
    }
    try {
      const refererUrl = new URL(refererHeader);
      const refererProto = refererUrl.protocol.replace(/:$/, "");
      const refererHost = normalizeHostForOriginCompare(
        refererUrl.host,
        refererProto
      );
      if (!refererHost || !candidateHosts.has(refererHost)) {
        return {
          ok: false,
          reason: "Foreign Referer header does not match server host.",
        };
      }
    } catch {
      return { ok: false, reason: "Malformed Referer header." };
    }
  }

  return { ok: true };
}

// Lightweight in-memory per-IP sliding-window rate limiter (never logs IPs)
const rateBuckets = new Map<string, number[]>();
const MAX_RATE_BUCKET_KEYS = 2000;

export interface ProxyRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function resetProxyRateLimiter(): void {
  rateBuckets.clear();
}

export function checkProxyRateLimit(
  ip: string,
  options?: { limit?: number; windowMs?: number; nowMs?: number }
): ProxyRateLimitResult {
  const limit = Math.max(1, options?.limit ?? DEFAULT_PROXY_RATE_LIMIT);
  const windowMs = Math.max(
    1000,
    options?.windowMs ?? DEFAULT_PROXY_RATE_WINDOW_MS
  );
  const now = options?.nowMs ?? Date.now();
  const cutoff = now - windowMs;
  const key = ip.trim() || "anonymous";

  // Periodically prune stale IP keys to bound memory
  if (rateBuckets.size > MAX_RATE_BUCKET_KEYS) {
    for (const [bucketKey, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        rateBuckets.delete(bucketKey);
      } else {
        rateBuckets.set(bucketKey, fresh);
      }
    }
  }

  const existing = rateBuckets.get(key) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= limit) {
    rateBuckets.set(key, active);
    const oldest = active[0];
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.ceil(retryAfterMs / 1000),
    };
  }

  active.push(now);
  rateBuckets.set(key, active);
  return {
    allowed: true,
    remaining: Math.max(0, limit - active.length),
    retryAfterSec: 0,
  };
}
