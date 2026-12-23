import type { SpeedPreset } from "@/lib/ai/providers/types";

export type MtProviderId =
  | "mymemory"
  | "chrome-builtin"
  | "google-translate"
  | "microsoft-translator"
  | "deepl"
  | "libretranslate";

export interface MtProviderConfig {
  provider: MtProviderId;
  apiKey?: string;
  region?: string;
  email?: string;
  baseUrl?: string;
  deepLApiTier?: "free" | "pro";
  useProxy?: boolean;
  maxSpendUsd?: number;
  speedPreset: SpeedPreset;
}

export interface MtLanguageOption {
  code: string;
  name: string;
  deepLTarget?: string;
  deepLSource?: string;
  azureCode?: string;
  googleCode?: string;
  myMemoryCode?: string;
  libreCode?: string;
  chromeCode?: string;
}

export const MT_LANGUAGES: readonly MtLanguageOption[] = [
  {
    code: "en",
    name: "English",
    deepLTarget: "EN-US",
    deepLSource: "EN",
    azureCode: "en",
    googleCode: "en",
    myMemoryCode: "en",
    libreCode: "en",
    chromeCode: "en",
  },
  {
    code: "ms",
    name: "Malay",
    azureCode: "ms",
    googleCode: "ms",
    myMemoryCode: "ms",
    libreCode: "ms",
    chromeCode: "ms",
  },
  {
    code: "id",
    name: "Indonesian",
    deepLTarget: "ID",
    deepLSource: "ID",
    azureCode: "id",
    googleCode: "id",
    myMemoryCode: "id",
    libreCode: "id",
    chromeCode: "id",
  },
  {
    code: "zh-CN",
    name: "Chinese (Simplified)",
    deepLTarget: "ZH-HANS",
    deepLSource: "ZH",
    azureCode: "zh-Hans",
    googleCode: "zh-CN",
    myMemoryCode: "zh-CN",
    libreCode: "zh",
    chromeCode: "zh-Hans",
  },
  {
    code: "zh-TW",
    name: "Chinese (Traditional)",
    deepLTarget: "ZH-HANT",
    deepLSource: "ZH",
    azureCode: "zh-Hant",
    googleCode: "zh-TW",
    myMemoryCode: "zh-TW",
    libreCode: "zt",
    chromeCode: "zh-Hant",
  },
  {
    code: "ja",
    name: "Japanese",
    deepLTarget: "JA",
    deepLSource: "JA",
    azureCode: "ja",
    googleCode: "ja",
    myMemoryCode: "ja",
    libreCode: "ja",
    chromeCode: "ja",
  },
  {
    code: "ko",
    name: "Korean",
    deepLTarget: "KO",
    deepLSource: "KO",
    azureCode: "ko",
    googleCode: "ko",
    myMemoryCode: "ko",
    libreCode: "ko",
    chromeCode: "ko",
  },
  {
    code: "es",
    name: "Spanish",
    deepLTarget: "ES",
    deepLSource: "ES",
    azureCode: "es",
    googleCode: "es",
    myMemoryCode: "es",
    libreCode: "es",
    chromeCode: "es",
  },
  {
    code: "fr",
    name: "French",
    deepLTarget: "FR",
    deepLSource: "FR",
    azureCode: "fr",
    googleCode: "fr",
    myMemoryCode: "fr",
    libreCode: "fr",
    chromeCode: "fr",
  },
  {
    code: "de",
    name: "German",
    deepLTarget: "DE",
    deepLSource: "DE",
    azureCode: "de",
    googleCode: "de",
    myMemoryCode: "de",
    libreCode: "de",
    chromeCode: "de",
  },
  {
    code: "ar",
    name: "Arabic",
    deepLTarget: "AR",
    deepLSource: "AR",
    azureCode: "ar",
    googleCode: "ar",
    myMemoryCode: "ar",
    libreCode: "ar",
    chromeCode: "ar",
  },
  {
    code: "th",
    name: "Thai",
    azureCode: "th",
    googleCode: "th",
    myMemoryCode: "th",
    libreCode: "th",
    chromeCode: "th",
  },
  {
    code: "vi",
    name: "Vietnamese",
    azureCode: "vi",
    googleCode: "vi",
    myMemoryCode: "vi",
    libreCode: "vi",
    chromeCode: "vi",
  },
  {
    code: "tl",
    name: "Tagalog / Filipino",
    azureCode: "fil",
    googleCode: "tl",
    myMemoryCode: "tl",
    libreCode: "tl",
    chromeCode: "fil",
  },
  {
    code: "hi",
    name: "Hindi",
    azureCode: "hi",
    googleCode: "hi",
    myMemoryCode: "hi",
    libreCode: "hi",
    chromeCode: "hi",
  },
  {
    code: "ru",
    name: "Russian",
    deepLTarget: "RU",
    deepLSource: "RU",
    azureCode: "ru",
    googleCode: "ru",
    myMemoryCode: "ru",
    libreCode: "ru",
    chromeCode: "ru",
  },
  {
    code: "pt",
    name: "Portuguese",
    deepLTarget: "PT-BR",
    deepLSource: "PT",
    azureCode: "pt",
    googleCode: "pt",
    myMemoryCode: "pt",
    libreCode: "pt",
    chromeCode: "pt",
  },
  {
    code: "it",
    name: "Italian",
    deepLTarget: "IT",
    deepLSource: "IT",
    azureCode: "it",
    googleCode: "it",
    myMemoryCode: "it",
    libreCode: "it",
    chromeCode: "it",
  },
  {
    code: "nl",
    name: "Dutch",
    deepLTarget: "NL",
    deepLSource: "NL",
    azureCode: "nl",
    googleCode: "nl",
    myMemoryCode: "nl",
    libreCode: "nl",
    chromeCode: "nl",
  },
  {
    code: "tr",
    name: "Turkish",
    deepLTarget: "TR",
    deepLSource: "TR",
    azureCode: "tr",
    googleCode: "tr",
    myMemoryCode: "tr",
    libreCode: "tr",
    chromeCode: "tr",
  },
  {
    code: "pl",
    name: "Polish",
    deepLTarget: "PL",
    deepLSource: "PL",
    azureCode: "pl",
    googleCode: "pl",
    myMemoryCode: "pl",
    libreCode: "pl",
    chromeCode: "pl",
  },
  {
    code: "uk",
    name: "Ukrainian",
    deepLTarget: "UK",
    deepLSource: "UK",
    azureCode: "uk",
    googleCode: "uk",
    myMemoryCode: "uk",
    libreCode: "uk",
    chromeCode: "uk",
  },
  {
    code: "sv",
    name: "Swedish",
    deepLTarget: "SV",
    deepLSource: "SV",
    azureCode: "sv",
    googleCode: "sv",
    myMemoryCode: "sv",
    libreCode: "sv",
    chromeCode: "sv",
  },
  {
    code: "ta",
    name: "Tamil",
    azureCode: "ta",
    googleCode: "ta",
    myMemoryCode: "ta",
    libreCode: "ta",
    chromeCode: "ta",
  },
  {
    code: "bn",
    name: "Bengali",
    azureCode: "bn",
    googleCode: "bn",
    myMemoryCode: "bn",
    libreCode: "bn",
    chromeCode: "bn",
  },
];

