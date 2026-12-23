import type { Metadata } from "next";
import { StudioWorkspace } from "@/components/studio";

export const metadata: Metadata = {
  title: "Studio Editor & BYOK AI Translator",
  description:
    "Text-first subtitle studio with virtualized dual-column cue editing, live QC filters, Show Bible glossary extraction, and BYOK AI translation.",
};

export default function StudioPage() {
  return <StudioWorkspace />;
}
