import { beforeEach, describe, expect, test } from "vitest";

import { buildVideoEditPlan } from "../../src/video/edit-plan";
import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import {
  __clearClipAssetMemoryForTests,
  __resetClipAssetStoreForTests,
  createClipAssetsFromPlan,
  listClipAssets,
} from "../../src/video/clip-asset-store";
import {
  __clearVideoOpsJobMemoryForTests,
  __resetVideoOpsJobStoreForTests,
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
} from "../../src/video/job-store";
import {
  __clearVideoEditPlanMemoryForTests,
  __resetVideoEditPlanStoreForTests,
  getStoredVideoEditPlan,
  saveVideoEditPlan,
} from "../../src/video/plan-store";
import type { VideoAnalysisBundle } from "../../src/video/types";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetClipAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetVideoEditPlanStoreForTests();
});

function makeBundle(assetId: string): VideoAnalysisBundle {
  return {
    assetId,
    metadata: { title: "Demo", durationMs: 60_000, source: "local" },
    signals: [],
    classification: {
      contentType: "seeding",
      confidence: 0.8,
      selectedProfileId: "content.seeding.default",
      reasons: ["matched keyword: 产品"],
    },
    riskSignals: ["avoid false efficacy claims"],
    createdAt: "2026-06-09T00:00:00.000Z",
  };
}

describe("lightweight VideoOps stores", () => {
  test("creates acquisition-stage jobs without fake defaults", () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Raw upload",
      durationMs: 10_000,
      storagePath: "/tmp/raw.mp4",
    });

    const job = createVideoOpsJob({
      sourceAssetIds: [asset.id],
    });

    expect(job.sourceAssetIds).toEqual([asset.id]);
    expect(job.objective).toBeUndefined();
    expect(job.targetPlatform).toBeUndefined();
    expect(job.contentType).toBeUndefined();
    expect(findLatestVideoOpsJobForAsset(asset.id)?.id).toBe(job.id);
  });

  test("persists edit plans and reusable clip assets for a job", () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Product demo",
      contentType: "seeding",
      domainKey: "product:demo-serum",
      domainLabel: "Demo Serum",
      reuseScope: "domain",
      tags: ["beauty", "proof"],
      durationMs: 60_000,
      storagePath: "/tmp/demo.mp4",
    });
    const job = createVideoOpsJob({
      sourceAssetIds: [asset.id],
      objective: "seeding",
      targetPlatform: "xiaohongshu",
      contentType: "seeding",
      status: "analyzed",
    });
    const plan = buildVideoEditPlan(makeBundle(asset.id), {
      objective: "seeding",
      targetPlatform: "xiaohongshu",
      keywords: "痛点,实测",
      fallbackMode: "uniform_summary",
    });

    saveVideoEditPlan(plan, { jobId: job.id });
    const clips = createClipAssetsFromPlan(plan, { jobId: job.id });

    expect(clips.length).toBe(plan.clips.length);
    expect(listClipAssets({ assetId: asset.id })[0]).toMatchObject({
      sourceAssetId: asset.id,
      sourcePlanId: plan.id,
      generatedFromJobId: job.id,
      role: "hook",
      domainKey: "product:demo-serum",
      domainLabel: "Demo Serum",
      reuseScope: "domain",
    });
    expect(listClipAssets({ domainKey: "product:demo-serum" }).length).toBe(clips.length);
    expect(listClipAssets({ domainKey: "product:other" })).toEqual([]);
    expect(getVideoOpsJob(job.id)?.planIds).toContain(plan.id);
    expect(getVideoOpsJob(job.id)?.clipAssetIds.length).toBe(clips.length);

    __clearVideoEditPlanMemoryForTests();
    __clearClipAssetMemoryForTests();

    expect(getStoredVideoEditPlan(plan.id)?.id).toBe(plan.id);
    expect(listClipAssets({ assetId: asset.id }).length).toBe(clips.length);
  });

  test("marks interrupted aggregate jobs as explicitly retryable failures on reload", () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["asset_interrupted"], status: "analyzing" });
    __clearVideoOpsJobMemoryForTests();
    expect(getVideoOpsJob(job.id)).toMatchObject({ status: "failed", lastError: "process_interrupted" });
  });
});
