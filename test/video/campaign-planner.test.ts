import { beforeEach, describe, expect, test } from "vitest";

import { createCreativeBrief } from "../../src/video/brief/service";
import { __resetCreativeBriefStoreForTests, confirmCreativeBrief } from "../../src/video/brief/store";
import { planCampaign } from "../../src/video/campaign/planner";
import { refreshCampaignPlanStaleness } from "../../src/video/campaign/staleness";
import { __resetCampaignPlanStoreForTests, getCampaignPlan, listCampaignPlans } from "../../src/video/campaign/store";
import { __resetCampaignCandidateStoreForTests } from "../../src/video/candidates/store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";

function portraitInput(jobId: string): CreateVideoPortraitInput {
  const units = [
    { id: "unit_hook", startMs: 1_000, endMs: 8_000, role: "hook", summary: "突然遭遇强敌", values: ["emotion", "novelty"] },
    { id: "unit_proof", startMs: 8_000, endMs: 18_000, role: "proof", summary: "连续精准操作", values: ["skill", "proof"] },
    { id: "unit_payoff", startMs: 18_000, endMs: 27_000, role: "payoff", summary: "完成残局反杀", values: ["emotion", "skill"] },
  ];
  return {
    jobId, sourceAssetIds: ["video_asset_1"], analysisBundleIds: ["analysis_1"], evidenceIds: ["evidence_1", "evidence_2"], entityProfileIds: ["entity_1"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "game", entityName: "Valorant", entityType: "game", confidence: 0.95 },
    summary: "一局排位中的残局反杀", structure: ["setup", "conflict", "payoff"],
    timelineUnits: units.map((unit, index) => ({
      id: unit.id, sourceAssetId: "video_asset_1", analysisBundleId: "analysis_1", semanticSegmentIds: [`segment_${index + 1}`],
      startMs: unit.startMs, endMs: unit.endMs, role: unit.role, summary: unit.summary,
      evidenceIds: [`evidence_${Math.min(index + 1, 2)}`], valueDimensions: unit.values, riskFlags: [],
    })),
    valueMap: [
      { dimension: "emotion", score: 0.9, evidenceIds: ["evidence_1"] },
      { dimension: "novelty", score: 0.85, evidenceIds: ["evidence_1"] },
      { dimension: "skill", score: 0.95, evidenceIds: ["evidence_2"] },
      { dimension: "proof", score: 0.8, evidenceIds: ["evidence_2"] },
    ],
    clipOpportunities: units.map((unit, index) => ({
      id: `opportunity_${index + 1}`, timelineUnitIds: [unit.id], role: unit.role,
      reason: unit.summary, evidenceIds: [`evidence_${Math.min(index + 1, 2)}`], score: 0.92 - index * 0.05,
    })),
    integrityConstraints: ["保留交战上下文"], risks: [], quality: { score: 0.9, completeness: 1, timedEvidenceCoverage: 1 },
    degradedReasons: [], missingContext: [], riskBoundaries: [], generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetCreativeBriefStoreForTests();
  __resetCampaignCandidateStoreForTests();
  __resetCampaignPlanStoreForTests();
});

function arrange(outputCount: 1 | 2 | 3 = 2) {
  const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_1"] });
  const portrait = createVideoPortrait(portraitInput(job.id));
  confirmVideoPortrait(portrait.id);
  const brief = createCreativeBrief({
    jobId: job.id, videoPortraitId: portrait.id, objective: "growth", targetPlatforms: ["douyin", "tiktok"],
    outputCount, focusPoints: ["emotion", "skill"], durationRangeMs: { min: 8_000, max: 30_000 }, maxCrossOutputOverlap: 0.65,
  });
  confirmCreativeBrief(brief.id);
  return { job, portrait, brief };
}

