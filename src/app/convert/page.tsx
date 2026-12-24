import type { Metadata } from "next";
import { BatchConverterView } from "@/components/BatchConverterView";

export const metadata: Metadata = {
  title: "Universal Batch Subtitle Converter",
  description:
    "Convert SRT, VTT, ASS, SSA, SBV, MicroDVD SUB, TTML, SAMI, and LRC subtitle files locally in your browser with batch ZIP export.",
  alternates: {
    canonical: "/convert",
  },
};

export default function ConvertPage() {
  return <BatchConverterView />;
}
