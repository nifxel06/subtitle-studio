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
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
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
    payload = JSON.parse(rawBodyText) as ProxyRequestPayload;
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

    const upstreamText = await upstream.text();
    const contentType =
      upstream.headers.get("content-type") || "application/json; charset=utf-8";
    const retryAfter = upstream.headers.get("retry-after");

    const responseHeaders = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "no-store",
    });
    if (retryAfter) {
      responseHeaders.set("Retry-After", retryAfter);
    }

    return new Response(upstreamText, {
      status: upstream.status,
      headers: responseHeaders,
    });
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
