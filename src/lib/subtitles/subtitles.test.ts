import { describe, expect, it } from "vitest";
import {
  decodeWithEncoding,
  detectAndDecode,
} from "@/lib/subtitles/encoding";
import {
  detectFormat,
  parseSubtitleBytes,
} from "@/lib/subtitles/parsers";
import { serializeSubtitle } from "@/lib/subtitles/serializers";

function utf8Bytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function withUtf8Bom(str: string): Uint8Array {
  const body = utf8Bytes(str);
  const out = new Uint8Array(body.length + 3);
  out[0] = 0xef;
  out[1] = 0xbb;
  out[2] = 0xbf;
  out.set(body, 3);
  return out;
}

function encodeUtf16LeWithBom(str: string): Uint8Array {
  const out = new Uint8Array(2 + str.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

function encodeUtf16BeWithBom(str: string): Uint8Array {
  const out = new Uint8Array(2 + str.length * 2);
  out[0] = 0xfe;
  out[1] = 0xff;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    out[2 + i * 2] = (code >> 8) & 0xff;
    out[2 + i * 2 + 1] = code & 0xff;
  }
  return out;
}

describe("Encoding detection and decoding", () => {
  it("detects and decodes UTF-8 with BOM and normalizes CRLF line endings", () => {
    const bytes = withUtf8Bom("1\r\n00:00:01,000 --> 00:00:02,000\r\nCafé 日本語\r\n");
    const result = detectAndDecode(bytes);

    expect(result.encoding).toBe("utf-8");
    expect(result.confidence).toBe(1);
    expect(result.needsReview).toBe(false);
    expect(result.text.startsWith("\uFEFF")).toBe(false);
    expect(result.text).not.toContain("\r");
    expect(result.text).toContain("Café 日本語");
    expect(result.candidates).toContain("utf-8");
    expect(result.candidates).toContain("windows-1252");
  });

  it("detects and decodes UTF-16LE and UTF-16BE with BOM", () => {
    const sample = "1\r\n00:00:01,000 --> 00:00:03,000\r\nHola señor — 東京\r\n";

    const leResult = detectAndDecode(encodeUtf16LeWithBom(sample));
    expect(leResult.encoding).toBe("utf-16le");
    expect(leResult.confidence).toBe(1);
    expect(leResult.needsReview).toBe(false);
    expect(leResult.text).toContain("Hola señor — 東京");
    expect(leResult.text).not.toContain("\r");

    const beResult = detectAndDecode(encodeUtf16BeWithBom(sample));
    expect(beResult.encoding).toBe("utf-16be");
    expect(beResult.confidence).toBe(1);
    expect(beResult.text).toContain("Hola señor — 東京");
  });

  it("decodes Windows-1252 bytes and supports manual encoding override", () => {
    // Windows-1252 encoded French/Spanish sentence with accented letters and smart quotes (0x93/0x94, 0x97 em-dash)
    const win1252Bytes = new Uint8Array([
      // "1\n00:00:01,000 --> 00:00:04,000\n"
      ...utf8Bytes("1\n00:00:01,000 --> 00:00:04,000\n"),
      // “Caf\xe9 — r\xe9sum\xe9 & na\xefve”
      0x93, 0x43, 0x61, 0x66, 0xe9, 0x20, 0x97, 0x20, 0x72, 0xe9, 0x73, 0x75, 0x6d, 0xe9, 0x20,
      0x26, 0x20, 0x6e, 0x61, 0xef, 0x76, 0x65, 0x94, 0x0a,
    ]);

    const manualDecoded = decodeWithEncoding(win1252Bytes, "windows-1252");
    expect(manualDecoded).toContain("“Café — résumé & naïve”");

    const docWithOverride = parseSubtitleBytes(win1252Bytes, "legacy.srt", {
      encoding: "windows-1252",
    });
    expect(docWithOverride.detectedEncoding).toBe("windows-1252");
    expect(docWithOverride.encodingNeedsReview).toBe(false);
    expect(docWithOverride.cues).toHaveLength(1);
    expect(docWithOverride.cues[0].plainText).toBe("“Café — résumé & naïve”");

    // Auto-detection on longer Windows-1252 text should never crash and returns candidates
    const autoResult = detectAndDecode(win1252Bytes);
    expect(autoResult.candidates).toContain("windows-1252");
    expect(autoResult.text.length).toBeGreaterThan(0);
  });

  it("flags needsReview when replacement characters appear", () => {
    // Invalid UTF-8 lone continuation bytes forced through utf-8 decoder
    const brokenBytes = new Uint8Array([0xff, 0xfe, 0x00, 0x00, 0x80, 0x81, 0x82]);
    const doc = parseSubtitleBytes(brokenBytes, "corrupt.srt", { encoding: "utf-8" });
    expect(doc.encodingNeedsReview).toBe(true);
    expect(doc.warnings.some((w) => w.code === "ENCODING_NEEDS_REVIEW")).toBe(true);
  });
});

describe("Hostile SRT parsing & sanitization", () => {
  it("parses dots in ms, missing indices, extra blank lines, quarantines malformed blocks, and preserves --> in dialogue", () => {
    const hostileSrt = [
      "",
      "",
      "00:00:01.250 --> 00:00:03.500",
      "First cue missing index with dot ms",
      "",
      "",
      "2",
      "00:00:04,000 --> 00:00:xx,000",
      "This block has a broken timestamp and must be quarantined",
      "",
      "GARBAGE BLOCK WITHOUT TIMESTAMPS",
      "Still garbage",
      "",
      "not-a-number",
      "00:00:05,000 --> 00:00:08,200",
      "<i>Step 1 --> Step 2</i>",
      "Second line of cue",
      "",
    ].join("\n");

    const doc = parseSubtitleBytes(utf8Bytes(hostileSrt), "hostile.srt");
    expect(doc.sourceFormat).toBe("srt");
    expect(doc.cues).toHaveLength(2);

    expect(doc.cues[0].index).toBe(1);
    expect(doc.cues[0].startMs).toBe(1250);
    expect(doc.cues[0].endMs).toBe(3500);
    expect(doc.cues[0].plainText).toBe("First cue missing index with dot ms");

    expect(doc.cues[1].index).toBe(2);
    expect(doc.cues[1].startMs).toBe(5000);
    expect(doc.cues[1].endMs).toBe(8200);
    expect(doc.cues[1].rawText).toBe("<i>Step 1 --> Step 2</i>\nSecond line of cue");
    expect(doc.cues[1].plainText).toBe("Step 1 --> Step 2\nSecond line of cue");

    expect(doc.warnings.some((w) => w.code === "SRT_INVALID_TIMESTAMP")).toBe(true);
    expect(doc.warnings.some((w) => w.code === "SRT_MALFORMED_BLOCK")).toBe(true);
    expect(doc.warnings.some((w) => w.code === "SRT_BROKEN_INDEX")).toBe(true);

    // Serializing back to SRT must sanitize bare `-->` inside dialogue lines
    const exported = serializeSubtitle(doc, { format: "srt" });
    const dialogueLines = exported.content
      .split("\n")
      .filter((line) => line.includes("Step 1"));
    expect(dialogueLines).toHaveLength(1);
    expect(dialogueLines[0]).not.toContain("-->");
    expect(dialogueLines[0]).toContain("-- >");
  });
});

describe("Format-specific parsers (VTT, ASS, SBV, SUB, TTML)", () => {
  it("parses WebVTT preserving header, STYLE/NOTE/REGION blocks, MM:SS.mmm, and cue settings", () => {
    const vtt = [
      "WEBVTT - Demo Track",
      "Kind: captions",
      "Language: en",
      "",
      "STYLE",
      "::cue(.yellow) { color: yellow; }",
      "",
      "NOTE This is a translator note",
      "spanning two lines",
      "",
      "intro-1",
      "01:02.500 --> 01:05.000 align:start position:10%",
      "<v Alice><c.yellow>Hello &amp; welcome!</c></v>",
      "",
      "00:02:10.000 --> 00:02:12.750",
      "Second cue with HH:MM:SS.mmm",
      "",
    ].join("\n");

    const doc = parseSubtitleBytes(utf8Bytes(vtt), "sample.vtt");
    expect(doc.sourceFormat).toBe("vtt");
    expect(doc.rawMetadata.vttHeader).toContain("WEBVTT - Demo Track");
    expect(doc.rawMetadata.vttHeader).toContain("Language: en");
    expect(doc.rawMetadata.vttBlocks).toHaveLength(2);
    expect(doc.rawMetadata.vttBlocks?.[0]).toContain("STYLE");
    expect(doc.rawMetadata.vttBlocks?.[1]).toContain("NOTE This is a translator note");

    expect(doc.cues).toHaveLength(2);
    expect(doc.cues[0].startMs).toBe(62500);
    expect(doc.cues[0].endMs).toBe(65000);
    expect(doc.cues[0].speaker).toBe("Alice");
    expect(doc.cues[0].plainText).toBe("Hello & welcome!");
    expect(doc.cues[0].meta?.vttId).toBe("intro-1");
    expect(doc.cues[0].meta?.vttSettings).toBe("align:start position:10%");

    expect(doc.cues[1].startMs).toBe(130000);
    expect(doc.cues[1].endMs).toBe(132750);
  });

  it("parses ASS preserving [V4+ Styles], dynamic Format columns, commas in text, \\N breaks, and stripping {...} in plainText", () => {
    const ass = [
      "[Script Info]",
      "Title: Anime Episode 1",
      "ScriptType: v4.00+",
      "PlayResX: 1920",
      "PlayResY: 1080",
      "",
      "[V4+ Styles]",
      "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
      "Style: Main,Noto Sans,54,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,30,30,30,1",
      "",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: 0,0:00:01.20,0:00:04.85,Main,Kenji,0,0,0,,{\\an8}{\\i1}Wait, stop, listen!\\NDon't move, please.{\\i0}",
      "Dialogue: broken-line-without-enough-commas",
      "Dialogue: 1,0:00:05.00,0:00:07.50,Main,,10,10,20,,Simple line",
      "",
    ].join("\n");

    const doc = parseSubtitleBytes(utf8Bytes(ass), "episode.ass");
    expect(doc.sourceFormat).toBe("ass");
    expect(doc.rawMetadata.assHeader).toContain("Title: Anime Episode 1");
    expect(doc.rawMetadata.assStyles).toContain("Style: Main,Noto Sans,54");
    expect(doc.rawMetadata.assEventsFormat).toContain("Format: Layer, Start, End");

    expect(doc.cues).toHaveLength(2);
    expect(doc.warnings.some((w) => w.code === "ASS_MALFORMED_DIALOGUE")).toBe(true);

    expect(doc.cues[0].startMs).toBe(1200);
    expect(doc.cues[0].endMs).toBe(4850);
    expect(doc.cues[0].styleRef).toBe("Main");
    expect(doc.cues[0].speaker).toBe("Kenji");
    expect(doc.cues[0].rawText).toBe("{\\an8}{\\i1}Wait, stop, listen!\nDon't move, please.{\\i0}");
    expect(doc.cues[0].plainText).toBe("Wait, stop, listen!\nDon't move, please.");

    expect(doc.cues[1].startMs).toBe(5000);
    expect(doc.cues[1].endMs).toBe(7500);
  });

  it("parses YouTube SBV files", () => {
    const sbv = [
      "0:00:01.500,0:00:04.250",
      "Welcome to the channel!",
      "Subscribe below.",
      "",
      "0:00:05.000,0:00:08.000",
      "Let's begin.",
      "",
    ].join("\n");

    const doc = parseSubtitleBytes(utf8Bytes(sbv), "captions.sbv");
    expect(doc.sourceFormat).toBe("sbv");
    expect(doc.cues).toHaveLength(2);
    expect(doc.cues[0].startMs).toBe(1500);
    expect(doc.cues[0].endMs).toBe(4250);
    expect(doc.cues[0].plainText).toBe("Welcome to the channel!\nSubscribe below.");
  });

  it("parses MicroDVD SUB with configurable FPS and | line breaks", () => {
    const sub = [
      "{25}{75}{y:i}Line one|Line two",
      "{100}{150}Second cue",
      "BAD LINE",
    ].join("\n");

    const doc = parseSubtitleBytes(utf8Bytes(sub), "movie.sub", { fps: 25 });
    expect(doc.sourceFormat).toBe("sub");
    expect(doc.fps).toBe(25);
    expect(doc.cues).toHaveLength(2);
    expect(doc.cues[0].startMs).toBe(1000);
    expect(doc.cues[0].endMs).toBe(3000);
    expect(doc.cues[0].rawText).toBe("{y:i}Line one\nLine two");
    expect(doc.cues[0].plainText).toBe("Line one\nLine two");
    expect(doc.cues[1].startMs).toBe(4000);
    expect(doc.cues[1].endMs).toBe(6000);
    expect(doc.warnings.some((w) => w.code === "SUB_MALFORMED_LINE")).toBe(true);
  });

  it("parses TTML/DFXP with begin/end, dur, frame timestamps, offset times, <br/>, and XML entities", () => {
    const ttml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<tt xmlns="http://www.w3.org/ns/ttml" ttp:frameRate="25" xmlns:ttp="http://www.w3.org/ns/ttml#parameter">',
      "  <head><styling/></head>",
      "  <body>",
      "    <div>",
      '      <p begin="00:00:01.000" end="00:00:03.500">Tom &amp; Jerry<br/>&lt;Best Friends&gt;</p>',
      '      <p begin="12.5s" dur="2500ms">Offset &quot;quoted&quot; &apos;text&apos;</p>',
      '      <p begin="00:00:20:10" end="00:00:22:00">Frame timed</p>',
      '      <p begin="bad-time">Quarantined cue</p>',
      "    </div>",
      "  </body>",
      "</tt>",
    ].join("\n");

    const doc = parseSubtitleBytes(utf8Bytes(ttml), "broadcast.dfxp");
    expect(doc.sourceFormat).toBe("ttml");
    expect(doc.rawMetadata.ttmlHeader).toContain("<head><styling/></head>");
    expect(doc.cues).toHaveLength(3);
    expect(doc.warnings.some((w) => w.code === "TTML_INVALID_TIMESTAMP")).toBe(true);

    expect(doc.cues[0].startMs).toBe(1000);
    expect(doc.cues[0].endMs).toBe(3500);
    expect(doc.cues[0].plainText).toBe("Tom & Jerry\n<Best Friends>");

    expect(doc.cues[1].startMs).toBe(12500);
    expect(doc.cues[1].endMs).toBe(15000);
    expect(doc.cues[1].plainText).toBe(`Offset "quoted" 'text'`);

    // 20s + 10/25s = 20400ms
    expect(doc.cues[2].startMs).toBe(20400);
    expect(doc.cues[2].endMs).toBe(22000);
    expect(doc.cues[2].plainText).toBe("Frame timed");
  });

  it("sniffs format from content even when file extension is misleading", () => {
    expect(detectFormat("WEBVTT\n\n00:01.000 --> 00:02.000\nHi", "wrong.srt")).toBe("vtt");
    expect(detectFormat("[Script Info]\nScriptType: v4.00+", "wrong.txt")).toBe("ass");
    expect(detectFormat("{10}{50}Hello", "wrong.srt")).toBe("sub");
    expect(detectFormat("0:00:01.000,0:00:03.000\nHello", "wrong.txt")).toBe("sbv");
  });
});

