import { describe, expect, test } from "vitest";

import { buildVideoEditPlan, buildVideoEditPlanWithRefinement } from "../../src/video/edit-plan";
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
  test("returns needs_review instead of inventing uniform clips without timed evidence", () => {
    const plan = buildVideoEditPlan(makeBundle("game"), {
      objective: "growth",
      targetPlatform: "douyin",
    });

    expect(plan.contentType).toBe("game");
    expect(plan.status).toBe("needs_review");
    expect(plan.needsReviewReason).toBe("no_timed_candidates");
    expect(plan.clips).toEqual([]);
    expect(plan.hook).toBeTruthy();
    expect(plan.platformVariants[0]?.aspectRatio).toBe("9:16");
  });

  test("only builds uniform summary clips when the caller explicitly requests them", () => {
    const plan = buildVideoEditPlan(makeBundle("game"), {
      objective: "growth",
      targetPlatform: "douyin",
      fallbackMode: "uniform_summary",
    });

    expect(plan.status).toBe("ready");
    expect(plan.needsReviewReason).toBeUndefined();
    expect(plan.clips.length).toBeGreaterThan(0);
  });

  test("includes risk notes for seeding plans", () => {
    const plan = buildVideoEditPlan(makeBundle("seeding"), {
      objective: "conversion",
      targetPlatform: "xiaohongshu",
    });

    expect(plan.riskNotes.join(" ")).toContain("功效");
  });

  test("uses analysis signals instead of uniform segments when signals are available", () => {
    const bundle = makeBundle("game");
    bundle.signals = [
      {
        kind: "audioPeak",
        startMs: 20_000,
        endMs: 24_000,
        score: 0.95,
        labels: ["clutch"],
        evidence: { amplitude: 0.95 },
      },
      {
        kind: "sceneChange",
        startMs: 21_000,
        endMs: 23_000,
        score: 0.8,
        evidence: { timestampMs: 21_000 },
      },
    ];

    const plan = buildVideoEditPlan(bundle, {
      objective: "growth",
      targetPlatform: "douyin",
    });

    expect(plan.status).toBe("ready");
    expect(plan.clips[0]).toMatchObject({
      startMs: 16_500,
      endMs: 29_000,
      role: "hook",
    });
    expect(plan.clips[0]?.reason).toContain("audioPeak");
  });

  test("can refine signal-driven candidates with an LLM reranker", async () => {
    const bundle = makeBundle("game");
    bundle.signals = [
      {
        kind: "audioPeak",
        startMs: 20_000,
        endMs: 24_000,
        score: 0.95,
        labels: ["clutch"],
        evidence: { amplitude: 0.95 },
      },
    ];

    const plan = await buildVideoEditPlanWithRefinement(
      bundle,
      {
        objective: "growth",
        targetPlatform: "douyin",
      },
      {
        requestStructuredJson: async <T>() => ({
          ok: true,
          data: {
            candidates: [{ id: "candidate-0", title: "开局反杀钩子", score: 0.99 }],
          } as T,
        }),
      }
    );

    expect(plan.clips[0]?.title).toBe("开局反杀钩子");
    expect(plan.clips[0]?.reason).toContain("LLM");
  });
});
