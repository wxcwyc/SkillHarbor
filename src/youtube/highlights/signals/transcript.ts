import type { YoutubeSentenceTranscriptSegment } from "../../types";
import type { HighlightSignal } from "./types";

export type TranscriptExtractorOptions = {
  keywords: string[];
  windowMs?: number;
};

function normalize(score: number) {
  return Math.min(1, Math.max(0, score));
}

export function extractTranscriptSignals(
  segments: YoutubeSentenceTranscriptSegment[],
  options: TranscriptExtractorOptions
): HighlightSignal[] {
  if (segments.length === 0 || options.keywords.length === 0) {
    return [];
  }

  const windowMs = options.windowMs ?? 10_000;
  const lowerKeywords = options.keywords.map((k) => k.toLowerCase());
  const signals: HighlightSignal[] = [];

  for (const segment of segments) {
    const lowerText = segment.text.toLowerCase();
    const matched = lowerKeywords.filter((kw) => lowerText.includes(kw));
    if (matched.length === 0) {
      continue;
    }

    const startMs = Math.max(0, segment.startMs);
    const endMs = segment.endMs > startMs ? segment.endMs : startMs + windowMs;
    const score = normalize(matched.length / lowerKeywords.length);

    signals.push({
      kind: "transcript",
      startMs,
      endMs,
      score,
      text: segment.text,
      labels: matched,
      evidence: { segmentIndex: segment.index }
    });
  }

  return signals;
}
