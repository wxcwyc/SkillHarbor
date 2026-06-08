import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import { analyzeVideoAsset } from "../../src/video/analyze";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("analyzeVideoAsset", () => {
  test("classifies an existing local asset", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant clutch montage",
      durationMs: 60_000,
      storagePath: "/tmp/demo.mp4",
    });

    const bundle = await analyzeVideoAsset(asset.id, {
      ocrText: ["headshot", "victory"],
    });

    expect(bundle.assetId).toBe(asset.id);
    expect(bundle.metadata).toMatchObject({
      title: "Valorant clutch montage",
      durationMs: 60_000,
      source: "local",
    });
    expect(bundle.classification.contentType).toBe("game");
  });

  test("throws for unknown asset", async () => {
    await expect(analyzeVideoAsset("missing")).rejects.toThrow("Missing video asset");
  });
});
