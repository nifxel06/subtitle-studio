import {
  AiProviderError,
  PROVIDER_DEFAULTS,
  type AiCompletionResult,
  type AiMessage,
  type AiProviderErrorCode,
  type ProviderConfig,
  type ProviderModelInfo,
} from "./types";
import {
  isIllegalInvocationError,
  resolveSafeFetch,
} from "../safeFetch";

export interface CallProviderOptions {
  jsonMode?: boolean;
  temperature?: number;
  signal?: AbortSignal;
  maxTokens?: number;
  fetchFn?: typeof fetch;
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

function extractErrorMessage(bodyText: string, status: number): string {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string } | string;
      message?: string;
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
  } catch {
    // Non-JSON body
  }
  if (status === 404) {
    return "Model or endpoint not found (HTTP 404). Verify your Model ID and Base URL.";
  }
  const compact = bodyText.trim().slice(0, 240);
  if (compact && !/^<!doctype html|^<html/i.test(compact)) {
    return compact;
  }
  return `Provider request failed with HTTP ${status}`;
}

function classifyHttpError(
  status: number,
  message: string
): AiProviderErrorCode {
  const lower = message.toLowerCase();
  if (status === 402 || lower.includes("insufficient_quota") || lower.includes("quota exceeded") || lower.includes("credit balance")) {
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

function classifyFetchException(err: unknown): AiProviderError {
  if (err instanceof AiProviderError) {
    return err;
  }
  if (isIllegalInvocationError(err)) {
    throw err;
  }
  if (err instanceof DOMException && err.name === "AbortError") {
    throw err;
  }
  if (err instanceof Error && err.name === "AbortError") {
    throw err;
  }

  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  const isOffline =
    typeof navigator !== "undefined" && navigator.onLine === false;

  if (isOffline) {
    return new AiProviderError("Network unavailable (browser appears offline).", {
      code: "network",
      cause: err,
    });
  }

  if (
    lower.includes("cors") ||
    lower.includes("failed to fetch") ||
    lower.includes("load failed") ||
    lower.includes("networkerror")
  ) {
    return new AiProviderError(
      `Network or CORS error contacting provider: ${message}`,
      {
        code: lower.includes("cors") ? "cors" : "network",
        cause: err,
      }
    );
  }

  return new AiProviderError(message || "Unknown provider request error", {
    code: "unknown",
    cause: err,
  });
}

function buildOpenAiCompatibleUrl(config: ProviderConfig, suffix: string): string {
  const rawBase =
    config.baseUrl?.trim() || PROVIDER_DEFAULTS[config.provider].defaultBaseUrl;
  const cleaned = rawBase.replace(/\/+$/, "");
  if (cleaned.endsWith(suffix)) {
    return cleaned;
  }
  return `${cleaned}${suffix}`;
}

function getBrowserReferer(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "https://subtitle-studio.local";
}

const OPENAI_REASONING_MODEL_RE = /^(?:openai\/)?(?:gpt-6|gpt-5|o1|o3|o4)\b/i;
const GEMINI_THINKING_MODEL_RE = /^(?:google\/)?(?:gemini-helium|gemini-4-|gemini-3\.)/i;
const GEMINI_NO_TEMPERATURE_RE = /^(?:google\/)?(?:gemini-helium|gemini-4-)/i;
const CLAUDE_ADAPTIVE_THINKING_RE = /^claude-(?:haiku|sonnet|opus|fable|mythos)-(?:5|4)/i;

async function callOpenAiCompatible(
  config: ProviderConfig,
  messages: AiMessage[],
  options: CallProviderOptions
): Promise<AiCompletionResult> {
  const url =
    config.provider === "openrouter"
      ? "https://openrouter.ai/api/v1/chat/completions"
      : buildOpenAiCompatibleUrl(config, "/chat/completions");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  if (config.provider === "openrouter") {
    headers["HTTP-Referer"] = getBrowserReferer();
    headers["X-Title"] = "Subtitle Studio";
  }

  const isOpenAiReasoning =
    (config.provider === "openai" || config.provider === "openrouter") &&
    OPENAI_REASONING_MODEL_RE.test(config.model);
  const isOpenRouterGeminiThinking =
    config.provider === "openrouter" &&
    GEMINI_THINKING_MODEL_RE.test(config.model);

  const body: Record<string, unknown> = {
    model: config.model,
    messages,
  };

  if (!isOpenAiReasoning && !GEMINI_NO_TEMPERATURE_RE.test(config.model)) {
    body.temperature = options.temperature ?? 0.2;
  }

  if (isOpenRouterGeminiThinking) {
    body.reasoning = {
      effort: config.geminiThinkingLevel ?? "low",
    };
  }

  if (options.jsonMode) {
    body.response_format = { type: "json_object" };
  }
  if (options.maxTokens !== undefined) {
    if (isOpenAiReasoning && config.provider === "openai") {
      body.max_completion_tokens = options.maxTokens;
    } else {
      body.max_tokens = options.maxTokens;
    }
  }

  const doFetch = resolveSafeFetch(options.fetchFn);
  let response: Response;
  try {
    response = await doFetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch (err) {
    throw classifyFetchException(err);
  }

  const rawText = await response.text();
  if (!response.ok) {
    const message = extractErrorMessage(rawText, response.status);
    throw new AiProviderError(message, {
      code: classifyHttpError(response.status, message),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
    });
  }

  let data: {
    choices?: Array<{ message?: { content?: string | null } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  try {
    data = JSON.parse(rawText);
  } catch (err) {
    throw new AiProviderError("Provider returned malformed JSON response.", {
      code: "server",
      status: response.status,
      cause: err,
    });
  }

  const content = data.choices?.[0]?.message?.content ?? "";
  if (!content.trim()) {
    throw new AiProviderError(
      "Model returned an empty response. Try retrying or switching to another model.",
      { code: "server", status: response.status }
    );
  }
  return {
    content,
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
    rawStatus: response.status,
  };
}

async function callGemini(
  config: ProviderConfig,
  messages: AiMessage[],
  options: CallProviderOptions
): Promise<AiCompletionResult> {
  const model = config.model.trim().replace(/^models\//, "");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const systemParts: Array<{ text: string }> = [];
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      systemParts.push({ text: msg.content });
    } else {
      contents.push({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content }],
      });
    }
  }

  const generationConfig: Record<string, unknown> = {};
  if (!GEMINI_NO_TEMPERATURE_RE.test(model)) {
    generationConfig.temperature = options.temperature ?? 0.2;
  }
  if (GEMINI_THINKING_MODEL_RE.test(model)) {
    const level = (config.geminiThinkingLevel ?? "low").toUpperCase();
    generationConfig.thinkingConfig = {
      thinkingLevel: level,
    };
  }
  if (options.jsonMode) {
    generationConfig.responseMimeType = "application/json";
  }
  if (options.maxTokens !== undefined) {
    generationConfig.maxOutputTokens = options.maxTokens;
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig,
  };
  if (systemParts.length > 0) {
    body.systemInstruction = { parts: systemParts };
  }

  const doFetch = resolveSafeFetch(options.fetchFn);
  let response: Response;
  try {
    response = await doFetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Security: pass Gemini key via header, never in URL query params
        "x-goog-api-key": config.apiKey.trim(),
      },
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch (err) {
    throw classifyFetchException(err);
  }

  const rawText = await response.text();
  if (!response.ok) {
    const message = extractErrorMessage(rawText, response.status);
    throw new AiProviderError(message, {
      code: classifyHttpError(response.status, message),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
    });
  }

  let data: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
    };
  };
  try {
    data = JSON.parse(rawText);
  } catch (err) {
    throw new AiProviderError("Gemini returned malformed JSON response.", {
      code: "server",
      status: response.status,
      cause: err,
    });
  }

  // Exclude internal thought summary parts so structured JSON responses stay clean
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const content = parts
    .filter((part) => part.thought !== true)
    .map((part) => part.text ?? "")
    .join("");

  if (!content.trim()) {
    throw new AiProviderError(
      "Gemini returned an empty response (the output may have been filtered). Try retrying or adjusting batch size.",
      { code: "server", status: response.status }
    );
  }

  const outputTokens =
    (data.usageMetadata?.candidatesTokenCount ?? 0) +
    (data.usageMetadata?.thoughtsTokenCount ?? 0);

  return {
    content,
    inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
    outputTokens,
    rawStatus: response.status,
  };
}

