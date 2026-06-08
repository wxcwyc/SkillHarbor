import type { YoutubeSentenceTranscriptSegment } from "../../types";
import type { HighlightSignal } from "./types";

export type SubtitleDensityOptions = {
  windowMs?: number;
  stepMs?: number;
  wpsThreshold?: number;
};

function countWords(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function normalize(score: number) {
  return Math.min(1, Math.max(0, score));
}

export function extractSubtitleDensitySignals(
  segments: YoutubeSentenceTranscriptSegment[],
  options: SubtitleDensityOptions = {}
): HighlightSignal[] {
  if (segments.length === 0) {
    return [];
  }

  const windowMs = options.windowMs ?? 10_000;
  const stepMs = options.stepMs ?? 5_000;
  const wpsThreshold = options.wpsThreshold ?? 2.5;

  const lastSegment = segments[segments.length - 1];
  const totalDurationMs = lastSegment ? lastSegment.endMs : 0;

  if (totalDurationMs <= 0) {
    return [];
  }

  const signals: HighlightSignal[] = [];

  for (let windowStart = 0; windowStart < totalDurationMs; windowStart += stepMs) {
    const windowEnd = windowStart + windowMs;
    const windowSegments = segments.filter(
      (s) => s.startMs < windowEnd && s.endMs > windowStart
    );

    if (windowSegments.length === 0) {
      continue;
    }

    const wordCount = windowSegments.reduce((sum, s) => sum + countWords(s.text), 0);
    const windowSec = windowMs / 1000;
    const wps = wordCount / windowSec;

    if (wps < wpsThreshold) {
      continue;
    }

    const score = normalize(Math.min(wps / (wpsThreshold * 3), 1));
    signals.push({
      kind: "subtitleDensity",
      startMs: windowStart,
      endMs: Math.min(windowEnd, totalDurationMs),
      score,
      evidence: { wordsPerSecond: wps, wordCount }
    });
  }

  return signals;
}
