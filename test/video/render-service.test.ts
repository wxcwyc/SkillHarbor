import { beforeEach, describe, expect, test, vi } from "vitest";

import { createOutputPlansForCampaign, __resetOutputPlanStoreForTests } from "../../src/video/output-plan/store";
import { __clearRenderStoreMemoryForTests, __resetRenderStoreForTests, createRenderJob, getRenderArtifact, getRenderJob } from "../../src/video/render/store";
import { cancelRenderJob, requestOutputPlanRender, retryRenderJob } from "../../src/video/render/service";
import type { CampaignPlan } from "../../src/video/campaign/types";

function arrangeOutputPlan() {
  const campaign = {
    id: "campaign_render", jobId: "job_render", version: 1, status: "ready", videoPortraitId: "portrait_render", videoPortraitVersion: 1,
    creativeBriefId: "brief_render", creativeBriefVersion: 1, candidateIds: ["candidate_render"], generation: { mode: "deterministic" }, degradedReasons: [],
    outputs: [{ id: "output_render", angle: "操作", hypothesis: "提高完成率", targetPlatform: "douyin", durationTargetMs: 5_000,
      timeline: [{ candidateId: "candidate_render", sourceAssetId: "asset_render", videoPortraitId: "portrait_render", portraitTimelineUnitIds: ["unit_render"], evidenceIds: ["evidence_render"], startMs: 1_000, endMs: 6_000, role: "hook", title: "关键操作", reason: "证据充分", riskFlags: [] }],
      hook: "先看结果", storyline: ["hook"], caption: "文案", cta: "关注", riskNotes: [], diversityNotes: [] }],
    createdAt: "2026-07-16T00:00:00.000Z", updatedAt: "2026-07-16T00:00:00.000Z",
  } as CampaignPlan;
  return createOutputPlansForCampaign(campaign)[0]!;
}

beforeEach(() => {
  __resetOutputPlanStoreForTests();
  __resetRenderStoreForTests();
});

describe("render service", () => {
  test("renders the exact output plan revision and persists a downloadable artifact", async () => {
    const plan = arrangeOutputPlan();
    let scheduled: (() => Promise<void>) | undefined;
    const executeRender = vi.fn().mockResolvedValue({ outputPath: "/data/renders/render_1/output.mp4" });
    const result = requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: 1, aspectRatio: "9:16", subtitleMode: "burn_in" }, {
      schedule: (task) => { scheduled = task; },
      resolveSourcePath: () => "/data/input.mp4",
      executeRender,
      inspectArtifact: async () => ({ sizeBytes: 1234, durationMs: 5_000, width: 1080, height: 1920 }),
    });

    expect(result.job).toMatchObject({ status: "queued", outputPlanId: plan.id, outputPlanRevision: 1 });
    await scheduled?.();

    const completed = getRenderJob(result.job.id)!;
    expect(completed).toMatchObject({ status: "completed", stage: "completed", progress: 1 });
    expect(executeRender).toHaveBeenCalledWith(expect.objectContaining({ outputPlan: expect.objectContaining({ id: plan.id, revision: 1 }), aspectRatio: "9:16" }));
    const artifact = getRenderArtifact(completed.artifactId!)!;
    expect(artifact).toMatchObject({ renderId: completed.id, sizeBytes: 1234, width: 1080, height: 1920, outputPlanRevision: 1 });
  });

  test("is idempotent for the same plan revision and records execution failures", async () => {
    const plan = arrangeOutputPlan();
    const tasks: Array<() => Promise<void>> = [];
    const deps = {
      schedule: (task: () => Promise<void>) => { tasks.push(task); },
      resolveSourcePath: () => "/data/input.mp4",
      executeRender: vi.fn().mockRejectedValue(new Error("ffmpeg failed")),
      inspectArtifact: vi.fn(),
    };
    const first = requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: 1, aspectRatio: "16:9", subtitleMode: "sidecar" }, deps);
    const duplicate = requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: 1, aspectRatio: "16:9", subtitleMode: "sidecar" }, deps);
    expect(duplicate.job.id).toBe(first.job.id);
    expect(tasks).toHaveLength(1);

    await tasks[0]!();
    expect(getRenderJob(first.job.id)).toMatchObject({ status: "failed", stage: "ffmpeg", error: "ffmpeg failed", retryable: true });
  });

  test("rejects stale page revisions before queueing", () => {
    const plan = arrangeOutputPlan();
    expect(() => requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: 0, aspectRatio: "16:9", subtitleMode: "sidecar" })).toThrow(/revision conflict/i);
  });

  test("recovers interrupted jobs and supports explicit retry and cancellation", async () => {
    const plan = arrangeOutputPlan();
    const interrupted = createRenderJob({ outputPlanId: plan.id, outputPlanRevision: 1, jobId: plan.jobId, fingerprint: "interrupted", aspectRatio: "16:9", subtitleMode: "sidecar", status: "running", stage: "ffmpeg", progress: 0.4, retryable: false });
    __clearRenderStoreMemoryForTests();
    expect(getRenderJob(interrupted.id)).toMatchObject({ status: "failed", stage: "failed", retryable: true, error: "process_interrupted" });

    const tasks: Array<() => Promise<void>> = [];
    const retried = retryRenderJob(interrupted.id, { schedule: (task) => tasks.push(task), resolveSourcePath: () => "/data/input.mp4", executeRender: vi.fn(), inspectArtifact: vi.fn() });
    expect(retried).toMatchObject({ status: "queued", retryOf: interrupted.id });
    if (!retried) throw new Error("Expected retry job");
    expect(tasks).toHaveLength(1);
    expect(cancelRenderJob(retried.id)).toMatchObject({ status: "cancelled", stage: "cancelled" });
    await tasks[0]!();
    expect(getRenderJob(retried.id)?.status).toBe("cancelled");
  });
});
