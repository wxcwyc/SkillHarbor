import { describe, expect, test } from "vitest";

import { buildVideoEditPlan } from "../../src/video/edit-plan";
import type { VideoAnalysisBundle } from "../../src/video/types";

function makeBundle(
  contentType: VideoAnalysisBundle["classification"]["contentType"]
): VideoAnalysisBundle {
  return {
    assetId: "asset-1",
    metadata: { title: "Demo", durationMs: 60_000, source: "local" },
    signals: [],
    classification: {
      contentType,
      confidence: 0.8,
      objective: "growth",
      selectedProfileId: `content.${contentType}.default`,
      reasons: [],
    },
    riskSignals: [],
    createdAt: "2026-06-08T00:00:00.000Z",
  };
}

describe("buildVideoEditPlan", () => {
  test("builds a game edit plan with hook and clips", () => {
    const plan = buildVideoEditPlan(makeBundle("game"), {
      objective: "growth",
      targetPlatform: "douyin",
    });

    expect(plan.contentType).toBe("game");
    expect(plan.clips.length).toBeGreaterThan(0);
    expect(plan.hook).toBeTruthy();
    expect(plan.platformVariants[0]?.aspectRatio).toBe("9:16");
  });

  test("includes risk notes for seeding plans", () => {
    const plan = buildVideoEditPlan(makeBundle("seeding"), {
      objective: "conversion",
      targetPlatform: "xiaohongshu",
    });

    expect(plan.riskNotes.join(" ")).toContain("功效");
  });
});
