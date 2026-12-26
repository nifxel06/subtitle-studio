import { fetch as tauriPluginFetch } from "@tauri-apps/plugin-http";
import {
  callProvider,
  compareEnginesOnSample,
  fetchProviderModels,
  polishTranslatedDocument,
  testMtConnection,
  testProviderConnection,
  translateBatchWithMt,
  translateDocument,
  translateDocumentWithMt,
  type AiCompletionResult,
  type AiMessage,
  type CallProviderOptions,
  type CompareEnginesParams,
  type CompareEnginesResult,
  type ConnectionTestResult,
  type MtBatchResult,
  type MtProviderConfig,
  type PolishTranslatedDocumentParams,
  type PolishTranslatedDocumentResult,
  type ProviderConfig,
  type ProviderModelInfo,
  type TranslateBatchMtOptions,
  type TranslateDocumentParams,
  type TranslateDocumentResult,
  type TranslateDocumentWithMtParams,
  type TranslateDocumentWithMtResult,
} from "@subtitle-studio/core/ai";
import { isTauriRuntime } from "../tauriRuntime";

export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";

export interface LocalAiServerPreset {
  id: "ollama" | "lmstudio" | "llamacpp" | "jan" | "vllm" | "lan";
  label: string;
  baseUrl: string;
  defaultModel: string;
  hint: string;
}

export const LOCAL_AI_PRESETS: readonly LocalAiServerPreset[] = [
  {
    id: "ollama",
    label: "Ollama",
    baseUrl: "http://127.0.0.1:11434",
    defaultModel: "qwen3:14b",
    hint: "Desktop Ollama (or self-hosted HTTPS)",
  },
  {
    id: "lmstudio",
    label: "LM Studio",
    baseUrl: "http://127.0.0.1:1234",
    defaultModel: "local-model",
    hint: "LM Studio local server (Windows / Linux / macOS)",
  },
  {
    id: "llamacpp",
    label: "llama.cpp / Termux",
    baseUrl: "http://127.0.0.1:8080",
    defaultModel: "local-model",
    hint: "llama-server on PC or on-device Android (Termux)",
  },
  {
    id: "jan",
    label: "Jan / LocalAI",
    baseUrl: "http://127.0.0.1:1337",
    defaultModel: "local-model",
    hint: "Jan desktop app or LocalAI OpenAI server",
  },
  {
    id: "vllm",
    label: "vLLM / Custom",
    baseUrl: "http://127.0.0.1:8000",
    defaultModel: "local-model",
    hint: "Self-hosted vLLM, TabbyAPI, or KoboldCpp",
  },
  {
    id: "lan",
    label: "PC over Wi-Fi",
    baseUrl: "http://192.168.1.50:11434",
    defaultModel: "qwen3:14b",
    hint: "Connect Android tablet/phone to PC on LAN",
  },
];

export interface NativeHttpDeps {
  isTauri?: () => boolean;
  tauriFetch?: typeof fetch;
  browserFetch?: typeof fetch;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes?: number;
  parameterSize?: string;
  quantizationLevel?: string;
  family?: string;
}

export interface OllamaModelsResult {
  ok: boolean;
  baseUrl: string;
  models: OllamaModelInfo[];
  latencyMs: number;
  protocol?: "ollama" | "openai";
  error?: string;
}

/**
 * Normalize a Local AI server URL (Ollama `:11434`, LM Studio `:1234`, llama.cpp `:8080`,
 * Jan `:1337`, vLLM `:8000`, LAN IP, or remote HTTPS) into its root base origin/path without
 * trailing slashes, `/v1`, or `/api/tags`.
 */
export function normalizeOllamaBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return DEFAULT_OLLAMA_BASE_URL;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    const isLocalHost =
      /^(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(?::\d+)?(?:\/|$)/i.test(
        candidate
      );
    candidate = `${isLocalHost ? "http" : "https"}://${candidate}`;
  }

  return candidate
    .replace(/\/+$/, "")
    .replace(/\/api\/tags$/i, "")
    .replace(/\/v1\/chat\/completions$/i, "")
    .replace(/\/v1\/models$/i, "")
    .replace(/\/v1$/i, "");
}

/**
 * Derive the OpenAI-compatible `/v1` endpoint for any Local AI server (Ollama, LM Studio,
 * llama.cpp, Jan, LocalAI, vLLM, Termux) so it runs seamlessly through @subtitle-studio/core.
 */
export function buildOllamaOpenAiBaseUrl(rawUrl: string): string {
  return `${normalizeOllamaBaseUrl(rawUrl)}/v1`;
}

/**
 * Build a safe `fetch` transport backed by `@tauri-apps/plugin-http` (Rust `reqwest` + `rustls-tls`)
 * when running inside Tauri, falling back cleanly to `globalThis.fetch` in browser preview.
 */
