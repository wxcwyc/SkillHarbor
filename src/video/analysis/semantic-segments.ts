import type { HighlightSignal } from "../../youtube/highlights/signals/types";
import type { VideoSemanticSegment, VideoTranscriptSegment } from "../analysis-types";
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
    const signals = input.signals
      .map((signal, signalIndex) => ({ signal, signalIndex }))
      .filter(({ signal }) => overlaps(startMs, endMs, signal.startMs, signal.endMs));
    const evidenceIds = [
      ...transcripts.map((segment) => segment.id),
      ...signals.map(({ signal, signalIndex }) => `signal_${signal.kind}_${signalIndex + 1}`),
    ];
    if (evidenceIds.length === 0) continue;
    const texts = [...new Set([
      ...transcripts.map((segment) => segment.text.trim()),
      ...signals.map(({ signal }) => signal.text?.trim() || signal.labels?.join(" ") || signal.kind),
    ].filter(Boolean))];
    const dominantSignal = [...signals].sort((a, b) => b.signal.score - a.signal.score)[0]?.signal;
    segments.push({
      id: `semantic_${segments.length + 1}`,
      startMs,
      endMs,
      summary: texts.join(" / ").slice(0, 500),
      evidenceIds: [...new Set(evidenceIds)],
      label: dominantSignal?.kind ?? (transcripts.length > 0 ? "transcript" : undefined),
    });
  }
  return segments;
}
