import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeDownloadFileName } from "@/lib/download";

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".test.tsx")
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("Automated static security audit", () => {
  const srcRoot = path.resolve(process.cwd(), "src");
  const sourceFiles = collectSourceFiles(srcRoot);

  it("scans all production TypeScript/TSX source files under src/", () => {
    expect(sourceFiles.length).toBeGreaterThan(20);
  });

  it("contains zero unsafe DOM injection or dynamic code execution sinks", () => {
    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: "dangerouslySetInnerHTML", regex: /\bdangerouslySetInnerHTML\b/ },
      { name: ".innerHTML", regex: /\.innerHTML\b/ },
      { name: "eval(", regex: /\beval\s*\(/ },
      { name: "new Function(", regex: /\bnew\s+Function\s*\(/ },
    ];

    const violations: string[] = [];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(process.cwd(), filePath);
      for (const { name, regex } of forbiddenPatterns) {
        if (regex.test(content)) {
          violations.push(`${rel}: forbidden pattern "${name}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("never passes API keys via URL query strings (?key= or &key=)", () => {
    const queryKeyRe = /[?&]key\s*=/i;
    const violations: string[] = [];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(process.cwd(), filePath);
      if (queryKeyRe.test(content)) {
        violations.push(`${rel}: potential API key in URL query string`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("never logs apiKey via console.log, console.info, or console.debug", () => {
    const consoleKeyRe = /console\.(?:log|info|debug)\s*\([^)]*apiKey/i;
    const violations: string[] = [];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(process.cwd(), filePath);
      if (consoleKeyRe.test(content)) {
        violations.push(`${rel}: console logging referencing apiKey`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("sanitizes downloaded filenames against path traversal and OS-illegal characters", () => {
    expect(sanitizeDownloadFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeDownloadFileName('..\\evil\\foo:bar*?"<>|.srt')).toBe(
      "foo_bar______.srt"
    );
    expect(sanitizeDownloadFileName("...")).toBe("subtitles.srt");
    expect(sanitizeDownloadFileName("episode_01.translated.ass")).toBe(
      "episode_01.translated.ass"
    );
  });
});
