import JSZip from "jszip";
import { parseSubtitleBytes } from "@/lib/subtitles/parsers";
import type { SubtitleDocument } from "@/lib/subtitles/types";

export interface ParseBatchFileInput {
  fileName: string;
  bytes: Uint8Array;
  encoding?: string;
  fps?: number;
}

export interface ZipFileEntry {
  fileName: string;
  content: string;
}

export type SubtitleWorkerRequest =
  | {
      id: string;
      type: "parse-batch";
      payload: { files: ParseBatchFileInput[] };
    }
  | {
      id: string;
      type: "build-zip";
      payload: { entries: ZipFileEntry[] };
    };

export type SubtitleWorkerResponse =
  | {
      id: string;
      ok: true;
      type: "parse-batch";
      documents: SubtitleDocument[];
    }
  | {
      id: string;
      ok: true;
      type: "build-zip";
      zipBytes: Uint8Array;
    }
  | {
      id: string;
      ok: false;
      error: string;
    };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<SubtitleWorkerRequest>) => void) | null;
  postMessage: (message: SubtitleWorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event: MessageEvent<SubtitleWorkerRequest>) => {
  const msg = event.data;
  if (!msg || typeof msg.id !== "string") return;

  try {
    if (msg.type === "parse-batch") {
      const documents = msg.payload.files.map((file) =>
        parseSubtitleBytes(file.bytes, file.fileName, {
          encoding: file.encoding,
          fps: file.fps,
        })
      );
      workerScope.postMessage({
        id: msg.id,
        ok: true,
        type: "parse-batch",
        documents,
      });
      return;
    }

    if (msg.type === "build-zip") {
      const zip = new JSZip();
      for (const entry of msg.payload.entries) {
        zip.file(entry.fileName, entry.content);
      }
      const zipBytes = await zip.generateAsync({ type: "uint8array" });
      workerScope.postMessage(
        {
          id: msg.id,
          ok: true,
          type: "build-zip",
          zipBytes,
        },
        [zipBytes.buffer]
      );
      return;
    }

    workerScope.postMessage({
      id: (msg as { id: string }).id,
      ok: false,
      error: "Unknown subtitle worker message type.",
    });
  } catch (err) {
    workerScope.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
