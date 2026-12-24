"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import {
  PROVIDER_DEFAULTS,
  exchangeOpenRouterPkceCode,
} from "@/lib/ai/providers";
import { loadProviderConfig, saveProviderConfig } from "@/lib/storage";

type CallbackStatus = "loading" | "success" | "error";

function OpenRouterCallbackInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const exchangedRef = useRef(false);

  const [status, setStatus] = useState<CallbackStatus>("loading");
  const [message, setMessage] = useState<string>(
    "Completing OpenRouter PKCE sign-in locally in your browser..."
  );

  useEffect(() => {
    if (exchangedRef.current) return;
    exchangedRef.current = true;

    const code = searchParams.get("code");
    const errorParam = searchParams.get("error");

    if (errorParam) {
      queueMicrotask(() => {
        setStatus("error");
        setMessage(`OpenRouter returned an authorization error: ${errorParam}`);
      });
      return;
    }

    if (!code) {
      queueMicrotask(() => {
        setStatus("error");
        setMessage(
          "Missing authorization code in callback URL. Please restart OpenRouter sign-in from Studio."
        );
      });
      return;
    }

    let redirectTimer: ReturnType<typeof setTimeout> | undefined;

    void exchangeOpenRouterPkceCode(code)
      .then(({ apiKey }) => {
        const existing = loadProviderConfig("openrouter");
        const defaults = PROVIDER_DEFAULTS.openrouter;
        saveProviderConfig({
          provider: "openrouter",
          apiKey,
          model: existing?.model || defaults.defaultModel,
          baseUrl: existing?.baseUrl || defaults.defaultBaseUrl,
          speedPreset: existing?.speedPreset || "balanced",
          maxSpendUsd: existing?.maxSpendUsd ?? 2.0,
          inputPricePer1M: existing?.inputPricePer1M ?? defaults.inputPricePer1M,
          outputPricePer1M:
            existing?.outputPricePer1M ?? defaults.outputPricePer1M,
          geminiThinkingLevel:
            existing?.geminiThinkingLevel ?? defaults.defaultThinkingLevel,
        });
        setStatus("success");
        setMessage(
          "OpenRouter key stored locally in your browser. Redirecting to Studio..."
        );
        redirectTimer = setTimeout(() => {
          router.replace("/studio");
        }, 900);
      })
      .catch((err: unknown) => {
        setStatus("error");
        setMessage(
          err instanceof Error
            ? err.message
            : "Failed to exchange OpenRouter authorization code."
        );
      });

    return () => {
      if (redirectTimer) clearTimeout(redirectTimer);
    };
  }, [router, searchParams]);

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-16">
      <div className="w-full rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-100/85 dark:bg-zinc-900/70 p-6 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          {status === "loading" && (
            <Loader2 className="h-5 w-5 animate-spin text-emerald-600 dark:text-emerald-400" />
          )}
          {status === "success" && (
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          )}
          {status === "error" && (
            <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
          )}
        </div>

        <h1 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          {status === "loading" && "Connecting OpenRouter"}
          {status === "success" && "OpenRouter Connected"}
          {status === "error" && "OpenRouter Sign-In Failed"}
        </h1>

        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">{message}</p>

        {status !== "loading" && (
          <div className="mt-5 flex justify-center">
            <Link
              href="/studio"
              className="rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              Continue to Studio
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default function OpenRouterCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-md flex-1 items-center justify-center px-4 py-16 text-sm text-slate-600 dark:text-zinc-400">
          Completing OpenRouter sign-in...
        </div>
      }
    >
      <OpenRouterCallbackInner />
    </Suspense>
  );
}