describe("campaign planner", () => {
  test("creates multiple materially different outputs with full provenance", async () => {
    const { job, portrait, brief } = arrange(2);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, { strategize: async () => null });

    expect(campaign.status).toBe("ready");
    expect(campaign.outputs).toHaveLength(2);
    expect(campaign.outputs[0]?.angle).not.toBe(campaign.outputs[1]?.angle);
    expect(campaign.outputs[0]?.hook).not.toBe(campaign.outputs[1]?.hook);
    expect(campaign.outputs[0]?.timeline[0]?.candidateId).not.toBe(campaign.outputs[1]?.timeline[0]?.candidateId);
    for (const output of campaign.outputs) {
      expect(output.voice).toEqual({ language: "zh-CN", voice: "coral", speed: 1.08 });
      expect(output.timeline.length).toBeGreaterThan(0);
      expect(output.narration).toHaveLength(output.timeline.length);
      expect(output.narration!.every((item) => output.timeline.some((clip) => clip.candidateId === item.candidateId))).toBe(true);
      expect(output.narration!.every((item) => /[\u4e00-\u9fff]/.test(item.text))).toBe(true);
      expect(output.timeline[0]).toMatchObject({
        sourceAssetId: "video_asset_1",
        videoPortraitId: portrait.id,
      });
      expect(output.timeline[0]!.portraitTimelineUnitIds.length).toBeGreaterThan(0);
      expect(output.timeline[0]!.evidenceIds.length).toBeGreaterThan(0);
    }
    expect(campaign.degradedReasons).toContain("llm_unavailable_deterministic_campaign");
    expect(getCampaignPlan(campaign.id)?.outputs).toHaveLength(2);
    expect(listCampaignPlans({ jobId: job.id })[0]?.id).toBe(campaign.id);
  });

  test("accepts a valid structured strategy but derives timeline provenance server-side", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async ({ candidates }) => ({
        provider: "test", model: "strategy-model",
        outputs: [{
          angle: "残局决策拆解", hypothesis: "决策解释能提高收藏率", targetPlatform: "douyin",
          candidateIds: [candidates[1]!.id, candidates[2]!.id], hook: "这一步决定了残局结果",
          storyline: ["关键决策", "操作证明", "结果"], caption: "残局不是只看枪法", cta: "收藏后复盘",
          narration: [
            { candidateId: candidates[1]!.id, text: "先看这个关键决策。" },
            { candidateId: candidates[2]!.id, text: "随后用操作完成结果证明。" },
          ],
        }],
      }),
    });

    expect(campaign.generation).toEqual({ mode: "llm", provider: "test", model: "strategy-model" });
    expect(campaign.outputs[0]).toMatchObject({ angle: "残局决策拆解", caption: "残局不是只看枪法" });
    expect(campaign.outputs[0]!.narration).toEqual([
      { candidateId: campaign.outputs[0]!.timeline[0]!.candidateId, text: "先看这个关键决策。" },
      { candidateId: campaign.outputs[0]!.timeline[1]!.candidateId, text: "随后用操作完成结果证明。" },
    ]);
    expect(campaign.outputs[0]!.timeline[0]!.sourceAssetId).toBe("video_asset_1");
  });

  test("rejects unknown candidate IDs from the LLM and falls back deterministically", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async () => ({
        outputs: [{ angle: "伪造", hypothesis: "伪造", targetPlatform: "douyin", candidateIds: ["candidate_outside_job"], hook: "伪造", storyline: [], caption: "伪造", cta: "伪造" }],
      }),
    });

    expect(campaign.generation.mode).toBe("deterministic");
    expect(campaign.degradedReasons).toContain("llm_strategy_validation_failed");
    expect(campaign.outputs[0]!.timeline.every((clip) => clip.sourceAssetId === "video_asset_1")).toBe(true);
  });

  test("supports three outputs while respecting the minimum duration", async () => {
    const { job, portrait, brief } = arrange(3);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, { strategize: async () => null });

    expect(campaign.outputs).toHaveLength(3);
    expect(new Set(campaign.outputs.map((output) => output.hook)).size).toBe(3);
    expect(campaign.outputs.every((output) => output.durationTargetMs >= 8_000 && output.durationTargetMs <= 30_000)).toBe(true);
  });

  test("marks campaign and candidates stale when the source portrait becomes stale", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, { strategize: async () => null });
    const { markVideoPortraitStale } = await import("../../src/video/portrait/store");
    markVideoPortraitStale(portrait.id, "evidence_changed");

    expect(refreshCampaignPlanStaleness(campaign.id)).toMatchObject({ status: "stale", staleReason: "portrait_stale" });
    const { listCampaignCandidates } = await import("../../src/video/candidates/store");
    expect(listCampaignCandidates({ creativeBriefId: brief.id }).every((candidate) => candidate.status === "stale")).toBe(true);
  });
});
