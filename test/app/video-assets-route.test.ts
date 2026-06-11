import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("video assets api route", () => {
  test("returns a stored video asset", async () => {
    const asset = createVideoAsset({
      source: "direct",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      originalUrl: "https://cdn.example.com/demo.mp4",
      platformMetadata: { playbackUrl: "https://cdn.example.com/demo.mp4" },
    });
    const { GET } = await import("../../app/api/video/assets/route");

    const response = await GET(
      new Request(`http://localhost/api/video/assets?assetId=${asset.id}`)
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.asset).toMatchObject({
      id: asset.id,
      source: "direct",
      originalUrl: "https://cdn.example.com/demo.mp4",
    });
  });

  test("returns 404 for a missing video asset", async () => {
    const { GET } = await import("../../app/api/video/assets/route");

    const response = await GET(
      new Request("http://localhost/api/video/assets?assetId=video_asset_missing")
    );

    expect(response.status).toBe(404);
  });

  test("lists persisted video assets when no asset id is provided", async () => {
    createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      originalUrl: "https://youtu.be/demo",
    });
    const { GET } = await import("../../app/api/video/assets/route");

    const response = await GET(new Request("http://localhost/api/video/assets"));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.assets[0]).toMatchObject({ source: "youtube" });
  });

  test("filters listed assets by domain key", async () => {
    createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant round",
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
    });
    createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Genshin boss",
      contentType: "game",
      domainKey: "game:genshin",
      domainLabel: "原神",
      reuseScope: "domain",
    });
    const { GET } = await import("../../app/api/video/assets/route");

    const response = await GET(new Request("http://localhost/api/video/assets?domainKey=game%3Avalorant"));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.assets.map((asset: { title?: string }) => asset.title)).toEqual(["Valorant round"]);
  });
});