describe("Cross-format conversions and bilingual exports", () => {
  const sampleSrt = [
    "1",
    "00:00:01,000 --> 00:00:03,500",
    "<i>Hello, world!</i>",
    'She said "hi"',
    "",
    "2",
    "00:00:04,000 --> 00:00:06,250",
    "A & B < C",
    "",
  ].join("\n");

  it("converts ASS -> SRT stripping ASS override tags", () => {
    const ass = [
      "[Script Info]",
      "ScriptType: v4.00+",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,{\\an8}{\\b1}Bold Title\\NSecond Line{\\b0}",
    ].join("\n");

    const doc = parseSubtitleBytes(utf8Bytes(ass), "in.ass");
    const srtOut = serializeSubtitle(doc, { format: "srt" });

    expect(srtOut.extension).toBe("srt");
    expect(srtOut.content).toContain("00:00:01,000 --> 00:00:03,500");
    expect(srtOut.content).toContain("Bold Title\nSecond Line");
    expect(srtOut.content).not.toContain("{\\an8}");
  });

  it("converts VTT -> SRT and SRT -> VTT -> ASS -> TTML -> SBV -> SUB", () => {
    const vttDoc = parseSubtitleBytes(
      utf8Bytes("WEBVTT\n\n00:01.000 --> 00:02.500\nFrom VTT\n"),
      "in.vtt"
    );
    const vttToSrt = serializeSubtitle(vttDoc, { format: "srt" });
    expect(vttToSrt.content).toContain("1\n00:00:01,000 --> 00:00:02,500\nFrom VTT");

    const srtDoc = parseSubtitleBytes(utf8Bytes(sampleSrt), "in.srt");

    const toVtt = serializeSubtitle(srtDoc, { format: "vtt" });
    expect(toVtt.content.startsWith("WEBVTT")).toBe(true);
    expect(toVtt.content).toContain("00:00:01.000 --> 00:00:03.500");

    const toAss = serializeSubtitle(srtDoc, { format: "ass" });
    expect(toAss.content).toContain("[V4+ Styles]");
    expect(toAss.content).toContain("Dialogue: 0,0:00:01.00,0:00:03.50,Default");
    expect(toAss.content).toContain("\\NShe said");

    const toTtml = serializeSubtitle(srtDoc, { format: "ttml" });
    expect(toTtml.content).toContain("<br/>");
    expect(toTtml.content).toContain("A &amp; B &lt; C");

    const toSbv = serializeSubtitle(srtDoc, { format: "sbv" });
    expect(toSbv.content).toContain("0:00:01.000,0:00:03.500");

    const toSub = serializeSubtitle(srtDoc, { format: "sub", fps: 25 });
    expect(toSub.content).toContain("{25}{88}");
    expect(toSub.content).toContain("|");
  });

  it("converts SRT -> CSV (RFC-4180), TXT (clean dialogue), and JSON", () => {
    const doc = parseSubtitleBytes(utf8Bytes(sampleSrt), "in.srt");
    doc.cues[0].translatedText = "Hola, mundo!";
    doc.cues[1].translatedText = "A y B < C";

    const csv = serializeSubtitle(doc, { format: "csv", stripFormatting: true });
    expect(csv.extension).toBe("csv");
    expect(csv.content.startsWith("Index,Start,End,Source,Target\n")).toBe(true);
    // Field with comma, newline, and double quotes must be RFC-4180 quoted with doubled quotes
    expect(csv.content).toContain('"Hello, world!\nShe said ""hi"""');
    expect(csv.content).toContain('"Hola, mundo!"');

    const txt = serializeSubtitle(doc, { format: "txt" });
    expect(txt.content).not.toContain("<i>");
    expect(txt.content).toContain("Hello, world!\nShe said \"hi\"");
    expect(txt.content).toContain("A & B < C");

    const json = serializeSubtitle(doc, { format: "json" });
    const parsedJson = JSON.parse(json.content) as {
      fileName: string;
      cues: Array<{ index: number; translatedText?: string; plainText: string }>;
    };
    expect(parsedJson.fileName).toBe("in.srt");
    expect(parsedJson.cues).toHaveLength(2);
    expect(parsedJson.cues[0].translatedText).toBe("Hola, mundo!");
  });

  it("exports bilingual stacked-source-top, stacked-target-top, and ass-dual modes", () => {
    const doc = parseSubtitleBytes(utf8Bytes(sampleSrt), "bilingual.srt");
    doc.cues[0].translatedText = "Bonjour, monde !";
    doc.cues[1].translatedText = "A et B < C";

    const stackedSourceTop = serializeSubtitle(doc, {
      format: "srt",
      bilingualMode: "stacked-source-top",
      stripFormatting: true,
    });
    expect(stackedSourceTop.content).toContain(
      'Hello, world!\nShe said "hi"\nBonjour, monde !'
    );

    const stackedTargetTop = serializeSubtitle(doc, {
      format: "vtt",
      bilingualMode: "stacked-target-top",
      stripFormatting: true,
    });
    expect(stackedTargetTop.content).toContain("A et B < C\nA & B < C");

    const assDual = serializeSubtitle(doc, {
      format: "ass",
      bilingualMode: "ass-dual",
      stripFormatting: true,
      lineEnding: "\r\n",
      includeBom: true,
    });
    expect(assDual.content.startsWith("\uFEFF")).toBe(true);
    expect(assDual.content).toContain("\r\n");
    expect(assDual.content).toContain("Style: Default,");
    expect(assDual.content).toContain("Style: Secondary,");
    // Default (Alignment 2, Fontsize 52) at bottom, Secondary (Alignment 8, Fontsize 38) at top
    expect(assDual.content).toMatch(/Style: Default,[^,]+,52,.*,2,\d+,\d+,\d+,1/);
    expect(assDual.content).toMatch(/Style: Secondary,[^,]+,38,.*,8,\d+,\d+,\d+,1/);
    expect(assDual.content).toContain(
      "Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,Bonjour, monde !"
    );
    expect(assDual.content).toContain(
      'Dialogue: 0,0:00:01.00,0:00:03.50,Secondary,,0,0,0,,Hello, world!\\NShe said "hi"'
    );
  });
});

