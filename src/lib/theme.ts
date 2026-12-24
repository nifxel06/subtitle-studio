export type ThemeMode = "dark" | "light";

export const THEME_STORAGE_KEY = "subtitle-studio-theme";

export const THEME_COLORS: Record<ThemeMode, string> = {
  dark: "#090D16",
  light: "#F8FAFC",
};

/**
 * Minimal static pre-paint script placed inside <head> to apply the persisted
 * theme class, color-scheme, and theme-color meta tag before first paint.
 * Uses only static literals (never user input).
 */
export const THEME_INIT_SCRIPT = `(function(){try{var s=window.localStorage.getItem("${THEME_STORAGE_KEY}");var isLight=s==="light";var root=document.documentElement;root.classList.toggle("dark",!isLight);root.style.colorScheme=isLight?"light":"dark";var meta=document.querySelector('meta[name="theme-color"]');if(meta){meta.setAttribute("content",isLight?"${THEME_COLORS.light}":"${THEME_COLORS.dark}");}}catch(e){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}})();`;

/**
 * Normalize an unknown stored value into a valid ThemeMode, defaulting to "dark".
 */
export function parseThemeMode(raw: unknown): ThemeMode {
  return raw === "light" ? "light" : "dark";
}

/**
 * Safely read the persisted theme preference from localStorage.
 * Defaults to "dark" when running on the server or when localStorage is unavailable/corrupted.
 */
export function readStoredTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    return parseThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "dark";
  }
}

/**
 * Safely persist the user's theme preference to localStorage.
 */
export function writeStoredTheme(theme: ThemeMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota / private-mode security errors
  }
}

/**
 * Apply the theme class, color-scheme, and dynamic <meta name="theme-color"> to the DOM.
 */
export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isDark = theme === "dark";
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = theme;

  const color = THEME_COLORS[theme];
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (metas.length > 0) {
    metas.forEach((meta) => meta.setAttribute("content", color));
  } else if (document.head) {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("content", color);
    document.head.appendChild(meta);
  }
}

/**
 * Persist and apply a specific theme mode.
 */
export function setTheme(theme: ThemeMode): ThemeMode {
  const normalized = parseThemeMode(theme);
  writeStoredTheme(normalized);
  applyThemeToDocument(normalized);
  return normalized;
}

/**
 * Read the currently active theme from the DOM (or storage fallback), flip it,
 * persist it, and apply it immediately.
 */
export function toggleTheme(current?: ThemeMode): ThemeMode {
  let active: ThemeMode;
  if (current) {
    active = parseThemeMode(current);
  } else if (typeof document !== "undefined") {
    active = document.documentElement.classList.contains("dark")
      ? "dark"
      : "light";
  } else {
    active = readStoredTheme();
  }

  const next: ThemeMode = active === "dark" ? "light" : "dark";
  return setTheme(next);
}
