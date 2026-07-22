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
  targetPartitionMs: number;
  maxPartitionMs: number;
  partitionOverlapMs: number;
  maxEventsPerPartition: 6 | 10;
  uniformSampleIntervalMs: 5_000 | 2_000;
  framesPerVisualWindow: number;
  transcriptCoverageThreshold: number;
  classificationConfidenceThreshold: number;
  forceVisualAnalysis: boolean;
};

const STANDARD_POLICY_VERSION = "videoops.analysis.standard.v1";
const DEEP_POLICY_VERSION = "videoops.analysis.deep.v1";

export const ANALYSIS_PIPELINE_VERSION = "videoops.analysis.v1";

export function resolveAnalysisPolicy(depth: AnalysisDepth = "standard", durationMs = 0): AnalysisPolicy {
  if (!Number.isFinite(durationMs)) {
    throw new TypeError("durationMs must be finite");
  }
  const durationSeconds = Math.max(0, durationMs) / 1_000;
  const coarseFrameBudget = Math.min(120, Math.max(12, Math.ceil(durationSeconds / 15)));

  if (depth === "deep") {
    return {
      version: DEEP_POLICY_VERSION,
      depth,
      coarseFrameBudget,
      visualWindowBudget: 20,
      targetPartitionMs: 300_000,
      maxPartitionMs: 600_000,
      partitionOverlapMs: 2_000,
      maxEventsPerPartition: 10,
      uniformSampleIntervalMs: 2_000,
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
    targetPartitionMs: 300_000,
    maxPartitionMs: 600_000,
    partitionOverlapMs: 2_000,
    maxEventsPerPartition: 6,
    uniformSampleIntervalMs: 5_000,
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

const VISUAL_WINDOW_MS = 8_000;
const SHORT_GAP_MAX_MS = 16_000;

function clampRange(range: AnalysisTimeRange, durationMs: number, minimumDurationMs = 0) {
  let startMs = Math.max(0, Math.min(durationMs, range.startMs));
  let endMs = Math.max(0, Math.min(durationMs, range.endMs));
  if (endMs - startMs < minimumDurationMs && durationMs > 0) {
    const centerMs = Math.max(0, Math.min(durationMs, (range.startMs + range.endMs) / 2));
    startMs = Math.max(0, Math.round(centerMs - minimumDurationMs / 2));
    endMs = Math.min(durationMs, startMs + minimumDurationMs);
    startMs = Math.max(0, endMs - minimumDurationMs);
  }
  return { ...range, startMs, endMs };
}

function pointInRanges(ranges: AnalysisTimeRange[], offsetMs: number) {
  let cursor = 0;
  for (const range of ranges) {
    const length = range.endMs - range.startMs;
    if (offsetMs <= cursor + length) {
      return range.startMs + Math.max(0, offsetMs - cursor);
    }
    cursor += length;
  }
  return ranges.at(-1)?.endMs ?? 0;
}

export function buildAnalysisCandidateWindows(input: {
  durationMs: number;
  budget: number;
  gapRanges?: AnalysisTimeRange[];
  signalRanges?: AnalysisTimeRange[];
}) {
  const durationMs = Math.max(0, input.durationMs);
  const budget = Math.max(0, input.budget);
  if (durationMs === 0 || budget === 0) return [];
  const gaps = (input.gapRanges ?? [])
    .map((range) => clampRange(range, durationMs))
    .filter((range) => range.endMs > range.startMs);
  const shortGaps = gaps.filter((range) => range.endMs - range.startMs <= SHORT_GAP_MAX_MS);
  const longGaps = gaps.filter((range) => range.endMs - range.startMs > SHORT_GAP_MAX_MS);
  const signalWindows = (input.signalRanges ?? [])
    .map((range) => clampRange(range, durationMs, VISUAL_WINDOW_MS))
    .filter((range) => range.endMs > range.startMs);
  const selected: AnalysisTimeRange[] = [];

  function add(candidate: AnalysisTimeRange) {
    if (selected.some((range) => overlaps(range, candidate))) {
      return;
    }
    selected.push(candidate);
  }

  for (const candidate of [...shortGaps, ...signalWindows]) {
    add(candidate);
    if (selected.length >= budget) return selected;
  }

  const totalGapMs = longGaps.reduce((total, range) => total + range.endMs - range.startMs, 0);
  const remaining = budget - selected.length;
  if (totalGapMs > 0 && remaining > 0) {
    for (let index = 0; index < remaining; index += 1) {
      const centerMs = pointInRanges(longGaps, totalGapMs * ((index + 0.5) / remaining));
      add(clampRange({ startMs: centerMs, endMs: centerMs, reason: "distributed_visual_coverage" }, durationMs, VISUAL_WINDOW_MS));
    }

    for (let index = 0; selected.length < budget && index < remaining * 3; index += 1) {
      const fraction = ((index + 1) * 0.61803398875) % 1;
      const centerMs = pointInRanges(longGaps, totalGapMs * fraction);
      add(clampRange({ startMs: centerMs, endMs: centerMs, reason: "distributed_visual_coverage" }, durationMs, VISUAL_WINDOW_MS));
    }
  }

  return selected.slice(0, budget);
}
