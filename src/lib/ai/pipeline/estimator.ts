import {
  PROVIDER_DEFAULTS,
  type ProviderConfig,
} from "@/lib/ai/providers/types";
import type { SubtitleDocument } from "@/lib/subtitles/types";

export interface EstimateTranslationOptions {
  batchSize?: number;
  includeGlossaryPass?: boolean;
}

export interface TranslationEstimate {
  cueCount: number;
  batchCount: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
}

/**
 * Approximate token count from text (roughly 1 token per ~3.5 chars across Latin & CJK).
 */
export function approximateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.5));
}

export function resolveEffectivePricing(config: ProviderConfig): {
  inputPricePer1M: number;
  outputPricePer1M: number;
} {
  const defaults = PROVIDER_DEFAULTS[config.provider];
  return {
    inputPricePer1M:
      config.inputPricePer1M !== undefined && Number.isFinite(config.inputPricePer1M)
        ? Math.max(0, config.inputPricePer1M)
        : defaults.inputPricePer1M,
    outputPricePer1M:
      config.outputPricePer1M !== undefined && Number.isFinite(config.outputPricePer1M)
        ? Math.max(0, config.outputPricePer1M)
        : defaults.outputPricePer1M,
  };
}

export function calculateTokenCostUsd(
  inputTokens: number,
  outputTokens: number,
  config: ProviderConfig
): number {
  const { inputPricePer1M, outputPricePer1M } = resolveEffectivePricing(config);
  const inputCost = (Math.max(0, inputTokens) / 1_000_000) * inputPricePer1M;
  const outputCost = (Math.max(0, outputTokens) / 1_000_000) * outputPricePer1M;
  return inputCost + outputCost;
}

/**
 * Estimate total batches, input/output tokens, and USD cost before starting a translation job.
 */
export function estimateTranslationJob(
  doc: SubtitleDocument,
  config: ProviderConfig,
  options?: EstimateTranslationOptions
): TranslationEstimate {
  const rawBatchSize = options?.batchSize ?? config.batchSize ?? 25;
  const batchSize = Math.max(1, Math.floor(rawBatchSize));
  const includeGlossaryPass = options?.includeGlossaryPass ?? false;

  const translatableCues = doc.cues.filter((cue) => !cue.userEdited);
  const cueCount = translatableCues.length;
  const batchCount = cueCount === 0 ? 0 : Math.ceil(cueCount / batchSize);

  const SYSTEM_OVERHEAD_PER_BATCH = 260;
  const CONTEXT_OVERHEAD_PER_BATCH = 140;
  const JSON_ENVELOPE_PER_CUE = 10;

  let totalTextTokens = 0;
  for (const cue of translatableCues) {
    totalTextTokens += approximateTokens(cue.rawText) + JSON_ENVELOPE_PER_CUE;
  }

  let estimatedInputTokens =
    totalTextTokens +
    batchCount * (SYSTEM_OVERHEAD_PER_BATCH + CONTEXT_OVERHEAD_PER_BATCH);
  let estimatedOutputTokens = Math.ceil(totalTextTokens * 1.15);

  if (includeGlossaryPass && cueCount > 0) {
    const sampleChars = translatableCues
      .slice(0, 120)
      .reduce((sum, cue) => sum + cue.plainText.length + 2, 0);
    estimatedInputTokens += Math.ceil(sampleChars / 3.5) + 320;
    estimatedOutputTokens += 450;
  }

  const estimatedCostUsd =
    Math.round(
      calculateTokenCostUsd(estimatedInputTokens, estimatedOutputTokens, config) *
        1_000_000
    ) / 1_000_000;

  return {
    cueCount,
    batchCount,
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedCostUsd,
  };
}
