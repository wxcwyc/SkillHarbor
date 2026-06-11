import { beforeEach, describe, expect, test } from "vitest";
import {
  __clearVideoAssetMemoryForTests,
  __resetVideoAssetStoreForTests,
  createVideoAsset,
  getVideoAsset,
  listVideoAssets,
  updateVideoAsset,
} from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("video asset store", () => {
  test("creates a ready url asset", () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://youtu.be/demo",
      title: "Demo",
      ingestStatus: "ready",
      needsUpload: false,
    });

    expect(asset.id).toMatch(/^video_asset_/);
    expect(asset.createdAt).toBeTruthy();
    expect(asset.updatedAt).toBe(asset.createdAt);
    expect(getVideoAsset(asset.id)?.originalUrl).toBe("https://youtu.be/demo");
  });

  test("creates and updates a restricted needs-upload asset", () => {
    const asset = createVideoAsset({
      source: "douyin",
      inputType: "url",
      originalUrl: "https://v.douyin.com/demo",
      ingestStatus: "needs_upload",
      needsUpload: true,
      lastError: "Restricted platform content requires upload",
    });

    const updated = updateVideoAsset(asset.id, {
      title: "Uploaded Douyin demo",
      ingestStatus: "ready",
      needsUpload: false,
    });

    expect(asset.needsUpload).toBe(true);
    expect(asset.lastError).toContain("requires upload");
    expect(updated?.id).toBe(asset.id);
    expect(updated?.createdAt).toBe(asset.createdAt);
    expect(updated?.updatedAt).not.toBe(asset.updatedAt);
    expect(updated?.title).toBe("Uploaded Douyin demo");
    expect(updateVideoAsset("missing", { title: "Nope" })).toBeNull();
    expect(getVideoAsset("missing")).toBeNull();
  });

  test("does not expose mutable stored records", () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://youtu.be/demo",
      ingestStatus: "ready",
      needsUpload: false,
      tags: ["growth"],
    });

    asset.ingestStatus = "failed";
    const stored = getVideoAsset(asset.id);
    expect(stored?.ingestStatus).toBe("ready");

    if (stored) {
      stored.needsUpload = true;
      stored.tags?.push("mutated");
    }
    expect(getVideoAsset(asset.id)?.needsUpload).toBe(false);
    expect(getVideoAsset(asset.id)?.tags).toEqual(["growth"]);
  });

  test("reloads persisted assets after in-memory state is cleared", () => {
    const asset = createVideoAsset({
      source: "direct",
      inputType: "url",
      originalUrl: "https://cdn.example.com/demo.mp4",
      ingestStatus: "ready",
      needsUpload: false,
    });

    __clearVideoAssetMemoryForTests();

    expect(getVideoAsset(asset.id)).toMatchObject({
      id: asset.id,
      originalUrl: "https://cdn.example.com/demo.mp4",
    });
  });

  test("filters reusable assets by domain key", () => {
    createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant match",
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

    expect(listVideoAssets({ domainKey: "game:valorant" }).map((asset) => asset.title)).toEqual([
      "Valorant match",
    ]);
  });
});
