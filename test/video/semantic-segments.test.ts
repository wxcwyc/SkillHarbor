import { describe, expect, test } from "vitest";

import { buildVideoSemanticSegments } from "../../src/video/analysis/semantic-segments";

describe("video semantic segments", () => {
  test("builds traceable segments from transcript and signal boundaries", () => {
    const segments = buildVideoSemanticSegments({
      durationMs: 12_000,
      contentType: "tutorial",
      transcriptSegments: [
        { id: "t1", startMs: 0, endMs: 5_000, text: "第一步打开设置", source: "transcript" },
        { id: "t2", startMs: 5_000, endMs: 12_000, text: "第二步保存结果", source: "transcript" },
      ],
      signals: [
        { kind: "sceneChange", startMs: 5_000, endMs: 7_000, score: 0.8 },
        { kind: "frameOcr", startMs: 9_000, endMs: 10_000, score: 0.9, text: "保存成功" },
      ],
    });

    expect(segments.length).toBeGreaterThanOrEqual(2);
    expect(segments[0]).toMatchObject({ startMs: 0, summary: expect.stringContaining("第一步") });
    expect(segments.flatMap((segment) => segment.evidenceIds)).toEqual(
      expect.arrayContaining(["t1", "t2", "signal_sceneChange_1", "signal_frameOcr_2"]),
    );
    expect(segments.every((segment) => segment.evidenceIds.length > 0)).toBe(true);
  });

  test("returns no semantic segments without timed evidence", () => {
    expect(buildVideoSemanticSegments({
      durationMs: 60_000,
      contentType: "unknown",
      transcriptSegments: [],
      signals: [],
    })).toEqual([]);
  });
});
