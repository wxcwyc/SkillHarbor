import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import {
  __resetVideoAnalysisStoreForTests,
  getStoredVideoAnalysisBundle,
} from "../../src/video/analysis-store";
import { __resetClipAssetStoreForTests } from "../../src/video/clip-asset-store";
import {
  __resetVideoOpsJobStoreForTests,
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
} from "../../src/video/job-store";
import { __resetVideoEditPlanStoreForTests } from "../../src/video/plan-store";

const ANALYSIS_STORE_MODULE = "../../src/video/analysis-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetClipAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetVideoEditPlanStoreForTests();
});

afterEach(() => {
  vi.doUnmock(ANALYSIS_STORE_MODULE);
  vi.resetModules();
});

describe("video analysis api routes", () => {
  test("analyzes an asset and builds an edit plan", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant clutch montage",
      durationMs: 60_000,
      storagePath: "/tmp/demo.mp4",
    });

    const { POST: analyzePOST } = await import("../../app/api/video/analyze/route");
    const analyzeResponse = await analyzePOST(
      new Request("http://localhost/api/video/analyze", {
        method: "POST",
        body: JSON.stringify({ assetId: asset.id, ocrText: ["headshot"] }),
      })
    );
    expect(analyzeResponse.status).toBe(200);
    const analyzed = await analyzeResponse.json();
    const persistedBundle = getStoredVideoAnalysisBundle(analyzed.bundle.id);
    expect(analyzed.bundle.id).toMatch(/^video_analysis_/);
    expect(analyzed.bundle.classification.contentType).toBe("game");
    expect(analyzed.job.status).toBe("analyzed");
    expect(analyzed.job.analysisBundleIds).toEqual([analyzed.bundle.id]);
    expect(persistedBundle).not.toBeNull();
    expect(analyzed.bundle).toEqual(persistedBundle);
    expect(persistedBundle).toMatchObject({
      id: analyzed.bundle.id,
      assetId: asset.id,
    });

    const { POST: editPlanPOST } = await import("../../app/api/video/edit-plan/route");
    const planResponse = await editPlanPOST(
      new Request("http://localhost/api/video/edit-plan", {
        method: "POST",
        body: JSON.stringify({
          bundle: analyzed.bundle,
          jobId: analyzed.job.id,
          objective: "growth",
          targetPlatform: "douyin",
        }),
      })
    );
    expect(planResponse.status).toBe(200);
    const planBody = await planResponse.json();
    expect(planBody.plan.clips.length).toBeGreaterThan(0);
    expect(planBody.clipAssets.length).toBe(planBody.plan.clips.length);
    expect(planBody.job.planIds).toContain(planBody.plan.id);

    const { GET: clipsGET } = await import("../../app/api/video/clip-assets/route");
    const clipsResponse = await clipsGET(
      new Request(`http://localhost/api/video/clip-assets?assetId=${asset.id}`)
    );
    const clipsBody = await clipsResponse.json();
    expect(clipsResponse.status).toBe(200);
    expect(clipsBody.clipAssets.length).toBe(planBody.clipAssets.length);
  });

  test("retains pre-analysis job status when bundle persistence fails", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Fallback flow",
      durationMs: 30_000,
      storagePath: "/tmp/fallback.mp4",
    });
    const existingJob = createVideoOpsJob({
      sourceAssetIds: [asset.id],
      objective: "growth",
      targetPlatform: "youtube",
      status: "pending",
    });

    vi.resetModules();
    vi.doMock(ANALYSIS_STORE_MODULE, async () => {
      const actual = await vi.importActual<typeof import("../../src/video/analysis-store")>(ANALYSIS_STORE_MODULE);
      return {
        ...actual,
        saveVideoAnalysisBundle() {
          throw new Error("persist failed");
        },
      };
    });

    const { POST } = await import("../../app/api/video/analyze/route");
    const response = await POST(
      new Request("http://localhost/api/video/analyze", {
        method: "POST",
        body: JSON.stringify({
          assetId: asset.id,
          objective: "conversion",
          targetPlatform: "douyin",
        }),
      }),
    );

    expect(response.status).toBe(500);
    const { getVideoOpsJob: readJob } = await import("../../src/video/job-store");
    expect(readJob(existingJob.id)).toMatchObject({
      id: existingJob.id,
      status: "pending",
      objective: "conversion",
      targetPlatform: "douyin",
      contentType: "unknown",
      analysisBundleIds: [],
    });
  });

  test("new jobs remain pending when bundle persistence fails", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Fresh flow",
      durationMs: 15_000,
      storagePath: "/tmp/fresh.mp4",
    });

    vi.resetModules();
    vi.doMock(ANALYSIS_STORE_MODULE, async () => {
      const actual = await vi.importActual<typeof import("../../src/video/analysis-store")>(ANALYSIS_STORE_MODULE);
      return {
        ...actual,
        saveVideoAnalysisBundle() {
          throw new Error("persist failed");
        },
      };
    });

    const { POST } = await import("../../app/api/video/analyze/route");
    const response = await POST(
      new Request("http://localhost/api/video/analyze", {
        method: "POST",
        body: JSON.stringify({
          assetId: asset.id,
          objective: "conversion",
          targetPlatform: "douyin",
        }),
      }),
    );

    expect(response.status).toBe(500);
    const { findLatestVideoOpsJobForAsset: readLatestJob } = await import("../../src/video/job-store");
    expect(readLatestJob(asset.id)).toMatchObject({
      status: "pending",
      objective: "conversion",
      targetPlatform: "douyin",
      contentType: "unknown",
      analysisBundleIds: [],
    });
  });
});
