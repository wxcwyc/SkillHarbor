import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import {
  __resetVideoOpsJobStoreForTests,
  createVideoOpsJob,
} from "../../src/video/job-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

describe("video jobs api routes", () => {
  test("creates or reuses the latest job for an asset", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Demo",
      platformVideoId: "abc123",
      originalUrl: "https://www.youtube.com/watch?v=abc123",
    });

    const existing = createVideoOpsJob({
      sourceAssetIds: [asset.id],
      objective: "growth",
    });

    const { POST } = await import("../../app/api/video/jobs/route");
    const response = await POST(
      new Request("http://localhost/api/video/jobs", {
        method: "POST",
        body: JSON.stringify({ assetId: asset.id }),
      }),
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.job.id).toBe(existing.id);
    expect(payload.job.sourceAssetIds).toEqual([asset.id]);
    expect(payload.sourceAssets).toHaveLength(1);
    expect(payload.sourceAssets[0]?.id).toBe(asset.id);
  });

  test("does not expose local storage paths in job responses", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Private local source",
      storagePath: "/private/uploads/source.mp4",
    });

    const { POST } = await import("../../app/api/video/jobs/route");
    const response = await POST(
      new Request("http://localhost/api/video/jobs", {
        method: "POST",
        body: JSON.stringify({ assetId: asset.id }),
      }),
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.sourceAssets[0]).not.toHaveProperty("storagePath");
  });

  test("validates the asset before creating a job", async () => {
    const { POST } = await import("../../app/api/video/jobs/route");
    const response = await POST(
      new Request("http://localhost/api/video/jobs", {
        method: "POST",
        body: JSON.stringify({ assetId: "video_asset_missing" }),
      }),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Video asset not found: video_asset_missing",
    });
  });

  test("attaches an existing asset to a job idempotently", async () => {
    const firstAsset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      title: "First",
      platformVideoId: "first",
      originalUrl: "https://www.youtube.com/watch?v=first",
    });
    const secondAsset = createVideoAsset({
      source: "bilibili",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Second",
      originalUrl: "https://www.bilibili.com/video/BV1demo",
    });
    const job = createVideoOpsJob({
      sourceAssetIds: [firstAsset.id],
    });

    const { POST } = await import("../../app/api/video/jobs/[jobId]/sources/route");
    const firstAttach = await POST(
      new Request(`http://localhost/api/video/jobs/${job.id}/sources`, {
        method: "POST",
        body: JSON.stringify({ assetId: secondAsset.id }),
      }),
      { params: Promise.resolve({ jobId: job.id }) },
    );
    const secondAttach = await POST(
      new Request(`http://localhost/api/video/jobs/${job.id}/sources`, {
        method: "POST",
        body: JSON.stringify({ assetId: secondAsset.id }),
      }),
      { params: Promise.resolve({ jobId: job.id }) },
    );

    expect(firstAttach.status).toBe(200);
    expect(secondAttach.status).toBe(200);
    await expect(firstAttach.json()).resolves.toMatchObject({
      job: {
        id: job.id,
        sourceAssetIds: [firstAsset.id, secondAsset.id],
      },
      sourceAssets: [
        expect.objectContaining({ id: firstAsset.id }),
        expect.objectContaining({ id: secondAsset.id }),
      ],
    });
    await expect(secondAttach.json()).resolves.toMatchObject({
      job: {
        id: job.id,
        sourceAssetIds: [firstAsset.id, secondAsset.id],
      },
    });
  });
});
