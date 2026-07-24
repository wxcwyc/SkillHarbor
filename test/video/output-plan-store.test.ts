import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetOutputPlanStoreForTests,
  createOutputPlansForCampaign,
  createOutputPlanVersion,
  deleteOutputPlan,
  duplicateOutputPlan,
  getOutputPlan,
  listOutputPlans,
  listOutputPlanVersions,
  migrateOutputPlan,
  restoreOutputPlanVersion,
  updateOutputPlan,
} from "../../src/video/output-plan/store";
import type { CampaignPlan } from "../../src/video/campaign/types";

function campaign(): CampaignPlan {
  return {
    id: "campaign_1", jobId: "job_1", version: 1, status: "ready",
    videoPortraitId: "portrait_1", videoPortraitVersion: 1, creativeBriefId: "brief_1", creativeBriefVersion: 1,
    candidateIds: ["candidate_1"], generation: { mode: "deterministic" }, degradedReasons: [],
    outputs: [{
      id: "campaign_1_output_1", angle: "操作视角", hypothesis: "提高关注", targetPlatform: "douyin", durationTargetMs: 10_000,
      timeline: [{ candidateId: "candidate_1", sourceAssetId: "asset_1", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_1"], evidenceIds: ["evidence_1"], startMs: 1_000, endMs: 11_000, role: "hook", title: "关键操作", reason: "冲突强", riskFlags: [] }],
      narration: [{ candidateId: "candidate_1", text: "关键操作出现，局面从这里发生变化。" }],
      hook: "先看结果", storyline: ["hook"], caption: "关键操作", cta: "关注复盘", riskNotes: [], diversityNotes: [],
    }],
    createdAt: "2026-07-16T00:00:00.000Z", updatedAt: "2026-07-16T00:00:00.000Z",
  };
}

beforeEach(() => __resetOutputPlanStoreForTests());

describe("output plan store", () => {
  test("creates a unified editable timeline from each campaign output", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    expect(plan).toMatchObject({ id: "campaign_1_output_1", campaignId: "campaign_1", revision: 1, schemaVersion: 1 });
    expect(plan?.timeline.clips[0]).toMatchObject({ id: "candidate_1", sourceAssetId: "asset_1", enabled: true });
    expect(plan?.timeline).toMatchObject({
      subtitles: [{ startMs: 0, endMs: 10_000, text: "关键操作出现，局面从这里发生变化。", stylePreset: "clean" }],
      narration: [{ startMs: 0, endMs: 10_000, text: "关键操作出现，局面从这里发生变化。", evidenceIds: ["evidence_1"], voiceover: { status: "pending" } }],
      audio: {
        originalVolume: 1,
        voiceoverVolume: 1,
        voice: { language: "zh-CN", voice: "alloy", speed: 1 },
        bgm: null,
      },
      subtitleStyle: {
        preset: "clean",
        fontColor: "#FFFFFF",
        backgroundColor: "#000000",
        position: "bottom",
      },
    });
    expect(plan?.delivery).toMatchObject({ title: "关键操作", aspectRatio: "9:16", subtitleMode: "burn_in" });
    expect(getOutputPlan(plan!.id)?.timeline.clips[0]?.evidenceIds).toEqual(["evidence_1"]);
  });

  test("uses revisions to reject stale writes and preserves provenance boundaries", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const updated = updateOutputPlan(plan!.id, 1, {
      timeline: {
        ...plan!.timeline,
        clips: [{ ...plan!.timeline.clips[0]!, startMs: 2_000, endMs: 10_000 }],
      },
    });
    expect(updated?.revision).toBe(2);
    expect(() => updateOutputPlan(plan!.id, 1, { caption: "旧页面覆盖" })).toThrow(/revision conflict/i);
    expect(() => updateOutputPlan(plan!.id, 2, {
      timeline: { ...updated!.timeline, clips: [{ ...updated!.timeline.clips[0]!, sourceAssetId: "asset_outside_job" }] },
    })).toThrow(/source asset/i);
  });

  test("creates explicit restore points and migrates legacy output shapes", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const version = createOutputPlanVersion(plan!.id);
    expect(version).toMatchObject({ outputPlanId: plan!.id, version: 1, revision: 1 });
    expect(listOutputPlanVersions(plan!.id)).toHaveLength(1);

    const migrated = migrateOutputPlan({
      id: "legacy_output", campaignId: "campaign_old", jobId: "job_old", targetPlatform: "douyin",
      timeline: [{ candidateId: "candidate_old", sourceAssetId: "asset_old", videoPortraitId: "portrait_old", portraitTimelineUnitIds: [], evidenceIds: [], startMs: 0, endMs: 5_000, role: "hook", title: "旧片段", reason: "旧数据", riskFlags: [] }],
    });
    expect(migrated).toMatchObject({ schemaVersion: 1, revision: 1, timeline: { clips: [{ id: "candidate_old", enabled: true }], narration: [] } });
  });

  test("accepts only evidence-backed narration inside the output plan boundary", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const timeline = {
      ...plan!.timeline,
      narration: [{
        id: "narration_1",
        startMs: 0,
        endMs: 2_000,
        text: "这次关键操作改变了局面",
        evidenceIds: ["evidence_1"],
        voiceover: { status: "ready" as const, artifactId: "forged", storagePath: "/etc/passwd" },
      }],
    };

    const updated = updateOutputPlan(plan!.id, plan!.revision, { timeline })!;
    expect(updated.timeline.narration).toEqual([expect.objectContaining({ voiceover: { status: "pending" } })]);
    expect(() => updateOutputPlan(plan!.id, updated.revision, {
      timeline: { ...timeline, narration: [{ ...timeline.narration[0]!, evidenceIds: ["evidence_outside_plan"] }] },
    })).toThrow(/narration evidence/i);
  });

  test("duplicates, soft-deletes and restores editable output plans", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const version = createOutputPlanVersion(plan!.id, 1)!;
    const updated = updateOutputPlan(plan!.id, 1, { caption: "修改后" })!;

    const restored = restoreOutputPlanVersion(plan!.id, version.id, updated.revision)!;
    expect(restored).toMatchObject({ id: plan!.id, revision: 3, caption: plan!.caption, status: "active" });

    const duplicate = duplicateOutputPlan(plan!.id)!;
    expect(duplicate).toMatchObject({ campaignId: plan!.campaignId, revision: 1, status: "active" });
    expect(duplicate.id).not.toBe(plan!.id);

    expect(deleteOutputPlan(duplicate.id, 1)).toMatchObject({ status: "deleted", revision: 2 });
    expect(listOutputPlans({ campaignId: plan!.campaignId }).map((item) => item.id)).toEqual([plan!.id]);
  });
});
