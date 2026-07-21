import React from "react";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetClipAssetStoreForTests } from "../../src/video/clip-asset-store";
import { __resetVideoOpsJobStoreForTests } from "../../src/video/job-store";
import { __resetVideoEditPlanStoreForTests } from "../../src/video/plan-store";
import { __resetVideoAnalysisStoreForTests } from "../../src/video/analysis-store";
import { __resetEntityProfileStoreForTests, __resetVideoAnalysisConfirmationStoreForTests, confirmAnalysisEntity } from "../../src/video/entities/store";
import { __resetEvidenceStoreForTests } from "../../src/video/evidence/store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait } from "../../src/video/portrait/store";
import { generateVideoPortrait } from "../../src/video/portrait/service";
import { __resetLocalIngestForTests, beginLocalVideoIngest } from "../../src/youtube/local-ingest";
import type {
  VideoAsset,
  VideoAssetCapabilities,
  VideoIngestStatus,
  VideoMediaStatus,
  VideoMetadataStatus,
  VideoTranscriptStatus,
} from "../../src/video/types";

const buildFfmpegRenderPlanMock = vi.hoisted(() => vi.fn());
const executeFfmpegRenderPlanMock = vi.hoisted(() => vi.fn());
const buildVideoEditPlanWithRefinementMock = vi.hoisted(() => vi.fn());
const loadYoutubeVideoPageModelMock = vi.hoisted(() => vi.fn());
const runVisualAnalysisMock = vi.hoisted(() => vi.fn());
const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
);
const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
let savedStoragePaths: string[] = [];

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  notFound: notFoundMock,
}));

vi.mock("../../src/youtube/highlights/render-ffmpeg", () => ({
  buildFfmpegRenderPlan: buildFfmpegRenderPlanMock,
}));

vi.mock("../../src/youtube/highlights/render-runner", () => ({
  executeFfmpegRenderPlan: executeFfmpegRenderPlanMock,
}));

vi.mock("../../src/video/edit-plan", () => ({
  buildVideoEditPlanWithRefinement: buildVideoEditPlanWithRefinementMock,
}));

vi.mock("../../src/video/analysis/visual", () => ({
  createConfiguredVisualAnalysisService: () => runVisualAnalysisMock,
}));

vi.mock("../../src/ui/clip/video-editor", () => ({
  VideoEditor: ({ videoId }: { videoId: string }) => React.createElement("div", null, `video-editor:${videoId}`),
}));

vi.mock("../../src/ui/clip/local-video-workspace", () => ({
  LocalVideoWorkspace: ({ videoId }: { videoId: string }) =>
    React.createElement("div", null, `local-workspace:${videoId}`),
}));

vi.mock("../../src/ui/youtube/video-workspace", () => ({
  VideoWorkspace: ({ model }: { model: { videoId: string } }) =>
    React.createElement("div", null, `youtube-workspace:${model.videoId}`),
}));

vi.mock("../../src/youtube/view-model", () => ({
  loadYoutubeVideoPageModel: loadYoutubeVideoPageModelMock,
}));

function makeUploadForm(filename = "valorant-clutch.mp4", type = "video/mp4", body = "fake-video-body") {
  const formData = new FormData();
  formData.append("file", new Blob([body], { type }), filename);
  return formData;
}

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetClipAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetVideoEditPlanStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetEntityProfileStoreForTests();
  __resetVideoAnalysisConfirmationStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetLocalIngestForTests();
  buildFfmpegRenderPlanMock.mockReset();
  executeFfmpegRenderPlanMock.mockReset();
  buildVideoEditPlanWithRefinementMock.mockReset();
  loadYoutubeVideoPageModelMock.mockReset();
  runVisualAnalysisMock.mockReset();
  runVisualAnalysisMock.mockResolvedValue({
    visualSummary: "The player lands a headshot and completes a clutch round.",
    ocrText: ["HEADSHOT", "CLUTCH"],
    signals: [
      {
        kind: "frameOcr",
        startMs: 4_000,
        endMs: 6_000,
        score: 0.92,
        text: "HEADSHOT CLUTCH",
        evidence: { timestampMs: 4_000, source: "visual_model" },
      },
    ],
    metrics: {
      provider: "contract-visual-analyzer",
      providerVersion: "v1",
      cacheHit: false,
      costUnits: 1,
      inputSize: 1,
    },
  });
  redirectMock.mockClear();
  notFoundMock.mockClear();
});

