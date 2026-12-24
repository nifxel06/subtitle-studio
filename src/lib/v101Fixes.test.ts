import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as mtProxyPost } from "@/app/api/mt-proxy/route";
import {
  resetProxyRateLimiter,
  translateBatchWithMt,
  validateProxyOrigin,
} from "@/lib/ai/mt";
import { compareEnginesOnSample } from "@/lib/ai/pipeline";
import { AiProviderError, callProvider } from "@/lib/ai/providers";
import {
  LocalProfileStorageAdapter,
  clearAllKeys,
  loadMtConfig,
  loadProviderConfig,
  setStorageMode,
  type StudioProfile,
} from "@/lib/storage";
import {
  parseAss,
  parseLrc,
  parseSbv,
  parseSmi,
  parseSrt,
  parseSub,
  parseSubtitleBytes,
  parseTtml,
  parseVtt,
} from "@/lib/subtitles/parsers";
import { serializeSubtitle } from "@/lib/subtitles/serializers";
import { autoRepair } from "@/lib/subtitles/tools";
import {
  applyAutoRtlMarks,
  formatAssTimestamp,
  formatSbvTimestamp,
  formatSrtTimestamp,
  formatVttTimestamp,
  unescapeXmlEntities,
} from "@/lib/subtitles/utils";

afterEach(() => {
  vi.unstubAllGlobals();
  resetProxyRateLimiter();
  clearAllKeys();
});

describe("v1.0.1 — Reverse-Proxy Origin Validation & /api/mt-proxy Hardening", () => {
  it("accepts Traefik/Pangolin X-Forwarded-Host with explicit default :443 port", () => {
    const headers = new Headers({
      host: "127.0.0.1:3000",
      "x-forwarded-host": "subtitlestudio.nifael06.site:443",
      "x-forwarded-proto": "https",
      origin: "https://subtitlestudio.nifael06.site",
    });
    expect(validateProxyOrigin(headers)).toEqual({ ok: true });
  });

  it("accepts RFC 7239 Forwarded header behind reverse proxy", () => {
    const headers = new Headers({
      host: "127.0.0.1:3000",
      forwarded: 'for=203.0.113.5;proto=https;host="subtitlestudio.nifael06.site:443"',
      origin: "https://subtitlestudio.nifael06.site",
    });
    expect(validateProxyOrigin(headers)).toEqual({ ok: true });
  });

  it("still rejects foreign Origin even when X-Forwarded-Host is set", () => {
    const headers = new Headers({
      host: "127.0.0.1:3000",
      "x-forwarded-host": "subtitlestudio.nifael06.site:443",
      "x-forwarded-proto": "https",
      origin: "https://evil.example.com",
    });
    const res = validateProxyOrigin(headers);
    expect(res.ok).toBe(false);
  });

  it("wraps upstream HTML 502/429 pages, 3xx redirects, and non-JSON 2xx responses into structured JSON errors", async () => {
    // 1. HTML 429 error with Retry-After
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<html><body>Too Many Requests</body></html>", {
            status: 429,
            headers: {
              "Content-Type": "text/html",
              "Retry-After": "12",
            },
          })
      )
    );

    const makeReq = () =>
      new Request("https://subtitlestudio.nifael06.site/api/mt-proxy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-host": "subtitlestudio.nifael06.site:443",
          "x-forwarded-proto": "https",
          origin: "https://subtitlestudio.nifael06.site",
        },
        body: JSON.stringify({
          targetUrl: "https://api-free.deepl.com/v2/translate",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "DeepL-Auth-Key test",
          },
          body: JSON.stringify({ text: ["Hi"], target_lang: "MS" }),
        }),
      });

    const res429 = await mtProxyPost(makeReq());
    expect(res429.status).toBe(429);
    expect(res429.headers.get("retry-after")).toBe("12");
    expect(res429.headers.get("cache-control")).toBe("no-store");
    const json429 = (await res429.json()) as { error?: string };
    expect(json429.error).toMatch(/rate limit/i);

    // 2. Unexpected 302 redirect -> 502 structured JSON
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("", {
            status: 302,
            headers: { Location: "https://evil.example.com" },
          })
      )
    );
    const res302 = await mtProxyPost(makeReq());
    expect(res302.status).toBe(502);
    const json302 = (await res302.json()) as { error?: string };
    expect(json302.error).toMatch(/redirect/i);

    // 3. 200 OK with HTML maintenance page -> 502 structured JSON
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<!doctype html><html>Maintenance</html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          })
      )
    );
    const resHtml200 = await mtProxyPost(makeReq());
    expect(resHtml200.status).toBe(502);
    const jsonHtml200 = (await resHtml200.json()) as { error?: string };
    expect(jsonHtml200.error).toMatch(/non-JSON/i);
  });
});

