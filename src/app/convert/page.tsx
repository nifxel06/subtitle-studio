import type { Metadata } from "next";
import { BatchConverterView } from "@/components/BatchConverterView";

export const metadata: Metadata = {
  title: "Universal Batch Subtitle Converter",
  description:
    "Convert SRT, VTT, ASS, SSA, SBV, MicroDVD SUB, and TTML subtitle files locally in your browser with batch ZIP export.",
};

export default function ConvertPage() {
  return <BatchConverterView />;
}
