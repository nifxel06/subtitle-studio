import { describe, expect, it, vi } from "vitest";
import {
  LATEST_RELEASE_API_URL,
  checkForAppUpdate,
  compareSemver,
  isTrustedReleaseUrl,
  parseSemver,
} from "./updateCheck";

describe("SemVer parsing & comparison (updateCheck)", () => {
  it("parses standard, v-prefixed, prerelease, and build-metadata versions", () => {
    expect(parseSemver("v2.0.1")).toEqual({
      major: 2,
      minor: 0,
      patch: 1,
      prerelease: [],
      normalized: "2.0.1",
    });
    expect(parseSemver("2.0.0-rc.1+build.42")).toEqual({
      major: 2,
      minor: 0,
      patch: 0,
      prerelease: ["rc", "1"],
      normalized: "2.0.0-rc.1",
    });
    expect(parseSemver("")).toBeNull();
    expect(parseSemver("latest")).toBeNull();
    expect(parseSemver("2.0")).toBeNull();
    expect(parseSemver("v2.0.x")).toBeNull();
  });

  it("compares SemVer versions accurately including prereleases and malformed input", () => {
    expect(compareSemver("v2.0.1", "2.0.0")).toBe(1);
    expect(compareSemver("2.0.0", "v2.0.1")).toBe(-1);
    expect(compareSemver("2.0.0", "2.0.0-rc.1")).toBe(1);
    expect(compareSemver("2.0.0-rc.1", "2.0.0")).toBe(-1);
    expect(compareSemver("2.0.0-rc.10", "2.0.0-rc.2")).toBe(1);
    expect(compareSemver("2.1.0", "2.0.9")).toBe(1);
    expect(compareSemver("v2.0.1", "2.0.1")).toBe(0);
    expect(compareSemver("2.0.0-rc.1", "v2.0.0-rc.1")).toBe(0);
    expect(compareSemver("not-a-version", "2.0.1")).toBeNull();
    expect(compareSemver("2.0.1", "2.0")).toBeNull();
  });

  it("validates official Subtitle Studio GitHub Release URLs strictly", () => {
    expect(
      isTrustedReleaseUrl(
        "https://github.com/nifxel06/subtitle-studio/releases/tag/v2.0.1"
      )
    ).toBe(true);
    expect(
      isTrustedReleaseUrl("https://evil.example.com/releases/tag/v2.0.1")
    ).toBe(false);
    expect(
      isTrustedReleaseUrl(
        "https://github.com/other-user/subtitle-studio/releases/tag/v2.0.1"
      )
    ).toBe(false);
    expect(
      isTrustedReleaseUrl(
        "http://github.com/nifxel06/subtitle-studio/releases/tag/v2.0.1"
      )
    ).toBe(false);
    expect(
      isTrustedReleaseUrl(
        "javascript:alert(1)//https://github.com/nifxel06/subtitle-studio/releases/"
      )
    ).toBe(false);
  });
});

describe("checkForAppUpdate (opt-in manual check)", () => {
  it("reports update-available when latest GitHub Release is newer", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(LATEST_RELEASE_API_URL);
      const headers = new Headers(init?.headers);
      expect(headers.get("Accept")).toBe("application/vnd.github+json");
      return new Response(
        JSON.stringify({
          tag_name: "v2.1.0",
          html_url:
            "https://github.com/nifxel06/subtitle-studio/releases/tag/v2.1.0",
          published_at: "2027-01-15T10:00:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const result = await checkForAppUpdate("2.0.1", fetchMock);
    expect(result).toEqual({
      status: "update-available",
      currentVersion: "2.0.1",
      latestVersion: "2.1.0",
      releaseUrl:
        "https://github.com/nifxel06/subtitle-studio/releases/tag/v2.1.0",
      publishedAt: "2027-01-15T10:00:00Z",
    });
  });

  it("reports up-to-date when current version matches or exceeds latest release", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          tag_name: "v2.0.1",
          html_url:
            "https://github.com/nifxel06/subtitle-studio/releases/tag/v2.0.1",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const same = await checkForAppUpdate("2.0.1", fetchMock);
    expect(same).toEqual({
      status: "up-to-date",
      currentVersion: "2.0.1",
      latestVersion: "2.0.1",
      releaseUrl:
        "https://github.com/nifxel06/subtitle-studio/releases/tag/v2.0.1",
    });

    const newerLocal = await checkForAppUpdate("2.1.0", fetchMock);
    expect(newerLocal.status).toBe("up-to-date");
  });

  it("handles HTTP errors, rate limits, and network failures gracefully", async () => {
    const rateLimitedFetch = vi.fn(
      async () => new Response("rate limit", { status: 403 })
    ) as unknown as typeof fetch;
    const rateRes = await checkForAppUpdate("2.0.1", rateLimitedFetch);
    expect(rateRes.status).toBe("error");
    if (rateRes.status === "error") {
      expect(rateRes.message.toLowerCase()).toContain("rate limit");
    }

    const serverErrFetch = vi.fn(
      async () => new Response("down", { status: 503 })
    ) as unknown as typeof fetch;
    const serverRes = await checkForAppUpdate("2.0.1", serverErrFetch);
    expect(serverRes.status).toBe("error");
    if (serverRes.status === "error") {
      expect(serverRes.message).toContain("503");
    }

    const offlineFetch = vi.fn(async () => {
      throw new Error("Network offline");
    }) as unknown as typeof fetch;
    const offlineRes = await checkForAppUpdate("2.0.1", offlineFetch);
    expect(offlineRes.status).toBe("error");
    if (offlineRes.status === "error") {
      expect(offlineRes.message).toContain("Network offline");
    }
  });

  it("rejects untrusted non-GitHub html_url values", async () => {
    const untrustedFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          tag_name: "v2.9.9",
          html_url: "https://phishing.example.com/subtitle-studio/v2.9.9",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const result = await checkForAppUpdate("2.0.1", untrustedFetch);
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.message.toLowerCase()).toContain("untrusted");
    }
  });
});
