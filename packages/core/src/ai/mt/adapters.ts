import {
  AiProviderError,
  type AiProviderErrorCode,
  type ConnectionTestResult,
} from "../providers";
import {
  MT_PROVIDER_META,
  mapLanguageForMtProvider,
  type MtProviderConfig,
} from "./types";
import {
  isIllegalInvocationError,
  resolveSafeFetch,
} from "../safeFetch";
import { unescapeXmlEntities } from "../../subtitles/utils";

export interface MtBatchResult {
  translations: string[];
  charactersUsed: number;
  costUsd: number;
}

export interface TranslateBatchMtOptions {
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  htmlMode?: boolean;
  /** When true (e.g., native Tauri Rust HTTP), never route through /api/mt-proxy. */
  bypassProxy?: boolean;
  onDownloadProgress?: (percent: number) => void;
}

interface ChromeTranslatorInstance {
  translate(input: string): Promise<string>;
  destroy?: () => void;
}

interface ChromeTranslatorApi {
  availability(options: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  create(options: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (monitor: EventTarget) => void;
    signal?: AbortSignal;
  }): Promise<ChromeTranslatorInstance>;
}

function getChromeTranslatorApi(): ChromeTranslatorApi | null {
  if (typeof globalThis === "undefined") return null;
  const candidate = (globalThis as unknown as { Translator?: unknown })
    .Translator;
  if (
    candidate &&
    (typeof candidate === "function" || typeof candidate === "object") &&
    typeof (candidate as ChromeTranslatorApi).create === "function" &&
    typeof (candidate as ChromeTranslatorApi).availability === "function"
  ) {
    return candidate as ChromeTranslatorApi;
  }
  return null;
}

/**
 * Returns true if the current browser exposes the on-device Chrome Built-in Translator API.
 */
export function isChromeBuiltinTranslatorAvailable(): boolean {
  return getChromeTranslatorApi() !== null;
}

interface ChromeLanguageDetectorInstance {
  detect(
    input: string
  ): Promise<Array<{ detectedLanguage: string; confidence: number }>>;
  destroy?: () => void;
}

interface ChromeLanguageDetectorApi {
  availability?: () => Promise<
    "available" | "downloadable" | "downloading" | "unavailable"
  >;
  create(options?: {
    signal?: AbortSignal;
  }): Promise<ChromeLanguageDetectorInstance>;
}

function getChromeLanguageDetectorApi(): ChromeLanguageDetectorApi | null {
  if (typeof globalThis === "undefined") return null;
  const candidate = (globalThis as unknown as { LanguageDetector?: unknown })
    .LanguageDetector;
  if (
    candidate &&
    (typeof candidate === "function" || typeof candidate === "object") &&
    typeof (candidate as ChromeLanguageDetectorApi).create === "function"
  ) {
    return candidate as ChromeLanguageDetectorApi;
  }
  return null;
}

/**
 * Returns true if the current browser exposes the on-device Chrome LanguageDetector API.
 */
export function isChromeLanguageDetectorAvailable(): boolean {
  return getChromeLanguageDetectorApi() !== null;
}

/**
 * Detect the source language of sample dialogue text on-device using Chrome's LanguageDetector API.
 * Gracefully returns `null` if unavailable or confidence is too low, and always calls `.destroy()`.
 */
export async function detectSourceLanguageOnDevice(
  sampleText: string,
  signal?: AbortSignal
): Promise<{ language: string; confidence: number } | null> {
  const cleaned = sampleText.trim();
  if (!cleaned) return null;

  const api = getChromeLanguageDetectorApi();
  if (!api) return null;

  let detector: ChromeLanguageDetectorInstance | null = null;
  try {
    if (typeof api.availability === "function") {
      const state = await api.availability();
      if (state === "unavailable") return null;
    }

    detector = await api.create({ signal });
    const results = await detector.detect(cleaned.slice(0, 4000));
    if (!Array.isArray(results) || results.length === 0) return null;

    const best = results[0];
    if (
      !best ||
      !best.detectedLanguage ||
      best.detectedLanguage === "und" ||
      typeof best.confidence !== "number" ||
      best.confidence < 0.5
    ) {
      return null;
    }

    return {
      language: best.detectedLanguage,
      confidence: Math.round(best.confidence * 1000) / 1000,
    };
  } catch {
    return null;
  } finally {
    detector?.destroy?.();
  }
}

