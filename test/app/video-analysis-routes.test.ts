import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import {
  __resetVideoAnalysisStoreForTests,
  getStoredVideoAnalysisBundle,
  saveVideoAnalysisBundle,
} from "../../src/video/analysis-store";
import { __resetClipAssetStoreForTests } from "../../src/video/clip-asset-store";
import {
  __resetVideoOpsJobStoreForTests,
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
  updateVideoOpsJob,
} from "../../src/video/job-store";
import { __resetVideoEditPlanStoreForTests } from "../../src/video/plan-store";
import { __resetEntityProfileStoreForTests, __resetVideoAnalysisConfirmationStoreForTests, confirmAnalysisEntity } from "../../src/video/entities/store";
import { __resetEvidenceStoreForTests } from "../../src/video/evidence/store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait } from "../../src/video/portrait/store";
import { generateVideoPortrait } from "../../src/video/portrait/service";

const ANALYSIS_STORE_MODULE = "../../src/video/analysis-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetClipAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetVideoEditPlanStoreForTests();
  __resetEntityProfileStoreForTests();
  __resetVideoAnalysisConfirmationStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoPortraitStoreForTests();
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
    const requestedJob = createVideoOpsJob({ sourceAssetIds: [asset.id] });

    const { POST: analyzePOST } = await import("../../app/api/video/analyze/route");
    const analyzeResponse = await analyzePOST(
      new Request("http://localhost/api/video/analyze", {
        method: "POST",
        body: JSON.stringify({ assetId: asset.id, jobId: requestedJob.id, ocrText: ["headshot"] }),
      })
    );
    expect(analyzeResponse.status).toBe(200);
    const analyzed = await analyzeResponse.json();
    const persistedBundle = getStoredVideoAnalysisBundle(analyzed.bundle.id);
    expect(analyzed.bundle.id).toMatch(/^video_analysis_/);
    expect(analyzed.bundle.classification.contentType).toBe("game");
    expect(analyzed.job.status).toBe("analyzed");
    expect(analyzed.job.id).toBe(requestedJob.id);
    expect(analyzed.job.analysisBundleIds).toEqual([analyzed.bundle.id]);
    expect(persistedBundle).not.toBeNull();
    expect(analyzed.bundle).toEqual(persistedBundle);
    expect(persistedBundle).toMatchObject({
      id: analyzed.bundle.id,
      assetId: asset.id,
    });
    const semanticBundle = saveVideoAnalysisBundle({
      ...analyzed.bundle,
      id: undefined,
      transcriptText: "这一回合先被包围，随后反杀并赢下关键交锋。",
      transcriptSegments: [{
        id: "transcript_1",
        startMs: 10_000,
        endMs: 25_000,
        text: "这一回合先被包围，随后反杀并赢下关键交锋。",
        source: "transcript",
      }],
      signals: [...analyzed.bundle.signals, {
        kind: "transcript",
        startMs: 10_000,
        endMs: 25_000,
        score: 0.9,
        text: "这一回合先被包围，随后反杀并赢下关键交锋。",
        labels: ["反杀", "关键交锋"],
        evidence: { source: "transcriptText" },
      }],
      semanticSegments: [{
        id: "semantic_1",
        startMs: 10_000,
        endMs: 25_000,
        summary: "被包围后完成反杀并赢下关键交锋",
        evidenceIds: ["transcript_1"],
        label: "clutch",
        eventType: "combat",
        outcome: "win",
        recommendedUses: ["hook", "payoff"],
        valueDimensions: ["intensity", "result"],
        confidence: 0.9,
      }],
    });
    updateVideoOpsJob(analyzed.job.id, { analysisBundleIds: [semanticBundle.id] });
    confirmAnalysisEntity({
      analysisId: semanticBundle.id,
      assetId: asset.id,
      classification: semanticBundle.classification,
      entity: { label: "Valorant", entityType: "game", confidence: 0.9 },
    });
    const portrait = await generateVideoPortrait({ jobId: analyzed.job.id, analysisBundleIds: [semanticBundle.id] }, { aggregate: async () => null });
    confirmVideoPortrait(portrait.id);

    const { POST: editPlanPOST } = await import("../../app/api/video/edit-plan/route");
    const planResponse = await editPlanPOST(
      new Request("http://localhost/api/video/edit-plan", {
        method: "POST",
        body: JSON.stringify({
          jobId: analyzed.job.id,
          objective: "growth",
          targetPlatform: "douyin",
        }),
      })
    );
    const planBody = await planResponse.json();
    expect(planResponse.status, JSON.stringify(planBody)).toBe(200);
    expect(planBody.plan).toMatchObject({
      status: "ready",
      sourcePortraitId: portrait.id,
      sourcePortraitVersion: portrait.version,
    });
    expect(planBody.plan.clips.length).toBeGreaterThan(0);
    expect(planBody.clipAssets.length).toBe(planBody.plan.clips.length);
    expect(planBody.job.planIds).toContain(planBody.plan.id);
    expect(planBody.job.status).toBe("planned");

    const { GET: clipsGET } = await import("../../app/api/video/clip-assets/route");
    const clipsResponse = await clipsGET(
      new Request(`http://localhost/api/video/clip-assets?assetId=${asset.id}`)
    );
    const clipsBody = await clipsResponse.json();
    expect(clipsResponse.status).toBe(200);
    expect(clipsBody.clipAssets.length).toBe(planBody.clipAssets.length);

    const fallbackResponse = await editPlanPOST(
      new Request("http://localhost/api/video/edit-plan", {
        method: "POST",
        body: JSON.stringify({
          jobId: analyzed.job.id,
          objective: "growth",
          targetPlatform: "douyin",
          fallbackMode: "uniform_summary",
        }),
      })
    );
    const fallbackBody = await fallbackResponse.json();
    expect(fallbackResponse.status).toBe(200);
    expect(fallbackBody.plan.status).toBe("ready");
    expect(fallbackBody.plan.clips.length).toBeGreaterThan(0);
    expect(fallbackBody.job.status).toBe("planned");
  });

  test("rejects unsupported research modes", async () => {
    const { POST } = await import("../../app/api/video/analyze/route");
    const response = await POST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({ assetId: "asset_1", researchMode: "crawl_everything" }),
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid researchMode" });
  });

  test("rejects unsupported edit-plan fallback modes", async () => {
    const { POST } = await import("../../app/api/video/edit-plan/route");
    const response = await POST(
      new Request("http://localhost/api/video/edit-plan", {
        method: "POST",
        body: JSON.stringify({
          objective: "growth",
          targetPlatform: "douyin",
          fallbackMode: "invent_highlights",
        }),
      })
    );

    expect(response.status).toBe(400);
  });

  test("does not accept a client bundle without a confirmed portrait", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const { POST } = await import("../../app/api/video/edit-plan/route");
    const response = await POST(new Request("http://localhost/api/video/edit-plan", {
      method: "POST",
      body: JSON.stringify({
        jobId: job.id,
        objective: "growth",
        targetPlatform: "douyin",
        bundle: { assetId: asset.id, classification: { contentType: "game" }, signals: [{ startMs: 0, endMs: 1000 }] },
      }),
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "portrait_confirmation_required" });
  });

  test("marks an existing job failed when bundle persistence fails", async () => {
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
      status: "failed",
      objective: "growth",
      targetPlatform: "youtube",
      lastError: "persist failed",
      analysisBundleIds: [],
    });
  });

  test("marks a new job failed when bundle persistence fails", async () => {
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
      status: "failed",
      lastError: "persist failed",
      analysisBundleIds: [],
    });
  });
});
