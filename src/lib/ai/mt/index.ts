export {
  MT_LANGUAGES,
  MT_PROVIDER_META,
  buildDefaultMtConfig,
  findMtLanguage,
  isLanguageSupportedByMtProvider,
  mapLanguageForMtProvider,
  type MtLanguageOption,
  type MtProviderConfig,
  type MtProviderId,
  type MtProviderMeta,
} from "@subtitle-studio/core/ai/mt/types";

export {
  ALLOWED_MT_PROXY_HEADERS,
  ALLOWED_MT_PROXY_HOSTS,
  DEFAULT_PROXY_RATE_LIMIT,
  DEFAULT_PROXY_RATE_WINDOW_MS,
  MAX_MT_PROXY_BYTES,
  MT_PROXY_TIMEOUT_MS,
  checkProxyRateLimit,
  filterProxyHeaders,
  resetProxyRateLimiter,
  validateProxyOrigin,
  validateProxyTargetUrl,
  type ProxyRateLimitResult,
  type ProxyUrlValidationResult,
} from "@subtitle-studio/core/ai/mt/proxy-validation";

export {
  checkChromeBuiltinPairAvailability,
  detectSourceLanguageOnDevice,
  isChromeBuiltinTranslatorAvailable,
  isChromeLanguageDetectorAvailable,
  testMtConnection,
  translateBatchWithMt,
  type MtBatchResult,
  type TranslateBatchMtOptions,
} from "@subtitle-studio/core/ai/mt/adapters";

export {
  decodeCueFromMt,
  encodeCueForMt,
  estimateMtJob,
  groupStitchableCues,
  splitStitchedTranslation,
  translateDocumentWithMt,
  type MtJobEstimate,
  type TranslateDocumentWithMtParams,
  type TranslateDocumentWithMtResult,
} from "@/lib/ai/mt/runner";
