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

  test("extracts local media signals into the analysis bundle", async () => {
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
      audioAnalyzer: {
        analyze: async () => ({
          peaks: [{ startMs: 12_000, endMs: 18_000, amplitude: 0.92 }],
          silences: [{ startMs: 9_000, endMs: 11_000 }],
        }),
      },
      sceneDetector: {
        detect: async () => [{ timestampMs: 14_500, confidence: 0.87 }],
      },
    });

    expect(bundle.signals.map((signal) => signal.kind)).toEqual([
      "audioPeak",
      "silenceBreak",
      "sceneChange",
    ]);
    expect(bundle.signals[0]).toMatchObject({
      startMs: 12_000,
      endMs: 18_000,
      score: 0.92,
    });
  });

  test("uses user-selected archive content type as the analysis classification hint", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Unclear recording",
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
      durationMs: 45_000,
    });

    const bundle = await analyzeVideoAsset(asset.id);

    expect(bundle.classification).toMatchObject({
      contentType: "game",
      selectedProfileId: "content.game.default",
    });
    expect(bundle.classification.confidence).toBeGreaterThanOrEqual(0.85);
    expect(bundle.classification.reasons[0]).toBe("user selected content type: game");
  });

  test("throws for unknown asset", async () => {
    await expect(analyzeVideoAsset("missing")).rejects.toThrow("Missing video asset");
  });
});
