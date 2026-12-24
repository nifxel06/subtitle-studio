"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  type BeforeInstallPromptEvent,
  canShowInstallButton,
  dismissInstallPrompt,
  isInstallPromptDismissed,
  isStandaloneDisplayMode,
  runInstallPrompt,
} from "@/lib/pwaInstall";

export interface PwaInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export function PwaInstallButton({
  compact = false,
  className,
}: PwaInstallButtonProps) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isDismissed, setIsDismissed] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isPrompting, setIsPrompting] = useState(false);

  useEffect(() => {
    if (isStandaloneDisplayMode() || isInstallPromptDismissed()) {
      return;
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  if (
    !canShowInstallButton({
      hasDeferredPrompt: deferredPrompt !== null,
      isStandalone,
      isDismissed,
    })
  ) {
    return null;
  }

  const handleInstall = async () => {
    if (!deferredPrompt || isPrompting) return;
    setIsPrompting(true);
    try {
      const outcome = await runInstallPrompt(deferredPrompt);
      setDeferredPrompt(null);
      if (outcome === "accepted") {
        setIsStandalone(true);
      }
    } finally {
      setIsPrompting(false);
    }
  };

  const handleDismiss = () => {
    dismissInstallPrompt();
    setIsDismissed(true);
    setDeferredPrompt(null);
  };

  return (
    <div
      data-pwa-install="true"
      className={cn(
        "inline-flex items-center overflow-hidden rounded-md border border-sky-300/80 bg-sky-50 text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/10 dark:text-sky-200",
        compact ? "text-[10px]" : "text-[11px]",
        className
      )}
    >
      <button
        type="button"
        onClick={() => void handleInstall()}
        disabled={isPrompting}
        aria-label="Install Subtitle Studio app"
        title="Install Subtitle Studio as a standalone app"
        className={cn(
          "inline-flex items-center gap-1 font-medium transition-colors hover:bg-sky-100 disabled:opacity-60 dark:hover:bg-sky-500/20",
          compact ? "px-1.5 py-0.5" : "px-2 py-0.5"
        )}
      >
        <Download className={compact ? "h-3 w-3 shrink-0" : "h-3.5 w-3.5 shrink-0"} />
        <span>Install</span>
      </button>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss install prompt"
        title="Hide install button for this session"
        className={cn(
          "border-l border-sky-300/70 text-sky-700/80 transition-colors hover:bg-sky-100 hover:text-sky-950 dark:border-sky-500/30 dark:text-sky-300/80 dark:hover:bg-sky-500/20 dark:hover:text-white",
          compact ? "px-1 py-0.5" : "px-1.5 py-0.5"
        )}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