describe("v1.0.1 — AI/MT Error Classification & Abort Safety", () => {
  it("throws clean AiProviderError instead of SyntaxError when MT returns non-JSON 200", async () => {
    const htmlFetch = vi.fn(
      async () =>
        new Response("<html>Gateway maintenance</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        })
    ) as unknown as typeof fetch;

    await expect(
      translateBatchWithMt(
        ["Hello"],
        "en",
        "ms",
        { provider: "mymemory", speedPreset: "balanced" },
        { fetchFn: htmlFetch }
      )
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AiProviderError &&
        err.code === "server" &&
        /non-JSON/i.test(err.message)
    );
  });

  it("gives actionable message on AI HTTP 404 and empty completion content", async () => {
    const fetch404 = vi.fn(
      async () => new Response("<html>404 Not Found</html>", { status: 404 })
    ) as unknown as typeof fetch;

    await expect(
      callProvider(
        {
          provider: "openai",
          apiKey: "sk-test",
          model: "nonexistent-model",
          speedPreset: "balanced",
          maxSpendUsd: 0.5,
        },
        [{ role: "user", content: "Hi" }],
        { fetchFn: fetch404 }
      )
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AiProviderError &&
        err.status === 404 &&
        /Model or endpoint not found/i.test(err.message)
    );

    const fetchEmpty = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "   " } }],
            usage: { prompt_tokens: 5, completion_tokens: 0 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
    ) as unknown as typeof fetch;

    await expect(
      callProvider(
        {
          provider: "openai",
          apiKey: "sk-test",
          model: "gpt-5.4-mini",
          speedPreset: "balanced",
          maxSpendUsd: 0.5,
        },
        [{ role: "user", content: "Hi" }],
        { fetchFn: fetchEmpty }
      )
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AiProviderError &&
        err.code === "server" &&
        /empty response/i.test(err.message)
    );
  });

  it("propagates AbortSignal cleanly in compareEnginesOnSample", async () => {
    const controller = new AbortController();
    controller.abort();

    const doc = parseSubtitleBytes(
      new TextEncoder().encode("1\n00:00:01,000 --> 00:00:03,000\nHello world\n"),
      "sample.srt"
    );

    await expect(
      compareEnginesOnSample({
        doc,
        sourceLang: "en",
        targetLang: "ms",
        mtConfig: { provider: "mymemory", speedPreset: "balanced" },
        aiConfig: {
          provider: "openai",
          apiKey: "sk-test",
          model: "gpt-5.4-mini",
          speedPreset: "balanced",
          maxSpendUsd: 0.5,
        },
        signal: controller.signal,
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError")
    );
  });
});

describe("v1.0.1 — Corrupted Storage & Active Profile Deletion Resilience", () => {
  it("recovers safely from corrupted localStorage JSON, null configs, and non-string models", () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;

    vi.stubGlobal("window", {
      localStorage: fakeStorage,
      sessionStorage: fakeStorage,
    });

    setStorageMode("local");

    // Malformed JSON
    fakeStorage.setItem("subtitle_studio_provider_configs", "{broken json");
    expect(loadProviderConfig()).toBeNull();

    // Null configs object
    fakeStorage.setItem(
      "subtitle_studio_provider_configs",
      JSON.stringify({ activeProvider: "gemini", configs: null })
    );
    expect(loadProviderConfig()).toBeNull();

    // Non-string model and NaN spend cap
    fakeStorage.setItem(
      "subtitle_studio_provider_configs",
      JSON.stringify({
        activeProvider: "gemini",
        configs: {
          gemini: {
            provider: "gemini",
            apiKey: 12345,
            model: null,
            speedPreset: "balanced",
            maxSpendUsd: "not-a-number",
          },
        },
      })
    );
    const loaded = loadProviderConfig();
    expect(loaded).not.toBeNull();
    expect(loaded?.model).toBe("");
    expect(loaded?.apiKey).toBe("");
    expect(loaded?.maxSpendUsd).toBe(0.5);

    // Corrupted MT configs
    fakeStorage.setItem(
      "subtitle_studio_mt_configs",
      JSON.stringify({ activeProvider: "deepl", configs: [] })
    );
    expect(loadMtConfig()).toBeNull();
  });

  it("clears activeProfileId cleanly when deleting the currently active profile", async () => {
    const adapter = new LocalProfileStorageAdapter();
    const profile: StudioProfile = {
      id: "11111111-1111-4111-8111-111111111111",
      schemaVersion: 1,
      name: "Active Test Profile",
      engineMode: "ai",
      defaultSourceLang: "en",
      defaultTargetLang: "ms",
      qcProfile: "youtube",
      ownerId: null,
      syncStatus: "local-only",
      revision: 1,
      createdAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
    };

    await adapter.upsertProfile(profile);
    await adapter.setActiveProfileId(profile.id);
    expect(await adapter.getActiveProfileId()).toBe(profile.id);

    await adapter.deleteProfile(profile.id);
    expect(await adapter.getActiveProfileId()).toBeNull();
    expect(await adapter.listProfiles()).toHaveLength(0);
  });
});