export async function checkChromeBuiltinPairAvailability(
  sourceLang: string,
  targetLang: string
): Promise<"available" | "downloadable" | "downloading" | "unavailable"> {
  const api = getChromeTranslatorApi();
  if (!api) return "unavailable";
  if (!sourceLang || sourceLang === "auto") return "unavailable";
  try {
    const src = mapLanguageForMtProvider(sourceLang, "chrome-builtin", "source");
    const tgt = mapLanguageForMtProvider(targetLang, "chrome-builtin", "target");
    return await api.availability({ sourceLanguage: src, targetLanguage: tgt });
  } catch {
    return "unavailable";
  }
}

function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

function extractMtErrorMessage(bodyText: string, status: number): string {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string } | string;
      message?: string;
      responseDetails?: string;
    };
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (
      parsed.error &&
      typeof parsed.error === "object" &&
      typeof parsed.error.message === "string" &&
      parsed.error.message.trim()
    ) {
      return parsed.error.message.trim();
    }
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      return parsed.message.trim();
    }
    if (
      typeof parsed.responseDetails === "string" &&
      parsed.responseDetails.trim()
    ) {
      return parsed.responseDetails.trim();
    }
  } catch {
    // Non-JSON response
  }
  if (status === 404) {
    return "MT endpoint not found (HTTP 404). Verify your Base URL, endpoint tier, or Azure region.";
  }
  const snippet = bodyText.trim().slice(0, 240);
  if (snippet && !/^<!doctype html|^<html/i.test(snippet)) {
    return snippet;
  }
  return `MT request failed with HTTP ${status}`;
}

function safeParseMtJson<T>(
  rawText: string,
  status: number,
  providerLabel: string
): T {
  try {
    return JSON.parse(rawText) as T;
  } catch (err) {
    throw new AiProviderError(
      `${providerLabel} returned an unexpected non-JSON response (HTTP ${status}).`,
      {
        code: "server",
        status,
        cause: err,
      }
    );
  }
}

function classifyMtHttpError(
  status: number,
  message: string
): AiProviderErrorCode {
  const lower = message.toLowerCase();
  if (
    status === 456 ||
    status === 402 ||
    lower.includes("quota") ||
    lower.includes("limit exceeded") ||
    lower.includes("used all available free translations")
  ) {
    return "quota";
  }
  if (status === 401 || status === 403) {
    return "auth";
  }
  if (status === 429) {
    return "rate_limit";
  }
  if (status >= 500 && status <= 599) {
    return "server";
  }
  return "unknown";
}

function classifyFetchError(err: unknown): AiProviderError {
  if (err instanceof AiProviderError) return err;
  if (isIllegalInvocationError(err)) {
    throw err;
  }
  if (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  ) {
    throw err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return new AiProviderError(`Network or CORS error contacting MT API: ${msg}`, {
    code: lower.includes("cors") ? "cors" : "network",
    cause: err,
  });
}

async function performRequest(params: {
  targetUrl: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  useProxy: boolean;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}): Promise<Response> {
  const doFetch = resolveSafeFetch(params.fetchFn);
  try {
    if (params.useProxy) {
      return await doFetch("/api/mt-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: params.targetUrl,
          method: params.method,
          headers: params.headers,
          body: params.body,
        }),
        signal: params.signal,
      });
    }

    return await doFetch(params.targetUrl, {
      method: params.method,
      headers: params.headers,
      ...(params.method === "POST" && params.body !== undefined
        ? { body: params.body }
        : {}),
      signal: params.signal,
    });
  } catch (err) {
    throw classifyFetchError(err);
  }
}

function countChars(texts: string[]): number {
  return texts.reduce((sum, text) => sum + text.length, 0);
}

async function translateGoogleV2(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  config: MtProviderConfig,
  options: TranslateBatchMtOptions
): Promise<MtBatchResult> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new AiProviderError("Google Cloud Translation API key is required.", {
      code: "auth",
    });
  }

  const target = mapLanguageForMtProvider(
    targetLang,
    "google-translate",
    "target"
  );
  const source =
    sourceLang && sourceLang !== "auto"
      ? mapLanguageForMtProvider(sourceLang, "google-translate", "source")
      : undefined;
  const format = options.htmlMode !== false ? "html" : "text";

  const body: Record<string, unknown> = {
    q: texts,
    target,
    format,
  };
  if (source) {
    body.source = source;
  }

  const response = await performRequest({
    targetUrl: "https://translation.googleapis.com/language/translate/v2",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
    useProxy: options.bypassProxy ? false : Boolean(config.useProxy),
    signal: options.signal,
    fetchFn: resolveSafeFetch(options.fetchFn),
  });

  const rawText = await response.text();
  if (!response.ok) {
    const message = extractMtErrorMessage(rawText, response.status);
    throw new AiProviderError(message, {
      code: classifyMtHttpError(response.status, message),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
    });
  }

  const data = safeParseMtJson<{
    data?: { translations?: Array<{ translatedText?: string }> };
  }>(rawText, response.status, "Google Cloud Translation");
  const items = data.data?.translations ?? [];
  const translations = items.map((item) => {
    const val = item.translatedText ?? "";
    return format === "html" ? unescapeXmlEntities(val) : val;
  });

  const charactersUsed = countChars(texts);
  const costUsd = (charactersUsed / 1_000_000) * 20;
  return { translations, charactersUsed, costUsd };
}