afterEach(async () => {
  await Promise.all(savedStoragePaths.map((storagePath) => rm(storagePath, { force: true })));
  savedStoragePaths = [];
});

describe("current VideoOps compatibility contract", () => {
  test("local upload preserves dual identifiers while the asset-id flow still supports preview, analyze, plan, and render", async () => {
    const { handleUpload } = await import("../../app/api/youtube/local-upload/handler");
    const uploadResponse = await handleUpload(makeUploadForm(), {
      analyzeMedia: async () => ({
        metadata: { durationMs: 42_000, hasAudio: true },
        signals: [],
        unavailable: [],
      }),
      saveFile: async (storagePath) => {
        await mkdir(dirname(storagePath), { recursive: true });
        await writeFile(storagePath, "fake-video-body");
        savedStoragePaths.push(storagePath);
      },
    });
    const uploadBody = await uploadResponse.json();

    expect(uploadResponse.status, JSON.stringify(uploadBody)).toBe(200);
    expect(uploadBody.videoId).toMatch(/^local:/);
    expect(uploadBody.assetId).toMatch(/^video_asset_/);
    expect(uploadBody.asset).toMatchObject({
      id: uploadBody.assetId,
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      platformVideoId: uploadBody.videoId,
    });

    const { GET: assetGET } = await import("../../app/api/video/assets/route");
    const assetResponse = await assetGET(
      new Request(`http://localhost/api/video/assets?assetId=${uploadBody.assetId}`),
    );
    const assetPayload = await assetResponse.json();

    expect(assetResponse.status).toBe(200);
    expect(assetPayload.asset).toMatchObject({
      id: uploadBody.assetId,
      platformVideoId: uploadBody.videoId,
      storagePath: expect.any(String),
    });

    const { GET: localMediaGET } = await import("../../app/api/video/local-media/route");
    const localMediaResponse = await localMediaGET(
      new Request(`http://localhost/api/video/local-media?videoId=${encodeURIComponent(uploadBody.videoId)}`),
    );

    expect(localMediaResponse.status).toBe(200);
    expect(localMediaResponse.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await localMediaResponse.arrayBuffer()).toString()).toBe("fake-video-body");

    const { POST: analyzePOST } = await import("../../app/api/video/analyze/route");
    const analyzeResponse = await analyzePOST(
      new Request("http://localhost/api/video/analyze", {
        method: "POST",
        body: JSON.stringify({
          assetId: uploadBody.assetId,
        }),
      }),
    );
    const analyzed = await analyzeResponse.json();

    expect(analyzeResponse.status).toBe(200);
    expect(analyzed.bundle.assetId).toBe(uploadBody.assetId);
    expect(analyzed.job.sourceAssetIds).toContain(uploadBody.assetId);
    expect(analyzed.job.status).toBe("analyzed");
    confirmAnalysisEntity({
      analysisId: analyzed.bundle.id,
      assetId: uploadBody.assetId,
      classification: analyzed.bundle.classification,
      entity: { label: "Valorant", entityType: "game", confidence: 0.9 },
    });
    const portrait = await generateVideoPortrait({ jobId: analyzed.job.id }, { aggregate: async () => null });
    confirmVideoPortrait(portrait.id);

    buildVideoEditPlanWithRefinementMock.mockResolvedValue({
      id: "edit_plan_contract",
      assetId: uploadBody.assetId,
      objective: "growth",
      targetPlatform: "douyin",
      contentType: analyzed.bundle.classification.contentType,
      clips: [
        {
          id: "clip_contract_1",
          sourceAssetId: uploadBody.assetId,
          startMs: 0,
          endMs: 3_000,
          title: "Opening moment",
          reason: "Contract fixture clip",
          role: "hook",
          enabled: true,
        },
      ],
      hook: "Opening moment",
      storyline: ["hook", "proof", "cta"],
      captionPlan: ["Highlight the opening moment"],
      ctaPlan: ["Follow for the full cut"],
      riskNotes: [],
      platformVariants: [],
      createdAt: "2026-07-15T00:00:00.000Z",
    });

    const { POST: editPlanPOST } = await import("../../app/api/video/edit-plan/route");
    const planResponse = await editPlanPOST(
      new Request("http://localhost/api/video/edit-plan", {
        method: "POST",
        body: JSON.stringify({
          jobId: analyzed.job.id,
          objective: "growth",
          targetPlatform: "douyin",
        }),
      }),
    );
    const planBody = await planResponse.json();

    expect(planResponse.status).toBe(200);
    expect(planBody.plan.assetId).toBe(uploadBody.assetId);
    expect(planBody.clipAssets.length).toBe(planBody.plan.clips.length);

    buildFfmpegRenderPlanMock.mockReturnValue({
      available: true,
      command: ["ffmpeg"],
      workDir: "/tmp/videoops-contract-render",
      outputPath: "/tmp/videoops-contract-render/output.mp4",
    });
    executeFfmpegRenderPlanMock.mockResolvedValue({
      outputPath: "/tmp/videoops-contract-render/output.mp4",
      command: ["ffmpeg"],
    });

    const { POST: renderPOST } = await import("../../app/api/video/render/route");
    const renderResponse = await renderPOST(
      new Request("http://localhost/api/video/render", {
        method: "POST",
        body: JSON.stringify({
          plan: {
            id: `composition:${uploadBody.assetId}`,
            videoId: uploadBody.assetId,
            profileId: "videoops.contract.current",
            timelineId: "timeline-contract",
            clips: [
              {
                sourceVideoId: uploadBody.assetId,
                startMs: 0,
                endMs: 3_000,
                title: "Opening moment",
              },
            ],
            audioTracks: [],
            renderTarget: { format: "mp4", width: 1920, height: 1080, fps: 30 },
            aspectRatio: "16:9",
            exportTarget: "local",
            createdAt: "2026-07-15T00:00:00.000Z",
          },
        }),
      }),
    );
    const renderPayload = await renderResponse.json();

    expect(renderResponse.status).toBe(200);
    expect(buildFfmpegRenderPlanMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sourcePathByVideoId: expect.objectContaining({
          [uploadBody.assetId]: assetPayload.asset.storagePath,
        }),
      }),
    );
    expect(renderPayload.result).toMatchObject({
      outputPath: "/tmp/videoops-contract-render/output.mp4",
    });
  });

  test("restricted platform url ingest still returns needs_upload", async () => {
    const { POST } = await import("../../app/api/video/ingest/route");
    const response = await POST(
      new Request("http://localhost/api/video/ingest", {
        method: "POST",
        body: JSON.stringify({
          url: "https://v.douyin.com/abc123/",
        }),
      }),
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.asset).toMatchObject({
      source: "douyin",
      inputType: "url",
      ingestStatus: "needs_upload",
      needsUpload: true,
    });
  });

  test("legacy clip urls now resolve by redirecting into the job workspace", async () => {
    const local = await beginLocalVideoIngest({
      originalFilename: "compat.mp4",
      mimeType: "video/mp4",
      sizeBytes: 128,
      storagePath: "/tmp/compat.mp4",
      durationMs: 10_000,
    });
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      platformVideoId: "compat123",
    });
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ videoId: encodeURIComponent(local.result.videoId) }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow(/^NEXT_REDIRECT:\/clip\/jobs\/videoops_job_/);

    await expect(
      Page({
        params: Promise.resolve({ videoId: asset.id }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow(/^NEXT_REDIRECT:\/clip\/jobs\/videoops_job_/);
  });

  test("video assets retain ingestStatus while exposing forward-compatible capability fields", () => {
    const asset: VideoAsset = {
      id: "video_asset_contract",
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      capabilities: {
        metadata: "ready",
        transcript: "unavailable",
        media: "needs_upload",
      },
      createdAt: "2026-07-15T00:00:00.000Z",
      updatedAt: "2026-07-15T00:00:00.000Z",
    };

    expect(asset.ingestStatus).toBe<VideoIngestStatus>("ready");
    expect(asset.capabilities?.media).toBe<VideoMediaStatus>("needs_upload");
    expectTypeOf(asset.capabilities).toMatchTypeOf<VideoAssetCapabilities | undefined>();
    expectTypeOf<VideoMetadataStatus>().toMatchTypeOf<"pending" | "ready" | "unavailable" | "failed">();
    expectTypeOf<VideoTranscriptStatus>().toMatchTypeOf<"pending" | "ready" | "unavailable" | "failed">();
  });

  test("legacy video assets remain valid without capability fields", () => {
    const legacyAsset: VideoAsset = {
      id: "video_asset_legacy",
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      createdAt: "2026-07-15T00:00:00.000Z",
      updatedAt: "2026-07-15T00:00:00.000Z",
    };

    expect(legacyAsset.ingestStatus).toBe("ready");
    expect(legacyAsset.capabilities).toBeUndefined();
  });
});
