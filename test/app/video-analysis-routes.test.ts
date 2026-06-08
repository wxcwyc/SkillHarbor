import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());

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

    const { POST: analyzePOST } = await import("../../app/api/video/analyze/route");
    const analyzeResponse = await analyzePOST(
      new Request("http://localhost/api/video/analyze", {
        method: "POST",
        body: JSON.stringify({ assetId: asset.id, ocrText: ["headshot"] }),
      })
    );
    expect(analyzeResponse.status).toBe(200);
    const analyzed = await analyzeResponse.json();
    expect(analyzed.bundle.classification.contentType).toBe("game");

    const { POST: editPlanPOST } = await import("../../app/api/video/edit-plan/route");
    const planResponse = await editPlanPOST(
      new Request("http://localhost/api/video/edit-plan", {
        method: "POST",
        body: JSON.stringify({
          bundle: analyzed.bundle,
          objective: "growth",
          targetPlatform: "douyin",
        }),
      })
    );
    expect(planResponse.status).toBe(200);
    const planBody = await planResponse.json();
    expect(planBody.plan.clips.length).toBeGreaterThan(0);
  });
});
