import { beforeEach, describe, expect, test } from "vitest";
import { join } from "node:path";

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
  updateOutputPlanVoiceovers,
} from "../../src/video/output-plan/store";
import type { CampaignPlan } from "../../src/video/campaign/types";
import { videoOpsStorePath } from "../../src/video/persistence";
import { createNarrationVoiceoverFingerprint } from "../../src/video/voiceover/service";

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

function campaignWithTwoNarrations(): CampaignPlan {
  const base = campaign();
  return {
    ...base,
    outputs: [{
      ...base.outputs[0]!,
      timeline: [
        ...base.outputs[0]!.timeline,
        {
          candidateId: "candidate_2",
          sourceAssetId: "asset_1",
          videoPortraitId: "portrait_1",
          portraitTimelineUnitIds: ["unit_2"],
          evidenceIds: ["evidence_2"],
          startMs: 11_000,
          endMs: 19_000,
          role: "payoff",
          title: "第二个关键操作",
          reason: "形成结果",
          riskFlags: [],
        },
      ],
      narration: [
        ...(base.outputs[0]!.narration ?? []),
        { candidateId: "candidate_2", text: "第二个关键操作补全了整个结果。" },
      ],
    }],
  };
}

beforeEach(() => __resetOutputPlanStoreForTests());

