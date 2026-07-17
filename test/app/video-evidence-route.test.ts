import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAnalysisStoreForTests, saveVideoAnalysisBundle } from "../../src/video/analysis-store";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetEvidenceStoreForTests } from "../../src/video/evidence/store";
import { __resetVideoOpsJobStoreForTests, attachVideoOpsJobRecords, createVideoOpsJob } from "../../src/video/job-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

function setupContext() {
  const asset = createVideoAsset({
    source: "local",
    inputType: "upload",
    ingestStatus: "ready",
    needsUpload: false,
    title: "Demo",
  });
  const job = createVideoOpsJob({ sourceAssetIds: [asset.id], status: "analyzed" });
  const analysis = saveVideoAnalysisBundle({
    assetId: asset.id,
    metadata: { title: "Demo", durationMs: 10_000, source: "local" },
    signals: [],
    classification: { contentType: "product_review", confidence: 0.8, reasons: [] },
    riskSignals: [],
    createdAt: "2026-07-17T00:00:00.000Z",
  });
  attachVideoOpsJobRecords(job.id, { analysisBundleIds: [analysis.id], status: "analyzed" });
  return { asset, job, analysis };
}

describe("video evidence api", () => {
  test("creates and lists user facts bound to a video task", async () => {
    const { asset, job, analysis } = setupContext();
    const { GET, POST } = await import("../../app/api/video/evidence/route");
    const response = await POST(new Request("http://localhost/api/video/evidence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jobId: job.id,
        assetId: asset.id,
        analysisBundleId: analysis.id,
        text: "包装内包含充电器。",
        factKind: "fact",
        sourceUrl: "https://example.com/user-reference",
      }),
    }));

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.evidence).toMatchObject({
      kind: "user",
      trustLevel: "user_asserted",
      text: "包装内包含充电器。",
      jobId: job.id,
      assetId: asset.id,
      analysisBundleId: analysis.id,
    });

    const listed = await GET(new Request(`http://localhost/api/video/evidence?jobId=${job.id}`));
    await expect(listed.json()).resolves.toMatchObject({ evidence: [{ id: body.evidence.id }] });
  });

  test("accepts bounded text files and can deactivate saved material", async () => {
    const { asset, job } = setupContext();
    const { PATCH, POST } = await import("../../app/api/video/evidence/route");
    const form = new FormData();
    form.set("jobId", job.id);
    form.set("assetId", asset.id);
    form.set("factKind", "context");
    form.set("file", new Blob(["Launch background and product positioning."], { type: "text/plain" }), "brief.txt");

    const created = await POST({
      headers: new Headers({ "content-type": "multipart/form-data" }),
      formData: async () => form,
    } as Request);
    expect(created.status, JSON.stringify(await created.clone().json())).toBe(201);
    const body = await created.json();
    expect(body.evidence).toMatchObject({ sourceTitle: "brief.txt", factKind: "context" });

    const deactivated = await PATCH(new Request("http://localhost/api/video/evidence", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: body.evidence.id, action: "deactivate" }),
    }));
    await expect(deactivated.json()).resolves.toMatchObject({ evidence: { isActive: false } });
  });

  test("rejects unattached, privileged, or unsafe user evidence", async () => {
    const { asset } = setupContext();
    const { POST } = await import("../../app/api/video/evidence/route");
    for (const payload of [
      { text: "unattached", factKind: "fact" },
      { assetId: asset.id, text: "pretend official", factKind: "fact", kind: "official" },
      { assetId: asset.id, text: "unsafe url", factKind: "fact", sourceUrl: "http://127.0.0.1/admin" },
    ]) {
      const response = await POST(new Request("http://localhost/api/video/evidence", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }));
      expect(response.status).toBe(400);
    }
  });
});
