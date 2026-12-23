import type { MtProviderId } from "@/lib/ai/mt/types";
import type { ProviderId } from "@/lib/ai/providers/types";

export interface ProviderPortalLink {
  keyUrl: string;
  buttonLabel: string;
  hint: string;
  modelsUrl?: string;
  regionUrl?: string;
  docsUrl?: string;
}

export const AI_PROVIDER_LINKS: Record<ProviderId, ProviderPortalLink> = {
  openrouter: {
    keyUrl: "https://openrouter.ai/settings/keys",
    modelsUrl: "https://openrouter.ai/models",
    buttonLabel: "Get Key ↗",
    hint: "Sign in → Keys → Create Key → Copy & paste here (or use 1-click OAuth above)",
  },
  gemini: {
    keyUrl: "https://aistudio.google.com/apikey",
    buttonLabel: "Get Free Key ↗",
    hint: "Sign in with Google → Create API key → Copy & paste here",
  },
  openai: {
    keyUrl: "https://platform.openai.com/api-keys",
    buttonLabel: "Get Key ↗",
    hint: "Sign in → Create new secret key → Copy & paste here",
  },
  anthropic: {
    keyUrl: "https://platform.claude.com/keys/api-keys",
    buttonLabel: "Get Key ↗",
    hint: "Sign in → API Keys → Create Key → Copy & paste here",
  },
  deepseek: {
    keyUrl: "https://platform.deepseek.com/api_keys",
    buttonLabel: "Get Key ↗",
    hint: "Sign in → API Keys → Create new API key → Copy & paste here",
  },
  custom: {
    keyUrl: "https://ollama.com/library",
    docsUrl: "https://ollama.com/library",
    buttonLabel: "Docs ↗",
    hint: "Run Ollama / LM Studio / vLLM locally and enter its OpenAI-compatible /v1 URL",
  },
};

export const MT_PROVIDER_LINKS: Record<MtProviderId, ProviderPortalLink> = {
  mymemory: {
    keyUrl: "https://mymemory.translated.net/doc/usagelimits.php",
    docsUrl: "https://mymemory.translated.net/doc/usagelimits.php",
    buttonLabel: "Limits ↗",
    hint: "No key needed — add an optional email to lift daily free quota (~5k → ~50k chars)",
  },
  "chrome-builtin": {
    keyUrl: "https://developer.chrome.com/docs/ai/translator-api",
    docsUrl: "https://developer.chrome.com/docs/ai/translator-api",
    buttonLabel: "Setup ↗",
    hint: "Free on-device translation in Chrome 138+ Desktop — no key or network required",
  },
  "google-translate": {
    keyUrl: "https://console.cloud.google.com/apis/credentials",
    buttonLabel: "Get Key ↗",
    hint: "Enable Cloud Translation API → Credentials → Create API key → Copy & paste here",
  },
  "microsoft-translator": {
    keyUrl:
      "https://portal.azure.com/#create/Microsoft.CognitiveServicesTextTranslation",
    regionUrl:
      "https://learn.microsoft.com/en-us/azure/ai-services/translator/reference/v3-0-reference#base-urls",
    buttonLabel: "Get Free Key ↗",
    hint: "Create Translator resource (F0 Free: 2M chars/mo) → Keys and Endpoint → Copy Key 1",
  },
  deepl: {
    keyUrl: "https://www.deepl.com/en/your-account/keys",
    buttonLabel: "Get Free Key ↗",
    hint: "Sign in → API Keys & Limits → Copy Authentication Key (Free tier: 500k chars/mo)",
  },
  libretranslate: {
    keyUrl: "https://portal.libretranslate.com",
    docsUrl: "https://portal.libretranslate.com",
    buttonLabel: "Get Key ↗",
    hint: "Self-host via Docker Compose (--profile libretranslate) or get a hosted portal key",
  },
};
