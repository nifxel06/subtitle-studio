export {
  AiProviderError,
  PROVIDER_DEFAULTS,
  SPEED_PRESET_MAP,
  clampBatchSize,
  clampRequestTimeoutMs,
  type AiCompletionResult,
  type AiMessage,
  type AiProviderErrorCode,
  type GeminiThinkingLevel,
  type ProviderConfig,
  type ProviderDefaultPricing,
  type ProviderId,
  type ProviderModelInfo,
  type SpeedPreset,
  type SpeedPresetSettings,
} from "@/lib/ai/providers/types";

export {
  callProvider,
  testProviderConnection,
  fetchProviderModels,
  type CallProviderOptions,
  type ConnectionTestResult,
} from "@/lib/ai/providers/adapters";

export {
  startOpenRouterPkce,
  exchangeOpenRouterPkceCode,
  type StartOpenRouterPkceOptions,
} from "@/lib/ai/providers/openrouter-oauth";