async function callAnthropic(
  config: ProviderConfig,
  messages: AiMessage[],
  options: CallProviderOptions
): Promise<AiCompletionResult> {
  const url = "https://api.anthropic.com/v1/messages";

  const systemText = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const conversation = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    }));

  const body: Record<string, unknown> = {
    model: config.model,
    max_tokens: options.maxTokens ?? 4096,
    messages: conversation,
  };
  // Claude 5.5/5.6+ adaptive thinking models reject custom sampling parameters like temperature
  if (!CLAUDE_ADAPTIVE_THINKING_RE.test(config.model)) {
    body.temperature = options.temperature ?? 0.2;
  }
  if (systemText) {
    body.system = systemText;
  }

  const doFetch = resolveSafeFetch(options.fetchFn);
  let response: Response;
  try {
    response = await doFetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.apiKey.trim(),
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch (err) {
    throw classifyFetchException(err);
  }

  const rawText = await response.text();
  if (!response.ok) {
    const message = extractErrorMessage(rawText, response.status);
    throw new AiProviderError(message, {
      code: classifyHttpError(response.status, message),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
    });
  }

  let data: {
    content?: Array<{ type?: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  try {
    data = JSON.parse(rawText);
  } catch (err) {
    throw new AiProviderError("Anthropic returned malformed JSON response.", {
      code: "server",
      status: response.status,
      cause: err,
    });
  }

  // Strictly extract text blocks (skipping adaptive thinking blocks)
  const content = (data.content ?? [])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text ?? "")
    .join("");

  if (!content.trim()) {
    throw new AiProviderError(
      "Anthropic returned an empty response. Try retrying or switching models.",
      { code: "server", status: response.status }
    );
  }

  return {
    content,
    inputTokens: data.usage?.input_tokens ?? 0,
    outputTokens: data.usage?.output_tokens ?? 0,
    rawStatus: response.status,
  };
}

/**
 * Unified direct-from-browser completion call using native fetch() with configurable timeout.
 */
export async function callProvider(
  config: ProviderConfig,
  messages: AiMessage[],
  options: CallProviderOptions = {}
): Promise<AiCompletionResult> {
  if (!config.apiKey.trim() && config.provider !== "custom") {
    throw new AiProviderError(
      `API key is required for provider "${config.provider}".`,
      { code: "auth" }
    );
  }

  const timeoutMs =
    config.requestTimeoutMs !== undefined &&
    Number.isFinite(config.requestTimeoutMs)
      ? Math.min(300_000, Math.max(15_000, Math.floor(config.requestTimeoutMs)))
      : 60_000;

  const controller = new AbortController();
  let timedOut = false;

  const callerSignal = options.signal;
  const onCallerAbort = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const effectiveOptions: CallProviderOptions = {
    ...options,
    signal: controller.signal,
  };

  try {
    switch (config.provider) {
      case "gemini":
        return await callGemini(config, messages, effectiveOptions);
      case "anthropic":
        return await callAnthropic(config, messages, effectiveOptions);
      case "openrouter":
      case "openai":
      case "deepseek":
      case "custom":
        return await callOpenAiCompatible(config, messages, effectiveOptions);
      default: {
        const exhaustive: never = config.provider;
        throw new AiProviderError(
          `Unsupported provider: ${String(exhaustive)}`,
          { code: "unknown" }
        );
      }
    }
  } catch (err) {
    if (timedOut && !callerSignal?.aborted) {
      throw new AiProviderError(
        `Provider request timed out after ${Math.round(timeoutMs / 1000)}s.`,
        { code: "network", cause: err }
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  errorCode?: AiProviderErrorCode;
}

/**
 * Send a tiny probe completion to verify API key, CORS, and model access.
 */
export async function testProviderConnection(
  config: ProviderConfig,
  signal?: AbortSignal,
  fetchFn?: typeof fetch
): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  try {
    await callProvider(
      config,
      [
        {
          role: "user",
          content: 'Reply with JSON: {"ok": true}',
        },
      ],
      { jsonMode: true, temperature: 0, maxTokens: 256, signal, fetchFn }
    );
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      message: `Connected to ${config.provider} (${config.model}) successfully.`,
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

/**
 * Fetch available models from the selected provider via native fetch().
 */
export async function fetchProviderModels(
  config: ProviderConfig,
  signal?: AbortSignal,
  fetchFn?: typeof fetch
): Promise<ProviderModelInfo[]> {
  const doFetch = resolveSafeFetch(fetchFn);
  try {
    if (config.provider === "gemini") {
      const response = await doFetch(
        "https://generativelanguage.googleapis.com/v1beta/models",
        {
          headers: {
            "x-goog-api-key": config.apiKey.trim(),
          },
          signal,
        }
      );
      if (!response.ok) {
        const msg = extractErrorMessage(await response.text(), response.status);
        throw new AiProviderError(msg, {
          code: classifyHttpError(response.status, msg),
          status: response.status,
        });
      }
      const data = (await response.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
          inputTokenLimit?: number;
        }>;
      };
      return (data.models ?? [])
        .filter((m) =>
          (m.supportedGenerationMethods ?? []).includes("generateContent")
        )
        .map((m) => {
          const id = (m.name ?? "").replace(/^models\//, "");
          return {
            id,
            name: m.displayName || id,
            contextLength: m.inputTokenLimit,
          };
        })
        .filter((m) => m.id.length > 0);
    }

    if (config.provider === "anthropic") {
      const response = await doFetch("https://api.anthropic.com/v1/models", {
        headers: {
          "x-api-key": config.apiKey.trim(),
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        signal,
      });
      if (!response.ok) {
        const msg = extractErrorMessage(await response.text(), response.status);
        throw new AiProviderError(msg, {
          code: classifyHttpError(response.status, msg),
          status: response.status,
        });
      }
      const data = (await response.json()) as {
        data?: Array<{ id?: string; display_name?: string }>;
      };
      return (data.data ?? [])
        .filter((m) => typeof m.id === "string" && m.id.length > 0)
        .map((m) => ({
          id: m.id as string,
          name: m.display_name || (m.id as string),
        }));
    }

    // OpenRouter, OpenAI, DeepSeek, Custom OpenAI-compatible
    const url =
      config.provider === "openrouter"
        ? "https://openrouter.ai/api/v1/models"
        : buildOpenAiCompatibleUrl(config, "/models");

    const headers: Record<string, string> = {};
    if (config.apiKey.trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }
    if (config.provider === "openrouter") {
      headers["HTTP-Referer"] = getBrowserReferer();
      headers["X-Title"] = "Subtitle Studio";
    }

    const response = await doFetch(url, { headers, signal });
    if (!response.ok) {
      const msg = extractErrorMessage(await response.text(), response.status);
      throw new AiProviderError(msg, {
        code: classifyHttpError(response.status, msg),
        status: response.status,
      });
    }

    const data = (await response.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        context_length?: number;
        pricing?: { prompt?: string; completion?: string };
      }>;
    };

    return (data.data ?? [])
      .filter((m) => typeof m.id === "string" && m.id.length > 0)
      .map((m) => {
        const promptPrice = m.pricing?.prompt
          ? Number.parseFloat(m.pricing.prompt) * 1_000_000
          : undefined;
        const completionPrice = m.pricing?.completion
          ? Number.parseFloat(m.pricing.completion) * 1_000_000
          : undefined;
        return {
          id: m.id as string,
          name: m.name || (m.id as string),
          contextLength: m.context_length,
          ...(Number.isFinite(promptPrice) ? { inputPricePer1M: promptPrice } : {}),
          ...(Number.isFinite(completionPrice)
            ? { outputPricePer1M: completionPrice }
            : {}),
        };
      });
  } catch (err) {
    throw classifyFetchException(err);
  }
}
