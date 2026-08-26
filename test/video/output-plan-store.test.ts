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
      fullNarration: "关键操作出现，局面从这里发生变化。第二个关键操作补全了整个结果。",
    }],
  };
}

function bilingualCampaign(): CampaignPlan {
  const value = campaign();
  Object.assign(value.outputs[0]!, {
    voice: { language: "zh-CN", voice: "coral", speed: 1.08 },
    narrationVariants: {
      "zh-CN": {
        language: "zh-CN",
        narration: [{ candidateId: "candidate_1", text: "中文完整解说。" }],
        fullNarration: "中文完整解说。",
        narrationGeneration: {
          status: "succeeded",
          mode: "llm",
          promptVersion: "narration-v5",
          attemptCount: 1,
          validationErrors: [],
        },
        voice: { language: "zh-CN", voice: "coral", speed: 1.08 },
      },
      "en-US": {
        language: "en-US",
        narration: [{ candidateId: "candidate_1", text: "A complete English narration." }],
        fullNarration: "A complete English narration.",
        narrationGeneration: {
          status: "succeeded",
          mode: "llm",
          promptVersion: "narration-v5",
          attemptCount: 1,
          validationErrors: [],
        },
        voice: { language: "en-US", voice: "marin", speed: 1.04 },
      },
    },
  });
  return value;
}

beforeEach(() => __resetOutputPlanStoreForTests());

