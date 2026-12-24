import { NextResponse } from "next/server";
import {
  MAX_MT_PROXY_BYTES,
  MT_PROXY_TIMEOUT_MS,
  checkProxyRateLimit,
  filterProxyHeaders,
  validateProxyOrigin,
  validateProxyTargetUrl,
} from "@/lib/ai/mt/proxy-validation";

interface ProxyRequestPayload {
  targetUrl?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

function extractClientIp(headers: Headers): string {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function isValidJsonText(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

/**
 * Stateless, zero-logging, allowlist-only CORS proxy strictly for official MT endpoints
 * that block direct browser CORS (DeepL, Azure Translator, Google Cloud Translation).
 * Enforces same-origin checks, per-IP sliding-window rate limiting, 512 KB payload cap,
 * and 25s timeout. Never logs IPs, headers, API keys, URLs, or request/response bodies.
 */
export async function POST(request: Request): Promise<Response> {
  const originCheck = validateProxyOrigin(request.headers);
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: originCheck.reason },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rateResult = checkProxyRateLimit(extractClientIp(request.headers));
  if (!rateResult.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please slow down and retry shortly." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rateResult.retryAfterSec),
        },
      }
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLen = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_MT_PROXY_BYTES) {
      return NextResponse.json(
        { error: "Payload exceeds 512 KB proxy limit." },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }
  }

  let rawBodyText: string;
  try {
    rawBodyText = await request.text();
  } catch {
    return NextResponse.json(
      { error: "Failed to read request body." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (new TextEncoder().encode(rawBodyText).byteLength > MAX_MT_PROXY_BYTES) {
    return NextResponse.json(
      { error: "Payload exceeds 512 KB proxy limit." },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  let payload: ProxyRequestPayload;
  try {
    const parsed: unknown = JSON.parse(rawBodyText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    payload = parsed as ProxyRequestPayload;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validation = validateProxyTargetUrl(payload.targetUrl ?? "");
  if (!validation.ok || !validation.url) {
    return NextResponse.json(
      { error: validation.error ?? "Disallowed proxy target." },
      { status: validation.status ?? 403, headers: NO_STORE_HEADERS }
    );
  }

  const method = (payload.method ?? "POST").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return NextResponse.json(
      { error: "Only GET and POST methods are allowed." },
      { status: 405, headers: NO_STORE_HEADERS }
    );
  }

  const safeHeaders = filterProxyHeaders(payload.headers);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MT_PROXY_TIMEOUT_MS);

  try {
    const upstream = await fetch(validation.url.toString(), {
      method,
      headers: safeHeaders,
      ...(method === "POST" && typeof payload.body === "string"
        ? { body: payload.body }
        : {}),
      redirect: "manual",
      signal: controller.signal,
    });

    const retryAfter = upstream.headers.get("retry-after");
    const responseHeaders = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    if (retryAfter) {
      responseHeaders.set("Retry-After", retryAfter);
    }

    // Reject unexpected upstream 3xx redirects cleanly so secrets are never redirected
    if (upstream.status >= 300 && upstream.status < 400) {
      return NextResponse.json(
        {
          error: `Upstream MT service returned an unexpected redirect (HTTP ${upstream.status}). Check your endpoint and region settings.`,
        },
        { status: 502, headers: responseHeaders }
      );
    }

    const upstreamText = await upstream.text();
    const isJson = isValidJsonText(upstreamText);

    if (isJson) {
      return new Response(upstreamText, {
        status: upstream.status,
        headers: responseHeaders,
      });
    }

    // Upstream returned non-JSON (e.g., HTML 502/504/429 gateway page or empty body)
    if (!upstream.ok) {
      const errorMessage =
        upstream.status === 429
          ? "Upstream MT rate limit reached (HTTP 429). Please retry shortly."
          : upstream.status === 401 || upstream.status === 403
            ? `Upstream MT rejected authentication (HTTP ${upstream.status}). Check your API key and tier.`
            : upstream.status === 404
              ? "Upstream MT endpoint not found (HTTP 404). Check your endpoint/region settings."
              : `Upstream MT returned non-JSON error (HTTP ${upstream.status}).`;

      return NextResponse.json(
        { error: errorMessage },
        { status: upstream.status, headers: responseHeaders }
      );
    }

    // Upstream returned 2xx with empty or non-JSON body (e.g., HTML maintenance page)
    return NextResponse.json(
      {
        error: `Upstream MT returned an unexpected non-JSON response (HTTP ${upstream.status}).`,
      },
      { status: 502, headers: responseHeaders }
    );
  } catch (err) {
    const isTimeout =
      (err instanceof DOMException && err.name === "AbortError") ||
      (err instanceof Error && err.name === "AbortError");
    return NextResponse.json(
      {
        error: isTimeout
          ? "Upstream MT request timed out after 25s."
          : "Upstream MT request failed.",
      },
      { status: isTimeout ? 504 : 502, headers: NO_STORE_HEADERS }
    );
  } finally {
    clearTimeout(timer);
  }
}