describe("output plan store", () => {
  test("creates a unified editable timeline from each campaign output", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    expect(plan).toMatchObject({ id: "campaign_1_output_1", campaignId: "campaign_1", revision: 1, schemaVersion: 1 });
    expect(plan?.timeline.clips[0]).toMatchObject({ id: "candidate_1", sourceAssetId: "asset_1", enabled: true });
    expect(plan?.timeline).toMatchObject({
      subtitles: [],
      narration: [{ startMs: 0, endMs: 10_000, text: "关键操作出现，局面从这里发生变化。", evidenceIds: ["evidence_1"], voiceover: { status: "queued" } }],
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

    const legacyStoragePath = videoOpsStorePath(join("media", "voiceovers", "legacy_output", "legacy_narration.mp3"));
    const migrated = migrateOutputPlan({
      id: "legacy_output", campaignId: "campaign_old", jobId: "job_old", targetPlatform: "douyin",
      timeline: {
        clips: [{ candidateId: "candidate_old", sourceAssetId: "asset_old", videoPortraitId: "portrait_old", portraitTimelineUnitIds: [], evidenceIds: [], startMs: 0, endMs: 5_000, role: "hook", title: "旧片段", reason: "旧数据", riskFlags: [] }],
        narration: [{
          id: "legacy_narration",
          startMs: 0,
          endMs: 5_000,
          text: "旧解说",
          evidenceIds: [],
          voiceover: {
            status: "ready",
            artifactId: "artifact_legacy",
            storagePath: legacyStoragePath,
          },
        }, {
          id: "legacy_pending",
          startMs: 0,
          endMs: 5_000,
          text: "旧排队解说",
          evidenceIds: [],
          voiceover: {
            status: "pending",
            artifactId: "artifact_stale",
            storagePath: legacyStoragePath,
          },
        }],
      },
    });
    expect(migrated).toMatchObject({
      schemaVersion: 1,
      revision: 1,
      timeline: {
        clips: [{ id: "candidate_old", enabled: true }],
        narration: [{
          id: "legacy_narration",
          voiceover: {
            status: "ready",
            artifactId: "artifact_legacy",
            storagePath: legacyStoragePath,
          },
        }, {
          id: "legacy_pending",
          voiceover: { status: "queued" },
        }],
      },
    });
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
    expect(updated.timeline.narration).toEqual([expect.objectContaining({ voiceover: { status: "queued" } })]);
    expect(() => updateOutputPlan(plan!.id, updated.revision, {
      timeline: { ...timeline, narration: [{ ...timeline.narration[0]!, evidenceIds: ["evidence_outside_plan"] }] },
    })).toThrow(/narration evidence/i);
  });

  test("preserves server-owned voiceovers unless the matching narration or voice settings change", () => {
    const [plan] = createOutputPlansForCampaign(campaignWithTwoNarrations());
    const [first, second] = plan!.timeline.narration;
    const voice = plan!.timeline.audio.voice!;

    updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [first, second].map((item, index) => ({
        narrationId: item!.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(item!, voice),
        voiceover: { status: "generating" as const, generationId: `generation_${index + 1}` },
      })),
    });
    const withVoiceovers = updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [first, second].map((item, index) => ({
        narrationId: item!.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(item!, voice),
        expectedGenerationId: `generation_${index + 1}`,
        voiceover: {
          status: "ready" as const,
          artifactId: `artifact_${index + 1}`,
          storagePath: videoOpsStorePath(join("media", "voiceovers", plan!.id, `${item!.id}.mp3`)),
        },
      })),
    })!;

    const contentEdited = updateOutputPlan(withVoiceovers.id, withVoiceovers.revision, {
      timeline: {
        ...withVoiceovers.timeline,
        narration: withVoiceovers.timeline.narration.map((item) => item.id === first!.id
          ? {
            ...item,
            text: `${item.text}补一句`,
            voiceover: { status: "ready", artifactId: "forged", storagePath: "voiceovers/forged.mp3" },
          }
          : {
            ...item,
            voiceover: { status: "ready", artifactId: "forged_2", storagePath: "voiceovers/forged-2.mp3" },
          }),
      },
    })!;

    expect(contentEdited.timeline.narration).toEqual([
      expect.objectContaining({ id: first!.id, voiceover: { status: "queued" } }),
      expect.objectContaining({
        id: second!.id,
        voiceover: {
          status: "ready",
          artifactId: "artifact_2",
          storagePath: videoOpsStorePath(join("media", "voiceovers", plan!.id, `${second!.id}.mp3`)),
        },
      }),
    ]);

    const cosmeticOnly = updateOutputPlan(contentEdited.id, contentEdited.revision, {
      timeline: {
        ...contentEdited.timeline,
        audio: {
          ...contentEdited.timeline.audio,
          originalVolume: 0.25,
          bgm: {
            url: "bgm.mp3",
            volume: 0.3,
            startMs: 0,
            endMs: 4_000,
            fadeInMs: 200,
            fadeOutMs: 200,
          },
        },
        subtitleStyle: {
          preset: "emphasis",
          fontColor: "#000000",
          backgroundColor: "#FFFFFF",
          position: "top",
        },
      },
    })!;
    expect(cosmeticOnly.timeline.narration[1]?.voiceover).toEqual(contentEdited.timeline.narration[1]?.voiceover);

    const voiceChanged = updateOutputPlan(cosmeticOnly.id, cosmeticOnly.revision, {
      timeline: {
        ...cosmeticOnly.timeline,
        audio: {
          ...cosmeticOnly.timeline.audio,
          voice: { language: "en-US", voice: "sage", speed: 1.1 },
        },
      },
    })!;
    expect(voiceChanged.timeline.narration.map((item) => item.voiceover)).toEqual([
      { status: "queued" },
      { status: "queued" },
    ]);
  });

  test("updates voiceovers atomically without changing revision and rejects stale or invalid server writes", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const narration = plan!.timeline.narration[0]!;
    const fingerprint = createNarrationVoiceoverFingerprint(narration, plan!.timeline.audio.voice!);

    const generating = updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        voiceover: { status: "generating", generationId: "generation_1" },
      }],
    })!;
    expect(generating.revision).toBe(plan!.revision);
    expect(generating.timeline.narration[0]?.voiceover).toEqual({ status: "generating", generationId: "generation_1" });

    expect(() => updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: generating.revision,
      updates: [{
        narrationId: "narration_missing",
        expectedFingerprint: fingerprint,
        expectedGenerationId: "generation_1",
        voiceover: {
          status: "ready",
          artifactId: "artifact_missing",
          storagePath: videoOpsStorePath(join("media", "voiceovers", plan!.id, "missing.mp3")),
        },
      }],
    })).toThrow(/narration id/i);

    expect(() => updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: generating.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        expectedGenerationId: "generation_1",
        voiceover: { status: "ready", artifactId: "artifact_bad", storagePath: "/etc/passwd" },
      }],
    })).toThrow(/storagePath/i);

    const edited = updateOutputPlan(generating.id, generating.revision, {
      timeline: {
        ...generating.timeline,
        narration: [{ ...generating.timeline.narration[0]!, text: "新的解说文本" }],
      },
    })!;

    expect(() => updateOutputPlanVoiceovers(edited.id, {
      expectedRevision: edited.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        expectedGenerationId: "generation_1",
        voiceover: {
          status: "ready",
          artifactId: "artifact_stale",
          storagePath: videoOpsStorePath(join("media", "voiceovers", plan!.id, "stale.mp3")),
        },
      }],
    })).toThrow(/fingerprint/i);
  });

  test("rejects an older generation attempt for unchanged narration content", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const narration = plan!.timeline.narration[0]!;
    const expectedFingerprint = createNarrationVoiceoverFingerprint(narration, plan!.timeline.audio.voice);

    updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint,
        voiceover: { status: "generating", generationId: "generation_old" },
      }],
    });
    updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint,
        voiceover: { status: "generating", generationId: "generation_new" },
      }],
    });

    expect(() => updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint,
        expectedGenerationId: "generation_old",
        voiceover: {
          status: "ready",
          artifactId: "artifact_old",
          storagePath: videoOpsStorePath(join("media", "voiceovers", plan!.id, "old.mp3")),
        },
      }],
    })).toThrow(/generation conflict/i);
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
