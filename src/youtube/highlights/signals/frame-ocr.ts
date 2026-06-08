import type { HighlightSignal } from "./types";

export type FrameSample = {
  timestampMs: number;
  ocrText: string;
  confidence: number;
};

export type FrameOcrAnalyzer = {
  analyze(): Promise<FrameSample[]>;
};

export type FrameOcrExtractorOptions = {
  analyzer?: FrameOcrAnalyzer;
  keywords?: string[];
  windowMs?: number;
};

export type FrameOcrExtractionResult =
  | { available: false }
  | { available: true; signals: HighlightSignal[] };

function normalize(score: number) {
  return Math.min(1, Math.max(0, score));
}

export async function extractFrameOcrSignals(
  options: FrameOcrExtractorOptions = {}
): Promise<FrameOcrExtractionResult> {
  if (!options.analyzer) {
    return { available: false };
  }

  const windowMs = options.windowMs ?? 2_000;
  const keywords = (options.keywords ?? []).map((k) => k.toLowerCase());
  const frames = await options.analyzer.analyze();
  const signals: HighlightSignal[] = [];

  for (const frame of frames) {
    const lowerText = frame.ocrText.toLowerCase();
    const matched = keywords.length > 0
      ? keywords.filter((kw) => lowerText.includes(kw))
      : [];

    if (keywords.length > 0 && matched.length === 0) {
      continue;
    }

    const keywordScore = keywords.length > 0 ? matched.length / keywords.length : 0.5;
    const score = normalize(keywordScore * frame.confidence);

    signals.push({
      kind: "frameOcr",
      startMs: frame.timestampMs,
      endMs: frame.timestampMs + windowMs,
      score,
      text: frame.ocrText,
      labels: matched,
      evidence: { timestampMs: frame.timestampMs, ocrConfidence: frame.confidence }
    });
  }

  return { available: true, signals };
}
