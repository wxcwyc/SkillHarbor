import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());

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
});
