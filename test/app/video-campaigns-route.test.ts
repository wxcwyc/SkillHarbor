import { beforeEach, describe, expect, test } from "vitest";

import { createCreativeBrief } from "../../src/video/brief/service";
import { __resetCreativeBriefStoreForTests, confirmCreativeBrief } from "../../src/video/brief/store";
import { __resetCampaignPlanStoreForTests } from "../../src/video/campaign/store";
import { __resetCampaignCandidateStoreForTests } from "../../src/video/candidates/store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetOutputPlanStoreForTests, getOutputPlan } from "../../src/video/output-plan/store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import { __resetVoiceoverGenerationForTests } from "../../src/video/voiceover/generation";

beforeEach(() => {
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetCreativeBriefStoreForTests();
  __resetCampaignCandidateStoreForTests();
  __resetCampaignPlanStoreForTests();
  __resetOutputPlanStoreForTests();
  __resetVoiceoverGenerationForTests();
  delete process.env.OPENAI_API_KEY;
  delete process.env.SKILLHARBOR_LLM_API_KEY;
});

function arrange() {
  const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_api"] });
  const input: CreateVideoPortraitInput = {
    jobId: job.id, sourceAssetIds: ["video_asset_api"], analysisBundleIds: ["analysis_api"], evidenceIds: ["evidence_api"], entityProfileIds: ["entity_api"], status: "needs_confirmation",
    contentIdentity: { contentType: "knowledge", entityName: "测试主题", entityType: "topic", confidence: 0.9 }, summary: "解释一个问题", structure: ["question", "answer"],
    timelineUnits: [{ id: "unit_api", sourceAssetId: "video_asset_api", analysisBundleId: "analysis_api", semanticSegmentIds: ["segment_api"], startMs: 1_000, endMs: 12_000, role: "answer", summary: "给出核心答案", evidenceIds: ["evidence_api"], valueDimensions: ["clarity"], riskFlags: [] }],
    valueMap: [{ dimension: "clarity", score: 0.9, evidenceIds: ["evidence_api"] }],
    clipOpportunities: [{ id: "opportunity_api", timelineUnitIds: ["unit_api"], role: "hook", reason: "答案明确", evidenceIds: ["evidence_api"], score: 0.9 }],
    integrityConstraints: ["保留问题"], risks: [], quality: { score: 0.9, completeness: 1, timedEvidenceCoverage: 1 }, degradedReasons: [], missingContext: [], riskBoundaries: [], generation: { mode: "deterministic" }, dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
  const portrait = createVideoPortrait(input);
  confirmVideoPortrait(portrait.id);
  const brief = createCreativeBrief({ jobId: job.id, videoPortraitId: portrait.id, objective: "education", targetPlatforms: ["douyin"], durationRangeMs: { min: 8_000, max: 30_000 } });
  confirmCreativeBrief(brief.id);
  return { job, portrait, brief };
}

describe("video campaigns API", () => {
  test("plans and restores a campaign using server-side portrait and brief IDs", async () => {
    const { job, portrait, brief } = arrange();
    const route = await import("../../app/api/video/campaigns/route");
    const response = await route.POST(new Request("http://localhost/api/video/campaigns", {
      method: "POST",
      body: JSON.stringify({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id, sourceAssetId: "forged_asset" }),
    }));
    const created = await response.json();
    expect(response.status).toBe(201);
    expect(created.campaign.outputs[0].timeline[0]).toMatchObject({ sourceAssetId: "video_asset_api", videoPortraitId: portrait.id });

    const listed = await route.GET(new Request(`http://localhost/api/video/campaigns?jobId=${job.id}`));
    expect((await listed.json()).campaigns[0].id).toBe(created.campaign.id);
  });

  test("returns 201 without queueing TTS when trusted knowledge keeps its original audio", async () => {
    const { job, portrait, brief } = arrange();
    const route = await import("../../app/api/video/campaigns/route");
    const response = await route.POST(new Request("http://localhost/api/video/campaigns", {
      method: "POST",
      body: JSON.stringify({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }),
    }));
    const created = await response.json();

    await new Promise((resolve) => setTimeout(resolve, 0));

    const outputPlanId = created.campaign.outputs[0].id;
    expect(response.status).toBe(201);
    expect(getOutputPlan(outputPlanId)?.timeline).toMatchObject({
      narration: [],
      audio: { voiceoverMode: "original", originalVolume: 1, voiceoverVolume: 0 },
    });
  });
});
