import type { VideoTranscriptQuality } from "../analysis-types";

export type AnalysisDepth = "standard" | "deep";

export type AnalysisTimeRange = {
  startMs: number;
  endMs: number;
  reason?: string;
};

export type AnalysisPolicy = {
  version: string;
  depth: AnalysisDepth;
  coarseFrameBudget: number;
  visualWindowBudget: number;
  framesPerVisualWindow: number;
  transcriptCoverageThreshold: number;
  classificationConfidenceThreshold: number;
  forceVisualAnalysis: boolean;
};

const STANDARD_POLICY_VERSION = "videoops.analysis.standard.v1";
const DEEP_POLICY_VERSION = "videoops.analysis.deep.v1";

export const ANALYSIS_PIPELINE_VERSION = "videoops.analysis.v1";

export function resolveAnalysisPolicy(depth: AnalysisDepth = "standard", durationMs = 0): AnalysisPolicy {
  const durationSeconds = Math.max(0, durationMs) / 1_000;
  const coarseFrameBudget = Math.min(120, Math.max(12, Math.ceil(durationSeconds / 15)));

  if (depth === "deep") {
    return {
      version: DEEP_POLICY_VERSION,
      depth,
      coarseFrameBudget,
      visualWindowBudget: 20,
      framesPerVisualWindow: 3,
      transcriptCoverageThreshold: 0.8,
      classificationConfidenceThreshold: 0.65,
      forceVisualAnalysis: true,
    };
  }

  return {
    version: STANDARD_POLICY_VERSION,
    depth,
    coarseFrameBudget,
    visualWindowBudget: 12,
    framesPerVisualWindow: 3,
    transcriptCoverageThreshold: 0.8,
    classificationConfidenceThreshold: 0.65,
    forceVisualAnalysis: false,
  };
}

export function evaluateAnalysisEvidence(input: {
  transcriptCoverage: number;
  timedTranscriptSegmentCount: number;
  classificationConfidence: number;
  signalCount: number;
  policy?: AnalysisPolicy;
}) {
  const policy = input.policy ?? resolveAnalysisPolicy();
  const sufficient =
    input.transcriptCoverage >= policy.transcriptCoverageThreshold &&
    input.timedTranscriptSegmentCount > 0 &&
    input.classificationConfidence >= policy.classificationConfidenceThreshold &&
    input.signalCount > 0;

  return {
    sufficient,
    reason: sufficient ? "sufficient_evidence" : "insufficient_evidence",
  } as const;
}

export function transcriptGapRanges(
  quality: VideoTranscriptQuality | undefined,
  durationMs: number,
): AnalysisTimeRange[] {
  if (quality?.gapRanges?.length) {
    return quality.gapRanges.map((range) => ({ ...range }));
  }
  if ((quality?.coverageRatio ?? quality?.subtitleCoverage ?? 0) >= 1 || durationMs <= 0) {
    return [];
  }
  return [{ startMs: 0, endMs: durationMs, reason: "missing_or_untimed_transcript" }];
}

function overlaps(left: AnalysisTimeRange, right: AnalysisTimeRange) {
  return left.startMs < right.endMs && right.startMs < left.endMs;
}

export function buildAnalysisCandidateWindows(input: {
  durationMs: number;
  budget: number;
  gapRanges?: AnalysisTimeRange[];
  signalRanges?: AnalysisTimeRange[];
}) {
  const durationMs = Math.max(0, input.durationMs);
  const candidates = [...(input.gapRanges ?? []), ...(input.signalRanges ?? [])]
    .map((range) => ({
      ...range,
      startMs: Math.max(0, Math.min(durationMs, range.startMs)),
      endMs: Math.max(0, Math.min(durationMs, range.endMs)),
    }))
    .filter((range) => range.endMs > range.startMs);
  const selected: AnalysisTimeRange[] = [];

  for (const candidate of candidates) {
    if (selected.some((range) => overlaps(range, candidate))) {
      continue;
    }
    selected.push(candidate);
    if (selected.length >= Math.max(0, input.budget)) {
      break;
    }
  }

  return selected;
}
