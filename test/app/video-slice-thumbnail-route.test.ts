import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import {
  __resetMaterializationStoreForTests,
  getOrCreateMaterializedSegment,
  updateMaterializedSegment,
} from "../../src/video/materialization/store";
import { VIDEOOPS_DATA_DIR } from "../../src/video/persistence";

beforeEach(async () => {
  __resetVideoAssetStoreForTests();
  await __resetMaterializationStoreForTests();
});

describe("video slice thumbnail route", () => {
  test("redirects to the stored platform cover", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      thumbnailUrl: "https://img.example.com/video.jpg",
    });
    const { GET } = await import("../../app/api/video/slice-thumbnail/route");

    const response = await GET(new Request(
      `http://localhost/api/video/slice-thumbnail?assetId=${asset.id}&timestampMs=12000`,
    ));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://img.example.com/video.jpg");
  });

  test("rejects invalid input and reports unavailable assets", async () => {
    const { GET } = await import("../../app/api/video/slice-thumbnail/route");

    expect((await GET(new Request(
      "http://localhost/api/video/slice-thumbnail?assetId=asset&timestampMs=-1",
    ))).status).toBe(400);
    expect((await GET(new Request(
      "http://localhost/api/video/slice-thumbnail?assetId=missing&timestampMs=0",
    ))).status).toBe(404);
  });

  test("accepts a materialized segment and falls back to its platform cover", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      thumbnailUrl: "https://img.example.com/segment.jpg",
    });
    const materializedRoot = join(VIDEOOPS_DATA_DIR, "media", "materialized");
    await mkdir(materializedRoot, { recursive: true });
    const storagePath = join(materializedRoot, "invalid-video.mp4");
    await writeFile(storagePath, "not-a-real-video");
    const segment = await getOrCreateMaterializedSegment({
      sourceAssetId: asset.id,
      sourceRevision: asset.updatedAt,
      sourceStartMs: 1_000,
      sourceEndMs: 2_000,
      quality: "720p",
      normalizationProfile: "mp4-h264-aac-v1",
      resolverVersion: "youtube-v1",
    });
    await updateMaterializedSegment(segment.id, { status: "ready", storagePath, durationMs: 1_000 });
    const { GET } = await import("../../app/api/video/slice-thumbnail/route");

    const response = await GET(new Request(
      `http://localhost/api/video/slice-thumbnail?segmentId=${segment.id}`,
    ));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://img.example.com/segment.jpg");
    await rm(materializedRoot, { recursive: true, force: true });
  });
});
