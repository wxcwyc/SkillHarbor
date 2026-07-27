import { describe, expect, test, vi, beforeEach } from "vitest";

import {
  __resetOutputPlanStoreForTests,
  createOutputPlansForCampaign,
  getOutputPlan,
  updateOutputPlan,
  updateOutputPlanVoiceovers,
} from "../../src/video/output-plan/store";
import { videoOpsStorePath } from "../../src/video/persistence";
import { createNarrationVoiceoverFingerprint } from "../../src/video/voiceover/service";
import {
  __resetVoiceoverGenerationForTests,
  queueOutputPlanVoiceovers,
} from "../../src/video/voiceover/generation";
import type { CampaignPlan } from "../../src/video/campaign/types";

function campaign(): CampaignPlan {
  return {
    id: "campaign_voiceover_generation",
    jobId: "job_voiceover_generation",
    version: 1,
    status: "ready",
    videoPortraitId: "portrait_voiceover_generation",
    videoPortraitVersion: 1,
    creativeBriefId: "brief_voiceover_generation",
    creativeBriefVersion: 1,
    candidateIds: ["candidate_voiceover_generation"],
    generation: { mode: "deterministic" },
    degradedReasons: [],
    outputs: [{
      id: "output_voiceover_generation",
      angle: "操作视角",
      hypothesis: "更利于理解",
      targetPlatform: "douyin",
      durationTargetMs: 10_000,
      timeline: [{
        candidateId: "candidate_voiceover_generation",
        sourceAssetId: "asset_voiceover_generation",
        videoPortraitId: "portrait_voiceover_generation",
        portraitTimelineUnitIds: ["unit_voiceover_generation"],
        evidenceIds: ["evidence_voiceover_generation"],
        startMs: 1_000,
        endMs: 11_000,
        role: "hook",
        title: "关键操作",
        reason: "冲突强",
        riskFlags: [],
      }],
      narration: [{
        candidateId: "candidate_voiceover_generation",
        text: "关键操作出现，局面从这里发生变化。",
      }],
      hook: "先看结果",
      storyline: ["hook"],
      caption: "关键操作",
      cta: "关注复盘",
      riskNotes: [],
      diversityNotes: [],
    }],
    createdAt: "2026-07-16T00:00:00.000Z",
    updatedAt: "2026-07-16T00:00:00.000Z",
  };
}

beforeEach(() => {
  __resetOutputPlanStoreForTests();
  __resetVoiceoverGenerationForTests();
});