async function translateMicrosoftV3(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  config: MtProviderConfig,
  options: TranslateBatchMtOptions
): Promise<MtBatchResult> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new AiProviderError(
      "Microsoft Azure Translator subscription key is required.",
      { code: "auth" }
    );
  }

  const to = mapLanguageForMtProvider(
    targetLang,
    "microsoft-translator",
    "target"
  );
  const from =
    sourceLang && sourceLang !== "auto"
      ? mapLanguageForMtProvider(sourceLang, "microsoft-translator", "source")
      : undefined;
  const textType = options.htmlMode !== false ? "html" : "plain";

  const params = new URLSearchParams({
    "api-version": "3.0",
    to,
    textType,
  });
  if (from) {
    params.set("from", from);
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Ocp-Apim-Subscription-Key": apiKey,
  };
  if (config.region?.trim()) {
    headers["Ocp-Apim-Subscription-Region"] = config.region.trim();
  }

  const useProxy = options.bypassProxy ? false : (config.useProxy ?? true);
  const response = await performRequest({
    targetUrl: `https://api.cognitive.microsofttranslator.com/translate?${params.toString()}`,
    method: "POST",
    headers,
    body: JSON.stringify(texts.map((text) => ({ Text: text }))),
    useProxy,
    signal: options.signal,
    fetchFn: resolveSafeFetch(options.fetchFn),
  });

  const rawText = await response.text();
  if (!response.ok) {
    const message = extractMtErrorMessage(rawText, response.status);
    throw new AiProviderError(message, {
      code: classifyMtHttpError(response.status, message),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
    });
  }

  const data = safeParseMtJson<
    Array<{
      translations?: Array<{ text?: string }>;
    }>
  >(rawText, response.status, "Microsoft Azure Translator");
  const translations = Array.isArray(data)
    ? data.map((entry) => entry.translations?.[0]?.text ?? "")
    : [];

  const charactersUsed = countChars(texts);
  const costUsd = (charactersUsed / 1_000_000) * 10;
  return { translations, charactersUsed, costUsd };
}

async function translateDeepL(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  config: MtProviderConfig,
  options: TranslateBatchMtOptions
): Promise<MtBatchResult> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new AiProviderError("DeepL API key is required.", { code: "auth" });
  }

  const isPro = config.deepLApiTier === "pro";
  const host = isPro ? "api.deepl.com" : "api-free.deepl.com";
  const target = mapLanguageForMtProvider(targetLang, "deepl", "target");
  const source =
    sourceLang && sourceLang !== "auto"
      ? mapLanguageForMtProvider(sourceLang, "deepl", "source")
      : undefined;

  const body: Record<string, unknown> = {
    text: texts,
    target_lang: target,
    tag_handling: "xml",
    ignore_tags: ["x"],
  };
  if (source) {
    body.source_lang = source;
  }

  // DeepL blocks direct browser CORS (HTTP 403) — route via /api/mt-proxy in browser unless bypassed by native HTTP
  const inBrowser = typeof window !== "undefined";
  const useProxy = options.bypassProxy
    ? false
    : inBrowser
      ? true
      : Boolean(config.useProxy);

  const response = await performRequest({
    targetUrl: `https://${host}/v2/translate`,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `DeepL-Auth-Key ${apiKey}`,
    },
    body: JSON.stringify(body),
    useProxy,
    signal: options.signal,
    fetchFn: resolveSafeFetch(options.fetchFn),
  });

  const rawText = await response.text();
  if (!response.ok) {
    const message = extractMtErrorMessage(rawText, response.status);
    throw new AiProviderError(message, {
      code: classifyMtHttpError(response.status, message),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
    });
  }

  const data = safeParseMtJson<{
    translations?: Array<{ text?: string }>;
  }>(rawText, response.status, "DeepL");
  const translations = (data.translations ?? []).map((item) => item.text ?? "");

  const charactersUsed = countChars(texts);
  const costUsd = isPro ? (charactersUsed / 1_000_000) * 25 : 0;
  return { translations, charactersUsed, costUsd };
}

