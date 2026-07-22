import { describe, expect, test } from "vitest";

import {
  buildAnalysisCandidateWindows,
  evaluateAnalysisEvidence,
  resolveAnalysisPolicy,
} from "../../src/video/analysis/policy";

describe("video analysis policy", () => {
  test("uses bounded standard and deep analysis budgets", () => {
    const standard = resolveAnalysisPolicy("standard", 30 * 60_000);
    const deep = resolveAnalysisPolicy("deep", 30 * 60_000);

    expect(standard.coarseFrameBudget).toBe(120);
    expect(standard.visualWindowBudget).toBe(12);
    expect(standard.framesPerVisualWindow).toBe(3);
    expect(deep.visualWindowBudget).toBeGreaterThan(standard.visualWindowBudget);
    expect(deep.version).not.toBe(standard.version);
  });

  test("defines partition and per-partition event budgets while retaining the visual window budget", () => {
    const standard = resolveAnalysisPolicy("standard", 30 * 60_000);
    const deep = resolveAnalysisPolicy("deep", 30 * 60_000);

    expect(standard).toMatchObject({
      targetPartitionMs: 300_000,
      maxPartitionMs: 600_000,
      partitionOverlapMs: 2_000,
      maxEventsPerPartition: 6,
      uniformSampleIntervalMs: 5_000,
      visualWindowBudget: 12,
    });
    expect(deep).toMatchObject({
      targetPartitionMs: 300_000,
      maxPartitionMs: 600_000,
      partitionOverlapMs: 2_000,
      maxEventsPerPartition: 10,
      uniformSampleIntervalMs: 2_000,
      visualWindowBudget: 20,
    });
  });

  test.each([Number.NaN, Number.POSITIVE_INFINITY])("rejects a non-finite analysis duration: %s", (durationMs) => {
    expect(() => resolveAnalysisPolicy("standard", durationMs)).toThrow();
  });

  test("treats well-covered timed text as sufficient evidence", () => {
    expect(
      evaluateAnalysisEvidence({
        transcriptCoverage: 0.86,
        timedTranscriptSegmentCount: 8,
        classificationConfidence: 0.82,
        signalCount: 4,
      }),
    ).toMatchObject({ sufficient: true, reason: "sufficient_evidence" });
  });

  test("deduplicates and caps visual candidate windows", () => {
    const windows = buildAnalysisCandidateWindows({
      durationMs: 120_000,
      budget: 2,
      gapRanges: [{ startMs: 10_000, endMs: 20_000 }],
      signalRanges: [
        { startMs: 12_000, endMs: 18_000 },
        { startMs: 70_000, endMs: 74_000 },
        { startMs: 100_000, endMs: 108_000 },
      ],
    });

    expect(windows).toHaveLength(2);
    expect(windows[0]).toMatchObject({ startMs: 10_000, endMs: 20_000 });
    expect(windows[1]!.startMs).toBeLessThanOrEqual(70_000);
    expect(windows[1]!.endMs).toBeGreaterThanOrEqual(74_000);
  });

  test("uses technical signals and distributed coverage for a long transcript gap", () => {
    const windows = buildAnalysisCandidateWindows({
      durationMs: 300_000,
      budget: 6,
      gapRanges: [{ startMs: 0, endMs: 300_000, reason: "missing_or_untimed_transcript" }],
      signalRanges: [
        { startMs: 118_000, endMs: 124_000, reason: "sceneChange" },
        { startMs: 238_000, endMs: 244_000, reason: "audioPeak" },
      ],
    });

    expect(windows).toHaveLength(6);
    expect(windows.some((window) => window.startMs <= 118_000 && window.endMs >= 124_000)).toBe(true);
    expect(windows.some((window) => window.startMs <= 238_000 && window.endMs >= 244_000)).toBe(true);
    expect(windows.every((window) => window.endMs - window.startMs <= 16_000)).toBe(true);
    expect(windows.some((window) => window.startMs < 75_000)).toBe(true);
    expect(windows.some((window) => window.endMs > 225_000)).toBe(true);
  });

  test("expands point-in-time technical signals into usable visual windows", () => {
    const windows = buildAnalysisCandidateWindows({
      durationMs: 60_000,
      budget: 1,
      signalRanges: [{ startMs: 30_000, endMs: 30_000, reason: "sceneChange" }],
    });

    expect(windows).toHaveLength(1);
    expect(windows[0]!.startMs).toBeLessThan(30_000);
    expect(windows[0]!.endMs).toBeGreaterThan(30_000);
  });
});
