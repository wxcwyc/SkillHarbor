import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoOpsJobStoreForTests, createVideoOpsJob, getVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import { generatePortraitSlices } from "../../src/video/slices/service";
import { __resetPortraitSliceStoreForTests, listPortraitSlices } from "../../src/video/slices/store";

function portraitInput(jobId: string): CreateVideoPortraitInput {
  return {
    jobId,
    sourceAssetIds: ["video_asset_1"], analysisBundleIds: ["analysis_1"], evidenceIds: ["visual_1"], entityProfileIds: ["entity_1"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "game", entityName: "Valorant", entityType: "game", confidence: 0.9 },
    summary: "残局反杀", structure: ["conflict", "payoff"],
    timelineUnits: [{
      id: "unit_1", sourceAssetId: "video_asset_1", analysisBundleId: "analysis_1", semanticSegmentIds: ["segment_1"],
      startMs: 10_000, endMs: 22_000, role: "payoff", summary: "一打二残局反杀", evidenceIds: ["visual_1"],
      eventType: "combat_clutch", outcome: "反杀成功", valueDimensions: ["skill", "emotion"],
      recommendedUses: ["hook", "payoff"], avoidReasons: ["不能省略交战起因"], confidence: 0.92, riskFlags: ["toxic_language"],
    }],
    valueMap: [{ dimension: "skill", score: 0.92, evidenceIds: ["visual_1"] }],
    clipOpportunities: [{ id: "opportunity_1", timelineUnitIds: ["unit_1"], role: "hook", reason: "强结果", evidenceIds: ["visual_1"], score: 0.9 }],
    integrityConstraints: ["保留交战起因"], risks: ["toxic_language"],
    quality: { score: 0.9, completeness: 0.6, timedEvidenceCoverage: 1 }, degradedReasons: [], missingContext: [], riskBoundaries: [],
    generation: { mode: "deterministic" }, dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetPortraitSliceStoreForTests();
});

describe("portrait slice service", () => {
  test("persists objective-independent slices from a confirmed portrait", () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_1"] });
    const portrait = createVideoPortrait(portraitInput(job.id));
    confirmVideoPortrait(portrait.id);

    const slices = generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });

    expect(slices).toHaveLength(1);
    expect(slices[0]).toMatchObject({
      jobId: job.id,
      videoPortraitId: portrait.id,
      sourceAssetId: "video_asset_1",
      startMs: 10_000,
      endMs: 22_000,
      semanticSummary: "一打二残局反杀",
      evidenceIds: ["visual_1"],
      valueDimensions: ["skill", "emotion"],
      suggestedUses: ["hook", "payoff"],
      integrityRisk: { constraints: ["保留交战起因"], riskFlags: ["toxic_language"], avoidReasons: ["不能省略交战起因"] },
    });
    expect(slices[0]).not.toHaveProperty("creativeBriefId");
    expect(getVideoOpsJob(job.id)?.sliceIds).toEqual([slices[0]!.id]);
    expect(listPortraitSlices({ jobId: job.id, videoPortraitId: portrait.id })).toEqual(slices);
  });

  test("reuses persisted slices for the same immutable portrait version", () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_1"] });
    const portrait = createVideoPortrait(portraitInput(job.id));
    confirmVideoPortrait(portrait.id);

    const first = generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
    const second = generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });

    expect(second).toEqual(first);
  });

  test("rejects unconfirmed portraits and sources outside the job", () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_allowed"] });
    const portrait = createVideoPortrait({ ...portraitInput(job.id), sourceAssetIds: ["video_asset_history"], timelineUnits: [{ ...portraitInput(job.id).timelineUnits[0]!, sourceAssetId: "video_asset_history" }] });
    expect(() => generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id })).toThrow(/confirmed portrait/i);
    confirmVideoPortrait(portrait.id);
    expect(() => generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id })).toThrow(/outside job/i);
  });
});
