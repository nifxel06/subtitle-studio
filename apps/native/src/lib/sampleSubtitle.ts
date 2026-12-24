import type { GlossaryTerm } from "@subtitle-studio/core/glossary";

export const SAMPLE_SUBTITLE_FILENAME = "ep01_aether_chronicles.srt";

export const SAMPLE_SRT_SOURCE = `1
00:00:01,200 --> 00:00:04,350
<i>Commander Aria</i>, the Aether Gate is destabilizing!

2
00:00:04,500 --> 00:00:07,800
Hold formation and activate the Chronos Core immediately.

3
00:00:08,000 --> 00:00:09,650
If the energy surge breaches the outer shield perimeter, the entire orbital station will lose life support within seconds!

4
00:00:10,000 --> 00:00:13,100
Understood. Routing backup power to the Aether Gate now.
`;

export const SAMPLE_TRANSLATIONS_COMPLIANT: readonly string[] = [
  "<i>Komander Aria</i>, Gerbang Aether semakin tidak stabil!",
  "Kekalkan formasi dan aktifkan Teras Chronos sekarang juga.",
  "Jika lonjakan tenaga menembusi perisai luar, seluruh stesen orbit akan hilang sokongan hayat dalam beberapa saat!",
  "Difahami. Menyalurkan kuasa sandaran ke Gerbang Aether sekarang.",
];

export const SAMPLE_TRANSLATIONS_WITH_DRIFT: readonly string[] = [
  "<i>Komander Aria</i>, Gerbang Aether semakin tidak stabil!",
  "Kekalkan formasi dan aktifkan Inti Masa sekarang juga.",
  "Jika lonjakan tenaga menembusi perisai luar, seluruh stesen orbit akan hilang sokongan hayat dalam beberapa saat!",
  "Difahami. Menyalurkan kuasa sandaran ke Pintu Langit sekarang.",
];

export const SAMPLE_GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    id: "term-aether-gate",
    source: "Aether Gate",
    target: "Gerbang Aether",
    caseSensitive: false,
    wholeWord: true,
    enabled: true,
    note: "Canonical portal name — keep locked across episodes",
  },
  {
    id: "term-chronos-core",
    source: "Chronos Core",
    target: "Teras Chronos",
    caseSensitive: false,
    wholeWord: true,
    enabled: true,
    note: "Ship reactor proper noun",
  },
  {
    id: "term-commander-aria",
    source: "Commander Aria",
    target: "Komander Aria",
    caseSensitive: false,
    wholeWord: true,
    enabled: true,
    note: "Lead character rank + name",
  },
];