export function createNativeFetch(deps: NativeHttpDeps = {}): typeof fetch {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (inTauri) {
    const rustFetch =
      deps.tauriFetch ?? (tauriPluginFetch as unknown as typeof fetch);
    return (input: RequestInfo | URL, init?: RequestInit) =>
      rustFetch(input, init);
  }
  const webFetch = deps.browserFetch;
  if (webFetch) {
    return (input: RequestInfo | URL, init?: RequestInit) =>
      webFetch(input, init);
  }
  return (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init);
}

async function queryOllamaTagsEndpoint(
  baseUrl: string,
  headers: Record<string, string>,
  doFetch: typeof fetch,
  signal?: AbortSignal
): Promise<{ ok: boolean; models: OllamaModelInfo[]; error?: string }> {
  const response = await doFetch(`${baseUrl}/api/tags`, {
    method: "GET",
    headers,
    signal,
  });
  const rawText = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      models: [],
      error: `HTTP ${response.status}${rawText ? `: ${rawText.slice(0, 140)}` : ""}`,
    };
  }
  const parsed = JSON.parse(rawText) as {
    models?: Array<{
      name?: string;
      model?: string;
      size?: number;
      details?: {
        parameter_size?: string;
        quantization_level?: string;
        family?: string;
      };
    }>;
  };
  if (!Array.isArray(parsed.models)) {
    return { ok: false, models: [], error: "Not an Ollama /api/tags response." };
  }
  const models: OllamaModelInfo[] = parsed.models
    .map((item) => {
      const name = (item.name || item.model || "").trim();
      if (!name) return null;
      return {
        name,
        ...(typeof item.size === "number" ? { sizeBytes: item.size } : {}),
        ...(item.details?.parameter_size
          ? { parameterSize: item.details.parameter_size }
          : {}),
        ...(item.details?.quantization_level
          ? { quantizationLevel: item.details.quantization_level }
          : {}),
        ...(item.details?.family ? { family: item.details.family } : {}),
      };
    })
    .filter((m): m is OllamaModelInfo => m !== null);
  return { ok: true, models };
}

async function queryOpenAiModelsEndpoint(
  baseUrl: string,
  headers: Record<string, string>,
  doFetch: typeof fetch,
  signal?: AbortSignal
): Promise<{ ok: boolean; models: OllamaModelInfo[]; error?: string }> {
  const response = await doFetch(`${baseUrl}/v1/models`, {
    method: "GET",
    headers,
    signal,
  });
  const rawText = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      models: [],
      error: `HTTP ${response.status}${rawText ? `: ${rawText.slice(0, 140)}` : ""}`,
    };
  }
  const parsed = JSON.parse(rawText) as {
    data?: Array<{ id?: string; owned_by?: string }>;
    models?: Array<{ name?: string; id?: string }>;
  };
  const list = Array.isArray(parsed.data)
    ? parsed.data.map((m) => ({
        name: (m.id ?? "").trim(),
        ...(m.owned_by ? { family: m.owned_by } : {}),
      }))
    : Array.isArray(parsed.models)
      ? parsed.models.map((m) => ({
          name: (m.name || m.id || "").trim(),
        }))
      : null;
  if (!list) {
    return { ok: false, models: [], error: "Not an OpenAI /v1/models response." };
  }
  return {
    ok: true,
    models: list.filter((m) => m.name.length > 0),
  };
}

/**
 * Universal Local AI model discovery: works across Ollama (`/api/tags`),
 * LM Studio, llama.cpp (`llama-server`), Jan, LocalAI, vLLM, and Termux (`/v1/models`)
 * over direct CORS-free native HTTP with optional Bearer token authentication.
 */
export async function fetchLocalAiModels(
  rawBaseUrl: string,
  options: {
    apiKey?: string;
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
    deps?: NativeHttpDeps;
  } = {}
): Promise<OllamaModelsResult> {
  const startedAt = Date.now();
  const baseUrl = normalizeOllamaBaseUrl(rawBaseUrl);
  const doFetch = options.fetchFn ?? createNativeFetch(options.deps);
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.apiKey?.trim()
      ? { Authorization: `Bearer ${options.apiKey.trim()}` }
      : {}),
  };

  const preferOllamaFirst =
    /:11434(?:\/|$)/i.test(baseUrl) || /ollama/i.test(baseUrl);

  const attemptOrder: Array<"ollama" | "openai"> = preferOllamaFirst
    ? ["ollama", "openai"]
    : ["openai", "ollama"];

  let lastError = "Could not reach Local AI server.";

  for (const proto of attemptOrder) {
    try {
      const res =
        proto === "ollama"
          ? await queryOllamaTagsEndpoint(baseUrl, headers, doFetch, options.signal)
          : await queryOpenAiModelsEndpoint(baseUrl, headers, doFetch, options.signal);
      if (res.ok) {
        return {
          ok: true,
          baseUrl,
          models: res.models,
          protocol: proto,
          latencyMs: Date.now() - startedAt,
        };
      }
      if (res.error) lastError = res.error;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ok: false,
    baseUrl,
    models: [],
    latencyMs: Date.now() - startedAt,
    error: lastError,
  };
}

