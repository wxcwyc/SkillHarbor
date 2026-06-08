import type { HighlightSignal } from "./types";
import { isFfmpegUnavailableError } from "./ffmpeg";

export type AmplitudeWindow = {
  startMs: number;
  endMs: number;
  amplitude: number;
};

export type SilenceWindow = {
  startMs: number;
  endMs: number;
};

export type AudioAnalysisResult = {
  peaks: AmplitudeWindow[];
  silences: SilenceWindow[];
};

export type AudioAnalyzer = {
  analyze(): Promise<AudioAnalysisResult>;
};

export type AudioExtractorOptions = {
  analyzer?: AudioAnalyzer;
  peakThreshold?: number;
  postSilenceWindowMs?: number;
};

function normalize(score: number) {
  return Math.min(1, Math.max(0, score));
}

export type AudioSignalExtractionResult =
  | { available: false }
  | { available: true; signals: HighlightSignal[] };

export async function extractAudioSignals(
  options: AudioExtractorOptions = {}
): Promise<AudioSignalExtractionResult> {
  if (!options.analyzer) {
    return { available: false };
  }

  const peakThreshold = options.peakThreshold ?? 0.7;
  const postSilenceWindowMs = options.postSilenceWindowMs ?? 5_000;
  let result: AudioAnalysisResult;
  try {
    result = await options.analyzer.analyze();
  } catch (error) {
    if (isFfmpegUnavailableError(error)) {
      return { available: false };
    }
    throw error;
  }
  const signals: HighlightSignal[] = [];

  for (const peak of result.peaks) {
    if (peak.amplitude < peakThreshold) {
      continue;
    }
    signals.push({
      kind: "audioPeak",
      startMs: peak.startMs,
      endMs: peak.endMs,
      score: normalize(peak.amplitude),
      evidence: { amplitude: peak.amplitude }
    });
  }

  for (const silence of result.silences) {
    const impactStartMs = silence.endMs;
    const impactEndMs = silence.endMs + postSilenceWindowMs;
    signals.push({
      kind: "silenceBreak",
      startMs: impactStartMs,
      endMs: impactEndMs,
      score: 0.6,
      evidence: { silenceStartMs: silence.startMs, silenceEndMs: silence.endMs }
    });
  }

  return { available: true, signals };
}
