import {
  LANGUAGE_CATALOG,
  findLanguageByCodeOrName,
  isLanguageSupportedByMtProvider,
  mapLanguageForMtProvider,
  type LanguageOption,
} from "@/lib/ai/languages";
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

export type MtLanguageOption = LanguageOption;

export const MT_LANGUAGES: readonly MtLanguageOption[] = LANGUAGE_CATALOG;

export {
  findLanguageByCodeOrName as findMtLanguage,
  isLanguageSupportedByMtProvider,
  mapLanguageForMtProvider,
};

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
