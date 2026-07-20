import { describe, expect, test } from "vitest";
import { buildVideoPortrait } from "../../src/video/portrait/service";
import type { VideoAnalysisBundle } from "../../src/video/types";

function bundle(
  signals: VideoAnalysisBundle["signals"],
  overrides: Partial<Omit<VideoAnalysisBundle, "assetId" | "metadata" | "signals" | "classification" | "riskSignals" | "createdAt">> = {},
): VideoAnalysisBundle {
  return {
    assetId: "asset-1",
    metadata: { title: "Demo", durationMs: 60_000, source: "local" },
    signals,
    classification: { contentType: "game", confidence: 0.82, reasons: ["game signals"] },
    riskSignals: [],
    createdAt: "2026-07-20T00:00:00.000Z",
    ...overrides,
  };
}

describe("buildVideoPortrait", () => {
  test("does not create visible timeline units or clip opportunities from technical-only signals", () => {
    const result = buildVideoPortrait({
      jobId: "job-1",
      version: 1,
      bundle: bundle([
        { kind: "silenceBreak", startMs: 8_000, endMs: 9_000, score: 0.74 },
        { kind: "sceneChange", startMs: 10_000, endMs: 11_000, score: 0.88, text: "镜头切换" },
        { kind: "audioPeak", startMs: 12_000, endMs: 14_000, score: 0.92, text: "团战爆发" },
      ]),
    });
    expect(result.status).toBe("needs_confirmation");
    expect(result.timelineUnits).toEqual([]);
    expect(result.evidenceIds).toEqual([]);
    expect(result.clipOpportunities).toEqual([]);
    expect(result.quality).toBeLessThan(0.5);
    expect(result.degradedReasons).toContain("needs_review");
    expect(result.degradedReasons).toContain("no_semantic_evidence");
  });

  test("creates traceable semantic units from transcript and frame ocr signals", () => {
    const result = buildVideoPortrait({
      jobId: "job-1",
      version: 1,
      bundle: bundle([
        { kind: "transcript", startMs: 2_000, endMs: 5_000, score: 0.81, text: "主播解释连招起手时机" },
        { kind: "frameOcr", startMs: 6_000, endMs: 8_000, score: 0.72, text: "决赛圈 倒计时 00:15" },
      ]),
    });
    expect(result.timelineUnits).toHaveLength(2);
    expect(result.timelineUnits[0]).toMatchObject({
      id: "asset-1:unit:0",
      sourceAssetId: "asset-1",
      startMs: 2_000,
      endMs: 5_000,
      summary: "主播解释连招起手时机",
      evidenceIds: ["asset-1:signal:0"],
    });
    expect(result.timelineUnits[1]).toMatchObject({
      id: "asset-1:unit:1",
      startMs: 6_000,
      endMs: 8_000,
      summary: "决赛圈 倒计时 00:15",
      evidenceIds: ["asset-1:signal:1"],
    });
    expect(result.evidenceIds).toEqual(["asset-1:signal:0", "asset-1:signal:1"]);
  });

  test("uses semantic bundle context to support timed signal text and clip opportunities without inventing timing", () => {
    const result = buildVideoPortrait({
      jobId: "job-1",
      version: 1,
      bundle: bundle(
        [{ kind: "audioPeak", startMs: 15_000, endMs: 18_000, score: 0.92, text: "主播强调反打时机" }],
        {
          transcriptText: "主播强调反打时机，并解释为什么这个时间点要回头反打。",
          visualSummary: "角色残血后反打并完成收割。",
        },
      ),
    });
    expect(result.timelineUnits).toHaveLength(1);
    expect(result.timelineUnits[0]).toMatchObject({
      id: "asset-1:unit:0",
      startMs: 15_000,
      endMs: 18_000,
      summary: "主播强调反打时机",
      evidenceIds: ["asset-1:signal:0", "asset-1:transcriptText", "asset-1:visualSummary"],
    });
    expect(result.clipOpportunities).toHaveLength(1);
    expect(result.clipOpportunities[0]).toMatchObject({
      timelineUnitId: "asset-1:unit:0",
      score: 0.92,
      evidenceIds: ["asset-1:signal:0", "asset-1:transcriptText", "asset-1:visualSummary"],
    });
  });

  test("uses user context for the portrait summary without inventing timed units", () => {
    const result = buildVideoPortrait({
      jobId: "job-1",
      version: 1,
      bundle: bundle([{ kind: "silenceBreak", startMs: 1_000, endMs: 2_000, score: 0.9 }]),
      userContext: {
        entityLabel: "Kingdom Come: Deliverance",
        backgroundText: "无解说的中世纪 RPG 世界探索",
        trustedText: "",
      },
    });
    expect(result.summary).toContain("无解说的中世纪 RPG 世界探索");
    expect(result.timelineUnits).toEqual([]);
  });
});
