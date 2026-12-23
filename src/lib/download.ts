import type { SubtitleFormat } from "@/lib/subtitles/types";
import { buildZipInWorker } from "@/lib/workers";

/**
 * Sanitize filenames against path traversal (`../`, `..\\`), directory separators,
 * control characters, and OS-illegal characters (`/\:*?"<>|`).
 */
export function sanitizeDownloadFileName(rawName: string): string {
  // Strip any path segments before the final slash/backslash
  const basename = rawName.split(/[/\\]/).pop() ?? rawName;
  const cleaned = basename
    .replace(/\.\.+/g, ".")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[/\\:*?"<>|]/g, "_")
    .replace(/^\.+/, "")
    .trim();

  if (!cleaned) {
    return "subtitles.srt";
  }

  return cleaned.slice(0, 200);
}

export function replaceFileExtension(
  fileName: string,
  newExtension: SubtitleFormat | string,
  suffix = ""
): string {
  const safeInput = sanitizeDownloadFileName(fileName || "subtitles");
  const dotIdx = safeInput.lastIndexOf(".");
  const base = dotIdx > 0 ? safeInput.slice(0, dotIdx) : safeInput;
  const safeExt = newExtension.replace(/^\./, "").replace(/[^a-zA-Z0-9_-]/g, "") || "srt";
  const safeSuffix = suffix.replace(/[/\\:*?"<>|]/g, "_");
  return sanitizeDownloadFileName(`${base}${safeSuffix}.${safeExt}`);
}

export function triggerTextDownload(
  content: string,
  fileName: string,
  mimeType = "text/plain;charset=utf-8"
): void {
  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(blob, fileName);
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const safeName = sanitizeDownloadFileName(fileName);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadFilesAsZip(
  files: Array<{ fileName: string; content: string }>,
  zipFileName = "subtitles-converted.zip"
): Promise<void> {
  const usedNames = new Map<string, number>();
  const entries: Array<{ fileName: string; content: string }> = [];

  for (const file of files) {
    const safeName = sanitizeDownloadFileName(file.fileName);
    const count = usedNames.get(safeName) ?? 0;
    usedNames.set(safeName, count + 1);
    let uniqueName = safeName;
    if (count > 0) {
      const dotIdx = safeName.lastIndexOf(".");
      uniqueName =
        dotIdx > 0
          ? `${safeName.slice(0, dotIdx)}_${count + 1}${safeName.slice(dotIdx)}`
          : `${safeName}_${count + 1}`;
    }
    entries.push({ fileName: uniqueName, content: file.content });
  }

  const zipBytes = await buildZipInWorker(entries);
  const blob = new Blob([new Uint8Array(zipBytes)], {
    type: "application/zip",
  });
  triggerBlobDownload(blob, sanitizeDownloadFileName(zipFileName));
}
