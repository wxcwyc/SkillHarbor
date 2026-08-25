import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import { __resetPortraitSliceStoreForTests } from "../../src/video/slices/store";

function input(jobId: string, sourceAssetId = "asset_1"): CreateVideoPortraitInput {
  return {
    jobId, sourceAssetIds: [sourceAssetId], analysisBundleIds: ["analysis_1"], evidenceIds: ["evidence_1"], entityProfileIds: ["entity_1"], status: "needs_confirmation",
    contentIdentity: { contentType: "knowledge", entityName: "Topic", entityType: "topic", confidence: 0.9 }, summary: "核心结论", structure: ["answer"],
    timelineUnits: [{ id: "unit_1", sourceAssetId, analysisBundleId: "analysis_1", semanticSegmentIds: ["semantic_1"], startMs: 1_000, endMs: 8_000, role: "answer", summary: "核心结论", evidenceIds: ["evidence_1"], valueDimensions: ["clarity"], recommendedUses: ["proof"], riskFlags: [] }],
    valueMap: [{ dimension: "clarity", score: 0.8, evidenceIds: ["evidence_1"] }], clipOpportunities: [], integrityConstraints: ["保留论据"], risks: [],
    quality: { score: 0.8, completeness: 0.5, timedEvidenceCoverage: 1 }, degradedReasons: [], missingContext: [], riskBoundaries: [], generation: { mode: "deterministic" }, dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetPortraitSliceStoreForTests();
});

describe("video slices API", () => {
  test("generates and restores slices by job and portrait", async () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["asset_1"] });
    const portrait = createVideoPortrait(input(job.id));
    confirmVideoPortrait(portrait.id);
    const route = await import("../../app/api/video/slices/route");

    const created = await route.POST(new Request("http://localhost/api/video/slices", { method: "POST", body: JSON.stringify({ jobId: job.id, videoPortraitId: portrait.id }) }));
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.slices).toHaveLength(1);
    expect(body.sliceSetRevision).toEqual(expect.any(String));

    const restored = await route.GET(new Request(`http://localhost/api/video/slices?jobId=${job.id}&portraitId=${portrait.id}`));
    const restoredBody = await restored.json();
    expect(restoredBody.slices).toEqual(body.slices);
    expect(restoredBody.sliceSetRevision).toBe(body.sliceSetRevision);
  });

  test("requires scoped identifiers", async () => {
    const route = await import("../../app/api/video/slices/route");
    expect((await route.POST(new Request("http://localhost/api/video/slices", { method: "POST", body: JSON.stringify({}) }))).status).toBe(400);
    expect((await route.GET(new Request("http://localhost/api/video/slices"))).status).toBe(400);
  });

  test("updates selection and evidence-backed boundaries", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, durationMs: 10_000 });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const portrait = createVideoPortrait(input(job.id, asset.id));
    confirmVideoPortrait(portrait.id);
    const route = await import("../../app/api/video/slices/route");
    const created = await route.POST(new Request("http://localhost/api/video/slices", { method: "POST", body: JSON.stringify({ jobId: job.id, videoPortraitId: portrait.id }) }));
    const createdBody = await created.json();
    const slice = createdBody.slices[0];

    const disabled = await route.PATCH(new Request("http://localhost/api/video/slices", { method: "PATCH", body: JSON.stringify({ id: slice.id, enabled: false }) }));
    expect(disabled.status).toBe(200);
    const disabledBody = await disabled.json();
    expect(disabledBody.slice.enabled).toBe(false);
    expect(disabledBody.sliceSetRevision).not.toBe(createdBody.sliceSetRevision);

    const trimmed = await route.PATCH(new Request("http://localhost/api/video/slices", { method: "PATCH", body: JSON.stringify({ id: slice.id, startMs: 2_000, endMs: 7_000 }) }));
    expect(trimmed.status).toBe(200);
    const trimmedBody = await trimmed.json();
    expect(trimmedBody.slice).toMatchObject({ startMs: 2_000, endMs: 7_000, enabled: false });
    expect(trimmedBody.sliceSetRevision).not.toBe(disabledBody.sliceSetRevision);
  });

  test("rejects immutable fields and boundaries outside source evidence", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, durationMs: 10_000 });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const portrait = createVideoPortrait(input(job.id, asset.id));
    confirmVideoPortrait(portrait.id);
    const route = await import("../../app/api/video/slices/route");
    const created = await route.POST(new Request("http://localhost/api/video/slices", { method: "POST", body: JSON.stringify({ jobId: job.id, videoPortraitId: portrait.id }) }));
    const slice = (await created.json()).slices[0];

    const immutable = await route.PATCH(new Request("http://localhost/api/video/slices", { method: "PATCH", body: JSON.stringify({ id: slice.id, sourceAssetId: "other_asset" }) }));
    expect(immutable.status).toBe(400);

    const outsideVideo = await route.PATCH(new Request("http://localhost/api/video/slices", { method: "PATCH", body: JSON.stringify({ id: slice.id, startMs: 9_000, endMs: 11_000 }) }));
    expect(outsideVideo.status).toBe(409);

    const outsideEvidence = await route.PATCH(new Request("http://localhost/api/video/slices", { method: "PATCH", body: JSON.stringify({ id: slice.id, startMs: 8_500, endMs: 9_500 }) }));
    expect(outsideEvidence.status).toBe(409);
  });
});
