import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAnalysisStoreForTests, saveVideoAnalysisCheckpoint } from "../../src/video/analysis-store";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob, updateVideoOpsJob } from "../../src/video/job-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

describe("video analysis progress route", () => {
  test("returns the latest persisted checkpoint for an analyzing job", async () => {
    const asset = createVideoAsset({
      source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false,
      durationMs: 90_000, storagePath: "/tmp/progress.mp4",
    });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const analyzingJob = updateVideoOpsJob(job.id, { status: "analyzing", analysisRunId: "run_current" })!;
    const checkpoint = saveVideoAnalysisCheckpoint({
      assetId: asset.id,
      metadata: { durationMs: 90_000, source: "local" },
      signals: [],
      analysisPartitions: [
        { id: "partition_1", startMs: 0, endMs: 45_000, overlapBeforeMs: 0, overlapAfterMs: 2_000, status: "completed" },
        { id: "partition_2", startMs: 45_000, endMs: 90_000, overlapBeforeMs: 2_000, overlapAfterMs: 0, status: "pending" },
      ],
      eventCandidates: [],
      localEventObservations: [],
      classification: { contentType: "game", confidence: 0.8, reasons: [] },
      riskSignals: [],
      technicalMetadata: {
        eventPipelineComplete: false,
        analysisJobId: job.id,
        analysisRunId: analyzingJob.analysisRunId,
      },
      createdAt: "2026-07-22T00:00:00.000Z",
    });
    const { GET } = await import("../../app/api/video/analyses/progress/route");

    const response = await GET(new Request(
      `http://localhost/api/video/analyses/progress?jobId=${job.id}&assetId=${asset.id}`,
    ));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      job: { id: job.id, status: "analyzing" },
      bundle: { id: checkpoint.id, technicalMetadata: { eventPipelineComplete: false } },
    });
  });

  test("rejects a job that does not own the requested asset", async () => {
    const owned = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false });
    const other = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false });
    const job = createVideoOpsJob({ sourceAssetIds: [owned.id] });
    const { GET } = await import("../../app/api/video/analyses/progress/route");

    const response = await GET(new Request(
      `http://localhost/api/video/analyses/progress?jobId=${job.id}&assetId=${other.id}`,
    ));

    expect(response.status).toBe(404);
  });

  test("keeps current progress visible after unrelated job updates and rejects a stale run", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    updateVideoOpsJob(job.id, { status: "analyzing", analysisRunId: "run_current" });
    saveVideoAnalysisCheckpoint({
      assetId: asset.id,
      metadata: { source: "local" },
      signals: [],
      classification: { contentType: "unknown", confidence: 0, reasons: [] },
      riskSignals: [],
      technicalMetadata: { eventPipelineComplete: false, analysisJobId: job.id, analysisRunId: "run_stale" },
      createdAt: "2026-07-22T00:00:00.000Z",
    });
    const current = saveVideoAnalysisCheckpoint({
      assetId: asset.id,
      metadata: { source: "local" },
      signals: [],
      classification: { contentType: "unknown", confidence: 0, reasons: [] },
      riskSignals: [],
      technicalMetadata: { eventPipelineComplete: false, analysisJobId: job.id, analysisRunId: "run_current" },
      stageCosts: { technical_probe: { status: "completed", inputSize: 1, cacheHit: false, costUnits: 0 } },
      createdAt: "2026-07-22T00:00:01.000Z",
    });
    updateVideoOpsJob(job.id, { contentType: "game" });
    const { GET } = await import("../../app/api/video/analyses/progress/route");

    const response = await GET(new Request(
      `http://localhost/api/video/analyses/progress?jobId=${job.id}&assetId=${asset.id}`,
    ));

    expect((await response.json()).bundle.id).toBe(current.id);
  });
});
