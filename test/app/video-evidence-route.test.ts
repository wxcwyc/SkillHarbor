import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { __resetVideoAnalysisStoreForTests, saveVideoAnalysisBundle } from "../../src/video/analysis-store";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetSourceCaptureStoreForTests } from "../../src/video/evidence/source-capture-store";
import { __resetEvidenceStoreForTests } from "../../src/video/evidence/store";
import { __resetVideoOpsJobStoreForTests, attachVideoOpsJobRecords, createVideoOpsJob } from "../../src/video/job-store";
import { videoOpsStorePath } from "../../src/video/persistence";

const importUrlEvidence = vi.hoisted(() => vi.fn());

vi.mock("../../src/video/evidence/url-import", () => ({
  importUrlEvidence,
}));

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetEvidenceStoreForTests();
  __resetSourceCaptureStoreForTests();
  __resetVideoOpsJobStoreForTests();
  importUrlEvidence.mockReset();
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

function mockImportedEvidenceSource() {
  importUrlEvidence.mockResolvedValue({
    adapter: "generic",
    sourceUrl: "https://example.com/official",
    finalUrl: "https://example.com/official",
    sourceTitle: "官方资料页",
    rawText: "raw source content",
    text: "资料摘要\n这是整理后的中文资料。\n\n来源事实\n- 页面提供了明确背景。",
    model: "gpt-5.4",
  });
}

function storedCaptures() {
  return Object.values(JSON.parse(
    readFileSync(videoOpsStorePath("source-captures.json"), "utf8"),
  ) as Record<string, {
    evidenceId: string;
    jobId?: string;
    assetId?: string;
    analysisBundleId?: string;
    rawText: string;
  }>);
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
    const { GET, PATCH, POST } = await import("../../app/api/video/evidence/route");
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

    const inactive = await GET(new Request(
      `http://localhost/api/video/evidence?jobId=${job.id}&includeInactive=true`,
    ));
    await expect(inactive.json()).resolves.toMatchObject({
      evidence: [expect.objectContaining({ id: body.evidence.id, isActive: false })],
    });

    const reactivated = await PATCH(new Request("http://localhost/api/video/evidence", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: body.evidence.id, action: "reactivate" }),
    }));
    await expect(reactivated.json()).resolves.toMatchObject({ evidence: { isActive: true } });
  });

  test("distills and internally captures a URL-only source before saving it", async () => {
    const { asset, job } = setupContext();
    importUrlEvidence.mockResolvedValue({
      adapter: "generic",
      sourceUrl: "https://example.com/official",
      finalUrl: "https://example.com/official",
      sourceTitle: "官方资料页",
      rawText: "raw storefront navigation and system requirements",
      text: [
        "资料摘要",
        "这是产品的官方背景资料。",
        "",
        "来源事实",
        "- 页面确认该功能于 2026 年发布。",
      ].join("\n"),
      model: "gpt-5.4",
    });
    const { POST } = await import("../../app/api/video/evidence/route");

    const response = await POST(new Request("http://localhost/api/video/evidence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jobId: job.id,
        assetId: asset.id,
        sourceUrl: "https://example.com/official",
        factKind: "context",
      }),
    }));

    expect(response.status).toBe(201);
    expect(importUrlEvidence).toHaveBeenCalledWith("https://example.com/official");
    const body = await response.json();
    expect(body).toMatchObject({
      evidence: {
        sourceTitle: "官方资料页",
        sourceUrl: "https://example.com/official",
        text: expect.stringContaining("资料摘要"),
      },
    });
    expect(JSON.stringify(body)).not.toContain("raw storefront");

    const captures = JSON.parse(
      readFileSync(videoOpsStorePath("source-captures.json"), "utf8"),
    ) as Record<string, { evidenceId: string; rawText: string }>;
    expect(Object.values(captures)).toContainEqual(expect.objectContaining({
      evidenceId: body.evidence.id,
      rawText: "raw storefront navigation and system requirements",
    }));
  });

  test("preserves the URL importer status and error message", async () => {
    const { asset } = setupContext();
    importUrlEvidence.mockRejectedValue(
      Object.assign(new Error("资料页面跳转到了其他域名，无法添加"), { status: 400 }),
    );
    const { POST } = await import("../../app/api/video/evidence/route");

    const response = await POST(new Request("http://localhost/api/video/evidence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        assetId: asset.id,
        sourceUrl: "https://example.com/official",
        factKind: "context",
      }),
    }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "资料页面跳转到了其他域名，无法添加",
    });
  });

  test("keeps asset-only URL provenance without guessing among multiple jobs", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Shared asset",
    });
    createVideoOpsJob({ sourceAssetIds: [asset.id], status: "pending" });
    createVideoOpsJob({ sourceAssetIds: [asset.id], status: "analyzed" });
    mockImportedEvidenceSource();
    const { POST } = await import("../../app/api/video/evidence/route");

    const response = await POST(new Request("http://localhost/api/video/evidence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        assetId: asset.id,
        sourceUrl: "https://example.com/official",
        factKind: "context",
      }),
    }));

    expect(response.status).toBe(201);
    const capture = storedCaptures().find((item) => item.assetId === asset.id);
    expect(capture).toBeDefined();
    expect(capture).not.toHaveProperty("jobId");
  });

  test("supports analysis-only URL provenance without requiring a job", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Analysis-only asset",
    });
    const analysis = saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { title: "Analysis-only", durationMs: 10_000, source: "local" },
      signals: [],
      classification: { contentType: "unknown", confidence: 0.6, reasons: [] },
      riskSignals: [],
      createdAt: "2026-07-23T00:00:00.000Z",
    });
    mockImportedEvidenceSource();
    const { POST } = await import("../../app/api/video/evidence/route");

    const response = await POST(new Request("http://localhost/api/video/evidence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        analysisBundleId: analysis.id,
        sourceUrl: "https://example.com/official",
        factKind: "context",
      }),
    }));

    expect(response.status).toBe(201);
    const capture = storedCaptures().find((item) => item.analysisBundleId === analysis.id);
    expect(capture).toBeDefined();
    expect(capture).not.toHaveProperty("jobId");
    expect(capture).not.toHaveProperty("assetId");
  });

  test("returns 503 when URL evidence cannot be distilled by the LLM", async () => {
    const { asset } = setupContext();
    importUrlEvidence.mockRejectedValue(
      Object.assign(new Error("网页资料整理失败，请检查模型连接后重试"), { status: 503 }),
    );
    const { POST } = await import("../../app/api/video/evidence/route");

    const response = await POST(new Request("http://localhost/api/video/evidence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        assetId: asset.id,
        sourceUrl: "https://store.steampowered.com/app/1812450/_/",
        factKind: "context",
      }),
    }));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "网页资料整理失败，请检查模型连接后重试",
    });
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
