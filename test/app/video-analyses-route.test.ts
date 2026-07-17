import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAnalysisStoreForTests } from "../../src/video/analysis-store";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetVideoOpsJobStoreForTests } from "../../src/video/job-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

describe("video analyses API", () => {
  test("reuses compatible analysis and only reruns when forced", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Tutorial recording",
      durationMs: 30_000,
    });
    const { POST } = await import("../../app/api/video/analyze/route");

    const firstResponse = await POST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({
        assetId: asset.id,
        transcriptText: "untrusted client transcript",
      }),
    }));
    const first = await firstResponse.json();
    const cachedResponse = await POST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({ assetId: asset.id }),
    }));
    const cached = await cachedResponse.json();
    const forcedResponse = await POST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({ assetId: asset.id, force: true, depth: "deep" }),
    }));
    const forced = await forcedResponse.json();
    const standardAgainResponse = await POST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({ assetId: asset.id }),
    }));
    const standardAgain = await standardAgainResponse.json();

    expect(firstResponse.status).toBe(200);
    expect(first.cacheHit).toBe(false);
    expect(first.bundle.transcriptText).toBeUndefined();
    expect(cached.cacheHit).toBe(true);
    expect(cached.bundle.id).toBe(first.bundle.id);
    expect(forced.cacheHit).toBe(false);
    expect(forced.bundle.id).not.toBe(first.bundle.id);
    expect(forced.bundle.version).toBe(2);
    expect(forced.bundle.analysisPolicyVersion).toBe("videoops.analysis.deep.v1");
    expect(standardAgain.cacheHit).toBe(true);
    expect(standardAgain.bundle.id).toBe(first.bundle.id);
  });

  test("returns a persisted analysis by id", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Demo",
      durationMs: 10_000,
    });
    const { POST } = await import("../../app/api/video/analyze/route");
    const createdResponse = await POST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({ assetId: asset.id }),
    }));
    const created = await createdResponse.json();
    const { GET } = await import("../../app/api/video/analyses/[analysisId]/route");

    const response = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ analysisId: created.bundle.id }),
    });
    const missing = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ analysisId: "video_analysis_missing" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ bundle: created.bundle });
    expect(missing.status).toBe(404);
  });

  test("validates analysis depth", async () => {
    const { POST } = await import("../../app/api/video/analyze/route");
    const response = await POST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({ assetId: "video_asset_demo", depth: "maximum" }),
    }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Invalid analysis depth" });
  });
});
