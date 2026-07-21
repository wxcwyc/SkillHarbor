import type { HighlightSignal } from "../../youtube/highlights/signals/types";
import type {
  VideoSemanticEvidenceKind,
  VideoSemanticSegment,
  VideoTranscriptSegment,
} from "../analysis-types";
import type { VideoContentType } from "../types";

function minimumSegmentMs(contentType: VideoContentType) {
  if (contentType === "game") return 2_000;
  if (contentType === "short_drama") return 3_000;
  if (contentType === "tutorial" || contentType === "interview" || contentType === "knowledge") return 4_000;
  return 3_000;
}

function protectedBoundaries(input: {
  durationMs: number;
  contentType: VideoContentType;
  transcriptSegments: VideoTranscriptSegment[];
  signals: HighlightSignal[];
}) {
  const raw = [
    0,
    input.durationMs,
    ...input.transcriptSegments.flatMap((segment) => [segment.startMs, segment.endMs]),
    ...input.signals.flatMap((signal) => [signal.startMs, signal.endMs]),
  ]
    .map((value) => Math.max(0, Math.min(input.durationMs, Math.round(value))))
    .sort((a, b) => a - b)
    .filter((value, index, values) => index === 0 || value !== values[index - 1]);
  const minimumMs = minimumSegmentMs(input.contentType);
  const selected = [0];
  for (const boundary of raw.slice(1, -1)) {
    if (boundary - selected[selected.length - 1]! >= minimumMs && input.durationMs - boundary >= minimumMs) {
      selected.push(boundary);
    }
  }
  if (input.durationMs > 0) selected.push(input.durationMs);
  return selected;
}

function overlaps(startMs: number, endMs: number, evidenceStartMs: number, evidenceEndMs: number) {
  return evidenceStartMs < endMs && evidenceEndMs > startMs;
}

function asSemanticSignalText(signal: HighlightSignal) {
  if (signal.kind !== "frameOcr") return undefined;
  const text = signal.text?.trim();
  return text ? text : undefined;
}

export function buildVideoSemanticSegments(input: {
  durationMs: number;
  contentType: VideoContentType;
  transcriptSegments: VideoTranscriptSegment[];
  signals: HighlightSignal[];
}): VideoSemanticSegment[] {
  if (input.durationMs <= 0 || (input.transcriptSegments.length === 0 && input.signals.length === 0)) return [];
  const boundaries = protectedBoundaries(input);
  const segments: VideoSemanticSegment[] = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const startMs = boundaries[index]!;
    const endMs = boundaries[index + 1]!;
    const transcripts = input.transcriptSegments.filter((segment) =>
      overlaps(startMs, endMs, segment.startMs, segment.endMs)
    );
    const contentSignals = input.signals
      .map((signal, signalIndex) => ({ signal, signalIndex }))
      .filter(
        ({ signal }) =>
          overlaps(startMs, endMs, signal.startMs, signal.endMs) &&
          asSemanticSignalText(signal) !== undefined
      );
    const evidenceIds = [
      ...transcripts.map((segment) => segment.id),
      ...contentSignals.map(({ signal, signalIndex }) => `signal_${signal.kind}_${signalIndex + 1}`),
    ];
    if (evidenceIds.length === 0) continue;
    const texts = [
      ...new Set(
        [
          ...transcripts.map((segment) => segment.text.trim()),
          ...contentSignals.map(({ signal }) => asSemanticSignalText(signal)),
        ].filter((value): value is string => Boolean(value))
      ),
    ];
    const dominantSignal = [...contentSignals].sort((a, b) => b.signal.score - a.signal.score)[0]?.signal;
    const confidenceCandidates = [
      ...transcripts.map((segment) => segment.confidence).filter((value): value is number => typeof value === "number"),
      ...contentSignals.map(({ signal }) => signal.score),
    ];
    const evidenceKinds: VideoSemanticEvidenceKind[] = [
      ...(transcripts.length > 0 ? ["transcript" as const] : []),
      ...(contentSignals.length > 0 ? ["frameOcr" as const] : []),
    ];
    segments.push({
      id: `semantic_${segments.length + 1}`,
      startMs,
      endMs,
      summary: texts.join(" / ").slice(0, 500),
      evidenceIds: [...new Set(evidenceIds)],
      label: dominantSignal?.kind ?? (transcripts.length > 0 ? "transcript" : undefined),
      confidence:
        confidenceCandidates.length > 0
          ? Number(
              (
                confidenceCandidates.reduce((total, value) => total + value, 0) /
                confidenceCandidates.length
              ).toFixed(3)
            )
          : undefined,
      evidenceKinds,
    });
  }
  return segments;
}
