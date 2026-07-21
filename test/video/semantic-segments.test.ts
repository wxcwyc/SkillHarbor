import { describe, expect, test } from "vitest";

import { buildVideoSemanticSegments } from "../../src/video/analysis/semantic-segments";

describe("video semantic segments", () => {
  test("does not build user-visible segments from technical signals alone", () => {
    const segments = buildVideoSemanticSegments({
      durationMs: 12_000,
      contentType: "unknown",
      transcriptSegments: [],
      signals: [
        { kind: "sceneChange", startMs: 5_000, endMs: 7_000, score: 0.8 },
        { kind: "speechActivity", startMs: 1_000, endMs: 4_000, score: 0.7 },
        { kind: "silenceBreak", startMs: 7_000, endMs: 7_500, score: 0.9 },
        { kind: "audioPeak", startMs: 8_000, endMs: 9_000, score: 0.85 },
        { kind: "subtitleDensity", startMs: 9_000, endMs: 10_000, score: 0.6, labels: ["dense"] },
        { kind: "hud", startMs: 2_000, endMs: 11_000, score: 0.5, text: "combo meter" },
        { kind: "frameOcr", startMs: 9_000, endMs: 10_000, score: 0.9 },
      ],
    });

    expect(segments).toEqual([]);
  });

  test("builds traceable segments from timed transcript evidence", () => {
    const segments = buildVideoSemanticSegments({
      durationMs: 12_000,
      contentType: "tutorial",
      transcriptSegments: [
        { id: "t1", startMs: 0, endMs: 5_000, text: "第一步打开设置", source: "transcript" },
        { id: "t2", startMs: 5_000, endMs: 12_000, text: "第二步保存结果", source: "transcript" },
      ],
      signals: [{ kind: "sceneChange", startMs: 5_000, endMs: 7_000, score: 0.8 }],
    });

    expect(segments.length).toBeGreaterThanOrEqual(2);
    expect(segments[0]).toMatchObject({
      startMs: 0,
      summary: expect.stringContaining("第一步"),
      evidenceIds: expect.arrayContaining(["t1"]),
      evidenceKinds: expect.arrayContaining(["transcript"]),
    });
    expect(segments[1]).toMatchObject({
      summary: expect.stringContaining("第二步"),
      evidenceIds: expect.arrayContaining(["t2"]),
      evidenceKinds: expect.arrayContaining(["transcript"]),
    });
    expect(segments.flatMap((segment) => segment.evidenceIds)).not.toContain("signal_sceneChange_1");
  });

  test("uses technical boundaries without promoting them into semantic evidence", () => {
    const segments = buildVideoSemanticSegments({
      durationMs: 10_000,
      contentType: "unknown",
      transcriptSegments: [
        { id: "t1", startMs: 0, endMs: 10_000, text: "完整讲解流程", source: "transcript" },
      ],
      signals: [{ kind: "sceneChange", startMs: 5_000, endMs: 5_000, score: 0.8 }],
    });

    expect(segments).toEqual([
      expect.objectContaining({
        startMs: 0,
        endMs: 5_000,
        summary: "完整讲解流程",
        evidenceIds: ["t1"],
        evidenceKinds: ["transcript"],
      }),
      expect.objectContaining({
        startMs: 5_000,
        endMs: 10_000,
        summary: "完整讲解流程",
        evidenceIds: ["t1"],
        evidenceKinds: ["transcript"],
      }),
    ]);
    expect(segments.every((segment) => !segment.summary.includes("sceneChange"))).toBe(true);
    expect(segments.flatMap((segment) => segment.evidenceIds)).not.toContain("signal_sceneChange_1");
  });

  test("treats frame OCR text as semantic evidence", () => {
    const segments = buildVideoSemanticSegments({
      durationMs: 8_000,
      contentType: "unknown",
      transcriptSegments: [],
      signals: [{ kind: "frameOcr", startMs: 1_000, endMs: 4_000, score: 0.9, text: "限时优惠 立刻下单" }],
    });

    expect(segments).toEqual([
      expect.objectContaining({
        summary: expect.stringContaining("限时优惠"),
        evidenceIds: ["signal_frameOcr_1"],
        evidenceKinds: ["frameOcr"],
      }),
    ]);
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
