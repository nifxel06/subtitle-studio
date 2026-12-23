import { AiProviderError } from "@/lib/ai/providers/types";
import { resolveSafeFetch } from "@/lib/ai/safeFetch";

const PKCE_VERIFIER_STORAGE_KEY = "subtitle_studio_openrouter_pkce_verifier";

let inMemoryVerifier: string | null = null;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function generateCodeVerifier(): string {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  return toBase64Url(randomBytes);
}

async function computeSha256Challenge(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return toBase64Url(new Uint8Array(digest));
}

function storeVerifier(verifier: string): void {
  inMemoryVerifier = verifier;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(PKCE_VERIFIER_STORAGE_KEY, verifier);
    } catch {
      // Fall back to in-memory storage if sessionStorage is unavailable
    }
  }
}

function loadAndClearVerifier(): string | null {
  let verifier = inMemoryVerifier;
  inMemoryVerifier = null;
  if (typeof window !== "undefined") {
    try {
      const stored = window.sessionStorage.getItem(PKCE_VERIFIER_STORAGE_KEY);
      if (stored) {
        verifier = stored;
      }
      window.sessionStorage.removeItem(PKCE_VERIFIER_STORAGE_KEY);
    } catch {
      // Ignore storage access failures
    }
  }
  return verifier;
}

export interface StartOpenRouterPkceOptions {
  callbackUrl?: string;
  redirect?: boolean;
}

/**
 * Start a browser-native OpenRouter OAuth PKCE flow using Web Crypto SHA-256.
 * Stores the code verifier in sessionStorage and returns the authorization URL.
 */
export async function startOpenRouterPkce(
  options: StartOpenRouterPkceOptions = {}
): Promise<{ authUrl: string; codeChallenge: string }> {
  const callbackUrl =
    options.callbackUrl ??
    (typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}`
      : "http://localhost:3000/");

  const verifier = generateCodeVerifier();
  const codeChallenge = await computeSha256Challenge(verifier);
  storeVerifier(verifier);

  const authUrl =
    `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}` +
    `&code_challenge=${encodeURIComponent(codeChallenge)}` +
    `&code_challenge_method=S256`;

  if (options.redirect && typeof window !== "undefined") {
    window.location.assign(authUrl);
  }

  return { authUrl, codeChallenge };
}

/**
 * Exchange an OpenRouter PKCE authorization code for a user-owned API key.
 */
export async function exchangeOpenRouterPkceCode(
  code: string,
  explicitVerifier?: string
): Promise<{ apiKey: string }> {
  const verifier = explicitVerifier ?? loadAndClearVerifier();
  if (!verifier) {
    throw new AiProviderError(
      "Missing OpenRouter PKCE code verifier in sessionStorage. Please restart the login flow.",
      { code: "auth" }
    );
  }

  const doFetch = resolveSafeFetch();
  const response = await doFetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      code_challenge_method: "S256",
    }),
  });

  const rawText = await response.text();
  if (!response.ok) {
    throw new AiProviderError(
      `OpenRouter PKCE exchange failed (HTTP ${response.status}).`,
      {
        code: response.status === 401 || response.status === 403 ? "auth" : "server",
        status: response.status,
      }
    );
  }

  let parsed: { key?: string };
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new AiProviderError("Malformed response from OpenRouter auth exchange.", {
      code: "server",
      status: response.status,
      cause: err,
    });
  }

  if (!parsed.key || typeof parsed.key !== "string") {
    throw new AiProviderError("OpenRouter auth exchange did not return an API key.", {
      code: "auth",
      status: response.status,
    });
  }

  return { apiKey: parsed.key };
}