function splitForMyMemoryLimit(text: string, maxBytes = 460): string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(text).byteLength <= maxBytes) {
    return [text];
  }

  const chunks: string[] = [];
  let current = "";
  for (const part of text.split(/(\s+)/)) {
    const candidate = current + part;
    if (
      current.length > 0 &&
      encoder.encode(candidate).byteLength > maxBytes
    ) {
      chunks.push(current);
      current = part;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

async function translateMyMemory(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  config: MtProviderConfig,
  options: TranslateBatchMtOptions
): Promise<MtBatchResult> {
  if (!sourceLang || sourceLang === "auto") {
    throw new AiProviderError(
      "MyMemory requires an explicit Source Language (Auto-detect is not supported by MyMemory langpair).",
      { code: "unknown" }
    );
  }

  const src = mapLanguageForMtProvider(sourceLang, "mymemory", "source");
  const tgt = mapLanguageForMtProvider(targetLang, "mymemory", "target");
  const fetchFn = resolveSafeFetch(options.fetchFn);
  const email = config.email?.trim();

  const translations: string[] = [];

  for (const text of texts) {
    if (!text.trim()) {
      translations.push("");
      continue;
    }

    const pieces = splitForMyMemoryLimit(text);
    const translatedPieces: string[] = [];

    for (const piece of pieces) {
      const params = new URLSearchParams({
        q: piece,
        langpair: `${src}|${tgt}`,
      });
      if (email) {
        params.set("de", email);
      }

      const response = await performRequest({
        targetUrl: `https://api.mymemory.translated.net/get?${params.toString()}`,
        method: "GET",
        headers: { Accept: "application/json" },
        useProxy: false,
        signal: options.signal,
        fetchFn,
      });

      const rawText = await response.text();
      if (!response.ok) {
        const message = extractMtErrorMessage(rawText, response.status);
        throw new AiProviderError(message, {
          code: classifyMtHttpError(response.status, message),
          status: response.status,
          retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
        });
      }

      const data = safeParseMtJson<{
        responseStatus?: number | string;
        responseDetails?: string;
        quotaFinished?: boolean;
        responseData?: { translatedText?: string };
      }>(rawText, response.status, "MyMemory");

      const innerStatus = Number(data.responseStatus ?? 200);
      const details = String(data.responseDetails ?? "");
      const outText = data.responseData?.translatedText ?? "";
      const quotaExceeded =
        data.quotaFinished === true ||
        innerStatus === 429 ||
        /MYMEMORY WARNING|USED ALL AVAILABLE FREE TRANSLATIONS|QUOTA/i.test(
          details
        ) ||
        /MYMEMORY WARNING|USED ALL AVAILABLE FREE TRANSLATIONS/i.test(outText);

      if (quotaExceeded) {
        throw new AiProviderError(
          details ||
            "MyMemory free daily quota reached. Add an optional email or switch providers.",
          { code: "quota", status: 429 }
        );
      }

      if (innerStatus >= 400) {
        throw new AiProviderError(
          details || `MyMemory error (status ${innerStatus}).`,
          {
            code: classifyMtHttpError(innerStatus, details),
            status: innerStatus,
          }
        );
      }

      translatedPieces.push(unescapeXmlEntities(outText));
    }

    translations.push(translatedPieces.join(""));
  }

  return {
    translations,
    charactersUsed: countChars(texts),
    costUsd: 0,
  };
}

async function translateLibreTranslate(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  config: MtProviderConfig,
  options: TranslateBatchMtOptions
): Promise<MtBatchResult> {
  const baseUrl = (config.baseUrl?.trim() || "http://localhost:5000").replace(
    /\/+$/,
    ""
  );
  const source =
    sourceLang && sourceLang !== "auto"
      ? mapLanguageForMtProvider(sourceLang, "libretranslate", "source")
      : "auto";
  const target = mapLanguageForMtProvider(
    targetLang,
    "libretranslate",
    "target"
  );
  const fetchFn = resolveSafeFetch(options.fetchFn);

  const translations: string[] = [];

  for (const text of texts) {
    if (!text.trim()) {
      translations.push("");
      continue;
    }

    const payload: Record<string, unknown> = {
      q: text,
      source,
      target,
      format: "text",
    };
    if (config.apiKey?.trim()) {
      payload.api_key = config.apiKey.trim();
    }

    const response = await performRequest({
      targetUrl: `${baseUrl}/translate`,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      useProxy: false,
      signal: options.signal,
      fetchFn,
    });

    const rawText = await response.text();
    if (!response.ok) {
      const message = extractMtErrorMessage(rawText, response.status);
      throw new AiProviderError(message, {
        code: classifyMtHttpError(response.status, message),
        status: response.status,
        retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
      });
    }

    const data = safeParseMtJson<{ translatedText?: string }>(
      rawText,
      response.status,
      "LibreTranslate"
    );
    translations.push(data.translatedText ?? "");
  }

  return {
    translations,
    charactersUsed: countChars(texts),
    costUsd: 0,
  };
}

async function translateChromeBuiltin(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  options: TranslateBatchMtOptions
): Promise<MtBatchResult> {
  const api = getChromeTranslatorApi();
  if (!api) {
    throw new AiProviderError(
      "Chrome Built-in Translator API is not available on this browser/device. Use Chrome 138+ desktop or switch to another MT provider.",
      { code: "unknown" }
    );
  }

  if (!sourceLang || sourceLang === "auto") {
    throw new AiProviderError(
      "Chrome Built-in Translator requires an explicit Source Language.",
      { code: "unknown" }
    );
  }

  const src = mapLanguageForMtProvider(sourceLang, "chrome-builtin", "source");
  const tgt = mapLanguageForMtProvider(targetLang, "chrome-builtin", "target");

  const availability = await api.availability({
    sourceLanguage: src,
    targetLanguage: tgt,
  });

  if (availability === "unavailable") {
    throw new AiProviderError(
      `Chrome Built-in Translator does not support the language pair "${src} -> ${tgt}" on this device.`,
      { code: "unknown" }
    );
  }

  const translator = await api.create({
    sourceLanguage: src,
    targetLanguage: tgt,
    signal: options.signal,
    monitor(monitor) {
      monitor.addEventListener("downloadprogress", (ev) => {
        const progressEvent = ev as Event & { loaded?: number };
        if (typeof progressEvent.loaded === "number") {
          options.onDownloadProgress?.(Math.round(progressEvent.loaded * 100));
        }
      });
    },
  });

  try {
    const translations: string[] = [];
    for (const text of texts) {
      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      if (!text.trim()) {
        translations.push("");
        continue;
      }
      translations.push(await translator.translate(text));
    }
    return {
      translations,
      charactersUsed: countChars(texts),
      costUsd: 0,
    };
  } finally {
    translator.destroy?.();
  }
}

/**
 * Translate a batch of strings using the selected Machine Translation (MT) provider.
 */
export async function translateBatchWithMt(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  config: MtProviderConfig,
  options: TranslateBatchMtOptions = {}
): Promise<MtBatchResult> {
  if (texts.length === 0) {
    return { translations: [], charactersUsed: 0, costUsd: 0 };
  }

  switch (config.provider) {
    case "google-translate":
      return translateGoogleV2(texts, sourceLang, targetLang, config, options);
    case "microsoft-translator":
      return translateMicrosoftV3(
        texts,
        sourceLang,
        targetLang,
        config,
        options
      );
    case "deepl":
      return translateDeepL(texts, sourceLang, targetLang, config, options);
    case "mymemory":
      return translateMyMemory(texts, sourceLang, targetLang, config, options);
    case "libretranslate":
      return translateLibreTranslate(
        texts,
        sourceLang,
        targetLang,
        config,
        options
      );
    case "chrome-builtin":
      return translateChromeBuiltin(texts, sourceLang, targetLang, options);
    default: {
      const exhaustive: never = config.provider;
      throw new AiProviderError(
        `Unsupported MT provider: ${String(exhaustive)}`,
        { code: "unknown" }
      );
    }
  }
}

/**
 * Run a lightweight 1-phrase probe against the configured MT provider.
 */
export async function testMtConnection(
  config: MtProviderConfig,
  sourceLang = "en",
  targetLang = "es",
  signal?: AbortSignal,
  options?: { fetchFn?: typeof fetch; bypassProxy?: boolean }
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  const meta = MT_PROVIDER_META[config.provider];

  try {
    const res = await translateBatchWithMt(
      ["Hello world"],
      sourceLang === "auto" ? "en" : sourceLang,
      targetLang === "en" ? "es" : targetLang,
      config,
      {
        signal,
        htmlMode: meta.supportsHtmlTagHandling,
        fetchFn: options?.fetchFn,
        bypassProxy: options?.bypassProxy,
      }
    );
    const sample = res.translations[0] || "(empty)";
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      message: `Connected to ${meta.label} — probe: "${sample}"`,
    };
  } catch (err) {
    const providerErr =
      err instanceof AiProviderError
        ? err
        : new AiProviderError(
            err instanceof Error ? err.message : String(err),
            { code: "unknown" }
          );
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      message: providerErr.message,
      errorCode: providerErr.code,
    };
  }
}