export interface MtProviderMeta {
  id: MtProviderId;
  label: string;
  badge: string;
  description: string;
  requiresKey: boolean;
  supportsAutoSource: boolean;
  supportsHtmlTagHandling: boolean;
  defaultBatchSize: number;
  pricePer1MCharsUsd: number;
  defaultUseProxy: boolean;
  proxyRequiredInBrowser: boolean;
}

export const MT_PROVIDER_META: Record<MtProviderId, MtProviderMeta> = {
  mymemory: {
    id: "mymemory",
    label: "MyMemory (Free)",
    badge: "Free · No Key",
    description:
      "Free no-key translation API (~5,000 chars/day anonymous, ~50,000 chars/day with optional email). Best for short clips.",
    requiresKey: false,
    supportsAutoSource: false,
    supportsHtmlTagHandling: false,
    defaultBatchSize: 5,
    pricePer1MCharsUsd: 0,
    defaultUseProxy: false,
    proxyRequiredInBrowser: false,
  },
  "chrome-builtin": {
    id: "chrome-builtin",
    label: "Chrome Built-in Translator",
    badge: "On-Device · Free",
    description:
      "Runs 100% locally via Chrome's built-in Translator API with zero network calls or API keys (requires supported Chrome).",
    requiresKey: false,
    supportsAutoSource: false,
    supportsHtmlTagHandling: false,
    defaultBatchSize: 15,
    pricePer1MCharsUsd: 0,
    defaultUseProxy: false,
    proxyRequiredInBrowser: false,
  },
  "google-translate": {
    id: "google-translate",
    label: "Google Cloud Translation v2",
    badge: "Official API · 500k/mo free",
    description:
      "Fast neural MT via Google Cloud Translation v2 ($20 / 1M chars after 500k monthly free tier). Preserves inline tags via HTML mode.",
    requiresKey: true,
    supportsAutoSource: true,
    supportsHtmlTagHandling: true,
    defaultBatchSize: 30,
    pricePer1MCharsUsd: 20,
    defaultUseProxy: false,
    proxyRequiredInBrowser: false,
  },
  "microsoft-translator": {
    id: "microsoft-translator",
    label: "Microsoft Azure Translator v3",
    badge: "Official API · 2M/mo free",
    description:
      "Microsoft/Bing Translator v3 (F0 tier includes 2M chars/month free, S1 $10 / 1M chars). Proxy enabled by default for clean CORS.",
    requiresKey: true,
    supportsAutoSource: true,
    supportsHtmlTagHandling: true,
    defaultBatchSize: 30,
    pricePer1MCharsUsd: 10,
    defaultUseProxy: true,
    proxyRequiredInBrowser: false,
  },
  deepl: {
    id: "deepl",
    label: "DeepL API (Free / Pro)",
    badge: "Proxy Enabled · 500k/mo free",
    description:
      "High-accuracy DeepL XML tag-preserving translation. Routes through stateless /api/mt-proxy because DeepL blocks browser CORS.",
    requiresKey: true,
    supportsAutoSource: true,
    supportsHtmlTagHandling: true,
    defaultBatchSize: 30,
    pricePer1MCharsUsd: 25,
    defaultUseProxy: true,
    proxyRequiredInBrowser: true,
  },
  libretranslate: {
    id: "libretranslate",
    label: "LibreTranslate",
    badge: "Self-Hosted",
    description:
      "Connect to your self-hosted Docker LibreTranslate instance (e.g., http://localhost:5000) or hosted LibreTranslate API.",
    requiresKey: false,
    supportsAutoSource: true,
    supportsHtmlTagHandling: false,
    defaultBatchSize: 15,
    pricePer1MCharsUsd: 0,
    defaultUseProxy: false,
    proxyRequiredInBrowser: false,
  },
};