describe("voiceover generation", () => {
  test("transitions queued narration to generating and then ready with a plan-owned mp3 path", async () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const narration = plan.timeline.narration[0]!;
    const scheduled: Array<() => Promise<void> | void> = [];
    const expectedPath = videoOpsStorePath(`media/voiceovers/${plan.id}/${narration.id}.mp3`);
    const synthesize = vi.fn().mockResolvedValue({
      storagePath: expectedPath,
      mimeType: "audio/mpeg" as const,
      sizeBytes: 456,
      durationMs: 9_500,
    });

    const queued = queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: plan.revision },
      { schedule: (task) => scheduled.push(task), adapter: { id: "test-tts", synthesize } },
    );

    expect(queued.queuedNarrationIds).toEqual([narration.id]);
    expect(scheduled).toHaveLength(1);

    await scheduled[0]!();

    const stored = getOutputPlan(plan.id)!;
    expect(stored.timeline.narration[0]?.voiceover).toMatchObject({
      status: "ready",
      artifactId: expect.any(String),
      storagePath: expectedPath,
    });
    expect(synthesize).toHaveBeenCalledWith(expect.objectContaining({
      outputPlanId: plan.id,
      narrationId: narration.id,
      outputPath: expectedPath,
    }));
  });

  test("marks narration degraded without a configured adapter and only retries explicit ready narration ids", async () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const narration = plan.timeline.narration[0]!;
    const scheduled: Array<() => Promise<void> | void> = [];

    queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: plan.revision },
      { schedule: (task) => scheduled.push(task) },
    );
    await scheduled[0]!();

    const degraded = getOutputPlan(plan.id)!;
    const fingerprint = createNarrationVoiceoverFingerprint(degraded.timeline.narration[0]!, degraded.timeline.audio.voice);
    const generationId = "generation_ready";
    const generating = updateOutputPlanVoiceovers(degraded.id, {
      expectedRevision: degraded.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        voiceover: { status: "generating", generationId },
      }],
    })!;
    const readyPath = videoOpsStorePath(`media/voiceovers/${plan.id}/${narration.id}.mp3`);
    updateOutputPlanVoiceovers(generating.id, {
      expectedRevision: generating.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: fingerprint,
        expectedGenerationId: generationId,
        voiceover: { status: "ready", artifactId: "artifact_ready", storagePath: readyPath },
      }],
    })!;

    const defaultQueued = queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: getOutputPlan(plan.id)!.revision },
      { schedule: (task) => scheduled.push(task) },
    );
    const explicitQueued = queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: getOutputPlan(plan.id)!.revision, narrationIds: [narration.id] },
      { schedule: (task) => scheduled.push(task) },
    );

    expect(getOutputPlan(plan.id)!.timeline.narration[0]?.voiceover).toEqual({ status: "ready", artifactId: "artifact_ready", storagePath: readyPath });
    expect(defaultQueued.queuedNarrationIds).toEqual([]);
    expect(explicitQueued.queuedNarrationIds).toEqual([narration.id]);
  });

  test("does not let a stale generation token overwrite newer narration content", async () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const narration = plan.timeline.narration[0]!;
    let resolveSynthesis: ((value: { storagePath: string; mimeType: "audio/mpeg"; sizeBytes: number; durationMs: number }) => void) | undefined;
    const synthesize = vi.fn().mockImplementation(() => new Promise((resolve) => {
      resolveSynthesis = resolve;
    }));
    const scheduled: Array<() => Promise<void> | void> = [];
    const expectedPath = videoOpsStorePath(`media/voiceovers/${plan.id}/${narration.id}.mp3`);

    queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: plan.revision },
      { schedule: (task) => scheduled.push(task), adapter: { id: "test-tts", synthesize } },
    );

    const running = Promise.resolve(scheduled[0]!());
    await Promise.resolve();

    const generating = getOutputPlan(plan.id)!;
    expect(generating.timeline.narration[0]?.voiceover).toMatchObject({
      status: "generating",
      generationId: expect.any(String),
    });

    updateOutputPlan(generating.id, generating.revision, {
      timeline: {
        ...generating.timeline,
        narration: [{ ...generating.timeline.narration[0]!, text: "新的解说文本" }],
      },
    })!;

    resolveSynthesis!({
      storagePath: expectedPath,
      mimeType: "audio/mpeg",
      sizeBytes: 128,
      durationMs: 9_500,
    });
    await running;

    const stored = getOutputPlan(plan.id)!;
    expect(stored.timeline.narration[0]?.text).toBe("新的解说文本");
    expect(stored.timeline.narration[0]?.voiceover).toEqual({ status: "queued" });
  });

  test("does not schedule the same fingerprint twice while a task is already pending", () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const scheduled: Array<() => Promise<void> | void> = [];

    const first = queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: plan.revision },
      { schedule: (task) => scheduled.push(task) },
    );
    const second = queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: plan.revision },
      { schedule: (task) => scheduled.push(task) },
    );

    expect(first.queuedNarrationIds).toHaveLength(1);
    expect(second.queuedNarrationIds).toEqual([]);
    expect(scheduled).toHaveLength(1);
  });

  test("marks the owned generation failed when the adapter throws", async () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const scheduled: Array<() => Promise<void> | void> = [];

    queueOutputPlanVoiceovers(
      { outputPlanId: plan.id, expectedRevision: plan.revision },
      {
        schedule: (task) => scheduled.push(task),
        adapter: {
          id: "failing-tts",
          synthesize: vi.fn().mockRejectedValue(new Error("provider_timeout")),
        },
      },
    );

    await scheduled[0]!();

    expect(getOutputPlan(plan.id)!.timeline.narration[0]?.voiceover).toEqual({
      status: "failed",
      reason: "provider_timeout",
    });
  });

  test("rejects unsafe narration ids before creating a voiceover path", () => {
    const plan = createOutputPlansForCampaign(campaign())[0]!;
    const unsafe = updateOutputPlan(plan.id, plan.revision, {
      timeline: {
        ...plan.timeline,
        narration: [{
          ...plan.timeline.narration[0]!,
          id: "../../outside",
        }],
      },
    })!;

    expect(() => queueOutputPlanVoiceovers({
      outputPlanId: unsafe.id,
      expectedRevision: unsafe.revision,
    }, {
      schedule: vi.fn(),
      adapter: { id: "test-tts", synthesize: vi.fn() },
    })).toThrow("Voiceover identity is invalid");
  });
});
