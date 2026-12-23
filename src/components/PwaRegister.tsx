"use client";

import { useEffect } from "react";

/**
 * Registers the minimal static-shell PWA service worker in production builds only.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Non-fatal: app functions identically without service worker registration
    });
  }, []);

  return null;
}
