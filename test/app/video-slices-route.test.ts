import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import { __resetPortraitSliceStoreForTests } from "../../src/video/slices/store";

function input(jobId: string): CreateVideoPortraitInput {
  return {
    jobId, sourceAssetIds: ["asset_1"], analysisBundleIds: ["analysis_1"], evidenceIds: ["evidence_1"], entityProfileIds: ["entity_1"], status: "needs_confirmation",
    contentIdentity: { contentType: "knowledge", entityName: "Topic", entityType: "topic", confidence: 0.9 }, summary: "核心结论", structure: ["answer"],
    timelineUnits: [{ id: "unit_1", sourceAssetId: "asset_1", analysisBundleId: "analysis_1", semanticSegmentIds: ["semantic_1"], startMs: 1_000, endMs: 8_000, role: "answer", summary: "核心结论", evidenceIds: ["evidence_1"], valueDimensions: ["clarity"], recommendedUses: ["proof"], riskFlags: [] }],
    valueMap: [{ dimension: "clarity", score: 0.8, evidenceIds: ["evidence_1"] }], clipOpportunities: [], integrityConstraints: ["保留论据"], risks: [],
    quality: { score: 0.8, completeness: 0.5, timedEvidenceCoverage: 1 }, degradedReasons: [], missingContext: [], riskBoundaries: [], generation: { mode: "deterministic" }, dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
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

    const restored = await route.GET(new Request(`http://localhost/api/video/slices?jobId=${job.id}&portraitId=${portrait.id}`));
    expect((await restored.json()).slices).toEqual(body.slices);
  });

  test("requires scoped identifiers", async () => {
    const route = await import("../../app/api/video/slices/route");
    expect((await route.POST(new Request("http://localhost/api/video/slices", { method: "POST", body: JSON.stringify({}) }))).status).toBe(400);
    expect((await route.GET(new Request("http://localhost/api/video/slices"))).status).toBe(400);
  });
});
