export type ProviderId =
  | "openrouter"
  | "gemini"
  | "openai"
  | "anthropic"
  | "deepseek"
  | "custom";

export type SpeedPreset = "free-safe" | "balanced" | "turbo";

export interface SpeedPresetSettings {
  concurrency: number;
  delayMs: number;
  label: string;
}

export const SPEED_PRESET_MAP: Record<SpeedPreset, SpeedPresetSettings> = {
  "free-safe": {
    concurrency: 1,
    delayMs: 4500,
    label: "Free-Safe (1 req, 4.5s gap)",
  },
  balanced: {
    concurrency: 2,
    delayMs: 800,
    label: "Balanced (2 req, 0.8s gap)",
  },
  turbo: {
    concurrency: 5,
    delayMs: 100,
    label: "Turbo (5 req, 0.1s gap)",
  },
};

export interface ProviderConfig {
  provider: ProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string;
  speedPreset: SpeedPreset;
  maxSpendUsd: number;
  inputPricePer1M?: number;
  outputPricePer1M?: number;
  batchSize?: number;
  requestTimeoutMs?: number;
}

export function clampBatchSize(value?: number): number {
  if (value === undefined || !Number.isFinite(value)) return 25;
  return Math.min(50, Math.max(5, Math.floor(value)));
}

export function clampRequestTimeoutMs(value?: number): number {
  if (value === undefined || !Number.isFinite(value)) return 60_000;
  return Math.min(300_000, Math.max(15_000, Math.floor(value)));
}

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiCompletionResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  rawStatus: number;
}

export type AiProviderErrorCode =
  | "auth"
  | "quota"
  | "rate_limit"
  | "network"
  | "cors"
  | "server"
  | "unknown";

export class AiProviderError extends Error {
  readonly code: AiProviderErrorCode;
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    options: {
      code: AiProviderErrorCode;
      status?: number;
      retryAfterMs?: number;
      cause?: unknown;
    }
  ) {
    super(message);
    this.name = "AiProviderError";
    this.code = options.code;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export interface ProviderModelInfo {
  id: string;
  name: string;
  contextLength?: number;
  inputPricePer1M?: number;
  outputPricePer1M?: number;
}

export interface ProviderDefaultPricing {
  inputPricePer1M: number;
  outputPricePer1M: number;
  defaultModel: string;
  defaultBaseUrl: string;
}

export const PROVIDER_DEFAULTS: Record<ProviderId, ProviderDefaultPricing> = {
  openrouter: {
    inputPricePer1M: 0.15,
    outputPricePer1M: 0.6,
    defaultModel: "google/gemini-2.5-flash",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
  },
  gemini: {
    inputPricePer1M: 0.15,
    outputPricePer1M: 0.6,
    defaultModel: "gemini-2.5-flash",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
  },
  openai: {
    inputPricePer1M: 0.15,
    outputPricePer1M: 0.6,
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
  },
  anthropic: {
    inputPricePer1M: 0.8,
    outputPricePer1M: 4.0,
    defaultModel: "claude-3-5-haiku-latest",
    defaultBaseUrl: "https://api.anthropic.com/v1",
  },
  deepseek: {
    inputPricePer1M: 0.27,
    outputPricePer1M: 1.1,
    defaultModel: "deepseek-chat",
    defaultBaseUrl: "https://api.deepseek.com/v1",
  },
  custom: {
    inputPricePer1M: 0.0,
    outputPricePer1M: 0.0,
    defaultModel: "llama3.1",
    defaultBaseUrl: "http://localhost:11434/v1",
  },
};
