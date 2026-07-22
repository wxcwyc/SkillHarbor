import type { VideoAnalysisPartition } from "../analysis-types";

export type AnalysisPartitionBoundary = {
  timestampMs: number;
  kind: "scene" | "silence";
  score: number;
};

export type BuildAnalysisPartitionsInput = {
  durationMs: number;
  targetDurationMs: number;
  maxDurationMs: number;
  overlapMs: number;
  boundaries?: AnalysisPartitionBoundary[];
};

const BOUNDARY_TOLERANCE_MS = 30_000;

function requireFinite(name: string, value: number) {
  if (!Number.isFinite(value)) {
    throw new TypeError(`${name} must be finite`);
  }
}

function validateInput(input: BuildAnalysisPartitionsInput) {
  requireFinite("durationMs", input.durationMs);
  requireFinite("targetDurationMs", input.targetDurationMs);
  requireFinite("maxDurationMs", input.maxDurationMs);
  requireFinite("overlapMs", input.overlapMs);

  if (input.durationMs <= 0) throw new RangeError("durationMs must be positive");
  if (input.targetDurationMs <= 0) throw new RangeError("targetDurationMs must be positive");
  if (input.maxDurationMs < input.targetDurationMs) {
    throw new RangeError("maxDurationMs must be at least targetDurationMs");
  }
  if (input.overlapMs < 0) throw new RangeError("overlapMs must not be negative");

  for (const boundary of input.boundaries ?? []) {
    requireFinite("boundary.timestampMs", boundary.timestampMs);
    requireFinite("boundary.score", boundary.score);
  }
}

function selectStableBoundary(input: {
  boundaries: AnalysisPartitionBoundary[];
  targetMs: number;
  startMs: number;
  hardEndMs: number;
}) {
  return input.boundaries
    .filter(
      (boundary) =>
        boundary.timestampMs > input.startMs &&
        boundary.timestampMs <= input.hardEndMs &&
        Math.abs(boundary.timestampMs - input.targetMs) <= BOUNDARY_TOLERANCE_MS,
    )
    .sort(
      (left, right) =>
        right.score - left.score ||
        Math.abs(left.timestampMs - input.targetMs) - Math.abs(right.timestampMs - input.targetMs) ||
        left.timestampMs - right.timestampMs,
    )[0]?.timestampMs;
}

export function buildAnalysisPartitions(input: BuildAnalysisPartitionsInput): VideoAnalysisPartition[] {
  validateInput(input);
  const boundaries = (input.boundaries ?? []).filter(
    (boundary) => boundary.timestampMs > 0 && boundary.timestampMs < input.durationMs,
  );
  const ownership: Array<{ startMs: number; endMs: number }> = [];
  let startMs = 0;

  while (startMs < input.durationMs) {
    const remainingMs = input.durationMs - startMs;
    if (remainingMs <= input.targetDurationMs * 1.5 && remainingMs <= input.maxDurationMs) {
      ownership.push({ startMs, endMs: input.durationMs });
      break;
    }

    const targetMs = startMs + input.targetDurationMs;
    const hardEndMs = Math.min(input.durationMs, startMs + input.maxDurationMs);
    const endMs =
      selectStableBoundary({ boundaries, targetMs, startMs, hardEndMs }) ?? Math.min(targetMs, hardEndMs);

    if (endMs <= startMs) {
      throw new Error("partitioning did not advance");
    }
    ownership.push({ startMs, endMs });
    startMs = endMs;
  }

  return ownership.map((range, index) => ({
    id: `partition_${index + 1}`,
    ...range,
    overlapBeforeMs: index === 0 ? 0 : Math.min(input.overlapMs, range.startMs),
    overlapAfterMs:
      index === ownership.length - 1 ? 0 : Math.min(input.overlapMs, input.durationMs - range.endMs),
    status: "pending",
  }));
}