describe("v1.0.1 — Subtitle Parser, Repair & Export Edge Cases", () => {
  it("handles leading UTF-8 BOM and CRLF/CR line endings across direct parser calls", () => {
    const bomSrt = "\uFEFF1\r\n00:00:01,000 --> 00:00:03,000\r\nLine 1\r\nLine 2\r\n";
    const srtRes = parseSrt(bomSrt);
    expect(srtRes.cues).toHaveLength(1);
    expect(srtRes.cues[0].rawText).toBe("Line 1\nLine 2");
    expect(srtRes.cues[0].rawText).not.toContain("\r");

    const bomVtt = "\uFEFFWEBVTT\r\r00:00:01.000 --> 00:00:03.000\rHello Mac CR\r";
    const vttRes = parseVtt(bomVtt);
    expect(vttRes.warnings).toHaveLength(0);
    expect(vttRes.cues).toHaveLength(1);
    expect(vttRes.cues[0].plainText).toBe("Hello Mac CR");

    const bomAss =
      "\uFEFF[Script Info]\r\nTitle: Test\r\n[Events]\r\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\r\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\an8}Hi\r\n";
    const assRes = parseAss(bomAss);
    expect(assRes.cues).toHaveLength(1);
    expect(assRes.cues[0].plainText).toBe("Hi");

    const bomSbv = "\uFEFF0:00:01.000,0:00:02.500\r\nHello SBV\r\n";
    expect(parseSbv(bomSbv).cues[0].plainText).toBe("Hello SBV");

    const bomSub = "\uFEFF{24}{48}Hello|MicroDVD\r\n";
    expect(parseSub(bomSub, 24).cues[0].plainText).toBe("Hello\nMicroDVD");

    const bomTtml =
      '\uFEFF<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="1s" end="3s">Hello&#99999999;TTML</p></div></body></tt>';
    const ttmlRes = parseTtml(bomTtml);
    expect(ttmlRes.cues).toHaveLength(1);
    expect(ttmlRes.cues[0].plainText).toContain("Hello");

    const bomSmi = "\uFEFF<SAMI><BODY><SYNC Start=1000><P>Hello</SYNC></BODY></SAMI>";
    expect(parseSmi(bomSmi).cues).toHaveLength(1);

    const bomLrc = "\uFEFF[00:01.00]Line one\r\n[00:03.00]Line two\r\n";
    expect(parseLrc(bomLrc).cues).toHaveLength(2);
  });

  it("handles empty and whitespace-only files cleanly without crashing", () => {
    const emptyBytes = new TextEncoder().encode("   \r\n\t  ");
    const doc = parseSubtitleBytes(emptyBytes, "empty.srt");
    expect(doc.cues).toHaveLength(0);
    expect(serializeSubtitle(doc, { format: "srt" }).content).toBe("");
    expect(serializeSubtitle(doc, { format: "vtt" }).content).toContain("WEBVTT");
  });

  it("flags zero-duration cues with INVALID_TIME_RANGE and repairs them cleanly", () => {
    const zeroSrt = "1\n00:00:05,000 --> 00:00:05,000\nZero duration cue\n";
    const parsed = parseSrt(zeroSrt);
    expect(parsed.cues).toHaveLength(1);
    expect(parsed.warnings.some((w) => w.code === "INVALID_TIME_RANGE")).toBe(
      true
    );

    const doc = parseSubtitleBytes(new TextEncoder().encode(zeroSrt), "zero.srt");
    const repaired = autoRepair(doc, { minDurationMs: 1000 });
    expect(repaired.stats.fixedReversed).toBe(1);
    expect(repaired.doc.cues[0].endMs).toBe(6000);
  });

  it("guards unescapeXmlEntities and timestamp formatters against out-of-range and NaN inputs", () => {
    expect(unescapeXmlEntities("&#99999999; &#x110000; &amp;")).toBe(
      "&#99999999; &#x110000; &"
    );
    expect(formatSrtTimestamp(Number.NaN)).toBe("00:00:00,000");
    expect(formatVttTimestamp(Number.POSITIVE_INFINITY)).toBe("00:00:00.000");
    expect(formatAssTimestamp(Number.NaN)).toBe("0:00:00.00");
    expect(formatSbvTimestamp(-500)).toBe("0:00:00.000");
  });

  it("sanitizes commas in ASS speaker names and applies RTL marks cleanly with HTML/ASS tags", () => {
    const doc = parseSubtitleBytes(
      new TextEncoder().encode("1\n00:00:01,000 --> 00:00:04,000\n{\\an8}مرحبا 2026\n"),
      "rtl.ass",
      { format: "srt" }
    );
    doc.sourceFormat = "ass";
    doc.cues[0].speaker = "Smith, John";

    const exported = serializeSubtitle(doc, {
      format: "ass",
      bidiMode: "auto-rtl-marks",
    });

    // Speaker comma must be sanitized so re-parsing ASS yields exact Dialogue text
    const reparsed = parseAss(exported.content);
    expect(reparsed.cues).toHaveLength(1);
    expect(reparsed.cues[0].speaker).toBe("Smith John");
    expect(reparsed.cues[0].rawText).toBe("{\\an8}\u200Fمرحبا 2026");

    // Pure RTL wrapped in HTML <i> tags should NOT get false RLM from Latin tag name "i"
    expect(applyAutoRtlMarks("<i>مرحبا بالعالم</i>")).toBe("<i>مرحبا بالعالم</i>");
  });
});
