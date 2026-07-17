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
    expect(windows[1]).toMatchObject({ startMs: 70_000, endMs: 74_000 });
  });
});