/**
 * Backward-compatible alias for fetching models from an Ollama or OpenAI-compatible Local AI server.
 */
export async function fetchOllamaModels(
  rawBaseUrl: string,
  options: {
    apiKey?: string;
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
    deps?: NativeHttpDeps;
  } = {}
): Promise<OllamaModelsResult> {
  return fetchLocalAiModels(rawBaseUrl, options);
}

export function callProviderDirect(
  config: ProviderConfig,
  messages: AiMessage[],
  options: Omit<CallProviderOptions, "fetchFn"> = {},
  deps: NativeHttpDeps = {}
): Promise<AiCompletionResult> {
  const fetchFn = createNativeFetch(deps);
  return callProvider(config, messages, { ...options, fetchFn });
}

export function testProviderDirect(
  config: ProviderConfig,
  signal?: AbortSignal,
  deps: NativeHttpDeps = {}
): Promise<ConnectionTestResult> {
  const fetchFn = createNativeFetch(deps);
  return testProviderConnection(config, signal, fetchFn);
}

export function fetchProviderModelsDirect(
  config: ProviderConfig,
  signal?: AbortSignal,
  deps: NativeHttpDeps = {}
): Promise<ProviderModelInfo[]> {
  const fetchFn = createNativeFetch(deps);
  return fetchProviderModels(config, signal, fetchFn);
}

export function translateDocumentDirect(
  params: Omit<TranslateDocumentParams, "callFn">,
  deps: NativeHttpDeps = {}
): Promise<TranslateDocumentResult> {
  const fetchFn = createNativeFetch(deps);
  return translateDocument({
    ...params,
    callFn: (cfg, messages, opts) =>
      callProvider(cfg, messages, { ...opts, fetchFn }),
  });
}

/**
 * Execute direct MT translation with `useProxy: false` and `bypassProxy: true` so
 * the native app NEVER touches `/api/mt-proxy`.
 */
export function translateBatchWithMtDirect(
  texts: string[],
  sourceLang: string,
  targetLang: string,
  config: MtProviderConfig,
  options: Omit<TranslateBatchMtOptions, "fetchFn" | "bypassProxy"> = {},
  deps: NativeHttpDeps = {}
): Promise<MtBatchResult> {
  const fetchFn = createNativeFetch(deps);
  return translateBatchWithMt(
    texts,
    sourceLang,
    targetLang,
    { ...config, useProxy: false },
    { ...options, fetchFn, bypassProxy: true }
  );
}

export function translateDocumentWithMtDirect(
  params: Omit<TranslateDocumentWithMtParams, "fetchFn" | "bypassProxy">,
  deps: NativeHttpDeps = {}
): Promise<TranslateDocumentWithMtResult> {
  const fetchFn = createNativeFetch(deps);
  return translateDocumentWithMt({
    ...params,
    config: { ...params.config, useProxy: false },
    fetchFn,
    bypassProxy: true,
  });
}

export function testMtDirect(
  config: MtProviderConfig,
  sourceLang = "en",
  targetLang = "es",
  signal?: AbortSignal,
  deps: NativeHttpDeps = {}
): Promise<ConnectionTestResult> {
  const fetchFn = createNativeFetch(deps);
  return testMtConnection(
    { ...config, useProxy: false },
    sourceLang,
    targetLang,
    signal,
    { fetchFn, bypassProxy: true }
  );
}

export function polishTranslatedDocumentDirect(
  params: Omit<PolishTranslatedDocumentParams, "callFn" | "translateBatchFn">,
  deps: NativeHttpDeps = {}
): Promise<PolishTranslatedDocumentResult> {
  const fetchFn = createNativeFetch(deps);
  return polishTranslatedDocument({
    ...params,
    ...(params.mtConfig
      ? { mtConfig: { ...params.mtConfig, useProxy: false } }
      : {}),
    callFn: (cfg, messages, opts) =>
      callProvider(cfg, messages, { ...opts, fetchFn }),
    translateBatchFn: (texts, src, trg, cfg, opts) =>
      translateBatchWithMt(
        texts,
        src,
        trg,
        { ...cfg, useProxy: false },
        { ...opts, fetchFn, bypassProxy: true }
      ),
  });
}

export function compareEnginesOnSampleDirect(
  params: Omit<CompareEnginesParams, "callFn" | "translateBatchFn" | "fetchFn">,
  deps: NativeHttpDeps = {}
): Promise<CompareEnginesResult> {
  const fetchFn = createNativeFetch(deps);
  return compareEnginesOnSample({
    ...params,
    mtConfig: { ...params.mtConfig, useProxy: false },
    fetchFn,
    callFn: (cfg, messages, opts) =>
      callProvider(cfg, messages, { ...opts, fetchFn }),
    translateBatchFn: (texts, src, trg, cfg, opts) =>
      translateBatchWithMt(
        texts,
        src,
        trg,
        { ...cfg, useProxy: false },
        { ...opts, fetchFn, bypassProxy: true }
      ),
  });
}
