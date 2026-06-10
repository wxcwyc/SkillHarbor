import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import { __resetClipAssetStoreForTests } from "../../src/video/clip-asset-store";
import { __resetVideoOpsJobStoreForTests } from "../../src/video/job-store";
import { __resetVideoEditPlanStoreForTests } from "../../src/video/plan-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetClipAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetVideoEditPlanStoreForTests();
});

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
    expect(analyzed.job.status).toBe("analyzed");

    const { POST: editPlanPOST } = await import("../../app/api/video/edit-plan/route");
    const planResponse = await editPlanPOST(
      new Request("http://localhost/api/video/edit-plan", {
        method: "POST",
        body: JSON.stringify({
          bundle: analyzed.bundle,
          jobId: analyzed.job.id,
          objective: "growth",
          targetPlatform: "douyin",
        }),
      })
    );
    expect(planResponse.status).toBe(200);
    const planBody = await planResponse.json();
    expect(planBody.plan.clips.length).toBeGreaterThan(0);
    expect(planBody.clipAssets.length).toBe(planBody.plan.clips.length);
    expect(planBody.job.planIds).toContain(planBody.plan.id);

    const { GET: clipsGET } = await import("../../app/api/video/clip-assets/route");
    const clipsResponse = await clipsGET(
      new Request(`http://localhost/api/video/clip-assets?assetId=${asset.id}`)
    );
    const clipsBody = await clipsResponse.json();
    expect(clipsResponse.status).toBe(200);
    expect(clipsBody.clipAssets.length).toBe(planBody.clipAssets.length);
  });
});
