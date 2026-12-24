import type { Metadata } from "next";
import { StudioWorkspace } from "@/components/studio";

export const metadata: Metadata = {
  title: "Studio Editor & 126-Language AI/MT Translator",
  description:
    "Text-first subtitle studio with auto-expanding dual-column cue editing, Pro QC style profiles, Show Bible glossary extraction, and 126-language BYOK AI, MT & Hybrid translation.",
  alternates: {
    canonical: "/studio",
  },
};

export default function StudioPage() {
  return <StudioWorkspace />;
}
