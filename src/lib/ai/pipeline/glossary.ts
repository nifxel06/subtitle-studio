import {
  callProvider,
  type AiMessage,
  type ProviderConfig,
} from "@/lib/ai/providers";
import type { SubtitleDocument } from "@/lib/subtitles/types";

export interface GlossaryCharacter {
  name: string;
  translation: string;
  gender?: string;
  notes?: string;
}

export interface GlossaryTerm {
  source: string;
  target: string;
  notes?: string;
}

export interface Glossary {
  summary: string;
  tone: string;
  characters: GlossaryCharacter[];
  terms: GlossaryTerm[];
}

export interface ExtractGlossaryResult {
  glossary: Glossary;
  inputTokens: number;
  outputTokens: number;
}

/**
 * Strip optional markdown code fences and parse JSON cleanly from LLM output.
 */
export function parseLlmJson<T = unknown>(raw: string): T {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Attempt extracting the outermost JSON object or array if LLM prepended commentary
    const firstObj = candidate.indexOf("{");
    const lastObj = candidate.lastIndexOf("}");
    const firstArr = candidate.indexOf("[");
    const lastArr = candidate.lastIndexOf("]");

    const useArray =
      firstArr !== -1 &&
      lastArr > firstArr &&
      (firstObj === -1 || firstArr < firstObj);

    if (useArray) {
      return JSON.parse(candidate.slice(firstArr, lastArr + 1)) as T;
    }
    if (firstObj !== -1 && lastObj > firstObj) {
      return JSON.parse(candidate.slice(firstObj, lastObj + 1)) as T;
    }

    throw new Error("Failed to parse JSON from model output.");
  }
}

function buildSampleDialogue(doc: SubtitleDocument, maxCues = 120): string {
  const cues = doc.cues
    .map((c) => c.plainText.trim())
    .filter((text) => text.length > 0);

  if (cues.length <= maxCues) {
    return cues.join("\n");
  }

  // Sample evenly across beginning, middle, and end without sending timestamps
  const step = cues.length / maxCues;
  const sampled: string[] = [];
  for (let i = 0; i < maxCues; i += 1) {
    const idx = Math.min(cues.length - 1, Math.floor(i * step));
    sampled.push(cues[idx]);
  }
  return sampled.join("\n");
}

function normalizeGlossary(raw: unknown): Glossary {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const characters: GlossaryCharacter[] = Array.isArray(obj.characters)
    ? obj.characters
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => ({
          name: String(item.name ?? "").trim(),
          translation: String(item.translation ?? item.name ?? "").trim(),
          ...(item.gender ? { gender: String(item.gender).trim() } : {}),
          ...(item.notes ? { notes: String(item.notes).trim() } : {}),
        }))
        .filter((item) => item.name.length > 0)
    : [];

  const terms: GlossaryTerm[] = Array.isArray(obj.terms)
    ? obj.terms
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => ({
          source: String(item.source ?? "").trim(),
          target: String(item.target ?? "").trim(),
          ...(item.notes ? { notes: String(item.notes).trim() } : {}),
        }))
        .filter((item) => item.source.length > 0 && item.target.length > 0)
    : [];

  return {
    summary: typeof obj.summary === "string" ? obj.summary.trim() : "",
    tone: typeof obj.tone === "string" ? obj.tone.trim() : "natural",
    characters,
    terms,
  };
}

/**
 * Extract a story summary, tone, character glossary, and domain terms from dialogue text
 * (never sends timestamps to the LLM).
 */
export async function extractGlossary(
  doc: SubtitleDocument,
  targetLang: string,
  config: ProviderConfig,
  callFn: typeof callProvider = callProvider,
  signal?: AbortSignal
): Promise<ExtractGlossaryResult> {
  const sampleText = buildSampleDialogue(doc);
  if (!sampleText) {
    return {
      glossary: { summary: "", tone: "natural", characters: [], terms: [] },
      inputTokens: 0,
      outputTokens: 0,
    };
  }

  const messages: AiMessage[] = [
    {
      role: "system",
      content: [
        "You are an expert subtitle localization supervisor.",
        `Analyze the dialogue excerpts and produce a concise translation glossary for translating into ${targetLang}.`,
        "Return ONLY valid JSON matching this exact schema:",
        '{"summary":"1-2 sentence context","tone":"register/tone guidance","characters":[{"name":"...","translation":"...","gender":"optional","notes":"optional"}],"terms":[{"source":"...","target":"...","notes":"optional"}]}',
      ].join("\n"),
    },
    {
      role: "user",
      content: `Dialogue excerpts:\n\n${sampleText}`,
    },
  ];

  const completion = await callFn(config, messages, {
    jsonMode: true,
    temperature: 0.2,
    signal,
  });

  const parsed = parseLlmJson<unknown>(completion.content);
  return {
    glossary: normalizeGlossary(parsed),
    inputTokens: completion.inputTokens,
    outputTokens: completion.outputTokens,
  };
}
