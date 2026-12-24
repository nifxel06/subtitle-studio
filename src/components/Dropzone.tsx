"use client";

import { useRef, useState, type DragEvent, type ChangeEvent } from "react";
import { FileUp, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import type { RawSubtitleFileInput } from "@/store";

export const ACCEPTED_SUBTITLE_EXTENSIONS = [
  ".srt",
  ".vtt",
  ".ass",
  ".ssa",
  ".sbv",
  ".sub",
  ".ttml",
  ".dfxp",
  ".xml",
  ".smi",
  ".sami",
  ".lrc",
] as const;

export const ACCEPT_ATTRIBUTE = ACCEPTED_SUBTITLE_EXTENSIONS.join(",");

export interface DropzoneProps {
  onFilesLoaded: (files: RawSubtitleFileInput[]) => void;
  multiple?: boolean;
  compact?: boolean;
  title?: string;
  subtitle?: string;
  className?: string;
}

const LARGE_FILE_WARNING_BYTES = 10 * 1024 * 1024; // 10 MB

export function Dropzone({
  onFilesLoaded,
  multiple = true,
  compact = false,
  title = "Drop subtitle files here, or click to browse",
  subtitle = "Supports .srt, .vtt, .ass, .ssa, .sbv, .sub, .ttml, .smi, .lrc — processed 100% locally",
  className,
}: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);

  const readFileList = async (fileList: FileList | File[]) => {
    setErrorMessage(null);
    setWarningMessage(null);
    const filesArray = Array.from(fileList);
    if (filesArray.length === 0) return;

    const selected = multiple ? filesArray : filesArray.slice(0, 1);
    const valid: File[] = [];
    const rejectedNames: string[] = [];
    const largeNames: string[] = [];

    for (const file of selected) {
      const lower = file.name.toLowerCase();
      const hasValidExt = ACCEPTED_SUBTITLE_EXTENSIONS.some((ext) =>
        lower.endsWith(ext)
      );
      if (hasValidExt) {
        valid.push(file);
        if (file.size > LARGE_FILE_WARNING_BYTES) {
          const mb = (file.size / (1024 * 1024)).toFixed(1);
          largeNames.push(`${file.name} (${mb} MB)`);
        }
      } else {
        rejectedNames.push(file.name);
      }
    }

    if (rejectedNames.length > 0) {
      setErrorMessage(
        `Skipped unsupported file(s): ${rejectedNames.join(", ")}. Subtitle files only.`
      );
    }

    if (largeNames.length > 0) {
      setWarningMessage(
        `Large subtitle file detected (>10 MB): ${largeNames.join(", ")}. Loaded locally, though very large files may parse slower.`
      );
    }

    if (valid.length === 0) return;

    const loaded: RawSubtitleFileInput[] = await Promise.all(
      valid.map(async (file) => {
        const buffer = await file.arrayBuffer();
        return {
          bytes: new Uint8Array(buffer),
          fileName: file.name,
        };
      })
    );

    onFilesLoaded(loaded);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (event.dataTransfer.files?.length) {
      void readFileList(event.dataTransfer.files);
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length) {
      void readFileList(event.target.files);
      event.target.value = "";
    }
  };

  return (
    <div className={cn("w-full", className)}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
        className={cn(
          "group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70",
          compact ? "px-4 py-6" : "px-6 py-11",
          isDragging
            ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10"
            : "border-slate-300/90 dark:border-zinc-700/80 bg-slate-50 dark:bg-zinc-900/50 hover:border-slate-400 dark:hover:border-zinc-500 hover:bg-slate-100 dark:hover:bg-zinc-900/80"
        )}
      >
        <input
          ref={inputRef}
          type="file"
          multiple={multiple}
          accept={ACCEPT_ATTRIBUTE}
          onChange={handleChange}
          className="hidden"
          aria-label={title}
        />

        <div
          className={cn(
            "mb-3 flex items-center justify-center rounded-lg border transition-colors",
            compact ? "h-9 w-9" : "h-12 w-12",
            isDragging
              ? "border-emerald-400 dark:border-emerald-400/50 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
              : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 group-hover:border-slate-300 dark:group-hover:border-zinc-700 group-hover:text-slate-900 dark:group-hover:text-zinc-200"
          )}
        >
          {isDragging ? (
            <FileUp className={compact ? "h-4 w-4" : "h-5 w-5"} />
          ) : (
            <Upload className={compact ? "h-4 w-4" : "h-5 w-5"} />
          )}
        </div>

        <p
          className={cn(
            "font-medium text-slate-900 dark:text-zinc-100",
            compact ? "text-sm" : "text-base"
          )}
        >
          {title}
        </p>
        <p className="mt-1 max-w-xl text-xs text-slate-600 dark:text-zinc-400">{subtitle}</p>
      </div>

      {errorMessage && (
        <p className="mt-2 rounded-md border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">
          {errorMessage}
        </p>
      )}

      {warningMessage && (
        <p className="mt-2 rounded-md border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 text-xs text-amber-900 dark:text-amber-200">
          {warningMessage}
        </p>
      )}
    </div>
  );
}
