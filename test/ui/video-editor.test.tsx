import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoEditor } from "../../src/ui/clip/video-editor";
import type { OutputPlan, OutputTimelineV1 } from "../../src/video/output-plan/types";

function outputPlanFixture(id: string, title: string): OutputPlan {
  const clipId = `candidate_${id}`;
  return {
    id,
    campaignId: "campaign_load_race",
    campaignVersion: 1,
    jobId: "job_load_race",
    revision: 1,
    schemaVersion: 1,
    status: "active",
    sourceAssetIds: ["video_asset_load_race"],
    angle: title,
    hypothesis: "测试方案加载",
    targetPlatform: "douyin",
    hook: title,
    storyline: ["hook"],
    caption: title,
    cta: "关注",
    riskNotes: [],
    diversityNotes: [],
    activeLanguage: "zh-CN",
    narrationVariants: {},
    timeline: {
      schemaVersion: 1,
      clips: [{
        id: clipId,
        candidateId: clipId,
        sourceAssetId: "video_asset_load_race",
        videoPortraitId: "portrait_load_race",
        portraitTimelineUnitIds: [`unit_${id}`],
        evidenceIds: [`evidence_${id}`],
        startMs: 0,
        endMs: 8_000,
        role: "hook",
        title,
        reason: "测试加载顺序",
        riskFlags: [],
        enabled: true,
      }],
      subtitles: [{
        id: "subtitle_candidate_2",
        clipId: "candidate_2",
        startMs: 0,
        endMs: 10_000,
        text: "原始完整口播",
        stylePreset: "clean",
      }],
      narration: [{
        id: "narration_full_output_2",
        startMs: 0,
        endMs: 10_000,
        text: "原始完整口播",
        evidenceIds: ["evidence_2"],
        voiceover: { status: "queued" },
      }],
      audio: { originalVolume: 1, voiceoverVolume: 1, bgm: null },
    },
    delivery: {
      title,
      description: "",
      tags: [],
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
      publicationChecklist: [],
    },
    createdAt: "2026-07-27T00:00:00.000Z",
    updatedAt: "2026-07-27T00:00:00.000Z",
  };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

describe("VideoEditor", () => {
  test("aborts publication generation when pending output-plan persistence fails", async () => {
    const fetchMock = vi.mocked(fetch);
    const plan = outputPlanFixture("output_save_failure", "保存失败方案");
    plan.timeline.narration[0]!.voiceover = {
      status: "ready",
      artifactId: "artifact_save_failure",
      storagePath: "/tmp/save-failure.mp3",
    };
    let publicationRequests = 0;

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_save_failure") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_save_failure",
          source: "direct",
          originalUrl: "https://cdn.example.com/save-failure.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/save-failure.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_save_failure") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_save_failure") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/campaigns?jobId=job_load_race") {
        return new Response(JSON.stringify({ campaigns: [{
          id: plan.campaignId,
          status: "ready",
          outputs: [{
            id: plan.id,
            angle: plan.angle,
            hypothesis: plan.hypothesis,
            targetPlatform: plan.targetPlatform,
            durationTargetMs: 8_000,
            timeline: plan.timeline.clips,
            hook: plan.hook,
            storyline: plan.storyline,
            caption: plan.caption,
            cta: plan.cta,
            riskNotes: [],
            diversityNotes: [],
          }],
        }] }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}` && init?.method === "PATCH") {
        return new Response(JSON.stringify({ error: "save_failed" }), { status: 503 });
      }
      if (url === `/api/video/output-plans/${plan.id}`) {
        return new Response(JSON.stringify({ outputPlan: plan }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}/voiceover` && init?.method === "POST") {
        return new Response(JSON.stringify({
          outputPlan: plan,
          queuedNarrationIds: plan.timeline.narration.map((item) => item.id),
        }), { status: 202 });
      }
      if (url === `/api/video/output-plans/${plan.id}/versions`) {
        return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}/publication`) {
        publicationRequests += 1;
        return new Response(JSON.stringify({ outputPlan: plan }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(
      <VideoEditor
        videoId="video_asset_save_failure"
        initialJobId="job_load_race"
        workflowStage="publish"
      />,
    );

    fireEvent.change(await screen.findByLabelText("发布标题"), { target: { value: "尚未保存的新标题" } });
    fireEvent.click(screen.getByRole("button", { name: "重新生成发布文案" }));

    await screen.findByText("save_failed");
    expect(publicationRequests).toBe(0);
    expect(screen.getByLabelText("发布标题")).toHaveValue("尚未保存的新标题");
  });

  test("does not issue an immediate duplicate request before the voiceover poll interval", async () => {
    const fetchMock = vi.mocked(fetch);
    const plan = outputPlanFixture("output_poll_rate", "配音轮询");
    let detailRequests = 0;
    const neverRespond = new Promise<Response>(() => {});

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_load_race") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_load_race",
          source: "direct",
          originalUrl: "https://cdn.example.com/poll-rate.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/poll-rate.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_load_race") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_load_race") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/campaigns?jobId=job_load_race") {
        return new Response(JSON.stringify({ campaigns: [{
          id: "campaign_load_race",
          status: "ready",
          outputs: [{
            id: plan.id,
            angle: plan.angle,
            hypothesis: plan.hypothesis,
            targetPlatform: plan.targetPlatform,
            durationTargetMs: 8_000,
            timeline: plan.timeline.clips,
            hook: plan.hook,
            storyline: plan.storyline,
            caption: plan.caption,
            cta: plan.cta,
            riskNotes: [],
            diversityNotes: [],
          }],
        }] }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}`) {
        detailRequests += 1;
        if (detailRequests >= 3) return neverRespond;
        return new Response(JSON.stringify({ outputPlan: plan }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}/versions`) {
        return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_load_race" initialJobId="job_load_race" workflowStage="edit" />);

    await screen.findByRole("button", { name: "预览方案 配音轮询" });
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(detailRequests).toBe(1);
  });

  test("resubmits voiceover work returned to queued after the server restarts", async () => {
    const fetchMock = vi.mocked(fetch);
    const queuedPlan = outputPlanFixture("output_restart_recovery", "重启恢复配音");
    const generatingPlan = structuredClone(queuedPlan);
    generatingPlan.timeline.narration[0]!.voiceover = {
      status: "generating",
      generationId: "generation_before_restart",
    };
    let detailRequests = 0;
    let voiceoverRequests = 0;

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_restart_recovery") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_restart_recovery",
          source: "direct",
          originalUrl: "https://cdn.example.com/restart-recovery.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/restart-recovery.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_restart_recovery") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_restart_recovery") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/campaigns?jobId=job_load_race") {
        return new Response(JSON.stringify({ campaigns: [{
          id: queuedPlan.campaignId,
          status: "ready",
          outputs: [{
            id: queuedPlan.id,
            angle: queuedPlan.angle,
            hypothesis: queuedPlan.hypothesis,
            targetPlatform: queuedPlan.targetPlatform,
            durationTargetMs: 8_000,
            timeline: queuedPlan.timeline.clips,
            hook: queuedPlan.hook,
            storyline: queuedPlan.storyline,
            caption: queuedPlan.caption,
            cta: queuedPlan.cta,
            riskNotes: [],
            diversityNotes: [],
          }],
        }] }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${queuedPlan.id}`) {
        detailRequests += 1;
        return new Response(JSON.stringify({ outputPlan: queuedPlan }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${queuedPlan.id}/voiceover` && init?.method === "POST") {
        voiceoverRequests += 1;
        return new Response(JSON.stringify({ outputPlan: generatingPlan }), { status: 202 });
      }
      if (url === `/api/video/output-plans/${queuedPlan.id}/versions`) {
        return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(
      <VideoEditor
        videoId="video_asset_restart_recovery"
        initialJobId="job_load_race"
        workflowStage="edit"
      />,
    );

    await screen.findByRole("button", { name: "预览方案 重启恢复配音" });
    await waitFor(() => expect(voiceoverRequests).toBe(1));
    await waitFor(() => expect(detailRequests).toBeGreaterThan(1), { timeout: 3_000 });

    expect(voiceoverRequests).toBe(2);
  });

  test("plays ready AI voiceover with the composition preview", async () => {
    const fetchMock = vi.mocked(fetch);
    const plan = outputPlanFixture("output_preview_voice", "探索路线");
    plan.timeline.narration = [{
      id: "narration_preview_voice",
      clipId: plan.timeline.clips[0]!.id,
      startMs: 0,
      endMs: 8_000,
      text: "沿着石拱走上木栈道，海边灯塔就在前面。",
      evidenceIds: ["evidence_output_preview_voice"],
      voiceover: {
        status: "ready",
        artifactId: "artifact_preview_voice",
        storagePath: "/tmp/preview-voice.mp3",
        durationMs: 6_500,
        playbackRate: 0.93,
        startOffsetMs: 250,
      },
    }];
    plan.timeline.audio = {
      originalVolume: 0.35,
      voiceoverVolume: 0.8,
      voice: { language: "zh-CN", voice: "alloy", speed: 1.1 },
      bgm: null,
    };

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_load_race") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_load_race",
          source: "direct",
          originalUrl: "https://cdn.example.com/preview-voice.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/preview-voice.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_load_race") return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      if (url === "/api/video/plans?assetId=video_asset_load_race") return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      if (url === "/api/video/campaigns?jobId=job_load_race") {
        return new Response(JSON.stringify({ campaigns: [{
          id: "campaign_load_race",
          status: "ready",
          outputs: [{
            id: plan.id,
            angle: plan.angle,
            hypothesis: plan.hypothesis,
            targetPlatform: plan.targetPlatform,
            durationTargetMs: 8_000,
            timeline: plan.timeline.clips,
            hook: plan.hook,
            storyline: plan.storyline,
            caption: plan.caption,
            cta: plan.cta,
            riskNotes: [],
            diversityNotes: [],
          }],
        }] }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}`) {
        return new Response(JSON.stringify({ outputPlan: plan }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}/versions`) return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_load_race" initialJobId="job_load_race" workflowStage="edit" />);

    const previewButton = await screen.findByRole("button", { name: "预览方案 探索路线" });
    const voiceover = await waitFor(() => {
      const element = document.querySelector<HTMLAudioElement>("[data-composition-voiceover='narration_preview_voice']");
      expect(element).not.toBeNull();
      return element!;
    });

    fireEvent.click(previewButton);

    await waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalled());
    expect(voiceover.volume).toBe(0.8);
    expect(voiceover.playbackRate).toBe(0.93);
    expect(screen.getByLabelText("视频预览缓冲")).toBeInTheDocument();
  });

  test("plays a materialized output preview with segment-local time and advances clips", async () => {
    const fetchMock = vi.mocked(fetch);
    const plan = outputPlanFixture("output_materialized_preview", "在线教程成片");
    plan.timeline.narration = [];
    plan.timeline.subtitles = [];
    plan.timeline.clips = [
      {
        ...plan.timeline.clips[0]!,
        id: "clip_materialized_1",
        candidateId: "clip_materialized_1",
        materializedSegmentId: "segment_materialized_1",
        startMs: 12_000,
        endMs: 14_000,
      },
      {
        ...plan.timeline.clips[0]!,
        id: "clip_materialized_2",
        candidateId: "clip_materialized_2",
        materializedSegmentId: "segment_materialized_2",
        startMs: 20_000,
        endMs: 24_000,
      },
    ];

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_materialized_preview") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_materialized_preview",
          inputType: "url",
          source: "youtube",
          originalUrl: "https://www.youtube.com/watch?v=materialized",
          platformMetadata: { playbackUrl: "https://www.youtube.com/embed/materialized", playbackKind: "iframe" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_materialized_preview") return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      if (url === "/api/video/plans?assetId=video_asset_materialized_preview") return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      if (url === "/api/video/campaigns?jobId=job_load_race") {
        return new Response(JSON.stringify({ campaigns: [{
          id: plan.campaignId,
          status: "ready",
          outputs: [{
            id: plan.id,
            angle: plan.angle,
            hypothesis: plan.hypothesis,
            targetPlatform: plan.targetPlatform,
            durationTargetMs: 6_000,
            timeline: plan.timeline.clips,
            hook: plan.hook,
            storyline: plan.storyline,
            caption: plan.caption,
            cta: plan.cta,
            riskNotes: [],
            diversityNotes: [],
          }],
        }] }), { status: 200 });
      }
      if (url === `/api/video/output-plans/${plan.id}`) return new Response(JSON.stringify({ outputPlan: plan }), { status: 200 });
      if (url === `/api/video/output-plans/${plan.id}/versions`) return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      if (url === "/api/video/materialized-segments/segment_materialized_1/metadata") {
        return new Response(JSON.stringify({ segment: {
          id: "segment_materialized_1",
          sourceAssetId: "video_asset_load_race",
          sourceStartMs: 10_000,
          sourceEndMs: 15_000,
          durationMs: 5_000,
          playbackUrl: "/api/video/materialized-segments/segment_materialized_1",
          thumbnailUrl: "/api/video/slice-thumbnail?segmentId=segment_materialized_1",
        } }), { status: 200 });
      }
      if (url === "/api/video/materialized-segments/segment_materialized_2/metadata") {
        return new Response(JSON.stringify({ segment: {
          id: "segment_materialized_2",
          sourceAssetId: "video_asset_load_race",
          sourceStartMs: 20_000,
          sourceEndMs: 26_000,
          durationMs: 6_000,
          playbackUrl: "/api/video/materialized-segments/segment_materialized_2",
          thumbnailUrl: "/api/video/slice-thumbnail?segmentId=segment_materialized_2",
        } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor
      videoId="video_asset_materialized_preview"
      initialJobId="job_load_race"
      workflowStage="edit"
    />);

    fireEvent.click(await screen.findByRole("button", { name: "预览方案 在线教程成片" }));

    const preview = await screen.findByLabelText("在线成片预览");
    expect(preview).toHaveAttribute("src", "/api/video/materialized-segments/segment_materialized_1");
    fireEvent.loadedMetadata(preview);
    expect(preview).toHaveProperty("currentTime", 2);

    Object.defineProperty(preview, "currentTime", { configurable: true, writable: true, value: 4 });
    fireEvent.timeUpdate(preview);
    const secondPreview = await screen.findByLabelText("在线成片预览");
    expect(secondPreview).toHaveAttribute(
      "src",
      "/api/video/materialized-segments/segment_materialized_2",
    );
    fireEvent.loadedMetadata(secondPreview);
    Object.defineProperty(secondPreview, "currentTime", { configurable: true, writable: true, value: 4 });
    fireEvent.timeUpdate(secondPreview);
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.loadedMetadata(secondPreview);
    expect(secondPreview).toHaveProperty("currentTime", 4);
  });

  test("preserves the active analysis depth when rerunning analysis", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_deep") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_deep",
          source: "direct",
          originalUrl: "https://cdn.example.com/deep.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/deep.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_deep") return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      if (url === "/api/video/plans?assetId=video_asset_deep") return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      if (url === "/api/video/analyses/analysis_deep") {
        return new Response(JSON.stringify({ bundle: {
          id: "analysis_deep",
          assetId: "video_asset_deep",
          analysisPolicyVersion: "videoops.analysis.deep.v1",
          metadata: { durationMs: 60_000, source: "local" },
          signals: [],
          classification: { contentType: "game", confidence: 0.9, reasons: [] },
          riskSignals: [],
          createdAt: "2026-07-24T00:00:00.000Z",
        } }), { status: 200 });
      }
      if (url === "/api/video/analyses/analysis_deep/confirmation") {
        return new Response(JSON.stringify({ confirmation: null }), { status: 200 });
      }
      if (url === "/api/video/portraits?jobId=job_deep") return new Response(JSON.stringify({ portraits: [] }), { status: 200 });
      if (url === "/api/video/briefs?jobId=job_deep") return new Response(JSON.stringify({ briefs: [] }), { status: 200 });
      if (url === "/api/video/campaigns?jobId=job_deep") return new Response(JSON.stringify({ campaigns: [] }), { status: 200 });
      if (url.startsWith("/api/video/analyses/progress?")) return new Response(JSON.stringify({ bundle: null }), { status: 200 });
      if (url === "/api/video/analyze") {
        const request = JSON.parse(init?.body as string);
        return new Response(JSON.stringify({
          bundle: {
            id: "analysis_deep_rerun",
            assetId: "video_asset_deep",
            analysisPolicyVersion: request.depth === "deep"
              ? "videoops.analysis.deep.v1"
              : "videoops.analysis.standard.v1",
            metadata: { durationMs: 60_000, source: "local" },
            signals: [],
            classification: { contentType: "game", confidence: 0.9, reasons: [] },
            riskSignals: [],
            createdAt: "2026-07-24T00:01:00.000Z",
          },
          job: { id: "job_deep" },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(
      <VideoEditor
        videoId="video_asset_deep"
        initialJobId="job_deep"
        initialAnalysisId="analysis_deep"
        workflowStage="analysis"
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "重新分析" }));

    await waitFor(() => {
      const analyzeCall = fetchMock.mock.calls.find(([input]) => input.toString() === "/api/video/analyze");
      expect(JSON.parse(analyzeCall?.[1]?.body as string)).toMatchObject({
        force: true,
        depth: "deep",
      });
    });
  });

  test("polls persisted analysis checkpoints while the analyze request is pending", async () => {
    const fetchMock = vi.mocked(fetch);
    let resolveAnalyze!: (response: Response) => void;
    const analyzeResponse = new Promise<Response>((resolve) => { resolveAnalyze = resolve; });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_progress") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_progress",
          source: "direct",
          originalUrl: "https://cdn.example.com/progress.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/progress.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_progress") return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      if (url === "/api/video/plans?assetId=video_asset_progress") return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      if (url === "/api/video/campaigns?jobId=job_progress") return new Response(JSON.stringify({ campaigns: [] }), { status: 200 });
      if (url.startsWith("/api/video/analyses/progress?")) {
        return new Response(JSON.stringify({ bundle: {
          id: "analysis_checkpoint",
          assetId: "video_asset_progress",
          metadata: { durationMs: 90_000, source: "local" },
          signals: [],
          analysisPartitions: [
            { id: "partition_1", startMs: 0, endMs: 45_000, overlapBeforeMs: 0, overlapAfterMs: 2_000, status: "completed" },
            { id: "partition_2", startMs: 45_000, endMs: 90_000, overlapBeforeMs: 2_000, overlapAfterMs: 0, status: "running" },
          ],
          eventCandidates: [],
          localEventObservations: [],
          classification: { contentType: "game", confidence: 0.8, reasons: [] },
          riskSignals: [],
          createdAt: "2026-07-22T00:00:00.000Z",
        } }), { status: 200 });
      }
      if (url === "/api/video/analyze") return analyzeResponse;
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_progress" initialJobId="job_progress" workflowStage="analysis" />);
    fireEvent.click(await screen.findByRole("button", { name: "开始分析" }));

    await waitFor(() => {
      expect(screen.getByText("分区处理").parentElement).toHaveTextContent("1/2");
      expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("已完成 1/2 个视频时段");
    });

    resolveAnalyze(new Response(JSON.stringify({
      bundle: {
        id: "analysis_final", assetId: "video_asset_progress",
        metadata: { durationMs: 90_000, source: "local" }, signals: [],
        analysisPartitions: [
          { id: "partition_1", startMs: 0, endMs: 45_000, overlapBeforeMs: 0, overlapAfterMs: 2_000, status: "completed" },
          { id: "partition_2", startMs: 45_000, endMs: 90_000, overlapBeforeMs: 2_000, overlapAfterMs: 0, status: "completed" },
        ],
        eventCandidates: [], localEventObservations: [],
        classification: { contentType: "game", confidence: 0.8, reasons: [] }, riskSignals: [],
        createdAt: "2026-07-22T00:00:00.000Z",
      },
      job: { id: "job_progress" },
    }), { status: 200 }));

    expect(await screen.findByText("内容理解完成")).toBeInTheDocument();
  });

  test("stops progress polling when the editor unmounts during analysis", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.mocked(fetch);
    const onAnalysisComplete = vi.fn();
    let resolveAnalyze!: (response: Response) => void;
    const analyzeResponse = new Promise<Response>((resolve) => { resolveAnalyze = resolve; });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_unmount") {
        return new Response(JSON.stringify({ asset: { id: "video_asset_unmount", source: "direct" } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_unmount") return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      if (url === "/api/video/plans?assetId=video_asset_unmount") return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      if (url === "/api/video/campaigns?jobId=job_unmount") return new Response(JSON.stringify({ campaigns: [] }), { status: 200 });
      if (url === "/api/video/analyze") return analyzeResponse;
      if (url.startsWith("/api/video/analyses/progress?")) return new Response(JSON.stringify({ bundle: null }), { status: 200 });
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });
    const view = render(<VideoEditor videoId="video_asset_unmount" initialJobId="job_unmount" workflowStage="analysis" onAnalysisComplete={onAnalysisComplete} />);
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "开始分析" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "开始分析" }));
    await vi.advanceTimersByTimeAsync(900);
    view.unmount();
    const callsAfterUnmount = fetchMock.mock.calls.length;

    await vi.advanceTimersByTimeAsync(650);
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(2_000);
    resolveAnalyze(new Response(JSON.stringify({
      bundle: {
        id: "late_analysis", assetId: "video_asset_unmount", metadata: {}, signals: [],
        classification: { contentType: "unknown", confidence: 0, reasons: [] }, riskSignals: [],
        createdAt: "2026-07-22T00:00:00.000Z",
      },
      job: { id: "job_unmount" },
    }), { status: 200 }));
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/video/analyses/progress?"), expect.anything());
    expect(fetchMock.mock.calls).toHaveLength(callsAfterUnmount);
    expect(onAnalysisComplete).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  test("renders a production editing workspace with one toolbar, clip bin, tabbed inspector, and bottom timeline", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_edit") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_edit",
          source: "direct",
          originalUrl: "https://cdn.example.com/edit.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/edit.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_edit") return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      if (url === "/api/video/plans?assetId=video_asset_edit") return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_edit" workflowStage="edit" />);

    expect(await screen.findByLabelText("视频预览")).toBeInTheDocument();
    expect(screen.getByRole("toolbar", { name: "视频编辑工具栏" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "片段素材" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "编辑检查器" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "多轨时间轴" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "专业时间轴" })).toBeInTheDocument();
    for (const tab of ["片段", "解说字幕", "AI 配音", "BGM", "画面"]) {
      expect(screen.getByRole("tab", { name: tab })).toBeInTheDocument();
    }
    expect(screen.queryByRole("tab", { name: "发布" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "进入发布" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "方案" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成运营方案" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "保存方案" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "导出 MP4" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "来源资料" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "内容理解进度" })).not.toBeInTheDocument();
  });

  test("keeps the legacy YouTube editor controls and highlight API", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url.startsWith("/api/youtube/highlights/timeline?")) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.startsWith("/api/youtube/highlights?") && !init?.method) {
        return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
      }
      if (url === "/api/youtube/highlights" && init?.method === "POST") {
        return new Response(JSON.stringify({ clips: [{ id: "legacy_1", title: "旧版高光", startMs: 0, endMs: 8_000 }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="youtube_legacy_123" />);

    for (const tab of ["片段", "解说字幕", "AI 配音", "BGM", "画面"]) {
      expect(screen.getByRole("tab", { name: tab })).toBeInTheDocument();
    }
    expect(screen.queryByRole("tab", { name: "发布" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "生成高光" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/youtube/highlights", expect.objectContaining({ method: "POST" }));
    });
    expect((await screen.findAllByText("旧版高光")).length).toBeGreaterThan(0);
  });

  test("queues voiceovers after narration edits and ignores stale polling responses from another output plan", async () => {
    const fetchMock = vi.mocked(fetch);
    const flushAsyncWork = async (passes = 6) => {
      for (let index = 0; index < passes; index += 1) {
        await Promise.resolve();
      }
    };
    let holdStalePoll = false;
    let activePlan1 = {
      id: "output_voice_1",
      campaignId: "campaign_voice",
      campaignVersion: 1,
      jobId: "job_voice",
      revision: 1,
      schemaVersion: 1 as const,
      status: "active" as const,
      sourceAssetIds: ["video_asset_voice"],
      angle: "主方案",
      hypothesis: "测试",
      targetPlatform: "douyin" as const,
      hook: "钩子",
      storyline: ["hook"],
      caption: "文案",
      cta: "关注",
      riskNotes: [],
      diversityNotes: [],
      timeline: {
        schemaVersion: 1 as const,
        clips: [{
          id: "candidate_voice_1",
          candidateId: "candidate_voice_1",
          sourceAssetId: "video_asset_voice",
          videoPortraitId: "portrait_voice",
          portraitTimelineUnitIds: ["unit_voice_1"],
          evidenceIds: ["evidence_voice_1"],
          startMs: 0,
          endMs: 8_000,
          role: "hook",
          title: "主方案片段",
          reason: "主方案原因",
          riskFlags: [],
          enabled: true,
        }],
        subtitles: [{
          id: "subtitle_voice_1",
          clipId: "candidate_voice_1",
          startMs: 0,
          endMs: 8_000,
          text: "旧文案",
          stylePreset: "clean" as const,
        }],
        narration: [{
          id: "narration_voice_1",
          clipId: "candidate_voice_1",
          startMs: 0,
          endMs: 8_000,
          text: "旧文案",
          evidenceIds: ["evidence_voice_1"],
          voiceover: { status: "ready" as const, artifactId: "artifact_voice_1", storagePath: "/tmp/voice-1.mp3" },
        }],
        audio: {
          originalVolume: 1,
          voiceoverVolume: 0.9,
          voice: { language: "zh-CN" as const, voice: "alloy", speed: 1 },
          bgm: null,
        },
        subtitleStyle: {
          preset: "clean" as const,
          fontColor: "#FFFFFF",
          backgroundColor: "#000000",
          position: "bottom" as const,
        },
      },
      delivery: {
        title: "主方案标题",
        description: "",
        tags: [],
        aspectRatio: "9:16" as const,
        subtitleMode: "burn_in" as const,
        publicationChecklist: [],
      },
      createdAt: "2026-07-27T00:00:00.000Z",
      updatedAt: "2026-07-27T00:00:00.000Z",
    };
    const plan2 = {
      ...activePlan1,
      id: "output_voice_2",
      revision: 1,
      angle: "第二方案",
      timeline: {
        ...activePlan1.timeline,
        clips: [{
          ...activePlan1.timeline.clips[0],
          id: "candidate_voice_2",
          candidateId: "candidate_voice_2",
          title: "第二方案片段",
          reason: "第二方案原因",
          evidenceIds: ["evidence_voice_2"],
        }],
        narration: [],
      },
      delivery: {
        ...activePlan1.delivery,
        title: "第二方案标题",
      },
    };
    let resolveStalePoll!: (response: Response) => void;
    const stalePollResponse = new Promise<Response>((resolve) => {
      resolveStalePoll = resolve;
    });
    let resolveVoiceQueue!: (response: Response) => void;
    const voiceQueueResponse = new Promise<Response>((resolve) => {
      resolveVoiceQueue = resolve;
    });

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_voice") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_voice",
          source: "direct",
          originalUrl: "https://cdn.example.com/voice.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/voice.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_voice") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_voice") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/campaigns?jobId=job_voice") {
        return new Response(JSON.stringify({ campaigns: [{
          id: "campaign_voice",
          status: "ready",
          outputs: [
            {
              id: "output_voice_1",
              angle: "主方案",
              hypothesis: "测试",
              targetPlatform: "douyin",
              durationTargetMs: 8_000,
              timeline: [{
                candidateId: "candidate_voice_1",
                sourceAssetId: "video_asset_voice",
                startMs: 0,
                endMs: 8_000,
                title: "主方案片段",
                role: "hook",
              }],
              hook: "钩子",
              storyline: ["hook"],
              caption: "文案",
              cta: "关注",
              riskNotes: [],
              diversityNotes: [],
            },
            {
              id: "output_voice_2",
              angle: "第二方案",
              hypothesis: "测试",
              targetPlatform: "douyin",
              durationTargetMs: 8_000,
              timeline: [{
                candidateId: "candidate_voice_2",
                sourceAssetId: "video_asset_voice",
                startMs: 8_000,
                endMs: 16_000,
                title: "第二方案片段",
                role: "proof",
              }],
              hook: "第二钩子",
              storyline: ["proof"],
              caption: "第二文案",
              cta: "关注",
              riskNotes: [],
              diversityNotes: [],
            },
          ],
        }] }), { status: 200 });
      }
      if (url === "/api/video/output-plans/output_voice_1" && !init?.method) {
        if (activePlan1.revision === 2 && holdStalePoll) {
          return stalePollResponse;
        }
        return new Response(JSON.stringify({ outputPlan: activePlan1 }), { status: 200 });
      }
      if (url === "/api/video/output-plans/output_voice_2" && !init?.method) {
        return new Response(JSON.stringify({ outputPlan: plan2 }), { status: 200 });
      }
      if (url === "/api/video/output-plans/output_voice_1" && init?.method === "PATCH") {
        const requestBody = JSON.parse(init.body as string);
        activePlan1 = {
          ...activePlan1,
          revision: 2,
          updatedAt: "2026-07-27T00:00:01.000Z",
          timeline: {
            ...requestBody.timeline,
            narration: [{
              ...requestBody.timeline.narration[0],
              voiceover: { status: "queued" },
            }],
          },
          delivery: {
            ...requestBody.delivery,
            title: "服务端回写标题",
          },
        };
        return new Response(JSON.stringify({ outputPlan: activePlan1 }), { status: 200 });
      }
      if (url === "/api/video/output-plans/output_voice_1/voiceover" && init?.method === "POST") {
        return voiceQueueResponse;
      }
      if (url === "/api/video/output-plans/output_voice_1/versions" || url === "/api/video/output-plans/output_voice_2/versions") {
        return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    const view = render(
      <VideoEditor
        videoId="video_asset_voice"
        initialJobId="job_voice"
        workflowStage="edit"
      />,
    );

    expect((await screen.findAllByText("主方案片段")).length).toBeGreaterThan(0);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("tab", { name: "解说字幕" }));
    fireEvent.change(screen.getByLabelText("编辑解说字幕 旧文案"), { target: { value: "新文案已排队" } });

    await vi.advanceTimersByTimeAsync(650);
    holdStalePoll = true;
    await flushAsyncWork();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/output-plans/output_voice_1",
      expect.objectContaining({ method: "PATCH" }),
    );
    const narrationSave = fetchMock.mock.calls.find(([input, request]) =>
      input.toString() === "/api/video/output-plans/output_voice_1" && request?.method === "PATCH",
    );
    expect(JSON.parse(narrationSave?.[1]?.body as string)).toMatchObject({
      timeline: {
        narration: [{ text: "新文案已排队", voiceover: { status: "queued" } }],
        subtitles: [{ text: "新文案已排队" }],
      },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/output-plans/output_voice_1/voiceover",
      expect.objectContaining({ method: "POST" }),
    );
    expect(JSON.parse(
      fetchMock.mock.calls.find(([input, request]) =>
        input.toString() === "/api/video/output-plans/output_voice_1/voiceover" && request?.method === "POST",
      )?.[1]?.body as string,
    )).toMatchObject({
      expectedRevision: 2,
      narrationIds: ["narration_voice_1"],
    });

    fireEvent.click(screen.getByRole("tab", { name: "AI 配音" }));
    fireEvent.change(screen.getByLabelText("配音速度"), { target: { value: "1.2" } });
    resolveVoiceQueue(new Response(JSON.stringify({
      outputPlan: activePlan1,
      queuedNarrationIds: ["narration_voice_1"],
    }), { status: 202 }));
    await flushAsyncWork();
    expect(screen.getByLabelText("配音速度")).toHaveValue("1.2");

    view.rerender(
      <VideoEditor
        videoId="video_asset_voice"
        initialJobId="job_voice"
        workflowStage="publish"
      />,
    );
    expect(screen.getByLabelText("发布标题")).toHaveValue("服务端回写标题");

    view.rerender(
      <VideoEditor
        videoId="video_asset_voice"
        initialJobId="job_voice"
        workflowStage="edit"
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "AI 配音" }));
    expect(screen.getAllByText("等待生成").length).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(2_000);
    await flushAsyncWork();
    expect(fetchMock.mock.calls.filter(([input, request]) =>
      input.toString() === "/api/video/output-plans/output_voice_1" && !request?.method,
    ).length).toBeGreaterThan(1);

    fireEvent.click(screen.getByRole("button", { name: "预览方案 第二方案" }));
    await flushAsyncWork();
    expect(screen.getAllByText("第二方案片段").length).toBeGreaterThan(0);

    resolveStalePoll(new Response(JSON.stringify({ outputPlan: {
      ...activePlan1,
      revision: 3,
      timeline: {
        ...activePlan1.timeline,
        narration: [{
          ...activePlan1.timeline.narration[0],
          voiceover: { status: "ready", artifactId: "artifact_voice_2", storagePath: "/tmp/voice-2.mp3" },
        }],
      },
    } }), { status: 200 }));
    await flushAsyncWork();

    expect(screen.getAllByText("第二方案片段").length).toBeGreaterThan(0);
    view.rerender(
      <VideoEditor
        videoId="video_asset_voice"
        initialJobId="job_voice"
        workflowStage="publish"
      />,
    );
    expect(screen.getByLabelText("发布标题")).toHaveValue("第二方案标题");
  });

  test("ignores stale output-plan and version responses after switching plans", async () => {
    const fetchMock = vi.mocked(fetch);
    const firstPlan = outputPlanFixture("output_load_a", "方案 A");
    const secondPlan = outputPlanFixture("output_load_b", "方案 B");
    let resolveFirstPlan!: (response: Response) => void;
    let resolveFirstVersions!: (response: Response) => void;
    const delayedFirstPlan = new Promise<Response>((resolve) => { resolveFirstPlan = resolve; });
    const delayedFirstVersions = new Promise<Response>((resolve) => { resolveFirstVersions = resolve; });
    let firstPlanRequests = 0;

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_load_race") {
        return new Response(JSON.stringify({
          asset: {
            id: "video_asset_load_race",
            source: "direct",
            originalUrl: "https://cdn.example.com/load-race.mp4",
            platformMetadata: { playbackUrl: "https://cdn.example.com/load-race.mp4" },
          },
        }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_load_race") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_load_race") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/campaigns?jobId=job_load_race") {
        return new Response(JSON.stringify({
          campaigns: [{
            id: "campaign_load_race",
            status: "ready",
            outputs: [firstPlan, secondPlan].map((plan) => ({
              id: plan.id,
              angle: plan.angle,
              hypothesis: plan.hypothesis,
              targetPlatform: plan.targetPlatform,
              durationTargetMs: 8_000,
              timeline: plan.timeline.clips,
              hook: plan.hook,
              storyline: plan.storyline,
              caption: plan.caption,
              cta: plan.cta,
              riskNotes: [],
              diversityNotes: [],
            })),
          }],
        }), { status: 200 });
      }
      if (url === "/api/video/output-plans/output_load_a") {
        firstPlanRequests += 1;
        return firstPlanRequests === 1
          ? delayedFirstPlan
          : new Response(JSON.stringify({ outputPlan: firstPlan }), { status: 200 });
      }
      if (url === "/api/video/output-plans/output_load_b") {
        return new Response(JSON.stringify({ outputPlan: secondPlan }), { status: 200 });
      }
      if (url === "/api/video/output-plans/output_load_a/versions") return delayedFirstVersions;
      if (url === "/api/video/output-plans/output_load_b/versions") {
        return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    const view = render(<VideoEditor videoId="video_asset_load_race" initialJobId="job_load_race" workflowStage="edit" />);

    fireEvent.click(await screen.findByRole("button", { name: "预览方案 方案 B" }));
    expect((await screen.findAllByText("方案 B")).length).toBeGreaterThan(0);
    view.rerender(<VideoEditor videoId="video_asset_load_race" initialJobId="job_load_race" workflowStage="publish" />);

    resolveFirstPlan(new Response(JSON.stringify({ outputPlan: firstPlan }), { status: 200 }));
    await Promise.resolve();
    await Promise.resolve();
    expect(await screen.findByLabelText("发布标题")).toHaveValue("方案 B");

    view.rerender(<VideoEditor videoId="video_asset_load_race" initialJobId="job_load_race" workflowStage="edit" />);
    fireEvent.click(screen.getByRole("button", { name: "预览方案 方案 A" }));
    await waitFor(() => expect(screen.getAllByText("方案 A").length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "预览方案 方案 B" }));
    await waitFor(() => expect(screen.getAllByText("方案 B").length).toBeGreaterThan(0));
    view.rerender(<VideoEditor videoId="video_asset_load_race" initialJobId="job_load_race" workflowStage="publish" />);

    resolveFirstVersions(new Response(JSON.stringify({
      versions: [{ id: "stale_version", version: 99, revision: 99 }],
    }), { status: 200 }));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByLabelText("发布标题")).toHaveValue("方案 B");
    expect(screen.queryByRole("button", { name: "v99 · r99" })).not.toBeInTheDocument();
  });

  test("keeps the video preview mounted while the restored source stage hides later workflow panels", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_source") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_source",
          source: "direct",
          originalUrl: "https://cdn.example.com/source.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/source.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_source") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_source") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_source" workflowStage="source_context" />);

    expect(await screen.findByLabelText("视频预览")).toHaveAttribute("src", "https://cdn.example.com/source.mp4");
    expect(screen.getByRole("region", { name: "来源资料" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "内容理解进度" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "分析确认" })).not.toBeInTheDocument();
  });

  test("restores persisted staged workflow state before later panels are mounted", async () => {
    const fetchMock = vi.mocked(fetch);
    const onWorkflowStateChange = vi.fn();
    const onWorkflowStageRequest = vi.fn();
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_restore") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_restore",
          source: "direct",
          originalUrl: "https://cdn.example.com/restore.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/restore.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_restore") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_restore") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/analyses/analysis_restore") {
        return new Response(JSON.stringify({ bundle: {
          id: "analysis_restore",
          assetId: "video_asset_restore",
          metadata: { durationMs: 60_000, source: "local" },
          signals: [],
          classification: { contentType: "game", confidence: 0.9, reasons: [] },
          riskSignals: [],
          createdAt: "2026-07-21T00:00:00.000Z",
        } }), { status: 200 });
      }
      if (url === "/api/video/analyses/analysis_restore/confirmation") {
        return new Response(JSON.stringify({
          confirmation: { entity: { label: "Valorant" }, reuseScope: "same_source" },
        }), { status: 200 });
      }
      if (url === "/api/video/portraits?jobId=job_restore") {
        return new Response(JSON.stringify({ portraits: [{
          id: "portrait_restore",
          version: 1,
          status: "confirmed",
          summary: "已确认画像",
          structure: [],
          timelineUnits: [],
          valueMap: [],
          integrityConstraints: [],
          risks: [],
          quality: { score: 0.8, completeness: 0.8, timedEvidenceCoverage: 0.8 },
          degradedReasons: [],
          generation: { mode: "llm" },
        }] }), { status: 200 });
      }
      if (url === "/api/video/slices?jobId=job_restore&portraitId=portrait_restore") {
        return new Response(JSON.stringify({ slices: [{
          id: "slice_restore",
          sourceAssetId: "video_asset_restore",
          portraitTimelineUnitIds: ["unit_restore"],
          startMs: 10_000,
          endMs: 22_000,
          role: "context",
          semanticSummary: "城堡探索",
          evidenceIds: ["visual_restore"],
          valueDimensions: ["environment"],
          suggestedUses: ["context"],
          enabled: true,
          qualityScore: 0.72,
          integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] },
        }, {
          id: "slice_backup",
          sourceAssetId: "video_asset_restore",
          portraitTimelineUnitIds: ["unit_backup"],
          startMs: 20_000,
          endMs: 30_000,
          role: "context",
          semanticSummary: "城镇远景",
          evidenceIds: ["visual_backup"],
          valueDimensions: ["environment"],
          suggestedUses: ["context"],
          enabled: false,
          qualityScore: 0.61,
          integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] },
        }] }), { status: 200 });
      }
      if (url === "/api/video/briefs?jobId=job_restore") {
        return new Response(JSON.stringify({ briefs: [{
          id: "brief_restore",
          version: 1,
          videoPortraitId: "portrait_restore",
          videoPortraitVersion: 1,
          status: "confirmed",
          audience: "玩家",
          objective: "growth",
          targetPlatforms: ["douyin"],
          outputCount: 1,
          durationRangeMs: { min: 8_000, max: 30_000 },
          focusPoints: ["skill"],
          maxCrossOutputOverlap: 0.65,
          tone: "紧凑",
          cta: "关注",
          strategySource: "user_provided",
        }] }), { status: 200 });
      }
      if (url === "/api/video/campaigns?jobId=job_restore") {
        return new Response(JSON.stringify({ campaigns: [{
          id: "campaign_restore",
          status: "ready",
          outputs: [],
        }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(
      <VideoEditor
        videoId="video_asset_restore"
        initialJobId="job_restore"
        initialAnalysisId="analysis_restore"
        workflowStage="slices"
        onWorkflowStateChange={onWorkflowStateChange}
        onWorkflowStageRequest={onWorkflowStageRequest}
      />,
    );

    await waitFor(() => {
      expect(onWorkflowStateChange).toHaveBeenCalledWith("video_asset_restore", expect.objectContaining({
        analysisReady: true,
        entityConfirmed: true,
        portraitConfirmed: true,
        slicesReady: true,
        briefConfirmed: true,
        campaignReady: false,
        entityLabel: "Valorant",
      }));
    });
    expect(screen.getByRole("region", { name: "源片段时间轴" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "选择已选片段 城堡探索" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "城镇远景 0:20-0:30" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "选择备选片段 城镇远景" })).not.toBeInTheDocument();
    expect(screen.queryByText("暂无解说")).not.toBeInTheDocument();
    expect(screen.queryByText("暂无背景音乐")).not.toBeInTheDocument();
    expect(screen.getByText(/1 个启用片段/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "城堡探索 0:10-0:22" }));
    await waitFor(() => {
      expect(screen.getByLabelText("视频预览")).toHaveProperty("currentTime", 10);
    });

    fireEvent.click(screen.getByRole("button", { name: "确认 1 个片段，进入运营策略" }));
    expect(onWorkflowStageRequest).toHaveBeenCalledWith("campaign");
  });

  test("surfaces a slice restore failure instead of showing an empty slice state", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_restore_error") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_restore_error",
          source: "direct",
          originalUrl: "https://cdn.example.com/restore-error.mp4",
          platformMetadata: { playbackUrl: "https://cdn.example.com/restore-error.mp4" },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_restore_error") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_restore_error") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/analyses/analysis_restore_error") {
        return new Response(JSON.stringify({ bundle: {
          id: "analysis_restore_error",
          assetId: "video_asset_restore_error",
          metadata: { durationMs: 60_000, source: "local" },
          signals: [],
          classification: { contentType: "game", confidence: 0.9, reasons: [] },
          riskSignals: [],
          createdAt: "2026-07-24T00:00:00.000Z",
        } }), { status: 200 });
      }
      if (url === "/api/video/analyses/analysis_restore_error/confirmation") {
        return new Response(JSON.stringify({
          confirmation: { entity: { label: "测试游戏" }, reuseScope: "same_source" },
        }), { status: 200 });
      }
      if (url === "/api/video/portraits?jobId=job_restore_error") {
        return new Response(JSON.stringify({ portraits: [{
          id: "portrait_restore_error",
          version: 1,
          status: "confirmed",
          summary: "已确认画像",
          structure: [],
          timelineUnits: [],
          valueMap: [],
          integrityConstraints: [],
          risks: [],
          quality: { score: 0.8, completeness: 0.8, timedEvidenceCoverage: 0.8 },
          degradedReasons: [],
          generation: { mode: "llm" },
        }] }), { status: 200 });
      }
      if (url === "/api/video/slices?jobId=job_restore_error&portraitId=portrait_restore_error") {
        return new Response(JSON.stringify({ error: "database unavailable" }), { status: 500 });
      }
      if (url === "/api/video/briefs?jobId=job_restore_error") {
        return new Response(JSON.stringify({ briefs: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(
      <VideoEditor
        videoId="video_asset_restore_error"
        initialJobId="job_restore_error"
        initialAnalysisId="analysis_restore_error"
        workflowStage="slices"
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("内容切片加载失败");
    expect(screen.queryByText("尚未生成内容切片")).not.toBeInTheDocument();
  });

  test("renders iframe playback for generic assets marked with iframe playbackKind", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/video/assets?assetId=video_asset_iframe") {
        return new Response(
          JSON.stringify({
            asset: {
              id: "video_asset_iframe",
              source: "youtube",
              originalUrl: "https://www.youtube.com/watch?v=abc123",
              platformMetadata: {
                playbackUrl: "https://www.youtube.com/embed/abc123",
                playbackKind: "iframe"
              }
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_iframe") {
        return new Response(JSON.stringify({ clipAssets: [] }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (url === "/api/video/plans?assetId=video_asset_iframe") {
        return new Response(JSON.stringify({ plans: [] }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (url.startsWith("/api/video/evidence?")) {
        return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_iframe" />);

    const preview = await screen.findByTitle("video_asset_iframe");
    expect(preview.tagName).toBe("IFRAME");
    expect(preview).toHaveAttribute("src", "https://www.youtube.com/embed/abc123");
    expect(screen.queryByLabelText("视频预览")).not.toBeInTheDocument();
  });

  test("plays a ready online slice from its local zero point", async () => {
    const fetchMock = vi.mocked(fetch);
    const slice = {
      id: "slice_online",
      sourceAssetId: "video_asset_online",
      portraitTimelineUnitIds: ["unit_online"],
      startMs: 10_000,
      endMs: 22_000,
      role: "context",
      semanticSummary: "在线教学步骤",
      evidenceIds: ["visual_online"],
      valueDimensions: ["clarity"],
      suggestedUses: ["context"],
      enabled: true,
      integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] },
    };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/assets?assetId=video_asset_online") {
        return new Response(JSON.stringify({ asset: {
          id: "video_asset_online",
          inputType: "url",
          source: "youtube",
          originalUrl: "https://www.youtube.com/watch?v=online",
          platformMetadata: {
            playbackUrl: "https://www.youtube.com/embed/online",
            playbackKind: "iframe",
          },
        } }), { status: 200 });
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_online") {
        return new Response(JSON.stringify({ clipAssets: [] }), { status: 200 });
      }
      if (url === "/api/video/plans?assetId=video_asset_online") {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      if (url === "/api/video/analyses/analysis_online") {
        return new Response(JSON.stringify({ bundle: {
          id: "analysis_online",
          assetId: "video_asset_online",
          metadata: { durationMs: 60_000, source: "youtube" },
          signals: [],
          classification: { contentType: "tutorial", confidence: 0.95, reasons: [] },
          riskSignals: [],
          createdAt: "2026-08-26T00:00:00.000Z",
        } }), { status: 200 });
      }
      if (url === "/api/video/analyses/analysis_online/confirmation") {
        return new Response(JSON.stringify({ confirmation: {
          entity: { label: "教学视频" },
          reuseScope: "same_source",
        } }), { status: 200 });
      }
      if (url === "/api/video/portraits?jobId=job_online") {
        return new Response(JSON.stringify({ portraits: [{
          id: "portrait_online",
          version: 1,
          status: "confirmed",
          summary: "已确认画像",
          structure: [],
          timelineUnits: [],
          valueMap: [],
          integrityConstraints: [],
          risks: [],
          quality: { score: 0.9, completeness: 0.9, timedEvidenceCoverage: 0.9 },
          degradedReasons: [],
          generation: { mode: "llm" },
        }] }), { status: 200 });
      }
      if (url === "/api/video/slices?jobId=job_online&portraitId=portrait_online") {
        return new Response(JSON.stringify({
          slices: [slice],
          sliceSetRevision: "revision-online",
        }), { status: 200 });
      }
      if (url === "/api/video/briefs?jobId=job_online") {
        return new Response(JSON.stringify({ briefs: [] }), { status: 200 });
      }
      if (url === "/api/video/campaigns?jobId=job_online") {
        return new Response(JSON.stringify({ campaigns: [] }), { status: 200 });
      }
      if (url === "/api/video/materializations?portraitId=portrait_online&sliceSetRevision=revision-online") {
        return new Response(JSON.stringify({
          job: {
            id: "materialization-online",
            sliceSetRevision: "revision-online",
            status: "ready",
            slices: [{ portraitSliceId: "slice_online", materializedSegmentId: "segment_online" }],
          },
          segments: [{
            id: "segment_online",
            status: "ready",
            durationMs: 12_000,
            playbackUrl: "/api/video/materialized-segments/segment_online",
            thumbnailUrl: "/api/video/slice-thumbnail?segmentId=segment_online",
          }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    const view = render(<VideoEditor
      videoId="video_asset_online"
      initialJobId="job_online"
      initialAnalysisId="analysis_online"
      workflowStage="slices"
    />);

    expect(await screen.findByRole("status")).toHaveTextContent("在线片段已准备完成");
    fireEvent.click(screen.getByRole("button", { name: "在线教学步骤 0:10-0:22" }));

    const preview = await screen.findByLabelText("在线切片预览");
    expect(preview).toHaveAttribute("src", "/api/video/materialized-segments/segment_online");
    expect(preview).toHaveProperty("currentTime", 0);
    expect(screen.getByText("源视频 0:10-0:22")).toBeInTheDocument();

    Object.defineProperty(preview, "currentTime", { configurable: true, writable: true, value: 12 });
    fireEvent.timeUpdate(preview);
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();

    view.rerender(<VideoEditor
      videoId="video_asset_online"
      initialJobId="job_online"
      initialAnalysisId="analysis_online"
      workflowStage="campaign"
    />);

    const campaignMaterial = await screen.findByRole("region", { name: "本次使用素材" });
    expect(within(campaignMaterial).getByRole("presentation")).toHaveAttribute(
      "src",
      "/api/video/slice-thumbnail?segmentId=segment_online",
    );

    fireEvent.click(within(campaignMaterial).getByRole("button", { name: "在线教学步骤 0:10-0:22" }));
    expect(await screen.findByLabelText("在线切片预览")).toHaveAttribute(
      "src",
      "/api/video/materialized-segments/segment_online",
    );
  });

  test("routes generic video assets through VideoOps APIs instead of YouTube highlight APIs", async () => {
    const fetchMock = vi.mocked(fetch);
    let campaignGeneration = 0;
    let renderStatusRequests = 0;
    let output2Revision = 1;
    let output2Timeline: OutputTimelineV1 = {
      schemaVersion: 1 as const,
      clips: [{
        id: "candidate_2",
        candidateId: "candidate_2",
        sourceAssetId: "video_asset_123",
        videoPortraitId: "portrait_1",
        portraitTimelineUnitIds: ["unit_2"],
        evidenceIds: ["evidence_2"],
        startMs: 12_000,
        endMs: 22_000,
        role: "proof" as const,
        title: "残局决策",
        reason: "决策清晰",
        riskFlags: [],
        enabled: true,
      }],
      subtitles: [],
      narration: [],
      audio: { originalVolume: 1, voiceoverVolume: 1, bgm: null },
    };
    let output2Delivery = {
      title: "残局决策",
      description: "关键操作复盘",
      tags: ["游戏"],
      aspectRatio: "9:16" as const,
      subtitleMode: "burn_in" as const,
      publicationChecklist: ["检查事实"],
    };
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/video/assets?assetId=video_asset_123") {
        return new Response(
          JSON.stringify({
            asset: {
              id: "video_asset_123",
              inputType: "upload",
              source: "direct",
              originalUrl: "https://cdn.example.com/demo.mp4",
              storagePath: "/tmp/demo.mp4",
              platformMetadata: { playbackUrl: "https://cdn.example.com/demo.mp4" }
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_123") {
        return new Response(
          JSON.stringify({
            clipAssets: [
              {
                id: "clip_asset_old",
                title: "历史沉淀片段",
                role: "hook",
                startMs: 1000,
                endMs: 5000,
                reason: "历史高转化片段"
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/plans?assetId=video_asset_123") {
        return new Response(
          JSON.stringify({
            plans: [{ id: "edit_plan_old", clips: [] }]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/analyses/analysis_1/confirmation") {
        return new Response(JSON.stringify({
          analysisId: "analysis_1",
          classification: { contentType: "game", confidence: 0.8, objective: "growth", reasons: ["游戏画面"], selectedProfileId: "game" },
          candidates: [],
          confirmation: { entity: { label: "Valorant" }, reuseScope: "entity" },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/api/video/portraits?jobId=videoops_job_123") {
        return new Response(JSON.stringify({ portraits: [{
          id: "portrait_1",
          version: 1,
          status: "confirmed",
          summary: "一段包含关键操作的游戏视频",
          structure: ["开场", "关键操作", "结果"],
          timelineUnits: [],
          valueMap: [{ dimension: "hook", score: 0.8 }],
          integrityConstraints: [],
          risks: [],
          quality: { score: 0.8, completeness: 0.8, timedEvidenceCoverage: 0.8 },
          degradedReasons: [],
          generation: { mode: "deterministic" },
        }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/api/video/briefs?jobId=videoops_job_123") {
        return new Response(JSON.stringify({ briefs: [{
          id: "brief_1", version: 1, videoPortraitId: "portrait_1", videoPortraitVersion: 1,
          status: "confirmed", audience: "Valorant玩家", objective: "growth", targetPlatforms: ["douyin"],
          outputCount: 2, durationRangeMs: { min: 8_000, max: 30_000 }, focusPoints: ["skill", "emotion"],
          maxCrossOutputOverlap: 0.65, tone: "紧凑可信", cta: "关注获取复盘", strategySource: "user_provided",
        }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/api/video/slices?jobId=videoops_job_123&portraitId=portrait_1") {
        return new Response(JSON.stringify({ slices: [
          {
            id: "slice_1",
            sourceAssetId: "video_asset_123",
            videoPortraitId: "portrait_1",
            startMs: 0,
            endMs: 12_000,
            role: "hook",
            semanticSummary: "残局反杀",
            valueDimensions: ["hook"],
            suggestedUses: ["growth"],
            enabled: true,
          },
          {
            id: "slice_2",
            sourceAssetId: "video_asset_123",
            videoPortraitId: "portrait_1",
            startMs: 12_000,
            endMs: 22_000,
            role: "proof",
            semanticSummary: "残局决策",
            valueDimensions: ["proof"],
            suggestedUses: ["growth"],
            enabled: true,
          },
        ] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/api/video/campaigns?jobId=videoops_job_123") {
        return new Response(JSON.stringify({ campaigns: [] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.startsWith("/api/video/evidence?")) {
        return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      }
      if (url === "/api/video/analyze") {
        return new Response(
          JSON.stringify({
            bundle: {
              id: "analysis_1",
              assetId: "video_asset_123",
              metadata: { durationMs: 60_000, source: "local" },
              signals: [],
              classification: { contentType: "game", confidence: 0.8, reasons: [] },
              riskSignals: [],
              createdAt: "2026-06-08T00:00:00.000Z"
            },
            job: { id: "videoops_job_123" }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/campaigns" && init?.method === "POST") {
        campaignGeneration += 1;
        if (campaignGeneration === 3) {
          return new Response(JSON.stringify({ campaign: {
            id: "campaign_3",
            status: "ready",
            outputs: [],
          } }), { status: 200 });
        }
        if (campaignGeneration === 2) {
          return new Response(JSON.stringify({ campaign: {
            id: "campaign_2",
            status: "ready",
            outputs: [{
              id: "output_4", angle: "新方案", hypothesis: "新策略", targetPlatform: "douyin", durationTargetMs: 9_000,
              timeline: [{ candidateId: "candidate_4", title: "新方案片段", startMs: 20_000, endMs: 29_000, role: "hook" }],
              hook: "新钩子", storyline: ["hook"], caption: "新文案", cta: "关注", riskNotes: [], diversityNotes: [],
            }],
          } }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            campaign: {
              id: "campaign_1",
              status: "needs_review",
              needsReviewReason: "narration_generation_failed",
              outputs: [{
                id: "output_1", angle: "操作视角", hypothesis: "高技巧提高关注", targetPlatform: "douyin", durationTargetMs: 12_000,
                timeline: [{ candidateId: "candidate_1", title: "残局反杀", startMs: 0, endMs: 12_000, role: "hook" }],
                hook: "先看结果", storyline: ["hook"], caption: "关键操作", cta: "关注复盘", riskNotes: [], diversityNotes: [],
              }, {
                id: "output_2", angle: "决策视角", hypothesis: "决策解释提高收藏", targetPlatform: "douyin", durationTargetMs: 10_000,
                timeline: [{ candidateId: "candidate_2", title: "残局决策", startMs: 12_000, endMs: 22_000, role: "proof" }],
                hook: "这一步决定结果", storyline: ["proof"], caption: "关键决策", cta: "收藏复盘", riskNotes: [], diversityNotes: [],
              }]
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/output-plans/output_1" || url === "/api/video/output-plans/output_2" || url === "/api/video/output-plans/output_4") {
        const second = url.endsWith("output_2");
        const fourth = url.endsWith("output_4");
        const clip = fourth
          ? { id: "candidate_4", candidateId: "candidate_4", sourceAssetId: "video_asset_123", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_4"], evidenceIds: ["evidence_4"], startMs: 20_000, endMs: 29_000, role: "hook", title: "新方案片段", reason: "新策略", riskFlags: [], enabled: true }
          : second
          ? { id: "candidate_2", candidateId: "candidate_2", sourceAssetId: "video_asset_123", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_2"], evidenceIds: ["evidence_2"], startMs: 12_000, endMs: 22_000, role: "proof", title: "残局决策", reason: "决策清晰", riskFlags: [], enabled: true }
          : { id: "candidate_1", candidateId: "candidate_1", sourceAssetId: "video_asset_123", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_1"], evidenceIds: ["evidence_1"], startMs: 0, endMs: 12_000, role: "hook", title: "残局反杀", reason: "冲突强", riskFlags: [], enabled: true };
        const requestBody = init?.method === "PATCH" ? JSON.parse(init.body as string) : null;
        if (second && requestBody) {
          output2Revision = requestBody.expectedRevision + 1;
          output2Timeline = requestBody.timeline;
          output2Delivery = requestBody.delivery;
        }
        return new Response(JSON.stringify({ outputPlan: {
          id: fourth ? "output_4" : second ? "output_2" : "output_1", campaignId: fourth ? "campaign_2" : "campaign_1", campaignVersion: 1, jobId: "videoops_job_123",
          revision: second ? output2Revision : requestBody ? requestBody.expectedRevision + 1 : 1, schemaVersion: 1, status: "active", sourceAssetIds: ["video_asset_123"],
          angle: fourth ? "新方案" : second ? "决策视角" : "操作视角", hypothesis: "测试假设", targetPlatform: "douyin", hook: "钩子", storyline: [clip.role], caption: "文案", cta: "关注", riskNotes: [], diversityNotes: [],
          timeline: second ? output2Timeline : requestBody?.timeline ?? {
            schemaVersion: 1,
            clips: [clip],
            subtitles: [{
              id: "subtitle_preview",
              startMs: 0,
              endMs: 4_000,
              text: "关键操作",
              stylePreset: "clean",
            }],
            narration: [],
            audio: { originalVolume: 1, voiceoverVolume: 1, bgm: null },
            subtitleStyle: {
              preset: "clean",
              fontColor: "#FFFFFF",
              backgroundColor: "#000000",
              position: "bottom",
              fontSize: 46,
              effect: "outline",
              marginV: 72,
            },
          },
          delivery: second ? output2Delivery : requestBody?.delivery ?? { title: fourth ? "新方案片段" : second ? "残局决策" : "残局反杀", description: "关键操作复盘", tags: ["游戏"], aspectRatio: "9:16", subtitleMode: "burn_in", publicationChecklist: ["检查事实"] },
          createdAt: "2026-07-16T00:00:00.000Z", updatedAt: "2026-07-16T00:00:01.000Z",
        } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/api/video/output-plans/output_2/voiceover" && init?.method === "POST") {
        return new Response(JSON.stringify({
          outputPlan: {
            id: "output_2",
            campaignId: "campaign_1",
            campaignVersion: 1,
            jobId: "videoops_job_123",
            revision: output2Revision,
            schemaVersion: 1,
            status: "active",
            sourceAssetIds: ["video_asset_123"],
            angle: "决策视角",
            hypothesis: "测试假设",
            targetPlatform: "douyin",
            hook: "钩子",
            storyline: ["proof"],
            caption: "文案",
            cta: "关注",
            riskNotes: [],
            diversityNotes: [],
            timeline: output2Timeline,
            delivery: output2Delivery,
            createdAt: "2026-07-16T00:00:00.000Z",
            updatedAt: "2026-07-16T00:00:01.000Z",
          },
          queuedNarrationIds: output2Timeline.narration.map((item) => item.id),
        }), { status: 202 });
      }
      if (url === "/api/video/output-plans/output_2/duplicate" && init?.method === "POST") {
        return new Response(JSON.stringify({ outputPlan: {
          id: "output_3", campaignId: "campaign_1", campaignVersion: 1, jobId: "videoops_job_123",
          revision: 1, schemaVersion: 1, status: "active", sourceAssetIds: ["video_asset_123"],
          angle: "BGM 版本", hypothesis: "测试副本状态", targetPlatform: "douyin", hook: "钩子", storyline: ["proof"], caption: "文案", cta: "关注", riskNotes: [], diversityNotes: [],
          timeline: { schemaVersion: 1, clips: [{ id: "candidate_3", candidateId: "candidate_3", sourceAssetId: "video_asset_123", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_3"], evidenceIds: ["evidence_3"], startMs: 12_000, endMs: 22_000, role: "proof", title: "BGM 片段", reason: "验证状态", riskFlags: [], enabled: true }], subtitles: [], narration: [], audio: { originalVolume: 0.8, voiceoverVolume: 0.9, bgm: { url: "https://cdn.example.com/new-bgm.mp3", volume: 0.25, startMs: 0, endMs: 10_000, fadeInMs: 300, fadeOutMs: 600 } } },
          delivery: { title: "BGM 版本", description: "副本", tags: ["游戏"], aspectRatio: "9:16", subtitleMode: "burn_in", publicationChecklist: ["检查事实"] },
          createdAt: "2026-07-16T00:00:00.000Z", updatedAt: "2026-07-16T00:00:01.000Z",
        } }), { status: 201 });
      }
      if (url === "/api/video/output-plans/output_1/versions" || url === "/api/video/output-plans/output_2/versions") {
        if (init?.method === "POST") {
          return new Response(JSON.stringify({ version: { id: "version_1", outputPlanId: "output_2", version: 1, revision: 3, createdAt: "2026-07-16T00:00:02.000Z" } }), { status: 201 });
        }
        return new Response(JSON.stringify({ versions: [] }), { status: 200 });
      }
      if (url === "/api/video/renders" && init?.method === "POST") {
        return new Response(
          JSON.stringify({ job: { id: "video_render_1", status: "queued" }, reused: false }),
          { status: 202, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/renders?jobId=videoops_job_123") {
        return new Response(JSON.stringify({
          renders: [
            { id: "history_render_2", outputPlanId: "output_2", outputPlanRevision: 3, status: "completed", updatedAt: "2026-07-16T00:01:00.000Z" },
            { id: "history_render_1", outputPlanId: "output_1", outputPlanRevision: 1, status: "completed", updatedAt: "2026-07-16T00:00:00.000Z" },
          ],
        }), { status: 200 });
      }
      if (url === "/api/video/renders/history_render_1" || url === "/api/video/renders/history_render_2") {
        const outputPlanId = url.endsWith("history_render_1") ? "output_1" : "output_2";
        const artifact = {
          id: `artifact_${outputPlanId}`,
          kind: "video",
          outputPlanId,
          downloadUrl: `/api/video/artifacts/artifact_${outputPlanId}`,
          sizeBytes: 1048576,
          durationMs: outputPlanId === "output_1" ? 12_000 : 10_000,
          width: 1080,
          height: 1920,
          outputPlanRevision: outputPlanId === "output_1" ? 1 : 3,
        };
        return new Response(JSON.stringify({
          job: { id: url.split("/").at(-1), outputPlanId, status: "completed", progress: 1 },
          artifact,
          artifacts: [artifact],
        }), { status: 200 });
      }
      if (url === "/api/video/renders/video_render_1") {
        renderStatusRequests += 1;
        if (renderStatusRequests === 1) {
          return new Response(JSON.stringify({
            job: { id: "video_render_1", status: "running", stage: "ffmpeg", progress: 0.57 },
            artifact: null,
            artifacts: [],
          }), { status: 200 });
        }
        const artifact = { id: "artifact_1", kind: "video", downloadUrl: "/api/video/artifacts/artifact_1", sizeBytes: 1048576, durationMs: 10_000, width: 1080, height: 1920, outputPlanRevision: 3 };
        const subtitle = { id: "artifact_srt", kind: "subtitle", downloadUrl: "/api/video/artifacts/artifact_srt", sizeBytes: 128, durationMs: 10_000, width: 0, height: 0, outputPlanRevision: 3 };
        const delivery = { id: "artifact_delivery", kind: "delivery", downloadUrl: "/api/video/artifacts/artifact_delivery", sizeBytes: 256, durationMs: 10_000, width: 0, height: 0, outputPlanRevision: 3 };
        return new Response(JSON.stringify({ job: { id: "video_render_1", status: "completed", progress: 1 }, artifact, artifacts: [artifact, subtitle, delivery] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    const onWorkflowStageRequest = vi.fn();
    const onWorkflowStateChange = vi.fn();
    function Harness() {
      const [stage, setStage] = React.useState<"campaign" | "edit" | "publish">("campaign");
      return <>
        <button type="button" onClick={() => setStage("campaign")}>测试返回策略</button>
        <VideoEditor
          videoId="video_asset_123"
          initialJobId="videoops_job_123"
          initialAnalysisId="analysis_1"
          workflowStage={stage}
          onWorkflowStateChange={onWorkflowStateChange}
          onWorkflowStageRequest={(next) => {
            onWorkflowStageRequest(next);
            if (next === "edit" || next === "publish") setStage(next);
          }}
        />
      </>;
    }
    render(<Harness />);

    await Promise.resolve();
    expect(fetchMock.mock.calls.map(([input]) => input.toString()).join("\n")).not.toContain(
      "/api/youtube/highlights"
    );
    expect(screen.getByText("通用视频资产")).toBeInTheDocument();
    expect(await screen.findByLabelText("视频预览")).toHaveAttribute(
      "src",
      "https://cdn.example.com/demo.mp4"
    );
    expect(screen.getByRole("link", { name: "素材库" })).toHaveAttribute("href", "/clip/library");
    expect(screen.getByRole("complementary", { name: "工作流控制" })).toBeInTheDocument();

    const generateButton = await screen.findByRole("button", { name: "生成剪辑方案" });
    fireEvent.click(generateButton);

    await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith("/api/video/campaigns", expect.objectContaining({ method: "POST" }));
    });
    expect(onWorkflowStageRequest).toHaveBeenCalledWith("edit");
    expect(screen.queryByText("当前画像没有足够的可定位候选，请补充字幕、可信资料或重新分析后再生成。")).not.toBeInTheDocument();
    expect(screen.queryByText("生成运营成片")).not.toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "片段素材" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "编辑检查器" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "片段" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("region", { name: "片段设置" })).toHaveTextContent("残局反杀");
    expect(screen.getByRole("region", { name: "片段设置" })).toHaveTextContent("0:00 - 0:12");
    expect(screen.getByRole("button", { name: "播放成片" })).toBeInTheDocument();
    expect(screen.getByLabelText("字幕实时预览")).toHaveTextContent("关键操作");
    const preview = screen.getByLabelText("视频预览");
    Object.defineProperty(preview, "currentTime", { configurable: true, writable: true, value: 6 });
    Object.defineProperty(preview, "play", {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    fireEvent.timeUpdate(preview);
    fireEvent.click(screen.getByRole("button", { name: "切割片段" }));
    expect(screen.getByRole("region", { name: "片段设置" })).toHaveTextContent("残局反杀 A");
    fireEvent.click(screen.getByRole("button", { name: "删除片段" }));
    expect(screen.getByRole("region", { name: "片段设置" })).toHaveTextContent("残局反杀 B");
    expect(await screen.findByText("历史沉淀片段")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => input.toString() === "/api/video/analyze")).toBe(false);
    const campaignRequest = JSON.parse(fetchMock.mock.calls.find(([input, request]) => input.toString() === "/api/video/campaigns" && request?.method === "POST")?.[1]?.body as string);
    expect(campaignRequest).toEqual({ jobId: "videoops_job_123", videoPortraitId: "portrait_1", creativeBriefId: "brief_1" });
    expect(fetchMock.mock.calls.some(([input]) => input.toString() === "/api/video/edit-plan")).toBe(false);
    expect(fetchMock.mock.calls.map(([input]) => input.toString()).join("\n")).not.toContain(
      "/api/youtube/highlights"
    );
    expect((await screen.findAllByText(/^残局反杀/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("region", { name: "成片方案预览" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "成片方案列表" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "预览方案 决策视角" }));
    expect((await screen.findAllByText("残局决策")).length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(screen.getByLabelText("视频预览")).toHaveProperty("currentTime", 12);
    });
    expect(await screen.findByText(/修订 r1/)).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("禁用"));
    await waitFor(() => {
      const save = fetchMock.mock.calls.find(([input, request]) => input.toString() === "/api/video/output-plans/output_2" && request?.method === "PATCH");
      expect(save).toBeTruthy();
      expect(JSON.parse(save?.[1]?.body as string)).toMatchObject({ expectedRevision: 1, timeline: { schemaVersion: 1, clips: [{ enabled: false }] } });
    }, { timeout: 2_000 });
    fireEvent.click(screen.getByTitle("启用"));
    await waitFor(() => {
      const saves = fetchMock.mock.calls.filter(([input, request]) => input.toString() === "/api/video/output-plans/output_2" && request?.method === "PATCH");
      expect(saves).toHaveLength(2);
      expect(JSON.parse(saves[1][1]?.body as string)).toMatchObject({ expectedRevision: 2, timeline: { clips: [{ enabled: true }] } });
    }, { timeout: 2_000 });
    expect(screen.getByText("已沉淀素材")).toBeInTheDocument();
    expect(screen.getAllByText("决策视角")).toHaveLength(2);

    fireEvent.click(screen.getByRole("tab", { name: "解说字幕" }));
    expect(screen.getByText("一篇完整口播，对应一条连续配音")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "添加到当前片段" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "AI 配音" }));
    expect(screen.getByRole("region", { name: "AI 配音设置" })).toBeInTheDocument();

    expect(screen.getByText(/共 2 个输出/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("输出操作"));
    expect(screen.getByRole("button", { name: "复制输出" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除输出" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "创建版本" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/output-plans/output_2/versions",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(fetchMock.mock.calls.map(([input]) => input.toString()).join("\n")).not.toContain("/api/youtube/highlights/compose");
    fireEvent.click(screen.getByRole("button", { name: "进入发布" }));
    expect(await screen.findByRole("region", { name: "发布设置" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "返回成片编辑" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "已生成成片" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "预览最终成片 操作视角" }));
    expect(await screen.findByLabelText("最终成片预览")).toHaveAttribute(
      "src",
      "/api/video/artifacts/artifact_output_1",
    );
    fireEvent.click(screen.getByRole("button", { name: "预览最终成片 决策视角" }));
    expect(await screen.findByLabelText("最终成片预览")).toHaveAttribute(
      "src",
      "/api/video/artifacts/artifact_output_2",
    );
    fireEvent.click(screen.getByRole("button", { name: /生成最终成片$/ }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/renders",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(await screen.findByRole("progressbar", { name: "最终成片生成进度" })).toHaveValue(57);
    expect(screen.getByText("正在合成视频、字幕与音频")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("最终成片预览")).toHaveAttribute("src", "/api/video/artifacts/artifact_1");
    });
    expect(screen.getByRole("link", { name: "下载最终成片" })).toHaveAttribute("href", "/api/video/artifacts/artifact_1");
    expect(screen.getByRole("link", { name: "下载字幕" })).toHaveAttribute("href", "/api/video/artifacts/artifact_srt");
    expect(screen.getByRole("link", { name: "下载发布清单" })).toHaveAttribute(
      "href",
      "/api/video/output-plans/output_2/publication",
    );
    fireEvent.click(screen.getByRole("button", { name: "预览最终成片 操作视角" }));
    expect(await screen.findByLabelText("最终成片预览")).toHaveAttribute(
      "src",
      "/api/video/artifacts/artifact_output_1",
    );
    fireEvent.click(screen.getByRole("button", { name: "预览最终成片 决策视角" }));
    expect(await screen.findByLabelText("最终成片预览")).toHaveAttribute(
      "src",
      "/api/video/artifacts/artifact_1",
    );

    fireEvent.click(screen.getByRole("button", { name: "测试返回策略" }));
    fireEvent.click(await screen.findByRole("button", { name: "生成剪辑方案" }));
    expect((await screen.findAllByText("新方案片段")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^副本/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "下载 MP4" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "测试返回策略" }));
    fireEvent.click(await screen.findByRole("button", { name: "生成剪辑方案" }));
    expect(await screen.findByText("未生成可编辑输出，请调整运营策略或补充可用片段后重试。")).toBeInTheDocument();
    expect(onWorkflowStageRequest.mock.calls.filter(([stage]) => stage === "edit")).toHaveLength(2);
    await waitFor(() => {
      expect(onWorkflowStateChange.mock.calls.at(-1)?.[1]).toMatchObject({ campaignReady: false });
    });
  });
});
