import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BatchConverterView } from "@/components/BatchConverterView";
import { POPULAR_CONVERT_PAIRS } from "@/lib/subtitles/convertPairs";
import type { SubtitleFormat } from "@/lib/subtitles/types";

const VALID_FORMATS = new Set<SubtitleFormat>([
  "srt",
  "vtt",
  "ass",
  "ssa",
  "sbv",
  "sub",
  "ttml",
  "txt",
  "csv",
  "json",
]);

function parsePairSlug(
  pair: string
): { from: SubtitleFormat; to: SubtitleFormat } | null {
  const match = /^([a-z0-9]+)-to-([a-z0-9]+)$/i.exec(pair.trim());
  if (!match) return null;
  const from = match[1].toLowerCase() as SubtitleFormat;
  const to = match[2].toLowerCase() as SubtitleFormat;
  if (!VALID_FORMATS.has(from) || !VALID_FORMATS.has(to)) return null;
  return { from, to };
}

export function generateStaticParams() {
  return POPULAR_CONVERT_PAIRS.map((pair) => ({ pair: pair.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ pair: string }>;
}): Promise<Metadata> {
  const { pair } = await params;
  const parsed = parsePairSlug(pair);
  if (!parsed) {
    return {
      title: "Subtitle Converter",
    };
  }

  const fromLabel = parsed.from.toUpperCase();
  const toLabel = parsed.to.toUpperCase();
  return {
    title: `${fromLabel} to ${toLabel} Converter (Local & Free)`,
    description: `Convert .${parsed.from} subtitle files to .${parsed.to} instantly in your browser. Supports batch ZIP export, encoding fixes, and formatting controls with zero uploads.`,
  };
}

export default async function ConvertPairPage({
  params,
}: {
  params: Promise<{ pair: string }>;
}) {
  const { pair } = await params;
  const parsed = parsePairSlug(pair);
  if (!parsed) {
    notFound();
  }

  const fromLabel = parsed.from.toUpperCase();
  const toLabel = parsed.to.toUpperCase();

  return (
    <BatchConverterView
      initialTargetFormat={parsed.to}
      heading={`${fromLabel} to ${toLabel} Subtitle Converter`}
      subheading={`Drop your .${parsed.from} files below to convert them locally to .${parsed.to} with live preview and instant ZIP download.`}
    />
  );
}