export function findMtLanguage(codeOrName: string): MtLanguageOption | undefined {
  const cleaned = codeOrName.trim().toLowerCase();
  if (!cleaned) return undefined;
  return MT_LANGUAGES.find(
    (lang) =>
      lang.code.toLowerCase() === cleaned ||
      lang.name.toLowerCase() === cleaned ||
      lang.azureCode?.toLowerCase() === cleaned ||
      lang.googleCode?.toLowerCase() === cleaned ||
      lang.deepLTarget?.toLowerCase() === cleaned
  );
}

/**
 * Safely map a language code or display name to a provider-specific language code.
 */
export function mapLanguageForMtProvider(
  lang: string,
  provider: MtProviderId,
  direction: "source" | "target"
): string {
  const cleaned = lang.trim();
  if (!cleaned || cleaned.toLowerCase() === "auto") {
    return "auto";
  }

  const matched = findMtLanguage(cleaned);

  switch (provider) {
    case "deepl": {
      if (direction === "source") {
        if (matched?.deepLSource) return matched.deepLSource;
        const base = cleaned.split(/[-_]/)[0].toUpperCase();
        return base;
      }
      if (matched?.deepLTarget) return matched.deepLTarget;
      const upper = cleaned.toUpperCase();
      if (upper === "EN") return "EN-US";
      if (upper === "PT") return "PT-BR";
      return upper;
    }
    case "microsoft-translator":
      return matched?.azureCode ?? cleaned;
    case "google-translate":
      return matched?.googleCode ?? cleaned;
    case "mymemory":
      return matched?.myMemoryCode ?? cleaned;
    case "libretranslate":
      return matched?.libreCode ?? cleaned.split(/[-_]/)[0].toLowerCase();
    case "chrome-builtin":
      return matched?.chromeCode ?? cleaned;
    default:
      return cleaned;
  }
}

export function buildDefaultMtConfig(provider: MtProviderId): MtProviderConfig {
  const meta = MT_PROVIDER_META[provider];
  return {
    provider,
    apiKey: "",
    region: "",
    email: "",
    baseUrl: provider === "libretranslate" ? "http://localhost:5000" : "",
    deepLApiTier: "free",
    useProxy: meta.defaultUseProxy,
    maxSpendUsd: 1.0,
    speedPreset: provider === "mymemory" ? "free-safe" : "balanced",
  };
}
