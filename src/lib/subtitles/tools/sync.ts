import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { createCueId, createDocumentId } from "@/lib/subtitles/utils";

export function cloneCue(
  cue: SubtitleCue,
  overrides?: Partial<SubtitleCue>
): SubtitleCue {
  return {
    ...cue,
    ...(cue.warnings ? { warnings: cue.warnings.map((w) => ({ ...w })) } : {}),
    ...(cue.meta ? { meta: { ...cue.meta } } : {}),
    ...overrides,
  };
}

export function cloneDocument(
  doc: SubtitleDocument,
  cues: SubtitleCue[],
  overrides?: Partial<SubtitleDocument>
): SubtitleDocument {
  return {
    ...doc,
    warnings: doc.warnings.map((w) => ({ ...w })),
    rawMetadata: {
      ...doc.rawMetadata,
      ...(Array.isArray(doc.rawMetadata.vttBlocks)
        ? { vttBlocks: [...doc.rawMetadata.vttBlocks] }
        : {}),
    },
    cues,
    ...overrides,
  };
}

function appendFileSuffix(fileName: string, suffix: string): string {
  const dotIdx = fileName.lastIndexOf(".");
  if (dotIdx <= 0) return `${fileName}${suffix}`;
  return `${fileName.slice(0, dotIdx)}${suffix}${fileName.slice(dotIdx)}`;
}

/**
 * Shift cue timings by `offsetMs` (positive or negative), clamping at 0
 * without letting `endMs` drop below `startMs`.
 * Optional `startIndex` and `endIndex` are 1-based inclusive cue index bounds.
 */
export function shiftTimings(
  doc: SubtitleDocument,
  offsetMs: number,
  options?: { startIndex?: number; endIndex?: number }
): SubtitleDocument {
  if (!Number.isFinite(offsetMs)) {
    throw new Error(`Invalid offsetMs: ${String(offsetMs)}`);
  }

  const startIndex = options?.startIndex ?? 1;
  const endIndex = options?.endIndex ?? Number.POSITIVE_INFINITY;

  const cues = doc.cues.map((cue) => {
    if (cue.index < startIndex || cue.index > endIndex) {
      return cloneCue(cue);
    }

    const startMs = Math.max(0, Math.round(cue.startMs + offsetMs));
    const endMs = Math.max(startMs, Math.round(cue.endMs + offsetMs));
    return cloneCue(cue, { startMs, endMs });
  });

  return cloneDocument(doc, cues);
}

/**
 * Scale all cue timestamps from `fromFps` to `toFps` (`fromFps / toFps`)
 * and update `doc.fps = toFps`.
 */
export function convertFps(
  doc: SubtitleDocument,
  fromFps: number,
  toFps: number
): SubtitleDocument {
  if (
    !Number.isFinite(fromFps) ||
    !Number.isFinite(toFps) ||
    fromFps <= 0 ||
    toFps <= 0
  ) {
    throw new Error(
      `Invalid FPS conversion values: fromFps=${String(fromFps)}, toFps=${String(toFps)}`
    );
  }

  const scale = fromFps / toFps;
  const cues = doc.cues.map((cue) => {
    const startMs = Math.max(0, Math.round(cue.startMs * scale));
    const endMs = Math.max(startMs, Math.round(cue.endMs * scale));
    return cloneCue(cue, { startMs, endMs });
  });

  return cloneDocument(doc, cues, { fps: toFps });
}

/**
 * Linearly interpolate/extrapolate all cue timestamps using two anchor points
 * to correct combined offset and playback-rate drift.
 */
export function twoPointSync(
  doc: SubtitleDocument,
  p1: { currentMs: number; targetMs: number },
  p2: { currentMs: number; targetMs: number }
): SubtitleDocument {
  if (
    !Number.isFinite(p1.currentMs) ||
    !Number.isFinite(p1.targetMs) ||
    !Number.isFinite(p2.currentMs) ||
    !Number.isFinite(p2.targetMs)
  ) {
    throw new Error("Two-point sync anchor timestamps must be finite numbers.");
  }

  if (p1.currentMs === p2.currentMs) {
    throw new Error(
      "Two-point sync requires distinct anchor points (p1.currentMs must not equal p2.currentMs)."
    );
  }

  const scale = (p2.targetMs - p1.targetMs) / (p2.currentMs - p1.currentMs);
  const mapTimestamp = (ms: number): number =>
    p1.targetMs + (ms - p1.currentMs) * scale;

  const cues = doc.cues.map((cue) => {
    const startMs = Math.max(0, Math.round(mapTimestamp(cue.startMs)));
    const endMs = Math.max(startMs, Math.round(mapTimestamp(cue.endMs)));
    return cloneCue(cue, { startMs, endMs });
  });

  return cloneDocument(doc, cues);
}

/**
 * Merge two subtitle documents by shifting `doc2` by `part2OffsetMs`,
 * concatenating cues, and renumbering indices 1..N.
 */
export function mergeDocuments(
  doc1: SubtitleDocument,
  doc2: SubtitleDocument,
  part2OffsetMs: number
): SubtitleDocument {
  const shiftedDoc2 = shiftTimings(doc2, part2OffsetMs);
  const combined = [...doc1.cues, ...shiftedDoc2.cues].map((cue, idx) =>
    cloneCue(cue, {
      id: createCueId(idx + 1),
      index: idx + 1,
    })
  );

  return cloneDocument(doc1, combined, {
    id: createDocumentId(),
    warnings: [
      ...doc1.warnings.map((w) => ({ ...w })),
      ...doc2.warnings.map((w) => ({ ...w })),
    ],
  });
}

/**
 * Split a subtitle document into two parts around `splitAtMs`.
 * Cues starting before `splitAtMs` go into `part1`; cues starting at or after
 * `splitAtMs` go into `part2` (optionally shifted back to 0).
 */
export function splitDocument(
  doc: SubtitleDocument,
  splitAtMs: number,
  options?: { resetPart2ToZero?: boolean }
): { part1: SubtitleDocument; part2: SubtitleDocument } {
  if (!Number.isFinite(splitAtMs)) {
    throw new Error(`Invalid splitAtMs: ${String(splitAtMs)}`);
  }

  const part1Cues = doc.cues
    .filter((cue) => cue.startMs < splitAtMs)
    .map((cue, idx) =>
      cloneCue(cue, {
        id: createCueId(idx + 1),
        index: idx + 1,
      })
    );

  const rawPart2Cues = doc.cues
    .filter((cue) => cue.startMs >= splitAtMs)
    .map((cue, idx) =>
      cloneCue(cue, {
        id: createCueId(idx + 1),
        index: idx + 1,
      })
    );

  const part1 = cloneDocument(doc, part1Cues, {
    id: createDocumentId(),
    fileName: appendFileSuffix(doc.fileName, ".part1"),
  });

  const basePart2 = cloneDocument(doc, rawPart2Cues, {
    id: createDocumentId(),
    fileName: appendFileSuffix(doc.fileName, ".part2"),
  });

  const part2 = options?.resetPart2ToZero
    ? shiftTimings(basePart2, -splitAtMs)
    : basePart2;

  return { part1, part2 };
}
