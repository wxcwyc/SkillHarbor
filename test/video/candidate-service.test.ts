import { beforeEach, describe, expect, test } from "vitest";

import { createCreativeBrief } from "../../src/video/brief/service";
import { __resetCreativeBriefStoreForTests, confirmCreativeBrief } from "../../src/video/brief/store";
import { generateCampaignCandidates } from "../../src/video/candidates/service";
import { __resetCampaignCandidateStoreForTests, listCampaignCandidates } from "../../src/video/candidates/store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait, markVideoPortraitStale } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import { generatePortraitSlices } from "../../src/video/slices/service";
import { __resetPortraitSliceStoreForTests } from "../../src/video/slices/store";

function portraitInput(jobId: string, sourceAssetId = "video_asset_1"): CreateVideoPortraitInput {
  return {
    jobId,
    sourceAssetIds: [sourceAssetId], analysisBundleIds: ["analysis_1"], evidenceIds: ["evidence_1"], entityProfileIds: ["entity_1"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "game", entityName: "Valorant", entityType: "game", confidence: 0.9 },
    summary: "残局反杀", structure: ["setup", "payoff"],
    timelineUnits: [{
      id: "unit_1", sourceAssetId, analysisBundleId: "analysis_1", semanticSegmentIds: ["segment_1"],
      startMs: 10_000, endMs: 22_000, role: "payoff", summary: "一打二残局反杀", evidenceIds: ["evidence_1"],
      valueDimensions: ["skill", "emotion"], riskFlags: ["toxic_language"],
    }],
    valueMap: [
      { dimension: "skill", score: 0.95, evidenceIds: ["evidence_1"] },
      { dimension: "emotion", score: 0.85, evidenceIds: ["evidence_1"] },
    ],
    clipOpportunities: [{ id: "opportunity_1", timelineUnitIds: ["unit_1"], role: "hook", reason: "结果明确且冲突强", evidenceIds: ["evidence_1"], score: 0.9 }],
    integrityConstraints: ["保留交战起因"], risks: ["toxic_language"],
    quality: { score: 0.9, completeness: 0.9, timedEvidenceCoverage: 1 }, degradedReasons: [], missingContext: [],
    riskBoundaries: [{ code: "risk_1", summary: "需处理辱骂音频", evidenceIds: ["evidence_1"] }], generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetCreativeBriefStoreForTests();
  __resetCampaignCandidateStoreForTests();
  __resetPortraitSliceStoreForTests();
});

function arrange(sourceAssetId = "video_asset_1") {
  const job = createVideoOpsJob({ sourceAssetIds: [sourceAssetId] });
  const portrait = createVideoPortrait(portraitInput(job.id, sourceAssetId));
  confirmVideoPortrait(portrait.id);
  const slices = generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
  const brief = createCreativeBrief({
    jobId: job.id, videoPortraitId: portrait.id, objective: "growth", targetPlatforms: ["douyin"],
    focusPoints: ["skill", "emotion"], outputCount: 2,
  });
  confirmCreativeBrief(brief.id);
  return { job, portrait, brief, slices };
}

describe("campaign candidate service", () => {
  test("persists evidence-bound candidates from portrait opportunities", () => {
    const { job, portrait, brief, slices } = arrange();
    const candidates = generateCampaignCandidates({
      jobId: job.id,
      videoPortraitId: portrait.id,
      creativeBriefId: brief.id,
      materializedSegmentIdBySliceId: { [slices[0]!.id]: "segment-1" },
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      jobId: job.id,
      videoPortraitId: portrait.id,
      videoPortraitVersion: 1,
      creativeBriefId: brief.id,
      creativeBriefVersion: 1,
      sourceAssetId: "video_asset_1",
      portraitTimelineUnitIds: ["unit_1"],
      sourceOpportunityId: "opportunity_1",
      portraitSliceId: slices[0]!.id,
      materializedSegmentId: "segment-1",
      startMs: 10_000,
      endMs: 22_000,
      role: "hook",
      evidenceIds: ["evidence_1"],
      integrityConstraints: ["保留交战起因"],
    });
    expect(candidates[0]!.objectiveScore).toBeGreaterThan(0);
    expect(candidates[0]!.riskScore).toBeGreaterThan(0);
    expect(listCampaignCandidates({ jobId: job.id })).toHaveLength(1);
  });

  test("applies focus boosts to slice roles and suggested uses, not only value dimensions", () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_1"] });
    const portrait = createVideoPortrait(portraitInput(job.id));
    confirmVideoPortrait(portrait.id);
    generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
    const focusedBrief = createCreativeBrief({
      jobId: job.id,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
      focusPoints: ["hook"],
    });
    const unrelatedBrief = createCreativeBrief({
      jobId: job.id,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
      focusPoints: ["unmatched_focus"],
    });
    confirmCreativeBrief(focusedBrief.id);
    confirmCreativeBrief(unrelatedBrief.id);

    const focused = generateCampaignCandidates({
      jobId: job.id,
      videoPortraitId: portrait.id,
      creativeBriefId: focusedBrief.id,
    });
    const unrelated = generateCampaignCandidates({
      jobId: job.id,
      videoPortraitId: portrait.id,
      creativeBriefId: unrelatedBrief.id,
    });

    expect(focused[0]!.objectiveScore).toBeGreaterThan(unrelated[0]!.objectiveScore);
  });

  test("requires confirmed, current portrait and brief versions", () => {
    const { job, portrait, brief } = arrange();
    markVideoPortraitStale(portrait.id, "evidence_changed");
    expect(() => generateCampaignCandidates({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id })).toThrow(/confirmed portrait|stale brief/i);
  });

  test("rejects portrait sources outside the job instead of recalling history", () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_allowed"] });
    const portrait = createVideoPortrait(portraitInput(job.id, "video_asset_history"));
    confirmVideoPortrait(portrait.id);
    const brief = createCreativeBrief({ jobId: job.id, videoPortraitId: portrait.id, objective: "growth", targetPlatforms: ["douyin"] });
    confirmCreativeBrief(brief.id);

    expect(() => generateCampaignCandidates({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id })).toThrow(/outside job/i);
  });
});
