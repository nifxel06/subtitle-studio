import { describe, expect, it } from "vitest";
import * as subtitleTypes from "@/lib/subtitles/types";

describe("Subtitle Studio Vitest setup", () => {
  it("resolves @/* path aliases and executes tests", () => {
    expect(subtitleTypes).toBeDefined();
    expect(typeof subtitleTypes).toBe("object");
  });
});
