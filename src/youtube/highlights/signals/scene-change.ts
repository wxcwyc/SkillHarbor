import type { HighlightSignal } from "./types";
import { isFfmpegUnavailableError } from "./ffmpeg";

export type SceneBoundary = {
  timestampMs: number;
  confidence?: number;
};

export type SceneDetector = {
  detect(): Promise<SceneBoundary[]>;
};

export type SceneChangeExtractorOptions = {
  detector?: SceneDetector;
  windowMs?: number;
};

export type SceneChangeExtractionResult =
  | { available: false }
  | { available: true; signals: HighlightSignal[] };

function normalize(score: number) {
  return Math.min(1, Math.max(0, score));
}

export async function extractSceneChangeSignals(
  options: SceneChangeExtractorOptions = {}
): Promise<SceneChangeExtractionResult> {
  if (!options.detector) {
    return { available: false };
  }

  const windowMs = options.windowMs ?? 3_000;
  let boundaries: SceneBoundary[];
  try {
    boundaries = await options.detector.detect();
  } catch (error) {
    if (isFfmpegUnavailableError(error)) {
      return { available: false };
    }
    throw error;
  }
  const signals: HighlightSignal[] = [];

  for (const boundary of boundaries) {
    const score = normalize(boundary.confidence ?? 0.8);
    signals.push({
      kind: "sceneChange",
      startMs: Math.max(0, boundary.timestampMs),
      endMs: boundary.timestampMs + windowMs,
      score,
      evidence: { timestampMs: boundary.timestampMs, confidence: boundary.confidence }
    });
  }

  return { available: true, signals };
}
