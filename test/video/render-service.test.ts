import { beforeEach, describe, expect, test, vi } from "vitest";

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { createOutputPlansForCampaign, __resetOutputPlanStoreForTests, updateOutputPlan, updateOutputPlanVoiceovers } from "../../src/video/output-plan/store";
import { __clearRenderStoreMemoryForTests, __resetRenderStoreForTests, createRenderArtifact, createRenderJob, getRenderArtifact, getRenderJob, updateRenderJob } from "../../src/video/render/store";
import { cancelRenderJob, RENDER_PIPELINE_VERSION, requestOutputPlanRender, retryRenderJob } from "../../src/video/render/service";
import { createNarrationVoiceoverFingerprint } from "../../src/video/voiceover/service";
import { videoOpsStorePath } from "../../src/video/persistence";
import type { CampaignPlan } from "../../src/video/campaign/types";

function arrangeOutputPlan() {
  const campaign = {
    id: "campaign_render", jobId: "job_render", version: 1, status: "ready", videoPortraitId: "portrait_render", videoPortraitVersion: 1,
    creativeBriefId: "brief_render", creativeBriefVersion: 1, candidateIds: ["candidate_render"], generation: { mode: "deterministic" }, degradedReasons: [],
    outputs: [{ id: "output_render", angle: "操作", hypothesis: "提高完成率", targetPlatform: "douyin", durationTargetMs: 5_000,
      timeline: [{ candidateId: "candidate_render", sourceAssetId: "asset_render", videoPortraitId: "portrait_render", portraitTimelineUnitIds: ["unit_render"], evidenceIds: ["evidence_render"], startMs: 1_000, endMs: 6_000, role: "hook", title: "关键操作", reason: "证据充分", riskFlags: [] }],
      narration: [{ candidateId: "candidate_render", text: "关键操作改变局面。" }],
      fullNarration: "关键操作改变局面。",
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
  test("renders original-audio mode without invoking or mixing AI voiceover", async () => {
    const plan = arrangeOutputPlan();
    const original = updateOutputPlan(plan.id, plan.revision, {
      timeline: {
        ...plan.timeline,
        audio: { ...plan.timeline.audio, voiceoverMode: "original", originalVolume: 1, voiceoverVolume: 0 },
      },
    })!;
    const tasks: Array<() => Promise<void>> = [];
    const synthesize = vi.fn();
    const executeRender = vi.fn().mockResolvedValue({ outputPath: "/data/original.mp4" });

    const result = requestOutputPlanRender(
      { outputPlanId: original.id, expectedRevision: original.revision, aspectRatio: "16:9", subtitleMode: "burn_in" },
      {
        schedule: (task) => tasks.push(task),
        resolveSourcePath: () => "/data/input.mp4",
        voiceoverAdapter: { id: "test-tts", synthesize },
        executeRender,
        inspectArtifact: async () => ({ sizeBytes: 1234, durationMs: 5_000, width: 1920, height: 1080 }),
      },
    );
    await tasks[0]!();

    expect(synthesize).not.toHaveBeenCalled();
    expect(executeRender).toHaveBeenCalledWith(expect.objectContaining({
      outputPlan: expect.objectContaining({
        timeline: expect.objectContaining({ narration: [], subtitles: [] }),
      }),
    }));
    expect(getRenderJob(result.job.id)).toMatchObject({ status: "completed" });
  });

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
    expect(executeRender).toHaveBeenCalledWith(expect.objectContaining({
      outputPlan: expect.objectContaining({ id: plan.id, revision: 1 }),
      aspectRatio: "9:16",
      clipMediaInputByClipId: {
        candidate_render: {
          clipId: "candidate_render",
          storagePath: "/data/input.mp4",
          sourceOriginMs: 0,
          inputStartMs: 1_000,
          inputEndMs: 6_000,
        },
      },
    }));
    const artifact = getRenderArtifact(completed.artifactId!)!;
    expect(artifact).toMatchObject({ renderId: completed.id, sizeBytes: 1234, width: 1080, height: 1920, outputPlanRevision: 1 });
  });

  test("mixes injected voiceover and exports a delivery manifest", async () => {
    const plan = arrangeOutputPlan();
    const withNarration = updateOutputPlan(plan.id, plan.revision, {
      timeline: {
        ...plan.timeline,
        narration: [{ id: "narration_1", startMs: 0, endMs: 5_000, text: "关键操作改变局面", evidenceIds: ["evidence_render"], voiceover: { status: "queued" } }],
      },
      delivery: {
        ...plan.delivery,
        title: "关键操作复盘",
        description: "从证据片段复盘关键操作",
        tags: ["游戏", "复盘"],
        publicationChecklist: ["确认版权", "检查事实"],
      },
    })!;
    const tasks: Array<() => Promise<void>> = [];
    const executeRender = vi.fn().mockResolvedValue({ outputPath: "/data/output.mp4" });
    const result = requestOutputPlanRender({ outputPlanId: withNarration.id, expectedRevision: withNarration.revision, aspectRatio: "9:16", subtitleMode: "burn_in" }, {
      schedule: (task) => tasks.push(task),
      resolveSourcePath: () => "/data/input.mp4",
      voiceoverAdapter: { synthesize: vi.fn().mockResolvedValue({ storagePath: "/data/narration.mp3", mimeType: "audio/mpeg", sizeBytes: 128, durationMs: 4_000 }) },
      executeRender,
      inspectArtifact: async () => ({ sizeBytes: 1234, durationMs: 5_000, width: 1080, height: 1920 }),
    });

    await tasks[0]!();

    expect(executeRender).toHaveBeenCalledWith(expect.objectContaining({
      outputPlan: expect.objectContaining({ timeline: expect.objectContaining({ narration: [expect.objectContaining({ voiceover: expect.objectContaining({ status: "ready", storagePath: "/data/narration.mp3" }) })] }) }),
    }));
    const artifacts = getRenderJob(result.job.id)!.artifactIds!.map((id) => getRenderArtifact(id));
    expect(artifacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "voiceover", mimeType: "audio/mpeg" }),
      expect.objectContaining({ kind: "delivery", mimeType: "application/json" }),
    ]));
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

  test("fails in preparing when an online clip has no ready materialized segment", async () => {
    const plan = arrangeOutputPlan();
    const online = updateOutputPlan(plan.id, plan.revision, {
      timeline: {
        ...plan.timeline,
        clips: [{ ...plan.timeline.clips[0]!, materializedSegmentId: "segment-missing" }],
      },
    })!;
    const tasks: Array<() => Promise<void>> = [];
    const executeRender = vi.fn();
    const result = requestOutputPlanRender({
      outputPlanId: online.id,
      expectedRevision: online.revision,
      aspectRatio: "16:9",
      subtitleMode: "burn_in",
    }, {
      schedule: (task) => tasks.push(task),
      resolveAsset: () => ({ id: "asset_render", inputType: "url" }),
      resolveMaterializedSegment: async () => null,
      executeRender,
    });

    await tasks[0]!();

    expect(executeRender).not.toHaveBeenCalled();
    expect(getRenderJob(result.job.id)).toMatchObject({
      status: "failed",
      error: "segment_not_ready",
    });
  });

  test("fails in preparing when a ready segment file has disappeared", async () => {
    const plan = arrangeOutputPlan();
    const online = updateOutputPlan(plan.id, plan.revision, {
      timeline: {
        ...plan.timeline,
        clips: [{ ...plan.timeline.clips[0]!, materializedSegmentId: "segment-ready" }],
      },
    })!;
    const tasks: Array<() => Promise<void>> = [];
    const executeRender = vi.fn();
    const result = requestOutputPlanRender({
      outputPlanId: online.id,
      expectedRevision: online.revision,
      aspectRatio: "16:9",
      subtitleMode: "burn_in",
    }, {
      schedule: (task) => tasks.push(task),
      resolveAsset: () => ({ id: "asset_render", inputType: "url" }),
      resolveMaterializedSegment: async () => ({
        id: "segment-ready",
        sourceAssetId: "asset_render",
        sourceRevision: "revision-1",
        sourceStartMs: 1_000,
        sourceEndMs: 6_000,
        quality: "720p",
        normalizationProfile: "mp4-h264-aac-v1",
        resolverVersion: "youtube-yt-dlp-v1",
        fingerprint: "fingerprint",
        status: "ready",
        attempt: 1,
        storagePath: "/missing/segment.mp4",
        createdAt: "2026-08-25T00:00:00.000Z",
        updatedAt: "2026-08-25T00:00:00.000Z",
      }),
      mediaExists: () => false,
      executeRender,
    });

    await tasks[0]!();

    expect(executeRender).not.toHaveBeenCalled();
    expect(getRenderJob(result.job.id)).toMatchObject({
      status: "failed",
      error: "segment_not_ready",
    });
  });

  test("does not reuse a render queued by an older renderer version", () => {
    const plan = arrangeOutputPlan();
    const legacyFingerprint = [plan.id, plan.revision, "16:9", "burn_in", "unavailable"].join(":");
    const legacy = createRenderJob({
      outputPlanId: plan.id,
      outputPlanRevision: plan.revision,
      jobId: plan.jobId,
      fingerprint: legacyFingerprint,
      aspectRatio: "16:9",
      subtitleMode: "burn_in",
      status: "queued",
      stage: "queued",
      progress: 0,
      retryable: false,
    });

    const replacement = requestOutputPlanRender({
      outputPlanId: plan.id,
      expectedRevision: plan.revision,
      aspectRatio: "16:9",
      subtitleMode: "burn_in",
    }, { schedule: () => undefined });

    expect(replacement.reused).toBe(false);
    expect(replacement.job.id).not.toBe(legacy.id);
  });

  test("rejects stale page revisions before queueing", () => {
    const plan = arrangeOutputPlan();
    expect(() => requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: 0, aspectRatio: "16:9", subtitleMode: "sidecar" })).toThrow(/revision conflict/i);
  });

  test("does not reuse a degraded narration render after a TTS provider becomes available", () => {
    const plan = arrangeOutputPlan();
    const withNarration = updateOutputPlan(plan.id, plan.revision, { timeline: { ...plan.timeline, narration: [{ id: "narration_1", startMs: 0, endMs: 1_000, text: "关键操作", evidenceIds: ["evidence_render"], voiceover: { status: "queued" } }] } })!;
    const request = { outputPlanId: withNarration.id, expectedRevision: withNarration.revision, aspectRatio: "16:9" as const, subtitleMode: "burn_in" as const };
    const degraded = requestOutputPlanRender(request, { schedule: () => undefined });
    const configured = requestOutputPlanRender(request, { schedule: () => undefined, voiceoverAdapter: { id: "test-tts", synthesize: vi.fn() } });

    expect(configured.reused).toBe(false);
    expect(configured.job.id).not.toBe(degraded.job.id);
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

  test("reuses persisted ready voiceover without calling the TTS provider", async () => {
    const plan = arrangeOutputPlan();
    const narration = plan.timeline.narration[0]!;
    const storagePath = videoOpsStorePath(join("media", "voiceovers", plan.id, "voice-ready.mp3"));
    updateOutputPlanVoiceovers(plan.id, {
      expectedRevision: plan.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, plan.timeline.audio.voice),
        voiceover: { status: "generating", generationId: "generation_ready" },
      }],
    });
    const ready = updateOutputPlanVoiceovers(plan.id, {
      expectedRevision: plan.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, plan.timeline.audio.voice),
        expectedGenerationId: "generation_ready",
        voiceover: { status: "ready", artifactId: "voice_ready", storagePath },
      }],
    })!;
    const tasks: Array<() => Promise<void>> = [];
    const synthesize = vi.fn();
    const executeRender = vi.fn().mockResolvedValue({ outputPath: "/data/output.mp4" });

    const result = requestOutputPlanRender({
      outputPlanId: ready.id,
      expectedRevision: ready.revision,
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
    }, {
      schedule: (task) => tasks.push(task),
      resolveSourcePath: () => "/data/input.mp4",
      voiceoverAdapter: { id: "test-tts", synthesize },
      executeRender,
      inspectArtifact: async () => ({ sizeBytes: 1234, durationMs: 5_000, width: 1080, height: 1920 }),
    });

    await tasks[0]!();

    expect(synthesize).not.toHaveBeenCalled();
    expect(executeRender).toHaveBeenCalledWith(expect.objectContaining({
      outputPlan: expect.objectContaining({
        timeline: expect.objectContaining({
          narration: [expect.objectContaining({ voiceover: expect.objectContaining({ status: "ready", storagePath }) })],
        }),
      }),
    }));
    expect(getRenderJob(result.job.id)).toMatchObject({ status: "completed", voiceoverStatus: "ready" });
  });

  test("does not reuse a render after persisted voiceover becomes ready without a revision change", () => {
    const plan = arrangeOutputPlan();
    const request = { outputPlanId: plan.id, expectedRevision: plan.revision, aspectRatio: "16:9" as const, subtitleMode: "burn_in" as const };
    const first = requestOutputPlanRender(request, { schedule: () => undefined });
    const narration = plan.timeline.narration[0]!;
    updateOutputPlanVoiceovers(plan.id, {
      expectedRevision: plan.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, plan.timeline.audio.voice),
        voiceover: { status: "generating", generationId: "generation_ready" },
      }],
    });
    updateOutputPlanVoiceovers(plan.id, {
      expectedRevision: plan.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: createNarrationVoiceoverFingerprint(narration, plan.timeline.audio.voice),
        expectedGenerationId: "generation_ready",
        voiceover: {
          status: "ready",
          artifactId: "voice_ready",
          storagePath: videoOpsStorePath(join("media", "voiceovers", plan.id, "voice-ready.mp3")),
        },
      }],
    });

    const second = requestOutputPlanRender(request, { schedule: () => undefined });

    expect(second.reused).toBe(false);
    expect(second.job.id).not.toBe(first.job.id);
  });

  test("rejects unsafe remote BGM sources before invoking ffmpeg", async () => {
    const plan = arrangeOutputPlan();
    const updated = updateOutputPlan(plan.id, plan.revision, {
      timeline: { ...plan.timeline, audio: { ...plan.timeline.audio, bgm: { url: "http://169.254.169.254/latest/meta-data", volume: 0.2, startMs: 0, endMs: 5_000, fadeInMs: 0, fadeOutMs: 0 } } },
    })!;
    const tasks: Array<() => Promise<void>> = [];
    const executeRender = vi.fn();
    const result = requestOutputPlanRender({ outputPlanId: updated.id, expectedRevision: updated.revision, aspectRatio: "16:9", subtitleMode: "burn_in" }, {
      schedule: (task) => tasks.push(task), resolveSourcePath: () => "/data/input.mp4", executeRender,
    });

    await tasks[0]!();

    expect(executeRender).not.toHaveBeenCalled();
    expect(getRenderJob(result.job.id)).toMatchObject({ status: "failed", retryable: true });
    expect(getRenderJob(result.job.id)?.error).toMatch(/unsafe BGM source/i);
  });

  test("aborts an active ffmpeg execution when cancelled", async () => {
    const plan = arrangeOutputPlan();
    const tasks: Array<() => Promise<void>> = [];
    let abortObserved = false;
    const executeRender = vi.fn(async (input: { signal: AbortSignal }) => new Promise<{ outputPath: string }>((_resolve, reject) => {
      input.signal.addEventListener("abort", () => {
        abortObserved = true;
        reject(new DOMException("Render cancelled", "AbortError"));
      }, { once: true });
    }));
    const result = requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: plan.revision, aspectRatio: "16:9", subtitleMode: "burn_in" }, {
      schedule: (task) => tasks.push(task), resolveSourcePath: () => "/data/input.mp4", executeRender,
    });

    const running = tasks[0]!();
    await vi.waitFor(() => expect(getRenderJob(result.job.id)?.status).toBe("running"));
    cancelRenderJob(result.job.id);
    await running;

    expect(abortObserved).toBe(true);
    expect(getRenderJob(result.job.id)).toMatchObject({ status: "cancelled", stage: "cancelled" });
  });

  test("does not complete a render cancelled during artifact inspection", async () => {
    const plan = arrangeOutputPlan();
    const tasks: Array<() => Promise<void>> = [];
    let finishInspection!: (info: { sizeBytes: number; durationMs: number; width: number; height: number }) => void;
    let inspectionStarted!: () => void;
    const started = new Promise<void>((resolve) => { inspectionStarted = resolve; });
    const result = requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: plan.revision, aspectRatio: "16:9", subtitleMode: "burn_in" }, {
      schedule: (task) => tasks.push(task),
      resolveSourcePath: () => "/data/input.mp4",
      executeRender: async () => ({ outputPath: "/data/output.mp4" }),
      inspectArtifact: () => {
        inspectionStarted();
        return new Promise((resolve) => { finishInspection = resolve; });
      },
    });

    const running = tasks[0]!();
    await started;
    cancelRenderJob(result.job.id);
    finishInspection({ sizeBytes: 10, durationMs: 1_000, width: 1920, height: 1080 });
    await running;

    expect(getRenderJob(result.job.id)).toMatchObject({ status: "cancelled" });
    expect(getRenderJob(result.job.id)?.artifactId).toBeUndefined();
  });

  test("does not reuse a completed render whose artifact file is missing", () => {
    const plan = arrangeOutputPlan();
    const fingerprint = [RENDER_PIPELINE_VERSION, plan.id, plan.revision, "16:9", "burn_in", "unavailable"].join(":");
    const completed = createRenderJob({ outputPlanId: plan.id, outputPlanRevision: plan.revision, jobId: plan.jobId, fingerprint, aspectRatio: "16:9", subtitleMode: "burn_in", status: "completed", stage: "completed", progress: 1, retryable: false });
    const artifact = createRenderArtifact({ kind: "video", renderId: completed.id, outputPlanId: plan.id, outputPlanRevision: plan.revision, storagePath: "/missing/render.mp4", mimeType: "video/mp4", sizeBytes: 42, durationMs: 5_000, width: 1920, height: 1080 });
    updateRenderJob(completed.id, { artifactId: artifact.id, artifactIds: [artifact.id] });

    const replacement = requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: plan.revision, aspectRatio: "16:9", subtitleMode: "burn_in" }, { schedule: () => undefined });

    expect(replacement.reused).toBe(false);
    expect(replacement.job.id).not.toBe(completed.id);
    expect(getRenderJob(completed.id)).toMatchObject({ status: "failed", error: "media_missing", retryable: true });
  });

  test("does not reuse a sidecar render when its subtitle artifact is missing", async () => {
    const plan = arrangeOutputPlan();
    const fingerprint = [RENDER_PIPELINE_VERSION, plan.id, plan.revision, "16:9", "sidecar", "unavailable"].join(":");
    const completed = createRenderJob({ outputPlanId: plan.id, outputPlanRevision: plan.revision, jobId: plan.jobId, fingerprint, aspectRatio: "16:9", subtitleMode: "sidecar", status: "completed", stage: "completed", progress: 1, retryable: false });
    const workDir = join(process.cwd(), ".data", "videoops", "test-artifacts", completed.id);
    const videoPath = join(workDir, "output.mp4");
    await mkdir(workDir, { recursive: true });
    await writeFile(videoPath, "video", "utf8");
    const video = createRenderArtifact({ kind: "video", renderId: completed.id, outputPlanId: plan.id, outputPlanRevision: plan.revision, storagePath: videoPath, mimeType: "video/mp4", sizeBytes: 5, durationMs: 5_000, width: 1920, height: 1080 });
    const subtitle = createRenderArtifact({ kind: "subtitle", renderId: completed.id, outputPlanId: plan.id, outputPlanRevision: plan.revision, storagePath: join(workDir, "missing.srt"), mimeType: "application/x-subrip", sizeBytes: 10, durationMs: 5_000, width: 0, height: 0 });
    updateRenderJob(completed.id, { artifactId: video.id, artifactIds: [video.id, subtitle.id] });

    const replacement = requestOutputPlanRender({ outputPlanId: plan.id, expectedRevision: plan.revision, aspectRatio: "16:9", subtitleMode: "sidecar" }, { schedule: () => undefined });

    expect(replacement.reused).toBe(false);
    expect(getRenderJob(completed.id)).toMatchObject({ status: "failed", error: "media_missing", retryable: true });
    await rm(workDir, { recursive: true, force: true });
  });

  test("persists a downloadable subtitle artifact in sidecar mode", async () => {
    const plan = arrangeOutputPlan();
    const updated = updateOutputPlan(plan.id, plan.revision, {
      timeline: { ...plan.timeline, subtitles: [{ id: "subtitle_1", startMs: 0, endMs: 1_000, text: "关键时刻", stylePreset: "clean" }] },
    })!;
    const tasks: Array<() => Promise<void>> = [];
    const result = requestOutputPlanRender({ outputPlanId: updated.id, expectedRevision: updated.revision, aspectRatio: "9:16", subtitleMode: "sidecar" }, {
      schedule: (task) => tasks.push(task),
      resolveSourcePath: () => "/data/input.mp4",
      executeRender: async (input) => {
        await mkdir(input.workDir, { recursive: true });
        await writeFile(join(input.workDir, "subtitles.srt"), "1\n00:00:00,000 --> 00:00:01,000\n关键时刻\n", "utf8");
        return { outputPath: input.outputPath };
      },
      inspectArtifact: async () => ({ sizeBytes: 1234, durationMs: 5_000, width: 1080, height: 1920 }),
    });

    await tasks[0]!();

    const completed = getRenderJob(result.job.id)!;
    expect(completed.artifactIds).toHaveLength(3);
    const artifacts = completed.artifactIds!.map((id) => getRenderArtifact(id));
    expect(artifacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "video", mimeType: "video/mp4" }),
      expect.objectContaining({ kind: "subtitle", mimeType: "application/x-subrip" }),
      expect.objectContaining({ kind: "delivery", mimeType: "application/json" }),
    ]));
  });
});