describe("Round-trip integrity (parse -> serialize -> parse)", () => {
  it("preserves SRT cues and timestamps across round-trip", () => {
    const srt = [
      "1",
      "00:00:01,234 --> 00:00:04,567",
      "<i>Opening line</i>",
      "Second line",
      "",
      "2",
      "01:02:03,005 --> 01:02:07,999",
      "Final line",
      "",
    ].join("\n");

    const first = parseSubtitleBytes(utf8Bytes(srt), "rt.srt");
    const serialized = serializeSubtitle(first, { format: "srt" });
    const second = parseSubtitleBytes(utf8Bytes(serialized.content), "rt.srt");

    expect(second.cues).toHaveLength(first.cues.length);
    for (let i = 0; i < first.cues.length; i += 1) {
      expect(second.cues[i].startMs).toBe(first.cues[i].startMs);
      expect(second.cues[i].endMs).toBe(first.cues[i].endMs);
      expect(second.cues[i].rawText).toBe(first.cues[i].rawText);
      expect(second.cues[i].plainText).toBe(first.cues[i].plainText);
    }
  });

  it("preserves WebVTT header, STYLE/NOTE blocks, cue settings, and timestamps across round-trip", () => {
    const vtt = [
      "WEBVTT - Round Trip",
      "",
      "STYLE",
      "::cue { background-color: black; }",
      "",
      "NOTE Keep me",
      "",
      "cue-a",
      "00:00:01.500 --> 00:00:04.000 align:middle line:80%",
      "Line 1\nLine 2",
      "",
    ].join("\n");

    const first = parseSubtitleBytes(utf8Bytes(vtt), "rt.vtt");
    const serialized = serializeSubtitle(first, { format: "vtt" });
    const second = parseSubtitleBytes(utf8Bytes(serialized.content), "rt.vtt");

    expect(second.rawMetadata.vttHeader).toBe(first.rawMetadata.vttHeader);
    expect(second.rawMetadata.vttBlocks).toEqual(first.rawMetadata.vttBlocks);
    expect(second.cues).toHaveLength(1);
    expect(second.cues[0].startMs).toBe(1500);
    expect(second.cues[0].endMs).toBe(4000);
    expect(second.cues[0].meta?.vttId).toBe("cue-a");
    expect(second.cues[0].meta?.vttSettings).toBe("align:middle line:80%");
    expect(second.cues[0].plainText).toBe("Line 1\nLine 2");
  });

  it("preserves ASS [Script Info], [V4+ Styles], override tags, speaker, styleRef, and commas across round-trip", () => {
    const ass = [
      "[Script Info]",
      "Title: Round Trip ASS",
      "ScriptType: v4.00+",
      "PlayResX: 1280",
      "PlayResY: 720",
      "",
      "[V4+ Styles]",
      "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
      "Style: Hero,Arial,42,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,20,20,20,1",
      "",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: 2,0:00:01.25,0:00:05.90,Hero,Aiko,15,15,25,,{\\i1}One, two, three!\\NFour, five.{\\i0}",
      "",
    ].join("\n");

    const first = parseSubtitleBytes(utf8Bytes(ass), "rt.ass");
    const serialized = serializeSubtitle(first, { format: "ass" });
    const second = parseSubtitleBytes(utf8Bytes(serialized.content), "rt.ass");

    expect(second.rawMetadata.assHeader).toBe(first.rawMetadata.assHeader);
    expect(second.rawMetadata.assStyles).toBe(first.rawMetadata.assStyles);
    expect(second.cues).toHaveLength(1);
    expect(second.cues[0].startMs).toBe(first.cues[0].startMs);
    expect(second.cues[0].endMs).toBe(first.cues[0].endMs);
    expect(second.cues[0].styleRef).toBe("Hero");
    expect(second.cues[0].speaker).toBe("Aiko");
    expect(second.cues[0].rawText).toBe(first.cues[0].rawText);
    expect(second.cues[0].plainText).toBe("One, two, three!\nFour, five.");
  });
});
