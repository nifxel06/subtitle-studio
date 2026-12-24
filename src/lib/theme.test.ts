import { afterEach, describe, expect, it, vi } from "vitest";
import {
  THEME_COLORS,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  parseThemeMode,
  readStoredTheme,
  setTheme,
  toggleTheme,
  writeStoredTheme,
} from "@/lib/theme";

function createFakeStorage(initial?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

function createFakeDocument(initialDark = true) {
  const classes = new Set<string>(initialDark ? ["dark"] : []);
  const metaAttrs: Record<string, string> = {
    name: "theme-color",
    content: THEME_COLORS.dark,
  };
  const fakeMeta = {
    setAttribute: (k: string, v: string) => {
      metaAttrs[k] = v;
    },
    getAttribute: (k: string) => metaAttrs[k] ?? null,
  };
  const fakeDoc = {
    documentElement: {
      classList: {
        contains: (cls: string) => classes.has(cls),
        add: (cls: string) => classes.add(cls),
        remove: (cls: string) => classes.delete(cls),
        toggle: (cls: string, force?: boolean) => {
          const shouldHave = force !== undefined ? force : !classes.has(cls);
          if (shouldHave) classes.add(cls);
          else classes.delete(cls);
          return shouldHave;
        },
      },
      style: {
        colorScheme: initialDark ? "dark" : "light",
      },
    },
    head: {
      appendChild: vi.fn(),
    },
    querySelectorAll: () => [fakeMeta],
    createElement: () => fakeMeta,
  };
  return { fakeDoc, classes, metaAttrs };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Theme persistence & zero-flash utilities (src/lib/theme.ts)", () => {
  it("defaults to dark mode for unset or corrupted values", () => {
    expect(parseThemeMode(null)).toBe("dark");
    expect(parseThemeMode(undefined)).toBe("dark");
    expect(parseThemeMode("")).toBe("dark");
    expect(parseThemeMode("solarized")).toBe("dark");
    expect(parseThemeMode(123)).toBe("dark");
    expect(parseThemeMode("dark")).toBe("dark");
    expect(parseThemeMode("light")).toBe("light");
  });

  it("defaults safely to dark when window or localStorage is unavailable or throws", () => {
    expect(readStoredTheme()).toBe("dark");

    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("SecurityError: storage blocked");
      },
    });
    expect(readStoredTheme()).toBe("dark");
    expect(() => writeStoredTheme("light")).not.toThrow();
  });

  it("persists, applies, and toggles between dark and light themes cleanly", () => {
    const fakeStorage = createFakeStorage();
    const { fakeDoc, classes, metaAttrs } = createFakeDocument(true);

    vi.stubGlobal("window", { localStorage: fakeStorage });
    vi.stubGlobal("document", fakeDoc);

    // Unset -> defaults to dark
    expect(readStoredTheme()).toBe("dark");

    // Toggle dark -> light
    const afterFirstToggle = toggleTheme();
    expect(afterFirstToggle).toBe("light");
    expect(fakeStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(classes.has("dark")).toBe(false);
    expect(fakeDoc.documentElement.style.colorScheme).toBe("light");
    expect(metaAttrs.content).toBe(THEME_COLORS.light);

    // Toggle light -> dark
    const afterSecondToggle = toggleTheme();
    expect(afterSecondToggle).toBe("dark");
    expect(fakeStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(classes.has("dark")).toBe(true);
    expect(fakeDoc.documentElement.style.colorScheme).toBe("dark");
    expect(metaAttrs.content).toBe(THEME_COLORS.dark);

    // Explicit setTheme + applyThemeToDocument
    setTheme("light");
    expect(readStoredTheme()).toBe("light");
    applyThemeToDocument("dark");
    expect(classes.has("dark")).toBe(true);
    expect(metaAttrs.content).toBe(THEME_COLORS.dark);
  });

  it("exposes a static pre-paint init script referencing THEME_STORAGE_KEY and theme colors", () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_INIT_SCRIPT).toContain(THEME_COLORS.light);
    expect(THEME_INIT_SCRIPT).toContain(THEME_COLORS.dark);
    expect(THEME_INIT_SCRIPT).not.toContain("</script>");
  });
});
