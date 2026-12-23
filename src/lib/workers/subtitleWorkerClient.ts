import JSZip from "jszip";
import { parseSubtitleBytes } from "@/lib/subtitles/parsers";
import type { SubtitleDocument } from "@/lib/subtitles/types";
import type {
  ParseBatchFileInput,
  SubtitleWorkerRequest,
  SubtitleWorkerResponse,
  ZipFileEntry,
} from "@/lib/workers/subtitle.worker";

interface PendingRequest {
  resolve: (value: SubtitleWorkerResponse) => void;
  reject: (err: Error) => void;
  cleanupAbort?: () => void;
}

let workerInstance: Worker | null = null;
let workerFailedPermanently = false;
let requestCounter = 0;
const pendingRequests = new Map<string, PendingRequest>();

export function isSubtitleWorkerSupported(): boolean {
  return (
    !workerFailedPermanently &&
    typeof window !== "undefined" &&
    typeof Worker !== "undefined"
  );
}

function nextRequestId(): string {
  requestCounter += 1;
  return `sw-req-${requestCounter}-${Date.now().toString(36)}`;
}

function rejectAllPending(reason: string): void {
  for (const [id, pending] of pendingRequests.entries()) {
    pending.cleanupAbort?.();
    pending.reject(new Error(reason));
    pendingRequests.delete(id);
  }
}

export function terminateSubtitleWorker(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  rejectAllPending("Subtitle worker terminated.");
}

function getOrCreateWorker(): Worker | null {
  if (!isSubtitleWorkerSupported()) return null;
  if (workerInstance) return workerInstance;

  try {
    const worker = new Worker(
      new URL("./subtitle.worker.ts", import.meta.url),
      { type: "module" }
    );

    worker.onmessage = (event: MessageEvent<SubtitleWorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== "string") return;
      const pending = pendingRequests.get(msg.id);
      if (!pending) return;
      pendingRequests.delete(msg.id);
      pending.cleanupAbort?.();
      pending.resolve(msg);
    };

    worker.onerror = () => {
      workerFailedPermanently = true;
      worker.terminate();
      workerInstance = null;
      rejectAllPending("Subtitle worker encountered an error; falling back to main thread.");
    };

    workerInstance = worker;
    return worker;
  } catch {
    workerFailedPermanently = true;
    return null;
  }
}

function sendWorkerRequest(
  request: SubtitleWorkerRequest,
  signal?: AbortSignal
): Promise<SubtitleWorkerResponse> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }

    const worker = getOrCreateWorker();
    if (!worker) {
      reject(new Error("WORKER_UNAVAILABLE"));
      return;
    }

    const onAbort = () => {
      pendingRequests.delete(request.id);
      reject(new DOMException("Aborted", "AbortError"));
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    pendingRequests.set(request.id, {
      resolve,
      reject,
      cleanupAbort: signal
        ? () => signal.removeEventListener("abort", onAbort)
        : undefined,
    });

    try {
      worker.postMessage(request);
    } catch (err) {
      pendingRequests.delete(request.id);
      if (signal) signal.removeEventListener("abort", onAbort);
      workerFailedPermanently = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function parseBatchMainThread(
  files: ParseBatchFileInput[],
  signal?: AbortSignal
): Promise<SubtitleDocument[]> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  return files.map((file) =>
    parseSubtitleBytes(file.bytes, file.fileName, {
      encoding: file.encoding,
      fps: file.fps,
    })
  );
}

async function buildZipMainThread(
  entries: ZipFileEntry[],
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const zip = new JSZip();
  for (const entry of entries) {
    zip.file(entry.fileName, entry.content);
  }
  const bytes = await zip.generateAsync({ type: "uint8array" });
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  return bytes;
}

/**
 * Parse one or more raw subtitle files off the main thread when Web Workers are available,
 * automatically falling back to the main thread in Node/Vitest/SSR or restricted browsers.
 */
export async function parseBatchInWorker(
  files: ParseBatchFileInput[],
  options?: { signal?: AbortSignal }
): Promise<SubtitleDocument[]> {
  if (files.length === 0) return [];
  if (options?.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  if (!isSubtitleWorkerSupported()) {
    return parseBatchMainThread(files, options?.signal);
  }

  try {
    const response = await sendWorkerRequest(
      {
        id: nextRequestId(),
        type: "parse-batch",
        payload: { files },
      },
      options?.signal
    );
    if (response.ok && response.type === "parse-batch") {
      return response.documents;
    }
    throw new Error(!response.ok ? response.error : "Unexpected worker response.");
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return parseBatchMainThread(files, options?.signal);
  }
}

/**
 * Build a ZIP archive off the main thread when Web Workers are available,
 * automatically falling back to the main thread in Node/Vitest/SSR or restricted browsers.
 */
export async function buildZipInWorker(
  entries: ZipFileEntry[],
  options?: { signal?: AbortSignal }
): Promise<Uint8Array> {
  if (options?.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  if (!isSubtitleWorkerSupported()) {
    return buildZipMainThread(entries, options?.signal);
  }

  try {
    const response = await sendWorkerRequest(
      {
        id: nextRequestId(),
        type: "build-zip",
        payload: { entries },
      },
      options?.signal
    );
    if (response.ok && response.type === "build-zip") {
      return response.zipBytes;
    }
    throw new Error(!response.ok ? response.error : "Unexpected worker response.");
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return buildZipMainThread(entries, options?.signal);
  }
}
