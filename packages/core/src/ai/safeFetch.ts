/**
 * Safe fetch resolver that prevents browser `TypeError: Failed to execute 'fetch' on 'Window': Illegal invocation`.
 *
 * In browsers (Chromium/Firefox/Safari), calling `window.fetch` as a method on an options/params
 * object (e.g. `params.fetchFn(url, init)`) changes `this` away from `window` and throws
 * `Illegal invocation`. Wrapping via `resolveSafeFetch` guarantees `fetch` is ALWAYS invoked
 * either directly on `globalThis` or as a standalone function without an object receiver.
 */
export function resolveSafeFetch(customFetch?: typeof fetch): typeof fetch {
  if (!customFetch || customFetch === globalThis.fetch) {
    return (input: RequestInfo | URL, init?: RequestInit) =>
      globalThis.fetch(input, init);
  }
  return (input: RequestInfo | URL, init?: RequestInit) =>
    customFetch(input, init);
}

/**
 * Detect browser `TypeError: Illegal invocation` programming errors so adapters
 * never mask them as retryable network/CORS errors.
 */
export function isIllegalInvocationError(err: unknown): boolean {
  return err instanceof TypeError && /illegal invocation/i.test(err.message);
}
