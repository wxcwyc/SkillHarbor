import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import {
  __resetMaterializationStoreForTests,
  listMaterializedSegments,
  updateMaterializedSegment,
} from "../../src/video/materialization/store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import { generatePortraitSlices } from "../../src/video/slices/service";
import { __resetPortraitSliceStoreForTests } from "../../src/video/slices/store";
import { computeSliceSetRevision } from "../../src/video/materialization/revision";

const originalEnabled = process.env.VIDEO_MATERIALIZATION_ENABLED;
const originalPlatforms = process.env.VIDEO_MATERIALIZATION_PLATFORMS;

function portraitInput(jobId: string, sourceAssetId: string): CreateVideoPortraitInput {
  return {
    jobId,
    sourceAssetIds: [sourceAssetId],
    analysisBundleIds: ["analysis-1"],
    evidenceIds: ["evidence-1"],
    entityProfileIds: ["entity-1"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "knowledge", entityName: "Topic", entityType: "topic", confidence: 0.9 },
    summary: "summary",
    structure: ["answer"],
    timelineUnits: [{
      id: "unit-1",
      sourceAssetId,
      analysisBundleId: "analysis-1",
      semanticSegmentIds: ["semantic-1"],
      startMs: 10_000,
      endMs: 20_000,
      role: "answer",
      summary: "answer",
      evidenceIds: ["evidence-1"],
      valueDimensions: ["clarity"],
      recommendedUses: ["proof"],
      riskFlags: [],
    }],
    valueMap: [{ dimension: "clarity", score: 0.8, evidenceIds: ["evidence-1"] }],
    clipOpportunities: [],
    integrityConstraints: [],
    risks: [],
    quality: { score: 0.8, completeness: 0.8, timedEvidenceCoverage: 1 },
    degradedReasons: [],
    missingContext: [],
    riskBoundaries: [],
    generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(async () => {
  process.env.VIDEO_MATERIALIZATION_ENABLED = "true";
  process.env.VIDEO_MATERIALIZATION_PLATFORMS = "youtube";
  __resetVideoAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetPortraitSliceStoreForTests();
  await __resetMaterializationStoreForTests();
});

afterEach(() => {
  if (originalEnabled === undefined) delete process.env.VIDEO_MATERIALIZATION_ENABLED;
  else process.env.VIDEO_MATERIALIZATION_ENABLED = originalEnabled;
  if (originalPlatforms === undefined) delete process.env.VIDEO_MATERIALIZATION_PLATFORMS;
  else process.env.VIDEO_MATERIALIZATION_PLATFORMS = originalPlatforms;
});

function createSlices(inputType: "url" | "upload") {
  const asset = createVideoAsset(inputType === "url" ? {
    source: "youtube",
    inputType,
    ingestStatus: "ready",
    needsUpload: false,
    originalUrl: "https://www.youtube.com/watch?v=owned",
    platformVideoId: "owned",
    durationMs: 60_000,
  } : {
    source: "local",
    inputType,
    ingestStatus: "ready",
    needsUpload: false,
    storagePath: "/tmp/local-source.mp4",
    durationMs: 60_000,
  });
  const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
  const portrait = createVideoPortrait(portraitInput(job.id, asset.id));
  confirmVideoPortrait(portrait.id);
  const slices = generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
  return { asset, job, portrait, slices };
}

describe("video materializations API", () => {
  it("creates and restores an online materialization job from server-owned slices", async () => {
    const { portrait, slices } = createSlices("url");
    const route = await import("../../app/api/video/materializations/route");
    const revision = computeSliceSetRevision(slices);

    const response = await route.POST(new Request("http://localhost/api/video/materializations", {
      method: "POST",
      body: JSON.stringify({
        portraitId: portrait.id,
        expectedSliceSetRevision: revision,
        startMs: 0,
        sourceUrl: "http://attacker.invalid/video",
      }),
    }));

    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body.job.slices[0]).toMatchObject({
      sourceStartMs: 10_000,
      sourceEndMs: 20_000,
    });
    const [segment] = await listMaterializedSegments();
    await updateMaterializedSegment(segment!.id, {
      status: "ready",
      storagePath: "/srv/private/materialized.mp4",
    });
    const restored = await route.GET(new Request(
      `http://localhost/api/video/materializations?materializationJobId=${body.job.id}`,
    ));
    expect(restored.status).toBe(200);
    const restoredBody = await restored.json();
    expect(restoredBody.job.id).toBe(body.job.id);
    expect(restoredBody.segments[0]).toMatchObject({
      playbackUrl: `/api/video/materialized-segments/${segment!.id}`,
      thumbnailUrl: `/api/video/slice-thumbnail?segmentId=${segment!.id}`,
    });
    expect(restoredBody.segments[0]).not.toHaveProperty("storagePath");

    const restoredByRevision = await route.GET(new Request(
      `http://localhost/api/video/materializations?portraitId=${portrait.id}&sliceSetRevision=${revision}`,
    ));
    expect(restoredByRevision.status).toBe(200);
    expect((await restoredByRevision.json()).job.id).toBe(body.job.id);
  });

  it("returns a revision conflict without creating segments", async () => {
    const { portrait } = createSlices("url");
    const route = await import("../../app/api/video/materializations/route");

    const response = await route.POST(new Request("http://localhost/api/video/materializations", {
      method: "POST",
      body: JSON.stringify({ portraitId: portrait.id, expectedSliceSetRevision: "stale" }),
    }));

    expect(response.status).toBe(409);
    expect(await listMaterializedSegments()).toEqual([]);
  });

  it("keeps local uploads on the existing path", async () => {
    const { portrait, slices } = createSlices("upload");
    const route = await import("../../app/api/video/materializations/route");
    const response = await route.POST(new Request("http://localhost/api/video/materializations", {
      method: "POST",
      body: JSON.stringify({
        portraitId: portrait.id,
        expectedSliceSetRevision: computeSliceSetRevision(slices),
      }),
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "not_required" });
    expect(await listMaterializedSegments()).toEqual([]);
  });

  it("blocks online materialization when the feature flag is disabled", async () => {
    const { portrait, slices } = createSlices("url");
    process.env.VIDEO_MATERIALIZATION_ENABLED = "false";
    const route = await import("../../app/api/video/materializations/route");

    const response = await route.POST(new Request("http://localhost/api/video/materializations", {
      method: "POST",
      body: JSON.stringify({
        portraitId: portrait.id,
        expectedSliceSetRevision: computeSliceSetRevision(slices),
      }),
    }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "policy_blocked" });
  });
});