describe("output plan store", () => {
  test("creates a unified editable timeline from each campaign output", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    expect(plan).toMatchObject({ id: "campaign_1_output_1", campaignId: "campaign_1", revision: 1, schemaVersion: 1 });
    expect(plan?.timeline.clips[0]).toMatchObject({ id: "candidate_1", sourceAssetId: "asset_1", enabled: true });
    expect(plan?.timeline).toMatchObject({
      subtitles: [{ startMs: 0, endMs: 10_000, text: "关键操作出现，局面从这里发生变化。" }],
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
        fontSize: 46,
        effect: "outline",
        marginV: 72,
      },
    });
    expect(plan?.delivery).toMatchObject({ title: "关键操作", aspectRatio: "9:16", subtitleMode: "burn_in" });
    expect(getOutputPlan(plan!.id)?.timeline.clips[0]?.evidenceIds).toEqual(["evidence_1"]);
  });

  test("creates one continuous voiceover track and clip-aligned subtitle cues", () => {
    const [plan] = createOutputPlansForCampaign(campaignWithTwoNarrations());

    expect(plan?.timeline.narration).toEqual([expect.objectContaining({
      id: "narration_full_campaign_1_output_1",
      startMs: 0,
      endMs: 18_000,
      text: "关键操作出现，局面从这里发生变化。第二个关键操作补全了整个结果。",
      evidenceIds: ["evidence_1", "evidence_2"],
      voiceover: { status: "queued" },
    })]);
    expect(plan?.timeline.subtitles).toEqual([
      expect.objectContaining({ clipId: "candidate_1", startMs: 0, endMs: 10_000 }),
      expect.objectContaining({ clipId: "candidate_2", startMs: 10_000, endMs: 18_000 }),
    ]);
  });

  test("persists the campaign voiceover policy into the editable audio settings", () => {
    const value = campaign();
    Object.assign(value.outputs[0]!, {
      voiceoverMode: "commentary",
      voiceoverStrategy: {
        source: "system",
        version: "voiceover-policy-v1",
        contentType: "game",
        objective: "growth",
        reason: "游戏内容采用短评式配音",
      },
      originalVolume: 0.85,
      voiceoverVolume: 0.9,
      voice: { language: "zh-CN", voice: "coral", speed: 1.05 },
    });

    const [plan] = createOutputPlansForCampaign(value);

    expect(plan?.timeline.audio).toMatchObject({
      voiceoverMode: "commentary",
      originalVolume: 0.85,
      voiceoverVolume: 0.9,
      voice: { language: "zh-CN", voice: "coral", speed: 1.05 },
      voiceoverStrategy: {
        source: "system",
        version: "voiceover-policy-v1",
        contentType: "game",
        objective: "growth",
      },
    });
    expect(plan?.timeline.narration[0]).toMatchObject({ startMs: 0, endMs: 6_500 });
  });

  test("persists both narration languages and projects the primary language onto the timeline", () => {
    const [plan] = createOutputPlansForCampaign(bilingualCampaign());

    expect(plan?.activeLanguage).toBe("zh-CN");
    expect(Object.keys(plan?.narrationVariants ?? {})).toEqual(["zh-CN", "en-US"]);
    expect(plan?.timeline.narration[0]).toMatchObject({
      id: "narration_full_campaign_1_output_1_zh_CN",
      text: "中文完整解说。",
    });
    expect(plan?.narrationVariants?.["en-US"]?.narration[0]).toMatchObject({
      id: "narration_full_campaign_1_output_1_en_US",
      text: "A complete English narration.",
      voiceover: { status: "queued" },
    });
  });

  test("switches to an existing narration language without regenerating or losing language edits", () => {
    const [created] = createOutputPlansForCampaign(bilingualCampaign());
    const english = updateOutputPlan(created!.id, created!.revision, { activeLanguage: "en-US" });

    expect(english?.activeLanguage).toBe("en-US");
    expect(english?.timeline.audio.voice?.language).toBe("en-US");
    expect(english?.timeline.narration[0]?.text).toBe("A complete English narration.");

    const editedEnglishTimeline = structuredClone(english!.timeline);
    editedEnglishTimeline.narration[0]!.text = "Edited English narration.";
    const editedEnglish = updateOutputPlan(english!.id, english!.revision, { timeline: editedEnglishTimeline });
    const chinese = updateOutputPlan(editedEnglish!.id, editedEnglish!.revision, { activeLanguage: "zh-CN" });
    const englishAgain = updateOutputPlan(chinese!.id, chinese!.revision, { activeLanguage: "en-US" });

    expect(chinese?.timeline.narration[0]?.text).toBe("中文完整解说。");
    expect(englishAgain?.timeline.narration[0]?.text).toBe("Edited English narration.");
  });

  test("retimes the inactive language against the shared edited clip timeline", () => {
    const [created] = createOutputPlansForCampaign(bilingualCampaign());
    const shortenedTimeline = structuredClone(created!.timeline);
    shortenedTimeline.clips[0]!.endMs = 7_000;
    shortenedTimeline.subtitles[0]!.endMs = 6_000;
    shortenedTimeline.narration[0]!.endMs = 6_000;
    const shortened = updateOutputPlan(created!.id, created!.revision, { timeline: shortenedTimeline });

    const english = updateOutputPlan(shortened!.id, shortened!.revision, { activeLanguage: "en-US" });

    expect(english?.timeline.subtitles[0]).toMatchObject({ startMs: 0, endMs: 6_000 });
    expect(english?.timeline.narration[0]).toMatchObject({ startMs: 0, endMs: 6_000 });
  });

  test("queues a language voiceover again when shared clip edits change its timing", () => {
    const [created] = createOutputPlansForCampaign(bilingualCampaign());
    const english = updateOutputPlan(created!.id, created!.revision, { activeLanguage: "en-US" })!;
    const narration = english.timeline.narration[0]!;
    const voice = english.timeline.audio.voice!;
    updateOutputPlanVoiceovers(english.id, {
      expectedRevision: english.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, voice),
        voiceover: { status: "generating", generationId: "generation_en" },
      }],
    });
    const readyEnglish = updateOutputPlanVoiceovers(english.id, {
      expectedRevision: english.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, voice),
        expectedGenerationId: "generation_en",
        voiceover: {
          status: "ready",
          artifactId: "artifact_en",
          storagePath: videoOpsStorePath(join("media", "voiceovers", english.id, `${narration.id}.mp3`)),
        },
      }],
    })!;
    const chinese = updateOutputPlan(readyEnglish.id, readyEnglish.revision, { activeLanguage: "zh-CN" })!;
    const shortenedTimeline = structuredClone(chinese.timeline);
    shortenedTimeline.clips[0]!.endMs = 7_000;
    const shortened = updateOutputPlan(chinese.id, chinese.revision, { timeline: shortenedTimeline })!;

    const englishAgain = updateOutputPlan(shortened.id, shortened.revision, { activeLanguage: "en-US" });

    expect(englishAgain?.timeline.narration[0]).toMatchObject({
      endMs: 6_000,
      voiceover: { status: "queued" },
    });
  });

  test("writes an asynchronous voiceover result back to its language after switching away", () => {
    const [created] = createOutputPlansForCampaign(bilingualCampaign());
    const english = updateOutputPlan(created!.id, created!.revision, { activeLanguage: "en-US" })!;
    const narration = english.timeline.narration[0]!;
    const fingerprint = createNarrationVoiceoverFingerprint(narration, english.timeline.audio.voice);
    const generating = updateOutputPlanVoiceovers(english.id, {
      expectedRevision: english.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        voiceover: { status: "generating", generationId: "generation_en_background" },
      }],
    })!;
    const chinese = updateOutputPlan(generating.id, generating.revision, { activeLanguage: "zh-CN" })!;

    const completed = updateOutputPlanVoiceovers(chinese.id, {
      expectedRevision: chinese.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        expectedGenerationId: "generation_en_background",
        voiceover: {
          status: "ready",
          artifactId: "artifact_en_background",
          storagePath: videoOpsStorePath(join("media", "voiceovers", chinese.id, `${narration.id}.mp3`)),
        },
      }],
    })!;

    expect(completed.activeLanguage).toBe("zh-CN");
    expect(completed.timeline.narration[0]?.text).toBe("中文完整解说。");
    expect(completed.narrationVariants["en-US"]?.narration[0]?.voiceover).toMatchObject({
      status: "ready",
      artifactId: "artifact_en_background",
    });
    expect(completed.narrationVariants["zh-CN"]?.narration[0]?.voiceover?.status).toBe("queued");
  });

  test("preserves clips and exposes narration failure without substituting clip titles", () => {
    const failed = campaign();
    failed.outputs[0] = {
      ...failed.outputs[0]!,
      narration: [],
      narrationGeneration: {
        status: "failed",
        mode: "llm",
        promptVersion: "narration-v3",
        attemptCount: 3,
        validationErrors: [{ code: "CTA_MISSING", message: "结尾缺少 CTA" }],
      },
    };

    const [plan] = createOutputPlansForCampaign(failed);

    expect(plan?.timeline.clips).toHaveLength(1);
    expect(plan?.timeline.narration).toEqual([]);
    expect(plan?.narrationGeneration).toMatchObject({
      status: "failed",
      mode: "llm",
      attemptCount: 3,
    });
  });

  test("uses revisions to reject stale writes and preserves provenance boundaries", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const updated = updateOutputPlan(plan!.id, 1, {
      narrationGeneration: {
        status: "failed",
        mode: "llm",
        promptVersion: "narration-v5",
        attemptCount: 3,
        validationErrors: [{ code: "CTA_MISSING", message: "结尾缺少 CTA" }],
      },
      timeline: {
        ...plan!.timeline,
        clips: [{ ...plan!.timeline.clips[0]!, startMs: 2_000, endMs: 10_000 }],
      },
    });
    expect(updated?.revision).toBe(2);
    expect(updated?.narrationGeneration).toMatchObject({
      status: "failed",
      promptVersion: "narration-v5",
      attemptCount: 3,
    });
    expect(() => updateOutputPlan(plan!.id, 1, { caption: "旧页面覆盖" })).toThrow(/revision conflict/i);
    expect(() => updateOutputPlan(plan!.id, 2, {
      timeline: { ...updated!.timeline, clips: [{ ...updated!.timeline.clips[0]!, sourceAssetId: "asset_outside_job" }] },
    })).toThrow(/source asset/i);
  });

  test("marks generated publication content stale when the final narration changes", () => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const packaged = updateOutputPlan(plan!.id, plan!.revision, {
      delivery: {
        ...plan!.delivery,
        generation: {
          status: "succeeded",
          promptVersion: "publication-v1",
          validationErrors: [],
        },
      },
    })!;
    const narration = packaged.timeline.narration.map((item) => ({
      ...item,
      text: `${item.text} 修改`,
    }));

    const updated = updateOutputPlan(packaged.id, packaged.revision, {
      timeline: { ...packaged.timeline, narration },
      delivery: packaged.delivery,
    });

    expect(updated?.delivery.generation?.status).toBe("stale");
  });

  test.each([
    ["target platform", { targetPlatform: "youtube" as const }],
    ["angle", { angle: "玩法价值视角" }],
    ["hypothesis", { hypothesis: "帮助目标用户理解核心玩法" }],
    ["caption", { caption: "新的方案摘要" }],
    ["risk notes", { riskNotes: ["不得声称视频出现战斗"] }],
  ])("marks generated publication content stale when %s changes", (_label, update) => {
    const [plan] = createOutputPlansForCampaign(campaign());
    const packaged = updateOutputPlan(plan!.id, plan!.revision, {
      delivery: {
        ...plan!.delivery,
        generation: {
          status: "succeeded",
          promptVersion: "publication-v1",
          validationErrors: [],
        },
      },
    })!;

    const updated = updateOutputPlan(packaged.id, packaged.revision, update);

    expect(updated?.delivery.generation?.status).toBe("stale");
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
        clips: [{ candidateId: "candidate_old", sourceAssetId: "asset_old", materializedSegmentId: "segment_old", videoPortraitId: "portrait_old", portraitTimelineUnitIds: [], evidenceIds: [], startMs: 0, endMs: 5_000, role: "hook", title: "旧片段", reason: "旧数据", riskFlags: [] }],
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
        clips: [{ id: "candidate_old", materializedSegmentId: "segment_old", enabled: true }],
        subtitleStyle: {
          fontSize: 46,
          effect: "outline",
          marginV: 72,
        },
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
        audio: {
          voiceoverMode: "replacement",
          voiceoverStrategy: { source: "system", version: "voiceover-policy-legacy" },
        },
      },
    });

    const withoutNarration = migrateOutputPlan({
      id: "legacy_original",
      campaignId: "campaign_old",
      jobId: "job_old",
      targetPlatform: "youtube",
      timeline: { clips: [] },
    });
    expect(withoutNarration.timeline.audio).toMatchObject({
      voiceoverMode: "original",
      originalVolume: 1,
      voiceoverVolume: 0,
    });
  });

  test.each(["queued", "generating"] as const)(
    "returns persisted %s voiceover work to the recoverable queue after restart",
    (status) => {
      const migrated = migrateOutputPlan({
        id: `recovered_${status}`,
        campaignId: "campaign_recovered",
        jobId: "job_recovered",
        targetPlatform: "douyin",
        sourceAssetIds: ["asset_recovered"],
        timeline: {
          clips: [{
            id: "candidate_recovered",
            candidateId: "candidate_recovered",
            sourceAssetId: "asset_recovered",
            videoPortraitId: "portrait_recovered",
            portraitTimelineUnitIds: ["unit_recovered"],
            evidenceIds: ["evidence_recovered"],
            startMs: 0,
            endMs: 5_000,
            role: "hook",
            title: "恢复测试",
            reason: "恢复测试",
            riskFlags: [],
            enabled: true,
          }],
          narration: [{
            id: "narration_recovered",
            startMs: 0,
            endMs: 5_000,
            text: "这是一段恢复测试解说",
            evidenceIds: ["evidence_recovered"],
            voiceover: status === "generating"
              ? { status, generationId: "generation_interrupted" }
              : { status },
          }],
        },
      });

      expect(migrated.timeline.narration[0]?.voiceover).toEqual({ status: "queued" });
    },
  );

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
    const narration = plan!.timeline.narration[0]!;
    const voice = plan!.timeline.audio.voice!;

    updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, voice),
        voiceover: { status: "generating", generationId: "generation_1" },
      }],
    });
    const withVoiceovers = updateOutputPlanVoiceovers(plan!.id, {
      expectedRevision: plan!.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, voice),
        expectedGenerationId: "generation_1",
        voiceover: {
          status: "ready",
          artifactId: "artifact_1",
          storagePath: videoOpsStorePath(join("media", "voiceovers", plan!.id, `${narration.id}.mp3`)),
        },
      }],
    })!;

    const cosmeticOnly = updateOutputPlan(withVoiceovers.id, withVoiceovers.revision, {
      timeline: {
        ...withVoiceovers.timeline,
        audio: { ...withVoiceovers.timeline.audio, originalVolume: 0.25 },
      },
    })!;
    expect(cosmeticOnly.timeline.narration[0]?.voiceover).toEqual(withVoiceovers.timeline.narration[0]?.voiceover);

    const contentEdited = updateOutputPlan(cosmeticOnly.id, cosmeticOnly.revision, {
      timeline: {
        ...cosmeticOnly.timeline,
        narration: cosmeticOnly.timeline.narration.map((item) => ({
          ...item,
          text: `${item.text}补一句`,
          voiceover: { status: "ready", artifactId: "forged", storagePath: "voiceovers/forged.mp3" },
        })),
      },
    })!;
    expect(contentEdited.timeline.narration[0]?.voiceover).toEqual({ status: "queued" });

    const voiceChanged = updateOutputPlan(contentEdited.id, contentEdited.revision, {
      timeline: {
        ...contentEdited.timeline,
        audio: {
          ...contentEdited.timeline.audio,
          voice: { language: "zh-CN", voice: "sage", speed: 1.1 },
        },
      },
    })!;
    expect(voiceChanged.timeline.narration.map((item) => item.voiceover)).toEqual([{ status: "queued" }]);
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
