import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetVideoAnalysisStoreForTests, saveVideoAnalysisBundle } from "../../src/video/analysis-store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetEntityProfileStoreForTests, __resetVideoAnalysisConfirmationStoreForTests, confirmAnalysisEntity } from "../../src/video/entities/store";
import { __resetEvidenceStoreForTests } from "../../src/video/evidence/store";
import { __resetVideoPortraitStoreForTests } from "../../src/video/portrait/store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetEntityProfileStoreForTests();
  __resetVideoAnalysisConfirmationStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoPortraitStoreForTests();
});

function arrange() {
  const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, durationMs: 30_000 });
  const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
  const classification = { contentType: "knowledge" as const, confidence: 0.85, objective: "education" as const, reasons: ["explanation structure"] };
  const bundle = saveVideoAnalysisBundle({
    assetId: asset.id,
    metadata: { title: "知识解释", durationMs: 30_000, source: "local" },
    transcriptText: "问题、解释和结论",
    semanticSegments: [{ id: "semantic_1", startMs: 1_000, endMs: 12_000, summary: "解释核心问题", evidenceIds: ["transcript_1"], label: "insight" }],
    signals: [],
    classification,
    riskSignals: [],
    createdAt: "2026-07-16T00:00:00.000Z",
  }, { jobId: job.id });
  const confirmed = confirmAnalysisEntity({
    analysisId: bundle.id,
    assetId: asset.id,
    classification,
    entity: { label: "知识主题", entityType: "topic", confidence: 0.9 },
  });
  return { asset, job, bundle, confirmed };
}

describe("video portraits API", () => {
  test("generates, updates, confirms, and restores a portrait", async () => {
    const { job } = arrange();
    const { POST, GET } = await import("../../app/api/video/portraits/route");
    const createdResponse = await POST(new Request("http://localhost/api/video/portraits", {
      method: "POST",
      body: JSON.stringify({ jobId: job.id }),
    }));
    const created = await createdResponse.json();
    expect(createdResponse.status).toBe(201);
    expect(created.portrait).toMatchObject({ jobId: job.id, status: "needs_confirmation" });

    const detail = await import("../../app/api/video/portraits/[portraitId]/route");
    const updatedResponse = await detail.PATCH(new Request("http://localhost/api/video/portraits/id", {
      method: "PATCH",
      body: JSON.stringify({ summary: "用户确认前修正的摘要" }),
    }), { params: Promise.resolve({ portraitId: created.portrait.id }) });
    expect((await updatedResponse.json()).portrait.summary).toBe("用户确认前修正的摘要");

    const confirmedResponse = await detail.PATCH(new Request("http://localhost/api/video/portraits/id", {
      method: "PATCH",
      body: JSON.stringify({ action: "confirm", confirmedBy: "operator" }),
    }), { params: Promise.resolve({ portraitId: created.portrait.id }) });
    expect(await confirmedResponse.json()).toMatchObject({ portrait: { status: "confirmed", confirmedBy: "operator" } });

    const listResponse = await GET(new Request(`http://localhost/api/video/portraits?jobId=${job.id}`));
    expect((await listResponse.json()).portraits[0]).toMatchObject({ id: created.portrait.id, status: "confirmed" });
  });

  test("returns a confirmation conflict instead of creating an unsupported portrait", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { source: "local" },
      signals: [],
      classification: { contentType: "unknown", confidence: 0.1, reasons: ["no evidence"] },
      riskSignals: [],
      createdAt: "2026-07-16T00:00:00.000Z",
    }, { jobId: job.id });
    const { POST } = await import("../../app/api/video/portraits/route");
    const response = await POST(new Request("http://localhost/api/video/portraits", {
      method: "POST",
      body: JSON.stringify({ jobId: job.id }),
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "analysis_confirmation_required" });
  });
});
